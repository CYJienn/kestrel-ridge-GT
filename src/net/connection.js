import { VERSION, CLOSED } from './protocol.js';

const RETRY = [300, 800, 1500, 3000, 5000], GIVE_UP = 90e3, SILENT = 9000; // ms

/** The line to a room: joins, keeps a shared clock, and comes back by itself after a dropout. */
export class Connection {
  /** `on.message(m)`, `on.cars(buffer)`, `on.status('open' | 'lost' | 'closed', text)`. `me()` returns the current { name, car }. */
  constructor({ url, token, me, on, WebSocket = globalThis.WebSocket }) {
    Object.assign(this, { url, token, me, on, WS: WebSocket }); this.offset = null; this.rtt = 0; this.samples = []; this.tries = 0; this.over = false; this.lostAt = 0;
    this.#open();
  }

  /** Server time in milliseconds. */
  now() { return performance.now() + (this.offset ?? Date.now() - performance.now()); }
  get up() { return this.ws?.readyState === 1 && this.joined; }
  send(m) { if (!this.up) return false; this.ws.send(JSON.stringify(m)); return true; }
  /** Positions are only worth sending fresh. If the line is clogged, skip this one. */
  sendCars(buf) { if (this.up && this.ws.bufferedAmount < 20000) this.ws.send(buf); }

  close() { this.over = true; clearTimeout(this.timer); clearInterval(this.pinger); if (this.up) this.send({ t: 'leave' }); try { this.ws?.close(1000); } catch { /* not open yet */ } }

  #open() {
    const ws = (this.ws = new this.WS(this.url)); ws.binaryType = 'arraybuffer'; this.joined = false;
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', v: VERSION, token: this.token, ...this.me() }));
    ws.onmessage = ({ data }) => {
      if (this.ws !== ws || this.over) return; this.heard = performance.now(); if (typeof data !== 'string') { this.on.cars(data); return; }
      const m = JSON.parse(data);
      if (m.t === 'pong') { this.#pong(m); return; }
      if (m.t === 'welcome') { this.joined = true; this.tries = 0; this.lostAt = 0; if (this.offset === null) this.offset = m.now - performance.now(); this.samples = []; this.#ping(); this.on.status('open'); }
      this.on.message(m);
    };
    ws.onclose = (e) => this.#closed(ws, e.code);
  }

  #closed(ws, code) {
    if (this.ws !== ws || this.over) return; clearInterval(this.pinger); this.joined = false; this.ws = null;
    if (CLOSED[code]) { this.over = true; this.on.status('closed', CLOSED[code]); return; }
    this.lostAt ||= performance.now();
    if (performance.now() - this.lostAt > GIVE_UP) { this.over = true; this.on.status('closed', 'The connection to the room was lost.'); return; }
    this.on.status('lost'); this.timer = setTimeout(() => this.#open(), RETRY[Math.min(this.tries++, RETRY.length - 1)]);
  }

  #ping() {
    let n = 0, asked = 0; clearInterval(this.pinger); this.heard = performance.now();
    const go = () => {
      // The server answers every ping. If it has gone quiet, the line is dead even if the browser has not noticed.
      const ws = this.ws; if (ws && asked > this.heard && performance.now() - asked > SILENT) { try { ws.close(); } catch { /* dead anyway */ } this.#closed(ws, 0); return; }
      if (asked <= this.heard) asked = performance.now(); if (this.up) this.ws.send(JSON.stringify({ t: 'ping', c: performance.now() })); };
    go(); const quick = setInterval(() => { go(); if (++n > 5) clearInterval(quick); }, 200); this.pinger = setInterval(go, 2500);
  }
  /** The reply with the shortest round trip says most about the clock. */
  #pong({ c, s }) {
    const now = performance.now(), rtt = now - c; this.samples.push({ rtt, off: s + rtt / 2 - now }); if (this.samples.length > 12) this.samples.shift();
    const best = this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)), gap = best.off - this.offset; this.rtt = best.rtt;
    this.offset = Math.abs(gap) > 150 ? best.off : this.offset + gap * 0.3; // ease small changes in, so the race does not stutter
  }
}
