import { describe, expect, it } from 'vitest';
import {
  COYOTE_TIME,
  DASH_COOLDOWN,
  DASH_DURATION,
  FIXED_DT,
  JUMP_BUFFER_TIME,
  PLAYER_HEIGHT,
  PLAYER_INVULN_TIME,
  PLAYER_JUMP_CUT_SPEED,
  PLAYER_JUMP_SPEED,
  PLAYER_MAX_HEALTH,
  PLAYER_RESPAWN_DELAY,
  PLAYER_RUN_ACCEL,
  PLAYER_RUN_SPEED,
  PLAYER_WIDTH,
} from '../../src/core/constants';
import { damagePlayer } from '../../src/sim/damage';
import { aabbOverlapsSolid } from '../../src/sim/physics';
import {
  createPlayerState,
  resetPlayerState,
  updatePlayer,
} from '../../src/sim/player';
import type { TileMap, WorldState } from '../../src/sim/types';
import { flatFloorTop, flatRoom, parseTileMap } from './mapUtils';
import { makeInput, makeWorld } from './worldUtils';

const FLOOR = flatFloorTop(17);

function groundedWorld(room?: TileMap): WorldState {
  const map =
    room ??
    (() => {
      const r = flatRoom();
      r.playerSpawn = { x: 120, y: FLOOR - PLAYER_HEIGHT / 2 };
      return r;
    })();
  const world = makeWorld(map);
  for (let i = 0; i < 3; i++) {
    updatePlayer(world, makeInput(), FIXED_DT);
  }
  return world;
}

function ledgeRoom(): TileMap {
  return parseTileMap([
    '..........',
    '..........',
    '.###......',
    '..........',
    '..........',
  ]);
}
// Platform row 2: cols 1..3, x 16..64, top y = 32.
const LEDGE_TOP = 32;

describe('player — creation and reset basics', () => {
  it('creates a player with Phase 0 defaults and idle grapple', () => {
    const p = createPlayerState({ x: 10, y: 20 });
    expect(p.x).toBe(10);
    expect(p.y).toBe(20);
    expect(p.width).toBe(PLAYER_WIDTH);
    expect(p.height).toBe(PLAYER_HEIGHT);
    expect(p.health).toBe(PLAYER_MAX_HEALTH);
    expect(p.maxHealth).toBe(PLAYER_MAX_HEALTH);
    expect(p.alive).toBe(true);
    expect(p.weapon).toBe('pile_driver');
    expect(p.clogState).toBe('ready');
    expect(p.grapple.phase).toBe('idle');
    expect(p.grapple.anchorIndex).toBeNull();
    expect(p.grapple.targetEnemyId).toBeNull();
    expect(p.dashDeflectActive).toBe(false);
  });
});

describe('player — running and friction', () => {
  it('accelerates toward run speed and decelerates when input is released', () => {
    const world = groundedWorld();
    const player = world.player;
    expect(player.grounded).toBe(true);
    const startX = player.x;

    updatePlayer(world, makeInput({ moveX: 1 }), FIXED_DT);
    expect(player.vx).toBeGreaterThan(0);
    expect(player.vx).toBeLessThanOrEqual(PLAYER_RUN_ACCEL * FIXED_DT + 1e-6);
    expect(player.vx).toBeLessThan(PLAYER_RUN_SPEED);

    for (let i = 0; i < 30; i++) {
      updatePlayer(world, makeInput({ moveX: 1 }), FIXED_DT);
    }
    expect(player.vx).toBeCloseTo(PLAYER_RUN_SPEED, 1);
    expect(player.x).toBeGreaterThan(startX);

    for (let i = 0; i < 30; i++) {
      updatePlayer(world, makeInput(), FIXED_DT);
    }
    expect(Math.abs(player.vx)).toBeLessThan(1);
  });

  it('faces and aims the direction of movement when no aim input is given', () => {
    const world = groundedWorld();
    for (let i = 0; i < 5; i++) {
      updatePlayer(world, makeInput({ moveX: -1 }), FIXED_DT);
    }
    expect(world.player.facing).toBe(-1);
    expect(world.player.aimX).toBeCloseTo(-1, 5);
    expect(world.player.aimY).toBeCloseTo(0, 5);
  });
});

describe('player — jumping, variable height, coyote and buffering', () => {
  it('jumps on press with crisp upward velocity and leaves the ground', () => {
    const world = groundedWorld();
    const startY = world.player.y;
    updatePlayer(
      world,
      makeInput({ jump: true, jumpPressed: true }),
      FIXED_DT,
    );
    expect(world.player.vy).toBeLessThan(-PLAYER_JUMP_SPEED * 0.7);
    expect(world.player.y).toBeLessThan(startY);
    expect(world.player.grounded).toBe(false);
  });

  it('cuts jump velocity once when jump is released early (variable height)', () => {
    const heldWorld = groundedWorld();
    const tapWorld = groundedWorld();

    updatePlayer(
      heldWorld,
      makeInput({ jump: true, jumpPressed: true }),
      FIXED_DT,
    );
    updatePlayer(
      tapWorld,
      makeInput({ jump: true, jumpPressed: true }),
      FIXED_DT,
    );

    updatePlayer(heldWorld, makeInput({ jump: true }), FIXED_DT);
    updatePlayer(tapWorld, makeInput({ jump: false }), FIXED_DT);
    expect(tapWorld.player.vy - heldWorld.player.vy).toBeCloseTo(
      PLAYER_JUMP_CUT_SPEED,
      1,
    );

    // A second tick with jump still released must not cut again.
    const before = tapWorld.player.vy;
    updatePlayer(tapWorld, makeInput({ jump: false }), FIXED_DT);
    expect(tapWorld.player.vy).toBeGreaterThan(before); // gravity only
    expect(tapWorld.player.vy - before).toBeLessThan(PLAYER_JUMP_CUT_SPEED / 2);
  });

  it('allows a jump within coyote time after walking off a ledge', () => {
    const room = ledgeRoom();
    room.playerSpawn = { x: 56, y: LEDGE_TOP - PLAYER_HEIGHT / 2 };
    const world = makeWorld(room);
    for (let i = 0; i < 2; i++) {
      updatePlayer(world, makeInput(), FIXED_DT);
    }
    expect(world.player.grounded).toBe(true);

    // Walk off the right edge of the ledge.
    let leftGround = false;
    for (let i = 0; i < 30; i++) {
      updatePlayer(world, makeInput({ moveX: 1 }), FIXED_DT);
      if (!world.player.grounded) {
        leftGround = true;
        break;
      }
    }
    expect(leftGround).toBe(true);
    expect(world.player.grounded).toBe(false);

    // Jump within the grace window.
    updatePlayer(
      world,
      makeInput({ jump: true, jumpPressed: true }),
      FIXED_DT,
    );
    expect(world.player.vy).toBeLessThan(-PLAYER_JUMP_SPEED * 0.7);
  });

  it('does not allow a jump after coyote time expires', () => {
    const room = ledgeRoom();
    room.playerSpawn = { x: 56, y: LEDGE_TOP - PLAYER_HEIGHT / 2 };
    const world = makeWorld(room);
    for (let i = 0; i < 2; i++) {
      updatePlayer(world, makeInput(), FIXED_DT);
    }
    let leftGround = false;
    for (let i = 0; i < 30; i++) {
      updatePlayer(world, makeInput({ moveX: 1 }), FIXED_DT);
      if (!world.player.grounded) {
        leftGround = true;
        break;
      }
    }
    expect(leftGround).toBe(true);

    const expireTicks = Math.ceil(COYOTE_TIME / FIXED_DT) + 3;
    for (let i = 0; i < expireTicks; i++) {
      updatePlayer(world, makeInput(), FIXED_DT);
    }
    expect(world.player.grounded).toBe(false);
    const vyBefore = world.player.vy;
    updatePlayer(
      world,
      makeInput({ jump: true, jumpPressed: true }),
      FIXED_DT,
    );
    expect(world.player.vy).toBeGreaterThanOrEqual(vyBefore);
    expect(world.player.vy).toBeGreaterThan(0);
  });

  it('buffers a jump pressed shortly before landing and executes it on touch-down', () => {
    const room = flatRoom();
    room.playerSpawn = { x: 120, y: 200 };
    const world = makeWorld(room);
    const player = world.player;
    player.y = 200;
    player.vy = 250;
    player.grounded = false;

    // Fall until close to the floor, then press jump once.
    let pressed = false;
    let jumped = false;
    for (let i = 0; i < 90; i++) {
      const bottom = player.y + player.height / 2;
      const nearGround = bottom >= FLOOR - 12 && !player.grounded;
      const input = nearGround && !pressed
        ? makeInput({ jump: true, jumpPressed: true })
        : makeInput();
      if (nearGround && !pressed) pressed = true;
      updatePlayer(world, input, FIXED_DT);
      if (pressed && player.vy < -PLAYER_JUMP_CUT_SPEED) {
        jumped = true;
        break;
      }
    }
    expect(pressed).toBe(true);
    expect(jumped).toBe(true);
    expect(JUMP_BUFFER_TIME).toBeGreaterThan(0);
  });
});

describe('player — 8-way aim normalization', () => {
  it('normalizes diagonal aim and snaps to eight directions', () => {
    const world = groundedWorld();
    const cases: Array<[number, number, number, number]> = [
      [1, 0, 1, 0],
      [-1, 0, -1, 0],
      [0, 1, 0, 1],
      [0, -1, 0, -1],
      [1, 1, Math.SQRT1_2, Math.SQRT1_2],
      [-1, 1, -Math.SQRT1_2, Math.SQRT1_2],
      [1, -1, Math.SQRT1_2, -Math.SQRT1_2],
      [-1, -1, -Math.SQRT1_2, -Math.SQRT1_2],
    ];
    for (const [ix, iy, ex, ey] of cases) {
      updatePlayer(world, makeInput({ aimX: ix, aimY: iy }), FIXED_DT);
      expect(world.player.aimX).toBeCloseTo(ex, 5);
      expect(world.player.aimY).toBeCloseTo(ey, 5);
      expect(
        Math.hypot(world.player.aimX, world.player.aimY),
      ).toBeCloseTo(1, 5);
    }
  });

  it('keeps the previous aim while lockAim is held and aim input is idle', () => {
    const world = groundedWorld();
    updatePlayer(world, makeInput({ aimX: 0, aimY: -1 }), FIXED_DT);
    expect(world.player.aimY).toBeCloseTo(-1, 5);
    updatePlayer(
      world,
      makeInput({ moveX: 1, lockAim: true }),
      FIXED_DT,
    );
    expect(world.player.aimX).toBeCloseTo(0, 5);
    expect(world.player.aimY).toBeCloseTo(-1, 5);
  });
});

describe('player — dash and dash-deflect window', () => {
  it('dashes in the aim direction and exposes dashDeflectActive only on active dash frames', () => {
    const world = groundedWorld();
    const player = world.player;
    updatePlayer(
      world,
      makeInput({ dash: true, dashPressed: true, aimX: 1, aimY: 0 }),
      FIXED_DT,
    );
    expect(player.dashDeflectActive).toBe(true);
    expect(player.dashTimer).toBeGreaterThan(0);
    expect(player.vx).toBeCloseTo(260, 0);

    let activeFrames = 1;
    while (player.dashTimer > 0) {
      updatePlayer(world, makeInput(), FIXED_DT);
      if (player.dashDeflectActive) activeFrames++;
    }
    expect(activeFrames).toBeGreaterThanOrEqual(
      Math.floor(DASH_DURATION / FIXED_DT),
    );
    expect(player.dashDeflectActive).toBe(false);
    // Cooldown blocks an immediate re-dash.
    updatePlayer(
      world,
      makeInput({ dash: true, dashPressed: true }),
      FIXED_DT,
    );
    expect(player.dashDeflectActive).toBe(false);
    expect(player.dashTimer).toBe(0);

    const waitTicks = Math.ceil(DASH_COOLDOWN / FIXED_DT) + 2;
    for (let i = 0; i < waitTicks; i++) {
      updatePlayer(world, makeInput(), FIXED_DT);
    }
    updatePlayer(
      world,
      makeInput({ dash: true, dashPressed: true, aimX: -1, aimY: 0 }),
      FIXED_DT,
    );
    expect(player.dashDeflectActive).toBe(true);
    expect(player.vx).toBeCloseTo(-260, 0);
  });

  it('supports diagonal 8-way dashes', () => {
    const world = groundedWorld();
    updatePlayer(
      world,
      makeInput({
        dash: true,
        dashPressed: true,
        aimX: -1,
        aimY: -1,
      }),
      FIXED_DT,
    );
    expect(world.player.dashDirX).toBeCloseTo(-Math.SQRT1_2, 5);
    expect(world.player.dashDirY).toBeCloseTo(-Math.SQRT1_2, 5);
    expect(world.player.vx).toBeCloseTo(-260 * Math.SQRT1_2, 0);
    expect(world.player.vy).toBeCloseTo(-260 * Math.SQRT1_2, 0);
  });

  it('dashes into a wall safely, clamps without tunneling, and recovers control', () => {
    const room = flatRoom();
    room.playerSpawn = { x: 440, y: FLOOR - PLAYER_HEIGHT / 2 };
    const world = makeWorld(room);
    for (let i = 0; i < 2; i++) {
      updatePlayer(world, makeInput(), FIXED_DT);
    }
    // Right border wall starts at x = 29*16 = 464.
    const wallLeft = 29 * 16;
    for (let i = 0; i < 12; i++) {
      updatePlayer(
        world,
        makeInput({
          dash: i === 0,
          dashPressed: i === 0,
          aimX: 1,
          aimY: 0,
        }),
        FIXED_DT,
      );
      expect(
        aabbOverlapsSolid(
          room,
          world.player.x,
          world.player.y,
          world.player.width,
          world.player.height,
        ),
      ).toBe(false);
      expect(world.player.x + world.player.width / 2).toBeLessThanOrEqual(
        wallLeft + 1e-6,
      );
    }
    // Control recovers: walking away works after the dash ends.
    const xBefore = world.player.x;
    for (let i = 0; i < 20; i++) {
      updatePlayer(world, makeInput({ moveX: -1 }), FIXED_DT);
    }
    expect(world.player.x).toBeLessThan(xBefore);
    expect(world.player.dashDeflectActive).toBe(false);
  });
});

describe('player — armor absorption and resetPlayerState', () => {
  it('absorbs damage with armor before health and resets cleanly in place', () => {
    const world = groundedWorld();
    const player = world.player;
    player.armor = 10;
    player.health = 100;
    const startHealth = player.health;

    const hit = damagePlayer(world, 25);
    expect(hit).toBe(true);
    expect(player.armor).toBe(0);
    expect(player.health).toBe(startHealth - 15);
    expect(world.stats.damageTaken).toBe(25);
    expect(player.invulnTimer).toBeGreaterThan(0);

    // Armor can fully absorb a hit without touching health.
    world.player.invulnTimer = 0;
    world.player.armor = 10;
    const healthBefore = world.player.health;
    damagePlayer(world, 6);
    expect(world.player.armor).toBe(4);
    expect(world.player.health).toBe(healthBefore);

    // resetPlayerState restores defaults in place (object identity preserved).
    world.player.invulnTimer = 0.5;
    world.player.dashDeflectActive = true;
    world.player.clogState = 'active';
    world.player.grapple.phase = 'attached';
    world.player.grapple.anchorIndex = 3;
    const ref = world.player;
    resetPlayerState(world.player, { x: 80, y: 200 });
    expect(world.player).toBe(ref);
    expect(world.player.x).toBe(80);
    expect(world.player.y).toBe(200);
    expect(world.player.vx).toBe(0);
    expect(world.player.vy).toBe(0);
    expect(world.player.health).toBe(PLAYER_MAX_HEALTH);
    expect(world.player.armor).toBe(0);
    expect(world.player.alive).toBe(true);
    expect(world.player.invulnTimer).toBe(0);
    expect(world.player.dashDeflectActive).toBe(false);
    expect(world.player.clogState).toBe('ready');
    expect(world.player.grapple.phase).toBe('idle');
    expect(world.player.grapple.anchorIndex).toBeNull();
    expect(world.player.grapple.targetEnemyId).toBeNull();
    expect(world.player.weapon).toBe('pile_driver');
    expect(world.stats.deaths).toBe(0);
  });
});

describe('player — death, respawn, and reset safety', () => {
  it('respawns cleanly at the checkpoint after death without leftover state', () => {
    const room = flatRoom();
    room.playerSpawn = { x: 120, y: FLOOR - PLAYER_HEIGHT / 2 };
    room.checkpointPos = { x: 200, y: 246 };
    room.checkpointSpawn = { x: 200, y: FLOOR - PLAYER_HEIGHT / 2 };
    const world = groundedWorld(room);
    const player = world.player;
    player.grapple.phase = 'attached';
    player.grapple.anchorIndex = 0;
    player.dashDeflectActive = true;
    player.clogState = 'active';

    const hit = damagePlayer(world, 9999);
    expect(hit).toBe(true);
    expect(player.alive).toBe(false);
    expect(world.stats.deaths).toBe(1);
    // Repeated lethal damage while dead never double-counts deaths.
    damagePlayer(world, 9999);
    expect(world.stats.deaths).toBe(1);

    const waitTicks = Math.ceil(PLAYER_RESPAWN_DELAY / FIXED_DT) + 2;
    for (let i = 0; i < waitTicks; i++) {
      updatePlayer(world, makeInput(), FIXED_DT);
    }
    expect(player.alive).toBe(true);
    expect(player.health).toBe(PLAYER_MAX_HEALTH);
    expect(player.x).toBeCloseTo(room.checkpointSpawn.x, 5);
    expect(player.y).toBeCloseTo(room.checkpointSpawn.y, 5);
    expect(player.invulnTimer).toBeGreaterThanOrEqual(0);
    expect(player.invulnTimer).toBeLessThanOrEqual(PLAYER_INVULN_TIME);
    expect(player.grapple.phase).toBe('idle');
    expect(player.grapple.anchorIndex).toBeNull();
    expect(player.grapple.targetEnemyId).toBeNull();
    expect(player.dashDeflectActive).toBe(false);
    expect(player.vx).toBe(0);
    expect(player.vy).toBe(0);
    expect(player.clogState).toBe('ready');

    // Player is controllable again after respawn.
    const x0 = player.x;
    for (let i = 0; i < 10; i++) {
      updatePlayer(world, makeInput({ moveX: 1 }), FIXED_DT);
    }
    expect(player.x).toBeGreaterThan(x0);
  });
});
