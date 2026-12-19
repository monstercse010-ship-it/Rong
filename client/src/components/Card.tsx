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
      d="M0 -8 A3.4 3.4 0 1 1 -2.8 -2.8 A3.5 3.5 0 1 1 -0.6 3.5 L-2.2 8 L2.2 8 L0.6 3.5 A3.5 3.5 0 1 1 2.8 -2.8 A3.4 3.4 0 1 1 0 -8 Z"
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
        scale={2.45}
        testId="ace-center"
      />
      {/* Decorative inner filigree lines inside the large Ace suit */}
      <g
        fill="none"
        stroke="#ffffff"
        strokeWidth="0.95"
        strokeLinecap="round"
        opacity="0.92"
        pointerEvents="none"
      >
        <path d="M50 58 L54 67 L50 76 L46 67 Z" />
        <path d="M50 61 Q43 60 41 66 Q43 72 48 70" />
        <path d="M50 61 Q57 60 59 66 Q57 72 52 70" />
        <circle cx="50" cy="67" r="1.4" fill="#ffffff" stroke="none" />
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
  const gold = '#d49b2a';
  const royalRed = '#c81e2b';
  const royalBlue = '#1d4ed8';
  const darkInk = '#141821';
  const primaryRobe =
    suit === 'heart' || suit === 'diamond' ? royalRed : royalBlue;
  const trimRobe =
    suit === 'heart' || suit === 'diamond' ? royalBlue : royalRed;

  return (
    <g data-testid={`court-illustration-${rank}`}>
      {/* Framed court panel with dark & gold borders */}
      <rect
        x="21"
        y="16"
        width="58"
        height="108"
        rx="2"
        fill="#fffdf7"
        stroke={darkInk}
        strokeWidth="1.2"
      />
      <rect
        x="23.5"
        y="18.5"
        width="53"
        height="103"
        rx="1"
        fill="none"
        stroke={gold}
        strokeWidth="0.8"
      />

      {/* Inner corner suit symbols (top-left & bottom-right) */}
      <SuitPath suit={suit} color={color} x={29} y={26} scale={0.58} />
      <SuitPath suit={suit} color={color} x={71} y={114} scale={0.58} flip />

      {rank === 'K' && (
        <g>
          {/* Seated King head-to-waist */}
          {/* Crown */}
          <path
            d="M37 40 L39 27 L45 34 L50 25 L55 34 L61 27 L63 40 Z"
            fill={gold}
            stroke={darkInk}
            strokeWidth="0.9"
          />
          <rect x="37" y="38.5" width="26" height="3.2" fill={royalRed} stroke={darkInk} strokeWidth="0.7" />
          {/* Hair & Face */}
          <path d="M38 42 Q35 55 40 60 L60 60 Q65 55 62 42 Z" fill="#e5c16c" stroke={darkInk} strokeWidth="0.8" />
          <circle cx="50" cy="50" r="8.5" fill="#f6dcc3" stroke={darkInk} strokeWidth="0.9" />
          <circle cx="47" cy="48.5" r="1" fill={darkInk} />
          <circle cx="53" cy="48.5" r="1" fill={darkInk} />
          <path d="M43 52.5 Q50 61 57 52.5 Q55 58 50 59 Q45 58 43 52.5 Z" fill="#d6d3d1" stroke={darkInk} strokeWidth="0.7" />
          {/* Robes (head to waist) */}
          <path
            d="M27 116 L33 65 L67 65 L73 116 Z"
            fill={primaryRobe}
            stroke={darkInk}
            strokeWidth="1"
          />
          <path d="M41 65 L50 116 L59 65 Z" fill={trimRobe} stroke={darkInk} strokeWidth="0.8" />
          {/* Gold collar & belt */}
          <path d="M34 65 L50 75 L66 65 L62 60 L38 60 Z" fill={gold} stroke={darkInk} strokeWidth="0.8" />
          <rect x="31" y="96" width="38" height="5" fill={gold} stroke={darkInk} strokeWidth="0.8" />
          {/* Sword hilt */}
          <line x1="69" y1="30" x2="69" y2="85" stroke="#94a3b8" strokeWidth="2.4" />
          <line x1="64" y1="45" x2="74" y2="45" stroke={gold} strokeWidth="2.2" />
        </g>
      )}

      {rank === 'Q' && (
        <g>
          {/* Seated Queen head-to-waist */}
          {/* Coronet / Crown & veil */}
          <path
            d="M36 41 Q32 58 37 64 L63 64 Q68 58 64 41 Z"
            fill={darkInk}
          />
          <path
            d="M39 40 L42 29 L47 35 L50 26 L53 35 L58 29 L61 40 Z"
            fill={gold}
            stroke={darkInk}
            strokeWidth="0.9"
          />
          <circle cx="50" cy="26" r="1.6" fill={royalRed} />
          {/* Face */}
          <circle cx="50" cy="49.5" r="8.3" fill="#f8e1cc" stroke={darkInk} strokeWidth="0.9" />
          <circle cx="47" cy="48.5" r="1" fill={darkInk} />
          <circle cx="53" cy="48.5" r="1" fill={darkInk} />
          <path d="M47.8 53 Q50 54.6 52.2 53" fill="none" stroke={royalRed} strokeWidth="1.1" />
          {/* Gown & Mantle */}
          <path
            d="M28 116 L34 65 L66 65 L72 116 Z"
            fill={darkInk}
            stroke={darkInk}
            strokeWidth="1"
          />
          <path d="M39 65 L50 116 L61 65 Z" fill={primaryRobe} stroke={darkInk} strokeWidth="0.8" />
          <path d="M44 65 L50 96 L56 65 Z" fill={trimRobe} />
          {/* Gold collar & rose scepter */}
          <path d="M36 65 Q50 74 64 65 L60 60 L40 60 Z" fill={gold} stroke={darkInk} strokeWidth="0.8" />
          <line x1="69" y1="62" x2="69" y2="104" stroke={gold} strokeWidth="1.8" />
          <circle cx="69" cy="59" r="3.8" fill={royalRed} stroke={darkInk} strokeWidth="0.7" />
        </g>
      )}

      {rank === 'J' && (
        <g>
          {/* Seated Jack head-to-waist */}
          {/* Tudor Hat */}
          <path
            d="M35 37 Q50 28 65 37 L61 42 L39 42 Z"
            fill={royalRed}
            stroke={darkInk}
            strokeWidth="0.9"
          />
          <rect x="38" y="39.5" width="24" height="3.2" fill={gold} stroke={darkInk} strokeWidth="0.7" />
          {/* Hair & Face */}
          <path d="M39 42 Q37 54 41 59 L59 59 Q63 54 61 42 Z" fill="#d9a441" stroke={darkInk} strokeWidth="0.8" />
          <circle cx="50" cy="50" r="8.2" fill="#f6dcc3" stroke={darkInk} strokeWidth="0.9" />
          <circle cx="47.2" cy="49" r="1" fill={darkInk} />
          <circle cx="52.8" cy="49" r="1" fill={darkInk} />
          <path d="M48 53.2 L52 53.2" stroke={darkInk} strokeWidth="1" />
          {/* Tunic & Waist Sash */}
          <path
            d="M28 116 L34 65 L66 65 L72 116 Z"
            fill={primaryRobe}
            stroke={darkInk}
            strokeWidth="1"
          />
          <path d="M41 65 L50 116 L59 65 Z" fill={trimRobe} stroke={darkInk} strokeWidth="0.8" />
          <path d="M36 65 L50 74 L64 65 L61 60 L39 60 Z" fill={gold} stroke={darkInk} strokeWidth="0.8" />
          <rect x="32" y="96" width="36" height="4.8" fill={gold} stroke={darkInk} strokeWidth="0.8" />
          {/* Staff */}
          <line x1="70" y1="36" x2="70" y2="112" stroke={gold} strokeWidth="2.2" />
          <circle cx="70" cy="35" r="2.6" fill={darkInk} />
        </g>
      )}
    </g>
  );
}

function JokerIllustration() {
  const red = '#c81e2b';
  const black = '#141821';
  const gold = '#eab308';

  return (
    <g data-testid="joker-jester">
      {/* Black vertical JOKER label on both sides */}
      <text
        x="11"
        y="70"
        textAnchor="middle"
        fill={black}
        fontSize="9"
        fontWeight="800"
        letterSpacing="1.8"
        transform="rotate(-90 11 70)"
      >
        JOKER
      </text>
      <text
        x="89"
        y="70"
        textAnchor="middle"
        fill={black}
        fontSize="9"
        fontWeight="800"
        letterSpacing="1.8"
        transform="rotate(90 89 70)"
      >
        JOKER
      </text>

      {/* Red and black 3-pronged jester hat with gold bells & headband */}
      <path
        d="M50 53 Q31 35 24 53 Q35 50 43 58 Z"
        fill={red}
        stroke={black}
        strokeWidth="1.2"
      />
      <path
        d="M46 54 Q48 28 57 35 Q53 45 54 55 Z"
        fill={black}
        stroke={black}
        strokeWidth="1.2"
      />
      <path
        d="M51 54 Q69 36 76 54 Q65 50 57 58 Z"
        fill={red}
        stroke={black}
        strokeWidth="1.2"
      />
      {/* Gold headband */}
      <path
        d="M39 56 Q50 51 61 56 L59 60 Q50 56 41 60 Z"
        fill={gold}
        stroke={black}
        strokeWidth="1"
      />
      {/* Gold bells on hat tips */}
      <circle cx="24" cy="53.5" r="2.7" fill={gold} stroke={black} strokeWidth="0.9" />
      <circle cx="57" cy="34.5" r="2.7" fill={gold} stroke={black} strokeWidth="0.9" />
      <circle cx="76" cy="54" r="2.7" fill={gold} stroke={black} strokeWidth="0.9" />

      {/* White face with arched brows & red-and-black smiling mouth */}
      <path
        d="M40 58 Q39 74 50 78 Q61 74 60 58 Q50 55 40 58 Z"
        fill="#ffffff"
        stroke={black}
        strokeWidth="1.3"
      />
      <path d="M43 62 Q45.5 60 48 62" fill="none" stroke={black} strokeWidth="1.1" strokeLinecap="round" />
      <path d="M52 62 Q54.5 60 57 62" fill="none" stroke={black} strokeWidth="1.1" strokeLinecap="round" />
      <circle cx="45.5" cy="64.5" r="1.2" fill={black} />
      <circle cx="54.5" cy="64.5" r="1.2" fill={black} />
      {/* Red & black mouth */}
      <path
        d="M44 69.5 Q50 75.5 56 69.5 Q50 71 44 69.5 Z"
        fill={red}
        stroke={black}
        strokeWidth="1"
      />

      {/* Red and black scalloped collar with gold bells */}
      <polygon
        points="38,79 30,87 40,91 37,101 46,94 50,104"
        fill={red}
        stroke={black}
        strokeWidth="1"
      />
      <polygon
        points="62,79 70,87 60,91 63,101 54,94 50,104"
        fill={black}
        stroke={black}
        strokeWidth="1"
      />
      <circle cx="30" cy="87" r="2.3" fill={gold} stroke={black} strokeWidth="0.8" />
      <circle cx="37" cy="101" r="2.3" fill={gold} stroke={black} strokeWidth="0.8" />
      <circle cx="50" cy="104" r="2.3" fill={gold} stroke={black} strokeWidth="0.8" />
      <circle cx="63" cy="101" r="2.3" fill={gold} stroke={black} strokeWidth="0.8" />
      <circle cx="70" cy="87" r="2.3" fill={gold} stroke={black} strokeWidth="0.8" />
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
  const gold = '#e5b95c';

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
            <rect width="10" height="10" fill="#991b1b" />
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
          stroke="#d5d0c5"
          strokeWidth="1.5"
        />

        {/* Red panel with gold repeating line pattern */}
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

        {/* Bordered inner gold line frame */}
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

        {/* Inner diamond frame */}
        <polygon
          points="50,24 81,70 50,116 19,70"
          fill="#7f1d1d"
          fillOpacity="0.55"
          stroke={gold}
          strokeWidth="1.2"
        />
        <polygon
          points="50,29 77,70 50,111 23,70"
          fill="none"
          stroke={gold}
          strokeWidth="0.7"
          opacity="0.9"
        />

        {/* Center spade medallion */}
        <circle
          cx="50"
          cy="70"
          r="14"
          fill="#991b1b"
          stroke={gold}
          strokeWidth="1.3"
        />
        <circle
          cx="50"
          cy="70"
          r="11.5"
          fill="none"
          stroke={gold}
          strokeWidth="0.6"
          opacity="0.85"
        />
        <SuitPath suit="spade" color={gold} x={50} y={70} scale={1.15} />
      </svg>
    </div>
  );
}
