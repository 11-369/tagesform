// Liest activities.csv aus dem Strava-Datenexport. Dort stehen die Endwerte, die Strava selbst anzeigt.
import { isoDate, findDuplicate } from './logic.js';

// deutsche -> englische Spaltennamen, weil Strava die Kopfzeile übersetzt
const DE = { 'Aktivitäts-ID': 'Activity ID', Aktivitätsdatum: 'Activity Date', Aktivitätsart: 'Activity Type', 'Verstrichene Zeit': 'Elapsed Time', Bewegungszeit: 'Moving Time', Distanz: 'Distance', 'Höchstgeschw.': 'Max Speed',
  Höhenzunahme: 'Elevation Gain', 'Max. Herzfrequenz': 'Max Heart Rate', 'Durchschnittliche Herzfrequenz': 'Average Heart Rate', 'Durchschnittliche Trittfrequenz': 'Average Cadence', 'Durchschnittliche Watt': 'Average Watts', 'Durchschnittliche Temperatur': 'Average Temperature', Kalorien: 'Calories' };

export function parseCsv(text) {
  const rows = [[]]; let cell = '', quoted = false; text = text.replace(/^\uFEFF/, '');
  const sep = (text.slice(0, text.indexOf('\n')).match(/;/g) || []).length > 10 ? ';' : ',';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell);
  return rows.filter((r) => r.length > 1);
}
export function parseNumber(s) {
  let t = (s ?? '').trim();
  if (!t) return null;
  const c = t.lastIndexOf(','), p = t.lastIndexOf('.');
  t = c > p ? t.replaceAll('.', '').replace(',', '.') : t.replaceAll(',', '');
  const n = Number(t);
  return isFinite(n) ? n : null;
}
const MONTHS = ['jan', 'feb', 'mär|mar|mrz', 'apr', 'mai|may', 'jun', 'jul', 'aug', 'sep', 'okt|oct', 'nov', 'dez|dec'];
/** Strava schreibt Weltzeit, deutsch "05.12.2026, 09:15:30" oder englisch "Dec 5, 2026, 9:15:30 AM". */
export function parseDate(s) {
  const time = s.match(/(\d{1,2}):(\d\d)(?::(\d\d))?\s*([AP]M)?/i), day = time && s.slice(0, time.index);
  if (!time) return null;
  let d, m, y, x;
  if ((x = day.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/))) [, d, m, y] = x.map(Number);
  else if ((x = day.match(/(\d{4})-(\d\d)-(\d\d)/))) [, y, m, d] = x.map(Number);
  else if ((x = day.match(/(\d{1,2})?\.?\s*([a-zä]{3,})\.?\s*(\d{1,2})?,?\s+(\d{4})/i))) { m = MONTHS.findIndex((r) => new RegExp(`^(${r})`, 'i').test(x[2])) + 1; d = Number(x[1] ?? x[3]); y = Number(x[4]); }
  if (!d || !m || !y) return null;
  const h = (Number(time[1]) % (time[4] ? 12 : 24)) + (/pm/i.test(time[4] || '') ? 12 : 0), r = new Date(Date.UTC(y, m - 1, d, h, Number(time[2]), Number(time[3] || 0)));
  return r.getUTCDate() === d && r.getUTCMonth() === m - 1 ? r : null;
}
const sportOf = (t) => (/rad|ride|bik|cycl|gravel/i.test(t) ? 'rad' : /tennis/i.test(t) && !/tisch|table/i.test(t) ? 'tennis' : /kraft|gewicht|weight/i.test(t) ? 'kraft' : 'sonstiges');

/** Ergebnis: { rides, skipped }. Fehlende Werte bleiben null. */
export function parseStrava(text) {
  const [head, ...rows] = parseCsv(text), cols = {};
  (head || []).forEach((h, i) => { const k = DE[h.trim()] || h.trim(); (cols[k] ??= []).push(i); });
  for (const k of ['Activity ID', 'Activity Date', 'Activity Type', 'Elapsed Time', 'Distance']) if (!cols[k]) throw new Error('Das ist keine Aktivitätenliste von Strava auf Deutsch oder Englisch. Bitte wähl die ZIP-Datei aus dem Strava-Export oder die Datei „activities.csv“ darin.');
  let skipped = 0; const rides = [];
  for (const r of rows) {
    const all = (k) => (cols[k] || []).map((i) => parseNumber(r[i])).filter((v) => v !== null), num = (k, a, b) => { const v = all(k).at(-1); return v !== undefined && v >= a && v <= b ? v : null; };
    const start = parseDate(r[cols['Activity Date'][0]] || ''), id = (r[cols['Activity ID'][0]] || '').trim(), type = (r[cols['Activity Type'][0]] || '').trim(), sport = sportOf(type);
    const elapsed = num('Elapsed Time', 60, 172800), moving = num('Moving Time', 60, 172800), d = all('Distance');
    if (!start || !/^\d{1,20}$/.test(id) || !(moving || elapsed)) { skipped++; continue; }
    const km = d.length > 1 ? d.at(-1) / 1000 : d[0]; // erste Spalte in km, zweite in Metern
    const still = sport === 'tennis' || sport === 'kraft', sec = Math.round(still ? elapsed || moving : moving || elapsed), whole = (v) => (v === null ? null : Math.round(v)), ms = num('Max Speed', 0.1, 55);
    rides.push({ stravaId: id, start: start.toISOString(), date: isoDate(start), sport, type, min: Math.max(1, Math.round(sec / 60)), movingS: still ? null : whole(moving), elapsedS: whole(elapsed),
      distanceKm: km > 0 && km <= 5000 ? Math.round(km * 100) / 100 : null, elevM: km > 0 ? whole(num('Elevation Gain', 0, 50000)) : null, stravaKmh: ms && km > 0 ? Math.round(ms * 36) / 10 : null,
      avgHr: whole(num('Average Heart Rate', 25, 250)), maxHr: whole(num('Max Heart Rate', 25, 250)), cadence: sport === 'rad' ? whole(num('Average Cadence', 1, 250)) : null, watts: sport === 'rad' ? whole(num('Average Watts', 1, 3000)) : null,
      tempC: whole(num('Average Temperature', -50, 60)), kcal: whole(num('Calories', 1, 30000)) });
  }
  return { rides, skipped };
}

/** Ordnet Strava-Einträge den vorhandenen Trainings zu. Eigene Angaben (Anstrengung, Kraft, Notiz) bleiben immer erhalten. */
export function planImport(workouts, rides, newId) {
  const used = new Set(), update = [], add = [], near = (a, b, p) => Math.abs(a - b) <= p * Math.max(a, b);
  for (const { type, ...s } of rides) {
    const free = workouts.filter((w) => !used.has(w.id) && !w.stravaId);
    const old = workouts.find((w) => w.stravaId === s.stravaId) || findDuplicate(free, { ...s, id: null }) ||
      free.find((w) => w.date === s.date && w.sport === s.sport && near(w.min, s.min, 0.1) && (w.distanceKm == null || s.distanceKm == null || near(w.distanceKm, s.distanceKm, 0.03)));
    if (!old) { add.push({ id: newId(), effort: null, power: null, note: s.sport === 'sonstiges' ? type : '', ...s }); continue; }
    used.add(old.id);
    const { sport, min, ...values } = s, next = { ...old, ...Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null)) };
    if (old.sport === 'rad') next.min = min; // bei Tennis und Kraft bleibt deine Dauer
    update.push(next);
  }
  return { update, add };
}

export const unpack = async (blob, how) => new Uint8Array(await new Response(blob.stream().pipeThrough(new DecompressionStream(how))).arrayBuffer());
/** Holt eine Datei aus einem ZIP, ohne das ganze Archiv in den Speicher zu laden. `wanted`: Namensenden, das wichtigste zuerst. */
export async function readFromZip(file, ...wanted) {
  const fail = () => new Error('Die ZIP-Datei ließ sich nicht lesen. Tippe sie in der App „Dateien“ an, dann entsteht ein Ordner. Wähl daraus „activities.csv“.');
  const part = async (a, b) => new DataView(await file.slice(a, b).arrayBuffer());
  const from = Math.max(0, file.size - 66000), tail = await part(from, file.size); let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw fail();
  const found = {}, size = tail.getUint32(e + 12, true), at = tail.getUint32(e + 16, true), dir = await part(at, at + size);
  for (let i = 0; i + 46 <= dir.byteLength && dir.getUint32(i, true) === 0x02014b50;) {
    const n = dir.getUint16(i + 28, true), path = new TextDecoder().decode(new Uint8Array(dir.buffer, i + 46, n));
    const base = path.split('/').pop().toLowerCase(), hit = !path.startsWith('__MACOSX') && wanted.find((x) => base.endsWith(x));
    if (hit) (found[hit] ??= []).push(i);
    i += 46 + n + dir.getUint16(i + 30, true) + dir.getUint16(i + 32, true);
  }
  for (const type of wanted) {
    const i = found[type]?.[0];
    if (i !== undefined) {
      if (found[type].length > 1) throw new Error('In dieser ZIP-Datei sind mehrere Trainings. Bitte wähl sie einzeln aus.');
      const method = dir.getUint16(i + 10, true), packed = dir.getUint32(i + 20, true), pos = dir.getUint32(i + 42, true), h = await part(pos, pos + 30);
      const start = pos + 30 + h.getUint16(26, true) + h.getUint16(28, true), body = file.slice(start, start + packed);
      if (method === 0) return { type, bytes: new Uint8Array(await body.arrayBuffer()) };
      try { return { type, bytes: await unpack(body, 'deflate-raw') }; } catch { throw fail(); }
    }
  }
  throw new Error('In dieser ZIP-Datei ist weder ein Strava-Export noch eine FIT- oder GPX-Datei.');
}
