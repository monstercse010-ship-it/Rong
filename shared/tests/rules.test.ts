import { describe, expect, it } from 'vitest';
import {
  BID_PHASE_MAX_MS,
  BOT_BID_FIRST_DELAY_MS,
  HOLD_MS,
  NUMBER_ONLY_DECISION_MS,
  NUMBER_ONLY_REDEAL_LIMIT,
  SURRENDER_VOTE_MS,
  applyPureBid,
  applyPureBidTimeout,
  applyPureCardPlay,
  applyPureHoldExpiry,
  applyPureNumberOnlyDecision,
  applyPureNumberOnlyTimeout,
  applyPurePlayTimeout,
  applyPureSkipRound,
  applyPureTrumpChoice,
  applyPureTrumpTimeout,
  applySurrenderTimeout,
  assertNotPaused,
  canAnyoneStillBid,
  castSurrenderVote,
  chooseBotBid,
  chooseBotCard,
  chooseBotTrump,
  checkMatchWinner,
  computeRoundScore,
  createDeck,
  createPureMatchState,
  dealHands,
  derivePlayerBids,
  determineTrickWinner,
  findFirstNumberOnlySeat,
  getLegalMoves,
  getTeamForSeat,
  getTeamName,
  getValidBids,
  isNumberOnlyHand,
  resolveHighestBid,
  roundOutcomeDecided,
  startPureRound,
  startSurrender,
  surrenderScore,
  type Card,
  type PlayedCard,
  type PureMatchState,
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

  it('rejects leading with a Joker when any non-Joker card exists in hand', () => {
    const hand: Card[] = [joker1, std('club', '2'), joker2];
    const legal = getLegalMoves(hand, []).map((c) => c.id);
    expect(legal).toEqual(['club-2']);

    const state: PureMatchState = {
      mode: 4,
      phase: 'playing',
      roundNumber: 1,
      dealerSeatIndex: 3,
      hands: [hand, [std('heart', '5')], [std('heart', '6')], [std('heart', '7')]],
      currentTurnSeatIndex: 0,
      highestBid: 5,
      highestBidderSeatIndex: 0,
      bidHistory: [{ seatIndex: 0, bid: 5 }],
      trumpSuit: 'spade',
      trickNumber: 1,
      currentTrick: [],
      playedCards: [],
      lastTrick: null,
      lastTrickVoided: false,
      teamTricks: [0, 0],
      teamScores: [0, 0],
      roundHistory: [],
      matchWinnerTeam: null,
      redealCount: 0,
    };

    expect(() => applyPureCardPlay(state, 0, 'joker-1')).toThrow(/not a legal play/i);
  });

  it('accepts a Joker when following a led card', () => {
    const state: PureMatchState = {
      mode: 4,
      phase: 'playing',
      roundNumber: 1,
      dealerSeatIndex: 3,
      hands: [
        [std('heart', 'A')],
        [std('heart', '5'), joker1],
        [std('heart', '6')],
        [std('heart', '7')],
      ],
      currentTurnSeatIndex: 0,
      highestBid: 5,
      highestBidderSeatIndex: 0,
      bidHistory: [{ seatIndex: 0, bid: 5 }],
      trumpSuit: 'spade',
      trickNumber: 1,
      currentTrick: [],
      playedCards: [],
      lastTrick: null,
      lastTrickVoided: false,
      teamTricks: [0, 0],
      teamScores: [0, 0],
      roundHistory: [],
      matchWinnerTeam: null,
      redealCount: 0,
    };

    const afterLead = applyPureCardPlay(state, 0, 'heart-A');
    const afterFollowJoker = applyPureCardPlay(afterLead, 1, 'joker-1');
    expect(afterFollowJoker.currentTrick).toHaveLength(2);
    expect(afterFollowJoker.currentTrick[1].card.id).toBe('joker-1');
  });

  it('[ASSUMED] fallback: allows leading with a Joker only when only Jokers remain in hand', () => {
    const jokerOnlyHand: Card[] = [joker1, joker2];
    const legal = getLegalMoves(jokerOnlyHand, []).map((c) => c.id);
    expect(legal).toEqual(['joker-1', 'joker-2']);

    const state: PureMatchState = {
      mode: 4,
      phase: 'playing',
      roundNumber: 1,
      dealerSeatIndex: 3,
      hands: [
        [joker1],
        [std('heart', '5')],
        [std('heart', '6')],
        [std('heart', '7')],
      ],
      currentTurnSeatIndex: 0,
      highestBid: 5,
      highestBidderSeatIndex: 0,
      bidHistory: [{ seatIndex: 0, bid: 5 }],
      trumpSuit: 'spade',
      trickNumber: 13,
      currentTrick: [],
      playedCards: [],
      lastTrick: null,
      lastTrickVoided: false,
      teamTricks: [6, 6],
      teamScores: [0, 0],
      roundHistory: [],
      matchWinnerTeam: null,
      redealCount: 0,
    };

    const next = applyPureCardPlay(state, 0, 'joker-1');
    expect(next.currentTrick[0].card.id).toBe('joker-1');
  });

  it('never leads with a Joker on timeout auto-play or bot play when a non-Joker card exists', () => {
    const handWithTwoJokersAndOneNonJoker: Card[] = [joker1, joker2, std('club', '2')];

    for (const difficulty of ['easy', 'medium', 'high'] as const) {
      for (const roll of [0, 0.45, 0.99]) {
        const chosen = chooseBotCard({
          hand: handWithTwoJokersAndOneNonJoker,
          currentTrick: [],
          trumpSuit: 'spade',
          seatIndex: 0,
          mode: 6,
          trickNumber: 2,
          teamTricks: [0, 1],
          biddingTeam: 0,
          bidAmount: 6,
          difficulty,
          playedCards: [],
          rng: () => roll,
        });
        expect(chosen.kind).toBe('standard');
        expect(chosen.id).toBe('club-2');
      }
    }

    const timeoutState: PureMatchState = {
      mode: 4,
      phase: 'playing',
      roundNumber: 1,
      dealerSeatIndex: 3,
      hands: [
        handWithTwoJokersAndOneNonJoker,
        [std('heart', '5'), std('heart', '8'), std('heart', '9')],
        [std('diamond', '5'), std('diamond', '8'), std('diamond', '9')],
        [std('spade', '5'), std('spade', '8'), std('spade', '9')],
      ],
      currentTurnSeatIndex: 0,
      highestBid: 5,
      highestBidderSeatIndex: 0,
      bidHistory: [{ seatIndex: 0, bid: 5 }],
      trumpSuit: 'spade',
      trickNumber: 1,
      currentTrick: [],
      playedCards: [],
      lastTrick: null,
      lastTrickVoided: false,
      teamTricks: [0, 0],
      teamScores: [0, 0],
      roundHistory: [],
      matchWinnerTeam: null,
      redealCount: 0,
    };

    const afterTimeout = applyPurePlayTimeout(timeoutState);
    expect(afterTimeout.currentTrick[0].card.kind).toBe('standard');
    expect(afterTimeout.currentTrick[0].card.id).toBe('club-2');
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

describe('Bot difficulty levels (Easy, Medium, High)', () => {
  it('picks the suit with the most cards as trump for easy/medium and maximizes expected tricks for high', () => {
    const hand: Card[] = [
      std('heart', 'A'),
      std('heart', 'K'),
      std('heart', '7'),
      std('heart', '4'),
      std('spade', 'A'),
      std('club', '10'),
      joker1,
    ];
    expect(chooseBotTrump(hand, 'easy')).toBe('heart');
    expect(chooseBotTrump(hand, 'medium')).toBe('heart');
    expect(chooseBotTrump(hand, 'high')).toBe('heart');
  });

  it('chooses only legal moves across all 3 bot levels (lead, follow suit, void, and Joker present)', () => {
    const hand: Card[] = [
      std('spade', 'A'),
      std('spade', 'K'),
      std('spade', '9'),
      std('heart', 'A'),
      joker1,
      std('club', '3'),
      std('diamond', '4'),
      std('diamond', '2'),
    ];

    const scenarios: PlayedCard[][] = [
      [], // leading
      [{ seatIndex: 0, card: std('diamond', 'K') }], // must follow diamond or play Joker
      [{ seatIndex: 0, card: std('club', 'Q') }], // must follow club or play Joker
      [{ seatIndex: 0, card: std('heart', '10') }], // holding Ace of hearts or Joker
      [{ seatIndex: 0, card: joker2 }], // Joker led -> any card legal
    ];

    for (const difficulty of ['easy', 'medium', 'high'] as const) {
      const bid = chooseBotBid(hand, null, 6, difficulty);
      expect(bid === 'skip' || (bid >= 5 && bid <= 9)).toBe(true);

      for (const trick of scenarios) {
        const chosen = chooseBotCard({
          hand,
          currentTrick: trick,
          trumpSuit: 'spade',
          seatIndex: 1,
          mode: 6,
          trickNumber: 3,
          teamTricks: [1, 1],
          biddingTeam: 0,
          bidAmount: 5,
          difficulty,
          playedCards: [std('diamond', 'A')],
        });
        const legalIds = getLegalMoves(hand, trick).map((c) => c.id);
        expect(legalIds).toContain(chosen.id);
      }
    }
  });

  it('medium bot wins cheaply with the lowest winning card instead of overspending trump/Ace', () => {
    const hand: Card[] = [
      std('diamond', 'J'),
      std('diamond', 'Q'),
      std('diamond', 'A'),
      joker1,
    ];
    const trick: PlayedCard[] = [{ seatIndex: 0, card: std('diamond', '10') }];
    const chosen = chooseBotCard({
      hand,
      currentTrick: trick,
      trumpSuit: 'spade',
      seatIndex: 1,
      mode: 6,
      trickNumber: 1,
      teamTricks: [0, 0],
      biddingTeam: 0,
      bidAmount: 5,
      difficulty: 'medium',
    });
    expect(chosen.id).toBe('diamond-J');
  });

  it('high bot saves Joker when partner is already securely winning the trick', () => {
    const hand: Card[] = [
      std('diamond', '4'),
      joker1,
    ];
    const trick: PlayedCard[] = [
      { seatIndex: 0, card: std('diamond', '7') },
      { seatIndex: 1, card: joker2 }, // teammate (seat 1 & 3 are both Team B) is winning
      { seatIndex: 2, card: std('diamond', '9') },
    ];
    const chosen = chooseBotCard({
      hand,
      currentTrick: trick,
      trumpSuit: 'spade',
      seatIndex: 3,
      mode: 4,
      trickNumber: 13,
      teamTricks: [6, 6],
      biddingTeam: 1,
      bidAmount: 7,
      difficulty: 'high',
    });
    expect(chosen.id).toBe('diamond-4');
  });
});

describe('Pure round transitions: 8s hold bidding, raise relative to own bid, 30s cap, all-pass redeal, and timeouts', () => {
  it('sets HOLD_MS to 8000, restarts hold on override, rejects bids after holdUntil, and finalizes on expiry', () => {
    expect(HOLD_MS).toBe(8_000);
    let state = startPureRound(createPureMatchState(4), { nowMs: 10_000 });
    while (state.phase === 'number_only_check') {
      state = applyPureNumberOnlyTimeout(state, { nowMs: 10_000 });
    }
    expect(state.phase).toBe('bidding');
    expect(state.holdUntil).toBeNull();
    expect(state.bidPhaseDeadlineMs).toBe(10_000 + BID_PHASE_MAX_MS);

    // Seat 0 opens with Bid 5 at t=11_000 -> holdUntil = 19_000
    state = applyPureBid(state, 0, 5, { nowMs: 11_000 });
    expect(state.highestBid).toBe(5);
    expect(state.highestBidderSeatIndex).toBe(0);
    expect(state.holdUntil).toBe(11_000 + 8_000);

    // Seat 2 overrides with Bid 6 at t=14_000 -> restarts hold to 22_000
    state = applyPureBid(state, 2, 6, { nowMs: 14_000 });
    expect(state.highestBid).toBe(6);
    expect(state.highestBidderSeatIndex).toBe(2);
    expect(state.holdUntil).toBe(14_000 + 8_000);

    // Any bid at or after holdUntil (t=22_000) is rejected
    expect(() => applyPureBid(state, 1, 7, { nowMs: 22_000 })).toThrow(/hold expired/i);

    // When hold expires at t=22_000, current highest bid (Seat 2, Bid 6) is final
    const finalized = applyPureHoldExpiry(state, 22_000);
    expect(finalized.phase).toBe('trump_selection');
    expect(finalized.holdUntil).toBeNull();
    expect(finalized.highestBid).toBe(6);
    expect(finalized.highestBidderSeatIndex).toBe(2);
    expect(finalized.currentTurnSeatIndex).toBe(2);
  });

  it('allows an overtaken bidder to raise relative to their own bid (6 to tie without restarting hold, then 7 to lead and restart 8s hold)', () => {
    let state = startPureRound(createPureMatchState(4), { nowMs: 1_000 });
    while (state.phase === 'number_only_check') {
      state = applyPureNumberOnlyTimeout(state, { nowMs: 1_000 });
    }

    // Seat A (0) bids 5 -> holdUntil = 1_500 + 8_000 = 9_500
    state = applyPureBid(state, 0, 5, { nowMs: 1_500 });
    // Seat B (1) overrides with 6 -> holdUntil = 2_000 + 8_000 = 10_000
    state = applyPureBid(state, 1, 6, { nowMs: 2_000 });
    // Others (2, 3) pass
    state = applyPureBid(state, 2, 'pass', { nowMs: 2_500 });
    state = applyPureBid(state, 3, 'pass', { nowMs: 3_000 });

    // Bidding MUST remain open because Seat A has ownBid 5 < 9 and has not passed
    expect(state.phase).toBe('bidding');
    expect(
      canAnyoneStillBid(
        derivePlayerBids(state.mode, state.bidHistory, state.playerBids),
        state.highestBidderSeatIndex,
      ),
    ).toBe(true);

    // Seat A raises from 5 to 6 (equal to highest): accepted as tie, Seat B keeps earlier submissionOrder, hold NOT restarted
    state = applyPureBid(state, 0, 6, { nowMs: 4_000 });
    expect(state.phase).toBe('bidding');
    expect(state.holdUntil).toBe(10_000);
    expect(state.highestBid).toBe(6);
    expect(state.highestBidderSeatIndex).toBe(1);
    expect(state.playerBids?.[0].ownBid).toBe(6);

    // Seat A raises again from 6 to 7 at t=5_000: becomes new highest bidder and restarts 8s hold to 13_000
    state = applyPureBid(state, 0, 7, { nowMs: 5_000 });
    expect(state.highestBid).toBe(7);
    expect(state.highestBidderSeatIndex).toBe(0);
    expect(state.holdUntil).toBe(13_000);
  });

  it('accepts an in-between raise above ownBid without changing highest bidder or hold, and rejects <= ownBid or post-pass bids', () => {
    let state = startPureRound(createPureMatchState(4), { nowMs: 1_000 });
    while (state.phase === 'number_only_check') {
      state = applyPureNumberOnlyTimeout(state, { nowMs: 1_000 });
    }

    // Seat 1 passes -> cannot bid again
    state = applyPureBid(state, 1, 'pass', { nowMs: 1_200 });
    expect(() => applyPureBid(state, 1, 6, { nowMs: 1_300 })).toThrow(/already passed/i);

    // Seat 0 bids 5 at t=2_000 -> holdUntil = 10_000
    state = applyPureBid(state, 0, 5, { nowMs: 2_000 });
    // Trying 4 (out of range) or 5 (not > ownBid) is rejected
    expect(() => applyPureBid(state, 0, 4, { nowMs: 2_200 })).toThrow(/Invalid bid/i);
    expect(() => applyPureBid(state, 0, 5, { nowMs: 2_300 })).toThrow(/higher/i);

    // Seat 2 bids 7 at t=3_000 -> holdUntil = 11_000
    state = applyPureBid(state, 2, 7, { nowMs: 3_000 });
    expect(state.holdUntil).toBe(11_000);

    // Seat 0 raises from 5 to 6 (between ownBid 5 and highestBid 7): accepted, does NOT change winner or restart hold
    state = applyPureBid(state, 0, 6, { nowMs: 4_000 });
    expect(() => applyPureBid(state, 0, 5, { nowMs: 4_100 })).toThrow(/higher/i);
    expect(state.holdUntil).toBe(11_000);
    expect(state.highestBid).toBe(7);
    expect(state.highestBidderSeatIndex).toBe(2);
    expect(state.playerBids?.[0].ownBid).toBe(6);

    // Seat 3 submits an equal FIRST bid of 7 at t=5_000 -> accepted as tie, does NOT restart holdUntil
    state = applyPureBid(state, 3, 7, { nowMs: 5_000 });
    expect(state.holdUntil).toBe(11_000);
    expect(state.highestBid).toBe(7);
    expect(state.highestBidderSeatIndex).toBe(2);

    // Equal bids also resolve to lower submissionOrder directly in resolveHighestBid
    const tieWinner = resolveHighestBid([
      { seatIndex: 3, bid: 8, submissionOrder: 2 },
      { seatIndex: 1, bid: 8, submissionOrder: 0 },
    ]);
    expect(tieWinner.highestBid).toBe(8);
    expect(tieWinner.highestBidderSeatIndex).toBe(1);

    // Seat 0 passes, Seat 3 passes -> Seat 2 leads and no other seat can bid -> closes immediately
    state = applyPureBid(state, 0, 'pass', { nowMs: 6_000 });
    expect(state.phase).toBe('bidding');
    state = applyPureBid(state, 3, 'pass', { nowMs: 6_500 });
    expect(state.phase).toBe('trump_selection');
    expect(state.highestBidderSeatIndex).toBe(2);
    expect(state.holdUntil).toBeNull();
  });

  it('closes bidding at the 20-second total phase cap even if a hold is running, cuts off holds at 20s, and enforces 5s bot first-bid delay', () => {
    expect(BOT_BID_FIRST_DELAY_MS).toBe(5_000);
    expect(BID_PHASE_MAX_MS).toBe(20_000);

    let state = startPureRound(createPureMatchState(4), { nowMs: 1_000 });
    while (state.phase === 'number_only_check') {
      state = applyPureNumberOnlyTimeout(state, { nowMs: 1_000 });
    }
    expect(state.biddingStartedAtMs).toBe(1_000);
    expect(state.bidPhaseDeadlineMs).toBe(21_000);

    // Bot first bid before 5000ms is rejected
    expect(() =>
      applyPureBid(state, 1, 5, { nowMs: 5_999, isBot: true }),
    ).toThrow(/wait 5000 ms/i);

    // Human bid is accepted immediately during the 5s bot delay
    state = applyPureBid(state, 0, 5, { nowMs: 1_200, isBot: false });
    expect(state.highestBid).toBe(5);
    expect(state.holdUntil).toBe(9_200);

    // Bot first bid at >= 5000ms (t = 6_000) is accepted; equal first bid does not restart holdUntil
    state = applyPureBid(state, 1, 5, { nowMs: 6_000, isBot: true });
    expect(state.holdUntil).toBe(9_200);

    // Seat 2 overrides at t = 8_500 (inside 9_200 hold) -> holdUntil = 16_500
    state = applyPureBid(state, 2, 6, { nowMs: 8_500 });
    expect(state.holdUntil).toBe(16_500);

    // Seat 3 overrides at t = 15_000 (15_000 + 8_000 = 23_000 > 21_000) -> holdUntil clamped to 21_000
    state = applyPureBid(state, 3, 7, { nowMs: 15_000 });
    expect(state.holdUntil).toBe(21_000);

    // Any bid at t = 21_000 (cap expired) is rejected
    expect(() => applyPureBid(state, 0, 8, { nowMs: 21_000 })).toThrow(/cap expired/i);

    // Closing at 20s cap (applyPureBidTimeout) finalizes current highest bid (Seat 3, Bid 7)
    state = applyPureBidTimeout(state, { nowMs: 21_000 });
    expect(state.phase).toBe('trump_selection');
    expect(state.highestBid).toBe(7);
    expect(state.highestBidderSeatIndex).toBe(3);
    expect(state.holdUntil).toBeNull();
  });

  it('voids the round, preserves earlier scores, and redeals when all players pass', () => {
    let state = createPureMatchState(6, [11, -5]);
    while (state.phase === 'number_only_check') {
      state = applyPureNumberOnlyTimeout(state);
    }
    const initialHandsSnapshot = state.hands.map((h) => h.map((c) => c.id));
    expect(state.roundNumber).toBe(1);
    expect(state.phase).toBe('bidding');

    for (let seat = 0; seat < 6; seat += 1) {
      state = applyPureBid(state, seat, 'pass');
    }

    while (state.phase === 'number_only_check') {
      state = applyPureNumberOnlyTimeout(state);
    }
    expect(state.phase).toBe('bidding');
    expect(state.roundNumber).toBe(2);
    expect(state.redealCount).toBeGreaterThanOrEqual(1);
    expect(state.teamScores).toEqual([11, -5]);
    expect(state.roundHistory).toHaveLength(1);
    expect(state.roundHistory[0].voidReason).toBe('all_skipped');
    expect(state.hands).toHaveLength(6);
    for (const hand of state.hands) {
      expect(hand).toHaveLength(9);
    }
    expect(state.hands.map((h) => h.map((c) => c.id))).not.toEqual(initialHandsSnapshot);
  });

  it('handles trump timeout (most-held suit) and play timeout (High-bot legal card)', () => {
    let state = startPureRound(createPureMatchState(4), { nowMs: 1_000 });
    while (state.phase === 'number_only_check') {
      state = applyPureNumberOnlyTimeout(state, { nowMs: 1_000 });
    }
    state = applyPureBid(state, 0, 6, { nowMs: 1_500 });
    state = applyPureHoldExpiry(state, 1_500 + HOLD_MS);

    expect(state.phase).toBe('trump_selection');
    expect(state.highestBid).toBe(6);
    expect(state.highestBidderSeatIndex).toBe(0);

    const expectedMostHeldSuit = chooseBotTrump(state.hands[0], 'medium', 4);
    state = applyPureTrumpTimeout(state);
    expect(state.phase).toBe('playing');
    expect(state.trumpSuit).toBe(expectedMostHeldSuit);
    expect(state.currentTurnSeatIndex).toBe(0);

    const legalBefore = getLegalMoves(state.hands[0], state.currentTrick).map((c) => c.id);
    state = applyPurePlayTimeout(state);
    expect(state.currentTrick).toHaveLength(1);
    expect(legalBefore).toContain(state.currentTrick[0].card.id);
    expect(state.currentTurnSeatIndex).toBe(1);
  });

  it('voids the 13th (last) trick in 4-player mode when both Jokers clash and scores only the first 12 tricks', () => {
    let state: PureMatchState = {
      mode: 4,
      phase: 'playing',
      roundNumber: 1,
      dealerSeatIndex: 3,
      hands: [
        [std('heart', 'A')],
        [joker1],
        [joker2],
        [std('spade', 'K')],
      ],
      currentTurnSeatIndex: 0,
      highestBid: 7,
      highestBidderSeatIndex: 0,
      bidHistory: [
        { seatIndex: 0, bid: 7 },
        { seatIndex: 1, bid: 'skip' },
        { seatIndex: 2, bid: 'skip' },
        { seatIndex: 3, bid: 'skip' },
      ],
      trumpSuit: 'spade',
      trickNumber: 13,
      currentTrick: [],
      playedCards: [],
      lastTrick: null,
      lastTrickVoided: false,
      teamTricks: [6, 6], // 12 tricks played before the 13th
      teamScores: [0, 0],
      roundHistory: [],
      matchWinnerTeam: null,
      redealCount: 0,
    };

    state = applyPureCardPlay(state, 0, 'heart-A');
    state = applyPureCardPlay(state, 1, 'joker-1');
    state = applyPureCardPlay(state, 2, 'joker-2');
    state = applyPureCardPlay(state, 3, 'spade-K');

    expect(state.phase).toBe('round_result');
    expect(state.lastTrick?.trickNumber).toBe(13);
    expect(state.lastTrick?.isVoid).toBe(true);
    expect(state.lastTrick?.reason).toBe('last-trick-joker-clash');
    expect(state.lastTrickVoided).toBe(true);
    // 13th trick was void -> Team A stays at 6 tricks (misses bid of 7 -> -7, Team B -> 0)
    expect(state.teamTricks).toEqual([6, 6]);
    expect(state.teamScores).toEqual([-7, 0]);
    expect(state.roundHistory[0].bidMet).toBe(false);
    expect(state.roundHistory[0].scoreDeltas).toEqual([-7, 0]);
  });
});

describe('Warbringers vs Howlers names, roundOutcomeDecided, and applyPureSkipRound', () => {
  it('maps seats 1,3,5 to Warbringers (0) and seats 2,4,6 to Howlers (1)', () => {
    expect(getTeamForSeat(0)).toBe(0);
    expect(getTeamForSeat(2)).toBe(0);
    expect(getTeamForSeat(4)).toBe(0);
    expect(getTeamName(0)).toBe('Warbringers');

    expect(getTeamForSeat(1)).toBe(1);
    expect(getTeamForSeat(3)).toBe(1);
    expect(getTeamForSeat(5)).toBe(1);
    expect(getTeamName(1)).toBe('Howlers');
  });

  it('evaluates roundOutcomeDecided for 6-player (9 tricks) and 4-player (13 tricks) across both teams', () => {
    // 6-player, Bid 6, biddingTeam = 0 (Warbringers): 6 of 9 won -> decided: true, met: true
    expect(
      roundOutcomeDecided({ mode: 6, highestBid: 6, teamTricks: [6, 2] }, 0),
    ).toEqual({ decided: true, met: true });

    // 6-player, Bid 6, biddingTeam = 0: opponent wins 4 of 9 (4 > 9 - 6) -> decided: true, met: false
    expect(
      roundOutcomeDecided({ mode: 6, highestBid: 6, teamTricks: [4, 4] }, 0),
    ).toEqual({ decided: true, met: false });

    // 6-player, Bid 6, biddingTeam = 0: team 5, opponent 3 of 9 -> decided: false
    expect(
      roundOutcomeDecided({ mode: 6, highestBid: 6, teamTricks: [5, 3] }, 0),
    ).toEqual({ decided: false, met: false });

    // 4-player (13 tricks), biddingTeam = 1 (Howlers), Bid 8:
    // met: Howlers reach 8 -> decided: true, met: true
    expect(
      roundOutcomeDecided({ mode: 4, highestBid: 8, teamTricks: [4, 8] }, 1),
    ).toEqual({ decided: true, met: true });
    // unreachable: Warbringers reach 6 (> 13 - 8 = 5) -> decided: true, met: false
    expect(
      roundOutcomeDecided({ mode: 4, highestBid: 8, teamTricks: [6, 5] }, 1),
    ).toEqual({ decided: true, met: false });
    // still open: Warbringers 5, Howlers 7 -> decided: false
    expect(
      roundOutcomeDecided({ mode: 4, highestBid: 8, teamTricks: [5, 7] }, 1),
    ).toEqual({ decided: false, met: false });
  });

  function makePlayingState(overrides: Partial<PureMatchState>): PureMatchState {
    return {
      mode: 6,
      phase: 'playing',
      roundNumber: 1,
      dealerSeatIndex: 5,
      hands: [[std('spade', 'A')], [std('heart', 'A')], [std('club', 'A')], [std('diamond', 'A')], [std('spade', 'K')], [std('heart', 'K')]],
      currentTurnSeatIndex: 0,
      highestBid: 6,
      highestBidderSeatIndex: 0,
      bidHistory: [{ seatIndex: 0, bid: 6 }],
      trumpSuit: 'spade',
      trickNumber: 8,
      currentTrick: [],
      playedCards: [],
      lastTrick: null,
      lastTrickVoided: false,
      teamTricks: [6, 2],
      teamScores: [5, 3],
      roundHistory: [],
      matchWinnerTeam: null,
      redealCount: 0,
      ...overrides,
    };
  }

  it('scores +bid to bidding team and 0 to opponent with "Skipped (bid met)" when met = true', () => {
    const state = makePlayingState({ mode: 6, highestBid: 6, highestBidderSeatIndex: 0, teamTricks: [6, 2], teamScores: [5, 3] });
    const next = applyPureSkipRound(state);
    expect(next.phase).toBe('round_result');
    expect(next.teamScores).toEqual([11, 3]);
    expect(next.roundHistory[0].bidMet).toBe(true);
    expect(next.roundHistory[0].scoreDeltas).toEqual([6, 0]);
    expect(next.roundHistory[0].skipReason).toBe('Skipped (bid met)');
  });

  it('scores -bid to bidding team and 0 to opponent with "Skipped (bid cannot be met)" when met = false', () => {
    // 4-player mode: Howlers (seat 1) bid 7; Warbringers win 7 of 13 (> 6) -> cannot be met
    const state = makePlayingState({
      mode: 4,
      highestBid: 7,
      highestBidderSeatIndex: 1,
      teamTricks: [7, 5],
      teamScores: [4, 10],
    });
    const next = applyPureSkipRound(state);
    expect(next.phase).toBe('round_result');
    expect(next.teamScores).toEqual([4, 3]);
    expect(next.roundHistory[0].bidMet).toBe(false);
    expect(next.roundHistory[0].scoreDeltas).toEqual([0, -7]);
    expect(next.roundHistory[0].skipReason).toBe('Skipped (bid cannot be met)');
  });

  it('rejects applyPureSkipRound when roundOutcomeDecided is false', () => {
    const open6p = makePlayingState({ mode: 6, highestBid: 6, highestBidderSeatIndex: 0, teamTricks: [5, 3] });
    expect(() => applyPureSkipRound(open6p)).toThrow(/not decided/i);

    const open4p = makePlayingState({ mode: 4, highestBid: 7, highestBidderSeatIndex: 1, teamTricks: [6, 6] });
    expect(() => applyPureSkipRound(open4p)).toThrow(/not decided/i);
  });
});

describe('Number-only hand check (2..10 only), 10s window, sequential seats, and 5-redeal cap', () => {
  const nineNumberHand: Card[] = [
    std('spade', '2'),
    std('spade', '3'),
    std('spade', '4'),
    std('heart', '5'),
    std('heart', '6'),
    std('diamond', '7'),
    std('diamond', '8'),
    std('club', '9'),
    std('club', '10'),
  ];
  const mixedHand6p: Card[] = [
    std('spade', '2'),
    std('spade', '3'),
    std('spade', '4'),
    std('heart', '5'),
    std('heart', '6'),
    std('diamond', '7'),
    std('diamond', '8'),
    std('club', '9'),
    std('spade', 'A'),
  ];
  const thirteenNumberHand: Card[] = [
    std('spade', '2'),
    std('spade', '3'),
    std('spade', '4'),
    std('spade', '5'),
    std('heart', '2'),
    std('heart', '3'),
    std('heart', '4'),
    std('heart', '5'),
    std('diamond', '6'),
    std('diamond', '7'),
    std('club', '8'),
    std('club', '9'),
    std('club', '10'),
  ];

  it('detects 9-card and 13-card number-only hands and rejects Joker or Ace', () => {
    expect(isNumberOnlyHand(nineNumberHand)).toBe(true);
    expect(isNumberOnlyHand([...nineNumberHand.slice(0, 8), joker1])).toBe(false);
    expect(isNumberOnlyHand(mixedHand6p)).toBe(false);
    expect(isNumberOnlyHand(thirteenNumberHand)).toBe(true);
    expect(isNumberOnlyHand([...thirteenNumberHand.slice(0, 12), std('club', 'K')])).toBe(false);

    expect(findFirstNumberOnlySeat([mixedHand6p, nineNumberHand, mixedHand6p])).toBe(1);
    expect(findFirstNumberOnlySeat([mixedHand6p, mixedHand6p])).toBeNull();
  });

  it('dismiss voids the round with number_only_dismissed, keeps scores & dealer order, and deals again', () => {
    const base = createPureMatchState(6, [9, -6]);
    const dealt = startPureRound(base, {
      nowMs: 10_000,
      hands: [mixedHand6p, nineNumberHand, mixedHand6p, mixedHand6p, mixedHand6p, mixedHand6p],
    });
    expect(dealt.phase).toBe('number_only_check');
    expect(dealt.numberOnlySeatIndex).toBe(1);
    expect(dealt.numberOnlyDeadlineMs).toBe(10_000 + NUMBER_ONLY_DECISION_MS);

    // Other seats cannot decide
    expect(() =>
      applyPureNumberOnlyDecision(dealt, 0, 'dismiss', { nowMs: 12_000 }),
    ).toThrow(/only the player/i);

    const redealt = applyPureNumberOnlyDecision(dealt, 1, 'dismiss', {
      nowMs: 12_000,
      nextHands: [mixedHand6p, mixedHand6p, mixedHand6p, mixedHand6p, mixedHand6p, mixedHand6p],
    });
    expect(redealt.phase).toBe('bidding');
    expect(redealt.teamScores).toEqual([9, -6]);
    expect(redealt.roundNumber).toBe(dealt.roundNumber);
    expect(redealt.dealerSeatIndex).toBe(dealt.dealerSeatIndex);
    expect(redealt.roundHistory.at(-1)?.voidReason).toBe('number_only_dismissed');
    expect(redealt.numberOnlyRedealCount).toBe(1);
  });

  it('moves to bidding on Cancel or 10s Timeout', () => {
    const base = createPureMatchState(6);
    const dealt = startPureRound(base, {
      nowMs: 1_000,
      hands: [mixedHand6p, mixedHand6p, nineNumberHand, mixedHand6p, mixedHand6p, mixedHand6p],
    });

    const cancelled = applyPureNumberOnlyDecision(dealt, 2, 'cancel', { nowMs: 4_000 });
    expect(cancelled.phase).toBe('bidding');
    expect(cancelled.numberOnlySeatIndex).toBeNull();
    expect(cancelled.bidPhaseDeadlineMs).toBe(4_000 + BID_PHASE_MAX_MS);

    // Reject late decision after 10s deadline
    expect(() =>
      applyPureNumberOnlyDecision(dealt, 2, 'dismiss', { nowMs: 11_000 }),
    ).toThrow(/expired/i);

    const timedOut = applyPureNumberOnlyTimeout(dealt, { nowMs: 11_000 });
    expect(timedOut.phase).toBe('bidding');
    expect(timedOut.numberOnlySeatIndex).toBeNull();
    expect(timedOut.bidPhaseDeadlineMs).toBe(11_000 + BID_PHASE_MAX_MS);
  });

  it('handles two number-only players sequentially in seat order', () => {
    const base = createPureMatchState(4);
    const dealt = startPureRound(base, {
      nowMs: 1_000,
      hands: [mixedHand6p, thirteenNumberHand, mixedHand6p, thirteenNumberHand],
    });
    expect(dealt.phase).toBe('number_only_check');
    expect(dealt.numberOnlySeatIndex).toBe(1);

    const afterFirstCancel = applyPureNumberOnlyDecision(dealt, 1, 'cancel', { nowMs: 3_000 });
    expect(afterFirstCancel.phase).toBe('number_only_check');
    expect(afterFirstCancel.numberOnlySeatIndex).toBe(3);
    expect(afterFirstCancel.numberOnlyDeadlineMs).toBe(3_000 + NUMBER_ONLY_DECISION_MS);

    const afterSecondTimeout = applyPureNumberOnlyTimeout(afterFirstCancel, { nowMs: 13_000 });
    expect(afterSecondTimeout.phase).toBe('bidding');
    expect(afterSecondTimeout.numberOnlySeatIndex).toBeNull();
  });

  it('enforces the limit of 5 number-only redeals per round before continuing normally', () => {
    let state = startPureRound(createPureMatchState(6), {
      nowMs: 1_000,
      hands: [nineNumberHand, mixedHand6p, mixedHand6p, mixedHand6p, mixedHand6p, mixedHand6p],
    });

    for (let i = 1; i <= NUMBER_ONLY_REDEAL_LIMIT; i += 1) {
      expect(state.phase).toBe('number_only_check');
      state = applyPureNumberOnlyDecision(state, 0, 'dismiss', {
        nowMs: 1_000 + i * 1_000,
        nextHands: [nineNumberHand, mixedHand6p, mixedHand6p, mixedHand6p, mixedHand6p, mixedHand6p],
      });
    }

    // After 5th redeal, limit reached -> continues directly to bidding even with a number-only hand
    expect(state.numberOnlyRedealCount).toBe(NUMBER_ONLY_REDEAL_LIMIT);
    expect(state.phase).toBe('bidding');
  });
});

describe('Joker-only hand deadlock lead rule', () => {
  it('rejects leading with a Joker when a non-Joker exists, and accepts Joker lead when Jokers-only', () => {
    const mixed: Card[] = [joker1, std('spade', '7')];
    expect(getLegalMoves(mixed, []).map((c) => c.id)).toEqual(['spade-7']);

    const jokersOnly: Card[] = [joker1];
    expect(getLegalMoves(jokersOnly, []).map((c) => c.id)).toEqual(['joker-1']);
  });

  it('voids a mid-round deadlock trick (deadlock=true, no winner, no trick win, no score) and advances leader in turn order', () => {
    let state: PureMatchState = {
      mode: 6,
      phase: 'playing',
      roundNumber: 1,
      dealerSeatIndex: 5,
      hands: [
        [std('spade', '2'), std('spade', '3')],
        [std('heart', '2'), std('heart', '3')],
        [joker1, joker2],
        [std('club', '2'), std('club', '3')],
        [std('diamond', '2'), std('diamond', '3')],
        [std('spade', '4'), std('spade', '5')],
      ],
      currentTurnSeatIndex: 2,
      highestBid: 5,
      highestBidderSeatIndex: 0,
      bidHistory: [{ seatIndex: 0, bid: 5 }],
      trumpSuit: 'spade',
      trickNumber: 8,
      currentTrick: [],
      playedCards: [],
      lastTrick: null,
      lastTrickVoided: false,
      teamTricks: [4, 3],
      teamScores: [6, 0],
      roundHistory: [],
      matchWinnerTeam: null,
      redealCount: 0,
    };

    // Seat 2 leads Joker-only hand -> completes trick 8 across seats 2..1
    state = applyPureCardPlay(state, 2, 'joker-1');
    state = applyPureCardPlay(state, 3, 'club-2');
    state = applyPureCardPlay(state, 4, 'diamond-2');
    state = applyPureCardPlay(state, 5, 'spade-4');
    state = applyPureCardPlay(state, 0, 'spade-2');
    state = applyPureCardPlay(state, 1, 'heart-2');

    expect(state.phase).toBe('playing');
    expect(state.trickNumber).toBe(9);
    expect(state.lastTrick?.deadlock).toBe(true);
    expect(state.lastTrick?.isVoid).toBe(true);
    expect(state.lastTrick?.winnerSeatIndex).toBeNull();
    expect(state.lastTrick?.winnerTeam).toBeNull();
    expect(state.lastTrick?.reason).toBe('joker-lead-deadlock');
    expect(state.teamTricks).toEqual([4, 3]);
    expect(state.teamScores).toEqual([6, 0]);
    // Next leader in turn order after Seat 2 is Seat 3
    expect(state.currentTurnSeatIndex).toBe(3);
  });

  it('ends the round on a last-trick deadlock and scores bid on actual tricks won (9 tricks, bid 5, 4-4 -> -5 and 0)', () => {
    let state: PureMatchState = {
      mode: 6,
      phase: 'playing',
      roundNumber: 1,
      dealerSeatIndex: 5,
      hands: [
        [joker1],
        [std('heart', 'A')],
        [std('club', 'A')],
        [std('diamond', 'A')],
        [std('spade', 'K')],
        [std('heart', 'K')],
      ],
      currentTurnSeatIndex: 0,
      highestBid: 5,
      highestBidderSeatIndex: 0,
      bidHistory: [{ seatIndex: 0, bid: 5 }],
      trumpSuit: 'spade',
      trickNumber: 9,
      currentTrick: [],
      playedCards: [],
      lastTrick: null,
      lastTrickVoided: false,
      teamTricks: [4, 4],
      teamScores: [0, 0],
      roundHistory: [],
      matchWinnerTeam: null,
      redealCount: 0,
    };

    state = applyPureCardPlay(state, 0, 'joker-1');
    state = applyPureCardPlay(state, 1, 'heart-A');
    state = applyPureCardPlay(state, 2, 'club-A');
    state = applyPureCardPlay(state, 3, 'diamond-A');
    state = applyPureCardPlay(state, 4, 'spade-K');
    state = applyPureCardPlay(state, 5, 'heart-K');

    expect(state.phase).toBe('round_result');
    expect(state.lastTrick?.deadlock).toBe(true);
    expect(state.lastTrick?.winnerSeatIndex).toBeNull();
    expect(state.teamTricks).toEqual([4, 4]);
    expect(state.teamScores).toEqual([-5, 0]);
    expect(state.roundHistory[0].bidMet).toBe(false);
    expect(state.roundHistory[0].scoreDeltas).toEqual([-5, 0]);
  });

  it('ensures timeout auto-play and all bot levels never lead a Joker unless Jokers-only', () => {
    const base: PureMatchState = {
      mode: 4,
      phase: 'playing',
      roundNumber: 1,
      dealerSeatIndex: 3,
      hands: [
        [joker1, std('club', '3')],
        [std('heart', '9')],
        [std('diamond', '9')],
        [std('spade', '9')],
      ],
      currentTurnSeatIndex: 0,
      highestBid: 5,
      highestBidderSeatIndex: 0,
      bidHistory: [{ seatIndex: 0, bid: 5 }],
      trumpSuit: 'spade',
      trickNumber: 13,
      currentTrick: [],
      playedCards: [],
      lastTrick: null,
      lastTrickVoided: false,
      teamTricks: [6, 6],
      teamScores: [0, 0],
      roundHistory: [],
      matchWinnerTeam: null,
      redealCount: 0,
    };

    for (const difficulty of ['easy', 'medium', 'high'] as const) {
      const botChoice = chooseBotCard({
        hand: base.hands[0],
        currentTrick: [],
        trumpSuit: 'spade',
        seatIndex: 0,
        mode: 4,
        trickNumber: 13,
        teamTricks: [6, 6],
        biddingTeam: 0,
        bidAmount: 5,
        difficulty,
      });
      expect(botChoice.id).toBe('club-3');
    }

    const afterTimeoutNonJoker = applyPurePlayTimeout(base);
    expect(afterTimeoutNonJoker.currentTrick[0].card.id).toBe('club-3');

    const jokersOnlyState: PureMatchState = {
      ...base,
      hands: [[joker1], [std('heart', '9')], [std('diamond', '9')], [std('spade', '9')]],
    };
    const afterTimeoutDeadlock = applyPurePlayTimeout(jokersOnlyState);
    expect(afterTimeoutDeadlock.currentTrick[0].card.id).toBe('joker-1');
  });
});

describe('Single Joker per non-last trick rule', () => {
  it('non-last trick: first Joker accepted, second Joker rejected when non-Joker exists, led-suit non-Joker still playable', () => {
    const handWithBoth = [joker2, std('heart', '5'), std('club', '9')];
    const trickWithJoker = [
      { seatIndex: 0, card: std('heart', 'A') },
      { seatIndex: 1, card: joker1 },
    ];

    // Non-last trick (isLastTrick = false): Joker 2 excluded, led-suit Heart 5 is legal
    const legal = getLegalMoves(handWithBoth, trickWithJoker, false);
    expect(legal.map((c) => c.id)).toEqual(['heart-5']);

    // Void in led suit with Joker 2 + Club 9: Joker 2 excluded, Club 9 is legal
    const voidHandWithJoker = [joker2, std('club', '9')];
    expect(getLegalMoves(voidHandWithJoker, trickWithJoker, false).map((c) => c.id)).toEqual(['club-9']);

    // In applyPureCardPlay on trick 1 (non-last), first Joker accepted, second Joker rejected
    let state: PureMatchState = {
      mode: 4,
      phase: 'playing',
      roundNumber: 1,
      dealerSeatIndex: 3,
      hands: [
        [std('heart', 'A'), std('club', '2')],
        [joker1, std('heart', '2')],
        [joker2, std('heart', '5')],
        [std('heart', 'K'), std('diamond', '2')],
      ],
      currentTurnSeatIndex: 0,
      highestBid: 5,
      highestBidderSeatIndex: 0,
      bidHistory: [{ seatIndex: 0, bid: 5 }],
      trumpSuit: 'spade',
      trickNumber: 1,
      currentTrick: [],
      playedCards: [],
      lastTrick: null,
      lastTrickVoided: false,
      teamTricks: [0, 0],
      teamScores: [0, 0],
      roundHistory: [],
      matchWinnerTeam: null,
      redealCount: 0,
    };

    state = applyPureCardPlay(state, 0, 'heart-A');
    state = applyPureCardPlay(state, 1, 'joker-1');
    expect(() => applyPureCardPlay(state, 2, 'joker-2')).toThrow(/not a legal play/i);

    // Led-suit non-Joker card is accepted and first Joker wins the trick
    state = applyPureCardPlay(state, 2, 'heart-5');
    state = applyPureCardPlay(state, 3, 'heart-K');
    expect(state.lastTrick?.winnerSeatIndex).toBe(1);
    expect(state.lastTrick?.reason).toBe('joker');
  });

  it('last trick: two Jokers from different players are accepted and trick is void', () => {
    const handWithBoth = [joker2, std('heart', '5')];
    const trickWithJoker = [
      { seatIndex: 0, card: std('heart', 'A') },
      { seatIndex: 1, card: joker1 },
    ];

    const legalLast = getLegalMoves(handWithBoth, trickWithJoker, true);
    expect(legalLast.map((c) => c.id)).toEqual(['heart-5', 'joker-2']);

    let state: PureMatchState = {
      mode: 4,
      phase: 'playing',
      roundNumber: 1,
      dealerSeatIndex: 3,
      hands: [
        [std('heart', 'A')],
        [joker1],
        [joker2],
        [std('heart', 'K')],
      ],
      currentTurnSeatIndex: 0,
      highestBid: 5,
      highestBidderSeatIndex: 0,
      bidHistory: [{ seatIndex: 0, bid: 5 }],
      trumpSuit: 'spade',
      trickNumber: 13,
      currentTrick: [],
      playedCards: [],
      lastTrick: null,
      lastTrickVoided: false,
      teamTricks: [4, 8],
      teamScores: [0, 0],
      roundHistory: [],
      matchWinnerTeam: null,
      redealCount: 0,
    };

    state = applyPureCardPlay(state, 0, 'heart-A');
    state = applyPureCardPlay(state, 1, 'joker-1');
    state = applyPureCardPlay(state, 2, 'joker-2');
    state = applyPureCardPlay(state, 3, 'heart-K');
    expect(state.phase).toBe('round_result');
    expect(state.lastTrick?.isVoid).toBe(true);
    expect(state.lastTrick?.reason).toBe('last-trick-joker-clash');
  });

  it('Rule 5: player with only Jokers following in a non-last trick can play one with no effect', () => {
    const trickWithJoker = [
      { seatIndex: 0, card: std('heart', 'A') },
      { seatIndex: 1, card: joker1 },
    ];
    expect(getLegalMoves([joker2], trickWithJoker, false).map((c) => c.id)).toEqual(['joker-2']);

    let state: PureMatchState = {
      mode: 4,
      phase: 'playing',
      roundNumber: 1,
      dealerSeatIndex: 3,
      hands: [
        [std('heart', 'A'), std('club', '2')],
        [joker1, std('heart', '2')],
        [joker2],
        [std('heart', 'K'), std('diamond', '2')],
      ],
      currentTurnSeatIndex: 0,
      highestBid: 5,
      highestBidderSeatIndex: 0,
      bidHistory: [{ seatIndex: 0, bid: 5 }],
      trumpSuit: 'spade',
      trickNumber: 1,
      currentTrick: [],
      playedCards: [],
      lastTrick: null,
      lastTrickVoided: false,
      teamTricks: [0, 0],
      teamScores: [0, 0],
      roundHistory: [],
      matchWinnerTeam: null,
      redealCount: 0,
    };

    state = applyPureCardPlay(state, 0, 'heart-A');
    state = applyPureCardPlay(state, 1, 'joker-1');
    state = applyPureCardPlay(state, 2, 'joker-2');
    state = applyPureCardPlay(state, 3, 'heart-K');
    expect(state.lastTrick?.winnerSeatIndex).toBe(1);
    expect(state.lastTrick?.isVoid).toBe(false);
    expect(state.lastTrick?.reason).toBe('joker');
  });

  it('timeout auto-play and all bot levels never play a second Joker in a non-last trick unless Rule 5 applies', () => {
    const state: PureMatchState = {
      mode: 4,
      phase: 'playing',
      roundNumber: 1,
      dealerSeatIndex: 3,
      hands: [
        [std('club', '2')],
        [std('heart', '2')],
        [joker2, std('heart', '5')],
        [std('diamond', '2')],
      ],
      currentTurnSeatIndex: 2,
      highestBid: 5,
      highestBidderSeatIndex: 0,
      bidHistory: [{ seatIndex: 0, bid: 5 }],
      trumpSuit: 'spade',
      trickNumber: 2,
      currentTrick: [
        { seatIndex: 0, card: std('heart', 'A') },
        { seatIndex: 1, card: joker1 },
      ],
      playedCards: [],
      lastTrick: null,
      lastTrickVoided: false,
      teamTricks: [1, 0],
      teamScores: [0, 0],
      roundHistory: [],
      matchWinnerTeam: null,
      redealCount: 0,
    };

    for (const difficulty of ['easy', 'medium', 'high'] as const) {
      const choice = chooseBotCard({
        hand: state.hands[2],
        currentTrick: state.currentTrick,
        trumpSuit: 'spade',
        seatIndex: 2,
        mode: 4,
        trickNumber: 2,
        teamTricks: [1, 0],
        biddingTeam: 0,
        bidAmount: 5,
        difficulty,
      });
      expect(choice.id).toBe('heart-5');
    }

    const afterTimeout = applyPurePlayTimeout(state);
    expect(afterTimeout.currentTrick[2].card.id).toBe('heart-5');
  });
});

describe('Team surrender vote & scoring rules', () => {
  function make6SeatPlayingState(overrides: Partial<PureMatchState> = {}): PureMatchState {
    const suits = ['spade', 'heart', 'diamond', 'club'] as const;
    return {
      mode: 6,
      phase: 'playing',
      roundNumber: 1,
      dealerSeatIndex: 5,
      hands: Array.from({ length: 6 }, (_, idx) =>
        (['2', '3', '4', '5', '6', '7', '8', '9', 'A'] as const).map((rank, j) => ({
          id: `${suits[(idx + j) % 4]}-${rank}-m${idx}-${j}`,
          kind: 'standard' as const,
          suit: suits[(idx + j) % 4],
          rank,
        })),
      ),
      currentTurnSeatIndex: 0,
      turnDeadlineMs: 11_000,
      holdUntil: null,
      biddingStartedAtMs: null,
      bidPhaseDeadlineMs: null,
      botSeats: [],
      surrenderState: null,
      paused: false,
      pausedRemainingTimers: null,
      highestBid: 5,
      highestBidderSeatIndex: 0, // Seat 0 = Warbringers (Team 0)
      bidHistory: [{ seatIndex: 0, bid: 5 }],
      trumpSuit: 'spade',
      trickNumber: 1,
      currentTrick: [],
      playedCards: [],
      lastTrick: null,
      lastTrickVoided: false,
      teamTricks: [0, 0],
      teamScores: [0, 0],
      roundHistory: [],
      matchWinnerTeam: null,
      redealCount: 0,
      ...overrides,
    };
  }

  it('rejects startSurrender from the bidding team and rejects surrenderScore for bidding team', () => {
    const base = make6SeatPlayingState({ highestBid: 5, highestBidderSeatIndex: 0 });
    expect(() => startSurrender(base, 0, { nowMs: 1_000 })).toThrow(
      'Your team made the bid and cannot surrender',
    );
    expect(() => startSurrender(base, 2, { nowMs: 1_000 })).toThrow(
      'Your team made the bid and cannot surrender',
    );
    expect(() => surrenderScore(base, 0)).toThrow(
      'Your team made the bid and cannot surrender',
    );
  });

  it('6-player: Bid 5 by Warbringers, Howlers start surrender (starter is Yes) + two more Yes: Warbringers +5, Howlers 0', () => {
    const base = make6SeatPlayingState({ highestBid: 5, highestBidderSeatIndex: 0 });
    expect(surrenderScore(base, 1)).toEqual([5, 0]);

    let s = startSurrender(base, 1, { nowMs: 1_000 });
    expect(s.paused).toBe(true);
    expect(s.surrenderState?.team).toBe(1);
    expect(s.surrenderState?.votes).toEqual({
      1: 'yes',
      3: 'pending',
      5: 'pending',
    });

    // Starter (already Yes) cannot vote again
    expect(() => castSurrenderVote(s, 1, 'yes', { nowMs: 1_500 })).toThrow(
      /pending human/i,
    );

    s = castSurrenderVote(s, 3, 'yes', { nowMs: 3_000 });
    expect(s.paused).toBe(true);
    s = castSurrenderVote(s, 5, 'yes', { nowMs: 4_000 });

    expect(s.phase).toBe('round_result');
    expect(s.paused).toBe(false);
    expect(s.surrenderState).toBeNull();
    expect(s.teamScores).toEqual([5, 0]);
    expect(s.roundHistory[0].scoreDeltas).toEqual([5, 0]);
    expect(s.roundHistory[0].surrenderLabel).toBe('Surrendered by Howlers');
  });

  it('4-player: Bid 5 by Warbringers, Howlers start surrender (starter is Yes) + one more Yes: Warbringers +5, Howlers 0', () => {
    const base4 = make6SeatPlayingState({
      mode: 4,
      hands: make6SeatPlayingState().hands.slice(0, 4),
      highestBid: 5,
      highestBidderSeatIndex: 0, // Seat 0 = Warbringers
    });

    let s = startSurrender(base4, 1, { nowMs: 1_000 });
    expect(s.paused).toBe(true);
    expect(s.surrenderState?.votes).toEqual({
      1: 'yes',
      3: 'pending',
    });

    s = castSurrenderVote(s, 3, 'yes', { nowMs: 2_000 });
    expect(s.phase).toBe('round_result');
    expect(s.paused).toBe(false);
    expect(s.teamScores).toEqual([5, 0]);
    expect(s.roundHistory[0].surrenderLabel).toBe('Surrendered by Howlers');
  });

  it('Bid 6 by Howlers, Warbringers surrender: Howlers +6, Warbringers 0 (independent of tricks won)', () => {
    const base = make6SeatPlayingState({
      highestBid: 6,
      highestBidderSeatIndex: 1, // Howlers bid 6
      teamTricks: [6, 1], // Warbringers ahead in tricks
    });
    expect(surrenderScore(base, 0)).toEqual([0, 6]);

    let s = startSurrender(base, 2, { nowMs: 1_000 });
    expect(s.surrenderState?.votes).toEqual({
      0: 'pending',
      2: 'yes',
      4: 'pending',
    });
    s = castSurrenderVote(s, 0, 'yes', { nowMs: 2_000 });
    expect(s.paused).toBe(true);
    s = castSurrenderVote(s, 4, 'yes', { nowMs: 4_000 });

    expect(s.phase).toBe('round_result');
    expect(s.teamScores).toEqual([0, 6]);
    expect(s.roundHistory[0].surrenderLabel).toBe('Surrendered by Warbringers');
  });

  it('vote passes only when every member is Yes; any No cancels and resumes timers from where they stopped', () => {
    const base = make6SeatPlayingState({
      phase: 'bidding',
      highestBid: 5,
      highestBidderSeatIndex: 0,
      holdUntil: 15_000,
      bidPhaseDeadlineMs: 25_000,
      biddingStartedAtMs: 5_000,
      turnDeadlineMs: 17_000,
    });

    // Open vote at t = 10_000 -> hold has 5_000ms left, cap has 15_000ms left, turn has 7_000ms left
    let s = startSurrender(base, 1, { nowMs: 10_000 });
    expect(s.surrenderState?.votes[1]).toBe('yes');
    s = castSurrenderVote(s, 3, 'yes', { nowMs: 12_000 });
    expect(s.paused).toBe(true);

    // 3rd teammate votes No at t = 16_000 (paused for 6_000ms) -> cancelled, timers resume from remaining ms
    s = castSurrenderVote(s, 5, 'no', { nowMs: 16_000 });
    expect(s.paused).toBe(false);
    expect(s.surrenderState).toBeNull();
    expect(s.phase).toBe('bidding');
    expect(s.holdUntil).toBe(21_000); // 16_000 + 5_000
    expect(s.bidPhaseDeadlineMs).toBe(31_000); // 16_000 + 15_000
    expect(s.turnDeadlineMs).toBe(23_000); // 16_000 + 7_000
    expect(s.biddingStartedAtMs).toBe(11_000); // 5_000 + 6_000
  });

  it('15-second timeout with any member not Yes cancels surrender and resumes timers', () => {
    expect(SURRENDER_VOTE_MS).toBe(15_000);
    const base = make6SeatPlayingState({ turnDeadlineMs: 18_000 });
    let s = startSurrender(base, 1, { nowMs: 10_000 });
    expect(s.surrenderState?.deadlineAt).toBe(25_000);

    s = castSurrenderVote(s, 3, 'yes', { nowMs: 12_000 });
    expect(() => applySurrenderTimeout(s, { nowMs: 24_999 })).toThrow(/not expired/i);

    // At t = 25_000 (15s elapsed), surrender is cancelled and 8_000ms turn timer resumes to 33_000
    s = applySurrenderTimeout(s, { nowMs: 25_000 });
    expect(s.paused).toBe(false);
    expect(s.surrenderState).toBeNull();
    expect(s.turnDeadlineMs).toBe(33_000);
  });

  it('sets bot teammates to Yes automatically when the vote opens', () => {
    // 2 humans (seats 1, 3) + 1 bot (seat 5) -> bot is yes at open, remaining human (seat 3) still pending
    const baseWithOneBot = make6SeatPlayingState({
      botSeats: [5],
    });
    let s = startSurrender(baseWithOneBot, 1, { nowMs: 1_000, botSeats: [5] });
    expect(s.paused).toBe(true);
    expect(s.surrenderState?.votes).toEqual({
      1: 'yes',
      3: 'pending',
      5: 'yes',
    });
    s = castSurrenderVote(s, 3, 'yes', { nowMs: 2_000 });
    expect(s.phase).toBe('round_result');
    expect(s.teamScores).toEqual([5, 0]);

    // 1 human (seat 1) + 2 bots (seats 3, 5) -> starter + bots are all Yes, resolves at once
    const baseWithTwoBots = make6SeatPlayingState({
      botSeats: [3, 5],
    });
    const immediate = startSurrender(baseWithTwoBots, 1, { nowMs: 1_000, botSeats: [3, 5] });
    expect(immediate.phase).toBe('round_result');
    expect(immediate.teamScores).toEqual([5, 0]);
  });

  it('rejects opposing team votes, rejects duplicate surrender votes, rejects starting after round end, and rejects play/bid/pass/emoji while paused', () => {
    const playingState = make6SeatPlayingState();
    const pausedPlaying = startSurrender(playingState, 1, { nowMs: 1_000 });

    // Opposing team vote rejected
    expect(() =>
      castSurrenderVote(pausedPlaying, 0, 'yes', { nowMs: 2_000 }),
    ).toThrow(/only members of the surrendering team/i);

    // Only one surrender vote can be open at a time (even from non-bidding seat)
    expect(() => startSurrender(pausedPlaying, 3, { nowMs: 2_000 })).toThrow(
      /already open/i,
    );

    // Play and emoji rejected while paused
    const legalCard = playingState.hands[0][0].id;
    expect(() => applyPureCardPlay(pausedPlaying, 0, legalCard)).toThrow(
      'Surrender vote in progress',
    );
    expect(() => assertNotPaused(pausedPlaying)).toThrow(
      'Surrender vote in progress',
    );

    // Bid and pass rejected while paused during bidding
    const biddingState = make6SeatPlayingState({
      phase: 'bidding',
      highestBid: 5,
      highestBidderSeatIndex: 0,
      holdUntil: 15_000,
      bidPhaseDeadlineMs: 25_000,
    });
    const pausedBidding = startSurrender(biddingState, 1, { nowMs: 5_000 });
    expect(() => applyPureBid(pausedBidding, 2, 6, { nowMs: 6_000 })).toThrow(
      'Surrender vote in progress',
    );
    expect(() =>
      applyPureBid(pausedBidding, 2, 'pass', { nowMs: 6_000 }),
    ).toThrow('Surrender vote in progress');

    // Cannot start after the round has ended
    const endedState = make6SeatPlayingState({ phase: 'round_result' });
    expect(() => startSurrender(endedState, 1)).toThrow(/after the round has ended/i);
  });
});
