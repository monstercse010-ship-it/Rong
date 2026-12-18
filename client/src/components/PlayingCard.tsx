import type { Card, Suit } from '@rong/shared';

export const SUIT_INFO: Record<
  Suit,
  { symbol: string; label: string; isRed: boolean }
> = {
  spade: { symbol: '♠', label: 'Spades', isRed: false },
  heart: { symbol: '♥', label: 'Hearts', isRed: true },
  diamond: { symbol: '♦', label: 'Diamonds', isRed: true },
  club: { symbol: '♣', label: 'Clubs', isRed: false },
};

export function formatCardName(card: Card): string {
  if (card.kind === 'joker') {
    return card.label;
  }
  return `${card.rank} of ${SUIT_INFO[card.suit].label}`;
}

interface PlayingCardProps {
  card: Card;
  interactive?: boolean;
  playable?: boolean;
  dimmed?: boolean;
  compact?: boolean;
  isTrump?: boolean;
  onClick?: () => void;
}

export function PlayingCard({
  card,
  interactive = false,
  playable = false,
  dimmed = false,
  compact = false,
  isTrump = false,
  onClick,
}: PlayingCardProps) {
  const isRed = card.kind === 'standard' && SUIT_INFO[card.suit].isRed;
  const classNames = [
    'playing-card',
    card.kind === 'joker' ? 'joker' : isRed ? 'red' : '',
    playable ? 'playable' : '',
    dimmed ? 'dimmed' : '',
    compact ? 'compact' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const content =
    card.kind === 'joker' ? (
      <>
        <span className="card-corner">
          <span>JOK</span>
          <span aria-hidden="true">★</span>
        </span>
        <span className="card-center" aria-hidden="true">
          🃏
        </span>
        <span className="card-corner card-corner-bottom" aria-hidden="true">
          <span>JOK</span>
          <span>★</span>
        </span>
      </>
    ) : (
      <>
        <span className="card-corner">
          <span>{card.rank}</span>
          <span aria-hidden="true">{SUIT_INFO[card.suit].symbol}</span>
        </span>
        <span className="card-center" aria-hidden="true">
          {SUIT_INFO[card.suit].symbol}
        </span>
        <span className="card-corner card-corner-bottom" aria-hidden="true">
          <span>{card.rank}</span>
          <span>{SUIT_INFO[card.suit].symbol}</span>
        </span>
      </>
    );

  if (!interactive) {
    return (
      <div className={classNames} aria-label={formatCardName(card)}>
        {content}
        {isTrump && (
          <span
            className="visually-hidden"
          >
            (Trump suit)
          </span>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      className={classNames}
      aria-disabled={!playable}
      aria-label={`${formatCardName(card)}${isTrump ? ', trump suit' : ''}${playable ? ', playable' : ', not playable this turn'}`}
      onClick={() => {
        if (playable && onClick) {
          onClick();
        }
      }}
    >
      {content}
    </button>
  );
}
