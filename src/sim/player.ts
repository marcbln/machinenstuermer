/**
 * Player controller: run acceleration, variable jump height, coyote time,
 * jump buffer, 8-way aim normalization, dash and dash-deflect timing.
 *
 * PURE MODULE: deterministic, no PixiJS/DOM imports, no wall-clock time.
 */

import {
  COYOTE_TIME,
  DASH_COOLDOWN,
  DASH_DURATION,
  DASH_SPEED,
  FIXED_DT,
  JUMP_BUFFER_TIME,
  PLAYER_AIR_ACCEL,
  PLAYER_AIR_FRICTION,
  PLAYER_GRAVITY,
  PLAYER_GROUND_FRICTION,
  PLAYER_HEIGHT,
  PLAYER_INVULN_TIME,
  PLAYER_JUMP_CUT_SPEED,
  PLAYER_JUMP_SPEED,
  PLAYER_MAX_FALL_SPEED,
  PLAYER_MAX_HEALTH,
  PLAYER_RUN_ACCEL,
  PLAYER_RUN_SPEED,
  PLAYER_WIDTH,
} from '../core/constants';
import { CROUCH_HEIGHT, CROUCH_SPEED } from '../data/tuning';
import { createGrappleState } from './grapple';
import { aabbOverlapsSolid, moveBody } from './physics';
import type {
  InputSnapshot,
  PlayerState,
  Vec2,
  WorldState,
} from './types';
import type { WeaponId } from './types';

export function createPlayerState(spawn: Vec2 = { x: 0, y: 0 }): PlayerState {
  return {
    id: 0,
    x: spawn.x,
    y: spawn.y,
    vx: 0,
    vy: 0,
    width: PLAYER_WIDTH,
    height: PLAYER_HEIGHT,
    facing: 1,
    aimX: 1,
    aimY: 0,
    grounded: false,
    onOneWay: false,
    crouched: false,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    jumpHeld: false,
    dashTimer: 0,
    dashCooldown: 0,
    dashDirX: 0,
    dashDirY: 0,
    dashDeflectActive: false,
    health: PLAYER_MAX_HEALTH,
    maxHealth: PLAYER_MAX_HEALTH,
    armor: 0,
    invulnTimer: 0,
    alive: true,
    respawnTimer: 0,
    weapon: 'pile_driver' as WeaponId,
    fireCooldown: 0,
    clogState: 'ready',
    clogCooldown: 0,
    grapple: createGrappleState(),
  };
}

/** Reset the player in place to a clean spawn state. */
export function resetPlayerState(player: PlayerState, spawn: Vec2): void {
  const fresh = createPlayerState(spawn);
  Object.assign(player, fresh);
}

/** Respawn the player at the checkpoint with clean timers and no dangling clog. */
export function respawnPlayer(world: WorldState): void {
  const p = world.player;
  const fresh = createPlayerState({
    x: world.checkpoint.spawnX,
    y: world.checkpoint.spawnY,
  });
  fresh.invulnTimer = PLAYER_INVULN_TIME;
  Object.assign(p, fresh);
  world.clog = null;
}

/**
 * Snap an aim vector to the nearest of 8 directions and normalize it.
 * Returns null when the input is (near) zero.
 */
export function snapAim8(aimX: number, aimY: number): Vec2 | null {
  const len = Math.hypot(aimX, aimY);
  if (len < 1e-6) return null;
  const angle = Math.atan2(aimY / len, aimX / len);
  const step = Math.PI / 4;
  const snapped = Math.round(angle / step) * step;
  return { x: Math.cos(snapped), y: Math.sin(snapped) };
}

function clamp(v: number, min: number, max: number): number {
  if (v < min) return min;
  if (v > max) return max;
  return v;
}

function approach(current: number, target: number, maxDelta: number): number {
  if (current < target) return Math.min(target, current + maxDelta);
  if (current > target) return Math.max(target, current - maxDelta);
  return target;
}

/**
 * Advance player input/timers/physics for one fixed tick.
 */
export function updatePlayer(
  world: WorldState,
  input: InputSnapshot,
  dt: number,
): void {
  const p = world.player;

  if (!p.alive) {
    p.vx = 0;
    p.vy = 0;
    p.dashTimer = 0;
    p.dashDeflectActive = false;
    p.grounded = false;
    p.onOneWay = false;
    p.jumpHeld = false;
    p.respawnTimer = Math.max(0, p.respawnTimer - dt);
    if (p.respawnTimer <= 0) {
      respawnPlayer(world);
    }
    return;
  }

  p.invulnTimer = Math.max(0, p.invulnTimer - dt);
  p.dashCooldown = Math.max(0, p.dashCooldown - dt);

  // If a prior recoil impulse launched us upward, leave the ground.
  if (p.grounded && p.vy < 0) p.grounded = false;

  // -----------------------------------------------------------------------
  // Contra-style crouch transition (before aim/jump/dash/physics)
  // -----------------------------------------------------------------------
  const wantsDown = input.moveY > 0.5;
  const feetBefore = p.y + p.height / 2;
  let targetCrouched = p.crouched;
  if (p.grounded && wantsDown && !p.onOneWay) {
    targetCrouched = true;
  } else if (!wantsDown || !p.grounded) {
    targetCrouched = false;
  }
  if (targetCrouched) {
    if (!p.crouched || p.height !== CROUCH_HEIGHT) {
      p.crouched = true;
      p.height = CROUCH_HEIGHT;
      p.y = feetBefore - p.height / 2;
    }
  } else if (p.crouched) {
    // Stand only when there is standing headroom at the same feet position.
    const canStand = !aabbOverlapsSolid(
      world.tileMap,
      p.x,
      feetBefore - PLAYER_HEIGHT / 2,
      p.width,
      PLAYER_HEIGHT,
    );
    if (canStand) {
      p.crouched = false;
      p.height = PLAYER_HEIGHT;
      p.y = feetBefore - p.height / 2;
    }
  }

  // -----------------------------------------------------------------------
  // Aim & facing (8-way normalized; crouch forces horizontal facing aim)
  // -----------------------------------------------------------------------
  const aimSnapped = snapAim8(input.aimX, input.aimY);
  if (input.moveX !== 0) {
    p.facing = input.moveX < 0 ? -1 : 1;
  }
  if (p.crouched) {
    p.aimX = p.facing;
    p.aimY = 0;
  } else if (aimSnapped) {
    p.aimX = aimSnapped.x;
    p.aimY = aimSnapped.y;
    if (Math.abs(aimSnapped.x) > 1e-6) {
      p.facing = aimSnapped.x < 0 ? -1 : 1;
    }
  } else if (input.lockAim) {
    // Keep previous aim direction while moving.
  } else if (Math.abs(p.aimX) + Math.abs(p.aimY) < 1e-6) {
    p.aimX = p.facing;
    p.aimY = 0;
  } else if (input.moveX === 0) {
    p.aimX = p.facing;
    p.aimY = 0;
  } else {
    p.aimX = p.facing;
    p.aimY = 0;
  }

  // -----------------------------------------------------------------------
  // Jump buffering, coyote time, variable jump height
  // -----------------------------------------------------------------------
  if (input.jumpPressed) {
    p.jumpBufferTimer = JUMP_BUFFER_TIME;
  } else {
    p.jumpBufferTimer = Math.max(0, p.jumpBufferTimer - dt);
  }
  if (p.grounded) {
    p.coyoteTimer = COYOTE_TIME;
  } else {
    p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);
  }

  let jumped = false;
  if (p.jumpBufferTimer > 0 && p.coyoteTimer > 0) {
    // Crouched jumps ("crunch mode") are allowed only when standing headroom
    // is clear at the current feet position; otherwise stay ducked and clear
    // the buffer so it can never auto-jump later.
    const feetY = p.y + p.height / 2;
    const headroomClear =
      !p.crouched ||
      !aabbOverlapsSolid(
        world.tileMap,
        p.x,
        feetY - PLAYER_HEIGHT / 2,
        p.width,
        PLAYER_HEIGHT,
      );
    if (headroomClear) {
      if (p.crouched) {
        p.crouched = false;
        p.height = PLAYER_HEIGHT;
        p.y = feetY - p.height / 2;
      }
      p.vy = -PLAYER_JUMP_SPEED;
      p.grounded = false;
      p.onOneWay = false;
      p.coyoteTimer = 0;
      p.jumpBufferTimer = 0;
      p.jumpHeld = true;
      jumped = true;
    } else {
      p.jumpBufferTimer = 0;
    }
  }
  if (!input.jump && p.jumpHeld && p.vy < 0) {
    p.vy = Math.min(0, p.vy + PLAYER_JUMP_CUT_SPEED);
    p.jumpHeld = false;
  }
  p.jumpHeld = input.jump;

  // -----------------------------------------------------------------------
  // Dash state (dash is suppressed while crouched)
  // -----------------------------------------------------------------------
  if (
    !p.crouched &&
    input.dashPressed &&
    p.dashCooldown <= 0 &&
    p.dashTimer <= 0
  ) {
    let dx = p.aimX;
    let dy = p.aimY;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) {
      dx = p.facing;
      dy = 0;
    } else {
      dx /= len;
      dy /= len;
    }
    p.dashDirX = dx;
    p.dashDirY = dy;
    p.dashTimer = DASH_DURATION;
    p.dashCooldown = DASH_COOLDOWN;
  }
  const dashing = p.dashTimer > 0 && !p.crouched;

  // -----------------------------------------------------------------------
  // Horizontal acceleration / friction & gravity
  // -----------------------------------------------------------------------
  if (dashing) {
    p.vx = p.dashDirX * DASH_SPEED;
    p.vy = p.dashDirY * DASH_SPEED;
  } else {
    if (p.crouched) {
      // Crawl mode: slow movement left/right with ground accel/friction,
      // bounded to CROUCH_SPEED; no input still ducks stationary.
      const move = clamp(input.moveX, -1, 1);
      if (Math.abs(move) > 0.01) {
        p.vx = approach(
          p.vx,
          move * CROUCH_SPEED,
          PLAYER_RUN_ACCEL * dt,
        );
      } else {
        p.vx = approach(p.vx, 0, PLAYER_GROUND_FRICTION * dt);
      }
      p.vx = clamp(p.vx, -CROUCH_SPEED, CROUCH_SPEED);
    } else {
      const move = clamp(input.moveX, -1, 1);
      if (Math.abs(move) > 0.01) {
        const target = move * PLAYER_RUN_SPEED;
        const accel =
          (p.grounded ? PLAYER_RUN_ACCEL : PLAYER_AIR_ACCEL) * dt;
        p.vx = approach(p.vx, target, accel);
      } else {
        const friction =
          (p.grounded ? PLAYER_GROUND_FRICTION : PLAYER_AIR_FRICTION) * dt;
        p.vx = approach(p.vx, 0, friction);
      }
    }
    if (!p.grounded && !jumped) {
      p.vy = Math.min(PLAYER_MAX_FALL_SPEED, p.vy + PLAYER_GRAVITY * dt);
    } else if (p.grounded && !jumped && p.vy >= 0) {
      p.vy = 0;
    }
  }

  // -----------------------------------------------------------------------
  // Tilemap collision, one-way ledges, slopes, conveyor carry
  // -----------------------------------------------------------------------
  const res = moveBody(world.tileMap, p, dt, {
    conveyors: world.conveyors,
    dropThrough: wantsDown,
  });
  if (res.hitLeft && p.vx < 0) p.vx = 0;
  if (res.hitRight && p.vx > 0) p.vx = 0;
  if (res.hitCeiling && p.vy < 0) p.vy = 0;
  if (res.grounded) {
    p.grounded = true;
    p.onOneWay = res.onOneWay;
    if (p.vy > 0) p.vy = 0;
    if (!jumped) p.coyoteTimer = COYOTE_TIME;
  } else {
    p.grounded = false;
    p.onOneWay = false;
  }

  // Airborne (including conveyor-pushed off a ledge or one-way drop) stands up
  // as soon as standing headroom is clear.
  if (!p.grounded && p.crouched) {
    const feetY = p.y + p.height / 2;
    const canStand = !aabbOverlapsSolid(
      world.tileMap,
      p.x,
      feetY - PLAYER_HEIGHT / 2,
      p.width,
      PLAYER_HEIGHT,
    );
    if (canStand) {
      p.crouched = false;
      p.height = PLAYER_HEIGHT;
      p.y = feetY - p.height / 2;
    }
  }

  if (p.dashTimer > 0) {
    p.dashTimer = Math.max(0, p.dashTimer - dt);
  }
  // Deflect window is active only while dash frames remain after this tick.
  p.dashDeflectActive = p.dashTimer > 0;
}

/** Convenience fixed-step wrapper used by tests and external callers. */
export function updatePlayerFixed(
  world: WorldState,
  input: InputSnapshot,
): void {
  updatePlayer(world, input, FIXED_DT);
}
