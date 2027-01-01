// A room as seen from this browser: follows the server from lobby to qualifying to race to results, and keeps the race in step.
import { Connection } from './net/connection.js';
import { LocalConnection } from './net/local.js';
import { packCars, applyCars } from './net/cars.js';
import { readCars, shortName, botName, botCode, CLOSED } from './net/protocol.js';
import { ROSTER } from './sim/race.js';
import { botCar } from './liveries.js';

const SESSIONS = ['warm', 'qualify', 'race'];
const IDLE_EVERY = 0.25; // seconds between messages while the cars stand still
/** Seconds between messages while racing. Every message goes to every other player, so a full room sends a little less often. */
const sendEvery = (people) => (people <= 8 ? 0.05 : people <= 16 ? 0.067 : 0.1);

export async function createRoom(settings) {
  const r = await fetch('/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(settings) }).catch(() => null), d = await r?.json().catch(() => null);
  if (!d?.code) throw new Error(d?.error ?? 'The room server did not answer. Check your connection and try again.'); return d.code;
}
/** What an invited player sees before joining, or null if there is no such room. */
export async function roomInfo(code) { const r = await fetch(`/api/rooms/${code}`).catch(() => null); if (!r) throw new Error('The room server did not answer. Check your connection and try again.'); return r.ok ? r.json().catch(() => null) : null; }
export const inviteLink = (code) => `${location.origin}${location.pathname}?room=${code}`;

export class Online {
  /**
   * `game` is told about: roomChanged(), sessionStarted(), sessionEnded(results), cupOver(final), halted(), roomClosed(text), and gets
   * the map ready with needTrack(id, cny). `token` is the secret of our seat. With `solo`, { settings, levels }, the room is run right here, without a server.
   */
  constructor(game, code, { token, solo = null } = {}) {
    this.solo = !!solo; this.game = game; this.code = code; this.id = 0; this.room = null; this.session = null; this.race = null; this.sent = 0; this.lost = false; this.rejoin = false; this.last = null;
    const on = { message: (m) => this.#message(m), cars: (b) => this.#cars(b), status: (s, text) => this.#status(s, text) }, me = () => game.profile;
    this.conn = solo ? new LocalConnection({ me, on, ...solo }) : new Connection({
      url: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/rooms/${code}/ws`, token, me, on,
    });
  }

  get host() { return this.room?.host === this.id; }
  get live() { return !!this.session && !!this.race; }
  get seat() { return this.room?.seats.find((s) => s.id === this.id); }
  send(m) { return this.conn.send(m); }
  leave() { this.conn.close(); }
  /** Seconds until practice is over, or that the cars still on the road have left once the winner is home. */
  get left() { const S = this.session; return S?.endAt ? Math.min(S.kind === 'warm' ? S.settings.warmup * 60 : Infinity, Math.max(0, (S.endAt - this.conn.now()) / 1000)) : null; }
  /** Seconds since the session's zero, which every browser in the room shares. */
  clock() { const S = this.session; return ((S.paused ?? this.conn.now()) - S.base) / 1000; }
  /** What everybody looks at between two races, or null. */
  get stage() { return this.room?.stage ?? null; }
  /** Seconds until the next part comes. */
  get next() { const G = this.stage; return G ? Math.max(0, (G.until - (G.paused ?? this.conn.now())) / 1000) : 0; }
  /** A break: the session or stage it belongs to, with `paused` and the vote `ask` in it. */
  get halt() { return this.session ?? this.stage; }

  #status(s, text) {
    if (this.solo) return;
    if (s === 'closed') { this.game.roomClosed(text ?? CLOSED[4004]); return; }
    this.lost = s === 'lost'; if (s === 'open') { this.rejoin = true; if (document.hidden || !this.game.ready) this.send({ t: 'away', on: true }); } // someone else keeps our car on the road until we can drive
  }

  #message(m) {
    const E = (i) => (this.session?.n === m.n ? this.race?.entries[i] : null);
    switch (m.t) {
      case 'welcome': this.id = m.id; break;
      case 'room': this.room = m.room; if (!SESSIONS.includes(m.room.phase) && this.session) this.#end(); this.game.roomChanged(); break;
      case 'session': if (this.session?.n === m.session.n) this.#catchUp(m.session); else this.#begin(m.session); break;
      case 'run': if (m.n === this.session?.n) this.#drivers(m.r); this.rejoin = false; break;
      case 'final': this.game.cupOver(m.final); break;
      case 'lap': { const e = E(m.i); if (!e?.remote) break; e.laps.push({ t: m.time, valid: m.ok }); e.last = m.time; if (m.best) e.best = m.best; break; }
      case 'done': { const e = E(m.i); if (!e || e.done) break; this.#home(e, m.time, m.pen); this.game.finished(e); break; }
      case 'gone': { const e = E(m.i); if (e) { e.gone = true; this.game.retired(e); } break; }
      case 'results': this.last = m.results; this.#end(); this.game.sessionEnded(m.results); break;
      case 'note': this.game.say(m.text); break;
      case 'votes': if (m.n === this.session?.n) this.game.votes(m); break;
      case 'base': if (m.n === this.session?.n) { const { base, endAt, paused, ask, go } = m; Object.assign(this.session, { base, endAt, paused, ask, go }); this.game.halted(); } break; // the wait on the grid was skipped, or a break
      case 'end': if (m.n === this.session?.n) this.session.endAt = m.at; break;
    }
  }

  #home(e, time, pen) { e.done = true; e.total = time; e.penalty = pen; if (e.driver) e.driver.wantPit = true; else if (!e.remote) this.race.autopilot(e, { ...e.ai, skill: 0.8 }); }
  #end() { this.session = null; this.race = null; }

  /** A new session: build the race with every car driven elsewhere, then the server says which ones are ours. */
  #begin(S) {
    this.game.needTrack(S.track, S.settings.cny); const st = S.settings, race = S.kind === 'race'; this.session = S; this.given = false; this.sent = -Infinity; this.every = sendEvery(S.entries.filter((e) => !e.bot).length);
    const grid = S.entries.map((e) => {
      const livery = e.bot ? botCar(e.rid) : e.car;
      return { id: e.id, bot: e.bot, player: e.id === this.id, name: e.bot ? botName(e.no, ROSTER[e.rid][0]) : e.name, code: e.bot ? botCode(e.no) : shortName(e.name), rosterId: e.rid, level: e.level, livery, num: livery.num, release: e.release ?? 0, gone: e.gone, away: true };
    });
    this.race = this.game.sessionStarted(S, { mode: race ? 'race' : 'qualify', warm: S.kind === 'warm' ? st.warmup : 0, laps: st.laps, level: st.level, wear: st.wear, seed: S.seed, goAt: race ? S.goAt : null, net: true, grid, clock: this.clock() });
    S.entries.forEach((q, i) => { const e = this.race.entries[i]; e.laps = q.laps.map((t) => ({ t, valid: true })); e.last = q.laps.at(-1) ?? 0; if (q.best) e.best = q.best; if (q.done) this.#home(e, q.time, q.pen ?? 0); });
    if (S.paused || S.ask || S.kind === 'warm') this.game.halted();
  }

  /** Back after a dropout in the same session: trade what each side missed. */
  #catchUp(S) {
    for (const k of ['base', 'endAt', 'paused', 'ask', 'go']) this.session[k] = S[k]; this.game.halted();
    S.entries.forEach((q, i) => {
      const e = this.race.entries[i]; if (q.gone) e.gone = true;
      if (q.done && !e.done) { this.#home(e, q.time, q.pen ?? 0); return; }
      if (e.remote) return;
      e.laps.slice(q.laps.length).forEach((l) => this.send({ t: 'lap', n: S.n, i, time: l.t, ok: l.valid })); if (e.done && !q.done) this.#sendDone(e, i);
    });
  }

  /** Who drives which car from now on. 0 is nobody: that player is away, and the car waits as a ghost. */
  #drivers(r) {
    const R = this.race, told = this.given; this.given = true;
    r.forEach((id, i) => {
      const e = R.entries[i], mine = id === this.id, was = e.absent; if (e.gone) return;
      if (!id) { if (!was) { R.park(e); if (told && !e.player && !e.done) this.game.left(e); } return; }
      if (mine && (e.remote || was)) { const auto = !e.player || e.done; R.take(e, auto); if (e.player && !e.done) this.game.inControl(); }
      else if (!mine) { if (was) { R.back(e); if (!e.done) this.game.returned(e); } if (!e.remote) R.release(e); }
    });
  }

  #cars(buf) {
    if (!this.live) return; const m = readCars(buf); if (!m || m.session !== this.session.n) return;
    // While we were away someone else may have driven the bots on. Take over from there, but keep our own car as it is here.
    if (this.rejoin) for (const s of m.cars) { const e = this.race.entries[s.i]; if (e && !e.remote && !e.absent && !e.player && m.clock > this.sent + 0.3) this.race.release(e); }
    applyCars(this.race, m);
  }

  /** Called every frame, after the physics. */
  update() {
    // The server took us for gone because nothing came from here for a while. We are drawing frames again, so say so.
    if (this.seat?.away && !document.hidden && performance.now() - (this.told ?? 0) > 2000) { this.told = performance.now(); this.send({ t: 'away', on: false }); }
    const R = this.race, still = R.clock < R.goAt - 1 || this.session.paused; if (Math.abs(R.clock - this.sent) < (still ? IDLE_EVERY : this.every)) return;
    const buf = packCars(R, this.session.n); if (buf) this.conn.sendCars(buf); if (this.conn.up) this.sent = R.clock;
  }

  /** Something the race rules noticed about a car we drive. */
  report(q) {
    if (!this.live || !q.entry || q.entry.remote || q.entry.absent) return; const i = this.race.entries.indexOf(q.entry), n = this.session.n;
    if (q.type === 'lap') this.send({ t: 'lap', n, i, time: q.t, ok: q.valid }); else if (q.type === 'finish') this.#sendDone(q.entry, i);
  }
  #sendDone(e, i) { this.send({ t: 'done', n: this.session.n, i, time: e.total, pen: e.penalty, stops: e.stops }); }
}
