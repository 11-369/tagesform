// Baut kleine FIT-Dateien mit ausgedachten Werten für die Tests.
const EPOCH = 631065600000;
export function makeFit(sessions, { big = false, extra = false } = {}) {
  const F = [[2, 4, 0x86, 'start'], [7, 4, 0x86, 'elapsed'], [8, 4, 0x86, 'timer'], [9, 4, 0x86, 'km'], [5, 1, 0, 'sport'], [6, 1, 0, 'sub'], [11, 2, 0x84, 'kcal'], [15, 2, 0x84, 'ms'], [22, 2, 0x84, 'up'], [16, 1, 2, 'hr'], [17, 1, 2, 'maxHr'], [18, 1, 2, 'cad'], [20, 2, 0x84, 'w'], [57, 1, 1, 'temp']];
  const out = [], num = (n, len) => { const b = []; for (let i = 0; i < len; i++) b.push((n >>> (8 * i)) & 255); return big ? b.reverse() : b; };
  out.push(extra ? 0x60 : 0x40, 0, big ? 1 : 0, ...num(18, 2), F.length, ...F.flatMap((f) => f.slice(0, 3))); if (extra) out.push(1, 0, 3, 0);
  const scale = { start: (v) => Math.round((v - EPOCH) / 1000), elapsed: (v) => v * 1000, timer: (v) => v * 1000, km: (v) => Math.round(v * 1e5), ms: (v) => Math.round(v * 1000) };
  for (const s of sessions) { out.push(0); for (const [, len, type, k] of F) out.push(...num(s[k] == null ? (type === 1 ? 0x7f : 0xffffffff) : Math.round((scale[k] || ((v) => v))(s[k])), len)); if (extra) out.push(9, 9, 9); }
  const n = out.length;
  return new Uint8Array([14, 16, 0, 0, n & 255, (n >> 8) & 255, 0, 0, 0x2e, 0x46, 0x49, 0x54, 0, 0, ...out, 0, 0]);
}
