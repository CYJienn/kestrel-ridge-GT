// Turns the cars of a race into messages and back.
import { FLAG, writeCars } from './protocol.js';

/** The cars this browser drives, ready to send. Returns null when there are none. */
export function packCars(race, session) {
  const list = [];
  race.entries.forEach((e, i) => {
    if (e.remote || e.gone || e.absent) return; const c = e.car;
    const flags = (e.pit ? FLAG.pit : 0) | (e.ghostT > 0 ? FLAG.ghost : 0) | (e.done ? FLAG.done : 0) | (c.ctl.handbrake ? FLAG.hand : 0) | (e.invalid ? FLAG.invalid : 0) | (e.released ? FLAG.released : 0) | (e.resets * FLAG.resets);
    list.push({ i, flags, gear: c.gear, lap: e.lap, gate: e.gate, warnings: e.warnings, stops: e.stops, penalty: e.penalty, x: c.x, z: c.z, yaw: c.yaw, vx: c.vx, vz: c.vz, wy: c.wy, steer: c.ctl.steer, throttle: c.ctl.throttle, brake: c.ctl.brake, progress: e.progress, lapT: e.lapT, fuel: c.fuel, wear: (c.wheels[0].wear + c.wheels[1].wear + c.wheels[2].wear + c.wheels[3].wear) / 4, rpm: c.rpm });
  });
  return list.length ? writeCars(list, session, race.clock) : null;
}

/** Take in a message that `readCars` decoded. Cars this browser drives itself are left alone. */
export function applyCars(race, msg) {
  for (const s of msg.cars) {
    const e = race.entries[s.i]; if (!e?.remote || e.gone || e.absent || msg.clock <= e.remote.heard) continue;
    // Up to the start of qualifying every computer moves all cars by itself, in the same way.
    if (race.opt.mode === 'qualify' && (!(s.flags & FLAG.released) || race.clock < e.release)) { e.remote.heard = msg.clock; continue; }
    if (s.flags & FLAG.released) e.released = true;
    e.remote.receive(s, msg.clock, race.clock);
    const age = Math.max(0, race.clock - msg.clock), T = race.track, p = {}; T.project(s.x, s.z, e.car.proj.i, p);
    Object.assign(e, { lap: s.lap, gate: s.gate, warnings: s.warnings, resets: (s.flags >> 6) % 3, stops: s.stops, invalid: !!(s.flags & FLAG.invalid), lapT: s.lapT + (s.lap > 0 ? age : 0), pit: s.flags & FLAG.pit ? { remote: true } : null });
    if (!e.done) e.penalty = s.penalty;
    e.progress = s.progress + T.linS(e.car.proj.s - p.s); e.prevS = e.car.proj.s;
  }
}
