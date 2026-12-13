import Report from '../models/Report.js';

// v3 live user reports (TRD §22–§23). Active reports are kept in memory (there are only ever a
// handful), so scoring a place or the whole surface never waits on the database.

/** Report kinds: how long one stays on the map and how much it can add (illustrative defaults). */
export const REPORT_TYPES = {
  accident: { label: 'Accident', icon: 'warning', lifetimeMin: 45, points: 100 },
  landslide: { label: 'Landslide / debris', icon: 'mountain', lifetimeMin: 120, points: 100 },
  waterlogging: { label: 'Waterlogging', icon: 'drop', lifetimeMin: 60, points: 80 },
  traffic: { label: 'Heavy traffic', icon: 'car', lifetimeMin: 15, points: 60 },
  roadwork: { label: 'Road work / closure', icon: 'cone', lifetimeMin: 120, points: 50 },
  pothole: { label: 'Pothole / bad road', icon: 'road', lifetimeMin: 1440, points: 40 },
};

export const MERGE_M = 200; // same kind of report this close together is one incident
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
    votes: (o.votes ?? []).map((v) => ({ user: String(v.user), value: v.value, at: new Date(v.at ?? o.createdAt).getTime() })),
    status: o.status,
    createdAt: new Date(o.createdAt).getTime(),
    expiresAt: new Date(o.expiresAt).getTime(),
  };
};

export async function loadReports() {
  const docs = await Report.find({ status: 'active', expiresAt: { $gt: new Date() } }).lean();
  // Lifetimes can change (v3.2 shortened them): re-apply the current ones to reports already saved, so an old
  // accident report does not keep its old 3 h. Only ever shortens; the database copy is updated to match.
  for (const d of docs) {
    const due = expiryFor(d.type, d.createdAt, (d.votes ?? []).map((v) => ({ value: v.value, at: v.at ?? d.createdAt })));
    if (due < +new Date(d.expiresAt)) {
      d.expiresAt = new Date(due);
      await Report.updateOne({ _id: d._id }, { expiresAt: d.expiresAt });
    }
  }
  const now = Date.now();
  active = new Map(docs.filter((d) => +new Date(d.expiresAt) > now).map((d) => [String(d._id), plain(d)]));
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

const lifeMs = (type) => REPORT_TYPES[type].lifetimeMin * 60000;

/**
 * When a report ends (TRD §22): its normal lifetime counted from the LATEST "still there" vote, or
 * from when it was made if nobody has confirmed it. There is no maximum. "Gone" votes don't move it.
 */
export function expiryFor(type, createdAt, votes = []) {
  const start = votes.reduce((t, v) => (v.value === 'still' ? Math.max(t, +new Date(v.at)) : t), +new Date(createdAt));
  return start + lifeMs(type);
}

/** Freshness, 1 → 0 over the report's lifetime (counted from the last "still there" vote). */
export function freshness(r, now = Date.now()) {
  const life = lifeMs(r.type);
  const start = Math.max(r.createdAt, r.expiresAt - life);
  return clamp(1 - (now - start) / life);
}

/** Distance fall-off: 1 within 150 m, 0 at 750 m. */
export const reach = (d) => (d <= FULL_M ? 1 : clamp(1 - (d - FULL_M) / (REACH_M - FULL_M)));

const ago = (ms) => {
  const m = Math.max(0, Math.round(ms / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

/**
 * Merge reports of the same kind within 200 m into one incident (TRD §23). Points never add across
 * people: an incident is worth its strongest report, and trust goes up a little for each extra
 * person who reported it. The incident keeps the oldest report's id and place so it stays put.
 */
let incMemo = { list: null, now: 0, out: [] };
export function incidentsOf(list = activeReports(), now = Date.now()) {
  if (incMemo.list === list && incMemo.now === now) return incMemo.out;
  const live = list.filter((r) => r.expiresAt > now).sort((a, b) => a.createdAt - b.createdAt);
  const group = live.map((_, i) => i);
  const find = (i) => (group[i] === i ? i : (group[i] = find(group[i])));
  for (let i = 0; i < live.length; i++)
    for (let j = i + 1; j < live.length; j++)
      if (live[i].type === live[j].type && metres(live[i].lat, live[i].lng, live[j].lat, live[j].lng) < MERGE_M) group[find(j)] = find(i);
  const byRoot = new Map();
  live.forEach((r, i) => byRoot.set(find(i), [...(byRoot.get(find(i)) ?? []), r]));
  const out = [...byRoot.values()].map((members) => {
    const first = members[0];
    const strongest = members.reduce((b, r) => (freshness(r, now) * trust(r) > freshness(b, now) * trust(b) ? r : b));
    const reporters = new Set(members.map((m) => m.user)).size;
    return {
      id: first.id, type: first.type, lat: first.lat, lng: first.lng, area: first.area, members, reporters, first, strongest,
      createdAt: first.createdAt,
      expiresAt: Math.max(...members.map((m) => m.expiresAt)),
      gpsVerified: members.some((m) => m.gpsVerified),
      trust: clamp(trust(strongest) + 0.1 * (reporters - 1), 0.1, 1),
      freshness: Math.max(...members.map((m) => freshness(m, now))),
    };
  });
  incMemo = { list, now, out };
  return out;
}

/** Points an incident adds at a place this far away: the strongest report's, not a sum. */
export const incidentPoints = (inc, d, now = Date.now()) =>
  REPORT_TYPES[inc.type].points * Math.max(...inc.members.map((m) => freshness(m, now))) * reach(d) * inc.trust;

const people = (n) => (n > 1 ? `reported by ${n} people` : null);

/** Incidents within reach of a place, nearest first. Heavy traffic is a traffic-part clue, not a reports-part one. */
function incidentsNear(lat, lng, now, list, traffic) {
  return incidentsOf(list, now)
    .filter((i) => (i.type === 'traffic') === traffic)
    .map((inc) => ({ inc, d: metres(lat, lng, inc.lat, inc.lng) }))
    .filter(({ d }) => d < REACH_M)
    .sort((a, b) => a.d - b.d);
}

/**
 * The "Live user reports" score part for one place (TRD §23), in the §4 factor format, or null when
 * there are none nearby — then its weight is shared out and the score is exactly what it was before.
 */
export function reportsPart(lat, lng, now = Date.now(), list = activeReports()) {
  const near = incidentsNear(lat, lng, now, list, false);
  if (!near.length) return null;
  let factors = near.map(({ inc, d }) => {
    const t = REPORT_TYPES[inc.type];
    const still = inc.members.reduce((s, m) => s + tally(m).still, 0);
    const bits = [
      d < 100 ? 'right here' : `${Math.round(d / 10) * 10} m away`,
      people(inc.reporters),
      still ? `${still} confirmed` : null,
      inc.gpsVerified ? 'GPS-verified' : null,
      'unverified user report',
    ].filter(Boolean);
    return { key: `report-${inc.id}`, icon: t.icon, short: `a reported ${t.label.toLowerCase()}`, label: `${t.label} reported ${ago(now - inc.createdAt)}`,
      detail: bits.join(' · '), points: incidentPoints(inc, d, now), type: inc.type, distanceM: Math.round(d) };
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
  for (const { inc, d } of incidentsNear(lat, lng, now, list, false)) sum += incidentPoints(inc, d, now);
  return sum < 0.5 ? null : r1(Math.min(100, sum));
}

/**
 * Heavy-traffic reports as crowd evidence for the TRAFFIC part (TRD §23), in the same shape as the
 * crowd-speed part. They stay out of the reports part, so traffic is never counted twice. Real
 * TomTom data wins where there is any; this stands in where there is none.
 */
export function trafficEvidence(lat, lng, now = Date.now(), list = activeReports()) {
  const near = incidentsNear(lat, lng, now, list, true);
  if (!near.length) return null;
  const { inc, d } = near[0];
  const points = r1(Math.min(100, Math.max(...near.map((n) => incidentPoints(n.inc, n.d, now)))));
  if (points < 0.5) return null;
  const bits = [d < 100 ? 'right here' : `${Math.round(d / 10) * 10} m away`, people(inc.reporters), 'unverified user report'].filter(Boolean);
  return { score: points, factors: [{ key: `report-${inc.id}`, icon: 'car', short: 'reported heavy traffic', label: `Heavy traffic reported ${ago(now - inc.createdAt)}`,
    detail: bits.join(' · '), points }] };
}

/** What the map shows for an incident; `viewer` is req.user (or null). Reporters stay anonymous. */
export function publicIncident(inc, viewer) {
  const t = REPORT_TYPES[inc.type];
  const first = inc.first;
  const still = inc.members.reduce((s, m) => s + tally(m).still, 0);
  const gone = inc.members.reduce((s, m) => s + tally(m).gone, 0);
  const mine = Boolean(viewer && viewer.id === first.user);
  return {
    id: inc.id, type: inc.type, label: t.label, icon: t.icon, lat: inc.lat, lng: inc.lng, area: inc.area,
    source: first.source, gpsVerified: inc.gpsVerified, note: inc.members.find((m) => m.note)?.note ?? null, still, gone,
    reporters: inc.reporters,
    trust: Math.round(inc.trust * 100) / 100,
    createdAt: inc.createdAt, expiresAt: inc.expiresAt,
    mine,
    myVote: viewer ? first.votes.find((v) => v.user === viewer.id)?.value ?? null : null,
    canRemove: Boolean(viewer && (mine || viewer.isAdmin)),
  };
}

/** The public incident that report `id` belongs to (its id may differ once reports merge). */
export function publicIncidentOf(id, viewer) {
  const inc = incidentsOf().find((i) => i.members.some((m) => m.id === id));
  return inc ? publicIncident(inc, viewer) : null;
}

/** One single report, as published before reports merged (kept for the broadcast). */
export function publicReport(r, viewer) {
  const t = REPORT_TYPES[r.type];
  const { still, gone } = tally(r);
  const mine = viewer && viewer.id === r.user;
  return {
    id: r.id, type: r.type, label: t.label, icon: t.icon, lat: r.lat, lng: r.lng, area: r.area,
    source: r.source, gpsVerified: r.gpsVerified, note: r.note, still, gone, reporters: 1,
    trust: Math.round(trust(r) * 100) / 100,
    createdAt: r.createdAt, expiresAt: r.expiresAt,
    mine: Boolean(mine),
    myVote: viewer ? r.votes.find((v) => v.user === viewer.id)?.value ?? null : null,
    canRemove: Boolean(viewer && (mine || viewer.isAdmin)),
  };
}

/** A report as broadcast to every map: no user ids; each map refetches its own view of the list. */
export const broadcastReport = (r) => publicReport(r, null);
