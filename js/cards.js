// Cartas: id = rank + naipe (+ índice do baralho na tranca). Ex.: "7h", "Qs1".
// Ranks: A 2 3 4 5 6 7 8 9 T J Q K. Naipes: c paus, d ouros, h copas, s espadas.

export const SUITS = ['c', 'd', 'h', 's'];
export const SUIT_SYMBOL = { c: '♣', d: '♦', h: '♥', s: '♠' };
export const SUIT_NAME = { c: 'paus', d: 'ouros', h: 'copas', s: 'espadas' };
export const RANK_LABEL = { T: '10' };

export const rankOf = id => id[0];
export const suitOf = id => id[1];
export const isRed = id => suitOf(id) === 'd' || suitOf(id) === 'h';
export const label = id => (RANK_LABEL[rankOf(id)] || rankOf(id));

export function shuffle(arr, rnd = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function makeDeck(ranks, decks = 1) {
  const out = [];
  for (let d = 0; d < decks; d++)
    for (const s of SUITS)
      for (const r of ranks) out.push(r + s + (decks > 1 ? d : ''));
  return out;
}

export const clone = o => JSON.parse(JSON.stringify(o));

// Ordem dos assentos: com 4 jogadores, duplas são 0+2 contra 1+3.
export const teamOf = (seat, n) => (n === 4 ? seat % 2 : seat);
