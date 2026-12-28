import * as THREE from 'three';

// Surface maps drawn once by the graphics card from procedural noise. No image files are involved.
//   fine    2 m tile of asphalt: RG surface slope (normal map), B stone height, A stone brightness
//   macro   16 m tile of wear:   RG long-wave slope, B cracks, A stains and polish (roughness)
//   caustic light focused by moving water
const BAKE = /* glsl */ `
  varying vec2 vUv; uniform int uMode; uniform float uPx;
  uvec3 pcg(uvec3 v){ v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }
  vec3 H(vec2 c, float s){ return vec3(pcg(uvec3(uint(c.x), uint(c.y), uint(s)))) / 4294967295.; }
  // Tiling cellular noise: nearest distance, second nearest, and two random values for the nearest cell.
  vec4 cells(vec2 uv, float n, float s){
    vec2 q = uv * n, c = floor(q), f = q - c; float a = 9., b = 9.; vec2 id = vec2(0.);
    for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { vec2 o = vec2(float(x), float(y)); vec3 h = H(mod(c + o + n, n), s); float d = length(o + h.xy - f); if (d < a) { b = a; a = d; id = vec2(h.z, fract(h.x * 7.31 + h.y * 3.17)); } else if (d < b) b = d; }
    return vec4(a, b, id);
  }
  float vn(vec2 uv, float n, float s){ vec2 q = uv * n, c = floor(q), f = q - c; f = f * f * (3. - 2. * f); return mix(mix(H(mod(c, n), s).x, H(mod(c + vec2(1., 0.), n), s).x, f.x), mix(H(mod(c + vec2(0., 1.), n), s).x, H(mod(c + 1., n), s).x, f.x), f.y); }
  float fbm(vec2 uv, float n, float s){ float a = .5, r = 0.; for (int i = 0; i < 5; i++) { r += a * vn(uv, n, s + float(i)); a *= .5; n *= 2.; } return r / .97; }
  // Crushed stone of three sizes bedded in bitumen.
  vec2 stones(vec2 uv){
    vec2 w = uv + (vec2(vn(uv, 220., 3.), vn(uv, 220., 4.)) - .5) * .0022, r = vec2(0., .5);
    vec4 A = cells(w, 168., 11.), B = cells(w, 270., 12.), C = cells(uv, 560., 13.);
    float ra = .36 + .24 * A.z, a = (1. - smoothstep(ra * .5, ra, A.x)) * (.72 + .28 * A.w) * step(.18, A.w);
    float rb = .36 + .2 * B.z, b = (1. - smoothstep(rb * .45, rb, B.x)) * (.5 + .3 * B.w), c = (1. - smoothstep(.1, .5, C.x)) * .3;
    r = a > b ? vec2(a, A.z) : vec2(b, B.z); r = c > r.x ? vec2(c, C.z) : r;
    r.x += (vn(uv, 900., 5.) - .5) * .07; return r;
  }
  float swell(vec2 uv){ return fbm(uv, 7., 21.); }
  void main(){
    vec2 uv = vUv, e = vec2(uPx, 0.);
    if (uMode == 0) {
      vec2 s = stones(uv); vec2 g = vec2(stones(uv - e.xy).x - stones(uv + e.xy).x, stones(uv - e.yx).x - stones(uv + e.yx).x) * .0021 / (4. * uPx);
      gl_FragColor = vec4(clamp(g * .5 + .5, 0., 1.), clamp(s.x, 0., 1.), s.y);
    } else if (uMode == 1) {
      vec2 g = vec2(swell(uv - e.xy * 4.) - swell(uv + e.xy * 4.), swell(uv - e.yx * 4.) - swell(uv + e.yx * 4.)) * .012 / (8. * uPx * 16.);
      vec2 w = uv + (vec2(fbm(uv, 12., 31.), fbm(uv, 12., 41.)) - .5) * .11 + (vec2(vn(uv, 210., 51.), vn(uv, 210., 52.)) - .5) * .005;
      vec4 A = cells(w, 5., 61.), B = cells(w, 40., 62.);
      float crack = (1. - smoothstep(.003, .013, A.y - A.x)) * smoothstep(.5, .6, fbm(uv, 5., 71.));
      crack = max(crack, (1. - smoothstep(.02, .085, B.y - B.x)) * smoothstep(.63, .7, fbm(uv, 4., 81.)) * .85);
      gl_FragColor = vec4(clamp(g * 6. + .5, 0., 1.), crack, fbm(uv, 6., 91.) * .65 + fbm(uv, 48., 95.) * .35);
    } else {
      vec2 w = uv + (vec2(fbm(uv, 5., 101.), fbm(uv, 5., 111.)) - .5) * .13; vec4 A = cells(w, 6., 121.), B = cells(w, 11., 122.);
      float a = 1. - smoothstep(0., .34, A.y - A.x), b = 1. - smoothstep(0., .4, B.y - B.x);
      gl_FragColor = vec4(vec3(pow(a, 4.) * .8 + pow(b, 5.) * .35 + a * .08), 1.);
    }
  }`;

export function bakeMaps(renderer, quality) {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { uMode: { value: 0 }, uPx: { value: 0 } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: BAKE }));
  quad.frustumCulled = false; const cam = new THREE.Camera(), old = renderer.getRenderTarget(), big = quality === 'low' ? 1024 : 2048;
  const bake = (mode, size) => {
    const rt = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: quality === 'low' ? 4 : 16 });
    quad.material.uniforms.uMode.value = mode; quad.material.uniforms.uPx.value = 1 / size; renderer.setRenderTarget(rt); renderer.render(quad, cam); return rt.texture;
  };
  const out = { fine: bake(0, big), macro: bake(1, big), caustic: bake(2, 512) };
  renderer.setRenderTarget(old); quad.geometry.dispose(); quad.material.dispose(); return out;
}
