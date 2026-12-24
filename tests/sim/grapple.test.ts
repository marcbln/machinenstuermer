import { describe, expect, it } from 'vitest';
import {
  FIXED_DT,
  GRAPPLE_RANGE,
  GRAPPLE_YANK_DAMAGE,
} from '../../src/core/constants';
import { createEnemies } from '../../src/sim/enemies';
import { updateGrapple } from '../../src/sim/grapple';
import { aabbOverlapsSolid } from '../../src/sim/physics';
import { updatePlayer } from '../../src/sim/player';
import type { WorldState } from '../../src/sim/types';
import { flatRoom, parseTileMap } from './mapUtils';
import { makeInput, makeWorld } from './worldUtils';

function openWorld(playerX = 240, playerY = 136): WorldState {
  const room = flatRoom();
  room.playerSpawn = { x: playerX, y: playerY };
  const world = makeWorld(room);
  world.player.x = playerX;
  world.player.y = playerY;
  world.player.grounded = false;
  return world;
}

function fireGrapple(world: WorldState, dirX: number, dirY: number) {
  world.player.aimX = dirX;
  world.player.aimY = dirY;
  return updateGrapple(
    world,
    makeInput({ grapple: true, grapplePressed: true }),
    FIXED_DT,
  );
}

function holdGrapple(world: WorldState) {
  updateGrapple(world, makeInput({ grapple: true }), FIXED_DT);
}

describe('grapple — 8-way probe and attach', () => {
  const dirs: Array<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [Math.SQRT1_2, Math.SQRT1_2],
    [-Math.SQRT1_2, Math.SQRT1_2],
    [Math.SQRT1_2, -Math.SQRT1_2],
    [-Math.SQRT1_2, -Math.SQRT1_2],
  ];

  for (const [dx, dy] of dirs) {
    it(`attaches to an anchor along (${dx.toFixed(2)}, ${dy.toFixed(2)})`, () => {
      const world = openWorld(240, 136);
      const ax = 240 + dx * 60;
      const ay = 136 + dy * 60;
      world.tileMap.grappleAnchors.push({ x: ax, y: ay });
      fireGrapple(world, dx, dy);
      expect(world.player.grapple.phase).toBe('extending');
      expect(world.player.grapple.anchorIndex).toBeNull();

      let attached = false;
      for (let i = 0; i < 60; i++) {
        holdGrapple(world);
        if (world.player.grapple.phase === 'attached') {
          attached = true;
          break;
        }
      }
      expect(attached).toBe(true);
      const g = world.player.grapple;
      expect(g.anchorIndex).toBe(0);
      expect(g.anchorX).toBeCloseTo(ax, 5);
      expect(g.anchorY).toBeCloseTo(ay, 5);
      expect(g.targetEnemyId).toBeNull();
      expect(g.length).toBeGreaterThan(0);
      expect(g.length).toBeLessThanOrEqual(GRAPPLE_RANGE + 1e-6);
    });
  }

  it('cannot attach to anchors beyond grapple range', () => {
    const world = openWorld(240, 136);
    const ax = 240 + GRAPPLE_RANGE + 40;
    world.tileMap.grappleAnchors.push({ x: ax, y: 136 });
    fireGrapple(world, 1, 0);
    for (let i = 0; i < 60; i++) {
      holdGrapple(world);
    }
    expect(world.player.grapple.phase === 'attached').toBe(false);
    expect(world.player.grapple.anchorIndex).toBeNull();
  });

  it('selects the nearest anchor along the probe ray', () => {
    const world = openWorld(240, 136);
    world.tileMap.grappleAnchors.push({ x: 340, y: 136 });
    world.tileMap.grappleAnchors.push({ x: 290, y: 136 });
    fireGrapple(world, 1, 0);
    for (let i = 0; i < 30 && world.player.grapple.phase !== 'attached'; i++) {
      holdGrapple(world);
    }
    expect(world.player.grapple.phase).toBe('attached');
    expect(world.player.grapple.anchorIndex).toBe(1);
  });
});

describe('grapple — rope constraint, swing and release', () => {
  it('constrains rope length and swings the player like a pendulum', () => {
    const world = openWorld(210, 150);
    world.tileMap.grappleAnchors.push({ x: 240, y: 100 });
    // Aim diagonally up-right toward the anchor.
    const dx = 30;
    const dy = -50;
    const len = Math.hypot(dx, dy);
    fireGrapple(world, dx / len, dy / len);
    for (let i = 0; i < 40 && world.player.grapple.phase !== 'attached'; i++) {
      holdGrapple(world);
    }
    expect(world.player.grapple.phase).toBe('attached');
    const g = world.player.grapple;
    const length = g.length;
    const startX = world.player.x;

    for (let i = 0; i < 45; i++) {
      updatePlayer(world, makeInput(), FIXED_DT);
      holdGrapple(world);
      const dist = Math.hypot(
        world.player.x - g.anchorX,
        world.player.y - g.anchorY,
      );
      expect(dist).toBeLessThanOrEqual(length + 0.01);
    }
    // Gravity swings the player toward the anchor line.
    expect(world.player.x).toBeGreaterThan(startX);
    expect(Math.abs(world.player.vx)).toBeGreaterThan(0);
    expect(Number.isFinite(world.player.x)).toBe(true);
    expect(Number.isFinite(world.player.y)).toBe(true);
  });

  it('releases cleanly with momentum preserved and clears idle ids', () => {
    const world = openWorld(210, 150);
    world.tileMap.grappleAnchors.push({ x: 240, y: 100 });
    const len = Math.hypot(30, -50);
    fireGrapple(world, 30 / len, -50 / len);
    for (let i = 0; i < 40 && world.player.grapple.phase !== 'attached'; i++) {
      holdGrapple(world);
    }
    expect(world.player.grapple.phase).toBe('attached');
    for (let i = 0; i < 15; i++) {
      updatePlayer(world, makeInput(), FIXED_DT);
      holdGrapple(world);
    }
    const vxBefore = world.player.vx;
    const vyBefore = world.player.vy;
    const xBefore = world.player.x;
    expect(Math.hypot(vxBefore, vyBefore)).toBeGreaterThan(1);

    updateGrapple(world, makeInput({ grapple: false }), FIXED_DT);
    expect(world.player.grapple.phase).toBe('retracting');
    expect(world.player.grapple.anchorIndex).toBeNull();
    expect(world.player.grapple.targetEnemyId).toBeNull();
    // Clean release: velocity untouched.
    expect(world.player.vx).toBe(vxBefore);
    expect(world.player.vy).toBe(vyBefore);

    // Player keeps travelling with the release velocity (no residual constraint).
    for (let i = 0; i < 6; i++) {
      updatePlayer(world, makeInput(), FIXED_DT);
      updateGrapple(world, makeInput({ grapple: false }), FIXED_DT);
    }
    expect(world.player.x).not.toBe(xBefore);

    for (let i = 0; i < 60; i++) {
      updateGrapple(world, makeInput(), FIXED_DT);
    }
    expect(world.player.grapple.phase).toBe('idle');
    expect(world.player.grapple.anchorIndex).toBeNull();
    expect(world.player.grapple.targetEnemyId).toBeNull();
  });
});

describe('grapple — empty space and anchor loss', () => {
  it('retracts cleanly from empty space and returns to idle without ids', () => {
    const world = openWorld(240, 136);
    fireGrapple(world, 1, 0);
    let sawExtending = world.player.grapple.phase === 'extending';
    let sawRetracting = false;
    let maxDist = 0;
    for (let i = 0; i < 120; i++) {
      holdGrapple(world);
      const g = world.player.grapple;
      if (g.phase === 'extending') sawExtending = true;
      if (g.phase === 'retracting') sawRetracting = true;
      maxDist = Math.max(
        maxDist,
        Math.hypot(g.tipX - world.player.x, g.tipY - world.player.y),
      );
      if (i > 5 && g.phase === 'idle') break;
    }
    expect(sawExtending).toBe(true);
    expect(sawRetracting).toBe(true);
    expect(maxDist).toBeGreaterThan(20);
    expect(maxDist).toBeLessThanOrEqual(GRAPPLE_RANGE + 8);
    const g = world.player.grapple;
    expect(g.phase).toBe('idle');
    expect(g.anchorIndex).toBeNull();
    expect(g.targetEnemyId).toBeNull();
    // Player is free and can move.
    const x0 = world.player.x;
    for (let i = 0; i < 15; i++) {
      updatePlayer(world, makeInput({ moveX: 1 }), FIXED_DT);
    }
    expect(world.player.x).toBeGreaterThan(x0);
  });

  it('cancels attachment when the anchor disappears or moves', () => {
    const world = openWorld(240, 136);
    world.tileMap.grappleAnchors.push({ x: 300, y: 136 });
    fireGrapple(world, 1, 0);
    for (let i = 0; i < 30 && world.player.grapple.phase !== 'attached'; i++) {
      holdGrapple(world);
    }
    expect(world.player.grapple.phase).toBe('attached');
    expect(world.player.grapple.anchorIndex).toBe(0);

    // Anchor is lost (removed).
    world.tileMap.grappleAnchors.splice(0, 1);
    updateGrapple(world, makeInput({ grapple: true }), FIXED_DT);
    expect(world.player.grapple.phase).not.toBe('attached');
    expect(world.player.grapple.anchorIndex).toBeNull();
    expect(world.player.grapple.targetEnemyId).toBeNull();

    for (let i = 0; i < 60; i++) {
      holdGrapple(world);
    }
    expect(world.player.grapple.phase).toBe('idle');
    expect(world.player.grapple.anchorIndex).toBeNull();
    expect(world.player.grapple.targetEnemyId).toBeNull();

    // Moved anchor also invalidates the stored anchor.
    const world2 = openWorld(240, 136);
    world2.tileMap.grappleAnchors.push({ x: 300, y: 136 });
    fireGrapple(world2, 1, 0);
    for (let i = 0; i < 30 && world2.player.grapple.phase !== 'attached'; i++) {
      holdGrapple(world2);
    }
    expect(world2.player.grapple.phase).toBe('attached');
    world2.tileMap.grappleAnchors[0]!.x = 340;
    updateGrapple(world2, makeInput({ grapple: true }), FIXED_DT);
    expect(world2.player.grapple.anchorIndex).toBeNull();
    expect(world2.player.grapple.phase).not.toBe('attached');
  });

  it('clears grapple state if the player dies', () => {
    const world = openWorld(240, 136);
    world.tileMap.grappleAnchors.push({ x: 300, y: 136 });
    fireGrapple(world, 1, 0);
    for (let i = 0; i < 30 && world.player.grapple.phase !== 'attached'; i++) {
      holdGrapple(world);
    }
    expect(world.player.grapple.phase).toBe('attached');
    world.player.alive = false;
    holdGrapple(world);
    expect(world.player.grapple.phase).toBe('idle');
    expect(world.player.grapple.anchorIndex).toBeNull();
    expect(world.player.grapple.targetEnemyId).toBeNull();
  });
});

describe('grapple — light target yank', () => {
  it('yanks a light target toward the player, damages it and counts the tally once', () => {
    const world = openWorld(240, 136);
    const drone = createEnemies([
      { kind: 'drone', x: 300, y: 136, yankable: true },
    ])[0]!;
    world.enemies.push(drone);
    const startX = drone.x;
    fireGrapple(world, 1, 0);

    let sawYanking = false;
    for (let i = 0; i < 30; i++) {
      holdGrapple(world);
      if (world.player.grapple.phase === 'yanking') {
        sawYanking = true;
        break;
      }
    }
    expect(sawYanking).toBe(true);
    const g = world.player.grapple;
    expect(g.targetEnemyId).toBe(drone.id);
    expect(g.anchorIndex).toBeNull();
    expect(drone.yankedBy).toBe(0);

    let completed = false;
    for (let i = 0; i < 60; i++) {
      holdGrapple(world);
      expect(
        aabbOverlapsSolid(
          world.tileMap,
          drone.x,
          drone.y,
          drone.width,
          drone.height,
        ),
      ).toBe(false);
      if (world.player.grapple.phase !== 'yanking') {
        completed = true;
        break;
      }
    }
    expect(completed).toBe(true);
    expect(drone.x).toBeLessThan(startX);
    expect(Math.hypot(drone.x - world.player.x, drone.y - world.player.y)).toBeLessThanOrEqual(30);
    expect(drone.mode).toBe('dead');
    expect(drone.hp).toBe(Math.max(0, drone.maxHp - GRAPPLE_YANK_DAMAGE));
    expect(world.stats.yankedTargets).toBe(1);
    expect(drone.yankedBy).toBeNull();
    expect(world.player.grapple.targetEnemyId).toBeNull();
    expect(world.player.grapple.anchorIndex).toBeNull();
    expect(
      aabbOverlapsSolid(
        world.tileMap,
        drone.x,
        drone.y,
        drone.width,
        drone.height,
      ),
    ).toBe(false);

    // Further ticks never double count the yank.
    for (let i = 0; i < 60; i++) {
      updateGrapple(world, makeInput({ grapple: true }), FIXED_DT);
    }
    expect(world.stats.yankedTargets).toBe(1);
    expect(world.player.grapple.anchorIndex).toBeNull();
    expect(world.player.grapple.targetEnemyId).toBeNull();
  });

  it('clamps yanked targets against solid walls and cancels a blocked pull cleanly', () => {
    const room = parseTileMap([
      '........',
      '........',
      '...#....',
      '...#....',
      '...#....',
      '........',
      '########',
    ]);
    // Wall column x 48..64, rows 2..4 (y 32..80). Floor row 6 top y = 96.
    room.playerSpawn = { x: 80, y: 80 };
    const world = makeWorld(room);
    world.player.x = 80;
    world.player.y = 80;
    world.player.vx = 0;
    world.player.vy = 0;
    const drone = createEnemies([
      { kind: 'drone', x: 32, y: 80, yankable: true },
    ])[0]!;
    world.enemies.push(drone);

    fireGrapple(world, -1, 0);
    let sawYanking = false;
    for (let i = 0; i < 30; i++) {
      holdGrapple(world);
      if (world.player.grapple.phase === 'yanking') sawYanking = true;
      expect(
        aabbOverlapsSolid(
          world.tileMap,
          drone.x,
          drone.y,
          drone.width,
          drone.height,
        ),
      ).toBe(false);
    }
    // The wall blocks the pull: target clamped on its side, never overlapping.
    expect(sawYanking).toBe(true);
    expect(drone.x + drone.width / 2).toBeLessThanOrEqual(48 + 1e-6);
    expect(
      aabbOverlapsSolid(
        world.tileMap,
        drone.x,
        drone.y,
        drone.width,
        drone.height,
      ),
    ).toBe(false);
    // Blocked yank cancels cleanly (no stuck yank state or dangling ids).
    expect(world.player.grapple.phase).not.toBe('yanking');
    expect(world.player.grapple.targetEnemyId).toBeNull();
    expect(drone.yankedBy).toBeNull();
    expect(world.stats.yankedTargets).toBe(0);
  });

  it('ignores non-yankable targets (turrets)', () => {
    const world = openWorld(240, 136);
    const turret = createEnemies([
      { kind: 'turret', x: 300, y: 136 },
    ])[0]!;
    world.enemies.push(turret);
    fireGrapple(world, 1, 0);
    for (let i = 0; i < 60; i++) {
      holdGrapple(world);
    }
    expect(world.player.grapple.phase).not.toBe('yanking');
    expect(turret.mode).not.toBe('dead');
    expect(world.stats.yankedTargets).toBe(0);
  });
});
