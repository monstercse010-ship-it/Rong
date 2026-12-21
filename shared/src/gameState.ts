import { dealHands } from './deck.js';
import { chooseBotCard, chooseBotTrump } from './bot.js';
import {
  BID_PHASE_MAX_MS,
  BOT_BID_FIRST_DELAY_MS,
  HOLD_MS,
  NUMBER_ONLY_DECISION_MS,
  NUMBER_ONLY_REDEAL_LIMIT,
  SURRENDER_VOTE_MS,
  VALID_BIDS,
  canAnyoneStillBid,
  checkMatchWinner,
  computeRoundScore,
  derivePlayerBids,
  determineTrickWinner,
  findFirstNumberOnlySeat,
  getLegalMoves,
  getSeatBidStatus,
  getTeamForSeat,
  getTeamName,
  getTotalTricksPerRound,
  resolveHighestBid,
  roundOutcomeDecided,
} from './rules.js';
import type {
  BidAction,
  Card,
  GameMode,
  PlayedCard,
  PlayerBidState,
  RoundSummary,
  Suit,
  SurrenderState,
  SurrenderVoteChoice,
  TeamId,
  TrickResolution,
} from './types.js';

export type PurePhase =
  | 'number_only_check'
  | 'bidding'
  | 'trump_selection'
  | 'playing'
  | 'round_result'
  | 'match_over';

export interface PausedTimerSnapshot {
  holdRemainingMs: number | null;
  bidPhaseRemainingMs: number | null;
  turnRemainingMs: number | null;
}

export interface PureMatchState {
  mode: GameMode;
  phase: PurePhase;
  roundNumber: number;
  dealerSeatIndex: number;
  hands: Card[][];
  currentTurnSeatIndex: number | null;
  /** Seat currently offered the 10-second number-only hand decision, or null. */
  numberOnlySeatIndex?: number | null;
  /** Epoch ms deadline for the active 10-second number-only decision, or null. */
  numberOnlyDeadlineMs?: number | null;
  /** Count of number-only redeals in the current round (max NUMBER_ONLY_REDEAL_LIMIT = 5). */
  numberOnlyRedealCount?: number;
  /** Epoch ms deadline for the 8-second highest-bid confirmation hold (null until first bid). */
  holdUntil?: number | null;
  /** Epoch ms when the bidding phase opened (used to enforce BOT_BID_FIRST_DELAY_MS). */
  biddingStartedAtMs?: number | null;
  /** Epoch ms maximum cap for the bidding phase (BID_PHASE_MAX_MS = 20s). */
  bidPhaseDeadlineMs?: number | null;
  /** Optional epoch ms deadline for active turn (trump selection / card play). */
  turnDeadlineMs?: number | null;
  /** Seat indices of bots in the match (used to auto-vote Yes for bot teammates on surrender). */
  botSeats?: number[];
  /** Active team surrender vote state, or null when no vote is open. */
  surrenderState?: SurrenderState | null;
  /** True while an active surrender vote pauses gameplay and timers. */
  paused?: boolean;
  /** Snapshot of remaining timer ms while paused by a surrender vote. */
  pausedRemainingTimers?: PausedTimerSnapshot | null;
  highestBid: number | null;
  highestBidderSeatIndex: number | null;
  bidHistory: BidAction[];
  playerBids?: PlayerBidState[];
  trumpSuit: Suit | null;
  trickNumber: number;
  currentTrick: PlayedCard[];
  playedCards: Card[];
  lastTrick: TrickResolution | null;
  lastTrickVoided: boolean;
  teamTricks: [number, number];
  teamScores: [number, number];
  roundHistory: RoundSummary[];
  matchWinnerTeam: TeamId | null;
  redealCount: number;
}

export function createPureMatchState(
  mode: GameMode,
  initialScores: [number, number] = [0, 0],
  rngOrOptions: (() => number) | StartRoundOptions = Math.random,
): PureMatchState {
  const base: PureMatchState = {
    mode,
    phase: 'round_result',
    roundNumber: 0,
    dealerSeatIndex: mode - 1,
    hands: [],
    currentTurnSeatIndex: null,
    numberOnlySeatIndex: null,
    numberOnlyDeadlineMs: null,
    numberOnlyRedealCount: 0,
    holdUntil: null,
    biddingStartedAtMs: null,
    bidPhaseDeadlineMs: null,
    turnDeadlineMs: null,
    botSeats: [],
    surrenderState: null,
    paused: false,
    pausedRemainingTimers: null,
    highestBid: null,
    highestBidderSeatIndex: null,
    bidHistory: [],
    playerBids: Array.from({ length: mode }, (_, seatIndex) => ({
      seatIndex,
      hasPassed: false,
      ownBid: 0,
      submissionOrder: null,
    })),
    trumpSuit: null,
    trickNumber: 0,
    currentTrick: [],
    playedCards: [],
    lastTrick: null,
    lastTrickVoided: false,
    teamTricks: [0, 0],
    teamScores: [...initialScores] as [number, number],
    roundHistory: [],
    matchWinnerTeam: null,
    redealCount: 0,
  };
  return startPureRound(base, rngOrOptions);
}

export interface StartRoundOptions {
  rng?: () => number;
  nowMs?: number;
  decisionMs?: number;
  bidPhaseMaxMs?: number;
  hands?: Card[][];
  botSeats?: number[];
  preserveRoundAndDealer?: boolean;
  numberOnlyRedealCount?: number;
}

export function startPureRound(
  state: PureMatchState,
  rngOrOptions: (() => number) | StartRoundOptions = Math.random,
): PureMatchState {
  const opts: StartRoundOptions =
    typeof rngOrOptions === 'function' ? { rng: rngOrOptions } : rngOrOptions;
  const rng = opts.rng ?? Math.random;
  const nowMs = opts.nowMs ?? Date.now();
  const decisionMs = opts.decisionMs ?? NUMBER_ONLY_DECISION_MS;
  const bidPhaseMaxMs = opts.bidPhaseMaxMs ?? BID_PHASE_MAX_MS;

  const preserveRoundAndDealer = opts.preserveRoundAndDealer ?? false;
  const nextDealer = preserveRoundAndDealer
    ? state.dealerSeatIndex
    : state.roundNumber === 0 && state.redealCount === 0
      ? state.mode - 1
      : (state.dealerSeatIndex + 1) % state.mode;
  const nextRoundNumber = preserveRoundAndDealer
    ? state.roundNumber
    : state.roundNumber + 1;
  const numberOnlyRedealCount = opts.numberOnlyRedealCount ?? 0;

  const hands = opts.hands
    ? opts.hands.map((hand) => [...hand])
    : dealHands(state.mode, rng);

  const firstNumberOnlySeat =
    numberOnlyRedealCount < NUMBER_ONLY_REDEAL_LIMIT
      ? findFirstNumberOnlySeat(hands, 0)
      : null;
  const inNumberOnlyCheck = firstNumberOnlySeat !== null;

  return {
    ...state,
    phase: inNumberOnlyCheck ? 'number_only_check' : 'bidding',
    roundNumber: nextRoundNumber,
    dealerSeatIndex: nextDealer,
    hands,
    currentTurnSeatIndex: inNumberOnlyCheck ? firstNumberOnlySeat : null,
    numberOnlySeatIndex: firstNumberOnlySeat,
    numberOnlyDeadlineMs: inNumberOnlyCheck ? nowMs + decisionMs : null,
    numberOnlyRedealCount,
    holdUntil: null,
    biddingStartedAtMs: inNumberOnlyCheck ? null : nowMs,
    bidPhaseDeadlineMs: inNumberOnlyCheck ? null : nowMs + bidPhaseMaxMs,
    turnDeadlineMs: null,
    botSeats: opts.botSeats ? [...opts.botSeats] : [...(state.botSeats ?? [])],
    surrenderState: null,
    paused: false,
    pausedRemainingTimers: null,
    highestBid: null,
    highestBidderSeatIndex: null,
    bidHistory: [],
    playerBids: Array.from({ length: state.mode }, (_, seatIndex) => ({
      seatIndex,
      hasPassed: false,
      ownBid: 0,
      submissionOrder: null,
    })),
    trumpSuit: null,
    trickNumber: 0,
    currentTrick: [],
    playedCards: [],
    lastTrick: null,
    lastTrickVoided: false,
    teamTricks: [0, 0],
  };
}

export interface NumberOnlyDecisionOptions {
  rng?: () => number;
  nowMs?: number;
  decisionMs?: number;
  bidPhaseMaxMs?: number;
  nextHands?: Card[][];
}

function advanceNumberOnlyWindowOrStartBidding(
  state: PureMatchState,
  completedSeatIndex: number,
  nowMs: number,
  decisionMs: number,
  bidPhaseMaxMs: number,
): PureMatchState {
  const nextSeat = findFirstNumberOnlySeat(state.hands, completedSeatIndex + 1);
  if (nextSeat !== null) {
    return {
      ...state,
      phase: 'number_only_check',
      currentTurnSeatIndex: nextSeat,
      numberOnlySeatIndex: nextSeat,
      numberOnlyDeadlineMs: nowMs + decisionMs,
      biddingStartedAtMs: null,
      bidPhaseDeadlineMs: null,
    };
  }
  return {
    ...state,
    phase: 'bidding',
    currentTurnSeatIndex: null,
    numberOnlySeatIndex: null,
    numberOnlyDeadlineMs: null,
    biddingStartedAtMs: nowMs,
    bidPhaseDeadlineMs: nowMs + bidPhaseMaxMs,
  };
}

export function applyPureNumberOnlyDecision(
  state: PureMatchState,
  seatIndex: number,
  decision: 'dismiss' | 'cancel',
  options: NumberOnlyDecisionOptions = {},
): PureMatchState {
  if (state.phase !== 'number_only_check') {
    throw new Error('Not in number-only hand decision window.');
  }
  if (state.numberOnlySeatIndex !== seatIndex) {
    throw new Error('Only the player with the number-only hand can decide.');
  }

  const rng = options.rng ?? Math.random;
  const nowMs = options.nowMs ?? Date.now();
  const decisionMs = options.decisionMs ?? NUMBER_ONLY_DECISION_MS;
  const bidPhaseMaxMs = options.bidPhaseMaxMs ?? BID_PHASE_MAX_MS;

  if (state.numberOnlyDeadlineMs != null && nowMs >= state.numberOnlyDeadlineMs) {
    throw new Error('Number-only decision window has expired.');
  }

  if (decision === 'cancel') {
    return advanceNumberOnlyWindowOrStartBidding(
      state,
      seatIndex,
      nowMs,
      decisionMs,
      bidPhaseMaxMs,
    );
  }

  const voidSummary: RoundSummary = {
    roundNumber: state.roundNumber,
    voidReason: 'number_only_dismissed',
    skipReason: null,
    bidderSeatIndex: seatIndex,
    biddingTeam: null,
    bidAmount: null,
    trumpSuit: null,
    teamTricks: [0, 0],
    bidMet: null,
    scoreDeltas: [0, 0],
    teamTotalsAfter: [...state.teamScores] as [number, number],
    lastTrickVoided: false,
  };

  const nextNumberOnlyRedealCount = (state.numberOnlyRedealCount ?? 0) + 1;
  const voidedState: PureMatchState = {
    ...state,
    roundHistory: [...state.roundHistory, voidSummary],
    redealCount: state.redealCount + 1,
    numberOnlyRedealCount: nextNumberOnlyRedealCount,
  };

  return startPureRound(voidedState, {
    rng,
    nowMs,
    decisionMs,
    bidPhaseMaxMs,
    hands: options.nextHands,
    preserveRoundAndDealer: true,
    numberOnlyRedealCount: nextNumberOnlyRedealCount,
  });
}

export function applyPureNumberOnlyTimeout(
  state: PureMatchState,
  options: Omit<NumberOnlyDecisionOptions, 'rng' | 'nextHands'> = {},
): PureMatchState {
  if (state.phase !== 'number_only_check' || state.numberOnlySeatIndex == null) {
    throw new Error('No active number-only decision window.');
  }
  const nowMs = options.nowMs ?? Date.now();
  const decisionMs = options.decisionMs ?? NUMBER_ONLY_DECISION_MS;
  const bidPhaseMaxMs = options.bidPhaseMaxMs ?? BID_PHASE_MAX_MS;
  return advanceNumberOnlyWindowOrStartBidding(
    state,
    state.numberOnlySeatIndex,
    nowMs,
    decisionMs,
    bidPhaseMaxMs,
  );
}

export interface ApplyPureBidOptions {
  rng?: () => number;
  nowMs?: number;
  submittedAtMs?: number;
  holdMs?: number;
  isBot?: boolean;
  botFirstDelayMs?: number;
}

function finalizeBiddingPhase(
  state: PureMatchState,
  nextHistory: BidAction[],
  nextPlayerBids: PlayerBidState[],
  rng: () => number,
  nowMs: number,
): PureMatchState {
  const { highestBid, highestBidderSeatIndex } = resolveHighestBid(nextHistory);

  if (highestBidderSeatIndex === null || highestBid === null) {
    // Everyone passed: current round is void, earlier scores stay, and cards are redealt.
    const voidSummary: RoundSummary = {
      roundNumber: state.roundNumber,
      voidReason: 'all_skipped',
      bidderSeatIndex: null,
      biddingTeam: null,
      bidAmount: null,
      trumpSuit: null,
      teamTricks: [0, 0],
      bidMet: null,
      scoreDeltas: [0, 0],
      teamTotalsAfter: [...state.teamScores] as [number, number],
      lastTrickVoided: false,
    };
    const voidedState: PureMatchState = {
      ...state,
      holdUntil: null,
      bidPhaseDeadlineMs: null,
      highestBid: null,
      highestBidderSeatIndex: null,
      bidHistory: nextHistory,
      playerBids: nextPlayerBids,
      roundHistory: [...state.roundHistory, voidSummary],
      redealCount: state.redealCount + 1,
    };
    return startPureRound(voidedState, { rng, nowMs });
  }

  return {
    ...state,
    phase: 'trump_selection',
    holdUntil: null,
    biddingStartedAtMs: null,
    bidPhaseDeadlineMs: null,
    highestBid,
    highestBidderSeatIndex,
    bidHistory: nextHistory,
    playerBids: nextPlayerBids,
    currentTurnSeatIndex: highestBidderSeatIndex,
  };
}

export function applyPureBid(
  state: PureMatchState,
  seatIndex: number,
  bid: number | 'pass',
  rngOrOptions: (() => number) | ApplyPureBidOptions = Math.random,
): PureMatchState {
  assertNotPaused(state);
  if (state.phase !== 'bidding') {
    throw new Error('Cannot place bid outside bidding phase.');
  }
  if (seatIndex < 0 || seatIndex >= state.mode) {
    throw new Error(`Invalid seat ${seatIndex}.`);
  }

  const rng =
    typeof rngOrOptions === 'function'
      ? rngOrOptions
      : (rngOrOptions.rng ?? Math.random);
  const nowMs =
    typeof rngOrOptions === 'function'
      ? Date.now()
      : (rngOrOptions.nowMs ?? rngOrOptions.submittedAtMs ?? Date.now());
  const holdMs =
    typeof rngOrOptions === 'function'
      ? HOLD_MS
      : (rngOrOptions.holdMs ?? HOLD_MS);
  const isBot =
    typeof rngOrOptions === 'function' ? false : Boolean(rngOrOptions.isBot);
  const botFirstDelayMs =
    typeof rngOrOptions === 'function'
      ? BOT_BID_FIRST_DELAY_MS
      : (rngOrOptions.botFirstDelayMs ?? BOT_BID_FIRST_DELAY_MS);

  if (state.bidPhaseDeadlineMs != null && nowMs >= state.bidPhaseDeadlineMs) {
    throw new Error('Bidding phase time cap expired.');
  }
  if (state.holdUntil != null && nowMs >= state.holdUntil) {
    throw new Error('Hold expired; bidding is closed.');
  }

  const nextPlayerBids = derivePlayerBids(
    state.mode,
    state.bidHistory,
    state.playerBids,
  );
  const seatBidState = nextPlayerBids[seatIndex];
  if (seatBidState.hasPassed) {
    throw new Error('Player has already passed and cannot bid again.');
  }
  if (
    isBot &&
    seatBidState.ownBid === 0 &&
    state.biddingStartedAtMs != null &&
    nowMs < state.biddingStartedAtMs + botFirstDelayMs
  ) {
    throw new Error(
      `Bot must wait ${botFirstDelayMs} ms before placing its first bid.`,
    );
  }

  if (bid !== 'pass') {
    if (!VALID_BIDS.includes(bid as (typeof VALID_BIDS)[number])) {
      throw new Error(`Invalid bid ${bid}.`);
    }
    if (seatBidState.ownBid === 0) {
      if (state.highestBid !== null && bid < state.highestBid) {
        throw new Error(
          `Bid ${bid} cannot be lower than current highest bid ${state.highestBid}.`,
        );
      }
    } else if (bid <= seatBidState.ownBid) {
      throw new Error(
        `Raised bid ${bid} must be higher than your current bid ${seatBidState.ownBid}.`,
      );
    }
  }

  const submissionOrder = state.bidHistory.length;
  const nextAction: BidAction = {
    seatIndex,
    bid: bid === 'pass' ? 'skip' : bid,
    submissionOrder,
  };
  const nextHistory: BidAction[] = [...state.bidHistory, nextAction];

  if (bid === 'pass') {
    seatBidState.hasPassed = true;
  } else {
    seatBidState.ownBid = bid;
    seatBidState.submissionOrder = submissionOrder;
  }

  const { highestBid, highestBidderSeatIndex } = resolveHighestBid(nextHistory);

  if (!canAnyoneStillBid(nextPlayerBids, highestBidderSeatIndex)) {
    return finalizeBiddingPhase(state, nextHistory, nextPlayerBids, rng, nowMs);
  }

  // (Confirmed) Only a strictly higher bid restarts the 8s hold; ties and in-between raises do NOT restart holdUntil.
  // If a hold would extend past the 20s bidding phase cap, clamp it at bidPhaseDeadlineMs.
  let nextHoldUntil: number | null = state.holdUntil ?? null;
  if (highestBid === null) {
    nextHoldUntil = null;
  } else if (
    bid !== 'pass' &&
    (state.highestBid === null || bid > state.highestBid)
  ) {
    const rawHoldUntil = nowMs + holdMs;
    nextHoldUntil =
      state.bidPhaseDeadlineMs != null
        ? Math.min(rawHoldUntil, state.bidPhaseDeadlineMs)
        : rawHoldUntil;
  }

  return {
    ...state,
    holdUntil: nextHoldUntil,
    highestBid,
    highestBidderSeatIndex,
    bidHistory: nextHistory,
    playerBids: nextPlayerBids,
    currentTurnSeatIndex: null,
  };
}

export function applyPureHoldExpiry(
  state: PureMatchState,
  nowOrOptions: number | { nowMs?: number; rng?: () => number } = Date.now(),
  rngArg: () => number = Math.random,
): PureMatchState {
  assertNotPaused(state);
  if (state.phase !== 'bidding') {
    throw new Error('No active bidding phase.');
  }
  if (state.holdUntil == null) {
    throw new Error('No active bid hold to expire.');
  }

  const nowMs =
    typeof nowOrOptions === 'number'
      ? nowOrOptions
      : (nowOrOptions.nowMs ?? Date.now());
  const rng =
    typeof nowOrOptions === 'number'
      ? rngArg
      : (nowOrOptions.rng ?? rngArg);

  if (nowMs < state.holdUntil) {
    throw new Error('Bid hold has not expired yet.');
  }

  const nextHistory: BidAction[] = [...state.bidHistory];
  const nextPlayerBids = derivePlayerBids(
    state.mode,
    state.bidHistory,
    state.playerBids,
  );
  for (let seatIndex = 0; seatIndex < state.mode; seatIndex += 1) {
    if (getSeatBidStatus(nextHistory, seatIndex) === null) {
      nextHistory.push({
        seatIndex,
        bid: 'skip',
        submissionOrder: nextHistory.length,
      });
      nextPlayerBids[seatIndex].hasPassed = true;
    }
  }

  return finalizeBiddingPhase(state, nextHistory, nextPlayerBids, rng, nowMs);
}

export function applyPureBidTimeout(
  state: PureMatchState,
  rngOrOptions: (() => number) | { rng?: () => number; nowMs?: number } = Math.random,
): PureMatchState {
  assertNotPaused(state);
  if (state.phase !== 'bidding') {
    throw new Error('No active bidding phase.');
  }

  const rng =
    typeof rngOrOptions === 'function'
      ? rngOrOptions
      : (rngOrOptions.rng ?? Math.random);
  const nowMs =
    typeof rngOrOptions === 'function'
      ? Date.now()
      : (rngOrOptions.nowMs ?? Date.now());

  const nextHistory: BidAction[] = [...state.bidHistory];
  const nextPlayerBids = derivePlayerBids(
    state.mode,
    state.bidHistory,
    state.playerBids,
  );
  for (let seatIndex = 0; seatIndex < state.mode; seatIndex += 1) {
    if (getSeatBidStatus(nextHistory, seatIndex) === null) {
      nextHistory.push({
        seatIndex,
        bid: 'skip',
        submissionOrder: nextHistory.length,
      });
      nextPlayerBids[seatIndex].hasPassed = true;
    }
  }

  return finalizeBiddingPhase(state, nextHistory, nextPlayerBids, rng, nowMs);
}

export function applyPureTrumpChoice(
  state: PureMatchState,
  seatIndex: number,
  suit: Suit,
): PureMatchState {
  assertNotPaused(state);
  if (state.phase !== 'trump_selection') {
    throw new Error('Cannot select trump outside trump_selection phase.');
  }
  if (state.currentTurnSeatIndex !== seatIndex) {
    throw new Error('Only the highest bidder can select trump.');
  }
  return {
    ...state,
    phase: 'playing',
    trumpSuit: suit,
    trickNumber: 1,
    currentTrick: [],
    currentTurnSeatIndex: seatIndex,
  };
}

export function applyPureTrumpTimeout(state: PureMatchState): PureMatchState {
  if (state.phase !== 'trump_selection' || state.currentTurnSeatIndex === null) {
    throw new Error('No active trump selection turn.');
  }
  const seatIndex = state.currentTurnSeatIndex;
  // On 15s timeout, pick the suit the player holds the most cards in.
  const mostHeldSuit = chooseBotTrump(state.hands[seatIndex], 'medium', state.mode);
  return applyPureTrumpChoice(state, seatIndex, mostHeldSuit);
}

export function applyPureCardPlay(
  state: PureMatchState,
  seatIndex: number,
  cardId: string,
): PureMatchState {
  assertNotPaused(state);
  if (state.phase !== 'playing') {
    throw new Error('Cannot play a card outside playing phase.');
  }
  if (state.currentTurnSeatIndex !== seatIndex) {
    throw new Error(`Not seat ${seatIndex}'s turn to play.`);
  }

  const hand = state.hands[seatIndex];
  const totalTricks = getTotalTricksPerRound(state.mode);
  const isLastTrick = state.trickNumber === totalTricks;
  const legal = getLegalMoves(hand, state.currentTrick, isLastTrick);
  const chosen = legal.find((c) => c.id === cardId);
  if (!chosen) {
    throw new Error(`Card "${cardId}" is not a legal play.`);
  }

  const nextHands = state.hands.map((h, idx) =>
    idx === seatIndex ? h.filter((c) => c.id !== cardId) : h,
  );
  const nextTrick: PlayedCard[] = [...state.currentTrick, { seatIndex, card: chosen }];
  const nextPlayedCards: Card[] = [...state.playedCards, chosen];

  if (nextTrick.length < state.mode) {
    return {
      ...state,
      hands: nextHands,
      currentTrick: nextTrick,
      playedCards: nextPlayedCards,
      currentTurnSeatIndex: (seatIndex + 1) % state.mode,
    };
  }

  const evalRes = determineTrickWinner(nextTrick, state.trumpSuit!, isLastTrick);

  const resolution: TrickResolution = {
    trickNumber: state.trickNumber,
    cards: nextTrick,
    winnerSeatIndex: evalRes.winnerSeatIndex,
    winnerTeam: evalRes.winnerTeam,
    isVoid: evalRes.isVoid,
    deadlock: evalRes.deadlock,
    reason: evalRes.reason,
  };

  const nextTeamTricks: [number, number] = [...state.teamTricks] as [number, number];
  if (!evalRes.isVoid && evalRes.winnerTeam !== null) {
    nextTeamTricks[evalRes.winnerTeam] += 1;
  }
  const nextLastVoided = state.lastTrickVoided || evalRes.isVoid;

  if (state.trickNumber < totalTricks) {
    // [ASSUMED] If a deadlock trick is not the last trick, the next trick is led by the next player in turn order.
    const nextLeaderSeat = evalRes.deadlock
      ? (nextTrick[0].seatIndex + 1) % state.mode
      : (evalRes.winnerSeatIndex ?? state.highestBidderSeatIndex);
    return {
      ...state,
      hands: nextHands,
      trickNumber: state.trickNumber + 1,
      currentTrick: [],
      playedCards: nextPlayedCards,
      lastTrick: resolution,
      lastTrickVoided: nextLastVoided,
      teamTricks: nextTeamTricks,
      currentTurnSeatIndex: nextLeaderSeat,
    };
  }

  const biddingTeam = getTeamForSeat(state.highestBidderSeatIndex!);
  const bidAmount = state.highestBid!;
  const { bidMet, scoreDeltas } = computeRoundScore(
    biddingTeam,
    bidAmount,
    nextTeamTricks,
  );
  const nextScores: [number, number] = [
    state.teamScores[0] + scoreDeltas[0],
    state.teamScores[1] + scoreDeltas[1],
  ];

  const summary: RoundSummary = {
    roundNumber: state.roundNumber,
    voidReason: null,
    bidderSeatIndex: state.highestBidderSeatIndex,
    biddingTeam,
    bidAmount,
    trumpSuit: state.trumpSuit,
    teamTricks: nextTeamTricks,
    bidMet,
    scoreDeltas,
    teamTotalsAfter: nextScores,
    lastTrickVoided: nextLastVoided,
  };

  const winner = checkMatchWinner(nextScores);
  return {
    ...state,
    phase: winner !== null ? 'match_over' : 'round_result',
    hands: nextHands,
    currentTrick: [],
    playedCards: nextPlayedCards,
    lastTrick: resolution,
    lastTrickVoided: nextLastVoided,
    teamTricks: nextTeamTricks,
    teamScores: nextScores,
    roundHistory: [...state.roundHistory, summary],
    currentTurnSeatIndex: null,
    matchWinnerTeam: winner,
  };
}

export function applyPurePlayTimeout(
  state: PureMatchState,
  rng: () => number = Math.random,
): PureMatchState {
  if (state.phase !== 'playing' || state.currentTurnSeatIndex === null) {
    throw new Error('No active card play turn.');
  }
  const seatIndex = state.currentTurnSeatIndex;
  // On 10s card-play timeout, choose the best legal card using High-level bot logic.
  const bestLegal = chooseBotCard({
    hand: state.hands[seatIndex],
    currentTrick: state.currentTrick,
    trumpSuit: state.trumpSuit!,
    seatIndex,
    mode: state.mode,
    trickNumber: state.trickNumber,
    teamTricks: state.teamTricks,
    biddingTeam: getTeamForSeat(state.highestBidderSeatIndex!),
    bidAmount: state.highestBid!,
    difficulty: 'high',
    playedCards: state.playedCards,
    rng,
  });
  return applyPureCardPlay(state, seatIndex, bestLegal.id);
}

export function applyPureSkipRound(state: PureMatchState): PureMatchState {
  assertNotPaused(state);
  if (
    state.phase !== 'playing' ||
    state.highestBidderSeatIndex === null ||
    state.highestBid === null
  ) {
    throw new Error('Cannot skip round outside active play.');
  }
  const biddingTeam = getTeamForSeat(state.highestBidderSeatIndex);
  const outcome = roundOutcomeDecided(state, biddingTeam);
  if (!outcome.decided) {
    throw new Error('Round outcome is not decided yet.');
  }

  const bidAmount = state.highestBid;
  const delta = outcome.met ? bidAmount : -bidAmount;
  const scoreDeltas: [number, number] =
    biddingTeam === 0 ? [delta, 0] : [0, delta];
  const nextScores: [number, number] = [
    state.teamScores[0] + scoreDeltas[0],
    state.teamScores[1] + scoreDeltas[1],
  ];
  const skipReason = outcome.met
    ? 'Skipped (bid met)'
    : 'Skipped (bid cannot be met)';

  const summary: RoundSummary = {
    roundNumber: state.roundNumber,
    voidReason: null,
    skipReason,
    bidderSeatIndex: state.highestBidderSeatIndex,
    biddingTeam,
    bidAmount,
    trumpSuit: state.trumpSuit,
    teamTricks: [...state.teamTricks] as [number, number],
    bidMet: outcome.met,
    scoreDeltas,
    teamTotalsAfter: nextScores,
    lastTrickVoided: state.lastTrickVoided,
  };

  const winner = checkMatchWinner(nextScores);
  return {
    ...state,
    phase: winner !== null ? 'match_over' : 'round_result',
    currentTrick: [],
    teamScores: nextScores,
    roundHistory: [...state.roundHistory, summary],
    currentTurnSeatIndex: null,
    matchWinnerTeam: winner,
  };
}

/** Throws "Surrender vote in progress" whenever a surrender vote pauses the match. */
export function assertNotPaused(
  state: Pick<PureMatchState, 'paused' | 'surrenderState'> | null | undefined,
): void {
  if (state && (state.paused || state.surrenderState?.paused)) {
    throw new Error('Surrender vote in progress');
  }
}

export interface StartSurrenderOptions {
  nowMs?: number;
  botSeats?: readonly number[];
  voteDurationMs?: number;
}

export interface SurrenderVoteOptions {
  nowMs?: number;
}

/**
 * Computes round points for a completed team surrender using the active bid value:
 * bidding team gets +bid, surrendering team gets 0.
 */
export function surrenderScore(
  state: Pick<PureMatchState, 'highestBid' | 'highestBidderSeatIndex'>,
  surrenderingTeam: TeamId,
): [number, number] {
  if (state.highestBid === null || state.highestBidderSeatIndex === null) {
    throw new Error('Cannot compute surrender score without an active bid.');
  }
  const biddingTeam = getTeamForSeat(state.highestBidderSeatIndex);
  if (surrenderingTeam === biddingTeam) {
    throw new Error('Your team made the bid and cannot surrender');
  }
  const bid = state.highestBid;
  return biddingTeam === 0 ? [bid, 0] : [0, bid];
}

function resolveSurrenderWin(
  state: PureMatchState,
  surrenderingTeam: TeamId,
): PureMatchState {
  const scoreDeltas = surrenderScore(state, surrenderingTeam);
  const nextScores: [number, number] = [
    state.teamScores[0] + scoreDeltas[0],
    state.teamScores[1] + scoreDeltas[1],
  ];
  const biddingTeam = getTeamForSeat(state.highestBidderSeatIndex!);
  const summary: RoundSummary = {
    roundNumber: state.roundNumber,
    voidReason: null,
    skipReason: null,
    surrenderedByTeam: surrenderingTeam,
    surrenderLabel: `Surrendered by ${getTeamName(surrenderingTeam)}`,
    bidderSeatIndex: state.highestBidderSeatIndex,
    biddingTeam,
    bidAmount: state.highestBid,
    trumpSuit: state.trumpSuit,
    teamTricks: [...state.teamTricks] as [number, number],
    bidMet: null,
    scoreDeltas,
    teamTotalsAfter: nextScores,
    lastTrickVoided: state.lastTrickVoided,
  };

  const winner = checkMatchWinner(nextScores);
  return {
    ...state,
    phase: winner !== null ? 'match_over' : 'round_result',
    currentTrick: [],
    teamScores: nextScores,
    roundHistory: [...state.roundHistory, summary],
    currentTurnSeatIndex: null,
    matchWinnerTeam: winner,
    surrenderState: null,
    paused: false,
    pausedRemainingTimers: null,
    holdUntil: null,
    bidPhaseDeadlineMs: null,
    biddingStartedAtMs: null,
    turnDeadlineMs: null,
  };
}

function resumeFromCancelledSurrender(
  state: PureMatchState,
  resumeNowMs: number,
): PureMatchState {
  const snapshot = state.pausedRemainingTimers;
  const startedAt = state.surrenderState?.startedAt ?? resumeNowMs;
  const pauseElapsedMs = Math.max(0, resumeNowMs - startedAt);

  return {
    ...state,
    surrenderState: null,
    paused: false,
    pausedRemainingTimers: null,
    holdUntil:
      snapshot?.holdRemainingMs != null
        ? resumeNowMs + snapshot.holdRemainingMs
        : null,
    bidPhaseDeadlineMs:
      snapshot?.bidPhaseRemainingMs != null
        ? resumeNowMs + snapshot.bidPhaseRemainingMs
        : null,
    turnDeadlineMs:
      snapshot?.turnRemainingMs != null
        ? resumeNowMs + snapshot.turnRemainingMs
        : null,
    biddingStartedAtMs:
      state.biddingStartedAtMs != null
        ? state.biddingStartedAtMs + pauseElapsedMs
        : null,
  };
}

/**
 * Opens a 15-second team surrender vote for the non-bidding team (`seatIndex`'s team).
 * Rejects the bidding team. Sets starter and bot teammates to `'yes'`, and other humans to `'pending'`.
 */
export function startSurrender(
  state: PureMatchState,
  seatIndex: number,
  options: StartSurrenderOptions = {},
): PureMatchState {
  if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= state.mode) {
    throw new Error(`Invalid seat ${seatIndex}.`);
  }
  if (
    state.phase === 'round_result' ||
    state.phase === 'match_over' ||
    state.phase === 'number_only_check'
  ) {
    throw new Error('Cannot start surrender after the round has ended.');
  }
  if (state.highestBid === null || state.highestBidderSeatIndex === null) {
    throw new Error('Cannot start surrender before a bid has been placed.');
  }
  if (state.paused || state.surrenderState) {
    throw new Error('A surrender vote is already open.');
  }

  const botSeatSet = new Set<number>(options.botSeats ?? state.botSeats ?? []);
  if (botSeatSet.has(seatIndex)) {
    throw new Error('Bots cannot start a surrender vote.');
  }

  const team = getTeamForSeat(seatIndex);
  const biddingTeam = getTeamForSeat(state.highestBidderSeatIndex);
  if (team === biddingTeam) {
    throw new Error('Your team made the bid and cannot surrender');
  }

  const nowMs = options.nowMs ?? Date.now();
  const voteDurationMs = options.voteDurationMs ?? SURRENDER_VOTE_MS;
  const votes: Record<number, SurrenderVoteChoice> = {};
  for (let s = 0; s < state.mode; s += 1) {
    if (getTeamForSeat(s) === team) {
      votes[s] = s === seatIndex || botSeatSet.has(s) ? 'yes' : 'pending';
    }
  }

  if (Object.values(votes).every((v) => v === 'yes')) {
    return resolveSurrenderWin(state, team);
  }

  const pausedRemainingTimers: PausedTimerSnapshot = {
    holdRemainingMs:
      state.holdUntil != null ? Math.max(0, state.holdUntil - nowMs) : null,
    bidPhaseRemainingMs:
      state.bidPhaseDeadlineMs != null
        ? Math.max(0, state.bidPhaseDeadlineMs - nowMs)
        : null,
    turnRemainingMs:
      state.turnDeadlineMs != null
        ? Math.max(0, state.turnDeadlineMs - nowMs)
        : null,
  };

  return {
    ...state,
    paused: true,
    pausedRemainingTimers,
    holdUntil: null,
    bidPhaseDeadlineMs: null,
    turnDeadlineMs: null,
    surrenderState: {
      team,
      votes,
      startedAt: nowMs,
      deadlineAt: nowMs + voteDurationMs,
      paused: true,
      initiatorSeatIndex: seatIndex,
    },
  };
}

/**
 * Records a `'yes'` or `'no'` surrender vote from a pending human member of the surrendering team.
 * Resolves the round if every team member voted `'yes'`; resumes play if `'no'`.
 */
export function castSurrenderVote(
  state: PureMatchState,
  seatIndex: number,
  vote: 'yes' | 'no',
  options: SurrenderVoteOptions = {},
): PureMatchState {
  const activeVote = state.surrenderState;
  if (!activeVote || !activeVote.paused) {
    throw new Error('No surrender vote is currently open.');
  }
  if (vote !== 'yes' && vote !== 'no') {
    throw new Error(`Invalid surrender vote "${String(vote)}".`);
  }
  if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= state.mode) {
    throw new Error(`Invalid seat ${seatIndex}.`);
  }
  if (getTeamForSeat(seatIndex) !== activeVote.team) {
    throw new Error('Only members of the surrendering team may vote.');
  }
  const botSeatSet = new Set<number>(state.botSeats ?? []);
  if (botSeatSet.has(seatIndex) || activeVote.votes[seatIndex] !== 'pending') {
    throw new Error('Only pending human members of the surrendering team may vote.');
  }

  const nowMs = options.nowMs ?? Date.now();
  if (nowMs >= activeVote.deadlineAt) {
    throw new Error('Surrender vote timer has expired.');
  }

  if (vote === 'no') {
    return resumeFromCancelledSurrender(state, nowMs);
  }

  const nextVotes: Record<number, SurrenderVoteChoice> = {
    ...activeVote.votes,
    [seatIndex]: 'yes',
  };
  const allYes = Object.values(nextVotes).every((v) => v === 'yes');
  if (!allYes) {
    return {
      ...state,
      surrenderState: {
        ...activeVote,
        votes: nextVotes,
      },
    };
  }

  return resolveSurrenderWin(state, activeVote.team);
}

/** Cancels an expired surrender vote when the 15s timer ends and resumes the round. */
export function applySurrenderTimeout(
  state: PureMatchState,
  options: SurrenderVoteOptions = {},
): PureMatchState {
  const activeVote = state.surrenderState;
  if (!activeVote || !activeVote.paused) {
    throw new Error('No surrender vote is currently open.');
  }
  const nowMs = options.nowMs ?? Date.now();
  if (nowMs < activeVote.deadlineAt) {
    throw new Error('Surrender vote timer has not expired yet.');
  }
  return resumeFromCancelledSurrender(state, nowMs);
}
