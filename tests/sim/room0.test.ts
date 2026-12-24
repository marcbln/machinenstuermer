import { describe, expect, it } from 'vitest';
import {
  PLAYER_HEIGHT,
  PLAYER_WIDTH,
  TILE_SIZE,
  VIEW_H,
  VIEW_W,
} from '../../src/core/constants';
import { ENEMY_TUNING } from '../../src/data/tuning';
import {
  ROOM0_HEIGHT_TILES,
  ROOM0_ID,
  ROOM0_WIDTH_TILES,
  createRoom0,
} from '../../src/data/stages/room0';
import { aabbOverlapsSolid, tileAt } from '../../src/sim/physics';
import type { TileMap } from '../../src/sim/types';

function countTiles(room: TileMap, predicate: (t: number) => boolean): number {
  let count = 0;
  for (let i = 0; i < room.tiles.length; i++) {
    if (predicate(room.tiles[i]!)) count++;
  }
  return count;
}

function isSolidPoint(room: TileMap, x: number, y: number): boolean {
  const tx = Math.floor(x / room.tileSize);
  const ty = Math.floor(y / room.tileSize);
  return tileAt(room, tx, ty) === 1;
}

function hasGroundBelow(room: TileMap, x: number, bottomY: number, maxGap = 8): boolean {
  for (let y = bottomY; y <= bottomY + maxGap; y += 0.5) {
    if (isSolidPoint(room, x, y + 0.01)) return true;
  }
  return false;
}

describe('room0 — Phase 0 test room tilemap', () => {
  const room = createRoom0();

  it('fits the 480×270 logical view at 16px tiles', () => {
    expect(ROOM0_ID).toBe('room0');
    expect(ROOM0_WIDTH_TILES).toBe(30);
    expect(ROOM0_HEIGHT_TILES).toBe(17);
    expect(room.id).toBe('room0');
    expect(room.tiles.length).toBe(
      ROOM0_WIDTH_TILES * ROOM0_HEIGHT_TILES,
    );
    expect(room.widthTiles * TILE_SIZE).toBe(VIEW_W);
    expect(room.widthTiles * room.tileSize).toBeLessThanOrEqual(VIEW_W);
    expect(room.heightTiles * room.tileSize).toBeGreaterThanOrEqual(VIEW_H);
    expect(room.heightTiles * room.tileSize).toBeLessThanOrEqual(
      VIEW_H + TILE_SIZE,
    );
    expect(room.tileSize).toBe(TILE_SIZE);
  });

  it('includes solid platforms, one-way ledges, both slope directions, and a border', () => {
    expect(countTiles(room, (t) => t === 1)).toBeGreaterThan(20);
    expect(countTiles(room, (t) => t === 2)).toBeGreaterThanOrEqual(1);
    expect(countTiles(room, (t) => t === 3)).toBeGreaterThanOrEqual(1);
    expect(countTiles(room, (t) => t === 4)).toBeGreaterThanOrEqual(1);
    // Ceiling, floor, left/right border solids.
    expect(tileAt(room, 5, 0)).toBe(1);
    expect(tileAt(room, 5, room.heightTiles - 1)).toBe(1);
    expect(tileAt(room, 0, 8)).toBe(1);
    expect(tileAt(room, room.widthTiles - 1, 8)).toBe(1);
  });

  it('has a conveyor hazard, rotating gear, and breakable crates', () => {
    expect(room.conveyorDefs.length).toBeGreaterThanOrEqual(1);
    for (const c of room.conveyorDefs) {
      expect(Math.abs(c.dirX)).toBe(1);
      expect(c.speed).toBeGreaterThan(0);
      expect(c.width).toBeGreaterThan(0);
      expect(c.height).toBeGreaterThan(0);
    }
    expect(room.gearDefs.length).toBeGreaterThanOrEqual(1);
    for (const g of room.gearDefs) {
      expect(g.radius).toBeGreaterThan(0);
      expect(g.teeth).toBeGreaterThanOrEqual(4);
      expect(g.angularSpeed).toBeGreaterThan(0);
      expect(isSolidPoint(room, g.x, g.y)).toBe(false);
    }
    expect(room.crateDefs.length).toBeGreaterThanOrEqual(2);
    for (const crate of room.crateDefs) {
      expect(crate.hp).toBeGreaterThan(0);
      expect(crate.width).toBeGreaterThan(0);
      expect(crate.height).toBeGreaterThan(0);
      expect(
        aabbOverlapsSolid(
          room,
          crate.x,
          crate.y,
          crate.width,
          crate.height,
        ),
      ).toBe(false);
    }
  });

  it('has a test turret and at least one light yankable target', () => {
    const turrets = room.enemyDefs.filter((e) => e.kind === 'turret');
    const drones = room.enemyDefs.filter(
      (e) => e.kind === 'drone' && e.yankable !== false,
    );
    expect(turrets.length).toBeGreaterThanOrEqual(1);
    expect(drones.length).toBeGreaterThanOrEqual(1);
    for (const enemy of room.enemyDefs) {
      const t = ENEMY_TUNING[enemy.kind];
      expect(
        aabbOverlapsSolid(room, enemy.x, enemy.y, t.width, t.height),
      ).toBe(false);
    }
  });

  it('has grapple anchors across a gap and no anchor inside solids', () => {
    expect(room.grappleAnchors.length).toBeGreaterThanOrEqual(2);
    for (const a of room.grappleAnchors) {
      expect(a.x).toBeGreaterThan(0);
      expect(a.x).toBeLessThan(room.widthTiles * room.tileSize);
      expect(a.y).toBeGreaterThan(0);
      expect(a.y).toBeLessThan(room.heightTiles * room.tileSize);
      expect(isSolidPoint(room, a.x, a.y)).toBe(false);
    }
    // At least one interior row contains two separate solid platform runs
    // (a gap to grapple across).
    let foundGapRow = false;
    for (let ty = 1; ty < room.heightTiles - 1 && !foundGapRow; ty++) {
      let runs = 0;
      let inRun = false;
      for (let tx = 1; tx < room.widthTiles - 1; tx++) {
        const solid = tileAt(room, tx, ty) === 1;
        if (solid && !inRun) runs++;
        inRun = solid;
      }
      if (runs >= 2) foundGapRow = true;
    }
    expect(foundGapRow).toBe(true);
  });

  it('places player, checkpoint, and respawn points out of solids with ground below', () => {
    for (const spawn of [room.playerSpawn, room.checkpointSpawn]) {
      expect(
        aabbOverlapsSolid(
          room,
          spawn.x,
          spawn.y,
          PLAYER_WIDTH,
          PLAYER_HEIGHT,
        ),
      ).toBe(false);
      expect(
        hasGroundBelow(room, spawn.x, spawn.y + PLAYER_HEIGHT / 2),
      ).toBe(true);
    }
    expect(isSolidPoint(room, room.checkpointPos.x, room.checkpointPos.y)).toBe(
      false,
    );
  });

  it('provides an open vertical shaft with space for recoil-surfing', () => {
    let bestRun = 0;
    for (let tx = 1; tx < room.widthTiles - 1; tx++) {
      let run = 0;
      for (let ty = 1; ty < room.heightTiles - 1; ty++) {
        if (tileAt(room, tx, ty) === 0) {
          run++;
          bestRun = Math.max(bestRun, run);
        } else {
          run = 0;
        }
      }
    }
    expect(bestRun).toBeGreaterThanOrEqual(10);
  });

  it('returns a fresh independent TileMap copy on each call', () => {
    const a = createRoom0();
    const b = createRoom0();
    expect(a).not.toBe(b);
    expect(a.tiles).not.toBe(b.tiles);
    expect(Array.from(a.tiles)).toEqual(Array.from(b.tiles));
    a.grappleAnchors.push({ x: 1, y: 1 });
    expect(b.grappleAnchors.length).not.toBe(a.grappleAnchors.length);
  });
});
