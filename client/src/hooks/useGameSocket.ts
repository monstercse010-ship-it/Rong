import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BotDifficulty,
  ClientMessage,
  GameMode,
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

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

export function buildWebSocketUrl(serverUrl?: string): string {
  const trimmed = serverUrl?.trim();
  if (trimmed) {
    const clean = trimmed.replace(/\/+$/, '');
    if (clean.startsWith('https://')) {
      return clean.replace(/^https:\/\//, 'wss://');
    }
    if (clean.startsWith('http://')) {
      return clean.replace(/^http:\/\//, 'ws://');
    }
    return clean;
  }

  if (import.meta.env.DEV) {
    return 'ws://localhost:3001';
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}`;
}

export function getApiBaseUrl(): string {
  const serverUrl = (
    import.meta.env.VITE_SERVER_URL as string | undefined
  )?.trim();
  return serverUrl ? serverUrl.replace(/\/+$/, '') : '';
}

export function useGameSocket() {
  const wsRef = useRef<WebSocket | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [roomView, setRoomView] = useState<RoomView | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const connect = useCallback(() => {
    const serverUrl = import.meta.env.VITE_SERVER_URL as string | undefined;
    const url = buildWebSocketUrl(serverUrl);
    setStatus('connecting');

    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen = () => {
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
          setRoomView(msg.state);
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
      setStatus('disconnected');
      if (wsRef.current === ws) {
        wsRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    connect();
    return () => {
      wsRef.current?.close();
    };
  }, [connect]);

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
    (playerName: string, mode: GameMode, roomName?: string) => {
      send({ type: 'create_room', playerName, mode, roomName });
    },
    [send],
  );

  const joinRoom = useCallback(
    (roomCode: string, playerName: string) => {
      send({ type: 'join_room', roomCode, playerName });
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
  }, [send]);

  return {
    status,
    roomView,
    errorMessage,
    reconnectSocket: connect,
    createRoom,
    joinRoom,
    updateMode,
    setSeat,
    fillBots,
    claimSeat,
    startMatch,
    placeBid,
    selectTrump,
    playCard,
    nextRound,
    playAgain,
    leaveRoom,
  };
}
