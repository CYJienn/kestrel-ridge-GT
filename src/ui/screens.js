import { esc } from './hud.js';
import { ACTIONS, DEFAULT_KEYS, SLOTS, assign, keyName, keyNames, saveKeys, usable } from '../keys.js';

const SETTINGS = 'krgt.settings', STEERING = ['buttons', 'fixed', 'moving']; // how phones steer. An older choice, 'slide', was only ever the default.
export const DEFAULTS = { mode: 'race', laps: 5, rivals: 11, level: 'amateur', weather: 'rain', time: 'midday', wear: 1, track: 'kestrel', cny: 0, quality: 'high', steer: 'buttons', volume: 0.7, fans: true, abs: true, tc: true, esc: true, auto: true, line: true, countersteer: true, v: 2 };
export const loadSettings = () => { try { const s = JSON.parse(localStorage.getItem(SETTINGS) || '{}'); if (s.v !== DEFAULTS.v) { delete s.weather; delete s.v; } if (!STEERING.includes(s.steer)) delete s.steer; if (!s.quality && globalThis.matchMedia?.('(pointer: coarse)').matches) s.quality = 'low'; return { ...DEFAULTS, ...s }; } catch { return { ...DEFAULTS }; } };
export const saveSettings = (s) => { try { localStorage.setItem(SETTINGS, JSON.stringify(s)); } catch { /* private mode */ } };

const OPTS = [['quality', 'Graphics', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]], ['steer', 'Touch steering', [['buttons', 'Two buttons'], ['fixed', 'Fixed joystick'], ['moving', 'Moving joystick']]]];
const AIDS = [['abs', 'ABS'], ['tc', 'Traction control'], ['esc', 'Stability'], ['auto', 'Automatic gears'], ['line', 'Driving line'], ['countersteer', 'Slide help']];
const HELP = [['gas', 'accelerate'], ['brake', 'brake, reverse'], ['left', 'steer left'], ['right', 'steer right'], ['down', 'shift down'], ['up', 'shift up'], ['view', 'swap view'], ['cams', 'other cameras'], ['mirror', 'rear view, hold'], ['back', 'look back, hold'], ['reset', 'back to track'], ['hand', 'handbrake']];

export class Screens {
  constructor(settings, on, map) { this.root = document.getElementById('screens'); this.s = settings; this.on = on; this.map = map; }
  close() { this.unlisten?.(); this.root.replaceChildren(); this.open = null; }
  mount(name, html) { this.unlisten?.(); this.root.innerHTML = `<section aria-label="${name}"><div class="side">${html}</div></section>`; this.open = name; return this.root.firstChild; }
  aids() { return `<div class="opt"><span id="aid-l">Driving aids</span><div class="seg" role="group" aria-labelledby="aid-l">${AIDS.map(([k, l]) => `<button type="button" data-aid="${k}" aria-pressed="${!!this.s[k]}">${l}</button>`).join('')}</div></div>`; }
  /** The cheering, for this device only. A host who turned it off for the room has the last word. */
  fans() { const no = this.on.quiet(), now = !no && this.s.fans; return `<div class="opt"><span id="fans-l">Fans cheering</span><div><div class="seg" role="group" aria-labelledby="fans-l">${[[1, 'On'], [0, 'Off']].map(([v, t]) => `<button type="button" data-fans="${v}" data-f="fans-${v}" aria-pressed="${now === !!v}" ${no ? 'disabled' : ''}>${t}</button>`).join('')}</div><small class="help">${no ? `${no === 'you' ? 'You' : 'The host'} turned it off for everyone in this room.` : 'Only on this device.'}</small></div></div>`; }
  wireFans(r) { const B = r.querySelectorAll('[data-fans]'); B.forEach((b) => (b.onclick = () => { this.s.fans = b.dataset.fans === '1'; B.forEach((q) => q.setAttribute('aria-pressed', q === b)); saveSettings(this.s); this.on.setting('fans'); })); }
  wireAids(r) { r.querySelectorAll('[data-aid]').forEach((b) => (b.onclick = () => { const k = b.dataset.aid; this.s[k] = !this.s[k]; b.setAttribute('aria-pressed', this.s[k]); saveSettings(this.s); this.on.setting(k); })); }

  options(keys) { return OPTS.filter(([k]) => keys.includes(k)).map(([k, l, v]) => `<div class="opt" data-row="${k}"><span id="o-${k}">${l}</span><div class="seg" role="group" aria-labelledby="o-${k}">${v.map(([q, t]) => `<button type="button" data-k="${k}" data-v="${q}" aria-pressed="${this.s[k] === q}">${t}</button>`).join('')}</div></div>`).join(''); }
  wireOptions(r) { r.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => { const { k, v } = b.dataset; this.s[k] = v; r.querySelectorAll(`[data-k="${k}"]`).forEach((q) => q.setAttribute('aria-pressed', q === b)); saveSettings(this.s); this.on.setting(k); })); }
  /** The keys as they are set now. */
  keys() { return `<div class="keys">${HELP.map(([id, t]) => `<div><b>${esc(keyNames(this.map, id))}</b>${t}</div>`).join('')}<div><b>Esc</b>menu</div></div>`; }

  /** Every action with its keys. Click a key, then press the new one. `back` leads to where the player came from. */
  controls(back, note = '') {
    const M = this.map, groups = [...new Set(ACTIONS.map((a) => a[3]))], old = this.open === 'Controls' ? this.root.firstChild.scrollTop : 0;
    const slot = (id, label, k) => `<button type="button" class="cap" data-id="${id}" data-slot="${k}" aria-label="${label}, ${k ? 'second' : 'first'} key: ${M[id][k] ? esc(keyName(M[id][k])) : 'none'}">${M[id][k] ? esc(keyName(M[id][k])) : '\u2013'}</button>`;
    const r = this.mount('Controls', `<h2>Controls</h2><p>Click a key, then press the one you want instead. Escape always opens the menu.</p>
      ${this.options(['steer'])}${groups.map((g) => `<table class="bind"><caption>${g}</caption><tbody>${ACTIONS.filter((a) => a[3] === g).map(([id, label]) => `<tr><th scope="row">${label}</th><td>${Array.from({ length: SLOTS }, (_, k) => slot(id, label, k)).join('')}</td></tr>`).join('')}</tbody></table>`).join('')}
      <div class="opt"><span>Gamepad</span><p>Works as soon as you press a button. A or right shoulder shifts up, X or left shoulder shifts down, Y swaps the view.</p></div>
      <p id="wheel-msg" role="status" hidden></p>
      <div class="acts"><p id="key-msg" role="status">${esc(note)}</p><button class="go" type="button">Done</button><button class="plain" type="button" data-a="defaults">Reset all keys</button><button class="plain" id="wheel" type="button">Set up steering wheel</button></div>`);
    r.scrollTop = old; this.wireOptions(r); this.wheel(r); r.querySelector('.go').onclick = back;
    r.querySelector('[data-a=defaults]').onclick = () => { for (const [id, keys] of Object.entries(DEFAULT_KEYS)) M[id] = [...keys]; saveKeys(M); this.controls(back, 'All keys are back to how they were.'); };
    r.querySelectorAll('.cap').forEach((b) => (b.onclick = () => this.#listen(b, back)));
  }
  #listen(b, back) {
    this.unlisten?.(); const { id, slot } = b.dataset, was = b.textContent, label = (a) => ACTIONS.find((q) => q[0] === a)[1], say = (t) => { const m = document.getElementById('key-msg'); if (m) m.textContent = t; };
    b.classList.add('wait'); b.textContent = 'Press a key'; say(`New key for \u201c${label(id)}\u201d. Escape to cancel.`);
    const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
    const key = (e) => {
      stop(e); if (e.repeat) return; if (e.code === 'Escape') { this.unlisten(); say(''); return; }
      if (!usable(e.code)) { say('The browser or Windows needs that key. Press another one.'); return; }
      const other = assign(this.map, id, +slot, e.code); saveKeys(this.map); this.controls(back, other ? `${keyName(e.code)} was used for \u201c${label(other)}\u201d, which now has ${keyNames(this.map, other)}.` : `\u201c${label(id)}\u201d is now ${keyNames(this.map, id)}.`);
      addEventListener('keyup', stop, { capture: true, once: true }); this.root.querySelector(`.cap[data-id="${id}"][data-slot="${slot}"]`)?.focus({ preventScroll: true });
    };
    const away = (e) => { if (!b.contains(e.target)) this.unlisten(); };
    addEventListener('keydown', key, true); addEventListener('pointerdown', away, true);
    this.unlisten = () => { removeEventListener('keydown', key, true); removeEventListener('pointerdown', away, true); b.classList.remove('wait'); b.textContent = was; this.unlisten = null; };
  }
  credit() { return `<p class="credit">Car based on <a href="https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept" target="_blank" rel="noopener">Car Concept</a> by Eric Chadwick, © 2024 Darmstadt Graphics Group GmbH, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>, modified. Skies, surfaces and building fronts from <a href="https://polyhaven.com" target="_blank" rel="noopener">Poly Haven</a> and <a href="https://ambientcg.com" target="_blank" rel="noopener">ambientCG</a>, CC0. Courses of Sepang and Marina Bay from <a href="https://github.com/bacinger/f1-circuits" target="_blank" rel="noopener">f1-circuits</a> by Tomislav Bacinger, MIT. New Year music: “Shenyang” by Kevin MacLeod (<a href="https://incompetech.com" target="_blank" rel="noopener">incompetech.com</a>), <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>, shortened. Fans, fireworks and drums recorded by people of <a href="https://freesound.org" target="_blank" rel="noopener">Freesound</a>, CC0. <a href="/licenses.txt" target="_blank" rel="noopener">Licenses</a>.</p>`; }

  wheel(r) {
    const b = r.querySelector('#wheel'), m = r.querySelector('#wheel-msg'); let run = false;
    b.onclick = async () => { if (run) { run = false; return; } run = true; b.textContent = 'Cancel wheel set-up'; m.hidden = false; const ok = await this.on.bindWheel((t) => (m.textContent = t), () => !run || !b.isConnected); if (!ok) m.textContent = 'Wheel set-up cancelled.'; run = false; b.textContent = 'Set up steering wheel'; };
  }

  pause(info) {
    const r = this.mount('Paused', `<h2>Paused</h2><div class="acts"><button class="go" type="button">Resume</button>${info.free ? `<button class="plain" data-b="ready" type="button">${info.free.host ? 'Back to the room' : info.free.seat?.ready ? 'I\u2019m not ready' : 'I\u2019m ready'}</button>${info.free.host ? '' : '<button class="plain" data-b="room" type="button">Back to the room</button>'}<button class="plain" data-b="garage" type="button">Your car</button>` : ''}<button class="plain" data-b="restart" type="button">${info.cup ? 'Restart championship' : info.kind ? 'Restart race' : 'Restart practice'}</button>${info.kind ? `<button class="plain" data-b="stop" type="button">${{ warm: 'End practice now', qualify: 'End qualifying now', race: 'End race now' }[info.kind]}</button>` : ''}${info.cup ? '<button class="plain" data-b="end" type="button">End championship</button>' : ''}${info.free ? '' : '<button class="plain" data-a="quit" type="button">Quit to menu</button>'}</div>${this.options(['steer'])}${this.aids()}
      <label class="opt"><span>Volume</span><input type="range" min="0" max="1" step="0.05" value="${this.s.volume}"></label>${this.fans()}
      <div><p id="trace-l">${info.trace ? 'Speed over the lap: last lap in orange, best lap in purple.' : 'Finish a lap to see your speed trace here.'}</p><canvas id="trace" aria-labelledby="trace-l" ${info.trace ? '' : 'hidden'}></canvas></div>
      <div class="acts"><button class="plain" data-a="telemetry" type="button" ${info.trace ? '' : 'hidden'}>Download telemetry</button><button class="plain" type="button" data-keys>Change keys</button><button class="plain" id="wheel" type="button">Set up steering wheel</button></div><p id="wheel-msg" role="status" hidden></p>${this.keys()}`);
    r.querySelector('.go').onclick = () => this.on.resume(); r.querySelector('.go').focus(); r.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => this.on[b.dataset.a]())); r.querySelectorAll('[data-b]').forEach((b) => (b.onclick = () => info[b.dataset.b]()));
    r.querySelector('input').oninput = (e) => { this.s.volume = +e.target.value; saveSettings(this.s); this.on.setting('volume'); }; this.wireOptions(r); this.wireAids(r); this.wireFans(r); this.wheel(r); r.querySelector('[data-keys]').onclick = info.controls; if (info.trace) this.#trace(info.trace);
  }

  #trace({ last, best, L }) {
    const c = document.getElementById('trace'), w = (c.width = c.clientWidth * 2), h = (c.height = c.clientHeight * 2), g = c.getContext('2d'); g.lineWidth = 3; g.lineJoin = 'round';
    g.fillStyle = '#a9b4bb'; g.font = '22px "Barlow Condensed", Arial'; g.strokeStyle = 'rgba(255,255,255,.1)'; for (const v of [100, 200]) { const y = h - (v / 300) * h; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); g.fillText(v + ' km/h', 8, y - 6); }
    for (const [lap, col] of [[best, '#c07bff'], [last, '#ff6a13']]) { if (!lap) continue; g.strokeStyle = col; g.beginPath(); lap.rows.forEach((r, i) => g[i ? 'lineTo' : 'moveTo']((r.s / L) * w, h - (r.v / 300) * h)); g.stroke(); }
  }

  /** The strip under the highlights that play next to the results. `show(k)` jumps to a clip. */
  reel(replay, show) {
    const sec = this.root.firstChild; if (!sec) return; sec.querySelector('.reel')?.remove();
    const d = document.createElement('div'); d.className = 'reel'; d.innerHTML = '<div class="strip"><button type="button" data-step="-1" aria-label="Previous clip">\u25c0</button><div role="status"><small></small><b></b><span></span></div><button type="button" data-step="1" aria-label="Next clip">\u25b6</button><i></i></div>'; sec.append(d);
    d.querySelectorAll('[data-step]').forEach((b) => (b.onclick = () => show(replay.k + +b.dataset.step)));
    // A driver in the table is a shortcut to that driver's clip.
    const E = replay.rec.race.entries; sec.querySelectorAll('tr[data-id]').forEach((tr) => (tr.dataset.who = E.findIndex((e) => e.id === +tr.dataset.id)));
    sec.querySelectorAll('tr[data-who]').forEach((tr) => { const k = replay.clips.findIndex((c) => c.i === +tr.dataset.who && c.kind !== 'start'); if (k < 0) return; tr.tabIndex = 0; tr.setAttribute('aria-label', `Show the clip of ${tr.children[1].textContent}`); tr.onclick = () => show(k); tr.onkeydown = (e) => { if (e.key === 'Enter') show(k); }; });
    this.reelNow = -1; this.reelTick(replay);
  }
  reelTick(replay) {
    const d = this.root.querySelector('.strip'); if (!d) return; d.lastChild.style.transform = `scaleX(${replay.done.toFixed(3)})`; if (this.reelNow === replay.k) return; this.reelNow = replay.k; const c = replay.clip, e = replay.entry, box = d.children[1], all = c.kind === 'start';
    box.children[0].textContent = `Highlight ${replay.k + 1} of ${replay.clips.length}, lap ${c.lap}`; box.children[1].textContent = all ? 'All cars' : e.name; box.children[2].textContent = c.text;
    this.root.querySelectorAll('tr[data-who]').forEach((tr) => tr.classList.toggle('shown', !all && +tr.dataset.who === c.i));
  }
}
