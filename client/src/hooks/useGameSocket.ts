import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createClient,
  type RealtimeChannel,
  type SupabaseClient,
} from '@supabase/supabase-js';
import type {
  ClientMessage,
  GameMode,
  RoomView,
  SeatKind,
  ServerMessage,
  Suit,
} from '@rong/shared';
import {
  LocalHostEngine,
  generateRoomCode,
  type BrowserMatchCompleted,
} from '../engine/localHostEngine';

const STORAGE_KEY = 'rong_session_v1';

interface SavedSession {
  roomCode: string;
  reconnectToken: string;
}

export type ConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'realtime'
  | 'local'
  | 'disconnected';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const SUPABASE_KEY =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim() ?? '';
const EXPLICIT_WS_URL = (import.meta.env.VITE_WS_URL as string | undefined)?.trim() ?? '';

const hasSupabaseRealtime =
  Boolean(SUPABASE_URL && SUPABASE_KEY) &&
  !SUPABASE_URL.includes('your-project-ref');

function getOrCreateClientId(): string {
  const key = 'rong_client_id_v1';
  let id = sessionStorage.getItem(key);
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
    sessionStorage.setItem(key, id);
  }
  return id;
}

async function persistMatchViaApi(match: BrowserMatchCompleted): Promise<void> {
  try {
    await fetch('/api/record-match', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(match),
    });
  } catch {
    // Non-fatal if offline
  }
}

export function useGameSocket() {
  const wsRef = useRef<WebSocket | null>(null);
  const supabaseRef = useRef<SupabaseClient | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const hostEngineRef = useRef<LocalHostEngine | null>(null);
  const clientIdRef = useRef<string>(getOrCreateClientId());
  const joinTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [roomView, setRoomView] = useState<RoomView | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const cleanupRealtime = useCallback(() => {
    if (joinTimeoutRef.current) {
      clearTimeout(joinTimeoutRef.current);
      joinTimeoutRef.current = null;
    }
    if (hostEngineRef.current) {
      hostEngineRef.current.destroy();
      hostEngineRef.current = null;
    }
    if (channelRef.current && supabaseRef.current) {
      void supabaseRef.current.removeChannel(channelRef.current);
      channelRef.current = null;
    }
  }, []);

  const connect = useCallback(() => {
    cleanupRealtime();

    // If running on static host with Supabase Realtime (and no explicit WS URL), use Supabase Realtime directly.
    const isLocalHost =
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1';

    if (hasSupabaseRealtime && !EXPLICIT_WS_URL && !isLocalHost) {
      if (!supabaseRef.current) {
        supabaseRef.current = createClient(SUPABASE_URL, SUPABASE_KEY);
      }
      setStatus('realtime');
      return;
    }

    // Try WebSocket server first (local dev or explicit VITE_WS_URL), falling back cleanly on static deploy.
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = EXPLICIT_WS_URL || `${protocol}//${window.location.host}/ws`;
    setStatus('connecting');

    let opened = false;
    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen = () => {
      opened = true;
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
      if (wsRef.current === ws) {
        wsRef.current = null;
      }
      if (!opened) {
        if (hasSupabaseRealtime) {
          if (!supabaseRef.current) {
            supabaseRef.current = createClient(SUPABASE_URL, SUPABASE_KEY);
          }
          setStatus('realtime');
        } else {
          setStatus('local');
        }
      } else {
        setStatus('disconnected');
      }
    };
  }, [cleanupRealtime]);

  useEffect(() => {
    connect();
    return () => {
      wsRef.current?.close();
      cleanupRealtime();
    };
  }, [connect, cleanupRealtime]);

  useEffect(() => {
    if (!errorMessage) return;
    const timer = setTimeout(() => setErrorMessage(null), 4500);
    return () => clearTimeout(timer);
  }, [errorMessage]);

  const send = useCallback(
    (msg: ClientMessage) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(msg));
        return;
      }

      if (hostEngineRef.current) {
        hostEngineRef.current.handleAction(clientIdRef.current, msg);
        return;
      }

      if (channelRef.current) {
        void channelRef.current.send({
          type: 'broadcast',
          event: 'client_action',
          payload: {
            clientId: clientIdRef.current,
            msg,
          },
        });
        return;
      }

      setErrorMessage('Not connected to a game session.');
    },
    [],
  );

  const createRoom = useCallback(
    (playerName: string, mode: GameMode, localHotseat: boolean) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'create_room',
            playerName,
            mode,
            localHotseat,
          } satisfies ClientMessage),
        );
        return;
      }

      // Browser-hosted room (either pure local vs bots/Pass&Play or Supabase Realtime broadcast)
      cleanupRealtime();
      const roomCode = generateRoomCode();
      const myClientId = clientIdRef.current;

      let channel: RealtimeChannel | null = null;
      if (status === 'realtime' && supabaseRef.current && !localHotseat) {
        channel = supabaseRef.current.channel(`rong-room-${roomCode}`, {
          config: { broadcast: { self: false } },
        });
        channelRef.current = channel;
      }

      const engine = new LocalHostEngine({
        roomCode,
        hostClientId: myClientId,
        hostName: playerName,
        mode,
        localHotseat,
        onEmit: (viewsByClient) => {
          const myView = viewsByClient.get(myClientId);
          if (myView) {
            setRoomView(myView);
          }
          if (channelRef.current) {
            for (const [targetClientId, view] of viewsByClient.entries()) {
              if (targetClientId === myClientId) continue;
              void channelRef.current.send({
                type: 'broadcast',
                event: 'state_update',
                payload: { targetClientId, state: view },
              });
            }
          }
        },
        onError: (targetClientId, message) => {
          if (targetClientId === myClientId) {
            setErrorMessage(message);
          } else if (channelRef.current) {
            void channelRef.current.send({
              type: 'broadcast',
              event: 'room_error',
              payload: { targetClientId, message },
            });
          }
        },
        onMatchComplete: (match) => {
          void persistMatchViaApi(match);
        },
      });

      hostEngineRef.current = engine;

      if (channel) {
        channel
          .on('broadcast', { event: 'client_action' }, ({ payload }) => {
            const p = payload as { clientId: string; msg: ClientMessage; senderName?: string };
            if (p?.clientId && p?.msg) {
              engine.handleAction(p.clientId, p.msg, p.senderName);
            }
          })
          .subscribe();
      }
    },
    [cleanupRealtime, status],
  );

  const joinRoom = useCallback(
    (roomCodeRaw: string, playerName: string) => {
      const roomCode = roomCodeRaw.trim().toUpperCase();
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'join_room',
            roomCode,
            playerName,
          } satisfies ClientMessage),
        );
        return;
      }

      if (status !== 'realtime' || !supabaseRef.current) {
        setErrorMessage(
          'Online room joining requires a WebSocket server or VITE_SUPABASE_URL configured. Use Create Room to play vs Bots or Pass & Play!',
        );
        return;
      }

      cleanupRealtime();
      const myClientId = clientIdRef.current;
      const channel = supabaseRef.current.channel(`rong-room-${roomCode}`, {
        config: { broadcast: { self: false } },
      });
      channelRef.current = channel;

      let joined = false;
      joinTimeoutRef.current = setTimeout(() => {
        if (!joined) {
          setErrorMessage(`Room "${roomCode}" did not respond. Check the code or ask the host to keep the lobby open.`);
          cleanupRealtime();
        }
      }, 4500);

      channel
        .on('broadcast', { event: 'state_update' }, ({ payload }) => {
          const p = payload as { targetClientId: string; state: RoomView };
          if (p?.targetClientId === myClientId && p.state) {
            joined = true;
            if (joinTimeoutRef.current) {
              clearTimeout(joinTimeoutRef.current);
              joinTimeoutRef.current = null;
            }
            setRoomView(p.state);
          }
        })
        .on('broadcast', { event: 'room_error' }, ({ payload }) => {
          const p = payload as { targetClientId: string; message: string };
          if (p?.targetClientId === myClientId) {
            setErrorMessage(p.message);
          }
        })
        .subscribe((subStatus) => {
          if (subStatus === 'SUBSCRIBED') {
            void channel.send({
              type: 'broadcast',
              event: 'client_action',
              payload: {
                clientId: myClientId,
                senderName: playerName,
                msg: { type: 'join_room', roomCode, playerName } satisfies ClientMessage,
              },
            });
          }
        });
    },
    [cleanupRealtime, status],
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
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'leave_room' } satisfies ClientMessage));
    }
    cleanupRealtime();
    setRoomView(null);
  }, [cleanupRealtime]);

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
