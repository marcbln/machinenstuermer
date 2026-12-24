/**
 * Iron Clog (*Sabot*) throw/bounce/catch and GearObstacle jam / chain
 * explosion state machine.
 *
 * PURE MODULE: deterministic, no PixiJS/DOM imports, no wall-clock time.
 *
 * Gear lifecycle: spinning → jammed → exploding → destroyed.
 * A jammed gear cannot be re-jammed; destruction increments once.
 */

import {
  CLOG_BOUNCE_SPEED,
  CLOG_CATCH_RADIUS,
  CLOG_LIFETIME,
  CLOG_RADIUS,
  CLOG_SPEED,
  GEAR_EXPLOSION_DAMAGE,
  GEAR_EXPLOSION_RADIUS,
  GEAR_EXPLOSION_WINDOW,
  GEAR_JAM_DURATION,
} from '../core/constants';
import { CLOG_TUNING, COMBAT_FX_TUNING } from '../data/tuning';
import { damageCrate, damageEnemy } from './damage';
import { circleAabbOverlap } from './physics';
import type {
  ClogProjectile,
  GearDef,
  GearObstacle,
  InputSnapshot,
  WorldState,
} from './types';

const EPS = 1e-6;
/** Extra margin beyond the map bounds before a flying clog resets. */
const OFFSCREEN_MARGIN = 8;

export function createGears(defs: readonly GearDef[]): GearObstacle[] {
  return defs.map((def, idx) => ({
    id: idx + 1,
    x: def.x,
    y: def.y,
    radius: def.radius,
    teeth: def.teeth,
    angle: 0,
    angularSpeed: def.angularSpeed,
    mode: 'spinning',
    jamTimer: 0,
    jamDuration: GEAR_JAM_DURATION,
    explosionRadius: GEAR_EXPLOSION_RADIUS,
    explosionDamage: GEAR_EXPLOSION_DAMAGE,
    explosionTimer: 0,
    hitFlash: 0,
  }));
}

/** Solid tile overlap inside map bounds only (outside map is open space). */
function overlapsSolidOpen(
  map: WorldState['tileMap'],
  x: number,
  y: number,
  width: number,
  height: number,
): boolean {
  const ts = map.tileSize;
  const left = x - width / 2;
  const right = x + width / 2;
  const top = y - height / 2;
  const bottom = y + height / 2;
  const txMin = Math.max(0, Math.floor(left / ts));
  const txMax = Math.min(map.widthTiles - 1, Math.floor((right - EPS) / ts));
  const tyMin = Math.max(0, Math.floor(top / ts));
  const tyMax = Math.min(map.heightTiles - 1, Math.floor((bottom - EPS) / ts));
  for (let ty = tyMin; ty <= tyMax; ty++) {
    for (let tx = txMin; tx <= txMax; tx++) {
      if ((map.tiles[ty * map.widthTiles + tx] ?? 0) !== 1) continue;
      const tileLeft = tx * ts;
      const tileRight = (tx + 1) * ts;
      const tileTop = ty * ts;
      const tileBottom = (ty + 1) * ts;
      if (
        right > tileLeft + EPS &&
        left < tileRight - EPS &&
        bottom > tileTop + EPS &&
        top < tileBottom - EPS
      ) {
        return true;
      }
    }
  }
  return false;
}

function resetClogReady(world: WorldState): void {
  world.clog = null;
  world.player.clogState = 'ready';
}

function releaseClog(world: WorldState, clog: ClogProjectile): void {
  clog.phase = 'returning';
  clog.jammedGearId = null;
  clog.vx = 0;
  clog.vy = 0;
  clog.lifeTimer = CLOG_LIFETIME;
  world.player.clogState = 'returning';
}

function releaseClogFromGear(world: WorldState, gear: GearObstacle): void {
  const clog = world.clog;
  if (!clog) return;
  if (clog.phase === 'jammed' && clog.jammedGearId === gear.id) {
    releaseClog(world, clog);
  }
}

function applyGearExplosion(world: WorldState, gear: GearObstacle): void {
  const radius =
    gear.explosionRadius > 0 ? gear.explosionRadius : GEAR_EXPLOSION_RADIUS;
  const damage =
    gear.explosionDamage > 0 ? gear.explosionDamage : GEAR_EXPLOSION_DAMAGE;
  for (const crate of world.crates) {
    if (crate.destroyed) continue;
    if (
      circleAabbOverlap(
        gear.x,
        gear.y,
        radius,
        crate.x,
        crate.y,
        crate.width,
        crate.height,
      )
    ) {
      damageCrate(world, crate, damage);
    }
  }
  for (const enemy of world.enemies) {
    if (enemy.mode === 'dead') continue;
    if (
      circleAabbOverlap(
        gear.x,
        gear.y,
        radius,
        enemy.x,
        enemy.y,
        enemy.width,
        enemy.height,
      )
    ) {
      damageEnemy(world, enemy, damage);
    }
  }
}

function updateClog(world: WorldState, dt: number): void {
  const clog = world.clog;
  if (!clog) return;
  const player = world.player;
  const map = world.tileMap;
  clog.prevX = clog.x;
  clog.prevY = clog.y;
  if (clog.hitCooldown > 0) {
    clog.hitCooldown = Math.max(0, clog.hitCooldown - dt);
  }
  clog.angle += clog.angularVel * dt;

  if (clog.phase === 'flying') {
    const w = clog.radius * 2;
    let vx = clog.vx;
    let vy = clog.vy;
    let bounced = false;
    const nextX = clog.x + vx * dt;
    if (overlapsSolidOpen(map, nextX, clog.y, w, w)) {
      vx = -vx;
      bounced = true;
    } else {
      clog.x = nextX;
    }
    const nextY = clog.y + vy * dt;
    if (overlapsSolidOpen(map, clog.x, nextY, w, w)) {
      vy = -vy;
      bounced = true;
    } else {
      clog.y = nextY;
    }
    if (bounced) {
      const speed = Math.hypot(vx, vy);
      if (speed > 1e-6) {
        vx = (vx / speed) * CLOG_BOUNCE_SPEED;
        vy = (vy / speed) * CLOG_BOUNCE_SPEED;
      }
      clog.bounces += 1;
    }
    clog.vx = vx;
    clog.vy = vy;

    const maxX = map.widthTiles * map.tileSize;
    const maxY = map.heightTiles * map.tileSize;
    if (
      clog.x < -OFFSCREEN_MARGIN ||
      clog.x > maxX + OFFSCREEN_MARGIN ||
      clog.y < -OFFSCREEN_MARGIN ||
      clog.y > maxY + OFFSCREEN_MARGIN
    ) {
      resetClogReady(world);
      return;
    }

    for (const gear of world.gears) {
      if (gear.mode !== 'spinning') continue;
      if (
        Math.hypot(clog.x - gear.x, clog.y - gear.y) <=
        gear.radius + clog.radius
      ) {
        gear.mode = 'jammed';
        gear.jamTimer = GEAR_JAM_DURATION;
        gear.jamDuration = GEAR_JAM_DURATION;
        gear.hitFlash = COMBAT_FX_TUNING.gearHitFlashSeconds;
        clog.phase = 'jammed';
        clog.jammedGearId = gear.id;
        clog.vx = 0;
        clog.vy = 0;
        player.clogState = 'active';
        return;
      }
    }

    if (
      clog.bounces > 0 &&
      player.alive &&
      Math.hypot(clog.x - player.x, clog.y - player.y) <= CLOG_CATCH_RADIUS
    ) {
      resetClogReady(world);
      return;
    }

    clog.lifeTimer -= dt;
    if (clog.lifeTimer <= 0) {
      clog.phase = 'returning';
      clog.lifeTimer = CLOG_LIFETIME;
      player.clogState = 'returning';
    }
    return;
  }

  if (clog.phase === 'jammed') {
    const gid = clog.jammedGearId;
    const gear =
      gid === null ? undefined : world.gears.find((g) => g.id === gid);
    if (gear && gear.mode === 'jammed') {
      clog.x = gear.x;
      clog.y = gear.y;
      player.clogState = 'active';
    } else {
      releaseClog(world, clog);
    }
    return;
  }

  if (clog.phase === 'returning') {
    clog.lifeTimer -= dt;
    if (clog.lifeTimer <= 0) {
      resetClogReady(world);
      return;
    }
    if (!player.alive) return;
    const dx = player.x - clog.x;
    const dy = player.y - clog.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= CLOG_CATCH_RADIUS) {
      resetClogReady(world);
      return;
    }
    if (dist > 1e-6) {
      const step = Math.min(dist, CLOG_SPEED * dt);
      clog.x += (dx / dist) * step;
      clog.y += (dy / dist) * step;
      const newDist = Math.hypot(player.x - clog.x, player.y - clog.y);
      if (newDist <= CLOG_CATCH_RADIUS) {
        resetClogReady(world);
      }
    } else {
      resetClogReady(world);
    }
    return;
  }

  // 'spent' fallback resets cleanly.
  resetClogReady(world);
}

/**
 * Advance clog throwing/flight/jamming and gear timers/explosions.
 */
export function updateSabotage(
  world: WorldState,
  input: InputSnapshot,
  dt: number,
): void {
  const player = world.player;
  player.clogCooldown = Math.max(0, player.clogCooldown - dt);

  if (
    input.clogPressed &&
    player.alive &&
    player.clogState === 'ready' &&
    world.clog === null &&
    player.clogCooldown <= 0
  ) {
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
    const offset = player.width / 2 + CLOG_RADIUS;
    const spawnX = player.x + dirX * offset;
    const spawnY = player.y + dirY * offset;
    world.clog = {
      id: 1,
      ownerId: player.id,
      x: spawnX,
      y: spawnY,
      prevX: spawnX,
      prevY: spawnY,
      vx: dirX * CLOG_SPEED,
      vy: dirY * CLOG_SPEED,
      radius: CLOG_RADIUS,
      angle: 0,
      angularVel: CLOG_TUNING.angularVelocity,
      bounces: 0,
      phase: 'flying',
      lifeTimer: CLOG_LIFETIME,
      jammedGearId: null,
      hitCooldown: 0,
    };
    player.clogState = 'active';
  }

  if (world.clog) updateClog(world, dt);

  for (const gear of world.gears) {
    if (gear.hitFlash > 0) {
      gear.hitFlash = Math.max(0, gear.hitFlash - dt);
    }
    if (gear.mode === 'spinning') {
      gear.angle += gear.angularSpeed * dt;
    } else if (gear.mode === 'jammed') {
      gear.jamTimer = Math.max(0, gear.jamTimer - dt);
      if (gear.jamTimer <= 0) {
        gear.mode = 'exploding';
        gear.explosionTimer = GEAR_EXPLOSION_WINDOW;
        if (gear.explosionRadius <= 0) {
          gear.explosionRadius = GEAR_EXPLOSION_RADIUS;
        }
        if (gear.explosionDamage <= 0) {
          gear.explosionDamage = GEAR_EXPLOSION_DAMAGE;
        }
        applyGearExplosion(world, gear);
        releaseClogFromGear(world, gear);
      }
    } else if (gear.mode === 'exploding') {
      gear.explosionTimer = Math.max(0, gear.explosionTimer - dt);
      if (gear.explosionTimer <= 0) {
        gear.mode = 'destroyed';
        world.stats.gearsDestroyed += 1;
      }
    }
  }

  // Defensive: a jammed clog never stays glued to a non-jammed gear.
  if (world.clog && world.clog.phase === 'jammed') {
    const gid = world.clog.jammedGearId;
    const gear =
      gid === null ? undefined : world.gears.find((g) => g.id === gid);
    if (!gear || gear.mode !== 'jammed') {
      releaseClog(world, world.clog);
    }
  }
}
