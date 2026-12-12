import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { PbfReader } from 'pbf';
import { VectorTile } from '@mapbox/vector-tile';
import { config } from '../config/index.js';
import { CELLS, cellIndexExact } from './mmr/data.js';
import { saveQuota, takeQuota } from './tomtomQuota.js';

// Live traffic on the whole MMR map (TRD §19). Every 15 minutes the server fetches TomTom's Traffic
// Flow vector tiles that cover the road cells, reads each road line's "traffic_level" (current speed
// as a fraction of free-flow speed, 0–1) and gives every road cell the slowdown s = 1 − level.
// A cell no tile road passes through has NO traffic data (null) — never 0. Tiles carry no
// "confidence" value, so it is stored as null here; the exact tap call (traffic.js) keeps TomTom's.

export const ZOOM = 11; // main roads only; 35 tiles hold every road cell (tiles with none are skipped)
export const REFRESH_MS = 15 * 60 * 1000;
export const STALE_MS = 35 * 60 * 1000; // a tile that failed to refresh is dropped from the map after this
const tileUrl = (z, x, y) => `https://api.tomtom.com/traffic/map/4/tile/flow/relative/${z}/${x}/${y}.pbf?tileSize=512&key=${config.tomtomKey}`;

// ---- tile maths ----
export const tileOf = (lat, lng, z = ZOOM) => {
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const y = Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n);
  return { x, y };
};
/** lat/lng of a point inside a tile; (px, py) are in the tile's 0..extent grid. */
export function tilePoint(z, x, y, px, py, extent = 4096) {
  const n = 2 ** z;
  const lng = ((x + px / extent) / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / extent)) / n))) * 180) / Math.PI;
  return [lat, lng];
}

let tileList = null;
/** The tiles that contain at least one road cell: no request is wasted on sea or empty land. */
export function tilesToFetch() {
  if (!tileList) {
    const seen = new Map();
    for (const c of CELLS) {
      const t = tileOf(c.lat, c.lng);
      seen.set(`${t.x}/${t.y}`, t);
    }
    tileList = [...seen.values()].sort((a, b) => a.y - b.y || a.x - b.x);
  }
  return tileList;
}

/** Read a tile's road lines: [{ level, closed, roadType, line: [[lat, lng], …] }]. */
export function decodeTile(buffer, z, x, y) {
  const layer = new VectorTile(new PbfReader(buffer)).layers['Traffic flow'];
  const out = [];
  if (!layer) return out;
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i);
    if (f.type !== 2) continue; // lines only
    const p = f.properties;
    for (const part of f.loadGeometry()) {
      out.push({
        level: Number(p.traffic_level),
        closed: p.road_closure === true,
        roadType: p.road_type ?? null,
        line: part.map((g) => tilePoint(z, x, y, g.x, g.y, layer.extent)),
      });
    }
  }
  return out;
}

const metres = (a, b) => Math.hypot((a[0] - b[0]) * 110574, (a[1] - b[1]) * 105250);

/**
 * Give each road cell the slowdown of the TomTom road lines that run through it (length-weighted
 * mean over both directions; closed roads only count as closed). Returns Map(cellIndex → { slowdown, closed }).
 */
export function assignToCells(roads, cellOf = cellIndexExact) {
  const acc = new Map(); // cell -> { w, ws, closedW }
  const add = (cell, len, road) => {
    if (cell == null || !(len > 0)) return;
    const a = acc.get(cell) ?? { w: 0, ws: 0, closedW: 0, totalW: 0 };
    a.totalW += len;
    if (road.closed) a.closedW += len;
    else if (Number.isFinite(road.level)) {
      a.w += len;
      a.ws += len * (1 - Math.min(1, Math.max(0, road.level)));
    }
    acc.set(cell, a);
  };
  for (const road of roads) {
    const { line } = road;
    for (let i = 1; i < line.length; i++) {
      const len = metres(line[i - 1], line[i]);
      const steps = Math.max(1, Math.ceil(len / 100)); // sample every ~100 m so a line is credited to each cell it crosses
      for (let s = 0; s < steps; s++) {
        const t = (s + 0.5) / steps;
        add(cellOf(line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t), len / steps, road);
      }
    }
  }
  const out = new Map();
  for (const [cell, a] of acc) {
    if (a.closedW >= 0.5 * a.totalW) out.set(cell, { slowdown: 1, closed: true });
    else if (a.w > 0) out.set(cell, { slowdown: Math.round((a.ws / a.w) * 1000) / 1000, closed: false });
  }
  return out;
}

// ---- live state ----
const dir = new URL('../.cache/', import.meta.url);
const cacheFile = new URL('tomtom-tiles.json', dir);
const tiles = new Map(); // "x/y" -> { at, cells: Map(cellIndex -> { slowdown, closed }) }
let lastRun = { at: 0, fetched: 0, failed: 0, skipped: 0 };
let timer = null;
const listeners = new Set();
export const onTrafficUpdate = (fn) => listeners.add(fn);

/** Cell index → entry, rebuilt after every refresh so asking cell by cell is fast. */
let flat = new Map();
const rebuild = (now = Date.now()) => {
  flat = new Map();
  for (const t of tiles.values()) {
    if (now - t.at > STALE_MS) continue;
    for (const [i, c] of t.cells) flat.set(i, { ...c, at: t.at, confidence: null, source: 'tomtom-tiles' });
  }
};
/**
 * The tile traffic for one road cell, or null (no data / data too old / TomTom unreachable).
 * `confidence` is always null: tiles do not carry it.
 */
export const trafficAtCell = (i, now = Date.now()) => {
  const e = i == null ? null : flat.get(i);
  return e && now - e.at <= STALE_MS ? e : null;
};
export const trafficStatus = (now = Date.now()) => ({
  updatedAt: lastRun.at ? new Date(lastRun.at).toISOString() : null,
  cellsWithTraffic: flat.size,
  tilesTotal: tilesToFetch().length,
  lastRun: { fetched: lastRun.fetched, failed: lastRun.failed, skipped: lastRun.skipped },
  ageMin: lastRun.at ? Math.round((now - lastRun.at) / 60000) : null,
});

function loadCache() {
  try {
    if (!existsSync(cacheFile)) return;
    const j = JSON.parse(readFileSync(cacheFile, 'utf8'));
    if (j.zoom !== ZOOM) return;
    for (const [k, t] of Object.entries(j.tiles)) tiles.set(k, { at: t.at, cells: new Map(t.cells) });
    lastRun.at = Math.max(0, ...[...tiles.values()].map((t) => t.at));
  } catch {
    // no usable cache: fetch fresh
  }
}
function saveCache() {
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(cacheFile, JSON.stringify({ zoom: ZOOM, tiles: Object.fromEntries([...tiles].map(([k, t]) => [k, { at: t.at, cells: [...t.cells] }])) }));
  } catch {
    // keep going from memory
  }
}

async function fetchTile({ x, y }) {
  const res = await fetch(tileUrl(ZOOM, x, y), { signal: AbortSignal.timeout(config.httpTimeoutMs * 2) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Fetch every tile once. A tile that fails keeps its last data until it is STALE_MS old, then its cells go back to null. */
export async function refreshTileTraffic() {
  if (!config.tomtomKey) return trafficStatus();
  let fetched = 0, failed = 0, skipped = 0;
  const queue = [...tilesToFetch()];
  const worker = async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      if (!takeQuota('tiles')) {
        skipped++;
        continue;
      }
      try {
        const roads = decodeTile(await fetchTile(t), ZOOM, t.x, t.y);
        tiles.set(`${t.x}/${t.y}`, { at: Date.now(), cells: assignToCells(roads) });
        fetched++;
      } catch (err) {
        failed++;
        if (failed === 1) console.error(`TomTom traffic tiles: ${String(err.message).replace(config.tomtomKey, '***')}`);
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  lastRun = { at: fetched ? Date.now() : lastRun.at, fetched, failed, skipped };
  rebuild();
  saveCache();
  saveQuota();
  if (fetched) for (const fn of listeners) fn();
  return trafficStatus();
}

/** Start the 15-minute cycle. A recent saved copy is reused, so restarting the server does not spend requests. */
export function startTileTraffic() {
  if (timer || !config.tomtomKey) return;
  loadCache();
  rebuild();
  const wait = lastRun.at ? Math.max(0, REFRESH_MS - (Date.now() - lastRun.at)) : 0;
  const cycle = () => refreshTileTraffic().catch((err) => console.error(`TomTom traffic tiles: ${err.message}`));
  timer = setTimeout(function again() {
    cycle().finally(() => {
      timer = setTimeout(again, REFRESH_MS);
      timer.unref?.();
    });
  }, Math.max(wait, 3000));
  timer.unref?.();
}

/** For tests: set the live state directly. */
export function _setTiles(map) {
  tiles.clear();
  for (const [k, v] of map) tiles.set(k, v);
  rebuild();
}
