import { existsSync, readFileSync } from 'node:fs';

// Static MMR data built by server/data/mmr/*.py (TRD §12-§17). Loaded once at start-up.

const file = (name) => new URL(`../../data/mmr/${name}`, import.meta.url);
const json = (name) => JSON.parse(readFileSync(file(name), 'utf8'));

/** Minimal CSV parser (quoted fields with commas, no embedded newlines). */
export function parseCsv(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const out = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') {
        out.push(cur);
        cur = '';
      } else cur += ch;
    }
    out.push(cur);
    rows.push(out);
  }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

export const MMR_BORDER = json('mmr.geo.json');
export const AREAS = json('areas.geo.json');
export const INSIGHTS = existsSync(file('insights.json')) ? json('insights.json') : null;

const RINGS = (MMR_BORDER.geometry.type === 'Polygon' ? [MMR_BORDER.geometry.coordinates] : MMR_BORDER.geometry.coordinates).map((p) => p[0]);

function inRing([x, y], ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
export const insideMmr = (lat, lng) => RINGS.some((r) => inRing([lng, lat], r));

export const MMR_BOUNDS = (() => {
  let s = 90, n = -90, w = 180, e = -180;
  for (const r of RINGS)
    for (const [x, y] of r) {
      s = Math.min(s, y); n = Math.max(n, y); w = Math.min(w, x); e = Math.max(e, x);
    }
  return [[s, w], [n, e]];
})();

// ---- road cells (features for the hotspot model) ----
const cellsJson = json('cells.json');
export const CELL_META = cellsJson.meta;
const C = cellsJson.cells;
export const FEATURES = CELL_META.features;
export const CELLS = C.id.map((id, i) => ({
  i,
  id,
  lat: C.lat[i],
  lng: C.lng[i],
  area: C.area[i],
  unit: C.unit[i],
  elevation: C.elevation[i],
  label: C.label[i],
  blackspots: C.blackspots[i] ? C.blackspots[i].split(';') : [],
  gradient: C.X.gradient[i],
}));
// Rows for exactly the features a model was trained on (it may use a subset of cells.json's columns).
const rowCache = new Map();
export function rowsFor(features) {
  const key = features.join('|');
  if (!rowCache.has(key)) {
    const cols = features.map((f) => {
      if (!C.X[f]) throw new Error(`cells.json has no feature '${f}'`);
      return C.X[f];
    });
    rowCache.set(key, C.id.map((_, i) => cols.map((col) => col[i])));
  }
  return rowCache.get(key);
}
export const featureValue = (i, f) => C.X[f][i];
const byId = new Map(C.id.map((id, i) => [id, i]));
export const cellIndexById = (id) => byId.get(Number(id)) ?? null;

/** The index of the road cell that contains this point exactly, else null (no nearest-cell guess). */
export function cellIndexExact(lat, lng) {
  const [lat0, lng0] = CELL_META.origin;
  const d = CELL_META.cellDeg;
  return byId.get(Math.floor((lat - lat0) / d) * CELL_META.nCols + Math.floor((lng - lng0) / d)) ?? null;
}

/** The road cell under a point (or the nearest road cell within ~1 km), else null. */
export function cellAt(lat, lng) {
  const [lat0, lng0] = CELL_META.origin;
  const d = CELL_META.cellDeg;
  const r = Math.floor((lat - lat0) / d);
  const c = Math.floor((lng - lng0) / d);
  if (byId.has(r * CELL_META.nCols + c)) return CELLS[byId.get(r * CELL_META.nCols + c)];
  let best = null;
  let bestD = Infinity;
  for (let dr = -2; dr <= 2; dr++)
    for (let dc = -2; dc <= 2; dc++) {
      const i = byId.get((r + dr) * CELL_META.nCols + (c + dc));
      if (i == null) continue;
      const dd = (CELLS[i].lat - lat) ** 2 + (CELLS[i].lng - lng) ** 2;
      if (dd < bestD) {
        bestD = dd;
        best = CELLS[i];
      }
    }
  return best;
}

// Which side of each feature is "risky": compare black-spot cells with all cells.
const n = CELLS.length;
export const FEATURE_STATS = Object.fromEntries(
  FEATURES.map((f) => {
    const v = C.X[f];
    const sorted = [...v].sort((a, b) => a - b);
    const q = (p) => sorted[Math.min(n - 1, Math.floor(p * n))];
    let posSum = 0;
    let posN = 0;
    let all = 0;
    for (let i = 0; i < n; i++) {
      all += v[i];
      if (C.label[i]) {
        posSum += v[i];
        posN++;
      }
    }
    return [f, { p20: q(0.2), p80: q(0.8), p50: q(0.5), direction: posN && posSum / posN < all / n ? -1 : 1 }];
  }),
);

// ---- black spots (Highway Police 2021-23) inside MMR ----
const areaName = Object.fromEntries(AREAS.features.map((a) => [a.properties.id, a.properties]));
export const BLACKSPOTS = parseCsv(readFileSync(file('blackspots_mmr.csv'), 'utf8')).map((r) => {
  const int = (v) => (v === '' ? null : Number(v));
  const years = Object.fromEntries(['2021', '2022', '2023'].map((y) => [y, { crashes: int(r[`crashes_${y}`]), deaths: int(r[`deaths_${y}`]) }]));
  return {
    id: r.id,
    unit: r.unit,
    roadType: r.road_type,
    road: r.road,
    policeStation: r.police_station,
    place: r.place,
    lat: Number(r.snap_lat),
    lng: Number(r.snap_lng),
    reportedLat: Number(r.lat),
    reportedLng: Number(r.lng),
    approx: r.approx === '1',
    crashes: int(r.crashes_total) ?? 0,
    deaths: int(r.deaths_total) ?? 0,
    years,
    totals2122Only: r.flags.includes('totals_2021_22_only'),
    area: r.area,
    areaName: areaName[r.area]?.name ?? '',
    cell: Number(r.cell),
  };
});

export const AREA_PROPS = areaName;
