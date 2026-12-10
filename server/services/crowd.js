import TripPing from '../models/TripPing.js';
import { cellAt, featureValue, FEATURES } from './mmr/data.js';

// v3 "Share my trip" → crowd speed (TRD §24). Phones that opt in send their position every few
// seconds; consecutive points give a speed, which is credited to the 500 m road cell it was measured
// on. Each cell's median over the last 15 minutes, against what the road should allow, becomes the
// traffic part wherever TomTom has nothing. Rule-based, never a model input.

const WINDOW_MS = 15 * 60 * 1000; // speeds older than this are forgotten
const DOT_MS = 2 * 60 * 1000; // a trip's dot disappears 2 min after its last point
const MOVE_WINDOW_MS = 5 * 60 * 1000;
export const MIN_MOVE_M = 200; // stationary filter: a trip must have moved this far in 5 min
const MIN_DT_S = 3;
const MAX_DT_S = 120;
const MAX_ACC_M = 50;
const MAX_KMH = 150;

export const metres = (a, b) => Math.hypot((a.lat - b.lat) * 110574, (a.lng - b.lng) * 105250);
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const trips = new Map(); // tripId -> { user, simulated, points: [{lat, lng, t, accuracy}], speedKmh, moving }
let samples = []; // { cell, speedKmh, t, tripId, simulated }
let version = 0;
export const crowdVersion = () => version;

/** What the road should allow here: the cell's mapped speed limits, else 40 km/h (urban default). */
export function expectedKmh(cellIndex) {
  const v = FEATURES.includes('speed_mean') ? featureValue(cellIndex, 'speed_mean') : 0;
  return Math.min(100, Math.max(20, v > 0 ? v : 40));
}

/** Path length of a trip's points within the last 5 minutes (for the stationary filter). */
export function recentPath(points, now) {
  const recent = points.filter((p) => now - p.t <= MOVE_WINDOW_MS);
  let d = 0;
  for (let i = 1; i < recent.length; i++) d += metres(recent[i - 1], recent[i]);
  return d;
}

/**
 * Turn consecutive points into speed samples. Pure, so it is unit-tested: returns the samples and
 * the reason any pair was skipped. `prev` is the trip's last accepted point (or null).
 */
export function speedsFrom(prev, points, { moved = Infinity } = {}) {
  const out = [];
  const skipped = [];
  let last = prev;
  for (const p of points) {
    if (p.accuracy != null && p.accuracy > MAX_ACC_M) {
      skipped.push('inaccurate');
      continue;
    }
    if (last) {
      const dt = (p.t - last.t) / 1000;
      if (dt < MIN_DT_S) {
        skipped.push('too soon');
        continue;
      }
      if (dt <= MAX_DT_S) {
        const kmh = (metres(last, p) / dt) * 3.6;
        if (kmh > MAX_KMH) skipped.push('implausible');
        else if (moved < MIN_MOVE_M) skipped.push('stationary');
        else out.push({ lat: (last.lat + p.lat) / 2, lng: (last.lng + p.lng) / 2, speedKmh: kmh, t: p.t });
      } else skipped.push('gap');
    }
    last = p;
  }
  return { samples: out, last, skipped };
}

function addSample(tripId, trip, s) {
  const cell = cellAt(s.lat, s.lng);
  if (!cell) return null;
  const sample = { cell: cell.i, cellId: cell.id, speedKmh: s.speedKmh, t: s.t, tripId, simulated: trip.simulated };
  samples.push(sample);
  return sample;
}

/** Record points from a phone (or the simulator). Returns { accepted, skipped }. */
export function addPoints(tripId, user, points, { simulated = false, fixedKmh = null } = {}) {
  const now = Date.now();
  let trip = trips.get(tripId);
  if (!trip) {
    trip = { user, simulated, points: [], speedKmh: null };
    trips.set(tripId, trip);
  }
  const sorted = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Number.isFinite(p.t)).sort((a, b) => a.t - b.t);
  const prev = trip.points.at(-1) ?? null;
  let accepted = [];
  let skipped = [];
  if (fixedKmh != null) {
    // The simulator replays a drive faster than real time, so it states its speed instead of
    // letting it be derived from the (compressed) timestamps. Its samples are tagged simulated.
    accepted = sorted.map((p) => ({ lat: p.lat, lng: p.lng, speedKmh: fixedKmh, t: p.t }));
  } else {
    const moved = recentPath([...trip.points, ...sorted], now);
    ({ samples: accepted, skipped } = speedsFrom(prev, sorted, { moved }));
  }
  trip.points = [...trip.points, ...sorted].filter((p) => now - p.t <= MOVE_WINDOW_MS).slice(-200);
  const stored = accepted.map((s) => addSample(tripId, trip, s)).filter(Boolean);
  if (stored.length) trip.speedKmh = stored.at(-1).speedKmh;
  trip.lastAt = now;
  version++;
  if (stored.length) {
    const ttl = simulated ? 15 : 30;
    TripPing.insertMany(stored.map((s) => ({ tripId, user, simulated, t: new Date(s.t), speedKmh: s.speedKmh, cellId: s.cellId,
      location: { type: 'Point', coordinates: [points.at(-1).lng, points.at(-1).lat] }, expiresAt: new Date(now + ttl * 60000) })))
      .catch((err) => console.error(`Trip pings: ${err.message}`));
  }
  return { accepted: stored.length, skipped, cells: [...new Set(stored.map((s) => s.cell))] };
}

export function endTrip(tripId, user) {
  const trip = trips.get(tripId);
  if (!trip || (user && String(trip.user) !== String(user))) return false;
  trips.delete(tripId);
  version++;
  return true;
}

/** Forget old speeds and finished trips; returns true if anything changed. */
export function sweepCrowd(now = Date.now()) {
  const before = samples.length + trips.size;
  samples = samples.filter((s) => now - s.t <= WINDOW_MS);
  for (const [id, t] of trips) if (now - (t.lastAt ?? 0) > WINDOW_MS) trips.delete(id);
  const changed = samples.length + trips.size !== before;
  if (changed) version++;
  return changed;
}

/** Per-cell crowd speed: Map(cellIndex → { speedKmh, expectedKmh, trips, simulated }). */
export function cellSpeeds(now = Date.now()) {
  const by = new Map();
  for (const s of samples) {
    if (now - s.t > WINDOW_MS) continue;
    if (!by.has(s.cell)) by.set(s.cell, []);
    by.get(s.cell).push(s);
  }
  const out = new Map();
  for (const [cell, ss] of by) {
    out.set(cell, {
      speedKmh: Math.round(median(ss.map((s) => s.speedKmh)) * 10) / 10,
      expectedKmh: expectedKmh(cell),
      trips: new Set(ss.map((s) => s.tripId)).size,
      simulated: ss.some((s) => s.simulated),
    });
  }
  return out;
}

export const crowdAtCell = (cellIndex, speeds = cellSpeeds()) => (cellIndex == null ? null : speeds.get(cellIndex) ?? null);

/** Moving dots for the map: anonymous (no names), only while a trip is live. */
export function tripDots(now = Date.now(), viewer = null) {
  const out = [];
  for (const [id, t] of trips) {
    const p = t.points.at(-1);
    if (!p || now - (t.lastAt ?? 0) > DOT_MS) continue;
    out.push({ id, lat: p.lat, lng: p.lng, speedKmh: t.speedKmh == null ? null : Math.round(t.speedKmh), simulated: t.simulated,
      mine: Boolean(viewer && String(t.user) === viewer.id) });
  }
  return out;
}

/** Cells with crowd speeds, for the map and the live stream. */
export function crowdCells(now = Date.now()) {
  return [...cellSpeeds(now)].map(([cell, c]) => ({ cell, ...c }));
}

export const hasTrip = (tripId) => trips.has(tripId);
export const tripOwner = (tripId) => trips.get(tripId)?.user ?? null;
