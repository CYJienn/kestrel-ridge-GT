// The end of a championship: three drivers on their steps in front of their cars, a trophy and confetti.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, clamp, smooth } from '../sim/math.js';
import { canvas } from './textures.js';

const AT = -10, AT_BACK = 20, STEP = 2.3, DEEP = 1.7; // metres from the start line, width and depth of a step
/** First, second, third: which side (seen from the front), height of the step, when they arrive (seconds), color of the medal. */
const PLACES = [{ x: 0, h: 1.15, at: 4.2, col: 0xe8b923 }, { x: -STEP, h: 0.78, at: 2.6, col: 0xbfc7cd }, { x: STEP, h: 0.5, at: 1.2, col: 0xb87333 }];
const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.75, ...o });

function driver(liv) {
  const suit = std({ color: liv.a, roughness: 0.85 }), trim = std({ color: liv.b, roughness: 0.85 }), dark = std({ color: 0x17181b, roughness: 0.7 }), shell = new THREE.MeshPhysicalMaterial({ color: liv.b, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 }), stripe = new THREE.MeshPhysicalMaterial({ color: liv.a, roughness: 0.25, clearcoat: 1 }), visor = std({ color: 0x07090c, roughness: 0.06, metalness: 0.6 });
  const cap = (r, l) => new THREE.CapsuleGeometry(r, l, 6, 16), g = new THREE.Group(), body = new THREE.Group(), add = (to, geo, m) => { const q = new THREE.Mesh(geo, m); q.castShadow = q.receiveShadow = true; to.add(q); return q; };
  for (const s of [-1, 1]) { add(g, cap(0.088, 0.62).translate(s * 0.115, 0.47, 0), suit); add(g, new THREE.BoxGeometry(0.03, 0.62, 0.05).translate(s * 0.202, 0.52, 0), trim); add(g, new THREE.SphereGeometry(0.1, 16, 12).scale(0.85, 0.62, 1.45).translate(s * 0.12, 0.062, 0.045), dark); }
  g.add(body); body.position.y = 0.88; add(body, cap(0.2, 0.3).scale(1.02, 1, 0.68).translate(0, 0.25, 0), suit); add(body, new THREE.CylinderGeometry(0.206, 0.206, 0.085, 28).scale(1.02, 1, 0.69).translate(0, 0.3, 0), trim); add(body, new THREE.CylinderGeometry(0.196, 0.196, 0.05, 28).scale(1.02, 1, 0.69).translate(0, 0.05, 0), dark); add(body, new THREE.CylinderGeometry(0.066, 0.08, 0.1, 16).translate(0, 0.52, 0), dark);
  const head = new THREE.Group(); head.position.y = 0.69; body.add(head); add(head, new THREE.SphereGeometry(0.155, 32, 24).scale(0.94, 1.04, 1.12), shell); add(head, new THREE.SphereGeometry(0.1575, 24, 20, Math.PI * 0.44, Math.PI * 0.12, 0, Math.PI * 0.42).scale(0.94, 1.04, 1.12), stripe);
  add(head, new THREE.SphereGeometry(0.159, 32, 12, Math.PI * 0.14, Math.PI * 0.72, Math.PI * 0.38, Math.PI * 0.2).scale(0.94, 1.04, 1.12), visor); add(head, new THREE.BoxGeometry(0.16, 0.055, 0.07).translate(0, -0.105, 0.12), shell);
  const arms = [-1, 1].map((s) => { const up = new THREE.Group(), low = new THREE.Group(); up.position.set(s * 0.225, 0.42, 0); low.position.y = -0.27; add(up, new THREE.SphereGeometry(0.082, 18, 14), suit); add(up, cap(0.062, 0.2).translate(0, -0.14, 0), suit); add(low, cap(0.052, 0.19).translate(0, -0.12, 0), trim); add(low, new THREE.SphereGeometry(0.06, 16, 12).scale(0.9, 1.15, 0.9).translate(0, -0.275, 0), dark); up.add(low); body.add(up); return { up, low, s }; });
  return { g, body, head, arms };
}

function trophy() {
  const gold = new THREE.MeshPhysicalMaterial({ color: 0xe0a91c, metalness: 1, roughness: 0.18, clearcoat: 0.6 }), wood = std({ color: 0x1d1512, roughness: 0.4 }), g = new THREE.Group();
  const cup = new THREE.LatheGeometry([[0, 0.1], [0.045, 0.11], [0.02, 0.15], [0.022, 0.2], [0.07, 0.24], [0.105, 0.31], [0.122, 0.4], [0.128, 0.45], [0.118, 0.45], [0.1, 0.36], [0.05, 0.27], [0, 0.255]].map(([x, y]) => new THREE.Vector2(x, y)), 40), ears = [-1, 1].map((s) => new THREE.TorusGeometry(0.062, 0.011, 10, 22, Math.PI * 1.15).rotateZ(s > 0 ? -Math.PI * 0.55 : Math.PI * 0.4).translate(s * 0.128, 0.355, 0));
  g.add(new THREE.Mesh(mergeGeometries([cup, ...ears]), gold), new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.075, 0.1, 28).translate(0, 0.05, 0), wood)); g.traverse((o) => { o.castShadow = true; }); return g;
}

export class Podium {
  /** `liveries` are the cars of the first three; there may be fewer. `sun` points to the sun: the drivers face it if they can. */
  constructor(scene, track, liveries, sun) {
    const T = track, way = T.worldAt(0, 0).yaw, back = sun.x * Math.sin(way) + sun.z * Math.cos(way) < 0; this.f = back ? -1 : 1; this.s = back ? AT : AT_BACK; // facing back down the straight, or along it
    const s = (this.s + T.L) % T.L, p = T.worldAt(s, 0), i = Math.floor(s / T.ds) % T.n, g = (this.group = new THREE.Group()); this.track = track; this.t = 0;
    g.position.set(p.x, T.visualHeight(i, 0, p.x, p.z), p.z); g.rotation.y = p.yaw + (back ? Math.PI : 0); scene.add(g);
    const base = std({ color: 0x1a1e23, roughness: 0.5 }), top = std({ color: 0x3a4149, roughness: 0.85 }), add = (geo, m) => { const q = new THREE.Mesh(geo, m); q.castShadow = q.receiveShadow = true; g.add(q); return q; }; this.own = [];
    PLACES.forEach((P, k) => {
      add(new THREE.BoxGeometry(STEP - 0.02, P.h, DEEP).translate(P.x, P.h / 2, 0), base); add(new THREE.BoxGeometry(STEP - 0.02, 0.05, DEEP + 0.06).translate(P.x, P.h + 0.025, 0), top); add(new THREE.BoxGeometry(STEP - 0.02, 0.06, 0.03).translate(P.x, P.h - 0.03, DEEP / 2 + 0.01), std({ color: P.col, metalness: 0.7, roughness: 0.3 }));
      const tex = canvas(128, 128, (c) => { c.fillStyle = `#${P.col.toString(16).padStart(6, '0')}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = 'italic 800 128px "Barlow Condensed", Arial'; c.fillText(String(k + 1), 60, 70); }); this.own.push(tex); const n = Math.min(0.62, P.h - 0.12);
      const q = new THREE.Mesh(new THREE.PlaneGeometry(n, n).translate(P.x, (P.h - 0.06) / 2, DEEP / 2 + 0.006), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.4 })); g.add(q);
    });
    add(new THREE.BoxGeometry(STEP * 3 + 2.4, 0.04, DEEP + 3.4).translate(0, 0.02, 0.9), std({ color: 0x6d0f14, roughness: 0.95 }));
    this.men = liveries.map((l, k) => { const m = driver(l); m.P = PLACES[k]; m.g.visible = false; g.add(m.g); return m; });
    if (this.men[0]) { this.cup = trophy(); this.men[0].arms[1].low.add(this.cup); this.cup.position.set(0, -0.3, 0); this.cup.rotation.x = Math.PI; this.cup.visible = false; }
    const N = 520, R = rng(9), cols = [0xe8b923, 0xf4f1e8, ...(track.fest ? [0xd3141b, 0xd3141b, 0xe8b923, 0xe8b923] : [0xff6a13]), ...liveries.flatMap((l) => [l.a, l.b])], c = new THREE.Color();
    this.paper = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.055, 0.1), new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.6 }), N); this.paper.frustumCulled = false; this.paper.visible = false;
    this.bits = Array.from({ length: N }, (_, k) => { this.paper.setColorAt(k, c.set(cols[k % cols.length])); return { x: (R() - 0.5) * 13, z: (R() - 0.5) * 9 + 1, y: R() * 8, v: 0.75 + R() * 0.7, a: R() * 6.28, w: 2 + R() * 5, d: R() * 6 }; }); g.add(this.paper); this.dummy = new THREE.Object3D(); this.update(0);
  }

  /** Where the car of number `k` stands: behind its driver, nose to the front. */
  parkCar(car, k) { const [far, d, yaw] = [[5.6, 0.2, 0], [2.6, 5.7, 0.42], [2.6, -5.7, -0.42]][k] ?? [12, 0, 0], { f } = this, L = this.track.L; car.place((this.s - f * far + L) % L, -f * d, (f < 0 ? Math.PI : 0) + yaw, 0); }
  /** Someone who opens the page after the ceremony sees everyone in place. */
  late() { if (this.t < 9) this.t = 9; this.done = true; }

  update(dt) {
    this.t += dt; const t = this.t;
    this.men.forEach((m, k) => {
      const { P } = m, q = clamp((t - P.at) / 0.75, 0, 1), on = t - P.at - 0.75, glad = smooth(0.1, 0.7, on); m.g.visible = t > P.at; if (!m.g.visible) return;
      const hop = glad * Math.max(0, Math.sin(t * (k ? 5.2 : 6.4) + k * 2)) * (k ? 0.07 : 0.13) * (0.5 + 0.5 * Math.sin(t * 0.9 + k * 1.7)); m.g.position.set(P.x, (P.h + 0.05) * q + 0.75 * 4 * q * (1 - q) + hop, -1.75 * (1 - q)); m.g.rotation.y = Math.sin(t * 0.7 + k * 2.1) * 0.16 * glad; // up from behind in one jump
      m.body.rotation.x = -0.06 * glad + 0.25 * Math.sin(q * Math.PI); m.body.rotation.z = Math.sin(t * 2.1 + k) * 0.05 * glad; m.head.rotation.set(-0.12 * glad, Math.sin(t * 0.8 + k * 3) * 0.35, 0);
      for (const a of m.arms) { // both arms up; the second and third also wave and clap
        const wave = Math.sin(t * (5 + k) + a.s), hold = k === 0 && a.s > 0 && t > P.at + 1.6; let up = k === 0 ? 2.75 + wave * 0.08 : a.s === (k === 1 ? 1 : -1) ? 2.5 + wave * 0.24 : 1.1 + 0.15 * wave, bend = k === 0 ? (hold ? 0.15 : 0.35 + wave * 0.12) : a.s === (k === 1 ? 1 : -1) ? 0.35 : 1.75;
        up = 0.18 + (up - 0.18) * glad + 0.6 * Math.sin(q * Math.PI); bend *= glad; a.up.rotation.set(k && a.s !== (k === 1 ? 1 : -1) ? -0.5 * glad : -0.12 * glad, 0, a.s * up); a.low.rotation.set(-0.15 * glad, 0, a.s * bend * (k && a.s !== (k === 1 ? 1 : -1) ? -0.8 : 0.5));
      }
    });
    if (this.cup) this.cup.visible = t > PLACES[0].at + 1.6;
    const fall = t - 4.7; this.paper.visible = fall > 0; if (fall <= 0) return; const D = this.dummy;
    this.bits.forEach((b, k) => { const y = (((b.y + 8.6 - (fall * b.v + 1.2)) % 8.6) + 8.6) % 8.6, first = 8.6 - fall * b.v * 1.2 < y ? 0 : 1; D.position.set(b.x + Math.sin(fall * 1.1 + b.d) * 0.4, y, b.z + Math.cos(fall * 0.9 + b.d) * 0.3); D.rotation.set(b.a + fall * b.w, b.d + fall * 1.3, fall * b.w * 0.4); D.scale.setScalar(first || fall > 7 ? 1 : 0); D.updateMatrix(); this.paper.setMatrixAt(k, D.matrix); }); this.paper.instanceMatrix.needsUpdate = true;
  }

  /** A slow move from the side towards the winner. */
  look(cam) {
    const t = this.t, k = smooth(0, 9, t), a = -0.5 + 0.62 * k + 0.06 * Math.sin(t * 0.3), tall = cam.aspect < 1, D = (tall ? 15.4 : 11.5) - (tall ? 2 : 3) * k, fov = tall ? 62 : 38, G = this.group, y = G.rotation.y + a, focus = new THREE.Vector3(0, 1.75, 0).add(G.position);
    cam.up.set(0, 1, 0); cam.position.set(G.position.x + Math.sin(y) * D, G.position.y + 1.5 + 0.55 * k, G.position.z + Math.cos(y) * D); cam.lookAt(focus); if (cam.fov !== fov || cam.near !== 0.12) { cam.fov = fov; cam.near = 0.12; cam.updateProjectionMatrix(); }
  }
  dispose() { this.group.removeFromParent(); this.group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); if (o.isInstancedMesh) o.dispose(); }); this.own.forEach((x) => x.dispose()); }
}
