import { RANKS, RANK_VALUES, SUITS } from './deck.js';
import {
  determineTrickWinner,
  getLegalMoves,
  getTeamForSeat,
  getTotalTricksPerRound,
  getValidBids,
} from './rules.js';
import type {
  BotDifficulty,
  Card,
  GameMode,
  PlayedCard,
  StandardCard,
  Suit,
} from './types.js';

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

export function estimateExpectedTricksForTrump(
  hand: readonly Card[],
  trumpSuit: Suit,
  mode: GameMode,
): number {
  const trumpCards = hand.filter(
    (card): card is StandardCard =>
      card.kind === 'standard' && card.suit === trumpSuit,
  );
  const jokers = hand.filter((card) => card.kind === 'joker').length;

  let expectedPersonalTricks = jokers * 0.98;

  if (trumpCards.length >= 4) {
    expectedPersonalTricks += (trumpCards.length - 3) * 0.9;
  }
  for (const card of trumpCards) {
    if (card.rank === 'A') expectedPersonalTricks += 0.95;
    else if (card.rank === 'K') expectedPersonalTricks += 0.78;
    else if (card.rank === 'Q') expectedPersonalTricks += 0.5;
    else if (card.rank === 'J') expectedPersonalTricks += 0.25;
  }

  for (const suit of SUITS) {
    if (suit === trumpSuit) continue;
    const suitCards = hand.filter(
      (card): card is StandardCard =>
        card.kind === 'standard' && card.suit === suit,
    );
    if (suitCards.some((c) => c.rank === 'A')) expectedPersonalTricks += 0.85;
    if (suitCards.some((c) => c.rank === 'K') && suitCards.length >= 2) {
      expectedPersonalTricks += 0.45;
    }
    if (suitCards.length === 0 && trumpCards.length >= 2) {
      // Void side suit allows ruffing with trump
      expectedPersonalTricks += 0.45;
    }
  }

  const teamBaseHelp = mode === 6 ? 2.4 : 2.8;
  return expectedPersonalTricks + teamBaseHelp;
}

export function chooseBotTrump(
  hand: readonly Card[],
  difficulty: BotDifficulty = 'medium',
  mode: GameMode = 6,
): Suit {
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

  if (difficulty === 'high') {
    let bestSuit: Suit = SUITS[0];
    let bestExpected = -1;
    let bestScore = -1;
    for (const suit of SUITS) {
      const expected = estimateExpectedTricksForTrump(hand, suit, mode);
      const strength = scoreSuitStrength(bySuit[suit]);
      if (
        expected > bestExpected ||
        (expected === bestExpected && strength > bestScore)
      ) {
        bestExpected = expected;
        bestScore = strength;
        bestSuit = suit;
      }
    }
    return bestSuit;
  }

  // Easy & Medium: pick the suit with the most cards in hand (tie-break by suit strength)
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
  difficulty: BotDifficulty = 'medium',
): number | 'skip' {
  const validBids = getValidBids(highestBid);
  if (validBids.length === 0) {
    return 'skip';
  }

  const preferredTrump = chooseBotTrump(hand, difficulty, mode);
  const expectedTeamTricks = estimateExpectedTricksForTrump(
    hand,
    preferredTrump,
    mode,
  );

  if (difficulty === 'easy') {
    // Conservative bidding: only bid on strong hands (needs high margin) and cap at 6
    const conservativeCap = Math.floor(expectedTeamTricks - 1.2);
    const affordable = validBids.filter(
      (bid) => bid <= conservativeCap && bid <= 6,
    );
    return affordable.length > 0 ? affordable[0] : 'skip';
  }

  if (difficulty === 'medium') {
    const estimated = Math.floor(expectedTeamTricks);
    const affordable = validBids.filter((bid) => bid <= estimated);
    return affordable.length > 0 ? affordable[0] : 'skip';
  }

  // High: bid aggressively up to expected tricks when hand is dominant
  const estimated = Math.floor(expectedTeamTricks + 0.35);
  const affordable = validBids.filter((bid) => bid <= estimated);
  if (affordable.length === 0) {
    return 'skip';
  }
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
  difficulty?: BotDifficulty;
  playedCards?: readonly Card[];
  rng?: () => number;
}

export function chooseBotCard(ctx: BotPlayContext): Card {
  const totalTricks = getTotalTricksPerRound(ctx.mode);
  const isLastTrick = ctx.trickNumber === totalTricks;
  const legal = getLegalMoves(ctx.hand, ctx.currentTrick, isLastTrick);
  if (legal.length === 1) {
    return legal[0];
  }

  const difficulty = ctx.difficulty ?? 'medium';
  const rng = ctx.rng ?? Math.random;

  if (difficulty === 'easy') {
    // Easy: mostly random legal plays, uses Jokers randomly, does not track played cards
    const idx = Math.floor(rng() * legal.length);
    return legal[idx];
  }

  const myTeam = getTeamForSeat(ctx.seatIndex);
  const opponentTeam = myTeam === 0 ? 1 : 0;
  const playedIds = new Set((ctx.playedCards ?? []).map((c) => c.id));
  const handIds = new Set(ctx.hand.map((c) => c.id));

  const tricksNeeded =
    myTeam === ctx.biddingTeam
      ? Math.max(0, ctx.bidAmount - ctx.teamTricks[myTeam])
      : Math.max(0, totalTricks - ctx.bidAmount + 1 - ctx.teamTricks[myTeam]);

  const remainingTricks = totalTricks - ctx.trickNumber + 1;
  const bidAtRisk =
    myTeam === ctx.biddingTeam && tricksNeeded >= Math.max(1, remainingTricks - 1);

  if (difficulty === 'medium') {
    return chooseMediumCard({
      ctx,
      legal,
      myTeam,
      opponentTeam,
      isLastTrick,
      tricksNeeded,
      playedIds,
      handIds,
    });
  }

  return chooseHighCard({
    ctx,
    legal,
    myTeam,
    opponentTeam,
    totalTricks,
    isLastTrick,
    tricksNeeded,
    bidAtRisk,
    playedIds,
    handIds,
  });
}

function isHighestRemainingInSuit(
  card: StandardCard,
  mode: GameMode,
  playedIds: Set<string>,
  handIds: Set<string>,
): boolean {
  const myVal = RANK_VALUES[card.rank];
  for (const rank of RANKS) {
    if (RANK_VALUES[rank] <= myVal) continue;
    if (mode === 4 && rank === '2' && (card.suit === 'diamond' || card.suit === 'club')) {
      continue;
    }
    const higherId = `${card.suit}-${rank}`;
    if (!playedIds.has(higherId) && !handIds.has(higherId)) {
      return false;
    }
  }
  return true;
}

function chooseMediumCard(params: {
  ctx: BotPlayContext;
  legal: Card[];
  myTeam: 0 | 1;
  opponentTeam: 0 | 1;
  isLastTrick: boolean;
  tricksNeeded: number;
  playedIds: Set<string>;
  handIds: Set<string>;
}): Card {
  const { ctx, legal, myTeam, opponentTeam, isLastTrick, tricksNeeded, playedIds, handIds } =
    params;

  if (ctx.currentTrick.length === 0) {
    const standardLegal = legal.filter((c): c is StandardCard => c.kind === 'standard');
    if (standardLegal.length > 0) {
      // Medium tracks played high cards: lead a boss card if we need tricks
      const bossNonTrump = standardLegal
        .filter(
          (c) =>
            c.suit !== ctx.trumpSuit &&
            isHighestRemainingInSuit(c, ctx.mode, playedIds, handIds),
        )
        .sort((a, b) => RANK_VALUES[b.rank] - RANK_VALUES[a.rank]);
      if (bossNonTrump.length > 0 && tricksNeeded > 0) {
        return bossNonTrump[0];
      }
      return pickLowestStandardCard(standardLegal, ctx.trumpSuit);
    }
    return legal[0];
  }

  const currentWinner = determineTrickWinner(ctx.currentTrick, ctx.trumpSuit, isLastTrick);
  const partnerIsWinning = !currentWinner.isVoid && currentWinner.winnerTeam === myTeam;
  const alreadyHasJoker = ctx.currentTrick.some((p) => p.card.kind === 'joker');

  if (partnerIsWinning) {
    const nonJokers = legal.filter((c): c is StandardCard => c.kind === 'standard');
    return nonJokers.length > 0 ? pickLowestStandardCard(nonJokers, ctx.trumpSuit) : legal[0];
  }

  const winningStandardCards = legal.filter((card): card is StandardCard => {
    if (card.kind !== 'standard') return false;
    const simulated: PlayedCard[] = [...ctx.currentTrick, { seatIndex: ctx.seatIndex, card }];
    const outcome = determineTrickWinner(simulated, ctx.trumpSuit, isLastTrick);
    return !outcome.isVoid && outcome.winnerSeatIndex === ctx.seatIndex;
  });

  if (winningStandardCards.length > 0) {
    return pickLowestStandardCard(winningStandardCards, ctx.trumpSuit);
  }

  const jokerCard = legal.find((c) => c.kind === 'joker');
  if (
    jokerCard &&
    !alreadyHasJoker &&
    (tricksNeeded > 0 || ctx.teamTricks[opponentTeam] > 0 || isLastTrick)
  ) {
    return jokerCard;
  }

  const nonJokers = legal.filter((c): c is StandardCard => c.kind === 'standard');
  return nonJokers.length > 0 ? pickLowestStandardCard(nonJokers, ctx.trumpSuit) : legal[0];
}

function chooseHighCard(params: {
  ctx: BotPlayContext;
  legal: Card[];
  myTeam: 0 | 1;
  opponentTeam: 0 | 1;
  totalTricks: number;
  isLastTrick: boolean;
  tricksNeeded: number;
  bidAtRisk: boolean;
  playedIds: Set<string>;
  handIds: Set<string>;
}): Card {
  const {
    ctx,
    legal,
    myTeam,
    opponentTeam,
    totalTricks,
    isLastTrick,
    tricksNeeded,
    bidAtRisk,
    playedIds,
    handIds,
  } = params;

  const standardLegal = legal.filter((c): c is StandardCard => c.kind === 'standard');
  const jokerCard = legal.find((c) => c.kind === 'joker');
  const alreadyHasJoker = ctx.currentTrick.some((p) => p.card.kind === 'joker');
  const jokersPlayedBefore =
    (playedIds.has('joker-1') ? 1 : 0) + (playedIds.has('joker-2') ? 1 : 0);
  const otherJokerStillOut =
    jokersPlayedBefore + (handIds.has('joker-1') ? 1 : 0) + (handIds.has('joker-2') ? 1 : 0) < 2;

  if (ctx.currentTrick.length === 0) {
    if (standardLegal.length > 0) {
      // High bot leads boss non-trump cards when tricks are needed, or pulls trump if holding majority
      const bossNonTrump = standardLegal
        .filter(
          (c) =>
            c.suit !== ctx.trumpSuit &&
            isHighestRemainingInSuit(c, ctx.mode, playedIds, handIds),
        )
        .sort((a, b) => RANK_VALUES[b.rank] - RANK_VALUES[a.rank]);
      if (bossNonTrump.length > 0 && (tricksNeeded > 0 || bidAtRisk)) {
        return bossNonTrump[0];
      }

      const bossTrump = standardLegal
        .filter(
          (c) =>
            c.suit === ctx.trumpSuit &&
            isHighestRemainingInSuit(c, ctx.mode, playedIds, handIds),
        )
        .sort((a, b) => RANK_VALUES[b.rank] - RANK_VALUES[a.rank]);
      if (bossTrump.length > 0 && bidAtRisk) {
        return bossTrump[0];
      }

      return pickLowestStandardCard(standardLegal, ctx.trumpSuit);
    }
    return legal[0];
  }

  const currentWinner = determineTrickWinner(ctx.currentTrick, ctx.trumpSuit, isLastTrick);
  const partnerIsWinning = !currentWinner.isVoid && currentWinner.winnerTeam === myTeam;
  const playersRemainingAfterMe = ctx.mode - ctx.currentTrick.length - 1;

  if (partnerIsWinning) {
    // Check if partner's winning card is vulnerable to opponents still to act
    const winningPlay = ctx.currentTrick.find(
      (p) => p.seatIndex === currentWinner.winnerSeatIndex,
    );
    const partnerSecure =
      winningPlay?.card.kind === 'joker' ||
      playersRemainingAfterMe === 0 ||
      (winningPlay?.card.kind === 'standard' &&
        isHighestRemainingInSuit(winningPlay.card, ctx.mode, playedIds, handIds));

    if (partnerSecure || !bidAtRisk) {
      // Never clash with partner's Joker on last trick; dump lowest non-Joker
      return standardLegal.length > 0
        ? pickLowestStandardCard(standardLegal, ctx.trumpSuit)
        : legal[0];
    }
  }

  const winningStandardCards = standardLegal.filter((card) => {
    const simulated: PlayedCard[] = [...ctx.currentTrick, { seatIndex: ctx.seatIndex, card }];
    const outcome = determineTrickWinner(simulated, ctx.trumpSuit, isLastTrick);
    return !outcome.isVoid && outcome.winnerSeatIndex === ctx.seatIndex;
  });

  if (winningStandardCards.length > 0) {
    // If bid is at risk and opponents still act after us, prefer boss winning card to protect teammate/trick
    if (bidAtRisk && playersRemainingAfterMe > 0) {
      const bossWinners = winningStandardCards.filter((c) =>
        isHighestRemainingInSuit(c, ctx.mode, playedIds, handIds),
      );
      if (bossWinners.length > 0) {
        return pickLowestStandardCard(bossWinners, ctx.trumpSuit);
      }
    }
    return pickLowestStandardCard(winningStandardCards, ctx.trumpSuit);
  }

  // Save Jokers for the most useful trick (last trick or decisive bid-saving / contract-breaking moment)
  const isDecisiveMoment =
    isLastTrick ||
    bidAtRisk ||
    (tricksNeeded === 1 && ctx.trickNumber >= totalTricks - 2) ||
    (myTeam !== ctx.biddingTeam &&
      ctx.teamTricks[ctx.biddingTeam] >= ctx.bidAmount - 1);

  if (
    jokerCard &&
    !alreadyHasJoker &&
    isDecisiveMoment &&
    !(isLastTrick && otherJokerStillOut && ctx.trickNumber === totalTricks && partnerIsWinning) &&
    (tricksNeeded > 0 || ctx.teamTricks[opponentTeam] > 0 || isLastTrick)
  ) {
    return jokerCard;
  }

  return standardLegal.length > 0
    ? pickLowestStandardCard(standardLegal, ctx.trumpSuit)
    : legal[0];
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
