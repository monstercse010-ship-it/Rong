export const JOKER_SOUND_URL = '/audio/joker.mp4';
export const JOKER_SOUND_DURATION_SEC = 4.0;
export const JOKER_SOUND_DURATION_MS = 4000;

type AudioCtxCtor = typeof AudioContext;

let sharedCtx: AudioContext | null = null;
let sharedAudioEl: HTMLAudioElement | null = null;
let decodedJokerBuffer: AudioBuffer | null = null;
let decodePromise: Promise<AudioBuffer | null> | null = null;
let activeBufferSource: AudioBufferSourceNode | null = null;
let activeMasterGain: GainNode | null = null;
let activeOscillators: OscillatorNode[] = [];
let activeStopTimer: ReturnType<typeof setTimeout> | null = null;
let playbackToken = 0;

function getAudioContextConstructor(): AudioCtxCtor | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as unknown as {
    AudioContext?: AudioCtxCtor;
    webkitAudioContext?: AudioCtxCtor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

export function getSharedSfxAudioContext(): AudioContext | null {
  if (sharedCtx && sharedCtx.state !== 'closed') {
    return sharedCtx;
  }
  const Ctor = getAudioContextConstructor();
  if (!Ctor) {
    return null;
  }
  try {
    sharedCtx = new Ctor();
    return sharedCtx;
  } catch {
    return null;
  }
}

function getOrCreateAudioContext(): AudioContext | null {
  return getSharedSfxAudioContext();
}

function getOrCreateAudioElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof window.Audio !== 'function') {
    return null;
  }
  if (!sharedAudioEl) {
    try {
      const audio = new window.Audio(JOKER_SOUND_URL);
      audio.preload = 'auto';
      audio.volume = 0.9;
      sharedAudioEl = audio;
    } catch {
      return null;
    }
  }
  return sharedAudioEl;
}

function preloadAndDecodeJokerBuffer(ctx: AudioContext): Promise<AudioBuffer | null> {
  if (decodedJokerBuffer) {
    return Promise.resolve(decodedJokerBuffer);
  }
  if (decodePromise) {
    return decodePromise;
  }
  if (typeof fetch !== 'function' || typeof ctx.decodeAudioData !== 'function') {
    return Promise.resolve(null);
  }

  decodePromise = fetch(JOKER_SOUND_URL)
    .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`HTTP ${res.status}`))))
    .then((arrayBuf) => ctx.decodeAudioData(arrayBuf))
    .then((audioBuf) => {
      decodedJokerBuffer = audioBuf;
      return audioBuf;
    })
    .catch(() => {
      decodePromise = null;
      return null;
    });

  return decodePromise;
}

/**
 * Unlock audio playback on the user's first tap/interaction anywhere in the app.
 * Resumes the shared AudioContext and pre-decodes /audio/joker.mp4 for mobile & bot turns.
 */
export function unlockJokerAudio(): void {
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
        // Silently ignore if browser autoplay policy still blocks resume.
      });
    } catch {
      // Silently ignore errors when resuming AudioContext.
    }
  }

  void preloadAndDecodeJokerBuffer(ctx);
}

/**
 * Stop any currently playing Joker sound effect or fallback jingle immediately.
 */
export function stopJokerSound(): void {
  playbackToken += 1;
  if (activeStopTimer !== null) {
    clearTimeout(activeStopTimer);
    activeStopTimer = null;
  }

  if (activeBufferSource) {
    try {
      activeBufferSource.stop();
    } catch {
      // Ignore already-stopped buffer source.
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

  for (const osc of activeOscillators) {
    try {
      osc.stop();
    } catch {
      // Ignore already-stopped oscillators.
    }
    try {
      osc.disconnect();
    } catch {
      // Ignore disconnect errors.
    }
  }
  activeOscillators = [];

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
    gain.gain.setValueAtTime(0.95, startTime + Math.max(0, JOKER_SOUND_DURATION_SEC - 0.15));
    gain.gain.linearRampToValueAtTime(0.0001, startTime + JOKER_SOUND_DURATION_SEC);

    source.connect(gain);
    gain.connect(ctx.destination);

    source.start(startTime, 0, Math.min(buffer.duration || JOKER_SOUND_DURATION_SEC, JOKER_SOUND_DURATION_SEC));
    activeBufferSource = source;
    activeMasterGain = gain;
    activeStopTimer = setTimeout(() => {
      if (token === playbackToken) {
        stopJokerSound();
      }
    }, JOKER_SOUND_DURATION_MS);
    return true;
  } catch {
    return false;
  }
}

function playSynthesizedJokerFallback(token: number): void {
  if (token !== playbackToken) {
    return;
  }
  const ctx = getOrCreateAudioContext();
  if (!ctx) {
    return;
  }

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Skip silently if still blocked.
      });
    }

    const startTime = ctx.currentTime;
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, startTime);
    masterGain.gain.linearRampToValueAtTime(0.22, startTime + 0.04);
    masterGain.gain.setValueAtTime(0.22, startTime + JOKER_SOUND_DURATION_SEC - 0.35);
    masterGain.gain.exponentialRampToValueAtTime(
      0.0001,
      startTime + JOKER_SOUND_DURATION_SEC,
    );
    masterGain.connect(ctx.destination);
    activeMasterGain = masterGain;

    const notes: Array<[freq: number, offsetSec: number, durSec: number, type: OscillatorType]> = [
      [523.25, 0.0, 0.24, 'triangle'],
      [659.25, 0.22, 0.24, 'triangle'],
      [783.99, 0.44, 0.26, 'triangle'],
      [987.77, 0.68, 0.22, 'sine'],
      [1046.5, 0.9, 0.42, 'triangle'],
      [880.0, 1.38, 0.22, 'triangle'],
      [987.77, 1.62, 0.22, 'triangle'],
      [1046.5, 1.88, 0.38, 'triangle'],
      [783.99, 2.34, 0.22, 'sine'],
      [987.77, 2.58, 0.24, 'triangle'],
      [1174.66, 2.84, 0.3, 'triangle'],
      [1046.5, 3.16, 0.84, 'sine'],
      [523.25, 3.16, 0.84, 'triangle'],
    ];

    const scheduled: OscillatorNode[] = [];
    for (const [freq, offset, dur, oscType] of notes) {
      const osc = ctx.createOscillator();
      const noteGain = ctx.createGain();
      osc.type = oscType;
      osc.frequency.setValueAtTime(freq, startTime + offset);

      const noteStart = startTime + offset;
      const noteEnd = Math.min(startTime + JOKER_SOUND_DURATION_SEC, noteStart + dur);
      noteGain.gain.setValueAtTime(0.0001, noteStart);
      noteGain.gain.linearRampToValueAtTime(0.65, noteStart + 0.025);
      noteGain.gain.exponentialRampToValueAtTime(0.001, noteEnd);

      osc.connect(noteGain);
      noteGain.connect(masterGain);

      osc.start(noteStart);
      osc.stop(noteEnd + 0.01);
      scheduled.push(osc);
    }

    activeOscillators = scheduled;
    activeStopTimer = setTimeout(() => {
      if (token === playbackToken) {
        stopJokerSound();
      }
    }, JOKER_SOUND_DURATION_MS);
  } catch {
    stopJokerSound();
  }
}

/**
 * Play the 4.0-second Joker sound effect (/audio/joker.mp4), restarting from t=0 on overlap.
 * Prefers pre-decoded Web Audio buffer (reliable across mobile/bot turns), then <audio>,
 * then Web Audio synthesis fallback.
 */
export function playJokerSound(muted = false): void {
  stopJokerSound();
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
    if (decodedJokerBuffer && playDecodedBuffer(ctx, decodedJokerBuffer, currentToken)) {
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
            stopJokerSound();
          }
        }, JOKER_SOUND_DURATION_MS);
        void playPromise.catch(() => {
          if (currentToken !== playbackToken) return;
          if (ctx) {
            void preloadAndDecodeJokerBuffer(ctx).then((buf) => {
              if (currentToken !== playbackToken) return;
              if (!buf || !playDecodedBuffer(ctx, buf, currentToken)) {
                playSynthesizedJokerFallback(currentToken);
              }
            });
          } else {
            playSynthesizedJokerFallback(currentToken);
          }
        });
        return;
      }
    } catch {
      // JSDOM or blocked media element falls through to buffer/Web Audio fallback.
    }
  }

  if (ctx && typeof ctx.decodeAudioData === 'function' && typeof fetch === 'function') {
    void preloadAndDecodeJokerBuffer(ctx).then((buf) => {
      if (currentToken !== playbackToken) return;
      if (!buf || !playDecodedBuffer(ctx, buf, currentToken)) {
        playSynthesizedJokerFallback(currentToken);
      }
    });
    return;
  }

  playSynthesizedJokerFallback(currentToken);
}

export function resetJokerAudioForTests(): void {
  stopJokerSound();
  sharedCtx = null;
  sharedAudioEl = null;
  decodedJokerBuffer = null;
  decodePromise = null;
}
