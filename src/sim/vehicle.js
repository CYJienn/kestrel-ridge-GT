import { clamp, lerp, smooth } from './math.js';
import { SURF } from './track.js';

const G = 9.81, RHO = 1.2;
const RPM = 60 / (2 * Math.PI);

// A GT3-class car. Local axes: +x left, +y up, +z forward.
export const GT_SPEC = {
  mass: 1290, inertia: [1750, 2050, 520], cgH: 0.44, a: 1.44, b: 1.26, trackF: 1.66, trackR: 1.64,
  halfL: 2.3, halfW: 0.98,
  radius: 0.342, wheelI: 1.35, hubMass: 44, tireK: 290e3, tireC: 900,
  springF: 118e3, springR: 128e3, bumpF: 7200, reboundF: 9800, bumpR: 7600, reboundR: 10400,
  arbF: 54e3, arbR: 40e3, travel: 0.13,
  cd: 1.06, clF: 1.46, clR: 1.88,
  steerMax: 0.42,
  brakeTorque: 5600, brakeBias: 0.575,
  gears: [3.0, 2.2, 1.72, 1.4, 1.18, 1.01], reverse: 3.1, final: 3.62,
  engineI: 0.16, idle: 1500, redline: 8300, limiter: 8450,
  torque: [[0, 180], [1500, 300], [2500, 380], [3500, 445], [4500, 500], [5500, 535], [6300, 545], [7000, 530], [7600, 500], [8300, 452], [8700, 380]],
  clutchCap: 1050, lsdPreload: 90, lsdPower: 0.42, lsdCoast: 0.28,
  mu: 1.66, loadSens: 0.08, fz0: 3600, slipPeak: 0.105, anglePeak: 0.128, shape: 1.45,
  tank: 100, fuelDensity: 0.745,
};

const curveB = (C) => Math.tan(Math.PI / (2 * C));

class Wheel {
  constructor(spec, i) {
    this.front = i < 2; this.left = i % 2 === 0; this.driven = !this.front;
    this.x = (this.front ? spec.trackF : spec.trackR) / 2 * (this.left ? 1 : -1);
    this.z = this.front ? spec.a : -spec.b;
    this.omega = 0; this.comp = 0; this.compV = 0; this.kappa = 0; this.slip = 0;
    this.load = 0; this.fx = 0; this.fy = 0; this.spin = 0; this.steer = 0;
    this.temp = 72; this.core = 72; this.wear = 0; this.abs = 1; this.brakeT = 180;
    this.slideV = 0; this.rho = 0; this.defl = 0;
    this.surf = { i: -1, f: 0, s: 0, d: 0, y: 0, nx: 0, ny: 1, nz: 0, type: 0, grip: 1, drag: 0, soft: 1, damp: 0, hw: 6, curbH: 0 };
    this.cx = 0; this.cy = 0; this.cz = 0;
  }
}

export class Vehicle {
  constructor(track, spec = GT_SPEC) {
    this.track = track; this.spec = spec;
    this.B = curveB(spec.shape);
    this.x = 0; this.y = 0; this.z = 0;
    this.q = [0, 0, 0, 1]; this.R = new Float64Array(9);
    this.vx = 0; this.vy = 0; this.vz = 0; this.wx = 0; this.wy = 0; this.wz = 0;
    this.wheels = [0, 1, 2, 3].map((i) => new Wheel(spec, i));
    this.ctl = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
    this.assist = { abs: true, tc: true, esc: false, auto: true };
    this.fuel = 40; this.useRate = 1; this.brakeBias = spec.brakeBias;
    this.gear = 1; this.engineW = spec.idle / RPM; this.shiftT = 0; this.nextGear = 1; this.shiftHold = 0;
    this.steer = 0; this.throttle = 0; this.tcCut = 0; this.limiter = 0; this.speedCap = 0;
    this.draft = 0; this.power = 1; this.damage = 0;
    this.speed = 0; this.vf = 0; this.vl = 0; this.gLat = 0; this.gLong = 0; this.gVert = 0; this.alignM = 0;
    this.proj = { i: 0, f: 0, s: 0, d: 0 };
    this.absActive = false; this.tcActive = false; this.escActive = false;
    this.aUp = 0; this.aRot = [0, 0, 0]; this.shifted = 0; this.scrape = 0; this.push = 0;
    // Hub height at rest places the centre of mass at cgH.
    const M = spec.mass + 30, L = spec.a + spec.b;
    this.statF = (M * G * spec.b) / L / 2; this.statR = (M * G * spec.a) / L / 2;
    this.droopF = spec.radius - spec.cgH - this.statF / spec.springF;
    this.droopR = spec.radius - spec.cgH - this.statR / spec.springR;
  }

  get mass() { return this.spec.mass + this.fuel * this.spec.fuelDensity; }
  get rpm() { return this.engineW * RPM; }

  place(s, d, yawOff = 0, speed = 0) {
    const p = this.track.worldAt(s, d), o = this.wheels[0].surf;
    this.track.surface(p.x, p.z, Math.floor((((s % this.track.L) + this.track.L) % this.track.L) / this.track.ds) % this.track.n, o);
    this.x = p.x; this.z = p.z; this.y = o.y + this.spec.cgH + 0.01;
    const yaw = p.yaw + yawOff, g = this.track.sample(this.track.grade, s), xs = this.track.sample(this.track.xs, s);
    // Yaw, then pitch and roll to match the road.
    const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), pt = -Math.atan(g) / 2, rl = Math.atan(xs) / 2;
    const q1 = [Math.sin(pt) * cy, sy * Math.cos(pt), -Math.sin(pt) * sy, cy * Math.cos(pt)];
    const cr = Math.cos(rl), sr = Math.sin(rl);
    this.q = [q1[0] * cr + q1[1] * sr, q1[1] * cr - q1[0] * sr, q1[2] * cr + q1[3] * sr, q1[3] * cr - q1[2] * sr];
    this.vx = Math.sin(yaw) * speed; this.vz = Math.cos(yaw) * speed; this.vy = g * speed;
    this.wx = this.wy = this.wz = 0; this.steer = 0; this.throttle = 0; this.aUp = 0; this.aRot = [0, 0, 0];
    for (const w of this.wheels) {
      w.surf.i = o.i; w.omega = speed / this.spec.radius; w.kappa = w.slip = 0; w.compV = 0; w.abs = 1;
      w.comp = w.front ? this.statF / this.spec.springF : this.statR / this.spec.springR;
    }
    this.gear = 1; this.shiftT = 0; this.engineW = this.spec.idle / RPM;
    if (speed > 5) {
      while (this.gear < 6 && (speed / this.spec.radius) * this.ratio(this.gear) * RPM > 7200) this.gear++;
      this.engineW = (speed / this.spec.radius) * this.ratio(this.gear);
    }
    this.track.project(this.x, this.z, o.i, this.proj);
    this.#matrix(); this.#derived(0);
  }

  /** Turn the whole car around the vertical axis without disturbing how it sits on its springs. */
  turn(a) {
    const [x, y, z, w] = this.q, s = Math.sin(a / 2), c = Math.cos(a / 2);
    this.q[0] = c * x + s * z; this.q[1] = c * y + s * w; this.q[2] = c * z - s * x; this.q[3] = c * w - s * y;
  }

  /** Show the car in a recorded position instead of simulating it. */
  pose(x, y, z, q, vx, vy, vz) { this.x = x; this.y = y; this.z = z; for (let i = 0; i < 4; i++) this.q[i] = q[i]; this.vx = vx; this.vy = vy; this.vz = vz; this.wx = this.wy = this.wz = 0; this.gLat = this.gLong = this.gVert = 0; this.#matrix(); this.#derived(); this.track.project(x, z, this.proj.i, this.proj); }

  ratio(g) { return g === 0 ? 0 : g < 0 ? -this.spec.reverse * this.spec.final : this.spec.gears[g - 1] * this.spec.final; }

  shift(dir) {
    if (this.shiftT > 0) return false;
    const g = this.gear + dir;
    if (g < -1 || g > this.spec.gears.length) return false;
    if (g < 0 && this.vf > 2) return false;
    if (dir < 0 && g > 0 && (this.vf / this.spec.radius) * this.ratio(g) * RPM > this.spec.limiter + 250) return false;
    this.nextGear = g; this.shiftT = dir > 0 ? 0.055 : 0.1; this.shifted = dir;
    return true;
  }

  torqueAt(rpm) {
    const t = this.spec.torque;
    if (rpm <= 0) return t[0][1];
    for (let i = 1; i < t.length; i++) if (rpm < t[i][0]) return lerp(t[i - 1][1], t[i][1], (rpm - t[i - 1][0]) / (t[i][0] - t[i - 1][0]));
    return 0;
  }

  #matrix() {
    const [x, y, z, w] = this.q, R = this.R;
    R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - z * w); R[2] = 2 * (x * z + y * w);
    R[3] = 2 * (x * y + z * w); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - x * w);
    R[6] = 2 * (x * z - y * w); R[7] = 2 * (y * z + x * w); R[8] = 1 - 2 * (x * x + y * y);
  }

  #derived() {
    const R = this.R;
    this.vf = this.vx * R[2] + this.vy * R[5] + this.vz * R[8];
    this.vl = this.vx * R[0] + this.vy * R[3] + this.vz * R[6];
    this.speed = Math.hypot(this.vx, this.vy, this.vz);
    this.yaw = Math.atan2(R[2], R[8]);
    this.beta = this.speed > 3 ? Math.atan2(this.vl, Math.abs(this.vf)) : 0;
  }

  /** Advance by dt, split into `sub` physics steps. */
  step(dt, sub = 4) {
    this.#controls(dt);
    const h = dt / sub;
    for (let i = 0; i < sub; i++) this.#substep(h);
    this.track.project(this.x, this.z, this.proj.i, this.proj);
    this.#thermal(dt);
  }

  #controls(dt) {
    const S = this.spec, c = this.ctl, a = this.assist;
    const want = clamp(c.steer, -1, 1) * S.steerMax, rate = 2.6 * dt;
    this.steer += clamp(want - this.steer, -rate, rate);

    // Gearbox
    this.shiftHold = Math.max(0, this.shiftHold - dt);
    if (this.shiftT > 0) { this.shiftT -= dt; if (this.shiftT <= 0) { this.gear = this.nextGear; this.shiftHold = 0.16; } }
    else if (a.auto && this.gear > 0 && this.shiftHold <= 0) {
      const rpm = (Math.max(0, this.vf) / S.radius) * this.ratio(this.gear) * RPM;
      const slipping = Math.max(this.wheels[2].kappa, this.wheels[3].kappa) > 0.25;
      if (rpm > 7950 && !slipping && this.gear < S.gears.length) this.shift(1);
      else if (this.gear > 1) {
        const lower = (Math.max(0, this.vf) / S.radius) * this.ratio(this.gear - 1) * RPM;
        if (lower < (c.brake > 0.1 ? 7500 : c.throttle > 0.8 ? 6300 : 5200)) this.shift(-1);
      }
    }

    // Traction control trims throttle when a driven wheel passes its slip target.
    let th = clamp(c.throttle, 0, 1);
    const rl = this.wheels[2], rr = this.wheels[3], soft = Math.max(rl.surf.soft, rr.surf.soft);
    const slip = Math.max(rl.kappa, rr.kappa) - 0.085 * soft * (1 - 0.35 * Math.min(1, Math.abs(rl.slip + rr.slip) / 2 / S.anglePeak));
    if (a.tc && this.speed > 1) this.tcCut = clamp(this.tcCut + (slip > 0 ? slip * 130 : -3.4) * dt, 0, 0.96);
    else this.tcCut = 0;
    this.tcActive = this.tcCut > 0.08 && th > 0.1;
    th *= 1 - this.tcCut;
    if (this.speedCap > 0) th *= clamp((this.speedCap - this.vf) * 0.8, 0, 1);

    // Stability control compares yaw rate with what the steering asks for.
    this.escActive = false; this.escBrake = 0;
    if (a.esc && this.vf > 9) {
      const L = S.a + S.b, ref = clamp((this.vf * Math.tan(this.steer)) / (L * (1 + (this.vf / 62) ** 2)), -16 / this.vf, 16 / this.vf);
      const err = this.wy - ref, over = Math.abs(this.wy) > Math.abs(ref) || Math.sign(this.wy) !== Math.sign(ref);
      const lim = 0.1 + 1.2 / this.vf;
      if (over && Math.abs(err) > lim) {
        this.escActive = true;
        this.escBrake = clamp((Math.abs(err) - lim) * 2.2, 0, 0.5) * Math.sign(err);
        th *= 1 - clamp((Math.abs(err) - lim) * 3, 0, 0.8);
      }
    }
    this.throttle += clamp(th - this.throttle, -14 * dt, 9 * dt);
    // Off the track at low speed, wheelspin and drag would leave a car crawling. A push gets it moving again; it fades out well below racing speed.
    let loose = 0, need = 0; for (const w of this.wheels) { const s = w.surf.type; if (s === SURF.GRAVEL) { loose++; need += 1.1; } else if (s === SURF.GRASS) { loose++; need += 1.25 * w.surf.grip; } }
    this.push = loose > 2 && this.gear && c.brake < 0.3 ? need * clamp(c.throttle, 0, 1) * clamp(1 - Math.abs(this.vf) / 33, 0, 1) * (this.gear < 0 ? -0.6 : 1) : 0;
    const rpm = this.rpm;
    if (rpm > S.limiter) this.limiter = 0.035;
    this.limiter = Math.max(0, this.limiter - dt);
  }

  #substep(h) {
    const S = this.spec, R = this.R, M = this.mass, W = this.wheels;
    this.#matrix(); this.#derived();
    const Lx = R[0], Ly = R[3], Lz = R[6], Ux = R[1], Uy = R[4], Uz = R[7], Fx = R[2], Fy = R[5], Fz = R[8];
    let fx = 0, fy = -M * G, fz = 0, tx = 0, ty = 0, tz = 0;

    // Aerodynamics: drag at the centre of mass, downforce at each axle.
    const v = this.speed, q = 0.5 * RHO * v * v, hurt = 1 - 0.25 * this.damage;
    const drag = q * S.cd * (1 - 0.32 * this.draft) * (1 + 0.15 * this.damage);
    if (v > 0.1) { fx -= (drag * this.vx) / v; fy -= (drag * this.vy) / v; fz -= (drag * this.vz) / v; }
    const qf = 0.5 * RHO * this.vf * this.vf * hurt * Math.max(0, 1 - Math.abs(this.beta) * 0.9);
    const dF = qf * S.clF * (1 - 0.16 * this.draft), dR = qf * S.clR * (1 - 0.08 * this.draft);
    fx -= Ux * (dF + dR); fy -= Uy * (dF + dR); fz -= Uz * (dF + dR);
    const pm = dF * S.a - dR * S.b; // nose-down about +x (left axis)
    tx += Lx * pm; ty += Ly * pm; tz += Lz * pm;

    if (this.push) { const F = M * this.push; fx += Fx * F; fy += Fy * F; fz += Fz * F; }

    const wbx = this.wx, wby = this.wy, wbz = this.wz;
    let align = 0;
    for (let i = 0; i < 4; i++) {
      const w = W[i], other = W[i ^ 1], f = w.front;
      const ly = (f ? this.droopF : this.droopR) + w.comp;
      const rx = Lx * w.x + Ux * ly + Fx * w.z, ry = Ly * w.x + Uy * ly + Fy * w.z, rz = Lz * w.x + Uz * ly + Fz * w.z;
      const hx = this.x + rx, hy = this.y + ry, hz = this.z + rz, o = w.surf;
      this.track.surface(hx, hz, o.i, o);
      const nx = o.nx, ny = o.ny, nz = o.nz, hgt = (hy - o.y) * ny;
      const ux = this.vx + wby * rz - wbz * ry, uy = this.vy + wbz * rx - wbx * rz, uz = this.vz + wbx * ry - wby * rx;
      const un = nx * Ux + ny * Uy + nz * Uz;
      const vn = ux * nx + uy * ny + uz * nz + w.compV * un;
      const defl = S.radius - hgt;
      let load = defl > 0 ? Math.max(0, S.tireK * defl - S.tireC * vn) : 0;
      load = Math.min(load, 26000);
      w.defl = defl;

      // Spring, damper, anti-roll bar and bump stop.
      const k = f ? S.springF : S.springR;
      let fs = k * w.comp + (f ? S.arbF : S.arbR) * (w.comp - other.comp);
      fs += w.compV * (w.compV > 0 ? (f ? S.bumpF : S.bumpR) : (f ? S.reboundF : S.reboundR));
      const over = w.comp - S.travel * 0.72;
      if (over > 0) fs += over * 900e3 * (0.4 + over * 20) + w.compV * 4000;
      if (fs < 0) fs = 0;
      w.compV += h * ((load * un - fs) / S.hubMass - this.aUp);
      w.comp += h * w.compV;
      if (w.comp < 0) { w.comp = 0; if (w.compV < 0) w.compV = 0; }
      if (w.comp > S.travel) { w.comp = S.travel; if (w.compV > 0) w.compV = 0; }

      // Contact frame
      const toe = f ? (w.left ? -0.0015 : 0.0015) : (w.left ? -0.002 : 0.002);
      let st = f ? this.steer : 0;
      if (f && st !== 0) { const L = S.a + S.b, t = Math.tan(st); st = lerp(st, Math.atan(t / (1 - (w.x * t) / L)), 0.55); }
      w.steer = st + toe;
      const cs = Math.cos(w.steer), sn = Math.sin(w.steer);
      let ax = Fx * cs + Lx * sn, ay = Fy * cs + Ly * sn, az = Fz * cs + Lz * sn;
      const dn = ax * nx + ay * ny + az * nz;
      ax -= nx * dn; ay -= ny * dn; az -= nz * dn;
      const al = 1 / Math.sqrt(ax * ax + ay * ay + az * az); ax *= al; ay *= al; az *= al;
      const bx = ny * az - nz * ay, by = nz * ax - nx * az, bz = nx * ay - ny * ax;
      const px = rx - nx * hgt, py = ry - ny * hgt, pz = rz - nz * hgt;
      w.cx = this.x + px; w.cy = this.y + py; w.cz = this.z + pz;
      const cvx = this.vx + wby * pz - wbz * py, cvy = this.vy + wbz * px - wbx * pz, cvz = this.vz + wbx * py - wby * px;
      const vlong = cvx * ax + cvy * ay + cvz * az, vlat = cvx * bx + cvy * by + cvz * bz, av = Math.abs(vlong);

      // Transient slip (relaxation length) keeps the tire stable down to a standstill.
      const rw = w.omega * S.radius;
      w.kappa = clamp((w.kappa + (h * (rw - vlong)) / 0.16) / (1 + (h * av) / 0.16), -2.5, 2.5);
      w.slip = clamp((w.slip - (h * vlat) / 0.32) / (1 + (h * av) / 0.32), -2.5, 2.5);

      let Fxw = 0, Fyw = 0;
      if (load > 0) {
        const te = Math.min(1, Math.abs(w.temp - 92) / 60), tg = 1 - 0.13 * te * Math.sqrt(te), wg = 1 - 0.07 * w.wear - 0.25 * smooth(0.8, 1, w.wear);
        const mu = S.mu * o.grip * tg * wg * clamp(1 - S.loadSens * (load / S.fz0 - 1), 0.6, 1.15);
        const widen = 1 + 0.12 * (load / S.fz0 - 1);
        const nxs = w.kappa / (S.slipPeak * o.soft), nys = w.slip / (S.anglePeak * o.soft * clamp(widen, 0.8, 1.4));
        const rho = Math.sqrt(nxs * nxs + nys * nys);
        w.rho = rho;
        const F = rho > 1e-4 ? (mu * load * Math.sin(S.shape * Math.atan(this.B * rho))) / rho : mu * load * S.shape * this.B;
        Fxw = F * nxs; Fyw = F * nys * 0.98;
        if (av < 4) { const e = (1 - av / 4) * load * 0.35; Fyw += clamp(-vlat * e, -load * 0.8, load * 0.8); Fxw += clamp((rw - vlong) * e * 0.5, -load * 0.5, load * 0.5); }
        const roll = load * (0.012 + o.drag) * clamp(vlong * 0.8, -1, 1);
        Fxw -= roll; w.rollF = roll;
        if (f) align -= Fyw * (0.028 + 0.035 * Math.max(0, 1 - rho * 0.8));
      } else { w.rho = 0; w.rollF = 0; }
      w.load = load; w.fx = Fxw; w.fy = Fyw;
      w.slideV = Math.hypot(rw - vlong, vlat);

      // Suspension force acts at the hub; tire force acts at the contact patch.
      fx += Ux * fs; fy += Uy * fs; fz += Uz * fs;
      tx += ry * Uz * fs - rz * Uy * fs; ty += rz * Ux * fs - rx * Uz * fs; tz += rx * Uy * fs - ry * Ux * fs;
      const gx = ax * Fxw + bx * Fyw, gy = ay * Fxw + by * Fyw, gz = az * Fxw + bz * Fyw;
      fx += gx; fy += gy; fz += gz;
      tx += py * gz - pz * gy; ty += pz * gx - px * gz; tz += px * gy - py * gx;
      w.omega -= (h * (Fxw + w.rollF) * S.radius) / S.wheelI;
      w.spin += w.omega * h;
    }
    this.alignM = align;
    this.#driveline(h);

    // Roof or flank on the ground: keep a rolled car from sinking.
    if (Uy < 0.75) for (let c = 0; c < 8; c++) {
      const px = c & 1 ? 0.9 : -0.9, py = c & 2 ? 0.75 : -0.25, pz = c & 4 ? 1.9 : -1.9;
      const rx = Lx * px + Ux * py + Fx * pz, ry = Ly * px + Uy * py + Fy * pz, rz = Lz * px + Uz * py + Fz * pz;
      const depth = W[0].surf.y - (this.y + ry);
      if (depth > 0) {
        const uy = this.vy + wbz * rx - wbx * rz, N = Math.max(0, depth * 90000 - uy * 6000);
        const ux = this.vx + wby * rz - wbz * ry, uz = this.vz + wbx * ry - wby * rx;
        const gx = -clamp(ux * 900, -0.5 * N, 0.5 * N), gz = -clamp(uz * 900, -0.5 * N, 0.5 * N);
        fx += gx; fy += N; fz += gz;
        tx += ry * gz - rz * N; ty += rz * gx - rx * gz; tz += rx * N - ry * gx;
      }
    }

    // Integrate
    const ix = fx / M, iy = fy / M, iz = fz / M;
    this.vx += ix * h; this.vy += iy * h; this.vz += iz * h;
    this.aUp = ix * Ux + iy * Uy + iz * Uz;
    const flt = 1 - Math.exp(-h * 18);
    this.gLat += ((ix * Lx + iy * Ly + iz * Lz) / G - this.gLat) * flt;
    this.gLong += ((ix * Fx + iy * Fy + iz * Fz) / G - this.gLong) * flt;
    this.gVert += (this.aUp / G - this.gVert) * flt;

    const I = S.inertia;
    const w0 = Lx * this.wx + Ly * this.wy + Lz * this.wz, w1 = Ux * this.wx + Uy * this.wy + Uz * this.wz, w2 = Fx * this.wx + Fy * this.wy + Fz * this.wz;
    const t0 = Lx * tx + Ly * ty + Lz * tz, t1 = Ux * tx + Uy * ty + Uz * tz, t2 = Fx * tx + Fy * ty + Fz * tz;
    const n0 = w0 + (h * (t0 - (I[2] - I[1]) * w1 * w2)) / I[0];
    const n1 = w1 + (h * (t1 - (I[0] - I[2]) * w2 * w0)) / I[1];
    const n2 = w2 + (h * (t2 - (I[1] - I[0]) * w0 * w1)) / I[2];
    this.wx = Lx * n0 + Ux * n1 + Fx * n2; this.wy = Ly * n0 + Uy * n1 + Fy * n2; this.wz = Lz * n0 + Uz * n1 + Fz * n2;
    this.x += this.vx * h; this.y += this.vy * h; this.z += this.vz * h;
    const [qx, qy, qz, qw] = this.q, e = h / 2;
    const ax = qx + e * (this.wx * qw + this.wy * qz - this.wz * qy), ay = qy + e * (this.wy * qw + this.wz * qx - this.wx * qz);
    const az = qz + e * (this.wz * qw + this.wx * qy - this.wy * qx), aw = qw - e * (this.wx * qx + this.wy * qy + this.wz * qz);
    const l = 1 / Math.sqrt(ax * ax + ay * ay + az * az + aw * aw);
    this.q[0] = ax * l; this.q[1] = ay * l; this.q[2] = az * l; this.q[3] = aw * l;
  }

  #driveline(h) {
    const S = this.spec, W = this.wheels, rl = W[2], rr = W[3], rpm = this.rpm;
    const cut = this.limiter > 0 || this.shiftT > 0 && this.shifted > 0 || this.fuel <= 0;
    let th = cut ? 0 : this.throttle;
    if (this.shiftT > 0 && this.shifted < 0) th = 0.55; // rev-matching blip
    if (rpm < S.idle && this.fuel > 0) th = Math.max(th, clamp((S.idle - rpm) / 250, 0, 0.7));
    const drag = 26 + rpm * 0.0092;
    const te = this.torqueAt(rpm) * this.power * th - drag * (1 - th);
    this.engineTorque = te;
    this.engineW = Math.max(0, this.engineW + (h * te) / S.engineI);

    const g = this.ratio(this.shiftT > 0 ? 0 : this.gear);
    let axle = 0;
    if (g !== 0) {
      const wheelRpm = ((rl.omega + rr.omega) / 2) * g * RPM;
      const bite = Math.max(smooth(1300, 2800, wheelRpm), smooth(2000, 5200, rpm) * 0.62);
      if (bite > 0) {
        const cap = S.clutchCap * bite * h, inv = 1 / S.engineI + (g * g) / (2 * S.wheelI);
        const j = clamp((this.engineW - ((rl.omega + rr.omega) / 2) * g) / inv, -cap, cap);
        this.engineW -= j / S.engineI;
        const dw = (j * g) / 2 / S.wheelI;
        rl.omega += dw; rr.omega += dw; axle = (j * g) / h;
      }
    }
    // Limited-slip differential
    const capL = (S.lsdPreload + (axle > 0 ? S.lsdPower : S.lsdCoast) * Math.abs(axle)) * h;
    const jl = clamp(((rl.omega - rr.omega) * S.wheelI) / 2, -capL, capL);
    rl.omega -= jl / S.wheelI; rr.omega += jl / S.wheelI;

    // Brakes with per-wheel ABS
    const b = clamp(this.ctl.brake, 0, 1);
    this.absActive = false;
    for (let i = 0; i < 4; i++) {
      const w = W[i], soft = w.surf.soft;
      if (this.assist.abs && this.speed > 2.5) {
        const lim = -0.108 * soft * (1 - 0.45 * Math.min(1, Math.abs(w.slip) / (S.anglePeak * soft)));
        w.abs = clamp(w.abs + (w.kappa < lim ? -34 : 9) * h, 0.08, 1);
        if (w.abs < 0.9 && b > 0.05) this.absActive = true;
      } else w.abs = 1;
      let t = b * w.abs * S.brakeTorque * (w.front ? this.brakeBias : 1 - this.brakeBias);
      if (!w.front) t += this.ctl.handbrake * 2600;
      if (this.escBrake && w.front && (this.escBrake > 0) === !w.left) t += Math.abs(this.escBrake) * 2400;
      const dw = (t * h) / S.wheelI;
      if (Math.abs(w.omega) <= dw) w.omega = 0; else w.omega -= Math.sign(w.omega) * dw;
      w.brakeQ = t * Math.abs(w.omega);
    }
  }

  #thermal(dt) {
    const S = this.spec, rate = this.useRate;
    for (const w of this.wheels) {
      const slidePow = Math.hypot(w.fx, w.fy) * w.slideV, roll = Math.abs(w.omega) * S.radius * w.load;
      const wet = w.surf.damp, air = 22;
      w.temp += dt * (slidePow * 0.00072 + roll * 0.0000145 - (w.temp - air) * (0.028 + 0.0011 * this.speed) * (1 + 1.6 * wet) - (w.temp - w.core) * 0.35);
      w.core += dt * ((w.temp - w.core) * 0.05 - (w.core - air) * 0.0012);
      w.temp = clamp(w.temp, 15, 190); w.core = clamp(w.core, 15, 160);
      w.wear = Math.min(1, w.wear + dt * rate * slidePow * 1.05e-8 * (w.temp > 118 ? 1.7 : 1));
      w.brakeT = clamp(w.brakeT + dt * (w.brakeQ * 0.0017 - (w.brakeT - 60) * (0.05 + 0.004 * this.speed)), 40, 900);
    }
    const kw = Math.max(0, this.engineTorque) * this.engineW / 1000;
    this.fuel = Math.max(0, this.fuel - dt * rate * ((kw * 0.29) / 3600 + 0.0004) / S.fuelDensity);
  }

  onRoad() { return this.wheels.some((w) => w.surf.type === SURF.ROAD || w.surf.type === SURF.PIT || Math.abs(w.surf.d) < w.surf.hw + 0.25); }
}
