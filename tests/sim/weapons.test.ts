import { describe, expect, it } from 'vitest';
import {
  DASH_DEFLECT_PADDING,
  FIXED_DT,
  PLAYER_HEIGHT,
  PLAYER_MAX_RECOIL_SPEED,
  PLAYER_MAX_HEALTH,
} from '../../src/core/constants';
import {
  PILE_DRIVER,
  PROJECTILE_POOL_CAPACITY,
  WEAPON_TABLE,
  getWeaponTuning,
} from '../../src/data/weapons';
import { updatePlayer } from '../../src/sim/player';
import {
  spawnProjectile,
  tryFirePileDriver,
  updateProjectiles,
  updateWeapons,
} from '../../src/sim/weapons';
import type { CrateState, WorldState } from '../../src/sim/types';
import { flatFloorTop, flatRoom } from './mapUtils';
import { makeInput, makeWorld } from './worldUtils';

const FLOOR = flatFloorTop(17);

function airWorld(): WorldState {
  const room = flatRoom();
  room.playerSpawn = { x: 200, y: 100 };
  const world = makeWorld(room);
  world.player.grounded = false;
  world.player.aimX = 1;
  world.player.aimY = 0;
  return world;
}

function groundedWorld(): WorldState {
  const room = flatRoom();
  room.playerSpawn = { x: 120, y: FLOOR - PLAYER_HEIGHT / 2 };
  const world = makeWorld(room);
  for (let i = 0; i < 3; i++) {
    updatePlayer(world, makeInput(), FIXED_DT);
  }
  return world;
}

function addCrate(world: WorldState, x: number, y: number, hp = 100): CrateState {
  const crate: CrateState = {
    id: world.crates.length + 1,
    x,
    y,
    width: 16,
    height: 16,
    hp,
    maxHp: hp,
    hitFlash: 0,
    destroyed: false,
  };
  world.crates.push(crate);
  return crate;
}

describe('data/weapons — Pile-Driver tuning table', () => {
  it('defines static multi-pellet shotgun tuning', () => {
    expect(PILE_DRIVER.id).toBe('pile_driver');
    expect(PILE_DRIVER.pellets).toBeGreaterThanOrEqual(3);
    expect(PILE_DRIVER.spreadRad).toBeGreaterThan(0);
    expect(PILE_DRIVER.damage).toBeGreaterThan(0);
    expect(PILE_DRIVER.projectileSpeed).toBeGreaterThan(0);
    expect(PILE_DRIVER.projectileLifetime).toBeGreaterThan(0);
    expect(PILE_DRIVER.fireInterval).toBeGreaterThan(0);
    expect(PILE_DRIVER.recoilImpulse).toBeGreaterThan(0);
    expect(PROJECTILE_POOL_CAPACITY).toBeGreaterThanOrEqual(32);
  });

  it('freezes shared weapon tuning objects against mutation', () => {
    expect(Object.isFrozen(PILE_DRIVER)).toBe(true);
    expect(Object.isFrozen(WEAPON_TABLE)).toBe(true);
    expect(getWeaponTuning('pile_driver')).toBe(PILE_DRIVER);
    expect(getWeaponTuning('rivet')).toBeNull();
  });
});

describe('weapons — Pile-Driver firing', () => {
  it('fires a spread of pellets with damage, lifetime and owner metadata', () => {
    const world = groundedWorld();
    const player = world.player;
    player.aimX = 1;
    player.aimY = 0;
    const fired = tryFirePileDriver(world);
    expect(fired).toBe(true);
    expect(world.stats.shotsFired).toBe(1);
    expect(player.fireCooldown).toBeCloseTo(PILE_DRIVER.fireInterval, 6);

    const active = world.projectiles.filter((p) => p.active);
    expect(active.length).toBe(PILE_DRIVER.pellets);
    for (const p of active) {
      expect(p.owner).toBe('player');
      expect(p.kind).toBe('pellet');
      expect(p.damage).toBe(PILE_DRIVER.damage);
      expect(p.life).toBeCloseTo(PILE_DRIVER.projectileLifetime, 6);
      expect(Math.hypot(p.vx, p.vy)).toBeCloseTo(
        PILE_DRIVER.projectileSpeed,
        3,
      );
      expect(p.vx).toBeGreaterThan(0);
    }
    // Spread produces distinct pellet directions within the cone.
    const angles = active.map((p) => Math.atan2(p.vy, p.vx));
    const min = Math.min(...angles);
    const max = Math.max(...angles);
    expect(max - min).toBeGreaterThan(0);
    expect(max - min).toBeLessThanOrEqual(PILE_DRIVER.spreadRad + 1e-6);
  });

  it('respects fire cadence while fire is held and blocks during cooldown', () => {
    const world = groundedWorld();
    const player = world.player;
    player.aimX = 1;
    player.aimY = 0;
    const shotTicks: number[] = [];
    let lastShots = 0;
    for (let tick = 0; tick < 120; tick++) {
      updateWeapons(world, makeInput({ fire: true }), FIXED_DT);
      const newShots = world.stats.shotsFired - lastShots;
      expect(newShots).toBeLessThanOrEqual(1);
      if (newShots > 0) {
        shotTicks.push(tick);
        lastShots = world.stats.shotsFired;
      }
    }
    expect(shotTicks.length).toBeGreaterThanOrEqual(3);
    const expectedGap = PILE_DRIVER.fireInterval / FIXED_DT;
    for (let i = 1; i < shotTicks.length; i++) {
      const gap = shotTicks[i]! - shotTicks[i - 1]!;
      expect(gap).toBeGreaterThanOrEqual(Math.floor(expectedGap));
      expect(gap).toBeLessThanOrEqual(Math.ceil(expectedGap) + 1);
    }
    // Not firing while cooldown is active.
    player.fireCooldown = 0.1;
    const before = world.stats.shotsFired;
    expect(tryFirePileDriver(world)).toBe(false);
    expect(world.stats.shotsFired).toBe(before);
  });

  it('multi-pellet blast damages and destroys a breakable crate once', () => {
    const world = groundedWorld();
    const player = world.player;
    player.aimX = 1;
    player.aimY = 0;
    const crate = addCrate(world, player.x + 40, player.y, 100);
    tryFirePileDriver(world);
    for (let i = 0; i < 20; i++) {
      updateProjectiles(world, FIXED_DT);
    }
    expect(crate.hp).toBeLessThan(100);
    expect(world.stats.damageDealt).toBeGreaterThan(0);
    expect(crate.destroyed).toBe(false);

    // Keep firing until destroyed.
    for (let shot = 0; shot < 10 && !crate.destroyed; shot++) {
      player.fireCooldown = 0;
      tryFirePileDriver(world);
      for (let i = 0; i < 20; i++) {
        updateProjectiles(world, FIXED_DT);
      }
    }
    expect(crate.destroyed).toBe(true);
    expect(crate.hp).toBe(0);
    expect(world.stats.cratesDestroyed).toBe(1);
    // Further hits/damage on a destroyed crate never double-count.
    for (let shot = 0; shot < 3; shot++) {
      player.fireCooldown = 0;
      tryFirePileDriver(world);
      for (let i = 0; i < 20; i++) updateProjectiles(world, FIXED_DT);
    }
    expect(world.stats.cratesDestroyed).toBe(1);
  });

  it('deactivates pellets that hit solid tiles or run out of lifetime', () => {
    const world = airWorld();
    const p = spawnProjectile(world, {
      owner: 'player',
      kind: 'pellet',
      x: 30,
      y: 100,
      vx: -1000,
      vy: 0,
      radius: 2,
      damage: 5,
      life: 1,
    });
    expect(p).not.toBeNull();
    for (let i = 0; i < 5; i++) updateProjectiles(world, FIXED_DT);
    expect(p!.active).toBe(false);

    const q = spawnProjectile(world, {
      owner: 'player',
      kind: 'pellet',
      x: 200,
      y: 100,
      vx: 10,
      vy: 0,
      radius: 2,
      damage: 5,
      life: 0.05,
    });
    expect(q).not.toBeNull();
    for (let i = 0; i < 5; i++) updateProjectiles(world, FIXED_DT);
    expect(q!.active).toBe(false);
    expect(world.projectiles.length).toBe(PROJECTILE_POOL_CAPACITY);
  });
});

describe('weapons — Pile-Driver recoil', () => {
  it('launches an airborne player upward when firing downward (recoil-surf)', () => {
    const world = airWorld();
    const player = world.player;
    player.vy = 0;
    player.aimX = 0;
    player.aimY = 1;
    tryFirePileDriver(world);
    expect(player.vy).toBeCloseTo(-PILE_DRIVER.recoilImpulse, 3);
    expect(player.vy).toBeLessThan(0);
  });

  it('applies opposite-aim horizontal impulse and clamps at max recoil speed', () => {
    const world = airWorld();
    const player = world.player;
    player.vx = 0;
    player.aimX = 1;
    player.aimY = 0;
    tryFirePileDriver(world);
    expect(player.vx).toBeCloseTo(-PILE_DRIVER.recoilImpulse, 3);

    player.vx = 320;
    player.aimX = -1;
    player.aimY = 0;
    player.fireCooldown = 0;
    tryFirePileDriver(world);
    expect(player.vx).toBeLessThanOrEqual(PLAYER_MAX_RECOIL_SPEED + 1e-6);
    expect(player.vx).toBeGreaterThan(0);
  });

  it('repeated downward shots while airborne gain height despite gravity', () => {
    const world = airWorld();
    const player = world.player;
    player.y = 200;
    player.vy = 0;
    player.aimX = 0;
    player.aimY = 1;
    const startY = player.y;
    for (let shot = 0; shot < 4; shot++) {
      player.fireCooldown = 0;
      player.aimX = 0;
      player.aimY = 1;
      tryFirePileDriver(world);
      for (let i = 0; i < 20; i++) {
        updatePlayer(
          world,
          makeInput({ aimX: 0, aimY: 1 }),
          FIXED_DT,
        );
      }
    }
    expect(player.y).toBeLessThan(startY - 25);
  });

  it('does not fire when dead', () => {
    const world = airWorld();
    world.player.alive = false;
    world.player.fireCooldown = 0;
    expect(tryFirePileDriver(world)).toBe(false);
    expect(world.stats.shotsFired).toBe(0);
  });
});

describe('weapons — projectile pool reuse', () => {
  it('reuses a fixed-capacity pool without growing', () => {
    const world = groundedWorld();
    const poolRef = world.projectiles;
    expect(poolRef.length).toBe(PROJECTILE_POOL_CAPACITY);
    expect(poolRef.every((p) => !p.active)).toBe(true);

    const player = world.player;
    player.aimX = 1;
    player.aimY = 0;
    player.fireCooldown = 0;
    tryFirePileDriver(world);
    expect(world.projectiles).toBe(poolRef);
    expect(world.projectiles.filter((p) => p.active).length).toBe(
      PILE_DRIVER.pellets,
    );

    // Let every pellet expire, then fire again: pool identity stays fixed.
    for (let i = 0; i < 40; i++) updateProjectiles(world, FIXED_DT);
    expect(world.projectiles.every((p) => !p.active)).toBe(true);
    player.fireCooldown = 0;
    tryFirePileDriver(world);
    expect(world.projectiles).toBe(poolRef);
    expect(world.projectiles.filter((p) => p.active).length).toBe(
      PILE_DRIVER.pellets,
    );

    // Spam beyond capacity: bounded at capacity, never grows.
    for (let i = 0; i < 40; i++) {
      player.fireCooldown = 0;
      tryFirePileDriver(world);
    }
    expect(world.projectiles.length).toBe(PROJECTILE_POOL_CAPACITY);
    expect(world.projectiles.filter((p) => p.active).length).toBe(
      PROJECTILE_POOL_CAPACITY,
    );
  });

  it('resets reused slots cleanly (prev position, deflected flag)', () => {
    const world = groundedWorld();
    const p = spawnProjectile(world, {
      owner: 'enemy',
      kind: 'enemy_bolt',
      x: 100,
      y: 100,
      vx: 10,
      vy: 0,
      radius: 2,
      damage: 5,
      life: 1,
    });
    expect(p).not.toBeNull();
    p!.deflected = true;
    p!.life = -1;
    updateProjectiles(world, FIXED_DT);
    expect(p!.active).toBe(false);
    const reused = spawnProjectile(world, {
      owner: 'player',
      kind: 'pellet',
      x: 50,
      y: 50,
      vx: 100,
      vy: 0,
      radius: 2,
      damage: 3,
      life: 1,
    });
    expect(reused).toBe(p);
    expect(reused!.active).toBe(true);
    expect(reused!.deflected).toBe(false);
    expect(reused!.prevX).toBe(50);
    expect(reused!.prevY).toBe(50);
    expect(reused!.owner).toBe('player');
  });
});

describe('weapons — dash-deflect and enemy bolts', () => {
  it('deflects enemy bolts during active dash frames without damage', () => {
    const world = groundedWorld();
    const player = world.player;
    const startHealth = player.health;
    const bolt = spawnProjectile(world, {
      owner: 'enemy',
      kind: 'enemy_bolt',
      x: player.x + 2,
      y: player.y,
      vx: -100,
      vy: 0,
      radius: 2.5,
      damage: 15,
      life: 2,
    });
    expect(bolt).not.toBeNull();
    player.dashDeflectActive = true;
    updateProjectiles(world, FIXED_DT);
    expect(bolt!.deflected).toBe(true);
    expect(bolt!.active).toBe(true);
    expect(player.health).toBe(startHealth);
    expect(world.stats.damageTaken).toBe(0);
    // Redirected away from the player.
    expect(bolt!.vx).toBeGreaterThan(0);

    // Deflected projectiles can never damage the player even after dash ends.
    player.dashDeflectActive = false;
    bolt!.x = player.x;
    bolt!.y = player.y;
    for (let i = 0; i < 10; i++) updateProjectiles(world, FIXED_DT);
    expect(player.health).toBe(startHealth);
    expect(world.stats.damageTaken).toBe(0);
  });

  it('uses DASH_DEFLECT_PADDING as the dash hit window', () => {
    const world = groundedWorld();
    const player = world.player;
    // Place a bolt just outside the player's AABB but inside the padded window.
    const offset = player.width / 2 + 2.5 + DASH_DEFLECT_PADDING - 1;
    const bolt = spawnProjectile(world, {
      owner: 'enemy',
      kind: 'enemy_bolt',
      x: player.x + offset,
      y: player.y,
      vx: 0,
      vy: 0,
      radius: 2.5,
      damage: 15,
      life: 2,
    });
    player.dashDeflectActive = true;
    updateProjectiles(world, FIXED_DT);
    expect(bolt!.deflected).toBe(true);
    expect(player.health).toBe(PLAYER_MAX_HEALTH);
  });

  it('damages the player when not dashing and deactivates the bolt', () => {
    const world = groundedWorld();
    const player = world.player;
    const bolt = spawnProjectile(world, {
      owner: 'enemy',
      kind: 'enemy_bolt',
      x: player.x,
      y: player.y,
      vx: 0,
      vy: 0,
      radius: 2.5,
      damage: 15,
      life: 2,
    });
    player.dashDeflectActive = false;
    updateProjectiles(world, FIXED_DT);
    expect(player.health).toBe(PLAYER_MAX_HEALTH - 15);
    expect(world.stats.damageTaken).toBe(15);
    expect(bolt!.active).toBe(false);
    expect(bolt!.deflected).toBe(false);
  });
});
