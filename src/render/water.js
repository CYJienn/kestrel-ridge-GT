import * as THREE from 'three';

/** Uniforms shared by every surface that rain touches. */
export const WATER = {
  uFine: { value: null }, uMacro: { value: null }, uCaustic: { value: null }, uClock: { value: 0 }, uRain: { value: 0 },
  uMirror: { value: null }, uMirrorVP: { value: new THREE.Matrix4() }, uMirrorOn: { value: 0 }, uSunW: { value: new THREE.Vector3(0, 1, 0) }, uSunC: { value: new THREE.Color(1, 1, 1) }, uSkyC: { value: new THREE.Color(0.5, 0.6, 0.8) },
};

export const WATER_GLSL = /* glsl */ `
  uniform sampler2D uCaustic; uniform float uClock, uRain;
  // Two drifting layers; light only gathers where both agree, so the web keeps shifting.
  float caustic(vec2 p){ float t = uClock * .055; vec2 w = vec2(sin(p.y * 5. + uClock * 1.3), cos(p.x * 4.4 - uClock * 1.1)) * .02;
    return min(texture2D(uCaustic, p * .9 + vec2(t, t * .6) + w, 1.3).r, texture2D(uCaustic, p * -.77 + vec2(.4 - t * .8, t) + w, 1.3).r); }
`;

export const MIRROR_GLSL = /* glsl */ `
  uniform sampler2D uMirror; uniform mat4 uMirrorVP; uniform float uMirrorOn;
  // Rings spreading from raindrops. Returns the slope of the water surface.
  vec2 rings(vec2 p){
    vec2 s = vec2(0.);
    for (int i = 0; i < 3; i++) {
      float k = 2.3 + float(i) * 1.35, tick = uClock * (.95 + .22 * float(i)); vec2 q = p * k + float(i) * 13.7, c = floor(q);
      float off = fract(sin(dot(c, vec2(41.3, 289.1))) * 4375.5), n = floor(tick + off), ph = fract(tick + off); vec3 h = fract(sin(vec3(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)), dot(c, vec2(113.5, 71.9))) + n * 17.13) * 43758.5453);
      if (h.z > .35 + uRain * .65) continue; vec2 r = q - c - (.32 + .36 * h.xy); float d = length(r) + 1e-4, e = (d - ph * .3) / .034;
      s += r / d * sin(e * 2.4) * exp(-e * e * .5) * (1. - ph) * (1. - ph);
    }
    return s;
  }
  // The scene mirrored in the road plane, looked up by reflected direction and stretched towards the viewer by roughness.
  vec3 mirror(vec3 r, float rough, vec3 other){
    vec4 c = uMirrorVP * vec4(r, 0.); if (uMirrorOn < .5 || c.w < .02) return other;
    vec2 uv = c.xy / c.w * .5 + .5; float lod = log2(1. + rough * 46.), sp = rough * .17; vec3 s = vec3(0.); float w = 0.;
    for (int i = -3; i <= 3; i++) { float f = float(i) / 3., k = exp(-f * f * 1.6); s += min(textureLod(uMirror, clamp(uv + vec2(0., f * sp), .002, .998), lod).rgb, vec3(12.)) * k; w += k; }
    vec2 b = smoothstep(vec2(-.02), vec2(.05), uv) * (1. - smoothstep(vec2(.95), vec2(1.02), uv));
    return mix(other, s / w, b.x * b.y);
  }
`;

/** Planar reflection: draws the scene from below the road, as a mirror lying on it would show it. */
export class RoadMirror {
  constructor(renderer, scene, scale) {
    this.renderer = renderer; this.scene = scene; this.scale = scale; this.cam = new THREE.PerspectiveCamera(); this.n = new THREE.Vector3(0, 1, 0);
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }); WATER.uMirror.value = this.rt.texture;
  }
  resize(w, h) { this.rt.setSize(Math.max(4, Math.round(w * this.scale)), Math.max(4, Math.round(h * this.scale))); }

  render(camera, point, normal, hide, show, sky) {
    const R = this.renderer, C = this.cam, n = this.n.copy(normal).normalize(), flip = (v) => v.addScaledVector(n, -2 * n.dot(v)), q = camera.getWorldQuaternion(new THREE.Quaternion());
    const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld), up = flip(new THREE.Vector3(0, 1, 0).applyQuaternion(q)), fwd = flip(new THREE.Vector3(0, 0, -1).applyQuaternion(q)), high = eye.clone().sub(point).dot(n);
    if (high < 0.05) { WATER.uMirrorOn.value = 0; return; }
    C.position.copy(eye).addScaledVector(n, -2 * high); C.up.copy(up); C.lookAt(C.position.clone().add(fwd)); C.near = camera.near; C.far = camera.far; C.updateMatrixWorld(true);
    C.projectionMatrix.copy(camera.projectionMatrix); WATER.uMirrorVP.value.multiplyMatrices(C.projectionMatrix, C.matrixWorldInverse);
    // Tilt the near plane onto the road so nothing below it is drawn.
    const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(n, point.clone().addScaledVector(n, -0.03)).applyMatrix4(C.matrixWorldInverse), v = new THREE.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant), e = C.projectionMatrix.elements;
    v.multiplyScalar(2 / v.dot(new THREE.Vector4((Math.sign(v.x) + e[8]) / e[0], (Math.sign(v.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]))); e[2] = v.x; e[6] = v.y; e[10] = v.z + 1; e[14] = v.w; C.projectionMatrixInverse.copy(C.projectionMatrix).invert();
    const was = hide.map((o) => o.visible), seen = show.map((o) => o.visible), auto = R.shadowMap.autoUpdate, target = R.getRenderTarget(), disc = sky.mat.uniforms.uDisc.value;
    hide.forEach((o) => (o.visible = false)); show.forEach((o) => (o.visible = true)); R.shadowMap.autoUpdate = false; sky.mat.uniforms.uDisc.value = 0; WATER.uMirrorOn.value = 0;
    R.setRenderTarget(this.rt); R.clear(); R.render(this.scene, C); R.setRenderTarget(target);
    hide.forEach((o, i) => (o.visible = was[i])); show.forEach((o, i) => (o.visible = seen[i])); R.shadowMap.autoUpdate = auto; sky.mat.uniforms.uDisc.value = disc; WATER.uMirrorOn.value = 1;
  }
}

/** Falling rain around the camera. Streaks lengthen and slant with the camera's own speed. */
export class Rain {
  constructor(scene, max = 5200) {
    const g = new THREE.InstancedBufferGeometry(), seed = new Float32Array(max * 4); for (let i = 0; i < seed.length; i++) seed[i] = Math.random(); this.max = max;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4)); g.instanceCount = 0;
    this.u = { uClock: WATER.uClock, uEye: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3() }, uCol: WATER.uSkyC, uPix: { value: 0.001 } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.u,
      vertexShader: `attribute vec4 aSeed; varying float vA; varying vec2 vQ; uniform float uClock, uPix; uniform vec3 uEye, uVel; const vec3 B = vec3(34., 15., 34.);
        void main(){ vec3 fall = vec3(1.1, -7.6 - 2.2 * aSeed.w, .5), p = (fract(aSeed.xyz + (fall * uClock - uEye) / B) - .5) * B; vec3 dir = fall - uVel, along = dir * .0125; along *= min(1., .85 / length(along));
          float far = length(p); vec3 side = normalize(cross(normalize(dir), normalize(p + 1e-4))); float w = max(.0016, uPix * far * .62); vec3 q = p + along * position.y + side * w * position.x;
          vA = smoothstep(1.2, 3., far) * (1. - smoothstep(11., 17., far)) * min(1., .0016 / w + .22); vQ = vec2(position.x, position.y); gl_Position = projectionMatrix * viewMatrix * vec4(uEye + q, 1.); }`,
      fragmentShader: 'varying float vA; varying vec2 vQ; uniform vec3 uCol; void main(){ float a = vA * (1. - vQ.x * vQ.x) * smoothstep(0., .3, vQ.y) * smoothstep(1., .7, vQ.y); gl_FragColor = vec4(uCol * 1.5 + .12, a * .5); }' }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 6; this.mesh.visible = false; scene.add(this.mesh); this.last = null;
  }
  update(cam, dt, height) {
    const amount = WATER.uRain.value; this.mesh.visible = amount > 0; if (!amount) { this.last = null; return; }
    this.mesh.geometry.instanceCount = Math.round(this.max * amount * amount * 0.9 + this.max * 0.08); const v = this.u.uVel.value;
    if (this.last && dt > 0) { const n = cam.position.clone().sub(this.last).divideScalar(dt); if (n.length() < 130) v.lerp(n, 0.35); } this.last = (this.last ?? new THREE.Vector3()).copy(cam.position);
    this.u.uEye.value.copy(cam.position); this.u.uPix.value = 2 * Math.tan((cam.fov * Math.PI) / 360) / height;
  }
}
