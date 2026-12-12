// Composite accident score (TRD §4). Four explainable 0–100 components,
// weighted and summed. Only the model component comes from the trained
// model; weather, traffic and road hazards are disclosed rule-based scores.
// All point values are illustrative defaults — not calibrated against data.

// The v1 Kaggle model is a baseline (cross-validated accuracy 0.33 = chance), so it has weight 0:
// it is still computed and shown, labelled "not used in the score". Its old 20% is shared over the
// other four parts in the same proportions (30:20:15:15 → 37.5:25:18.75:18.75).
export const WEIGHTS = { weather: 0.375, road: 0.25, traffic: 0.1875, history: 0.1875, model: 0 };

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const r1 = (n) => Math.round(n * 10) / 10;

export const ACCIDENT_LEVELS = [
  { min: 70, key: 'severe', label: 'Severe' },
  { min: 50, key: 'high', label: 'High' },
  { min: 30, key: 'moderate', label: 'Moderate' },
  { min: -1, key: 'low', label: 'Low' },
];
export const LANDSLIDE_LEVELS = [
  { min: 75, key: 'severe', label: 'Severe' },
  { min: 50, key: 'high', label: 'High' },
  { min: 25, key: 'moderate', label: 'Moderate' },
  { min: -1, key: 'low', label: 'Low' },
];
export const levelOf = (score, levels = ACCIDENT_LEVELS) =>
  score == null ? null : levels.find((l) => Math.round(score) >= l.min);

// Scale factor points down proportionally if a component hits its cap, so
// the listed reasons always add up to the component score.
function capped(factors) {
  const raw = factors.reduce((s, f) => s + f.points, 0);
  const k = raw > 100 ? 100 / raw : 1;
  factors.forEach((f) => (f.points = r1(f.points * k)));
  return { score: r1(Math.min(100, raw)), factors: factors.filter((f) => f.points > 0) };
}

function rainClass(mmh) {
  if (mmh >= 7.6) return 'Heavy rain';
  if (mmh >= 2.5) return 'Moderate rain';
  return 'Light rain';
}

/**
 * Live weather hazard, 0–100. `lighting: false` leaves out the night/twilight points — the MMR
 * score has its own time-of-day part (TRD §14), so they would count twice.
 */
export function weatherHazard(w, { lighting = true } = {}) {
  const f = [];
  const mmh = w.precipitationRate;
  if (mmh > 0) {
    f.push({ key: 'rain', icon: 'rain', short: rainClass(mmh).toLowerCase(), label: rainClass(mmh),
      detail: `${mmh.toFixed(1)} mm/h right now`, points: clamp(mmh / 10) * 45 });
  } else if (w.rainLast3h >= 0.5) {
    f.push({ key: 'wet', icon: 'drop', short: 'wet roads', label: 'Wet road surface',
      detail: `${w.rainLast3h.toFixed(1)} mm of rain in the last 3 hours`, points: 10 });
  }
  if (w.visibility < 5000) {
    const km = w.visibility / 1000;
    f.push({ key: 'visibility', icon: 'fog', short: w.visibility < 1000 ? 'dense fog' : 'haze',
      label: w.visibility < 1000 ? 'Very low visibility' : 'Reduced visibility',
      detail: km < 1 ? `${Math.round(w.visibility)} m` : `${km.toFixed(1)} km`,
      points: clamp((5000 - w.visibility) / 4500) * 25 });
  }
  if (!lighting) {
    // skip — handled by the time-of-day part
  } else if (w.lighting === 'Dark') {
    f.push({ key: 'dark', icon: 'moon', short: 'night driving', label: 'Night', detail: `Sunset was ${w.sunset.slice(11)}`, points: 15 });
  } else if (w.lighting === 'Dawn' || w.lighting === 'Dusk') {
    f.push({ key: 'twilight', icon: 'sunset', short: 'low sun', label: w.lighting, detail: 'Low sun and glare', points: 8 });
  }
  if (w.weatherCode >= 95) {
    f.push({ key: 'storm', icon: 'storm', short: 'thunderstorm', label: 'Thunderstorm', detail: w.weatherLabel, points: 15 });
  }
  if (w.windGusts > 40) {
    f.push({ key: 'wind', icon: 'wind', short: 'strong gusts', label: 'Strong gusts', detail: `${Math.round(w.windGusts)} km/h`,
      points: clamp((w.windGusts - 40) / 40) * 10 });
  }
  return capped(f);
}

/** Live traffic hazard, 0–100, or null when TomTom has no data. */
export function trafficHazard(t) {
  if (!t?.available) return null;
  if (t.roadClosure) {
    return { score: 100, factors: [{ key: 'closure', icon: 'cone', short: 'a road closure', label: 'Road closure', detail: 'The traffic service says this road is closed', points: 100 }] };
  }
  const slow = clamp((t.freeFlowSpeed - t.currentSpeed) / t.freeFlowSpeed);
  const f = [];
  if (slow >= 0.05) {
    f.push({ key: 'congestion', icon: 'car', short: slow > 0.4 ? 'heavy congestion' : 'slow traffic',
      label: slow > 0.4 ? 'Heavy congestion' : 'Slow traffic',
      detail: `${t.currentSpeed} km/h now, ${t.freeFlowSpeed} km/h on a clear road (${Math.round(slow * 100)}% slower)`,
      points: clamp(slow / 0.6) * 100 });
  }
  return capped(f);
}

/**
 * Traffic hazard from a slowdown alone (0 = free-flowing, 1 = standstill), for the whole-map tile data
 * where TomTom gives a fraction of free-flow speed rather than two speeds. Same scale and reasons as
 * trafficHazard(). Returns null when there is no data — never 0 for "unknown".
 */
export function slowdownHazard(t) {
  if (!t || t.slowdown == null) return null;
  if (t.closed) {
    return { score: 100, factors: [{ key: 'closure', icon: 'cone', short: 'a road closure', label: 'Road closed', detail: 'The traffic service says this road is closed', points: 100 }] };
  }
  const slow = clamp(t.slowdown);
  const f = [];
  if (slow >= 0.05) {
    f.push({ key: 'congestion', icon: 'car', short: slow > 0.4 ? 'heavy congestion' : 'slow traffic',
      label: slow > 0.4 ? 'Heavy congestion' : 'Slow traffic',
      detail: `Traffic is moving ${Math.round(slow * 100)}% slower than when the road is clear`,
      points: clamp(slow / 0.6) * 100 });
  }
  return capped(f);
}

const GEOMETRY = {
  Curve: { points: 40, icon: 'curve', short: 'ghat hairpins', label: 'Ghat road with hairpin bends' },
  Intersection: { points: 30, icon: 'junction', short: 'a busy junction', label: 'Busy junction' },
  Bridge: { points: 20, icon: 'bridge', short: 'an exposed bridge', label: 'Bridge / sea link' },
  'Straight Road': { points: 10, icon: 'road', short: 'the road itself', label: 'Straight road' },
};
const ROAD_TYPE = {
  'National Highway': { points: 15, detail: 'Heavy trucks and buses' },
  'State Highway': { points: 12, detail: 'Mixed, often undivided' },
  'Urban Road': { points: 8, detail: 'Dense mixed traffic' },
  'Village Road': { points: 10, detail: 'Narrow, unlit' },
};

/** Static road & location hazard, 0–100. */
export function roadHazard(loc) {
  const g = GEOMETRY[loc.locationDetail] ?? GEOMETRY['Straight Road'];
  const f = [{ key: 'geometry', icon: g.icon, short: g.short, label: g.label, detail: loc.locationDetail, points: g.points }];
  if (loc.speedLimit > 30) {
    f.push({ key: 'speed', icon: 'gauge', short: 'high speeds', label: `${loc.speedLimit} km/h speed limit`,
      detail: 'Faster roads mean worse crashes', points: clamp((loc.speedLimit - 30) / 60) * 25 });
  }
  const rt = ROAD_TYPE[loc.roadType];
  if (rt) f.push({ key: 'roadType', icon: 'truck', short: loc.roadType.toLowerCase(), label: loc.roadType, detail: rt.detail, points: rt.points });
  if (loc.crossing) f.push({ key: 'crossing', icon: 'walk', short: 'pedestrians', label: 'Pedestrian crossing', detail: 'Frequent crossings', points: 10 });
  if (loc.junction && !loc.trafficSignal) {
    f.push({ key: 'unsignalised', icon: 'junction', short: 'an unsignalised junction', label: 'No traffic signal', detail: 'A junction with no traffic light', points: 10 });
  }
  if (loc.isLandslideZone) {
    f.push({ key: 'slope', icon: 'mountain', short: 'steep slopes', label: 'Steep hill slope',
      detail: 'Steep roads are easier to lose control on', points: loc.slopeRiskFactor * 20 });
  }
  return capped(f);
}

/**
 * District crash history, 0–100, from official 2022 data (Highway Police):
 * deaths per lakh people (80 pts at ≥20/lakh) + black spots 2021–23 (20 pts at ≥80).
 */
export function historyHazard(d) {
  if (!d) return null;
  const f = [
    { key: 'deathRate', icon: 'chart', short: `${d.name}'s crash record`, label: `${d.name} district: ${d.deathsPerLakh} road deaths per 1 lakh people`,
      detail: `${d.deaths.toLocaleString('en-IN')} road deaths in 2022 · #${d.rank} of 35`, points: clamp(d.deathsPerLakh / 20) * 80 },
  ];
  if (d.blackspots > 0) {
    f.push({ key: 'blackspots', icon: 'warning', short: 'nearby black spots', label: `${d.blackspots} black spots in ${d.name}`,
      detail: 'Official list, 2021–23', points: clamp(d.blackspots / 80) * 20 });
  }
  return capped(f);
}

/** Model component: base score straight from FastAPI /predict (range ≈ 39–58). */
export function modelComponent(pred) {
  if (!pred) return null;
  const fatal = Math.round((pred.class_probs.High ?? 0) * 100);
  return {
    score: r1(pred.risk_score),
    factors: [{ key: 'model', icon: 'brain', short: 'the ML model', label: 'Severity model (baseline)',
      detail: `Most likely outcome: ${{ Low: 'Minor', Medium: 'Serious', High: 'Fatal' }[pred.predicted_class]} · chance of a fatal crash ${fatal}%`,
      points: pred.risk_score }],
  };
}

/**
 * Weighted composite. Missing components (traffic unavailable, model down)
 * are dropped and their weight redistributed over the rest.
 */
export function composite(parts, weights = WEIGHTS) {
  const available = Object.entries(parts).filter(([, p]) => p);
  const wsum = available.reduce((s, [k]) => s + weights[k], 0);
  const components = {};
  const reasons = [];
  let total = 0;
  for (const [k, p] of available) {
    const weight = weights[k] / wsum;
    const contribution = weight * p.score;
    total += contribution;
    components[k] = { score: p.score, weight: r1(weight * 100) / 100, contribution: r1(contribution), factors: p.factors };
    p.factors.forEach((f) => reasons.push({ ...f, component: k, contribution: r1(weight * f.points) }));
  }
  for (const k of Object.keys(weights)) if (!components[k]) components[k] = null;
  reasons.sort((a, b) => b.contribution - a.contribution);
  // Nothing that counts was available (e.g. only a weight-0 part): no score, never a made-up 0.
  if (!wsum) return { score: null, components, reasons, summary: null };
  const score = r1(Math.min(100, total));
  return { score, components, reasons, summary: summarize(score, reasons) };
}

function summarize(score, reasons) {
  const level = levelOf(score);
  // The model's contribution is a near-constant baseline — explain with the live/static drivers.
  const drivers = reasons.filter((r) => r.component !== 'model' && r.contribution >= 1.5).slice(0, 2);
  const live = reasons.some((r) => (r.component === 'weather' || r.component === 'traffic') && r.contribution >= 1.5);
  if (!drivers.length) return `${level.label} — calm conditions and an easy road.`;
  if (!live) return `${level.label} — no live hazards right now; ${drivers[0].short} is the main factor.`;
  const list = drivers.map((d) => d.short).join(' and ');
  return `${level.label}, mainly from ${list}.`;
}

/** TRD §5 — rule-based landslide score with reasons. */
export function landslide(rainfall24h, slopeRiskFactor) {
  const score = r1(Math.min(100, (rainfall24h / 100) * slopeRiskFactor * 100));
  const level = levelOf(score, LANDSLIDE_LEVELS);
  const pct = Math.round(Math.min(100, rainfall24h));
  const summary =
    rainfall24h < 20
      ? `${level.label} — only ${rainfall24h} mm of rain in 24 h; slopes aren't saturated.`
      : `${level.label} — ${rainfall24h} mm in 24 h is ${pct}% of the 100 mm saturation mark on a ${slopeRiskFactor.toFixed(2)} slope.`;
  return { score, rainfall24h, slopeRiskFactor, summary };
}
