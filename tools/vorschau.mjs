// Baut eine Vorschau mit Beispieldaten: node tools/vorschau.mjs Zielordner
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const root = new URL('..', import.meta.url).pathname, out = process.argv[2];
mkdirSync(out + '/js', { recursive: true });
for (const f of ['style.css', 'js/app.js', 'js/logic.js', 'js/store.js', 'js/gpx.js', 'js/strava.js', 'js/fit.js', 'js/auswertung.js', 'js/charts.js']) cpSync(root + f, `${out}/${f}`);
let html = readFileSync(root + 'index.html', 'utf8')
  .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n/, '').replace(/<link rel="(manifest|icon|apple-touch-icon)"[^>]*>\n/g, '').replace(', viewport-fit=cover', '')
  .replace('<title>Tagesform</title>', '<title>Tagesform Vorschau</title>\n<meta name="claude:search" content="Vorschau eines Trainingstagebuchs fürs Handy mit erfundenen Beispieldaten. Man trägt Schlaf, Gefühl und Training ein und bekommt einen begründeten Tageshinweis, dazu Diagramme für Schlaf, Belastung und Gewicht. Dunkle, warme Oberfläche mit Sonnenbild. Fitness-Tagebuch, Trainingslog.">')
  .replace('<body>', '<body>\n<p class="demo">Vorschau mit erfundenen Beispieldaten. Deine Eingaben sind nach dem Schließen weg.</p>')
  .replace('<script type="module"', '<script src="js/beispiel.js"></script>\n<script type="module"');
writeFileSync(out + '/index.html', html);
writeFileSync(out + '/style.css', readFileSync(root + 'style.css', 'utf8') + '.demo{margin:0;padding:10px 16px;background:#fbf1e8;color:#241611;font-size:15px;text-align:center}\n');
writeFileSync(out + '/js/beispiel.js', `// Erfundene Beispieldaten, nur im Arbeitsspeicher
{
class Mem { getItem(k) { return Object.hasOwn(this, k) ? this[k] : null; } setItem(k, v) { this[k] = String(v); } removeItem(k) { delete this[k]; } }
globalThis.__speicher = new Mem(); globalThis.__vorschau = true;
const day = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };
const sleep = [370, 445, 460, 425, 440, 475, 430, 415, 450, 465, 435, null, 440, 455, 420, 450, 470, 435], feel = [3, 4, 4, 3, 4, 5, 4, 2, 4, 4, 3, 0, 4, 5, 3, 4, 4, 3];
const kg = { 0: 81.6, 3: 81.9, 7: 82.1, 10: 82.4, 14: 82.3, 17: 82.8 };
const checkins = sleep.map((m, i) => m && { date: day(i), sleepMin: m, quality: Math.max(1, feel[i] - (i % 2)), feel: feel[i], weight: kg[i] ?? null }).filter(Boolean);
const list = [[1, 'tennis', 120, 7, 4, 'Zweiter Satz lief besser'], [3, 'kraft', 50, 6, 3, ''], [5, 'rad', 205, 4, 4, 'Schotterrunde'], [8, 'tennis', 110, 7, 3, ''], [10, 'kraft', 45, 6, 3, ''], [13, 'rad', 180, 5, 3, ''], [15, 'tennis', 120, 6, 4, ''], [19, 'rad', 150, 4, 4, ''], [22, 'tennis', 90, 7, 3, ''], [26, 'kraft', 45, 5, 3, ''], [29, 'tennis', 120, 6, 3, ''], [34, 'rad', 165, 5, 3, ''], [37, 'tennis', 90, 6, 3, ''], [43, 'rad', 120, 5, 2, ''], [50, 'tennis', 90, 6, 3, '']];
const workouts = list.map(([n, sport, min, effort, power, note], i) => ({ id: 'b' + i, date: day(n), sport, min, effort, power, note, start: null, distanceKm: sport === 'rad' ? Math.round(min * (26 + (i * 7) % 5)) / 100 : null, elevM: sport === 'rad' ? 150 + min * (2 + i % 3) : null, ...(sport === 'rad' ? { start: day(n) + 'T09:00:00Z', movingS: min * 60 + 18, elapsedS: min * 75, maxKmh: 41.3 + i, avgHr: 131 + i, maxHr: 166 + i, cadence: 74 + i % 6, tempC: 7 + i % 5 } : {}) }));
__speicher.setItem('tagesform.daten', JSON.stringify({ app: 'tagesform', version: 1, created: new Date().toISOString(), lastBackup: new Date().toISOString(), checkins, workouts }));
}
`);
