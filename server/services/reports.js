import Report from '../models/Report.js';

// v3 live user reports (TRD §22–§23). Active reports are kept in memory (there are only ever a
// handful), so scoring a place or the whole surface never waits on the database.

/** Report kinds: how long one stays on the map and how much it can add (illustrative defaults). */
export const REPORT_TYPES = {
  accident: { label: 'Accident', icon: 'warning', lifetimeMin: 180, points: 100 },
  landslide: { label: 'Landslide / debris', icon: 'mountain', lifetimeMin: 720, points: 100 },
  waterlogging: { label: 'Waterlogging', icon: 'drop', lifetimeMin: 360, points: 80 },
  traffic: { label: 'Heavy traffic', icon: 'car', lifetimeMin: 60, points: 60 },
  roadwork: { label: 'Road work / closure', icon: 'cone', lifetimeMin: 720, points: 50 },
  pothole: { label: 'Pothole / bad road', icon: 'road', lifetimeMin: 1440, points: 40 },
};

export const REACH_M = 750; // a report affects roads up to this far away
const FULL_M = 150; // full strength within this distance
export const HIDE_AFTER_GONE = 3; // hidden when this many say "gone" and they outnumber "still there"

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const r1 = (n) => Math.round(n * 10) / 10;
export const metres = (aLat, aLng, bLat, bLng) => Math.hypot((aLat - bLat) * 110574, (aLng - bLng) * 105250);

let active = new Map(); // id -> plain report object
let version = 0;
export const reportsVersion = () => version;
export const activeReports = () => [...active.values()];

const plain = (doc) => {
  const o = doc.toObject ? doc.toObject() : doc;
  return {
    id: String(o._id),
    user: String(o.user),
    type: o.type,
    lat: o.location.coordinates[1],
    lng: o.location.coordinates[0],
    cellId: o.cellId ?? null,
    area: o.area ?? null,
    source: o.source,
    gpsVerified: Boolean(o.gpsVerified),
    note: o.note || null,
    votes: (o.votes ?? []).map((v) => ({ user: String(v.user), value: v.value })),
    status: o.status,
    createdAt: new Date(o.createdAt).getTime(),
    expiresAt: new Date(o.expiresAt).getTime(),
  };
};

export async function loadReports() {
  const docs = await Report.find({ status: 'active', expiresAt: { $gt: new Date() } }).lean();
  active = new Map(docs.map((d) => [String(d._id), plain(d)]));
  version++;
  return active.size;
}

/** Keep the in-memory copy in step with a saved report; returns the plain copy. */
export function track(doc) {
  const r = plain(doc);
  if (r.status === 'active' && r.expiresAt > Date.now()) active.set(r.id, r);
  else active.delete(r.id);
  version++;
  return r;
}

/** Drop expired reports; returns them (so the map around them can be re-scored). */
export function sweep(now = Date.now()) {
  const gone = [];
  for (const [id, r] of active) if (r.expiresAt <= now) {
    active.delete(id);
    gone.push(r);
  }
  if (gone.length) version++;
  return gone;
}

export const tally = (r) => ({
  still: r.votes.filter((v) => v.value === 'still').length,
  gone: r.votes.filter((v) => v.value === 'gone').length,
});

/** How much to trust a report, 0.1–1: GPS-verified and confirmed reports count for more. */
export function trust(r) {
  const { still, gone } = tally(r);
  return clamp(0.6 + (r.gpsVerified ? 0.2 : 0) + Math.min(0.3, 0.1 * still) - 0.25 * gone, 0.1, 1);
}

/** Freshness, 1 → 0.3 over the report's lifetime. */
export function freshness(r, now = Date.now()) {
  const life = r.expiresAt - r.createdAt;
  return clamp(1 - 0.7 * ((now - r.createdAt) / life), 0.3, 1);
}

/** Distance fall-off: 1 within 150 m, 0 at 750 m. */
export const reach = (d) => (d <= FULL_M ? 1 : clamp(1 - (d - FULL_M) / (REACH_M - FULL_M)));

/** Points one report adds at a place this far away. */
export function reportPoints(r, d, now = Date.now()) {
  return REPORT_TYPES[r.type].points * freshness(r, now) * reach(d) * trust(r);
}

const ago = (ms) => {
  const m = Math.max(0, Math.round(ms / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

/** Reports near a place, nearest first. */
export function reportsNear(lat, lng, list = activeReports()) {
  return list
    .map((r) => ({ r, d: metres(lat, lng, r.lat, r.lng) }))
    .filter(({ d }) => d < REACH_M)
    .sort((a, b) => a.d - b.d);
}

/**
 * The "Live user reports" score part for one place (TRD §23), in the §4 factor format, or null when
 * there are none nearby — then its weight is shared out and the score is exactly what it was before.
 */
export function reportsPart(lat, lng, now = Date.now(), list = activeReports()) {
  const near = reportsNear(lat, lng, list).filter(({ r }) => r.expiresAt > now);
  if (!near.length) return null;
  let factors = near.map(({ r, d }) => {
    const t = REPORT_TYPES[r.type];
    const { still } = tally(r);
    const bits = [
      d < 100 ? 'right here' : `${Math.round(d / 10) * 10} m away`,
      still ? `${still} confirmed` : null,
      r.gpsVerified ? 'GPS-verified' : null,
      'unverified user report',
    ].filter(Boolean);
    return { key: `report-${r.id}`, icon: t.icon, short: `a reported ${t.label.toLowerCase()}`, label: `${t.label} reported ${ago(now - r.createdAt)}`,
      detail: bits.join(' · '), points: reportPoints(r, d, now) };
  });
  const sum = factors.reduce((s, f) => s + f.points, 0);
  if (sum < 0.5) return null;
  const k = sum > 100 ? 100 / sum : 1;
  factors = factors.map((f) => ({ ...f, points: r1(f.points * k) })).filter((f) => f.points > 0);
  return { score: r1(Math.min(100, sum)), factors };
}

/** Numeric reports score for the map surface (no factor objects). */
export function reportsScore(lat, lng, now = Date.now(), list = activeReports()) {
  let sum = 0;
  for (const r of list) {
    if (r.expiresAt <= now) continue;
    const d = metres(lat, lng, r.lat, r.lng);
    if (d < REACH_M) sum += reportPoints(r, d, now);
  }
  return sum < 0.5 ? null : r1(Math.min(100, sum));
}

/** What the map shows for a report; `viewer` is req.user (or null). Reporters stay anonymous. */
export function publicReport(r, viewer) {
  const t = REPORT_TYPES[r.type];
  const { still, gone } = tally(r);
  const mine = viewer && viewer.id === r.user;
  return {
    id: r.id, type: r.type, label: t.label, icon: t.icon, lat: r.lat, lng: r.lng, area: r.area,
    source: r.source, gpsVerified: r.gpsVerified, note: r.note, still, gone,
    trust: Math.round(trust(r) * 100) / 100,
    createdAt: r.createdAt, expiresAt: r.expiresAt,
    mine: Boolean(mine),
    myVote: viewer ? r.votes.find((v) => v.user === viewer.id)?.value ?? null : null,
    canRemove: Boolean(viewer && (mine || viewer.isAdmin)),
  };
}

/** A report as broadcast to every map: no user ids; each map refetches its own view of the list. */
export const broadcastReport = (r) => publicReport(r, null);
