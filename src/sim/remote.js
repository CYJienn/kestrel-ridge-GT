import { clamp, wrapAngle } from './math.js';
import { FLAG } from '../net/protocol.js';

const N = 256, KEYS = ['x', 'z', 'yaw', 'vx', 'vz', 'wy'];
const STALE = 0.7, LOST = 1.5; // seconds without news

/**
 * A car driven on another computer. It runs the same physics here with the controls last heard of, so it is shown where it
 * is now and not where it was when the message left. Each message says where the car really was a moment ago. That is compared
 * with where it was here at that same moment, and the difference is worked off over about a tenth of a second.
 */
export class Remote {
  constructor(car) {
    this.car = car; this.t = new Float64Array(N); this.h = Object.fromEntries(KEYS.map((k) => [k, new Float64Array(N)]));
    this.n = 0; this.heard = -Infinity; this.flags = 0; this.ctl = { steer: 0, throttle: 0, brake: 1, handbrake: 1 };
    this.moved = Object.fromEntries(KEYS.map((k) => [k, 0])); // corrections made so far
    this.err = Object.fromEntries(KEYS.map((k) => [k, 0])); // corrections still to make
  }
  forget() { this.n = 0; for (const k of KEYS) this.err[k] = 0; }
  ghost(clock) { return !!(this.flags & FLAG.ghost) || (this.heard > -Infinity && clock - this.heard > LOST); }

  /** Before each physics step. */
  drive(clock) {
    const c = this.car.ctl, quiet = clock - this.heard > STALE;
    c.steer = this.ctl.steer; c.throttle = quiet ? 0 : this.ctl.throttle; c.brake = quiet ? Math.max(0.35, this.ctl.brake) : this.ctl.brake; c.handbrake = this.ctl.handbrake;
  }

  /** After each physics step: work off some of the error, then note where the car is. */
  follow(clock, dt) {
    const c = this.car, e = this.err, m = this.moved, a = 1 - Math.exp(-dt * 9), b = 1 - Math.exp(-dt * 16);
    for (const k of KEYS) { const d = e[k] * (k === 'x' || k === 'z' || k === 'yaw' ? a : b); e[k] -= d; m[k] += d; if (k === 'yaw') c.turn(d); else c[k] += d; }
    const i = this.n++ % N; this.t[i] = clock; for (const k of KEYS) this.h[k][i] = c[k] - m[k];
  }

  /** `s` is one car from a message, `clock` the race time it was true. */
  receive(s, clock, now) {
    if (clock <= this.heard) return;
    const first = this.heard === -Infinity, c = this.car; this.last = s; this.heard = clock; this.flags = s.flags;
    Object.assign(this.ctl, { steer: s.steer, throttle: s.throttle, brake: s.brake, handbrake: s.flags & FLAG.hand ? 1 : 0 });
    c.fuel = s.fuel; for (const w of c.wheels) w.wear = s.wear;
    if (s.gear !== c.gear && c.shiftT <= 0) { if (s.gear > 0 && c.gear > 0) { c.nextGear = s.gear; c.shiftT = 0.05; c.shifted = Math.sign(s.gear - c.gear); } else c.gear = s.gear; }

    const then = first ? null : this.#at(clock), age = clamp(now - clock, 0, 0.6);
    if (then) {
      const e = {}; for (const k of KEYS) e[k] = s[k] - then[k]; e.yaw = wrapAngle(e.yaw);
      e.x += e.vx * age; e.z += e.vz * age; e.yaw += e.wy * age; // a wrong speed has also moved the car since
      if (Math.hypot(e.x, e.z) < 7 && Math.abs(e.yaw) < 1 && c.R[4] > 0.5) { this.err = e; return; }
    }
    this.#jump(s, age);
  }

  #at(clock) {
    const last = Math.min(this.n, N); if (!last) return null;
    let j = this.n - 1; const end = this.n - last; while (j > end && this.t[j % N] > clock) j--;
    const a = j % N, b = Math.min(j + 1, this.n - 1) % N, span = this.t[b] - this.t[a], f = span > 0 ? clamp((clock - this.t[a]) / span, 0, 1) : 0, ahead = b === a ? Math.max(0, clock - this.t[a]) : 0, o = {};
    if (this.t[a] > clock + 0.05) return null; // older than anything remembered
    for (const k of KEYS) { const u = this.h[k][a], v = this.h[k][b]; o[k] = u + (k === 'yaw' ? wrapAngle(v - u) : v - u) * f + this.moved[k]; }
    if (ahead) { o.x += o.vx * ahead; o.z += o.vz * ahead; o.yaw += o.wy * ahead; }
    return o;
  }

  /** Too far off to blend: put the car where it should be. */
  #jump(s, age) {
    const c = this.car, T = c.track, p = {}, turn = s.wy * age;
    T.project(s.x + s.vx * age, s.z + s.vz * age, -1, p); const v = Math.hypot(s.vx, s.vz), gear = s.gear;
    c.place(p.s, p.d, wrapAngle(s.yaw + turn - T.worldAt(p.s, p.d).yaw), v); c.vx = s.vx; c.vz = s.vz; c.wy = s.wy; c.gear = gear; c.steer = s.steer * c.spec.steerMax;
    if (gear > 0) c.engineW = Math.max(c.engineW, (v / c.spec.radius) * c.ratio(gear)); this.forget();
    if (c.entry) c.entry.prevS = c.proj.s;
  }
}
