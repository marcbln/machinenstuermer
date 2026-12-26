import { describe, expect, it } from 'vitest';
import {
  FIXED_DT,
  PHASE0_SEED,
  PLAYER_HEIGHT,
  PLAYER_MAX_HEALTH,
  PLAYER_RESPAWN_DELAY,
} from '../../src/core/constants';
import { createRng } from '../../src/core/rng';
import {
  CHECKPOINT_TUNING,
  CROUCH_HEIGHT,
  CROUCH_SPEED,
  RECEIPT_TUNING,
} from '../../src/data/tuning';
import { PILE_DRIVER, PROJECTILE_POOL_CAPACITY } from '../../src/data/weapons';
import { damageCrate, damagePlayer } from '../../src/sim/damage';
import { aabbOverlapsSolid } from '../../src/sim/physics';
import {
  computeDowntimeCreated,
  computeEstimatedDamageEur,
  rankForDowntime,
} from '../../src/sim/receipt';
import { createWorld, resetWorld, step } from '../../src/sim/step';
import type { InputSnapshot, WorldState } from '../../src/sim/types';
import { makeInput, stateHash } from './worldUtils';

function assertPlayerValid(world: WorldState): void {
  const p = world.player;
  expect(Number.isFinite(p.x)).toBe(true);
  expect(Number.isFinite(p.y)).toBe(true);
  expect(Number.isFinite(p.vx)).toBe(true);
  expect(Number.isFinite(p.vy)).toBe(true);
  expect(
    aabbOverlapsSolid(
      world.tileMap,
      p.x,
      p.y,
      p.width,
      p.height,
    ),
  ).toBe(false);
}

function findAnchorIndex(world: WorldState, x: number, y: number, tol = 8): number {
  return world.tileMap.grappleAnchors.findIndex(
    (a) => Math.abs(a.x - x) <= tol && Math.abs(a.y - y) <= tol,
  );
}

describe('step — initial world and fixed timestep', () => {
  it('createWorld builds the deterministic Phase 0 room state', () => {
    const world = createWorld(PHASE0_SEED);
    const again = createWorld(PHASE0_SEED);
    expect(stateHash(world)).toBe(stateHash(again));
    expect(world.tick).toBe(0);
    expect(world.time).toBe(0);
    expect(world.roomId).toBe('room0');
    expect(world.phase).toBe('playing');
    expect(world.rng.state).toBe(createRng(PHASE0_SEED).state);
    expect(world.player.x).toBe(world.tileMap.playerSpawn.x);
    expect(world.player.y).toBe(world.tileMap.playerSpawn.y);
    expect(world.player.alive).toBe(true);
    expect(world.player.health).toBe(PLAYER_MAX_HEALTH);
    expect(world.player.grapple.phase).toBe('idle');
    expect(world.player.grapple.anchorIndex).toBeNull();
    expect(world.player.grapple.targetEnemyId).toBeNull();
    expect(world.enemies.length).toBe(world.tileMap.enemyDefs.length);
    expect(world.gears.length).toBe(world.tileMap.gearDefs.length);
    expect(world.crates.length).toBe(world.tileMap.crateDefs.length);
    expect(world.conveyors.length).toBe(world.tileMap.conveyorDefs.length);
    expect(world.gears.every((g) => g.mode === 'spinning')).toBe(true);
    expect(world.enemies.every((e) => e.mode === 'active')).toBe(true);
    expect(world.projectiles.length).toBe(PROJECTILE_POOL_CAPACITY);
    expect(world.projectiles.every((p) => !p.active)).toBe(true);
    expect(world.clog).toBeNull();
    expect(world.checkpoint.punched).toBe(false);
    expect(world.checkpoint.punchedAtTick).toBeNull();
    expect(world.receipt).toBeNull();
    for (const value of Object.values(world.stats)) {
      expect(value).toBe(0);
    }
    assertPlayerValid(world);
  });

  it('advances by exactly one FIXED_DT tick per step regardless of passed dt', () => {
    const world = createWorld(PHASE0_SEED);
    const input = makeInput();
    step(world, input, FIXED_DT);
    expect(world.tick).toBe(1);
    expect(world.time).toBeCloseTo(FIXED_DT, 10);
    expect(world.stats.ticksTotal).toBe(1);
    expect(world.stats.ticksAlive).toBe(1);

    step(world, input, 0.5);
    expect(world.tick).toBe(2);
    expect(world.time).toBeCloseTo(2 * FIXED_DT, 10);
    expect(world.stats.ticksTotal).toBe(2);
    expect(world.stats.ticksAlive).toBe(2);
  });

  it('decrements timers by fixed dt and keeps crate hitFlash timers deterministic', () => {
    const world = createWorld(PHASE0_SEED);
    world.player.invulnTimer = 0.5;
    world.player.fireCooldown = 0.5;
    const crate = world.crates[0]!;
    damageCrate(world, crate, 1);
    expect(crate.hitFlash).toBeGreaterThan(0);
    const flashBefore = crate.hitFlash;
    step(world, makeInput(), FIXED_DT);
    expect(world.player.invulnTimer).toBeCloseTo(0.5 - FIXED_DT, 6);
    expect(world.player.fireCooldown).toBeCloseTo(0.5 - FIXED_DT, 6);
    expect(crate.hitFlash).toBeLessThan(flashBefore);
    for (let i = 0; i < 30; i++) step(world, makeInput(), FIXED_DT);
    expect(crate.hitFlash).toBe(0);
  });
});

describe('step — scripted movement, shooting and recoil surfing', () => {
  it('runs, jumps, lands, and fires the Pile-Driver through the fixed step', () => {
    const world = createWorld(PHASE0_SEED);
    const startX = world.player.x;
    for (let i = 0; i < 30; i++) {
      step(world, makeInput({ moveX: 1 }), FIXED_DT);
      assertPlayerValid(world);
    }
    expect(world.player.x).toBeGreaterThan(startX);

    // Jump.
    step(world, makeInput({ jump: true, jumpPressed: true }), FIXED_DT);
    expect(world.player.vy).toBeLessThan(0);
    expect(world.player.grounded).toBe(false);
    let landed = false;
    for (let i = 0; i < 90; i++) {
      step(world, makeInput(), FIXED_DT);
      assertPlayerValid(world);
      if (world.player.grounded) {
        landed = true;
        break;
      }
    }
    expect(landed).toBe(true);

    // Fire a blast.
    step(world, makeInput({ fire: true }), FIXED_DT);
    expect(world.stats.shotsFired).toBe(1);
    const activePellets = world.projectiles.filter((p) => p.active);
    expect(activePellets.length).toBe(PILE_DRIVER.pellets);
    for (const p of activePellets) {
      expect(p.owner).toBe('player');
      expect(p.kind).toBe('pellet');
    }
    // Pellets clean up after their lifetime.
    for (let i = 0; i < 40; i++) step(world, makeInput(), FIXED_DT);
    expect(world.projectiles.filter((p) => p.active).length).toBe(0);
  });

  it('recoil-surfs upward by firing the Pile-Driver downward after leaving the ground', () => {
    const world = createWorld(PHASE0_SEED);
    // Settle onto the spawn floor first so the jump is executable.
    for (let i = 0; i < 2; i++) {
      step(world, makeInput(), FIXED_DT);
    }
    expect(world.player.grounded).toBe(true);
    const startY = world.player.y;
    let minY = startY;
    for (let i = 0; i < 80; i++) {
      step(
        world,
        makeInput({
          fire: true,
          aimX: 0,
          aimY: 1,
          jump: i === 0,
          jumpPressed: i === 0,
        }),
        FIXED_DT,
      );
      assertPlayerValid(world);
      minY = Math.min(minY, world.player.y);
    }
    expect(world.stats.shotsFired).toBeGreaterThanOrEqual(2);
    expect(minY).toBeLessThan(startY - 100);
  });

  it('crouches, suppresses dash, crawls slowly, jumps out of crouch, and resets cleanly', () => {
    const world = createWorld(PHASE0_SEED);
    for (let i = 0; i < 2; i++) {
      step(world, makeInput(), FIXED_DT);
    }
    const p = world.player;
    expect(p.grounded).toBe(true);
    const feetY = p.y + p.height / 2;

    step(
      world,
      makeInput({
        moveY: 1,
        dash: true,
        dashPressed: true,
      }),
      FIXED_DT,
    );
    expect(p.crouched).toBe(true);
    expect(p.height).toBe(CROUCH_HEIGHT);
    expect(p.y + p.height / 2).toBeCloseTo(feetY, 5);
    expect(p.vx).toBe(0);
    expect(p.dashTimer).toBe(0);
    expect(p.grounded).toBe(true);

    // Crawl slowly right while holding down; speed bounded by CROUCH_SPEED.
    const crawlStart = p.x;
    for (let i = 0; i < 20; i++) {
      step(world, makeInput({ moveY: 1, moveX: 1 }), FIXED_DT);
      assertPlayerValid(world);
      expect(p.crouched).toBe(true);
      expect(p.height).toBe(CROUCH_HEIGHT);
      expect(p.vx).toBeGreaterThanOrEqual(-1e-6);
      expect(p.vx).toBeLessThanOrEqual(CROUCH_SPEED + 1e-6);
      expect(p.y + p.height / 2).toBeCloseTo(feetY, 5);
    }
    expect(p.x).toBeGreaterThan(crawlStart);
    expect(p.vx).toBeCloseTo(CROUCH_SPEED, 2);
    expect(p.aimX).toBe(1);
    expect(p.aimY).toBe(0);

    // Jump out of crouch while still holding down.
    step(
      world,
      makeInput({
        moveY: 1,
        moveX: 1,
        jump: true,
        jumpPressed: true,
      }),
      FIXED_DT,
    );
    expect(p.crouched).toBe(false);
    expect(p.height).toBe(PLAYER_HEIGHT);
    expect(p.vy).toBeLessThan(0);
    expect(p.grounded).toBe(false);

    // Land while holding down -> re-crouch on the floor.
    for (let i = 0; i < 90 && !p.grounded; i++) {
      step(world, makeInput({ moveY: 1 }), FIXED_DT);
      assertPlayerValid(world);
    }
    expect(p.grounded).toBe(true);
    step(world, makeInput({ moveY: 1 }), FIXED_DT);
    expect(p.crouched).toBe(true);
    expect(p.height).toBe(CROUCH_HEIGHT);

    // Release down -> stand; re-crouch and reset clears crouched.
    step(world, makeInput(), FIXED_DT);
    expect(p.crouched).toBe(false);
    expect(p.height).toBe(PLAYER_HEIGHT);
    step(world, makeInput({ moveY: 1 }), FIXED_DT);
    expect(p.crouched).toBe(true);
    resetWorld(world, PHASE0_SEED);
    expect(world.player.crouched).toBe(false);
    expect(world.player.height).toBe(PLAYER_HEIGHT);
  });

  it('dash-deflects an enemy bolt in the integrated step loop', () => {
    const world = createWorld(PHASE0_SEED);
    // Place the player and a turret close together for a deterministic bolt.
    const turret = world.enemies.find((e) => e.kind === 'turret')!;
    world.player.x = turret.x - 40;
    world.player.y = 256 - PLAYER_HEIGHT / 2;
    world.player.vx = 0;
    world.player.vy = 0;
    const startHealth = world.player.health;
    let sawBolt = false;
    let deflected = false;
    // Tick until a bolt is active near the player.
    for (let i = 0; i < 140; i++) {
      const bolts = world.projectiles.filter(
        (p) => p.active && p.owner === 'enemy',
      );
      if (bolts.length > 0) sawBolt = true;
      const near = bolts.some(
        (p) => Math.hypot(p.x - world.player.x, p.y - world.player.y) < 30,
      );
      if (near) {
        step(
          world,
          makeInput({
            dash: true,
            dashPressed: true,
            aimX: 1,
            aimY: 0,
          }),
          FIXED_DT,
        );
      } else {
        step(world, makeInput(), FIXED_DT);
      }
      if (
        world.projectiles.some(
          (p) => p.active && p.owner === 'enemy' && p.deflected,
        )
      ) {
        deflected = true;
        break;
      }
      if (world.player.health < startHealth) break;
    }
    expect(sawBolt).toBe(true);
    expect(deflected).toBe(true);
    expect(world.player.health).toBe(startHealth);
  });
});

describe('step — grapple, yank, clog and gear jam integration', () => {
  it('attaches to a room anchor across the gap and releases cleanly', () => {
    const world = createWorld(PHASE0_SEED);
    world.player.x = 360;
    world.player.y = 213;
    world.player.vx = 0;
    world.player.vy = 0;
    world.player.grounded = false;
    const expectedIndex = findAnchorIndex(world, 400, 174);
    expect(expectedIndex).toBeGreaterThanOrEqual(0);

    step(
      world,
      makeInput({
        aimX: 1,
        aimY: -1,
        grapple: true,
        grapplePressed: true,
      }),
      FIXED_DT,
    );
    for (let i = 0; i < 30 && world.player.grapple.phase !== 'attached'; i++) {
      step(world, makeInput({ grapple: true }), FIXED_DT);
    }
    const g = world.player.grapple;
    expect(g.phase).toBe('attached');
    expect(g.anchorIndex).toBe(expectedIndex);
    expect(g.targetEnemyId).toBeNull();

    step(world, makeInput({ grapple: false }), FIXED_DT);
    expect(g.phase).toBe('retracting');
    expect(g.anchorIndex).toBeNull();
    for (let i = 0; i < 90; i++) {
      step(world, makeInput({ grapple: false }), FIXED_DT);
    }
    expect(g.phase).toBe('idle');
    expect(g.anchorIndex).toBeNull();
    expect(g.targetEnemyId).toBeNull();
    assertPlayerValid(world);
  });

  it('yanks the room light target, damages it and counts the tally once', () => {
    const world = createWorld(PHASE0_SEED);
    const drone = world.enemies.find((e) => e.kind === 'drone')!;
    expect(drone.yankable).toBe(true);
    world.player.x = 352;
    world.player.y = 213;
    world.player.vx = 0;
    world.player.vy = 0;
    world.player.grounded = false;
    const startHp = drone.hp;
    const startDroneY = drone.y;
    const yankIndex = world.enemies.indexOf(drone);

    step(
      world,
      makeInput({
        aimX: 0,
        aimY: -1,
        grapple: true,
        grapplePressed: true,
      }),
      FIXED_DT,
    );
    for (let i = 0; i < 90; i++) {
      step(world, makeInput({ grapple: true }), FIXED_DT);
    }
    const dr = world.enemies[yankIndex]!;
    expect(dr.hp).toBeLessThan(startHp);
    expect(dr.y).toBeGreaterThan(startDroneY);
    expect(world.stats.yankedTargets).toBe(1);
    expect(world.player.grapple.targetEnemyId).toBeNull();
    expect(world.player.grapple.anchorIndex).toBeNull();
    expect(world.player.grapple.phase).not.toBe('yanking');
  });

  it('throws the Iron Clog into the room gear, jams it and chain-explodes it', () => {
    const world = createWorld(PHASE0_SEED);
    const gear = world.gears[0]!;
    world.player.x = gear.x;
    world.player.y = 213;
    world.player.vx = 0;
    world.player.vy = 0;
    world.player.grounded = false;

    step(
      world,
      makeInput({
        aimX: 0,
        aimY: -1,
        clog: true,
        clogPressed: true,
      }),
      FIXED_DT,
    );
    let sawJammed = false;
    let sawExploding = false;
    let sawDestroyed = false;
    for (let i = 0; i < 180; i++) {
      step(world, makeInput(), FIXED_DT);
      if (gear.mode === 'jammed') sawJammed = true;
      if (gear.mode === 'exploding') sawExploding = true;
      if (gear.mode === 'destroyed') {
        sawDestroyed = true;
        break;
      }
    }
    expect(sawJammed).toBe(true);
    expect(sawExploding).toBe(true);
    expect(sawDestroyed).toBe(true);
    expect(world.stats.gearsDestroyed).toBe(1);
    // Only one clog exists at most, and the player is never left disarmed mid-flight.
    expect(world.clog === null || world.clog.phase === 'returning' || world.clog.phase === 'flying').toBe(
      true,
    );
  });
});

describe('step — checkpoint, receipt, death/respawn, reset', () => {
  it('never auto-punches while running past the clock from spawn (conveyor path)', () => {
    const world = createWorld(PHASE0_SEED);
    let minDist = Infinity;
    for (let tick = 0; tick < 180; tick++) {
      // Exercise both explicit false and an absent optional interact latch.
      const input =
        tick % 2 === 0
          ? makeInput({ moveX: 1 })
          : { ...makeInput({ moveX: 1 }), interactPressed: undefined };
      step(world, input, FIXED_DT);
      minDist = Math.min(
        minDist,
        Math.hypot(
          world.player.x - world.checkpoint.x,
          world.player.y - world.checkpoint.y,
        ),
      );
      expect(world.phase).toBe('playing');
      expect(world.checkpoint.punched).toBe(false);
      expect(world.checkpoint.punchedAtTick).toBeNull();
      expect(world.receipt).toBeNull();
    }
    // The run really did pass within interaction range; only the missing
    // interact press prevented a punch.
    expect(minDist).toBeLessThanOrEqual(CHECKPOINT_TUNING.interactRadius);
  });

  it('proximity alone never punches, even standing inside the radius', () => {
    const world = createWorld(PHASE0_SEED);
    world.player.x = world.checkpoint.x;
    world.player.y = world.checkpoint.y - 1;
    world.player.vx = 0;
    world.player.vy = 0;
    for (let tick = 0; tick < 90; tick++) {
      const input =
        tick % 2 === 0
          ? makeInput({ interactPressed: false })
          : { ...makeInput(), interactPressed: undefined };
      step(world, input, FIXED_DT);
      expect(world.phase).toBe('playing');
      expect(world.checkpoint.punched).toBe(false);
      expect(world.checkpoint.punchedAtTick).toBeNull();
      expect(world.receipt).toBeNull();
    }
  });

  it('interactPressed outside the checkpoint radius does nothing', () => {
    const world = createWorld(PHASE0_SEED);
    expect(
      Math.hypot(
        world.player.x - world.checkpoint.x,
        world.player.y - world.checkpoint.y,
      ),
    ).toBeGreaterThan(CHECKPOINT_TUNING.interactRadius);
    for (let i = 0; i < 10; i++) {
      step(world, makeInput({ interactPressed: true }), FIXED_DT);
      expect(world.checkpoint.punched).toBe(false);
      expect(world.phase).toBe('playing');
      expect(world.receipt).toBeNull();
    }
  });

  it('punches the checkpoint only on interactPressed within reach and captures a consistent receipt', () => {
    const world = createWorld(PHASE0_SEED);
    // Non-zero tallies prove the receipt reconciles with RunStats.
    world.stats.cratesDestroyed = 2;
    world.stats.turretsDestroyed = 1;
    world.stats.gearsDestroyed = 1;
    world.stats.yankedTargets = 1;
    world.stats.deaths = 1;
    world.player.x = world.checkpoint.x;
    world.player.y = world.checkpoint.y - 1;
    world.player.vx = 0;
    world.player.vy = 0;

    step(world, makeInput({ interactPressed: false }), FIXED_DT);
    expect(world.checkpoint.punched).toBe(false);
    expect(world.phase).toBe('playing');
    expect(world.receipt).toBeNull();

    step(world, makeInput({ interactPressed: true }), FIXED_DT);
    expect(world.checkpoint.punched).toBe(true);
    expect(world.checkpoint.punchedAtTick).toBe(2);
    expect(world.checkpoint.lastPunchTick).toBe(2);
    expect(world.phase).toBe('receipt');
    expect(world.receipt).not.toBeNull();
    const r = world.receipt!;
    expect(r.roomId).toBe('room0');
    expect(r.tick).toBe(2);
    expect(r.uptimePct).toBeGreaterThanOrEqual(0);
    expect(r.uptimePct).toBeLessThanOrEqual(100);
    expect(r.cratesDestroyed).toBe(world.stats.cratesDestroyed);
    expect(r.turretsDestroyed).toBe(world.stats.turretsDestroyed);
    expect(r.gearsDestroyed).toBe(world.stats.gearsDestroyed);
    expect(r.yankedTargets).toBe(world.stats.yankedTargets);
    expect(r.deaths).toBe(world.stats.deaths);
    expect(r.downtimeCreated).toBe(computeDowntimeCreated(world.stats));
    expect(r.estimatedDamageEur).toBe(computeEstimatedDamageEur(world.stats));
    expect(r.downtimeCreated).toBe(
      2 * RECEIPT_TUNING.crateDowntime +
        RECEIPT_TUNING.turretDowntime +
        RECEIPT_TUNING.gearDowntime +
        RECEIPT_TUNING.yankedDowntime +
        RECEIPT_TUNING.deathDowntime,
    );
    expect(r.estimatedDamageEur).toBe(
      2 * RECEIPT_TUNING.crateEur +
        RECEIPT_TUNING.turretEur +
        RECEIPT_TUNING.gearEur +
        RECEIPT_TUNING.yankedEur,
    );
    expect(r.rank).toBe(rankForDowntime(r.downtimeCreated));

    // Cooldown blocks re-punch even if interact is pressed on the next tick.
    step(world, makeInput({ interactPressed: true }), FIXED_DT);
    expect(world.checkpoint.punchedAtTick).toBe(2);
    expect(world.receipt!.tick).toBe(2);

    // Proximity alone after cooldown still does nothing.
    const waitTicks = CHECKPOINT_TUNING.repunchCooldownTicks + 2;
    for (let i = 0; i < waitTicks; i++) {
      step(world, makeInput(), FIXED_DT);
    }
    expect(world.checkpoint.punchedAtTick).toBe(2);

    // After cooldown, a fresh interact press re-punches with a fresh snapshot.
    step(world, makeInput({ interactPressed: true }), FIXED_DT);
    expect(world.checkpoint.punchedAtTick).toBeGreaterThan(2);
    expect(world.receipt!.tick).toBe(world.checkpoint.punchedAtTick);
  });

  it('respawns at the checkpoint after death with no duplicated entities', () => {
    const world = createWorld(PHASE0_SEED);
    world.player.x = 220;
    world.player.y = 245;
    const counts = {
      enemies: world.enemies.length,
      gears: world.gears.length,
      crates: world.crates.length,
      conveyors: world.conveyors.length,
      projectiles: world.projectiles.length,
    };
    const killed = damagePlayer(world, 99999);
    expect(killed).toBe(true);
    expect(world.player.alive).toBe(false);
    expect(world.stats.deaths).toBe(1);

    const waitTicks = Math.ceil(PLAYER_RESPAWN_DELAY / FIXED_DT) + 3;
    for (let i = 0; i < waitTicks; i++) {
      step(world, makeInput(), FIXED_DT);
    }
    const p = world.player;
    expect(p.alive).toBe(true);
    expect(p.health).toBe(PLAYER_MAX_HEALTH);
    expect(p.x).toBeCloseTo(world.checkpoint.spawnX, 5);
    expect(p.y).toBeCloseTo(world.checkpoint.spawnY, 5);
    expect(p.grapple.phase).toBe('idle');
    expect(p.grapple.anchorIndex).toBeNull();
    expect(p.grapple.targetEnemyId).toBeNull();
    expect(world.stats.deaths).toBe(1);
    expect(world.enemies.length).toBe(counts.enemies);
    expect(world.gears.length).toBe(counts.gears);
    expect(world.crates.length).toBe(counts.crates);
    expect(world.conveyors.length).toBe(counts.conveyors);
    expect(world.projectiles.length).toBe(counts.projectiles);
    assertPlayerValid(world);

    // Controllable after respawn.
    const x0 = p.x;
    for (let i = 0; i < 15; i++) {
      step(world, makeInput({ moveX: 1 }), FIXED_DT);
    }
    expect(world.player.x).toBeGreaterThan(x0);
  });

  it('resetWorld restores the pristine deterministic room state in place', () => {
    const world = createWorld(PHASE0_SEED);
    const pristine = stateHash(world);
    const identity = world;
    // Mutate gameplay.
    for (let i = 0; i < 120; i++) {
      step(
        world,
        makeInput({
          moveX: 1,
          fire: i % 20 === 0,
          jump: i === 10,
          jumpPressed: i === 10,
        }),
        FIXED_DT,
      );
    }
    damagePlayer(world, 50);
    expect(stateHash(world)).not.toBe(pristine);

    const returned = resetWorld(world, PHASE0_SEED);
    expect(returned).toBe(identity);
    expect(stateHash(world)).toBe(pristine);
    expect(world.tick).toBe(0);
    expect(world.receipt).toBeNull();
    expect(world.phase).toBe('playing');
    expect(world.checkpoint.punched).toBe(false);
    expect(world.player.alive).toBe(true);
    expect(world.projectiles.every((p) => !p.active)).toBe(true);
    // Idempotent.
    resetWorld(world, PHASE0_SEED);
    expect(stateHash(world)).toBe(pristine);
  });
});

describe('step — deterministic replay, fixed timers, no leaks or soft-locks', () => {
  function scriptedInput(tick: number): InputSnapshot {
    const aimCycle = Math.floor(tick / 30) % 8;
    const dirs: Array<[number, number]> = [
      [1, 0],
      [1, 1],
      [0, 1],
      [-1, 1],
      [-1, 0],
      [-1, -1],
      [0, -1],
      [1, -1],
    ];
    const [ax, ay] = dirs[aimCycle]!;
    const phase = tick % 60;
    return makeInput({
      moveX: phase < 25 ? 1 : phase < 40 ? -1 : 0,
      aimX: ax,
      aimY: ay,
      fire: phase < 15,
      jump: phase === 30,
      jumpPressed: phase === 30,
      dash: phase === 45,
      dashPressed: phase === 45,
      clog: tick % 150 === 20,
      clogPressed: tick % 150 === 20,
      grapple: tick % 100 >= 60 && tick % 100 < 80,
      grapplePressed: tick % 100 === 60,
    });
  }

  it('produces identical state hashes for same seed + same input script', () => {
    const a = createWorld(PHASE0_SEED);
    const b = createWorld(PHASE0_SEED);
    for (let tick = 0; tick < 240; tick++) {
      const input = scriptedInput(tick);
      step(a, input, FIXED_DT);
      step(b, input, FIXED_DT);
      if (tick % 60 === 0 || tick === 239) {
        expect(stateHash(a)).toBe(stateHash(b));
      }
    }
    expect(a.stats.ticksTotal).toBe(240);
    expect(a.stats.ticksTotal).toBe(b.stats.ticksTotal);
    expect(a.rng.state).toBe(b.rng.state);
    assertPlayerValid(a);

    // Different seed diverges deterministically in rng state.
    const c = createWorld((PHASE0_SEED + 1) >>> 0);
    for (let tick = 0; tick < 240; tick++) {
      step(c, scriptedInput(tick), FIXED_DT);
    }
    expect(stateHash(c)).not.toBe(stateHash(a));
  });

  it('runs a long scripted session without entity leaks, NaNs or soft-locks', () => {
    const world = createWorld(PHASE0_SEED);
    const enemyCount = world.enemies.length;
    const gearCount = world.gears.length;
    const crateCount = world.crates.length;
    const conveyorCount = world.conveyors.length;
    const poolCount = world.projectiles.length;

    for (let tick = 0; tick < 900; tick++) {
      step(world, scriptedInput(tick), FIXED_DT);
      if (tick % 10 === 0) assertPlayerValid(world);
      expect(world.enemies.length).toBe(enemyCount);
      expect(world.gears.length).toBe(gearCount);
      expect(world.crates.length).toBe(crateCount);
      expect(world.conveyors.length).toBe(conveyorCount);
      expect(world.projectiles.length).toBe(poolCount);
      expect(world.projectiles.length).toBeLessThanOrEqual(PROJECTILE_POOL_CAPACITY);
      if (world.clog) {
        expect(Number.isFinite(world.clog.x)).toBe(true);
        expect(Number.isFinite(world.clog.y)).toBe(true);
      }
      expect(Number.isFinite(world.player.x)).toBe(true);
      expect(Number.isFinite(world.player.y)).toBe(true);
      expect(world.player.health).toBeGreaterThanOrEqual(0);
      expect(world.player.health).toBeLessThanOrEqual(PLAYER_MAX_HEALTH);
    }
    // Idle tail: projectiles expire, no entity growth, player stays valid.
    for (let i = 0; i < 120; i++) {
      step(world, makeInput(), FIXED_DT);
      assertPlayerValid(world);
    }
    expect(world.projectiles.length).toBe(poolCount);
    expect(world.enemies.length).toBe(enemyCount);
    expect(world.gears.length).toBe(gearCount);
    expect(world.crates.length).toBe(crateCount);
    expect(world.conveyors.length).toBe(conveyorCount);
    expect(world.projectiles.filter((p) => p.active).length).toBeLessThanOrEqual(
      poolCount,
    );
    expect(world.stats.deaths).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(world.player.x)).toBe(true);
  });
});
