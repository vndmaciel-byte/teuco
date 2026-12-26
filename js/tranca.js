// Regras da tranca (2 baralhos, 2 é curinga, 3 vermelho vale 100, 3 preto tranca o lixo).
import { makeDeck, shuffle, clone, rankOf, isRed, teamOf } from './cards.js';

const ALL_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
export const SEQ = ['4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
const HAND_SIZE = 11;

const isWild = c => rankOf(c) === '2';
const isThree = c => rankOf(c) === '3';
const isRed3 = c => isThree(c) && isRed(c);
export const cardValue = c => (isWild(c) ? 20 : 10);
export const nTeams = n => (n === 4 ? 2 : n);

function fail(msg) { throw new Error(msg); }

// Monta um jogo (sequência do mesmo naipe ou trinca) a partir de cartas; null se inválido.
export function buildMeld(cards) {
  if (cards.some(isThree)) return null;
  const wild = cards.filter(isWild);
  const nat = cards.filter(c => !isWild(c));
  if (wild.length > 1 || nat.length < 2 || cards.length < 3) return null;
  const r0 = rankOf(nat[0]);
  if (nat.every(c => rankOf(c) === r0)) {
    return { kind: 'set', rank: r0, cards: [...nat, ...wild] };
  }
  const suit = nat[0][1];
  if (!nat.every(c => c[1] === suit)) return null;
  const idx = nat.map(c => SEQ.indexOf(rankOf(c))).sort((a, b) => a - b);
  for (let i = 1; i < idx.length; i++) if (idx[i] === idx[i - 1]) return null;
  const lo = idx[0], hi = idx[idx.length - 1];
  const span = hi - lo + 1;
  const gaps = span - nat.length;
  if (gaps > wild.length) return null;
  const extra = wild.length - gaps;
  if (span + extra > SEQ.length) return null;
  const byIdx = {};
  for (const c of nat) byIdx[SEQ.indexOf(rankOf(c))] = c;
  const out = [];
  let w = wild.slice();
  const bottom = extra && hi === SEQ.length - 1;
  if (bottom) out.push(w.shift());
  for (let i = lo; i <= hi; i++) out.push(byIdx[i] ?? w.shift());
  if (w.length) out.push(w.shift());
  return { kind: 'seq', suit, cards: out };
}

export const isCanastra = m => m.cards.length >= 7;
export const isLimpa = m => !m.cards.some(isWild);

export function newTranca(n, opts = {}, rnd = Math.random) {
  const s = {
    kind: 'tranca', n, target: opts.target || 3000,
    scores: Array(nTeams(n)).fill(0), handNo: 0, dealer: n - 1, log: [],
  };
  return deal(s, rnd);
}

function deal(prev, rnd) {
  const s = clone(prev);
  const T = nTeams(s.n);
  s.handNo += 1;
  s.dealer = (s.dealer + 1) % s.n;
  let deck = shuffle(makeDeck(ALL_RANKS, 2), rnd);
  s.hands = [];
  for (let p = 0; p < s.n; p++) s.hands.push(deck.splice(0, HAND_SIZE));
  s.mortos = [deck.splice(0, HAND_SIZE), deck.splice(0, HAND_SIZE)];
  s.stock = deck;
  s.lixo = [];
  s.melds = Array.from({ length: T }, () => []);
  s.red3 = Array.from({ length: T }, () => []);
  s.mortoTaken = Array(T).fill(false);
  s.batida = null;
  s.last = null;
  s.turn = (s.dealer + 1) % s.n;
  s.phase = 'draw';
  s.log = [{ s: -1, m: `Mão ${s.handNo} começou` }];
  for (let p = 0; p < s.n; p++) pullRed3(s, p);
  markTurn(s);
  return s;
}

// Tira os 3 vermelhos da mão do jogador e repõe do monte.
function pullRed3(s, p) {
  const team = teamOf(p, s.n);
  let found = true;
  while (found) {
    found = false;
    for (const c of s.hands[p].filter(isRed3)) {
      s.hands[p].splice(s.hands[p].indexOf(c), 1);
      s.red3[team].push(c);
      s.log.push({ s: p, m: 'baixou um 3 vermelho' });
      if (s.stock.length) s.hands[p].push(s.stock.pop());
      found = true;
    }
  }
}

function takeFromHand(s, p, cards) {
  const hand = s.hands[p];
  for (const c of cards) {
    const i = hand.indexOf(c);
    if (i < 0) fail('Essa carta não está na sua mão.');
    hand.splice(i, 1);
  }
}

export const teamHasCanastra = (s, team) => s.melds[team].some(isCanastra);
const mortoAvailable = (s, team) => !s.mortoTaken[team] && s.mortos.length > 0;

function takeMorto(s, p) {
  const team = teamOf(p, s.n);
  s.mortoTaken[team] = true;
  s.hands[p] = s.mortos.shift();
  s.log.push({ s: p, m: 'pegou o morto' });
  pullRed3(s, p);
  s.turnBase = clone(s.melds[team]);
}

// Mão vazia depois de baixar: pega o morto, bate ou é jogada inválida.
function checkEmpty(s, p, afterDiscard) {
  if (s.hands[p].length) return false;
  const team = teamOf(p, s.n);
  if (mortoAvailable(s, team)) { takeMorto(s, p); return false; }
  if (teamHasCanastra(s, team)) { s.batida = p; s.log.push({ s: p, m: 'bateu!' }); endHand(s); return true; }
  fail(afterDiscard ? 'Você precisa de pelo menos uma canastra para bater.'
    : 'Você precisa de uma canastra para bater. Guarde uma carta para descartar.');
}

export function handScore(s) {
  const T = nTeams(s.n);
  const res = [];
  for (let t = 0; t < T; t++) {
    const melds = s.melds[t];
    const mesa = melds.reduce((a, m) => a + m.cards.reduce((b, c) => b + cardValue(c), 0), 0);
    const canastras = melds.reduce((a, m) => a + (isCanastra(m) ? (isLimpa(m) ? 200 : 100) : 0), 0);
    const tres = s.red3[t].length * (teamHasCanastra(s, t) ? 100 : -100);
    const batida = s.batida != null && teamOf(s.batida, s.n) === t ? 100 : 0;
    let mao = 0;
    for (let p = 0; p < s.n; p++) if (teamOf(p, s.n) === t) mao -= s.hands[p].reduce((a, c) => a + cardValue(c), 0);
    const morto = s.mortoTaken[t] ? 0 : -100;
    res.push({ mesa, canastras, tres, batida, mao, morto, total: mesa + canastras + tres + batida + mao + morto });
  }
  return res;
}

function endHand(s) {
  const sc = handScore(s);
  sc.forEach((r, t) => { s.scores[t] += r.total; });
  s.last = sc;
  const best = Math.max(...s.scores);
  const leaders = s.scores.filter(x => x === best).length;
  s.phase = best >= s.target && leaders === 1 ? 'gameOver' : 'handEnd';
  if (s.phase === 'gameOver') s.winner = s.scores.indexOf(best);
}

// Guarda como estavam os jogos da dupla no começo da vez, para poder voltar tudo para a mão.
function markTurn(s) {
  s.turnBase = clone(s.melds[teamOf(s.turn, s.n)]);
  s.mustDiscard = false;
}

// Regra da mesa: sem canastra (e sem morto) não dá para ficar com 1 carta só, porque ela não
// poderia ser descartada. Se acontecer, tudo o que o jogador baixou nesta vez volta para a mão
// e ele perde a jogada: só pode descartar. Exceção: a carta que sobra completa uma canastra.
function guardLastCard(s, p) {
  if (s.phase !== 'play' || s.hands[p].length !== 1) return;
  const team = teamOf(p, s.n);
  if (mortoAvailable(s, team) || teamHasCanastra(s, team)) return;
  const c = s.hands[p][0];
  if (s.melds[team].some(m => { const nm = buildMeld([...m.cards, c]); return nm && isCanastra(nm); })) return;
  returnTurnMelds(s, p);
}

function returnTurnMelds(s, p) {
  const team = teamOf(p, s.n);
  const base = s.turnBase || [];
  const before = base.flatMap(m => m.cards);
  const back = s.melds[team].flatMap(m => m.cards).filter(c => {
    const i = before.indexOf(c);
    if (i >= 0) { before.splice(i, 1); return false; }
    return true;
  });
  s.melds[team] = clone(base);
  s.hands[p].push(...back);
  s.mustDiscard = true;
  s.log.push({ s: p, m: 'ficaria com uma carta sem canastra: os jogos voltaram para a mão e ele perdeu a jogada' });
}

function addToMeld(s, team, mi, cards) {
  const m = s.melds[team][mi];
  if (!m) fail('Escolha um jogo da sua dupla.');
  const nm = buildMeld([...m.cards, ...cards]);
  if (!nm) fail('Essas cartas não encaixam nesse jogo.');
  s.melds[team][mi] = nm;
}

// Mesa travada (partidas de antes da correção): 1 carta, sem canastra e sem morto.
export function isStuck(s, p) {
  if (s.phase !== 'play' || s.turn !== p || s.hands[p].length !== 1) return false;
  const team = teamOf(p, s.n);
  if (mortoAvailable(s, team) || teamHasCanastra(s, team)) return false;
  const c = s.hands[p][0];
  return !s.melds[team].some(m => buildMeld([...m.cards, c]));
}

export const lixoLocked = s => s.lixo.length > 0 && isThree(s.lixo[s.lixo.length - 1]);

// Aplica uma ação do jogador "p". Devolve o novo estado ou lança erro com a mensagem.
export function applyTranca(prev, p, a, rnd = Math.random) {
  if (a.t === 'next') {
    if (prev.phase !== 'handEnd') fail('A mão ainda não acabou.');
    return deal(prev, rnd);
  }
  if (a.t === 'restart') {
    if (prev.phase !== 'gameOver') fail('A partida ainda não acabou.');
    const s = clone(prev); s.scores = s.scores.map(() => 0); s.handNo = 0; s.winner = null;
    return deal(s, rnd);
  }
  if (prev.turn !== p) fail('Não é a sua vez.');
  const s = clone(prev);
  const team = teamOf(p, s.n);
  const L = (m) => s.log.push({ s: p, m });
  switch (a.t) {
    case 'draw': {
      if (s.phase !== 'draw') fail('Você já comprou.');
      if (!s.stock.length) { L('não tinha mais cartas no monte'); endHand(s); return trim(s); }
      let c = s.stock.pop();
      while (isRed3(c)) {
        s.red3[team].push(c); L('comprou um 3 vermelho');
        if (!s.stock.length) { endHand(s); return trim(s); }
        c = s.stock.pop();
      }
      s.hands[p].push(c);
      s.drawn = c;
      s.phase = 'play';
      L('comprou do monte');
      break;
    }
    case 'lixo': {
      if (s.phase !== 'draw') fail('Você já comprou.');
      if (!s.lixo.length) fail('O lixo está vazio.');
      if (lixoLocked(s)) fail('O lixo está trancado por um 3 preto.');
      const top = s.lixo.pop();
      const cards = a.cards || [];
      takeFromHand(s, p, cards);
      if (a.meld != null) addToMeld(s, team, a.meld, [top, ...cards]);
      else {
        if (cards.length < 2) fail('Para pegar o lixo, junte a carta de cima com pelo menos 2 cartas da sua mão.');
        const m = buildMeld([top, ...cards]);
        if (!m) fail('A carta de cima do lixo não forma jogo com essas cartas.');
        s.melds[team].push(m);
      }
      s.hands[p].push(...s.lixo);
      L(`pegou o lixo (${s.lixo.length + 1} cartas)`);
      s.lixo = [];
      s.drawn = null;
      s.phase = 'play';
      if (checkEmpty(s, p)) return trim(s);
      guardLastCard(s, p);
      break;
    }
    case 'meld': {
      if (s.phase !== 'play') fail('Compre uma carta primeiro.');
      if (s.mustDiscard) fail('Você perdeu a jogada: agora só pode descartar.');
      const m = buildMeld(a.cards || []);
      if (!m) fail('Não forma jogo: precisa de 3+ cartas em sequência do mesmo naipe (4 ao Ás) ou do mesmo número, com no máximo um 2.');
      takeFromHand(s, p, a.cards);
      s.melds[team].push(m);
      L('baixou um jogo');
      if (checkEmpty(s, p)) return trim(s);
      guardLastCard(s, p);
      break;
    }
    case 'add': {
      if (s.phase !== 'play') fail('Compre uma carta primeiro.');
      if (s.mustDiscard) fail('Você perdeu a jogada: agora só pode descartar.');
      if (!a.cards?.length) fail('Selecione as cartas.');
      takeFromHand(s, p, a.cards);
      addToMeld(s, team, a.meld, a.cards);
      L('completou um jogo');
      if (checkEmpty(s, p)) return trim(s);
      guardLastCard(s, p);
      break;
    }
    case 'rescue': {
      // devolve para a mão o último jogo baixado pela dupla, para destravar a vez
      if (!isStuck(s, p)) fail('Não precisa devolver nada agora.');
      const ms = s.melds[team];
      const i = ms.length - 1;
      if (i < 0) fail('Não há jogo para devolver.');
      s.hands[p].push(...ms[i].cards);
      ms.splice(i, 1);
      s.mustDiscard = true;
      L('voltou um jogo para a mão e perdeu a jogada');
      break;
    }
    case 'discard': {
      if (s.phase !== 'play') fail('Compre uma carta primeiro.');
      takeFromHand(s, p, [a.card]);
      s.lixo.push(a.card);
      L(isThree(a.card) ? 'trancou o lixo com um 3 preto' : 'descartou');
      if (checkEmpty(s, p, true)) return trim(s);
      s.turn = (p + 1) % s.n;
      s.phase = 'draw';
      s.drawn = null;
      markTurn(s);
      break;
    }
    default: fail('Jogada desconhecida.');
  }
  return trim(s);
}

function trim(s) { if (s.log.length > 30) s.log = s.log.slice(-30); return s; }
