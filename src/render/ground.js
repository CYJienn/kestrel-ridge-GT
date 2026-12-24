import * as THREE from 'three';

const mod = (a, n) => ((a % n) + n) % n;

const SHADE = /* glsl */ `
  uniform sampler2D uNoise; uniform float uLen, uWet, uPitWall;
  varying vec3 vW;
  #ifdef TRACK
  varying vec4 vA, vB; varying vec2 vC;
  #endif
  float gRough = .95; vec3 gBump = vec3(0.); float gSpec = 1.;
  vec4 N(vec2 p){ return texture2D(uNoise, p); }
  float band(float x, float a, float b, float w){ return smoothstep(a - w, a + w, x) * (1. - smoothstep(b - w, b + w, x)); }
  vec3 grass(vec2 p){
    vec4 a = N(p * .0131), b = N(p * .083), c = N(p * .71);
    vec3 g = mix(vec3(.045, .078, .016), vec3(.105, .135, .036), clamp(a.g * 1.5 - .35, 0., 1.));
    g = mix(g, vec3(.17, .15, .06), smoothstep(.6, .86, b.g * .6 + a.g * .55) * .55);
    g *= .62 + .55 * c.r + .28 * (b.r - .5);
    gBump = vec3(c.r - .5, 0., N(p * .71 + .37).r - .5) * .75; gRough = .96; gSpec = .35;
    return g;
  }
  vec3 tarmac(vec2 p, float tone){
    vec4 a = N(p * .017), b = N(p * .19), c = N(p * 1.9);
    vec3 g = vec3(.074, .0755, .079) * tone * (.82 + .3 * a.g) * (.86 + .24 * b.r);
    g *= .74 + .52 * c.b; gRough = .9 - .1 * c.b;
    gBump = vec3(c.b - N(p * 1.9 + vec2(.004, 0.)).b, 0., c.b - N(p * 1.9 + vec2(0., .004)).b) * .9 + vec3(c.r - .5, 0., b.r - .5) * .1;
    gSpec = .8;
    return g;
  }
  vec3 ground(){
    vec2 p = vW.xz;
  #ifndef TRACK
    return grass(p);
  #else
    float d = vA.x, s = vA.y, hw = vA.z, off = d - vA.w, ad = abs(d), past = ad - hw, w = max(fwidth(d), .004) * .75;
    float curb = step(.5, vB.x), grav = step(.5, vB.y), damp = vB.z;
    vec3 col;
    float pit = vC.y > .5 && d < 0. ? band(d - vC.x, -10.5, 4.2, w) : 0.;
    if (past > -w) {
      col = grass(p);
      // Worn verge beside the tarmac
      col = mix(col, vec3(.13, .105, .062) * (.7 + .6 * N(p * .9).r), (1. - smoothstep(.1, 1.7, past + N(p * .21).g * 1.4 - .4)) * .72);
      if (grav > .5) {
        vec4 q = N(p * .92), r = N(p * .06);
        vec3 gr = mix(vec3(.3, .25, .17), vec3(.44, .385, .285), q.b) * (.72 + .5 * r.g) * (.78 + .4 * N(p * 2.7).b);
        vec3 gb = gBump; float t = smoothstep(3.4 - w, 3.4 + w, past);
        col = mix(tarmac(p, 1.22), gr, t); if (t > .5) { gBump = vec3(q.b - N(p * .92 + vec2(.006, 0.)).b, 0., q.b - N(p * .92 + vec2(0., .006)).b) * 2.6; gRough = 1.; gSpec = .3; }
      }
    }
    if (pit > 0. && past > -w) {
      float pd = d - vC.x; vec3 t = tarmac(p, 1.12);
      t = mix(t, vec3(.62), max(band(abs(pd), 2.35, 2.5, w), 0.) * .85);
      float cell = mod(s + 6., 26.), box = max(band(abs(cell - 13.), 3.6, 3.78, .03), 0.) * band(pd, -7.6, -3.4, w);
      t = mix(t, vec3(.75, .6, .1), box * .9);
      t = mix(t, vec3(.35), smoothstep(-8.2, -8.6, pd) * .55);
      col = mix(col, t, pit);
    }
    if (past < w) {
      vec3 t = tarmac(p, 1.);
      // Paving joints and repaired patches
      float seam = band(abs(d + .3 * sin(s * .004)), 0., .035, w);
      t *= 1. - .3 * seam; float cellS = floor(s / 61.), h = fract(sin(cellS * 91.7) * 437.);
      if (h > .72) t *= mix(1., .82, band(fract(s / 61.), .2, .2 + h * .5, .002) * band(d * sign(h - .86), .4, hw - .6, w));
      // Rubber laid on the racing line, heavier in braking zones
      float streak = .55 + .75 * N(vec2(d * .21, s * .004)).a;
      float rub = exp(-off * off / 3.6) * streak * (.62 + .5 * vB.w);
      float twin = (exp(-pow(abs(off) - .8, 2.) / .06)) * vB.w * N(vec2(d * .4, s * .011)).a * 1.1;
      t *= 1. - clamp(rub * .5 + twin * .36, 0., .74); gRough -= .2 * rub;
      // Marbles off line
      float mb = smoothstep(3., 5.4, abs(off)) * smoothstep(.72, .92, N(p * 1.1).r + .2 * N(p * .3).g);
      t = mix(t, vec3(.02), mb * .35);
      // Painted edge lines
      float line = band(ad, hw - .17, hw - .02, w) * (.72 + .3 * N(p * .8).r);
      t = mix(t, vec3(.62), line);
      // Start line and grid slots
      float se = s > uLen * .5 ? s - uLen : s;
      if (abs(se) < 160.) {
        float ck = step(.5, fract(d / .8)) == step(.5, fract(se / .8)) ? 1. : 0.;
        t = mix(t, vec3(mix(.02, .7, ck)), band(se, -.8, .8, .02) * .92);
        float r = -6.4 - se; if (r > 0. && r < 136.) {
          float g = floor(r / 8.5), f = r - g * 8.5, side = mod(g, 2.) > .5 ? -2.9 : 2.9, x = abs(d - side);
          float m = max(band(f, 0., .13, .015) * step(x, 1.25), band(x, 1.17, 1.3, w) * step(f, 1.1));
          t = mix(t, vec3(.66), m * .88);
        }
      }
      col = past > -w && curb < .5 && pit < .5 ? mix(t, col, smoothstep(-w, w, past)) : t;
    }
    if (curb > .5 && past > -w) {
      float on = band(past, 0., 1.25, w), st = smoothstep(.5 - .02, .5 + .02, abs(fract(s / 3.) - .5) * 2.);
      vec3 c = mix(vec3(.42, .022, .018), vec3(.62, .61, .58), st) * (.7 + .4 * N(p * .37).g);
      c *= 1. - .5 * exp(-past * 3.2) * .8; float rib = sin(s * 9.);
      col = mix(col, c, on); if (on > .5) { gBump = vec3(0.); gRough = .62; gSpec = .8; col *= .86 + .14 * rib; }
    }
    if (damp > .01 && (past < 0. || pit > .5)) {
      float wet = smoothstep(.15, .8, damp + (N(p * .16).g - .5) * .5);
      col *= mix(1., .46, wet); gRough = mix(gRough, .13, wet); gBump *= 1. - .88 * wet; gSpec = 1.;
    }
    return col;
  #endif
  }`;

export function groundMaterial(noise, track, isTrack) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  m.defines = { ...m.defines, ...(isTrack ? { TRACK: 1 } : {}) };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uNoise: { value: noise }, uLen: { value: track.L }, uWet: { value: track.wet }, uPitWall: { value: track.pit.wallOffset } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW;\n${isTrack ? 'attribute vec4 aA, aB; attribute vec2 aC; varying vec4 vA, vB; varying vec2 vC;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.)).xyz;${isTrack ? 'vA = aA; vB = aB; vC = aC;' : ''}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${SHADE}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = clamp(ground(), 0., 1.);')
      .replace('#include <opaque_fragment>', 'outgoingLight = clamp(outgoingLight, vec3(0.), vec3(16.));\n#include <opaque_fragment>')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gRough, .05, 1.);')
      .replace('#include <normal_fragment_maps>', `float bf = 1. / (1. + length(vViewPosition) * .045);
        normal = normalize(normal + (viewMatrix * vec4(gBump * bf, 0.)).xyz);`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor *= gSpec;');
  };
  m.customProgramCacheKey = () => (isTrack ? 'ground-track' : 'ground-wild');
  return m;
}

/** Road, curbs, run-off and verges as one ribbon following the circuit. */
export function buildRibbon(track, noise) {
  const step = 2, rows = Math.floor(track.n / step), cols = 19;
  const pos = new Float32Array((rows + 1) * cols * 3), A = new Float32Array((rows + 1) * cols * 4), B = new Float32Array((rows + 1) * cols * 4), C = new Float32Array((rows + 1) * cols * 2);
  const idx = [];
  // Braking intensity from the speed profile drives the rubber marks.
  const brk = new Float32Array(track.n);
  for (let i = 0; i < track.n; i++) {
    const a = track.lineV[i], b = track.lineV[(i + 6) % track.n];
    brk[i] = Math.min(1, Math.max(0, (a * a - b * b) / (2 * 6) / 13));
  }
  for (let r = 0; r <= rows; r++) {
    const i = mod(r * step, track.n), hw = track.hw[i], bl = track.barL[i], br = track.barR[i];
    const side = (b) => [hw, hw + 0.9, hw + 1.25, hw + 1.3, hw + 3.4, (hw + 3.4 + b) / 2, b, b + 3.5];
    const L = side(bl), Rr = side(br);
    const ds = [...Rr.map((v) => -v).reverse(), -hw / 2, 0, hw / 2, ...L];
    const lx = track.tz[i], lz = -track.tx[i];
    const s = r === rows ? track.L : i * track.ds;
    for (let c = 0; c < cols; c++) {
      const q = r * cols + c, d = ds[c], x = track.px[i] + lx * d, z = track.pz[i] + lz * d;
      pos[q * 3] = x; pos[q * 3 + 1] = track.visualHeight(i, d, x, z); pos[q * 3 + 2] = z;
      A.set([d, s, hw, track.lineN[i]], q * 4);
      B.set([d > 0 ? track.curbL[i] : track.curbR[i], d > 0 ? track.gravL[i] : track.gravR[i], track.wet ? track.dampAt(s, d) : 0, brk[i]], q * 4);
      C.set([track.pitD[i], track.pitOn[i]], q * 2);
      if (r < rows && c < cols - 1) { const a = q, b = q + 1, e = q + cols, f = e + 1; idx.push(a, e, b, b, e, f); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aA', new THREE.BufferAttribute(A, 4));
  g.setAttribute('aB', new THREE.BufferAttribute(B, 4)); g.setAttribute('aC', new THREE.BufferAttribute(C, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, groundMaterial(noise, track, true));
  m.receiveShadow = true; m.frustumCulled = false;
  return m;
}

export function buildTerrain(track, noise) {
  const T = track.terrain, group = new THREE.Group(), mat = groundMaterial(noise, track, false);
  const near = new THREE.BufferGeometry(), pos = new Float32Array(T.nx * T.nz * 3), idx = [], o = { i: 0, f: 0, s: 0, d: 0 };
  T.clear = new Float32Array(T.nx * T.nz); // metres beyond the barrier; used to place trees
  for (let j = 0; j < T.nz; j++) for (let i = 0; i < T.nx; i++) {
    const q = j * T.nx + i, x = T.x0 + i * T.cell, z = T.z0 + j * T.cell;
    let y = T.h[q], clear = T.dist[q] - 14;
    if (T.dist[q] < 60) {
      track.project(x, z, -1, o);
      clear = Math.abs(o.d) - (o.d > 0 ? track.barL[o.i] : track.barR[o.i]);
      if (clear < 1) y -= clear < -5 ? 2.2 : 0.55;
    }
    T.clear[q] = clear;
    pos[q * 3] = x; pos[q * 3 + 1] = y; pos[q * 3 + 2] = z;
    if (i < T.nx - 1 && j < T.nz - 1) idx.push(q, q + T.nx, q + 1, q + 1, q + T.nx, q + T.nx + 1);
  }
  near.setAttribute('position', new THREE.BufferAttribute(pos, 3)); near.setIndex(idx); near.computeVertexNormals();
  const a = new THREE.Mesh(near, mat); a.receiveShadow = true; group.add(a);

  const M = 110, far = new THREE.BufferGeometry(), fp = new Float32Array(M * M * 3), fi = [];
  const cx = T.x0 + (T.nx * T.cell) / 2, cz = T.z0 + (T.nz * T.cell) / 2, hx = (T.nx * T.cell) / 2, hz = (T.nz * T.cell) / 2;
  const warp = (u, h) => { const t = u * 2 - 1, e = Math.abs(t); return Math.sign(t) * (e < 0.5 ? e * 2 * h : h + ((e - 0.5) * 2) ** 1.7 * 4200); };
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const q = j * M + i, x = cx + warp(i / (M - 1), hx), z = cz + warp(j / (M - 1), hz);
    const inside = Math.abs(x - cx) < hx - 26 && Math.abs(z - cz) < hz - 26;
    fp[q * 3] = x; fp[q * 3 + 1] = inside ? -30 : track.wildHeight(x, z).h; fp[q * 3 + 2] = z;
    if (i < M - 1 && j < M - 1) fi.push(q, q + M, q + 1, q + 1, q + M, q + M + 1);
  }
  far.setAttribute('position', new THREE.BufferAttribute(fp, 3)); far.setIndex(fi); far.computeVertexNormals();
  group.add(new THREE.Mesh(far, mat));
  // Height of the coarse mesh itself, so distant trees sit on it.
  const unwarp = (a, h) => { const e = Math.abs(a); return (Math.sign(a) * (e <= h ? e / (2 * h) : 0.5 + ((e - h) / 4200) ** (1 / 1.7) / 2) + 1) / 2; };
  group.userData.height = (x, z) => {
    const u = Math.min(M - 1.001, Math.max(0, unwarp(x - cx, hx) * (M - 1))), v = Math.min(M - 1.001, Math.max(0, unwarp(z - cz, hz) * (M - 1)));
    const i = u | 0, j = v | 0, a = u - i, b = v - j, H = (p, q) => fp[(q * M + p) * 3 + 1];
    return (H(i, j) * (1 - a) + H(i + 1, j) * a) * (1 - b) + (H(i, j + 1) * (1 - a) + H(i + 1, j + 1) * a) * b;
  };
  return group;
}
