import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import type { ClientMessage, RoomView, ServerMessage } from '@rong/shared';
import { RoomManager } from '../src/roomManager.js';

interface TestClient {
  ws: WebSocket;
  send: (msg: ClientMessage) => void;
  onState: (cb: (state: RoomView) => void) => () => void;
  waitForState: (
    predicate: (state: RoomView) => boolean,
    timeoutMs?: number,
  ) => Promise<RoomView>;
  waitForMessage: <T extends ServerMessage['type']>(
    type: T,
    timeoutMs?: number,
  ) => Promise<Extract<ServerMessage, { type: T }>>;
}

function connectTestClient(url: string): Promise<TestClient> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const states: RoomView[] = [];
    const messages: ServerMessage[] = [];
    const listeners = new Set<(state: RoomView) => void>();
    const msgListeners = new Set<(msg: ServerMessage) => void>();

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as ServerMessage;
      messages.push(msg);
      for (const cb of msgListeners) {
        cb(msg);
      }
      if (msg.type === 'state_update') {
        states.push(msg.state);
        for (const cb of listeners) {
          cb(msg.state);
        }
      }
    });

    ws.on('open', () => {
      resolve({
        ws,
        send: (msg) => ws.send(JSON.stringify(msg)),
        onState: (cb) => {
          listeners.add(cb);
          return () => listeners.delete(cb);
        },
        waitForState: (predicate, timeoutMs = 8000) => {
          const existing = states.find(predicate);
          if (existing) return Promise.resolve(existing);
          return new Promise((res, rej) => {
            const timer = setTimeout(() => {
              listeners.delete(handler);
              rej(new Error('Timed out waiting for matching RoomView state'));
            }, timeoutMs);
            const handler = (s: RoomView) => {
              if (predicate(s)) {
                clearTimeout(timer);
                listeners.delete(handler);
                res(s);
              }
            };
            listeners.add(handler);
          });
        },
        waitForMessage: (type, timeoutMs = 5000) => {
          const existing = messages.find((m) => m.type === type);
          if (existing) {
            return Promise.resolve(
              existing as Extract<ServerMessage, { type: typeof type }>,
            );
          }
          return new Promise((res, rej) => {
            const timer = setTimeout(() => {
              msgListeners.delete(handler);
              rej(new Error(`Timed out waiting for ${type} message`));
            }, timeoutMs);
            const handler = (m: ServerMessage) => {
              if (m.type === type) {
                clearTimeout(timer);
                msgListeners.delete(handler);
                res(m as Extract<ServerMessage, { type: typeof type }>);
              }
            };
            msgListeners.add(handler);
          });
        },
      });
    });

    ws.on('error', reject);
  });
}

describe('WebSocket end-to-end integration tests', () => {
  const serversToClose: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (serversToClose.length > 0) {
      const close = serversToClose.pop()!;
      await close();
    }
  });

  async function startTestServer(botDelayMs = 10, trickPauseMs = 10) {
    const server = http.createServer();
    const mgr = new RoomManager({
      botDelayMs,
      trickPauseMs,
      redealPauseMs: 15,
      bidHoldMs: 50,
      botBidFirstDelayMs: 20,
      numberOnlyDecisionMs: 40,
    });
    const wss = new WebSocketServer({ server, path: '/ws' });
    wss.on('connection', (ws) => {
      ws.on('message', (raw) => {
        mgr.handleMessage(ws, JSON.parse(raw.toString()) as ClientMessage);
      });
      ws.on('close', () => mgr.handleDisconnect(ws));
    });

    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address() as { port: number };
    const wsUrl = `ws://127.0.0.1:${address.port}/ws`;

    serversToClose.push(
      () =>
        new Promise<void>((resolve) => {
          for (const client of wss.clients) {
            client.terminate();
          }
          wss.close(() => server.close(() => resolve()));
        }),
    );

    return { wsUrl };
  }

  it('plays one complete 6-seat round (1 human + 5 bots) through bidding, trump, all 9 tricks, and scoring', async () => {
    const { wsUrl } = await startTestServer(10, 10);
    const human = await connectTestClient(wsUrl);

    human.send({
      type: 'create_room',
      playerName: 'Abir',
      roomName: 'Integration Table',
      mode: 6,
    });

    const lobbyState = await human.waitForState((s) => s.phase === 'lobby');
    expect(lobbyState.roomCode).toMatch(/^\d{4}$/);

    human.send({ type: 'set_seat', seatIndex: 1, kind: 'bot', botDifficulty: 'easy' });
    human.send({ type: 'set_seat', seatIndex: 2, kind: 'bot', botDifficulty: 'medium' });
    human.send({ type: 'set_seat', seatIndex: 3, kind: 'bot', botDifficulty: 'high' });
    human.send({ type: 'set_seat', seatIndex: 4, kind: 'bot', botDifficulty: 'medium' });
    human.send({ type: 'set_seat', seatIndex: 5, kind: 'bot', botDifficulty: 'high' });
    await human.waitForState((s) => s.seats.every((seat) => seat.kind !== 'empty'));

    let lastActedKey = '';
    let lastBidRoundSent = 0;
    const roundFinished = new Promise<RoomView>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Full round did not complete in time')),
        10_000,
      );

      human.onState((state) => {
        if (state.phase === 'round_result' || state.phase === 'match_over') {
          clearTimeout(timer);
          resolve(state);
          return;
        }

        if (state.phase === 'number_only_check') {
          if (state.numberOnlySeatIndex === 0) {
            human.send({ type: 'number_only_decision', decision: 'cancel' });
          }
          return;
        }

        if (state.phase === 'bidding') {
          if (
            lastBidRoundSent !== state.roundNumber &&
            !state.bidHistory.some((b) => b.seatIndex === 0)
          ) {
            lastBidRoundSent = state.roundNumber;
            human.send({
              type: 'place_bid',
              bid: state.highestBid === null ? 5 : 'skip',
            });
          }
          return;
        }

        if (state.currentTurnSeatIndex !== 0) return;

        const key = `${state.roundNumber}:${state.phase}:${state.trickNumber}:${state.myHand.length}:${state.bidHistory.length}`;
        if (key === lastActedKey) return;
        lastActedKey = key;

        if (state.phase === 'trump_selection') {
          human.send({ type: 'select_trump', suit: 'spade' });
        } else if (state.phase === 'playing') {
          const cardId = state.legalCardIds[0];
          expect(cardId).toBeTruthy();
          human.send({ type: 'play_card', cardId });
        }
      });
    });

    human.send({ type: 'start_match' });

    const finalState = await roundFinished;
    expect(finalState.roundHistory.length).toBeGreaterThanOrEqual(1);
    const last = finalState.roundHistory.at(-1)!;
    expect(last.voidReason).toBeNull();
    expect(last.teamTricks[0] + last.teamTricks[1]).toBeLessThanOrEqual(9);
    expect(last.scoreDeltas[0] !== 0 || last.scoreDeltas[1] !== 0).toBe(true);

    human.ws.close();
  });

  it('syncs state between two human WebSocket clients joining by 4-digit room code', async () => {
    const { wsUrl } = await startTestServer(10, 10);
    const alice = await connectTestClient(wsUrl);
    const bob = await connectTestClient(wsUrl);

    alice.send({
      type: 'create_room',
      playerName: 'Alice',
      roomName: 'Friends Table',
      mode: 4,
    });
    const aliceLobby = await alice.waitForState((s) => s.phase === 'lobby');
    const code = aliceLobby.roomCode;

    bob.send({
      type: 'join_room',
      roomCode: code,
      playerName: 'Bob',
    });

    const [aliceAfterJoin, bobAfterJoin] = await Promise.all([
      alice.waitForState((s) => s.seats[1].name === 'Bob'),
      bob.waitForState((s) => s.mySeatIndex === 1 && s.roomCode === code),
    ]);

    expect(aliceAfterJoin.roomName).toBe('Friends Table');
    expect(bobAfterJoin.seats[0].name).toBe('Alice');
    expect(bobAfterJoin.seats[1].name).toBe('Bob');

    alice.send({ type: 'fill_bots', botDifficulty: 'medium' });
    alice.send({ type: 'start_match' });

    const [aliceStarted, bobStarted] = await Promise.all([
      alice.waitForState((s) => s.phase === 'bidding'),
      bob.waitForState((s) => s.phase === 'bidding'),
    ]);

    expect(aliceStarted.myHand).toHaveLength(13);
    expect(bobStarted.myHand).toHaveLength(13);
    expect(aliceStarted.currentTurnSeatIndex).toBe(bobStarted.currentTurnSeatIndex);

    alice.ws.close();
    bob.ws.close();
  });

  it('delivers targeted emoji_reaction to ALL human WebSocket clients in the room', async () => {
    const { wsUrl } = await startTestServer(10, 10);
    const you = await connectTestClient(wsUrl);
    const playerC = await connectTestClient(wsUrl);
    const playerA = await connectTestClient(wsUrl);

    you.send({ type: 'create_room', playerName: 'You', mode: 4 });
    const lobby = await you.waitForState((s) => s.phase === 'lobby');
    const code = lobby.roomCode;

    playerC.send({ type: 'join_room', roomCode: code, playerName: 'Player C' });
    playerA.send({ type: 'join_room', roomCode: code, playerName: 'Player A' });
    await Promise.all([
      you.waitForState((s) => s.seats[1].name === 'Player C' && s.seats[2].name === 'Player A'),
      playerC.waitForState((s) => s.mySeatIndex === 1),
      playerA.waitForState((s) => s.mySeatIndex === 2),
    ]);

    you.send({ type: 'fill_bots', botDifficulty: 'medium' });
    you.send({ type: 'start_match' });
    await Promise.all([
      you.waitForState((s) => s.phase === 'bidding'),
      playerC.waitForState((s) => s.phase === 'bidding'),
      playerA.waitForState((s) => s.phase === 'bidding'),
    ]);

    you.send({
      type: 'send_emoji',
      kind: 'broadcast',
      emoji: '😂',
      recipientSeatIndex: 1,
    });

    const [mYou, mPlayerC, mPlayerA] = await Promise.all([
      you.waitForMessage('emoji_reaction'),
      playerC.waitForMessage('emoji_reaction'),
      playerA.waitForMessage('emoji_reaction'),
    ]);

    for (const m of [mYou, mPlayerC, mPlayerA]) {
      expect(m.kind).toBe('broadcast');
      expect(m.senderSeatIndex).toBe(0);
      expect(m.recipientSeatIndex).toBe(1);
      expect(m.emoji).toBe('😂');
    }

    you.ws.close();
    playerC.ws.close();
    playerA.ws.close();
  });
});
