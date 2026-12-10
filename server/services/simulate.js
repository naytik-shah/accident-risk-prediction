import { randomUUID } from 'node:crypto';
import { addPoints, endTrip, metres } from './crowd.js';

// v3 demo aid (TRD §24): an admin-only, clearly labelled SIMULATED drive along the Eastern Express
// Highway (Thane → Sion), replayed 6× faster than real time, with a slow stretch around Vikhroli–
// Ghatkopar. Its speeds are tagged "simulated" everywhere and expire after 15 minutes.
const ROUTE = [
  [19.1890, 72.9690], // Teen Hath Naka, Thane
  [19.1735, 72.9575], // Mulund check naka
  [19.1530, 72.9455], // Bhandup
  [19.1290, 72.9330], // Kanjurmarg
  [19.1105, 72.9270], // Vikhroli
  [19.0880, 72.9150], // Ghatkopar
  [19.0660, 72.9000], // Chheda Nagar
  [19.0525, 72.8850], // Chunabhatti
  [19.0430, 72.8660], // Sion
].map(([lat, lng]) => ({ lat, lng }));

// Designed speed (km/h) for the leg starting at each waypoint: free-flowing, then a jam, then easing.
const LEG_KMH = [55, 50, 45, 14, 9, 22, 35, 30];
const SPEEDUP = 6;
const TICK_MS = 1500;

let running = null; // { tripId, timer }

export const simulationRunning = () => Boolean(running);

/** Start the simulated drive. `onTick(cells, point)` is called after each step (for the live push). */
export function startSimulation(user, onTick, onEnd) {
  if (running) return { tripId: running.tripId, already: true };
  const tripId = `sim-${randomUUID().slice(0, 8)}`;
  let leg = 0;
  let along = 0; // metres travelled along the current leg
  let t = Date.now();
  const step = () => {
    const a = ROUTE[leg];
    const b = ROUTE[leg + 1];
    const legM = metres(a, b);
    const kmh = LEG_KMH[leg];
    along += (kmh / 3.6) * (TICK_MS / 1000) * SPEEDUP;
    if (along >= legM) {
      along -= legM;
      leg++;
      if (leg >= ROUTE.length - 1) {
        stopSimulation();
        onEnd?.(tripId);
        return;
      }
    }
    const f = along / metres(ROUTE[leg], ROUTE[leg + 1]);
    const p = { lat: ROUTE[leg].lat + (ROUTE[leg + 1].lat - ROUTE[leg].lat) * f, lng: ROUTE[leg].lng + (ROUTE[leg + 1].lng - ROUTE[leg].lng) * f };
    t += TICK_MS;
    const res = addPoints(tripId, user, [{ ...p, t, accuracy: 5 }], { simulated: true, fixedKmh: LEG_KMH[leg] });
    onTick?.(res.cells, p);
  };
  running = { tripId, timer: setInterval(step, TICK_MS) };
  return { tripId, already: false };
}

export function stopSimulation() {
  if (!running) return false;
  clearInterval(running.timer);
  endTrip(running.tripId);
  running = null;
  return true;
}
