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
  assert.equal(r.min, 20); assert.equal(r.elapsedS, 1800); assert.ok(Math.abs(r.movingS - 1200) <= 10); assert.ok(Math.abs(r.maxKmh - 18) < 0.3, String(r.maxKmh)); assert.equal(r.maxHr, 140); assert.ok(Math.abs(r.distanceKm - 6) <= 0.1, String(r.distanceKm));
  assert.ok(Math.abs(r.elevM - 60) <= 3); assert.equal(r.avgHr, 140); assert.equal(r.sport, 'rad');
  assert.ok(!/lat|lon/.test(JSON.stringify(r)));
});
test('GPX ohne Zeiten wird abgelehnt', () => assert.throws(() => summarize([[]]), /keine Zeiten/));
test('GPX: GPS-Sprung ergibt kein falsches Höchsttempo', () => {
  const t0 = Date.parse('2026-12-20T09:00:00Z'), pts = Array.from({ length: 300 }, (_, s) => ({ lat: 50 + (s * 5) / 111195 + (s === 100 ? 0.01 : 0), lon: 8, t: t0 + s * 1000, ele: null, hr: null }));
  const r = summarize([pts]); assert.ok(r.maxKmh < 19, String(r.maxKmh)); assert.equal(r.maxHr, null);
});
const ride = (date, km, movingS, hm, x = {}) => ({ id: date + km, date, sport: 'rad', min: Math.round(movingS / 60), effort: 4, distanceKm: km, movingS, elevM: hm, ...x });
test('Schnitt mit ausgedachten Werten: 35,2 km in 2:04:05 = 17,0 km/h', () => {
  assert.equal(L.avgKmh(ride(D, 35.2, 7445, 480)).toFixed(1), '17.0'); assert.equal(L.fmtHms(7445), '2:04:05 h'); assert.equal(L.fmtHms(9070 - 7445), '0:27:05 h');
  assert.equal(L.avgKmh(ride(D, null, 3600, null)), null);
});
test('Radsummen pro Woche und Monat, auch über den Jahreswechsel, fehlende Werte gezählt', () => {
  const data = { checkins: [], workouts: [ride('2026-12-31', 40, 7200, 300), ride('2027-01-01', 20, 3600, null), ride('2026-11-30', 10, 1800, 50), { ...ride('2027-01-02', 99, 60, 1), sport: 'tennis' }] };
  const m = L.ridePeriods(data, '2027-01-02', 'monat', 3); assert.deepEqual(m.map((p) => [p.start, p.km]), [['2026-11-01', 10], ['2026-12-01', 40], ['2027-01-01', 20]]); assert.equal(m[2].noHm, 1);
  const w = L.ridePeriods(data, '2027-01-02', 'woche', 2); assert.deepEqual(w.map((p) => [p.start, p.km, p.hm, p.sec]), [['2026-12-21', 0, 0, 0], ['2026-12-28', 60, 300, 10800]]);
});
test('Bestwerte: Schnitt erst ab 10 km', () => {
  const b = L.rideBests({ workouts: [ride('2026-12-01', 9, 600, 10), ride('2026-12-02', 50, 9000, 700), ride('2026-12-03', 20, 2880, 100)] });
  assert.equal(b.km.value, 50); assert.equal(b.hm.value, 700); assert.equal(b.kmh.w.distanceKm, 20); assert.equal(L.rideBests({ workouts: [] }).km, null);
});
test('Kalorien: Schätzung, eigener Wert, fehlende Angaben, Geschwindigkeitsstufen', () => {
  const kg = [{ date: '2026-12-01', weight: 80 }, { date: '2026-12-20', weight: 82 }, { date: D, weight: null }];
  const r = L.calories(ride(D, 35.2, 7445, 480), kg); assert.equal(r.met, 6.8); assert.equal(r.kg, 82); assert.equal(r.value, 1150); // 6,8 × 82 × 2,068 = 1153,1
  assert.equal(L.calories(ride('2026-12-05', 35.2, 7445, 0), kg).kg, 80); assert.equal(L.calories(ride('2026-11-05', 35.2, 7445, 0), kg).kg, 80);
  assert.deepEqual(L.calories({ ...ride(D, 35, 7445, 0), kcal: 900 }, []), { value: 900, own: true });
  assert.equal(L.calories(ride(D, 35, 7445, 0), []).missing, 'kg'); assert.equal(L.calories({ ...wo(D, 60, 5), effort: null }, kg).missing, 'effort'); assert.equal(L.calories(ride(D, null, 7445, 0), kg).missing, 'km'); assert.equal(L.calories(wo(D, 60, 5, { sport: 'sonstiges' }), kg).missing, 'sport');
  assert.deepEqual([16, 16.2, 19.4, 22.6, 25.8, 32.3].map((v) => L.calories(ride(D, v, 3600, 0), kg).met), [4, 6.8, 8, 10, 12, 16.8]);
  assert.equal(L.calories(wo(D, 120, 7), kg).value, 1310); assert.equal(L.calories(wo(D, 60, 6, { sport: 'kraft' }), kg).met, 3.5);
});
test('GPX: Trittfrequenz ohne Rollen, Leistung mit Nullen, Temperatur', () => {
  const t0 = Date.parse('2026-12-20T09:00:00Z'), pts = Array.from({ length: 201 }, (_, s) => ({ lat: 50 + (s * 5) / 111195, lon: 8, t: t0 + s * 1000, ele: null, hr: null, cad: s % 2 ? 80 : 0, watt: s % 2 ? 200 : 0, temp: 12 }));
  const r = summarize([pts]); assert.deepEqual([r.cadence, r.watts, r.tempC, r.avgHr], [80, 100, 12, null]);
});
test('GPX: GPS-Sprung um 16 m erhöht nur die Spitze, nicht das Höchsttempo', () => {
  const t0 = Date.parse('2026-12-05T09:00:00Z'), pts = Array.from({ length: 300 }, (_, s) => ({ lat: 50 + (s * 5 + (s === 100 ? 16 : 0)) / 111195, lon: 8, t: t0 + s * 1000, ele: null, hr: null }));
  const r = summarize([pts]); assert.equal(r.peakKmh, 75.6); assert.ok(r.maxKmh < 31, String(r.maxKmh));
});
