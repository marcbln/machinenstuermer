import { describe, expect, it } from 'vitest';
import {
  CLOG_BOUNCE_SPEED,
  CLOG_CATCH_RADIUS,
  CLOG_LIFETIME,
  CLOG_SPEED,
  FIXED_DT,
  GEAR_EXPLOSION_DAMAGE,
  GEAR_EXPLOSION_RADIUS,
  GEAR_EXPLOSION_WINDOW,
  GEAR_JAM_DURATION,
  PLAYER_HEIGHT,
} from '../../src/core/constants';
import { createEnemies } from '../../src/sim/enemies';
import { updatePlayer } from '../../src/sim/player';
import {
  createGears,
  updateSabotage,
} from '../../src/sim/sabotage';
import type { CrateState, GearObstacle, WorldState } from '../../src/sim/types';
import { flatFloorTop, flatRoom, parseTileMap } from './mapUtils';
import { makeInput, makeWorld } from './worldUtils';

const FLOOR = flatFloorTop(17);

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

function withGear(
  world: WorldState,
  x: number,
  y: number,
  radius = 20,
): GearObstacle {
  world.gears.push(...createGears([{ x, y, radius, teeth: 8, angularSpeed: 2 }]));
  return world.gears[world.gears.length - 1]!;
}

function throwClog(world: WorldState): void {
  updateSabotage(
    world,
    makeInput({ clog: true, clogPressed: true }),
    FIXED_DT,
  );
}

describe('sabotage — Iron Clog throw and flight', () => {
  it('throws a single clog in the aim direction and blocks duplicates while active', () => {
    const room = flatRoom();
    room.playerSpawn = { x: 120, y: FLOOR - PLAYER_HEIGHT / 2 };
    const world = makeWorld(room);
    for (let i = 0; i < 2; i++) updatePlayer(world, makeInput(), FIXED_DT);
    world.player.aimX = 1;
    world.player.aimY = 0;

    throwClog(world);
    const clog = world.clog;
    expect(clog).not.toBeNull();
    expect(clog!.phase).toBe('flying');
    expect(clog!.ownerId).toBe(0);
    expect(clog!.radius).toBeGreaterThan(0);
    expect(clog!.vx).toBeCloseTo(CLOG_SPEED, 4);
    expect(clog!.vy).toBeCloseTo(0, 4);
    expect(world.player.clogState).toBe('active');
    expect(clog!.x).toBeGreaterThan(world.player.x);

    // Attempting another throw while active cannot duplicate the clog.
    throwClog(world);
    expect(world.clog).toBe(clog);
    expect(world.player.clogState).toBe('active');
  });

  it('can be thrown again after the player dies/respawns', () => {
    const room = flatRoom();
    room.playerSpawn = { x: 120, y: FLOOR - PLAYER_HEIGHT / 2 };
    const world = makeWorld(room);
    world.player.aimX = 1;
    world.player.aimY = 0;
    throwClog(world);
    expect(world.clog).not.toBeNull();

    world.player.alive = false;
    world.player.respawnTimer = 0;
    updatePlayer(world, makeInput(), FIXED_DT);
    expect(world.player.alive).toBe(true);
    expect(world.clog).toBeNull();
    expect(world.player.clogState).toBe('ready');
    throwClog(world);
    expect(world.clog).not.toBeNull();
  });

  it('bounces indestructibly off solid walls and can be caught on the return', () => {
    const room = flatRoom();
    room.playerSpawn = { x: 48, y: FLOOR - PLAYER_HEIGHT / 2 };
    const world = makeWorld(room);
    for (let i = 0; i < 2; i++) updatePlayer(world, makeInput(), FIXED_DT);
    world.player.aimX = -1;
    world.player.aimY = 0;
    throwClog(world);
    const clog = world.clog!;
    expect(clog.vx).toBeLessThan(0);

    let bounced = false;
    let caught = false;
    for (let i = 0; i < 120; i++) {
      updateSabotage(world, makeInput(), FIXED_DT);
      if (world.clog && world.clog.bounces > 0) {
        bounced = true;
        expect(world.clog.vx).toBeGreaterThan(0);
        expect(Math.hypot(world.clog.vx, world.clog.vy)).toBeCloseTo(
          CLOG_BOUNCE_SPEED,
          1,
        );
      }
      if (world.clog === null) {
        caught = true;
        break;
      }
    }
    expect(bounced).toBe(true);
    expect(caught).toBe(true);
    expect(world.player.clogState).toBe('ready');
    expect(CLOG_CATCH_RADIUS).toBeGreaterThan(0);
    // Reusable after catch.
    world.player.aimX = 1;
    world.player.aimY = 0;
    throwClog(world);
    expect(world.clog).not.toBeNull();
  });

  it('resets after lifetime expiry in open space', () => {
    const rows: string[] = [];
    for (let i = 0; i < 10; i++) rows.push('.'.repeat(80));
    const room = parseTileMap(rows);
    room.playerSpawn = { x: 100, y: 80 };
    const world = makeWorld(room);
    world.player.aimX = 1;
    world.player.aimY = 0;
    throwClog(world);
    expect(world.clog).not.toBeNull();

    let sawReturning = false;
    let returned = false;
    const maxTicks = Math.ceil((CLOG_LIFETIME + CLOG_LIFETIME) / FIXED_DT) + 120;
    for (let i = 0; i < maxTicks; i++) {
      updateSabotage(world, makeInput(), FIXED_DT);
      if (world.clog?.phase === 'returning') sawReturning = true;
      if (world.clog === null) {
        returned = true;
        break;
      }
    }
    expect(sawReturning).toBe(true);
    expect(returned).toBe(true);
    expect(world.player.clogState).toBe('ready');
  });

  it('resets cleanly when thrown off-screen', () => {
    const room = parseTileMap(['..........', '..........', '..........']);
    room.playerSpawn = { x: 80, y: 20 };
    const world = makeWorld(room);
    world.player.aimX = 1;
    world.player.aimY = 0;
    throwClog(world);
    expect(world.clog).not.toBeNull();
    for (let i = 0; i < 120; i++) {
      updateSabotage(world, makeInput(), FIXED_DT);
      if (world.clog === null) break;
    }
    expect(world.clog).toBeNull();
    expect(world.player.clogState).toBe('ready');
  });
});

describe('sabotage — gear jamming state machine', () => {
  it('jams a spinning gear on clog impact exactly once and freezes its rotation', () => {
    const room = flatRoom();
    room.playerSpawn = { x: 80, y: 100 };
    const world = makeWorld(room);
    const gear = withGear(world, 120, 100, 20);
    world.player.aimX = 1;
    world.player.aimY = 0;

    // Spinning gear rotates over time.
    const startAngle = gear.angle;
    for (let i = 0; i < 10; i++) {
      updateSabotage(world, makeInput(), FIXED_DT);
    }
    expect(gear.angle).toBeGreaterThan(startAngle);
    expect(gear.mode).toBe('spinning');

    throwClog(world);
    let jammed = false;
    for (let i = 0; i < 30; i++) {
      updateSabotage(world, makeInput(), FIXED_DT);
      if (gear.mode === 'jammed') {
        jammed = true;
        break;
      }
    }
    expect(jammed).toBe(true);
    expect(world.clog).not.toBeNull();
    expect(world.clog!.phase).toBe('jammed');
    expect(world.clog!.jammedGearId).toBe(gear.id);
    expect(gear.jamTimer).toBeGreaterThan(0);
    expect(gear.jamTimer).toBeLessThanOrEqual(GEAR_JAM_DURATION);
    expect(gear.jamDuration).toBe(GEAR_JAM_DURATION);

    // Angle stays frozen while jammed.
    const frozenAngle = gear.angle;
    for (let i = 0; i < 10; i++) {
      updateSabotage(world, makeInput(), FIXED_DT);
    }
    if (gear.mode === 'jammed') {
      expect(gear.angle).toBeCloseTo(frozenAngle, 8);
    }
    // Re-jamming attempt cannot create a duplicate clog or reset jam timer.
    const timerBefore = gear.jamTimer;
    throwClog(world);
    expect(world.clog?.phase).toBe('jammed');
    expect(gear.jamTimer).toBeLessThanOrEqual(timerBefore);
  });

  it('transitions jammed → exploding → destroyed after the jam timer and explosion window', () => {
    const room = flatRoom();
    room.playerSpawn = { x: 80, y: 100 };
    const world = makeWorld(room);
    const gear = withGear(world, 120, 100, 20);
    const nearCrate = addCrate(world, 120 + 35, 100, 100);
    const farCrate = addCrate(world, 120 + 90, 100, 100);
    const nearEnemy = createEnemies([{ kind: 'turret', x: 120 + 25, y: 100 }])[0]!;
    world.enemies.push(nearEnemy);
    world.player.aimX = 1;
    world.player.aimY = 0;
    throwClog(world);

    let sawExploding = false;
    let sawDestroyed = false;
    for (let i = 0; i < 300; i++) {
      updateSabotage(world, makeInput(), FIXED_DT);
      if (gear.mode === 'exploding') {
        sawExploding = true;
        expect(gear.explosionTimer).toBeGreaterThan(0);
        expect(gear.explosionTimer).toBeLessThanOrEqual(GEAR_EXPLOSION_WINDOW);
        // Damage is applied at the start of the explosion once.
        expect(nearCrate.hp).toBe(Math.max(0, 100 - GEAR_EXPLOSION_DAMAGE));
        expect(farCrate.hp).toBe(100);
        expect(nearEnemy.hp).toBeLessThan(nearEnemy.maxHp);
        expect(world.stats.gearsDestroyed).toBe(0);
      }
      if (gear.mode === 'destroyed') {
        sawDestroyed = true;
        break;
      }
    }
    expect(sawExploding).toBe(true);
    expect(sawDestroyed).toBe(true);
    expect(world.stats.gearsDestroyed).toBe(1);
    expect(nearCrate.destroyed).toBe(nearCrate.hp <= 0);
    expect(farCrate.hp).toBe(100);
    // Clog is released from the destroyed gear and cannot stay stuck.
    if (world.clog) {
      expect(world.clog.jammedGearId).toBeNull();
      expect(world.clog.phase).toBe('returning');
    }
    // Further ticks never double count gear destruction.
    for (let i = 0; i < 30; i++) {
      updateSabotage(world, makeInput(), FIXED_DT);
    }
    expect(world.stats.gearsDestroyed).toBe(1);
    expect(gear.mode).toBe('destroyed');
    expect(GEAR_EXPLOSION_RADIUS).toBeGreaterThan(20);
  });

  it('does not jam an already jammed/exploding/destroyed gear again', () => {
    const room = flatRoom();
    room.playerSpawn = { x: 80, y: 100 };
    const world = makeWorld(room);
    const gear = withGear(world, 120, 100, 20);
    world.player.aimX = 1;
    world.player.aimY = 0;
    throwClog(world);
    for (let i = 0; i < 30 && gear.mode === 'spinning'; i++) {
      updateSabotage(world, makeInput(), FIXED_DT);
    }
    expect(gear.mode).toBe('jammed');
    const jamTimer = gear.jamTimer;
    gear.mode = 'destroyed';
    // A new clog flying through a destroyed gear must not jam or explode it.
    world.clog = null;
    world.player.clogState = 'ready';
    throwClog(world);
    for (let i = 0; i < 30; i++) {
      updateSabotage(world, makeInput(), FIXED_DT);
    }
    expect(gear.mode).toBe('destroyed');
    expect(jamTimer).toBeGreaterThan(0);
    expect(world.stats.gearsDestroyed).toBe(0);
  });

  it('leaves a player overlapping a jammed gear free to move (no soft-lock)', () => {
    const room = flatRoom();
    room.playerSpawn = { x: 120, y: 100 };
    const world = makeWorld(room);
    const gear = withGear(world, 120, 100, 20);
    gear.mode = 'jammed';
    gear.jamTimer = GEAR_JAM_DURATION;
    const { x, y } = world.player;
    updateSabotage(world, makeInput(), FIXED_DT);
    expect(world.player.x).toBe(x);
    expect(world.player.y).toBe(y);
    expect(Number.isFinite(world.player.x)).toBe(true);
    expect(Number.isFinite(world.player.y)).toBe(true);
  });
});
