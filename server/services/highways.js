import { readFileSync } from 'node:fs';
import { buildFeatures, predictBatch } from './model.js';
import { composite, historyHazard, modelComponent, roadHazard, slowdownHazard, weatherHazard } from './scoring.js';
import { districtFor } from './districts.js';
import { gridWeather } from './grid.js';
import { cellIndexExact } from './mmr/data.js';
import { trafficAtCell } from './tiletraffic.js';

// Statewide view: major highways (TRD §4d). Each ~10 km segment is scored with the same statewide
// composite as the weather grid, using the grid's cached weather at the nearest grid point
// (no extra weather or TomTom calls). Tapping a highway still uses the normal probe.

export const HIGHWAYS = JSON.parse(readFileSync(new URL('../data/highways.geo.json', import.meta.url), 'utf8'));

/**
 * Live traffic for one ~10 km stretch from TomTom's whole-map tiles: the mean slowdown of the MMR road
 * cells its line passes through. Outside MMR (no tiles) or with no data it is null — not "free flowing".
 */
export function segmentTraffic(seg) {
  const cells = new Set();
  for (const [lng, lat] of seg.coords ?? []) {
    const i = cellIndexExact(lat, lng);
    if (i != null) cells.add(i);
  }
  const found = [...cells].map((i) => trafficAtCell(i)).filter(Boolean);
  if (!found.length) return null;
  const closed = found.filter((f) => f.closed).length > found.length / 2;
  return { slowdown: found.reduce((s, f) => s + f.slowdown, 0) / found.length, closed, cells: found.length };
}
const ROAD = (route) => ({
  roadType: 'National Highway',
  speedLimit: route === 'samruddhi' || route === 'mumbai-pune-expressway' ? 100 : 80,
  locationDetail: 'Straight Road',
  trafficSignal: false,
  junction: false,
  crossing: false,
  isLandslideZone: false,
});

let latest = { updatedAt: null, scores: {} };
export const latestHighways = () => latest;

function nearest(points, lat, lng) {
  let best = 0;
  let bestD = Infinity;
  points.forEach((p, i) => {
    const d = (p.lat - lat) ** 2 + (p.lng - lng) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

export async function refreshHighways() {
  const { points, data } = gridWeather();
  if (!data) return latest;
  const segs = HIGHWAYS.segments.map((s) => ({ s, w: data[nearest(points, s.lat, s.lng)] })).filter((x) => !x.w?.error);
  let preds = [];
  try {
    preds = await predictBatch(segs.map(({ s, w }) => buildFeatures(ROAD(s.route), w)));
  } catch {
    preds = [];
  }
  const scores = {};
  segs.forEach(({ s, w }, i) => {
    const c = composite({
      model: modelComponent(preds[i]),
      weather: weatherHazard(w),
      traffic: slowdownHazard(segmentTraffic(s)),
      road: roadHazard(ROAD(s.route)),
      history: historyHazard(districtFor(s.lat, s.lng)),
    });
    scores[s.id] = { score: c.score, summary: c.summary, condition: w.condition, precipitationRate: w.precipitationRate };
  });
  latest = { updatedAt: new Date(), scores };
  return latest;
}
