import * as THREE from 'three';
import { softSprite } from './textures.js';
import { SURF } from '../sim/track.js';
import { clamp } from '../sim/math.js';

const SEG = 7000, PART = 1100;

/** Skid marks, tire smoke, dust, spray, sparks and the optional driving line. */
export class Effects {
  constructor(scene, track) {
    this.track = track; this.scene = scene;
    // Skid marks: a ring buffer of quads
    const g = new THREE.BufferGeometry();
    this.sp = new Float32Array(SEG * 12); this.sa = new Float32Array(SEG * 4);
    g.setAttribute('position', (this.spA = new THREE.BufferAttribute(this.sp, 3).setUsage(THREE.DynamicDrawUsage)));
    g.setAttribute('aAlpha', (this.saA = new THREE.BufferAttribute(this.sa, 1).setUsage(THREE.DynamicDrawUsage)));
    const idx = new Uint32Array(SEG * 6); for (let i = 0; i < SEG; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -1.5, side: THREE.DoubleSide,
      vertexShader: 'attribute float aAlpha; varying float vA; void main(){ vA = aAlpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(vec3(.012), vA); }' });
    this.skid = new THREE.Mesh(g, m); this.skid.frustumCulled = false; scene.add(this.skid);
    this.head = 0; this.last = new Map();

    // Particles
    const pg = new THREE.BufferGeometry();
    this.pp = new Float32Array(PART * 3); this.pc = new Float32Array(PART * 4); this.ps = new Float32Array(PART);
    pg.setAttribute('position', new THREE.BufferAttribute(this.pp, 3).setUsage(THREE.DynamicDrawUsage)); pg.setAttribute('aCol', new THREE.BufferAttribute(this.pc, 4).setUsage(THREE.DynamicDrawUsage)); pg.setAttribute('aSize', new THREE.BufferAttribute(this.ps, 1).setUsage(THREE.DynamicDrawUsage));
    this.pm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uMap: { value: softSprite() }, uH: { value: 800 } },
      vertexShader: 'attribute vec4 aCol; attribute float aSize; varying vec4 vC; uniform float uH; void main(){ vC = aCol; vec4 p = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p; gl_PointSize = min(420., aSize * uH * projectionMatrix[1][1] * .5 / max(.3, -p.z)); vC.a *= smoothstep(.4, 2.2, -p.z); }',
      fragmentShader: 'varying vec4 vC; uniform sampler2D uMap; void main(){ float a = texture2D(uMap, gl_PointCoord).a * vC.a; if (a < .004) discard; gl_FragColor = vec4(vC.rgb, a); }' });
    this.points = new THREE.Points(pg, this.pm); this.points.frustumCulled = false; this.points.renderOrder = 5; scene.add(this.points);
    this.P = Array.from({ length: PART }, () => ({ life: 0, max: 1, vx: 0, vy: 0, vz: 0, size: 0, grow: 0, a: 0, g: 0 })); this.pi = 0;
    this.light = 1;
    this.#line(scene);
  }

  /** Another map: no old marks, and its own driving line. */
  setTrack(track) { this.track = track; this.clear(); this.line.removeFromParent(); this.line.geometry.dispose(); this.line.material.dispose(); this.#line(this.scene); }

  #line(scene) {
    const T = this.track, pos = [], at = [], idx = [];
    for (let i = 0; i <= T.n; i += 2) {
      const q = i % T.n;
      for (const o of [-0.34, 0.34]) { const d = T.lineN[q] + o, x = T.px[q] + T.tz[q] * d, z = T.pz[q] - T.tx[q] * d; pos.push(x, T.visualHeight(q, d, x, z) + 0.035, z); at.push(q * T.ds, T.lineV[q], o > 0 ? 1 : -1); }
      if (i) { const k = pos.length / 3 - 4; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aL', new THREE.Float32BufferAttribute(at, 3)); g.setIndex(idx);
    this.lineU = { uS: { value: 0 }, uV: { value: 0 }, uL: { value: T.L } };
    this.line = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, uniforms: this.lineU,
      vertexShader: 'attribute vec3 aL; varying vec3 vL; void main(){ vL = aL; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec3 vL; uniform float uS, uV, uL; void main(){
        float a = mod(vL.x - uS + uL, uL); if (a < 5. || a > 190.) discard;
        float ch = fract((vL.x + abs(vL.z) * .5) / 3.2); if (ch > .55) discard;
        float ok = sqrt(vL.y * vL.y + 2. * 9.5 * a), r = (uV - ok) / 9.;
        vec3 c = r < 0. ? mix(vec3(.05, .75, .3), vec3(1., .72, .05), clamp(1. + r * 1.6, 0., 1.)) : mix(vec3(1., .72, .05), vec3(1., .07, .04), clamp(r * 1.8, 0., 1.));
        gl_FragColor = vec4(c, .62 * smoothstep(5., 14., a) * (1. - smoothstep(130., 190., a))); }` }));
    this.line.frustumCulled = false; this.line.visible = false; scene.add(this.line);
  }

  spawn(x, y, z, vx, vy, vz, o) {
    const i = this.pi; this.pi = (i + 1) % PART; const p = this.P[i];
    this.pp[i * 3] = x; this.pp[i * 3 + 1] = y; this.pp[i * 3 + 2] = z;
    p.vx = vx; p.vy = vy; p.vz = vz; p.life = p.max = o.life; p.size = o.size; p.grow = o.grow; p.a = o.a; p.g = o.g ?? 0; p.drag = o.drag ?? 1.6;
    const L = o.lit === false ? 1 : this.light; this.pc[i * 4] = o.c[0] * L; this.pc[i * 4 + 1] = o.c[1] * L; this.pc[i * 4 + 2] = o.c[2] * L;
  }

  /** Called once per physics tick for cars near the camera. */
  emit(cars, cam, dt) {
    let dirty = false;
    for (const c of cars) {
      if ((c.x - cam.x) ** 2 + (c.z - cam.z) ** 2 > 210 * 210) { this.last.delete(c); continue; }
      let L = this.last.get(c); if (!L) this.last.set(c, (L = [null, null, null, null]));
      for (let i = 0; i < 4; i++) {
        const w = c.wheels[i], o = w.surf, hard = o.type === SURF.ROAD || o.type === SURF.CURB || o.type === SURF.PIT || o.type === SURF.RUNOFF;
        const slide = clamp((w.slideV - 2.2) / 6, 0, 1) * clamp((w.rho - 1.25) * 1.3, 0, 1) * clamp(w.load / 2500, 0, 1);
        const a = hard ? slide * 0.62 * (1 - o.damp * 0.8) : w.load > 400 && c.speed > 3 ? 0.42 : 0;
        if (a > 0.04) {
          const rx = c.R[0] * 0.125, rz = c.R[6] * 0.125, y = w.cy + 0.014, l = L[i];
          if (l && (l.x - w.cx) ** 2 + (l.z - w.cz) ** 2 > 0.09) {
            const h = this.head; this.head = (h + 1) % SEG;
            this.sp.set([l.x - l.rx, l.y, l.z - l.rz, l.x + l.rx, l.y, l.z + l.rz, w.cx - rx, y, w.cz - rz, w.cx + rx, y, w.cz + rz], h * 12); this.sa.set([l.a, l.a, a, a], h * 4);
            this.spA.addUpdateRange(h * 12, 12); this.saA.addUpdateRange(h * 4, 4); dirty = true; L[i] = { x: w.cx, y, z: w.cz, rx, rz, a };
          } else if (!l) L[i] = { x: w.cx, y, z: w.cz, rx, rz, a: 0 };
        } else L[i] = null;

        const R = Math.random;
        if (hard && slide > 0.32 && o.damp < 0.4 && R() < slide * dt * 75) this.spawn(w.cx, w.cy + 0.1, w.cz, c.vx * 0.25 + R() - 0.5, 0.5 + R() * 0.7, c.vz * 0.25 + R() - 0.5, { life: 0.9 + R() * 1.1, size: 0.55, grow: 2.5, a: 0.1 + 0.22 * slide, c: [0.75, 0.76, 0.78] });
        else if (!hard && c.speed > 6 && R() < dt * Math.min(48, c.speed * 1.2)) { const gr = o.type === SURF.GRAVEL; this.spawn(w.cx, w.cy + 0.08, w.cz, c.vx * 0.35 + (R() - 0.5) * 3, 0.9 + R() * 1.8, c.vz * 0.35 + (R() - 0.5) * 3, { life: 0.7 + R() * 0.9, size: 0.5, grow: gr ? 2.7 : 1.7, a: gr ? 0.34 : 0.2, c: gr ? [0.58, 0.49, 0.35] : [0.34, 0.29, 0.19] }); }
        else if (hard && o.damp > 0.25 && c.speed > 14 && R() < o.damp * dt * Math.min(80, c.speed * 1.5)) this.spawn(w.cx, w.cy + 0.15, w.cz, c.vx * 0.55 + (R() - 0.5) * 2, 1 + R() * 1.7, c.vz * 0.55 + (R() - 0.5) * 2, { life: 0.5 + R() * 0.6, size: 0.5, grow: 3, a: 0.13, c: [0.72, 0.76, 0.8] });
      }
    }
    if (dirty) this.spA.needsUpdate = this.saA.needsUpdate = true;
  }

  sparks(x, y, z, v) {
    const n = Math.min(26, 4 + v * 2), R = Math.random;
    for (let i = 0; i < n; i++) this.spawn(x, y + R() * 0.3, z, (R() - 0.5) * 9, R() * 4.5, (R() - 0.5) * 9, { life: 0.25 + R() * 0.45, size: 0.045, grow: 0, a: 1, g: 9.8, drag: 0.6, c: [6, 2.6, 0.5], lit: false });
  }

  update(dt) {
    for (let i = 0; i < PART; i++) {
      const p = this.P[i]; if (p.life <= 0) { this.pc[i * 4 + 3] = 0; continue; }
      p.life -= dt; const k = Math.max(0, p.life / p.max), d = Math.exp(-p.drag * dt);
      p.vx *= d; p.vz *= d; p.vy = p.vy * d - p.g * dt; this.pp[i * 3] += p.vx * dt; this.pp[i * 3 + 1] += p.vy * dt; this.pp[i * 3 + 2] += p.vz * dt;
      this.ps[i] = p.size + p.grow * (1 - k); this.pc[i * 4 + 3] = p.a * k * Math.min(1, (1 - k) * 9 + (p.g ? 1 : 0));
    }
    const A = this.points.geometry.attributes; A.position.needsUpdate = A.aCol.needsUpdate = A.aSize.needsUpdate = true;
  }

  clear() { this.sa.fill(0); this.saA.clearUpdateRanges(); this.saA.needsUpdate = true; this.last.clear(); this.P.forEach((p) => (p.life = 0)); }
}
