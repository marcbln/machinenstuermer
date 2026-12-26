/**
 * Pile-Driver Recoil Shotgun firing, pooled projectiles, enemy bolts, and
 * dash-deflect interaction.
 *
 * PURE MODULE: deterministic, no PixiJS/DOM imports, no wall-clock time.
 */

import { DASH_DEFLECT_PADDING, PLAYER_MAX_RECOIL_SPEED } from '../core/constants';
import { PILE_DRIVER, PROJECTILE_POOL_CAPACITY } from '../data/weapons';
import { damageCrate, damageEnemy, damagePlayer } from './damage';
import { aabbOverlapsSolid, circleAabbOverlap } from './physics';
import type {
  InputSnapshot,
  ProjectileKind,
  ProjectileOwner,
  ProjectileState,
  WorldState,
} from './types';

export interface ProjectileSpawnSpec {
  owner: ProjectileOwner;
  kind: ProjectileKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  life: number;
  deflected?: boolean;
}

function deactivate(p: ProjectileState): void {
  p.active = false;
  p.vx = 0;
  p.vy = 0;
  p.life = 0;
  p.prevX = p.x;
  p.prevY = p.y;
}

export function createProjectilePool(
  capacity: number = PROJECTILE_POOL_CAPACITY,
): ProjectileState[] {
  const pool: ProjectileState[] = [];
  for (let i = 0; i < capacity; i++) {
    pool.push({
      id: i + 1,
      active: false,
      owner: 'player',
      kind: 'pellet',
      x: 0,
      y: 0,
      prevX: 0,
      prevY: 0,
      vx: 0,
      vy: 0,
      radius: 0,
      damage: 0,
      life: 0,
      deflected: false,
    });
  }
  return pool;
}

/** Spawn a projectile into the first inactive pool slot (or null if full). */
export function spawnProjectile(
  world: WorldState,
  spec: ProjectileSpawnSpec,
): ProjectileState | null {
  const slot = world.projectiles.find((p) => !p.active);
  if (!slot) return null;
  slot.active = true;
  slot.owner = spec.owner;
  slot.kind = spec.kind;
  slot.x = spec.x;
  slot.y = spec.y;
  slot.prevX = spec.x;
  slot.prevY = spec.y;
  slot.vx = spec.vx;
  slot.vy = spec.vy;
  slot.radius = spec.radius;
  slot.damage = spec.damage;
  slot.life = spec.life;
  slot.deflected = spec.deflected === true;
  return slot;
}

function clamp(v: number, min: number, max: number): number {
  if (v < min) return min;
  if (v > max) return max;
  return v;
}

/**
 * Fire one Pile-Driver blast if alive and off cooldown.
 * Spawns a multi-pellet fan and applies opposite-aim recoil impulse.
 */
export function tryFirePileDriver(world: WorldState): boolean {
  const player = world.player;
  if (!player.alive || player.fireCooldown > 0) return false;
  const tuning = PILE_DRIVER;
  player.fireCooldown = tuning.fireInterval;
  world.stats.shotsFired += 1;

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
  const baseAngle = Math.atan2(dirY, dirX);
  const count = tuning.pellets;
  const spawnDist = player.width / 2 + tuning.projectileRadius + 2;
  const spawnX = player.x + dirX * spawnDist;
  const spawnY = player.y + dirY * spawnDist;

  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : i / (count - 1) - 0.5;
    const angle = baseAngle + t * tuning.spreadRad;
    const vx = Math.cos(angle) * tuning.projectileSpeed;
    const vy = Math.sin(angle) * tuning.projectileSpeed;
    spawnProjectile(world, {
      owner: 'player',
      kind: 'pellet',
      x: spawnX,
      y: spawnY,
      vx,
      vy,
      radius: tuning.projectileRadius,
      damage: tuning.damage,
      life: tuning.projectileLifetime,
    });
  }

  const maxRecoil = PLAYER_MAX_RECOIL_SPEED;
  const baseRecoil = tuning.recoilImpulse;
  // Planted crouch shot: suppress the base horizontal recoil kick.
  let impulseX = player.crouched ? 0 : -dirX * baseRecoil;
  let impulseY = -dirY * baseRecoil;
  if (!player.grounded && dirY >= tuning.recoilSurfMinAimY) {
    // Contextual recoil-surf: only airborne downward shots get the strong
    // upward boost. The small horizontal surf component is scaled down so
    // diagonal downward surfs stay mostly vertical and controllable.
    impulseY -= tuning.recoilSurfImpulse * dirY;
    impulseX -=
      dirX *
      tuning.recoilSurfImpulse *
      tuning.recoilSurfHorizontalScale *
      dirY;
  }
  player.vx = clamp(player.vx + impulseX, -maxRecoil, maxRecoil);
  player.vy = clamp(player.vy + impulseY, -maxRecoil, maxRecoil);
  if (player.vy < 0) player.grounded = false;
  return true;
}

/**
 * Tick weapon cooldown, held-fire trigger, and all pooled projectiles.
 */
export function updateWeapons(
  world: WorldState,
  input: InputSnapshot,
  dt: number,
): void {
  const player = world.player;
  player.fireCooldown = Math.max(0, player.fireCooldown - dt);
  if (input.fire && player.alive && player.fireCooldown <= 0) {
    tryFirePileDriver(world);
  }
  updateProjectiles(world, dt);
}

/** Advance, collide, deflect and expire all active pooled projectiles. */
export function updateProjectiles(world: WorldState, dt: number): void {
  const map = world.tileMap;
  const player = world.player;
  for (const p of world.projectiles) {
    if (!p.active) continue;
    p.prevX = p.x;
    p.prevY = p.y;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
    if (p.life <= 0) {
      deactivate(p);
      continue;
    }
    if (
      aabbOverlapsSolid(
        map,
        p.x,
        p.y,
        p.radius * 2,
        p.radius * 2,
      )
    ) {
      deactivate(p);
      continue;
    }

    if (p.owner === 'player') {
      let consumed = false;
      for (const crate of world.crates) {
        if (crate.destroyed) continue;
        if (
          circleAabbOverlap(
            p.x,
            p.y,
            p.radius,
            crate.x,
            crate.y,
            crate.width,
            crate.height,
          )
        ) {
          damageCrate(world, crate, p.damage);
          deactivate(p);
          consumed = true;
          break;
        }
      }
      if (consumed) continue;
      for (const enemy of world.enemies) {
        if (enemy.mode === 'dead') continue;
        if (
          circleAabbOverlap(
            p.x,
            p.y,
            p.radius,
            enemy.x,
            enemy.y,
            enemy.width,
            enemy.height,
          )
        ) {
          damageEnemy(world, enemy, p.damage);
          deactivate(p);
          consumed = true;
          break;
        }
      }
      continue;
    }

    // Enemy projectile: deflected bolts are inert and can NEVER hurt the player.
    if (p.deflected) continue;
    if (!player.alive) continue;

    const paddedW = player.width + DASH_DEFLECT_PADDING * 2;
    const paddedH = player.height + DASH_DEFLECT_PADDING * 2;
    if (
      player.dashDeflectActive &&
      circleAabbOverlap(
        p.x,
        p.y,
        p.radius,
        player.x,
        player.y,
        paddedW,
        paddedH,
      )
    ) {
      p.deflected = true;
      let dx = p.x - player.x;
      let dy = p.y - player.y;
      const d = Math.hypot(dx, dy);
      if (d > 1e-6) {
        dx /= d;
        dy /= d;
      } else {
        const speed = Math.hypot(p.vx, p.vy);
        if (speed > 1e-6) {
          dx = -p.vx / speed;
          dy = -p.vy / speed;
        } else {
          dx = 1;
          dy = 0;
        }
      }
      const speed = Math.hypot(p.vx, p.vy) || 100;
      p.vx = dx * speed;
      p.vy = dy * speed;
      continue;
    }

    if (
      circleAabbOverlap(
        p.x,
        p.y,
        p.radius,
        player.x,
        player.y,
        player.width,
        player.height,
      )
    ) {
      damagePlayer(world, p.damage);
      deactivate(p);
    }
  }
}
