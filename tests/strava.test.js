import test from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../js/strava.js';
import * as L from '../js/logic.js';
const DE = 'Aktivitäts-ID,Aktivitätsdatum,Name der Aktivität,Aktivitätsart,Aktivitätsbeschreibung,Verstrichene Zeit,Distanz,Max. Herzfrequenz,Verstrichene Zeit,Bewegungszeit,Distanz,Höchstgeschw.,Höhenzunahme,Max. Herzfrequenz,Durchschnittliche Herzfrequenz,Kalorien';
const rows = ['111,"05.12.2026, 09:15:30","Runde, ""schön""",Radfahrt,"Zeile 1\nZeile 2",6610,"24,36",,6610.0,4344.0,24360.4,15,310.4,,,640.0',
  '222,"13.12.2026, 23:30:00",Match,Tennis,,7200,"0,00",171,7200.0,3000.0,0.0,,,171.0,141.2,900.0', '333,"14.12.2026, 08:00:00",Lauf,Lauf,,1800,"5,00",,1800.0,1750.0,5000.0,4.0,12.0,,,', 'kaputt,,,,,,,,,,,,,,,'];
const csv = '\uFEFF' + [DE, ...rows].join('\n') + '\n';
let n = 0; const id = () => 'n' + ++n;

test('Strava-Export: Fahrt mit ausgedachten Werten (24,36 km, 1:12:24, 310 m, 54 km/h, 1:50:10)', () => {
  const { rides, skipped } = X.parseStrava(csv), r = rides[0]; assert.equal(skipped, 1); assert.equal(rides.length, 3);
  assert.deepEqual([r.distanceKm, L.fmtHms(r.movingS), r.elevM, r.stravaKmh, L.fmtHms(r.elapsedS), r.kcal, r.avgHr, r.sport], [24.36, '1:12:24 h', 310, 54, '1:50:10 h', 640, null, 'rad']);
  assert.equal(L.avgKmh(r).toFixed(1), '20.2'); assert.equal(r.start, '2026-12-05T09:15:30.000Z');
  assert.deepEqual([rides[1].sport, rides[1].min, rides[1].maxHr, rides[1].avgHr, rides[1].distanceKm], ['tennis', 120, 171, 141, null]); assert.equal(rides[2].sport, 'sonstiges');
});
test('Englische Liste und Datumsformen', () => {
  const en = 'Activity ID,Activity Date,Activity Name,Activity Type,Elapsed Time,Distance,Moving Time,Max Speed,Elevation Gain\n9,"Dec 5, 2026, 9:15:30 PM",x,Gravel Ride,6610,24.36,4344,15,310\n';
  const r = X.parseStrava(en).rides[0]; assert.deepEqual([r.start, r.distanceKm, r.sport], ['2026-12-05T21:15:30.000Z', 24.36, 'rad']);
  for (const s of ['05.12.2026, 09:15:30', '05.12.2026 9:15:30', '5. Dez. 2026, 09:15:30', '5 Dez 2026, 09:15:30', 'Dec 5, 2026, 9:15:30 AM', '2026-12-05 09:15:30']) assert.equal(X.parseDate(s)?.toISOString(), '2026-12-05T09:15:30.000Z', s);
  assert.equal(X.parseDate('3. März 2026, 12:00:00').getUTCMonth(), 2); assert.equal(X.parseDate('31.02.2026, 10:00:00'), null); assert.equal(X.parseDate('Dec 5, 2026, 12:05:00 AM').getUTCHours(), 0);
  assert.deepEqual(['24,36', '1.234,5', '1,234.5', '15', '', 'x'].map(X.parseNumber), [24.36, 1234.5, 1234.5, 15, null, null]);
  assert.throws(() => X.parseStrava('a,b\n1,2\n'), /keine Aktivitätenliste/);
});
test('Zuordnung: vorhandene Fahrt wird angepasst, Eigenes bleibt, zweiter Import ändert nichts doppelt', () => {
  const { rides } = X.parseStrava(csv), base = { power: 4, note: 'meins', stravaId: null, kcal: null };
  const gpx = { ...base, id: 'a', sport: 'rad', date: '2026-12-05', start: '2026-12-05T09:15:31.000Z', min: 70, effort: 5, distanceKm: 24.1, elevM: 330, maxKmh: 41.5 };
  const hand = { ...base, id: 'b', sport: 'tennis', date: rides[1].date, start: null, min: 115, effort: 7, distanceKm: null };
  const p = X.planImport([gpx, hand], rides, id); assert.deepEqual([p.update.length, p.add.length], [2, 1]);
  const a = p.update[0]; assert.deepEqual([a.id, a.distanceKm, a.elevM, a.min, a.stravaKmh, a.maxKmh, a.effort, a.note, a.power], ['a', 24.36, 310, 72, 54, 41.5, 5, 'meins', 4]);
  assert.deepEqual([p.update[1].min, p.update[1].effort], [115, 7]); assert.equal(p.add[0].effort, null); assert.equal(p.add[0].note, 'Lauf');
  const again = X.planImport([...p.update, ...p.add], rides, id); assert.deepEqual([again.update.length, again.add.length], [3, 0]);
  const shifted = X.planImport([{ ...gpx, start: '2026-12-05T08:15:30.000Z', min: 70 }], rides.slice(0, 1), id); assert.equal(shifted.add.length, 0);
});
test('Zwei ähnliche Fahrten am selben Tag bleiben getrennt', () => {
  const r = X.parseStrava(csv).rides[0], p = X.planImport([], [r, { ...r, stravaId: '112', start: '2026-12-05T15:00:00.000Z' }], id); assert.equal(p.add.length, 2);
});
test('Ohne Anstrengung: keine Belastung, kein erfundener Vergleich', () => {
  const w = { id: 'x', date: '2026-12-21', sport: 'rad', min: 60, effort: null }, data = { checkins: [{ date: '2026-12-22', sleepMin: 450, feel: 4, quality: 4 }], workouts: [w] };
  assert.equal(L.load(w), null); const k = L.weekInfo(data, '2026-12-22'); assert.deepEqual([k.sum, k.noEffort], [0, 1]);
  assert.match(L.dayHint(data, '2026-12-22').checks[2].detail, /fehlt die Anstrengung/); assert.equal(L.weekInfo({ checkins: [], workouts: [{ ...w, date: '2026-11-24' }] }, '2026-12-22').avg, null);
});
