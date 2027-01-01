import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Track } from './sim/track.js';
import { circuitById, CIRCUITS } from './sim/circuit.js';
import { Race, DT, LIMITS, LIMITS_PENALTY, RESETS, RESET_PENALTY } from './sim/race.js';
import { clamp } from './sim/math.js';
import { loadPictures, noiseTexture } from './render/textures.js';
import { createSky, loadSky, skyFor } from './render/sky.js';
import { loadSurfaces } from './render/surface.js';
import { buildWorld } from './render/world.js';
import { CLOUDS } from './render/ground.js';
import { CROWD } from './render/venue.js';
import { lookOf } from './render/themes.js';
import { Podium } from './render/podium.js';
import { CarFleet, buildCockpit } from './render/car.js';
import { botCar } from './liveries.js';
import { loadCarModel } from './render/model.js';
import { Reflections } from './render/reflections.js';
import { bakeMaps } from './render/maps.js';
import { installSoftShadows } from './render/shadows.js';
import { WATER, RoadMirror, Rain } from './render/water.js';
import { Flames } from './render/fire.js';
import { Shade } from './render/ao.js';
import { Effects } from './render/effects.js';
import { RearView } from './render/rearview.js';
import { CameraRig, VIEWS } from './render/cameras.js';
import { Sound } from './audio.js';
import { Input } from './input.js';
import { Touch } from './ui/touch.js';
import { Recorder, Replay } from './sim/replay.js';
import { keyNames } from './keys.js';
import { Hud, fmt, esc } from './ui/hud.js';
import { loadSettings, saveSettings } from './ui/screens.js';
import { GameScreens } from './ui/rooms.js';
import { Online, createRoom, roomInfo, inviteLink } from './online.js';
import { loadSolo, saveSolo } from './net/local.js';
import { loadProfile, saveProfile, claimSeat } from './profile.js';
import { ROOM_DEFAULTS, MAX_CARS, cleanCode } from './net/protocol.js';
import { loadBest, saveBest } from './records.js';

/** Screens that a change in the room does not close. */
const AWAY = ['Your car', 'Results', 'Controls', 'Maps', 'Final standings'];
const WET = { dry: 0, damp: 0.5, wet: 1, rain: 0.8 }, RAIN = { rain: 0.7 };
// Runs on linear HDR light, just before the ACES filmic curve in OutputPass.
const GRADE = {
  uniforms: { tDiffuse: { value: null }, uBlur: { value: 0 }, uTime: { value: 0 }, uC: { value: new THREE.Vector2(0.5, 0.55) }, uWarm: { value: new THREE.Vector3(1, 1, 1) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uBlur, uTime; uniform vec2 uC; uniform vec3 uWarm;
    void main(){ vec2 d = vUv - uC; float r = length(d * vec2(1., .85)), k = uBlur * smoothstep(.2, .75, r); vec3 c = texture2D(tDiffuse, vUv).rgb;
      if (k > .001) { for (int i = 1; i < 8; i++) c += texture2D(tDiffuse, vUv - d * k * float(i) / 7.).rgb; c /= 8.; }
      // Filmic contrast around mid grey in stops, cool shadows and warm highlights.
      c = max(c * uWarm, vec3(1e-5)); float l = dot(c, vec3(.2126, .7152, .0722)); c = max(mix(vec3(l), c, 1.09), vec3(1e-5)); c = .18 * pow(c / .18, vec3(1.07)); c *= mix(vec3(.955, 1., 1.06), vec3(1.025, 1., .965), smoothstep(.02, .7, l));
      c *= 1. - .3 * smoothstep(.45, 1.05, r); c *= 1. + (fract(sin(dot(vUv + uTime, vec2(12.9898, 78.233))) * 43758.5453) - .5) * .022; gl_FragColor = vec4(c, 1.); }`,
};

class Game {
  constructor() { this.s = loadSettings(); this.profile = loadProfile(); this.env = { weather: this.s.weather, time: this.s.time }; this.net = null; this.state = 'menu'; this.view = this.outside = 'chase'; this.tvView = 'tv'; this.acc = 0; this.fps = 60; this.debug = false; this.scale = 1; this.slow = 0; this.t = 0; }

  async init() {
    const say = async (t) => { document.getElementById('load-text').textContent = t; await new Promise((r) => setTimeout(r, 16)); };
    await Promise.race([Promise.all(['500 20px', '700 20px', 'italic 800 40px'].map((f) => document.fonts.load(`${f} "Barlow Condensed"`))), new Promise((r) => setTimeout(r, 2500))]);
    const Q = this.s.quality, canvas = document.getElementById('view');
    const R = (this.renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance', antialias: false, stencil: false }));
    R.shadowMap.enabled = true; installSoftShadows(R, Q); R.toneMapping = THREE.ACESFilmicToneMapping; R.info.autoReset = false;
    this.scene = new THREE.Scene();
    // Someone who comes through an invite link needs the map of that room, not the last one raced alone.
    this.linked = await this.askRoom(); const id = this.linked?.info?.track, { cny } = this.linked?.info?.settings ?? this.s; if (this.linked?.info) this.env = { weather: this.linked.info.settings.weather, time: this.linked.info.settings.time };
    await say('Surveying the circuit'); this.track = this.survey(CIRCUITS.some((c) => c.id === id) ? id : this.s.track, cny); this.noise = noiseTexture();
    const maps = bakeMaps(R, Q); WATER.uFine.value = maps.fine; WATER.uMacro.value = maps.macro; WATER.uCaustic.value = maps.caustic;
    await say('Loading the car and sky'); [this.model, this.photo] = await Promise.all([loadCarModel(Q), loadSky(this.wantSky(), Q === 'low'), loadPictures(), loadSurfaces(Q)]);
    await say('Setting the light'); this.setSky();
    await say('Planting trees and building stands'); this.world = buildWorld(R, this.scene, this.track, this.noise, Q);
    await say('Rolling out the cars'); this.mirror = Q === 'low' ? null : new Reflections(R, this.scene, { size: Q === 'high' ? 256 : 128, faces: Q === 'high' ? 2 : 1 }); this.road = Q === 'low' ? null : new RoadMirror(R, this.scene, Q === 'high' ? 0.5 : 0.35); this.rain = new Rain(this.scene, { low: 2600, medium: 4200, high: 6000 }[Q]); this.fire = new Flames(this.scene, this.noise); this.rig = new CameraRig(this.track); this.fx = new Effects(this.scene, this.track); this.fx.light = this.sky.preset.lit ?? 1;
    this.cockpit = buildCockpit(); this.sound = new Sound(); this.sound.volume = this.s.volume; this.sound.place(this.world.stands, this.track.fest); this.input = new Input(); this.touch = new Touch(this.input, () => this.s.steer); this.rear = new RearView(R, this.scene, Q); this.hud = new Hud(); this.hud.setTrack(this.track);
    document.getElementById('ask').addEventListener('click', (e) => { const b = e.target.closest('[data-ask]'); if (!b) return; b.blur(); if (b.dataset.ask === 'yes') this.yes(); else this.freeOver(); });
    document.getElementById('watch').addEventListener('click', (e) => { const b = e.target.closest('[data-step]'); if (b) { this.stepTo = +b.dataset.step; b.blur(); } else if (e.target.closest('.now')) this.enough = true; });
    this.screens = new GameScreens(this.s, { go: (k) => this.go(k), resume: () => this.resume(), quit: () => this.leaveRoom(), telemetry: () => this.exportTelemetry(), setting: (k) => this.changed(k), quiet: () => this.quiet, bindWheel: (say2, stop) => this.input.bind(say2, stop) }, this.input.map);

    const samples = { low: 0, medium: 2, high: 4 }[Q], rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples });
    if (Q !== 'low') rt.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.comp = new EffectComposer(R, rt); this.comp.addPass(new RenderPass(this.scene, this.rig.cam)); if (Q !== 'low') this.comp.addPass((this.shade = new Shade(this.rig.cam, { taps: Q === 'high' ? 14 : 8 }))); if (Q !== 'low') this.comp.addPass((this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.55, 1.35)));
    this.comp.addPass((this.grade = new ShaderPass(GRADE))); this.comp.addPass(new OutputPass()); this.shine();
    addEventListener('resize', () => this.resize()); this.resize();
    document.addEventListener('visibilitychange', () => {
      if (this.net && !this.solo) this.net.send({ t: 'away', on: document.hidden }); else if (document.hidden) this.pause();
      if (document.hidden) this.sound.ctx?.suspend(); else this.sound.ctx?.resume();
    });
    for (const k of ['pointerdown', 'keydown']) addEventListener(k, () => { if (this.net) this.sound.start(); }, { once: true });
    this.menu(); await this.openLink(); await say('Warming the tires'); this.render(0, 1 / 60);
    document.getElementById('loading').classList.add('gone'); setTimeout(() => document.getElementById('loading').remove(), 700);
    this.last = performance.now(); R.setAnimationLoop((t) => this.frame(t)); this.ready = true; if (!this.solo) this.net?.send({ t: 'away', on: document.hidden });
  }

  wantSky() { return skyFor(this.track.def.night ? 'night' : this.env.time, RAIN[this.env.weather] ?? 0); }

  setSky() {
    const kind = this.wantSky(); if (kind !== (this.photo?.userData.kind ?? null)) { this.photo = null; if (kind) loadSky(kind, this.s.quality === 'low').then((t) => { if (this.wantSky() === kind && this.photo !== t) { this.photo = t; this.setSky(); } }, (e) => console.warn('No sky', kind, e)); } // until it is here, a drawn sky takes its place
    if (this.sky) { this.scene.remove(this.sky.dome, this.sky.sun, this.sky.sun.target); this.sky.sun.shadow.map?.dispose(); this.sky.sun.dispose(); this.sky.dispose(); }
    const time = this.track.def.night ? 'night' : this.env.time; this.sky = createSky(this.renderer, this.scene, time, this.noise, this.photo, RAIN[this.env.weather] ?? 0, lookOf(this.track).haze); const m = { low: 1024, medium: 2048, high: 4096 }[this.s.quality]; this.sky.sun.shadow.mapSize.set(m, m); this.sky.sun.shadow.bias = -0.00006 * (4096 / m) ** 0.5; this.sky.sun.shadow.normalBias = 0.02 * (4096 / m) ** 0.9;
    const P = this.sky.preset, sc = P.env * 0.5; CLOUDS.value = WATER.uRain.value || this.env.weather === 'rain' ? 0 : { midday: 1, golden: 0.45 }[time] ?? 0; WATER.uRain.value = RAIN[this.env.weather] ?? 0; WATER.uSunW.value.copy(this.sky.dir); WATER.uSunC.value.setRGB(...P.sun).multiplyScalar(P.power); WATER.uSkyC.value.setRGB(...P.horizon.map((v, i) => (v + P.zenith[i]) * sc));
    this.renderer.toneMappingExposure = this.sky.preset.exposure; this.head = time === 'midday' ? 0 : 1; if (this.fx) this.fx.light = { midday: 1, golden: 0.72, overcast: 0.62, night: 0.6 }[time]; this.shine();
  }

  /** Lamps in the dark shine more than anything does by day. */
  shine() { this.grade?.uniforms.uWarm.value.set(...(this.sky.preset.warm ?? [1, 1, 1])); if (this.bloom) { const n = !!this.track.def.night; this.bloom.strength = n ? 0.42 : 0.2; this.bloom.radius = n ? 0.7 : 0.55; this.bloom.threshold = n ? 1.05 : 1.35; } }

  // --- Maps ------------------------------------------------------------------

  survey(id, cny) { const def = circuitById(id), T = new Track(def, { wet: WET[this.env.weather], rain: RAIN[this.env.weather] ?? 0 }); T.fest = !!(def.fest && cny); return T; }
  /** Is this map on show, with or without decorations as asked? */
  shows(id, cny) { return this.track.id === id && this.track.fest === !!(this.track.def.fest && cny); }
  /** Another map, right now. Everything stands still while it is built, one to a few seconds. The next thing to do is a new race on it. */
  needTrack(id, cny = 0) {
    if (this.shows(id, cny)) return false; clearTimeout(this.wantT); this.wanted = null; this.podium?.dispose(); this.podium = null; this.replay = null;
    this.world.dispose(); this.track = this.survey(id, cny); this.world = buildWorld(this.renderer, this.scene, this.track, this.noise, this.s.quality); this.sound.place(this.world.stands, this.track.fest);
    this.fx.setTrack(this.track); this.rig.setTrack(this.track); this.hud.setTrack(this.track); this.setSky(); this.fresh = true; return true;
  }
  /** Another map, with a word about it on the screen first. `then` runs when it is there, also if it already was. */
  wantTrack(id, cny, then) {
    if (id === 'random') id = this.track.id; const key = `${id}${cny ? '+' : ''}`; if (this.shows(id, cny)) { clearTimeout(this.wantT); this.wanted = null; this.busy(); this.tellTrack(); return true; } if (this.wanted === key) return false;
    this.wanted = key; clearTimeout(this.wantT); this.wantT = setTimeout(() => {
      this.busy(circuitById(id).name); setTimeout(() => { if (this.wanted !== key) return; this.needTrack(id, cny); this.busy(); this.tellTrack(); then(); }, 60); // time for the browser to show the word
    }, 180); return false;
  }
  busy(name = '') { const d = document.getElementById('busy'); d.hidden = !name; if (name) d.firstElementChild.textContent = name; }
  /** The room waits until everyone has the map. */
  tellTrack() { this.net?.send({ t: 'loaded', track: this.track.id }); }

  /** Weather and light come from your own settings, or from the room you are in. */
  setEnv({ weather, time }) {
    const rain = weather !== this.env.weather; if (!rain && time === this.env.time) return; this.env = { weather, time };
    if (rain) this.track.setWet(WET[weather], RAIN[weather] ?? 0); this.setSky(); if (rain) { this.world.setWet(); this.fx.line.geometry.attributes.aL.needsUpdate = true; }
  }

  changed(k) {
    if (k === 'quality') location.reload(); if (k === 'volume') this.sound.volume = this.s.volume; if (this.race && this.state !== 'menu') this.applyAids();
  }
  /** Who keeps the fans quiet for everyone in this room: 'you' are the host, or the 'host' did it. */
  get quiet() { return this.net && !this.solo && this.net.room?.settings.fans === 0 ? (this.net.host ? 'you' : 'host') : ''; }
  applyAids() { const e = this.race.playerEntry; if (!e?.player || e.driver || e.remote) return; for (const k of ['abs', 'tc', 'esc', 'auto']) e.car.assist[k] = this.s[k]; }

  setRace(opt) {
    this.fleet?.dispose();
    const race = (this.race = new Race(this.track, opt)), p = race.playerEntry; if (p && !p.livery) { p.livery = this.profile.car; p.num = this.profile.car.num; }
    this.watching = !p; race.playerEntry ??= race.entries[0]; this.focus = race.playerEntry; this.watched = null; this.stage = !!opt.parked; this.fleet = new CarFleet(this.scene, this.race.entries, this.noise, this.model, this.mirror); this.fresh = true; this.fleet.snapshot(); this.fx.clear(); this.fire.clear(); this.plane = null; this.rig.cut(); this.rig.cam.clearViewOffset(); this.acc = 0;
    this.replay = null; this.rec = race.opt.mode === 'race' && !opt.parked && !opt.aiPlayer ? new Recorder(race) : null; this.offFor = 0;
  }

  menu(keep = false) {
    this.setEnv(this.s); this.offTrack(); this.busy(); clearTimeout(this.wantT); this.wanted = null; this.setRace({ mode: 'race', rivals: 7, laps: 99, level: 'pro', aiPlayer: true, seed: (Math.random() * 1e6) | 0, fuel: 60 });
    this.race.goAt = this.race.hold = 0; this.focus = this.race.entries[0]; if (!keep) this.screens.home();
  }
  /** Out of the car and into the menus. */
  offTrack() { this.podium?.dispose(); this.podium = null; this.free = false; this.hud?.ask(''); this.state = 'menu'; this.fast = false; this.overlay = false; this.hud?.show(false); this.hud?.watch(null); this.hud?.tags([]); document.getElementById('debug').hidden = true; this.world.setLights(0); this.input.capture = false; }

  /** Cars parked on the grid behind a menu: just yours, or everyone in the room. */
  park(seats) {
    const grid = seats.map((q) => ({ id: q.id, bot: q.bot, player: q.id === (this.net?.id ?? 0), name: '', code: '', livery: q.bot ? botCar(q.rid) : q.id === this.net?.id ? { ...this.profile.car } : q.car })); for (const g of grid) g.num = g.livery.num;
    this.offTrack(); this.setRace({ mode: 'race', laps: 1, grid, parked: true }); this.focus = this.race.playerEntry; this.parked = seats.map((q) => q.id).join();
  }

  // --- Menus ---------------------------------------------------------------

  go(k) {
    if (k === 'home') this.menu(); else if (k === 'solo') this.openSolo(); else if (k === 'settings') this.screens.settings(); else if (k === 'controls') this.screens.controls(() => this.screens.home()); else if (k === 'garage') this.garage(() => this.menu());
    else if (k === 'create') this.screens.create((this.newRoom ??= { ...ROOM_DEFAULTS }), this.profile, { name: (n) => this.rename(n), back: () => this.menu(), create: async () => { this.sound.start(); await this.enter(await createRoom(this.newRoom)); } });
    else if (k === 'join') this.screens.join(null, this.profile, { back: () => this.menu(), find: async (code) => { const info = await roomInfo(code); if (!info) throw new Error('There is no room with that code. It may have closed.'); this.invited(info); } });
  }
  rename(n) { this.profile.name = n.trim(); saveProfile(this.profile); }

  garage(done) {
    if (!this.net) this.park([{ id: 0, bot: false, car: this.profile.car }]);
    this.screens.garage(this.profile, { change: () => { saveProfile(this.profile); this.fleet.repaint(this.race.playerEntry, { ...this.profile.car }); clearTimeout(this.tell); this.tell = setTimeout(() => this.net?.send({ t: 'me', ...this.profile }), 150); }, done });
  }

  /** Someone opened an invite link, or reloaded the page while in a room. */
  async askRoom() {
    const code = cleanCode(new URLSearchParams(location.search).get('room')); if (!code) return null;
    let was = null; try { was = sessionStorage.getItem('krgt.room'); } catch { /* private mode */ }
    try { return { code, back: was === code, info: await roomInfo(code) }; } catch (e) { return { code, back: was === code, error: e.message }; }
  }
  async openLink() {
    const L = this.linked; if (!L) return; if (L.back) { await this.enter(L.code); return; }
    if (L.info) this.invited(L.info); else this.roomClosed(L.error ?? 'That room does not exist, or it has closed. Ask for a new link, or create a room yourself.');
  }
  invited(info) {
    this.park([{ id: 0, bot: false, car: this.profile.car }]); this.setEnv(info.settings);
    this.screens.join(info, this.profile, { name: (n) => this.rename(n), back: () => { history.replaceState(null, '', location.pathname); this.menu(); }, garage: () => this.garage(() => this.invited(info)), join: () => { this.sound.start(); return this.enter(info.code); } });
  }

  // --- Rooms ---------------------------------------------------------------

  /** Racing alone: a room of your own with the same rules, that runs in this browser. */
  get solo() { return !!this.net?.solo; }
  openSolo() { this.results = null; this.parked = null; this.final = null; this.net = new Online(this, 'SOLO', { solo: loadSolo(this.s) }); this.tellTrack(); }
  /** Remember what was set up. Weather, light and wear also count for practice and for the start page. */
  keepSolo() { const R = this.net.room, { weather, time, wear, track, cny } = R.settings; saveSolo(R); Object.assign(this.s, { weather, time, wear, track, cny }); saveSettings(this.s); }

  async enter(code) { const token = await claimSeat(code); history.replaceState(null, '', `${location.pathname}?room=${code}`); try { sessionStorage.setItem('krgt.room', code); } catch { /* private mode */ } this.net?.leave(); this.results = this.final = null; this.parked = null; this.net = new Online(this, code, { token }); }
  leaveRoom() { const n = this.net; this.net = null; n?.leave(); this.forgetRoom(); this.menu(); }
  forgetRoom() { history.replaceState(null, '', location.pathname); try { sessionStorage.removeItem('krgt.room'); } catch { /* private mode */ } document.getElementById('net').hidden = true; }
  roomClosed(text) { this.net = null; this.forgetRoom(); this.menu(true); this.screens.home(text); }

  /** Someone joined, left or changed something. */
  roomChanged() {
    const N = this.net; if (!N?.room || N.live) return; if (N.stage) { this.between(); return; } if (N.room.phase !== 'lobby') return; const seats = N.room.seats, open = this.screens.open;
    if ((this.replay && open === 'Results') || open === 'Final standings') return; // the cars of the last race, or the podium, are still on show
    if (N.solo) this.keepSolo(); if (!this.wantTrack(N.room.settings.track, N.room.settings.cny, () => this.roomChanged())) { if (!this.free && !AWAY.includes(open)) this.lobby(); return; }
    const other = N.room.settings.weather !== this.env.weather; this.setEnv(N.room.settings);
    if (this.free) { if (other || this.race.track !== this.track) { this.freePractice(); this.hud.note('The host changed the settings'); } this.freeLine(); return; }
    if (this.parked !== seats.map((q) => q.id).join() || this.race.track !== this.track) this.park(seats);
    else for (const q of seats) { const e = this.race.entries.find((x) => x.id === q.id); if (e && !q.bot && !e.player && JSON.stringify(e.livery) !== JSON.stringify(q.car)) this.fleet.repaint(e, q.car); }
    if (!AWAY.includes(open)) this.lobby();
  }

  /** Between two races of a championship, or while everyone gets the map ready. */
  between() {
    const N = this.net, G = N.stage, S = this.screens, act = { skip: () => N.send({ t: 'skip' }), halt: () => N.send({ t: 'pause', on: true }), goOn: () => N.send({ t: 'pause', on: false }), end: () => N.send({ t: 'end' }), leave: () => this.leaveRoom(), map: (id) => N.send({ t: 'map', id }) };
    if (this.state !== 'menu') this.offTrack(); this.results = null;
    if (G.kind === 'load') {
      this.replay = null; this.podium?.dispose(); this.podium = null; const there = this.wantTrack(G.track, N.room.settings.cny, () => this.roomChanged()); S.getReady(N, act);
      if (there) { this.setEnv(N.room.settings); if (this.race.track !== this.track || !this.stage) this.park(N.room.seats); } return;
    }
    if (this.race.track !== this.track || (!this.stage && !this.replay && !this.podium)) this.park(N.room.seats);
    if (G.kind === 'result') { S.roomResults(N.room.results, N.id, N.host, { cup: N, ...act }); if (this.replay) S.reel(this.replay, (k) => this.replay.play(k)); }
    else if (G.kind === 'table') S.cupTable(N, act);
    else if (G.kind === 'vote') S.mapVote(N, act);
    else if (G.kind === 'podium') { if (!this.podium) this.ceremony(N.room.cup.rows); S.podium(N, act); }
    S.stageTick(N);
  }
  /** The first three of the championship on their steps, next to their cars. */
  ceremony(rows) {
    const top = rows.slice(0, 3); this.replay = null; this.park(top.map((q) => ({ id: q.id, bot: q.bot, rid: q.rid, car: q.car }))); this.podium = new Podium(this.scene, this.track, top.map((q) => q.car ?? botCar(q.rid)), this.sky.dir);
    this.race.entries.forEach((e, i) => this.podium.parkCar(e.car, i)); this.fleet.snapshot(); this.sound.fanfare(this.track.fest);
  }
  cupOver(final) {
    const N = this.net; this.final = final; if (!this.podium) this.ceremony(final.rows); this.podium.late();
    this.screens.cupResult(final, N, { lobby: () => { this.podium?.dispose(); this.podium = null; this.parked = null; this.screens.close(); if (N.solo) N.send({ t: 'start' }); else this.roomChanged(); }, leave: () => this.leaveRoom() });
  }
  lobby() {
    const N = this.net, link = inviteLink(N.code); this.results = null;
    this.screens.lobby(N, this.profile, {
      copy: async (b) => { try { await navigator.clipboard.writeText(link); b.textContent = 'Copied'; } catch { document.getElementById('link').select(); b.textContent = document.execCommand('copy') ? 'Copied' : 'Press Ctrl+C'; } setTimeout(() => { b.textContent = 'Copy link'; }, 1800); },
      bot: () => N.send({ t: 'bot', n: 1 }), fill: () => N.send({ t: 'bot', n: MAX_CARS }), level: (id, level) => N.send({ t: 'level', id, level }), kick: (id) => N.send({ t: 'kick', id }), maps: (on) => this.screens.maps(on, (track) => { this.screens.close(); if (track && track !== on) N.send({ t: 'set', settings: { track } }); else this.roomChanged(); }), free: () => this.freePractice(), set: (settings) => { if (N.solo && settings.max) this.soloCars(settings.max); else N.send({ t: 'set', settings }); },
      garage: () => this.garage(() => { this.screens.close(); this.roomChanged(); }), controls: () => this.screens.controls(() => { this.screens.close(); this.roomChanged(); }), start: () => N.send({ t: 'start' }), practice: () => { const go = () => { this.net = null; N.leave(); this.practice(); }; if (this.wantTrack(N.room.settings.track, N.room.settings.cny, go)) go(); }, mode: (m) => { this.s.mode = m; saveSettings(this.s); this.lobby(); }, ready: () => N.send({ t: 'ready', on: !N.seat?.ready }), leave: () => this.leaveRoom(),
    }, link);
  }
  /** Alone, the number of cars is what you choose: bots come and go to match. */
  soloCars(max) { const N = this.net, bots = N.room.seats.filter((q) => q.bot); for (const q of bots.slice(max - 1).reverse()) N.send({ t: 'kick', id: q.id }); N.send({ t: 'set', settings: { max } }); N.send({ t: 'bot', n: MAX_CARS }); }
  say(text) { if (!this.net?.live) this.screens.lobbyNote(text); }

  sessionStarted(S, opt) {
    this.setEnv(S.settings); this.podium?.dispose(); this.podium = null; this.busy(); this.free = false; this.parked = null; this.results = this.final = null; this.screens.close(); this.sound.start(); this.setRace(opt); this.tellTrack(); this.drive(); this.litN = null;
    if (S.kind === 'race' && this.race.clock < -1) { const N = this.net; this.showGrid = () => { this.screens.gridLaps = S.settings.laps; this.screens.grid(this.race, S.quali, N.id, { host: N.host, skip: () => N.send({ t: 'skip' }) }); }; this.showGrid(); this.gridUp = true; this.focus = this.race.playerEntry; this.hud.show(false); this.input.capture = false; } else this.gridUp = false;
    if (S.kind !== 'race') this.hud.note([S.of ? `Race ${S.no} of ${S.of}` : '', this.track.name, opt.warm ? `${opt.warm} ${opt.warm === 1 ? 'minute' : 'minutes'} of practice` : 'Qualifying'].filter(Boolean).join(' \u00b7 '), '', 5000);
    return this.race;
  }
  /** Players want to cut the wait on the grid short. */
  votes(m) { if (this.gridUp) this.screens.gridVotes(m, this.net.id, this.net.host); }
  /** The server gave us the wheel: at the start, or after our car was driven for us while we were gone. */
  inControl() { this.applyAids(); this.input.steer = this.input.thr = this.input.brk = 0; this.rig.cut(); if (this.race.running && this.race.playerEntry.lap > 0) this.hud.note('You are back. Your car is a ghost for 3 seconds', 'good'); }
  finished(e) { if (e.player) this.finishT = 0; if (!e.bot && this.race.opt.mode === 'race') { this.race.rank(); this.hud.note(`${e.name} finished P${e.pos}`); } }
  retired(e) { this.hud.note(`${e.name} is out of the race`, 'warn'); }
  left(e) { this.hud.note(`${e.name} left. The car waits as a ghost`, 'warn'); }
  returned(e) { this.hud.note(`${e.name} is back`, 'good'); }

  // --- Votes for a break ---------------------------------------------------------

  /** Someone asked for a break, there is one now, or it is over. */
  halted() {
    const N = this.net, S = N.session; if (!S || !this.race) return; const stood = this.still; this.still = !!S.paused;
    if (S.paused) { this.overlay = true; this.input.capture = false; this.hud.ask(''); this.screens.halted(N, { goOn: () => N.send({ t: 'pause', on: false }), leave: () => this.leaveRoom(), stop: () => N.send({ t: 'stop' }), end: () => N.send({ t: 'end' }) }); return; }
    if (stood) { this.overlay = false; this.input.capture = !this.gridUp; this.screens.close(); if (this.gridUp) this.showGrid(); else document.getElementById('view').focus({ preventScroll: true }); }
    const { ask } = S, mine = ask?.ids.includes(N.id); if (!ask && S.kind === 'warm') { this.askStart(); return; } this.hud.ask(ask ? `${ask.by} wants a break: ${ask.have} of ${ask.need} votes` : '', { yes: mine ? 'You voted' : this.touch.on ? 'Yes, pause' : `Yes, pause (${keyNames(this.input.map, 'yes')})`, on: mine });
  }
  /** The key and the button for \u201cyes\u201d: ready in the room, or a vote. */
  yes() { const N = this.net, S = N?.session; if (this.free) { if (N.host) N.send({ t: 'start' }); else N.send({ t: 'ready', on: !N.seat?.ready }); } else if (S?.paused) N.send({ t: 'pause', on: false }); else if (S?.ask) N.send({ t: 'pause', on: true }); else if (S?.kind === 'warm') N.send({ t: 'skip' }); }
  /** During practice: a vote to go on to qualifying now. */
  askStart() {
    const N = this.net, { go } = N.session, mine = go?.ids.includes(N.id), key = this.touch.used ? '' : ` (${keyNames(this.input.map, 'yes')})`; if (!this.race.playerEntry.player) { this.hud.ask(''); return; }
    this.hud.ask(go ? `${go.ids[0] === N.id ? 'You want' : `${go.by} wants`} to start qualifying: ${go.have} of ${go.need} votes` : 'Ready for qualifying?', { yes: mine ? 'You voted' : N.solo ? `Start now${key}` : go ? `Yes, start${key}` : `Vote to start${key}`, on: !!mine });
  }
  sessionEnded(results) {
    this.screens.close(); this.parked = null; if (!this.net.room) return;
    if (!results) return; this.results = results; const R = this.race, order = results.rows.map((q) => R.entries.find((e) => e.id === q.id)).filter(Boolean); this.offTrack();
    if (!R.opt.net || !this.playback(order)) this.park(this.net.room.seats);
    if (results.of) return; // in a championship the room says what comes next
    this.screens.roomResults(results, this.net.id, this.net.host, { solo: this.solo, again: () => this.net.send({ t: 'start' }), telemetry: () => this.exportTelemetry(), lobby: () => { this.screens.close(); this.roomChanged(); }, leave: () => this.leaveRoom() });
    if (this.replay) this.screens.reel(this.replay, (k) => this.replay.play(k));
  }

  /** Show the best moments of the race that just ended next to the results, over and over. False if there is nothing to show. */
  playback(order) { const clips = this.rec?.clips(order) ?? []; if (!clips.length) return false; this.replay = new Replay(this.rec, clips); this.fleet.snapshot(); this.fx.clear(); return true; }

  // --- Driving ---------------------------------------------------------------

  /** Alone on the track, for as long as you like. */
  practice() { this.setEnv(this.s); this.#alone(this.s.wear); }
  /** The same while waiting in a room, on its map and in its weather. The Ready button comes along. */
  freePractice() {
    const N = this.net, st = N.room.settings; this.offTrack(); this.parked = null; this.free = true; this.#alone(st.wear); N.send({ t: 'practice', on: true }); this.freeLine();
  }
  freeOver() { const N = this.net; this.offTrack(); this.screens.close(); N.send({ t: 'practice', on: false }); this.roomChanged(); }
  /** Who is ready, at the top of the screen. */
  freeLine() {
    const N = this.net; if (!this.free || !N?.room) return; const people = N.room.seats.filter((q) => !q.bot && q.id !== N.room.host), ready = people.filter((q) => q.ready).length, me = N.seat, key = this.touch.on ? '' : ` (${keyNames(this.input.map, 'yes')})`;
    this.hud.ask(people.length ? `${ready} of ${people.length} ready` : 'Practice', { yes: N.host ? (N.room.seats.length > 1 ? `Start${key}` : '') : me?.ready ? `Ready${key}` : `I\u2019m ready${key}`, on: !N.host && !!me?.ready, room: true });
  }
  #alone(wear) { const s = { wear }; this.sound.start(); this.screens.close(); this.setRace({ mode: 'practice', wear: s.wear, seed: (Math.random() * 1e6) | 0 }); this.applyAids(); this.drive(); }
  drive() {
    this.state = 'drive'; this.overlay = false; this.gridUp = false; this.still = false; this.fast = false; this.hud.ask(''); this.hud.show(true); this.hud.lights(0, false); this.litN = null; this.hud.watch(null); this.hud.hint(''); this.hud.rows.length = 0; document.getElementById('tower').replaceChildren(); this.hud.secState = ['', '', '']; this.hud.sec.forEach((q) => (q.className = '')); this.tvView = 'tv'; this.input.capture = true; this.input.steer = 0; this.input.pressed.clear();
    this.tele = { cur: [], last: null, best: null, laps: [] }; this.ref = null; try { this.ref = loadBest(this.env.weather, this.track.id); } catch { /* private mode */ }
    this.finishT = 0; document.getElementById('view').focus({ preventScroll: true });
  }
  /** A line of help that goes away by itself. */
  tip(text, s = 7) { this.hud.hint(text); this.tipT = text ? s : 0; }
  /** Online, Esc opens a menu but the race goes on. */
  roomMenu() {
    this.overlay = true; this.input.capture = false; const N = this.net, back = () => { this.overlay = false; this.input.capture = true; this.screens.close(); document.getElementById('view').focus({ preventScroll: true }); };
    this.screens.roomPause(N, { resume: back, leave: () => this.leaveRoom(), controls: () => this.screens.controls(() => this.roomMenu()), stop: () => { back(); N.send({ t: 'stop' }); }, end: () => { back(); N.send({ t: 'end' }); }, halt: () => { back(); N.send({ t: 'pause', on: true }); } });
  }
  pause() { if (this.state !== 'drive') return; if (this.gridUp) return; if (this.net && !this.solo && !this.free) { if (!this.overlay) this.roomMenu(); return; } this.state = 'paused'; this.input.capture = false; this.pauseMenu(); }
  pauseMenu() {
    const N = this.net, kind = N?.session?.kind;
    this.screens.pause({ kind, cup: !!N?.session?.of, free: this.free ? N : null, ready: () => { if (N.host) this.freeOver(); else { N.send({ t: 'ready', on: !N.seat?.ready }); this.resume(); } }, room: () => this.freeOver(), garage: () => { this.freeOver(); this.garage(() => { this.screens.close(); this.freePractice(); }); }, end: () => { this.resume(); N.send({ t: 'end' }); }, restart: () => { this.resume(); if (this.free) this.freePractice(); else if (N) N.conn.restart(); else this.practice(); }, stop: () => { this.resume(); N.send({ t: 'stop' }); }, controls: () => this.screens.controls(() => this.pauseMenu()), trace: this.tele.last ? { last: this.tele.last, best: this.tele.best, L: this.track.L } : null });
  }
  resume() { this.screens.close(); this.state = 'drive'; this.input.capture = true; this.last = performance.now(); document.getElementById('view').focus({ preventScroll: true }); }

  resize() { const w = innerWidth, h = innerHeight, pr = Math.min(devicePixelRatio, (matchMedia('(pointer: coarse)').matches ? { low: 1.25, medium: 1.6, high: 2 } : { low: 0.8, medium: 1.1, high: 1.6 })[this.s.quality]) * this.scale; this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false); this.comp.setPixelRatio(pr); this.comp.setSize(w, h); this.bloom?.setSize(w * pr * 0.5, h * pr * 0.5); this.rig.cam.aspect = w / h; this.rig.cam.updateProjectionMatrix(); this.fx.pm.uniforms.uH.value = h * pr; this.road?.resize(w * pr, h * pr); this.pxH = h * pr; }

  frame(now) {
    const gap = Math.max(0.001, (now - this.last) / 1000), dt = Math.min(0.1, gap); // a frame's timestamp can predate `last`
    this.last = now; this.fps += (1 / dt - this.fps) * 0.05;
    // Lower the render resolution if the frame rate stays below 48. Long gaps mean the browser throttled the tab, not a slow PC.
    if (this.state !== 'paused' && gap < 0.25) { this.slow = dt > 1 / 48 ? this.slow + dt : Math.max(0, this.slow - dt * 0.6); if (this.slow > 2.5 && this.scale > 0.62) { this.scale -= 0.12; this.slow = 0; this.resize(); } }
    this.update(dt); this.render(now, dt); this.input.endFrame();
  }

  update(dt) {
    const I = this.input, drive = this.state === 'drive';
    I.poll(); if (this.net) document.getElementById('net').hidden = !this.net.lost;
    this.touch.update(drive && !this.overlay && !this.gridUp, this.seated && this.race.playerEntry.player, this.s.auto); if (this.tipT > 0 && (this.tipT -= dt) <= 0) this.hud.hint('');
    if (I.hit('yes')) this.yes(); if (this.net?.stage) this.screens.stageTick(this.net);
    if (I.key('Escape') || I.hit('pause')) { if (this.still) { /* only a vote ends a break */ } else if (drive && this.overlay) document.querySelector('#screens .go')?.click(); else if (drive) this.pause(); else if (this.state === 'paused') this.resume(); }
    if (this.state === 'paused') return;
    if (this.solo) this.net.conn.advance(this.fast ? 0.4 : Math.min(dt, DT * 10)); // a slow computer slows the race down instead of skipping parts of it
    if (this.replay) { const k = this.replay.k; this.fleet.snapshot(); if (this.screens.open === 'Results') { if (I.key('ArrowLeft')) this.replay.play(k - 1); if (I.key('ArrowRight')) this.replay.play(k + 1); } const was = this.replay.t, clip = this.replay.clip; this.replay.update(dt); if (this.replay.clip === clip) this.reelSound(clip, was, this.replay.t); this.acc = DT; this.screens.reelTick(this.replay); this.fx.update(dt); return; }
    if (this.podium) { this.podium.update(dt); this.screens.podiumTick(this.podium.t); this.acc = DT; return; }
    const me = this.race.playerEntry, car = me.car, net = this.net?.live ? this.net : null, hands = drive && me.player && !me.driver && !me.remote;
    if (net) this.sessionClock();
    if (drive && this.seated) {
      // Out of the driver's seat, go back to the outside camera that was picked last.
      if (I.hit('view')) { this.view = this.view === 'cockpit' ? this.outside : 'cockpit'; this.rig.cut(); }
      if (I.hit('cams')) { this.view = VIEWS[(VIEWS.indexOf(this.view) + 1) % VIEWS.length]; if (this.view !== 'cockpit') this.outside = this.view; this.rig.cut(); }
      if (I.hit('reset') && hands && this.race.running && me.released) { this.race.recover(car); me.invalid = true; this.rig.cut(); I.steer = 0; this.tip(''); this.offFor = 0; }
      if (I.hit('debug') || I.key('F3')) { this.debug = !this.debug; document.getElementById('debug').hidden = !this.debug; }
      if (I.hit('biasF', 'biasR')) car.brakeBias = clamp(car.brakeBias + (I.hit('biasF') ? 0.005 : -0.005), 0.48, 0.68);
      if (hands) this.stuck(car, dt);
    }
    if (net) { const behind = net.clock() - this.race.clock; if (behind > 0.5) this.race.skip(behind - DT); this.acc = clamp(net.clock() - this.race.clock, 0, 0.5); }
    else this.acc = Math.min(this.acc + dt, DT * 10);
    let n = 0;
    while (this.acc >= DT) {
      this.fleet.snapshot();
      if (hands && this.overlay) Object.assign(car.ctl, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
      else if (hands && !me.driver) { const sh = I.apply(car, DT, this.s); if (sh.up) this.doShift(car, 1); if (sh.down) this.doShift(car, -1); }
      this.race.step(DT); this.rec?.tick(); this.fx.emit(this.race.cars, this.rig.cam.position, DT); this.events(); if (drive && me.player) this.record(DT); this.acc -= DT; n++;
    }
    net?.update();
    if (drive) {
      const w = car.wheels; if (hands) I.rumble(car.absActive ? 0.25 : 0, Math.max(0, ...w.map((q) => (q.surf.type === 1 ? 0.55 : q.surf.type === 2 || q.surf.type === 3 ? 0.35 : 0))) * clamp(car.speed / 20, 0, 1));
      if (me.done) this.finishT += dt; if (!this.seated) this.follow(dt); this.hud.timer(net && !this.still ? net.left : null, { warm: 'Practice', qualify: 'Qualifying' }[net?.session.kind]);
      // Alone there is no need to wait for the last bot: let the rest of the session go by quickly.
      if (net?.solo && !this.seated && (I.key('Enter') || this.enough)) this.fast = true; this.enough = false;
    }
    this.fx.update(dt);
  }
  /** What a highlight sounds like, apart from the engines: contacts, the start signal and the crowd. */
  reelSound(clip, a, b) {
    const S = this.sound, now = (t) => t >= a && t < b; for (const h of this.rec.hits) if (now(h.t) && (h.i === clip.i || h.j === clip.i || clip.kind === 'start')) S.impact(h.v);
    if (clip.kind === 'start' && now(this.race.goAt)) { S.beep(980, 0.5); S.cheer(0.8, 3); } if (now(clip.t)) { if (clip.kind === 'finish') S.cheer(clip.pos === 1 ? 1 : 0.6, 4); else if (clip.kind === 'pass') S.cheer(0.55, 2.5); else if (clip.kind === 'contact' || clip.kind === 'slide') S.cheer(0.35, 2); }
  }
  /** In your own car, as opposed to watching the others because you have finished or joined too late. */
  get seated() { const me = this.race.playerEntry; return !this.watching && !(me.done && this.finishT > 4); }

  /** Off the road and hardly moving: say how to get back. */
  stuck(car, dt) {
    const R = this.race, off = R.running && car.speed < 9 && !R.inPitLane(car) && car.wheels.filter((w) => w.surf.type === 2 || w.surf.type === 3).length > 2; this.offFor = off ? this.offFor + dt : 0;
    if (off && this.offFor > 1.6 && this.offFor - dt <= 1.6) this.tip(this.touch.on ? 'Tap Reset to get back on the track.' : `Press ${keyNames(this.input.map, 'reset')} to get back on the track.`, 4);
  }

  /** Countdown on the grid screen and before a qualifying lap. */
  sessionClock() {
    const R = this.race, me = R.playerEntry;
    if (this.gridUp) { this.screens.gridIn(R.hold - R.clock); if (R.clock > -1) { this.gridUp = false; this.screens.close(); this.hud.show(true); this.input.capture = true; this.rig.cut(); if (me.player) this.tip('Hold the brake. Go when the red lights go out.'); } }
    if (R.opt.mode === 'qualify' && me.player && !me.released) { const left = Math.max(1, Math.ceil(me.release - R.clock)); this.hud.hint(`Out lap. You take over in ${left}. The others are ghosts, so you cannot hit them.`); if (left <= 3 && left !== this.beeped) { this.beeped = left; this.sound.beep(520); } }
  }

  /** Watch the cars that are still racing. Left and right pick another one. */
  follow(dt) {
    const R = this.race, I = this.input, on = R.order.filter((e) => !e.gone && e.released), run = on.filter((e) => !e.done && !e.absent), apart = on.filter((e) => e.absent && !e.done), step = this.stepTo || (I.key('ArrowRight', 'KeyD') ? 1 : I.key('ArrowLeft', 'KeyA') ? -1 : 0), pick = run.length ? run : on; let w = this.watched; this.stepTo = 0;
    if (I.hit('view', 'cams')) { this.tvView = this.tvView === 'tv' ? 'far' : 'tv'; this.rig.cut(); }
    // Only the cars that are still racing take turns. From a car that has just finished, the next one is the first of them.
    if (step && pick.length) { const k = pick.indexOf(w); w = pick[k < 0 ? (step > 0 ? 0 : pick.length - 1) : (k + step + pick.length) % pick.length]; this.doneT = 0; } else if (w?.done || w?.gone) { if ((this.doneT = (this.doneT ?? 0) + dt) > 3) w = null; }
    if (!w) { w = run[0] ?? on[0] ?? R.playerEntry; this.doneT = 0; } if (w !== this.watched) { this.watched = w; this.rig.cut(); }
    const n = run.length, quali = R.opt.mode === 'qualify', me = R.playerEntry, got = !me.player ? 'You joined during a race. You are in the next one.' : quali ? `Your lap: ${fmt(me.total)}, P${me.pos} so far.` : `You finished P${me.pos}.`;
    this.hud.watch(`<b>${quali ? '' : `P${w.pos} `}${esc(w.name)}</b><span>${got} ${R.opt.warm ? 'This is the practice before qualifying.' : n ? `Waiting for ${n === 1 ? esc(run[0].name) : `${n} cars`} to finish.` : apart.length ? `Waiting for ${apart.map((e) => esc(e.name)).join(', ')} to come back.` : 'Everyone is home.'}</span>${this.touch.on ? '' : `<span>${n > 1 ? '\u2190 \u2192 or A D for another car, ' : ''}${keyNames(I.map, 'view')} for another view</span>`}`, this.solo && n ? (this.fast ? 'Skipping ahead\u2026' : quali ? 'Skip to the grid' : 'Skip to the results') : '');
  }

  doShift(car, d) { if (car.shift(d)) this.sound.burst(d > 0 ? 900 : 600, 0.05, 0.16, 'bandpass'); }

  events() {
    const me = this.race.playerEntry, H = this.hud, live = this.state === 'drive';
    for (const e of this.race.drain()) {
      if (e.type === 'hit') { if (e.other) this.rec?.hit(e.car, e.other, e.v); if (e.v > 2.2) this.fx.sparks(e.x, e.y - 0.1, e.z, e.v); if (live && me.player && (e.car === me.car || e.other === me.car)) { this.sound.impact(e.v); this.rig.shake = Math.min(3, this.rig.shake + e.v * 0.18); } continue; }
      if (!live) continue; const mine = e.entry === me && me.player, quali = this.race.opt.mode === 'qualify', { warm } = this.race.opt; this.net?.report(e);
      if (e.type === 'go') { this.world.setLights(0); H.lights(0, false); H.hint(''); if (this.race.time < 1) { H.note('Go', 'good', 1300); this.sound.beep(980, 0.5); } }
      else if (e.type === 'release' && mine) { H.hint(''); H.note('Your car. The clock starts at the line', 'good', 2400); this.sound.beep(980, 0.5); this.input.steer = 0; }
      else if (e.type === 'line' && mine && quali) H.note(warm ? 'Practice lap 1' : 'Flying lap', 'good', 1800);
      else if (e.type === 'sector' && mine) { const i = e.i, all = Math.min(...this.race.entries.map((q) => q.bestSectors[i])); H.sector(i, e.t <= all + 1e-6 ? 'best' : e.t <= me.bestSectors[i] + 1e-6 ? 'good' : 'slow'); }
      else if (e.type === 'lap' && mine) this.lapDone(e);
      else if (e.type === 'limits' && mine) H.note(this.race.opt.mode === 'practice' || warm ? 'Track limits: this lap won\u2019t count' : `Track limits: warning ${e.n} of ${LIMITS - 1}${e.n === LIMITS - 1 ? `. Next time costs ${LIMITS_PENALTY} seconds` : ''}`, 'warn', 3000);
      else if (e.type === 'resets' && mine) H.note(`Reset: warning ${e.n} of ${RESETS - 1}${e.n === RESETS - 1 ? `. Next time costs ${RESET_PENALTY} seconds` : ''}`, 'warn', 3000);
      else if (e.type === 'penalty' && mine) H.note(`${e.why}: ${e.add} second penalty`, 'bad', 3600);
      else if (e.type === 'pit' && mine) H.note('Fuel and tires: hold still', '', 5000); else if (e.type === 'pitdone' && mine) H.note('Go. Pit limiter is on until the exit.', 'good');
      else if (e.type === 'finish' && mine) { H.note(quali ? `Qualifying lap ${fmt(me.total)}${me.penalty ? `, with ${me.penalty} s of penalties` : ''}` : `Finished P${me.pos}`, me.pos === 1 ? 'best' : 'good', 4000); this.finishT = 0; this.race.autopilot(me, { ...me.ai, skill: 0.8 }); }
      else if (e.type === 'finish' && !e.entry.bot) this.finished(e.entry);
      if (e.type === 'finish' && this.race.opt.mode === 'race' && !this.race.opt.warm && e.entry.pos === 1) this.sound.winner();
    }
  }

  lapDone(e) {
    const T = this.tele, H = this.hud, lap = { t: e.t, valid: e.valid, w: this.env.weather, rows: T.cur }; H.sector(2, 'slow'); const me = e.entry;
    H.sector(2, me.sectors[2] <= Math.min(...this.race.entries.map((q) => q.bestSectors[2])) + 1e-6 ? 'best' : me.sectors[2] <= me.bestSectors[2] + 1e-6 ? 'good' : 'slow');
    T.last = lap; T.laps.push(lap); if (e.valid && (!T.best || e.t < T.best.t)) T.best = lap; if (this.race.opt.mode !== 'qualify' || this.race.opt.warm) H.note(e.valid ? `${fmt(e.t)}${e.pb ? ', your best' : ''}` : `${fmt(e.t)}, not counted`, e.valid ? (e.pb ? 'best' : '') : 'warn', 3600);
    if (e.valid && (!this.ref || e.t < this.ref.t)) { this.ref = { t: e.t, w: lap.w, rows: lap.rows.map(({ s, t }) => ({ s: Math.round(s * 10) / 10, t: Math.round(t * 1000) / 1000 })) }; try { saveBest(this.ref, this.track.id); } catch { /* full */ } }
  }

  /** 20 Hz log of the player's car, one list per lap. */
  record(dt) {
    const me = this.race.playerEntry, c = me.car, T = this.tele; if (me.lap !== T.lap) { T.lap = me.lap; T.cur = []; T.k = 0; } T.k = (T.k || 0) + dt; if (T.k < 0.05 || me.done || me.lap < 1) return; T.k = 0; const r = (v, k = 100) => Math.round(v * k) / k;
    T.cur.push({ s: r(c.proj.s, 10), t: r(me.lapT, 1000), v: r(c.vf * 3.6, 10), thr: r(c.throttle), brk: r(c.ctl.brake), steer: r(c.steer, 1000), gear: c.gear, rpm: Math.round(c.rpm), d: r(c.proj.d), gLat: r(c.gLat), gLong: r(c.gLong), tire: c.wheels.map((w) => Math.round(w.temp)), slip: c.wheels.map((w) => r(w.kappa, 1000)), angle: c.wheels.map((w) => r(w.slip, 1000)) });
  }
  delta() { const me = this.race.playerEntry; if (!this.ref || me.lap < 1 || me.done) return null; const R = this.ref.rows, s = me.car.proj.s; let a = 0, b = R.length - 1; if (b < 2 || s < R[0].s || s > R[b].s) return null; while (b - a > 1) { const m = (a + b) >> 1; if (R[m].s <= s) a = m; else b = m; } const k = (s - R[a].s) / (R[b].s - R[a].s || 1); return me.lapT - (R[a].t + (R[b].t - R[a].t) * k); }
  exportTelemetry() { const u = URL.createObjectURL(new Blob([JSON.stringify({ track: this.track.name, length: this.track.L, settings: this.s, laps: this.tele?.laps ?? [] })], { type: 'application/json' })), a = document.createElement('a'); a.href = u; a.download = `${this.track.id}-telemetry.json`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); }

  /** The road as a flat mirror: the plane through the four tire contacts, eased so bumps do not shake the reflection. */
  roadPlane(car) {
    const [a, b, c, d] = car.wheels.map((w) => new THREE.Vector3(w.cx, w.cy, w.cz)), n = c.clone().sub(b).cross(d.clone().sub(a)).normalize(); if (n.y < 0) n.negate(); const p = a.add(b).add(c).add(d).multiplyScalar(0.25), P = this.plane;
    if (!P || n.y < 0.7 || P.p.distanceToSquared(p) > 400) return (this.plane = { p, n: n.y < 0.7 ? new THREE.Vector3(0, 1, 0) : n }); P.n.lerp(n, 0.2).normalize(); const gap = p.clone().sub(P.p).dot(P.n); P.p.copy(p).addScaledVector(P.n, -gap * 0.35); return P;
  }

  /** The fans watch the four cars nearest to the camera. A fast one, or one that has just won, gets them on their feet. */
  showOff(cam) {
    const show = CROWD.uShow.value, near = this.race.entries.filter((e) => !e.gone && !e.absent).map((e) => ({ e, d: Math.hypot(e.car.x - cam.position.x, e.car.z - cam.position.z) })).sort((a, b) => a.d - b.d); for (let i = 0; i < 4; i++) { const q = near[i]?.e; if (q) show[i].set(q.car.x, q.car.z, this.podium ? 1 : clamp(q.car.speed / 22, 0, 1) * (q.player ? 1 : 0.8)); else show[i].z = 0; }
  }

  /** Where the names of the other players go on the screen. */
  nameTags(entry, cam) {
    cam.updateMatrixWorld(); const out = [], v = new THREE.Vector3();
    for (const c of this.fleet.cars) { const e = c.e, far = e.bot ? 60 : 160; if (e === entry || e.gone) continue; const d = cam.position.distanceTo(c.pos); if (d > far) continue; v.copy(c.pos); v.y += 1.05; v.project(cam); if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) continue; out.push({ key: e, text: e.absent ? `${e.name} (away)` : e.bot ? e.code : e.name, kind: e.bot ? 'bot' : '', x: (v.x + 1) * innerWidth / 2, y: (1 - v.y) * innerHeight / 2, k: clamp((far - d) / (far * 0.4), 0, 1) }); }
    return out;
  }

  render(now, dt) {
    const race = this.race, menu = this.state === 'menu' || this.gridUp, me = race.playerEntry, play = this.replay, tv = menu || !this.seated, entry = play ? play.entry : menu ? this.focus : tv ? this.watched ?? me : me, view = play ? play.view : menu ? 'show' : tv ? this.tvView : this.view;
    this.rig.zoom = play ? 0.72 : 1; if (play?.cut) { play.cut = false; this.rig.cut(); }
    if (menu && !play && !this.stage && !this.gridUp && this.menuT !== undefined && (this.menuT += dt) > 26) { this.menuT = 0; this.focus = race.order[0]; this.rig.cut(); } this.menuT ??= 0; if (this.state !== 'paused') this.t += dt;
    const inside = view === 'cockpit'; this.fleet.update(clamp(this.acc / DT, 0, 1), { cockpit: inside ? entry : null, head: this.head, cam: this.rig.cam.position, solid: entry }); const c = this.fleet.cars.find((q) => q.e === entry), car = entry.car;
    if (this.cockpit.parent !== c.root) c.root.add(this.cockpit); this.cockpit.visible = inside; const delta = menu ? null : this.delta(); if (inside) this.cockpit.userData.update(car, car.steer, this.t, { lap: Math.max(1, me.lap), delta });
    if (this.podium) { this.podium.look(this.rig.cam); this.rig.first = true; } else if (this.state !== 'paused') this.rig.update(dt, car, c.pos, c.quat, view, this.state === 'drive' && this.input.on('back')); const beside = play || (this.podium && this.final); if (beside || this.rig.cam.view?.enabled) this.aside(beside);
    const cam = this.rig.cam, fwd = new THREE.Vector3(); cam.getWorldDirection(fwd); fwd.y = 0; fwd.normalize(); const size = view === 'tv' ? 60 : 46; this.sky.follow((tv ? c.pos.clone() : cam.position.clone().addScaledVector(fwd, size * 0.78)), size); this.sky.mat.uniforms.uTime.value = this.t; this.showOff(cam); this.world.update(cam.position, this.t); if (this.state === 'drive' || play || this.podium) for (const p of this.world.bangs) this.sound.firework(p, cam); this.world.bangs.length = 0; if (this.state === 'drive' && !this.gridUp && race.running && race.opt.mode === 'race') this.sound.festival(dt);
    this.fx.line.visible = !tv && this.s.line; this.fx.lineU.uS.value = car.proj.s; this.fx.lineU.uV.value = car.vf;
    this.grade.uniforms.uBlur.value = tv ? 0 : clamp((car.speed - 30) / 60, 0, 1) * (inside ? 0.022 : 0.05); this.grade.uniforms.uTime.value = this.t % 10;
    if (this.state === 'drive' && !this.gridUp) { if (!race.running) { if (race.lights !== this.litN) { if (race.lights) this.sound.beep(520); this.world.setLights(race.lights); } this.litN = race.lights; this.hud.lights(race.lights, true); } this.hud.update(race, now, { delta }); if (race.opt.net) this.hud.tags(this.nameTags(entry, cam)); if (this.debug) this.hud.debug(car, this.fps); }
    this.sound.cheering = this.s.fans && !this.quiet; this.sound.update(car, race.cars, cam, view, play || this.podium ? true : this.state === 'drive' && !this.gridUp && !this.still, { engines: !this.podium, slow: play?.slow ?? 1 });
    const live = this.state === 'paused' ? 0 : dt; cam.updateMatrixWorld(); WATER.uClock.value = this.t % 3600; this.fleet.px.value = (2 * Math.tan((cam.fov * Math.PI) / 360)) / this.pxH; this.rain.update(cam, live, this.pxH);
    if (live) this.fire.update(this.fleet.cars, live, this.t % 60, cam.position, (who, p) => { if (this.state === 'drive') this.sound.burst(150 + 120 * Math.random(), 0.07, (who === car ? 0.3 : 0.08) * p, 'lowpass'); });
    this.renderer.info.reset(); WATER.uMirrorOn.value = 0;
    if (this.mirror) { this.mirror.update(c.pos, [this.fleet.group, this.fx.line, this.rain.mesh, this.fire.mesh, ...this.world.mirror.hide], this.world.mirror.show, this.sky, this.fresh); this.fresh = false; }
    if (this.road && this.track.wet > 0) { const P = this.roadPlane(car); this.road.render(cam, P.p, P.n, [this.world.ribbon, this.fx.line, this.fx.skid, this.rain.mesh, ...this.world.mirror.hide], this.world.mirror.show, this.sky); }
    this.comp.render(dt);
    const rear = this.state === 'drive' && this.seated && !this.overlay && !this.gridUp && this.input.on('mirror') ? RearView.frame(innerWidth, innerHeight) : null; this.hud.mirror(rear); if (rear) this.rear.render(c, rear, [this.fx.line, this.fx.points, this.rain.mesh, this.cockpit]);
  }

  /** Move the middle of the picture into the space that the results leave free. */
  aside(on) {
    const cam = this.rig.cam, w = innerWidth, h = innerHeight, box = on && document.querySelector('#screens .side')?.getBoundingClientRect(); if (!box) { cam.clearViewOffset(); return; }
    const wide = box.right < w * 0.8, x = wide ? -box.right / 2 : 0, y = wide ? 0 : Math.max(0, h - Math.max(box.top, h * 0.3)) / 2; if (cam.view?.enabled && cam.view.offsetX === x && cam.view.offsetY === y && cam.view.fullWidth === w && cam.view.fullHeight === h) return; cam.setViewOffset(w, h, x, y, w, h);
  }
}

try { sessionStorage.removeItem('krgt.retry'); } catch { /* private mode */ }
const game = new Game(); if (import.meta.env.DEV) window.game = game; // for trying things out in the console during development
game.init().catch((e) => { console.error(e); document.getElementById('load-text').textContent = `Could not start: ${e.message}. This game needs WebGL 2 with hardware graphics turned on.`; });
