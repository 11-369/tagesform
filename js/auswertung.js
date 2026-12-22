// Wochenrückblick, Gewichtstrend und „Was gibt mir Kraft?“. Nur Rechenregeln, keine Oberfläche.
import { addDays, weekStart, mean, load, fmtDur } from './logic.js';

/** Startwerte: Schnitte werden ab 3 Einträgen verglichen, Kraft ab 5 Trainings je Gruppe. */
export const EVAL = { compareMin: 3, trendDays: 7, groupMin: 5, maxWorkouts: 200, chance: 0.05 };

const between = (list, a, b) => list.filter((x) => x.date >= a && x.date < b);
const avgOf = (list, f) => { const v = list.map(f).filter((x) => x != null); return { avg: mean(v), n: v.length }; };
const sum = (list, f) => list.reduce((s, x) => s + (f(x) ?? 0), 0);

function period(data, from, to) {
  const c = between(data.checkins, from, to), w = between(data.workouts, from, to), rides = w.filter((x) => x.sport === 'rad');
  return { workouts: w, count: w.length, min: sum(w, (x) => x.min), load: sum(w, load), noEffort: w.filter((x) => x.effort == null).length,
    rides: rides.length, km: sum(rides, (x) => x.distanceKm), noKm: rides.filter((x) => x.distanceKm == null).length, hm: sum(rides, (x) => x.elevM), noHm: rides.filter((x) => x.elevM == null).length,
    sleep: avgOf(c, (x) => x.sleepMin), quality: avgOf(c, (x) => x.quality), feel: avgOf(c, (x) => x.feel), digest: avgOf(c, (x) => x.digest), weight: avgOf(c, (x) => x.weight) };
}
/** Woche und Vorwoche. Läuft die Woche noch, zählt auch die Vorwoche nur bis zum gleichen Wochentag. */
export function weekReview(data, start, today) {
  const end = addDays(start, 7), running = today < addDays(end, -1) && today >= start, days = running ? (Date.parse(today) - Date.parse(start)) / 864e5 + 1 : 7;
  const before = addDays(start, -7), first = [...data.checkins, ...data.workouts].reduce((m, x) => (!m || x.date < m ? x.date : m), null);
  return { start, end: addDays(start, 6), running, days, cur: period(data, start, end), prev: first && first <= before ? period(data, before, addDays(before, days)) : null };
}
/** Differenz zweier Schnitte, null wenn einer davon auf zu wenigen Einträgen beruht. */
export const diffAvg = (a, b) => (b && a.n >= EVAL.compareMin && b.n >= EVAL.compareMin ? a.avg - b.avg : null);
export const firstWeek = (data) => { const d = [...data.checkins, ...data.workouts].map((x) => x.date).sort()[0]; return d ? weekStart(d) : null; };
export const goalCount = (workouts, goals) => workouts.filter((w) => goals.sport === 'alle' || w.sport === goals.sport).length;

/** Zu jedem Gewicht der Schnitt der 7 Tage bis dahin, dazu der Vergleich mit den 7 Tagen davor. */
export function weightTrend(data, today) {
  const all = data.checkins.filter((c) => c.weight != null && c.date <= today), window = (end) => avgOf(between(all, addDays(end, 1 - EVAL.trendDays), addDays(end, 1)), (c) => c.weight);
  const now = window(today);
  return { points: all.map((c) => ({ date: c.date, kg: c.weight, ...window(c.date) })), now, change: diffAvg(now, window(addDays(today, -EVAL.trendDays))) };
}

/** Wie oft entstünde ein mindestens so großer Unterschied, wenn man alle Werte zufällig auf die zwei Gruppen verteilt? Exakt gezählt. */
export function chanceOf(a, b) {
  const [small, big] = a.length <= b.length ? [a, b] : [b, a], all = [...small, ...big], k = small.length, n = all.length, total = all.reduce((s, x) => s + x, 0);
  const gap = (s) => Math.abs(s / k - (total - s) / (n - k)), real = gap(small.reduce((s, x) => s + x, 0)), top = 5 * k;
  const ways = Array.from({ length: k + 1 }, () => new Float64Array(top + 1)); ways[0][0] = 1;
  for (const x of all) for (let i = k; i > 0; i--) for (let s = top; s >= x; s--) ways[i][s] += ways[i - 1][s - x];
  let hit = 0, every = 0;
  ways[k].forEach((c, s) => { every += c; if (gap(s) >= real - 1e-9) hit += c; });
  return hit / every;
}
/** Vergleicht die eingetragene Kraft zwischen je zwei Gruppen von Trainings. */
export function powerFactors(data, sport = '') {
  const checks = new Map(data.checkins.map((c) => [c.date, c])), active = new Set(data.workouts.map((w) => w.date));
  const list = data.workouts.filter((w) => w.power != null && (!sport || w.sport === sport)).slice(-EVAL.maxWorkouts);
  const nights = list.map((w) => checks.get(w.date)?.sleepMin).filter((x) => x != null).sort((a, b) => a - b);
  const half = nights.length ? Math.round(nights[Math.floor(nights.length / 2)] / 15) * 15 : null; // eigene Mitte statt fester Grenze
  const morning = (f) => (w) => { const c = checks.get(w.date), v = c && f(c); return v == null ? null : v; };
  const factors = [
    { key: 'sleep', name: 'Schlaf', yes: half === null ? 'mehr Schlaf' : `ab ${fmtDur(half)}`, no: half === null ? 'weniger Schlaf' : `unter ${fmtDur(half)}`, test: morning((c) => c.sleepMin >= half) },
    { key: 'quality', name: 'Schlafqualität', yes: '4 oder 5', no: '1 bis 3', test: morning((c) => c.quality >= 4) },
    { key: 'feel', name: 'Gefühl am Morgen', yes: '4 oder 5', no: '1 bis 3', test: morning((c) => c.feel >= 4) },
    { key: 'digest', name: 'Verdauung', yes: '4 oder 5', no: '1 bis 3', test: morning((c) => (c.digest == null ? null : c.digest >= 4)) },
    { key: 'rest', name: 'Tag davor', yes: 'ohne Training', no: 'mit Training', test: (w) => !active.has(addDays(w.date, -1)) },
  ].map(({ test, ...f }) => {
    const a = [], b = [];
    for (const w of list) { const t = test(w); if (t !== null) (t ? a : b).push(w.power); }
    const ready = a.length >= EVAL.groupMin && b.length >= EVAL.groupMin, chance = ready ? chanceOf(a, b) : null;
    return { ...f, a: { n: a.length, avg: mean(a) }, b: { n: b.length, avg: mean(b) }, ready, chance, clear: ready && chance < EVAL.chance };
  });
  return { count: list.length, factors: factors.sort((x, y) => y.clear - x.clear || y.ready - x.ready) };
}
