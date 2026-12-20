import { RANK_VALUES } from './deck.js';
import type {
  BidAction,
  Card,
  GameMode,
  PlayedCard,
  StandardCard,
  Suit,
  TeamId,
} from './types.js';

export const VALID_BIDS = [5, 6, 7, 8, 9] as const;

export const BID_TURN_MS = 10_000;
export const TRUMP_SELECTION_MS = 15_000;
export const PLAY_TURN_MS = 10_000;
export const TARGET_WIN_SCORE = 21;
export const TARGET_LOSS_SCORE = -21;

export function getTeamForSeat(seatIndex: number): TeamId {
  return (seatIndex % 2 === 0 ? 0 : 1) as TeamId;
}

export function getTotalTricksPerRound(mode: GameMode): number {
  return mode === 6 ? 9 : 13;
}

export function getValidBids(highestBid: number | null): number[] {
  if (highestBid === null) {
    return [...VALID_BIDS];
  }
  return VALID_BIDS.filter((bid) => bid > highestBid);
}

/**
 * Returns the latest bidding action submitted by a given seat in the current round.
 */
export function getSeatBidStatus(
  bidHistory: readonly BidAction[],
  seatIndex: number,
): BidAction | null {
  for (let i = bidHistory.length - 1; i >= 0; i -= 1) {
    if (bidHistory[i].seatIndex === seatIndex) {
      return bidHistory[i];
    }
  }
  return null;
}

/**
 * Returns true if every seat (0 .. mode - 1) has submitted at least one bid or pass.
 */
export function haveAllSeatsBid(
  bidHistory: readonly BidAction[],
  mode: GameMode,
): boolean {
  const seen = new Set<number>();
  for (const action of bidHistory) {
    if (action.seatIndex >= 0 && action.seatIndex < mode) {
      seen.add(action.seatIndex);
    }
  }
  return seen.size >= mode;
}

/**
 * Resolves the winning bid across all current seat submissions.
 * [ASSUMED] When two or more players submit the same highest value, the tie is broken
 * by the earlier submission time (`submittedAtMs`, with `submissionOrder` for sub-ms ties).
 */
export function resolveHighestBid(bidHistory: readonly BidAction[]): {
  highestBid: number | null;
  highestBidderSeatIndex: number | null;
} {
  const latestBySeat = new Map<
    number,
    { bid: number | 'skip'; submittedAtMs?: number; order: number }
  >();

  for (let i = 0; i < bidHistory.length; i += 1) {
    const entry = bidHistory[i];
    latestBySeat.set(entry.seatIndex, {
      bid: entry.bid,
      submittedAtMs: entry.submittedAtMs,
      order: entry.submissionOrder ?? i,
    });
  }

  let bestSeat: number | null = null;
  let bestBid: number | null = null;
  let bestTime: number | undefined;
  let bestOrder = Number.MAX_SAFE_INTEGER;

  for (const [seatIndex, info] of latestBySeat.entries()) {
    if (typeof info.bid !== 'number') {
      continue;
    }
    if (bestBid === null || info.bid > bestBid) {
      bestSeat = seatIndex;
      bestBid = info.bid;
      bestTime = info.submittedAtMs;
      bestOrder = info.order;
      continue;
    }
    if (info.bid === bestBid) {
      // [ASSUMED] Equal highest bid: earlier submission time wins.
      const candidateEarlier =
        info.submittedAtMs !== undefined &&
        bestTime !== undefined &&
        info.submittedAtMs !== bestTime
          ? info.submittedAtMs < bestTime
          : info.order < bestOrder;
      if (candidateEarlier) {
        bestSeat = seatIndex;
        bestTime = info.submittedAtMs;
        bestOrder = info.order;
      }
    }
  }

  return {
    highestBid: bestBid,
    highestBidderSeatIndex: bestSeat,
  };
}

export function getLedSuit(currentTrick: readonly PlayedCard[]): Suit | null {
  if (currentTrick.length === 0) {
    return null;
  }
  const firstCard = currentTrick[0].card;
  return firstCard.kind === 'standard' ? firstCard.suit : null;
}

export function getLegalMoves(
  hand: readonly Card[],
  currentTrick: readonly PlayedCard[],
): Card[] {
  if (currentTrick.length === 0) {
    // Leading a trick: Jokers cannot be led while any non-Joker card exists in hand.
    const nonJokers = hand.filter((card) => card.kind !== 'joker');
    if (nonJokers.length > 0) {
      return nonJokers;
    }
    // [ASSUMED] Fallback: if only Jokers remain when leading, allow leading a Joker to avoid deadlock.
    return [...hand];
  }

  const ledSuit = getLedSuit(currentTrick);
  // If a Joker led the trick (via Joker-only fallback), there is no suit to follow; any card is legal.
  if (ledSuit === null) {
    return [...hand];
  }

  const matchingSuitCards = hand.filter(
    (card) => card.kind === 'standard' && card.suit === ledSuit,
  );

  if (matchingSuitCards.length > 0) {
    // Must follow led suit OR play a Joker ("wish").
    const jokers = hand.filter((card) => card.kind === 'joker');
    return [...matchingSuitCards, ...jokers];
  }

  // No card of the led suit -> may play any card (trump or off-suit or Joker).
  return [...hand];
}

export interface TrickEvaluation {
  winnerSeatIndex: number | null;
  winnerTeam: TeamId | null;
  isVoid: boolean;
  reason: 'joker' | 'last-trick-joker-clash' | 'trump' | 'led-suit';
}

export function determineTrickWinner(
  trick: readonly PlayedCard[],
  trumpSuit: Suit,
  isLastTrick: boolean,
): TrickEvaluation {
  if (trick.length === 0) {
    throw new Error('Cannot determine winner of an empty trick.');
  }

  const jokerPlays = trick.filter((play) => play.card.kind === 'joker');

  if (isLastTrick && jokerPlays.length >= 2) {
    return {
      winnerSeatIndex: null,
      winnerTeam: null,
      isVoid: true,
      reason: 'last-trick-joker-clash',
    };
  }

  if (jokerPlays.length >= 1) {
    const firstJoker = jokerPlays[0];
    return {
      winnerSeatIndex: firstJoker.seatIndex,
      winnerTeam: getTeamForSeat(firstJoker.seatIndex),
      isVoid: false,
      reason: 'joker',
    };
  }

  const standardPlays = trick as ReadonlyArray<{
    seatIndex: number;
    card: StandardCard;
  }>;

  const trumpPlays = standardPlays.filter((play) => play.card.suit === trumpSuit);
  if (trumpPlays.length > 0) {
    const bestTrump = pickHighestRanked(trumpPlays);
    return {
      winnerSeatIndex: bestTrump.seatIndex,
      winnerTeam: getTeamForSeat(bestTrump.seatIndex),
      isVoid: false,
      reason: 'trump',
    };
  }

  const ledSuit = standardPlays[0].card.suit;
  const ledSuitPlays = standardPlays.filter((play) => play.card.suit === ledSuit);
  const bestLed = pickHighestRanked(ledSuitPlays);
  return {
    winnerSeatIndex: bestLed.seatIndex,
    winnerTeam: getTeamForSeat(bestLed.seatIndex),
    isVoid: false,
    reason: 'led-suit',
  };
}

function pickHighestRanked(
  plays: ReadonlyArray<{ seatIndex: number; card: StandardCard }>,
): { seatIndex: number; card: StandardCard } {
  let best = plays[0];
  for (let i = 1; i < plays.length; i += 1) {
    if (RANK_VALUES[plays[i].card.rank] > RANK_VALUES[best.card.rank]) {
      best = plays[i];
    }
  }
  return best;
}

export interface RoundScoreOutcome {
  bidMet: boolean;
  scoreDeltas: [number, number];
}

export function computeRoundScore(
  biddingTeam: TeamId,
  bidAmount: number,
  teamTricks: readonly [number, number],
): RoundScoreOutcome {
  const bidMet = teamTricks[biddingTeam] >= bidAmount;
  const delta = bidMet ? bidAmount : -bidAmount;
  const scoreDeltas: [number, number] = biddingTeam === 0 ? [delta, 0] : [0, delta];
  return { bidMet, scoreDeltas };
}

export function checkMatchWinner(teamScores: readonly [number, number]): TeamId | null {
  if (teamScores[0] >= TARGET_WIN_SCORE || teamScores[1] <= TARGET_LOSS_SCORE) {
    return 0;
  }
  if (teamScores[1] >= TARGET_WIN_SCORE || teamScores[0] <= TARGET_LOSS_SCORE) {
    return 1;
  }
  return null;
}
