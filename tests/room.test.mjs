import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomCore } from '../server/room.js';
import { VERSION, writeCars } from '../src/net/protocol.js';

/** A room with a clock we can turn, and players who only listen. */
function open(settings = {}) {
  const box = new Map(), io = { t: 1e6, now: () => io.t, random: () => 0.5, send: (id, m) => { (box.get(id) ?? box.set(id, []).get(id)).push(m); }, close: (id, code) => io.send(id, { closed: code }), save: (d) => { io.saved = JSON.stringify(d); } };
  const room = RoomCore.create(io, 'ABC234', settings);
  const join = (name, token = `token-${name}`) => { const r = room.join({ t: 'hello', v: VERSION, token, name, car: {} }); if (r.id) room.welcome(r.id); return r.id ?? r; };
  const last = (id, t) => box.get(id)?.filter((m) => m.t === t).at(-1);
  const wait = (s, ...ids) => { for (let k = 0; k < s; k++) { io.t += 1000; for (const id of ids) room.message(id, { t: 'ping', c: 0 }); } };
  return { room, io, box, join, last, wait };
}
const state = (n, idx, progress = 0) => writeCars(idx.map((i) => ({ i, flags: 0, gear: 1, lap: 1, gate: 0, warnings: 0, stops: 0, penalty: 0, x: 0, z: 0, yaw: 0, vx: 0, vz: 0, wy: 0, steer: 0, throttle: 0, brake: 0, progress, lapT: 0, fuel: 10, wear: 0, rpm: 3000 })), n, 5);
const S = (r) => r.room.data.session, idx = (r, id) => S(r).entries.findIndex((e) => e.id === id);
/** Report a finished lap for every car, `order` giving the times. */
const finish = (r, times) => { for (const [id, time] of times) { const i = idx(r, id), by = r.room.runners[i], n = S(r).n; r.room.message(by, { t: 'lap', n, i, time, ok: true }); r.room.message(by, { t: 'done', n, i, time, pen: 0, stops: 0 }); } };

test('the first player is the host, and only the host can change the room', () => {
  const r = open({ max: 6 }), a = r.join('Ana'), b = r.join('Ben');
  r.room.message(b, { t: 'set', settings: { laps: 9 } }); r.room.message(b, { t: 'bot', n: 2 }); r.room.message(b, { t: 'start' }); r.room.message(b, { t: 'kick', id: a });
  assert.equal(r.room.data.settings.laps, 3); assert.equal(r.room.data.seats.length, 2); assert.equal(r.room.phase, 'lobby');
  r.room.message(a, { t: 'set', settings: { laps: 9, weather: 'rain' } }); assert.equal(r.last(b, 'room').room.settings.laps, 9);
  assert.ok(!JSON.stringify(r.last(b, 'room')).includes('token-'), 'secrets stay on the server');
});

test('players and bots share the places in a room', () => {
  const r = open({ max: 4 }), a = r.join('Ana'); r.room.message(a, { t: 'bot', n: 24 }); assert.equal(r.room.data.seats.length, 4);
  assert.deepEqual(r.join('Ben'), { error: 4003 }); const bot = r.room.data.seats.find((s) => s.bot); r.room.message(a, { t: 'kick', id: bot.id }); assert.ok(r.join('Ben') > 0);
  assert.equal(new Set(r.room.data.seats.filter((s) => s.bot).map((s) => s.rid)).size, 2, 'every bot is someone else');
  r.room.message(a, { t: 'set', settings: { max: 2 } }); assert.equal(r.room.data.settings.max, 4, 'nobody is thrown out by making the room smaller');
});

test('qualifying decides the grid, then the race runs until the last car is home', () => {
  const r = open({ max: 4, laps: 1 }), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'bot', n: 1 }); const bot = r.room.data.seats.find((s) => s.bot).id;
  r.room.message(a, { t: 'start' }); assert.equal(r.room.phase, 'qualify'); assert.deepEqual(S(r).entries.map((e) => e.id), [a, b, bot], 'players are in front');
  assert.deepEqual(r.room.runners, [a, b, a], 'the host drives the bots');
  finish(r, [[a, 101], [b, 99]]); assert.equal(r.room.phase, 'qualify', 'waits for everyone'); finish(r, [[bot, 100]]);
  assert.equal(r.room.phase, 'race'); assert.deepEqual(S(r).entries.map((e) => e.id), [b, bot, a]); assert.equal(S(r).quali[0].time, 99);
  r.io.t = S(r).base + S(r).goAt * 1000 + 100e3; finish(r, [[b, 100]]); assert.equal(r.room.phase, 'race'); assert.equal(r.last(a, 'results'), undefined, 'no leaderboard yet');
  r.io.t += 5e3; finish(r, [[a, 105]]); assert.equal(r.room.phase, 'race'); r.io.t += 30e3; finish(r, [[bot, 135]]);
  assert.equal(r.room.phase, 'lobby'); assert.deepEqual(r.last(a, 'results').results.rows.map((q) => [q.id, q.done]), [[b, true], [a, true], [bot, true]]);
  r.room.message(a, { t: 'start' }); assert.equal(r.room.phase, 'qualify', 'and again');
});

test('a claimed race time that does not fit the clock is corrected', () => {
  const r = open({ laps: 1 }), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'start' }); finish(r, [[a, 101], [b, 99]]); r.io.t = S(r).base + S(r).goAt * 1000 + 100e3;
  finish(r, [[a, 100], [b, 50]]); assert.deepEqual(r.last(a, 'results').results.rows.map((q) => Math.round(q.time)), [100, 100]);
});

test('car states are passed on only from the browser that drives those cars', () => {
  const r = open(), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'start' }); const n = S(r).n, got = () => r.box.get(b).filter((m) => m instanceof ArrayBuffer).length;
  r.room.binary(a, state(n, [0])); assert.equal(got(), 1); r.room.binary(a, state(n, [1])); r.room.binary(a, state(n + 1, [0])); r.room.binary(a, new ArrayBuffer(3)); assert.equal(got(), 1);
});

test('when someone drops out, another browser drives their car until they are back', () => {
  const r = open(), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'bot', n: 1 }); r.room.message(a, { t: 'start' });
  r.room.drop(a); assert.deepEqual(r.room.runners, [b, b, b]); assert.deepEqual(r.last(b, 'run').r, [b, b, b]);
  r.room.binary(b, state(S(r).n, [0, 1, 2])); r.box.set(a, []); assert.equal(r.join('Ana'), a, 'same seat'); assert.deepEqual(r.room.runners, [a, b, a]);
  assert.deepEqual(r.box.get(a).map((m) => (m instanceof ArrayBuffer ? 'cars' : m.t)).filter((t) => t !== 'room'), ['welcome', 'session', 'cars', 'run', 'run']); assert.equal(r.room.data.host, a);
  r.room.message(a, { t: 'away', on: true }); assert.deepEqual(r.room.runners, [b, b, b], 'a hidden tab hands over too');
});

test('a browser that goes silent or stops driving does not hold up the race', () => {
  const r = open(), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'start' }); r.io.t = S(r).base; const drive = (id, s) => { for (let k = 0; k < s; k++) { r.io.t += 1000; r.room.binary(id, state(S(r).n, r.room.runners.flatMap((v, i) => (v === id ? [i] : [])))); } };
  r.room.message(a, { t: 'ping', c: 0 }); drive(b, 6); assert.ok(r.room.seat(a).away, 'connected but not driving'); assert.deepEqual(r.room.runners, [b, b]);
  r.room.message(a, { t: 'away', on: false }); assert.deepEqual(r.room.runners, [a, b], 'and back');
  drive(b, 3); assert.equal(r.room.seat(a).away, false); drive(b, 160); assert.equal(r.room.seat(a).online, false, 'no word at all'); assert.equal(r.box.get(a).at(-1).closed, 4010); assert.ok(r.room.seat(b).online);
});

test('a player in a hidden tab keeps the place in the lobby', () => {
  const r = open(), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'away', on: true }); r.wait(120, b); assert.ok(r.room.seat(a).online); assert.equal(r.room.data.host, a);
});

test('someone who leaves is out, and does not hold up the race', () => {
  const r = open({ laps: 1 }), a = r.join('Ana'), b = r.join('Ben'), c = r.join('Cho'); r.room.message(a, { t: 'start' }); finish(r, [[a, 101], [b, 99], [c, 103]]);
  r.room.message(a, { t: 'leave' }); assert.equal(r.room.data.host, b, 'the host role moves on'); assert.equal(r.last(b, 'gone').i, idx(r, a));
  r.io.t = S(r).base + S(r).goAt * 1000 + 100e3; finish(r, [[b, 100], [c, 101]]); const rows = r.last(b, 'results').results.rows; assert.deepEqual(rows.map((q) => q.done), [true, true, false]); assert.equal(rows[2].name, 'Ana');
});

test('the host can end a session early', () => {
  const r = open(), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'start' }); finish(r, [[b, 99]]); r.room.message(b, { t: 'stop' }); assert.equal(r.room.phase, 'qualify');
  r.room.message(a, { t: 'stop' }); assert.equal(r.room.phase, 'race'); assert.equal(S(r).entries[0].id, b);
  r.room.binary(a, state(S(r).n, [idx(r, a)], 900)); r.room.binary(b, state(S(r).n, [idx(r, b)], 700)); r.room.message(a, { t: 'stop' });
  assert.deepEqual(r.last(b, 'results').results.rows.map((q) => [q.id, q.done]), [[a, false], [b, false]], 'by distance');
});

test('a slow qualifying lap runs out of time', () => {
  const r = open(), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'start' }); finish(r, [[b, 99]]); r.wait(200, a, b); assert.equal(r.room.phase, 'qualify'); r.wait(80, a, b); assert.equal(r.room.phase, 'race'); assert.equal(S(r).entries[0].id, b);
});

test('an absent host is replaced, and empty seats are cleared in the lobby', () => {
  const r = open(), a = r.join('Ana'), b = r.join('Ben'); r.room.drop(a); r.wait(10, b); assert.equal(r.room.data.host, a); r.wait(10, b); assert.equal(r.room.data.host, b); r.wait(30, b); assert.equal(r.room.seat(a), undefined);
});

test('a removed player cannot come back in, and one cannot start alone', () => {
  const r = open(), a = r.join('Ana'); r.room.message(a, { t: 'start' }); assert.equal(r.room.phase, 'lobby'); assert.ok(r.last(a, 'note'));
  const b = r.join('Ben'); r.room.message(a, { t: 'kick', id: b }); assert.deepEqual(r.join('Ben'), { error: 4005 });
});

test('a stored room picks up where it was', () => {
  const r = open(), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'start' }); const again = new RoomCore(r.io, JSON.parse(r.io.saved)); assert.equal(again.phase, 'qualify'); assert.deepEqual(again.runners, [a, b]);
});

test('two people with the same name can be told apart', () => { const r = open(); r.join('Ana', 'token-one'); r.join('Ana', 'token-two'); assert.deepEqual(r.room.data.seats.map((s) => s.name), ['Ana', 'Ana 2']); });

test('a room holds up to 24, bots are numbered and each has its own level', () => {
  const r = open({ max: 99, level: 'rookie' }), a = r.join('Ana'), b = r.join('Ben'); assert.equal(r.room.data.settings.max, 24); r.room.message(a, { t: 'bot', n: 1 }); r.room.message(a, { t: 'bot', n: 1, level: 'elite' }); r.room.message(a, { t: 'bot', n: 24 });
  const bots = () => r.room.data.seats.filter((s) => s.bot); assert.equal(r.room.data.seats.length, 24); assert.equal(new Set(bots().map((s) => s.rid)).size, 22); assert.deepEqual(bots().slice(0, 3).map((s) => s.level), ['rookie', 'elite', 'rookie']);
  r.room.message(a, { t: 'level', id: bots()[2].id, level: 'pro' }); r.room.message(b, { t: 'level', id: bots()[0].id, level: 'elite' }); r.room.message(a, { t: 'level', id: bots()[0].id, level: 'godlike' }); assert.deepEqual(bots().slice(0, 3).map((s) => s.level), ['rookie', 'elite', 'pro']);
  r.room.message(a, { t: 'kick', id: bots()[0].id }); r.room.message(a, { t: 'start' }); assert.deepEqual(S(r).entries.map((e) => e.no).slice(0, 5), [0, 0, 1, 2, 3]); assert.deepEqual(S(r).entries.slice(2, 4).map((e) => e.level), ['elite', 'pro']);
});

/** Through qualifying to the starting grid. */
const toGrid = (r, ids) => { r.room.message(ids[0], { t: 'start' }); finish(r, ids.map((id, k) => [id, 99 + k])); };

test('the host can skip the wait on the grid', () => {
  const r = open(), a = r.join('Ana'), b = r.join('Ben'); toGrid(r, [a, b]); const at = S(r).base; r.io.t += 2000; r.room.message(a, { t: 'skip' }); assert.ok(S(r).base < at - 5000); assert.equal(r.last(b, 'base').base, S(r).base);
  const now = S(r).base; r.io.t += 100; r.room.message(a, { t: 'skip' }); assert.equal(S(r).base, now, 'only once');
});

test('without the host, more than half of the players must agree to skip', () => {
  const r = open(), a = r.join('Ana'), b = r.join('Ben'), c = r.join('Cho'), d = r.join('Dee'); toGrid(r, [a, b, c, d]); const at = S(r).base, watcher = r.join('Fay');
  r.room.message(b, { t: 'skip' }); r.room.message(b, { t: 'skip' }); assert.equal(S(r).base, at); assert.deepEqual([r.last(a, 'votes').have, r.last(a, 'votes').need], [1, 3], 'one vote each');
  r.room.message(watcher, { t: 'skip' }); r.room.message(c, { t: 'skip' }); assert.equal(S(r).base, at, 'two of four is not a majority, and watchers do not count'); r.room.message(d, { t: 'skip' }); assert.ok(S(r).base < at);
});

test('after the winner the others have the time the host set, then they are out', () => {
  const r = open({ laps: 1, limit: 1 }), a = r.join('Ana'), b = r.join('Ben'), c = r.join('Cho'); assert.equal(r.room.data.settings.limit, 3, 'three minutes at least'); r.room.message(a, { t: 'set', settings: { limit: 11 } }); assert.equal(r.room.data.settings.limit, 10); r.room.message(a, { t: 'set', settings: { limit: 4 } });
  const drive = (s) => { for (let k = 0; k < s; k++) { r.io.t += 1000; for (const id of [a, b, c]) if (S(r)) r.room.binary(id, state(S(r).n, [idx(r, id)], id * 10)); } };
  toGrid(r, [a, b, c]); drive(120); assert.equal(S(r).endAt, undefined, 'no countdown before the winner'); finish(r, [[b, 100]]); assert.equal(S(r).endAt, r.io.t + 240e3); assert.equal(r.last(a, 'end').at, S(r).endAt);
  drive(60); finish(r, [[c, 160]]); assert.equal(r.room.phase, 'race'); drive(175); assert.equal(r.room.phase, 'race'); drive(8); assert.equal(r.room.phase, 'lobby');
  assert.deepEqual(r.last(b, 'results').results.rows.map((q) => [q.id, q.done]), [[b, true], [c, true], [a, false]]);
});

test('nobody can finish a race before they could have driven it', () => {
  const r = open({ laps: 3 }), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'start' }); finish(r, [[a, 101], [b, 99]]); assert.equal(r.room.phase, 'race');
  const cheat = () => r.room.message(b, { t: 'done', n: S(r).n, i: idx(r, b), time: 5, pen: 0 });
  cheat(); assert.equal(S(r).entries[idx(r, b)].done, false, 'on the grid'); r.io.t = S(r).base + S(r).goAt * 1000 + 100e3; cheat(); assert.equal(S(r).entries[idx(r, b)].done, false, 'after one lap'); assert.equal(S(r).endAt, undefined);
  r.io.t += 200e3; finish(r, [[b, 300]]); assert.equal(S(r).entries[idx(r, b)].done, true, 'a real finish counts');
});

test('a car state from the future is not passed on', () => {
  const r = open(), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'start' }); const n = S(r).n, got = () => r.box.get(b).filter((m) => m instanceof ArrayBuffer).length;
  const at = (clock) => { const buf = state(n, [0]); new DataView(buf).setFloat32(4, clock, true); r.room.binary(a, buf); };
  at(5000); at(NaN); assert.equal(got(), 0); at(2); assert.equal(got(), 1);
});

test('a token that is not text is refused', () => { const r = open(); assert.deepEqual(r.room.join({ v: VERSION, token: { toString: 1 }, name: 'X' }), { error: 4004 }); });
