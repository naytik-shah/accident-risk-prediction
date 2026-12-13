import Location from '../models/Location.js';
import RiskSnapshot from '../models/RiskSnapshot.js';
import { fetchWeatherForAll } from './weather.js';
import { fetchTraffic } from './traffic.js';
import { buildFeatures, predict } from './model.js';
import { composite, historyHazard, landslide, modelComponent, roadHazard, trafficHazard, weatherHazard } from './scoring.js';
import { districtByName, districtFor } from './districts.js';
import { refreshGrid } from './grid.js';
import { refreshHighways } from './highways.js';

/**
 * Score one place from already-fetched live inputs. Shared by the 18 fixed
 * locations and tap-anywhere probes.
 */
export async function scorePlace(location, weather, traffic) {
  // Probes pass the district OSM reports (more precise than our simplified borders).
  const district = districtByName(location.districtName) ?? districtFor(location.lat, location.lng);
  const snap = {
    location: location._id,
    slug: location.slug,
    status: 'ok',
    weather,
    traffic,
    trafficAvailable: Boolean(traffic?.available),
    district: district && {
      name: district.name,
      deathsPerLakh: district.deathsPerLakh,
      deaths: district.deaths,
      crashes: district.crashes,
      blackspots: district.blackspots,
      rank: district.rank,
    },
    landslide: null,
    landslideScore: null,
  };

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
    history: historyHazard(district),
  });
  snap.riskScore = result.score;
  snap.components = result.components;
  snap.reasons = result.reasons;
  snap.summary = result.summary;
  return snap;
}

let inFlight = null;
let warm = null;

/**
 * The statewide grid and highway scores live in memory, so a fresh server has none. Without this the map came up
 * with every highway grey and no surface until someone pressed refresh. Runs once at startup (weather only, no
 * TomTom calls); the routes wait for it, so the first page load always gets scored data.
 */
export function warmStatewide() {
  warm ??= refreshGrid().then(() => refreshHighways()).catch((err) => console.error(`Statewide warm-up: ${err.message}`));
  return warm;
}

/** Recompute all 18 locations (+ the statewide grid). Concurrent callers share one run. */
export function refreshAll() {
  if (!inFlight) {
    inFlight = (async () => {
      const locations = await Location.find().lean();
      const weather = await fetchWeatherForAll(locations);
      const snaps = await Promise.all(
        locations.map(async (loc, i) => scorePlace(loc, weather[i], await fetchTraffic(loc))),
      );
      const [saved] = await Promise.all([
        RiskSnapshot.insertMany(snaps),
        refreshGrid().then(() => refreshHighways()).catch(() => null), // highways reuse the grid's weather (TRD §4d)
      ]);
      return saved;
    })().finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
}
