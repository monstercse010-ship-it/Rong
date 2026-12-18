// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { RoomView, SeatInfo } from '@rong/shared';
import { LobbyScreen } from '../src/components/LobbyScreen';
import { TableScreen } from '../src/components/TableScreen';
import { RoundResultDialog } from '../src/components/Modals';
import { buildWebSocketUrl, getBackoffDelayMs } from '../src/hooks/useGameSocket';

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
  it('places my seat bottom-centre, opponents clockwise in oval slots, and alternates Team A (1,3,5) vs Team B (2,4,6)', () => {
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
      { id: 'lobby-seat-1', slot: 'oval-slot-bottom-center', team: 'Team A', cls: 'team-0' },
      { id: 'lobby-seat-2', slot: 'oval-slot-mid-left', team: 'Team B', cls: 'team-1' },
      { id: 'lobby-seat-3', slot: 'oval-slot-top-left', team: 'Team A', cls: 'team-0' },
      { id: 'lobby-seat-4', slot: 'oval-slot-top-center', team: 'Team B', cls: 'team-1' },
      { id: 'lobby-seat-5', slot: 'oval-slot-top-right', team: 'Team A', cls: 'team-0' },
      { id: 'lobby-seat-6', slot: 'oval-slot-mid-right', team: 'Team B', cls: 'team-1' },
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
  it('bidding controls only allow 5 to 9 above highest bid or Pass', () => {
    const onPlaceBid = vi.fn();
    const room = makeBaseRoom({
      phase: 'bidding',
      roundNumber: 1,
      currentTurnSeatIndex: 0,
      highestBid: 6,
      highestBidderSeatIndex: 2,
      turnDeadline: {
        seatIndex: 0,
        phase: 'bidding',
        expiresAtMs: Date.now() + 10_000,
        durationMs: 10_000,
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

    // 5 and 6 are disabled because highestBid is 6; 7, 8, 9 are enabled
    expect(screen.getByRole('button', { name: '5' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '6' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '7' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '8' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '9' })).not.toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '8' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bid 8' }));
    expect(onPlaceBid).toHaveBeenCalledWith(8);

    fireEvent.click(screen.getByRole('button', { name: 'Pass' }));
    expect(onPlaceBid).toHaveBeenCalledWith('skip');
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

    expect(screen.getByTestId('score-team-a')).toHaveTextContent('Team A: 12 (3t)');
    expect(screen.getByTestId('score-team-b')).toHaveTextContent('Team B: -5 (2t)');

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
    expect(dialog).toHaveTextContent('11 / 21');
  });

  it('shows match result at +21 and at -21 with correct winner and Play again button', () => {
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
          teamTotalsAfter: [21, 5],
          lastTrickVoided: false,
        }}
      />,
    );

    expect(screen.getByRole('dialog')).toHaveTextContent('Match Over — Team A Wins!');
    fireEvent.click(screen.getByRole('button', { name: 'Play again' }));
    expect(onPlayAgain).toHaveBeenCalledTimes(1);

    // -21 case: Team A drops to -21 -> Team B wins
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
          teamTotalsAfter: [-21, 10],
          lastTrickVoided: false,
        }}
      />,
    );
    expect(screen.getByRole('dialog')).toHaveTextContent('Match Over — Team B Wins!');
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
  });
});
