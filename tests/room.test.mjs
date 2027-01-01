import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomCore, table } from '../server/room.js';
import { VERSION, writeCars } from '../src/net/protocol.js';

/** A room with a clock we can turn, and players who only listen. No practice unless the test asks for it. */
function open(settings = {}) {
  const box = new Map(), io = { t: 1e6, now: () => io.t, random: () => 0.5, send: (id, m) => { (box.get(id) ?? box.set(id, []).get(id)).push(m); }, close: (id, code) => io.send(id, { closed: code }), save: (d) => { io.saved = JSON.stringify(d); } };
  const room = RoomCore.create(io, 'ABC234', { warmup: 0, ...settings });
  const join = (name, token = `token-${name}`) => { const r = room.join({ t: 'hello', v: VERSION, token, name, car: {} }); if (r.id) { room.welcome(r.id); load(r.id, 'kestrel'); } return r.id ?? r; };
  const load = (id, track) => room.message(id, { t: 'loaded', track }); // the browser has this map ready
  const last = (id, t) => box.get(id)?.filter((m) => m.t === t).at(-1);
  const wait = (s, ...ids) => { for (let k = 0; k < s; k++) { io.t += 1000; for (const id of ids) room.message(id, { t: 'ping', c: 0 }); } };
  return { room, io, box, join, last, wait, load };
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

test('a host who turns the cheering off has the last word', () => {
  const r = open({ laps: 1 }), a = r.join('Ana'), b = r.join('Ben'), fans = () => r.room.data.settings.fans; assert.equal(fans(), 1, 'on unless someone minds');
  r.room.message(b, { t: 'set', settings: { fans: 0 } }); assert.equal(fans(), 1, 'a guest cannot turn it off for the others');
  r.room.message(a, { t: 'set', settings: { fans: 0 } }); assert.equal(r.last(b, 'room').room.settings.fans, 0, 'everyone hears about it'); r.room.message(b, { t: 'set', settings: { fans: 1 } }); assert.equal(fans(), 0, 'and no guest can turn it on again');
  r.room.message(a, { t: 'start' }); for (const id of [a, b]) r.room.message(id, { t: 'set', settings: { fans: 1 } }); assert.equal(fans(), 0, 'nobody can during the race, not even the host');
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

test('when someone drops out, nobody drives their car until they are back; another browser takes the bots', () => {
  const r = open(), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'bot', n: 1 }); r.room.message(a, { t: 'start' }); r.room.binary(a, state(S(r).n, [0, 2], 400));
  r.room.drop(a); assert.deepEqual(r.room.runners, [0, b, b]); assert.deepEqual(r.last(b, 'run').r, [0, b, b]);
  r.room.binary(b, state(S(r).n, [0])); assert.equal(r.box.get(a).filter((m) => m instanceof ArrayBuffer).length, 0, 'nobody else may move it');
  r.room.binary(b, state(S(r).n, [1, 2])); r.box.set(a, []); assert.equal(r.join('Ana'), a, 'same seat'); assert.deepEqual(r.room.runners, [a, b, a]);
  assert.deepEqual(r.box.get(a).map((m) => (m instanceof ArrayBuffer ? 'cars' : m.t)).filter((t) => t !== 'room'), ['welcome', 'session', 'cars', 'cars', 'run', 'run'], 'also where their own car was'); assert.equal(r.room.data.host, a);
  r.room.message(a, { t: 'away', on: true }); assert.deepEqual(r.room.runners, [0, b, b], 'the same with a hidden tab');
});

test('a browser that goes silent or stops driving does not hold up the race', () => {
  const r = open(), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'start' }); r.io.t = S(r).base; const drive = (id, s) => { for (let k = 0; k < s; k++) { r.io.t += 1000; r.room.binary(id, state(S(r).n, r.room.runners.flatMap((v, i) => (v === id ? [i] : [])))); } };
  r.room.message(a, { t: 'ping', c: 0 }); drive(b, 6); assert.ok(r.room.seat(a).away, 'connected but not driving'); assert.deepEqual(r.room.runners, [0, b]);
  r.room.message(a, { t: 'away', on: false }); assert.deepEqual(r.room.runners, [a, b], 'and back');
  drive(b, 3); assert.equal(r.room.seat(a).away, false); drive(b, 160); assert.equal(r.room.seat(a).online, false, 'no word at all'); assert.equal(r.box.get(a).at(-1).closed, 4010); assert.ok(r.room.seat(b).online);
});

test('a player in a hidden tab keeps the place in the lobby', () => {
  const r = open(), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'away', on: true }); r.wait(120, b); assert.ok(r.room.seat(a).online); assert.equal(r.room.data.host, a);
});

test('someone the host removes is out, and does not hold up the race', () => {
  const r = open({ laps: 1 }), a = r.join('Ana'), b = r.join('Ben'), c = r.join('Cho'); r.room.message(a, { t: 'start' }); finish(r, [[a, 101], [b, 99], [c, 103]]);
  r.room.message(a, { t: 'kick', id: c }); assert.equal(r.last(b, 'gone').i, idx(r, c));
  r.io.t = S(r).base + S(r).goAt * 1000 + 100e3; finish(r, [[b, 100], [a, 101]]); const rows = r.last(b, 'results').results.rows; assert.deepEqual(rows.map((q) => q.done), [true, true, false]); assert.equal(rows[2].name, 'Cho');
});

test('whoever leaves during a race can come back to the same car, and does not hold up the others for long', () => {
  const r = open({ laps: 1 }), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'start' }); finish(r, [[a, 101], [b, 99]]); const n = S(r).n;
  r.room.message(a, { t: 'leave' }); assert.equal(r.room.data.host, b, 'the host role moves on'); assert.deepEqual(r.room.runners, [b, 0]); assert.equal(r.room.info().players, 1); assert.equal(r.last(b, 'gone'), undefined);
  assert.equal(r.join('Ana'), a); assert.deepEqual(r.room.runners, [b, a]); assert.equal(S(r).n, n, 'still the same race'); r.room.drop(a);
  const home = S(r).base + S(r).goAt * 1000 + 100e3; r.io.t = home; r.room.message(b, { t: 'ping', c: 0 }); finish(r, [[b, 100]]); assert.equal(S(r).endAt, home + 30e3, 'half a minute to come back');
  r.join('Ana'); assert.equal(S(r).endAt, home + 180e3, 'back: the usual time counts again'); r.room.drop(a); r.wait(31, b); assert.equal(r.room.phase, 'lobby'); assert.deepEqual(r.last(b, 'results').results.rows.map((q) => q.done), [true, false]);
});

test('the host can end a session early', () => {
  const r = open(), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'start' }); finish(r, [[b, 99]]); r.room.message(b, { t: 'stop' }); assert.equal(r.room.phase, 'qualify');
  r.room.message(a, { t: 'stop' }); assert.equal(r.room.phase, 'race'); assert.equal(S(r).entries[0].id, b);
  r.room.binary(a, state(S(r).n, [idx(r, a)], 900)); r.room.binary(b, state(S(r).n, [idx(r, b)], 700)); r.room.message(a, { t: 'stop' });
  assert.deepEqual(r.last(b, 'results').results.rows.map((q) => [q.id, q.done]), [[a, false], [b, false]], 'by distance');
});

test('a slow qualifying lap runs out of time', () => {
  const r = open(), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'start' }); const drive = (s) => { for (let k = 0; k < s; k++) { r.io.t += 1000; if (S(r).kind === 'qualify') r.room.binary(a, state(S(r).n, [0])); r.room.message(b, { t: 'ping', c: 0 }); } }; finish(r, [[b, 99]]); drive(200); assert.equal(r.room.phase, 'qualify'); drive(80); assert.equal(r.room.phase, 'race'); assert.equal(S(r).entries[0].id, b);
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

// --- Practice, absent players, breaks, championship -------------------------------------------------

test('practice comes before qualifying, for people only, and the clock ends it', () => {
  assert.equal(RoomCore.create({ now: () => 0, save() {} }, 'ABC234', {}).data.settings.warmup, 3, 'three minutes unless the host wants something else');
  const r = open({ warmup: 2 }), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'bot', n: 2 }); r.room.message(a, { t: 'start' }); assert.equal(r.room.phase, 'warm'); assert.deepEqual(S(r).entries.map((e) => e.id), [a, b]);
  assert.equal(S(r).endAt - S(r).base, (6 + 2 * 60) * 1000, 'two minutes from the moment the cars are let go'); assert.equal(r.last(b, 'end').at, S(r).endAt, 'every browser can show the time that is left');
  finish(r, [[a, 95], [b, 97]]); assert.equal(r.room.phase, 'warm', 'nobody can finish practice'); assert.ok(S(r).entries.every((e) => !e.done && e.laps.length === 1));
  r.wait(126, a, b); assert.equal(r.room.phase, 'warm'); r.wait(4, a, b); assert.equal(r.room.phase, 'qualify', 'however slow somebody is'); assert.equal(S(r).entries.length, 4); assert.ok(S(r).entries.every((e) => !e.laps.length), 'practice counts for nothing');
  const q = open({ warmup: 99 }); assert.equal(q.room.data.settings.warmup, 30, 'half an hour at most'); const c = q.join('Cho'); q.join('Dee'); q.room.message(c, { t: 'start' }); q.room.message(c, { t: 'stop' }); assert.equal(q.room.phase, 'qualify', 'the host can end practice');
});

test('more than half of the players can start qualifying early', () => {
  const start = (n) => { const r = open({ warmup: 5 }), ids = ['Ana', 'Ben', 'Cho', 'Dee', 'Eva'].slice(0, n).map((q) => r.join(q)); r.room.message(ids[0], { t: 'bot', n: 2 }); r.room.message(ids[0], { t: 'start' }); assert.equal(r.room.phase, 'warm'); return { r, ids, yes: (i) => r.room.message(ids[i], { t: 'skip' }) }; };
  let { r, ids, yes } = start(4); yes(1); assert.deepEqual(r.last(ids[3], 'base').go, { ids: [ids[1]], by: 'Ben', have: 1, need: 3 }, 'everybody sees who asked, and how many it takes'); yes(1); assert.equal(S(r).go.have, 1, 'one vote each');
  yes(0); assert.equal(r.room.phase, 'warm', 'the host has one vote like everybody else'); yes(3); assert.equal(r.room.phase, 'qualify'); assert.equal(S(r).go, undefined);
  ({ r, ids, yes } = start(4)); yes(1); yes(2); r.room.message(ids[3], { t: 'leave' }); assert.equal(r.room.phase, 'qualify', 'two of three are enough once the fourth has left');
  const drive = (s, ...who) => { for (let k = 0; k < s && r.room.phase === 'warm'; k++) { for (const id of who) r.room.binary(id, state(S(r).n, [idx(r, id)])); r.wait(1, ...ids); } };
  ({ r, ids, yes } = start(2)); yes(0); r.room.drop(ids[1]); drive(20, ids[0]); assert.equal(r.room.phase, 'warm', 'a reload does not hand the decision to the others'); r.join('Ben'); drive(60, ...ids); assert.equal(S(r).go.have, 1); r.room.message(ids[1], { t: 'away', on: true }); drive(20, ids[0]); assert.equal(r.room.phase, 'warm', 'nor does a look at another tab'); drive(12, ids[0]); assert.equal(r.room.phase, 'qualify', 'but nobody is waited for forever');
  ({ r, ids, yes } = start(3)); yes(2); r.room.drop(ids[2]); r.wait(20, ids[0], ids[1]); assert.equal(S(r).go.have, 1); r.wait(12, ids[0], ids[1]); assert.equal(S(r).go, undefined, 'a vote leaves with the one who gave it'); assert.equal(r.room.phase, 'warm');
  ({ r, ids, yes } = start(1)); yes(0); assert.equal(r.room.phase, 'qualify', 'alone, one vote is all of them');
  ({ r, ids, yes } = start(2)); for (const id of ids) r.room.message(id, { t: 'pause', on: true }); assert.ok(S(r).paused); const left = S(r).endAt - S(r).paused; yes(0); yes(1); assert.equal(r.room.phase, 'warm', 'not during a break'); r.wait(400, ...ids); assert.equal(r.room.phase, 'warm', 'the clock stands still');
  for (const id of ids) r.room.message(id, { t: 'pause', on: false }); assert.ok(Math.abs(S(r).endAt - r.io.t - 3000 - left) < 50, 'and goes on where it was');
});

test('nobody starts before every browser has the map, but one that never gets it does not block the room', () => {
  const r = open({ track: 'mesa' }), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'start' }); assert.equal(r.room.phase, 'load'); assert.equal(r.last(b, 'room').room.stage.track, 'mesa');
  r.load(a, 'mesa'); assert.equal(r.room.phase, 'load'); r.load(b, 'mesa'); assert.equal(r.room.phase, 'qualify'); assert.equal(S(r).track, 'mesa');
  const q = open({ track: 'palma' }), c = q.join('Cho'), d = q.join('Dee'); q.room.message(c, { t: 'start' }); q.load(c, 'palma'); q.wait(20, c, d); assert.equal(q.room.phase, 'load'); q.wait(7, c, d); assert.equal(q.room.phase, 'qualify');
});

/** Race one map to its end. `times` in the order of `ids`. */
const raceMap = (r, ids, times, best = times) => {
  for (const id of ids) if (r.room.data.stage?.kind === 'load') r.load(id, r.room.data.stage.track); const at = r.room; assert.equal(at.phase, 'qualify'); finish(r, ids.map((id, k) => [id, 150 + k])); assert.equal(at.phase, 'race');
  ids.map((id, k) => [id, times[k], best[k]]).sort((x, y) => x[1] - y[1]).forEach(([id, t, lap]) => { r.io.t = S(r).base + (S(r).goAt + t) * 1000; const i = idx(r, id), n = S(r).n; r.room.message(id, { t: 'lap', n, i, time: lap, ok: true }); r.room.message(id, { t: 'done', n, i, time: t, pen: 0, stops: 0 }); });
};

test('a championship: points, standings, votes, the next map and the podium', () => {
  const r = open({ laps: 1, races: 3 }), a = r.join('Ana'), b = r.join('Ben'), c = r.join('Cho'), ids = [a, b, c], cup = () => r.last(a, 'room').room.cup; r.room.message(a, { t: 'start' });
  raceMap(r, ids, [100, 101, 102], [100, 101, 98]); assert.equal(r.room.phase, 'result'); const first = r.last(b, 'results').results; assert.deepEqual(first.rows.map((q) => [q.id, q.pts, q.fast]), [[a, 25, false], [b, 18, false], [c, 16, true]]); assert.deepEqual([first.no, first.of, first.track], [1, 3, 'kestrel']);
  r.room.message(b, { t: 'set', settings: { races: 9 } }); r.room.message(a, { t: 'set', settings: { races: 9 } }); r.room.message(a, { t: 'start' }); assert.equal(r.room.data.settings.races, 3, 'nothing can be changed on the way');
  r.wait(11, ...ids); assert.equal(r.room.phase, 'table'); assert.deepEqual(cup().rows.map((q) => [q.name, q.pts, q.wins, q.pods, q.fast]), [['Ana', 25, 1, 1, 0], ['Ben', 18, 0, 1, 0], ['Cho', 16, 0, 1, 1]]); r.wait(10, ...ids); assert.equal(r.room.phase, 'vote');
  r.room.message(a, { t: 'map', id: 'kestrel' }); assert.deepEqual(r.room.data.stage.picks, {}, 'not twice'); r.room.message(a, { t: 'map', id: 'mesa' }); r.room.message(b, { t: 'map', id: 'maple' }); r.room.message(b, { t: 'map', id: 'mesa' }); assert.equal(r.room.phase, 'vote'); r.room.message(c, { t: 'map', id: 'random' });
  r.wait(2, ...ids); assert.equal(r.room.phase, 'load', 'everyone has voted'); assert.equal(r.room.data.stage.track, 'mesa'); raceMap(r, ids, [105, 104, 103]); r.wait(20, ...ids); r.wait(26, ...ids); assert.equal(r.room.phase, 'load', 'no votes: a map by chance'); assert.ok(!['kestrel', 'mesa'].includes(r.room.data.stage.track));
  raceMap(r, ids, [202, 201, 200]); assert.equal(r.room.phase, 'result'); r.wait(11, ...ids); assert.equal(r.room.phase, 'podium', 'after the last map'); assert.equal(r.last(a, 'final'), undefined); r.wait(13, ...ids); assert.equal(r.room.phase, 'lobby');
  const { rows, races } = r.last(b, 'final').final; assert.equal(races, 3); assert.deepEqual(rows.map((q) => [q.pos, q.name, q.pts, q.wins, q.pods]), [[1, 'Cho', 68, 2, 3], [2, 'Ana', 55, 1, 3], [3, 'Ben', 54, 0, 3]]); assert.equal(r.room.data.cup, null); r.room.message(a, { t: 'start' }); assert.equal(r.room.phase, 'load', 'and again');
});

test('equal points: more wins count, then more second places', () => {
  const rows = { 1: { id: 1, pts: 30, places: [2, 2] }, 2: { id: 2, pts: 30, places: [1, 9] }, 3: { id: 3, pts: 30, places: [2, 3] }, 4: { id: 4, pts: 31, places: [5] } }; assert.deepEqual(table(rows).map((q) => q.id), [4, 2, 1, 3]);
});

test('the host can end a championship early, and what has been raced decides', () => {
  const r = open({ laps: 1, races: 5 }), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'start' }); r.room.message(b, { t: 'end' }); assert.equal(r.room.phase, 'qualify'); raceMap(r, [a, b], [101, 100]); r.wait(11, a, b); r.wait(10, a, b); r.wait(26, a, b); raceMapStart(r, [a, b]);
  r.room.message(a, { t: 'end' }); assert.equal(r.room.phase, 'podium', 'also in the middle of a race'); r.wait(13, a, b); assert.deepEqual(r.last(a, 'final').final.rows.map((q) => q.name), ['Ben', 'Ana']); assert.equal(r.last(a, 'final').final.races, 1);
  r.room.message(a, { t: 'start' }); for (const id of [a, b]) r.load(id, 'kestrel'); r.room.message(a, { t: 'end' }); assert.equal(r.room.phase, 'lobby', 'nothing raced, no podium');
});
const raceMapStart = (r, ids) => { for (const id of ids) r.load(id, r.room.data.stage.track); assert.equal(r.room.phase, 'qualify'); };

test('a break needs more than half of the players, and so does going on', () => {
  const r = open({ laps: 1 }), a = r.join('Ana'), b = r.join('Ben'), c = r.join('Cho'), ids = [a, b, c]; r.room.message(a, { t: 'start' }); const clock = () => ((S(r).paused ?? r.io.t) - S(r).base) / 1000, drive = (s) => { for (let k = 0; k < s; k++) { r.io.t += 1000; for (const id of ids) r.room.binary(id, state(S(r).n, [idx(r, id)])); } };
  drive(20); r.room.message(b, { t: 'pause', on: true }); r.room.message(b, { t: 'pause', on: true }); assert.ok(!S(r).paused); assert.deepEqual([r.last(a, 'base').ask.have, r.last(a, 'base').ask.need, r.last(a, 'base').ask.by], [1, 2, 'Ben'], 'one vote each');
  r.room.message(c, { t: 'pause', on: true }); assert.ok(S(r).paused); assert.equal(r.last(a, 'base').paused, S(r).paused); const at = clock(); r.wait(400, ...ids); assert.equal(r.room.phase, 'qualify', 'no time runs out'); assert.equal(clock(), at); assert.ok(ids.every((id) => !r.room.seat(id).away), 'and nobody counts as gone');
  r.room.message(a, { t: 'pause', on: false }); assert.ok(S(r).paused); r.room.message(b, { t: 'pause', on: false }); assert.equal(S(r).paused, null); r.io.t += 3000; assert.ok(Math.abs(clock() - at) < 1e-6, 'three seconds to get ready, then on from the same moment');
  r.room.message(c, { t: 'pause', on: true }); assert.equal(S(r).ask.have, 1); drive(32); assert.equal(S(r).ask, undefined, 'a vote that nobody joins is forgotten');
});

test('when someone leaves during a vote, it takes fewer votes', () => {
  const r = open({ laps: 1 }), a = r.join('Ana'), b = r.join('Ben'), c = r.join('Cho'), d = r.join('Dee'); r.room.message(a, { t: 'start' }); r.room.message(a, { t: 'pause', on: true }); r.room.message(b, { t: 'pause', on: true }); assert.ok(!S(r).paused, 'two of four is not more than half'); r.room.drop(d); assert.ok(S(r).paused, 'two of three is'); r.room.message(c, { t: 'leave' }); assert.ok(S(r).paused);
});

test('the time between two races can be paused too', () => {
  const r = open({ laps: 1, races: 2 }), a = r.join('Ana'), b = r.join('Ben'); r.room.message(a, { t: 'start' }); raceMap(r, [a, b], [101, 100]); r.wait(4, a, b); for (const id of [a, b]) r.room.message(id, { t: 'pause', on: true }); assert.ok(r.last(a, 'room').room.stage.paused); r.wait(200, a, b); assert.equal(r.room.phase, 'result');
  for (const id of [a, b]) r.room.message(id, { t: 'pause', on: false }); r.wait(4, a, b); assert.equal(r.room.phase, 'result'); r.wait(4, a, b); assert.equal(r.room.phase, 'table'); r.room.message(b, { t: 'skip' }); assert.equal(r.room.phase, 'table'); r.room.message(a, { t: 'skip' }); assert.equal(r.room.phase, 'vote', 'the host decides alone');
});

test('points stay with a player who drops out between races, and a car waits in the next one', () => {
  const r = open({ laps: 1, races: 2 }), a = r.join('Ana'), b = r.join('Ben'), c = r.join('Cho'); r.room.message(a, { t: 'start' }); raceMap(r, [a, b, c], [102, 101, 100]); r.room.drop(c); r.wait(20, a, b); r.wait(26, a, b); for (const id of [a, b]) r.load(id, r.room.data.stage.track); assert.equal(r.room.phase, 'qualify');
  assert.equal(r.room.runners[idx(r, c)], 0); assert.equal(r.join('Cho'), c); assert.equal(r.room.runners[idx(r, c)], c); assert.equal(r.last(c, 'room').room.cup.rows[0].name, 'Cho');
});

test('a room that races by distance works out the laps for each map', () => {
  const r = open(), a = r.join('Ana', 'token-one'), b = r.join('Bo', 'token-two'); r.room.message(a, { t: 'set', settings: { by: 'km', dist: 20, track: 'cinder' } }); r.room.message(b, { t: 'ready', on: true }); r.load(a, 'cinder'); r.load(b, 'cinder');
  r.room.message(a, { t: 'start' }); assert.equal(S(r).settings.laps, 6, '6 laps of 3.65 km'); assert.equal(r.room.data.settings.laps, 3, 'the setting itself stays as it was');
});
