import { clamp } from './sim/math.js';
import { SURF } from './sim/track.js';

// Engine synth: eight exhaust pulses per cycle fed through two resonant pipes.
const WORKLET = `
class Engine extends AudioWorkletProcessor {
  static get parameterDescriptors(){ return [{name:'rpm',defaultValue:1500,minValue:300,maxValue:12000},{name:'load',defaultValue:0,minValue:0,maxValue:1},{name:'cut',defaultValue:0,minValue:0,maxValue:1}]; }
  constructor(){ super(); this.ph=0; this.d1=new Float32Array(2048); this.d2=new Float32Array(2048); this.i=0; this.lp=0; this.lp2=0; this.hp=0; this.px=0; this.n=0;
    this.amp=[1,.93,1.05,.9,1.02,.96,1.07,.91]; this.off=[0,.004,-.005,.006,-.003,.005,-.006,.002]; this.l=0; this.f1=0; this.f2=0; }
  process(_, [out], p){
    const o=out[0], rpm=p.rpm[0], load=p.load[0], cut=p.cut[0], dp=rpm/120/sampleRate;
    const L1=Math.floor(sampleRate/178), L2=Math.floor(sampleRate/263), op=.13+.5*load+rpm/30000;
    for(let k=0;k<o.length;k++){
      this.ph+=dp; if(this.ph>=1) this.ph-=1; this.l+=(load-this.l)*.0025;
      let x=0; const w=Math.random()*2-1; this.n+=(w-this.n)*.38;
      for(let c=0;c<8;c++){ let q=this.ph-c/8-this.off[c]; q-=Math.floor(q); const t=q*8; if(t<1.9){ const e=t<.12?t/.12:Math.exp(-(t-.12)*3.1); x+=this.amp[c]*e*(1-1.35*Math.min(1,t*.62))*(1+this.n*(.28+.5*this.l)); } }
      x*=(.2+.8*this.l)*(1-cut*.86);
      const a=this.d1[(this.i-L1+2048)&2047], b=this.d2[(this.i-L2+2048)&2047];
      this.f1+=(a-this.f1)*.42; this.f2+=(b-this.f2)*.5;
      this.d1[this.i]=x-this.f1*.6; this.d2[this.i]=x*.8+this.f2*.42; this.i=(this.i+1)&2047;
      let y=x*.75+this.f1*.7+this.f2*.55; this.lp+=(y-this.lp)*Math.min(.95,op); this.lp2+=(this.lp-this.lp2)*Math.min(.97,op*1.7);
      this.hp=.994*(this.hp+this.lp2-this.px); this.px=this.lp2; o[k]=Math.tanh(this.hp*1.5)*.62;
    }
    return true;
  }
}
registerProcessor('engine', Engine);`;

export class Sound {
  constructor() { this.ready = false; this.volume = 0.7; this.clips = {}; this.stands = []; this.fest = false; this.wait = 30; this.cheering = true; }

  async start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    this.master = C.createGain(); this.master.gain.value = this.volume;
    const comp = C.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5; this.master.connect(comp).connect(C.destination);
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
    try { await C.audioWorklet.addModule(url); } catch (e) { console.warn('Engine sound unavailable', e); return; } finally { URL.revokeObjectURL(url); }
    const engine = (dest) => { const n = new AudioWorkletNode(C, 'engine', { numberOfInputs: 0, outputChannelCount: [1] }), g = C.createGain(), f = C.createBiquadFilter(); g.gain.value = 0; f.type = 'lowpass'; f.frequency.value = 9000; n.connect(f).connect(g).connect(dest); return { n, g, f, rpm: n.parameters.get('rpm'), load: n.parameters.get('load'), cut: n.parameters.get('cut') }; };
    this.own = engine(this.master);
    this.others = Array.from({ length: 4 }, () => { const p = C.createStereoPanner(); p.connect(this.master); return { ...engine(p), p, last: 60 }; });
    const len = C.sampleRate * 2, buf = C.createBuffer(1, len, C.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; this.noise = buf;
    const layer = (type, f, q) => { const s = C.createBufferSource(); s.buffer = buf; s.loop = true; const b = C.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = C.createGain(); g.gain.value = 0; s.connect(b).connect(g).connect(this.master); s.start(0, Math.random()); return { b, g }; };
    this.skid = layer('bandpass', 1050, 5); this.skid2 = layer('bandpass', 1720, 9); this.wind = layer('lowpass', 500, 0.4); this.rough = layer('lowpass', 150, 1); this.spray = layer('highpass', 3200, 0.3);
    const f = C.createBiquadFilter(), g = C.createGain(), p = C.createStereoPanner(); f.type = 'lowpass'; f.frequency.value = 6000; g.gain.value = 0; f.connect(g).connect(p).connect(this.master); this.crowd = { f, g, p }; this.cheerT = 0; this.cheerV = 0;
    this.whine = C.createOscillator(); this.whine.type = 'triangle'; this.whineG = C.createGain(); this.whineG.gain.value = 0; this.whine.connect(this.whineG).connect(this.master); this.whine.start();
    this.ready = true; this.load();
  }

  burst(freq, dur, vol, type = 'lowpass') {
    if (!this.ready) return; const C = this.ctx, s = C.createBufferSource(), f = C.createBiquadFilter(), g = C.createGain(); s.buffer = this.noise; f.type = type; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, C.currentTime); g.gain.exponentialRampToValueAtTime(0.001, C.currentTime + dur); s.connect(f).connect(g).connect(this.master); s.start(0, Math.random()); s.stop(C.currentTime + dur);
  }
  beep(f, dur = 0.12, vol = 0.12) { if (!this.ready) return; const C = this.ctx, o = C.createOscillator(), g = C.createGain(); o.frequency.value = f; g.gain.setValueAtTime(vol, C.currentTime); g.gain.setTargetAtTime(0, C.currentTime + dur, 0.03); o.connect(g).connect(this.master); o.start(); o.stop(C.currentTime + dur + 0.2); }
  impact(v) { this.burst(420, 0.32, clamp(v / 9, 0.1, 1.1)); this.burst(2400, 0.12, clamp(v / 22, 0.03, 0.4), 'bandpass'); }

  /** The fans everywhere: louder at once, then dying down over `s` seconds. */
  cheer(v = 1, s = 4) { if (!this.ready) return; this.cheerV = Math.max(this.cheerV, v); this.cheerT = Math.max(this.cheerT, s); }
  /** The recordings. The ones for the Chinese New Year are only fetched on a festive map. */
  async load() {
    if (!this.ready) return; const get = async (name) => { if (this.clips[name] !== undefined) return; this.clips[name] = null; try { const r = await fetch(`/sound/${name}.mp3`); if (!r.ok) throw new Error(r.status); this.clips[name] = await this.ctx.decodeAudioData(await r.arrayBuffer()); } catch (e) { console.warn('No sound', name, e); delete this.clips[name]; } };
    await Promise.all(['cheer', ...(this.fest ? ['fireworks', 'lion-drums', 'new-year-end', 'new-year-short'] : [])].map(get));
    if (!this.fans && this.clips.cheer) { const s = this.ctx.createBufferSource(); s.buffer = this.clips.cheer; s.loop = true; s.connect(this.crowd.f); s.start(0, Math.random() * s.buffer.duration); this.fans = s; }
  }
  /** Another map: where its grandstands are, and whether it is dressed for the New Year. */
  place(stands, fest) { this.stands = stands ?? []; this.fest = fest; this.wait = 25 + Math.random() * 15; if (!fest) this.hush(); this.load(); }

  /** Play a piece of music. One that is already playing makes room for it. */
  music(name, vol = 0.55) {
    const b = this.clips?.[name]; if (!b) return 0; this.hush(0.5); const C = this.ctx, s = C.createBufferSource(), g = C.createGain(); s.buffer = b; g.gain.value = vol; s.connect(g).connect(this.master); s.start(); this.song = { s, g }; s.onended = () => { if (this.song?.s === s) this.song = null; }; return b.duration;
  }
  hush(over = 1.2) { const m = this.song; if (!m) return; this.song = null; const t = this.ctx.currentTime; m.g.gain.setTargetAtTime(0, t, over / 3); m.s.stop(t + over); }
  /** Now and then during a race on a festive map: a few bars of music, or the drums of a lion dance. */
  festival(dt) { if (!this.fest || !this.ready) return; this.wait -= this.song ? 0 : dt; if (this.wait > 0) return; this.turn = !this.turn; this.music(this.turn ? 'new-year-short' : 'lion-drums', 0.42); this.wait = 45 + Math.random() * 35; }
  /** The first car of a race on a festive map is home. */
  winner() { this.cheer(1, 6); if (this.fest) { this.music('new-year-end', 0.62); this.wait = 60; } }

  /** A firework shell opens at `p`. It is heard when it is in the picture, later and softer the further away it is. */
  firework(p, cam) {
    const b = this.clips?.fireworks; if (!b || (this.shells ?? 0) > 3) return; const v = p.clone().project(cam); if (v.z > 1 || Math.abs(v.x) > 1.15 || v.y > 1.6 || v.y < -1.1) return;
    const C = this.ctx, d = p.distanceTo(cam.position), t = C.currentTime + Math.min(1.1, d / 343), s = C.createBufferSource(), f = C.createBiquadFilter(), g = C.createGain(), w = C.createStereoPanner(), slot = Math.floor(Math.random() * 7) * 2; s.buffer = b; s.playbackRate.value = 0.9 + Math.random() * 0.2;
    f.type = 'lowpass'; f.frequency.value = clamp(9000 - d * 9, 1500, 9000) * (this.inside ? 0.5 : 1); g.gain.value = 0.95 / (1 + d / 330); w.pan.value = clamp(v.x, -1, 1) * 0.7; s.connect(f).connect(g).connect(w).connect(this.master); s.start(t, slot, 1.95); this.shells = (this.shells ?? 0) + 1; s.onended = () => this.shells--;
  }
  /** A short tune for the podium, with brass and drums. */
  fanfare(festive = false) {
    if (!this.ready) return; if (festive) { this.cheer(1, 9); const s = this.music('lion-drums', 0.75); this.after = s ? { t: s - 0.4, name: 'new-year-short' } : null; if (s) return; } const C = this.ctx, t0 = C.currentTime + 0.35, bus = C.createGain(), f = C.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2300; bus.gain.value = 0.16; f.connect(bus).connect(this.master);
    const note = (hz, at, len, v = 1) => { for (const [k, d] of [[1, -4], [1, 5], [2, 0], [0.5, 0]]) { const o = C.createOscillator(), g = C.createGain(), a = t0 + at; o.type = k === 2 ? 'triangle' : 'sawtooth'; o.frequency.value = hz * k; o.detune.value = d; g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime((k === 0.5 ? 0.3 : 0.4) * v, a + 0.035); g.gain.setTargetAtTime(0.26 * v, a + 0.05, 0.12); g.gain.setTargetAtTime(0, a + len, 0.07); o.connect(g).connect(f); o.start(a); o.stop(a + len + 0.6); } };
    const G = 392, C5 = 523.25, D5 = 587.33, E5 = 659.25, F5 = 698.46, G5 = 783.99, A5 = 880, C6 = 1046.5;
    for (const [hz, at, len] of [[G, 0, 0.13], [G, 0.18, 0.13], [C5, 0.36, 0.42], [E5, 0.9, 0.2], [D5, 1.13, 0.2], [C5, 1.36, 0.2], [F5, 1.6, 0.5], [E5, 2.2, 0.2], [F5, 2.45, 0.2], [G5, 2.7, 0.55], [A5, 3.35, 0.3], [G5, 3.7, 0.3], [C6, 4.05, 1.7]]) { note(hz, at, len); note(hz * 0.749, at, len, 0.5); }
    for (const at of [0.36, 1.6, 2.7, 4.05]) setTimeout(() => this.burst(120, 0.45, 0.8), (at + 0.35) * 1000); this.cheer(0.5, 3); setTimeout(() => this.cheer(1, 9), 4400);
  }

  /** `cheering` off keeps the fans quiet, everything else stays as it is. `engines` off leaves only the crowd; `slow` below 1 is slow motion. */
  update(car, cars, cam, mode, active, { engines = true, slow = 1 } = {}) {
    if (!this.ready) return;
    const t = this.ctx.currentTime, set = (p, v, k = 0.03) => p.setTargetAtTime(v, t, k), on = active ? 1 : 0;
    this.master.gain.setTargetAtTime(this.volume * on, t, 0.08);
    const dt = clamp(t - (this.was ?? t), 0, 0.2); this.was = t; this.cheerT -= dt; if (this.cheerT <= 0) this.cheerV = Math.max(0, this.cheerV - dt * 0.6);
    if (this.after && (this.after.t -= dt) <= 0) { if (!engines) this.music(this.after.name, 0.6); this.after = null; }
    // The fans in the nearest grandstand cheer as the car goes past them: loud beside them, a murmur from far away.
    const e = cam.matrixWorld.elements; let by = 0, pan = 0, far = 400; this.inside = mode === 'cockpit';
    if (engines) for (const q of this.stands) { const dx = q.x - cam.position.x, dz = q.z - cam.position.z, a = clamp(-(dx * q.tx + dz * q.tz), -q.half, q.half), nx = dx + q.tx * a, nz = dz + q.tz * a, d = Math.hypot(nx, nz), v = q.size / (1 + (Math.max(0, d - 8) / 26) ** 2); if (d < far) far = d; if (v > 0.02) { by += v; pan += v * clamp((nx * e[0] + nz * e[2]) / (d + 6), -1, 1); } }
    const roar = !this.cheering ? 0 : clamp(Math.max(this.cheerV, Math.min(1, by) * (0.5 + 0.5 * clamp(car.speed / 40, 0, 1))), 0, 1); set(this.crowd.g.gain, roar * (this.inside ? 0.8 : 1.05), 0.18); set(this.crowd.f.frequency, (this.cheerV > by ? 6500 : clamp(7500 - far * 38, 1300, 7500)) * (this.inside ? 0.55 : 1), 0.15); set(this.crowd.p.pan, by ? (pan / by) * 0.75 : 0, 0.12);
    if (!active) return;
    if (!engines) { for (const v of [this.own, ...this.others, this.skid, this.skid2, this.rough, this.wind, this.spray]) set(v.g.gain, 0, 0.1); set(this.whineG.gain, 0); return; }
    const inside = mode === 'cockpit', near = mode !== 'tv', pitch = 0.55 + 0.45 * slow;
    set(this.own.rpm, car.rpm * pitch, 0.012); set(this.own.load, clamp(car.throttle, 0, 1)); set(this.own.cut, car.shiftT > 0 && car.shifted > 0 ? 1 : car.limiter > 0 ? 0.8 : 0, 0.004);
    set(this.own.f.frequency, inside ? 3400 : 8500); set(this.own.g.gain, near ? (inside ? 0.62 : 0.5) * (0.62 + 0.38 * clamp(car.rpm / 8000, 0, 1)) : 0);
    let sl = 0, rough = 0, spray = 0;
    for (const w of car.wheels) {
      const hard = w.surf.type === SURF.ROAD || w.surf.type === SURF.PIT || w.surf.type === SURF.RUNOFF || w.surf.type === SURF.CURB;
      if (hard) sl = Math.max(sl, clamp((w.rho - 0.92) * 0.9, 0, 1) * clamp(w.slideV / 6, 0, 1) * clamp(w.load / 2800, 0, 1) * (1 - w.surf.damp * 0.8)); else rough = Math.max(rough, clamp(car.speed / 24, 0, 1));
      if (w.surf.type === SURF.CURB) rough = Math.max(rough, clamp(car.speed / 45, 0, 0.85)); spray = Math.max(spray, w.surf.damp * clamp(car.speed / 60, 0, 1));
    }
    const k = near ? 1 : clamp(1.25 - Math.hypot(car.x - cam.position.x, car.z - cam.position.z) / 70, 0, 0.7), wind = near ? 1 : 0; // from the side of the track the tires are heard when the car is close
    set(this.skid.g.gain, sl * 0.5 * k); set(this.skid.b.frequency, 820 + sl * 330 + car.speed * 2.5); set(this.skid2.g.gain, sl * sl * 0.32 * k); set(this.rough.g.gain, rough * 1.4 * k); set(this.rough.b.frequency, 90 + car.speed * 2.2);
    set(this.wind.g.gain, clamp(car.speed / 85, 0, 1) ** 2 * (inside ? 0.2 : 0.34) * wind); set(this.wind.b.frequency, 260 + car.speed * 11); set(this.spray.g.gain, spray * 0.12 * k);
    set(this.whine.frequency, 60 + Math.abs(car.wheels[2].omega) * 9.5, 0.02); set(this.whineG.gain, inside && car.gear ? 0.012 + 0.02 * car.throttle : 0);

    const list = cars.filter((c) => c !== car || !near).map((c) => ({ c, d: Math.hypot(c.x - cam.position.x, c.y - cam.position.y, c.z - cam.position.z) })).sort((a, b) => a.d - b.d).slice(0, 4);
    this.others.forEach((v, i) => {
      const q = list[i]; if (!q || q.d > 260) { set(v.g.gain, 0, 0.1); return; }
      const dx = q.c.x - cam.position.x, dz = q.c.z - cam.position.z, dy = q.c.y - cam.position.y, l = q.d + 0.1;
      const rel = ((near ? car.vx : 0) - q.c.vx) * (dx / l) + ((near ? car.vz : 0) - q.c.vz) * (dz / l), dop = clamp(343 / (343 - rel), 0.7, 1.4);
      set(v.rpm, q.c.rpm * dop * pitch, 0.03); set(v.load, q.c.throttle); set(v.g.gain, (0.5 / (1 + (q.d / 13) ** 1.45)) * (inside ? 0.6 : 1), 0.06); set(v.f.frequency, clamp(9000 - q.d * 42, 900, 9000)); set(v.p.pan, clamp((dx * e[0] + dy * e[1] + dz * e[2]) / l, -1, 1) * 0.85);
    });
  }
}
