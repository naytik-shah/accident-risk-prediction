import { Router } from 'express';
import mongoose from 'mongoose';
import Location from '../models/Location.js';
import RiskSnapshot from '../models/RiskSnapshot.js';
import { refreshAll } from '../services/riskEngine.js';
import { mlHealth } from '../services/model.js';
import { BOUNDARY, latestGrid } from '../services/grid.js';
import { DISTRICTS } from '../services/districts.js';
import { probe, ProbeError } from '../services/probe.js';
import { HIGHWAYS, latestHighways } from '../services/highways.js';

const router = Router();

const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);

async function latestPerLocation() {
  const locations = await Location.find().lean();
  const latest = await RiskSnapshot.aggregate([
    { $sort: { createdAt: -1 } },
    { $group: { _id: '$slug', doc: { $first: '$$ROOT' } } },
  ]);
  const bySlug = Object.fromEntries(latest.map((l) => [l._id, l.doc]));
  return locations.map((location) => ({ location, snapshot: bySlug[location.slug] ?? null }));
}

router.get('/health', wrap(async (req, res) => {
  res.json({
    server: 'ok',
    mongo: mongoose.connection.readyState === 1 ? 'up' : 'down',
    ml: await mlHealth(),
  });
}));

router.get('/locations', wrap(async (req, res) => {
  res.json(await Location.find().lean());
}));

// Latest stored snapshot per location — no recompute.
router.get('/risk', wrap(async (req, res) => {
  res.json({ updatedAt: new Date(), items: await latestPerLocation(), grid: latestGrid().cells });
}));

// Public deployment guard: a full refresh costs 18 TomTom calls, so recompute
// at most once a minute — later requests get the fresh stored results.
const REFRESH_MIN_MS = 60 * 1000;
let lastRefresh = 0;

// Fetch live data + recompute all 18 locations (TRD §8).
router.post('/risk/refresh', wrap(async (req, res) => {
  if (Date.now() - lastRefresh > REFRESH_MIN_MS) {
    lastRefresh = Date.now();
    await refreshAll().catch((err) => {
      lastRefresh = 0;
      throw err;
    });
  }
  res.json({ updatedAt: new Date(), items: await latestPerLocation(), grid: latestGrid().cells });
}));

// Maharashtra border (simplified geoBoundaries ADM1) for the map mask + surface clip.
router.get('/boundary', (req, res) => {
  res.set('Cache-Control', 'public, max-age=86400').json(BOUNDARY);
});

// District crash history (2022) + black spots (2021–23) for the Districts view.
router.get('/districts', (req, res) => {
  res.set('Cache-Control', 'public, max-age=86400').json(DISTRICTS);
});

// Statewide view: major highways with live segment scores and their black spots (TRD §4d).
router.get('/highways', (req, res) => {
  const { updatedAt, scores } = latestHighways();
  res.json({ ...HIGHWAYS, updatedAt, scores });
});

// Each probe costs one TomTom call: cap it per visitor (40 taps / 10 min).
const PROBE_LIMIT = 40;
const PROBE_WINDOW_MS = 10 * 60 * 1000;
const probeHits = new Map();
function probeAllowed(ip) {
  const now = Date.now();
  const hits = (probeHits.get(ip) ?? []).filter((t) => now - t < PROBE_WINDOW_MS);
  if (hits.length >= PROBE_LIMIT) return false;
  hits.push(now);
  probeHits.set(ip, hits);
  if (probeHits.size > 5000) probeHits.delete(probeHits.keys().next().value);
  return true;
}

// Tap-anywhere: score any point in Maharashtra on demand (not stored).
router.get('/probe', async (req, res, next) => {
  if (!probeAllowed(req.ip)) {
    return res.status(429).json({ error: 'Too many taps — please wait a few minutes and try again.' });
  }
  try {
    const region = req.query.region === 'mmr' ? 'mmr' : 'state';
    res.json(await probe(Number(req.query.lat), Number(req.query.lng), { region }));
  } catch (err) {
    if (err instanceof ProbeError) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

router.get('/risk/:slug/history', wrap(async (req, res) => {
  const limit = Math.min(50, Number(req.query.limit) || 10);
  const docs = await RiskSnapshot.find({ slug: req.params.slug })
    .sort({ createdAt: -1 })
    .limit(limit)
    .select('createdAt riskScore landslideScore status')
    .lean();
  res.json(docs.reverse());
}));

export default router;
