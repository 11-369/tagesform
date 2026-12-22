import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../js/auswertung.js';
import { addDays } from '../js/logic.js';
import { cleanData, cleanCheckin } from '../js/store.js';
const T = '2026-12-22'; // Dienstag
const c = (date, o = {}) => ({ date, sleepMin: 420, quality: 3, feel: 3, weight: null, digest: null, ...o });
const w = (date, o = {}) => ({ id: date + Math.random(), date, sport: 'rad', min: 60, effort: 5, power: null, distanceKm: 20, elevM: 100, ...o });

test('Laufende Woche wird nur mit denselben Tagen der Vorwoche verglichen', () => {
  const data = { checkins: [c('2026-12-01')], workouts: [w('2026-12-14'), w('2026-12-15'), w('2026-12-16'), w('2026-12-20'), w('2026-12-21')] };
  const r = A.weekReview(data, '2026-12-21', T); assert.deepEqual([r.running, r.days, r.cur.count, r.prev.count, r.prev.km, r.cur.load], [true, 2, 1, 2, 40, 300]);
  const v = A.weekReview(data, '2026-12-14', T); assert.deepEqual([v.running, v.cur.count, v.cur.km, v.prev.count, v.end], [false, 4, 80, 0, '2026-12-20']);
  assert.equal(A.weekReview({ checkins: [], workouts: [w('2026-12-16')] }, '2026-12-21', T).prev, null);
  assert.equal(A.weekReview(data, '2026-12-14', '2026-12-20').running, false); assert.equal(A.firstWeek(data), '2026-11-30');
});
test('Lücken werden gezählt, Schnitte erst ab 3 Einträgen verglichen', () => {
  const r = A.weekReview({ checkins: [c('2026-12-14', { sleepMin: 400 }), c('2026-12-15', { sleepMin: 440 })], workouts: [w('2026-12-14', { distanceKm: null, effort: null })] }, '2026-12-14', T).cur;
  assert.deepEqual([r.sleep.avg, r.sleep.n, r.noKm, r.noEffort, r.digest.avg], [420, 2, 1, 1, null]);
  assert.equal(A.diffAvg({ avg: 5, n: 2 }, { avg: 4, n: 7 }), null); assert.equal(A.diffAvg({ avg: 5, n: 3 }, { avg: 4, n: 3 }), 1); assert.equal(A.diffAvg({ avg: 5, n: 3 }, null), null);
});
test('Gewichtstrend: Schnitt über 7 Kalendertage, Vergleich mit den 7 Tagen davor', () => {
  const kg = [82, 82.4, 82.2, 81.8, 81.2, 81.6, 81.4], d = [-13, -10, -7, -6, -3, -1, 0], t = A.weightTrend({ checkins: d.map((x, i) => c(addDays(T, x), { weight: kg[i] })), workouts: [] }, T);
  assert.deepEqual([t.now.avg.toFixed(2), t.now.n, t.change.toFixed(2)], ['81.50', 4, '-0.70']); assert.equal(t.points[0].avg, 82); assert.equal(t.points[2].avg.toFixed(2), '82.20');
  assert.equal(A.weightTrend({ checkins: [c(T, { weight: 80 })], workouts: [] }, T).change, null); assert.equal(A.weightTrend({ checkins: [], workouts: [] }, T).now.avg, null);
});
test('Zufall: stimmt mit vollständigem Auszählen überein', () => {
  const slow = (a, b) => { const all = [...a, ...b], n = all.length, gap = (m) => { let s = 0, k = 0, t = 0; all.forEach((x, i) => { t += x; if (m >> i & 1) { s += x; k++; } }); return k === a.length ? Math.abs(s / k - (t - s) / (n - k)) : null; };
    const real = gap((1 << a.length) - 1); let hit = 0, every = 0; for (let m = 0; m < 1 << n; m++) { const g = gap(m); if (g !== null) { every++; if (g >= real - 1e-9) hit++; } } return hit / every; };
  for (const [a, b] of [[[5, 5, 4, 5, 4], [2, 3, 2, 1, 3]], [[3, 4, 3, 2, 5], [3, 3, 4, 2, 4, 3]], [[3, 3, 3, 3, 3, 3], [3, 3, 3, 3, 3]], [[1, 2, 5, 4, 4, 3, 2], [5, 5, 4, 3, 5]]]) assert.ok(Math.abs(A.chanceOf(a, b) - slow(a, b)) < 1e-9);
  assert.ok(A.chanceOf(Array(100).fill(4), Array(100).fill(3)) < 1e-9);
});
test('Reiner Zufall wird höchstens in etwa 1 von 20 Vergleichen als auffällig gemeldet', () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = (n) => Array.from({ length: n }, () => 1 + Math.floor(rnd() * 5));
  let hit = 0; for (let i = 0; i < 2000; i++) if (A.chanceOf(pick(5 + (i % 10)), pick(5 + (i % 7))) < A.EVAL.chance) hit++;
  assert.ok(hit / 2000 < 0.065, String(hit / 2000));
});
test('Kraft: Gruppen, Mindestzahl und Sportfilter', () => {
  const checkins = [], workouts = [];
  for (let i = 0; i < 12; i++) { const d = addDays('2026-10-01', i * 2), good = i % 2; checkins.push(c(d, { sleepMin: good ? 480 : 360, digest: i < 3 ? 4 : null })); workouts.push(w(d, { power: good ? 5 : 2, sport: i < 11 ? 'tennis' : 'rad' })); }
  const r = A.powerFactors({ checkins, workouts }), s = r.factors.find((f) => f.key === 'sleep'); assert.deepEqual([r.count, s.a.n, s.b.n, s.a.avg, s.b.avg, s.clear, s.yes], [12, 6, 6, 5, 2, true, 'ab 8:00 h']); assert.equal(r.factors[0].key, 'sleep');
  const g = r.factors.find((f) => f.key === 'digest'); assert.deepEqual([g.ready, g.a.n, g.b.n, g.clear], [false, 3, 0, false]); assert.equal(r.factors.find((f) => f.key === 'rest').b.n, 0);
  assert.equal(A.powerFactors({ checkins, workouts }, 'rad').count, 1); assert.equal(A.powerFactors({ checkins: [], workouts: [] }).count, 0);
});
test('Alte Daten ohne Verdauung und Ziele bleiben lesbar, Unsinn wird abgelehnt', () => {
  const alt = { app: 'tagesform', version: 1, checkins: [{ date: T, sleepMin: 400, quality: 3, feel: 3 }], workouts: [] }, d = cleanData(alt);
  assert.equal(d.checkins[0].digest, null); assert.deepEqual(d.goals, { sport: null, perWeek: null, weightKg: null });
  const g = { sport: 'kraft', perWeek: 2, weightKg: 78.5 }; assert.deepEqual(cleanData({ ...alt, goals: g }).goals, g);
  assert.throws(() => cleanData({ ...alt, goals: { sport: 'x', perWeek: 2 } })); assert.throws(() => cleanCheckin(c(T, { digest: 6 })));
});
