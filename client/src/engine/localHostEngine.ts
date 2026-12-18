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
  type Suit,
  type TeamId,
  type TrickResolution,
  type TurnDeadline,
} from '@rong/shared';

interface BrowserSeat {
  seatIndex: number;
  kind: SeatKind;
  name: string;
  isHost: boolean;
  clientId: string | null;
  hand: Card[];
}

export interface BrowserMatchCompleted {
  roomCode: string;
  mode: GameMode;
  winnerTeam: TeamId;
  team0Score: number;
  team1Score: number;
  roundsPlayed: number;
  players: MatchPlayerEntry[];
}

const BOT_DELAY_MS = 650;
const TRICK_PAUSE_MS = 1450;
const VOID_REDEAL_PAUSE_MS = 2000;
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(): string {
  return Array.from({ length: 6 }, () => {
    const idx = Math.floor(Math.random() * ROOM_CHARS.length);
    return ROOM_CHARS[idx];
  }).join('');
}

export class LocalHostEngine {
  readonly roomCode: string;
  private mode: GameMode;
  private localHotseat: boolean;
  private hostClientId: string;
  private phase: GamePhase = 'lobby';
  private roundNumber = 0;
  private dealerSeatIndex: number;
  private seats: BrowserSeat[] = [];
  private currentTurnSeatIndex: number | null = null;
  private turnDeadline: TurnDeadline | null = null;
  private highestBid: number | null = null;
  private highestBidderSeatIndex: number | null = null;
  private bidHistory: BidAction[] = [];
  private trumpSuit: Suit | null = null;
  private trickNumber = 0;
  private currentTrick: PlayedCard[] = [];
  private lastTrick: TrickResolution | null = null;
  private lastTrickVoided = false;
  private teamTricks: [number, number] = [0, 0];
  private teamScores: [number, number] = [0, 0];
  private roundHistory: RoundSummary[] = [];
  private lastRoundSummary: RoundSummary | null = null;
  private matchWinnerTeam: TeamId | null = null;
  private statusMessage = '';
  private turnTimer: ReturnType<typeof setTimeout> | null = null;
  private botTimer: ReturnType<typeof setTimeout> | null = null;
  private transitionTimer: ReturnType<typeof setTimeout> | null = null;

  private onEmit: (viewsByClient: Map<string, RoomView>) => void;
  private onError: (clientId: string, message: string) => void;
  private onMatchComplete?: (match: BrowserMatchCompleted) => void;

  constructor(params: {
    roomCode: string;
    hostClientId: string;
    hostName: string;
    mode: GameMode;
    localHotseat: boolean;
    onEmit: (viewsByClient: Map<string, RoomView>) => void;
    onError: (clientId: string, message: string) => void;
    onMatchComplete?: (match: BrowserMatchCompleted) => void;
  }) {
    this.roomCode = params.roomCode;
    this.hostClientId = params.hostClientId;
    this.mode = params.mode === 4 ? 4 : 6;
    this.localHotseat = params.localHotseat;
    this.dealerSeatIndex = this.mode - 1;
    this.onEmit = params.onEmit;
    this.onError = params.onError;
    this.onMatchComplete = params.onMatchComplete;

    const cleanHost = params.hostName.trim().slice(0, 18) || 'Host';
    for (let i = 0; i < this.mode; i += 1) {
      if (i === 0) {
        this.seats.push({
          seatIndex: 0,
          kind: 'human',
          name: cleanHost,
          isHost: true,
          clientId: this.hostClientId,
          hand: [],
        });
      } else {
        this.seats.push({
          seatIndex: i,
          kind: 'bot',
          name: `Bot ${i}`,
          isHost: false,
          clientId: null,
          hand: [],
        });
      }
    }

    this.statusMessage = this.localHotseat
      ? 'Pass & Play room ready. Configure seats and start!'
      : `Room ${this.roomCode} ready. Share the code with friends or play with bots!`;
    this.emitAll();
  }

  destroy(): void {
    this.clearTimers();
  }

  handleAction(clientId: string, msg: ClientMessage, senderName?: string): void {
    switch (msg.type) {
      case 'join_room':
        this.joinClient(clientId, senderName ?? msg.playerName);
        break;
      case 'update_room_config':
        if (this.requireHostInLobby(clientId) && msg.mode) {
          this.switchMode(msg.mode);
        }
        break;
      case 'set_seat':
        if (this.requireHostInLobby(clientId)) {
          this.setSeat(clientId, msg.seatIndex, msg.kind, msg.name);
        }
        break;
      case 'claim_seat':
        this.claimSeat(clientId, msg.seatIndex);
        break;
      case 'start_match':
        if (this.requireHostInLobby(clientId)) {
          this.startMatch(clientId);
        }
        break;
      case 'place_bid':
        this.handlePlaceBid(clientId, msg.bid, msg.asSeatIndex);
        break;
      case 'select_trump':
        this.handleSelectTrump(clientId, msg.suit, msg.asSeatIndex);
        break;
      case 'play_card':
        this.handlePlayCard(clientId, msg.cardId, msg.asSeatIndex);
        break;
      case 'next_round':
        if (this.phase === 'round_result') {
          this.startNewRound();
        }
        break;
      case 'rematch':
        if (clientId === this.hostClientId && this.phase === 'match_over') {
          this.resetMatchState();
          this.startNewRound();
        }
        break;
    }
  }

  private joinClient(clientId: string, rawName: string): void {
    const existing = this.seats.find((s) => s.clientId === clientId);
    if (existing) {
      this.emitAll();
      return;
    }
    if (this.localHotseat) {
      this.onError(clientId, 'This room is configured for Local Pass & Play.');
      return;
    }

    let target = this.seats.find((s) => s.kind === 'human' && s.clientId === null);
    if (!target && this.phase === 'lobby') {
      target = this.seats.find((s) => s.kind === 'bot');
    }
    if (!target) {
      this.onError(clientId, 'Room is full.');
      return;
    }

    const name = rawName.trim().slice(0, 18) || 'Player';
    target.kind = 'human';
    target.name = name;
    target.clientId = clientId;
    this.statusMessage = `${name} joined Seat ${target.seatIndex + 1} (Team ${getTeamForSeat(target.seatIndex) + 1}).`;
    this.emitAll();
  }

  private switchMode(mode: GameMode): void {
    if (mode === this.mode || (mode !== 4 && mode !== 6)) return;
    const nextSeats: BrowserSeat[] = [];
    for (let i = 0; i < mode; i += 1) {
      if (i < this.seats.length) {
        nextSeats.push(this.seats[i]);
      } else {
        nextSeats.push({
          seatIndex: i,
          kind: 'bot',
          name: `Bot ${i}`,
          isHost: false,
          clientId: null,
          hand: [],
        });
      }
    }
    this.mode = mode;
    this.seats = nextSeats;
    this.dealerSeatIndex = mode - 1;
    this.statusMessage = `Switched to ${mode}-player mode.`;
    this.emitAll();
  }

  private setSeat(
    clientId: string,
    seatIndex: number,
    kind: SeatKind,
    name?: string,
  ): void {
    if (seatIndex < 0 || seatIndex >= this.mode) return;
    const seat = this.seats[seatIndex];
    if (seat.isHost && kind === 'bot') {
      this.onError(clientId, 'Host seat must remain human.');
      return;
    }
    if (kind === 'bot') {
      seat.kind = 'bot';
      seat.clientId = null;
      seat.name = (name ?? `Bot ${seatIndex}`).trim().slice(0, 18) || `Bot ${seatIndex}`;
    } else {
      seat.kind = 'human';
      seat.name =
        this.localHotseat
          ? (name ?? `Player ${seatIndex + 1}`).trim().slice(0, 18) || `Player ${seatIndex + 1}`
          : seat.clientId
            ? seat.name
            : 'Open Seat';
    }
    this.emitAll();
  }

  private claimSeat(clientId: string, targetIdx: number): void {
    if (this.phase !== 'lobby' || this.localHotseat) return;
    const cur = this.seats.find((s) => s.clientId === clientId);
    const target = this.seats[targetIdx];
    if (!cur || !target || cur.seatIndex === target.seatIndex || target.clientId !== null) {
      return;
    }

    const name = cur.name;
    const wasHost = cur.isHost;

    cur.kind = 'bot';
    cur.name = `Bot ${cur.seatIndex}`;
    cur.isHost = false;
    cur.clientId = null;

    target.kind = 'human';
    target.name = name;
    target.isHost = wasHost;
    target.clientId = clientId;

    this.statusMessage = `${name} moved to Seat ${targetIdx + 1}.`;
    this.emitAll();
  }

  private startMatch(clientId: string): void {
    if (!this.localHotseat) {
      const openSeat = this.seats.some((s) => s.kind === 'human' && s.clientId === null);
      if (openSeat) {
        this.onError(
          clientId,
          'An open human seat has no player yet. Wait for them to join or switch that seat to Bot.',
        );
        return;
      }
    }
    this.resetMatchState();
    this.startNewRound();
  }

  private resetMatchState(): void {
    this.clearTimers();
    this.roundNumber = 0;
    this.dealerSeatIndex = this.mode - 1;
    this.teamScores = [0, 0];
    this.roundHistory = [];
    this.lastRoundSummary = null;
    this.matchWinnerTeam = null;
  }

  private startNewRound(): void {
    this.clearTimers();
    if (this.roundNumber === 0) {
      this.dealerSeatIndex = this.mode - 1;
    } else {
      this.dealerSeatIndex = (this.dealerSeatIndex + 1) % this.mode;
    }
    this.roundNumber += 1;

    const hands = dealHands(this.mode);
    for (let i = 0; i < this.mode; i += 1) {
      this.seats[i].hand = hands[i];
    }

    this.phase = 'bidding';
    this.highestBid = null;
    this.highestBidderSeatIndex = null;
    this.bidHistory = [];
    this.trumpSuit = null;
    this.trickNumber = 0;
    this.currentTrick = [];
    this.lastTrick = null;
    this.lastTrickVoided = false;
    this.teamTricks = [0, 0];
    this.lastRoundSummary = null;

    const firstBidder = (this.dealerSeatIndex + 1) % this.mode;
    this.currentTurnSeatIndex = firstBidder;
    this.statusMessage = `Round ${this.roundNumber} dealt! ${this.seats[firstBidder].name} opens bidding.`;
    this.scheduleTurn('bidding', firstBidder, BID_TURN_MS);
    this.emitAll();
  }

  private handlePlaceBid(
    clientId: string,
    bid: number | 'skip',
    asSeatIndex?: number,
  ): void {
    if (this.phase !== 'bidding') return;
    const seatIdx = this.resolveActingSeat(clientId, asSeatIndex);
    if (seatIdx === null || seatIdx !== this.currentTurnSeatIndex) return;
    this.applyBid(seatIdx, bid, false);
  }

  private applyBid(seatIdx: number, bid: number | 'skip', timedOut: boolean): void {
    if (bid !== 'skip') {
      if (
        !VALID_BIDS.includes(bid as (typeof VALID_BIDS)[number]) ||
        (this.highestBid !== null && bid <= this.highestBid)
      ) {
        return;
      }
      this.highestBid = bid;
      this.highestBidderSeatIndex = seatIdx;
    }

    this.clearTimers();
    this.bidHistory.push({ seatIndex: seatIdx, bid });
    const actor = this.seats[seatIdx];
    const bidText =
      bid === 'skip'
        ? timedOut
          ? `${actor.name} timed out (skipped).`
          : `${actor.name} skipped.`
        : `${actor.name} bid ${bid}!`;

    if (this.bidHistory.length >= this.mode) {
      if (this.highestBidderSeatIndex === null || this.highestBid === null) {
        const voidSummary: RoundSummary = {
          roundNumber: this.roundNumber,
          voidReason: 'all_skipped',
          bidderSeatIndex: null,
          biddingTeam: null,
          bidAmount: null,
          trumpSuit: null,
          teamTricks: [0, 0],
          bidMet: null,
          scoreDeltas: [0, 0],
          teamTotalsAfter: [...this.teamScores] as [number, number],
          lastTrickVoided: false,
        };
        this.lastRoundSummary = voidSummary;
        this.roundHistory.push(voidSummary);
        this.currentTurnSeatIndex = null;
        this.turnDeadline = null;
        this.statusMessage = 'All players skipped! Round is void — re-dealing cards...';
        this.emitAll();
        this.transitionTimer = setTimeout(() => this.startNewRound(), VOID_REDEAL_PAUSE_MS);
        return;
      }

      const winnerSeat = this.highestBidderSeatIndex;
      this.phase = 'trump_selection';
      this.currentTurnSeatIndex = winnerSeat;
      this.statusMessage = `${this.seats[winnerSeat].name} won the bid (${this.highestBid})! Selecting trump suit...`;
      this.scheduleTurn('trump_selection', winnerSeat, TRUMP_SELECTION_MS);
      this.emitAll();
      return;
    }

    const nextSeat = (seatIdx + 1) % this.mode;
    this.currentTurnSeatIndex = nextSeat;
    this.statusMessage = `${bidText} ${this.seats[nextSeat].name}'s turn to bid.`;
    this.scheduleTurn('bidding', nextSeat, BID_TURN_MS);
    this.emitAll();
  }

  private handleSelectTrump(
    clientId: string,
    suit: Suit,
    asSeatIndex?: number,
  ): void {
    if (this.phase !== 'trump_selection') return;
    const seatIdx = this.resolveActingSeat(clientId, asSeatIndex);
    if (seatIdx === null || seatIdx !== this.currentTurnSeatIndex) return;
    if (!SUITS.includes(suit)) return;
    this.applyTrumpSelection(seatIdx, suit, false);
  }

  private applyTrumpSelection(seatIdx: number, suit: Suit, timedOut: boolean): void {
    this.clearTimers();
    this.trumpSuit = suit;
    this.phase = 'playing';
    this.trickNumber = 1;
    this.currentTrick = [];
    this.currentTurnSeatIndex = seatIdx;
    const suitLabel = suit.charAt(0).toUpperCase() + suit.slice(1);
    this.statusMessage = timedOut
      ? `Time ran out — random trump chosen: ${suitLabel}s! ${this.seats[seatIdx].name} leads.`
      : `${this.seats[seatIdx].name} chose ${suitLabel}s as trump! ${this.seats[seatIdx].name} leads.`;
    this.scheduleTurn('playing', seatIdx, PLAY_TURN_MS);
    this.emitAll();
  }

  private handlePlayCard(
    clientId: string,
    cardId: string,
    asSeatIndex?: number,
  ): void {
    if (this.phase !== 'playing') return;
    const seatIdx = this.resolveActingSeat(clientId, asSeatIndex);
    if (seatIdx === null || seatIdx !== this.currentTurnSeatIndex) return;
    const seat = this.seats[seatIdx];
    const legal = getLegalMoves(seat.hand, this.currentTrick);
    const chosen = legal.find((c) => c.id === cardId);
    if (!chosen) {
      this.onError(clientId, 'Illegal card play. Follow led suit or play a Joker.');
      return;
    }
    this.applyCardPlay(seatIdx, chosen, false);
  }

  private applyCardPlay(seatIdx: number, card: Card, timedOut: boolean): void {
    this.clearTimers();
    const seat = this.seats[seatIdx];
    seat.hand = seat.hand.filter((c) => c.id !== card.id);
    this.currentTrick.push({ seatIndex: seatIdx, card });

    if (this.currentTrick.length < this.mode) {
      const nextSeat = (seatIdx + 1) % this.mode;
      this.currentTurnSeatIndex = nextSeat;
      this.statusMessage = timedOut
        ? `${seat.name} timed out (auto-played). ${this.seats[nextSeat].name}'s turn.`
        : `${this.seats[nextSeat].name}'s turn to play.`;
      this.scheduleTurn('playing', nextSeat, PLAY_TURN_MS);
      this.emitAll();
      return;
    }

    const totalTricks = getTotalTricksPerRound(this.mode);
    const isLastTrick = this.trickNumber === totalTricks;
    const evalResult = determineTrickWinner(
      this.currentTrick,
      this.trumpSuit!,
      isLastTrick,
    );

    const resolution: TrickResolution = {
      trickNumber: this.trickNumber,
      cards: [...this.currentTrick],
      winnerSeatIndex: evalResult.winnerSeatIndex,
      winnerTeam: evalResult.winnerTeam,
      isVoid: evalResult.isVoid,
      reason: evalResult.reason,
    };

    this.lastTrick = resolution;
    this.phase = 'trick_resolution';
    this.currentTurnSeatIndex = null;
    this.turnDeadline = null;

    if (evalResult.isVoid) {
      this.lastTrickVoided = true;
      this.statusMessage = 'Both Jokers clashed on the final trick! Trick is void.';
    } else {
      const winnerSeat = evalResult.winnerSeatIndex!;
      const winnerTeam = evalResult.winnerTeam!;
      this.teamTricks[winnerTeam] += 1;
      this.statusMessage = `${this.seats[winnerSeat].name} (Team ${winnerTeam + 1}) won trick ${this.trickNumber}!`;
    }

    this.emitAll();

    this.transitionTimer = setTimeout(() => {
      if (this.trickNumber < totalTricks) {
        this.trickNumber += 1;
        this.currentTrick = [];
        this.phase = 'playing';
        const leaderSeat = resolution.winnerSeatIndex ?? this.highestBidderSeatIndex!;
        this.currentTurnSeatIndex = leaderSeat;
        this.statusMessage = `Trick ${this.trickNumber}/${totalTricks} — ${this.seats[leaderSeat].name} leads.`;
        this.scheduleTurn('playing', leaderSeat, PLAY_TURN_MS);
        this.emitAll();
      } else {
        this.finishRound();
      }
    }, TRICK_PAUSE_MS);
  }

  private finishRound(): void {
    this.clearTimers();
    const bidderSeat = this.highestBidderSeatIndex!;
    const biddingTeam = getTeamForSeat(bidderSeat);
    const bidAmount = this.highestBid!;

    const { bidMet, scoreDeltas } = computeRoundScore(
      biddingTeam,
      bidAmount,
      this.teamTricks,
    );

    this.teamScores = [
      this.teamScores[0] + scoreDeltas[0],
      this.teamScores[1] + scoreDeltas[1],
    ];

    const summary: RoundSummary = {
      roundNumber: this.roundNumber,
      voidReason: null,
      bidderSeatIndex: bidderSeat,
      biddingTeam,
      bidAmount,
      trumpSuit: this.trumpSuit,
      teamTricks: [...this.teamTricks] as [number, number],
      bidMet,
      scoreDeltas,
      teamTotalsAfter: [...this.teamScores] as [number, number],
      lastTrickVoided: this.lastTrickVoided,
    };

    this.lastRoundSummary = summary;
    this.roundHistory.push(summary);
    this.currentTurnSeatIndex = null;
    this.turnDeadline = null;

    const matchWinner = checkMatchWinner(this.teamScores);
    if (matchWinner !== null) {
      this.phase = 'match_over';
      this.matchWinnerTeam = matchWinner;
      this.statusMessage = `Match over! Team ${matchWinner + 1} wins (${this.teamScores[0]} to ${this.teamScores[1]}).`;
      this.onMatchComplete?.({
        roomCode: this.roomCode,
        mode: this.mode,
        winnerTeam: matchWinner,
        team0Score: this.teamScores[0],
        team1Score: this.teamScores[1],
        roundsPlayed: this.roundHistory.length,
        players: this.seats.map((s) => ({
          seatIndex: s.seatIndex,
          team: getTeamForSeat(s.seatIndex),
          kind: s.kind,
          name: s.name,
        })),
      });
    } else {
      this.phase = 'round_result';
      this.statusMessage = bidMet
        ? `Dak Purno! Team ${biddingTeam + 1} made ${bidAmount} (+${bidAmount}).`
        : `Bid failed! Team ${biddingTeam + 1} needed ${bidAmount}, won ${this.teamTricks[biddingTeam]} (-${bidAmount}).`;
    }

    this.emitAll();
  }

  private scheduleTurn(
    phase: 'bidding' | 'trump_selection' | 'playing',
    seatIndex: number,
    durationMs: number,
  ): void {
    const seat = this.seats[seatIndex];
    this.turnDeadline = {
      seatIndex,
      phase,
      expiresAtMs: Date.now() + durationMs,
      durationMs,
    };

    if (seat.kind === 'bot') {
      this.botTimer = setTimeout(() => {
        if (this.phase !== phase || this.currentTurnSeatIndex !== seatIndex) return;
        if (phase === 'bidding') {
          this.applyBid(seatIndex, chooseBotBid(seat.hand, this.highestBid, this.mode), false);
        } else if (phase === 'trump_selection') {
          this.applyTrumpSelection(seatIndex, chooseBotTrump(seat.hand), false);
        } else if (phase === 'playing') {
          const card = chooseBotCard({
            hand: seat.hand,
            currentTrick: this.currentTrick,
            trumpSuit: this.trumpSuit!,
            seatIndex,
            mode: this.mode,
            trickNumber: this.trickNumber,
            teamTricks: this.teamTricks,
            biddingTeam: getTeamForSeat(this.highestBidderSeatIndex!),
            bidAmount: this.highestBid!,
          });
          this.applyCardPlay(seatIndex, card, false);
        }
      }, BOT_DELAY_MS);
      return;
    }

    this.turnTimer = setTimeout(() => {
      if (this.phase !== phase || this.currentTurnSeatIndex !== seatIndex) return;
      if (phase === 'bidding') {
        this.applyBid(seatIndex, 'skip', true);
      } else if (phase === 'trump_selection') {
        const suit = SUITS[Math.floor(Math.random() * SUITS.length)];
        this.applyTrumpSelection(seatIndex, suit, true);
      } else if (phase === 'playing') {
        const legal = getLegalMoves(seat.hand, this.currentTrick);
        const card = legal[Math.floor(Math.random() * legal.length)];
        this.applyCardPlay(seatIndex, card, true);
      }
    }, durationMs);
  }

  private resolveActingSeat(clientId: string, asSeatIndex?: number): number | null {
    if (this.localHotseat) {
      if (
        asSeatIndex !== undefined &&
        asSeatIndex >= 0 &&
        asSeatIndex < this.mode &&
        this.seats[asSeatIndex].kind === 'human'
      ) {
        return asSeatIndex;
      }
      if (
        this.currentTurnSeatIndex !== null &&
        this.seats[this.currentTurnSeatIndex].kind === 'human'
      ) {
        return this.currentTurnSeatIndex;
      }
      return null;
    }
    const seat = this.seats.find((s) => s.clientId === clientId);
    return seat ? seat.seatIndex : null;
  }

  private requireHostInLobby(clientId: string): boolean {
    if (clientId !== this.hostClientId) {
      this.onError(clientId, 'Only the host can change room settings.');
      return false;
    }
    if (this.phase !== 'lobby') {
      this.onError(clientId, 'Room settings can only be changed in the lobby.');
      return false;
    }
    return true;
  }

  private clearTimers(): void {
    if (this.turnTimer) {
      clearTimeout(this.turnTimer);
      this.turnTimer = null;
    }
    if (this.botTimer) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    if (this.transitionTimer) {
      clearTimeout(this.transitionTimer);
      this.transitionTimer = null;
    }
  }

  private emitAll(): void {
    const views = new Map<string, RoomView>();
    if (this.localHotseat) {
      const activeSeat =
        this.currentTurnSeatIndex !== null &&
        this.seats[this.currentTurnSeatIndex].kind === 'human'
          ? this.currentTurnSeatIndex
          : 0;
      views.set(this.hostClientId, this.buildView(activeSeat));
    } else {
      for (const seat of this.seats) {
        if (seat.clientId) {
          views.set(seat.clientId, this.buildView(seat.seatIndex));
        }
      }
    }
    this.onEmit(views);
  }

  private buildView(viewerSeatIndex: number): RoomView {
    const seats: SeatInfo[] = this.seats.map((s) => ({
      seatIndex: s.seatIndex,
      team: getTeamForSeat(s.seatIndex),
      kind: s.kind,
      name: s.name,
      connected: s.kind === 'bot' || this.localHotseat ? true : s.clientId !== null,
      isHost: s.isHost,
      cardCount: s.hand.length,
    }));

    const viewer = this.seats[viewerSeatIndex];
    const myHand = viewer ? viewer.hand : [];
    const canPlay =
      this.phase === 'playing' && this.currentTurnSeatIndex === viewerSeatIndex;
    const legalCardIds = canPlay
      ? getLegalMoves(myHand, this.currentTrick).map((c) => c.id)
      : [];

    return {
      roomCode: this.roomCode,
      mode: this.mode,
      localHotseat: this.localHotseat,
      phase: this.phase,
      roundNumber: this.roundNumber,
      dealerSeatIndex: this.dealerSeatIndex,
      seats,
      mySeatIndex: viewerSeatIndex,
      myHand,
      legalCardIds,
      currentTurnSeatIndex: this.currentTurnSeatIndex,
      turnDeadline: this.turnDeadline,
      highestBid: this.highestBid,
      highestBidderSeatIndex: this.highestBidderSeatIndex,
      bidHistory: [...this.bidHistory],
      trumpSuit: this.trumpSuit,
      trickNumber: this.trickNumber,
      totalTricks: getTotalTricksPerRound(this.mode),
      currentTrick: [...this.currentTrick],
      lastTrick: this.lastTrick,
      teamTricks: [...this.teamTricks] as [number, number],
      teamScores: [...this.teamScores] as [number, number],
      roundHistory: [...this.roundHistory],
      lastRoundSummary: this.lastRoundSummary,
      matchWinnerTeam: this.matchWinnerTeam,
      statusMessage: this.statusMessage,
    };
  }
}
