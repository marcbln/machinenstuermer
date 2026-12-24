/**
 * Shared destruction helpers for crates, enemies, and the player.
 *
 * PURE MODULE. Every destruction increments RunStats exactly once per entity
 * (guarded by `destroyed` / `mode === 'dead'`), so repeated hits never
 * double-count.
 */

import { PLAYER_INVULN_TIME, PLAYER_RESPAWN_DELAY } from '../core/constants';
import { COMBAT_FX_TUNING } from '../data/tuning';
import type { CrateState, EnemyState, WorldState } from './types';

export interface DamageEnemyOptions {
  /** Marks this damage as delivered by a grapple yank. */
  yank?: boolean;
}

/** Apply damage to a breakable crate. Returns true if destroyed by this hit. */
export function damageCrate(
  world: WorldState,
  crate: CrateState,
  amount: number,
): boolean {
  if (crate.destroyed || amount <= 0) return false;
  const applied = Math.min(crate.hp, amount);
  crate.hp = Math.max(0, crate.hp - amount);
  crate.hitFlash = COMBAT_FX_TUNING.hitFlashSeconds;
  world.stats.damageDealt += applied;
  if (crate.hp <= 0) {
    crate.hp = 0;
    crate.destroyed = true;
    world.stats.cratesDestroyed += 1;
    return true;
  }
  return false;
}

/** Apply damage to an enemy. Returns true if killed by this hit. */
export function damageEnemy(
  world: WorldState,
  enemy: EnemyState,
  amount: number,
  opts: DamageEnemyOptions = {},
): boolean {
  if (enemy.mode === 'dead' || amount <= 0) return false;
  const applied = Math.min(enemy.hp, amount);
  enemy.hp = Math.max(0, enemy.hp - amount);
  enemy.hitFlash = COMBAT_FX_TUNING.hitFlashSeconds;
  world.stats.damageDealt += applied;
  if (enemy.hp <= 0) {
    enemy.hp = 0;
    enemy.mode = 'dead';
    enemy.vx = 0;
    enemy.vy = 0;
    enemy.yankedBy = null;
    if (enemy.kind === 'turret') world.stats.turretsDestroyed += 1;
    if (opts.yank) world.stats.yankedTargets += 1;
    return true;
  }
  return false;
}

/** Apply damage to the player (armor absorbs first). Returns true if hit. */
export function damagePlayer(world: WorldState, amount: number): boolean {
  const p = world.player;
  if (!p.alive || p.invulnTimer > 0 || amount <= 0) return false;
  let remaining = amount;
  let applied = 0;
  if (p.armor > 0) {
    const absorbed = Math.min(p.armor, remaining);
    p.armor -= absorbed;
    remaining -= absorbed;
    applied += absorbed;
  }
  if (remaining > 0) {
    const lost = Math.min(p.health, remaining);
    p.health -= lost;
    applied += lost;
  }
  if (applied <= 0) return false;
  world.stats.damageTaken += applied;
  p.invulnTimer = PLAYER_INVULN_TIME;
  if (p.health <= 0) {
    p.health = 0;
    p.alive = false;
    p.respawnTimer = PLAYER_RESPAWN_DELAY;
    p.vx = 0;
    p.vy = 0;
    p.dashTimer = 0;
    p.dashDeflectActive = false;
    p.jumpHeld = false;
    world.stats.deaths += 1;
  }
  return true;
}

/** Decay cosmetic hit-flash timers on destructible crates. */
export function tickDestructibleTimers(world: WorldState, dt: number): void {
  for (const crate of world.crates) {
    if (crate.hitFlash > 0) crate.hitFlash = Math.max(0, crate.hitFlash - dt);
  }
}
