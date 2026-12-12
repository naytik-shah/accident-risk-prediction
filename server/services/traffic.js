import { config } from '../config/index.js';
import { fetchJson } from './http.js';
import { takeQuota } from './tomtomQuota.js';

const BASE = 'https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/10/json';

export const congestionFactorFor = (freeFlow, current) =>
  Math.min(0.5, Math.max(0, (freeFlow - current) / freeFlow));

/**
 * TomTom Flow Segment Data for the road nearest the point.
 * Never throws — returns { available: false, reason } on any failure (TRD §4).
 */
export async function fetchTraffic({ lat, lng }, { geometry = false } = {}) {
  if (!config.tomtomKey) return { available: false, reason: 'No TomTom API key configured' };
  if (!takeQuota('segments')) return { available: false, reason: 'TomTom free monthly limit reached' };
  const url = `${BASE}?point=${lat},${lng}&unit=KMPH&key=${config.tomtomKey}`;
  try {
    const { flowSegmentData: f } = await fetchJson(url);
    if (!f || !f.freeFlowSpeed) return { available: false, reason: 'No coverage' };
    return {
      available: true,
      currentSpeed: f.currentSpeed,
      freeFlowSpeed: f.freeFlowSpeed,
      confidence: f.confidence,
      roadClosure: f.roadClosure,
      frc: f.frc,
      congestionFactor: Math.round(congestionFactorFor(f.freeFlowSpeed, f.currentSpeed) * 1000) / 1000,
      // Matched road segment (only for tap-anywhere probes; not stored in snapshots).
      ...(geometry ? { geometry: (f.coordinates?.coordinate ?? []).map((c) => [c.latitude, c.longitude]) } : {}),
    };
  } catch (err) {
    return { available: false, reason: err.message.replace(config.tomtomKey, '***') };
  }
}
