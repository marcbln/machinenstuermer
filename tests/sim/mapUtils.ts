/**
 * Pure tilemap test helpers shared by simulation tests.
 * No PixiJS / DOM imports.
 */

import { TILE_SIZE } from '../../src/core/constants';
import type { TileId, TileMap } from '../../src/sim/types';

/**
 * Parse a small ASCII tilemap.
 *   '.' = 0 empty
 *   '#' = 1 solid
 *   '=' = 2 one-way ledge
 *   '/' = 3 slope-up-right
 *   '\' = 4 slope-up-left
 */
export function parseTileMap(rows: readonly string[]): TileMap {
  const widthTiles = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const heightTiles = rows.length;
  const tiles = new Uint8Array(widthTiles * heightTiles);
  for (let y = 0; y < heightTiles; y++) {
    const row = rows[y] ?? '';
    for (let x = 0; x < widthTiles; x++) {
      const ch = row[x] ?? '.';
      let id: TileId = 0;
      if (ch === '#') id = 1;
      else if (ch === '=') id = 2;
      else if (ch === '/') id = 3;
      else if (ch === '\\') id = 4;
      tiles[y * widthTiles + x] = id;
    }
  }
  return {
    id: 'test',
    widthTiles,
    heightTiles,
    tileSize: TILE_SIZE,
    tiles,
    playerSpawn: { x: 40, y: 40 },
    checkpointPos: { x: 40, y: 40 },
    checkpointSpawn: { x: 40, y: 40 },
    grappleAnchors: [],
    conveyorDefs: [],
    gearDefs: [],
    enemyDefs: [],
    crateDefs: [],
  };
}

/** Build a flat arena: border walls, solid floor at the bottom row, open sky. */
export function flatRoom(widthTiles = 30, heightTiles = 17): TileMap {
  const rows: string[] = [];
  for (let y = 0; y < heightTiles; y++) {
    if (y === heightTiles - 1) {
      rows.push('#'.repeat(widthTiles));
    } else {
      let row = '';
      for (let x = 0; x < widthTiles; x++) {
        row += x === 0 || x === widthTiles - 1 ? '#' : '.';
      }
      rows.push(row);
    }
  }
  return parseTileMap(rows);
}

/** Pixel-space top of the floor for `flatRoom`. */
export function flatFloorTop(heightTiles = 17): number {
  return (heightTiles - 1) * TILE_SIZE;
}
