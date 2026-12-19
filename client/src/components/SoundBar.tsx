import type { CSSProperties } from 'react';

interface SoundBarProps {
  volume: number;
  muted: boolean;
  onVolumeChange: (nextVolume: number) => void;
  onToggleMute: () => void;
}

export function SoundBar({
  volume,
  muted,
  onVolumeChange,
  onToggleMute,
}: SoundBarProps) {
  const displayVolume = muted ? 0 : volume;

  return (
    <div
      className="sound-bar-pill"
      data-testid="sound-bar"
      role="region"
      aria-label="Music sound bar"
    >
      <span className="sound-bar-label" aria-hidden="true">
        ♪ Music
      </span>

      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={displayVolume}
        className="sound-bar-slider"
        data-testid="music-volume-slider"
        aria-label="Music volume"
        style={
          {
            '--slider-pct': `${displayVolume}%`,
          } as CSSProperties
        }
        onChange={(e) => onVolumeChange(Number(e.target.value))}
      />

      <span className="sound-bar-value" data-testid="music-volume-value">
        {displayVolume === 0 || muted ? 'Off' : `${volume}%`}
      </span>

      <button
        type="button"
        className={`sound-bar-toggle ${muted || displayVolume === 0 ? 'is-off' : ''}`}
        data-testid="music-off-btn"
        aria-label={muted || displayVolume === 0 ? 'Turn music on' : 'Turn music off'}
        aria-pressed={muted || displayVolume === 0}
        onClick={onToggleMute}
      >
        {muted || displayVolume === 0 ? 'Off' : 'On'}
      </button>
    </div>
  );
}
