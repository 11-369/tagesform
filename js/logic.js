// Rechenregeln. Keine Oberfläche, kein Speicher. Datum immer als "JJJJ-MM-TT".
export const APP_VERSION = '1.8.1';
export const SPORTS = { tennis: 'Tennis', rad: 'Rad', kraft: 'Krafttraining', sonstiges: 'Sonstiges' };
export const RULES = { sleepWindow: 14, sleepMinEntries: 7, sleepDrop: 60, sleepFloor: 360, feelLow: 2, loadWindow: 28, loadMinDays: 5, loadFactor: 1.5 };

const pad = (n) => String(n).padStart(2, '0');
export const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(s)) return false;
  const d = new Date(s + 'T12:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}
export function addDays(s, n) {
  const d = new Date(s + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function weekStart(s) {
  const day = (new Date(s + 'T12:00:00Z').getUTCDay() + 6) % 7; // Montag = 0
  return addDays(s, -day);
}
export const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
export const fmtDur = (min) => { const m = Math.round(min); return `${Math.floor(m / 60)}:${pad(m % 60)} h`; };
export const fmtNum = (n, digits = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: digits });

/** 7445 Sekunden -> "2:04:05 h" */
export const fmtHms = (s) => `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(Math.round(s) % 60)} h`;
export const rideSeconds = (w) => w.movingS ?? w.min * 60;
export const avgKmh = (w) => (w.distanceKm ? w.distanceKm / (rideSeconds(w) / 3600) : null);
/** MET-Werte aus dem 2024 Adult Compendium of Physical Activities (pacompendium.com). Rad: [unter mph, MET]. */
const RIDE_MET = [[10, 4], [12, 6.8], [14, 8], [16, 10], [20, 12], [Infinity, 16.8]];
const HARD = 7; // eigene Zuordnung: ab Anstrengung 7 gilt der Wert für intensives Training
const SPORT_MET = { tennis: [6.8, 8], kraft: [3.5, 6] };
/** Kalorien: eigener Wert geht vor, sonst Schätzung MET × kg × Stunden. missing sagt, was für die Schätzung fehlt. */
export function calories(w, checkins) {
  if (w.kcal != null) return { value: w.kcal, own: true };
  let met;
  if (w.sport === 'rad') {
    const v = avgKmh(w);
    if (!v) return { missing: 'km' };
    met = RIDE_MET.find(([mph]) => v / 1.609344 < mph)[1];
  } else if (SPORT_MET[w.sport] && w.effort == null) return { missing: 'effort' };
  else if (SPORT_MET[w.sport]) met = SPORT_MET[w.sport][w.effort >= HARD ? 1 : 0];
  else return { missing: 'sport' };
  const kgs = checkins.filter((c) => c.weight != null).sort((a, b) => a.date.localeCompare(b.date));
  const c = kgs.filter((x) => x.date <= w.date).at(-1) || kgs[0]; // letztes Gewicht vor dem Training, sonst das erste danach
  if (!c) return { missing: 'kg' };
  const hours = (w.sport === 'rad' ? rideSeconds(w) : w.min * 60) / 3600;
  return { value: Math.round((met * c.weight * hours) / 10) * 10, own: false, met, kg: c.weight, kgDate: c.date, hours };
}
export const BEST_MIN_KM = 10;

const addMonths = (s, n) => { const i = Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7)) - 1 + n; return `${Math.floor(i / 12)}-${pad((i % 12) + 1)}-01`; };
/** Radsummen für die letzten n Wochen oder Monate, der laufende Zeitraum steht am Ende. */
export function ridePeriods(data, day, kind, n) {
  const step = (s, k) => (kind === 'monat' ? addMonths(s, k) : addDays(s, 7 * k)), cur = kind === 'monat' ? day.slice(0, 7) + '-01' : weekStart(day);
  return Array.from({ length: n }, (_, i) => {
    const start = step(cur, i - n + 1), end = step(start, 1), rides = data.workouts.filter((w) => w.sport === 'rad' && w.date >= start && w.date < end);
    const sum = (f) => rides.reduce((a, w) => a + (f(w) ?? 0), 0);
    return { start, count: rides.length, km: sum((w) => w.distanceKm), hm: sum((w) => w.elevM), sec: sum(rideSeconds),
      noKm: rides.filter((w) => w.distanceKm === null).length, noHm: rides.filter((w) => w.elevM === null).length };
  });
}
/** Bestwerte aller Radfahrten. Der Schnitt zählt erst ab 10 km, damit kurze Strecken ihn nicht verzerren. */
export function rideBests(data) {
  const rides = data.workouts.filter((w) => w.sport === 'rad');
  const top = (f) => rides.reduce((b, w) => { const v = f(w); return v && (!b || v > b.value) ? { value: v, w } : b; }, null);
  return { km: top((w) => w.distanceKm), hm: top((w) => w.elevM), kmh: top((w) => (w.distanceKm >= BEST_MIN_KM ? avgKmh(w) : null)) };
}

/** null, solange die Anstrengung fehlt (zum Beispiel nach einem Strava-Import). */
export const load = (w) => (w.effort == null ? null : w.min * w.effort);
const sumLoad = (ws) => ws.reduce((s, w) => s + (load(w) ?? 0), 0);
const noEffort = (ws) => ws.filter((w) => w.effort == null).length;

export function dailyLoads(workouts) {
  const m = new Map();
  for (const w of workouts) if (w.effort != null) m.set(w.date, (m.get(w.date) || 0) + load(w));
  return m;
}

/** Schlafschnitt der 14 Tage VOR dem angegebenen Tag. */
export function sleepAverage(data, day) {
  const from = addDays(day, -RULES.sleepWindow);
  const v = data.checkins.filter((c) => c.date >= from && c.date < day).map((c) => c.sleepMin);
  return { avg: mean(v), count: v.length };
}

/** Summe der Woche und Schnitt der vier Wochen davor (null, wenn noch keine vier Wochen erfasst sind). */
export function weekInfo(data, day) {
  const start = weekStart(day), end = addDays(start, 7);
  const inWeek = data.workouts.filter((w) => w.date >= start && w.date < end);
  const from = addDays(start, -28);
  const dates = [...data.workouts, ...data.checkins].map((e) => e.date).sort();
  const enough = dates.length > 0 && dates[0] < addDays(from, 7);
  const before = data.workouts.filter((w) => w.date >= from && w.date < start);
  return { start, count: inWeek.length, sum: sumLoad(inWeek), noEffort: noEffort(inWeek), noEffortBefore: noEffort(before), workouts: inWeek,
    avg: enough && !noEffort(before) ? sumLoad(before) / 4 : null };
}

export function weekSeries(data, day, n = 8) {
  const s = weekStart(day);
  return Array.from({ length: n }, (_, i) => weekInfo(data, addDays(s, -7 * (n - 1 - i))));
}

/** Tageshinweis. level: null = kein Morgen-Check, 0 = frei, 1 = locker, 2 = erholen. */
export function dayHint(data, day) {
  const c = data.checkins.find((x) => x.date === day);
  if (!c) return { level: null, checks: [] };
  const checks = [];

  const { avg, count } = sleepAverage(data, day);
  if (count >= RULES.sleepMinEntries) {
    const diff = Math.round(avg) - c.sleepMin;
    checks.push({ key: 'sleep', hit: diff >= RULES.sleepDrop,
      reason: `Du hast ${fmtDur(Math.abs(diff))} weniger geschlafen als sonst.`,
      detail: `Schlaf ${fmtDur(c.sleepMin)}, dein Schnitt ${fmtDur(avg)} aus ${count} Nächten. Zählt ab 1:00 h weniger.` });
  } else {
    checks.push({ key: 'sleep', hit: c.sleepMin < RULES.sleepFloor, reason: 'Du hast unter 6 Stunden geschlafen.',
      detail: `Schlaf ${fmtDur(c.sleepMin)}. Bis 7 frühere Nächte erfasst sind (jetzt ${count}), zählt alles unter 6:00 h.` });
  }

  checks.push({ key: 'feel', hit: c.feel <= RULES.feelLow, reason: 'Du fühlst dich heute nicht gut.',
    detail: `Gefühl ${c.feel} von 5. Zählt bei 1 oder 2.` });

  const y = addDays(day, -1), from = addDays(y, -RULES.loadWindow);
  const loads = dailyLoads(data.workouts);
  const base = [...loads].filter(([d, v]) => d >= from && d < y && v > 0).map(([, v]) => v);
  const yl = loads.get(y) || 0;
  if (data.workouts.some((w) => w.date === y && w.effort == null)) {
    checks.push({ key: 'load', hit: null, reason: '', detail: 'Bei einem Training von gestern fehlt die Anstrengung, deshalb zählt dieser Punkt nicht.' });
  } else if (base.length < RULES.loadMinDays) {
    checks.push({ key: 'load', hit: null, reason: '',
      detail: `Belastung gestern ${fmtNum(yl)}. Ein Vergleich geht erst ab 5 früheren Trainingstagen (jetzt ${base.length}).` });
  } else {
    const usual = mean(base);
    checks.push({ key: 'load', hit: yl > RULES.loadFactor * usual, reason: 'Dein Training gestern war deutlich härter als üblich.',
      detail: `Belastung gestern ${fmtNum(yl)}, dein üblicher Trainingstag ${fmtNum(usual)}. Zählt über ${fmtNum(usual * RULES.loadFactor)} (das 1,5-Fache).` });
  }
  return { level: Math.min(2, checks.filter((x) => x.hit).length), checks };
}

/** Mögliche Doppelung: fast gleiche Startzeit, oder am selben Tag gleiche Sportart mit ähnlicher Dauer. */
export function findDuplicate(workouts, n) {
  return workouts.find((w) => {
    if (w.id === n.id) return false;
    if (w.start && n.start) return Math.abs(new Date(w.start) - new Date(n.start)) <= 5 * 60000;
    return w.date === n.date && w.sport === n.sport && Math.abs(w.min - n.min) <= 0.2 * Math.max(w.min, n.min);
  }) || null;
}

export function backupDue(data, now = Date.now()) {
  if (!data.checkins.length && !data.workouts.length) return false;
  const since = data.lastBackup || data.created;
  return !since || now - new Date(since) > 7 * 864e5;
}
