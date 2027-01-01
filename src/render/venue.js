// The buildings of a circuit: grandstands full of people, the pit building, the tower, marshal posts, floodlights and trucks.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, clamp } from '../sim/math.js';
import * as TX from './textures.js';
import { weathered } from './surface.js';

const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.8, ...o });
export const shadowed = (m, c = true, r = true) => { m.castShadow = c; m.receiveShadow = r; return m; };

/** Shapes of many colors that become one mesh. */
/** Long parts get a joint every ten metres, so that they can follow the ground. */
const joints = (l) => (l > 30 ? Math.ceil(l / 10) : 1);

/** Lets a long building follow the ground below it: every part rises by `lift(z)`. */
export function follow(group, lift) {
  const m = new THREE.Matrix4();
  group.traverse((o) => {
    if (!o.isMesh) return;
    if (o.isInstancedMesh) { for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); m.elements[13] += lift(m.elements[14]); o.setMatrixAt(i, m); } o.instanceMatrix.needsUpdate = true; return; }
    const P = o.geometry.attributes.position; for (let i = 0; i < P.count; i++) P.setY(i, P.getY(i) + lift(P.getZ(i))); P.needsUpdate = true; o.geometry.computeBoundingSphere();
  });
}

export class Kit {
  constructor() { this.parts = []; }
  add(g, hex, k = 1) {
    const q = g.index ? g.toNonIndexed() : g, c = new THREE.Color(hex).multiplyScalar(k), n = q.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    q.setAttribute('color', new THREE.BufferAttribute(a, 3)); q.deleteAttribute('uv'); this.parts.push(q); return this;
  }
  box(w, h, d, x, y, z, hex, k = 1) { return this.add(new THREE.BoxGeometry(w, h, d, 1, 1, joints(d)).translate(x, y, z), hex, k); }
  /** A round or square bar from one point to another. */
  bar(a, b, r, hex, sides = 6) { const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), L = d.length(), g = new THREE.CylinderGeometry(r, r, L, sides, joints(L), true).translate(0, L / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(A.x, A.y, A.z); return this.add(g, hex); }
  /** A flat outline in x and y, `deep` metres thick along z. */
  slab(pts, deep, z, hex, k = 1) { const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))); return this.add(new THREE.ExtrudeGeometry(s, { depth: deep, steps: joints(deep), bevelEnabled: false, curveSegments: 4 }).translate(0, 0, z - deep / 2), hex, k); }
  geometry() { return mergeGeometries(this.parts); }
  mesh(o, age) { return shadowed(new THREE.Mesh(this.geometry(), weathered(std({ vertexColors: true, roughness: 0.7, ...o }), { amount: 0.75, bump: 0.45, streaks: 0.6, ...age }))); }
}

/** What the crowd reacts to: the clock and the four cars nearest to the camera (x, z and how much of a show they are). */
export const CROWD = { uT: { value: 0 }, uShow: { value: Array.from({ length: 4 }, () => new THREE.Vector3(1e6, 1e6, 0)) } };

let crowdMat = null;
/** The fans are pictures of 16 modelled people, sitting and cheering. They get up when a car comes past. */
function fans() {
  if (crowdMat) return crowdMat; const m = (crowdMat = std({ map: TX.fansTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 1 })); m.alphaToCoverage = true; m.userData.keep = true;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, CROWD);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aFan; varying vec3 vFan; uniform float uT; uniform vec3 uShow[4];')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vec3 fAt = (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xyz; float fNear = 0.; for (int i = 0; i < 4; i++) fNear = max(fNear, uShow[i].z * (1. - smoothstep(14., 75., distance(fAt.xz, uShow[i].xy))));
        float fUp = step(.93 - .86 * fNear, fract(aFan.y * 7.31 + floor(uT * .35 + aFan.y * 9.) * .618034)); vMapUv = vec2((aFan.x + mix(uv.x, 1. - uv.x, step(.5, fract(aFan.y * 31.7)))) / 16., (uv.y + fUp) * .5);`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFan = vec3(fract(aFan.y * 13.7), fract(aFan.y * 71.3), uv.y);\ntransformed.y += fUp * abs(sin(uT * 5.5 + aFan.y * 61.)) * (.03 + .11 * fNear); transformed.x += fUp * uv.y * .05 * sin(uT * 3.1 + aFan.y * 47.);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vFan;').replace('#include <map_fragment>', `#include <map_fragment>
      { float fl = dot(diffuseColor.rgb, vec3(.3, .59, .11)); diffuseColor.rgb = mix(vec3(fl), diffuseColor.rgb, .58 + .3 * vFan.y) * mix(vec3(.62, .64, .7), vec3(1.02, .98, .92), vFan.x) * mix(.3, 1., smoothstep(.02, .5, vFan.z)); }`);
  };
  m.customProgramCacheKey = () => 'fans-2'; return m;
}
/** People at the given places: [x, y, z, yaw]. */
export function crowd(list, R) {
  const g = new THREE.PlaneGeometry(0.6, 1.8).translate(0, 0.9, 0), N = g.attributes.normal, a = new Float32Array(list.length * 2), o = new THREE.Object3D(); for (let i = 0; i < 4; i++) N.setXYZ(i, 0, 0.55, 0.83);
  list.forEach((_, i) => { a[i * 2] = Math.floor(R() * 16); a[i * 2 + 1] = R(); }); g.setAttribute('aFan', new THREE.InstancedBufferAttribute(a, 2)); const m = new THREE.InstancedMesh(g, fans(), list.length);
  list.forEach(([x, y, z, yaw], i) => { const k = 0.93 + R() * 0.12; o.position.set(x, y, z); o.rotation.set(0, yaw + (R() - 0.5) * 0.3, 0); o.scale.set(k, k, k); o.updateMatrix(); m.setMatrixAt(i, o.matrix); }); m.computeBoundingSphere(); return shadowed(m, false);
}

/** Which seats are of the other color, so that they spell a word: one row of letters over the whole stand. */
function spell(text, cols, rows) {
  const c = document.createElement('canvas'); c.width = cols; c.height = rows; const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; const big = document.createElement('canvas'); big.width = cols * 8; big.height = rows * 8 * 0.56 / 1.08; const b = big.getContext('2d'); b.fillStyle = '#fff'; b.textAlign = 'center'; b.textBaseline = 'middle'; b.font = `800 ${big.height * 1.18}px "Barlow Condensed", "Arial Narrow", Arial`; const w = b.measureText(text).width; b.translate(big.width / 2, big.height * 0.55); b.scale((big.width * 0.86) / w, 1); b.fillText(text, 0, 0);
  g.drawImage(big, 0, 0, cols, rows); const d = g.getImageData(0, 0, cols, rows).data; return (col, row) => d[((rows - 1 - row) * cols + col) * 4 + 3] > 110;
}

const PITCH = 0.56, W = 0.95, H = 0.52; // metres from seat to seat, depth and height of a row
/**
 * One grandstand, `L` metres long. It faces +x... that is, the track is on the side of negative x. `seats` are two colors, `text` is spelled with seats,
 * `full` is the share of seats that are taken, `roof` is 'wing', 'none' or 'frame'.
 */
export function grandstand({ L, rows, seats = [0x2f5d8f, 0x3b6fa6], accent = 0xb3261e, roof = 'wing', full = 0.88, text = '', share = 1, seed = 1, night = false }) {
  const K = new Kit(), g = new THREE.Group(), R = rng(seed * 131 + 7), dep = rows * W, top = rows * H + 6.1, base = 1.6, steel = 0x8b9297, pale = 0xd9d8d2, people = [], blocks = Math.max(1, Math.round(L / 14)), bw = L / blocks, y = (r) => base + r * H + (0.35 + H) / 2;
  const S = [], C = [], U = [], ix = [], cols = Math.floor(L / PITCH), at = text ? spell(text, cols, rows) : null, c0 = new THREE.Color(seats[0]), c1 = new THREE.Color(seats[1]);
  const strip = (x0, y0, x1, y1, z0, z1, c, v0, v1) => { const o = S.length / 3; S.push(x0, y0, z0, x0, y0, z1, x1, y1, z1, x1, y1, z0); for (let k = 0; k < 4; k++) C.push(c.r, c.g, c.b); const a = z0 / PITCH, b = z1 / PITCH; U.push(a, v0, b, v0, b, v1, a, v1); ix.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  for (let r = 0; r < rows; r++) {
    K.box(W, 0.35 + H, L, r * W, base + r * H, 0, 0x9b9c98, 0.86 + 0.1 * (r % 2));
    for (let b = 0; b < blocks; b++) {
      const z0 = -L / 2 + b * bw + 0.62, z1 = z0 + bw - 1.24, n = Math.floor((z1 - z0) / PITCH), a = Math.round(z0 / PITCH) * PITCH, X = r * W + 0.12;
      const run = (p, q, c) => { strip(X - 0.2, y(r) + 0.42, X + 0.18, y(r) + 0.42, a + p * PITCH, a + q * PITCH, c, 0, 0.42); strip(X + 0.18, y(r) + 0.42, X + 0.26, y(r) + 0.86, a + p * PITCH, a + q * PITCH, c, 0.45, 1); };
      if (at) { for (let k = 0; k < n; k++) run(k, k + 1, at(clamp(Math.floor((a + k * PITCH + L / 2) / PITCH), 0, cols - 1), r) ? c1 : c0); } else run(0, n, (b + (r > rows * 0.55 ? 1 : 0)) % 2 ? c1 : c0);
      for (let k = 0; k < n; k++) if (R() < full * share * (0.86 + 0.14 * Math.sin(b * 2.1 + r))) people.push([X - 0.02, y(r), a + (k + 0.5) * PITCH, -Math.PI / 2]);
      if (b) { const z = -L / 2 + b * bw; K.box(0.45, 0.26, 1.1, r * W - 0.26, y(r) + 0.13, z, 0xbdbdb6).box(0.06, 0.05, 1.1, r * W - 0.49, y(r) + 0.25, z, 0xd8b23a); }
    }
  }
  // Front: a wall in the color of the stand, with a handrail. Sides: closed walls. Back: panels between ribs, with the windows of the hall.
  K.box(0.2, base + 1.15, L, -0.62, (base + 1.15) / 2, 0, 0xb9b8b1).box(0.05, 0.7, L, -0.74, base + 0.62, 0, accent); for (const u of [1.55, 1.85]) K.bar([-0.62, base + u - 0.2, -L / 2], [-0.62, base + u - 0.2, L / 2], 0.03, steel); for (let z = -L / 2; z <= L / 2 + 0.01; z += L / Math.round(L / 2.4)) K.bar([-0.62, base + 0.9, z], [-0.62, base + 1.68, z], 0.025, steel);
  const back = rows * H + 2.6; for (const e of [-1, 1]) { const p = [[-0.6, 0], [dep + 0.3, 0], [dep + 0.3, back], [dep - W, back]]; for (let r = rows - 1; r >= 0; r--) p.push([r * W - 0.5, y(r) + 1.05]); K.slab(p, 0.18, e * (L / 2 + 0.05), pale, 0.92); }
  K.box(0.3, back, L, dep + 0.3, back / 2, 0, pale, 0.95).box(0.1, 1.3, L - 2, dep + 0.47, back * 0.62, 0, 0x1b2730).box(0.12, 0.6, L, dep + 0.47, back - 0.5, 0, accent); for (let z = -L / 2 + 1; z < L / 2; z += 3) K.box(0.22, back, 0.16, dep + 0.52, back / 2, z, 0xc4c3bc);
  if (roof !== 'none') {
    const bays = Math.max(2, Math.round(L / 9)), nose = -3.4, deep = dep + 1.6 - nose, sky = (u) => top - 0.9 + 2.1 * Math.sin(u * 1.45), X = (u) => dep + 1.6 - u * deep;
    if (roof === 'wing') {
      const sheet = (o, hex, k) => { const q = new THREE.PlaneGeometry(1, L + 1.6, 12, 1).rotateX(-Math.PI / 2), p = q.attributes.position; for (let i = 0; i < p.count; i++) { const u = 0.5 - p.getX(i); p.setX(i, X(u)); p.setY(i, sky(u) + o); } if (o < 0) q.index.array.reverse(); q.computeVertexNormals(); K.add(q, hex, k); }; sheet(0.12, 0xeceae4, 1); sheet(-0.1, 0xe2e0da, 1.5); K.box(0.14, 0.62, L + 1.6, X(1) - 0.05, sky(1) + 0.02, 0, accent).box(0.1, 0.4, L + 1.6, X(0), sky(0), 0, pale);
      for (let k = 0; k < 6; k++) { const u = 0.1 + k * 0.165; K.box(0.12, 0.2, L + 1, X(u), sky(u) - 0.2, 0, 0x7f868a); }
      for (let k = 0; k <= bays; k++) { const z = -L / 2 + (k * L) / bays, p = []; for (let j = 0; j <= 8; j++) p.push([X(j / 8), sky(j / 8) - 0.22]); for (let j = 8; j >= 0; j--) p.push([X(j / 8), sky(j / 8) - 0.45 - 1.15 * Math.sin((1 - j / 8) * 1.5)]); K.slab(p, 0.16, z, 0xe6e5df, 0.95); K.bar([dep + 0.9, 0, z], [dep + 0.9, sky(0.05) - 0.5, z], 0.19, 0xdedcd5, 10); K.bar([dep + 2.6, 0.2, z], [X(0.05), sky(0.05) - 0.4, z], 0.07, steel); }
    } else { // tubes, as for a stand that is put up for one weekend
      for (let k = 0; k <= bays; k++) { const z = -L / 2 + (k * L) / bays; K.bar([dep + 0.6, 0, z], [dep + 0.6, back + 0.6, z], 0.06, steel); K.bar([dep + 1.9, 0, z], [dep + 1.9, back - 0.6, z], 0.06, steel); for (let q = 0; q < back - 1.5; q += 2) { K.bar([dep + 0.6, q, z], [dep + 1.9, q + 2, z], 0.035, steel, 4); K.bar([dep + 0.6, q + 2, z], [dep + 1.9, q + 2, z], 0.035, steel, 4); } if (k < bays) K.bar([dep + 1.9, 0.4, z], [dep + 1.9, back - 1, z + L / bays], 0.035, steel, 4); }
    }
  }
  g.add(K.mesh()); const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(S, 3)); q.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); q.setIndex(ix); q.computeVertexNormals();
  g.add(shadowed(new THREE.Mesh(q, std({ map: TX.seatTexture(), vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.45 })), false)); if (people.length) g.add(crowd(people, R));
  if (roof === 'wing' && night) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, L), std({ color: 0, emissive: 0xfff1d8, emissiveIntensity: 3 })); l.position.set(1.2, top + 0.55, 0); g.add(l); }
  g.userData = { dep, top }; return g;
}

/** The pit building: open garages, one or two decks of glass with balconies full of guests, and a roof like a wing. The track is towards +x. */
export function pitBuilding({ len, decks = 1, accent = 0xb3261e, night = false, seed = 3 }) {
  const n = Math.max(6, Math.round(len / 6.6)), bay = len / n, walls = [], K = new Kit(), G = new Kit(), Lt = new Kit(), g = new THREE.Group(), R = rng(seed), white = 0xe6e5df, grey = 0x8f959a, dark = 0x1e2226, people = [], floor = 4.6, up = 3.9, top = floor + decks * up;
  K.box(14.1, 1.3, len, -7, -0.53, 0, 0x8f9295).box(0.3, floor, len, -13.9, floor / 2, 0, white).box(0.2, 3.6, len, -7.4, 1.8, 0, 0xd8d8d2);
  const tools = [0xb3261e, 0x23527c, 0xd59b2d, 0x2f6b4f, 0x3a3f45, 0xd9772b];
  for (let k = 0; k <= n; k++) { const z = -len / 2 + k * bay; K.box(7.4, 3.6, 0.16, -3.7, 1.8, z, 0xcfcfc9).box(0.5, floor, 0.5, 0.05, floor / 2, z, white); if (k === n) break; const c = tools[(k * 5 + 1) % 6], m = z + bay / 2; { const q = new THREE.PlaneGeometry(bay - 0.16, 3.6).rotateY(Math.PI / 2).translate(-7.24, 1.8, m), uv = q.attributes.uv, t = (k * 5 + 1) % 6; for (let i = 0; i < 4; i++) uv.setXY(i, ((t % 3) + uv.getX(i)) / 3, (1 - (t / 3 | 0) + uv.getY(i)) / 2); walls.push(q); } K.box(0.62, 0.95, 1.1, -5.2 + (k % 3) * 0.9, 0.5, m - 2.55, c).box(0.64, 0.05, 1.16, -5.2 + (k % 3) * 0.9, 1.0, m - 2.55, 0x2a2d31);
    for (let q = 0; q < 2; q++) for (let j = 0; j < 4; j++) K.add(new THREE.CylinderGeometry(0.33, 0.33, 0.27, 14).translate(-1.6 - q * 0.75, 0.14 + j * 0.28, m + 2.55), 0x17181a, 0.8 + 0.4 * (j % 2)); Lt.box(4.5, 0.05, 0.22, -3.8, 3.5, m - 1.2, 0xffffff).box(4.5, 0.05, 0.22, -3.8, 3.5, m + 1.2, 0xffffff); }
  K.box(7.6, 0.2, len, -3.6, 3.68, 0, 0xb9bab6).box(0.3, 0.95, len + 0.4, 0.2, 4.1, 0, 0x24292e);
  for (let d = 0; d < decks; d++) {
    const y = floor + d * up, back = 1.9 + d * 0.9; K.box(16.4 - d * 0.9, 0.3, len + 2, -6 - d * 0.45, y + 0.05, 0, white).box(0.3, up, len, -13.8, y + up / 2, 0, white); G.box(0.12, up - 0.75, len - 0.6, -back, y + up / 2 - 0.02, 0, 0xffffff).box(11.6 - d, up - 0.75, 0.12, -back - 5.8 + d / 2, y + up / 2, len / 2 - 0.4, 0xffffff).box(11.6 - d, up - 0.75, 0.12, -back - 5.8 + d / 2, y + up / 2, -len / 2 + 0.4, 0xffffff);
    for (let z = -len / 2; z <= len / 2 + 0.01; z += bay / 3) K.box(0.16, up - 0.3, 0.07, -back + 0.06, y + up / 2, z, 0xb8bcbf); K.box(0.14, 0.42, len, -back + 0.05, y + up - 0.24, 0, 0xc9cac6);
    const edge = 1.95 - d * 0.9; K.bar([edge, y + 1.25, -len / 2 - 0.8], [edge, y + 1.25, len / 2 + 0.8], 0.035, 0xc5c9cc); for (let z = -len / 2 - 0.8; z <= len / 2 + 0.9; z += 1.65) K.bar([edge, y + 0.2, z], [edge, y + 1.25, z], 0.022, 0xaab0b4, 4); G.box(0.04, 0.85, len + 1.4, edge, y + 0.68, 0, 0x9ab0ba);
    for (let z = -len / 2 + 1; z < len / 2 - 1; z += 0.62) if (R() < 0.42) people.push([edge - 0.4 - R() * 0.9, y + 0.2 - 0.02, z, Math.PI / 2]); if (night || d === 0) for (let z = -len / 2 + bay / 2; z < len / 2; z += bay) Lt.box(0.5, 0.05, 2.2, -0.4, y + up - 0.32, z, 0xffffff);
  }
  // Roof: a thin wing on slanted posts, with the machines of the building on top.
  K.slab([[-14.6, top + 0.1], [3.4, top + 0.62], [3.5, top + 0.78], [-14.6, top + 0.72]], len + 4, 0, white); K.box(0.08, 0.2, len + 4, 3.5, top + 0.7, 0, accent); for (let k = 0; k <= n; k += 2) { const z = -len / 2 + k * bay; K.bar([1.6 - (decks - 1) * 0.9, top - up + 0.2, z], [2.8, top + 0.55, z], 0.09, 0xd9dadb, 8); }
  for (let k = 0; k < len / 16; k++) { const z = -len / 2 + 8 + k * 16 + R() * 5; K.box(2.4, 1.1, 3.2, -10 + R() * 2, top + 1.2, z, grey).add(new THREE.CylinderGeometry(0.45, 0.45, 0.3, 12).translate(-10 + R(), top + 1.85, z), dark); }
  for (let z = -len / 2 + 3; z < len / 2; z += 4.4) K.box(0.1, 1.4, 2.6, -14.0, 2.4, z, 0x1b2730); g.add(K.mesh());
  g.add(shadowed(new THREE.Mesh(G.geometry(), std({ vertexColors: true, color: night ? 0x3a3428 : 0x1a2830, roughness: 0.06, metalness: 0.75, envMapIntensity: 1.5, transparent: true, opacity: 0.88, ...(night && { emissive: 0xffd9a0, emissiveIntensity: 0.16 }) })), false));
  g.add(new THREE.Mesh(Lt.geometry(), std({ color: 0x111111, emissive: 0xfff4e0, emissiveIntensity: night ? 2.4 : 1.6 }))); g.add(crowd(people, R));
  const room = TX.garageWalls(), inside = new THREE.Mesh(mergeGeometries(walls), std({ map: room, roughness: 0.6, emissive: 0xffffff, emissiveMap: room, emissiveIntensity: night ? 0.75 : 0.3 })); inside.receiveShadow = true; g.add(inside);
  const paint = new THREE.Mesh(new THREE.PlaneGeometry(7.3, len, 1, joints(len)).rotateX(-Math.PI / 2).translate(-3.65, 0.135, 0), std({ color: 0x6c7276, roughness: 0.24, envMapIntensity: 0.3 })); paint.receiveShadow = true; g.add(paint);
  const sign = TX.garageSigns(), strip = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.72, joints(len)).rotateY(Math.PI / 2).translate(0.37, 4.1, 0), std({ map: sign, roughness: 0.5, ...(night && { emissive: 0xffffff, emissiveMap: sign, emissiveIntensity: 0.35 }) })), uv = strip.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) * n) / 24); g.add(strip);
  g.userData = { top: top + 0.8, n, bay }; return g;
}

/** Race control: a slim tower with a glass room that looks out over the track (+x). */
export function tower({ night = false, accent = 0xb3261e } = {}) {
  const K = new Kit(), g = new THREE.Group(), white = 0xe3e2dc; K.box(8.6, 17.6, 9, 0, 8.8, 0, 0xc9c8c1); for (let z = -4; z <= 4; z += 1.6) K.box(0.3, 17.6, 0.35, 4.4, 8.8, z, white); for (let y = 3; y < 17; y += 3.4) K.box(0.12, 1.5, 7.8, 4.33, y, 0, 0x1b2730).box(7.4, 1.5, 0.12, 0, y, 4.53, 0x1b2730).box(7.4, 1.5, 0.12, 0, y, -4.53, 0x1b2730);
  K.box(13, 0.4, 14, 0.4, 17.8, 0, white).box(13.6, 0.5, 14.6, 0.4, 21.7, 0, white).box(13.7, 0.16, 14.7, 0.4, 21.55, 0, accent).box(7, 1.6, 7, -0.6, 22.7, 0, 0xb9b9b3); for (const [x, z] of [[6.6, 6.7], [6.6, -6.7], [-5.8, 6.7], [-5.8, -6.7], [6.6, 2.2], [6.6, -2.2]]) K.bar([x, 18, z], [x, 21.5, z], 0.1, 0xb8bcbf, 8);
  K.bar([-1.6, 23.4, 2], [-1.6, 31, 2], 0.09, 0xb8bcbf).bar([0.4, 23.4, -2], [0.4, 28, -2], 0.06, 0xb8bcbf).add(new THREE.SphereGeometry(0.9, 18, 10, 0, 6.3, 0, 1.3).rotateX(-0.9).translate(1.8, 24, 1.8), 0xdedfe0); for (const e of [-6.9, 6.9]) K.bar([-5.8, 18.95, e], [6.8, 18.95, e], 0.035, 0xb8bcbf); K.bar([6.85, 18.95, -6.9], [6.85, 18.95, 6.9], 0.035, 0xb8bcbf); g.add(K.mesh());
  const s = new THREE.CylinderGeometry(8.35, 7.6, 3.4, 4, 1, true).rotateY(Math.PI / 4).scale(1, 1, 1.08).translate(0.2, 19.75, 0); g.add(shadowed(new THREE.Mesh(s, std({ color: night ? 0x3f3a2c : 0x16242c, roughness: 0.06, metalness: 0.7, side: THREE.DoubleSide, envMapIntensity: 1.5, ...(night && { emissive: 0xffd9a0, emissiveIntensity: 0.3 }) })))); const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), std({ color: 0x300000, emissive: 0xff1a10, emissiveIntensity: 5 })); lamp.position.set(-1.6, 31.1, 2); g.add(lamp); return g;
}

/** Shapes that stand in many places. */
export function marshalPost() {
  const K = new Kit(), o = 0xe07a24; K.box(2.6, 0.14, 2.6, 0, 1.5, 0, 0x7c8286).box(3.1, 0.1, 3.1, 0, 4.15, 0, o).box(2.7, 0.18, 2.7, 0, 4.0, 0, 0xe9e7df); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) K.bar([a * 1.2, 0, b * 1.2], [a * 1.2, 4, b * 1.2], 0.06, 0x6d7174, 8);
  for (const e of [-1, 1]) { K.bar([-1.2, 2.55, e * 1.25], [1.2, 2.55, e * 1.25], 0.03, 0xc5c9cc); K.box(2.4, 0.85, 0.05, 0, 2.05, e * 1.27, o); K.bar([-1.2, 0, e * 1.2], [1.2, 1.45, e * 1.2], 0.03, 0x6d7174, 4); } K.box(0.05, 0.85, 2.4, -1.27, 2.05, 0, o); for (let k = 0; k < 5; k++) K.box(0.3, 0.06, 0.8, 1.5 + k * 0.22, 1.35 - k * 0.3, 0, 0x7c8286);
  K.add(new THREE.CylinderGeometry(0.1, 0.1, 0.55, 10).translate(0.8, 1.86, 0.9), 0xc01818).box(0.12, 0.75, 1.05, -1.36, 3.35, 0, 0x101214); K.add(new THREE.CapsuleGeometry(0.17, 0.62, 4, 10).translate(-0.5, 2.5, -0.35), 0xf07a1c).add(new THREE.CapsuleGeometry(0.15, 0.55, 4, 10).translate(-0.5, 1.9, -0.35), 0x23262b).add(new THREE.SphereGeometry(0.13, 12, 10).translate(-0.5, 3.12, -0.35), 0x9c6a4c).add(new THREE.SphereGeometry(0.145, 12, 8, 0, 6.3, 0, 1.6).translate(-0.5, 3.15, -0.35), 0xf2f0e8); return K.geometry();
}
/** A floodlight mast of `h` metres: [the steel, the lamps]. The lamps look towards -x. */
export function mast(h = 24) {
  const K = new Kit(), l = new Kit(), s = 0x8b9196; K.add(new THREE.CylinderGeometry(0.16, 0.36, h, 10).translate(0, h / 2, 0), s).box(0.9, 0.5, 0.9, 0, 0.25, 0, 0xa9a9a3); for (const y of [h - 2.4, h - 1.2, h]) K.bar([-0.15, y, -2.6], [-0.15, y, 2.6], 0.07, s); for (const z of [-2.6, 2.6]) K.bar([-0.15, h - 2.4, z], [-0.15, h, z], 0.05, s); for (let r = 0; r < 3; r++) for (let k = 0; k < 6; k++) { const z = -2.25 + k * 0.9, y = h - 2.4 + r * 1.2; K.add(new THREE.CylinderGeometry(0.36, 0.22, 0.32, 14).rotateZ(Math.PI / 2 + 0.5).translate(-0.4, y, z), 0x33383c); l.add(new THREE.CircleGeometry(0.32, 14).rotateY(-Math.PI / 2).rotateZ(0.5).translate(-0.56, y - 0.09, z), 0xffffff); } return [K.geometry(), l.geometry()];
}
/** A truck that brought a team here. It is parked along z. */
export function truck(hex) {
  const K = new Kit(); K.box(2.55, 2.75, 12.2, 0, 2.6, -1.2, hex).box(2.57, 0.55, 12.22, 0, 2.2, -1.2, 0xe9e8e3).box(2.4, 0.3, 11.8, 0, 1.1, -1.2, 0x24272b).box(2.45, 1.5, 2.3, 0, 1.55, 6.6, 0xe9e8e3).box(2.4, 1.25, 1.9, 0, 2.75, 6.4, 0xe9e8e3).box(2.3, 0.85, 0.1, 0, 2.8, 7.38, 0x11181d).box(2.46, 0.7, 0.9, 0, 2.8, 6.7, 0x11181d).box(2.47, 0.5, 0.2, 0, 0.95, 7.75, 0x2a2d31).box(1.7, 0.35, 0.08, 0, 1.5, 7.78, 0x2a2d31);
  for (const z of [6.7, 3.9, -4.2, -5.4, -6.6]) for (const e of [-1, 1]) K.add(new THREE.CylinderGeometry(0.5, 0.5, 0.36, 16).rotateZ(Math.PI / 2).translate(e * 1.08, 0.5, z), 0x141517).add(new THREE.CylinderGeometry(0.24, 0.24, 0.38, 10).rotateZ(Math.PI / 2).translate(e * 1.08, 0.5, z), 0xb9bcbf); return K.geometry();
}
