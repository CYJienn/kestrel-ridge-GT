import { clamp } from '../sim/math.js';

export const fmt = (t, d = 3) => { if (!Number.isFinite(t) || t <= 0) return '-:--.---'.slice(0, 5 + d); const k = 10 ** d, q = Math.round(t * k) / k, m = Math.floor(q / 60); return `${m}:${(q - m * 60).toFixed(d).padStart(3 + d, '0')}`; };
/** Whole minutes and seconds. */
export const clock = (s) => { const q = Math.ceil(s); return `${Math.floor(q / 60)}:${String(q % 60).padStart(2, '0')}`; };
/** Names come from other people, so they never go into markup as they are. */
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const el = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.root = el('hud'); this.cache = new Map(); this.next = 0;
    this.root.innerHTML = `
      <div id="tower" class="box"></div>
      <div id="delta" class="box" hidden></div>
      <div id="notes" role="status"></div>
      <div id="lights" class="box" hidden>${'<i></i>'.repeat(5)}</div>
      <div id="timing" class="box"><div class="big"><span id="pos"></span><span id="laps"></span></div><div id="lap-now">0:00.0</div><dl><dt>Last</dt><dd id="last"></dd><dt>Best</dt><dd id="best"></dd></dl><div id="sectors"><span>1</span><span>2</span><span>3</span></div></div>
      <canvas id="map"></canvas>
      <div id="car" class="box"><div id="tires">${'<div></div>'.repeat(4)}</div><dl><dt>Fuel</dt><dd id="fuel"></dd><dt>Brakes</dt><dd id="brk"></dd><dt>Brake bias</dt><dd id="bias"></dd></dl></div>
      <div id="cluster" class="box"><div id="rpm">${'<i></i>'.repeat(15)}</div><div class="main"><div id="speed"><span id="kmh">0</span><small>km/h</small></div><div id="tank"><small>Fuel</small><b id="fuel-2"></b></div><div id="gear">N</div></div><div id="pedals"><div><i class="b"></i></div><div><i class="t"></i></div></div><div id="aids"><span id="a-abs">ABS</span><span id="a-tc">TC</span><span id="a-esc">Stability</span></div></div>
      <div id="hint" class="box" hidden></div>
      <div id="timer" class="box" hidden></div>
      <div id="ask" class="box" hidden><span role="status"></span><button type="button" data-ask="yes"></button><button type="button" data-ask="room">Back to the room</button></div>
      <div id="mirror" hidden></div>
      <div id="watch" class="box" hidden><button type="button" data-step="-1" aria-label="Previous car">\u25c0</button><div role="status"></div><button type="button" data-step="1" aria-label="Next car">\u25b6</button><button type="button" class="now"></button></div>
      <div id="turn" class="box">Turn your phone sideways to drive</div>
      <div id="tags" aria-hidden="true"></div>`;
    this.rpm = [...el('rpm').children]; this.tires = [...el('tires').children]; this.sec = [...el('sectors').children]; this.lamps = [...el('lights').children]; this.ped = this.root.querySelectorAll('#pedals i'); this.rows = [];
    this.secState = ['', '', ''];
  }
  set(id, v) { if (this.cache.get(id) !== v) { this.cache.set(id, v); el(id).textContent = v; } }
  show(on) { this.root.hidden = !on; }

  note(text, kind = '', ms = 2600) {
    const box = el('notes'), d = document.createElement('div'); d.textContent = text; d.className = kind; box.append(d); while (box.children.length > 3) box.firstChild.remove(); setTimeout(() => d.remove(), ms);
  }
  hint(text) { el('hint').hidden = !text; if (text) el('hint').textContent = text; }
  /** While watching others: only the order, the map and a line that says who is on screen. */
  watch(html, end = '') { const w = el('watch'), t = w.children[1], b = w.lastChild; b.hidden = !end; if (b._t !== end) b.textContent = b._t = end; this.root.classList.toggle('watching', !!html); w.hidden = !html; if (html && t._h !== html) t.innerHTML = t._h = html; }
  setTrack(track) { this.track = track; this.path = null; }
  /** A line with a button: the room while practicing in the lobby, or a vote to pause. `yes` is the text on the button, `on` that it was pressed. */
  ask(text, { yes = '', on = false, room = false } = {}) {
    const d = el('ask'), k = text ? [text, yes, on, room].join('|') : ''; if (d._k === k) return; d._k = k; d.hidden = !text; if (!text) return;
    const [s, b, back] = d.children; s.textContent = text; b.hidden = !yes; b.textContent = yes; b.classList.toggle('on', on); back.hidden = !room;
  }
  /** Time that is left for the cars still racing, in seconds, or null. */
  timer(s, what = 'Race') { const t = el('timer'), on = s != null; if (t.hidden === on) t.hidden = !on; if (on) { this.set('timer', `${what} ends in ${clock(s)}`); t.classList.toggle('last', s < 30); } }
  /** The frame around the rear view, in CSS pixels. */
  mirror(r) { const m = el('mirror'); if (m.hidden === !!r) { m.hidden = !r; this.root.classList.toggle('rear', !!r); } const k = r && `${r.w}/${r.h}/${r.y}`; if (r && m._k !== k) { m._k = k; Object.assign(m.style, { width: `${r.w}px`, height: `${r.h}px`, bottom: `${r.y}px` }); this.root.style.setProperty('--rear', `${r.y + r.h}px`); } }

  /** Names above the cars of other players. `list` has { key, text, x, y, k } in screen pixels, `k` fading with distance. */
  tags(list) {
    const box = el('tags'); this.tagEls ??= new Map(); const seen = new Set();
    for (const t of list) { let d = this.tagEls.get(t.key); if (!d) { d = document.createElement('span'); box.append(d); this.tagEls.set(t.key, d); } seen.add(t.key); if (d._t !== t.text) { d.textContent = d._t = t.text; d.className = t.kind ?? ''; } d.style.transform = `translate(${t.x.toFixed(1)}px, ${t.y.toFixed(1)}px) translate(-50%, -100%)`; d.style.opacity = t.k.toFixed(2); }
    for (const [k, d] of this.tagEls) if (!seen.has(k)) { d.remove(); this.tagEls.delete(k); }
  }
  lights(n, show) { el('lights').hidden = !show; this.lamps.forEach((l, i) => l.classList.toggle('on', i < n)); }
  sector(i, kind) { if (i === 0) this.secState = ['', '', '']; this.secState[i] = kind; this.sec.forEach((s, k) => (s.className = this.secState[k])); }

  update(race, now, info) {
    const e = race.playerEntry, c = e.car;
    // Fast-moving parts every frame
    const f = clamp((c.rpm - 4200) / 3900, 0, 1) * 15, flash = c.rpm > 8000 && Math.floor(now / 55) % 2;
    this.rpm.forEach((s, i) => { const col = i < f ? (flash ? '#58a6ff' : i < 7 ? '#3ddc84' : i < 12 ? '#ffd23f' : '#ff5546') : ''; if (s._c !== col) { s._c = col; s.style.background = col; } });
    this.set('kmh', String(Math.round(Math.abs(c.vf) * 3.6))); this.set('gear', c.gear < 0 ? 'R' : c.gear ? String(c.gear) : 'N');
    this.ped[0].style.transform = `scaleX(${c.ctl.brake.toFixed(3)})`; this.ped[1].style.transform = `scaleX(${c.throttle.toFixed(3)})`;
    const running = fmt(e.lapT, 1); this.set('lap-now', running);
    if (now < this.next) return; this.next = now + 90;

    const isRace = race.opt.mode === 'race', quali = race.opt.mode === 'qualify', warm = race.opt.warm;
    if (warm) { this.set('pos', 'Practice'); this.set('laps', e.lap > 0 ? `Lap ${e.lap}` : 'Out lap'); }
    else if (quali) { this.set('pos', e.done ? `P${e.pos} of ${race.entries.length}` : 'Qualifying'); this.set('laps', e.done ? '' : e.lap > 0 ? 'Flying lap' : 'Out lap'); }
    else this.set('pos', isRace ? `P${e.pos} of ${race.entries.length}` : 'Practice'); if (!quali) this.set('laps', isRace ? `Lap ${clamp(e.lap, 1, race.opt.laps)}/${race.opt.laps}` : `Lap ${Math.max(1, e.lap)}`);
    this.set('last', fmt(e.last)); this.set('best', fmt(e.best)); el('lap-now').classList.toggle('void', e.invalid && (!quali || !!warm)); // in qualifying a trip off the road costs time, the lap still counts
    const D = el('delta'); D.hidden = info.delta == null; if (info.delta != null) { this.set('delta', (info.delta < 0 ? '\u2212' : '+') + Math.abs(info.delta).toFixed(2)); D.className = 'box ' + (info.delta < 0 ? 'up' : 'down'); }

    c.wheels.forEach((w, i) => {
      const t = w.temp, hue = t < 92 ? 210 - clamp((t - 50) / 42, 0, 1) * 75 : 135 - clamp((t - 92) / 38, 0, 1) * 132, d = this.tires[[0, 1, 2, 3][i]];
      const txt = `${Math.round(t)}\u00b0|${Math.round((1 - w.wear) * 100)}%`; if (d._t !== txt) { d._t = txt; const [a, b] = txt.split('|'); d.innerHTML = `${a}<small>${b}</small>`; d.style.background = `hsl(${hue} 72% 60%)`; }
    });
    const perLap = race.track.fuelLap * race.opt.wear; for (const id of ['fuel', 'fuel-2']) { this.set(id, `${c.fuel.toFixed(1)} L`); el(id).className = c.fuel < perLap * 1.2 ? 'low' : ''; } this.set('brk', `${Math.round((c.wheels[0].brakeT + c.wheels[1].brakeT) / 2)}\u00b0`); this.set('bias', `${(c.brakeBias * 100).toFixed(1)}%`);
    for (const [id, on, act] of [['a-abs', c.assist.abs, c.absActive], ['a-tc', c.assist.tc, c.tcActive], ['a-esc', c.assist.esc, c.escActive]]) el(id).className = !on ? 'off' : act ? 'act' : '';

    const T = el('tower'); T.hidden = !isRace && !quali;
    if (isRace || quali) {
      const list = race.order; let from = 0; T.classList.toggle('pens', list.some((q) => q.penalty > 0)); // the column for penalties is only there while someone has one
      const max = document.body.classList.contains('touch') ? 6 : 12; if (list.length > max) from = clamp(e.pos - Math.ceil(max / 2) - 1, 0, list.length - max);
      list.slice(from, from + max).forEach((q, i) => {
        let r = this.rows[i]; if (!r) { const d = document.createElement('div'); d.innerHTML = '<b></b><span></span><i></i><em></em>'; T.append(d); r = this.rows[i] = { d, k: '' }; }
        const g = q.gone ? 'Out' : q.absent ? 'Away' : warm ? (Number.isFinite(q.best) ? fmt(q.best) : q.lap > 0 ? `Lap ${q.lap}` : 'Out lap') : quali ? (q.done ? (q.pos === 1 ? fmt(q.total) : `+${q.gap.toFixed(3)}`) : q.lap > 0 ? 'On lap' : 'Out lap') : q.pos === 1 ? (q.done ? 'Finished' : `Lap ${Math.max(1, Math.min(q.lap, race.opt.laps))}`) : q.pit ? 'Pit' : Number.isFinite(q.gap) ? `+${q.gap.toFixed(1)}${q.done ? ' \u2691' : ''}` : '', p = q.penalty > 0 ? `+${q.penalty}s` : '', k = [q.pos, q.code, g, p, q.player, q.bot].join();
        if (r.k !== k) { r.k = k; const [a, b, x, y] = r.d.children; a.textContent = q.pos; b.textContent = q.code; x.textContent = g; y.textContent = p; y.title = p && `${q.penalty} seconds of penalties`; r.d.className = 'row' + (q.player ? ' me' : q.bot ? '' : ' human'); }
      });
      while (this.rows.length > Math.min(max, list.length)) this.rows.pop().d.remove();
    }
    this.#map(race, e);
  }

  #map(race, me) {
    const cv = el('map'), T = this.track, dpr = Math.min(2, devicePixelRatio), w = cv.clientWidth * dpr | 0, h = cv.clientHeight * dpr | 0; if (!w) return;
    if (cv.width !== w || cv.height !== h || !this.path) {
      cv.width = w; cv.height = h; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < T.n; i += 6) { x0 = Math.min(x0, T.px[i]); x1 = Math.max(x1, T.px[i]); z0 = Math.min(z0, T.pz[i]); z1 = Math.max(z1, T.pz[i]); }
      const k = Math.min((w - 20 * dpr) / (x1 - x0), (h - 20 * dpr) / (z1 - z0)); this.tf = (x, z) => [(x - (x0 + x1) / 2) * k + w / 2, (z - (z0 + z1) / 2) * k + h / 2];
      this.path = new Path2D(); for (let i = 0; i < T.n; i += 6) this.path[i ? 'lineTo' : 'moveTo'](...this.tf(T.px[i], T.pz[i])); this.path.closePath();
    }
    const g = cv.getContext('2d'); g.clearRect(0, 0, w, h); g.lineJoin = 'round'; g.strokeStyle = 'rgba(12,15,18,.75)'; g.lineWidth = 7 * dpr; g.stroke(this.path); g.strokeStyle = '#e9edef'; g.lineWidth = 2.6 * dpr; g.stroke(this.path);
    for (const q of [...race.entries].sort((a) => (a.player ? 1 : -1))) { if (q.gone) continue; const [x, y] = this.tf(q.car.x, q.car.z); g.beginPath(); g.arc(x, y, (q === me ? 5.2 : 3.6) * dpr, 0, 6.3); g.fillStyle = q === me ? '#ff6a13' : q.pos === 1 ? '#ffd23f' : race.opt.net && !q.bot ? '#3ddc84' : '#58a6ff'; g.fill(); g.lineWidth = 1.2 * dpr; g.strokeStyle = '#0c0f12'; g.stroke(); }
  }

  /** Live engineering overlay: per-wheel slip, load and travel, plus a friction circle. */
  debug(car, fps) {
    const cv = el('debug'), W = 720, H = 330; if (cv.width !== W * 2) { cv.width = W * 2; cv.height = H * 2; } const g = cv.getContext('2d'); g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, W, H); g.fillStyle = 'rgba(12,15,18,.8)'; g.beginPath(); g.roundRect(0, 0, W, H, 6); g.fill();
    g.font = '500 14px "Barlow Condensed", Arial'; const names = ['Front left', 'Front right', 'Rear left', 'Rear right'];
    car.wheels.forEach((w, i) => {
      const x = 14 + (i % 2) * 248, y = 16 + (i >> 1) * 156; g.fillStyle = '#f0f3f4'; g.font = '700 15px "Barlow Condensed", Arial'; g.fillText(names[i], x, y + 8); g.font = '500 14px "Barlow Condensed", Arial';
      const bar = (label, v, max, y2, txt, bad) => { g.fillStyle = '#a9b4bb'; g.fillText(label, x, y2); g.fillStyle = '#2a3138'; g.fillRect(x + 78, y2 - 9, 90, 9); g.fillStyle = bad ? '#ff5546' : '#3ddc84'; const q = clamp(v / max, -1, 1); if (label === 'Load' || label === 'Travel') g.fillRect(x + 78, y2 - 9, 90 * Math.max(0, q), 9); else g.fillRect(x + 123, y2 - 9, 45 * q, 9); g.fillStyle = '#f0f3f4'; g.fillText(txt, x + 176, y2); };
      bar('Slip ratio', w.kappa, 0.3, y + 30, w.kappa.toFixed(3), Math.abs(w.kappa) > 0.13); bar('Slip angle', Math.atan(w.slip) * 57.3, 16, y + 48, (Math.atan(w.slip) * 57.3).toFixed(1) + '\u00b0', Math.abs(w.slip) > 0.16);
      bar('Load', w.load, 9000, y + 66, Math.round(w.load) + ' N', w.load < 50); bar('Travel', w.comp, car.spec.travel, y + 84, Math.round(w.comp * 1000) + ' mm', w.comp > car.spec.travel * 0.75);
      g.fillStyle = '#a9b4bb'; g.fillText(`Surface ${Math.round(w.temp)}\u00b0  core ${Math.round(w.core)}\u00b0  brake ${Math.round(w.brakeT)}\u00b0`, x, y + 104); g.fillText(`Grip used ${Math.round(Math.min(2, w.rho) * 100)}%  on ${['road', 'curb', 'grass', 'gravel', 'run-off', 'pit lane'][w.surf.type]}`, x, y + 122);
    });
    const cx = 612, cy = 104, r = 78; g.strokeStyle = '#46525b'; for (const q of [1 / 3, 2 / 3, 1]) { g.beginPath(); g.arc(cx, cy, r * q, 0, 6.3); g.stroke(); } this.gg = (this.gg || []).concat([[car.gLat, car.gLong]]).slice(-90);
    this.gg.forEach(([a, b], i) => { g.fillStyle = `rgba(255,106,19,${(i / 90) * 0.7})`; g.fillRect(cx - (a / 3) * r - 1.5, cy + (b / 3) * r - 1.5, 3, 3); }); g.fillStyle = '#fff'; g.beginPath(); g.arc(cx - (car.gLat / 3) * r, cy + (car.gLong / 3) * r, 4, 0, 6.3); g.fill();
    g.fillStyle = '#a9b4bb'; const L = [['Lateral', car.gLat.toFixed(2) + ' g'], ['Longitudinal', car.gLong.toFixed(2) + ' g'], ['Body slip', (car.beta * 57.3).toFixed(1) + '\u00b0'], ['Engine', Math.round(car.rpm) + ' rpm'], ['Slipstream', Math.round(car.draft * 100) + '%'], ['Frame rate', Math.round(fps) + ' fps']]; L.forEach(([a, b], i) => { g.fillStyle = '#a9b4bb'; g.fillText(a, 520, 208 + i * 18); g.fillStyle = '#f0f3f4'; g.fillText(b, 620, 208 + i * 18); });
  }
}
