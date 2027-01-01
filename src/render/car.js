import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvas, SPONSORS } from './textures.js';
import { TAG } from './model.js';
import { GT_SPEC as S } from '../sim/vehicle.js';
import { WATER, WATER_GLSL } from './water.js';
import { DEFAULT_CAR, botCar } from '../liveries.js';

// Ordered dither: holes in a fixed 4x4 pattern. Ghost cars use it instead of real transparency, so nothing has to be sorted.
const HOLES = 'float holes(vec2 p){ p = floor(mod(p, 4.)); vec2 h = floor(p * .5), l = p - h * 2.; return ((2. * l.x + 3. * l.y - 4. * l.x * l.y) * 4. + 2. * h.x + 3. * h.y - 4. * h.x * h.y + .5) / 16.; }';
/** Lets single instances of a material be drawn see-through, for cars that others drive through. */
function ghostly(mat, key) {
  const prev = mat.onBeforeCompile; mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (s, r) => {
    prev?.call(mat, s, r); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGhost; varying float vGhost;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGhost = aGhost;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vGhost; ${HOLES}`).replace('void main() {', 'void main() {\nif (holes(gl_FragCoord.xy) < vGhost) discard;');
  };
  return mat;
}
const G = S.cgH, FONT = '"Barlow Condensed","Arial Narrow",Arial';
const box = (w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.BoxGeometry(w, h, d).rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
const tube = (pts, r) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 28, r, 12);

const PAINT = /* glsl */ `
  uniform vec3 uA, uB, uC; uniform mat4 uTurn; uniform float uGhost, uStyle, uFin, uBrake, uHead, uCock, uRev, uDirt; uniform sampler2D uNum; uniform vec3 uSunW, uSunC, uSkyC;
  varying vec3 vL, vNL, vWP; varying vec4 vC, vP; ${WATER_GLSL}
  // Rain beads up on wax: rounded drops on level panels, stretched trails on steep ones.
  vec3 beads(vec3 p){
    float keep = 1. - smoothstep(.1, .42, length(fwidth(p)) * 150.); if (uRain <= 0. || keep <= 0.) return vec3(0.);
    float up = abs(vNL.y); vec2 q = up > .55 ? p.xz : abs(vNL.x) > abs(vNL.z) ? p.zy : p.xy; vec2 s = vec2(0.); 
    for (int i = 0; i < 2; i++) { vec2 k = q * (i == 0 ? 74. : 150.) * (up > .55 ? vec2(1.) : vec2(1., .55)), c = floor(k); vec3 h = fract(sin(vec3(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)), dot(c, vec2(113.5, 71.9)))) * 43758.5453); vec2 d = k - c - .3 - .4 * h.xy; float r = .12 + .2 * h.z, l = length(d); if (h.z > .36 && l < r) s += d / r * (.5 + .6 * l / r); }
    s *= keep * uRain; return up > .55 ? vec3(s.x, 0., s.y) : abs(vNL.x) > abs(vNL.z) ? vec3(0., s.y, s.x) : vec3(s, 0.);
  }
  ${HOLES}
  float cRough = .3, cMetal = .0, cCoat = 1., cFlake = 0., cSpec = 1.; vec3 cGlow = vec3(0.);
  float bnd(float x, float a, float b){ float w = fwidth(x) * .8 + 1e-4; return smoothstep(a - w, a + w, x) * (1. - smoothstep(b - w, b + w, x)); }
  float rect(vec2 p, vec2 a, vec2 b){ return bnd(p.x, a.x, b.x) * bnd(p.y, a.y, b.y); }
  vec4 decal(vec2 uv, vec4 r){ return uv.x > 0. && uv.x < 1. && uv.y > 0. && uv.y < 1. ? texture2D(uNum, r.xy + uv * r.zw) : vec4(0.); }
  // 2x2 twill weave: tows change direction in diagonal steps, so they catch the light in bands.
  vec3 carbon(vec3 p){
    vec3 an = abs(vNL); vec2 q = (an.y > an.x && an.y > an.z ? p.xz : an.x > an.z ? p.zy : p.xy) * 210.;
    float fade = 1. - smoothstep(.25, .9, max(fwidth(q.x), fwidth(q.y))), t = step(2., mod(floor(q.x) + floor(q.y), 4.)), r = sin((t > .5 ? fract(q.x) : fract(q.y)) * 3.1416);
    cRough = mix(.4, mix(.34, .52, t), fade); cMetal = .25; return vec3(mix(.017, mix(.01, .03, t) * (.6 + .5 * r), fade));
  }
  /** The walls of a honeycomb: 1 on a wall, 0 in a hole. */
  float comb(vec2 h){ vec2 r = vec2(1., 1.7320508), a = mod(h, r) - r * .5, b = mod(h - r * .5, r) - r * .5, c = abs(dot(a, a) < dot(b, b) ? a : b); return mix(.35, smoothstep(.4, .45, max(dot(c, normalize(r)), c.x)), 1. - smoothstep(.2, .7, fwidth(h.x))); }
  vec3 paint(){
    vec3 p = vL + vec3(0., ${G.toFixed(3)}, 0.); float ax = abs(p.x), tag = floor(vP.x + .5);
    cRough = vP.y; cMetal = vP.z; cCoat = vP.w; vec3 col = vC.rgb;
    if (uCock > .5 && tag == 10.) discard;
    if (tag == 3.) { // a row of LED lenses behind clear plastic, each with a bright heart
      vec2 q = vec2(ax * 26., (p.y - .045 * sin(ax * 9.)) * 34.), c = fract(q) - .5; float fd = 1. - smoothstep(.12, .5, max(fwidth(q.x), fwidth(q.y))), cell = smoothstep(.47, .4, max(abs(c.x), abs(c.y))), heart = exp(-dot(c, c) * 16.);
      cRough = .12; cGlow = vec3(.75, .87, 1.) * mix(1., cell * (.28 + 1.9 * heart), fd) * (2.6 + 9. * uHead); return vec3(.03); }
    if (tag == 4.) { cGlow = vec3(1., .006, .004) * (.5 + 2.1 * uBrake); return vec3(.05, .002, .002); }
    if (tag == 5.) { cGlow = vec3(.5, .16, 0.) * .25; return vec3(.03, .012, 0.); }
    if (tag == 6.) { cRough = .95; cSpec = .4; vec2 w = p.zy * 420.; float f = 1. - smoothstep(.3, .9, max(fwidth(w.x), fwidth(w.y))); return vec3(.011) * (1. + f * .5 * sin(w.x) * sin(w.y)); }
    if (uCock > .5 && tag == 0. && ax < .14 && p.y > .47 && p.y < .67 && p.z > .84 && p.z < 1.02) discard;
    if (tag == 8.) { col = carbon(p); cRough = max(cRough, .5); cCoat = .1; cSpec = .45; return col * .8; }
    if (tag == 11.) { cRough = .03; cCoat = 0.; return vec3(.006, .008, .01); }
    if (tag == 2.) {
      col = carbon(p); cCoat = 1.;
      if (ax > .85 && vNL.y < .7) { float u = (p.x > 0. ? .62 - p.z : p.z + .68) / 1.3; vec4 n = decal(vec2(u, (p.y - .215) / .2), vec4(0., .25, 1., .25)); col = mix(col, vec3(.8), n.a); cMetal *= 1. - n.a; }
      if (vNL.y > .5 && p.z < .3 && p.z > -.5) { vec4 n = decal(vec2(.5 - p.x / .52, (p.z + .4) / .52), vec4(.5, .5, .5, .5)); col = mix(col, uC, n.a); cMetal *= 1. - n.a; }
      return col;
    }
    if (tag != 1. && tag != 9.) { if (uCock > .5) col = col * 1.6 + .008; return col; }

    // Painted panels: a pearl base with metal flake under clear lacquer.
    cRough = .3; cMetal = .42; cCoat = 1.; cFlake = 1.; col = uA;
    if (uFin > 1.5) { cRough = .52; cMetal = .3; cCoat = .1; cFlake = 0.; } else if (uFin > .5) { cRough = .38; cMetal = 0.; cFlake = 0.; }
    if (tag == 9.) return uA;
    float top = smoothstep(.25, .4, vNL.y), side = smoothstep(.55, .75, abs(vNL.x));
    if (uStyle < .5) { col = mix(col, uB, bnd(ax, .11, .3) * max(top, step(1.9, p.z))); col = mix(col, uC, bnd(ax, .32, .345) * max(top, step(1.9, p.z))); }
    else if (uStyle < 1.5) { float q = p.z + p.y * 1.1; col = mix(col, uB, step(q, -.2)); col = mix(col, uC, bnd(q, -.2, -.1)); }
    else if (uStyle < 2.5) { float h = p.y - .1 * p.z - .05 * sin(p.z * 1.9); col = mix(uB, col, smoothstep(.612, .616, h)); col = mix(col, uC, bnd(h, .616, .65)); }
    else { float q = ax * .9 + p.z; col = mix(col, uB, bnd(q, 1.55, 2.05) + bnd(q, -1.35, -.75)); col = mix(col, uC, bnd(q, 2.1, 2.16) + bnd(q, -.7, -.64)); }
    float ink = 0.;
    if (ax > .7 && vNL.y < .75) { float u = (p.x > 0. ? .28 - p.z : p.z + .2) / .48; vec4 n = decal(vec2(u, (p.y - .475) / .36), vec4(0., .5, .5, .5)); col = mix(col, n.rgb, n.a); ink = n.a; }
    if (p.z > 1.3 && vNL.y > .4) { vec4 n = decal(vec2(.5 + (p.x - .54) / .3, .5 - (p.z - 1.6) / .34), vec4(0., .5, .5, .5)); col = mix(col, n.rgb, n.a); ink = max(ink, n.a); }
    // Tail: honeycomb outlet between the lamps
    if (p.z < -1.86 && vNL.z < -.3) {
      float v = rect(vec2(ax, p.y), vec2(-.1, .5), vec2(.8 - (p.y - .5) * .2, .715));
      if (v > .01) {
        float wall = comb(p.xy * 46.);
        col = mix(col, vec3(.004 + .02 * wall), v); cRough = mix(cRough, .55, v); cMetal *= 1. - v; cCoat *= 1. - v; cFlake *= 1. - v;
        float bar = rect(vec2(ax, p.y), vec2(.42, .655), vec2(.735, .685)) + rect(vec2(ax, p.y), vec2(.7, .54), vec2(.735, .655));
        cGlow = min(bar, 1.) * vec3(1., .006, .004) * (.45 + 2.3 * uBrake); col = mix(col, vec3(.12, .003, .003), min(bar, 1.));
        float rain = rect(vec2(ax, p.y), vec2(-.1, .545), vec2(.05, .6)); cGlow += rain * mix(vec3(.45, .01, .01), vec3(3.), uRev);
      }
    }
    // Nose: an air intake with a mesh on each side, and a narrow one between the lamps
    if (p.z > 1.7 && vNL.z > .25) {
      float y = p.y - .02 * ax, l = .36 + (y - .2) * .55, v = rect(vec2(ax, y), vec2(l, .205), vec2(.79 + (y - .2) * .2, .375)), lip = rect(vec2(ax, y), vec2(l - .014, .191), vec2(.804 + (y - .2) * .2, .389)) - v;
      float mid = rect(vec2(ax, y), vec2(-.1, .25), vec2(.27 - (.33 - y) * .5, .33)); v = max(v, mid); lip = max(lip, rect(vec2(ax, y), vec2(-.1, .24), vec2(.28 - (.33 - y) * .5, .34)) - mid);
      if (v + lip > .01) { float wall = comb(p.xy * 40.), deep = smoothstep(.375, .24, y); col = mix(col, vec3(.003) + vec3(.022) * wall * (.5 + .5 * deep), v); col = mix(col, vec3(.012), max(lip, 0.)); float k = max(v, lip); cRough = mix(cRough, .5, k); cMetal *= 1. - k; cCoat *= 1. - v; cFlake *= 1. - k; }
    }
    cMetal *= 1. - ink; cFlake *= 1. - ink;
    // Brake and rubber dust gathers behind the wheels and along the sills.
    float arch = exp(-pow((p.z - 1.02) * 3.4, 2.)) + exp(-pow((p.z + 1.62) * 3.4, 2.)), dirt = max(uDirt * smoothstep(.62, .1, p.y) * .5, (.1 + .3 * min(arch, 1.)) * smoothstep(.5, .12, p.y) * smoothstep(.6, .85, ax) * (.6 + .4 * sin(p.z * 31. + sin(p.y * 47.) * 1.7))); col = mix(col, vec3(.09, .08, .065), dirt); cRough = mix(cRough, .8, dirt);
    return col;
  }`;

/** One texture per car: door number, roof number, sill sponsor and windscreen banner. */
function numberTexture(num, liv, i) {
  const sp = SPONSORS[(i * 3 + 1) % SPONSORS.length][0], b2 = SPONSORS[(i * 5 + 2) % SPONSORS.length][0];
  const t = canvas(1024, 1024, (g) => {
    g.textBaseline = 'middle'; g.fillStyle = '#f5f3ec'; g.beginPath(); g.roundRect(26, 26, 460, 460, 34); g.fill(); g.fillStyle = '#111316'; g.textAlign = 'center'; g.font = `italic 800 400px ${FONT}`; g.fillText(num, 250, 276, 420);
    g.fillStyle = '#fff'; g.font = `italic 800 460px ${FONT}`; g.fillText(num, 768, 280, 480);
    [[sp, 640], [b2, 896]].forEach(([s, y]) => { g.font = `italic 800 210px ${FONT}`; const w = g.measureText(s).width; g.save(); g.translate(512, y + 8); g.scale(Math.min(1.35, 960 / w), 1); g.fillText(s, 0, 0); g.restore(); });
  });
  t.anisotropy = 8; return t;
}

/** Slick tire with moulded sidewall lettering; +x is the outer face. */
function tireGeometry() {
  const R = S.radius, w = 0.31, P = [[0.258, -w * 0.4], [0.272, -w * 0.48], [0.3, -w * 0.505], [0.322, -w * 0.485], [0.334, -w * 0.45], [R - 0.0015, -w * 0.4], [R, -w * 0.33], [R, 0], [R, w * 0.33], [R - 0.0015, w * 0.4], [0.334, w * 0.45], [0.322, w * 0.485], [0.3, w * 0.505], [0.272, w * 0.48], [0.258, w * 0.4]];
  return new THREE.LatheGeometry(P.map(([r, y]) => new THREE.Vector2(r, y)), 72).rotateZ(-Math.PI / 2);
}
const sidewall = () => canvas(2048, 128, (g) => {
  g.fillStyle = '#000'; g.fillRect(0, 0, 2048, 128); g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillStyle = '#fff'; g.font = `italic 800 92px ${FONT}`; for (const x of [256, 1280]) { g.save(); g.translate(x, 68); g.scale(1.5, 1); g.fillText('HALCYON', 0, 0); g.restore(); }
  g.font = `600 44px ${FONT}`; for (const x of [768, 1792]) g.fillText('GT SLICK  310/680-18', x, 68);
});

export class CarFleet {
  constructor(scene, entries, noise, model, reflections = null) {
    this.group = new THREE.Group(); scene.add(this.group); this.model = model; this.cars = []; this.entries = entries; this.owned = []; this.full = 8.5; // metres within which a car gets the full model
   
    const n = entries.length, own = (x) => (this.owned.push(x), x), env = reflections?.texture ?? null; this.reflective = [];
    const aoTex = own(canvas(128, 256, (g, w, h) => { const im = g.createImageData(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = Math.max(0, Math.abs(x / w - 0.5) * 2 - 0.55) / 0.45, v = Math.max(0, Math.abs(y / h - 0.5) * 2 - 0.68) / 0.32, d = Math.min(1, Math.hypot(u, v)); im.data[(y * w + x) * 4 + 3] = 235 * (1 - d) ** 1.6; } g.putImageData(im, 0, 0); }));
    const ao = own(new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false })), aoGeo = own(new THREE.PlaneGeometry(2.7, 5.3).rotateX(-Math.PI / 2));
    const ghost = own(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    // Light caught by every sharp edge. Lines are two millimetres wide, but never thinner than a pixel.
    const edgeMat = own(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, uniforms: { ...WATER, uPx: (this.px = { value: 0.001 }) },
      vertexShader: `attribute vec4 aDir; attribute vec3 aN1, aN2; varying vec3 vA, vB, vE, vV; varying float vS, vK; uniform float uPx;
        void main(){ mat3 m = mat3(modelMatrix); vec4 w = modelMatrix * vec4(position, 1.); vA = m * aN1; vB = m * aN2; vE = normalize(m * aDir.xyz); vV = cameraPosition - w.xyz; float d = length(vV), wide = max(.0011, uPx * d * .75); vK = min(1., .0022 / (uPx * d)) * (1. - smoothstep(18., 34., d)); vS = aDir.w;
          w.xyz += normalize(cross(vE, vV)) * wide * aDir.w + normalize(vV) * .002; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `varying vec3 vA, vB, vE, vV; varying float vS, vK; uniform vec3 uSunW, uSunC, uSkyC; float sat(float x){ return clamp(x, 0., 1.); }
        void main(){ vec3 v = normalize(vV), h = normalize(v + uSunW), n = normalize(vA + vB), e = normalize(vE); float a = dot(vA, v), b = dot(vB, v); if (max(a, b) < 0.) discard;
          float outline = a * b < 0. ? 1. : 0., fres = .04 + .96 * pow(1. - sat(dot(n, v)), 3.), span = smoothstep(0., .1, min(dot(vA, h), dot(vB, h)) + .12), glint = exp(-pow(dot(h, e), 2.) * 70.) * span * step(0., max(dot(vA, uSunW), dot(vB, uSunW)));
          vec3 c = uSkyC * sat(n.y * .5 + .6) * fres * (.35 + .75 * outline) + uSunC * (glint * .5 + outline * .1 * sat(dot(n, uSunW)) * sat(1. - dot(v, uSunW)));
          gl_FragColor = vec4(min(c, vec3(5.)) * vK * (1. - vS * vS * .6), 1.); }` }));
    entries.forEach((e, i) => {
      const liv = e.livery ?? (e.player ? DEFAULT_CAR : botCar(e.rosterId ?? i));
      const u = { uA: { value: new THREE.Color(liv.a) }, uB: { value: new THREE.Color(liv.b) }, uC: { value: new THREE.Color(liv.c) }, uStyle: { value: liv.st }, uFin: { value: liv.fin ?? 0 }, uGhost: { value: 0 }, uTurn: { value: null }, uBrake: { value: 0 }, uHead: { value: 0 }, uCock: { value: 0 }, uRev: { value: 0 }, uDirt: { value: 0 }, uNum: { value: numberTexture(e.num, liv, i) } };
      const m = own(new THREE.MeshPhysicalMaterial({ color: 0xffffff, clearcoat: 1, clearcoatRoughness: 0.025, roughness: 0.4, metalness: 0.2, side: THREE.DoubleSide }));
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, WATER, u);
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aC, aP; varying vec3 vL, vNL, vWP; varying vec4 vC, vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(position, 1.)).xyz; vL = position; vNL = normal; vC = aC; vP = aP;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${PAINT}`)
          .replace('#include <color_fragment>', '#include <color_fragment>\nif (holes(gl_FragCoord.xy) < uGhost) discard; diffuseColor.rgb = paint(); if (!gl_FrontFacing && vP.x < 2.5 && vP.x > .5) { diffuseColor.rgb = vec3(.008); cRough = 1.; cCoat = 0.; cMetal = 0.; cFlake = 0.; cGlow = vec3(0.); }')
          .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = cRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = cMetal;')
          // Flakes tilt the base coat's normal at random; the lacquer above stays smooth.
          .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
            if (cFlake > .01) { vec3 q = vL * 620.; float fd = 1. - smoothstep(.4, 1.6, length(fwidth(q))); vec3 c = floor(q), h = fract(sin(vec3(dot(c, vec3(127.1, 311.7, 74.7)), dot(c, vec3(269.5, 183.3, 246.1)), dot(c, vec3(113.5, 271.9, 124.6)))) * 43758.5453) - .5; normal = normalize(normal + h * .2 * fd * cFlake); }`)
          .replace('#include <clearcoat_normal_fragment_begin>', `#include <clearcoat_normal_fragment_begin>
            if (cCoat > .5) { vec3 bd = beads(vL); clearcoatNormal = normalize(clearcoatNormal + (viewMatrix * vec4(mat3(uTurn) * bd, 0.)).xyz);
            // Lacquer is never quite flat: reflections swim a little, as on a real car.
            vec3 op = vL * 95.; float of = 1. - smoothstep(.12, .5, length(fwidth(op))); if (of > 0. && cFlake > .01) clearcoatNormal = normalize(clearcoatNormal + of * .0042 * vec3(sin(op.x + sin(op.z * 1.3)) + sin(op.y * 1.7 + op.z), sin(op.z * 1.1 + sin(op.x * .9)) + sin(op.y * 1.4 - op.x), sin(op.y + op.x * .7))); }`)
          .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += cGlow;')
          .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= cCoat; material.specularColor *= cSpec; material.specularF90 *= cSpec;')
          .replace('#include <opaque_fragment>', `{ // Fresnel rim: grazing surfaces pick up the sky, and the sun when it is behind the car.
            float ndv = saturate(dot(normal, normalize(vViewPosition))), rim = pow(1. - ndv, 6.) * (.35 + .65 * cCoat); vec3 vw = inverseTransformDirection(normalize(vViewPosition), viewMatrix), nw = inverseTransformDirection(normal, viewMatrix);
            outgoingLight += rim * vC.a * (1. - uCock) * (uSkyC * (.1 + .3 * saturate(nw.y + .35)) + uSunC * .2 * pow(saturate(.5 - .5 * dot(vw, uSunW)), 2.) * saturate(dot(nw, uSunW) + .3));
            // Sunlight thrown up by the wet road ripples over the lower body.
            float low = (1. - smoothstep(-.3, .3, vL.y)) * uRain * saturate(.75 - nw.y); if (low > .01) outgoingLight += (diffuseColor.rgb * .75 + .03) * uSunC * caustic((vWP.xz + vWP.y * vec2(.8, .6)) * .8) * low * .2;
          }
          outgoingLight = min((outgoingLight - totalEmissiveRadiance) * mix(vC.a, 1., uCock * .55), vec3(4.)) + totalEmissiveRadiance;\n#include <opaque_fragment>`);
      };
      m.customProgramCacheKey = () => 'gt-paint-9';
      const gl = own(new THREE.MeshPhysicalMaterial({ color: 0x04070a, roughness: 0.015, metalness: 0, transparent: true, opacity: 0.34, depthWrite: false, specularIntensity: 1, ior: 1.52 }));
      gl.onBeforeCompile = (s) => {
        s.uniforms.uNum = u.uNum; s.uniforms.uC = u.uC;
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vL; uniform sampler2D uNum; uniform vec3 uC; float gBan = 0.;')
          .replace('#include <color_fragment>', `#include <color_fragment>
            { vec3 p = vL + vec3(0., ${G.toFixed(3)}, 0.); float arc = p.z + p.x * p.x * .34; vec2 uv = vec2(.5 - p.x / 1.12, 1. - (arc - .15) / .2);
              if (p.z > .04 && abs(p.x) < .72 && arc < .37) { gBan = 1.; diffuseColor.rgb = vec3(.012); diffuseColor.a = .97; if (uv.x > 0. && uv.x < 1. && uv.y > 0. && uv.y < 1.) diffuseColor.rgb = mix(diffuseColor.rgb, uC, texture2D(uNum, vec2(uv.x, uv.y * .25)).a); } }`)
          // Reflections stay at full strength however clear the glass is.
          .replace('#include <opaque_fragment>', 'outgoingLight = min(outgoingLight, vec3(4.)); float gl = max(max(totalSpecular.r, totalSpecular.g), totalSpecular.b); diffuseColor.a = clamp(max(diffuseColor.a, gl * 1.1), 0., 1.);\n#include <opaque_fragment>');
      };
      gl.customProgramCacheKey = () => 'gt-glass'; if (env) { m.envMap = gl.envMap = env; } m.envMapIntensity = gl.envMapIntensity = env ? 1 : 1.1; this.reflective.push(m, gl);
      const body = new THREE.Mesh(model.near, m), glass = new THREE.Mesh(model.glass, gl), cast = new THREE.Mesh(model.far, ghost); body.receiveShadow = true; glass.renderOrder = 3; cast.castShadow = true;
      u.uTurn.value = body.matrixWorld; const trace = new THREE.Mesh(model.edges, edgeMat); trace.renderOrder = 2; const root = new THREE.Group(), sh = new THREE.Mesh(aoGeo, ao); sh.position.y = -G + 0.03; sh.renderOrder = 1; root.add(body, glass, cast, sh, trace); this.group.add(root);
      this.cars.push({ e, root, body, glass, cast, trace, u, liv, shadow: sh, rim: new THREE.Color(liv.rim ?? 0xffffff), pos: new THREE.Vector3(), quat: new THREE.Quaternion(), prev: null });
    });

    const inst = (g, m, cast = false) => { const q = new THREE.InstancedMesh(g, own(m), n * 4); q.frustumCulled = false; q.castShadow = cast; q.receiveShadow = true; q.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(q); return q; };
    const rubber = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.8 }), text = own(sidewall()); text.wrapS = THREE.RepeatWrapping; text.anisotropy = 8;
    rubber.onBeforeCompile = (s) => {
      s.uniforms.uNoise = { value: noise }; s.uniforms.uText = { value: text };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vP; uniform sampler2D uNoise, uText; float tR = 0.;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float r = length(vP.yz), an = atan(vP.z, vP.y), tread = smoothstep(.333, .338, r);
          float gr = texture2D(uNoise, vec2(an * 2.2, vP.x * 5.)).r; diffuseColor.rgb *= mix(.62, .95 + gr * .7, tread); tR = mix(-.12, .1, tread) + (gr - .5) * .16;
          vec2 tu = vec2(-an / 6.28318 * 1., (r - .286) / .036); if (vP.x > .1 && tu.y > 0. && tu.y < 1.) { float k = textureGrad(uText, vec2(tu.x * 1., tu.y), dFdx(vec2(vP.z, vP.y)) * .45, dFdy(vec2(vP.z, vP.y)) * .45).r; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62, .5, .05), k * .85); }
          float ring = smoothstep(.0012, .0, abs(r - .2795)) + smoothstep(.0012, .0, abs(r - .328)); diffuseColor.rgb *= 1. + ring * .8;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(roughness + tR, .3, 1.);');
    };
    const metal = (env0 = {}) => { const m = new THREE.MeshStandardMaterial({ color: 0xffffff, ...env0 }); if (env) m.envMap = env; m.envMapIntensity = 1; m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aC, aP; varying vec4 vC, vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvC = aC; vP = aP;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vC, vP;').replace('#include <color_fragment>', '// White means bare metal; any other color is paint.\nfloat painted = 1. - step(.99, min(vColor.r, min(vColor.g, vColor.b))); diffuseColor.rgb *= mix(vC.rgb, vColor.rgb, painted);').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vP.y;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(vP.z, .35, painted);'); }; m.customProgramCacheKey = () => 'gt-rim-2'; this.reflective.push(m); return m; };
    this.tireGeo = own(tireGeometry()); this.tire = inst(this.tireGeo, rubber, true); this.rim = inst(model.rim, metal()); this.rimFar = inst(model.rimFar, metal()); for (const m of [this.rim, this.rimFar]) m.setColorAt(0, new THREE.Color(1, 1, 1));
    this.nut = inst(own(new THREE.CylinderGeometry(0.026, 0.032, 0.05, 6).rotateZ(-Math.PI / 2).translate(0.1, 0, 0)), new THREE.MeshStandardMaterial({ color: 0xc0271f, metalness: 0.7, roughness: 0.3 }));
    const discGeo = own(model.disc.clone()), dm = new THREE.MeshStandardMaterial({ color: 0x6b6d70, metalness: 0.9, roughness: 0.38, side: THREE.DoubleSide }); this.disc = inst(discGeo, dm);
    this.cal = inst(model.caliper, new THREE.MeshPhysicalMaterial({ color: 0xc9a227, roughness: 0.35, metalness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.1 }));
    const heat = (this.heat = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 1)); heat.setUsage(THREE.DynamicDrawUsage); discGeo.setAttribute('aHeat', heat);
    dm.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aHeat; varying float vHeat; varying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeat = aHeat; vP = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vHeat; varying vec3 vP;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float r = length(vP.yz), an = atan(vP.z, vP.y); vec2 h = vec2(fract((an + r * 9.) / 6.28318 * 30.) - .5, fract(r * 62.) - .5); float hole = 1. - smoothstep(.2, .28, length(h * vec2(1.1, 1.))); diffuseColor.rgb *= mix(1., .05, hole * smoothstep(.1, .11, r)) * (.86 + .14 * sin(r * 2600.));`)
        .replace('#include <emissivemap_fragment>', '{ float hr = length(vP.yz); totalEmissiveRadiance += mix(vec3(.9, .05, .004), vec3(6.5, 1.5, .16), vHeat) * vHeat * vHeat * smoothstep(.09, .15, hr) * (.65 + .35 * sin(hr * 260.)); }');
    };
    const blurGeo = own(new THREE.CircleGeometry(0.262, 48).rotateY(Math.PI / 2).translate(0.128, 0, 0)), fade = (this.fade = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 1)); fade.setUsage(THREE.DynamicDrawUsage); blurGeo.setAttribute('aFade', fade);
    const bm = new THREE.MeshStandardMaterial({ color: 0x232528, metalness: 0.7, roughness: 0.4, transparent: true, depthWrite: false });
    bm.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aFade; varying float vF; varying float vR;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvF = aFade; vR = length(position.yz);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vF, vR;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a = vF * mix(.38, .8, smoothstep(.2, .05, vR)) * smoothstep(.262, .255, vR); diffuseColor.rgb *= .75 + .25 * sin(vR * 120.);');
    };
    this.blur = inst(blurGeo, bm); this.blur.receiveShadow = false; this.blur.renderOrder = 2;
    const flags = () => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 1); a.setUsage(THREE.DynamicDrawUsage); return a; }; this.ghost = flags(); this.ghostNear = flags(); this.ghostFar = flags();
    [[this.tire, 'tire'], [this.nut, 'nut'], [this.disc, 'disc'], [this.cal, 'cal'], [this.blur, 'blur'], [this.rim, 'rim', this.ghostNear], [this.rimFar, 'rim', this.ghostFar]].forEach(([m, key, a = this.ghost]) => { m.geometry.setAttribute('aGhost', a); ghostly(m.material, `gt-ghost-${key}`); });
    this.M = new THREE.Matrix4(); this.T = new THREE.Matrix4(); this.U = new THREE.Matrix4(); this.Q = new THREE.Quaternion(); this.E = new THREE.Euler(); this.V = new THREE.Vector3(); this.one = new THREE.Vector3(1, 1, 1); this.none = new THREE.Vector3(0, 0, 0);
    this.calFix = new THREE.Matrix4().makeRotationX(Math.PI - 2 * model.calAngle);
  }

  /** Repaint one car while it is on show. */
  repaint(e, liv) {
    const i = this.cars.findIndex((c) => c.e === e), c = this.cars[i]; if (!c) return; const u = c.u, old = c.liv;
    u.uA.value.set(liv.a); u.uB.value.set(liv.b); u.uC.value.set(liv.c); u.uStyle.value = liv.st; u.uFin.value = liv.fin; c.rim.set(liv.rim); c.liv = liv; e.livery = liv;
    if (liv.num !== old.num || liv.num !== e.num) { e.num = liv.num; u.uNum.value.dispose(); u.uNum.value = numberTexture(liv.num, liv, i); }
  }

  /** Remember the state before the last physics step so frames can be interpolated. */
  snapshot() {
    for (const c of this.cars) {
      const v = c.e.car, p = (c.prev ??= { x: 0, y: 0, z: 0, q: [0, 0, 0, 1], comp: [0, 0, 0, 0], spin: [0, 0, 0, 0] });
      p.x = v.x; p.y = v.y; p.z = v.z; for (let i = 0; i < 4; i++) { p.q[i] = v.q[i]; p.comp[i] = v.wheels[i].comp; p.spin[i] = v.wheels[i].spin; }
    }
  }

  /** `solid` is the car of whoever is watching. Other cars that cannot be touched are drawn as ghosts. */
  update(alpha, { cockpit = null, head = 0, cam = null, solid = null } = {}) {
    let ghosts = 0; const a4 = new THREE.Quaternion(); let nr = 0, fr = 0;
    this.cars.forEach((c, ci) => {
      const v = c.e.car, p = c.prev, jump = !p || Math.hypot(v.x - p.x, v.z - p.z) > 6, a = jump ? 1 : alpha;
      const P = jump ? { x: v.x, y: v.y, z: v.z, q: v.q, comp: v.wheels.map((w) => w.comp), spin: v.wheels.map((w) => w.spin) } : p;
      c.pos.set(P.x + (v.x - P.x) * a, P.y + (v.y - P.y) * a, P.z + (v.z - P.z) * a);
      c.quat.fromArray(P.q).slerp(a4.fromArray(v.q), a);
      c.root.position.copy(c.pos); c.root.quaternion.copy(c.quat); c.root.visible = !c.e.gone;
      const inside = cockpit === c.e, away = cam ? cam.distanceTo(c.pos) : 0, M = this.model;
      c.body.geometry = away < this.full ? M.near : away < 40 ? M.mid : M.far; c.glass.visible = !inside && away < 46; c.trace.visible = !inside && away < 34; c.cast.visible = away < 130; c.cast.geometry = away < this.full ? M.mid : M.far;
      // Share of holes. A ghost right in front of the camera is not drawn at all, so it never blocks the view.
      const ghost = v.out && c.e !== solid && !c.e.gone ? (away < 3.5 ? 1 : Math.max(0.45, 0.97 - (away - 3.5) * 0.03)) : 0; c.u.uGhost.value = ghost; if (ghost) { ghosts++; c.glass.visible = c.trace.visible = c.cast.visible = false; }
      c.u.uBrake.value += ((v.ctl.brake > 0.04 ? 1 : 0) - c.u.uBrake.value) * 0.5; c.u.uHead.value = head; c.u.uCock.value = inside ? 1 : 0; c.u.uRev.value = v.gear < 0 ? 1 : 0; c.shadow.visible = v.R[4] > 0.8 && !ghost;
      this.M.compose(c.pos, c.quat, c.e.gone ? this.none : this.one); let gy = 0, gf = 0, gl = 0;
      for (let i = 0; i < 4; i++) {
        const w = v.wheels[i], k = ci * 4 + i, comp = P.comp[i] + (w.comp - P.comp[i]) * a, spin = P.spin[i] + (w.spin - P.spin[i]) * a;
        const y = (w.front ? v.droopF : v.droopR) + comp, cam2 = (w.left ? 1 : -1) * (0.035 + comp * 0.25), foot = (y - S.radius) / 4;
        gy += foot; gf += w.front ? foot : -foot; gl += w.left ? foot : -foot;
        // Hub frame: steer, camber, and flip so +x faces outwards. The wheels sit out to fill the arches.
        this.Q.setFromEuler(this.E.set(0, w.steer + (w.left ? 0 : Math.PI), cam2 * (w.left ? 1 : -1), 'YXZ'));
        this.T.compose(this.V.set(w.x + (w.left ? 0.028 : -0.028), y, w.z), this.Q, this.one).premultiply(this.M);
        this.blur.setMatrixAt(k, this.T); this.cal.setMatrixAt(k, w.left ? this.T : this.U.multiplyMatrices(this.T, this.calFix));
        const sp = this.U.makeRotationX(w.left ? spin : -spin).premultiply(this.T);
        for (const m of [this.tire, this.nut, this.disc]) m.setMatrixAt(k, sp);
        this.ghost.array[k] = ghost; if (away < 24) this.ghostNear.array[nr] = ghost; else this.ghostFar.array[fr] = ghost;
        if (away < 24) { this.rim.setColorAt(nr, c.rim); this.rim.setMatrixAt(nr++, sp); } else { this.rimFar.setColorAt(fr, c.rim); this.rimFar.setMatrixAt(fr++, sp); }
        this.fade.array[k] = Math.min(1, Math.max(0, (Math.abs(w.omega) - 26) / 45)); this.heat.array[k] = Math.min(1, Math.max(0, (w.brakeT - 480) / 420));
      }
      // The soft shadow lies on the road under the tires, however the body pitches and rolls.
      c.shadow.position.y = gy + 0.02; c.shadow.rotation.set((-gf * 2) / (S.a + S.b), 0, (gl * 2) / S.trackF);
    });
    this.rim.count = nr; this.rimFar.count = fr; this.rim.visible = nr > 0; this.rimFar.visible = fr > 0;
    for (const m of [this.tire, this.rim, this.rimFar, this.nut, this.disc, this.cal, this.blur]) m.instanceMatrix.needsUpdate = true;
    this.rim.instanceColor.needsUpdate = this.rimFar.instanceColor.needsUpdate = true; this.fade.needsUpdate = this.heat.needsUpdate = true; this.ghost.needsUpdate = this.ghostNear.needsUpdate = this.ghostFar.needsUpdate = true; this.tire.castShadow = !ghosts;
  }

  dispose() { this.group.removeFromParent(); this.group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); }); this.owned.forEach((x) => x.dispose()); this.cars.forEach((c) => c.u.uNum.value.dispose()); }
}

/** Racing wheel, display and the driver's hands, shown only in the cockpit camera. */
export function buildCockpit() {
  const g = new THREE.Group(), std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.85, ...o });
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const wheel = new THREE.Group(); wheel.position.set(0, 0.645 - G, 0.96); wheel.rotation.x = 0.36; const spin = new THREE.Group(); wheel.add(spin); g.add(wheel);
  const grip = std({ color: 0x17181a, roughness: 0.92 }), plateM = new THREE.MeshPhysicalMaterial({ color: 0x15171a, roughness: 0.45, metalness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.15 });
  for (const s of [1, -1]) spin.add(new THREE.Mesh(tube([[s * 0.075, 0.112, 0.002], [s * 0.126, 0.094, 0], [s * 0.15, 0.03, -0.004], [s * 0.146, -0.045, -0.002], [s * 0.108, -0.098, 0], [s * 0.05, -0.11, 0.002]], 0.0168), grip));
  const face = new THREE.Shape(); face.moveTo(-0.075, 0.1); face.lineTo(0.075, 0.1); face.quadraticCurveTo(0.12, 0.09, 0.132, 0.04); face.lineTo(0.132, -0.03); face.quadraticCurveTo(0.11, -0.085, 0.05, -0.1); face.lineTo(-0.05, -0.1); face.quadraticCurveTo(-0.11, -0.085, -0.132, -0.03); face.lineTo(-0.132, 0.04); face.quadraticCurveTo(-0.12, 0.09, -0.075, 0.1);
  spin.add(new THREE.Mesh(new THREE.ExtrudeGeometry(face, { depth: 0.018, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 3 }), plateM));
  [0xc62828, 0x2e7d32, 0x1565c0, 0xf9a825, 0xeceff1, 0xef6c00].forEach((c, i) => { const x = (i < 3 ? 1 : -1) * 0.107, y = 0.052 - (i % 3) * 0.038; const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0098, 0.0018, 8, 20), std({ color: 0x8b8f94, metalness: 1, roughness: 0.3 })), b = new THREE.Mesh(new THREE.CylinderGeometry(0.0078, 0.0084, 0.009, 18).rotateX(Math.PI / 2), std({ color: c, roughness: 0.35 })); ring.position.set(x, y, -0.004); b.position.set(x, y, -0.007); spin.add(ring, b); });
  for (const s of [1, 0, -1]) { const k = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.014, 14).rotateX(Math.PI / 2), std({ color: 0x24272b, metalness: 0.5, roughness: 0.4 })); k.position.set(s * 0.042, -0.066, -0.008); spin.add(k); }
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.085), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })); scr.rotation.y = Math.PI; scr.position.set(0, 0.026, -0.0045); spin.add(scr);
  // Gloves and sleeves
  const suit = std({ color: 0x5d0b10, roughness: 0.95 }), glove = std({ color: 0x1c1d20, roughness: 0.9 }), trim = std({ color: 0xd8d4c8, roughness: 0.9 });
  for (const s of [1, -1]) {
    const parts = [new THREE.SphereGeometry(0.034, 18, 14).scale(0.85, 1.25, 0.95).translate(s * 0.153, 0.006, -0.02)]; for (let f = 0; f < 4; f++) parts.push(new THREE.CapsuleGeometry(0.0095, 0.034, 4, 10).rotateZ(Math.PI / 2 - s * 0.15).translate(s * 0.147, 0.036 - f * 0.0205, 0.016)); parts.push(new THREE.CapsuleGeometry(0.0105, 0.04, 4, 10).rotateZ(s * 0.7).translate(s * 0.128, 0.028, -0.02));
    spin.add(new THREE.Mesh(mergeGeometries(parts), glove), new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.006, 8, 22).rotateX(1.1).translate(s * 0.163, -0.034, -0.058), trim), new THREE.Mesh(tube([[s * 0.158, -0.015, -0.04], [s * 0.168, -0.05, -0.09], [s * 0.2, -0.11, -0.2], [s * 0.26, -0.17, -0.34]], 0.037), suit));
  }
  g.visible = false;
  let last = 0;
  g.userData.update = (car, steer, t, info) => {
    spin.rotation.z = -steer * 5.2;
    if (t - last < 0.05) return; last = t;
    const c = cv.getContext('2d'); c.fillStyle = '#05080a'; c.fillRect(0, 0, 512, 256);
    const f = Math.max(0, (car.rpm - 5200) / 3000);
    for (let i = 0; i < 12; i++) { const on = f * 12 > i, flash = car.rpm > 8050 && Math.floor(t * 16) % 2; c.fillStyle = on ? (flash ? '#4aa3ff' : i < 5 ? '#35d07f' : i < 9 ? '#ffc53d' : '#ff4d4d') : '#15202a'; c.beginPath(); c.arc(32 + i * 40.7, 26, 14, 0, 6.3); c.fill(); }
    c.textAlign = 'center'; c.fillStyle = '#fff'; c.font = '700 150px Arial'; c.fillText(car.gear < 0 ? 'R' : car.gear || 'N', 256, 188);
    c.font = '700 56px Arial'; c.fillText(Math.round(Math.abs(car.vf) * 3.6), 92, 118); c.fillStyle = '#7f93a3'; c.font = '600 24px Arial'; c.fillText('km/h', 92, 148); c.fillText('fuel L', 92, 236); c.fillText('lap', 420, 148);
    c.fillStyle = '#fff'; c.font = '700 40px Arial'; c.fillText(car.fuel.toFixed(1), 92, 206); c.fillText(info.lap, 420, 114);
    c.fillStyle = info.delta == null ? '#7f93a3' : info.delta < 0 ? '#35d07f' : '#ff6b5e'; c.fillText(info.delta == null ? '--.--' : (info.delta < 0 ? '-' : '+') + Math.abs(info.delta).toFixed(2), 420, 206);
    tex.needsUpdate = true;
  };
  return g;
}
