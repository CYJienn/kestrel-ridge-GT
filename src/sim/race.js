import { clamp, rng, smooth, wrapAngle } from './math.js';
import { Vehicle } from './vehicle.js';
import { Driver } from './ai.js';
import { collideBarriers, collideCars } from './collision.js';
import { Remote } from './remote.js';
import { botCar } from '../liveries.js';

export const DT = 1 / 120;

export const ROSTER = [
  ['A. Lindqvist', 'LIN'], ['T. Moreau', 'MOR'], ['K. Adeyemi', 'ADE'], ['R. Castellan', 'CAS'], ['J. Whitlock', 'WHI'],
  ['S. Nakagawa', 'NAK'], ['P. Oliveira', 'OLI'], ['M. Haddad', 'HAD'], ['D. Kowalczyk', 'KOW'], ['E. Rahimi', 'RAH'],
  ['L. Fontaine', 'FON'], ['V. Petrescu', 'PET'], ['N. Okonkwo', 'OKO'], ['B. Sørensen', 'SOR'], ['C. Vandermeer', 'VAN'],
  ['H. Yamada', 'YAM'], ['F. Rossi', 'ROS'], ['G. Novak', 'NOV'], ['I. Lim', 'LIM'], ['O. Bergström', 'BER'], ['W. Tan', 'TAN'], ['Z. Farouk', 'FAR'], ['Q. Delacroix', 'DEL'], ['U. Mbeki', 'MBE'],
];
export const LEVELS = { rookie: 0.86, amateur: 0.905, pro: 0.945, elite: 0.98 };

/** Gaps: a time is noted every STEP metres, from BACK metres before the first line, which is behind the last place on the grid. */
const STEP = 10, BACK = 220;

/** What a trip off the road with all four wheels costs: in a race every fourth time, in qualifying every time after one warning. */
export const LIMITS_PENALTY = 3, QUALIFY_PENALTY = 2;
/** Being put back on the track saves a crash, so every third time costs something as well. */
export const RESETS = 3, RESET_PENALTY = 2;
/** Practice starts here, at speed. */
const RUN_UP = 260, RUN_SPEED = 45;
/**
 * Qualifying starts at the end of the out lap: the field comes round the last corner in a line, the first player in front, and
 * each driver takes over at their own place on the straight. Every car has the speed that belongs to its place, so all of them
 * cross the start line equally fast and nobody gains from where they start.
 */
const FRONT = 200, GAP = 12, SIDE = 1.7, OUT_PACE = 0.95, FROM = 1000, TICK = 0.02; // metres before the line, metres, metres, share of the ideal speed, metres, seconds

/**
 * Owns every car, the clock, scoring, pit stops and penalties. No rendering in here.
 * With `parked`, the cars stand on the grid for show. Three modes: `race`, `practice` (one car) and `qualify` (one flying lap each, all at the same time, one behind the other and driving through each other).
 * With `warm`, qualifying is that many practice laps instead, which count for nothing.
 * With `net`, some cars are driven on other computers. Those have `e.remote` set and are only predicted here.
 */
export class Race {
  constructor(track, opt = {}) {
    this.track = track;
    this.opt = { mode: 'race', laps: 5, rivals: 11, level: 'pro', wear: 1, seed: 1, playerGrid: null, aiPlayer: false, fuel: null, grid: null, net: false, goAt: null, clock: 0, parked: false, warm: 0, ...opt };
    const o = this.opt, race = o.mode === 'race', R = rng(o.seed * 101 + 7);
    this.time = o.net && race ? Math.max(0, o.clock - (o.goAt ?? 0)) : 0; this.clock = o.clock; this.running = !race; this.lights = 0; this.finished = false;
    this.hold = 1.2; this.goAt = o.parked ? Infinity : race ? o.goAt ?? this.hold + 5 + 0.5 + R() * 1.6 : 0;
    this.events = [];
    const fuelPerLap = track.fuelLap * o.wear, specs = o.grid ?? this.#soloGrid(R), count = specs.length;
    this.startFuel = o.fuel ?? clamp(race ? (o.laps + 1.2) * fuelPerLap : o.mode === 'qualify' ? (1.4 + (o.warm || 1)) * fuelPerLap : 30, 8, 100);
    this.entries = specs.map((spec, g) => {
      const car = new Vehicle(track), base = LEVELS[spec.level] ?? LEVELS[o.level] ?? LEVELS.pro, spread = race ? (0.5 - g / Math.max(1, count - 1)) * 0.022 : 0;
      const e = {
        car, player: false, bot: true, grid: g + 1, pos: g + 1, lap: 0, laps: [], best: Infinity, last: 0, lapT: 0, sector: 0, sectors: [0, 0, 0], bestSectors: [Infinity, Infinity, Infinity],
        progress: 0, prevS: 0, gate: 0, warnings: 0, resets: 0, penalty: 0, invalid: false, offT: 0, done: false, total: 0, stops: 0, pit: null, gap: 0,
        release: 0, released: o.mode !== 'qualify', gone: false, absent: false, ghostT: 0, remote: null, driver: null, ...spec,
      };
      car.entry = e; car.fuel = this.startFuel; car.useRate = o.wear; e.box = track.pit.boxes[g % track.pit.boxes.length];
      e.ai = { skill: Math.min(0.995, base + spread + (R() - 0.5) * 0.008), aggression: 0.3 + R() * 0.65, consistency: 0.62 + R() * 0.36, seed: o.seed * 50 + g };
      if (spec.away) this.release(e); else if (!o.parked && (!e.player || o.aiPlayer)) this.autopilot(e);
      if (race) car.place(track.L - 9 - g * 8.5, g % 2 ? -2.9 : 2.9);
      else car.place(track.L - RUN_UP, track.sample(track.lineN, track.L - RUN_UP), 0, RUN_SPEED);
      e.prevS = car.proj.s;
      e.progress = track.linS(car.proj.s);
      return e;
    });
    // Longer runs than one tank or one set of tires need a stop.
    if (race) for (const e of this.entries) if (e.bot && (e.driver || e.remote)) {
      const range = Math.max(1, (e.car.fuel - 0.5) / fuelPerLap);
      const wearLaps = 30 / o.wear;
      const need = Math.max(Math.ceil((o.laps + 0.15) / range), Math.ceil((o.laps - 1) / wearLaps)) - 1;
      e.stopLaps = Array.from({ length: Math.max(0, need) }, (_, k) => Math.round(((k + 1) * o.laps) / (need + 1) + (R() - 0.5) * 1.6));
    }
    this.cars = this.entries.map((e) => e.car);
    if (o.mode === 'qualify') { this.#planOutLap(); for (const e of this.entries) { this.#outLap(e, 0); e.prevS = e.car.proj.s; e.progress = track.linS(e.prevS); } }
    if (race && !o.parked) for (const e of this.entries) { const p = e.progress + BACK, n = Math.ceil(p / STEP); e.mark = { t: new Float32Array(Math.ceil((o.laps * track.L + BACK) / STEP) + 2), first: n, n, p, time: this.time, grid: this.time === 0, over: false }; }
    this.playerEntry = this.entries.find((e) => e.player);
    this.order = [...this.entries];
    this.onHit = (car, v, x, y, z, other) => this.events.push({ type: 'hit', car, v, x, y, z, other });
  }

  /** You against the roster, starting towards the back. */
  #soloGrid(R) {
    const o = this.opt, race = o.mode === 'race', count = race ? o.rivals + 1 : 1, slot = race ? clamp(o.playerGrid ?? Math.ceil(count * 0.7), 1, count) - 1 : 0;
    const order = Array.from({ length: ROSTER.length }, (_, i) => i).sort(() => R() - 0.5);
    return Array.from({ length: count }, (_, g) => {
      if (g === slot) return { player: true, bot: !!o.aiPlayer, name: 'You', code: 'YOU', num: 27 };
      const id = order[g > slot ? g - 1 : g]; return { name: ROSTER[id][0], code: ROSTER[id][1], num: botCar(id).num, rosterId: id };
    });
  }

  // --- Who drives a car ------------------------------------------------------

  /** Let the driver model take the wheel. */
  autopilot(e, ai = e.ai) {
    const D = (e.driver = new Driver(e.car, this.track, ai)); D.box = e.box; Object.assign(e.car.assist, { abs: true, tc: true, esc: false, auto: true });
    if (this.opt.net && e.done) D.wantPit = true;
    if (e.released && this.inPitLane(e.car)) { D.wantPit = D.inPit = true; D.needsService = !e.serviced; }
  }
  /** From now on another computer drives this car. */
  release(e) { e.driver = null; e.pit = null; e.remote = new Remote(e.car); Object.assign(e.car.assist, { abs: true, tc: true, esc: false, auto: false }); }
  /** From now on this computer drives this car, starting from where it was last seen. */
  take(e, auto) {
    const going = this.opt.mode === 'race' ? this.clock >= this.goAt : e.released; // by the clock: after a reload no step has been made yet
    if (e.absent || (!auto && going && this.opt.net)) this.#stand(e, true); // back from being away: drive on from where the car was left
    e.absent = false; e.remote = null; e.pit = null; e.prevS = e.car.proj.s; e.car.assist.auto = true;
    if (e.stopLaps) e.stopLaps = e.stopLaps.slice(e.stops);
    if (auto) this.autopilot(e); else e.driver = null;
  }
  /**
   * The player of this car is gone, and nobody drives for them. The car stops where it was last heard of and becomes a ghost,
   * on every computer in the same place, until they are back.
   */
  park(e) { if (e.absent) return; e.absent = true; e.driver = null; e.pit = null; if (e.released && !e.done) this.#stand(e, false); }
  /** Another computer drives this car again. It says where the car is with its next message. */
  back(e) { if (!e.absent) return; e.absent = false; e.remote?.forget(); }
  /** Put a car down where it was last heard of, standing still. */
  #stand(e, solid) {
    const c = e.car, T = this.track, was = c.proj.s, at = e.remote?.last ?? { x: c.x, z: c.z, yaw: Math.atan2(c.R[2], c.R[8]) }, p = {}, temp = c.wheels.map((w) => [w.wear, w.temp, w.core]);
    T.project(at.x, at.z, -1, p); const top = (p.d > 0 ? T.barL[p.i] : T.barR[p.i]) - 1.2; c.place(p.s, clamp(p.d, -top, top), wrapAngle(at.yaw - T.worldAt(p.s, p.d).yaw), 0); c.wheels.forEach((w, i) => { [w.wear, w.temp, w.core] = temp[i]; });
    c.gear = 1; Object.assign(c.ctl, { steer: 0, throttle: 0, brake: 1, handbrake: 1 }); e.progress += T.linS(c.proj.s - was); e.prevS = c.proj.s; e.remote?.forget(); if (solid) e.ghostT = 3;
  }
  /** The race clock belongs to the server. After a long pause (a hidden tab), move on without simulating what was missed. */
  skip(t) { this.clock += t; for (const e of this.entries) { if (!e.done && e.lap > 0 && this.running) e.lapT += t; e.remote?.forget(); } }

  recover(car) {
    const T = this.track, s = car.proj.s, inLane = T.pitWall[car.proj.i] && car.proj.d < -T.pit.wallOffset;
    let at = s;
    // Drop the car somewhere clear.
    for (let k = 0; k < 12; k++) {
      if (this.cars.every((o) => o === car || Math.abs(T.linS(o.proj.s - at)) > 9)) break;
      at -= 10;
    }
    // Rolling, so going off costs time but not the whole race.
    car.place((at + T.L) % T.L, inLane ? T.pitD[car.proj.i] : T.sample(T.lineN, at), 0, inLane || !this.running ? 0 : 14);
    if (this.opt.net && car.entry) car.entry.ghostT = 2.5; // others may be closer than this screen shows
    this.events.push({ type: 'reset', car }); this.#countReset(car.entry);
  }

  /** Only the player asks to be put back. A bot is only put back when it is stuck. */
  #countReset(e) {
    const o = this.opt; if (!e?.player || e.driver || e.remote || e.done || !this.running || o.warm || o.mode === 'practice') return;
    e.resets = (e.resets + 1) % RESETS; if (e.resets) return void this.events.push({ type: 'resets', entry: e, n: e.resets });
    e.penalty += RESET_PENALTY; this.events.push({ type: 'penalty', entry: e, why: `${RESETS} resets`, add: RESET_PENALTY });
  }

  /** Cars that others drive through: everyone in qualifying, and online also finished cars and ones just put back on track. */
  #ghost(e, dt) {
    const c = e.car;
    if (e.ghostT > 0) { e.ghostT -= dt; if (e.ghostT <= 0 && this.cars.some((o) => o !== c && !o.out && Math.hypot(o.x - c.x, o.z - c.z) < 5)) e.ghostT = 0.1; }
    c.out = e.gone || e.absent || this.opt.mode === 'qualify' || (this.opt.net && e.done) || e.ghostT > 0 || !!e.remote?.ghost(this.clock);
  }

  /** The way to the line at the end of the out lap: metres before the line after each tick, and at which tick each car takes its place. */
  #planOutLap() {
    const T = this.track, [front, gap] = T.def.queue ?? [FRONT, GAP], d = (this.path = [FROM]); while (d.at(-1) > front) { const at = d.at(-1); d.push(at - T.lineV[Math.floor((T.L - at) / T.ds) % T.n] * OUT_PACE * TICK); }
    for (const e of this.entries) { e.spot = front + (e.grid - 1) * gap; const n = d.findIndex((q) => q <= e.spot); e.due = n - (e.spot - d[n]) / (d[n - 1] - d[n]); }
  }
  /** Move a car along the end of its out lap. This needs no news from other computers: the clock alone says where everyone is. */
  #outLap(e, dt, clock = this.clock) {
    const T = this.track, P = this.path, c = e.car, { spot } = e;
    const k = clamp(e.due - (e.release - clock) / TICK, 0, P.length - 1.001), i = Math.floor(k), to = P[i] + (P[i + 1] - P[i]) * (k - i);
    const side = (at) => { const w = smooth(spot + 120, spot, at); return T.sample(T.lineN, T.L - at) * (1 - w) + (e.grid % 2 ? SIDE : -SIDE) * w; }, slope = (side(to - 2) - side(to + 2)) / 4, bend = wrapAngle(T.worldAt(T.L - to + 3, 0).yaw - T.worldAt(T.L - to, 0).yaw) / 3;
    c.place(T.L - to, side(to), Math.atan(slope), (P[i] - P[i + 1]) / TICK); c.steer = Math.atan(bend * 2.7); c.throttle = 0.7; for (const w of c.wheels) { w.spin += w.omega * dt; w.steer = w.front ? c.steer : 0; }
  }

  #release(e) {
    this.#outLap(e, 0, Math.min(this.clock - DT, e.release)); e.released = true; e.prevS = e.car.proj.s; e.progress = this.track.linS(e.prevS);
    if (e.remote) { e.remote.forget(); e.remote.heard = Math.max(e.remote.heard, this.clock); Object.assign(e.remote.ctl, { steer: 0, throttle: 1, brake: 0, handbrake: 0 }); }
    this.events.push({ type: 'release', entry: e });
  }

  step(dt = DT) {
    this.clock += dt;
    if (!this.running) {
      const t = this.clock - this.hold;
      this.lights = this.clock >= this.goAt || this.opt.parked ? 0 : clamp(Math.floor(t) + 1, 0, 5);
      if (this.clock >= this.goAt) { this.running = true; this.events.push({ type: 'go' }); }
    } else this.time += dt;
    if (this.opt.net) this.time = Math.max(0, this.clock - this.goAt);

    this.tick = (this.tick || 0) + 1;
    for (const e of this.entries) {
      const c = e.car;
      if (e.gone) { c.out = true; continue; }
      if (!e.released && this.clock >= e.release) { this.#release(e); if (e.absent) this.#stand(e, false); }
      this.#ghost(e, dt); if (e.absent && e.released) { if (this.running && e.lap > 0 && !e.done) e.lapT += dt; continue; } if (!e.released) { this.#outLap(e, dt); continue; }
      if (e.remote) e.remote.drive(this.clock);
      else if (e.driver) {
        // Drivers think at 60 Hz, half of them on each physics tick.
        if ((this.tick + e.grid) % 2 === 0) e.driver.update(dt * 2, this.cars, this);
      }
      if (!e.driver) this.#draft(c);
      if (!this.running) { c.ctl.brake = 1; c.ctl.handbrake = 1; if (e.driver) c.ctl.throttle = this.lights >= 4 ? 0.45 : 0.1; }
      if (!e.remote) this.#pit(e, dt);
      c.step(dt);
      e.remote?.follow(this.clock, dt);
    }
    const n = this.cars.length;
    for (let a = 0; a < n; a++) {
      const A = this.entries[a]; if (A.gone || (A.absent && A.released)) continue;
      collideBarriers(this.cars[a], this.track, this.onHit);
      if (this.cars[a].out) continue;
      for (let b = a + 1; b < n; b++) {
        const B = this.entries[b]; if (this.cars[b].out || (A.remote && B.remote)) continue; // two distant cars: their own computers sort it out
        collideCars(this.cars[a], this.cars[b], this.onHit, A.remote || B.remote ? 0.04 : Infinity);
      }
    }
    for (const e of this.entries) if (!e.gone && !e.absent) { this.#score(e, dt); if (e.mark) this.#mark(e); }
    this.rank();
  }

  #draft(car) {
    const T = this.track; car.draft = 0; if (car.out) return;
    for (const o of this.cars) if (o !== car && !o.out) {
      const gap = T.linS(o.proj.s - car.proj.s);
      if (gap > 4.5 && gap < 50) car.draft = Math.max(car.draft, clamp(1 - (gap - 5) / 45, 0, 1) * clamp(1 - Math.abs(o.proj.d - car.proj.d) / 2.2, 0, 1) * smooth(25, 45, car.vf));
    }
  }

  inPitLane(car) {
    const T = this.track, rel = T.linS(car.proj.s), P = T.pit;
    return rel > P.laneFrom && rel < P.laneTo && car.proj.d < -T.pit.wallOffset + 0.5;
  }

  /**
   * Too little fuel for another lap after this one. Bots plan their stops before the start, but a player's car has no plan,
   * and one that a bot drives after a dropout would stop on the track and keep the race from ending.
   */
  #lowFuel(e) {
    const o = this.opt, perLap = this.track.fuelLap * o.wear; if (o.mode !== 'race' || e.lap >= o.laps) return false;
    const toLine = e.lap > 0 ? 1 - e.car.proj.s / this.track.L : 1;
    return e.car.fuel < (toLine + 1) * perLap + 0.5;
  }

  #pit(e, dt) {
    const T = this.track, c = e.car, D = e.driver, lane = this.inPitLane(c);
    if (D && !e.done && e.stopLaps?.length && e.lap >= e.stopLaps[0] && !D.wantPit) { D.wantPit = true; e.stopLaps.shift(); }
    if (D && !e.done && !D.wantPit && this.#lowFuel(e)) D.wantPit = true;
    c.speedCap = lane ? T.pit.speed : 0;
    if (lane && !e.wasLane && c.vf > T.pit.speed + 3 && !D && e.released) { e.penalty += 5; this.events.push({ type: 'penalty', entry: e, why: 'Pit lane speeding', add: 5 }); }
    e.wasLane = lane;
    if (lane && !D && c.vf > T.pit.speed + 0.4) c.ctl.brake = Math.max(c.ctl.brake, 0.25);

    const near = lane && Math.abs(T.linS(c.proj.s - e.box)) < 3.2 && c.proj.d < T.pit.boxD + 2.4;
    if (!e.pit && near && c.speed < 0.6 && !e.serviced && !e.done && (!D || D.needsService)) {
      const left = this.opt.mode === 'race' ? this.opt.laps - e.lap + 1.2 : 12;
      const fuelTo = clamp(left * T.fuelLap * this.opt.wear, 8, 100);
      e.pit = { t: 0, tires: 7.5, fuelTo: Math.max(c.fuel, fuelTo) };
      e.pit.need = Math.max(e.pit.tires, (e.pit.fuelTo - c.fuel) / 3.6);
      e.stops++; this.events.push({ type: 'pit', entry: e });
    }
    if (e.pit) {
      const p = e.pit; p.t += dt;
      c.ctl.throttle = 0; c.ctl.brake = 1;
      if (D) D.service = true;
      c.fuel = Math.min(p.fuelTo, c.fuel + 3.6 * dt);
      if (p.t >= p.need) {
        for (const w of c.wheels) { w.wear = 0; w.temp = w.core = 68; }
        c.damage = 0; e.pit = null; e.serviced = true; c.ctl.brake = 0;
        if (D) { D.service = false; D.needsService = false; }
        this.events.push({ type: 'pitdone', entry: e });
      }
    }
    if (!lane) e.serviced = false;
  }

  #score(e, dt) {
    const T = this.track, c = e.car, s = c.proj.s;
    if (this.running && e.lap > 0 && !e.done) e.lapT += dt; // the clock starts at the line
    let ds = s - e.prevS;
    if (ds > T.L / 2) ds -= T.L; else if (ds < -T.L / 2) ds += T.L;
    e.progress += ds; e.prevS = s;
    if (e.remote || !e.released) return; // Another computer keeps this car's score.
    if (e.done) return; // Cars keep driving after the flag, but nothing they do counts.

    // Sector and lap gates are only counted in order, going forwards.
    if (e.gate < 2 && e.lap > 0 && s > T.sectors[e.gate] && s < T.sectors[e.gate] + 60) {
      const done = e.lapT - (e.gate ? e.sectors[0] : 0);
      e.sectors[e.gate] = done; if (done < e.bestSectors[e.gate]) e.bestSectors[e.gate] = done;
      if (e.player) this.events.push({ type: 'sector', entry: e, i: e.gate, t: done });
      e.gate++;
    }
    const crossed = ds > 0 && s < 60 && s - ds < 0;
    if (crossed && (e.gate === 2 || e.lap === 0)) {
      if (e.lap > 0) {
        const t = e.lapT;
        e.sectors[2] = t - e.sectors[0] - e.sectors[1];
        if (e.sectors[2] < e.bestSectors[2]) e.bestSectors[2] = e.sectors[2];
        e.laps.push({ t, valid: !e.invalid, wear: c.wheels.map((w) => w.wear), fuel: c.fuel });
        e.last = t;
        const pb = !e.invalid && t < e.best;
        if (pb) e.best = t;
        this.events.push({ type: 'lap', entry: e, t, pb, valid: !e.invalid });
      }
      e.lap++; e.lapT = 0; e.gate = 0; e.invalid = false; if (e.lap === 1) this.events.push({ type: 'line', entry: e });
      // Everyone drives the full distance, also after the winner is home.
      const over = this.opt.mode === 'race' ? e.lap > this.opt.laps : this.opt.mode === 'qualify' && e.lap > (this.opt.warm || 1);
      if (over && !e.done) {
        e.done = true; e.total = (this.opt.warm ? (Number.isFinite(e.best) ? e.best : e.last) : this.opt.mode === 'qualify' ? e.last : this.time) + e.penalty;
        if (e.driver && this.opt.net) e.driver.wantPit = true;
        this.events.push({ type: 'finish', entry: e });
        if (e.player) this.finished = true;
      }
    }

    // Track limits: all four wheels beyond the white line.
    if (this.running && !e.done && !this.inPitLane(c) && !(T.pitOn[c.proj.i] && c.proj.d < 0)) {
      const off = c.wheels.every((w) => Math.abs(w.surf.d) > w.surf.hw + 0.15) && c.speed > 8;
      if (off && !e.off) {
        e.off = true; e.invalid = true; e.warnings++;
        const quali = this.opt.mode === 'qualify' && !this.opt.warm, add = quali ? QUALIFY_PENALTY : LIMITS_PENALTY, pen = e.player && (quali ? e.lap === 1 && e.warnings > 1 : this.opt.mode === 'race' && e.warnings % 4 === 0);
        if (pen) e.penalty += add;
        this.events.push(pen ? { type: 'penalty', entry: e, why: 'Track limits', add } : { type: 'limits', entry: e, n: e.warnings });
      }
      if (!off && Math.abs(c.proj.d) < T.hw[c.proj.i]) e.off = false;
    }
  }

  // --- Order and gaps ----------------------------------------------------------

  /** Note when a car first reaches each point of the race, every 10 metres. */
  #mark(e) {
    const m = e.mark, p = e.progress + BACK, dt = this.time - m.time; if (m.over) return;
    if (p - m.p > 60 && p - m.p > 120 * dt) { m.first = m.n = Math.ceil(p / STEP); m.grid = false; } // put somewhere else by news from afar: what lies between was not seen here
    else for (; m.n * STEP <= p && m.n < m.t.length; m.n++) m.t[m.n] = m.time + dt * clamp((m.n * STEP - m.p) / Math.max(1e-6, p - m.p), 0, 1);
    m.p = p; m.time = this.time; m.over = e.done;
  }
  /** When car `e` was at `p` metres into the race. NaN just after the start, for places behind its own on the grid. */
  #when(e, p) {
    const m = e.mark, x = p + BACK, k = Math.floor(x / STEP);
    if (m.n > m.first && x >= m.first * STEP) {
      if (k + 1 < m.n) return m.t[k] + (m.t[k + 1] - m.t[k]) * (x / STEP - k);
      const a = m.n - 1; return m.p > a * STEP ? m.t[a] + (m.time - m.t[a]) * Math.min(1, (x - a * STEP) / (m.p - a * STEP)) : m.t[a];
    }
    if (m.grid && this.time < 12) return NaN;
    // It was never seen there. Work back from the earliest moment that is known, at a normal race pace.
    const [at, t] = m.n > m.first ? [m.first * STEP - BACK, m.t[m.first]] : e.done ? [this.opt.laps * this.track.L, e.total - e.penalty] : [m.p - BACK, m.time]; return t - this.#pace(p, at);
  }
  /** Seconds that the way from `a` to `b` takes at a normal race pace. */
  #pace(a, b) {
    const T = this.track; if (!this.sums) { this.sums = new Float64Array(T.n + 1); for (let i = 0; i < T.n; i++) this.sums[i + 1] = this.sums[i] + (T.ds / T.lineV[i]) * 1.08; }
    const at = (p) => { const lap = Math.floor(p / T.L), x = (p - lap * T.L) / T.ds, i = Math.min(T.n - 1, Math.floor(x)); return lap * this.sums[T.n] + this.sums[i] + (this.sums[i + 1] - this.sums[i]) * Math.min(1, x - i); }; return at(b) - at(a);
  }

  /**
   * Who is where, and how far behind. As in real racing, the gap is time: how long ago the leader was at the point where a car is
   * now. So it can only grow down the order, and at the flag it is the gap in the result. Once someone is home, everyone
   * is placed by the time they will have at this rate, penalties included.
   */
  rank() {
    const E = this.order, race = this.opt.mode === 'race' && !this.opt.parked, first = (a, b) => (a.gone !== b.gone ? a.gone - b.gone : a.released !== b.released ? b.released - a.released : 0);
    let ref = null; if (race) for (const e of E) if (e.done && !e.gone && (!ref || e.total - e.penalty < ref.total - ref.penalty)) ref = e;
    if (ref) for (const e of E) e.behind = e.done ? e.total - ref.total : this.time - this.#when(ref, Math.min(e.progress, this.opt.laps * this.track.L)) + e.penalty - ref.penalty;
    E.sort((a, b) => first(a, b) || (ref ? a.behind - b.behind : a.done && b.done ? a.total - b.total : a.done ? -1 : b.done ? 1 : b.progress - a.progress));
    const lead = E[0]; E.forEach((e, i) => { e.pos = i + 1; e.gap = e === lead ? 0 : ref ? e.behind - lead.behind : race ? this.time - this.#when(lead, e.progress) : e.done && lead.done ? e.total - lead.total : NaN; });
  }

  drain() { const ev = this.events; this.events = []; return ev; }
}
