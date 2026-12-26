/**
 * Deterministic scripted title-screen attract demo for machinenstuermer.
 *
 * PURE MODULE: no PixiJS/DOM imports, no wall-clock time, no Math.random.
 * The demo is a deterministic state machine that steers the real simulation
 * (via InputSnapshot) through the Phase 0 test room showcase:
 *
 *   crawl right from spawn -> pop-jump out of crouch -> run right -> stop at
 *   the crates and fire the Pile-Driver while ducking the turret (crates pop,
 *   turret wrecked) -> jump + downward Pile-Driver recoil-surf in the open
 *   floor -> dash right to the floating platform -> jump onto the left
 *   platform -> Scrap-Whirl yanks the hunt-drone -> leap the gap to the right
 *   platform -> throw the Iron Clog straight up into the gear (jam + chain
 *   explosion) -> drop into the gap and grapple the static anchor ->
 *   wall-jump back onto the left platform -> run left -> punch the punch
 *   clock (receipt).
 *
 * `poll()` fills a reused InputSnapshot and is allocation-free. Every field
 * consumed by the simulation is written on every poll (including optional
 * edge latches and `interactPressed`), so stale edges can never leak.
 */

import type { InputSnapshot, WorldState } from './types';

export interface TitleDemoDirector {
  /**
   * Fill `out` with the demo bot's InputSnapshot for the next fixed 60Hz tick.
   * Overwrites every field the sim reads and increments the internal tick.
   */
  poll(world: WorldState, out: InputSnapshot): void;
  /**
   * True when the scripted showcase has reached its loop end (clock punched
   * or hard end-tick fallback). Stable once true.
   */
  isComplete(world: WorldState): boolean;
  /** Reset internal script state for a fresh loop. */
  reset(): void;
}

/** Hard fallback loop cap (~28.3 s at 60 Hz); normal completion is much sooner. */
const DEMO_MAX_TICKS = 1700;

/** Hold duration (ticks) for the scripted jump to reach full height. */
const JUMP_HOLD_TICKS = 20;

/** Ticks of Down+Right crawl at the opening before the pop-jump. */
const CRAWL_TICKS = 16;

/** Combat stance x target (standing just left of the floor crates). */
const COMBAT_X = 268;
/** Right platform standing x target (under the gear at x=440). */
const GEAR_THROW_X = 438;
/** Anchor (400, 174) grapple standing spot on the gap floor. */
const ANCHOR_X = 400;
/** Drone (352, 156) yank standing spot on the left platform. */
const DRONE_X = 360;
/** Left floating platform spans x 336..384 at top y=224. */
const LEFT_PLATFORM_MIN_X = 330;
const LEFT_PLATFORM_MAX_X = 392;
/** Right floating platform spans x 416..464 at top y=224. */
const RIGHT_PLATFORM_MIN_X = 410;
/** Gap floor spans x 384..416 between the two floating platforms. */
const GAP_MIN_X = 388;
const GAP_MAX_X = 412;
/** Clock target x. */
const CLOCK_X = 160;

type DemoMode =
  | 'crawl-start'
  | 'pop-jump'
  | 'run-right'
  | 'combat'
  | 'recoil-setup'
  | 'recoil-surf'
  | 'dash-travel'
  | 'jump-left'
  | 'drone-approach'
  | 'drone-grapple'
  | 'cross-gap'
  | 'clog'
  | 'backoff'
  | 'anchor'
  | 'exit-gap'
  | 'return-clock'
  | 'done';

interface DemoState {
  tick: number;
  mode: DemoMode;
  modeTick: number;
  complete: boolean;
  /** Remaining ticks to keep `jump` held (variable jump height). */
  jumpHold: number;
  dashFired: boolean;
  surfShotFired: boolean;
  clogThrown: boolean;
  anchorStarted: boolean;
  anchorHoldTicks: number;
  lastInteractTick: number;
}

function createDemoState(): DemoState {
  return {
    tick: 0,
    mode: 'crawl-start',
    modeTick: 0,
    complete: false,
    jumpHold: 0,
    dashFired: false,
    surfShotFired: false,
    clogThrown: false,
    anchorStarted: false,
    anchorHoldTicks: 0,
    lastInteractTick: -1_000_000,
  };
}

/** Fill every field of the reused snapshot with neutral input. */
function clearSnapshot(out: InputSnapshot): void {
  out.moveX = 0;
  out.moveY = 0;
  out.aimX = 1;
  out.aimY = 0;
  out.fire = false;
  out.jump = false;
  out.dash = false;
  out.clog = false;
  out.grapple = false;
  out.lockAim = false;
  out.jumpPressed = false;
  out.dashPressed = false;
  out.clogPressed = false;
  out.grapplePressed = false;
  out.interactPressed = false;
}

/** Simple 1D stepper toward `target` with a tolerance band. */
function steerTo(x: number, target: number, tol: number): number {
  if (x < target - tol) return 1;
  if (x > target + tol) return -1;
  return 0;
}

/** True when any live enemy of the given kind remains. */
function enemyAlive(world: WorldState, kind: 'turret' | 'drone'): boolean {
  for (let i = 0; i < world.enemies.length; i++) {
    const e = world.enemies[i]!;
    if (e.kind === kind && e.mode !== 'dead') return true;
  }
  return false;
}

/** True while a floor crate (near x=280..296) is still intact. */
function floorCratesRemain(world: WorldState): boolean {
  for (let i = 0; i < world.crates.length; i++) {
    const c = world.crates[i]!;
    if (!c.destroyed && c.x >= 270) return true;
  }
  return false;
}

function setMode(state: DemoState, mode: DemoMode): void {
  state.mode = mode;
  state.modeTick = 0;
}

/**
 * Create the deterministic title-screen attract demo director.
 */
export function createTitleDemo(): TitleDemoDirector {
  let state: DemoState = createDemoState();

  /** True when standing on either floating platform (top y=224). */
  function onUpperPlatform(p: WorldState['player']): boolean {
    return p.grounded && p.y < 228;
  }

  /** True when standing on the left floating platform. */
  function onLeftPlatform(p: WorldState['player']): boolean {
    return (
      onUpperPlatform(p) &&
      p.x >= LEFT_PLATFORM_MIN_X &&
      p.x <= LEFT_PLATFORM_MAX_X
    );
  }

  /** True when standing on the right floating platform. */
  function onRightPlatform(p: WorldState['player']): boolean {
    return onUpperPlatform(p) && p.x >= RIGHT_PLATFORM_MIN_X;
  }

  function poll(world: WorldState, out: InputSnapshot): void {
    // Neutral baseline: overwrite every field on every tick (edge-safe).
    clearSnapshot(out);

    const tickNow = state.tick;
    state.tick += 1;
    state.modeTick += 1;

    // Hold the variable-jump button while the scripted jump is ascending.
    if (state.jumpHold > 0) {
      out.jump = true;
      state.jumpHold -= 1;
    }

    const p = world.player;

    // Once the receipt lands (or the hard cap elapses), go quiet and stop.
    if (
      state.complete ||
      world.phase === 'receipt' ||
      world.checkpoint.punched ||
      tickNow >= DEMO_MAX_TICKS
    ) {
      state.complete = true;
      setMode(state, 'done');
      return;
    }

    // While dead/respawning, emit neutral input and wait for respawn.
    if (!p.alive) {
      return;
    }

    const onFloor = p.grounded && p.y >= 228;
    const inGapFloor =
      onFloor && p.x >= GAP_MIN_X - 6 && p.x <= GAP_MAX_X + 6;

    switch (state.mode) {
      case 'crawl-start': {
        // Opening flourish: brief Contra crawl right from spawn.
        out.aimX = 1;
        out.aimY = 0;
        out.moveX = 1;
        out.moveY = 1;
        if (state.modeTick >= CRAWL_TICKS) {
          setMode(state, 'pop-jump');
        }
        return;
      }

      case 'pop-jump': {
        // Pop-jump out of crouch while still holding Down, then hold Jump for
        // variable height and carry right over the conveyor.
        out.aimX = 1;
        out.aimY = 0;
        out.moveX = 1;
        out.moveY = 1;
        if (state.modeTick === 1) {
          out.jump = true;
          out.jumpPressed = true;
          state.jumpHold = JUMP_HOLD_TICKS;
          return;
        }
        if (p.grounded) {
          // Landed: release Down immediately so we don't re-crouch; run on.
          out.moveY = 0;
          setMode(state, 'run-right');
        }
        return;
      }

      case 'run-right': {
        out.aimX = 1;
        out.aimY = 0;
        // Air-brake off the raised platform so we settle left of the crates.
        const airBrake = p.x >= 254 && p.x <= 300 && !p.grounded;
        out.moveX = airBrake ? -1 : 1;

        if (p.x >= COMBAT_X - 6 && p.grounded) {
          setMode(state, 'combat');
        }
        return;
      }

      case 'combat': {
        // Plant left of the floor crates in a low duck+fire stance: turret
        // bolts aim at standing chest height and pass safely overhead.
        const aligned = p.x <= COMBAT_X + 2;
        const duck =
          p.grounded && aligned && p.x >= COMBAT_X - 16;

        out.aimX = 1;
        out.aimY = 0;
        out.fire = duck;
        if (duck) {
          out.moveY = 1;
          out.moveX = 0;
        } else if (!p.crouched) {
          out.moveX = steerTo(p.x, COMBAT_X, 2);
        }

        // Advance once the floor crates are gone and the turret is wrecked.
        if (!floorCratesRemain(world) && !enemyAlive(world, 'turret')) {
          setMode(state, 'recoil-setup');
        } else if (state.modeTick > 320) {
          // Fallback so the demo can never soft-lock on combat.
          setMode(state, 'dash-travel');
        }
        return;
      }

      case 'recoil-setup': {
        // Brace on the open floor, then jump for an airborne recoil-surf.
        out.aimX = 0;
        out.aimY = 1;
        out.moveX = 0;
        if (p.grounded) {
          out.jump = true;
          out.jumpPressed = true;
          state.jumpHold = JUMP_HOLD_TICKS;
          setMode(state, 'recoil-surf');
          return;
        }
        if (state.modeTick > 120) {
          setMode(state, 'dash-travel');
        }
        return;
      }

      case 'recoil-surf': {
        // Airborne + aim down + fire: contextual surf impulse launches upward.
        out.aimX = 0;
        out.aimY = 1;
        out.moveX = 0;
        if (p.grounded) {
          setMode(state, 'dash-travel');
          return;
        }
        // Fire exactly one downward blast at/after jump apex when off cooldown.
        if (!state.surfShotFired && p.fireCooldown <= 0 && p.vy >= 0) {
          out.fire = true;
          state.surfShotFired = true;
          return;
        }
        if (state.modeTick > 220) {
          setMode(state, 'dash-travel');
        }
        return;
      }

      case 'dash-travel': {
        // One horizontal dash right, ending at the left platform's base wall.
        out.aimX = 1;
        out.aimY = 0;
        out.moveX = 1;

        // Stand up first if the last combat tick was crouched.
        if (p.crouched) {
          out.moveX = 0;
          return;
        }

        if (
          !state.dashFired &&
          p.grounded &&
          p.dashCooldown <= 0 &&
          p.dashTimer <= 0
        ) {
          out.dash = true;
          out.dashPressed = true;
          state.dashFired = true;
        }

        if (p.x >= 312 && p.grounded) {
          setMode(state, 'jump-left');
        }
        return;
      }

      case 'jump-left': {
        // Run/jump up onto the left floating platform (top y=224).
        out.aimX = 1;
        out.aimY = 0;
        out.moveX = 1;

        if (onLeftPlatform(p)) {
          setMode(state, 'drone-approach');
          return;
        }

        if (p.grounded && p.y >= 228 && state.jumpHold === 0 && p.x >= 314) {
          out.jump = true;
          out.jumpPressed = true;
          state.jumpHold = JUMP_HOLD_TICKS;
        }
        return;
      }

      case 'drone-approach': {
        // Walk under the hunt-drone (352,156) on the left platform.
        if (!onLeftPlatform(p) && p.grounded) {
          if (inGapFloor) {
            setMode(state, 'exit-gap');
          } else if (p.y >= 228) {
            setMode(state, 'jump-left');
          }
          return;
        }

        out.aimX = 0;
        out.aimY = -1;
        out.moveX = p.grounded ? steerTo(p.x, DRONE_X, 2) : 0;
        if (
          onLeftPlatform(p) &&
          Math.abs(p.x - DRONE_X) <= 3 &&
          p.grapple.phase === 'idle' &&
          p.grapple.cooldown <= 0
        ) {
          out.grapple = true;
          out.grapplePressed = true;
          setMode(state, 'drone-grapple');
        } else if (state.modeTick > 180) {
          setMode(state, 'cross-gap');
        }
        return;
      }

      case 'drone-grapple': {
        // Hold the upward grapple: Scrap-Whirl yanks the drone down and kills it.
        out.aimX = 0;
        out.aimY = -1;
        out.grapple = true;

        const droneDead = !enemyAlive(world, 'drone');
        if (droneDead || p.grapple.phase === 'idle' || state.modeTick > 100) {
          out.grapple = false;
          if (droneDead || p.grapple.phase === 'idle') {
            setMode(state, 'cross-gap');
          }
        }
        return;
      }

      case 'cross-gap': {
        // Leap from the left platform across the gap onto the right platform.
        out.aimX = 1;
        out.aimY = 0;
        out.moveX = 1;

        if (onRightPlatform(p)) {
          if (state.clogThrown) {
            setMode(state, 'backoff');
          } else {
            setMode(state, 'clog');
          }
          return;
        }

        if (onFloor) {
          // Left floor or gap floor; run right and jump off the wall.
          if (p.x < 330) {
            // Still on the left floor: jump up to the left platform.
            if (state.jumpHold === 0 && p.x >= 314) {
              out.jump = true;
              out.jumpPressed = true;
              state.jumpHold = JUMP_HOLD_TICKS;
            }
            return;
          }
          if (inGapFloor) {
            // Gap floor: hug the right wall then wall-jump onto the platform.
            if (p.x >= GAP_MAX_X - 3 && state.jumpHold === 0) {
              out.jump = true;
              out.jumpPressed = true;
              state.jumpHold = JUMP_HOLD_TICKS;
            }
            return;
          }
          return;
        }

        if (onUpperPlatform(p) && p.x < LEFT_PLATFORM_MAX_X) {
          // On the left platform: launch near the edge to clear the gap.
          if (p.grounded && p.x >= 366 && state.jumpHold === 0) {
            out.jump = true;
            out.jumpPressed = true;
            state.jumpHold = JUMP_HOLD_TICKS;
          }
          return;
        }

        // Airborne: keep carrying right across the gap.
        return;
      }

      case 'clog': {
        // On the right platform: steer under the gear (x=440) and throw up.
        if (!onRightPlatform(p)) {
          if (p.grounded) {
            if (inGapFloor) {
              setMode(state, 'cross-gap');
            } else if (p.y >= 228) {
              if (p.x < 330) setMode(state, 'jump-left');
              else setMode(state, 'cross-gap');
            }
          }
          return;
        }

        out.aimX = 0;
        out.aimY = -1;
        if (!p.crouched) {
          out.moveX = steerTo(p.x, GEAR_THROW_X, 2);
        }

        if (
          Math.abs(p.x - GEAR_THROW_X) <= 3 &&
          p.grounded &&
          !p.crouched &&
          p.clogState === 'ready' &&
          p.clogCooldown <= 0
        ) {
          // Straight-up Iron Clog throw into the gear above (y=184).
          out.clog = true;
          out.clogPressed = true;
          state.clogThrown = true;
          setMode(state, 'backoff');
        }
        return;
      }

      case 'backoff': {
        // Drop off the right platform's left edge into the gap (x=384..416)
        // and settle on the floor under the anchor (x=400).
        out.aimX = 0;
        out.aimY = -1;

        if (onFloor && Math.abs(p.x - ANCHOR_X) <= 3) {
          setMode(state, 'anchor');
          return;
        }
        if (onFloor) {
          out.moveX = steerTo(p.x, ANCHOR_X, 2);
        } else {
          // On the platform or falling: head left off the edge.
          out.moveX = -1;
        }
        return;
      }

      case 'anchor': {
        // Grapple up to static anchor (400, 174), hold, then release.
        out.aimX = 0;
        out.aimY = -1;
        if (!state.anchorStarted) {
          out.moveX = p.grounded ? steerTo(p.x, ANCHOR_X, 2) : 0;
          if (
            p.grounded &&
            Math.abs(p.x - ANCHOR_X) <= 3 &&
            p.grapple.phase === 'idle' &&
            p.grapple.cooldown <= 0
          ) {
            out.grapple = true;
            out.grapplePressed = true;
            state.anchorStarted = true;
            state.anchorHoldTicks = 0;
          }
          return;
        }

        out.grapple = true;
        if (p.grapple.phase === 'attached') {
          state.anchorHoldTicks += 1;
          if (state.anchorHoldTicks >= 18) {
            out.grapple = false;
            state.anchorStarted = false;
            setMode(state, 'exit-gap');
          }
          return;
        }
        // Timeout safety: if the attach never lands, move on.
        if (state.modeTick > 90) {
          out.grapple = false;
          state.anchorStarted = false;
          setMode(state, 'exit-gap');
        }
        return;
      }

      case 'exit-gap': {
        // Jump out of the gap onto the left platform (wall-jump left).
        out.aimX = -1;
        out.aimY = 0;
        out.moveX = -1;

        if (onLeftPlatform(p)) {
          setMode(state, 'return-clock');
          return;
        }
        if (onFloor) {
          if (p.x < 384) {
            // Escaped onto the left floor already.
            setMode(state, 'return-clock');
            return;
          }
          if (state.jumpHold === 0 && p.x <= GAP_MAX_X) {
            out.jump = true;
            out.jumpPressed = true;
            state.jumpHold = JUMP_HOLD_TICKS;
          }
        }
        return;
      }

      case 'return-clock': {
        // Run left to the punch clock (x=160) and stamp the receipt.
        out.aimX = -1;
        out.aimY = 0;
        out.moveX = p.grounded ? steerTo(p.x, CLOCK_X, 2) : -1;

        const dist = Math.hypot(
          p.x - world.checkpoint.x,
          p.y - world.checkpoint.y,
        );
        if (
          dist <= 13 &&
          p.alive &&
          (state.lastInteractTick < 0 ||
            tickNow - state.lastInteractTick >= 15)
        ) {
          out.interactPressed = true;
          out.moveX = 0;
          state.lastInteractTick = tickNow;
        }
        return;
      }

      case 'done': {
        return;
      }
    }
  }

  function isComplete(world: WorldState): boolean {
    if (!state.complete) {
      if (
        world.phase === 'receipt' ||
        world.checkpoint.punched ||
        state.tick >= DEMO_MAX_TICKS
      ) {
        state.complete = true;
        setMode(state, 'done');
      }
    }
    return state.complete;
  }

  function reset(): void {
    state = createDemoState();
  }

  return { poll, isComplete, reset };
}
