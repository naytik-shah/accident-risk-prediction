// Traffic spot-check: logs what OUR app thinks the traffic slowdown is on a short list of roads, with a timestamp,
// so you can put it next to a Google Maps screenshot taken at the same minute.
//
//   node scripts/traffic_spotcheck.mjs            one run: reads docs/analysis-v2/spotcheck_roads.csv (name,lat,lng,note),
//                                                 asks TomTom for each road and APPENDS one row per road to
//                                                 docs/analysis-v2/traffic_spotcheck_log.csv
//
// Each run uses one TomTom call per road (they count against the monthly free limit, TRD §19).
// Fill the last column ("google_maps_says") by hand after you compare with your screenshot.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(path.join(root, 'server')); // server/.env (the TomTom key) is read from here
const { fetchTraffic } = await import('../server/services/traffic.js');
const { trafficMultiplier } = await import('../server/services/mmr/multipliers.js');

const dir = path.join(root, 'docs', 'analysis-v2');
const roads = fs.readFileSync(path.join(dir, 'spotcheck_roads.csv'), 'utf8').trim().split(/\r?\n/).slice(1)
  .map((l) => { const [name, lat, lng, ...note] = l.split(','); return { name, lat: +lat, lng: +lng, note: note.join(',') }; });
const logFile = path.join(dir, 'traffic_spotcheck_log.csv');
const HEAD = 'timestamp_ist,timestamp_utc,road,lat,lng,our_speed_kmh,free_flow_kmh,our_slowdown_pct,speed_ratio,traffic_multiplier,closed,confidence,status,google_maps_says\n';
if (!fs.existsSync(logFile)) fs.writeFileSync(logFile, HEAD);

const now = new Date();
const ist = new Date(now.getTime() + 5.5 * 3600e3).toISOString().slice(0, 19).replace('T', ' ');
const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
let lines = '';
for (const r of roads) {
  const t = await fetchTraffic({ lat: r.lat, lng: r.lng });
  if (!t.available) {
    lines += [ist, now.toISOString(), q(r.name), r.lat, r.lng, '', '', '', '', '', '', '', q(`no data: ${t.reason}`), ''].join(',') + '\n';
    console.log(`${r.name}: no data (${t.reason})`);
    continue;
  }
  const slow = t.roadClosure ? null : Math.max(0, Math.min(1, (t.freeFlowSpeed - t.currentSpeed) / t.freeFlowSpeed));
  const m = trafficMultiplier(slow);
  lines += [ist, now.toISOString(), q(r.name), r.lat, r.lng, t.currentSpeed, t.freeFlowSpeed, slow == null ? '' : Math.round(slow * 100),
    slow == null ? '' : (1 - slow).toFixed(2), slow == null ? '' : m.x, t.roadClosure ? 1 : 0, t.confidence, 'ok', ''].join(',') + '\n';
  console.log(`${r.name}: ${t.currentSpeed} of ${t.freeFlowSpeed} km/h` + (slow == null ? ' (closed)' : ` · slowdown ${Math.round(slow * 100)}% · ×${m.x}`));
}
fs.appendFileSync(logFile, lines);
console.log(`\nAppended ${roads.length} rows to ${path.relative(root, logFile)} at ${ist} IST`);
