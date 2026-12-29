// On-screen controls for phones and tablets: steer with the left thumb, pedals under the right one.
const REACH = 62; // pixels of thumb travel to full lock

export class Touch {
  /** Reports into `input.touch`. `mode()` is 'slide' or 'buttons'. */
  constructor(input, mode) {
    this.input = input; this.mode = mode; this.held = new Map(); this.steer = null; this.on = false;
    const r = (this.root = document.createElement('div')); r.id = 'touch'; r.hidden = true;
    r.innerHTML = `<div id="t-steer" aria-label="Steer"><i class="ring"></i><i class="knob"></i><b data-h="left">\u25c0</b><b data-h="right">\u25b6</b></div>
      <div id="t-pedals"><b data-h="brake">Brake</b><b data-h="gas">Gas</b></div>
      <div id="t-gears"><b data-h="up">+</b><b data-h="down">\u2212</b></div>
      <div id="t-row"><b data-h="mirror">Rear</b><b data-t="view">View</b><b data-t="reset">Reset</b></div>
      <button type="button" id="t-menu" data-t="pause" aria-label="Menu"><i></i><i></i><i></i></button>`;
    document.body.append(r); this.zone = r.querySelector('#t-steer'); this.ring = r.querySelector('.ring'); this.knob = r.querySelector('.knob');
    r.addEventListener('contextmenu', (e) => e.preventDefault());
    r.addEventListener('pointerdown', (e) => this.#down(e)); for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) r.addEventListener(t, (e) => this.#up(e)); r.addEventListener('pointermove', (e) => this.#move(e));
    // Whatever was used last decides: a laptop with a touch screen should not be stuck with buttons on the screen.
    this.used = matchMedia('(pointer: coarse)').matches; addEventListener('touchstart', () => (this.used = true), { passive: true }); addEventListener('keydown', () => (this.used = false));
  }

  #down(e) {
    const hold = e.target.closest('[data-h]'), tap = e.target.closest('[data-t]'); e.preventDefault();
    if (tap) { this.input.fired.add(tap.dataset.t); return; }
    this.root.setPointerCapture(e.pointerId);
    if (hold && !(this.zone.contains(hold) && this.mode() === 'slide')) this.held.set(e.pointerId, { el: hold, pedals: !!hold.closest('#t-pedals') });
    else if (this.zone.contains(e.target)) { this.held.set(e.pointerId, { x: e.clientX }); this.#ring(e.clientX, e.clientY, 0); this.steer = 0; }
    this.#sync();
  }
  #move(e) {
    const h = this.held.get(e.pointerId); if (!h) return;
    if (h.x !== undefined) { let dx = e.clientX - h.x; if (Math.abs(dx) > REACH) { h.x += dx - Math.sign(dx) * REACH; dx = Math.sign(dx) * REACH; } this.steer = -dx / REACH; this.knob.style.transform = `translate(${dx}px, 0)`; }
    else if (h.pedals) { // slide from one pedal to the other without lifting
      const q = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('#t-pedals [data-h]'); if (q && q !== h.el) { h.el = q; this.#sync(); }
    }
  }
  #up(e) { if (e.type === 'pointerup') this.#fill(); const h = this.held.get(e.pointerId); if (!h) return; this.held.delete(e.pointerId); if (h.x !== undefined) { this.steer = null; this.ring.style.opacity = this.knob.style.opacity = ''; this.knob.style.transform = ''; } this.#sync(); }
  #ring(x, y) { const z = this.zone.getBoundingClientRect(); for (const q of [this.ring, this.knob]) { q.style.left = `${x - z.left}px`; q.style.top = `${y - z.top}px`; q.style.opacity = 1; } }
  #sync() { this.ids = new Set([...this.held.values()].filter((h) => h.el).map((h) => h.el.dataset.h)); for (const b of this.root.querySelectorAll('[data-h]')) b.classList.toggle('on', this.ids.has(b.dataset.h)); }

  /** A phone gives the game more room in full screen. Browsers only allow that as the answer to a tap. */
  #fill() { if (this.asked || !matchMedia('(pointer: coarse)').matches) return; this.asked = true; document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape')).catch(() => {}); }

  /** Every frame. `active` while driving or watching, `driving` while in your own car. */
  update(active, driving, auto) {
    const on = active && this.used; document.body.classList.toggle('touch', this.used);
    if (on !== this.on) { this.on = on; this.root.hidden = !on; if (!on) { this.held.clear(); this.steer = null; this.#sync(); } }
    if (on && (this.was?.driving !== driving || this.was?.auto !== auto || this.was?.mode !== this.mode())) { this.was = { driving, auto, mode: this.mode() }; this.root.classList.toggle('idle', !driving); this.root.classList.toggle('manual', !auto); this.root.classList.toggle('slide', this.mode() === 'slide'); if (!driving) { this.held.clear(); this.steer = null; this.#sync(); } }
    this.input.touch = on ? { steer: this.steer, held: this.ids ?? new Set() } : null;
  }
}
