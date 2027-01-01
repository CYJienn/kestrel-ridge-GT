import * as THREE from 'three';
import { lookOf } from './themes.js';
import { WATER, WATER_GLSL, MIRROR_GLSL } from './water.js';
import { SURF, SURF_GLSL, KIND, lite } from './surface.js';

const mod = (a, n) => ((a % n) + n) % n;

const SHADE = /* glsl */ `
  uniform sampler2D uNoise, uFine, uMacro; uniform float uLen, uWet, uPitWall;
  ${WATER_GLSL}
  ${MIRROR_GLSL}
  ${SURF_GLSL}
  varying vec3 vW; varying float vUp; uniform vec3 uLand[9], uCurb[2]; uniform vec4 uLook; uniform float uSea, uSun; uniform vec3 uBase;
  #ifdef TRACK
  varying vec4 vA, vB; varying vec2 vC;
  #endif
  float gRough = .95; vec3 gBump = vec3(0.), gGlow = vec3(0.); float gSpec = 1., gFilm = 0., gPool = 0., gH = .5, gStain = .5;
  vec4 N(vec2 p){ return texture2D(uNoise, p); }
  float band(float x, float a, float b, float w){ return smoothstep(a - w, a + w, x) * (1. - smoothstep(b - w, b + w, x)); }
  /** Clouds drift over the land and take the sun away here and there. */
  float clouds(vec2 p){ vec2 q = p * .00085 + uClock * vec2(.0011, .0004); float c = N(q).g * .7 + N(q * 2.7 + .3).g * .3; return mix(1., .32 + .68 * smoothstep(.62, .47, c), uSun); }
  void bump(float k){ gBump = vec3(sN.x, 0., -sN.y) * k; }
  vec3 grass(vec2 p){
    vec4 a = N(p * .0131), b = N(p * .083), c = N(p * .71);
    vec3 g = mix(uLand[0], uLand[1], clamp(a.g * 1.5 - .35, 0., 1.));
    g = mix(g, uLand[2], smoothstep(.6, .86, b.g * .6 + a.g * .55) * .55);
    #ifndef TRACK
    if (uLook.z > .5 && uLook.z < 1.5) { // fields: crops, stubble, plowed earth and strips of flowers, with a green lane between them
      vec2 q = mat2(.94, .34, -.34, .94) * p / vec2(230., 150.), f = fract(q), id = floor(q); float h = fract(sin(dot(id, vec2(127.1, 311.7))) * 43758.5), k = fract(h * 57.3), row = .5 + .5 * sin(f.y * 150. * 2.1), e = min(min(f.x, 1. - f.x) * 230., min(f.y, 1. - f.y) * 150.);
      vec3 crop = h < .3 ? vec3(.07, .14, .025) : h < .52 ? vec3(.36, .27, .085) : h < .68 ? vec3(.105, .068, .04) : h < .82 ? vec3(.17, .2, .05) : (k < .33 ? vec3(.55, .05, .05) : k < .66 ? vec3(.6, .42, .03) : vec3(.42, .09, .3));
      float strips = step(.82, h); crop = mix(crop, vec3(.07, .13, .025), strips * step(.5, fract(f.y * 9.)) * .8); g = mix(g, crop * (.8 + .3 * row), smoothstep(3., 6., e));
    }
    #endif
    if (uLook.z > 1.5 && uLook.z < 2.5) g *= 1. + .13 * smoothstep(-.15, .15, sin(dot(p, vec2(.35, .2)))) - .065;
    vec3 sc = surf(p / uBase.y, uBase.x, b.g); vec3 n1 = sN; float h1 = sH;
    if (uBase.z > 0.) { float w1 = smoothstep(.42, .7, a.g * .6 + b.g * .5 + (.5 - h1) * .18) * uBase.z;
      #ifdef LITE
      sc *= mix(vec3(1.), vec3(1.3, 1.05, .8), w1);
      #else
      vec3 s2 = surf(p / 2.6 + .5, 8., a.r); sc = mix(sc, s2 * vec3(1.06, .98, .9), w1); n1 = mix(n1, sN, w1);
      #endif
    } // bare and dry patches between the green
    sc = mix(sc, vec3(dot(sc, vec3(.33))), .15 + .55 * uLook.w); g *= mix(vec3(1.), sc, 1. - .55 * uLook.w) * (.86 + .28 * b.r);
    sN = n1; bump(1.05 * (1. - .5 * uLook.w)); gRough = .96 - .16 * uLook.w; gSpec = .35;
    #ifndef TRACK
    if (uLook.z > 3.5) { // lava still glows in the cracks
      float v = abs(N(p * .0093 + .2).g * .7 + b.g * .3 - .52), w = .5 + .5 * N(p * .33).r; float crack = 1. - smoothstep(.0, .016, v * (.7 + w)); g *= 1. - .6 * (1. - smoothstep(.01, .05, v)); gGlow = vec3(3.2, .55, .05) * crack * crack * smoothstep(.45, .62, N(p * .0021 + .6).g) * w;
    }
    #endif
    if (uLook.z > 2.5 && uLook.z < 3.5) { // paving stones
      vec2 q = p / 1.6, f = abs(fract(q) - .5); float j = smoothstep(.485, .47, max(f.x, f.y)), t = fract(sin(dot(floor(q), vec2(12.9, 78.2))) * 43758.5); g *= mix(.6, .92 + .16 * t, j); gBump *= .25; gRough = .85; gSpec = .7;
    }
    float beach = 1. - smoothstep(uSea + uLook.y - .9, uSea + uLook.y + .5, vW.y + (b.g - .5) * 1.8);
    if (uLook.y > 0. && beach > 0.) { float wet = 1. - smoothstep(uSea + .15, uSea + .9, vW.y); vec3 sb = surf(p / 3.1, 6., b.g); g = mix(g, uLand[6] * sb * mix(1., .5, wet), beach); vec3 was = gBump; bump(.8 - .5 * wet); gBump = mix(was, gBump, beach); gRough = mix(gRough, mix(.95, .45, wet), beach); }
    float steep = (1. - smoothstep(.8, .9, vUp + (b.g - .5) * .08)) * uLook.x;
    if (steep > 0.) { float thin = smoothstep(.1, .5, fwidth(vW.y) * .55), band = mix(.5 + .5 * sin(vW.y * .55 + b.g * 5. + a.g * 7.), smoothstep(.3, .7, N(vec2(a.g * .03 + p.x * .00012, vW.y * .0042 + b.g * .012)).g), .5 + .5 * thin), far = smoothstep(.25, .75, N(vec2(p.x + p.y, vW.y * 1.4) * .0011).g); vec2 rp = vec2(p.x + p.y, -vW.y) / 7.; vec3 rk = surf(rp, 4., b.r) * mix(vec3(1.), surf(rp / 5.3 + .4, 4., a.r), .6); vec3 was = gBump; gBump = vec3(sN.x * .7, sN.y, sN.x * .7) * .9; gBump = mix(was, gBump, steep); g = mix(g, mix(uLand[4], uLand[5], band * band) * rk * mix(1., .72 + .56 * far, .4 + .6 * thin), steep); gRough = mix(gRough, .92, steep); }
    return g;
  }
  // Two copies of the asphalt, turned and scaled differently, trade places so no repeat shows.
  const mat2 TURN = mat2(.8, .6, -.6, .8);
  vec4 asphalt(vec2 p){
    vec4 a = texture2D(uFine, p * .5), b = texture2D(uFine, TURN * p * .43 + .37); a.xy = a.xy * 2. - 1.; b.xy = (b.xy * 2. - 1.) * TURN;
    return mix(a, b, smoothstep(.44, .56, N(p * .13).g));
  }
  // Crushed stone in bitumen: colour, normal map and roughness map.
  vec3 tarmac(vec2 p, float tone){
    vec4 f = asphalt(p), m = texture2D(uMacro, p / 16.), q = texture2D(uMacro, TURN * p / 47. + .21);
    float top = clamp(f.z * 1.55 - .12, 0., 1.), wear = mix(m.a, q.a, .5); gH = f.z; gStain = wear;
    vec3 stone = mix(vec3(.072, .072, .074), vec3(.17, .16, .146), f.w * f.w), g = mix(vec3(.024, .024, .026), stone, top * (.62 + .5 * wear));
    g *= tone * (.74 + .52 * wear); vec3 rd = surf(p / 6.4, 14., q.a); g *= mix(vec3(1.), rd, .55); vec2 rn = sN.xy;
    float crack = m.b * smoothstep(.5, .6, q.a); g = mix(g, vec3(.011), crack * .85);
    // Stone tops are worn smooth, the bitumen between them scatters light.
    gRough = clamp(.97 - .2 * top - .1 * (1. - wear) + .1 * crack, 0., 1.); gSpec = .9;
    gBump = vec3(f.x, 0., f.y) * 1.15 + vec3(m.r - .5, 0., m.g - .5) * .33 + vec3(rn.x, 0., -rn.y) * .5;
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
      if (uLook.z > 2.5 && uLook.z < 3.5) { col = tarmac(p, 1.18); float j = step(.985, fract(s / 9.)); col = mix(col, vec3(.02), j * .7); } // in a city there is tarmac up to the walls
      else { float vg = (1. - smoothstep(.1, 1.7, past + N(p * .21).g * 1.4 - .4)) * .8; vec3 was = gBump, ve = uLand[3] * surf(p / 1.9, 8., N(p * .2).g); bump(1.1); gBump = mix(was, gBump, vg); col = mix(col, ve, vg); }
      if (grav > .5) {
        float t = smoothstep(3.4 - w, 3.4 + w, past);
        if (t < .5) col = tarmac(p, 1.22); else { // raked stones, with dust where nobody drove
          float rake = sin(d * 7.4 + N(p * .05).g * 9.), dust = N(p * .06).g; vec3 st = surf(p / 1.35, 2., N(p * .31).g); bump(1.5); gBump.x += .1 * rake * vW.x / max(length(vW.xz), 1.); col = mix(uLand[7], uLand[8], .25 + .75 * sH) * st * (.88 + .2 * dust) * (1. + .035 * rake); gRough = 1.; gSpec = .3; }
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
      // Paver lanes meet in sealed joints; older sections have been cut out and relaid.
      float cellS = floor(s / 61.), h = fract(sin(cellS * 91.7) * 437.), fs = fract(s / 61.) * 61., wob = (N(vec2(s * .05, .3)).g - .5) * .16;
      if (h > .62) { float in1 = band(fs, 9., 14. + h * 30., .02) * band(d * sign(h - .82), .35, hw - .7, w), edge = max(in1 - band(fs, 9.09, 13.91 + h * 30., .02) * band(d * sign(h - .82), .44, hw - .79, w), 0.); t *= mix(1., .72 + .1 * h, in1); t = mix(t, vec3(.012), edge * .9); gRough = mix(gRough, .66, edge); gBump *= 1. - .7 * edge; }
      float seam = max(band(abs(d + wob), 0., .022, w), band(abs(fs - .5 - (N(vec2(d * .11, cellS * .37)).g - .5) * .2), 0., .02, max(fwidth(s), .004)) * step(.3, h)) * smoothstep(.25, .5, N(vec2(s * .02, d * .1)).g + .15);
      t = mix(t, vec3(.012), seam * .88); gRough = mix(gRough, .66, seam); gBump *= 1. - .75 * seam;
      // Drips of oil and coolant
      float oil = smoothstep(.74, .9, N(p * .31).g + .12 * N(p * 2.3).r) * exp(-off * off / 9.); t *= 1. - .45 * oil; gRough -= .08 * oil;
      // Rubber laid on the racing line, heavier in braking zones
      float streak = .55 + .75 * N(vec2(d * .21, s * .004)).a;
      float rub = exp(-off * off / 3.6) * streak * (.62 + .5 * vB.w);
      float twin = (exp(-pow(abs(off) - .8, 2.) / .06)) * vB.w * N(vec2(d * .4, s * .011)).a * 1.1;
      float lay = clamp(rub * .5 + twin * .36, 0., .74); t = mix(t, vec3(.0135), lay * (.72 + .42 * gH)); gRough -= .26 * lay; gBump *= 1. - .45 * lay;
      // Marbles off line
      float mb = smoothstep(3., 5.4, abs(off)) * smoothstep(.72, .92, N(p * 1.1).r + .2 * N(p * .3).g);
      t = mix(t, vec3(.02), mb * .35);
      // Painted edge lines
      float line = band(ad, hw - .17, hw - .02, w) * (.72 + .3 * N(p * .8).r);
      float worn = smoothstep(-.1, .5, gH + .55 - .3 * N(p * .8).r); line *= .55 + .45 * worn; t = mix(t, vec3(.6), line); gRough = mix(gRough, .55, line); gBump *= 1. - .4 * line;
      // Start line and grid slots
      float se = s > uLen * .5 ? s - uLen : s;
      if (abs(se) < 230.) {
        float ck = step(.5, fract(d / .8)) == step(.5, fract(se / .8)) ? 1. : 0.;
        t = mix(t, vec3(mix(.02, .7, ck)), band(se, -.8, .8, .02) * .92);
        float r = -6.4 - se; if (r > 0. && r < 204.) {
          float g = floor(r / 8.5), f = r - g * 8.5, side = mod(g, 2.) > .5 ? -2.9 : 2.9, x = abs(d - side);
          float m = max(band(f, 0., .13, .015) * step(x, 1.25), band(x, 1.17, 1.3, w) * step(f, 1.1));
          t = mix(t, vec3(.66), m * .88);
        }
      }
      col = past > -w && curb < .5 && pit < .5 ? mix(t, col, smoothstep(-w, w, past)) : t;
    }
    if (curb > .5 && past > -w) {
      float on = band(past, 0., 1.25, w), st = smoothstep(.5 - .02, .5 + .02, abs(fract(s / 3.) - .5) * 2.);
      vec3 cw = surf1(p / 2.3, 10.); float mark = smoothstep(.56, .78, N(vec2(d * .9 + 3., s * .045)).a + .25 * N(p * .6).g - .1) * (.45 + .55 * vB.w), chip = smoothstep(1.28, 1.5, cw.g + .5 * N(p * 1.9).r - .2);
      vec3 c = mix(uCurb[0], uCurb[1], st) * cw * (.72 + .36 * N(p * .37).g); c = mix(c, vec3(.2, .195, .18), chip * .7); c = mix(c, vec3(.02), mark * .72);
      c *= 1. - .5 * exp(-past * 3.2) * .8; float rib = sin(s * 9.);
      col = mix(col, c, on); if (on > .5) { gBump = vec3(0.); gRough = .62; gSpec = .8; col *= .86 + .14 * rib; }
    }
    if (damp > .01) {
      // Water darkens the road, then fills it from the lowest gaps between the stones upwards.
      float soak = damp + (N(p * .16).g - .5) * .4, lvl = damp * .62 + (N(p * vec2(.041, .033)).g - .5) * 1.5 + (gStain - .5) * .55 + (.45 - gH) * .12, hard = past < 0. || pit > .5 ? 1. : curb > .5 && past < 1.25 ? .7 : 0.;
      gFilm = smoothstep(.1, .55, soak) * hard; gPool = smoothstep(.62, .74, lvl) * hard * step(past, 0.) * smoothstep(.1, .5, damp);
      col *= mix(1., .5, gFilm) * mix(1., .8, gPool); gRough = mix(mix(gRough, .3 - .1 * gH, gFilm), .035, gPool); gBump *= (1. - .62 * gFilm) * (1. - gPool); gSpec = mix(gSpec, 1., gFilm);
      float near = 1. / (1. + dot(vViewPosition, vViewPosition) * .004); if (uRain > 0. && near > .06) { vec2 r = rings(p) * near * uRain * (.06 * gFilm + .16 * gPool); gBump += vec3(r.x, 0., r.y); }
    }
    return col;
  #endif
  }`;

/** How much the shadows of clouds show: set with the sky. */
export const CLOUDS = { value: 0 };
/** What covers the land: [surface, metres per tile, how much dry ground shows between]. */
const BASE = { grass: [KIND.grass, 2.1, 1], sand: [KIND.sand, 3.4, 0], snow: [KIND.sand, 4.2, 0], ash: [KIND.gravel, 2.4, 0], stone: [KIND.concrete, 4.5, 0] };

export function groundMaterial(noise, track, isTrack) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  m.defines = { ...m.defines, ...(isTrack ? { TRACK: 1 } : {}), ...lite() };
  const look = lookOf(track), curbs = look.curbs ?? [[0.42, 0.022, 0.018], [0.62, 0.61, 0.58]];
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, WATER, { uCurb: { value: curbs.map((c) => new THREE.Vector3(...c)) }, uLand: { value: look.ground.map((c) => new THREE.Vector3(...c)) }, uLook: { value: new THREE.Vector4(...look.look) }, uSea: { value: track.def.sea?.level ?? -1e4 }, uSun: CLOUDS, uBase: { value: new THREE.Vector3(...(BASE[look.base ?? 'grass'])) }, ...SURF, uNoise: { value: noise }, uLen: { value: track.L }, uWet: { value: track.wet }, uPitWall: { value: track.pit.wallOffset } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW; varying float vUp;\n${isTrack ? 'attribute vec4 aA, aB; attribute vec2 aC; varying vec4 vA, vB; varying vec2 vC;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.)).xyz; vUp = normal.y;${isTrack ? 'vA = aA; vB = aB; vC = aC;' : ''}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${SHADE}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = clamp(ground(), 0., 1.);')
      .replace('#include <opaque_fragment>', 'outgoingLight = clamp(outgoingLight, vec3(0.), vec3(16.));\n#include <opaque_fragment>')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gRough + length(vViewPosition) * .0004 * gFilm, .03, 1.);')
      .replace('#include <normal_fragment_maps>', `float bf = 1. / (1. + length(vViewPosition) * .045);
        normal = normalize(normal + (viewMatrix * vec4(gBump * bf, 0.)).xyz);`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gGlow;')
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= clouds(vW.xz);'))
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor *= gSpec;')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        #ifdef TRACK
        if (gFilm > .01) { vec3 rw = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix); rw.y = abs(rw.y) + .004; radiance = mix(radiance, mirror(rw, material.roughness, radiance), gFilm); }
        #endif`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if defined(TRACK) && NUM_DIR_LIGHTS > 0
        if (gPool > .01) reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * (caustic(vW.xz * 1.5) * (.05 + 1.2 * smoothstep(.35, .7, N(vW.xz * .21).g)) - .06) * gPool * saturate(dot(geometryViewDir, normalize(vNormal)) * 2.2) / (1. + dot(vViewPosition, vViewPosition) * .0012);
        #endif`);
  };
  m.customProgramCacheKey = () => (isTrack ? 'ground-track-6' : 'ground-wild-6');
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
    const deep = Math.min(hx - Math.abs(x - cx), hz - Math.abs(z - cz)); // metres inside the fine grid. The two overlap a little, so there is no ditch between them
    fp[q * 3] = x; fp[q * 3 + 1] = deep > 75 ? -30 : track.wildHeight(x, z).h - (deep > 0 ? 1.4 : 0); fp[q * 3 + 2] = z;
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
