import Location from '../models/Location.js';
import RiskSnapshot from '../models/RiskSnapshot.js';
import { fetchWeatherForAll } from './weather.js';
import { fetchTraffic } from './traffic.js';
import { buildFeatures, predict } from './model.js';
import { composite, landslide, modelComponent, roadHazard, trafficHazard, weatherHazard } from './scoring.js';
import { refreshGrid } from './grid.js';

async function computeOne(location, weather) {
  const snap = {
    location: location._id,
    slug: location.slug,
    status: 'ok',
    weather,
    trafficAvailable: false,
    landslide: null,
    landslideScore: null,
  };

  const traffic = await fetchTraffic(location);
  snap.traffic = traffic;
  snap.trafficAvailable = traffic.available;

  if (weather.error) {
    // Weather is a required model input → no score rather than a stale/fake one (TRD §9).
    snap.status = 'unavailable';
    return snap;
  }

  if (location.isLandslideZone) {
    snap.landslide = landslide(weather.rainfall24h, location.slopeRiskFactor);
    snap.landslideScore = snap.landslide.score;
  }

  snap.features = buildFeatures(location, weather);
  let pred = null;
  try {
    pred = await predict(snap.features);
    snap.model = { baseScore: pred.risk_score, classProbs: pred.class_probs, predictedClass: pred.predicted_class };
  } catch (err) {
    snap.modelUnavailable = true;
    snap.model = { error: err.message };
  }

  const result = composite({
    model: modelComponent(pred),
    weather: weatherHazard(weather),
    traffic: trafficHazard(traffic),
    road: roadHazard(location),
  });
  snap.riskScore = result.score;
  snap.components = result.components;
  snap.reasons = result.reasons;
  snap.summary = result.summary;
  return snap;
}

let inFlight = null;

/** Recompute all 18 locations (+ the statewide grid). Concurrent callers share one run. */
export function refreshAll() {
  if (!inFlight) {
    inFlight = (async () => {
      const locations = await Location.find().lean();
      const [weather] = await Promise.all([fetchWeatherForAll(locations)]);
      const snaps = await Promise.all(locations.map((loc, i) => computeOne(loc, weather[i])));
      const [saved] = await Promise.all([RiskSnapshot.insertMany(snaps), refreshGrid().catch(() => null)]);
      return saved;
    })().finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
}
