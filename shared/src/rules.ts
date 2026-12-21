import { RANK_VALUES } from './deck.js';
import type {
  BidAction,
  Card,
  GameMode,
  PlayedCard,
  PlayerBidState,
  StandardCard,
  Suit,
  TeamId,
} from './types.js';

export const VALID_BIDS = [5, 6, 7, 8, 9] as const;

export const HOLD_MS = 8_000;
/** Maximum total duration of the simultaneous bidding phase before bidding closes. */
export const BID_PHASE_MAX_MS = 20_000;
/** [ASSUMED] Delay after bidding starts before bots may place their first bid. */
export const BOT_BID_FIRST_DELAY_MS = 5_000;
export const BID_TURN_MS = 10_000;
export const TRUMP_SELECTION_MS = 15_000;
export const PLAY_TURN_MS = 10_000;
/** 15-second timer for a team surrender vote. */
export const SURRENDER_VOTE_MS = 15_000;
/** 10-second decision window when a player is dealt a number-only hand (2..10 only). */
export const NUMBER_ONLY_DECISION_MS = 10_000;
/** [ASSUMED] Maximum number-only hand redeals per round before continuing normally. */
export const NUMBER_ONLY_REDEAL_LIMIT = 5;
export const TARGET_WIN_SCORE = 21;
export const TARGET_LOSS_SCORE = -21;

const NUMBER_CARD_RANKS = new Set<string>([
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
]);

/**
 * Returns true when every card in the hand is a number card (2..10 of any suit; no J, Q, K, A, or Joker).
 */
export function isNumberOnlyHand(hand: readonly Card[]): boolean {
  return (
    hand.length > 0 &&
    hand.every(
      (card) => card.kind === 'standard' && NUMBER_CARD_RANKS.has(card.rank),
    )
  );
}

/**
 * Finds the first player (in ascending seat order from `startSeatIndex`) holding a number-only hand.
 */
export function findFirstNumberOnlySeat(
  hands: readonly (readonly Card[])[],
  startSeatIndex = 0,
): number | null {
  for (let seatIndex = Math.max(0, startSeatIndex); seatIndex < hands.length; seatIndex += 1) {
    if (isNumberOnlyHand(hands[seatIndex])) {
      return seatIndex;
    }
  }
  return null;
}

export function getTeamForSeat(seatIndex: number): TeamId {
  return (seatIndex % 2 === 0 ? 0 : 1) as TeamId;
}

export const TEAM_NAMES: Record<TeamId, string> = {
  0: 'Warbringers',
  1: 'Howlers',
};

export function getTeamName(team: TeamId): string {
  return TEAM_NAMES[team];
}

export function getTotalTricksPerRound(mode: GameMode): number {
  return mode === 6 ? 9 : 13;
}

export interface RoundOutcomeDecision {
  decided: boolean;
  met: boolean;
}

export function roundOutcomeDecided(
  state: {
    mode: GameMode;
    highestBid: number | null;
    teamTricks: readonly [number, number];
  },
  biddingTeam: TeamId,
): RoundOutcomeDecision {
  if (state.highestBid === null) {
    return { decided: false, met: false };
  }
  const totalTricks = getTotalTricksPerRound(state.mode);
  const biddingTeamTricks = state.teamTricks[biddingTeam];
  const opponentTeam = (biddingTeam === 0 ? 1 : 0) as TeamId;
  const opponentTricks = state.teamTricks[opponentTeam];

  if (biddingTeamTricks >= state.highestBid) {
    return { decided: true, met: true };
  }
  if (opponentTricks > totalTricks - state.highestBid) {
    return { decided: true, met: false };
  }
  return { decided: false, met: false };
}

export function getValidBids(highestBid: number | null): number[] {
  if (highestBid === null) {
    return [...VALID_BIDS];
  }
  return VALID_BIDS.filter((bid) => bid > highestBid);
}

/**
 * Valid bid choices for a seat under the raise-relative-to-own-bid rule:
 * - Passed players cannot bid.
 * - First-time bidders (ownBid === 0) can bid >= highestBid (or 5..9 if none).
 * - Existing bidders (ownBid > 0) can bid > ownBid.
 */
export function getValidBidsForSeat(
  highestBid: number | null,
  ownBid: number,
  hasPassed: boolean,
): number[] {
  if (hasPassed) {
    return [];
  }
  if (ownBid > 0) {
    return VALID_BIDS.filter((bid) => bid > ownBid);
  }
  if (highestBid === null) {
    return [...VALID_BIDS];
  }
  return VALID_BIDS.filter((bid) => bid >= highestBid);
}

/**
 * Builds per-seat bidding state (hasPassed, ownBid, submissionOrder) from bidHistory
 * or clones an explicit PlayerBidState array.
 */
export function derivePlayerBids(
  mode: GameMode,
  bidHistory: readonly BidAction[],
  existing?: readonly PlayerBidState[],
): PlayerBidState[] {
  if (existing && existing.length === mode) {
    return existing.map((entry) => ({ ...entry }));
  }
  const result: PlayerBidState[] = Array.from({ length: mode }, (_, seatIndex) => ({
    seatIndex,
    hasPassed: false,
    ownBid: 0,
    submissionOrder: null,
  }));
  for (let i = 0; i < bidHistory.length; i += 1) {
    const entry = bidHistory[i];
    const target = result[entry.seatIndex];
    if (!target) {
      continue;
    }
    if (entry.bid === 'skip') {
      target.hasPassed = true;
    } else {
      target.ownBid = entry.bid;
      target.submissionOrder = entry.submissionOrder ?? i;
    }
  }
  return result;
}

/**
 * Returns true if any non-leading seat has not passed and still has room below 9 to bid/raise.
 */
export function canAnyoneStillBid(
  playerBids: readonly PlayerBidState[],
  highestBidderSeatIndex: number | null = null,
): boolean {
  return playerBids.some(
    (entry) =>
      entry.seatIndex !== highestBidderSeatIndex &&
      !entry.hasPassed &&
      entry.ownBid < 9,
  );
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
 * Returns how many unique seats (0 .. mode - 1) have submitted a bid or pass.
 */
export function countSeatsSubmitted(
  bidHistory: readonly BidAction[],
  mode: GameMode,
): number {
  const seen = new Set<number>();
  for (const action of bidHistory) {
    if (action.seatIndex >= 0 && action.seatIndex < mode) {
      seen.add(action.seatIndex);
    }
  }
  return seen.size;
}

/**
 * Returns true if every seat (0 .. mode - 1) has submitted at least one bid or pass.
 */
export function haveAllSeatsBid(
  bidHistory: readonly BidAction[],
  mode: GameMode,
): boolean {
  return countSeatsSubmitted(bidHistory, mode) >= mode;
}

/**
 * Resolves the winning bid across all current seat submissions.
 * When two or more players submit the same highest value, the lower submission
 * sequence number (`submissionOrder`) wins. Does not rely on wall-clock time.
 */
export function resolveHighestBid(bidHistory: readonly BidAction[]): {
  highestBid: number | null;
  highestBidderSeatIndex: number | null;
} {
  const latestBySeat = new Map<
    number,
    { bid: number | 'skip'; order: number }
  >();

  for (let i = 0; i < bidHistory.length; i += 1) {
    const entry = bidHistory[i];
    latestBySeat.set(entry.seatIndex, {
      bid: entry.bid,
      order: entry.submissionOrder ?? i,
    });
  }

  let bestSeat: number | null = null;
  let bestBid: number | null = null;
  let bestOrder = Number.MAX_SAFE_INTEGER;

  for (const [seatIndex, info] of latestBySeat.entries()) {
    if (typeof info.bid !== 'number') {
      continue;
    }
    if (bestBid === null || info.bid > bestBid) {
      bestSeat = seatIndex;
      bestBid = info.bid;
      bestOrder = info.order;
      continue;
    }
    if (info.bid === bestBid && info.order < bestOrder) {
      bestSeat = seatIndex;
      bestOrder = info.order;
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
  isLastTrick: boolean = false,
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
  let baseLegal: Card[];
  if (ledSuit === null) {
    // If a Joker led the trick (via Joker-only fallback), there is no suit to follow; any card is legal.
    baseLegal = [...hand];
  } else {
    const matchingSuitCards = hand.filter(
      (card) => card.kind === 'standard' && card.suit === ledSuit,
    );
    if (matchingSuitCards.length > 0) {
      // Must follow led suit OR play a Joker ("wish").
      const jokers = hand.filter((card) => card.kind === 'joker');
      baseLegal = [...matchingSuitCards, ...jokers];
    } else {
      // No card of the led suit -> may play any card (trump or off-suit or Joker).
      baseLegal = [...hand];
    }
  }

  const jokerAlreadyOnTable = currentTrick.some((p) => p.card.kind === 'joker');
  if (!isLastTrick && jokerAlreadyOnTable) {
    const nonJokerLegal = baseLegal.filter((card) => card.kind !== 'joker');
    if (nonJokerLegal.length > 0) {
      return nonJokerLegal;
    }
    // [ASSUMED] Rule 5 fallback: only Jokers remain in hand -> allow playing one with no effect to prevent deadlock.
  }

  return baseLegal;
}

export interface TrickEvaluation {
  winnerSeatIndex: number | null;
  winnerTeam: TeamId | null;
  isVoid: boolean;
  deadlock: boolean;
  reason:
    | 'joker'
    | 'joker-lead-deadlock'
    | 'last-trick-joker-clash'
    | 'trump'
    | 'led-suit';
}

export function determineTrickWinner(
  trick: readonly PlayedCard[],
  trumpSuit: Suit,
  isLastTrick: boolean,
): TrickEvaluation {
  if (trick.length === 0) {
    throw new Error('Cannot determine winner of an empty trick.');
  }

  // Deadlock case: led card is a Joker (only possible when leader held Jokers only).
  // Trick is void with no winner and no score, separate from the last-trick Joker clash rule.
  if (trick[0].card.kind === 'joker') {
    return {
      winnerSeatIndex: null,
      winnerTeam: null,
      isVoid: true,
      deadlock: true,
      reason: 'joker-lead-deadlock',
    };
  }

  const jokerPlays = trick.filter((play) => play.card.kind === 'joker');

  if (isLastTrick && jokerPlays.length >= 2) {
    return {
      winnerSeatIndex: null,
      winnerTeam: null,
      isVoid: true,
      deadlock: false,
      reason: 'last-trick-joker-clash',
    };
  }

  if (jokerPlays.length >= 1) {
    const firstJoker = jokerPlays[0];
    return {
      winnerSeatIndex: firstJoker.seatIndex,
      winnerTeam: getTeamForSeat(firstJoker.seatIndex),
      isVoid: false,
      deadlock: false,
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
      deadlock: false,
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
    deadlock: false,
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
