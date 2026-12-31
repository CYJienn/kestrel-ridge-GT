// The Cloudflare Worker: serves the game, makes rooms, and keeps each room in its own Durable Object.
import { DurableObject, exports } from 'cloudflare:workers';
import { RoomCore } from './room.js';
import { CODE_CHARS, CODE_LEN, HEAD, REC, MAX_CARS, cleanCode } from '../src/net/protocol.js';

const EMPTY_FOR = 10 * 60e3; // an empty room is deleted after this long
const SAVE_EVERY = 1000;     // ms. Several changes in one second are written to storage together, because the free plan counts every write.
const WORDS = 150, WORDS_PER_S = 10; // text messages a browser may send at once, and how fast that comes back. The host's browser reports the laps of up to 23 bots.
const SAFE = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains', 'Cache-Control': 'no-store' };
const json = (body, status = 200) => Response.json(body, { status, headers: SAFE });
const newCode = () => Array.from(crypto.getRandomValues(new Uint32Array(CODE_LEN)), (v) => CODE_CHARS[v % CODE_CHARS.length]).join('');

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === '/api/rooms' && request.method === 'POST') {
      if (Number(request.headers.get('Content-Length')) > 2000) return json({ error: 'That is too much for a room.' }, 413);
      const free = await env.NEW_ROOM.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'unknown' });
      if (!free.success) return json({ error: 'Too many new rooms from your network. Wait a minute and try again.' }, 429);
      const settings = await request.json().catch(() => ({}));
      for (let k = 0; k < 5; k++) { const code = newCode(); if (await exports.RaceRoom.getByName(code).create(code, settings)) return json({ code }); }
      return json({ error: 'Could not make a room. Try again.' }, 503);
    }
    const m = path.match(/^\/api\/rooms\/([A-Za-z0-9]+)(\/ws)?$/);
    if (m && m[1].length === CODE_LEN) {
      const room = exports.RaceRoom.getByName(cleanCode(m[1]));
      if (m[2]) return room.fetch(request);
      const info = await room.info(); return info ? json(info) : json({ error: 'No such room.' }, 404);
    }
    return json({ error: 'Not found.' }, 404);
  },
};

export class RaceRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.room = null; this.socks = new Map(); this.rate = new Map(); this.savedAt = 0; this.saving = null;
    ctx.blockConcurrencyWhile(async () => {
      const data = await ctx.storage.get('room'); if (!data) return;
      // Sockets survive while the object sleeps, but not a restart. Match them up with the seats again.
      for (const ws of ctx.getWebSockets()) { const id = ws.deserializeAttachment()?.id; if (id) this.socks.set(id, ws); }
      for (const s of data.seats) if (!s.bot && s.online && !this.socks.has(s.id)) { s.online = false; s.offAt = Date.now(); }
      this.room = new RoomCore(this.#io(), data);
    });
  }

  #io() {
    return {
      now: () => Date.now(), random: () => Math.random(),
      send: (id, m) => { const ws = this.socks.get(id); if (!ws) return; try { ws.send(m instanceof ArrayBuffer ? m : JSON.stringify(m)); } catch { /* closing */ } },
      close: (id, code) => { const ws = this.socks.get(id); this.socks.delete(id); if (ws) { ws.serializeAttachment({ id: 0 }); try { ws.close(code); } catch { /* closed */ } } },
      wake: (ms) => setTimeout(() => this.room?.tick(true), ms),
      save: (data) => {
        if (this.saving) return; const put = () => { this.saving = null; this.savedAt = Date.now(); this.ctx.storage.put('room', data); }, wait = this.savedAt + SAVE_EVERY - Date.now();
        if (wait > 0) this.saving = setTimeout(put, wait); else put();
      },
    };
  }

  async create(code, settings) {
    if (this.room) return false;
    this.room = RoomCore.create(this.#io(), code, settings); await this.ctx.storage.setAlarm(Date.now() + EMPTY_FOR); return true;
  }
  info() { return this.room?.info() ?? null; }

  fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server); server.serializeAttachment({ id: 0 });
    if (!this.room) server.close(4004);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, data) {
    if (!this.room) { ws.close(4004); return; }
    const id = ws.deserializeAttachment()?.id, text = typeof data === 'string';
    if (text ? data.length > 4096 : data.byteLength > HEAD + REC * MAX_CARS) { ws.close(1009); return; }
    // A normal player sends about 21 messages a second.
    const now = Date.now(), sec = Math.floor(now / 1000), r = this.rate.get(ws) ?? { sec, n: 0, words: WORDS, at: now }; this.rate.set(ws, r); if (r.sec !== sec) { r.sec = sec; r.n = 0; } if (++r.n > 200) { ws.close(1008); return; }
    if (text) { r.words = Math.min(WORDS, r.words + ((now - r.at) / 1000) * WORDS_PER_S) - 1; r.at = now; if (r.words < 0) { ws.close(1008); return; } }
    if (!text) { if (id) this.room.binary(id, data); return; }
    let m; try { m = JSON.parse(data); } catch { return; }
    if (id) { this.room.message(id, m); return; }
    if (m?.t !== 'hello') return;
    const got = this.room.join(m); if (got.error) { ws.close(got.error); return; }
    ws.serializeAttachment({ id: got.id }); this.socks.set(got.id, ws); this.ctx.storage.deleteAlarm(); this.room.welcome(got.id);
  }

  webSocketClose(ws) { this.#gone(ws); try { ws.close(); } catch { /* already closed */ } }
  webSocketError(ws) { this.#gone(ws); }
  #gone(ws) {
    const id = ws.deserializeAttachment()?.id; this.rate.delete(ws);
    if (id && this.socks.get(id) === ws) { this.socks.delete(id); this.room?.drop(id); }
    if (!this.socks.size) this.ctx.storage.setAlarm(Date.now() + EMPTY_FOR);
  }

  async alarm() { if (this.socks.size) return; clearTimeout(this.saving); this.saving = null; this.room = null; await this.ctx.storage.deleteAll(); }
}
