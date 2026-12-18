import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { RoomView } from '@rong/shared';
import { LocalHostEngine } from '../src/engine/localHostEngine.js';

describe('LocalHostEngine', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('hosts a 6-player room, admits an online peer, and deals 9 cards each', () => {
    const hostViews: RoomView[] = [];
    const friendViews: RoomView[] = [];

    const engine = new LocalHostEngine({
      roomCode: 'VCL123',
      hostClientId: 'host-1',
      hostName: 'Abir',
      mode: 6,
      localHotseat: false,
      onEmit: (views) => {
        const h = views.get('host-1');
        const f = views.get('friend-2');
        if (h) hostViews.push(h);
        if (f) friendViews.push(f);
      },
      onError: () => {},
    });

    engine.handleAction('friend-2', {
      type: 'join_room',
      roomCode: 'VCL123',
      playerName: 'Nadia',
    });

    expect(friendViews.at(-1)?.seats[1].name).toBe('Nadia');
    engine.handleAction('host-1', { type: 'start_match' });

    const hostState = hostViews.at(-1)!;
    const friendState = friendViews.at(-1)!;
    expect(hostState.phase).toBe('bidding');
    expect(hostState.myHand).toHaveLength(9);
    expect(friendState.myHand).toHaveLength(9);
    // Each player only receives their own hand
    expect(hostState.myHand.map((c) => c.id)).not.toEqual(
      friendState.myHand.map((c) => c.id),
    );
    engine.destroy();
  });
});
