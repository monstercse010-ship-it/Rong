import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  BID_PHASE_MAX_MS as SHARED_BID_PHASE_MAX_MS,
  BOT_BID_FIRST_DELAY_MS as SHARED_BOT_BID_FIRST_DELAY_MS,
  HOLD_MS,
  NUMBER_ONLY_DECISION_MS,
  PLAY_TURN_MS,
  SURRENDER_VOTE_MS as SHARED_SURRENDER_VOTE_MS,
  TRUMP_SELECTION_MS,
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
  castSurrenderVote,
  chooseBotBid,
  chooseBotCard,
  chooseBotTrump,
  createPureMatchState,
  getLegalMoves,
  getSeatBidStatus,
  getTeamForSeat,
  getTeamName,
  getTotalTricksPerRound,
  startPureRound,
  startSurrender,
  type BotDifficulty,
  type Card,
  type ClientMessage,
  type EmojiKind,
  type GameMode,
  type GamePhase,
  type MatchPlayerEntry,
  type PureMatchState,
  type RoomView,
  type RoundSummary,
  type SeatInfo,
  type SeatKind,
  type SeatStatus,
  type ServerMessage,
  type Suit,
  type TurnDeadline,
} from '@rong/shared';
import type { CompletedMatchInput } from './leaderboardStore.js';

interface SeatSlot {
  seatIndex: number;
  kind: SeatKind;
  botDifficulty?: BotDifficulty;
  name: string;
  avatar?: string;
  isHost: boolean;
  reconnectToken: string | null;
  ws: WebSocket | null;
}

interface ObserverSlot {
  name: string;
  reconnectToken: string;
  ws: WebSocket | null;
}

interface RoomInternal {
  roomCode: string;
  roomName: string;
  accessCode: string;
  mode: GameMode;
  phase: GamePhase;
  seats: SeatSlot[];
  observers: ObserverSlot[];
  match: PureMatchState | null;
  turnDeadline: TurnDeadline | null;
  lastRoundSummary: RoundSummary | null;
  statusMessage: string;
  turnTimer: ReturnType<typeof setTimeout> | null;
  holdTimer: ReturnType<typeof setTimeout> | null;
  botTimer: ReturnType<typeof setTimeout> | null;
  botTimers: Map<number, ReturnType<typeof setTimeout>>;
  transitionTimer: ReturnType<typeof setTimeout> | null;
  surrenderTimer: ReturnType<typeof setTimeout> | null;
  botTimerMeta: {
    scheduledAtMs: number;
    delayMs: number;
    phase: 'trump_selection' | 'playing';
    seatIndex: number;
  } | null;
  transitionMeta: {
    scheduledAtMs: number;
    delayMs: number;
    next: PureMatchState;
  } | null;
  pausedTurnState: {
    phase: 'trump_selection' | 'playing';
    seatIndex: number;
    remainingTurnMs: number;
    durationMs: number;
    remainingBotMs: number | null;
  } | null;
  pausedTransitionState: {
    remainingMs: number;
    next: PureMatchState;
  } | null;
  lastJokerEventId: number;
  lastTrumpEventId: number;
  lastEmojiEventId: number;
  lastEmojiSentAtMs: Map<number, number>;
}

interface SocketSession {
  roomCode: string;
  seatIndex: number | null;
  isObserver: boolean;
  reconnectToken: string;
}

type SeatedSocketSession = SocketSession & {
  seatIndex: number;
  isObserver: false;
};

export interface RoomManagerOptions {
  onMatchComplete?: (match: CompletedMatchInput) => void | Promise<void>;
  botDelayMs?: number;
  botBidDelayMs?: number;
  botBidFirstDelayMs?: number;
  botDealWaitMs?: number;
  bidPhaseMaxMs?: number;
  bidHoldMs?: number;
  numberOnlyDecisionMs?: number;
  surrenderVoteMs?: number;
  trickPauseMs?: number;
  redealPauseMs?: number;
  dealHandsFn?: (mode: GameMode) => Card[][];
}

function parseDelayEnv(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export const BOT_MOVE_DELAY_MS = parseDelayEnv(process.env.BOT_MOVE_DELAY_MS, 2500);
export const EMOJI_COOLDOWN_MS = 3000;
const ALLOWED_EMOJI = new Set<string>([
  '🌹',
  '🎖',
  '🏳️',
  '🫱🏼‍🫲🏻',
  '🫡',
  '🍸',
  '🦴',
  '🍌',
  '👏',
  '🖕',
  '🫦',
]);
export const BOT_BID_DELAY_MS = parseDelayEnv(process.env.BOT_BID_DELAY_MS, 1500);
export const BOT_BID_FIRST_DELAY_MS = parseDelayEnv(
  process.env.BOT_BID_FIRST_DELAY_MS,
  SHARED_BOT_BID_FIRST_DELAY_MS,
);
/** Matches client card-dealing duration (~3.3s) so bots wait a full 5s after dealing ends. */
export const BOT_BID_DEAL_WAIT_MS = parseDelayEnv(
  process.env.BOT_BID_DEAL_WAIT_MS,
  3300,
);
export const BID_PHASE_MAX_MS = parseDelayEnv(
  process.env.BID_PHASE_MAX_MS,
  SHARED_BID_PHASE_MAX_MS,
);
export const BOT_BID_MIN_DELAY_MS = 1000;
export const BOT_BID_MAX_DELAY_MS = 2000;
export const BID_HOLD_MS = parseDelayEnv(process.env.BID_HOLD_MS, HOLD_MS);
export const SURRENDER_VOTE_MS = parseDelayEnv(
  process.env.SURRENDER_VOTE_MS,
  SHARED_SURRENDER_VOTE_MS,
);
export const TRICK_PAUSE_MS = parseDelayEnv(process.env.TRICK_PAUSE_MS, 2500);
const DEFAULT_REDEAL_PAUSE_MS = 1400;
const JOIN_RATE_LIMIT_MAX_ATTEMPTS = 5;
const JOIN_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const JOIN_RATE_LIMIT_BLOCK_MS = 5 * 60 * 1000;

export class RoomManager {
  private rooms = new Map<string, RoomInternal>();
  private sessions = new Map<WebSocket, SocketSession>();
  private joinRateLimits = new Map<
    WebSocket,
    { failures: number[]; blockedUntilMs: number }
  >();
  private onMatchComplete?: (match: CompletedMatchInput) => void | Promise<void>;
  private botDelayMs: number;
  private botBidDelayMs: number;
  private hasCustomBotBidDelay: boolean;
  private botBidFirstDelayMs: number;
  private botDealWaitMs: number;
  private bidPhaseMaxMs: number;
  private bidHoldMs: number;
  private numberOnlyDecisionMs: number;
  private surrenderVoteMs: number;
  private trickPauseMs: number;
  private redealPauseMs: number;
  private dealHandsFn?: (mode: GameMode) => Card[][];

  constructor(options?: RoomManagerOptions) {
    this.onMatchComplete = options?.onMatchComplete;
    this.botDelayMs = options?.botDelayMs ?? BOT_MOVE_DELAY_MS;
    this.hasCustomBotBidDelay =
      options?.botBidDelayMs !== undefined ||
      options?.botDelayMs !== undefined ||
      Boolean(process.env.BOT_BID_DELAY_MS);
    this.botBidDelayMs =
      options?.botBidDelayMs ??
      (options?.botDelayMs !== undefined ? options.botDelayMs : BOT_BID_DELAY_MS);
    this.botBidFirstDelayMs =
      options?.botBidFirstDelayMs ?? BOT_BID_FIRST_DELAY_MS;
    this.botDealWaitMs =
      options?.botDealWaitMs ??
      (options?.botBidFirstDelayMs !== undefined ? 0 : BOT_BID_DEAL_WAIT_MS);
    this.bidPhaseMaxMs = options?.bidPhaseMaxMs ?? BID_PHASE_MAX_MS;
    this.bidHoldMs = options?.bidHoldMs ?? BID_HOLD_MS;
    this.numberOnlyDecisionMs =
      options?.numberOnlyDecisionMs ?? NUMBER_ONLY_DECISION_MS;
    this.surrenderVoteMs = options?.surrenderVoteMs ?? SURRENDER_VOTE_MS;
    this.trickPauseMs = options?.trickPauseMs ?? TRICK_PAUSE_MS;
    this.redealPauseMs = options?.redealPauseMs ?? DEFAULT_REDEAL_PAUSE_MS;
    this.dealHandsFn = options?.dealHandsFn;
  }

  handleDisconnect(ws: WebSocket): void {
    const session = this.sessions.get(ws);
    if (!session) return;
    this.sessions.delete(ws);

    const room = this.rooms.get(session.roomCode);
    if (!room) return;

    if (session.isObserver || session.seatIndex === null) {
      room.observers = room.observers.filter((o) => o.ws !== ws);
    } else {
      const seat = room.seats[session.seatIndex];
      if (seat && seat.ws === ws) {
        seat.ws = null;
      }
    }

    const anyConnected =
      room.seats.some((s) => s.ws !== null) ||
      room.observers.some((o) => o.ws !== null);
    if (!anyConnected && room.phase === 'lobby') {
      this.clearTimers(room);
      this.rooms.delete(room.roomCode);
      return;
    }

    this.broadcastState(room);
  }

  handleMessage(ws: WebSocket, msg: ClientMessage): void {
    switch (msg.type) {
      case 'create_room':
        this.createRoom(
          ws,
          msg.playerName,
          msg.mode,
          msg.roomName,
          msg.avatar,
          msg.accessCode,
        );
        break;
      case 'join_room':
        this.joinRoom(
          ws,
          msg.roomCode,
          msg.playerName,
          msg.reconnectToken,
          msg.avatar,
          msg.accessCode,
        );
        break;
      case 'set_avatar':
        this.handleSetAvatar(ws, msg.avatar, msg.seatIndex);
        break;
      case 'reconnect_room':
        this.reconnectRoom(ws, msg.roomCode, msg.reconnectToken);
        break;
      case 'update_room_config':
        this.updateRoomConfig(ws, msg.mode);
        break;
      case 'set_seat':
        this.setSeat(ws, msg.seatIndex, msg.kind, msg.name, msg.botDifficulty);
        break;
      case 'fill_bots':
        this.fillBots(ws, msg.botDifficulty);
        break;
      case 'claim_seat':
        this.claimSeat(ws, msg.seatIndex);
        break;
      case 'give_seat_to_observer':
        this.handleGiveSeatToObserver(ws, msg.observerIndex);
        break;
      case 'enter_observer_mode':
        this.handleEnterObserverMode(ws);
        break;
      case 'start_match':
        this.startMatch(ws);
        break;
      case 'number_only_decision':
        this.handleNumberOnlyDecision(ws, msg.decision);
        break;
      case 'place_bid':
        this.handlePlaceBid(ws, msg.bid);
        break;
      case 'select_trump':
        this.handleSelectTrump(ws, msg.suit);
        break;
      case 'play_card':
        this.handlePlayCard(ws, msg.cardId);
        break;
      case 'skipRound':
        this.handleSkipRound(ws);
        break;
      case 'start_surrender':
        this.handleStartSurrender(ws);
        break;
      case 'cast_surrender_vote':
        this.handleCastSurrenderVote(ws, msg.vote);
        break;
      case 'send_emoji':
        this.handleSendEmoji(ws, msg.kind, msg.emoji, msg.recipientSeatIndex);
        break;
      case 'next_round':
        this.handleNextRound(ws);
        break;
      case 'rematch':
        this.handleReturnToLobby(ws);
        break;
      case 'leave_room':
        this.leaveRoom(ws);
        break;
    }
  }

  private createRoom(
    ws: WebSocket,
    rawName: string,
    mode: GameMode,
    rawRoomName?: string,
    rawAvatar?: string,
    rawAccessCode?: string,
  ): void {
    const accessCode = (rawAccessCode ?? '').trim();
    if (!/^[A-Za-z0-9]{4,6}$/.test(accessCode)) {
      this.sendError(
        ws,
        'Access code must be 4 to 6 letters or digits.',
      );
      return;
    }

    this.leaveRoom(ws);

    const playerName = this.sanitizeName(rawName, 'Host');
    const roomName = this.sanitizeName(rawRoomName ?? 'Friends Table', 'Friends Table');
    const avatar = this.sanitizeAvatar(rawAvatar);
    const validMode: GameMode = mode === 4 ? 4 : 6;
    const roomCode = this.generateRoomCode();
    const token = this.generateToken();

    const seats: SeatSlot[] = [];
    for (let i = 0; i < validMode; i += 1) {
      if (i === 0) {
        seats.push({
          seatIndex: 0,
          kind: 'human',
          name: playerName,
          avatar,
          isHost: true,
          reconnectToken: token,
          ws,
        });
      } else {
        seats.push({
          seatIndex: i,
          kind: 'empty',
          name: 'Empty Seat',
          isHost: false,
          reconnectToken: null,
          ws: null,
        });
      }
    }

    const room: RoomInternal = {
      roomCode,
      roomName,
      accessCode,
      mode: validMode,
      phase: 'lobby',
      seats,
      observers: [],
      match: null,
      turnDeadline: null,
      lastRoundSummary: null,
      statusMessage: `${roomName} #${roomCode} created. Invite friends or add bots!`,
      turnTimer: null,
      holdTimer: null,
      botTimer: null,
      botTimers: new Map(),
      transitionTimer: null,
      surrenderTimer: null,
      botTimerMeta: null,
      transitionMeta: null,
      pausedTurnState: null,
      pausedTransitionState: null,
      lastJokerEventId: 0,
      lastTrumpEventId: 0,
      lastEmojiEventId: 0,
      lastEmojiSentAtMs: new Map(),
    };

    this.rooms.set(roomCode, room);
    this.sessions.set(ws, {
      roomCode,
      seatIndex: 0,
      isObserver: false,
      reconnectToken: token,
    });

    this.send(ws, {
      type: 'room_joined',
      roomCode,
      reconnectToken: token,
      seatIndex: 0,
    });
    this.broadcastState(room);
  }

  private joinRoom(
    ws: WebSocket,
    rawCode: string,
    rawName: string,
    reconnectToken?: string,
    rawAvatar?: string,
    rawAccessCode?: string,
  ): void {
    const nowMs = Date.now();
    const rateEntry = this.joinRateLimits.get(ws);
    if (rateEntry && rateEntry.blockedUntilMs > nowMs) {
      this.sendError(ws, 'Too many attempts. Try again in 5 minutes.');
      return;
    }

    const roomCode = rawCode.trim().replace(/^#/, '');
    const room = this.rooms.get(roomCode);
    const providedAccessCode = (rawAccessCode ?? '').trim();

    if (!room || room.accessCode !== providedAccessCode) {
      const entry = rateEntry ?? { failures: [], blockedUntilMs: 0 };
      entry.failures = entry.failures.filter(
        (ts) => nowMs - ts < JOIN_RATE_LIMIT_WINDOW_MS,
      );
      entry.failures.push(nowMs);
      if (entry.failures.length >= JOIN_RATE_LIMIT_MAX_ATTEMPTS) {
        entry.blockedUntilMs = nowMs + JOIN_RATE_LIMIT_BLOCK_MS;
        entry.failures = [];
        this.joinRateLimits.set(ws, entry);
        this.sendError(ws, 'Too many attempts. Try again in 5 minutes.');
        return;
      }
      this.joinRateLimits.set(ws, entry);
      this.sendError(ws, 'Wrong room code or access code');
      return;
    }

    this.joinRateLimits.delete(ws);

    if (reconnectToken) {
      const existingSeat = room.seats.find(
        (s) => s.reconnectToken === reconnectToken,
      );
      if (existingSeat) {
        this.attachSocketToSeat(ws, room, existingSeat.seatIndex, reconnectToken);
        return;
      }
      const existingObserver = room.observers.find(
        (o) => o.reconnectToken === reconnectToken,
      );
      if (existingObserver) {
        this.attachSocketToObserver(ws, room, existingObserver);
        return;
      }
    }

    const playerName = this.sanitizeName(rawName, 'Player');

    let targetSeat: SeatSlot | undefined;
    if (room.phase === 'lobby') {
      targetSeat = room.seats.find((s) => s.kind === 'empty');
      if (!targetSeat) {
        targetSeat = room.seats.find((s) => s.kind === 'human' && s.ws === null);
      }
      if (!targetSeat) {
        targetSeat = room.seats.find((s) => s.kind === 'bot');
      }
    }

    if (!targetSeat) {
      // Room is full or match is already in progress: join as a read-only observer.
      this.leaveRoom(ws);
      const token = this.generateToken();
      room.observers.push({
        name: playerName,
        reconnectToken: token,
        ws,
      });
      this.sessions.set(ws, {
        roomCode,
        seatIndex: null,
        isObserver: true,
        reconnectToken: token,
      });
      room.statusMessage = `${playerName} joined as an observer.`;
      this.send(ws, {
        type: 'room_joined',
        roomCode,
        reconnectToken: token,
        seatIndex: null,
        isObserver: true,
      });
      this.broadcastState(room);
      return;
    }

    this.leaveRoom(ws);

    const token = this.generateToken();
    const avatar = this.sanitizeAvatar(rawAvatar);
    targetSeat.kind = 'human';
    targetSeat.botDifficulty = undefined;
    targetSeat.name = playerName;
    targetSeat.avatar = avatar ?? targetSeat.avatar;
    targetSeat.reconnectToken = token;
    targetSeat.ws = ws;

    this.sessions.set(ws, {
      roomCode,
      seatIndex: targetSeat.seatIndex,
      isObserver: false,
      reconnectToken: token,
    });

    const teamLabel = getTeamName(getTeamForSeat(targetSeat.seatIndex));
    room.statusMessage = `${playerName} joined Seat ${targetSeat.seatIndex + 1} (${teamLabel}).`;
    this.send(ws, {
      type: 'room_joined',
      roomCode,
      reconnectToken: token,
      seatIndex: targetSeat.seatIndex,
    });
    this.broadcastState(room);
  }

  private reconnectRoom(
    ws: WebSocket,
    rawCode: string,
    reconnectToken: string,
  ): void {
    const roomCode = rawCode.trim().replace(/^#/, '');
    const room = this.rooms.get(roomCode);
    if (!room) {
      this.sendError(ws, `Room #${roomCode} no longer exists.`);
      return;
    }

    const seat = room.seats.find((s) => s.reconnectToken === reconnectToken);
    if (seat) {
      this.attachSocketToSeat(ws, room, seat.seatIndex, reconnectToken);
      return;
    }

    const observer = room.observers.find(
      (o) => o.reconnectToken === reconnectToken,
    );
    if (observer) {
      this.attachSocketToObserver(ws, room, observer);
      return;
    }

    this.sendError(ws, 'Could not restore your seat in this room.');
  }

  private attachSocketToObserver(
    ws: WebSocket,
    room: RoomInternal,
    observer: ObserverSlot,
  ): void {
    observer.ws = ws;
    this.sessions.set(ws, {
      roomCode: room.roomCode,
      seatIndex: null,
      isObserver: true,
      reconnectToken: observer.reconnectToken,
    });
    this.send(ws, {
      type: 'room_joined',
      roomCode: room.roomCode,
      reconnectToken: observer.reconnectToken,
      seatIndex: null,
      isObserver: true,
    });
    this.broadcastState(room);
  }

  private attachSocketToSeat(
    ws: WebSocket,
    room: RoomInternal,
    seatIndex: number,
    token: string,
  ): void {
    this.leaveRoom(ws);
    room.seats[seatIndex].ws = ws;
    this.sessions.set(ws, {
      roomCode: room.roomCode,
      seatIndex,
      isObserver: false,
      reconnectToken: token,
    });
    this.send(ws, {
      type: 'room_joined',
      roomCode: room.roomCode,
      reconnectToken: token,
      seatIndex,
    });
    this.broadcastState(room);
  }

  private leaveRoom(ws: WebSocket): void {
    const session = this.sessions.get(ws);
    if (!session) return;
    this.handleDisconnect(ws);
  }

  private updateRoomConfig(ws: WebSocket, mode?: GameMode): void {
    const ctx = this.requireHostInLobby(ws);
    if (!ctx) return;
    const { room } = ctx;

    if (mode !== undefined && (mode === 4 || mode === 6) && mode !== room.mode) {
      const oldSeats = room.seats;
      const newSeats: SeatSlot[] = [];

      for (let i = 0; i < mode; i += 1) {
        if (i < oldSeats.length) {
          newSeats.push(oldSeats[i]);
        } else {
          newSeats.push({
            seatIndex: i,
            kind: 'empty',
            name: 'Empty Seat',
            isHost: false,
            reconnectToken: null,
            ws: null,
          });
        }
      }

      for (let i = mode; i < oldSeats.length; i += 1) {
        const removed = oldSeats[i];
        if (removed.ws) {
          this.sessions.delete(removed.ws);
          this.sendError(removed.ws, 'Room switched to 4-player mode; your seat was removed.');
        }
      }

      room.mode = mode;
      room.seats = newSeats;
      room.statusMessage = `Switched to ${mode}-player mode.`;
      this.broadcastState(room);
    }
  }

  private setSeat(
    ws: WebSocket,
    seatIndex: number,
    kind: SeatKind,
    name?: string,
    botDifficulty?: BotDifficulty,
  ): void {
    const ctx = this.requireHostInLobby(ws);
    if (!ctx) return;
    const { room } = ctx;

    if (seatIndex < 0 || seatIndex >= room.mode) {
      this.sendError(ws, 'Invalid seat index.');
      return;
    }

    const seat = room.seats[seatIndex];
    if (seat.isHost && kind !== 'human') {
      this.sendError(ws, 'Host seat must remain human.');
      return;
    }

    if (kind === 'empty') {
      if (seat.ws) {
        this.sessions.delete(seat.ws);
        this.sendError(seat.ws, 'Host cleared your seat.');
      }
      seat.kind = 'empty';
      seat.botDifficulty = undefined;
      seat.ws = null;
      seat.reconnectToken = null;
      seat.name = 'Empty Seat';
    } else if (kind === 'bot') {
      if (seat.ws) {
        this.sessions.delete(seat.ws);
        this.sendError(seat.ws, 'Host replaced your seat with a bot.');
      }
      const difficulty: BotDifficulty = botDifficulty ?? 'medium';
      const diffLabel = difficulty.charAt(0).toUpperCase() + difficulty.slice(1);
      seat.kind = 'bot';
      seat.botDifficulty = difficulty;
      seat.ws = null;
      seat.reconnectToken = null;
      seat.name = this.sanitizeName(
        name ?? `Bot ${seatIndex + 1} (${diffLabel})`,
        `Bot ${seatIndex + 1}`,
      );
    } else {
      seat.kind = 'human';
      seat.botDifficulty = undefined;
      if (!seat.ws) {
        seat.name = this.sanitizeName(name ?? 'Open Seat', 'Open Seat');
      } else if (name) {
        seat.name = this.sanitizeName(name, seat.name);
      }
    }

    this.broadcastState(room);
  }

  private fillBots(ws: WebSocket, botDifficulty?: BotDifficulty): void {
    const ctx = this.requireHostInLobby(ws);
    if (!ctx) return;
    const { room } = ctx;
    const difficulty: BotDifficulty = botDifficulty ?? 'medium';
    const diffLabel = difficulty.charAt(0).toUpperCase() + difficulty.slice(1);

    for (const seat of room.seats) {
      if (seat.kind === 'empty') {
        seat.kind = 'bot';
        seat.botDifficulty = difficulty;
        seat.name = `Bot ${seat.seatIndex + 1} (${diffLabel})`;
      }
    }
    room.statusMessage = 'Filled empty seats with bots.';
    this.broadcastState(room);
  }

  private isRoundBoundary(room: RoomInternal): boolean {
    if (room.phase === 'lobby' || room.phase === 'round_result') {
      return true;
    }
    return (
      room.phase === 'bidding' &&
      (room.match?.bidHistory.length ?? 0) === 0 &&
      (room.match?.trickNumber ?? 0) === 0
    );
  }

  private handleGiveSeatToObserver(
    ws: WebSocket,
    observerIndex?: number,
  ): void {
    const ctx = this.requireSession(ws);
    if (!ctx) return;
    const { room, session } = ctx;

    if (!this.isRoundBoundary(room)) {
      this.sendError(
        ws,
        'Seats can only be handed over at the start or end of a round.',
      );
      return;
    }

    const connectedObservers = room.observers.filter((o) => o.ws !== null);
    if (connectedObservers.length === 0) {
      this.sendError(ws, 'No observer is waiting for a seat.');
      return;
    }

    const chosenObs =
      observerIndex !== undefined &&
      observerIndex >= 0 &&
      observerIndex < connectedObservers.length
        ? connectedObservers[observerIndex]
        : connectedObservers[0];

    const seat = room.seats[session.seatIndex];
    const oldName = seat.name;
    const oldToken = seat.reconnectToken ?? this.generateToken();
    const oldWs = seat.ws;

    // Remove chosen observer from observer list
    room.observers = room.observers.filter((o) => o !== chosenObs);

    // Move seated player into observer list
    room.observers.push({
      name: oldName,
      reconnectToken: oldToken,
      ws: oldWs,
    });
    if (oldWs) {
      this.sessions.set(oldWs, {
        roomCode: room.roomCode,
        seatIndex: null,
        isObserver: true,
        reconnectToken: oldToken,
      });
      this.send(oldWs, {
        type: 'room_joined',
        roomCode: room.roomCode,
        reconnectToken: oldToken,
        seatIndex: null,
        isObserver: true,
      });
    }

    // Move observer into the seat (keeping seat.isHost so room retains host)
    seat.kind = 'human';
    seat.botDifficulty = undefined;
    seat.name = chosenObs.name;
    seat.avatar = undefined;
    seat.reconnectToken = chosenObs.reconnectToken;
    seat.ws = chosenObs.ws;

    if (chosenObs.ws) {
      this.sessions.set(chosenObs.ws, {
        roomCode: room.roomCode,
        seatIndex: seat.seatIndex,
        isObserver: false,
        reconnectToken: chosenObs.reconnectToken,
      });
      this.send(chosenObs.ws, {
        type: 'room_joined',
        roomCode: room.roomCode,
        reconnectToken: chosenObs.reconnectToken,
        seatIndex: seat.seatIndex,
        isObserver: false,
      });
    }

    room.statusMessage = `${chosenObs.name} took Seat ${seat.seatIndex + 1}; ${oldName} is now observing.`;
    this.broadcastState(room);
  }

  private handleEnterObserverMode(ws: WebSocket): void {
    const ctx = this.requireSession(ws);
    if (!ctx) return;
    const { room, session } = ctx;

    if (room.phase !== 'lobby') {
      this.sendError(
        ws,
        'You can switch to observer mode in the lobby or hand over your seat at the end of a round.',
      );
      return;
    }

    const currentSeat = room.seats[session.seatIndex];
    const playerName = currentSeat.name;
    const wasHost = currentSeat.isHost;
    const token = currentSeat.reconnectToken ?? this.generateToken();

    currentSeat.kind = 'empty';
    currentSeat.botDifficulty = undefined;
    currentSeat.name = 'Empty Seat';
    currentSeat.avatar = undefined;
    currentSeat.isHost = false;
    currentSeat.reconnectToken = null;
    currentSeat.ws = null;

    if (wasHost) {
      const nextHuman = room.seats.find(
        (s) => s.kind === 'human' && s.ws !== null,
      );
      if (nextHuman) {
        nextHuman.isHost = true;
      }
    }

    room.observers.push({
      name: playerName,
      reconnectToken: token,
      ws,
    });

    this.sessions.set(ws, {
      roomCode: room.roomCode,
      seatIndex: null,
      isObserver: true,
      reconnectToken: token,
    });

    room.statusMessage = `${playerName} switched to observer mode.`;
    this.send(ws, {
      type: 'room_joined',
      roomCode: room.roomCode,
      reconnectToken: token,
      seatIndex: null,
      isObserver: true,
    });
    this.broadcastState(room);
  }

  private claimSeat(ws: WebSocket, targetSeatIndex: number): void {
    const session = this.sessions.get(ws);
    if (!session) {
      this.sendError(ws, 'You are not in a room.');
      return;
    }
    const room = this.rooms.get(session.roomCode);
    if (!room) {
      this.sessions.delete(ws);
      this.sendError(ws, 'Room no longer exists.');
      return;
    }

    if (!this.isRoundBoundary(room)) {
      this.sendError(
        ws,
        'Seats can only be switched at the start or end of a round.',
      );
      return;
    }
    if (targetSeatIndex < 0 || targetSeatIndex >= room.mode) {
      this.sendError(ws, 'Invalid seat.');
      return;
    }

    const targetSeat = room.seats[targetSeatIndex];
    if (targetSeat.ws !== null) {
      this.sendError(ws, 'That seat is already occupied.');
      return;
    }

    if (session.isObserver || session.seatIndex === null) {
      if (room.phase !== 'lobby' && targetSeat.kind !== 'bot') {
        this.sendError(ws, 'That seat is not available.');
        return;
      }
      const obsIdx = room.observers.findIndex((o) => o.ws === ws);
      const obs =
        obsIdx >= 0
          ? room.observers.splice(obsIdx, 1)[0]
          : { name: 'Player', reconnectToken: session.reconnectToken, ws };
      const hasHost = room.seats.some((s) => s.kind === 'human' && s.isHost);

      targetSeat.kind = 'human';
      targetSeat.botDifficulty = undefined;
      targetSeat.name = obs.name;
      targetSeat.avatar = undefined;
      targetSeat.isHost = !hasHost;
      targetSeat.reconnectToken = obs.reconnectToken;
      targetSeat.ws = ws;

      this.sessions.set(ws, {
        roomCode: room.roomCode,
        seatIndex: targetSeatIndex,
        isObserver: false,
        reconnectToken: obs.reconnectToken,
      });

      room.statusMessage = `${obs.name} sat in Seat ${targetSeatIndex + 1}.`;
      this.send(ws, {
        type: 'room_joined',
        roomCode: room.roomCode,
        reconnectToken: obs.reconnectToken,
        seatIndex: targetSeatIndex,
        isObserver: false,
      });
      this.broadcastState(room);
      return;
    }

    const currentSeat = room.seats[session.seatIndex];
    if (targetSeat.seatIndex === currentSeat.seatIndex) return;

    const playerName = currentSeat.name;
    const playerAvatar = currentSeat.avatar;
    const wasHost = currentSeat.isHost;
    const token = currentSeat.reconnectToken ?? this.generateToken();

    if (targetSeat.kind === 'bot') {
      currentSeat.kind = 'bot';
      currentSeat.botDifficulty = targetSeat.botDifficulty ?? 'medium';
      currentSeat.name = targetSeat.name;
      currentSeat.avatar = targetSeat.avatar;
    } else {
      currentSeat.kind = 'empty';
      currentSeat.botDifficulty = undefined;
      currentSeat.name = 'Empty Seat';
      currentSeat.avatar = undefined;
    }
    currentSeat.isHost = false;
    currentSeat.reconnectToken = null;
    currentSeat.ws = null;

    targetSeat.kind = 'human';
    targetSeat.botDifficulty = undefined;
    targetSeat.name = playerName;
    targetSeat.avatar = playerAvatar;
    targetSeat.isHost = wasHost;
    targetSeat.reconnectToken = token;
    targetSeat.ws = ws;

    session.seatIndex = targetSeatIndex;
    session.reconnectToken = token;

    room.statusMessage = `${playerName} moved to Seat ${targetSeatIndex + 1}.`;
    this.send(ws, {
      type: 'room_joined',
      roomCode: room.roomCode,
      reconnectToken: token,
      seatIndex: targetSeatIndex,
    });
    this.broadcastState(room);
  }

  private startMatch(ws: WebSocket): void {
    const ctx = this.requireHostInLobby(ws);
    if (!ctx) return;
    const { room } = ctx;

    if (room.seats.some((s) => s.kind === 'empty')) {
      this.sendError(ws, 'Fill all seats before starting the match.');
      return;
    }

    const unoccupiedHuman = room.seats.some(
      (s) => s.kind === 'human' && s.ws === null,
    );
    if (unoccupiedHuman) {
      this.sendError(ws, 'Wait for all human seats to connect or replace with a bot.');
      return;
    }

    this.clearTimers(room);
    const botSeats = room.seats
      .filter((s) => s.kind === 'bot')
      .map((s) => s.seatIndex);
    const initialMatch = createPureMatchState(room.mode, [0, 0], {
      nowMs: Date.now(),
      decisionMs: this.numberOnlyDecisionMs,
      bidPhaseMaxMs: this.bidPhaseMaxMs,
      hands: this.dealHandsFn?.(room.mode),
      botSeats,
    });
    room.match = initialMatch;
    room.lastRoundSummary = null;
    room.phase = initialMatch.phase;
    room.statusMessage =
      initialMatch.phase === 'number_only_check'
        ? `Waiting for ${room.seats[initialMatch.numberOnlySeatIndex!].name} to decide on a new deal.`
        : `Round ${initialMatch.roundNumber} dealt! All players may bid (5–9) or Pass.`;

    this.scheduleTurn(room);
    this.broadcastState(room);
  }

  private handleReturnToLobby(ws: WebSocket): void {
    const ctx = this.requireSession(ws);
    if (!ctx) return;
    const { room, session } = ctx;

    if (!room.seats[session.seatIndex].isHost) {
      this.sendError(ws, 'Only the host can return the room to lobby.');
      return;
    }
    if (room.phase !== 'match_over') {
      this.sendError(ws, 'Match is not finished yet.');
      return;
    }

    this.clearTimers(room);
    room.match = null;
    room.phase = 'lobby';
    room.turnDeadline = null;
    room.lastRoundSummary = null;
    room.statusMessage = 'Returned to lobby with the same players. Ready for a new match!';
    this.broadcastState(room);
  }

  private handleNextRound(ws: WebSocket): void {
    const ctx = this.requireSession(ws);
    if (!ctx) return;
    const { room } = ctx;

    if (room.phase !== 'round_result' || !room.match) {
      return;
    }

    this.clearTimers(room);
    const botSeats = room.seats
      .filter((s) => s.kind === 'bot')
      .map((s) => s.seatIndex);
    room.match = startPureRound(room.match, {
      nowMs: Date.now(),
      decisionMs: this.numberOnlyDecisionMs,
      bidPhaseMaxMs: this.bidPhaseMaxMs,
      hands: this.dealHandsFn?.(room.mode),
      botSeats,
    });
    room.phase = room.match.phase;
    room.lastRoundSummary = null;
    room.statusMessage =
      room.match.phase === 'number_only_check'
        ? `Waiting for ${room.seats[room.match.numberOnlySeatIndex!].name} to decide on a new deal.`
        : `Round ${room.match.roundNumber} dealt! All players may bid (5–9) or Pass.`;
    this.scheduleTurn(room);
    this.broadcastState(room);
  }

  private handleNumberOnlyDecision(
    ws: WebSocket,
    decision: 'dismiss' | 'cancel',
  ): void {
    const ctx = this.requireSession(ws);
    if (!ctx) return;
    const { room, session } = ctx;

    if (!room.match || room.phase !== 'number_only_check') {
      this.sendError(ws, 'Not currently in a number-only hand decision window.');
      return;
    }
    if (room.match.numberOnlySeatIndex !== session.seatIndex) {
      this.sendError(ws, 'Only the player with the number-only hand can decide.');
      return;
    }
    if (decision !== 'dismiss' && decision !== 'cancel') {
      this.sendError(ws, 'Invalid number-only hand decision.');
      return;
    }

    try {
      const next = applyPureNumberOnlyDecision(
        room.match,
        session.seatIndex,
        decision,
        {
          nowMs: Date.now(),
          decisionMs: this.numberOnlyDecisionMs,
          bidPhaseMaxMs: this.bidPhaseMaxMs,
          nextHands:
            decision === 'dismiss' ? this.dealHandsFn?.(room.mode) : undefined,
        },
      );
      this.afterNumberOnlyState(room, next, decision);
    } catch (err) {
      this.sendError(
        ws,
        err instanceof Error ? err.message : 'Unable to process decision.',
      );
    }
  }

  private afterNumberOnlyState(
    room: RoomInternal,
    next: PureMatchState,
    _action: 'dismiss' | 'cancel' | 'timeout',
  ): void {
    this.clearTimers(room);
    room.match = next;
    room.phase = next.phase;

    if (next.phase === 'number_only_check') {
      const targetSeat = room.seats[next.numberOnlySeatIndex!];
      room.statusMessage = `Waiting for ${targetSeat.name} to decide on a new deal.`;
      this.scheduleTurn(room);
      this.broadcastState(room);
      return;
    }

    room.statusMessage = `Round ${next.roundNumber} dealt! All players may bid (5–9) or Pass.`;
    this.scheduleTurn(room);
    this.broadcastState(room);
  }

  private handlePlaceBid(ws: WebSocket, bid: number | 'skip'): void {
    const ctx = this.requireSession(ws);
    if (!ctx) return;
    const { room, session } = ctx;

    if (!room.match || room.phase !== 'bidding') {
      this.sendError(ws, 'Bidding phase has closed.');
      return;
    }
    if (room.match.paused || room.match.surrenderState?.paused) {
      this.sendError(ws, 'Surrender vote in progress');
      return;
    }

    const prevRedealCount = room.match.redealCount;
    const prevHoldUntil = room.match.holdUntil ?? null;
    try {
      const next = applyPureBid(
        room.match,
        session.seatIndex,
        bid === 'skip' ? 'pass' : bid,
        { nowMs: Date.now(), holdMs: this.bidHoldMs },
      );
      this.afterBidState(
        room,
        next,
        session.seatIndex,
        bid,
        false,
        prevRedealCount,
        prevHoldUntil,
      );
    } catch (err) {
      this.sendError(ws, err instanceof Error ? err.message : 'Invalid bid.');
    }
  }

  private afterBidState(
    room: RoomInternal,
    next: PureMatchState,
    actorSeat: number | null,
    bid: number | 'skip',
    timedOut: boolean,
    prevRedealCount: number,
    prevHoldUntil: number | null,
  ): void {
    room.match = next;

    if (next.redealCount > prevRedealCount) {
      this.clearTimers(room);
      const voidSummary = next.roundHistory[next.roundHistory.length - 1] ?? null;
      room.lastRoundSummary = voidSummary;
      room.phase = next.phase;
      room.statusMessage =
        next.phase === 'number_only_check'
          ? `All players passed! Round void — waiting for ${room.seats[next.numberOnlySeatIndex!].name} to decide on a new deal.`
          : `All players passed! Round void — redealt Round ${next.roundNumber}.`;
      this.scheduleTurn(room);
      this.broadcastState(room);
      return;
    }

    room.phase = next.phase;

    if (next.phase === 'trump_selection') {
      this.clearTimers(room);
      const winner = room.seats[next.highestBidderSeatIndex!];
      room.statusMessage = timedOut
        ? `Hold expired — ${winner.name} won the bid (${next.highestBid})! Selecting trump suit...`
        : `${winner.name} won the bid (${next.highestBid})! Selecting trump suit...`;
      this.scheduleTurn(room);
      this.broadcastState(room);
      return;
    }

    // Bidding phase remains open. Update holdTimer / turnDeadline if a new highest bid started/restarted the hold.
    const nextHoldUntil = next.holdUntil ?? null;
    if (nextHoldUntil !== null) {
      room.turnDeadline = {
        seatIndex: next.highestBidderSeatIndex!,
        phase: 'bidding',
        expiresAtMs: nextHoldUntil,
        durationMs: this.bidHoldMs,
      };
      if (nextHoldUntil !== prevHoldUntil) {
        this.scheduleHoldTimer(room, nextHoldUntil);
        this.scheduleAllBotBids(room);
      }
      const holder = room.seats[next.highestBidderSeatIndex!];
      const holdSecs = Math.max(1, Math.ceil(this.bidHoldMs / 1000));
      room.statusMessage = `Bid ${next.highestBid} held by ${holder.name}. Override or wait ${holdSecs}s.`;
    } else if (actorSeat !== null) {
      const actor = room.seats[actorSeat];
      room.statusMessage =
        bid === 'skip'
          ? `${actor.name} passed.`
          : `${actor.name} bid ${bid}!`;
    }

    this.broadcastState(room);
  }

  private handleSelectTrump(ws: WebSocket, suit: Suit): void {
    const ctx = this.requireSession(ws);
    if (!ctx) return;
    const { room, session } = ctx;

    if (!room.match || room.phase !== 'trump_selection') {
      this.sendError(ws, 'Not currently selecting trump suit.');
      return;
    }
    if (room.match.paused || room.match.surrenderState?.paused) {
      this.sendError(ws, 'Surrender vote in progress');
      return;
    }
    if (room.match.currentTurnSeatIndex !== session.seatIndex) {
      this.sendError(ws, 'Only the highest bidder can choose the trump suit.');
      return;
    }

    try {
      const next = applyPureTrumpChoice(room.match, session.seatIndex, suit);
      this.afterTrumpState(room, next, session.seatIndex, false);
    } catch (err) {
      this.sendError(ws, err instanceof Error ? err.message : 'Invalid trump suit.');
    }
  }

  private afterTrumpState(
    room: RoomInternal,
    next: PureMatchState,
    actorSeat: number,
    timedOut: boolean,
  ): void {
    this.clearTimers(room);
    room.match = next;
    room.phase = next.phase;
    const suit = next.trumpSuit!;
    const suitLabel = suit.charAt(0).toUpperCase() + suit.slice(1);
    const leader = room.seats[actorSeat];
    room.statusMessage = timedOut
      ? `Trump timer expired — chose ${suitLabel}s! ${leader.name} leads.`
      : `${leader.name} chose ${suitLabel}s as trump! ${leader.name} leads.`;

    this.scheduleTurn(room);
    this.broadcastState(room);
  }

  private handlePlayCard(ws: WebSocket, cardId: string): void {
    const ctx = this.requireSession(ws);
    if (!ctx) return;
    const { room, session } = ctx;

    if (!room.match || room.phase !== 'playing') {
      this.sendError(ws, 'Not currently in card play phase.');
      return;
    }
    if (room.match.paused || room.match.surrenderState?.paused) {
      this.sendError(ws, 'Surrender vote in progress');
      return;
    }
    if (room.match.currentTurnSeatIndex !== session.seatIndex) {
      this.sendError(ws, 'It is not your turn to play.');
      return;
    }

    try {
      const prevTrickNum = room.match.trickNumber;
      const next = applyPureCardPlay(room.match, session.seatIndex, cardId);
      this.afterCardPlayState(room, next, session.seatIndex, prevTrickNum, false);
    } catch (err) {
      this.sendError(ws, err instanceof Error ? err.message : 'Illegal card play.');
    }
  }

  private handleSkipRound(ws: WebSocket): void {
    const ctx = this.requireSession(ws);
    if (!ctx) return;
    const { room, session } = ctx;

    if (!room.seats[session.seatIndex].isHost) {
      this.sendError(ws, 'Only the host can skip the round.');
      return;
    }
    if (
      !room.match ||
      (room.phase !== 'playing' && room.phase !== 'trick_resolution')
    ) {
      this.sendError(ws, 'Cannot skip round outside active play.');
      return;
    }
    if (room.match.paused || room.match.surrenderState?.paused) {
      this.sendError(ws, 'Surrender vote in progress');
      return;
    }

    try {
      const next = applyPureSkipRound(room.match);
      this.finalizeRoundOrMatch(room, next);
    } catch (err) {
      this.sendError(
        ws,
        err instanceof Error ? err.message : 'Round outcome is not decided yet.',
      );
    }
  }

  private afterCardPlayState(
    room: RoomInternal,
    next: PureMatchState,
    actorSeat: number,
    prevTrickNum: number,
    timedOut: boolean,
  ): void {
    this.clearTimers(room);
    room.match = next;

    const lastPlayedCard = next.playedCards[next.playedCards.length - 1];
    if (lastPlayedCard?.kind === 'joker') {
      room.lastJokerEventId += 1;
    }
    if (
      next.trumpSuit !== null &&
      lastPlayedCard?.kind === 'standard' &&
      lastPlayedCard.suit === next.trumpSuit
    ) {
      const priorTrumpPlayed = next.playedCards
        .slice(0, -1)
        .some((c) => c.kind === 'standard' && c.suit === next.trumpSuit);
      if (!priorTrumpPlayed) {
        room.lastTrumpEventId += 1;
      }
    }

    const trickCompleted =
      next.trickNumber > prevTrickNum ||
      next.phase === 'round_result' ||
      next.phase === 'match_over';

    if (!trickCompleted) {
      room.phase = 'playing';
      const nextSeat = room.seats[next.currentTurnSeatIndex!];
      room.statusMessage = timedOut
        ? `${room.seats[actorSeat].name} timed out (auto-played). ${nextSeat.name}'s turn.`
        : `${nextSeat.name}'s turn to play.`;
      this.scheduleTurn(room);
      this.broadcastState(room);
      return;
    }

    // Show completed trick briefly on table before advancing
    const res = next.lastTrick!;
    room.phase = 'trick_resolution';
    room.turnDeadline = null;

    if (res.deadlock) {
      room.statusMessage = 'Joker-only hand, lead void.';
    } else if (res.isVoid) {
      room.statusMessage = 'Both Jokers clashed on the final trick! Trick is void.';
    } else {
      const winnerSeat = room.seats[res.winnerSeatIndex!];
      const teamLabel =
        res.winnerTeam !== null ? getTeamName(res.winnerTeam) : 'Unknown';
      room.statusMessage = `${winnerSeat.name} (${teamLabel}) won trick ${res.trickNumber}!`;
    }

    this.broadcastState(room);
    this.scheduleTrickTransition(room, next, this.trickPauseMs);
  }

  private scheduleTrickTransition(
    room: RoomInternal,
    next: PureMatchState,
    delayMs: number,
  ): void {
    const scheduledAtMs = Date.now();
    room.transitionMeta = { scheduledAtMs, delayMs, next };
    room.transitionTimer = setTimeout(() => {
      room.transitionMeta = null;
      if (!room.match || room.match.paused || room.match.surrenderState?.paused) {
        return;
      }
      if (next.phase === 'playing') {
        room.phase = 'playing';
        const leader = room.seats[next.currentTurnSeatIndex!];
        room.statusMessage = `Trick ${next.trickNumber}/${getTotalTricksPerRound(room.mode)} — ${leader.name} leads.`;
        this.scheduleTurn(room);
        this.broadcastState(room);
      } else {
        this.finalizeRoundOrMatch(room, next);
      }
    }, delayMs);
  }

  private finalizeRoundOrMatch(room: RoomInternal, next: PureMatchState): void {
    this.clearTimers(room);
    room.match = next;
    const summary = next.roundHistory[next.roundHistory.length - 1] ?? null;
    room.lastRoundSummary = summary;
    room.phase = next.phase;
    room.turnDeadline = null;

    if (next.phase === 'match_over') {
      const winLabel = getTeamName(next.matchWinnerTeam!);
      room.statusMessage = `Match over! ${winLabel} wins (${next.teamScores[0]} to ${next.teamScores[1]}).`;
      const players: MatchPlayerEntry[] = room.seats.map((seat) => ({
        seatIndex: seat.seatIndex,
        team: getTeamForSeat(seat.seatIndex),
        kind: seat.kind,
        name: seat.name,
      }));
      void Promise.resolve(
        this.onMatchComplete?.({
          roomCode: room.roomCode,
          mode: room.mode,
          winnerTeam: next.matchWinnerTeam!,
          team0Score: next.teamScores[0],
          team1Score: next.teamScores[1],
          roundsPlayed: next.roundHistory.length,
          players,
        }),
      ).catch((err) => {
        console.error('Failed to persist match result:', err);
      });
    } else if (summary) {
      const teamLabel =
        summary.biddingTeam !== null ? getTeamName(summary.biddingTeam) : 'Team';
      if (summary.surrenderLabel) {
        room.statusMessage = summary.surrenderLabel;
      } else if (summary.skipReason) {
        room.statusMessage = `${teamLabel} round ended: ${summary.skipReason} (${summary.scoreDeltas[summary.biddingTeam ?? 0] > 0 ? `+${summary.bidAmount}` : `-${summary.bidAmount}`}).`;
      } else {
        room.statusMessage = summary.bidMet
          ? `${teamLabel} made their bid of ${summary.bidAmount} (+${summary.bidAmount}).`
          : `${teamLabel} missed their bid of ${summary.bidAmount} (-${summary.bidAmount}).`;
      }
    }

    this.broadcastState(room);
  }

  private scheduleTurn(room: RoomInternal): void {
    const match = room.match;
    if (!match) {
      room.turnDeadline = null;
      return;
    }

    if (match.phase === 'number_only_check') {
      const seatIndex = match.numberOnlySeatIndex!;
      const durationMs = this.numberOnlyDecisionMs;
      const expiresAtMs = match.numberOnlyDeadlineMs ?? Date.now() + durationMs;
      const waitMs = Math.max(0, expiresAtMs - Date.now());
      room.turnDeadline = {
        seatIndex,
        phase: 'number_only_check',
        expiresAtMs,
        durationMs,
      };
      room.turnTimer = setTimeout(() => {
        if (
          !room.match ||
          room.phase !== 'number_only_check' ||
          room.match.numberOnlySeatIndex !== seatIndex
        ) {
          return;
        }
        const next = applyPureNumberOnlyTimeout(room.match, {
          nowMs: Date.now(),
          decisionMs: this.numberOnlyDecisionMs,
          bidPhaseMaxMs: this.bidPhaseMaxMs,
        });
        this.afterNumberOnlyState(room, next, 'timeout');
      }, waitMs);
      return;
    }

    if (match.phase === 'bidding') {
      const phaseDeadline =
        match.bidPhaseDeadlineMs ?? Date.now() + this.bidPhaseMaxMs;
      room.turnDeadline =
        match.holdUntil != null
          ? {
              seatIndex: match.highestBidderSeatIndex!,
              phase: 'bidding',
              expiresAtMs: match.holdUntil,
              durationMs: this.bidHoldMs,
            }
          : {
              seatIndex: -1,
              phase: 'bidding',
              expiresAtMs: phaseDeadline,
              durationMs: this.bidPhaseMaxMs,
            };

      const capDelayMs = Math.max(0, phaseDeadline - Date.now());
      room.turnTimer = setTimeout(() => {
        if (!room.match || room.phase !== 'bidding') {
          return;
        }
        // When the 20s bidding cap expires, close bidding and resolve the current highest bid (even if a hold is running).
        const prevRedeal = room.match.redealCount;
        const next = applyPureBidTimeout(room.match, { nowMs: Date.now() });
        this.afterBidState(room, next, null, 'skip', true, prevRedeal, null);
      }, capDelayMs);

      if (match.holdUntil != null) {
        this.scheduleHoldTimer(room, match.holdUntil);
      }
      this.scheduleAllBotBids(room);
      return;
    }

    if (
      match.currentTurnSeatIndex === null ||
      (match.phase !== 'trump_selection' && match.phase !== 'playing')
    ) {
      room.turnDeadline = null;
      return;
    }

    const phase = match.phase;
    const seatIndex = match.currentTurnSeatIndex;
    const seat = room.seats[seatIndex];
    const durationMs =
      phase === 'trump_selection' ? TRUMP_SELECTION_MS : PLAY_TURN_MS;

    room.turnDeadline = {
      seatIndex,
      phase,
      expiresAtMs: Date.now() + durationMs,
      durationMs,
    };

    if (seat.kind === 'bot') {
      const botDelay = this.botDelayMs;
      room.botTimerMeta = {
        scheduledAtMs: Date.now(),
        delayMs: botDelay,
        phase,
        seatIndex,
      };
      room.botTimer = setTimeout(() => {
        room.botTimerMeta = null;
        this.executeBotTurn(room, phase, seatIndex);
      }, botDelay);
      return;
    }

    this.scheduleHumanTurnTimeout(room, phase, seatIndex, durationMs);
  }

  private scheduleHumanTurnTimeout(
    room: RoomInternal,
    phase: 'trump_selection' | 'playing',
    seatIndex: number,
    waitMs: number,
  ): void {
    room.turnTimer = setTimeout(() => {
      if (
        !room.match ||
        room.match.paused ||
        room.match.surrenderState?.paused ||
        room.phase !== phase ||
        room.match.currentTurnSeatIndex !== seatIndex
      ) {
        return;
      }
      if (phase === 'trump_selection') {
        const next = applyPureTrumpTimeout(room.match);
        this.afterTrumpState(room, next, seatIndex, true);
      } else if (phase === 'playing') {
        const prevTrick = room.match.trickNumber;
        const next = applyPurePlayTimeout(room.match);
        this.afterCardPlayState(room, next, seatIndex, prevTrick, true);
      }
    }, waitMs);
  }

  private scheduleHoldTimer(room: RoomInternal, holdUntil: number): void {
    if (room.holdTimer) {
      clearTimeout(room.holdTimer);
      room.holdTimer = null;
    }
    const waitMs = Math.max(0, holdUntil - Date.now());
    room.holdTimer = setTimeout(() => {
      room.holdTimer = null;
      if (
        !room.match ||
        room.phase !== 'bidding' ||
        room.match.holdUntil == null
      ) {
        return;
      }
      const prevRedeal = room.match.redealCount;
      const prevHold = room.match.holdUntil;
      const next = applyPureHoldExpiry(room.match, Math.max(Date.now(), prevHold));
      this.afterBidState(room, next, null, 'skip', true, prevRedeal, prevHold);
    }, waitMs);
  }

  private scheduleAllBotBids(room: RoomInternal): void {
    const match = room.match;
    if (!match || room.phase !== 'bidding') {
      return;
    }

    // Clear existing pending bot bid timers when re-evaluating against a new highest bid
    for (const timer of room.botTimers.values()) {
      clearTimeout(timer);
    }
    room.botTimers.clear();

    const startOffset = (match.dealerSeatIndex + 1) % room.mode;
    let botOrdinal = 0;

    for (let i = 0; i < room.mode; i += 1) {
      const seatIndex = (startOffset + i) % room.mode;
      const seat = room.seats[seatIndex];
      if (!seat || seat.kind !== 'bot') {
        continue;
      }
      if (match.highestBidderSeatIndex === seatIndex) {
        continue;
      }
      const prevSub = getSeatBidStatus(match.bidHistory, seatIndex);
      if (prevSub?.bid === 'skip') {
        continue;
      }

      const difficulty: BotDifficulty = seat.botDifficulty ?? 'medium';
      const hand = match.hands[seatIndex];
      const candidate = chooseBotBid(hand, match.highestBid, room.mode, difficulty);

      // Bots must not override a bid that they cannot beat under their own strategy.
      if (prevSub !== null && candidate === 'skip') {
        continue;
      }

      const minReadyAt =
        (match.biddingStartedAtMs ?? Date.now()) +
        this.botBidFirstDelayMs +
        this.botDealWaitMs;
      const remainingFirstWaitMs = Math.max(0, minReadyAt - Date.now());

      const firstStaggerMs =
        this.botBidFirstDelayMs >= 1000
          ? Math.min(750, botOrdinal * 150) + Math.floor(Math.random() * 200)
          : Math.min(25, botOrdinal * 5);

      const delayMs =
        prevSub === null
          ? remainingFirstWaitMs + firstStaggerMs
          : this.hasCustomBotBidDelay
            ? Math.max(
                5,
                this.botBidDelayMs +
                  botOrdinal * Math.min(this.botBidDelayMs, 20),
              )
            : BOT_BID_MIN_DELAY_MS +
              Math.min(800, botOrdinal * 160) +
              Math.floor(Math.random() * 200);
      botOrdinal += 1;

      const timer = setTimeout(() => {
        room.botTimers.delete(seatIndex);
        this.executeBotBid(room, seatIndex);
      }, delayMs);
      room.botTimers.set(seatIndex, timer);
    }
  }

  tryBotBid(
    roomCode: string,
    seatIndex: number,
  ): { ok: boolean; error?: string } {
    const room = this.rooms.get(roomCode);
    if (!room || !room.match || room.phase !== 'bidding') {
      return { ok: false, error: 'Bidding phase has closed.' };
    }
    const seat = room.seats[seatIndex];
    if (!seat || seat.kind !== 'bot') {
      return { ok: false, error: 'Seat is not a bot.' };
    }
    const difficulty: BotDifficulty = seat.botDifficulty ?? 'medium';
    const hand = room.match.hands[seatIndex];
    const botBid = chooseBotBid(
      hand,
      room.match.highestBid,
      room.mode,
      difficulty,
    );
    const prevRedeal = room.match.redealCount;
    const prevHold = room.match.holdUntil ?? null;
    try {
      const next = applyPureBid(
        room.match,
        seatIndex,
        botBid === 'skip' ? 'pass' : botBid,
        {
          nowMs: Date.now(),
          holdMs: this.bidHoldMs,
          isBot: true,
          botFirstDelayMs: this.botBidFirstDelayMs,
        },
      );
      this.afterBidState(
        room,
        next,
        seatIndex,
        botBid,
        false,
        prevRedeal,
        prevHold,
      );
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Bot bid rejected.',
      };
    }
  }

  private executeBotBid(room: RoomInternal, seatIndex: number): void {
    const match = room.match;
    if (
      !match ||
      room.phase !== 'bidding' ||
      match.paused ||
      match.surrenderState?.paused
    ) {
      return;
    }
    if (match.highestBidderSeatIndex === seatIndex) {
      return;
    }
    const prevSub = getSeatBidStatus(match.bidHistory, seatIndex);
    if (prevSub?.bid === 'skip') {
      return;
    }

    const seat = room.seats[seatIndex];
    const difficulty: BotDifficulty = seat.botDifficulty ?? 'medium';
    const hand = match.hands[seatIndex];
    const botBid = chooseBotBid(hand, match.highestBid, room.mode, difficulty);

    // If this bot already submitted earlier and cannot beat the current bid, do not pass/override.
    if (prevSub !== null && botBid === 'skip') {
      return;
    }

    const prevRedeal = match.redealCount;
    const prevHold = match.holdUntil ?? null;
    try {
      const next = applyPureBid(
        match,
        seatIndex,
        botBid === 'skip' ? 'pass' : botBid,
        {
          nowMs: Date.now(),
          holdMs: this.bidHoldMs,
          isBot: true,
          botFirstDelayMs: this.botBidFirstDelayMs,
        },
      );
      this.afterBidState(room, next, seatIndex, botBid, false, prevRedeal, prevHold);
    } catch {
      // Hold may have just expired or been overridden in the same tick; skip cleanly.
    }
  }

  private executeBotTurn(
    room: RoomInternal,
    phase: 'trump_selection' | 'playing',
    seatIndex: number,
  ): void {
    const match = room.match;
    if (
      !match ||
      room.phase !== phase ||
      match.currentTurnSeatIndex !== seatIndex ||
      match.paused ||
      match.surrenderState?.paused
    ) {
      return;
    }
    const seat = room.seats[seatIndex];
    const difficulty: BotDifficulty = seat.botDifficulty ?? 'medium';
    const hand = match.hands[seatIndex];

    if (phase === 'trump_selection') {
      const suit = chooseBotTrump(hand, difficulty, room.mode);
      const next = applyPureTrumpChoice(match, seatIndex, suit);
      this.afterTrumpState(room, next, seatIndex, false);
    } else if (phase === 'playing') {
      const prevTrick = match.trickNumber;
      const card = chooseBotCard({
        hand,
        currentTrick: match.currentTrick,
        trumpSuit: match.trumpSuit!,
        seatIndex,
        mode: room.mode,
        trickNumber: match.trickNumber,
        teamTricks: match.teamTricks,
        biddingTeam: getTeamForSeat(match.highestBidderSeatIndex!),
        bidAmount: match.highestBid!,
        difficulty,
        playedCards: match.playedCards,
      });
      const next = applyPureCardPlay(match, seatIndex, card.id);
      this.afterCardPlayState(room, next, seatIndex, prevTrick, false);
    }
  }

  private handleStartSurrender(ws: WebSocket): void {
    const ctx = this.requireSession(ws);
    if (!ctx) return;
    const { room, session } = ctx;

    if (
      !room.match ||
      room.phase === 'lobby' ||
      room.phase === 'number_only_check' ||
      room.phase === 'round_result' ||
      room.phase === 'match_over' ||
      room.match.phase === 'round_result' ||
      room.match.phase === 'match_over'
    ) {
      this.sendError(ws, 'Cannot start surrender outside an active round.');
      return;
    }

    const actorSeat = room.seats[session.seatIndex];
    if (!actorSeat || actorSeat.kind !== 'human') {
      this.sendError(ws, 'Only seated human players may start a surrender vote.');
      return;
    }

    const nowMs = Date.now();
    const botSeats = room.seats
      .filter((s) => s.kind === 'bot')
      .map((s) => s.seatIndex);

    try {
      const next = startSurrender(room.match, session.seatIndex, {
        nowMs,
        botSeats,
        voteDurationMs: this.surrenderVoteMs,
      });

      if (next.phase === 'round_result' || next.phase === 'match_over') {
        this.finalizeRoundOrMatch(room, next);
        return;
      }

      if (
        (room.phase === 'trump_selection' || room.phase === 'playing') &&
        room.match.currentTurnSeatIndex !== null
      ) {
        const turnSeat = room.match.currentTurnSeatIndex;
        const durationMs =
          room.phase === 'trump_selection' ? TRUMP_SELECTION_MS : PLAY_TURN_MS;
        const remainingTurnMs =
          room.turnDeadline !== null
            ? Math.max(0, room.turnDeadline.expiresAtMs - nowMs)
            : durationMs;
        const remainingBotMs =
          room.botTimerMeta &&
          room.botTimerMeta.phase === room.phase &&
          room.botTimerMeta.seatIndex === turnSeat
            ? Math.max(
                0,
                room.botTimerMeta.scheduledAtMs + room.botTimerMeta.delayMs - nowMs,
              )
            : null;
        room.pausedTurnState = {
          phase: room.phase,
          seatIndex: turnSeat,
          remainingTurnMs,
          durationMs: room.turnDeadline?.durationMs ?? durationMs,
          remainingBotMs,
        };
      } else {
        room.pausedTurnState = null;
      }

      if (room.phase === 'trick_resolution' && room.transitionMeta) {
        room.pausedTransitionState = {
          remainingMs: Math.max(
            0,
            room.transitionMeta.scheduledAtMs + room.transitionMeta.delayMs - nowMs,
          ),
          next: room.transitionMeta.next,
        };
      } else {
        room.pausedTransitionState = null;
      }

      this.clearGameTimers(room);
      room.match = next;
      room.turnDeadline = null;
      room.statusMessage = 'Match paused: surrender vote';
      this.scheduleSurrenderTimer(room, next.surrenderState!.deadlineAt);
      this.broadcastState(room);
    } catch (err) {
      this.sendError(
        ws,
        err instanceof Error ? err.message : 'Unable to start surrender vote.',
      );
    }
  }

  private handleCastSurrenderVote(ws: WebSocket, vote: 'yes' | 'no'): void {
    const ctx = this.requireSession(ws);
    if (!ctx) return;
    const { room, session } = ctx;

    if (!room.match || !room.match.surrenderState?.paused) {
      this.sendError(ws, 'No surrender vote is currently open.');
      return;
    }

    try {
      const next = castSurrenderVote(room.match, session.seatIndex, vote, {
        nowMs: Date.now(),
      });

      if (next.phase === 'round_result' || next.phase === 'match_over') {
        this.clearSurrenderTimer(room);
        room.pausedTurnState = null;
        room.pausedTransitionState = null;
        this.finalizeRoundOrMatch(room, next);
        return;
      }

      if (!next.paused || !next.surrenderState) {
        this.clearSurrenderTimer(room);
        const voterName = room.seats[session.seatIndex]?.name ?? 'Player';
        this.resumeAfterSurrenderCancelled(
          room,
          next,
          `${voterName} voted No — surrender cancelled. Match resumed.`,
        );
        return;
      }

      room.match = next;
      this.broadcastState(room);
    } catch (err) {
      this.sendError(
        ws,
        err instanceof Error ? err.message : 'Invalid surrender vote.',
      );
    }
  }

  private scheduleSurrenderTimer(room: RoomInternal, deadlineAt: number): void {
    this.clearSurrenderTimer(room);
    const waitMs = Math.max(0, deadlineAt - Date.now());
    room.surrenderTimer = setTimeout(() => {
      room.surrenderTimer = null;
      if (!room.match || !room.match.surrenderState?.paused) {
        return;
      }
      const next = applySurrenderTimeout(room.match, {
        nowMs: Math.max(Date.now(), deadlineAt),
      });
      this.resumeAfterSurrenderCancelled(
        room,
        next,
        'Surrender vote timed out — match resumed.',
      );
    }, waitMs);
  }

  private resumeAfterSurrenderCancelled(
    room: RoomInternal,
    next: PureMatchState,
    statusMessage: string,
  ): void {
    room.match = next;
    room.statusMessage = statusMessage;

    if (room.pausedTransitionState) {
      const pausedTrans = room.pausedTransitionState;
      room.pausedTransitionState = null;
      room.pausedTurnState = null;
      room.phase = 'trick_resolution';
      room.turnDeadline = null;
      this.scheduleTrickTransition(room, pausedTrans.next, pausedTrans.remainingMs);
      this.broadcastState(room);
      return;
    }

    if (next.phase === 'bidding') {
      room.pausedTurnState = null;
      room.phase = 'bidding';
      this.scheduleTurn(room);
      this.broadcastState(room);
      return;
    }

    if (
      (next.phase === 'trump_selection' || next.phase === 'playing') &&
      room.pausedTurnState
    ) {
      const pausedTurn = room.pausedTurnState;
      room.pausedTurnState = null;
      room.phase = pausedTurn.phase;
      room.turnDeadline = {
        seatIndex: pausedTurn.seatIndex,
        phase: pausedTurn.phase,
        expiresAtMs: Date.now() + pausedTurn.remainingTurnMs,
        durationMs: pausedTurn.durationMs,
      };

      const activeSeat = room.seats[pausedTurn.seatIndex];
      if (activeSeat?.kind === 'bot') {
        const botDelay = pausedTurn.remainingBotMs ?? this.botDelayMs;
        room.botTimerMeta = {
          scheduledAtMs: Date.now(),
          delayMs: botDelay,
          phase: pausedTurn.phase,
          seatIndex: pausedTurn.seatIndex,
        };
        room.botTimer = setTimeout(() => {
          room.botTimerMeta = null;
          this.executeBotTurn(room, pausedTurn.phase, pausedTurn.seatIndex);
        }, botDelay);
      } else {
        this.scheduleHumanTurnTimeout(
          room,
          pausedTurn.phase,
          pausedTurn.seatIndex,
          pausedTurn.remainingTurnMs,
        );
      }
      this.broadcastState(room);
      return;
    }

    room.pausedTurnState = null;
    room.phase = next.phase;
    this.scheduleTurn(room);
    this.broadcastState(room);
  }

  private clearGameTimers(room: RoomInternal): void {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    if (room.holdTimer) {
      clearTimeout(room.holdTimer);
      room.holdTimer = null;
    }
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    room.botTimerMeta = null;
    for (const timer of room.botTimers.values()) {
      clearTimeout(timer);
    }
    room.botTimers.clear();
    if (room.transitionTimer) {
      clearTimeout(room.transitionTimer);
      room.transitionTimer = null;
    }
    room.transitionMeta = null;
  }

  private clearSurrenderTimer(room: RoomInternal): void {
    if (room.surrenderTimer) {
      clearTimeout(room.surrenderTimer);
      room.surrenderTimer = null;
    }
  }

  private clearTimers(room: RoomInternal): void {
    this.clearGameTimers(room);
    this.clearSurrenderTimer(room);
    room.pausedTurnState = null;
    room.pausedTransitionState = null;
  }

  private broadcastState(room: RoomInternal): void {
    for (const seat of room.seats) {
      if (seat.ws) {
        this.send(seat.ws, {
          type: 'state_update',
          state: this.buildRoomView(room, seat.seatIndex),
        });
      }
    }
    for (const observer of room.observers) {
      if (observer.ws) {
        this.send(observer.ws, {
          type: 'state_update',
          state: this.buildRoomView(room, null),
        });
      }
    }
  }

  private buildRoomView(
    room: RoomInternal,
    viewerSeatIndex: number | null,
  ): RoomView {
    const isObserver = viewerSeatIndex === null;
    const match = room.match;
    const seats: SeatInfo[] = room.seats.map((seat) => {
      const connected = seat.kind === 'bot' ? true : seat.ws !== null;
      const status: SeatStatus =
        seat.kind === 'empty'
          ? 'empty'
          : seat.kind === 'bot'
            ? 'bot'
            : !connected
              ? 'offline'
              : seat.isHost
                ? 'ready'
                : 'joined';
      return {
        seatIndex: seat.seatIndex,
        team: getTeamForSeat(seat.seatIndex),
        kind: seat.kind,
        botDifficulty: seat.botDifficulty,
        status,
        name: seat.name,
        avatar: seat.avatar,
        connected,
        isHost: seat.isHost,
        cardCount: match ? (match.hands[seat.seatIndex]?.length ?? 0) : 0,
      };
    });

    const myHand =
      !isObserver && match ? (match.hands[viewerSeatIndex] ?? []) : [];
    const isPaused = Boolean(match?.paused || match?.surrenderState?.paused);
    const canPlay =
      !isObserver &&
      !isPaused &&
      room.phase === 'playing' &&
      match !== null &&
      match.currentTurnSeatIndex === viewerSeatIndex;
    const totalTricks = getTotalTricksPerRound(room.mode);
    const isLastTrick = match ? match.trickNumber === totalTricks : false;
    const legalCardIds = canPlay
      ? getLegalMoves(myHand, match.currentTrick, isLastTrick).map((c) => c.id)
      : [];

    return {
      roomCode: room.roomCode,
      roomName: room.roomName,
      mode: room.mode,
      localHotseat: false,
      phase: room.phase,
      roundNumber: match?.roundNumber ?? 0,
      dealerSeatIndex: match?.dealerSeatIndex ?? room.mode - 1,
      seats,
      mySeatIndex: viewerSeatIndex,
      isObserver,
      observerCount: room.observers.filter((o) => o.ws !== null).length,
      accessCode:
        room.phase === 'lobby' &&
        viewerSeatIndex === 0 &&
        room.seats[0]?.isHost
          ? room.accessCode
          : undefined,
      myHand,
      legalCardIds,
      currentTurnSeatIndex:
        room.phase === 'trick_resolution'
          ? null
          : (match?.currentTurnSeatIndex ?? null),
      turnDeadline: room.turnDeadline,
      numberOnlySeatIndex: match?.numberOnlySeatIndex ?? null,
      numberOnlyRedealCount: match?.numberOnlyRedealCount ?? 0,
      holdUntil: match?.holdUntil ?? null,
      bidPhaseDeadlineMs: match?.bidPhaseDeadlineMs ?? null,
      highestBid: match?.highestBid ?? null,
      highestBidderSeatIndex: match?.highestBidderSeatIndex ?? null,
      bidHistory: match ? [...match.bidHistory] : [],
      trumpSuit: match?.trumpSuit ?? null,
      trickNumber: match?.trickNumber ?? 0,
      totalTricks: getTotalTricksPerRound(room.mode),
      currentTrick: match ? [...match.currentTrick] : [],
      lastTrick: match?.lastTrick ?? null,
      teamTricks: match
        ? ([...match.teamTricks] as [number, number])
        : [0, 0],
      teamScores: match
        ? ([...match.teamScores] as [number, number])
        : [0, 0],
      roundHistory: match ? [...match.roundHistory] : [],
      lastRoundSummary: room.lastRoundSummary,
      matchWinnerTeam: match?.matchWinnerTeam ?? null,
      lastJokerEventId: room.lastJokerEventId,
      lastTrumpEventId: room.lastTrumpEventId,
      paused: isPaused,
      surrenderState: match?.surrenderState ?? null,
      statusMessage: room.statusMessage,
    };
  }

  private requireSession(
    ws: WebSocket,
  ): { room: RoomInternal; session: SeatedSocketSession } | null {
    const session = this.sessions.get(ws);
    if (!session) {
      this.sendError(ws, 'You are not in a room.');
      return null;
    }
    const room = this.rooms.get(session.roomCode);
    if (!room) {
      this.sessions.delete(ws);
      this.sendError(ws, 'Room no longer exists.');
      return null;
    }
    if (session.isObserver || session.seatIndex === null) {
      this.sendError(ws, 'Observers cannot perform player actions.');
      return null;
    }
    return { room, session: session as SeatedSocketSession };
  }

  private requireHostInLobby(
    ws: WebSocket,
  ): { room: RoomInternal; session: SeatedSocketSession } | null {
    const ctx = this.requireSession(ws);
    if (!ctx) return null;
    if (!ctx.room.seats[ctx.session.seatIndex].isHost) {
      this.sendError(ws, 'Only the host can change room settings.');
      return null;
    }
    if (ctx.room.phase !== 'lobby') {
      this.sendError(ws, 'Room settings can only be changed in the lobby.');
      return null;
    }
    return ctx;
  }

  private handleSendEmoji(
    ws: WebSocket,
    kind: EmojiKind,
    emoji: string,
    recipientSeatIndex?: number,
  ): void {
    const ctx = this.requireSession(ws);
    if (!ctx) return;
    const { room, session } = ctx;

    try {
      assertNotPaused(room.match);
    } catch (err) {
      this.sendError(
        ws,
        err instanceof Error ? err.message : 'Surrender vote in progress',
      );
      return;
    }

    if (kind !== 'broadcast' && kind !== 'private') {
      this.sendError(ws, 'Invalid emoji reaction kind.');
      return;
    }

    if (!ALLOWED_EMOJI.has(emoji)) {
      this.sendError(ws, 'Invalid emoji reaction.');
      return;
    }

    const nowMs = Date.now();
    const lastSentAt = room.lastEmojiSentAtMs.get(session.seatIndex);
    if (lastSentAt !== undefined && nowMs - lastSentAt < EMOJI_COOLDOWN_MS) {
      this.sendError(ws, 'Wait a moment');
      return;
    }

    const hasTarget = recipientSeatIndex !== undefined;
    if (hasTarget) {
      if (
        !Number.isInteger(recipientSeatIndex) ||
        recipientSeatIndex < 0 ||
        recipientSeatIndex >= room.mode
      ) {
        this.sendError(ws, 'Invalid recipient seat.');
        return;
      }

      if (recipientSeatIndex === session.seatIndex) {
        this.sendError(ws, 'Cannot send an emoji to yourself.');
        return;
      }

      const recipientSeat = room.seats[recipientSeatIndex];
      if (!recipientSeat || recipientSeat.kind === 'empty') {
        this.sendError(ws, 'Cannot send an emoji to an empty seat.');
        return;
      }
    }

    room.lastEmojiSentAtMs.set(session.seatIndex, nowMs);
    room.lastEmojiEventId += 1;
    const eventMsg: ServerMessage = {
      type: 'emoji_reaction',
      kind: 'broadcast',
      senderSeatIndex: session.seatIndex,
      recipientSeatIndex: hasTarget ? recipientSeatIndex : null,
      emoji,
      eventId: room.lastEmojiEventId,
      sentAtMs: nowMs,
    };
    for (const seat of room.seats) {
      if (seat.kind === 'human' && seat.ws) {
        this.send(seat.ws, eventMsg);
      }
    }
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private sendError(ws: WebSocket, message: string): void {
    this.send(ws, { type: 'error', message });
  }

  private handleSetAvatar(
    ws: WebSocket,
    rawAvatar: string,
    targetSeatIndex?: number,
  ): void {
    const ctx = this.requireSession(ws);
    if (!ctx) return;
    const { room, session } = ctx;

    const resolvedSeatIndex =
      targetSeatIndex === undefined ? session.seatIndex : targetSeatIndex;
    if (resolvedSeatIndex < 0 || resolvedSeatIndex >= room.mode) {
      this.sendError(ws, 'Invalid seat index.');
      return;
    }

    const isSelf = resolvedSeatIndex === session.seatIndex;
    const isHost = room.seats[session.seatIndex].isHost;
    if (!isSelf && !isHost) {
      this.sendError(ws, 'Only the host can change another seat avatar.');
      return;
    }

    const seat = room.seats[resolvedSeatIndex];
    if (seat.kind === 'empty') {
      return;
    }

    seat.avatar = this.sanitizeAvatar(rawAvatar);
    this.broadcastState(room);
  }

  private sanitizeAvatar(raw?: string): string | undefined {
    if (!raw) return undefined;
    const trimmed = raw.trim();
    if (!trimmed || trimmed === 'none') return undefined;
    if (/^preset:[a-z0-9-]{2,32}$/i.test(trimmed)) {
      return trimmed;
    }
    if (
      /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed) &&
      trimmed.length <= 45_000
    ) {
      return trimmed;
    }
    return undefined;
  }

  private sanitizeName(name: string, fallback: string): string {
    const trimmed = name.trim().slice(0, 20);
    return trimmed.length > 0 ? trimmed : fallback;
  }

  private generateRoomCode(): string {
    let code = '';
    do {
      code = String(crypto.randomInt(1000, 10000));
    } while (this.rooms.has(code));
    return code;
  }

  private generateToken(): string {
    return crypto.randomBytes(16).toString('hex');
  }
}
