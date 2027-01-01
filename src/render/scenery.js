// What stands around the road besides trees, depending on the map: the sea, rocks, cacti, bushes, wind turbines and a city.
import * as THREE from 'three';
import { FRONTS, SURF, SURF_GLSL, lite, needFronts, weathered } from './surface.js';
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
  // Photographed fronts: each building gets one that suits its height, fitted to a whole number of windows. Every window is lit or dark by itself.
  needFronts(); const m = std({ roughness: 0.8 }); m.defines = { ...m.defines, ...lite() }; m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, FRONTS, SURF);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vB, vF, vT, vSz; varying float vId;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSz = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vB = (position + vec3(.5)) * vSz; vF = normal; vT = normalize(mat3(instanceMatrix) * (abs(normal.x) > .5 ? vec3(0., 0., 1.) : vec3(1., 0., 0.))); vId = fract(instanceMatrix[3].x * .137 + instanceMatrix[3].z * .071);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vB, vF, vT, vSz; varying float vId; uniform highp sampler2DArray uFronts; ${SURF_GLSL} float gGlass = 0., gShop = 0.; vec2 gSlope = vec2(0.), gCell = vec2(0.), gIn = vec2(.5);
      float hash(vec2 p){ return fract(sin(dot(p, vec2(39.346, 11.135)) + vId * 170.) * 43758.5); }
      vec3 front(vec3 tint){
        bool side = abs(vF.x) > .5; float u = side ? vB.z : vB.x, L = side ? vSz.z : vSz.x, r = fract(vId * 7.31); int t = vSz.y > 34. ? (r < .3 ? 4 : r < .55 ? 5 : r < .8 ? 3 : 2) : (r < .34 ? 0 : r < .6 ? 1 : r < .8 ? 2 : 3);
        vec4 f = t == 0 ? vec4(3.5, 3.3, 6., 6.) : t == 1 ? vec4(3.3, 3.4, 6., 6.) : t == 2 ? vec4(1.9, 3.3, 16., 12.) : t == 3 ? vec4(1.7, 3.7, 14., 8.) : t == 4 ? vec4(1.5, 3.7, 16., 10.) : vec4(1.3, 1.9, 32., 24.); // width and height of a window in metres, and how many there are in the picture
        float n = max(1., round(L / f.x)); vec2 c = vec2(u / L * n, (vB.y - 4.7) / f.y), o = t < 2 ? vec2(.5) : vec2(0.); gCell = floor(c); gIn = fract(c); vec2 q = (vec2(c.x, -c.y) + o) / f.zw; q.x += floor(vId * 5.) / f.z;
        vec3 a = texture(uFronts, vec3(q, float(t * 2))).rgb, b = texture(uFronts, vec3(q, float(t * 2 + 1))).rgb; a = pow(a, vec3(2.2)); gGlass = b.z; gSlope = b.xy * 2. - 1.;
        if (t == 0 || t == 2) a = mix(a * mix(vec3(1.), tint * 2.1, .7), a, gGlass); if (t == 3) a = mix(a * mix(vec3(.75), tint * 1.1, .55), a, gGlass);
        if (vB.y < 4.6) { // shops and entrances behind large panes
          float w = max(2., round(L / 5.2)), k = fract(u / L * w), e = fwidth(u / L * w) + .01, in1 = smoothstep(.05, .05 + e, k) * smoothstep(.05, .05 + e, 1. - k) * smoothstep(1.85, 1.95, vB.y) * (1. - smoothstep(4., 4.08, vB.y)); gCell = vec2(floor(u / L * w), -9.); gIn = vec2(k, (vB.y - 1.9) / 2.1); gShop = gGlass = in1; gSlope = vec2(0.); a = mix(tint * .55 * surf1(vec2(u, -vB.y) / 3., 12.), vec3(.03, .036, .04), in1);
        }
        #ifdef LITE
        return a;
        #endif
        vec3 st = surf1(vec2(u / 9., -vB.y / 31.) + vId, 10.); return a * mix(mix(vec3(.72), vec3(1.05), st), vec3(1.), gGlass);
      }`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nif (abs(vF.y) < .5) diffuseColor.rgb = front(diffuseColor.rgb); else diffuseColor.rgb = vec3(.2, .2, .195) * surf1(vB.xz / 3., 2.);')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, .07, gGlass);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gGlass * .45; diffuseColor.rgb *= 1. + .9 * gGlass;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n#ifndef LITE\nif (abs(vF.y) < .5) normal = normalize(normal + (viewMatrix * vec4((vT * gSlope.x + vec3(0., gSlope.y, 0.)) * .9 * (1. - .7 * gGlass), 0.)).xyz);\n#endif');
    if (night) s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `if (abs(vF.y) < .5) { float far = smoothstep(.35, 1., max(fwidth(gIn.x), fwidth(gIn.y))), n = hash(gCell), home = hash(vec2(gCell.y, 3.)), on = mix(step(.58 - .2 * home, n), .45, far), cosy = step(.45, fract(vId * 5.7 + n * .5)); vec3 lamp = mix(vec3(.66, .84, 1.), vec3(1., .66, .33), cosy);
        float room = .35 + .65 * smoothstep(0., .9, gIn.y), blind = fract(n * 91.7) > .6 ? step(gIn.y, .35 + .6 * fract(n * 37.1)) : 1.; totalEmissiveRadiance += gGlass * (gShop > .5 ? vec3(1., .8, .56) * (1. + .9 * hash(gCell + 7.)) * (.45 + .55 * smoothstep(0., 1., gIn.y)) : lamp * on * (.18 + .95 * fract(n * 53.)) * room * mix(.35, 1., blind)) * .95; }`).replace('#include <lights_fragment_begin>', 'diffuseColor.rgb *= .24;\n#include <lights_fragment_begin>');
  }; m.customProgramCacheKey = () => (night ? 'city-night-2' : 'city-2');
  // Lift houses and machines on the roofs
  const top = []; for (const [q] of list) { const e = q.elements, h = Math.hypot(e[4], e[5], e[6]), w = Math.hypot(e[0], e[2]), d = Math.hypot(e[8], e[10]); for (let k = R() < 0.75 ? 1 + ((R() * 3) | 0) : 0; k > 0; k--) { const u = (R() - 0.5) * 0.6, v = (R() - 0.5) * 0.6, hh = 1.4 + R() * 2.6; o.position.set(e[12] + e[0] * u + e[8] * v, e[13] + h / 2 + hh / 2, e[14] + e[2] * u + e[10] * v); o.scale.set(w * (0.1 + R() * 0.24), hh, d * (0.1 + R() * 0.24)); o.updateMatrix(); top.push(o.matrix.clone()); } }
  const up = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), weathered(std({ color: night ? 0x3b3d40 : 0x9a9c9b, roughness: 0.85 }), { size: 4 }), top.length); top.forEach((q, i) => up.setMatrixAt(i, q)); up.frustumCulled = false; up.receiveShadow = true; group.add(up);
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), m, list.length); list.forEach(([q, c], i) => { mesh.setMatrixAt(i, q); mesh.setColorAt(i, c); }); mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; group.add(mesh);
}
