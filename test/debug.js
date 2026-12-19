// Host plays a whole round alone in debug mode, acting as every bot.
process.env.PORT = 3997;
const { server } = require('../server');
const { io } = require('socket.io-client');
const s = io('http://localhost:3997');
const did = new Set(); let st;
const once = (k, f) => { if (!did.has(k)) { did.add(k); f(); } };
s.on('state', v => {
  st = v;
  if (v.phase === 'lobby') return;
  if (!v.debug) { console.error('FAIL no debug info'); process.exit(1); }
  const d = v.debug;
  if (v.phase === 'transmit') {
    const t = v.transmit;
    if (!t.isYourTurn) { console.error('FAIL view did not follow turn', d.as, t); process.exit(1); }
    const k = v.round + ':' + t.position + ':' + t.stage;
    if (t.stage === 'ready') once(k, () => s.emit('ready'));
    if (t.stage === 'view') once(k, () => { if (t.objectiveOptions) s.emit('objective', t.objectiveOptions[0].id); s.lastSeen = t.incoming; });
    if (t.stage === 'write') once(k, () => s.emit('submit', (t.incoming || s.lastSeen) + ' (as ' + v.you.name + ')'));
  }
  if (v.phase === 'discuss') once('d', () => { s.emit('chat', 'hi from ' + v.you.name); s.emit('skipToVote'); });
  if (v.phase === 'vote') {
    const todo = d.puppets.find(p => p.needs);
    if (todo && todo.id !== d.as) return once('as' + todo.id, () => s.emit('debugAs', todo.id));
    if (todo) once('v' + todo.id, () => s.emit('vote', v.players.find(p => p.id !== v.you.id).id));
  }
  if (v.phase === 'judge') once('j', () => s.emit('judge', true));
  if (v.phase === 'results') {
    v.history.versions.forEach(x => console.log('  ', x.text));
    console.log('chat:', v.chat.map(c => c.name + ': ' + c.text).join(' | '));
    console.log('PASS debug round', v.reveal.moleName, 'achieved', v.reveal.achieved, v.players.map(p => p.name + ' ' + p.score).join(', '));
    process.exit(0);
  }
});
s.on('joined', () => {
  s.emit('settings', { debug: true, viewSec: 2, turnSec: 10 });
  for (let i = 0; i < 4; i++) s.emit('addBot');
  setTimeout(() => s.emit('start'), 300);
});
server.on('listening', () => s.emit('create', { name: 'Me' }));
setTimeout(() => { console.error('FAIL timeout', st && st.phase); process.exit(1); }, 90000);
