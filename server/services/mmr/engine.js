import MmrSnapshot from '../../models/MmrSnapshot.js';
import { REGIONS } from '../../config/regions.js';
import { fetchWeatherForAll } from '../weather.js';
import { fetchTraffic } from '../traffic.js';
import { mmrMeta, predictMmrBatch } from '../model.js';
import { landslide, weatherHazard } from '../scoring.js';
import { AREAS, AREA_PROPS, BLACKSPOTS, CELLS, FEATURES, MMR_BOUNDS, cellAt, cellIndexById, insideMmr, rowsFor } from './data.js';
import { HILL_GRADIENT_PCT, fastScore, scoreMmrPlace, setImportance, slopeFactor, timeHazard } from './score.js';

// Live MMR state (TRD §19): weather on a ~0.1° grid (one batched Open-Meteo call, cached 10 min),
// the hotspot model over every road cell (served live by FastAPI), the composite surface,
// black-spot scores (stored for trends) and per-area summaries.

const WEATHER_TTL_MS = 10 * 60 * 1000;
const r1 = (n) => Math.round(n * 10) / 10;

export const WEATHER_POINTS = (() => {
  const step = REGIONS.mmr.weatherDeg;
  const [[s, w], [n, e]] = MMR_BOUNDS;
  const pts = [];
  for (let lat = s + step / 2; lat < n; lat += step)
    for (let lng = w + step / 2; lng < e; lng += step) {
      // keep points inside the border, or within ~half a step of it (coastline, thin parts)
      const near = [[0, 0], [step / 2, 0], [-step / 2, 0], [0, step / 2], [0, -step / 2]].some(([a, b]) => insideMmr(lat + a, lng + b));
      if (near) pts.push({ lat: Math.round(lat * 1000) / 1000, lng: Math.round(lng * 1000) / 1000 });
    }
  return pts;
})();

const nearestPoint = (lat, lng) => {
  let best = 0;
  let bestD = Infinity;
  WEATHER_POINTS.forEach((p, i) => {
    const d = (p.lat - lat) ** 2 + ((p.lng - lng) * 0.945) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
};
const CELL_WEATHER = CELLS.map((c) => nearestPoint(c.lat, c.lng));

let weatherCache = { at: 0, data: null };
let weatherFailedAt = 0; // after a failed fetch, wait a minute before asking Open-Meteo again (it may be rate-limiting us)
let preds = null; // { hotspot_prob[], risk_score[] } aligned with CELLS
let meta = null;
let latest = null;
let inFlight = null;

export const mmrModelMeta = () => meta;
export const latestMmr = () => latest;

const WEATHER_RETRY_MS = 60 * 1000;
const noWeather = () => WEATHER_POINTS.map(() => ({ error: 'weather feed unavailable' }));

async function weatherNow() {
  const stale = !weatherCache.data || Date.now() - weatherCache.at > WEATHER_TTL_MS;
  if (stale && Date.now() - weatherFailedAt > WEATHER_RETRY_MS) {
    const data = await fetchWeatherForAll(WEATHER_POINTS);
    if (data.some((w) => !w.error)) weatherCache = { at: Date.now(), data };
    else weatherFailedAt = Date.now();
  }
  return weatherCache.data ?? noWeather(); // last good data if there is any (even if stale), else "no weather"
}

export const weatherAt = async (lat, lng) => (await weatherNow())[nearestPoint(lat, lng)];

async function modelNow() {
  try {
    // Re-read each refresh so a retrained model's evaluation shows up without restarting the API; the
    // model's own feature list decides which columns of cells.json are sent.
    meta = (await mmrMeta().catch(() => null)) ?? meta;
    const feats = meta?.features ?? FEATURES;
    preds = await predictMmrBatch(feats, rowsFor(feats));
    setImportance(meta?.importance);
  } catch (err) {
    console.error(`MMR model service: ${err.message}`);
    if (!preds) return null;
  }
  return preds;
}

export const predFor = (i) => (preds ? { hotspot_prob: preds.hotspot_prob[i], risk_score: preds.risk_score[i] } : null);

const pctile = (arr, p) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};

/** Recompute everything live. Concurrent callers share one run. */
export function refreshMmr() {
  if (!inFlight) {
    inFlight = (async () => {
      const now = Date.now();
      const [weather, p] = await Promise.all([weatherNow(), modelNow()]);
      const time = timeHazard(now);
      const wScore = weather.map((w) => (w.error ? null : weatherHazard(w, { lighting: false }).score));

      // No weather → the cell is scored from the model and time alone (weights shared); with neither
      // the model nor weather there is nothing meaningful to show.
      const scores = CELLS.map((c, i) => {
        const ws = wScore[CELL_WEATHER[i]];
        if (ws == null && !p) return null;
        return fastScore(p ? p.risk_score[i] : null, ws, time?.score ?? null);
      });
      const landslides = [];
      CELLS.forEach((c, i) => {
        const w = weather[CELL_WEATHER[i]];
        if (c.gradient >= HILL_GRADIENT_PCT && !w.error) landslides.push([i, landslide(w.rainfall24h, slopeFactor(c.gradient)).score]);
      });

      const spots = BLACKSPOTS.map((b) => {
        const idx = cellIndexById(b.cell);
        const s = scoreMmrPlace({ cellIndex: idx, pred: idx != null ? predFor(idx) : null,
          weather: weather[nearestPoint(b.lat, b.lng)], traffic: null, now });
        return { id: b.id, snapshot: s };
      });
      MmrSnapshot.insertMany(
        spots.map(({ id, snapshot: s }) => ({ slug: `bs-${id}`, createdAt: new Date(now), status: s.status, riskScore: s.riskScore ?? null,
          landslideScore: s.landslideScore, summary: s.summary,
          components: Object.fromEntries(Object.entries(s.components ?? {}).map(([k, v]) => [k, v && { score: v.score, weight: v.weight }])) })),
      ).catch((err) => console.error(`MMR snapshots: ${err.message}`));

      // Per-area summaries: model risk (static road layout) and live score.
      const byArea = new Map(AREAS.features.map((a) => [a.properties.id, { model: [], live: [] }]));
      CELLS.forEach((c, i) => {
        const a = byArea.get(c.area);
        if (!a) return;
        if (p) a.model.push(p.risk_score[i]);
        if (scores[i] != null) a.live.push(scores[i]);
      });
      const areas = Object.fromEntries(
        [...byArea].map(([id, a]) => [id, {
          cells: a.model.length || a.live.length,
          modelMean: a.model.length ? r1(a.model.reduce((s, v) => s + v, 0) / a.model.length) : null,
          modelP90: r1(pctile(a.model, 0.9) ?? 0) || null,
          liveMean: a.live.length ? r1(a.live.reduce((s, v) => s + v, 0) / a.live.length) : null,
        }]),
      );

      latest = {
        updatedAt: new Date(now),
        modelAvailable: Boolean(p),
        weatherAvailable: weather.some((w) => !w.error),
        scores,
        model: p ? p.risk_score : null,
        landslides,
        time,
        weather: WEATHER_POINTS.map((pt, i) => ({ ...pt, ok: !weather[i].error, precipitationRate: weather[i].precipitationRate ?? null,
          rainfall24h: weather[i].rainfall24h ?? null, condition: weather[i].condition ?? null, score: wScore[i] })),
        blackspots: spots,
        areas,
      };
      return latest;
    })().finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
}

// ---- a tapped road (TRD §15): probe.js has already snapped it and measured terrain ----
const metres = (a, b) => Math.hypot((a.lat - b.lat) * 110574, (a.lng - b.lng) * 105250);

export async function scoreMmrProbe(location, weather, traffic) {
  if (!preds) await modelNow();
  const cell = cellAt(location.lat, location.lng);
  const idx = cell ? cell.i : null;
  const near = BLACKSPOTS.map((b) => ({ b, d: metres(b, location) })).sort((a, b) => a.d - b.d)[0];
  const area = cell ? AREA_PROPS[cell.area] : null;
  location.region = [location.region?.split(', ')[0], area?.name].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', ');
  location.mmr = {
    cell: cell ? { id: cell.id, area: cell.area, areaName: area?.name ?? null, policeUnitLabel: area?.policeUnitLabel ?? null } : null,
    nearestBlackspot: near && near.d <= 1000 ? { id: near.b.id, place: near.b.place, distanceM: Math.round(near.d),
      deaths: near.b.deaths, crashes: near.b.crashes } : null,
  };
  return scoreMmrPlace({ cellIndex: idx, pred: idx != null ? predFor(idx) : null, weather, traffic,
    landslideSlope: location.isLandslideZone ? location.slopeRiskFactor : null });
}

// ---- one black spot with live traffic (card open) ----
const spotCache = new Map();
const SPOT_TTL_MS = 5 * 60 * 1000;

export async function scoreSpot(id) {
  const b = BLACKSPOTS.find((s) => s.id === id);
  if (!b) return null;
  const hit = spotCache.get(id);
  if (hit && Date.now() - hit.at < SPOT_TTL_MS) return hit.item;
  if (!preds) await modelNow();
  const idx = cellIndexById(b.cell);
  const [w, traffic] = await Promise.all([weatherAt(b.lat, b.lng), fetchTraffic({ lat: b.lat, lng: b.lng })]);
  const snapshot = scoreMmrPlace({ cellIndex: idx, pred: idx != null ? predFor(idx) : null, weather: w, traffic });
  const item = { location: blackspotLocation(b), snapshot };
  spotCache.set(id, { at: Date.now(), item });
  return item;
}

export function blackspotLocation(b) {
  return {
    slug: `bs-${b.id}`,
    kind: 'blackspot',
    name: b.place,
    region: [b.areaName, b.road && b.road !== b.roadType ? b.road : null].filter(Boolean).join(' · '),
    lat: b.lat,
    lng: b.lng,
    roadType: { NH: 'National Highway', SH: 'State Highway', OR: 'City road', MDR: 'District road', EW: 'Expressway' }[b.roadType] ?? b.roadType,
    locationDetail: 'Intersection',
    blackspot: b,
  };
}
