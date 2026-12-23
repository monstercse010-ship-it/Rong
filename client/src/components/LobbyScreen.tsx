import { useEffect, useState } from 'react';
import type { BotDifficulty, GameMode, RoomView, SeatKind } from '@rong/shared';
import type { ConnectionStatus } from '../hooks/useGameSocket';
import { AddBotDialog, AvatarPickerDialog } from './Modals';
import { SeatAvatar } from './SeatAvatar';
import { getTeamName } from '../theme/teams';

export function getOvalSlotClass(offset: number, mode: GameMode): string {
  if (mode === 4) {
    switch (offset) {
      case 0:
        return 'oval-slot-bottom-center';
      case 1:
        return 'oval-slot-mid-left';
      case 2:
        return 'oval-slot-top-center';
      default:
        return 'oval-slot-mid-right';
    }
  }
  switch (offset) {
    case 0:
      return 'oval-slot-bottom-center';
    case 1:
      return 'oval-slot-mid-left';
    case 2:
      return 'oval-slot-top-left';
    case 3:
      return 'oval-slot-top-center';
    case 4:
      return 'oval-slot-top-right';
    default:
      return 'oval-slot-mid-right';
  }
}

interface FriendInvite {
  id: string;
  name: string;
  roomCode?: string;
}

const DEFAULT_FRIENDS: FriendInvite[] = [
  { id: 'f1', name: 'Nadia' },
  { id: 'f2', name: 'Tariq' },
  { id: 'f3', name: 'Rafi' },
];

interface LobbyScreenProps {
  status: ConnectionStatus;
  roomView: RoomView | null;
  myAvatar?: string;
  onSelectMyAvatar?: (avatar: string) => void;
  onSetSeatAvatar?: (avatar: string, seatIndex?: number) => void;
  onCreateRoom: (
    playerName: string,
    mode: GameMode,
    accessCode: string,
    roomName?: string,
  ) => void;
  onJoinRoom: (roomCode: string, playerName: string, accessCode: string) => void;
  onUpdateMode: (mode: GameMode) => void;
  onSetSeat: (
    seatIndex: number,
    kind: SeatKind,
    name?: string,
    botDifficulty?: BotDifficulty,
  ) => void;
  onFillBots: (botDifficulty?: BotDifficulty) => void;
  onClaimSeat: (seatIndex: number) => void;
  onEnterObserverMode?: () => void;
  onStartMatch: () => void;
  onLeaveRoom: () => void;
  onOpenLeaderboard: () => void;
  onOpenRules: () => void;
  onReconnect: () => void;
}

export function LobbyScreen({
  status,
  roomView,
  myAvatar: myAvatarProp,
  onSelectMyAvatar,
  onSetSeatAvatar,
  onCreateRoom,
  onJoinRoom,
  onUpdateMode,
  onSetSeat,
  onFillBots,
  onClaimSeat,
  onEnterObserverMode,
  onStartMatch,
  onLeaveRoom,
  onOpenLeaderboard,
  onOpenRules,
  onReconnect,
}: LobbyScreenProps) {
  const [playerName, setPlayerName] = useState('Player 1');
  const [roomName, setRoomName] = useState('Friends Table');
  const [mode, setMode] = useState<GameMode>(6);
  const [createAccessCode, setCreateAccessCode] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [joinAccessCode, setJoinAccessCode] = useState('');
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);
  const [botDialogSeat, setBotDialogSeat] = useState<number | null>(null);
  const [avatarDialogTarget, setAvatarDialogTarget] = useState<
    { kind: 'profile' } | { kind: 'seat'; seatIndex: number } | null
  >(null);
  const [localMyAvatar, setLocalMyAvatar] = useState('');
  const [localSeatAvatars, setLocalSeatAvatars] = useState<Record<number, string>>({});
  const effectiveMyAvatar = myAvatarProp ?? localMyAvatar;
  const [friends, setFriends] = useState<FriendInvite[]>(DEFAULT_FRIENDS);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('room');
    if (inviteCode) {
      setJoinCode(inviteCode.trim().replace(/^#/, ''));
    }
  }, []);

  const copyInvite = async (kind: 'code' | 'link', roomCode: string) => {
    const text =
      kind === 'link'
        ? `${window.location.origin}/?room=${roomCode}`
        : roomCode;
    try {
      await navigator.clipboard?.writeText(text);
    } catch {
      // Clipboard may be unavailable in headless/test environments
    }
    setCopiedMsg(kind === 'link' ? 'Invite link copied!' : 'Room code copied!');
    setTimeout(() => setCopiedMsg(null), 2200);
  };

  if (roomView) {
    const isObserver = Boolean(
      roomView.isObserver || roomView.mySeatIndex === null,
    );
    const observerCount = roomView.observerCount ?? 0;
    const mySeatIndex = roomView.mySeatIndex ?? 0;
    const mySeat = isObserver ? undefined : roomView.seats[mySeatIndex];
    const isHost = Boolean(!isObserver && mySeat?.isHost);
    const allSeatsFilled = roomView.seats.every(
      (s) => s.kind !== 'empty' && (s.kind === 'bot' || s.connected),
    );
    const hasEmptySeats = roomView.seats.some((s) => s.kind === 'empty');

    // My seat is always bottom-centre (offset 0); other seats go clockwise
    const orderedSeats = Array.from({ length: roomView.mode }, (_, offset) => ({
      offset,
      seat: roomView.seats[(mySeatIndex + offset) % roomView.mode],
    }));

    return (
      <main className="lobby-page">
        <section className="lobby-card" aria-labelledby="room-lobby-title">
          <div className="lobby-hero">
            <div className="lobby-brand-row">
              <img
                src="/logo.jpg"
                alt="Rong app logo"
                className="app-logo-badge"
                data-testid="app-logo"
              />
              <div>
                <h1 id="room-lobby-title" className="lobby-title">
                  {roomView.roomName} #{roomView.roomCode}
                </h1>
                <p className="lobby-subtitle">
                  {roomView.mode} Players (
                  {roomView.mode === 6
                    ? 'Seats 1,3,5 Warbringers · Seats 2,4,6 Howlers'
                    : 'Seats 1,3 Warbringers · Seats 2,4 Howlers'}
                  )
                </p>
              </div>
            </div>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '0.45rem',
                alignItems: 'center',
              }}
            >
              <span className="room-code-pill">#{roomView.roomCode}</span>
              {roomView.accessCode && (
                <>
                  <span
                    className="room-code-pill"
                    data-testid="creator-access-code"
                  >
                    Access: {roomView.accessCode}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    data-testid="copy-access-code-btn"
                    onClick={() => {
                      const code = roomView.accessCode!;
                      if (navigator.clipboard?.writeText) {
                        navigator.clipboard.writeText(code).catch(() => {});
                      }
                      setCopiedMsg('Access code copied!');
                    }}
                  >
                    Copy
                  </button>
                </>
              )}
              <span
                className="observer-count-pill"
                data-testid="observer-count"
              >
                Observers: {observerCount}
              </span>
              {isObserver && (
                <span
                  className="observing-badge"
                  data-testid="observing-badge"
                >
                  Observing
                </span>
              )}
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => copyInvite('link', roomView.roomCode)}
              >
                Copy invite
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => copyInvite('code', roomView.roomCode)}
              >
                Copy code
              </button>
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
                gap: '0.65rem',
                marginBlockEnd: '0.9rem',
              }}
            >
              <div
                style={{ display: 'flex', gap: '0.45rem' }}
                role="group"
                aria-label="Player mode"
              >
                <button
                  type="button"
                  className="segmented-btn"
                  style={{ paddingInline: '0.85rem' }}
                  aria-pressed={roomView.mode === 6}
                  onClick={() => onUpdateMode(6)}
                >
                  6 Players
                </button>
                <button
                  type="button"
                  className="segmented-btn"
                  style={{ paddingInline: '0.85rem' }}
                  aria-pressed={roomView.mode === 4}
                  onClick={() => onUpdateMode(4)}
                >
                  4 Players
                </button>
              </div>
              {hasEmptySeats && (
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => onFillBots('medium')}
                >
                  Fill Empty with Medium Bots
                </button>
              )}
            </div>
          )}

          <div className="oval-stage" aria-label="Lobby table seats">
            <div className="oval-center-zone">
              <p className="status-pill" aria-live="polite">
                {copiedMsg ?? roomView.statusMessage}
              </p>
              <div className="center-meta-badges">
                <span className="hud-pill team-0">
                  Warbringers: Seats 1, 3{roomView.mode === 6 ? ', 5' : ''}
                </span>
                <span className="hud-pill team-1">
                  Howlers: Seats 2, 4{roomView.mode === 6 ? ', 6' : ''}
                </span>
              </div>
            </div>

            {orderedSeats.map(({ offset, seat }) => {
              const isMe = !isObserver && seat.seatIndex === mySeatIndex;
              const teamLabel = getTeamName(seat.team);
              const slotClass = getOvalSlotClass(offset, roomView.mode);

              return (
                <div
                  key={seat.seatIndex}
                  data-testid={`lobby-seat-${seat.seatIndex + 1}`}
                  data-team={teamLabel}
                  data-slot={slotClass}
                  className={`seat-node team-${seat.team} ${slotClass}`}
                >
                  <div className="seat-node-top">
                    {seat.kind !== 'empty' && (isMe || isHost) ? (
                      <button
                        type="button"
                        className="seat-avatar-edit-btn"
                        data-testid={`seat-avatar-btn-${seat.seatIndex + 1}`}
                        aria-label={`Change avatar for ${seat.name}`}
                        title="Change avatar or photo"
                        onClick={() =>
                          setAvatarDialogTarget({
                            kind: 'seat',
                            seatIndex: seat.seatIndex,
                          })
                        }
                      >
                        <SeatAvatar
                          seat={{
                            ...seat,
                            avatar: localSeatAvatars[seat.seatIndex] ?? seat.avatar,
                          }}
                        />
                        <span className="avatar-edit-badge" aria-hidden="true">
                          ✎
                        </span>
                      </button>
                    ) : (
                      <SeatAvatar
                        seat={{
                          ...seat,
                          avatar: localSeatAvatars[seat.seatIndex] ?? seat.avatar,
                        }}
                      />
                    )}
                    <div className="seat-node-info">
                      <span className="seat-node-name">
                        {seat.kind === 'empty'
                          ? `Seat ${seat.seatIndex + 1}`
                          : `${seat.name}${isMe ? ' (You)' : ''}`}
                      </span>
                      <span className="seat-node-sub">
                        <span>{teamLabel}</span>
                        <span className={`status-chip status-${seat.status}`}>
                          {seat.status}
                        </span>
                        {seat.kind === 'bot' && seat.botDifficulty && (
                          <span className="status-chip">{seat.botDifficulty}</span>
                        )}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                    {seat.kind === 'empty' && (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => copyInvite('link', roomView.roomCode)}
                        >
                          Invite
                        </button>
                        {isHost && (
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            onClick={() => setBotDialogSeat(seat.seatIndex)}
                          >
                            Add Bot
                          </button>
                        )}
                      </>
                    )}

                    {isHost && !seat.isHost && seat.kind !== 'empty' && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onSetSeat(seat.seatIndex, 'empty')}
                      >
                        Clear
                      </button>
                    )}

                    {!isMe &&
                      (seat.kind === 'empty' || seat.kind === 'bot' || !seat.connected) && (
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          onClick={() => onClaimSeat(seat.seatIndex)}
                        >
                          Sit Here
                        </button>
                      )}
                  </div>
                </div>
              );
            })}
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              gap: '0.75rem',
              marginBlockStart: '1rem',
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <button type="button" className="btn btn-danger" onClick={onLeaveRoom}>
                Leave Room
              </button>
              {!isObserver && onEnterObserverMode && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  data-testid="enter-observer-btn"
                  onClick={onEnterObserverMode}
                >
                  Observe Mode
                </button>
              )}
            </div>
            {isHost ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={!allSeatsFilled}
                onClick={onStartMatch}
              >
                {allSeatsFilled ? 'Start Match' : 'Fill All Seats to Start'}
              </button>
            ) : (
              <span style={{ alignSelf: 'center', color: 'var(--text-muted)' }}>
                Waiting for host to start the match...
              </span>
            )}
          </div>
        </section>

        <AddBotDialog
          open={botDialogSeat !== null}
          seatNumber={botDialogSeat !== null ? botDialogSeat + 1 : null}
          onClose={() => setBotDialogSeat(null)}
          onSelectDifficulty={(difficulty) => {
            if (botDialogSeat !== null) {
              onSetSeat(botDialogSeat, 'bot', undefined, difficulty);
            }
            setBotDialogSeat(null);
          }}
        />

        <AvatarPickerDialog
          open={avatarDialogTarget !== null}
          title={
            avatarDialogTarget?.kind === 'seat'
              ? `Avatar for ${roomView.seats[avatarDialogTarget.seatIndex]?.name ?? 'Player'}`
              : 'Choose Your Avatar'
          }
          currentAvatar={
            avatarDialogTarget?.kind === 'seat'
              ? (localSeatAvatars[avatarDialogTarget.seatIndex] ??
                roomView.seats[avatarDialogTarget.seatIndex]?.avatar)
              : effectiveMyAvatar
          }
          onClose={() => setAvatarDialogTarget(null)}
          onSelectAvatar={(nextAvatar) => {
            if (avatarDialogTarget?.kind === 'seat') {
              setLocalSeatAvatars((prev) => ({
                ...prev,
                [avatarDialogTarget.seatIndex]: nextAvatar,
              }));
              onSetSeatAvatar?.(nextAvatar, avatarDialogTarget.seatIndex);
            }
            setAvatarDialogTarget(null);
          }}
        />
      </main>
    );
  }

  return (
    <main className="lobby-page">
      <section className="lobby-card" aria-labelledby="welcome-title">
        <div className="lobby-hero">
          <div className="lobby-brand-row">
            <img
              src="/logo.jpg"
              alt="Rong app logo"
              className="app-logo-badge app-logo-lg"
              data-testid="app-logo"
            />
            <div>
              <h1 id="welcome-title" className="lobby-title">
                Rong — Trick-Taking Card Game
              </h1>
              <p className="lobby-subtitle">
                Bidding (5–9), Trump Selection, Joker Rules &amp; +26 / -26 Match
              </p>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="hud-pill" data-testid="connection-status-pill">
              {status === 'connected'
                ? '● Online'
                : status === 'connecting' || status === 'retrying'
                  ? 'Connecting to server...'
                  : 'Offline'}
            </span>
            {(status === 'retrying' || status === 'disconnected') && (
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

        <div className="lobby-profile-row">
          <div className="field-group" style={{ flex: '1 1 220px' }}>
            <label htmlFor="player-name-input">Your Display Name</label>
            <input
              id="player-name-input"
              className="text-input"
              type="text"
              maxLength={20}
              autoComplete="nickname"
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              placeholder="Enter your name"
            />
          </div>

          <div className="lobby-avatar-picker-card">
            <SeatAvatar
              seat={{
                seatIndex: 0,
                team: 0,
                kind: 'human',
                status: 'ready',
                name: playerName || 'Player',
                avatar: effectiveMyAvatar || undefined,
                connected: true,
                isHost: true,
                cardCount: 0,
              }}
            />
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              data-testid="choose-my-avatar-btn"
              onClick={() => setAvatarDialogTarget({ kind: 'profile' })}
            >
              Choose Avatar / Photo
            </button>
          </div>
        </div>

        <div className="lobby-grid">
          <form
            className="panel-box"
            onSubmit={(e) => {
              e.preventDefault();
              if (createAccessCode.trim().length >= 4) {
                onCreateRoom(playerName, mode, createAccessCode.trim(), roomName);
              }
            }}
          >
            <h2>Create a Room</h2>

            <div className="field-group">
              <label htmlFor="room-name-input">Room Name</label>
              <input
                id="room-name-input"
                className="text-input"
                type="text"
                maxLength={24}
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="Friends Table"
              />
            </div>

            <div className="field-group">
              <label htmlFor="create-access-code-input">
                Access Code (4–6 letters/digits)
              </label>
              <input
                id="create-access-code-input"
                data-testid="create-access-code-input"
                className="text-input"
                type="text"
                minLength={4}
                maxLength={6}
                value={createAccessCode}
                onChange={(e) => setCreateAccessCode(e.target.value)}
                placeholder="e.g. rong24"
                required
              />
            </div>

            <div className="field-group">
              <span style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                Mode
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

            <div style={{ marginBlockStart: 'auto', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={
                  status !== 'connected' || createAccessCode.trim().length < 4
                }
              >
                Create Room
              </button>
              {status !== 'connected' ? (
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  Connecting to server...
                </span>
              ) : createAccessCode.trim().length < 4 ? (
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  Enter an access code (min 4 characters)
                </span>
              ) : null}
            </div>
          </form>

          <div className="panel-box">
            <form
              style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}
              onSubmit={(e) => {
                e.preventDefault();
                if (
                  joinCode.trim().length >= 4 &&
                  joinAccessCode.trim().length >= 4
                ) {
                  onJoinRoom(joinCode, playerName, joinAccessCode.trim());
                }
              }}
            >
              <h2>Join Room</h2>
              <div className="field-group">
                <label htmlFor="join-code-input">4-Digit Room Code</label>
                <input
                  id="join-code-input"
                  data-testid="join-room-code-input"
                  className="text-input"
                  type="text"
                  maxLength={6}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.replace(/^#/, ''))}
                  placeholder="e.g. 4028"
                  required
                />
              </div>
              <div className="field-group">
                <label htmlFor="join-access-code-input">Access Code</label>
                <input
                  id="join-access-code-input"
                  data-testid="join-access-code-input"
                  className="text-input"
                  type="text"
                  minLength={4}
                  maxLength={6}
                  value={joinAccessCode}
                  onChange={(e) => setJoinAccessCode(e.target.value)}
                  placeholder="e.g. rong24"
                  required
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                <button
                  type="submit"
                  className="btn btn-secondary"
                  disabled={
                    status !== 'connected' ||
                    joinCode.trim().length < 4 ||
                    joinAccessCode.trim().length < 4
                  }
                >
                  Join by Code
                </button>
                {status !== 'connected' ? (
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Connecting to server...
                  </span>
                ) : joinCode.trim().length < 4 || joinAccessCode.trim().length < 4 ? (
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Enter room code and access code to join
                  </span>
                ) : null}
              </div>
            </form>

            <div style={{ borderBlockStart: '1px solid var(--border-subtle)', paddingBlockStart: '0.65rem' }}>
              <h3 style={{ margin: '0 0 0.45rem', fontSize: '0.92rem', color: 'var(--text-muted)' }}>
                Friends List
              </h3>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '0.4rem' }}>
                {friends.map((f) => (
                  <li
                    key={f.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.5rem',
                      fontSize: '0.86rem',
                    }}
                  >
                    <span>{f.name}</span>
                    {f.roomCode ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        disabled={status !== 'connected'}
                        onClick={() =>
                          onJoinRoom(f.roomCode!, playerName, joinAccessCode.trim())
                        }
                      >
                        Accept Invite (#{f.roomCode})
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          if (joinCode.trim().length >= 4) {
                            setFriends((prev) =>
                              prev.map((item) =>
                                item.id === f.id ? { ...item, roomCode: joinCode.trim() } : item,
                              ),
                            );
                          }
                        }}
                      >
                        {joinCode.trim().length >= 4 ? `Link #${joinCode.trim()}` : 'Offline'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      <AvatarPickerDialog
        open={avatarDialogTarget?.kind === 'profile'}
        title="Choose Your Avatar"
        currentAvatar={effectiveMyAvatar}
        onClose={() => setAvatarDialogTarget(null)}
        onSelectAvatar={(nextAvatar) => {
          setLocalMyAvatar(nextAvatar);
          onSelectMyAvatar?.(nextAvatar);
          setAvatarDialogTarget(null);
        }}
      />
    </main>
  );
}
