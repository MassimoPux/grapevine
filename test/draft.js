// Timeout with a draft passes the draft on; timeout with an empty box passes static.
process.env.PORT = 3992;
const { server } = require('../server');
const { io } = require('socket.io-client');
const s = io('http://localhost:3992'); const did = new Set(); let turns = 0;
s.on('state', v => {
  if (v.phase === 'transmit' && v.transmit.isYourTurn) {
    const t = v.transmit, k = v.round + t.stage;
    if (t.stage === 'ready' && !did.has(k)) { did.add(k); s.emit('ready'); }
    if (t.stage === 'write' && !did.has(k)) { did.add(k); if (v.round === 1) s.emit('draft', 'half finished whisper'); }
  }
  if (v.phase === 'discuss') {
    const mine = v.history.versions.find(x => x.playerId === v.you.id);
    if (v.round === 1) {
      if (mine.timedOut !== 'draft' || mine.text !== 'half finished whisper') { console.log('FAIL draft', mine); process.exit(1); }
      console.log('ok draft passed on'); s.emit('skipToVote');
    } else {
      if (mine.timedOut !== true || !mine.text.includes('[static]')) { console.log('FAIL static', mine); process.exit(1); }
      console.log('PASS draft/static'); process.exit(0);
    }
  }
  if (v.phase === 'vote' && v.vote.yours == null && !did.has('v' + v.round)) { did.add('v' + v.round); s.emit('vote', v.players.find(p => p.id !== v.you.id).id); }
  if (v.phase === 'judge' && !did.has('j' + v.round)) { did.add('j' + v.round); s.emit('judge', false); }
  if (v.phase === 'results' && !did.has('r' + v.round)) { did.add('r' + v.round); s.emit('nextRound'); }
});
s.on('joined', () => { s.emit('settings', { viewSec: 2, turnSec: 10, voteSec: 10 }); for (let i = 0; i < 4; i++) s.emit('addBot'); setTimeout(() => s.emit('start'), 300); });
server.on('listening', () => s.emit('create', { name: 'Me' }));
setTimeout(() => { console.log('FAIL timeout'); process.exit(1); }, 120000);
