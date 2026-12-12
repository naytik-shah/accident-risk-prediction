// MMR colour system, "road colour + live arrow" (TRD §14).
//
//   road multiple = the model's hotspot probability ÷ the base rate  (1.0 = an average road)
//   live multiple = road multiple × time × weather × traffic × reports
//
// The road multiple gives the map colour. The other four are "relative risks": how much more (or less)
// likely a crash is right now than at an ordinary time, in dry weather, free-flowing traffic, no reports.
// Values come from the research summary in "Claude outputs/Claude.pdf" (page 9, recommended table). Those
// studies are mostly Western; Indian studies often disagree (heavy monsoon rain can mean fewer crashes),
// so heavy rain is capped at 2.0 and every number here is an estimate, not a measurement.
import { INSIGHTS } from './data.js';
import { istNow } from './score.js';

/** Share of road cells that are black spots in the model's training data (ml-service/mmr_model_meta.json). */
export const BASE_RATE = 0.007430295;
let baseRate = BASE_RATE;
export const setBaseRate = (v) => {
  if (v > 0) baseRate = v;
};
export const currentBaseRate = () => baseRate;

/** Which PDF column to use: all crashes (default) or fatal/serious only. */
export const SEVERITY = process.env.SEVERITY === 'fatal' ? 'fatal' : 'all';

/** CALIBRATION=legacy keeps the old 0–100 composite (for before/after screenshots). */
export const CALIBRATION = process.env.CALIBRATION === 'legacy' ? 'legacy' : 'new';

// [all crashes, fatal/serious]
const T = {
  wet: [1.1, 1.0],
  light: [1.3, 1.2],
  moderate: [1.7, 1.4],
  heavy: [2.0, 1.6],
  fog: [1.2, 1.8],
  dark: [1.3, 1.5],
  moderateJam: [1.2, 1.0],
  heavyJam: [1.6, 0.8],
  stopGo: [1.8, 0.6],
  // The research gives nothing for user reports. PLACEHOLDER: an accident report within 150 m.
  accidentReport: [1.5, 1.5],
};
const pick = (k, sev) => T[k][sev === 'fatal' ? 1 : 0];

export const ACCIDENT_REPORT_M = 150; // PLACEHOLDER radius
export const FOG_VISIBILITY_M = 1000;
/** Hours whose light changes with the season in Mumbai (sunrise ~06:00–07:05, sunset ~17:58–19:12). */
export const TWILIGHT_HOURS = [6, 7, 18, 19];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const r2 = (n) => Math.round(n * 100) / 100;

// ---- road colour ----
export const roadMultiple = (prob, rate = baseRate) => (prob == null || !(rate > 0) ? null : prob / rate);

export const BASE_BANDS = [
  { key: 'green', min: 0, color: '#30d158', label: 'Below average', text: 'safer than an average road' },
  { key: 'yellow', min: 1, color: '#ffd60a', label: 'Above average', text: 'a little riskier than an average road' },
  { key: 'orange', min: 2, color: '#ff9f0a', label: 'High', text: 'much riskier than an average road' },
  { key: 'red', min: 4, color: '#ff453a', label: 'Very high', text: 'far riskier than an average road' },
];
/** Colour band of a road multiple: green < 1, yellow 1–2, orange 2–4, red ≥ 4. */
export const baseBand = (m) => (m == null ? null : [...BASE_BANDS].reverse().find((b) => m >= b.min));

// ---- the four live multipliers ----
const F = INSIGHTS?.scoreFactors;

/** time = hourRel × monthRel straight from insights.json (weekday / weekend hour curves). */
export function timeMultiplier(now = Date.now()) {
  if (!F) return { x: 1, label: null };
  const { hour, day, month } = istNow(now);
  const weekend = day === 0 || day === 6;
  const h = (weekend ? F.hourRelWeekend : F.hourRelWeekday)[hour];
  const x = h * F.monthRel[month];
  const night = hour >= 22 || hour < 5;
  const label = x >= 1.05 ? (night ? 'night' : 'busy hours') : x <= 0.95 ? 'a quiet hour' : null;
  return { x: r2(x), label };
}

const RAIN_STEPS = (sev) => [1, pick('wet', sev), pick('light', sev), pick('moderate', sev), pick('heavy', sev)];
const RAIN_NAMES = [null, 'a wet road', 'light rain', 'rain', 'heavy rain'];

/**
 * Weather: rain (or a wet road) × the larger of fog and darkness (not their product: both mostly
 * happen at night). Darkness counts only in the twilight hours, because the hour curve already
 * includes the hours that are dark all year. When traffic is crawling (speed ratio < 0.5) rain
 * counts one step lower, since rain and jams are the same slow-down and must not be added twice.
 */
export function weatherMultiplier(w, { speedRatio = null, now = Date.now(), severity = SEVERITY } = {}) {
  if (!w || w.error) return { x: 1, label: null, known: false };
  const steps = RAIN_STEPS(severity);
  let i = w.precipitationRate >= 7.6 ? 4 : w.precipitationRate >= 2.5 ? 3 : w.precipitationRate > 0 ? 2 : w.rainLast3h >= 0.5 ? 1 : 0;
  if (i > 0 && speedRatio != null && speedRatio < 0.5) i -= 1;
  const rain = steps[i];
  const fog = w.visibility < FOG_VISIBILITY_M ? pick('fog', severity) : 1;
  const dark = w.lighting === 'Dark' && TWILIGHT_HOURS.includes(istNow(now).hour) ? pick('dark', severity) : 1;
  const air = Math.max(fog, dark);
  const label = [RAIN_NAMES[i], air > 1 ? (fog >= dark ? 'fog' : 'darkness') : null].filter(Boolean).join(' + ') || null;
  return { x: r2(rain * air), label, known: true };
}

/** Traffic by speed ratio (actual ÷ free-flow): ≥0.8 free, 0.5–0.8 moderate, 0.25–0.5 heavy, <0.25 stop-and-go. */
export function trafficMultiplier(slowdown, severity = SEVERITY) {
  if (slowdown == null) return { x: 1, label: null, known: false };
  const r = 1 - clamp(slowdown, 0, 1);
  if (r >= 0.8) return { x: 1, label: null, known: true, speedRatio: r };
  if (r >= 0.5) return { x: pick('moderateJam', severity), label: 'slow traffic', known: true, speedRatio: r };
  if (r >= 0.25) return { x: pick('heavyJam', severity), label: 'heavy traffic', known: true, speedRatio: r };
  return { x: pick('stopGo', severity), label: 'stop-and-go traffic', known: true, speedRatio: r };
}

/** Reports: a fresh accident report within 150 m (PLACEHOLDER value). Other report types count 1.0. */
export const reportsMultiplier = (accidentNear, severity = SEVERITY) =>
  accidentNear ? { x: pick('accidentReport', severity), label: 'a reported accident' } : { x: 1, label: null };

/** Arrow: ↑ above 1.1, ↓ below 0.9, otherwise "normal right now". */
export const arrowOf = (factor) => (factor > 1.1 ? 'up' : factor < 0.9 ? 'down' : 'flat');

/**
 * Everything the card needs. `slowdown` is 0–1 (0 = free-flowing) or null when no traffic data exists
 * (null counts as 1.0 but is reported as not known, never as "free-flowing").
 */
export function liveMultiplier({ prob, weather = null, slowdown = null, accidentNear = false, now = Date.now(), severity = SEVERITY, rate = baseRate }) {
  const road = roadMultiple(prob, rate);
  const traffic = trafficMultiplier(slowdown, severity);
  const time = timeMultiplier(now);
  const wx = weatherMultiplier(weather, { speedRatio: traffic.speedRatio ?? null, now, severity });
  const reports = reportsMultiplier(accidentNear, severity);
  const parts = [
    { key: 'time', ...time },
    { key: 'weather', ...wx },
    { key: 'traffic', ...traffic },
    { key: 'reports', ...reports },
  ];
  const factor = r2(parts.reduce((p, q) => p * q.x, 1));
  const band = baseBand(road);
  const why = parts.filter((p) => p.label && Math.abs(Math.log(p.x)) >= 0.02).sort((a, b) => Math.abs(Math.log(b.x)) - Math.abs(Math.log(a.x)));
  const out = {
    calibration: 'multiple',
    road: road == null ? null : r2(road),
    band: band && { key: band.key, label: band.label, color: band.color, text: band.text },
    factor,
    arrow: arrowOf(factor),
    why: why.map((p) => ({ key: p.key, label: p.label, x: p.x })),
    parts: Object.fromEntries(parts.map((p) => [p.key, { x: p.x, label: p.label ?? null, known: p.known ?? true }])),
    live: road == null ? null : r2(road * factor),
  };
  const liveBand = baseBand(out.live);
  out.liveBand = liveBand && { key: liveBand.key, label: liveBand.label, color: liveBand.color };
  return out;
}

/**
 * One line for the whole region right now (the rail header): the time curve × the average weather
 * multiplier over the weather grid. Traffic and reports are local, so they are left out here.
 */
export function regionNow(weatherList, now = Date.now(), severity = SEVERITY) {
  const time = timeMultiplier(now);
  const wx = (weatherList ?? []).filter((w) => w && !w.error).map((w) => weatherMultiplier(w, { now, severity }));
  const mean = wx.length ? wx.reduce((s, w) => s + w.x, 0) / wx.length : 1;
  const worst = wx.reduce((a, b) => (b.x > (a?.x ?? 0) ? b : a), null);
  const factor = r2(time.x * mean);
  const why = [time.label, worst && worst.x > 1.05 ? worst.label : null].filter(Boolean);
  return { factor, arrow: arrowOf(factor), why, weatherKnown: wx.length > 0 };
}
