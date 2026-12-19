import { useEffect, useRef, useState } from 'react';
import {
  SUITS,
  determineTrickWinner,
  getLegalMoves,
  getValidBids,
  type GameMode,
  type RoomView,
  type Suit,
  type TurnDeadline,
} from '@rong/shared';
import {
  playJokerSound,
  stopJokerSound,
  unlockJokerAudio,
} from '../audio/jokerSound';
import { Card, SUIT_META } from './Card';

export type TableSlot =
  | 'bottom-center'
  | 'lower-left'
  | 'upper-left'
  | 'top-center'
  | 'upper-right'
  | 'lower-right';

export function getTableSlot(offset: number, mode: GameMode): TableSlot {
  if (mode === 4) {
    switch (offset) {
      case 0:
        return 'bottom-center';
      case 1:
        return 'lower-left';
      case 2:
        return 'top-center';
      default:
        return 'lower-right';
    }
  }
  switch (offset) {
    case 0:
      return 'bottom-center';
    case 1:
      return 'lower-left';
    case 2:
      return 'upper-left';
    case 3:
      return 'top-center';
    case 4:
      return 'upper-right';
    default:
      return 'lower-right';
  }
}

export const MOBILE_MEDIA_QUERY =
  '(max-width: 768px), (pointer: coarse) and (max-width: 1024px)';

function getIsMobileViewport(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const width = window.innerWidth;
  if (typeof width === 'number' && width > 0 && width <= 768) {
    return true;
  }
  if (typeof window.matchMedia !== 'function') {
    return false;
  }
  if (window.matchMedia(MOBILE_MEDIA_QUERY).matches) {
    return true;
  }
  const isCoarse = window.matchMedia('(pointer: coarse)').matches;
  const max1024 =
    window.matchMedia('(max-width: 1024px)').matches ||
    (typeof width === 'number' && width > 0 && width <= 1024);
  return isCoarse && max1024;
}

function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(getIsMobileViewport);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const update = () => {
      setIsMobile(getIsMobileViewport());
    };

    update();
    window.addEventListener('resize', update);

    const cleanups: Array<() => void> = [];
    if (typeof window.matchMedia === 'function') {
      for (const q of [
        MOBILE_MEDIA_QUERY,
        '(pointer: coarse)',
        '(max-width: 1024px)',
      ]) {
        const mql = window.matchMedia(q);
        if (typeof mql.addEventListener === 'function') {
          mql.addEventListener('change', update);
          cleanups.push(() => mql.removeEventListener('change', update));
        } else if (mql.addListener) {
          mql.addListener(update);
          cleanups.push(() => mql.removeListener(update));
        }
      }
    }

    return () => {
      window.removeEventListener('resize', update);
      for (const fn of cleanups) fn();
    };
  }, []);

  return isMobile;
}

function useCountdown(deadline: TurnDeadline | null): {
  secondsLeft: number;
  pct: number;
} {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!deadline) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [deadline]);

  if (!deadline) {
    return { secondsLeft: 0, pct: 0 };
  }
  const remaining = Math.max(0, deadline.expiresAtMs - now);
  return {
    secondsLeft: Math.ceil(remaining / 1000),
    pct: Math.min(100, Math.max(0, (remaining / deadline.durationMs) * 100)),
  };
}

function MiniCardIcon() {
  return (
    <svg
      className="seat-card-icon"
      width="11"
      height="14"
      viewBox="0 0 12 16"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="1"
        y="1"
        width="10"
        height="14"
        rx="2"
        fill="#f8fafc"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <rect x="3" y="3" width="6" height="10" rx="1" fill="#b91c1c" />
    </svg>
  );
}

function formatStatusLine(room: RoomView, mySeatIndex: number): string {
  const activeIdx = room.currentTurnSeatIndex;
  const activeSeat = activeIdx !== null ? room.seats[activeIdx] : undefined;
  const activeName =
    activeIdx === mySeatIndex ? 'You' : (activeSeat?.name ?? 'Player');

  if (room.phase === 'playing' && activeSeat) {
    return activeIdx === mySeatIndex
      ? 'Your turn — tap a card to play'
      : `${activeName} is playing...`;
  }
  if (room.phase === 'bidding' && activeSeat) {
    return activeIdx === mySeatIndex
      ? 'Your turn to bid...'
      : `${activeName} is bidding...`;
  }
  if (room.phase === 'trump_selection' && activeSeat) {
    return activeIdx === mySeatIndex
      ? 'Choose the trump suit...'
      : `${activeName} is choosing trump...`;
  }
  return room.statusMessage;
}

interface TableScreenProps {
  room: RoomView;
  onPlaceBid: (bid: number | 'skip') => void;
  onSelectTrump: (suit: Suit) => void;
  onPlayCard: (cardId: string) => void;
  onOpenLeaderboard: () => void;
  onOpenRules: () => void;
  onLeaveRoom: () => void;
}

export function TableScreen({
  room,
  onPlaceBid,
  onSelectTrump,
  onPlayCard,
  onOpenLeaderboard,
  onOpenRules,
  onLeaveRoom,
}: TableScreenProps) {
  const isMobile = useIsMobile();
  const { secondsLeft, pct } = useCountdown(room.turnDeadline);

  const mySeatIndex = room.mySeatIndex ?? 0;
  const mySeat = room.seats[mySeatIndex];
  const myTeam = mySeat?.team ?? 0;
  const oppTeam = myTeam === 0 ? 1 : 0;
  const isMyTurn = room.currentTurnSeatIndex === mySeatIndex;

  const validBids = getValidBids(room.highestBid);
  const [selectedBid, setSelectedBid] = useState<number | null>(
    validBids[0] ?? null,
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [soundMuted, setSoundMuted] = useState(false);
  const soundMutedRef = useRef(soundMuted);
  soundMutedRef.current = soundMuted;

  const seenJokerEventRef = useRef<{ roomCode: string; eventId: number }>({
    roomCode: room.roomCode,
    eventId: room.lastJokerEventId ?? 0,
  });

  // Create/resume the AudioContext on the player's first interaction.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleFirstGesture = () => {
      unlockJokerAudio();
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
    };
    window.addEventListener('pointerdown', handleFirstGesture, { passive: true });
    window.addEventListener('keydown', handleFirstGesture);
    return () => {
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
    };
  }, []);

  // Play 4-second Joker sound once per new server Joker event; never replay on re-render or reconnect.
  useEffect(() => {
    const nextId = room.lastJokerEventId ?? 0;
    if (seenJokerEventRef.current.roomCode !== room.roomCode) {
      seenJokerEventRef.current = { roomCode: room.roomCode, eventId: nextId };
      return;
    }
    if (nextId > seenJokerEventRef.current.eventId) {
      seenJokerEventRef.current.eventId = nextId;
      playJokerSound(soundMutedRef.current);
    }
  }, [room.roomCode, room.lastJokerEventId]);

  useEffect(() => {
    if (!isMyTurn || room.phase !== 'bidding') {
      setSelectedBid(null);
    } else if (
      validBids.length > 0 &&
      (selectedBid === null || !validBids.includes(selectedBid))
    ) {
      setSelectedBid(validBids[0]);
    } else if (validBids.length === 0) {
      setSelectedBid(null);
    }
  }, [isMyTurn, room.phase, room.highestBid, selectedBid, validBids]);

  // Clockwise seats starting with mySeatIndex (You) at bottom centre
  const seatOffsets = Array.from({ length: room.mode }, (_, offset) => offset);

  const displayedTrick =
    room.phase === 'trick_resolution' && room.lastTrick
      ? room.lastTrick.cards
      : room.currentTrick;

  let currentWinningSeat: number | null = null;
  if (displayedTrick.length > 0 && room.trumpSuit) {
    const isLast = room.trickNumber === room.totalTricks;
    const evalRes = determineTrickWinner(displayedTrick, room.trumpSuit, isLast);
    currentWinningSeat = evalRes.isVoid ? null : evalRes.winnerSeatIndex;
  }

  const isPlayingTurn = room.phase === 'playing' && isMyTurn;
  const legalMoves = isPlayingTurn
    ? getLegalMoves(room.myHand, room.currentTrick)
    : [];
  const legalSet = new Set(legalMoves.map((c) => c.id));

  const statusLineText = formatStatusLine(room, mySeatIndex);

  const radius = 21;
  const circumference = 2 * Math.PI * radius;
  const clampedPct = Math.max(0, Math.min(100, pct));
  const dashOffset = circumference * (1 - clampedPct / 100);

  return (
    <div
      data-testid="table-screen"
      className={`table-page ${isMobile ? 'is-mobile' : ''}`}
    >
      <header className="table-topbar">
        <div className="topbar-menu-wrap">
          <button
            type="button"
            className="icon-round-btn"
            aria-label="Menu"
            aria-expanded={menuOpen}
            title="Menu"
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <line x1="4" y1="6" x2="20" y2="6" />
              <line x1="4" y1="12" x2="20" y2="12" />
              <line x1="4" y1="18" x2="20" y2="18" />
            </svg>
          </button>

          {menuOpen && (
            <div className="topbar-menu-dropdown" role="menu" aria-label="Table menu">
              <button
                type="button"
                role="menuitem"
                className="btn btn-sm"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenLeaderboard();
                }}
              >
                Leaderboard
              </button>
              <button
                type="button"
                role="menuitem"
                className="btn btn-sm"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenRules();
                }}
              >
                Rules
              </button>
              <button
                type="button"
                role="menuitem"
                className="btn btn-sm btn-danger"
                onClick={() => {
                  setMenuOpen(false);
                  onLeaveRoom();
                }}
              >
                Leave
              </button>
            </div>
          )}
        </div>

        <div
          className="score-capsule"
          data-testid="score-capsule"
          aria-label="Match score"
        >
          <span className={`score-side team-${myTeam}`} data-testid="score-you">
            <span className="team-dot" aria-hidden="true" />
            You <strong>{room.teamScores[myTeam]}</strong>
          </span>{' '}
          <span className="score-target" data-testid="score-target">
            to 21
          </span>{' '}
          <span className={`score-side team-${oppTeam}`} data-testid="score-them">
            Them <strong>{room.teamScores[oppTeam]}</strong>
            <span className="team-dot" aria-hidden="true" />
          </span>
        </div>

        <button
          type="button"
          className="icon-round-btn"
          aria-label={soundMuted ? 'Unmute sound' : 'Mute sound'}
          aria-pressed={soundMuted}
          title={soundMuted ? 'Unmute sound' : 'Mute sound'}
          onClick={() => {
            unlockJokerAudio();
            setSoundMuted((prev) => {
              const nextMuted = !prev;
              if (nextMuted) {
                stopJokerSound();
              }
              return nextMuted;
            });
          }}
        >
          {soundMuted ? (
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
              <line x1="23" y1="9" x2="17" y2="15" />
              <line x1="17" y1="9" x2="23" y2="15" />
            </svg>
          ) : (
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
              <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
            </svg>
          )}
        </button>
      </header>

      <main className="table-stage-wrap" aria-label="Card table">
        <div className="felt-oval-arena">
          <div className="felt-oval-surface" aria-hidden="true">
            <svg
              className="felt-neon-rim-svg"
              viewBox="0 0 360 440"
              preserveAspectRatio="none"
            >
              <defs>
                <linearGradient id="rong-oval-neon" x1="0%" y1="35%" x2="100%" y2="65%">
                  <stop offset="0%" stopColor="#38bdf8" />
                  <stop offset="48%" stopColor="#6366f1" />
                  <stop offset="100%" stopColor="#e879f9" />
                </linearGradient>
                <filter id="rong-neon-glow" x="-15%" y="-15%" width="130%" height="130%">
                  <feGaussianBlur stdDeviation="4" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>
              {/* Glowing cyan-to-magenta neon ring inside the mahogany rim */}
              <rect
                x="6"
                y="6"
                width="348"
                height="428"
                rx="174"
                ry="174"
                fill="none"
                stroke="url(#rong-oval-neon)"
                strokeWidth="3.5"
                filter="url(#rong-neon-glow)"
                opacity="0.92"
              />
            </svg>

            <svg
              className="felt-mandala-svg"
              viewBox="-120 -120 240 240"
            >
              <g fill="none" stroke="#c026d3" strokeWidth="1.05" opacity="0.22">
                <circle r="92" />
                <circle r="72" strokeDasharray="3 4" />
                <circle r="52" />
                {Array.from({ length: 12 }, (_, idx) => {
                  const deg = idx * 30;
                  return (
                    <g key={idx} transform={`rotate(${deg})`}>
                      <path d="M 0 -28 Q 22 -58 0 -92 Q -22 -58 0 -28 Z" />
                      <path d="M 0 -18 Q 14 -42 0 -68 Q -14 -42 0 -18 Z" stroke="#ec4899" />
                    </g>
                  );
                })}
              </g>
            </svg>

            {/* Decorative brass/gold rim clasps matching reference */}
            <span className="rim-clasp rim-clasp-n" />
            <span className="rim-clasp rim-clasp-ne" />
            <span className="rim-clasp rim-clasp-e" />
            <span className="rim-clasp rim-clasp-se" />
            <span className="rim-clasp rim-clasp-s" />
            <span className="rim-clasp rim-clasp-sw" />
            <span className="rim-clasp rim-clasp-w" />
            <span className="rim-clasp rim-clasp-nw" />
          </div>

          {/* Six (or four) seats clockwise around the oval */}
          {seatOffsets.map((offset) => {
            const seat = room.seats[(mySeatIndex + offset) % room.mode];
            const isMe = seat.seatIndex === mySeatIndex;
            const slot = getTableSlot(offset, room.mode);
            const active = room.currentTurnSeatIndex === seat.seatIndex;
            const isBidder =
              room.highestBid !== null &&
              room.highestBidderSeatIndex === seat.seatIndex;
            const displayName = isMe ? 'You' : seat.name;
            const initial = displayName.trim().charAt(0).toUpperCase() || 'P';
            const cardCount =
              isMe && room.myHand.length > 0
                ? room.myHand.length
                : seat.cardCount;

            return (
              <div
                key={seat.seatIndex}
                data-testid={`table-seat-${seat.seatIndex + 1}`}
                data-slot={slot}
                data-team={seat.team === 0 ? 'Team A' : 'Team B'}
                className={`table-seat seat-slot-${slot} team-${seat.team} ${active ? 'active-turn' : ''} ${isBidder ? 'is-bidder' : ''}`}
              >
                {isBidder && (
                  <span
                    className="seat-bidder-badge"
                    data-testid={`bidder-badge-${seat.seatIndex + 1}`}
                  >
                    Bid {room.highestBid}
                  </span>
                )}

                <div
                  className={`table-seat-avatar team-${seat.team} ${active ? 'is-active' : ''}`}
                >
                  {active && (
                    <svg
                      className="turn-ring"
                      data-testid="turn-ring"
                      viewBox="0 0 48 48"
                      aria-hidden="true"
                    >
                      <circle
                        className="turn-ring-track"
                        cx="24"
                        cy="24"
                        r={radius}
                      />
                      <circle
                        className="turn-ring-progress"
                        cx="24"
                        cy="24"
                        r={radius}
                        strokeDasharray={circumference}
                        strokeDashoffset={dashOffset}
                      />
                    </svg>
                  )}
                  <span className="table-seat-initial" aria-hidden="true">
                    {initial}
                  </span>
                </div>

                <span className="table-seat-name" title={seat.name}>
                  {displayName}
                </span>

                <span
                  className="table-seat-cards"
                  aria-label={`${cardCount} cards in hand`}
                >
                  <MiniCardIcon />
                  <span className="seat-card-count">{cardCount}</span>
                </span>
              </div>
            );
          })}

          {/* Played cards placed inside the felt facing each owner's seat */}
          {(room.phase === 'playing' || room.phase === 'trick_resolution') &&
            displayedTrick.map((play, idx) => {
              const seat = room.seats[play.seatIndex];
              const isMe = play.seatIndex === mySeatIndex;
              const playOffset =
                (play.seatIndex - mySeatIndex + room.mode) % room.mode;
              const slot = getTableSlot(playOffset, room.mode);
              const isLastPlayed = idx === displayedTrick.length - 1;
              const winning = currentWinningSeat === play.seatIndex;
              const ownerLabel = isMe ? 'You' : (seat?.name ?? `Seat ${play.seatIndex + 1}`);

              const isJoker = play.card.kind === 'joker';

              return (
                <div
                  key={`${play.seatIndex}-${play.card.id}`}
                  data-testid={`played-card-seat-${play.seatIndex + 1}`}
                  data-slot={slot}
                  className={`played-trick-card played-slot-${slot} ${isLastPlayed ? 'is-last-played' : ''} ${winning ? 'is-winning-card' : ''} ${isJoker ? 'is-joker-card' : ''}`}
                >
                  <div className="played-card-frame">
                    <Card
                      face={play.card}
                      size={isMobile ? 34 : 48}
                      className={isJoker ? 'is-joker-card' : undefined}
                      isTrump={
                        play.card.kind === 'standard' &&
                        play.card.suit === room.trumpSuit
                      }
                    />
                  </div>
                  <span className="played-card-nametag">
                    {ownerLabel}
                  </span>
                </div>
              );
            })}

          {/* Dark centre circle: Trump suit, Bid N, Trick count A - B */}
          <div
            className="table-center-circle"
            data-testid="table-center-circle"
            aria-label="Round info"
          >
            <span
              className={`center-trump-symbol ${
                room.trumpSuit && SUIT_META[room.trumpSuit].isRed
                  ? 'is-red'
                  : ''
              }`}
              data-testid="trump-indicator"
              aria-label={
                room.trumpSuit
                  ? `Trump: ${SUIT_META[room.trumpSuit].label}`
                  : 'Trump not chosen'
              }
            >
              {room.trumpSuit ? SUIT_META[room.trumpSuit].symbol : '—'}
            </span>
            <span className="center-bid-text" data-testid="highest-bid-badge">
              {room.highestBid !== null ? `Bid ${room.highestBid}` : 'No bid'}
            </span>
            <span
              className="center-trick-count"
              data-testid="center-trick-count"
              aria-label={`Tricks: Team A ${room.teamTricks[0]}, Team B ${room.teamTricks[1]}`}
            >
              <span className="trick-num team-0">{room.teamTricks[0]}</span>
              <span className="trick-sep"> - </span>
              <span className="trick-num team-1">{room.teamTricks[1]}</span>
            </span>
          </div>
        </div>
      </main>

      <div className="table-status-row">
        <p
          className="table-status-line"
          data-testid="table-status-line"
          aria-live="polite"
        >
          {statusLineText}
          {isMyTurn && room.turnDeadline ? ` (${secondsLeft}s)` : ''}
        </p>
      </div>

      <section className="hand-dock" aria-label="Your hand">
        {room.phase === 'bidding' && isMyTurn && (
          <div
            className="table-action-bar"
            role="region"
            aria-label="Bidding controls"
          >
            <div
              className="bid-buttons"
              role="group"
              aria-label="Bid value picker"
            >
              {[5, 6, 7, 8, 9].map((val) => {
                const allowed = validBids.includes(val);
                return (
                  <button
                    key={val}
                    type="button"
                    className={`btn bid-num-btn ${selectedBid === val ? 'btn-primary' : ''}`}
                    disabled={!allowed}
                    aria-pressed={selectedBid === val}
                    onClick={() => setSelectedBid(val)}
                  >
                    {val}
                  </button>
                );
              })}
            </div>
            <div className="bid-confirm-row">
              <button
                type="button"
                className="btn btn-primary"
                aria-label={selectedBid !== null ? `Bid ${selectedBid}` : 'Bid'}
                disabled={selectedBid === null}
                onClick={() => {
                  if (selectedBid !== null) {
                    onPlaceBid(selectedBid);
                  }
                }}
              >
                Bid
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => onPlaceBid('skip')}
              >
                Pass
              </button>
            </div>
          </div>
        )}

        {room.phase === 'trump_selection' && isMyTurn && (
          <div
            className="table-action-bar"
            role="region"
            aria-label="Select trump suit"
          >
            <span className="trump-prompt-title">
              Choose Trump Suit · {secondsLeft}s
            </span>
            <div className="trump-buttons">
              {SUITS.map((suit) => (
                <button
                  key={suit}
                  type="button"
                  className="btn"
                  style={{
                    color: SUIT_META[suit].isRed ? '#fda4af' : '#f8fafc',
                  }}
                  onClick={() => onSelectTrump(suit)}
                >
                  <span aria-hidden="true">{SUIT_META[suit].symbol}</span>
                  <span>{SUIT_META[suit].label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div
          key={`hand-rd-${room.roundNumber}`}
          className={`hand-cards-fan hand-deal-anim ${isPlayingTurn ? 'is-my-play-turn' : ''}`}
        >
          {room.myHand.map((card, idx) => {
            const isLegal = isPlayingTurn && legalSet.has(card.id);
            const isDisabled = !isPlayingTurn || !isLegal;
            const mid = (room.myHand.length - 1) / 2;
            const offsetFromMid = idx - mid;
            const angle = offsetFromMid * (isMobile ? 2.4 : 1.6);
            const arcY = Math.pow(Math.abs(offsetFromMid), 1.6) * (isMobile ? 1.2 : 0.9);
            return (
              <Card
                key={card.id}
                face={card}
                size={isMobile ? 46 : 66}
                interactive
                playable={isLegal}
                disabled={isDisabled}
                className={card.kind === 'joker' ? 'is-joker-card' : undefined}
                isTrump={
                  card.kind === 'standard' && card.suit === room.trumpSuit
                }
                style={{
                  transform: `translateY(${arcY.toFixed(1)}px) rotate(${angle.toFixed(1)}deg)`,
                }}
                onClick={() => {
                  if (isLegal) {
                    onPlayCard(card.id);
                  }
                }}
              />
            );
          })}
        </div>
      </section>
    </div>
  );
}
