import { html, render, useState, useEffect, useRef } from 'https://unpkg.com/htm@3.1.1/preact/standalone.module.js';
import { AVATARS, LOGO } from './assets.js';

const socket = io();
const token = localStorage.token ||= Math.random().toString(36).slice(2) + Date.now().toString(36);
const send = (ev, arg) => socket.emit(ev, arg);
const saved = () => JSON.parse(localStorage.session || 'null');
let inGame = false;
// Quitte la salle et revient à l'accueil (le rechargement remet l'état à zéro).
// Quitter = retour à l'accueil sans recharger la page, pour que le rideau joue comme une navigation.
let resetApp = () => {};
const quit = () => { send('leave'); localStorage.session = JSON.stringify({ name: saved()?.name }); resetApp(); };

const LETTERS = [['A', '#FFC93C'], ['B', '#8FD3FF'], ['C', '#FF9ECF'], ['D', '#B5F26D'], ['E', '#C9A6FF']];
const byId = (s, id) => s.players.find((p) => p.id === id);
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;

// Icônes des maquettes (viewBox 24 × 24). « fill » = icône pleine, sinon tracé.
const ICONS = {
  mic: ['<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8"/>'],
  bubble: ['<path d="M4 5h16v11H9l-5 4z"/>'],
  hand: ['<path d="M8 12V6.5a1.5 1.5 0 0 1 3 0V11M11 10V4.5a1.5 1.5 0 0 1 3 0V11M14 10V6a1.5 1.5 0 0 1 3 0v8a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-3l-2-3.5a1.5 1.5 0 0 1 2.4-1.7L8 14"/>'],
  wave: ['<path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4"/>'],
  lock: ['<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'],
  eye: ['<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'],
  hourglass: ['<path d="M6 3h12M6 21h12M7 3c0 5 3 6 5 9-2 3-5 4-5 9M17 3c0 5-3 6-5 9 2 3 5 4 5 9"/>'],
  alert: ['<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/>'],
  check: ['<path d="M4 12.5l5 5L20 6.5"/>', 3],
  x: ['<path d="M6 6l12 12M18 6L6 18"/>', 3],
  star: ['<path d="M12 2l2.9 6.6 7.1.7-5.4 4.7 1.6 7L12 17.3 5.8 21l1.6-7L2 9.3l7.1-.7z"/>', 'fill'],
  crown: ['<path d="M3 19h18l1.5-11-5.5 4L12 4 7 12 1.5 8z"/>', 'fill'],
  trophy: ['<path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 14v4M8 21h8M9 18h6"/>'],
};
const Ic = ({ n, s = 18 }) => {
  const [body, opt] = ICONS[n];
  const fill = opt === 'fill';
  return html`<svg class="ic" aria-hidden="true" width=${s} height=${s} viewBox="0 0 24 24" fill=${fill ? 'currentColor' : 'none'} stroke=${fill ? 'none' : 'currentColor'}
    stroke-width=${fill ? 0 : opt || 2} stroke-linecap="round" stroke-linejoin="round" dangerouslySetInnerHTML=${{ __html: body }}></svg>`;
};
const Av = ({ p, s = 40 }) => html`<svg class="av" aria-hidden="true" width=${s} height=${s} viewBox="0 0 64 64" style="background:${AVATARS[p.avatar].bg}" dangerouslySetInnerHTML=${{ __html: AVATARS[p.avatar].body }}></svg>`;

const KIND = {
  phrase: { icon: 'bubble', label: 'La phrase à dire', show: (t) => `« ${t} »`, vote: 'La phrase', hint: 'Joue avec la voix, le ton ou les gestes.' },
  geste: { icon: 'hand', label: 'Le geste à faire', show: (t) => t, vote: 'Le geste', hint: 'Mime-le sans prononcer un mot.' },
  son: { icon: 'wave', label: 'Le son à faire', show: (t) => t, vote: 'Le son', hint: 'Uniquement avec ta voix, sans vrai mot.' },
};

const Dots = () => html`<div class="dots" aria-hidden="true">${Array.from({ length: 14 }, () => html`<i></i>`)}</div>`;
const Wait = ({ children }) => html`<div class="wait" role="status"><span><${Ic} n="hourglass" s=${28} /></span>${children}</div>`;
// Petit logo centré en haut des écrans de jeu (maquettes).
const MiniLogo = () => html`<div class="minilogo" dangerouslySetInnerHTML=${{ __html: LOGO }}></div>`;
const Head = ({ s, badge }) => html`<div class="head">
  <div class="row"><span class="turn">Tour ${s.turn + 1} / ${s.total}</span>${badge}</div>
  <div class="seg" aria-hidden="true">${Array.from({ length: s.total }, (_, i) => html`<i class=${i <= s.turn ? 'on' : ''}></i>`)}</div></div>`;

// Pastilles « qui a voté ? » (joueurs hors joueur actif).
const Who = ({ s }) => html`<div class="who">${s.players.filter((p) => p.id !== s.activeId && (p.connected || p.voted)).map((p) => html`
  <div class=${p.voted ? 'ok' : ''}><div class="ring"><${Av} p=${p} s=${36} /></div><span>${p.name}</span></div>`)}</div>`;

function Home({ err }) {
  const [name, setName] = useState(saved()?.name || '');
  const [code, setCode] = useState('');
  const enter = (create) => { localStorage.session = JSON.stringify({ name }); send('enter', { name, code, token, create }); };
  const notFound = err === 'Salle introuvable';
  // Sans code saisi, l'erreur vient de la reconnexion auto vers une salle disparue : on ne l'affiche pas.
  const msg = notFound ? (code && `Aucune salle avec le code ${code}. Vérifie auprès de l'hôte !`) : err;
  return html`<main class="screen home">
    <div class="logo"><h1 aria-label="Cabotins" dangerouslySetInnerHTML=${{ __html: LOGO }}></h1>
      <p class="doux" style="font-size:18px">Une phrase. Mille façons de la jouer.</p></div>
    <div class="field" style="margin-top:10px"><label for="pseudo">Ton nom de scène</label>
      <input id="pseudo" class="inp" placeholder="Ton pseudo" maxlength="16" value=${name} onInput=${(e) => setName(e.target.value)} /></div>
    <button class="btn" disabled=${!name.trim()} onClick=${() => enter(true)}>Créer une partie</button>
    <div class="sep"><i></i>ou rejoindre<i></i></div>
    <div class="row" style="align-items:flex-end;gap:12px">
      <div class="field" style="width:150px;flex:none"><label for="code">Code (4 lettres)</label>
        <input id="code" class="inp code ${notFound && code ? 'bad' : ''}" maxlength="4" placeholder="ABCD" autocapitalize="characters" value=${code} onInput=${(e) => setCode(e.target.value.toUpperCase())} /></div>
      <button class="btn sec" style="flex:1;min-height:60px" disabled=${!name.trim() || code.length !== 4} onClick=${() => enter(false)}>Rejoindre</button>
    </div>
    ${msg && html`<div class="alert" role="alert"><span style="color:var(--mauvais);line-height:0"><${Ic} n="alert" s=${28} /></span><span>${msg}</span></div>`}
  </main>`;
}

function Lobby({ s }) {
  const [rounds, setRounds] = useState(2);
  const host = s.me === s.hostId;
  const few = s.players.length < 3;
  return html`<main class="screen lobby">
    <div class="logo-top" dangerouslySetInnerHTML=${{ __html: LOGO }}></div>
    <div class="codebox"><${Dots} /><span class="doux" style="font-size:15px">Code de la salle</span><b aria-label=${s.code.split('').join(' ')}>${s.code}</b><${Dots} /></div>
    <div class="lg"><h2 style="font-size:22px">La troupe (${s.players.length})</h2>${host && few && html`<span class="warn">Il faut au moins 3 joueurs</span>`}</div>
    <ul class="players">${s.players.map((p) => html`<li class=${p.connected ? '' : 'off'}><${Av} p=${p} />${p.name}
      ${p.id === s.me && html`<span class="pill">toi</span>`}${p.id === s.hostId && html`<span class="crown" role="img" aria-label="hôte"><${Ic} n="crown" s=${24} /></span>`}</li>`)}
      ${few && html`<li class="free">En attente d'un comédien…</li>`}</ul>
    <div class="grow">${host ? html`
      <fieldset><legend>Tours par joueur</legend>
        <div class="rounds">${[1, 2, 3, 4, 5].map((n) => html`<button aria-pressed=${rounds === n} onClick=${() => setRounds(n)}>${n}</button>`)}</div></fieldset>
      <button class="btn" disabled=${few} onClick=${() => send('start', rounds)}>Lancer la partie</button>`
      : html`<${Wait}>En attente de l'hôte…<//>`}
      <button class="btn sec small" onClick=${quit}>Quitter</button></div>
  </main>`;
}

function Play({ s }) {
  const active = byId(s, s.activeId);
  if (s.me === s.activeId) {
    const k = KIND[s.card.type];
    return html`<main class="screen">
      <${Head} s=${s} badge=${html`<span class="pill o"><${Ic} n="mic" /> À toi !</span>`} />
      <h1 class="big">En scène, ${active.name} !</h1>
      <div class="phrase"><span style="font-size:16px;font-weight:900"><${Ic} n=${k.icon} /> ${k.label}</span><p>${k.show(s.card.texte)}</p></div>
      <div class="secret"><span class="tag"><${Ic} n="lock" /> TOP SECRET</span><span class="doux" style="font-size:16px">Le contexte à faire deviner</span><p>${s.card.contexte}</p></div>
      <p class="c doux hint" style="font-size:17px">${k.hint}<br />Ne montre pas ton écran !</p>
      <div class="grow sticky"><button class="btn xl" onClick=${() => send('done')}>Terminé</button></div>
    <${MiniLogo} /></main>`;
  }
  return html`<main class="screen"><${Head} s=${s} />
    <div class="center">
      <div class="stage"><span class="halo"></span><span class="halo o"></span><span class="bobber"><${Av} p=${active} s=${168} /></span></div>
      <h1 class="t">C'est au tour de <em>${active.name}…</em></h1>
      <div class="waves" aria-hidden="true">${[28, 48, 64, 40, 72, 52, 34, 58, 30].map((h, i) => html`<i style="height:${h}px;animation-delay:${i * 0.11}s"></i>`)}</div>
      <p style="font-size:22px;line-height:1.35">Lève les yeux, tends l'oreille !<br /><span class="doux">Le vote arrive juste après.</span></p>
    </div>
    <div class="link"><${Ic} n="eye" s=${20} />Regarde ${active.name}, pas ton téléphone</div><${MiniLogo} /></main>`;
}

function Vote({ s }) {
  const active = byId(s, s.activeId);
  const [sel, setSel] = useState(-1);
  // Joueur actif : voit les propositions soumises aux autres (lecture seule), la sienne mise en avant.
  if (s.me === s.activeId) return html`<main class="screen" style="gap:14px"><${Head} s=${s} />
    <div style="display:flex;flex-direction:column;gap:6px">
      <h1 class="t" style="font-size:30px;line-height:1.12">Les autres votent…<br /><span style="color:var(--jaune)">(${s.voted} / ${s.voters})</span></h1>
      <p class="doux" style="font-size:16px">${KIND[s.type].vote} : ${s.type === 'phrase' ? `« ${s.texte} »` : s.texte}</p>
      <p class="doux" style="font-size:16px">Voici leurs propositions. Chut ! Pas un indice.</p></div>
    <div class="answers">${s.options.map((o, i) => html`
      <div class="ans ${o === s.card.contexte ? 'sel' : 'dim'}">
        <span class="l" aria-hidden="true" style="background:${LETTERS[i][1]}">${LETTERS[i][0]}</span><span class="t" style="font-family:inherit;font-size:inherit">${o}</span>
        ${o === s.card.contexte && html`<span class="ck" role="img" aria-label="ton contexte"><${Ic} n="lock" s=${24} /></span>`}</div>`)}</div>
    <div class="grow"><div class="status" role="status"><span class="t">Qui a voté ?</span><${Who} s=${s} /></div></div>
  <${MiniLogo} /></main>`;
  const done = s.myVote !== undefined;
  const cur = done ? s.myVote : sel;
  return html`<main class="screen" style="gap:14px"><${Head} s=${s} />
    <div style="display:flex;flex-direction:column;gap:6px">
      <h1 class="t" style="font-size:30px;line-height:1.12"><span style="color:var(--jaune)">${active.name} a joué.</span><br />Quel était le contexte ?</h1>
      <p class="doux" style="font-size:16px">${KIND[s.type].vote} : ${s.type === 'phrase' ? `« ${s.texte} »` : s.texte}</p></div>
    <div class="answers">${s.options.map((o, i) => html`
      <button class="ans ${cur === i ? 'sel' : ''} ${done ? 'dim' : ''}" aria-pressed=${cur === i} disabled=${done} onClick=${() => setSel(i)}>
        <span class="l" aria-hidden="true" style="background:${LETTERS[i][1]}">${LETTERS[i][0]}</span><span class="t" style="font-family:inherit;font-size:inherit">${o}</span>
        ${cur === i && html`<span class="ck" aria-hidden="true"><${Ic} n="check" s=${28} /></span>`}</button>`)}</div>
    <div class="grow">${done ? html`<div class="status" role="status"><span class="t">Vote enregistré ! ${s.voted} / ${s.voters} ont voté</span><${Who} s=${s} /></div>`
      : html`<button class="btn" disabled=${sel < 0} onClick=${() => send('vote', sel)}>${sel < 0 ? 'Choisis une réponse' : 'Valider mon vote'}</button>`}</div>
  <${MiniLogo} /></main>`;
}

function Result({ s }) {
  const active = byId(s, s.activeId);
  const host = s.me === s.hostId;
  const last = s.turn + 1 >= s.total;
  const n = s.correct.length;
  // Bonne réponse d'abord, puis les fausses pistes dans l'ordre d'origine.
  const order = [s.answer, ...s.options.map((_, i) => i).filter((i) => i !== s.answer)];
  // Points du tour uniquement : le total reste secret jusqu'au podium (tri par gain, pas par score).
  const ranking = [...s.players].sort((a, b) => (s.gains[b.id] || 0) - (s.gains[a.id] || 0));
  return html`<main class="screen" style="gap:12px;padding-top:18px">
    <div class="row"><h1 style="font-size:28px">Résultat</h1><span class="turn">Tour ${s.turn + 1} / ${s.total}</span></div>
    <ul class="res">${order.map((i, k) => {
      const voters = Object.keys(s.votes).filter((id) => s.votes[id] === i).map((id) => byId(s, id));
      const good = i === s.answer;
      return html`<li class=${good ? 'good' : voters.length ? 'bad' : ''} style="animation-delay:${(good ? 0.6 : k * 0.15) + 0.6}s">
        <div class="line"><span class="lt" aria-hidden="true" style="background:${LETTERS[i][1]}">${LETTERS[i][0]}</span><span>${s.options[i]}</span>
          ${good ? html`<span class="tagok"><${Ic} n="check" s=${14} /> Bonne</span>` : voters.length > 0 && html`<span class="ko" role="img" aria-label="mauvaise réponse"><${Ic} n="x" s=${20} /></span>`}</div>
        ${voters.length > 0 && html`<div class="chips">${voters.map((p) => html`<span class="chip"><${Av} p=${p} s=${22} />${p.name}</span>`)}</div>`}</li>`;
    })}</ul>
    <div class="banner" role="status">${n ? html`<${Ic} n="star" s=${22} /> ${plural(n, 'bonne')} réponse${n > 1 ? 's' : ''}, ${active.name} gagne ${plural(n, 'pt')}` : `Personne n'a trouvé… 0 pt pour ${active.name}`}</div>
    <div><h2 class="doux" style="font-size:14px;font-family:inherit;font-weight:700;margin-bottom:6px">Points de ce tour</h2>
      <ol class="rank">${ranking.map((p) => html`<li class=${p.connected ? '' : 'off'}><${Av} p=${p} s=${34} /><span style="max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${p.name}</span>
        <span class=${s.gains[p.id] ? 'g' : 'doux'}>+${s.gains[p.id] || 0}</span></li>`)}</ol></div>
    <div class="grow sticky bas">${host ? html`<button class="btn" style="min-height:60px" onClick=${() => send('next')}>${last ? 'Voir le podium' : 'Tour suivant →'}</button>`
      : html`<${Wait}>En attente de l'hôte…<//>`}</div>
  <${MiniLogo} /></main>`;
}

// Confettis tirés une fois pour toutes (décor).
const CONFETTI = Array.from({ length: 30 }, () => {
  const r = Math.random;
  return `left:${(r() * 94).toFixed()}%;top:${(r() * 30).toFixed()}%;width:${8 + r() * 4}px;height:${8 + r() * 10}px;border-radius:${r() < .3 ? 9 : 2}px;background:${['#3DDC84', '#FF9ECF', '#FFC93C', '#8FD3FF', '#FF8A3D'][Math.floor(r() * 5)]};animation-duration:${(2.3 + r() * 1.6).toFixed(1)}s;animation-delay:${(r() * 2).toFixed(1)}s`;
});

function End({ s }) {
  const ranking = [...s.players].sort((a, b) => b.score - a.score);
  const top = ranking[0].score;
  const names = ranking.filter((p) => p.score === top).map((p) => p.name);
  const winners = names.length > 1 ? `${names.slice(0, -1).join(', ')} et ${names.at(-1)}` : names[0];
  const podium = [[1, 108, ranking[1], null], [0, 148, ranking[0], '#FFC93C'], [2, 82, ranking[2], '#FF8A3D']];
  return html`<main class="screen">
    <div class="confetti" aria-hidden="true">${CONFETTI.map((c) => html`<i style=${c}></i>`)}</div>
    <div class="win"><h1>Bravo ${winners} !</h1><p style="margin-top:8px;font-size:18px"><${Ic} n="trophy" s=${22} /> Oscar de la meilleure interprétation</p></div>
    <ol class="podium">${podium.map(([r, h, p, bg]) => html`<li>
      ${r === 0 && html`<span aria-hidden="true" style="line-height:0;color:var(--jaune)"><${Ic} n="crown" s=${36} /></span>`}
      <${Av} p=${p} s=${r === 0 ? 84 : 66} /><span style="max-width:100%;overflow:hidden;text-overflow:ellipsis">${p.name}</span>
      <div class="bar" style="height:${h}px;background:${bg || AVATARS[p.avatar].bg}"><b>${r + 1}</b>${p.score} pt${p.score > 1 ? 's' : ''}</div></li>`)}</ol>
    <ol class="others" start="4">${ranking.slice(3).map((p, i) => html`<li><span class="r">${i + 4}</span><${Av} p=${p} s=${36} />${p.name}<span class="p">${p.score} pt${p.score > 1 ? 's' : ''}</span></li>`)}</ol>
    <div class="grow"><button class="btn sec" onClick=${quit}>Quitter</button></div>
  <${MiniLogo} /></main>`;
}

const curtain = document.getElementById('curtain');
let curtainTimer;
const setCurtain = (c) => {
  curtain.className = c;
  clearTimeout(curtainTimer);
  if (c === 'out') curtainTimer = setTimeout(() => { curtain.className = ''; }, 650); // une fois ouvert, on le cache complètement
};
const fontsReady = Promise.race([
  Promise.all([document.fonts.load('1em "Lilita One"'), document.fonts.load('900 1em Nunito')]),
  new Promise((r) => setTimeout(r, 4000)), // ne jamais bloquer le jeu si les polices tardent
]);

// Le rideau jaune sert d'écran de chargement : il couvre tout au départ, puis à chaque changement
// d'écran il se ferme, le contenu change quand il est plein, et il se rouvre.
function useCurtain(s, err) {
  const key = s ? s.phase + ':' + s.turn : 'home';
  const latest = useRef(); latest.current = { key, s };
  const [shown, setShown] = useState(null);
  const [ready, setReady] = useState(false);
  const busy = useRef(false);
  useEffect(() => {
    // Avec une salle à rejoindre, on attend sa réponse (2 s max) pour ne pas afficher l'accueil une demi-seconde.
    const need = saved()?.code ? new Promise((r) => setTimeout(r, 2000)) : Promise.resolve();
    Promise.all([fontsReady, need]).then(() => setReady(true));
  }, []);
  const settled = s || err || !saved()?.code;
  useEffect(() => {
    if (!ready || !settled || busy.current) return;
    if (!shown) { setShown(latest.current); setCurtain('out'); return; }
    if (shown.key === key) { setShown({ key, s }); return; }
    busy.current = true;
    setCurtain('in');
    setTimeout(() => { setShown(latest.current); setCurtain('out'); busy.current = false; }, 430);
  }, [ready, settled, key, s]);
  return shown;
}

function App() {
  const [s, setS] = useState(null);
  const [err, setErr] = useState('');
  resetApp = () => { inGame = false; setErr(''); setS(null); };
  useEffect(() => {
    socket.on('state', (v) => { inGame = true; setErr(''); setS(v); });
    socket.on('err', (m) => {
      setErr(m);
      if (!inGame) { const x = saved(); if (x) localStorage.session = JSON.stringify({ name: x.name }); } // plus de reconnexion auto vers une salle disparue
    });
    // Reconnexion auto après rechargement ou coupure réseau.
    const rejoin = () => { const x = saved(); if (x?.code) send('enter', { ...x, token }); };
    socket.on('connect', rejoin);
    if (socket.connected) rejoin(); // la connexion a pu s'établir avant le premier rendu
  }, []);
  useEffect(() => { if (s) localStorage.session = JSON.stringify({ ...saved(), code: s.code }); }, [s?.code]);
  const shown = useCurtain(s, err);
  if (!shown) return null;
  if (!shown.s) return html`<${Home} err=${err} />`;
  const View = { lobby: Lobby, play: Play, vote: Vote, result: Result, end: End }[shown.s.phase];
  return html`${err && html`<div class="alert" role="alert" style="margin:12px">${err}</div>`}<${View} key=${shown.key} s=${shown.s} />`;
}

render(html`<${App} />`, document.getElementById('app'));

