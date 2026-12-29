import { clamp } from './math.js';

const P = { i: 0, f: 0, s: 0, d: 0 };

/** Apply an impulse to a car at a world-space offset, in the ground plane. */
function push(car, rx, rz, jx, jz) {
  const m = car.mass, I = car.spec.inertia[1];
  car.vx += jx / m; car.vz += jz / m;
  car.wy += clamp((rz * jx - rx * jz) / I, -2.5, 2.5);
}

function contact(car, rx, rz, nx, nz, depth, e, mu) {
  // n points away from the wall, into the track.
  car.x += nx * depth * 0.6; car.z += nz * depth * 0.6;
  const vx = car.vx + car.wy * rz, vz = car.vz - car.wy * rx;
  const vn = vx * nx + vz * nz;
  if (vn >= 0) return 0;
  const m = car.mass, I = car.spec.inertia[1], c = rz * nx - rx * nz;
  const j = (-(1 + e) * vn) / (1 / m + (c * c) / I);
  const tx = -nz, tz = nx, vt = vx * tx + vz * tz, ct = rz * tx - rx * tz;
  const jt = clamp(-vt / (1 / m + (ct * ct) / I), -mu * j, mu * j);
  push(car, rx, rz, nx * j + tx * jt, nz * j + tz * jt);
  return -vn;
}

/** Keep a car inside the barriers and on its side of the pit wall. */
export function collideBarriers(car, track, onHit) {
  const { halfL, halfW } = car.spec, R = car.R;
  const ad = car.proj.d, i0 = car.proj.i;
  if (ad < track.barL[i0] - 3 && -ad < track.barR[i0] - 3 && !(track.pitOn[i0] && ad < -5)) return;
  const wallD = -track.pit.wallOffset, inLane = car.proj.d < wallD;
  for (let c = 0; c < 4; c++) {
    const sx = c & 1 ? halfW : -halfW, sz = c & 2 ? halfL : -halfL;
    const rx = R[0] * sx + R[2] * sz, rz = R[6] * sx + R[8] * sz;
    track.project(car.x + rx, car.z + rz, i0, P);
    const i = P.i, lx = track.tz[i], lz = -track.tx[i];
    let hit = 0;
    if (P.d > track.barL[i]) hit = contact(car, rx, rz, -lx, -lz, P.d - track.barL[i], 0.12, 0.32);
    else if (P.d < -track.barR[i]) hit = contact(car, rx, rz, lx, lz, -track.barR[i] - P.d, 0.12, 0.32);
    else if (track.pitWall[i]) {
      if (inLane && P.d > wallD - 0.25) hit = contact(car, rx, rz, -lx, -lz, P.d - wallD + 0.25, 0.1, 0.3);
      else if (!inLane && P.d < wallD + 0.25) hit = contact(car, rx, rz, lx, lz, wallD + 0.25 - P.d, 0.1, 0.3);
    }
    if (hit > 0.6) {
      car.damage = Math.min(1, car.damage + Math.max(0, hit - 5) * 0.022);
      onHit?.(car, hit, car.x + rx, car.y, car.z + rz, null);
    }
  }
}

/** Oriented-box collision between two cars in the ground plane. `ease` limits how far they are pushed apart at once, for cars whose position is only a prediction. */
export function collideCars(a, b, onHit, ease = Infinity) {
  const dx = b.x - a.x, dz = b.z - a.z, reach = 2 * a.spec.halfL + 0.4;
  if (dx * dx + dz * dz > reach * reach || Math.abs(a.y - b.y) > 1.6) return false;
  const hl = a.spec.halfL, hw = a.spec.halfW;
  const axes = [[a.R[2], a.R[8]], [a.R[0], a.R[6]], [b.R[2], b.R[8]], [b.R[0], b.R[6]]];
  let min = Infinity, nx = 0, nz = 0;
  for (const [ux, uz] of axes) {
    const l = Math.hypot(ux, uz), x = ux / l, z = uz / l;
    const ra = hl * Math.abs(a.R[2] * x + a.R[8] * z) + hw * Math.abs(a.R[0] * x + a.R[6] * z);
    const rb = hl * Math.abs(b.R[2] * x + b.R[8] * z) + hw * Math.abs(b.R[0] * x + b.R[6] * z);
    const dist = dx * x + dz * z, pen = ra + rb - Math.abs(dist);
    if (pen <= 0) return false;
    if (pen < min) { min = pen; const s = dist < 0 ? -1 : 1; nx = x * s; nz = z * s; }
  }
  // Contact point: average of the corners of each car that lie inside the other.
  let px = 0, pz = 0, n = 0;
  for (const [p, q] of [[a, b], [b, a]]) for (let c = 0; c < 4; c++) {
    const sx = c & 1 ? hw : -hw, sz = c & 2 ? hl : -hl;
    const wx = p.x + p.R[0] * sx + p.R[2] * sz, wz = p.z + p.R[6] * sx + p.R[8] * sz;
    const ex = wx - q.x, ez = wz - q.z;
    if (Math.abs(ex * q.R[2] + ez * q.R[8]) <= hl + 0.05 && Math.abs(ex * q.R[0] + ez * q.R[6]) <= hw + 0.05) { px += wx; pz += wz; n++; }
  }
  if (!n) { px = (a.x + b.x) / 2; pz = (a.z + b.z) / 2; } else { px /= n; pz /= n; }
  const apart = Math.min(min * 0.5, ease); a.x -= nx * apart; a.z -= nz * apart; b.x += nx * apart; b.z += nz * apart;
  const ax = px - a.x, az = pz - a.z, bx = px - b.x, bz = pz - b.z;
  const vx = b.vx + b.wy * bz - a.vx - a.wy * az, vz = b.vz - b.wy * bx - a.vz + a.wy * ax;
  const vn = vx * nx + vz * nz;
  if (vn >= 0) return true;
  const ca = az * nx - ax * nz, cb = bz * nx - bx * nz, I = a.spec.inertia[1];
  const inv = 1 / a.mass + 1 / b.mass + (ca * ca + cb * cb) / I;
  const j = (-1.15 * vn) / inv, tx = -nz, tz = nx, vt = vx * tx + vz * tz;
  const jt = clamp(-vt / (inv * 1.6), -0.22 * j, 0.22 * j);
  const jx = nx * j + tx * jt, jz = nz * j + tz * jt;
  push(b, bx, bz, jx, jz); push(a, ax, az, -jx, -jz);
  if (-vn > 0.5) {
    const h = Math.max(0, -vn - 5) * 0.015;
    a.damage = Math.min(1, a.damage + h); b.damage = Math.min(1, b.damage + h);
    onHit?.(a, -vn, px, a.y, pz, b);
  }
  return true;
}
