import test from 'node:test';
import assert from 'node:assert/strict';
import { Track, SURF } from '../src/sim/track.js';
import { botCar } from '../src/liveries.js';
import { KESTREL_RIDGE } from '../src/sim/circuit.js';
import { Race, DT } from '../src/sim/race.js';
import { packCars, applyCars } from '../src/net/cars.js';
import { wrapAngle } from '../src/sim/math.js';
import { readCars, readHead, writeCars, cleanSettings, cleanName, cleanCar, shortName } from '../src/net/protocol.js';

const track = new Track(KESTREL_RIDGE), wet = new Track(KESTREL_RIDGE, { wet: 0.8, rain: 0.7 });
const grid = (n, mine) => Array.from({ length: n }, (_, i) => ({ name: `Car ${i}`, code: `C${i}`, num: i + 1, bot: true, away: !mine(i) }));

/** Two computers, each driving half the cars, with a delayed line between them. */
function pair(T, { n = 4, laps = 1, delay = 0.12, mode = 'race', seconds, each = () => {} }) {
  const opt = { mode, laps, level: 'pro', seed: 4, net: true, goAt: 2 }, A = new Race(T, { ...opt, grid: grid(n, (i) => i % 2 === 0) }), B = new Race(T, { ...opt, grid: grid(n, (i) => i % 2 === 1) }), line = [];
  for (let k = 0; k < seconds * 120; k++) {
    A.step(DT); B.step(DT); A.drain(); B.drain();
    if (k % 6 === 0) { line.push({ at: A.clock + delay, to: B, buf: packCars(A, 1) }, { at: A.clock + delay, to: A, buf: packCars(B, 1) }); }
    while (line.length && line[0].at <= A.clock) { const m = line.shift(); applyCars(m.to, readCars(m.buf)); }
    if (each(A, B, k) === false) break;
  }
  return { A, B };
}
/** Distance between where a car is and where the other computer shows it. */
const apart = (A, B, i) => Math.hypot(A.cars[i].x - B.cars[i].x, A.cars[i].z - B.cars[i].z);

for (const [name, T] of [['dry', track], ['rain', wet]]) test(`with 120 ms of delay, distant cars are shown close to where they are (${name})`, () => {
  const d = []; pair(T, { seconds: 90, each: (A, B, k) => { if (k > 600) for (let i = 0; i < 4; i++) d.push(apart(A, B, i)); } });
  d.sort((a, b) => a - b); const mid = d[d.length >> 1], p95 = d[Math.floor(d.length * 0.95)], p99 = d[Math.floor(d.length * 0.99)];
  assert.ok(mid < 0.25 && p95 < 0.9, `typical ${mid.toFixed(2)} m, 95% within ${p95.toFixed(2)} m, 99% within ${p99.toFixed(2)} m`);
});

test('both computers agree on laps, order and progress', () => {
  let after = 0; const home = (r) => r.entries.filter((e) => e.done).length === 2; // each computer only marks its own two as done
  const { A, B } = pair(track, { seconds: 140, laps: 1, each: (a, b) => !(home(a) && home(b) && ++after > 60) }); assert.ok(after > 60);
  A.entries.forEach((e, i) => { const o = B.entries[i]; assert.equal(e.lap, o.lap, `lap of car ${i}`); assert.ok(Math.abs(e.progress - o.progress) < 8, `progress of car ${i}: ${e.progress} and ${o.progress}`); });
});

test('a car can change hands in the middle of a race and still finish', () => {
  const { B } = pair(track, { seconds: 200, laps: 1, each: (A, b, k) => {
    if (k === 120 * 40) { b.take(b.entries[0], true); A.release(A.entries[0]); }
    if (k > 120 * 40) assert.ok(apart(A, b, 0) < 9, 'no jump at the change'); return !b.entries[0].done;
  } });
  assert.ok(B.entries[0].done, 'finished on the second computer'); assert.equal(B.entries[0].laps.length, 1); assert.ok(B.entries[0].total > 85 && B.entries[0].total < 150, `${B.entries[0].total}`);
});

test('a bot that takes over a car from a player who dropped out stops for fuel', () => {
  const r = new Race(track, { mode: 'race', laps: 4, level: 'pro', seed: 4, net: true, goAt: 2, fuel: 7, grid: [{ name: 'Ana', code: 'ANA', num: 1, bot: false, away: true }] }), [e] = r.entries; let k = 0;
  r.take(e, true); while (!e.done && k++ < 120 * 600) { r.step(DT); r.drain(); }
  assert.ok(e.done, `stands on lap ${e.lap} with ${e.car.fuel.toFixed(1)} L`); assert.equal(e.laps.length, 4); assert.equal(e.stops, 1, 'one stop is enough');
});

test('qualifying: everyone at once, cars do not touch, and the clock decides', () => {
  const r = new Race(track, { mode: 'qualify', level: 'pro', seed: 2, net: true, grid: grid(6, () => false).map((g, i) => ({ ...g, release: 3 })) }); let hits = 0, k = 0;
  r.step(DT); for (const e of r.entries) r.take(e, true); // cars are handed out during the out lap
  while (!r.entries.every((e) => e.done) && k++ < 120 * 240) { r.step(DT); for (const q of r.drain()) if (q.type === 'hit' && q.other) hits++; }
  assert.ok(r.entries.every((e) => e.done && e.laps.length === 1), 'everyone sets one lap'); assert.equal(hits, 0);
  assert.deepEqual(r.order.map((e) => e.total), r.entries.map((e) => e.total).sort((a, b) => a - b)); assert.ok(r.entries.every((e) => e.total > 85 && e.total < 130));
});

test('qualifying starts in a line, the first player in front, and the place in it does not matter', () => {
  const n = 24, r = new Race(track, { mode: 'qualify', seed: 2, net: true, clock: -2, grid: grid(n, () => true).map((g) => ({ ...g, release: 6, level: 'pro' })) }), speed = new Map(); let k = 0;
  for (const e of r.entries) r.autopilot(e, { skill: 0.945, aggression: 0.5, consistency: 1, seed: 7 }); // the same driver in every car
  while (r.clock < 6.05) { r.step(DT); r.drain(); } const at = r.entries.map((e) => -e.progress); assert.ok(at[0] > 180, 'all before the line'); assert.ok(at.every((d, i) => !i || (d - at[i - 1] > 8 && d - at[i - 1] < 16)), 'one behind the other');
  while (!r.entries.every((e) => e.done) && k++ < 120 * 200) { r.step(DT); for (const q of r.drain()) if (q.type === 'line') speed.set(q.entry, q.entry.car.speed); }
  const v = [...speed.values()], t = r.entries.map((e) => e.total); assert.equal(v.length, n); assert.ok(Math.max(...v) - Math.min(...v) < 0.4, 'equally fast over the line'); assert.ok(Math.max(...t) - Math.min(...t) < 0.1, `lap times within ${(Math.max(...t) - Math.min(...t)).toFixed(3)} s`);
});

test('the out lap before qualifying uses no fuel and is no pit stop', () => {
  const r = new Race(track, { mode: 'qualify', level: 'pro', seed: 2, net: true, clock: -2, grid: grid(2, () => true).map((g, i) => ({ ...g, bot: i > 0, player: i === 0, release: 12 })) }), [me, bot] = r.entries, fuel = r.startFuel, seen = [];
  while (!me.released) { r.step(DT); seen.push(...r.drain().map((q) => q.type)); }
  assert.ok(Math.abs(me.car.fuel - fuel) < 0.1 && Math.abs(me.car.fuel - bot.car.fuel) < 0.1, `player ${me.car.fuel.toFixed(1)} L, bot ${bot.car.fuel.toFixed(1)} L`); assert.equal(me.stops, 0); assert.ok(!seen.includes('pit'));
});

test('online, the race goes on for the full distance after the winner is home', () => {
  const g = grid(3, () => true), r = new Race(track, { mode: 'race', laps: 2, level: 'elite', seed: 2, net: true, goAt: 2, grid: g }); r.entries[2].ai.skill = 0.6; r.entries[2].driver.skill = 0.6; let won = 0, k = 0;
  while (!r.entries.every((e) => e.done) && k++ < 120 * 500) { r.step(DT); r.drain(); if (!won && r.entries.some((e) => e.done)) won = r.clock; }
  assert.ok(r.entries.every((e) => e.laps.length === 2), 'all cars drive both laps'); assert.ok(r.clock - won > 20, 'the slow car was given time');
});

test('damaged or foreign messages are refused', () => {
  const r = new Race(track, { mode: 'race', laps: 1, net: true, goAt: 2, grid: grid(2, () => true) }); r.step(DT); const ok = packCars(r, 7);
  assert.equal(readHead(ok).session, 7); assert.equal(readCars(ok).cars.length, 2);
  assert.equal(readHead(ok.slice(0, 40)), null); assert.equal(readHead(new ArrayBuffer(0)), null); assert.equal(readHead('text'), null);
  const bad = ok.slice(0); new DataView(bad).setFloat32(16, NaN, true); assert.equal(readCars(bad).cars.length, 1);
});

test('names, cars and settings from other people are cleaned', () => {
  assert.equal(cleanName('  <img src=x onerror=alert(1)>  '), 'img src=x oner'); assert.equal(cleanName('\u0000 '), 'Driver'); assert.equal(cleanName('小明'), '小明'); assert.equal(shortName('小明 Lee'), '小明L');
  assert.deepEqual(cleanSettings({ max: 99, laps: -3, weather: 'snow', level: 'pro', extra: 1 }), { max: 24, by: 'laps', laps: 1, dist: 15, limit: 3, level: 'pro', weather: 'dry', time: 'midday', wear: 1, track: 'kestrel', warmup: 3, races: 1, cny: 0, fans: 1 });
  for (const [given, kept] of [[0, 0], [7, 7], ['12', 12], [31, 30], [-2, 0], ['x', 3]]) assert.equal(cleanSettings({ warmup: given }).warmup, kept, String(given));
  for (const [given, kept] of [[0, 0], [1, 1], [-3, 0], ['off', 1], [undefined, 1]]) assert.equal(cleanSettings({ fans: given }).fans, kept, String(given)); assert.equal(cleanSettings({ laps: 4 }, { ...cleanSettings({ fans: 0 }) }).fans, 0, 'other changes leave it alone');
  const c = cleanCar({ a: -5, b: 'x', num: 1000, st: 2.4 }); assert.equal(c.a, 0); assert.equal(c.num, 99); assert.equal(c.st, 2); assert.ok(Number.isInteger(c.b));
});

test('24 cars fit on the grid and in the pits, each with its own look', () => {
  const r = new Race(track, { mode: 'race', laps: 1, net: true, goAt: 2, grid: grid(24, () => true).map((g, i) => ({ ...g, rosterId: i, level: ['rookie', 'elite'][i % 2] })) }); for (let i = 0; i < 120 * 40; i++) { r.step(DT); r.drain(); }
  assert.ok(r.entries.every((e) => Number.isFinite(e.car.x) && e.progress > 300), 'all get away'); assert.equal(new Set(r.entries.map((e) => e.box)).size, 24); assert.ok(r.entries[1].ai.skill > r.entries[0].ai.skill + 0.05, 'levels per bot');
  const cars = Array.from({ length: 23 }, (_, i) => botCar(i)); assert.equal(new Set(cars.map((c) => c.num)).size, 23); assert.ok(cars.every((c) => c.num >= 1 && c.num <= 99)); assert.equal(new Set(cars.map((c) => [c.a, c.b, c.st].join())).size, 23);
});

test('a car stuck in the gravel gets going again', () => {
  const r = new Race(track, { mode: 'practice', seed: 1 }), c = r.playerEntry.car; let at = 0, side = 0; for (let s = 0; s < track.L && !side; s += 7) for (const d of [-11, 11]) { const p = track.worldAt(s, d); if (track.surface(p.x, p.z, -1, {}).type === SURF.GRAVEL) { at = s; side = d; break; } }
  c.place(at, side, 0, 0); c.ctl.throttle = 1; c.ctl.brake = 0; let v = 0; for (let i = 0; i < 120 * 3; i++) { c.step(DT); if (c.wheels.filter((w) => w.surf.type === SURF.GRAVEL).length > 2) v = Math.max(v, c.speed); } assert.ok(v > 8, `${(v * 3.6).toFixed(0)} km/h`);
});

test('car states that no real car could have are dropped', () => {
  const good = { i: 0, flags: 0, gear: 3, lap: 2, gate: 1, warnings: 0, stops: 0, penalty: 0, x: 10, z: 20, yaw: 1, vx: 30, vz: 40, wy: 0.2, steer: 0.1, throttle: 1, brake: 0, progress: 5000, lapT: 30, fuel: 40, wear: 0.2, rpm: 7000 };
  const cars = (change, clock = 50) => readCars(writeCars([{ ...good, ...change }], 1, clock))?.cars.length ?? 'refused';
  assert.equal(cars({}), 1);
  for (const [k, v] of [['yaw', 3e38], ['wy', 3e38], ['vx', 1e6], ['x', Infinity], ['wear', -3e38], ['wear', 50], ['fuel', -1], ['gear', 127], ['progress', 3e38], ['rpm', NaN]]) assert.equal(cars({ [k]: v }), 0, `${k} ${v}`);
  for (const clock of [NaN, Infinity, -Infinity, 3e38]) assert.equal(cars({}, clock), 'refused', `clock ${clock}`);
  // The far end of what is allowed: 30 laps are 126 km, and the slowest race may take well over an hour.
  assert.equal(cars({ progress: 130e3, lapT: 900, fuel: 0, wear: 1, gear: -1 }, 9000), 1);
});

test('an angle of any size is brought back into one turn', () => {
  for (const a of [0, 3, -3, 7, -100.5, 1e6, 3e38, -3e38]) { const w = wrapAngle(a); assert.ok(Math.abs(w) <= Math.PI + 1e-9, String(a)); if (Math.abs(a) < 1e6) assert.ok(Math.abs(Math.sin(w) - Math.sin(a)) < 1e-6, String(a)); }
});

test('names and settings of the wrong kind do no harm', () => {
  const odd = { toString: 1, valueOf: 1 };
  assert.equal(cleanName(odd), 'Driver'); assert.equal(cleanName([1]), 'Driver'); assert.equal(cleanSettings({ laps: odd, max: [9] }).laps, 3); assert.ok(cleanCar({ num: odd, a: odd }).num >= 1);
});

test('the number of resets survives the way to another computer and back', () => {
  const mk = () => new Race(track, { mode: 'race', laps: 2, net: true, goAt: 1, grid: grid(2, () => true).map((g) => ({ ...g })) }), a = mk(), b = mk(); for (const r of [a, b]) for (let i = 0; i < 240; i++) r.step(DT);
  for (const n of [0, 1, 2]) { a.entries[0].remote = null; a.entries[0].resets = n; b.release(b.entries[0]); a.step(DT); applyCars(b, readCars(packCars(a, 1))); assert.equal(b.entries[0].resets, n); assert.equal(b.entries[0].invalid, false); }
});
