const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static('public'));

const rooms = {};
function mk(name, max, theme) {
  rooms[name] = { max, theme, seats: Array(max).fill(null), members: new Map() };
}
mk('Rose Pavilion', 8, 'rose');
mk('Night City', 8, 'night');
mk('Desert Camp', 6, 'desert');
mk('Ocean', 6, 'ocean');

const summary = () => Object.entries(rooms).map(([name, r]) => ({
  name, max: r.max, theme: r.theme,
  mics: r.seats.filter(Boolean).length, online: r.members.size
}));

function freeSeat(s) {
  const r = rooms[s.data.room]; if (!r) return;
  const i = r.seats.findIndex(x => x && x.id === s.id);
  if (i >= 0) r.seats[i] = null;
}
function leave(s) {
  const room = s.data.room;
  if (!room || !rooms[room]) return;
  const r = rooms[room];
  freeSeat(s);
  r.members.delete(s.id);
  s.leave(room);
  io.to(room).emit('peer-left', s.id);
  io.to(room).emit('seats', r.seats);
  io.to(room).emit('online', r.members.size);
  s.data = {};
  io.emit('rooms', summary());
}

io.on('connection', s => {
  s.data = {};
  s.emit('rooms', summary());

  s.on('create-room', ({ name, max, theme }, cb) => {
    name = String(name || '').trim().slice(0, 30);
    if (!name) return cb({ error: 'Please enter a room name' });
    if (rooms[name]) return cb({ error: 'A room with this name already exists' });
    max = Number(max) === 6 ? 6 : 8;
    if (!['rose', 'night', 'desert', 'ocean'].includes(theme)) theme = 'rose';
    mk(name, max, theme);
    io.emit('rooms', summary());
    cb({ ok: true });
  });

  s.on('join-room', ({ room, name }, cb) => {
    const r = rooms[room];
    if (!r) return cb({ error: 'Room not found' });
    leave(s);
    name = String(name || 'guest').slice(0, 20);
    r.members.set(s.id, name);
    s.data = { room, name };
    s.join(room);
    cb({ ok: true, me: s.id, max: r.max, theme: r.theme, seats: r.seats, online: r.members.size });
    s.to(room).emit('member-joined', s.id);
    io.to(room).emit('seats', r.seats);
    io.to(room).emit('online', r.members.size);
    io.emit('rooms', summary());
  });

  s.on('leave-room', () => leave(s));

  s.on('take-seat', (i, cb) => {
    const r = rooms[s.data.room];
    if (!r) return cb({ error: 'You are not in a room' });
    if (!Number.isInteger(i) || i < 0 || i >= r.max) return cb({ error: 'Invalid seat' });
    if (r.seats[i] && r.seats[i].id !== s.id) return cb({ error: 'This seat is already taken' });
    freeSeat(s);
    r.seats[i] = { id: s.id, name: s.data.name };
    io.to(s.data.room).emit('seats', r.seats);
    io.emit('rooms', summary());
    const others = [...r.members.keys()].filter(id => id !== s.id);
    cb({ ok: true, others });
  });

  s.on('leave-seat', () => {
    const r = rooms[s.data.room]; if (!r) return;
    freeSeat(s);
    io.to(s.data.room).emit('seats', r.seats);
    io.emit('rooms', summary());
  });

  s.on('chat', text => {
    if (!s.data.room) return;
    io.to(s.data.room).emit('chat', { name: s.data.name, text: String(text).slice(0, 300) });
  });

  s.on('signal', ({ to, data }) => io.to(to).emit('signal', { from: s.id, data }));
  s.on('disconnect', () => leave(s));
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => console.log('http://localhost:' + PORT));
