import type { Card, GameMode, Rank, Suit } from './types.js';

export const SUITS: readonly Suit[] = ['spade', 'heart', 'diamond', 'club'];

export const RANKS: readonly Rank[] = [
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  'J',
  'Q',
  'K',
  'A',
];

export const RANK_VALUES: Record<Rank, number> = {
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '8': 8,
  '9': 9,
  '10': 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
};

const SUIT_SORT_ORDER: Record<Suit, number> = {
  spade: 0,
  heart: 1,
  club: 2,
  diamond: 3,
};

export function createDeck(mode: GameMode): Card[] {
  const deck: Card[] = [];

  for (const suit of SUITS) {
    for (const rank of RANKS) {
      // In 4-player mode, 2 of Diamonds and 2 of Clubs are removed; both Jokers stay.
      if (mode === 4 && rank === '2' && (suit === 'diamond' || suit === 'club')) {
        continue;
      }
      deck.push({
        id: `${suit}-${rank}`,
        kind: 'standard',
        suit,
        rank,
      });
    }
  }

  deck.push(
    { id: 'joker-1', kind: 'joker', label: 'Joker 1' },
    { id: 'joker-2', kind: 'joker', label: 'Joker 2' },
  );

  return deck;
}

export function shuffleDeck<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function sortHand(cards: readonly Card[]): Card[] {
  return [...cards].sort((a, b) => {
    if (a.kind === 'joker' && b.kind === 'joker') {
      return a.id.localeCompare(b.id);
    }
    if (a.kind === 'joker') return 1;
    if (b.kind === 'joker') return -1;
    const suitDiff = SUIT_SORT_ORDER[a.suit] - SUIT_SORT_ORDER[b.suit];
    if (suitDiff !== 0) return suitDiff;
    return RANK_VALUES[b.rank] - RANK_VALUES[a.rank];
  });
}

export function dealHands(mode: GameMode, rng: () => number = Math.random): Card[][] {
  const deck = shuffleDeck(createDeck(mode), rng);
  const cardsPerPlayer = mode === 6 ? 9 : 13;
  const hands: Card[][] = [];

  for (let seat = 0; seat < mode; seat += 1) {
    const start = seat * cardsPerPlayer;
    hands.push(sortHand(deck.slice(start, start + cardsPerPlayer)));
  }

  return hands;
}
