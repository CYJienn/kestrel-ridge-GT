import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, fbm, clamp, smooth } from '../sim/math.js';
import * as TX from './textures.js';
import { buildRibbon, buildTerrain } from './ground.js';
import { THIN } from './shadows.js';
import { lookOf } from './themes.js';
import { weathered, needFronts, KIND } from './surface.js';
import { festive } from './festive.js';
import { marina } from './marina.js';
import { sepang } from './sepang.js';
import { flagTexture } from './flags.js';
import { CROWD, follow, shadowed, grandstand, pitBuilding, tower, marshalPost, mast, truck } from './venue.js';
import { Ground, sea, rocks, cacti, shrubs, turbines, city } from './scenery.js';

const mod = (a, n) => ((a % n) + n) % n;
const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.8, ...o });

/** Sweep a 2D profile ([outwards, up] pairs) along one side of the circuit. */
function sweep(track, side, baseFn, profile, mask, { step = 3, uv = 1, closedUV = null } = {}) {
  const pos = [], uvs = [], idx = [], n = track.n, P = profile.length;
  let prev = false, dist = 0;
  for (let k = 0; k <= Math.ceil(n / step); k++) {
    const i = mod(k * step, n), on = mask(i);
    if (on) {
      const base = baseFn(i), lx = track.tz[i], lz = -track.tx[i], d0 = side * base;
      const gx = track.px[i] + lx * d0, gz = track.pz[i] + lz * d0, gy = track.visualHeight(i, d0, gx, gz);
      const o = pos.length / 3;
      profile.forEach(([out, up, v], q) => {
        const d = side * (base + out);
        pos.push(track.px[i] + lx * d, gy + up, track.pz[i] + lz * d); uvs.push(dist / uv, v ?? q / (P - 1));
      });
      if (prev) for (let q = 0; q < P - 1; q++) { const a = o - P + q, b = o + q; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    }
    dist += step; prev = on;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function box(w, h, d, x, y, z, ry = 0) {
  const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); if (ry) g.rotateY(ry); return g;
}
function place(obj, track, s, d, yaw = 0) {
  const p = track.worldAt(mod(s, track.L), d); obj.position.set(p.x, track.visualHeight(Math.round(mod(s, track.L) / track.ds) % track.n, d, p.x, p.z), p.z); obj.rotation.y = p.yaw + yaw; return obj;
}

function barriers(track, group) {
  const T = track, lin = (i) => T.linS(i * T.ds);
  const [from, to] = T.def.straight, P = T.def.pit, street = !!T.def.street, straight = (i) => lin(i) > from && lin(i) < to;
  const steel = weathered(std({ color: 0xaab0b4, metalness: 0.75, roughness: 0.42, side: THREE.DoubleSide }), { size: 3, amount: 0.9, bump: 0.15, streaks: 0.3 });
  const concrete = weathered(std({ color: 0xc4c2bb, roughness: 0.88, side: THREE.DoubleSide }), { size: 2.6, amount: 1, bump: 0.9, streaks: 0.9, wall: true });
  const tires = std({ map: TX.tireWallTexture(), roughness: 0.85, side: THREE.DoubleSide });
  const fence = std({ map: TX.fenceTexture(), transparent: true, depthWrite: false, metalness: 0.4, roughness: 0.6, side: THREE.DoubleSide });
  const W = [[0, 0.28], [-0.07, 0.36], [0, 0.45], [0, 0.5], [-0.07, 0.59], [0, 0.68]].map(([o, u]) => [o, u + 0.1]);
  const postM = [], dummy = new THREE.Object3D(), fpost = [];
  for (const side of [1, -1]) {
    const bar = side > 0 ? T.barL : T.barR, grav = side > 0 ? T.gravL : T.gravR;
    // Concrete along the straight, and everywhere in a city. The pits need no barrier of their own.
    const lane = (i) => side < 0 && T.pitOn[i] > 0 && lin(i) > P.from + 30 && lin(i) < P.to - 20, hard = (i) => !lane(i) && (street || (side > 0 && straight(i))), wall = (i) => hard(i) || lane(i);
    const soft = (i) => grav[i] > 0.5 && !wall(i);
    const armD = (i) => bar[i] + (soft(i) ? 1.15 : 0.12);
    group.add(shadowed(new THREE.Mesh(sweep(T, side, armD, W, (i) => !wall(i)), steel)));
    group.add(shadowed(new THREE.Mesh(sweep(T, side, (i) => bar[i], [[0, 0], [0, 1.12], [0.85, 1.12]].map(([o, u], q) => [o, u, q]), soft, { uv: 2.4 }), tires)));
    group.add(shadowed(new THREE.Mesh(sweep(T, side, (i) => bar[i], [[0, -0.2], [0, 1.0], [0.3, 1.0], [0.3, -0.2]], hard), concrete)));
    const fenceOn = (i) => hard(i) || soft(i);
    group.add(new THREE.Mesh(sweep(T, side, (i) => armD(i) + 0.75, [[0, 0.7, 0], [0, 3.5, 2.6], [-0.5, 3.95, 3.2]], fenceOn, { uv: 1.05 }), fence));
    for (let i = 0; i < T.n; i += 4) {
      const d = side * (armD(i) + 0.08), x = T.px[i] + T.tz[i] * d, z = T.pz[i] - T.tx[i] * d, y = T.visualHeight(i, d, x, z);
      if (!wall(i)) { dummy.position.set(x, y + 0.4, z); dummy.rotation.y = Math.atan2(T.tx[i], T.tz[i]); dummy.updateMatrix(); postM.push(dummy.matrix.clone()); }
      if (fenceOn(i)) { const e = side * (armD(i) + 0.8); dummy.position.set(T.px[i] + T.tz[i] * e, y + 1.75, T.pz[i] - T.tx[i] * e); dummy.updateMatrix(); fpost.push(dummy.matrix.clone()); }
    }
  }
  const inst = (g, m, list) => { const q = new THREE.InstancedMesh(g, m, list.length); list.forEach((x, i) => q.setMatrixAt(i, x)); q.frustumCulled = false; return shadowed(q); };
  group.add(inst(new THREE.BoxGeometry(0.1, 0.85, 0.12), std({ color: 0x6d7174, metalness: 0.5 }), postM));
  group.add(inst(new THREE.BoxGeometry(0.07, 3.6, 0.07), std({ color: 0x7c8286, metalness: 0.6 }), fpost));

  // Pit wall with its own fence
  const pw = T.pit.wallOffset, on = (i) => T.pitWall[i] === 1;
  group.add(shadowed(new THREE.Mesh(sweep(T, -1, () => pw, [[-0.2, -0.1], [-0.2, 1.05], [0.2, 1.05], [0.2, -0.1]], on), concrete)));
  group.add(new THREE.Mesh(sweep(T, -1, () => pw, [[0, 1, 0], [0, 2.4, 1.3]], on, { uv: 1.05 }), fence));

  // Sponsor boards: 12 m panels outside corners and along the straights
  const boards = [], tex = lookOf(track).fest ? TX.greetingTexture() : TX.boardTexture(), R = rng(31);
  for (let s = 0; s < T.L; s += 13) {
    const i = Math.floor(s / T.ds) % T.n;
    for (const side of [1, -1]) {
      const bar = side > 0 ? T.barL : T.barR, grav = side > 0 ? T.gravL : T.gravR;
      const st = street || straight(i), on = street || side > 0; // boards hang on the concrete or stand behind the steel
      if (side < 0 && T.pitOn[i]) continue;
      if (!(grav[i] > 0.5 || (side > 0 && straight(i))) && !(R() < (street ? 0.45 : 0.16))) continue;
      const d = side * (bar[i] + (st && on ? 0.02 - 0.06 : 1.45)), a = T.worldAt(s, d), b = T.worldAt((s + 12) % T.L, d);
      const j = Math.floor(((s + 12) % T.L) / T.ds) % T.n, h0 = T.visualHeight(i, d, a.x, a.z), h1 = T.visualHeight(j, d, b.x, b.z);
      const lo = st && on ? 0.08 : 0.82, hi = lo + (st && on ? 0.86 : 1.0), c = (R() * 8) | 0, u = (c % 4) / 4, v = c >= 4 ? 0 : 0.5;
      const g = new THREE.BufferGeometry(), fl = side > 0 ? 1 : 0;
      const U0 = fl ? u + 0.25 : u, U1 = fl ? u : u + 0.25;
      g.setAttribute('position', new THREE.Float32BufferAttribute([a.x, h0 + lo, a.z, b.x, h1 + lo, b.z, b.x, h1 + hi, b.z, a.x, h0 + hi, a.z], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([U1, v, U0, v, U0, v + 0.5, U1, v + 0.5].map((q) => q), 2));
      g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals(); boards.push(g);
    }
  }
  group.add(shadowed(new THREE.Mesh(mergeGeometries(boards), std({ map: tex, roughness: 0.55, side: THREE.DoubleSide }))));
}

/** Where the cars brake hard: from where to where, as points on the circuit. */
function zones(T) {
  const out = []; for (let i = 0; i < T.n; i++) { const v = T.lineV[i], q = (i + 25) % T.n; if (T.lineV[q] < v - 7 && T.lineV[mod(i - 25, T.n)] <= v + 0.3 && (!out.length || i - out.at(-1)[0] > 260)) out.push([i, i]); }
  for (const z of out) { let k = 0; while (k++ < 260 && T.lineV[(z[1] + 1) % T.n] < T.lineV[z[1] % T.n]) z[1]++; } return out;
}

function structures(track, group, ground, share) {
  const T = track, out = { stands: [], bangs: [] }, brake = zones(T), P = T.def.pit, [from, to] = T.def.straight, tex = TX.boardTexture();
  const grey = weathered(std({ color: 0x8f959a, roughness: 0.7 })), dark = std({ color: 0x25292d, roughness: 0.6 }), white = weathered(std({ color: 0xe3e2dc, roughness: 0.6 }), { amount: 0.6 });
  const metal = std({ color: 0x8b9196, metalness: 0.7, roughness: 0.4 });

  // Pit building and race control
  const V = { ...T.def.venue }; if (V.sign) V.sign = { ...V.sign, flag: flagTexture(V.sign.flag) }; const night = !!T.def.night, accent = V.accent ?? 0xb3261e, len = P.laneTo - P.laneFrom - (V.cut ?? 125), mid = (T.pit.laneFrom + T.pit.laneTo) / 2 + (V.shift ?? 20), D = -(T.pit.offset + 12.2);
  const pb = pitBuilding({ len, decks: V.decks ?? 1, accent, night }); place(pb, T, mid, D, 0); pb.updateMatrixWorld(true); {
    // The straight is not level. The building stands a little above the highest ground near each place.
    const N = Math.ceil(len / 10) + 2, v = new THREE.Vector3(), raw = [], z = (k) => (k / N - 0.5) * (len + 6); for (let k = 0; k <= N; k++) { let m = -9; for (const x of [-13, -9, -5, -1]) { v.set(x, 0, z(k)).applyMatrix4(pb.matrixWorld); m = Math.max(m, T.terrainHeight(v.x, v.z) - pb.position.y); } raw.push(m); }
    const at = (k) => raw[Math.max(0, Math.min(N, k))], top = raw.map((_, k) => Math.max(at(k - 1), at(k), at(k + 1))), sm = top.map((_, k) => { let s = 0; for (let j = -2; j <= 2; j++) s += top[Math.max(0, Math.min(N, k + j))]; return s / 5 + 0.02; });
    follow(pb, (q) => { const f = Math.max(0, Math.min(N - 1e-4, (q / (len + 6) + 0.5) * N)), i = Math.floor(f); return sm[i] + (sm[i + 1] - sm[i]) * (f - i); });
  }
  group.add(pb); out.pits = { s: mid, d: D, len, top: pb.userData.top };
  group.add(place(tower({ night, accent }), T, V.tower ?? 8, D - 7 - (V.decks > 1 ? 14 : 0)));

  // Grandstands
  const tents = []; let made = 0, stand = (s, side, L, rows, gap = 7, more = {}) => {
    const open = T.def.theme === 'sepang' && rows >= 13; // these get another kind of roof
    const i = Math.floor(mod(s, T.L) / T.ds) % T.n, g = grandstand({ L, rows, seats: V.seats, accent, share, night, seed: ++made, roof: open ? 'none' : V.roof ?? 'wing', ...more }), dep = g.userData.dep, bar = side > 0 ? T.barL[i] : T.barR[i]; if (open) for (const e of [-L / 3, 0, L / 3]) tents.push([s + e, side, gap + dep * 0.62]);
    place(g, T, s, side * (bar + gap), side > 0 ? 0 : Math.PI); if (more.lift) { const q = box(dep + 1.4, more.lift + 2, L + 0.6, dep / 2 - 0.2, -more.lift / 2 - 0.9, 0); g.add(shadowed(new THREE.Mesh(q, white))); g.position.y += more.lift; } group.add(g);
    const c = T.worldAt(mod(s, T.L), side * (bar + gap + dep / 2)); out.stands.push({ x: c.x, z: c.z, tx: Math.sin(c.yaw), tz: Math.cos(c.yaw), half: L / 2, size: clamp((L * rows) / 1000, 0.45, 1.1) }); for (let a = -L / 2; a <= L / 2; a += 10) ground.take(c.x + Math.sin(c.yaw) * a, c.z + Math.cos(c.yaw) * a, dep / 2 + 5);
    return g;
  };
  for (let s = from + 125; s < to - 204; s += 115) stand(s, 1, 104, 15);
  if (T.def.stands) for (const q of T.def.stands) stand(...q);
  if (tents.length) canopies(T, group, tents, metal);
  if (!T.def.stands || T.def.more) { // on the outside of the corners that cars brake hardest for
    const seen = (T.def.stands ?? []).map((q) => q[0]), most = seen.length + 5; for (const [a, e] of [...brake].sort((p, q) => (T.lineV[q[0]] - T.lineV[q[1] % T.n]) - (T.lineV[p[0]] - T.lineV[p[1] % T.n]))) {
      const side = -Math.sign(T.lineK[e % T.n]) || 1; if (seen.length >= most) break;
      for (const [s, L, rows] of [[e * T.ds + 14, 64, 12], [e * T.ds - 20, 56, 10], [e * T.ds - 60, 48, 9], [a * T.ds, 40, 8]]) { const l = T.linS(mod(s, T.L)); if ((l > from - 60 && l < to + 60) || seen.some((q) => Math.abs(T.linS(q - s)) < 150) || !ground.free(s, side, 10 + rows, L)) continue; stand(s, side, L, rows, 9); seen.push(s); break; }
    }
  }

  // Start gantry with the five-lamp panel
  const gan = new THREE.Group(), hw = T.hw[0], span = hw + 5;
  const truss = [box(0.45, 7.6, 0.45, span, 3.8, 0), box(0.45, 7.6, 0.45, -span, 3.8, 0)];
  for (const y of [6.7, 7.6]) for (const z of [-0.35, 0.35]) truss.push(box(span * 2, 0.12, 0.12, 0, y, z));
  for (let x = -span; x < span; x += 0.9) { const b = box(0.07, 1.25, 0.07, 0, 0, 0); b.rotateZ(0.75); b.translate(x + 0.45, 7.15, -0.35); truss.push(b); }
  gan.add(shadowed(new THREE.Mesh(mergeGeometries(truss), metal)));
  const sign = TX.nameTexture((V.sign?.text ?? T.name).toUpperCase(), V.sign), banner = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 1.2), std({ map: sign, roughness: 0.5 })); banner.material.userData.own = [sign];
  banner.position.set(0, 7.2, -0.45); banner.rotation.y = Math.PI; const rear = banner.clone(); rear.position.z = 0.45; rear.rotation.set(0, 0, 0); gan.add(banner, rear);
  const lampOff = std({ color: 0x1a0505, roughness: 0.4 });
  out.lamps = [];
  gan.add(new THREE.Mesh(box(5.4, 1.15, 0.25, 0, 5.85, -0.3), dark));
  for (let k = 0; k < 5; k++) {
    const col = [];
    for (const y of [5.6, 6.1]) { const m = new THREE.Mesh(new THREE.CircleGeometry(0.19, 20), lampOff.clone()); m.rotation.y = Math.PI; m.position.set(2 - k, y, -0.44); gan.add(m); col.push(m); }
    out.lamps.push(col);
  }
  place(gan, T, 5, 0); group.add(gan);

  // Footbridge over the fastest place that is not the main straight
  let bs = T.def.bridge; if (!bs) { let best = 0; for (let i = 0; i < T.n; i += 10) { const s = i * T.ds, l = T.linS(s); if ((l > from - 160 && l < to + 60) || Math.abs(T.k[i]) > 0.002 || T.grade[i] > 0.03 || T.lineV[i] <= best || !ground.free(s, 1, 6, 8) || !ground.free(s, -1, 6, 8)) continue; best = T.lineV[i]; bs = s; } bs ||= T.L / 2; }
  const bi = Math.floor(bs / T.ds), W = Math.max(T.barL[bi], T.barR[bi]) + 3, br = new THREE.Group(); for (const d of [W, -W]) { const c = T.worldAt(bs, d); ground.take(c.x, c.z, 6); }
  br.add(shadowed(new THREE.Mesh(mergeGeometries([box(W * 2, 0.5, 3, 0, 6.2, 0), box(1.2, 6.4, 3.4, W, 3.2, 0), box(1.2, 6.4, 3.4, -W, 3.2, 0), box(W * 2, 0.15, 0.15, 0, 7.6, 1.4), box(W * 2, 0.15, 0.15, 0, 7.6, -1.4)]), white)));
  for (const z of [-1.56, 1.56]) for (let k = -1; k <= 1; k++) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 1.3), std({ map: tex, roughness: 0.5 })), u = p.geometry.attributes.uv, c = (k + 1 + (z > 0 ? 3 : 0)) % 8;
    for (let q = 0; q < 4; q++) u.setXY(q, (c % 4) / 4 + u.getX(q) * 0.25, (c >= 4 ? 0 : 0.5) + u.getY(q) * 0.5);
    p.position.set(k * 8.2, 6.85, z); if (z < 0) p.rotation.y = Math.PI; br.add(p);
  }
  place(br, T, bs, 0); group.add(br);

  // Braking boards, marshal posts, floodlights
  const markTex = (n) => TX.canvas(128, 128, (g) => { g.fillStyle = '#f1f0ea'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#15181b'; g.font = '800 64px "Barlow Condensed","Arial Narrow",Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, 64, 68); });
  const mk = Object.fromEntries([50, 100, 150, 200].map((n) => [n, std({ map: markTex(n), side: THREE.DoubleSide, roughness: 0.6 })])); for (const m of Object.values(mk)) m.userData.own = [m.map];
  for (const [z, e] of brake) {
    const turn = Math.sign(T.lineK[e % T.n]), side = -turn || 1;
    for (const n of [150, 100, 50]) {
      if (e - z + 40 < n) continue;
      const i = mod(e - n, T.n), g = new THREE.Group(), m = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), mk[n]);
      m.position.y = 1.35; m.rotation.y = Math.PI; g.add(m, new THREE.Mesh(box(0.08, 1.3, 0.08, 0, 0.65, 0.04), dark));
      if (side < 0 && T.pitOn[i]) continue;
      group.add(place(g, T, i * T.ds, side * (T.hw[i] + 3.1)));
    }
  }
  const many = (g, m, list) => { if (!list.length) return null; const q = new THREE.InstancedMesh(g, m, list.length); list.forEach((x, k) => q.setMatrixAt(k, x)); q.frustumCulled = false; group.add(shadowed(q)); return q; }, spot = new THREE.Object3D(), at = (s, d, yaw = 0) => { place(spot, T, s, d, yaw); spot.updateMatrix(); return spot.matrix.clone(); }, paint = weathered(std({ vertexColors: true, roughness: 0.6 }), { size: 2.5, amount: 0.45, bump: 0.15, streaks: 0.35 }), posts = [], masts = [];
  for (let s = 180; s < T.L; s += 330) {
    const i = Math.floor(s / T.ds) % T.n, side = T.barL[i] > T.barR[i] ? -1 : 1, d = side * ((side > 0 ? T.barL[i] : T.barR[i]) + 4), c = T.worldAt(s, d); if ((side < 0 && T.pitOn[i]) || ground.taken.some(([x, z, r]) => (x - c.x) ** 2 + (z - c.z) ** 2 < r * r)) continue;
    posts.push(at(s, d, side > 0 ? 0 : Math.PI));
  }
  many(marshalPost(), paint, posts);
  if (!night) { for (let s = from + 25; s < to - 10; s += 95) masts.push(at(s, T.barL[0] + 26)); const [pole, glow] = mast(24); many(pole, paint, masts); const l = many(glow, std({ color: 0xffffff, roughness: 0.15, emissive: 0xfff4dc, emissiveIntensity: 0.55 }), masts); if (l) l.castShadow = false; }

  // Paddock trucks behind the garages
  const R = rng(4), cols = [0xb3261e, 0x22497a, 0x9aa3a8, 0x2b2f33, 0x2f6b4f, 0xd59b2d], lots = cols.map(() => []);
  for (let k = 0; k < Math.floor(len / 19); k++) lots[(R() * 6) | 0].push(at(mid - len / 2 + 6 + k * 19, D - 26 - (V.decks > 1 ? 6 : 0) - (k % 2) * 3, Math.PI / 2));
  lots.forEach((list, k) => many(truck(cols[k]), paint, list));
  out.setLights = (n) => out.lamps.forEach((col, k) => col.forEach((m) => { m.material.emissive.setRGB(k < n ? 1 : 0, 0, 0); m.material.emissiveIntensity = k < n ? 9 : 0; }));
  return out;
}

/** The roofs of Sepang: rows of pale tents like large leaves on tall masts, and a flower of them on the tower at the last corner. */
function canopies(T, group, list, metal) {
  const cloth = std({ color: 0xf1ead8, roughness: 0.75, side: THREE.DoubleSide, emissive: 0xf1ead8, emissiveIntensity: 0.1 }), o = new THREE.Object3D(), at = [], RAY = 9, RING = 64, p = [], ix = [];
  for (let r = 0; r <= RAY; r++) for (let a = 0; a <= RING; a++) { const t = r / RAY, th = (a / RING) * Math.PI * 2, wide = 18.6 * (1 + 0.1 * Math.cos(4 * th) - 0.035 * Math.abs(Math.sin(8 * th)) * t); p.push(Math.cos(th) * wide * t * 0.86, 7.2 * (1 - t) ** 1.7 - 1.5 * t * t + 1.7 * t ** 4 * Math.max(0, Math.cos(4 * th)), Math.sin(th) * wide * t); if (r && a) { const q = r * (RING + 1) + a; ix.push(q - RING - 2, q - RING - 1, q - 1, q - 1, q - RING - 1, q); } }
  const leaf = new THREE.BufferGeometry(); leaf.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); leaf.setIndex(ix); leaf.computeVertexNormals();
  for (const [s, side, out] of list) { const i = Math.floor(mod(s, T.L) / T.ds) % T.n; place(o, T, s, side * ((side > 0 ? T.barL[i] : T.barR[i]) + out)); o.updateMatrix(); at.push(o.matrix.clone()); }
  const roof = new THREE.InstancedMesh(leaf, cloth, at.length), mast = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.42, 25.5, 12).translate(0, 12.7, 0), metal, at.length), up = new THREE.Matrix4().makeTranslation(0, 17, 0); at.forEach((m, k) => { mast.setMatrixAt(k, m); roof.setMatrixAt(k, m.clone().multiply(up)); }); for (const m of [roof, mast]) { m.frustumCulled = false; group.add(shadowed(m)); }
  const tower = new THREE.Group(), petals = [], stem = [new THREE.CylinderGeometry(1.5, 2.2, 34, 20).translate(0, 17, 0), new THREE.CylinderGeometry(5.5, 5, 3.4, 28).translate(0, 21, 0)];
  for (let k = 0; k < 5; k++) { const g = new THREE.PlaneGeometry(1, 1, 14, 18), q = g.attributes.position; for (let i = 0; i < q.count; i++) { const v = q.getY(i) + 0.5, u = q.getX(i) * 2, w = 6.6 * Math.sin(Math.PI * Math.min(1, 0.07 + v * 0.86)) ** 0.85, r = 1 + v * 16.5; q.setXYZ(i, u * w * (1 + 0.05 * Math.sin(v * 22)), 34 + 8 * v - 11 * v ** 2.4 - 1.3 * u * u * (0.4 + v), r); } g.rotateY((k / 5) * Math.PI * 2); g.computeVertexNormals(); petals.push(g); }
  tower.add(shadowed(new THREE.Mesh(mergeGeometries(petals), cloth)), shadowed(new THREE.Mesh(mergeGeometries(stem), std({ color: 0xd9d6cc, roughness: 0.6 })))); group.add(place(tower, T, T.def.pit.from + 14, 35.5));
}

function treeKinds() {
  const R = rng(12), kinds = [];
  const card = (w, h, m, n) => { const g = new THREE.PlaneGeometry(w, h); g.applyMatrix4(m); const N = g.attributes.normal; for (let i = 0; i < 4; i++) N.setXYZ(i, n.x, n.y, n.z); return g; };
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), up = new THREE.Vector3(1, 1, 1);
  for (const [rx, ry, cy, count] of [[2.9, 2.7, 5.4, 34], [2.2, 3.5, 6.2, 32]]) {
    const cards = [];
    for (let k = 0; k < count; k++) {
      const a = k * 2.4 + R(), y = 1 - (2 * (k + 0.5)) / count, r = Math.sqrt(1 - y * y), sc = 0.66 + R() * 0.24;
      const n = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), p = new THREE.Vector3(n.x * rx * sc, cy + n.y * ry * sc, n.z * rx * sc);
      Q.setFromEuler(E.set((R() - 0.5) * 1.6, a + R() * 2, (R() - 0.5) * 1.2));
      const sz = 2.5 + R() * 1.1; n.y += 0.35; n.normalize(); cards.push(card(sz, sz, M.compose(p, Q, up), n));
    }
    const trunk = new THREE.CylinderGeometry(0.13, 0.27, cy, 7); trunk.translate(0, cy / 2, 0);
    kinds.push({ leaf: mergeGeometries(cards), trunk, height: cy + ry + 1.3, type: 'leaf' });
  }
  // Conifer: drooping boughs in close tiers, with steeper ones behind them to fill the gaps.
  const cards = [], H = 11, tiers = 17;
  for (let t = 0; t < tiers; t++) {
    const y = 1.1 + (t / tiers) * (H - 1.5), L = 2.75 * (1 - t / (tiers + 0.8)) * (0.86 + R() * 0.24), m = 6;
    for (let k = 0; k < m; k++) {
      const a = (k / m) * 6.283 + t * 0.62 + R() * 0.4, steep = k % 2, len = L * (steep ? 0.82 : 1), g = new THREE.PlaneGeometry(len * 1.05, len); g.translate(0, len / 2, 0); g.rotateX(Math.PI / 2 + (steep ? 0.85 : 0.3) + R() * 0.16); g.rotateY(a); g.translate(0, y + 0.3, 0);
      const N = g.attributes.normal, n = new THREE.Vector3(Math.sin(a), 1.1, Math.cos(a)).normalize(); for (let i = 0; i < 4; i++) N.setXYZ(i, n.x, n.y, n.z); cards.push(g);
    }
  }
  const tip = new THREE.PlaneGeometry(0.62, 1.7); tip.translate(0, H - 0.3, 0); cards.push(tip, tip.clone().rotateY(1.57));
  const trunk = new THREE.CylinderGeometry(0.06, 0.24, H, 7); trunk.translate(0, H / 2, 0);
  kinds.push({ leaf: mergeGeometries(cards), trunk, height: H + 1, type: 'needle' });
  // Palm: a leaning trunk and long leaves that hang down at their tips.
  const top = new THREE.Vector3(1.1, 8.2, 0), stem = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.12, 2.6, 0), new THREE.Vector3(0.5, 5.6, 0), top]), 10, 0.17, 7), fronds = [], S = 5;
  for (let k = 0; k < 17; k++) {
    const a = k * 2.4 + R() * 0.3, up = 0.95 - (k / 17) * 1.15, L = 3.4 + R() * 0.8, p = [], uv = [], nn = [], ix = [], dx = Math.sin(a), dz = Math.cos(a);
    for (let i = 0; i <= S; i++) { const t = i / S, r = L * (t - 0.2 * t * t), y = L * (up * t - 0.72 * t * t); for (const e of [-1, 1]) { p.push(top.x + dx * r + dz * e * 0.55, top.y + y - 0.1 * Math.abs(e), dz * r - dx * e * 0.55); uv.push(t, e > 0 ? 1 : 0); nn.push(dx * 0.35, 0.94, dz * 0.35); } if (i) { const q = i * 2; ix.push(q - 2, q, q - 1, q - 1, q, q + 1); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); fronds.push(g);
  }
  kinds.push({ leaf: mergeGeometries(fronds), trunk: stem, height: 11.6, type: 'palm' });
  return kinds;
}

// Real foliage is far duller than it looks: pull the greens towards olive.
const TONE = { needle: [0.8, [0.86, 0.92, 0.6]], leaf: [0.66, [0.8, 0.72, 0.56]], palm: [0.8, [0.85, 0.9, 0.55]], blossom: [0.95, [1, 0.84, 0.92]], autumn: [0.86, [1, 0.86, 0.7]] };
const GAIN = { needle: [1.7, 2.9], leaf: [1.3, 2.2], palm: [1.2, 2.0] }; // near and far
const LEAF = (kind, gain = 1, snow = false) => `diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.3, .6, .1))), diffuseColor.rgb, ${TONE[kind][0].toFixed(2)}) * vec3(${TONE[kind][1].map((v) => (v * gain).toFixed(3))});${snow ? ' diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.42, .47, .55), .72 * smoothstep(.25, .85, dot(normalize(vNormal), (viewMatrix * vec4(0., 1., 0., 0.)).xyz)));' : ''}`;

/** Small pictures of thin things fade away. This keeps as much of them as there is up close. */
const MASS = '{ vec2 mq = vMapUv * vec2(textureSize(map, 0)); diffuseColor.a *= 1. + .3 * max(0., .5 * log2(max(dot(dFdx(mq), dFdx(mq)), dot(dFdy(mq), dFdy(mq))))); }';

function forest(renderer, track, terrain, group, quality, mirror, ground, look) {
  const T = track.terrain, R = rng(2024), kinds = treeKinds(), dens = { low: 0.35, medium: 0.7, high: 1 }[quality] ?? 1, { mix, dense, snow = false, leaf } = look.trees, leaves = [leaf].flat(), hue = (i) => (i < 2 ? leaves[i % leaves.length] : '') || ''; // other leaf colors for the round and the tall trees
  const mapOf = (K, i) => (K.type === 'leaf' ? TX.leafTexture(hue(i)) : K.type === 'needle' ? TX.needleTexture() : TX.palmTexture()), tone = (K, i) => (K.type === 'leaf' && hue(i) ? hue(i) : K.type), all = mix[0] + mix[1] + mix[2] + mix[3], first = track.def.theme === 'forest';
  const bark = weathered(std({ color: 0x5a4c3e, roughness: 1 }), { kind: KIND.rock, size: 1.3, amount: 1, bump: 1.2, streaks: 0.6 });
  const lists = kinds.map(() => []), farLists = kinds.map(() => []);
  const dummy = new THREE.Object3D();
  const add = (list, x, y, z, s) => { dummy.position.set(x, y, z); dummy.rotation.set(0, R() * 6.28, 0); dummy.scale.set(s, s * (0.88 + R() * 0.3), s); dummy.updateMatrix(); list.push([dummy.matrix.clone(), leaf ? new THREE.Color().setHSL(0.06 + R() * 0.09, 0.12 + R() * 0.24, 0.62 + R() * 0.3) : new THREE.Color().setHSL(0.17 + R() * 0.13, 0.12 + R() * 0.24, 0.55 + R() * 0.34)]); };
  // Conifers grow in patches; the other kinds are mixed.
  const pick = (x, z) => { if (first) return fbm(x / 170 + 9, z / 170, 3) > 0.52 ? 2 : R() < 0.5 ? 0 : 1; let v = R() * all; for (let i = 0; i < 4; i++) if ((v -= mix[i]) < 0) return i; return 0; };
  const area = (T.nx * T.nz * T.cell * T.cell) / 1.69e6, cx = T.x0 + (T.nx * T.cell) / 2, cz = T.z0 + (T.nz * T.cell) / 2, wide = (T.nx * T.cell) / 1720, high = (T.nz * T.cell) / 980, line = track.land.form === 'peaks' ? 150 : Infinity; // no trees above the tree line
  if (dense) for (let k = 0; k < Math.min(60000, 26000 * area); k++) {
    const x = T.x0 + R() * T.nx * T.cell, z = T.z0 + R() * T.nz * T.cell, i = Math.floor((x - T.x0) / T.cell), j = Math.floor((z - T.z0) / T.cell), clear = T.clear[j * T.nx + i];
    if (clear === undefined || clear < 7 || ground.pits(x, z)) continue;
    const f = fbm(x / 115, z / 115, 3), want = (smooth(0.44, 0.6, f) * 0.62 + 0.03) * dense;
    if (R() > want * (clear > 60 ? 0.6 : 1) || (!first && (ground.clear(x, z, 2) < 7 || track.terrainHeight(x, z) > line))) continue;
    const near = clear < 75 && R() < dens;
    add((near ? lists : farLists)[pick(x, z)], x, track.terrainHeight(x, z) - 0.1, z, 0.75 + R() * 0.75);
  }
  for (let k = 0; k < 22000 * dens * Math.min(1, dense); k++) {
    const a = R() * 6.283, r = 500 + R() ** 0.8 * 1700, x = cx + Math.cos(a) * r * 1.25 * wide, z = cz + Math.sin(a) * r * high;
    if (x > T.x0 + 20 && x < T.x0 + T.nx * T.cell - 20 && z > T.z0 + 20 && z < T.z0 + T.nz * T.cell - 20) continue;
    if (fbm(x / 300, z / 300, 3) < 0.5) continue; const y = terrain.userData.height(x, z); if (y < ground.sea + 1.5 || y > line) continue;
    add(farLists[pick(x, z)], x, y - 0.6, z, 1 + R() * 0.9);
  }
  let bush = null;
  kinds.forEach((K, i) => {
    if (!mix[i] && i) return; const leafMat = std({ map: mapOf(K, i), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.9, envMapIntensity: 0.75 });
    leafMat.alphaToCoverage = true;
    // Foliage: always light the card by its outward normal, and let some sun through.
    leafMat.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;').replace('#include <alphatest_fragment>', `${MASS}\n#include <alphatest_fragment>\n${LEAF(tone(K, i), GAIN[K.type][0], snow)}`)
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor *= .2; material.specularF90 *= .2;').replace('#include <lights_fragment_end>', THIN(K.type === 'needle' ? 0.5 : 0.2)).replace('#include <opaque_fragment>', 'outgoingLight += diffuseColor.rgb * .05;\n#include <opaque_fragment>');
    };
    leafMat.customProgramCacheKey = () => `leaf-${tone(K, i)}-${snow}`; if (!i) bush = { leaf: K.leaf, material: leafMat }; if (!mix[i]) return;
    const list = lists[i], leaf = new THREE.InstancedMesh(K.leaf, leafMat, list.length), trunk = new THREE.InstancedMesh(K.trunk, bark, list.length);
    list.forEach(([m, c], q) => { leaf.setMatrixAt(q, m); leaf.setColorAt(q, c); trunk.setMatrixAt(q, m); });
    leaf.frustumCulled = trunk.frustumCulled = false; group.add(shadowed(leaf, true, quality !== 'low'), shadowed(trunk, true, quality !== 'low')); mirror.hide.push(leaf, trunk);

    // Distant trees are pictures of the near ones.
    const size = 256, rt = new THREE.WebGLRenderTarget(size, size, { colorSpace: THREE.SRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), sc = new THREE.Scene(), w = K.height * 0.5;
    const cam = new THREE.OrthographicCamera(-w, w, K.height, 0, -20, 20);
    const flat = new THREE.MeshLambertMaterial({ map: mapOf(K, i), alphaTest: 0.4, side: THREE.DoubleSide }), sunL = new THREE.DirectionalLight(0xffffff, 1.7); sunL.position.set(0.6, 1, 0.8);
    sc.add(new THREE.Mesh(K.leaf, flat), new THREE.Mesh(K.trunk, new THREE.MeshLambertMaterial({ color: 0x4b3f33 })), sunL, new THREE.HemisphereLight(0xcfe0ff, 0x3a3f22, 1.4));
    const old = renderer.getClearAlpha(), oc = renderer.getClearColor(new THREE.Color()), tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(rt); renderer.setClearColor(0x2c3a1c, 0); renderer.clear(); renderer.render(sc, cam); renderer.setRenderTarget(null); renderer.setClearColor(oc, old); renderer.toneMapping = tm;
    const q1 = new THREE.PlaneGeometry(w * 2, K.height); q1.translate(0, K.height / 2, 0); const imp = mergeGeometries([q1, q1.clone().rotateY(Math.PI / 2)]);
    const N = imp.attributes.normal; for (let v = 0; v < N.count; v++) N.setXYZ(v, 0, 1, 0);
    const fl = farLists[i], far = new THREE.InstancedMesh(imp, new THREE.MeshLambertMaterial({ map: rt.texture, alphaTest: 0.35, side: THREE.DoubleSide }), fl.length);
    far.material.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;').replace('#include <alphatest_fragment>', `#include <alphatest_fragment>\n${LEAF(tone(K, i), GAIN[K.type][1], snow)}`).replace('#include <lights_fragment_end>', THIN(0.35)); }; far.material.customProgramCacheKey = () => `far-${tone(K, i)}-${snow}`; far.material.userData.own = [rt];
    fl.forEach(([m, c], q) => { far.setMatrixAt(q, m); far.setColorAt(q, c); }); far.frustumCulled = false; group.add(far);
    // Car paint reflects pictures of the near trees too: far cheaper, and no one can tell in a curved panel.
    const twin = new THREE.InstancedMesh(imp, far.material, list.length); list.forEach(([m, c], q) => { twin.setMatrixAt(q, m); twin.setColorAt(q, c); }); twin.frustumCulled = false; twin.visible = false; group.add(twin); mirror.show.push(twin);
  });
  return bush;
}

function verge(track, group, quality, tint) {
  if (quality === 'low' || !tint) return [];
  const R = rng(88), per = quality === 'high' ? 3400 : 1700, chunk = 90, list = [];
  const g = new THREE.BufferGeometry(), p = [], c = [], n = [];
  for (let b = 0; b < 6; b++) {
    const a = b * 1.05, x = Math.cos(a) * 0.07 * (b % 3), z = Math.sin(a) * 0.07 * (b % 3), w = 0.014, h = 0.7 + (b % 3) * 0.15, lx = Math.cos(a * 2.3) * 0.09, lz = Math.sin(a * 2.3) * 0.09, cx = Math.cos(a) * w, cz = Math.sin(a) * w;
    p.push(x - cx, 0, z - cz, x + cx, 0, z + cz, x + lx, h, z + lz); n.push(0, 1, 0, 0, 1, 0, 0, 1, 0); c.push(0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1.25, 1.25, 1.0);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;').replace('#include <lights_fragment_end>', THIN(1.1)); };
  const dummy = new THREE.Object3D(), col = new THREE.Color();
  for (let s0 = 0; s0 < track.L; s0 += chunk) {
    const m = new THREE.InstancedMesh(g, mat, per); let k = 0, guard = 0;
    while (k < per && guard++ < per * 4) {
      const s = s0 + R() * chunk, i = Math.floor(mod(s, track.L) / track.ds) % track.n, side = R() < 0.5 ? 1 : -1, hw = track.hw[i], bar = side > 0 ? track.barL[i] : track.barR[i];
      const gr = (side > 0 ? track.gravL[i] : track.gravR[i]) > 0.5, a = gr ? bar + 0.2 : hw + 0.35 + ((side > 0 ? track.curbL[i] : track.curbR[i]) > 0.5 ? 1.1 : 0);
      if (side < 0 && track.pitOn[i]) continue;
      const u = R() ** 1.5, d = side * (a + u * (bar + 5 - a)), x = track.px[i] + track.tz[i] * d, z = track.pz[i] - track.tx[i] * d;
      const h = (0.07 + 0.09 * R()) * (Math.abs(d) > bar - 0.4 ? 2.6 : 1);
      dummy.position.set(x, track.visualHeight(i, d, x, z) - 0.01, z); dummy.rotation.y = R() * 6.28; dummy.scale.set(1.3, h, 1.3); dummy.updateMatrix(); m.setMatrixAt(k, dummy.matrix);
      m.setColorAt(k++, col.setRGB(tint[0] + R() * 0.05, tint[1] + R() * 0.04, tint[2] + R() * 0.014));
    }
    m.count = k; m.receiveShadow = true; m.frustumCulled = false; m.visible = false;
    const w = track.worldAt(mod(s0 + chunk / 2, track.L), 0); m.userData.c = new THREE.Vector3(w.x, w.y, w.z); group.add(m); list.push(m);
  }
  return list;
}

/** The lights of the city on the water: one picture all around from the middle of the bay, blurred the way small waves do. */
function mirrorCity(renderer, scene, what, water) {
  const rt = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType }), cam = new THREE.CubeCamera(1, 4000, rt), S = new THREE.Scene(), home = what.parent; cam.position.set(40, 4, 330); S.background = new THREE.Color(0.012, 0.012, 0.02); S.add(what, cam); const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping; cam.update(renderer, S); renderer.toneMapping = tm; home.add(what);
  const pm = new THREE.PMREMGenerator(renderer), env = pm.fromCubemap(rt.texture); pm.dispose(); rt.dispose(); if (water.material.envMap) { const was = water.material.userData.own.find((q) => q.texture === water.material.envMap); was?.dispose(); } water.material.envMap = env.texture; water.material.envMapIntensity = 1.35; water.material.userData.own.push(env);
}

export function buildWorld(renderer, scene, track, noise, quality) {
  const group = new THREE.Group(), look = lookOf(track), share = { low: 0.5, medium: 0.8, high: 1 }[quality] ?? 1; scene.add(group);
  let ribbon = buildRibbon(track, noise); const terrain = buildTerrain(track, noise), ground = new Ground(track);
  group.add(ribbon, terrain);
  barriers(track, group);
  const out = structures(track, group, ground, { low: 0.45, medium: 0.8, high: 1 }[quality] ?? 1); let turn = null;
  out.mirror = { hide: [], show: [] };
  const water = track.def.sea ? sea(track, group, noise, track.def.theme) : null, bay = track.def.theme === 'marina' ? marina(track, ground, group, out) : null; if (bay) { mirrorCity(renderer, scene, bay.mirror, water); needFronts().then(() => group.parent && mirrorCity(renderer, scene, bay.mirror, water)); } if (track.def.theme === 'sepang') sepang(track, ground, group, out);
  if (look.city) city(ground, group, share, !!track.def.night); if (look.turbines) turn = turbines(ground, group, look.turbines); if (look.fest) turn = festive(track, ground, group, (p) => out.bangs.push(p));
  if (look.rocks) rocks(ground, group, look.rocks, share); if (look.cactus) cacti(ground, group, look.cactus * share);
  const bush = forest(renderer, track, terrain, group, quality, out.mirror, ground, look); if (look.shrubs) shrubs(ground, group, Math.round(look.shrubs * share), bush, track.def.theme);
  const chunks = verge(track, group, quality, look.tufts); out.mirror.hide.push(...chunks);
  out.update = (cam, t) => { CROWD.uT.value = t % 3600; for (const m of chunks) m.visible = m.userData.c.distanceToSquared(cam) < 150 * 150; turn?.(t); bay?.move(t); };
  out.group = group; Object.defineProperty(out, 'ribbon', { get: () => ribbon });
  out.setWet = () => { group.remove(ribbon); ribbon.geometry.dispose(); ribbon.material.dispose(); ribbon = buildRibbon(track, noise); group.add(ribbon); };
  /** Make room for another map. Pictures that all maps share stay. */
  out.dispose = () => { group.removeFromParent(); group.traverse((o) => { o.geometry?.dispose(); if (o.isInstancedMesh) o.dispose(); for (const m of [o.material].flat()) if (m) { m.userData.own?.forEach((x) => x.dispose()); m.dispose(); } }); };
  return out;
}
