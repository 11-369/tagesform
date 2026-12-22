import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../js/store.js';
class Mem { getItem(k) { return Object.hasOwn(this, k) ? this[k] : null; } setItem(k, v) { this[k] = String(v); } removeItem(k) { delete this[k]; } }
const fresh = () => (globalThis.__speicher = new Mem());
const c = { date: '2026-12-22', sleepMin: 400, quality: 3, feel: 4, weight: 80.5 };
const w = { id: 'a', date: '2026-12-22', sport: 'rad', min: 60, effort: 5, power: null, note: '<img src=x onerror=alert(1)>', start: null, distanceKm: null, elevM: null, avgHr: null };

test('Speichern, ändern, löschen', () => {
  fresh(); S.putCheckin(c); S.putCheckin({ ...c, feel: 2 }); S.putWorkout(w); S.putWorkout({ ...w, min: 90 });
  let d = S.loadData().data;
  assert.equal(d.checkins.length, 1); assert.equal(d.checkins[0].feel, 2); assert.equal(d.workouts.length, 1); assert.equal(d.workouts[0].min, 90);
  S.putCheckin({ ...c, date: '2026-12-21' }, '2026-12-22'); assert.deepEqual(S.loadData().data.checkins.map((x) => x.date), ['2026-12-21']);
  S.removeCheckin('2026-12-21'); S.removeWorkout('a'); d = S.loadData().data; assert.equal(d.checkins.length + d.workouts.length, 0);
});
test('Sicherung hin und zurück ergibt dieselben Daten', () => {
  fresh(); S.putCheckin(c); const before = S.putWorkout(w), text = JSON.stringify(before); S.wipeData();
  assert.equal(S.loadData().data.workouts.length, 0);
  assert.deepEqual(S.saveData(S.readBackup(text)), before);
});
test('Fremde, kaputte und neuere Dateien werden abgelehnt', () => {
  assert.throws(() => S.readBackup('{kaputt'), /lesbare Sicherung/); assert.throws(() => S.readBackup('[]'), /keine Sicherung/);
  const e = S.emptyData();
  assert.throws(() => S.readBackup(JSON.stringify({ ...e, version: 2 })), /neueren Version/);
  assert.throws(() => S.readBackup(JSON.stringify({ ...e, workouts: [{ ...w, effort: 99 }] })), /Training/);
  assert.throws(() => S.readBackup(JSON.stringify({ ...e, workouts: [{ ...w, sport: 'constructor' }] })), /Training/);
});
test('Beschädigter Speicher wird aufgehoben', () => {
  const m = fresh(); m.setItem('tagesform.daten', '{"halb');
  assert.equal(S.loadData().rescued, true);
  S.putCheckin(c); assert.equal(Object.entries(m).find(([k]) => k.includes('defekt'))[1], '{"halb');
});
test('Voller Speicher meldet einen Fehler', () => {
  const m = fresh(); m.setItem = () => { throw new Error('quota'); };
  assert.throws(() => S.putCheckin(c), /Speicher ist voll/);
});
test('Einträge und Sicherungen aus Version 1.0 bleiben lesbar', () => {
  const m = fresh(), old = JSON.stringify({ app: 'tagesform', version: 1, created: '2026-12-22T09:00:00Z', lastBackup: null, checkins: [c], workouts: [{ ...w, distanceKm: 35, elevM: 480 }] });
  m.setItem('tagesform.daten', old); const r = S.loadData(); assert.equal(r.rescued, false);
  assert.equal(r.data.workouts[0].distanceKm, 35); assert.equal(r.data.workouts[0].kcal, null); assert.equal(S.readBackup(old).workouts.length, 1);
});
