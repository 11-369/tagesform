import * as L from './logic.js';
import * as S from './store.js';
import { parseGpx } from './gpx.js';
import { parseFit, isFit } from './fit.js';
import { parseStrava, planImport, readFromZip, unpack } from './strava.js';
import * as A from './auswertung.js';
import { chart, svg } from './charts.js';

const $ = (id) => document.getElementById(id);
const main = $('main');
const PREVIEW = !!globalThis.__vorschau;
const now = () => (globalThis.__jetzt ? new Date(globalThis.__jetzt) : new Date());
const today = () => L.isoDate(now());
const ui = { view: 'heute', tab: 'checkin', edit: null, filter: '', shown: 30, period: 'woche', rescued: false, drawnOn: '' };

// Texte kommen nur als Text in die Seite, nie als HTML.
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}
const dayLabel = (s, o = { weekday: 'short', day: '2-digit', month: '2-digit' }) => new Date(s + 'T12:00:00').toLocaleDateString('de-DE', o);
const niceDay = (s) => (s === today() ? 'heute' : s === L.addDays(today(), -1) ? 'gestern' : dayLabel(s, { weekday: 'short', day: '2-digit', month: '2-digit', year: '2-digit' }));

const cap = (s) => s[0].toUpperCase() + s.slice(1);
let toastTimer;
function toast(t) { $('toast').textContent = t; $('toast').className = 'on'; clearTimeout(toastTimer); toastTimer = setTimeout(() => ($('toast').className = ''), 3500); }
function ask(title, text, yes, danger, no = 'Abbrechen') {
  const d = $('dlg'); $('dlg-t').textContent = title; $('dlg-p').textContent = text;
  $('dlg-yes').textContent = yes; $('dlg-yes').className = danger ? 'danger' : ''; $('dlg-no').textContent = no;
  return new Promise((done) => {
    d.returnValue = ''; $('dlg-yes').onclick = () => d.close('ja'); $('dlg-no').onclick = () => d.close('');
    d.onclose = () => done(d.returnValue === 'ja'); d.showModal();
  });
}
function getData() { const r = S.loadData(); if (r.rescued) ui.rescued = true; return r.data; }

// ---------- Heute ----------
const HEAD = { null: 'Wie war deine Nacht?', 0: 'Nichts spricht gegen Training', 1: 'Heute eher locker', 2: 'Heute besser erholen' };
function heroPicture(level) { // Sonne steht je nach Tagesform höher oder tiefer
  const y = { null: 255, 0: 120, 1: 172, 2: 224 }[level];
  return svg('svg', { viewBox: '0 0 400 430', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true' },
    svg('rect', { width: 400, height: 430, fill: '#a9432a' }), svg('circle', { cx: 285, cy: y, r: 165, fill: '#bb5231' }),
    svg('circle', { cx: 285, cy: y, r: 118, fill: '#d06a3b' }), svg('circle', { cx: 285, cy: y, r: 72, fill: '#ffc887' }),
    svg('path', { d: 'M0 222C70 196 120 212 190 226S330 196 400 214V430H0Z', fill: '#84311f' }),
    svg('path', { d: 'M0 262C90 230 160 268 240 256S350 240 400 252V430H0Z', fill: '#5d2116' }),
    svg('path', { d: 'M400 330C330 300 300 282 262 268L254 270C276 290 280 312 236 330S120 380 96 430H196C214 384 330 372 400 350Z', fill: '#74301f' }));
}
function rowDetail(label, value, ...body) { return h('details', {}, h('summary', {}, h('span', {}, label), h('b', {}, value)), h('div', {}, ...body)); }

function viewToday(data) {
  const day = today(), hint = L.dayHint(data, day), c = data.checkins.find((x) => x.date === day);
  const week = L.weekInfo(data, day), sl = L.sleepAverage(data, day), hour = now().getHours();
  const reasons = hint.checks.filter((x) => x.hit).map((x) => x.reason);
  const text = hint.level === null ? 'Füll den Morgen-Check aus, dann bekommst du einen Hinweis für heute.'
    : reasons.length ? reasons.join(' ') : 'Schlaf und Gefühl sind heute unauffällig.';
  const last = data.workouts.filter((w) => w.date <= day).at(-1);
  return [
    h('section', { className: 'hero' }, heroPicture(hint.level),
      h('div', { className: 'date' }, h('span', {}, hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Hallo' : 'Guten Abend'), h('span', {}, dayLabel(day))),
      h('h1', {}, HEAD[hint.level]), h('p', {}, text)),
    ui.rescued && h('p', { className: 'err' }, 'Die gespeicherten Daten waren beschädigt und wurden zur Seite gelegt. Spiel unter „Mehr“ deine letzte Sicherung ein.'),
    h('div', { className: 'pair' },
      h('button', { className: c ? 'quiet' : '', onclick: () => open('eintragen', 'checkin', c ? { date: day } : null) }, c ? 'Check ändern' : 'Morgen-Check'),
      h('button', { className: c ? '' : 'quiet', onclick: () => open('eintragen', 'training') }, 'Training')),
    installNote(), weekNote(data, day),
    L.backupDue(data, now().getTime()) && h('div', { className: 'note' }, h('p', {}, h('b', {}, 'Zeit für eine Sicherung. '), 'Deine Daten liegen nur auf diesem Gerät.'), h('button', { onclick: backup }, 'Sicherung speichern')),
    hint.level !== null && rowDetail('Hinweis', `${reasons.length} von 3`, h('p', {}, 'So viele Punkte sprechen heute gegen volles Training:'), h('ul', { className: 'plain' }, hint.checks.map((x) => h('li', {}, x.detail))), h('p', { className: 'small' }, 'Die Grenzwerte sind Startwerte. Der Hinweis ist keine medizinische Aussage.')),
    rowDetail('Schlaf', c ? L.fmtDur(c.sleepMin) : 'fehlt', h('p', {}, sl.count ? `Schnitt ${L.fmtDur(sl.avg)} aus ${sl.count} ${sl.count === 1 ? 'Nacht' : 'Nächten'} der letzten 14 Tage, ohne heute.` : 'Noch keine früheren Nächte erfasst.'), c && h('p', {}, `Schlafqualität ${c.quality} von 5.`)),
    rowDetail('Gefühl', c ? `${c.feel} von 5` : 'fehlt', h('p', {}, 'Deine eigene Einschätzung aus dem Morgen-Check.')),
    rowDetail('Belastung diese Woche', L.fmtNum(week.sum), week.workouts.length ? h('ul', { className: 'plain' }, week.workouts.map((w) => h('li', {}, `${dayLabel(w.date)} ${L.SPORTS[w.sport]}: ${w.effort === null ? 'Anstrengung fehlt' : `${w.min} min × ${w.effort} = ${L.fmtNum(L.load(w))}`}`))) : h('p', {}, 'Diese Woche noch kein Training.'),
      h('p', {}, week.avg === null && week.noEffortBefore ? 'Kein Vergleich möglich: In den vier Wochen davor fehlt bei mindestens einem Training die Anstrengung.' : week.avg === null ? 'Den Vergleich mit früher gibt es, sobald vier Wochen erfasst sind.' : `Schnitt der vier Wochen davor: ${L.fmtNum(week.avg)}.`)),
    goalRow(data, week.workouts),
    h('h2', {}, 'Letztes Training'), last ? h('ul', { className: 'list' }, workoutRow(last)) : h('p', { className: 'soft' }, 'Noch keins eingetragen.'),
  ];
}
function installNote() {
  const mobile = /iPhone|iPad|Android/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  if (PREVIEW || !mobile || navigator.standalone || matchMedia('(display-mode: standalone)').matches) return null;
  return h('div', { className: 'note' }, h('p', {}, h('b', {}, 'Bitte zuerst auf den Home-Bildschirm legen')), h('p', {}, 'Tippe in Safari auf Teilen und dann auf „Zum Home-Bildschirm“. Öffne Tagesform danach immer über das Symbol. Sonst kann Safari deine Einträge nach 7 Tagen ohne Nutzung löschen.'));
}

// ---------- Eintragen ----------
function scale(name, legend, from, to, value, ends, optional) {
  const n = to - from + 1;
  return h('fieldset', {}, h('legend', {}, legend), h('div', { className: `opts n${n}` }, Array.from({ length: n }, (_, i) => {
    const v = from + i, r = h('input', { type: 'radio', name, value: String(v), checked: value === v, id: `${name}-${v}` });
    if (optional) r.addEventListener('click', () => { if (r.dataset.on) { r.checked = false; delete r.dataset.on; } else { r.form.querySelectorAll(`[name=${name}]`).forEach((x) => delete x.dataset.on); r.dataset.on = '1'; } });
    if (optional && value === v) r.dataset.on = '1';
    return h('label', {}, r, h('span', {}, String(v)));
  })), h('div', { className: 'ends' }, h('span', {}, ends[0]), h('span', {}, ends[1])));
}
const field = (id, label, input) => h('fieldset', {}, h('label', { className: 'top-l', htmlFor: id }, label), Object.assign(input, { id, name: id }));
const dateField = (value) => field('date', 'Datum', h('input', { type: 'date', value, max: today(), required: true }));
function durField(legend, min) {
  const inp = (id, v, max, label) => h('input', { id, name: id, type: 'text', inputMode: 'numeric', maxLength: 3, value: v, placeholder: '0', 'aria-label': label });
  return h('fieldset', {}, h('legend', {}, legend), h('div', { className: 'dur' }, inp('std', min == null ? '' : String(Math.floor(min / 60)), 48, 'Stunden'), 'Std.', inp('mins', min == null ? '' : String(min % 60), 59, 'Minuten'), 'Min.'));
}
const radio = (f, n) => { const v = new FormData(f).get(n); return v === null ? null : Number(v); };
function readDur(f, max) {
  const a = f.std.value.trim(), b = f.mins.value.trim();
  if ((!a && !b) || !/^\d*$/.test(a + b)) throw new Error('Bitte gib die Dauer in Stunden und Minuten ein.');
  const m = Number(a) * 60 + Number(b);
  if (m < 1 || m > max || (a && Number(b) > 59)) throw new Error('Die Dauer stimmt nicht. Bitte prüf Stunden und Minuten.');
  return m;
}
function readDate(f) {
  const d = f.date.value;
  if (!L.isDate(d)) throw new Error('Bitte wähl ein Datum.');
  if (d > today()) throw new Error('Das Datum liegt in der Zukunft.');
  return d;
}
/** Freiwillige Zahl: leer = nicht erfasst. Komma oder Punkt als Dezimalzeichen, bei ganzen Zahlen sind Punkte Tausender. */
function readNum(f, id, label, max, whole) {
  let t = f[id].value.replace(/\s/g, '');
  if (!t) return null;
  t = whole && /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replaceAll('.', '') : t.replace(',', '.');
  if (!(whole ? /^\d+$/ : /^\d+(\.\d+)?$/).test(t) || Number(t) > max) throw new Error(`${label}: Bitte gib eine Zahl ein, zum Beispiel ${whole ? '480' : '35,2'}.`);
  return Number(t);
}
const need = (v, t) => { if (v === null) throw new Error(t); return v; };
function form(onsave, ...kids) {
  const err = h('p', { className: 'err', hidden: true, role: 'alert' });
  const f = h('form', { noValidate: true, oninput: () => { ui.dirty = true; }, onsubmit: async (e) => {
    e.preventDefault(); err.hidden = true;
    try { await onsave(f); } catch (x) { err.textContent = x.message; err.hidden = false; err.scrollIntoView({ block: 'center' }); }
  } }, ...kids, err, h('button', { className: 'wide', type: 'submit' }, 'Speichern'));
  return f;
}

function checkinForm(data) {
  const date = ui.edit?.date || today(), c = data.checkins.find((x) => x.date === date);
  const f = form(async (f) => {
    const n = { date: readDate(f), sleepMin: readDur(f, 1440), quality: need(radio(f, 'quality'), 'Wie war deine Schlafqualität? Bitte wähl 1 bis 5.'), feel: need(radio(f, 'feel'), 'Wie fühlst du dich? Bitte wähl 1 bis 5.'), digest: radio(f, 'digest'), weight: null };
    const kg = f.weight.value.trim().replace(',', '.');
    if (kg) { n.weight = Number(kg); if (!(n.weight >= 20 && n.weight <= 400)) throw new Error('Das Gewicht stimmt nicht. Beispiel: 81,5'); }
    if (n.date !== c?.date && getData().checkins.some((x) => x.date === n.date) && !(await ask('Check ersetzen?', `Für ${niceDay(n.date)} gibt es schon einen Morgen-Check.`, 'Ersetzen'))) return;
    S.putCheckin(n, ui.edit ? c?.date : undefined); toast('Gespeichert'); if (!ui.edit) return go('heute');
    if (trail.at(-1)?.view === 'check') trail.at(-1).edit = { date: n.date };
    back();
  }, dateField(date), durField('Wie lange hast du geschlafen?', c?.sleepMin),
  scale('quality', 'Schlafqualität', 1, 5, c?.quality, ['schlecht', 'sehr gut']), scale('feel', 'Wie fühlst du dich?', 1, 5, c?.feel, ['erschöpft', 'topfit']),
  scale('digest', 'Wie ist deine Verdauung? (freiwillig)', 1, 5, c?.digest, ['schlecht', 'sehr gut'], true),
  field('weight', 'Gewicht in kg (freiwillig)', h('input', { type: 'text', inputMode: 'decimal', maxLength: 6, value: c?.weight ? L.fmtNum(c.weight, 1) : '' })));
  return [f, c && ui.edit && h('button', { className: 'link', onclick: () => removeCheck(c) }, 'Diesen Check löschen')];
}

function workoutForm(data) {
  const w = ui.edit || {}, isOld = !!w.id;
  const facts = [w.distanceKm != null && `${L.fmtNum(w.distanceKm, 2)} km`, w.movingS && `${L.fmtHms(w.movingS)} in Bewegung`, w.elevM != null && `etwa ${L.fmtNum(w.elevM)} Höhenmeter`, w.maxKmh && `bis ${L.fmtNum(w.maxKmh, 1)} km/h`, w.avgHr != null && `Puls im Schnitt ${w.avgHr}`, w.cadence != null && `Trittfrequenz ${w.cadence}`, w.watts != null && `${w.watts} Watt`, w.tempC != null && `${w.tempC} °C`].filter(Boolean);
  const more = h('details', { open: w.sport === 'rad' || w.distanceKm != null || w.elevM != null || w.kcal != null || w.stravaKmh != null }, h('summary', {}, h('span', {}, 'Strecke und Kalorien (freiwillig)')), h('div', {},
    field('km', 'Kilometer', h('input', { type: 'text', inputMode: 'decimal', maxLength: 8, value: w.distanceKm != null ? L.fmtNum(w.distanceKm, 2) : '' })),
    field('hm', 'Höhenmeter', h('input', { type: 'text', inputMode: 'numeric', maxLength: 7, value: w.elevM != null ? L.fmtNum(w.elevM) : '' })),
    field('vmax', 'Höchsttempo aus Strava (km/h)', h('input', { type: 'text', inputMode: 'decimal', maxLength: 6, value: w.stravaKmh != null ? L.fmtNum(w.stravaKmh, 1) : '' })),
    field('kcal', 'Kalorien aus Strava (leer lassen = wird geschätzt)', h('input', { type: 'text', inputMode: 'numeric', maxLength: 7, value: w.kcal != null ? L.fmtNum(w.kcal) : '' }))));
  const f = form(async (f) => {
    const sport = need(new FormData(f).get('sport'), 'Bitte wähl eine Sportart.');
    const n = { id: w.id || S.newId(), date: readDate(f), sport, min: readDur(f, 2880), effort: need(radio(f, 'effort'), 'Wie anstrengend war es? Bitte wähl 0 bis 10.'),
      power: radio(f, 'power'), note: f.note.value.trim(), start: w.start || null, distanceKm: readNum(f, 'km', 'Kilometer', 5000), elevM: readNum(f, 'hm', 'Höhenmeter', 50000, true), stravaId: w.stravaId ?? null, source: w.source ?? null, stravaKmh: readNum(f, 'vmax', 'Höchsttempo', 200), kcal: readNum(f, 'kcal', 'Kalorien', 30000, true),
      avgHr: w.avgHr ?? null, maxHr: w.maxHr ?? null, movingS: w.movingS ?? null, elapsedS: w.elapsedS ?? null, maxKmh: w.maxKmh ?? null, peakKmh: w.peakKmh ?? null, cadence: w.cadence ?? null, tempC: w.tempC ?? null, watts: w.watts ?? null };
    if (n.min !== w.min) { n.movingS = null; if (n.elapsedS < n.min * 60) n.elapsedS = null; } // Dauer von Hand geändert
    if (n.start && n.date !== w.date) n.start = null;
    const twin = !isOld && !w.asNew && L.findDuplicate(getData().workouts, n);
    if (twin && !(await ask('Schon eingetragen?', `${cap(niceDay(twin.date))} gibt es bereits ${L.SPORTS[twin.sport]} mit ${L.fmtDur(twin.min)}. Trotzdem als weiteres Training speichern?`, 'Trotzdem speichern'))) return;
    S.putWorkout(n); toast(`Gespeichert, Belastung ${L.fmtNum(L.load(n))}`); if (isOld) back(); else if (n.start) go('fahrt', null, { id: n.id }); else go('heute');
  },
  facts.length > 0 && !isOld && h('div', { className: 'note' }, h('p', {}, h('b', {}, 'Aus deiner Datei gelesen')), h('p', {}, facts.join(' · ')), h('p', { className: 'small soft' }, 'Die Dauer ist die Fahrzeit ohne Pausen. Die Route wird nicht gespeichert. Es fehlt nur noch die Anstrengung.')),
  h('fieldset', {}, h('legend', {}, 'Sportart'), h('div', { className: 'opts n4', onchange: (e) => { if (e.target.value === 'rad') more.open = true; } }, Object.entries(L.SPORTS).map(([k, v]) => h('label', {}, h('input', { type: 'radio', name: 'sport', value: k, checked: w.sport === k, id: `sport-${k}` }), h('span', {}, v))))),
  dateField(w.date || today()), durField('Dauer', w.min),
  scale('effort', 'Wie anstrengend war es?', 0, 10, w.effort, ['0 = gar nicht', '10 = maximal']), scale('power', 'Wie viel Kraft hattest du? (freiwillig)', 1, 5, w.power, ['kaum', 'sehr viel'], true),
  more, field('note', 'Notiz (freiwillig)', h('textarea', { maxLength: 500, value: w.note || '' })));
  return [f, isOld && h('button', { className: 'link', onclick: () => removeWorkout(w) }, 'Dieses Training löschen')];
}

function gpxForm() {
  const err = h('p', { className: 'err', hidden: true, role: 'alert' });
  const inp = h('input', { type: 'file', id: 'gpx', 'aria-label': 'Datei auswählen', onchange: async () => {
    const file = inp.files[0]; if (!file) return; err.hidden = true;
    try {
      const zip = (await file.slice(0, 2).text()) === 'PK', part = zip ? await readFromZip(file, 'activities.csv', '.fit', '.fit.gz', '.gpx') : null;
      if (!zip && file.size > 40e6) throw new Error('Die Datei ist zu groß. Eine einzelne Fahrt ist normalerweise deutlich kleiner.');
      let bytes = part ? part.bytes : new Uint8Array(await file.arrayBuffer());
      if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = await unpack(new Blob([bytes]), 'gzip').catch(() => { throw new Error('Die gepackte Datei ist beschädigt. Bitte lade sie noch einmal herunter.'); });
      const text = () => new TextDecoder().decode(bytes);
      if (part?.type === 'activities.csv' || /\.csv$/i.test(file.name)) return await importStrava(text());
      const all = isFit(bytes) ? parseFit(bytes) : [parseGpx(text())], n = all.reduce((a, b) => (b.min > a.min ? b : a));
      if (all.length > 1 && !(await ask('Mehrere Trainings in der Datei', `Diese Datei enthält ${all.length} Trainings. Tagesform kann nur eines davon übernehmen, und zwar das längste: ${L.SPORTS[n.sport]} mit ${L.fmtDur(n.min)}.`, 'Übernehmen'))) return render();
      const twin = L.findDuplicate(getData().workouts, n), keep = twin && (twin.stravaId || (twin.source === 'fit' && n.source !== 'fit'));
      if (twin && await ask('Schon eingetragen?', `${cap(niceDay(twin.date))} gibt es bereits ${L.SPORTS[twin.sport]} mit ${L.fmtDur(twin.min)}. ${keep ? `Beim Ergänzen kommen nur fehlende Werte dazu, die Werte ${twin.stravaId ? 'von Strava' : 'vom Gerät'} bleiben.` : 'Beim Ergänzen kommen Dauer, Strecke, Tempo und Puls aus der Datei. Anstrengung, Kraft, Notiz und Kalorien bleiben.'}`, 'Ergänzen', false, 'Neu anlegen')) {
        const { sport, ...values } = n;
        if (twin.kcal !== null) values.kcal = null;
        if (keep && twin.maxKmh !== null) values.source = null;
        S.putWorkout({ ...twin, ...Object.fromEntries(Object.entries(values).filter(([k, v]) => v !== null && (!keep || twin[k] === null))) }); toast('Fahrt ergänzt'); return go('fahrt', null, { id: twin.id });
      }
      ui.edit = { ...n, asNew: !!twin }; ui.tab = 'training'; render(); scrollTo(0, 0);
    } catch (x) { err.textContent = x.message; err.hidden = false; inp.value = ''; }
  } });
  return [h('label', { className: 'file' }, 'Datei auswählen', inp), err, h('p', { className: 'soft small' }, h('br'), 'Hier gehen der Strava-Export (ZIP) und einzelne Trainings als FIT oder GPX.'),
    h('h2', {}, 'Alle Aktivitäten mit den Werten von Strava'),
    h('ol', {}, ['Öffne strava.com im Browser und melde dich an.', 'Geh über dein Profilbild zu den Einstellungen und dort zu „Mein Konto“.', 'Such den Bereich zum Herunterladen deines Kontos und fordere dort nur das Archiv an. Auf derselben Seite lässt sich das Konto auch löschen, tippe das nicht an.', 'Strava schickt dir eine E-Mail mit einem Link. Lade die ZIP-Datei und wähl sie hier aus.'].map((t) => h('li', {}, t))),
    h('p', { className: 'soft small' }, 'Übernommen werden Stravas eigene Zahlen. Deine Anstrengung und Notizen bleiben erhalten.'),
    h('h2', {}, 'Eine einzelne Fahrt als GPX'), h('p', { className: 'soft small' }, 'Tagesform berechnet die Werte hier selbst aus den GPS-Punkten. Sie können deshalb von Strava abweichen.'),
    h('ol', {}, ['Öffne strava.com im Browser, nicht in der App.', 'Öffne deine Fahrt, tippe auf die drei Punkte und wähl „Export GPX“.', 'Komm hierher zurück und wähl die Datei aus. Am iPhone liegt sie meist in „Dateien“ unter „Downloads“.'].map((t) => h('li', {}, t))),
    h('h2', {}, 'Ein Training von Uhr oder Radcomputer (FIT)'), h('p', { className: 'soft small' }, 'FIT-Dateien kommen zum Beispiel von Garmin, COROS oder Wahoo. Hier gelten die Werte, die das Gerät selbst gespeichert hat.'),
    h('p', { className: 'soft small' }, 'Bei Garmin: Öffne connect.garmin.com im Browser, dann das Training. Wähl im Menü beim Zahnrad „Original exportieren“. Die ZIP-Datei kannst du direkt hier auswählen.'),
    h('p', { className: 'soft small' }, 'Die Datei wird nur auf deinem Gerät gelesen. Gespeichert werden Dauer, Strecke, Höhenmeter und Puls, aber keine Route.')];
}
async function importStrava(text) {
  const { rides, skipped } = parseStrava(text), past = rides.filter((x) => x.date <= today()), plan = planImport(getData().workouts, past, S.newId);
  if (!past.length) throw new Error('In dieser Liste stehen keine lesbaren Aktivitäten.');
  const x = past.filter((r) => r.sport === 'rad').sort((a, b) => a.start.localeCompare(b.start)).at(-1);
  const sample = x ? ` Zum Vergleich deine letzte Fahrt darin, ${dayLabel(x.date)}: ${[x.distanceKm && `${L.fmtNum(x.distanceKm, 2)} km`, x.movingS && L.fmtHms(x.movingS), x.elevM !== null && `${L.fmtNum(x.elevM)} Höhenmeter`, x.stravaKmh && `max. ${L.fmtNum(x.stravaKmh, 1)} km/h`].filter(Boolean).join(', ')}. Stimmt das mit Strava überein?` : '';
  if (!(await ask('Aus Strava übernehmen?', `Vorhandene Trainings, die angepasst werden: ${plan.update.length}. Neue: ${plan.add.length}.${skipped ? ` ${skipped} Zeilen waren nicht lesbar.` : ''}${sample}`, 'Übernehmen'))) return render();
  S.putWorkouts([...plan.update, ...plan.add]); toast(`${plan.update.length} angepasst, ${plan.add.length} neu`); go('verlauf');
}
function viewEntry(data) {
  const tabs = [['checkin', 'Morgen-Check'], ['training', 'Training'], ['datei', 'Datei']];
  const editing = ui.edit?.id || (ui.tab === 'checkin' && ui.edit);
  return [h('div', { className: 'top' }, h('h1', {}, editing ? 'Eintrag ändern' : 'Eintragen')),
    !editing && h('div', { className: 'tabs' }, tabs.map(([k, t]) => h('button', { 'aria-pressed': String(ui.tab === k), onclick: () => { ui.tab = k; ui.edit = null; render(); } }, t))),
    ...(ui.tab === 'checkin' ? checkinForm(data) : ui.tab === 'training' ? workoutForm(data) : gpxForm())];
}

// ---------- Verlauf ----------
function workoutRow(w) {
  const extra = [L.fmtDur(w.min), w.effort === null ? 'Anstrengung fehlt' : `Anstrengung ${w.effort}`, w.distanceKm != null && `${L.fmtNum(w.distanceKm, 1)} km`, w.elevM != null && `${L.fmtNum(w.elevM)} Hm`, w.power && `Kraft ${w.power} von 5`].filter(Boolean).map((t) => t.replaceAll(' ', '\u00a0')).join(' · ');
  return h('li', {}, h('button', { className: 'row', onclick: () => open('fahrt', null, { id: w.id }) }, h('span', {}, h('b', {}, `${L.SPORTS[w.sport]}, ${niceDay(w.date)}`), h('small', {}, extra), w.note && h('small', {}, w.note)), h('span', { className: 'num' }, w.effort === null ? '–' : L.fmtNum(L.load(w)))));
}
/** Kacheln mit den wichtigsten Werten. Antippen zeigt darunter, wie der Wert entsteht. items: [Name, Wert, Erklärung] */
function board(items) {
  const why = h('div', { className: 'why', 'aria-live': 'polite' }, h('p', {}, 'Tippe auf eine Kennzahl, um ihre Rechnung zu sehen.'));
  const tiles = items.filter(Boolean).map(([name, value, ...text]) => h('button', { 'aria-pressed': 'false', onclick: (e) => {
    const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
    tiles.forEach((t) => t.setAttribute('aria-pressed', 'false')); e.currentTarget.setAttribute('aria-pressed', String(on));
    why.replaceChildren(...(on ? text : ['Tippe auf eine Kennzahl, um ihre Rechnung zu sehen.']).map((t) => h('p', {}, t)));
  } }, h('b', {}, value), h('span', {}, name)));
  return [h('div', { className: `board b${tiles.length}` }, tiles), why];
}
const longDay = (d) => dayLabel(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const actions = (edit, remove) => h('div', { className: 'pair' }, h('button', { onclick: edit }, 'Bearbeiten'), h('button', { className: 'quiet', onclick: remove }, 'Löschen'));

function viewWorkout(data) {
  const w = data.workouts.find((x) => x.id === ui.edit?.id);
  if (!w) return viewHistory(data);
  const v = L.avgKmh(w), file = !!w.start, fit = w.source === 'fit', ride = w.sport === 'rad' || w.distanceKm !== null, dash = 'nicht erfasst', none = '–';
  const src = w.stravaId ? 'Aus deinem Strava-Export übernommen.' : fit ? 'Vom Gerät gespeichert oder von dir angepasst.' : file ? 'Aus der Datei gelesen oder von dir angepasst.' : 'Von dir eingetragen.', again = 'Lies die Datei noch einmal ein und wähl „Ergänzen“, dann kommt der Wert dazu, falls er in der Datei steht.';
  const k = L.calories(w, data.checkins), whyNot = { km: 'Für eine Schätzung fehlen die Kilometer.', kg: 'Für eine Schätzung fehlt dein Gewicht. Trag es einmal im Morgen-Check ein.', effort: 'Für eine Schätzung fehlt die Anstrengung.', sport: 'Für „Sonstiges“ gibt es keine passende Schätzung. Du kannst den Wert unter „Bearbeiten“ eintragen.' };
  const kcal = ['Kalorien (kcal)', k.missing ? none : `${k.own ? '' : 'ca. '}${L.fmtNum(k.value)}`, ...(k.missing ? [whyNot[k.missing]] : k.own ? [w.stravaId ? 'Aus deinem Strava-Export oder von dir eingetragen. Ohne Leistungsmesser schätzt Strava diesen Wert.' : fit ? 'Vom Gerät geschätzt oder von dir eingetragen.' : 'Von dir eingetragen.'] : [
    `Geschätzt: ${L.fmtNum(k.met, 1)} × ${L.fmtNum(k.kg, 1)} kg × ${L.fmtNum(k.hours, 2)} h, auf 10 gerundet. Gewicht vom ${dayLabel(k.kgDate, { day: 'numeric', month: 'numeric', year: 'numeric' })}.`,
    `Der Faktor ${L.fmtNum(k.met, 1)} kommt aus einer Forschungstabelle und richtet sich nach ${w.sport === 'rad' ? 'deinem Schnitt. Höhenmeter und Untergrund zählen nicht mit.' : 'deiner Anstrengung.'} Der echte Wert kann deutlich abweichen. Trägst du den Wert aus Strava ein, gilt der.`])];
  const effort = ['Anstrengung', w.effort === null ? none : `${w.effort} von 10`, w.effort === null ? 'Fehlt noch. Trag sie unter „Bearbeiten“ ein, wenn das Training zur Belastung zählen soll.' : 'Deine eigene Einschätzung.'], power = ['Kraft', w.power ? `${w.power} von 5` : none, w.power ? 'Deine eigene Einschätzung.' : 'Nicht eingetragen.'];
  const loadTile = ['Belastung', w.effort === null ? none : L.fmtNum(L.load(w)), w.effort === null ? 'Dafür fehlt die Anstrengung. Du kannst sie unter „Bearbeiten“ eintragen.' : `${w.min} min × Anstrengung ${w.effort} = ${L.fmtNum(L.load(w))}`];
  const time = [w.movingS ? 'Bewegungszeit' : 'Dauer', (w.movingS ? L.fmtHms(w.movingS) : L.fmtDur(w.min)).replace(' h', ''), w.movingS ? (w.stravaId ? 'Aus deinem Strava-Export, ohne Pausen.' : fit ? 'Vom Gerät gespeichert. Pausen fehlen darin, wenn du angehalten oder das Gerät sie erkannt hat.' : 'Aus der Datei, ohne Pausen.') : src];
  const row = (label, value, text) => rowDetail(label, value, h('p', {}, text));
  return [h('div', { className: 'top' }, h('h1', {}, L.SPORTS[w.sport]), h('p', { className: 'soft' }, longDay(w.date))),
    ...board(ride ? [
      ['Kilometer', w.distanceKm !== null ? L.fmtNum(w.distanceKm, 2) : none, w.distanceKm !== null ? src : 'Nicht erfasst.'], time,
      ['Höhenmeter', w.elevM !== null ? L.fmtNum(w.elevM) : none, ...(w.elevM !== null ? [src, file && !fit && !w.stravaId && 'Aus der Datei zählen Anstiege ab 3 Metern. Strava rechnet anders, kleine Abweichungen sind normal.'].filter(Boolean) : ['Nicht erfasst.'])],
      ['Schnitt (km/h)', v ? L.fmtNum(v, 1) : none, v ? `${L.fmtNum(w.distanceKm, 2)} km ÷ ${L.fmtNum(L.rideSeconds(w) / 3600, 3)} h. Pausen zählen ${w.movingS ? 'nicht mit' : 'mit, falls sie in deiner Dauer stecken'}.` : 'Dafür fehlen die Kilometer.'],
      kcal, loadTile] : [time, loadTile, kcal, effort, power, w.avgHr && ['Puls im Schnitt', String(w.avgHr), 'Aus der Datei, in Schlägen pro Minute.']]),
    w.note && h('div', { className: 'note' }, h('p', {}, w.note)),
    ride && h('h2', {}, 'Weitere Werte'),
    ...(ride ? [(w.maxKmh || !w.stravaKmh) && row(fit ? 'Höchsttempo laut Gerät' : 'Höchsttempo aus GPS', w.maxKmh ? `${L.fmtNum(w.maxKmh, 1)} km/h` : dash, w.maxKmh && fit ? 'Aus der FIT-Datei, vom Gerät gespeichert.' : w.maxKmh ? 'Schnellster Abschnitt über mindestens 5 Sekunden. Einzelne GPS-Fehler fallen so kaum ins Gewicht, eine ganz kurze echte Spitze wird aber etwas zu niedrig angezeigt.' : again),
      w.stravaKmh !== null && row('Höchsttempo laut Strava', `${L.fmtNum(w.stravaKmh, 1)} km/h`, 'Aus Strava übernommen.'),
      (w.peakKmh || !(w.stravaKmh || fit)) && row('Spitze zwischen zwei Punkten', w.peakKmh ? `${L.fmtNum(w.peakKmh, 1)} km/h` : dash, w.peakKmh ? 'Schnellster Weg zwischen nur zwei GPS-Punkten der Datei. Ein einziger GPS-Sprung kann den Wert stark erhöhen. Strava rechnet ähnlich, kann aber trotzdem etwas anderes anzeigen. Diesen Wert kannst du unter „Bearbeiten“ eintragen.' : again),
      row('Verstrichene Zeit', w.elapsedS ? L.fmtHms(w.elapsedS) : dash, w.elapsedS ? (w.stravaId || fit ? src : 'Vom ersten bis zum letzten Punkt der Aufzeichnung.') : again),
      row('Pausen', w.elapsedS && w.movingS ? L.fmtHms(w.elapsedS - w.movingS) : dash, w.elapsedS && w.movingS ? `${L.fmtHms(w.elapsedS)} − ${L.fmtHms(w.movingS)}.${w.stravaId || fit ? '' : ' Unter 0,8 m/s gilt als Pause.'}` : again),
      row('Puls, Schnitt / Maximum', w.avgHr ? `${w.avgHr} / ${w.maxHr ?? none}` : dash, w.avgHr ? 'Aus der Datei, in Schlägen pro Minute.' : 'In dieser Aufzeichnung ist kein Puls enthalten.'),
      w.cadence !== null && row('Trittfrequenz', `${L.fmtNum(w.cadence)} pro min`, `Schnitt aus der Datei, ${fit ? 'wie vom Gerät gespeichert.' : 'ohne die Zeit, in der du nicht getreten hast.'}`),
      w.watts !== null && row('Leistung', `${L.fmtNum(w.watts)} Watt`, 'Schnitt aus der Datei.'),
      w.tempC !== null && row('Temperatur', `${L.fmtNum(w.tempC)} °C`, 'Schnitt aus der Datei, vom Sensor deines Geräts.'),
      row(effort[0], effort[1], effort[2]), w.power && row(power[0], power[1], power[2])] : []),
    actions(() => open('eintragen', 'training', w), () => removeWorkout(w))];
}
function viewCheck(data) {
  const c = data.checkins.find((x) => x.date === ui.edit?.date);
  if (!c) return viewHistory(data);
  const sl = L.sleepAverage(data, c.date), hint = L.dayHint(data, c.date), diff = sl.count ? c.sleepMin - Math.round(sl.avg) : 0;
  return [h('div', { className: 'top' }, h('h1', {}, 'Morgen-Check'), h('p', { className: 'soft' }, longDay(c.date))),
    ...board([['Schlaf (Std.)', L.fmtDur(c.sleepMin).replace(' h', ''), sl.count ? `Schnitt der 14 Tage davor: ${L.fmtDur(sl.avg)} aus ${sl.count} ${sl.count === 1 ? 'Nacht' : 'Nächten'}. Das sind ${L.fmtDur(Math.abs(diff))} ${diff < 0 ? 'weniger' : 'mehr'}.` : 'Davor ist keine Nacht erfasst, ein Vergleich geht noch nicht.'],
      ['Schlafqualität', `${c.quality} von 5`, 'Deine eigene Einschätzung.'], ['Gefühl', `${c.feel} von 5`, 'Deine eigene Einschätzung.'], c.digest !== null && ['Verdauung', `${c.digest} von 5`, 'Deine eigene Einschätzung.'], ['Gewicht (kg)', c.weight !== null ? L.fmtNum(c.weight, 1) : '–', c.weight !== null ? 'Von dir eingetragen.' : 'Nicht eingetragen.']]),
    h('div', { className: 'note' }, h('p', {}, h('b', {}, `Hinweis an diesem Tag: ${HEAD[hint.level]}`)), hint.checks.map((x) => h('p', { className: 'small soft' }, x.detail))),
    actions(() => open('eintragen', 'checkin', { date: c.date }), () => removeCheck(c))];
}
async function removeCheck(c) { if (await ask('Morgen-Check löschen?', `Der Eintrag für ${niceDay(c.date)} wird entfernt.`, 'Endgültig löschen', true)) { S.removeCheckin(c.date); toast('Gelöscht'); leaveDeleted(); } }
async function removeWorkout(w) { if (await ask('Training löschen?', `${L.SPORTS[w.sport]}, ${niceDay(w.date)}`, 'Endgültig löschen', true)) { S.removeWorkout(w.id); toast('Gelöscht'); leaveDeleted(); } }
function rideSection(data) {
  if (!data.workouts.some((w) => w.sport === 'rad')) return [];
  const month = ui.period === 'monat', ps = L.ridePeriods(data, today(), ui.period, month ? 6 : 8), cur = ps.at(-1), b = L.rideBests(data);
  const name = (p) => (month ? cap(dayLabel(p.start, { month: 'long', year: 'numeric' })) : `Woche ab ${dayLabel(p.start, { day: 'numeric', month: 'numeric' })}`);
  const max = niceMax(Math.max(...ps.map((p) => p.km)), [20, 50, 100, 200, 300, 400, 600, 1000, 2000, 3000]), big = (t, n) => h('div', {}, h('b', {}, n), h('span', {}, t));
  const gaps = [cur.noKm && `${cur.noKm} ohne Kilometer`, cur.noHm && `${cur.noHm} ohne Höhenmeter`].filter(Boolean).join(', ');
  const best = (t, x, txt) => x && h('li', {}, h('button', { className: 'row', onclick: () => open('fahrt', null, { id: x.w.id }) }, h('span', {}, h('b', {}, t), h('small', {}, cap(niceDay(x.w.date)))), h('span', { className: 'num' }, txt)));
  return [h('h2', {}, 'Radfahren'), h('div', { className: 'chips' }, [['woche', 'Woche'], ['monat', 'Monat']].map(([k, t]) => h('button', { 'aria-pressed': String(ui.period === k), onclick: () => { ui.period = k; const y = scrollY; render(); scrollTo(0, y); } }, t))),
    h('p', { className: 'soft' }, `${month ? 'Dieser Monat' : 'Diese Woche'}: ${cur.count} ${cur.count === 1 ? 'Fahrt' : 'Fahrten'}${gaps ? `, davon ${gaps}` : ''}`),
    h('div', { className: 'figs' }, big('Kilometer', L.fmtNum(cur.km, 1)), big('Höhenmeter', L.fmtNum(cur.hm)), big('Stunden', L.fmtDur(cur.sec / 60).replace(' h', ''))),
    ps.some((p) => p.km) && chart(ps.map((p, i) => ({ value: p.km, label: month || i % 2 ? dayLabel(p.start, month ? { month: 'short' } : { day: 'numeric', month: 'numeric' }) : '', text: `${name(p)}: ${L.fmtNum(p.km, 1)} km, ${L.fmtNum(p.hm)} Hm, ${L.fmtDur(p.sec / 60)}${i === ps.length - 1 ? ', läuft noch' : ''}` })),
      { name: month ? 'Kilometer der letzten 6 Monate' : 'Kilometer der letzten 8 Wochen', color: 'var(--ride)', max, ticks: [0, max / 2, max], tick: (t) => `${L.fmtNum(t)} km` }),
    (b.km || b.hm) && h('h2', {}, 'Bestwerte auf dem Rad'), (b.km || b.hm) && h('ul', { className: 'list' }, best('Längste Fahrt', b.km, b.km && `${L.fmtNum(b.km.value, 1)} km`), best('Meiste Höhenmeter', b.hm, b.hm && `${L.fmtNum(b.hm.value)} m`), best('Schnellster Schnitt', b.kmh, b.kmh && `${L.fmtNum(b.kmh.value, 1)} km/h`)),
  ].filter(Boolean);
}
const niceMax = (v, steps) => steps.find((s) => s >= v) ?? Math.ceil(v / 5000) * 5000;
function viewHistory(data) {
  const day = today(), days = Array.from({ length: 14 }, (_, i) => L.addDays(day, i - 13)), by = new Map(data.checkins.map((c) => [c.date, c]));
  const nights = days.filter((d) => by.has(d)), avg = L.mean(nights.map((d) => by.get(d).sleepMin));
  const weeks = L.weekSeries(data, day), wMax = niceMax(Math.max(...weeks.map((w) => w.sum)), [600, 1200, 2000, 3000, 4000, 6000, 8000]);
  const kg = data.checkins.filter((c) => c.weight !== null).slice(-30), sMax = Math.max(600, ...nights.map((d) => by.get(d).sleepMin));
  const list = data.workouts.filter((w) => !ui.filter || w.sport === ui.filter).reverse();
  const out = [h('div', { className: 'top' }, h('h1', {}, 'Verlauf')), h('ul', { className: 'list' }, link('Wochenrückblick', 'Schlaf, Training und Gewicht im Vergleich zur Vorwoche', 'woche', { week: L.weekStart(day) }), link('Was gibt mir Kraft?', 'Wann du im Training mehr Kraft hattest', 'kraft'), link('Meine Ziele', goalText(data.goals), 'ziele')),
    h('h2', {}, 'Schlaf, letzte 14 Tage')];
  if (nights.length) {
    out.push(h('p', { className: 'soft' }, `Schnitt ${L.fmtDur(avg)} aus ${nights.length} ${nights.length === 1 ? 'Nacht' : 'Nächten'}${nights.length > 1 ? ' (gestrichelt)' : ''}`),
      chart(days.map((d, i) => { const c = by.get(d); return { value: c ? c.sleepMin : null, label: i % 3 === 1 ? dayLabel(d, { day: 'numeric', month: 'numeric' }) : '', text: c ? `${cap(niceDay(d))}: ${L.fmtDur(c.sleepMin)}, Qualität ${c.quality}, Gefühl ${c.feel}` : `${cap(niceDay(d))}: nicht erfasst` }; }),
        { name: 'Schlafdauer der letzten 14 Tage', color: 'var(--sleep)', max: sMax, ticks: [0, 240, 480], tick: (t) => `${t / 60} h`, avg: nights.length > 1 ? avg : null }));
  } else out.push(h('p', { className: 'soft' }, 'In den letzten 14 Tagen ist kein Morgen-Check erfasst.'));
  if (data.checkins.length) out.push(h('details', { open: ui.checksOpen, ontoggle: (e) => { ui.checksOpen = e.target.open; } }, h('summary', {}, h('span', {}, 'Morgen-Checks ansehen')), h('ul', { className: 'list' }, [...data.checkins].reverse().slice(0, 60).map((c) => h('li', {}, h('button', { className: 'row', onclick: () => open('check', null, { date: c.date }) }, h('span', {}, h('b', {}, cap(niceDay(c.date))), h('small', {}, `Qualität ${c.quality} · Gefühl ${c.feel}${c.digest ? ` · Verdauung ${c.digest}` : ''}${c.weight ? ` · ${L.fmtNum(c.weight, 1)} kg` : ''}`)), h('span', { className: 'num' }, L.fmtDur(c.sleepMin))))))));
  out.push(h('h2', {}, 'Belastung pro Woche'));
  if (weeks.some((w) => w.sum)) out.push(chart(weeks.map((w, i) => ({ value: w.sum, label: i % 2 ? dayLabel(w.start, { day: 'numeric', month: 'numeric' }) : '', text: `Woche ab ${dayLabel(w.start, { day: 'numeric', month: 'numeric' })}: ${L.fmtNum(w.sum)} aus ${w.count} ${w.count === 1 ? 'Training' : 'Trainings'}${w.noEffort ? `, ${w.noEffort} ohne Anstrengung` : ''}${i === 7 ? ', läuft noch' : ''}` })),
    { name: 'Belastung der letzten 8 Wochen', color: 'var(--load)', max: wMax, ticks: [0, wMax / 2, wMax], tick: (t) => L.fmtNum(t) }));
  else out.push(h('p', { className: 'soft' }, 'In den letzten 8 Wochen ist kein Training erfasst.'));
  out.push(...rideSection(data));
  if (kg.length > 1) {
    const t = A.weightTrend(data, day), pts = t.points.slice(-30), v = pts.flatMap((c) => [c.kg, c.avg]), a = Math.floor(Math.min(...v) - 0.5), b = Math.ceil(Math.max(...v) + 0.5), goal = data.goals.weightKg, fig = (n, x) => h('div', {}, h('b', {}, x), h('span', {}, n));
    out.push(h('h2', {}, 'Gewicht'), t.now.n > 0 && h('div', { className: 'figs' }, fig('kg, Schnitt 7 Tage', L.fmtNum(t.now.avg, 1)), t.change !== null && fig('kg zur Woche davor', signed(t.change, (x) => L.fmtNum(x, 1))), goal && fig('kg bis zum Ziel', L.fmtNum(Math.abs(t.now.avg - goal), 1))),
      h('p', { className: 'soft' }, `${t.now.n ? `Aus ${t.now.n} ${t.now.n === 1 ? 'Wert' : 'Werten'}. ` : 'In den letzten 7 Tagen ist kein Gewicht erfasst. '}${t.change === null ? 'Den Vergleich gibt es ab 3 Werten in jeder der beiden Wochen. ' : ''}Punkte sind einzelne Werte, die Linie ist der Schnitt über 7 Tage. Die Skala beginnt nicht bei null.`),
      chart(pts.map((c, i) => ({ value: c.kg, trend: c.avg, at: (Date.parse(c.date) - Date.parse(pts[0].date)) / (Date.parse(pts.at(-1).date) - Date.parse(pts[0].date)), label: i === 0 || i === pts.length - 1 ? dayLabel(c.date, { day: 'numeric', month: 'numeric' }) : '', text: `${cap(niceDay(c.date))}: ${L.fmtNum(c.kg, 1)} kg, Schnitt 7 Tage ${L.fmtNum(c.avg, 1)} kg` })), { name: 'Gewichtsverlauf', color: 'var(--weight)', line: true, min: a, max: b, ticks: [a, b], tick: (t) => `${t} kg` }));
  } else if (kg.length) out.push(h('h2', {}, 'Gewicht'), h('p', { className: 'soft' }, `${L.fmtNum(kg[0].weight, 1)} kg am ${dayLabel(kg[0].date)}. Den Verlauf siehst du ab dem zweiten Eintrag.`));
  out.push(h('h2', {}, 'Trainings'), h('div', { className: 'chips' }, [['', 'Alle'], ...Object.entries(L.SPORTS)].map(([k, t]) => h('button', { 'aria-pressed': String(ui.filter === k), onclick: () => { ui.filter = k; ui.shown = 30; const y = scrollY; render(); scrollTo(0, y); } }, t))),
    list.length ? h('ul', { className: 'list' }, list.slice(0, ui.shown).map(workoutRow)) : h('p', { className: 'soft' }, 'Hier ist noch nichts eingetragen.'),
    list.length > ui.shown && h('button', { className: 'quiet wide', onclick: () => { ui.shown += 30; const y = scrollY; render(); scrollTo(0, y); } }, 'Mehr anzeigen'));
  return out;
}

// ---------- Auswertungen ----------
const link = (title, text, view, edit) => h('li', {}, h('button', { className: 'row more', onclick: () => open(view, null, edit) }, h('span', {}, h('b', {}, title), h('small', {}, text))));
const goalName = (g) => (g.sport === 'alle' ? 'Training' : L.SPORTS[g.sport]);
const goalText = (g) => [g.perWeek && `${g.perWeek}× ${goalName(g)} pro Woche`, g.weightKg && `Zielgewicht ${L.fmtNum(g.weightKg, 1)} kg`].filter(Boolean).join(' · ') || 'Noch keine festgelegt';
function goalRow(data, workouts) {
  const g = data.goals; if (!g.perWeek) return null;
  const n = A.goalCount(workouts, g);
  return rowDetail(`Wochenziel ${goalName(g)}`, `${n} von ${g.perWeek}`, h('p', {}, n >= g.perWeek ? 'Für diese Woche erreicht.' : `In dieser Woche noch ${g.perWeek - n}.`), h('button', { className: 'link', onclick: () => open('ziele') }, 'Ziele ändern'));
}
/** Montags auf die abgeschlossene Woche hinweisen, wenn dort etwas eingetragen ist. */
function weekNote(data, day) {
  if (L.weekStart(day) !== day) return null;
  const week = L.addDays(day, -7), r = A.weekReview(data, week, day).cur;
  return (r.count || r.sleep.n) && h('div', { className: 'note' }, h('p', {}, h('b', {}, 'Deine letzte Woche ist komplett.')), h('button', { className: 'quiet', onclick: () => open('woche', null, { week }) }, 'Rückblick ansehen'));
}
const signed = (v, f) => (f(Math.abs(v)) === f(0) ? '±0' : `${v > 0 ? '+' : '−'}${f(Math.abs(v))}`);
const versus = (v, f) => (f(Math.abs(v)) === f(0) ? 'wie in der Vorwoche' : `${signed(v, f)} zur Vorwoche`);
function viewWeek(data) {
  const day = today(), start = ui.edit?.week || L.weekStart(day), r = A.weekReview(data, start, day), { cur, prev } = r, first = A.firstWeek(data), short = (d) => dayLabel(d, { day: 'numeric', month: 'numeric' });
  const move = (n) => () => { ui.edit = { week: L.addDays(start, 7 * n) }; render(); scrollTo(0, 0); }, num = (v) => L.fmtNum(v), one = (v) => L.fmtNum(v, 1);
  const line = (name, value, ...notes) => h('li', {}, h('div', { className: 'row' }, h('span', {}, h('b', {}, name), h('small', {}, notes.filter(Boolean).join(' · '))), h('span', { className: 'num' }, value)));
  const total = (name, k, f, gap, gapText) => { const missing = cur[gap] || prev?.[gap]; return line(name, f(cur[k]), cur[gap] ? `${cur[gap]} ${gapText}` : '', !prev ? '' : missing ? 'kein Vergleich, weil Angaben fehlen' : versus(cur[k] - prev[k], f)); };
  const average = (name, k, f, unit) => { const a = cur[k], d = A.diffAvg(a, prev?.[k]); return line(name, a.n ? f(a.avg) : '–', a.n ? `Schnitt aus ${a.n} ${a.n === 1 ? unit : unit === 'Nacht' ? 'Nächten' : unit === 'Tag' ? 'Tagen' : 'Werten'}` : 'nicht erfasst', d === null ? '' : versus(d, f)); };
  const sports = Object.entries(L.SPORTS).map(([k, t]) => [cur.workouts.filter((w) => w.sport === k).length, t]).filter(([n]) => n).map(([n, t]) => `${n}× ${t}`).join(', '), g = data.goals;
  return [h('div', { className: 'top' }, h('h1', {}, start === L.weekStart(day) ? 'Diese Woche' : start === L.addDays(L.weekStart(day), -7) ? 'Letzte Woche' : `Woche ab ${short(start)}`), h('p', { className: 'soft' }, `${short(start)} bis ${dayLabel(r.end, { day: 'numeric', month: 'numeric', year: 'numeric' })}`)),
    h('div', { className: 'pair' }, h('button', { className: 'quiet', disabled: !first || start <= first, onclick: move(-1) }, 'Woche davor'), h('button', { className: 'quiet', disabled: start >= L.weekStart(day), onclick: move(1) }, 'Woche danach')),
    h('p', { className: 'soft small' }, !prev ? 'Einen Vergleich gibt es, sobald auch die Woche davor vollständig erfasst ist.' : r.running ? `Die Woche läuft noch. Verglichen wird mit der Vorwoche bis ${dayLabel(day, { weekday: 'long' })}.` : 'Verglichen wird mit der ganzen Woche davor.'),
    h('h2', {}, 'Schlaf und Befinden'), h('ul', { className: 'list' }, average('Schlaf', 'sleep', L.fmtDur, 'Nacht'), average('Schlafqualität', 'quality', one, 'Nacht'), average('Gefühl', 'feel', one, 'Tag'), (cur.digest.n || prev?.digest.n) > 0 && average('Verdauung', 'digest', one, 'Tag'), average('Gewicht (kg)', 'weight', one, 'Wert')),
    h('h2', {}, 'Training'), h('ul', { className: 'list' }, line('Trainings', num(cur.count), sports, prev && versus(cur.count - prev.count, num)), total('Trainingszeit', 'min', L.fmtDur), total('Belastung', 'load', num, 'noEffort', 'ohne Anstrengung'),
      (cur.rides || prev?.rides) > 0 && total('Kilometer auf dem Rad', 'km', one, 'noKm', 'ohne Kilometer'), (cur.rides || prev?.rides) > 0 && total('Höhenmeter', 'hm', num, 'noHm', 'ohne Höhenmeter'), g.perWeek && line('Wochenziel', `${A.goalCount(cur.workouts, g)} von ${g.perWeek}`, `${g.perWeek}× ${goalName(g)}, nach deinem jetzigen Ziel`)),
    cur.count > 0 && h('h2', {}, 'Einträge'), cur.count > 0 && h('ul', { className: 'list' }, [...cur.workouts].reverse().map(workoutRow))];
}
const POWER_RULES = ['Verglichen wird die Kraft (1 bis 5), die du bei deinen Trainings einträgst. Schlaf, Gefühl und Verdauung kommen aus dem Morgen-Check desselben Tages.',
  `Ein Vergleich erscheint ab ${A.EVAL.groupMin} Trainings in jeder der beiden Gruppen und nutzt die letzten ${A.EVAL.maxWorkouts} Trainings mit Kraft-Angabe. Die Grenze beim Schlaf ist deine eigene Mitte.`,
  '„Auffällig“ heißt: Bei rein zufälliger Verteilung käme ein so großer Unterschied in weniger als 5 von 100 Fällen vor. Bei fünf Vergleichen kann trotzdem mal ein Zufall dabei sein.',
  'Ein Zusammenhang ist kein Beweis für eine Ursache. An Tagen mit viel Schlaf kann auch etwas anderes besser gewesen sein.'];
function viewPower(data) {
  const { count, factors } = A.powerFactors(data, ui.powerSport), ready = factors.filter((f) => f.ready), clear = ready.filter((f) => f.clear), one = (v) => v.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const group = (t, x) => h('div', { className: 'bar' }, h('span', {}, t), h('i', {}, svg('svg', { viewBox: '0 0 100 8', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, svg('rect', { width: x.avg * 20, height: 8, fill: 'var(--load)' }))), h('b', {}, one(x.avg)), h('small', {}, `${x.n} Trainings`));
  const lack = (f) => [[f.yes, f.a.n], [f.no, f.b.n]].filter(([, n]) => n < A.EVAL.groupMin).map(([t, n]) => `„${t}“: ${n} von ${A.EVAL.groupMin}`).join(', ');
  return [h('div', { className: 'top' }, h('h1', {}, 'Was gibt mir Kraft?')),
    h('div', { className: 'chips' }, [['', 'Alle'], ...Object.entries(L.SPORTS)].map(([k, t]) => h('button', { 'aria-pressed': String((ui.powerSport || '') === k), onclick: () => { ui.powerSport = k; render(); } }, t))),
    h('div', { className: 'note' }, h('p', {}, h('b', {}, clear.length ? `Auffällig: ${clear.map((f) => f.name).join(', ')}` : ready.length ? 'Bisher nichts Auffälliges' : 'Noch zu wenige Einträge')),
      h('p', {}, ready.length ? `Grundlage: ${count} Trainings, bei denen du deine Kraft eingetragen hast.` : `Bisher ${count === 1 ? 'hat 1 Training' : `haben ${count} Trainings`} eine Kraft-Angabe. Trag bei jedem Training deine Kraft ein und füll morgens den Check aus.`)),
    ...ready.map((f) => h('section', {}, h('h2', {}, f.name), group(f.yes, f.a), group(f.no, f.b), h('p', { className: 'soft small' }, f.clear ? 'Auffälliger Unterschied. Das ist ein Hinweis, kein Beweis.' : f.a.avg === f.b.avg ? 'Kein Unterschied.' : 'Der Unterschied kann gut Zufall sein.'))),
    ready.length < factors.length && h('h2', {}, 'Dafür fehlen noch Trainings'), ready.length < factors.length && h('ul', { className: 'plain soft' }, factors.filter((f) => !f.ready).map((f) => h('li', {}, `${f.name} – ${lack(f)}`))),
    h('details', {}, h('summary', {}, h('span', {}, 'So wird verglichen')), h('div', {}, POWER_RULES.map((t) => h('p', {}, t))))];
}
function viewGoals(data) {
  const g = data.goals, f = form((f) => {
    const n = { sport: new FormData(f).get('goal'), perWeek: readNum(f, 'times', 'Trainings pro Woche', 14, true) || null, weightKg: null }, kg = f.goalkg.value.trim().replace(',', '.');
    if (n.perWeek && !n.sport) throw new Error('Bitte wähl, welches Training zählen soll.');
    if (!n.perWeek) n.sport = null;
    if (kg) { n.weightKg = Number(kg); if (!(n.weightKg >= 20 && n.weightKg <= 400)) throw new Error('Das Zielgewicht stimmt nicht. Beispiel: 78,5'); }
    S.putGoals(n); toast('Ziele gespeichert'); back();
  }, field('times', 'Wie oft pro Woche?', h('input', { type: 'text', inputMode: 'numeric', maxLength: 2, value: g.perWeek ?? '' })),
  h('fieldset', {}, h('legend', {}, 'Welches Training zählt?'), h('div', { className: 'opts n4' }, [['alle', 'Jedes Training'], ...Object.entries(L.SPORTS)].map(([k, t]) => h('label', {}, h('input', { type: 'radio', name: 'goal', value: k, checked: g.sport === k, id: `goal-${k}` }), h('span', {}, t))))),
  field('goalkg', 'Zielgewicht in kg', h('input', { type: 'text', inputMode: 'decimal', maxLength: 6, value: g.weightKg ? L.fmtNum(g.weightKg, 1) : '' })));
  return [h('div', { className: 'top' }, h('h1', {}, 'Meine Ziele')), h('p', { className: 'soft' }, 'Alles ist freiwillig. Leere Felder bedeuten: kein Ziel.'), f,
    h('p', { className: 'soft small' }, h('br'), 'Zur Orientierung: Die Weltgesundheitsorganisation (WHO) empfiehlt Erwachsenen Kräftigung an mindestens 2 Tagen pro Woche.')];
}

// ---------- Mehr ----------
async function backup() {
  if (PREVIEW) return toast('In der Vorschau gibt es keine Sicherung');
  try {
    const data = getData(), name = `tagesform-sicherung-${today()}.json`;
    const file = new File([JSON.stringify({ ...data, lastBackup: new Date().toISOString() }, null, 1)], name, { type: 'application/json' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else {
      const url = URL.createObjectURL(file), a = h('a', { href: url, download: name });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    S.markBackup(); toast('Sicherung erstellt'); render();
  } catch (e) { if (e.name !== 'AbortError') toast(`Sicherung hat nicht geklappt: ${e.message}`); }
}
function viewMore(data) {
  const err = h('p', { className: 'err', hidden: true, role: 'alert' });
  const inp = h('input', { type: 'file', id: 'restore', 'aria-label': 'Sicherung auswählen', onchange: async () => {
    const file = inp.files[0]; if (!file) return; err.hidden = true;
    try {
      const d = S.readBackup(await file.text());
      if (await ask('Sicherung einspielen?', `Sie enthält ${d.checkins.length} Morgen-Checks und ${d.workouts.length} Trainings. Alles, was jetzt gespeichert ist, wird dadurch ersetzt.`, 'Ersetzen', true)) { S.saveData(d); ui.rescued = false; toast('Sicherung eingespielt'); go('heute'); }
    } catch (x) { err.textContent = `${x.message} Deine Daten sind unverändert.`; err.hidden = false; }
    inp.value = '';
  } });
  const R = L.RULES;
  return [h('div', { className: 'top' }, h('h1', {}, 'Mehr')), h('h2', {}, 'Sicherung'),
    h('p', { className: 'soft' }, `${data.checkins.length} Morgen-Checks und ${data.workouts.length} Trainings liegen nur auf diesem Gerät. ${data.lastBackup ? `Letzte Sicherung: ${niceDay(L.isoDate(new Date(data.lastBackup)))}.` : 'Es gibt noch keine Sicherung.'}`),
    h('button', { className: 'wide', onclick: backup }, 'Sicherung speichern'), h('p', { className: 'soft small' }, h('br'), 'Wähl „In Dateien sichern“ und dann iCloud Drive. Die Datei ist nicht verschlüsselt, schick sie also nicht weiter.'),
    h('label', { className: 'file' }, 'Sicherung einspielen', inp), err,
    h('h2', {}, 'So rechnet Tagesform'),
    h('details', {}, h('summary', {}, h('span', {}, 'Belastung')), h('div', {}, h('p', {}, 'Minuten × Anstrengung. Beispiel: 2 Stunden Tennis mit Anstrengung 7 sind 120 × 7 = 840.'), h('p', {}, 'Die Methode heißt Session-RPE. Im Tennis wurde sie mit 12 Profis untersucht, ihre Aussagekraft ist also begrenzt.'))),
    h('details', {}, h('summary', {}, h('span', {}, 'Wochenvergleich')), h('div', {}, h('p', {}, 'Die Woche läuft von Montag bis Sonntag. Verglichen wird mit dem Schnitt der vier Wochen davor, auch wenn eine Woche ohne Training dabei war.'))),
    h('details', {}, h('summary', {}, h('span', {}, 'Tageshinweis')), h('div', {}, h('p', {}, 'Drei Punkte werden geprüft:'), h('ul', { className: 'plain' },
      h('li', {}, `Schlaf mindestens ${R.sleepDrop / 60} Stunde unter deinem Schnitt der letzten ${R.sleepWindow} Tage. Bei weniger als ${R.sleepMinEntries} früheren Nächten: unter ${R.sleepFloor / 60} Stunden.`), h('li', {}, 'Gefühl 1 oder 2 von 5.'),
      h('li', {}, `Belastung gestern über dem 1,5-Fachen deines üblichen Trainingstags der ${R.loadWindow} Tage davor. Erst ab ${R.loadMinDays} Trainingstagen.`)),
      h('p', {}, 'Kein Punkt: nichts spricht gegen Training. Ein Punkt: eher locker. Zwei oder drei: besser erholen.'), h('p', {}, 'Die Grenzwerte sind Startwerte und kein wissenschaftlicher Standard. Bei Beschwerden frag bitte eine Ärztin oder einen Arzt.'))),
    h('details', {}, h('summary', {}, h('span', {}, 'Wochenrückblick und Gewicht')), h('div', {}, h('p', {}, 'Läuft die Woche noch, zählt auch die Vorwoche nur bis zum gleichen Wochentag. Schnitte werden erst ab 3 Einträgen je Woche verglichen.'), h('p', {}, 'Gewichtstrend: Schnitt aller Werte der letzten 7 Tage. Einzelne Werte schwanken von Tag zu Tag, der Schnitt gleicht das etwas aus.'))),
    h('details', {}, h('summary', {}, h('span', {}, 'Was gibt mir Kraft?')), h('div', {}, POWER_RULES.map((t) => h('p', {}, t)))),
    h('details', {}, h('summary', {}, h('span', {}, 'Radfahrten')), h('div', {}, h('p', {}, 'Tempo im Schnitt: Kilometer ÷ Stunden in Bewegung. Pausen: verstrichene Zeit − Bewegungszeit.'), h('p', {}, `Der schnellste Schnitt zählt erst ab ${L.BEST_MIN_KM} km. Höhenmeter und Höchsttempo aus GPS-Daten sind ungefähr.`), h('p', {}, 'Puls, Trittfrequenz, Leistung und Temperatur erscheinen nur, wenn dein Gerät sie aufgezeichnet hat.'))),
    h('details', {}, h('summary', {}, h('span', {}, 'Kalorien')), h('div', {}, h('p', {}, 'Geschätzt: Faktor × Gewicht × Stunden. Die Faktoren stammen aus dem „2024 Adult Compendium of Physical Activities“ (pacompendium.com).'),
      h('p', {}, 'Rad nach Schnitt: unter 16,1 km/h 4,0 · bis 19,3 km/h 6,8 · bis 22,5 km/h 8,0 · bis 25,7 km/h 10,0 · bis 32,2 km/h 12,0 · darüber 16,8.'), h('p', {}, 'Tennis 6,8, ab Anstrengung 7: 8,0. Krafttraining 3,5, ab Anstrengung 7: 6,0. Die Grenze bei Anstrengung 7 ist unser Startwert.'), h('p', {}, 'Das ist eine grobe Orientierung, der Ruheverbrauch ist enthalten. Dein eigener Eintrag geht immer vor.'))),
    h('h2', {}, 'Version'), h('p', { className: 'soft' }, `Du nutzt Version ${L.APP_VERSION}. Neue Versionen lädt Tagesform von selbst, wenn du online bist.`), h('button', { className: 'quiet wide', onclick: searchUpdate }, 'Nach Update suchen'),
    h('h2', {}, 'Deine Daten'), h('p', { className: 'soft' }, 'Tagesform sendet keine Einträge ins Internet, nutzt keine fremden Dienste und zählt keine Besuche.'),
    h('button', { className: 'link', onclick: async () => { if (await ask('Wirklich alles löschen?', 'Alle Einträge auf diesem Gerät werden entfernt. Ohne Sicherung lässt sich das nicht rückgängig machen.', 'Alles löschen', true)) { S.wipeData(); ui.rescued = false; toast('Alles gelöscht'); go('heute'); } } }, 'Alle Daten löschen')];
}

// ---------- Rahmen ----------
const NAV = [['heute', 'Heute', 'M4 18h16M7 18a5 5 0 0 1 10 0M12 5v3M4.5 10l2 2M19.5 10l-2 2'], ['eintragen', 'Eintragen', 'M12 5v14M5 12h14'], ['verlauf', 'Verlauf', 'M5 19v-6M12 19V5M19 19v-9'], ['mehr', 'Mehr', 'M5 12h.01M12 12h.01M19 12h.01']];
// Eine neue Version wird nur geladen, wenn dabei keine Eingabe verloren geht.
let registration = null, updateReady = false;
function reloadIfFree() { if (updateReady && ui.view !== 'eintragen' && !ui.dirty && !$('dlg').open) { updateReady = false; location.reload(); } }
async function searchUpdate() {
  if (PREVIEW || !registration) return toast('Hier nicht verfügbar');
  toast('Suche nach Update …');
  try { await registration.update(); } catch { return toast('Suche hat nicht geklappt. Bist du online?'); }
  if (!registration.installing && !registration.waiting && !updateReady) toast(`Version ${L.APP_VERSION} ist aktuell`);
}
const trail = []; // Weg zurück: von wo aus eine Unterseite geöffnet wurde, samt Scrollposition
function show(view, tab, edit, y = 0) { ui.view = view; if (tab) ui.tab = tab; ui.edit = edit; render(); scrollTo(0, y); main.focus({ preventScroll: true }); reloadIfFree(); }
function go(view, tab, edit = null) { trail.length = 0; show(view, tab, edit); }
function open(view, tab, edit = null) { trail.push({ view: ui.view, tab: ui.tab, edit: ui.edit, y: scrollY }); show(view, tab, edit); }
function back() { const t = trail.pop() || { view: 'verlauf', edit: null, y: 0 }; show(t.view, t.tab, t.edit, t.y); }
function leaveDeleted() { while (['fahrt', 'check', 'eintragen'].includes(trail.at(-1)?.view)) trail.pop(); back(); }
const mayLeave = async () => !ui.dirty || ask('Änderungen verwerfen?', 'Deine Eingaben auf dieser Seite sind noch nicht gespeichert.', 'Verwerfen', true, 'Weiter bearbeiten');
const SUB = ['fahrt', 'check', 'woche', 'kraft', 'ziele'], filling = () => ['eintragen', 'ziele'].includes(ui.view);
const backButton = () => (trail.length || SUB.includes(ui.view)) && h('button', { className: 'back', onclick: async () => { if (await mayLeave()) back(); } }, svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: 'M15 5l-7 7 7 7' })), 'Zurück');
function render() {
  ui.drawnOn = today(); ui.dirty = false;
  try {
    const data = getData();
    main.replaceChildren(...[backButton(), ...{ heute: viewToday, eintragen: viewEntry, verlauf: viewHistory, fahrt: viewWorkout, check: viewCheck, woche: viewWeek, kraft: viewPower, ziele: viewGoals, mehr: viewMore }[ui.view](data)].filter(Boolean));
  } catch (e) { main.replaceChildren(h('div', { className: 'top' }, h('h1', {}, 'Tagesform')), h('p', { className: 'err' }, e.newer ? e.message : `Deine Daten konnten nicht geladen werden. ${e.message}`)); }
  $('nav').replaceChildren(...NAV.map(([k, t, d]) => h('button', { 'aria-current': ui.view === k || (k === 'verlauf' && SUB.includes(ui.view)) ? 'page' : null, onclick: async () => { if (await mayLeave()) go(k, k === 'eintragen' ? 'checkin' : null); } }, svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d })), t)));
}
render();
// Neuer Tag oder Änderung in einem anderen Fenster: neu zeichnen, aber keine halb ausgefüllten Formulare verwerfen.
document.addEventListener('visibilitychange', () => { if (!document.hidden && !filling() && ui.drawnOn !== today()) render(); });
addEventListener('storage', () => { if (!filling()) render(); });
if (!PREVIEW) {
  navigator.storage?.persist?.().catch(() => {});
  const sw = navigator.serviceWorker, hadOld = !!sw?.controller;
  sw?.register('sw.js').then((r) => { registration = r; }).catch(() => {});
  sw?.addEventListener('controllerchange', () => { if (hadOld) { updateReady = true; reloadIfFree(); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) return; reloadIfFree(); registration?.update().catch(() => {}); });
}
