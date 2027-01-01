// Photographed surfaces (see tools/surfaces.py) for the ground, walls and buildings, and the fronts of houses.
import * as THREE from 'three';

/** Which tile is which. Each surface has its color at this place and its slope and height right after it. */
export const KIND = { grass: 0, gravel: 2, rock: 4, sand: 6, dry: 8, concrete: 10, plaster: 12, road: 14 };
export const SURF = { uSurf: { value: null } };
let level = 'high', asked = null;
/** On low graphics every surface is looked up once instead of several times. */
export const lite = () => (level === 'low' ? { LITE: 1 } : {});

/** Cuts a sheet of square tiles into the layers of one texture. */
async function layers(url, cols, rows, { linear = true } = {}) {
  const im = await new THREE.ImageLoader().loadAsync(url), n = im.width / cols, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d', { willReadFrequently: true }), data = new Uint8Array(n * n * 4 * cols * rows);
  for (let k = 0; k < cols * rows; k++) { g.drawImage(im, (k % cols) * n, Math.floor(k / cols) * n, n, n, 0, 0, n, n); data.set(g.getImageData(0, 0, n, n).data, k * n * n * 4); }
  const t = new THREE.DataArrayTexture(data, n, n, cols * rows); t.format = THREE.RGBAFormat; t.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; t.onUpdate = () => { t.image.data = null; t.onUpdate = null; }; return t;
}
const file = (name, quality) => `${import.meta.env?.BASE_URL ?? '/'}scenery/${name}${quality === 'high' ? '' : '-small'}.webp`;
export async function loadSurfaces(quality) { level = quality; const t = await layers(file('surfaces', quality), 4, 4); if (quality === 'low') t.anisotropy = 2; SURF.uSurf.value = t; }

export const SURF_GLSL = /* glsl */ `
  uniform highp sampler2DArray uSurf; vec3 sN = vec3(0.); float sH = .5;
  const mat2 SPIN = mat2(.766, .643, -.643, .766);
  /** Color variation around 1, with the slope in sN (across, along) and the height in sH. Two turned copies trade places, so nothing repeats. */
  #ifdef LITE
  vec3 surf1(vec2 p, float k); vec3 surf(vec2 p, float k, float mixer){ return surf1(p, k); }
  #else
  vec3 surf(vec2 p, float k, float mixer){
    vec2 dx = dFdx(p), dy = dFdy(p), q = SPIN * p * .79 + .37; mat2 S = SPIN * .79; float m = smoothstep(.38, .62, mixer);
    vec4 a = textureGrad(uSurf, vec3(p, k), dx, dy), b = textureGrad(uSurf, vec3(q, k), S * dx, S * dy), c = textureGrad(uSurf, vec3(p, k + 1.), dx, dy), d = textureGrad(uSurf, vec3(q, k + 1.), S * dx, S * dy);
    vec2 na = c.xy * 2. - 1., nb = (d.xy * 2. - 1.) * SPIN; sN = vec3(mix(na, nb, m), 0.); sH = mix(c.z, d.z, m); return pow(mix(a.rgb, b.rgb, m), vec3(2.2)) * 2.;
  }
  #endif
  #ifdef LITE
  vec3 surf1(vec2 p, float k){ vec3 c = texture(uSurf, vec3(p, k)).rgb; sN = vec3(0.); sH = clamp(c.g * 1.5 - .6, 0., 1.); return c * c * 2.; }
  #else
  vec3 surf1(vec2 p, float k){ vec2 dx = dFdx(p), dy = dFdy(p); vec4 c = textureGrad(uSurf, vec3(p, k + 1.), dx, dy); sN = vec3(c.xy * 2. - 1., 0.); sH = c.z; return pow(textureGrad(uSurf, vec3(p, k), dx, dy).rgb, vec3(2.2)) * 2.; }
  #endif
`;

/**
 * Age and weather for anything that stands around: concrete, plaster or painted steel, laid on from the side it is seen from.
 * `amount` is how much of the color varies, `bump` how rough it feels, `size` the width of one tile in metres, `streaks` how much rain has run down.
 */
export function weathered(mat, { kind = KIND.concrete, size = 5, amount = 0.8, bump = 0.5, streaks = 0.5, wall = false } = {}) {
  const prev = mat.onBeforeCompile, key = `weather-${kind}-${size}-${amount}-${bump}-${streaks}-${wall}`, was = mat.customProgramCacheKey?.call(mat); mat.defines = { ...mat.defines, ...(wall && { USE_UV: '' }), ...lite() };
  mat.onBeforeCompile = (s, r) => {
    prev?.call(mat, s, r); Object.assign(s.uniforms, SURF);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWe;').replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 we = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        we = instanceMatrix * we;
      #endif
      vWe = (modelMatrix * we).xyz; }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWe; ${SURF_GLSL} float weRough = 0.; vec3 weBump = vec3(0.);`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      { vec3 wn = normalize(cross(dFdx(vWe), dFdy(vWe))), an = abs(wn); vec2 q = an.y > .72 ? vWe.xz : an.x > an.z ? vec2(vWe.z, -vWe.y) : vec2(vWe.x, -vWe.y); vec3 d = surf1(q / ${size.toFixed(2)}, ${kind}.);
        vec2 n = sN.xy * ${bump.toFixed(2)}; weBump = an.y > .72 ? vec3(n.x, 0., -n.y) : an.x > an.z ? vec3(0., n.y, n.x) : vec3(n.x, n.y, 0.);
        #ifdef LITE
        float big = 1., run = 1.;
        #else
        float big = dot(surf1(q / ${(size * 5.3).toFixed(2)} + .21, 10.), vec3(.333)), run = an.y > .72 ? 1. : mix(1., smoothstep(.25, 1.05, dot(surf1(vec2(q.x / ${(size * 0.55).toFixed(2)}, q.y / ${(size * 6).toFixed(2)}), 10.), vec3(.333))), ${streaks.toFixed(2)});
        #endif
        diffuseColor.rgb *= mix(vec3(1.), d, ${amount.toFixed(2)}) * mix(1., big, ${(amount * 0.7).toFixed(2)}) * mix(.8, 1.04, run); weRough = (1. - dot(d, vec3(.333))) * .25 + (1. - run) * .15;
        ${wall ? `float u = vUv.x, j = abs(fract(u / 4.) - .5) * 4., line = smoothstep(1.985, 1.995, j), up = vUv.y; diffuseColor.rgb *= 1. - .8 * line; weRough += line * .2;
        #ifndef LITE
        vec3 sm = surf1(vec2(u / 9., vWe.y / 5.3), 8.); float scuff = smoothstep(1.25, 1.9, sm.g * (1.2 - abs(up - .42) * 2.2)) * .75; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.03), scuff); weRough -= scuff * .2;
        #endif
        diffuseColor.rgb *= mix(.55, 1., smoothstep(-.05, .2, up));` : ''} }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + weRough, .05, 1.);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n#ifndef LITE\nnormal = normalize(normal + (viewMatrix * vec4(weBump / (1. + length(vViewPosition) * .02), 0.)).xyz);\n#endif');
  };
  mat.customProgramCacheKey = () => `${key}-${was ?? ''}`; return mat;
}

/** The fronts of city buildings and the towers of a skyline. Only maps with a city ask for them, and until they are here everything is gray. */
export const FRONTS = { uFronts: { value: null } };
export const towers = [0, 1, 2, 3].map(() => { const c = document.createElement('canvas'); c.width = c.height = 4; c.getContext('2d').fillRect(0, 0, 4, 4); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; });
export function needFronts() {
  if (!FRONTS.uFronts.value) { const t = new THREE.DataArrayTexture(new Uint8Array(4 * 12).fill(128), 1, 1, 12); t.needsUpdate = true; FRONTS.uFronts.value = t; }
  return (asked ??= Promise.all([layers(file('fronts', level), 4, 3), new THREE.ImageLoader().loadAsync(file('towers', level))]).then(([t, im]) => { FRONTS.uFronts.value.dispose(); FRONTS.uFronts.value = t; const n = im.width / 2; towers.forEach((q, k) => { const c = document.createElement('canvas'); c.width = c.height = n; c.getContext('2d').drawImage(im, (k % 2) * n, (k >> 1) * n, n, n, 0, 0, n, n); q.dispose(); q.image = c; q.needsUpdate = true; }); }).catch((e) => { asked = null; console.warn('No building fronts', e); }));
}
