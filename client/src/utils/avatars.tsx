import type { ReactNode } from 'react';

export interface PresetAvatarMeta {
  id: string;
  label: string;
  bg: string;
}

export const PRESET_AVATARS: readonly PresetAvatarMeta[] = [
  { id: 'preset:royal-king', label: 'Royal King', bg: 'linear-gradient(135deg, #b45309, #f59e0b)' },
  { id: 'preset:scarlet-queen', label: 'Scarlet Queen', bg: 'linear-gradient(135deg, #9f1239, #f43f5e)' },
  { id: 'preset:cosmic-jester', label: 'Cosmic Jester', bg: 'linear-gradient(135deg, #6d28d9, #ec4899)' },
  { id: 'preset:ace-ninja', label: 'Shadow Ninja', bg: 'linear-gradient(135deg, #1e293b, #475569)' },
  { id: 'preset:cyber-fox', label: 'Cyber Fox', bg: 'linear-gradient(135deg, #c2410c, #fb923c)' },
  { id: 'preset:golden-tiger', label: 'Golden Tiger', bg: 'linear-gradient(135deg, #a16207, #facc15)' },
  { id: 'preset:mystic-owl', label: 'Mystic Owl', bg: 'linear-gradient(135deg, #1d4ed8, #38bdf8)' },
  { id: 'preset:neon-cat', label: 'Neon Cat', bg: 'linear-gradient(135deg, #be185d, #e879f9)' },
  { id: 'preset:panda-club', label: 'Panda Club', bg: 'linear-gradient(135deg, #047857, #34d399)' },
  { id: 'preset:space-knight', label: 'Space Knight', bg: 'linear-gradient(135deg, #334155, #38bdf8)' },
  { id: 'preset:flame-phoenix', label: 'Flame Phoenix', bg: 'linear-gradient(135deg, #991b1b, #f97316)' },
  { id: 'preset:samurai-spade', label: 'Samurai', bg: 'linear-gradient(135deg, #4c1d95, #a855f7)' },
  { id: 'preset:astro-bunny', label: 'Astro Bunny', bg: 'linear-gradient(135deg, #4338ca, #818cf8)' },
  { id: 'preset:diamond-wizard', label: 'Card Wizard', bg: 'linear-gradient(135deg, #0f766e, #2dd4bf)' },
] as const;

function renderPresetSvg(id: string): ReactNode {
  switch (id) {
    case 'preset:royal-king':
      return (
        <>
          <circle cx="32" cy="34" r="15" fill="#fde68a" />
          <path d="M18 25 L22 12 L29 19 L32 10 L35 19 L42 12 L46 25 Z" fill="#facc15" stroke="#78350f" strokeWidth="1.8" />
          <circle cx="27" cy="33" r="2" fill="#1e293b" />
          <circle cx="37" cy="33" r="2" fill="#1e293b" />
          <path d="M24 41 Q32 47 40 41 L38 49 Q32 52 26 49 Z" fill="#cbd5e1" stroke="#475569" strokeWidth="1.2" />
        </>
      );
    case 'preset:scarlet-queen':
      return (
        <>
          <path d="M16 48 Q16 20 32 18 Q48 20 48 48 Z" fill="#31102f" />
          <circle cx="32" cy="35" r="13" fill="#ffedd5" />
          <path d="M22 23 L26 14 L32 19 L38 14 L42 23 Z" fill="#fbbf24" stroke="#78350f" strokeWidth="1.5" />
          <circle cx="27" cy="34" r="1.9" fill="#1e293b" />
          <circle cx="37" cy="34" r="1.9" fill="#1e293b" />
          <path d="M28 40 Q32 43.5 36 40" fill="none" stroke="#e11d48" strokeWidth="2.2" strokeLinecap="round" />
        </>
      );
    case 'preset:cosmic-jester':
      return (
        <>
          <path d="M32 28 Q16 14 14 28 Q24 27 28 32 Z" fill="#e11d48" stroke="#0f172a" strokeWidth="1.4" />
          <path d="M32 28 Q48 14 50 28 Q40 27 36 32 Z" fill="#0f172a" stroke="#0f172a" strokeWidth="1.4" />
          <circle cx="14" cy="28" r="2.6" fill="#facc15" />
          <circle cx="50" cy="28" r="2.6" fill="#facc15" />
          <circle cx="32" cy="38" r="12" fill="#f8fafc" stroke="#0f172a" strokeWidth="1.5" />
          <circle cx="28" cy="36" r="1.8" fill="#0f172a" />
          <circle cx="36" cy="36" r="1.8" fill="#0f172a" />
          <path d="M26 42 Q32 47 38 42" fill="none" stroke="#e11d48" strokeWidth="2.4" strokeLinecap="round" />
        </>
      );
    case 'preset:ace-ninja':
      return (
        <>
          <circle cx="32" cy="34" r="16" fill="#0f172a" stroke="#38bdf8" strokeWidth="1.6" />
          <rect x="20" y="28" width="24" height="10" rx="5" fill="#fde68a" />
          <circle cx="27" cy="33" r="2" fill="#0f172a" />
          <circle cx="37" cy="33" r="2" fill="#0f172a" />
          <path d="M17 24 Q32 20 47 24" fill="none" stroke="#ef4444" strokeWidth="3.2" strokeLinecap="round" />
        </>
      );
    case 'preset:cyber-fox':
      return (
        <>
          <polygon points="16,15 26,28 18,35" fill="#f97316" stroke="#431407" strokeWidth="1.4" />
          <polygon points="48,15 38,28 46,35" fill="#f97316" stroke="#431407" strokeWidth="1.4" />
          <circle cx="32" cy="37" r="15" fill="#fb923c" />
          <path d="M19 39 Q32 51 45 39 Q38 48 32 49 Q26 48 19 39 Z" fill="#fff7ed" />
          <circle cx="26" cy="35" r="2.2" fill="#0f172a" />
          <circle cx="38" cy="35" r="2.2" fill="#0f172a" />
          <polygon points="32,42 29,39 35,39" fill="#0f172a" />
        </>
      );
    case 'preset:golden-tiger':
      return (
        <>
          <circle cx="20" cy="22" r="5" fill="#f59e0b" />
          <circle cx="44" cy="22" r="5" fill="#f59e0b" />
          <circle cx="32" cy="36" r="15" fill="#fbbf24" />
          <path d="M22 25 L26 29 M42 25 L38 29 M32 22 L32 27" stroke="#451a03" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="26.5" cy="34" r="2.1" fill="#1e293b" />
          <circle cx="37.5" cy="34" r="2.1" fill="#1e293b" />
          <ellipse cx="32" cy="42" rx="6" ry="4" fill="#fef3c7" />
          <polygon points="32,41 29.5,38.5 34.5,38.5" fill="#be123c" />
        </>
      );
    case 'preset:mystic-owl':
      return (
        <>
          <ellipse cx="32" cy="36" rx="16" ry="15" fill="#1e3a8a" />
          <circle cx="25" cy="34" r="6.5" fill="#f8fafc" stroke="#38bdf8" strokeWidth="1.5" />
          <circle cx="39" cy="34" r="6.5" fill="#f8fafc" stroke="#38bdf8" strokeWidth="1.5" />
          <circle cx="25.5" cy="34" r="2.6" fill="#0f172a" />
          <circle cx="38.5" cy="34" r="2.6" fill="#0f172a" />
          <polygon points="32,42 28.5,36 35.5,36" fill="#f59e0b" />
        </>
      );
    case 'preset:neon-cat':
      return (
        <>
          <polygon points="18,16 27,26 17,32" fill="#f472b6" />
          <polygon points="46,16 37,26 47,32" fill="#f472b6" />
          <circle cx="32" cy="37" r="14.5" fill="#fbcfe8" />
          <circle cx="26.5" cy="35" r="2.2" fill="#701a75" />
          <circle cx="37.5" cy="35" r="2.2" fill="#701a75" />
          <path d="M29 41 Q32 44 35 41" fill="none" stroke="#be185d" strokeWidth="2" strokeLinecap="round" />
          <path d="M16 37 L22 38 M48 37 L42 38" stroke="#be185d" strokeWidth="1.4" strokeLinecap="round" />
        </>
      );
    case 'preset:panda-club':
      return (
        <>
          <circle cx="20" cy="22" r="5.5" fill="#0f172a" />
          <circle cx="44" cy="22" r="5.5" fill="#0f172a" />
          <circle cx="32" cy="36" r="15" fill="#f8fafc" />
          <ellipse cx="26" cy="34" rx="4.2" ry="5" transform="rotate(-15 26 34)" fill="#0f172a" />
          <ellipse cx="38" cy="34" rx="4.2" ry="5" transform="rotate(15 38 34)" fill="#0f172a" />
          <circle cx="26" cy="33.5" r="1.5" fill="#ffffff" />
          <circle cx="38" cy="33.5" r="1.5" fill="#ffffff" />
          <ellipse cx="32" cy="40.5" rx="2.6" ry="1.8" fill="#0f172a" />
        </>
      );
    case 'preset:space-knight':
      return (
        <>
          <rect x="18" y="20" width="28" height="29" rx="13" fill="#cbd5e1" stroke="#334155" strokeWidth="1.8" />
          <rect x="22" y="28" width="20" height="8" rx="4" fill="#0ea5e9" stroke="#0369a1" strokeWidth="1.4" />
          <line x1="26" y1="31" x2="38" y2="31" stroke="#bae6fd" strokeWidth="2" strokeLinecap="round" />
          <rect x="29" y="13" width="6" height="8" rx="2" fill="#f43f5e" />
        </>
      );
    case 'preset:flame-phoenix':
      return (
        <>
          <path d="M32 13 Q42 22 46 34 Q46 48 32 50 Q18 48 18 34 Q22 22 32 13 Z" fill="#f97316" />
          <path d="M32 21 Q38 28 39 36 Q39 44 32 45 Q25 44 25 36 Q26 28 32 21 Z" fill="#fde047" />
          <circle cx="28" cy="34" r="1.8" fill="#7c2d12" />
          <circle cx="36" cy="34" r="1.8" fill="#7c2d12" />
          <polygon points="32,42 29,37 35,37" fill="#dc2626" />
        </>
      );
    case 'preset:samurai-spade':
      return (
        <>
          <path d="M16 32 Q32 14 48 32 L45 48 L19 48 Z" fill="#1e1b4b" stroke="#c084fc" strokeWidth="1.5" />
          <path d="M25 18 L32 12 L39 18 L32 25 Z" fill="#facc15" />
          <rect x="23" y="29" width="18" height="9" rx="3" fill="#fde68a" />
          <circle cx="28" cy="33.5" r="1.8" fill="#0f172a" />
          <circle cx="36" cy="33.5" r="1.8" fill="#0f172a" />
        </>
      );
    case 'preset:astro-bunny':
      return (
        <>
          <ellipse cx="25" cy="20" rx="4" ry="10" fill="#f8fafc" stroke="#818cf8" strokeWidth="1.4" />
          <ellipse cx="39" cy="20" rx="4" ry="10" fill="#f8fafc" stroke="#818cf8" strokeWidth="1.4" />
          <circle cx="32" cy="39" r="13" fill="#f8fafc" />
          <circle cx="27.5" cy="37" r="1.9" fill="#1e1b4b" />
          <circle cx="36.5" cy="37" r="1.9" fill="#1e1b4b" />
          <polygon points="32,43 29.5,40.5 34.5,40.5" fill="#f472b6" />
        </>
      );
    case 'preset:diamond-wizard':
    default:
      return (
        <>
          <polygon points="32,12 19,29 45,29" fill="#0f766e" stroke="#5eead4" strokeWidth="1.5" />
          <ellipse cx="32" cy="29" rx="17" ry="3.5" fill="#14b8a6" />
          <circle cx="32" cy="39" r="11" fill="#fde68a" />
          <circle cx="28" cy="37.5" r="1.8" fill="#0f172a" />
          <circle cx="36" cy="37.5" r="1.8" fill="#0f172a" />
          <path d="M23 44 Q32 54 41 44 Z" fill="#f8fafc" />
        </>
      );
  }
}

export function isImageAvatar(avatar?: string): boolean {
  if (!avatar) return false;
  return (
    avatar.startsWith('data:image/') ||
    avatar.startsWith('http://') ||
    avatar.startsWith('https://') ||
    avatar.startsWith('/')
  );
}

export function AvatarGraphic({
  avatar,
  alt,
  fallbackInitials,
}: {
  avatar?: string;
  alt: string;
  fallbackInitials: string;
}) {
  if (isImageAvatar(avatar)) {
    return (
      <img
        src={avatar}
        alt={alt}
        className="avatar-photo-img"
      />
    );
  }

  const preset = PRESET_AVATARS.find((p) => p.id === avatar);
  if (preset) {
    return (
      <svg
        viewBox="0 0 64 64"
        className="avatar-preset-svg"
        role="img"
        aria-label={preset.label}
      >
        <defs>
          <linearGradient id={`av-${preset.id.replace(':', '-')}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={preset.bg.match(/#[0-9a-f]{6}/gi)?.[0] ?? '#4338ca'} />
            <stop offset="100%" stopColor={preset.bg.match(/#[0-9a-f]{6}/gi)?.[1] ?? '#a855f7'} />
          </linearGradient>
        </defs>
        <circle
          cx="32"
          cy="32"
          r="31"
          fill={`url(#av-${preset.id.replace(':', '-')})`}
        />
        {renderPresetSvg(preset.id)}
      </svg>
    );
  }

  return (
    <span className="seat-avatar-inner" aria-hidden="true">
      {fallbackInitials}
    </span>
  );
}

/**
 * Reads a gallery image file and center-crops/compresses it cleanly to <= 128x128 JPEG
 * so custom photos render crisply and stay lightweight over WebSocket / localStorage.
 */
export function processAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl.startsWith('data:image/')) {
        reject(new Error('Please choose a valid image file.'));
        return;
      }

      if (typeof document === 'undefined' || typeof Image === 'undefined') {
        resolve(rawDataUrl);
        return;
      }

      const canvas = document.createElement('canvas');
      const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }

      let settled = false;
      const finish = (value: string) => {
        if (!settled) {
          settled = true;
          clearTimeout(timeoutId);
          resolve(value);
        }
      };

      const timeoutId = setTimeout(() => finish(rawDataUrl), 1500);
      const img = new Image();
      img.onerror = () => finish(rawDataUrl);
      img.onload = () => {
        try {
          const size = 128;
          canvas.width = size;
          canvas.height = size;
          if (img.width <= 0 || img.height <= 0) {
            finish(rawDataUrl);
            return;
          }
          const minSide = Math.min(img.width, img.height);
          const sx = (img.width - minSide) / 2;
          const sy = (img.height - minSide) / 2;
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
          finish(canvas.toDataURL('image/jpeg', 0.8));
        } catch {
          finish(rawDataUrl);
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}
