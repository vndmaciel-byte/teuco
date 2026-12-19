// Regras do truco paulista: baralho sem 8, 9 e 10, vira e manilha, partida até 12.
import { makeDeck, shuffle, clone, rankOf, suitOf, teamOf, label, SUIT_SYMBOL } from './cards.js';

export const ORDER = ['4', '5', '6', '7', 'Q', 'J', 'K', 'A', '2', '3'];
const MANILHA_SUIT = { d: 0, s: 1, h: 2, c: 3 }; // ouros < espadas < copas < paus (zap)
export const RAISE_NAME = { 3: 'Truco', 6: 'Seis', 9: 'Nove', 12: 'Doze' };
const NEXT_VALUE = { 1: 3, 3: 6, 6: 9, 9: 12 };

function fail(msg) { throw new Error(msg); }

export const manilhaOf = vira => ORDER[(ORDER.indexOf(rankOf(vira)) + 1) % ORDER.length];

export function strength(card, manilha) {
  if (!card) return -1;
  if (rankOf(card) === manilha) return 100 + MANILHA_SUIT[suitOf(card)];
  return ORDER.indexOf(rankOf(card));
}

export function newTruco(n, opts = {}, rnd = Math.random) {
  const s = { kind: 'truco', n, target: 12, scores: [0, 0], wins: [0, 0], handNo: 0, dealer: n - 1, log: [] };
  return deal(s, rnd);
}

function deal(prev, rnd) {
  const s = clone(prev);
  s.handNo += 1;
  s.dealer = (s.dealer + 1) % s.n;
  const deck = shuffle(makeDeck(ORDER), rnd);
  s.hands = [];
  for (let p = 0; p < s.n; p++) s.hands.push(deck.splice(0, 3));
  s.vira = deck.pop();
  s.manilha = manilhaOf(s.vira);
  s.table = [];          // cartas da rodada atual: {p, c, down}
  s.rounds = [];         // resultado de cada rodada: 0, 1 ou 't' (empate), com a mesa jogada
  s.leader = (s.dealer + 1) % s.n;
  s.turn = s.leader;
  s.value = 1;
  s.pending = null;      // pedido de truco aguardando resposta
  s.lastRaise = null;    // dupla que pediu por último (não pode pedir de novo)
  s.result = null;
  s.log = [{ s: -1, m: `Mão ${s.handNo}: vira ${label(s.vira)}${SUIT_SYMBOL[suitOf(s.vira)]}` }];
  const at11 = s.scores.map(x => x === 11);
  s.special = at11[0] && at11[1] ? 'ferro' : at11[0] || at11[1] ? 'onze' : null;
  s.phase = 'play';
  if (s.special === 'onze') {
    const t = at11[0] ? 0 : 1;
    // decide o jogador da dupla com 11 que vem primeiro depois de quem deu as cartas
    let d = s.leader;
    while (teamOf(d, s.n) !== t) d = (d + 1) % s.n;
    s.decider = d;
    s.phase = 'onze';
    s.log.push({ s: -1, m: 'Mão de onze' });
  } else if (s.special === 'ferro') {
    s.log.push({ s: -1, m: 'Mão de ferro: ninguém pode pedir truco' });
  }
  return s;
}

export const teamName = (t) => (t === 0 ? 'Nós' : 'Eles');

function handWinner(rounds) {
  const [r1, r2, r3] = rounds.map(r => r.w);
  if (rounds.length >= 2) {
    if (r1 !== 't' && r1 === r2) return r1;
    if (r1 === 't' && r2 !== 't') return r2;
    if (r1 !== 't' && r2 === 't') return r1;
  }
  if (rounds.length === 3) {
    if (r3 !== 't') return r3;
    if (r1 !== 't') return r1;
    return 'none';
  }
  return null;
}

function finishHand(s, winnerTeam, points, why) {
  s.result = { team: winnerTeam, points, why };
  if (winnerTeam != null) s.scores[winnerTeam] = Math.min(12, s.scores[winnerTeam] + points);
  s.log.push({ s: -1, m: winnerTeam == null ? 'Ninguém marcou' : `${points} ponto(s) para {T${winnerTeam}}` });
  if (s.scores.some(x => x >= 12)) {
    s.winner = s.scores[0] >= 12 ? 0 : 1;
    s.wins[s.winner] += 1;
    s.phase = 'gameOver';
  } else s.phase = 'handEnd';
}

export function canRaise(s, p) {
  return s.phase === 'play' && !s.pending && s.turn === p && !s.special &&
    s.value < 12 && s.lastRaise !== teamOf(p, s.n);
}

export function applyTruco(prev, p, a, rnd = Math.random) {
  if (a.t === 'next') {
    if (prev.phase !== 'handEnd') fail('A mão ainda não acabou.');
    return deal(prev, rnd);
  }
  if (a.t === 'restart') {
    if (prev.phase !== 'gameOver') fail('A partida ainda não acabou.');
    const s = clone(prev); s.scores = [0, 0]; s.winner = null;
    return deal(s, rnd);
  }
  const s = clone(prev);
  const team = teamOf(p, s.n);
  const L = m => s.log.push({ s: p, m });
  switch (a.t) {
    case 'onze': {
      if (s.phase !== 'onze' || s.decider !== p) fail('Não é você quem decide.');
      if (a.play) { s.value = 3; s.phase = 'play'; L('aceitou jogar a mão de onze (vale 3)'); }
      else { L('correu da mão de onze'); finishHand(s, 1 - team, 1, 'correu da mão de onze'); }
      break;
    }
    case 'truco': {
      if (!canRaise(s, p)) fail('Você não pode pedir agora.');
      const v = NEXT_VALUE[s.value];
      s.pending = { team, value: v, by: p, responder: (p + 1) % s.n };
      L(`pediu ${RAISE_NAME[v]}!`);
      break;
    }
    case 'accept': {
      if (!s.pending || s.pending.responder !== p) fail('Não há pedido para você responder.');
      s.value = s.pending.value; s.lastRaise = s.pending.team; s.pending = null;
      L('aceitou');
      break;
    }
    case 'raise': {
      const pd = s.pending;
      if (!pd || pd.responder !== p) fail('Não há pedido para você responder.');
      const v = NEXT_VALUE[pd.value];
      if (!v) fail('Já está valendo 12.');
      s.value = pd.value; s.lastRaise = pd.team;
      s.pending = { team, value: v, by: p, responder: (p + 1) % s.n };
      L(`pediu ${RAISE_NAME[v]}!`);
      break;
    }
    case 'run': {
      if (!s.pending || s.pending.responder !== p) fail('Não há pedido para você responder.');
      const pts = s.value;
      L('correu');
      s.pending = null;
      finishHand(s, 1 - team, pts, 'a outra dupla correu');
      break;
    }
    case 'play': {
      if (s.phase !== 'play') fail('Agora não dá para jogar carta.');
      if (s.pending) fail('Responda o pedido primeiro.');
      if (s.turn !== p) fail('Não é a sua vez.');
      const i = s.hands[p].indexOf(a.card);
      if (i < 0) fail('Essa carta não está na sua mão.');
      if (a.down && s.rounds.length === 0) fail('Na primeira rodada não pode jogar carta virada.');
      s.hands[p].splice(i, 1);
      s.table.push({ p, c: a.card, down: !!a.down });
      if (s.table.length < s.n) { s.turn = (p + 1) % s.n; break; }
      // fim da rodada
      let best = -1, who = [];
      for (const x of s.table) {
        const st = x.down ? -1 : strength(x.c, s.manilha);
        if (st > best) { best = st; who = [x.p]; } else if (st === best) who.push(x.p);
      }
      const teams = [...new Set(who.map(q => teamOf(q, s.n)))];
      const w = teams.length === 1 ? teams[0] : 't';
      s.rounds.push({ w, table: s.table, by: w === 't' ? null : who[0] });
      s.table = [];
      s.log.push({ s: -1, m: w === 't' ? 'Rodada empatada (cangou)' : `Rodada ${s.rounds.length} para {T${w}}` });
      const hw = handWinner(s.rounds);
      if (hw != null) { finishHand(s, hw === 'none' ? null : hw, s.value, 'rodadas'); break; }
      s.leader = w === 't' ? s.leader : who[0];
      s.turn = s.leader;
      break;
    }
    default: fail('Jogada desconhecida.');
  }
  if (s.log.length > 30) s.log = s.log.slice(-30);
  return s;
}
