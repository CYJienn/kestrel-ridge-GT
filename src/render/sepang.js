// What makes Sepang look Malaysian: the flag on the bank outside the first corner with the name of the country above it, and flags all around.
import * as THREE from 'three';
import { Kit, shadowed } from './venue.js';
import { flags, flagTexture, word, painted, bands } from './flags.js';

const mod = (a, n) => ((a % n) + n) % n, std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.95, ...o });

export function sepang(T, ground, group, out) {
  const at = (s, d, up = 0, yaw = 0.6) => { const p = T.worldAt(mod(s, T.L), d), i = Math.round(mod(s, T.L) / T.ds) % T.n; return [p.x, T.visualHeight(i, d, p.x, p.z) + up, p.z, p.yaw + yaw]; };
  // A grass bank with a flag of 34 metres painted on it, as beside the real first corner
  const S = 652, base = T.barL[Math.round(S / T.ds)] + 4.5, H = 8.4, deep = 19, W = 34, wide = 58, bank = new THREE.Group(), slope = (w, lift) => { const g = new THREE.PlaneGeometry(w, 1, 24, 12), p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) { const v = uv.getY(i), z = p.getX(i); p.setXYZ(i, v * deep, H * Math.sin(v * 1.35) / Math.sin(1.35) + lift + 0.12 * Math.sin(z * 0.45) * Math.sin(v * 7), z); } g.computeVertexNormals(); if (g.attributes.normal.getY(0) < 0) { g.index.array.reverse(); g.computeVertexNormals(); } return g; };
  bank.add(shadowed(new THREE.Mesh(slope(wide, -0.05), std({ color: 0x35591c, side: THREE.DoubleSide })))); const flag = new THREE.Mesh(slope(W, 0.07), std({ map: flagTexture('my'), side: THREE.DoubleSide, color: 0xd6d6d6 })); flag.receiveShadow = true; bank.add(flag);
  const K = new Kit(); for (const e of [-1, 1]) K.slab([[0, -1.5], ...Array.from({ length: 9 }, (_, k) => [(k / 8) * deep, (H * Math.sin((k / 8) * 1.35)) / Math.sin(1.35)]), [deep + 6, H], [deep + 6, -1.5]], 0.3, e * (wide / 2), 0x35591c); K.box(6.5, 0.4, wide, deep + 3.1, H - 0.15, 0, 0x8d8c86).box(0.4, H + 1.5, wide, deep + 6.2, H / 2 - 0.8, 0, 0x7d7c76); bank.add(K.mesh());
  const name = word('MALAYSIA', 3.3, { color: '#ffffff', side: '#7a858c', deep: 0.45 }); name.position.set(deep + 1, H, 0); name.rotation.y = -Math.PI / 2; bank.add(name); const c = at(S, base, 0, 0); bank.position.set(c[0], c[1], c[2]); bank.rotation.y = c[3]; group.add(bank); for (let k = -wide / 2; k <= wide / 2; k += 9) { const q = T.worldAt(S, base + deep / 2); ground.take(q.x + Math.sin(q.yaw) * k, q.z + Math.cos(q.yaw) * k, 15); }
  // The run-off before it is painted in the colors of the flag.
  const i = Math.round(640 / T.ds); painted(T, group, bands('MALAYSIA', [['#c8102e', 0, 0.2], ['#f3f3ee', 0.2, 0.32], ['#10206e', 0.32, 0.8], ['#ffcc00', 0.8, 0.9], ['#f3f3ee', 0.9, 1]]), 612, 668, T.hw[i] + 3.6, T.hw[i] + 11);
  for (const [s, d, r] of [[548, -26, 20], [575, -26, 20], [598, -22, 16]]) { const q = T.worldAt(s, d); ground.take(q.x, q.z, r); } // nothing in front of the view
  // One tall pole beside the bank, and rows of flags on the pit building, at the start and at the last corner
  flags(group, 'my', [at(S - 44, base + 12), at(S + 46, base + 12)], { h: 27, w: 10 }); const P = out.pits, row = []; for (let s = P.s - P.len / 2 + 5; s < P.s + P.len / 2; s += 26) { const q = at(s, P.d - 6); q[1] += P.top; row.push(q); } flags(group, 'my', row, { h: 7.5, w: 4 });
  const by = []; for (const [s, side, n, gap] of [[526, 1, 6, 3], [800, -1, 3, 4], [1560, 1, 4, 4], [2540, 1, 4, 4], [3130, -1, 4, 4], [4080, 1, 5, 4], [5085, -1, 5, 4]]) for (let k = 0; k < n; k++) { const a = s + k * 8, j = Math.floor(mod(a, T.L) / T.ds) % T.n, q = at(a, side * ((side > 0 ? T.barL[j] : T.barR[j]) + gap)); by.push(q); ground.take(q[0], q[2], 1.5); } flags(group, 'my', by, { h: 10, w: 4 });
}
