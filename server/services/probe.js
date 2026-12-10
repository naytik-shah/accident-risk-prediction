import { fetchJson } from './http.js';
import { fetchTraffic } from './traffic.js';
import { fetchWeatherForAll } from './weather.js';
import { districtByName, districtFor } from './districts.js';
import { BOUNDARY } from './grid.js';
import { scorePlace } from './riskEngine.js';
import { insideMmr } from './mmr/data.js';
import { scoreMmrProbe, weatherAt } from './mmr/engine.js';

// Tap-anywhere scoring. Everything is fetched on demand for the tapped point:
//   TomTom  → nearest road segment (snap + geometry + live speed)  — 1 call
//   Nominatim → road name/class (OSM)                               — 1 call, ≤1/s
//   Open-Meteo elevation → terrain gradient along the segment        — 1 call
//   Open-Meteo forecast  → live weather (cached per ~5 km cell)      — ≤1 call
// Results are cached for 5 minutes per ~100 m so repeated taps don't burn quota.

const UA = 'MaharashtraRiskMap/1.0 (college project)';
const RESULT_TTL = 5 * 60 * 1000;
const WEATHER_TTL = 10 * 60 * 1000;
const MAX_SNAP_M = 1500;

const resultCache = new Map();
const weatherCache = new Map();

export class ProbeError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const toRad = (d) => (d * Math.PI) / 180;
function metres([a, b], [c, d]) {
  const x = Math.sin(toRad(c - a) / 2) ** 2 + Math.cos(toRad(a)) * Math.cos(toRad(c)) * Math.sin(toRad(d - b) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(x));
}
function bearing([a, b], [c, d]) {
  const y = Math.sin(toRad(d - b)) * Math.cos(toRad(c));
  const x = Math.cos(toRad(a)) * Math.sin(toRad(c)) - Math.sin(toRad(a)) * Math.cos(toRad(c)) * Math.cos(toRad(d - b));
  return (Math.atan2(y, x) * 180) / Math.PI;
}

const RINGS = BOUNDARY.geometry.coordinates.map((p) => p[0]);
function insideState(lat, lng) {
  return RINGS.some((ring) => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  });
}

// Nominatim's usage policy: at most one request per second.
let nominatimChain = Promise.resolve();
function reverseGeocode(lat, lng) {
  const run = async () => {
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&addressdetails=1&lat=${lat}&lon=${lng}`;
      return await fetchJson(url, { headers: { 'User-Agent': UA }, timeoutMs: 6000 });
    } catch {
      return null;
    }
  };
  const p = nominatimChain.then(run);
  nominatimChain = p.then(() => new Promise((r) => setTimeout(r, 1100)));
  return p;
}

async function cachedWeather(lat, lng) {
  const key = `${(Math.round(lat * 20) / 20).toFixed(2)},${(Math.round(lng * 20) / 20).toFixed(2)}`;
  const hit = weatherCache.get(key);
  if (hit && Date.now() - hit.at < WEATHER_TTL) return hit.w;
  const [w] = await fetchWeatherForAll([{ lat, lng }]);
  if (!w.error) weatherCache.set(key, { at: Date.now(), w });
  return w;
}

/** Road geometry within ±1.5 km of the snap point, resampled every ~250 m. */
function window(geometry, idx) {
  const pts = [geometry[idx]];
  for (const dir of [-1, 1]) {
    let dist = 0;
    for (let i = idx + dir; i >= 0 && i < geometry.length; i += dir) {
      dist += metres(geometry[i - dir], geometry[i]);
      if (dist > 1500) break;
      if (dir < 0) pts.unshift(geometry[i]);
      else pts.push(geometry[i]);
    }
  }
  const out = [pts[0]];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    acc += metres(pts[i - 1], pts[i]);
    if (acc >= 250 || i === pts.length - 1) {
      out.push(pts[i]);
      acc = 0;
    }
  }
  return out;
}

/** Turning per km along the road — hairpins give large values. */
function curvature(pts) {
  let turn = 0;
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += metres(pts[i - 1], pts[i]);
  for (let i = 1; i < pts.length - 1; i++) {
    let d = bearing(pts[i], pts[i + 1]) - bearing(pts[i - 1], pts[i]);
    d = ((d + 540) % 360) - 180;
    turn += Math.abs(d);
  }
  return len > 200 ? turn / (len / 1000) : 0;
}

async function terrain(pts) {
  if (pts.length < 2) return null;
  try {
    const q = new URLSearchParams({ latitude: pts.map((p) => p[0].toFixed(5)).join(','), longitude: pts.map((p) => p[1].toFixed(5)).join(',') });
    const { elevation } = await fetchJson(`https://api.open-meteo.com/v1/elevation?${q}`, { timeoutMs: 6000 });
    let climb = 0;
    let len = 0;
    for (let i = 1; i < pts.length; i++) {
      len += metres(pts[i - 1], pts[i]);
      climb += Math.abs(elevation[i] - elevation[i - 1]);
    }
    return {
      gradePct: len > 0 ? Math.round((climb / len) * 1000) / 10 : 0,
      reliefM: Math.round(Math.max(...elevation) - Math.min(...elevation)),
      elevationM: Math.round(elevation[Math.floor(elevation.length / 2)]),
    };
  } catch {
    return null;
  }
}

// Cross of points ±400 m around the tap, for places with no matched road.
const cross = (lat, lng) => {
  const d = 400 / 111320;
  const e = d / Math.cos(toRad(lat));
  return [[lat - d, lng], [lat, lng - e], [lat, lng], [lat, lng + e], [lat + d, lng]];
};

const ROAD_TYPE_BY_OSM = {
  motorway: 'National Highway', trunk: 'National Highway', primary: 'State Highway', secondary: 'State Highway',
};
const ROAD_TYPE_BY_FRC = { FRC0: 'National Highway', FRC1: 'National Highway', FRC2: 'State Highway', FRC3: 'State Highway' };
const DEFAULT_SPEED = { 'National Highway': 80, 'State Highway': 60, 'Urban Road': 40, 'Village Road': 40 };

function describeRoad(rv, traffic) {
  const addr = rv?.address ?? {};
  const urban = Boolean(addr.city || addr.town || addr.suburb);
  const osmType = rv?.category === 'highway' ? rv.type : null;
  const roadType =
    ROAD_TYPE_BY_OSM[osmType] ?? ROAD_TYPE_BY_FRC[traffic?.frc] ?? (urban ? 'Urban Road' : 'Village Road');
  const name = rv?.name || addr.road || null;
  const place = addr.village || addr.town || addr.city || addr.suburb || addr.county || null;
  return { roadType, name, place, urban };
}

/** Score any point in Maharashtra (statewide view) or in the MMR (MMR view, TRD §15). */
export async function probe(lat, lng, { region = 'state' } = {}) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new ProbeError('lat and lng are required');
  if (region === 'mmr') {
    if (!insideMmr(lat, lng)) throw new ProbeError('That point is outside the Mumbai Metropolitan Region. Switch to the Maharashtra view to score it.');
  } else if (!insideState(lat, lng)) throw new ProbeError('That point is outside Maharashtra');

  const key = `${region}:${lat.toFixed(3)},${lng.toFixed(3)}`;
  const hit = resultCache.get(key);
  if (hit && Date.now() - hit.at < RESULT_TTL) {
    // v3: MMR live reports and trip speeds change faster than the 5-min cache, so re-score from the
    // cached inputs (no new TomTom / weather calls).
    if (region !== 'mmr') return hit.result;
    const snapshot = await scoreMmrProbe(hit.result.location, hit.weather, hit.traffic);
    snapshot.createdAt = new Date();
    return { location: hit.result.location, snapshot };
  }

  const traffic = await fetchTraffic({ lat, lng }, { geometry: true });

  // Snap to the matched road segment if it's close enough to be "this" road.
  let snap = [lat, lng];
  let roadPts = null;
  const geom = traffic.available ? traffic.geometry ?? [] : [];
  if (geom.length) {
    let idx = 0;
    let best = Infinity;
    geom.forEach((p, i) => {
      const d = metres([lat, lng], p);
      if (d < best) {
        best = d;
        idx = i;
      }
    });
    if (best <= MAX_SNAP_M) {
      snap = geom[idx];
      roadPts = window(geom, idx);
    }
  }
  const onRoad = Boolean(roadPts);
  const liveTraffic = onRoad ? traffic : { available: false, reason: traffic.available ? 'No road within 1.5 km' : traffic.reason };
  delete liveTraffic.geometry;

  const [rv, weather, ter] = await Promise.all([
    reverseGeocode(snap[0], snap[1]),
    region === 'mmr' ? weatherAt(snap[0], snap[1]) : cachedWeather(snap[0], snap[1]),
    terrain(roadPts ?? cross(snap[0], snap[1])),
  ]);

  const district = districtByName(rv?.address?.state_district) ?? districtFor(snap[0], snap[1]);
  const road = describeRoad(rv, liveTraffic);
  const curve = roadPts ? Math.round(curvature(roadPts)) : 0;
  const hill = Boolean(ter && (ter.gradePct >= 4 || ter.reliefM >= 120));

  let locationDetail = 'Straight Road';
  if (road.name && /bridge|setu|\bpul\b|sea ?link|flyover/i.test(road.name)) locationDetail = 'Bridge';
  else if (road.name && /chowk|circle|square|junction|naka|phata/i.test(road.name)) locationDetail = 'Intersection';
  else if (curve >= 150 || (hill && curve >= 60)) locationDetail = 'Curve';

  const speedLimit = liveTraffic.available
    ? Math.min(100, Math.max(30, Math.round(liveTraffic.freeFlowSpeed / 10) * 10))
    : DEFAULT_SPEED[road.roadType];

  const location = {
    slug: `probe-${key}`,
    probe: true,
    name: road.name ?? (onRoad ? `Road near ${road.place ?? district?.name}` : `Near ${road.place ?? district?.name}`),
    region: [road.place, district?.name].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', '),
    districtName: district?.name,
    lat: snap[0],
    lng: snap[1],
    tapped: { lat, lng },
    onRoad,
    roadType: road.roadType,
    speedLimit,
    locationDetail,
    junction: locationDetail === 'Intersection',
    trafficSignal: false,
    crossing: false,
    isLandslideZone: hill,
    slopeRiskFactor: hill ? Math.round(Math.min(0.9, Math.max(0.3, ter.gradePct / 10)) * 100) / 100 : null,
    terrain: ter && { ...ter, curvatureDegPerKm: curve },
  };

  const snapshot = region === 'mmr' ? await scoreMmrProbe(location, weather, liveTraffic) : await scorePlace(location, weather, liveTraffic);
  snapshot.createdAt = new Date();
  const result = { location, snapshot };
  resultCache.set(key, { at: Date.now(), result, weather, traffic: liveTraffic });
  if (resultCache.size > 500) resultCache.delete(resultCache.keys().next().value);
  return result;
}
