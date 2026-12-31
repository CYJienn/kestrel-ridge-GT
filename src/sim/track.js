import { clamp, lerp, smooth, noise2, fbm } from './math.js';
import { LANDS } from './circuit.js';

export const SURF = { ROAD: 0, CURB: 1, GRASS: 2, GRAVEL: 3, RUNOFF: 4, PIT: 5 };

const mod = (a, n) => ((a % n) + n) % n;

/** How far a point is inside a polygon, in metres. Outside it is negative. */
function inside(area, x, z) {
  let d = Infinity, on = false;
  for (let i = 0, j = area.length - 1; i < area.length; j = i++) {
    const [ax, az] = area[i], [bx, bz] = area[j], ex = bx - ax, ez = bz - az, t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez), 0, 1); d = Math.min(d, Math.hypot(ax + ex * t - x, az + ez * t - z));
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) on = !on;
  }
  return on ? d : -d;
}

/** Turn a polygon with corner radii into a dense closed polyline of straights and arcs. */
function filletPolygon(corners, start) {
  const n = corners.length, pts = [];
  for (let i = 0; i < n; i++) {
    const p = corners[(i + n - 1) % n], c = corners[i], q = corners[(i + 1) % n];
    let ax = p.x - c.x, az = p.z - c.z, bx = q.x - c.x, bz = q.z - c.z;
    const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
    ax /= la; az /= la; bx /= lb; bz /= lb;
    const half = Math.acos(clamp(ax * bx + az * bz, -1, 1)) / 2;
    const cut = Math.min(c.r / Math.tan(half), la * 0.49, lb * 0.49);
    const r = cut * Math.tan(half);
    const mx = ax + bx, mz = az + bz, ml = Math.hypot(mx, mz);
    const h = r / Math.sin(half);
    const ox = c.x + (mx / ml) * h, oz = c.z + (mz / ml) * h;
    const a0 = Math.atan2(c.z + az * cut - oz, c.x + ax * cut - ox);
    let sweep = Math.atan2(c.z + bz * cut - oz, c.x + bx * cut - ox) - a0;
    while (sweep > Math.PI) sweep -= 2 * Math.PI;
    while (sweep < -Math.PI) sweep += 2 * Math.PI;
    const steps = Math.max(6, Math.ceil(Math.abs(sweep) * r));
    for (let k = 0; k <= steps; k++) {
      const a = a0 + (sweep * k) / steps;
      pts.push([ox + Math.cos(a) * r, oz + Math.sin(a) * r]);
    }
  }
  // Rotate the list so it begins at the start line.
  let best = 0, bd = Infinity;
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.round(l));
    for (let k = 0; k < m; k++) {
      const p = [lerp(a[0], b[0], k / m), lerp(a[1], b[1], k / m)];
      const d = (p[0] - start[0]) ** 2 + (p[1] - start[1]) ** 2;
      if (d < bd) { bd = d; best = out.length; }
      out.push(p);
    }
  }
  return out.slice(best).concat(out.slice(0, best));
}

/** The course as a list of map points, about every `step` metres. Much quicker than a whole Track. */
export const outline = (def, step = 20) => resample(filletPolygon(def.corners, def.start), step).pts;

function resample(pts, target) {
  const n = pts.length, cum = [0];
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const L = cum[n], m = Math.round(L / target), out = [];
  for (let i = 0, j = 0; i < m; i++) {
    const s = (i * L) / m;
    while (cum[j + 1] < s) j++;
    const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1);
    const a = pts[j], b = pts[(j + 1) % n];
    out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t)]);
  }
  return { pts: out, L };
}

function smoothRing(arr, radius, passes = 3) {
  const n = arr.length;
  let src = Float64Array.from(arr);
  for (let p = 0; p < passes; p++) {
    const dst = new Float64Array(n);
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += src[mod(k, n)];
    for (let i = 0; i < n; i++) {
      dst[i] = sum / (2 * radius + 1);
      sum += src[mod(i + radius + 1, n)] - src[mod(i - radius, n)];
    }
    src = dst;
  }
  return src;
}

/** Periodic monotone-ish cubic through [fraction, value] knots. */
function periodicCubic(knots, n) {
  const k = knots.length, out = new Float64Array(n);
  const X = (i) => knots[mod(i, k)][0] + Math.floor(i / k);
  const Y = (i) => knots[mod(i, k)][1];
  const M = (i) => (Y(i + 1) - Y(i - 1)) / (X(i + 1) - X(i - 1));
  for (let i = 0, j = 0; i < n; i++) {
    const u = i / n;
    while (X(j + 1) <= u) j++;
    const h = X(j + 1) - X(j), t = (u - X(j)) / h, t2 = t * t, t3 = t2 * t;
    out[i] = (2 * t3 - 3 * t2 + 1) * Y(j) + (t3 - 2 * t2 + t) * h * M(j)
      + (-2 * t3 + 3 * t2) * Y(j + 1) + (t3 - t2) * h * M(j + 1);
  }
  return out;
}

export class Track {
  constructor(def, { wet = 0, rain = 0 } = {}) {
    this.def = def;
    this.name = def.name; this.id = def.id; this.land = LANDS[def.theme] ?? LANDS.forest;
    this.#centreline(def);
    this.#profile(def);
    this.#edges(def);
    this.#terrain();
    this.#racingLine();
    this.setWet(wet, rain);
    this.fuelLap = 0.70325e-3 * this.L * (def.thirst ?? 1); // litres that a lap needs, with a little to spare
    this.sectors = [this.L / 3, (2 * this.L) / 3].map((s) => Math.round(s));
  }

  /** 0 is dry, 1 is fully wet; `rain` is how hard it is falling. Braking points and the driving line follow the grip. */
  setWet(wet, rain = 0) { this.wet = wet; this.rain = rain; this.buildSpeedProfile({ mu: 1.42 * (1 - 0.2 * wet) }); }

  #centreline(def) {
    let r = resample(filletPolygon(def.corners, def.start), 1);
    const xs = smoothRing(r.pts.map((p) => p[0]), 9), zs = smoothRing(r.pts.map((p) => p[1]), 9);
    r = resample(Array.from(xs, (x, i) => [x, zs[i]]), 1);
    const n = (this.n = r.pts.length);
    this.L = r.L;
    this.ds = r.L / n;
    this.px = Float64Array.from(r.pts, (p) => p[0]);
    this.pz = Float64Array.from(r.pts, (p) => p[1]);
    this.tx = new Float64Array(n);
    this.tz = new Float64Array(n);
    const k = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = mod(i - 1, n), b = (i + 1) % n;
      const dx = this.px[b] - this.px[a], dz = this.pz[b] - this.pz[a], l = Math.hypot(dx, dz);
      this.tx[i] = dx / l; this.tz[i] = dz / l;
    }
    for (let i = 0; i < n; i++) {
      const a = mod(i - 1, n), b = (i + 1) % n;
      // Heading is atan2(tx, tz); positive curvature is a left turn.
      const cross = this.tz[a] * this.tx[b] - this.tx[a] * this.tz[b];
      k[i] = Math.asin(clamp(cross, -1, 1)) / (2 * this.ds);
    }
    this.k = smoothRing(k, 3, 2);
  }

  #profile(def) {
    const n = this.n;
    this.py = smoothRing(periodicCubic(def.elevation, n), 12, 2);
    this.grade = new Float64Array(n);
    for (let i = 0; i < n; i++) this.grade[i] = (this.py[(i + 1) % n] - this.py[mod(i - 1, n)]) / (2 * this.ds);
    // Cross slope: height gained per metre to the left. Corners are banked towards the inside.
    this.xs = smoothRing(Array.from(this.k, (k) => -clamp(k * 4.2, -0.075, 0.075)), 14, 2);
  }

  #edges(def) {
    const n = this.n, P = def.pit, base = def.bar ?? 11.5, most = def.run ?? 17, [w0, w1] = def.wide ?? [P.from - 10, def.straight[1]];
    const lin = (s) => { const v = mod(s, this.L); return v > this.L / 2 ? v - this.L : v; };
    this.hw = smoothRing(Array.from({ length: n }, (_, i) => {
      const s = lin(i * this.ds);
      return s > w0 && s < w1 ? def.straightHalfWidth : def.halfWidth;
    }), 25, 2);

    // Curbs hug the inside of a corner and the outside where cars run wide.
    const ks = smoothRing(this.k, 8, 2);
    const cl = new Float64Array(n), cr = new Float64Array(n);
    const gl = new Float64Array(n), gr = new Float64Array(n);
    const bl = new Float64Array(n).fill(base), br = new Float64Array(n).fill(base);
    for (let i = 0; i < n; i++) {
      const k = ks[i], a = Math.abs(k);
      if (a < 0.0045) continue;
      const inside = k > 0 ? cl : cr, outside = k > 0 ? cr : cl;
      const gOut = k > 0 ? gr : gl, bOut = k > 0 ? br : bl, bIn = k > 0 ? bl : br;
      inside[i] = 1;
      for (let j = 6; j < 48; j++) outside[(i + j) % n] = Math.max(outside[(i + j) % n], a > 0.007 ? 1 : 0);
      for (let j = 20; j < 45; j++) outside[mod(i - j, n)] = Math.max(outside[mod(i - j, n)], a > 0.012 ? 1 : 0);
      const run = clamp(a * 1500, 0, most);
      for (let j = -30; j < 70; j++) {
        const q = mod(i + j, n);
        bOut[q] = Math.max(bOut[q], base + run);
        if (a > 0.0085 && !def.street) gOut[q] = 1;
      }
      bIn[i] = Math.min(bIn[i], 0.62 / a);
    }
    const S = (a, r) => smoothRing(a, r, 2);
    this.curbL = S(cl, 3); this.curbR = S(cr, 3);
    this.gravL = S(gl, 8); this.gravR = S(gr, 8);
    // Distance from the centreline to the barrier on each side.
    this.barL = S(bl, 14); this.barR = S(br, 14);

    // Pit lane on the driver's right along the main straight.
    this.pitD = new Float64Array(n);     // lane centre offset (negative is right)
    this.pitOn = new Float64Array(n);    // 1 where lane tarmac exists
    this.pitWall = new Uint8Array(n);    // 1 where the wall splits lane and track
    for (let i = 0; i < n; i++) {
      const s = lin(i * this.ds);
      if (s < P.from || s > P.to) continue;
      const t = s < P.laneFrom ? smooth(P.from, P.laneFrom, s) : 1 - smooth(P.laneTo, P.to, s);
      this.pitOn[i] = 1;
      this.pitD[i] = -lerp(this.hw[i] - 2.4, P.offset, t);
      if (s > P.laneFrom + 8 && s < P.laneTo - 8) this.pitWall[i] = 1;
      this.barR[i] = Math.max(this.barR[i], lerp(base, P.offset + 11, smooth(0, 0.6, t)));
      this.curbR[i] = 0;
      this.gravR[i] *= 1 - smooth(0, 0.2, t);
    }
    this.barR = S(this.barR, 6);
    this.pit = { ...P, boxes: Array.from({ length: 24 }, (_, i) => mod(P.laneTo - 45 - i * P.gap, this.L)), boxD: -(P.offset + 5.6) };
    this.linS = lin;
  }

  #terrain() {
    // Coarse height grid: passes through the circuit, then rolls away into hills.
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < this.n; i++) {
      x0 = Math.min(x0, this.px[i]); x1 = Math.max(x1, this.px[i]);
      z0 = Math.min(z0, this.pz[i]); z1 = Math.max(z1, this.pz[i]);
    }
    const cell = 8, pad = 160;
    const T = (this.terrain = { cell, x0: x0 - pad, z0: z0 - pad });
    T.nx = Math.ceil((x1 - x0 + 2 * pad) / cell) + 1;
    T.nz = Math.ceil((z1 - z0 + 2 * pad) / cell) + 1;
    T.h = new Float32Array(T.nx * T.nz);
    T.dist = new Float32Array(T.nx * T.nz);
    const step = 14, m = Math.floor(this.n / step);
    this.knots = Array.from({ length: m }, (_, j) => j * step);
    for (let j = 0; j < T.nz; j++) for (let i = 0; i < T.nx; i++) {
      const g = this.wildHeight(T.x0 + i * cell, T.z0 + j * cell);
      T.h[j * T.nx + i] = g.h; T.dist[j * T.nx + i] = g.dist;
    }
  }

  /** Terrain height anywhere, from circuit heights plus noise. Slow: used to bake grids. */
  wildHeight(x, z) {
    let sw = 0, sh = 0, dm = Infinity;
    for (const q of this.knots) {
      const dx = x - this.px[q], dz = z - this.pz[q], d2 = dx * dx + dz * dz + 4;
      const w = 1 / (d2 * d2);
      sw += w; sh += w * this.py[q];
      if (d2 < dm) dm = d2;
    }
    const dist = Math.sqrt(dm);
    const far = smooth(45, 420, dist), mid = smooth(18, 90, dist), A = this.land;
    let h = sh / sw + mid * (fbm(x / 95, z / 95, 3) - 0.5) * A.near;
    if (A.form === 'mesa') {
      // Flat tops and steep sides, small ones nearby and large ones on the horizon.
      const f = fbm(x / 430 + 3, z / 430 + 8, 3), g = fbm(x / 1150 + 5, z / 1150 - 3, 3);
      h += smooth(60, 200, dist) * (46 * smooth(0.5, 0.55, f) + 38 * smooth(0.6, 0.64, f) + 9 * (f - 0.4)) + smooth(650, 1300, dist) * (190 * smooth(0.5, 0.54, g) + 120 * smooth(0.59, 0.62, g));
    } else if (A.form === 'peaks') {
      const r = 1 - Math.abs(2 * fbm(x / 1500 - 4, z / 1500 + 2, 5) - 1);
      h += far * (fbm(x / 420 + 3, z / 420 + 8, 4) - 0.3) * A.hill + smooth(350, 2400, dist) * r ** 3 * A.far;
    } else {
      h += far * (fbm(x / 520 + 3, z / 520 + 8, 4) - 0.32) * A.hill + smooth(700, 2600, dist) * fbm(x / 1300 - 4, z / 1300 + 2, 4) * A.far;
      if (A.form === 'cone') { const [cx, cz] = this.def.cone, r = Math.hypot(x - cx, z - cz); h += smooth(120, 500, dist) * (620 * Math.exp(-r / 430) * smooth(0, 150, r + 45) - 60 * (1 - smooth(60, 120, r))); }
    }
    const S = this.def.sea;
    if (S) { // the land runs out into the sea, on one side or all around
      const u = S.area ? inside(S.area, x, z) : (S.dir ? (x - this.def.start[0]) * S.dir[0] + (z - this.def.start[1]) * S.dir[1] : dist) + (S.at[1] - S.at[0] > 20 ? (fbm(x / 170 + 2, z / 170 + 6, 3) - 0.5) * 70 : 0);
      h = lerp(h, S.level - 14, smooth(S.at[0], S.at[1], u) * smooth(35, 70, dist));
    }
    return { h, dist };
  }

  terrainHeight(x, z) {
    const T = this.terrain;
    const u = clamp((x - T.x0) / T.cell, 0, T.nx - 1.001), v = clamp((z - T.z0) / T.cell, 0, T.nz - 1.001);
    const i = u | 0, j = v | 0, a = u - i, b = v - j, q = j * T.nx + i;
    return lerp(lerp(T.h[q], T.h[q + 1], a), lerp(T.h[q + T.nx], T.h[q + T.nx + 1], a), b);
  }

  /** Nearest centreline index. Fast when `hint` is close; falls back to a full search. */
  nearest(x, z, hint = -1) {
    const { px, pz, tx, tz, n, ds } = this;
    let i = hint;
    if (i >= 0) {
      for (let it = 0; it < 14; it++) {
        const along = (x - px[i]) * tx[i] + (z - pz[i]) * tz[i];
        if (Math.abs(along) <= ds * 0.5001) {
          if ((x - px[i]) ** 2 + (z - pz[i]) ** 2 < 3600) return i;
          break;
        }
        const st = clamp(Math.round(along / ds), -25, 25) || Math.sign(along);
        i = mod(i + st, n);
      }
    }
    let bd = Infinity, b = 0;
    for (let q = 0; q < n; q += 4) {
      const d = (x - px[q]) ** 2 + (z - pz[q]) ** 2;
      if (d < bd) { bd = d; b = q; }
    }
    for (let q = b - 4; q <= b + 4; q++) {
      const w = mod(q, n), d = (x - px[w]) ** 2 + (z - pz[w]) ** 2;
      if (d < bd) { bd = d; b = w; }
    }
    return b;
  }

  /** Track coordinates of a world point: out.i, out.s (metres), out.d (metres left of centre). */
  project(x, z, hint, out) {
    const i = this.nearest(x, z, hint);
    const dx = x - this.px[i], dz = z - this.pz[i];
    out.i = i;
    out.f = clamp((dx * this.tx[i] + dz * this.tz[i]) / this.ds, -0.5, 0.5);
    out.s = mod((i + out.f) * this.ds, this.L);
    out.d = dx * this.tz[i] - dz * this.tx[i];
    return out;
  }

  at(arr, i, f) {
    const n = this.n, j = f >= 0 ? (i + 1 === n ? 0 : i + 1) : (i === 0 ? n - 1 : i - 1);
    return arr[i] + (arr[j] - arr[i]) * Math.abs(f);
  }
  sample(arr, s) {
    const u = mod(s / this.ds, this.n), i = u | 0, j = i + 1 === this.n ? 0 : i + 1;
    return arr[i] + (arr[j] - arr[i]) * (u - i);
  }

  /** How damp the road is here, 0..1. The racing line dries first. */
  dampAt(s, d) {
    if (this.wet <= 0) return 0;
    const patch = noise2(s / 23, d / 6 + 40) * 0.7 + noise2(s / 7, d / 2.4) * 0.3;
    const off = d - this.sample(this.lineN, s);
    const dry = 0.42 * Math.exp(-(off * off) / 3.2);
    const damp = clamp(smooth(0.18, 0.62, patch + this.wet * 0.55 - 0.18) * (1 - dry), 0, 1) * smooth(0, 0.35, this.wet);
    return this.rain ? Math.max(damp, 0.5 + 0.12 * patch) : damp; // falling rain never lets the line dry
  }

  /** Full surface lookup under a wheel. Fills `o` in place to avoid garbage. */
  surface(x, z, hint, o) {
    this.project(x, z, hint, o);
    const { i, f, s, d } = o, ad = Math.abs(d);
    const base = this.at(this.py, i, f), xs = this.at(this.xs, i, f), g = this.at(this.grade, i, f);
    const hw = this.at(this.hw, i, f), left = d > 0;
    const curb = left ? this.curbL[i] : this.curbR[i];
    const bar = this.at(left ? this.barL : this.barR, i, f);
    o.hw = hw; o.curbH = 0;

    let type = SURF.GRASS;
    const past = ad - hw;
    if (past <= 0) type = SURF.ROAD;
    else if (curb > 0.5 && past < 1.25) type = SURF.CURB;
    else if ((left ? this.gravL[i] : this.gravR[i]) > 0.5) type = past < 3.4 ? SURF.RUNOFF : SURF.GRAVEL;
    if (!left && this.pitOn[i] && type !== SURF.ROAD) {
      const pd = d - this.pitD[i];
      if (pd > -10.5 && pd < 4.2) type = SURF.PIT;
    }

    let y = base + d * xs, nx, nz;
    const lx = this.tz[i], lz = -this.tx[i];
    let gx = g * this.tx[i] + xs * lx, gz = g * this.tz[i] + xs * lz;
    const wild = smooth(Math.min(hw + 5, bar - 2), bar + 3, ad);
    if (wild > 0) {
      const h = this.terrainHeight(x, z);
      gx = lerp(gx, (this.terrainHeight(x + 1, z) - h), wild);
      gz = lerp(gz, (this.terrainHeight(x, z + 1) - h), wild);
      y = lerp(y, h, wild);
    }
    o.grip = 1; o.drag = 0; o.soft = 1; o.damp = 0;
    switch (type) {
      case SURF.ROAD: case SURF.PIT: case SURF.RUNOFF: {
        y += Math.sin(s * 1.93 + d * 0.7) * 0.0009 + Math.sin(s * 0.57 - d * 0.4) * 0.0022;
        if (type === SURF.ROAD) {
          // Rubbered line grips best; marbles build up outside it through corners.
          const off = Math.abs(d - this.at(this.lineN, i, f));
          const marb = smooth(3.2, 5.6, off) * smooth(0.004, 0.012, Math.abs(this.k[i]));
          o.grip = 1 - 0.09 * marb;
        } else o.grip = 0.95;
        if (this.wet > 0) { o.damp = this.dampAt(s, d); o.grip *= 1 - 0.27 * o.damp; }
        break;
      }
      case SURF.CURB: {
        o.curbH = 0.045 * smooth(0, 0.9, past) + (Math.sin(s * 9) > 0 ? 0.009 : 0) * smooth(0.15, 0.5, past);
        y += o.curbH; o.grip = this.wet > 0 ? 0.72 : 0.94;
        break;
      }
      case SURF.GRASS:
        y += (Math.sin(x * 1.3) * Math.sin(z * 1.1) * 0.014 + Math.sin(x * 0.41 + z * 0.33) * 0.018) - 0.015;
        o.grip = this.wet > 0 ? 0.36 : 0.5; o.drag = 0.045; o.soft = 1.8;
        break;
      case SURF.GRAVEL:
        y += Math.sin(x * 2.1) * Math.sin(z * 1.9) * 0.016 - 0.03;
        o.grip = 0.52; o.drag = 0.24; o.soft = 2.4;
        break;
    }
    nx = -gx; nz = -gz;
    const l = 1 / Math.sqrt(nx * nx + nz * nz + 1);
    o.type = type; o.y = y; o.nx = nx * l; o.ny = l; o.nz = nz * l;
    return o;
  }

  /** Height used by the visible mesh: the same surface the wheels feel, minus micro-bumps. */
  visualHeight(i, d, x, z) {
    const ad = Math.abs(d), left = d > 0, hw = this.hw[i], bar = left ? this.barL[i] : this.barR[i], past = ad - hw;
    let y = this.py[i] + d * this.xs[i];
    const wild = smooth(Math.min(hw + 5, bar - 2), bar + 3, ad);
    if (wild > 0) y = lerp(y, this.terrainHeight(x, z), wild);
    if ((left ? this.curbL[i] : this.curbR[i]) > 0.5 && past > 0 && past < 1.27) y += 0.05 * smooth(0, 0.9, past);
    else if (past > 1.28 && !(this.pitOn[i] && !left)) y -= 0.02;
    return y;
  }

  /** World position of a track coordinate. */
  worldAt(s, d) {
    const u = mod(s / this.ds, this.n), i = u | 0, j = (i + 1) % this.n, f = u - i;
    const tx = lerp(this.tx[i], this.tx[j], f), tz = lerp(this.tz[i], this.tz[j], f);
    return {
      x: lerp(this.px[i], this.px[j], f) + tz * d,
      z: lerp(this.pz[i], this.pz[j], f) - tx * d,
      y: lerp(this.py[i], this.py[j], f) + d * this.sample(this.xs, s),
      yaw: Math.atan2(tx, tz),
    };
  }

  /** Minimum-curvature line inside the white lines, solved coarse to fine. */
  #racingLine() {
    let step = 16, N = Math.round(this.n / step), off = new Float64Array(N);
    const margin = 1.4;
    for (;;) {
      const cx = new Float64Array(N), cz = new Float64Array(N), lx = new Float64Array(N), lz = new Float64Array(N), lim = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        const q = Math.floor((i * this.n) / N);
        cx[i] = this.px[q]; cz[i] = this.pz[q]; lx[i] = this.tz[q]; lz[i] = -this.tx[q]; lim[i] = this.hw[q] - margin;
      }
      const X = (i) => cx[i] + lx[i] * off[i], Z = (i) => cz[i] + lz[i] * off[i];
      for (let it = 0; it < 900; it++) for (let i = 0; i < N; i++) {
        const a = mod(i - 1, N), b = (i + 1) % N, c = mod(i - 2, N), d = (i + 2) % N;
        const tx = (4 * (X(a) + X(b)) - X(c) - X(d)) / 6, tz = (4 * (Z(a) + Z(b)) - Z(c) - Z(d)) / 6;
        const want = (tx - cx[i]) * lx[i] + (tz - cz[i]) * lz[i];
        off[i] = clamp(off[i] + 1.35 * (want - off[i]), -lim[i], lim[i]);
      }
      if (step <= 4) break;
      step /= 2;
      const M = Math.round(this.n / step), up = new Float64Array(M);
      for (let i = 0; i < M; i++) {
        const u = (i * N) / M, q = Math.floor(u);
        up[i] = lerp(off[q % N], off[(q + 1) % N], u - q);
      }
      off = up; N = M;
    }
    const fine = new Float64Array(this.n);
    for (let i = 0; i < this.n; i++) {
      const u = (i * N) / this.n, q = Math.floor(u);
      fine[i] = lerp(off[q % N], off[(q + 1) % N], u - q);
    }
    this.lineN = smoothRing(fine, 4, 2);
    const n = this.n, h = 6, k = new Float64Array(n);
    const X = (i) => this.px[i] + this.tz[i] * this.lineN[i], Z = (i) => this.pz[i] - this.tx[i] * this.lineN[i];
    this.lineDs = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = mod(i - h, n), b = (i + h) % n;
      const ax = X(i) - X(a), az = Z(i) - Z(a), bx = X(b) - X(i), bz = Z(b) - Z(i);
      const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      k[i] = Math.asin(clamp((az * bx - ax * bz) / (la * lb), -1, 1)) / ((la + lb) / 2);
      this.lineDs[i] = ((la + lb) / (2 * h));
    }
    this.lineK = smoothRing(k, 3, 2);
  }

  /** Fastest speed at each metre for a car with this much grip, power and downforce. */
  buildSpeedProfile({ mu = 1.42, power = 385e3, mass = 1330, cl = 2.6, cd = 1.08, brake = 0.93, vmax = 82 } = {}) {
    const n = this.n, v = new Float64Array(n), c = (0.6 * cl) / mass, g = 9.81;
    for (let i = 0; i < n; i++) {
      const k = Math.abs(this.lineK[i]), bank = -this.xs[i] * Math.sign(this.lineK[i]);
      const den = k - mu * c;
      v[i] = den > 1e-5 ? Math.min(vmax, Math.sqrt((mu * g + bank * g) / den)) : vmax;
    }
    const gripLeft = (i, vv) => {
      const total = mu * (g + c * vv * vv), lat = vv * vv * Math.abs(this.lineK[i]);
      return Math.sqrt(Math.max(0, total * total - lat * lat));
    };
    for (let pass = 0; pass < 2; pass++) for (let q = n - 1; q >= 0; q--) {
      const j = (q + 1) % n, vv = v[j];
      const a = gripLeft(j, vv) * brake + (0.6 * cd * vv * vv) / mass + g * this.grade[q];
      v[q] = Math.min(v[q], Math.sqrt(vv * vv + 2 * a * this.lineDs[q]));
    }
    for (let pass = 0; pass < 2; pass++) for (let q = 0; q < n; q++) {
      const j = (q + 1) % n, vv = Math.max(v[q], 8);
      const a = Math.min(gripLeft(q, vv) * 0.56, power / (mass * vv)) - (0.6 * cd * vv * vv) / mass - g * this.grade[q];
      v[j] = Math.min(v[j], Math.sqrt(Math.max(64, vv * vv + 2 * a * this.lineDs[q])));
    }
    this.lineV = v;
    let t = 0;
    for (let i = 0; i < n; i++) t += (this.lineDs[i] * this.ds) / v[i];
    this.idealLap = t;
    return v;
  }
}
