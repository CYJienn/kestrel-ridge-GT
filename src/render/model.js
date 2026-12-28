import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GT_SPEC as S } from '../sim/vehicle.js';

// Turns the "Car Concept" model (CC BY 4.0, see README) into a GT race car: scaled to the physics,
// fitted with a race kit, and merged so that each car costs two draw calls.
export const TAG = { fixed: 0, paint: 1, trim: 2, head: 3, brake: 4, signal: 5, accent: 6, carbon: 8, plate: 9, driver: 10, glass: 11 };
const SC = new THREE.Vector3(0.9, 0.94, 0.964), DROP = -0.022, TAIL = -1.5;
const SKIP = /License|InteriorPedal|HandleL|HandleR|Axles|Engine$/, SEATS = /InteriorSeats/, STEER = /InteriorSteeringWheel|InteriorSteeringEmblem/;
const BY_NAME = [[/^Paint 1/, TAG.paint], [/^Paint 2/, TAG.trim], [/^Headlight/, TAG.head], [/^Brakelight/, TAG.brake], [/^Signallight/, TAG.signal], [/^Interior 3/, TAG.accent]];

/** Growing vertex and index lists for one merged mesh. Colour is linear; `a` is ambient occlusion. */
class Soup {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.par = []; this.idx = []; this.lvl = []; }
  get n() { return this.pos.length / 3; }
  add(geo, tag, { color = 0x0b0c0d, rough = 0.5, metal = 0, coat = 0, ao = null, keep = null, lvl = 2 } = {}) {
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const p = geo.attributes.position, q = geo.attributes.normal, o = this.n, c = color.isColor ? color : new THREE.Color(color), ix = geo.index?.array ?? null, m = ix ? ix.length : p.count;
    for (let i = 0; i < p.count; i++) { this.pos.push(p.getX(i), p.getY(i), p.getZ(i)); this.nor.push(q.getX(i), q.getY(i), q.getZ(i)); this.col.push(c.r, c.g, c.b, ao ? ao(i) : 1); this.par.push(tag, rough, metal, coat); }
    for (let i = 0; i < m; i += 3) { const a = ix ? ix[i] : i, b = ix ? ix[i + 1] : i + 1, d = ix ? ix[i + 2] : i + 2; if (keep && !keep((p.getX(a) + p.getX(b) + p.getX(d)) / 3, (p.getY(a) + p.getY(b) + p.getY(d)) / 3, (p.getZ(a) + p.getZ(b) + p.getZ(d)) / 3)) continue; this.idx.push(o + a, o + b, o + d); this.lvl.push(lvl); }
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry(), f = (n, a, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
    f('position', this.pos, 3); f('normal', this.nor, 3); f('aC', this.col, 4); f('aP', this.par, 4); g.setIndex(this.idx); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  }
}

/** Fewer triangles for cars further away: vertices that share a small cell, facing and material become one. */
export function simplify(geo, cell, lvl = null, min = 0) {
  const P = geo.attributes.position, N = geo.attributes.normal, C = geo.attributes.aC, A = geo.attributes.aP, map = new Map(), to = new Uint32Array(P.count), out = new Soup(), sum = [];
  for (let i = 0; i < P.count; i++) {
    const nx = N.getX(i), ny = N.getY(i), nz = N.getZ(i), ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz), face = ax > ay && ax > az ? (nx > 0 ? 0 : 1) : ay > az ? (ny > 0 ? 2 : 3) : nz > 0 ? 4 : 5;
    const key = ((Math.round(P.getX(i) / cell) + 2048) * 4096 + Math.round(P.getY(i) / cell) + 2048) * 4096 * 128 + (Math.round(P.getZ(i) / cell) + 2048) * 128 + (A ? A.getX(i) : 0) * 6 + face;
    let k = map.get(key);
    if (k === undefined) { k = sum.length; map.set(key, k); sum.push([0, 0, 0, 0, 0, 0, 0, i]); }
    const s = sum[k]; s[0] += P.getX(i); s[1] += P.getY(i); s[2] += P.getZ(i); s[3] += nx; s[4] += ny; s[5] += nz; s[6]++; to[i] = k;
  }
  for (const s of sum) { const l = Math.hypot(s[3], s[4], s[5]) || 1, i = s[7]; out.pos.push(s[0] / s[6], s[1] / s[6], s[2] / s[6]); out.nor.push(s[3] / l, s[4] / l, s[5] / l); out.col.push(C.getX(i), C.getY(i), C.getZ(i), C.getW(i)); out.par.push(A.getX(i), A.getY(i), A.getZ(i), A.getW(i)); }
  const ix = geo.index.array; for (let i = 0; i < ix.length; i += 3) { if (lvl && lvl[i / 3] < min) continue; const a = to[ix[i]], b = to[ix[i + 1]], c = to[ix[i + 2]]; if (a !== b && b !== c && a !== c) out.idx.push(a, b, c); }
  return out.build();
}

/**
 * The sharp edges of a mesh, each with the facing of the two surfaces that meet there. Real edges are slightly
 * rounded and always catch some light; `car.js` draws that as a thin line.
 */
export function sharpEdges(geo, tags, limit = 0.8) {
  const P = geo.attributes.position, A = geo.attributes.aP, ix = geo.index.array, id = new Map(), at = new Uint32Array(P.count), map = new Map();
  for (let i = 0; i < P.count; i++) { const k = `${Math.round(P.getX(i) * 2500)},${Math.round(P.getY(i) * 2500)},${Math.round(P.getZ(i) * 2500)}`; let q = id.get(k); if (q === undefined) id.set(k, (q = i)); at[i] = q; }
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), pos = [], n1 = [], n2 = [], side = [], idx = [];
  for (let i = 0; i < ix.length; i += 3) {
    if (!tags.has(A.getX(ix[i]))) continue; a.fromBufferAttribute(P, ix[i]); b.fromBufferAttribute(P, ix[i + 1]).sub(a); c.fromBufferAttribute(P, ix[i + 2]).sub(a); const n = b.clone().cross(c); if (n.lengthSq() < 1e-14) continue; n.normalize();
    for (let e = 0; e < 3; e++) { const u = at[ix[i + e]], v = at[ix[i + ((e + 1) % 3)]]; if (u === v) continue; const k = u < v ? u * 4194304 + v : v * 4194304 + u, o = map.get(k); if (!o) map.set(k, [n, null, 1]); else { if (o[2]++ === 1) o[1] = n; } }
  }
  for (const [k, [p, q, m]] of map) {
    if (m !== 2 || p.dot(q) > limit || p.dot(q) < -0.98) continue; const u = Math.floor(k / 4194304), v = k % 4194304; a.fromBufferAttribute(P, u); b.fromBufferAttribute(P, v); if (a.distanceToSquared(b) < 9e-6) continue;
    const o = pos.length / 3; for (const [x, y, s, d] of [[a, b, 1, 1], [a, b, -1, 1], [b, a, 1, -1], [b, a, -1, -1]]) { pos.push(x.x, x.y, x.z); side.push((y.x - x.x) * d, (y.y - x.y) * d, (y.z - x.z) * d, s); n1.push(p.x, p.y, p.z); n2.push(q.x, q.y, q.z); } idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
  }
  const g = new THREE.BufferGeometry(), f = (n, v, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(v, s)); f('position', pos, 3); f('aDir', side, 4); f('aN1', n1, 3); f('aN2', n2, 3); g.setIndex(idx); g.computeBoundingSphere(); return g;
}

const box = (w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.BoxGeometry(w, h, d).rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
const tube = (pts, r, n = 20) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), n, r, 8);
const plate = (pts, t) => { const s = new THREE.Shape(); pts.forEach(([a, b], i) => (i ? s.lineTo(a, b) : s.moveTo(a, b))); s.closePath(); return new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false }); };

function occlusion(tex) {
  if (!tex?.image) return () => 1;
  const w = 1024, h = Math.round((1024 * tex.image.height) / tex.image.width), cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(tex.image, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, m = (v) => v - Math.floor(v);
  return (u, v) => { const x = Math.min(w - 1, (m(u) * w) | 0), y = Math.min(h - 1, (m(v) * h) | 0); return 1 - 0.85 * (1 - d[(y * w + x) * 4] / 255); };
}

/** Wing, splitter, diffuser, skirts, dive planes, tow hooks and driver. Metres, with the ground at y = 0. */
function raceKit(soup, body) {
  const P = body.pos, carbon = { rough: 0.32, metal: 0.1, coat: 0.6, color: 0x0d0e10 };
  const nose = (x) => { let z = 1.9; for (let i = 0; i < P.length; i += 3) if (P[i + 1] < 0.4 && Math.abs(P[i] - x) < 0.05 && P[i + 2] > z) z = P[i + 2]; return z; };
  const lip = (x) => { let z = 1.6; for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i + 1] - 0.29) < 0.035 && Math.abs(P[i] - x) < 0.05 && P[i + 2] > z) z = P[i + 2]; return z; };
  const tail = (x) => { let z = -1.8; for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i + 1] - 0.3) < 0.04 && Math.abs(P[i] - x) < 0.05 && P[i + 2] < z) z = P[i + 2]; return z; };
  const flank = (y, z) => { let x = 0.8; for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i + 1] - y) < 0.05 && Math.abs(P[i + 2] - z) < 0.06 && P[i] > x) x = P[i]; return x; };
  // Splitter follows the nose
  const edge = []; for (let i = 0; i <= 28; i++) { const x = -0.96 + (1.92 * i) / 28; edge.push([x, nose(x) + 0.085 - 0.05 * Math.abs(x) ** 6]); }
  soup.add(plate([[0.985, 1.7], ...edge.slice().reverse(), [-0.985, 1.7]], 0.014).rotateX(Math.PI / 2).translate(0, 0.082, 0), TAG.carbon, carbon);
  for (const s of [1, -1]) {
    soup.add(plate([[1.98, 0.07], [2.24, 0.07], [2.2, 0.15], [2.0, 0.21]], 0.008).rotateY(-Math.PI / 2).translate(s * 0.985 + 0.004, 0, 0), TAG.carbon, carbon);
    soup.add(box(0.12, 0.012, 1.86, s * 0.985, 0.078, 0.08), TAG.carbon, carbon).add(box(0.01, 0.05, 1.7, s * 1.042, 0.1, 0.06), TAG.carbon, carbon);
    for (const [y, z] of [[0.36, 1.98], [0.47, 1.94]]) { const x = flank(y, z), g = plate([[0, -0.13], [0.075, -0.13], [0.06, 0.02], [0, 0.13]], 0.007).rotateX(Math.PI / 2 - 0.3); g.scale(s, 1, 1); if (s < 0) g.index ? g.index.array.reverse() : g.attributes.position.array; soup.add(g.translate(s * (x - 0.02), y, z), TAG.carbon, carbon); }
    // Inner arch walls, so the cabin does not open straight onto the wheels
    for (const [x, z] of [[0.575, S.a], [0.62, -S.b]]) soup.add(new THREE.CircleGeometry(0.37, 24, 0, Math.PI).rotateY(Math.PI / 2).translate(s * x, 0.35, z), TAG.fixed, { color: 0x050505, rough: 1 });
    // Swan-neck wing mounts and end plates
    const neck = plate([[-1.42, 0.86], [-1.6, 0.86], [-1.72, 1.1], [-1.9, 1.235], [-2.03, 1.225], [-2.03, 1.19], [-1.93, 1.185], [-1.8, 1.07], [-1.62, 0.96]], 0.012); soup.add(neck.rotateY(-Math.PI / 2).translate(s * 0.36 + 0.006, 0, 0), TAG.carbon, carbon);
    soup.add(plate([[-1.8, 1.235], [-2.22, 1.27], [-2.24, 1.2], [-2.19, 1.03], [-2.0, 0.99], [-1.82, 1.06]], 0.012).rotateY(-Math.PI / 2).translate(s * 0.925 + 0.006, 0, 0), TAG.plate, { rough: 0.3, coat: 1 });
    soup.add(new THREE.TorusGeometry(0.03, 0.007, 8, 20).rotateY(Math.PI / 2).translate(0.6, 0.285, s > 0 ? lip(0.6) + 0.004 : tail(0.6) - 0.004), TAG.fixed, { color: 0xc2150c, rough: 0.4 });
    soup.add(new THREE.CylinderGeometry(0.042, 0.042, 0.16, 24, 1, true).rotateX(Math.PI / 2).translate(s * 0.13, 0.33, -2.1), TAG.fixed, { color: 0x5b5650, rough: 0.28, metal: 1 }).add(new THREE.CylinderGeometry(0.036, 0.036, 0.15, 24, 1, true).scale(-1, 1, 1).rotateX(Math.PI / 2).translate(s * 0.13, 0.33, -2.1), TAG.fixed, { color: 0x0a0909, rough: 0.9 }).add(new THREE.CircleGeometry(0.037, 20).rotateY(Math.PI).translate(s * 0.13, 0.33, -2.08), TAG.fixed, { color: 0x030303, rough: 1 });
  }
  const foil = (chord, th, camber) => { const up = [], dn = []; for (let i = 0; i <= 20; i++) { const u = (i / 20) ** 1.4, t = th * (1.48 * Math.sqrt(u) - 0.63 * u - 1.76 * u * u + 1.42 * u ** 3 - 0.51 * u ** 4), c = -camber * 4 * u * (1 - u); up.push([-u * chord, c + t]); dn.unshift([-u * chord, c - t]); } return [...up, ...dn]; };
  const wing = (chord, th, cam, y, z, pitch) => plate(foil(chord, th, cam), 1.84).translate(0, 0, -0.92).rotateY(-Math.PI / 2).rotateX(pitch).translate(0, y, z);
  soup.add(wing(0.31, 0.024, 0.028, 1.17, -1.84, 0.12), TAG.carbon, carbon).add(wing(0.1, 0.01, 0.01, 1.222, -2.12, 0.5), TAG.carbon, carbon);
  // Diffuser
  soup.add(box(1.5, 0.012, 0.62, 0, 0.2, -1.92, 0.36), TAG.carbon, carbon); for (let i = -4; i <= 4; i++) soup.add(plate([[-1.66, 0.085], [-2.2, 0.13], [-2.22, 0.3], [-1.66, 0.11]], 0.008).rotateY(-Math.PI / 2).translate(i * 0.17 + 0.004, 0, 0), TAG.carbon, carbon);
  soup.add(box(0.13, 0.05, 0.03, 0, 0.235, -2.17), TAG.brake, { color: 0x140202, rough: 0.3 });
  soup.add(tube([[0.28, 1.06, -0.2], [0.285, 1.14, -0.26], [0.29, 1.27, -0.33]], 0.0035, 8), TAG.fixed, { color: 0x060606 });
  // Driver
  const D = TAG.driver, suit = { color: 0x5d0b10, rough: 0.92, lvl: 1 }, H = [0, 0.822, 0.45];
  soup.add(new THREE.SphereGeometry(0.124, 40, 28).scale(0.95, 1.06, 1.12).translate(...H), D, { lvl: 1, color: 0xd8d4c8, rough: 0.18, coat: 1 });
  soup.add(new THREE.SphereGeometry(0.1262, 36, 12, Math.PI * 0.12, Math.PI * 0.76, 1.12, 0.62).scale(0.95, 1.06, 1.12).translate(...H), D, { lvl: 1, color: 0x05070a, rough: 0.04, coat: 1 });
  soup.add(new THREE.TorusGeometry(0.1245, 0.01, 8, 40).rotateY(Math.PI / 2).scale(1, 1.06, 1.12).translate(...H), D, { lvl: 1, color: 0xb5121b, rough: 0.3, coat: 1 });
  soup.add(new THREE.CapsuleGeometry(0.155, 0.3, 8, 20).scale(1.15, 1, 0.8).rotateX(-0.3).translate(0, 0.46, 0.46), D, suit);
  for (const s of [1, -1]) soup.add(tube([[s * 0.19, 0.64, 0.42], [s * 0.27, 0.5, 0.55], [s * 0.21, 0.56, 0.76], [s * 0.15, 0.62, 0.9]], 0.043, 16), D, suit).add(new THREE.SphereGeometry(0.047, 14, 10).translate(s * 0.15, 0.62, 0.92), D, { lvl: 1, color: 0x18191b, rough: 0.9 }).add(box(0.05, 0.26, 0.012, s * 0.085, 0.57, 0.6, -0.3), D, { lvl: 1, color: 0x101214, rough: 0.8 });
}

export async function loadCarModel(quality = 'high', url = `${import.meta.env.BASE_URL}car/CarConcept.glb`) {
  const { scene } = await new GLTFLoader().loadAsync(url); scene.updateMatrixWorld(true);
  const G = S.cgH, body = new Soup(), glass = new Soup(), rim = new Soup(), disc = new Soup(), cal = new Soup(), fit = new THREE.Matrix4().makeScale(SC.x, SC.y, SC.z).setPosition(0, DROP, 0);
  const wheel = scene.getObjectByName('WheelRearL'), hub = wheel.getWorldPosition(new THREE.Vector3()), k = S.radius / 0.384, wm = new THREE.Matrix4().makeScale(k * 1.16, k, k).multiply(new THREE.Matrix4().makeTranslation(-hub.x, -hub.y, -hub.z));
  const occ = new Map(), up = (o, re) => { for (let q = o; q; q = q.parent) if (re.test(q.name)) return true; return false; };
  // The tail is drawn out behind the wheels to match the length of a GT car.
  const stretch = (g) => { const p = g.attributes.position, n = g.attributes.normal; for (let i = 0; i < p.count; i++) { const t = TAIL - p.getZ(i); if (t <= 0) continue; p.setZ(i, p.getZ(i) - 2.0 * t * t); const z = n.getZ(i) / (1 + 4 * t), l = Math.hypot(n.getX(i), n.getY(i), z) || 1; n.setXYZ(i, n.getX(i) / l, n.getY(i) / l, z / l); } return g; };
  scene.traverse((o) => {
    if (!o.isMesh) return; const m = o.material, inWheel = up(o, /^Wheel(Front|Rear)/), g = o.geometry.clone(), part = { color: m.color, rough: m.roughness, metal: m.metalness, coat: m.clearcoat ?? 0 };
    const flip = o.matrixWorld.determinant() < 0; if (flip) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i]; a[i] = a[i + 1]; a[i + 1] = t; } }
    if (inWheel) {
      if (!up(o, /^WheelRearL$/)) return; g.applyMatrix4(o.matrixWorld).applyMatrix4(wm);
      if (/^Rim1/.test(m.name)) rim.add(g, 0, { color: 0x33363a, rough: 0.38, metal: 0.9 }); else if (/^Rim2/.test(m.name)) rim.add(g, 0, { color: 0x9a9da1, rough: 0.22, metal: 1 }); else if (/^Disc/.test(m.name)) disc.add(g, 0); else if (/^Brake/.test(m.name)) cal.add(g, 0);
      return;
    }
    if (up(o, SKIP)) return; const steer = up(o, STEER); g.applyMatrix4(o.matrixWorld).applyMatrix4(fit); stretch(g);
    if (m.name === 'Glass') { glass.add(g, TAG.glass, { color: 0x05070a, rough: 0.02, coat: 0 }); return; }
    let tag = TAG.fixed; for (const [re, t] of BY_NAME) if (re.test(m.name)) tag = t; if (steer) tag = TAG.driver;
    let ao = null; if (m.aoMap && m.aoMapIntensity > 0) { const ch = m.aoMap.channel, uv = g.attributes[ch ? `uv${ch}` : 'uv']; if (uv) { if (!occ.has(m.aoMap.image)) occ.set(m.aoMap.image, occlusion(m.aoMap)); const f = occ.get(m.aoMap.image); ao = (i) => f(uv.getX(i), uv.getY(i)); } }
    // A race car has one seat, in the middle.
    const lvl = /Wipers$|Under|HoodInterior|Gasket|Handle/.test(o.name) || (/^Interior/.test(o.name) && !/Cage|DashMid|SeatsFrame1|SeatsColor1/.test(o.name)) || up(o, /^InteriorDoor|^InteriorSteering|^InteriorRear/) ? 0 : /^Interior/.test(o.name) ? 1 : 2;
    body.add(g, tag, { ...part, ao, lvl, keep: up(o, SEATS) ? (x, y, z) => Math.abs(x) < 0.3 && z > -0.55 : null });
  });
  raceKit(body, body);
  const done = (s) => s.build().translate(0, -G, 0), full = done(body), pane = done(glass), both = new Soup(); both.add(full, 0).add(pane, 0);
  both.col = [...full.attributes.aC.array, ...pane.attributes.aC.array]; both.par = [...full.attributes.aP.array, ...pane.attributes.aP.array];
  both.lvl = [...body.lvl, ...glass.lvl];
  const rims = rim.build(), mid = simplify(full, 0.021, body.lvl, 1), far = simplify(both.build(), 0.066, both.lvl, 2), c = cal.build(); c.computeBoundingBox(); const mc = c.boundingBox.getCenter(new THREE.Vector3());
  scene.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); for (const v of Object.values(o.material)) if (v?.isTexture) v.dispose(); o.material.dispose(); } });
  const edges = sharpEdges(full, new Set([TAG.paint, TAG.trim, TAG.carbon, TAG.plate]));
  return { edges, near: quality === 'low' ? mid : full, mid, far, glass: pane, rim: quality === 'low' ? simplify(rims, 0.008) : rims, rimFar: simplify(rims, 0.022), disc: disc.build(), caliper: c, calAngle: Math.atan2(mc.z, mc.y) };
}
