// Whole-map TomTom tile traffic (TRD §19): decoding a flow tile, giving road cells their slowdown,
// and what happens when TomTom has nothing. Run: npm --prefix server test
import test from 'node:test';
import assert from 'node:assert/strict';
import { PbfWriter } from 'pbf';
import { assignToCells, decodeTile, tileOf, tilePoint, _setTiles, trafficAtCell, STALE_MS, tilesToFetch } from '../services/tiletraffic.js';
import { slowdownHazard } from '../services/scoring.js';
import { scoreMmrPlace } from '../services/mmr/score.js';
import { takeQuota, _setQuota, LIMITS } from '../services/tomtomQuota.js';

// Build a tiny vector tile by hand: one "Traffic flow" layer of lines with TomTom's property names.
const zz = (n) => (n << 1) ^ (n >> 31);
function makeTile(lines) {
  const keys = ['traffic_level', 'road_closure', 'road_type'];
  const w = new PbfWriter();
  w.writeMessage(3, (_, p) => {
    p.writeVarintField(15, 2);
    p.writeStringField(1, 'Traffic flow');
    lines.forEach((l, i) => {
      p.writeMessage(2, (__, f) => {
        f.writePackedVarint(2, [0, i * 3, 1, i * 3 + 1, 2, i * 3 + 2]); // key, value index pairs
        f.writeVarintField(3, 2);
        const g = [9, zz(l.pts[0][0]), zz(l.pts[0][1]), ((l.pts.length - 1) << 3) | 2]; // MoveTo, then LineTo n
        for (let k = 1; k < l.pts.length; k++) g.push(zz(l.pts[k][0] - l.pts[k - 1][0]), zz(l.pts[k][1] - l.pts[k - 1][1]));
        f.writePackedVarint(4, g);
      });
    });
    keys.forEach((k) => p.writeStringField(3, k));
    lines.forEach((l) => {
      p.writeMessage(4, (_v, v) => v.writeDoubleField(3, l.level));
      p.writeMessage(4, (_v, v) => v.writeBooleanField(7, Boolean(l.closed)));
      p.writeMessage(4, (_v, v) => v.writeStringField(1, l.type ?? 'Major road'));
    });
    p.writeVarintField(5, 4096);
  });
  return Buffer.from(w.finish());
}

test('a flow tile is decoded into road lines with a speed fraction and lat/lng points', () => {
  const t = tileOf(19.07, 72.88);
  const buf = makeTile([{ level: 0.6, pts: [[0, 2048], [4095, 2048]] }, { level: 0, closed: true, pts: [[100, 100], [100, 900]] }]);
  const roads = decodeTile(buf, 11, t.x, t.y);
  assert.equal(roads.length, 2);
  assert.ok(Math.abs(roads[0].level - 0.6) < 1e-9);
  assert.equal(roads[0].closed, false);
  assert.equal(roads[1].closed, true);
  const [lat, lng] = roads[0].line[0];
  const [lat2, lng2] = tilePoint(11, t.x, t.y, 0, 2048);
  assert.ok(Math.abs(lat - lat2) < 1e-9 && Math.abs(lng - lng2) < 1e-9);
  // the tile around Mumbai really is around Mumbai
  assert.ok(lat > 18.9 && lat < 19.3 && lng > 72.6 && lng < 73.1);
});

// a pretend road-cell grid so the assignment can be checked without the real data
const grid = (lat, lng) => (lat > 19 && lat < 19.01 && lng > 72.8 && lng < 72.82 ? Math.floor((lng - 72.8) / 0.005) : null); // 4 cells west→east
const road = (level, closed = false, lng0 = 72.8, lng1 = 72.82) => ({ level, closed, line: [[19.005, lng0], [19.005, lng1]] });

test('every road cell a line crosses gets the slowdown s = 1 - level', () => {
  const m = assignToCells([road(0.6)], grid);
  assert.deepEqual([...m.keys()].sort(), [0, 1, 2, 3]);
  for (const c of m.values()) assert.ok(Math.abs(c.slowdown - 0.4) < 1e-9 && c.closed === false);
});

test('two directions on one cell are averaged by length; a free-flowing road is slowdown 0, not missing', () => {
  const m = assignToCells([road(1, false, 72.8, 72.805), road(0.5, false, 72.8, 72.805)], grid);
  assert.equal(m.get(0).slowdown, 0.25);
  assert.equal(assignToCells([road(1)], grid).get(2).slowdown, 0);
});

test('a closed road marks its cells closed; lines outside every cell gives nothing', () => {
  assert.equal(assignToCells([road(0, true)], grid).get(1).closed, true);
  assert.equal(assignToCells([{ level: 0.3, closed: false, line: [[18.0, 72.0], [18.0, 72.1]] }], grid).size, 0);
});

test('slowdown becomes a traffic score on the usual scale; no data is null, never 0', () => {
  assert.equal(slowdownHazard(null), null);
  assert.equal(slowdownHazard({ slowdown: null }), null);
  assert.equal(slowdownHazard({ slowdown: 0.02 }).score, 0); // a real 0: free-flowing
  assert.equal(slowdownHazard({ slowdown: 0.3 }).score, 50);
  assert.equal(slowdownHazard({ slowdown: 0.6 }).score, 100);
  assert.equal(slowdownHazard({ slowdown: 1, closed: true }).score, 100);
});

const pred = { hotspot_prob: 0.4, risk_score: 80 };
const weather = { rainfall24h: 0, precipitationRate: 0, visibility: 10000, windGusts: 10, condition: 'Clear', lighting: 'Daylight', weatherCode: 0, weatherLabel: 'Clear' };

test('tile traffic fills the traffic part when the exact call has none; with neither it is missing (null)', () => {
  const tile = { slowdown: 0.3, closed: false, confidence: null };
  const withTile = scoreMmrPlace({ cellIndex: 0, pred, weather, traffic: { available: false }, tileTraffic: tile });
  assert.equal(withTile.components.traffic.score, 50);
  assert.equal(withTile.trafficTile.confidence, null);
  const none = scoreMmrPlace({ cellIndex: 0, pred, weather, traffic: { available: false }, tileTraffic: null });
  assert.equal(none.components.traffic, null); // dropped, its weight shared: not scored as 0
  const exact = scoreMmrPlace({ cellIndex: 0, pred, weather, traffic: { available: true, currentSpeed: 10, freeFlowSpeed: 40 }, tileTraffic: tile });
  assert.ok(exact.components.traffic.score > 90); // the exact tap call wins
});

test('old tile data is dropped (null) rather than shown as if current', () => {
  const t0 = Date.now();
  _setTiles(new Map([['a', { at: t0, cells: new Map([[7, { slowdown: 0.2, closed: false }]]) }]]));
  assert.equal(trafficAtCell(7, t0).slowdown, 0.2);
  assert.equal(trafficAtCell(7, t0).confidence, null);
  assert.equal(trafficAtCell(8, t0), null);
  assert.equal(trafficAtCell(7, t0 + STALE_MS + 1), null);
  _setTiles(new Map());
});

test('the TomTom free-tier guard stops requests at the limit and counts per month', () => {
  _setQuota({ tiles: LIMITS.tiles - 1 });
  assert.equal(takeQuota('tiles'), true);
  assert.equal(takeQuota('tiles'), false);
  assert.equal(takeQuota('segments'), true);
  _setQuota({}); // reset
  // 35 tiles every 15 minutes stays well inside the monthly free tile limit (200,000)
  assert.ok(tilesToFetch().length * 96 * 31 < 200000);
});
