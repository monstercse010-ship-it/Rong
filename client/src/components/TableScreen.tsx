import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  BID_PHASE_MAX_MS,
  HOLD_MS,
  SUITS,
  SURRENDER_VOTE_MS,
  countSeatsSubmitted,
  determineTrickWinner,
  getLegalMoves,
  getSeatBidStatus,
  getTeamForSeat,
  getValidBidsForSeat,
  roundOutcomeDecided,
  type EmojiKind,
  type GameMode,
  type RoomTheme,
  type RoomView,
  type Suit,
  type TurnDeadline,
} from '@rong/shared';
import {
  playJokerSound,
  stopJokerSound,
  unlockJokerAudio,
} from '../audio/jokerSound';
import {
  playFirstTrumpSound,
  stopFirstTrumpSound,
  unlockFirstTrumpAudio,
} from '../audio/firstTrumpSound';
import {
  DEFAULT_MUSIC_VOLUME,
  clampVolume,
  syncBgMusic,
  unlockBgMusic,
} from '../audio/bgMusic';
import {
  DEFAULT_DEAL_CONFIG,
  buildDealSequence,
  type DealAnimationConfig,
} from '../utils/dealing';
import { Card, CardBack, SUIT_META } from './Card';
import {
  AvatarPickerDialog,
  NumberOnlyDecisionDialog,
  SkipRoundDialog,
  SurrenderConfirmDialog,
} from './Modals';
import { SoundBar } from './SoundBar';
import { AvatarGraphic } from '../utils/avatars';
import { FIXED_EMOJI_LIST } from '../constants/emoji';
import type { EmojiReactionEvent } from '../hooks/useGameSocket';
import { TEAM_COLORS, getTeamColor, getTeamName } from '../theme/teams';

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

  const deadlineKey = deadline
    ? `${deadline.phase}:${deadline.seatIndex}:${deadline.expiresAtMs}:${deadline.durationMs}`
    : null;

  useEffect(() => {
    if (!deadlineKey) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [deadlineKey]);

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
        fill="var(--mini-card-outer, #f8fafc)"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <rect
        x="3"
        y="3"
        width="6"
        height="10"
        rx="1"
        fill="var(--mini-card-fill, #b91c1c)"
      />
    </svg>
  );
}

function formatStatusLine(
  room: RoomView,
  mySeatIndex: number | null,
  secondsLeft: number,
  phaseSecondsLeft: number | null,
): string {
  const activeIdx = room.currentTurnSeatIndex;
  const activeSeat = activeIdx !== null ? room.seats[activeIdx] : undefined;
  const activeName =
    mySeatIndex !== null && activeIdx === mySeatIndex
      ? 'You'
      : (activeSeat?.name ?? 'Player');

  if (room.phase === 'number_only_check') {
    const decisionSeatIdx = room.numberOnlySeatIndex ?? room.currentTurnSeatIndex;
    const decisionSeat =
      decisionSeatIdx !== null && decisionSeatIdx !== undefined
        ? room.seats[decisionSeatIdx]
        : undefined;
    if (mySeatIndex !== null && decisionSeatIdx === mySeatIndex) {
      return `Number-only hand — decide within ${secondsLeft} s`;
    }
    const targetName = decisionSeat?.name ?? 'Player';
    return `Waiting for ${targetName} to decide on a new deal (${secondsLeft} s)`;
  }
  if (room.phase === 'trick_resolution' && room.lastTrick?.deadlock) {
    return 'Joker lead, no winner, no score';
  }
  if (room.phase === 'playing' && activeSeat) {
    return mySeatIndex !== null && activeIdx === mySeatIndex
      ? 'Your turn — tap a card to play'
      : `${activeName} is playing...`;
  }
  if (room.phase === 'bidding') {
    const submittedCount = countSeatsSubmitted(room.bidHistory, room.mode);
    const countLabel = `${submittedCount} of ${room.mode} have bid`;
    const myBid =
      mySeatIndex !== null
        ? getSeatBidStatus(room.bidHistory, mySeatIndex)
        : null;
    const holdActive =
      room.highestBid !== null &&
      (room.holdUntil != null || room.turnDeadline?.durationMs === HOLD_MS);

    const phaseSuffix =
      phaseSecondsLeft !== null ? ` · Bidding closes in ${phaseSecondsLeft} s` : '';

    if (holdActive && room.highestBid !== null) {
      if (myBid?.bid === 'skip') {
        return `You passed · Bid ${room.highestBid} held (${secondsLeft}s)${phaseSuffix}`;
      }
      if (room.highestBidderSeatIndex === mySeatIndex) {
        return `Your Bid ${room.highestBid} held — waiting (${secondsLeft}s)${phaseSuffix}`;
      }
      return `Bid ${room.highestBid} held. Override or wait ${secondsLeft}s${phaseSuffix}`;
    }

    if (myBid?.bid === 'skip') {
      return `You passed · ${countLabel}${phaseSuffix}`;
    }
    if (myBid && typeof myBid.bid === 'number') {
      return room.highestBidderSeatIndex === mySeatIndex
        ? `Your bid (${myBid.bid}) leads · ${countLabel}${phaseSuffix}`
        : `You bid ${myBid.bid} · ${countLabel}${phaseSuffix}`;
    }
    return `${countLabel} — choose 5 to 9 or Pass${phaseSuffix}`;
  }
  if (room.phase === 'trump_selection' && activeSeat) {
    return activeIdx === mySeatIndex
      ? 'Choose the trump suit...'
      : `${activeName} is choosing trump...`;
  }
  return room.statusMessage;
}

export const EMOJI_DISPLAY_MS = 4000;
export const EMOJI_FADE_MS = 300;
export const EMOJI_FLIGHT_MS = 1500;

function getSeatAvatarPoint(
  slot: TableSlot,
  arenaWidth: number,
  arenaHeight: number,
  isMobile: boolean,
): { x: number; y: number } {
  const sideInset = isMobile ? 40 : 37;
  const sideUpperPct = isMobile ? 0.24 : 0.28;
  const sideLowerPct = isMobile ? 0.74 : 0.68;
  switch (slot) {
    case 'bottom-center':
      return { x: arenaWidth * 0.5, y: Math.max(40, arenaHeight - 50) };
    case 'top-center':
      return { x: arenaWidth * 0.5, y: isMobile ? 22 : 28 };
    case 'lower-left':
      return { x: sideInset, y: arenaHeight * sideLowerPct - 18 };
    case 'upper-left':
      return { x: sideInset, y: arenaHeight * sideUpperPct - 18 };
    case 'upper-right':
      return { x: arenaWidth - sideInset, y: arenaHeight * sideUpperPct - 18 };
    case 'lower-right':
      return { x: arenaWidth - sideInset, y: arenaHeight * sideLowerPct - 18 };
  }
}

function getEmojiArcGeometry(
  fromSlot: TableSlot,
  toSlot: TableSlot,
  arenaWidth: number,
  arenaHeight: number,
  isMobile: boolean,
): {
  x1: number;
  y1: number;
  cx: number;
  cy: number;
  x2: number;
  y2: number;
  path: string;
  sparkles: Array<{ x: number; y: number; size: number }>;
} {
  const w = Math.max(240, arenaWidth);
  const h = Math.max(240, arenaHeight);
  const start = getSeatAvatarPoint(fromSlot, w, h, isMobile);
  const end = getSeatAvatarPoint(toSlot, w, h, isMobile);
  const mx = (start.x + end.x) / 2;
  const my = (start.y + end.y) / 2;
  const vx = mx - w * 0.5;
  const vy = my - h * 0.5;
  const centerDist = Math.hypot(vx, vy);

  let cx = mx;
  let cy = my;
  if (centerDist > 36) {
    // Bow smoothly toward the inner neon rim for adjacent / side arcs (matches reference swoosh).
    cx = Math.max(18, Math.min(w - 18, mx + vx * 0.34));
    cy = Math.max(18, Math.min(h - 18, my + vy * 0.34));
  } else {
    // Opposite seats: arc gracefully beside the center Bid circle.
    cx = Math.max(24, Math.min(w - 24, mx + w * 0.22));
    cy = my;
  }

  const evalQuad = (t: number) => {
    const inv = 1 - t;
    return {
      x: inv * inv * start.x + 2 * inv * t * cx + t * t * end.x,
      y: inv * inv * start.y + 2 * inv * t * cy + t * t * end.y,
    };
  };

  const sparkles = [0.2, 0.42, 0.65, 0.85].map((t, i) => {
    const pt = evalQuad(t);
    return { x: pt.x, y: pt.y, size: i % 2 === 0 ? 5.5 : 4 };
  });

  const path = `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
  return {
    x1: start.x,
    y1: start.y,
    cx,
    cy,
    x2: end.x,
    y2: end.y,
    path,
    sparkles,
  };
}

function getDealArcGeometry(
  slot: TableSlot,
  roundCardIndex: number,
  arenaWidth: number,
  arenaHeight: number,
): {
  midX: number;
  midY: number;
  endX: number;
  endY: number;
  midRot: number;
  endRot: number;
} {
  const originX = arenaWidth * 0.5;
  const originY = arenaHeight * 0.3;

  let targetX = arenaWidth * 0.5;
  let targetY = arenaHeight * 0.11;
  let curveX = 24;
  let curveY = -16;
  let midRot = 12;
  let endRot = 0;

  switch (slot) {
    case 'top-center':
      targetX = arenaWidth * 0.5;
      targetY = arenaHeight * 0.11;
      curveX = roundCardIndex % 2 === 0 ? 28 : -24;
      curveY = -18;
      midRot = -14;
      endRot = -4;
      break;
    case 'upper-right':
      targetX = arenaWidth * 0.88;
      targetY = arenaHeight * 0.28;
      curveX = 16;
      curveY = -36;
      midRot = -16;
      endRot = 14;
      break;
    case 'lower-right':
      targetX = arenaWidth * 0.88;
      targetY = arenaHeight * 0.68;
      curveX = 28;
      curveY = -20;
      midRot = -12;
      endRot = 18;
      break;
    case 'bottom-center':
      targetX = arenaWidth * 0.5 + (roundCardIndex - 4) * 14;
      targetY = arenaHeight + 36;
      curveX = roundCardIndex % 2 === 0 ? -28 : 26;
      curveY = 12;
      midRot = roundCardIndex % 2 === 0 ? -15 : 15;
      endRot = (roundCardIndex - 4) * 2.2;
      break;
    case 'lower-left':
      targetX = arenaWidth * 0.12;
      targetY = arenaHeight * 0.68;
      curveX = -28;
      curveY = -20;
      midRot = 12;
      endRot = -18;
      break;
    case 'upper-left':
      targetX = arenaWidth * 0.12;
      targetY = arenaHeight * 0.28;
      curveX = -16;
      curveY = -36;
      midRot = 16;
      endRot = -14;
      break;
  }

  const endX = targetX - originX;
  const endY = targetY - originY;
  return {
    midX: endX * 0.54 + curveX,
    midY: endY * 0.5 + curveY,
    endX,
    endY,
    midRot,
    endRot,
  };
}

interface TableScreenProps {
  room: RoomView;
  dealConfig?: Partial<DealAnimationConfig>;
  lastEmojiReaction?: EmojiReactionEvent | null;
  musicVolume?: number;
  musicMuted?: boolean;
  soundMuted?: boolean;
  onMusicVolumeChange?: (volume: number) => void;
  onToggleMusicMute?: () => void;
  onToggleSoundMute?: () => void;
  onSetSeatAvatar?: (avatar: string, seatIndex?: number) => void;
  onSendEmoji?: (kind: EmojiKind, emoji: string, recipientSeatIndex?: number) => void;
  onPlaceBid: (bid: number | 'skip') => void;
  onSelectTrump: (suit: Suit) => void;
  onPlayCard: (cardId: string) => void;
  onSkipRound?: () => void;
  onStartSurrender?: () => void;
  onCastSurrenderVote?: (vote: 'yes' | 'no') => void;
  onNumberOnlyDecision?: (decision: 'dismiss' | 'cancel') => void;
  onOpenLeaderboard: () => void;
  onOpenRules: () => void;
  onLeaveRoom: () => void;
}

export function TableScreen({
  room,
  dealConfig,
  lastEmojiReaction,
  musicVolume,
  musicMuted: musicMutedProp,
  soundMuted: soundMutedProp,
  onMusicVolumeChange,
  onToggleMusicMute,
  onToggleSoundMute,
  onSetSeatAvatar,
  onSendEmoji,
  onPlaceBid,
  onSelectTrump,
  onPlayCard,
  onSkipRound,
  onStartSurrender,
  onCastSurrenderVote,
  onNumberOnlyDecision,
  onOpenLeaderboard,
  onOpenRules,
  onLeaveRoom,
}: TableScreenProps) {
  const isMobile = useIsMobile();
  const surrenderVote = room.surrenderState ?? null;
  const isPaused = Boolean(room.paused || surrenderVote?.paused);
  const surrenderDeadline: TurnDeadline | null =
    isPaused && surrenderVote
      ? {
          seatIndex: -1,
          phase: 'bidding',
          expiresAtMs: surrenderVote.deadlineAt,
          durationMs: SURRENDER_VOTE_MS,
        }
      : null;
  const { secondsLeft: surrenderSecondsLeft } = useCountdown(surrenderDeadline);

  const activeDeadline: TurnDeadline | null = isPaused
    ? null
    : room.phase === 'bidding' && room.holdUntil != null
      ? {
          seatIndex: room.highestBidderSeatIndex ?? -1,
          phase: 'bidding',
          expiresAtMs: room.holdUntil,
          durationMs: HOLD_MS,
        }
      : room.turnDeadline;
  const { secondsLeft, pct } = useCountdown(activeDeadline);
  const phaseDeadline: TurnDeadline | null =
    !isPaused && room.phase === 'bidding'
      ? room.bidPhaseDeadlineMs != null
        ? {
            seatIndex: -1,
            phase: 'bidding',
            expiresAtMs: room.bidPhaseDeadlineMs,
            durationMs: BID_PHASE_MAX_MS,
          }
        : room.turnDeadline?.phase === 'bidding' && room.holdUntil == null
          ? room.turnDeadline
          : null
      : null;
  const { secondsLeft: rawPhaseSecondsLeft } = useCountdown(phaseDeadline);
  const phaseSecondsLeft = phaseDeadline !== null ? rawPhaseSecondsLeft : null;

  const resolvedDealConfig: DealAnimationConfig = {
    cardIntervalMs: dealConfig?.cardIntervalMs ?? DEFAULT_DEAL_CONFIG.cardIntervalMs,
    flightDurationMs:
      dealConfig?.flightDurationMs ?? DEFAULT_DEAL_CONFIG.flightDurationMs,
    enabled: dealConfig?.enabled ?? DEFAULT_DEAL_CONFIG.enabled,
  };

  const isObserver = Boolean(room.isObserver || room.mySeatIndex === null);
  const mySeatIndex = room.mySeatIndex ?? 0;
  const viewerSeatOrNull = isObserver ? null : mySeatIndex;
  const mySeat = isObserver ? undefined : room.seats[mySeatIndex];
  const isMyTurn = !isObserver && room.currentTurnSeatIndex === mySeatIndex;
  const activeTheme: RoomTheme = room.theme ?? 'default';

  const arenaRef = useRef<HTMLDivElement | null>(null);
  const [arenaSize, setArenaSize] = useState<{ width: number; height: number }>({
    width: isMobile ? 360 : 600,
    height: 430,
  });

  useEffect(() => {
    const el = arenaRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setArenaSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    if (typeof ResizeObserver === 'function') {
      const obs = new ResizeObserver(updateSize);
      obs.observe(el);
      return () => obs.disconnect();
    }
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  const myHandSig = room.myHand.map((c) => c.id).join(',');
  const shouldAnimateDeal =
    resolvedDealConfig.enabled && resolvedDealConfig.cardIntervalMs > 0;
  const isFreshRoundDeal =
    room.phase === 'bidding' &&
    room.bidHistory.length === 0 &&
    room.highestBid === null &&
    room.trickNumber === 0 &&
    room.myHand.length > 0;
  const dealRoundKey = `${room.roomCode}:${room.roundNumber}:${myHandSig}`;

  const dealSequence = useMemo(
    () =>
      buildDealSequence(
        room.mode,
        mySeatIndex,
        room.myHand.length > 0 ? room.myHand.length : room.mode === 6 ? 9 : 13,
      ),
    [room.mode, mySeatIndex, room.myHand.length],
  );
  const totalDeckCards = dealSequence.length;

  const [dealProgress, setDealProgress] = useState<{
    roundKey: string;
    dispatched: number;
    settled: number;
    done: boolean;
  }>(() => ({
    roundKey: isFreshRoundDeal && shouldAnimateDeal ? dealRoundKey : '',
    dispatched: 0,
    settled: 0,
    done: !(isFreshRoundDeal && shouldAnimateDeal),
  }));

  useEffect(() => {
    if (!isFreshRoundDeal || !shouldAnimateDeal || totalDeckCards === 0) {
      setDealProgress({
        roundKey: dealRoundKey,
        dispatched: totalDeckCards,
        settled: totalDeckCards,
        done: true,
      });
      return;
    }

    setDealProgress({
      roundKey: dealRoundKey,
      dispatched: 0,
      settled: 0,
      done: false,
    });

    const timers: Array<ReturnType<typeof setTimeout>> = [];
    for (let i = 0; i < totalDeckCards; i += 1) {
      const launchTimer = setTimeout(() => {
        setDealProgress((prev) =>
          prev.roundKey === dealRoundKey
            ? { ...prev, dispatched: Math.max(prev.dispatched, i + 1) }
            : prev,
        );
      }, i * resolvedDealConfig.cardIntervalMs);

      const landTimer = setTimeout(() => {
        setDealProgress((prev) => {
          if (prev.roundKey !== dealRoundKey) return prev;
          const settled = Math.max(prev.settled, i + 1);
          return {
            ...prev,
            settled,
            done: settled >= totalDeckCards,
          };
        });
      }, i * resolvedDealConfig.cardIntervalMs + resolvedDealConfig.flightDurationMs);

      timers.push(launchTimer, landTimer);
    }

    return () => {
      for (const timer of timers) {
        clearTimeout(timer);
      }
    };
  }, [
    dealRoundKey,
    isFreshRoundDeal,
    shouldAnimateDeal,
    totalDeckCards,
    resolvedDealConfig.cardIntervalMs,
    resolvedDealConfig.flightDurationMs,
  ]);

  const isDealing =
    isFreshRoundDeal &&
    shouldAnimateDeal &&
    (!dealProgress.done || dealProgress.roundKey !== dealRoundKey);

  const effectiveDispatched =
    dealProgress.roundKey === dealRoundKey ? dealProgress.dispatched : 0;
  const effectiveSettled =
    dealProgress.roundKey === dealRoundKey ? dealProgress.settled : 0;

  const remainingDeckCards = isDealing
    ? Math.max(0, totalDeckCards - effectiveDispatched)
    : 0;
  const activeDealingCards = isDealing
    ? dealSequence.slice(effectiveSettled, effectiveDispatched)
    : [];

  const dealtCountsBySeat = useMemo(() => {
    const counts = new Array<number>(room.mode).fill(0);
    if (!isDealing) return counts;
    for (let i = 0; i < effectiveSettled && i < dealSequence.length; i += 1) {
      counts[dealSequence[i].seatIndex] += 1;
    }
    return counts;
  }, [isDealing, effectiveSettled, dealSequence, room.mode]);

  const visibleMyHand = isObserver
    ? []
    : isDealing
      ? room.myHand.slice(0, dealtCountsBySeat[mySeatIndex] ?? 0)
      : room.myHand;

  const myBidStatus = getSeatBidStatus(room.bidHistory, mySeatIndex);
  const myOwnBid =
    myBidStatus && typeof myBidStatus.bid === 'number' ? myBidStatus.bid : 0;
  const hasMySeatPassed = myBidStatus?.bid === 'skip';
  const validBids = getValidBidsForSeat(
    room.highestBid,
    myOwnBid,
    hasMySeatPassed,
  );
  const canBidNow =
    !isObserver && !isDealing && room.phase === 'bidding' && !hasMySeatPassed;
  const [selectedBid, setSelectedBid] = useState<number | null>(
    validBids[0] ?? null,
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [skipDialogOpen, setSkipDialogOpen] = useState(false);
  const [surrenderDialogOpen, setSurrenderDialogOpen] = useState(false);
  const [emojiDialogMode, setEmojiDialogMode] = useState<
    | null
    | { kind: 'broadcast' }
    | { kind: 'target'; recipientSeatIndex: number; recipientName: string }
  >(null);
  const [emojiCooldownMsg, setEmojiCooldownMsg] = useState<string | null>(null);
  const [visibleEmojis, setVisibleEmojis] = useState<
    Record<
      number,
      { emoji: string; eventId: number; fading: boolean }
    >
  >({});
  const [activeEmojiFlight, setActiveEmojiFlight] = useState<{
    eventId: number;
    senderSeatIndex: number;
    recipientSeatIndex: number;
    emoji: string;
  } | null>(null);
  const lastEmojiSentAtRef = useRef<number>(0);
  const localEmojiSeqRef = useRef<number>(0);
  const lastLocalEmojiRef = useRef<{
    seatIndex: number;
    emoji: string;
    atMs: number;
  } | null>(null);
  const emojiTimersRef = useRef<
    Map<number, { fade?: ReturnType<typeof setTimeout>; clear: ReturnType<typeof setTimeout> }>
  >(new Map());
  const emojiFlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cooldownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const emojiDialogRef = useRef<HTMLDialogElement | null>(null);
  const [avatarSeatToEdit, setAvatarSeatToEdit] = useState<number | null>(null);
  const [localSeatAvatars, setLocalSeatAvatars] = useState<Record<number, string>>({});
  const [internalVolume, setInternalVolume] = useState(DEFAULT_MUSIC_VOLUME);
  const [internalMusicMuted, setInternalMusicMuted] = useState(false);
  const [internalSoundMuted, setInternalSoundMuted] = useState(false);
  const effectiveVolume = musicVolume ?? internalVolume;
  const musicMuted = musicMutedProp ?? internalMusicMuted;
  const soundMuted = soundMutedProp ?? internalSoundMuted;
  const musicMutedRef = useRef(musicMuted);
  musicMutedRef.current = musicMuted;
  const soundMutedRef = useRef(soundMuted);
  soundMutedRef.current = soundMuted;

  const handleVolumeChange = (nextRaw: number) => {
    const nextVol = clampVolume(nextRaw);
    const nextMusicMuted = nextVol <= 0;
    if (onMusicVolumeChange) {
      onMusicVolumeChange(nextVol);
    } else {
      setInternalVolume(nextVol === 0 ? internalVolume || DEFAULT_MUSIC_VOLUME : nextVol);
      setInternalMusicMuted(nextMusicMuted);
      syncBgMusic(nextVol, nextMusicMuted, true);
    }
  };

  const handleToggleMusicMute = () => {
    if (onToggleMusicMute) {
      onToggleMusicMute();
      return;
    }
    setInternalMusicMuted((prev) => {
      const nextMusicMuted = !prev;
      const nextVol =
        !nextMusicMuted && internalVolume <= 0 ? DEFAULT_MUSIC_VOLUME : internalVolume;
      if (!nextMusicMuted) {
        setInternalVolume(nextVol);
      }
      syncBgMusic(nextVol, nextMusicMuted, true);
      return nextMusicMuted;
    });
  };

  const handleToggleSoundMute = () => {
    unlockJokerAudio();
    unlockFirstTrumpAudio();
    if (onToggleSoundMute) {
      onToggleSoundMute();
      return;
    }
    setInternalSoundMuted((prev) => {
      const nextSoundMuted = !prev;
      if (nextSoundMuted) {
        stopJokerSound();
        stopFirstTrumpSound();
      }
      return nextSoundMuted;
    });
  };

  const seenJokerEventRef = useRef<{ roomCode: string; eventId: number }>({
    roomCode: room.roomCode,
    eventId: room.lastJokerEventId ?? 0,
  });

  const seenTrumpEventRef = useRef<{ roomCode: string; eventId: number }>({
    roomCode: room.roomCode,
    eventId: room.lastTrumpEventId ?? 0,
  });

  useEffect(() => {
    if (isPaused) {
      setEmojiDialogMode(null);
      setSurrenderDialogOpen(false);
      setSkipDialogOpen(false);
    }
  }, [isPaused]);

  useEffect(() => {
    const dlg = emojiDialogRef.current;
    if (!dlg) return;
    if (emojiDialogMode !== null && !isPaused) {
      if (!dlg.open && typeof dlg.showModal === 'function') {
        dlg.showModal();
      } else {
        dlg.setAttribute('open', '');
      }
    } else if (dlg.open) {
      if (typeof dlg.close === 'function') {
        dlg.close();
      } else {
        dlg.removeAttribute('open');
      }
    }
  }, [emojiDialogMode, isPaused]);

  const showEmojiBubble = useCallback(
    (
      displaySeatIndex: number,
      emoji: string,
      eventId: number,
      senderSeatIndex?: number,
      recipientSeatIndex?: number | null,
    ) => {
      const prevTimers = emojiTimersRef.current.get(displaySeatIndex);
      if (prevTimers) {
        if (prevTimers.fade) clearTimeout(prevTimers.fade);
        clearTimeout(prevTimers.clear);
      }

      setVisibleEmojis((prev) => ({
        ...prev,
        [displaySeatIndex]: { emoji, eventId, fading: false },
      }));

      // Start the 1.5s directional trail animation when sending to another player's seat.
      if (
        senderSeatIndex !== undefined &&
        recipientSeatIndex !== null &&
        recipientSeatIndex !== undefined &&
        senderSeatIndex !== recipientSeatIndex
      ) {
        if (emojiFlightTimerRef.current) {
          clearTimeout(emojiFlightTimerRef.current);
        }
        setActiveEmojiFlight({
          eventId,
          senderSeatIndex,
          recipientSeatIndex,
          emoji,
        });
        emojiFlightTimerRef.current = setTimeout(() => {
          setActiveEmojiFlight((cur) =>
            cur && cur.eventId === eventId ? null : cur,
          );
          emojiFlightTimerRef.current = null;
        }, EMOJI_FLIGHT_MS);
      }

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (prefersReducedMotion) {
        const clearTimer = setTimeout(() => {
          setVisibleEmojis((prev) => {
            const cur = prev[displaySeatIndex];
            if (!cur || cur.eventId !== eventId) return prev;
            const next = { ...prev };
            delete next[displaySeatIndex];
            return next;
          });
          emojiTimersRef.current.delete(displaySeatIndex);
        }, EMOJI_DISPLAY_MS);
        emojiTimersRef.current.set(displaySeatIndex, { clear: clearTimer });
        return;
      }

      const fadeTimer = setTimeout(() => {
        setVisibleEmojis((prev) => {
          const cur = prev[displaySeatIndex];
          if (!cur || cur.eventId !== eventId) return prev;
          return {
            ...prev,
            [displaySeatIndex]: { ...cur, fading: true },
          };
        });
      }, EMOJI_DISPLAY_MS);

      const clearTimer = setTimeout(() => {
        setVisibleEmojis((prev) => {
          const cur = prev[displaySeatIndex];
          if (!cur || cur.eventId !== eventId) return prev;
          const next = { ...prev };
          delete next[displaySeatIndex];
          return next;
        });
        emojiTimersRef.current.delete(displaySeatIndex);
      }, EMOJI_DISPLAY_MS + EMOJI_FADE_MS);

      emojiTimersRef.current.set(displaySeatIndex, {
        fade: fadeTimer,
        clear: clearTimer,
      });
    },
    [],
  );

  useEffect(() => {
    if (!lastEmojiReaction) return;
    const { senderSeatIndex, recipientSeatIndex, emoji, eventId } =
      lastEmojiReaction;
    // Display targeted emojis right above the recipient's seat (e.g. Player C);
    // table-wide reactions without a recipient display above the sender's seat.
    const displaySeatIndex =
      recipientSeatIndex !== null && recipientSeatIndex !== undefined
        ? recipientSeatIndex
        : senderSeatIndex;

    const recentLocal = lastLocalEmojiRef.current;
    if (
      !isObserver &&
      recentLocal &&
      senderSeatIndex === mySeatIndex &&
      recentLocal.seatIndex === displaySeatIndex &&
      recentLocal.emoji === emoji &&
      Date.now() - recentLocal.atMs < 1800
    ) {
      lastLocalEmojiRef.current = null;
      return;
    }

    showEmojiBubble(
      displaySeatIndex,
      emoji,
      eventId,
      senderSeatIndex,
      recipientSeatIndex,
    );
  }, [lastEmojiReaction, mySeatIndex, showEmojiBubble]);

  useEffect(() => {
    const timersMap = emojiTimersRef.current;
    return () => {
      for (const entry of timersMap.values()) {
        if (entry.fade) clearTimeout(entry.fade);
        clearTimeout(entry.clear);
      }
      timersMap.clear();
      if (emojiFlightTimerRef.current) {
        clearTimeout(emojiFlightTimerRef.current);
      }
      if (cooldownTimerRef.current) {
        clearTimeout(cooldownTimerRef.current);
      }
    };
  }, []);

  const displayedTrick =
    room.phase === 'trick_resolution' && room.lastTrick
      ? room.lastTrick.cards
      : room.currentTrick;

  const trickJokerKeys = displayedTrick
    .filter((play) => play.card.kind === 'joker')
    .map(
      (play) =>
        `${room.roomCode}:${room.roundNumber}:${room.trickNumber}:${play.seatIndex}:${play.card.id}`,
    );

  const hasTrumpInDisplayedTrick =
    room.trumpSuit !== null &&
    (room.phase === 'playing' || room.phase === 'trick_resolution') &&
    displayedTrick.some(
      (play) => play.card.kind === 'standard' && play.card.suit === room.trumpSuit,
    );

  const seenTrickJokersRef = useRef<{
    roomCode: string;
    keys: Set<string>;
  }>({
    roomCode: room.roomCode,
    keys: new Set(trickJokerKeys),
  });

  const seenRoundFirstTrumpRef = useRef<{
    roomCode: string;
    roundNumber: number;
    triggered: boolean;
  }>({
    roomCode: room.roomCode,
    roundNumber: room.roundNumber,
    triggered: hasTrumpInDisplayedTrick,
  });

  // Create/resume AudioContext & unlock looping BGM + SFX assets on first interaction.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleFirstGesture = () => {
      unlockJokerAudio();
      unlockFirstTrumpAudio();
      unlockBgMusic(effectiveVolume, musicMutedRef.current);
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('touchstart', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
    };
    window.addEventListener('pointerdown', handleFirstGesture, { passive: true });
    window.addEventListener('touchstart', handleFirstGesture, { passive: true });
    window.addEventListener('keydown', handleFirstGesture);
    return () => {
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('touchstart', handleFirstGesture);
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

  // Play first-trump sound effect once per round on the first trump card played (controlled by SFX mute, never Music mute).
  useEffect(() => {
    const nextId = room.lastTrumpEventId ?? 0;
    if (seenTrumpEventRef.current.roomCode !== room.roomCode) {
      seenTrumpEventRef.current = { roomCode: room.roomCode, eventId: nextId };
      return;
    }
    if (nextId > seenTrumpEventRef.current.eventId) {
      seenTrumpEventRef.current.eventId = nextId;
      playFirstTrumpSound(soundMutedRef.current);
    }
  }, [room.roomCode, room.lastTrumpEventId]);

  // Fallback detector when connected to a server without lastJokerEventId: play once per newly seen Joker play.
  const trickJokerKeySig = trickJokerKeys.join('|');
  useEffect(() => {
    if (room.lastJokerEventId !== undefined) {
      return;
    }
    if (seenTrickJokersRef.current.roomCode !== room.roomCode) {
      seenTrickJokersRef.current = {
        roomCode: room.roomCode,
        keys: new Set(trickJokerKeys),
      };
      return;
    }
    let hasNewJoker = false;
    for (const key of trickJokerKeys) {
      if (!seenTrickJokersRef.current.keys.has(key)) {
        seenTrickJokersRef.current.keys.add(key);
        hasNewJoker = true;
      }
    }
    if (hasNewJoker) {
      playJokerSound(soundMutedRef.current);
    }
  }, [room.roomCode, room.lastJokerEventId, trickJokerKeySig]);

  // Fallback detector when connected to a server without lastTrumpEventId: play once per round on first trump play.
  useEffect(() => {
    if (room.lastTrumpEventId !== undefined) {
      return;
    }
    const prev = seenRoundFirstTrumpRef.current;
    if (prev.roomCode !== room.roomCode || prev.roundNumber !== room.roundNumber) {
      seenRoundFirstTrumpRef.current = {
        roomCode: room.roomCode,
        roundNumber: room.roundNumber,
        triggered: hasTrumpInDisplayedTrick,
      };
      if (hasTrumpInDisplayedTrick) {
        playFirstTrumpSound(soundMutedRef.current);
      }
      return;
    }
    if (!prev.triggered && hasTrumpInDisplayedTrick) {
      prev.triggered = true;
      playFirstTrumpSound(soundMutedRef.current);
    }
  }, [room.roomCode, room.roundNumber, room.lastTrumpEventId, hasTrumpInDisplayedTrick]);

  const validBidsSig = validBids.join(',');
  useEffect(() => {
    if (!canBidNow || validBids.length === 0) {
      if (selectedBid !== null) {
        setSelectedBid(null);
      }
      return;
    }
    if (selectedBid === null || !validBids.includes(selectedBid)) {
      setSelectedBid(validBids[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canBidNow, room.highestBid, selectedBid, validBidsSig]);

  // Clockwise seats starting with mySeatIndex (You) at bottom centre
  const seatOffsets = Array.from({ length: room.mode }, (_, offset) => offset);

  let currentWinningSeat: number | null = null;
  if (displayedTrick.length > 0 && room.trumpSuit) {
    const isLast = room.trickNumber === room.totalTricks;
    const evalRes = determineTrickWinner(displayedTrick, room.trumpSuit, isLast);
    currentWinningSeat = evalRes.isVoid ? null : evalRes.winnerSeatIndex;
  }

  const isPlayingTurn =
    !isPaused && !isDealing && room.phase === 'playing' && isMyTurn;
  const isLastTrick = room.trickNumber === room.totalTricks;
  const legalMoves = isPlayingTurn
    ? getLegalMoves(visibleMyHand, room.currentTrick, isLastTrick)
    : [];
  const legalSet = new Set(legalMoves.map((c) => c.id));

  const isTwoRowHand = room.mode === 4 && visibleMyHand.length > 7;
  const handRows = isTwoRowHand
    ? [
        visibleMyHand.slice(0, Math.ceil(visibleMyHand.length / 2)),
        visibleMyHand.slice(Math.ceil(visibleMyHand.length / 2)),
      ]
    : [visibleMyHand];

  const isHoldActive =
    !isDealing &&
    room.phase === 'bidding' &&
    room.highestBid !== null &&
    (room.holdUntil != null || room.turnDeadline?.durationMs === HOLD_MS);

  const biddingTeam =
    room.highestBidderSeatIndex !== null
      ? getTeamForSeat(room.highestBidderSeatIndex)
      : null;
  const hasRemainingTricks = room.seats.some((seat) => seat.cardCount > 0);
  const isSkippablePhase =
    room.phase === 'playing' ||
    (room.phase === 'trick_resolution' && hasRemainingTricks);
  const outcomeDecision =
    !isDealing &&
    isSkippablePhase &&
    biddingTeam !== null &&
    room.highestBid !== null
      ? roundOutcomeDecided(room, biddingTeam)
      : { decided: false, met: false };
  const canHostSkipRound =
    !isPaused &&
    Boolean(mySeat?.isHost) &&
    outcomeDecision.decided &&
    Boolean(onSkipRound);
  const skipNoteText = outcomeDecision.met
    ? 'Bid met. Finish the round now?'
    : 'Bid cannot be met. End the round now?';

  const statusLineText = isDealing
    ? `Dealing cards... (${Math.min(effectiveSettled, totalDeckCards)}/${totalDeckCards})`
    : isPaused
      ? `Match paused: surrender vote (${surrenderSecondsLeft}s)`
      : formatStatusLine(room, viewerSeatOrNull, secondsLeft, phaseSecondsLeft);

  const radius = 21;
  const circumference = 2 * Math.PI * radius;
  const clampedPct = Math.max(0, Math.min(100, pct));
  const dashOffset = circumference * (1 - clampedPct / 100);

  return (
    <div
      data-testid="table-screen"
      data-theme={activeTheme}
      className={`table-page theme-${activeTheme} ${isMobile ? 'is-mobile' : ''} ${isTwoRowHand ? 'has-two-row-hand' : ''}`}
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
          <span
            className="score-side team-0"
            data-testid="score-warbringers"
            style={{ color: TEAM_COLORS[0] }}
          >
            <span
              className="team-dot"
              style={{ backgroundColor: TEAM_COLORS[0] }}
              aria-hidden="true"
            />
            {getTeamName(0)} <strong>{room.teamScores[0]}</strong>
          </span>{' '}
          <span className="score-target" data-testid="score-target">
            to 26
          </span>{' '}
          <span
            className="score-side team-1"
            data-testid="score-howlers"
            style={{ color: TEAM_COLORS[1] }}
          >
            {getTeamName(1)} <strong>{room.teamScores[1]}</strong>
            <span
              className="team-dot"
              style={{ backgroundColor: TEAM_COLORS[1] }}
              aria-hidden="true"
            />
          </span>
        </div>

        {isObserver && (
          <span
            className="observing-badge"
            data-testid="observing-badge"
            role="status"
          >
            Observing
          </span>
        )}

        <button
          type="button"
          className="icon-round-btn"
          data-testid="sound-mute-btn"
          aria-label={soundMuted ? 'Unmute sound' : 'Mute sound'}
          aria-pressed={soundMuted}
          title={
            soundMuted
              ? 'Unmute game sound effects (Joker sound)'
              : 'Mute game sound effects (Joker sound)'
          }
          onClick={handleToggleSoundMute}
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

      <div className="table-soundbar-row">
        <SoundBar
          volume={effectiveVolume}
          muted={musicMuted}
          onVolumeChange={handleVolumeChange}
          onToggleMute={handleToggleMusicMute}
        />
      </div>

      <main className="table-stage-wrap" aria-label="Card table">
        {activeTheme === 'cosmic' && (
          <div className="table-backdrop-cosmic" aria-hidden="true">
            <svg className="cosmic-galaxy-orb cosmic-galaxy-tl" viewBox="0 0 120 120">
              <defs>
                <radialGradient id="galaxy-core-1" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#fef3c7" stopOpacity="0.95" />
                  <stop offset="35%" stopColor="#c084fc" stopOpacity="0.65" />
                  <stop offset="75%" stopColor="#4338ca" stopOpacity="0.25" />
                  <stop offset="100%" stopColor="#0e081f" stopOpacity="0" />
                </radialGradient>
              </defs>
              <ellipse cx="60" cy="60" rx="52" ry="26" transform="rotate(-24 60 60)" fill="url(#galaxy-core-1)" />
              <ellipse cx="60" cy="60" rx="34" ry="14" transform="rotate(-24 60 60)" fill="none" stroke="rgba(254, 243, 199, 0.35)" strokeWidth="1.2" />
            </svg>
            <svg className="cosmic-galaxy-orb cosmic-galaxy-br" viewBox="0 0 120 120">
              <ellipse cx="60" cy="60" rx="52" ry="26" transform="rotate(24 60 60)" fill="url(#galaxy-core-1)" />
              <ellipse cx="60" cy="60" rx="34" ry="14" transform="rotate(24 60 60)" fill="none" stroke="rgba(254, 243, 199, 0.35)" strokeWidth="1.2" />
            </svg>
          </div>
        )}
        <div className="felt-oval-arena" ref={arenaRef}>
          {mySeat?.kind === 'human' &&
            room.highestBid !== null &&
            room.highestBidderSeatIndex !== null &&
            getTeamForSeat(room.highestBidderSeatIndex) !== mySeat.team &&
            (room.phase === 'bidding' ||
              room.phase === 'trump_selection' ||
              room.phase === 'playing' ||
              room.phase === 'trick_resolution') && (
              <div className="table-surrender-anchor">
                <button
                  type="button"
                  className="table-surrender-btn"
                  data-testid="surrender-btn"
                  aria-label="Surrender"
                  disabled={isObserver || isDealing || isPaused}
                  title={
                    isObserver
                      ? 'Observers cannot surrender'
                      : isPaused
                        ? 'Surrender vote in progress'
                        : 'Start team surrender vote'
                  }
                  onClick={() => {
                    if (isObserver || isDealing || isPaused) return;
                    setSurrenderDialogOpen(true);
                  }}
                >
                  Sur
                </button>
              </div>
            )}
          <div className="felt-oval-surface" aria-hidden="true">
            <div className="felt-theme-ambient" />
            <div className="felt-theme-smoke-layer" />
            <svg
              className="felt-smoke-plumes-svg"
              viewBox="0 0 360 440"
              preserveAspectRatio="none"
            >
              <defs>
                <filter id="rong-smoke-blur" x="-30%" y="-30%" width="160%" height="160%">
                  <feGaussianBlur stdDeviation="5.5" />
                </filter>
              </defs>
              <g filter="url(#rong-smoke-blur)" fill="none" strokeLinecap="round">
                <path
                  className="smoke-plume smoke-plume-1"
                  d="M92,340 C76,302 114,274 96,236 C82,208 106,184 94,158"
                  stroke="var(--table-smoke-stroke-1, rgba(139, 92, 246, 0.35))"
                  strokeWidth="12"
                />
                <path
                  className="smoke-plume smoke-plume-2"
                  d="M268,346 C284,306 244,278 262,240 C276,210 250,182 264,152"
                  stroke="var(--table-smoke-stroke-2, rgba(56, 189, 248, 0.3))"
                  strokeWidth="12"
                />
                <path
                  className="smoke-plume smoke-plume-3"
                  d="M128,176 C112,146 144,122 126,90 C114,68 134,50 124,34"
                  stroke="var(--table-smoke-stroke-2, rgba(56, 189, 248, 0.28))"
                  strokeWidth="10"
                />
                <path
                  className="smoke-plume smoke-plume-4"
                  d="M232,172 C248,142 216,118 234,86 C246,64 226,48 236,34"
                  stroke="var(--table-smoke-stroke-1, rgba(139, 92, 246, 0.32))"
                  strokeWidth="10"
                />
              </g>
            </svg>
            <svg
              className="felt-neon-rim-svg"
              viewBox="0 0 360 440"
              preserveAspectRatio="none"
            >
              <defs>
                <linearGradient id="rong-oval-neon" x1="0%" y1="35%" x2="100%" y2="65%">
                  <stop offset="0%" stopColor="var(--rim-grad-1, #38bdf8)" />
                  <stop offset="48%" stopColor="var(--rim-grad-2, #6366f1)" />
                  <stop offset="100%" stopColor="var(--rim-grad-3, #e879f9)" />
                </linearGradient>
                <filter id="rong-neon-glow" x="-15%" y="-15%" width="130%" height="130%">
                  <feGaussianBlur stdDeviation="4.5" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>
              {/* Glowing neon ring inside the outer rim */}
              <rect
                x="6"
                y="6"
                width="348"
                height="428"
                rx="174"
                ry="174"
                fill="none"
                stroke="url(#rong-oval-neon)"
                strokeWidth="3.8"
                filter="url(#rong-neon-glow)"
                opacity="0.96"
              />
            </svg>

            {activeTheme === 'cosmic' && (
              <svg className="felt-theme-art felt-cosmic-art" viewBox="0 0 360 440" preserveAspectRatio="xMidYMid slice">
                <defs>
                  <radialGradient id="cosmic-nebula-glow" cx="52%" cy="46%" r="48%">
                    <stop offset="0%" stopColor="#a855f7" stopOpacity="0.34" />
                    <stop offset="52%" stopColor="#38bdf8" stopOpacity="0.16" />
                    <stop offset="100%" stopColor="#0f0726" stopOpacity="0" />
                  </radialGradient>
                </defs>
                <ellipse cx="180" cy="215" rx="150" ry="175" fill="url(#cosmic-nebula-glow)" />
                <g opacity="0.72" fill="none" stroke="#e9d5ff" strokeWidth="1.05">
                  <polyline points="56,155 78,134 96,148 114,124" />
                  <polyline points="244,118 268,136 290,124 306,152" />
                  <polyline points="80,308 108,292 126,318 148,304" />
                  <polyline points="230,296 254,316 278,298 294,318" />
                </g>
                <g fill="#fef3c7">
                  <circle cx="56" cy="155" r="2.4" opacity="0.95" />
                  <circle cx="78" cy="134" r="1.8" opacity="0.82" />
                  <circle cx="96" cy="148" r="2.6" opacity="0.96" />
                  <circle cx="114" cy="124" r="1.6" opacity="0.85" />
                  <circle cx="244" cy="118" r="1.8" opacity="0.88" />
                  <circle cx="268" cy="136" r="2.5" opacity="0.96" />
                  <circle cx="290" cy="124" r="1.7" opacity="0.8" />
                  <circle cx="306" cy="152" r="2.2" opacity="0.92" />
                  <circle cx="80" cy="308" r="2" opacity="0.9" />
                  <circle cx="108" cy="292" r="2.4" opacity="0.96" />
                  <circle cx="126" cy="318" r="1.6" opacity="0.78" />
                  <circle cx="254" cy="316" r="2.5" opacity="0.96" />
                  <circle cx="278" cy="298" r="1.7" opacity="0.86" />
                  <circle cx="180" cy="70" r="2.2" opacity="0.92" />
                  <circle cx="142" cy="205" r="1.8" opacity="0.82" />
                  <circle cx="222" cy="238" r="1.9" opacity="0.88" />
                </g>
              </svg>
            )}

            {activeTheme === 'noir' && (
              <svg className="felt-theme-art felt-noir-art" viewBox="0 0 360 440" preserveAspectRatio="xMidYMid slice">
                <defs>
                  <linearGradient id="noir-beam-grad" x1="88%" y1="4%" x2="20%" y2="88%">
                    <stop offset="0%" stopColor="#f8fafc" stopOpacity="0.34" />
                    <stop offset="48%" stopColor="#cbd5e1" stopOpacity="0.14" />
                    <stop offset="100%" stopColor="#000000" stopOpacity="0" />
                  </linearGradient>
                  <linearGradient id="noir-shadow-cast" x1="25%" y1="45%" x2="80%" y2="95%">
                    <stop offset="0%" stopColor="#020305" stopOpacity="0.68" />
                    <stop offset="70%" stopColor="#020305" stopOpacity="0.38" />
                    <stop offset="100%" stopColor="#020305" stopOpacity="0" />
                  </linearGradient>
                  <linearGradient id="noir-coat-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#181b20" />
                    <stop offset="55%" stopColor="#0a0c0f" />
                    <stop offset="100%" stopColor="#030406" />
                  </linearGradient>
                </defs>

                {/* Dramatic diagonal spotlight shaft */}
                <polygon points="248,6 350,118 148,424 44,344" fill="url(#noir-beam-grad)" />

                {/* Long cast shadow diagonally across table */}
                <polygon
                  points="96,262 152,262 246,412 182,428"
                  fill="url(#noir-shadow-cast)"
                />

                {/* Trench-coat / blazer silhouette with middle-parted hair & shadowed face */}
                <g opacity="0.82">
                  {/* Legs in coat shadow */}
                  <path
                    d="M110,238 L124,238 L138,298 L126,299 Z M132,238 L146,238 L164,296 L151,298 Z"
                    fill="#050608"
                  />
                  {/* Structured overcoat / blazer with lapels & turtleneck */}
                  <path
                    d="M112,130 L126,125 L138,125 L152,130 C162,134 166,143 166,154 L161,244 L95,244 L90,154 C90,143 96,134 112,130 Z"
                    fill="url(#noir-coat-grad)"
                    stroke="rgba(226, 232, 240, 0.16)"
                    strokeWidth="0.9"
                  />
                  {/* Blazer lapels & inner turtleneck */}
                  <polygon points="118,131 128,162 114,174 108,142" fill="#0d0f13" stroke="rgba(203, 213, 225, 0.18)" strokeWidth="0.7" />
                  <polygon points="140,131 130,162 144,174 150,142" fill="#0d0f13" stroke="rgba(203, 213, 225, 0.18)" strokeWidth="0.7" />
                  <path d="M121,123 L137,123 L134,158 L129,165 L124,158 Z" fill="#13161b" />
                  {/* Neck & shadowed face */}
                  <rect x="123" y="114" width="12" height="12" rx="3" fill="#08090c" />
                  <path
                    d="M117,96 C117,84 141,84 141,96 C141,109 135,118 129,119 C123,118 117,109 117,96 Z"
                    fill="#0a0b0e"
                  />
                  {/* Deep shadowed eye hollows */}
                  <ellipse cx="124.5" cy="100" rx="3.1" ry="2.1" fill="#020304" />
                  <ellipse cx="133.5" cy="100" rx="3.1" ry="2.1" fill="#020304" />
                  {/* Middle-parted curtain hair with subtle silver rim light */}
                  <path
                    d="M129,80 C119,80 113,88 114,102 C116,96 121,90 127,89 C125,94 126,99 128,103 C128,96 129,91 129,87 C129,91 130,96 130,103 C132,99 133,94 131,89 C137,90 142,96 144,102 C145,88 139,80 129,80 Z"
                    fill="#525866"
                    stroke="rgba(226, 232, 240, 0.38)"
                    strokeWidth="0.7"
                  />
                </g>

                {/* Victorian filigree side & top/bottom ornaments */}
                <g fill="none" stroke="rgba(226, 232, 240, 0.44)" strokeWidth="1.25">
                  <path d="M22,196 Q38,220 22,244 M27,208 Q44,220 27,232" />
                  <path d="M338,196 Q322,220 338,244 M333,208 Q316,220 333,232" />
                  <path d="M158,28 Q180,40 202,28 M158,412 Q180,400 202,412" />
                </g>
              </svg>
            )}

            {activeTheme === 'cyber' && (
              <svg className="felt-theme-art felt-cyber-art" viewBox="0 0 360 440" preserveAspectRatio="none">
                <g fill="none" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline className="cyber-chevron-l" points="40,206 24,220 40,234" stroke="#38bdf8" opacity="0.95" />
                  <polyline className="cyber-chevron-r" points="320,206 336,220 320,234" stroke="#e879f9" opacity="0.95" />
                </g>
              </svg>
            )}

            {activeTheme === 'toxic' && (
              <svg className="felt-theme-art felt-toxic-art" viewBox="-140 -140 280 280">
                {/* Large authentic biohazard emblem visible around center Bid ring */}
                <g className="toxic-biohazard-emblem">
                  <g fill="none" stroke="#030705" strokeWidth="14" opacity="0.62">
                    <circle cx="0" cy="-48" r="38" />
                    <circle cx="-41.5" cy="24" r="38" />
                    <circle cx="41.5" cy="24" r="38" />
                  </g>
                  <g fill="none" stroke="rgba(74, 222, 128, 0.28)" strokeWidth="2.4">
                    <circle cx="0" cy="-48" r="38" />
                    <circle cx="-41.5" cy="24" r="38" />
                    <circle cx="41.5" cy="24" r="38" />
                    <circle cx="0" cy="0" r="56" strokeDasharray="10 14" />
                  </g>
                </g>
                {/* Surface cracks radiating from bezel */}
                <g fill="none" stroke="#020504" strokeWidth="2.2" opacity="0.72" strokeLinecap="round">
                  <path d="M-126,-78 L-94,-52 L-76,-60 L-56,-34" />
                  <path d="M124,-62 L92,-44 L74,-22" />
                  <path d="M-118,64 L-84,48 L-62,68" />
                  <path d="M116,74 L84,52 L64,66" />
                </g>
              </svg>
            )}

            {(activeTheme === 'default' || activeTheme === 'cyber') && (
              <svg
                className="felt-mandala-svg"
                viewBox="-120 -120 240 240"
              >
                <g fill="none" stroke="var(--mandala-stroke-1, #c026d3)" strokeWidth="1.05" opacity="0.28">
                  <circle r="92" />
                  <circle r="72" strokeDasharray="3 4" />
                  <circle r="52" />
                  {Array.from({ length: 12 }, (_, idx) => {
                    const deg = idx * 30;
                    return (
                      <g key={idx} transform={`rotate(${deg})`}>
                        <path d="M 0 -28 Q 22 -58 0 -92 Q -22 -58 0 -28 Z" />
                        <path d="M 0 -18 Q 14 -42 0 -68 Q -14 -42 0 -18 Z" stroke="var(--mandala-stroke-2, #ec4899)" />
                      </g>
                    );
                  })}
                </g>
              </svg>
            )}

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
            const isMe = !isObserver && seat.seatIndex === mySeatIndex;
            const slot = getTableSlot(offset, room.mode);
            const seatBidStatus =
              room.phase === 'bidding'
                ? getSeatBidStatus(room.bidHistory, seat.seatIndex)
                : null;
            const seatSubmittedBid =
              seatBidStatus && typeof seatBidStatus.bid === 'number'
                ? seatBidStatus.bid
                : null;
            const seatPassed = seatBidStatus?.bid === 'skip';
            const isHeldBidder =
              isHoldActive && room.highestBidderSeatIndex === seat.seatIndex;
            const active =
              !isPaused &&
              !isDealing &&
              (isHeldBidder ||
                (room.phase !== 'bidding' &&
                  room.currentTurnSeatIndex === seat.seatIndex));
            const isLeadingBidder =
              room.highestBid !== null &&
              room.highestBidderSeatIndex === seat.seatIndex;
            const shownBidAmount =
              room.phase === 'bidding'
                ? seatSubmittedBid
                : isLeadingBidder
                  ? room.highestBid
                  : null;
            const displayName = isMe ? 'You' : seat.name;
            const initial = displayName.trim().charAt(0).toUpperCase() || 'P';
            const seatAvatar = localSeatAvatars[seat.seatIndex] ?? seat.avatar;
            const canTapEmojiTarget =
              !isObserver && !isPaused && !isMe && seat.kind !== 'empty';
            const canTapAvatar = isMe || canTapEmojiTarget;
            const cardCount = isDealing
              ? (dealtCountsBySeat[seat.seatIndex] ?? 0)
              : isMe && room.myHand.length > 0
                ? room.myHand.length
                : seat.cardCount;

            return (
              <div
                key={seat.seatIndex}
                data-testid={`table-seat-${seat.seatIndex + 1}`}
                data-slot={slot}
                data-team={getTeamName(seat.team)}
                className={`table-seat seat-slot-${slot} team-${seat.team} ${active ? 'active-turn' : ''} ${isLeadingBidder ? 'is-bidder' : ''}`}
              >
                {shownBidAmount !== null && (
                  <span
                    className={`seat-bidder-badge ${isLeadingBidder ? '' : 'is-other-bid'}`}
                    data-testid={`bidder-badge-${seat.seatIndex + 1}`}
                  >
                    Bid {shownBidAmount}
                  </span>
                )}
                {shownBidAmount === null && seatPassed && (
                  <span
                    className="seat-passed-badge"
                    data-testid={`passed-badge-${seat.seatIndex + 1}`}
                  >
                    Pass
                  </span>
                )}

                {visibleEmojis[seat.seatIndex] && (
                  <div
                    key={visibleEmojis[seat.seatIndex].eventId}
                    className={`seat-emoji-bubble ${visibleEmojis[seat.seatIndex].fading ? 'is-fading' : ''}`}
                    data-testid={`seat-emoji-${seat.seatIndex + 1}`}
                    aria-label={`Emoji ${visibleEmojis[seat.seatIndex].emoji}`}
                  >
                    <span className="seat-emoji-glow" aria-hidden="true" />
                    <span
                      className="seat-emoji-sparkle seat-emoji-sparkle-l"
                      aria-hidden="true"
                    >
                      ✦
                    </span>
                    <span
                      className="seat-emoji-sparkle seat-emoji-sparkle-r"
                      aria-hidden="true"
                    >
                      ✦
                    </span>
                    <span className="seat-emoji-char">
                      {visibleEmojis[seat.seatIndex].emoji}
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={!canTapAvatar}
                  className={`table-seat-avatar team-${seat.team} ${active ? 'is-active' : ''} ${canTapAvatar ? 'is-editable-avatar' : ''}`}
                  data-testid={`table-avatar-btn-${seat.seatIndex + 1}`}
                  style={{ borderColor: getTeamColor(seat.team) }}
                  aria-label={
                    isMe
                      ? `Change avatar for ${displayName}`
                      : canTapEmojiTarget
                        ? `Send emoji to ${displayName}`
                        : displayName
                  }
                  title={
                    isMe
                      ? 'Tap to change avatar or photo'
                      : canTapEmojiTarget
                        ? `Tap to send emoji to ${displayName}`
                        : displayName
                  }
                  onClick={() => {
                    if (isMe) {
                      setAvatarSeatToEdit(seat.seatIndex);
                    } else if (canTapEmojiTarget) {
                      const now = Date.now();
                      if (now - lastEmojiSentAtRef.current < 3000) {
                        setEmojiCooldownMsg('Wait a moment');
                        if (cooldownTimerRef.current) clearTimeout(cooldownTimerRef.current);
                        cooldownTimerRef.current = setTimeout(() => {
                          setEmojiCooldownMsg(null);
                        }, 1500);
                        return;
                      }
                      setEmojiCooldownMsg(null);
                      setEmojiDialogMode({
                        kind: 'target',
                        recipientSeatIndex: seat.seatIndex,
                        recipientName: displayName,
                      });
                    }
                  }}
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
                  <AvatarGraphic
                    avatar={seatAvatar}
                    alt={displayName}
                    fallbackInitials={initial}
                  />
                </button>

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
              const isMe = !isObserver && play.seatIndex === mySeatIndex;
              const playOffset =
                (play.seatIndex - mySeatIndex + room.mode) % room.mode;
              const slot = getTableSlot(playOffset, room.mode);
              const isLastPlayed = idx === displayedTrick.length - 1;
              const winning = currentWinningSeat === play.seatIndex;
              const ownerLabel = isMe ? 'You' : (seat?.name ?? `Seat ${play.seatIndex + 1}`);
              const playTeam = seat?.team ?? getTeamForSeat(play.seatIndex);
              const playTeamColor = getTeamColor(playTeam);

              const isJoker = play.card.kind === 'joker';

              return (
                <div
                  key={`${play.seatIndex}-${play.card.id}`}
                  data-testid={`played-card-seat-${play.seatIndex + 1}`}
                  data-slot={slot}
                  data-team={getTeamName(playTeam)}
                  className={`played-trick-card played-slot-${slot} team-${playTeam} ${isLastPlayed ? 'is-last-played' : ''} ${winning ? 'is-winning-card' : ''} ${isJoker ? 'is-joker-card' : ''}`}
                >
                  <div className="played-card-smoke-wrap">
                    <div
                      className="played-card-frame"
                      data-testid={`played-card-frame-${play.seatIndex + 1}`}
                      style={{ borderColor: playTeamColor }}
                    >
                      <Card
                        face={play.card}
                        size={isMobile ? 56 : 60}
                        className={isJoker ? 'is-joker-card' : undefined}
                        isTrump={
                          play.card.kind === 'standard' &&
                          play.card.suit === room.trumpSuit
                        }
                      />
                    </div>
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
            {!isDealing &&
              room.phase === 'bidding' &&
              !isHoldActive &&
              activeDeadline && (
              <svg
                className="turn-ring center-bidding-ring"
                data-testid="bidding-timer-ring"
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
              aria-label={`Tricks: ${getTeamName(0)} ${room.teamTricks[0]}, ${getTeamName(1)} ${room.teamTricks[1]}`}
            >
              <span className="trick-num team-0">{room.teamTricks[0]}</span>
              <span className="trick-sep"> - </span>
              <span className="trick-num team-1">{room.teamTricks[1]}</span>
            </span>
          </div>

          {/* Center Stacked Deck + Flying Cards during active dealing sequence */}
          {isDealing && remainingDeckCards > 0 && (() => {
            const deckLayers = Math.max(
              1,
              Math.min(8, Math.ceil((remainingDeckCards / Math.max(1, totalDeckCards)) * 8)),
            );
            return (
              <div
                className="dealing-deck-stack"
                data-testid="dealing-deck-stack"
                data-remaining={remainingDeckCards}
                aria-label={`${remainingDeckCards} cards remaining in deck`}
              >
                {Array.from({ length: deckLayers }, (_, layerIdx) => {
                  const offsetPx = (deckLayers - 1 - layerIdx) * 1.8;
                  return (
                    <div
                      key={layerIdx}
                      className="deck-layer-card"
                      style={{
                        transform: `translate(${offsetPx * 0.5}px, ${-offsetPx}px)`,
                      }}
                    >
                      {layerIdx === deckLayers - 1 ? (
                        <CardBack size={isMobile ? 52 : 64} theme={activeTheme} />
                      ) : (
                        <div className="deck-edge-slice" />
                      )}
                    </div>
                  );
                })}
                <span className="deck-remaining-pill" data-testid="deck-remaining-count">
                  {remainingDeckCards}
                </span>
              </div>
            );
          })()}

          {isDealing && activeDealingCards.length > 0 && (
            <div className="dealing-flight-layer" aria-hidden="true">
              {activeDealingCards.map((step) => {
                const slot = getTableSlot(step.offsetFromMe, room.mode);
                const arc = getDealArcGeometry(
                  slot,
                  step.roundCardIndex,
                  arenaSize.width,
                  arenaSize.height,
                );
                const flightStyle = {
                  '--deal-mid-x': `${arc.midX.toFixed(1)}px`,
                  '--deal-mid-y': `${arc.midY.toFixed(1)}px`,
                  '--deal-end-x': `${arc.endX.toFixed(1)}px`,
                  '--deal-end-y': `${arc.endY.toFixed(1)}px`,
                  '--deal-mid-rot': `${arc.midRot}deg`,
                  '--deal-end-rot': `${arc.endRot}deg`,
                  '--deal-flight-ms': `${resolvedDealConfig.flightDurationMs}ms`,
                } as CSSProperties;

                return (
                  <div
                    key={`deal-step-${step.stepIndex}`}
                    data-testid={`dealing-card-${step.stepIndex}`}
                    data-target-seat={step.seatIndex + 1}
                    data-target-slot={slot}
                    className="dealing-flight-card"
                    style={flightStyle}
                  >
                    <CardBack size={isMobile ? 42 : 52} theme={activeTheme} />
                  </div>
                );
              })}
            </div>
          )}

          {activeEmojiFlight && (() => {
            const fromOffset =
              (activeEmojiFlight.senderSeatIndex - mySeatIndex + room.mode) % room.mode;
            const toOffset =
              (activeEmojiFlight.recipientSeatIndex - mySeatIndex + room.mode) % room.mode;
            const fromSlot = getTableSlot(fromOffset, room.mode);
            const toSlot = getTableSlot(toOffset, room.mode);
            const w = Math.max(240, arenaSize.width);
            const h = Math.max(240, arenaSize.height);
            const arc = getEmojiArcGeometry(fromSlot, toSlot, w, h, isMobile);
            const senderName =
              activeEmojiFlight.senderSeatIndex === mySeatIndex
                ? 'You'
                : (room.seats[activeEmojiFlight.senderSeatIndex]?.name ?? 'Player');
            const recipientName =
              activeEmojiFlight.recipientSeatIndex === mySeatIndex
                ? 'You'
                : (room.seats[activeEmojiFlight.recipientSeatIndex]?.name ?? 'Player');
            const gradId = `emoji-trail-grad-${activeEmojiFlight.eventId}`;
            const blurId = `emoji-trail-blur-${activeEmojiFlight.eventId}`;

            return (
              <div
                key={`emoji-flight-${activeEmojiFlight.eventId}`}
                className="emoji-flight-layer"
                data-testid="emoji-flight-layer"
                data-from-seat={activeEmojiFlight.senderSeatIndex + 1}
                data-to-seat={activeEmojiFlight.recipientSeatIndex + 1}
                aria-hidden="true"
              >
                <svg
                  className="emoji-flight-svg"
                  viewBox={`0 0 ${w} ${h}`}
                  preserveAspectRatio="none"
                >
                  <defs>
                    <linearGradient
                      id={gradId}
                      gradientUnits="userSpaceOnUse"
                      x1={arc.x1}
                      y1={arc.y1}
                      x2={arc.x2}
                      y2={arc.y2}
                    >
                      <stop offset="0%" stopColor="#fde68a" stopOpacity="0.18" />
                      <stop offset="55%" stopColor="#f59e0b" stopOpacity="0.82" />
                      <stop offset="100%" stopColor="#fef08a" stopOpacity="1" />
                    </linearGradient>
                    <filter id={blurId} x="-20%" y="-20%" width="140%" height="140%">
                      <feGaussianBlur stdDeviation="4.5" />
                    </filter>
                  </defs>

                  {/* Sender golden radial launch burst */}
                  <circle
                    cx={arc.x1}
                    cy={arc.y1}
                    r="26"
                    className="emoji-flight-origin-burst"
                  />

                  {/* Outer soft golden ribbon glow */}
                  <path
                    d={arc.path}
                    fill="none"
                    stroke={`url(#${gradId})`}
                    strokeWidth="11"
                    strokeLinecap="round"
                    filter={`url(#${blurId})`}
                    pathLength={1}
                    className="emoji-flight-glow-path"
                  />

                  {/* Crisp bright golden comet trail */}
                  <path
                    d={arc.path}
                    fill="none"
                    stroke={`url(#${gradId})`}
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    pathLength={1}
                    className="emoji-flight-core-path"
                  />

                  {/* Trailing sparkles along the curve */}
                  {arc.sparkles.map((sp, sIdx) => (
                    <circle
                      key={sIdx}
                      cx={sp.x}
                      cy={sp.y}
                      r={sp.size}
                      className="emoji-flight-spark-dot"
                      style={{ animationDelay: `${sIdx * 120}ms` }}
                    />
                  ))}

                  {/* Traveling golden star core along the curve */}
                  <g className="emoji-flight-comet">
                    <animateMotion
                      dur="0.78s"
                      fill="freeze"
                      path={arc.path}
                    />
                    <path
                      d="M0,-10 L2.6,-2.6 L10,0 L2.6,2.6 L0,10 L-2.6,2.6 L-10,0 L-2.6,-2.6 Z"
                      fill="#fef08a"
                      stroke="#f59e0b"
                      strokeWidth="1"
                    />
                  </g>

                  {/* Target arrival starburst */}
                  <g transform={`translate(${arc.x2.toFixed(1)}, ${arc.y2.toFixed(1)})`}>
                    <circle r="24" className="emoji-flight-impact-ring" />
                    <path
                      d="M0,-15 L3.6,-3.6 L15,0 L3.6,3.6 L0,15 L-3.6,3.6 L-15,0 L-3.6,-3.6 Z"
                      className="emoji-flight-impact-star"
                    />
                  </g>
                </svg>

                <span
                  className="emoji-flight-label"
                  data-testid="emoji-flight-label"
                >
                  {senderName} → {recipientName} {activeEmojiFlight.emoji}
                </span>
              </div>
            );
          })()}
        </div>

        <div className="table-emoji-anchor">
          {emojiCooldownMsg && (
            <span
              className="emoji-cooldown-notice"
              data-testid="emoji-cooldown-notice"
              role="status"
            >
              {emojiCooldownMsg}
            </span>
          )}
          <button
            type="button"
            className="table-emoji-trigger"
            data-testid="emoji-trigger-btn"
            aria-label="Send emoji to table"
            title={
              isObserver
                ? 'Observers cannot send emoji'
                : isPaused
                  ? 'Surrender vote in progress'
                  : 'Send emoji to table'
            }
            disabled={isObserver || isPaused}
            onClick={() => {
              if (isObserver || isPaused) return;
              const now = Date.now();
              if (now - lastEmojiSentAtRef.current < 3000) {
                setEmojiCooldownMsg('Wait a moment');
                if (cooldownTimerRef.current) clearTimeout(cooldownTimerRef.current);
                cooldownTimerRef.current = setTimeout(() => {
                  setEmojiCooldownMsg(null);
                }, 1500);
                return;
              }
              setEmojiCooldownMsg(null);
              setEmojiDialogMode({ kind: 'broadcast' });
            }}
          >
            🫡
          </button>
        </div>
      </main>

      <div className="table-status-row">
        <p
          className="table-status-line"
          data-testid="table-status-line"
          aria-live="polite"
        >
          {statusLineText}
          {!isDealing &&
          !isHoldActive &&
          room.phase !== 'number_only_check' &&
          room.phase !== 'bidding' &&
          (isMyTurn || canBidNow) &&
          activeDeadline
            ? ` (${secondsLeft}s)`
            : ''}
        </p>
        {room.phase === 'trick_resolution' && room.lastTrick?.deadlock && (
          <span
            className="deadlock-notice"
            data-testid="deadlock-notice"
            role="status"
          >
            Joker lead, no winner, no score
          </span>
        )}
      </div>

      <section className="hand-dock" aria-label="Your hand">
        {isPaused && surrenderVote && (
          <div
            className="surrender-vote-panel"
            data-testid="surrender-vote-panel"
            role="region"
            aria-label="Surrender vote"
          >
            <div className="surrender-vote-head">
              <span>Match paused: surrender vote</span>
              <span
                className="surrender-vote-countdown"
                data-testid="surrender-countdown"
              >
                {surrenderSecondsLeft}s
              </span>
            </div>
            <p className="surrender-vote-sub">
              <strong style={{ color: getTeamColor(surrenderVote.team) }}>
                {getTeamName(surrenderVote.team)}
              </strong>{' '}
              vote to surrender this round:
            </p>
            <div className="surrender-vote-members" data-testid="surrender-member-list">
              {Object.keys(surrenderVote.votes)
                .map(Number)
                .sort((a, b) => a - b)
                .map((seatIdx) => {
                  const v = surrenderVote.votes[seatIdx];
                  const memberSeat = room.seats[seatIdx];
                  const memberName =
                    seatIdx === mySeatIndex
                      ? 'You'
                      : (memberSeat?.name ?? `Seat ${seatIdx + 1}`);
                  const label =
                    v === 'yes' ? 'Yes' : v === 'no' ? 'No' : 'Waiting';
                  const badgeClass =
                    v === 'yes'
                      ? 'vote-badge-yes'
                      : v === 'no'
                        ? 'vote-badge-no'
                        : 'vote-badge-waiting';
                  return (
                    <span
                      key={seatIdx}
                      className="surrender-vote-chip"
                      data-testid={`surrender-vote-seat-${seatIdx + 1}`}
                    >
                      <span>{memberName}:</span>
                      <span className={badgeClass}>{label}</span>
                    </span>
                  );
                })}
            </div>
            {!isObserver &&
              mySeat?.team === surrenderVote.team &&
              mySeat?.kind === 'human' &&
              surrenderVote.votes[mySeatIndex] === 'pending' && (
              <div className="surrender-vote-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  data-testid="surrender-vote-yes"
                  onClick={() => onCastSurrenderVote?.('yes')}
                >
                  Yes
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  data-testid="surrender-vote-no"
                  onClick={() => onCastSurrenderVote?.('no')}
                >
                  No
                </button>
              </div>
            )}
          </div>
        )}

        {canHostSkipRound && (
          <div
            className="skip-round-banner"
            data-testid="skip-round-banner"
            role="region"
            aria-label="Early round skip"
          >
            <span className="skip-round-note" data-testid="skip-round-note">
              {skipNoteText}
            </span>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => setSkipDialogOpen(true)}
            >
              Skip round
            </button>
          </div>
        )}

        {canBidNow && (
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
                    disabled={isPaused || !allowed}
                    aria-pressed={selectedBid === val}
                    onClick={() => {
                      if (!isPaused) setSelectedBid(val);
                    }}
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
                disabled={isPaused || selectedBid === null}
                onClick={() => {
                  if (!isPaused && !isDealing && selectedBid !== null) {
                    onPlaceBid(selectedBid);
                  }
                }}
              >
                Bid
              </button>
              <button
                type="button"
                className="btn"
                disabled={isPaused || room.highestBidderSeatIndex === mySeatIndex}
                onClick={() => {
                  if (!isPaused && !isDealing) {
                    onPlaceBid('skip');
                  }
                }}
              >
                Pass
              </button>
            </div>
          </div>
        )}

        {!isDealing && room.phase === 'trump_selection' && isMyTurn && (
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
                  disabled={isPaused}
                  style={{
                    color: SUIT_META[suit].isRed ? '#fda4af' : '#f8fafc',
                  }}
                  onClick={() => {
                    if (!isPaused) onSelectTrump(suit);
                  }}
                >
                  <span aria-hidden="true">{SUIT_META[suit].symbol}</span>
                  <span>{SUIT_META[suit].label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {isObserver ? (
          <div
            className="observer-hand-notice"
            data-testid="observer-hand-disabled"
            aria-label="Observer view"
          >
            Observing — face-down cards only
          </div>
        ) : (
          <div
            key={`hand-rd-${room.roundNumber}`}
            className={isTwoRowHand ? 'hand-cards-two-rows' : 'hand-cards-single-row'}
            data-testid={isTwoRowHand ? 'hand-two-rows' : 'hand-single-row'}
          >
          {handRows.map((rowCards, rowIdx) => (
            <div
              key={`row-${rowIdx}`}
              data-testid={isTwoRowHand ? `hand-row-${rowIdx + 1}` : undefined}
              className={`hand-cards-fan ${isTwoRowHand ? (rowIdx === 0 ? 'hand-row-top' : 'hand-row-bottom') : ''} ${isDealing ? 'is-dealing-hand' : 'hand-deal-anim'} ${isPlayingTurn ? 'is-my-play-turn' : ''}`.trim()}
            >
              {rowCards.map((card, idx) => {
                const isLegal = !isPaused && isPlayingTurn && legalSet.has(card.id);
                const isDisabled = isPaused || !isPlayingTurn || !isLegal;
                const mid = (rowCards.length - 1) / 2;
                const offsetFromMid = idx - mid;
                const angle = offsetFromMid * (isMobile ? 3 : 1.6);
                const arcY = isMobile
                  ? Math.pow(Math.abs(offsetFromMid), 1.5) * 1.1
                  : Math.pow(Math.abs(offsetFromMid), 1.6) * 0.9;
                return (
                  <Card
                    key={card.id}
                    face={card}
                    size={isMobile ? 75 : 66}
                    interactive
                    playable={isLegal}
                    disabled={isDisabled}
                    className={[
                      card.kind === 'joker' ? 'is-joker-card' : '',
                      isDealing ? 'dealt-card-arrive' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    isTrump={
                      card.kind === 'standard' && card.suit === room.trumpSuit
                    }
                    style={{
                      transform: `translateY(${arcY.toFixed(1)}px) rotate(${angle.toFixed(1)}deg)`,
                    }}
                    onClick={() => {
                      if (!isPaused && !isDealing && isLegal) {
                        onPlayCard(card.id);
                      }
                    }}
                  />
                );
              })}
            </div>
          ))}
        </div>
        )}
      </section>

      <AvatarPickerDialog
        open={avatarSeatToEdit !== null}
        title={
          avatarSeatToEdit !== null
            ? `Avatar for ${
                avatarSeatToEdit === mySeatIndex
                  ? 'You'
                  : (room.seats[avatarSeatToEdit]?.name ?? `Seat ${avatarSeatToEdit + 1}`)
              }`
            : 'Choose Player Avatar'
        }
        currentAvatar={
          avatarSeatToEdit !== null
            ? (localSeatAvatars[avatarSeatToEdit] ??
              room.seats[avatarSeatToEdit]?.avatar)
            : undefined
        }
        onClose={() => setAvatarSeatToEdit(null)}
        onSelectAvatar={(nextAvatar) => {
          if (avatarSeatToEdit !== null) {
            setLocalSeatAvatars((prev) => ({
              ...prev,
              [avatarSeatToEdit]: nextAvatar,
            }));
            onSetSeatAvatar?.(nextAvatar, avatarSeatToEdit);
          }
          setAvatarSeatToEdit(null);
        }}
      />

      {biddingTeam !== null && (
        <SkipRoundDialog
          open={canHostSkipRound && skipDialogOpen}
          met={outcomeDecision.met}
          biddingTeamName={getTeamName(biddingTeam)}
          bidAmount={room.highestBid}
          onConfirm={() => {
            onSkipRound?.();
            setSkipDialogOpen(false);
          }}
          onClose={() => setSkipDialogOpen(false)}
        />
      )}

      <SurrenderConfirmDialog
        open={!isPaused && surrenderDialogOpen}
        onConfirm={() => {
          onStartSurrender?.();
          setSurrenderDialogOpen(false);
        }}
        onClose={() => setSurrenderDialogOpen(false)}
      />

      <NumberOnlyDecisionDialog
        open={
          !isDealing &&
          room.phase === 'number_only_check' &&
          room.numberOnlySeatIndex === mySeatIndex
        }
        secondsLeft={secondsLeft}
        handSize={room.myHand.length > 0 ? room.myHand.length : room.mode === 6 ? 9 : 13}
        onDismiss={() => onNumberOnlyDecision?.('dismiss')}
        onCancel={() => onNumberOnlyDecision?.('cancel')}
      />

      <dialog
        ref={emojiDialogRef}
        className="rong-modal emoji-picker-dialog"
        data-testid={
          emojiDialogMode?.kind === 'target'
            ? 'emoji-target-dialog'
            : 'emoji-broadcast-dialog'
        }
        aria-label={
          emojiDialogMode?.kind === 'target'
            ? `Send to ${emojiDialogMode.recipientName}`
            : 'Send emoji'
        }
        onCancel={(e) => {
          e.preventDefault();
          setEmojiDialogMode(null);
        }}
      >
        <div className="rong-modal-head">
          <h3>
            {emojiDialogMode?.kind === 'target'
              ? `Send to ${emojiDialogMode.recipientName}`
              : 'Send emoji to table'}
          </h3>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => setEmojiDialogMode(null)}
          >
            Close
          </button>
        </div>

        <div className="emoji-step-panel">
          <div className="emoji-target-pills" role="group" aria-label="Target player">
            <button
              type="button"
              className={`emoji-target-pill ${emojiDialogMode?.kind === 'broadcast' ? 'is-selected' : ''}`}
              onClick={() => setEmojiDialogMode({ kind: 'broadcast' })}
            >
              Table
            </button>
            {room.seats
              .filter((s) => s.seatIndex !== mySeatIndex && s.kind !== 'empty')
              .map((s) => {
                const selected =
                  emojiDialogMode?.kind === 'target' &&
                  emojiDialogMode.recipientSeatIndex === s.seatIndex;
                return (
                  <button
                    key={s.seatIndex}
                    type="button"
                    className={`emoji-target-pill ${selected ? 'is-selected' : ''}`}
                    onClick={() =>
                      setEmojiDialogMode({
                        kind: 'target',
                        recipientSeatIndex: s.seatIndex,
                        recipientName: s.name,
                      })
                    }
                  >
                    {s.name}
                  </button>
                );
              })}
          </div>

          <div className="emoji-grid" data-testid="emoji-grid">
            {FIXED_EMOJI_LIST.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="emoji-choice-btn"
                data-testid={`emoji-choice-${emoji}`}
                aria-label={`Send ${emoji}`}
                onClick={() => {
                  if (!emojiDialogMode) return;
                  const now = Date.now();
                  if (now - lastEmojiSentAtRef.current < 3000) {
                    setEmojiCooldownMsg('Wait a moment');
                    setEmojiDialogMode(null);
                    if (cooldownTimerRef.current) clearTimeout(cooldownTimerRef.current);
                    cooldownTimerRef.current = setTimeout(() => {
                      setEmojiCooldownMsg(null);
                    }, 1500);
                    return;
                  }
                  lastEmojiSentAtRef.current = now;
                  const displaySeat =
                    emojiDialogMode.kind === 'target'
                      ? emojiDialogMode.recipientSeatIndex
                      : mySeatIndex;
                  lastLocalEmojiRef.current = {
                    seatIndex: displaySeat,
                    emoji,
                    atMs: now,
                  };
                  localEmojiSeqRef.current += 1;
                  showEmojiBubble(
                    displaySeat,
                    emoji,
                    -localEmojiSeqRef.current,
                    mySeatIndex,
                    emojiDialogMode.kind === 'target'
                      ? emojiDialogMode.recipientSeatIndex
                      : null,
                  );
                  if (emojiDialogMode.kind === 'target') {
                    onSendEmoji?.(
                      'broadcast',
                      emoji,
                      emojiDialogMode.recipientSeatIndex,
                    );
                  } else {
                    onSendEmoji?.('broadcast', emoji);
                  }
                  setEmojiDialogMode(null);
                }}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      </dialog>
    </div>
  );
}
