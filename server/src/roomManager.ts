import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  BID_TURN_MS,
  PLAY_TURN_MS,
  SUITS,
  TRUMP_SELECTION_MS,
  VALID_BIDS,
  checkMatchWinner,
  chooseBotBid,
  chooseBotCard,
  chooseBotTrump,
  computeRoundScore,
  dealHands,
  determineTrickWinner,
  getLegalMoves,
  getTeamForSeat,
  getTotalTricksPerRound,
  type BidAction,
  type Card,
  type ClientMessage,
  type GameMode,
  type GamePhase,
  type MatchPlayerEntry,
  type PlayedCard,
  type RoomView,
  type RoundSummary,
  type SeatInfo,
  type SeatKind,
  type ServerMessage,
  type Suit,
  type TeamId,
  type TrickResolution,
  type TurnDeadline,
} from '@rong/shared';

interface SeatSlot {
  seatIndex: number;
  kind: SeatKind;
  name: string;
  isHost: boolean;
  reconnectToken: string | null;
  ws: WebSocket | null;
  hand: Card[];
}

interface RoomInternal {
  roomCode: string;
  mode: GameMode;
  localHotseat: boolean;
  phase: GamePhase;
  roundNumber: number;
  dealerSeatIndex: number;
  seats: SeatSlot[];
  currentTurnSeatIndex: number | null;
  turnDeadline: TurnDeadline | null;
  highestBid: number | null;
  highestBidderSeatIndex: number | null;
  bidHistory: BidAction[];
  trumpSuit: Suit | null;
  trickNumber: number;
  currentTrick: PlayedCard[];
  lastTrick: TrickResolution | null;
  lastTrickVoided: boolean;
  teamTricks: [number, number];
  teamScores: [number, number];
  roundHistory: RoundSummary[];
  lastRoundSummary: RoundSummary | null;
  matchWinnerTeam: TeamId | null;
  statusMessage: string;
  turnTimer: ReturnType<typeof setTimeout> | null;
  botTimer: ReturnType<typeof setTimeout> | null;
  transitionTimer: ReturnType<typeof setTimeout> | null;
}

interface SocketSession {
  roomCode: string;
  seatIndex: number;
  reconnectToken: string;
}

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const BOT_DELAY_MS = 650;
const TRICK_PAUSE_MS = 1450;
const VOID_REDEAL_PAUSE_MS = 2000;

import type { CompletedMatchInput } from './leaderboardStore.js';

export class RoomManager {
  private rooms = new Map<string, RoomInternal>();
  private sessions = new Map<WebSocket, SocketSession>();
  private onMatchComplete?: (match: CompletedMatchInput) => void | Promise<void>;

  constructor(options?: {
    onMatchComplete?: (match: CompletedMatchInput) => void | Promise<void>;
  }) {
    this.onMatchComplete = options?.onMatchComplete;
  }

  handleDisconnect(ws: WebSocket): void {
    const session = this.sessions.get(ws);
    if (!session) return;
    this.sessions.delete(ws);

    const room = this.rooms.get(session.roomCode);
    if (!room) return;

    if (room.localHotseat) {
      // In local hotseat, host ws serves all human seats.
      for (const seat of room.seats) {
        if (seat.ws === ws) {
          seat.ws = null;
        }
      }
    } else {
      const seat = room.seats[session.seatIndex];
      if (seat && seat.ws === ws) {
        seat.ws = null;
      }
    }

    const anyConnected = room.seats.some((s) => s.ws !== null);
    if (!anyConnected) {
      // Keep room briefly or clean up immediately if still in lobby
      if (room.phase === 'lobby') {
        this.clearTimers(room);
        this.rooms.delete(room.roomCode);
        return;
      }
    }

    this.broadcastState(room);
  }

  handleMessage(ws: WebSocket, msg: ClientMessage): void {
    switch (msg.type) {
      case 'create_room':
        this.createRoom(ws, msg.playerName, msg.mode, Boolean(msg.localHotseat));
        break;
      case 'join_room':
        this.joinRoom(ws, msg.roomCode, msg.playerName, msg.reconnectToken);
        break;
      case 'reconnect_room':
        this.reconnectRoom(ws, msg.roomCode, msg.reconnectToken);
        break;
      case 'update_room_config':
        this.updateRoomConfig(ws, msg.mode);
        break;
      case 'set_seat':
        this.setSeat(ws, msg.seatIndex, msg.kind, msg.name);
        break;
      case 'claim_seat':
        this.claimSeat(ws, msg.seatIndex);
        break;
      case 'start_match':
        this.startMatch(ws);
        break;
      case 'place_bid':
        this.handlePlaceBid(ws, msg.bid, msg.asSeatIndex);
        break;
      case 'select_trump':
        this.handleSelectTrump(ws, msg.suit, msg.asSeatIndex);
        break;
      case 'play_card':
        this.handlePlayCard(ws, msg.cardId, msg.asSeatIndex);
        break;
      case 'next_round':
        this.handleNextRound(ws);
        break;
      case 'rematch':
        this.handleRematch(ws);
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
    localHotseat: boolean,
  ): void {
    this.leaveRoom(ws);

    const playerName = this.sanitizeName(rawName, 'Host');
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
          isHost: true,
          reconnectToken: token,
          ws,
          hand: [],
        });
      } else {
        seats.push({
          seatIndex: i,
          kind: 'bot',
          name: `Bot ${i}`,
          isHost: false,
          reconnectToken: null,
          ws: null,
          hand: [],
        });
      }
    }

    const room: RoomInternal = {
      roomCode,
      mode: validMode,
      localHotseat,
      phase: 'lobby',
      roundNumber: 0,
      dealerSeatIndex: validMode - 1,
      seats,
      currentTurnSeatIndex: null,
      turnDeadline: null,
      highestBid: null,
      highestBidderSeatIndex: null,
      bidHistory: [],
      trumpSuit: null,
      trickNumber: 0,
      currentTrick: [],
      lastTrick: null,
      lastTrickVoided: false,
      teamTricks: [0, 0],
      teamScores: [0, 0],
      roundHistory: [],
      lastRoundSummary: null,
      matchWinnerTeam: null,
      statusMessage: localHotseat
        ? 'Local Pass & Play room created. Configure players and start!'
        : `Room ${roomCode} created. Share the code with friends or play with bots!`,
      turnTimer: null,
      botTimer: null,
      transitionTimer: null,
    };

    this.rooms.set(roomCode, room);
    this.sessions.set(ws, { roomCode, seatIndex: 0, reconnectToken: token });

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
  ): void {
    const roomCode = rawCode.trim().toUpperCase();
    const room = this.rooms.get(roomCode);
    if (!room) {
      this.sendError(ws, `Room "${roomCode}" not found.`);
      return;
    }

    if (reconnectToken) {
      const existingSeat = room.seats.find(
        (s) => s.reconnectToken === reconnectToken,
      );
      if (existingSeat) {
        this.attachSocketToSeat(ws, room, existingSeat.seatIndex, reconnectToken);
        return;
      }
    }

    if (room.localHotseat) {
      this.sendError(ws, 'This room is configured for Local Pass & Play.');
      return;
    }

    const playerName = this.sanitizeName(rawName, 'Player');

    // Prefer an unoccupied human seat; in lobby, allow replacing a bot seat.
    let targetSeat = room.seats.find(
      (s) => s.kind === 'human' && s.ws === null,
    );
    if (!targetSeat && room.phase === 'lobby') {
      targetSeat = room.seats.find((s) => s.kind === 'bot');
    }

    if (!targetSeat) {
      this.sendError(ws, 'Room is full.');
      return;
    }

    this.leaveRoom(ws);

    const token = this.generateToken();
    targetSeat.kind = 'human';
    targetSeat.name = playerName;
    targetSeat.reconnectToken = token;
    targetSeat.ws = ws;

    this.sessions.set(ws, {
      roomCode,
      seatIndex: targetSeat.seatIndex,
      reconnectToken: token,
    });

    room.statusMessage = `${playerName} joined Seat ${targetSeat.seatIndex + 1} (Team ${getTeamForSeat(targetSeat.seatIndex) + 1}).`;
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
    const roomCode = rawCode.trim().toUpperCase();
    const room = this.rooms.get(roomCode);
    if (!room) {
      this.sendError(ws, `Room "${roomCode}" no longer exists.`);
      return;
    }

    const seat = room.seats.find((s) => s.reconnectToken === reconnectToken);
    if (!seat) {
      this.sendError(ws, 'Could not restore your seat in this room.');
      return;
    }

    this.attachSocketToSeat(ws, room, seat.seatIndex, reconnectToken);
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
            kind: 'bot',
            name: `Bot ${i}`,
            isHost: false,
            reconnectToken: null,
            ws: null,
            hand: [],
          });
        }
      }

      // Disconnect any players seated in removed slots (seats 4 or 5 when shrinking 6 -> 4)
      for (let i = mode; i < oldSeats.length; i += 1) {
        const removed = oldSeats[i];
        if (removed.ws && !room.localHotseat) {
          this.sessions.delete(removed.ws);
          this.sendError(removed.ws, 'Room switched to 4-player mode; your seat was removed.');
        }
      }

      room.mode = mode;
      room.seats = newSeats;
      room.dealerSeatIndex = mode - 1;
      room.statusMessage = `Switched to ${mode}-player mode.`;
      this.broadcastState(room);
    }
  }

  private setSeat(
    ws: WebSocket,
    seatIndex: number,
    kind: SeatKind,
    name?: string,
  ): void {
    const ctx = this.requireHostInLobby(ws);
    if (!ctx) return;
    const { room } = ctx;

    if (seatIndex < 0 || seatIndex >= room.mode) {
      this.sendError(ws, 'Invalid seat index.');
      return;
    }

    const seat = room.seats[seatIndex];
    if (seat.isHost && kind === 'bot') {
      this.sendError(ws, 'Host seat must remain human.');
      return;
    }

    if (kind === 'bot') {
      if (seat.ws && !room.localHotseat) {
        this.sessions.delete(seat.ws);
        this.sendError(seat.ws, 'Host replaced your seat with a bot.');
      }
      seat.kind = 'bot';
      seat.ws = null;
      seat.reconnectToken = null;
      seat.name = this.sanitizeName(name ?? `Bot ${seatIndex}`, `Bot ${seatIndex}`);
    } else {
      seat.kind = 'human';
      if (room.localHotseat) {
        seat.name = this.sanitizeName(name ?? `Player ${seatIndex + 1}`, `Player ${seatIndex + 1}`);
      } else if (!seat.ws) {
        seat.name = this.sanitizeName(name ?? 'Open Seat', 'Open Seat');
      } else if (name) {
        seat.name = this.sanitizeName(name, seat.name);
      }
    }

    this.broadcastState(room);
  }

  private claimSeat(ws: WebSocket, targetSeatIndex: number): void {
    const ctx = this.requireSession(ws);
    if (!ctx) return;
    const { room, session } = ctx;

    if (room.phase !== 'lobby') {
      this.sendError(ws, 'Seats can only be switched in the lobby.');
      return;
    }
    if (room.localHotseat) {
      this.sendError(ws, 'Not available in Pass & Play mode.');
      return;
    }
    if (targetSeatIndex < 0 || targetSeatIndex >= room.mode) {
      this.sendError(ws, 'Invalid seat.');
      return;
    }

    const currentSeat = room.seats[session.seatIndex];
    const targetSeat = room.seats[targetSeatIndex];
    if (targetSeat.seatIndex === currentSeat.seatIndex) return;
    if (targetSeat.ws !== null) {
      this.sendError(ws, 'That seat is already occupied.');
      return;
    }

    // Swap player into targetSeat and mark old seat as bot or open human
    const playerName = currentSeat.name;
    const wasHost = currentSeat.isHost;
    const token = currentSeat.reconnectToken ?? this.generateToken();

    currentSeat.kind = 'bot';
    currentSeat.name = `Bot ${currentSeat.seatIndex}`;
    currentSeat.isHost = false;
    currentSeat.reconnectToken = null;
    currentSeat.ws = null;

    targetSeat.kind = 'human';
    targetSeat.name = playerName;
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

    if (!room.localHotseat) {
      const unoccupiedHuman = room.seats.some(
        (s) => s.kind === 'human' && s.ws === null,
      );
      if (unoccupiedHuman) {
        this.sendError(
          ws,
          'An open human seat has no player yet. Wait for them to join or switch that seat to a Bot.',
        );
        return;
      }
    }

    this.resetMatchState(room);
    this.startNewRound(room);
  }

  private handleRematch(ws: WebSocket): void {
    const ctx = this.requireSession(ws);
    if (!ctx) return;
    const { room, session } = ctx;

    if (!room.seats[session.seatIndex].isHost) {
      this.sendError(ws, 'Only the host can start a rematch.');
      return;
    }
    if (room.phase !== 'match_over') {
      this.sendError(ws, 'Match is not finished yet.');
      return;
    }

    this.resetMatchState(room);
    this.startNewRound(room);
  }

  private handleNextRound(ws: WebSocket): void {
    const ctx = this.requireSession(ws);
    if (!ctx) return;
    const { room } = ctx;

    if (room.phase !== 'round_result') {
      return;
    }

    this.startNewRound(room);
  }

  private resetMatchState(room: RoomInternal): void {
    this.clearTimers(room);
    room.roundNumber = 0;
    room.dealerSeatIndex = room.mode - 1;
    room.teamScores = [0, 0];
    room.roundHistory = [];
    room.lastRoundSummary = null;
    room.matchWinnerTeam = null;
  }

  private startNewRound(room: RoomInternal): void {
    this.clearTimers(room);

    if (room.roundNumber === 0) {
      room.dealerSeatIndex = room.mode - 1;
    } else {
      room.dealerSeatIndex = (room.dealerSeatIndex + 1) % room.mode;
    }
    room.roundNumber += 1;

    const hands = dealHands(room.mode);
    for (let i = 0; i < room.mode; i += 1) {
      room.seats[i].hand = hands[i];
    }

    room.phase = 'bidding';
    room.highestBid = null;
    room.highestBidderSeatIndex = null;
    room.bidHistory = [];
    room.trumpSuit = null;
    room.trickNumber = 0;
    room.currentTrick = [];
    room.lastTrick = null;
    room.lastTrickVoided = false;
    room.teamTricks = [0, 0];
    room.lastRoundSummary = null;

    const firstBidder = (room.dealerSeatIndex + 1) % room.mode;
    room.currentTurnSeatIndex = firstBidder;
    room.statusMessage = `Round ${room.roundNumber} dealt! ${room.seats[firstBidder].name} opens bidding.`;

    this.scheduleTurn(room, 'bidding', firstBidder, BID_TURN_MS);
    this.broadcastState(room);
  }

  private handlePlaceBid(
    ws: WebSocket,
    bid: number | 'skip',
    asSeatIndex?: number,
  ): void {
    const ctx = this.requireSession(ws);
    if (!ctx) return;
    const { room, session } = ctx;

    if (room.phase !== 'bidding') {
      this.sendError(ws, 'Not currently in bidding phase.');
      return;
    }

    const actingSeat = this.resolveActingSeat(room, session.seatIndex, asSeatIndex);
    if (actingSeat === null || room.currentTurnSeatIndex !== actingSeat) {
      this.sendError(ws, 'It is not your turn to bid.');
      return;
    }

    this.applyBid(room, actingSeat, bid, false);
  }

  private applyBid(
    room: RoomInternal,
    seatIndex: number,
    bid: number | 'skip',
    timedOut: boolean,
  ): void {
    if (bid !== 'skip') {
      if (
        !VALID_BIDS.includes(bid as (typeof VALID_BIDS)[number]) ||
        (room.highestBid !== null && bid <= room.highestBid)
      ) {
        const ws = room.seats[seatIndex].ws;
        if (ws && !timedOut) {
          this.sendError(ws, 'Bid must be between 5 and 9 and higher than the current bid.');
        }
        return;
      }
      room.highestBid = bid;
      room.highestBidderSeatIndex = seatIndex;
    }

    this.clearTimers(room);
    room.bidHistory.push({ seatIndex, bid });

    const actor = room.seats[seatIndex];
    const bidText =
      bid === 'skip'
        ? timedOut
          ? `${actor.name} timed out (skipped).`
          : `${actor.name} skipped.`
        : `${actor.name} bid ${bid}!`;

    if (room.bidHistory.length >= room.mode) {
      if (room.highestBidderSeatIndex === null || room.highestBid === null) {
        // Everyone skipped — current round is void, scores stay, deal again
        const voidSummary: RoundSummary = {
          roundNumber: room.roundNumber,
          voidReason: 'all_skipped',
          bidderSeatIndex: null,
          biddingTeam: null,
          bidAmount: null,
          trumpSuit: null,
          teamTricks: [0, 0],
          bidMet: null,
          scoreDeltas: [0, 0],
          teamTotalsAfter: [...room.teamScores] as [number, number],
          lastTrickVoided: false,
        };
        room.lastRoundSummary = voidSummary;
        room.roundHistory.push(voidSummary);
        room.currentTurnSeatIndex = null;
        room.turnDeadline = null;
        room.statusMessage = 'All players skipped! Round is void — re-dealing cards...';
        this.broadcastState(room);

        room.transitionTimer = setTimeout(() => {
          this.startNewRound(room);
        }, VOID_REDEAL_PAUSE_MS);
        return;
      }

      const winnerSeat = room.highestBidderSeatIndex;
      room.phase = 'trump_selection';
      room.currentTurnSeatIndex = winnerSeat;
      room.statusMessage = `${room.seats[winnerSeat].name} won the bid (${room.highestBid})! Selecting trump suit...`;

      this.scheduleTurn(room, 'trump_selection', winnerSeat, TRUMP_SELECTION_MS);
      this.broadcastState(room);
      return;
    }

    const nextSeat = (seatIndex + 1) % room.mode;
    room.currentTurnSeatIndex = nextSeat;
    room.statusMessage = `${bidText} ${room.seats[nextSeat].name}'s turn to bid.`;
    this.scheduleTurn(room, 'bidding', nextSeat, BID_TURN_MS);
    this.broadcastState(room);
  }

  private handleSelectTrump(
    ws: WebSocket,
    suit: Suit,
    asSeatIndex?: number,
  ): void {
    const ctx = this.requireSession(ws);
    if (!ctx) return;
    const { room, session } = ctx;

    if (room.phase !== 'trump_selection') {
      this.sendError(ws, 'Not currently selecting trump suit.');
      return;
    }

    const actingSeat = this.resolveActingSeat(room, session.seatIndex, asSeatIndex);
    if (actingSeat === null || room.currentTurnSeatIndex !== actingSeat) {
      this.sendError(ws, 'Only the highest bidder can choose the trump suit.');
      return;
    }

    if (!SUITS.includes(suit)) {
      this.sendError(ws, 'Invalid trump suit.');
      return;
    }

    this.applyTrumpSelection(room, actingSeat, suit, false);
  }

  private applyTrumpSelection(
    room: RoomInternal,
    seatIndex: number,
    suit: Suit,
    timedOut: boolean,
  ): void {
    this.clearTimers(room);
    room.trumpSuit = suit;
    room.phase = 'playing';
    room.trickNumber = 1;
    room.currentTrick = [];
    room.currentTurnSeatIndex = seatIndex;

    const suitLabel = suit.charAt(0).toUpperCase() + suit.slice(1);
    room.statusMessage = timedOut
      ? `Time ran out — random trump suit chosen: ${suitLabel}s! ${room.seats[seatIndex].name} leads.`
      : `${room.seats[seatIndex].name} chose ${suitLabel}s as trump! ${room.seats[seatIndex].name} leads.`;

    this.scheduleTurn(room, 'playing', seatIndex, PLAY_TURN_MS);
    this.broadcastState(room);
  }

  private handlePlayCard(
    ws: WebSocket,
    cardId: string,
    asSeatIndex?: number,
  ): void {
    const ctx = this.requireSession(ws);
    if (!ctx) return;
    const { room, session } = ctx;

    if (room.phase !== 'playing') {
      this.sendError(ws, 'Not currently in card play phase.');
      return;
    }

    const actingSeat = this.resolveActingSeat(room, session.seatIndex, asSeatIndex);
    if (actingSeat === null || room.currentTurnSeatIndex !== actingSeat) {
      this.sendError(ws, 'It is not your turn to play.');
      return;
    }

    const seat = room.seats[actingSeat];
    const legal = getLegalMoves(seat.hand, room.currentTrick);
    const chosen = legal.find((c) => c.id === cardId);
    if (!chosen) {
      this.sendError(ws, 'Illegal card play. You must follow the led suit or play a Joker.');
      return;
    }

    this.applyCardPlay(room, actingSeat, chosen, false);
  }

  private applyCardPlay(
    room: RoomInternal,
    seatIndex: number,
    card: Card,
    timedOut: boolean,
  ): void {
    this.clearTimers(room);
    const seat = room.seats[seatIndex];
    seat.hand = seat.hand.filter((c) => c.id !== card.id);
    room.currentTrick.push({ seatIndex, card });

    if (room.currentTrick.length < room.mode) {
      const nextSeat = (seatIndex + 1) % room.mode;
      room.currentTurnSeatIndex = nextSeat;
      room.statusMessage = timedOut
        ? `${seat.name} timed out (auto-played). ${room.seats[nextSeat].name}'s turn.`
        : `${room.seats[nextSeat].name}'s turn to play.`;
      this.scheduleTurn(room, 'playing', nextSeat, PLAY_TURN_MS);
      this.broadcastState(room);
      return;
    }

    // Trick complete
    const totalTricks = getTotalTricksPerRound(room.mode);
    const isLastTrick = room.trickNumber === totalTricks;
    const evalResult = determineTrickWinner(
      room.currentTrick,
      room.trumpSuit!,
      isLastTrick,
    );

    const resolution: TrickResolution = {
      trickNumber: room.trickNumber,
      cards: [...room.currentTrick],
      winnerSeatIndex: evalResult.winnerSeatIndex,
      winnerTeam: evalResult.winnerTeam,
      isVoid: evalResult.isVoid,
      reason: evalResult.reason,
    };

    room.lastTrick = resolution;
    room.phase = 'trick_resolution';
    room.currentTurnSeatIndex = null;
    room.turnDeadline = null;

    if (evalResult.isVoid) {
      room.lastTrickVoided = true;
      room.statusMessage =
        'Both Jokers clashed on the final trick! Trick is void.';
    } else {
      const winnerSeat = evalResult.winnerSeatIndex!;
      const winnerTeam = evalResult.winnerTeam!;
      room.teamTricks[winnerTeam] += 1;
      room.statusMessage = `${room.seats[winnerSeat].name} (Team ${winnerTeam + 1}) won trick ${room.trickNumber}!`;
    }

    this.broadcastState(room);

    room.transitionTimer = setTimeout(() => {
      if (room.trickNumber < totalTricks) {
        room.trickNumber += 1;
        room.currentTrick = [];
        room.phase = 'playing';
        const leaderSeat = resolution.winnerSeatIndex ?? room.highestBidderSeatIndex!;
        room.currentTurnSeatIndex = leaderSeat;
        room.statusMessage = `Trick ${room.trickNumber}/${totalTricks} — ${room.seats[leaderSeat].name} leads.`;
        this.scheduleTurn(room, 'playing', leaderSeat, PLAY_TURN_MS);
        this.broadcastState(room);
      } else {
        this.finishRound(room);
      }
    }, TRICK_PAUSE_MS);
  }

  private finishRound(room: RoomInternal): void {
    this.clearTimers(room);

    const bidderSeat = room.highestBidderSeatIndex!;
    const biddingTeam = getTeamForSeat(bidderSeat);
    const bidAmount = room.highestBid!;

    const { bidMet, scoreDeltas } = computeRoundScore(
      biddingTeam,
      bidAmount,
      room.teamTricks,
    );

    room.teamScores = [
      room.teamScores[0] + scoreDeltas[0],
      room.teamScores[1] + scoreDeltas[1],
    ];

    const summary: RoundSummary = {
      roundNumber: room.roundNumber,
      voidReason: null,
      bidderSeatIndex: bidderSeat,
      biddingTeam,
      bidAmount,
      trumpSuit: room.trumpSuit,
      teamTricks: [...room.teamTricks] as [number, number],
      bidMet,
      scoreDeltas,
      teamTotalsAfter: [...room.teamScores] as [number, number],
      lastTrickVoided: room.lastTrickVoided,
    };

    room.lastRoundSummary = summary;
    room.roundHistory.push(summary);
    room.currentTurnSeatIndex = null;
    room.turnDeadline = null;

    const matchWinner = checkMatchWinner(room.teamScores);
    if (matchWinner !== null) {
      room.phase = 'match_over';
      room.matchWinnerTeam = matchWinner;
      room.statusMessage = `Match over! Team ${matchWinner + 1} wins (${room.teamScores[0]} to ${room.teamScores[1]}).`;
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
          winnerTeam: matchWinner,
          team0Score: room.teamScores[0],
          team1Score: room.teamScores[1],
          roundsPlayed: room.roundHistory.length,
          players,
        }),
      ).catch((err) => {
        console.error('Failed to persist match result:', err);
      });
    } else {
      room.phase = 'round_result';
      room.statusMessage = bidMet
        ? `Dak Purno! Team ${biddingTeam + 1} made ${bidAmount} (+${bidAmount}).`
        : `Bid failed! Team ${biddingTeam + 1} needed ${bidAmount}, won ${room.teamTricks[biddingTeam]} (-${bidAmount}).`;
    }

    this.broadcastState(room);
  }

  private scheduleTurn(
    room: RoomInternal,
    phase: 'bidding' | 'trump_selection' | 'playing',
    seatIndex: number,
    durationMs: number,
  ): void {
    const seat = room.seats[seatIndex];
    const expiresAtMs = Date.now() + durationMs;
    room.turnDeadline = { seatIndex, phase, expiresAtMs, durationMs };

    if (seat.kind === 'bot') {
      room.botTimer = setTimeout(() => {
        this.executeBotAction(room, phase, seatIndex);
      }, BOT_DELAY_MS);
      return;
    }

    room.turnTimer = setTimeout(() => {
      if (room.phase !== phase || room.currentTurnSeatIndex !== seatIndex) {
        return;
      }
      if (phase === 'bidding') {
        this.applyBid(room, seatIndex, 'skip', true);
      } else if (phase === 'trump_selection') {
        const randomSuit = SUITS[Math.floor(Math.random() * SUITS.length)];
        this.applyTrumpSelection(room, seatIndex, randomSuit, true);
      } else if (phase === 'playing') {
        const legal = getLegalMoves(seat.hand, room.currentTrick);
        const randomCard = legal[Math.floor(Math.random() * legal.length)];
        this.applyCardPlay(room, seatIndex, randomCard, true);
      }
    }, durationMs);
  }

  private executeBotAction(
    room: RoomInternal,
    phase: 'bidding' | 'trump_selection' | 'playing',
    seatIndex: number,
  ): void {
    if (room.phase !== phase || room.currentTurnSeatIndex !== seatIndex) {
      return;
    }
    const seat = room.seats[seatIndex];

    if (phase === 'bidding') {
      const bid = chooseBotBid(seat.hand, room.highestBid, room.mode);
      this.applyBid(room, seatIndex, bid, false);
    } else if (phase === 'trump_selection') {
      const suit = chooseBotTrump(seat.hand);
      this.applyTrumpSelection(room, seatIndex, suit, false);
    } else if (phase === 'playing') {
      const card = chooseBotCard({
        hand: seat.hand,
        currentTrick: room.currentTrick,
        trumpSuit: room.trumpSuit!,
        seatIndex,
        mode: room.mode,
        trickNumber: room.trickNumber,
        teamTricks: room.teamTricks,
        biddingTeam: getTeamForSeat(room.highestBidderSeatIndex!),
        bidAmount: room.highestBid!,
      });
      this.applyCardPlay(room, seatIndex, card, false);
    }
  }

  private resolveActingSeat(
    room: RoomInternal,
    sessionSeatIndex: number,
    asSeatIndex?: number,
  ): number | null {
    if (room.localHotseat) {
      if (
        asSeatIndex !== undefined &&
        asSeatIndex >= 0 &&
        asSeatIndex < room.mode &&
        room.seats[asSeatIndex].kind === 'human'
      ) {
        return asSeatIndex;
      }
      if (
        room.currentTurnSeatIndex !== null &&
        room.seats[room.currentTurnSeatIndex].kind === 'human'
      ) {
        return room.currentTurnSeatIndex;
      }
      return null;
    }
    return sessionSeatIndex;
  }

  private clearTimers(room: RoomInternal): void {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    if (room.transitionTimer) {
      clearTimeout(room.transitionTimer);
      room.transitionTimer = null;
    }
  }

  private broadcastState(room: RoomInternal): void {
    if (room.localHotseat) {
      const hostWs = room.seats[0].ws;
      if (hostWs) {
        const activeSeat =
          room.currentTurnSeatIndex !== null &&
          room.seats[room.currentTurnSeatIndex].kind === 'human'
            ? room.currentTurnSeatIndex
            : 0;
        this.send(hostWs, {
          type: 'state_update',
          state: this.buildRoomView(room, activeSeat),
        });
      }
      return;
    }

    for (const seat of room.seats) {
      if (seat.ws) {
        this.send(seat.ws, {
          type: 'state_update',
          state: this.buildRoomView(room, seat.seatIndex),
        });
      }
    }
  }

  private buildRoomView(room: RoomInternal, viewerSeatIndex: number): RoomView {
    const seats: SeatInfo[] = room.seats.map((seat) => ({
      seatIndex: seat.seatIndex,
      team: getTeamForSeat(seat.seatIndex),
      kind: seat.kind,
      name: seat.name,
      connected: seat.kind === 'bot' || room.localHotseat ? true : seat.ws !== null,
      isHost: seat.isHost,
      cardCount: seat.hand.length,
    }));

    const viewerSeat = room.seats[viewerSeatIndex];
    const myHand = viewerSeat ? viewerSeat.hand : [];
    const canPlay =
      room.phase === 'playing' && room.currentTurnSeatIndex === viewerSeatIndex;
    const legalCardIds = canPlay
      ? getLegalMoves(myHand, room.currentTrick).map((c) => c.id)
      : [];

    return {
      roomCode: room.roomCode,
      mode: room.mode,
      localHotseat: room.localHotseat,
      phase: room.phase,
      roundNumber: room.roundNumber,
      dealerSeatIndex: room.dealerSeatIndex,
      seats,
      mySeatIndex: viewerSeatIndex,
      myHand,
      legalCardIds,
      currentTurnSeatIndex: room.currentTurnSeatIndex,
      turnDeadline: room.turnDeadline,
      highestBid: room.highestBid,
      highestBidderSeatIndex: room.highestBidderSeatIndex,
      bidHistory: [...room.bidHistory],
      trumpSuit: room.trumpSuit,
      trickNumber: room.trickNumber,
      totalTricks: getTotalTricksPerRound(room.mode),
      currentTrick: [...room.currentTrick],
      lastTrick: room.lastTrick,
      teamTricks: [...room.teamTricks] as [number, number],
      teamScores: [...room.teamScores] as [number, number],
      roundHistory: [...room.roundHistory],
      lastRoundSummary: room.lastRoundSummary,
      matchWinnerTeam: room.matchWinnerTeam,
      statusMessage: room.statusMessage,
    };
  }

  private requireSession(
    ws: WebSocket,
  ): { room: RoomInternal; session: SocketSession } | null {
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
    return { room, session };
  }

  private requireHostInLobby(
    ws: WebSocket,
  ): { room: RoomInternal; session: SocketSession } | null {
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

  private send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private sendError(ws: WebSocket, message: string): void {
    this.send(ws, { type: 'error', message });
  }

  private sanitizeName(name: string, fallback: string): string {
    const trimmed = name.trim().slice(0, 18);
    return trimmed.length > 0 ? trimmed : fallback;
  }

  private generateRoomCode(): string {
    let code = '';
    do {
      code = Array.from({ length: 6 }, () => {
        const idx = crypto.randomInt(0, ROOM_CHARS.length);
        return ROOM_CHARS[idx];
      }).join('');
    } while (this.rooms.has(code));
    return code;
  }

  private generateToken(): string {
    return crypto.randomBytes(16).toString('hex');
  }
}
