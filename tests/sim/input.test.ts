import { describe, expect, it } from 'vitest';
import {
  GAMEPAD_DEADZONE,
  INPUT_KEY_SETS,
  InputManager,
  createEmptyInputSnapshot,
  createInputManager,
} from '../../src/core/input';
import type {
  InputKeyEventLike,
  InputTargetLike,
  InputTargetListener,
} from '../../src/core/input';

/** Pure in-memory listener target; no DOM/window required. */
class FakeTarget implements InputTargetLike {
  private readonly listeners = new Map<string, Set<InputTargetListener>>();

  addEventListener(
    type: string,
    listener: InputTargetListener,
    _options?: boolean | AddEventListenerOptions,
  ): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(
    type: string,
    listener: InputTargetListener,
    _options?: boolean | EventListenerOptions,
  ): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatch(type: string, event: InputKeyEventLike = {}): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const listener of [...set]) listener(event);
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
}

function makeManager(target: InputTargetLike | null): InputManager {
  return new InputManager({
    target,
    enableGamepad: false,
    autoAttach: true,
  });
}

function keyDown(
  target: FakeTarget,
  code: string,
  overrides: Partial<InputKeyEventLike> = {},
): () => number {
  let prevented = 0;
  const event: InputKeyEventLike = {
    code,
    repeat: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    defaultPrevented: false,
    preventDefault: () => {
      prevented += 1;
    },
    ...overrides,
  };
  target.dispatch('keydown', event);
  return () => prevented;
}

function keyUp(target: FakeTarget, code: string): void {
  target.dispatch('keyup', { code });
}

describe('input — snapshot contract and constants', () => {
  it('exposes neutral snapshots, expected key sets, and reusable pollInto output', () => {
    expect(GAMEPAD_DEADZONE).toBe(0.2);
    expect(INPUT_KEY_SETS.jump).toEqual(['KeyK', 'KeyX', 'Space']);
    expect(INPUT_KEY_SETS.dash).toEqual(['KeyL', 'KeyC']);
    expect(INPUT_KEY_SETS.clog).toEqual(['KeyU', 'KeyQ']);
    expect(INPUT_KEY_SETS.grapple).toEqual(['KeyI', 'KeyE']);
    expect(INPUT_KEY_SETS.lockAim).toEqual(['ShiftLeft', 'ShiftRight']);

    expect(createEmptyInputSnapshot()).toEqual({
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
    });

    const target = new FakeTarget();
    const mgr = createInputManager({
      target,
      enableGamepad: false,
      autoAttach: true,
    });
    expect(mgr).toBeInstanceOf(InputManager);
    expect(mgr.isAttached).toBe(true);
    expect(mgr.attach()).toBe(true); // idempotent
    expect(target.listenerCount('keydown')).toBe(1);
    expect(target.listenerCount('keyup')).toBe(1);
    expect(target.listenerCount('blur')).toBe(1);

    const out = createEmptyInputSnapshot();
    out.moveX = 5;
    out.jumpPressed = true;
    expect(mgr.pollInto(out)).toBe(out);
    expect(out).toEqual(createEmptyInputSnapshot());
    mgr.detach();
  });
});

describe('input — lock-aim (W1)', () => {
  it('locks vertical aim while moving right and resumes aim on Shift release', () => {
    const target = new FakeTarget();
    const mgr = makeManager(target);

    keyDown(target, 'ArrowUp');
    let snap = mgr.poll();
    expect(snap.moveX).toBe(0);
    expect(snap.moveY).toBe(-1);
    expect(snap.aimX).toBe(0);
    expect(snap.aimY).toBe(-1);

    keyDown(target, 'ShiftLeft');
    keyDown(target, 'ArrowRight');
    snap = mgr.poll();
    expect(snap.moveX).toBe(1);
    expect(snap.moveY).toBe(-1); // ArrowUp is still held
    expect(snap.lockAim).toBe(true);
    expect(snap.aimX).toBe(0);
    expect(snap.aimY).toBe(-1); // locked; movement did not overwrite aim

    keyUp(target, 'ArrowUp');
    snap = mgr.poll();
    expect(snap.moveX).toBe(1);
    expect(snap.moveY).toBe(0);
    expect(snap.lockAim).toBe(true);
    expect(snap.aimX).toBe(0);
    expect(snap.aimY).toBe(-1);

    keyUp(target, 'ShiftLeft');
    snap = mgr.poll();
    expect(snap.lockAim).toBe(false);
    expect(snap.moveX).toBe(1);
    expect(snap.moveY).toBe(0);
    expect(snap.aimX).toBe(1);
    expect(snap.aimY).toBe(0);
  });

  it('locks horizontal aim while moving vertically and resumes 8-way aim on release', () => {
    const target = new FakeTarget();
    const mgr = makeManager(target);

    keyDown(target, 'ArrowRight');
    let snap = mgr.poll();
    expect(snap.aimX).toBe(1);
    expect(snap.aimY).toBe(0);
    expect(snap.moveX).toBe(1);

    keyDown(target, 'ShiftLeft');
    keyUp(target, 'ArrowRight');
    keyDown(target, 'ArrowUp');
    snap = mgr.poll();
    expect(snap.moveX).toBe(0);
    expect(snap.moveY).toBe(-1);
    expect(snap.lockAim).toBe(true);
    expect(snap.aimX).toBe(1);
    expect(snap.aimY).toBe(0); // horizontal aim retained

    keyUp(target, 'ShiftLeft');
    snap = mgr.poll();
    expect(snap.lockAim).toBe(false);
    expect(snap.moveY).toBe(-1);
    expect(snap.aimX).toBe(0);
    expect(snap.aimY).toBe(-1);
  });
});

describe('input — interact latch', () => {
  it('latches interactPressed + start on Enter/NumpadEnter and re-latches after keyup', () => {
    for (const code of ['Enter', 'NumpadEnter']) {
      const target = new FakeTarget();
      const mgr = makeManager(target);

      keyDown(target, code);
      let snap = mgr.poll();
      expect(snap.interactPressed).toBe(true);
      expect(mgr.consumeStartPressed()).toBe(true);
      expect(mgr.consumeStartPressed()).toBe(false);

      snap = mgr.poll();
      expect(snap.interactPressed).toBe(false);

      // Held repeat does not re-latch either interact or start.
      keyDown(target, code, { repeat: true });
      snap = mgr.poll();
      expect(snap.interactPressed).toBe(false);
      expect(mgr.consumeStartPressed()).toBe(false);

      // Keyup then fresh keydown re-latches both.
      keyUp(target, code);
      keyDown(target, code);
      snap = mgr.poll();
      expect(snap.interactPressed).toBe(true);
      expect(mgr.consumeStartPressed()).toBe(true);
      mgr.detach();
    }
  });
});

describe('input — edge latches', () => {
  it('latches jump/dash/clog/grapple on keydown, clears on poll, and ignores repeat', () => {
    const groups = [
      { codes: INPUT_KEY_SETS.jump, held: 'jump', pressed: 'jumpPressed' },
      { codes: INPUT_KEY_SETS.dash, held: 'dash', pressed: 'dashPressed' },
      { codes: INPUT_KEY_SETS.clog, held: 'clog', pressed: 'clogPressed' },
      {
        codes: INPUT_KEY_SETS.grapple,
        held: 'grapple',
        pressed: 'grapplePressed',
      },
    ] as const;

    for (const group of groups) {
      for (const code of group.codes) {
        const target = new FakeTarget();
        const mgr = makeManager(target);

        keyDown(target, code);
        let snap = mgr.poll();
        expect(snap[group.pressed]).toBe(true);
        expect(snap[group.held]).toBe(true);

        snap = mgr.poll();
        expect(snap[group.pressed]).toBe(false);
        expect(snap[group.held]).toBe(true);

        keyDown(target, code, { repeat: true });
        snap = mgr.poll();
        expect(snap[group.pressed]).toBe(false);
        expect(snap[group.held]).toBe(true);

        keyUp(target, code);
        snap = mgr.poll();
        expect(snap[group.held]).toBe(false);

        keyDown(target, code);
        snap = mgr.poll();
        expect(snap[group.pressed]).toBe(true);
        mgr.detach();
      }
    }
  });
});

describe('input — preventDefault discipline', () => {
  it('calls preventDefault for arrows, space, and game keys', () => {
    const target = new FakeTarget();
    const mgr = makeManager(target);
    const preventedCodes = [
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
    ];
    for (const code of preventedCodes) {
      const prevented = keyDown(target, code);
      expect(prevented()).toBe(1);
      keyUp(target, code);
    }

    // Respects an event that is already defaultPrevented.
    const already = keyDown(target, 'Space', { defaultPrevented: true });
    expect(already()).toBe(0);
    keyUp(target, 'Space');

    // Missing preventDefault function is tolerated.
    expect(() => target.dispatch('keydown', { code: 'ArrowUp' })).not.toThrow();
    keyUp(target, 'ArrowUp');
    mgr.detach();
  });

  it('ignores Ctrl/Meta/Alt shortcuts without preventDefault or held state', () => {
    for (const mod of ['ctrlKey', 'metaKey', 'altKey'] as const) {
      for (const code of ['ArrowUp', 'ArrowDown', 'Space', 'KeyK'] as const) {
        const target = new FakeTarget();
        const mgr = makeManager(target);
        const prevented = keyDown(target, code, { [mod]: true });
        expect(prevented()).toBe(0);
        expect(mgr.isKeyDown(code)).toBe(false);
        expect(mgr.poll()).toEqual(createEmptyInputSnapshot());
        mgr.detach();
      }
    }
  });
});

describe('input — lifecycle, detach/reset and blur safety', () => {
  it('handles a null target without attaching and still returns a valid snapshot', () => {
    const mgr = new InputManager({
      target: null,
      enableGamepad: false,
      autoAttach: true,
    });
    expect(mgr.isAttached).toBe(false);
    expect(mgr.attach()).toBe(false);
    expect(mgr.poll()).toEqual(createEmptyInputSnapshot());
    expect(() => mgr.detach()).not.toThrow();
    expect(mgr.poll()).toEqual(createEmptyInputSnapshot());
  });

  it('reset clears held keys, latches and UI presses; detach removes listeners', () => {
    const target = new FakeTarget();
    const mgr = makeManager(target);

    keyDown(target, 'ArrowRight');
    keyDown(target, 'Space');
    keyDown(target, 'Escape');
    keyDown(target, 'KeyR');
    keyDown(target, 'Enter');
    expect(mgr.isKeyDown('ArrowRight')).toBe(true);
    expect(mgr.isKeyDown('Space')).toBe(true);

    mgr.reset();
    expect(mgr.isKeyDown('ArrowRight')).toBe(false);
    expect(mgr.isKeyDown('Space')).toBe(false);
    expect(mgr.consumeStartPressed()).toBe(false);
    expect(mgr.consumePausePressed()).toBe(false);
    expect(mgr.consumeResetPressed()).toBe(false);
    expect(mgr.poll()).toEqual(createEmptyInputSnapshot());

    // Re-press then detach: state clears and listeners are removed.
    keyDown(target, 'KeyD');
    keyDown(target, 'KeyK');
    keyDown(target, 'Escape');
    keyDown(target, 'Enter');
    expect(mgr.isAttached).toBe(true);
    mgr.detach();
    expect(mgr.isAttached).toBe(false);
    expect(target.listenerCount('keydown')).toBe(0);
    expect(target.listenerCount('keyup')).toBe(0);
    expect(target.listenerCount('blur')).toBe(0);
    expect(mgr.isKeyDown('KeyD')).toBe(false);
    expect(mgr.consumeStartPressed()).toBe(false);
    expect(mgr.consumePausePressed()).toBe(false);
    expect(mgr.consumeResetPressed()).toBe(false);
    expect(mgr.poll()).toEqual(createEmptyInputSnapshot());

    // Detached target events cannot reach the manager.
    keyDown(target, 'KeyD');
    expect(mgr.poll()).toEqual(createEmptyInputSnapshot());
  });

  it('blur resets held keys and latches while staying attached', () => {
    const target = new FakeTarget();
    const mgr = makeManager(target);

    keyDown(target, 'ArrowRight');
    keyDown(target, 'Space');
    keyDown(target, 'Escape');
    expect(mgr.isKeyDown('ArrowRight')).toBe(true);
    expect(mgr.isKeyDown('Space')).toBe(true);

    target.dispatch('blur', {});
    expect(mgr.isKeyDown('ArrowRight')).toBe(false);
    expect(mgr.isKeyDown('Space')).toBe(false);
    expect(mgr.poll()).toEqual(createEmptyInputSnapshot());
    expect(mgr.consumePausePressed()).toBe(false);

    // Input still works after focus returns.
    keyDown(target, 'ArrowLeft');
    const snap = mgr.poll();
    expect(snap.moveX).toBe(-1);
    expect(snap.aimX).toBe(-1);
    expect(snap.aimY).toBe(0);
    mgr.detach();
  });
});

describe('input — UI latches', () => {
  it('latches and consumes pause (Escape) and reset (KeyR) independently', () => {
    const target = new FakeTarget();
    const mgr = makeManager(target);

    keyDown(target, 'Escape');
    expect(mgr.consumePausePressed()).toBe(true);
    expect(mgr.consumePausePressed()).toBe(false);

    keyDown(target, 'KeyR');
    expect(mgr.consumeResetPressed()).toBe(true);
    expect(mgr.consumeResetPressed()).toBe(false);

    keyDown(target, 'Enter');
    expect(mgr.consumeStartPressed()).toBe(true);
    expect(mgr.consumeStartPressed()).toBe(false);
    mgr.detach();
  });

  it('consumeUiPresses returns and clears all three UI latches at once', () => {
    const target = new FakeTarget();
    const mgr = makeManager(target);

    keyDown(target, 'Enter');
    keyDown(target, 'Escape');
    keyDown(target, 'KeyR');
    expect(mgr.consumeUiPresses()).toEqual({
      start: true,
      pause: true,
      reset: true,
    });
    expect(mgr.consumeStartPressed()).toBe(false);
    expect(mgr.consumePausePressed()).toBe(false);
    expect(mgr.consumeResetPressed()).toBe(false);
    expect(mgr.consumeUiPresses()).toEqual({
      start: false,
      pause: false,
      reset: false,
    });

    // Polling clears snapshot latches but not UI latches.
    keyUp(target, 'Enter');
    keyUp(target, 'Escape');
    keyUp(target, 'KeyR');
    keyDown(target, 'Escape');
    mgr.poll();
    expect(mgr.consumePausePressed()).toBe(true);
    mgr.detach();
  });
});
