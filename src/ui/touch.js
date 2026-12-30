// On-screen controls for phones and tablets: a joystick under the left thumb, pedals under the right one.
const LOCK = 0.85, DEAD = 0.05; // full lock is reached at this share of the joystick's radius, and nothing happens this close to its middle

/** Joystick to steering, -1 to 1, right is positive. Small movements steer gently, so the car can be placed exactly. */
export const stick = (x) => { if (!Number.isFinite(x)) return 0; const t = Math.min(1, Math.max(0, (Math.abs(x) / LOCK - DEAD) / (1 - DEAD))); return Math.sign(x) * t * (0.6 + 0.4 * t); };

export class Touch {
  /** Reports into `input.touch`. `mode()` is 'buttons', 'fixed' or 'moving', the last two being joysticks. */
  constructor(input, mode) {
    this.input = input; this.mode = mode; this.held = new Map(); this.steer = null; this.on = false;
    const r = (this.root = document.createElement('div')); r.id = 'touch'; r.hidden = true;
    r.innerHTML = `<div id="t-steer" aria-label="Steer"><i class="ring"></i><i class="knob"></i><b data-h="left">\u25c0</b><b data-h="right">\u25b6</b></div>
      <div id="t-pedals"><b data-h="brake">Brake</b><b data-h="gas">Gas</b></div>
      <div id="t-gears"><b data-h="up">+</b><b data-h="down">\u2212</b></div>
      <div id="t-row"><b data-h="mirror">Rear</b><b data-t="view">View</b><b data-t="reset">Reset</b></div>
      <button type="button" id="t-menu" data-t="pause" aria-label="Menu"><i></i><i></i><i></i></button>`;
    document.body.append(r); this.#fullButton(); this.zone = r.querySelector('#t-steer'); this.ring = r.querySelector('.ring'); this.knob = r.querySelector('.knob');
    r.addEventListener('contextmenu', (e) => e.preventDefault());
    r.addEventListener('pointerdown', (e) => this.#down(e)); for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) r.addEventListener(t, (e) => this.#up(e)); r.addEventListener('pointermove', (e) => this.#move(e));
    // Whatever was used last decides: a laptop with a touch screen should not be stuck with buttons on the screen.
    this.used = matchMedia('(pointer: coarse)').matches; addEventListener('touchstart', () => (this.used = true), { passive: true }); addEventListener('keydown', () => (this.used = false));
  }

  #down(e) {
    const hold = e.target.closest('[data-h]'), tap = e.target.closest('[data-t]'); e.preventDefault();
    if (tap) { this.input.fired.add(tap.dataset.t); return; }
    this.root.setPointerCapture(e.pointerId);
    const mode = this.mode(), steer = this.zone.contains(e.target);
    if (hold && !(steer && mode !== 'buttons')) this.held.set(e.pointerId, { el: hold, among: hold.closest('#t-pedals, #t-steer') });
    else if (steer && mode !== 'buttons' && this.steer == null) { // a moving joystick comes to the thumb, a fixed one waits for it, near misses included
      const b = this.ring.getBoundingClientRect(), R = b.width / 2, x = b.left + R, y = b.top + R, moving = mode === 'moving', h = moving ? { x: e.clientX, y: e.clientY, R, moving } : { x, y, R };
      if (moving || Math.hypot(e.clientX - x, e.clientY - y) <= R * 1.5) { this.held.set(e.pointerId, h); this.#stick(h, e); }
    }
    this.#sync();
  }
  #move(e) {
    const h = this.held.get(e.pointerId); if (!h) return;
    if (h.x !== undefined) this.#stick(h, e);
    else if (h.among) { // slide from one pedal to the other without lifting, or from left to right
      const q = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-h]'); if (q && q !== h.el && h.among.contains(q)) { h.el = q; this.#sync(); }
    }
  }
  #up(e) { if (e.type === 'pointerup') this.#fill(); const h = this.held.get(e.pointerId); if (!h) return; this.held.delete(e.pointerId); if (h.x !== undefined) this.#rest(); this.#sync(); }
  /** The knob follows the thumb as far as the edge. Beyond it a moving joystick comes along, so steering back works at once. */
  #stick(h, e) {
    let dx = e.clientX - h.x, dy = e.clientY - h.y; const d = Math.hypot(dx, dy); if (d > h.R) { const k = 1 - h.R / d; if (h.moving) { h.x += dx * k; h.y += dy * k; } dx -= dx * k; dy -= dy * k; }
    this.steer = -stick(dx / h.R); const z = this.zone.getBoundingClientRect(); for (const q of [this.ring, this.knob]) { q.style.left = `${h.x - z.left}px`; q.style.top = `${h.y - z.top}px`; q.style.opacity = 1; } this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }
  /** Back to its place in the corner. */
  #rest() { this.steer = null; for (const q of [this.ring, this.knob]) q.style.left = q.style.top = q.style.opacity = q.style.transform = ''; }
  #sync() { this.ids = new Set([...this.held.values()].filter((h) => h.el).map((h) => h.el.dataset.h)); for (const b of this.root.querySelectorAll('[data-h]')) b.classList.toggle('on', this.ids.has(b.dataset.h)); }

  /** A phone gives the game more room in full screen. Browsers only allow that as the answer to a tap. The first tap while driving asks for it, once. */
  #fill() { if (this.asked || !matchMedia('(pointer: coarse)').matches) return; this.#enter(); }
  #enter() { this.asked = true; const d = document.documentElement, go = d.requestFullscreen ?? d.webkitRequestFullscreen; try { Promise.resolve(go?.call(d, { navigationUI: 'hide' })).then(() => screen.orientation?.lock?.('landscape')).catch(() => {}); } catch { /* not allowed here */ } }

  /** Into full screen and back, in the menus as well. Some phones do not let a page do that, and get no button. */
  #fullButton() {
    if (!(document.fullscreenEnabled ?? document.webkitFullscreenEnabled)) return;
    const b = document.createElement('button'), now = () => document.fullscreenElement ?? document.webkitFullscreenElement; b.type = 'button'; b.id = 'full';
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="enter" d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/><path class="exit" d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"/></svg>';
    const show = () => { const on = !!now(); b.classList.toggle('on', on); b.setAttribute('aria-label', b.title = on ? 'Exit full screen' : 'Full screen'); };
    // Whoever leaves full screen here does not want the next tap to bring it back.
    const swap = () => { if (!now()) this.#enter(); else { this.asked = true; Promise.resolve((document.exitFullscreen ?? document.webkitExitFullscreen).call(document)).catch(() => {}); } };
    // A second finger makes no click, so listen to the finger. A click without one is the keyboard.
    b.addEventListener('pointerup', (e) => { e.preventDefault(); swap(); }); b.onclick = (e) => { if (e.detail === 0) swap(); }; b.addEventListener('contextmenu', (e) => e.preventDefault());
    for (const t of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(t, show); show(); document.body.append(b);
  }

  /** Every frame. `active` while driving or watching, `driving` while in your own car. */
  update(active, driving, auto) {
    const on = active && this.used; document.body.classList.toggle('touch', this.used);
    if (on !== this.on) { this.on = on; this.root.hidden = !on; if (!on) { this.held.clear(); this.#rest(); this.#sync(); } }
    if (on && (this.was?.driving !== driving || this.was?.auto !== auto || this.was?.mode !== this.mode())) { if (this.was && this.was.mode !== this.mode()) { this.held.clear(); this.#rest(); this.#sync(); } this.was = { driving, auto, mode: this.mode() }; this.root.classList.toggle('idle', !driving); this.root.classList.toggle('manual', !auto); this.root.classList.toggle('stick', this.mode() !== 'buttons'); if (!driving) { this.held.clear(); this.#rest(); this.#sync(); } }
    this.input.touch = on ? { steer: this.steer, held: this.ids ?? new Set() } : null;
  }
}
