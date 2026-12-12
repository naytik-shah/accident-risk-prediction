import { Router } from 'express';
import MmrSnapshot from '../models/MmrSnapshot.js';
import { AREAS, BLACKSPOTS, CELLS, CELL_META, INSIGHTS, MMR_BORDER, MMR_BOUNDS } from '../services/mmr/data.js';
import { blackspotLocation, latestMmr, mmrModelMeta, refreshMmr, scoreSpot } from '../services/mmr/engine.js';
import { HILL_GRADIENT_PCT } from '../services/mmr/score.js';

// MMR API (TRD §6 v2 additions). Static data is sent once and cached by the browser; live scores
// come from /risk and /refresh as arrays aligned with the static cell list.

const router = Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
const day = (res) => res.set('Cache-Control', 'public, max-age=3600');

// Everything that doesn't change between refreshes: border, areas, cells, black spots.
let staticPayload = null;
router.get('/static', (req, res) => {
  staticPayload ??= {
    border: MMR_BORDER,
    bounds: MMR_BOUNDS,
    areas: AREAS,
    cells: {
      cellDeg: CELL_META.cellDeg,
      lat: CELLS.map((c) => c.lat),
      lng: CELLS.map((c) => c.lng),
      area: CELLS.map((c) => c.area),
      hill: CELLS.map((c) => (c.gradient >= HILL_GRADIENT_PCT ? 1 : 0)),
    },
    blackspots: BLACKSPOTS.map((b) => blackspotLocation(b)),
  };
  day(res).json(staticPayload);
});

const payload = (s) =>
  s && {
    updatedAt: s.updatedAt,
    modelAvailable: s.modelAvailable,
    weatherAvailable: s.weatherAvailable,
    traffic: s.traffic,
    calibration: s.calibration,
    baseRate: s.baseRate,
    now: s.now,
    scores: s.scores,
    liveScores: s.liveScores ?? null,
    model: s.model,
    landslides: s.landslides,
    time: s.time,
    weather: s.weather,
    areas: s.areas,
    blackspots: Object.fromEntries(s.blackspots.map((b) => [b.id, b.snapshot])),
  };

// Latest live state (computes once on first call).
router.get('/risk', wrap(async (req, res) => {
  res.json(payload(latestMmr() ?? (await refreshMmr())));
}));

// Recompute live — at most once a minute (Open-Meteo and the model service are shared).
let last = 0;
router.post('/refresh', wrap(async (req, res) => {
  // The throttle doesn't apply while the last state has no model (e.g. the model service was still starting).
  if (Date.now() - last > 60 * 1000 || !latestMmr() || !latestMmr().modelAvailable) {
    last = Date.now();
    await refreshMmr().catch((err) => {
      last = 0;
      throw err;
    });
  }
  res.json(payload(latestMmr()));
}));

// One black spot with live TomTom traffic (opened card).
router.get('/spot/:id', wrap(async (req, res) => {
  const item = await scoreSpot(req.params.id);
  if (!item) return res.status(404).json({ error: 'Unknown black spot' });
  res.json(item);
}));

router.get('/spot/:id/history', wrap(async (req, res) => {
  const limit = Math.min(50, Number(req.query.limit) || 12);
  const docs = await MmrSnapshot.find({ slug: `bs-${req.params.id}` }).sort({ createdAt: -1 }).limit(limit)
    .select('createdAt riskScore landslideScore status').lean();
  res.json(docs.reverse());
}));

// "Why crashes happen" panel: report data + what the model learned (from the model service).
router.get('/insights', wrap(async (req, res) => {
  if (!INSIGHTS) return res.status(503).json({ error: 'insights.json not built' });
  if (!latestMmr()) await refreshMmr().catch(() => null);
  res.json({ ...INSIGHTS, model: mmrModelMeta() });
}));

export default router;
