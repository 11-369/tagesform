// Speicher auf dem Gerät und Sicherungsdatei. Jeder Datensatz wird beim Lesen geprüft.
import { isDate, SPORTS } from './logic.js';

const KEY = 'tagesform.daten';
const backend = () => globalThis.__speicher || globalThis.localStorage;
export const emptyData = () => ({ app: 'tagesform', version: 1, created: null, lastBackup: null, goals: cleanGoals(), checkins: [], workouts: [] });

const bad = (m) => { throw new Error(m); };
const isInt = (x, a, b) => Number.isInteger(x) && x >= a && x <= b;
const isNum = (x, a, b) => typeof x === 'number' && isFinite(x) && x >= a && x <= b;
const opt = (x, ok) => (x === null || x === undefined ? null : ok(x) ? x : bad('Ein Wert ist ungültig.'));
const isTime = (x) => typeof x === 'string' && !isNaN(Date.parse(x));

export function cleanCheckin(c) {
  if (!c || !isDate(c.date) || !isInt(c.sleepMin, 0, 1440) || !isInt(c.quality, 1, 5) || !isInt(c.feel, 1, 5)) bad('Ein Morgen-Check ist unvollständig oder ungültig.');
  return { date: c.date, sleepMin: c.sleepMin, quality: c.quality, feel: c.feel, weight: opt(c.weight, (x) => isNum(x, 20, 400)), digest: opt(c.digest, (x) => isInt(x, 1, 5)) };
}
/** Ziele sind freiwillig: Trainings pro Woche (eine Sportart oder alle) und Zielgewicht. */
const cleanGoals = (g) => ({ sport: opt(g?.sport, (x) => x === 'alle' || Object.hasOwn(SPORTS, x)), perWeek: opt(g?.perWeek, (x) => isInt(x, 1, 14)), weightKg: opt(g?.weightKg, (x) => isNum(x, 20, 400)) });
export function cleanWorkout(w) {
  if (!w || typeof w.id !== 'string' || !w.id || !isDate(w.date) || !Object.hasOwn(SPORTS, w.sport) || !isInt(w.min, 1, 2880) || (w.effort != null && !isInt(w.effort, 0, 10))) bad('Ein Training ist unvollständig oder ungültig.');
  return { id: w.id.slice(0, 60), date: w.date, sport: w.sport, min: w.min, effort: w.effort ?? null,
    power: opt(w.power, (x) => isInt(x, 1, 5)), note: typeof w.note === 'string' ? w.note.slice(0, 500) : '',
    start: opt(w.start, isTime), distanceKm: opt(w.distanceKm, (x) => isNum(x, 0, 5000)),
    elevM: opt(w.elevM, (x) => isNum(x, 0, 50000)), avgHr: opt(w.avgHr, (x) => isNum(x, 25, 250)),
    // seit Version 1.1, in älteren Einträgen einfach nicht vorhanden
    maxHr: opt(w.maxHr, (x) => isNum(x, 25, 250)), movingS: opt(w.movingS, (x) => isInt(x, 1, 172800)), elapsedS: opt(w.elapsedS, (x) => isInt(x, 1, 2592000)),
    maxKmh: opt(w.maxKmh, (x) => isNum(x, 0, 200)), peakKmh: opt(w.peakKmh, (x) => isNum(x, 0, 200)), stravaKmh: opt(w.stravaKmh, (x) => isNum(x, 0, 200)), stravaId: opt(w.stravaId, (x) => typeof x === 'string' && /^\d{1,20}$/.test(x)), source: w.source === 'fit' ? 'fit' : null, kcal: opt(w.kcal, (x) => isInt(x, 0, 30000)),
    cadence: opt(w.cadence, (x) => isNum(x, 0, 250)), tempC: opt(w.tempC, (x) => isNum(x, -50, 60)), watts: opt(w.watts, (x) => isNum(x, 0, 3000)) };
}
export function cleanData(d) {
  if (!d || d.app !== 'tagesform' || !Array.isArray(d.checkins) || !Array.isArray(d.workouts)) bad('Das ist keine Sicherung aus Tagesform.');
  if (d.version !== 1) { const e = new Error('Diese Daten stammen aus einer neueren Version. Bitte lade die Seite neu.'); e.newer = true; throw e; }
  const byDate = new Map(d.checkins.map((c) => [c?.date, cleanCheckin(c)]));
  const byId = new Map(d.workouts.map((w) => [w?.id, cleanWorkout(w)]));
  return { app: 'tagesform', version: 1, created: opt(d.created, isTime), lastBackup: opt(d.lastBackup, isTime), goals: cleanGoals(d.goals),
    checkins: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
    workouts: [...byId.values()].sort((a, b) => a.date.localeCompare(b.date) || (a.start || '').localeCompare(b.start || '')) };
}

/** Lädt die Daten. Beschädigte Daten werden unter eigenem Namen aufgehoben, nie überschrieben. */
export function loadData() {
  const raw = backend().getItem(KEY);
  if (raw === null) return { data: emptyData(), rescued: false };
  try { return { data: cleanData(JSON.parse(raw)), rescued: false }; }
  catch (e) {
    if (e.newer) throw e;
    backend().setItem(`${KEY}.defekt.${Date.now()}`, raw);
    backend().removeItem(KEY);
    return { data: emptyData(), rescued: true };
  }
}
export function saveData(d) {
  const clean = cleanData({ ...d, created: d.created || new Date().toISOString() });
  try { backend().setItem(KEY, JSON.stringify(clean)); }
  catch { throw new Error('Speichern hat nicht geklappt. Der Speicher ist voll oder gesperrt. Dein Eintrag ist noch nicht gesichert.'); }
  return clean;
}
/** Immer erst neu laden, dann ändern: So geht nichts verloren, wenn die Seite zweimal offen ist. */
export function updateData(change) {
  const { data } = loadData();
  change(data);
  return saveData(data);
}
export const putCheckin = (c, oldDate) => updateData((d) => {
  d.checkins = d.checkins.filter((x) => x.date !== c.date && x.date !== oldDate).concat(cleanCheckin(c)); });
export const putWorkout = (w) => updateData((d) => { d.workouts = d.workouts.filter((x) => x.id !== w.id).concat(cleanWorkout(w)); });
export const putWorkouts = (list) => updateData((d) => { const ids = new Set(list.map((w) => w.id)); d.workouts = d.workouts.filter((x) => !ids.has(x.id)).concat(list.map(cleanWorkout)); });
export const removeCheckin = (date) => updateData((d) => { d.checkins = d.checkins.filter((x) => x.date !== date); });
export const removeWorkout = (id) => updateData((d) => { d.workouts = d.workouts.filter((x) => x.id !== id); });
export const putGoals = (g) => updateData((d) => { d.goals = cleanGoals(g); });
export const markBackup = () => updateData((d) => { d.lastBackup = new Date().toISOString(); });
export const wipeData = () => { const b = backend(); for (const k of Object.keys(b)) if (k.startsWith(KEY)) b.removeItem(k); };

export function readBackup(text) {
  let o;
  try { o = JSON.parse(text); } catch { bad('Diese Datei ist keine lesbare Sicherung.'); }
  return cleanData(o);
}
export const newId = () => Date.now().toString(36) + '-' + Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('');
