// Through The Grapevine — client
(() => {
const socket = io();
const app = document.getElementById('app');
const hdr = document.getElementById('hdr');
let S = null;            // latest state from server
let clockOffset = 0;     // serverNow - Date.now()
let cur = { key: null, el: null, update: null, tick: null, destroy: null };

// ---------- tiny DOM helper ----------
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k.nodeType ? k : document.createTextNode(k));
  return el;
}
const now = () => Date.now() + clockOffset;
const secsLeft = d => d ? Math.max(0, Math.ceil((d - now()) / 1000)) : 0;
const fmt = s => s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : String(s);
const ord = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
const isHost = () => S && S.you && S.hostId === (S.debug ? S.debug.realId : S.you.id);
const nameOf = pid => S.players.find(p => p.id === pid)?.name || '?';

function toast(msg) {
  const t = h('div', { class: 'toast' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 2600);
}

// ---------- icons ----------
// Grape bunches drawn like the logo: hex-packed rows with small gaps, a stem and a leaf.
// overflow:visible (in CSS) lets the glow spread naturally instead of being clipped to a box.
function bunchIcon(rows, r, { stroke = '#ff5cf0', fill = 'rgba(255,92,240,.18)', stem = '#7dff4f', glow = 'glowP', cls = '', shine = true } = {}) {
  const gap = r * 0.32, d = 2 * r + gap, dy = d * 0.87, maxN = Math.max(...rows);
  const W = maxN * d - gap, top = r * 2.2, H = top + 2 * r + (rows.length - 1) * dy;
  const cx = W / 2, sw = Math.max(0.9, r * 0.26);
  let g = '';
  rows.forEach((n, ri) => {
    const y = top + r + ri * dy;
    for (let i = 0; i < n; i++) {
      const x = cx + (i - (n - 1) / 2) * d;
      g += `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="${r}"/>`;
      if (shine) g += `<path d="M${(x - r * .5).toFixed(2)} ${(y - r * .05).toFixed(2)} A${r * .55} ${r * .55} 0 0 1 ${(x - r * .02).toFixed(2)} ${(y - r * .55).toFixed(2)}" fill="none" stroke="#ffe6fb" stroke-width="${(sw * .7).toFixed(2)}" stroke-linecap="round" opacity=".8"/>`;
    }
  });
  const stemPath = `<path d="M${cx} ${top} C${cx} ${top - r * .9} ${cx + r * .4} ${top - r * 1.6} ${cx + r * 1.2} ${top - r * 1.9}" fill="none" stroke="${stem}" stroke-width="${sw}" stroke-linecap="round"/>`;
  const leafPath = `<path d="M${cx + r * .15} ${top - r * .9} c${r * .6} ${-r * .9} ${r * 1.9} ${-r * 1.1} ${r * 2.5} ${-r * .55} c${-r * .4} ${r * .8} ${-r * 1.6} ${r * 1.1} ${-r * 2.5} ${r * .55} z" fill="rgba(125,255,79,.2)" stroke="${stem}" stroke-width="${(sw * .8).toFixed(2)}" stroke-linejoin="round"/>`;
  return `<svg class="${cls}" viewBox="0 0 ${(W + r * 1.4).toFixed(2)} ${H.toFixed(2)}" style="overflow:visible"><g class="${glow}">${stemPath}${leafPath}<g fill="${fill}" stroke="${stroke}" stroke-width="${sw}">${g}</g></g></svg>`;
}
const grapeSVG = (stroke = '#ff5cf0', glow = 'glowP') => bunchIcon([3, 2, 1], 2.4, {
  stroke, glow, fill: stroke === '#7dff4f' ? 'rgba(125,255,79,.18)' : stroke === '#ff5cf0' ? 'rgba(255,92,240,.18)' : 'rgba(125,106,138,.15)', shine: false });
const bunchSVG = dead => dead
  ? bunchIcon([3, 2, 1], 3.2, { cls: 'bunch', stroke: '#6a5a5a', fill: 'none', stem: '#55553f', glow: '', shine: false })
  : bunchIcon([3, 2, 1], 3.2, { cls: 'bunch' });
const tendril = cls => `<svg class="tendril ${cls} glowG" viewBox="0 0 46 46" fill="none" stroke="#7dff4f" stroke-width="1.6" stroke-linecap="round"><path d="M4 42 C4 20 12 6 34 4"/><path d="M14 16 c-8 -2 -8 -10 -2 -10 s6 6 0 8"/><ellipse cx="26" cy="12" rx="6" ry="3" transform="rotate(-30 26 12)"/></svg>`;

const label = text => h('div', { class: 'label' }, text);
const btn = (text, onclick, cls = '') => { const b = h('button', { class: 'btn ' + cls, onclick, html: grapeSVG('#7dff4f', 'glowG') }); b.append(h('span', null, text)); b.insertAdjacentHTML('beforeend', grapeSVG('#7dff4f', 'glowG')); return b; };

function timerRing() {
  const el = h('div', { class: 'timerbox idle', html: `<svg viewBox="0 0 54 54"><circle cx="27" cy="27" r="22" stroke="#2a4a2a" stroke-width="3" fill="none"/><circle class="ring glowG" cx="27" cy="27" r="22" stroke="#7dff4f" stroke-width="3" fill="none" stroke-linecap="round" transform="rotate(-90 27 27)" stroke-dasharray="138.2" stroke-dashoffset="0"/></svg><div class="t">–</div>` });
  const ring = el.querySelector('.ring'), t = el.querySelector('.t');
  return {
    el,
    set(deadline, total) {
      if (!deadline) { el.classList.add('idle'); ring.style.strokeDashoffset = 0; t.textContent = total ?? '–'; return; }
      el.classList.remove('idle');
      const left = Math.max(0, (deadline - now()) / 1000);
      ring.style.strokeDashoffset = 138.2 * (1 - Math.min(1, left / total));
      t.textContent = Math.ceil(left);
      el.classList.toggle('low', left <= 5);
    },
  };
}

function clock(deadline) { return h('span', { class: 'clock', 'data-deadline': deadline || '' }, deadline ? fmt(secsLeft(deadline)) : ''); }

// ---------- history (shared by later phases) ----------
function renderDiff(diff) {
  const frag = document.createDocumentFragment();
  diff.forEach((d, i) => {
    if (i) frag.append(' ');
    if (d.t === 'same') frag.append(d.w === '[static]' ? h('span', { class: 'static' }, d.w) : d.w);
    else if (d.t === 'add') frag.append(d.w === '[static]' ? h('span', { class: 'static' }, d.w) : h('ins', null, d.w));
    else frag.append(h('del', null, d.w));
  });
  return frag;
}
function historyView(hist) {
  return h('div', { class: 'chain' },
    h('div', { class: 'node', html: bunchSVG(false) }, h('div', { class: 'card orig' }, h('b', null, 'Original message'), hist.original)),
    hist.versions.map(v => {
      const dead = v.timedOut === true; // empty box → static
      const note = v.timedOut === true ? ' · timed out' : v.timedOut === 'draft' ? ' · ran out of time' : '';
      return h('div', { class: 'node' + (dead ? ' withered' : ''), html: bunchSVG(dead) },
        h('div', { class: 'card' }, h('b', null, v.name + note), renderDiff(v.diff)));
    }));
}

function chatBox() {
  const log = h('div', { class: 'chatlog' });
  const input = h('input', { type: 'text', maxlength: 200, placeholder: 'Say something…', autocomplete: 'off' });
  const form = h('form', { class: 'chatform', onsubmit: e => { e.preventDefault(); const v = input.value.trim(); if (v) socket.emit('chat', v); input.value = ''; } }, input, h('button', { type: 'submit' }, 'SEND'));
  let shown = 0;
  return {
    el: h('div', { class: 'chat' }, log, form),
    update(chat) {
      chat = chat || [];
      if (chat.length < shown) { log.innerHTML = ''; shown = 0; }
      if (!chat.length) { log.innerHTML = '<div class="empty">Accuse, defend, deny…</div>'; return; }
      if (shown === 0) log.innerHTML = '';
      const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
      for (const m of chat.slice(shown)) log.append(h('div', { class: 'm' }, h('b', null, m.name + ': '), m.text));
      shown = chat.length;
      if (atBottom || shown < 3) log.scrollTop = log.scrollHeight;
    },
  };
}

function leaderboard(deltas) {
  const ps = S.players.slice().sort((a, b) => b.score - a.score);
  return h('ul', { class: 'players' }, ps.map((p, i) => h('li', null,
    h('span', { class: 'tag' }, '#' + (i + 1)), h('span', { class: 'nm' }, p.name + (p.id === S.you.id ? ' (you)' : '')),
    deltas && deltas[p.id] != null ? h('span', { class: 'delta ' + (deltas[p.id] >= 0 ? 'up' : 'down') }, (deltas[p.id] >= 0 ? '+' : '') + deltas[p.id]) : null,
    h('span', { class: 'score' }, String(p.score)))));
}

// ---------- screens ----------
const screens = {};

screens.home = () => {
  const params = new URLSearchParams(location.search);
  const name = h('input', { type: 'text', maxlength: 16, placeholder: 'Your name', value: localStorage.getItem('gv_name') || '' });
  const code = h('input', { type: 'text', inputmode: 'numeric', maxlength: 4, placeholder: 'Code', value: params.get('code') || '' });
  const getName = () => { const n = name.value.trim(); if (!n) { toast('Enter your name first'); name.focus(); return null; } localStorage.setItem('gv_name', n); return n; };
  return { el: h('div', null,
    h('p', { class: 'sub center' }, 'A secret Mole is twisting the message. Pass it on faithfully — and work out who whispered wrong.'),
    label('Your name'), name,
    btn('Open a lobby', () => { const n = getName(); if (n) socket.emit('create', { name: n }); }),
    label('Or join one'),
    h('div', { class: 'row' }, code, h('div', null, btn('Join', () => { const n = getName(); if (n) socket.emit('join', { code: code.value.trim(), name: n }); }, 'pink')))) };
};

screens.lobby = () => {
  const list = h('ul', { class: 'players' });
  const settingsBox = h('div');
  const startBtn = btn('Start the game', () => socket.emit('start'));
  const share = () => {
    const url = `${location.origin}/?code=${S.code}`;
    if (navigator.share) navigator.share({ title: 'Through The Grapevine', text: `Join my lobby: ${S.code}`, url }).catch(() => {});
    else navigator.clipboard?.writeText(url).then(() => toast('Invite link copied'));
  };
  let settingsBuiltFor = null;

  function buildSettings() {
    const st = S.settings;
    const num = (key, min, max) => h('input', { type: 'number', min, max, value: st[key], onchange: e => socket.emit('settings', { [key]: e.target.value }) });
    const cats = h('div', { class: 'chips' }, S.categories.map(c => h('button', { class: 'chip' + (st.categories.includes(c) ? ' on' : ''), onclick: () => {
      const next = st.categories.includes(c) ? st.categories.filter(x => x !== c) : [...st.categories, c];
      if (next.length) socket.emit('settings', { categories: next });
    } }, c)));
    const diff = h('select', { onchange: e => socket.emit('settings', { difficulty: e.target.value }) }, ['any', 'easy', 'medium', 'hard'].map(d => h('option', { value: d, selected: st.difficulty === d }, d)));
    const dbg = h('select', { onchange: e => socket.emit('settings', { debug: e.target.value === 'on' }) }, h('option', { value: 'off', selected: !st.debug }, 'off'), h('option', { value: 'on', selected: st.debug }, 'on'));
    const skip = h('select', { onchange: e => socket.emit('settings', { allowSkipVote: e.target.value === 'yes' }) }, h('option', { value: 'yes', selected: st.allowSkipVote }, 'yes'), h('option', { value: 'no', selected: !st.allowSkipVote }, 'no'));
    return h('div', { class: 'settings' },
      'Rounds (0 = one per player)', num('rounds', 0, 20),
      'Seconds to read the message', num('viewSec', 2, 30),
      'Seconds to write', num('turnSec', 10, 180),
      'Seconds to press ready', num('readySec', 10, 120),
      'Discussion seconds', num('discussSec', 30, 600),
      'Voting seconds', num('voteSec', 10, 120),
      'Allow skipping a vote', skip,
      'Details kept for bonus (%)', num('preservePct', 0, 100),
      'Minimum players', num('minPlayers', 3, 12),
      'Difficulty (hard adds bigger Mole objectives)', diff,
      'Debug mode (you control every bot)', dbg,
      h('div', { style: 'grid-column:1/-1;margin-top:4px' }, 'Categories'), cats);
  }

  const el = h('div', null,
    h('p', { class: 'sub center' }, 'Lobby code'),
    h('div', { class: 'code' }, ''),
    h('div', { class: 'row', style: 'margin-top:4px' }, btn('Invite', share, 'ghost'), btn('Leave', () => { socket.emit('leave'); clearSession(); S = null; render(); }, 'ghost')),
    label('Guests'), list, h('div', { class: 'miniLobby' }),
    h('div', { class: 'hostOnly' }, btn('Add a debug bot', () => socket.emit('addBot'), 'ghost')),
    label('House rules'), settingsBox,
    h('div', { class: 'hostOnly' }, startBtn),
    h('p', { class: 'sub center guestOnly' }, 'Waiting for the host to start…'));

  return { el, update() {
    el.querySelector('.code').textContent = S.code;
    el.querySelector('.miniLobby').replaceChildren(miniBoard() || '');
    list.replaceChildren(...S.players.map(p => h('li', { class: p.connected ? '' : 'off' },
      h('span', { class: 'nm' }, p.name + (p.id === S.you.id ? ' (you)' : '')),
      p.id === S.hostId ? h('span', { class: 'tag' }, 'host') : null,
      p.isBot ? h('span', { class: 'tag' }, 'bot') : null,
      isHost() && p.id !== S.you.id ? h('button', { class: 'x', onclick: () => socket.emit('kick', p.id) }, '×') : null)));
    el.querySelectorAll('.hostOnly').forEach(x => x.classList.toggle('hidden', !isHost()));
    el.querySelector('.guestOnly').classList.toggle('hidden', isHost());
    const sig = JSON.stringify(S.settings) + isHost();
    if (sig !== settingsBuiltFor) {
      settingsBuiltFor = sig;
      const box = buildSettings();
      if (!isHost()) box.querySelectorAll('input,select,button').forEach(x => x.disabled = true);
      settingsBox.replaceChildren(box);
    }
    startBtn.disabled = S.players.length < S.settings.minPlayers;
    startBtn.querySelector('span').textContent = S.players.length < S.settings.minPlayers ? `Need ${S.settings.minPlayers - S.players.length} more` : 'Start the game';
  } };
};

function metaBar(t, extra) {
  return h('div', { class: 'meta' }, h('span', null, 'Round ', h('em', null, String(S.round)), ` of ${S.roundsTotal}`),
    t.position ? h('span', null, 'You\u2019re ', h('em', null, ord(t.position)), ` of ${t.total}`) : null, extra || null);
}

function moleBanner(objective) {
  return h('div', { class: 'moleBanner' }, h('div', { class: 'big' }, 'You are the Mole'),
    h('div', { class: 'sub' }, objective ? h('span', null, 'Your objective: ', h('span', { class: 'pinkText' }, objective))
      : 'When the message reaches you, you\u2019ll choose a secret objective. Twist the message without getting caught.'));
}

// ---------- Neon Sequence: the waiting mini-game ----------
// Watch the grapes light up, then repeat the pattern. It grows by one each round.
const PADS = [
  { stroke: '#ff5cf0', fill: 'rgba(255,92,240,.2)', tone: 523 },
  { stroke: '#7dff4f', fill: 'rgba(125,255,79,.2)', tone: 659 },
  { stroke: '#b57bff', fill: 'rgba(181,123,255,.2)', tone: 784 },
  { stroke: '#ffcf5c', fill: 'rgba(255,207,92,.2)', tone: 988 },
];
let audioCtx = null;
function beep(freq, ms = 180, type = 'sine') {
  if (localStorage.getItem('gv_mute') === '1') return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.18, audioCtx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + ms / 1000);
    o.connect(g).connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + ms / 1000 + 0.05);
  } catch {}
}

function neonSequence() {
  const timers = new Set();
  const wait = (ms, fn) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };
  let seq = [], idx = 0, mode = 'idle';
  let best = +localStorage.getItem('gv_seq_best') || 0;
  if (best) socket.emit('miniScore', best);

  const scoreEl = h('span'), bestEl = h('span');
  const status = h('p', { class: 'seqstatus' });
  const pads = PADS.map((p, i) => {
    const b = h('button', { class: 'pad', style: `--c:${p.stroke}`, html: bunchIcon([3, 4, 3, 2, 1], 4.2, { stroke: p.stroke, fill: p.fill, glow: '' }) });
    b.addEventListener('pointerdown', e => { e.preventDefault(); press(i); });
    return b;
  });
  const startBtn = btn('Start', () => start());
  const muteBtn = h('button', { class: 'mute', onclick: () => {
    localStorage.setItem('gv_mute', localStorage.getItem('gv_mute') === '1' ? '0' : '1'); setMute();
  } });
  const setMute = () => muteBtn.textContent = localStorage.getItem('gv_mute') === '1' ? 'SOUND OFF' : 'SOUND ON';
  setMute();
  const board = h('div', { class: 'seqboard' }, ...pads);
  const el = h('div', { class: 'seq' },
    h('div', { class: 'seqhud' }, h('span', null, 'NEON SEQUENCE'), h('span', null, 'SCORE ', scoreEl, ' · BEST ', bestEl)),
    board, status, startBtn, muteBtn);

  const hud = () => { scoreEl.textContent = Math.max(0, seq.length - (mode === 'input' || mode === 'show' ? 1 : 0)); bestEl.textContent = best; };
  const light = (i, ms) => {
    pads[i].classList.add('lit'); beep(PADS[i].tone, ms);
    wait(ms, () => pads[i].classList.remove('lit'));
  };

  function start() {
    seq = []; startBtn.classList.add('hidden'); board.classList.remove('over');
    next();
  }
  function next() {
    seq.push(Math.floor(Math.random() * 4));
    idx = 0; mode = 'show'; hud();
    status.textContent = 'Watch…';
    const on = Math.max(220, 520 - seq.length * 22), gap = Math.max(90, 180 - seq.length * 6);
    seq.forEach((p, k) => wait(500 + k * (on + gap), () => light(p, on)));
    wait(500 + seq.length * (on + gap), () => { mode = 'input'; status.textContent = 'Your turn — repeat it'; });
  }
  function press(i) {
    if (mode !== 'input') return;
    light(i, 160);
    if (i !== seq[idx]) return over();
    idx++;
    if (idx === seq.length) {
      mode = 'between';
      status.textContent = 'Nice!';
      hud(); scoreEl.textContent = seq.length;
      if (seq.length > best) { best = seq.length; localStorage.setItem('gv_seq_best', best); socket.emit('miniScore', best); bestEl.textContent = best; }
      wait(650, next);
    }
  }
  function over() {
    mode = 'over';
    const score = seq.length - 1;
    beep(150, 400, 'sawtooth');
    board.classList.add('over');
    status.textContent = score > 0 ? `Wrong grape! You reached ${score}.` : 'Wrong grape!';
    startBtn.querySelector('span').textContent = 'Play again';
    startBtn.classList.remove('hidden');
    scoreEl.textContent = score;
  }
  status.textContent = 'Watch the grapes light up, then repeat the pattern.';
  hud();
  return { el, destroy: () => { timers.forEach(clearTimeout); timers.clear(); mode = 'idle'; } };
}

function miniBoard() {
  const ps = (S.players || []).filter(p => p.miniBest > 0).sort((a, b) => b.miniBest - a.miniBest);
  if (!ps.length) return null;
  return h('div', null, label('Neon Sequence high scores'),
    h('ul', { class: 'players' }, ps.map((p, i) => h('li', null,
      h('span', { class: 'tag' }, '#' + (i + 1)), h('span', { class: 'nm' }, p.name + (p.id === S.you.id ? ' (you)' : '')),
      h('span', { class: 'score' }, String(p.miniBest))))));
}

screens.wait = () => {
  const game = neonSequence();
  const status = h('p', { class: 'sub center' });
  const meta = h('div');
  const banner = h('div');
  const el = h('div', null, meta, banner,
    h('div', { class: 'growing', html: `<svg viewBox="0 0 200 90" fill="none"><path class="glowG" d="M10 70 C50 20 80 90 110 45 S170 10 190 30" stroke="#7dff4f" stroke-width="2"/></svg>` }),
    status, label('While you wait'), game.el);
  return { el, destroy: game.destroy, update() {
    const t = S.transmit;
    meta.replaceChildren(metaBar(t));
    banner.replaceChildren(t.isMole ? moleBanner(t.objective) : '');
    status.textContent = t.submitted ? 'Your whisper has been passed on. The vine keeps growing…' : 'The message is travelling along the vine. Your phone will buzz when it reaches you.';
  } };
};

screens.turn = () => {
  const ring = timerRing();
  const meta = h('div');
  // ready panel
  const readyLeft = h('span');
  const readyBtn = h('button', { class: 'btn readyBtn arming', disabled: true }, h('div', { class: 'fill' }), h('span', null, 'I\u2019m ready'));
  readyBtn.addEventListener('click', () => { if (!readyBtn.disabled) { readyBtn.disabled = true; socket.emit('ready'); } });
  // Guard against taps carried over from the mini-game: the button only arms after 1.5s.
  const armTimer = setTimeout(() => { readyBtn.disabled = false; readyBtn.classList.remove('arming'); }, 1500);
  const readySub = h('p', { class: 'sub' });
  const readyPanel = h('div', { class: 'panel center ready' }, h('div', { class: 'big' }, 'It\u2019s your turn'), readySub, readyBtn, h('p', { class: 'sub' }, 'Skipped automatically in ', readyLeft, 's'));
  if (navigator.vibrate) navigator.vibrate([120, 60, 120]);

  // play panel
  const msg = h('p', { class: 'msg' });
  const msgwrap = h('div', { class: 'msgwrap' }, msg, h('div', { class: 'shutter', html: `<div class="sign">${grapeSVG()}LOCKED${grapeSVG()}</div>` }));
  const viewbar = h('div', { class: 'viewbar' });
  const ta = h('textarea', { disabled: true, placeholder: 'Memorise it — you can write once it locks.', autocomplete: 'off', spellcheck: 'false' });
  // Keep the server up to date, so unfinished text is passed on if time runs out.
  ta.addEventListener('input', () => socket.emit('draft', ta.value));
  const submit = btn('Pass it on', () => { const v = ta.value.trim(); if (!v) return toast('Write the message first'); submit.disabled = true; socket.emit('submit', v); });
  submit.disabled = true;
  const objBox = h('div');
  const playPanel = h('div', { class: 'hidden' },
    objBox, label('Incoming message'),
    h('div', { class: 'cardwrap', html: tendril('tl') + tendril('br') }, msgwrap), viewbar,
    label('Your version'), ta, submit);
  const el = h('div', null, meta, readyPanel, playPanel);
  let lastStage = null, lockTimer = null;

  return {
    el,
    destroy() { clearTimeout(armTimer); clearTimeout(lockTimer); },
    tick() {
      const t = S.transmit;
      if (t.stage === 'ready') readyLeft.textContent = secsLeft(S._turnDeadline);
      if (t.stage === 'write') ring.set(S._turnDeadline, S.settings.turnSec); else ring.set(null, S.settings.turnSec);
      if (t.stage === 'view' && S.viewEndsAt) {
        const left = Math.max(0, (S.viewEndsAt - now()) / 1000);
        viewbar.style.transform = `scaleX(${Math.min(1, left / S.settings.viewSec)})`;
      } else viewbar.style.transform = 'scaleX(0)';
    },
    update() {
      const t = S.transmit;
      meta.replaceChildren(metaBar(t, ring.el));
      readySub.textContent = t.isMole
        ? 'As the Mole, the message stays on screen for your whole turn — and you\u2019ll pick your secret objective.'
        : `When you press ready, the message appears for ${S.settings.viewSec} seconds. Then it locks and your ${S.settings.turnSec}-second timer starts.`;
      // Mole objective picker
      if (t.isMole && t.objectiveOptions) {
        objBox.replaceChildren(h('div', { class: 'moleBanner' }, h('div', { class: 'big' }, 'Choose your objective'),
          h('div', { class: 'objs', style: 'margin-top:10px' }, t.objectiveOptions.map(o => h('button', { class: 'obj' + (t.objectiveId === o.id ? ' on' : ''), onclick: () => socket.emit('objective', o.id) }, o.text))),
          h('p', { class: 'sub' }, t.objectiveId ? 'Locked in. Now twist the message — subtly.' : 'If you don\u2019t pick, the first one is chosen for you.')));
      } else objBox.replaceChildren();

      if (t.stage === lastStage) return;
      lastStage = t.stage;
      if (t.stage === 'ready') { readyPanel.classList.remove('hidden'); playPanel.classList.add('hidden'); return; }
      readyPanel.classList.add('hidden'); playPanel.classList.remove('hidden');
      if (t.stage === 'view') {
        msg.textContent = t.incoming || '';
        msgwrap.classList.remove('closed');
        ta.disabled = true; submit.disabled = true;
        ta.placeholder = t.isMole ? 'You can write once the timer starts.' : 'Memorise it — you can write once it locks.';
      }
      if (t.stage === 'write') {
        if (t.isMole) msg.textContent = t.incoming || '';
        else {
          msgwrap.classList.add('closed');
          lockTimer = setTimeout(() => { msg.textContent = ''; }, 800); // gone from the page once the shutter is down
        }
        ta.disabled = false; submit.disabled = false;
        ta.placeholder = 'Whisper what you heard…';
        ta.focus({ preventScroll: true });
      }
    },
  };
};

screens.discuss = () => {
  const chat = chatBox();
  const top = h('div'), hist = h('div'), mole = h('div');
  const skipBtn = btn('Start voting now', () => socket.emit('skipToVote'), 'pink');
  const el = h('div', null, top, mole, label('The vine'), hist, label('Discussion'), chat.el, h('div', { class: 'hostOnly' }, skipBtn));
  let built = false;
  return { el, update() {
    top.replaceChildren(h('div', { class: 'meta' }, h('span', null, 'Round ', h('em', null, String(S.round)), ` of ${S.roundsTotal}`), h('span', null, 'Find the Mole · ', clock(S.deadline))));
    if (!built) { hist.replaceChildren(historyView(S.history)); built = true; }
    mole.replaceChildren(S.youAreMole ? moleBanner(S.yourObjective) : '');
    chat.update(S.chat);
    el.querySelector('.hostOnly').classList.toggle('hidden', !isHost());
  } };
};

screens.vote = () => {
  const chat = chatBox();
  const top = h('div'), list = h('div', { class: 'votes' }), status = h('p', { class: 'sub center' });
  const el = h('div', null, top, label('Who is the Mole?'), list, status, label('The vine'), historyView(S.history), label('Discussion'), chat.el);
  return { el, update() {
    top.replaceChildren(h('div', { class: 'meta' }, h('span', null, 'Round ', h('em', null, String(S.round)), ` of ${S.roundsTotal}`), h('span', null, 'Vote · ', clock(S.deadline))));
    const mine = S.vote.yours;
    const opts = S.players.filter(p => p.id !== S.you.id).map(p => ({ id: p.id, name: p.name }));
    if (S.settings.allowSkipVote) opts.push({ id: 'skip', name: 'Skip vote' });
    list.replaceChildren(...opts.map(o => { const b = h('button', { class: 'votebtn' + (mine === o.id ? ' on' : ''), disabled: mine != null, html: grapeSVG(o.id === 'skip' ? '#7d6a8a' : '#ff5cf0') }); b.append(o.name); b.onclick = () => socket.emit('vote', o.id); return b; }));
    status.textContent = mine != null ? `Vote cast. ${S.vote.count} of ${S.vote.needed} have voted.` : `${S.vote.count} of ${S.vote.needed} have voted. Votes are secret until everyone is in.`;
    chat.update(S.chat);
  } };
};

function revealBlock() {
  const r = S.reveal;
  const tallyRows = S.players.map(p => ({ p, n: r.tally[p.id] || 0 })).filter(x => x.n > 0).sort((a, b) => b.n - a.n);
  const skips = r.tally.skip || 0;
  return h('div', null,
    h('div', { class: 'moleBanner' }, h('div', { class: 'sub' }, 'The Mole was'), h('div', { class: 'big' }, r.moleName),
      h('div', { class: 'sub' }, 'Secret objective: ', h('span', { class: 'pinkText' }, r.objective || '—'))),
    label('Votes'),
    h('ul', { class: 'tally' }, tallyRows.length ? tallyRows.map(x => h('li', { class: x.p.id === r.moleId ? 'mole' : '' }, h('span', null, x.p.name), h('span', null, String(x.n)))) : h('li', null, 'No votes')),
    skips ? h('p', { class: 'sub center' }, `${skips} skipped`) : null,
    h('p', { class: 'sub center' }, r.caught ? h('span', { class: 'yes' }, 'The Mole was caught by the majority.') : h('span', { class: 'no' }, 'The Mole slipped past the majority.')));
}

screens.judge = () => {
  const box = h('div');
  return { el: box, update() {
    const r = S.reveal;
    const final = S.history.versions.length ? S.history.versions[S.history.versions.length - 1].text : S.history.original;
    const amJudge = r.judgeId === S.you.id;
    box.replaceChildren(revealBlock(), label('Did the Mole succeed?'),
      h('div', { class: 'card orig' }, h('b', null, 'Original'), S.history.original),
      h('div', { class: 'card', style: 'margin-top:8px' }, h('b', null, 'Final message'), final),
      amJudge
        ? h('div', null, h('p', { class: 'sub center' }, 'You\u2019re the judge. Does the final message satisfy the objective?', h('br'), clock(S.deadline)),
            h('div', { class: 'row' }, btn('Achieved', () => socket.emit('judge', true)), btn('Not achieved', () => socket.emit('judge', false), 'pink')))
        : h('p', { class: 'sub center' }, `${r.judgeName} is judging whether the objective was achieved…`));
  } };
};

function resultsScreen(final) {
  return () => {
    const box = h('div');
    return { el: box, update() {
      const r = S.reveal;
      const p = r.preserved;
      box.replaceChildren(...[
        final ? h('div', { class: 'center', style: 'margin-top:10px' }, h('div', { class: 'big' }, 'Last call'), h('p', { class: 'sub' }, 'Final standings')) : null,
        revealBlock(),
        h('div', { class: 'verdict' },
          h('div', null, 'Objective', h('strong', { class: r.achieved ? 'yes' : 'no' }, r.achieved ? 'Achieved' : 'Failed')),
          h('div', null, 'Details kept', h('strong', { class: p.bonus ? 'yes' : 'no' }, `${p.survived} / ${p.total}`))),
        h('div', { class: 'details' }, p.each.map(d => h('span', { class: d.survived ? 'ok' : '' }, d.label))),
        label(final ? 'Final leaderboard' : 'Leaderboard'), leaderboard(r.deltas),
        miniBoard(),
        isHost() ? (final ? btn('Back to the lobby', () => socket.emit('backToLobby')) : btn('Next round', () => socket.emit('nextRound')))
          : h('p', { class: 'sub center' }, final ? 'Thanks for playing!' : 'Waiting for the host…'),
        label('The vine'), historyView(S.history)].filter(Boolean));
    } };
  };
}
screens.results = resultsScreen(false);
screens.final = resultsScreen(true);

// ---------- render loop ----------
function screenKey() {
  if (!S) return 'home';
  const who = S.debug ? ':' + S.you.id : '';
  if (S.phase === 'transmit') return (S.transmit.isYourTurn ? `turn:${S.round}:${S.transmit.position}` : `wait:${S.round}`) + who;
  return `${S.phase}:${S.round}` + who;
}
const dbgBar = h('div', { class: 'dbgbar hidden' });
app.before(dbgBar);
function renderDebug() {
  const d = S && S.debug && S.phase !== 'lobby' ? S.debug : null;
  dbgBar.classList.toggle('hidden', !d);
  if (!d) return;
  dbgBar.replaceChildren(h('div', { class: 'dbgtitle' }, 'DEBUG · PLAYING AS'),
    h('div', { class: 'dbgchips' }, d.puppets.map(p => h('button', {
      class: 'chip' + (p.id === d.as ? ' on' : '') + (p.needs ? ' needs' : ''),
      onclick: () => socket.emit('debugAs', p.id),
    }, (p.id === d.realId ? 'You' : p.name.replace(/^Bot /, '')) + (p.needs ? ' •' : ''))),
    h('button', { class: 'chip follow' + (d.follow ? ' on' : ''), onclick: () => socket.emit('debugFollow', !d.follow) }, d.follow ? 'Following turn ✓' : 'Follow turn')));
}
function render() {
  renderDebug();
  const key = screenKey();
  hdr.classList.toggle('small', !!S && S.phase !== 'lobby');
  if (key !== cur.key) {
    cur.destroy?.();
    const name = key.split(':')[0];
    const built = screens[name]();
    cur = { key, ...built };
    app.replaceChildren(cur.el);
    window.scrollTo(0, 0);
  }
  cur.update?.();
  cur.tick?.();
}
setInterval(() => {
  cur.tick?.();
  document.querySelectorAll('[data-deadline]').forEach(el => { const d = +el.dataset.deadline; if (d) el.textContent = fmt(secsLeft(d)); });
}, 250);

// ---------- session ----------
function saveSession(code, pid) { localStorage.setItem('gv_session', JSON.stringify({ code, pid })); }
function clearSession() { localStorage.removeItem('gv_session'); }
function loadSession() { try { return JSON.parse(localStorage.getItem('gv_session')); } catch { return null; } }

socket.on('connect', () => { const s = loadSession(); if (s) socket.emit('resume', s); });
socket.on('joined', ({ code, pid }) => { saveSession(code, pid); history.replaceState(null, '', '/'); });
socket.on('resumeFailed', () => { clearSession(); S = null; render(); });
socket.on('kicked', () => { clearSession(); S = null; render(); toast('You were removed from the lobby'); });
socket.on('errorMsg', m => toast(m));
socket.on('state', st => {
  clockOffset = st.serverNow - Date.now();
  st._turnDeadline = st.deadline;
  S = st;
  render();
});

render();
})();
