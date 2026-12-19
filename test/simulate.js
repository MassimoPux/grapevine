// Plays a full game with 2 scripted humans + 3 bots and checks that nobody
// receives message text they shouldn't during transmission.
process.env.PORT = process.env.PORT || 3999;
const { server } = require('../server');
const { io } = require('socket.io-client');
const URL = `http://localhost:${process.env.PORT}`;
const fail = m => { console.error('FAIL:', m); process.exit(1); };
let leaks = 0, finished = false;

function human(name, onJoined) {
  const s = io(URL, { forceNew: true });
  const me = { s, name, last: null, did: {} };
  s.on('joined', j => { me.pid = j.pid; me.code = j.code; onJoined && onJoined(me); });
  s.on('errorMsg', m => console.log(name, 'error:', m));
  s.on('state', st => {
    me.last = st;
    const json = JSON.stringify(st);
    if (st.phase === 'transmit') {
      const t = st.transmit;
      const allowed = t.isYourTurn && (t.stage === 'view' || (t.isMole && t.stage === 'write'));
      if (!allowed && (json.includes('"incoming"') || json.includes('history'))) { leaks++; console.error(name, 'LEAK', t); }
      if (!t.isYourTurn && st.deadline) { leaks++; console.error(name, 'timing leak'); }
      const key = `${st.round}:${t.stage}:${t.isYourTurn}`;
      if (t.isYourTurn && !me.did[key]) {
        me.did[key] = 1;
        if (t.stage === 'ready') setTimeout(() => s.emit('ready'), 100);
        if (t.stage === 'view') { me.seen = t.incoming; if (t.objectiveOptions) s.emit('objective', t.objectiveOptions[1].id); }
        if (t.stage === 'write') setTimeout(() => s.emit('submit', (me.seen || '') + ' indeed'), 200);
      }
    }
    if (st.phase === 'discuss' && !me.did['d' + st.round]) { me.did['d' + st.round] = 1; s.emit('chat', 'it was not me'); if (st.hostId === me.pid) setTimeout(() => s.emit('skipToVote'), 300); }
    if (st.phase === 'vote' && st.vote.yours == null && !me.did['v' + st.round]) { me.did['v' + st.round] = 1; const o = st.players.find(p => p.id !== me.pid); s.emit('vote', o.id); }
    if (st.phase === 'judge' && st.reveal.judgeId === me.pid && !me.did['j' + st.round]) { me.did['j' + st.round] = 1; s.emit('judge', true); }
    if (st.phase === 'results' && st.hostId === me.pid && !me.did['r' + st.round]) {
      me.did['r' + st.round] = 1;
      console.log(`Round ${st.round}: mole=${st.reveal.moleName} caught=${st.reveal.caught} achieved=${st.reveal.achieved} kept=${st.reveal.preserved.survived}/${st.reveal.preserved.total}`);
      st.history.versions.forEach(v => console.log('   ', v.name.padEnd(12), v.timedOut ? '(timeout)' : '', v.text));
      setTimeout(() => s.emit('nextRound'), 200);
    }
    if (st.phase === 'final' && !finished && st.hostId === me.pid) {
      finished = true;
      console.log(`Round ${st.round}: mole=${st.reveal.moleName} objective="${st.reveal.objective}" achieved=${st.reveal.achieved}`);
      console.log('Final:', st.players.map(p => `${p.name} ${p.score}`).join(', '));
      if (leaks) fail(leaks + ' leaks');
      console.log('PASS — no leaks');
      process.exit(0);
    }
  });
  return me;
}

server.on('listening', () => {
  human('Host', host => {
    host.s.emit('settings', { viewSec: 2, turnSec: 10, readySec: 10, discussSec: 30, voteSec: 10, rounds: 3 });
    for (let i = 0; i < 3; i++) host.s.emit('addBot');
    human('Guest', () => setTimeout(() => host.s.emit('start'), 300)).s.emit('join', { code: host.code, name: 'Guest' });
  }).s.emit('create', { name: 'Host' });
});
setTimeout(() => fail('timed out'), 240000);
