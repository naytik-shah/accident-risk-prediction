import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

// TomTom's free tier is counted per month (checked on docs.tomtom.com/pricing, Dec 2026):
// 200,000 Traffic Flow tile requests and 20,000 Flow Segment Data requests. We stop a little
// short of both, so the app can never run past the free tier. The counts are kept on disk, so
// restarting the server (or `node --watch`) does not reset them or trigger extra tile fetches.

export const LIMITS = { tiles: 190_000, segments: 18_000 };

const dir = new URL('../.cache/', import.meta.url);
const file = new URL('tomtom-quota.json', dir);
const monthKey = (now = Date.now()) => new Date(now).toISOString().slice(0, 7);

let state = { month: monthKey(), tiles: 0, segments: 0 };
try {
  if (existsSync(file)) state = { ...state, ...JSON.parse(readFileSync(file, 'utf8')) };
} catch {
  // start from zero; the counts are only a safety net
}

let persist = true;
function save() {
  if (!persist) return;
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, JSON.stringify(state));
  } catch {
    // read-only disk: keep counting in memory
  }
}

function roll(now) {
  if (state.month !== monthKey(now)) state = { month: monthKey(now), tiles: 0, segments: 0 };
}

/** Ask to make one request of this kind ('tiles' or 'segments'). Returns false when the month's budget is used up. */
export function takeQuota(kind, now = Date.now()) {
  roll(now);
  if (state[kind] >= LIMITS[kind]) return false;
  state[kind]++;
  if (kind === 'segments' || state.tiles % 20 === 0) save();
  return true;
}

export const quotaUsage = (now = Date.now()) => {
  roll(now);
  return { month: state.month, tiles: state.tiles, segments: state.segments, limits: LIMITS };
};
export const saveQuota = save;

/** For tests: start from a given count. */
export function _setQuota(next) {
  persist = false; // tests must never overwrite the real counts on disk
  state = { month: monthKey(), tiles: 0, segments: 0, ...next };
}
