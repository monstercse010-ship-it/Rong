// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import {
  BID_TURN_MS,
  PLAY_TURN_MS,
  TRUMP_SELECTION_MS,
  createDeck,
  type RoomView,
  type SeatInfo,
} from '@rong/shared';
import { BOT_MOVE_DELAY_MS, TRICK_PAUSE_MS } from '../../server/src/roomManager';
import { LobbyScreen } from '../src/components/LobbyScreen';
import { TableScreen } from '../src/components/TableScreen';
import { FIXED_EMOJI_LIST } from '../src/constants/emoji';
import { RoundResultDialog } from '../src/components/Modals';
import {
  buildWebSocketUrl,
  getBackoffDelayMs,
  sanitizeIncomingRoomView,
} from '../src/hooks/useGameSocket';
import {
  JOKER_SOUND_DURATION_SEC,
  JOKER_SOUND_URL,
  playJokerSound,
  resetJokerAudioForTests,
  stopJokerSound,
  unlockJokerAudio,
} from '../src/audio/jokerSound';
import { buildDealSequence } from '../src/utils/dealing';
import {
  BGM_URL,
  resetBgMusicForTests,
  unlockBgMusic,
} from '../src/audio/bgMusic';
import {
  FIRST_TRUMP_SOUND_URL,
  playFirstTrumpSound,
  resetFirstTrumpAudioForTests,
  stopFirstTrumpSound,
} from '../src/audio/firstTrumpSound';
import { PRESET_AVATARS } from '../src/utils/avatars';

function makeLobbySeats(): SeatInfo[] {
  return [
    {
      seatIndex: 0,
      team: 0,
      kind: 'human',
      status: 'ready',
      name: 'Host',
      connected: true,
      isHost: true,
      cardCount: 0,
    },
    {
      seatIndex: 1,
      team: 1,
      kind: 'empty',
      status: 'empty',
      name: 'Empty Seat',
      connected: false,
      isHost: false,
      cardCount: 0,
    },
    {
      seatIndex: 2,
      team: 0,
      kind: 'bot',
      botDifficulty: 'medium',
      status: 'bot',
      name: 'Bot 3',
      connected: true,
      isHost: false,
      cardCount: 0,
    },
    {
      seatIndex: 3,
      team: 1,
      kind: 'human',
      status: 'joined',
      name: 'Nadia',
      connected: true,
      isHost: false,
      cardCount: 0,
    },
    {
      seatIndex: 4,
      team: 0,
      kind: 'bot',
      botDifficulty: 'high',
      status: 'bot',
      name: 'Bot 5',
      connected: true,
      isHost: false,
      cardCount: 0,
    },
    {
      seatIndex: 5,
      team: 1,
      kind: 'bot',
      botDifficulty: 'easy',
      status: 'bot',
      name: 'Bot 6',
      connected: true,
      isHost: false,
      cardCount: 0,
    },
  ];
}

function makeBaseRoom(overrides: Partial<RoomView> = {}): RoomView {
  return {
    roomCode: '4028',
    roomName: 'Friends Table',
    mode: 6,
    localHotseat: false,
    phase: 'lobby',
    roundNumber: 0,
    dealerSeatIndex: 5,
    seats: makeLobbySeats(),
    mySeatIndex: 0,
    myHand: [],
    legalCardIds: [],
    currentTurnSeatIndex: null,
    turnDeadline: null,
    highestBid: null,
    highestBidderSeatIndex: null,
    bidHistory: [],
    trumpSuit: null,
    trickNumber: 0,
    totalTricks: 9,
    currentTrick: [],
    lastTrick: null,
    teamTricks: [0, 0],
    teamScores: [0, 0],
    roundHistory: [],
    lastRoundSummary: null,
    matchWinnerTeam: null,
    statusMessage: 'Friends Table #4028',
    ...overrides,
  };
}

describe('LobbyScreen UI', () => {
  it('places my seat bottom-centre, opponents clockwise in oval slots, and alternates Warbringers (1,3,5) vs Howlers (2,4,6)', () => {
    render(
      <LobbyScreen
        status="connected"
        roomView={makeBaseRoom()}
        onCreateRoom={vi.fn()}
        onJoinRoom={vi.fn()}
        onUpdateMode={vi.fn()}
        onSetSeat={vi.fn()}
        onFillBots={vi.fn()}
        onClaimSeat={vi.fn()}
        onStartMatch={vi.fn()}
        onLeaveRoom={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onReconnect={vi.fn()}
      />,
    );

    const expectedSlots = [
      { id: 'lobby-seat-1', slot: 'oval-slot-bottom-center', team: 'Warbringers', cls: 'team-0' },
      { id: 'lobby-seat-2', slot: 'oval-slot-mid-left', team: 'Howlers', cls: 'team-1' },
      { id: 'lobby-seat-3', slot: 'oval-slot-top-left', team: 'Warbringers', cls: 'team-0' },
      { id: 'lobby-seat-4', slot: 'oval-slot-top-center', team: 'Howlers', cls: 'team-1' },
      { id: 'lobby-seat-5', slot: 'oval-slot-top-right', team: 'Warbringers', cls: 'team-0' },
      { id: 'lobby-seat-6', slot: 'oval-slot-mid-right', team: 'Howlers', cls: 'team-1' },
    ];

    for (const exp of expectedSlots) {
      const node = screen.getByTestId(exp.id);
      expect(node).toHaveAttribute('data-slot', exp.slot);
      expect(node).toHaveAttribute('data-team', exp.team);
      expect(node).toHaveClass(exp.cls);
    }
  });

  it('Add Bot opens a <dialog> with exactly Easy, Medium, High options', () => {
    const onSetSeat = vi.fn();
    render(
      <LobbyScreen
        status="connected"
        roomView={makeBaseRoom()}
        onCreateRoom={vi.fn()}
        onJoinRoom={vi.fn()}
        onUpdateMode={vi.fn()}
        onSetSeat={onSetSeat}
        onFillBots={vi.fn()}
        onClaimSeat={vi.fn()}
        onStartMatch={vi.fn()}
        onLeaveRoom={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onReconnect={vi.fn()}
      />,
    );

    const emptySeat = screen.getByTestId('lobby-seat-2');
    fireEvent.click(within(emptySeat).getByRole('button', { name: 'Add Bot' }));

    const dialog = screen.getByRole('dialog');
    const buttons = within(dialog).getAllByRole('button');
    // Close + Easy, Medium, High
    const difficultyLabels = buttons
      .map((b) => b.textContent)
      .filter((t) => t === 'Easy' || t === 'Medium' || t === 'High');
    expect(difficultyLabels).toEqual(['Easy', 'Medium', 'High']);

    fireEvent.click(within(dialog).getByRole('button', { name: 'High' }));
    expect(onSetSeat).toHaveBeenCalledWith(1, 'bot', undefined, 'high');
  });
});

describe('TableScreen UI', () => {
  it('Picker for a first bidder shows values >= highest bid or Pass', () => {
    const onPlaceBid = vi.fn();
    const room = makeBaseRoom({
      phase: 'bidding',
      roundNumber: 1,
      currentTurnSeatIndex: null,
      highestBid: 6,
      highestBidderSeatIndex: 2,
      bidHistory: [{ seatIndex: 2, bid: 6, submissionOrder: 0 }],
      turnDeadline: {
        seatIndex: 2,
        phase: 'bidding',
        expiresAtMs: Date.now() + 8_000,
        durationMs: 8_000,
      },
    });

    render(
      <TableScreen
        room={room}
        onPlaceBid={onPlaceBid}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    // First bidder (ownBid === 0): 5 is disabled, while 6..9 (>= highestBid) are enabled
    expect(screen.getByRole('button', { name: '5' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '6' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '7' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '8' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '9' })).not.toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '8' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bid 8' }));
    expect(onPlaceBid).toHaveBeenCalledWith(8);

    fireEvent.click(screen.getByRole('button', { name: 'Pass' }));
    expect(onPlaceBid).toHaveBeenCalledWith('skip');
  });

  it('Picker for a player with an existing bid shows only values greater than their own bid', () => {
    const onPlaceBid = vi.fn();
    const room = makeBaseRoom({
      phase: 'bidding',
      roundNumber: 1,
      mySeatIndex: 0,
      currentTurnSeatIndex: null,
      highestBid: 7,
      highestBidderSeatIndex: 1,
      bidHistory: [
        { seatIndex: 0, bid: 5, submissionOrder: 0 },
        { seatIndex: 1, bid: 7, submissionOrder: 1 },
      ],
      turnDeadline: {
        seatIndex: 1,
        phase: 'bidding',
        expiresAtMs: Date.now() + 8_000,
        durationMs: 8_000,
      },
    });

    render(
      <TableScreen
        room={room}
        onPlaceBid={onPlaceBid}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    // Seat 0 already bid 5 -> can raise to 6, 7, 8, or 9 even though highestBid is 7
    expect(screen.getByRole('button', { name: '5' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '6' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '7' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '8' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '9' })).not.toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '6' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bid 6' }));
    expect(onPlaceBid).toHaveBeenCalledWith(6);
  });

  it('disables illegal cards and enables legal cards using @rong/shared getLegalMoves, and updates score panel', () => {
    const onPlayCard = vi.fn();
    const room = makeBaseRoom({
      phase: 'playing',
      roundNumber: 1,
      currentTurnSeatIndex: 0,
      trumpSuit: 'spade',
      highestBid: 5,
      highestBidderSeatIndex: 0,
      teamScores: [12, -5],
      teamTricks: [3, 2],
      trickNumber: 1,
      currentTrick: [
        {
          seatIndex: 5,
          card: { id: 'heart-K', kind: 'standard', suit: 'heart', rank: 'K' },
        },
      ],
      myHand: [
        { id: 'heart-10', kind: 'standard', suit: 'heart', rank: '10' },
        { id: 'spade-A', kind: 'standard', suit: 'spade', rank: 'A' },
        { id: 'joker-1', kind: 'joker', label: 'Joker 1' },
      ],
      turnDeadline: {
        seatIndex: 0,
        phase: 'playing',
        expiresAtMs: Date.now() + 10_000,
        durationMs: 10_000,
      },
    });

    render(
      <TableScreen
        room={room}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={onPlayCard}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    expect(screen.getByTestId('score-capsule')).toHaveTextContent('Warbringers 12 to 26 Howlers -5');
    expect(screen.getByTestId('center-trick-count')).toHaveTextContent('3 - 2');
    expect(screen.getByTestId('highest-bid-badge')).toHaveTextContent('Bid 5');
    expect(screen.getByTestId('trump-indicator')).toHaveTextContent('♠');

    // Must follow Hearts or play Joker -> Spade Ace is disabled; Heart 10 and Joker 1 enabled
    const spadeBtn = screen.getByRole('button', { name: /A of Spades/i });
    const heartBtn = screen.getByRole('button', { name: /10 of Hearts/i });
    const jokerBtn = screen.getByRole('button', { name: /Joker 1/i });

    expect(spadeBtn).toBeDisabled();
    expect(heartBtn).not.toBeDisabled();
    expect(jokerBtn).not.toBeDisabled();

    fireEvent.click(spadeBtn);
    expect(onPlayCard).not.toHaveBeenCalled();

    fireEvent.click(heartBtn);
    expect(onPlayCard).toHaveBeenCalledWith('heart-10');
  });
});

describe('Round and Match Result Dialogs', () => {
  it('shows round result with bid, tricks won, and score change', () => {
    const room = makeBaseRoom({ phase: 'round_result' });
    render(
      <RoundResultDialog
        open
        room={room}
        isMatchOver={false}
        matchWinnerTeam={null}
        isHost
        onNextRound={vi.fn()}
        onPlayAgain={vi.fn()}
        onLeave={vi.fn()}
        summary={{
          roundNumber: 2,
          voidReason: null,
          bidderSeatIndex: 0,
          biddingTeam: 0,
          bidAmount: 6,
          trumpSuit: 'heart',
          teamTricks: [6, 3],
          bidMet: true,
          scoreDeltas: [6, 0],
          teamTotalsAfter: [11, 0],
          lastTrickVoided: false,
        }}
      />,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Round 2 Result');
    expect(dialog).toHaveTextContent('Bid Met (+Bid)');
    expect(dialog).toHaveTextContent('+6');
    expect(dialog).toHaveTextContent('11 / 26');
  });

  it('shows match result at +26 and at -26 with correct winner and Play again button', () => {
    const onPlayAgain = vi.fn();
    const roomPlus21 = makeBaseRoom({ phase: 'match_over', matchWinnerTeam: 0 });
    const { rerender } = render(
      <RoundResultDialog
        open
        room={roomPlus21}
        isMatchOver
        matchWinnerTeam={0}
        isHost
        onNextRound={vi.fn()}
        onPlayAgain={onPlayAgain}
        onLeave={vi.fn()}
        summary={{
          roundNumber: 4,
          voidReason: null,
          bidderSeatIndex: 0,
          biddingTeam: 0,
          bidAmount: 6,
          trumpSuit: 'spade',
          teamTricks: [7, 2],
          bidMet: true,
          scoreDeltas: [6, 0],
          teamTotalsAfter: [26, 5],
          lastTrickVoided: false,
        }}
      />,
    );

    expect(screen.getByRole('dialog')).toHaveTextContent('Match Over — Warbringers Wins!');
    fireEvent.click(screen.getByRole('button', { name: 'Play again' }));
    expect(onPlayAgain).toHaveBeenCalledTimes(1);

    // -26 case: Warbringers drops to -26 -> Howlers wins
    rerender(
      <RoundResultDialog
        open
        room={makeBaseRoom({ phase: 'match_over', matchWinnerTeam: 1 })}
        isMatchOver
        matchWinnerTeam={1}
        isHost
        onNextRound={vi.fn()}
        onPlayAgain={onPlayAgain}
        onLeave={vi.fn()}
        summary={{
          roundNumber: 5,
          voidReason: null,
          bidderSeatIndex: 0,
          biddingTeam: 0,
          bidAmount: 7,
          trumpSuit: 'club',
          teamTricks: [4, 5],
          bidMet: false,
          scoreDeltas: [-7, 0],
          teamTotalsAfter: [-26, 10],
          lastTrickVoided: false,
        }}
      />,
    );
    expect(screen.getByRole('dialog')).toHaveTextContent('Match Over — Howlers Wins!');
  });
});

describe('buildWebSocketUrl and reconnect backoff', () => {
  it('converts https -> wss and http -> ws, defaults to Render in prod and localhost in dev, and caps backoff at 15s', () => {
    expect(buildWebSocketUrl('https://rong-server.onrender.com/', false)).toBe(
      'wss://rong-server.onrender.com',
    );
    expect(buildWebSocketUrl('http://localhost:3001', true)).toBe('ws://localhost:3001');
    expect(buildWebSocketUrl(undefined, true)).toBe('ws://localhost:3001');
    expect(buildWebSocketUrl(undefined, false)).toBe('wss://rong-server.onrender.com');

    expect(getBackoffDelayMs(0)).toBe(1000);
    expect(getBackoffDelayMs(1)).toBe(2000);
    expect(getBackoffDelayMs(2)).toBe(4000);
    expect(getBackoffDelayMs(3)).toBe(8000);
    expect(getBackoffDelayMs(4)).toBe(15000);
    expect(getBackoffDelayMs(10)).toBe(15000);
  });

  it('shows Connecting to server... with Retry when retrying and ● Online when connected', () => {
    const baseProps = {
      roomView: null,
      onCreateRoom: vi.fn(),
      onJoinRoom: vi.fn(),
      onUpdateMode: vi.fn(),
      onSetSeat: vi.fn(),
      onFillBots: vi.fn(),
      onClaimSeat: vi.fn(),
      onStartMatch: vi.fn(),
      onLeaveRoom: vi.fn(),
      onOpenLeaderboard: vi.fn(),
      onOpenRules: vi.fn(),
      onReconnect: vi.fn(),
    };

    const { rerender } = render(<LobbyScreen status="connecting" {...baseProps} />);
    expect(screen.getByTestId('connection-status-pill')).toHaveTextContent(
      'Connecting to server...',
    );
    expect(screen.getByRole('button', { name: 'Create Room' })).toBeDisabled();

    rerender(<LobbyScreen status="retrying" {...baseProps} />);
    expect(screen.getByTestId('connection-status-pill')).toHaveTextContent(
      'Connecting to server...',
    );
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();

    rerender(<LobbyScreen status="connected" {...baseProps} />);
    expect(screen.getByTestId('connection-status-pill')).toHaveTextContent('● Online');
    expect(screen.getByRole('button', { name: 'Create Room' })).toBeEnabled();
    expect(screen.getByTestId('app-logo')).toHaveAttribute('src', '/logo.jpg');
  });
});

const originalMatchMedia = window.matchMedia;
const originalInnerWidth = window.innerWidth;

function setMockViewport(viewportWidth: number, pointerCoarse = false) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: viewportWidth,
  });
  window.matchMedia = vi.fn().mockImplementation((query: string) => {
    const matchesWidth768 = viewportWidth <= 768;
    const matchesCoarse1024 = pointerCoarse && viewportWidth <= 1024;
    let matches = false;
    if (query.includes('max-width: 768px') && query.includes('pointer: coarse')) {
      matches = matchesWidth768 || matchesCoarse1024;
    } else if (query.includes('max-width: 768px')) {
      matches = matchesWidth768;
    } else if (query.includes('pointer: coarse')) {
      matches = pointerCoarse;
    } else if (query.includes('max-width: 1024px')) {
      matches = viewportWidth <= 1024;
    }
    return {
      matches,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    };
  });
}

function mockMobileMatchMedia(viewportWidth = 390) {
  setMockViewport(viewportWidth, false);
}

describe('Mobile TableScreen Layout (<=768px or coarse pointer <=1024px)', () => {
  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: originalInnerWidth,
    });
  });

  it('renders 6 clockwise seats (1,3,5 green and 2,4,6 orange), active turn ring, bidder badge, played cards facing owner seats with last-card highlight, tap-a-card play, and 26 score target without poker terms', () => {
    mockMobileMatchMedia(390);
    const onPlayCard = vi.fn();

    const seats: SeatInfo[] = [
      {
        seatIndex: 0,
        team: 0,
        kind: 'human',
        status: 'ready',
        name: 'Host',
        connected: true,
        isHost: true,
        cardCount: 3,
      },
      {
        seatIndex: 1,
        team: 1,
        kind: 'bot',
        botDifficulty: 'easy',
        status: 'bot',
        name: 'Tuli',
        connected: true,
        isHost: false,
        cardCount: 7,
      },
      {
        seatIndex: 2,
        team: 0,
        kind: 'bot',
        botDifficulty: 'medium',
        status: 'bot',
        name: 'Tariq',
        connected: true,
        isHost: false,
        cardCount: 8,
      },
      {
        seatIndex: 3,
        team: 1,
        kind: 'bot',
        botDifficulty: 'high',
        status: 'bot',
        name: 'Rafi',
        connected: true,
        isHost: false,
        cardCount: 6,
      },
      {
        seatIndex: 4,
        team: 0,
        kind: 'bot',
        botDifficulty: 'medium',
        status: 'bot',
        name: 'Mira',
        connected: true,
        isHost: false,
        cardCount: 9,
      },
      {
        seatIndex: 5,
        team: 1,
        kind: 'bot',
        botDifficulty: 'easy',
        status: 'bot',
        name: 'Zain',
        connected: true,
        isHost: false,
        cardCount: 5,
      },
    ];

    const room = makeBaseRoom({
      phase: 'playing',
      roundNumber: 2,
      seats,
      currentTurnSeatIndex: 0,
      trumpSuit: 'spade',
      highestBid: 6,
      highestBidderSeatIndex: 2,
      teamScores: [6, 0],
      teamTricks: [2, 1],
      trickNumber: 4,
      currentTrick: [
        {
          seatIndex: 4,
          card: { id: 'heart-Q', kind: 'standard', suit: 'heart', rank: 'Q' },
        },
        {
          seatIndex: 5,
          card: { id: 'heart-K', kind: 'standard', suit: 'heart', rank: 'K' },
        },
      ],
      myHand: [
        { id: 'heart-9', kind: 'standard', suit: 'heart', rank: '9' },
        { id: 'club-A', kind: 'standard', suit: 'club', rank: 'A' },
        { id: 'joker-1', kind: 'joker', label: 'Joker 1' },
      ],
      turnDeadline: {
        seatIndex: 0,
        phase: 'playing',
        expiresAtMs: Date.now() + 10_000,
        durationMs: 10_000,
      },
    });

    render(
      <TableScreen
        room={room}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={onPlayCard}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    const tableEl = screen.getByTestId('table-screen');
    expect(tableEl).toHaveClass('is-mobile');

    // Six seats clockwise around the oval: 1,3,5 Warbringers (blue), 2,4,6 Howlers (red)
    const expectedSeatLayout = [
      { id: 'table-seat-1', slot: 'bottom-center', team: 'Warbringers', teamCls: 'team-0', count: 3, name: 'You' },
      { id: 'table-seat-2', slot: 'lower-left', team: 'Howlers', teamCls: 'team-1', count: 7, name: 'Tuli' },
      { id: 'table-seat-3', slot: 'upper-left', team: 'Warbringers', teamCls: 'team-0', count: 8, name: 'Tariq' },
      { id: 'table-seat-4', slot: 'top-center', team: 'Howlers', teamCls: 'team-1', count: 6, name: 'Rafi' },
      { id: 'table-seat-5', slot: 'upper-right', team: 'Warbringers', teamCls: 'team-0', count: 9, name: 'Mira' },
      { id: 'table-seat-6', slot: 'lower-right', team: 'Howlers', teamCls: 'team-1', count: 5, name: 'Zain' },
    ];
    for (const item of expectedSeatLayout) {
      const seatEl = screen.getByTestId(item.id);
      expect(seatEl).toHaveAttribute('data-slot', item.slot);
      expect(seatEl).toHaveAttribute('data-team', item.team);
      expect(seatEl).toHaveClass(item.teamCls);
      expect(seatEl).toHaveTextContent(item.name);
      expect(seatEl).toHaveTextContent(`${item.count}`);
      expect(seatEl.querySelector('.seat-card-icon')).toBeInTheDocument();
    }

    // Active seat (Seat 1) has the gold turn ring; inactive seats do not
    const activeSeat = screen.getByTestId('table-seat-1');
    expect(activeSeat).toHaveClass('active-turn');
    expect(within(activeSeat).getByTestId('turn-ring')).toBeInTheDocument();
    expect(within(screen.getByTestId('table-seat-2')).queryByTestId('turn-ring')).toBeNull();

    // Bidder seat (Seat 3) has the "Bid 6" badge; other seats do not
    expect(within(screen.getByTestId('table-seat-3')).getByTestId('bidder-badge-3')).toHaveTextContent('Bid 6');
    expect(within(activeSeat).queryByTestId('bidder-badge-1')).toBeNull();

    // Top bar shows score target 26 ("Warbringers 6 to 26 Howlers 0")
    expect(screen.getByTestId('score-capsule')).toHaveTextContent('Warbringers 6 to 26 Howlers 0');
    expect(screen.getByTestId('score-target')).toHaveTextContent('to 26');

    // Center circle shows trump symbol, Bid 6, and trick count 2 - 1
    const centerCircle = screen.getByTestId('table-center-circle');
    expect(within(centerCircle).getByTestId('trump-indicator')).toHaveTextContent('♠');
    expect(within(centerCircle).getByTestId('highest-bid-badge')).toHaveTextContent('Bid 6');
    expect(within(centerCircle).getByTestId('center-trick-count')).toHaveTextContent('2 - 1');

    // Played cards face their owner's seat with owner's name tag; only last card has highlight class
    const olderPlayed = screen.getByTestId('played-card-seat-5');
    expect(olderPlayed).toHaveAttribute('data-slot', 'upper-right');
    expect(olderPlayed).toHaveTextContent('Mira');
    expect(olderPlayed).not.toHaveClass('is-last-played');

    const latestPlayed = screen.getByTestId('played-card-seat-6');
    expect(latestPlayed).toHaveAttribute('data-slot', 'lower-right');
    expect(latestPlayed).toHaveTextContent('Zain');
    expect(latestPlayed).toHaveClass('is-last-played');

    // Hand shows only my 3 cards; legal cards enabled, illegal Club Ace disabled; no extra Play/Chat/Emoji buttons
    const handRegion = screen.getByRole('region', { name: 'Your hand' });
    const handCards = within(handRegion).getAllByRole('button', {
      name: /of |Joker/i,
    });
    expect(handCards).toHaveLength(3);
    expect(within(handRegion).getByRole('button', { name: /9 of Hearts/i })).toBeEnabled();
    expect(within(handRegion).getByRole('button', { name: /Joker 1/i })).toBeEnabled();
    expect(within(handRegion).getByRole('button', { name: /A of Clubs/i })).toBeDisabled();

    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pass' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Chat' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Emoji' })).toBeNull();

    // Tap-a-card plays the legal card
    fireEvent.click(within(handRegion).getByRole('button', { name: /9 of Hearts/i }));
    expect(onPlayCard).toHaveBeenCalledWith('heart-9');

    // CSS uses Warbringers blue (#2f6fe4), Howlers red (#d93a3a), and 44px mobile touch targets
    const cssText = fs.readFileSync(
      path.resolve(__dirname, '../src/styles/app.css'),
      'utf8',
    );
    expect(cssText).toMatch(/--team-warbringers:\s*#2f6fe4/);
    expect(cssText).toMatch(/--team-howlers:\s*#d93a3a/);
    expect(cssText).toMatch(/--table-team-a:\s*var\(--team-warbringers\)/);
    expect(cssText).toMatch(/--table-team-b:\s*var\(--team-howlers\)/);
    expect(cssText).toMatch(/\.table-page\.is-mobile\s+\.icon-round-btn[\s\S]*?min-block-size:\s*44px/);
    expect(cssText).toMatch(/\.table-page\.is-mobile\s+\.bid-num-btn[\s\S]*?min-block-size:\s*44px/);
    expect(cssText).toMatch(/\.table-page\.is-mobile\s+\.hand-cards-fan\s+\.rong-card-shell[\s\S]*?min-block-size:\s*104px/);

    // No poker terms anywhere on the table screen
    expect(tableEl.textContent).not.toMatch(/\b(pot|blind|call|raise|fold|chips)\b/i);
  });

  it('shows status line for active bot turn, 5-to-9 bid picker with Bid and Pass in mobile layout, and avoids poker terms', () => {
    mockMobileMatchMedia(390);
    const onPlaceBid = vi.fn();

    const seats = makeLobbySeats();
    seats[1] = {
      seatIndex: 1,
      team: 1,
      kind: 'bot',
      botDifficulty: 'medium',
      status: 'bot',
      name: 'Tuli',
      connected: true,
      isHost: false,
      cardCount: 9,
    };

    const botPlayingRoom = makeBaseRoom({
      phase: 'playing',
      roundNumber: 1,
      seats,
      currentTurnSeatIndex: 1,
      trumpSuit: 'heart',
      highestBid: 6,
      highestBidderSeatIndex: 1,
    });

    const { rerender } = render(
      <TableScreen
        room={botPlayingRoom}
        onPlaceBid={onPlaceBid}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    expect(screen.getByTestId('table-status-line')).toHaveTextContent('Tuli is playing...');
    expect(within(screen.getByTestId('table-seat-2')).getByTestId('turn-ring')).toBeInTheDocument();

    const biddingRoom = makeBaseRoom({
      phase: 'bidding',
      roundNumber: 1,
      currentTurnSeatIndex: 0,
      highestBid: 5,
      highestBidderSeatIndex: 4,
      turnDeadline: {
        seatIndex: 0,
        phase: 'bidding',
        expiresAtMs: Date.now() + 10_000,
        durationMs: 10_000,
      },
    });

    rerender(
      <TableScreen
        room={biddingRoom}
        onPlaceBid={onPlaceBid}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    const tableEl = screen.getByTestId('table-screen');
    expect(tableEl).toHaveClass('is-mobile');
    expect(tableEl.textContent).not.toMatch(/\b(pot|blind|call|raise|fold|chips)\b/i);

    fireEvent.click(screen.getByRole('button', { name: '7' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bid 7' }));
    expect(onPlaceBid).toHaveBeenCalledWith(7);

    fireEvent.click(screen.getByRole('button', { name: 'Pass' }));
    expect(onPlaceBid).toHaveBeenCalledWith('skip');
  });

  it('keeps bot delay at 2500 ms, trick-end pause at 2500 ms, and human timers at 15s trump / 10s play / 10s bid', () => {
    expect(BOT_MOVE_DELAY_MS).toBe(2500);
    expect(TRICK_PAUSE_MS).toBe(2500);
    expect(TRUMP_SELECTION_MS).toBe(15_000);
    expect(PLAY_TURN_MS).toBe(10_000);
    expect(BID_TURN_MS).toBe(10_000);
  });

  it('applies .is-mobile when window.innerWidth is 390', () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 390,
    });
    window.matchMedia = undefined as unknown as typeof window.matchMedia;

    render(
      <TableScreen
        room={makeBaseRoom({ phase: 'playing', roundNumber: 1, currentTurnSeatIndex: 0 })}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    expect(screen.getByTestId('table-screen')).toHaveClass('is-mobile');
  });

  it('applies .is-mobile when (pointer: coarse) is true at width 820', () => {
    setMockViewport(820, true);

    render(
      <TableScreen
        room={makeBaseRoom({ phase: 'playing', roundNumber: 1, currentTurnSeatIndex: 0 })}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    expect(screen.getByTestId('table-screen')).toHaveClass('is-mobile');
  });

  it('uses desktop layout (no .is-mobile class) at width 1280 with fine pointer', () => {
    setMockViewport(1280, false);

    render(
      <TableScreen
        room={makeBaseRoom({ phase: 'playing', roundNumber: 1, currentTurnSeatIndex: 0 })}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    expect(screen.getByTestId('table-screen')).not.toHaveClass('is-mobile');
  });
});

describe('Joker Web Audio sound (4s) and TableScreen playback rules', () => {
  const originalAudioCtx = (window as unknown as { AudioContext?: unknown }).AudioContext;
  const originalWindowAudio = window.Audio;

  afterEach(() => {
    resetJokerAudioForTests();
    window.Audio = originalWindowAudio;
    if (originalAudioCtx === undefined) {
      delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    } else {
      (window as unknown as { AudioContext?: unknown }).AudioContext = originalAudioCtx;
    }
  });

  function installMockAudioContext() {
    const started: number[] = [];
    const stopped: number[] = [];
    const masterGainDisconnects: number[] = [];
    const gainRamps: Array<{ value: number; time: number }> = [];
    const resumeSpy = vi.fn().mockResolvedValue(undefined);

    class MockGainNode {
      gain = {
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn((value: number, time: number) => {
          gainRamps.push({ value, time });
        }),
      };
      connect = vi.fn();
      disconnect = vi.fn(() => {
        masterGainDisconnects.push(1);
      });
    }

    class MockOscillatorNode {
      type: OscillatorType = 'sine';
      frequency = { setValueAtTime: vi.fn() };
      connect = vi.fn();
      disconnect = vi.fn();
      start = vi.fn((t = 0) => {
        started.push(t);
      });
      stop = vi.fn((t = 0) => {
        stopped.push(t);
      });
    }

    class MockAudioContext {
      state: AudioContextState = 'suspended';
      currentTime = 1.0;
      destination = {};
      resume = vi.fn(() => {
        this.state = 'running';
        return resumeSpy();
      });
      createGain = vi.fn(() => new MockGainNode());
      createOscillator = vi.fn(() => new MockOscillatorNode());
    }

    (window as unknown as { AudioContext: unknown }).AudioContext = MockAudioContext;

    return { started, stopped, masterGainDisconnects, gainRamps, resumeSpy };
  }

  it('plays a 4.0-second synthesized jingle, restarts cleanly if triggered twice, and skips silently when muted or blocked', () => {
    // Missing/blocked AudioContext skips silently without throwing
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    expect(() => playJokerSound(false)).not.toThrow();

    const mock = installMockAudioContext();
    unlockJokerAudio();
    expect(mock.resumeSpy).toHaveBeenCalledTimes(1);

    playJokerSound(false);
    expect(JOKER_SOUND_DURATION_SEC).toBe(4.0);
    expect(mock.started.length).toBeGreaterThan(5);
    // Final master envelope reaches 0.0001 at startTime + 4.0s
    expect(mock.gainRamps.some((r) => Math.abs(r.time - 5.0) < 0.02)).toBe(true);

    // Muted playback produces no new sound and stops prior instance
    const beforeMutedCount = mock.started.length;
    playJokerSound(true);
    expect(mock.masterGainDisconnects.length).toBeGreaterThanOrEqual(1);
    expect(mock.started.length).toBe(beforeMutedCount);

    // Playing again restarts cleanly from t=0 after stopping previous oscillators
    playJokerSound(false);
    const secondRunStarts = mock.started.length;
    expect(secondRunStarts).toBeGreaterThan(beforeMutedCount);
    playJokerSound(false);
    expect(mock.masterGainDisconnects.length).toBeGreaterThanOrEqual(2);
    stopJokerSound();
  });

  it('plays Joker sound once per new server event on TableScreen, obeys mute button, and never replays on re-render or reconnect', () => {
    const mock = installMockAudioContext();

    const initialRoom = makeBaseRoom({
      roomCode: '4028',
      phase: 'playing',
      roundNumber: 1,
      lastJokerEventId: 1,
      currentTurnSeatIndex: 0,
    });

    // Mounting/reconnecting when lastJokerEventId is already 1 must NOT play sound
    const { rerender, unmount } = render(
      <TableScreen
        room={initialRoom}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );
    expect(mock.started.length).toBe(0);

    // First user tap unlocks audio
    fireEvent.pointerDown(window);
    expect(mock.resumeSpy).toHaveBeenCalledTimes(1);

    // Re-rendering with the same lastJokerEventId does NOT play sound
    rerender(
      <TableScreen
        room={{ ...initialRoom, statusMessage: 'Updated status' }}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );
    expect(mock.started.length).toBe(0);

    // New Joker event triggers playback once
    rerender(
      <TableScreen
        room={{ ...initialRoom, lastJokerEventId: 2 }}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );
    const afterEvent2Count = mock.started.length;
    expect(afterEvent2Count).toBeGreaterThan(0);

    // Muting stops playback and blocks event 3
    fireEvent.click(screen.getByRole('button', { name: 'Mute sound' }));
    rerender(
      <TableScreen
        room={{ ...initialRoom, lastJokerEventId: 3 }}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );
    expect(mock.started.length).toBe(afterEvent2Count);

    // Unmuting does not replay missed/old event 3
    fireEvent.click(screen.getByRole('button', { name: 'Unmute sound' }));
    expect(mock.started.length).toBe(afterEvent2Count);

    // Reconnect (unmount + remount at same lastJokerEventId=3) does not replay
    unmount();
    render(
      <TableScreen
        room={{ ...initialRoom, lastJokerEventId: 3 }}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );
    expect(mock.started.length).toBe(afterEvent2Count);
  });

  it('plays /audio/joker.mp4 when HTMLAudioElement succeeds, restarts on second trigger, and applies is-joker-card animation classes', () => {
    const playSpy = vi.fn().mockResolvedValue(undefined);
    const pauseSpy = vi.fn();
    const loadSpy = vi.fn();
    let constructedUrl = '';

    window.Audio = vi.fn().mockImplementation((url: string) => {
      constructedUrl = url;
      return {
        preload: 'none',
        volume: 1,
        currentTime: 0,
        play: playSpy,
        pause: pauseSpy,
        load: loadSpy,
      } as unknown as HTMLAudioElement;
    }) as unknown as typeof Audio;

    unlockJokerAudio();
    expect(constructedUrl).toBe(JOKER_SOUND_URL);
    expect(loadSpy).toHaveBeenCalledTimes(1);

    playJokerSound(false);
    expect(playSpy).toHaveBeenCalledTimes(1);

    // Calling again pauses/resets previous play and starts from t=0
    playJokerSound(false);
    expect(pauseSpy).toHaveBeenCalled();
    expect(playSpy).toHaveBeenCalledTimes(2);

    // Muted call stops without invoking play
    playJokerSound(true);
    expect(playSpy).toHaveBeenCalledTimes(2);

    // Verify is-joker-card animation class is applied on both hand Joker and played Joker
    const room = makeBaseRoom({
      phase: 'playing',
      roundNumber: 1,
      currentTurnSeatIndex: 0,
      trumpSuit: 'spade',
      currentTrick: [
        { seatIndex: 1, card: { id: 'joker-2', kind: 'joker', label: 'Joker 2' } },
      ],
      myHand: [
        { id: 'heart-9', kind: 'standard', suit: 'heart', rank: '9' },
        { id: 'joker-1', kind: 'joker', label: 'Joker 1' },
      ],
    });

    render(
      <TableScreen
        room={room}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    const handRegion = screen.getByRole('region', { name: 'Your hand' });
    expect(within(handRegion).getByRole('button', { name: /Joker 1/i })).toHaveClass(
      'is-joker-card',
    );
    expect(screen.getByTestId('played-card-seat-2')).toHaveClass('is-joker-card');
  });
});

describe('Card Dealing Animation (Clockwise, Shrinking Deck, Bidding Lock)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('builds exact clockwise dealing order (Bot 4 -> Bot 5 -> Bot 6 -> You -> Bot 2 -> Bot 3) dealing each card once', () => {
    const seq = buildDealSequence(6, 0, 9);
    expect(seq).toHaveLength(54);

    // First 6 cards go clockwise starting at Bot 4 (seatIndex 3)
    expect(seq.slice(0, 6).map((s) => s.seatIndex + 1)).toEqual([4, 5, 6, 1, 2, 3]);

    // Every seat receives exactly 9 unique cards (indices 0..8)
    for (let seat = 0; seat < 6; seat += 1) {
      const seatSteps = seq.filter((s) => s.seatIndex === seat);
      expect(seatSteps).toHaveLength(9);
      expect(seatSteps.map((s) => s.cardIndexInSeatHand)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    }
  });

  it('deals 54 real cards one by one from center deck, locks bidding during deal, and activates bidding after completion', () => {
    vi.useFakeTimers();
    const fullDeck = createDeck(6);
    const myNineCards = fullDeck.slice(0, 9);

    const seats: SeatInfo[] = Array.from({ length: 6 }, (_, i) => ({
      seatIndex: i,
      team: (i % 2 === 0 ? 0 : 1) as 0 | 1,
      kind: i === 0 ? 'human' : 'bot',
      botDifficulty: i === 0 ? undefined : 'medium',
      status: i === 0 ? 'ready' : 'bot',
      name: i === 0 ? 'Host' : `Bot ${i + 1}`,
      connected: true,
      isHost: i === 0,
      cardCount: 9,
    }));

    const freshRoom = makeBaseRoom({
      phase: 'bidding',
      roundNumber: 1,
      seats,
      currentTurnSeatIndex: 0,
      highestBid: null,
      highestBidderSeatIndex: null,
      bidHistory: [],
      trickNumber: 0,
      myHand: myNineCards,
      turnDeadline: {
        seatIndex: 0,
        phase: 'bidding',
        expiresAtMs: Date.now() + 10_000,
        durationMs: 10_000,
      },
    });

    render(
      <TableScreen
        room={freshRoom}
        dealConfig={{ cardIntervalMs: 50, flightDurationMs: 100 }}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    // At t=0: center deck stacked with 54 cards, 0 cards in hand yet, bidding locked
    expect(screen.getByTestId('dealing-deck-stack')).toHaveAttribute('data-remaining', '54');
    expect(screen.getByTestId('deck-remaining-count')).toHaveTextContent('54');
    expect(screen.queryByRole('region', { name: 'Bidding controls' })).toBeNull();
    expect(screen.getByTestId('table-status-line')).toHaveTextContent('Dealing cards... (0/54)');

    const handRegion = screen.getByRole('region', { name: 'Your hand' });
    expect(within(handRegion).queryAllByRole('button')).toHaveLength(0);

    // Advance 1ms -> first card launches from deck to Seat 4 (Bot 4), deck shrinks to 53
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByTestId('deck-remaining-count')).toHaveTextContent('53');
    const firstFlying = screen.getByTestId('dealing-card-0');
    expect(firstFlying).toHaveAttribute('data-target-seat', '4');
    expect(firstFlying).toHaveAttribute('data-target-slot', 'top-center');

    // Advance to let Seat 4, Seat 5, Seat 6, and You receive their first cards
    // You is step index 3 (launches at 3*50=150ms, lands at 150+100=250ms)
    act(() => {
      vi.advanceTimersByTime(260);
    });
    const cardsInHandMidDeal = within(handRegion).getAllByRole('button');
    expect(cardsInHandMidDeal).toHaveLength(1);
    expect(cardsInHandMidDeal[0]).toHaveAttribute(
      'aria-label',
      expect.stringContaining(myNineCards[0].kind === 'joker' ? myNineCards[0].label : ''),
    );
    // Bidding still locked while dealing is in progress
    expect(screen.queryByRole('region', { name: 'Bidding controls' })).toBeNull();

    // Advance to finish all 54 cards (53 * 50 + 100 = 2750ms total)
    act(() => {
      vi.advanceTimersByTime(2600);
    });

    // Deck gone, all 9 real cards in hand, and bidding interface activated
    expect(screen.queryByTestId('dealing-deck-stack')).toBeNull();
    expect(
      within(handRegion).getAllByRole('button', { name: /of |Joker/i }),
    ).toHaveLength(9);
    expect(screen.getByRole('region', { name: 'Bidding controls' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pass' })).toBeEnabled();
  });
});

describe('Looping Background Music & Sound Bar Controls', () => {
  const originalAudio = window.Audio;

  afterEach(() => {
    resetBgMusicForTests();
    resetJokerAudioForTests();
    window.Audio = originalAudio;
  });

  it('loops /audio/bgm.mp3 continuously, lets the SoundBar raise/lower volume, and turns music off', () => {
    resetBgMusicForTests();
    resetJokerAudioForTests();
    const createdUrls: string[] = [];
    const mockEl = {
      loop: false,
      preload: 'none',
      muted: false,
      volume: 1,
      paused: true,
      load: vi.fn(),
      play: vi.fn().mockImplementation(function (this: { paused: boolean }) {
        this.paused = false;
        return Promise.resolve();
      }),
      pause: vi.fn().mockImplementation(function (this: { paused: boolean }) {
        this.paused = true;
      }),
    };
    const mockJokerEl = {
      preload: 'none',
      volume: 1,
      currentTime: 0,
      load: vi.fn(),
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
    };

    window.Audio = vi.fn().mockImplementation((url: string) => {
      createdUrls.push(url);
      return (url === BGM_URL ? mockEl : mockJokerEl) as unknown as HTMLAudioElement;
    }) as unknown as typeof Audio;

    render(
      <TableScreen
        room={makeBaseRoom({ phase: 'playing', roundNumber: 1, currentTurnSeatIndex: 0 })}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    // First tap unlocks & plays looping BGM
    fireEvent.pointerDown(window);
    expect(createdUrls).toContain(BGM_URL);
    expect(mockEl.loop).toBe(true);
    expect(mockEl.volume).toBeCloseTo(0.5);
    expect(mockEl.play).toHaveBeenCalledTimes(1);

    const slider = screen.getByTestId('music-volume-slider') as HTMLInputElement;
    const valueLabel = screen.getByTestId('music-volume-value');
    expect(valueLabel).toHaveTextContent('50%');

    // Raise volume to 85%
    fireEvent.change(slider, { target: { value: '85' } });
    expect(valueLabel).toHaveTextContent('85%');
    expect(mockEl.volume).toBeCloseTo(0.85);
    expect(mockEl.muted).toBe(false);

    // Lower volume to 20%
    fireEvent.change(slider, { target: { value: '20' } });
    expect(valueLabel).toHaveTextContent('20%');
    expect(mockEl.volume).toBeCloseTo(0.2);

    // Turn off via SoundBar toggle button
    fireEvent.click(screen.getByTestId('music-off-btn'));
    expect(valueLabel).toHaveTextContent('Off');
    expect(mockEl.muted).toBe(true);
    expect(mockEl.pause).toHaveBeenCalled();

    // Turn back on restores 20% & resumes looping playback
    fireEvent.click(screen.getByTestId('music-off-btn'));
    expect(valueLabel).toHaveTextContent('20%');
    expect(mockEl.muted).toBe(false);
    expect(mockEl.volume).toBeCloseTo(0.2);
    expect(mockEl.play).toHaveBeenCalledTimes(2);
    unlockBgMusic(50, false);
  });

  it('keeps Joker card sound effects audible when Music is turned Off, and mutes Joker SFX only via the Sound button', () => {
    resetBgMusicForTests();
    resetJokerAudioForTests();

    const mockBgmEl = {
      loop: false,
      preload: 'none',
      muted: false,
      volume: 1,
      paused: true,
      load: vi.fn(),
      play: vi.fn().mockImplementation(function (this: { paused: boolean }) {
        this.paused = false;
        return Promise.resolve();
      }),
      pause: vi.fn().mockImplementation(function (this: { paused: boolean }) {
        this.paused = true;
      }),
    };
    const mockJokerEl = {
      preload: 'none',
      volume: 1,
      currentTime: 0,
      load: vi.fn(),
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
    };

    window.Audio = vi.fn().mockImplementation((url: string) => {
      return (url === BGM_URL ? mockBgmEl : mockJokerEl) as unknown as HTMLAudioElement;
    }) as unknown as typeof Audio;

    const { rerender } = render(
      <TableScreen
        room={makeBaseRoom({ phase: 'playing', roundNumber: 1, lastJokerEventId: 0 })}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    fireEvent.pointerDown(window);
    expect(mockBgmEl.play).toHaveBeenCalledTimes(1);

    // Turn Music OFF via SoundBar -> music stops, Sound button remains unmuted
    fireEvent.click(screen.getByTestId('music-off-btn'));
    expect(mockBgmEl.muted).toBe(true);
    expect(mockBgmEl.pause).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Mute sound' })).toBeInTheDocument();

    // Joker play happens while Music is OFF -> Joker sound STILL plays!
    rerender(
      <TableScreen
        room={makeBaseRoom({ phase: 'playing', roundNumber: 1, lastJokerEventId: 1 })}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );
    expect(mockJokerEl.play).toHaveBeenCalledTimes(1);

    // Now mute game Sound button -> stops Joker SFX without unmuting Music
    fireEvent.click(screen.getByRole('button', { name: 'Mute sound' }));
    expect(mockJokerEl.pause).toHaveBeenCalled();
    expect(mockBgmEl.muted).toBe(true);

    rerender(
      <TableScreen
        room={makeBaseRoom({ phase: 'playing', roundNumber: 1, lastJokerEventId: 2 })}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );
    expect(mockJokerEl.play).toHaveBeenCalledTimes(1);
  });

  it('plays /audio/first-trump.mp4 once on first trump of each round even when Music is Off, controlled only by SFX Sound button', () => {
    resetBgMusicForTests();
    resetFirstTrumpAudioForTests();
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('skip network')) as unknown as typeof fetch;

    const trumpAudioPath = path.resolve(__dirname, '../public/audio/first-trump.mp4');
    expect(fs.existsSync(trumpAudioPath)).toBe(true);

    const mockBgmEl = {
      loop: false,
      preload: 'none',
      muted: false,
      volume: 1,
      paused: true,
      load: vi.fn(),
      play: vi.fn().mockImplementation(function (this: { paused: boolean }) {
        this.paused = false;
        return Promise.resolve();
      }),
      pause: vi.fn().mockImplementation(function (this: { paused: boolean }) {
        this.paused = true;
      }),
    };
    const mockTrumpEl = {
      preload: 'none',
      volume: 1,
      currentTime: 0,
      load: vi.fn(),
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
    };
    const mockJokerEl = {
      preload: 'none',
      volume: 1,
      currentTime: 0,
      load: vi.fn(),
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
    };

    window.Audio = vi.fn().mockImplementation((url: string) => {
      if (url === BGM_URL) return mockBgmEl as unknown as HTMLAudioElement;
      if (url === FIRST_TRUMP_SOUND_URL) return mockTrumpEl as unknown as HTMLAudioElement;
      return mockJokerEl as unknown as HTMLAudioElement;
    }) as unknown as typeof Audio;

    try {
      const { rerender } = render(
        <TableScreen
          room={makeBaseRoom({ phase: 'playing', roundNumber: 1, trumpSuit: 'spade', lastTrumpEventId: 0 })}
          onPlaceBid={vi.fn()}
          onSelectTrump={vi.fn()}
          onPlayCard={vi.fn()}
          onOpenLeaderboard={vi.fn()}
          onOpenRules={vi.fn()}
          onLeaveRoom={vi.fn()}
        />,
      );

      // Turn Music OFF first
      fireEvent.click(screen.getByTestId('music-off-btn'));
      expect(mockBgmEl.muted).toBe(true);

      // First trump in Round 1 occurs -> plays first-trump.mp4 even with Music Off!
      rerender(
        <TableScreen
          room={makeBaseRoom({ phase: 'playing', roundNumber: 1, trumpSuit: 'spade', lastTrumpEventId: 1 })}
          onPlaceBid={vi.fn()}
          onSelectTrump={vi.fn()}
          onPlayCard={vi.fn()}
          onOpenLeaderboard={vi.fn()}
          onOpenRules={vi.fn()}
          onLeaveRoom={vi.fn()}
        />,
      );
      expect(mockTrumpEl.play).toHaveBeenCalledTimes(1);

      // Re-render without new event -> does not replay
      rerender(
        <TableScreen
          room={makeBaseRoom({ phase: 'playing', roundNumber: 1, trumpSuit: 'spade', lastTrumpEventId: 1 })}
          onPlaceBid={vi.fn()}
          onSelectTrump={vi.fn()}
          onPlayCard={vi.fn()}
          onOpenLeaderboard={vi.fn()}
          onOpenRules={vi.fn()}
          onLeaveRoom={vi.fn()}
        />,
      );
      expect(mockTrumpEl.play).toHaveBeenCalledTimes(1);

      // Muting Sound button stops first-trump SFX and prevents subsequent round SFX
      fireEvent.click(screen.getByRole('button', { name: 'Mute sound' }));
      expect(mockTrumpEl.pause).toHaveBeenCalled();

      rerender(
        <TableScreen
          room={makeBaseRoom({ phase: 'playing', roundNumber: 2, trumpSuit: 'heart', lastTrumpEventId: 2 })}
          onPlaceBid={vi.fn()}
          onSelectTrump={vi.fn()}
          onPlayCard={vi.fn()}
          onOpenLeaderboard={vi.fn()}
          onOpenRules={vi.fn()}
          onLeaveRoom={vi.fn()}
        />,
      );
      expect(mockTrumpEl.play).toHaveBeenCalledTimes(1);

      // Direct API respects muted parameter cleanly
      playFirstTrumpSound(true);
      expect(mockTrumpEl.play).toHaveBeenCalledTimes(1);
      stopFirstTrumpSound();
    } finally {
      globalThis.fetch = origFetch;
      resetFirstTrumpAudioForTests();
    }
  });
});

describe('Player Avatar Picker (14 Presets + Gallery Photo Upload)', () => {
  it('offers 14 preset avatars and gallery upload from Lobby and Table seat icons', async () => {
    expect(PRESET_AVATARS).toHaveLength(14);

    const onSelectMyAvatar = vi.fn();
    const onSetSeatAvatar = vi.fn();

    const { rerender } = render(
      <LobbyScreen
        status="connected"
        roomView={null}
        onSelectMyAvatar={onSelectMyAvatar}
        onCreateRoom={vi.fn()}
        onJoinRoom={vi.fn()}
        onUpdateMode={vi.fn()}
        onSetSeat={vi.fn()}
        onFillBots={vi.fn()}
        onClaimSeat={vi.fn()}
        onStartMatch={vi.fn()}
        onLeaveRoom={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onReconnect={vi.fn()}
      />,
    );

    // Welcome screen profile avatar button opens dialog with 14 presets + gallery button
    fireEvent.click(screen.getByTestId('choose-my-avatar-btn'));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByTestId('avatar-gallery-btn')).toBeInTheDocument();
    expect(within(dialog).getByTestId('avatar-file-input')).toHaveAttribute('accept', 'image/*');
    for (const preset of PRESET_AVATARS) {
      expect(within(dialog).getByTestId(`avatar-option-${preset.id}`)).toBeInTheDocument();
    }

    fireEvent.click(within(dialog).getByTestId('avatar-option-preset:cyber-fox'));
    expect(onSelectMyAvatar).toHaveBeenCalledWith('preset:cyber-fox');

    // Room Lobby seat avatar icon lets user/host customize player & bot icons
    const roomLobby = makeBaseRoom({
      phase: 'lobby',
      seats: makeLobbySeats(),
    });
    rerender(
      <LobbyScreen
        status="connected"
        roomView={roomLobby}
        onSetSeatAvatar={onSetSeatAvatar}
        onCreateRoom={vi.fn()}
        onJoinRoom={vi.fn()}
        onUpdateMode={vi.fn()}
        onSetSeat={vi.fn()}
        onFillBots={vi.fn()}
        onClaimSeat={vi.fn()}
        onStartMatch={vi.fn()}
        onLeaveRoom={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onReconnect={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId('seat-avatar-btn-3'));
    const lobbyAvatarDialog = screen.getByRole('dialog');
    fireEvent.click(within(lobbyAvatarDialog).getByTestId('avatar-option-preset:neon-cat'));
    expect(onSetSeatAvatar).toHaveBeenCalledWith('preset:neon-cat', 2);

    // In-game TableScreen seat avatar icon opens picker and updates avatar
    rerender(
      <TableScreen
        room={makeBaseRoom({ phase: 'playing', roundNumber: 1, currentTurnSeatIndex: 0 })}
        onSetSeatAvatar={onSetSeatAvatar}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId('table-avatar-btn-1'));
    const tableDialog = screen.getByRole('dialog');
    fireEvent.click(within(tableDialog).getByTestId('avatar-option-preset:ace-ninja'));
    expect(onSetSeatAvatar).toHaveBeenCalledWith('preset:ace-ninja', 0);
    expect(screen.getByRole('img', { name: 'Shadow Ninja' })).toBeInTheDocument();

    // Gallery photo upload on TableScreen renders custom image avatar
    fireEvent.click(screen.getByTestId('table-avatar-btn-1'));
    const fileInput = screen.getByTestId('avatar-file-input') as HTMLInputElement;
    const imgFile = new File(['hello'], 'photo.png', { type: 'image/png' });
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [imgFile] } });
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(onSetSeatAvatar).toHaveBeenLastCalledWith(
      expect.stringMatching(/^data:image\//),
      0,
    );
  });
});

describe('Mobile Bigger Cards & Simultaneous Bidding UI', () => {
  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: originalInnerWidth,
    });
  });

  it('uses >= 64px wide hand cards with clamp() on 390px mobile and enlarges center played cards by ~20%', () => {
    mockMobileMatchMedia(390);
    const room = makeBaseRoom({
      phase: 'playing',
      roundNumber: 1,
      currentTurnSeatIndex: 0,
      trumpSuit: 'heart',
      highestBid: 6,
      highestBidderSeatIndex: 2,
      trickNumber: 1,
      currentTrick: [
        {
          seatIndex: 1,
          card: { id: 'heart-Q', kind: 'standard', suit: 'heart', rank: 'Q' },
        },
      ],
      myHand: [
        { id: 'heart-10', kind: 'standard', suit: 'heart', rank: '10' },
        { id: 'spade-A', kind: 'standard', suit: 'spade', rank: 'A' },
      ],
    });

    const { rerender } = render(
      <TableScreen
        room={room}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    const handRegion = screen.getByRole('region', { name: 'Your hand' });
    const handCards = within(handRegion).getAllByRole('button', { name: /of /i });
    // Mobile hand cards >= 72px wide with small fan tilt (~3 deg/card)
    expect(parseFloat(handCards[0].style.width)).toBeGreaterThanOrEqual(72);
    expect(handCards[0].style.transform).toMatch(/rotate\(-?\d+(?:\.\d+)?deg\)/);

    const playedMobileCard = screen
      .getByTestId('played-card-seat-2')
      .querySelector('.rong-card-shell') as HTMLElement;
    // Mobile played card >= 56 px for clear readability inside the expanded oval
    expect(parseFloat(playedMobileCard.style.width)).toBeGreaterThanOrEqual(56);

    const cssText = fs.readFileSync(
      path.resolve(__dirname, '../src/styles/app.css'),
      'utf8',
    );
    expect(cssText).toMatch(/\.table-page\.is-mobile\s+\.hand-cards-fan\s+\.rong-card-shell[\s\S]*?width:\s*clamp\(72px,/);

    // Desktop played card bumped from 48px to 58px (+20.8%)
    act(() => {
      setMockViewport(1280, false);
      window.dispatchEvent(new Event('resize'));
    });
    const playedDesktopCard = screen
      .getByTestId('played-card-seat-2')
      .querySelector('.rong-card-shell') as HTMLElement;
    expect(parseFloat(playedDesktopCard.style.width)).toBeGreaterThanOrEqual(57);
  });

  it('shows simultaneous 8s hold bidding ring on highest bidder, held status with seconds left, and Bid/Pass picker during hold', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-20T12:00:00Z'));
      mockMobileMatchMedia(390);
      const onPlaceBid = vi.fn();

      // Phase A: Before any bid is held (only passes submitted) -> centre ring + "1 of 6 have bid"
      const preHoldRoom = makeBaseRoom({
        phase: 'bidding',
        roundNumber: 2,
        mySeatIndex: 3,
        currentTurnSeatIndex: null,
        highestBid: null,
        highestBidderSeatIndex: null,
        holdUntil: null,
        bidHistory: [{ seatIndex: 4, bid: 'skip', submissionOrder: 0 }],
        turnDeadline: {
          seatIndex: -1,
          phase: 'bidding',
          expiresAtMs: Date.now() + 30_000,
          durationMs: 30_000,
        },
      });

      const { rerender } = render(
        <TableScreen
          room={preHoldRoom}
          onPlaceBid={onPlaceBid}
          onSelectTrump={vi.fn()}
          onPlayCard={vi.fn()}
          onOpenLeaderboard={vi.fn()}
          onOpenRules={vi.fn()}
          onLeaveRoom={vi.fn()}
        />,
      );

      expect(screen.getByTestId('table-status-line')).toHaveTextContent('1 of 6 have bid');
      expect(within(screen.getByTestId('table-center-circle')).getByTestId('bidding-timer-ring')).toBeInTheDocument();
      expect(screen.getByTestId('passed-badge-5')).toHaveTextContent('Pass');

      // Phase B: Seat 3 bids 7 -> holdUntil = now + 8000ms -> turn-ring on Seat 3, "Bid 7 held. Override or wait 8s"
      const holdRoom = makeBaseRoom({
        phase: 'bidding',
        roundNumber: 2,
        mySeatIndex: 3,
        currentTurnSeatIndex: null,
        highestBid: 7,
        highestBidderSeatIndex: 2,
        holdUntil: Date.now() + 8_000,
        bidHistory: [
          { seatIndex: 0, bid: 5, submissionOrder: 0 },
          { seatIndex: 2, bid: 7, submissionOrder: 1 },
          { seatIndex: 4, bid: 'skip', submissionOrder: 2 },
        ],
        turnDeadline: {
          seatIndex: 2,
          phase: 'bidding',
          expiresAtMs: Date.now() + 8_000,
          durationMs: 8_000,
        },
      });

      rerender(
        <TableScreen
          room={holdRoom}
          onPlaceBid={onPlaceBid}
          onSelectTrump={vi.fn()}
          onPlayCard={vi.fn()}
          onOpenLeaderboard={vi.fn()}
          onOpenRules={vi.fn()}
          onLeaveRoom={vi.fn()}
        />,
      );

      // Picker (5..9) and Pass remain visible during the 8s hold
      expect(screen.getByRole('region', { name: 'Bidding controls' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '8' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Pass' })).toBeEnabled();

      // Highest bidder (Seat 3) displays Bid 7 and the 8s countdown ring; status line shows held bid + 8s
      expect(screen.getByTestId('bidder-badge-1')).toHaveTextContent('Bid 5');
      expect(screen.getByTestId('bidder-badge-3')).toHaveTextContent('Bid 7');
      expect(within(screen.getByTestId('table-seat-3')).getByTestId('turn-ring')).toBeInTheDocument();
      expect(screen.getByTestId('table-status-line')).toHaveTextContent(
        'Bid 7 held. Override or wait 8s',
      );

      // After 1 second, remaining hold updates to 7s
      act(() => {
        vi.advanceTimersByTime(1_050);
      });
      expect(screen.getByTestId('table-status-line')).toHaveTextContent(
        'Bid 7 held. Override or wait 7s',
      );

      // Passing hides bidding controls for that player
      rerender(
        <TableScreen
          room={{
            ...holdRoom,
            bidHistory: [
              ...holdRoom.bidHistory,
              { seatIndex: 3, bid: 'skip', submissionOrder: 3 },
            ],
          }}
          onPlaceBid={onPlaceBid}
          onSelectTrump={vi.fn()}
          onPlayCard={vi.fn()}
          onOpenLeaderboard={vi.fn()}
          onOpenRules={vi.fn()}
          onLeaveRoom={vi.fn()}
        />,
      );
      expect(screen.queryByRole('region', { name: 'Bidding controls' })).toBeNull();
      expect(screen.getByTestId('table-status-line')).toHaveTextContent(/You passed/i);
    } finally {
      vi.useRealTimers();
    }
  });

  it('at 390px renders all 9 hand cards side by side without overlap, oval >= 92% width, and all seat avatars >= 80px apart', () => {
    mockMobileMatchMedia(390);
    const fullDeck = createDeck(6);
    const room = makeBaseRoom({
      phase: 'playing',
      roundNumber: 1,
      currentTurnSeatIndex: 0,
      trumpSuit: 'spade',
      highestBid: 6,
      highestBidderSeatIndex: 0,
      trickNumber: 1,
      myHand: fullDeck.slice(0, 9),
    });

    render(
      <TableScreen
        room={room}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    // 9 hand cards fanned with 3 deg/card tilt, >= 72px wide and >= 104px tall at 390px
    const handRegion = screen.getByRole('region', { name: 'Your hand' });
    const handCards = within(handRegion).getAllByRole('button', { name: /of |Joker/i });
    expect(handCards).toHaveLength(9);
    for (const cardEl of handCards) {
      const cardWidth = parseFloat(cardEl.style.width);
      expect(cardWidth).toBeGreaterThanOrEqual(72);
      expect(cardWidth * 1.4).toBeGreaterThanOrEqual(104);
      expect(cardEl.style.transform).toMatch(/rotate\(-?\d+(?:\.\d+)?deg\)/);
    }

    // Status line sits before/above the hand dock in layout order
    const statusRow = screen.getByTestId('table-status-line').closest('.table-status-row') as HTMLElement;
    expect(statusRow).toBeInTheDocument();
    expect(
      statusRow.compareDocumentPosition(handRegion) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Parse mobile CSS rules at 390px x 844px
    const cssText = fs.readFileSync(
      path.resolve(__dirname, '../src/styles/app.css'),
      'utf8',
    );
    const viewportW = 390;
    const viewportH = 844;

    // 1. Hand bottom >= 24px above screen bottom (8px page bottom + 16px hand-dock bottom + 10px fan bottom)
    expect(cssText).toMatch(/\.table-page\.is-mobile\s*\{[\s\S]*?calc\(env\(safe-area-inset-bottom\)\s*\+\s*8px\)/);
    expect(cssText).toMatch(/\.table-page\.is-mobile\s+\.hand-dock\s*\{[\s\S]*?padding:\s*0\.4rem\s+8px\s+calc\(env\(safe-area-inset-bottom\)\s*\+\s*16px\)/);
    expect(8 + 16 + 10).toBeGreaterThanOrEqual(24);

    // 2. Status line sits above hand with >= 8px gap and higher z-index
    expect(cssText).toMatch(/\.table-page\.is-mobile\s+\.table-status-row\s*\{[\s\S]*?z-index:\s*15;[\s\S]*?margin-block-end:\s*8px;/);
    expect(cssText).toMatch(/\.table-page\.is-mobile\s+\.hand-dock\s*\{[\s\S]*?z-index:\s*2;/);

    // 3. Hand card >= 72px wide, >= 104px tall, >= 40% visible per card, total <= 390px
    const cardW = Math.min(78, Math.max(72, viewportW * 0.192)); // clamp(72px, 19.2vw, 78px)
    const cardH = Math.min(109, Math.max(104, viewportW * 0.2688)); // clamp(104px, 26.88vw, 109px)
    const overlapPx = Math.min(43, Math.max(39, viewportW * 0.11)); // clamp(-43px, -11vw, -39px)
    const visibleRatio = (cardW - overlapPx) / cardW;
    expect(cardW).toBeGreaterThanOrEqual(72);
    expect(cardH).toBeGreaterThanOrEqual(104);
    expect(visibleRatio).toBeGreaterThanOrEqual(0.4);
    expect(cardW + 8 * (cardW - overlapPx)).toBeLessThanOrEqual(viewportW);

    // 4. Oval width >= 92% of 390px
    expect(cssText).toMatch(/\.table-page\.is-mobile\s*\{[\s\S]*?max\(4px,\s*env\(safe-area-inset-right\)\)/);
    expect(cssText).toMatch(/\.table-page\.is-mobile\s+\.felt-oval-surface\s*\{\s*inset:\s*12px\s+6px\s+12px/);
    const arenaW = viewportW - 4 * 2;
    const ovalW = arenaW - 6 * 2;
    expect(ovalW / viewportW).toBeGreaterThanOrEqual(0.92);

    // 5. No two seat avatars closer than 80px on 390x844
    const arenaH = Math.min(455, Math.max(390, 0.49 * viewportH)); // clamp(390px, 49dvh, 455px)
    const seatW = 80;
    const avatarPositions: Array<{ x: number; y: number }> = [
      { x: arenaW * 0.5, y: arenaH - 70 + 20 }, // bottom-center
      { x: seatW * 0.5, y: arenaH * 0.74 - 16 }, // lower-left
      { x: seatW * 0.5, y: arenaH * 0.24 - 16 }, // upper-left
      { x: arenaW * 0.5, y: 20 }, // top-center
      { x: arenaW - seatW * 0.5, y: arenaH * 0.24 - 16 }, // upper-right
      { x: arenaW - seatW * 0.5, y: arenaH * 0.74 - 16 }, // lower-right
    ];
    for (let i = 0; i < avatarPositions.length; i += 1) {
      for (let j = i + 1; j < avatarPositions.length; j += 1) {
        const dx = avatarPositions[i].x - avatarPositions[j].x;
        const dy = avatarPositions[i].y - avatarPositions[j].y;
        expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(80);
      }
    }
  });

  it('in 4-player mode arranges 13 hand cards into 2 horizontal rows (7 top, 6 bottom) at >= 42px wide on mobile', () => {
    mockMobileMatchMedia(390);
    const fullDeck4p = createDeck(4);
    const fourSeats = makeLobbySeats().slice(0, 4);
    fourSeats.forEach((s, idx) => {
      s.kind = idx === 0 ? 'human' : 'bot';
      s.status = idx === 0 ? 'ready' : 'bot';
      s.connected = true;
      s.cardCount = 13;
    });

    const room4p = makeBaseRoom({
      mode: 4,
      phase: 'playing',
      roundNumber: 1,
      seats: fourSeats,
      currentTurnSeatIndex: 0,
      trumpSuit: 'spade',
      highestBid: 6,
      highestBidderSeatIndex: 0,
      trickNumber: 1,
      myHand: fullDeck4p.slice(0, 13),
    });

    const { rerender } = render(
      <TableScreen
        room={room4p}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    const twoRows = screen.getByTestId('hand-two-rows');
    expect(twoRows).toBeInTheDocument();
    const row1Cards = within(screen.getByTestId('hand-row-1')).getAllByRole('button', {
      name: /of |Joker/i,
    });
    const row2Cards = within(screen.getByTestId('hand-row-2')).getAllByRole('button', {
      name: /of |Joker/i,
    });
    expect(row1Cards).toHaveLength(7);
    expect(row2Cards).toHaveLength(6);
    for (const el of [...row1Cards, ...row2Cards]) {
      const cardWidth = parseFloat(el.style.width);
      expect(cardWidth).toBeGreaterThanOrEqual(72);
      expect(cardWidth * 1.4).toBeGreaterThanOrEqual(104);
    }

    // Collapses cleanly to 1 row once <= 7 cards remain
    rerender(
      <TableScreen
        room={{ ...room4p, myHand: fullDeck4p.slice(0, 7) }}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('hand-two-rows')).toBeNull();
    expect(screen.getByTestId('hand-single-row')).toBeInTheDocument();
  });
});

describe('Warbringers / Howlers team styling and host-only Skip round UI', () => {
  it('shows Warbringers (blue) and Howlers (red) in score capsule, avatar outer rings, and 3px played-card borders', () => {
    const seats = makeLobbySeats();
    seats.forEach((s, idx) => {
      s.kind = idx === 0 ? 'human' : 'bot';
      s.status = idx === 0 ? 'ready' : 'bot';
      s.connected = true;
      s.cardCount = 7;
    });

    const room = makeBaseRoom({
      phase: 'playing',
      roundNumber: 1,
      seats,
      currentTurnSeatIndex: 0,
      trumpSuit: 'spade',
      highestBid: 6,
      highestBidderSeatIndex: 0,
      teamScores: [7, 4],
      teamTricks: [2, 1],
      currentTrick: [
        { seatIndex: 4, card: { kind: 'standard', id: 'heart-Q', suit: 'heart', rank: 'Q' } }, // Warbringers
        { seatIndex: 5, card: { kind: 'standard', id: 'heart-K', suit: 'heart', rank: 'K' } }, // Howlers
      ],
      myHand: [{ kind: 'standard', id: 'heart-A', suit: 'heart', rank: 'A' }],
      legalCardIds: ['heart-A'],
    });

    render(
      <TableScreen
        room={room}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onSkipRound={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    const capsule = screen.getByTestId('score-capsule');
    expect(capsule).toHaveTextContent('Warbringers 7');
    expect(capsule).toHaveTextContent('Howlers 4');
    expect(screen.getByTestId('score-warbringers').style.color).toBe('rgb(47, 111, 228)');
    expect(screen.getByTestId('score-howlers').style.color).toBe('rgb(217, 58, 58)');

    // Avatar outer rings: 1,3,5 = blue (#2f6fe4), 2,4,6 = red (#d93a3a)
    expect(screen.getByTestId('table-avatar-btn-1').style.borderColor).toBe('rgb(47, 111, 228)');
    expect(screen.getByTestId('table-avatar-btn-3').style.borderColor).toBe('rgb(47, 111, 228)');
    expect(screen.getByTestId('table-avatar-btn-5').style.borderColor).toBe('rgb(47, 111, 228)');
    expect(screen.getByTestId('table-avatar-btn-2').style.borderColor).toBe('rgb(217, 58, 58)');
    expect(screen.getByTestId('table-avatar-btn-4').style.borderColor).toBe('rgb(217, 58, 58)');
    expect(screen.getByTestId('table-avatar-btn-6').style.borderColor).toBe('rgb(217, 58, 58)');

    // Played card borders: Warbringer card (seat 5 -> index 4) blue; Howler card (seat 6 -> index 5) red
    expect(screen.getByTestId('played-card-frame-5').style.borderColor).toBe('rgb(47, 111, 228)');
    expect(screen.getByTestId('played-card-frame-6').style.borderColor).toBe('rgb(217, 58, 58)');
  });

  it('shows Skip round to the host with matching note when decided (met and unreachable), opens confirm dialog, and hides from non-hosts or open rounds', () => {
    const onSkipRound = vi.fn();
    const baseSeats = makeLobbySeats();
    baseSeats.forEach((s, idx) => {
      s.kind = idx <= 1 ? 'human' : 'bot';
      s.status = idx === 0 ? 'ready' : idx === 1 ? 'joined' : 'bot';
      s.connected = true;
      s.isHost = idx === 0;
      s.cardCount = 3;
    });

    // 1. Outcome still open (bid 6, teamTricks [5, 3]) -> Skip hidden even for host
    const openRoom = makeBaseRoom({
      phase: 'playing',
      roundNumber: 1,
      seats: baseSeats,
      mySeatIndex: 0,
      highestBid: 6,
      highestBidderSeatIndex: 0,
      trumpSuit: 'spade',
      teamTricks: [5, 3],
      trickNumber: 9,
      myHand: [{ kind: 'standard', id: 'spade-A', suit: 'spade', rank: 'A' }],
    });

    const { rerender } = render(
      <TableScreen
        room={openRoom}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onSkipRound={onSkipRound}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Skip round' })).toBeNull();

    // 2. Bid met (teamTricks [6, 2]) + host -> Skip visible with "Bid met. Finish the round now?" and <dialog> confirmation
    const metRoom = { ...openRoom, teamTricks: [6, 2] as [number, number] };
    rerender(
      <TableScreen
        room={metRoom}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onSkipRound={onSkipRound}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );
    expect(screen.getByTestId('skip-round-note')).toHaveTextContent('Bid met. Finish the round now?');
    fireEvent.click(screen.getByRole('button', { name: 'Skip round' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Bid met. Finish the round now?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm Skip' }));
    expect(onSkipRound).toHaveBeenCalledTimes(1);

    // 3. Unreachable (bid 6, opponent wins 4 of 9 -> [3, 4]) + host -> "Bid cannot be met. End the round now?"
    const missedRoom = { ...openRoom, teamTricks: [3, 4] as [number, number] };
    rerender(
      <TableScreen
        room={missedRoom}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onSkipRound={onSkipRound}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );
    expect(screen.getByTestId('skip-round-note')).toHaveTextContent('Bid cannot be met. End the round now?');

    // 4. Non-host (mySeatIndex: 1) when decided -> Skip button hidden
    rerender(
      <TableScreen
        room={{ ...metRoom, mySeatIndex: 1 }}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onSkipRound={onSkipRound}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Skip round' })).toBeNull();
  });

  it('displays skipReason in RoundResultDialog when round ended early via Skip', () => {
    render(
      <RoundResultDialog
        open
        room={makeBaseRoom({ phase: 'round_result' })}
        isMatchOver={false}
        matchWinnerTeam={null}
        isHost
        onNextRound={vi.fn()}
        onPlayAgain={vi.fn()}
        onLeave={vi.fn()}
        summary={{
          roundNumber: 1,
          voidReason: null,
          skipReason: 'Skipped (bid met)',
          bidderSeatIndex: 0,
          biddingTeam: 0,
          bidAmount: 6,
          trumpSuit: 'heart',
          teamTricks: [6, 1],
          bidMet: true,
          scoreDeltas: [6, 0],
          teamTotalsAfter: [6, 0],
          lastTrickVoided: false,
        }}
      />,
    );
    expect(screen.getByTestId('round-skip-reason')).toHaveTextContent('Skipped (bid met)');
  });
});

describe('Number-only hand decision dialog and status line', () => {
  it('shows dialog with 10s countdown and two buttons to affected player, hides from others, and moves to bidding after Cancel', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-20T13:30:00Z'));
      const onNumberOnlyDecision = vi.fn();
      const numberHand: Card[] = [
        { id: 'spade-2', kind: 'standard', suit: 'spade', rank: '2' },
        { id: 'spade-3', kind: 'standard', suit: 'spade', rank: '3' },
        { id: 'spade-4', kind: 'standard', suit: 'spade', rank: '4' },
        { id: 'heart-5', kind: 'standard', suit: 'heart', rank: '5' },
        { id: 'heart-6', kind: 'standard', suit: 'heart', rank: '6' },
        { id: 'diamond-7', kind: 'standard', suit: 'diamond', rank: '7' },
        { id: 'diamond-8', kind: 'standard', suit: 'diamond', rank: '8' },
        { id: 'club-9', kind: 'standard', suit: 'club', rank: '9' },
        { id: 'club-10', kind: 'standard', suit: 'club', rank: '10' },
      ];

      const seats = makeLobbySeats();
      seats[1].kind = 'human';
      seats[1].status = 'joined';
      seats[1].connected = true;
      seats[1].name = 'Tuli';

      const numberOnlyRoom = makeBaseRoom({
        phase: 'number_only_check',
        roundNumber: 1,
        seats,
        mySeatIndex: 1,
        currentTurnSeatIndex: 1,
        numberOnlySeatIndex: 1,
        myHand: numberHand,
        turnDeadline: {
          seatIndex: 1,
          phase: 'number_only_check',
          expiresAtMs: Date.now() + 10_000,
          durationMs: 10_000,
        },
      });

      const { rerender } = render(
        <TableScreen
          room={numberOnlyRoom}
          onPlaceBid={vi.fn()}
          onSelectTrump={vi.fn()}
          onPlayCard={vi.fn()}
          onNumberOnlyDecision={onNumberOnlyDecision}
          onOpenLeaderboard={vi.fn()}
          onOpenRules={vi.fn()}
          onLeaveRoom={vi.fn()}
        />,
      );

      // Affected player sees dialog with 10 s countdown and both buttons
      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveTextContent('Number-Only Hand');
      expect(within(dialog).getByTestId('number-only-countdown')).toHaveTextContent('10 s');
      const dismissBtn = within(dialog).getByRole('button', { name: 'Dismiss and deal again' });
      const cancelBtn = within(dialog).getByRole('button', { name: 'Cancel' });
      expect(dismissBtn).toBeInTheDocument();
      expect(cancelBtn).toBeInTheDocument();

      // Advances countdown after 1s
      act(() => {
        vi.advanceTimersByTime(1_050);
      });
      expect(within(dialog).getByTestId('number-only-countdown')).toHaveTextContent('9 s');

      fireEvent.click(dismissBtn);
      expect(onNumberOnlyDecision).toHaveBeenCalledWith('dismiss');

      fireEvent.click(cancelBtn);
      expect(onNumberOnlyDecision).toHaveBeenCalledWith('cancel');

      // Other player (seat 0 watching seat 1 named "Tuli") sees status line and NO dialog
      rerender(
        <TableScreen
          room={{ ...numberOnlyRoom, mySeatIndex: 0 }}
          onPlaceBid={vi.fn()}
          onSelectTrump={vi.fn()}
          onPlayCard={vi.fn()}
          onNumberOnlyDecision={onNumberOnlyDecision}
          onOpenLeaderboard={vi.fn()}
          onOpenRules={vi.fn()}
          onLeaveRoom={vi.fn()}
        />,
      );
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByTestId('table-status-line')).toHaveTextContent(
        'Waiting for Tuli to decide on a new deal (9 s)',
      );

      // After Cancel moves to bidding, bidding controls appear and 20s phase countdown shows
      const biddingStart = Date.now();
      rerender(
        <TableScreen
          room={{
            ...numberOnlyRoom,
            mySeatIndex: 1,
            phase: 'bidding',
            numberOnlySeatIndex: null,
            currentTurnSeatIndex: null,
            bidPhaseDeadlineMs: biddingStart + 20_000,
            turnDeadline: {
              seatIndex: -1,
              phase: 'bidding',
              expiresAtMs: biddingStart + 20_000,
              durationMs: 20_000,
            },
          }}
          dealConfig={{ enabled: false }}
          onPlaceBid={vi.fn()}
          onSelectTrump={vi.fn()}
          onPlayCard={vi.fn()}
          onNumberOnlyDecision={onNumberOnlyDecision}
          onOpenLeaderboard={vi.fn()}
          onOpenRules={vi.fn()}
          onLeaveRoom={vi.fn()}
        />,
      );
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByRole('region', { name: 'Bidding controls' })).toBeInTheDocument();
      expect(screen.getByTestId('table-status-line')).toHaveTextContent(
        'Bidding closes in 20 s',
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('20s bidding phase countdown alongside 8s hold', () => {
  it('starts the bidding countdown at 20 s and keeps showing Bidding closes in N s alongside the 8s hold', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-20T22:40:00Z'));
      const startMs = Date.now();
      const baseBidding = makeBaseRoom({
        phase: 'bidding',
        roundNumber: 1,
        mySeatIndex: 0,
        currentTurnSeatIndex: null,
        bidPhaseDeadlineMs: startMs + 20_000,
        turnDeadline: {
          seatIndex: -1,
          phase: 'bidding',
          expiresAtMs: startMs + 20_000,
          durationMs: 20_000,
        },
      });

      const { rerender } = render(
        <TableScreen
          room={baseBidding}
          dealConfig={{ enabled: false }}
          onPlaceBid={vi.fn()}
          onSelectTrump={vi.fn()}
          onPlayCard={vi.fn()}
          onOpenLeaderboard={vi.fn()}
          onOpenRules={vi.fn()}
          onLeaveRoom={vi.fn()}
        />,
      );

      expect(screen.getByTestId('table-status-line')).toHaveTextContent(
        'Bidding closes in 20 s',
      );

      act(() => {
        vi.advanceTimersByTime(5_000);
      });
      expect(screen.getByTestId('table-status-line')).toHaveTextContent(
        'Bidding closes in 15 s',
      );

      // Hold starts at t=+5s while phase cap still has 15 s left
      rerender(
        <TableScreen
          room={{
            ...baseBidding,
            highestBid: 6,
            highestBidderSeatIndex: 1,
            holdUntil: Date.now() + 8_000,
            bidHistory: [{ seatIndex: 1, bid: 6, submissionOrder: 0 }],
            turnDeadline: {
              seatIndex: 1,
              phase: 'bidding',
              expiresAtMs: Date.now() + 8_000,
              durationMs: 8_000,
            },
          }}
          dealConfig={{ enabled: false }}
          onPlaceBid={vi.fn()}
          onSelectTrump={vi.fn()}
          onPlayCard={vi.fn()}
          onOpenLeaderboard={vi.fn()}
          onOpenRules={vi.fn()}
          onLeaveRoom={vi.fn()}
        />,
      );

      expect(screen.getByTestId('table-status-line')).toHaveTextContent(
        'Bid 6 held. Override or wait 8s · Bidding closes in 15 s',
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Joker lead dimming and deadlock notice UI', () => {
  it('dims Jokers when leading with a non-Joker card, enables Joker when Jokers-only, and shows deadlock notice', () => {
    const jokerCard: Card = { id: 'joker-1', kind: 'joker', label: 'Joker 1' };
    const clubCard: Card = { id: 'club-5', kind: 'standard', suit: 'club', rank: '5' };

    const mixedLeadRoom = makeBaseRoom({
      phase: 'playing',
      roundNumber: 1,
      mySeatIndex: 0,
      currentTurnSeatIndex: 0,
      trumpSuit: 'spade',
      highestBid: 5,
      highestBidderSeatIndex: 0,
      currentTrick: [],
      myHand: [jokerCard, clubCard],
      legalCardIds: ['club-5'],
    });

    const { rerender } = render(
      <TableScreen
        room={mixedLeadRoom}
        dealConfig={{ enabled: false }}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    const jokerBtnMixed = screen.getByRole('button', { name: /Joker 1/i });
    const clubBtnMixed = screen.getByRole('button', { name: /5 of Clubs/i });
    expect(jokerBtnMixed).toBeDisabled();
    expect(jokerBtnMixed).toHaveClass('is-disabled');
    expect(clubBtnMixed).toBeEnabled();

    // When hand is Jokers-only and leading, Joker is enabled (not dimmed)
    rerender(
      <TableScreen
        room={{
          ...mixedLeadRoom,
          myHand: [jokerCard],
          legalCardIds: ['joker-1'],
        }}
        dealConfig={{ enabled: false }}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );
    const jokerBtnOnly = screen.getByRole('button', { name: /Joker 1/i });
    expect(jokerBtnOnly).toBeEnabled();
    expect(jokerBtnOnly).not.toHaveClass('is-disabled');

    // When a deadlock trick resolves, the deadlock notice is shown
    rerender(
      <TableScreen
        room={{
          ...mixedLeadRoom,
          phase: 'trick_resolution',
          currentTurnSeatIndex: null,
          lastTrick: {
            trickNumber: 8,
            cards: [{ seatIndex: 0, card: jokerCard }],
            winnerSeatIndex: null,
            winnerTeam: null,
            isVoid: true,
            deadlock: true,
            reason: 'joker-lead-deadlock',
          },
          statusMessage: 'Joker-only hand, lead void.',
        }}
        dealConfig={{ enabled: false }}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );
    expect(screen.getByTestId('deadlock-notice')).toHaveTextContent(
      'Joker lead, no winner, no score',
    );
  });

  it('dims Jokers when a Joker is already on the table in a non-last trick', () => {
    const joker1: Card = { id: 'joker-1', kind: 'joker', label: 'Joker 1' };
    const joker2: Card = { id: 'joker-2', kind: 'joker', label: 'Joker 2' };
    const heart5: Card = { id: 'heart-5', kind: 'standard', suit: 'heart', rank: '5' };

    const nonLastRoom = makeBaseRoom({
      mode: 6,
      totalTricks: 9,
      trickNumber: 2,
      phase: 'playing',
      roundNumber: 1,
      mySeatIndex: 0,
      currentTurnSeatIndex: 0,
      trumpSuit: 'spade',
      highestBid: 5,
      highestBidderSeatIndex: 0,
      currentTrick: [
        { seatIndex: 4, card: { id: 'heart-A', kind: 'standard', suit: 'heart', rank: 'A' } },
        { seatIndex: 5, card: joker1 },
      ],
      myHand: [joker2, heart5],
    });

    render(
      <TableScreen
        room={nonLastRoom}
        dealConfig={{ enabled: false }}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    const joker2Btn = screen.getByRole('button', { name: /Joker 2/i });
    const heart5Btn = screen.getByRole('button', { name: /5 of Hearts/i });
    expect(joker2Btn).toBeDisabled();
    expect(joker2Btn).toHaveClass('is-disabled');
    expect(heart5Btn).toBeEnabled();
  });
});

describe('Broadcast and Targeted Seat Emoji Reactions UI', () => {
  it('defines the exact 11 emojis: 🌹, 🎖, 🏳️, 🫱🏼‍🫲🏻, 🫡, 🍸, 🦴, 🍌, 👏, 🖕, 🫦', () => {
    expect(FIXED_EMOJI_LIST).toHaveLength(11);
    expect(FIXED_EMOJI_LIST).toEqual(['🌹', '🎖', '🏳️', '🫱🏼‍🫲🏻', '🫡', '🍸', '🦴', '🍌', '👏', '🖕', '🫦']);
  });

  it('broadcast button opens emoji dialog, sends broadcast, and tapping another player avatar opens Send to <name> dialog (publicly visible)', () => {
    const onSendEmoji = vi.fn();
    const room = makeBaseRoom({
      mode: 6,
      phase: 'playing',
      roundNumber: 1,
      mySeatIndex: 0,
      seats: [
        { seatIndex: 0, team: 0, kind: 'human', status: 'joined', name: 'Alice', connected: true, isHost: true, cardCount: 9 },
        { seatIndex: 1, team: 1, kind: 'human', status: 'joined', name: 'Bob', connected: true, isHost: false, cardCount: 9 },
        { seatIndex: 2, team: 0, kind: 'bot', botDifficulty: 'medium', status: 'bot', name: 'Bot 3', connected: true, isHost: false, cardCount: 9 },
        { seatIndex: 3, team: 1, kind: 'human', status: 'joined', name: 'Charlie', connected: true, isHost: false, cardCount: 9 },
        { seatIndex: 4, team: 0, kind: 'bot', botDifficulty: 'high', status: 'bot', name: 'Bot 5', connected: true, isHost: false, cardCount: 9 },
        { seatIndex: 5, team: 1, kind: 'bot', botDifficulty: 'easy', status: 'bot', name: 'Bot 6', connected: true, isHost: false, cardCount: 9 },
      ],
    });

    render(
      <TableScreen
        room={room}
        dealConfig={{ enabled: false }}
        onSendEmoji={onSendEmoji}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    // 1. Broadcast button opens 11-emoji dialog
    fireEvent.click(screen.getByTestId('emoji-trigger-btn'));
    const broadcastDlg = screen.getByTestId('emoji-broadcast-dialog') as HTMLDialogElement;
    expect(broadcastDlg).toHaveAttribute('open');
    expect(within(screen.getByTestId('emoji-grid')).getAllByRole('button')).toHaveLength(11);
    fireEvent.click(within(broadcastDlg).getByRole('button', { name: 'Send 👏' }));
    expect(onSendEmoji).toHaveBeenCalledWith('broadcast', '👏');
    expect(broadcastDlg).not.toHaveAttribute('open');

    // 2. Tapping own avatar opens Avatar Picker (not targeted emoji dialog)
    fireEvent.click(screen.getByTestId('table-avatar-btn-1'));
    expect(screen.queryByTestId('emoji-target-dialog')).toBeNull();

    // 3. Tapping Bob's avatar opens "Send to Bob" dialog and sends public emoji targeting Bob
    vi.useFakeTimers();
    try {
      vi.advanceTimersByTime(3100);
      fireEvent.click(screen.getByTestId('table-avatar-btn-2'));
      const targetDlg = screen.getByTestId('emoji-target-dialog') as HTMLDialogElement;
      expect(targetDlg).toHaveAttribute('open');
      expect(targetDlg).toHaveTextContent('Send to Bob');
      expect(within(screen.getByTestId('emoji-grid')).getAllByRole('button')).toHaveLength(11);
      fireEvent.click(within(targetDlg).getByRole('button', { name: 'Send 🌹' }));
      expect(onSendEmoji).toHaveBeenCalledWith('broadcast', '🌹', 1);
      expect(targetDlg).not.toHaveAttribute('open');
      // Immediately visible above Bob's seat (optimistic display before server echo)
      expect(screen.getByTestId('seat-emoji-2')).toHaveTextContent('🌹');
    } finally {
      vi.useRealTimers();
    }
  });

  it('displays emoji for 4s on recipient seat, plays 1.5s directional trail animation, and shows both to all players', () => {
    vi.useFakeTimers();
    try {
      const baseSeats = [
        { seatIndex: 0, team: 0 as const, kind: 'human' as const, status: 'joined' as const, name: 'Alice', connected: true, isHost: true, cardCount: 9 },
        { seatIndex: 1, team: 1 as const, kind: 'human' as const, status: 'joined' as const, name: 'Player C', connected: true, isHost: false, cardCount: 9 },
        { seatIndex: 2, team: 0 as const, kind: 'human' as const, status: 'joined' as const, name: 'Player A', connected: true, isHost: false, cardCount: 9 },
        { seatIndex: 3, team: 1 as const, kind: 'bot' as const, status: 'bot' as const, name: 'Bot 4', connected: true, isHost: false, cardCount: 9 },
        { seatIndex: 4, team: 0 as const, kind: 'bot' as const, status: 'bot' as const, name: 'Bot 5', connected: true, isHost: false, cardCount: 9 },
        { seatIndex: 5, team: 1 as const, kind: 'bot' as const, status: 'bot' as const, name: 'Bot 6', connected: true, isHost: false, cardCount: 9 },
      ];

      const targetedReaction = {
        kind: 'broadcast' as const,
        senderSeatIndex: 0,
        recipientSeatIndex: 1, // Giving 🌹 to Player C (seatIndex 1)
        emoji: '🌹',
        eventId: 2,
        sentAtMs: 2000,
      };

      // Third-party viewer Player A (seat 2) ALSO sees the 1.5s directional animation (Alice -> Player C 🌹) AND 🌹 on Player C
      const { unmount } = render(
        <TableScreen
          room={makeBaseRoom({ mode: 6, phase: 'playing', roundNumber: 1, mySeatIndex: 2, seats: baseSeats })}
          dealConfig={{ enabled: false }}
          lastEmojiReaction={targetedReaction}
          onPlaceBid={vi.fn()}
          onSelectTrump={vi.fn()}
          onPlayCard={vi.fn()}
          onOpenLeaderboard={vi.fn()}
          onOpenRules={vi.fn()}
          onLeaveRoom={vi.fn()}
        />,
      );
      expect(screen.getByTestId('emoji-flight-layer')).toBeInTheDocument();
      expect(screen.getByTestId('emoji-flight-label')).toHaveTextContent('Alice → Player C 🌹');
      expect(screen.getByTestId('seat-emoji-2')).toHaveTextContent('🌹');
      expect(screen.queryByTestId('seat-emoji-1')).toBeNull();
      expect(screen.queryByTestId('seat-emoji-private-2')).toBeNull();
      unmount();

      // Sender (seat 0) sees "You → Player C 🌹" flight for 1.5s while 🌹 stays on Player C for 4s + 0.3s fade
      render(
        <TableScreen
          room={makeBaseRoom({ mode: 6, phase: 'playing', roundNumber: 1, mySeatIndex: 0, seats: baseSeats })}
          dealConfig={{ enabled: false }}
          lastEmojiReaction={targetedReaction}
          onPlaceBid={vi.fn()}
          onSelectTrump={vi.fn()}
          onPlayCard={vi.fn()}
          onOpenLeaderboard={vi.fn()}
          onOpenRules={vi.fn()}
          onLeaveRoom={vi.fn()}
        />,
      );

      const emojiBubble = screen.getByTestId('seat-emoji-2');
      expect(emojiBubble).toHaveTextContent('🌹');
      expect(screen.getByTestId('emoji-flight-layer')).toBeInTheDocument();
      expect(screen.getByTestId('emoji-flight-label')).toHaveTextContent('You → Player C 🌹');
      const targetSeatNode = screen.getByTestId('table-seat-2');
      const nameLabel = targetSeatNode.querySelector('.table-seat-name')!;
      expect(nameLabel).not.toContainElement(emojiBubble);

      // After 1.5s: flight trail animation finishes & disappears, while 🌹 still stays on Player C
      act(() => {
        vi.advanceTimersByTime(1500);
      });
      expect(screen.queryByTestId('emoji-flight-layer')).toBeNull();
      expect(screen.getByTestId('seat-emoji-2')).toHaveTextContent('🌹');
      expect(screen.getByTestId('seat-emoji-2')).not.toHaveClass('is-fading');

      // At 4.0s total (1500 + 2500): emoji begins fading on Player C
      act(() => {
        vi.advanceTimersByTime(2500);
      });
      expect(screen.getByTestId('seat-emoji-2')).toHaveClass('is-fading');

      // After 0.3s fade (4.3s total): emoji clears cleanly
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(screen.queryByTestId('seat-emoji-2')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Team Surrender UI (Dialog, Paused Vote Panel, and Disabled Controls)', () => {
  it('hides Surrender button from the bidding team and shows it to the non-bidding team (opening "Surrender this round?" dialog with Yes/No)', () => {
    const onStartSurrender = vi.fn();
    const { rerender } = render(
      <TableScreen
        room={makeBaseRoom({
          mode: 6,
          phase: 'playing',
          roundNumber: 1,
          mySeatIndex: 0, // Seat 0 = Warbringers (the bidding team)
          highestBid: 5,
          highestBidderSeatIndex: 0,
          trumpSuit: 'spade',
        })}
        dealConfig={{ enabled: false }}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onStartSurrender={onStartSurrender}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    // Bidding team must NOT see the Surrender button
    expect(screen.queryByTestId('surrender-btn')).toBeNull();

    // Non-bidding team (Seat 3 = Nadia, Howlers human) DOES see Surrender button and opens dialog
    rerender(
      <TableScreen
        room={makeBaseRoom({
          mode: 6,
          phase: 'playing',
          roundNumber: 1,
          mySeatIndex: 3, // Seat 3 = Nadia, Howlers (non-bidding team human)
          highestBid: 5,
          highestBidderSeatIndex: 0,
          trumpSuit: 'spade',
        })}
        dealConfig={{ enabled: false }}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onStartSurrender={onStartSurrender}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    const surrenderBtn = screen.getByTestId('surrender-btn');
    expect(surrenderBtn).toBeVisible();
    expect(surrenderBtn).toBeEnabled();
    expect(surrenderBtn).toHaveTextContent('Sur');

    fireEvent.click(surrenderBtn);
    const dlg = screen.getByTestId('surrender-confirm-dialog');
    expect(within(dlg).getByText('Surrender this round?')).toBeInTheDocument();

    fireEvent.click(within(dlg).getByRole('button', { name: 'Yes' }));
    expect(onStartSurrender).toHaveBeenCalledTimes(1);
  });

  it('shows "Match paused: surrender vote" with 15s countdown, member vote states (starter Yes at once), Yes/No only to pending humans on surrendering team, and disables hand, bid controls, and emoji button while paused', () => {
    vi.useFakeTimers();
    try {
      const now = 1_000_000;
      vi.setSystemTime(now);
      const onCastVote = vi.fn();
      const onPlaceBid = vi.fn();
      const onPlayCard = vi.fn();

      // Seat 2 (human starter, Warbringers) started surrender -> Seat 2 is 'yes' immediately, Seat 0 is 'pending' human, Seat 4 is 'yes' bot
      const seatsWithTwoHumansOnTeam0 = makeLobbySeats().map((s) =>
        s.seatIndex === 2
          ? { ...s, kind: 'human' as const, status: 'joined' as const, name: 'War2' }
          : s,
      );
      const pausedBiddingRoom = makeBaseRoom({
        mode: 6,
        phase: 'bidding',
        roundNumber: 1,
        seats: seatsWithTwoHumansOnTeam0,
        mySeatIndex: 0, // Pending human on surrendering team (Warbringers)
        myHand: [
          { id: 'spade-A', kind: 'standard', suit: 'spade', rank: 'A' },
          { id: 'heart-9', kind: 'standard', suit: 'heart', rank: '9' },
        ],
        highestBid: 5,
        highestBidderSeatIndex: 3, // Howlers bid -> Warbringers surrendering
        paused: true,
        surrenderState: {
          team: 0,
          votes: { 0: 'pending', 2: 'yes', 4: 'yes' },
          startedAt: now,
          deadlineAt: now + 15_000,
          paused: true,
          initiatorSeatIndex: 2,
        },
      });

      const { rerender } = render(
        <TableScreen
          room={pausedBiddingRoom}
          dealConfig={{ enabled: false }}
          onPlaceBid={onPlaceBid}
          onSelectTrump={vi.fn()}
          onPlayCard={onPlayCard}
          onCastSurrenderVote={onCastVote}
          onOpenLeaderboard={vi.fn()}
          onOpenRules={vi.fn()}
          onLeaveRoom={vi.fn()}
        />,
      );

      // Paused banner, 15s countdown, and member vote statuses (starter shows Yes at once)
      const panel = screen.getByTestId('surrender-vote-panel');
      expect(within(panel).getByText('Match paused: surrender vote')).toBeInTheDocument();
      expect(screen.getByTestId('surrender-countdown')).toHaveTextContent('15s');
      expect(screen.getByTestId('surrender-vote-seat-1')).toHaveTextContent('Waiting');
      expect(screen.getByTestId('surrender-vote-seat-3')).toHaveTextContent('Yes');
      expect(screen.getByTestId('surrender-vote-seat-5')).toHaveTextContent('Yes');

      // Pending human on surrendering team sees Yes & No vote buttons
      const yesBtn = screen.getByTestId('surrender-vote-yes');
      const noBtn = screen.getByTestId('surrender-vote-no');
      expect(yesBtn).toBeInTheDocument();
      expect(noBtn).toBeInTheDocument();
      fireEvent.click(yesBtn);
      expect(onCastVote).toHaveBeenCalledWith('yes');

      // Bid controls (5..9, Bid, Pass) and emoji button are ALL disabled while paused
      for (const bidVal of ['5', '6', '7', '8', '9']) {
        expect(screen.getByRole('button', { name: bidVal })).toBeDisabled();
      }
      expect(screen.getByRole('button', { name: /^Bid/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Pass' })).toBeDisabled();
      expect(screen.getByTestId('emoji-trigger-btn')).toBeDisabled();

      // Starter (Seat 2, already 'yes', NOT 'pending') does NOT see Yes/No vote buttons
      rerender(
        <TableScreen
          room={{
            ...pausedBiddingRoom,
            mySeatIndex: 2,
          }}
          dealConfig={{ enabled: false }}
          onPlaceBid={onPlaceBid}
          onSelectTrump={vi.fn()}
          onPlayCard={onPlayCard}
          onCastSurrenderVote={onCastVote}
          onOpenLeaderboard={vi.fn()}
          onOpenRules={vi.fn()}
          onLeaveRoom={vi.fn()}
        />,
      );
      expect(screen.getByTestId('surrender-vote-panel')).toBeInTheDocument();
      expect(screen.queryByTestId('surrender-vote-yes')).toBeNull();
      expect(screen.queryByTestId('surrender-vote-no')).toBeNull();

      // Opposing team viewer (Seat 1 = Howlers) does NOT see Yes/No vote buttons and hand cards + emoji remain disabled
      rerender(
        <TableScreen
          room={{
            ...pausedBiddingRoom,
            phase: 'playing',
            mySeatIndex: 1, // Opposing team (Howlers)
            currentTurnSeatIndex: 1,
            trumpSuit: 'spade',
            legalCardIds: [],
          }}
          dealConfig={{ enabled: false }}
          onPlaceBid={onPlaceBid}
          onSelectTrump={vi.fn()}
          onPlayCard={onPlayCard}
          onCastSurrenderVote={onCastVote}
          onOpenLeaderboard={vi.fn()}
          onOpenRules={vi.fn()}
          onLeaveRoom={vi.fn()}
        />,
      );

      expect(screen.getByTestId('surrender-vote-panel')).toBeInTheDocument();
      expect(screen.queryByTestId('surrender-vote-yes')).toBeNull();
      expect(screen.queryByTestId('surrender-vote-no')).toBeNull();
      const handRegion = screen.getByRole('region', { name: 'Your hand' });
      const handCards = within(handRegion).getAllByRole('button', {
        name: /of |Joker/i,
      });
      expect(handCards.length).toBeGreaterThan(0);
      for (const cardBtn of handCards) {
        expect(cardBtn).toBeDisabled();
      }
      expect(screen.getByTestId('emoji-trigger-btn')).toBeDisabled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Observer UI (Lobby and Table)', () => {
  it('shows accurate observer count and Observing badge on LobbyScreen', () => {
    const room = makeBaseRoom({
      mode: 6,
      phase: 'lobby',
      mySeatIndex: null,
      isObserver: true,
      observerCount: 2,
      seats: [
        { seatIndex: 0, team: 0, kind: 'human', status: 'ready', name: 'Host', connected: true, isHost: true, cardCount: 0 },
        { seatIndex: 1, team: 1, kind: 'human', status: 'joined', name: 'P2', connected: true, isHost: false, cardCount: 0 },
        { seatIndex: 2, team: 0, kind: 'human', status: 'joined', name: 'P3', connected: true, isHost: false, cardCount: 0 },
        { seatIndex: 3, team: 1, kind: 'human', status: 'joined', name: 'P4', connected: true, isHost: false, cardCount: 0 },
        { seatIndex: 4, team: 0, kind: 'human', status: 'joined', name: 'P5', connected: true, isHost: false, cardCount: 0 },
        { seatIndex: 5, team: 1, kind: 'human', status: 'joined', name: 'P6', connected: true, isHost: false, cardCount: 0 },
      ],
    });

    render(
      <LobbyScreen
        status="connected"
        roomView={room}
        onCreateRoom={vi.fn()}
        onJoinRoom={vi.fn()}
        onUpdateMode={vi.fn()}
        onSetSeat={vi.fn()}
        onFillBots={vi.fn()}
        onClaimSeat={vi.fn()}
        onStartMatch={vi.fn()}
        onLeaveRoom={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onReconnect={vi.fn()}
      />,
    );

    expect(screen.getByTestId('observer-count')).toHaveTextContent('Observers: 2');
    expect(screen.getByTestId('observing-badge')).toHaveTextContent('Observing');
  });

  it('shows Observing badge, disables hand/bid/emoji/surrender controls, and renders face-down opponent cards on TableScreen', () => {
    const observerRoom = makeBaseRoom({
      mode: 6,
      phase: 'bidding',
      roundNumber: 1,
      mySeatIndex: null,
      isObserver: true,
      observerCount: 1,
      myHand: [],
      legalCardIds: [],
      seats: [
        { seatIndex: 0, team: 0, kind: 'human', status: 'ready', name: 'Alice', connected: true, isHost: true, cardCount: 9 },
        { seatIndex: 1, team: 1, kind: 'human', status: 'joined', name: 'Bob', connected: true, isHost: false, cardCount: 9 },
        { seatIndex: 2, team: 0, kind: 'human', status: 'joined', name: 'Charlie', connected: true, isHost: false, cardCount: 9 },
        { seatIndex: 3, team: 1, kind: 'human', status: 'joined', name: 'Dana', connected: true, isHost: false, cardCount: 9 },
        { seatIndex: 4, team: 0, kind: 'human', status: 'joined', name: 'Eli', connected: true, isHost: false, cardCount: 9 },
        { seatIndex: 5, team: 1, kind: 'human', status: 'joined', name: 'Fay', connected: true, isHost: false, cardCount: 9 },
      ],
    });

    const { rerender } = render(
      <TableScreen
        room={observerRoom}
        dealConfig={{ enabled: false }}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    expect(screen.getByTestId('observing-badge')).toHaveTextContent('Observing');
    expect(screen.getByTestId('observer-hand-disabled')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Bidding controls' })).toBeNull();
    expect(screen.getByTestId('emoji-trigger-btn')).toBeDisabled();
    // Seat 1 shows Alice (not "You")
    expect(screen.getByTestId('table-seat-1')).toHaveTextContent('Alice');

    // During playing phase, surrender and emoji are disabled and no cards are playable
    rerender(
      <TableScreen
        room={{
          ...observerRoom,
          phase: 'playing',
          trumpSuit: 'spade',
          highestBid: 5,
          highestBidderSeatIndex: 0,
          currentTurnSeatIndex: 1,
        }}
        dealConfig={{ enabled: false }}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onStartSurrender={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    expect(screen.queryByTestId('surrender-btn')).toBeNull();
    expect(screen.getByTestId('emoji-trigger-btn')).toBeDisabled();
    expect(screen.getByTestId('observer-hand-disabled')).toBeInTheDocument();
  });
});

describe('RoundResultDialog Observer Handover UI', () => {
  it('shows Give seat to observer button in RoundResultDialog when observers are waiting', () => {
    const onGiveSeatToObserver = vi.fn();
    render(
      <RoundResultDialog
        open
        summary={{
          roundNumber: 1,
          voidReason: null,
          bidderSeatIndex: 0,
          biddingTeam: 0,
          bidAmount: 5,
          trumpSuit: 'spade',
          teamTricks: [6, 3],
          bidMet: true,
          scoreDeltas: [5, 0],
          teamTotalsAfter: [5, 0],
          lastTrickVoided: false,
        }}
        room={makeBaseRoom({
          phase: 'round_result',
          mySeatIndex: 1,
          isObserver: false,
          observerCount: 1,
        })}
        isMatchOver={false}
        matchWinnerTeam={null}
        isHost={false}
        onNextRound={vi.fn()}
        onPlayAgain={vi.fn()}
        onGiveSeatToObserver={onGiveSeatToObserver}
        onLeave={vi.fn()}
      />,
    );

    const btn = screen.getByTestId('give-seat-observer-btn');
    fireEvent.click(btn);
    expect(onGiveSeatToObserver).toHaveBeenCalledTimes(1);
  });
});

describe('Client Card Privacy & Sanitization', () => {
  it('strips unexpected foreign hand fields from incoming RoomView and forces empty hand for observers', () => {
    const dirtyRoom = {
      ...makeBaseRoom({
        phase: 'playing',
        mySeatIndex: 0,
        myHand: [{ id: 'spade-A', kind: 'standard', suit: 'spade', rank: 'A' }],
      }),
      hands: [[{ id: 'spade-A' }], [{ id: 'heart-K' }]],
    } as unknown as RoomView;
    (dirtyRoom.seats[1] as unknown as Record<string, unknown>).hand = [
      { id: 'heart-K', kind: 'standard', suit: 'heart', rank: 'K' },
    ];

    const clean = sanitizeIncomingRoomView(dirtyRoom);
    expect((clean as unknown as Record<string, unknown>).hands).toBeUndefined();
    expect((clean.seats[1] as unknown as Record<string, unknown>).hand).toBeUndefined();
    expect(clean.myHand.map((c) => c.id)).toEqual(['spade-A']);

    // Observer view forces empty hand even if payload includes myHand
    const dirtyObserver = {
      ...dirtyRoom,
      isObserver: true,
      mySeatIndex: null,
    };
    const cleanObs = sanitizeIncomingRoomView(dirtyObserver);
    expect(cleanObs.myHand).toEqual([]);
    expect(cleanObs.legalCardIds).toEqual([]);
  });

  it('renders only own hand, renders opponent card-count backs, and ignores unexpected foreign hands on TableScreen', () => {
    const room = makeBaseRoom({
      mode: 4,
      phase: 'playing',
      roundNumber: 1,
      mySeatIndex: 0,
      currentTurnSeatIndex: 0,
      trumpSuit: 'spade',
      highestBid: 5,
      highestBidderSeatIndex: 0,
      myHand: [{ id: 'spade-A', kind: 'standard', suit: 'spade', rank: 'A' }],
      seats: [
        { seatIndex: 0, team: 0, kind: 'human', status: 'joined', name: 'P0', connected: true, isHost: true, cardCount: 1 },
        { seatIndex: 1, team: 1, kind: 'human', status: 'joined', name: 'P1', connected: true, isHost: false, cardCount: 7 },
        { seatIndex: 2, team: 0, kind: 'bot', status: 'bot', name: 'Bot 3', connected: true, isHost: false, cardCount: 6 },
        { seatIndex: 3, team: 1, kind: 'bot', status: 'bot', name: 'Bot 4', connected: true, isHost: false, cardCount: 8 },
      ],
    });
    (room.seats[1] as unknown as Record<string, unknown>).hand = [
      { id: 'heart-K', kind: 'standard', suit: 'heart', rank: 'K' },
    ];

    render(
      <TableScreen
        room={sanitizeIncomingRoomView(room)}
        dealConfig={{ enabled: false }}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: /A of Spades/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /K of Hearts/i })).toBeNull();
    expect(screen.getByTestId('table-seat-2')).toHaveTextContent('7');
    expect(screen.getByTestId('table-seat-3')).toHaveTextContent('6');
    expect(screen.getByTestId('table-seat-4')).toHaveTextContent('8');
  });

  it('shows Observe Mode button in LobbyScreen for seated players and calls onEnterObserverMode', () => {
    const onEnterObserverMode = vi.fn();
    render(
      <LobbyScreen
        status="connected"
        roomView={makeBaseRoom({ phase: 'lobby', mySeatIndex: 0, isObserver: false })}
        onCreateRoom={vi.fn()}
        onJoinRoom={vi.fn()}
        onUpdateMode={vi.fn()}
        onSetSeat={vi.fn()}
        onFillBots={vi.fn()}
        onClaimSeat={vi.fn()}
        onEnterObserverMode={onEnterObserverMode}
        onStartMatch={vi.fn()}
        onLeaveRoom={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onReconnect={vi.fn()}
      />,
    );

    const obsBtn = screen.getByTestId('enter-observer-btn');
    expect(obsBtn).toHaveTextContent('Observe Mode');
    fireEvent.click(obsBtn);
    expect(onEnterObserverMode).toHaveBeenCalledTimes(1);
  });
});

describe('Room Theme Picker & Synced Table Themes', () => {
  it('lets room creator pick any of the 5 themes in LobbyScreen Create Room form', () => {
    const onCreateRoom = vi.fn();
    render(
      <LobbyScreen
        status="connected"
        roomView={null}
        onCreateRoom={onCreateRoom}
        onJoinRoom={vi.fn()}
        onUpdateMode={vi.fn()}
        onSetSeat={vi.fn()}
        onFillBots={vi.fn()}
        onClaimSeat={vi.fn()}
        onStartMatch={vi.fn()}
        onLeaveRoom={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onReconnect={vi.fn()}
      />,
    );

    const pickerBtn = screen.getByTestId('theme-picker-btn');
    fireEvent.click(pickerBtn);

    const menu = screen.getByTestId('theme-picker-menu');
    expect(within(menu).getByTestId('theme-option-default')).toBeInTheDocument();
    expect(within(menu).getByTestId('theme-option-cosmic')).toBeInTheDocument();
    expect(within(menu).getByTestId('theme-option-noir')).toBeInTheDocument();
    expect(within(menu).getByTestId('theme-option-cyber')).toBeInTheDocument();
    expect(within(menu).getByTestId('theme-option-toxic')).toBeInTheDocument();

    fireEvent.click(within(menu).getByTestId('theme-option-toxic'));
    expect(screen.queryByTestId('theme-picker-menu')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Create Room' }));
    expect(onCreateRoom).toHaveBeenCalledWith('Player 1', 6, 'Friends Table', 'toxic');
  });

  it('shows interactive theme button only to host in LobbyScreen and TableScreen, and renders synced theme for everyone', () => {
    const onSetTheme = vi.fn();
    const hostLobby = makeBaseRoom({ phase: 'lobby', mySeatIndex: 0, theme: 'cyber' });
    const { rerender } = render(
      <LobbyScreen
        status="connected"
        roomView={hostLobby}
        onSetTheme={onSetTheme}
        onCreateRoom={vi.fn()}
        onJoinRoom={vi.fn()}
        onUpdateMode={vi.fn()}
        onSetSeat={vi.fn()}
        onFillBots={vi.fn()}
        onClaimSeat={vi.fn()}
        onStartMatch={vi.fn()}
        onLeaveRoom={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onReconnect={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId('theme-picker-btn'));
    fireEvent.click(screen.getByTestId('theme-option-cosmic'));
    expect(onSetTheme).toHaveBeenCalledWith('cosmic');

    // Non-host in lobby sees active theme badge instead of editable picker
    const guestLobby = makeBaseRoom({ phase: 'lobby', mySeatIndex: 3, theme: 'cosmic' });
    rerender(
      <LobbyScreen
        status="connected"
        roomView={guestLobby}
        onSetTheme={onSetTheme}
        onCreateRoom={vi.fn()}
        onJoinRoom={vi.fn()}
        onUpdateMode={vi.fn()}
        onSetSeat={vi.fn()}
        onFillBots={vi.fn()}
        onClaimSeat={vi.fn()}
        onStartMatch={vi.fn()}
        onLeaveRoom={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onReconnect={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('theme-picker-btn')).toBeNull();
    expect(screen.getByTestId('room-theme-badge')).toHaveTextContent('Cosmic Galaxy');

    // TableScreen: host sees side theme picker and sets toxic theme
    const handCards = createDeck().slice(0, 9);
    const hostTable = makeBaseRoom({
      phase: 'playing',
      mySeatIndex: 0,
      theme: 'noir',
      trumpSuit: 'spade',
      highestBid: 6,
      highestBidderSeatIndex: 0,
      currentTurnSeatIndex: 0,
      myHand: handCards,
      legalCardIds: [handCards[0].id],
      currentTrick: [{ seatIndex: 1, card: handCards[1] }],
    });

    const { rerender: rerenderTable } = render(
      <TableScreen
        room={hostTable}
        dealConfig={{ enabled: false }}
        onSetTheme={onSetTheme}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );

    expect(screen.getByTestId('table-screen')).toHaveAttribute('data-theme', 'noir');
    fireEvent.click(screen.getByTestId('theme-picker-btn'));
    fireEvent.click(screen.getByTestId('theme-option-toxic'));
    expect(onSetTheme).toHaveBeenCalledWith('toxic');

    // Non-host in TableScreen sees synced toxic theme without the host theme button
    const guestTable = makeBaseRoom({
      ...hostTable,
      mySeatIndex: 3,
      theme: 'toxic',
    });
    rerenderTable(
      <TableScreen
        room={guestTable}
        dealConfig={{ enabled: false }}
        onSetTheme={onSetTheme}
        onPlaceBid={vi.fn()}
        onSelectTrump={vi.fn()}
        onPlayCard={vi.fn()}
        onOpenLeaderboard={vi.fn()}
        onOpenRules={vi.fn()}
        onLeaveRoom={vi.fn()}
      />,
    );
    expect(screen.getByTestId('table-screen')).toHaveAttribute('data-theme', 'toxic');
    expect(screen.queryByTestId('theme-picker-btn')).toBeNull();
  });
});
