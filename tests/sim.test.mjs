import test from 'node:test';
import assert from 'node:assert/strict';
import { Track, SURF } from '../src/sim/track.js';
import { KESTREL_RIDGE } from '../src/sim/circuit.js';
import { Vehicle } from '../src/sim/vehicle.js';
import { Race, DT } from '../src/sim/race.js';
import { Driver } from '../src/sim/ai.js';

const track = new Track(KESTREL_RIDGE);
const finite = (c) => [c.x, c.y, c.z, c.speed, c.rpm, ...c.wheels.flatMap((w) => [w.omega, w.load, w.temp])].every(Number.isFinite);
const straight = (speed = 0) => { const c = new Vehicle(track); c.place(track.L - 420, 0, 0, speed); Object.assign(c.assist, { abs: true, tc: true, esc: true, auto: true }); return c; };

test('the circuit is a closed loop of the expected length', () => {
  assert.ok(track.L > 4100 && track.L < 4300, `length ${track.L}`);
  const a = track.worldAt(0, 0), b = track.worldAt(track.L - 0.01, 0);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1);
});

test('the middle is road, and well past the edge is not', () => {
  const at = (s, d) => { const p = track.worldAt(s, d); return track.surface(p.x, p.z, -1, {}).type; };
  for (let s = 0; s < track.L; s += 97) { assert.equal(at(s, 0), SURF.ROAD, `centre at ${s} m`); assert.notEqual(at(s, 11), SURF.ROAD, `11 m left at ${s} m`); }
});

test('a parked car settles on its springs and carries its own weight', () => {
  const c = straight(); c.ctl.brake = 1; for (let i = 0; i < 360; i++) c.step(DT);
  const load = c.wheels.reduce((s, w) => s + w.load, 0) / 9.81;
  assert.ok(finite(c)); assert.ok(load > 1150 && load < 1500, `wheels carry ${load} kg`); assert.ok(c.speed < 0.1);
});

test('0 to 100 km/h takes between 2.8 and 4.2 seconds', () => {
  const c = straight(); let t = 0; c.ctl.throttle = 1; while (c.vf < 27.78 && t < 10) { c.step(DT); t += DT; }
  assert.ok(t > 2.8 && t < 4.2, `took ${t.toFixed(2)} s`);
});

test('ABS keeps the front wheels turning under full braking', () => {
  const c = straight(50); c.ctl.brake = 1; let low = 1; for (let i = 0; i < 120; i++) { c.step(DT); if (c.vf > 12) low = Math.min(low, 1 + c.wheels[0].kappa); }
  assert.ok(low > 0.55, `lowest wheel speed ratio ${low.toFixed(2)}`);
});

test('falling rain keeps the racing line wet', () => {
  const wet = new Track(KESTREL_RIDGE, { wet: 0.8 }), rain = new Track(KESTREL_RIDGE, { wet: 0.8, rain: 0.7 }); let dried = 0;
  for (let s = 0; s < rain.L; s += 25) { const d = rain.sample(rain.lineN, s), q = rain.dampAt(s, d); assert.ok(q >= 0.5 && q <= 1, `damp ${q} at ${s}`); if (wet.dampAt(s, d) < 0.5) dried++; }
  assert.ok(dried > 0, 'without rain the line should dry in places');
});

test('a wet track is slower than a dry one', () => {
  const dry = track.idealLap, wet = new Track(KESTREL_RIDGE, { wet: 1 }); assert.ok(wet.idealLap > dry + 3, `${wet.idealLap} vs ${dry}`);
});

test('the same seed gives the same race', () => {
  const go = () => { const r = new Race(track, { mode: 'race', rivals: 5, laps: 2, level: 'pro', seed: 9, aiPlayer: true }); for (let i = 0; i < 120 * 25; i++) { r.step(DT); r.drain(); } return r.entries.map((e) => e.car.x.toFixed(6)).join(); };
  assert.equal(go(), go());
});

test('driving on after the flag leaves the results alone', () => {
  const r = new Race(track, { mode: 'race', rivals: 3, laps: 1, level: 'pro', seed: 9, aiPlayer: true }); let flag = null, late = 0;
  for (let i = 0; i < 120 * 260; i++) {
    r.step(DT); for (const q of r.drain()) if (flag && ['lap', 'sector'].includes(q.type)) late++;
    if (!flag && r.entries.every((e) => e.done)) flag = r.entries.map((e) => [e.best, e.laps.length, ...e.bestSectors]);
  }
  assert.ok(flag, 'the race should finish'); assert.equal(late, 0); assert.deepEqual(r.entries.map((e) => [e.best, e.laps.length, ...e.bestSectors]), flag);
});

test('a lapped car stays behind every car that is a lap ahead, and drives its full distance', () => {
  const r = new Race(track, { mode: 'race', rivals: 3, laps: 3, level: 'pro', seed: 9, aiPlayer: true }), me = r.playerEntry; let k = 0;
  // Just ahead of the leader on the road but a lap down, the player crosses the line right around the winner.
  while (!r.entries.some((e) => e.lap === 3) && k++ < 120 * 300) { r.step(DT); r.drain(); }
  const lead = r.order.find((e) => e !== me); me.car.place((lead.car.proj.s + track.L - 12) % track.L, 0, 0, 40); Object.assign(me, { lap: 2, gate: 0, prevS: me.car.proj.s, progress: lead.progress - track.L - 12, laps: me.laps.slice(0, 1) });
  while (!r.entries.every((e) => e.done) && k++ < 120 * 600) { r.step(DT); r.drain(); if (!me.done) { assert.equal(me.pos, 4); assert.ok(me.gap > 60, `${me.gap}`); } }
  assert.deepEqual(r.order.map((e) => e.laps.length), [3, 3, 3, 3]); assert.equal(me.pos, 4);
});

/** Four levels in one race, so the field spreads out. */
const mixed = (laps, n = 8) => new Race(track, { mode: 'race', laps, seed: 6, net: true, goAt: 2, grid: Array.from({ length: n }, (_, i) => ({ name: `Car ${i}`, code: `C${i}`, num: i + 1, level: ['pro', 'elite', 'rookie', 'amateur'][i % 4] })) });

test('gaps are the time to the leader: they only grow down the order, and the result confirms them', () => {
  const r = mixed(2), last = new Map(), jump = []; let k = 0, worst = 0;
  while (!r.entries.every((e) => e.done) && k++ < 120 * 500) {
    const was = r.entries.map((e) => [e.done, e.gap]); r.step(DT); r.drain(); if (r.time < 12) continue;
    r.order.forEach((e, i) => { assert.ok(Number.isFinite(e.gap) && e.gap >= 0, `${e.name} ${e.gap}`); if (i) assert.ok(e.gap >= r.order[i - 1].gap, `P${i + 1} at ${e.gap}, P${i} at ${r.order[i - 1].gap}`); });
    r.entries.forEach((e, i) => { if (e.done && !was[i][0]) last.set(e, was[i][1]); if (k % 1200 === 0) jump.push(Math.abs(e.gap - was[i][1])); });
  }
  const win = Math.min(...r.entries.map((e) => e.total)); for (const [e, gap] of last) { worst = Math.max(worst, Math.abs(gap - (e.total - win))); assert.ok(Math.abs(e.gap - (e.total - win)) < 1e-9); }
  assert.ok(worst < 0.03, `shown just before the line, ${worst.toFixed(3)} s off the result`); assert.ok(Math.max(...jump) < 0.2, 'no sudden changes');
});

test('a penalty for the first car home counts in the order as soon as it is home', () => {
  const r = mixed(1, 4); let k = 0; while (!r.entries.some((e) => e.done) && k++ < 120 * 300) { r.order[0].penalty = 0; const lead = r.order[0]; if (lead.progress > track.L - 60) lead.penalty = 60; r.step(DT); r.drain(); }
  const first = r.entries.find((e) => e.done); r.step(DT); assert.equal(first.pos, 4); assert.equal(r.order[0].gap, 0); assert.ok(r.order.every((e, i) => !i || e.gap >= r.order[i - 1].gap)); const shown = first.gap;
  while (!r.entries.every((e) => e.done) && k++ < 120 * 500) { r.step(DT); r.drain(); } assert.equal(r.order.at(-1), first); assert.ok(Math.abs(first.gap - shown) < 1.5);
});

test('someone who joins late sees the same gaps, give or take a little', () => {
  const r = mixed(3), late = mixed(3); let k = 0; while (r.time < 150 && k++ < 120 * 300) { r.step(DT); r.drain(); }
  const l = new Race(track, { ...late.opt, clock: r.clock }); l.entries.forEach((e, i) => { const q = r.entries[i], c = q.car; l.release(e); e.car.place(c.proj.s, c.proj.d, 0, c.speed); Object.assign(e, { lap: q.lap, prevS: e.car.proj.s, progress: q.progress }); });
  l.step(DT); for (const e of l.order) { const q = r.entries[l.entries.indexOf(e)]; assert.ok(Math.abs(e.gap - q.gap) < 1.5 + q.gap * 0.25, `${e.name}: ${e.gap.toFixed(1)} for ${q.gap.toFixed(1)}`); }
});

test('a pro rival laps cleanly and faster than a rookie', () => {
  const lap = (skill) => { const r = new Race(track, { mode: 'practice', laps: 3, seed: 5 }), e = r.playerEntry; e.driver = new Driver(e.car, track, { skill, aggression: 0.5, consistency: 0.95, seed: 1 }); e.driver.box = e.box; let hits = 0; for (let i = 0; i < 120 * 130 && !e.laps.length; i++) { r.step(DT); for (const q of r.drain()) if (q.type === 'hit') hits++; } assert.ok(finite(e.car)); assert.equal(hits, 0); return e.laps[0]?.t ?? Infinity; };
  const pro = lap(0.945), rookie = lap(0.86); assert.ok(pro < rookie && rookie < 125, `pro ${pro}, rookie ${rookie}`);
});

/** A race that is under way, with the player's car on the road and nobody at its wheel. */
const underway = (opt = {}) => { const r = new Race(track, { mode: 'race', laps: 3, rivals: 1, seed: 3, ...opt }); while (!r.running || !r.playerEntry.released) r.step(DT); r.playerEntry.car.place(900, 0, 0, 30); r.drain(); return r; };

const RULES = [['race', { mode: 'race' }], ['qualifying', { mode: 'qualify', rivals: undefined, grid: [{ name: 'A', code: 'A', num: 1, player: true, release: 1 }] }]], told = (r) => r.drain().filter((q) => ['limits', 'resets', 'penalty'].includes(q.type) && q.entry.player).map((q) => (q.type === 'penalty' ? `+${q.add}` : q.n));
for (const [name, opt] of RULES) test(`${name}: three warnings for track limits, then 3 seconds, and again`, () => {
  const r = underway(opt), e = r.playerEntry, heard = [], was = [], off = (d) => { e.car.place(900, d, 0, 25); r.step(DT); r.step(DT); }; assert.ok(e.player); assert.equal(e.warnings, 0); for (let n = 1; n <= 9; n++) { off(11); off(0); heard.push(...told(r)); was.push(e.penalty); }
  assert.deepEqual(heard, [1, 2, 3, '+3', 1, 2, 3, '+3', 1]); assert.deepEqual(was, [0, 0, 0, 3, 3, 3, 3, 6, 6]);
});
for (const [name, opt] of RULES) test(`${name}: two warnings for resets, then 2 seconds, and again`, () => {
  const r = underway(opt), e = r.playerEntry, heard = [], was = []; for (let n = 1; n <= 7; n++) { r.recover(e.car); heard.push(...told(r)); was.push(e.penalty); }
  assert.deepEqual(heard, [1, 2, '+2', 1, 2, '+2', 1]); assert.deepEqual(was, [0, 0, 2, 2, 2, 4, 4]);
});

test('resets cost nothing for bots, in practice and after the flag', () => {
  const r = underway(), bot = r.entries.find((e) => !e.player); for (let n = 0; n < 3; n++) r.recover(bot.car); assert.equal(bot.penalty, 0);
  r.playerEntry.done = true; for (let n = 0; n < 3; n++) r.recover(r.playerEntry.car); assert.equal(r.playerEntry.penalty, 0);
  const p = new Race(track, { mode: 'practice' }); for (let n = 0; n < 3; n++) p.recover(p.playerEntry.car); assert.equal(p.playerEntry.penalty, 0);
});
