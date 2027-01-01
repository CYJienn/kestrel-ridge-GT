// The rules of a room: who is in it, who is the host, and the way from lobby to practice to qualifying to race to results,
// and in a championship on to the next map. Nothing here knows about Cloudflare, so the tests can run it in Node.
import { VERSION, MAX_CARS, MIN_CARS, CHOICES, ROOM_DEFAULTS, POINTS, FASTEST_POINT, lapsFor, cleanSettings, cleanName, cleanCar, readHead } from '../src/net/protocol.js';
import { CIRCUITS, circuitById } from '../src/sim/circuit.js';

const BOTS = 24;                  // names in the roster
const HOST_GRACE = 15e3;          // a host who drops out has this long to come back
const SEAT_GRACE = 40e3;          // in the lobby, so does everyone else
const SILENT = 10e3, SILENT_AWAY = 150e3; // no word at all: the connection is dead. Browsers slow hidden tabs down to one message a minute.
const STALLED = 4e3;               // connected, but not sending the cars it should drive
const ABSENT = 30e3;               // when only absent players are still on the road, they have this long to come back. They count that long in a vote to start qualifying, too.
const FORGET = 180e3;              // who has been away for longer than this is not on the grid of the next race in a championship
const RELEASE = 6;                // seconds
const GRID_TIME = 13;             // seconds to look at the qualifying result before the start lights
const AHEAD = 30;                 // seconds that a car state may be ahead of the clock here
const SKIP_TO = 1500;             // ms that are left of it once skipped
const RESUME = 3000;              // ms from the vote to go on until the clock runs again
const ASK = 30e3;                 // ms that a vote to pause stays open
/** Between the races of a championship, in ms: the result, the standings, the vote for the next map, getting that map ready, the podium. */
const STAGE = { result: 10e3, table: 9e3, vote: 25e3, load: 25e3, podium: 12e3 };

/** What one lap of a map can take, in seconds: nobody is quicker than `least`, and qualifying ends after `most`. */
const lapOf = (track) => { const { par } = circuitById(track); return { least: par * 0.68, most: Math.max(180, par * 2.7) }; };

/**
 * `io` connects a room to the outside: now() in ms, random(), send(seatId, objectOrBuffer), close(seatId, code), save(data),
 * and, if it can, wake(ms) to have tick() called later. `data` is plain JSON, so a room can be stored and picked up again.
 */
export class RoomCore {
  constructor(io, data = null) {
    this.io = io; this.last = new Map(); this.seen = new Map(); this.drove = new Map(); this.runners = []; this.ticked = 0;
    this.data = data ?? { code: '', settings: cleanSettings({}), host: 0, seats: [], nextId: 1, sessions: 0, session: null, results: null, banned: [] };
    this.data.settings = cleanSettings(this.data.settings, ROOM_DEFAULTS); // a room stored by an older version lacks the newer ones
    this.data.stage ??= null; this.data.cup ??= null; if (this.data.session && !this.data.session.track) this.data.session = null;
    if (this.data.session) this.runners = this.#runners();
  }
  static create(io, code, settings) { const r = new RoomCore(io); r.data.code = code; r.data.settings = cleanSettings(settings); r.save(); return r; }

  /** 'lobby', a session ('warm', 'qualify', 'race'), or what comes between two races ('load', 'result', 'table', 'vote', 'podium'). */
  get phase() { const d = this.data; return d.session?.kind ?? d.stage?.kind ?? 'lobby'; }
  get busy() { return this.phase !== 'lobby' || !!this.data.cup; }
  seat(id) { return this.data.seats.find((s) => s.id === id); }
  save() { this.io.save(this.data); }

  info() {
    const d = this.data, people = d.seats.filter((s) => !s.bot && !s.left);
    return { code: d.code, host: this.seat(d.host)?.name ?? null, players: people.length, bots: d.seats.filter((s) => s.bot).length, seats: d.seats.length, max: d.settings.max, phase: this.phase, settings: d.settings, track: d.session?.track ?? d.stage?.track ?? d.settings.track };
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
    if (s) { if (s.online) this.io.close(s.id, 4001); Object.assign(s, { online: true, away: false, left: false, offAt: 0, track: null }); }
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
      this.#assign(); this.io.send(id, { t: 'run', n: S.n, r: this.runners }); this.#deadline();
    }
    this.save();
  }

  /** The socket closed. The seat stays for a while so a reload or a bad connection is not the end. */
  drop(id) {
    const s = this.seat(id); if (!s || !s.online) return;
    s.online = false; s.offAt = this.io.now(); s.ready = s.prac = false;
    this.#room(); this.#assign(); this.#deadline(); this.#counted(); this.#agreed(); this.save();
  }

  /** Someone leaves on purpose. During a race or a championship the seat is kept, so they can come back to the same car. `out`: the host removed them, and that is final. */
  #leave(id, code, out = false) {
    const d = this.data, s = this.seat(id); if (!s) return;
    if (!out && this.busy) { s.left = true; this.io.close(id, code); this.drop(id); if (d.host === id) { this.#newHost(); this.#room(); this.#assign(); } return; }
    d.seats = d.seats.filter((q) => q !== s);
    const i = d.session?.entries.findIndex((e) => e.id === id) ?? -1;
    if (i >= 0 && !d.session.entries[i].done) { d.session.entries[i].gone = true; this.#all({ t: 'gone', n: d.session.n, i }); }
    if (d.cup) delete d.cup.rows[id];
    if (d.host === id) this.#newHost();
    if (code) this.io.close(id, code);
    this.#room(); this.#assign(); this.#check(); this.#counted(); this.#agreed();
  }

  #newHost() { const p = this.data.seats.filter((s) => !s.bot && !s.left); this.data.host = (p.find((s) => s.online && !s.away) ?? p.find((s) => s.online) ?? p[0])?.id ?? 0; }

  #sweep() {
    const d = this.data, now = this.io.now(), host = this.seat(d.host); let hit = false;
    if (!host?.online && now - (host?.offAt ?? 0) > HOST_GRACE && d.seats.some((s) => !s.bot && s.online)) { this.#newHost(); hit = true; }
    if (!this.busy) { const n = d.seats.length; d.seats = d.seats.filter((s) => s.bot || s.online || (!s.left && now - s.offAt < SEAT_GRACE)); if (d.seats.length !== n) { if (!this.seat(d.host)) this.#newHost(); hit = true; } }
    return hit;
  }

  #freeName(name, self = 0) { const used = new Set(this.data.seats.filter((s) => s.id !== self).map((s) => s.name)); let out = name; for (let k = 2; used.has(out); k++) out = `${[...name].slice(0, 11).join('')} ${k}`; return out; }

  // --- Messages -----------------------------------------------------------

  message(id, m) {
    const s = this.seat(id), d = this.data; if (!s || !m || typeof m !== 'object') return; this.seen.set(id, this.io.now());
    const host = d.host === id, lobby = !this.busy;
    switch (m.t) {
      case 'ping': this.io.send(id, { t: 'pong', c: m.c, s: this.io.now() }); this.tick(); return;
      case 'me': if (m.name !== undefined) s.name = this.#freeName(cleanName(m.name, s.name), id); if (m.car) s.car = cleanCar(m.car, s.car); break;
      case 'ready': if (s.ready === !!m.on) return; s.ready = !!m.on; break;
      case 'practice': if (!!s.prac === !!m.on) return; s.prac = !!m.on; break;
      case 'away': if (s.away === !!m.on) return; s.away = !!m.on; if (s.away) s.awayAt = this.io.now(); this.#room(); this.#assign(); this.#deadline(); this.#counted(); this.#agreed(); this.save(); return;
      case 'leave': this.#leave(id, 4008); this.save(); return;
      case 'set': if (!host || !lobby) return; { const set = cleanSettings(m.settings, d.settings); set.max = Math.max(set.max, d.seats.length); d.settings = set; } break;
      case 'bot': if (!host || !lobby) return; for (let k = Math.min(MAX_CARS, m.n | 0); k > 0; k--) if (!this.#addBot(m.level)) break; break;
      case 'level': { const q = this.seat(m.id); if (!host || !lobby || !q?.bot || !CHOICES.level.includes(m.level)) return; q.level = m.level; break; }
      case 'loaded': if (!CHOICES.track.includes(m.track) || s.track === m.track) return; s.track = m.track; if (d.stage?.kind === 'load') { this.#loaded(); if (d.stage) this.#room(); } return;
      case 'map': this.#pick(s, m.id); return;
      case 'skip': this.#skip(s); return;
      case 'pause': this.#ask(s, !!m.on); this.#agreed(); return;
      case 'kick': {
        const q = this.seat(m.id); if (!host || !q || q === s) return;
        if (q.bot) { if (!lobby) return; d.seats = d.seats.filter((x) => x !== q); break; }
        d.banned.push(q.token); this.#leave(q.id, 4005, true); this.save(); return;
      }
      case 'start': if (!host || !lobby) return; if (d.seats.filter((q) => q.bot || q.online).length < MIN_CARS) { this.io.send(id, { t: 'note', text: 'Invite a friend or add a bot first.' }); return; } this.#start(); return;
      case 'stop': if (!host || !d.session) return; this.#over(); return;
      case 'end': if (host && d.cup) this.#endCup(); return;
      case 'lap': this.#lap(id, m); return;
      case 'done': this.#done(id, m); return;
      default: return;
    }
    this.#room(); this.save();
  }

  /** Car states go straight to everyone else, as long as they come from the browser that drives those cars. */
  binary(id, buf) {
    const S = this.data.session, h = S && readHead(buf);
    if (!h || h.session !== S.n || h.clock > this.#clock() + AHEAD || h.cars.some((c) => this.runners[c.i] !== id)) return;
    for (const c of h.cars) { const e = S.entries[c.i]; if (Number.isFinite(c.progress)) e.prog = c.progress; }
    this.last.set(id, buf); this.seen.set(id, this.io.now()); this.drove.set(id, this.io.now());
    for (const s of this.data.seats) if (s.online && s.id !== id) this.io.send(s.id, buf);
    this.tick();
  }
  /** Seconds since the session's zero. Stands still during a break. */
  #clock() { const S = this.data.session; return ((S.paused ?? this.io.now()) - S.base) / 1000; }

  tick(now0 = false) {
    const now = this.io.now(); if (!now0 && now - this.ticked < 500) return; this.ticked = now;
    this.#quiet(now);
    if (this.#sweep()) { this.#room(); this.#assign(); this.save(); }
    const { session: S, stage: G } = this.data;
    const at = S ?? G; if (at?.ask && !at.paused && now > at.ask.at + ASK) { delete at.ask; this.#asked(); }
    if (S && !S.paused) { if (S.kind !== 'race' && now > S.base + S.limit * 1000) this.#over(); else if (S.endAt && now > S.endAt) this.#over(); }
    else if (G && !G.paused && now >= G.until) this.#stageOver();
    this.#agreed();
  }
  /** Have a look again in `ms`, also if nobody sends anything. */
  #wake(ms) { this.io.wake?.(Math.max(0, ms) + 20); }

  /** A laptop that goes to sleep does not say goodbye. Notice it, so it cannot hold up the race. */
  #quiet(now) {
    const S = this.data.session;
    for (const s of this.data.seats) {
      if (s.bot || !s.online) continue; if (!this.seen.has(s.id)) this.seen.set(s.id, now);
      if (now - this.seen.get(s.id) > (s.away ? SILENT_AWAY : SILENT)) { this.io.close(s.id, 4010); this.drop(s.id); continue; }
      if (S && !S.paused && !s.away && now > S.base && this.runners.includes(s.id) && now - Math.max(S.base, S.since ?? 0, this.drove.get(s.id) ?? 0) > STALLED && this.data.seats.some((q) => q !== s && !q.bot && q.online && !q.away)) { s.away = true; s.awayAt = now; this.#room(); this.#assign(); this.#deadline(); this.save(); }
    }
  }

  #addBot(level) {
    const d = this.data; if (d.seats.length >= d.settings.max) return false;
    const used = new Set(d.seats.filter((s) => s.bot).map((s) => s.rid)), free = Array.from({ length: BOTS }, (_, i) => i).filter((i) => !used.has(i)); if (!free.length) return false;
    d.seats.push({ id: d.nextId++, bot: true, rid: free[Math.floor(this.io.random() * free.length)], level: CHOICES.level.includes(level) ? level : d.settings.level, ready: true, online: true }); return true;
  }

  /** People who are here to see the screen. */
  #here() { return this.data.seats.filter((s) => !s.bot && s.online && !s.away).map((s) => s.id); }
  /** Players who may vote: during a session those in it, otherwise everyone who is here. */
  #voters() { const S = this.data.session, here = this.#here(); return S ? here.filter((id) => S.entries.some((e) => e.id === id && !e.gone)) : here; }
  /** Votes so far, and how many it takes: more than half. */
  #tally(ids) { const v = this.#voters(); return { have: ids.filter((id) => v.includes(id)).length, need: Math.floor(v.length / 2) + 1 }; }

  // --- Practice, qualifying, race ----------------------------------------

  /** Begin with a single race or a championship, on the map from the settings. */
  #start() {
    const d = this.data; d.results = d.final = null; d.cup = d.settings.races > 1 ? { races: d.settings.races, done: 0, played: [], rows: {}, last: null } : null;
    this.#go(d.settings.track === 'random' ? this.#draw() : d.settings.track);
  }
  /** Any map that has not been raced in this championship. */
  #draw() { const list = this.#fresh(); return list[Math.floor(this.io.random() * list.length)] ?? CIRCUITS[0].id; }
  #fresh() { const all = CIRCUITS.map((c) => c.id), played = this.data.cup?.played ?? [], n = Math.floor(played.length / all.length) * all.length, now = played.slice(n); return all.filter((id) => !now.includes(id)); }

  /** On to a map, once every browser has it ready. */
  #go(track) { this.data.next = track; if (this.#allLoaded(track)) this.#first(); else this.#stage('load', { track }); }
  #allLoaded(track) { const here = this.#here(); return this.data.seats.every((s) => !here.includes(s.id) || s.track === track); }
  #loaded() { const G = this.data.stage; if (G?.kind === 'load' && !G.paused && this.#allLoaded(G.track)) this.#first(); }
  #first() { this.data.stage = null; if (this.data.settings.warmup) this.#warm(); else this.#qualify(); }

  #open(kind, entries, wait, extra) {
    const d = this.data; d.sessions = (d.sessions + 1) & 0xffff; this.last.clear();
    d.session = { n: d.sessions, kind, track: d.next, base: this.io.now() + wait * 1000, seed: Math.floor(this.io.random() * 1e6), settings: { ...d.settings, laps: lapsFor(d.settings, d.next) }, entries, ...(d.cup && { no: d.cup.done + 1, of: d.cup.races }), ...extra };
    d.stage = null; this.runners = []; for (const s of d.seats) s.prac = false;
    this.#room(); this.#all({ t: 'session', session: d.session }); this.#assign(); this.#deadline(); this.save();
  }

  /** Who takes part. In a championship that includes players who have only just dropped out: their car waits for them. */
  #field(bots) {
    const now = this.io.now(); let no = 0;
    return this.data.seats.filter((s) => (s.bot ? bots : s.online || (this.data.cup && now - s.offAt < FORGET))).sort((a, b) => a.bot - b.bot)
      .map((s) => ({ id: s.id, bot: s.bot, no: s.bot ? ++no : 0, level: s.level, rid: s.rid ?? -1, name: s.name ?? '', car: s.car ?? null, release: RELEASE, laps: [], done: false, gone: false, prog: 0 }));
  }
  /** Some minutes to get to know the map, for people only. They count for nothing. The clock ends them, so nobody can hold up the others. */
  #warm() { const wait = 2, limit = RELEASE + this.data.settings.warmup * 60; this.#open('warm', this.#field(false), wait, { limit, limitAt: this.io.now() + (wait + limit) * 1000 }); }
  /** Everyone gets one flying lap, all at the same time. Cars drive through each other, so nobody is held up. */
  #qualify() { this.#open('qualify', this.#field(true), 2, { limit: RELEASE + lapOf(this.data.next).most }); }

  #race() {
    const S = this.data.session, order = S.entries.filter((e) => !e.gone).sort(byResult), rows = order.map((e) => ({ id: e.id, time: e.done ? e.time : null, pen: e.pen ?? 0 }));
    if (!order.length) return this.#finish();
    const entries = order.map((e) => ({ id: e.id, bot: e.bot, no: e.no, level: e.level, rid: e.rid, name: e.name, car: e.car, laps: [], done: false, gone: false, prog: 0 }));
    this.#open('race', entries, GRID_TIME, { goAt: 6.7 + this.io.random() * 1.6, quali: rows, votes: [] });
  }

  /** Whatever is on now has ended: on to the next part. */
  #over() { const k = this.data.session.kind; if (k === 'warm') this.#qualify(); else if (k === 'qualify') this.#race(); else this.#finish(); }

  /** One vote to end practice and go on to qualifying. Here the host has one vote like everybody else. */
  #enough(s) { const S = this.data.session; if (S.paused || !this.#voters().includes(s.id)) return; S.go ??= { ids: [], by: s.name }; if (S.go.ids.includes(s.id)) return; S.go.ids.push(s.id); this.#agreed(); }
  /** More than half? Also asked when someone leaves, because then it takes fewer. A reload or a glance at another tab changes nothing: who drops out still counts for a while, and so does their vote. */
  #agreed() {
    const S = this.data.session; if (S?.kind !== 'warm' || !S.go) return; const now = this.io.now(), here = (s) => s && !s.left && ((s.online && !s.away) || now - Math.max(s.offAt ?? 0, s.awayAt ?? 0) < ABSENT);
    const all = S.entries.filter((e) => !e.gone && here(this.seat(e.id))).map((e) => e.id), ids = S.go.ids.filter((id) => all.includes(id)), have = ids.length, need = Math.floor(all.length / 2) + 1;
    if (have >= need && !S.paused) { this.#over(); return; } if (have === S.go.have && need === S.go.need) return;
    if (have) Object.assign(S.go, { ids, have, need }); else delete S.go; this.#zero(); this.save();
  }

  /** Cut the wait short, on the starting grid or between two races: the host decides alone, the others by majority. */
  #skip(s) {
    if (this.data.session?.kind === 'warm') { this.#enough(s); return; }
    const { session: S, stage: G, host } = this.data, now = this.io.now(), grid = S?.kind === 'race' && !S.paused && S.base - now >= SKIP_TO, rest = !S && G && !G.paused && G.kind !== 'load' && G.kind !== 'vote'; if (!grid && !rest) return;
    const boss = host === s.id; if (!boss && !this.#voters().includes(s.id)) return; const at = grid ? S : G; at.votes ??= [];
    if (!at.votes.includes(s.id)) at.votes.push(s.id); const { have, need } = this.#tally(at.votes), go = boss || have >= need;
    if (rest) { if (go) this.#stageOver(); else this.#room(); this.save(); return; }
    if (go) { S.base = now + SKIP_TO; this.#zero(); this.save(); } else this.#all({ t: 'votes', n: S.n, have, need, ids: S.votes });
  }
  /** Tell everyone where the clock is. */
  #zero() { const S = this.data.session; this.#all({ t: 'base', n: S.n, base: S.base, endAt: S.endAt ?? null, paused: S.paused ?? null, ask: S.ask ?? null, go: S.go ?? null }); }

  // --- A break that most players want ---------------------------------------------

  /** One vote for a break, or for going on after it. */
  #ask(s, on) {
    const at = this.data.session ?? this.data.stage; if (!at || at.kind === 'load' || on === !!at.paused || !this.#voters().includes(s.id)) return;
    at.ask ??= { ids: [], by: s.name, at: this.io.now() }; if (at.ask.ids.includes(s.id)) return; at.ask.ids.push(s.id); if (!this.#counted()) { this.#asked(); this.save(); }
  }
  /** Enough votes? Also asked when someone leaves, because then it takes fewer. */
  #counted() {
    const { session: S, stage: G } = this.data, at = S ?? G; if (at?.kind === 'vote' && !at.paused) this.#picked(); if (!at?.ask) return false;
    const now = this.io.now(), { have, need } = this.#tally(at.ask.ids); Object.assign(at.ask, { have, need }); if (have < need) return false; delete at.ask;
    if (!at.paused) at.paused = now;
    else { const gap = now + (S ? RESUME : 0) - at.paused; at.paused = null; if (S) { S.base += gap; S.since = now + RESUME; if (S.endAt) S.endAt += gap; if (S.limitAt) S.limitAt += gap; if (S.absentAt) S.absentAt += gap; } else { G.until += gap; this.#wake(G.until - now); } }
    this.#asked(); this.save(); return true;
  }
  #asked() { if (this.data.session) this.#zero(); else this.#room(); }

  // --- Results and championship ------------------------------------------------------

  #finish() {
    const d = this.data, S = d.session, cup = d.cup, rows = S.kind !== 'race' ? [] : [...S.entries].sort(byResult).map((e, k) => ({ pos: k + 1, id: e.id, bot: e.bot, no: e.no, rid: e.rid, name: e.name, done: e.done, time: e.time ?? null, pen: e.pen ?? 0, best: e.best ?? (e.laps.length ? Math.min(...e.laps) : null), clean: e.best != null, stops: e.stops ?? 0, laps: e.laps.length }));
    d.session = null; d.results = rows.length ? { n: S.n, track: S.track, laps: S.settings.laps, rows } : null; this.runners = []; this.last.clear();
    for (const s of d.seats) if (!s.bot) s.ready = false;
    if (cup && d.results) { this.#score(S, rows); Object.assign(d.results, { no: cup.done, of: cup.races }); }
    this.#all({ t: 'results', results: d.results });
    if (cup) { if (d.results) this.#stage('result'); else this.#endCup(); return; }
    this.#sweep(); this.#room(); this.save();
  }

  /** Points as in Formula 1: 25 for the winner down to 1 for tenth place, and one for the fastest lap. Only for cars that finished. */
  #score(S, rows) {
    const cup = this.data.cup, home = rows.filter((q) => q.done), fast = home.filter((q) => q.clean).sort((a, b) => a.best - b.best)[0];
    for (const q of rows) {
      q.fast = q === fast; q.pts = (q.done ? POINTS[q.pos - 1] ?? 0 : 0) + (q.fast ? FASTEST_POINT : 0); const e = S.entries.find((x) => x.id === q.id);
      const row = (cup.rows[q.id] ??= { id: q.id, pts: 0, wins: 0, pods: 0, fast: 0, places: [] }); Object.assign(row, { bot: q.bot, no: q.no, rid: q.rid, name: q.name, car: e.car, gain: q.pts });
      row.pts += q.pts; if (q.done) { row.places.push(q.pos); if (q.pos === 1) row.wins++; if (q.pos <= 3) row.pods++; } if (q.fast) row.fast++;
    }
    for (const id in cup.rows) if (!rows.some((q) => q.id === +id)) cup.rows[id].gain = 0;
    cup.done++; cup.played.push(S.track);
  }

  /** Something everybody looks at together, for a set time. */
  #stage(kind, extra = {}) { const d = this.data; d.stage = { kind, until: this.io.now() + STAGE[kind], ...extra }; this.#room(); this.save(); this.#wake(STAGE[kind]); }

  #stageOver() {
    const d = this.data, G = d.stage, cup = d.cup;
    if (G.kind === 'load') this.#first();
    else if (G.kind === 'result') { if (cup.done >= cup.races) this.#stage('podium'); else this.#stage('table'); }
    else if (G.kind === 'table') this.#stage('vote', { picks: {}, open: this.#fresh() });
    else if (G.kind === 'vote') this.#go(this.#winner());
    else { // the podium was the end
      d.final = { races: cup.done, rows: table(cup.rows) }; d.cup = d.stage = null; this.#all({ t: 'final', final: d.final }); this.#sweep(); this.#room(); this.save();
    }
  }

  /** A vote for the next map, or for 'random'. */
  #pick(s, id) {
    const G = this.data.stage; if (G?.kind !== 'vote' || G.paused || !this.#voters().includes(s.id) || !(id === 'random' || G.open.includes(id)) || G.picks[s.id] === id) return;
    G.picks[s.id] = id; this.#picked(); this.#room(); this.save();
  }
  /** Once everybody has voted there is no need to wait any longer. */
  #picked() { const G = this.data.stage, now = this.io.now(), who = this.#voters(); if (who.length && who.every((id) => G.picks[id]) && G.until > now + SKIP_TO) { G.until = now + SKIP_TO; this.#wake(SKIP_TO); } }
  /** Most votes win. A tie, or no votes at all, is left to chance. */
  #winner() {
    const G = this.data.stage, n = {}; for (const id of Object.values(G.picks)) n[id] = (n[id] ?? 0) + 1; const top = Math.max(0, ...Object.values(n)), best = Object.keys(n).filter((id) => n[id] === top), id = best[Math.floor(this.io.random() * best.length)] ?? 'random';
    return id === 'random' ? this.#draw() : id;
  }

  /** The host ends the championship early. What has been raced so far decides. */
  #endCup() {
    const d = this.data; d.session = null; this.runners = []; this.last.clear();
    if (d.cup.done) { if (d.stage?.kind !== 'podium') this.#stage('podium'); return; }
    d.cup = d.stage = null; this.#all({ t: 'results', results: null }); this.#sweep(); this.#room(); this.save();
  }

  // --- The end of a session ------------------------------------------------------------

  /** A session goes on until the last car is home, or the time after the winner is up. */
  #check() { const S = this.data.session; if (S && S.entries.every((e) => e.done || e.gone)) this.#over(); else this.#deadline(); }

  /** The one who drives this car is not here. */
  #lost(e) { if (e.bot) return false; const s = this.seat(e.id); return !s?.online || s.away; }

  /** When the cars that are still on the road all wait for a player who is away, the others need not wait for long. */
  #deadline() {
    const S = this.data.session; if (!S) return; const left = S.entries.filter((e) => !e.done && !e.gone), alone = left.length > 0 && left.length < S.entries.length && left.every((e) => this.#lost(e)) && this.#here().length > 0;
    if (alone) S.absentAt ??= this.io.now() + ABSENT; else S.absentAt = null;
    const at = Math.min(S.limitAt ?? Infinity, S.absentAt ?? Infinity), to = at === Infinity ? null : at; if (to === (S.endAt ?? null)) return;
    S.endAt = to; this.#all({ t: 'end', n: S.n, at: to }); if (to) this.#wake(to - this.io.now());
  }

  #mine(id, m) { const S = this.data.session, e = S && m.n === S.n ? S.entries[m.i] : null; return e && !e.done && !e.gone && this.runners[m.i] === id ? e : null; }

  #lap(id, m) {
    const e = this.#mine(id, m), t = +m.time; if (!e || !(t > 20 && t < 3600) || e.laps.length >= 60) return;
    e.laps.push(t); if (m.ok && t > lapOf(this.data.session.track).least && !(e.best < t)) e.best = t;
    this.#all({ t: 'lap', n: m.n, i: m.i, time: t, ok: !!m.ok, best: e.best ?? null }); this.save();
  }

  #done(id, m) {
    const S = this.data.session, e = this.#mine(id, m), pen = Math.min(255, Math.max(0, +m.pen || 0)); let t = +m.time; if (!e || S.kind === 'warm' || !Number.isFinite(t)) return; const { least } = lapOf(S.track);
    // The browser times its own cars to the physics step; the server only checks that the claim fits the clock.
    if (S.kind === 'race') { const real = this.#clock() - S.goAt; if (real < least * S.settings.laps) return; if (Math.abs(t - real - pen) > 4) t = real + pen; } else if (S.kind === 'qualify' && !(t > least)) return;
    Object.assign(e, { done: true, time: t, pen, stops: Math.min(99, m.stops | 0) });
    this.#all({ t: 'done', n: S.n, i: m.i, time: t, pen });
    // The winner is home: from now on the clock runs for everyone else.
    if (S.kind === 'race') S.limitAt ??= this.io.now() + S.settings.limit * 60e3;
    this.save(); this.#check();
  }

  // --- Which browser drives which car ---------------------------------------

  /** Each player drives their own car, and nobody else does while they are away: 0. Bots are driven by the host's browser or the next one that is there. */
  #runners() {
    const d = this.data, p = d.seats.filter((s) => !s.bot && s.online), here = p.filter((s) => !s.away), pool = here.length ? here : p, boss = pool.find((s) => s.id === d.host) ?? pool[0];
    return d.session.entries.map((e) => (e.gone ? 0 : pool.some((s) => s.id === e.id) ? e.id : e.bot ? boss?.id ?? 0 : 0));
  }
  #assign() { const S = this.data.session; if (!S) return; const r = this.#runners(); if (r.length === this.runners.length && r.every((v, i) => v === this.runners[i])) return;
    for (const id of new Set(r)) if (id && !this.runners.includes(id)) this.drove.set(id, this.io.now()); this.runners = r; this.#all({ t: 'run', n: S.n, r }); }

  #all(m) { for (const s of this.data.seats) if (!s.bot && s.online) this.io.send(s.id, m); }
  #room() {
    const d = this.data, cup = d.cup && { races: d.cup.races, done: d.cup.done, played: d.cup.played, rows: table(d.cup.rows) };
    this.#all({ t: 'room', room: { code: d.code, host: d.host, phase: this.phase, settings: d.settings, seats: d.seats.map(({ token, offAt, awayAt, ...s }) => s), stage: d.stage, cup, results: d.stage ? d.results : null } });
  }
}

/** Finished cars by time, then the rest by how far they got. Cars that left are last. */
const byResult = (a, b) => (a.gone - b.gone) || (b.done - a.done) || (a.done ? a.time - b.time : (b.prog ?? 0) - (a.prog ?? 0));

/** The standings: most points first. A tie goes to whoever has more wins, then more second places, and so on. */
export function table(rows) {
  const count = (q) => { const n = Array(MAX_CARS).fill(0); for (const p of q.places) n[p - 1]++; return n; };
  return Object.values(rows).map((q) => ({ q, n: count(q) })).sort((a, b) => { if (a.q.pts !== b.q.pts) return b.q.pts - a.q.pts; const i = a.n.findIndex((v, k) => v !== b.n[k]); return i < 0 ? a.q.id - b.q.id : b.n[i] - a.n[i]; }).map(({ q }, k) => ({ ...q, pos: k + 1 }));
}
