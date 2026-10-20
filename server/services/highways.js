import { readFileSync } from 'node:fs';
import { buildFeatures, predictBatch } from './model.js';
import { composite, historyHazard, modelComponent, roadHazard, weatherHazard } from './scoring.js';
import { districtFor } from './districts.js';
import { gridWeather } from './grid.js';

// Statewide view: major highways (TRD §4d). Each ~10 km segment is scored with the same statewide
// composite as the weather grid, using the grid's cached weather at the nearest grid point
// (no extra weather or TomTom calls). Tapping a highway still uses the normal probe.

export const HIGHWAYS = JSON.parse(readFileSync(new URL('../data/highways.geo.json', import.meta.url), 'utf8'));

const FREE_FLOW = { score: 0, factors: [] };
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
      traffic: FREE_FLOW,
      road: roadHazard(ROAD(s.route)),
      history: historyHazard(districtFor(s.lat, s.lng)),
    });
    scores[s.id] = { score: c.score, summary: c.summary, condition: w.condition, precipitationRate: w.precipitationRate };
  });
  latest = { updatedAt: new Date(), scores };
  return latest;
}
