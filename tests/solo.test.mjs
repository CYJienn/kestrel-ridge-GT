import test from 'node:test';
import assert from 'node:assert/strict';
import { Online } from '../src/online.js';
import { loadSolo, saveSolo } from '../src/net/local.js';
import { Track } from '../src/sim/track.js';
import { KESTREL_RIDGE, circuitById } from '../src/sim/circuit.js';
import { Race, DT } from '../src/sim/race.js';
import { Recorder } from '../src/sim/replay.js';
import { DEFAULT_CAR } from '../src/liveries.js';

const track = new Track(KESTREL_RIDGE), soon = () => new Promise((r) => setTimeout(r, 0));
/** Stands in for the browser's Game: same calls, no graphics, and a driver model at the wheel. */
class Game {
  constructor(solo) { this.profile = { name: 'Jien', car: { ...DEFAULT_CAR } }; this.kinds = []; this.results = []; this.track = track; this.tables = []; this.net = new Online(this, 'SOLO', { solo }); this.net.send({ t: 'loaded', track: 'kestrel' }); }
  /** A browser gets the map ready as soon as the room asks for it. */
  roomChanged() { const G = this.net.stage; if (G) { this.stages ??= []; if (this.stages.at(-1) !== G.kind) this.stages.push(G.kind); } if (G?.kind === 'load' && !this.stuck) { this.needTrack(G.track); this.net.send({ t: 'loaded', track: G.track }); } this.onRoom?.(); }
  needTrack(id) { if (this.track.id !== id) this.track = new Track(circuitById(id)); }
  cupOver(f) { this.final = f; } halted() {} left() {} returned() {} finished() {} retired() {} say(t) { this.note = t; } votes() {} roomClosed() { assert.fail('closed'); }
  sessionStarted(S, opt) { this.kinds.push(S.kind); this.race = new Race(this.track, opt); this.rec = S.kind === 'race' ? new Recorder(this.race) : null; return this.race; }
  inControl() { const e = this.race.playerEntry; this.race.autopilot(e, { ...e.ai, skill: 0.93 }); }
  sessionEnded(r) { this.results.push(r); }
  /** `s` seconds of play in steps of `by`, as the frames of the game do it. */
  async play(s, by = 0.4, until = () => false) {
    for (let t = 0; t < s && !until(); t += by) {
      const N = this.net; N.conn.advance(by); if (N.live) { const R = this.race; while (N.clock() - R.clock >= DT) { R.step(DT); this.rec?.tick(); for (const e of R.drain()) if (e.entry) N.report(e); } N.update(); } await soon();
    }
  }
}

test('a solo race goes through qualifying, grid, race and results like a room does', async () => {
  const g = new Game({ settings: { max: 24, laps: 1, limit: 4, warmup: 0 }, levels: Array.from({ length: 23 }, (_, i) => ['rookie', 'amateur', 'pro', 'elite'][i % 4]) }), N = g.net; await soon();
  assert.equal(N.room.seats.length, 24); assert.ok(N.host); assert.equal(N.room.seats[4].level, 'elite'); N.send({ t: 'start' }); await soon();
  assert.equal(g.race.opt.mode, 'qualify'); assert.equal(g.race.entries[0].name, 'Jien'); assert.equal(g.race.entries[3].code, 'BO3'); assert.match(g.race.entries[3].name, /^\[Bot 3\]/);
  await g.play(200, 0.4, () => g.kinds.length > 1); const quali = N.session.quali; assert.equal(g.race.opt.mode, 'race'); assert.ok(quali.every((q) => q.time > 85)); assert.deepEqual(quali.map((q) => q.time), quali.map((q) => q.time).sort((a, b) => a - b));
  const wait = -N.clock(); assert.ok(wait > 10); N.send({ t: 'skip' }); await soon(); assert.ok(-N.clock() < 2, 'the wait can be skipped');
  await g.play(60, 0.1, () => g.race.time > 40); const r = g.race; assert.ok(r.order.every((e, i) => !i || e.gap >= r.order[i - 1].gap)); assert.equal(N.left, null);
  await g.play(300, 0.4, () => N.left !== null); assert.ok(N.left > 235 && N.left <= 240, `${N.left}`); await g.play(300, 0.4, () => g.results.length > 0);
  const rows = g.results[0].rows; assert.equal(rows.length, 24); assert.ok(rows.every((q) => q.done)); assert.deepEqual(rows.map((q) => q.id), r.order.map((e) => e.id)); assert.equal(new Set(g.rec.clips().map((c) => c.i)).size, 24, 'a highlight of every car');
  rows.forEach((q, i) => assert.ok(Math.abs(r.order[i].gap - (q.time - rows[0].time)) < 0.01));
  N.send({ t: 'start' }); await soon(); assert.equal(g.race.opt.mode, 'qualify', 'and again');
});

test('a solo championship: a minute of practice, two maps, votes, podium and final standings', async () => {
  const g = new Game({ settings: { max: 5, laps: 1, races: 2, warmup: 1, limit: 3 }, levels: ['elite', 'pro', 'amateur', 'rookie'] }), N = g.net; await soon(); g.onRoom = () => { if (N.stage?.kind === 'vote' && !N.stage.picks[N.id]) N.send({ t: 'map', id: 'cinder' }); };
  N.send({ t: 'start' }); await soon(); assert.equal(g.race.opt.warm, 1); assert.equal(g.race.entries.length, 1, 'bots do not practice'); assert.equal(N.left, 60, 'the timer starts with the cars'); await g.play(30, 0.4); assert.ok(Math.abs(N.left - 38) < 1, `${N.left}`); await g.play(250, 0.4, () => g.kinds.length > 1); assert.equal(g.kinds[1], 'qualify'); assert.equal(g.race.entries.length, 5);
  await g.play(900, 0.4, () => N.room.cup?.done === 1); const one = g.results[0]; assert.equal(one.track, 'kestrel'); assert.deepEqual([one.no, one.of], [1, 2]); const fast = one.rows.find((q) => q.fast); assert.equal(fast.best, Math.min(...one.rows.filter((q) => q.clean && q.done).map((q) => q.best)));
  assert.deepEqual(one.rows.map((q) => q.pts - (q.fast ? 1 : 0)), [25, 18, 15, 12, 10]);
  await g.play(1500, 0.4, () => g.final); assert.deepEqual(g.stages, ['result', 'table', 'vote', 'load', 'result', 'podium']); assert.equal(g.results[1].track, 'cinder', 'the map that was voted for'); assert.equal(g.track.id, 'cinder');
  const { rows, races } = g.final; assert.equal(races, 2); assert.equal(rows.reduce((a, q) => a + q.pts, 0), 2 * (25 + 18 + 15 + 12 + 10 + 1)); assert.equal(rows.reduce((a, q) => a + q.wins, 0), 2); assert.equal(rows.reduce((a, q) => a + q.pods, 0), 6); assert.ok(rows.every((q, i) => !i || q.pts <= rows[i - 1].pts));
  assert.equal(N.room.phase, 'lobby');
});

test('while a solo race is paused, nothing moves and no time runs out', async () => {
  const g = new Game({ settings: { max: 3, laps: 2, warmup: 0 }, levels: ['pro', 'pro'] }), N = g.net; await soon(); N.send({ t: 'start' }); await soon(); await g.play(20, 0.1); const at = N.clock(); await new Promise((r) => setTimeout(r, 300)); assert.equal(N.clock(), at); assert.ok(!N.seat.away);
  N.conn.restart(); await soon(); assert.ok(N.clock() < 0); assert.deepEqual(g.kinds, ['qualify', 'qualify']); assert.equal(g.results.length, 0);
  N.send({ t: 'stop' }); await soon(); assert.equal(g.race.opt.mode, 'race'); N.send({ t: 'stop' }); await soon(); assert.equal(g.results.length, 1);
});

test('the solo set-up is remembered, and damaged data is not trusted', () => {
  const box = { v: null, getItem() { return this.v; }, setItem(k, v) { this.v = v; } }, s = { laps: 5, rivals: 11, level: 'pro', weather: 'rain', time: 'midday', wear: 1 };
  let p = loadSolo(s, box); assert.equal(p.settings.max, 12); assert.deepEqual([p.levels.length, p.levels[0], p.settings.laps, p.settings.weather], [11, 'pro', 5, 'rain']);
  saveSolo({ settings: { ...p.settings, max: 4, limit: 7 }, seats: [{ bot: false }, { bot: true, level: 'elite' }, { bot: true, level: 'rookie' }] }, box); p = loadSolo(s, box); assert.deepEqual([p.settings.max, p.settings.limit, p.levels], [4, 7, ['elite', 'rookie']]);
  box.v = '{"settings":{"max":999},"levels":["x",3,"pro"]}'; p = loadSolo(s, box); assert.deepEqual([p.settings.max, p.levels], [24, ['pro']]); box.v = 'nonsense'; assert.equal(loadSolo(s, box).settings.max, 12);
});
