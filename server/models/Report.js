import mongoose from 'mongoose';

// v3 live user report (TRD §22): something a logged-in user saw on an MMR road. Unverified by design,
// shown as such, never a model input or a training label (TRD §11, §13). Deleted by Mongo at expiresAt.
const voteSchema = new mongoose.Schema(
  { user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, value: { type: String, enum: ['still', 'gone'] }, at: { type: Date, default: Date.now } },
  { _id: false },
);

const reportSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, required: true, enum: ['accident', 'landslide', 'waterlogging', 'traffic', 'roadwork', 'pothole'] },
  location: { type: { type: String, enum: ['Point'], default: 'Point' }, coordinates: { type: [Number], required: true } }, // [lng, lat]
  cellId: Number,
  area: String,
  source: { type: String, enum: ['gps', 'map'], default: 'map' },
  device: { lat: Number, lng: Number, accuracy: Number }, // where the phone was, if it shared GPS
  gpsVerified: { type: Boolean, default: false },
  note: { type: String, maxlength: 140, trim: true },
  votes: [voteSchema],
  status: { type: String, enum: ['active', 'hidden', 'removed'], default: 'active' },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
});

reportSchema.index({ location: '2dsphere' });
reportSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
reportSchema.index({ status: 1, expiresAt: 1 });

export default mongoose.model('Report', reportSchema);
