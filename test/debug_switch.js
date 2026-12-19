process.env.PORT = 3993;
const { server } = require('../server');
const { io } = require('socket.io-client');
const s = io('http://localhost:3993'); let step = 0, bots = [];
s.on('state', v => {
  if (v.phase !== 'transmit' || !v.debug) return;
  const d = v.debug;
  if (step === 0) { step = 1; bots = d.puppets.filter(p => p.id !== d.realId); const notTurn = bots.find(b => !b.needs) || bots[0]; s.emit('debugAs', notTurn.id); s.target = notTurn.id; return; }
  if (step === 1 && d.as === s.target) { if (d.follow) { console.log('FAIL follow still on'); process.exit(1); } step = 2; s.emit('debugAs', d.realId); return; }
  if (step === 2 && d.as === d.realId) { step = 3; s.emit('debugFollow', true); return; }
  if (step === 3 && d.follow) { const turn = d.puppets.find(p => p.needs); if (turn.id === d.as || (turn.id === d.realId && d.as === d.realId)) { console.log('PASS switching'); process.exit(0); } }
});
s.on('joined', () => { s.emit('settings', { debug: true }); for (let i = 0; i < 4; i++) s.emit('addBot'); setTimeout(() => s.emit('start'), 300); });
server.on('listening', () => s.emit('create', { name: 'Me' }));
setTimeout(() => { console.log('FAIL timeout step', step); process.exit(1); }, 15000);
