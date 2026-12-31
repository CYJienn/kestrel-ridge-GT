// What stands around the road besides trees, depending on the map: the sea, rocks, cacti, bushes, wind turbines and a city.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, fbm, clamp } from '../sim/math.js';
import { WATER } from './water.js';

const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.8, ...o });
const mod = (a, n) => ((a % n) + n) % n;

/** Knows which places are free: not on the road, in the pits, on a grandstand or in the sea. */
export class Ground {
  constructor(track) { this.T = track; this.taken = []; const o = track.worldAt(0, 0), P = track.def.pit; this.o = o; this.tx = Math.sin(o.yaw); this.tz = Math.cos(o.yaw); this.zone = [P.laneFrom - 25, P.laneTo + 280]; this.sea = track.def.sea?.level ?? -Infinity; }
  take(x, z, r) { this.taken.push([x, z, r]); }
  /** The straight with the pits, the paddock and the grandstands. */
  pits(x, z, pad = 0) { const dx = x - this.o.x, dz = z - this.o.z, along = dx * this.tx + dz * this.tz, left = dx * this.tz - dz * this.tx; return along > this.zone[0] - pad && along < this.zone[1] + pad && left > -100 - pad && left < 48 + pad; }
  /** Metres beyond the nearest barrier, or -1 where nothing may stand. */
  clear(x, z, pad = 0) {
    const G = this.T.terrain, i = Math.floor((x - G.x0) / G.cell), j = Math.floor((z - G.z0) / G.cell); if (i < 0 || j < 0 || i >= G.nx || j >= G.nz) return -1;
    if (this.pits(x, z, pad) || this.T.terrainHeight(x, z) < this.sea + 1.3 || this.taken.some(([a, b, r]) => (a - x) ** 2 + (b - z) ** 2 < (r + pad) ** 2)) return -1;
    return G.clear[j * G.nx + i];
  }
  /** Is a box beside the road, `out` metres deep and `len` long, clear of every other part of the circuit? */
  free(s, side, out, len) {
    const T = this.T, i0 = Math.floor(mod(s, T.L) / T.ds) % T.n, bar = side > 0 ? T.barL[i0] : T.barR[i0];
    for (let a = -len / 2; a <= len / 2; a += 8) for (const q of [2, out / 2, out]) {
      const c = T.worldAt(mod(s, T.L), 0), d = side * (bar + q), x = c.x + Math.cos(c.yaw) * d + Math.sin(c.yaw) * a, z = c.z - Math.sin(c.yaw) * d + Math.cos(c.yaw) * a, p = {}; T.project(x, z, -1, p);
      if (Math.abs(p.d) < (p.d > 0 ? T.barL[p.i] : T.barR[p.i]) + 1.2) return false;
    }
    return true;
  }
}

/** Water up to the horizon, lighter where it is shallow. */
export function sea(track, group, noise, theme) {
  const S = track.def.sea, G = track.terrain, deep = { tropic: [0.004, 0.07, 0.1], coast: [0.008, 0.04, 0.055], city: [0.01, 0.028, 0.034], marina: [0.002, 0.005, 0.009] }[theme], flat = { tropic: [0.05, 0.36, 0.34], coast: [0.07, 0.17, 0.16], city: [0.02, 0.05, 0.055], marina: [0.004, 0.009, 0.013] }[theme];
  const data = new Uint8Array(G.nx * G.nz); for (let q = 0; q < data.length; q++) data[q] = clamp(128 + (S.level - G.h[q]) * 8, 0, 255);
  const depth = new THREE.DataTexture(data, G.nx, G.nz, THREE.RedFormat); depth.unpackAlignment = 1; depth.minFilter = depth.magFilter = THREE.LinearFilter; depth.needsUpdate = true;
  const m = std({ color: 0xffffff, roughness: 0.08, envMapIntensity: 1.1 }); m.userData.own = [depth];
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uNoise: { value: noise }, uClock: WATER.uClock, uDepth: { value: depth }, uBox: { value: new THREE.Vector4(G.x0, G.z0, G.nx * G.cell, G.nz * G.cell) }, uDeep: { value: new THREE.Vector3(...deep) }, uFlat: { value: new THREE.Vector3(...flat) } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D uNoise, uDepth; uniform float uClock; uniform vec4 uBox; uniform vec3 uDeep, uFlat; float gFoam = 0.;')
      .replace('#include <color_fragment>', `{ vec2 u = (vW.xz - uBox.xy) / uBox.zw; float in1 = step(0., u.x) * step(u.x, 1.) * step(0., u.y) * step(u.y, 1.), d = mix(15., (texture2D(uDepth, u).r * 255. - 128.) / 8., in1);
        float sw = texture2D(uNoise, vW.xz * .012 + uClock * .006).g; diffuseColor.rgb = mix(uFlat, uDeep, 1. - exp(-max(d, 0.) * .3)) * (.85 + .3 * sw);
        gFoam = smoothstep(.75, .1, d + (sw - .5) * 1.4 + .3 * sin(uClock * .7 + vW.x * .05 + vW.z * .04)) * smoothstep(.35, .6, texture2D(uNoise, vW.xz * .11 + uClock * .012).r); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.75, .8, .8), gFoam * .85); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(clamp(.07 + length(vViewPosition) * .00012, 0., .4), .9, gFoam);')
      .replace('#include <normal_fragment_maps>', `{ vec2 p = vW.xz; float c = uClock; vec2 a = texture2D(uNoise, p * .05 + c * vec2(.011, .006)).rg + texture2D(uNoise, p * .021 - c * vec2(.004, .008)).gr - 1.; vec2 b = texture2D(uNoise, p * .19 + c * vec2(-.02, .024)).rg - .5; float f = 1. / (1. + length(vViewPosition) * .004); normal = normalize(normal + (viewMatrix * vec4((a.x * .22 + b.x * .16) * f, 0., (a.y * .22 + b.y * .16) * f, 0.)).xyz); }`);
  };
  m.customProgramCacheKey = () => 'sea';
  const w = new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000).rotateX(-Math.PI / 2), m); w.position.set(G.x0 + (G.nx * G.cell) / 2, S.level, G.z0 + (G.nz * G.cell) / 2); w.receiveShadow = true; group.add(w); return w;
}

/** Put copies of a shape on free land. `where(clear, x, z)` says yes or no, `size()` how large. */
function scatter(ground, group, geometry, material, n, R, { where, size, sink = 0.15, stretch = 0.3, color = null, cast = true }) {
  const G = ground.T.terrain, list = [], o = new THREE.Object3D();
  for (let k = 0; k < n * 14 && list.length < n; k++) {
    const x = G.x0 + R() * G.nx * G.cell, z = G.z0 + R() * G.nz * G.cell, s = size(R), clear = ground.clear(x, z, s); if (clear < 2 + s || !where(clear, x, z)) continue;
    o.position.set(x, ground.T.terrainHeight(x, z) - s * sink, z); o.rotation.set(0, R() * 6.28, 0); o.scale.set(s * (1 + (R() - 0.5) * stretch), s * (1 + (R() - 0.5) * stretch), s * (1 + (R() - 0.5) * stretch)); o.updateMatrix(); list.push([o.matrix.clone(), color ? color(R) : null]);
  }
  const m = new THREE.InstancedMesh(geometry, material, Math.max(1, list.length)); m.count = list.length; list.forEach(([q, c], i) => { m.setMatrixAt(i, q); if (c) m.setColorAt(i, c); }); m.frustumCulled = false; m.castShadow = cast; m.receiveShadow = true; group.add(m); return m;
}

function rockShape(seed) {
  const R = rng(seed), g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position, v = new THREE.Vector3(), k = Array.from({ length: 9 }, () => { const n = new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize(); return [n, 0.55 + R() * 0.35]; });
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); for (const [n, d] of k) { const over = v.dot(n) - d; if (over > 0) v.addScaledVector(n, -over); } v.multiplyScalar(1 + 0.06 * Math.sin(v.x * 9 + seed) * Math.sin(v.z * 8)); p.setXYZ(i, v.x, v.y * 0.8, v.z); }
  g.computeVertexNormals(); return g;
}
export function rocks(ground, group, { n, color }, share) {
  const R = rng(301), base = new THREE.Color(color), m = std({ roughness: 0.95, flatShading: true });
  for (let k = 0; k < 3; k++) scatter(ground, group, rockShape(5 + k * 7), m, Math.round((n * share) / 3), R, { sink: 0.35, stretch: 0.7, where: (c, x, z) => c < 170 && fbm(x / 60, z / 60, 2) > 0.45, size: (q) => 0.35 + q() ** 4 * 3.6, color: (q) => base.clone().multiplyScalar(0.7 + q() * 0.55) });
}

export function cacti(ground, group, n) {
  const arm = (side, y, h) => [new THREE.CapsuleGeometry(0.17, 0.55, 3, 7).rotateZ(Math.PI / 2).translate(side * 0.45, y, 0), new THREE.CapsuleGeometry(0.17, h, 3, 7).translate(side * 0.75, y + h / 2, 0)], R = rng(77), m = std({ roughness: 0.9 });
  const kinds = [[new THREE.CapsuleGeometry(0.27, 3.9, 3, 7).translate(0, 2, 0), ...arm(1, 1.9, 1.3), ...arm(-1, 2.5, 0.9)], [new THREE.CapsuleGeometry(0.25, 3.2, 3, 7).translate(0, 1.7, 0), ...arm(-1, 1.5, 1.5)], [new THREE.CapsuleGeometry(0.24, 2, 3, 7).translate(0, 1.1, 0)]];
  for (const g of kinds) scatter(ground, group, mergeGeometries(g.map((q) => (q.index ? q.toNonIndexed() : q))), m, Math.round(n / 3), R, { sink: 0.05, stretch: 0.2, where: (c) => c < 140, size: (q) => 0.7 + q() * 0.6, color: (q) => new THREE.Color().setHSL(0.25 + q() * 0.05, 0.28 + q() * 0.1, 0.2 + q() * 0.08) });
}

/** Low bushes, made from the same leaves as the trees. */
export function shrubs(ground, group, n, leaf, theme) {
  const g = leaf.leaf.clone().translate(0, -3.2, 0), hue = { desert: [0.13, 0.3, 0.62], volcano: [0.08, 0.2, 0.5], moor: [0.88, 0.25, 0.6] }[theme] ?? [0.2, 0.3, 0.6];
  scatter(ground, group, g, leaf.material, n, rng(410), { sink: 0, stretch: 0.5, where: (c, x, z) => c < 110 && fbm(x / 45 + 7, z / 45, 2) > 0.47, size: (q) => 0.1 + q() * 0.13, color: (q) => new THREE.Color().setHSL(hue[0] + q() * 0.06, hue[1], hue[2] + q() * 0.25), cast: false });
}

/** Returns a function that turns the blades. */
export function turbines(ground, group, n) {
  const R = rng(52), G = ground.T.terrain, white = std({ color: 0xe8e9e6, roughness: 0.5 }), at = [], blade = [], cx = G.x0 + (G.nx * G.cell) / 2, cz = G.z0 + (G.nz * G.cell) / 2;
  const tower = mergeGeometries([new THREE.CylinderGeometry(1.1, 2.1, 80, 18).translate(0, 40, 0), new THREE.BoxGeometry(2.8, 3, 7.5).translate(0, 81, 0.8)]);
  const wing = new THREE.CylinderGeometry(0.25, 1.35, 37, 8).scale(1, 1, 0.22).translate(0, 19.5, 0), hub = new THREE.SphereGeometry(1.7, 14, 10); const fan = mergeGeometries([hub, ...[0, 1, 2].map((k) => wing.clone().rotateZ((k * Math.PI * 2) / 3))]);
  for (let k = 0; k < 900 && at.length < n; k++) {
    const far = R() < 0.6, a = R() * 6.28, r = 700 + R() * 1500, x = far ? cx + Math.cos(a) * r : G.x0 + R() * G.nx * G.cell, z = far ? cz + Math.sin(a) * r : G.z0 + R() * G.nz * G.cell, inside = x > G.x0 && x < G.x0 + G.nx * G.cell && z > G.z0 && z < G.z0 + G.nz * G.cell;
    if ((inside && ground.clear(x, z, 45) < 60) || at.some((q) => Math.hypot(q[0] - x, q[1] - z) < 210)) continue;
    const y = inside ? ground.T.terrainHeight(x, z) : ground.T.wildHeight(x, z).h; at.push([x, z]); const t = new THREE.Group(), f = new THREE.Mesh(fan, white), b = new THREE.Mesh(tower, white); t.position.set(x, y - 1, z); t.rotation.y = 0.7 + (R() - 0.5) * 0.3; f.position.set(0, 81, 5.4); f.castShadow = b.castShadow = true; t.add(b, f); group.add(t); blade.push([f, 0.9 + R() * 0.4, R() * 6]);
    if (inside) ground.take(x, z, 8);
  }
  return (t) => { for (const [f, v, a] of blade) f.rotation.z = a - t * v; };
}

/** Blocks of buildings in rows along the straight, taller away from the circuit. Windows are drawn by the material. */
export function city(ground, group, share, night = false) {
  const R = rng(1234), T = ground.T, G = T.terrain, list = [], o = new THREE.Object3D(), cx = G.x0 + (G.nx * G.cell) / 2, cz = G.z0 + (G.nz * G.cell) / 2, { tx, tz } = ground, yaw = ground.o.yaw, cell = 27, reach = Math.ceil(1500 / cell);
  const paint = [0xb9a78d, 0x9c8f80, 0xc7c2b6, 0x8a6f5e, 0x7d8790, 0xa5b0b5, 0xb58b6a, 0xd2cbbb, 0x6c7680];
  for (let a = -reach; a <= reach; a++) for (let b = -reach; b <= reach; b++) {
    const street = mod(a, 4) === 0 || mod(b, 5) === 0, x = cx + (tx * a + tz * b) * cell + (R() - 0.5) * 2, z = cz + (tz * a - tx * b) * cell + (R() - 0.5) * 2, tall = R(), w = 17 + R() * 7, d = 17 + R() * 7, pick = R(), jump = R();
    const inside = x > G.x0 + 14 && x < G.x0 + G.nx * G.cell - 14 && z > G.z0 + 14 && z < G.z0 + G.nz * G.cell - 14, far = Math.hypot(x - cx, z - cz); if (street || far > (night ? 640 : 1500)) continue;
    if (inside) { if ([[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].some(([p, q]) => ground.clear(x + (tx * p * w + tz * q * d) * 0.62, z + (tz * p * w - tx * q * d) * 0.62) < 3.5)) continue; } else if (jump > (far > 1000 ? 0.45 : 0.75) || T.wildHeight(x, z).h < ground.sea + 1.5) continue;
    const clear = inside ? ground.clear(x, z) : 300, h = (night ? 11 : 9) + tall * 13 + clamp((clear - 40) / 200, 0, 1) * tall ** 3 * 85 + (pick > 0.93 && clear > 90 ? 45 : 0), y = (inside ? T.terrainHeight(x, z) : T.wildHeight(x, z).h) - 1.5;
    o.position.set(x, y + h / 2, z); o.rotation.set(0, yaw, 0); o.scale.set(w, h, d); o.updateMatrix(); list.push([o.matrix.clone(), new THREE.Color(paint[Math.floor(pick * paint.length)]).multiplyScalar(0.8 + tall * 0.3)]); if (inside) ground.take(x, z, 11);
  }
  const m = std({ roughness: 0.8 }); m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vB, vF; varying float vId;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvec3 sz = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vB = (position + vec3(.5)) * sz; vF = normal; vId = fract(instanceMatrix[3].x * .137 + instanceMatrix[3].z * .071);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vB, vF; varying float vId; float gGlass = 0.;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (abs(vF.y) < .5) { float u = abs(vF.x) > .5 ? vB.z : vB.x, bay = 2.3 + vId * 1.3, fl = 3.1 + fract(vId * 7.) * .6; vec2 q = vec2(u / bay, (vB.y - 1.5) / fl), f = fract(q), id = floor(q); float px = max(fwidth(q.x), fwidth(q.y)), k = 1. - smoothstep(.25, .9, px);
          float full = step(.72, fract(vId * 3.7)), wx = mix(.22, .06, full), wy = mix(.26, .1, full), w = smoothstep(wx - .02 - px, wx + px, f.x) * smoothstep(wx - .02 - px, wx + px, 1. - f.x) * smoothstep(wy - .02 - px, wy + px, f.y) * smoothstep(.12 - px, .14 + px, 1. - f.y); w = mix((1. - 2. * wx) * (.86 - wy), w, k); w *= step(1., q.y + .02);
          float r = fract(sin(dot(id, vec2(12.9898, 78.233)) + vId * 90.) * 43758.5); gGlass = w; diffuseColor.rgb = mix(diffuseColor.rgb * (.92 + .12 * step(.5, fract(q.y * .5))), mix(vec3(.02, .032, .042), vec3(.11, .12, .12), step(.8, r) * k), w); if (vB.y < 4.6) { float shop = smoothstep(.1, .14, f.x) * smoothstep(.1, .14, 1. - f.x) * step(1.9, vB.y) * step(vB.y, 4.1); diffuseColor.rgb = mix(diffuseColor.rgb * .8, vec3(.03, .036, .04), shop); gGlass = max(gGlass * 0., shop); } }
        else diffuseColor.rgb = vec3(.2, .2, .195);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, .1, gGlass);');
    if (night) s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `if (abs(vF.y) < .5) { float nu = abs(vF.x) > .5 ? vB.z : vB.x, bay = 2.3 + vId * 1.3, fl = 3.1 + fract(vId * 7.) * .6; vec2 nq = vec2(nu / bay, (vB.y - 1.5) / fl), nid = floor(nq); float nr = fract(sin(dot(nid, vec2(39.346, 11.135)) + vId * 170.) * 43758.5), nk = 1. - smoothstep(.4, 1.3, max(fwidth(nq.x), fwidth(nq.y))), on = mix(.4, step(.6, nr), nk); vec3 lamp = mix(vec3(1., .72, .4), vec3(.62, .8, 1.), step(.6, fract(nr * 17.3 + vId * 3.))); totalEmissiveRadiance += lamp * gGlass * on * (vB.y < 4.6 ? 1.5 : .3 + .7 * fract(nr * 91.)) * .85; }`).replace('#include <lights_fragment_begin>', 'diffuseColor.rgb *= .2;\n#include <lights_fragment_begin>');
  }; m.customProgramCacheKey = () => (night ? 'city-night' : 'city');
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), m, list.length); list.forEach(([q, c], i) => { mesh.setMatrixAt(i, q); mesh.setColorAt(i, c); }); mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; group.add(mesh);
}
