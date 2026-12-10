import mongoose from 'mongoose';

// v3 accounts (TRD §21): needed only to send live reports, vote on them or share a trip.
// Viewing the map stays public. Passwords are stored as bcrypt hashes, never in plain text.
const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  name: { type: String, required: true, trim: true, maxlength: 60 },
  passwordHash: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
});

export default mongoose.model('User', userSchema);
