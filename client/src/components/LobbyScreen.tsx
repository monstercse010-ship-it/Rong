import { useState } from 'react';
import type { GameMode, RoomView, SeatKind } from '@rong/shared';
import type { ConnectionStatus } from '../hooks/useGameSocket';

interface LobbyScreenProps {
  status: ConnectionStatus;
  roomView: RoomView | null;
  onCreateRoom: (playerName: string, mode: GameMode, localHotseat: boolean) => void;
  onJoinRoom: (roomCode: string, playerName: string) => void;
  onUpdateMode: (mode: GameMode) => void;
  onSetSeat: (seatIndex: number, kind: SeatKind, name?: string) => void;
  onClaimSeat: (seatIndex: number) => void;
  onStartMatch: () => void;
  onLeaveRoom: () => void;
  onOpenLeaderboard: () => void;
  onOpenRules: () => void;
  onReconnect: () => void;
}

export function LobbyScreen({
  status,
  roomView,
  onCreateRoom,
  onJoinRoom,
  onUpdateMode,
  onSetSeat,
  onClaimSeat,
  onStartMatch,
  onLeaveRoom,
  onOpenLeaderboard,
  onOpenRules,
  onReconnect,
}: LobbyScreenProps) {
  const [playerName, setPlayerName] = useState('Player 1');
  const [mode, setMode] = useState<GameMode>(6);
  const [localHotseat, setLocalHotseat] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);

  if (roomView) {
    const mySeat =
      roomView.mySeatIndex !== null ? roomView.seats[roomView.mySeatIndex] : null;
    const isHost = Boolean(mySeat?.isHost);

    const copyCode = async () => {
      try {
        await navigator.clipboard.writeText(roomView.roomCode);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      } catch {
        // Ignore clipboard errors
      }
    };

    return (
      <main className="lobby-page">
        <section className="lobby-card" aria-labelledby="room-lobby-title">
          <div className="lobby-hero">
            <div>
              <h1 id="room-lobby-title" className="lobby-title">
                Rong Game Lobby
              </h1>
              <p className="lobby-subtitle">
                {roomView.localHotseat
                  ? 'Local Pass & Play + Bots'
                  : 'Online Multiplayer + Bots'}{' '}
                · {roomView.mode} Players ({roomView.mode === 6 ? '3v3 · 9 cards' : '2v2 · 13 cards'})
              </p>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
              <span className="room-code-pill">Room: {roomView.roomCode}</span>
              {!roomView.localHotseat && (
                <button type="button" className="btn btn-sm" onClick={copyCode}>
                  {copied ? 'Copied!' : 'Copy Code'}
                </button>
              )}
              <button type="button" className="btn btn-sm" onClick={onOpenLeaderboard}>
                Leaderboard
              </button>
              <button type="button" className="btn btn-sm" onClick={onOpenRules}>
                Rules
              </button>
            </div>
          </div>

          {isHost && (
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                marginBlockEnd: '1rem',
              }}
            >
              <div style={{ display: 'flex', gap: '0.5rem' }} role="group" aria-label="Game Mode">
                <button
                  type="button"
                  className="segmented-btn"
                  style={{ paddingInline: '0.9rem' }}
                  aria-pressed={roomView.mode === 6}
                  onClick={() => onUpdateMode(6)}
                >
                  6 Players (3v3)
                </button>
                <button
                  type="button"
                  className="segmented-btn"
                  style={{ paddingInline: '0.9rem' }}
                  aria-pressed={roomView.mode === 4}
                  onClick={() => onUpdateMode(4)}
                >
                  4 Players (2v2)
                </button>
              </div>
              <span style={{ fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                Partners sit on alternating seats around the table.
              </span>
            </div>
          )}

          <div className="teams-grid">
            {[0, 1].map((teamIdx) => (
              <div key={teamIdx} className={`team-column team-${teamIdx}`}>
                <h2>
                  <span
                    style={{
                      inlineSize: '10px',
                      blockSize: '10px',
                      borderRadius: '50%',
                      background: teamIdx === 0 ? 'var(--team-a)' : 'var(--team-b)',
                    }}
                    aria-hidden="true"
                  />
                  Team {teamIdx + 1}
                </h2>
                <ul className="seat-list">
                  {roomView.seats
                    .filter((s) => s.team === teamIdx)
                    .map((seat) => {
                      const isMe = seat.seatIndex === roomView.mySeatIndex;
                      const isWaitingFriend =
                        seat.kind === 'human' && !seat.connected && !roomView.localHotseat;
                      return (
                        <li key={seat.seatIndex} className="seat-row">
                          <div className="seat-meta">
                            <span className="seat-name">
                              {seat.name} {isMe ? '(You)' : ''} {seat.isHost ? '★' : ''}
                            </span>
                            <span className="seat-role">
                              Seat {seat.seatIndex + 1} ·{' '}
                              {seat.kind === 'bot'
                                ? 'Computer Bot'
                                : isWaitingFriend
                                  ? 'Waiting for friend...'
                                  : roomView.localHotseat
                                    ? 'Local Human'
                                    : 'Online Human'}
                            </span>
                          </div>

                          <div style={{ display: 'flex', gap: '0.35rem' }}>
                            {isHost && !seat.isHost && (
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() =>
                                  onSetSeat(
                                    seat.seatIndex,
                                    seat.kind === 'bot' ? 'human' : 'bot',
                                  )
                                }
                              >
                                {seat.kind === 'bot' ? 'Set Human' : 'Set Bot'}
                              </button>
                            )}
                            {!isMe &&
                              !roomView.localHotseat &&
                              (seat.kind === 'bot' || !seat.connected) && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-secondary"
                                  onClick={() => onClaimSeat(seat.seatIndex)}
                                >
                                  Sit Here
                                </button>
                              )}
                          </div>
                        </li>
                      );
                    })}
                </ul>
              </div>
            ))}
          </div>

          <p className="status-pill" aria-live="polite">
            {roomView.statusMessage}
          </p>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              gap: '0.75rem',
              marginBlockStart: '1rem',
            }}
          >
            <button type="button" className="btn btn-danger" onClick={onLeaveRoom}>
              Leave Room
            </button>
            {isHost ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={onStartMatch}
              >
                Start Match
              </button>
            ) : (
              <span style={{ alignSelf: 'center', color: 'var(--text-muted)' }}>
                Waiting for host to start the match...
              </span>
            )}
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="lobby-page">
      <section className="lobby-card" aria-labelledby="welcome-title">
        <div className="lobby-hero">
          <div>
            <h1 id="welcome-title" className="lobby-title">
              Rong — Trick-Taking Card Game
            </h1>
            <p className="lobby-subtitle">
              Bidding, Trump Selection, Wish Jokers &amp; Dak Purno Scoring (±21)
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <span className="hud-pill">
              {status === 'connected'
                ? '● Live Server'
                : status === 'realtime'
                  ? '● Supabase Realtime'
                  : status === 'local'
                    ? '● Local Mode (Bots / Pass & Play)'
                    : status === 'connecting'
                      ? 'Connecting...'
                      : 'Offline'}
            </span>
            {status === 'disconnected' && (
              <button type="button" className="btn btn-sm" onClick={onReconnect}>
                Retry
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={onOpenLeaderboard}>
              Leaderboard
            </button>
            <button type="button" className="btn btn-sm" onClick={onOpenRules}>
              How to Play
            </button>
          </div>
        </div>

        <div className="field-group" style={{ marginBlockEnd: '1.1rem' }}>
          <label htmlFor="player-name-input">Your Display Name</label>
          <input
            id="player-name-input"
            className="text-input"
            type="text"
            maxLength={18}
            autoComplete="nickname"
            value={playerName}
            onChange={(e) => setPlayerName(e.target.value)}
            placeholder="Enter your name"
          />
        </div>

        <div className="lobby-grid">
          <form
            className="panel-box"
            onSubmit={(e) => {
              e.preventDefault();
              onCreateRoom(playerName, mode, localHotseat);
            }}
          >
            <h2>Create a Room</h2>

            <div className="field-group">
              <span style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                Players
              </span>
              <div className="segmented-row">
                <button
                  type="button"
                  className="segmented-btn"
                  aria-pressed={mode === 6}
                  onClick={() => setMode(6)}
                >
                  6 Players (3v3)
                </button>
                <button
                  type="button"
                  className="segmented-btn"
                  aria-pressed={mode === 4}
                  onClick={() => setMode(4)}
                >
                  4 Players (2v2)
                </button>
              </div>
            </div>

            <div className="field-group">
              <span style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                Room Style
              </span>
              <div className="segmented-row">
                <button
                  type="button"
                  className="segmented-btn"
                  aria-pressed={!localHotseat}
                  onClick={() => setLocalHotseat(false)}
                >
                  Online + Bots
                </button>
                <button
                  type="button"
                  className="segmented-btn"
                  aria-pressed={localHotseat}
                  onClick={() => setLocalHotseat(true)}
                >
                  Pass &amp; Play
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={status === 'connecting' || status === 'disconnected'}
              style={{ marginBlockStart: 'auto' }}
            >
              Create Room
            </button>
          </form>

          <form
            className="panel-box"
            onSubmit={(e) => {
              e.preventDefault();
              if (joinCode.trim().length >= 4) {
                onJoinRoom(joinCode, playerName);
              }
            }}
          >
            <h2>Join an Online Room</h2>
            <div className="field-group">
              <label htmlFor="join-code-input">6-Character Room Code</label>
              <input
                id="join-code-input"
                className="text-input"
                type="text"
                maxLength={8}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="e.g. RONG42"
                required
              />
            </div>
            <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-muted)' }}>
              Enter the room code shared by the host to sit with friends and computer bots.
            </p>
            <button
              type="submit"
              className="btn btn-secondary"
              disabled={
                (status !== 'connected' && status !== 'realtime') ||
                joinCode.trim().length < 4
              }
              style={{ marginBlockStart: 'auto' }}
            >
              Join Room
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
