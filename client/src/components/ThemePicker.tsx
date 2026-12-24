import { useEffect, useRef, useState } from 'react';
import type { RoomTheme } from '@rong/shared';
import {
  ROOM_THEME_OPTIONS,
  getRoomThemeMeta,
} from '../theme/roomThemes';

interface ThemePickerProps {
  activeTheme: RoomTheme;
  onSelectTheme: (theme: RoomTheme) => void;
  align?: 'left' | 'right';
  compact?: boolean;
  label?: string;
}

export function ThemePicker({
  activeTheme,
  onSelectTheme,
  align = 'right',
  compact = false,
  label = 'Theme',
}: ThemePickerProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const activeMeta = getRoomThemeMeta(activeTheme);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (wrapRef.current && target && !wrapRef.current.contains(target)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={wrapRef}
      className={`theme-picker-wrap ${compact ? 'is-compact' : ''}`}
      data-testid="theme-picker"
    >
      <button
        type="button"
        className={`theme-picker-btn ${compact ? 'is-compact' : ''}`}
        data-testid="theme-picker-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Choose table theme (current: ${activeMeta.name})`}
        title={`Theme: ${activeMeta.name}`}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span
          className="theme-swatch-orb"
          aria-hidden="true"
          style={{
            background: `linear-gradient(135deg, ${activeMeta.swatchColors[0]} 0%, ${activeMeta.swatchColors[1]} 55%, ${activeMeta.swatchColors[2]} 100%)`,
          }}
        />
        <span className="theme-picker-btn-label">{label}</span>
        {!compact && (
          <span className="theme-picker-btn-current">{activeMeta.name}</span>
        )}
      </button>

      {open && (
        <div
          className={`theme-picker-menu align-${align}`}
          role="menu"
          aria-label="Room themes"
          data-testid="theme-picker-menu"
        >
          <div className="theme-picker-menu-header">Table Theme</div>
          {ROOM_THEME_OPTIONS.map((opt) => {
            const isSelected = opt.id === activeTheme;
            return (
              <button
                key={opt.id}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                data-testid={`theme-option-${opt.id}`}
                className={`theme-option-btn ${isSelected ? 'is-selected' : ''}`}
                onClick={() => {
                  onSelectTheme(opt.id);
                  setOpen(false);
                }}
              >
                <span
                  className="theme-option-swatch"
                  aria-hidden="true"
                  style={{
                    background: `radial-gradient(circle at 30% 30%, ${opt.swatchColors[2]} 0%, ${opt.swatchColors[1]} 45%, ${opt.swatchColors[0]} 100%)`,
                  }}
                />
                <span className="theme-option-text">
                  <span className="theme-option-name">{opt.name}</span>
                  <span className="theme-option-sub">{opt.subtitle}</span>
                </span>
                {isSelected && (
                  <span className="theme-option-check" aria-hidden="true">
                    ✓
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
