/**
 * Fixed-step simulation orchestrator (60 Hz, FIXED_DT = 1/60).
 *
 * PURE MODULE: no PixiJS/DOM imports, no wall-clock time, no hidden mutable
 * module globals. `step` advances player, grapple, enemies, weapons, sabotage,
 * timers, stats, and checkpoint receipt capture in deterministic order.
 */

import { FIXED_DT, PHASE0_SEED } from '../core/constants';
import { createRng } from '../core/rng';
import { CHECKPOINT_TUNING } from '../data/tuning';
import { PROJECTILE_POOL_CAPACITY } from '../data/weapons';
import { createRoom0, ROOM0_ID } from '../data/stages/room0';
import { tickDestructibleTimers } from './damage';
import { createEnemies, updateEnemies } from './enemies';
import { updateGrapple } from './grapple';
import { createPlayerState, updatePlayer } from './player';
import { buildReceipt, createStats } from './receipt';
import { createGears, updateSabotage } from './sabotage';
import { createProjectilePool, updateWeapons } from './weapons';
import type {
  ConveyorDef,
  ConveyorState,
  CrateDef,
  CrateState,
  InputSnapshot,
  WorldState,
} from './types';

function createConveyors(defs: readonly ConveyorDef[]): ConveyorState[] {
  return defs.map((def, idx) => ({
    id: idx + 1,
    x: def.x,
    y: def.y,
    width: def.width,
    height: def.height,
    dirX: def.dirX,
    speed: def.speed,
    active: true,
  }));
}

function createCrates(defs: readonly CrateDef[]): CrateState[] {
  return defs.map((def, idx) => ({
    id: idx + 1,
    x: def.x,
    y: def.y,
    width: def.width,
    height: def.height,
    hp: def.hp,
    maxHp: def.hp,
    hitFlash: 0,
    destroyed: false,
  }));
}

/**
 * Create a fresh deterministic Phase 0 world.
 * @param seed deterministic PRNG seed (defaults to PHASE0_SEED)
 * @param roomId room identifier (Phase 0 supports 'room0')
 */
export function createWorld(
  seed: number = PHASE0_SEED,
  roomId: string = ROOM0_ID,
): WorldState {
  const room = createRoom0();
  room.id = roomId;
  const rng = createRng(seed);
  return {
    tick: 0,
    time: 0,
    rng,
    roomId,
    tileMap: room,
    phase: 'playing',
    player: createPlayerState(room.playerSpawn),
    enemies: createEnemies(room.enemyDefs),
    gears: createGears(room.gearDefs),
    crates: createCrates(room.crateDefs),
    conveyors: createConveyors(room.conveyorDefs),
    projectiles: createProjectilePool(PROJECTILE_POOL_CAPACITY),
    clog: null,
    checkpoint: {
      x: room.checkpointPos.x,
      y: room.checkpointPos.y,
      spawnX: room.checkpointSpawn.x,
      spawnY: room.checkpointSpawn.y,
      punched: false,
      punchedAtTick: null,
      lastPunchTick: -1_000_000,
    },
    stats: createStats(),
    receipt: null,
  };
}

// Imported lazily via alias to keep createWorld readable without a cycle.
export { createPlayerState };

/**
 * Reset a world in place to a pristine room state (preserves object identity).
 */
export function resetWorld(
  world: WorldState,
  seed: number = PHASE0_SEED,
): WorldState {
  const fresh = createWorld(seed, world.roomId);
  Object.assign(world, fresh);
  return world;
}

/** Try to punch the checkpoint on explicit interact while alive and in reach. */
function tryPunchCheckpoint(
  world: WorldState,
  input: InputSnapshot,
): boolean {
  if (input.interactPressed !== true) return false;
  const player = world.player;
  if (!player.alive) return false;
  const cp = world.checkpoint;
  const dx = player.x - cp.x;
  const dy = player.y - cp.y;
  if (Math.hypot(dx, dy) > CHECKPOINT_TUNING.interactRadius) return false;
  if (
    world.tick - cp.lastPunchTick <
    CHECKPOINT_TUNING.repunchCooldownTicks
  ) {
    return false;
  }
  cp.punched = true;
  cp.punchedAtTick = world.tick;
  cp.lastPunchTick = world.tick;
  world.receipt = buildReceipt(world);
  world.phase = 'receipt';
  return true;
}

/**
 * Advance the simulation by exactly one fixed tick (FIXED_DT).
 *
 * `dt` is accepted for call-site compatibility with fixed-step loops but the
 * simulation always advances at FIXED_DT so variable frame deltas never enter
 * gameplay state.
 */
export function step(
  world: WorldState,
  input: InputSnapshot,
  dt: number = FIXED_DT,
): WorldState {
  void dt;
  const h = FIXED_DT;

  updatePlayer(world, input, h);
  updateGrapple(world, input, h);
  updateEnemies(world, h);
  updateWeapons(world, input, h);
  updateSabotage(world, input, h);
  tickDestructibleTimers(world, h);

  world.tick += 1;
  world.time = world.tick * h;
  world.stats.ticksTotal += 1;
  if (world.player.alive) world.stats.ticksAlive += 1;

  if (world.player.alive) {
    tryPunchCheckpoint(world, input);
  }
  return world;
}
