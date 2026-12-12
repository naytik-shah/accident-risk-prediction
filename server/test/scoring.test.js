// The scoring rules: null vs a real 0, the band edges, and the bounds of each part.
// Run: npm --prefix server test
import test from 'node:test';
import assert from 'node:assert/strict';
import { composite, levelOf, trafficHazard, weatherHazard, WEIGHTS } from '../services/scoring.js';
import { timeHazard } from '../services/mmr/score.js';

const part = (score) => ({ score, factors: [] });

test('composite: a null part is dropped and its weight shared; a real 0 stays and pulls the score down', () => {
  const withNull = composite({ weather: part(60), road: part(60), traffic: null, history: part(60) });
  assert.equal(withNull.score, 60, 'a missing traffic part must not drag the score toward 0');
  assert.equal(withNull.components.traffic, null);

  const withZero = composite({ weather: part(60), road: part(60), traffic: part(0), history: part(60) });
  assert.ok(withZero.score < 60, 'a measured 0 counts');
  assert.equal(withZero.components.traffic.score, 0);
  assert.ok(Math.abs(withZero.components.traffic.weight - WEIGHTS.traffic) < 0.001);
});

test('composite: weights of the parts present add up to 1, and the v1 model has weight 0', () => {
  const r = composite({ weather: part(10), road: part(20), traffic: part(30), history: part(40), model: part(99) });
  const sum = Object.values(r.components).filter(Boolean).reduce((s, c) => s + c.weight, 0);
  assert.ok(Math.abs(sum - 1) < 0.01);
  assert.equal(r.components.model.weight, 0);
  assert.equal(r.score, 21.9, 'the model part does not move the score'); // .375*10+.25*20+.1875*30+.1875*40
});

test('composite: no counting part at all gives no score, never 0', () => {
  assert.equal(composite({ model: part(50), weather: null }).score, null);
});

test('levelOf: band edges (the app rounds the score to a whole number first)', () => {
  const at = (s) => levelOf(s).key;
  assert.equal(at(29.4), 'low');
  assert.equal(at(29.5), 'moderate'); // rounds to 30, which is what the card shows
  assert.equal(at(30), 'moderate');
  assert.equal(at(49.4), 'moderate');
  assert.equal(at(49.9), 'high'); // shown as 50
  assert.equal(at(50), 'high');
  assert.equal(at(69.9), 'severe'); // shown as 70
  assert.equal(at(70), 'severe');
  assert.equal(levelOf(null), null);
});

test('trafficHazard: null with no data, 0 when the road is clear, 100 when closed, a rule in between', () => {
  assert.equal(trafficHazard(null), null);
  assert.equal(trafficHazard({ available: false }), null);
  assert.equal(trafficHazard({ available: true, currentSpeed: 40, freeFlowSpeed: 40 }).score, 0);
  assert.equal(trafficHazard({ available: true, roadClosure: true, currentSpeed: 0, freeFlowSpeed: 40 }).score, 100);
  // 30% slower = 0.3 / 0.6 = half scale
  assert.equal(trafficHazard({ available: true, currentSpeed: 28, freeFlowSpeed: 40 }).score, 50);
  // under 5% slower is ignored as noise
  assert.equal(trafficHazard({ available: true, currentSpeed: 39, freeFlowSpeed: 40 }).score, 0);
});

const CLEAR = { precipitationRate: 0, rainLast3h: 0, visibility: 10000, lighting: 'Day', windGusts: 10, weatherCode: 0 };

test('weatherHazard: clear day is a real 0; each hazard adds its points; the total is capped at 100', () => {
  assert.equal(weatherHazard(CLEAR).score, 0);
  assert.equal(weatherHazard({ ...CLEAR, precipitationRate: 5 }).score, 22.5); // 5 mm/h = half of 45
  assert.equal(weatherHazard({ ...CLEAR, rainLast3h: 1 }).score, 10); // wet road
  assert.equal(weatherHazard({ ...CLEAR, lighting: 'Dark', sunset: '2026-12-13T18:02' }).score, 15);
  assert.equal(weatherHazard({ ...CLEAR, lighting: 'Dark', sunset: '2026-12-13T18:02' }, { lighting: false }).score, 0, 'MMR has its own time part');
  const storm = weatherHazard({ precipitationRate: 20, rainLast3h: 5, visibility: 200, lighting: 'Dark', sunset: '2026-12-13T18:02', windGusts: 90, weatherCode: 99 });
  assert.equal(storm.score, 100);
  assert.equal(Math.round(storm.factors.reduce((s, f) => s + f.points, 0)), 100, 'reasons add up to the capped score');
});

test('timeHazard stays between 13 and 55 for every hour, weekday/weekend and month', () => {
  const seen = [];
  for (let month = 0; month < 12; month++) {
    for (const day of [1, 2, 3, 4, 5, 6, 7]) {
      for (let hour = 0; hour < 24; hour++) {
        // 2026-01-04 is a Sunday; build an IST wall-clock time, then convert to a UTC timestamp
        const ist = Date.UTC(2026, month, day, hour, 0, 0);
        const s = timeHazard(ist - 5.5 * 3600 * 1000).score;
        seen.push(s);
      }
    }
  }
  // Shown to the nearest whole number, the range is 13–55 (the lowest raw value is 12.7).
  assert.ok(Math.round(Math.min(...seen)) >= 13, `lowest was ${Math.min(...seen)}`);
  assert.ok(Math.round(Math.max(...seen)) <= 55, `highest was ${Math.max(...seen)}`);
});
