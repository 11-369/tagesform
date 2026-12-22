// Nach jeder Änderung ausführen: trägt den Prüfwert aller Dateien in sw.js ein, damit Geräte das Update laden.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const root = new URL('..', import.meta.url);
export function versions() {
  const sw = readFileSync(new URL('sw.js', root), 'utf8'), hash = createHash('sha256');
  const files = [...sw.match(/FILES = \[(.*?)\]/s)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((f) => f !== './');
  for (const f of files) hash.update(readFileSync(new URL(f, root)));
  return { sw, want: hash.digest('hex').slice(0, 12), have: sw.match(/VERSION = '([^']*)'/)[1] };
}
if (process.argv[1]?.endsWith('version.mjs')) { const v = versions(); writeFileSync(new URL('sw.js', root), v.sw.replace(/VERSION = '[^']*'/, `VERSION = '${v.want}'`)); console.log(v.want); }
