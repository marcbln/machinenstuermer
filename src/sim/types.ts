/**
 * Shared simulation contracts for machinenstuermer Phase 0.
 *
 * PURE MODULE: no PixiJS, no DOM/browser APIs.
 * Coordinate convention: entity (x, y) is the CENTER of its AABB or circle,
 * width/height are full extents, velocities are px/s, angles are radians,
 * and TileMap origin is top-left (0, 0).
 */

import type { RngState } from '../core/rng';

// ---------------------------------------------------------------------------
// Enumerations
// ---------------------------------------------------------------------------

export type Era = '2026' | '2089';

/** Weapons reserved by the design; Phase 0 uses 'pile_driver'. */
export type WeaponId = 'rivet' | 'pile_driver' | 'rail' | 'echo';

export type GamePhase = 'playing' | 'receipt';

/** 0 empty, 1 solid, 2 one-way ledge, 3 slope-up-right, 4 slope-up-left. */
export type TileId = 0 | 1 | 2 | 3 | 4;

export type EnemyKind = 'turret' | 'drone';
export type EnemyMode = 'active' | 'stunned' | 'dead';

export type GearMode = 'spinning' | 'jammed' | 'exploding' | 'destroyed';

export type ClogPhase = 'flying' | 'returning' | 'jammed' | 'spent';

export type GrapplePhase =
  | 'idle'
  | 'extending'
  | 'attached'
  | 'retracting'
  | 'yanking';

export type ProjectileOwner = 'player' | 'enemy';
export type ProjectileKind = 'pellet' | 'enemy_bolt';

export type ReceiptRank = 'S' | 'A' | 'B' | 'C';

// ---------------------------------------------------------------------------
// Basic math & input helpers
// ---------------------------------------------------------------------------

export interface Vec2 {
  x: number;
  y: number;
}

/**
 * One fixed-tick input snapshot produced by src/core/input.ts.
 * Held booleans describe current state; *Pressed booleans are latched
 * rising edges cleared after the tick consumes them.
 */
export interface InputSnapshot {
  moveX: number; // -1..1
  moveY: number; // -1..1
  aimX: number; // -1..1
  aimY: number; // -1..1
  fire: boolean;
  jump: boolean;
  dash: boolean;
  clog: boolean;
  grapple: boolean;
  lockAim: boolean;
  jumpPressed: boolean;
  dashPressed: boolean;
  clogPressed: boolean;
  grapplePressed: boolean;
  /** Rising-edge latch; input layer clears after the tick consumes it; Phase 0: Enter near the punch clock. */
  interactPressed?: boolean;
}

// ---------------------------------------------------------------------------
// TileMap and static room spawn metadata
// ---------------------------------------------------------------------------

export interface ConveyorDef {
  x: number;
  y: number;
  width: number;
  height: number;
  dirX: -1 | 1;
  speed: number;
}

export interface GearDef {
  x: number;
  y: number;
  radius: number;
  teeth: number;
  angularSpeed: number;
}

export interface EnemyDef {
  kind: EnemyKind;
  x: number;
  y: number;
  yankable?: boolean;
}

export interface CrateDef {
  x: number;
  y: number;
  width: number;
  height: number;
  hp: number;
}

export interface TileMap {
  id: string;
  widthTiles: number;
  heightTiles: number;
  tileSize: number;
  /** Row-major, length widthTiles * heightTiles, values are TileId. */
  tiles: Uint8Array;
  playerSpawn: Vec2;
  checkpointPos: Vec2;
  checkpointSpawn: Vec2;
  grappleAnchors: Vec2[];
  conveyorDefs: ConveyorDef[];
  gearDefs: GearDef[];
  enemyDefs: EnemyDef[];
  crateDefs: CrateDef[];
}

// ---------------------------------------------------------------------------
// Player & grapple
// ---------------------------------------------------------------------------

export interface GrappleState {
  phase: GrapplePhase;
  dirX: number;
  dirY: number;
  tipX: number;
  tipY: number;
  /** Index into TileMap.grappleAnchors when attached to a static anchor. */
  anchorIndex: number | null;
  anchorX: number;
  anchorY: number;
  /** Enemy id when yanking a light target. */
  targetEnemyId: number | null;
  /** Current rope length when attached. */
  length: number;
  maxLength: number;
  retractSpeed: number;
  cooldown: number;
}

export interface PlayerState {
  id: 0 | 1;
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  facing: -1 | 1;
  aimX: number;
  aimY: number;
  grounded: boolean;
  onOneWay: boolean;
  /** Contra-style duck/crawl (height shrinks to CROUCH_HEIGHT, feet anchored). */
  crouched: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  jumpHeld: boolean;
  dashTimer: number;
  dashCooldown: number;
  dashDirX: number;
  dashDirY: number;
  dashDeflectActive: boolean;
  health: number;
  maxHealth: number;
  armor: number;
  invulnTimer: number;
  alive: boolean;
  respawnTimer: number;
  weapon: WeaponId;
  fireCooldown: number;
  clogState: 'ready' | 'active' | 'returning' | 'cooldown';
  clogCooldown: number;
  grapple: GrappleState;
}

// ---------------------------------------------------------------------------
// Projectiles, crates, enemies, gears, clog, conveyors, checkpoint
// ---------------------------------------------------------------------------

export interface ProjectileState {
  id: number;
  active: boolean;
  owner: ProjectileOwner;
  kind: ProjectileKind;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  /** Seconds remaining before automatic deactivation. */
  life: number;
  deflected: boolean;
}

export interface CrateState {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  hp: number;
  maxHp: number;
  hitFlash: number;
  destroyed: boolean;
}

export interface EnemyState {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  hp: number;
  maxHp: number;
  facing: -1 | 1;
  mode: EnemyMode;
  aimX: number;
  aimY: number;
  fireTimer: number;
  fireInterval: number;
  hitFlash: number;
  yankable: boolean;
  yankedBy: 0 | 1 | null;
}

export interface GearObstacle {
  id: number;
  x: number;
  y: number;
  radius: number;
  teeth: number;
  angle: number;
  angularSpeed: number;
  mode: GearMode;
  jamTimer: number;
  jamDuration: number;
  explosionRadius: number;
  explosionDamage: number;
  explosionTimer: number;
  hitFlash: number;
}

export interface ClogProjectile {
  id: number;
  ownerId: 0 | 1;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  radius: number;
  angle: number;
  angularVel: number;
  bounces: number;
  phase: ClogPhase;
  /** Bounded flight timer; expires to return/reset the clog. */
  lifeTimer: number;
  jammedGearId: number | null;
  hitCooldown: number;
}

export interface ConveyorState {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  dirX: -1 | 1;
  speed: number;
  active: boolean;
}

export interface CheckpointState {
  x: number;
  y: number;
  spawnX: number;
  spawnY: number;
  punched: boolean;
  punchedAtTick: number | null;
  lastPunchTick: number;
}

// ---------------------------------------------------------------------------
// Stats, receipt, and top-level world
// ---------------------------------------------------------------------------

export interface RunStats {
  ticksTotal: number;
  ticksAlive: number;
  cratesDestroyed: number;
  turretsDestroyed: number;
  gearsDestroyed: number;
  yankedTargets: number;
  deaths: number;
  shotsFired: number;
  damageDealt: number;
  damageTaken: number;
}

export interface ReceiptSnapshot {
  roomId: string;
  tick: number;
  elapsedMs: number;
  uptimePct: number;
  systemLatencyMs: number;
  downtimeCreated: number;
  estimatedDamageEur: number;
  cratesDestroyed: number;
  turretsDestroyed: number;
  gearsDestroyed: number;
  yankedTargets: number;
  deaths: number;
  rank: ReceiptRank;
}

export interface WorldState {
  tick: number;
  time: number;
  rng: RngState;
  roomId: string;
  tileMap: TileMap;
  phase: GamePhase;
  player: PlayerState;
  enemies: EnemyState[];
  gears: GearObstacle[];
  crates: CrateState[];
  conveyors: ConveyorState[];
  /** Fixed-capacity pool; inactive slots are reused. */
  projectiles: ProjectileState[];
  clog: ClogProjectile | null;
  checkpoint: CheckpointState;
  stats: RunStats;
  receipt: ReceiptSnapshot | null;
}
