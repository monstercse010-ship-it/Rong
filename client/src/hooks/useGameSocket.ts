import { useCallback, useEffect, useRef, useState } from 'react';
import type {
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

export function useGameSocket() {
  const wsRef = useRef<WebSocket | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [roomView, setRoomView] = useState<RoomView | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const connect = useCallback(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;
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
    const timer = setTimeout(() => setErrorMessage(null), 4000);
    return () => clearTimeout(timer);
  }, [errorMessage]);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setErrorMessage('Not connected to server. Reconnecting...');
      return;
    }
    ws.send(JSON.stringify(msg));
  }, []);

  const createRoom = useCallback(
    (playerName: string, mode: GameMode, localHotseat: boolean) => {
      send({ type: 'create_room', playerName, mode, localHotseat });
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
    (seatIndex: number, kind: SeatKind, name?: string) => {
      send({ type: 'set_seat', seatIndex, kind, name });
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
    (bid: number | 'skip', asSeatIndex?: number) => {
      send({ type: 'place_bid', bid, asSeatIndex });
    },
    [send],
  );

  const selectTrump = useCallback(
    (suit: Suit, asSeatIndex?: number) => {
      send({ type: 'select_trump', suit, asSeatIndex });
    },
    [send],
  );

  const playCard = useCallback(
    (cardId: string, asSeatIndex?: number) => {
      send({ type: 'play_card', cardId, asSeatIndex });
    },
    [send],
  );

  const nextRound = useCallback(() => {
    send({ type: 'next_round' });
  }, [send]);

  const rematch = useCallback(() => {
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
    claimSeat,
    startMatch,
    placeBid,
    selectTrump,
    playCard,
    nextRound,
    rematch,
    leaveRoom,
  };
}
