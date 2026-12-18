import { useId, type CSSProperties } from 'react';
import type { Card as CardModel, Rank, Suit } from '@rong/shared';

export type CardSize = 'xs' | 'sm' | 'md' | 'lg' | number;

const SIZE_PX: Record<'xs' | 'sm' | 'md' | 'lg', number> = {
  xs: 42,
  sm: 56,
  md: 76,
  lg: 104,
};

export const SUIT_META: Record<
  Suit,
  { label: string; symbol: string; color: string; isRed: boolean }
> = {
  spade: { label: 'Spades', symbol: '♠', color: '#141821', isRed: false },
  heart: { label: 'Hearts', symbol: '♥', color: '#c81e2b', isRed: true },
  diamond: { label: 'Diamonds', symbol: '♦', color: '#c81e2b', isRed: true },
  club: { label: 'Clubs', symbol: '♣', color: '#141821', isRed: false },
};

type PipCoord = readonly [x: number, y: number, flip?: boolean];

const PIP_LAYOUTS: Record<
  '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10',
  readonly PipCoord[]
> = {
  '2': [
    [50, 30],
    [50, 110, true],
  ],
  '3': [
    [50, 30],
    [50, 70],
    [50, 110, true],
  ],
  '4': [
    [35, 30],
    [65, 30],
    [35, 110, true],
    [65, 110, true],
  ],
  '5': [
    [35, 30],
    [65, 30],
    [50, 70],
    [35, 110, true],
    [65, 110, true],
  ],
  '6': [
    [35, 30],
    [65, 30],
    [35, 70],
    [65, 70],
    [35, 110, true],
    [65, 110, true],
  ],
  '7': [
    [35, 30],
    [65, 30],
    [50, 50],
    [35, 70],
    [65, 70],
    [35, 110, true],
    [65, 110, true],
  ],
  '8': [
    [35, 30],
    [65, 30],
    [50, 50],
    [35, 70],
    [65, 70],
    [50, 90, true],
    [35, 110, true],
    [65, 110, true],
  ],
  '9': [
    [35, 28],
    [65, 28],
    [35, 56],
    [65, 56],
    [50, 70],
    [35, 84, true],
    [65, 84, true],
    [35, 112, true],
    [65, 112, true],
  ],
  '10': [
    [35, 28],
    [65, 28],
    [50, 42],
    [35, 56],
    [65, 56],
    [35, 84, true],
    [65, 84, true],
    [50, 98, true],
    [35, 112, true],
    [65, 112, true],
  ],
};

function SuitPath({
  suit,
  color,
  x,
  y,
  scale = 1,
  flip = false,
  testId,
}: {
  suit: Suit;
  color: string;
  x: number;
  y: number;
  scale?: number;
  flip?: boolean;
  testId?: string;
}) {
  const transform = `translate(${x}, ${y}) rotate(${flip ? 180 : 0}) scale(${scale})`;

  if (suit === 'heart') {
    return (
      <path
        data-testid={testId}
        transform={transform}
        fill={color}
        d="M0 7 C-1.5 4.8 -7.5 1.8 -7.5 -2.6 C-7.5 -5.8 -4.8 -7.6 -2.2 -7.6 C-0.8 -7.6 0 -6.4 0 -5.6 C0 -6.4 0.8 -7.6 2.2 -7.6 C4.8 -7.6 7.5 -5.8 7.5 -2.6 C7.5 1.8 1.5 4.8 0 7 Z"
      />
    );
  }

  if (suit === 'diamond') {
    return (
      <path
        data-testid={testId}
        transform={transform}
        fill={color}
        d="M0 -8.2 L6.5 0 L0 8.2 L-6.5 0 Z"
      />
    );
  }

  if (suit === 'spade') {
    return (
      <path
        data-testid={testId}
        transform={transform}
        fill={color}
        d="M0 -8.2 C-2.8 -4.5 -7.5 -1.4 -7.5 2.3 C-7.5 5 -5.2 6.6 -2.9 6.6 C-1.6 6.6 -0.7 6 -0.3 5.2 L-2.1 8.4 L2.1 8.4 L0.3 5.2 C0.7 6 1.6 6.6 2.9 6.6 C5.2 6.6 7.5 5 7.5 2.3 C7.5 -1.4 2.8 -4.5 0 -8.2 Z"
      />
    );
  }

  // Club
  return (
    <path
      data-testid={testId}
      transform={transform}
      fill={color}
      d="M0 -8 A3.4 3.4 0 1 1 -2.8 -2.8 A3.5 3.5 0 1 1 -0.6 3.5 L-2.2 8 L2.2 8 L0.6 3.5 A3.5 3.5 0 1 1 2.8 -2.8 A3.4 3.4 0 1 1 0 -8 Z"
    />
  );
}

function CourtIllustration({
  rank,
  suit,
  color,
}: {
  rank: 'J' | 'Q' | 'K';
  suit: Suit;
  color: string;
}) {
  const accent = '#d49b2a';
  const tunic = suit === 'heart' || suit === 'diamond' ? '#b91c1c' : '#1e293b';

  return (
    <g data-testid={`court-illustration-${rank}`}>
      <rect
        x="24"
        y="24"
        width="52"
        height="92"
        rx="5"
        fill="#faf7ef"
        stroke={accent}
        strokeWidth="1.2"
      />
      {/* Corner suit pips inside court frame */}
      <SuitPath suit={suit} color={color} x={30} y={32} scale={0.48} />
      <SuitPath suit={suit} color={color} x={70} y={108} scale={0.48} flip />

      {rank === 'J' && (
        <g>
          {/* Heraldic Jack cap & plume */}
          <path d="M36 52 Q50 38 64 52 L60 57 L40 57 Z" fill={tunic} />
          <path d="M58 43 Q69 36 66 50" fill="none" stroke={accent} strokeWidth="2.4" strokeLinecap="round" />
          {/* Face & collar */}
          <circle cx="50" cy="64" r="9.5" fill="#f3d2b3" stroke="#7c5c3e" strokeWidth="1" />
          <circle cx="46.8" cy="63" r="1.1" fill="#1e293b" />
          <circle cx="53.2" cy="63" r="1.1" fill="#1e293b" />
          <path d="M47 67.5 Q50 69.5 53 67.5" fill="none" stroke="#7c5c3e" strokeWidth="1.1" />
          {/* Tunic & halberd */}
          <path d="M35 102 L40 75 L60 75 L65 102 Z" fill={tunic} />
          <path d="M43 75 L50 84 L57 75" fill={accent} />
          <line x1="66" y1="45" x2="66" y2="103" stroke={accent} strokeWidth="2" />
          <path d="M66 43 L71 50 L66 54 L61 50 Z" fill="#94a3b8" />
        </g>
      )}

      {rank === 'Q' && (
        <g>
          {/* Coronet / Tiara */}
          <path
            d="M38 53 L41 42 L47 48 L50 39 L53 48 L59 42 L62 53 Z"
            fill={accent}
            stroke="#92610c"
            strokeWidth="0.8"
          />
          <circle cx="50" cy="39" r="1.6" fill={color} />
          {/* Veil & portrait */}
          <path d="M37 53 Q33 73 39 84 L61 84 Q67 73 63 53 Z" fill="#e2e8f0" opacity="0.65" />
          <circle cx="50" cy="63" r="9.5" fill="#f5d7bd" stroke="#7c5c3e" strokeWidth="1" />
          <circle cx="46.8" cy="62" r="1.1" fill="#1e293b" />
          <circle cx="53.2" cy="62" r="1.1" fill="#1e293b" />
          <path d="M47.5 66.5 Q50 68.2 52.5 66.5" fill="none" stroke="#9f1239" strokeWidth="1.2" />
          {/* Gown & floral scepter */}
          <path d="M35 102 L41 75 L59 75 L65 102 Z" fill={tunic} />
          <path d="M45 75 L50 85 L55 75" fill="#fdf8ec" />
          <circle cx="50" cy="89" r="4" fill={accent} />
          <SuitPath suit={suit} color={color} x={50} y={89} scale={0.34} />
        </g>
      )}

      {rank === 'K' && (
        <g>
          {/* Sovereign 5-point Crown */}
          <path
            d="M36 53 L38 40 L44 47 L50 37 L56 47 L62 40 L64 53 Z"
            fill={accent}
            stroke="#854d0e"
            strokeWidth="0.9"
          />
          <rect x="36" y="51" width="28" height="4" rx="1" fill={color} />
          {/* Face & beard */}
          <circle cx="50" cy="64" r="9.5" fill="#f2cfb0" stroke="#7c5c3e" strokeWidth="1" />
          <path d="M41 66 Q50 78 59 66 Q56 75 50 76 Q44 75 41 66 Z" fill="#64748b" />
          <circle cx="46.8" cy="62.5" r="1.1" fill="#1e293b" />
          <circle cx="53.2" cy="62.5" r="1.1" fill="#1e293b" />
          {/* Royal robe & sword */}
          <path d="M33 102 L38 75 L62 75 L67 102 Z" fill={tunic} />
          <line x1="50" y1="75" x2="50" y2="102" stroke={accent} strokeWidth="2.4" />
          <line x1="34" y1="54" x2="34" y2="101" stroke="#94a3b8" strokeWidth="2" />
          <line x1="30" y1="88" x2="38" y2="88" stroke={accent} strokeWidth="2" />
        </g>
      )}
    </g>
  );
}

function JokerIllustration() {
  const purple = '#6d28d9';
  const gold = '#d97706';

  return (
    <g data-testid="joker-jester">
      <rect
        x="21"
        y="16"
        width="58"
        height="108"
        rx="7"
        fill="#faf5ff"
        stroke={purple}
        strokeWidth="1.4"
      />
      {/* JOKER word on left and right sides */}
      <text
        x="12"
        y="70"
        textAnchor="middle"
        fill={purple}
        fontSize="8.5"
        fontWeight="800"
        letterSpacing="1.6"
        transform="rotate(-90 12 70)"
      >
        JOKER
      </text>
      <text
        x="88"
        y="70"
        textAnchor="middle"
        fill={purple}
        fontSize="8.5"
        fontWeight="800"
        letterSpacing="1.6"
        transform="rotate(90 88 70)"
      >
        JOKER
      </text>

      {/* Top & bottom star badges */}
      <circle cx="50" cy="27" r="4" fill={gold} />
      <circle cx="50" cy="113" r="4" fill={gold} />

      {/* Original Jester Figure */}
      {/* 3-pronged Jester Hat + bells */}
      <path d="M50 56 Q33 38 29 52 Q39 51 44 59 Z" fill={purple} />
      <path d="M50 56 Q50 34 56 42 Q53 50 53 58 Z" fill={gold} />
      <path d="M50 56 Q67 38 71 52 Q61 51 56 59 Z" fill="#0d9488" />
      <circle cx="29" cy="52" r="2.6" fill={gold} />
      <circle cx="56" cy="41" r="2.6" fill={purple} />
      <circle cx="71" cy="52" r="2.6" fill={gold} />

      {/* Jester Face */}
      <circle cx="50" cy="67" r="10" fill="#fde6d2" stroke={purple} strokeWidth="1.2" />
      <circle cx="46.5" cy="65.5" r="1.3" fill="#1e1b4b" />
      <circle cx="53.5" cy="65.5" r="1.3" fill="#1e1b4b" />
      <path d="M45.5 70 Q50 74.5 54.5 70" fill="none" stroke={purple} strokeWidth="1.5" strokeLinecap="round" />

      {/* Scalloped Jester Collar & Tunic */}
      <path d="M35 80 L42 86 L50 80 L58 86 L65 80 L61 76 L39 76 Z" fill={gold} />
      <path d="M37 104 L41 82 L59 82 L63 104 Z" fill={purple} />
      <polygon points="50,86 53,93 50,100 47,93" fill={gold} />
    </g>
  );
}

export function formatCardLabel(face: CardModel): string {
  if (face.kind === 'joker') {
    return face.label ?? 'Joker';
  }
  return `${face.rank} of ${SUIT_META[face.suit].label}`;
}

export interface CardProps {
  face: CardModel;
  size?: CardSize;
  interactive?: boolean;
  selected?: boolean;
  disabled?: boolean;
  playable?: boolean;
  isTrump?: boolean;
  className?: string;
  style?: CSSProperties;
  onClick?: () => void;
}

export function Card({
  face,
  size = 'md',
  interactive = false,
  selected = false,
  disabled = false,
  playable = false,
  isTrump = false,
  className = '',
  style,
  onClick,
}: CardProps) {
  const widthPx = typeof size === 'number' ? size : SIZE_PX[size];
  const label = formatCardLabel(face);
  const fullLabel = `${label}${isTrump ? ', trump suit' : ''}${selected ? ', selected' : ''}${disabled ? ', disabled' : ''}`;

  const classes = [
    'rong-card-shell',
    playable ? 'is-playable' : '',
    selected ? 'is-selected' : '',
    disabled ? 'is-disabled' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const svg = (
    <svg
      className="rong-card-svg"
      viewBox="0 0 100 140"
      role="img"
      aria-label={label}
      style={{ width: '100%', height: 'auto', display: 'block' }}
    >
      {/* White card front with thin border */}
      <rect
        x="1"
        y="1"
        width="98"
        height="138"
        rx="9"
        fill="#ffffff"
        stroke={selected ? '#10b981' : playable ? '#f59e0b' : '#d5d0c5'}
        strokeWidth={selected || playable ? '2.5' : '1.5'}
      />

      {face.kind === 'joker' ? (
        <JokerIllustration />
      ) : (
        <StandardCardBody rank={face.rank} suit={face.suit} />
      )}
    </svg>
  );

  const shellStyle: CSSProperties = {
    width: `${widthPx}px`,
    ...style,
  };

  if (!interactive) {
    return (
      <div className={classes} style={shellStyle} data-card-id={face.id}>
        {svg}
      </div>
    );
  }

  return (
    <button
      type="button"
      className={classes}
      style={shellStyle}
      data-card-id={face.id}
      disabled={disabled}
      aria-pressed={selected}
      aria-label={fullLabel}
      onClick={onClick}
    >
      {svg}
    </button>
  );
}

function StandardCardBody({ rank, suit }: { rank: Rank; suit: Suit }) {
  const { color } = SUIT_META[suit];
  const isFaceCard = rank === 'J' || rank === 'Q' || rank === 'K';
  const pipCoords =
    rank !== 'A' && !isFaceCard ? PIP_LAYOUTS[rank] : undefined;

  return (
    <>
      {/* Top-left corner index */}
      <g data-testid="corner-top-left">
        <text
          x="12"
          y="19"
          textAnchor="middle"
          fill={color}
          fontSize={rank === '10' ? '12.5' : '14'}
          fontWeight="800"
          fontFamily="Georgia, serif"
        >
          {rank}
        </text>
        <SuitPath suit={suit} color={color} x={12} y={29} scale={0.55} />
      </g>

      {/* Bottom-right corner index (rotated 180 degrees) */}
      <g data-testid="corner-bottom-right" transform="rotate(180 50 70)">
        <text
          x="12"
          y="19"
          textAnchor="middle"
          fill={color}
          fontSize={rank === '10' ? '12.5' : '14'}
          fontWeight="800"
          fontFamily="Georgia, serif"
        >
          {rank}
        </text>
        <SuitPath suit={suit} color={color} x={12} y={29} scale={0.55} />
      </g>

      {/* Center artwork: Ace, Pip layout (2-10), or Illustrated Face Card (J, Q, K) */}
      {rank === 'A' && (
        <SuitPath
          suit={suit}
          color={color}
          x={50}
          y={70}
          scale={2.25}
          testId="ace-center"
        />
      )}

      {pipCoords &&
        pipCoords.map(([px, py, flip], idx) => (
          <SuitPath
            key={idx}
            suit={suit}
            color={color}
            x={px}
            y={py}
            scale={0.95}
            flip={Boolean(flip)}
            testId="pip-symbol"
          />
        ))}

      {isFaceCard && (
        <CourtIllustration rank={rank} suit={suit} color={color} />
      )}
    </>
  );
}

export interface CardBackProps {
  size?: CardSize;
  className?: string;
  style?: CSSProperties;
  label?: string;
}

export function CardBack({
  size = 'md',
  className = '',
  style,
  label = 'Face-down card back',
}: CardBackProps) {
  const rawId = useId();
  const patternId = `rong-back-${rawId.replace(/:/g, '')}`;
  const widthPx = typeof size === 'number' ? size : SIZE_PX[size];

  return (
    <div
      className={`rong-card-shell ${className}`.trim()}
      style={{ width: `${widthPx}px`, ...style }}
      data-testid="card-back"
    >
      <svg
        className="rong-card-svg"
        viewBox="0 0 100 140"
        role="img"
        aria-label={label}
        style={{ width: '100%', height: 'auto', display: 'block' }}
      >
        <defs>
          <pattern
            id={patternId}
            width="16"
            height="16"
            patternUnits="userSpaceOnUse"
          >
            <rect width="16" height="16" fill="#991b1b" />
            <path
              d="M8 1 L15 8 L8 15 L1 8 Z"
              fill="none"
              stroke="#fca5a5"
              strokeWidth="0.7"
              opacity="0.55"
            />
            <circle cx="8" cy="8" r="2.2" fill="#f59e0b" opacity="0.65" />
            <circle cx="0" cy="0" r="1.2" fill="#fde68a" opacity="0.55" />
            <circle cx="16" cy="0" r="1.2" fill="#fde68a" opacity="0.55" />
            <circle cx="0" cy="16" r="1.2" fill="#fde68a" opacity="0.55" />
            <circle cx="16" cy="16" r="1.2" fill="#fde68a" opacity="0.55" />
          </pattern>
        </defs>

        {/* White outer margin */}
        <rect
          x="1"
          y="1"
          width="98"
          height="138"
          rx="9"
          fill="#ffffff"
          stroke="#d5d0c5"
          strokeWidth="1.5"
        />

        {/* Red ornate repeating pattern panel */}
        <rect
          x="7"
          y="7"
          width="86"
          height="126"
          rx="6"
          fill={`url(#${patternId})`}
          stroke="#f59e0b"
          strokeWidth="1.4"
        />

        {/* Inner ornate frame & center medallion */}
        <rect
          x="12"
          y="12"
          width="76"
          height="116"
          rx="4"
          fill="none"
          stroke="#fde68a"
          strokeWidth="0.9"
          opacity="0.8"
        />
        <polygon
          points="50,53 63,70 50,87 37,70"
          fill="#7f1d1d"
          stroke="#fde68a"
          strokeWidth="1.3"
        />
        <circle cx="50" cy="70" r="4.5" fill="#f59e0b" />
      </svg>
    </div>
  );
}
