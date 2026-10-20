import mongoose from 'mongoose';

const { Mixed } = mongoose.Schema.Types;

const riskSnapshotSchema = new mongoose.Schema({
  location: { type: mongoose.Schema.Types.ObjectId, ref: 'Location', required: true },
  slug: { type: String, required: true, index: true },
  createdAt: { type: Date, default: Date.now, index: true },

  // 'ok' | 'unavailable' (weather failed → no score, TRD §9)
  status: { type: String, default: 'ok' },

  weather: Mixed,          // raw live values + derived categories
  features: Mixed,         // exact body sent to FastAPI /predict
  model: Mixed,            // { baseScore, classProbs, predictedClass }
  modelUnavailable: { type: Boolean, default: false },

  traffic: Mixed,          // { currentSpeed, freeFlowSpeed, congestionFactor }
  trafficAvailable: { type: Boolean, default: false },
  district: Mixed,         // district crash history used for the score (TRD §4)

  riskScore: { type: Number, default: null },  // composite, TRD §4
  components: Mixed,       // { model, weather, traffic, road } → { score, weight, contribution, factors }
  reasons: Mixed,          // flattened factors ranked by contribution
  summary: String,         // one-line plain-English why
  landslide: Mixed,        // { score, rainfall24h, slopeRiskFactor, summary } or null
  landslideScore: { type: Number, default: null },
});

riskSnapshotSchema.index({ slug: 1, createdAt: -1 });

export default mongoose.model('RiskSnapshot', riskSnapshotSchema);
