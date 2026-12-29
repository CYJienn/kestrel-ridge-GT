import { fmt, esc } from './hud.js';

const SETTINGS = 'krgt.settings';
export const DEFAULTS = { mode: 'race', laps: 5, rivals: 11, level: 'amateur', weather: 'rain', time: 'midday', wear: 1, quality: 'high', view: 'chase', volume: 0.7, abs: true, tc: true, esc: true, auto: true, line: true, countersteer: true, v: 2 };
export const loadSettings = () => { try { const s = JSON.parse(localStorage.getItem(SETTINGS) || '{}'); if (s.v !== DEFAULTS.v) { delete s.weather; delete s.v; } return { ...DEFAULTS, ...s }; } catch { return { ...DEFAULTS }; } };
export const saveSettings = (s) => { try { localStorage.setItem(SETTINGS, JSON.stringify(s)); } catch { /* private mode */ } };

const OPTS = [
  ['mode', 'Session', [['race', 'Race'], ['practice', 'Practice']]], ['laps', 'Laps', [[3, '3'], [5, '5'], [10, '10'], [20, '20']], 'race'], ['rivals', 'Rivals', [[5, '5'], [11, '11'], [15, '15']], 'race'],
  ['level', 'Rival pace', [['rookie', 'Rookie'], ['amateur', 'Amateur'], ['pro', 'Pro'], ['elite', 'Elite']], 'race'], ['weather', 'Weather', [['dry', 'Dry'], ['damp', 'Damp'], ['wet', 'Wet'], ['rain', 'Light rain']]], ['time', 'Light', [['midday', 'Midday'], ['golden', 'Golden hour'], ['overcast', 'Overcast']]],
  ['wear', 'Fuel and tires', [[1, 'Normal use'], [3, '3\u00d7'], [6, '6\u00d7']]], ['quality', 'Graphics', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]],
];
const AIDS = [['abs', 'ABS'], ['tc', 'Traction control'], ['esc', 'Stability'], ['auto', 'Automatic gears'], ['line', 'Driving line'], ['countersteer', 'Slide help']];
const KEYS = [['Arrows or WASD', 'drive'], ['E / Q', 'shift up / down'], ['Space', 'handbrake'], ['C', 'camera'], ['V', 'look back'], ['R', 'back to track'], ['T', 'telemetry overlay'], ['[ and ]', 'brake bias'], ['Esc', 'pause']];

export class Screens {
  constructor(settings, on) { this.root = document.getElementById('screens'); this.s = settings; this.on = on; }
  close() { this.root.replaceChildren(); this.open = null; }
  mount(name, html) { this.root.innerHTML = `<section aria-label="${name}"><div class="side">${html}</div></section>`; this.open = name; return this.root.firstChild; }
  aids() { return `<div class="opt"><span id="aid-l">Driving aids</span><div class="seg" role="group" aria-labelledby="aid-l">${AIDS.map(([k, l]) => `<button type="button" data-aid="${k}" aria-pressed="${!!this.s[k]}">${l}</button>`).join('')}</div></div>`; }
  wireAids(r) { r.querySelectorAll('[data-aid]').forEach((b) => (b.onclick = () => { const k = b.dataset.aid; this.s[k] = !this.s[k]; b.setAttribute('aria-pressed', this.s[k]); saveSettings(this.s); this.on.setting(k); })); }

  options(keys) { return OPTS.filter(([k]) => keys.includes(k)).map(([k, l, v, only]) => `<div class="opt" data-row="${k}" ${only && this.s.mode !== only ? 'hidden' : ''}><span id="o-${k}">${l}</span><div class="seg" role="group" aria-labelledby="o-${k}">${v.map(([q, t]) => `<button type="button" data-k="${k}" data-v="${q}" aria-pressed="${String(this.s[k]) === String(q)}">${t}</button>`).join('')}</div></div>`).join(''); }
  wireOptions(r) {
    r.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => {
      const { k, v } = b.dataset; this.s[k] = ['laps', 'rivals', 'wear'].includes(k) ? +v : v; r.querySelectorAll(`[data-k="${k}"]`).forEach((q) => q.setAttribute('aria-pressed', q === b)); saveSettings(this.s);
      if (k === 'mode') OPTS.forEach(([n, , , only]) => { if (only) r.querySelector(`[data-row="${n}"]`).hidden = this.s.mode !== only; }); this.on.setting(k);
    }));
  }
  keys() { return `<div class="keys">${KEYS.map(([a, b]) => `<div><b>${a}</b>${b}</div>`).join('')}</div>`; }
  credit() { return `<p class="credit">Car based on <a href="https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept" target="_blank" rel="noopener">Car Concept</a> by Eric Chadwick, © 2024 Darmstadt Graphics Group GmbH, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>, modified. Midday sky from <a href="https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky" target="_blank" rel="noopener">Poly Haven</a>, CC0.</p>`; }

  solo() {
    const r = this.mount('Race solo', `<h2>Race solo</h2>${this.options(['mode', 'laps', 'rivals', 'level', 'weather', 'time', 'wear'])}${this.aids()}<div class="acts"><button class="go" type="button">Start</button><button class="plain" type="button" data-a="back">Back</button></div>${this.keys()}`);
    this.wireOptions(r); this.wireAids(r); r.querySelector('.go').onclick = () => this.on.start(); r.querySelector('[data-a]').onclick = () => this.on.go('home');
  }

  wheel(r) {
    const b = r.querySelector('#wheel'), m = r.querySelector('#wheel-msg'); let run = false;
    b.onclick = async () => { if (run) { run = false; return; } run = true; b.textContent = 'Cancel wheel set-up'; m.hidden = false; const ok = await this.on.bindWheel((t) => (m.textContent = t), () => !run || !b.isConnected); if (!ok) m.textContent = 'Wheel set-up cancelled.'; run = false; b.textContent = 'Set up steering wheel'; };
  }

  pause(info) {
    const r = this.mount('Paused', `<h2>Paused</h2><div class="acts"><button class="go" type="button">Resume</button><button class="plain" data-a="restart" type="button">Restart</button><button class="plain" data-a="quit" type="button">Quit to menu</button></div>${this.aids()}
      <label class="opt"><span>Volume</span><input type="range" min="0" max="1" step="0.05" value="${this.s.volume}"></label>
      <div><p id="trace-l">${info.trace ? 'Speed over the lap: last lap in orange, best lap in purple.' : 'Finish a lap to see your speed trace here.'}</p><canvas id="trace" aria-labelledby="trace-l" ${info.trace ? '' : 'hidden'}></canvas></div>
      <div class="acts"><button class="plain" data-a="telemetry" type="button" ${info.trace ? '' : 'hidden'}>Download telemetry</button><button class="plain" id="wheel" type="button">Set up steering wheel</button></div><p id="wheel-msg" role="status" hidden></p>${this.keys()}`);
    r.querySelector('.go').onclick = () => this.on.resume(); r.querySelector('.go').focus(); r.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => this.on[b.dataset.a]()));
    r.querySelector('input').oninput = (e) => { this.s.volume = +e.target.value; saveSettings(this.s); this.on.setting('volume'); }; this.wireAids(r); this.wheel(r); if (info.trace) this.#trace(info.trace);
  }

  #trace({ last, best, L }) {
    const c = document.getElementById('trace'), w = (c.width = c.clientWidth * 2), h = (c.height = c.clientHeight * 2), g = c.getContext('2d'); g.lineWidth = 3; g.lineJoin = 'round';
    g.fillStyle = '#a9b4bb'; g.font = '22px "Barlow Condensed", Arial'; g.strokeStyle = 'rgba(255,255,255,.1)'; for (const v of [100, 200]) { const y = h - (v / 300) * h; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); g.fillText(v + ' km/h', 8, y - 6); }
    for (const [lap, col] of [[best, '#c07bff'], [last, '#ff6a13']]) { if (!lap) continue; g.strokeStyle = col; g.beginPath(); lap.rows.forEach((r, i) => g[i ? 'lineTo' : 'moveTo']((r.s / L) * w, h - (r.v / 300) * h)); g.stroke(); }
  }

  results(race) {
    const me = race.playerEntry, lead = race.order[0], ord = ['', '1st', '2nd', '3rd'][me.pos] || me.pos + 'th', fast = Math.min(...race.entries.map((e) => e.best));
    const r = this.mount('Results', `<h2>You finished ${ord}</h2><div style="overflow-x:auto"><table><thead><tr><th>Pos</th><th>Driver</th><th>Best lap</th><th>Stops</th><th>Penalty</th><th>Time</th></tr></thead><tbody id="rows"></tbody></table></div><div class="acts"><button class="go" type="button">Race again</button><button class="plain" type="button" data-a="quit">Main menu</button><button class="plain" type="button" data-a="telemetry">Download telemetry</button></div>`);
    r.querySelector('.go').onclick = () => this.on.restart(); r.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => this.on[b.dataset.a]())); this.fillResults(race);
  }
  fillResults(race) {
    const b = document.getElementById('rows'); if (!b) return; const lead = race.order[0], fast = Math.min(...race.entries.map((e) => e.best));
    b.innerHTML = race.order.map((e) => `<tr class="${e.player ? 'me' : ''}"><td>${e.pos}</td><td>${esc(e.name)}</td><td${e.best === fast && !e.player ? ' style="color:var(--best)"' : ''}>${fmt(e.best)}</td><td>${e.stops}</td><td>${e.penalty ? '+' + e.penalty + ' s' : ''}</td><td>${e.done ? (e === lead ? fmt(e.total) : e.laps.length < lead.laps.length ? `+${lead.laps.length - e.laps.length} lap${lead.laps.length - e.laps.length > 1 ? 's' : ''}` : '+' + (e.total - lead.total).toFixed(3)) : 'Running'}</td></tr>`).join('');
  }
}
