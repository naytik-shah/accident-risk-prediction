// Vivid iOS system palette.
export const LEVEL_COLORS = {
  low: '#30d158',
  moderate: '#ffd60a',
  high: '#ff9f0a',
  severe: '#ff453a',
  none: '#8e8e93',
};

// Mirrors server/services/scoring.js
const ACCIDENT = [
  [70, 'severe', 'Severe'],
  [50, 'high', 'High'],
  [30, 'moderate', 'Moderate'],
  [-1, 'low', 'Low'],
];
const LANDSLIDE = [
  [75, 'severe', 'Severe'],
  [50, 'high', 'High'],
  [25, 'moderate', 'Moderate'],
  [-1, 'low', 'Low'],
];

function level(raw, table) {
  if (raw == null) return { key: 'none', label: 'Unavailable', color: LEVEL_COLORS.none };
  const s = Math.round(raw);
  const [, key, label] = table.find(([min]) => s >= min);
  return { key, label, color: LEVEL_COLORS[key] };
}
// MMR "road colour" (TRD §14): the road's hotspot probability as a multiple of an average road.
// Mirrors server/services/mmr/multipliers.js (BASE_BANDS).
export const BASE_BANDS = [
  { key: 'green', min: 0, color: '#30d158', label: 'Below average' },
  { key: 'yellow', min: 1, color: '#ffd60a', label: 'Above average' },
  { key: 'orange', min: 2, color: '#ff9f0a', label: 'High' },
  { key: 'red', min: 4, color: '#ff453a', label: 'Very high' },
];
export const baseBand = (m) => (m == null ? null : [...BASE_BANDS].reverse().find((b) => m >= b.min));
// Display only: above 4× the number is shown as a band, not a figure (the API and colours keep the real value).
export const fmtX = (m) => (m == null ? '–' : m > 4 ? 'Very high (×4+)' : `${m.toFixed(1)}×`);

export const accidentLevel = (s) => level(s, ACCIDENT);
export const landslideLevel = (s) => level(s, LANDSLIDE);
export const levelFor = (s, mode) => (mode === 'landslide' ? landslideLevel(s) : accidentLevel(s));

export const scoreFor = (item, mode) =>
  mode === 'landslide' ? item.snapshot?.landslideScore ?? null : item.snapshot?.riskScore ?? null;

// Continuous colour ramp keyed to score, so the map surface and the level
// bands agree (green <30, yellow 30–50, orange 50–70, red 70+).
export const RAMP = [
  [0, '#30d158'],
  [22, '#30d158'],
  [38, '#ffd60a'],
  [58, '#ff9f0a'],
  [76, '#ff453a'],
  [100, '#bf5af2'],
];
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export function rampRGB(v) {
  const x = Math.max(0, Math.min(100, v));
  for (let i = 1; i < RAMP.length; i++) {
    if (x <= RAMP[i][0]) {
      const [a, ca] = RAMP[i - 1];
      const [b, cb] = RAMP[i];
      const t = (x - a) / (b - a || 1);
      const A = hex(ca);
      const B = hex(cb);
      return A.map((c, k) => Math.round(c + (B[k] - c) * t));
    }
  }
  return hex(RAMP[RAMP.length - 1][1]);
}
/** CSS gradient of the ramp from 0 to `max` (e.g. 80 for the district scale). */
export const rampCss = (max = 100) => {
  const stops = RAMP.filter(([v]) => v < max).map(([v, c]) => `${c} ${(v / max) * 100}%`);
  return `linear-gradient(90deg, ${[...stops, `rgb(${rampRGB(max).join(',')}) 100%`].join(', ')})`;
};

export function timeAgo(date, now = Date.now()) {
  if (!date) return '—';
  const s = Math.max(0, Math.round((now - new Date(date).getTime()) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  return `${Math.floor(m / 60)} h ago`;
}

// User-facing parts of the statewide score. The v1 baseline model has weight 0: it is listed, but
// marked as not used in the score (`unused`).
export const PARTS = [
  { key: 'weather', label: 'Weather', icon: 'cloud' },
  { key: 'road', label: 'Road type and layout', icon: 'road' },
  { key: 'traffic', label: 'Traffic', icon: 'car' },
  { key: 'history', label: 'Past crashes in this district', icon: 'chart' },
  { key: 'model', label: 'Old severity model', icon: 'brain', unused: 'baseline model, not used in the score' },
];

// MMR score parts (TRD §14).
export const MMR_PARTS = [
  { key: 'model', label: 'Road layout (learned from black spots)', icon: 'brain' },
  { key: 'weather', label: 'Weather', icon: 'cloud' },
  { key: 'traffic', label: 'Traffic', icon: 'car' },
  { key: 'time', label: 'Time of day and month', icon: 'moon' },
];
// v3: shown in the breakdown only where live user reports exist, so other cards look exactly as before.
export const REPORTS_PART = { key: 'reports', label: 'Reports from app users (not checked)', icon: 'warning' };

// What a real 0 means for each part. A part that was checked and found nothing is "0 – <this>";
// a part that could not be checked is shown as "not checked" instead (never as 0).
/** What was actually measured for weather or traffic, so a 0 / ×1.0 shows its evidence ("no rain · 13 km visibility"). */
export function measured(key, s) {
  if (key === 'weather') {
    const w = s?.weather;
    if (!w || w.error) return null;
    const rain = w.precipitationRate > 0 ? `${w.precipitationRate} mm/h rain` : w.rainLast3h >= 0.5 ? 'wet, rain stopped' : 'no rain';
    const vis = w.visibility >= 1000 ? `${Math.round(w.visibility / 1000)} km` : `${Math.round(w.visibility)} m`;
    return `${rain} · ${vis} visibility`;
  }
  if (key === 'traffic') {
    const t = s?.traffic;
    if (t?.available) return t.roadClosure ? 'road closed' : `${t.currentSpeed} of ${t.freeFlowSpeed} km/h`;
    if (s?.trafficTile) return s.trafficTile.closed ? 'road closed' : `${Math.round(s.trafficTile.slowdown * 100)}% slower than clear`;
    if (s?.crowd) return `${Math.round(s.crowd.speedKmh)} km/h from shared trips`;
  }
  return null;
}

export const ZERO_TEXT = {
  weather: 'dry, clear, good visibility',
  traffic: 'traffic is flowing freely',
  road: 'a plain road with nothing risky',
  history: 'few crashes on record here',
  model: 'a road layout unlike the crash-heavy ones',
  time: 'a low-risk time of day and year',
  reports: 'no live reports',
};

// District choropleth: deaths per lakh people (2022) on the same colour ramp
// (≈20/lakh reads as high).
export const districtValue = (deathsPerLakh) => Math.min(100, deathsPerLakh * 4);
