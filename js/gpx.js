// GPX lesen. Koordinaten werden nur zum Rechnen benutzt und nicht zurückgegeben.
import { isoDate } from './logic.js';

const rad = (x) => (x * Math.PI) / 180;
export function haversine(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function parseGpx(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length || doc.documentElement.localName !== 'gpx')
    throw new Error('Das ist keine lesbare GPX-Datei. Bitte exportiere die Fahrt noch einmal mit „Export GPX“.');
  const first = (el, name) => el.getElementsByTagNameNS('*', name)[0]?.textContent.trim();
  const num = (s) => (s === undefined || s === '' || !isFinite(Number(s)) ? null : Number(s));
  const segments = [...doc.getElementsByTagNameNS('*', 'trkseg')].map((seg) =>
    [...seg.getElementsByTagNameNS('*', 'trkpt')].map((p) => ({
      lat: num(p.getAttribute('lat') ?? ''), lon: num(p.getAttribute('lon') ?? ''), t: Date.parse(first(p, 'time') || ''),
      ele: num(first(p, 'ele')), hr: num(first(p, 'hr')), cad: num(first(p, 'cad')), temp: num(first(p, 'atemp')), watt: num(first(p, 'power') ?? first(p, 'PowerInWatts')),
    })).filter((p) => p.lat !== null && p.lon !== null && !isNaN(p.t)));
  const trk = doc.getElementsByTagNameNS('*', 'trk')[0];
  return summarize(segments, trk ? first(trk, 'type') : '');
}

export function summarize(segments, type = '') {
  const all = segments.flat();
  if (all.length < 2) throw new Error('In dieser Datei sind keine Zeiten aufgezeichnet. Sie enthält wohl nur eine geplante Route und keine gefahrene.');
  let moving = 0, dist = 0, climb = 0, hasEle = false;
  const avg = {}, note = (k, v, a, b, step) => { if (v == null || v < a || v > b) return; const m = (avg[k] ??= [0, 0]), w = Math.min(step, 30); m[0] += v * w; m[1] += w; };
  const mean = (k) => (avg[k] ? Math.round(avg[k][0] / avg[k][1]) : null);
  for (const seg of segments) {
    let from = 0, d = 0, low = null;
    for (let i = 0; i < seg.length; i++) {
      const p = seg[i];
      if (p.ele !== null) { // erst ab 3 m Anstieg zählen, damit Messrauschen nicht mitzählt
        hasEle = true;
        if (low === null || p.ele < low) low = p.ele;
        else if (p.ele - low >= 3) { climb += p.ele - low; low = p.ele; }
      }
      if (!i) continue;
      const q = seg[i - 1], step = (p.t - q.t) / 1000;
      if (step <= 0) continue;
      note('hr', p.hr, 25, 250, step); note('cad', p.cad, 1, 250, step); note('temp', p.temp, -50, 60, step); note('watt', p.watt, 0, 3000, step); // Trittfrequenz ohne Rollen
      d += haversine(q, p);
      const dt = (p.t - seg[from].t) / 1000;
      if (dt >= 5 || i === seg.length - 1) { // unter 0,8 m/s gilt als Pause
        if (dt > 0 && d / dt >= 0.8) { moving += dt; dist += d; }
        from = i; d = 0;
      }
    }
  }
  if (moving < 60) throw new Error('In dieser Datei ist weniger als eine Minute Bewegung aufgezeichnet.');
  // Höchsttempo über mindestens 5 Sekunden, Sprünge über 120 km/h gelten als GPS-Fehler
  let maxMs = 0, maxHr = 0, peakMs = 0;
  for (const seg of segments) for (let i = 0, j = 0; i < seg.length; i++) {
    if (seg[i].hr >= 25 && seg[i].hr <= 250) maxHr = Math.max(maxHr, seg[i].hr);
    if (!i) continue;
    const step = (seg[i].t - seg[i - 1].t) / 1000;
    if (step < 0 || haversine(seg[i - 1], seg[i]) > 33.4 * Math.max(step, 1)) { j = i; continue; }
    if (step > 0) peakMs = Math.max(peakMs, haversine(seg[i - 1], seg[i]) / step); // Spitze zwischen nur zwei Punkten
    while (j + 1 < i && seg[i].t - seg[j + 1].t >= 5000) j++;
    const dt = (seg[i].t - seg[j].t) / 1000;
    if (dt >= 5) maxMs = Math.max(maxMs, haversine(seg[j], seg[i]) / dt);
  }
  const start = new Date(Math.min(...segments.filter((s) => s.length).map((s) => s[0].t)));
  const t = (type || '').toLowerCase();
  const sport = /cycl|bik|ride|gravel|rad|^1$/.test(t) || !t ? 'rad' : /tennis/.test(t) ? 'tennis' : 'sonstiges';
  return { start: start.toISOString(), date: isoDate(start), min: Math.round(moving / 60), sport,
    movingS: Math.round(moving), elapsedS: Math.round((all.reduce((m, p) => Math.max(m, p.t), 0) - start) / 1000), maxKmh: maxMs ? Math.round(maxMs * 36) / 10 : null, peakKmh: peakMs ? Math.round(peakMs * 36) / 10 : null, maxHr: maxHr ? Math.round(maxHr) : null,
    distanceKm: Math.round(dist / 10) / 100, elevM: hasEle ? Math.round(climb) : null, avgHr: mean('hr'), cadence: mean('cad'), tempC: mean('temp'), watts: mean('watt') };
}
