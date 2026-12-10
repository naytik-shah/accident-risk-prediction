import mongoose from 'mongoose';

// v3 "Share my trip" (TRD §24): one moving-speed sample from a shared trip. Kept 30 minutes
// (simulated ones 15), then deleted by Mongo. Only speeds per road stretch and an anonymous dot are shown.
const tripPingSchema = new mongoose.Schema({
  tripId: { type: String, required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  location: { type: { type: String, enum: ['Point'], default: 'Point' }, coordinates: [Number] }, // [lng, lat]
  t: Date,
  accuracy: Number,
  speedKmh: Number,
  cellId: Number,
  simulated: { type: Boolean, default: false },
  expiresAt: { type: Date, required: true },
});

tripPingSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model('TripPing', tripPingSchema);
