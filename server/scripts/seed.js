import mongoose from 'mongoose';
import { config } from '../config/index.js';
import { seedLocations } from '../db.js';

await mongoose.connect(config.mongoUri);
const n = await seedLocations();
console.log(`Seeded ${n} locations`);
await mongoose.disconnect();
