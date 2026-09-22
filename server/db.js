import Location from './models/Location.js';
import { LOCATIONS } from './config/locations.js';

// Idempotent upsert of the fixed 18 locations; removes anything not in the list.
export async function seedLocations() {
  await Location.bulkWrite(
    LOCATIONS.map((loc) => ({
      updateOne: { filter: { slug: loc.slug }, update: { $set: loc }, upsert: true },
    })),
  );
  await Location.deleteMany({ slug: { $nin: LOCATIONS.map((l) => l.slug) } });
  return LOCATIONS.length;
}
