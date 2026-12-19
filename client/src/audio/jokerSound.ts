export const JOKER_SOUND_DURATION_SEC = 4.0;
export const JOKER_SOUND_DURATION_MS = 4000;

type AudioCtxCtor = typeof AudioContext;

let sharedCtx: AudioContext | null = null;
let activeMasterGain: GainNode | null = null;
let activeOscillators: OscillatorNode[] = [];
let activeStopTimer: ReturnType<typeof setTimeout> | null = null;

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

function getOrCreateAudioContext(): AudioContext | null {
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

/**
 * Create or resume the Web Audio context on the user's first tap/interaction.
 * Safe no-op in headless/test environments or if audio is blocked.
 */
export function unlockJokerAudio(): void {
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
}

/**
 * Stop any currently playing Joker jingle immediately.
 */
export function stopJokerSound(): void {
  if (activeStopTimer !== null) {
    clearTimeout(activeStopTimer);
    activeStopTimer = null;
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

/** Play a playful 4.0-second synthesized jingle; restarts from t=0 if already playing. */
export function playJokerSound(muted = false): void {
  stopJokerSound();
  if (muted) {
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

    // Playful circus/jester arpeggio across 4.0 seconds (C5 -> E5 -> G5 -> A5 -> G5 -> C6 flourish).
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
      if (activeMasterGain === masterGain) {
        stopJokerSound();
      }
    }, JOKER_SOUND_DURATION_MS);
  } catch {
    // Skip silently if browser audio playback throws or is blocked.
    stopJokerSound();
  }
}

export function resetJokerAudioForTests(): void {
  stopJokerSound();
  sharedCtx = null;
}
