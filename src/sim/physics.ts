/**
 * Custom deterministic tilemap physics for machinenstuermer.
 *
 * PURE MODULE: no PixiJS, no DOM/browser APIs, no wall-clock time.
 *
 * Coordinate conventions (see src/sim/types.ts):
 * - TileMap origin is top-left (0, 0); tile (tx, ty) covers
 *   [tx * tileSize, (tx + 1) * tileSize) x [ty * tileSize, (ty + 1) * tileSize).
 * - Body (x, y) is the CENTER of its AABB; width/height are full extents.
 * - Positive y points down.
 *
 * Tile semantics:
 *   0 empty
 *   1 solid (blocks all movement)
 *   2 one-way ledge (solid only when falling/standing from above, drop-through optional)
 *   3 slope-up-right (surface rises toward +x)
 *   4 slope-up-left  (surface rises toward -x)
 */

import type { ConveyorState, TileId, TileMap } from './types';

export interface PhysicsBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
}

export interface PhysicsOptions {
  /** Active/inactive conveyor belts that can carry a grounded body. */
  conveyors?: readonly ConveyorState[];
  /** When true, one-way ledges are ignored (drop-through). */
  dropThrough?: boolean;
}

export interface PhysicsResult {
  grounded: boolean;
  onOneWay: boolean;
  onSlope: boolean;
  hitCeiling: boolean;
  hitLeft: boolean;
  hitRight: boolean;
  /** Conveyor id currently carrying the body, if any. */
  conveyorId: number | null;
}

const EPS = 1e-6;
/** Maximum displacement per collision substep (prevents tunneling). */
const MAX_SUBSTEP = 4;
/** Maximum ledge height the body can step up onto while moving horizontally. */
const STEP_UP = 8;
/** Vertical snap window onto slope surfaces. */
const SLOPE_SNAP_UP = 4;
const SLOPE_SNAP_DOWN = 8;
/** Small downward probe used to keep `grounded` true while standing still. */
const GROUND_PROBE = 0.75;
/** How close a grounded body's feet must be to a conveyor's top surface. */
const CONVEYOR_FOOT_TOLERANCE = 4;

export function emptyPhysicsResult(): PhysicsResult {
  return {
    grounded: false,
    onOneWay: false,
    onSlope: false,
    hitCeiling: false,
    hitLeft: false,
    hitRight: false,
    conveyorId: null,
  };
}

/** Read a tile with deterministic bounds: sides/bottom are solid, top is open. */
export function tileAt(map: TileMap, tx: number, ty: number): TileId {
  if (tx < 0 || tx >= map.widthTiles || ty >= map.heightTiles) return 1;
  if (ty < 0) return 0;
  return (map.tiles[ty * map.widthTiles + tx] ?? 0) as TileId;
}

export function isSolidTile(tile: TileId): boolean {
  return tile === 1;
}

export function isSlopeTile(tile: TileId): boolean {
  return tile === 3 || tile === 4;
}

/** Surface y (world pixels) of a slope tile at world x. */
export function slopeSurfaceY(tile: TileId, tx: number, ty: number, tileSize: number, worldX: number): number {
  const localX = worldX - tx * tileSize;
  if (tile === 3) {
    // Rises toward +x: bottom-left -> top-right.
    return (ty + 1) * tileSize - localX;
  }
  // tile === 4: rises toward -x: top-left -> bottom-right.
  return ty * tileSize + localX;
}

interface TileRange {
  txMin: number;
  txMax: number;
  tyMin: number;
  tyMax: number;
}

function bodyTileRange(map: TileMap, body: PhysicsBody): TileRange {
  const ts = map.tileSize;
  const left = body.x - body.width / 2;
  const right = body.x + body.width / 2;
  const top = body.y - body.height / 2;
  const bottom = body.y + body.height / 2;
  return {
    txMin: Math.floor(left / ts),
    txMax: Math.floor((right - EPS) / ts),
    tyMin: Math.floor(top / ts),
    tyMax: Math.floor((bottom - EPS) / ts),
  };
}

/** True when the AABB overlaps any solid tile. Touching edges do not count. */
export function aabbOverlapsSolid(
  map: TileMap,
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
  const txMin = Math.floor(left / ts);
  const txMax = Math.floor((right - EPS) / ts);
  const tyMin = Math.floor(top / ts);
  const tyMax = Math.floor((bottom - EPS) / ts);
  for (let ty = tyMin; ty <= tyMax; ty++) {
    for (let tx = txMin; tx <= txMax; tx++) {
      if (!isSolidTile(tileAt(map, tx, ty))) continue;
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

/** Circle vs axis-aligned rectangle (center-based). */
export function circleAabbOverlap(
  cx: number,
  cy: number,
  radius: number,
  ax: number,
  ay: number,
  aw: number,
  ah: number,
): boolean {
  const nearestX = Math.max(ax - aw / 2, Math.min(cx, ax + aw / 2));
  const nearestY = Math.max(ay - ah / 2, Math.min(cy, ay + ah / 2));
  const dx = cx - nearestX;
  const dy = cy - nearestY;
  return dx * dx + dy * dy <= radius * radius + EPS;
}

function stepUpCollision(map: TileMap, body: PhysicsBody): boolean {
  const ts = map.tileSize;
  const range = bodyTileRange(map, body);
  const halfH = body.height / 2;
  const bottom = body.y + halfH;
  let bestTop: number | null = null;
  for (let ty = range.tyMin; ty <= range.tyMax; ty++) {
    for (let tx = range.txMin; tx <= range.txMax; tx++) {
      if (!isSolidTile(tileAt(map, tx, ty))) continue;
      const tileLeft = tx * ts;
      const tileRight = (tx + 1) * ts;
      const tileTop = ty * ts;
      const tileBottom = (ty + 1) * ts;
      const overlaps =
        body.x + body.width / 2 > tileLeft + EPS &&
        body.x - body.width / 2 < tileRight - EPS &&
        bottom > tileTop + EPS &&
        body.y - halfH < tileBottom - EPS;
      if (!overlaps) continue;
      const penetration = bottom - tileTop;
      if (penetration <= 0 || penetration > STEP_UP) continue;
      if (bestTop === null || tileTop > bestTop) bestTop = tileTop;
    }
  }
  if (bestTop === null) return false;
  const liftedY = bestTop - halfH;
  if (aabbOverlapsSolid(map, body.x, liftedY, body.width, body.height)) {
    return false;
  }
  body.y = liftedY;
  return true;
}

function sweepHorizontal(
  map: TileMap,
  body: PhysicsBody,
  dx: number,
  result: PhysicsResult,
): void {
  let remaining = dx;
  let guard = 0;
  const halfW = body.width / 2;
  while (Math.abs(remaining) > EPS && guard++ < 512) {
    const step = Math.sign(remaining) * Math.min(MAX_SUBSTEP, Math.abs(remaining));
    remaining -= step;
    body.x += step;
    if (!aabbOverlapsSolid(map, body.x, body.y, body.width, body.height)) continue;

    if (stepUpCollision(map, body)) {
      result.grounded = true;
      continue;
    }

    // Clamp exactly against overlapped solid tiles, then stop horizontal travel.
    const ts = map.tileSize;
    const range = bodyTileRange(map, body);
    if (step > 0) {
      let clampedX = body.x;
      for (let ty = range.tyMin; ty <= range.tyMax; ty++) {
        for (let tx = range.txMin; tx <= range.txMax; tx++) {
          if (!isSolidTile(tileAt(map, tx, ty))) continue;
          clampedX = Math.min(clampedX, tx * ts - halfW);
        }
      }
      body.x = clampedX;
      result.hitRight = true;
    } else {
      let clampedX = body.x;
      for (let ty = range.tyMin; ty <= range.tyMax; ty++) {
        for (let tx = range.txMin; tx <= range.txMax; tx++) {
          if (!isSolidTile(tileAt(map, tx, ty))) continue;
          clampedX = Math.max(clampedX, (tx + 1) * ts + halfW);
        }
      }
      body.x = clampedX;
      result.hitLeft = true;
    }
    break;
  }
}

function sweepVertical(
  map: TileMap,
  body: PhysicsBody,
  dy: number,
  dropThrough: boolean,
  result: PhysicsResult,
): void {
  const ts = map.tileSize;
  const halfW = body.width / 2;
  const halfH = body.height / 2;
  let remaining = dy;
  let guard = 0;
  while (Math.abs(remaining) > EPS && guard++ < 512) {
    const step = Math.sign(remaining) * Math.min(MAX_SUBSTEP, Math.abs(remaining));
    remaining -= step;
    const prevBottom = body.y + halfH;
    body.y += step;
    const newBottom = body.y + halfH;

    if (aabbOverlapsSolid(map, body.x, body.y, body.width, body.height)) {
      const range = bodyTileRange(map, body);
      if (step > 0) {
        let clampedY = body.y;
        for (let ty = range.tyMin; ty <= range.tyMax; ty++) {
          for (let tx = range.txMin; tx <= range.txMax; tx++) {
            if (!isSolidTile(tileAt(map, tx, ty))) continue;
            clampedY = Math.min(clampedY, ty * ts - halfH);
          }
        }
        body.y = clampedY;
        result.grounded = true;
      } else {
        let clampedY = body.y;
        for (let ty = range.tyMin; ty <= range.tyMax; ty++) {
          for (let tx = range.txMin; tx <= range.txMax; tx++) {
            if (!isSolidTile(tileAt(map, tx, ty))) continue;
            clampedY = Math.max(clampedY, (ty + 1) * ts + halfH);
          }
        }
        body.y = clampedY;
        result.hitCeiling = true;
      }
      return;
    }

    if (step > 0 && !dropThrough) {
      const left = body.x - halfW;
      const right = body.x + halfW;
      const txMin = Math.floor(left / ts);
      const txMax = Math.floor((right - EPS) / ts);
      const tyMin = Math.floor((prevBottom - EPS) / ts);
      const tyMax = Math.floor((newBottom + EPS) / ts);
      let bestTop: number | null = null;
      for (let ty = tyMin; ty <= tyMax; ty++) {
        for (let tx = txMin; tx <= txMax; tx++) {
          if (tileAt(map, tx, ty) !== 2) continue;
          const ledgeTop = ty * ts;
          if (prevBottom <= ledgeTop + 0.01 && newBottom >= ledgeTop) {
            if (bestTop === null || ledgeTop < bestTop) bestTop = ledgeTop;
          }
        }
      }
      if (bestTop !== null) {
        body.y = bestTop - halfH;
        result.grounded = true;
        result.onOneWay = true;
        return;
      }
    }
  }
}

function trySlopeSnap(map: TileMap, body: PhysicsBody, result: PhysicsResult): void {
  const ts = map.tileSize;
  const halfH = body.height / 2;
  const footY = body.y + halfH;
  const col = Math.floor(body.x / ts);
  const rowMin = Math.floor((footY - SLOPE_SNAP_UP) / ts);
  const rowMax = Math.floor((footY + SLOPE_SNAP_DOWN) / ts);
  let bestY: number | null = null;
  let bestDiff = Infinity;
  for (let row = rowMin; row <= rowMax; row++) {
    const tile = tileAt(map, col, row);
    if (!isSlopeTile(tile)) continue;
    const surfY = slopeSurfaceY(tile, col, row, ts, body.x);
    if (footY < surfY - SLOPE_SNAP_UP || footY > surfY + SLOPE_SNAP_DOWN) continue;
    const diff = Math.abs(footY - surfY);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestY = surfY;
    }
  }
  if (bestY === null) return;
  const proposedY = bestY - halfH;
  if (aabbOverlapsSolid(map, body.x, proposedY, body.width, body.height)) return;
  body.y = proposedY;
  result.grounded = true;
  result.onSlope = true;
}

function groundProbe(
  map: TileMap,
  body: PhysicsBody,
  dropThrough: boolean,
  result: PhysicsResult,
): void {
  if (result.grounded) return;
  const ts = map.tileSize;
  const halfW = body.width / 2;
  const halfH = body.height / 2;
  const bottom = body.y + halfH;

  if (aabbOverlapsSolid(map, body.x, body.y + GROUND_PROBE, body.width, body.height)) {
    result.grounded = true;
    return;
  }

  if (dropThrough) return;
  const left = body.x - halfW;
  const right = body.x + halfW;
  const txMin = Math.floor(left / ts);
  const txMax = Math.floor((right - EPS) / ts);
  const row = Math.floor((bottom + GROUND_PROBE) / ts);
  for (let tx = txMin; tx <= txMax; tx++) {
    if (tileAt(map, tx, row) !== 2) continue;
    const ledgeTop = row * ts;
    if (bottom <= ledgeTop + 0.01 && bottom + GROUND_PROBE >= ledgeTop) {
      result.grounded = true;
      result.onOneWay = true;
      return;
    }
  }
}

/** Find the conveyor currently supporting the body's feet, if any. */
export function findConveyorUnder(
  conveyors: readonly ConveyorState[] | undefined,
  body: PhysicsBody,
): ConveyorState | null {
  if (!conveyors || conveyors.length === 0) return null;
  const halfW = body.width / 2;
  const bottom = body.y + body.height / 2;
  for (const belt of conveyors) {
    if (!belt.active) continue;
    const left = belt.x - belt.width / 2;
    const right = belt.x + belt.width / 2;
    const top = belt.y - belt.height / 2;
    const overlapX =
      body.x + halfW > left + EPS && body.x - halfW < right - EPS;
    if (!overlapX) continue;
    if (Math.abs(bottom - top) <= CONVEYOR_FOOT_TOLERANCE) return belt;
  }
  return null;
}

function integrate(
  map: TileMap,
  body: PhysicsBody,
  dx: number,
  dy: number,
  dropThrough: boolean,
): PhysicsResult {
  const result = emptyPhysicsResult();
  sweepHorizontal(map, body, dx, result);
  sweepVertical(map, body, dy, dropThrough, result);
  if (dy >= 0) {
    trySlopeSnap(map, body, result);
    groundProbe(map, body, dropThrough, result);
  }
  return result;
}

/**
 * Move a body by its velocity over `dt`, resolving solid tiles, one-way
 * ledges, slopes, and conveyor carry. High-precision positions are preserved.
 */
export function moveBody(
  map: TileMap,
  body: PhysicsBody,
  dt: number,
  opts: PhysicsOptions = {},
): PhysicsResult {
  const result = integrate(
    map,
    body,
    body.vx * dt,
    body.vy * dt,
    opts.dropThrough === true,
  );
  if (result.grounded && opts.conveyors && opts.conveyors.length > 0) {
    const belt = findConveyorUnder(opts.conveyors, body);
    if (belt) {
      sweepHorizontal(map, body, belt.dirX * belt.speed * dt, result);
      result.conveyorId = belt.id;
    }
  }
  return result;
}

/**
 * Move a body by an explicit displacement (used by rope constraints) with
 * the same collision resolution as `moveBody`.
 */
export function moveByDisplacement(
  map: TileMap,
  body: PhysicsBody,
  dx: number,
  dy: number,
  opts: PhysicsOptions = {},
): PhysicsResult {
  return integrate(map, body, dx, dy, opts.dropThrough === true);
}
