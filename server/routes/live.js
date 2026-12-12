import { Router } from 'express';
import mongoose from 'mongoose';
import Report from '../models/Report.js';
import { requireAdmin, requireUser } from '../middleware/auth.js';
import { rateLimiter } from '../middleware/rateLimit.js';
import { addClient, broadcast, eventsSince } from '../services/live.js';
import { REPORT_TYPES, activeReports, broadcastReport, expiryFor, incidentsOf, metres, publicIncident, publicIncidentOf, sweep, tally, track, HIDE_AFTER_GONE } from '../services/reports.js';
import { addPoints, crowdCells, endTrip, sweepCrowd, tripDots, tripOwner } from '../services/crowd.js';
import { startSimulation, stopSimulation, simulationRunning } from '../services/simulate.js';
import { applyLive } from '../services/mmr/engine.js';
import { cellAt, insideMmr, AREA_PROPS, CELLS } from '../services/mmr/data.js';
import { onTrafficUpdate } from '../services/tiletraffic.js';

// v3 live layer (TRD §22–§25): user reports, shared trips and the event stream every map listens to.
const router = Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
const byUser = (req) => req.user?.id ?? req.ip;

// ---- the live stream (Server-Sent Events) ----
router.get('/live/stream', (req, res) => {
  // Raw headers: Express's res.set would append "; charset=utf-8", and cloudflared (the phone demo
  // link) only streams events immediately when the type is exactly text/event-stream.
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 5000\n\n');
  const remove = addClient(res);
  req.on('close', remove);
});

// Polling fallback for connections that can't stream (see services/live.js).
router.get('/live/events', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(eventsSince(Number(req.query.since)));
});

/** Re-score around the given points / cells and push the result to every open map. */
function pushPatch(points, cells = []) {
  const patch = applyLive(points, cells);
  if (patch && (patch.scores.length || Object.keys(patch.blackspots).length)) broadcast('surface:patch', patch);
}

// ---- reports ----
const reportLimit = rateLimiter({ limit: 5, windowMs: 10 * 60 * 1000, key: byUser, message: 'You can send up to 5 reports every 10 minutes — please wait a little.' });
const voteLimit = rateLimiter({ limit: 30, windowMs: 10 * 60 * 1000, key: byUser, message: 'Too many votes — please wait a few minutes.' });

router.get('/reports', (req, res) => {
  res.json({ types: REPORT_TYPES, reports: incidentsOf().map((i) => publicIncident(i, req.user)) });
});

router.post('/reports', requireUser, reportLimit, wrap(async (req, res) => {
  const { type, source } = req.body ?? {};
  const lat = Number(req.body?.lat);
  const lng = Number(req.body?.lng);
  if (!REPORT_TYPES[type]) return res.status(400).json({ error: 'Pick what you are reporting.' });
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !insideMmr(lat, lng)) {
    return res.status(400).json({ error: 'Reports must be inside the Mumbai Metropolitan Region.' });
  }
  const cell = cellAt(lat, lng);
  if (!cell) return res.status(400).json({ error: 'That point is not near a mapped road. Pick a spot on or next to a road.' });
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 140) : '';

  // The same person reporting the same thing again nearby is a duplicate, not a second report.
  const dup = activeReports().find((r) => r.user === req.user.id && r.type === type && metres(lat, lng, r.lat, r.lng) < 200);
  if (dup) return res.status(409).json({ error: 'You already reported this here — it is still on the map.' });

  const d = req.body?.device;
  const device = d && Number.isFinite(Number(d.lat)) && Number.isFinite(Number(d.lng))
    ? { lat: Number(d.lat), lng: Number(d.lng), accuracy: Number.isFinite(Number(d.accuracy)) ? Number(d.accuracy) : null }
    : null;
  // GPS-verified: the phone itself was within 300 m of the reported spot, with a decent fix.
  const gpsVerified = Boolean(source === 'gps' && device && device.accuracy != null && device.accuracy <= 100 && metres(lat, lng, device.lat, device.lng) <= 300);

  const t = REPORT_TYPES[type];
  const doc = await Report.create({
    user: req.user.id, type, location: { type: 'Point', coordinates: [lng, lat] }, cellId: cell.id,
    area: AREA_PROPS[cell.area]?.name ?? null, source: source === 'gps' ? 'gps' : 'map', device, gpsVerified, note: note || undefined,
    expiresAt: new Date(Date.now() + t.lifetimeMin * 60000),
  });
  const r = track(doc);
  broadcast('report:new', broadcastReport(r));
  pushPatch([{ lat, lng }]);
  res.status(201).json({ report: publicIncidentOf(r.id, req.user) });
}));

router.post('/reports/:id/vote', requireUser, voteLimit, wrap(async (req, res) => {
  const value = req.body?.value;
  if (!['still', 'gone'].includes(value)) return res.status(400).json({ error: 'Vote "still" or "gone".' });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Report not found.' });
  const doc = await Report.findById(req.params.id);
  if (!doc || doc.status !== 'active' || doc.expiresAt <= new Date()) return res.status(404).json({ error: 'That report has expired or was removed.' });
  if (String(doc.user) === req.user.id) return res.status(400).json({ error: "You can't vote on your own report." });
  doc.votes = doc.votes.filter((v) => String(v.user) !== req.user.id);
  doc.votes.push({ user: req.user.id, value, at: new Date() });
  const { still, gone } = tally({ votes: doc.votes.map((v) => ({ value: v.value })) });
  // Hidden for everyone once enough people say it's gone, or at once when an admin does.
  if ((gone >= HIDE_AFTER_GONE && gone > still) || (value === 'gone' && req.user.isAdmin)) doc.status = 'hidden';
  // "Still there" restarts the clock: it now ends one full lifetime after the latest such vote.
  doc.expiresAt = new Date(expiryFor(doc.type, doc.createdAt, doc.votes));
  await doc.save();
  const r = track(doc);
  broadcast(r.status === 'active' ? 'report:update' : 'report:remove', broadcastReport(r));
  pushPatch([{ lat: r.lat, lng: r.lng }]);
  res.json({ report: r.status === 'active' ? publicIncidentOf(r.id, req.user) : null, hidden: r.status !== 'active', goneNeeded: HIDE_AFTER_GONE });
}));

router.delete('/reports/:id', requireUser, wrap(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Report not found.' });
  const doc = await Report.findById(req.params.id);
  if (!doc || doc.status === 'removed') return res.status(404).json({ error: 'Report not found.' });
  if (String(doc.user) !== req.user.id && !req.user.isAdmin) return res.status(403).json({ error: 'Only the reporter or an admin can remove this.' });
  doc.status = 'removed';
  await doc.save();
  const r = track(doc);
  broadcast('report:remove', broadcastReport(r));
  pushPatch([{ lat: r.lat, lng: r.lng }]);
  res.json({ ok: true });
}));

// ---- shared trips ----
const pingLimit = rateLimiter({ limit: 120, windowMs: 10 * 60 * 1000, key: byUser, message: 'Too many trip updates.' });
let lastCrowd = new Set();
let lastTripsPush = 0;

function pushTrips(force = false) {
  const now = Date.now();
  if (!force && now - lastTripsPush < 1000) return;
  lastTripsPush = now;
  const cells = crowdCells(now);
  const current = new Set(cells.map((c) => c.cell));
  pushPatch([], [...new Set([...lastCrowd, ...current])]);
  lastCrowd = current;
  broadcast('trips', { dots: tripDots(now), cells });
}

router.get('/trips', (req, res) => {
  res.json({ dots: tripDots(Date.now(), req.user), cells: crowdCells(), simulating: simulationRunning() });
});

router.post('/trips/ping', requireUser, pingLimit, (req, res) => {
  const tripId = String(req.body?.tripId ?? '');
  if (!/^[A-Za-z0-9-]{8,64}$/.test(tripId) || tripId.startsWith('sim-')) return res.status(400).json({ error: 'Bad trip id.' });
  const owner = tripOwner(tripId);
  if (owner && String(owner) !== req.user.id) return res.status(403).json({ error: 'Not your trip.' });
  const now = Date.now();
  const points = (Array.isArray(req.body?.points) ? req.body.points.slice(0, 60) : [])
    .map((p) => ({ lat: Number(p.lat), lng: Number(p.lng), accuracy: p.accuracy == null ? null : Number(p.accuracy),
      // Trust the phone's clock only if it is within 10 minutes of ours.
      t: Number.isFinite(Number(p.t)) && Math.abs(Number(p.t) - now) < 10 * 60000 ? Number(p.t) : now }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && insideMmr(p.lat, p.lng));
  if (!points.length) return res.json({ accepted: 0, skipped: ['outside MMR or no points'] });
  const result = addPoints(tripId, req.user.id, points);
  pushTrips();
  res.json(result);
});

router.post('/trips/end', requireUser, (req, res) => {
  endTrip(String(req.body?.tripId ?? ''), req.user.id);
  pushTrips(true);
  res.json({ ok: true });
});

router.post('/trips/simulate', requireAdmin, (req, res) => {
  const out = startSimulation(req.user.id, () => pushTrips(), () => pushTrips(true));
  res.json(out);
});

router.post('/trips/simulate/stop', requireAdmin, (req, res) => {
  stopSimulation();
  pushTrips(true);
  res.json({ ok: true });
});

// New TomTom tile traffic (every 15 min): re-score every road cell and push only the ones that changed.
onTrafficUpdate(() => pushPatch([], CELLS.map((c) => c.i)));

// ---- housekeeping: expire reports and old trip speeds every 30 s ----
setInterval(() => {
  const expired = sweep();
  for (const r of expired) broadcast('report:remove', broadcastReport(r));
  if (expired.length) pushPatch(expired.map((r) => ({ lat: r.lat, lng: r.lng })));
  if (sweepCrowd()) pushTrips(true);
}, 30 * 1000).unref();

export default router;
