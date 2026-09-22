import mongoose from 'mongoose';

const locationSchema = new mongoose.Schema({
  slug: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  region: String,
  lat: Number,
  lng: Number,
  isLandslideZone: { type: Boolean, default: false },
  slopeRiskFactor: { type: Number, default: null },
  junction: Boolean,
  trafficSignal: Boolean,
  crossing: Boolean,
  roadType: String,
  speedLimit: Number,
  locationDetail: String,
});

export default mongoose.model('Location', locationSchema);
