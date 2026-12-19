import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoom, join, leave, start, done, vote, next, view, checkCards } from './engine.js';

const mk = (type, texte) => ({ type, texte, contextes: ['a', 'b', 'c', 'd', 'e'].map((x) => texte + '-' + x) });
const cards = [mk('phrase', 't1'), mk('geste', 't2'), mk('phrase', 't3')];
const setup = (n = 3) => {
  const r = createRoom('ABCD');
  r.rng = () => 0; // mélange déterministe
  for (let i = 1; i <= n; i++) join(r, 'p' + i, 'J' + i);
  return r;
};
const score = (r) => Object.fromEntries(r.players.map((p) => [p.id, p.score]));

test('lobby: hôte, pseudo unique, minimum de joueurs', () => {
  const r = setup(2);
  assert.equal(r.hostId, 'p1');
  assert.throws(() => join(r, 'x', 'j1'), /déjà pris/);
  assert.throws(() => start(r, 'p1', 1, cards), /au moins/);
  assert.throws(() => start(setup(), 'p2', 1, cards), /impossible/);
});

test('un tour complet : points pour les bons votes et pour l’actif', () => {
  const r = setup();
  start(r, 'p1', 1, cards);
  const [a, b, c] = [r.cur.activeId, ...['p1', 'p2', 'p3'].filter((x) => x !== r.cur.activeId)];
  assert.ok(view(r, a).card && !view(r, b).card);
  assert.throws(() => vote(r, b, 0), /impossible/); // pas encore en phase de vote
  done(r, a);
  assert.equal(view(r, b).answer, undefined); // la réponse reste cachée
  const good = r.cur.answer;
  vote(r, b, good);
  assert.throws(() => vote(r, b, good), /impossible/); // un seul vote
  vote(r, c, (good + 1) % 4);
  assert.equal(r.phase, 'result');
  assert.deepEqual(score(r), { [a]: 1, [b]: 1, [c]: 0 });
  assert.deepEqual(view(r, b).gains, { [a]: 1, [b]: 1, [c]: 0 });
  assert.equal(view(r, 'p3').texte, r.cur.card.texte);
  assert.equal(view(r, 'p3').type, r.cur.card.type);
});

test('fin de partie après X tours par joueur', () => {
  const r = setup();
  start(r, 'p1', 2, cards);
  for (let t = 0; t < 6; t++) {
    const active = r.cur.activeId;
    done(r, active);
    for (const p of r.players) if (p.id !== active) vote(r, p.id, r.cur.answer);
    next(r, 'p1');
  }
  assert.equal(r.phase, 'end');
  assert.equal(r.players.reduce((s, p) => s + p.score, 0), 6 * 4); // 2 bons votes + 2 points actif par tour
});

test('le créateur retrouve le rôle d’hôte après reconnexion', () => {
  const r = setup(4);
  start(r, 'p1', 1, cards);
  leave(r, 'p1');
  assert.equal(r.hostId, 'p2');
  join(r, 'p1', '');
  assert.equal(r.hostId, 'p1');
});

test('avatars distincts', () => {
  const r = setup(5);
  assert.equal(new Set(view(r, 'p1').players.map((p) => p.avatar)).size, 5);
});

test('déconnexions : joueur actif sauté, vote débloqué, hôte réassigné', () => {
  const r = setup(4);
  start(r, 'p1', 1, cards);
  leave(r, 'p1'); // l'actif et l'hôte partent
  assert.equal(r.cur.activeId, 'p2');
  assert.equal(r.hostId, 'p2');
  done(r, 'p2');
  vote(r, 'p3', 0);
  leave(r, 'p4'); // le dernier votant part : le résultat tombe
  assert.equal(r.phase, 'result');
  join(r, 'p1', ''); // reconnexion
  assert.ok(r.players.find((p) => p.id === 'p1').connected);
});

test('le contexte joué est l’un des 5 de la carte, tiré au sort ; les 5 sont proposés', () => {
  const played = new Set(), seen = new Set();
  for (let g = 0; g < 200; g++) {
    const r = setup(3);
    r.rng = Math.random;
    start(r, 'p1', 1, [cards[0]]);
    const { options, answer, card, contexte } = r.cur;
    assert.deepEqual([...options].sort(), [...card.contextes].sort()); // les 5 contextes de la carte
    assert.equal(options[answer], contexte);
    assert.equal(view(r, r.cur.activeId).card.contexte, contexte);
    played.add(contexte);
    options.forEach((o) => seen.add(o));
  }
  assert.equal(played.size, 5); // chacun des 5 contextes peut être joué
  assert.equal(seen.size, 5);
});

test('chaque manche : tous les joueurs jouent une fois, dans un ordre aléatoire indépendant', () => {
  const orders = new Set();
  for (let g = 0; g < 100; g++) {
    const r = setup(4);
    r.rng = Math.random;
    start(r, 'p1', 3, cards);
    for (let k = 0; k < 3; k++) {
      const round = r.order.slice(k * 4, k * 4 + 4);
      assert.deepEqual([...round].sort(), ['p1', 'p2', 'p3', 'p4']);
      orders.add(round.join());
    }
  }
  assert.ok(orders.size > 10); // pas toujours le même ordre
});

test('cards.json invalide refusé', () => {
  const ok = ['1', '2', '3', '4', '5'];
  assert.throws(() => checkCards([{ type: 'chant', texte: 'a', contextes: ok }]), /type/);
  assert.throws(() => checkCards([{ type: 'phrase', texte: '', contextes: ok }]), /texte/);
  assert.throws(() => checkCards([{ type: 'phrase', texte: 'a', contextes: ok.slice(0, 4) }]), /5 contextes/);
  assert.throws(() => checkCards([{ type: 'phrase', texte: 'a', contextes: ['1', '1', '3', '4', '5'] }]), /5 contextes/);
  checkCards(cards);
});
