// v3 live reports and crowd speed: scoring rules (TRD §22–§24). Run: npm --prefix server test
import test from 'node:test';
import assert from 'node:assert/strict';
import { composite, weatherHazard, trafficHazard } from '../services/scoring.js';
import { MMR_WEIGHTS, scoreMmrPlace, timeHazard, modelPart, fastScore, crowdHazard } from '../services/mmr/score.js';
import { reportsPart, reportsScore, trust, freshness, reach, REPORT_TYPES } from '../services/reports.js';
import { speedsFrom, MIN_MOVE_M } from '../services/crowd.js';

const NOW = Date.UTC(2026, 11, 11, 6, 0); // 11:30 IST
const V2_WEIGHTS = { model: 0.4, weather: 0.25, traffic: 0.15, time: 0.2 };
const pred = { hotspot_prob: 0.4, risk_score: 91.2 };
const weather = { rainfall24h: 12, precipitationRate: 2, visibility: 6000, windGusts: 20, condition: 'Rainy', lighting: 'Daylight', weatherCode: 61, weatherLabel: 'Rain' };
const traffic = { available: true, currentSpeed: 18, freeFlowSpeed: 42, roadClosure: false };
const report = (o = {}) => ({ id: 'r1', user: 'u1', type: 'accident', lat: 19.04, lng: 72.86, gpsVerified: false, votes: [],
  createdAt: NOW, expiresAt: NOW + REPORT_TYPES.accident.lifetimeMin * 60000, ...o });

test('no reports nearby: score is exactly the v2 score', () => {
  for (const tr of [traffic, null]) {
    const v3 = scoreMmrPlace({ cellIndex: 0, pred, weather, traffic: tr, now: NOW });
    const v2 = composite({ model: modelPart(0, pred), weather: weatherHazard(weather, { lighting: false }), traffic: trafficHazard(tr), time: timeHazard(NOW) }, V2_WEIGHTS);
    assert.equal(v3.riskScore, v2.score);
    for (const k of Object.keys(V2_WEIGHTS)) assert.deepEqual(v3.components[k], v2.components[k]);
    assert.equal(v3.components.reports, null);
  }
  assert.equal(fastScore(80, 10, 30), fastScore(80, 10, 30, null, null));
  assert.equal(fastScore(80, 10, 30), Math.round(((0.4 * 80 + 0.25 * 10 + 0.2 * 30) / 0.85) * 10) / 10);
});

test('a nearby report adds a labelled, unverified part and raises the score', () => {
  const base = scoreMmrPlace({ cellIndex: 0, pred, weather, traffic, now: NOW });
  const part = reportsPart(19.04, 72.86, NOW, [report()]);
  assert.ok(part && part.score > 0);
  assert.match(part.factors[0].detail, /unverified user report/);
  const withRep = scoreMmrPlace({ cellIndex: 0, pred, weather, traffic, now: NOW, reports: part });
  assert.ok(withRep.riskScore > base.riskScore);
  assert.equal(withRep.components.reports.weight, Math.round((MMR_WEIGHTS.reports / 1.15) * 100) / 100);
});

test('reports fade with distance and are gone beyond 750 m', () => {
  assert.equal(reach(100), 1);
  assert.ok(reach(450) > 0 && reach(450) < 1);
  assert.equal(reach(750), 0);
  assert.equal(reportsPart(19.04 + 0.008, 72.86, NOW, [report()]), null); // ~885 m north
  assert.equal(reportsScore(19.04 + 0.008, 72.86, NOW, [report()]), null);
});

test('reports fade over their lifetime and expire', () => {
  const r = report();
  assert.equal(freshness(r, NOW), 1);
  assert.ok(Math.abs(freshness(r, r.expiresAt - 1) - 0.3) < 0.01);
  assert.equal(reportsPart(19.04, 72.86, r.expiresAt + 1, [r]), null);
});

test('GPS-verified and confirmed reports are trusted more; "gone" votes lower trust', () => {
  const plainTrust = trust(report());
  assert.equal(plainTrust, 0.6);
  assert.ok(trust(report({ gpsVerified: true })) > plainTrust);
  assert.ok(trust(report({ votes: [{ user: 'a', value: 'still' }, { user: 'b', value: 'still' }] })) > plainTrust);
  assert.ok(trust(report({ votes: [{ user: 'a', value: 'gone' }] })) < plainTrust);
});

test('several reports never push the part above 100', () => {
  const many = Array.from({ length: 6 }, (_, i) => report({ id: `r${i}`, gpsVerified: true }));
  const part = reportsPart(19.04, 72.86, NOW, many);
  assert.ok(part.score <= 100);
  assert.ok(part.factors.reduce((s, f) => s + f.points, 0) <= 100.5);
});

test('crowd speed: speeds from consecutive points, with the stationary and accuracy filters', () => {
  const t0 = NOW;
  const pts = [{ lat: 19.0, lng: 72.9, t: t0 }, { lat: 19.0 + 250 / 110574, lng: 72.9, t: t0 + 30000 }]; // 250 m in 30 s = 30 km/h
  const ok = speedsFrom(null, pts, { moved: 500 });
  assert.equal(ok.samples.length, 1);
  assert.ok(Math.abs(ok.samples[0].speedKmh - 30) < 0.5);
  assert.deepEqual(speedsFrom(null, pts, { moved: MIN_MOVE_M - 1 }).skipped, ['stationary']);
  assert.deepEqual(speedsFrom(null, [pts[0], { ...pts[1], accuracy: 200 }], { moved: 500 }).skipped, ['inaccurate']);
  assert.deepEqual(speedsFrom(null, [pts[0], { ...pts[1], t: t0 + 1000 }], { moved: 500 }).skipped, ['too soon']);
});

test('crowd hazard reads like TomTom slowdown and stands in only when TomTom has no data', () => {
  const jam = crowdHazard({ speedKmh: 8, expectedKmh: 40, trips: 2, simulated: false });
  assert.ok(jam.score > 90);
  assert.equal(crowdHazard({ speedKmh: 45, expectedKmh: 40, trips: 1 }).score, 0);
  const crowd = { speedKmh: 8, expectedKmh: 40, trips: 1, simulated: true };
  const viaCrowd = scoreMmrPlace({ cellIndex: 0, pred, weather, traffic: { available: false }, now: NOW, crowd });
  assert.ok(viaCrowd.components.traffic.score > 90);
  assert.match(viaCrowd.reasons.find((r) => r.key === 'crowd').detail, /simulated/);
  const viaTomTom = scoreMmrPlace({ cellIndex: 0, pred, weather, traffic, now: NOW, crowd });
  assert.equal(viaTomTom.components.traffic.score, trafficHazard(traffic).score);
});

test('live events can be fetched by number when a link cannot stream them', async () => {
  const { broadcast, eventsSince } = await import('../services/live.js');
  const start = eventsSince(-1);
  assert.equal(start.reset, true);
  broadcast('report:new', { id: 'x' });
  broadcast('report:remove', { id: 'x' });
  const got = eventsSince(start.seq);
  assert.deepEqual(got.events.map((e) => e.event), ['report:new', 'report:remove']);
  assert.equal(got.reset, false);
  assert.equal(eventsSince(got.seq).events.length, 0);
});
