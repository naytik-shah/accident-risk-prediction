import { readFileSync } from 'node:fs';

// Maharashtra districts with official crash history (built by data/build_districts.py).
export const DISTRICTS = JSON.parse(readFileSync(new URL('../data/districts.geo.json', import.meta.url), 'utf8'));

function inRing([x, y], ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

const bboxes = DISTRICTS.features.map((f) => {
  const pts = f.geometry.coordinates.flatMap((p) => p[0]);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
});

/** District properties for a point, or null if outside every district. */
export function districtAt(lat, lng) {
  for (let i = 0; i < DISTRICTS.features.length; i++) {
    const [x0, y0, x1, y1] = bboxes[i];
    if (lng < x0 || lng > x1 || lat < y0 || lat > y1) continue;
    const f = DISTRICTS.features[i];
    if (f.geometry.coordinates.some((poly) => inRing([lng, lat], poly[0]))) return f.properties;
  }
  return null;
}

/** Nearest district by bbox centre — fallback for points on the simplified border. */
export function nearestDistrict(lat, lng) {
  let best = null;
  let bestD = Infinity;
  DISTRICTS.features.forEach((f, i) => {
    const [x0, y0, x1, y1] = bboxes[i];
    const d = ((x0 + x1) / 2 - lng) ** 2 + ((y0 + y1) / 2 - lat) ** 2;
    if (d < bestD) {
      bestD = d;
      best = f.properties;
    }
  });
  return best;
}

export const districtFor = (lat, lng) => districtAt(lat, lng) ?? nearestDistrict(lat, lng);

// OSM / old names → our district names.
const ALIASES = {
  ahmadnagar: 'Ahmednagar', ahilyanagar: 'Ahmednagar', aurangabad: 'Chhatrapati Sambhajinagar', bid: 'Beed',
  buldana: 'Buldhana', gondiya: 'Gondia', osmanabad: 'Dharashiv', raigarh: 'Raigad',
  'mumbai city': 'Mumbai', 'mumbai suburban': 'Mumbai',
};
const BY_NAME = new Map(DISTRICTS.features.map((f) => [f.properties.name.toLowerCase(), f.properties]));

/** District by name as OSM/Nominatim reports it (e.g. "Thane", "Ahmadnagar District"). */
export function districtByName(raw) {
  if (!raw) return null;
  const key = raw.toLowerCase().replace(/\s+district$/, '').trim();
  return BY_NAME.get(key) ?? BY_NAME.get((ALIASES[key] ?? '').toLowerCase()) ?? null;
}
