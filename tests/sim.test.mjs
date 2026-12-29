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

test('a lapped car is placed behind every car that drove more laps', () => {
  const r = new Race(track, { mode: 'race', rivals: 3, laps: 3, level: 'pro', seed: 9, aiPlayer: true }), me = r.playerEntry; let k = 0;
  // Just ahead of the leader on the road but a lap down, the player crosses the line right behind the winner and before the rest.
  while (!r.entries.some((e) => e.lap === 3) && k++ < 120 * 300) { r.step(DT); r.drain(); }
  const lead = r.order.find((e) => e !== me); me.car.place((lead.car.proj.s + track.L - 12) % track.L, 0, 0, 40); Object.assign(me, { lap: 2, gate: 0, prevS: me.car.proj.s, progress: lead.progress - track.L - 12, laps: me.laps.slice(0, 1) });
  while (!r.entries.every((e) => e.done) && k++ < 120 * 600) { r.step(DT); r.drain(); if (me.done) assert.equal(me.pos, 4, 'last from the moment it is home'); }
  assert.equal(me.laps.length, 2); assert.ok(me.total < Math.max(...r.entries.map((e) => e.total)), 'home before another car');
  assert.deepEqual(r.order.map((e) => e.laps.length), [3, 3, 3, 2]);
});

test('a pro rival laps cleanly and faster than a rookie', () => {
  const lap = (skill) => { const r = new Race(track, { mode: 'practice', laps: 3, seed: 5 }), e = r.playerEntry; e.driver = new Driver(e.car, track, { skill, aggression: 0.5, consistency: 0.95, seed: 1 }); e.driver.box = e.box; let hits = 0; for (let i = 0; i < 120 * 130 && !e.laps.length; i++) { r.step(DT); for (const q of r.drain()) if (q.type === 'hit') hits++; } assert.ok(finite(e.car)); assert.equal(hits, 0); return e.laps[0]?.t ?? Infinity; };
  const pro = lap(0.945), rookie = lap(0.86); assert.ok(pro < rookie && rookie < 125, `pro ${pro}, rookie ${rookie}`);
});
