// v3 live reports and crowd speed: scoring rules (TRD §22–§24). Run: npm --prefix server test
import test from 'node:test';
import assert from 'node:assert/strict';
import { composite, weatherHazard, trafficHazard } from '../services/scoring.js';
import { MMR_WEIGHTS, scoreMmrPlace, timeHazard, modelPart, fastScore, crowdHazard } from '../services/mmr/score.js';
import { reportsPart, reportsScore, trust, freshness, reach, expiryFor, incidentsOf, trafficEvidence, publicIncident, REPORT_TYPES } from '../services/reports.js';
import { speedsFrom, MIN_MOVE_M } from '../services/crowd.js';

const NOW = Date.UTC(2026, 11, 11, 6, 0); // 11:30 IST
const V2_WEIGHTS = { model: 0.4, weather: 0.25, traffic: 0.15, time: 0.2 };
const pred = { hotspot_prob: 0.4, risk_score: 91.2 };
const weather = { rainfall24h: 12, precipitationRate: 2, visibility: 6000, windGusts: 20, condition: 'Rainy', lighting: 'Daylight', weatherCode: 61, weatherLabel: 'Rain' };
const traffic = { available: true, currentSpeed: 18, freeFlowSpeed: 42, roadClosure: false };
const report = (o = {}) => ({ id: 'r1', user: 'u1', type: 'accident', lat: 19.04, lng: 72.86, gpsVerified: false, votes: [],
  createdAt: NOW, expiresAt: NOW + REPORT_TYPES.accident.lifetimeMin * 60000, ...o });

test('no reports nearby: score is exactly the v2 score', () => {
  for (const tr of [traffic, null]) {
    const v3 = scoreMmrPlace({ cellIndex: 0, pred, weather, traffic: tr, now: NOW });
    const v2 = composite({ model: modelPart(0, pred), weather: weatherHazard(weather, { lighting: false }), traffic: trafficHazard(tr), time: timeHazard(NOW) }, V2_WEIGHTS);
    assert.equal(v3.riskScore, v2.score);
    for (const k of Object.keys(V2_WEIGHTS)) assert.deepEqual(v3.components[k], v2.components[k]);
    assert.equal(v3.components.reports, null);
  }
  assert.equal(fastScore(80, 10, 30), fastScore(80, 10, 30, null, null));
  assert.equal(fastScore(80, 10, 30), Math.round(((0.4 * 80 + 0.25 * 10 + 0.2 * 30) / 0.85) * 10) / 10);
});

test('a nearby report adds a labelled, unverified part and raises the score', () => {
  const base = scoreMmrPlace({ cellIndex: 0, pred, weather, traffic, now: NOW });
  const part = reportsPart(19.04, 72.86, NOW, [report()]);
  assert.ok(part && part.score > 0);
  assert.match(part.factors[0].detail, /unverified user report/);
  const withRep = scoreMmrPlace({ cellIndex: 0, pred, weather, traffic, now: NOW, reports: part });
  assert.ok(withRep.riskScore > base.riskScore);
  assert.equal(withRep.components.reports.weight, Math.round((MMR_WEIGHTS.reports / 1.15) * 100) / 100);
});

test('reports fade with distance and are gone beyond 750 m', () => {
  assert.equal(reach(100), 1);
  assert.ok(reach(450) > 0 && reach(450) < 1);
  assert.equal(reach(750), 0);
  assert.equal(reportsPart(19.04 + 0.008, 72.86, NOW, [report()]), null); // ~885 m north
  assert.equal(reportsScore(19.04 + 0.008, 72.86, NOW, [report()]), null);
});

test('reports fade over their lifetime and expire', () => {
  const r = report();
  assert.equal(freshness(r, NOW), 1);
  assert.ok(Math.abs(freshness(r, NOW + r.expiresAt - r.createdAt) - 0) < 0.001); // zero at expiry, not 0.3
  assert.ok(freshness(r, r.expiresAt - 1) < 0.001);
  assert.equal(reportsPart(19.04, 72.86, r.expiresAt + 1, [r]), null);
});

const MIN = 60000;
const vote = (user, value, at) => ({ user, value, at });

test('heavy traffic lasts 15 minutes; other kinds keep their normal lifetime', () => {
  assert.equal(REPORT_TYPES.traffic.lifetimeMin, 15);
  assert.equal(expiryFor('traffic', NOW, []), NOW + 15 * MIN);
  assert.equal(expiryFor('accident', NOW, []), NOW + 45 * MIN);
  assert.deepEqual(Object.fromEntries(Object.entries(REPORT_TYPES).map(([k, v]) => [k, v.lifetimeMin])),
    { accident: 45, landslide: 120, waterlogging: 60, traffic: 15, roadwork: 120, pothole: 1440 });
});

test('a "still there" vote restarts the clock: latest vote + lifetime, with no maximum', () => {
  // Reported at minute 1, confirmed at minute 2 -> ends at minute 17.
  assert.equal(expiryFor('traffic', NOW + 1 * MIN, [vote('a', 'still', NOW + 2 * MIN)]), NOW + 17 * MIN);
  // The LATEST vote counts, however many there are or however long it goes on.
  const votes = [vote('a', 'still', NOW + 2 * MIN), vote('b', 'still', NOW + 40 * MIN), vote('c', 'still', NOW + 300 * MIN)];
  assert.equal(expiryFor('traffic', NOW, votes), NOW + 315 * MIN);
  assert.equal(expiryFor('accident', NOW, [vote('a', 'still', NOW + 60 * MIN)]), NOW + 105 * MIN);
  // "Gone" votes never extend it.
  assert.equal(expiryFor('traffic', NOW, [vote('a', 'gone', NOW + 5 * MIN)]), NOW + 15 * MIN);
});

test('a restarted report is fresh again', () => {
  const r = report({ type: 'traffic', createdAt: NOW, expiresAt: expiryFor('traffic', NOW, [vote('a', 'still', NOW + 10 * MIN)]) });
  assert.equal(freshness(r, NOW + 10 * MIN), 1);
  assert.ok(Math.abs(freshness(r, NOW + 17.5 * MIN) - 0.5) < 0.001);
});

const at = (northM, o = {}) => report({ id: o.id ?? `r${northM}`, lat: 19.04 + northM / 110574, ...o });

test('same kind within 200 m is one incident; farther or another kind is not', () => {
  assert.equal(incidentsOf([at(0), at(150, { user: 'u2' })], NOW).length, 1);
  assert.equal(incidentsOf([at(0), at(250, { user: 'u2' })], NOW).length, 2);
  assert.equal(incidentsOf([at(0), at(50, { user: 'u2', type: 'waterlogging', expiresAt: NOW + 6 * 60 * MIN })], NOW).length, 2);
});

test('people do not add: an incident is worth its strongest report, with trust raised per reporter', () => {
  const one = incidentsOf([at(0, { gpsVerified: true })], NOW)[0];
  const three = incidentsOf([at(0, { gpsVerified: true }), at(20, { user: 'u2' }), at(40, { user: 'u3' })], NOW)[0];
  assert.equal(three.reporters, 3);
  assert.equal(three.members.length, 3);
  assert.ok(three.trust > one.trust || one.trust === 1);
  const pts = (list) => reportsPart(19.04, 72.86, NOW, list).score;
  const a = pts([at(0, { gpsVerified: true })]);
  const b = pts([at(0, { gpsVerified: true }), at(20, { user: 'u2' }), at(40, { user: 'u3' })]);
  assert.ok(b >= a && b <= REPORT_TYPES.accident.points); // never three times the points
  assert.ok(b < a * 2);
  assert.equal(incidentsOf([at(0, { gpsVerified: true }), at(20, { user: 'u2' }), at(40, { user: 'u3' }), at(60, { user: 'u4' }), at(80, { user: 'u5' })], NOW)[0].trust, 1); // capped
  assert.equal(publicIncident(three, null).reporters, 3);
});

test('heavy traffic feeds the traffic part, not the reports part', () => {
  const jam = [at(0, { type: 'traffic', expiresAt: NOW + 15 * MIN })];
  assert.equal(reportsPart(19.04, 72.86, NOW, jam), null);
  assert.equal(reportsScore(19.04, 72.86, NOW, jam), null);
  const ev = trafficEvidence(19.04, 72.86, NOW, jam);
  assert.ok(ev.score > 0);
  assert.match(ev.factors[0].detail, /unverified user report/);
  const noTomTom = scoreMmrPlace({ cellIndex: 0, pred, weather, traffic: { available: false }, now: NOW, trafficReports: ev });
  assert.equal(noTomTom.components.reports, null);
  assert.equal(noTomTom.components.traffic.score, ev.score);
  const withTomTom = scoreMmrPlace({ cellIndex: 0, pred, weather, traffic, now: NOW, trafficReports: ev });
  assert.equal(withTomTom.components.traffic.score, trafficHazard(traffic).score); // real data wins
});

test('GPS-verified and confirmed reports are trusted more; "gone" votes lower trust', () => {
  const plainTrust = trust(report());
  assert.equal(plainTrust, 0.6);
  assert.ok(trust(report({ gpsVerified: true })) > plainTrust);
  assert.ok(trust(report({ votes: [{ user: 'a', value: 'still' }, { user: 'b', value: 'still' }] })) > plainTrust);
  assert.ok(trust(report({ votes: [{ user: 'a', value: 'gone' }] })) < plainTrust);
});

test('several reports never push the part above 100', () => {
  const many = Array.from({ length: 6 }, (_, i) => report({ id: `r${i}`, gpsVerified: true }));
  const part = reportsPart(19.04, 72.86, NOW, many);
  assert.ok(part.score <= 100);
  assert.ok(part.factors.reduce((s, f) => s + f.points, 0) <= 100.5);
});

test('crowd speed: speeds from consecutive points, with the stationary and accuracy filters', () => {
  const t0 = NOW;
  const pts = [{ lat: 19.0, lng: 72.9, t: t0 }, { lat: 19.0 + 250 / 110574, lng: 72.9, t: t0 + 30000 }]; // 250 m in 30 s = 30 km/h
  const ok = speedsFrom(null, pts, { moved: 500 });
  assert.equal(ok.samples.length, 1);
  assert.ok(Math.abs(ok.samples[0].speedKmh - 30) < 0.5);
  assert.deepEqual(speedsFrom(null, pts, { moved: MIN_MOVE_M - 1 }).skipped, ['stationary']);
  assert.deepEqual(speedsFrom(null, [pts[0], { ...pts[1], accuracy: 200 }], { moved: 500 }).skipped, ['inaccurate']);
  assert.deepEqual(speedsFrom(null, [pts[0], { ...pts[1], t: t0 + 1000 }], { moved: 500 }).skipped, ['too soon']);
});

test('crowd hazard reads like TomTom slowdown and stands in only when TomTom has no data', () => {
  const jam = crowdHazard({ speedKmh: 8, expectedKmh: 40, trips: 2, simulated: false });
  assert.ok(jam.score > 90);
  assert.equal(crowdHazard({ speedKmh: 45, expectedKmh: 40, trips: 1 }).score, 0);
  const crowd = { speedKmh: 8, expectedKmh: 40, trips: 1, simulated: true };
  const viaCrowd = scoreMmrPlace({ cellIndex: 0, pred, weather, traffic: { available: false }, now: NOW, crowd });
  assert.ok(viaCrowd.components.traffic.score > 90);
  assert.match(viaCrowd.reasons.find((r) => r.key === 'crowd').detail, /simulated/);
  const viaTomTom = scoreMmrPlace({ cellIndex: 0, pred, weather, traffic, now: NOW, crowd });
  assert.equal(viaTomTom.components.traffic.score, trafficHazard(traffic).score);
});

test('live events can be fetched by number when a link cannot stream them', async () => {
  const { broadcast, eventsSince } = await import('../services/live.js');
  const start = eventsSince(-1);
  assert.equal(start.reset, true);
  broadcast('report:new', { id: 'x' });
  broadcast('report:remove', { id: 'x' });
  const got = eventsSince(start.seq);
  assert.deepEqual(got.events.map((e) => e.event), ['report:new', 'report:remove']);
  assert.equal(got.reset, false);
  assert.equal(eventsSince(got.seq).events.length, 0);
});
