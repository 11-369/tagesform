// Ablauf im echten Browser: node tests/browser.mjs [Ordner für Bilder]
import { createServer } from 'node:http';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { makeFit } from './fit-datei.mjs';
import assert from 'node:assert/strict';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = new URL('..', import.meta.url), types = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', webmanifest: 'application/manifest+json' };
const hits = [];
const server = createServer(async (q, r) => { const p = q.url.split('?')[0].replace(/^\/app\//, '') || 'index.html'; hits.push(q.method + ' ' + q.url);
  try { const b = await readFile(new URL(p, root)); r.writeHead(200, { 'content-type': types[p.split('.').pop()] || 'text/plain' }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise((ok) => server.listen(0, ok));
const url = `http://localhost:${server.address().port}/app/`, shots = process.argv[2], tmp = await mkdtemp(tmpdir() + '/tf-');
const b = await chromium.launch(), ctx = await b.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
const p = await ctx.newPage(); p.setDefaultTimeout(5000); const errors = [], reqs = [];
p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text())); ctx.on('request', (r) => reqs.push(r.method() + ' ' + r.url()));
const ok = (t) => console.log('ok  ', t), shot = (n) => shots && p.screenshot({ path: `${shots}/${n}.png` });
const tap = (t) => p.getByRole('button', { name: t, exact: true }).click(), pick = (n, v) => p.locator(`#${n}-${v}`).check({ force: true }), has = (t) => p.getByText(t).first().waitFor({ timeout: 3000 });
const nav = (t) => p.locator('nav').getByRole('button', { name: t }).click();
await p.goto(url); await has('Wie war deine Nacht?'); await shot('leer'); ok('Start ohne Daten');

await tap('Morgen-Check'); await tap('Speichern'); await has('Bitte gib die Dauer'); ok('Leeres Formular wird erklärt');
await p.fill('#std', '5'); await p.fill('#mins', '30'); await pick('quality', 2); await pick('feel', 4); await p.fill('#weight', '81,5'); await tap('Speichern');
await has('Heute eher locker'); await has('unter 6 Stunden'); ok('Morgen-Check ergibt Hinweis mit Grund');

await tap('Training'); await pick('sport', 'tennis'); await p.fill('#std', '2'); await pick('effort', 7); await pick('power', 4); await p.fill('#note', '<img src=x onerror="document.title=1">'); await shot('training'); await tap('Speichern');
await has('Belastung 840'); assert.equal(await p.title(), 'Tagesform'); ok('Training 120 × 7 = 840, Notiz bleibt Text');

await nav('Eintragen'); await tap('Datei');
const t0 = Date.now() - 864e5 * 2, day = new Date(t0).toLocaleDateString('sv', { timeZone: 'Europe/Berlin' });
let pts = ''; for (let s = 0; s <= 3600; s += 5) pts += `<trkpt lat="${50 + (s * 5) / 111195}" lon="8"><ele>${100 + s / 20}</ele><time>${new Date(t0 + s * 1000).toISOString()}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:atemp>9</gpxtpx:atemp><gpxtpx:hr>140</gpxtpx:hr><gpxtpx:cad>78</gpxtpx:cad></gpxtpx:TrackPointExtension><power>150</power></extensions></trkpt>`;
const gpx = `<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><name>Privat</name><type>cycling</type><trkseg>${pts}</trkseg></trk></gpx>`;
await p.setInputFiles('#gpx', { name: 'x.gpx', mimeType: 'text/xml', buffer: Buffer.from('<gpx><trk>') }); await has('keine lesbare GPX-Datei');
await p.setInputFiles('#gpx', { name: 'x.gpx', mimeType: 'text/xml', buffer: Buffer.from(gpx) }); await has('18 km'); await has('Puls im Schnitt 140'); await has('Trittfrequenz 78'); await has('150 Watt'); await has('9 °C');
assert.equal(await p.inputValue('#date'), day); assert.equal(await p.inputValue('#std'), '1'); await shot('datei'); await p.fill('#kcal', '1.234'); await p.fill('#vmax', '54'); await pick('effort', 5); await tap('Speichern'); await has('1.234'); await has('18 km/h'); await has('Spitze zwischen zwei Punkten'); await shot('fahrt');
await p.evaluate(() => { const k = 'tagesform.daten', d = JSON.parse(localStorage[k]), r = d.workouts.find((x) => x.sport === 'rad'); delete r.maxKmh; delete r.peakKmh; delete r.elapsedS; delete r.movingS; localStorage[k] = JSON.stringify(d); });
await nav('Eintragen'); await tap('Datei'); await p.setInputFiles('#gpx', { name: 'x.gpx', mimeType: 'text/xml', buffer: Buffer.from(gpx) }); await has('Schon eingetragen?'); await tap('Ergänzen'); await has('Fahrt ergänzt'); await has('1.234');
{ const r = await p.evaluate(() => JSON.parse(localStorage['tagesform.daten']).workouts.find((x) => x.sport === 'rad')); assert.deepEqual([r.kcal, r.effort, r.elapsedS, r.maxKmh, r.peakKmh, r.stravaKmh], [1234, 5, 3600, 18, 18, 54]); }
const raw = await p.evaluate(() => localStorage.getItem('tagesform.daten')); assert.equal(JSON.parse(raw).workouts.length, 2); assert.ok(!/"lat"|Privat|50\.0/.test(raw)); ok('GPX: gelesen, kaputte Datei erklärt, Doppelung erkannt, keine Route gespeichert');

await nav('Verlauf'); await p.locator('.row', { hasText: 'Tennis' }).last().click(); await tap('Bearbeiten'); assert.equal(await p.locator('#effort-7').isChecked(), true); await pick('effort', 8); await p.getByText('Strecke und Kalorien').click(); await p.fill('#km', 'abc'); await tap('Speichern'); await has('Bitte gib eine Zahl ein'); await p.fill('#km', ''); await tap('Speichern'); await p.locator('.board button', { hasText: 'Belastung' }).click(); await has('120 min × Anstrengung 8 = 960'); ok('Eintrag ändern');
await nav('Verlauf'); await p.locator('.row', { hasText: 'Tennis' }).last().scrollIntoViewIfNeeded(); const y0 = await p.evaluate(() => scrollY); assert.ok(y0 > 50);
await p.locator('.row', { hasText: 'Tennis' }).last().click(); assert.equal(await p.locator('form').count(), 0); await tap('Bearbeiten'); await pick('effort', 3); await tap('Zurück'); await has('Änderungen verwerfen?'); await tap('Weiter bearbeiten'); assert.equal(await p.locator('#effort-3').isChecked(), true);
await tap('Zurück'); await tap('Verwerfen'); await has('960'); await tap('Zurück'); await has('Bestwerte auf dem Rad'); assert.ok(Math.abs((await p.evaluate(() => scrollY)) - y0) < 5); ok('Zurück: Eintrag, Dashboard, Verlauf an gleicher Stelle, Rückfrage bei Änderungen');
await p.getByText('Morgen-Checks ansehen').click(); await p.locator('details .row').first().click(); await has('Hinweis an diesem Tag'); await tap('Bearbeiten'); await pick('feel', 5); await tap('Speichern'); await has('5 von 5'); await tap('Zurück'); await p.locator('details[open] .row').first().waitFor(); ok('Morgen-Check mit eigener Ansicht'); await nav('Heute'); await tap('Check ändern'); await tap('Zurück'); await has('Heute eher locker');
await p.reload(); await has('Heute eher locker'); ok('Daten nach Neustart noch da');

{ // Strava-Export als echtes ZIP: passt die Fahrt an, ergänzt neue ohne Anstrengung
  const w = await p.evaluate(() => JSON.parse(localStorage['tagesform.daten']).workouts.find((x) => x.sport === 'rad')), de = (d) => { const z = (n) => String(n).padStart(2, '0'); return `${z(d.getUTCDate())}.${z(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}, ${z(d.getUTCHours())}:${z(d.getUTCMinutes())}:${z(d.getUTCSeconds())}`; };
  const csv = `Aktivitäts-ID,Aktivitätsdatum,Name der Aktivität,Aktivitätsart,Verstrichene Zeit,Distanz,Verstrichene Zeit,Bewegungszeit,Distanz,Höchstgeschw.,Höhenzunahme,Kalorien\n1,"${de(new Date(w.start))}",Privat,Radfahrt,6610,"24,36",6610,4344,24360,15,310,640\n2,"${de(new Date(Date.parse(w.start) - 5 * 864e5))}",Privat,Radfahrt,8000,"35,2",8000,7000,35200,16,480,\n`;
  const dir = await mkdtemp(tmpdir() + '/tz-'); await writeFile(dir + '/activities.csv', csv); execFileSync('python3', ['-I', '-c', 'import zipfile,sys; z=zipfile.ZipFile(sys.argv[2],"w",zipfile.ZIP_DEFLATED); z.writestr("media/foto.txt","x"*200000); z.write(sys.argv[1],"activities.csv"); z.close()', dir + '/activities.csv', dir + '/export.zip']);
  await nav('Eintragen'); await tap('Datei'); await p.setInputFiles('#gpx', dir + '/export.zip'); await has('angepasst werden: 1. Neue: 1.'); await has('24,36 km, 1:12:24 h, 310 Höhenmeter, max. 54 km/h'); await shot('export'); await tap('Übernehmen'); await has('Anstrengung fehlt');
  const all = await p.evaluate(() => JSON.parse(localStorage['tagesform.daten']).workouts), a = all.find((x) => x.id === w.id); assert.deepEqual([a.distanceKm, a.elevM, a.movingS, a.stravaKmh, a.effort, a.kcal], [24.36, 310, 4344, 54, 5, 640]); assert.ok(!JSON.stringify(all).includes('Privat'));
  await p.locator('.row', { hasText: '35,2 km' }).last().click(); await has('57,6 km/h'); await tap('Löschen'); await tap('Endgültig löschen'); ok('Strava-Export (ZIP): Werte exakt übernommen, neue Fahrt ergänzt');
}
{ // FIT vom Gerät: Original aus Garmin Connect (ZIP), Werte unverändert, GPX danach überschreibt nichts
  const t = Date.now() - 9 * 864e5, zip = (await mkdtemp(tmpdir() + '/tf-')) + '/1.zip', fit = makeFit([{ start: t, sport: 2, elapsed: 6610, timer: 4344, km: 24.36, up: 310, ms: 15, hr: 141, maxHr: 171, cad: 80, kcal: 640 }]);
  execFileSync('python3', ['-I', '-c', 'import zipfile,sys; z=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_DEFLATED); z.writestr("1_ACTIVITY.fit",sys.stdin.buffer.read()); z.close()', zip], { input: fit });
  const last = () => p.evaluate(() => JSON.parse(localStorage['tagesform.daten']).workouts.find((x) => x.source === 'fit'));
  await nav('Eintragen'); await tap('Datei'); await p.setInputFiles('#gpx', { name: 'x.fit', mimeType: '', buffer: Buffer.from(makeFit([])) }); await has('kein lesbares Training');
  await p.setInputFiles('#gpx', zip); await has('24,36 km'); await pick('effort', 5); await tap('Speichern'); await p.waitForTimeout(200);
  const w = await last(); assert.deepEqual([w.distanceKm, w.elevM, w.movingS, w.elapsedS, w.maxKmh, w.avgHr, w.maxHr, w.cadence, w.kcal, w.effort], [24.36, 310, 4344, 6610, 54, 141, 171, 80, 640, 5]);
  await nav('Verlauf'); await p.locator('.row', { hasText: '24,4 km' }).last().click().catch(() => p.locator('.row', { hasText: '24 km' }).last().click()); await has('Höchsttempo laut Gerät'); await shot('fit');
  const later = gpx.replace(/<time>([^<]+)</g, (_, x) => `<time>${new Date(Date.parse(x) - t0 + t).toISOString()}<`);
  await nav('Eintragen'); await tap('Datei'); await p.setInputFiles('#gpx', { name: 'x.gpx', mimeType: 'text/xml', buffer: Buffer.from(later) }); await has('die Werte vom Gerät bleiben'); await tap('Ergänzen'); await has('Fahrt ergänzt');
  const v = await last(); assert.deepEqual([v.distanceKm, v.elevM, v.maxKmh, v.kcal, v.tempC, v.id], [24.36, 310, 54, 640, 9, w.id]); await tap('Löschen'); await tap('Endgültig löschen'); ok('FIT vom Gerät (ZIP): Werte unverändert, GPX ergänzt nur Fehlendes');
}
await nav('Mehr'); const before = await p.evaluate(() => JSON.parse(localStorage.getItem('tagesform.daten')));
await p.evaluate(() => { navigator.canShare = () => false; }); const [dl] = await Promise.all([p.waitForEvent('download'), tap('Sicherung speichern')]); const f = tmp + '/s.json'; await dl.saveAs(f);
await tap('Alle Daten löschen'); await tap('Alles löschen'); await has('Wie war deine Nacht?'); assert.equal(await p.evaluate(() => localStorage.length), 0);
await nav('Mehr'); await p.setInputFiles('#restore', { name: 'a.json', mimeType: 'application/json', buffer: Buffer.from('{}') }); await has('keine Sicherung aus Tagesform');
await p.setInputFiles('#restore', f); await tap('Ersetzen'); await has('Heute eher locker');
const after = await p.evaluate(() => JSON.parse(localStorage.getItem('tagesform.daten'))); assert.deepEqual([after.checkins, after.workouts], [before.checkins, before.workouts]); ok('Sichern, alles löschen, einspielen: alles wie vorher');

await nav('Verlauf'); await p.locator('.row', { hasText: 'Rad,' }).last().click(); await tap('Löschen'); await tap('Endgültig löschen'); await has('Verlauf'); assert.equal(await p.locator('.row', { hasText: 'Rad,' }).count(), 0); ok('Eintrag löschen');
await nav('Eintragen'); await tap('Training'); await pick('sport', 'rad'); await p.fill('#std', '2'); await p.fill('#mins', '4'); await p.fill('#km', '35,2'); await p.fill('#vmax', '57,6'); await p.fill('#hm', '480'); await pick('effort', 4); await tap('Speichern'); await nav('Verlauf'); await p.locator('.row', { hasText: 'Rad,' }).last().click(); await has('ca. 1.150'); await has('57,6 km/h'); ok('Kalorien geschätzt: 6,8 × 81,5 × 2,07'); await nav('Verlauf'); await has('Bestwerte auf dem Rad'); await tap('Monat'); await has('35,2 km'); ok('Fahrt von Hand mit Kilometern, Summen und Bestwerten');

{ // Auswertungen mit ausgedachten Daten, die Uhr steht auf Montag, 21.12.2026
  const c2 = await b.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined, locale: 'de-DE', timezoneId: 'Europe/Berlin', serviceWorkers: 'block' }), q = await c2.newPage(); q.setDefaultTimeout(4000); q.on('pageerror', (e) => errors.push(e.message));
  const see = (t) => q.getByText(t).first().waitFor({ timeout: 3000 }), press = (t) => q.getByRole('button', { name: t, exact: true }).click(), row = (t) => q.locator('.row.more', { hasText: t }).click(), clean = async (re = /\[object|undefined|NaN|^0$/m) => assert.ok(!re.test(await q.locator('main').innerText()), 'Unsinn in der Anzeige'), pic = (n) => shots && q.screenshot({ path: `${shots}/${n}.png`, fullPage: true });
  await c2.addInitScript(() => { globalThis.__jetzt = '2026-12-21T08:00:00';
    if (localStorage['tagesform.daten']) return; const day = (n) => new Date(Date.UTC(2026, 11, 21 - n, 12)).toISOString().slice(0, 10), checkins = [], workouts = [];
    for (let n = 40; n > 0; n--) { const good = n % 4 < 2; checkins.push({ date: day(n), sleepMin: good ? 465 : 390, quality: good ? 4 : 3, feel: 3 + (n % 3 === 0), weight: Math.round((84 - (40 - n) * 0.06 + (n % 3) * 0.4) * 10) / 10 }); if (n % 2) workouts.push({ id: 'w' + n, date: day(n), sport: n % 6 === 1 ? 'kraft' : n % 4 === 1 ? 'tennis' : 'rad', min: 90, effort: 6, power: good ? 4 + (n % 3 === 0) : 2 + (n % 5 === 0), distanceKm: n % 6 !== 1 && n % 4 !== 1 ? 30 : null, elevM: 200 }); }
    localStorage['tagesform.daten'] = JSON.stringify({ app: 'tagesform', version: 1, created: '2026-11-01T00:00:00Z', lastBackup: '2026-12-20T00:00:00Z', checkins, workouts }); });
  await q.goto(url); await see('Deine letzte Woche ist komplett'); await press('Rückblick ansehen'); await see('Letzte Woche'); await see('Schnitt aus 7 Nächten'); await see('zur Vorwoche'); await pic('woche'); await clean();
  await q.locator('.row', { hasText: 'Krafttraining,' }).first().click(); await press('Zurück'); await see('Letzte Woche'); await press('Woche davor'); await see('Woche ab 7.12.'); await press('Woche danach'); await press('Woche danach'); await see('Diese Woche'); assert.equal(await q.getByRole('button', { name: 'Woche danach' }).isDisabled(), true); await press('Zurück'); await see('Guten Morgen');
  await q.locator('nav').getByRole('button', { name: 'Verlauf' }).click(); await see('kg, Schnitt 7 Tage'); await see('kg zur Woche davor'); await pic('verlauf2'); await clean(/\[object|undefined|NaN/); await row('Meine Ziele'); await q.fill('#times', '2'); await press('Speichern'); await see('welches Training zählen soll'); await q.locator('#goal-kraft').check({ force: true }); await q.fill('#goalkg', '78,5'); await pic('ziele'); await press('Speichern'); await see('2× Krafttraining pro Woche · Zielgewicht 78,5 kg'); await see('kg bis zum Ziel');
  await row('Was gibt mir Kraft?'); await see('Auffällig: Schlaf'); await see('Auffälliger Unterschied'); assert.ok(await q.locator('.bar').count() >= 4); await see('Dafür fehlen noch Trainings'); await q.waitForTimeout(3700); await pic('kraft'); await clean(); await press('Krafttraining'); await see('Noch zu wenige Einträge'); await press('Zurück');
  await q.locator('nav').getByRole('button', { name: 'Heute' }).click(); await see('Wochenziel Krafttraining'); await see('0 von 2'); await press('Morgen-Check'); await q.fill('#std', '7'); await q.locator('#quality-4').check({ force: true }); await q.locator('#feel-4').check({ force: true }); await q.locator('#digest-2').check({ force: true }); await press('Speichern'); await see('Nichts spricht gegen Training');
  const d = await q.evaluate(() => JSON.parse(localStorage['tagesform.daten'])); assert.equal(d.checkins.at(-1).digest, 2); assert.deepEqual(d.goals, { sport: 'kraft', perWeek: 2, weightKg: 78.5 });
  for (const width of [320, 1280]) { await q.setViewportSize({ width, height: 800 }); for (const t of ['Wochenrückblick', 'Was gibt mir Kraft?', 'Meine Ziele']) { await q.locator('nav').getByRole('button', { name: 'Verlauf' }).click(); await row(t); assert.ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${t} zu breit bei ${width}`); } }
  await c2.close(); ok('Wochenrückblick, Ziele, Gewichtstrend und Kraft-Auswertung');
}
await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); await ctx.setOffline(true); await new Promise((r) => server.close(r) || server.closeAllConnections());
await p.reload(); await has('Heute eher locker'); await nav('Verlauf'); await has('Belastung pro Woche'); ok('Öffnet ohne Internet'); await nav('Mehr'); await has('Du nutzt Version'); await ctx.setOffline(false);
const block = await p.evaluate(() => fetch('https://example.com/?x=1').then(() => 'offen', () => 'gesperrt')); assert.equal(block, 'gesperrt');
assert.deepEqual(reqs.filter((r) => !/^GET (http:\/\/localhost|blob:)/.test(r) && !r.includes('example.com')), []); assert.deepEqual(hits.filter((h) => !/^GET \/app\/[\w./-]*$/.test(h)), []); ok('Keine Einträge ins Netz, Senden ist gesperrt');
assert.deepEqual(errors.filter((e) => !/example\.com|Content Security Policy/.test(e)), []);

for (const w of [320, 390, 1280]) { await p.setViewportSize({ width: w, height: 800 }); for (const v of ['Heute', 'Eintragen', 'Verlauf', 'Mehr']) { await nav(v); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${v} zu breit bei ${w}`); }
  await nav('Verlauf'); await p.locator('.row', { hasText: 'Rad,' }).last().click(); await has('Höchsttempo'); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Fahrt zu breit bei ${w}`); } ok('Passt auf 320, 390 und 1280 px');
await b.close();
