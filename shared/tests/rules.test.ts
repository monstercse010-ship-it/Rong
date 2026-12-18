import { describe, expect, it } from 'vitest';
import {
  chooseBotBid,
  chooseBotCard,
  chooseBotTrump,
  checkMatchWinner,
  computeRoundScore,
  createDeck,
  dealHands,
  determineTrickWinner,
  getLegalMoves,
  getValidBids,
  type Card,
  type PlayedCard,
} from '@rong/shared';

const std = (suit: 'spade' | 'heart' | 'diamond' | 'club', rank: Card['kind'] extends never ? never : '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K' | 'A'): Card => ({
  id: `${suit}-${rank}`,
  kind: 'standard',
  suit,
  rank,
});

const joker1: Card = { id: 'joker-1', kind: 'joker', label: 'Joker 1' };
const joker2: Card = { id: 'joker-2', kind: 'joker', label: 'Joker 2' };

describe('Deck and dealing', () => {
  it('deals 9 cards to each of 6 players (54 cards total)', () => {
    const deck = createDeck(6);
    expect(deck).toHaveLength(54);
    expect(deck.filter((c) => c.kind === 'joker')).toHaveLength(2);

    const hands = dealHands(6);
    expect(hands).toHaveLength(6);
    for (const hand of hands) {
      expect(hand).toHaveLength(9);
    }
    const allIds = new Set(hands.flat().map((c) => c.id));
    expect(allIds.size).toBe(54);
  });

  it('deals 13 cards to each of 4 players with 2D and 2C removed and both Jokers kept', () => {
    const deck = createDeck(4);
    expect(deck).toHaveLength(52);
    expect(deck.some((c) => c.id === 'diamond-2')).toBe(false);
    expect(deck.some((c) => c.id === 'club-2')).toBe(false);
    expect(deck.some((c) => c.id === 'spade-2')).toBe(true);
    expect(deck.some((c) => c.id === 'heart-2')).toBe(true);
    expect(deck.filter((c) => c.kind === 'joker')).toHaveLength(2);

    const hands = dealHands(4);
    expect(hands).toHaveLength(4);
    for (const hand of hands) {
      expect(hand).toHaveLength(13);
    }
  });
});

describe('Following suit and legal moves', () => {
  it('forces following led suit or playing a Joker ("wish") when holding led suit', () => {
    const hand: Card[] = [
      std('heart', 'K'),
      std('heart', '4'),
      std('spade', 'A'),
      joker1,
    ];
    const trick: PlayedCard[] = [{ seatIndex: 0, card: std('heart', '10') }];
    const legal = getLegalMoves(hand, trick).map((c) => c.id);
    expect(legal).toEqual(['heart-K', 'heart-4', 'joker-1']);
  });

  it('allows any card (trump, off-suit, Joker) when void in led suit', () => {
    const hand: Card[] = [
      std('spade', 'A'),
      std('club', '7'),
      joker2,
    ];
    const trick: PlayedCard[] = [{ seatIndex: 0, card: std('heart', '10') }];
    const legal = getLegalMoves(hand, trick).map((c) => c.id);
    expect(legal).toEqual(['spade-A', 'club-7', 'joker-2']);
  });
});

describe('Trick winner with trump and standard ranking', () => {
  it('awards trick to highest card of led suit when no trump or Joker is played', () => {
    const trick: PlayedCard[] = [
      { seatIndex: 0, card: std('diamond', '9') },
      { seatIndex: 1, card: std('diamond', 'K') },
      { seatIndex: 2, card: std('club', 'A') }, // off-suit non-trump never wins
      { seatIndex: 3, card: std('diamond', 'Q') },
    ];
    const result = determineTrickWinner(trick, 'spade', false);
    expect(result.isVoid).toBe(false);
    expect(result.winnerSeatIndex).toBe(1);
    expect(result.winnerTeam).toBe(1);
    expect(result.reason).toBe('led-suit');
  });

  it('awards trick to highest trump card over Ace of led suit', () => {
    const trick: PlayedCard[] = [
      { seatIndex: 0, card: std('heart', 'A') },
      { seatIndex: 1, card: std('spade', '2') }, // lowest trump beats Ace of hearts
      { seatIndex: 2, card: std('spade', '7') }, // higher trump wins
      { seatIndex: 3, card: std('heart', 'K') },
    ];
    const result = determineTrickWinner(trick, 'spade', false);
    expect(result.isVoid).toBe(false);
    expect(result.winnerSeatIndex).toBe(2);
    expect(result.winnerTeam).toBe(0);
    expect(result.reason).toBe('trump');
  });
});

describe('Joker rules and last-trick cancellation', () => {
  it('Joker beats Ace of trump suit', () => {
    const trick: PlayedCard[] = [
      { seatIndex: 0, card: std('spade', 'A') }, // Ace of trump
      { seatIndex: 1, card: joker1 },
      { seatIndex: 2, card: std('spade', 'K') },
      { seatIndex: 3, card: std('heart', 'A') },
    ];
    const result = determineTrickWinner(trick, 'spade', false);
    expect(result.isVoid).toBe(false);
    expect(result.winnerSeatIndex).toBe(1);
    expect(result.reason).toBe('joker');
  });

  it('first Joker played wins when both Jokers appear in a regular trick', () => {
    const trick: PlayedCard[] = [
      { seatIndex: 0, card: std('club', '5') },
      { seatIndex: 1, card: joker2 }, // played first
      { seatIndex: 2, card: std('spade', 'A') },
      { seatIndex: 3, card: joker1 }, // played second — ignored
    ];
    const result = determineTrickWinner(trick, 'spade', false);
    expect(result.isVoid).toBe(false);
    expect(result.winnerSeatIndex).toBe(1);
    expect(result.winnerTeam).toBe(1);
    expect(result.reason).toBe('joker');
  });

  it('voids the last trick if both Jokers clash there', () => {
    const trick: PlayedCard[] = [
      { seatIndex: 0, card: std('heart', '10') },
      { seatIndex: 1, card: joker1 },
      { seatIndex: 2, card: joker2 },
      { seatIndex: 3, card: std('spade', 'A') },
    ];
    const result = determineTrickWinner(trick, 'spade', true);
    expect(result.isVoid).toBe(true);
    expect(result.winnerSeatIndex).toBeNull();
    expect(result.winnerTeam).toBeNull();
    expect(result.reason).toBe('last-trick-joker-clash');
  });

  it('still awards last trick if only one Joker is played there', () => {
    const trick: PlayedCard[] = [
      { seatIndex: 0, card: std('heart', '10') },
      { seatIndex: 1, card: joker1 },
      { seatIndex: 2, card: std('spade', 'A') },
      { seatIndex: 3, card: std('club', '2') },
    ];
    const result = determineTrickWinner(trick, 'spade', true);
    expect(result.isVoid).toBe(false);
    expect(result.winnerSeatIndex).toBe(1);
    expect(result.reason).toBe('joker');
  });
});

describe('Bidding, Dak Purno scoring, and match win conditions', () => {
  it('filters valid bids strictly above highest bid', () => {
    expect(getValidBids(null)).toEqual([5, 6, 7, 8, 9]);
    expect(getValidBids(6)).toEqual([7, 8, 9]);
    expect(getValidBids(9)).toEqual([]);
  });

  it('scores +bid when bidding team meets or exceeds bid, and 0 for opposing team', () => {
    const exact = computeRoundScore(0, 5, [5, 4]);
    expect(exact).toEqual({ bidMet: true, scoreDeltas: [5, 0] });

    const over = computeRoundScore(1, 6, [2, 7]);
    expect(over).toEqual({ bidMet: true, scoreDeltas: [0, 6] });
  });

  it('scores -bid when bidding team falls short (including when last trick was voided)', () => {
    // 4 tricks won + 1 void 9th trick = 4 counted tricks -> fails bid of 5
    const failed = computeRoundScore(0, 5, [4, 4]);
    expect(failed).toEqual({ bidMet: false, scoreDeltas: [-5, 0] });
  });

  it('ends match at +21 win or -21 loss', () => {
    expect(checkMatchWinner([20, 14])).toBeNull();
    expect(checkMatchWinner([21, 5])).toBe(0);
    expect(checkMatchWinner([5, -21])).toBe(0);
    expect(checkMatchWinner([-21, 0])).toBe(1);
    expect(checkMatchWinner([10, 23])).toBe(1);
  });
});

describe('Bot strategy sanity checks', () => {
  it('picks the suit with the most cards as trump', () => {
    const hand: Card[] = [
      std('heart', 'A'),
      std('heart', 'K'),
      std('heart', '7'),
      std('heart', '4'),
      std('spade', 'A'),
      std('club', '10'),
      joker1,
    ];
    expect(chooseBotTrump(hand)).toBe('heart');
  });

  it('chooses a legal bid or skip and a legal card play', () => {
    const hand: Card[] = [
      std('spade', 'A'),
      std('spade', 'K'),
      std('spade', 'Q'),
      std('spade', '9'),
      std('heart', 'A'),
      joker1,
      std('club', '3'),
      std('diamond', '4'),
      std('diamond', '2'),
    ];
    const bid = chooseBotBid(hand, null, 6);
    expect(bid === 'skip' || (bid >= 5 && bid <= 9)).toBe(true);

    const card = chooseBotCard({
      hand,
      currentTrick: [{ seatIndex: 0, card: std('diamond', 'K') }],
      trumpSuit: 'spade',
      seatIndex: 1,
      mode: 6,
      trickNumber: 1,
      teamTricks: [0, 0],
      biddingTeam: 0,
      bidAmount: 5,
    });
    const legalIds = getLegalMoves(hand, [
      { seatIndex: 0, card: std('diamond', 'K') },
    ]).map((c) => c.id);
    expect(legalIds).toContain(card.id);
  });
});
