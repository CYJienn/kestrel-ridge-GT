// Records a race and picks its best moments, so they can be shown next to the results. No rendering in here.
import { clamp, lerp } from './math.js';

const HZ = 15, W = 17, BLOCK = 30;       // frames a second, numbers per car and frame, frames per block of memory
const BEFORE = 3.4, AFTER = 2.8;         // seconds around the moment that a clip shows
const RPM = 60 / (2 * Math.PI);

export class Recorder {
  constructor(race, { maxBytes = 28e6 } = {}) {
    const n = race.entries.length; Object.assign(this, { race, n, hits: [], size: n * W, blocks: [], next: race.goAt - 2.5, maxBlocks: Math.max(24, Math.floor(maxBytes / (n * W * BLOCK * 4))) });
    this.best = race.entries.map(() => []); this.ahead = new Int8Array(n * n); this.beside = new Uint8Array(n * n); this.was = race.entries.map(() => ({ done: false, top: 0, slide: -99, off: -99, hit: -99 }));
  }

  /** After every physics step. */
  tick() {
    const R = this.race, t = R.clock; if (t < this.next) return; this.next = Math.max(this.next + 1 / HZ, t);
    let b = this.blocks.at(-1); if (!b || b.n === BLOCK) { if (this.blocks.length >= this.maxBlocks) this.#prune(t); this.blocks.push((b = { n: 0, times: new Float32Array(BLOCK), data: new Float32Array(BLOCK * this.size) })); }
    const D = b.data; let o = b.n * this.size; b.times[b.n++] = t;
    for (const e of R.entries) {
      const c = e.car; D[o] = c.x; D[o + 1] = c.y; D[o + 2] = c.z; for (let i = 0; i < 4; i++) { D[o + 3 + i] = c.q[i]; D[o + 13 + i] = c.wheels[i].comp; }
      D[o + 7] = c.steer; D[o + 8] = c.throttle; D[o + 9] = c.ctl.brake; D[o + 10] = c.rpm; D[o + 11] = c.gear; D[o + 12] = e.gone ? 1 : 0; o += W;
    }
    if (R.running) this.#watch(t);
  }

  /** Two cars touched. */
  hit(car, other, v) {
    const t = this.race.clock, E = this.race.entries, a = E.indexOf(car.entry), b = E.indexOf(other?.entry); if (a < 0 || b < 0 || v < 2.5) return; if (this.hits.length < 4000) this.hits.push({ t, i: a, j: b, v });
    for (const [i, j] of [[a, b], [b, a]]) if (t - this.was[i].hit > 6 && !E[i].done) { this.was[i].hit = t; this.#add(i, { kind: 'contact', t, score: 3 + Math.min(4, v * 0.4), other: j }); }
  }

  /** Keep the three best moments of each car, not too close together. */
  #add(i, m) {
    const L = this.best[i], near = L.findIndex((q) => Math.abs(q.t - m.t) < 5); m.lap = clamp(this.race.entries[i].lap, 1, this.race.opt.laps);
    if (near >= 0) { if (L[near].score >= m.score) return; L.splice(near, 1); }
    L.push(m); L.sort((a, b) => b.score - a.score); if (L.length > 3) L.pop();
  }

  #watch(t) {
    const R = this.race, E = R.entries, n = this.n, T = R.track;
    for (let i = 0; i < n; i++) {
      const e = E[i], c = e.car, w = this.was[i]; if (e.gone) continue;
      if (e.done) { if (!w.done) { w.done = true; const pos = E.filter((q) => q.done).length; this.#add(i, { kind: 'finish', t, score: pos === 1 ? 9 : pos <= 3 ? 4.2 : 3.2, pos }); } continue; }
      if (c.speed > w.top + 0.5 && c.speed > 50) { w.top = c.speed; const L = this.best[i], k = L.findIndex((m) => m.kind === 'speed'); if (k >= 0) L.splice(k, 1); this.#add(i, { kind: 'speed', t, score: 1.5, v: c.speed }); }
      if (Math.abs(c.beta) > 0.42 && c.speed > 14 && t - w.slide > 8) { w.slide = t; this.#add(i, { kind: 'slide', t: t + 0.6, score: 3 + Math.min(2.5, Math.abs(c.beta) * 2.5) }); }
      if (Math.abs(c.proj.d) > T.hw[c.proj.i] + 2.5 && c.speed > 18 && t - w.off > 10 && !R.inPitLane(c)) { w.off = t; this.#add(i, { kind: 'off', t: t + 0.4, score: 2.4 + c.speed / 40 }); }
      for (let j = i + 1; j < n; j++) {
        const f = E[j]; if (f.gone || f.done) continue; const k = i * n + j, d = e.progress - f.progress;
        // Who is ahead only changes once a car is clear by a few metres, so two cars side by side do not count as ten overtakes.
        if (Math.abs(d) > 4) { const s = Math.sign(d); if (this.ahead[k] && this.ahead[k] !== s && Math.abs(d) < 30) this.#pass(s > 0 ? i : j, s > 0 ? j : i, t); this.ahead[k] = s; this.beside[k] = 0; }
        else if (Math.abs(c.proj.d - f.car.proj.d) < 5 && c.speed > 25 && ++this.beside[k] === HZ * 1.5) { this.#add(i, { kind: 'battle', t, score: 3.4, other: j }); this.#add(j, { kind: 'battle', t, score: 3.4, other: i }); }
      }
    }
  }
  #pass(i, j, t) {
    const R = this.race, a = R.entries[i], b = R.entries[j]; if (a.car.speed < 12 || a.pit || b.pit || R.inPitLane(b.car)) return;
    const pos = R.entries.filter((q) => !q.gone && (q.done || q.progress > a.progress)).length + 1, first = t < R.goAt + 12;
    this.#add(i, { kind: 'pass', t: t - 0.8, score: 5 + (pos === 1 ? 3 : pos <= 3 ? 1.5 : 0) - (b.car.speed < 12 ? 2 : 0) - (first ? 1.5 : 0) + 0.6 * (a.lap / R.opt.laps), other: j, pos });
  }

  /** Out of room: forget what no clip needs. */
  #prune(now) { this.blocks = this.blocks.filter((b) => { const a = b.times[0], z = b.times[b.n - 1]; return z > now - 12 || a < this.race.goAt + 7 || this.best.some((L) => L.some((m) => z > m.t - BEFORE - 0.5 && a < m.t + AFTER + 0.5)); }); }

  get from() { return this.blocks[0]?.times[0] ?? 0; }
  get to() { const b = this.blocks.at(-1); return b ? b.times[b.n - 1] : 0; }

  /** The start, then every car in the given order with its best moment. A small field gets two each. */
  clips(order = this.race.order) {
    if (this.blocks.length < 2) return []; const E = this.race.entries, name = (j) => E[j]?.name ?? '', P = (p) => `P${p}`, out = [], per = order.length <= 3 ? 3 : order.length <= 6 ? 2 : 1;
    const text = (m) => ({ pass: () => `Passes ${name(m.other)} for ${P(m.pos)}`, contact: () => `Contact with ${name(m.other)}`, battle: () => `Side by side with ${name(m.other)}`, slide: () => 'Catches a big slide', off: () => 'Runs wide', speed: () => `Top speed, ${Math.round(m.v * 3.6)} km/h`, finish: () => (m.pos === 1 ? 'Wins the race' : `Crosses the line ${P(m.pos)}`), last: () => 'Last seen on track' })[m.kind]();
    const clip = (i, m, a = BEFORE, b = AFTER) => { const t0 = clamp(m.t - a, this.from, this.to), t1 = clamp(m.t + b, this.from, this.to); if (t1 - t0 > 1.5) out.push({ i, kind: m.kind, t: m.t, t0, t1, lap: m.lap, text: text(m), other: m.other ?? -1 }); };
    out.push({ i: E.indexOf(this.race.entries[0]), kind: 'start', t: this.race.goAt, t0: Math.max(this.from, this.race.goAt - 1.5), t1: Math.min(this.to, this.race.goAt + 5.5), lap: 1, text: 'The start', other: -1 });
    order.forEach((e, rank) => {
      const i = E.indexOf(e); if (i < 0) return; let L = this.best[i].slice(0, rank ? per : Math.max(2, per)).sort((a, b) => a.t - b.t); if (!L.length) L = [{ kind: e.done ? 'speed' : 'last', t: this.to - AFTER, lap: clamp(e.lap, 1, this.race.opt.laps), v: this.was[i].top }];
      for (const m of L) clip(i, m);
    });
    return out;
  }

  /** The two recorded frames around a moment, and how far between them it is. */
  at(t) {
    const B = this.blocks; let lo = 0, hi = B.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (B[m].times[0] <= t) lo = m; else hi = m - 1; }
    const b = B[lo]; let k = b.n - 1; while (k > 0 && b.times[k] > t) k--; const last = k === b.n - 1, b2 = last ? B[lo + 1] ?? b : b, k2 = last ? (b2 === b ? k : 0) : k + 1, ta = b.times[k], tb = b2.times[k2], span = tb - ta;
    return { a: b.data, ao: k * this.size, b: b2.data, bo: k2 * this.size, span, f: span > 0 && span < 0.4 ? clamp((t - ta) / span, 0, 1) : 0 };
  }

  /** What the tires of the car on show did was not recorded. Work it out from how it slid and where it was, so that it can be heard. */
  #tires(c) {
    const T = this.race.track, slip = Math.abs(c.beta) - 0.09, p = {}; T.project(c.x, c.z, c.proj.i, p); const type = Math.abs(p.d) < T.hw[p.i] + 0.6 ? 0 : T.surface(c.x, c.z, p.i, (this.surf ??= { i: 0, f: 0, s: 0, d: 0 })).type;
    for (const w of c.wheels) { w.surf.type = type; w.surf.damp = type ? 0 : T.dampAt(p.s, p.d); w.load = 3300; w.slideV = Math.abs(c.vl); w.rho = slip > 0 && c.speed > 8 ? 0.92 + slip * 4 : c.ctl.brake > 0.9 && c.speed > 20 ? 1.05 : 0; if (!w.slideV && w.rho) w.slideV = 1; }
  }

  /** Put every car where it was at time `t`; `dt` turns the wheels on. `hear` is the car on show. */
  apply(t, dt = 0, hear = null) {
    const s = this.at(t), q = [0, 0, 0, 1], { a, b, f } = s, live = s.span > 0 && s.span < 0.4;
    this.race.entries.forEach((e, i) => {
      const c = e.car, o = s.ao + i * W, p = s.bo + i * W, v = (k) => lerp(a[o + k], b[p + k], f); let dot = 0, l = 0; for (let k = 3; k < 7; k++) dot += a[o + k] * b[p + k]; for (let k = 0; k < 4; k++) { q[k] = lerp(a[o + 3 + k], dot < 0 ? -b[p + 3 + k] : b[p + 3 + k], f); l += q[k] * q[k]; } l = Math.sqrt(l) || 1; for (let k = 0; k < 4; k++) q[k] /= l;
      const d = (k) => (live ? (b[p + k] - a[o + k]) / s.span : 0); c.pose(v(0), v(1), v(2), q, d(0), d(1), d(2));
      c.steer = v(7); c.throttle = v(8); c.ctl.brake = v(9); c.engineW = v(10) / RPM; if (dt && a[o + 11] !== c.gear) { c.shifted = Math.sign(a[o + 11] - c.gear); c.pause = 0.06; } c.pause = Math.max(0, (c.pause ?? 0) - dt); c.gear = a[o + 11]; e.gone = a[o + 12] > 0; c.out = false; c.shiftT = c.pause;
      c.wheels.forEach((w, k) => { w.comp = v(13 + k); w.omega = c.vf / c.spec.radius; w.spin += w.omega * dt; w.steer = w.front ? c.steer : 0; w.slideV = 0; w.rho = 0; w.surf.type = 0; }); if (e === hear) this.#tires(c);
    });
  }
}

/** Plays the clips one after the other, over and over. */
export class Replay {
  constructor(recorder, clips) { this.rec = recorder; this.clips = clips; this.play(0); }
  get clip() { return this.clips[this.k]; }
  get entry() { return this.rec.race.entries[this.clip.i]; }
  /** Trackside, or right behind the car when that shows more. */
  get view() { const c = this.clip; return c.kind === 'start' ? 'tv' : c.kind === 'pass' || c.kind === 'battle' ? (this.k % 3 === 2 ? 'tv' : 'far') : c.kind === 'speed' ? 'chase' : 'tv'; }
  /** Speed of the picture: contacts, slides and the finish are shown in slow motion. */
  get slow() { const c = this.clip; return ['contact', 'finish', 'slide'].includes(c.kind) && Math.abs(this.t - c.t) < 0.7 ? 0.4 : 1; }
  play(k) { this.k = ((k % this.clips.length) + this.clips.length) % this.clips.length; this.t = this.clip.t0; this.cut = true; this.rec.apply(this.t); }
  update(dt) {
    const c = this.clip, { slow } = this; this.t += dt * slow;
    if (this.t >= c.t1) this.play(this.k + 1); else this.rec.apply(this.t, dt * slow, this.entry);
  }
  get done() { const c = this.clip; return (this.t - c.t0) / (c.t1 - c.t0); }
}
