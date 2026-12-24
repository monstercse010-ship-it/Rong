export type GameMode = 4 | 6;

export const ROOM_THEMES = [
  'default',
  'cosmic',
  'noir',
  'cyber',
  'toxic',
] as const;

export type RoomTheme = (typeof ROOM_THEMES)[number];

export function isRoomTheme(value: unknown): value is RoomTheme {
  return (
    typeof value === 'string' &&
    (ROOM_THEMES as readonly string[]).includes(value)
  );
}

export type Suit = 'spade' | 'heart' | 'diamond' | 'club';

export type Rank =
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '10'
  | 'J'
  | 'Q'
  | 'K'
  | 'A';

export interface StandardCard {
  id: string;
  kind: 'standard';
  suit: Suit;
  rank: Rank;
}

export interface JokerCard {
  id: 'joker-1' | 'joker-2';
  kind: 'joker';
  label: 'Joker 1' | 'Joker 2';
}

export type Card = StandardCard | JokerCard;

export type TeamId = 0 | 1;

export type SeatKind = 'human' | 'bot' | 'empty';

export type BotDifficulty = 'easy' | 'medium' | 'high';

export type SeatStatus = 'empty' | 'joined' | 'ready' | 'bot' | 'offline';

export interface SeatInfo {
  seatIndex: number;
  team: TeamId;
  kind: SeatKind;
  botDifficulty?: BotDifficulty;
  status: SeatStatus;
  name: string;
  avatar?: string;
  connected: boolean;
  isHost: boolean;
  cardCount: number;
}

export type GamePhase =
  | 'lobby'
  | 'number_only_check'
  | 'bidding'
  | 'trump_selection'
  | 'playing'
  | 'trick_resolution'
  | 'round_result'
  | 'match_over';

export interface BidAction {
  seatIndex: number;
  bid: number | 'skip';
  /** Epoch milliseconds when this bid/pass was recorded by the server or caller. */
  submittedAtMs?: number;
  /** Monotonic submission sequence within the round for sub-millisecond tie-breaking. */
  submissionOrder?: number;
}

export interface PlayerBidState {
  seatIndex: number;
  hasPassed: boolean;
  /** Current highest bid placed by this seat (0 if none yet, otherwise 5..9). */
  ownBid: number;
  /** Submission sequence number of this seat's latest accepted bid, or null. */
  submissionOrder: number | null;
}

export interface PlayedCard {
  seatIndex: number;
  card: Card;
}

export interface TrickResolution {
  trickNumber: number;
  cards: PlayedCard[];
  winnerSeatIndex: number | null;
  winnerTeam: TeamId | null;
  isVoid: boolean;
  deadlock?: boolean;
  reason:
    | 'joker'
    | 'joker-lead-deadlock'
    | 'last-trick-joker-clash'
    | 'trump'
    | 'led-suit';
}

export type SurrenderVoteChoice = 'yes' | 'no' | 'pending';

export interface SurrenderState {
  team: TeamId;
  votes: Record<number, SurrenderVoteChoice>;
  startedAt: number;
  deadlineAt: number;
  paused: boolean;
  initiatorSeatIndex: number;
}

export interface RoundSummary {
  roundNumber: number;
  voidReason: 'all_skipped' | 'number_only_dismissed' | null;
  skipReason?: 'Skipped (bid met)' | 'Skipped (bid cannot be met)' | null;
  surrenderedByTeam?: TeamId | null;
  surrenderLabel?: string | null;
  bidderSeatIndex: number | null;
  biddingTeam: TeamId | null;
  bidAmount: number | null;
  trumpSuit: Suit | null;
  teamTricks: [number, number];
  bidMet: boolean | null;
  scoreDeltas: [number, number];
  teamTotalsAfter: [number, number];
  lastTrickVoided: boolean;
}

export interface TurnDeadline {
  seatIndex: number;
  phase: 'number_only_check' | 'bidding' | 'trump_selection' | 'playing';
  expiresAtMs: number;
  durationMs: number;
}

export interface RoomView {
  roomCode: string;
  roomName: string;
  mode: GameMode;
  theme?: RoomTheme;
  localHotseat: boolean;
  phase: GamePhase;
  roundNumber: number;
  dealerSeatIndex: number;
  seats: SeatInfo[];
  mySeatIndex: number | null;
  isObserver?: boolean;
  observerCount?: number;
  myHand: Card[];
  legalCardIds: string[];
  currentTurnSeatIndex: number | null;
  turnDeadline: TurnDeadline | null;
  /** Seat index currently deciding whether to dismiss a number-only hand, or null. */
  numberOnlySeatIndex?: number | null;
  /** How many number-only redeals have occurred in the current round (cap = 5). */
  numberOnlyRedealCount?: number;
  /** Server epoch ms when the current 8s highest-bid hold expires (null if no bid held yet). */
  holdUntil?: number | null;
  /** Server epoch ms when the overall 20s bidding phase cap expires (null outside bidding). */
  bidPhaseDeadlineMs?: number | null;
  highestBid: number | null;
  highestBidderSeatIndex: number | null;
  bidHistory: BidAction[];
  trumpSuit: Suit | null;
  trickNumber: number;
  totalTricks: number;
  currentTrick: PlayedCard[];
  lastTrick: TrickResolution | null;
  teamTricks: [number, number];
  teamScores: [number, number];
  roundHistory: RoundSummary[];
  lastRoundSummary: RoundSummary | null;
  matchWinnerTeam: TeamId | null;
  lastJokerEventId?: number;
  lastTrumpEventId?: number;
  paused?: boolean;
  surrenderState?: SurrenderState | null;
  statusMessage: string;
}

export type EmojiKind = 'broadcast' | 'private';

export type ClientMessage =
  | {
      type: 'create_room';
      playerName: string;
      roomName?: string;
      mode: GameMode;
      localHotseat?: boolean;
      avatar?: string;
      theme?: RoomTheme;
    }
  | {
      type: 'join_room';
      roomCode: string;
      playerName: string;
      reconnectToken?: string;
      avatar?: string;
    }
  | {
      type: 'set_avatar';
      avatar: string;
      seatIndex?: number;
    }
  | {
      type: 'set_theme';
      theme: RoomTheme;
    }
  | {
      type: 'reconnect_room';
      roomCode: string;
      reconnectToken: string;
    }
  | {
      type: 'update_room_config';
      mode?: GameMode;
      theme?: RoomTheme;
    }
  | {
      type: 'set_seat';
      seatIndex: number;
      kind: SeatKind;
      name?: string;
      botDifficulty?: BotDifficulty;
    }
  | {
      type: 'fill_bots';
      botDifficulty?: BotDifficulty;
    }
  | {
      type: 'claim_seat';
      seatIndex: number;
    }
  | {
      type: 'give_seat_to_observer';
      observerIndex?: number;
    }
  | {
      type: 'enter_observer_mode';
    }
  | {
      type: 'start_match';
    }
  | {
      type: 'number_only_decision';
      decision: 'dismiss' | 'cancel';
    }
  | {
      type: 'place_bid';
      bid: number | 'skip';
      asSeatIndex?: number;
    }
  | {
      type: 'select_trump';
      suit: Suit;
      asSeatIndex?: number;
    }
  | {
      type: 'play_card';
      cardId: string;
      asSeatIndex?: number;
    }
  | {
      type: 'skipRound';
    }
  | {
      type: 'start_surrender';
    }
  | {
      type: 'cast_surrender_vote';
      vote: 'yes' | 'no';
    }
  | {
      type: 'send_emoji';
      kind: EmojiKind;
      emoji: string;
      recipientSeatIndex?: number;
    }
  | {
      type: 'next_round';
    }
  | {
      type: 'rematch';
    }
  | {
      type: 'leave_room';
    };

export type ServerMessage =
  | {
      type: 'room_joined';
      roomCode: string;
      reconnectToken: string;
      seatIndex: number | null;
      isObserver?: boolean;
    }
  | {
      type: 'state_update';
      state: RoomView;
    }
  | {
      type: 'emoji_reaction';
      kind: EmojiKind;
      senderSeatIndex: number;
      recipientSeatIndex: number | null;
      emoji: string;
      eventId: number;
      sentAtMs: number;
    }
  | {
      type: 'error';
      message: string;
    };

export interface GlobalPlayerStat {
  playerName: string;
  matchesPlayed: number;
  matchesWon: number;
  totalPoints: number;
  updatedAt: string;
}

export interface MatchPlayerEntry {
  seatIndex: number;
  team: TeamId;
  kind: SeatKind;
  name: string;
}

export interface RecentMatchRecord {
  id: string;
  roomCode: string;
  mode: GameMode;
  winnerTeam: TeamId;
  team0Score: number;
  team1Score: number;
  roundsPlayed: number;
  players: MatchPlayerEntry[];
  createdAt: string;
}

export interface LeaderboardPayload {
  configured: boolean;
  players: GlobalPlayerStat[];
  recentMatches: RecentMatchRecord[];
}
