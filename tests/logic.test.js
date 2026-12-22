import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';
import { summarize } from '../js/gpx.js';
const D = '2026-12-22';
const wo = (date, min, effort, x = {}) => ({ id: date + min + effort, date, sport: 'tennis', min, effort, start: null, ...x });
const ci = (date, sleepMin, feel = 4) => ({ date, sleepMin, quality: 3, feel, weight: null });
const nights = (n, m = 440) => Array.from({ length: n }, (_, i) => ci(L.addDays(D, -1 - i), m));
const get = (d, k) => L.dayHint(d, D).checks.find((c) => c.key === k).hit;

test('Beispiele aus dem Konzept', () => {
  const data = { checkins: [], workouts: [wo('2026-12-21', 120, 7), wo('2026-12-22', 240, 4)] };
  assert.equal(L.load(data.workouts[0]), 840); assert.equal(L.load(data.workouts[1]), 960);
  assert.equal(L.weekInfo(data, D).sum, 1800);
});
test('Woche: Montag bis Sonntag, auch über Jahreswechsel und Zeitumstellung', () => {
  assert.equal(L.weekStart('2026-12-22'), '2026-12-21'); assert.equal(L.weekStart('2026-12-20'), '2026-12-14');
  assert.equal(L.weekStart('2027-01-02'), '2026-12-28'); assert.equal(L.addDays('2026-03-28', 2), '2026-03-30');
  assert.equal(L.addDays('2026-10-24', 2), '2026-10-26'); assert.equal(L.isDate('2026-02-30'), false);
});
test('Wochenschnitt erst nach vier Wochen, Wochen ohne Training zählen mit', () => {
  assert.equal(L.weekInfo({ checkins: [], workouts: [wo('2026-12-01', 60, 5)] }, D).avg, null);
  assert.equal(L.weekInfo({ checkins: [], workouts: [wo('2026-11-24', 60, 5), wo('2026-12-15', 60, 5)] }, D).avg, 150);
});
test('Schlaf: 59 Minuten weniger zählt nicht, 60 schon', () => {
  assert.equal(get({ workouts: [], checkins: [...nights(7), ci(D, 381)] }, 'sleep'), false);
  assert.equal(get({ workouts: [], checkins: [...nights(7), ci(D, 380)] }, 'sleep'), true);
});
test('Schlaf: bei 6 früheren Nächten gilt die 6-Stunden-Grenze', () => {
  assert.equal(get({ workouts: [], checkins: [...nights(6, 600), ci(D, 360)] }, 'sleep'), false);
  assert.equal(get({ workouts: [], checkins: [...nights(6, 600), ci(D, 359)] }, 'sleep'), true);
  assert.equal(get({ workouts: [], checkins: [...nights(7, 600), ci(D, 360)] }, 'sleep'), true);
});
test('Gestern hart: genau 1,5-fach zählt nicht, erst ab 5 früheren Trainingstagen', () => {
  const base = (n) => Array.from({ length: n }, (_, i) => wo(L.addDays(D, -3 - i), 100, 4));
  const y = L.addDays(D, -1), c = [ci(D, 440)];
  assert.equal(get({ checkins: c, workouts: [...base(5), wo(y, 100, 6)] }, 'load'), false);
  assert.equal(get({ checkins: c, workouts: [...base(5), wo(y, 101, 6)] }, 'load'), true);
  assert.equal(get({ checkins: c, workouts: [...base(4), wo(y, 300, 10)] }, 'load'), null);
});
test('Stufen', () => {
  assert.equal(L.dayHint({ checkins: [], workouts: [] }, D).level, null);
  assert.equal(L.dayHint({ checkins: [ci(D, 440, 3)], workouts: [] }, D).level, 0);
  assert.equal(L.dayHint({ checkins: [ci(D, 440, 2)], workouts: [] }, D).level, 1);
  assert.equal(L.dayHint({ checkins: [ci(D, 300, 1)], workouts: [] }, D).level, 2);
});
test('Doppelte Trainings', () => {
  const file = { id: 'n', date: D, sport: 'rad', min: 100, start: '2026-12-22T09:00:00Z' };
  assert.ok(L.findDuplicate([wo(D, 100, 5, { start: '2026-12-22T09:04:00Z' })], file));
  assert.equal(L.findDuplicate([wo(D, 100, 5, { start: '2026-12-22T14:00:00Z', sport: 'rad' })], file), null);
  assert.ok(L.findDuplicate([wo(D, 110, 5, { sport: 'rad' })], file));
  assert.equal(L.findDuplicate([wo(D, 110, 5)], file), null);
});
test('Sicherung nach mehr als 7 Tagen fällig', () => {
  const now = Date.parse('2026-12-22T10:00:00Z'), d = { checkins: [ci(D, 400)], workouts: [], created: '2026-12-14T09:00:00Z', lastBackup: null };
  assert.equal(L.backupDue(d, now), true); assert.equal(L.backupDue({ ...d, lastBackup: '2026-12-20T09:00:00Z' }, now), false);
  assert.equal(L.backupDue({ ...d, checkins: [] }, now), false);
});
test('GPX: Pause zählt nicht, Strecke, Höhe und Puls stimmen, keine Koordinaten im Ergebnis', () => {
  const t0 = Date.parse('2026-12-20T09:00:00Z'), pts = []; let lat = 50;
  const add = (s, ele) => pts.push({ lat, lon: 8, t: t0 + s * 1000, ele, hr: 140 });
  for (let s = 0; s <= 600; s += 5) { add(s, 100 + s / 10); lat += 25 / 111195; }          // 10 min mit 5 m/s
  for (let s = 605; s <= 1200; s += 5) { lat = pts[120].lat; add(s, 160); }                  // 10 min Pause
  for (let s = 1205; s <= 1800; s += 5) { lat += 25 / 111195; add(s, 160); }                 // 10 min mit 5 m/s
  const r = summarize([pts], 'gravel_cycling');
  assert.equal(r.min, 20); assert.ok(Math.abs(r.distanceKm - 6) <= 0.1, String(r.distanceKm));
  assert.ok(Math.abs(r.elevM - 60) <= 3); assert.equal(r.avgHr, 140); assert.equal(r.sport, 'rad');
  assert.ok(!/lat|lon/.test(JSON.stringify(r)));
});
test('GPX ohne Zeiten wird abgelehnt', () => assert.throws(() => summarize([[]]), /keine Zeiten/));
