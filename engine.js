// Moteur de jeu pur : aucune dépendance réseau. Les fonctions modifient `room` et lèvent une Error en cas d'action invalide.
export const MIN_PLAYERS = 3;
// Nombre d'avatars dessinés (public/assets.js) : chaque joueur reçoit un numéro distinct à l'arrivée.
export const AVATAR_COUNT = 12;

const shuffle = (a, rng = Math.random) => {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export const TYPES = ['phrase', 'geste', 'son'];

// Une carte = { type, texte, contextes: [5 contextes différents] }.
// À chaque tour, l'un des 5 est tiré au sort comme contexte à jouer ; les 5 sont proposés au vote, mélangés.
export function checkCards(cards) {
  if (!Array.isArray(cards)) throw new Error('cards.json doit être une liste');
  cards.forEach((c, i) => {
    if (!TYPES.includes(c.type)) throw new Error(`Carte ${i} : type « ${c.type} » invalide (${TYPES.join(', ')})`);
    if (!c.texte?.trim()) throw new Error(`Carte ${i} : texte requis`);
    if (!Array.isArray(c.contextes) || c.contextes.length !== 5 || c.contextes.some((x) => !x?.trim()) || new Set(c.contextes).size !== 5)
      throw new Error(`Carte ${i} : il faut exactement 5 contextes non vides et différents`);
  });
}

export const createRoom = (code) => ({
  code, phase: 'lobby', players: [], hostId: null,
  rounds: 0, turn: 0, cards: [], cur: null, rng: Math.random,
});

const total = (r) => r.rounds * r.players.length;
const voters = (r) => r.players.filter((p) => p.connected && p.id !== r.cur.activeId);
const fixHost = (r) => {
  if (!r.players.some((p) => p.id === r.hostId && p.connected)) r.hostId = r.players.find((p) => p.connected)?.id ?? r.hostId;
};

export function join(room, id, name) {
  const known = room.players.find((p) => p.id === id);
  if (known) { known.connected = true; if (id === room.creatorId) room.hostId = id; fixHost(room); return; }
  if (room.phase !== 'lobby') throw new Error('Partie déjà commencée');
  name = String(name ?? '').trim().slice(0, 16);
  if (!name) throw new Error('Pseudo requis');
  if (room.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) throw new Error('Pseudo déjà pris');
  if (room.players.length >= AVATAR_COUNT) throw new Error('Salle pleine');
  const avatar = Array.from({ length: AVATAR_COUNT }, (_, i) => i).find((i) => !room.players.some((p) => p.avatar === i));
  room.players.push({ id, name, score: 0, connected: true, avatar });
  room.creatorId ??= id;
  if (id === room.creatorId) room.hostId = id; // le créateur retrouve son rôle d'hôte s'il revient (rechargement de page)
  room.hostId ??= id;
}

export function leave(room, id) {
  if (room.phase === 'lobby') room.players = room.players.filter((p) => p.id !== id);
  else { const p = room.players.find((p) => p.id === id); if (p) p.connected = false; }
  fixHost(room);
  check(room);
}

export function start(room, id, rounds, cards) {
  if (id !== room.hostId || room.phase !== 'lobby') throw new Error('Action impossible');
  if (room.players.length < MIN_PLAYERS) throw new Error(`Il faut au moins ${MIN_PLAYERS} joueurs`);
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 10) throw new Error('Nombre de tours invalide');
  room.rounds = rounds;
  checkCards(cards);
  room.cards = shuffle(cards, room.rng).slice(0, total(room));
  // Ordre de passage : chaque manche mélange les joueurs indépendamment (chacun joue une fois par manche).
  room.order = Array.from({ length: rounds }, () => shuffle(room.players.map((p) => p.id), room.rng)).flat();
  room.turn = 0;
  beginTurn(room);
}

// Passe au tour courant ; saute les joueurs actifs déconnectés ; termine si plus de tours.
function beginTurn(room) {
  while (room.turn < total(room) && !room.players.find((p) => p.id === room.order[room.turn]).connected) room.turn++;
  if (room.turn >= total(room)) { room.phase = 'end'; room.cur = null; return; }
  const card = room.cards[room.turn % room.cards.length]; // shortcut: les cartes se répètent si le paquet est trop court
  const contexte = card.contextes[Math.floor(room.rng() * card.contextes.length)]; // contexte joué à ce tour
  const options = shuffle(card.contextes, room.rng);
  room.cur = {
    activeId: room.order[room.turn],
    card, contexte, options, answer: options.indexOf(contexte), votes: {}, correct: [], gains: {},
  };
  room.phase = 'play';
}

export function done(room, id) {
  if (room.phase !== 'play' || id !== room.cur.activeId) throw new Error('Action impossible');
  room.phase = 'vote';
  check(room);
}

export function vote(room, id, i) {
  if (room.phase !== 'vote' || id === room.cur.activeId || id in room.cur.votes) throw new Error('Action impossible');
  if (!room.players.some((p) => p.id === id)) throw new Error('Joueur inconnu');
  if (!Number.isInteger(i) || i < 0 || i >= room.cur.options.length) throw new Error('Choix invalide');
  room.cur.votes[id] = i;
  check(room);
}

export function next(room, id) {
  if (id !== room.hostId || room.phase !== 'result') throw new Error('Action impossible');
  room.turn++;
  beginTurn(room);
}

// Applique les transitions automatiques après tout changement (vote complet, déconnexion).
function check(room) {
  if (room.phase === 'play' && !room.players.find((p) => p.id === room.cur.activeId).connected) {
    room.turn++;
    beginTurn(room);
  } else if (room.phase === 'vote' && voters(room).every((p) => p.id in room.cur.votes)) {
    const { cur } = room;
    cur.correct = Object.keys(cur.votes).filter((id) => cur.votes[id] === cur.answer);
    for (const p of room.players) {
      const g = (cur.correct.includes(p.id) ? 1 : 0) + (p.id === cur.activeId ? cur.correct.length : 0);
      p.score += g;
      cur.gains[p.id] = g;
    }
    room.phase = 'result';
  }
}

// Vue envoyée à un joueur : ne révèle la bonne réponse qu'au résultat.
export function view(room, id) {
  const { cur, phase } = room;
  const v = {
    code: room.code, phase, me: id, hostId: room.hostId, rounds: room.rounds,
    turn: room.turn, total: total(room),
    players: room.players.map((p) => ({ id: p.id, name: p.name, score: p.score, connected: p.connected, avatar: p.avatar, voted: !!cur && p.id in cur.votes })),
  };
  if (cur && phase !== 'end') {
    v.activeId = cur.activeId;
    if (id === cur.activeId) v.card = { type: cur.card.type, texte: cur.card.texte, contexte: cur.contexte };
    if (phase !== 'play') { v.texte = cur.card.texte; v.type = cur.card.type; v.options = cur.options; v.voted = Object.keys(cur.votes).length; v.voters = voters(room).length; v.myVote = cur.votes[id]; }
    if (phase === 'result') { v.answer = cur.answer; v.votes = cur.votes; v.correct = cur.correct; v.gains = cur.gains; }
  }
  return v;
}
