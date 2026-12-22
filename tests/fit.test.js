import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFit, isFit } from '../js/fit.js';
import { makeFit } from './fit-datei.mjs';
import { cleanWorkout } from '../js/store.js';
const t = Date.parse('2026-12-05T09:15:30Z'), ride = { start: t, sport: 2, elapsed: 6610, timer: 4344, km: 24.36, up: 310, ms: 15, hr: 141, maxHr: 171, cad: 80, temp: -3, kcal: 640 };

test('FIT: Endwerte des Geräts werden unverändert übernommen, egal in welcher Byte-Reihenfolge', () => {
  for (const o of [{}, { big: true }, { extra: true }]) {
    const f = makeFit([ride], o); assert.ok(isFit(f)); const [r, ...rest] = parseFit(f); assert.equal(rest.length, 0);
    assert.deepEqual([r.start, r.sport, r.distanceKm, r.movingS, r.elapsedS, r.min, r.elevM, r.maxKmh, r.avgHr, r.maxHr, r.cadence, r.watts, r.tempC, r.kcal], ['2026-12-05T09:15:30.000Z', 'rad', 24.36, 4344, 6610, 72, 310, 54, 141, 171, 80, null, -3, 640]);
    assert.equal(cleanWorkout({ ...r, id: 'a', effort: 5 }).source, 'fit');
  }
});
test('FIT: Tennis ohne Strecke, mehrere Sportarten, Wechselzone, doppelte Einträge', () => {
  const l = parseFit(makeFit([{ start: t, sport: 8, elapsed: 7200, timer: 7000, hr: 140 }, { start: t + 8e6, sport: 3, timer: 200 }, { ...ride, start: t + 9e6 }, { ...ride, start: t + 9e6 }]));
  assert.deepEqual(l.map((x) => x.sport), ['tennis', 'rad']); assert.deepEqual([l[0].distanceKm, l[0].movingS, l[0].min, l[0].kcal], [null, null, 117, null]);
  assert.equal(parseFit(makeFit([{ start: t, sport: 10, sub: 20, timer: 3600 }]))[0].sport, 'kraft');
});
test('FIT: Unbrauchbares wird erklärt statt geraten', () => {
  const f = makeFit([ride]);
  for (const x of [makeFit([]), f.slice(0, 60), makeFit([{ ...ride, start: 631065600000 + 5000 }]), makeFit([{ ...ride, timer: 5, elapsed: 5 }])]) assert.throws(() => parseFit(x), /kein lesbares Training/);
  for (let i = 12; i < f.length; i++) { const g = f.slice(); g[i] ^= 0xff; try { parseFit(g); } catch (e) { assert.match(e.message, /FIT-Datei/); } }
  assert.equal(isFit(new TextEncoder().encode('<gpx version="1.1">')), false);
});
