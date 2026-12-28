import * as THREE from 'three';
import { GT_SPEC as S } from '../sim/vehicle.js';

const PUFFS = 8, PIPES = [0.13, -0.13];

/** Exhaust flames when unburnt fuel lights in the pipes: on gear changes and when lifting off at high revs. */
export class Flames {
  constructor(scene, noise, cars = 16) {
    const n = cars * 2, g = new THREE.InstancedBufferGeometry(), puff = new Float32Array(n * PUFFS); for (let i = 0; i < puff.length; i++) puff[i] = i % PUFFS === 0 ? -1 : ((i % PUFFS) - 1) / (PUFFS - 2);
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('aPuff', new THREE.InstancedBufferAttribute(puff, 1));
    this.base = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4, false, PUFFS).setUsage(THREE.DynamicDrawUsage); this.axis = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4, false, PUFFS).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aBase', this.base); g.setAttribute('aAxis', this.axis); g.instanceCount = 0; this.u = { uNoise: { value: noise }, uClock: { value: 0 } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: this.u,
      vertexShader: `attribute float aPuff; attribute vec4 aBase, aAxis; varying vec2 vQ; varying vec3 vK;
        void main(){ vQ = position.xy; float p = aBase.w; vK = vec3(aPuff, p, aAxis.w); vec3 w;
          if (aPuff < 0.) w = aBase.xyz + aAxis.xyz * .35 + vec3(position.x * 1.25, -.285, position.y * 1.25);
          else { vec3 r = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), u = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]); float size = mix(.05, .125, sin(aPuff * 2.6)) * (.6 + .6 * p) * (1. - .45 * aPuff); w = aBase.xyz + aAxis.xyz * aPuff * (.16 + .52 * p) + (r * position.x + u * position.y) * size + vec3(0., aPuff * aPuff * .05, 0.); }
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`,
      fragmentShader: `varying vec2 vQ; varying vec3 vK; uniform sampler2D uNoise; uniform float uClock;
        void main(){ float r = length(vQ), t = vK.x, p = vK.y; if (r > 1.) discard;
          if (t < 0.) { gl_FragColor = vec4(vec3(1., .33, .07) * .22 * p * pow(1. - r, 2.), 1.); return; }
          float n = texture2D(uNoise, vQ * .06 + vec2(vK.z + t * .3, vK.z * 1.7 + t * .5 - uClock * 1.9)).g, a = smoothstep(1., .1, r + (n - .5) * 1.3 * (.35 + t)) * p;
          // Blue-white at the pipe, then yellow, then orange as it cools. Values far above 1 feed the bloom.
          vec3 c = mix(vec3(1.4, 2.2, 6.), vec3(8., 3.6, .8), smoothstep(.0, .22, t)); c = mix(c, vec3(5.5, 1.25, .12), smoothstep(.25, .75, t)); c = mix(c, vec3(2.4, .3, .03), smoothstep(.7, 1., t));
          gl_FragColor = vec4(c * a * a * (1. - .55 * t), 1.); }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 7; this.mesh.visible = false; scene.add(this.mesh); this.state = new Map(); this.max = cars;
  }

  /** `pop` is called with the car and its strength each time a flame lights. */
  update(cars, dt, clock, cam, pop) {
    this.u.uClock.value = clock; let k = 0; const v = new THREE.Vector3(), ax = new THREE.Vector3(), R = Math.random;
    for (const c of cars) {
      const e = c.e.car; let s = this.state.get(e); if (!s) this.state.set(e, (s = { p: 0, shift: 0, th: 0, left: 0, wait: 0, seed: R() }));
      const revs = Math.max(0, Math.min(1, (e.rpm - 5200) / 2600)), th = e.throttle ?? 0;
      if (e.shiftT > 0 && s.shift <= 0 && revs > 0.05 && e.speed > 8) { s.left = e.shifted < 0 ? 2 + ((R() * 2) | 0) : R() < 0.55 ? 1 : 0; s.wait = 0; }
      if (s.th > 0.6 && th < 0.15 && revs > 0.35) { s.left = Math.max(s.left, 1 + ((R() * 3) | 0)); s.wait = 0.03; }
      s.shift = e.shiftT; s.th += (th - s.th) * Math.min(1, dt * 14); s.wait -= dt;
      if (s.left > 0 && s.wait <= 0) { s.left--; s.wait = 0.06 + R() * 0.11; s.p = 0.6 + 0.4 * R(); s.seed = R(); if (cam.distanceToSquared(c.pos) < 3600) pop?.(e, s.p); }
      s.p = s.p * Math.exp(-dt * 11); if (s.p < 0.03 || k >= this.max * 2 || cam.distanceToSquared(c.pos) > 40000) continue;
      ax.set(0, 0.06, -1).applyQuaternion(c.quat); for (const x of PIPES) { v.set(x, 0.33 - S.cgH, -2.2).applyQuaternion(c.quat).add(c.pos); this.base.setXYZW(k, v.x, v.y, v.z, Math.min(1, s.p * 1.25)); this.axis.setXYZW(k++, ax.x, ax.y, ax.z, s.seed + x); }
    }
    this.mesh.visible = k > 0; this.mesh.geometry.instanceCount = k * PUFFS; if (k) this.base.needsUpdate = this.axis.needsUpdate = true;
  }
  clear() { this.state.clear(); this.mesh.visible = false; }
}
