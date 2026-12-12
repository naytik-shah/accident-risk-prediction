import MmrSnapshot from '../../models/MmrSnapshot.js';
import { REGIONS } from '../../config/regions.js';
import { fetchWeatherForAll } from '../weather.js';
import { fetchTraffic } from '../traffic.js';
import { mmrMeta, predictMmrBatch } from '../model.js';
import { landslide, weatherHazard } from '../scoring.js';
import { AREAS, AREA_PROPS, BLACKSPOTS, CELLS, FEATURES, MMR_BOUNDS, cellAt, cellIndexById, insideMmr, rowsFor } from './data.js';
import { slowdownHazard } from '../scoring.js';
import { HILL_GRADIENT_PCT, crowdHazard, fastScore, scoreMmrPlace, setImportance, slopeFactor, timeHazard } from './score.js';
import { REACH_M, activeReports, metres as reportMetres, reportsPart, reportsScore, trafficEvidence } from '../reports.js';
import { cellSpeeds, crowdAtCell } from '../crowd.js';
import { ACCIDENT_REPORT_M, CALIBRATION, currentBaseRate, regionNow, reportsMultiplier, roadMultiple, setBaseRate, timeMultiplier, trafficMultiplier, weatherMultiplier } from './multipliers.js';
import { trafficAtCell, trafficStatus } from '../tiletraffic.js';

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
let surfaceInputs = null; // v3: per-cell model / weather / time scores of the last refresh, so live reports can patch cells
let lastWeather = null;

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
    setBaseRate(meta?.base_rate);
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
      // v3: live user reports and crowd trip speeds tint the cells they touch (TRD §23–§24).
      const reps = activeReports();
      const speeds = cellSpeeds(now);
      surfaceInputs = { model: p ? p.risk_score : null, ws: CELLS.map((c, i) => wScore[CELL_WEATHER[i]]), time: time?.score ?? null };
      lastWeather = weather;
      const scores = CELLS.map((c, i) => cellScore(i, now, reps, speeds));
      // "Live now" layer (new colour system): road × time × weather × traffic × reports for every cell, so the map can be
      // coloured by what is true right now. Weather is the nearest grid point's; traffic is the whole-map tile slowdown.
      let liveScores = null;
      if (CALIBRATION === 'new' && p) {
        const tx = timeMultiplier(now).x;
        const accidents = reps.filter((r) => r.type === 'accident');
        liveScores = CELLS.map((c, i) => {
          const tile = trafficAtCell(i, now);
          const slow = tile ? (tile.closed ? null : tile.slowdown) : null;
          const wx = weatherMultiplier(weather[CELL_WEATHER[i]], { speedRatio: slow == null ? null : 1 - slow, now }).x;
          const near = accidents.some((r) => reportMetres(c.lat, c.lng, r.lat, r.lng) <= ACCIDENT_REPORT_M);
          return Math.round(roadMultiple(p.hotspot_prob[i]) * tx * wx * trafficMultiplier(slow).x * reportsMultiplier(near).x * 100) / 100;
        });
      }
      const landslides = [];
      CELLS.forEach((c, i) => {
        const w = weather[CELL_WEATHER[i]];
        if (c.gradient >= HILL_GRADIENT_PCT && !w.error) landslides.push([i, landslide(w.rainfall24h, slopeFactor(c.gradient)).score]);
      });

      const spots = BLACKSPOTS.map((b) => {
        const idx = cellIndexById(b.cell);
        const s = scoreMmrPlace({ cellIndex: idx, pred: idx != null ? predFor(idx) : null,
          weather: weather[nearestPoint(b.lat, b.lng)], traffic: null, now,
          reports: reps.length ? reportsPart(b.lat, b.lng, now, reps) : null, crowd: crowdAtCell(idx, speeds),
          trafficReports: reps.length ? trafficEvidence(b.lat, b.lng, now, reps) : null, tileTraffic: trafficAtCell(idx, now) });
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
        traffic: trafficStatus(),
        calibration: CALIBRATION === 'new' ? 'multiple' : 'score',
        baseRate: currentBaseRate(),
        now: CALIBRATION === 'new' ? regionNow(weather, now) : null,
        scores,
        liveScores,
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

/** One surface cell's live score from the last refresh's inputs plus current reports / crowd speeds. */
function cellScore(i, now, reps, speeds) {
  // New colour system: the map shows the road itself (hotspot probability ÷ base rate), which live
  // conditions do not change, so reports and trips never repaint it. They show up on the card's arrow.
  if (CALIBRATION === 'new') return preds ? roadMultiple(preds.hotspot_prob[i]) : null;
  const { model, ws, time } = surfaceInputs;
  if (ws[i] == null && !model) return null;
  const c = CELLS[i];
  const rep = reps.length ? reportsScore(c.lat, c.lng, now, reps) : null;
  const crowd = speeds.get(i);
  // Trip speeds and reported heavy traffic both stand in for traffic (the stronger one counts).
  const clue = reps.length ? trafficEvidence(c.lat, c.lng, now, reps)?.score ?? null : null;
  const trips = crowd ? crowdHazard(crowd).score : null;
  // TomTom's whole-map tiles come first; without them (or with none for this road) the user clues stand in.
  const tile = slowdownHazard(trafficAtCell(i, now))?.score ?? null;
  return fastScore(model ? model[i] : null, ws[i], time, rep, tile ?? (trips != null || clue != null ? Math.max(trips ?? 0, clue ?? 0) : null));
}

/**
 * v3 (TRD §25): after a report or trip changes, re-score only the surface cells and black spots near
 * the given points, update the live state in place and return the patch to push to every map.
 */
export function applyLive(points, cellIdx = []) {
  if (!latest || !surfaceInputs) return null;
  const now = Date.now();
  const reps = activeReports();
  const speeds = cellSpeeds(now);
  const touched = new Set(cellIdx);
  const reach = REACH_M + 300; // cover cells a removed report used to reach
  if (points.length) {
    CELLS.forEach((c, i) => {
      if (points.some((p) => Math.abs(p.lat - c.lat) < 0.012 && Math.abs(p.lng - c.lng) < 0.012 && reportMetres(p.lat, p.lng, c.lat, c.lng) < reach)) touched.add(i);
    });
  }
  const scores = [];
  for (const i of touched) {
    const s = cellScore(i, now, reps, speeds);
    if (s !== latest.scores[i]) {
      latest.scores[i] = s;
      scores.push([i, s]);
    }
  }
  const blackspots = {};
  for (const b of BLACKSPOTS) {
    const idx = cellIndexById(b.cell);
    const near = points.some((p) => reportMetres(p.lat, p.lng, b.lat, b.lng) < reach) || (idx != null && touched.has(idx));
    if (!near) continue;
    const s = scoreMmrPlace({ cellIndex: idx, pred: idx != null ? predFor(idx) : null, weather: lastWeather?.[nearestPoint(b.lat, b.lng)] ?? null,
      traffic: null, now, reports: reportsPart(b.lat, b.lng, now, reps), crowd: crowdAtCell(idx, speeds), trafficReports: trafficEvidence(b.lat, b.lng, now, reps),
      tileTraffic: trafficAtCell(idx, now) });
    const spot = latest.blackspots.find((x) => x.id === b.id);
    if (spot) spot.snapshot = s;
    blackspots[b.id] = s;
  }
  return { scores, blackspots };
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
    landslideSlope: location.isLandslideZone ? location.slopeRiskFactor : null,
    reports: reportsPart(location.lat, location.lng), crowd: crowdAtCell(idx), trafficReports: trafficEvidence(location.lat, location.lng), tileTraffic: trafficAtCell(idx) });
}

// ---- one black spot with live traffic (card open) ----
const spotCache = new Map();
const SPOT_TTL_MS = 5 * 60 * 1000;

export async function scoreSpot(id) {
  const b = BLACKSPOTS.find((s) => s.id === id);
  if (!b) return null;
  // Cache the live inputs (5 min, one TomTom call), not the score: reports and trips change it sooner.
  let hit = spotCache.get(id);
  if (!hit || Date.now() - hit.at >= SPOT_TTL_MS) {
    const [w, traffic] = await Promise.all([weatherAt(b.lat, b.lng), fetchTraffic({ lat: b.lat, lng: b.lng })]);
    hit = { at: Date.now(), w, traffic };
    spotCache.set(id, hit);
  }
  if (!preds) await modelNow();
  const idx = cellIndexById(b.cell);
  const snapshot = scoreMmrPlace({ cellIndex: idx, pred: idx != null ? predFor(idx) : null, weather: hit.w, traffic: hit.traffic,
    reports: reportsPart(b.lat, b.lng), crowd: crowdAtCell(idx), trafficReports: trafficEvidence(b.lat, b.lng), tileTraffic: trafficAtCell(idx) });
  return { location: blackspotLocation(b), snapshot };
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
