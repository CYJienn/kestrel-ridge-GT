import { clamp, lerp, smooth, wrapAngle, rng } from './math.js';

/**
 * Driver model. Two layers, kept apart on purpose:
 *  - line planning: racing line, braking points and the pit path;
 *  - racecraft: gap keeping, picking a side to pass, leaving room alongside.
 * It drives the same car physics as the player and has no speed boost or rubber-banding.
 */
export class Driver {
  constructor(car, track, { skill = 0.95, aggression = 0.5, consistency = 0.8, seed = 1 } = {}) {
    Object.assign(this, { car, track, skill, aggression, consistency });
    this.rand = rng(seed * 7919 + 13);
    this.offset = 0; this.wantOffset = 0; this.passT = 0; this.passSide = 0;
    this.pace = 1; this.paceT = 0; this.brakeErr = 0; this.stuckT = 0; this.reverseT = 0;
    this.wantPit = false; this.inPit = false; this.box = 0; this.prevErr = 0; this.lineBlend = 0;
    this.yielding = 0;
  }

  /** Where the pit path lies at s, including the swing into this car's own box. */
  pitTarget(s) {
    const T = this.track, i = Math.floor(s / T.ds) % T.n;
    let d = T.pitD[i];
    if (this.needsService) {
      const rel = T.linS(s - this.box);
      if (rel > -17 && rel < 14) d = lerp(d, T.pit.boxD, rel < 0 ? smooth(-17, -6, rel) : 1 - smooth(4, 14, rel));
    }
    return d;
  }

  update(dt, cars, race) {
    const { car, track: T } = this, c = car.ctl, p = car.proj, v = Math.max(car.vf, 0);
    c.handbrake = 0;

    // Small lap-to-lap variation, wider for less consistent drivers.
    this.paceT -= dt;
    if (this.paceT <= 0) {
      this.paceT = 2.5 + this.rand() * 4;
      const wob = (1 - this.consistency) * (this.rand() - 0.55);
      this.pace = 1 + wob * 0.05;
      this.brakeErr = (this.rand() - 0.5) * (1 - this.consistency) * 9;
      this.lineErr = (this.rand() - 0.5) * (1 - this.consistency) * 0.9;
    }

    const s = p.s, i = p.i;
    const pitting = this.updatePit(s, i, race);

    // --- Racecraft -------------------------------------------------------
    let cap = Infinity, beside = 0, lo = -(T.hw[i] - 1.25), hi = T.hw[i] - 1.25, blocked = null, near = 1e9;
    car.draft = 0;
    for (const o of cars) {
      if (o === car || o.out) continue;
      const gap = T.linS(o.proj.s - s);
      if (gap > 75 || gap < -5.6) continue;
      const lat = o.proj.d - p.d;
      if ((o.proj.d < -T.pit.wallOffset) !== (p.d < -T.pit.wallOffset)) continue;
      if (gap > 4.7) {
        const wake = clamp(1 - (gap - 5) / 45, 0, 1) * clamp(1 - Math.abs(lat) / 2.2, 0, 1) * smooth(25, 45, v);
        if (wake > car.draft) car.draft = wake;
        const closing = v - o.vf, width = 2.25 + Math.min(0.5, gap * 0.02);
        if (Math.abs(lat) < width) {
          // Speed that still allows matching the car ahead before contact.
          const room = Math.max(0, gap - 5.6 - v * (0.13 - 0.06 * this.aggression));
          cap = Math.min(cap, Math.max(0, o.vf) + Math.sqrt(2 * 6.5 * room) * 0.9);
          if (gap < near && (closing > 0.6 || gap < 14)) { near = gap; blocked = o; }
        }
      } else {
        // Alongside: leave a car's width.
        beside = 1;
        if (lat > 0) hi = Math.min(hi, o.proj.d - 2.35); else lo = Math.max(lo, o.proj.d + 2.35);
      }
    }

    const line = T.lineN[(i + 6) % T.n];
    this.passT -= dt;
    if (!pitting) {
      if (blocked && near < 14 + v * (0.22 + 0.3 * this.aggression) && this.passT <= 0) {
        // Prefer the inside of the next corner, unless that side is closed.
        const od = blocked.proj.d, w = T.hw[i] - 1.2;
        let turn = 0;
        for (let q = 20; q < 190; q += 10) turn += T.lineK[(i + q) % T.n];
        const roomL = w - (od + 2.4), roomR = od - 2.4 + w;
        let side = turn > 0.02 ? 1 : turn < -0.02 ? -1 : roomL > roomR ? 1 : -1;
        if ((side > 0 ? roomL : roomR) < 0.2) side = -side;
        if ((side > 0 ? roomL : roomR) > -0.2) { this.passSide = side; this.passOf = blocked; this.passT = 2.4 + this.rand() * 1.5; }
        else this.passT = 0.5;
      }
      let target = line + (this.lineErr || 0);
      if (this.passT > 0 && this.passOf) {
        const gap = T.linS(this.passOf.proj.s - s);
        if (gap > -6 && gap < 55) target = this.passOf.proj.d + this.passSide * 2.55;
        else this.passT = 0;
      }
      if (lo > hi) { const m = (lo + hi) / 2; lo = hi = m; }
      target = clamp(target, lo, hi);
      this.wantOffset = target - line;
    } else this.wantOffset = 0;
    const rate = (pitting ? 5 : 2.1 + v * 0.035) * dt;
    this.offset += clamp(this.wantOffset - this.offset, -rate, rate);

    // --- Steering --------------------------------------------------------
    const look = clamp(4.5 + v * 0.31, 6, 28), sa = s + look;
    const td = pitting ? this.pitTarget(sa % T.L) : clamp(T.sample(T.lineN, sa) + this.offset, -(T.sample(T.hw, sa) - 1), T.sample(T.hw, sa) - 1);
    const w = T.worldAt(sa, td), dx = w.x - car.x, dz = w.z - car.z, dist = Math.hypot(dx, dz);
    const err = wrapAngle(Math.atan2(dx, dz) - car.yaw), L = car.spec.a + car.spec.b;
    let steer = Math.atan((2 * L * Math.sin(err)) / dist);
    steer *= 1 + (v / 78) ** 2;                       // understeer compensation
    steer += clamp(car.beta, -0.35, 0.35) * 0.55;      // catch slides
    steer -= (car.wy - (2 * v * Math.sin(err)) / dist) * 0.035;
    c.steer = clamp(steer / car.spec.steerMax, -1, 1);

    // --- Speed -----------------------------------------------------------
    const ahead = clamp(s + v * 0.09 + this.brakeErr, 0, 2 * T.L);
    const grip = this.gripNow();
    let want = T.sample(T.lineV, ahead) * Math.sqrt(grip) * this.skill * this.pace;
    const offLine = Math.abs(p.d - T.sample(T.lineN, s));
    // Away from the line there is less room for error, in tight corners and in very fast ones.
    const bend = Math.abs(T.lineK[(i + 12) % T.n]);
    if (!pitting) want *= 1 - (clamp((offLine - 1.2) * 0.02, 0, 0.11) + 0.025 * beside) * (1 + 0.8 * T.wet) * Math.max(smooth(0.002, 0.01, bend), smooth(4, 11, v * v * bend));
    // Drivers leave a margin while the field is packed together on lap one.
    if (car.entry?.lap <= 1 && race.opt.mode === 'race' && s < T.L * 0.6) want *= 0.965;
    if (car.entry?.done) want *= 0.8;
    if (Math.abs(p.d) > T.hw[i] + 1 && !pitting) want = Math.min(want, 24);
    if (pitting) want = Math.min(want, this.pitSpeed(s));
    want = Math.min(want, cap);
    const e = want - v;
    if (e >= 0) {
      const slide = Math.max(Math.abs(car.wheels[2].slip), Math.abs(car.wheels[3].slip)) / car.spec.anglePeak;
      c.throttle = clamp(e * 0.55 + 0.18, 0, 1) * clamp(1.75 - slide, 0.15, 1);
      c.brake = 0;
    } else {
      c.throttle = e > -0.7 ? 0.12 : 0;
      c.brake = clamp((-e - 0.5) * 0.34, 0, 1);
    }

    // --- Recovery --------------------------------------------------------
    if (race.running && !this.service && car.speed < 1.6 && want > 6) this.stuckT += dt; else this.stuckT = Math.max(0, this.stuckT - dt * 2);
    if (this.stuckT > 2 && this.reverseT <= 0) { this.reverseT = 1.6; this.stuckT = 0; this.stuckN = (this.stuckN || 0) + 1; }
    if (this.reverseT > 0) {
      this.reverseT -= dt; car.gear = -1; c.throttle = car.vf > -5 ? 0.5 : 0; c.brake = 0; c.steer = -c.steer;
      if (this.reverseT <= 0) car.gear = 1;
    } else if (car.vf < -1) {
      // Rolling backwards after a spin: stop first, then drive off.
      if (car.gear < 1) car.gear = 1;
      c.throttle = 0; c.brake = 0.8;
    }
    if (v > 15) this.stuckN = 0;
    const heading = Math.abs(wrapAngle(car.yaw - T.worldAt(s, 0).yaw));
    this.lostT = heading > 1.9 || car.R[4] < 0.3 || (this.stuckN || 0) > 1 ? (this.lostT || 0) + dt : 0;
    if (this.lostT > 2.5) { race.recover(car); this.lostT = 0; this.stuckN = 0; }
  }

  gripNow() {
    const W = this.car.wheels;
    let g = 0;
    for (const w of W) g += (1 - 0.07 * w.wear - 0.25 * smooth(0.8, 1, w.wear)) * (1 - 0.1 * clamp(Math.abs(w.temp - 92) / 60, 0, 1) ** 1.5);
    return g / 4;
  }

  updatePit(s, i, race) {
    const T = this.track, P = T.pit, rel = T.linS(s), car = this.car;
    if (this.wantPit && !this.inPit && rel > P.from - 170 && rel < P.from + 5) { this.inPit = true; this.needsService = true; }
    // Pushed past the entry: the wall is in between now. Drive on and come in on the next lap.
    if (this.inPit && rel > P.laneFrom + 12 && rel < P.laneTo && car.proj.d > 0.6 - P.wallOffset) { this.inPit = this.needsService = false; this.offset = car.proj.d - T.lineN[i]; }
    if (this.inPit && !this.needsService && rel > P.to - 4) { this.inPit = false; this.wantPit = false; this.offset = car.proj.d - T.lineN[i]; }
    return this.inPit && rel > P.from - 30 && rel < P.to + 40;
  }

  pitSpeed(s) {
    const T = this.track, P = T.pit, rel = T.linS(s);
    let v = 99;
    const toLine = P.laneFrom + 6 - rel;
    if (toLine > 0) v = Math.sqrt(P.speed ** 2 + 2 * 9 * toLine) * 0.97;
    else if (rel < P.laneTo - 4) v = P.speed * 0.985;
    if (this.needsService) {
      const d = T.linS(this.box - s);
      if (d > -3) v = Math.min(v, d < 0.35 ? 0 : Math.sqrt(2 * 4.2 * Math.max(0, d - 0.3)));
    }
    return v;
  }
}
