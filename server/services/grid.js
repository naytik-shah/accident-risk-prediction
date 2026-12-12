import { readFileSync } from 'node:fs';
import { fetchWeatherForAll } from './weather.js';
import { buildFeatures, predictBatch } from './model.js';
import { composite, historyHazard, modelComponent, roadHazard, weatherHazard } from './scoring.js';
import { districtFor } from './districts.js';

// Statewide coverage: a regular grid of points inside the Maharashtra border.
// Each cell gets live weather + the model, scored with the same composite as
// the 18 locations but with a generic road profile and traffic assumed
// free-flowing (TomTom's free tier can't cover ~90 extra calls per refresh). Used only to paint the
// statewide surface — the 18 locations stay the clickable detail points.

export const BOUNDARY = JSON.parse(readFileSync(new URL('../data/maharashtra.geo.json', import.meta.url), 'utf8'));
const RINGS = BOUNDARY.geometry.coordinates.map((poly) => poly[0]);

const SPACING = 0.55; // degrees ≈ 60 km
const WEATHER_TTL_MS = 10 * 60 * 1000; // Open-Meteo updates every 15 min; keeps us well inside its free quota

const GENERIC_ROAD = {
  roadType: 'State Highway',
  speedLimit: 60,
  locationDetail: 'Straight Road',
  trafficSignal: false,
  junction: false,
  crossing: false,
  isLandslideZone: false,
};

function inside([x, y], ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function buildGrid() {
  const xs = RINGS.flat().map((p) => p[0]);
  const ys = RINGS.flat().map((p) => p[1]);
  const pts = [];
  for (let lat = Math.min(...ys) + SPACING / 2; lat < Math.max(...ys); lat += SPACING) {
    for (let lng = Math.min(...xs) + SPACING / 2; lng < Math.max(...xs); lng += SPACING) {
      const p = [Math.round(lng * 1000) / 1000, Math.round(lat * 1000) / 1000];
      if (RINGS.some((r) => inside(p, r))) pts.push({ lat: p[1], lng: p[0] });
    }
  }
  return pts;
}

export const GRID = buildGrid();


let weatherCache = { at: 0, data: null };
let latest = { updatedAt: null, cells: [] };

export const latestGrid = () => latest;
/** The grid's cached live weather, reused by the highways layer so it costs no extra API calls (TRD §4d). */
export const gridWeather = () => ({ points: GRID, data: weatherCache.data });

export async function refreshGrid() {
  if (!weatherCache.data || Date.now() - weatherCache.at > WEATHER_TTL_MS) {
    const data = await fetchWeatherForAll(GRID);
    if (data.some((w) => !w.error)) weatherCache = { at: Date.now(), data };
  }
  const weather = weatherCache.data ?? GRID.map(() => ({ error: 'no data' }));
  const ok = GRID.map((p, i) => ({ ...p, w: weather[i] })).filter((c) => !c.w.error);

  let preds = [];
  try {
    preds = await predictBatch(ok.map((c) => buildFeatures(GENERIC_ROAD, c.w)));
  } catch {
    preds = [];
  }
  const road = roadHazard(GENERIC_ROAD);
  const cells = ok.map((c, i) => {
    const s = composite({
      model: modelComponent(preds[i]),
      weather: weatherHazard(c.w),
      traffic: null, // no live traffic in the statewide grid: missing, not "free flowing"
      road,
      history: historyHazard(districtFor(c.lat, c.lng)),
    });
    return {
      lat: c.lat,
      lng: c.lng,
      score: s.score,
      weatherScore: s.components.weather.score,
      condition: c.w.condition,
      precipitationRate: c.w.precipitationRate,
      rainfall24h: c.w.rainfall24h,
    };
  });
  latest = { updatedAt: new Date(), cells };
  return latest;
}
