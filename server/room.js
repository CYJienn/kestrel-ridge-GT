// The rules of a room: who is in it, who is the host, and the way from lobby to qualifying to race to results.
// Nothing here knows about Cloudflare, so the tests can run it in Node.
import { VERSION, MAX_CARS, MIN_CARS, CHOICES, ROOM_DEFAULTS, cleanSettings, cleanName, cleanCar, readHead } from '../src/net/protocol.js';

const BOTS = 24;                  // names in the roster
const HOST_GRACE = 15e3;          // a host who drops out has this long to come back
const SEAT_GRACE = 40e3;          // in the lobby, so does everyone else
const SILENT = 10e3, SILENT_AWAY = 150e3; // no word at all: the connection is dead. Browsers slow hidden tabs down to one message a minute.
const STALLED = 4e3;               // connected, but not sending the cars it should drive
const RELEASE = 6, QUALIFY_LIMIT = 240; // seconds
const GRID_TIME = 13;             // seconds to look at the qualifying result before the start lights
const FASTEST = 60;               // seconds: nobody gets round quicker than this
const AHEAD = 30;                 // seconds that a car state may be ahead of the clock here
const SKIP_TO = 1500;             // ms that are left of it once skipped

/**
 * `io` connects a room to the outside: now() in ms, random(), send(seatId, objectOrBuffer), close(seatId, code), save(data).
 * `data` is plain JSON, so a room can be stored and picked up again.
 */
export class RoomCore {
  constructor(io, data = null) {
    this.io = io; this.last = new Map(); this.seen = new Map(); this.drove = new Map(); this.runners = []; this.ticked = 0;
    this.data = data ?? { code: '', settings: cleanSettings({}), host: 0, seats: [], nextId: 1, sessions: 0, session: null, results: null, banned: [] };
    this.data.settings = cleanSettings(this.data.settings, ROOM_DEFAULTS); // a room stored by an older version lacks the newer ones
    if (this.data.session) this.runners = this.#runners();
  }
  static create(io, code, settings) { const r = new RoomCore(io); r.data.code = code; r.data.settings = cleanSettings(settings); r.save(); return r; }

  get phase() { return this.data.session?.kind ?? 'lobby'; }
  seat(id) { return this.data.seats.find((s) => s.id === id); }
  save() { this.io.save(this.data); }

  info() {
    const d = this.data, people = d.seats.filter((s) => !s.bot);
    return { code: d.code, host: this.seat(d.host)?.name ?? null, players: people.length, bots: d.seats.length - people.length, max: d.settings.max, phase: this.phase, settings: d.settings };
  }

  // --- Coming and going ---------------------------------------------------

  /** Returns { id } or { error: close code }. */
  join(msg) {
    const d = this.data, token = typeof msg?.token === 'string' ? msg.token.slice(0, 64) : '';
    if (msg?.v !== VERSION) return { error: 4006 };
    if (token.length < 8) return { error: 4004 };
    if (d.banned.includes(token)) return { error: 4005 };
    this.#sweep();
    let s = d.seats.find((q) => q.token === token);
    if (s) { if (s.online) this.io.close(s.id, 4001); Object.assign(s, { online: true, away: false, offAt: 0 }); }
    else {
      if (d.seats.length >= d.settings.max) return { error: 4003 };
      s = { id: d.nextId++, token, bot: false, name: this.#freeName(cleanName(msg.name)), car: cleanCar(msg.car), ready: false, online: true, away: false, offAt: 0 };
      d.seats.push(s);
      if (!this.seat(d.host)) d.host = s.id;
    }
    return { id: s.id };
  }

  /** Called once the new socket can receive: everything a browser needs to pick up where the room is. */
  welcome(id) {
    this.seen.set(id, this.io.now());
    this.io.send(id, { t: 'welcome', id, now: this.io.now() });
    this.#room();
    const S = this.data.session;
    if (S) {
      this.io.send(id, { t: 'session', session: S });
      for (const buf of this.last.values()) this.io.send(id, buf);
      this.#assign(); this.io.send(id, { t: 'run', n: S.n, r: this.runners });
    }
    this.save();
  }

  /** The socket closed. The seat stays for a while so a reload or a bad connection is not the end. */
  drop(id) {
    const s = this.seat(id); if (!s || !s.online) return;
    s.online = false; s.offAt = this.io.now(); s.ready = false;
    this.#room(); this.#assign(); this.save();
  }

  #leave(id, code) {
    const d = this.data, s = this.seat(id); if (!s) return;
    d.seats = d.seats.filter((q) => q !== s);
    const i = d.session?.entries.findIndex((e) => e.id === id) ?? -1;
    if (i >= 0 && !d.session.entries[i].done) { d.session.entries[i].gone = true; this.#all({ t: 'gone', n: d.session.n, i }); }
    if (d.host === id) this.#newHost();
    if (code) this.io.close(id, code);
    this.#room(); this.#assign(); this.#check();
  }

  #newHost() { const p = this.data.seats.filter((s) => !s.bot); this.data.host = (p.find((s) => s.online && !s.away) ?? p.find((s) => s.online) ?? p[0])?.id ?? 0; }

  #sweep() {
    const d = this.data, now = this.io.now(), host = this.seat(d.host); let hit = false;
    if (host && !host.online && now - host.offAt > HOST_GRACE && d.seats.some((s) => !s.bot && s.online)) { this.#newHost(); hit = true; }
    if (!d.session) { const n = d.seats.length; d.seats = d.seats.filter((s) => s.bot || s.online || now - s.offAt < SEAT_GRACE); if (d.seats.length !== n) { if (!this.seat(d.host)) this.#newHost(); hit = true; } }
    return hit;
  }

  #freeName(name, self = 0) { const used = new Set(this.data.seats.filter((s) => s.id !== self).map((s) => s.name)); let out = name; for (let k = 2; used.has(out); k++) out = `${[...name].slice(0, 11).join('')} ${k}`; return out; }

  // --- Messages -----------------------------------------------------------

  message(id, m) {
    const s = this.seat(id), d = this.data; if (!s || !m || typeof m !== 'object') return; this.seen.set(id, this.io.now());
    const host = d.host === id, lobby = !d.session;
    switch (m.t) {
      case 'ping': this.io.send(id, { t: 'pong', c: m.c, s: this.io.now() }); this.tick(); return;
      case 'me': if (m.name !== undefined) s.name = this.#freeName(cleanName(m.name, s.name), id); if (m.car) s.car = cleanCar(m.car, s.car); break;
      case 'ready': if (s.ready === !!m.on) return; s.ready = !!m.on; break;
      case 'away': if (s.away === !!m.on) return; s.away = !!m.on; this.#room(); this.#assign(); this.save(); return;
      case 'leave': this.#leave(id, 4008); this.save(); return;
      case 'set': if (!host || !lobby) return; { const set = cleanSettings(m.settings, d.settings); set.max = Math.max(set.max, d.seats.length); d.settings = set; } break;
      case 'bot': if (!host || !lobby) return; for (let k = Math.min(MAX_CARS, m.n | 0); k > 0; k--) if (!this.#addBot(m.level)) break; break;
      case 'level': { const q = this.seat(m.id); if (!host || !lobby || !q?.bot || !CHOICES.level.includes(m.level)) return; q.level = m.level; break; }
      case 'skip': this.#skip(s); return;
      case 'kick': {
        const q = this.seat(m.id); if (!host || !q || q === s) return;
        if (q.bot) { if (!lobby) return; d.seats = d.seats.filter((x) => x !== q); break; }
        d.banned.push(q.token); this.#leave(q.id, 4005); this.save(); return;
      }
      case 'start': if (!host || !lobby) return; if (d.seats.filter((q) => q.bot || q.online).length < MIN_CARS) { this.io.send(id, { t: 'note', text: 'Invite a friend or add a bot first.' }); return; } this.#qualify(); return;
      case 'stop': if (!host || lobby) return; if (this.phase === 'qualify') this.#race(); else this.#finish(); return;
      case 'lap': this.#lap(id, m); return;
      case 'done': this.#done(id, m); return;
      default: return;
    }
    this.#room(); this.save();
  }

  /** Car states go straight to everyone else, as long as they come from the browser that drives those cars. */
  binary(id, buf) {
    const S = this.data.session, h = S && readHead(buf);
    if (!h || h.session !== S.n || h.clock > (this.io.now() - S.base) / 1000 + AHEAD || h.cars.some((c) => this.runners[c.i] !== id)) return;
    for (const c of h.cars) { const e = S.entries[c.i]; if (Number.isFinite(c.progress)) e.prog = c.progress; }
    this.last.set(id, buf); this.seen.set(id, this.io.now()); this.drove.set(id, this.io.now());
    for (const s of this.data.seats) if (s.online && s.id !== id) this.io.send(s.id, buf);
    this.tick();
  }

  tick() {
    const now = this.io.now(); if (now - this.ticked < 500) return; this.ticked = now;
    this.#quiet(now);
    if (this.#sweep()) { this.#room(); this.#assign(); this.save(); }
    const S = this.data.session; if (S?.kind === 'qualify' && now > S.base + S.limit * 1000) this.#race(); else if (S?.endAt && now > S.endAt) this.#finish();
  }

  /** A laptop that goes to sleep does not say goodbye. Hand its cars to someone else, so it cannot hold up the race. */
  #quiet(now) {
    const S = this.data.session;
    for (const s of this.data.seats) {
      if (s.bot || !s.online) continue; if (!this.seen.has(s.id)) this.seen.set(s.id, now);
      if (now - this.seen.get(s.id) > (s.away ? SILENT_AWAY : SILENT)) { this.io.close(s.id, 4010); this.drop(s.id); continue; }
      if (S && !s.away && now > S.base && this.runners.includes(s.id) && now - Math.max(S.base, this.drove.get(s.id) ?? 0) > STALLED && this.data.seats.some((q) => q !== s && !q.bot && q.online && !q.away)) { s.away = true; this.#room(); this.#assign(); this.save(); }
    }
  }

  #addBot(level) {
    const d = this.data; if (d.seats.length >= d.settings.max) return false;
    const used = new Set(d.seats.filter((s) => s.bot).map((s) => s.rid)), free = Array.from({ length: BOTS }, (_, i) => i).filter((i) => !used.has(i)); if (!free.length) return false;
    d.seats.push({ id: d.nextId++, bot: true, rid: free[Math.floor(this.io.random() * free.length)], level: CHOICES.level.includes(level) ? level : d.settings.level, ready: true, online: true }); return true;
  }

  // --- Qualifying, race, results --------------------------------------------

  #open(kind, entries, wait, extra) {
    const d = this.data; d.sessions = (d.sessions + 1) & 0xffff; this.last.clear();
    d.session = { n: d.sessions, kind, base: this.io.now() + wait * 1000, seed: Math.floor(this.io.random() * 1e6), settings: { ...d.settings }, entries, ...extra };
    d.results = null; this.runners = [];
    this.#room(); this.#all({ t: 'session', session: d.session }); this.#assign(); this.save();
  }

  /** Everyone gets one flying lap, all at the same time. Cars drive through each other, so nobody is held up. */
  #qualify() {
    const list = this.data.seats.filter((s) => s.bot || s.online).sort((a, b) => a.bot - b.bot);
    let no = 0; const entries = list.map((s) => ({ id: s.id, bot: s.bot, no: s.bot ? ++no : 0, level: s.level, rid: s.rid ?? -1, name: s.name ?? '', car: s.car ?? null, release: RELEASE, laps: [], done: false, gone: false, prog: 0 }));
    this.#open('qualify', entries, 2, { limit: RELEASE + QUALIFY_LIMIT });
  }

  #race() {
    const S = this.data.session, order = S.entries.filter((e) => !e.gone).sort(byResult), rows = order.map((e) => ({ id: e.id, time: e.done ? e.time : null, pen: e.pen ?? 0 }));
    if (!order.length) return this.#finish();
    const entries = order.map((e) => ({ id: e.id, bot: e.bot, no: e.no, level: e.level, rid: e.rid, name: e.name, car: e.car, laps: [], done: false, gone: false, prog: 0 }));
    this.#open('race', entries, GRID_TIME, { goAt: 6.7 + this.io.random() * 1.6, quali: rows, votes: [] });
  }

  /** Players who may vote: those in the race who are here to see the screen. */
  #voters() { const S = this.data.session; return this.data.seats.filter((s) => !s.bot && s.online && !s.away && S.entries.some((e) => e.id === s.id && !e.gone)).map((s) => s.id); }

  /** Cut the look at the starting grid short: the host decides alone, the others by majority. */
  #skip(s) {
    const S = this.data.session, now = this.io.now(); if (S?.kind !== 'race' || S.base - now < SKIP_TO) return;
    const voters = this.#voters(), host = this.data.host === s.id; if (!host && !voters.includes(s.id)) return;
    if (!S.votes.includes(s.id)) S.votes.push(s.id); const have = S.votes.filter((id) => voters.includes(id)).length, need = Math.floor(voters.length / 2) + 1;
    if (host || have >= need) { S.base = now + SKIP_TO; this.#all({ t: 'base', n: S.n, base: S.base }); this.save(); } else this.#all({ t: 'votes', n: S.n, have, need, ids: S.votes });
  }

  #finish() {
    const d = this.data, S = d.session, rows = S.kind !== 'race' ? [] : [...S.entries].sort(byResult).map((e, k) => ({ pos: k + 1, id: e.id, bot: e.bot, no: e.no, rid: e.rid, name: e.name, done: e.done, time: e.time ?? null, pen: e.pen ?? 0, best: e.best ?? (e.laps.length ? Math.min(...e.laps) : null), clean: e.best != null, stops: e.stops ?? 0, laps: e.laps.length }));
    d.session = null; d.results = rows.length ? { n: S.n, laps: S.settings.laps, rows } : null; this.runners = []; this.last.clear();
    for (const s of d.seats) if (!s.bot) s.ready = false;
    this.#all({ t: 'results', results: d.results }); this.#sweep(); this.#room(); this.save();
  }

  /** The race goes on until the last car has crossed the line, or the time after the winner is up. */
  #check() { const S = this.data.session; if (!S || !S.entries.every((e) => e.done || e.gone)) return; if (S.kind === 'qualify') this.#race(); else this.#finish(); }

  #mine(id, m) { const S = this.data.session, e = S && m.n === S.n ? S.entries[m.i] : null; return e && !e.done && !e.gone && this.runners[m.i] === id ? e : null; }

  #lap(id, m) {
    const e = this.#mine(id, m), t = +m.time; if (!e || !(t > 20 && t < 3600) || e.laps.length >= 60) return;
    e.laps.push(t); if (m.ok && !(e.best < t)) e.best = t;
    this.#all({ t: 'lap', n: m.n, i: m.i, time: t, ok: !!m.ok, best: e.best ?? null }); this.save();
  }

  #done(id, m) {
    const S = this.data.session, e = this.#mine(id, m), pen = Math.min(255, Math.max(0, +m.pen || 0)); let t = +m.time; if (!e || !Number.isFinite(t)) return;
    // The browser times its own cars to the physics step; the server only checks that the claim fits the clock.
    if (S.kind === 'race') { const real = (this.io.now() - S.base) / 1000 - S.goAt; if (real < FASTEST * S.settings.laps) return; if (Math.abs(t - real - pen) > 4) t = real + pen; } else if (!(t > 40)) return;
    Object.assign(e, { done: true, time: t, pen, stops: Math.min(99, m.stops | 0) });
    this.#all({ t: 'done', n: S.n, i: m.i, time: t, pen });
    // The winner is home: from now on the clock runs for everyone else.
    if (S.kind === 'race' && !S.endAt) { S.endAt = this.io.now() + S.settings.limit * 60e3; this.#all({ t: 'end', n: S.n, at: S.endAt }); }
    this.save(); this.#check();
  }

  // --- Which browser drives which car ---------------------------------------

  /** Each player drives their own car. Bots, and cars whose player dropped out, are driven by the host's browser or the next one that is there. */
  #runners() {
    const d = this.data, p = d.seats.filter((s) => !s.bot && s.online), here = p.filter((s) => !s.away), pool = here.length ? here : p, boss = pool.find((s) => s.id === d.host) ?? pool[0];
    return d.session.entries.map((e) => (e.gone ? 0 : pool.some((s) => s.id === e.id) ? e.id : boss?.id ?? 0));
  }
  #assign() { const S = this.data.session; if (!S) return; const r = this.#runners(); if (r.length === this.runners.length && r.every((v, i) => v === this.runners[i])) return;
    for (const id of new Set(r)) if (!this.runners.includes(id)) this.drove.set(id, this.io.now()); this.runners = r; this.#all({ t: 'run', n: S.n, r }); }

  #all(m) { for (const s of this.data.seats) if (!s.bot && s.online) this.io.send(s.id, m); }
  #room() { const d = this.data; this.#all({ t: 'room', room: { code: d.code, host: d.host, phase: this.phase, settings: d.settings, seats: d.seats.map(({ token, offAt, ...s }) => s) } }); }
}

/** Finished cars by time, then the rest by how far they got. Cars that left are last. */
const byResult = (a, b) => (a.gone - b.gone) || (b.done - a.done) || (a.done ? a.time - b.time : (b.prog ?? 0) - (a.prog ?? 0));
