import http from 'node:http';
import fs from 'node:fs';
import express from 'express';
import { Server } from 'socket.io';
import * as engine from './engine.js';

const cards = JSON.parse(fs.readFileSync(new URL('./cards.json', import.meta.url)));
engine.checkCards(cards); // échoue au démarrage si le fichier est mal formé
const app = express();
app.use(express.static('public'));
const io = new Server(http.createServer(app).listen(process.env.PORT || 3000, () => console.log('http://localhost:' + (process.env.PORT || 3000))));

const rooms = new Map(); // code -> { room, socks: Map(playerId -> socket) }
const newCode = () => {
  let c;
  do c = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join('');
  while (rooms.has(c));
  return c;
};
const push = ({ room, socks }) => socks.forEach((s, id) => s.emit('state', engine.view(room, id)));

io.on('connection', (s) => {
  let entry, pid;
  const act = (fn) => (...a) => {
    try { if (entry) { fn(...a); push(entry); } } catch (e) { s.emit('err', e.message); }
  };

  s.on('enter', ({ code, name, token, create }) => {
    try {
      if (typeof token !== 'string' || !token) throw new Error('Token manquant');
      if (create) {
        code = newCode();
        rooms.set(code, { room: engine.createRoom(code), socks: new Map() });
      }
      const e = rooms.get(String(code).toUpperCase());
      if (!e) throw new Error('Salle introuvable');
      engine.join(e.room, token, name);
      e.socks.set(token, s);
      entry = e; pid = token;
      push(e);
    } catch (err) { s.emit('err', err.message); }
  });
  s.on('start', act((rounds) => engine.start(entry.room, pid, rounds, cards)));
  s.on('done', act(() => engine.done(entry.room, pid)));
  s.on('vote', act((i) => engine.vote(entry.room, pid, i)));
  s.on('next', act(() => engine.next(entry.room, pid)));

  s.on('leave', () => {
    if (!entry) return;
    entry.socks.delete(pid);
    engine.leave(entry.room, pid); // en salon : le joueur est retiré ; en partie : il est marqué absent
    push(entry);
    if (!entry.room.players.some((p) => p.connected)) rooms.delete(entry.room.code);
    entry = null;
  });

  s.on('disconnect', () => {
    if (!entry || entry.socks.get(pid) !== s) return; // le joueur s'est déjà reconnecté ailleurs
    entry.socks.delete(pid);
    engine.leave(entry.room, pid);
    push(entry);
    const e = entry;
    // shortcut: salle supprimée 10 min après le départ de tous ; pas de nettoyage plus fin, à revoir si de nombreuses parties
    if (!e.room.players.some((p) => p.connected)) setTimeout(() => { if (!e.room.players.some((p) => p.connected)) rooms.delete(e.room.code); }, 600000);
  });
});
