import test from 'node:test';
import assert from 'node:assert/strict';
import { versions } from '../tools/version.mjs';
test('Prüfwert in sw.js ist aktuell (sonst: npm run version-sw)', () => { const v = versions(); assert.equal(v.have, v.want); });
test('Angezeigte Version passt zu package.json', async () => {
  const { readFileSync } = await import('node:fs'), { APP_VERSION } = await import('../js/logic.js');
  assert.equal(JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version, APP_VERSION);
});
