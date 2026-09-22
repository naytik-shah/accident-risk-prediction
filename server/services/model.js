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
    timeoutMs: 5000,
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
    timeoutMs: 8000,
  });
}
