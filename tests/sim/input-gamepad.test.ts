import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GAMEPAD_DEADZONE,
  InputManager,
  createEmptyInputSnapshot,
} from '../../src/core/input';

interface MockButton {
  pressed: boolean;
  value: number;
}

interface MockPad {
  connected: boolean;
  axes: number[];
  buttons: MockButton[];
}

function createPad(): MockPad {
  return {
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
  };
}

function setButton(
  pad: MockPad,
  index: number,
  pressed: boolean,
  value = pressed ? 1 : 0,
): void {
  pad.buttons[index] = { pressed, value };
}

function makePadManager(): InputManager {
  return new InputManager({
    target: null,
    enableGamepad: true,
    autoAttach: false,
  });
}

// Standard mapping indices used by src/core/input.ts.
const BTN = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  BACK: 8,
  START: 9,
  DPAD_UP: 12,
  DPAD_DOWN: 13,
  DPAD_LEFT: 14,
  DPAD_RIGHT: 15,
} as const;

let pads: Array<MockPad | null> = [];

beforeEach(() => {
  pads = [];
  vi.stubGlobal('navigator', {
    getGamepads: () => pads,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('input gamepad — A button rising edges', () => {
  it('latches jump + start + interact once on A rising edge and not while held', () => {
    const pad = createPad();
    pads = [pad];
    const mgr = makePadManager();

    setButton(pad, BTN.A, true);
    let snap = mgr.poll();
    expect(snap.jump).toBe(true);
    expect(snap.jumpPressed).toBe(true);
    expect(snap.interactPressed).toBe(true);
    expect(mgr.consumeStartPressed()).toBe(true);
    expect(mgr.consumeStartPressed()).toBe(false);

    // Held across subsequent ticks: no re-latch of any edge.
    snap = mgr.poll();
    expect(snap.jump).toBe(true);
    expect(snap.jumpPressed).toBe(false);
    expect(snap.interactPressed).toBe(false);
    expect(mgr.consumeStartPressed()).toBe(false);

    // Release then fresh press re-latches all three.
    setButton(pad, BTN.A, false);
    mgr.poll();
    setButton(pad, BTN.A, true);
    snap = mgr.poll();
    expect(snap.jumpPressed).toBe(true);
    expect(snap.interactPressed).toBe(true);
    expect(mgr.consumeStartPressed()).toBe(true);
  });
});

describe('input gamepad — Start and Back UI semantics', () => {
  it('Start latches start + pause only; Back latches interact only', () => {
    const pad = createPad();
    pads = [pad];
    const mgr = makePadManager();

    setButton(pad, BTN.START, true);
    let snap = mgr.poll();
    expect(snap.interactPressed).toBe(false);
    expect(snap.jumpPressed).toBe(false);
    expect(mgr.consumeStartPressed()).toBe(true);
    expect(mgr.consumePausePressed()).toBe(true);
    expect(mgr.consumePausePressed()).toBe(false);
    expect(mgr.consumeStartPressed()).toBe(false);
    // Held Start does not re-latch.
    snap = mgr.poll();
    expect(snap.interactPressed).toBe(false);
    expect(mgr.consumeStartPressed()).toBe(false);
    expect(mgr.consumePausePressed()).toBe(false);

    setButton(pad, BTN.START, false);
    mgr.poll();
    setButton(pad, BTN.BACK, true);
    snap = mgr.poll();
    expect(snap.interactPressed).toBe(true);
    expect(snap.jump).toBe(false);
    expect(snap.dash).toBe(false);
    expect(snap.fire).toBe(false);
    expect(snap.clog).toBe(false);
    expect(snap.grapple).toBe(false);
    expect(snap.lockAim).toBe(false);
    expect(mgr.consumeStartPressed()).toBe(false);
    expect(mgr.consumePausePressed()).toBe(false);
    // Held Back does not re-latch.
    snap = mgr.poll();
    expect(snap.interactPressed).toBe(false);
    expect(mgr.consumeStartPressed()).toBe(false);
  });
});

describe('input gamepad — action buttons and triggers', () => {
  it('B/LT latch dash edges, Y latches clog, RB latches grapple, X/RT hold fire, LB holds lockAim', () => {
    const pad = createPad();
    pads = [pad];
    const mgr = makePadManager();

    // B -> dash edge.
    setButton(pad, BTN.B, true);
    let snap = mgr.poll();
    expect(snap.dash).toBe(true);
    expect(snap.dashPressed).toBe(true);
    snap = mgr.poll();
    expect(snap.dashPressed).toBe(false);
    expect(snap.dash).toBe(true);
    setButton(pad, BTN.B, false);
    expect(mgr.poll().dash).toBe(false);

    // LT analog value > 0.5 also maps to dash edge.
    setButton(pad, BTN.LT, false, 0.75);
    snap = mgr.poll();
    expect(snap.dash).toBe(true);
    expect(snap.dashPressed).toBe(true);
    setButton(pad, BTN.LT, false, 0);
    snap = mgr.poll();
    expect(snap.dash).toBe(false);
    expect(snap.dashPressed).toBe(false);

    // X -> fire held (no edge latch).
    setButton(pad, BTN.X, true);
    expect(mgr.poll().fire).toBe(true);
    expect(mgr.poll().fire).toBe(true);
    setButton(pad, BTN.X, false);
    expect(mgr.poll().fire).toBe(false);

    // RT analog value > 0.5 maps to fire.
    setButton(pad, BTN.RT, false, 0.6);
    expect(mgr.poll().fire).toBe(true);
    setButton(pad, BTN.RT, false, 0);
    expect(mgr.poll().fire).toBe(false);

    // Y -> clog edge.
    setButton(pad, BTN.Y, true);
    snap = mgr.poll();
    expect(snap.clog).toBe(true);
    expect(snap.clogPressed).toBe(true);
    snap = mgr.poll();
    expect(snap.clogPressed).toBe(false);
    expect(snap.clog).toBe(true);
    setButton(pad, BTN.Y, false);
    mgr.poll();

    // RB -> grapple edge.
    setButton(pad, BTN.RB, true);
    snap = mgr.poll();
    expect(snap.grapple).toBe(true);
    expect(snap.grapplePressed).toBe(true);
    snap = mgr.poll();
    expect(snap.grapplePressed).toBe(false);
    expect(snap.grapple).toBe(true);
    setButton(pad, BTN.RB, false);
    mgr.poll();

    // LB -> lockAim held.
    setButton(pad, BTN.LB, true);
    expect(mgr.poll().lockAim).toBe(true);
    expect(mgr.poll().lockAim).toBe(true);
    setButton(pad, BTN.LB, false);
    expect(mgr.poll().lockAim).toBe(false);
  });
});

describe('input gamepad — sticks, deadzone and D-pad', () => {
  it('applies the 0.2 deadzone to both axes and maps D-pad buttons', () => {
    const pad = createPad();
    pads = [pad];
    const mgr = makePadManager();
    expect(GAMEPAD_DEADZONE).toBe(0.2);

    // Inside / exactly on the deadzone: no movement.
    pad.axes = [0.19, 0.19, 0, 0];
    let snap = mgr.poll();
    expect(snap.moveX).toBe(0);
    expect(snap.moveY).toBe(0);

    pad.axes = [0.2, -0.2, 0, 0];
    snap = mgr.poll();
    expect(snap.moveX).toBe(0);
    expect(snap.moveY).toBe(0);

    // Outside the deadzone.
    pad.axes = [0.21, -0.21, 0, 0];
    snap = mgr.poll();
    expect(snap.moveX).toBe(1);
    expect(snap.moveY).toBe(-1);

    pad.axes = [-0.21, 0.21, 0, 0];
    snap = mgr.poll();
    expect(snap.moveX).toBe(-1);
    expect(snap.moveY).toBe(1);

    // D-pad right + up.
    pad.axes = [0, 0, 0, 0];
    setButton(pad, BTN.DPAD_RIGHT, true);
    setButton(pad, BTN.DPAD_UP, true);
    snap = mgr.poll();
    expect(snap.moveX).toBe(1);
    expect(snap.moveY).toBe(-1);

    setButton(pad, BTN.DPAD_RIGHT, false);
    setButton(pad, BTN.DPAD_UP, false);
    setButton(pad, BTN.DPAD_LEFT, true);
    setButton(pad, BTN.DPAD_DOWN, true);
    snap = mgr.poll();
    expect(snap.moveX).toBe(-1);
    expect(snap.moveY).toBe(1);
  });

  it('keeps lockAim held from LB while stick movement does not overwrite aim', () => {
    const pad = createPad();
    pads = [pad];
    const mgr = makePadManager();

    // Aim up via stick, then lock with LB and move right.
    pad.axes = [0, -0.8, 0, 0];
    expect(mgr.poll().aimY).toBe(-1);

    pad.axes = [0.8, 0, 0, 0];
    setButton(pad, BTN.LB, true);
    const snap = mgr.poll();
    expect(snap.moveX).toBe(1);
    expect(snap.lockAim).toBe(true);
    expect(snap.aimX).toBe(0);
    expect(snap.aimY).toBe(-1);

    setButton(pad, BTN.LB, false);
    const released = mgr.poll();
    expect(released.lockAim).toBe(false);
    expect(released.aimX).toBe(1);
    expect(released.aimY).toBe(0);
  });
});

describe('input gamepad — sampleUiFrame and latch consumption', () => {
  it('latches UI/gameplay edges without consuming them and double sampling never double-latches', () => {
    const pad = createPad();
    pads = [pad];
    const mgr = makePadManager();

    setButton(pad, BTN.A, true);
    mgr.sampleUiFrame();
    // UI latch available immediately without poll.
    expect(mgr.consumeStartPressed()).toBe(true);

    // Repeated frame sampling while held does not re-latch.
    mgr.sampleUiFrame();
    mgr.sampleUiFrame();
    expect(mgr.consumeStartPressed()).toBe(false);

    // Poll double-samples the pad but must not double-latch edges.
    const snap = mgr.poll();
    expect(snap.jumpPressed).toBe(true);
    expect(snap.interactPressed).toBe(true);
    expect(mgr.consumeStartPressed()).toBe(false);

    const snap2 = mgr.poll();
    expect(snap2.jumpPressed).toBe(false);
    expect(snap2.interactPressed).toBe(false);
  });

  it('sampleUiFrame leaves action latches unconsumed until poll and works for Start', () => {
    const pad = createPad();
    pads = [pad];
    const mgr = makePadManager();

    setButton(pad, BTN.B, true);
    mgr.sampleUiFrame();
    // Not consumed by sampleUiFrame: poll still sees the latched dash edge.
    const snap = mgr.poll();
    expect(snap.dashPressed).toBe(true);
    expect(snap.dash).toBe(true);

    setButton(pad, BTN.B, false);
    mgr.poll();

    setButton(pad, BTN.START, true);
    mgr.sampleUiFrame();
    mgr.sampleUiFrame();
    expect(mgr.consumeStartPressed()).toBe(true);
    expect(mgr.consumePausePressed()).toBe(true);
    expect(mgr.consumeStartPressed()).toBe(false);
    expect(mgr.consumePausePressed()).toBe(false);
  });
});

describe('input gamepad — disconnect/reconnect and reset safety', () => {
  it('resets edge state on disconnect so a held button relatches on reconnect', () => {
    const pad = createPad();
    pads = [pad];
    const mgr = makePadManager();

    setButton(pad, BTN.A, true);
    expect(mgr.poll().jumpPressed).toBe(true);
    expect(mgr.consumeStartPressed()).toBe(true);
    expect(mgr.poll().jumpPressed).toBe(false);

    // Disconnect (connected=false): no input, previous edges cleared.
    pad.connected = false;
    let snap = mgr.poll();
    expect(snap.jump).toBe(false);
    expect(snap.jumpPressed).toBe(false);
    expect(snap.interactPressed).toBe(false);

    // Reconnect while A is still held: rising edge fires again.
    pad.connected = true;
    snap = mgr.poll();
    expect(snap.jumpPressed).toBe(true);
    expect(snap.interactPressed).toBe(true);
    expect(mgr.consumeStartPressed()).toBe(true);

    // Disconnect via empty getGamepads list also resets previous edges.
    pads = [];
    expect(mgr.poll().jump).toBe(false);
    pads = [pad];
    snap = mgr.poll();
    expect(snap.jumpPressed).toBe(true);
    expect(mgr.consumeStartPressed()).toBe(true);
  });

  it('reset clears latches and previous edges', () => {
    const pad = createPad();
    pads = [pad];
    const mgr = makePadManager();

    setButton(pad, BTN.A, true);
    mgr.sampleUiFrame(); // latches jump/start/interact, prevPadJump=true
    mgr.reset();
    // Latches cleared: with the button now released, poll is fully neutral.
    setButton(pad, BTN.A, false);
    let snap = mgr.poll();
    expect(snap).toEqual(createEmptyInputSnapshot());
    expect(mgr.consumeStartPressed()).toBe(false);
    expect(mgr.consumePausePressed()).toBe(false);
    expect(mgr.consumeResetPressed()).toBe(false);

    // Previous edges were cleared: a held button after reset relatches.
    setButton(pad, BTN.A, true);
    mgr.sampleUiFrame();
    mgr.reset();
    snap = mgr.poll();
    expect(snap.jumpPressed).toBe(true);
    expect(snap.interactPressed).toBe(true);
    expect(mgr.consumeStartPressed()).toBe(true);
  });

  it('degrades safely when getGamepads is missing or throws, and when gamepad is disabled', () => {
    const mgr = makePadManager();

    vi.stubGlobal('navigator', {});
    expect(mgr.poll()).toEqual(createEmptyInputSnapshot());
    expect(() => mgr.sampleUiFrame()).not.toThrow();

    vi.stubGlobal('navigator', {
      getGamepads: () => {
        throw new Error('blocked');
      },
    });
    expect(mgr.poll()).toEqual(createEmptyInputSnapshot());
    expect(() => mgr.sampleUiFrame()).not.toThrow();

    const pad = createPad();
    pads = [pad];
    setButton(pad, BTN.A, true);
    vi.stubGlobal('navigator', { getGamepads: () => pads });
    const disabled = new InputManager({
      target: null,
      enableGamepad: false,
    });
    disabled.sampleUiFrame();
    expect(disabled.poll()).toEqual(createEmptyInputSnapshot());
    expect(disabled.consumeStartPressed()).toBe(false);
  });
});
