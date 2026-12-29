import { clamp } from './sim/math.js';
import { loadKeys } from './keys.js';

const load = () => { try { return JSON.parse(localStorage.getItem('krgt.wheel') || 'null'); } catch { return null; } };

/** Keyboard, touch, gamepad and steering wheel input, merged into one set of controls. */
export class Input {
  constructor() {
    this.map = loadKeys(); this.touch = null; this.fired = new Set();
    this.keys = new Set(); this.pressed = new Set(); this.steer = 0; this.thr = 0; this.brk = 0; this.wheelMap = load(); this.device = 'keyboard'; this.prevB = {};
    addEventListener('keydown', (e) => {
      if (e.target.matches?.('input,select,textarea')) return;
      if (this.capture && !e.ctrlKey && !e.metaKey && !e.altKey && (/^(Arrow|Space|Tab|Quote|Slash|Backspace|Page|Home|End)/.test(e.code))) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code); this.keys.add(e.code); this.device = 'keyboard';
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => this.keys.clear());
  }
  /** An action (see keys.js) that started this frame, from any device. */
  hit(...ids) { return ids.some((id) => this.fired.has(id) || this.map[id]?.some((c) => this.pressed.has(c))); }
  /** An action that is being held. */
  on(id) { return !!this.touch?.held.has(id) || this.map[id].some((c) => this.keys.has(c)); }
  /** Keys with a fixed meaning, like Escape. */
  key(...codes) { return codes.some((c) => this.pressed.has(c)); }
  endFrame() { this.pressed.clear(); this.fired.clear(); }
  pads() { return [...(navigator.getGamepads?.() ?? [])].filter(Boolean); }

  /** True once per press of a gamepad or wheel button. */
  #edge(p, i) { const k = p.index + ':' + i, d = !!p.buttons[i]?.pressed, was = this.prevB[k]; this.prevB[k] = d; return d && !was; }

  /** Reads the gamepad's view, menu and reset buttons. Call once a frame, before `hit`, also while paused. */
  poll() {
    for (const p of this.pads()) {
      if (p.mapping !== 'standard' || this.wheelMap?.id === p.id) continue;
      for (const [i, id] of [[3, 'view'], [9, 'pause'], [8, 'reset']]) if (this.#edge(p, i)) this.fired.add(id);
    }
  }

  /** Largest useful steering angle at this speed, as a fraction of full lock. */
  static limit(car) {
    const v = Math.max(4, Math.abs(car.vf)), L = car.spec.a + car.spec.b, grip = 15 + v * 0.09;
    return clamp((Math.atan((L * grip) / (v * v)) + car.spec.anglePeak * 0.92) / car.spec.steerMax, 0.1, 1);
  }

  apply(car, dt, assist) {
    const c = car.ctl, on = (id) => this.on(id), out = { up: false, down: false };
    const lim = Input.limit(car); let direct = null, thr = on('gas') ? 1 : 0, brk = on('brake') ? 1 : 0, hand = on('hand') ? 1 : 0;
    let dig = (on('left') ? 1 : 0) - (on('right') ? 1 : 0), analog = null; if (this.touch) { this.device = 'touch'; if (this.touch.steer != null) analog = this.touch.steer; }

    for (const p of this.pads()) {
      const m = this.wheelMap, edge = (i) => this.#edge(p, i);
      if (m && m.id === p.id) {
        const ax = (a) => (a.axis != null ? clamp((p.axes[a.axis] - a.rest) / (a.full - a.rest), 0, 1) : p.buttons[a.button]?.value ?? 0);
        direct = clamp((p.axes[m.steer.axis] - m.steer.rest) * m.steer.sign * (m.lock ?? 1.6), -1, 1); thr = Math.max(thr, ax(m.throttle)); brk = Math.max(brk, ax(m.brake));
        if (m.up != null && edge(m.up)) out.up = true; if (m.down != null && edge(m.down)) out.down = true; this.device = 'wheel'; continue;
      }
      if (p.mapping !== 'standard') continue;
      const x = p.axes[0] || 0, a = Math.abs(x); if (a > 0.09) { analog = -Math.sign(x) * ((a - 0.09) / 0.91) ** 1.7; this.device = 'gamepad'; }
      thr = Math.max(thr, p.buttons[7]?.value ?? 0); brk = Math.max(brk, p.buttons[6]?.value ?? 0); if (p.buttons[1]?.pressed) hand = 1;
      if (edge(5) || edge(0)) out.up = true; if (edge(4) || edge(2)) out.down = true;
      this.pad = p;
    }
    // Never offer Ctrl for these: Ctrl+W closes the tab.
    if (on('up') && !this.wasUp) out.up = true; this.wasUp = on('up'); if (on('down') && !this.wasDn) out.down = true; this.wasDn = on('down');

    if (direct != null) this.steer = direct;
    else {
      const want = (analog ?? dig) * lim, fast = analog != null ? 7 : Math.sign(want - this.steer) === Math.sign(this.steer) || this.steer === 0 ? 1.9 : 4.6;
      const r = fast * dt * (analog != null ? 1 : 0.45 + 0.75 * lim);
      this.steer += clamp(want - this.steer, -r, r);
    }
    let s = this.steer;
    // Digital controls get a little help holding a slide; a wheel never does.
    if (direct == null && assist.countersteer && car.vf > 6) s += clamp(car.beta * 0.85 - car.wy * 0.012, -0.22, 0.22) / car.spec.steerMax;
    c.steer = clamp(s, -1, 1);
    const digital = this.device === 'keyboard' || this.device === 'touch'; this.thr += clamp(thr - this.thr, -dt * 7, digital ? dt * 4.2 : 1); this.brk += clamp(brk - this.brk, -dt * 9, digital ? dt * 4.6 : 1);
    c.throttle = this.thr; c.brake = this.brk; c.handbrake = hand;
    // Brake pedal selects reverse from a standstill in automatic.
    if (car.assist.auto) {
      if (car.gear > 0 && brk > 0.5 && thr < 0.1 && car.vf < 0.6 && car.speed < 0.8 && !car.hold) { this.revT = (this.revT || 0) + dt; if (this.revT > 0.35) car.gear = -1; } else if (car.gear > 0) this.revT = 0;
      if (car.gear < 0) { if (thr > 0.3 && car.vf > -1.5) car.gear = 1; else { c.throttle = this.brk * 0.6; c.brake = this.thr; } }
    }
    return out;
  }
  rumble(strong, weak) { const a = this.pad?.vibrationActuator; if (a && (strong > 0.05 || weak > 0.05)) a.playEffect?.('dual-rumble', { duration: 60, strongMagnitude: clamp(strong, 0, 1), weakMagnitude: clamp(weak, 0, 1) }).catch(() => {}); }

  /** Guided wheel set-up: watches for the axis or button that moves the most. */
  async bind(say, cancelled) {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms)), P = () => this.pads().find((p) => p.index === idx); let idx = null;
    say('Press any button on your wheel.'); while (idx == null) { if (cancelled()) return null; const p = this.pads().find((q) => q.buttons.some((b) => b.pressed)); if (p) idx = p.index; await wait(30); }
    await wait(500); const rest = [...P().axes], map = { id: P().id };
    const axis = async (text, thresh) => { say(text); await wait(300); for (;;) { if (cancelled()) return null; const p = P(); let b = -1, m = thresh; p.axes.forEach((v, i) => { const d = Math.abs(v - rest[i]); if (d > m && i !== map.steer?.axis) { m = d; b = i; } }); if (b >= 0) { await wait(500); const full = P().axes[b]; return { axis: b, rest: rest[b], full }; } const k = p.buttons.findIndex((q) => q.value > 0.6); if (k >= 0 && thresh > 0.4) return { button: k }; await wait(30); } };
    const release = async () => { say('Now let go.'); await wait(1100); };
    const st = await axis('Turn the wheel about a quarter turn left and hold it.', 0.12); if (!st) return null; map.steer = { axis: st.axis, rest: st.rest, sign: Math.sign(st.full - st.rest) }; await release();
    map.throttle = await axis('Press the throttle all the way down.', 0.5); if (!map.throttle) return null; await release();
    map.brake = await axis('Press the brake all the way down.', 0.5); if (!map.brake) return null; await release();
    for (const [k, t] of [['up', 'Pull the upshift paddle.'], ['down', 'Pull the downshift paddle.']]) { say(t); await wait(400); for (;;) { if (cancelled()) return null; const i = P().buttons.findIndex((b) => b.pressed); if (i >= 0) { map[k] = i; break; } await wait(20); } await wait(500); }
    this.wheelMap = map; localStorage.setItem('krgt.wheel', JSON.stringify(map)); say('Wheel ready.'); return map;
  }
}
