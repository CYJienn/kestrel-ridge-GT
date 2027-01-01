import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/**
 * Soft shade where things meet: under cars, along walls, between rows of seats. It is worked out from the depth of the picture, at half
 * the size, with points spread from a hand's width to two metres around each place, and smoothed without crossing edges.
 */
export class Shade extends Pass {
  constructor(camera, { taps = 12, strength = 1 } = {}) {
    super(); this.camera = camera; this.half = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); const v = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
    this.find = new FullScreenQuad(new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tDepth: { value: null }, uInv: { value: new THREE.Matrix4() }, uP: { value: new THREE.Vector4() }, uPx: { value: new THREE.Vector2() } }, vertexShader: v, fragmentShader: `varying vec2 vUv; uniform highp sampler2D tDepth; uniform mat4 uInv; uniform vec4 uP; uniform vec2 uPx;
      vec3 at(vec2 uv){ vec4 c = uInv * vec4(uv * 2. - 1., textureLod(tDepth, uv, 0.).r * 2. - 1., 1.); return c.xyz / c.w; }
      void main(){
        vec3 p = at(vUv); if (p.z < -95.) { gl_FragColor = vec4(1., min(-p.z, 6e4), 0., 1.); return; }
        vec3 r = at(vUv + vec2(uPx.x, 0.)) - p, l = p - at(vUv - vec2(uPx.x, 0.)), t = at(vUv + vec2(0., uPx.y)) - p, b = p - at(vUv - vec2(0., uPx.y)), n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
        float phi = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.2831853, sum = 0., big = min(uP.x * 2.1 / -p.z, .22);
        for (int i = 0; i < ${taps}; i++) { float f = (float(i) + .5) / ${taps}., a = float(i) * 2.399963 + phi, d = big * f * f + uPx.y * 1.5; vec2 q = vUv + vec2(cos(a) * uP.y, sin(a)) * d; vec3 s = at(q) - p; float k = dot(s, s), reach = d * -p.z / uP.x; sum += max(0., dot(s, n) - .012 - .0016 * -p.z) / (k + .03) * smoothstep(3.4, 1., sqrt(k) / (reach + .25)) * reach * 1.4; }
        gl_FragColor = vec4(mix(clamp(1. - sum / ${taps}. * 2.1, 0., 1.), 1., smoothstep(35., 95., -p.z)), -p.z, 0., 1.);
      }` }));
    this.lay = new FullScreenQuad(new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tDiffuse: { value: null }, tAO: { value: null }, tDepth: { value: null }, uPx: { value: new THREE.Vector2() }, uZ: { value: new THREE.Vector2() }, uK: { value: strength } }, vertexShader: v, fragmentShader: `varying vec2 vUv; uniform sampler2D tDiffuse, tAO; uniform highp sampler2D tDepth; uniform vec2 uPx, uZ; uniform float uK;
      void main(){ vec4 c = texture2D(tDiffuse, vUv); float d = textureLod(tDepth, vUv, 0.).r, z = uZ.x * uZ.y / (uZ.y - d * (uZ.y - uZ.x)), s = 1e-4, w = 1e-4; vec2 g = floor(vUv / uPx - .5);
        for (int y = -1; y < 3; y++) for (int x = -1; x < 3; x++) { vec2 q = texture2D(tAO, (g + vec2(float(x), float(y)) + .5) * uPx).rg; float e = (q.y - z) / z, k = 1. / (1. + 27000. * e * e); s += q.x * k; w += k; }
        // A thin thing that covers only a part of this spot says nothing about the light here.
        vec2 o = .5 * uPx; vec4 f = vec4(textureLod(tDepth, vUv + vec2(o.x, 0.), 0.).r, textureLod(tDepth, vUv - vec2(o.x, 0.), 0.).r, textureLod(tDepth, vUv + vec2(0., o.y), 0.).r, textureLod(tDepth, vUv - vec2(0., o.y), 0.).r), g4 = uZ.x * uZ.y / (uZ.y - f * (uZ.y - uZ.x)); float solid = dot(step(g4, vec4(z * 1.06)), vec4(1.)); if (solid < 1.5) { s = w; }
        float a = s / w, l = dot(c.rgb, vec3(.3, .59, .11)); a = mix(1., a, uK * mix(1., .55, smoothstep(.15, 1.1, l))); gl_FragColor = vec4(c.rgb * mix(vec3(a), vec3(1.), .12 * (1. - a) * vec3(1.2, .9, .6)), c.a); }` }));
  }
  setSize(w, h) { this.half.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1)); }
  render(R, write, read) {
    const C = this.camera, f = this.find.material.uniforms, l = this.lay.material.uniforms, P = C.projectionMatrix.elements; f.tDepth.value = l.tDepth.value = read.depthTexture; f.uInv.value.copy(C.projectionMatrixInverse); f.uP.value.set(P[5] * 0.5, P[0] / P[5], 0, 0); f.uPx.value.set(1 / this.half.width, 1 / this.half.height);
    R.setRenderTarget(this.half); this.find.render(R); l.tDiffuse.value = read.texture; l.tAO.value = this.half.texture; l.uPx.value.copy(f.uPx.value); l.uZ.value.set(C.near, C.far); R.setRenderTarget(this.renderToScreen ? null : write); this.lay.render(R);
  }
  dispose() { this.half.dispose(); for (const q of [this.find, this.lay]) { q.material.dispose(); q.dispose(); } }
}
