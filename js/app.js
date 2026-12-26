import { SUIT_SYMBOL, SUIT_NAME, isRed, label, rankOf, suitOf, teamOf, shuffle } from './cards.js';
import { newTranca, applyTranca, buildMeld, isCanastra, isLimpa, lixoLocked, isStuck, SEQ, nTeams } from './tranca.js';
import { newTruco, applyTruco, canRaise, RAISE_NAME } from './truco.js';
import { connectRoom, probeBroker } from './net.js';

{
// ---------- utilidades
const app = document.getElementById('app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return localStorage.getItem('teuco_' + k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('teuco_' + k, v); } catch { /* sem armazenamento */ } },
};
const rid = (n, abc = 'abcdefghijkmnopqrstuvwxyz23456789') => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => abc[x % abc.length]).join('');
const GAMES = {
  tranca: { name: 'Tranca', desc: 'Canastras com 2 baralhos, em duplas ou mano a mano', icon: '♦' },
  truco: { name: 'Truco', desc: 'Truco paulista com vira e manilha, até 12 pontos', icon: '♣' },
};
const PHRASES = ['Truco, ladrão!', 'Boa jogada!', 'Vamos, parceiro!', 'Kkkkkk', 'Que sorte, hein?', 'Pensa rápido!', 'Já volto', 'Mais uma?'];

const me = { id: store.get('pid') || rid(10), name: store.get('name') || '', joined: Date.now() };
store.set('pid', me.id);

let net = null, room = null, broker = 0, st = null, peers = {}, status = 'connecting';
let sel = [];            // cartas selecionadas (tranca e truco)
let sortBy = store.get('sort') || 'suit';
let waitStart = 0, createdGame = null, waitTimer = null, overlayClosed = null, watching = false;

function toast(text, kind = '') {
  const box = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  if (typeof text === 'string') el.textContent = text; else el.append(...text);
  box.append(el);
  while (box.children.length > 2) box.firstChild.remove();
  setTimeout(() => el.remove(), kind === 'err' ? 3800 : 3000);
}

function modal(html, bind) {
  const m = document.getElementById('modal');
  m.hidden = false;
  m.innerHTML = `<div class="overlay"><div class="sheet stack">${html}</div></div>`;
  const close = () => { m.hidden = true; m.innerHTML = ''; };
  m.querySelector('.overlay').addEventListener('click', e => { if (e.target.classList.contains('overlay')) close(); });
  bind(m, close);
}

function confirmBox(text, yes, onYes) {
  modal(`<h2>${esc(text)}</h2><div class="row"><button class="ghost grow" data-no>Cancelar</button><button class="danger grow" data-yes>${esc(yes)}</button></div>`,
    (m, close) => {
      m.querySelector('[data-no]').onclick = close;
      m.querySelector('[data-yes]').onclick = () => { close(); onYes(); };
    });
}

const cardHTML = (c, cls = '', attrs = '', tag = 'button') => {
  const r = rankOf(c);
  const extra = (r === '2' && st?.g?.kind === 'tranca' ? ' wild' : '') + (st?.g?.kind === 'truco' && r === st.g.manilha ? ' manilha' : '');
  return `<${tag} class="card ${isRed(c) ? 'red' : ''}${extra} ${cls}" data-c="${esc(c)}" ${attrs} aria-label="${esc(label(c))} de ${SUIT_NAME[suitOf(c)]}"><b>${esc(label(c))}</b><i>${SUIT_SYMBOL[suitOf(c)]}</i></${tag}>`;
};
const cardView = (c, cls = '') => cardHTML(c, cls, 'role="img"', 'span');
const backHTML = (cls = '') => `<span class="card back ${cls}"></span>`;

function roomLink() {
  const u = new URL(location.href);
  u.search = `?s=${room}` + (broker ? `&b=${broker}` : '');
  u.hash = '';
  return u.toString();
}

// ---------- início
function boot() {
  const q = new URLSearchParams(location.search);
  const code = (q.get('s') || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
  if (code) enterRoom(code, +q.get('b') || 0);
  else renderHome();
}

function renderHome() {
  document.title = 'Teuco — tranca e truco com os amigos';
  app.innerHTML = `
  <section class="hero">
    <div><h1>Teuco</h1><p>Tranca e truco com os amigos, cada um no seu celular. Crie uma sala e mande o link.</p></div>
    <div class="fan" aria-hidden="true">
      <span class="card red" style="transform:rotate(-18deg)"><b>A</b><i>♥</i></span>
      <span class="card" style="transform:rotate(0deg)"><b>4</b><i>♣</i></span>
      <span class="card red" style="transform:rotate(18deg)"><b>7</b><i>♦</i></span>
    </div>
  </section>
  <div class="stack">
    <div><label for="nm">Seu nome</label><input type="text" id="nm" maxlength="20" autocomplete="nickname" placeholder="Como os amigos te chamam" value="${esc(me.name)}"></div>
    <div><label>Criar sala de</label>
      <div class="games">${Object.entries(GAMES).map(([k, g]) => `
        <button class="game-btn" data-game="${k}"><em>${g.icon}</em><strong>${g.name}</strong><span>${g.desc}</span></button>`).join('')}
      </div>
    </div>
    <div class="panel stack">
      <label for="code">Recebeu um código de sala?</label>
      <div class="row"><input type="text" id="code" class="grow" maxlength="8" autocapitalize="off" placeholder="ex.: k7p2q" style="flex:1"><button class="ghost" id="join">Entrar</button></div>
    </div>
    ${installCard()}
    <p class="muted" style="font-size:14px">Dá para jogar em 2 (mano a mano) ou em 4 (duas duplas). Não precisa instalar nem criar conta.</p>
  </div>`;
  const nm = app.querySelector('#nm');
  nm.addEventListener('input', () => { me.name = nm.value.trim(); store.set('name', me.name); });
  app.querySelectorAll('[data-game]').forEach(b => b.onclick = () => createRoom(b.dataset.game, b));
  const ib = app.querySelector('#install');
  if (ib) ib.onclick = async () => { const e = installEvt; installEvt = null; e.prompt(); try { await e.userChoice; } catch { /* cancelado */ } renderHome(); };
  app.querySelector('#join').onclick = () => {
    const c = app.querySelector('#code').value.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!c) return toast('Digite o código da sala.', 'err');
    if (!me.name) return toast('Digite seu nome primeiro.', 'err');
    history.pushState(null, '', `?s=${c}`);
    enterRoom(c, 0);
  };
}

// ---------- instalar como app
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (!room) renderHome(); });
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function installCard() {
  if (isStandalone()) return '';
  if (installEvt) return `<div class="panel install"><h3>Instale o Teuco no celular</h3><p class="muted">Fica com ícone na tela inicial e abre em tela cheia, como um app.</p><button class="primary" id="install" style="width:100%">Instalar o app</button></div>`;
  if (isIOS()) return `<div class="panel install"><h3>Instale o Teuco no iPhone</h3>
    <ol><li>Abra este site no <b>Safari</b>.</li><li>Toque em <b>Compartilhar</b> (o quadrado com a seta para cima).</li><li>Role e toque em <b>Adicionar à Tela de Início</b>, depois em <b>Adicionar</b>.</li></ol>
    <p class="muted">O ícone do Teuco aparece na tela inicial e abre em tela cheia, como um app.</p></div>`;
  return `<div class="panel install"><h3>Instale o Teuco no celular</h3><p class="muted">No Chrome, toque no menu ⋮ e depois em <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>.</p></div>`;
}

async function createRoom(game, btn) {
  if (!me.name) { toast('Digite seu nome primeiro.', 'err'); app.querySelector('#nm').focus(); return; }
  btn.disabled = true;
  btn.querySelector('span').textContent = 'Criando a sala…';
  const b = await probeBroker();
  const code = rid(5);
  createdGame = game;
  history.pushState(null, '', `?s=${code}` + (b ? `&b=${b}` : ''));
  enterRoom(code, b);
}

function enterRoom(code, b) {
  room = code; broker = b; st = null; peers = {}; sel = []; watching = false;
  const jk = 'j_' + code;
  me.joined = +store.get(jk) || Date.now();
  store.set(jk, me.joined);
  if (!me.name) return renderNameGate();
  app.innerHTML = `<p class="boot">Entrando na sala ${esc(code)}…</p>`;
  net = connectRoom({
    room, broker, me,
    onState: s => { st = s; clearTimeout(waitTimer); render(); },
    onPeers: p => { peers = p; render(); },
    onEvent: onEvent,
    onStatus: s => {
      status = s;
      if (s === 'on' && createdGame && !net.state) {
        net.publish({ phase: 'lobby', game: createdGame, target: 3000 });
        createdGame = null;
      }
      const d = document.querySelector('.top .dot');
      if (d) d.className = 'dot ' + (s === 'on' ? '' : s);
      else render();
    },
  });
  waitStart = Date.now();
  clearTimeout(waitTimer);
  waitTimer = setTimeout(() => { if (!st) render(); }, 6500);
}

function renderNameGate() {
  app.innerHTML = `<section class="hero"><div><h1>Teuco</h1><p>Você foi chamado para jogar na sala <b>${esc(room)}</b>.</p></div></section>
  <div class="stack"><div><label for="nm">Seu nome</label><input type="text" id="nm" maxlength="20" autocomplete="nickname" placeholder="Como os amigos te chamam"></div>
  <button class="primary" id="go" style="width:100%">Entrar na sala</button></div>`;
  const nm = app.querySelector('#nm');
  const go = () => {
    me.name = nm.value.trim();
    if (!me.name) return toast('Digite seu nome.', 'err');
    store.set('name', me.name);
    enterRoom(room, broker);
  };
  app.querySelector('#go').onclick = go;
  nm.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  nm.focus();
}

function onEvent(e) {
  if (!e || typeof e.txt !== 'string') return;
  const b = document.createElement('b'); b.textContent = String(e.name || '').slice(0, 20) + ': ';
  const t = document.createTextNode(e.txt.slice(0, 60));
  toast([b, t], 'chat');
}

// ---------- jogadores
function onlinePeers() {
  const list = Object.values(peers).filter(p => p.on);
  if (!list.some(p => p.id === me.id)) list.push({ id: me.id, name: me.name, joined: me.joined, on: true });
  list.sort((a, b) => a.joined - b.joined || (a.id < b.id ? -1 : 1));
  if (st?.seats) {
    const pos = id => { const i = st.seats.indexOf(id); return i < 0 ? 99 : i; };
    list.sort((a, b) => pos(a.id) - pos(b.id));
  }
  return list;
}
const isOnline = id => id === me.id ? status === 'on' : !!peers[id]?.on;
const mySeat = () => st?.players ? st.players.findIndex(p => p.id === me.id) : -1;
const nameOf = seat => st.players[seat]?.name || '?';

function publish(next) {
  if (!net.connected) { toast('Sem conexão. Tentando reconectar…', 'err'); return false; }
  net.publish(next);
  return true;
}

function act(a) {
  const seat = mySeat();
  const fn = st.g.kind === 'tranca' ? applyTranca : applyTruco;
  try {
    const g = fn(st.g, seat, a);
    if (publish({ ...st, g })) sel = [];
  } catch (e) {
    toast(e.message, 'err');
  }
}

// ---------- tela
function topBar(extra = '') {
  return `<header class="top">
    <button class="ghost small" id="menu" aria-label="Menu">☰</button>
    <span class="code">Sala ${esc(room)}</span>
    <span class="dot ${status === 'on' ? '' : status}" title="conexão"></span>
    <span class="grow"></span>${extra}
    <button class="ghost small" id="chat" aria-label="Mandar recado">💬</button>
  </header>`;
}

function bindTop() {
  app.querySelector('#menu').onclick = openMenu;
  app.querySelector('#chat').onclick = () => modal(`<h2>Mandar recado</h2><div class="phrases">${PHRASES.map((p, i) => `<button data-i="${i}">${esc(p)}</button>`).join('')}</div>`,
    (m, close) => m.querySelectorAll('[data-i]').forEach(b => b.onclick = () => {
      net.emit({ name: me.name, txt: PHRASES[+b.dataset.i] }); close();
    }));
}

function openMenu() {
  const inGame = st?.phase === 'game';
  modal(`<h2>Sala ${esc(room)}</h2>
    <div class="link-box">${esc(roomLink())}</div>
    ${shareRow(GAMES[st?.game]?.name || '')}
    <div><label for="rn">Seu nome</label><input type="text" id="rn" maxlength="20" value="${esc(me.name)}"></div>
    ${inGame ? '<button class="danger" data-end style="width:100%">Encerrar a partida e voltar para a sala</button>' : ''}
    <div class="row"><button class="ghost grow" data-home>Sair da sala</button><button class="primary grow" data-close>Fechar</button></div>`,
  (m, close) => {
    bindShare(m, GAMES[st?.game]?.name || '');
    m.querySelector('[data-close]').onclick = () => {
      const v = m.querySelector('#rn').value.trim();
      if (v && v !== me.name) { me.name = v; store.set('name', v); net.rename(v); }
      close(); render();
    };
    m.querySelector('[data-home]').onclick = () => { close(); net.leave(); net = null; room = null; history.pushState(null, '', location.pathname); renderHome(); };
    const end = m.querySelector('[data-end]');
    if (end) end.onclick = () => { close(); confirmBox('Encerrar a partida para todos?', 'Encerrar', () => publish({ phase: 'lobby', game: st.game, target: st.target, seats: st.seats })); };
  });
}

function shareRow(gameName) {
  const text = `Bora jogar ${gameName}? Entra aqui:`;
  const url = roomLink();
  return `<div class="row share">
    <a class="btn primary grow" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text + ' ' + url)}">WhatsApp</a>
    <a class="btn tg grow" target="_blank" rel="noopener" href="https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}">Telegram</a></div>
    <div class="row share"><button class="ghost grow" data-copy>Copiar link</button>${navigator.share ? '<button class="ghost grow" data-share>Outros apps</button>' : ''}</div>`;
}

function bindShare(root, gameName) {
  root.querySelectorAll('[data-copy]').forEach(b => b.onclick = copyLink);
  root.querySelectorAll('[data-share]').forEach(b => b.onclick = () => {
    navigator.share({ title: 'Teuco', text: `Bora jogar ${gameName}?`, url: roomLink() }).catch(() => {});
  });
}

async function copyLink() {
  try { await navigator.clipboard.writeText(roomLink()); toast('Link copiado!'); }
  catch { toast('Não deu para copiar. Segure o dedo no link para copiar.', 'err'); }
}

function render() {
  if (!room || !net) return;
  if (!st) {
    if (!waitTimerExpired()) { app.innerHTML = `${topBar()}<p class="boot">Procurando a sala…</p>`; bindTop(); return; }
    return renderNoRoom();
  }
  if (st.phase === 'lobby') return renderLobby();
  if (st.phase === 'game' && st.g) {
    if (mySeat() < 0 && !watching) return renderOutsider();
    return st.g.kind === 'tranca' ? renderTranca() : renderTruco();
  }
}
const waitTimerExpired = () => Date.now() - waitStart > 6000;

function renderNoRoom() {
  app.innerHTML = `${topBar()}<div class="stack"><h2>Não achei essa sala</h2>
    <p class="muted">Ela pode ser nova. Escolha o jogo para abrir a sala ${esc(room)} agora:</p>
    <div class="games">${Object.entries(GAMES).map(([k, g]) => `<button class="game-btn" data-game="${k}"><em>${g.icon}</em><strong>${g.name}</strong><span>${g.desc}</span></button>`).join('')}</div></div>`;
  bindTop();
  app.querySelectorAll('[data-game]').forEach(b => b.onclick = () => publish({ phase: 'lobby', game: b.dataset.game, target: 3000 }));
}

function renderLobby() {
  const list = onlinePeers();
  const n = list.length >= 4 ? 4 : list.length >= 2 ? 2 : 0;
  const playing = list.slice(0, n);
  const g = GAMES[st.game] || GAMES.truco;
  document.title = `${g.name} — sala ${room}`;
  const teamsHTML = n === 4 ? `<div class="teams">
      <div class="team"><h3>Dupla 1</h3><p>${esc(playing[0].name)}<br>${esc(playing[2].name)}</p></div>
      <div class="team"><h3>Dupla 2</h3><p>${esc(playing[1].name)}<br>${esc(playing[3].name)}</p></div></div>
      <button class="ghost" id="shuffle" style="width:100%">Sortear as duplas</button>` : '';
  app.innerHTML = `${topBar()}
  <div class="stack">
    <div><h1 style="font-size:44px">${g.name}</h1><p class="muted">${g.desc}</p></div>
    <div class="seg" role="group" aria-label="Jogo">${Object.entries(GAMES).map(([k, x]) => `<button data-g="${k}" aria-pressed="${k === st.game}">${x.name}</button>`).join('')}</div>
    ${st.game === 'tranca' ? `<div><label>Partida até</label><div class="seg" role="group" aria-label="Pontos">${[1500, 3000, 5000].map(t => `<button data-t="${t}" aria-pressed="${t === st.target}">${t} pontos</button>`).join('')}</div></div>` : ''}
    <div class="panel stack">
      <h3>Chame os amigos</h3>
      <div class="link-box">${esc(roomLink())}</div>
      ${shareRow(g.name)}
    </div>
    <div><h3 style="margin-bottom:8px">Na sala (${list.length})</h3>
      <ul class="players">${list.map((p, i) => `<li><span class="dot"></span>${esc(p.name)}${p.id === me.id ? ' (você)' : ''}<span class="tag">${i < n ? 'joga' : 'assiste'}</span></li>`).join('')}</ul></div>
    ${teamsHTML}
    <p class="muted">${list.length < 2 ? 'Esperando mais alguém entrar…' : list.length === 3 ? 'Com 3 pessoas, os 2 primeiros jogam mano a mano. Chegando o quarto, viram duas duplas.' : list.length > 4 ? 'Os 4 primeiros jogam e os outros assistem.' : 'Tudo pronto!'}</p>
  </div>
  <div class="bar"><div class="in"><button class="primary" id="start" ${n ? '' : 'disabled'}>Começar ${n === 4 ? '(duplas)' : n === 2 ? '(mano a mano)' : ''}</button></div></div>`;
  bindTop();
  bindShare(app, g.name);
  app.querySelectorAll('[data-g]').forEach(b => b.onclick = () => publish({ ...st, game: b.dataset.g }));
  app.querySelectorAll('[data-t]').forEach(b => b.onclick = () => publish({ ...st, target: +b.dataset.t }));
  const sh = app.querySelector('#shuffle');
  if (sh) sh.onclick = () => publish({ ...st, seats: shuffle(playing.map(p => p.id)) });
  app.querySelector('#start').onclick = () => {
    const players = playing.map(p => ({ id: p.id, name: p.name }));
    const g0 = st.game === 'tranca' ? newTranca(n, { target: st.target }) : newTruco(n);
    publish({ phase: 'game', game: st.game, target: st.target, seats: players.map(p => p.id), players, g: g0 });
  };
}

function renderOutsider() {
  app.innerHTML = `${topBar()}<div class="stack"><h2>Tem uma partida rolando</h2>
    <p class="muted">Se você é um dos jogadores e abriu o link em outro aparelho ou navegador, toque no seu nome para voltar ao seu lugar.</p>
    <ul class="players">${st.players.map((p, i) => `<li><span class="dot ${isOnline(p.id) ? '' : 'off'}"></span>${esc(p.name)}<button class="small primary" style="margin-left:auto" data-seat="${i}">Sou eu</button></li>`).join('')}</ul>
    <button class="ghost" id="watch" style="width:100%">Só assistir</button></div>`;
  bindTop();
  app.querySelectorAll('[data-seat]').forEach(b => b.onclick = () => {
    const p = st.players[+b.dataset.seat];
    const go = () => { me.id = p.id; store.set('pid', p.id); net.leave(); enterRoom(room, broker); };
    if (isOnline(p.id)) confirmBox(`${p.name} parece estar conectado em outro aparelho. Assumir o lugar mesmo assim?`, 'Assumir', go); else go();
  });
  app.querySelector('#watch').onclick = () => { watching = true; render(); };
}

// rótulos de dupla
function teamLabel(t) {
  const g = st.g, n = g.n;
  const names = st.players.filter((_, i) => teamOf(i, n) === t).map(p => p.name).join(' e ');
  const my = mySeat();
  if (my >= 0 && n === 4) return (teamOf(my, n) === t ? 'Nós' : 'Eles') + ' · ' + names;
  return names;
}
const myTeam = () => { const s = mySeat(); return s < 0 ? 0 : teamOf(s, st.g.n); };
const logHTML = g => `<div class="log">${g.log.slice(-3).map(l => `<div>${l.s >= 0 ? `<b>${esc(nameOf(l.s))}</b> ` : ''}${esc(l.m.replace(/\{T(\d)\}/g, (_, t) => teamLabel(+t)))}</div>`).join('')}</div>`;

// ---------- truco
function renderTruco() {
  const g = st.g, n = g.n, my = mySeat(), viewer = my < 0 ? 0 : my, mt = myTeam();
  document.title = `Truco — sala ${room}`;
  const posName = n === 2 ? ['bottom', 'top'] : ['bottom', 'right', 'top', 'left'];
  const rel = s => posName[(s - viewer + n) % n];
  const lastRound = !g.table.length && g.rounds.length ? g.rounds[g.rounds.length - 1] : null;
  const shownTable = g.table.length ? g.table : lastRound ? lastRound.table : [];
  const winnerTeam = lastRound && lastRound.w !== 't' ? lastRound.w : null;
  const seats = [];
  for (let s = 0; s < n; s++) {
    if (s === my) continue;
    const active = (g.pending && g.pending.responder === s) || (!g.pending && g.phase === 'play' && g.turn === s) || (g.phase === 'onze' && g.decider === s);
    seats.push(`<div class="seat pos-${rel(s)} ${active ? 'turn' : ''}">
      <span class="nm"><span class="dot ${isOnline(st.players[s].id) ? '' : 'off'}"></span> ${esc(nameOf(s))}${g.dealer === s ? ' <span class="dealer">D</span>' : ''}</span>
      <span class="backs">${g.hands[s].map(() => backHTML()).join('')}</span></div>`);
  }
  const played = shownTable.map(x => `<div class="played p-${rel(x.p)} ${lastRound ? 'prev' : ''} ${winnerTeam != null && x.p === lastRound.by ? 'win' : ''}">${x.down ? '<span class="card down"></span>' : cardView(x.c, '')}</div>`).join('');
  const rounds = `<div class="rounds" aria-label="Rodadas">${[0, 1, 2].map(i => { const r = g.rounds[i]; return `<span class="${!r ? '' : r.w === 't' ? 'tie' : r.w === mt ? 'us' : 'them'}"></span>`; }).join('')}</div>`;
  const scoreHTML = `<div class="score">
    <div class="t us"><small>${esc(teamLabel(mt))}</small><strong>${g.scores[mt]}</strong></div>
    <div class="mid">valendo<strong>${g.value}</strong></div>
    <div class="t them" style="text-align:right"><small>${esc(teamLabel(1 - mt))}</small><strong>${g.scores[1 - mt]}</strong></div></div>`;
  const myHand = my >= 0 ? `<div class="myhand">${g.hands[my].map(c => cardHTML(c, sel.includes(c) ? 'sel' : '')).join('')}</div>` : '';
  let partner = '';
  if (my >= 0 && n === 4 && g.phase === 'onze' && g.scores[mt] === 11) {
    const ps = (my + 2) % 4;
    partner = `<div class="partner">Cartas de ${esc(nameOf(ps))}: ${g.hands[ps].map(c => cardView(c, 'mini')).join('')}</div>`;
  }
  // barra de ações
  let bar = '';
  const myTurn = my >= 0 && g.phase === 'play' && !g.pending && g.turn === my;
  if (g.phase === 'onze') {
    if (g.decider === my) bar = `<div class="msg">Mão de onze: jogar vale 3, correr dá 1 ponto para eles.</div><button class="ghost" data-a="onze-no">Correr</button><button class="primary" data-a="onze-yes">Jogar</button>`;
    else bar = `<div class="msg">Mão de onze: ${esc(nameOf(g.decider))} decide se joga.</div>`;
  } else if (g.pending) {
    const pd = g.pending;
    if (pd.responder === my) {
      bar = `<div class="msg">${esc(nameOf(pd.by))} pediu ${RAISE_NAME[pd.value]}!</div>
        <button class="ghost" data-a="run">Correr</button><button class="primary" data-a="accept">Aceitar</button>
        ${pd.value < 12 ? `<button class="truco-btn" data-a="raise">${RAISE_NAME[pd.value + 3]}!</button>` : ''}`;
    } else bar = `<div class="msg">${esc(nameOf(pd.by))} pediu ${RAISE_NAME[pd.value]}! Esperando ${esc(nameOf(pd.responder))} responder…</div>`;
  } else if (g.phase === 'play') {
    if (myTurn) {
      const one = sel.length === 1;
      bar = `<div class="msg">${one ? 'Jogue a carta escolhida' : 'Sua vez: toque numa carta'}</div>
        ${canRaise(g, my) ? `<button class="truco-btn" data-a="truco">${RAISE_NAME[g.value === 1 ? 3 : g.value + 3]}!</button>` : ''}
        ${g.rounds.length ? `<button class="ghost" data-a="down" ${one ? '' : 'disabled'}>Jogar virada</button>` : ''}
        <button class="primary" data-a="play" ${one ? '' : 'disabled'}>Jogar</button>`;
    } else bar = `<div class="msg">Vez de ${esc(nameOf(g.turn))}</div>`;
  } else bar = endBar();
  app.innerHTML = `${topBar()}${scoreHTML}
    <div class="table">${rounds}${seats.join('')}
      <div class="vira">${cardView(g.vira, '')}<span>vira · manilha ${esc(label(g.manilha + 'c'))}</span></div>
      ${played}
    </div>
    ${partner}${myHand}${logHTML(g)}
    <div class="bar"><div class="in">${bar}</div></div>`;
  bindTop();
  app.querySelectorAll('.myhand .card').forEach(b => b.onclick = () => {
    const c = b.dataset.c;
    if (sel[0] === c && myTurn) return act({ t: 'play', card: c });
    sel = [c]; renderTruco();
  });
  const A = { 'onze-yes': { t: 'onze', play: true }, 'onze-no': { t: 'onze', play: false }, run: { t: 'run' }, accept: { t: 'accept' }, raise: { t: 'raise' }, truco: { t: 'truco' } };
  app.querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
    const k = b.dataset.a;
    if (k === 'play') return act({ t: 'play', card: sel[0] });
    if (k === 'down') return act({ t: 'play', card: sel[0], down: true });
    act(A[k]);
  });
  endOverlay();
}

// ---------- tranca
const sortKey = c => {
  const r = rankOf(c), s = 'cdhs'.indexOf(suitOf(c));
  const ri = r === '2' ? 20 : r === '3' ? 21 : SEQ.indexOf(r);
  return sortBy === 'suit' ? (r === '2' || r === '3' ? 100 + ri * 4 + s : s * 30 + ri) : ri * 4 + s;
};

function meldHTML(m, i, tappable) {
  const tag = isCanastra(m) ? (isLimpa(m) ? '<span class="tag limpa">canastra limpa</span>' : '<span class="tag suja">canastra suja</span>') : `<span class="tag">${m.cards.length}</span>`;
  const cards = `<span class="cards">${m.cards.map(c => cardView(c, 'mini')).join('')}</span>${tag}`;
  return tappable ? `<button class="meld ${sel.length ? 'target' : ''}" data-meld="${i}" aria-label="Encaixar no jogo ${i + 1}">${cards}</button>` : `<div class="meld">${cards}</div>`;
}

function renderTranca() {
  const g = st.g, n = g.n, my = mySeat(), mt = myTeam(), T = nTeams(n);
  document.title = `Tranca — sala ${room}`;
  sel = sel.filter(c => my >= 0 && g.hands[my].includes(c));
  const teamBox = t => `<div class="t ${t === mt ? 'us' : 'them'}" ${t !== mt ? 'style="text-align:right"' : ''}><small>${esc(teamLabel(t))}</small><strong>${g.scores[t]}</strong></div>`;
  const scores = `<div class="score">${teamBox(mt)}<div class="mid">até<strong>${g.target}</strong></div>${Array.from({ length: T }, (_, t) => t).filter(t => t !== mt).map(teamBox).join('')}</div>`;
  const opps = [];
  for (let s = 0; s < n; s++) if (s !== my) opps.push(`<div class="opp ${g.turn === s && g.phase !== 'handEnd' && g.phase !== 'gameOver' ? 'turn' : ''}"><span class="dot ${isOnline(st.players[s].id) ? '' : 'off'}"></span>${esc(nameOf(s))}${n === 4 && teamOf(s, n) === mt ? ' (parceiro)' : ''}<span class="n">${g.hands[s].length} cartas</span></div>`);
  const top = g.lixo[g.lixo.length - 1];
  const myTurn = my >= 0 && g.turn === my && (g.phase === 'draw' || g.phase === 'play');
  const pile = `<div class="pile">
    <div class="slot">${g.stock.length ? backHTML() : '<span class="empty-slot"></span>'}<span>Monte · ${g.stock.length}</span></div>
    <div class="slot">${top ? cardView(top, '') : '<span class="empty-slot"></span>'}<span>Lixo · ${g.lixo.length}${lixoLocked(g) ? ' <span class="lock">trancado</span>' : ''}</span></div>
    <div class="slot"><span style="display:flex;gap:4px">${g.mortos.map(() => backHTML('mini')).join('') || '<span class="muted">—</span>'}</span><span>Mortos · ${g.mortos.length}</span></div>
  </div>`;
  const teamMelds = t => {
    const mine = t === mt && my >= 0;
    const r3 = g.red3[t].length ? `<span class="r3">${g.red3[t].map(c => cardView(c, 'mini')).join('')} 3 vermelho</span>` : '';
    const morto = g.mortoTaken[t] ? 'pegou o morto' : 'sem morto';
    return `<div class="melds"><h3>${t === mt ? 'Jogos de vocês' : 'Jogos de ' + esc(teamLabel(t))} <small>${morto}</small> ${r3}</h3>
      ${g.melds[t].map((m, i) => meldHTML(m, i, mine && myTurn)).join('') || '<p class="muted" style="font-size:14px">Nenhum jogo baixado ainda.</p>'}</div>`;
  };
  const hand = my >= 0 ? [...g.hands[my]].sort((a, b) => sortKey(a) - sortKey(b)) : [];
  const handHTML = my >= 0 ? `<div class="hand-head"><h3>Sua mão · ${hand.length}</h3>
      <div class="row">${sel.length ? `<button class="ghost small" id="clear">Limpar (${sel.length})</button>` : ''}<button class="ghost small" id="sort">Ordenar por ${sortBy === 'suit' ? 'número' : 'naipe'}</button></div></div>
    <div class="hand">${hand.map(c => cardHTML(c, (sel.includes(c) ? 'sel ' : '') + (g.drawn === c && g.turn === my ? 'new' : ''))).join('')}</div>` : '';
  let bar = '';
  if (g.phase === 'draw' || g.phase === 'play') {
    if (!myTurn) bar = `<div class="msg">Vez de ${esc(nameOf(g.turn))}</div>`;
    else if (g.phase === 'draw') {
      bar = `<div class="msg">${sel.length ? 'Para pegar o lixo, as cartas escolhidas têm que formar jogo com a de cima.' : 'Sua vez: compre do monte ou pegue o lixo.'}</div>
        <button class="ghost" data-a="lixo" ${g.lixo.length && !lixoLocked(g) ? '' : 'disabled'}>Pegar o lixo</button>
        <button class="primary" data-a="draw">Comprar do monte</button>`;
    } else if (g.mustDiscard) {
      bar = `<div class="msg">Sem canastra não dá para ficar com uma carta só. Seus jogos desta vez voltaram para a mão e você perdeu a jogada: descarte uma carta.</div>
        <button class="primary" data-a="discard" ${sel.length === 1 ? '' : 'disabled'}>Descartar</button>`;
    } else if (isStuck(g, my)) {
      bar = `<div class="msg">Sem canastra você não pode bater com a última carta. Volte o último jogo para a mão (você perde a jogada) e descarte.</div>
        <button class="primary" data-a="rescue">Voltar o jogo para a mão</button>`;
    } else {
      bar = `<div class="msg">${sel.length ? 'Baixe um jogo novo, toque num jogo de vocês para encaixar, ou descarte.' : 'Escolha cartas para baixar ou uma para descartar.'}</div>
        <button class="ghost" data-a="meld" ${buildMeld(sel) ? '' : 'disabled'}>Baixar jogo</button>
        <button class="primary" data-a="discard" ${sel.length === 1 ? '' : 'disabled'}>Descartar</button>`;
    }
  } else bar = endBar();
  const others = Array.from({ length: T }, (_, t) => t).filter(t => t !== mt);
  app.innerHTML = `${topBar(`<span class="pill">Mão ${g.handNo}</span>`)}${scores}
    <div class="opps">${opps.join('')}</div>
    ${others.map(teamMelds).join('')}
    ${pile}
    ${teamMelds(mt)}
    ${handHTML}${logHTML(g)}
    <div class="bar"><div class="in">${bar}</div></div>`;
  bindTop();
  app.querySelectorAll('.hand .card').forEach(b => b.onclick = () => {
    const c = b.dataset.c;
    sel = sel.includes(c) ? sel.filter(x => x !== c) : [...sel, c];
    renderTranca();
  });
  const so = app.querySelector('#sort');
  if (so) so.onclick = () => { sortBy = sortBy === 'suit' ? 'rank' : 'suit'; store.set('sort', sortBy); renderTranca(); };
  const cl = app.querySelector('#clear');
  if (cl) cl.onclick = () => { sel = []; renderTranca(); };
  app.querySelectorAll('[data-meld]').forEach(b => b.onclick = () => {
    const mi = +b.dataset.meld;
    if (g.phase === 'draw') return takeLixo(mi);
    if (!sel.length) return toast('Escolha as cartas da mão e depois toque no jogo.', 'err');
    act({ t: 'add', meld: mi, cards: sel });
  });
  app.querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
    const k = b.dataset.a;
    if (k === 'draw') act({ t: 'draw' });
    if (k === 'lixo') takeLixo(null);
    if (k === 'meld') act({ t: 'meld', cards: sel });
    if (k === 'discard') act({ t: 'discard', card: sel[0] });
    if (k === 'rescue') act({ t: 'rescue' });
  });
  endOverlay();
}

// Pegar o lixo: tenta jogo novo com as cartas escolhidas; senão encaixa num jogo da dupla.
function takeLixo(meldIdx) {
  const g = st.g, my = mySeat(), t = myTeam();
  const tries = [];
  if (meldIdx != null) tries.push({ t: 'lixo', cards: sel, meld: meldIdx });
  else {
    if (sel.length >= 2) tries.push({ t: 'lixo', cards: sel });
    for (let i = 0; i < g.melds[t].length; i++) tries.push({ t: 'lixo', cards: sel, meld: i });
  }
  if (!tries.length) return toast('Escolha 2 cartas da mão que formem jogo com a carta de cima do lixo.', 'err');
  let firstErr = null;
  for (const a of tries) {
    try { applyTranca(g, my, a); return act(a); } catch (e) { firstErr ||= e; }
  }
  toast(firstErr.message, 'err');
}

// ---------- fim de mão / partida
const endKey = () => `${st.g.handNo}-${st.g.phase}-${st.v}`;
function endBar() {
  return `<button class="ghost" data-endview>Ver placar</button>${st.g.phase === 'gameOver' ? '' : '<button class="primary" data-endnext>Próxima mão</button>'}`;
}

function endOverlay() {
  const g = st.g;
  const vb = app.querySelector('[data-endview]');
  if (vb) vb.onclick = () => { overlayClosed = null; endOverlay(); };
  const nb = app.querySelector('[data-endnext]');
  if (nb) nb.onclick = () => act({ t: 'next' });
  const m0 = document.getElementById('modal');
  if (g.phase !== 'handEnd' && g.phase !== 'gameOver') {
    if (m0.querySelector('[data-endsheet]')) { m0.hidden = true; m0.innerHTML = ''; }
    return;
  }
  const key = endKey();
  if (overlayClosed === key || m0.querySelector(`[data-endsheet="${key}"]`)) return;
  const mt = myTeam(), T = g.kind === 'tranca' ? nTeams(g.n) : 2;
  const order = [mt, ...Array.from({ length: T }, (_, t) => t).filter(t => t !== mt)];
  const head = `<tr><th></th>${order.map(t => `<th>${esc(teamLabel(t))}</th>`).join('')}</tr>`;
  let body = '';
  if (g.kind === 'truco') {
    const r = g.result || {};
    body = `<p class="big-result">${r.team == null ? 'Ninguém marcou' : `${esc(teamLabel(r.team))} +${r.points}`}</p>
      <p class="muted">${r.why === 'rodadas' ? 'Ganhou nas rodadas.' : esc(r.why || '')}</p>
      <table>${head}
      <tr class="tot"><td>Placar</td>${order.map(t => `<td>${g.scores[t]}</td>`).join('')}</tr>
      <tr><td>Partidas ganhas</td>${order.map(t => `<td>${g.wins[t]}</td>`).join('')}</tr></table>`;
  } else {
    const rows = [['Cartas na mesa', 'mesa'], ['Canastras', 'canastras'], ['3 vermelhos', 'tres'], ['Batida', 'batida'], ['Cartas na mão', 'mao'], ['Morto', 'morto']];
    body = `<p class="big-result">${g.batida != null ? `${esc(nameOf(g.batida))} bateu!` : 'Acabou o monte'}</p>
      <table>${head}
      ${rows.map(([l, k]) => `<tr><td>${l}</td>${order.map(t => `<td>${g.last[t][k]}</td>`).join('')}</tr>`).join('')}
      <tr class="tot"><td>Nesta mão</td>${order.map(t => `<td>${g.last[t].total}</td>`).join('')}</tr>
      <tr class="tot"><td>Placar</td>${order.map(t => `<td>${g.scores[t]}</td>`).join('')}</tr></table>`;
  }
  const over = g.phase === 'gameOver';
  const title = over ? (mySeat() >= 0 && g.winner === mt ? 'Vocês venceram!' : `Vitória de ${esc(teamLabel(g.winner))}`) : 'Fim da mão';
  modal(`<h2 data-endsheet="${key}">${title}</h2>${body}
    <div class="row">${over ? '<button class="ghost grow" data-lobby>Voltar para a sala</button><button class="primary grow" data-restart>Jogar de novo</button>'
      : '<button class="ghost grow" data-look>Ver a mesa</button><button class="primary grow" data-next>Próxima mão</button>'}</div>`, (m, close) => {
    const hide = () => { overlayClosed = key; close(); };
    m.querySelector('.overlay').addEventListener('click', e => { if (e.target.classList.contains('overlay')) overlayClosed = key; });
    const on = (sel, fn) => { const b = m.querySelector(sel); if (b) b.onclick = fn; };
    on('[data-next]', () => { close(); act({ t: 'next' }); });
    on('[data-look]', hide);
    on('[data-restart]', () => { close(); act({ t: 'restart' }); });
    on('[data-lobby]', () => { close(); publish({ phase: 'lobby', game: st.game, target: st.target, seats: st.seats }); });
  });
}

addEventListener('popstate', () => { if (net) { net.leave(); net = null; } room = null; boot(); });
boot();
}
