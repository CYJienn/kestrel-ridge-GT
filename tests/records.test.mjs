import test from 'node:test';
import assert from 'node:assert/strict';
import { loadBest, saveBest } from '../src/records.js';

const box = (text = null) => ({ text, getItem() { return this.text; }, setItem(k, v) { this.text = v; } });
const lap = (t, w) => ({ t, w, rows: [{ s: 0, t: 0 }, { s: 10, t: 1 }, { s: 20, t: 2 }] });

test('each weather keeps its own best lap', () => {
  const b = box(); saveBest(lap(95, 'dry'), b); saveBest(lap(108, 'rain'), b);
  assert.equal(loadBest('dry', b).t, 95); assert.equal(loadBest('rain', b).t, 108); assert.equal(loadBest('wet', b), null);
});

test('a best lap saved by an older version is kept', () => {
  const b = box(JSON.stringify(lap(95, 'dry'))); assert.equal(loadBest('dry', b).t, 95); assert.equal(loadBest('rain', b), null);
  saveBest(lap(108, 'rain'), b); assert.equal(loadBest('dry', b).t, 95);
});

test('a zero lap or damaged data counts as no best lap', () => {
  for (const text of [JSON.stringify(lap(0, 'dry')), JSON.stringify({ dry: lap(0, 'dry') }), 'null', '[]', '5', '{broken']) assert.equal(loadBest('dry', box(text)), null, text);
});
