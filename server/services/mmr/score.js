import { composite, landslide, levelOf, slowdownHazard, trafficHazard, weatherHazard } from '../scoring.js';
import { FEATURE_STATS, INSIGHTS, featureValue } from './data.js';
import { ACCIDENT_REPORT_M, CALIBRATION, liveMultiplier } from './multipliers.js';

// MMR accident score (TRD §14): model 40 · weather 25 · traffic 15 · time-of-day & season 20.
// Black spots are the model's labels, so they are never a separate part (no leakage).
// v3 (TRD §23): live user reports 15, a rule-based part that exists only where recent reports do.
// composite() renormalises over the parts present, so with no reports nearby the weights — and the
// score — are exactly the v2 ones.
export const MMR_WEIGHTS = { model: 0.4, weather: 0.25, traffic: 0.15, time: 0.2, reports: 0.15 };

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const r1 = (n) => Math.round(n * 10) / 10;
const F = INSIGHTS?.scoreFactors;

/** Current hour, weekday and month in India (IST), whatever the server's time zone. */
export function istNow(now = Date.now()) {
  const d = new Date(now + 5.5 * 3600 * 1000);
  return { hour: d.getUTCHours(), day: d.getUTCDay(), month: d.getUTCMonth() };
}

const fmtHour = (h) => `${String(h).padStart(2, '0')}:00–${String((h + 1) % 24).padStart(2, '0')}:00`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * Time-of-day & season, 0–100, from real Mumbai crash data (insights.json → scoreFactors):
 * time = clamp((0.7·hourRel + 0.3·monthRel − 0.5) / 1.5) × 100, where 1 = an average hour / month.
 */
export function timeHazard(now = Date.now()) {
  if (!F) return null;
  const { hour, day, month } = istNow(now);
  const weekend = day === 0 || day === 6;
  const h = (weekend ? F.hourRelWeekend : F.hourRelWeekday)[hour];
  const m = F.monthRel[month];
  const score = r1(clamp((0.7 * h + 0.3 * m - 0.5) / 1.5) * 100);
  const hShare = (0.7 * h) / (0.7 * h + 0.3 * m);
  const night = hour >= 22 || hour < 5;
  const hourShort = h >= 1.25 ? (night ? 'late-night hours' : 'a high-risk hour') : h <= 0.8 ? 'a quieter hour' : 'the time of day';
  return {
    score,
    factors: [
      { key: 'hour', icon: night ? 'moon' : 'sun', short: hourShort, label: `${weekend ? 'Weekend' : 'Weekday'} ${fmtHour(hour)}`,
        detail: `${h.toFixed(1)} times the usual number of road deaths for this hour in Mumbai`, points: r1(score * hShare) },
      { key: 'month', icon: 'chart', short: m >= 1.1 ? `${MONTHS[month]}'s crash record` : 'the season', label: MONTHS[month],
        detail: `${m.toFixed(1)} times the usual number of fatal crashes for this month in Mumbai`, points: r1(score * (1 - hShare)) },
    ].filter((f) => f.points > 0),
    hourRel: h,
    monthRel: m,
  };
}

// ---- model part: the hotspot model's percentile + the road features behind it ----
const CLASS_NAMES = ['residential street', 'tertiary road', 'secondary road', 'primary road', 'trunk road / highway', 'motorway / expressway'];
const km = (m) => (m / 1000).toFixed(1);
const PHRASES = {
  arterial_junctions: (v) => ['junction', 'busy main-road junctions', `${v} main-road junction${v === 1 ? '' : 's'} in this 500 m stretch`],
  arterial_junctions_n: (v) => ['junction', 'busy main-road junctions', `${v} main-road junctions within ~750 m`],
  junctions: (v) => ['junction', 'many junctions', `${v} road junctions in this 500 m stretch`],
  junctions_n: (v) => ['junction', 'many junctions', `${v} road junctions within ~750 m`],
  len_motorway: (v) => ['truck', 'an expressway', `${km(v)} km of expressway in this stretch`],
  len_motorway_n: (v) => ['truck', 'an expressway', `${km(v)} km of expressway within ~750 m`],
  len_trunk: (v) => ['truck', 'a highway', `${km(v)} km of highway / trunk road here`],
  len_trunk_n: (v) => ['truck', 'a highway', `${km(v)} km of highway / trunk road within ~750 m`],
  len_primary: (v) => ['road', 'a main arterial road', `${km(v)} km of primary road here`],
  len_primary_n: (v) => ['road', 'main arterial roads', `${km(v)} km of primary road within ~750 m`],
  len_secondary: (v) => ['road', 'a busy secondary road', `${km(v)} km of secondary road here`],
  len_secondary_n: (v) => ['road', 'busy secondary roads', `${km(v)} km of secondary road within ~750 m`],
  len_tertiary: (v) => ['road', 'local through-roads', `${km(v)} km of tertiary road here`],
  len_minor: (v) => ['road', 'dense side streets', `${km(v)} km of side streets here`],
  top_class: (v) => ['road', `a ${CLASS_NAMES[v] ?? 'main road'}`, `Biggest road here: ${CLASS_NAMES[v] ?? 'main road'}`],
  lanes_max: (v) => ['road', 'a wide, multi-lane road', `Up to ${v} lanes`],
  speed_mean: (v) => ['gauge', 'high speed limits', `Speed limits around ${Math.round(v)} km/h`],
  divided_share: () => ['road', 'a divided high-speed road', 'Divided carriageway (one-way halves)'],
  bridge_m: (v) => ['bridge', 'a flyover or bridge', `${Math.round(v)} m of flyover / bridge`],
  curvature: (v) => ['curve', 'bends on a main road', `Main road turns ${Math.round(v)}°/km`],
  gradient: (v) => ['mountain', 'steep terrain', `Terrain slope about ${v.toFixed(0)}%`],
  signals: (v) => ['junction', 'signalised junctions', `${v} traffic signal${v === 1 ? '' : 's'}`],
  signals_n: (v) => ['junction', 'signalised junctions', `${v} traffic signals within ~750 m`],
  crossings: (v) => ['walk', 'pedestrian crossings', `${v} marked pedestrian crossing${v === 1 ? '' : 's'}`],
  crossings_n: (v) => ['walk', 'pedestrian crossings', `${v} pedestrian crossings within ~750 m`],
  bus_stops: (v) => ['walk', 'bus stops', `${v} bus stop${v === 1 ? '' : 's'} — people at the kerb`],
  bus_stops_n: (v) => ['walk', 'bus stops', `${v} bus stops within ~750 m — people at the kerb`],
  shops: (v) => ['walk', 'a busy shopping street', `${v} shops mapped here`],
  shops_n: (v) => ['walk', 'busy shopping streets', `${v} shops within ~750 m`],
  schools_hospitals: (v) => ['walk', 'schools or hospitals', `${v} school${v === 1 ? '' : 's'} / hospital${v === 1 ? '' : 's'}`],
  schools_hospitals_n: (v) => ['walk', 'schools or hospitals', `${v} schools / hospitals within ~750 m`],
  station_km: (v) => ['walk', 'a railway station', `${v.toFixed(1)} km from a railway station`],
  trunk_km: (v) => ['truck', 'a highway', v < 0.3 ? 'On or next to a highway' : `${v.toFixed(1)} km from a highway`],
  landuse_commercial: () => ['walk', 'a commercial area', 'Commercial / retail area'],
  landuse_industrial: () => ['truck', 'an industrial area', 'Industrial area — heavy vehicles'],
  buildings: (v) => ['walk', 'a densely built-up area', `${v} mapped buildings in this stretch`],
  buildings_n: (v) => ['walk', 'a densely built-up area', `${v} mapped buildings within ~750 m`],
  buildings_w: (v) => ['walk', 'a densely built-up area', `${v} mapped buildings within ~1.4 km`],
  link_m: (v) => ['road', 'ramps and slip roads', `${km(v)} km of ramps / slip roads`],
  link_m_n: (v) => ['road', 'an interchange with ramps', `${km(v)} km of ramps within ~750 m`],
  signal_km: (v) => ['junction', 'a signalised junction', v < 0.15 ? 'A traffic signal right here' : `Nearest signal ${Math.round(v * 1000)} m away`],
  crossing_km: (v) => ['walk', 'pedestrian crossings', v < 0.15 ? 'A marked crossing right here' : `Nearest crossing ${Math.round(v * 1000)} m away`],
  bus_stop_km: (v) => ['walk', 'bus stops', v < 0.15 ? 'A bus stop right here' : `Nearest bus stop ${Math.round(v * 1000)} m away`],
  arterial_junctions_w: (v) => ['junction', 'a junction-heavy area', `${v} main-road junctions within ~1.4 km`],
  bus_stops_w: (v) => ['walk', 'a busy bus area', `${v} bus stops within ~1.4 km`],
  shops_w: (v) => ['walk', 'a busy shopping area', `${v} shops within ~1.4 km`],
  signals_w: (v) => ['junction', 'many signals around', `${v} traffic signals within ~1.4 km`],
  len_primary_w: (v) => ['road', 'main roads all around', `${km(v)} km of primary road within ~1.4 km`],
  road_m: (v) => ['road', 'a dense road network', `${km(v)} km of road in 500 m`],
  road_m_n: (v) => ['road', 'a dense road network', `${km(v)} km of road within ~750 m`],
};
// Features that say the same thing share a group, so a card shows one reason per idea.
const groupOf = (f) => {
  const g = f.replace(/_(n|w)$/, '');
  if (/^len_|^top_class$|^trunk_km$/.test(g)) return 'len';
  return g.replace(/_km$/, '').replace(/s$/, '');
};

let importance = null; // [{feature, importance}] from the model service (/mmr/meta)
export const setImportance = (imp) => {
  importance = imp?.filter((d) => d.importance > 0) ?? null;
};

/** The road features that make this cell stand out, ranked by how much the model relies on them. */
export function cellReasons(cellIndex, max = 3) {
  const ranked = importance ?? Object.keys(PHRASES).map((feature) => ({ feature, importance: 1 }));
  const out = [];
  const seen = new Set();
  for (const { feature, importance: imp } of ranked) {
    const st = FEATURE_STATS[feature];
    const phrase = PHRASES[feature];
    if (!st || !phrase) continue;
    const v = featureValue(cellIndex, feature);
    const notable = st.direction > 0 ? v >= st.p80 && v > st.p50 : v <= st.p20 && v < st.p50;
    if (!notable || seen.has(groupOf(feature))) continue;
    seen.add(groupOf(feature));
    const [icon, short, label] = phrase(v);
    out.push({ feature, icon, short, label, importance: imp });
    if (out.length >= max) break;
  }
  return out;
}

/** Model part for one cell: percentile score + feature reasons that share its points. */
export function modelPart(cellIndex, pred) {
  if (!pred) return null;
  const score = r1(pred.risk_score);
  const top = Math.max(1, Math.round(100 - score));
  const reasons = cellReasons(cellIndex);
  const impSum = reasons.reduce((s, r) => s + r.importance, 0) || 1;
  const factors = reasons.length
    ? reasons.map((r, i) => ({ key: `cell-${r.feature}`, icon: r.icon, short: r.short, label: r.label,
        // The overall standing is said once, on the first reason; the rest just name the feature.
        detail: i === 0 ? `riskiest ${top}% of MMR road stretches` : 'a feature the hotspot model weighs',
        points: r1((score * r.importance) / impSum) }))
    : [{ key: 'cell-typical', icon: 'road', short: 'the road layout', label: 'No single road feature stands out',
        detail: `This road layout is riskier than ${Math.round(score)}% of road stretches in the region`, points: score }];
  return { score, factors, hotspotProb: pred.hotspot_prob };
}

function summarize(score, reasons) {
  const level = levelOf(score);
  const drivers = reasons.filter((r) => r.contribution >= 1.5).slice(0, 2);
  if (!drivers.length) return `${level.label} — calm conditions on an ordinary road.`;
  const uniq = [...new Set(drivers.map((d) => d.short))];
  return `${level.label}, mainly from ${uniq.join(' and ')}.`;
}

/**
 * Score one MMR place (black spot, tapped road or cell). Same snapshot shape as the statewide
 * scorePlace() so the card and drawer render both; region: 'mmr' marks the different parts.
 */
export function scoreMmrPlace({ cellIndex, pred, weather, traffic, landslideSlope = null, now = Date.now(), reports = null, crowd = null, trafficReports = null, tileTraffic = null }) {
  // Weather isn't a model input in MMR, so if the feed is down its weight is shared over the other
  // parts (like traffic) instead of blanking the score; the snapshot says so.
  const weatherOk = Boolean(weather) && !weather.error;
  const snap = {
    region: 'mmr',
    status: 'ok',
    weather: weatherOk ? weather : null,
    weatherAvailable: weatherOk,
    traffic,
    trafficAvailable: Boolean(traffic?.available), // the exact call answered (speeds in `traffic`)
    // Whole-map TomTom tile data for this road (TRD §19): shown when the exact tap call has no answer.
    trafficTile: !traffic?.available && tileTraffic ? { slowdown: tileTraffic.slowdown, closed: tileTraffic.closed, confidence: tileTraffic.confidence ?? null } : null,
    // v3: crowd speed from shared trips stands in for traffic only where TomTom has no data (TRD §24).
    crowd: !traffic?.available && crowd ? crowd : null,
    reportsCount: reports ? reports.factors.length : 0,
    model: pred ? { hotspotProb: pred.hotspot_prob, riskScore: pred.risk_score } : { error: 'model unavailable' },
    modelUnavailable: !pred,
    landslide: null,
    landslideScore: null,
    createdAt: new Date(now),
  };
  if (!weatherOk && !pred) {
    snap.status = 'unavailable';
    return snap;
  }
  if (weatherOk && landslideSlope != null) {
    snap.landslide = landslide(weather.rainfall24h, landslideSlope);
    snap.landslideScore = snap.landslide.score;
  }
  const result = composite(
    {
      model: modelPart(cellIndex, pred),
      weather: weatherOk ? weatherHazard(weather, { lighting: false }) : null,
      // Best answer first: TomTom's exact call, then TomTom's whole-map tiles, then what app users tell us.
      traffic: traffic?.available ? trafficHazard(traffic) : slowdownHazard(tileTraffic) ?? strongest(crowd ? crowdHazard(crowd) : null, trafficReports),
      time: timeHazard(now),
      reports,
    },
    MMR_WEIGHTS,
  );
  snap.riskScore = result.score;
  snap.components = result.components;
  snap.reasons = result.reasons;
  snap.summary = summarize(result.score, result.reasons);
  if (CALIBRATION === 'new' && pred) {
    // "Road colour + live arrow" (TRD §14): the card reads from snap.live; the 0–100 score above stays for the legacy view.
    snap.calibration = 'multiple';
    snap.live = liveMultiplier({
      prob: pred.hotspot_prob,
      weather: weatherOk ? weather : null,
      slowdown: slowdownOf(traffic, tileTraffic, crowd, trafficReports),
      accidentNear: Boolean(reports?.factors.some((f) => f.type === 'accident' && f.distanceM <= ACCIDENT_REPORT_M)),
      now,
    });
  }
  return snap;
}

/** The best slowdown (0 = free-flowing, 1 = standstill) we have for a road, or null when nobody knows. A closure has no multiplier. */
function slowdownOf(traffic, tileTraffic, crowd, trafficReports) {
  if (traffic?.available) return traffic.roadClosure ? null : clamp((traffic.freeFlowSpeed - traffic.currentSpeed) / traffic.freeFlowSpeed);
  if (tileTraffic) return tileTraffic.closed ? null : tileTraffic.slowdown;
  if (crowd) return clamp((crowd.expectedKmh - crowd.speedKmh) / crowd.expectedKmh);
  if (trafficReports?.score > 0) return 0.6; // PLACEHOLDER: a reported jam counts as heavy traffic (speed ratio 0.4)
  return null;
}

/** Of two traffic clues (trip speeds, reported heavy traffic) keep the stronger part, so its reasons add up to its score. */
const strongest = (a, b) => (a && b ? (b.score > a.score ? b : a) : a ?? b);

/**
 * v3 crowd traffic (TRD §24): median speed of shared trips on this stretch vs what the road should
 * allow, scored like TomTom's slowdown (§4) so the two read the same way.
 */
export function crowdHazard(c) {
  const slow = clamp((c.expectedKmh - c.speedKmh) / c.expectedKmh);
  const points = slow >= 0.05 ? r1(clamp(slow / 0.6) * 100) : 0;
  const who = `${c.trips} trip${c.trips === 1 ? '' : 's'}${c.simulated ? ' (simulated)' : ''}`;
  return {
    score: points,
    factors: points
      ? [{ key: 'crowd', icon: 'car', short: slow > 0.4 ? 'heavy congestion' : 'slow traffic',
          label: `${slow > 0.4 ? 'Heavy congestion' : 'Slow traffic'} (from app users)`,
          detail: `${Math.round(c.speedKmh)} km/h from ${who}, usually about ${Math.round(c.expectedKmh)} km/h here`, points }]
      : [],
  };
}

/** Fast numeric composite for the ~13k-cell surface (no factor objects). */
export function fastScore(modelScore, weatherScore, timeScore, reportsScore = null, trafficScore = null) {
  const parts = [
    [MMR_WEIGHTS.model, modelScore],
    [MMR_WEIGHTS.weather, weatherScore],
    [MMR_WEIGHTS.traffic, trafficScore],
    [MMR_WEIGHTS.time, timeScore],
    [MMR_WEIGHTS.reports, reportsScore],
  ].filter(([, v]) => v != null);
  const ws = parts.reduce((s, [w]) => s + w, 0);
  return ws ? r1(parts.reduce((s, [w, v]) => s + w * v, 0) / ws) : null;
}

/** Hill cells get the rule-based landslide score (TRD §5); slope factor as for tapped roads. */
export const HILL_GRADIENT_PCT = 8;
export const slopeFactor = (gradientPct) => Math.round(clamp(gradientPct / 25, 0.3, 0.9) * 100) / 100;
