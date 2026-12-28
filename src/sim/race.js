import { clamp, rng, smooth } from './math.js';
import { Vehicle } from './vehicle.js';
import { Driver } from './ai.js';
import { collideBarriers, collideCars } from './collision.js';

export const DT = 1 / 120;

export const ROSTER = [
  ['A. Lindqvist', 'LIN'], ['T. Moreau', 'MOR'], ['K. Adeyemi', 'ADE'], ['R. Castellan', 'CAS'], ['J. Whitlock', 'WHI'],
  ['S. Nakagawa', 'NAK'], ['P. Oliveira', 'OLI'], ['M. Haddad', 'HAD'], ['D. Kowalczyk', 'KOW'], ['E. Rahimi', 'RAH'],
  ['L. Fontaine', 'FON'], ['V. Petrescu', 'PET'], ['N. Okonkwo', 'OKO'], ['B. Sørensen', 'SOR'], ['C. Vandermeer', 'VAN'],
];
export const LEVELS = { rookie: 0.86, amateur: 0.905, pro: 0.945, elite: 0.98 };

/** Owns every car, the clock, scoring, pit stops and penalties. No rendering in here. */
export class Race {
  constructor(track, opt = {}) {
    this.track = track;
    this.opt = { mode: 'race', laps: 5, rivals: 11, level: 'pro', wear: 1, seed: 1, playerGrid: null, aiPlayer: false, fuel: null, ...opt };
    const o = this.opt, race = o.mode === 'race', R = rng(o.seed * 101 + 7);
    this.time = 0; this.clock = 0; this.running = !race; this.lights = 0; this.finished = false;
    this.hold = 1.2; this.goAt = race ? this.hold + 5 + 0.5 + R() * 1.6 : 0;
    this.events = [];
    this.entries = [];
    const count = race ? o.rivals + 1 : 1;
    const slot = race ? clamp(o.playerGrid ?? Math.ceil(count * 0.7), 1, count) - 1 : 0;
    const fuelPerLap = 2.95 * o.wear;
    this.startFuel = o.fuel ?? clamp(race ? (o.laps + 1.2) * fuelPerLap : 30, 8, 100);
    const order = Array.from({ length: ROSTER.length }, (_, i) => i).sort(() => R() - 0.5);
    for (let g = 0, a = 0; g < count; g++) {
      const player = g === slot, car = new Vehicle(track);
      const e = {
        car, player, grid: g + 1, pos: g + 1, lap: 0, laps: [], best: Infinity, last: 0, lapT: 0, sector: 0, sectors: [0, 0, 0], bestSectors: [Infinity, Infinity, Infinity],
        progress: 0, prevS: 0, gate: 0, warnings: 0, penalty: 0, invalid: false, offT: 0, done: false, total: 0, stops: 0, pit: null, gap: 0,
      };
      car.entry = e;
      if (player) Object.assign(e, { name: 'You', code: 'YOU', num: 27 });
      else {
        const id = order[a++], base = LEVELS[o.level] ?? LEVELS.pro;
        Object.assign(e, { name: ROSTER[id][0], code: ROSTER[id][1], num: 3 + id * 6 + (id % 3) });
        e.rosterId = id;
      }
      if (!player || o.aiPlayer) {
        const base = LEVELS[o.level] ?? LEVELS.pro, spread = race ? (0.5 - g / Math.max(1, count - 1)) * 0.022 : 0;
        e.driver = new Driver(car, track, { skill: Math.min(0.995, base + spread + (R() - 0.5) * 0.008), aggression: 0.3 + R() * 0.65, consistency: 0.62 + R() * 0.36, seed: o.seed * 50 + g });
      }
      car.fuel = this.startFuel; car.useRate = o.wear;
      e.box = track.pit.boxes[g % 16];
      if (e.driver) e.driver.box = e.box;
      if (race) car.place(track.L - 9 - g * 8.5, g % 2 ? -2.9 : 2.9);
      else car.place(track.L - 260, track.sample(track.lineN, track.L - 260), 0, 45);
      e.prevS = car.proj.s;
      e.progress = car.proj.s - track.L;
      this.entries.push(e);
    }
    // Longer runs than one tank or one set of tires need a stop.
    if (race) for (const e of this.entries) if (e.driver) {
      const range = Math.max(1, (e.car.fuel - 0.5) / fuelPerLap);
      const wearLaps = 30 / o.wear;
      const need = Math.max(Math.ceil((o.laps + 0.15) / range), Math.ceil((o.laps - 1) / wearLaps)) - 1;
      e.stopLaps = Array.from({ length: Math.max(0, need) }, (_, k) => Math.round(((k + 1) * o.laps) / (need + 1) + (R() - 0.5) * 1.6));
    }
    this.cars = this.entries.map((e) => e.car);
    this.playerEntry = this.entries.find((e) => e.player);
    this.order = [...this.entries];
    this.onHit = (car, v, x, y, z, other) => this.events.push({ type: 'hit', car, v, x, y, z, other });
  }

  recover(car) {
    const T = this.track, s = car.proj.s, inLane = T.pitWall[car.proj.i] && car.proj.d < -T.pit.wallOffset;
    let at = s;
    // Drop the car somewhere clear.
    for (let k = 0; k < 12; k++) {
      if (this.cars.every((o) => o === car || Math.abs(T.linS(o.proj.s - at)) > 9)) break;
      at -= 10;
    }
    car.place((at + T.L) % T.L, inLane ? T.pitD[car.proj.i] : T.sample(T.lineN, at), 0, 0);
    this.events.push({ type: 'reset', car });
  }

  step(dt = DT) {
    this.clock += dt;
    if (!this.running) {
      const t = this.clock - this.hold;
      this.lights = this.clock >= this.goAt ? 0 : clamp(Math.floor(t) + 1, 0, 5);
      if (this.clock >= this.goAt) { this.running = true; this.events.push({ type: 'go' }); }
    } else this.time += dt;

    this.tick = (this.tick || 0) + 1;
    for (const e of this.entries) {
      const c = e.car;
      if (e.driver) {
        // Drivers think at 60 Hz, half of them on each physics tick.
        if ((this.tick + e.grid) % 2 === 0) e.driver.update(dt * 2, this.cars, this);
      }
      if (!e.driver) this.#draft(c);
      if (!this.running) { c.ctl.brake = 1; c.ctl.handbrake = 1; if (e.driver) c.ctl.throttle = this.lights >= 4 ? 0.45 : 0.1; }
      this.#pit(e, dt);
      c.step(dt);
    }
    const n = this.cars.length;
    for (let a = 0; a < n; a++) {
      collideBarriers(this.cars[a], this.track, this.onHit);
      for (let b = a + 1; b < n; b++) collideCars(this.cars[a], this.cars[b], this.onHit);
    }
    for (const e of this.entries) this.#score(e, dt);
    this.#rank();
  }

  #draft(car) {
    const T = this.track; car.draft = 0;
    for (const o of this.cars) if (o !== car) {
      const gap = T.linS(o.proj.s - car.proj.s);
      if (gap > 4.5 && gap < 50) car.draft = Math.max(car.draft, clamp(1 - (gap - 5) / 45, 0, 1) * clamp(1 - Math.abs(o.proj.d - car.proj.d) / 2.2, 0, 1) * smooth(25, 45, car.vf));
    }
  }

  inPitLane(car) {
    const T = this.track, rel = T.linS(car.proj.s), P = T.pit;
    return rel > P.laneFrom && rel < P.laneTo && car.proj.d < -T.pit.wallOffset + 0.5;
  }

  #pit(e, dt) {
    const T = this.track, c = e.car, D = e.driver, lane = this.inPitLane(c);
    if (D && e.stopLaps?.length && e.lap >= e.stopLaps[0] && !D.wantPit) { D.wantPit = true; e.stopLaps.shift(); }
    c.speedCap = lane ? T.pit.speed : 0;
    if (lane && !e.wasLane && c.vf > T.pit.speed + 3 && !D) { e.penalty += 5; this.events.push({ type: 'penalty', entry: e, why: 'Pit lane speeding', add: 5 }); }
    e.wasLane = lane;
    if (lane && !D && c.vf > T.pit.speed + 0.4) c.ctl.brake = Math.max(c.ctl.brake, 0.25);

    const near = lane && Math.abs(T.linS(c.proj.s - e.box)) < 3.2 && c.proj.d < T.pit.boxD + 2.4;
    if (!e.pit && near && c.speed < 0.6 && !e.serviced && (!D || D.needsService)) {
      const left = this.opt.mode === 'race' ? this.opt.laps - e.lap + 1.2 : 12;
      const fuelTo = clamp(left * 2.95 * this.opt.wear, 8, 100);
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
    if (this.running && !e.done) e.lapT += dt;
    let ds = s - e.prevS;
    if (ds > T.L / 2) ds -= T.L; else if (ds < -T.L / 2) ds += T.L;
    e.progress += ds; e.prevS = s;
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
      e.lap++; e.lapT = 0; e.gate = 0; e.invalid = false;
      if (this.opt.mode === 'race' && (e.lap > this.opt.laps || (this.leaderDone && e.lap > 1)) && !e.done) {
        e.done = true; e.total = this.time + e.penalty; this.leaderDone = true;
        this.events.push({ type: 'finish', entry: e });
        if (e.player) this.finished = true;
      }
    }

    // Track limits: all four wheels beyond the white line.
    if (this.running && !e.done && !this.inPitLane(c) && !(T.pitOn[c.proj.i] && c.proj.d < 0)) {
      const off = c.wheels.every((w) => Math.abs(w.surf.d) > w.surf.hw + 0.15) && c.speed > 8;
      if (off && !e.off) {
        e.off = true; e.invalid = true; e.warnings++;
        const pen = this.opt.mode === 'race' && e.player && e.warnings % 4 === 0;
        if (pen) e.penalty += 5;
        this.events.push(pen ? { type: 'penalty', entry: e, why: 'Track limits', add: 5 } : { type: 'limits', entry: e, n: e.warnings });
      }
      if (!off && Math.abs(c.proj.d) < T.hw[c.proj.i]) e.off = false;
    }
  }

  #rank() {
    this.order.sort((a, b) => (a.done && b.done ? a.total - b.total : a.done ? -1 : b.done ? 1 : b.progress - a.progress));
    const lead = this.order[0];
    this.order.forEach((e, i) => {
      e.pos = i + 1;
      e.gap = e.done && lead.done ? e.total - lead.total : (lead.progress - e.progress) / Math.max(18, e.car.vf);
    });
  }

  drain() { const ev = this.events; this.events = []; return ev; }
}
