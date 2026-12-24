import { useId, type CSSProperties } from 'react';
import type { Card as CardModel, Rank, RoomTheme, Suit } from '@rong/shared';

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
    [50, 28],
    [50, 112, true],
  ],
  '3': [
    [50, 28],
    [50, 70],
    [50, 112, true],
  ],
  '4': [
    [34, 28],
    [66, 28],
    [34, 112, true],
    [66, 112, true],
  ],
  '5': [
    [34, 28],
    [66, 28],
    [50, 70],
    [34, 112, true],
    [66, 112, true],
  ],
  '6': [
    [34, 28],
    [66, 28],
    [34, 70],
    [66, 70],
    [34, 112, true],
    [66, 112, true],
  ],
  '7': [
    [34, 28],
    [66, 28],
    [50, 49],
    [34, 70],
    [66, 70],
    [34, 112, true],
    [66, 112, true],
  ],
  '8': [
    [34, 28],
    [66, 28],
    [50, 49],
    [34, 70],
    [66, 70],
    [50, 91, true],
    [34, 112, true],
    [66, 112, true],
  ],
  '9': [
    [34, 26],
    [66, 26],
    [34, 55],
    [66, 55],
    [50, 70],
    [34, 85, true],
    [66, 85, true],
    [34, 114, true],
    [66, 114, true],
  ],
  '10': [
    [34, 26],
    [66, 26],
    [50, 41],
    [34, 55],
    [66, 55],
    [34, 85, true],
    [66, 85, true],
    [50, 99, true],
    [34, 114, true],
    [66, 114, true],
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

  return (
    <path
      data-testid={testId}
      transform={transform}
      fill={color}
      d="M0 -8 C-2.2 -8 -3.8 -6.3 -3.8 -4.2 C-3.8 -3 -3.2 -2 -2.3 -1.3 C-4.8 -1.6 -7.2 0.2 -7.2 2.8 C-7.2 5.1 -5.3 6.8 -3.1 6.8 C-1.7 6.8 -0.6 6 -0.2 5 L-2.1 8.4 L2.1 8.4 L0.2 5 C0.6 6 1.7 6.8 3.1 6.8 C5.3 6.8 7.2 5.1 7.2 2.8 C7.2 0.2 4.8 -1.6 2.3 -1.3 C3.2 -2 3.8 -3 3.8 -4.2 C3.8 -6.3 2.2 -8 0 -8 Z"
    />
  );
}

function OrnateAceCenter({ suit, color }: { suit: Suit; color: string }) {
  return (
    <g>
      <SuitPath
        suit={suit}
        color={color}
        x={50}
        y={70}
        scale={2.75}
        testId="ace-center"
      />
      {/* Ornate white inner border + baroque symmetrical vine filigree inside Ace suit */}
      <g
        fill="none"
        stroke="#ffffff"
        strokeWidth="0.95"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.94"
        pointerEvents="none"
      >
        <path d="M50 51 C44 58 34 64 34 72 C34 77 38 80 43 80 C46 80 48.5 78.5 50 76.5 C51.5 78.5 54 80 57 80 C62 80 66 77 66 72 C66 64 56 58 50 51 Z" strokeWidth="0.7" opacity="0.85" />
        <path d="M50 55 C48 61 52 63 50 69 C48 73 52 75 50 79" />
        <path d="M50 62 C44 59 39 63 40 68 C41 72 45 72 47 68 C48 66 45.5 64.5 44 66" />
        <path d="M50 62 C56 59 61 63 60 68 C59 72 55 72 53 68 C52 66 54.5 64.5 56 66" />
        <path d="M48 72 C43 73 39 76 41 78 C43 79 46 77 47 75" />
        <path d="M52 72 C57 73 61 76 59 78 C57 79 54 77 53 75" />
        <circle cx="50" cy="64" r="1.4" fill="#ffffff" stroke="none" />
        <circle cx="44" cy="70" r="1.1" fill="#ffffff" stroke="none" />
        <circle cx="56" cy="70" r="1.1" fill="#ffffff" stroke="none" />
      </g>
    </g>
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
  const rawId = useId();
  const clipId = `court-half-${rawId.replace(/:/g, '')}`;
  const gold = '#e0a92b';
  const crimson = '#b91c1c';
  const royalBlue = '#1d4ed8';
  const cream = '#fef9ef';
  const skin = '#f7e4cf';
  const darkInk = '#141821';
  const primaryRobe = suit === 'heart' || suit === 'diamond' ? crimson : royalBlue;
  const accentRobe = suit === 'heart' || suit === 'diamond' ? royalBlue : crimson;

  const renderHalfFigure = () => {
    if (rank === 'K') {
      return (
        <g>
          {/* Inner corner suit pip */}
          <SuitPath suit={suit} color={color} x={27} y={24} scale={0.62} />
          {/* Battleaxe behind shoulder */}
          <line x1="74" y1="22" x2="74" y2="70" stroke={darkInk} strokeWidth="1.6" />
          <path d="M74 26 Q81 24 81 36 Q77 35 74 37 Z" fill={gold} stroke={darkInk} strokeWidth="0.9" />
          {/* Trefoil Royal Crown */}
          <path
            d="M36 27 L38 17 L44 22 L50 15 L56 22 L62 17 L64 27 Z"
            fill={gold}
            stroke={darkInk}
            strokeWidth="0.95"
          />
          <circle cx="38" cy="17" r="1.3" fill={crimson} stroke={darkInk} strokeWidth="0.6" />
          <circle cx="50" cy="15" r="1.5" fill={crimson} stroke={darkInk} strokeWidth="0.6" />
          <circle cx="62" cy="17" r="1.3" fill={crimson} stroke={darkInk} strokeWidth="0.6" />
          <rect x="36" y="25.5" width="28" height="3.2" fill={crimson} stroke={darkInk} strokeWidth="0.8" />
          {/* Flowing Hair & Beard */}
          <path
            d="M37 29 Q32 37 36 45 L41 44 L41 31 Z M63 29 Q68 37 64 45 L59 44 L59 31 Z"
            fill="#d4a74a"
            stroke={darkInk}
            strokeWidth="0.8"
          />
          <path
            d="M41 30 Q41 44 50 46 Q59 44 59 30 Q50 28 41 30 Z"
            fill={skin}
            stroke={darkInk}
            strokeWidth="0.9"
          />
          {/* Face features + beard */}
          <path d="M44 34.5 Q46 33.5 48 34.5 M52 34.5 Q54 33.5 56 34.5" fill="none" stroke={darkInk} strokeWidth="0.7" />
          <circle cx="46" cy="36" r="0.95" fill={darkInk} />
          <circle cx="54" cy="36" r="0.95" fill={darkInk} />
          <path d="M50 36 L49.5 39.5 L51 39.5" fill="none" stroke={darkInk} strokeWidth="0.7" />
          <path
            d="M42 40 Q46 43 50 41 Q54 43 58 40 Q57 46 50 47.5 Q43 46 42 40 Z"
            fill="#cbd5e1"
            stroke={darkInk}
            strokeWidth="0.8"
          />
          {/* Quartered Ornate Robes */}
          <path d="M23 70 L28 47 L72 47 L77 70 Z" fill={primaryRobe} stroke={darkInk} strokeWidth="1" />
          <path d="M37 47 L50 70 L63 47 Z" fill={crimson} stroke={darkInk} strokeWidth="0.9" />
          {/* Blue side lapels with gold & checkered trim */}
          <path d="M26 70 L31 47 L38 47 L35 70 Z" fill={accentRobe} stroke={darkInk} strokeWidth="0.8" />
          <path d="M74 70 L69 47 L62 47 L65 70 Z" fill={accentRobe} stroke={darkInk} strokeWidth="0.8" />
          <path d="M36 47 L50 54 L64 47 L60 44 L40 44 Z" fill={gold} stroke={darkInk} strokeWidth="0.8" />
          {/* Ornate tunic crest & raised hand */}
          <polygon points="50,55 55,62 50,69 45,62" fill={gold} stroke={darkInk} strokeWidth="0.8" />
          <circle cx="50" cy="62" r="1.5" fill={darkInk} />
          <path d="M24 52 L28 46 L31 48 L29 54 Z" fill={skin} stroke={darkInk} strokeWidth="0.8" />
          <line x1="23" y1="69.5" x2="77" y2="69.5" stroke={gold} strokeWidth="1.6" />
        </g>
      );
    }

    if (rank === 'Q') {
      return (
        <g>
          <SuitPath suit={suit} color={color} x={27} y={24} scale={0.62} />
          {/* Stemmed Rose on right */}
          <path d="M73 69 Q74 52 72 42" fill="none" stroke="#15803d" strokeWidth="1.5" />
          <path d="M73 57 Q77 54 78 57 Q75 59 73 57 Z" fill="#15803d" />
          <circle cx="72" cy="40" r="3.6" fill={crimson} stroke={darkInk} strokeWidth="0.8" />
          <path d="M70 40 Q72 38 74 40 Q72 42 70 40 Z" fill="#fca5a5" />
          {/* Veil & Coronet */}
          <path
            d="M36 27 Q31 40 35 48 L65 48 Q69 40 64 27 Z"
            fill={darkInk}
            stroke={darkInk}
            strokeWidth="0.8"
          />
          <path
            d="M38 26 L41 17 L46 21 L50 15 L54 21 L59 17 L62 26 Z"
            fill={gold}
            stroke={darkInk}
            strokeWidth="0.9"
          />
          <circle cx="50" cy="15.5" r="1.4" fill={crimson} />
          {/* Face */}
          <path
            d="M41.5 28 Q41.5 42 50 44 Q58.5 42 58.5 28 Q50 26 41.5 28 Z"
            fill={skin}
            stroke={darkInk}
            strokeWidth="0.9"
          />
          <circle cx="46.5" cy="34.5" r="0.95" fill={darkInk} />
          <circle cx="53.5" cy="34.5" r="0.95" fill={darkInk} />
          <path d="M48 39 Q50 40.5 52 39" fill="none" stroke={crimson} strokeWidth="1" />
          {/* Royal Gown & Checkered Collar */}
          <path d="M24 70 L30 47 L70 47 L76 70 Z" fill={darkInk} stroke={darkInk} strokeWidth="1" />
          <path d="M35 70 L39 47 L61 47 L65 70 Z" fill={primaryRobe} stroke={darkInk} strokeWidth="0.85" />
          <path d="M43 47 L50 69 L57 47 Z" fill={accentRobe} stroke={darkInk} strokeWidth="0.8" />
          <path d="M36 47 Q50 55 64 47 L60 44 L40 44 Z" fill={gold} stroke={darkInk} strokeWidth="0.85" />
          <circle cx="44" cy="48.5" r="1.1" fill={darkInk} />
          <circle cx="50" cy="50" r="1.1" fill={darkInk} />
          <circle cx="56" cy="48.5" r="1.1" fill={darkInk} />
          <line x1="23" y1="69.5" x2="77" y2="69.5" stroke={gold} strokeWidth="1.6" />
        </g>
      );
    }

    // Jack (J)
    return (
      <g>
        <SuitPath suit={suit} color={color} x={27} y={24} scale={0.62} />
        {/* Tall Staff / Halberd on right */}
        <line x1="74" y1="22" x2="74" y2="70" stroke={gold} strokeWidth="2.1" />
        <polygon points="74,17 77,23 74,26 71,23" fill={crimson} stroke={darkInk} strokeWidth="0.8" />
        {/* Tudor Cap */}
        <path
          d="M36 25 Q50 17 64 25 L62 29 L38 29 Z"
          fill={crimson}
          stroke={darkInk}
          strokeWidth="0.9"
        />
        <rect x="38" y="27" width="24" height="3" fill={gold} stroke={darkInk} strokeWidth="0.75" />
        {/* Pageboy Hair & Face */}
        <path d="M37 30 Q33 39 38 45 L42 44 L42 30 Z M63 30 Q67 39 62 45 L58 44 L58 30 Z" fill="#d9a441" stroke={darkInk} strokeWidth="0.8" />
        <path
          d="M41.5 30 Q42 43 50 45 Q58 43 58.5 30 Q50 28.5 41.5 30 Z"
          fill={skin}
          stroke={darkInk}
          strokeWidth="0.9"
        />
        <circle cx="46.5" cy="35.5" r="0.95" fill={darkInk} />
        <circle cx="53.5" cy="35.5" r="0.95" fill={darkInk} />
        <path d="M48 40 L52 40" stroke={darkInk} strokeWidth="0.9" />
        {/* Ornate Tunic */}
        <path d="M24 70 L30 47 L70 47 L76 70 Z" fill={royalBlue} stroke={darkInk} strokeWidth="1" />
        <path d="M37 47 L50 70 L63 47 Z" fill={crimson} stroke={darkInk} strokeWidth="0.85" />
        <path d="M37 47 L50 54 L63 47 L59 44 L41 44 Z" fill={gold} stroke={darkInk} strokeWidth="0.8" />
        <polygon points="50,55 54,62 50,68 46,62" fill={gold} stroke={darkInk} strokeWidth="0.75" />
        <line x1="23" y1="69.5" x2="77" y2="69.5" stroke={gold} strokeWidth="1.6" />
      </g>
    );
  };

  return (
    <g data-testid={`court-illustration-${rank}`}>
      <defs>
        <clipPath id={clipId}>
          <rect x="21.5" y="15" width="57" height="55" />
        </clipPath>
      </defs>

      {/* Crisp cream court panel with double black & gold hairline border */}
      <rect
        x="21.5"
        y="15"
        width="57"
        height="110"
        rx="2"
        fill={cream}
        stroke={darkInk}
        strokeWidth="1.2"
      />
      <rect
        x="23.5"
        y="17"
        width="53"
        height="106"
        rx="1"
        fill="none"
        stroke={gold}
        strokeWidth="0.75"
      />

      {/* Double-headed symmetric court art: Top normal + Bottom rotated 180deg */}
      <g clipPath={`url(#${clipId})`}>{renderHalfFigure()}</g>
      <g transform="rotate(180 50 70)" clipPath={`url(#${clipId})`}>
        {renderHalfFigure()}
      </g>
    </g>
  );
}

function JokerIllustration() {
  const red = '#c81e2b';
  const black = '#141821';
  const gold = '#eab308';

  return (
    <g data-testid="joker-jester">
      {/* Vertical upright serif JOKER labels top-left & rotated bottom-right */}
      <text
        x="11.5"
        y="10"
        textAnchor="start"
        fill={black}
        fontSize="7.4"
        fontWeight="800"
        fontFamily="Georgia, serif"
        style={{ writingMode: 'vertical-rl', textOrientation: 'upright' }}
      >
        JOKER
      </text>
      <text
        x="11.5"
        y="10"
        textAnchor="start"
        fill={black}
        fontSize="7.4"
        fontWeight="800"
        fontFamily="Georgia, serif"
        style={{ writingMode: 'vertical-rl', textOrientation: 'upright' }}
        transform="rotate(180 50 70)"
      >
        JOKER
      </text>

      {/* Classic 3-pointed red & black jester hat with gold bells */}
      <path
        d="M47 50 Q28 28 21 51 Q33 48 41 55 Z"
        fill={red}
        stroke={black}
        strokeWidth="1.15"
      />
      <path
        d="M45 51 Q44 21 56 29 Q52 41 53 52 Z"
        fill={black}
        stroke={black}
        strokeWidth="1.15"
      />
      <path
        d="M48 49 Q49 27 56 30 Q52 39 51 49 Z"
        fill={red}
      />
      <path
        d="M52 50 Q71 31 79 52 Q67 48 59 55 Z"
        fill={red}
        stroke={black}
        strokeWidth="1.15"
      />
      {/* Left black cap stripe accent */}
      <path d="M40 53 Q30 39 24 49 Q34 48 42 54 Z" fill={black} />
      {/* Gold headband */}
      <path
        d="M38 54 Q50 48 62 54 L60 58.5 Q50 53.5 40 58.5 Z"
        fill={gold}
        stroke={black}
        strokeWidth="0.95"
      />
      {/* Gold bells on hat tips */}
      <circle cx="20.5" cy="51.5" r="2.7" fill={gold} stroke={black} strokeWidth="0.9" />
      <circle cx="56.5" cy="29" r="2.7" fill={gold} stroke={black} strokeWidth="0.9" />
      <circle cx="79" cy="52" r="2.7" fill={gold} stroke={black} strokeWidth="0.9" />

      {/* Sculpted classic monochrome jester face */}
      <path
        d="M39.5 57 Q38.5 75 50 79 Q61.5 75 60.5 57 Q50 53.5 39.5 57 Z"
        fill="#ffffff"
        stroke={black}
        strokeWidth="1.25"
      />
      {/* Brows, eyes, nose contour, cheerful grin */}
      <path d="M42.5 61.5 Q45.5 59.5 48.2 61.5" fill="none" stroke={black} strokeWidth="1.1" strokeLinecap="round" />
      <path d="M51.8 61.5 Q54.5 59.5 57.5 61.5" fill="none" stroke={black} strokeWidth="1.1" strokeLinecap="round" />
      <circle cx="45.5" cy="64" r="1.25" fill={black} />
      <circle cx="54.5" cy="64" r="1.25" fill={black} />
      <path d="M50 63.5 L48.8 67.5 L51.2 67.5" fill="none" stroke={black} strokeWidth="0.85" strokeLinecap="round" />
      <path d="M42 68.5 Q43.5 67 44.5 68.8 M58 68.5 Q56.5 67 55.5 68.8" fill="none" stroke={black} strokeWidth="0.8" />
      <path
        d="M43.5 70 Q50 76.5 56.5 70 Q50 71.5 43.5 70 Z"
        fill={red}
        stroke={black}
        strokeWidth="1"
      />
      <path d="M45.5 71 Q50 72.5 54.5 71" fill="none" stroke="#ffffff" strokeWidth="1" />

      {/* 6-pointed alternating red & black ruff collar with gold bells */}
      <polygon
        points="40,79 27,85 37,90 34,101 44,94 50,106"
        fill={red}
        stroke={black}
        strokeWidth="1"
      />
      <polygon
        points="60,79 73,85 63,90 66,101 56,94 50,106"
        fill={black}
        stroke={black}
        strokeWidth="1"
      />
      <polygon points="44,80 39,92 48,89" fill={black} />
      <polygon points="56,80 61,92 52,89" fill={red} />
      <circle cx="26.5" cy="85" r="2.3" fill={gold} stroke={black} strokeWidth="0.8" />
      <circle cx="34" cy="101" r="2.3" fill={gold} stroke={black} strokeWidth="0.8" />
      <circle cx="50" cy="106.5" r="2.3" fill={gold} stroke={black} strokeWidth="0.8" />
      <circle cx="66" cy="101" r="2.3" fill={gold} stroke={black} strokeWidth="0.8" />
      <circle cx="73.5" cy="85" r="2.3" fill={gold} stroke={black} strokeWidth="0.8" />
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

      {rank === 'A' && <OrnateAceCenter suit={suit} color={color} />}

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
  theme?: RoomTheme;
  className?: string;
  style?: CSSProperties;
  label?: string;
}

const CARD_BACK_PALETTES: Record<
  RoomTheme,
  { panel: string; innerDiamond: string; accent: string; edge: string }
> = {
  default: {
    panel: '#991b1b',
    innerDiamond: '#7f1d1d',
    accent: '#e5b95c',
    edge: '#d5d0c5',
  },
  cosmic: {
    panel: '#2e1065',
    innerDiamond: '#1e1b4b',
    accent: '#fbbf24',
    edge: '#c4b5fd',
  },
  noir: {
    panel: '#18181b',
    innerDiamond: '#27272a',
    accent: '#e2e8f0',
    edge: '#cbd5e1',
  },
  cyber: {
    panel: '#1e1b4b',
    innerDiamond: '#312e81',
    accent: '#38bdf8',
    edge: '#a5b4fc',
  },
  toxic: {
    panel: '#064e3b',
    innerDiamond: '#052e16',
    accent: '#4ade80',
    edge: '#86efac',
  },
};

export function CardBack({
  size = 'md',
  theme = 'default',
  className = '',
  style,
  label = 'Face-down card back',
}: CardBackProps) {
  const rawId = useId();
  const patternId = `rong-back-${rawId.replace(/:/g, '')}`;
  const widthPx = typeof size === 'number' ? size : SIZE_PX[size];
  const palette = CARD_BACK_PALETTES[theme] ?? CARD_BACK_PALETTES.default;
  const gold = palette.accent;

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
            width="10"
            height="10"
            patternUnits="userSpaceOnUse"
          >
            <rect width="10" height="10" fill={palette.panel} />
            <path
              d="M0 5 L5 0 L10 5 L5 10 Z"
              fill="none"
              stroke={gold}
              strokeWidth="0.6"
              opacity="0.7"
            />
            <line
              x1="0"
              y1="0"
              x2="10"
              y2="10"
              stroke={gold}
              strokeWidth="0.35"
              opacity="0.45"
            />
            <line
              x1="10"
              y1="0"
              x2="0"
              y2="10"
              stroke={gold}
              strokeWidth="0.35"
              opacity="0.45"
            />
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
          stroke={palette.edge}
          strokeWidth="1.5"
        />

        {/* Panel with themed accent repeating line pattern */}
        <rect
          x="7"
          y="7"
          width="86"
          height="126"
          rx="5"
          fill={`url(#${patternId})`}
          stroke={gold}
          strokeWidth="1.5"
        />

        {/* Bordered inner line frame */}
        <rect
          x="11"
          y="11"
          width="78"
          height="118"
          rx="3"
          fill="none"
          stroke={gold}
          strokeWidth="0.9"
        />
        <rect
          x="14"
          y="14"
          width="72"
          height="112"
          rx="2"
          fill="none"
          stroke={gold}
          strokeWidth="0.55"
          opacity="0.85"
        />

        {/* Inner ornate filigree scrolls + diamond lattice + spade medallion */}
        <path
          d="M22 25 Q29 19 36 24 Q31 30 25 27 M78 25 Q71 19 64 24 Q69 30 75 27 M22 115 Q29 121 36 116 Q31 110 25 113 M78 115 Q71 121 64 116 Q69 110 75 113"
          fill="none"
          stroke={gold}
          strokeWidth="0.95"
          strokeLinecap="round"
          opacity="0.9"
        />
        {/* Top & bottom miniature crown motifs */}
        <path
          d="M44 21 L46 16.5 L50 19.5 L54 16.5 L56 21 Z M44 119 L46 123.5 L50 120.5 L54 123.5 L56 119 Z"
          fill="none"
          stroke={gold}
          strokeWidth="0.85"
        />

        {/* Inner diamond frame */}
        <polygon
          points="50,24 81,70 50,116 19,70"
          fill={palette.innerDiamond}
          fillOpacity="0.58"
          stroke={gold}
          strokeWidth="1.25"
        />
        <polygon
          points="50,29 77,70 50,111 23,70"
          fill="none"
          stroke={gold}
          strokeWidth="0.75"
          opacity="0.92"
        />

        {/* Center spade medallion */}
        <circle
          cx="50"
          cy="70"
          r="14.5"
          fill={palette.panel}
          stroke={gold}
          strokeWidth="1.35"
        />
        <circle
          cx="50"
          cy="70"
          r="11.8"
          fill="none"
          stroke={gold}
          strokeWidth="0.65"
          opacity="0.88"
        />
        <SuitPath suit="spade" color={gold} x={50} y={70} scale={1.18} />
        <SuitPath suit="spade" color={palette.panel} x={50} y={70} scale={0.58} />
      </svg>
    </div>
  );
}
