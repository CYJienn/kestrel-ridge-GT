// A room without a server: the same rules, run in this browser, for racing alone against bots.
import { RoomCore } from '../../server/room.js';
import { VERSION, cleanSettings, CHOICES, ROOM_DEFAULTS, MAX_CARS } from './protocol.js';

/** Stands in for Connection. Its clock only moves when told to, so the race can be paused and a slow computer misses nothing. */
export class LocalConnection {
  constructor({ me, on, settings, levels = [] }) {
    Object.assign(this, { on, ms: Date.now(), queue: [], over: false, rtt: 0, up: true });
    this.core = RoomCore.create({ now: () => this.ms, random: Math.random, send: (id, m) => this.#post(m), close: () => {}, save: () => {} }, 'SOLO', settings);
    this.id = this.core.join({ v: VERSION, token: 'solo-player', ...me() }).id; on.status?.('open'); this.core.welcome(this.id);
    for (const level of levels) this.core.message(this.id, { t: 'bot', n: 1, level });
  }
  now() { return this.ms; }
  /** Let `s` seconds go by. */
  advance(s) { this.ms += s * 1000; this.core.seen.set(this.id, this.ms); this.core.tick(); }
  send(m) { if (this.over) return false; this.core.message(this.id, JSON.parse(JSON.stringify(m))); return true; }
  sendCars(buf) { if (!this.over) this.core.binary(this.id, buf); }
  /** From the top, with a new qualifying session. */
  restart() { Object.assign(this.core.data, { session: null, stage: null, cup: null }); this.send({ t: 'start' }); }
  close() { this.over = true; }

  /** Messages arrive as copies and a moment later, as they would over a network, so nobody shares data by accident. */
  #post(m) {
    if (m instanceof ArrayBuffer) return; this.queue.push(JSON.stringify(m)); if (this.queue.length > 1) return;
    queueMicrotask(() => { while (this.queue.length) { const q = JSON.parse(this.queue[0]); try { if (!this.over) this.on.message(q); } finally { this.queue.shift(); } } });
  }
}

// --- What the player last set up, kept in the browser ------------------------
const KEY = 'krgt.solo';
/** `s` are the player's general settings. The first time, they say how to begin. */
export function loadSolo(s, store = globalThis.localStorage) {
  let p = null; try { p = JSON.parse(store.getItem(KEY)); } catch { /* unreadable or private mode */ }
  const settings = cleanSettings({ laps: s.laps, level: s.level, max: s.rivals + 1, ...p?.settings, weather: s.weather, time: s.time, wear: s.wear, track: s.track, cny: s.cny }, ROOM_DEFAULTS), ok = (l) => CHOICES.level.includes(l);
  const levels = Array.isArray(p?.levels) ? p.levels.filter(ok) : Array.from({ length: settings.max - 1 }, () => settings.level);
  return { settings, levels: levels.slice(0, Math.min(MAX_CARS, settings.max) - 1) };
}
export function saveSolo(room, store = globalThis.localStorage) { try { store.setItem(KEY, JSON.stringify({ settings: room.settings, levels: room.seats.filter((q) => q.bot).map((q) => q.level) })); } catch { /* private mode */ } }
