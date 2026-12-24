/**
 * Scrap-Whirl Grapple Chain — 8-way probe, rope constraint, swing release
 * momentum, and light-target boot-first yank.
 *
 * PURE MODULE: deterministic, no PixiJS/DOM imports, no wall-clock time.
 *
 * Invariant: `GrappleState.phase === 'idle'` implies `anchorIndex === null`
 * and `targetEnemyId === null` (no residual ids from a prior attach).
 */

import {
  GRAPPLE_COOLDOWN,
  GRAPPLE_EXTEND_SPEED,
  GRAPPLE_RANGE,
  GRAPPLE_RETRACT_SPEED,
  GRAPPLE_YANK_DAMAGE,
} from '../core/constants';
import { GRAPPLE_TUNING } from '../data/tuning';
import { damageEnemy } from './damage';
import { circleAabbOverlap, moveByDisplacement } from './physics';
import type {
  EnemyState,
  GrappleState,
  InputSnapshot,
  PlayerState,
  WorldState,
} from './types';

export function createGrappleState(): GrappleState {
  return {
    phase: 'idle',
    dirX: 0,
    dirY: 0,
    tipX: 0,
    tipY: 0,
    anchorIndex: null,
    anchorX: 0,
    anchorY: 0,
    targetEnemyId: null,
    length: 0,
    maxLength: GRAPPLE_RANGE,
    retractSpeed: GRAPPLE_RETRACT_SPEED,
    cooldown: 0,
  };
}

function enterRetracting(g: GrappleState): void {
  g.phase = 'retracting';
  g.anchorIndex = null;
  g.anchorX = 0;
  g.anchorY = 0;
  g.targetEnemyId = null;
  g.cooldown = GRAPPLE_COOLDOWN;
}

function setIdle(g: GrappleState, player: PlayerState): void {
  g.phase = 'idle';
  g.dirX = 0;
  g.dirY = 0;
  g.tipX = player.x;
  g.tipY = player.y;
  g.anchorIndex = null;
  g.anchorX = 0;
  g.anchorY = 0;
  g.targetEnemyId = null;
  g.length = 0;
  g.maxLength = GRAPPLE_RANGE;
  g.retractSpeed = GRAPPLE_RETRACT_SPEED;
}

function cancelYank(world: WorldState, targetEnemyId: number | null): void {
  if (targetEnemyId === null) return;
  const enemy = world.enemies.find((e) => e.id === targetEnemyId);
  if (enemy && enemy.yankedBy === world.player.id) enemy.yankedBy = null;
}

function extendOnce(
  world: WorldState,
  g: GrappleState,
  player: PlayerState,
  dt: number,
): void {
  const travel = GRAPPLE_EXTEND_SPEED * dt;
  g.length += travel;
  g.tipX += g.dirX * travel;
  g.tipY += g.dirY * travel;

  const anchors = world.tileMap.grappleAnchors;
  let bestAnchorIdx = -1;
  let bestAnchorDist = Infinity;
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i]!;
    const d = Math.hypot(g.tipX - a.x, g.tipY - a.y);
    if (d <= GRAPPLE_TUNING.anchorCaptureRadius && d < bestAnchorDist) {
      bestAnchorDist = d;
      bestAnchorIdx = i;
    }
  }

  let bestEnemy: EnemyState | null = null;
  let bestEnemyDist = Infinity;
  for (const enemy of world.enemies) {
    if (enemy.mode === 'dead' || !enemy.yankable) continue;
    if (
      !circleAabbOverlap(
        g.tipX,
        g.tipY,
        GRAPPLE_TUNING.yankCaptureRadius,
        enemy.x,
        enemy.y,
        enemy.width,
        enemy.height,
      )
    ) {
      continue;
    }
    const d = Math.hypot(g.tipX - enemy.x, g.tipY - enemy.y);
    if (d < bestEnemyDist) {
      bestEnemyDist = d;
      bestEnemy = enemy;
    }
  }

  if (
    bestAnchorIdx >= 0 &&
    (bestEnemy === null || bestAnchorDist <= bestEnemyDist)
  ) {
    const a = anchors[bestAnchorIdx]!;
    g.phase = 'attached';
    g.anchorIndex = bestAnchorIdx;
    g.anchorX = a.x;
    g.anchorY = a.y;
    g.targetEnemyId = null;
    g.tipX = a.x;
    g.tipY = a.y;
    const rope = Math.hypot(player.x - a.x, player.y - a.y);
    g.length = Math.min(
      GRAPPLE_RANGE,
      Math.max(GRAPPLE_TUNING.minLength, rope),
    );
    return;
  }

  if (bestEnemy) {
    g.phase = 'yanking';
    g.targetEnemyId = bestEnemy.id;
    g.anchorIndex = null;
    g.anchorX = 0;
    g.anchorY = 0;
    g.tipX = bestEnemy.x;
    g.tipY = bestEnemy.y;
    g.length = Math.hypot(player.x - bestEnemy.x, player.y - bestEnemy.y);
    bestEnemy.yankedBy = player.id;
    return;
  }

  if (g.length >= g.maxLength) {
    enterRetracting(g);
  }
}

/**
 * Advance the grapple state machine and apply rope/yank constraints.
 * Call after player movement in the fixed step.
 */
export function updateGrapple(
  world: WorldState,
  input: InputSnapshot,
  dt: number,
): void {
  const player = world.player;
  const g = player.grapple;
  g.cooldown = Math.max(0, g.cooldown - dt);

  if (!player.alive) {
    cancelYank(world, g.targetEnemyId);
    setIdle(g, player);
    return;
  }

  const phaseAtStart = g.phase;

  if (phaseAtStart === 'idle') {
    // Enforce idle invariant even if external state leaked ids.
    g.anchorIndex = null;
    g.targetEnemyId = null;
    g.anchorX = 0;
    g.anchorY = 0;
    g.length = 0;
    g.tipX = player.x;
    g.tipY = player.y;

    if (input.grapplePressed && g.cooldown <= 0) {
      let dirX = player.aimX;
      let dirY = player.aimY;
      const len = Math.hypot(dirX, dirY);
      if (len < 1e-6) {
        dirX = player.facing;
        dirY = 0;
      } else {
        dirX /= len;
        dirY /= len;
      }
      g.phase = 'extending';
      g.dirX = dirX;
      g.dirY = dirY;
      g.tipX = player.x;
      g.tipY = player.y;
      g.length = 0;
      g.maxLength = GRAPPLE_RANGE;
      g.retractSpeed = GRAPPLE_RETRACT_SPEED;
      extendOnce(world, g, player, dt);
    }
    return;
  }

  if (phaseAtStart === 'extending') {
    extendOnce(world, g, player, dt);
    return;
  }

  if (phaseAtStart === 'attached') {
    const anchors = world.tileMap.grappleAnchors;
    const idx = g.anchorIndex;
    let valid = idx !== null && idx >= 0 && idx < anchors.length;
    if (valid && idx !== null) {
      const a = anchors[idx]!;
      valid = Math.hypot(a.x - g.anchorX, a.y - g.anchorY) <= 0.5;
    }
    if (!valid) {
      enterRetracting(g);
      return;
    }
    if (!input.grapple || input.grapplePressed) {
      // Clean release: preserve player velocity exactly (momentum carry).
      enterRetracting(g);
      return;
    }

    let dx = player.x - g.anchorX;
    let dy = player.y - g.anchorY;
    let dist = Math.hypot(dx, dy);
    if (dist > g.length && dist > 1e-6) {
      const corr = (g.length - dist) / dist;
      const deltaX = dx * corr;
      const deltaY = dy * corr;
      const res = moveByDisplacement(world.tileMap, player, deltaX, deltaY, {
        dropThrough: false,
      });
      if (res.hitLeft && player.vx < 0) player.vx = 0;
      if (res.hitRight && player.vx > 0) player.vx = 0;
      if (res.hitCeiling && player.vy < 0) player.vy = 0;
      if (res.grounded) {
        player.grounded = true;
        if (player.vy > 0) player.vy = 0;
      }
      dx = player.x - g.anchorX;
      dy = player.y - g.anchorY;
      dist = Math.hypot(dx, dy);
    }
    if (dist > 1e-6) {
      const rx = dx / dist;
      const ry = dy / dist;
      const vRad = player.vx * rx + player.vy * ry;
      if (vRad > 0) {
        player.vx -= vRad * rx;
        player.vy -= vRad * ry;
      }
    }
    g.tipX = g.anchorX;
    g.tipY = g.anchorY;
    return;
  }

  if (phaseAtStart === 'yanking') {
    const targetId = g.targetEnemyId;
    const enemy =
      targetId === null
        ? undefined
        : world.enemies.find((e) => e.id === targetId);
    if (!enemy || enemy.mode === 'dead' || !enemy.yankable) {
      if (enemy && enemy.yankedBy === player.id) enemy.yankedBy = null;
      enterRetracting(g);
      return;
    }
    enemy.yankedBy = player.id;
    const dx = player.x - enemy.x;
    const dy = player.y - enemy.y;
    const dist = Math.hypot(dx, dy);
    let newDist = dist;
    if (dist > 1e-6) {
      const step = Math.min(dist, GRAPPLE_TUNING.yankSpeed * dt);
      const moveX = (dx / dist) * step;
      const moveY = (dy / dist) * step;
      // Move through the same collision path as any other body so a yanked
      // target can never tunnel into or overlap solid tiles.
      const res = moveByDisplacement(world.tileMap, enemy, moveX, moveY, {
        dropThrough: true,
      });
      newDist = Math.hypot(player.x - enemy.x, player.y - enemy.y);
      const blocked =
        newDist >= dist - 1e-6 &&
        (res.hitLeft || res.hitRight || res.hitCeiling || res.grounded);
      if (newDist > GRAPPLE_TUNING.yankReach && blocked) {
        // Geometry blocked the pull: cancel cleanly instead of soft-locking.
        enemy.yankedBy = null;
        enterRetracting(g);
        return;
      }
    }
    g.tipX = enemy.x;
    g.tipY = enemy.y;
    if (newDist <= GRAPPLE_TUNING.yankReach) {
      damageEnemy(world, enemy, GRAPPLE_YANK_DAMAGE, { yank: true });
      enemy.yankedBy = null;
      enterRetracting(g);
    }
    return;
  }

  // phaseAtStart === 'retracting'
  g.anchorIndex = null;
  g.targetEnemyId = null;
  g.anchorX = 0;
  g.anchorY = 0;
  const dx = player.x - g.tipX;
  const dy = player.y - g.tipY;
  const dist = Math.hypot(dx, dy);
  const step = GRAPPLE_RETRACT_SPEED * dt;
  if (dist <= step || dist <= 0.5) {
    setIdle(g, player);
    return;
  }
  g.tipX += (dx / dist) * step;
  g.tipY += (dy / dist) * step;
  g.length = Math.max(0, dist - step);
}

/** Force-cancel any active grapple (used by respawn/reset). */
export function resetGrapple(g: GrappleState, player: PlayerState): void {
  g.cooldown = 0;
  setIdle(g, player);
}
