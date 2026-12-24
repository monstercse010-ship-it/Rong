import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BotDifficulty,
  ClientMessage,
  EmojiKind,
  GameMode,
  RoomTheme,
  RoomView,
  SeatKind,
  ServerMessage,
  Suit,
} from '@rong/shared';

const STORAGE_KEY = 'rong_session_v1';

interface SavedSession {
  roomCode: string;
  reconnectToken: string;
}

export type ConnectionStatus =
  | 'connecting'
  | 'retrying'
  | 'connected'
  | 'disconnected';

export const DEFAULT_PROD_SERVER_URL = 'https://rong-server.onrender.com';
export const BACKOFF_DELAYS_MS = [1000, 2000, 4000, 8000, 15000] as const;

export function getBackoffDelayMs(attempt: number): number {
  const index = Math.min(attempt, BACKOFF_DELAYS_MS.length - 1);
  return BACKOFF_DELAYS_MS[Math.max(0, index)];
}

export function buildWebSocketUrl(
  serverUrl?: string,
  isDev: boolean = import.meta.env.DEV,
): string {
  const trimmed = serverUrl?.trim();
  const resolved = trimmed || (isDev ? 'ws://localhost:3001' : DEFAULT_PROD_SERVER_URL);
  const clean = resolved.replace(/\/+$/, '');
  if (clean.startsWith('https://')) {
    return clean.replace(/^https:\/\//, 'wss://');
  }
  if (clean.startsWith('http://')) {
    return clean.replace(/^http:\/\//, 'ws://');
  }
  return clean;
}

export function getApiBaseUrl(): string {
  const serverUrl = (
    import.meta.env.VITE_SERVER_URL as string | undefined
  )?.trim();
  if (serverUrl) {
    return serverUrl.replace(/\/+$/, '');
  }
  return import.meta.env.DEV ? '' : DEFAULT_PROD_SERVER_URL;
}

export interface EmojiReactionEvent {
  kind: EmojiKind;
  senderSeatIndex: number;
  recipientSeatIndex: number | null;
  emoji: string;
  eventId: number;
  sentAtMs: number;
}

/**
 * Defense-in-depth client sanitizer: strips any unexpected foreign hand fields
 * (e.g. `hands` on state or `hand` on individual seats) and forces empty hand
 * for observers before storing RoomView in client state.
 */
export function sanitizeIncomingRoomView(raw: RoomView): RoomView {
  const { hands: _ignoredHands, ...rest } = raw as RoomView & {
    hands?: unknown;
  };
  const sanitizedSeats = raw.seats.map((seat) => {
    const { hand: _ignoredSeatHand, ...seatRest } = seat as typeof seat & {
      hand?: unknown;
    };
    return seatRest;
  });
  const isObserver = Boolean(raw.isObserver || raw.mySeatIndex === null);
  return {
    ...rest,
    seats: sanitizedSeats,
    myHand: isObserver ? [] : [...(raw.myHand ?? [])],
    legalCardIds: isObserver ? [] : [...(raw.legalCardIds ?? [])],
  };
}

export function useGameSocket() {
  const wsRef = useRef<WebSocket | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attemptRef = useRef<number>(0);
  const unmountedRef = useRef<boolean>(false);

  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [roomView, setRoomView] = useState<RoomView | null>(null);
  const [lastEmojiReaction, setLastEmojiReaction] =
    useState<EmojiReactionEvent | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const connect = useCallback(
    (resetBackoff = false) => {
      if (unmountedRef.current) return;
      clearRetryTimer();

      if (resetBackoff) {
        attemptRef.current = 0;
      }

      const serverUrl = import.meta.env.VITE_SERVER_URL as string | undefined;
      const url = buildWebSocketUrl(serverUrl);

      if (wsRef.current && wsRef.current.readyState <= WebSocket.OPEN) {
        wsRef.current.close();
      }

      setStatus(attemptRef.current > 0 ? 'retrying' : 'connecting');

      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmountedRef.current) {
          ws.close();
          return;
        }
        attemptRef.current = 0;
        clearRetryTimer();
        setStatus('connected');

        const raw = sessionStorage.getItem(STORAGE_KEY);
        if (raw) {
          try {
            const saved = JSON.parse(raw) as SavedSession;
            if (saved.roomCode && saved.reconnectToken) {
              ws.send(
                JSON.stringify({
                  type: 'reconnect_room',
                  roomCode: saved.roomCode,
                  reconnectToken: saved.reconnectToken,
                } satisfies ClientMessage),
              );
            }
          } catch {
            sessionStorage.removeItem(STORAGE_KEY);
          }
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as ServerMessage;
          if (msg.type === 'room_joined') {
            sessionStorage.setItem(
              STORAGE_KEY,
              JSON.stringify({
                roomCode: msg.roomCode,
                reconnectToken: msg.reconnectToken,
              } satisfies SavedSession),
            );
          } else if (msg.type === 'state_update') {
            setRoomView(sanitizeIncomingRoomView(msg.state));
          } else if (msg.type === 'emoji_reaction') {
            setLastEmojiReaction({
              kind: msg.kind,
              senderSeatIndex: msg.senderSeatIndex,
              recipientSeatIndex: msg.recipientSeatIndex,
              emoji: msg.emoji,
              eventId: msg.eventId,
              sentAtMs: msg.sentAtMs,
            });
          } else if (msg.type === 'error') {
            setErrorMessage(msg.message);
            if (
              msg.message.includes('no longer exists') ||
              msg.message.includes('Could not restore')
            ) {
              sessionStorage.removeItem(STORAGE_KEY);
            }
          }
        } catch {
          // Ignore malformed server payload
        }
      };

      ws.onclose = () => {
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (unmountedRef.current) return;

        const delayMs = getBackoffDelayMs(attemptRef.current);
        attemptRef.current += 1;
        setStatus('retrying');
        clearRetryTimer();
        retryTimerRef.current = setTimeout(() => {
          connect(false);
        }, delayMs);
      };
    },
    [clearRetryTimer],
  );

  const retryNow = useCallback(() => {
    connect(true);
  }, [connect]);

  useEffect(() => {
    unmountedRef.current = false;
    connect(true);
    return () => {
      unmountedRef.current = true;
      clearRetryTimer();
      wsRef.current?.close();
    };
  }, [connect, clearRetryTimer]);

  useEffect(() => {
    if (!errorMessage) return;
    const timer = setTimeout(() => setErrorMessage(null), 4500);
    return () => clearTimeout(timer);
  }, [errorMessage]);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setErrorMessage('Not connected to server.');
      return;
    }
    ws.send(JSON.stringify(msg));
  }, []);

  const createRoom = useCallback(
    (
      playerName: string,
      mode: GameMode,
      roomName?: string,
      avatar?: string,
      theme?: RoomTheme,
    ) => {
      send({ type: 'create_room', playerName, mode, roomName, avatar, theme });
    },
    [send],
  );

  const joinRoom = useCallback(
    (roomCode: string, playerName: string, avatar?: string) => {
      send({ type: 'join_room', roomCode, playerName, avatar });
    },
    [send],
  );

  const setAvatar = useCallback(
    (avatar: string, seatIndex?: number) => {
      send({ type: 'set_avatar', avatar, seatIndex });
    },
    [send],
  );

  const setTheme = useCallback(
    (theme: RoomTheme) => {
      send({ type: 'set_theme', theme });
    },
    [send],
  );

  const updateMode = useCallback(
    (mode: GameMode) => {
      send({ type: 'update_room_config', mode });
    },
    [send],
  );

  const setSeat = useCallback(
    (
      seatIndex: number,
      kind: SeatKind,
      name?: string,
      botDifficulty?: BotDifficulty,
    ) => {
      send({ type: 'set_seat', seatIndex, kind, name, botDifficulty });
    },
    [send],
  );

  const fillBots = useCallback(
    (botDifficulty?: BotDifficulty) => {
      send({ type: 'fill_bots', botDifficulty });
    },
    [send],
  );

  const claimSeat = useCallback(
    (seatIndex: number) => {
      send({ type: 'claim_seat', seatIndex });
    },
    [send],
  );

  const giveSeatToObserver = useCallback(
    (observerIndex?: number) => {
      send({ type: 'give_seat_to_observer', observerIndex });
    },
    [send],
  );

  const enterObserverMode = useCallback(() => {
    send({ type: 'enter_observer_mode' });
  }, [send]);

  const startMatch = useCallback(() => {
    send({ type: 'start_match' });
  }, [send]);

  const placeBid = useCallback(
    (bid: number | 'skip') => {
      send({ type: 'place_bid', bid });
    },
    [send],
  );

  const selectTrump = useCallback(
    (suit: Suit) => {
      send({ type: 'select_trump', suit });
    },
    [send],
  );

  const playCard = useCallback(
    (cardId: string) => {
      send({ type: 'play_card', cardId });
    },
    [send],
  );

  const skipRound = useCallback(() => {
    send({ type: 'skipRound' });
  }, [send]);

  const startSurrender = useCallback(() => {
    send({ type: 'start_surrender' });
  }, [send]);

  const castSurrenderVote = useCallback(
    (vote: 'yes' | 'no') => {
      send({ type: 'cast_surrender_vote', vote });
    },
    [send],
  );

  const sendEmoji = useCallback(
    (kind: EmojiKind, emoji: string, recipientSeatIndex?: number) => {
      send({ type: 'send_emoji', kind, emoji, recipientSeatIndex });
    },
    [send],
  );

  const decideNumberOnly = useCallback(
    (decision: 'dismiss' | 'cancel') => {
      send({ type: 'number_only_decision', decision });
    },
    [send],
  );

  const nextRound = useCallback(() => {
    send({ type: 'next_round' });
  }, [send]);

  const playAgain = useCallback(() => {
    send({ type: 'rematch' });
  }, [send]);

  const leaveRoom = useCallback(() => {
    sessionStorage.removeItem(STORAGE_KEY);
    send({ type: 'leave_room' });
    setRoomView(null);
    setLastEmojiReaction(null);
  }, [send]);

  return {
    status,
    roomView,
    lastEmojiReaction,
    errorMessage,
    reconnectSocket: retryNow,
    createRoom,
    joinRoom,
    updateMode,
    setSeat,
    setAvatar,
    setTheme,
    fillBots,
    claimSeat,
    giveSeatToObserver,
    enterObserverMode,
    startMatch,
    placeBid,
    selectTrump,
    playCard,
    skipRound,
    startSurrender,
    castSurrenderVote,
    sendEmoji,
    decideNumberOnly,
    nextRound,
    playAgain,
    leaveRoom,
  };
}
