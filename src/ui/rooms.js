import { fmt, esc } from './hud.js';
import { Screens, saveSettings } from './screens.js';
import { ROSTER } from '../sim/race.js';
import { LIVERIES, PATTERNS, FINISHES, RIM_DEFAULT, botCar, hex } from '../liveries.js';
import { MAX_CARS, MIN_CARS, MAX_LAPS, MIN_LIMIT, MAX_LIMIT, NAME_LEN, CODE_LEN, CHOICES, botName, cleanCode, cleanName } from '../net/protocol.js';

const ROOM_OPTS = [
  ['max', 'Places', [MIN_CARS, MAX_CARS]], ['laps', 'Race laps', [1, MAX_LAPS]], ['limit', 'Time to finish', [MIN_LIMIT, MAX_LIMIT], 'minutes after the winner. Then the rest are out (DNF).'],
  ['weather', 'Weather', [['dry', 'Dry'], ['damp', 'Damp'], ['wet', 'Wet'], ['rain', 'Light rain']]], ['time', 'Light', [['midday', 'Midday'], ['golden', 'Golden hour'], ['overcast', 'Overcast']]],
  ['level', 'New bots', [['rookie', 'Rookie'], ['amateur', 'Amateur'], ['pro', 'Pro'], ['elite', 'Elite']]], ['wear', 'Fuel and tires', [[1, 'Normal use'], [3, '3\u00d7'], [6, '6\u00d7']]],
];
const RIMS = [RIM_DEFAULT, 0x17181a, 0xc9a227, 0xb5121b, 0xf0ece2, 0x1e4fa3];
const isRange = (v) => typeof v[0] === 'number';
const chip = (car) => `<i class="chip" style="background:linear-gradient(105deg, ${hex(car.a)} 52%, ${hex(car.c)} 52% 60%, ${hex(car.b)} 60%)"></i>`;
const LEVEL = { rookie: 'Rookie', amateur: 'Amateur', pro: 'Pro', elite: 'Elite' };
const numbered = (seats) => { let no = 0; return seats.map((s) => (s.bot ? { ...s, no: ++no } : s)); };
const seatName = (s) => (s.bot ? botName(s.no, ROSTER[s.rid][0]) : s.name);
const ordinal = (n) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');

/** Every screen outside the car: the start page, rooms, the garage and the results. */
export class GameScreens extends Screens {
  /** Draw a screen. Drawing the same one again keeps the scroll position and the focused control. */
  draw(name, html, cls = '') {
    const old = this.root.firstChild, same = this.open === name && old, top = same ? old.scrollTop : 0, a = same ? document.activeElement : null, focus = a?.dataset?.f, typed = a?.matches?.('input.text') && !a.readOnly ? { v: a.value, s: a.type === 'text' ? [a.selectionStart, a.selectionEnd] : null } : null;
    this.drawing = true; const r = this.mount(name, html); this.drawing = false; if (cls) r.classList.add(cls); r.scrollTop = top; const f = focus && r.querySelector(`[data-f="${focus}"]`);
    // Someone else joining must not wipe out what is being typed.
    if (f) { if (typed) f.value = typed.v; f.focus({ preventScroll: true }); if (typed?.s) f.setSelectionRange(...typed.s); }
    return r;
  }
  on1(r, sel, fn) { r.querySelectorAll(sel).forEach((b) => (b.onclick = () => fn(b))); }

  home(note = '') {
    const r = this.draw('Main menu', `<h1>Kestrel<br>Ridge <em>GT</em></h1><p>A 4.2 km circuit, 27 metres of climb, and a 540-horsepower GT car that will punish you for braking late.</p>
      ${note ? `<p class="alert" role="alert">${esc(note)}</p>` : ''}
      <nav class="pick">${[['create', 'Create a room', 'Invite friends with a link, and add bots to fill the grid'], ['join', 'Join a room', 'Enter the code a friend gave you'], ['solo', 'Race solo', 'You against up to 23 bots, or practice alone'], ['garage', 'Your car', 'Paint, pattern, wheels and number'], ['controls', 'Controls', 'Choose your own keys, or set up a steering wheel'], ['settings', 'Settings', 'Graphics, driving aids, sound']].map(([k, a, b]) => `<button type="button" data-go="${k}" data-f="${k}"><b>${a}</b><span>${b}</span></button>`).join('')}</nav>
      ${this.credit()}`);
    this.on1(r, '[data-go]', (b) => this.on.go(b.dataset.go));
  }

  settings() {
    const r = this.draw('Settings', `<h2>Settings</h2>${this.options(['quality', 'steer'])}${this.aids()}
      <label class="opt"><span>Volume</span><input type="range" min="0" max="1" step="0.05" value="${this.s.volume}"></label>
      <div class="acts"><button class="go" type="button">Done</button><button class="plain" type="button" data-keys>Change keys</button></div>${this.keys()}`);
    this.wireOptions(r); this.wireAids(r); r.querySelector('[data-keys]').onclick = () => this.controls(() => this.settings()); r.querySelector('input').oninput = (e) => { this.s.volume = +e.target.value; saveSettings(this.s); this.on.setting('volume'); }; r.querySelector('.go').onclick = () => this.on.go('home');
  }

  // --- Room settings, shared by the create screen and the lobby --------------

  /** `only` limits it to some of the settings, `names` gives them other labels. */
  #roomOpts(v, floor = MIN_CARS, { only, names = {} } = {}) {
    return ROOM_OPTS.filter(([k]) => !only || only.includes(k)).map(([k, l0, vals, unit]) => {
      const label = names[k] ?? l0;
      if (!isRange(vals)) return `<div class="opt"><span id="r-${k}">${label}</span><div class="seg" role="group" aria-labelledby="r-${k}">${vals.map(([q, t]) => `<button type="button" data-r="${k}" data-v="${q}" data-f="${k}${q}" aria-pressed="${String(v[k]) === String(q)}">${t}</button>`).join('')}</div></div>`;
      const lo = k === 'max' ? Math.max(floor, vals[0]) : vals[0], hi = vals[1], b = (d, t, l) => `<button type="button" data-r="${k}" data-d="${d}" data-f="${k}${d}" aria-label="${l}" ${v[k] + d < lo || v[k] + d > hi ? 'disabled' : ''}>${t}</button>`;
      return `<div class="opt"><span id="r-${k}">${label}</span><div class="step" role="group" aria-labelledby="r-${k}">${b(-1, '\u2212', 'Less')}<input class="text" type="text" inputmode="numeric" maxlength="2" autocomplete="off" data-num="${k}" data-lo="${lo}" data-hi="${hi}" data-f="${k}" aria-labelledby="r-${k}" value="${v[k]}">${b(1, '+', 'More')}<small>${unit ?? `${lo} to ${hi}`}</small></div></div>`;
    }).join('');
  }
  #wireRoomOpts(r, v, change) {
    const read = (i) => { const n = Math.round(+i.value.trim()); return i.value.trim() && Number.isFinite(n) ? Math.min(+i.dataset.hi, Math.max(+i.dataset.lo, n)) : v[i.dataset.num]; };
    this.on1(r, '[data-r]', (b) => { const { r: k, v: q, d } = b.dataset; if (d) { const i = r.querySelector(`[data-num="${k}"]`), n = Math.min(+i.dataset.hi, Math.max(+i.dataset.lo, read(i) + +d)); i.value = n; if (n !== v[k]) change({ [k]: n }); } else change({ [k]: /^\d+$/.test(q) ? +q : q }); });
    r.querySelectorAll('[data-num]').forEach((i) => { const done = () => { if (this.drawing || !i.isConnected) return; const n = read(i); i.value = n; if (n !== v[i.dataset.num]) change({ [i.dataset.num]: n }); }; i.onblur = done; i.onfocus = () => i.select(); i.oninput = () => { i.value = i.value.replace(/\D/g, ''); }; i.onkeydown = (e) => { if (e.key === 'Enter') { e.stopPropagation(); done(); i.isConnected && i.select(); } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); i.parentElement.querySelector(`[data-d="${e.key === 'ArrowUp' ? 1 : -1}"]`).click(); } }; });
  }
  #nameField(name) { return `<label class="opt"><span>Your name</span><input class="text" id="driver" data-f="driver" maxlength="${NAME_LEN}" autocomplete="nickname" spellcheck="false" placeholder="Driver" value="${esc(name)}"></label>`; }
  #carRow(car) { return `<div class="opt"><span>Your car</span><button class="plain car-row" type="button" data-a="garage" data-f="garage">${chip(car)}<b>${car.num}</b>Customize</button></div>`; }

  create(v, me, act) {
    const r = this.draw('Create a room', `<h2>Create a room</h2><p>You are the host. You start the race, and you can change all of this later.</p>${this.#nameField(me.name)}${this.#roomOpts(v)}
      <p class="alert" role="alert" hidden></p><div class="acts"><button class="go" type="button">Create room</button><button class="plain" type="button" data-a="back">Back</button></div>`);
    this.#wireRoomOpts(r, v, (c) => { act.name(r.querySelector('#driver').value); this.create(Object.assign(v, c), me, act); }); this.#submit(r, 'Create room', 'Creating\u2026', act.create, act.name); this.on1(r, '[data-a]', () => act.back());
  }

  /** `info` is the room behind an invite link. Without it, ask for a code first. */
  join(info, me, act) {
    const full = info && info.players + info.bots >= info.max, going = info && info.phase !== 'lobby';
    const r = this.draw('Join a room', info
      ? `<h2>${info.host ? `${esc(info.host)}\u2019s race` : 'Join the race'}</h2><p>Room ${esc(info.code)}: ${info.players} ${info.players === 1 ? 'player' : 'players'}${info.bots ? ` and ${info.bots} ${info.bots === 1 ? 'bot' : 'bots'}` : ''}, ${info.max} places, ${info.settings.laps} ${info.settings.laps === 1 ? 'lap' : 'laps'}.${full ? ' It is full right now. If you were in it, you can still get back in.' : going ? ' A race is on. You can watch, and you are in the next one.' : ''}</p>${this.#nameField(me.name)}${this.#carRow(me.car)}`
      : `<h2>Join a room</h2><p>Enter the code from your friend, or open their invite link.</p><label class="opt"><span>Room code</span><input class="text code" id="code" maxlength="${CODE_LEN}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABC234"></label>`);
    r.firstChild.insertAdjacentHTML('beforeend', `<p class="alert" role="alert" hidden></p><div class="acts"><button class="go" type="button">${info ? 'Join' : 'Find room'}</button><button class="plain" type="button" data-a="back">Back</button></div><p>Drive with a keyboard, a gamepad, a steering wheel, or on the touch screen of a phone.</p>`);
    this.on1(r, '[data-a]', (b) => { if (b.dataset.a === 'garage') act.name(r.querySelector('#driver').value); act[b.dataset.a](); });
    if (info) this.#submit(r, 'Join', 'Joining\u2026', act.join, act.name);
    else { const c = r.querySelector('#code'); c.oninput = () => { c.value = cleanCode(c.value); }; this.#submit(r, 'Find room', 'Looking\u2026', () => { if (c.value.length !== CODE_LEN) throw new Error(`A room code has ${CODE_LEN} letters and numbers.`); return act.find(c.value); }); c.focus(); }
  }

  #submit(r, label, busy, go, name) {
    const b = r.querySelector('.go'), a = r.querySelector('.alert'), f = r.querySelector('#driver'); let on = false;
    const run = async () => { if (on) return; on = true; b.textContent = busy; a.hidden = true; if (f) name(f.value); try { await go(); } catch (e) { a.textContent = e.message; a.hidden = false; } on = false; b.textContent = label; };
    b.onclick = run; r.querySelectorAll('input.text:not([data-num])').forEach((i) => (i.onkeydown = (e) => { if (e.key === 'Enter') run(); })); if (f) f.onchange = () => name(f.value);
  }

  // --- Lobby -------------------------------------------------------------------

  /** A room before the start. Alone (`net.solo`) it is the same, without inviting and waiting. */
  lobby(net, me, act, link) {
    const { room, solo } = net, race = !solo || this.s.mode !== 'practice', st = room.settings, host = net.host, seats = numbered(room.seats), people = seats.filter((s) => !s.bot), waiting = people.filter((s) => s.id !== room.host && !s.ready), mine = net.seat, full = seats.length >= st.max;
    const row = (s) => `<li class="${s.id === net.id ? 'me' : ''}">${chip(s.bot ? botCar(s.rid) : s.car)}<b>${s.bot ? botCar(s.rid).num : s.car.num}</b><span>${esc(seatName(s))}</span><em>${[s.id === net.id && 'You', !solo && s.id === room.host && 'Host', !s.online ? 'Reconnecting' : s.away && 'Away', !s.bot && s.id !== room.host && s.online && (s.ready ? 'Ready' : 'Not ready')].filter(Boolean).join(' \u00b7 ')}${s.bot ? (host ? `<select data-level="${s.id}" data-f="level${s.id}" aria-label="Level of ${esc(seatName(s))}">${CHOICES.level.map((l) => `<option value="${l}" ${s.level === l ? 'selected' : ''}>${LEVEL[l]}</option>`).join('')}</select>` : LEVEL[s.level]) : ''}</em>${host && s.id !== net.id ? `<button type="button" data-kick="${s.id}" data-f="kick${s.id}" aria-label="Remove ${esc(seatName(s))}">Remove</button>` : ''}</li>`;
    const say = (k) => { const [, , v] = ROOM_OPTS.find((o) => o[0] === k); return v.find(([q]) => q === st[k])[1]; };
    const intro = solo ? `<h2>Race solo</h2>
      <div class="opt"><span id="s-mode">Session</span><div class="seg" role="group" aria-labelledby="s-mode">${[['race', 'Race'], ['practice', 'Practice']].map(([m, t]) => `<button type="button" data-mode="${m}" data-f="mode${m}" aria-pressed="${(m === 'race') === race}">${t}</button>`).join('')}</div></div>` : `<h2>Room ${esc(room.code)}</h2>
      <div class="invite"><label for="link">Invite link</label><div><input class="text" id="link" readonly value="${esc(link)}"><button class="plain" type="button" data-a="copy" data-f="copy">Copy link</button></div></div>`;
    const field = !race ? '' : `<div class="grid-head"><span><b>${seats.length}</b> of ${st.max} ${solo ? 'cars' : 'places taken'}</span>${host ? `<button class="plain" type="button" data-a="bot" data-f="bot" ${full ? 'disabled' : ''}>Add a bot</button><button class="plain" type="button" data-a="fill" data-f="fill" ${full ? 'disabled' : ''}>Fill with bots</button>` : ''}</div>
      <ul class="grid">${seats.map(row).join('')}${Array.from({ length: Math.min(3, st.max - seats.length) }, () => '<li class="open">Open place</li>').join('')}${st.max - seats.length > 3 ? `<li class="open">and ${st.max - seats.length - 3} more</li>` : ''}</ul>`;
    const r = this.draw(solo ? 'Race solo' : 'Room', `${intro}
      ${field}
      ${this.#carRow(me.car)}
      ${solo ? this.#roomOpts(st, MIN_CARS, { only: race ? null : ['weather', 'time', 'wear'], names: { max: 'Cars' } }) : host ? this.#roomOpts(st, seats.length) : `<dl class="facts"><div><dt>Race</dt><dd>${st.laps} ${st.laps === 1 ? 'lap' : 'laps'}</dd></div><div><dt>Weather</dt><dd>${say('weather')}</dd></div><div><dt>Light</dt><dd>${say('time')}</dd></div><div><dt>Time to finish</dt><dd>${st.limit} minutes after the winner</dd></div><div><dt>Fuel and tires</dt><dd>${say('wear')}</dd></div></dl>`}
      <details class="more" ${this.more ? 'open' : ''}><summary data-f="more">Graphics, driving aids and keys</summary>${this.options(['quality', 'steer'])}${this.aids()}<div class="opt"><span>Keys</span><button class="plain" type="button" data-a="controls" data-f="controls">Change keys</button></div></details>
      <div class="acts"><p id="lobby-note" role="status">${!race ? 'You have the track to yourself, for as long as you like.' : host ? (seats.length < MIN_CARS ? (solo ? 'Add a bot to start.' : 'Send the link to a friend, or add a bot, to start.') : waiting.length ? `Not ready yet: ${waiting.map((s) => esc(s.name)).join(', ')}.` : 'First comes qualifying: one flying lap, all at the same time. The times set the grid.') : 'First comes qualifying: one flying lap, all at the same time. The times set the grid. The host starts it.'}</p>${!race ? '<button class="go" type="button" data-a="practice" data-f="practice">Start practice</button>' : host ? `<button class="go" type="button" data-a="start" data-f="start" ${seats.length < MIN_CARS ? 'disabled' : ''}>Start qualifying</button>` : `<button class="go" type="button" data-a="ready" data-f="ready" aria-pressed="${!!mine?.ready}">${mine?.ready ? 'Ready. Waiting for host' : 'I\u2019m ready'}</button>`}<button class="plain" type="button" data-a="leave" data-f="leave">${solo ? 'Back' : 'Leave room'}</button></div>`);
    this.on1(r, '[data-a]', (b) => act[b.dataset.a](b)); this.on1(r, '[data-mode]', (b) => act.mode(b.dataset.mode)); this.on1(r, '[data-kick]', (b) => act.kick(+b.dataset.kick)); if (host) this.#wireRoomOpts(r, st, act.set); r.querySelectorAll('[data-level]').forEach((q) => (q.onchange = () => act.level(+q.dataset.level, q.value))); this.wireOptions(r); this.wireAids(r); r.querySelector('details').ontoggle = (e) => { this.more = e.target.open; }; if (!solo) r.querySelector('#link').onfocus = (e) => e.target.select();
  }
  lobbyNote(text) { const n = document.getElementById('lobby-note'); if (n) n.textContent = text; }

  // --- Garage --------------------------------------------------------------------

  garage(me, act) {
    const c = me.car, sw = (list, k) => list.map((v) => `<button type="button" class="sw" data-k="${k}" data-v="${v}" data-f="${k}${v}" aria-pressed="${c[k] === v}" aria-label="${v === RIM_DEFAULT && k === 'rim' ? 'Bare metal' : hex(v)}" style="background:${v === RIM_DEFAULT && k === 'rim' ? 'linear-gradient(135deg, #4a4d52, #b8bcc0 55%, #6a6d72)' : hex(v)}"></button>`).join('');
    const color = (k, label) => `<label class="opt"><span>${label}</span><span class="color"><input type="color" data-k="${k}" data-f="${k}" value="${hex(c[k])}"></span></label>`, seg = (k, label, list) => `<div class="opt"><span id="g-${k}">${label}</span><div class="seg" role="group" aria-labelledby="g-${k}">${list.map((t, v) => `<button type="button" data-k="${k}" data-v="${v}" data-f="${k}${v}" aria-pressed="${c[k] === v}">${t}</button>`).join('')}</div></div>`;
    const r = this.draw('Your car', `<h2>Your car</h2>${this.#nameField(me.name)}
      <label class="opt"><span>Race number</span><input class="text num" id="num" data-f="num" type="number" min="1" max="99" value="${c.num}"></label>
      <div class="opt"><span id="g-set">Team colors</span><div class="sets" role="group" aria-labelledby="g-set">${LIVERIES.map((l, i) => `<button type="button" data-set="${i}" data-f="set${i}" aria-label="Paint scheme ${i + 1}" aria-pressed="${['a', 'b', 'c', 'st'].every((k) => l[k] === c[k])}">${chip(l)}</button>`).join('')}</div></div>
      ${color('a', 'Main color')}${color('b', 'Second color')}${color('c', 'Accent')}${seg('st', 'Pattern', PATTERNS)}${seg('fin', 'Finish', FINISHES)}
      <div class="opt"><span id="g-rim">Wheels</span><div class="seg" role="group" aria-labelledby="g-rim">${sw(RIMS, 'rim')}<span class="color"><input type="color" data-k="rim" data-f="rim" aria-label="Other wheel color" value="${hex(c.rim)}"></span></div></div>
      <p>All cars drive the same. This is about looks only.</p><div class="acts"><button class="go" type="button">Done</button><button class="plain" type="button" data-a="random">Surprise me</button></div>`);
    const set = (o, redraw = true) => { Object.assign(me.car, o); act.change(); if (redraw) this.garage(me, act); };
    this.on1(r, 'button[data-k]', (b) => set({ [b.dataset.k]: +b.dataset.v })); this.on1(r, '[data-set]', (b) => { const { a, b: b2, c: c2, st } = LIVERIES[b.dataset.set]; set({ a, b: b2, c: c2, st }); });
    r.querySelectorAll('input[type=color]').forEach((i) => (i.oninput = () => set({ [i.dataset.k]: parseInt(i.value.slice(1), 16) }, false)));
    const n = r.querySelector('#num'); n.onchange = () => { n.value = Math.min(99, Math.max(1, Math.round(+n.value) || 1)); set({ num: +n.value }, false); };
    const f = r.querySelector('#driver'); f.onchange = () => { me.name = cleanName(f.value, ''); act.change(); };
    r.querySelector('[data-a=random]').onclick = () => { const R = (k) => Math.floor(Math.random() * k); set({ ...LIVERIES[R(LIVERIES.length)], st: R(4), fin: R(3), rim: RIMS[R(RIMS.length)], num: 1 + R(99) }); };
    r.querySelector('.go').onclick = () => { me.name = cleanName(f.value, ''); act.change(); act.done(); };
  }

  // --- Between and after the races ---------------------------------------------------

  /** The qualifying result, shown over the grid until the start is near. */
  grid(race, rows, me, { host, skip }) {
    const pole = rows.find((q) => q.time)?.time, at = rows.findIndex((q) => q.id === me);
    const r = this.draw('Starting grid', `<h2>${at < 0 ? 'Starting grid' : at === 0 ? 'Pole position' : `You start ${ordinal(at + 1)}`}</h2><div class="scroll"><table><thead><tr><th>Pos</th><th>Driver</th><th>Lap</th><th>Penalty</th><th>Gap</th></tr></thead><tbody>${rows.map((q, i) => { const e = race.entries.find((x) => x.id === q.id); return `<tr class="${q.id === me ? 'me' : ''}"><td>${i + 1}</td><td>${chip(e.livery)}${esc(e.name)}</td><td>${q.time ? fmt(q.time) : 'No time'}</td><td>${q.pen ? `+${q.pen} s` : ''}</td><td>${q.time && i ? `+${(q.time - pole).toFixed(3)}` : ''}</td></tr>`; }).join('')}</tbody></table></div><p id="grid-in" role="status"></p>${host || at >= 0 ? `<div class="acts"><button class="go" type="button">${host ? 'Skip the wait' : 'Vote to skip'}</button><p id="votes" role="status">${host ? '' : 'If most players vote, the race starts right away.'}</p></div>` : ''}`);
    const b = r.querySelector('.go'); if (b) b.onclick = () => { b.disabled = true; skip(); };
  }
  /** How many players want to start right away. */
  gridVotes({ have, need, ids }, me, host) {
    const p = document.getElementById('votes'), b = this.root.querySelector('.go'); if (!p) return; if (!host && ids.includes(me)) { b.disabled = true; b.textContent = 'You voted'; }
    p.textContent = `${have} ${have === 1 ? 'player wants' : 'players want'} to skip${host ? '' : `, ${need} needed`}.`;
  }
  gridIn(s) { if (s < 2) { const b = this.root.querySelector('.go'); if (b) b.disabled = true; } const p = document.getElementById('grid-in'), t = `${race1(this.gridLaps)} race. Start lights in ${Math.max(0, Math.ceil(s))} s.`; if (p && p.textContent !== t) p.textContent = t; }

  roomResults(res, me, host, act) {
    const rows = res.rows, at = rows.find((q) => q.id === me), lead = rows[0], fast = Math.min(...rows.map((q) => (q.clean === false ? Infinity : q.best ?? Infinity))); // a lap over the track limits is not the fastest
    const r = this.draw('Results', `<h2>${!at ? 'Race results' : !at.done ? 'You did not finish' : at.pos === 1 ? 'You won' : `You finished ${ordinal(at.pos)}`}</h2><div class="scroll"><table><thead><tr><th>Pos</th><th>Driver</th><th>Best lap</th><th>Stops</th><th>Penalty</th><th>Time</th></tr></thead><tbody>${rows.map((q) => `<tr class="${q.id === me ? 'me' : ''}" data-id="${q.id}"><td>${q.done ? q.pos : '\u2013'}</td><td>${esc(seatName(q))}</td><td${q.best === fast && q.id !== me ? ' style="color:var(--best)"' : ''}>${fmt(q.best)}</td><td>${q.stops}</td><td>${q.pen ? `+${q.pen} s` : ''}</td><td>${!q.done ? 'DNF' : q === lead ? fmt(q.time) : `+${(q.time - lead.time).toFixed(3)}`}</td></tr>`).join('')}</tbody></table></div>
      ${act.solo ? '<div class="acts"><button class="go" type="button" data-a="again">Race again</button><button class="plain" type="button" data-a="lobby">Change the race</button><button class="plain" type="button" data-a="leave">Main menu</button><button class="plain" type="button" data-a="telemetry">Download telemetry</button></div>' : `<div class="acts"><button class="go" type="button" data-a="lobby">Back to the room</button><button class="plain" type="button" data-a="leave">Leave room</button></div><p>${host ? 'You can start the next race from the room.' : 'The host can start the next race from the room.'}</p>`}`, 'results');
    this.on1(r, '[data-a]', (b) => act[b.dataset.a]());
  }

  /** The menu during an online session. The race cannot be paused for one player. */
  roomPause(kind, host, act) {
    const r = this.draw('Menu', `<h2>Menu</h2><p>The others are still driving, so your car rolls on while this is open.</p><div class="acts"><button class="go" type="button" data-a="resume">Back to the car</button><button class="plain" data-a="leave" type="button">Leave room</button>${host ? `<button class="plain" data-a="stop" type="button">${kind === 'qualify' ? 'End qualifying now' : 'End race now'}</button>` : ''}<button class="plain" data-a="controls" type="button">Change keys</button></div>${this.aids()}
      <label class="opt"><span>Volume</span><input type="range" min="0" max="1" step="0.05" value="${this.s.volume}"></label>${this.keys()}`);
    this.on1(r, '[data-a]', (b) => act[b.dataset.a]()); this.wireAids(r); r.querySelector('.go').focus(); r.querySelector('input').oninput = (e) => { this.s.volume = +e.target.value; saveSettings(this.s); this.on.setting('volume'); };
  }
}
const race1 = (n) => (n === 1 ? 'One-lap' : `${n}-lap`);
