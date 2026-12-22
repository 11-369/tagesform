// Balken und Linie als SVG. Antippen zeigt den genauen Wert in der Zeile darunter.
const NS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs = {}, ...kids) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}
/** items: [{label, value|null, text, at: 0..1, trend: Wert für die Linie (nur Linie)}], opt: {color, name, avg, max, tick, line} */
export function chart(items, opt) {
  const W = 340, H = 190, L = 0, R = 340, T = 16, B = 164;
  const vals = items.map((i) => i.value).filter((v) => v !== null);
  const min = opt.line ? opt.min : 0, max = opt.max, y = (v) => B - ((v - min) / (max - min)) * (B - T);
  const root = svg('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': opt.name });
  root.style.height = 'auto';
  for (const t of opt.ticks) root.append(svg('line', { class: 'grid', x1: L, x2: R, y1: y(t), y2: y(t) }), svg('text', { x: L, y: y(t) - 4 }, opt.tick(t)));
  const step = (R - 44) / items.length, x = (i) => (opt.line ? 66 + items[i].at * (R - 88) : 44 + step * (i + 0.5)), read = document.createElement('p');
  read.className = 'read small soft'; read.setAttribute('aria-live', 'polite');
  const marks = [];
  if (opt.line) {
    const pts = items.map((it, i) => [x(i), y(it.value)]), line = items.map((it, i) => [x(i), y(it.trend ?? it.value)]);
    root.append(svg('path', { d: 'M' + line.map((p) => p.join(' ')).join('L'), fill: 'none', stroke: opt.color, 'stroke-width': 2, 'stroke-linejoin': 'round' }));
    pts.forEach(([a, b]) => marks.push(svg('circle', { cx: a, cy: b, r: 4, fill: opt.color, stroke: 'var(--bg)', 'stroke-width': 2 })));
  } else items.forEach((it, i) => {
    const h = it.value === null ? 0 : Math.max(it.value ? 2 : 0, B - y(it.value)), w = Math.min(24, step - 4), r = Math.min(4, h, w / 2), a = x(i) - w / 2;
    marks.push(svg('path', { fill: opt.color, d: `M${a} ${B}v${-(h - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}z` }));
  });
  root.append(...marks);
  if (opt.avg != null) root.append(svg('line', { class: 'avg', x1: 44, x2: R, y1: y(opt.avg), y2: y(opt.avg) }));
  items.forEach((it, i) => { if (it.label) root.append(svg('text', { x: x(i), y: H - 6, 'text-anchor': 'middle' }, it.label)); });
  const pick = (i) => { marks.forEach((m, j) => m.setAttribute('class', j === i ? '' : 'off')); read.textContent = items[i].text; };
  items.forEach((it, i) => {
    const a = i ? (x(i - 1) + x(i)) / 2 : 44, z = i < items.length - 1 ? (x(i) + x(i + 1)) / 2 : R;
    const hit = svg('rect', { 'data-hit': i, x: a, y: 0, width: z - a, height: H, fill: 'transparent', tabindex: 0, role: 'button', 'aria-label': it.text });
    hit.addEventListener('click', () => pick(i)); hit.addEventListener('focus', () => pick(i));
    hit.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') pick(i); });
    root.append(hit);
  });
  read.textContent = opt.hint || (vals.length ? 'Tippe auf einen Wert, um ihn genau zu sehen.' : '');
  const box = document.createElement('div'); box.append(root, read); return box;
}
