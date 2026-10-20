import { config } from '../config/index.js';
import { fetchJson } from './http.js';

// Field order must match ml-service/model_meta.json "features" (TRD §3).
export function buildFeatures(location, weather) {
  return {
    weather_condition: weather.condition,
    lighting: weather.lighting,
    road_type: location.roadType,
    road_condition: weather.roadCondition,
    traffic_control: location.trafficSignal ? 'Signals' : 'None',
    location_detail: location.locationDetail,
    speed_limit: location.speedLimit,
  };
}

export async function predict(features) {
  return fetchJson(`${config.mlServiceUrl}/predict`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(features),
    timeoutMs: 20000, // generous: a sleeping free-tier model service takes a while to wake
  });
}

export async function mlHealth() {
  try {
    return { up: true, ...(await fetchJson(`${config.mlServiceUrl}/health`, { timeoutMs: 2000 })) };
  } catch (err) {
    return { up: false, error: err.message };
  }
}

export async function predictBatch(rows) {
  if (!rows.length) return [];
  return fetchJson(`${config.mlServiceUrl}/predict/batch`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(rows),
    timeoutMs: 30000,
  });
}

/** MMR hotspot model (TRD §13): feature rows (in `features` order) → { hotspot_prob[], risk_score[] }. */
export async function predictMmrBatch(features, rows) {
  return fetchJson(`${config.mlServiceUrl}/predict/mmr/batch`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ features, rows }),
    timeoutMs: 60000,
  });
}

/** The MMR model's evaluation, importances and history, for the why-panel and the card reasons. */
export const mmrMeta = () => fetchJson(`${config.mlServiceUrl}/mmr/meta`, { timeoutMs: 20000 });

/**
 * Free hosting sleeps idle services. Ping the model service on boot (with a
 * long timeout so the cold start completes) and every 10 minutes while this
 * server is awake, so user requests rarely hit a sleeping model.
 */
export function wakeModelService() {
  const ping = () => fetchJson(`${config.mlServiceUrl}/health`, { timeoutMs: 90000 }).catch(() => {});
  ping();
  setInterval(ping, 10 * 60 * 1000).unref();
}
