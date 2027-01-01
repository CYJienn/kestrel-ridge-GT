import * as THREE from 'three';

export const TIMES = {
  midday: { label: 'Midday', az: 2.35, el: 0.82, sun: [1, 0.95, 0.86], power: 4.6, zenith: [0.06, 0.19, 0.52], horizon: [0.4, 0.56, 0.74], cloud: 0.46, cloudCol: [1, 1, 1], env: 0.62, fog: 0.00026, exposure: 0.84, soft: 0.024 },
  golden: { label: 'Golden hour', az: 2.15, el: 0.15, sun: [1, 0.62, 0.32], power: 4.6, zenith: [0.1, 0.19, 0.42], horizon: [0.9, 0.58, 0.34], cloud: 0.4, cloudCol: [1, 0.8, 0.66], env: 0.72, fog: 0.00034, exposure: 1.02, soft: 0.03, warm: [1.1, 0.985, 0.84] },
  overcast: { label: 'Overcast', az: 1.9, el: 0.75, sun: [0.9, 0.95, 1], power: 0.85, zenith: [0.33, 0.38, 0.44], horizon: [0.56, 0.6, 0.64], cloud: 0.95, cloudCol: [0.72, 0.76, 0.8], env: 1.0, fog: 0.0005, exposure: 0.86, soft: 0.11 },
  // Only for a map that is always raced at night. The light comes from lamps high above the road, and the glow of the city lies on the clouds.
  night: { label: 'Night', az: 2.6, el: 1.12, sun: [0.93, 0.97, 1], power: 4.6, zenith: [0.0035, 0.005, 0.013], horizon: [0.034, 0.028, 0.042], cloud: 0.5, cloudCol: [0.06, 0.05, 0.062], night: 1, env: 1.15, fog: 0.0019, exposure: 1, soft: 0.013 },
};

/**
 * Photographed skies (Poly Haven, CC0), packed by tools/skies.py. `sun` is where the sun stands in the picture and `low` how high it
 * stands there compared to the light in the scene: near the horizon the picture is stretched by that much. `gain` is its brightness.
 */
const SKIES = {
  midday: { sun: 0.5952, low: 1, gain: 1, horizon: [0.438, 0.47, 0.57], zenith: [0.413, 0.465, 0.633] },
  golden: { sun: 0.7026, low: 0.55, gain: 0.92, horizon: [0.86, 0.72, 0.62], zenith: [0.245, 0.38, 0.637] },
  overcast: { sun: -0.2086, low: 1, gain: 0.4, horizon: [0.789, 0.738, 0.685], zenith: [1.764, 1.746, 1.761] },
};
const loaded = new Map();
/** Which photograph belongs to this time and weather: rain falls from a gray sky at any time of the day. */
export const skyFor = (time, rain) => (time === 'night' ? null : rain ? 'overcast' : SKIES[time] ? time : 'midday');
export async function loadSky(kind, small = false) {
  if (!kind) return null; const key = `${kind}${small ? '-small' : ''}`; if (!loaded.has(key)) loaded.set(key, new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}sky/${key}.webp`).then((t) => { t.wrapS = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.userData = { ...SKIES[kind], kind }; return t; }).catch((e) => { loaded.delete(key); throw e; })); return loaded.get(key);
}

export function createSky(renderer, scene, time, noise, photo = null, rain = 0, haze = [1, 1, 1]) {
  const P = { ...(TIMES[time] ?? TIMES.midday) }; const S = photo?.userData; if (rain) { if (S?.kind === 'overcast') { P.power = 1.5; P.sun = [0.95, 0.97, 1]; P.soft = 0.09; P.env = 0.95; P.exposure = 0.92; P.el = Math.max(P.el, 0.5); } else P.power *= 1 - 0.2 * rain; P.fog += 0.00035 * rain; P.exposure *= 1 - 0.06 * rain; P.zenith = P.zenith.map((v, i) => v + ([0.3, 0.34, 0.38][i] - v) * 0.6 * rain); } if (S) { P.horizon = S.horizon.map((v) => v * S.gain); P.zenith = S.zenith.map((v) => v * S.gain); }
  const dir = new THREE.Vector3(Math.sin(P.az) * Math.cos(P.el), Math.sin(P.el), Math.cos(P.az) * Math.cos(P.el)).normalize();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uSun: { value: dir }, uSunCol: { value: new THREE.Vector3(...P.sun) }, uZen: { value: new THREE.Vector3(...P.zenith) }, uHor: { value: new THREE.Vector3(...P.horizon) },
      uCloud: { value: P.cloud }, uCloudCol: { value: new THREE.Vector3(...P.cloudCol) }, uNoise: { value: noise }, uTime: { value: 0 }, uDisc: { value: 1 }, uGround: { value: 0 }, uPhoto: { value: photo }, uUse: { value: S?.gain ?? 0 }, uLow: { value: S?.low ?? 1 }, uRainy: { value: S?.kind === 'overcast' ? 0 : rain }, uTurn: { value: (S?.sun ?? 0) - (Math.PI / 2 - P.az) }, uNight: { value: P.night ?? 0 },
    },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }',
    fragmentShader: `
      varying vec3 vD; uniform vec3 uSun, uSunCol, uZen, uHor, uCloudCol; uniform float uCloud, uTime, uDisc, uGround, uUse, uLow, uTurn, uRainy, uNight; uniform sampler2D uNoise, uPhoto;
      float fbm(vec2 p){ return texture2D(uNoise, p).g * .56 + texture2D(uNoise, p * 2.7 + .31).g * .28 + texture2D(uNoise, p * 7.3 + .7).g * .16; }
      void main(){
        vec3 d = normalize(vD);
        if (uUse > 0.) {
          float e = asin(clamp(max(d.y, .012), -1., 1.)); e *= mix(uLow, 1., smoothstep(0., .9, e)); vec2 uv = vec2(fract((atan(d.z, d.x) + uTurn) / 6.2831853 + .5), (e / 3.14159265 + .02) / .52);
          vec3 q = pow(textureLod(uPhoto, uv, 0.).rgb, vec3(2.2)); q = min(q / max(1. - q, .004) / .8, vec3(uDisc > .5 ? 60. : 5.)) * uUse; q = mix(uHor, q, smoothstep(-.01, .06, d.y));
          float ql = dot(q, vec3(.3, .55, .15)); q = mix(q, mix(vec3(ql), vec3(.46, .5, .54), .45) * vec3(.94, 1., 1.05), uRainy * .8 * (1. - smoothstep(2., 8., ql)));
          if (uGround > .5) q = mix(q, uHor * .16 + vec3(.012, .01, .004), smoothstep(.02, -.05, d.y));
          gl_FragColor = vec4(q, 1.); return;
        }
        float h = max(d.y, 0.), mu = max(dot(d, uSun), 0.);
        vec3 c = mix(uHor, uZen, 1. - exp(-h * 3.4));
        c += uSunCol * (pow(mu, 7.) * .1 + pow(mu, 48.) * .22) * (1. - uCloud * .72) * (1. - uNight);
        if (d.y > .012) {
          vec2 p = d.xz / (d.y + .13) * .055 + uTime * vec2(.00022, .0001);
          float n = fbm(p), cov = smoothstep(1.02 - uCloud * .82, 1.3 - uCloud * .8, n * 1.5);
          float lit = clamp((fbm(p + uSun.xz * .012) - n) * -3.2 + .62, 0., 1.);
          vec3 cc = uCloudCol * mix(.46, 1.12, lit) + uSunCol * pow(mu, 14.) * .5 * (1. - cov) * (1. - uNight);
          c = mix(c, mix(uHor, cc, .84), cov * smoothstep(.012, .17, d.y) * .94);
        }
        float disc = smoothstep(.99985, .99994, dot(d, uSun));
        c += uSunCol * disc * 28. * uDisc * (1. - uCloud * .7) * (1. - uNight);
        if (uNight > .5 && uGround > .5) { // what paint and glass mirror at night: two rows of lamps beside the road and the soft light they throw back
          float a = atan(d.x, d.z), row = smoothstep(.05, .0, abs(d.y - .42 - .12 * cos(a * 2.))) , lamp = smoothstep(.55, .8, cos(a * 26.)); c += vec3(.9, .96, 1.05) * (row * lamp * 7. + .16 * smoothstep(-.1, .5, d.y) * (1. - .5 * d.y)) + vec3(1., .62, .34) * .22 * smoothstep(.16, .0, abs(d.y - .03)); }
        if (uGround > .5) c = mix(c, uNight > .5 ? vec3(.07, .07, .075) : vec3(.075, .085, .05), smoothstep(.02, -.05, d.y));
        gl_FragColor = vec4(c, 1.);
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
  dome.frustumCulled = false; dome.renderOrder = -10; scene.add(dome);

  // Bake the sky into the environment map that lights every surface.
  const pm = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene(), em = mat.clone();
  em.uniforms.uNoise.value = noise; em.uniforms.uPhoto.value = photo; em.uniforms.uDisc.value = 0; em.uniforms.uGround.value = 1; em.depthTest = false;
  em.vertexShader = 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), em));
  const env = pm.fromScene(envScene, 0, 0.1, 100); pm.dispose(); envScene.children[0].geometry.dispose(); em.dispose();
  scene.environment = env.texture; scene.environmentIntensity = P.env;
  scene.fog = new THREE.FogExp2(new THREE.Color(...P.horizon.map((v, i) => v * haze[i])), P.fog);

  const sun = new THREE.DirectionalLight(new THREE.Color(...P.sun), P.power);
  sun.castShadow = true; scene.add(sun, sun.target);
  return {
    preset: P, dir, sun, mat, dome,
    /** Keep the shadow box centred just ahead of the camera, snapped to texels to stop shimmer. */
    follow(focus, size) {
      const c = sun.shadow.camera, texel = (size * 2) / sun.shadow.mapSize.x;
      const right = new THREE.Vector3(0, 1, 0).cross(dir).normalize(), up = dir.clone().cross(right);
      const a = Math.round(focus.dot(right) / texel) * texel, b = Math.round(focus.dot(up) / texel) * texel;
      const p = right.multiplyScalar(a).add(up.multiplyScalar(b)).add(dir.clone().multiplyScalar(focus.dot(dir)));
      sun.target.position.copy(p); sun.position.copy(p).addScaledVector(dir, 260);
      sun.shadow.radius = ((c.far - c.near) * P.soft) / (size * 2); // width of the soft edge per unit of depth
      if (c.right !== size) { c.left = c.bottom = -size; c.right = c.top = size; c.near = 20; c.far = 520; c.updateProjectionMatrix(); }
    },
    dispose() { env.dispose(); dome.geometry.dispose(); mat.dispose(); },
  };
}
