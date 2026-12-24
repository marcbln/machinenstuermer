import { describe, expect, it } from 'vitest';
import { TILE_SIZE } from '../../src/core/constants';
import type { ConveyorState } from '../../src/sim/types';
import {
  aabbOverlapsSolid,
  moveBody,
  type PhysicsBody,
} from '../../src/sim/physics';
import { flatFloorTop, flatRoom, parseTileMap } from './mapUtils';

const FLOOR = flatFloorTop(17); // 256

function makeBody(overrides: Partial<PhysicsBody> = {}): PhysicsBody {
  return {
    x: 120,
    y: FLOOR - 11,
    vx: 0,
    vy: 0,
    width: 12,
    height: 22,
    ...overrides,
  };
}

function tick(
  map: ReturnType<typeof flatRoom>,
  body: PhysicsBody,
  ticks: number,
  opts: { conveyors?: readonly ConveyorState[]; dropThrough?: boolean } = {},
) {
  let last = moveBody(map, body, 0, opts);
  for (let i = 0; i < ticks; i++) {
    last = moveBody(map, body, 1 / 60, opts);
  }
  return last;
}

function expectNoSolidOverlap(map: ReturnType<typeof flatRoom>, body: PhysicsBody) {
  expect(
    aabbOverlapsSolid(map, body.x, body.y, body.width, body.height),
  ).toBe(false);
}

describe('physics — AABB vs solid tiles', () => {
  it('lands on a solid floor and reports grounded', () => {
    const map = flatRoom();
    const body = makeBody({ y: 100, vy: 120 });
    const result = tick(map, body, 90);
    expect(result.grounded).toBe(true);
    expect(body.y + body.height / 2).toBeCloseTo(FLOOR, 5);
    expect(result.hitCeiling).toBe(false);
    expectNoSolidOverlap(map, body);
  });

  it('rests on the floor with zero velocity (ground probe) and never sinks', () => {
    const map = flatRoom();
    const body = makeBody();
    for (let i = 0; i < 30; i++) {
      moveBody(map, body, 1 / 60);
    }
    expect(body.y + body.height / 2).toBeCloseTo(FLOOR, 6);
    expectNoSolidOverlap(map, body);
  });

  it('clamps against vertical walls without tunneling even at extreme speed', () => {
    const map = flatRoom();
    const body = makeBody({ x: 48, y: FLOOR - 11, vx: -4000, vy: 0 });
    const result = moveBody(map, body, 1 / 60);
    // Border wall occupies x in [0, 16); body left edge cannot cross x = 16.
    expect(body.x - body.width / 2).toBeGreaterThanOrEqual(16 - 1e-6);
    expect(result.hitLeft).toBe(true);
    expectNoSolidOverlap(map, body);

    const bodyRight = makeBody({
      x: 400,
      y: FLOOR - 11,
      vx: 4000,
      vy: 0,
    });
    const resRight = moveBody(map, bodyRight, 1 / 60);
    // Right border wall starts at x = 29*16 = 464.
    expect(bodyRight.x + bodyRight.width / 2).toBeLessThanOrEqual(464 + 1e-6);
    expect(resRight.hitRight).toBe(true);
    expectNoSolidOverlap(map, bodyRight);
  });

  it('clamps against a solid ceiling when moving upward', () => {
    const map = parseTileMap([
      '#######',
      '.......',
      '.......',
      '.......',
      '#######',
    ]);
    // Ceiling occupies rows 0 (y 0..16). Floor row 4 (y 64..80).
    const body = makeBody({ x: 3.5 * TILE_SIZE, y: 64 - 11, vy: -2400, height: 22 });
    const result = moveBody(map, body, 1 / 60);
    expect(result.hitCeiling).toBe(true);
    expect(body.y - body.height / 2).toBeGreaterThanOrEqual(16 - 1e-6);
    expectNoSolidOverlap(map, body);
  });

  it('stops at a solid wall while grounded and allows movement away afterwards', () => {
    const map = parseTileMap([
      '#########',
      '.........',
      '....#....',
      '.........',
      '#########',
    ]);
    const floor = 4 * TILE_SIZE;
    const wallLeft = 4 * TILE_SIZE;
    const body = makeBody({ x: wallLeft - 8, y: floor - 11, vx: 400, vy: 0 });
    let res = moveBody(map, body, 1 / 60);
    expect(res.hitRight).toBe(true);
    expect(body.x + body.width / 2).toBeLessThanOrEqual(wallLeft + 1e-6);
    expectNoSolidOverlap(map, body);

    body.vx = -200;
    res = moveBody(map, body, 1 / 60);
    expect(body.vx).not.toBe(0);
    expect(res.hitLeft).toBe(false);
    expectNoSolidOverlap(map, body);
  });
});

describe('physics — one-way ledges', () => {
  const ledgeMap = parseTileMap([
    '..........',
    '..........',
    '..........',
    '..======..',
    '..........',
    '..........',
    '##########',
  ]);
  // Ledge row 3 covers y [48, 64), top at 48.
  // Floor row 6 covers y [96, 112), top at 96.
  const LEDGE_TOP = 3 * TILE_SIZE;
  const LEDGE_FLOOR = 6 * TILE_SIZE;

  it('lands on a one-way ledge when falling from above', () => {
    const body = makeBody({ x: 4 * TILE_SIZE, y: 30, vy: 100 });
    let result = moveBody(ledgeMap, body, 1 / 60);
    for (let i = 0; i < 60; i++) {
      result = moveBody(ledgeMap, body, 1 / 60);
    }
    expect(result.grounded).toBe(true);
    expect(result.onOneWay).toBe(true);
    expect(body.y + body.height / 2).toBeCloseTo(LEDGE_TOP, 5);
    expectNoSolidOverlap(ledgeMap, body);
  });

  it('passes upward through a one-way ledge from below', () => {
    const body = makeBody({
      x: 4 * TILE_SIZE,
      y: LEDGE_FLOOR - 11,
      vy: -260,
    });
    let result = moveBody(ledgeMap, body, 1 / 60);
    expect(result.hitCeiling).toBe(false);
    for (let i = 0; i < 20; i++) {
      result = moveBody(ledgeMap, body, 1 / 60);
    }
    expect(body.y).toBeLessThan(LEDGE_TOP);
    expect(result.onOneWay).toBe(false);
  });

  it('allows dropping through a one-way ledge when dropThrough is set', () => {
    const body = makeBody({ x: 4 * TILE_SIZE, y: LEDGE_TOP - 11, vy: 50 });
    // Settle on ledge first.
    moveBody(ledgeMap, body, 1 / 60);
    expect(body.y + body.height / 2).toBeCloseTo(LEDGE_TOP, 5);

    for (let i = 0; i < 90; i++) {
      moveBody(ledgeMap, body, 1 / 60, { dropThrough: true });
    }
    expect(body.y + body.height / 2).toBeCloseTo(LEDGE_FLOOR, 5);
  });
});

describe('physics — slopes', () => {
  it('walks up a slope-up-right tile onto a raised platform', () => {
    const room = parseTileMap([
      '..........',
      '..........',
      './#######.',
      '##########',
    ]);
    // Row 2: col 1 '/' spans x 16..32 with surface y 48 (left) -> 32 (right);
    // cols 2..8 '#' platform top y = 32. Row 3 floor top y = 48.
    const floorTop = 3 * TILE_SIZE;
    const body = makeBody({ x: 8, y: floorTop - 11, vx: 90 });
    let result = moveBody(room, body, 1 / 60);
    expect(result.grounded).toBe(true);
    for (let i = 0; i < 45; i++) {
      result = moveBody(room, body, 1 / 60);
      expectNoSolidOverlap(room, body);
    }
    expect(result.grounded).toBe(true);
    expect(body.y + body.height / 2).toBeCloseTo(32, 3);
    expect(result.onSlope || result.grounded).toBe(true);
  });

  it('walks up a slope-up-left tile when moving left', () => {
    const room = parseTileMap([
      '..........',
      '..........',
      '.#######\\.',
      '##########',
    ]);
    // Row 2: cols 1..7 solid top y=32, col 8 '\' surface y 32 (left) -> 48 (right).
    const floorTop = 3 * TILE_SIZE;
    const body = makeBody({ x: 152, y: floorTop - 11, vx: -90 });
    let result = moveBody(room, body, 1 / 60);
    for (let i = 0; i < 45; i++) {
      result = moveBody(room, body, 1 / 60);
      expectNoSolidOverlap(room, body);
    }
    expect(result.grounded).toBe(true);
    expect(body.y + body.height / 2).toBeCloseTo(32, 3);
  });

  it('lands a falling body on a slope surface instead of passing through', () => {
    const room = parseTileMap([
      '........',
      '/.......',
      '........',
      '########',
    ]);
    // Slope row 1 col 0: x 0..16, surface y from 32 (left) to 16 (right).
    // At center x=8 the surface is y = 32 - 8 = 24.
    const body = makeBody({ x: 8, y: 0, vy: 80 });
    let result = moveBody(room, body, 1 / 60);
    for (let i = 0; i < 60; i++) {
      result = moveBody(room, body, 1 / 60);
    }
    expect(result.grounded).toBe(true);
    expect(result.onSlope).toBe(true);
    expect(body.y + body.height / 2).toBeCloseTo(24, 4);
    expectNoSolidOverlap(room, body);
  });

  it('does not snap to a slope while jumping upward', () => {
    const room = parseTileMap([
      '........',
      '/.......',
      '........',
      '########',
    ]);
    const body = makeBody({ x: 8, y: 24 - 11, vy: -260 });
    const result = moveBody(room, body, 1 / 60);
    expect(result.grounded).toBe(false);
    expect(body.y + body.height / 2).toBeLessThan(24);
  });
});

describe('physics — conveyor carry', () => {
  function conveyor(overrides: Partial<ConveyorState> = {}): ConveyorState {
    return {
      id: 1,
      x: 120,
      y: FLOOR + 2,
      width: 80,
      height: 4,
      dirX: 1,
      speed: 45,
      active: true,
      ...overrides,
    };
  }

  it('carries a grounded body along the belt direction', () => {
    const map = flatRoom();
    const body = makeBody({ x: 120, y: FLOOR - 11 });
    const belt = conveyor();
    const startX = body.x;
    let result = moveBody(map, body, 1 / 60, { conveyors: [belt] });
    for (let i = 1; i < 60; i++) {
      result = moveBody(map, body, 1 / 60, { conveyors: [belt] });
    }
    expect(result.conveyorId).toBe(1);
    expect(result.grounded).toBe(true);
    expect(body.x - startX).toBeCloseTo(45, 0);
    expectNoSolidOverlap(map, body);
  });

  it('carries in the reversed direction for dirX = -1 and ignores inactive belts', () => {
    const map = flatRoom();
    const body = makeBody({ x: 120, y: FLOOR - 11 });
    const belt = conveyor({ dirX: -1 });
    const startX = body.x;
    for (let i = 0; i < 30; i++) {
      moveBody(map, body, 1 / 60, { conveyors: [belt] });
    }
    expect(body.x).toBeLessThan(startX);

    const inactive = conveyor({ active: false });
    const body2 = makeBody({ x: 120, y: FLOOR - 11 });
    const r2 = moveBody(map, body2, 1 / 60, { conveyors: [inactive] });
    expect(r2.conveyorId).toBeNull();
    expect(body2.x).toBe(120);
  });

  it('does not carry an airborne body', () => {
    const map = flatRoom();
    const body = makeBody({ x: 120, y: FLOOR - 80, vy: 0 });
    const belt = conveyor();
    const result = moveBody(map, body, 1 / 60, { conveyors: [belt] });
    expect(result.grounded).toBe(false);
    expect(result.conveyorId).toBeNull();
    expect(body.x).toBe(120);
  });

  it('clamps conveyor carry against a wall without tunneling or soft-locking', () => {
    const map = parseTileMap([
      '############',
      '...........#',
      '...........#',
      '...........#',
      '############',
    ]);
    const floor = 4 * TILE_SIZE; // 64
    // Right wall starts at col 11 -> x = 176.
    const body = makeBody({ x: 150, y: floor - 11 });
    const belt = conveyor({ x: 140, y: floor + 2, width: 100, height: 4, dirX: 1 });
    moveBody(map, body, 1 / 60, { conveyors: [belt] });
    for (let i = 0; i < 120; i++) {
      moveBody(map, body, 1 / 60, { conveyors: [belt] });
      expectNoSolidOverlap(map, body);
    }
    expect(body.x + body.width / 2).toBeLessThanOrEqual(176 + 1e-6);
    expect(body.y + body.height / 2).toBeCloseTo(floor, 5);
  });
});
