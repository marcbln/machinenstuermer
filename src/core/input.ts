/**
 * Player input polling for machinenstuermer (Phase 0: P1 keyboard + safe
 * Gamepad API scaffold).
 *
 * Produces an `InputSnapshot` once per fixed simulation tick, including
 * rising-edge latches for one-shot actions. Latches are cleared when the
 * snapshot is polled, so a tap between ticks is never lost.
 *
 * This module is safe in headless/unit environments: no listeners are touched
 * until `attach()` succeeds, and `poll()` still returns a valid snapshot when
 * `window`/`navigator` are unavailable.
 */

import type { InputSnapshot } from '../sim/types';

/** Gamepad stick deadzone (spec: 0.2). */
export const GAMEPAD_DEADZONE = 0.2;

/**
 * P1 default keyboard mapping (quickstart.md):
 * - Move / 8-way aim: WASD + Arrow keys
 * - Fire: J / Z
 * - Jump: K / X / Space
 * - Dash: L / C
 * - Iron Clog: U / Q
 * - Grapple: I / E
 * - Lock aim: Shift
 * - Reserved no-op: O / F (Timeline-Snap / EMP, later phases)
 */
export const INPUT_KEY_SETS = {
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  fire: ['KeyJ', 'KeyZ'],
  jump: ['KeyK', 'KeyX', 'Space'],
  dash: ['KeyL', 'KeyC'],
  clog: ['KeyU', 'KeyQ'],
  grapple: ['KeyI', 'KeyE'],
  lockAim: ['ShiftLeft', 'ShiftRight'],
  /** Reserved for Timeline-Snap / EMP in later phases; intentionally no-op. */
  reserved: ['KeyO', 'KeyF'],
} as const;

const LEFT_KEYS = new Set<string>(INPUT_KEY_SETS.left);
const RIGHT_KEYS = new Set<string>(INPUT_KEY_SETS.right);
const UP_KEYS = new Set<string>(INPUT_KEY_SETS.up);
const DOWN_KEYS = new Set<string>(INPUT_KEY_SETS.down);
const FIRE_KEYS = new Set<string>(INPUT_KEY_SETS.fire);
const JUMP_KEYS = new Set<string>(INPUT_KEY_SETS.jump);
const DASH_KEYS = new Set<string>(INPUT_KEY_SETS.dash);
const CLOG_KEYS = new Set<string>(INPUT_KEY_SETS.clog);
const GRAPPLE_KEYS = new Set<string>(INPUT_KEY_SETS.grapple);
const LOCK_AIM_KEYS = new Set<string>(INPUT_KEY_SETS.lockAim);
const START_KEYS = new Set<string>(['Enter', 'NumpadEnter']);
const PAUSE_KEYS = new Set<string>(['Escape']);
const RESET_KEYS = new Set<string>(['KeyR']);

/** Keys whose browser default (scrolling / quick-find) must be suppressed. */
const PREVENT_DEFAULT_CODES = new Set<string>([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyJ',
  'KeyZ',
  'KeyK',
  'KeyX',
  'KeyL',
  'KeyC',
  'KeyU',
  'KeyQ',
  'KeyI',
  'KeyE',
  'KeyO',
  'KeyF',
]);

/** Standard-mapping gamepad button indices (Chrome / Firefox / Edge). */
/** Minimal keyboard-like event shape used by InputManager (headless-friendly). */
export interface InputKeyEventLike {
  code?: string;
  repeat?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  defaultPrevented?: boolean;
  preventDefault?: () => void;
}

/** Listener signature accepted by `InputTargetLike`. */
export type InputTargetListener = (event: InputKeyEventLike) => void;

/**
 * Minimal event-target interface for injecting keyboard listeners in tests.
 * `Window` is assignable to this shape; a fake target only needs
 * `addEventListener`/`removeEventListener` and can dispatch synthetic events.
 */
export interface InputTargetLike {
  addEventListener(
    type: string,
    listener: InputTargetListener,
    options?: boolean | AddEventListenerOptions,
  ): void;
  removeEventListener(
    type: string,
    listener: InputTargetListener,
    options?: boolean | EventListenerOptions,
  ): void;
}

const PAD_BUTTON = {
  jump: 0, // A / Cross: jump + UI confirm (start/resume/restart) + punch clock
  dash: 1, // B / Circle
  fire: 2, // X / Square
  clog: 3, // Y / Triangle
  lockAim: 4, // LB / L1
  grapple: 5, // RB / R1
  dashTrigger: 6, // LT / L2
  fireTrigger: 7, // RT / R2
  back: 8, // optional legacy alias for punch-clock interaction only
  start: 9, // Start / Menu: UI confirm + pause/resume toggle
  dpadUp: 12,
  dpadDown: 13,
  dpadLeft: 14,
  dpadRight: 15,
} as const;

export interface InputManagerOptions {
  /** Attach listeners immediately on construction (default: false). */
  autoAttach?: boolean;
  /** Poll the Gamepad API scaffold (default: true; hot-plug safe). */
  enableGamepad?: boolean;
  /** Listener target; defaults to `window` when available. */
  target?: InputTargetLike | null;
}

/** UI/menu edge latches (not part of the simulation InputSnapshot). */
export interface UiPressState {
  start: boolean;
  pause: boolean;
  reset: boolean;
}

export function createEmptyInputSnapshot(): InputSnapshot {
  return {
    moveX: 0,
    moveY: 0,
    aimX: 1,
    aimY: 0,
    fire: false,
    jump: false,
    dash: false,
    clog: false,
    grapple: false,
    lockAim: false,
    jumpPressed: false,
    dashPressed: false,
    clogPressed: false,
    grapplePressed: false,
    interactPressed: false,
  };
}

export class InputManager {
  private readonly target: InputTargetLike | null;
  private readonly enableGamepad: boolean;
  private attached = false;

  private readonly heldCodes = new Set<string>();

  private jumpLatched = false;
  private dashLatched = false;
  private clogLatched = false;
  private grappleLatched = false;
  private interactLatched = false;
  private startLatched = false;
  private pauseLatched = false;
  private resetLatched = false;

  /** Last nonzero aim direction; 8-way snapped to -1/0/1. */
  private lastAimX = 1;
  private lastAimY = 0;

  // Gamepad sample for the current tick.
  private padLeft = false;
  private padRight = false;
  private padUp = false;
  private padDown = false;
  private padFire = false;
  private padJump = false;
  private padDash = false;
  private padClog = false;
  private padGrapple = false;
  private padLockAim = false;

  // Previous gamepad edges so held buttons do not re-latch.
  private prevPadJump = false;
  private prevPadDash = false;
  private prevPadClog = false;
  private prevPadGrapple = false;
  private prevPadBack = false;
  private prevPadStart = false;

  constructor(options: InputManagerOptions = {}) {
    const fallbackTarget: InputTargetLike | null = typeof window !== 'undefined' ? window : null;
    this.target = options.target === undefined ? fallbackTarget : options.target;
    this.enableGamepad = options.enableGamepad ?? true;
    if (options.autoAttach) {
      this.attach();
    }
  }

  /** Whether keyboard listeners are currently attached. */
  get isAttached(): boolean {
    return this.attached;
  }

  /** Attach keyboard/blur/visibility listeners. Idempotent and SSR-safe. */
  attach(): boolean {
    if (this.attached) return true;
    const target = this.target;
    if (!target || typeof target.addEventListener !== 'function') return false;

    target.addEventListener('keydown', this.onKeyDown);
    target.addEventListener('keyup', this.onKeyUp);
    target.addEventListener('blur', this.onBlur);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
    this.attached = true;
    return true;
  }

  /** Detach listeners and clear all input state. */
  detach(): void {
    if (this.attached && this.target) {
      this.target.removeEventListener('keydown', this.onKeyDown);
      this.target.removeEventListener('keyup', this.onKeyUp);
      this.target.removeEventListener('blur', this.onBlur);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', this.onVisibilityChange);
      }
    }
    this.attached = false;
    this.reset();
  }

  /** Clear held keys, latches, aim memory, and gamepad edge state. */
  reset(): void {
    this.heldCodes.clear();
    this.jumpLatched = false;
    this.dashLatched = false;
    this.clogLatched = false;
    this.grappleLatched = false;
    this.interactLatched = false;
    this.startLatched = false;
    this.pauseLatched = false;
    this.resetLatched = false;
    this.lastAimX = 1;
    this.lastAimY = 0;
    this.padLeft = false;
    this.padRight = false;
    this.padUp = false;
    this.padDown = false;
    this.padFire = false;
    this.padJump = false;
    this.padDash = false;
    this.padClog = false;
    this.padGrapple = false;
    this.padLockAim = false;
    this.prevPadJump = false;
    this.prevPadDash = false;
    this.prevPadClog = false;
    this.prevPadGrapple = false;
    this.prevPadBack = false;
    this.prevPadStart = false;
  }

  /**
   * Sample the gamepad for the current rendered frame WITHOUT consuming any
   * latches (keyboard listeners already latch on keydown). Call this at the
   * start of each animation frame, before consuming UI latches, so pad UI
   * actions (A/Start on title, pause/resume, receipt restart) work outside
   * fixed simulation ticks. Safe to call repeatedly; rising-edge tracking
   * prevents double-latching when `pollInto()` also samples during fixed ticks.
   */
  sampleUiFrame(): void {
    if (!this.enableGamepad) return;
    this.sampleGamepad();
  }

  /**
   * Sample the current input state and clear one-shot latches.
   * Allocates one small snapshot object per tick; use `pollInto` to avoid it.
   */
  poll(): InputSnapshot {
    return this.pollInto(createEmptyInputSnapshot());
  }

  /**
   * Fill an existing snapshot object with the current tick's input and clear
   * one-shot latches. Reuses `out` to avoid per-tick allocations.
   */
  pollInto(out: InputSnapshot): InputSnapshot {
    const held = this.heldCodes;
    if (this.enableGamepad) {
      this.sampleGamepad();
    }

    const left = this.hasAny(held, LEFT_KEYS) || this.padLeft;
    const right = this.hasAny(held, RIGHT_KEYS) || this.padRight;
    const up = this.hasAny(held, UP_KEYS) || this.padUp;
    const down = this.hasAny(held, DOWN_KEYS) || this.padDown;

    const moveX = (right ? 1 : 0) - (left ? 1 : 0);
    const moveY = (down ? 1 : 0) - (up ? 1 : 0);
    const lockAim = this.hasAny(held, LOCK_AIM_KEYS) || this.padLockAim;

    // While lock-aim (Shift) is held, movement must NOT overwrite the last
    // aim direction; releasing Shift resumes movement-driven 8-way aim.
    if (!lockAim && (moveX !== 0 || moveY !== 0)) {
      this.lastAimX = moveX;
      this.lastAimY = moveY;
    }

    out.moveX = moveX;
    out.moveY = moveY;
    out.aimX = this.lastAimX;
    out.aimY = this.lastAimY;
    out.fire = this.hasAny(held, FIRE_KEYS) || this.padFire;
    out.jump = this.hasAny(held, JUMP_KEYS) || this.padJump;
    out.dash = this.hasAny(held, DASH_KEYS) || this.padDash;
    out.clog = this.hasAny(held, CLOG_KEYS) || this.padClog;
    out.grapple = this.hasAny(held, GRAPPLE_KEYS) || this.padGrapple;
    out.lockAim = lockAim;

    out.jumpPressed = this.jumpLatched;
    out.dashPressed = this.dashLatched;
    out.clogPressed = this.clogLatched;
    out.grapplePressed = this.grappleLatched;
    out.interactPressed = this.interactLatched;

    // Consume one-shot latches for this fixed tick.
    this.jumpLatched = false;
    this.dashLatched = false;
    this.clogLatched = false;
    this.grappleLatched = false;
    this.interactLatched = false;

    return out;
  }

  /** Consume the UI start latch (Enter). Cleared when read. */
  consumeStartPressed(): boolean {
    const value = this.startLatched;
    this.startLatched = false;
    return value;
  }

  /** Consume the UI pause latch (Escape). Cleared when read. */
  consumePausePressed(): boolean {
    const value = this.pauseLatched;
    this.pauseLatched = false;
    return value;
  }

  /** Consume the UI reset latch (R). Cleared when read. */
  consumeResetPressed(): boolean {
    const value = this.resetLatched;
    this.resetLatched = false;
    return value;
  }

  /** Consume all UI latches at once. */
  consumeUiPresses(): UiPressState {
    const state: UiPressState = {
      start: this.startLatched,
      pause: this.pauseLatched,
      reset: this.resetLatched,
    };
    this.startLatched = false;
    this.pauseLatched = false;
    this.resetLatched = false;
    return state;
  }

  /** Whether a raw KeyboardEvent.code is currently held (testing/debug). */
  isKeyDown(code: string): boolean {
    return this.heldCodes.has(code);
  }

  private hasAny(held: Set<string>, keys: Set<string>): boolean {
    for (const code of keys) {
      if (held.has(code)) return true;
    }
    return false;
  }

  private readonly onKeyDown = (event: InputKeyEventLike): void => {
    const code = event.code;
    if (!code) return;

    // Let browser shortcuts (Ctrl/Cmd/Alt combos) pass through untouched.
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (PREVENT_DEFAULT_CODES.has(code) && !event.defaultPrevented) {
      event.preventDefault?.();
    }

    const wasHeld = this.heldCodes.has(code);
    this.heldCodes.add(code);

    if (event.repeat || wasHeld) return;

    if (JUMP_KEYS.has(code)) this.jumpLatched = true;
    if (DASH_KEYS.has(code)) this.dashLatched = true;
    if (CLOG_KEYS.has(code)) this.clogLatched = true;
    if (GRAPPLE_KEYS.has(code)) this.grappleLatched = true;
    if (START_KEYS.has(code)) {
      this.startLatched = true;
      this.interactLatched = true;
    }
    if (PAUSE_KEYS.has(code)) this.pauseLatched = true;
    if (RESET_KEYS.has(code)) this.resetLatched = true;
    // INPUT_KEY_SETS.reserved (O / F) is intentionally a no-op.
  };

  private readonly onKeyUp = (event: InputKeyEventLike): void => {
    const code = event.code;
    if (!code) return;
    this.heldCodes.delete(code);
  };

  private readonly onBlur = (): void => {
    // Losing focus mid-press must not leave keys stuck.
    this.reset();
  };

  private readonly onVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.hidden) {
      this.reset();
    }
  };

  /**
   * Sample the first connected standard gamepad into the pad fields and latch
   * rising edges. Safe when `navigator.getGamepads` is missing or throws.
   */
  private sampleGamepad(): void {
    this.padLeft = false;
    this.padRight = false;
    this.padUp = false;
    this.padDown = false;
    this.padFire = false;
    this.padJump = false;
    this.padDash = false;
    this.padClog = false;
    this.padGrapple = false;
    this.padLockAim = false;

    let pad: Gamepad | null = null;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
        const pads = navigator.getGamepads();
        for (let i = 0; i < pads.length; i++) {
          const candidate = pads[i];
          if (candidate && candidate.connected) {
            pad = candidate;
            break;
          }
        }
      }
    } catch {
      pad = null;
    }

    if (!pad) {
      this.prevPadJump = false;
      this.prevPadDash = false;
      this.prevPadClog = false;
      this.prevPadGrapple = false;
      this.prevPadBack = false;
      this.prevPadStart = false;
      return;
    }

    const axisX = pad.axes.length > 0 ? (pad.axes[0] ?? 0) : 0;
    const axisY = pad.axes.length > 1 ? (pad.axes[1] ?? 0) : 0;

    this.padLeft = axisX < -GAMEPAD_DEADZONE || this.isPadButtonDown(pad, PAD_BUTTON.dpadLeft);
    this.padRight = axisX > GAMEPAD_DEADZONE || this.isPadButtonDown(pad, PAD_BUTTON.dpadRight);
    this.padUp = axisY < -GAMEPAD_DEADZONE || this.isPadButtonDown(pad, PAD_BUTTON.dpadUp);
    this.padDown = axisY > GAMEPAD_DEADZONE || this.isPadButtonDown(pad, PAD_BUTTON.dpadDown);

    this.padJump = this.isPadButtonDown(pad, PAD_BUTTON.jump);
    this.padDash =
      this.isPadButtonDown(pad, PAD_BUTTON.dash) || this.isPadButtonDown(pad, PAD_BUTTON.dashTrigger);
    this.padFire =
      this.isPadButtonDown(pad, PAD_BUTTON.fire) || this.isPadButtonDown(pad, PAD_BUTTON.fireTrigger);
    this.padClog = this.isPadButtonDown(pad, PAD_BUTTON.clog);
    this.padLockAim = this.isPadButtonDown(pad, PAD_BUTTON.lockAim);
    this.padGrapple = this.isPadButtonDown(pad, PAD_BUTTON.grapple);

    // A: Jump + UI confirm (start title, resume pause, restart receipt) +
    // punch clock interact (sim only acts on interactPressed near the clock).
    if (this.padJump && !this.prevPadJump) {
      this.jumpLatched = true;
      this.startLatched = true;
      this.interactLatched = true;
    }
    if (this.padDash && !this.prevPadDash) this.dashLatched = true;
    if (this.padClog && !this.prevPadClog) this.clogLatched = true;
    if (this.padGrapple && !this.prevPadGrapple) this.grappleLatched = true;

    // Back/Select: optional legacy alias for punch-clock interaction only.
    const padBack = this.isPadButtonDown(pad, PAD_BUTTON.back);
    if (padBack && !this.prevPadBack) {
      this.interactLatched = true;
    }

    // Start/Menu: UI confirm + pause toggle (title start, play pause,
    // paused resume, receipt restart). Does not latch interactPressed.
    const padStart = this.isPadButtonDown(pad, PAD_BUTTON.start);
    if (padStart && !this.prevPadStart) {
      this.startLatched = true;
      this.pauseLatched = true;
    }

    this.prevPadJump = this.padJump;
    this.prevPadDash = this.padDash;
    this.prevPadClog = this.padClog;
    this.prevPadGrapple = this.padGrapple;
    this.prevPadBack = padBack;
    this.prevPadStart = padStart;
  }

  private isPadButtonDown(pad: Gamepad, index: number): boolean {
    const button = pad.buttons[index];
    if (!button) return false;
    return button.pressed || button.value > 0.5;
  }
}

/** Convenience factory for Wave 3 bootstrap code. */
export function createInputManager(options?: InputManagerOptions): InputManager {
  return new InputManager(options);
}
