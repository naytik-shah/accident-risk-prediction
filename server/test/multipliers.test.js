// Road colour + live multiplier (TRD §14). Run: npm --prefix server test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { INSIGHTS } from '../services/mmr/data.js';
import {
  BASE_RATE, arrowOf, baseBand, liveMultiplier, reportsMultiplier, roadMultiple, timeMultiplier, trafficMultiplier, weatherMultiplier,
} from '../services/mmr/multipliers.js';

const DRY = { precipitationRate: 0, rainLast3h: 0, visibility: 10000, lighting: 'Day' };
// IST wall-clock → timestamp (month is 0-based)
const ist = (y, mo, d, h) => Date.UTC(y, mo, d, h, 0, 0) - 5.5 * 3600 * 1000;
const NOON = ist(2026, 0, 14, 12); // a Wednesday

test('road colour: green < 1x, yellow 1-2x, orange 2-4x, red >= 4x of the base rate', () => {
  const at = (m) => baseBand(m).key;
  assert.equal(at(0), 'green');
  assert.equal(at(0.99), 'green');
  assert.equal(at(1), 'yellow');
  assert.equal(at(1.99), 'yellow');
  assert.equal(at(2), 'orange');
  assert.equal(at(3.99), 'orange');
  assert.equal(at(4), 'red');
  assert.equal(at(50), 'red');
  assert.equal(baseBand(null), null);
  assert.equal(roadMultiple(BASE_RATE), 1);
  assert.equal(roadMultiple(null), null);
});

test('the base rate is the one in the model file, and the colour split is about 85 / 5 / 4.5 / 5.5', () => {
  const meta = JSON.parse(readFileSync(new URL('../../ml-service/mmr_model_meta.json', import.meta.url)));
  assert.ok(Math.abs(meta.base_rate - BASE_RATE) < 1e-6);
  // 201 stored quantiles = every 0.5th percentile of the probabilities over all road cells
  const q = meta.score.quantiles;
  const share = (lo, hi) => q.filter((v) => v / BASE_RATE >= lo && v / BASE_RATE < hi).length / (q.length - 1);
  assert.ok(Math.abs(share(0, 1) - 0.85) < 0.01);
  assert.ok(Math.abs(share(1, 2) - 0.05) < 0.01);
  assert.ok(Math.abs(share(2, 4) - 0.045) < 0.01);
  assert.ok(Math.abs(share(4, Infinity) - 0.055) < 0.01);
});

test('time = hourRel x monthRel from insights.json, weekday and weekend curves (no 0.7 / 0.3 mix)', () => {
  const f = INSIGHTS.scoreFactors;
  const wed = timeMultiplier(ist(2026, 0, 14, 18)); // January, Wednesday 18:00
  assert.equal(wed.x, Math.round(f.hourRelWeekday[18] * f.monthRel[0] * 100) / 100);
  const sat = timeMultiplier(ist(2026, 6, 18, 1)); // July, Saturday 01:00
  assert.equal(sat.x, Math.round(f.hourRelWeekend[1] * f.monthRel[6] * 100) / 100);
});

test('rain steps: wet road 1.1, light 1.3, moderate 1.7, heavy 2.0 (all crashes)', () => {
  const x = (w) => weatherMultiplier({ ...DRY, ...w }, { now: NOON }).x;
  assert.equal(x({}), 1);
  assert.equal(x({ rainLast3h: 1 }), 1.1);
  assert.equal(x({ precipitationRate: 1 }), 1.3);
  assert.equal(x({ precipitationRate: 2.5 }), 1.7);
  assert.equal(x({ precipitationRate: 7.6 }), 2.0);
  assert.equal(x({ precipitationRate: 40 }), 2.0, 'extreme rain is capped');
});

test('fog 1.2, darkness 1.3 only in twilight hours, and the larger of the two counts, not both', () => {
  const dusk = ist(2026, 0, 14, 18);
  const night = ist(2026, 0, 14, 2);
  assert.equal(weatherMultiplier({ ...DRY, visibility: 500 }, { now: NOON }).x, 1.2);
  assert.equal(weatherMultiplier({ ...DRY, lighting: 'Dark' }, { now: dusk }).x, 1.3);
  assert.equal(weatherMultiplier({ ...DRY, lighting: 'Dark' }, { now: night }).x, 1, 'the hour curve already knows it is night');
  assert.equal(weatherMultiplier({ ...DRY, lighting: 'Day' }, { now: dusk }).x, 1);
  assert.equal(weatherMultiplier({ ...DRY, visibility: 500, lighting: 'Dark' }, { now: dusk }).x, 1.3, 'max(1.2, 1.3), not 1.56');
});

test('rain counts one step lower when traffic is crawling (speed ratio below 0.5)', () => {
  const heavy = { ...DRY, precipitationRate: 10 };
  assert.equal(weatherMultiplier(heavy, { now: NOON, speedRatio: 0.9 }).x, 2.0);
  assert.equal(weatherMultiplier(heavy, { now: NOON, speedRatio: 0.4 }).x, 1.7);
});

test('traffic by speed ratio: free 1.0, 0.5-0.8 1.2, 0.25-0.5 1.6, below 0.25 1.8; no data is not free-flow', () => {
  assert.equal(trafficMultiplier(0).x, 1);
  assert.equal(trafficMultiplier(0.19).x, 1); // ratio 0.81
  assert.equal(trafficMultiplier(0.3).x, 1.2);
  assert.equal(trafficMultiplier(0.6).x, 1.6);
  assert.equal(trafficMultiplier(0.9).x, 1.8);
  const none = trafficMultiplier(null);
  assert.equal(none.x, 1);
  assert.equal(none.known, false);
  assert.equal(trafficMultiplier(0).known, true);
});

test('reports: an accident report within 150 m is 1.5 (placeholder); none is 1.0', () => {
  assert.equal(reportsMultiplier(true).x, 1.5);
  assert.equal(reportsMultiplier(false).x, 1);
});

test('the fatal/serious column flips congestion: a jam lowers risk there', () => {
  assert.equal(trafficMultiplier(0.9, 'fatal').x, 0.6);
  assert.equal(weatherMultiplier({ ...DRY, visibility: 500 }, { now: NOON, severity: 'fatal' }).x, 1.8);
});

test('dry weather + free-flowing traffic + no reports leaves only the time curve', () => {
  const r = liveMultiplier({ prob: BASE_RATE * 2, weather: DRY, slowdown: 0, accidentNear: false, now: NOON });
  assert.equal(r.parts.weather.x, 1);
  assert.equal(r.parts.traffic.x, 1);
  assert.equal(r.parts.reports.x, 1);
  assert.equal(r.factor, r.parts.time.x);
});

test('live multiple = road multiple x time x weather x traffic x reports; card text pieces', () => {
  const r = liveMultiplier({ prob: BASE_RATE * 2, weather: { ...DRY, precipitationRate: 3 }, slowdown: 0.3, accidentNear: true, now: NOON });
  assert.equal(r.road, 2);
  assert.equal(r.band.key, 'orange');
  const expect = Math.round(r.parts.time.x * 1.7 * 1.2 * 1.5 * 100) / 100;
  assert.equal(r.factor, expect);
  assert.ok(Math.abs(r.live - r.road * r.factor) < 0.02);
  assert.equal(r.arrow, 'up');
  assert.deepEqual(r.why.map((w) => w.key).includes('weather'), true);
});

test('arrow: up above 1.1, down below 0.9, otherwise normal', () => {
  assert.equal(arrowOf(1.11), 'up');
  assert.equal(arrowOf(1.1), 'flat');
  assert.equal(arrowOf(1), 'flat');
  assert.equal(arrowOf(0.9), 'flat');
  assert.equal(arrowOf(0.89), 'down');
});

test('missing weather or traffic never turns into 0: the multiplier is 1.0 and "known" is false', () => {
  const r = liveMultiplier({ prob: BASE_RATE, weather: null, slowdown: null, now: NOON });
  assert.equal(r.parts.weather.known, false);
  assert.equal(r.parts.traffic.known, false);
  assert.ok(r.live > 0);
  assert.equal(liveMultiplier({ prob: null, now: NOON }).live, null);
});

test('CALIBRATION=legacy keeps the old 0-100 score and adds no multiplier; the default adds it', async () => {
  const { execFileSync } = await import('node:child_process');
  const code = `import('./services/mmr/score.js').then(({ scoreMmrPlace }) => {
    const w = { precipitationRate: 0, rainLast3h: 0, visibility: 10000, lighting: 'Day', windGusts: 5, weatherCode: 0 };
    const s = scoreMmrPlace({ cellIndex: 0, pred: { hotspot_prob: 0.02, risk_score: 90 }, weather: w, traffic: null });
    console.log(JSON.stringify({ cal: process.env.CALIBRATION ?? 'default', hasLive: Boolean(s.live), hasScore: typeof s.riskScore === 'number' }));
  })`;
  const run = (env) => JSON.parse(execFileSync(process.execPath, ['-e', code], { cwd: new URL('..', import.meta.url), env: { ...process.env, ...env }, encoding: 'utf8' }).trim().split('\n').pop());
  assert.deepEqual(run({ CALIBRATION: 'legacy' }), { cal: 'legacy', hasLive: false, hasScore: true });
  const d = run({ CALIBRATION: '' });
  assert.equal(d.hasLive, true);
  assert.equal(d.hasScore, true);
});
