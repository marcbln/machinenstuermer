import { describe, expect, it } from 'vitest';
import {
  FIXED_DT,
  GRAPPLE_YANK_DAMAGE,
  PLAYER_HEIGHT,
  PLAYER_MAX_HEALTH,
} from '../../src/core/constants';
import { createRng, nextRange } from '../../src/core/rng';
import { CROUCH_HEIGHT, ENEMY_TUNING } from '../../src/data/tuning';
import { damageEnemy } from '../../src/sim/damage';
import { createEnemies, updateEnemies } from '../../src/sim/enemies';
import type { EnemyState, WorldState } from '../../src/sim/types';
import { updateProjectiles } from '../../src/sim/weapons';
import { flatRoom } from './mapUtils';
import { makeWorld, stateHash } from './worldUtils';

function combatWorld(turretX = 260, turretY = 200, playerX = 200, playerY = 200): WorldState {
  const room = flatRoom();
  room.playerSpawn = { x: playerX, y: playerY };
  const world = makeWorld(room);
  world.player.x = playerX;
  world.player.y = playerY;
  world.enemies = createEnemies([
    { kind: 'turret', x: turretX, y: turretY },
    { kind: 'drone', x: 330, y: 140, yankable: true },
  ]);
  return world;
}

function activeEnemyBolts(world: WorldState) {
  return world.projectiles.filter(
    (p) => p.active && p.owner === 'enemy' && p.kind === 'enemy_bolt',
  );
}

describe('enemies — creation', () => {
  it('creates active turrets and yankable light drones with tuning stats', () => {
    const world = combatWorld();
    const turret = world.enemies.find((e) => e.kind === 'turret')!;
    const drone = world.enemies.find((e) => e.kind === 'drone')!;
    expect(turret.id).not.toBe(drone.id);
    expect(turret.mode).toBe('active');
    expect(turret.hp).toBe(ENEMY_TUNING.turret.hp);
    expect(turret.maxHp).toBe(ENEMY_TUNING.turret.hp);
    expect(turret.fireInterval).toBe(ENEMY_TUNING.turret.fireInterval);
    expect(turret.fireTimer).toBeGreaterThan(0);
    expect(turret.yankable).toBe(false);
    expect(drone.mode).toBe('active');
    expect(drone.hp).toBe(ENEMY_TUNING.drone.hp);
    expect(drone.yankable).toBe(true);
  });
});

describe('enemies — test turret firing and cadence', () => {
  it('fires an enemy_bolt toward the player after the fire interval', () => {
    const world = combatWorld();
    const intervalTicks = Math.ceil(ENEMY_TUNING.turret.fireInterval / FIXED_DT);
    for (let i = 0; i < intervalTicks - 2; i++) {
      updateEnemies(world, FIXED_DT);
    }
    expect(activeEnemyBolts(world).length).toBe(0);

    for (let i = 0; i < 6; i++) {
      updateEnemies(world, FIXED_DT);
    }
    const bolts = activeEnemyBolts(world);
    expect(bolts.length).toBe(1);
    const bolt = bolts[0]!;
    expect(bolt.owner).toBe('enemy');
    expect(bolt.kind).toBe('enemy_bolt');
    expect(bolt.damage).toBe(ENEMY_TUNING.turret.boltDamage);
    expect(bolt.radius).toBe(ENEMY_TUNING.turret.boltRadius);
    expect(bolt.life).toBeGreaterThan(0);
    // Aimed toward the player (player is to the left of the turret).
    expect(bolt.vx).toBeLessThan(0);
    expect(Math.abs(bolt.vy)).toBeLessThan(Math.abs(bolt.vx));
    expect(Math.hypot(bolt.vx, bolt.vy)).toBeGreaterThanOrEqual(
      ENEMY_TUNING.turret.boltSpeed - 1,
    );
  });

  it('aims at the player standing chest height on the aim target', () => {
    const world = combatWorld(260, 200, 200, 245);
    updateEnemies(world, FIXED_DT);
    const turret = world.enemies[0]!;
    const targetY =
      world.player.y +
      world.player.height / 2 -
      ENEMY_TUNING.turret.aimOffset;
    const dx = world.player.x - turret.x;
    const dy = targetY - turret.y;
    const d = Math.hypot(dx, dy);
    // Final dodge tuning: upper-torso aim offset and tight deterministic jitter.
    expect(ENEMY_TUNING.turret.aimOffset).toBe(20);
    expect(ENEMY_TUNING.turret.aimJitterRad).toBe(0.012);
    expect(ENEMY_TUNING.turret.aimOffset).toBeGreaterThan(
      0.8 * PLAYER_HEIGHT,
    );
    expect(ENEMY_TUNING.turret.aimOffset).toBeLessThan(PLAYER_HEIGHT);
    expect(turret.aimX).toBeCloseTo(dx / d, 6);
    expect(turret.aimY).toBeCloseTo(dy / d, 6);

    // Crouching does not change the aim point (same feet, standing chest).
    world.player.crouched = true;
    world.player.height = CROUCH_HEIGHT;
    world.player.y = 256 - CROUCH_HEIGHT / 2;
    world.player.x = 200;
    world.player.grounded = true;
    updateEnemies(world, FIXED_DT);
    const targetCrouchedY =
      world.player.y +
      world.player.height / 2 -
      ENEMY_TUNING.turret.aimOffset;
    const dx2 = world.player.x - turret.x;
    const dy2 = targetCrouchedY - turret.y;
    const d2 = Math.hypot(dx2, dy2);
    expect(turret.aimX).toBeCloseTo(dx2 / d2, 6);
    expect(turret.aimY).toBeCloseTo(dy2 / d2, 6);
  });

  function shootAtPlayer(opts: {
    playerX: number;
    playerY: number;
    crouched: boolean;
    turretX: number;
    turretY: number;
    seed: number;
  }): { fired: boolean; hit: boolean } {
    const room = flatRoom(60, 17);
    const world = makeWorld(room);
    world.rng = createRng(opts.seed);
    world.enemies = createEnemies([
      { kind: 'turret', x: opts.turretX, y: opts.turretY },
    ]);
    const p = world.player;
    p.x = opts.playerX;
    p.y = opts.playerY;
    p.grounded = true;
    if (opts.crouched) {
      p.crouched = true;
      p.height = CROUCH_HEIGHT;
    } else {
      p.crouched = false;
      p.height = PLAYER_HEIGHT;
    }
    // Fire on the first update so seed sweeps stay fast and deterministic.
    world.enemies[0]!.fireTimer = 0;
    let fired = false;
    let hit = false;
    for (let tick = 0; tick < 170; tick++) {
      updateEnemies(world, FIXED_DT);
      if (activeEnemyBolts(world).length > 0) fired = true;
      updateProjectiles(world, FIXED_DT);
      if (world.player.health < PLAYER_MAX_HEALTH) {
        hit = true;
        break;
      }
    }
    return { fired, hit };
  }

  function extremeJitterSeeds(): number[] {
    const j = ENEMY_TUNING.turret.aimJitterRad;
    let minSeed = 1;
    let maxSeed = 1;
    let minV = Infinity;
    let maxV = -Infinity;
    for (let seed = 1; seed < 5000; seed++) {
      const r = createRng(seed);
      const v = nextRange(r, -j, j);
      if (v < minV) {
        minV = v;
        minSeed = seed;
      }
      if (v > maxV) {
        maxV = v;
        maxSeed = seed;
      }
    }
    return [minSeed, maxSeed];
  }

  it('hits a standing player but passes over a crouched player at the same spot', () => {
    function run(crouched: boolean): { fired: boolean; hit: boolean } {
      const room = flatRoom();
      room.playerSpawn = { x: 200, y: 245 };
      const world = makeWorld(room);
      world.rng = createRng(0x5eed);
      world.enemies = createEnemies([{ kind: 'turret', x: 220, y: 240 }]);
      const p = world.player;
      p.x = 200;
      p.grounded = true;
      if (crouched) {
        p.crouched = true;
        p.height = CROUCH_HEIGHT;
        p.y = 256 - CROUCH_HEIGHT / 2;
      } else {
        p.crouched = false;
        p.height = PLAYER_HEIGHT;
        p.y = 256 - PLAYER_HEIGHT / 2;
      }
      let fired = false;
      let hit = false;
      for (let tick = 0; tick < 220; tick++) {
        updateEnemies(world, FIXED_DT);
        if (activeEnemyBolts(world).length > 0) fired = true;
        updateProjectiles(world, FIXED_DT);
        if (world.player.health < PLAYER_MAX_HEALTH) {
          hit = true;
          break;
        }
      }
      return { fired, hit };
    }
    const standing = run(false);
    const crouched = run(true);
    expect(standing.fired).toBe(true);
    expect(standing.hit).toBe(true);
    expect(crouched.fired).toBe(true);
    expect(crouched.hit).toBe(false);
  });

  it('dodges reliably at realistic ranges (128–239 px) on both sides with extreme jitter seeds', () => {
    const seeds = extremeJitterSeeds();
    const distances = [128, 200, 239];
    const playerX = 480;
    const turretY = 256 - ENEMY_TUNING.turret.height / 2;
    for (const distance of distances) {
      for (const side of [-1, 1] as const) {
        const turretX = playerX + side * distance;
        for (const seed of seeds) {
          const standing = shootAtPlayer({
            playerX,
            playerY: 256 - PLAYER_HEIGHT / 2,
            crouched: false,
            turretX,
            turretY,
            seed,
          });
          expect(
            standing.fired,
            `standing fired D=${distance} side=${side} seed=${seed}`,
          ).toBe(true);
          expect(
            standing.hit,
            `standing hit D=${distance} side=${side} seed=${seed}`,
          ).toBe(true);

          const crouched = shootAtPlayer({
            playerX,
            playerY: 256 - CROUCH_HEIGHT / 2,
            crouched: true,
            turretX,
            turretY,
            seed,
          });
          expect(
            crouched.fired,
            `crouched fired D=${distance} side=${side} seed=${seed}`,
          ).toBe(true);
          expect(
            crouched.hit,
            `crouched hit D=${distance} side=${side} seed=${seed}`,
          ).toBe(false);
        }
      }
    }
  });

  it('still hits an airborne standing player at chest height', () => {
    const seeds = extremeJitterSeeds();
    const playerX = 480;
    const feetY = 180;
    const turretY = 256 - ENEMY_TUNING.turret.height / 2;
    for (const side of [-1, 1] as const) {
      for (const seed of seeds) {
        const result = shootAtPlayer({
          playerX,
          playerY: feetY - PLAYER_HEIGHT / 2,
          crouched: false,
          turretX: playerX + side * 128,
          turretY,
          seed,
        });
        expect(result.fired).toBe(true);
        expect(result.hit, `airborne side=${side} seed=${seed}`).toBe(true);
      }
    }
  });

  it('maintains a consistent fire cadence over multiple shots', () => {
    const world = combatWorld();
    const intervalTicks = ENEMY_TUNING.turret.fireInterval / FIXED_DT;
    let shots = 0;
    let lastCount = 0;
    const shotTicks: number[] = [];
    for (let tick = 0; tick < intervalTicks * 3 + 10; tick++) {
      updateEnemies(world, FIXED_DT);
      const count = activeEnemyBolts(world).length;
      if (count > lastCount) {
        shots += count - lastCount;
        shotTicks.push(tick);
      }
      lastCount = count;
    }
    expect(shots).toBe(3);
    for (let i = 1; i < shotTicks.length; i++) {
      const gap = shotTicks[i]! - shotTicks[i - 1]!;
      expect(gap).toBeGreaterThanOrEqual(Math.floor(intervalTicks) - 1);
      expect(gap).toBeLessThanOrEqual(Math.ceil(intervalTicks) + 1);
    }
  });

  it('does not fire while the player is out of range or dead', () => {
    const farWorld = combatWorld(260, 200, 20, 200);
    // Distance 240? push further out of range.
    farWorld.player.x = 5;
    for (let i = 0; i < 200; i++) updateEnemies(farWorld, FIXED_DT);
    expect(activeEnemyBolts(farWorld).length).toBe(0);

    const deadWorld = combatWorld();
    deadWorld.player.alive = false;
    for (let i = 0; i < 200; i++) updateEnemies(deadWorld, FIXED_DT);
    expect(activeEnemyBolts(deadWorld).length).toBe(0);
  });

  it('dead or stunned turrets do not fire', () => {
    const world = combatWorld();
    const turret = world.enemies[0]!;
    turret.mode = 'dead';
    for (let i = 0; i < 200; i++) updateEnemies(world, FIXED_DT);
    expect(activeEnemyBolts(world).length).toBe(0);

    const world2 = combatWorld();
    world2.enemies[0]!.mode = 'stunned';
    for (let i = 0; i < 200; i++) updateEnemies(world2, FIXED_DT);
    expect(activeEnemyBolts(world2).length).toBe(0);
  });
});

describe('enemies — damage and destruction tallies', () => {
  it('damages a turret, then kills it with destruction counted exactly once', () => {
    const world = combatWorld();
    const turret: EnemyState = world.enemies[0]!;
    const killed = damageEnemy(world, turret, 10);
    expect(killed).toBe(false);
    expect(turret.hp).toBe(turret.maxHp - 10);
    expect(turret.mode).toBe('active');
    expect(turret.hitFlash).toBeGreaterThan(0);
    expect(world.stats.damageDealt).toBe(10);
    expect(world.stats.turretsDestroyed).toBe(0);

    const killed2 = damageEnemy(world, turret, 9999);
    expect(killed2).toBe(true);
    expect(turret.hp).toBe(0);
    expect(turret.mode).toBe('dead');
    expect(world.stats.turretsDestroyed).toBe(1);
    expect(world.stats.damageDealt).toBe(turret.maxHp);

    // Further damage never double-counts the destruction.
    expect(damageEnemy(world, turret, 50)).toBe(false);
    expect(world.stats.turretsDestroyed).toBe(1);
  });

  it('counts a yanked light target once and tracks yank damage', () => {
    const world = combatWorld();
    const drone = world.enemies.find((e) => e.kind === 'drone')!;
    const killed = damageEnemy(world, drone, GRAPPLE_YANK_DAMAGE, { yank: true });
    expect(killed).toBe(true);
    expect(drone.mode).toBe('dead');
    expect(world.stats.yankedTargets).toBe(1);
    expect(world.stats.turretsDestroyed).toBe(0);
    damageEnemy(world, drone, GRAPPLE_YANK_DAMAGE, { yank: true });
    expect(world.stats.yankedTargets).toBe(1);
  });

  it('decays hitFlash over time', () => {
    const world = combatWorld();
    const turret = world.enemies[0]!;
    damageEnemy(world, turret, 5);
    expect(turret.hitFlash).toBeGreaterThan(0);
    for (let i = 0; i < 30; i++) updateEnemies(world, FIXED_DT);
    expect(turret.hitFlash).toBe(0);
  });
});

describe('enemies — deterministic seeded RNG behavior', () => {
  it('replays identically with the same seed and diverges with another seed', () => {
    function run(seed: number): { hash: string; vx: number; vy: number } {
      const world = combatWorld();
      world.rng = createRng(seed);
      for (let i = 0; i < 130; i++) {
        updateEnemies(world, FIXED_DT);
      }
      const bolt = activeEnemyBolts(world)[0];
      return {
        hash: stateHash(world),
        vx: bolt?.vx ?? 0,
        vy: bolt?.vy ?? 0,
      };
    }
    const a = run(111);
    const b = run(111);
    const c = run(222);
    expect(a.hash).toBe(b.hash);
    expect(a.vx).toBe(b.vx);
    expect(a.vy).toBe(b.vy);
    expect(a.hash).not.toBe(c.hash);
    expect(a.hash.length).toBeGreaterThan(0);
  });
});
