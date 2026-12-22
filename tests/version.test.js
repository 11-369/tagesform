import test from 'node:test';
import assert from 'node:assert/strict';
import { versions } from '../tools/version.mjs';
test('Prüfwert in sw.js ist aktuell (sonst: npm run version-sw)', () => { const v = versions(); assert.equal(v.have, v.want); });
