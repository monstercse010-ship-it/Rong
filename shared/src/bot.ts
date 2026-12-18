import { RANK_VALUES, SUITS } from './deck.js';
import {
  determineTrickWinner,
  getLegalMoves,
  getTeamForSeat,
  getTotalTricksPerRound,
  getValidBids,
} from './rules.js';
import type { Card, GameMode, PlayedCard, StandardCard, Suit } from './types.js';

function scoreSuitStrength(cards: readonly StandardCard[]): number {
  let score = cards.length * 1.1;
  for (const card of cards) {
    if (card.rank === 'A') score += 2.2;
    else if (card.rank === 'K') score += 1.5;
    else if (card.rank === 'Q') score += 1.0;
    else if (card.rank === 'J') score += 0.6;
    else if (card.rank === '10') score += 0.3;
  }
  return score;
}

export function chooseBotTrump(hand: readonly Card[]): Suit {
  const bySuit: Record<Suit, StandardCard[]> = {
    spade: [],
    heart: [],
    diamond: [],
    club: [],
  };

  for (const card of hand) {
    if (card.kind === 'standard') {
      bySuit[card.suit].push(card);
    }
  }

  let bestSuit: Suit = SUITS[0];
  let bestCount = -1;
  let bestScore = -1;

  for (const suit of SUITS) {
    const cards = bySuit[suit];
    const score = scoreSuitStrength(cards);
    if (
      cards.length > bestCount ||
      (cards.length === bestCount && score > bestScore)
    ) {
      bestCount = cards.length;
      bestScore = score;
      bestSuit = suit;
    }
  }

  return bestSuit;
}

export function chooseBotBid(
  hand: readonly Card[],
  highestBid: number | null,
  mode: GameMode,
): number | 'skip' {
  const validBids = getValidBids(highestBid);
  if (validBids.length === 0) {
    return 'skip';
  }

  const preferredTrump = chooseBotTrump(hand);
  const trumpCards = hand.filter(
    (card): card is StandardCard =>
      card.kind === 'standard' && card.suit === preferredTrump,
  );
  const jokers = hand.filter((card) => card.kind === 'joker').length;

  let expectedPersonalTricks = jokers * 0.95;

  // Trump length & top trumps
  if (trumpCards.length >= 4) {
    expectedPersonalTricks += (trumpCards.length - 3) * 0.85;
  }
  for (const card of trumpCards) {
    if (card.rank === 'A') expectedPersonalTricks += 0.95;
    else if (card.rank === 'K') expectedPersonalTricks += 0.75;
    else if (card.rank === 'Q') expectedPersonalTricks += 0.45;
  }

  // Side-suit Aces and protected Kings
  for (const suit of SUITS) {
    if (suit === preferredTrump) continue;
    const suitCards = hand.filter(
      (card): card is StandardCard =>
        card.kind === 'standard' && card.suit === suit,
    );
    if (suitCards.some((c) => c.rank === 'A')) expectedPersonalTricks += 0.85;
    if (suitCards.some((c) => c.rank === 'K') && suitCards.length >= 2) {
      expectedPersonalTricks += 0.45;
    }
  }

  // Teammates contribute extra tricks (2 teammates in 6-player, 1 teammate in 4-player)
  const teamBaseHelp = mode === 6 ? 2.4 : 2.8;
  const estimatedTeamTricks = Math.floor(expectedPersonalTricks + teamBaseHelp);

  const affordable = validBids.filter((bid) => bid <= estimatedTeamTricks);
  if (affordable.length === 0) {
    return 'skip';
  }

  // Bid conservatively at the lowest legal step when close, or step up if hand is dominant.
  return affordable[0];
}

export interface BotPlayContext {
  hand: readonly Card[];
  currentTrick: readonly PlayedCard[];
  trumpSuit: Suit;
  seatIndex: number;
  mode: GameMode;
  trickNumber: number;
  teamTricks: readonly [number, number];
  biddingTeam: 0 | 1;
  bidAmount: number;
}

export function chooseBotCard(ctx: BotPlayContext): Card {
  const legal = getLegalMoves(ctx.hand, ctx.currentTrick);
  if (legal.length === 1) {
    return legal[0];
  }

  const myTeam = getTeamForSeat(ctx.seatIndex);
  const totalTricks = getTotalTricksPerRound(ctx.mode);
  const isLastTrick = ctx.trickNumber === totalTricks;
  const opponentTeam = myTeam === 0 ? 1 : 0;

  // Determine how badly our team still needs tricks
  const tricksNeeded =
    myTeam === ctx.biddingTeam
      ? Math.max(0, ctx.bidAmount - ctx.teamTricks[myTeam])
      : Math.max(0, totalTricks - ctx.bidAmount + 1 - ctx.teamTricks[myTeam]);

  // Leading a trick
  if (ctx.currentTrick.length === 0) {
    const standardLegal = legal.filter(
      (c): c is StandardCard => c.kind === 'standard',
    );
    if (standardLegal.length > 0) {
      // Lead highest non-trump Ace/King if we need tricks, otherwise lowest side-suit card
      const highNonTrump = standardLegal
        .filter((c) => c.suit !== ctx.trumpSuit && (c.rank === 'A' || c.rank === 'K'))
        .sort((a, b) => RANK_VALUES[b.rank] - RANK_VALUES[a.rank]);
      if (highNonTrump.length > 0 && tricksNeeded > 0) {
        return highNonTrump[0];
      }
      return pickLowestStandardCard(standardLegal, ctx.trumpSuit);
    }
    return legal[0];
  }

  // Evaluate current winning seat on the table
  const currentWinner = determineTrickWinner(
    ctx.currentTrick,
    ctx.trumpSuit,
    isLastTrick,
  );
  const partnerIsWinning =
    !currentWinner.isVoid &&
    currentWinner.winnerTeam === myTeam;
  const alreadyHasJoker = ctx.currentTrick.some((p) => p.card.kind === 'joker');

  // If partner is already winning, dump lowest non-Joker, non-trump card if possible
  if (partnerIsWinning) {
    const nonJokers = legal.filter(
      (c): c is StandardCard => c.kind === 'standard',
    );
    if (nonJokers.length > 0) {
      return pickLowestStandardCard(nonJokers, ctx.trumpSuit);
    }
    // Only Joker left: on last trick avoid clashing with partner's Joker if possible, though only Joker left
    return legal[0];
  }

  // Partner is NOT winning: see which legal standard cards would win the trick right now
  const winningStandardCards = legal.filter((card): card is StandardCard => {
    if (card.kind !== 'standard') return false;
    const simulated: PlayedCard[] = [
      ...ctx.currentTrick,
      { seatIndex: ctx.seatIndex, card },
    ];
    const outcome = determineTrickWinner(simulated, ctx.trumpSuit, isLastTrick);
    return !outcome.isVoid && outcome.winnerSeatIndex === ctx.seatIndex;
  });

  if (winningStandardCards.length > 0) {
    // Win cheaply with the lowest winning standard card (preferring led suit over spending trump)
    return pickLowestStandardCard(winningStandardCards, ctx.trumpSuit);
  }

  // Cannot win with a standard card. Consider Joker only if:
  // - No Joker has been played yet in this trick (2nd Joker cannot win)
  // - We need tricks or opponents are close to winning/breaking contract
  const jokerCard = legal.find((c) => c.kind === 'joker');
  const shouldSpendJoker =
    jokerCard !== undefined &&
    !alreadyHasJoker &&
    (tricksNeeded > 0 || ctx.teamTricks[opponentTeam] > 0 || isLastTrick);

  if (shouldSpendJoker && jokerCard) {
    return jokerCard;
  }

  // Otherwise discard lowest non-Joker card
  const nonJokers = legal.filter(
    (c): c is StandardCard => c.kind === 'standard',
  );
  if (nonJokers.length > 0) {
    return pickLowestStandardCard(nonJokers, ctx.trumpSuit);
  }

  return legal[0];
}

function pickLowestStandardCard(
  cards: readonly StandardCard[],
  trumpSuit: Suit,
): StandardCard {
  return [...cards].sort((a, b) => {
    const aIsTrump = a.suit === trumpSuit ? 1 : 0;
    const bIsTrump = b.suit === trumpSuit ? 1 : 0;
    if (aIsTrump !== bIsTrump) return aIsTrump - bIsTrump;
    return RANK_VALUES[a.rank] - RANK_VALUES[b.rank];
  })[0];
}
