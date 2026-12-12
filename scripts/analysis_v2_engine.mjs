// Helper for scripts/analysis_v2.py: runs the REAL server scoring code (legacy composite and the new multipliers)
// over sampled hours so the analysis never re-implements the formulas. Reads JSON on stdin, writes JSON to stdout.
//   in : { risk: [per-cell model percentile 0-100], samples: [{ ts, w: weather }] }
//   out: { samples: [{ ts, timeX, timeLabel, weatherX, weatherLabel, legacy: [g,y,o,r counts] }] }
import { timeHazard, fastScore } from '../server/services/mmr/score.js';
import { timeMultiplier, weatherMultiplier } from '../server/services/mmr/multipliers.js';
import { weatherHazard } from '../server/services/scoring.js';

const input = JSON.parse(await new Promise((res) => { let s = ''; process.stdin.on('data', (d) => (s += d)); process.stdin.on('end', () => res(s)); }));
const band = (v) => (v < 30 ? 0 : v < 50 ? 1 : v < 70 ? 2 : 3);
const out = input.samples.map(({ ts, w }) => {
  const t = timeMultiplier(ts);
  const wm = weatherMultiplier(w, { now: ts });
  const wScore = weatherHazard(w, { lighting: false }).score;
  const time = timeHazard(ts)?.score ?? null;
  const counts = [0, 0, 0, 0];
  for (const m of input.risk) { const s = fastScore(m, wScore, time); if (s != null) counts[band(s)]++; }
  return { ts, timeX: t.x, timeLabel: t.label, weatherX: wm.x, weatherLabel: wm.label, legacy: counts };
});
process.stdout.write(JSON.stringify({ samples: out }));
