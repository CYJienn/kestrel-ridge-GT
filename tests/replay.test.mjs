import test from 'node:test';
import assert from 'node:assert/strict';
import { Track } from '../src/sim/track.js';
import { KESTREL_RIDGE } from '../src/sim/circuit.js';
import { Race, DT } from '../src/sim/race.js';
import { Recorder, Replay } from '../src/sim/replay.js';

const track = new Track(KESTREL_RIDGE);
/** A race from start to finish with everything recorded; `each` can interfere. */
function run({ n = 6, laps = 1, maxBytes, each = () => {} } = {}) {
  const r = new Race(track, { mode: 'race', laps, seed: 3, net: true, goAt: 3, grid: Array.from({ length: n }, (_, i) => ({ name: `Car ${i}`, code: `C${i}`, num: i + 1, level: i < n / 2 ? 'rookie' : 'elite' })) }), rec = new Recorder(r, maxBytes ? { maxBytes } : {}), truth = [];
  for (let k = 0; k < 120 * 400 && !r.entries.every((e) => e.done || e.gone); k++) { r.step(DT); rec.tick(); for (const q of r.drain()) if (q.type === 'hit' && q.other) rec.hit(q.car, q.other, q.v); if (k % 601 === 0) truth.push([r.clock, r.entries.map((e) => [e.car.x, e.car.z, e.car.yaw])]); each(r, k); }
  for (let k = 0; k < 120 * 2; k++) { r.step(DT); rec.tick(); } return { r, rec, truth };
}

test('every car gets a clip, in the order of the result', () => {
  const { r, rec } = run(), clips = rec.clips(); assert.equal(clips[0].kind, 'start'); const who = clips.slice(1).map((c) => c.i);
  assert.deepEqual([...new Set(who)], r.order.map((e) => r.entries.indexOf(e))); assert.ok(clips.every((c) => c.t1 - c.t0 > 1.5 && c.t0 >= rec.from && c.t1 <= rec.to && c.text), 'all can be played');
  assert.ok(clips.some((c) => c.kind === 'pass'), 'fast cars starting at the back overtake'); assert.ok(clips.some((c) => c.text === 'Wins the race')); assert.equal(clips.find((c) => c.kind === 'finish' && c.text === 'Wins the race').i, r.entries.indexOf(r.order[0]));
});

test('the recording shows cars where they were', () => {
  const { r, rec, truth } = run({ n: 3 }); let worst = 0;
  for (const [t, cars] of truth) { if (t < rec.from + 0.1 || t > rec.to - 0.1) continue; rec.apply(t); r.entries.forEach((e, i) => { worst = Math.max(worst, Math.hypot(e.car.x - cars[i][0], e.car.z - cars[i][1])); }); }
  assert.ok(worst < 0.2, `${worst.toFixed(3)} m off`);
});

test('a long race stays within its memory and still has a clip of every car', () => {
  const maxBytes = 3e6, { rec } = run({ n: 8, laps: 4, maxBytes }), used = rec.blocks.reduce((s, b) => s + b.data.byteLength, 0); assert.ok(used < maxBytes * 1.6, `${(used / 1e6).toFixed(1)} MB`);
  const clips = rec.clips(); assert.equal(new Set(clips.slice(1).map((c) => c.i)).size, 8); for (const c of clips) { const s = rec.at(c.t); assert.ok(s.span < 0.4, `the moment itself was kept: ${c.text}`); }
});

test('clips play one after the other, also when a car left early', () => {
  const { r, rec } = run({ n: 3, each: (q, k) => { if (k === 120 * 40) q.entries[2].gone = true; } }), p = new Replay(rec, rec.clips()), seen = new Set();
  for (let k = 0; k < 60 * 120; k++) { p.update(1 / 60); seen.add(p.k); assert.ok(Number.isFinite(p.entry.car.x)); } assert.equal(seen.size, p.clips.length); assert.ok(p.clips.some((c) => c.i === 2)); p.play(-1); assert.equal(p.k, p.clips.length - 1);
  assert.ok(r.entries[0].car.speed >= 0);
});

test('a race that ends at once has no clips', () => { const r = new Race(track, { mode: 'race', laps: 1, net: true, goAt: 9, grid: [{ name: 'a', code: 'A' }, { name: 'b', code: 'B' }] }); assert.deepEqual(new Recorder(r).clips(), []); });
