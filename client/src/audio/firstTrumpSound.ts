import { getSharedSfxAudioContext } from './jokerSound';

export const FIRST_TRUMP_SOUND_URL = '/audio/first-trump.mp4';
export const FIRST_TRUMP_MAX_DURATION_SEC = 10.0;
export const FIRST_TRUMP_MAX_DURATION_MS = 10_000;

let sharedAudioEl: HTMLAudioElement | null = null;
let decodedBuffer: AudioBuffer | null = null;
let decodePromise: Promise<AudioBuffer | null> | null = null;
let activeBufferSource: AudioBufferSourceNode | null = null;
let activeMasterGain: GainNode | null = null;
let activeStopTimer: ReturnType<typeof setTimeout> | null = null;
let playbackToken = 0;

function getOrCreateAudioContext(): AudioContext | null {
  return getSharedSfxAudioContext();
}

function getOrCreateAudioElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof window.Audio !== 'function') {
    return null;
  }
  if (!sharedAudioEl) {
    try {
      const audio = new window.Audio(FIRST_TRUMP_SOUND_URL);
      audio.preload = 'auto';
      audio.volume = 0.95;
      sharedAudioEl = audio;
    } catch {
      return null;
    }
  }
  return sharedAudioEl;
}

function preloadAndDecodeBuffer(ctx: AudioContext): Promise<AudioBuffer | null> {
  if (decodedBuffer) {
    return Promise.resolve(decodedBuffer);
  }
  if (decodePromise) {
    return decodePromise;
  }
  if (typeof fetch !== 'function' || typeof ctx.decodeAudioData !== 'function') {
    return Promise.resolve(null);
  }

  decodePromise = fetch(FIRST_TRUMP_SOUND_URL)
    .then((res) =>
      res.ok ? res.arrayBuffer() : Promise.reject(new Error(`HTTP ${res.status}`)),
    )
    .then((arrayBuf) => ctx.decodeAudioData(arrayBuf))
    .then((audioBuf) => {
      decodedBuffer = audioBuf;
      return audioBuf;
    })
    .catch(() => {
      decodePromise = null;
      return null;
    });

  return decodePromise;
}

/**
 * Unlock and pre-decode /audio/first-trump.mp4 on user gesture.
 * Independent of background Music mute state.
 */
export function unlockFirstTrumpAudio(): void {
  const audio = getOrCreateAudioElement();
  if (audio) {
    try {
      audio.load?.();
    } catch {
      // Ignore environments without HTMLAudioElement.load.
    }
  }

  const ctx = getOrCreateAudioContext();
  if (!ctx) return;

  if (ctx.state === 'suspended') {
    try {
      void ctx.resume().catch(() => {
        // Silently ignore if browser autoplay policy blocks resume.
      });
    } catch {
      // Silently ignore errors when resuming AudioContext.
    }
  }

  void preloadAndDecodeBuffer(ctx);
}

/**
 * Stop any currently playing first-trump SFX immediately.
 */
export function stopFirstTrumpSound(): void {
  playbackToken += 1;
  if (activeStopTimer !== null) {
    clearTimeout(activeStopTimer);
    activeStopTimer = null;
  }

  if (activeBufferSource) {
    try {
      activeBufferSource.stop();
    } catch {
      // Ignore already-stopped source.
    }
    try {
      activeBufferSource.disconnect();
    } catch {
      // Ignore disconnect errors.
    }
    activeBufferSource = null;
  }

  if (sharedAudioEl) {
    try {
      sharedAudioEl.pause?.();
      sharedAudioEl.currentTime = 0;
    } catch {
      // Ignore pause/seek errors in headless/test environments.
    }
  }

  if (activeMasterGain) {
    try {
      activeMasterGain.disconnect();
    } catch {
      // Ignore disconnect errors.
    }
    activeMasterGain = null;
  }
}

function playDecodedBuffer(
  ctx: AudioContext,
  buffer: AudioBuffer,
  token: number,
): boolean {
  if (token !== playbackToken || typeof ctx.createBufferSource !== 'function') {
    return false;
  }
  try {
    const startTime = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.95, startTime);

    source.connect(gain);
    gain.connect(ctx.destination);

    const durSec = Math.min(
      buffer.duration && buffer.duration > 0
        ? buffer.duration
        : FIRST_TRUMP_MAX_DURATION_SEC,
      FIRST_TRUMP_MAX_DURATION_SEC,
    );
    source.start(startTime, 0, durSec);
    activeBufferSource = source;
    activeMasterGain = gain;
    activeStopTimer = setTimeout(() => {
      if (token === playbackToken) {
        stopFirstTrumpSound();
      }
    }, Math.ceil(durSec * 1000) + 120);
    return true;
  } catch {
    return false;
  }
}

/**
 * Play the first-trump-of-round sound effect (/audio/first-trump.mp4).
 * Controlled strictly by SFX `muted` (never disabled by Music mute).
 */
export function playFirstTrumpSound(muted = false): void {
  stopFirstTrumpSound();
  if (muted) {
    return;
  }

  const currentToken = playbackToken;
  const ctx = getOrCreateAudioContext();
  if (ctx) {
    if (ctx.state === 'suspended') {
      try {
        void ctx.resume().catch(() => {});
      } catch {}
    }
    if (decodedBuffer && playDecodedBuffer(ctx, decodedBuffer, currentToken)) {
      return;
    }
  }

  const audio = getOrCreateAudioElement();
  if (audio) {
    try {
      audio.currentTime = 0;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        activeStopTimer = setTimeout(() => {
          if (currentToken === playbackToken) {
            stopFirstTrumpSound();
          }
        }, FIRST_TRUMP_MAX_DURATION_MS);
        void playPromise.catch(() => {
          if (currentToken !== playbackToken) return;
          if (ctx) {
            void preloadAndDecodeBuffer(ctx).then((buf) => {
              if (currentToken !== playbackToken || !buf) return;
              playDecodedBuffer(ctx, buf, currentToken);
            });
          }
        });
        return;
      }
    } catch {
      // Blocked or headless; fall through to buffer decode.
    }
  }

  if (ctx && typeof ctx.decodeAudioData === 'function' && typeof fetch === 'function') {
    void preloadAndDecodeBuffer(ctx).then((buf) => {
      if (currentToken !== playbackToken || !buf) return;
      playDecodedBuffer(ctx, buf, currentToken);
    });
  }
}

export function resetFirstTrumpAudioForTests(): void {
  stopFirstTrumpSound();
  sharedAudioEl = null;
  decodedBuffer = null;
  decodePromise = null;
}
