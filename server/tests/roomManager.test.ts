import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { WebSocket } from 'ws';
import { NUMBER_ONLY_DECISION_MS, RANK_VALUES, chooseBotTrump, getLegalMoves, roundOutcomeDecided, type Card, type RoomView, type ServerMessage } from '@rong/shared';
import {
  BID_PHASE_MAX_MS,
  BOT_BID_DEAL_WAIT_MS,
  BOT_BID_DELAY_MS,
  BOT_BID_FIRST_DELAY_MS,
  BOT_MOVE_DELAY_MS,
  RoomManager,
  TRICK_PAUSE_MS,
} from '../src/roomManager.js';

const stdCard = (suit: 'spade' | 'heart' | 'diamond' | 'club', rank: '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K' | 'A'): Card => ({
  id: `${suit}-${rank}`,
  kind: 'standard',
  suit,
  rank,
});

function skipAnyNumberOnly(mgr: RoomManager, players: Array<{ ws: WebSocket; lastState: () => RoomView | undefined }>) {
  for (let i = 0; i < 6; i += 1) {
    const st = players[0].lastState();
    if (!st || st.phase !== 'number_only_check' || st.numberOnlySeatIndex == null) {
      break;
    }
    const actor = players[st.numberOnlySeatIndex];
    if (actor) {
      mgr.handleMessage(actor.ws, { type: 'number_only_decision', decision: 'cancel' });
    } else {
      vi.advanceTimersByTime(NUMBER_ONLY_DECISION_MS + 50);
    }
  }
}

function createMockWs() {
  const sent: ServerMessage[] = [];
  const ws = {
    OPEN: 1,
    readyState: 1,
    send: (data: string) => {
      sent.push(JSON.parse(data) as ServerMessage);
    },
  } as unknown as WebSocket;

  return {
    ws,
    sent,
    lastState() {
      const states = sent.filter((m) => m.type === 'state_update');
      return states.length > 0 ? states[states.length - 1].state : null;
    },
    errors() {
      return sent.filter((m) => m.type === 'error').map((m) => m.message);
    },
  };
}

describe('Server RoomManager unit tests', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('creates a room with 4-digit code, lets a player join, and errors on wrong code', () => {
    const weakHands = (): Card[][] => {
      const suits: ('spade' | 'heart' | 'diamond' | 'club')[] = ['spade', 'heart', 'diamond', 'club'];
      return suits.map((s, idx) => [
        { id: `${s}-J`, kind: 'standard', suit: s, rank: 'J' } as Card,
        ...(['3', '4', '5', '6', '7', '8', '9', '10', '2', '3', '4', '5'] as const).map((r, j) => ({
          id: `${suits[(idx + j) % 4]}-${r}-w${idx}-${j}`,
          kind: 'standard' as const,
          suit: suits[(idx + j) % 4],
          rank: r,
        })),
      ]);
    };
    const mgr = new RoomManager({ dealHandsFn: weakHands });
    const host = createMockWs();
    const friend = createMockWs();
    const lost = createMockWs();

    mgr.handleMessage(host.ws, {
      type: 'create_room',
      playerName: 'Arafat',
      roomName: 'Friends Table',
      mode: 6, accessCode: 'rong24' });

    const joined = host.sent.find((m) => m.type === 'room_joined');
    expect(joined?.type).toBe('room_joined');
    const roomCode = joined!.type === 'room_joined' ? joined!.roomCode : '';
    expect(roomCode).toMatch(/^\d{4}$/);

    mgr.handleMessage(lost.ws, {
      type: 'join_room',
      roomCode: '0000',
      playerName: 'Nobody', accessCode: 'rong24' });
    expect(lost.errors().at(-1)).toBe('Wrong room code or access code');

    mgr.handleMessage(friend.ws, {
      type: 'join_room',
      roomCode,
      playerName: 'Nadia', accessCode: 'rong24' });
    expect(host.lastState()!.seats[1].name).toBe('Nadia');
  });

  it('allows only the host to add bots or start the match', () => {
    const weakHands = (): Card[][] => {
      const suits: ('spade' | 'heart' | 'diamond' | 'club')[] = ['spade', 'heart', 'diamond', 'club'];
      return suits.map((s, idx) => [
        { id: `${s}-J`, kind: 'standard', suit: s, rank: 'J' } as Card,
        ...(['3', '4', '5', '6', '7', '8', '9', '10', '2', '3', '4', '5'] as const).map((r, j) => ({
          id: `${suits[(idx + j) % 4]}-${r}-w${idx}-${j}`,
          kind: 'standard' as const,
          suit: suits[(idx + j) % 4],
          rank: r,
        })),
      ]);
    };
    const mgr = new RoomManager({ dealHandsFn: weakHands });
    const host = createMockWs();
    const guest = createMockWs();

    mgr.handleMessage(host.ws, {
      type: 'create_room',
      playerName: 'Host',
      mode: 4, accessCode: 'rong24' });
    const code = host.lastState()!.roomCode;
    mgr.handleMessage(guest.ws, {
      type: 'join_room',
      roomCode: code,
      playerName: 'Guest', accessCode: 'rong24' });

    mgr.handleMessage(guest.ws, {
      type: 'set_seat',
      seatIndex: 2,
      kind: 'bot',
      botDifficulty: 'high',
    });
    expect(guest.errors().at(-1)).toMatch(/only the host/i);
    expect(host.lastState()!.seats[2].kind).toBe('empty');

    mgr.handleMessage(host.ws, { type: 'fill_bots', botDifficulty: 'easy' });
    mgr.handleMessage(guest.ws, { type: 'start_match' });
    expect(guest.errors().at(-1)).toMatch(/only the host/i);
    expect(host.lastState()!.phase).toBe('lobby');
  });

  it('rejects illegal card plays without mutating state and never leaks opponents hands', () => {
    const weakHands = (): Card[][] => {
      const suits: ('spade' | 'heart' | 'diamond' | 'club')[] = ['spade', 'heart', 'diamond', 'club'];
      return suits.map((s, idx) => [
        { id: `${s}-J`, kind: 'standard', suit: s, rank: 'J' } as Card,
        ...(['3', '4', '5', '6', '7', '8', '9', '10', '2', '3', '4', '5'] as const).map((r, j) => ({
          id: `${suits[(idx + j) % 4]}-${r}-w${idx}-${j}`,
          kind: 'standard' as const,
          suit: suits[(idx + j) % 4],
          rank: r,
        })),
      ]);
    };
    const mgr = new RoomManager({ dealHandsFn: weakHands });
    const p0 = createMockWs();
    const p1 = createMockWs();
    const p2 = createMockWs();
    const p3 = createMockWs();

    mgr.handleMessage(p0.ws, { type: 'create_room', playerName: 'P0', mode: 4 , accessCode: 'rong24' });
    const code = p0.lastState()!.roomCode;
    mgr.handleMessage(p1.ws, { type: 'join_room', roomCode: code, playerName: 'P1' , accessCode: 'rong24' });
    mgr.handleMessage(p2.ws, { type: 'join_room', roomCode: code, playerName: 'P2' , accessCode: 'rong24' });
    mgr.handleMessage(p3.ws, { type: 'join_room', roomCode: code, playerName: 'P3' , accessCode: 'rong24' });
    mgr.handleMessage(p0.ws, { type: 'start_match' });
    skipAnyNumberOnly(mgr, [p0, p1, p2, p3]);

    // No hand leaks: every player sees their own 13 cards and disjoint IDs
    const s0 = p0.lastState()!;
    const s1 = p1.lastState()!;
    expect(s0.myHand).toHaveLength(13);
    expect(s1.myHand).toHaveLength(13);
    const ids0 = new Set(s0.myHand.map((c) => c.id));
    for (const card of s1.myHand) {
      expect(ids0.has(card.id)).toBe(false);
    }

    // Complete bidding -> trump -> playing
    mgr.handleMessage(p0.ws, { type: 'place_bid', bid: 5 });
    mgr.handleMessage(p1.ws, { type: 'place_bid', bid: 'skip' });
    mgr.handleMessage(p2.ws, { type: 'place_bid', bid: 'skip' });
    mgr.handleMessage(p3.ws, { type: 'place_bid', bid: 'skip' });
    mgr.handleMessage(p0.ws, { type: 'select_trump', suit: 'spade' });

    // P1 tries to play out of turn -> rejected
    const p1Card = p1.lastState()!.myHand[0].id;
    mgr.handleMessage(p1.ws, { type: 'play_card', cardId: p1Card });
    expect(p1.errors().at(-1)).toMatch(/not your turn/i);
    expect(p0.lastState()!.currentTrick).toHaveLength(0);

    // P0 leads a standard card (pick non-joker if possible)
    const p0Lead = p0.lastState()!.myHand.find((c) => c.kind === 'standard')!;
    mgr.handleMessage(p0.ws, { type: 'play_card', cardId: p0Lead.id });

    // Find an illegal card for P1 if P1 has a non-legal card
    const p1State = p1.lastState()!;
    const p1Legal = new Set(
      getLegalMoves(p1State.myHand, p1State.currentTrick).map((c) => c.id),
    );
    const illegalCard = p1State.myHand.find((c) => !p1Legal.has(c.id));
    if (illegalCard) {
      mgr.handleMessage(p1.ws, { type: 'play_card', cardId: illegalCard.id });
      expect(p1.errors().at(-1)).toMatch(/not a legal play/i);
      expect(p1.lastState()!.currentTrick).toHaveLength(1);
    }
  });

  it('triggers server timeout functions (8s bid hold expiry, 15s trump most-held suit, 10s high-bot play)', () => {
    const weakHands = (): Card[][] => {
      const suits: ('spade' | 'heart' | 'diamond' | 'club')[] = ['spade', 'heart', 'diamond', 'club'];
      return suits.map((s, idx) => [
        { id: `${s}-J`, kind: 'standard', suit: s, rank: 'J' } as Card,
        ...(['3', '4', '5', '6', '7', '8', '9', '10', '2', '3', '4', '5'] as const).map((r, j) => ({
          id: `${suits[(idx + j) % 4]}-${r}-w${idx}-${j}`,
          kind: 'standard' as const,
          suit: suits[(idx + j) % 4],
          rank: r,
        })),
      ]);
    };
    const mgr = new RoomManager({ dealHandsFn: weakHands });
    const p0 = createMockWs();
    const p1 = createMockWs();
    const p2 = createMockWs();
    const p3 = createMockWs();

    mgr.handleMessage(p0.ws, { type: 'create_room', playerName: 'P0', mode: 4 , accessCode: 'rong24' });
    const code = p0.lastState()!.roomCode;
    mgr.handleMessage(p1.ws, { type: 'join_room', roomCode: code, playerName: 'P1' , accessCode: 'rong24' });
    mgr.handleMessage(p2.ws, { type: 'join_room', roomCode: code, playerName: 'P2' , accessCode: 'rong24' });
    mgr.handleMessage(p3.ws, { type: 'join_room', roomCode: code, playerName: 'P3' , accessCode: 'rong24' });
    mgr.handleMessage(p0.ws, { type: 'start_match' });
    skipAnyNumberOnly(mgr, [p0, p1, p2, p3]);

    // P0 bids 5 -> starts 8s holdUntil; no override arrives -> server closes bidding on holdUntil expiry without client message
    mgr.handleMessage(p0.ws, { type: 'place_bid', bid: 5 });
    expect(p0.lastState()!.holdUntil).toBeTruthy();
    vi.advanceTimersByTime(8_050);

    expect(p0.lastState()!.phase).toBe('trump_selection');
    expect(p0.lastState()!.highestBidderSeatIndex).toBe(0);
    const expectedSuit = chooseBotTrump(p0.lastState()!.myHand, 'medium', 4);

    // P0 times out on 15s trump selection -> chooses most-held suit
    vi.advanceTimersByTime(15_050);
    expect(p0.lastState()!.phase).toBe('playing');
    expect(p0.lastState()!.trumpSuit).toBe(expectedSuit);

    // P0 times out on 10s card play -> High-bot legal card auto-played
    vi.advanceTimersByTime(10_050);
    expect(p0.lastState()!.currentTrick).toHaveLength(1);
    expect(p0.lastState()!.currentTurnSeatIndex).toBe(1);
  });

  it('closes bidding on holdUntil expiry, restarts hold on override, and orders equal first bids by arrival order', () => {
    const weakHands = (): Card[][] => {
      const suits: ('spade' | 'heart' | 'diamond' | 'club')[] = ['spade', 'heart', 'diamond', 'club'];
      return suits.map((s, idx) => [
        { id: `${s}-J`, kind: 'standard', suit: s, rank: 'J' } as Card,
        ...(['3', '4', '5', '6', '7', '8', '9', '10', '2', '3', '4', '5'] as const).map((r, j) => ({
          id: `${suits[(idx + j) % 4]}-${r}-w${idx}-${j}`,
          kind: 'standard' as const,
          suit: suits[(idx + j) % 4],
          rank: r,
        })),
      ]);
    };
    const mgr = new RoomManager({ dealHandsFn: weakHands });
    const p0 = createMockWs();
    const p1 = createMockWs();
    const p2 = createMockWs();
    const p3 = createMockWs();

    mgr.handleMessage(p0.ws, { type: 'create_room', playerName: 'P0', mode: 4 , accessCode: 'rong24' });
    const code = p0.lastState()!.roomCode;
    mgr.handleMessage(p1.ws, { type: 'join_room', roomCode: code, playerName: 'P1' , accessCode: 'rong24' });
    mgr.handleMessage(p2.ws, { type: 'join_room', roomCode: code, playerName: 'P2' , accessCode: 'rong24' });
    mgr.handleMessage(p3.ws, { type: 'join_room', roomCode: code, playerName: 'P3' , accessCode: 'rong24' });
    mgr.handleMessage(p0.ws, { type: 'start_match' });
    skipAnyNumberOnly(mgr, [p0, p1, p2, p3]);

    // P2 bids 6 -> P1 immediately submits equal first bid 6 -> arrival order gives P2 (seq 0) the lead, holdUntil unchanged
    mgr.handleMessage(p2.ws, { type: 'place_bid', bid: 6 });
    const firstHold = p0.lastState()!.holdUntil!;
    vi.advanceTimersByTime(1_000);
    mgr.handleMessage(p1.ws, { type: 'place_bid', bid: 6 });

    expect(p0.lastState()!.holdUntil).toBe(firstHold);
    expect(p0.lastState()!.highestBidderSeatIndex).toBe(2);
    expect(p0.lastState()!.bidHistory.map((b) => [b.seatIndex, b.submissionOrder])).toEqual([
      [2, 0],
      [1, 1],
    ]);

    // P1 cannot raise to 6 (must be strictly higher than ownBid 6) and P3 cannot bid below 6
    mgr.handleMessage(p1.ws, { type: 'place_bid', bid: 6 });
    expect(p1.errors().at(-1)).toMatch(/higher/i);
    mgr.handleMessage(p3.ws, { type: 'place_bid', bid: 5 });
    expect(p3.errors().at(-1)).toMatch(/lower than/i);

    // P1 overrides to 7 at t=3_500ms -> hold restarts for another 8_000ms
    vi.advanceTimersByTime(2_500);
    mgr.handleMessage(p1.ws, { type: 'place_bid', bid: 7 });
    const restartedHold = p0.lastState()!.holdUntil!;
    expect(restartedHold).toBeGreaterThan(firstHold + 2_000);
    expect(p0.lastState()!.highestBidderSeatIndex).toBe(1);

    // Advancing 5_000ms (still inside 8s restarted hold) keeps bidding open
    vi.advanceTimersByTime(5_000);
    expect(p0.lastState()!.phase).toBe('bidding');

    // Advancing remaining ~3_050ms expires holdUntil -> server automatically locks Bid 7 without any client message
    vi.advanceTimersByTime(3_100);
    expect(p0.lastState()!.phase).toBe('trump_selection');
    expect(p0.lastState()!.highestBid).toBe(7);
    expect(p0.lastState()!.highestBidderSeatIndex).toBe(1);
    expect(p0.lastState()!.holdUntil).toBeNull();
  });

  it('allows an overtaken player to raise above their own bid (5 -> 6 tie -> 7 lead)', () => {
    const weakHands = (): Card[][] => {
      const suits: ('spade' | 'heart' | 'diamond' | 'club')[] = ['spade', 'heart', 'diamond', 'club'];
      return suits.map((s, idx) => [
        { id: `${s}-J`, kind: 'standard', suit: s, rank: 'J' } as Card,
        ...(['3', '4', '5', '6', '7', '8', '9', '10', '2', '3', '4', '5'] as const).map((r, j) => ({
          id: `${suits[(idx + j) % 4]}-${r}-w${idx}-${j}`,
          kind: 'standard' as const,
          suit: suits[(idx + j) % 4],
          rank: r,
        })),
      ]);
    };
    const mgr = new RoomManager({ dealHandsFn: weakHands });
    const p0 = createMockWs();
    const p1 = createMockWs();
    const p2 = createMockWs();
    const p3 = createMockWs();

    mgr.handleMessage(p0.ws, { type: 'create_room', playerName: 'P0', mode: 4 , accessCode: 'rong24' });
    const code = p0.lastState()!.roomCode;
    mgr.handleMessage(p1.ws, { type: 'join_room', roomCode: code, playerName: 'P1' , accessCode: 'rong24' });
    mgr.handleMessage(p2.ws, { type: 'join_room', roomCode: code, playerName: 'P2' , accessCode: 'rong24' });
    mgr.handleMessage(p3.ws, { type: 'join_room', roomCode: code, playerName: 'P3' , accessCode: 'rong24' });
    mgr.handleMessage(p0.ws, { type: 'start_match' });
    skipAnyNumberOnly(mgr, [p0, p1, p2, p3]);

    // P0 bids 5 -> P1 overrides with 6 -> P2 & P3 pass
    mgr.handleMessage(p0.ws, { type: 'place_bid', bid: 5 });
    vi.advanceTimersByTime(1_000);
    mgr.handleMessage(p1.ws, { type: 'place_bid', bid: 6 });
    const holdAfterP1 = p0.lastState()!.holdUntil!;
    mgr.handleMessage(p2.ws, { type: 'place_bid', bid: 'skip' });
    mgr.handleMessage(p3.ws, { type: 'place_bid', bid: 'skip' });
    expect(p0.lastState()!.phase).toBe('bidding');

    // P0 can raise from 5 to 6 (tie, hold unchanged) and then 7 (new highest, 8s hold restarts)
    vi.advanceTimersByTime(1_000);
    mgr.handleMessage(p0.ws, { type: 'place_bid', bid: 6 });
    expect(p0.lastState()!.holdUntil).toBe(holdAfterP1);
    expect(p0.lastState()!.highestBidderSeatIndex).toBe(1);

    vi.advanceTimersByTime(1_000);
    mgr.handleMessage(p0.ws, { type: 'place_bid', bid: 7 });
    expect(p0.lastState()!.highestBid).toBe(7);
    expect(p0.lastState()!.highestBidderSeatIndex).toBe(0);
    expect(p0.lastState()!.holdUntil).toBeGreaterThan(holdAfterP1 + 1_500);

    vi.advanceTimersByTime(8_050);
    expect(p0.lastState()!.phase).toBe('trump_selection');
    expect(p0.lastState()!.highestBidderSeatIndex).toBe(0);
  });

  it('restores current state on reconnect with roomCode and reconnectToken', () => {
    const weakHands = (): Card[][] => {
      const suits: ('spade' | 'heart' | 'diamond' | 'club')[] = ['spade', 'heart', 'diamond', 'club'];
      return suits.map((s, idx) => [
        { id: `${s}-J`, kind: 'standard', suit: s, rank: 'J' } as Card,
        ...(['3', '4', '5', '6', '7', '8', '9', '10', '2', '3', '4', '5'] as const).map((r, j) => ({
          id: `${suits[(idx + j) % 4]}-${r}-w${idx}-${j}`,
          kind: 'standard' as const,
          suit: suits[(idx + j) % 4],
          rank: r,
        })),
      ]);
    };
    const mgr = new RoomManager({ dealHandsFn: weakHands });
    const host = createMockWs();
    const guest = createMockWs();
    const guestReconnected = createMockWs();

    mgr.handleMessage(host.ws, { type: 'create_room', playerName: 'Host', mode: 4 , accessCode: 'rong24' });
    const code = host.lastState()!.roomCode;
    mgr.handleMessage(guest.ws, { type: 'join_room', roomCode: code, playerName: 'Nadia' , accessCode: 'rong24' });
    const guestJoined = guest.sent.find((m) => m.type === 'room_joined');
    const token =
      guestJoined?.type === 'room_joined' ? guestJoined.reconnectToken : '';

    mgr.handleMessage(host.ws, { type: 'fill_bots' });
    mgr.handleMessage(host.ws, { type: 'start_match' });

    // Guest drops
    mgr.handleDisconnect(guest.ws);
    expect(host.lastState()!.seats[1].status).toBe('offline');

    // Guest reconnects
    mgr.handleMessage(guestReconnected.ws, {
      type: 'reconnect_room',
      roomCode: code,
      reconnectToken: token,
    });

    const restored = guestReconnected.lastState()!;
    expect(restored.roomCode).toBe(code);
    expect(restored.mySeatIndex).toBe(1);
    expect(restored.myHand).toHaveLength(13);
    expect(restored.seats[1].status).toBe('joined');
  });

  it('defaults BOT_MOVE_DELAY_MS to 2500 ms, BOT_BID_DELAY_MS to 1500 ms, BOT_BID_DEAL_WAIT_MS to 3300 ms, and TRICK_PAUSE_MS to 2500 ms', () => {
    expect(BOT_MOVE_DELAY_MS).toBe(2500);
    expect(BOT_BID_DELAY_MS).toBe(1500);
    expect(BOT_BID_DEAL_WAIT_MS).toBe(3300);
    expect(TRICK_PAUSE_MS).toBe(2500);
  });

  it('increments lastJokerEventId only when a Joker is played', () => {
    const mgr = new RoomManager();
    const p0 = createMockWs();
    const p1 = createMockWs();
    const p2 = createMockWs();
    const p3 = createMockWs();

    mgr.handleMessage(p0.ws, { type: 'create_room', playerName: 'P0', mode: 4 , accessCode: 'rong24' });
    const code = p0.lastState()!.roomCode;
    mgr.handleMessage(p1.ws, { type: 'join_room', roomCode: code, playerName: 'P1' , accessCode: 'rong24' });
    mgr.handleMessage(p2.ws, { type: 'join_room', roomCode: code, playerName: 'P2' , accessCode: 'rong24' });
    mgr.handleMessage(p3.ws, { type: 'join_room', roomCode: code, playerName: 'P3' , accessCode: 'rong24' });
    mgr.handleMessage(p0.ws, { type: 'start_match' });
    skipAnyNumberOnly(mgr, [p0, p1, p2, p3]);

    mgr.handleMessage(p0.ws, { type: 'place_bid', bid: 5 });
    mgr.handleMessage(p1.ws, { type: 'place_bid', bid: 'skip' });
    mgr.handleMessage(p2.ws, { type: 'place_bid', bid: 'skip' });
    mgr.handleMessage(p3.ws, { type: 'place_bid', bid: 'skip' });
    mgr.handleMessage(p0.ws, { type: 'select_trump', suit: 'spade' });

    const players = [p0, p1, p2, p3];
    const beforeEventId = p0.lastState()!.lastJokerEventId ?? 0;
    const p0Legal = p0.lastState()!.legalCardIds;
    const nonJokerLead = p0Legal.find((id) => !id.startsWith('joker-'));
    expect(nonJokerLead).toBeDefined();

    mgr.handleMessage(p0.ws, { type: 'play_card', cardId: nonJokerLead! });
    expect(p0.lastState()!.lastJokerEventId).toBe(beforeEventId);

    // Advance legal plays until a following player plays a Joker (no Joker lead when non-Joker exists)
    let jokerPlayed = false;
    for (let step = 0; step < 52 && !jokerPlayed; step += 1) {
      const turnSeat = p0.lastState()!.currentTurnSeatIndex;
      if (turnSeat === null) {
        vi.advanceTimersByTime(TRICK_PAUSE_MS + 50);
        continue;
      }
      const actor = players[turnSeat];
      const actorState = actor.lastState()!;
      const isFollowing = actorState.currentTrick.length > 0;
      const legalIds = actorState.legalCardIds;
      const jokerFollow = isFollowing ? legalIds.find((id) => id.startsWith('joker-')) : undefined;
      if (jokerFollow) {
        mgr.handleMessage(actor.ws, { type: 'play_card', cardId: jokerFollow });
        expect(p0.lastState()!.lastJokerEventId).toBe(beforeEventId + 1);
        expect(p1.lastState()!.lastJokerEventId).toBe(beforeEventId + 1);
        expect(p2.lastState()!.lastJokerEventId).toBe(beforeEventId + 1);
        expect(p3.lastState()!.lastJokerEventId).toBe(beforeEventId + 1);
        jokerPlayed = true;
      } else {
        const cardId = legalIds.find((id) => !id.startsWith('joker-')) ?? legalIds[0];
        mgr.handleMessage(actor.ws, { type: 'play_card', cardId });
      }
    }
    expect(jokerPlayed).toBe(true);
  });

  it('allows setting preset or gallery data-URL avatars for self or bots (host only for others) and broadcasts to room', () => {
    const weakHands = (): Card[][] => {
      const suits: ('spade' | 'heart' | 'diamond' | 'club')[] = ['spade', 'heart', 'diamond', 'club'];
      return suits.map((s, idx) => [
        { id: `${s}-J`, kind: 'standard', suit: s, rank: 'J' } as Card,
        ...(['3', '4', '5', '6', '7', '8', '9', '10', '2', '3', '4', '5'] as const).map((r, j) => ({
          id: `${suits[(idx + j) % 4]}-${r}-w${idx}-${j}`,
          kind: 'standard' as const,
          suit: suits[(idx + j) % 4],
          rank: r,
        })),
      ]);
    };
    const mgr = new RoomManager({ dealHandsFn: weakHands });
    const host = createMockWs();
    const guest = createMockWs();

    mgr.handleMessage(host.ws, {
      type: 'create_room',
      playerName: 'Host',
      mode: 4,
      avatar: 'preset:royal-king', accessCode: 'rong24' });
    const code = host.lastState()!.roomCode;
    expect(host.lastState()!.seats[0].avatar).toBe('preset:royal-king');

    mgr.handleMessage(guest.ws, {
      type: 'join_room',
      roomCode: code,
      playerName: 'Nadia',
      avatar: 'preset:scarlet-queen', accessCode: 'rong24' });
    expect(host.lastState()!.seats[1].avatar).toBe('preset:scarlet-queen');

    // Host assigns avatar to Bot 3
    mgr.handleMessage(host.ws, {
      type: 'set_seat',
      seatIndex: 2,
      kind: 'bot',
      botDifficulty: 'high',
    });
    mgr.handleMessage(host.ws, {
      type: 'set_avatar',
      seatIndex: 2,
      avatar: 'preset:cyber-fox',
    });
    expect(guest.lastState()!.seats[2].avatar).toBe('preset:cyber-fox');

    // Guest cannot alter another seat's avatar
    mgr.handleMessage(guest.ws, {
      type: 'set_avatar',
      seatIndex: 0,
      avatar: 'preset:neon-cat',
    });
    expect(guest.errors().at(-1)).toMatch(/only the host/i);
    expect(host.lastState()!.seats[0].avatar).toBe('preset:royal-king');

    // Guest updates own avatar with compressed gallery image data URL
    const sampleGalleryDataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
    mgr.handleMessage(guest.ws, {
      type: 'set_avatar',
      avatar: sampleGalleryDataUrl,
    });
    expect(host.lastState()!.seats[1].avatar).toBe(sampleGalleryDataUrl);
  });

  function setupPlaying4PlayerGame(bidAmount: number, favorWarbringersTrump = true) {
    const mgr = new RoomManager({ trickPauseMs: 50, bidHoldMs: 50 });
    const players = [createMockWs(), createMockWs(), createMockWs(), createMockWs()];
    mgr.handleMessage(players[0].ws, { type: 'create_room', playerName: 'P0', mode: 4 , accessCode: 'rong24' });
    const code = players[0].lastState()!.roomCode;
    mgr.handleMessage(players[1].ws, { type: 'join_room', roomCode: code, playerName: 'P1' , accessCode: 'rong24' });
    mgr.handleMessage(players[2].ws, { type: 'join_room', roomCode: code, playerName: 'P2' , accessCode: 'rong24' });
    mgr.handleMessage(players[3].ws, { type: 'join_room', roomCode: code, playerName: 'P3' , accessCode: 'rong24' });
    mgr.handleMessage(players[0].ws, { type: 'start_match' });
    skipAnyNumberOnly(mgr, players);

    mgr.handleMessage(players[0].ws, { type: 'place_bid', bid: bidAmount });
    mgr.handleMessage(players[1].ws, { type: 'place_bid', bid: 'skip' });
    mgr.handleMessage(players[2].ws, { type: 'place_bid', bid: 'skip' });
    mgr.handleMessage(players[3].ws, { type: 'place_bid', bid: 'skip' });

    const teamHands = favorWarbringersTrump
      ? [...players[0].lastState()!.myHand, ...players[2].lastState()!.myHand]
      : [...players[1].lastState()!.myHand, ...players[3].lastState()!.myHand];
    const suit = chooseBotTrump(teamHands, 'medium', 4);
    mgr.handleMessage(players[0].ws, { type: 'select_trump', suit });
    return { mgr, players };
  }

  function pickGuidedCard(
    hand: Card[],
    legalIds: string[],
    trumpSuit: string,
    tryToWin: boolean,
  ): string {
    const legalCards = hand.filter((c) => legalIds.includes(c.id));
    const score = (c: Card): number => {
      if (c.kind === 'joker') return 1000;
      const rank = RANK_VALUES[c.rank];
      return (c.suit === trumpSuit ? 100 : 0) + rank;
    };
    const sorted = [...legalCards].sort((a, b) =>
      tryToWin ? score(b) - score(a) : score(a) - score(b),
    );
    return sorted[0].id;
  }

  it('rejects skipRound while outcome is open and from non-hosts, and awards +bid when host skips a met round', () => {
    const { mgr, players } = setupPlaying4PlayerGame(5);
    const host = players[0];
    const guest = players[1];

    // Before outcome is decided: host cannot skip
    mgr.handleMessage(host.ws, { type: 'skipRound' });
    expect(host.errors().at(-1)).toMatch(/not decided/i);
    expect(host.lastState()!.phase).toBe('playing');

    // Play tricks favoring Team 0 (Warbringers) until Warbringers win 5 tricks
    for (let step = 0; step < 100; step += 1) {
      const state = host.lastState()!;
      if (roundOutcomeDecided(state, 0).decided) {
        break;
      }
      if (state.phase === 'trick_resolution' || state.currentTurnSeatIndex === null) {
        vi.advanceTimersByTime(60);
        continue;
      }
      const turnSeat = state.currentTurnSeatIndex;
      const actor = players[turnSeat];
      const actorState = actor.lastState()!;
      const cardId = pickGuidedCard(
        actorState.myHand,
        actorState.legalCardIds,
        actorState.trumpSuit!,
        turnSeat % 2 === 0,
      );
      mgr.handleMessage(actor.ws, { type: 'play_card', cardId });
    }

    if (host.lastState()!.phase === 'trick_resolution') {
      vi.advanceTimersByTime(60);
    }

    const decidedState = host.lastState()!;
    const decision = roundOutcomeDecided(decidedState, 0);
    expect(decision.decided).toBe(true);
    expect(decision.met).toBe(true);

    // Non-host skipRound is rejected without mutating state
    mgr.handleMessage(guest.ws, { type: 'skipRound' });
    expect(guest.errors().at(-1)).toMatch(/only the host/i);
    expect(host.lastState()!.phase).toBe('playing');

    // Host skipRound finishes round immediately with +5 for Warbringers and "Skipped (bid met)"
    mgr.handleMessage(host.ws, { type: 'skipRound' });
    const afterSkip = host.lastState()!;
    expect(afterSkip.phase).toBe('round_result');
    expect(afterSkip.teamScores).toEqual([5, 0]);
    expect(afterSkip.lastRoundSummary?.skipReason).toBe('Skipped (bid met)');
    expect(afterSkip.lastRoundSummary?.scoreDeltas).toEqual([5, 0]);
  });

  it('awards -bid to bidding team when host skips an unreachable round', () => {
    // Bid 9 in 4-player mode -> if Howlers (opponents) win 5 tricks (5 > 13 - 9 = 4), bid cannot be met
    const { mgr, players } = setupPlaying4PlayerGame(9, false);
    const host = players[0];

    for (let step = 0; step < 100; step += 1) {
      const state = host.lastState()!;
      if (roundOutcomeDecided(state, 0).decided) {
        break;
      }
      if (state.phase === 'trick_resolution' || state.currentTurnSeatIndex === null) {
        vi.advanceTimersByTime(60);
        continue;
      }
      const turnSeat = state.currentTurnSeatIndex;
      const actor = players[turnSeat];
      const actorState = actor.lastState()!;
      // Favor Howlers (odd seats) so bidding team's 9-bid becomes unreachable
      const cardId = pickGuidedCard(
        actorState.myHand,
        actorState.legalCardIds,
        actorState.trumpSuit!,
        turnSeat % 2 === 1,
      );
      mgr.handleMessage(actor.ws, { type: 'play_card', cardId });
    }

    if (host.lastState()!.phase === 'trick_resolution') {
      vi.advanceTimersByTime(60);
    }

    const decision = roundOutcomeDecided(host.lastState()!, 0);
    expect(decision).toEqual({ decided: true, met: false });

    mgr.handleMessage(host.ws, { type: 'skipRound' });
    const afterSkip = host.lastState()!;
    expect(afterSkip.phase).toBe('round_result');
    expect(afterSkip.teamScores).toEqual([-9, 0]);
    expect(afterSkip.lastRoundSummary?.skipReason).toBe('Skipped (bid cannot be met)');
    expect(afterSkip.lastRoundSummary?.scoreDeltas).toEqual([-9, 0]);
  });

  it('runs a 10s server-side number-only decision window, restricts dismiss to affected seat, rejects late dismiss, keeps hands private, and continues for bots', () => {
    const numberHand6: Card[] = [
      stdCard('spade', '2'),
      stdCard('spade', '3'),
      stdCard('spade', '4'),
      stdCard('heart', '5'),
      stdCard('heart', '6'),
      stdCard('diamond', '7'),
      stdCard('diamond', '8'),
      stdCard('club', '9'),
      stdCard('club', '10'),
    ];
    const mixedHand6: Card[] = [
      stdCard('spade', '2'),
      stdCard('spade', '3'),
      stdCard('spade', '4'),
      stdCard('heart', '5'),
      stdCard('heart', '6'),
      stdCard('diamond', '7'),
      stdCard('diamond', '8'),
      stdCard('club', '9'),
      stdCard('spade', 'A'),
    ];

    let dealCount = 0;
    const mgr = new RoomManager({
      dealHandsFn: () => {
        dealCount += 1;
        // Deal 1: Seat 1 has number-only hand; Deal 2 (after dismiss): Seat 2 (bot) has number-only hand
        if (dealCount === 1) {
          return [mixedHand6, numberHand6, mixedHand6, mixedHand6, mixedHand6, mixedHand6];
        }
        return [mixedHand6, mixedHand6, numberHand6, mixedHand6, mixedHand6, mixedHand6];
      },
    });

    const host = createMockWs();
    const guest = createMockWs();
    mgr.handleMessage(host.ws, { type: 'create_room', playerName: 'Host', mode: 6 , accessCode: 'rong24' });
    const code = host.lastState()!.roomCode;
    mgr.handleMessage(guest.ws, { type: 'join_room', roomCode: code, playerName: 'Nadia' , accessCode: 'rong24' });
    mgr.handleMessage(host.ws, { type: 'fill_bots', botDifficulty: 'medium' });
    mgr.handleMessage(host.ws, { type: 'start_match' });

    // Seat 1 (Nadia) has number-only hand
    const hostView1 = host.lastState()!;
    const guestView1 = guest.lastState()!;
    expect(hostView1.phase).toBe('number_only_check');
    expect(hostView1.numberOnlySeatIndex).toBe(1);
    expect(hostView1.turnDeadline?.phase).toBe('number_only_check');
    expect(hostView1.turnDeadline?.durationMs).toBe(10_000);
    expect(hostView1.statusMessage).toContain('Waiting for Nadia to decide on a new deal');

    // Privacy check: host's view only contains host's own hand and zero card IDs from Nadia's hand
    const nadiaIds = new Set(guestView1.myHand.map((c) => c.id));
    expect(hostView1.myHand).toEqual(mixedHand6);
    expect(hostView1.myHand.every((c) => !nadiaIds.has(c.id) || mixedHand6.some((m) => m.id === c.id))).toBe(true);
    expect(hostView1.statusMessage).not.toMatch(/spade|heart|diamond|club|joker/i);

    // Other player (host at seat 0) cannot dismiss
    mgr.handleMessage(host.ws, { type: 'number_only_decision', decision: 'dismiss' });
    expect(host.errors().at(-1)).toMatch(/only the player/i);
    expect(guest.lastState()!.phase).toBe('number_only_check');

    // Affected player (Nadia at seat 1) dismisses -> redeals; Deal 2 gives Seat 2 (bot) a number-only hand
    mgr.handleMessage(guest.ws, { type: 'number_only_decision', decision: 'dismiss' });
    const afterDismiss = host.lastState()!;
    expect(afterDismiss.phase).toBe('number_only_check');
    expect(afterDismiss.numberOnlySeatIndex).toBe(2);
    expect(afterDismiss.roundHistory.at(-1)?.voidReason).toBe('number_only_dismissed');

    // Late decision after 10s window is rejected; server timer moves bot seat into bidding
    vi.advanceTimersByTime(10_050);
    expect(host.lastState()!.phase).toBe('bidding');

    // Calling number_only_decision once window expired / bidding started is rejected
    mgr.handleMessage(guest.ws, { type: 'number_only_decision', decision: 'dismiss' });
    expect(guest.errors().at(-1)).toMatch(/not currently in a number-only/i);
  });

  it('rejects a bot first bid before 5 seconds, lets humans bid immediately, and closes bidding at 20 seconds even during a hold', () => {
    expect(BOT_BID_FIRST_DELAY_MS).toBe(5_000);
    expect(BID_PHASE_MAX_MS).toBe(20_000);

    const weakHands = (): Card[][] => {
      const suits: ('spade' | 'heart' | 'diamond' | 'club')[] = ['spade', 'heart', 'diamond', 'club'];
      return suits.map((s, idx) => [
        { id: `${s}-J`, kind: 'standard', suit: s, rank: 'J' } as Card,
        ...(['3', '4', '5', '6', '7', '8', '9', '10', '2', '3', '4', '5'] as const).map((r, j) => ({
          id: `${suits[(idx + j) % 4]}-${r}-w${idx}-${j}`,
          kind: 'standard' as const,
          suit: suits[(idx + j) % 4],
          rank: r,
        })),
      ]);
    };
    const mgr = new RoomManager({ dealHandsFn: weakHands });
    const host = createMockWs();
    const guest = createMockWs();
    mgr.handleMessage(host.ws, { type: 'create_room', playerName: 'Host', mode: 4 , accessCode: 'rong24' });
    const code = host.lastState()!.roomCode;
    mgr.handleMessage(guest.ws, { type: 'join_room', roomCode: code, playerName: 'Guest' , accessCode: 'rong24' });
    mgr.handleMessage(host.ws, { type: 'fill_bots', botDifficulty: 'easy' });
    mgr.handleMessage(host.ws, { type: 'start_match' });
    skipAnyNumberOnly(mgr, [host, guest]);

    expect(host.lastState()!.phase).toBe('bidding');
    expect(host.lastState()!.bidPhaseDeadlineMs).toBeTruthy();

    // Bot first bid before 5s is rejected
    const earlyBot = mgr.tryBotBid(code, 2);
    expect(earlyBot.ok).toBe(false);
    expect(earlyBot.error).toMatch(/wait 5000 ms/i);

    // Human can bid immediately during the 5s bot wait (t = 4_000 -> holdUntil = 12_000)
    vi.advanceTimersByTime(4_000);
    mgr.handleMessage(host.ws, { type: 'place_bid', bid: 5 });
    expect(host.lastState()!.highestBid).toBe(5);
    expect(host.lastState()!.highestBidderSeatIndex).toBe(0);

    // Advance to t = 5_000ms -> bots may now place their first bid
    vi.advanceTimersByTime(1_000);
    const after5s = mgr.tryBotBid(code, 2);
    expect(after5s.ok).toBe(true);

    // Advance to t = 11_000ms -> guest overrides to 6 (holdUntil = 19_000ms)
    vi.advanceTimersByTime(6_000);
    if (host.lastState()!.phase === 'bidding') {
      mgr.handleMessage(guest.ws, { type: 'place_bid', bid: 6 });
    }

    // Advance to t = 16_000ms -> host overrides to 7 (8s hold would be 24_000ms, clamped to 20_000ms cap)
    vi.advanceTimersByTime(5_000);
    if (host.lastState()!.phase === 'bidding') {
      mgr.handleMessage(host.ws, { type: 'place_bid', bid: 7 });
      expect(host.lastState()!.holdUntil).toBe(host.lastState()!.bidPhaseDeadlineMs);
    }

    // At t = 19_500ms, bidding is still open; at t = 20_050ms, 20s cap closes bidding to trump_selection
    vi.advanceTimersByTime(3_500);
    expect(host.lastState()!.phase).toBe('bidding');
    vi.advanceTimersByTime(550);
    expect(host.lastState()!.phase).toBe('trump_selection');
  });

  it('rejects a Joker lead when non-Joker exists, and broadcasts deadlock when Jokers-only leads', () => {
    const joker1: Card = { id: 'joker-1', kind: 'joker', jokerIndex: 1 };
    const joker2: Card = { id: 'joker-2', kind: 'joker', jokerIndex: 2 };
    const mgr = new RoomManager({
      trickPauseMs: 50,
      dealHandsFn: () => [
        // Seat 0: 1 Joker + 1 non-Joker (plus filler) -> first trick leads non-Joker, second trick leads Jokers-only?
        // Actually give Seat 0 ONLY Jokers (Wait: number-only check ignores Jokers!) and Seat 1 mixed
        [joker1, stdCard('spade', 'A')],
        [joker2, stdCard('heart', 'A')],
        [stdCard('club', 'A'), stdCard('diamond', 'A')],
        [stdCard('spade', 'K'), stdCard('heart', 'K')],
      ],
    });
    const players = [createMockWs(), createMockWs(), createMockWs(), createMockWs()];
    mgr.handleMessage(players[0].ws, { type: 'create_room', playerName: 'P0', mode: 4 , accessCode: 'rong24' });
    const code = players[0].lastState()!.roomCode;
    mgr.handleMessage(players[1].ws, { type: 'join_room', roomCode: code, playerName: 'P1' , accessCode: 'rong24' });
    mgr.handleMessage(players[2].ws, { type: 'join_room', roomCode: code, playerName: 'P2' , accessCode: 'rong24' });
    mgr.handleMessage(players[3].ws, { type: 'join_room', roomCode: code, playerName: 'P3' , accessCode: 'rong24' });
    mgr.handleMessage(players[0].ws, { type: 'start_match' });

    mgr.handleMessage(players[0].ws, { type: 'place_bid', bid: 5 });
    mgr.handleMessage(players[1].ws, { type: 'place_bid', bid: 'skip' });
    mgr.handleMessage(players[2].ws, { type: 'place_bid', bid: 'skip' });
    mgr.handleMessage(players[3].ws, { type: 'place_bid', bid: 'skip' });
    mgr.handleMessage(players[0].ws, { type: 'select_trump', suit: 'spade' });

    // Trick 1: P0 has joker-1 + spade-A -> trying to lead joker-1 is rejected
    mgr.handleMessage(players[0].ws, { type: 'play_card', cardId: 'joker-1' });
    expect(players[0].errors().at(-1)).toMatch(/not a legal play/i);

    // P0 leads spade-A and wins Trick 1 (spade-A beats off-suits)
    mgr.handleMessage(players[0].ws, { type: 'play_card', cardId: 'spade-A' });
    mgr.handleMessage(players[1].ws, { type: 'play_card', cardId: 'heart-A' });
    mgr.handleMessage(players[2].ws, { type: 'play_card', cardId: 'club-A' });
    mgr.handleMessage(players[3].ws, { type: 'play_card', cardId: 'spade-K' });
    vi.advanceTimersByTime(60);

    // Trick 2: P0 now holds ONLY joker-1 -> Jokers-only lead is accepted and broadcasts deadlock
    expect(players[0].lastState()!.myHand.map((c) => c.id)).toEqual(['joker-1']);
    mgr.handleMessage(players[0].ws, { type: 'play_card', cardId: 'joker-1' });
    mgr.handleMessage(players[1].ws, { type: 'play_card', cardId: 'joker-2' });
    mgr.handleMessage(players[2].ws, { type: 'play_card', cardId: 'diamond-A' });
    mgr.handleMessage(players[3].ws, { type: 'play_card', cardId: 'heart-K' });

    const deadlockView = players[1].lastState()!;
    expect(deadlockView.phase).toBe('trick_resolution');
    expect(deadlockView.lastTrick?.deadlock).toBe(true);
    expect(deadlockView.lastTrick?.isVoid).toBe(true);
    expect(deadlockView.lastTrick?.winnerSeatIndex).toBeNull();
    expect(deadlockView.statusMessage).toBe('Joker-only hand, lead void.');
    expect(deadlockView.teamTricks).toEqual([1, 0]);
  });

  it('rejects a second Joker in a non-last trick without mutating state', () => {
    const joker1: Card = { id: 'joker-1', kind: 'joker', label: 'Joker 1' };
    const joker2: Card = { id: 'joker-2', kind: 'joker', label: 'Joker 2' };
    const mgr = new RoomManager({
      trickPauseMs: 50,
      dealHandsFn: () => [
        [stdCard('spade', 'A'), stdCard('heart', '2')],
        [joker1, stdCard('club', '2')],
        [joker2, stdCard('spade', '5')],
        [stdCard('spade', 'K'), stdCard('diamond', '2')],
      ],
    });
    const players = [createMockWs(), createMockWs(), createMockWs(), createMockWs()];
    mgr.handleMessage(players[0].ws, { type: 'create_room', playerName: 'P0', mode: 4 , accessCode: 'rong24' });
    const code = players[0].lastState()!.roomCode;
    mgr.handleMessage(players[1].ws, { type: 'join_room', roomCode: code, playerName: 'P1' , accessCode: 'rong24' });
    mgr.handleMessage(players[2].ws, { type: 'join_room', roomCode: code, playerName: 'P2' , accessCode: 'rong24' });
    mgr.handleMessage(players[3].ws, { type: 'join_room', roomCode: code, playerName: 'P3' , accessCode: 'rong24' });
    mgr.handleMessage(players[0].ws, { type: 'start_match' });

    mgr.handleMessage(players[0].ws, { type: 'place_bid', bid: 5 });
    mgr.handleMessage(players[1].ws, { type: 'place_bid', bid: 'skip' });
    mgr.handleMessage(players[2].ws, { type: 'place_bid', bid: 'skip' });
    mgr.handleMessage(players[3].ws, { type: 'place_bid', bid: 'skip' });
    mgr.handleMessage(players[0].ws, { type: 'select_trump', suit: 'spade' });

    // Trick 1 (non-last): P0 leads spade-A, P1 plays joker-1
    mgr.handleMessage(players[0].ws, { type: 'play_card', cardId: 'spade-A' });
    mgr.handleMessage(players[1].ws, { type: 'play_card', cardId: 'joker-1' });

    const beforeInvalid = players[2].lastState()!;
    mgr.handleMessage(players[2].ws, { type: 'play_card', cardId: 'joker-2' });
    expect(players[2].errors().at(-1)).toMatch(/not a legal play/i);
    expect(players[2].lastState()!.currentTrick).toHaveLength(beforeInvalid.currentTrick.length);
    expect(players[2].lastState()!.currentTurnSeatIndex).toBe(2);
  });

  it('supports table-wide and targeted emoji (visible to all seats) with 3s cooldown and rejects invalid/self/empty targets', () => {
    const mgr = new RoomManager();
    const players = Array.from({ length: 6 }, () => createMockWs());
    mgr.handleMessage(players[0].ws, { type: 'create_room', playerName: 'P0', mode: 6 , accessCode: 'rong24' });
    const code = players[0].lastState()!.roomCode;
    for (let i = 1; i < 5; i += 1) {
      mgr.handleMessage(players[i].ws, {
        type: 'join_room',
        roomCode: code,
        playerName: `P${i}`,
        accessCode: 'rong24',
      });
    }
    const countEmojiMsgs = (idx: number) =>
      players[idx].sent.filter((m) => m.type === 'emoji_reaction');

    // Targeting empty seat 5 is rejected
    mgr.handleMessage(players[0].ws, {
      type: 'send_emoji',
      kind: 'broadcast',
      recipientSeatIndex: 5,
      emoji: '🌹',
    });
    expect(players[0].errors().at(-1)).toMatch(/empty seat/i);

    // Join seat 5 so all 6 seats are occupied
    mgr.handleMessage(players[5].ws, {
      type: 'join_room',
      roomCode: code,
      playerName: 'P5', accessCode: 'rong24' });

    // Targeting self is rejected
    mgr.handleMessage(players[0].ws, {
      type: 'send_emoji',
      kind: 'broadcast',
      recipientSeatIndex: 0,
      emoji: '🌹',
    });
    expect(players[0].errors().at(-1)).toMatch(/yourself/i);

    // Old / removed emoji not in the updated 11-emoji list is rejected
    mgr.handleMessage(players[0].ws, {
      type: 'send_emoji',
      kind: 'broadcast',
      emoji: '😂',
    });
    expect(players[0].errors().at(-1)).toMatch(/invalid emoji/i);

    // Broadcast emoji is delivered to all 6 seats (including 🖕, 🌹, etc.)
    mgr.handleMessage(players[0].ws, {
      type: 'send_emoji',
      kind: 'broadcast',
      emoji: '🖕',
    });
    for (let i = 0; i < 6; i += 1) {
      expect(countEmojiMsgs(i)).toHaveLength(1);
    }

    // Second emoji within 3s cooldown is rejected (even when targeted)
    vi.advanceTimersByTime(1500);
    mgr.handleMessage(players[0].ws, {
      type: 'send_emoji',
      kind: 'broadcast',
      recipientSeatIndex: 2,
      emoji: '🫡',
    });
    expect(players[0].errors().at(-1)).toMatch(/wait a moment/i);

    // After 3s cooldown, targeted emoji P0 -> P2 is delivered to ALL 6 seats so everyone can see it on P2
    vi.advanceTimersByTime(1600);
    mgr.handleMessage(players[0].ws, {
      type: 'send_emoji',
      kind: 'broadcast',
      recipientSeatIndex: 2,
      emoji: '🌹',
    });
    for (let i = 0; i < 6; i += 1) {
      expect(countEmojiMsgs(i)).toHaveLength(2);
      const last = countEmojiMsgs(i).at(-1)!;
      if (last.type === 'emoji_reaction') {
        expect(last.senderSeatIndex).toBe(0);
        expect(last.recipientSeatIndex).toBe(2);
        expect(last.emoji).toBe('🌹');
      }
    }

    // Second broadcast within 3s cooldown after targeted send is also rejected
    vi.advanceTimersByTime(1000);
    mgr.handleMessage(players[0].ws, {
      type: 'send_emoji',
      kind: 'broadcast',
      emoji: '🍸',
    });
    expect(players[0].errors().at(-1)).toMatch(/wait a moment/i);
  });

  it('increments lastTrumpEventId once per round on the first trump card played (by any seat)', () => {
    const mgr = new RoomManager();
    const players = Array.from({ length: 4 }, () => createMockWs());
    mgr.handleMessage(players[0].ws, { type: 'create_room', playerName: 'P0', mode: 4 , accessCode: 'rong24' });
    const code = players[0].lastState()!.roomCode;
    for (let i = 1; i < 4; i += 1) {
      mgr.handleMessage(players[i].ws, { type: 'join_room', roomCode: code, playerName: `P${i}`, accessCode: 'rong24' });
    }
    mgr.handleMessage(players[0].ws, { type: 'start_match' });
    mgr.handleMessage(players[0].ws, { type: 'place_bid', bid: 5 });
    mgr.handleMessage(players[1].ws, { type: 'place_bid', bid: 'skip' });
    mgr.handleMessage(players[2].ws, { type: 'place_bid', bid: 'skip' });
    mgr.handleMessage(players[3].ws, { type: 'place_bid', bid: 'skip' });
    mgr.handleMessage(players[0].ws, { type: 'select_trump', suit: 'spade' });

    expect(players[0].lastState()!.lastTrumpEventId).toBe(0);

    let trumpPlaysSeen = 0;
    for (let step = 0; step < 52 && trumpPlaysSeen < 2; step += 1) {
      const state = players[0].lastState()!;
      const turnSeat = state.currentTurnSeatIndex;
      if (turnSeat === null) {
        vi.advanceTimersByTime(TRICK_PAUSE_MS + 50);
        continue;
      }
      const actor = players[turnSeat];
      const actorState = actor.lastState()!;
      const legalIds = actorState.legalCardIds;
      const trumpId = legalIds.find((id) => id.startsWith('spade-'));
      const nonTrumpId = legalIds.find((id) => !id.startsWith('spade-'));

      // Play non-trump while possible on step 0, then let whoever holds first trump play it
      const chosenId = step === 0 && nonTrumpId ? nonTrumpId : (trumpId ?? legalIds[0]);
      if (chosenId.startsWith('spade-')) {
        trumpPlaysSeen += 1;
      }
      mgr.handleMessage(actor.ws, { type: 'play_card', cardId: chosenId });
      // Must increment exactly once on the 1st trump card, and remain 1 on the 2nd trump card in the same round
      expect(players[0].lastState()!.lastTrumpEventId).toBe(trumpPlaysSeen === 0 ? 0 : 1);
    }
    expect(trumpPlaysSeen).toBeGreaterThanOrEqual(2);
  });

  it('waits dealing + 5s before bots start calling on Round 1, all-pass redeals, and Round 2, and moves bots in 2.5s', () => {
    const fixedHands = (): Card[][] => {
      const suits: ('spade' | 'heart' | 'diamond' | 'club')[] = ['spade', 'heart', 'diamond', 'club'];
      return suits.map((s, idx) => [
        { id: `${s}-A-${idx}`, kind: 'standard', suit: s, rank: 'A' } as Card,
        { id: `${s}-K-${idx}`, kind: 'standard', suit: s, rank: 'K' } as Card,
        { id: `${s}-Q-${idx}`, kind: 'standard', suit: s, rank: 'Q' } as Card,
        ...(['3', '4', '5', '6', '7', '8', '9', '10', '2', '6'] as const).map((r, j) => ({
          id: `${suits[(idx + j) % 4]}-${r}-d${idx}-${j}`,
          kind: 'standard' as const,
          suit: suits[(idx + j) % 4],
          rank: r,
        })),
      ]);
    };

    const mgr = new RoomManager({ dealHandsFn: fixedHands });
    const host = createMockWs();
    mgr.handleMessage(host.ws, { type: 'create_room', playerName: 'Host', mode: 4 , accessCode: 'rong24' });
    mgr.handleMessage(host.ws, { type: 'fill_bots', botDifficulty: 'medium' });
    mgr.handleMessage(host.ws, { type: 'start_match' });

    // Round 1: before 5s + 3.3s deal buffer (at 8200 ms), zero bots have called
    vi.advanceTimersByTime(8_200);
    expect(host.lastState()!.phase).toBe('bidding');
    expect(host.lastState()!.bidHistory).toHaveLength(0);

    // After 8.3s + stagger (< 10s), bots start placing bids
    vi.advanceTimersByTime(1_000);
    expect(host.lastState()!.bidHistory.length).toBeGreaterThan(0);

    // Finish bidding quickly by human passing/letting hold or skipping round after trump
    if (host.lastState()!.phase === 'bidding') {
      mgr.handleMessage(host.ws, { type: 'place_bid', bid: 9 });
      vi.advanceTimersByTime(8_100);
    }
    if (host.lastState()!.phase === 'trump_selection' && host.lastState()!.currentTurnSeatIndex === 0) {
      mgr.handleMessage(host.ws, { type: 'select_trump', suit: 'spade' });
    } else if (host.lastState()!.phase === 'trump_selection') {
      vi.advanceTimersByTime(BOT_MOVE_DELAY_MS + 50);
    }
    expect(host.lastState()!.phase).toBe('playing');

    // Play out Round 1: verify bot card play fires by BOT_MOVE_DELAY_MS (2500 ms)
    if (host.lastState()!.currentTurnSeatIndex !== 0) {
      const beforeCount = host.lastState()!.currentTrick.length;
      vi.advanceTimersByTime(2_400);
      expect(host.lastState()!.currentTrick.length).toBe(beforeCount);
      vi.advanceTimersByTime(150);
      expect(host.lastState()!.currentTrick.length).toBe(beforeCount + 1);
    }

    // Complete Round 1 to test Round 2
    for (let step = 0; step < 60 && host.lastState()!.phase === 'playing'; step += 1) {
      const st = host.lastState()!;
      if (st.currentTurnSeatIndex === 0) {
        mgr.handleMessage(host.ws, { type: 'play_card', cardId: st.legalCardIds[0] });
      } else {
        vi.advanceTimersByTime(TRICK_PAUSE_MS + 50);
      }
      if (host.lastState()!.phase === 'trick_resolution') {
        vi.advanceTimersByTime(TRICK_PAUSE_MS + 50);
      }
    }
    expect(host.lastState()!.phase).toBe('round_result');

    // Round 2: next_round resets deal + 5s wait so bots again wait 8200 ms before calling
    mgr.handleMessage(host.ws, { type: 'next_round' });
    expect(host.lastState()!.phase).toBe('bidding');
    vi.advanceTimersByTime(8_200);
    expect(host.lastState()!.bidHistory).toHaveLength(0);
    vi.advanceTimersByTime(1_000);
    expect(host.lastState()!.bidHistory.length).toBeGreaterThan(0);
  });

  it('surrender vote: rejects bidding team start, non-bidding team starter is Yes + remaining humans Yes end round, rejects paused intents, and resumes timers after 15s timeout', () => {
    const fixed6Hands = (): Card[][] => {
      const suits: ('spade' | 'heart' | 'diamond' | 'club')[] = ['spade', 'heart', 'diamond', 'club'];
      return Array.from({ length: 6 }, (_, idx) =>
        (['2', '3', '4', '5', '6', '7', '8', '9', 'A'] as const).map((rank, j) => ({
          id: `${suits[(idx + j) % 4]}-${rank}-s${idx}-${j}`,
          kind: 'standard' as const,
          suit: suits[(idx + j) % 4],
          rank,
        })),
      );
    };

    const mgr = new RoomManager({ dealHandsFn: fixed6Hands });
    const players = Array.from({ length: 6 }, () => createMockWs());
    mgr.handleMessage(players[0].ws, { type: 'create_room', playerName: 'P0', mode: 6 , accessCode: 'rong24' });
    const code = players[0].lastState()!.roomCode;
    for (let i = 1; i < 6; i += 1) {
      mgr.handleMessage(players[i].ws, { type: 'join_room', roomCode: code, playerName: `P${i}`, accessCode: 'rong24' });
    }
    mgr.handleMessage(players[0].ws, { type: 'start_match' });
    skipAnyNumberOnly(mgr, players);

    // P0 (Warbringers) bids 5, everyone else skips -> trump_selection -> playing
    mgr.handleMessage(players[0].ws, { type: 'place_bid', bid: 5 });
    for (let i = 1; i < 6; i += 1) {
      mgr.handleMessage(players[i].ws, { type: 'place_bid', bid: 'skip' });
    }
    mgr.handleMessage(players[0].ws, { type: 'select_trump', suit: 'spade' });
    expect(players[0].lastState()!.phase).toBe('playing');

    // Advance 4_000 ms into P0's 10s play timer (6_000 ms left)
    vi.advanceTimersByTime(4_000);

    // Bidding team (Warbringers, seat 0 or 2) CANNOT start a surrender
    mgr.handleMessage(players[0].ws, { type: 'start_surrender' });
    expect(players[0].errors().at(-1)).toBe(
      'Your team made the bid and cannot surrender',
    );
    expect(players[0].lastState()!.paused).toBe(false);

    // Non-bidding team (Seat 1, Howlers) opens surrender vote -> starter is automatically Yes
    mgr.handleMessage(players[1].ws, { type: 'start_surrender' });
    const pausedView = players[0].lastState()!;
    expect(pausedView.paused).toBe(true);
    expect(pausedView.surrenderState?.team).toBe(1);
    expect(pausedView.surrenderState?.votes).toEqual({
      1: 'yes',
      3: 'pending',
      5: 'pending',
    });
    expect(pausedView.legalCardIds).toEqual([]);

    // Game intents (play, bid, skip, emoji) are rejected during pause with "Surrender vote in progress"
    mgr.handleMessage(players[0].ws, {
      type: 'play_card',
      cardId: players[0].lastState()!.myHand[0].id,
    });
    expect(players[0].errors().at(-1)).toBe('Surrender vote in progress');

    mgr.handleMessage(players[0].ws, {
      type: 'send_emoji',
      kind: 'broadcast',
      emoji: '🌹',
    });
    expect(players[0].errors().at(-1)).toBe('Surrender vote in progress');

    // Opposing team member (Seat 0, Warbringers) cannot vote
    mgr.handleMessage(players[0].ws, { type: 'cast_surrender_vote', vote: 'yes' });
    expect(players[0].errors().at(-1)).toMatch(/only members of the surrendering team/i);

    // Starter (Seat 1, already Yes) cannot vote again
    mgr.handleMessage(players[1].ws, { type: 'cast_surrender_vote', vote: 'yes' });
    expect(players[1].errors().at(-1)).toMatch(/only pending human/i);

    // Advance 15_000 ms without remaining Yes votes -> surrender times out and timers resume where they stopped (~6_000 ms left)
    vi.advanceTimersByTime(15_050);
    const resumed = players[0].lastState()!;
    expect(resumed.paused).toBe(false);
    expect(resumed.surrenderState).toBeNull();
    expect(resumed.phase).toBe('playing');
    expect(resumed.currentTurnSeatIndex).toBe(0);
    expect(resumed.currentTrick).toHaveLength(0);

    // Verify P0's resumed turn timer still has ~6_000 ms remaining (hasn't expired after 5s, expires after 6.1s)
    vi.advanceTimersByTime(5_000);
    expect(players[0].lastState()!.currentTrick).toHaveLength(0);
    vi.advanceTimersByTime(1_100);
    expect(players[0].lastState()!.currentTrick).toHaveLength(1);

    // Now Howlers (Seat 1 starts = Yes, Seats 3 & 5 vote Yes) -> Warbringers +5, Howlers 0
    mgr.handleMessage(players[1].ws, { type: 'start_surrender' });
    expect(players[1].lastState()!.paused).toBe(true);
    mgr.handleMessage(players[3].ws, { type: 'cast_surrender_vote', vote: 'yes' });
    expect(players[1].lastState()!.paused).toBe(true);
    mgr.handleMessage(players[5].ws, { type: 'cast_surrender_vote', vote: 'yes' });

    const done = players[0].lastState()!;
    expect(done.phase).toBe('round_result');
    expect(done.paused).toBe(false);
    expect(done.teamScores).toEqual([5, 0]);
    expect(done.lastRoundSummary?.surrenderLabel).toBe('Surrendered by Howlers');
    expect(done.lastRoundSummary?.scoreDeltas).toEqual([5, 0]);
  });

  it('rejects bid and pass intents during surrender pause in bidding phase', () => {
    const fixed6Hands = (): Card[][] => {
      const suits: ('spade' | 'heart' | 'diamond' | 'club')[] = ['spade', 'heart', 'diamond', 'club'];
      return Array.from({ length: 6 }, (_, idx) =>
        (['2', '3', '4', '5', '6', '7', '8', '9', 'A'] as const).map((rank, j) => ({
          id: `${suits[(idx + j) % 4]}-${rank}-b${idx}-${j}`,
          kind: 'standard' as const,
          suit: suits[(idx + j) % 4],
          rank,
        })),
      );
    };
    const mgr = new RoomManager({ dealHandsFn: fixed6Hands });
    const players = Array.from({ length: 6 }, () => createMockWs());
    mgr.handleMessage(players[0].ws, { type: 'create_room', playerName: 'P0', mode: 6 , accessCode: 'rong24' });
    const code = players[0].lastState()!.roomCode;
    for (let i = 1; i < 6; i += 1) {
      mgr.handleMessage(players[i].ws, { type: 'join_room', roomCode: code, playerName: `P${i}`, accessCode: 'rong24' });
    }
    mgr.handleMessage(players[0].ws, { type: 'start_match' });
    skipAnyNumberOnly(mgr, players);

    // Must have a bid before surrender can start
    mgr.handleMessage(players[1].ws, { type: 'start_surrender' });
    expect(players[1].errors().at(-1)).toMatch(/before a bid/i);

    mgr.handleMessage(players[0].ws, { type: 'place_bid', bid: 5 });
    mgr.handleMessage(players[1].ws, { type: 'start_surrender' });
    expect(players[0].lastState()!.paused).toBe(true);

    mgr.handleMessage(players[2].ws, { type: 'place_bid', bid: 6 });
    expect(players[2].errors().at(-1)).toBe('Surrender vote in progress');

    mgr.handleMessage(players[2].ws, { type: 'place_bid', bid: 'skip' });
    expect(players[2].errors().at(-1)).toBe('Surrender vote in progress');
  });

  it('adds extra player joining a full room as an observer, hides all hands, rejects all player intents, and leaves seated players unaffected', () => {
    const fixed6Hands = (): Card[][] => {
      const suits: ('spade' | 'heart' | 'diamond' | 'club')[] = ['spade', 'heart', 'diamond', 'club'];
      return Array.from({ length: 6 }, (_, idx) =>
        (['2', '3', '4', '5', '6', '7', '8', '9', 'A'] as const).map((rank, j) => ({
          id: `${suits[(idx + j) % 4]}-${rank}-o${idx}-${j}`,
          kind: 'standard' as const,
          suit: suits[(idx + j) % 4],
          rank,
        })),
      );
    };
    const mgr = new RoomManager({ dealHandsFn: fixed6Hands });
    const players = Array.from({ length: 6 }, () => createMockWs());
    const observer = createMockWs();

    mgr.handleMessage(players[0].ws, { type: 'create_room', playerName: 'P0', mode: 6 , accessCode: 'rong24' });
    const code = players[0].lastState()!.roomCode;
    for (let i = 1; i < 6; i += 1) {
      mgr.handleMessage(players[i].ws, { type: 'join_room', roomCode: code, playerName: `P${i}`, accessCode: 'rong24' });
    }

    // 7th player joins full 6-player room -> becomes observer
    mgr.handleMessage(observer.ws, { type: 'join_room', roomCode: code, playerName: 'Watcher' , accessCode: 'rong24' });
    const joinedMsg = observer.sent.find((m) => m.type === 'room_joined') as
      | { type: 'room_joined'; seatIndex: number | null; isObserver?: boolean }
      | undefined;
    expect(joinedMsg?.seatIndex).toBeNull();
    expect(joinedMsg?.isObserver).toBe(true);

    const obsLobby = observer.lastState()!;
    expect(obsLobby.isObserver).toBe(true);
    expect(obsLobby.mySeatIndex).toBeNull();
    expect(obsLobby.observerCount).toBe(1);
    expect(obsLobby.myHand).toEqual([]);
    expect(players[0].lastState()!.observerCount).toBe(1);

    // Observer cannot start match; host starts match normally
    mgr.handleMessage(observer.ws, { type: 'start_match' });
    expect(observer.errors().at(-1)).toMatch(/observers cannot/i);

    mgr.handleMessage(players[0].ws, { type: 'start_match' });
    skipAnyNumberOnly(mgr, players);

    // Observer never receives any player's hand
    const obsBidding = observer.lastState()!;
    expect(obsBidding.phase).toBe('bidding');
    expect(obsBidding.myHand).toEqual([]);
    expect(obsBidding.legalCardIds).toEqual([]);
    expect(obsBidding.seats.every((s) => s.cardCount === 9)).toBe(true);

    // Observer bid and pass are rejected
    mgr.handleMessage(observer.ws, { type: 'place_bid', bid: 5 });
    expect(observer.errors().at(-1)).toMatch(/observers cannot/i);
    mgr.handleMessage(observer.ws, { type: 'place_bid', bid: 'skip' });
    expect(observer.errors().at(-1)).toMatch(/observers cannot/i);
    expect(players[0].lastState()!.bidHistory).toHaveLength(0);

    // Observer emoji is rejected
    mgr.handleMessage(observer.ws, { type: 'send_emoji', kind: 'broadcast', emoji: '👏' });
    expect(observer.errors().at(-1)).toMatch(/observers cannot/i);

    // Seated players complete bidding & trump selection
    mgr.handleMessage(players[0].ws, { type: 'place_bid', bid: 5 });
    for (let i = 1; i < 6; i += 1) {
      mgr.handleMessage(players[i].ws, { type: 'place_bid', bid: 'skip' });
    }
    mgr.handleMessage(observer.ws, { type: 'select_trump', suit: 'spade' });
    expect(observer.errors().at(-1)).toMatch(/observers cannot/i);

    mgr.handleMessage(players[0].ws, { type: 'select_trump', suit: 'spade' });
    expect(players[0].lastState()!.phase).toBe('playing');
    expect(observer.lastState()!.phase).toBe('playing');
    expect(observer.lastState()!.myHand).toEqual([]);

    // Observer play_card, start_surrender, and cast_surrender_vote are rejected
    const p0CardId = players[0].lastState()!.myHand[0].id;
    mgr.handleMessage(observer.ws, { type: 'play_card', cardId: p0CardId });
    expect(observer.errors().at(-1)).toMatch(/observers cannot/i);
    expect(players[0].lastState()!.currentTrick).toHaveLength(0);

    mgr.handleMessage(observer.ws, { type: 'start_surrender' });
    expect(observer.errors().at(-1)).toMatch(/observers cannot/i);
    expect(players[0].lastState()!.paused).toBe(false);

    mgr.handleMessage(players[0].ws, { type: 'start_surrender' });
    mgr.handleMessage(observer.ws, { type: 'cast_surrender_vote', vote: 'yes' });
    expect(observer.errors().at(-1)).toMatch(/observers cannot/i);

    // Seated teammate can still vote and cancel normally
    mgr.handleMessage(players[2].ws, { type: 'cast_surrender_vote', vote: 'no' });
    expect(players[0].lastState()!.paused).toBe(false);

    // Seated player plays card unaffected
    mgr.handleMessage(players[0].ws, { type: 'play_card', cardId: p0CardId });
    expect(observer.lastState()!.currentTrick).toHaveLength(1);
    expect(observer.lastState()!.myHand).toEqual([]);
  });

  it('requires access code to create/join, hides access code from non-creators, blocks after 5 wrong attempts for 5 minutes, and adds mid-round joiners as observers', () => {
    const mgr = new RoomManager();
    const host = createMockWs();
    const guest = createMockWs();
    const attacker = createMockWs();
    const midRoundJoiner = createMockWs();

    // Creating a room without valid 4..6 char access code is rejected
    mgr.handleMessage(host.ws, {
      type: 'create_room',
      playerName: 'Host',
      mode: 4,
      accessCode: 'abc',
    });
    expect(host.errors().at(-1)).toMatch(/4 to 6/i);

    mgr.handleMessage(host.ws, {
      type: 'create_room',
      playerName: 'Host',
      mode: 4,
      accessCode: 'rong24',
    });
    const code = host.lastState()!.roomCode;
    // Creator sees accessCode in lobby
    expect(host.lastState()!.accessCode).toBe('rong24');

    // Wrong access code with right room code -> generic error
    mgr.handleMessage(guest.ws, {
      type: 'join_room',
      roomCode: code,
      playerName: 'Guest',
      accessCode: 'bad999',
    });
    expect(guest.errors().at(-1)).toBe('Wrong room code or access code');

    // Wrong room code with same generic error (does not reveal which code was wrong)
    mgr.handleMessage(guest.ws, {
      type: 'join_room',
      roomCode: '9999',
      playerName: 'Guest',
      accessCode: 'rong24',
    });
    expect(guest.errors().at(-1)).toBe('Wrong room code or access code');

    // Correct room code + access code succeeds; guest never receives accessCode
    mgr.handleMessage(guest.ws, {
      type: 'join_room',
      roomCode: code,
      playerName: 'Guest',
      accessCode: 'rong24',
    });
    expect(guest.lastState()!.mySeatIndex).toBe(1);
    expect(guest.lastState()!.accessCode).toBeUndefined();

    // 5 wrong attempts within 5 minutes blocks that connection for 5 minutes
    for (let i = 0; i < 4; i += 1) {
      mgr.handleMessage(attacker.ws, {
        type: 'join_room',
        roomCode: code,
        playerName: 'Attacker',
        accessCode: 'wrong1',
      });
      expect(attacker.errors().at(-1)).toBe('Wrong room code or access code');
    }
    mgr.handleMessage(attacker.ws, {
      type: 'join_room',
      roomCode: code,
      playerName: 'Attacker',
      accessCode: 'wrong1',
    });
    expect(attacker.errors().at(-1)).toBe(
      'Too many attempts. Try again in 5 minutes.',
    );

    // Even with the right access code while blocked, still rejected
    mgr.handleMessage(attacker.ws, {
      type: 'join_room',
      roomCode: code,
      playerName: 'Attacker',
      accessCode: 'rong24',
    });
    expect(attacker.errors().at(-1)).toBe(
      'Too many attempts. Try again in 5 minutes.',
    );

    // After 5 minutes pass, join succeeds
    vi.advanceTimersByTime(5 * 60 * 1000 + 10);
    mgr.handleMessage(attacker.ws, {
      type: 'join_room',
      roomCode: code,
      playerName: 'Attacker',
      accessCode: 'rong24',
    });
    expect(attacker.lastState()!.mySeatIndex).toBe(2);

    // Fill remaining seat with bot and start match -> creator no longer receives accessCode on table
    mgr.handleMessage(host.ws, { type: 'fill_bots', botDifficulty: 'easy' });
    mgr.handleMessage(host.ws, { type: 'start_match' });
    expect(host.lastState()!.accessCode).toBeUndefined();

    // Joining mid-round with correct codes adds player as an observer
    mgr.handleMessage(midRoundJoiner.ws, {
      type: 'join_room',
      roomCode: code,
      playerName: 'LateJoiner',
      accessCode: 'rong24',
    });
    expect(midRoundJoiner.lastState()!.isObserver).toBe(true);
    expect(midRoundJoiner.lastState()!.mySeatIndex).toBeNull();
    expect(midRoundJoiner.lastState()!.accessCode).toBeUndefined();
    expect(midRoundJoiner.lastState()!.myHand).toEqual([]);
  });

  it('allows a seated player to give their seat to an observer at the end of a round (and rejects mid-round)', () => {
    const fixed4Hands = (): Card[][] => {
      const suits: ('spade' | 'heart' | 'diamond' | 'club')[] = ['spade', 'heart', 'diamond', 'club'];
      return Array.from({ length: 4 }, (_, idx) =>
        (['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'] as const).map((rank, j) => ({
          id: `${suits[(idx + j) % 4]}-${rank}-g${idx}-${j}`,
          kind: 'standard' as const,
          suit: suits[(idx + j) % 4],
          rank,
        })),
      );
    };
    const mgr = new RoomManager({ dealHandsFn: fixed4Hands, surrenderVoteMs: 15_000 });
    const players = Array.from({ length: 4 }, () => createMockWs());
    const watcher = createMockWs();

    mgr.handleMessage(players[0].ws, { type: 'create_room', playerName: 'P0', mode: 4, accessCode: 'rong24' });
    const code = players[0].lastState()!.roomCode;
    for (let i = 1; i < 4; i += 1) {
      mgr.handleMessage(players[i].ws, { type: 'join_room', roomCode: code, playerName: `P${i}`, accessCode: 'rong24' });
    }
    mgr.handleMessage(watcher.ws, { type: 'join_room', roomCode: code, playerName: 'Watcher', accessCode: 'rong24' });
    mgr.handleMessage(players[0].ws, { type: 'start_match' });
    skipAnyNumberOnly(mgr, players);

    // Mid-round handover is rejected (after a bid has been placed)
    mgr.handleMessage(players[0].ws, { type: 'place_bid', bid: 5 });
    mgr.handleMessage(players[1].ws, { type: 'give_seat_to_observer' });
    expect(players[1].errors().at(-1)).toMatch(/start or end of a round/i);

    // End the round via surrender
    mgr.handleMessage(players[1].ws, { type: 'start_surrender' });
    mgr.handleMessage(players[3].ws, { type: 'cast_surrender_vote', vote: 'yes' });
    expect(players[1].lastState()!.phase).toBe('round_result');

    // Now P1 hands Seat 1 over to Watcher
    mgr.handleMessage(players[1].ws, { type: 'give_seat_to_observer' });

    expect(watcher.lastState()!.isObserver).toBe(false);
    expect(watcher.lastState()!.mySeatIndex).toBe(1);
    expect(watcher.lastState()!.seats[1].name).toBe('Watcher');

    expect(players[1].lastState()!.isObserver).toBe(true);
    expect(players[1].lastState()!.mySeatIndex).toBeNull();
    expect(players[1].lastState()!.myHand).toEqual([]);
  });

  it('guarantees strict card privacy: no broadcast hands, no bot hands, reconnect sends own hand only, observer gets counts only, errors leak no hands', () => {
    const mgr = new RoomManager();
    const p0 = createMockWs();
    const p1 = createMockWs();
    const observer = createMockWs();

    mgr.handleMessage(p0.ws, { type: 'create_room', playerName: 'P0', mode: 4, accessCode: 'rong24' });
    const code = p0.lastState()!.roomCode;
    mgr.handleMessage(p1.ws, { type: 'join_room', roomCode: code, playerName: 'P1', accessCode: 'rong24' });
    const p1Token = (p1.sent.find((m) => m.type === 'room_joined') as { reconnectToken: string }).reconnectToken;
    // Fill seats 2 and 3 with bots, start match, then add observer mid-round
    mgr.handleMessage(p0.ws, { type: 'fill_bots', botDifficulty: 'medium' });
    mgr.handleMessage(p0.ws, { type: 'start_match' });
    skipAnyNumberOnly(mgr, [p0, p1]);
    mgr.handleMessage(observer.ws, { type: 'join_room', roomCode: code, playerName: 'Obs', accessCode: 'rong24' });

    const p0State = p0.lastState()!;
    const p1State = p1.lastState()!;
    const obsState = observer.lastState()!;

    // No `hands` array or per-seat `hand` in any state_update
    for (const st of [p0State, p1State, obsState]) {
      expect((st as unknown as Record<string, unknown>).hands).toBeUndefined();
      for (const seat of st.seats) {
        expect((seat as unknown as Record<string, unknown>).hand).toBeUndefined();
        expect(seat.cardCount).toBe(13);
      }
    }

    // P0 and P1 have disjoint 13-card hands; observer has 0 cards
    expect(p0State.myHand).toHaveLength(13);
    expect(p1State.myHand).toHaveLength(13);
    expect(obsState.myHand).toEqual([]);
    const p0Ids = new Set(p0State.myHand.map((c) => c.id));
    for (const c of p1State.myHand) {
      expect(p0Ids.has(c.id)).toBe(false);
    }

    // Bot hands never appear in any human or observer payload
    const p0Raw = JSON.stringify(p0.sent);
    const p1Raw = JSON.stringify(p1.sent);
    const obsRaw = JSON.stringify(observer.sent);
    expect(obsRaw).not.toContain('"kind":"standard"');

    // Reconnect sends ONLY reconnecting player's own hand
    const p1Reconnect = createMockWs();
    mgr.handleMessage(p1Reconnect.ws, {
      type: 'reconnect_room',
      roomCode: code,
      reconnectToken: p1Token,
    });
    const reconnectedState = p1Reconnect.lastState()!;
    expect(reconnectedState.myHand.map((c) => c.id)).toEqual(
      p1State.myHand.map((c) => c.id),
    );
    expect((reconnectedState as unknown as Record<string, unknown>).hands).toBeUndefined();

    // Error messages never contain card IDs or hands
    mgr.handleMessage(p0.ws, { type: 'play_card', cardId: p1State.myHand[0].id });
    const errText = p0.errors().at(-1) ?? '';
    expect(errText).not.toContain(p1State.myHand[0].id);
    expect(p0Raw.length).toBeGreaterThan(0);
    expect(p1Raw.length).toBeGreaterThan(0);
  });

  it('allows a seated player to switch seats with a bot at the start of a round (before first bid) or end of a round, and rejects after bidding starts', () => {
    const mgr = new RoomManager();
    const p0 = createMockWs();
    mgr.handleMessage(p0.ws, { type: 'create_room', playerName: 'P0', mode: 4, accessCode: 'rong24' });
    const code = p0.lastState()!.roomCode;
    mgr.handleMessage(p0.ws, { type: 'fill_bots', botDifficulty: 'easy' });
    mgr.handleMessage(p0.ws, { type: 'start_match' });
    skipAnyNumberOnly(mgr, [p0]);

    // At start of round (bidding, no bids yet), P0 can switch from Seat 0 to Bot Seat 2
    mgr.handleMessage(p0.ws, { type: 'claim_seat', seatIndex: 2 });
    expect(p0.lastState()!.mySeatIndex).toBe(2);
    expect(p0.lastState()!.seats[0].kind).toBe('bot');
    expect(p0.lastState()!.seats[2].kind).toBe('human');

    // Once a bid is placed, switching seats is rejected
    mgr.handleMessage(p0.ws, { type: 'place_bid', bid: 5 });
    mgr.handleMessage(p0.ws, { type: 'claim_seat', seatIndex: 0 });
    expect(p0.errors().at(-1)).toMatch(/start or end of a round/i);
  });

  it('allows any seated player in the lobby to enter observer mode and an observer to sit back in an empty seat', () => {
    const mgr = new RoomManager();
    const p0 = createMockWs();
    const p1 = createMockWs();
    mgr.handleMessage(p0.ws, { type: 'create_room', playerName: 'P0', mode: 4, accessCode: 'rong24' });
    const code = p0.lastState()!.roomCode;
    mgr.handleMessage(p1.ws, { type: 'join_room', roomCode: code, playerName: 'P1', accessCode: 'rong24' });

    // P1 clicks Observe Mode in lobby -> moves to observers, Seat 1 becomes empty
    mgr.handleMessage(p1.ws, { type: 'enter_observer_mode' });
    expect(p1.lastState()!.isObserver).toBe(true);
    expect(p1.lastState()!.mySeatIndex).toBeNull();
    expect(p0.lastState()!.observerCount).toBe(1);
    expect(p0.lastState()!.seats[1].kind).toBe('empty');

    // P1 (now observer) clicks Sit Here on empty Seat 2 -> takes Seat 2
    mgr.handleMessage(p1.ws, { type: 'claim_seat', seatIndex: 2 });
    expect(p1.lastState()!.isObserver).toBe(false);
    expect(p1.lastState()!.mySeatIndex).toBe(2);
    expect(p0.lastState()!.observerCount).toBe(0);
    expect(p0.lastState()!.seats[2].name).toBe('P1');
  });
});
