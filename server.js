// Through The Grapevine — game server
// All game state lives here. Each player only ever receives their own personalised view.

const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { wordDiff, staticify, detailSurvival, containsAny } = require('./lib/text');
const { meetsNeeds } = require('./lib/needs');

const PORT = process.env.PORT || 3000;
const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (_, res) => res.send('ok'));
const server = http.createServer(app);
const io = new Server(server);

// ---------- content ----------
function loadJSON(file) { return JSON.parse(fs.readFileSync(path.join(__dirname, 'data', file), 'utf8')); }
let MESSAGES = loadJSON('messages.json').messages;
let OBJECTIVES = loadJSON('objectives.json').objectives;
const CATEGORIES = [...new Set(MESSAGES.map(m => m.category))];

// ---------- helpers ----------
const rooms = new Map();
const rand = a => a[Math.floor(Math.random() * a.length)];
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [a[i], a[k]] = [a[k], a[i]]; } return a; };
const id = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const clampInt = (v, lo, hi, d) => { v = parseInt(v, 10); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
const BOT_NAMES = ['Merlot', 'Shiraz', 'Riesling', 'Malbec', 'Pinot', 'Gamay', 'Syrah', 'Tempranillo', 'Muscat', 'Grenache'];

function newCode() {
  let c;
  do { c = String(Math.floor(1000 + Math.random() * 9000)); } while (rooms.has(c));
  return c;
}

function defaultSettings() {
  return {
    rounds: 0,            // 0 = one round per player, so everyone is the Mole once
    readySec: 30,         // time to press "I'm ready" before it counts as a timeout
    viewSec: 5,           // how long innocent players see the incoming message
    turnSec: 20,          // writing time, starts once the message locks
    discussSec: 180,
    voteSec: 30,
    judgeSec: 60,
    allowSkipVote: true,
    preservePct: 75,      // innocents get +1 if this % of original details survive
    categories: CATEGORIES.slice(),
    difficulty: 'any',
    minPlayers: 5,
    debug: false,         // host controls every bot by hand
  };
}

function humans(room) { return [...room.players.values()].filter(p => !p.isBot); }
function playerList(room) { return [...room.players.values()].sort((a, b) => a.joinedAt - b.joinedAt); }

// ---------- timers ----------
function setPhaseTimer(room, ms, fn) {
  clearTimeout(room.timer);
  room.deadline = Date.now() + ms;
  room.timer = setTimeout(() => { room.timer = null; fn(); }, ms);
}
function clearPhaseTimer(room) { clearTimeout(room.timer); room.timer = null; room.deadline = null; }
function later(room, ms, fn) { const t = setTimeout(() => { room.botTimers.delete(t); fn(); }, ms); room.botTimers.add(t); }

// ---------- views ----------
function viewFor(room, pid) {
  const me = room.players.get(pid);
  const r = room.roundState;
  const v = {
    code: room.code,
    you: me ? { id: me.id, name: me.name } : null,
    hostId: room.hostId,
    phase: room.phase,
    round: room.round,
    roundsTotal: room.roundsTotal,
    settings: room.settings,
    categories: CATEGORIES,
    serverNow: Date.now(),
    players: playerList(room).map(p => ({ id: p.id, name: p.name, connected: p.connected, isBot: p.isBot, score: p.score,
      // mini-game bests are hidden during transmission so score changes can't reveal whose turn it is
      miniBest: room.phase === 'transmit' ? undefined : p.miniBest })),
  };
  if (!r) return v;

  const isMole = r.moleId === pid;
  if (room.phase === 'transmit') {
    const pos = r.order.indexOf(pid);
    const isTurn = r.order[r.turnIndex] === pid;
    v.transmit = {
      position: pos + 1,
      total: r.order.length,
      submitted: pos >= 0 && pos < r.turnIndex,
      isYourTurn: isTurn,
      isMole,
    };
    if (isTurn) {
      v.transmit.stage = r.stage;
      v.deadline = r.stage === 'view' ? null : room.deadline; // writing timer only starts once the message locks
      v.viewEndsAt = r.stage === 'view' ? room.deadline : null;
      // Innocents only receive the message during the viewing window. The Mole keeps it for the whole turn.
      if (r.stage === 'view' || (isMole && r.stage === 'write')) v.transmit.incoming = r.incoming;
      if (isMole && r.stage !== 'ready') {
        v.transmit.objectiveOptions = r.objectiveOptions.map(o => ({ id: o.id, text: o.text }));
        v.transmit.objectiveId = r.objective ? r.objective.id : null;
      }
    }
    if (isMole && !isTurn && r.objective) v.transmit.objective = r.objective.text;
    return v;
  }

  // After transmission, the history is public.
  v.history = {
    original: r.message.text,
    versions: r.submissions.map(s => ({ playerId: s.playerId, name: room.players.get(s.playerId)?.name || '?', text: s.text, timedOut: s.timedOut, diff: s.diff })),
  };
  v.chat = room.chat;
  v.deadline = room.deadline;
  if (isMole) v.youAreMole = true, v.yourObjective = r.objective?.text;

  if (room.phase === 'vote') {
    v.vote = { yours: r.votes[pid] ?? null, count: Object.keys(r.votes).length, needed: voters(room).length };
  }
  if (room.phase === 'judge' || room.phase === 'results' || room.phase === 'final') {
    v.reveal = {
      moleId: r.moleId,
      moleName: room.players.get(r.moleId)?.name,
      objective: r.objective?.text,
      votes: r.votes,
      tally: r.tally,
      caught: r.caught,
      judgeId: r.judgeId,
      judgeName: room.players.get(r.judgeId)?.name,
      achieved: r.achieved,
      preserved: r.preserved,
      deltas: r.deltas,
    };
  }
  return v;
}

function actorId(room, pid) {
  if (room.settings.debug && pid === room.hostId && room.debugAs && room.players.get(room.debugAs)?.isBot) return room.debugAs;
  return pid;
}

function needsAction(room, pid) {
  const r = room.roundState;
  if (!r) return false;
  if (room.phase === 'transmit') return r.order[r.turnIndex] === pid;
  if (room.phase === 'vote') return r.votes[pid] === undefined;
  if (room.phase === 'judge') return r.judgeId === pid;
  return false;
}

function broadcast(room) {
  for (const p of room.players.values()) {
    if (p.isBot || !p.socketId) continue;
    const as = actorId(room, p.id);
    const v = viewFor(room, as);
    if (room.settings.debug && p.id === room.hostId) {
      v.debug = {
        realId: p.id,
        as,
        follow: room.debugFollow !== false,
        puppets: playerList(room).filter(x => x.id === p.id || x.isBot).map(x => ({ id: x.id, name: x.name, needs: needsAction(room, x.id) })),
      };
    }
    io.to(p.socketId).emit('state', v);
  }
}

// ---------- round flow ----------
function startGame(room) {
  for (const p of room.players.values()) { p.score = 0; p.moleCount = 0; }
  room.round = 0;
  room.roundsTotal = room.settings.rounds > 0 ? room.settings.rounds : room.players.size;
  room.used = room.used || new Set();
  room.chat = [];
  startRound(room);
}

function pickMessage(room) {
  const s = room.settings;
  let pool = MESSAGES.filter(m => s.categories.includes(m.category) && (s.difficulty === 'any' || m.difficulty === s.difficulty));
  if (!pool.length) pool = MESSAGES;
  let fresh = pool.filter(m => !room.used.has(m.id));
  if (!fresh.length) { pool.forEach(m => room.used.delete(m.id)); fresh = pool; }
  const m = rand(fresh);
  room.used.add(m.id);
  return m;
}

function pickMole(room) {
  const ps = [...room.players.values()];
  const min = Math.min(...ps.map(p => p.moleCount));
  const p = rand(ps.filter(p => p.moleCount === min));
  p.moleCount++;
  return p.id;
}

function startRound(room) {
  room.round++;
  room.chat = [];
  const message = pickMessage(room);
  room.roundState = {
    message,
    order: shuffle([...room.players.keys()]),
    moleId: pickMole(room),
    turnIndex: 0,
    stage: 'ready',
    incoming: message.text,
    submissions: [],
    objectiveOptions: [],
    objective: null,
    votes: {},
  };
  room.phase = 'transmit';
  startTurn(room);
}

function currentPlayer(room) { return room.players.get(room.roundState.order[room.roundState.turnIndex]); }

function startTurn(room) {
  const r = room.roundState;
  if (r.turnIndex >= r.order.length) return endTransmission(room);
  const p = currentPlayer(room);
  r.stage = 'ready';
  r.draft = '';
  if (!p) { r.turnIndex++; return startTurn(room); } // player removed mid-round
  if (p.id === r.moleId) {
    // Best: fits the message and isn't already done. Top up with ones that at least fit, then anything.
    const pool = OBJECTIVES.filter(o => !o.hardOnly || room.settings.difficulty === 'hard');
    const fits = pool.filter(o => meetsNeeds(o, r.incoming));
    const best = shuffle(fits.filter(o => !containsAny(r.incoming, o.skipIf)));
    const rest = shuffle(fits.filter(o => !best.includes(o)));
    const any = shuffle(pool.filter(o => !fits.includes(o)));
    r.objectiveOptions = [...best, ...rest, ...any].slice(0, 3);
  }
  if (room.settings.debug && room.debugFollow !== false) room.debugAs = p.isBot ? p.id : null; // follow the turn unless switched manually
  setPhaseTimer(room, room.settings.readySec * 1000, () => timeoutTurn(room));
  broadcast(room);
  if (p.isBot && !room.settings.debug) later(room, 700 + Math.random() * 800, () => playerReady(room, p.id));
}

function playerReady(room, pid) {
  const r = room.roundState;
  if (room.phase !== 'transmit' || r.stage !== 'ready' || r.order[r.turnIndex] !== pid) return;
  r.stage = 'view';
  setPhaseTimer(room, room.settings.viewSec * 1000, () => {
    r.stage = 'write';
    setPhaseTimer(room, room.settings.turnSec * 1000, () => timeoutTurn(room));
    broadcast(room);
    const p = room.players.get(pid);
    if (p?.isBot && !room.settings.debug) later(room, 1500 + Math.random() * 2500, () => submitTurn(room, pid, botRewrite(r.incoming)));
  });
  broadcast(room);
  const p = room.players.get(pid);
  if (p?.isBot && !room.settings.debug && pid === r.moleId) later(room, 500, () => chooseObjective(room, pid, r.objectiveOptions[0]?.id));
}

function chooseObjective(room, pid, oid) {
  const r = room.roundState;
  if (room.phase !== 'transmit' || r.moleId !== pid || r.order[r.turnIndex] !== pid || r.stage === 'ready') return;
  const o = r.objectiveOptions.find(x => x.id === oid);
  if (o) { r.objective = o; broadcast(room); }
}

function recordSubmission(room, pid, text, timedOut) {
  const r = room.roundState;
  if (pid === r.moleId && !r.objective) r.objective = r.objectiveOptions[0] || null;
  const prev = r.incoming;
  // timedOut: false | 'draft' (ran out of time, unfinished text passed on) | true (empty box, static)
  r.submissions.push({ playerId: pid, text, timedOut, diff: wordDiff(prev, text) });
  r.incoming = text;
  r.turnIndex++;
  startTurn(room);
}

function submitTurn(room, pid, text) {
  const r = room.roundState;
  if (room.phase !== 'transmit' || r.stage !== 'write' || r.order[r.turnIndex] !== pid) return;
  text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 600);
  if (!text) return;
  recordSubmission(room, pid, text, false);
}

function timeoutTurn(room) {
  const r = room.roundState;
  if (room.phase !== 'transmit') return;
  // Out of time: pass on whatever they'd typed. Only an empty box becomes static.
  const draft = r.stage === 'write' ? (r.draft || '').replace(/\s+/g, ' ').trim().slice(0, 600) : '';
  if (draft) recordSubmission(room, r.order[r.turnIndex], draft, 'draft');
  else recordSubmission(room, r.order[r.turnIndex], staticify(r.incoming), true);
}

function updateDraft(room, pid, text) {
  const r = room.roundState;
  if (room.phase !== 'transmit' || r.stage !== 'write' || r.order[r.turnIndex] !== pid) return;
  r.draft = String(text || '').slice(0, 600);
}

function endTransmission(room) {
  room.phase = 'discuss';
  setPhaseTimer(room, room.settings.discussSec * 1000, () => startVote(room));
  broadcast(room);
}

function voters(room) { return [...room.players.values()].filter(p => p.connected || p.isBot); }

function startVote(room) {
  if (room.phase !== 'discuss') return;
  room.phase = 'vote';
  room.roundState.votes = {};
  setPhaseTimer(room, room.settings.voteSec * 1000, () => endVote(room));
  broadcast(room);
  for (const p of room.players.values()) {
    if (!p.isBot || room.settings.debug) continue;
    const others = [...room.players.keys()].filter(x => x !== p.id);
    later(room, 500 + Math.random() * 2000, () => castVote(room, p.id, rand(others)));
  }
}

function castVote(room, pid, target) {
  const r = room.roundState;
  if (room.phase !== 'vote' || r.votes[pid] !== undefined) return;
  if (target === 'skip') { if (!room.settings.allowSkipVote) return; }
  else if (target === pid || !room.players.has(target)) return;
  r.votes[pid] = target;
  const need = voters(room).map(p => p.id);
  if (need.every(x => r.votes[x] !== undefined)) endVote(room);
  else broadcast(room);
}

function endVote(room) {
  if (room.phase !== 'vote') return;
  const r = room.roundState;
  const tally = {};
  for (const [voter, t] of Object.entries(r.votes)) { if (voter !== r.moleId) tally[t] = (tally[t] || 0) + 1; }
  r.tally = tally;
  const innocents = room.players.size - 1;
  r.caught = (tally[r.moleId] || 0) > innocents / 2; // caught only by a strict majority of innocent players
  // The host always judges the objective, even when the host is the Mole.
  // If the host has left, a connected player judges so the round doesn't stall.
  let judge = room.hostId;
  if (!room.players.get(judge)?.connected) {
    const hum = humans(room).filter(p => p.connected);
    judge = (hum.length ? rand(hum) : rand([...room.players.values()])).id;
  }
  r.judgeId = judge;
  room.debugAs = null; // the host judges as themselves
  room.phase = 'judge';
  setPhaseTimer(room, room.settings.judgeSec * 1000, () => judgeObjective(room, judge, false));
  broadcast(room);
  if (room.players.get(judge)?.isBot) later(room, 1500, () => judgeObjective(room, judge, Math.random() < 0.5));
}

function judgeObjective(room, pid, achieved) {
  const r = room.roundState;
  if (room.phase !== 'judge' || pid !== r.judgeId) return;
  r.achieved = !!achieved;
  const final = r.submissions.length ? r.submissions[r.submissions.length - 1].text : r.message.text;
  const pres = detailSurvival(r.message.details, final);
  const preservedOK = pres.total > 0 && pres.survived / pres.total >= room.settings.preservePct / 100;
  r.preserved = { ...pres, bonus: preservedOK };
  const deltas = {};
  for (const p of room.players.values()) {
    let d = 0;
    if (p.id === r.moleId) {
      if (r.achieved) d += 3;
      if (!r.caught) d += 2;
    } else {
      const v = r.votes[p.id];
      if (v === r.moleId) d += 2;
      else if (v && v !== 'skip') d -= 1;
      if (preservedOK) d += 1;
    }
    p.score += d;
    deltas[p.id] = d;
  }
  r.deltas = deltas;
  room.phase = room.round >= room.roundsTotal ? 'final' : 'results';
  clearPhaseTimer(room);
  broadcast(room);
}

function nextRound(room) {
  if (room.phase !== 'results') return;
  startRound(room);
}

function backToLobby(room) {
  clearPhaseTimer(room);
  for (const t of room.botTimers) clearTimeout(t);
  room.botTimers.clear();
  room.phase = 'lobby';
  room.roundState = null;
  room.round = 0;
  for (const p of room.players.values()) p.score = 0;
  // drop players who left
  for (const p of [...room.players.values()]) if (!p.isBot && !p.connected) room.players.delete(p.id);
  broadcast(room);
}

// ---------- bots ----------
const SWAPS = { green: 'grey', coat: 'jacket', jacket: 'coat', big: 'large', small: 'little', ran: 'hurried', walked: 'went', red: 'crimson', old: 'elderly', quickly: 'fast', man: 'guy', woman: 'lady', hotel: 'inn', car: 'taxi' };
function botRewrite(text) {
  let w = (text || '').split(/\s+/).filter(Boolean);
  if (!w.length) return 'something happened';
  const roll = Math.random();
  if (roll < 0.35 && w.length > 4) w.splice(Math.floor(Math.random() * w.length), 1);
  else if (roll < 0.75) {
    const i = w.findIndex(x => SWAPS[x.toLowerCase().replace(/[^a-z]/g, '')]);
    if (i >= 0) w[i] = SWAPS[w[i].toLowerCase().replace(/[^a-z]/g, '')];
  }
  return w.join(' ').replace(/\[static\]\s?/g, Math.random() < 0.5 ? '' : 'something ');
}

// ---------- room management ----------
function makePlayer(name, isBot = false) {
  return { id: id(), name, isBot, connected: isBot, socketId: null, score: 0, moleCount: 0, miniBest: 0, joinedAt: Date.now() + Math.random() };
}
function uniqueName(room, name) {
  name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Guest';
  const taken = new Set([...room.players.values()].map(p => p.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  let n = 2; while (taken.has(`${name} ${n}`.toLowerCase())) n++;
  return `${name} ${n}`;
}

function removePlayer(room, pid) {
  room.players.delete(pid);
  if (room.hostId === pid) {
    const next = humans(room).find(p => p.connected) || humans(room)[0];
    room.hostId = next ? next.id : null;
  }
  if (!humans(room).length) return destroyRoom(room);
  broadcast(room);
}

function destroyRoom(room) {
  clearPhaseTimer(room);
  for (const t of room.botTimers) clearTimeout(t);
  clearTimeout(room.cleanup);
  rooms.delete(room.code);
}

function scheduleCleanup(room) {
  clearTimeout(room.cleanup);
  if (humans(room).some(p => p.connected)) return;
  room.cleanup = setTimeout(() => destroyRoom(room), 10 * 60 * 1000);
}

// ---------- sockets ----------
io.on('connection', socket => {
  let room = null, me = null;

  const bind = (r, p) => {
    room = r; me = p;
    p.socketId = socket.id; p.connected = true;
    clearTimeout(p.hostTransfer);
    clearTimeout(room.cleanup);
    socket.join(room.code);
    socket.emit('joined', { code: room.code, pid: p.id });
    broadcast(room);
  };
  const isHost = () => room && me && room.hostId === me.id;

  socket.on('create', ({ name }) => {
    if (room) return;
    const r = { code: newCode(), players: new Map(), hostId: null, phase: 'lobby', settings: defaultSettings(), round: 0, roundsTotal: 0, chat: [], botTimers: new Set(), used: new Set() };
    const p = makePlayer(uniqueName(r, name));
    r.players.set(p.id, p); r.hostId = p.id;
    rooms.set(r.code, r);
    bind(r, p);
  });

  socket.on('join', ({ code, name }) => {
    if (room) return;
    const r = rooms.get(String(code || '').trim());
    if (!r) return socket.emit('errorMsg', 'No lobby with that code.');
    if (r.phase !== 'lobby') return socket.emit('errorMsg', 'That game has already started.');
    if (r.players.size >= 12) return socket.emit('errorMsg', 'That lobby is full.');
    const p = makePlayer(uniqueName(r, name));
    r.players.set(p.id, p);
    bind(r, p);
  });

  socket.on('resume', ({ code, pid }) => {
    if (room) return;
    const r = rooms.get(String(code || ''));
    const p = r && r.players.get(pid);
    if (!p || p.isBot) return socket.emit('resumeFailed');
    bind(r, p);
  });

  socket.on('leave', () => {
    if (!room || !me) return;
    const r = room, pid = me.id;
    socket.leave(r.code);
    room = null; me = null;
    if (r.phase === 'lobby') removePlayer(r, pid);
    else { const p = r.players.get(pid); if (p) { p.connected = false; p.socketId = null; } broadcast(r); scheduleCleanup(r); }
  });

  socket.on('settings', s => {
    if (!isHost() || room.phase !== 'lobby' || !s) return;
    const cur = room.settings;
    cur.rounds = clampInt(s.rounds, 0, 20, cur.rounds);
    cur.readySec = clampInt(s.readySec, 10, 120, cur.readySec);
    cur.viewSec = clampInt(s.viewSec, 2, 30, cur.viewSec);
    cur.turnSec = clampInt(s.turnSec, 10, 180, cur.turnSec);
    cur.discussSec = clampInt(s.discussSec, 30, 600, cur.discussSec);
    cur.voteSec = clampInt(s.voteSec, 10, 120, cur.voteSec);
    cur.preservePct = clampInt(s.preservePct, 0, 100, cur.preservePct);
    cur.minPlayers = clampInt(s.minPlayers, 3, 12, cur.minPlayers);
    if (typeof s.allowSkipVote === 'boolean') cur.allowSkipVote = s.allowSkipVote;
    if (typeof s.debug === 'boolean') cur.debug = s.debug;
    if (Array.isArray(s.categories)) { const c = s.categories.filter(x => CATEGORIES.includes(x)); if (c.length) cur.categories = c; }
    if (['any', 'easy', 'medium', 'hard'].includes(s.difficulty)) cur.difficulty = s.difficulty;
    broadcast(room);
  });

  socket.on('addBot', () => {
    if (!isHost() || room.phase !== 'lobby' || room.players.size >= 12) return;
    const used = new Set([...room.players.values()].map(p => p.name));
    const name = BOT_NAMES.find(n => !used.has('Bot ' + n)) || 'Bot';
    const b = makePlayer(uniqueName(room, 'Bot ' + name), true);
    room.players.set(b.id, b);
    broadcast(room);
  });

  socket.on('kick', pid => {
    if (!isHost() || room.phase !== 'lobby' || pid === me.id) return;
    const p = room.players.get(pid);
    if (!p) return;
    if (p.socketId) io.to(p.socketId).emit('kicked');
    removePlayer(room, pid);
  });

  socket.on('start', () => {
    if (!isHost() || room.phase !== 'lobby') return;
    if (room.players.size < room.settings.minPlayers) return socket.emit('errorMsg', `Need at least ${room.settings.minPlayers} players.`);
    startGame(room);
  });

  const actor = () => actorId(room, me.id);
  socket.on('ready', () => { if (room && me) playerReady(room, actor()); });
  socket.on('objective', oid => { if (room && me) chooseObjective(room, actor(), oid); });
  socket.on('submit', text => { if (room && me) submitTurn(room, actor(), text); });
  socket.on('draft', text => { if (room && me) updateDraft(room, actor(), text); });

  socket.on('chat', text => {
    if (!room || !me || !['discuss', 'vote', 'judge', 'results', 'final'].includes(room.phase)) return;
    text = String(text || '').trim().slice(0, 200);
    if (!text) return;
    const who = room.players.get(actor()) || me;
    room.chat.push({ id: id(), pid: who.id, name: who.name, text });
    if (room.chat.length > 150) room.chat.shift();
    broadcast(room);
  });

  socket.on('skipToVote', () => { if (isHost()) startVote(room); });
  socket.on('vote', t => { if (room && me) castVote(room, actor(), t); });
  socket.on('miniScore', n => {
    if (!room || !me) return;
    n = clampInt(n, 0, 500, 0);
    if (n <= me.miniBest) return;
    me.miniBest = n;
    if (room.phase !== 'transmit') broadcast(room);
  });
  socket.on('debugAs', pid => {
    if (!isHost() || !room.settings.debug) return;
    const p = room.players.get(pid);
    room.debugAs = p && p.isBot ? p.id : null;
    room.debugFollow = false; // a manual switch stops auto-following the turn
    broadcast(room);
  });
  socket.on('debugFollow', on => {
    if (!isHost() || !room.settings.debug) return;
    room.debugFollow = !!on;
    const r = room.roundState;
    if (on && room.phase === 'transmit' && r) { const cur = room.players.get(r.order[r.turnIndex]); room.debugAs = cur && cur.isBot ? cur.id : null; }
    broadcast(room);
  });
  socket.on('judge', achieved => { if (room && me) judgeObjective(room, me.id, achieved); });
  socket.on('nextRound', () => { if (isHost()) nextRound(room); });
  socket.on('backToLobby', () => { if (isHost() && room.phase === 'final') backToLobby(room); });

  socket.on('disconnect', () => {
    if (!room || !me) return;
    const r = room, p = me;
    if (p.socketId !== socket.id) return;
    p.connected = false; p.socketId = null;
    if (r.phase === 'vote') {
      const need = voters(r).map(x => x.id);
      if (need.length && need.every(x => r.roundState.votes[x] !== undefined)) endVote(r);
    }
    // hand host to someone else if the host stays away for 20s
    if (r.hostId === p.id) {
      p.hostTransfer = setTimeout(() => {
        if (p.connected) return;
        const next = humans(r).find(x => x.connected);
        if (next) { r.hostId = next.id; broadcast(r); }
      }, 20000);
    }
    broadcast(r);
    scheduleCleanup(r);
  });
});

server.listen(PORT, () => console.log(`Through The Grapevine listening on :${PORT}`));
module.exports = { server };
