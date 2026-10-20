import mongoose from 'mongoose';

const { Mixed } = mongoose.Schema.Types;

// One live score per MMR black spot per refresh (TRD §19) — for the trend line on its card.
// Kept apart from RiskSnapshot so the statewide view's data is untouched.
const mmrSnapshotSchema = new mongoose.Schema({
  slug: { type: String, required: true }, // "bs-<black spot id>"
  createdAt: { type: Date, default: Date.now, expires: '30d' }, // trends only need recent history
  status: { type: String, default: 'ok' },
  riskScore: { type: Number, default: null },
  landslideScore: { type: Number, default: null },
  components: Mixed,
  summary: String,
});

mmrSnapshotSchema.index({ slug: 1, createdAt: -1 });

export default mongoose.model('MmrSnapshot', mmrSnapshotSchema);
