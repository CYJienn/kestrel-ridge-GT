import * as THREE from 'three';
import { clamp, wrapAngle, smooth } from '../sim/math.js';
import { GT_SPEC as S } from '../sim/vehicle.js';

export const VIEWS = ['chase', 'far', 'cockpit', 'hood', 'bumper'];
const V = () => new THREE.Vector3();

export class CameraRig {
  constructor(track) {
    this.cam = new THREE.PerspectiveCamera(58, 1, 0.08, 9000); this.view = 'chase'; this.yaw = 0; this.pitch = 0; this.fov = 58; this.shake = 0; this.first = true; this.zoom = 1; this.t = 0; this.gx = 0; this.gz = 0; this.gy = 0;
    this.setTrack(track);
  }
  setTrack(track) {
    this.track = track; this.spot = null; this.spots = [];
    for (let s = 40; s < track.L; s += 190) { const i = Math.floor(s / track.ds) % track.n, side = track.pitOn[i] ? 1 : track.lineK[i] > 0 ? -1 : 1, d = side * ((side > 0 ? track.barL[i] : track.barR[i]) + 1.2), p = track.worldAt(s, d); this.spots.push({ s, p: new THREE.Vector3(p.x, track.visualHeight(i, d, p.x, p.z) + 3.4 + ((s * 7) % 3), p.z) }); }
  }
  cut() { this.first = true; }

  update(dt, car, pos, quat, view, back = false) {
    const c = this.cam, f = V().set(0, 0, 1).applyQuaternion(quat), up = V().set(0, 1, 0).applyQuaternion(quat); this.t += dt;
    const v = car.speed, k = (r) => (this.first ? 1 : 1 - Math.exp(-r * dt)); let fov = 58; c.up.set(0, 1, 0);
    this.gx += (car.gLat - this.gx) * k(6); this.gz += (car.gLong - this.gz) * k(6); this.gy += (car.gVert - this.gy) * k(14);
    const rough = car.wheels.reduce((a, w) => a + (w.surf.type === 0 || w.surf.type === 5 ? 0 : 1), 0) / 4;
    this.shake += ((v / 80) ** 2 * 0.35 + rough * clamp(v / 25, 0, 1) - this.shake) * k(8);
    const n = (a) => (Math.sin(this.t * a) + Math.sin(this.t * a * 1.73 + 1.3)) * 0.5;

    if (view === 'chase' || view === 'far') {
      const far = view === 'far', travel = v > 5 ? Math.atan2(car.vx, car.vz) : Math.atan2(f.x, f.z), head = Math.atan2(f.x, f.z);
      const aim = head + clamp(wrapAngle(travel - head), -0.7, 0.7) * smooth(5, 16, v) * 0.55 + (back ? Math.PI : 0);
      if (this.first || back !== this.wasBack) this.yaw = aim; this.yaw += wrapAngle(aim - this.yaw) * k(7.5);
      const sl = Math.asin(clamp(f.y, -1, 1)); this.pitch += (sl - this.pitch) * k(4);
      const D = (far ? 6.9 : 5.15) + clamp(car.gLong, -2.2, 1.2) * -0.11 * -1 + v * 0.006, H = far ? 1.95 : 1.36;
      this.dist = this.first || !this.dist ? D : this.dist + (D - this.dist) * k(5);
      const dir = V().set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      c.position.copy(pos).addScaledVector(dir, -this.dist); c.position.y += H - Math.tan(this.pitch) * this.dist * 0.85 + n(31) * this.shake * 0.012;
      const ti = this.track.nearest(c.position.x, c.position.z, car.proj.i), dx = c.position.x - this.track.px[ti], dz = c.position.z - this.track.pz[ti], dd = dx * this.track.tz[ti] - dz * this.track.tx[ti];
      c.position.y = Math.max(c.position.y, this.track.visualHeight(ti, dd, c.position.x, c.position.z) + 0.55);
      c.lookAt(V().copy(pos).addScaledVector(dir, 7.5).add(V().set(0, 0.42 + Math.tan(this.pitch) * 7, 0))); c.rotateZ(clamp(this.gx, -2.5, 2.5) * 0.006);
      fov = 54 + v * 0.17;
    } else if (view === 'show') {
      // Menu beauty shot: drift around the front of the car, which sits to the right of the menu panel.
      const head = Math.atan2(f.x, f.z); if (this.first) this.yaw = head; this.yaw += wrapAngle(head - this.yaw) * k(5);
      const a = this.yaw + 0.62 * Math.cos(this.t * 0.16) + 0.05, D = 6.7, T = this.track, i = car.proj.i; let x = pos.x + Math.sin(a) * D, z = pos.z + Math.cos(a) * D;
      const j = T.nearest(x, z, i), d = (x - T.px[j]) * T.tz[j] - (z - T.pz[j]) * T.tx[j], q = clamp(d, 0.7 - T.barR[j], T.barL[j] - 0.7); x += (q - d) * T.tz[j]; z -= (q - d) * T.tx[j];
      c.position.set(x, Math.max(pos.y + 0.52, T.visualHeight(j, q, x, z) + 0.6), z);
      const to = V().copy(pos).sub(c.position), side = V().set(-to.z, 0, to.x).normalize(); c.lookAt(V().copy(pos).addScaledVector(side, c.aspect > 1.25 ? -1.55 : 0).add(V().set(0, 0.12, 0))); fov = 40;
    } else if (view === 'tv') {
      if (this.first || !this.spot || this.track.linS(this.spot.s - car.proj.s) < -75 || this.track.linS(this.spot.s - car.proj.s) > 260) { let b = null, bd = 1e9; for (const q of this.spots) { const d = this.track.linS(q.s - car.proj.s - 70); if (Math.abs(d) < bd) { bd = Math.abs(d); b = q; } } this.spot = b; this.first = true; }
      c.position.copy(this.spot.p); const tgt = V().copy(pos).addScaledVector(V().set(car.vx, 0, car.vz), 0.1); tgt.y += 0.3; this.look = this.first || !this.look ? tgt : this.look.lerp(tgt, 1 - Math.exp(-dt * 12)); c.lookAt(this.look);
      fov = clamp((760 * this.zoom) / Math.max(12, c.position.distanceTo(pos)), 6, 52); if (this.first) this.fov = fov;
    } else {
      const L = { cockpit: [0, 0.912, 0.45], hood: [0, 0.95, 1.5], bumper: [0, 0.42, 2.5] }[view], o = V().set(L[0], L[1] - S.cgH, L[2]);
      if (view === 'cockpit') { o.x += clamp(this.gx, -2.5, 2.5) * -0.011; o.z += clamp(this.gz, -2.5, 1.5) * -0.013; o.y += clamp(this.gy, -1.5, 1.5) * -0.008; }
      const j = this.shake * (view === 'cockpit' ? 0.0022 : 0.0035); o.y += n(47) * j; o.x += n(39) * j;
      c.position.copy(o.applyQuaternion(quat).add(pos)); c.up.copy(up);
      const look = f.clone(); if (view === 'cockpit') { const a = clamp(car.steer * 0.55 + car.beta * 0.3, -0.22, 0.22); look.applyAxisAngle(up, a); look.addScaledVector(up, -0.06); } if (back) look.negate();
      c.lookAt(c.position.clone().add(look)); fov = view === 'cockpit' ? 62 + v * 0.05 : 66 + v * 0.1;
    }
    if (c.aspect < 1) fov = Math.min(95, fov * 1.45); // a phone held upright
    this.wasBack = back; this.fov += (fov - this.fov) * k(view === 'tv' ? 4 : 6); const near = view === 'cockpit' ? 0.04 : 0.12;
    if (Math.abs(c.fov - this.fov) > 0.01 || c.near !== near) { c.fov = this.fov; c.near = near; c.updateProjectionMatrix(); }
    this.first = false;
  }
}
