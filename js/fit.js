// FIT-Dateien lesen (Garmin, COROS, Wahoo und andere). Verwendet werden die Endwerte, die das Gerät selbst gespeichert hat.
import { isoDate } from './logic.js';
import { summarize } from './gpx.js';

const EPOCH = 631065600000; // FIT zählt Sekunden ab dem 31.12.1989, 00:00 Uhr Weltzeit
const SESSION = 18, RECORD = 20;
export const isFit = (b) => b.length > 12 && String.fromCharCode(b[8], b[9], b[10], b[11]) === '.FIT';

/** Eine Zahl lesen. Der höchste Wert eines Zahlentyps bedeutet in FIT „nicht vorhanden“. */
function read(v, pos, size, type, little) {
  switch (type & 0x1f) {
    case 0: case 2: case 13: { const n = v.getUint8(pos); return n === 0xff ? null : n; }
    case 1: { const n = v.getInt8(pos); return n === 0x7f ? null : n; }
    case 3: { if (size < 2) return null; const n = v.getInt16(pos, little); return n === 0x7fff ? null : n; }
    case 4: { if (size < 2) return null; const n = v.getUint16(pos, little); return n === 0xffff ? null : n; }
    case 5: { if (size < 4) return null; const n = v.getInt32(pos, little); return n === 0x7fffffff ? null : n; }
    case 6: { if (size < 4) return null; const n = v.getUint32(pos, little); return n === 0xffffffff ? null : n; }
    default: return null;
  }
}
function decode(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out = { [SESSION]: [], [RECORD]: [] };
  for (let at = 0; at + 12 < bytes.length && isFit(bytes.subarray(at));) { // mehrere Dateien können aneinanderhängen
    const size = v.getUint32(at + 4, true), end = Math.min(at + bytes[at] + size, bytes.length), defs = {};
    let pos = at + bytes[at], clock = null;
    try {
      while (pos < end) {
        const head = v.getUint8(pos++), packed = head & 0x80, slot = packed ? (head >> 5) & 3 : head & 15;
        if (!packed && head & 0x40) { // Beschreibung der folgenden Datensätze
          const little = v.getUint8(pos + 1) === 0, global = v.getUint16(pos + 2, little), n = v.getUint8(pos + 4), fields = [];
          pos += 5;
          for (let i = 0; i < n; i++, pos += 3) fields.push([v.getUint8(pos), v.getUint8(pos + 1), v.getUint8(pos + 2)]);
          let extra = 0;
          if (head & 0x20) for (let i = v.getUint8(pos++); i > 0; i--, pos += 3) extra += v.getUint8(pos + 1);
          defs[slot] = { little, global, fields, extra };
          continue;
        }
        const def = defs[slot], m = {};
        if (!def) break;
        for (const [num, len, type] of def.fields) { if (pos + len > end) throw new RangeError(); if (len) m[num] = read(v, pos, len, type, def.little); pos += len; }
        pos += def.extra;
        if (packed && clock !== null) { clock += ((head & 31) - (clock & 31) + 32) % 32; m[253] = clock; } else if (m[253] != null) clock = m[253];
        out[def.global]?.push(m);
      }
    } catch (e) { if (!(e instanceof RangeError)) throw e; } // abgebrochene Datei: behalten, was lesbar war
    at += bytes[at] + size + 2;
  }
  return out;
}
const sportOf = (s, sub) => (s === 2 || s === 21 ? 'rad' : s === 8 ? 'tennis' : sub === 20 ? 'kraft' : 'sonstiges');

/** Ergebnis: Liste der Trainings in der Datei, meist genau eines. Fehlende Werte bleiben null. */
export function parseFit(bytes) {
  const { [SESSION]: sessions, [RECORD]: records } = decode(bytes), seen = new Set(), list = [];
  const between = (n, a, b) => (n != null && n >= a && n <= b ? n : null), whole = (n) => (n === null ? null : Math.round(n));
  for (const s of sessions) {
    // Zeiten unter 0x10000000 sind Sekunden seit dem Einschalten und kein Datum. Sportart 3 ist die Wechselzone.
    if (s[2] == null || s[2] < 0x10000000 || s[5] === 3 || seen.has(s[2])) continue;
    const sec = between((s[59] ?? s[8] ?? s[7]) / 1000, 60, 172800);
    if (!sec) continue;
    seen.add(s[2]);
    const start = new Date(EPOCH + s[2] * 1000), sport = sportOf(s[5], s[6]), still = sport === 'tennis' || sport === 'kraft', bike = sport === 'rad';
    const km = between((s[9] ?? 0) / 100000, 0.01, 5000), ms = between((s[125] ?? s[15] ?? 0) / 1000, 0.1, 55), elapsed = between((s[7] ?? 0) / 1000, 60, 2592000);
    list.push({ source: 'fit', start: start.toISOString(), date: isoDate(start), sport, min: Math.max(1, Math.round(sec / 60)),
      movingS: still ? null : whole(sec), elapsedS: elapsed && whole(Math.max(elapsed, sec)), distanceKm: km && Math.round(km * 100) / 100, elevM: km && between(s[22], 0, 50000),
      maxKmh: km && ms ? Math.round(ms * 36) / 10 : null, avgHr: between(s[16], 25, 250), maxHr: between(s[17], 25, 250),
      cadence: bike ? between(s[18], 1, 250) : null, watts: bike ? between(s[20], 1, 3000) : null, tempC: between(s[57], -50, 60), kcal: between(s[11], 1, 30000) });
  }
  if (list.length) return list;
  // Ohne Endwerte (zum Beispiel nach einem Abbruch) wird wie bei GPX aus den Punkten gerechnet.
  const deg = 180 / 2 ** 31, pts = records.filter((r) => r[0] != null && r[1] != null && r[253] >= 0x10000000).map((r) => { const ele = r[78] ?? r[2];
    return { lat: r[0] * deg, lon: r[1] * deg, t: EPOCH + r[253] * 1000, ele: ele == null ? null : ele / 5 - 500, hr: r[3] ?? null, cad: r[4] ?? null, watt: r[7] ?? null, temp: r[13] ?? null }; });
  if (pts.length > 1) { const x = summarize([pts], ''); return [{ ...x, watts: x.watts || null }]; }
  throw new Error('In dieser FIT-Datei steht kein lesbares Training. Es kann auch eine Datei mit Einstellungen oder einem Trainingsplan sein.');
}
