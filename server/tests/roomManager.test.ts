import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { WebSocket } from 'ws';
import type { ServerMessage } from '@rong/shared';
import { RoomManager } from '../src/roomManager.js';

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
  };
}

describe('RoomManager flow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('creates a 6-player room, lets an online friend join, and starts a match', () => {
    const mgr = new RoomManager();
    const host = createMockWs();
    const friend = createMockWs();

    mgr.handleMessage(host.ws, {
      type: 'create_room',
      playerName: 'Arafat',
      mode: 6,
    });

    const joined = host.sent.find((m) => m.type === 'room_joined');
    expect(joined?.type).toBe('room_joined');
    const roomCode = joined!.type === 'room_joined' ? joined!.roomCode : '';

    mgr.handleMessage(friend.ws, {
      type: 'join_room',
      roomCode,
      playerName: 'Nadia',
    });

    const hostState = host.lastState()!;
    expect(hostState.seats).toHaveLength(6);
    expect(hostState.seats[0].name).toBe('Arafat');
    expect(hostState.seats[1].name).toBe('Nadia');
    expect(hostState.seats[2].kind).toBe('bot');

    mgr.handleMessage(host.ws, { type: 'start_match' });
    const started = host.lastState()!;
    expect(started.phase).toBe('bidding');
    expect(started.roundNumber).toBe(1);
    expect(started.myHand).toHaveLength(9);
  });

  it('re-deals when all players skip bidding', () => {
    const mgr = new RoomManager();
    const host = createMockWs();

    mgr.handleMessage(host.ws, {
      type: 'create_room',
      playerName: 'Host',
      mode: 4,
    });
    // Switch all bots to local hotseat? No, let's use localHotseat so all seats are humans controlled by host
    const host2 = createMockWs();
    mgr.handleMessage(host2.ws, {
      type: 'create_room',
      playerName: 'P1',
      mode: 4,
      localHotseat: true,
    });
    for (let i = 1; i < 4; i += 1) {
      mgr.handleMessage(host2.ws, {
        type: 'set_seat',
        seatIndex: i,
        kind: 'human',
        name: `P${i + 1}`,
      });
    }
    mgr.handleMessage(host2.ws, { type: 'start_match' });

    for (let i = 0; i < 4; i += 1) {
      const state = host2.lastState()!;
      mgr.handleMessage(host2.ws, {
        type: 'place_bid',
        bid: 'skip',
        asSeatIndex: state.currentTurnSeatIndex!,
      });
    }

    const voidState = host2.lastState()!;
    expect(voidState.lastRoundSummary?.voidReason).toBe('all_skipped');
    expect(voidState.teamScores).toEqual([0, 0]);

    vi.advanceTimersByTime(2100);
    const redealt = host2.lastState()!;
    expect(redealt.phase).toBe('bidding');
    expect(redealt.roundNumber).toBe(2);
    expect(redealt.myHand).toHaveLength(13);
  });

  it('auto-skips bidding on 10s timeout', () => {
    const mgr = new RoomManager();
    const host = createMockWs();

    mgr.handleMessage(host.ws, {
      type: 'create_room',
      playerName: 'Solo',
      mode: 4,
    });
    mgr.handleMessage(host.ws, { type: 'start_match' });

    expect(host.lastState()!.currentTurnSeatIndex).toBe(0);
    vi.advanceTimersByTime(10_050);
    expect(host.lastState()!.bidHistory[0]).toEqual({ seatIndex: 0, bid: 'skip' });
  });
});
