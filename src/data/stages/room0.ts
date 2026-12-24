/**
 * Phase 0 test room tilemap and spawn definitions.
 *
 * PURE DATA MODULE: no PixiJS/DOM imports, no randomness or wall-clock time.
 * 30×17 tiles at 16px = 480×272 (fits the 480×270 logical view, 2px bottom bleed).
 *
 * Legend: 0 empty, 1 solid, 2 one-way ledge, 3 slope-up-right, 4 slope-up-left.
 */

import { CONVEYOR_SPEED, TILE_SIZE } from '../../core/constants';
import type { TileMap, Vec2 } from '../../sim/types';

export const ROOM0_ID = 'room0';
export const ROOM0_WIDTH_TILES = 30;
export const ROOM0_HEIGHT_TILES = 17;

const W = ROOM0_WIDTH_TILES;
const H = ROOM0_HEIGHT_TILES;

export function createRoom0(): TileMap {
  const tiles = new Uint8Array(W * H);
  const set = (tx: number, ty: number, id: number): void => {
    if (tx < 0 || tx >= W || ty < 0 || ty >= H) return;
    tiles[ty * W + tx] = id;
  };
  const fill = (tx0: number, tx1: number, ty: number, id: number): void => {
    for (let tx = tx0; tx <= tx1; tx++) set(tx, ty, id);
  };

  // Border: ceiling, floor, left/right walls.
  fill(0, W - 1, 0, 1);
  fill(0, W - 1, H - 1, 1);
  for (let ty = 0; ty < H; ty++) {
    set(0, ty, 1);
    set(W - 1, ty, 1);
  }

  // Zone A: one-way ledge above the conveyor strip (jump-reachable).
  fill(4, 7, 14, 2);

  // Zone B: low solid platform with slopes on both sides.
  // Row 15 spans y 240..256; row 16 floor top is y 256.
  set(11, 15, 3); // slope-up-right from floor to platform
  fill(12, 15, 15, 1); // platform top y = 240
  set(16, 15, 4); // slope-up-left from platform down to floor

  // Zone C: two raised platforms separated by a gap (cols 24..25).
  fill(21, 23, 14, 1);
  fill(26, 28, 14, 1);

  const playerSpawn: Vec2 = { x: 40, y: 245 };
  const checkpointPos: Vec2 = { x: 160, y: 246 };
  const checkpointSpawn: Vec2 = { x: 160, y: 245 };

  // Anchors: above the platform gap, high in the right shaft, and near the drone.
  const grappleAnchors: Vec2[] = [
    { x: 400, y: 174 },
    { x: 448, y: 120 },
    { x: 320, y: 120 },
    { x: 360, y: 80 },
  ];

  const conveyorDefs = [
    {
      x: 104,
      y: 258,
      width: 80,
      height: 4,
      dirX: 1 as const,
      speed: CONVEYOR_SPEED,
    },
  ];

  const gearDefs = [
    { x: 440, y: 184, radius: 20, teeth: 8, angularSpeed: 2.2 },
  ];

  const enemyDefs = [
    { kind: 'turret' as const, x: 328, y: 249 },
    { kind: 'drone' as const, x: 352, y: 156, yankable: true },
  ];

  const crateDefs = [
    { x: 208, y: 232, width: 16, height: 16, hp: 40 },
    { x: 224, y: 232, width: 16, height: 16, hp: 40 },
    { x: 280, y: 248, width: 16, height: 16, hp: 40 },
    { x: 296, y: 248, width: 16, height: 16, hp: 40 },
  ];

  return {
    id: ROOM0_ID,
    widthTiles: W,
    heightTiles: H,
    tileSize: TILE_SIZE,
    tiles,
    playerSpawn,
    checkpointPos,
    checkpointSpawn,
    grappleAnchors,
    conveyorDefs,
    gearDefs,
    enemyDefs,
    crateDefs,
  };
}
