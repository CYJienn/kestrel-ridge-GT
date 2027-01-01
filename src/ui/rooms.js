import { fmt, esc } from './hud.js';
import { Screens, saveSettings } from './screens.js';
import { ROSTER } from '../sim/race.js';
import { LIVERIES, PATTERNS, FINISHES, RIM_DEFAULT, botCar, hex } from '../liveries.js';
import { MAX_CARS, MIN_CARS, MAX_LAPS, MIN_KM, MAX_KM, MAX_RACES, MAX_WARMUP, MIN_LIMIT, MAX_LIMIT, NAME_LEN, CODE_LEN, CHOICES, lapsFor, botName, cleanCode, cleanName } from '../net/protocol.js';
import { mapCards, mapPicture, mapName } from './maps.js';
import { circuitById, CIRCUITS } from '../sim/circuit.js';

const ROOM_OPTS = [
  ['track', 'Map', []], ['cny', 'CNY theme', [[0, 'Off'], [1, 'On']]], ['races', 'Championship', []], ['warmup', 'Practice', [0, MAX_WARMUP], `minutes before qualifying, 0 to ${MAX_WARMUP}. 0 is no practice.`],
  ['max', 'Places', [MIN_CARS, MAX_CARS]], ['by', 'Race length', [['laps', 'Laps'], ['km', 'Kilometers']]], ['limit', 'Time to finish', [MIN_LIMIT, MAX_LIMIT], 'minutes after the winner. Then the rest are out (DNF).'],
  ['weather', 'Weather', [['dry', 'Dry'], ['damp', 'Damp'], ['wet', 'Wet'], ['rain', 'Light rain']]], ['time', 'Light', [['midday', 'Midday'], ['golden', 'Golden hour'], ['overcast', 'Overcast']]],
  ['level', 'New bots', [['rookie', 'Rookie'], ['amateur', 'Amateur'], ['pro', 'Pro'], ['elite', 'Elite']]], ['wear', 'Fuel and tires', [[1, 'Normal use'], [3, '3\u00d7'], [6, '6\u00d7']]], ['fans', 'Fans cheering', [[1, 'On'], [0, 'Off for everyone']]],
];
const SERIES = [1, 3, 5, 10]; // the usual lengths of a championship, one map being a single race
const RIMS = [RIM_DEFAULT, 0x17181a, 0xc9a227, 0xb5121b, 0xf0ece2, 0x1e4fa3];
const isRange = (v) => typeof v[0] === 'number';
const chip = (car) => `<i class="chip" style="background:linear-gradient(105deg, ${hex(car.a)} 52%, ${hex(car.c)} 52% 60%, ${hex(car.b)} 60%)"></i>`;
const LEVEL = { rookie: 'Rookie', amateur: 'Amateur', pro: 'Pro', elite: 'Elite' };
const ENDS = { warm: 'End practice now', qualify: 'End qualifying now', race: 'End race now' };
const numbered = (seats) => { let no = 0; return seats.map((s) => (s.bot ? { ...s, no: ++no } : s)); };
const seatName = (s) => (s.bot ? botName(s.no, ROSTER[s.rid][0]) : s.name);
const maps = (n) => `${n} ${n === 1 ? 'map' : 'maps'}`, laps = (n) => `${n} ${n === 1 ? 'lap' : 'laps'}`, minutes = (n) => `${n} ${n === 1 ? 'minute' : 'minutes'}`;
/** How far a race goes, on `track` or, without it, on whatever map comes up. */
const length = (st, track) => (st.by !== 'km' ? laps(st.laps) : track && track !== 'random' ? `${st.dist} km, ${laps(lapsFor(st, track))}` : `${st.dist} km`);
/** Chinese New Year is for Sepang and Marina Bay, so ask about it where they can come up. */
const sure = (st) => (st.races > 1 || st.track === 'random' ? null : circuitById(st.track)), festiveToo = (st) => !!circuitById(st.track).fest || st.track === 'random' || st.races > 1;
/** Gold, silver and bronze for the first three. */
const medal = (pos) => (pos <= 3 ? ` m${pos}` : '');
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
    const r = this.draw('Main menu', `<h1>Kestrel<br>Ridge <em>GT</em></h1><p>${CIRCUITS.length} circuits from snow to desert, and a 540-horsepower GT car that will punish you for braking late.</p>
      <p class="by">Created by: <b>Chua Yu Jien</b></p>
      ${note ? `<p class="alert" role="alert">${esc(note)}</p>` : ''}
      <nav class="pick">${[['create', 'Create a room', 'Invite friends with a link for one race or a championship'], ['join', 'Join a room', 'Enter the code a friend gave you'], ['solo', 'Race solo', 'You against up to 23 bots, or practice alone'], ['garage', 'Your car', 'Paint, pattern, wheels and number'], ['controls', 'Controls', 'Choose your own keys, or set up a steering wheel'], ['settings', 'Settings', 'Graphics, driving aids, sound']].map(([k, a, b]) => `<button type="button" data-go="${k}" data-f="${k}"><b>${a}</b><span>${b}</span></button>`).join('')}</nav>
      ${this.credit()}`);
    this.on1(r, '[data-go]', (b) => this.on.go(b.dataset.go));
  }

  settings() {
    const r = this.draw('Settings', `<h2>Settings</h2>${this.options(['quality', 'steer'])}${this.aids()}
      <label class="opt"><span>Volume</span><input type="range" min="0" max="1" step="0.05" value="${this.s.volume}"></label>${this.fans()}
      <div class="acts"><button class="go" type="button">Done</button><button class="plain" type="button" data-keys>Change keys</button></div>${this.keys()}`);
    this.wireOptions(r); this.wireAids(r); this.wireFans(r); r.querySelector('[data-keys]').onclick = () => this.controls(() => this.settings()); r.querySelector('input').oninput = (e) => { this.s.volume = +e.target.value; saveSettings(this.s); this.on.setting('volume'); }; r.querySelector('.go').onclick = () => this.on.go('home');
  }

  // --- Room settings, shared by the create screen and the lobby --------------

  /** `only` limits it to some of the settings, `skip` leaves one out, `names` gives them other labels. */
  #roomOpts(v, floor = MIN_CARS, { only, skip, names = {} } = {}) {
    return ROOM_OPTS.filter(([k]) => (!only || only.includes(k)) && k !== skip && (k !== 'cny' || festiveToo(v))).map(([k, l0, vals, unit]) => {
      const label = names[k] ?? l0;
      if (k === 'track') return `<div class="opt"><span>${v.races > 1 ? 'First map' : label}</span><button class="plain map-now" type="button" data-maps data-f="maps">${mapPicture(v.track)}<b>${esc(mapName(v.track))}</b>Change</button></div>`;
      if (k === 'races') {
        const own = this.ownRaces || !SERIES.includes(v.races), b = (d, t, l) => `<button type="button" data-r="races" data-d="${d}" data-f="races${d}" aria-label="${l}" ${v.races + d < 2 || v.races + d > MAX_RACES ? 'disabled' : ''}>${t}</button>`;
        return `<div class="opt"><span id="r-races">${label}</span><div><div class="seg" role="group" aria-labelledby="r-races">${SERIES.map((n) => `<button type="button" data-r="races" data-v="${n}" data-f="races${n}" aria-pressed="${!own && v.races === n}">${n === 1 ? 'Single race' : maps(n)}</button>`).join('')}<button type="button" data-own data-f="own" aria-pressed="${own}">Custom</button></div>
          ${own ? `<div class="step own" role="group" aria-labelledby="r-races">${b(-1, '\u2212', 'Less')}<input class="text" type="text" inputmode="numeric" maxlength="2" autocomplete="off" data-num="races" data-lo="2" data-hi="${MAX_RACES}" data-f="races" aria-label="Number of maps" value="${v.races}">${b(1, '+', 'More')}<small>maps, 2 to ${MAX_RACES}</small></div>` : ''}
          ${v.races > 1 ? '<small class="help">Points as in Formula 1: 25, 18, 15, 12, 10, 8, 6, 4, 2, 1, and 1 for the fastest lap. After each race everyone votes for the next map.</small>' : ''}</div></div>`;
      }
      const step = (k, lo, hi, unit) => { const b = (d, t, l) => `<button type="button" data-r="${k}" data-d="${d}" data-f="${k}${d}" aria-label="${l}" ${v[k] + d < lo || v[k] + d > hi ? 'disabled' : ''}>${t}</button>`; return `<div class="step${k === 'laps' || k === 'dist' ? ' own' : ''}" role="group" aria-labelledby="r-${name(k)}">${b(-1, '\u2212', 'Less')}<input class="text" type="text" inputmode="numeric" maxlength="${String(hi).length}" autocomplete="off" data-num="${k}" data-lo="${lo}" data-hi="${hi}" data-f="${k}" aria-labelledby="r-${name(k)}" value="${v[k]}">${b(1, '+', 'More')}<small>${unit ?? `${lo} to ${hi}`}</small></div>`; }, name = (k) => (k === 'laps' || k === 'dist' ? 'by' : k);
      if (k === 'by') {
        const km = v.by === 'km', one = v.races < 2 && v.track !== 'random', c = one && circuitById(v.track);
        return `<div class="opt"><span id="r-by">${label}</span><div><div class="seg" role="group" aria-labelledby="r-by">${vals.map(([q, t]) => `<button type="button" data-r="by" data-v="${q}" data-f="by${q}" aria-pressed="${v.by === q}">${t}</button>`).join('')}</div>${km ? step('dist', MIN_KM, MAX_KM, `km, ${MIN_KM} to ${MAX_KM}`) : step('laps', 1, MAX_LAPS, `laps, 1 to ${MAX_LAPS}`)}
          ${km ? `<small class="help">${one ? `${laps(lapsFor(v, v.track))} of ${(c.len / 1000).toFixed(2)} km` : 'Each map gets as many laps as it takes'}, rounded up to whole laps.</small>` : ''}</div></div>`;
      }
      if (k === 'time' && sure(v)?.night) return `<div class="opt"><span>${label}</span><span>Night, as in the real race</span></div>`;
      if (!isRange(vals)) return `<div class="opt"><span id="r-${k}">${label}</span><div class="seg" role="group" aria-labelledby="r-${k}">${vals.map(([q, t]) => `<button type="button" data-r="${k}" data-v="${q}" data-f="${k}${q}" aria-pressed="${String(v[k] ?? 1) === String(q)}">${t}</button>`).join('')}${k === 'cny' ? `<small class="help">Lanterns, a dragon, fireworks and music${sure(v)?.fest ? '' : ' at Sepang and Marina Bay'}.</small>` : k === 'time' && !sure(v) ? '<small class="help">Marina Bay is always raced at night.</small>' : k === 'fans' ? `<small class="help">${v.fans === 0 ? 'Nobody can turn it on during the race.' : 'Players can still turn it off for themselves.'}</small>` : ''}</div></div>`;
      return `<div class="opt"><span id="r-${k}">${label}</span>${step(k, k === 'max' ? Math.max(floor, vals[0]) : vals[0], vals[1], unit)}</div>`;
    }).join('');
  }
  #wireRoomOpts(r, v, change, pick) {
    this.on1(r, '[data-maps]', () => pick(v.track)); this.on1(r, '[data-own]', () => { this.ownRaces = true; change({ races: v.races > 1 ? v.races : 4 }); });
    const read = (i) => { const n = Math.round(+i.value.trim()); return i.value.trim() && Number.isFinite(n) ? Math.min(+i.dataset.hi, Math.max(+i.dataset.lo, n)) : v[i.dataset.num]; };
    this.on1(r, '[data-r]', (b) => { const { r: k, v: q, d } = b.dataset; if (k === 'races' && q) this.ownRaces = false; if (d) { const i = r.querySelector(`[data-num="${k}"]`), n = Math.min(+i.dataset.hi, Math.max(+i.dataset.lo, read(i) + +d)); i.value = n; if (n !== v[k]) change({ [k]: n }); } else change({ [k]: /^\d+$/.test(q) ? +q : q }); });
    r.querySelectorAll('[data-num]').forEach((i) => { const done = () => { if (this.drawing || !i.isConnected) return; const n = read(i); i.value = n; if (n !== v[i.dataset.num]) change({ [i.dataset.num]: n }); }; i.onblur = done; i.onfocus = () => i.select(); i.oninput = () => { i.value = i.value.replace(/\D/g, ''); }; i.onkeydown = (e) => { if (e.key === 'Enter') { e.stopPropagation(); done(); i.isConnected && i.select(); } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); i.parentElement.querySelector(`[data-d="${e.key === 'ArrowUp' ? 1 : -1}"]`).click(); } }; });
  }
  #nameField(name) { return `<label class="opt"><span>Your name</span><input class="text" id="driver" data-f="driver" maxlength="${NAME_LEN}" autocomplete="nickname" spellcheck="false" placeholder="Driver" value="${esc(name)}"></label>`; }
  #carRow(car) { return `<div class="opt"><span>Your car</span><button class="plain car-row" type="button" data-a="garage" data-f="garage">${chip(car)}<b>${car.num}</b>Customize</button></div>`; }

  create(v, me, act) {
    const r = this.draw('Create a room', `<h2>Create a room</h2><p>You are the host. You start the race, and you can change all of this later.</p>${this.#nameField(me.name)}${this.#roomOpts(v)}
      <p class="alert" role="alert" hidden></p><div class="acts"><button class="go" type="button">Create room</button><button class="plain" type="button" data-a="back">Back</button></div>`);
    this.#wireRoomOpts(r, v, (c) => { act.name(r.querySelector('#driver').value); this.create(Object.assign(v, c), me, act); }, () => { act.name(r.querySelector('#driver').value); this.maps(v.track, (track) => this.create(Object.assign(v, track && { track }), me, act)); }); this.#submit(r, 'Create room', 'Creating\u2026', act.create, act.name); this.on1(r, '[data-a]', () => act.back());
  }

  /** Choose a map. `done` gets the choice, or nothing when the player goes back. */
  maps(on, done) {
    const r = this.draw('Maps', `<h2>Choose a map</h2>${mapCards({ on })}<div class="acts"><button class="plain" type="button" data-a="back">Back</button></div>`, 'wide');
    this.on1(r, '[data-map]', (b) => done(b.dataset.map)); this.on1(r, '[data-a]', () => done(null));
  }

  /** `info` is the room behind an invite link. Without it, ask for a code first. */
  join(info, me, act) {
    const full = info && (info.seats ?? info.players + info.bots) >= info.max, going = info && info.phase !== 'lobby';
    const r = this.draw('Join a room', info
      ? `<h2>${info.host ? `${esc(info.host)}\u2019s race` : 'Join the race'}</h2><p>Room ${esc(info.code)}: ${info.players} ${info.players === 1 ? 'player' : 'players'}${info.bots ? ` and ${info.bots} ${info.bots === 1 ? 'bot' : 'bots'}` : ''}, ${info.max} places, ${info.settings.races > 1 ? `a championship on ${maps(info.settings.races)}, ` : ''}${length(info.settings, info.settings.races > 1 ? null : info.track)}${info.settings.races > 1 ? ' each' : ` on ${esc(mapName(info.track))}`}.${full ? ' It is full right now. If you were in it, you can still get back in.' : going ? ' A race is on. If you were in it, your car is still there. Otherwise you can watch, and you are in the next one.' : ''}</p>${this.#nameField(me.name)}${this.#carRow(me.car)}`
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
    const row = (s) => `<li class="${s.id === net.id ? 'me' : ''}">${chip(s.bot ? botCar(s.rid) : s.car)}<b>${s.bot ? botCar(s.rid).num : s.car.num}</b><span>${esc(seatName(s))}</span><em>${[s.id === net.id && 'You', !solo && s.id === room.host && 'Host', !s.online ? 'Reconnecting' : s.away && 'Away', !s.bot && s.prac && 'Practicing', !s.bot && s.id !== room.host && s.online && (s.ready ? 'Ready' : 'Not ready')].filter(Boolean).join(' \u00b7 ')}${s.bot ? (host ? `<select data-level="${s.id}" data-f="level${s.id}" aria-label="Level of ${esc(seatName(s))}">${CHOICES.level.map((l) => `<option value="${l}" ${s.level === l ? 'selected' : ''}>${LEVEL[l]}</option>`).join('')}</select>` : LEVEL[s.level]) : ''}</em>${host && s.id !== net.id ? `<button type="button" data-kick="${s.id}" data-f="kick${s.id}" aria-label="Remove ${esc(seatName(s))}">Remove</button>` : ''}</li>`;
    const say = (k) => { const [, , v] = ROOM_OPTS.find((o) => o[0] === k); return v.find(([q]) => q === st[k])[1]; };
    const intro = solo ? `<h2>Race solo</h2>
      <div class="opt"><span id="s-mode">Session</span><div class="seg" role="group" aria-labelledby="s-mode">${[['race', 'Race'], ['practice', 'Practice']].map(([m, t]) => `<button type="button" data-mode="${m}" data-f="mode${m}" aria-pressed="${(m === 'race') === race}">${t}</button>`).join('')}</div></div>` : `<h2>Room ${esc(room.code)}</h2>
      <div class="invite"><label for="link">Invite link</label><div><input class="text" id="link" readonly value="${esc(link)}"><button class="plain" type="button" data-a="copy" data-f="copy">Copy link</button></div></div>`;
    const field = !race ? '' : `<div class="grid-head"><span><b>${seats.length}</b> of ${st.max} ${solo ? 'cars' : 'places taken'}</span>${host ? `<button class="plain" type="button" data-a="bot" data-f="bot" ${full ? 'disabled' : ''}>Add a bot</button><button class="plain" type="button" data-a="fill" data-f="fill" ${full ? 'disabled' : ''}>Fill with bots</button>` : ''}</div>
      <ul class="grid">${seats.map(row).join('')}${Array.from({ length: Math.min(3, st.max - seats.length) }, () => '<li class="open">Open place</li>').join('')}${st.max - seats.length > 3 ? `<li class="open">and ${st.max - seats.length - 3} more</li>` : ''}</ul>`;
    const r = this.draw(solo ? 'Race solo' : 'Room', `${intro}
      ${field}
      ${this.#carRow(me.car)}
      ${solo ? this.#roomOpts(st, MIN_CARS, { only: race ? null : ['track', 'cny', 'weather', 'time', 'wear'], skip: 'fans', names: { max: 'Cars' } }) : host ? this.#roomOpts(st, seats.length) : `<div class="opt"><span>${st.races > 1 ? 'First map' : 'Map'}</span><span class="map-now">${mapPicture(st.track)}<b>${esc(mapName(st.track))}</b></span></div><dl class="facts">${st.races > 1 ? `<div><dt>Championship</dt><dd>${maps(st.races)}</dd></div>` : ''}${festiveToo(st) ? `<div><dt>CNY theme</dt><dd>${st.cny ? 'On' : 'Off'}</dd></div>` : ''}<div><dt>Practice</dt><dd>${st.warmup ? minutes(st.warmup) : 'None'}</dd></div><div><dt>Race</dt><dd>${length(st, st.races > 1 ? null : st.track)}</dd></div><div><dt>Weather</dt><dd>${say('weather')}</dd></div><div><dt>Light</dt><dd>${sure(st)?.night ? 'Night' : say('time')}</dd></div><div><dt>Time to finish</dt><dd>${st.limit} minutes after the winner</dd></div><div><dt>Fuel and tires</dt><dd>${say('wear')}</dd></div><div><dt>Fans cheering</dt><dd>${st.fans === 0 ? 'Off for everyone' : 'On'}</dd></div></dl>`}
      <details class="more" ${this.more ? 'open' : ''}><summary data-f="more">Graphics, fans, driving aids and keys</summary>${this.options(['quality', 'steer'])}${this.fans()}${this.aids()}<div class="opt"><span>Keys</span><button class="plain" type="button" data-a="controls" data-f="controls">Change keys</button></div></details>
      <div class="acts"><p id="lobby-note" role="status">${!race ? 'You have the track to yourself, for as long as you like.' : host ? (seats.length < MIN_CARS ? (solo ? 'Add a bot to start.' : 'Send the link to a friend, or add a bot, to start.') : waiting.length ? `Not ready yet: ${waiting.map((s) => esc(s.name)).join(', ')}.` : plan(st)) : `${plan(st)} The host starts it.`}</p>${!race ? '<button class="go" type="button" data-a="practice" data-f="practice">Start practice</button>' : host ? `<button class="go" type="button" data-a="start" data-f="start" ${seats.length < MIN_CARS ? 'disabled' : ''}>${st.races > 1 ? 'Start championship' : st.warmup ? 'Start practice' : 'Start qualifying'}</button>` : `<button class="go" type="button" data-a="ready" data-f="ready" aria-pressed="${!!mine?.ready}">${mine?.ready ? 'Ready. Waiting for host' : 'I\u2019m ready'}</button>`}${solo ? '' : '<button class="plain" type="button" data-a="free" data-f="free">Practice while you wait</button>'}<button class="plain" type="button" data-a="leave" data-f="leave">${solo ? 'Back' : 'Leave room'}</button></div>`);
    this.on1(r, '[data-a]', (b) => act[b.dataset.a](b)); this.on1(r, '[data-mode]', (b) => act.mode(b.dataset.mode)); this.on1(r, '[data-kick]', (b) => act.kick(+b.dataset.kick)); if (host) this.#wireRoomOpts(r, st, act.set, act.maps); r.querySelectorAll('[data-level]').forEach((q) => (q.onchange = () => act.level(+q.dataset.level, q.value))); this.wireOptions(r); this.wireAids(r); this.wireFans(r); r.querySelector('details').ontoggle = (e) => { this.more = e.target.open; }; if (!solo) r.querySelector('#link').onfocus = (e) => e.target.select();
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
    const r = this.draw('Results', `${act.cup ? `<p class="where">Race ${res.no} of ${res.of}, ${esc(mapName(res.track))}</p>` : ''}<h2>${!at ? 'Race results' : !at.done ? 'You did not finish' : at.pos === 1 ? 'You won' : `You finished ${ordinal(at.pos)}`}</h2><div class="scroll"><table><thead><tr><th>Pos</th><th>Driver</th><th>Best lap</th><th>Stops</th><th>Penalty</th><th>Time</th>${act.cup ? '<th>Points</th>' : ''}</tr></thead><tbody>${rows.map((q) => `<tr class="${q.id === me ? 'me' : ''}" data-id="${q.id}"><td>${q.done ? q.pos : '\u2013'}</td><td>${esc(seatName(q))}</td><td${q.best === fast && q.id !== me ? ' style="color:var(--best)"' : ''}>${fmt(q.best)}</td><td>${q.stops}</td><td>${q.pen ? `+${q.pen} s` : ''}</td><td>${!q.done ? 'DNF' : q === lead ? fmt(q.time) : `+${(q.time - lead.time).toFixed(3)}`}</td>${act.cup ? `<td><b>${q.pts || 0}</b></td>` : ''}</tr>`).join('')}</tbody></table></div>
      ${act.cup ? this.#between(act.cup, 'The overall standings') : act.solo ? '<div class="acts"><button class="go" type="button" data-a="again">Race again</button><button class="plain" type="button" data-a="lobby">Change the race</button><button class="plain" type="button" data-a="leave">Main menu</button><button class="plain" type="button" data-a="telemetry">Download telemetry</button></div>' : `<div class="acts"><button class="go" type="button" data-a="lobby">Back to the room</button><button class="plain" type="button" data-a="leave">Leave room</button></div><p>${host ? 'You can start the next race from the room.' : 'The host can start the next race from the room.'}</p>`}`, 'results');
    this.on1(r, '[data-a]', (b) => act[b.dataset.a]());
  }

  // --- Championship ------------------------------------------------------------------

  /** Under every screen between two races: how long it stays, and what players can vote for. */
  #between(N, next, { skip = true } = {}) {
    const G = N.stage, { ask, paused } = G, voted = ask?.ids.includes(N.id), solo = N.solo, vote = (on, yes, no) => `<button class="${paused ? 'go' : 'plain'}" type="button" data-a="${on}" data-f="${on}" ${voted ? 'disabled' : ''}>${voted ? 'You voted' : solo ? yes : no}</button>`;
    const skipped = G.votes?.includes(N.id);
    return `${ask ? `<p class="vote-line" role="status">${esc(ask.by)} wants to ${paused ? 'go on' : 'take a break'}: ${ask.have} of ${ask.need} votes.</p>` : ''}<div class="acts"><p id="stage-in" role="status" data-next="${esc(next)}"></p>
      ${paused ? vote('goOn', 'Go on', 'Vote to go on') : `${skip ? `<button class="go" type="button" data-a="skip" data-f="skip" ${skipped ? 'disabled' : ''}>${N.host ? 'Next' : skipped ? 'You voted' : 'Vote to skip'}</button>` : ''}${vote('halt', 'Pause', 'Vote to pause')}`}
      ${N.host ? '<button class="plain" type="button" data-a="end" data-f="end">End championship</button>' : ''}<button class="plain" type="button" data-a="leave" data-f="leave">${solo ? 'Main menu' : 'Leave room'}</button></div>`;
  }
  /** Keep the countdown of the screen between two races up to date. */
  stageTick(N) {
    const p = document.getElementById('stage-in'); if (!p) return; const G = N.stage, t = G?.paused ? 'Paused. Nobody misses anything.' : `${p.dataset.next} in ${Math.ceil(N.next)} s.`; if (p.textContent !== t) p.textContent = t;
  }

  #standings(rows, me, { gain = false } = {}) {
    return `<div class="scroll"><table class="cup"><thead><tr><th>Pos</th><th>Driver</th>${gain ? '<th>Race</th>' : ''}<th>Points</th><th>Wins</th><th>Podiums</th><th>Fastest laps</th></tr></thead><tbody>${rows.map((q) => `<tr class="${q.id === me ? 'me' : ''}${medal(q.pos)}"><td>${q.pos}</td><td>${chip(q.car ?? botCar(q.rid))}${esc(seatName(q))}</td>${gain ? `<td>${q.gain ? `+${q.gain}` : ''}</td>` : ''}<td><b>${q.pts}</b></td><td>${q.wins}</td><td>${q.pods}</td><td>${q.fast}</td></tr>`).join('')}</tbody></table></div>`;
  }
  /** Where everyone is after some of the races. */
  cupTable(N, act) {
    const { rows, done, races } = N.room.cup, at = rows.find((q) => q.id === N.id);
    const r = this.draw('Standings', `<p class="where">After race ${done} of ${races}</p><h2>${!at ? 'Championship' : at.pos === 1 ? 'You lead the championship' : `You are ${ordinal(at.pos)} overall`}</h2>${this.#standings(rows, N.id, { gain: true })}${this.#between(N, 'The vote for the next map')}`);
    this.on1(r, '[data-a]', (b) => act[b.dataset.a]());
  }
  /** Everyone picks the next map. */
  mapVote(N, act) {
    const G = N.stage, name = (id) => { const s = N.room.seats.find((q) => q.id === +id); return s ? s.name : ''; }, by = {}; for (const [id, m] of Object.entries(G.picks)) (by[m] ??= []).push(name(id));
    const r = this.draw('Next map', `<p class="where">Race ${N.room.cup.done + 1} of ${N.room.cup.races}</p><h2>Vote for the next map</h2>${mapCards({ on: G.picks[N.id], off: (id) => id !== 'random' && !G.open.includes(id), extra: (id) => (by[id] ? `<em>${by[id].length} ${by[id].length === 1 ? 'vote' : 'votes'}: ${by[id].map(esc).join(', ')}</em>` : id === 'random' || G.open.includes(id) ? '' : '<em class="done">Already raced</em>') })}${this.#between(N, 'The choice is made', { skip: false })}`, 'wide');
    this.on1(r, '[data-map]', (b) => act.map(b.dataset.map)); this.on1(r, '[data-a]', (b) => act[b.dataset.a]());
  }
  /** The next map is known. Wait until every browser has it. */
  getReady(N, act) {
    const G = N.stage, c = circuitById(G.track), cup = N.room.cup, slow = N.room.seats.filter((s) => !s.bot && s.online && !s.away && s.track !== G.track).map((s) => s.name);
    const r = this.draw('Getting ready', `<p class="where">${cup ? `Race ${cup.done + 1} of ${cup.races}` : 'Next race'}</p><h2>${esc(c.name)}</h2><div class="map-big">${mapPicture(c.id)}</div><p>${esc(c.about)}. ${c.km} km.</p><p role="status">${slow.length ? `Getting the map ready for ${slow.map(esc).join(', ')}.` : 'Everyone is ready.'}</p><div class="acts"><button class="plain" type="button" data-a="leave">${N.solo ? 'Main menu' : 'Leave room'}</button></div>`);
    this.on1(r, '[data-a]', (b) => act[b.dataset.a]());
  }
  /** Names over the podium, first, second and third. They appear with the driver on their step. */
  podium(N, act) {
    const [a, b, c] = N.room.cup.rows, plate = (q, k) => (q ? `<div class="plate m${k}"><small>${ordinal(k)}</small><b>${esc(seatName(q))}</b><span>${q.pts} points</span></div>` : '<div></div>');
    const r = this.draw('Podium', `<div class="crown"><h2>Championship over</h2>${N.host ? '<button class="plain" type="button" data-a="skip">Skip</button>' : ''}</div><div class="plates">${plate(b, 2)}${plate(a, 1)}${plate(c, 3)}</div>`, 'podium');
    this.on1(r, '[data-a]', (x) => act[x.dataset.a]());
  }
  podiumTick(t) { this.root.querySelectorAll('.plate').forEach((p) => p.classList.toggle('in', t > { m3: 1.2, m2: 2.6, m1: 4.2 }[[...p.classList].find((c) => /^m\d$/.test(c))])); }
  /** The end of a championship. */
  cupResult(final, N, act) {
    const [win] = final.rows, at = final.rows.find((q) => q.id === N.id);
    const r = this.draw('Final standings', `<p class="where">Final standings after ${maps(final.races)}</p><h2>${at?.pos === 1 ? 'You are the champion' : `${esc(seatName(win))} is the champion`}</h2>${this.#standings(final.rows, N.id)}
      <div class="acts"><button class="go" type="button" data-a="lobby">${N.solo ? 'Race again' : 'Back to the room'}</button><button class="plain" type="button" data-a="leave">${N.solo ? 'Main menu' : 'Leave room'}</button></div>`);
    this.on1(r, '[data-a]', (b) => act[b.dataset.a]());
  }

  /** Most players wanted a break in the middle of a session. */
  halted(N, act) {
    const S = N.session, ask = S.ask, voted = ask?.ids.includes(N.id);
    const r = this.draw('Break', `<h2>Paused</h2><p>The race stands still for everyone. It goes on from here when more than half of the players want it to.</p>${ask ? `<p class="vote-line" role="status">${esc(ask.by)} wants to go on: ${ask.have} of ${ask.need} votes.</p>` : ''}
      <div class="acts"><button class="go" type="button" data-a="goOn" data-f="goOn" ${voted ? 'disabled' : ''}>${voted ? 'You voted' : 'Vote to go on'}</button><button class="plain" type="button" data-a="leave" data-f="leave">Leave room</button>${N.host ? `<button class="plain" data-a="stop" data-f="stop" type="button">${ENDS[S.kind]}</button>${S.of ? '<button class="plain" type="button" data-a="end" data-f="end">End championship</button>' : ''}` : ''}</div>${this.options(['steer'])}${this.aids()}`);
    this.on1(r, '[data-a]', (b) => act[b.dataset.a]()); this.wireAids(r); this.wireOptions(r);
  }

  /** The menu during an online session. The race goes on, unless most players vote for a break. */
  roomPause(N, act) {
    const S = N.session, voted = S?.ask?.ids.includes(N.id);
    const r = this.draw('Menu', `<h2>Menu</h2><p>The others are still driving, so your car rolls on while this is open.</p><div class="acts"><button class="go" type="button" data-a="resume">Back to the car</button><button class="plain" data-a="halt" type="button" ${voted ? 'disabled' : ''}>${voted ? 'You voted to pause' : 'Vote to pause'}</button><button class="plain" data-a="leave" type="button">Leave room</button>${N.host ? `<button class="plain" data-a="stop" type="button">${ENDS[S?.kind]}</button>${S?.of ? '<button class="plain" data-a="end" type="button">End championship</button>' : ''}` : ''}<button class="plain" data-a="controls" type="button">Change keys</button></div>${this.options(['steer'])}${this.aids()}
      <label class="opt"><span>Volume</span><input type="range" min="0" max="1" step="0.05" value="${this.s.volume}"></label>${this.fans()}${this.keys()}`);
    this.on1(r, '[data-a]', (b) => act[b.dataset.a]()); this.wireAids(r); this.wireFans(r); this.wireOptions(r); r.querySelector('.go').focus(); r.querySelector('input').oninput = (e) => { this.s.volume = +e.target.value; saveSettings(this.s); this.on.setting('volume'); };
  }
}
/** What happens after the start, in one line. */
const plan = (st) => `${st.warmup ? `First ${minutes(st.warmup)} of practice, then` : 'First comes'} qualifying: one flying lap, all at the same time. The times set the grid.`;
const race1 = (n) => (n === 1 ? 'One-lap' : `${n}-lap`);
