/**
 * Procedural Web Audio SFX for machinenstuermer (zero external assets).
 *
 * All sounds are synthesized with oscillators + a reusable white-noise buffer
 * (unlocked on the first user gesture). Every operation is try/catch guarded:
 * if AudioContext is missing, suspended, blocked, or closed, the game stays
 * fully playable and silent and nothing is ever thrown.
 *
 * `@pixi/sound` remains the intended future hook for external music stems;
 * Phase 0 audio is 100% Web Audio synthesis.
 */

import { createRng, nextFloat } from '../core/rng';

/** Canonical SFX names (const object: TS enums are disallowed here). */
export const SFX = {
  shoot: 'shoot',
  shotgun: 'shotgun',
  clogClang: 'clogClang',
  explosion: 'explosion',
  jump: 'jump',
  dashDeflect: 'dashDeflect',
  punchClock: 'punchClock',
} as const;

export type SfxName = (typeof SFX)[keyof typeof SFX];

export const SFX_NAMES: readonly SfxName[] = [
  SFX.shoot,
  SFX.shotgun,
  SFX.clogClang,
  SFX.explosion,
  SFX.jump,
  SFX.dashDeflect,
  SFX.punchClock,
];

export interface AudioSystemOptions {
  /** Master gain 0..1 (default 0.8). */
  masterVolume?: number;
  muted?: boolean;
  /** Auto-attach first-gesture unlock listeners on window (default true). */
  autoAttachUnlock?: boolean;
}

export interface AudioSystem {
  /** Create/resume the AudioContext. Safe to call repeatedly; never throws. */
  unlock(): Promise<boolean>;
  /** Play a synthesized SFX. Returns false if audio is unavailable/suspended. */
  playSfx(name: SfxName): boolean;
  /** Listen for the first click/keydown/touch to unlock audio. */
  attachUnlockListeners(target?: Window | Document | null): void;
  detachUnlockListeners(): void;
  setMasterVolume(volume: number): void;
  getMasterVolume(): number;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  isUnlocked(): boolean;
  isSupported(): boolean;
  destroy(): void;
}

type AudioContextCtor = new (contextOptions?: AudioContextOptions) => AudioContext;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function getAudioContextCtor(): AudioContextCtor | null {
  try {
    if (typeof globalThis === 'undefined') return null;
    const g = globalThis as typeof globalThis & { webkitAudioContext?: AudioContextCtor };
    const ctor = (g.AudioContext as AudioContextCtor | undefined) ?? g.webkitAudioContext;
    return typeof ctor === 'function' ? ctor : null;
  } catch {
    return null;
  }
}

function safeDisconnect(...nodes: Array<AudioNode | null>): void {
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (!node) continue;
    try {
      node.disconnect();
    } catch {
      // Already disconnected / context closed.
    }
  }
}

/**
 * Resume an AudioContext without ever hanging: resolves when resume settles or
 * after `timeoutMs` (autoplay-blocked browsers can leave resume() pending
 * indefinitely until a gesture arrives).
 */
function resumeWithTimeout(context: AudioContext, timeoutMs: number): Promise<void> {
  return new Promise<void>((resolve) => {
    let settled = false;
    const done = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    try {
      const pending = context.resume();
      if (pending && typeof pending.then === 'function') {
        pending.then(done, done);
      } else {
        done();
      }
    } catch {
      done();
    }
  });
}

/** Schedule a pitched oscillator tone with a short attack + exponential decay. */
function playTone(
  context: AudioContext,
  destination: AudioNode,
  type: OscillatorType,
  freqStart: number,
  freqEnd: number,
  start: number,
  duration: number,
  peak: number,
  attack = 0.004,
): void {
  try {
    const osc = context.createOscillator();
    osc.type = type;
    const f0 = Math.max(1, freqStart);
    const f1 = Math.max(1, freqEnd);
    osc.frequency.setValueAtTime(f0, start);
    if (f1 !== f0) {
      osc.frequency.exponentialRampToValueAtTime(f1, start + duration);
    }
    const gain = context.createGain();
    const safePeak = Math.max(0.0003, peak);
    const attackTime = Math.max(0.0005, Math.min(attack, duration * 0.5));
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(safePeak, start + attackTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(gain);
    gain.connect(destination);
    osc.onended = () => {
      safeDisconnect(osc, gain);
    };
    osc.start(start);
    osc.stop(start + duration + 0.02);
  } catch {
    // Never let audio synthesis break gameplay.
  }
}

/** Schedule a filtered, enveloped slice of the shared white-noise buffer. */
function playNoise(
  context: AudioContext,
  destination: AudioNode,
  noise: AudioBuffer,
  rngOffset: number,
  start: number,
  duration: number,
  peak: number,
  filterType: BiquadFilterType,
  freqStart: number,
  freqEnd: number,
  q = 1,
): void {
  try {
    const source = context.createBufferSource();
    source.buffer = noise;
    source.loop = true;

    const filter = context.createBiquadFilter();
    filter.type = filterType;
    const f0 = Math.max(20, freqStart);
    const f1 = Math.max(20, freqEnd);
    filter.frequency.setValueAtTime(f0, start);
    if (f1 !== f0) {
      filter.frequency.exponentialRampToValueAtTime(f1, start + duration);
    }
    filter.Q.value = q;

    const gain = context.createGain();
    const safePeak = Math.max(0.0003, peak);
    const attackTime = Math.min(0.006, duration * 0.4);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(safePeak, start + attackTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(destination);
    source.onended = () => {
      safeDisconnect(source, filter, gain);
    };
    const maxOffset = Math.max(0, noise.duration - 0.05 - duration);
    const offset = maxOffset > 0 ? rngOffset * maxOffset : 0;
    source.start(start, offset);
    source.stop(start + duration + 0.02);
  } catch {
    // Ignore synthesis failures.
  }
}

/** Create an independent procedural audio system (context created lazily). */
export function createAudioSystem(options: AudioSystemOptions = {}): AudioSystem {
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let noiseBufferContext: AudioContext | null = null;

  let masterVolume = clamp01(options.masterVolume ?? 0.8);
  let muted = options.muted ?? false;
  let destroyed = false;

  let unlockTarget: EventTarget | null = null;
  let listenersAttached = false;
  let unlockListeners: Array<{ type: string; handler: EventListener }> = [];

  // Deterministic-ish variation source for pitch jitter + noise offsets.
  const fxRng = createRng(0x0a0d_10ff);

  const applyGain = (): void => {
    if (!masterGain) return;
    try {
      masterGain.gain.value = muted ? 0 : masterVolume;
    } catch {
      // Context may be closed.
    }
  };

  const ensureContext = (): AudioContext | null => {
    if (destroyed) return null;
    if (ctx) return ctx;
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    try {
      const instance = new Ctor();
      const gain = instance.createGain();
      gain.gain.value = muted ? 0 : masterVolume;
      gain.connect(instance.destination);
      ctx = instance;
      masterGain = gain;
      return instance;
    } catch {
      ctx = null;
      masterGain = null;
      return null;
    }
  };

  const getNoiseBuffer = (context: AudioContext): AudioBuffer | null => {
    if (noiseBuffer && noiseBufferContext === context) return noiseBuffer;
    try {
      const length = Math.max(1, Math.floor(context.sampleRate * 0.75));
      const buffer = context.createBuffer(1, length, context.sampleRate);
      const data = buffer.getChannelData(0);
      const noiseRng = createRng(0x00c7_a11e);
      for (let i = 0; i < length; i++) {
        data[i] = nextFloat(noiseRng) * 2 - 1;
      }
      noiseBuffer = buffer;
      noiseBufferContext = context;
      return buffer;
    } catch {
      return null;
    }
  };

  const detachListeners = (): void => {
    if (!listenersAttached) return;
    const target = unlockTarget;
    if (target) {
      for (let i = 0; i < unlockListeners.length; i++) {
        const entry = unlockListeners[i];
        if (!entry) continue;
        try {
          target.removeEventListener(entry.type, entry.handler);
        } catch {
          // Ignore listener removal errors.
        }
      }
    }
    unlockListeners = [];
    unlockTarget = null;
    listenersAttached = false;
  };

  const unlock = async (): Promise<boolean> => {
    if (destroyed) return false;
    const context = ensureContext();
    if (!context) return false;
    try {
      if (context.state === 'suspended') {
        await resumeWithTimeout(context, 700);
      }
      if (context.state === 'running') {
        detachListeners();
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const onGesture: EventListener = () => {
    void unlock().catch(() => false);
  };

  const attachUnlockListeners = (target?: Window | Document | null): void => {
    if (listenersAttached || destroyed) return;
    let resolved: EventTarget | null = target ?? null;
    if (!resolved) {
      try {
        if (typeof window !== 'undefined') resolved = window;
        else if (typeof document !== 'undefined') resolved = document;
      } catch {
        resolved = null;
      }
    }
    if (!resolved) return;

    try {
      const types = ['pointerdown', 'keydown', 'touchstart'];
      for (let i = 0; i < types.length; i++) {
        const type = types[i];
        if (!type) continue;
        resolved.addEventListener(type, onGesture, { passive: true });
        unlockListeners.push({ type, handler: onGesture });
      }
      unlockTarget = resolved;
      listenersAttached = true;
    } catch {
      unlockListeners = [];
      unlockTarget = null;
      listenersAttached = false;
    }
  };

  // -------------------------------------------------------------------------
  // Per-SFX synth recipes
  // -------------------------------------------------------------------------

  const synthShoot = (context: AudioContext, dest: AudioNode, t: number): void => {
    const jitter = 1 + (nextFloat(fxRng) - 0.5) * 0.08;
    const noise = getNoiseBuffer(context);
    playTone(context, dest, 'square', 920 * jitter, 240 * jitter, t, 0.075, 0.16, 0.002);
    playTone(context, dest, 'triangle', 1400 * jitter, 520 * jitter, t, 0.045, 0.1, 0.001);
    if (noise) {
      playNoise(context, dest, noise, nextFloat(fxRng), t, 0.04, 0.1, 'highpass', 2600, 1800, 0.8);
    }
  };

  const synthShotgun = (context: AudioContext, dest: AudioNode, t: number): void => {
    const jitter = 1 + (nextFloat(fxRng) - 0.5) * 0.08;
    const noise = getNoiseBuffer(context);
    playTone(context, dest, 'sawtooth', 160 * jitter, 42 * jitter, t, 0.18, 0.28, 0.002);
    playTone(context, dest, 'sine', 100 * jitter, 32 * jitter, t, 0.28, 0.42, 0.002);
    // Pile-driver piston clank.
    playTone(context, dest, 'square', 240, 150, t + 0.05, 0.07, 0.12, 0.002);
    if (noise) {
      playNoise(context, dest, noise, nextFloat(fxRng), t, 0.28, 0.42, 'lowpass', 3200, 220, 0.7);
      playNoise(context, dest, noise, nextFloat(fxRng), t, 0.06, 0.22, 'bandpass', 1400, 900, 1.4);
    }
  };

  const synthClogClang = (context: AudioContext, dest: AudioNode, t: number): void => {
    const jitter = 1 + (nextFloat(fxRng) - 0.5) * 0.06;
    const noise = getNoiseBuffer(context);
    // Iron-shod wood thunk.
    playTone(context, dest, 'triangle', 210 * jitter, 130 * jitter, t, 0.08, 0.22, 0.002);
    // Inharmonic metallic clang partials.
    playTone(context, dest, 'triangle', 620 * jitter, 560 * jitter, t, 0.22, 0.16, 0.001);
    playTone(context, dest, 'square', 930 * jitter, 880 * jitter, t, 0.16, 0.08, 0.001);
    playTone(context, dest, 'triangle', 1510 * jitter, 1430 * jitter, t, 0.28, 0.11, 0.001);
    if (noise) {
      playNoise(context, dest, noise, nextFloat(fxRng), t, 0.12, 0.14, 'bandpass', 2400, 1200, 2.0);
      // Jam strain ratchet.
      playNoise(context, dest, noise, nextFloat(fxRng), t + 0.05, 0.16, 0.1, 'bandpass', 700, 420, 1.2);
    }
  };

  const synthExplosion = (context: AudioContext, dest: AudioNode, t: number): void => {
    const jitter = 1 + (nextFloat(fxRng) - 0.5) * 0.1;
    const noise = getNoiseBuffer(context);
    playTone(context, dest, 'sine', 86 * jitter, 26 * jitter, t, 0.44, 0.5, 0.003);
    playTone(context, dest, 'sawtooth', 120 * jitter, 34 * jitter, t, 0.22, 0.2, 0.003);
    if (noise) {
      playNoise(context, dest, noise, nextFloat(fxRng), t, 0.52, 0.46, 'lowpass', 2400, 110, 0.6);
      playNoise(context, dest, noise, nextFloat(fxRng), t, 0.1, 0.2, 'highpass', 1800, 900, 0.7);
      playNoise(context, dest, noise, nextFloat(fxRng), t + 0.12, 0.3, 0.12, 'lowpass', 600, 120, 0.8);
    }
  };

  const synthJump = (context: AudioContext, dest: AudioNode, t: number): void => {
    const jitter = 1 + (nextFloat(fxRng) - 0.5) * 0.06;
    playTone(context, dest, 'triangle', 300 * jitter, 640 * jitter, t, 0.11, 0.14, 0.003);
    playTone(context, dest, 'square', 300 * jitter, 520 * jitter, t, 0.07, 0.04, 0.003);
  };

  const synthDashDeflect = (context: AudioContext, dest: AudioNode, t: number): void => {
    const jitter = 1 + (nextFloat(fxRng) - 0.5) * 0.08;
    const noise = getNoiseBuffer(context);
    // Bright metallic clang ping.
    playTone(context, dest, 'triangle', 1480 * jitter, 1360 * jitter, t, 0.14, 0.14, 0.001);
    playTone(context, dest, 'square', 2140 * jitter, 1980 * jitter, t, 0.1, 0.07, 0.001);
    playTone(context, dest, 'triangle', 2960 * jitter, 2700 * jitter, t, 0.2, 0.08, 0.001);
    // Short air whoosh.
    playTone(context, dest, 'sawtooth', 420 * jitter, 180 * jitter, t, 0.06, 0.06, 0.002);
    if (noise) {
      playNoise(context, dest, noise, nextFloat(fxRng), t, 0.08, 0.12, 'highpass', 3200, 2000, 0.8);
    }
  };

  const synthPunchClock = (context: AudioContext, dest: AudioNode, t: number): void => {
    const noise = getNoiseBuffer(context);
    // "ka" click.
    playTone(context, dest, 'square', 900, 620, t, 0.03, 0.1, 0.001);
    if (noise) {
      playNoise(context, dest, noise, nextFloat(fxRng), t, 0.025, 0.16, 'bandpass', 2200, 1200, 1.6);
    }
    // "CHUNK" punch.
    const t2 = t + 0.075;
    playTone(context, dest, 'sine', 132, 52, t2, 0.18, 0.42, 0.002);
    playTone(context, dest, 'triangle', 260, 190, t2, 0.09, 0.2, 0.001);
    if (noise) {
      playNoise(context, dest, noise, nextFloat(fxRng), t2, 0.12, 0.22, 'lowpass', 900, 220, 1.0);
    }
    // Ratchet tick.
    playTone(context, dest, 'square', 1500, 1300, t2 + 0.12, 0.035, 0.06, 0.001);
  };

  const playSfx = (name: SfxName): boolean => {
    if (destroyed) return false;
    // Never create a context outside unlock(): avoids autoplay warnings and
    // prevents queueing sounds that would burst on a later unlock.
    const context = ctx;
    if (!context) return false;
    try {
      if (context.state !== 'running') {
        // Never queue sounds while suspended (avoids a burst on later unlock).
        if (context.state === 'suspended') {
          void context.resume().catch(() => undefined);
        }
        return false;
      }
      const dest = masterGain;
      if (!dest) return false;
      const now = context.currentTime + 0.006;
      switch (name) {
        case SFX.shoot:
          synthShoot(context, dest, now);
          break;
        case SFX.shotgun:
          synthShotgun(context, dest, now);
          break;
        case SFX.clogClang:
          synthClogClang(context, dest, now);
          break;
        case SFX.explosion:
          synthExplosion(context, dest, now);
          break;
        case SFX.jump:
          synthJump(context, dest, now);
          break;
        case SFX.dashDeflect:
          synthDashDeflect(context, dest, now);
          break;
        case SFX.punchClock:
          synthPunchClock(context, dest, now);
          break;
        default:
          return false;
      }
      return true;
    } catch {
      return false;
    }
  };

  const system: AudioSystem = {
    unlock,
    playSfx,
    attachUnlockListeners,
    detachUnlockListeners: detachListeners,

    setMasterVolume(volume: number): void {
      masterVolume = clamp01(volume);
      applyGain();
    },

    getMasterVolume(): number {
      return masterVolume;
    },

    setMuted(value: boolean): void {
      muted = value;
      applyGain();
    },

    isMuted(): boolean {
      return muted;
    },

    isUnlocked(): boolean {
      return !destroyed && ctx !== null && ctx.state === 'running';
    },

    isSupported(): boolean {
      return getAudioContextCtor() !== null;
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      detachListeners();
      const context = ctx;
      ctx = null;
      masterGain = null;
      noiseBuffer = null;
      noiseBufferContext = null;
      if (context) {
        try {
          void context.close().catch(() => undefined);
        } catch {
          // Context already closed/unavailable.
        }
      }
    },
  };

  if (options.autoAttachUnlock ?? true) {
    attachUnlockListeners();
  }

  return system;
}

// ---------------------------------------------------------------------------
// Default singleton helpers (convenient for Wave 3 bootstrap)
// ---------------------------------------------------------------------------

let defaultAudio: AudioSystem | null = null;

/** Get (lazily creating) the shared default audio system. */
export function getAudioSystem(): AudioSystem {
  if (!defaultAudio) {
    defaultAudio = createAudioSystem();
  }
  return defaultAudio;
}

/** Unlock audio on the current user gesture. Never throws. */
export function unlock(): Promise<boolean> {
  return getAudioSystem().unlock();
}

/** Play a synthesized SFX from the default system. Never throws. */
export function playSfx(name: SfxName): boolean {
  return getAudioSystem().playSfx(name);
}

/** Attach first-gesture unlock listeners to window/document (default system). */
export function attachAudioUnlockListeners(target?: Window | Document | null): void {
  getAudioSystem().attachUnlockListeners(target);
}

/** Detach unlock listeners (default system). */
export function detachAudioUnlockListeners(): void {
  getAudioSystem().detachUnlockListeners();
}

/** Tear down the default audio system (app teardown / tests). */
export function destroyAudioSystem(): void {
  if (defaultAudio) {
    defaultAudio.destroy();
    defaultAudio = null;
  }
}
