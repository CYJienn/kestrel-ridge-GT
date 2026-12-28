import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Track } from './sim/track.js';
import { KESTREL_RIDGE } from './sim/circuit.js';
import { Race, DT } from './sim/race.js';
import { Driver } from './sim/ai.js';
import { clamp } from './sim/math.js';
import { noiseTexture } from './render/textures.js';
import { createSky, loadPhotoSky } from './render/sky.js';
import { buildWorld } from './render/world.js';
import { CarFleet, buildCockpit } from './render/car.js';
import { loadCarModel } from './render/model.js';
import { Reflections } from './render/reflections.js';
import { bakeMaps } from './render/maps.js';
import { installSoftShadows } from './render/shadows.js';
import { WATER, RoadMirror, Rain } from './render/water.js';
import { Flames } from './render/fire.js';
import { Effects } from './render/effects.js';
import { CameraRig, VIEWS } from './render/cameras.js';
import { Sound } from './audio.js';
import { Input } from './input.js';
import { Hud, fmt } from './ui/hud.js';
import { Screens, loadSettings, saveSettings } from './ui/screens.js';

const WET = { dry: 0, damp: 0.5, wet: 1, rain: 0.8 }, RAIN = { rain: 0.7 }, BEST = 'krgt.best';
// Runs on linear HDR light, just before the ACES filmic curve in OutputPass.
const GRADE = {
  uniforms: { tDiffuse: { value: null }, uBlur: { value: 0 }, uTime: { value: 0 }, uC: { value: new THREE.Vector2(0.5, 0.55) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uBlur, uTime; uniform vec2 uC;
    void main(){ vec2 d = vUv - uC; float r = length(d * vec2(1., .85)), k = uBlur * smoothstep(.2, .75, r); vec3 c = texture2D(tDiffuse, vUv).rgb;
      if (k > .001) { for (int i = 1; i < 8; i++) c += texture2D(tDiffuse, vUv - d * k * float(i) / 7.).rgb; c /= 8.; }
      // Filmic contrast around mid grey in stops, cool shadows and warm highlights.
      c = max(c, vec3(1e-5)); float l = dot(c, vec3(.2126, .7152, .0722)); c = max(mix(vec3(l), c, 1.09), vec3(1e-5)); c = .18 * pow(c / .18, vec3(1.07)); c *= mix(vec3(.955, 1., 1.06), vec3(1.025, 1., .965), smoothstep(.02, .7, l));
      c *= 1. - .3 * smoothstep(.45, 1.05, r); c *= 1. + (fract(sin(dot(vUv + uTime, vec2(12.9898, 78.233))) * 43758.5453) - .5) * .022; gl_FragColor = vec4(c, 1.); }`,
};

class Game {
  constructor() { this.s = loadSettings(); this.state = 'menu'; this.acc = 0; this.fps = 60; this.debug = false; this.scale = 1; this.slow = 0; this.t = 0; }

  async init() {
    const say = async (t) => { document.getElementById('load-text').textContent = t; await new Promise((r) => setTimeout(r, 16)); };
    await Promise.race([Promise.all(['500 20px', '700 20px', 'italic 800 40px'].map((f) => document.fonts.load(`${f} "Barlow Condensed"`))), new Promise((r) => setTimeout(r, 2500))]);
    const Q = this.s.quality, canvas = document.getElementById('view');
    const R = (this.renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance', antialias: false, stencil: false }));
    R.shadowMap.enabled = true; installSoftShadows(R, Q); R.toneMapping = THREE.ACESFilmicToneMapping; R.info.autoReset = false;
    this.scene = new THREE.Scene();
    await say('Surveying the circuit'); this.track = new Track(KESTREL_RIDGE, { wet: WET[this.s.weather], rain: RAIN[this.s.weather] ?? 0 }); this.noise = noiseTexture();
    const maps = bakeMaps(R, Q); WATER.uFine.value = maps.fine; WATER.uMacro.value = maps.macro; WATER.uCaustic.value = maps.caustic;
    await say('Loading the car and sky'); [this.model, this.photo] = await Promise.all([loadCarModel(Q), loadPhotoSky()]);
    await say('Setting the light'); this.setSky();
    await say('Planting trees and building stands'); this.world = buildWorld(R, this.scene, this.track, this.noise, Q);
    await say('Rolling out the cars'); this.mirror = Q === 'low' ? null : new Reflections(R, this.scene, { size: Q === 'high' ? 256 : 128, faces: Q === 'high' ? 2 : 1 }); this.road = Q === 'low' ? null : new RoadMirror(R, this.scene, Q === 'high' ? 0.5 : 0.35); this.rain = new Rain(this.scene, { low: 2600, medium: 4200, high: 6000 }[Q]); this.fire = new Flames(this.scene, this.noise); this.rig = new CameraRig(this.track); this.fx = new Effects(this.scene, this.track); this.fx.light = this.sky.preset.lit ?? 1;
    this.cockpit = buildCockpit(); this.sound = new Sound(); this.sound.volume = this.s.volume; this.input = new Input(); this.hud = new Hud(this.track);
    this.screens = new Screens(this.s, { start: () => this.start(), resume: () => this.resume(), restart: () => this.start(), quit: () => this.menu(), telemetry: () => this.exportTelemetry(), setting: (k) => this.changed(k), bindWheel: (say2, stop) => this.input.bind(say2, stop) });

    const samples = { low: 0, medium: 2, high: 4 }[Q], rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples });
    this.comp = new EffectComposer(R, rt); this.comp.addPass(new RenderPass(this.scene, this.rig.cam)); if (Q !== 'low') this.comp.addPass((this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.55, 1.35)));
    this.comp.addPass((this.grade = new ShaderPass(GRADE))); this.comp.addPass(new OutputPass());
    addEventListener('resize', () => this.resize()); this.resize();
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'drive') this.pause(); });
    this.menu(); await say('Warming the tires'); this.render(0, 1 / 60);
    document.getElementById('loading').classList.add('gone'); setTimeout(() => document.getElementById('loading').remove(), 700);
    this.last = performance.now(); R.setAnimationLoop((t) => this.frame(t));
  }

  setSky() {
    if (this.sky) { this.scene.remove(this.sky.dome, this.sky.sun, this.sky.sun.target); this.sky.sun.shadow.map?.dispose(); this.sky.sun.dispose(); this.sky.dispose(); }
    this.sky = createSky(this.renderer, this.scene, this.s.time, this.noise, this.photo, RAIN[this.s.weather] ?? 0); const m = { low: 1024, medium: 2048, high: 4096 }[this.s.quality]; this.sky.sun.shadow.mapSize.set(m, m); this.sky.sun.shadow.bias = -0.00006; this.sky.sun.shadow.normalBias = 0.02;
    const P = this.sky.preset, sc = P.env * 0.5; WATER.uRain.value = RAIN[this.s.weather] ?? 0; WATER.uSunW.value.copy(this.sky.dir); WATER.uSunC.value.setRGB(...P.sun).multiplyScalar(P.power); WATER.uSkyC.value.setRGB(...P.horizon.map((v, i) => (v + P.zenith[i]) * sc));
    this.renderer.toneMappingExposure = this.sky.preset.exposure; this.head = this.s.time === 'midday' ? 0 : 1; if (this.fx) this.fx.light = { midday: 1, golden: 0.72, overcast: 0.62 }[this.s.time];
  }

  changed(k) {
    if (k === 'time') this.setSky(); if (k === 'weather') { this.track.setWet(WET[this.s.weather], RAIN[this.s.weather] ?? 0); this.setSky(); this.world.setWet(); this.fx.line.geometry.attributes.aL.needsUpdate = true; if (this.state === 'menu') this.menu(true); }
    if (k === 'quality') location.reload(); if (k === 'volume') this.sound.volume = this.s.volume; if (this.race && this.state !== 'menu') this.applyAids();
  }
  applyAids() { const a = this.race.playerEntry.car.assist; for (const k of ['abs', 'tc', 'esc', 'auto']) a[k] = this.s[k]; }

  setRace(opt) {
    this.fleet?.dispose();
    this.race = new Race(this.track, opt); this.fleet = new CarFleet(this.scene, this.race.entries, this.noise, this.model, this.mirror); this.fresh = true; this.fleet.snapshot(); this.fx.clear(); this.fire.clear(); this.plane = null; this.rig.cut(); this.acc = 0;
  }

  menu(keep = false) {
    this.state = 'menu'; this.hud?.show(false); document.getElementById('debug').hidden = true; this.setRace({ mode: 'race', rivals: 7, laps: 99, level: 'pro', aiPlayer: true, seed: (Math.random() * 1e6) | 0, fuel: 60 });
    this.race.goAt = this.race.hold = 0; this.focus = this.race.entries[0]; if (!keep) this.screens.menu(); this.world.setLights(0); this.input.capture = false;
  }

  start() {
    this.sound.start(); const s = this.s; this.screens.close(); this.setRace({ mode: s.mode, laps: s.laps, rivals: s.rivals, level: s.level, wear: s.wear, seed: (Math.random() * 1e6) | 0 });
    this.applyAids(); this.state = 'drive'; this.hud.show(true); this.hud.rows.length = 0; document.getElementById('tower').replaceChildren(); this.hud.secState = ['', '', '']; this.hud.sec.forEach((q) => (q.className = '')); this.view = s.view; this.input.capture = true; this.input.steer = 0; this.input.pressed.clear();
    this.tele = { cur: [], last: null, best: null, laps: [] }; this.ref = null; try { const b = JSON.parse(localStorage.getItem(BEST) || 'null'); if (b && b.w === s.weather) { this.ref = b; } } catch { /* ignore */ }
    this.finishT = 0; document.getElementById('view').focus({ preventScroll: true }); this.hud.hint(s.mode === 'race' ? 'Hold the brake. Go when the red lights go out.' : ''); setTimeout(() => this.hud.hint(''), 7000);
  }
  pause() { if (this.state !== 'drive') return; this.state = 'paused'; this.input.capture = false; this.screens.pause({ trace: this.tele.last ? { last: this.tele.last, best: this.tele.best, L: this.track.L } : null }); }
  resume() { this.screens.close(); this.state = 'drive'; this.input.capture = true; this.last = performance.now(); document.getElementById('view').focus({ preventScroll: true }); }

  resize() { const w = innerWidth, h = innerHeight, pr = Math.min(devicePixelRatio, { low: 0.8, medium: 1.1, high: 1.6 }[this.s.quality]) * this.scale; this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false); this.comp.setPixelRatio(pr); this.comp.setSize(w, h); this.bloom?.setSize(w * pr * 0.5, h * pr * 0.5); this.rig.cam.aspect = w / h; this.rig.cam.updateProjectionMatrix(); this.fx.pm.uniforms.uH.value = h * pr; this.road?.resize(w * pr, h * pr); this.pxH = h * pr; }

  frame(now) {
    const gap = Math.max(0.001, (now - this.last) / 1000), dt = Math.min(0.1, gap); // a frame's timestamp can predate `last`
    this.last = now; this.fps += (1 / dt - this.fps) * 0.05;
    // Lower the render resolution if the frame rate stays below 48. Long gaps mean the browser throttled the tab, not a slow PC.
    if (this.state !== 'paused' && gap < 0.25) { this.slow = dt > 1 / 48 ? this.slow + dt : Math.max(0, this.slow - dt * 0.6); if (this.slow > 2.5 && this.scale > 0.62) { this.scale -= 0.12; this.slow = 0; this.resize(); } }
    this.update(dt); this.render(now, dt); this.input.endFrame();
  }

  update(dt) {
    const I = this.input, drive = this.state === 'drive';
    I.poll();
    if (I.hit('Escape', 'KeyP')) { if (drive) this.pause(); else if (this.state === 'paused') this.resume(); }
    if (this.state === 'paused') return;
    const me = this.race.playerEntry, car = me.car;
    if (drive) {
      if (I.hit('KeyC')) { this.s.view = this.view = VIEWS[(VIEWS.indexOf(this.view) + 1) % VIEWS.length]; saveSettings(this.s); this.rig.cut(); }
      if (I.hit('KeyR') && !me.driver && this.race.running) { this.race.recover(car); me.invalid = true; this.rig.cut(); I.steer = 0; }
      if (I.hit('KeyT', 'F3')) { this.debug = !this.debug; document.getElementById('debug').hidden = !this.debug; }
      if (I.hit('BracketLeft', 'BracketRight')) car.brakeBias = clamp(car.brakeBias + (I.hit('BracketRight') ? 0.005 : -0.005), 0.48, 0.68);
    }
    this.acc = Math.min(this.acc + dt, DT * 10); let n = 0;
    while (this.acc >= DT) {
      this.fleet.snapshot();
      if (drive && !me.driver) { const sh = I.apply(car, DT, this.s); if (sh.up) this.doShift(car, 1); if (sh.down) this.doShift(car, -1); }
      this.race.step(DT); this.fx.emit(this.race.cars, this.rig.cam.position, DT); this.events(); if (drive) this.record(DT); this.acc -= DT; n++;
    }
    if (drive) { const w = car.wheels; I.rumble(car.absActive ? 0.25 : 0, Math.max(0, ...w.map((q) => (q.surf.type === 1 ? 0.55 : q.surf.type === 2 || q.surf.type === 3 ? 0.35 : 0))) * clamp(car.speed / 20, 0, 1)); if (me.done) { this.finishT += dt; if (this.finishT > 4 && this.screens.open !== 'Results') { this.screens.results(this.race); this.hud.show(false); } else if (this.screens.open === 'Results' && (this.resT = (this.resT || 0) + dt) > 0.5) { this.resT = 0; this.screens.fillResults(this.race); } } }
    this.fx.update(dt);
  }
  doShift(car, d) { if (car.shift(d)) this.sound.burst(d > 0 ? 900 : 600, 0.05, 0.16, 'bandpass'); }

  events() {
    const me = this.race.playerEntry, H = this.hud, live = this.state === 'drive';
    for (const e of this.race.drain()) {
      if (e.type === 'hit') { if (e.v > 2.2) this.fx.sparks(e.x, e.y - 0.1, e.z, e.v); if (live && (e.car === me.car || e.other === me.car)) { this.sound.impact(e.v); this.rig.shake = Math.min(3, this.rig.shake + e.v * 0.18); } continue; }
      if (!live) continue; const mine = e.entry === me;
      if (e.type === 'go') { this.world.setLights(0); H.lights(0, false); H.hint(''); H.note('Go', 'good', 1300); this.sound.beep(980, 0.5); }
      else if (e.type === 'sector' && mine) { const i = e.i, all = Math.min(...this.race.entries.map((q) => q.bestSectors[i])); H.sector(i, e.t <= all + 1e-6 ? 'best' : e.t <= me.bestSectors[i] + 1e-6 ? 'good' : 'slow'); }
      else if (e.type === 'lap' && mine) this.lapDone(e);
      else if (e.type === 'limits' && mine) H.note(this.race.opt.mode === 'race' ? `Track limits: warning ${((e.n - 1) % 4) + 1} of 3` : 'Track limits: this lap won\u2019t count', 'warn');
      else if (e.type === 'penalty' && mine) H.note(`${e.why}: ${e.add} second penalty`, 'bad', 3600);
      else if (e.type === 'pit' && mine) H.note('Fuel and tires: hold still', '', 5000); else if (e.type === 'pitdone' && mine) H.note('Go. Pit limiter is on until the exit.', 'good');
      else if (e.type === 'finish' && mine) { H.note(`Finished P${me.pos}`, me.pos === 1 ? 'best' : 'good', 4000); this.finishT = 0; me.driver = new Driver(me.car, this.track, { skill: 0.8 }); me.car.assist.tc = me.car.assist.abs = me.car.assist.auto = true; }
    }
  }

  lapDone(e) {
    const T = this.tele, H = this.hud, lap = { t: e.t, valid: e.valid, w: this.s.weather, rows: T.cur }; H.sector(2, 'slow'); const me = e.entry;
    H.sector(2, me.sectors[2] <= Math.min(...this.race.entries.map((q) => q.bestSectors[2])) + 1e-6 ? 'best' : me.sectors[2] <= me.bestSectors[2] + 1e-6 ? 'good' : 'slow');
    T.last = lap; T.laps.push(lap); if (e.valid && (!T.best || e.t < T.best.t)) T.best = lap; H.note(e.valid ? `${fmt(e.t)}${e.pb ? ', your best' : ''}` : `${fmt(e.t)}, not counted`, e.valid ? (e.pb ? 'best' : '') : 'warn', 3600);
    if (e.valid && (!this.ref || e.t < this.ref.t)) { this.ref = { t: e.t, w: lap.w, rows: lap.rows.map(({ s, t }) => ({ s: Math.round(s * 10) / 10, t: Math.round(t * 1000) / 1000 })) }; try { localStorage.setItem(BEST, JSON.stringify(this.ref)); } catch { /* full */ } }
  }

  /** 20 Hz log of the player's car, one list per lap. */
  record(dt) {
    const me = this.race.playerEntry, c = me.car, T = this.tele; if (me.lap !== T.lap) { T.lap = me.lap; T.cur = []; T.k = 0; } T.k = (T.k || 0) + dt; if (T.k < 0.05 || me.done || me.lap < 1) return; T.k = 0; const r = (v, k = 100) => Math.round(v * k) / k;
    T.cur.push({ s: r(c.proj.s, 10), t: r(me.lapT, 1000), v: r(c.vf * 3.6, 10), thr: r(c.throttle), brk: r(c.ctl.brake), steer: r(c.steer, 1000), gear: c.gear, rpm: Math.round(c.rpm), d: r(c.proj.d), gLat: r(c.gLat), gLong: r(c.gLong), tire: c.wheels.map((w) => Math.round(w.temp)), slip: c.wheels.map((w) => r(w.kappa, 1000)), angle: c.wheels.map((w) => r(w.slip, 1000)) });
  }
  delta() { const me = this.race.playerEntry; if (!this.ref || me.lap < 1 || me.done) return null; const R = this.ref.rows, s = me.car.proj.s; let a = 0, b = R.length - 1; if (b < 2 || s < R[0].s || s > R[b].s) return null; while (b - a > 1) { const m = (a + b) >> 1; if (R[m].s <= s) a = m; else b = m; } const k = (s - R[a].s) / (R[b].s - R[a].s || 1); return me.lapT - (R[a].t + (R[b].t - R[a].t) * k); }
  exportTelemetry() { const u = URL.createObjectURL(new Blob([JSON.stringify({ track: this.track.name, length: this.track.L, settings: this.s, laps: this.tele?.laps ?? [] })], { type: 'application/json' })), a = document.createElement('a'); a.href = u; a.download = 'kestrel-ridge-telemetry.json'; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); }

  /** The road as a flat mirror: the plane through the four tire contacts, eased so bumps do not shake the reflection. */
  roadPlane(car) {
    const [a, b, c, d] = car.wheels.map((w) => new THREE.Vector3(w.cx, w.cy, w.cz)), n = c.clone().sub(b).cross(d.clone().sub(a)).normalize(); if (n.y < 0) n.negate(); const p = a.add(b).add(c).add(d).multiplyScalar(0.25), P = this.plane;
    if (!P || n.y < 0.7 || P.p.distanceToSquared(p) > 400) return (this.plane = { p, n: n.y < 0.7 ? new THREE.Vector3(0, 1, 0) : n }); P.n.lerp(n, 0.2).normalize(); const gap = p.clone().sub(P.p).dot(P.n); P.p.copy(p).addScaledVector(P.n, -gap * 0.35); return P;
  }

  render(now, dt) {
    const race = this.race, menu = this.state === 'menu', me = race.playerEntry, tv = menu || (me.done && this.finishT > 4), entry = menu ? this.focus : me; let view = menu ? 'show' : tv ? 'tv' : this.view;
    if (menu && this.menuT !== undefined && (this.menuT += dt) > 26) { this.menuT = 0; this.focus = race.order[0]; this.rig.cut(); } this.menuT ??= 0; if (this.state !== 'paused') this.t += dt;
    const inside = view === 'cockpit'; this.fleet.update(clamp(this.acc / DT, 0, 1), { cockpit: inside ? entry : null, head: this.head, cam: this.rig.cam.position }); const c = this.fleet.cars.find((q) => q.e === entry), car = entry.car;
    if (this.cockpit.parent !== c.root) c.root.add(this.cockpit); this.cockpit.visible = inside; const delta = menu ? null : this.delta(); if (inside) this.cockpit.userData.update(car, car.steer, this.t, { lap: Math.max(1, me.lap), delta });
    if (this.state !== 'paused') this.rig.update(dt, car, c.pos, c.quat, view, this.state === 'drive' && this.input.keys.has('KeyV'));
    const cam = this.rig.cam, fwd = new THREE.Vector3(); cam.getWorldDirection(fwd); fwd.y = 0; fwd.normalize(); const size = view === 'tv' ? 60 : 46; this.sky.follow((tv ? c.pos.clone() : cam.position.clone().addScaledVector(fwd, size * 0.78)), size); this.sky.mat.uniforms.uTime.value = this.t; this.world.update(cam.position);
    this.fx.line.visible = !tv && this.s.line; this.fx.lineU.uS.value = car.proj.s; this.fx.lineU.uV.value = car.vf;
    this.grade.uniforms.uBlur.value = tv ? 0 : clamp((car.speed - 30) / 60, 0, 1) * (inside ? 0.022 : 0.05); this.grade.uniforms.uTime.value = this.t % 10;
    if (this.state === 'drive') { if (!race.running) { if (race.lights !== this.litN) { if (race.lights) this.sound.beep(520); this.world.setLights(race.lights); } this.litN = race.lights; this.hud.lights(race.lights, true); } this.hud.update(race, now, { delta }); if (this.debug) this.hud.debug(car, this.fps); }
    this.sound.update(car, race.cars, cam, view, this.state === 'drive');
    const live = this.state === 'paused' ? 0 : dt; cam.updateMatrixWorld(); WATER.uClock.value = this.t % 3600; this.fleet.px.value = (2 * Math.tan((cam.fov * Math.PI) / 360)) / this.pxH; this.rain.update(cam, live, this.pxH);
    if (live) this.fire.update(this.fleet.cars, live, this.t % 60, cam.position, (who, p) => { if (this.state === 'drive') this.sound.burst(150 + 120 * Math.random(), 0.07, (who === car ? 0.3 : 0.08) * p, 'lowpass'); });
    this.renderer.info.reset(); WATER.uMirrorOn.value = 0;
    if (this.mirror) { this.mirror.update(c.pos, [this.fleet.group, this.fx.line, this.rain.mesh, this.fire.mesh, ...this.world.mirror.hide], this.world.mirror.show, this.sky, this.fresh); this.fresh = false; }
    if (this.road && this.track.wet > 0) { const P = this.roadPlane(car); this.road.render(cam, P.p, P.n, [this.world.ribbon, this.fx.line, this.fx.skid, this.rain.mesh, ...this.world.mirror.hide], this.world.mirror.show, this.sky); }
    this.comp.render(dt);
  }
}

const game = new Game(); window.game = game;
game.init().catch((e) => { console.error(e); document.getElementById('load-text').textContent = `Could not start: ${e.message}. This game needs WebGL 2 with hardware graphics turned on.`; });
