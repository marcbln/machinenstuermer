import { createRng } from '../../src/core/rng';
import { createPlayerState } from '../../src/sim/player';
import { createStats } from '../../src/sim/receipt';
import { createProjectilePool } from '../../src/sim/weapons';
import type { InputSnapshot, TileMap, WorldState } from '../../src/sim/types';
import { flatRoom } from './mapUtils';

export const TEST_SEED = 0x12345678;

export function makeInput(overrides: Partial<InputSnapshot> = {}): InputSnapshot {
  return {
    moveX: 0,
    moveY: 0,
    aimX: 0,
    aimY: 0,
    fire: false,
    jump: false,
    dash: false,
    clog: false,
    grapple: false,
    lockAim: false,
    jumpPressed: false,
    dashPressed: false,
    clogPressed: false,
    grapplePressed: false,
    interactPressed: false,
    ...overrides,
  };
}

export function makeWorld(
  room: TileMap = flatRoom(),
  overrides: Partial<WorldState> = {},
): WorldState {
  return {
    tick: 0,
    time: 0,
    rng: createRng(TEST_SEED),
    roomId: room.id,
    tileMap: room,
    phase: 'playing',
    player: createPlayerState(room.playerSpawn),
    enemies: [],
    gears: [],
    crates: [],
    conveyors: [],
    projectiles: createProjectilePool(),
    clog: null,
    checkpoint: {
      x: room.checkpointPos.x,
      y: room.checkpointPos.y,
      spawnX: room.checkpointSpawn.x,
      spawnY: room.checkpointSpawn.y,
      punched: false,
      punchedAtTick: null,
      lastPunchTick: -1000,
    },
    stats: createStats(),
    receipt: null,
    ...overrides,
  };
}

/**
 * Stable deterministic hash of every gameplay-relevant field in WorldState.
 * Used for same-seed / replay equality checks.
 */
export function stateHash(world: WorldState): string {
  return JSON.stringify({
    tick: world.tick,
    time: world.time,
    rng: world.rng.state,
    roomId: world.roomId,
    phase: world.phase,
    player: world.player,
    enemies: world.enemies,
    gears: world.gears,
    crates: world.crates,
    conveyors: world.conveyors,
    projectiles: world.projectiles,
    clog: world.clog,
    checkpoint: world.checkpoint,
    stats: world.stats,
    receipt: world.receipt,
  });
}
