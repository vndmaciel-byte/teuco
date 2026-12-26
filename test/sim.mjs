// Simula partidas com jogadas aleatórias para achar erros nas regras.
import { newTranca, applyTranca, buildMeld, lixoLocked, handScore } from '../js/tranca.js';
import { newTruco, applyTruco, canRaise, strength } from '../js/truco.js';
import { teamOf } from '../js/cards.js';
import assert from 'node:assert';

let seed = 12345;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = a => a[Math.floor(rnd() * a.length)];

// --- testes pontuais de jogos
assert(buildMeld(['4h', '5h', '6h']));
assert(buildMeld(['4h', '2c', '6h']).cards[1] === '2c');
assert(!buildMeld(['4h', '5h', '3h']));
assert(!buildMeld(['4h', '2c', '2d', '7h']));
assert(buildMeld(['Kh', 'Ah', '2s']).cards[0] === '2s');
assert(buildMeld(['7h', '7s', '7c']).kind === 'set');
assert(!buildMeld(['7h', '8s', '9h']));
assert(buildMeld(['Qh0', 'Qh1', '2d']).kind === 'set');
assert(!buildMeld(['4h', '5h']));

// tenta formar um jogo qualquer com as cartas da mão
function findMeld(hand) {
  const nat = hand.filter(c => c[0] !== '2' && c[0] !== '3');
  const byRank = {};
  for (const c of nat) (byRank[c[0]] ||= []).push(c);
  for (const r in byRank) if (byRank[r].length >= 3) return byRank[r].slice(0, 3);
  for (let i = 0; i < nat.length; i++) for (let j = 0; j < nat.length; j++) for (let k = 0; k < nat.length; k++) {
    if (i === j || j === k || i === k) continue;
    const m = [nat[i], nat[j], nat[k]];
    if (buildMeld(m)) return m;
  }
  return null;
}

function tryApply(s, p, a) { try { return applyTranca(s, p, a, rnd); } catch (e) { return null; } }

function simTranca(n) {
  let s = newTranca(n, { target: 1500 }, rnd);
  let steps = 0, hands = 0, batidas = 0;
  while (s.phase !== 'gameOver' && steps < 200000) {
    steps++;
    if (s.phase === 'handEnd') {
      hands++; if (s.batida != null) batidas++;
      const total = s.hands.flat().length + s.stock.length + s.lixo.length + s.mortos.flat().length + s.melds.flat().reduce((a, m) => a + m.cards.length, 0) + s.red3.flat().length;
      assert.strictEqual(total, 104, 'cartas sumiram');
      s = applyTranca(s, 0, { t: 'next' }, rnd); continue;
    }
    const p = s.turn, team = teamOf(p, n);
    if (s.phase === 'draw') {
      let ns = null;
      if (s.lixo.length && !lixoLocked(s) && rnd() < 0.6) {
        const top = s.lixo.at(-1);
        for (let mi = 0; mi < s.melds[team].length && !ns; mi++) ns = tryApply(s, p, { t: 'lixo', cards: [], meld: mi });
        if (!ns) { const m = findMeld([top, ...s.hands[p]]); if (m && m.includes(top)) ns = tryApply(s, p, { t: 'lixo', cards: m.filter(c => c !== top) }); }
      }
      s = ns || applyTranca(s, p, { t: 'draw' }, rnd);
      continue;
    }
    // play: baixa o que der, encaixa, descarta
    let moved = true;
    while (moved && s.phase === 'play' && s.turn === p) {
      moved = false;
      const m = findMeld(s.hands[p]);
      if (m) { const ns = tryApply(s, p, { t: 'meld', cards: m }); if (ns) { s = ns; moved = true; continue; } }
      for (const c of s.hands[p]) {
        for (let mi = 0; mi < s.melds[team].length; mi++) {
          const ns = tryApply(s, p, { t: 'add', meld: mi, cards: [c] });
          if (ns) { s = ns; moved = true; break; }
        }
        if (moved) break;
      }
    }
    if (s.phase !== 'play' || s.turn !== p) continue;
    let ns = null;
    for (const c of [...s.hands[p]].sort(() => rnd() - 0.5)) { ns = tryApply(s, p, { t: 'discard', card: c }); if (ns) break; }
    assert(ns, 'sem descarte possível: ' + JSON.stringify(s.hands[p]));
    s = ns;
  }
  assert.strictEqual(s.phase, 'gameOver');
  return { hands, batidas, scores: s.scores };
}

function simTruco(n) {
  let s = newTruco(n, {}, rnd);
  let steps = 0;
  while (s.phase !== 'gameOver' && steps < 100000) {
    steps++;
    if (s.phase === 'handEnd') { s = applyTruco(s, 0, { t: 'next' }, rnd); continue; }
    if (s.phase === 'onze') { s = applyTruco(s, s.decider, { t: 'onze', play: rnd() < 0.7 }, rnd); continue; }
    if (s.pending) {
      const r = s.pending.responder, x = rnd();
      s = applyTruco(s, r, { t: x < 0.6 ? 'accept' : x < 0.8 && s.pending.value < 12 ? 'raise' : 'run' }, rnd);
      continue;
    }
    const p = s.turn;
    if (canRaise(s, p) && rnd() < 0.15) { s = applyTruco(s, p, { t: 'truco' }, rnd); continue; }
    const c = pick(s.hands[p]);
    s = applyTruco(s, p, { t: 'play', card: c, down: s.rounds.length > 0 && rnd() < 0.1 }, rnd);
  }
  assert.strictEqual(s.phase, 'gameOver');
  return s;
}

// manilha
assert.strictEqual(strength('4c', '4') > strength('3h', '4'), true);
assert.strictEqual(strength('4c', '4') > strength('4h', '4'), true);

let tot = { hands: 0, batidas: 0 };
for (let i = 0; i < 40; i++) {
  const r = simTranca(i % 2 ? 4 : 2);
  tot.hands += r.hands; tot.batidas += r.batidas;
}
console.log('tranca ok', tot);
for (let i = 0; i < 300; i++) simTruco(i % 2 ? 4 : 2);
console.log('truco ok');

// Trava: morto pego, sem canastra, baixar deixando 1 carta deve ser recusado.
{
  let s = newTranca(2, {}, rnd);
  s = JSON.parse(JSON.stringify(s));
  s.turn = 0; s.phase = 'play'; s.mortoTaken = [true, false]; s.mortos = [s.mortos[0]];
  s.melds[0] = [];
  s.hands[0] = ['4h0', '5h0', '6h0', '9c0'];
  const pen = applyTranca(s, 0, { t: 'meld', cards: ['4h0', '5h0', '6h0'] });
  assert.strictEqual(pen.hands[0].length, 4); assert.strictEqual(pen.melds[0].length, 0); assert.strictEqual(pen.mustDiscard, true);
  assert.throws(() => applyTranca(pen, 0, { t: 'meld', cards: ['4h0', '5h0', '6h0'] }), /perdeu a jogada/);
  const after = applyTranca(pen, 0, { t: 'discard', card: '9c0' });
  assert.strictEqual(after.turn, 1); assert.strictEqual(after.mustDiscard, false);
  // jogo baixado antes nesta vez também volta, mas os de vezes anteriores ficam
  {
    const t = JSON.parse(JSON.stringify(s));
    t.melds[0] = [buildMeld(['Qs0', 'Ks0', 'As0'])]; t.turnBase = JSON.parse(JSON.stringify(t.melds[0]));
    t.hands[0] = ['7c0', '7d0', '7h0', '4h0', '5h0', '6h0', '9c0'];
    const a1 = applyTranca(t, 0, { t: 'meld', cards: ['7c0', '7d0', '7h0'] });
    const a2 = applyTranca(a1, 0, { t: 'meld', cards: ['4h0', '5h0', '6h0'] });
    assert.strictEqual(a2.melds[0].length, 1); assert.strictEqual(a2.hands[0].length, 7);
  }
  // com 2 cartas sobrando pode
  s.hands[0] = ['4h0', '5h0', '6h0', '9c0', 'Kd0'];
  const ok = applyTranca(s, 0, { t: 'meld', cards: ['4h0', '5h0', '6h0'] });
  assert.strictEqual(ok.hands[0].length, 2);
  // a carta que sobra completa canastra: permitido
  s.melds[0] = [buildMeld(['4s0', '5s0', '6s0', '7s0', '8s0', '9s0'])];
  s.hands[0] = ['Jc0', 'Jd0', 'Jh0', 'Ts0'];
  const ok2 = applyTranca(s, 0, { t: 'meld', cards: ['Jc0', 'Jd0', 'Jh0'] });
  assert.strictEqual(ok2.hands[0].length, 1);
  const bat = applyTranca(ok2, 0, { t: 'add', meld: 0, cards: ['Ts0'] });
  assert.strictEqual(bat.batida, 0);
  console.log('trava ok');
}

// Partida já travada: o jogador devolve o último jogo e consegue descartar.
{
  let s = JSON.parse(JSON.stringify(newTranca(2, {}, rnd)));
  s.turn = 0; s.phase = 'play'; s.mortoTaken = [true, false]; s.mortos = [s.mortos[0]];
  s.melds[0] = [buildMeld(['4h0', '5h0', '6h0'])];
  s.hands[0] = ['9c0'];
  assert.throws(() => applyTranca(s, 0, { t: 'discard', card: '9c0' }));
  const r = applyTranca(s, 0, { t: 'rescue' });
  assert.strictEqual(r.hands[0].length, 4); assert.strictEqual(r.melds[0].length, 0);
  const d = applyTranca(r, 0, { t: 'discard', card: '9c0' });
  assert.strictEqual(d.turn, 1);
  console.log('destravar ok');
}
