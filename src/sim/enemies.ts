/**
 * Test turret firing and light yankable target logic.
 * PURE MODULE: deterministic, randomness only via world.rng.
 */

import { nextRange } from '../core/rng';
import { ENEMY_TUNING } from '../data/tuning';
import { spawnProjectile } from './weapons';
import type { EnemyDef, EnemyState, WorldState } from './types';

export function createEnemies(defs: readonly EnemyDef[]): EnemyState[] {
  return defs.map((def, idx) => {
    const tuning = ENEMY_TUNING[def.kind];
    const isTurret = def.kind === 'turret';
    const fireInterval = isTurret ? ENEMY_TUNING.turret.fireInterval : 0;
    const hp = tuning.hp;
    return {
      id: idx + 1,
      kind: def.kind,
      x: def.x,
      y: def.y,
      vx: 0,
      vy: 0,
      width: tuning.width,
      height: tuning.height,
      hp,
      maxHp: hp,
      facing: -1,
      mode: 'active',
      aimX: 1,
      aimY: 0,
      fireTimer: fireInterval,
      fireInterval,
      hitFlash: 0,
      yankable: def.yankable ?? def.kind === 'drone',
      yankedBy: null,
    };
  });
}

/**
 * Advance enemy timers and test-turret firing. Turrets fire deterministic
 * enemy_bolts toward the player with seeded RNG aim jitter.
 */
export function updateEnemies(world: WorldState, dt: number): void {
  const player = world.player;
  for (const enemy of world.enemies) {
    if (enemy.hitFlash > 0) {
      enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
    }
    if (enemy.mode !== 'active') continue;
    if (enemy.kind !== 'turret') continue;
    if (!player.alive) continue;

    const tuning = ENEMY_TUNING.turret;
    // Aim at standing chest height (feet - aimOffset) so ducking passes under
    // turret fire while a standing player is still hit.
    const playerFeetY = player.y + player.height / 2;
    const targetY = playerFeetY - tuning.aimOffset;
    const dx = player.x - enemy.x;
    const dy = targetY - enemy.y;
    const dist = Math.hypot(dx, dy);
    if (dist > tuning.range) continue;
    if (dist > 1e-6) {
      enemy.aimX = dx / dist;
      enemy.aimY = dy / dist;
      enemy.facing = dx < 0 ? -1 : 1;
    }
    enemy.fireTimer -= dt;
    if (enemy.fireTimer > 0) continue;
    enemy.fireTimer =
      enemy.fireInterval > 0 ? enemy.fireInterval : tuning.fireInterval;

    const baseAngle = Math.atan2(dy, dx);
    const angle =
      baseAngle + nextRange(world.rng, -tuning.aimJitterRad, tuning.aimJitterRad);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    spawnProjectile(world, {
      owner: 'enemy',
      kind: 'enemy_bolt',
      x: enemy.x + cos * (enemy.width / 2 + 4),
      y: enemy.y + sin * (enemy.height / 2 + 4),
      vx: cos * tuning.boltSpeed,
      vy: sin * tuning.boltSpeed,
      radius: tuning.boltRadius,
      damage: tuning.boltDamage,
      life: tuning.boltLife,
    });
  }
}
