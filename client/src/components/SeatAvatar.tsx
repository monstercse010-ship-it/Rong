import type { SeatInfo } from '@rong/shared';
import { CardBack } from './Card';
import { AvatarGraphic } from '../utils/avatars';

interface SeatAvatarProps {
  seat: SeatInfo;
  active?: boolean;
  timerPct?: number;
}

export function SeatAvatar({
  seat,
  active = false,
  timerPct = 100,
}: SeatAvatarProps) {
  const radius = 20;
  const circumference = 2 * Math.PI * radius;
  const clampedPct = Math.max(0, Math.min(100, timerPct));
  const dashOffset = circumference * (1 - clampedPct / 100);

  const initials =
    seat.kind === 'empty'
      ? '+'
      : seat.kind === 'bot'
        ? 'BOT'
        : seat.name
            .split(/\s+/)
            .map((part) => part[0] ?? '')
            .join('')
            .slice(0, 2)
            .toUpperCase() || 'P';

  return (
    <div
      className={`seat-avatar team-${seat.team} ${seat.kind === 'empty' ? 'is-empty' : ''} ${active ? 'is-active' : ''}`}
    >
      {active && (
        <svg className="timer-ring" viewBox="0 0 48 48" aria-hidden="true">
          <circle className="timer-ring-track" cx="24" cy="24" r={radius} />
          <circle
            className="timer-ring-progress"
            cx="24"
            cy="24"
            r={radius}
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
          />
        </svg>
      )}
      <AvatarGraphic
        avatar={seat.avatar}
        alt={seat.name}
        fallbackInitials={initials}
      />
    </div>
  );
}

export function CardBackFan({ count }: { count: number }) {
  if (count <= 0) {
    return (
      <span className="fan-count-label" aria-label="0 cards">
        0 cards
      </span>
    );
  }

  const mid = (count - 1) / 2;

  return (
    <div
      className="card-back-fan"
      aria-label={`${count} cards in hand`}
      title={`${count} cards`}
    >
      <div className="card-back-fan-cards" aria-hidden="true">
        {Array.from({ length: count }, (_, idx) => {
          const offset = idx - mid;
          const angle = offset * 3.8;
          const translateX = offset * 4.2;
          return (
            <CardBack
              key={idx}
              size={18}
              style={{
                position: 'absolute',
                transform: `translateX(${translateX}px) rotate(${angle}deg)`,
              }}
            />
          );
        })}
      </div>
      <span className="fan-count-label">{count}</span>
    </div>
  );
}
