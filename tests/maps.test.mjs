import test from 'node:test';
import assert from 'node:assert/strict';
import { Track, SURF, outline } from '../src/sim/track.js';
import { CIRCUITS, LANDS, circuitById } from '../src/sim/circuit.js';
import { Race, DT } from '../src/sim/race.js';
import { CHOICES, ROOM_DEFAULTS, cleanSettings, lapsFor, readCars } from '../src/net/protocol.js';
import { packCars, applyCars } from '../src/net/cars.js';
import { mapCards } from '../src/ui/maps.js';

const all = CIRCUITS.map((c) => [c, new Track(c)]);

test('there are twelve different maps, and rooms know all of them', () => {
  assert.equal(CIRCUITS.length, 12); for (const k of ['id', 'name', 'about', 'theme']) assert.equal(new Set(CIRCUITS.map((c) => c[k])).size, 12, k); assert.deepEqual(CHOICES.track, [...CIRCUITS.map((c) => c.id), 'random']);
  assert.ok(CIRCUITS.every((c) => LANDS[c.theme])); assert.equal(circuitById('nonsense').id, 'kestrel'); assert.ok(CIRCUITS.every((c) => outline(c).length > 100));
});

test('every map has a picture to choose it by', () => {
  const html = mapCards({ on: 'sepang' }); assert.equal(html.match(/<path d="M/g).length, CIRCUITS.length); assert.ok(!/NaN|undefined/.test(html));
});

for (const [c, T] of all) test(`${c.name}: the course closes, has room for the pits and does not run into itself`, () => {
  assert.ok(Math.abs(T.L / 1000 - c.km) < 0.06, `${T.L} m`); assert.ok(Math.abs(T.idealLap - c.par) < 0.3, `ideal lap ${T.idealLap.toFixed(1)} s, noted ${c.par}`);
  const a = T.worldAt(0, 0), z = T.worldAt(T.L - 0.01, 0); assert.ok(Math.hypot(a.x - z.x, a.z - z.z) < 1); assert.ok(Math.max(...T.grade.map(Math.abs)) < 0.09, 'no steeper than 9%');
  // Between any two parts of the circuit there is room for the barriers of both.
  for (let i = 0; i < T.n; i += 8) for (let j = i + 200; j < T.n; j += 8) if (T.n - (j - i) > 200) { const need = Math.max(T.barL[i], T.barR[i]) + Math.max(T.barL[j], T.barR[j]); assert.ok(Math.hypot(T.px[i] - T.px[j], T.pz[i] - T.pz[j]) > need + 10, `${i} m and ${j} m`); }
  // The pit lane, the grid and the queue for qualifying are on the straight.
  const P = T.def.pit; for (let s = P.from; s < P.to; s += 10) assert.ok(Math.abs(T.sample(T.k, (s + T.L) % T.L)) < 0.0015, `straight at ${s} m`); assert.ok(T.pit.boxes.every((b) => T.linS(b) > P.laneFrom + 10));
  for (let s = 0; s < T.L; s += 90) { const p = T.worldAt(s, 0); assert.equal(T.surface(p.x, p.z, -1, {}).type, SURF.ROAD); }
  if (c.sea) for (let i = 0; i < T.n; i += 5) assert.ok(T.py[i] > c.sea.level + 1, 'the road stays dry');
});

for (const [c, T] of all) test(`${c.name}: six bots get round, one of them with a pit stop`, () => {
  const r = new Race(T, { mode: 'race', laps: 3, seed: 3, net: true, goAt: 2, grid: Array.from({ length: 6 }, (_, i) => ({ name: `C${i}`, code: `C${i}`, num: i + 1, level: ['rookie', 'amateur', 'pro', 'elite'][i % 4] })) }); r.entries[2].stopLaps = [1]; let k = 0; // someone who is pushed past the entry comes in a lap later
  while (!r.entries.every((e) => e.done) && k++ < 120 * 600) { r.step(DT); r.drain(); }
  assert.ok(r.entries.every((e) => e.done), 'all home'); assert.equal(r.entries[2].stops, 1, 'one stop'); assert.ok(r.entries.every((e) => e.laps.every((l) => l.t > c.par * 0.95 && l.t < c.par * 1.75)), r.entries.map((e) => e.laps.map((l) => l.t.toFixed(0))).join(' '));
});

test('qualifying starts behind the line on every map, also where the straight is short', () => {
  for (const [c, T] of all) {
    const r = new Race(T, { mode: 'qualify', seed: 2, net: true, clock: -2, grid: Array.from({ length: 24 }, (_, i) => ({ name: `C${i}`, code: 'C', num: i + 1, release: 6, level: 'pro' })) }); while (r.clock < 6.05) { r.step(DT); r.drain(); }
    const at = r.entries.map((e) => -e.progress); assert.ok(at[0] > 100 && at.every((d, i) => !i || d - at[i - 1] > 7), c.name); assert.ok(r.entries.every((e) => Math.abs(e.car.proj.d) < T.hw[e.car.proj.i]), `${c.name}: on the road`); assert.ok(r.entries.every((e) => e.car.speed > 15), c.name);
  }
});

const T = all.find(([c]) => c.id === 'maple')[1], names = (n) => Array.from({ length: n }, (_, i) => ({ name: `C${i}`, code: `C${i}`, num: i + 1, bot: i > 0, player: i === 0 }));
test('the car of a player who is away stands still as a ghost, and drives on from there', () => {
  const r = new Race(T, { mode: 'race', laps: 2, seed: 4, net: true, goAt: 2, grid: names(4) }), [me] = r.entries; r.autopilot(me); let hits = 0; const run = (s) => { for (let i = 0; i < s * 120; i++) { r.step(DT); for (const e of r.drain()) if (e.type === 'hit' && (e.car === me.car || e.other === me.car)) hits++; } };
  run(30); const lap = me.lap, moved = me.progress; r.park(me); assert.equal(me.driver, null); run(1); const { x, z } = me.car, { lapT } = me; assert.ok(me.car.out, 'nobody can hit it'); assert.equal(me.car.speed, 0); hits = 0; run(60); assert.deepEqual([me.car.x, me.car.z, me.lap], [x, z, lap]); assert.equal(hits, 0); assert.ok(Math.abs(me.progress - moved) < 1); assert.ok(me.lapT > lapT + 59, 'the clock goes on');
  r.take(me, false); r.step(DT); assert.ok(Math.hypot(me.car.x - x, me.car.z - z) < 0.5); assert.ok(me.car.out, 'a ghost for a moment longer'); r.autopilot(me); run(4); assert.ok(!me.car.out, 'solid again'); run(400); assert.ok(me.done); assert.equal(me.laps.length, 2);
});

test('after a reload the car waits too, however fast it was when the last word came', () => {
  const opt = { mode: 'race', laps: 2, seed: 4, net: true, goAt: 2 }, r = new Race(T, { ...opt, grid: names(2) }), [me] = r.entries; r.autopilot(me); while (r.clock < 30) { r.step(DT); r.drain(); } const word = packCars(r, 1); assert.ok(me.car.speed > 30);
  const q = new Race(T, { ...opt, clock: 75, grid: names(2).map((g) => ({ ...g, away: true })) }), [e] = q.entries; applyCars(q, readCars(word)); q.take(e, false); assert.ok(e.car.speed < 0.01); assert.ok(Math.hypot(e.car.x - me.car.x, e.car.z - me.car.z) < 0.1); assert.ok(Math.abs(e.progress - me.progress) < 0.5, `${e.progress} and ${me.progress}`); assert.equal(e.lap, me.lap); for (let i = 0; i < 120 * 3; i++) { Object.assign(e.car.ctl, { throttle: 0, brake: 1, handbrake: 0 }); q.step(DT); } assert.ok(Math.hypot(e.car.x - me.car.x, e.car.z - me.car.z) < 0.5);
});

test('someone who left before the start of qualifying or the race is picked up where they stand', () => {
  for (const mode of ['qualify', 'race']) { const r = new Race(T, { mode, laps: 1, seed: 4, net: true, clock: -2, goAt: 3, grid: names(3).map((g) => ({ ...g, release: 4 })) }), [me] = r.entries; r.autopilot(me); r.park(me); while (r.clock < 20) { r.step(DT); r.drain(); } assert.ok(me.car.out && me.car.speed < 0.01, mode); assert.ok(me.progress < 0, mode); r.take(me, false); r.autopilot(me); let k = 0; while (!me.done && k++ < 120 * 200) { r.step(DT); r.drain(); } assert.ok(me.done, mode); }
});

test('practice goes on until it is ended, without penalties, and the quickest lap is first', () => {
  const r = new Race(T, { mode: 'qualify', warm: 5, seed: 4, net: true, clock: -2, grid: names(2).map((g) => ({ ...g, release: 4 })) }), [me, other] = r.entries; for (const e of r.entries) r.autopilot(e); while (r.clock < 5 * 60 + 4) { r.step(DT); r.drain(); }
  for (const e of r.entries) assert.ok(!e.done && e.laps.length >= 2 && e.penalty === 0 && e.car.fuel > 0.5, `${e.laps.length} laps, ${e.car.fuel} l`);
  me.best = 80; other.best = 79; r.rank(); assert.deepEqual([other.pos, me.pos], [1, 2]); me.best = 78; r.rank(); assert.deepEqual([other.pos, me.pos], [2, 1]);
});

test('Sepang is laid out like the real circuit, and Chinese New Year is a choice of its own', () => {
  const [c, S] = all.find(([q]) => q.id === 'sepang'); assert.ok(Math.abs(S.L - 5543) < 60, `${S.L} m, the real one has 5543`); let turned = 0; for (let i = 0; i < S.n; i++) turned += S.k[i] * S.ds; assert.ok(Math.abs(Math.abs(turned) - 2 * Math.PI) < 0.1); assert.ok(c.fest); assert.deepEqual(CIRCUITS.filter((q) => q.fest).map((q) => q.id), ['sepang', 'marina']);
  assert.equal(ROOM_DEFAULTS.cny, 0, 'off until someone wants it'); for (const [given, kept] of [[1, 1], [0, 0], [7, 1], ['yes', 0], [undefined, 0]]) assert.equal(cleanSettings({ track: 'sepang', cny: given }).cny, kept, String(given));
});

test('Marina Bay is laid out like the real circuit, runs anticlockwise and is always dark', () => {
  const [c, S] = all.find(([q]) => q.id === 'marina'); assert.ok(Math.abs(S.L - 4927) < 60, `${S.L} m, the real one has 4927`); let turned = 0; for (let i = 0; i < S.n; i++) turned += S.k[i] * S.ds; assert.ok(Math.abs(turned - 2 * Math.PI) < 0.1); assert.ok(c.night && c.street);
  assert.ok(S.terrainHeight(120, 330) < c.sea.level - 3, 'water in the bay'); for (let i = 0; i < S.n; i += 10) assert.ok(S.wildHeight(S.px[i], S.pz[i]).h > c.sea.level + 1, `the road is dry at ${i}`); assert.equal(circuitById('starling').id, 'kestrel', 'a saved choice of the map that is gone');
});

test('no grandstand reaches onto the road', () => {
  const mod = (a, n) => ((a % n) + n) % n;
  for (const [c, T] of all) for (const [s, side, L, rows, gap = 7] of c.stands ?? []) { const i = Math.floor(mod(s, T.L) / T.ds) % T.n, bar = side > 0 ? T.barL[i] : T.barR[i], o = T.worldAt(mod(s, T.L), 0); for (let a = -L / 2 - 1; a <= L / 2 + 1; a += 4) for (const q of [-0.8, rows / 2, rows * 0.95 + 3]) { const d = side * (bar + gap + q), p = {}; T.project(o.x + Math.cos(o.yaw) * d + Math.sin(o.yaw) * a, o.z - Math.sin(o.yaw) * d + Math.cos(o.yaw) * a, -1, p); assert.ok(Math.abs(p.d) > (p.d > 0 ? T.barL[p.i] : T.barR[p.i]) + 0.5, `${c.id}, the stand at ${s}`); } }
});

test('a race by distance: whole laps, rounded up, on every map', () => {
  for (const [c, T] of all) { assert.ok(Math.abs(c.len - T.L) < 1, `${c.id}: ${c.len} is written down, ${T.L} is real`); assert.ok(Math.abs(c.km - T.L / 1000) < 0.07, c.id); const n = lapsFor({ by: 'km', dist: 15, laps: 9 }, c.id); assert.ok(n * T.L >= 15000 && (n - 1) * T.L < 15000, `${c.id}: ${n} laps`); assert.equal(lapsFor({ by: 'laps', dist: 15, laps: 9 }, c.id), 9); }
  assert.equal(lapsFor({ by: 'km', dist: 100 }, 'cinder'), 28); assert.equal(lapsFor({ by: 'km', dist: 3 }, 'sepang'), 1);
  assert.equal(ROOM_DEFAULTS.dist, 15); for (const [given, kept] of [[0, 3], [250, 100], ['42', 42], ['x', 15]]) assert.equal(cleanSettings({ by: 'km', dist: given }).dist, kept); assert.equal(cleanSettings({ by: 'miles' }).by, 'laps');
});
