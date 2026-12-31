// Flags on poles, words of large letters, and paint on the ground beside the road.
import * as THREE from 'three';
import { canvas } from './textures.js';
import { CROWD } from './venue.js';

const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.8, ...o }), mod = (a, n) => ((a % n) + n) % n, made = new Map();
const star = (g, x, y, points, out, inn, turn = -Math.PI / 2) => { g.beginPath(); for (let k = 0; k < points * 2; k++) { const r = k % 2 ? inn : out, a = turn + (k * Math.PI) / points; g[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r); } g.closePath(); g.fill(); };

/** The national flags, drawn to their official proportions: 'my' is Malaysia, 'sg' is Singapore. */
export function flagTexture(kind) {
  if (made.has(kind)) return made.get(kind);
  const t = kind === 'my' ? canvas(1120, 560, (g) => {
    for (let i = 0; i < 14; i++) { g.fillStyle = i % 2 ? '#ffffff' : '#cc0001'; g.fillRect(0, i * 40, 1120, 40); } g.fillStyle = '#010066'; g.fillRect(0, 0, 560, 320); g.fillStyle = '#ffcc00';
    g.beginPath(); g.arc(210, 160, 120, 0, 6.2832); g.fill(); g.fillStyle = '#010066'; g.beginPath(); g.arc(243, 160, 106, 0, 6.2832); g.fill(); g.fillStyle = '#ffcc00'; star(g, 315, 160, 14, 95, 52);
  }) : canvas(1080, 720, (g) => {
    g.fillStyle = '#ee2536'; g.fillRect(0, 0, 1080, 360); g.fillStyle = '#ffffff'; g.fillRect(0, 360, 1080, 360); g.beginPath(); g.arc(216, 180, 132, 0, 6.2832); g.fill(); g.fillStyle = '#ee2536'; g.beginPath(); g.arc(270, 180, 132, 0, 6.2832); g.fill();
    g.fillStyle = '#ffffff'; for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + (k * Math.PI * 2) / 5; star(g, 296 + Math.cos(a) * 66, 184 + Math.sin(a) * 66, 5, 27, 10.4); }
  });
  made.set(kind, t); return t;
}
const RATIO = { my: 2, sg: 1.5 };

/** Flags that wave on poles. `at` are world places [x, y, z], `h` the height of the pole and `w` the width of the cloth in metres. */
export function flags(group, kind, at, { h = 11, w = 3.6, glow = 0 } = {}) {
  if (!at.length) return; const tall = w / RATIO[kind], cloth = new THREE.PlaneGeometry(w, tall, 18, 6).translate(w / 2 + 0.06, h - tall / 2 - 0.15, 0), tex = flagTexture(kind), m = std({ map: tex, side: THREE.DoubleSide, roughness: 0.75, ...(glow && { emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: glow }) });
  m.onBeforeCompile = (s) => { s.uniforms.uT = CROWD.uT; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;').replace('#include <begin_vertex>', `#include <begin_vertex>
    float fp = instanceMatrix[3].x * .37 + instanceMatrix[3].z * .21, fx = uv.x, fw = sin(fx * 8.5 - uT * 5.2 + fp) * .6 + sin(fx * 15. - uT * 8.1 + fp * 1.7 + uv.y * 1.4) * .22; transformed.z += fw * fx * ${(w * 0.11).toFixed(3)}; transformed.y -= fx * fx * ${(w * 0.05).toFixed(3)} * (1. + .4 * sin(uT * 1.3 + fp));`)
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\nfloat np = instanceMatrix[3].x * .37 + instanceMatrix[3].z * .21; objectNormal = normalize(vec3(-cos(uv.x * 8.5 - uT * 5.2 + np) * .55 * uv.x - .22 * cos(uv.x * 15. - uT * 8.1 + np * 1.7), 0., 1.));`); };
  m.customProgramCacheKey = () => `flag-${w}`; const pole = new THREE.CylinderGeometry(0.045, 0.085, h, 10).translate(0, h / 2, 0), o = new THREE.Object3D();
  for (const [g, q] of [[cloth, m], [pole, std({ color: 0xdadcde, metalness: 0.5, roughness: 0.35 })]]) { const i = new THREE.InstancedMesh(g, q, at.length); at.forEach(([x, y, z, yaw = 0.6], k) => { o.position.set(x, y, z); o.rotation.set(0, yaw, 0); o.updateMatrix(); i.setMatrixAt(k, o.matrix); }); i.frustumCulled = false; i.castShadow = i.receiveShadow = true; group.add(i); }
}

/** A word in large standing letters, `h` metres high, with some depth. It faces +z. */
export function word(text, h, { color = '#ffffff', side = '#8d9094', glow = 0, deep = 0.5, font = '800' } = {}) {
  const px = 200, c = document.createElement('canvas').getContext('2d'), F = `${font} ${px}px "Barlow Condensed", "Arial Narrow", Arial`; c.font = F; const wide = Math.ceil(c.measureText(text).width) + 20, draw = (col) => canvas(wide, px, (g) => { g.font = F; g.fillStyle = col; g.textBaseline = 'middle'; g.fillText(text, 10, px * 0.53); }), cap = h / 0.7, w = (cap * wide) / px, G = new THREE.Group(), front = draw(color), body = draw(side);
  const mat = (map, k) => { const m = std({ map, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6, ...(k && { emissive: 0xffffff, emissiveMap: map, emissiveIntensity: k }) }); m.alphaToCoverage = true; m.userData.own = [map]; return m; }, a = mat(front, glow), b = mat(body, glow * 0.25), n = Math.max(2, Math.round(deep / 0.12));
  for (let k = 0; k <= n; k++) { const q = new THREE.Mesh(new THREE.PlaneGeometry(w, cap), k === n ? a : b); q.position.set(0, h / 2, (k / n - 1) * deep); q.castShadow = true; G.add(q); } G.userData = { w }; return G;
}

/** A picture painted on the ground beside the road, from `s0` to `s1` along it and from `d0` to `d1` away from the middle. Its top is at `d1`, and it reads from the road. */
export function painted(T, group, tex, s0, s1, d0, d1, { back = false, lift = 0.03, alpha = false } = {}) {
  const n = Math.max(2, Math.ceil(Math.abs(s1 - s0) / 1.5)), m = Math.max(2, Math.ceil(Math.abs(d1 - d0) / 1.5)), p = [], uv = [], ix = []; const flip = (d1 > 0) === back;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const s = s0 + ((s1 - s0) * i) / n, d = d0 + ((d1 - d0) * j) / m, c = T.worldAt(mod(s, T.L), d), k = Math.round(mod(s, T.L) / T.ds) % T.n; p.push(c.x, T.visualHeight(k, d, c.x, c.z) + lift, c.z); uv.push(flip ? 1 - i / n : i / n, back ? 1 - j / m : j / m); if (i && j) { const q = i * (m + 1) + j; ix.push(q - m - 2, q - 1, q - m - 1, q - m - 1, q - 1, q); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals(); const N = g.attributes.normal; if (N.getY(0) < 0) { g.index.array.reverse(); g.computeVertexNormals(); }
  const q = new THREE.Mesh(g, std({ map: tex, color: 0x9c9c9c, roughness: 0.75, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, ...(alpha && { transparent: true, depthWrite: false }) })); q.receiveShadow = true; q.material.userData.own = [tex]; group.add(q); return q;
}
/** Bands of color with a word on them, as on the run-off of a circuit. */
export const bands = (text, colors, ink = '#ffffff', w = 2048, h = 256) => canvas(w, h, (g) => { colors.forEach(([c, a, b]) => { g.fillStyle = c; g.fillRect(0, a * h, w, (b - a) * h); }); if (text) { g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle'; let s = h * 0.72; do { g.font = `800 ${s}px "Barlow Condensed", "Arial Narrow", Arial`; s -= 3; } while (g.measureText(text).width * 1.25 > w * 0.9); g.save(); g.translate(w / 2, h * 0.53); g.scale(1.25, 1); g.fillText(text, 0, 0); g.restore(); } const R = g.getImageData(0, 0, w, h), D = R.data; for (let i = 0; i < D.length; i += 4) { const k = 0.86 + 0.14 * Math.random(); D[i] *= k; D[i + 1] *= k; D[i + 2] *= k; } g.putImageData(R, 0, 0); });
