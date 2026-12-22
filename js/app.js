import * as L from './logic.js';
import * as S from './store.js';
import { parseGpx } from './gpx.js';
import { chart, svg } from './charts.js';

const $ = (id) => document.getElementById(id);
const main = $('main');
const PREVIEW = !!globalThis.__vorschau;
const now = () => (globalThis.__jetzt ? new Date(globalThis.__jetzt) : new Date());
const today = () => L.isoDate(now());
const ui = { view: 'heute', tab: 'checkin', edit: null, filter: '', shown: 30, rescued: false, drawnOn: '' };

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
function ask(title, text, yes, danger) {
  const d = $('dlg'); $('dlg-t').textContent = title; $('dlg-p').textContent = text;
  $('dlg-yes').textContent = yes; $('dlg-yes').className = danger ? 'danger' : '';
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
      h('button', { className: c ? 'quiet' : '', onclick: () => go('eintragen', 'checkin', c ? { date: day } : null) }, c ? 'Check ändern' : 'Morgen-Check'),
      h('button', { className: c ? '' : 'quiet', onclick: () => go('eintragen', 'training') }, 'Training')),
    installNote(),
    L.backupDue(data, now().getTime()) && h('div', { className: 'note' }, h('p', {}, h('b', {}, 'Zeit für eine Sicherung. '), 'Deine Daten liegen nur auf diesem Gerät.'), h('button', { onclick: backup }, 'Sicherung speichern')),
    hint.level !== null && rowDetail('Hinweis', `${reasons.length} von 3`, h('p', {}, 'So viele Punkte sprechen heute gegen volles Training:'), h('ul', { className: 'plain' }, hint.checks.map((x) => h('li', {}, x.detail))), h('p', { className: 'small' }, 'Die Grenzwerte sind Startwerte. Der Hinweis ist keine medizinische Aussage.')),
    rowDetail('Schlaf', c ? L.fmtDur(c.sleepMin) : 'fehlt', h('p', {}, sl.count ? `Schnitt ${L.fmtDur(sl.avg)} aus ${sl.count} ${sl.count === 1 ? 'Nacht' : 'Nächten'} der letzten 14 Tage, ohne heute.` : 'Noch keine früheren Nächte erfasst.'), c && h('p', {}, `Schlafqualität ${c.quality} von 5.`)),
    rowDetail('Gefühl', c ? `${c.feel} von 5` : 'fehlt', h('p', {}, 'Deine eigene Einschätzung aus dem Morgen-Check.')),
    rowDetail('Belastung diese Woche', L.fmtNum(week.sum), week.workouts.length ? h('ul', { className: 'plain' }, week.workouts.map((w) => h('li', {}, `${dayLabel(w.date)} ${L.SPORTS[w.sport]}: ${w.min} min × ${w.effort} = ${L.fmtNum(L.load(w))}`))) : h('p', {}, 'Diese Woche noch kein Training.'),
      h('p', {}, week.avg === null ? 'Den Vergleich mit früher gibt es, sobald vier Wochen erfasst sind.' : `Schnitt der vier Wochen davor: ${L.fmtNum(week.avg)}.`)),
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
const need = (v, t) => { if (v === null) throw new Error(t); return v; };
function form(onsave, ...kids) {
  const err = h('p', { className: 'err', hidden: true, role: 'alert' });
  const f = h('form', { noValidate: true, onsubmit: async (e) => {
    e.preventDefault(); err.hidden = true;
    try { await onsave(f); } catch (x) { err.textContent = x.message; err.hidden = false; err.scrollIntoView({ block: 'center' }); }
  } }, ...kids, err, h('button', { className: 'wide', type: 'submit' }, 'Speichern'));
  return f;
}

function checkinForm(data) {
  const date = ui.edit?.date || today(), c = data.checkins.find((x) => x.date === date);
  const f = form(async (f) => {
    const n = { date: readDate(f), sleepMin: readDur(f, 1440), quality: need(radio(f, 'quality'), 'Wie war deine Schlafqualität? Bitte wähl 1 bis 5.'), feel: need(radio(f, 'feel'), 'Wie fühlst du dich? Bitte wähl 1 bis 5.'), weight: null };
    const kg = f.weight.value.trim().replace(',', '.');
    if (kg) { n.weight = Number(kg); if (!(n.weight >= 20 && n.weight <= 400)) throw new Error('Das Gewicht stimmt nicht. Beispiel: 81,5'); }
    if (n.date !== c?.date && getData().checkins.some((x) => x.date === n.date) && !(await ask('Check ersetzen?', `Für ${niceDay(n.date)} gibt es schon einen Morgen-Check.`, 'Ersetzen'))) return;
    S.putCheckin(n, ui.edit ? c?.date : undefined); toast('Gespeichert'); go(ui.edit && date !== today() ? 'verlauf' : 'heute');
  }, dateField(date), durField('Wie lange hast du geschlafen?', c?.sleepMin),
  scale('quality', 'Schlafqualität', 1, 5, c?.quality, ['schlecht', 'sehr gut']), scale('feel', 'Wie fühlst du dich?', 1, 5, c?.feel, ['erschöpft', 'topfit']),
  field('weight', 'Gewicht in kg (freiwillig)', h('input', { type: 'text', inputMode: 'decimal', maxLength: 6, value: c?.weight ? L.fmtNum(c.weight, 1) : '' })));
  return [f, c && ui.edit && h('button', { className: 'link', onclick: async () => { if (await ask('Morgen-Check löschen?', `Der Eintrag für ${niceDay(c.date)} wird entfernt.`, 'Löschen', true)) { S.removeCheckin(c.date); toast('Gelöscht'); go('verlauf'); } } }, 'Diesen Check löschen')];
}

function workoutForm(data) {
  const w = ui.edit || {}, isOld = !!w.id;
  const facts = [w.distanceKm != null && `${L.fmtNum(w.distanceKm, 1)} km`, w.elevM != null && `etwa ${L.fmtNum(w.elevM)} Höhenmeter`, w.avgHr != null && `Puls im Schnitt ${w.avgHr}`].filter(Boolean);
  const f = form(async (f) => {
    const sport = need(new FormData(f).get('sport'), 'Bitte wähl eine Sportart.');
    const n = { id: w.id || S.newId(), date: readDate(f), sport, min: readDur(f, 2880), effort: need(radio(f, 'effort'), 'Wie anstrengend war es? Bitte wähl 0 bis 10.'),
      power: radio(f, 'power'), note: f.note.value.trim(), start: w.start || null, distanceKm: w.distanceKm ?? null, elevM: w.elevM ?? null, avgHr: w.avgHr ?? null };
    if (n.start && n.date !== w.date) n.start = null;
    const twin = !isOld && L.findDuplicate(getData().workouts, n);
    if (twin && !(await ask('Schon eingetragen?', `${cap(niceDay(twin.date))} gibt es bereits ${L.SPORTS[twin.sport]} mit ${L.fmtDur(twin.min)}. Trotzdem als weiteres Training speichern?`, 'Trotzdem speichern'))) return;
    S.putWorkout(n); toast(`Gespeichert, Belastung ${L.fmtNum(L.load(n))}`); go(isOld ? 'verlauf' : 'heute');
  },
  facts.length > 0 && h('div', { className: 'note' }, h('p', {}, h('b', {}, isOld ? 'Aus der Datei' : 'Aus deiner Datei gelesen')), h('p', {}, facts.join(' · ')), !isOld && h('p', { className: 'small soft' }, 'Die Dauer ist die Fahrzeit ohne Pausen. Die Route wird nicht gespeichert. Es fehlt nur noch die Anstrengung.')),
  h('fieldset', {}, h('legend', {}, 'Sportart'), h('div', { className: 'opts n4' }, Object.entries(L.SPORTS).map(([k, v]) => h('label', {}, h('input', { type: 'radio', name: 'sport', value: k, checked: w.sport === k, id: `sport-${k}` }), h('span', {}, v))))),
  dateField(w.date || today()), durField('Dauer', w.min),
  scale('effort', 'Wie anstrengend war es?', 0, 10, w.effort, ['0 = gar nicht', '10 = maximal']), scale('power', 'Wie viel Kraft hattest du? (freiwillig)', 1, 5, w.power, ['kaum', 'sehr viel'], true),
  field('note', 'Notiz (freiwillig)', h('textarea', { maxLength: 500, value: w.note || '' })));
  return [f, isOld && h('button', { className: 'link', onclick: async () => { if (await ask('Training löschen?', `${L.SPORTS[w.sport]}, ${niceDay(w.date)}`, 'Löschen', true)) { S.removeWorkout(w.id); toast('Gelöscht'); go('verlauf'); } } }, 'Dieses Training löschen')];
}

function gpxForm() {
  const err = h('p', { className: 'err', hidden: true, role: 'alert' });
  const inp = h('input', { type: 'file', id: 'gpx', 'aria-label': 'GPX-Datei auswählen', onchange: async () => {
    const file = inp.files[0]; if (!file) return; err.hidden = true;
    try {
      if (file.size > 40e6) throw new Error('Die Datei ist zu groß. Eine einzelne Fahrt ist normalerweise deutlich kleiner.');
      ui.edit = parseGpx(await file.text()); ui.tab = 'training'; render(); scrollTo(0, 0);
    } catch (x) { err.textContent = x.message; err.hidden = false; inp.value = ''; }
  } });
  return [h('label', { className: 'file' }, 'GPX-Datei auswählen', inp), err, h('h2', {}, 'So bekommst du die Datei'),
    h('ol', {}, ['Öffne strava.com im Browser, nicht in der App.', 'Öffne deine Fahrt, tippe auf die drei Punkte und wähl „Export GPX“.', 'Komm hierher zurück und wähl die Datei aus. Am iPhone liegt sie meist in „Dateien“ unter „Downloads“.'].map((t) => h('li', {}, t))),
    h('p', { className: 'soft small' }, 'Die Datei wird nur auf deinem Gerät gelesen. Gespeichert werden Dauer, Strecke, Höhenmeter und Puls, aber keine Route.')];
}
function viewEntry(data) {
  const tabs = [['checkin', 'Morgen-Check'], ['training', 'Training'], ['datei', 'Strava-Datei']];
  const editing = ui.edit?.id || (ui.tab === 'checkin' && ui.edit);
  return [h('div', { className: 'top' }, h('h1', {}, editing ? 'Eintrag ändern' : 'Eintragen')),
    !editing && h('div', { className: 'tabs' }, tabs.map(([k, t]) => h('button', { 'aria-pressed': String(ui.tab === k), onclick: () => { ui.tab = k; ui.edit = null; render(); } }, t))),
    ...(ui.tab === 'checkin' ? checkinForm(data) : ui.tab === 'training' ? workoutForm(data) : gpxForm())];
}

// ---------- Verlauf ----------
function workoutRow(w) {
  const extra = [L.fmtDur(w.min), `Anstrengung ${w.effort}`, w.distanceKm != null && `${L.fmtNum(w.distanceKm, 1)} km`, w.power && `Kraft ${w.power} von 5`].filter(Boolean).map((t) => t.replaceAll(' ', '\u00a0')).join(' · ');
  return h('li', {}, h('button', { className: 'row', onclick: () => go('eintragen', 'training', w) }, h('span', {}, h('b', {}, `${L.SPORTS[w.sport]}, ${niceDay(w.date)}`), h('small', {}, extra), w.note && h('small', {}, w.note)), h('span', { className: 'num' }, L.fmtNum(L.load(w)))));
}
const niceMax = (v, steps) => steps.find((s) => s >= v) ?? Math.ceil(v / 5000) * 5000;
function viewHistory(data) {
  const day = today(), days = Array.from({ length: 14 }, (_, i) => L.addDays(day, i - 13)), by = new Map(data.checkins.map((c) => [c.date, c]));
  const nights = days.filter((d) => by.has(d)), avg = L.mean(nights.map((d) => by.get(d).sleepMin));
  const weeks = L.weekSeries(data, day), wMax = niceMax(Math.max(...weeks.map((w) => w.sum)), [600, 1200, 2000, 3000, 4000, 6000, 8000]);
  const kg = data.checkins.filter((c) => c.weight !== null).slice(-30), sMax = Math.max(600, ...nights.map((d) => by.get(d).sleepMin));
  const list = data.workouts.filter((w) => !ui.filter || w.sport === ui.filter).reverse();
  const out = [h('div', { className: 'top' }, h('h1', {}, 'Verlauf')), h('h2', {}, 'Schlaf, letzte 14 Tage')];
  if (nights.length) {
    out.push(h('p', { className: 'soft' }, `Schnitt ${L.fmtDur(avg)} aus ${nights.length} ${nights.length === 1 ? 'Nacht' : 'Nächten'}${nights.length > 1 ? ' (gestrichelt)' : ''}`),
      chart(days.map((d, i) => { const c = by.get(d); return { value: c ? c.sleepMin : null, label: i % 3 === 1 ? dayLabel(d, { day: 'numeric', month: 'numeric' }) : '', text: c ? `${cap(niceDay(d))}: ${L.fmtDur(c.sleepMin)}, Qualität ${c.quality}, Gefühl ${c.feel}` : `${cap(niceDay(d))}: nicht erfasst` }; }),
        { name: 'Schlafdauer der letzten 14 Tage', color: 'var(--sleep)', max: sMax, ticks: [0, 240, 480], tick: (t) => `${t / 60} h`, avg: nights.length > 1 ? avg : null }));
  } else out.push(h('p', { className: 'soft' }, 'In den letzten 14 Tagen ist kein Morgen-Check erfasst.'));
  if (data.checkins.length) out.push(h('details', {}, h('summary', {}, h('span', {}, 'Morgen-Checks ansehen und ändern')), h('ul', { className: 'list' }, [...data.checkins].reverse().slice(0, 60).map((c) => h('li', {}, h('button', { className: 'row', onclick: () => go('eintragen', 'checkin', { date: c.date }) }, h('span', {}, h('b', {}, cap(niceDay(c.date))), h('small', {}, `Qualität ${c.quality} · Gefühl ${c.feel}${c.weight ? ` · ${L.fmtNum(c.weight, 1)} kg` : ''}`)), h('span', { className: 'num' }, L.fmtDur(c.sleepMin))))))));
  out.push(h('h2', {}, 'Belastung pro Woche'));
  if (weeks.some((w) => w.sum)) out.push(chart(weeks.map((w, i) => ({ value: w.sum, label: i % 2 ? dayLabel(w.start, { day: 'numeric', month: 'numeric' }) : '', text: `Woche ab ${dayLabel(w.start, { day: 'numeric', month: 'numeric' })}: ${L.fmtNum(w.sum)} aus ${w.count} ${w.count === 1 ? 'Training' : 'Trainings'}${i === 7 ? ', läuft noch' : ''}` })),
    { name: 'Belastung der letzten 8 Wochen', color: 'var(--load)', max: wMax, ticks: [0, wMax / 2, wMax], tick: (t) => L.fmtNum(t) }));
  else out.push(h('p', { className: 'soft' }, 'In den letzten 8 Wochen ist kein Training erfasst.'));
  if (kg.length > 1) {
    const v = kg.map((c) => c.weight), a = Math.floor(Math.min(...v) - 0.5), b = Math.ceil(Math.max(...v) + 0.5);
    out.push(h('h2', {}, 'Gewicht'), h('p', { className: 'soft' }, 'Die Skala beginnt nicht bei null, damit kleine Änderungen sichtbar sind.'),
      chart(kg.map((c, i) => ({ value: c.weight, at: (Date.parse(c.date) - Date.parse(kg[0].date)) / (Date.parse(kg.at(-1).date) - Date.parse(kg[0].date)), label: i === 0 || i === kg.length - 1 ? dayLabel(c.date, { day: 'numeric', month: 'numeric' }) : '', text: `${cap(niceDay(c.date))}: ${L.fmtNum(c.weight, 1)} kg` })), { name: 'Gewichtsverlauf', color: 'var(--weight)', line: true, min: a, max: b, ticks: [a, b], tick: (t) => `${t} kg` }));
  } else if (kg.length) out.push(h('h2', {}, 'Gewicht'), h('p', { className: 'soft' }, `${L.fmtNum(kg[0].weight, 1)} kg am ${dayLabel(kg[0].date)}. Den Verlauf siehst du ab dem zweiten Eintrag.`));
  out.push(h('h2', {}, 'Trainings'), h('div', { className: 'chips' }, [['', 'Alle'], ...Object.entries(L.SPORTS)].map(([k, t]) => h('button', { 'aria-pressed': String(ui.filter === k), onclick: () => { ui.filter = k; ui.shown = 30; const y = scrollY; render(); scrollTo(0, y); } }, t))),
    list.length ? h('ul', { className: 'list' }, list.slice(0, ui.shown).map(workoutRow)) : h('p', { className: 'soft' }, 'Hier ist noch nichts eingetragen.'),
    list.length > ui.shown && h('button', { className: 'quiet wide', onclick: () => { ui.shown += 30; const y = scrollY; render(); scrollTo(0, y); } }, 'Mehr anzeigen'));
  return out;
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
    h('h2', {}, 'Deine Daten'), h('p', { className: 'soft' }, 'Tagesform sendet keine Einträge ins Internet, nutzt keine fremden Dienste und zählt keine Besuche.'),
    h('button', { className: 'link', onclick: async () => { if (await ask('Wirklich alles löschen?', 'Alle Einträge auf diesem Gerät werden entfernt. Ohne Sicherung lässt sich das nicht rückgängig machen.', 'Alles löschen', true)) { S.wipeData(); ui.rescued = false; toast('Alles gelöscht'); go('heute'); } } }, 'Alle Daten löschen')];
}

// ---------- Rahmen ----------
const NAV = [['heute', 'Heute', 'M4 18h16M7 18a5 5 0 0 1 10 0M12 5v3M4.5 10l2 2M19.5 10l-2 2'], ['eintragen', 'Eintragen', 'M12 5v14M5 12h14'], ['verlauf', 'Verlauf', 'M5 19v-6M12 19V5M19 19v-9'], ['mehr', 'Mehr', 'M5 12h.01M12 12h.01M19 12h.01']];
function go(view, tab, edit = null) { ui.view = view; if (tab) ui.tab = tab; ui.edit = edit; render(); scrollTo(0, 0); main.focus({ preventScroll: true }); }
function render() {
  ui.drawnOn = today();
  try {
    const data = getData();
    main.replaceChildren(...{ heute: viewToday, eintragen: viewEntry, verlauf: viewHistory, mehr: viewMore }[ui.view](data).filter(Boolean));
  } catch (e) { main.replaceChildren(h('div', { className: 'top' }, h('h1', {}, 'Tagesform')), h('p', { className: 'err' }, e.newer ? e.message : `Deine Daten konnten nicht geladen werden. ${e.message}`)); }
  $('nav').replaceChildren(...NAV.map(([k, t, d]) => h('button', { 'aria-current': ui.view === k ? 'page' : null, onclick: () => go(k, k === 'eintragen' ? 'checkin' : null) }, svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d })), t)));
}
render();
// Neuer Tag oder Änderung in einem anderen Fenster: neu zeichnen, aber keine halb ausgefüllten Formulare verwerfen.
document.addEventListener('visibilitychange', () => { if (!document.hidden && ui.view !== 'eintragen' && ui.drawnOn !== today()) render(); });
addEventListener('storage', () => { if (ui.view !== 'eintragen') render(); });
if (!PREVIEW) {
  navigator.storage?.persist?.().catch(() => {});
  navigator.serviceWorker?.register('sw.js').catch(() => {});
}
