export const BGM_URL = '/audio/bgm.mp3';
export const DEFAULT_MUSIC_VOLUME = 50;

let sharedBgmEl: HTMLAudioElement | null = null;
let bgmUnlocked = false;
let currentVolume = DEFAULT_MUSIC_VOLUME;
let currentMuted = false;

export function clampVolume(volume: number): number {
  if (!Number.isFinite(volume)) return DEFAULT_MUSIC_VOLUME;
  return Math.max(0, Math.min(100, Math.round(volume)));
}

function getOrCreateBgmElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof window.Audio !== 'function') {
    return null;
  }
  if (!sharedBgmEl) {
    try {
      const audio = new window.Audio(BGM_URL);
      audio.loop = true;
      audio.preload = 'auto';
      sharedBgmEl = audio;
    } catch {
      return null;
    }
  }
  return sharedBgmEl;
}

function applyBgmState(tryPlay: boolean): void {
  const audio = getOrCreateBgmElement();
  if (!audio) return;

  const effectiveMuted = currentMuted || currentVolume <= 0;
  try {
    audio.loop = true;
    audio.muted = effectiveMuted;
    audio.volume = effectiveMuted ? 0 : currentVolume / 100;

    if (effectiveMuted) {
      audio.pause?.();
      return;
    }

    if (tryPlay && audio.paused !== false) {
      const playPromise = audio.play?.();
      if (playPromise && typeof playPromise.catch === 'function') {
        void playPromise.catch(() => {
          // Silently wait until next user interaction if autoplay is blocked.
        });
      }
    }
  } catch {
    // Safe no-op in headless/JSDOM environments without media playback.
  }
}

/**
 * Unlock and begin looping background music on the user's first tap/interaction.
 */
export function unlockBgMusic(volume = currentVolume, muted = currentMuted): void {
  bgmUnlocked = true;
  currentVolume = clampVolume(volume);
  currentMuted = muted;
  applyBgmState(true);
}

/**
 * Update background music volume (0..100) and mute state in real time.
 */
export function syncBgMusic(
  volume: number,
  muted: boolean,
  fromUserGesture = false,
): void {
  currentVolume = clampVolume(volume);
  currentMuted = muted;
  if (fromUserGesture) {
    bgmUnlocked = true;
  }
  applyBgmState(bgmUnlocked || fromUserGesture);
}

export function stopBgMusic(): void {
  if (!sharedBgmEl) return;
  try {
    sharedBgmEl.pause?.();
  } catch {
    // Ignore pause errors in headless/JSDOM.
  }
}

export function resetBgMusicForTests(): void {
  stopBgMusic();
  sharedBgmEl = null;
  bgmUnlocked = false;
  currentVolume = DEFAULT_MUSIC_VOLUME;
  currentMuted = false;
}
