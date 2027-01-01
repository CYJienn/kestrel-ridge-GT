import * as THREE from 'three';

/**
 * Contact-hardening sun shadows: sharp where an object touches the ground, softer the further the shadow falls.
 * Each pixel first finds how far away its blockers are, then widens its filter to match the size of the sun.
 * `shadow.radius` carries the sun's apparent size in shadow-map units.
 */
export function installSoftShadows(renderer, quality) {
  const [find, blur] = { low: [0, 2], medium: [8, 14], high: [12, 24] }[quality] ?? [12, 24], chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  const calm = quality === 'low'; // so few samples would show as grain: the same ones everywhere, and a narrower edge
  // The chunk holds one getShadow() per filter type; the last is the plain one, which leaves the raw depth readable.
  const a = chunk.lastIndexOf('float getShadow('), end = /return mix\( 1\.0, shadow, shadowIntensity \);\s*\}/g; end.lastIndex = Math.max(0, a); const hit = a < 0 ? null : end.exec(chunk), b = hit ? hit.index + hit[0].length : -1;
  if (b < 0) { console.warn('Soft shadows are not available with this version of three.js.'); renderer.shadowMap.type = THREE.PCFShadowMap; return false; }
  THREE.ShaderChunk.shadowmap_pars_fragment = chunk.slice(0, a) + /* glsl */ `
    vec2 sunDisk(int i, int n, float phi){ float r = sqrt((float(i) + .5) / float(n)), t = float(i) * 2.399963 + phi; return vec2(cos(t), sin(t)) * r; }
    float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
      vec3 c = shadowCoord.xyz / shadowCoord.w, dx = dFdx(c), dy = dFdy(c);
      // Follow the slope of the receiving surface so a wide filter does not shade the surface with itself.
      float det = dx.x * dy.y - dx.y * dy.x; vec2 slope = abs(det) > 1e-14 ? clamp(vec2(dy.y * dx.z - dx.y * dy.z, dx.x * dy.z - dy.x * dx.z) / det, -1.2, 1.2) : vec2(0.);
      if (c.x < 0. || c.x > 1. || c.y < 0. || c.y > 1. || c.z > 1.) return 1.;
      c.z += shadowBias; float phi = ${calm ? '.4' : 'fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.2831853'}, sum = 0., n = 0., px = 1. / shadowMapSize.x, reach = max(shadowRadius * .05, px * 2.);
      ${calm ? '' : `for (int i = 0; i < ${find}; i++) { vec2 o = sunDisk(i, ${find}, phi) * reach; float d = textureLod(shadowMap, c.xy + o, 0.).r; if (d < c.z + dot(o, slope)) { sum += d; n += 1.; } }
      if (n < .5) return 1.;`}
      float wide = ${calm ? 'px * .9' : 'clamp((c.z - sum / n) * shadowRadius, px * 1.3, reach)'}, lit = 0.;
      for (int i = 0; i < ${blur}; i++) { vec2 o = sunDisk(i, ${blur}, phi + 1.7) * wide; ${calm ? 'vec2 g = (c.xy + o) * shadowMapSize - .5, f = fract(g); g = (floor(g) + .5) * px; vec4 t = step(vec4(c.z + dot(o, slope)), vec4(textureLod(shadowMap, g, 0.).r, textureLod(shadowMap, g + vec2(px, 0.), 0.).r, textureLod(shadowMap, g + vec2(0., px), 0.).r, textureLod(shadowMap, g + px, 0.).r)); lit += mix(mix(t.x, t.y, f.x), mix(t.z, t.w, f.x), f.y);' : 'lit += step(c.z + dot(o, slope), textureLod(shadowMap, c.xy + o, 0.).r);'} }
      vec2 q = abs(c.xy - .5) * 2.; float edge = smoothstep(.9, 1., max(q.x, q.y));
      return mix(1., mix(lit / ${blur}., 1., edge), shadowIntensity);
    }

  ` + chunk.slice(b);
  renderer.shadowMap.type = THREE.BasicShadowMap; return true;
}

/**
 * Light passing through thin leaves and blades (subsurface scattering). `directLight` still holds the sun,
 * with its shadow applied, when this runs.
 */
export const THIN = (strength, tint = 'vec3(1.3, 1.25, .45)') => /* glsl */ `#include <lights_fragment_end>
  #if NUM_DIR_LIGHTS > 0
  { vec3 tl = normalize(directLight.direction + normal * .35); float through = pow(saturate(dot(geometryViewDir, -tl)), 3.) * 1.5 + saturate(.5 - .5 * dot(normal, directLight.direction)) * .45;
    reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * ${tint} * through * ${strength.toFixed(3)}; }
  #endif`;
