// Chinese New Year: lanterns, a gate over the straight, a dragon on the pit roof and fireworks. Only for looks, nothing here is in the way of a car.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, lerp } from '../sim/math.js';
import { canvas, HAN } from './textures.js';

const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.7, ...o }), RED = 0xc4161c, GOLD = 0xe9b12b, DARK = 0x7a0d12, JADE = 0x1f7a55;
const mod = (a, n) => ((a % n) + n) % n;
/** Give a shape one color, so that differently colored parts can be one mesh. */
const paint = (g, hex) => { const q = g.index ? g.toNonIndexed() : g, c = new THREE.Color(hex), n = q.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); q.setAttribute('color', new THREE.BufferAttribute(a, 3)); q.deleteAttribute('uv'); return q; };
const shade = (m) => { m.castShadow = m.receiveShadow = true; return m; };
/** Put something at a place beside the road, turned along it. */
const stick = (o, T, s, d, yaw = 0) => { const p = T.worldAt(mod(s, T.L), d); o.position.set(p.x, T.visualHeight(Math.round(mod(s, T.L) / T.ds) % T.n, d, p.x, p.z), p.z); o.rotation.y = p.yaw + yaw; return o; };

function lanternShape() {
  const ribs = 8, g = new THREE.LatheGeometry([[0.16, -0.4], [0.35, -0.26], [0.44, 0], [0.35, 0.26], [0.16, 0.4]].map(([x, y]) => new THREE.Vector2(x, y)), ribs * 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x), k = 1 + 0.05 * Math.cos(a * ribs); p.setX(i, x * k); p.setZ(i, z * k); } g.computeVertexNormals();
  const cap = (y) => new THREE.CylinderGeometry(0.19, 0.19, 0.09, 8).translate(0, y, 0);
  return mergeGeometries([paint(g, RED), paint(cap(0.42), GOLD), paint(cap(-0.42), GOLD), paint(new THREE.CylinderGeometry(0.035, 0.1, 0.5, 6, 1, true).translate(0, -0.72, 0), GOLD)]);
}

/** Rows of lanterns high above the main straight, and pairs of them on posts around the lap. */
function lanterns(T, ground, group, gate) {
  const at = [], wire = [], posts = [], P = T.def.pit, o = new THREE.Object3D(), R = rng(88);
  const point = (s, d, up) => { const p = T.worldAt(mod(s, T.L), d), i = Math.round(mod(s, T.L) / T.ds) % T.n; return new THREE.Vector3(p.x, T.visualHeight(i, d, p.x, p.z) + up, p.z); };
  const hang = (v, k = 1) => { o.position.copy(v); o.rotation.set(0, R() * 6, 0); o.scale.setScalar(k * (0.92 + R() * 0.16)); o.updateMatrix(); at.push(o.matrix.clone()); };
  const post = (v, h) => { o.position.copy(v); o.rotation.set(0, 0, 0); o.scale.set(1, h, 1); o.updateMatrix(); posts.push(o.matrix.clone()); };
  for (let s = P.from + 30; s < T.def.straight[1] - 20; s += 42) {
    if (Math.abs(s - 5) < 16 || Math.abs(s - gate) < 20) continue; const i = Math.floor(mod(s, T.L) / T.ds) % T.n, dl = T.barL[i] + 0.7, dr = T.pitWall[i] ? P.wallOffset : T.barR[i] + 0.7, a = point(s, dl, 10.5), b = point(s, -dr, 10.5); post(point(s, dl, 0), 10.6); post(point(s, -dr, 0), 10.6);
    let last = a; for (let k = 1; k <= 24; k++) { const f = k / 24, v = a.clone().lerp(b, f); v.y -= 1.7 * 4 * f * (1 - f); wire.push(last.x, last.y, last.z, v.x, v.y, v.z); if (k % 2 && k > 1 && k < 24) hang(v.clone().setY(v.y - 0.75), 1.25); last = v; }
  }
  for (let s = T.def.straight[1] + 20, k = 0; s < T.L + P.from - 10; s += 44, k++) {
    const i = Math.floor(s / T.ds) % T.n, side = k % 2 ? 1 : -1, d = side * ((side > 0 ? T.barL[i] : T.barR[i]) + 1.9), v = point(s, d, 0); if (ground.taken.some(([x, z, r]) => (x - v.x) ** 2 + (z - v.z) ** 2 < r * r)) continue;
    post(v, 4.9); for (const e of [-0.62, 0.62]) { hang(point(s + e, d, 4.05)); } const a = point(s - 0.75, d, 4.75), b = point(s + 0.75, d, 4.75); wire.push(a.x, a.y, a.z, b.x, b.y, b.z);
  }
  const m = std({ vertexColors: true, roughness: 0.55, emissive: 0xff2a12, emissiveIntensity: T.def.night ? 0.95 : 0.32 }); m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= vColor.r * (1. - smoothstep(.02, .2, vColor.g)) * 2.;'); }; m.customProgramCacheKey = () => 'lantern'; // only the red paper glows
  const inst = (g, mat, list) => { const q = new THREE.InstancedMesh(g, mat, list.length); list.forEach((x, i) => q.setMatrixAt(i, x)); q.frustumCulled = false; group.add(shade(q)); return q; };
  inst(lanternShape(), m, at); inst(new THREE.CylinderGeometry(0.05, 0.07, 1, 8).translate(0, 0.5, 0), std({ color: DARK, roughness: 0.5 }), posts);
  const w = new THREE.BufferGeometry(); w.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3)); const lines = new THREE.LineSegments(w, new THREE.LineBasicMaterial({ color: 0x3a0a0a })); lines.frustumCulled = false; group.add(lines);
}

/** A tiled roof with eaves that turn up at the ends. */
function roof(w, deep, h) {
  const nu = 40, nv = 14, g = new THREE.PlaneGeometry(w, deep, nu, nv).rotateX(-Math.PI / 2), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const u = Math.abs(p.getX(i)) / (w / 2), v = Math.abs(p.getZ(i)) / (deep / 2); p.setY(i, h * (1 - v ** 0.72) + 0.16 * h * (1 - v) + 0.85 * u ** 7 + 0.035 * Math.cos(p.getX(i) * 9)); }
  g.computeVertexNormals(); const under = g.clone(), q = under.attributes.position; for (let i = 0; i < q.count; i++) q.setY(i, q.getY(i) - 0.22); const parts = [paint(g, JADE), paint(under, DARK), paint(new THREE.BoxGeometry(w * 0.94, 0.28, 0.3).translate(0, h * 1.19, 0), GOLD)];
  for (const s of [-1, 1]) parts.push(paint(new THREE.ConeGeometry(0.17, 1.1, 8).rotateZ(-s * 0.9).translate(s * (w * 0.47 + 0.35), h * 1.19 + 0.42, 0), GOLD)); return parts;
}
const plaque = (text, w = 1024, h = 256) => canvas(w, h, (g) => { g.fillStyle = '#a30f16'; g.fillRect(0, 0, w, h); g.strokeStyle = '#f2c14a'; g.lineWidth = 14; g.strokeRect(14, 14, w - 28, h - 28); g.lineWidth = 4; g.strokeRect(34, 34, w - 68, h - 68); g.fillStyle = '#ffd566'; g.textAlign = 'center'; g.textBaseline = 'middle'; let s = h * 0.66; do { g.font = `900 ${s}px ${HAN}`; s -= 4; } while (g.measureText(text).width > w - 110); g.fillText(text, w / 2, h / 2 + 6); });

/** A festive gate over the road: four pillars, three roofs and a greeting on each side. */
function archway(T, ground, group, s) {
  const i = Math.floor(mod(s, T.L) / T.ds) % T.n, inner = Math.max(T.barL[i], T.barR[i]) + 1, outer = inner + 5.2, g = new THREE.Group(), parts = [], box = (w, h, d, x, y, z, c) => parts.push(paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c));
  for (const e of [-1, 1]) {
    for (const [x, h] of [[inner, 13.4], [outer, 9.2]]) { parts.push(paint(new THREE.CylinderGeometry(0.44, 0.48, h, 20).translate(e * x, h / 2, 0), RED), paint(new THREE.CylinderGeometry(0.62, 0.8, 1, 20).translate(e * x, 0.5, 0), 0xcfc8b8), paint(new THREE.TorusGeometry(0.47, 0.07, 8, 24).rotateX(Math.PI / 2).translate(e * x, 1.6, 0), GOLD), paint(new THREE.TorusGeometry(0.47, 0.07, 8, 24).rotateX(Math.PI / 2).translate(e * x, h - 1.3, 0), GOLD)); }
    box(5.2, 0.7, 0.6, e * (inner + 2.6), 8.4, 0, JADE); box(5.2, 0.16, 0.66, e * (inner + 2.6), 7.98, 0, GOLD); for (const q of roof(7.4, 4.2, 1.5)) parts.push(q.translate(e * (inner + 2.8), 9.35, 0));
  }
  box(inner * 2, 0.9, 0.7, 0, 9.4, 0, RED); box(inner * 2, 0.18, 0.78, 0, 8.9, 0, GOLD); box(inner * 2, 0.8, 0.7, 0, 12.9, 0, JADE); box(inner * 2, 0.18, 0.78, 0, 12.42, 0, GOLD); for (let x = -inner + 1.4; x < inner - 1; x += 1.5) if (Math.abs(x) > 6.6) box(0.14, 2.6, 0.3, x, 11.1, 0, GOLD);
  for (const q of roof(inner * 2 + 3.4, 5.6, 2.2)) parts.push(q.translate(0, 13.55, 0)); g.add(shade(new THREE.Mesh(mergeGeometries(parts), std({ vertexColors: true, roughness: 0.5, side: THREE.DoubleSide }))));
  for (const [text, z, turn] of [['\u606d\u559c\u53d1\u8d22', -0.42, Math.PI], ['\u65b0\u5e74\u5feb\u4e50', 0.42, 0]]) { const tex = plaque(text), m = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 2.75), std({ map: tex, roughness: 0.45, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.12 })); m.material.userData.own = [tex]; m.position.set(0, 11.1, z); m.rotation.y = turn; g.add(m); }
  group.add(stick(g, T, s, 0)); for (const d of [inner, outer, -inner, -outer]) { const p = T.worldAt(mod(s, T.L), d); ground.take(p.x, p.z, 4); }
}

/** A dragon that dances along the roof of the pit building. Returns the function that moves it. */
function dragon(T, group) {
  const P = T.def.pit, N = 120, BIG = 1.75, g = new THREE.Group(), R = 0.78, scale = mergeGeometries([paint(new THREE.SphereGeometry(R, 16, 12).scale(1, 1, 0.9), 0xffffff), paint(new THREE.ConeGeometry(0.24, 0.75, 6).rotateX(-0.5).translate(0, R + 0.18, -0.1), 0xffe9a8)]);
  const body = shade(new THREE.InstancedMesh(scale, std({ vertexColors: true, roughness: 0.4, metalness: 0.25 }), N)), c = new THREE.Color(); body.frustumCulled = false; for (let k = 0; k < N; k++) body.setColorAt(k, c.set(k % 6 < 4 ? RED : GOLD)); g.add(body);
  const parts = [paint(new THREE.SphereGeometry(1.15, 20, 16).scale(1, 0.88, 1.12), RED), paint(new THREE.SphereGeometry(0.72, 18, 12).scale(1.08, 0.62, 1.15).translate(0, -0.12, 1.25), GOLD), paint(new THREE.SphereGeometry(0.62, 16, 10).scale(1, 0.36, 1.15).translate(0, -0.72, 0.95), GOLD), paint(new THREE.BoxGeometry(0.85, 0.14, 0.9).translate(0, -0.52, 1.25), 0xf6f1e4)];
  for (const s of [-1, 1]) parts.push(paint(new THREE.SphereGeometry(0.33, 16, 12).translate(s * 0.55, 0.5, 0.78), 0xffffff), paint(new THREE.SphereGeometry(0.17, 12, 10).translate(s * 0.62, 0.53, 1.04), 0x0c0c0e), paint(new THREE.ConeGeometry(0.17, 1.7, 8).rotateX(-0.95).rotateY(s * 0.25).translate(s * 0.5, 1.35, -0.7), GOLD), paint(new THREE.ConeGeometry(0.5, 1.2, 6).rotateX(-1.4).rotateY(-s * 0.6).translate(s * 0.95, 0.1, -0.75), JADE), paint(new THREE.TorusGeometry(0.85, 0.045, 6, 18, 2.2).rotateY(s * 1.2).translate(s * 0.8, -0.3, 1.5), GOLD), paint(new THREE.SphereGeometry(0.13, 10, 8).translate(s * 0.27, 0.17, 1.95), DARK));
  const head = shade(new THREE.Mesh(mergeGeometries(parts), std({ vertexColors: true, roughness: 0.4, metalness: 0.15 }))), pearl = shade(new THREE.Mesh(new THREE.SphereGeometry(0.55, 20, 16), std({ color: 0xfff3c4, emissive: 0xffb52e, emissiveIntensity: 0.9, roughness: 0.2 }))); g.add(head, pearl); group.add(stick(g, T, (P.laneFrom + P.laneTo) / 2 + 20, -(P.offset + (T.def.venue?.decks > 1 ? 19 : 12.2)))); g.position.y += T.def.venue?.decks > 1 ? 14.6 : 11; g.scale.setScalar(BIG);
  const at = (u, t, v) => v.set(0.35 + 0.55 * Math.sin(u * 0.09 - t * 0.9), 1.25 + 0.95 * Math.sin(u * 0.15 - t * 2.1) + 0.45 * Math.sin(u * 0.06 + t), -u * 0.5), o = new THREE.Object3D(), a = new THREE.Vector3(), b = new THREE.Vector3();
  return (t) => {
    const go = 46 * Math.sin(t * 0.07), way = Math.cos(t * 0.07) >= 0 ? 1 : -1; body.position.z = go;
    for (let k = 0; k < N; k++) { at(k, t, a); at(k + 1, t, b); a.z *= way; b.z *= way; o.position.copy(a); o.lookAt(b.clone().sub(a).negate().add(a)); o.scale.setScalar(1 - 0.72 * (k / N) ** 2); o.updateMatrix(); body.setMatrixAt(k, o.matrix); } body.instanceMatrix.needsUpdate = true;
    at(-2.6, t, a); a.z *= way; at(-6, t, b); b.z *= way; head.position.set(a.x, a.y + 0.35, a.z + go); head.rotation.set(0.12 * Math.sin(t * 2.1), (way > 0 ? 0 : Math.PI) + 0.3 * Math.sin(t * 0.9), 0.1 * Math.sin(t * 1.7)); pearl.position.set(b.x + 0.6 * Math.sin(t * 1.3), b.y + 0.8 + 0.5 * Math.sin(t * 2.3), b.z + go + way * 3.4);
  };
}

/** Fireworks above the first corner, or wherever the map wants them. The sparks fly on the graphics card; `bang` is told where each shell opens, for its sound. */
function fireworks(T, group, bang) {
  const B = 9, N = 130, TAIL = 6, PER = 5.6, UP = 1.1, R = rng(2027), dir = [], id = [], tail = [], at = T.def.fireworks ?? null, spotOf = (b) => at?.[b % at.length], p = T.worldAt(T.def.straight[1], 0), g = new THREE.BufferGeometry(); for (let b = 0; b < B; b++) for (let k = 0; k < N; k++) { const y = 1 - 2 * ((k + 0.5) / N), r = Math.sqrt(1 - y * y), a = k * 2.39996, v = R(); for (let q = 0; q < TAIL; q++) { dir.push(Math.cos(a) * r, y, Math.sin(a) * r); id.push(b, v, k < 14 ? 1 : 0); tail.push(q / TAIL); } }
  g.setAttribute('position', new THREE.Float32BufferAttribute(dir, 3)); g.setAttribute('aId', new THREE.Float32BufferAttribute(id, 3)); g.setAttribute('aTail', new THREE.Float32BufferAttribute(tail, 1)); const shells = Array.from({ length: B }, () => new THREE.Vector4(0, -999, 0, 30)), more = Array.from({ length: B }, () => new THREE.Vector3(-1, 0, 0)), u = { uO: { value: shells }, uC: { value: more } };
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: u, vertexShader: `attribute vec3 aId; attribute float aTail; uniform vec4 uO[${B}]; uniform vec3 uC[${B}]; varying vec4 vC;
      void main(){ int b = int(aId.x + .5); vec4 o = uO[b]; vec3 q0 = uC[b]; float t = q0.x, k = q0.y, rise = clamp(t / ${UP.toFixed(1)}, 0., 1.), late = max(0., t - ${UP.toFixed(1)}), willow = step(.86, k), e = max(0., late - aTail * (.16 + .22 * willow + .06 * late));
        vec3 w = o.xyz; w.y = mix(q0.z, o.y, 1. - (1. - rise) * (1. - rise)); if (e > 0.) { w += position * o.w * (1. - exp(-2.6 * e)) * (.82 + .3 * aId.y); w.y -= (3.2 + 2.6 * willow) * e * e; } else w.y -= aId.y * 5. + aTail * 6.;
        vec3 col = k < .4 ? vec3(1., .12, .06) : k < .72 ? vec3(1., .62, .12) : k < .86 ? vec3(1., .3, .55) : vec3(.35, 1., .5); float fade = e > 0. ? smoothstep(3.1, .7, e) * (.55 + .45 * sin(t * 31. + aId.y * 60.) * step(1.2, e)) : aId.z * .8; if (t < 0.) fade = 0.; vC = vec4(mix(col * col, vec3(1., .85, .5), e > 0. ? exp(-e * 6.) : .7) * (1.6 + 5. * exp(-e * 6.)), fade * (1. - .85 * aTail) * (late > 0. && e <= 0. ? 0. : 1.));
        vec4 q = viewMatrix * vec4(w, 1.); gl_Position = projectionMatrix * q; gl_PointSize = clamp(1150. / -q.z, 1.6, 7.) * (1. - .45 * aTail); }`,
    fragmentShader: 'varying vec4 vC; void main(){ float d = length(gl_PointCoord - .5), a = smoothstep(.5, .06, d) * vC.a; if (a < .01) discard; gl_FragColor = vec4(vC.rgb, a); }' });
  const q = new THREE.Points(g, m), runs = new Array(B).fill(-1), open = new Array(B).fill(true); q.frustumCulled = false; q.renderOrder = 6; group.add(q);
  return (t) => {
    for (let b = 0; b < B; b++) {
      const c = t / PER + b / B, n = Math.floor(c), age = (c - n) * PER;
      if (n !== runs[b]) { runs[b] = n; open[b] = age > UP + 0.2; const q = spotOf(b), a = (R() - 0.5) * (q ? q[3] : 330), base = q ? { x: q[0] + Math.cos(q[2]) * a, z: q[1] + Math.sin(q[2]) * a } : { x: p.x + Math.cos(p.yaw) * a, z: p.z - Math.sin(p.yaw) * a }; shells[b].set(base.x, p.y + (q ? 125 : 80) + 75 * R(), base.z, 26 + 20 * R()); more[b].y = R(); more[b].z = p.y + 4; }
      more[b].x = age; if (!open[b] && age > UP) { open[b] = true; bang?.(new THREE.Vector3(shells[b].x, shells[b].y, shells[b].z)); }
    }
  };
}

/** Everything together. Returns the function that moves what moves. */
export function festive(T, ground, group, bang) {
  const gate = T.def.gate ?? T.def.pit.to + 66; archway(T, ground, group, gate); lanterns(T, ground, group, gate); const dance = dragon(T, group), burst = fireworks(T, group, bang);
  // The sign for luck on the tower, and one more on each side of the pit building.
  const P = T.def.pit, tex = canvas(256, 256, (g) => { g.translate(128, 128); g.rotate(Math.PI / 4); g.fillStyle = '#c4161c'; g.fillRect(-88, -88, 176, 176); g.strokeStyle = '#f2c14a'; g.lineWidth = 8; g.strokeRect(-76, -76, 152, 152); g.rotate(-Math.PI / 4); g.fillStyle = '#ffd566'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 118px ${HAN}`; g.fillText('\u798f', 0, 8); }), mat = std({ map: tex, transparent: true, alphaTest: 0.5, roughness: 0.5, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.1 }); mat.userData.own = [tex];
  for (const [s, up, size] of [[8, 13.5, 8], [P.laneFrom + 75, 7.4, 4.4], [P.laneTo - 60, 7.4, 4.4]]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat); stick(m, T, s, s === 8 ? -(P.offset + 12.2 + 2.4) : -(P.offset + 10.8), Math.PI / 2); m.position.y += up; group.add(m); }
  return (t) => { dance(t); burst(t); };
}
