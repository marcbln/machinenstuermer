# Data Model & Shared Contracts: Phase 0 — Kinetic Graybox Prototype

**Feature**: `001-phase0-kinetic-prototype`
**Date**: 2026-12-24
**Main type file**: `src/sim/types.ts` (pure TypeScript; zero PixiJS/DOM imports)

## Coordinate & Unit Conventions

- World and render logical units are pixels; logical viewport is `480×270` (`src/core/constants.ts`).
- Simulation time advances in fixed steps of `FIXED_DT = 1/60` seconds.
- `TileMap` origin is top-left `(0, 0)`; tile `(tx, ty)` covers `[tx*tileSize, (tx+1)*tileSize) × [ty*tileSize, (ty+1)*tileSize)`.
- Entity positions (`x`, `y`) are **center points** of their AABB or circle unless noted; `width`/`height` are full extents, `radius` for circle entities.
- Velocities are in pixels per second; angles in radians. Positive `y` points down.
- `InputSnapshot.aimX/aimY` and `moveX/moveY` are signed normalized components in `[-1, 1]`; keyboard snaps to `-1/0/1`.

## Enumerations

```ts
export type Era = '2026' | '2089'; // Phase 0 uses '2026'; '2089' reserved
export type WeaponId = 'rivet' | 'pile_driver' | 'rail' | 'echo'; // Phase 0 active: 'pile_driver'
export type GamePhase = 'playing' | 'receipt';
export type TileId = 0 | 1 | 2 | 3 | 4; // 0 empty, 1 solid, 2 one-way, 3 slope-up-right, 4 slope-up-left
export type EnemyKind = 'turret' | 'drone';
export type EnemyMode = 'active' | 'stunned' | 'dead';
export type GearMode = 'spinning' | 'jammed' | 'exploding' | 'destroyed';
export type ClogPhase = 'flying' | 'returning' | 'jammed' | 'spent';
export type GrapplePhase = 'idle' | 'extending' | 'attached' | 'retracting' | 'yanking';
export type ProjectileOwner = 'player' | 'enemy';
export type ProjectileKind = 'pellet' | 'enemy_bolt';
export type ReceiptRank = 'S' | 'A' | 'B' | 'C';
```

## Core Interfaces

### `Vec2`

```ts
export interface Vec2 { x: number; y: number; }
```

### `InputSnapshot`

Produced once per fixed simulation tick by `src/core/input.ts`; holds latched press edges so short taps are never lost between ticks.

```ts
export interface InputSnapshot {
  moveX: number;      // -1..1
  moveY: number;      // -1..1 (reserved; primary vertical is jump)
  aimX: number;       // -1..1 (or last nonzero aim)
  aimY: number;       // -1..1
  fire: boolean;      // held
  jump: boolean;      // held (variable height)
  dash: boolean;      // held
  clog: boolean;      // held
  grapple: boolean;   // held
  lockAim: boolean;   // hold to lock aim direction while moving
  jumpPressed: boolean;    // rising-edge latch cleared after tick
  dashPressed: boolean;    // rising-edge latch
  clogPressed: boolean;    // rising-edge latch
  grapplePressed: boolean; // rising-edge latch
  interactPressed?: boolean; // rising-edge latch (Phase 0: Enter near the punch-clock checkpoint)
}
```

### `RngState` (from `src/core/rng.ts`)

```ts
export interface RngState { state: number; } // uint32 internal PRNG state
```

### `TileMap`

Static geometry plus room spawn metadata for `src/data/stages/room0.ts`.

```ts
export interface TileMap {
  id: string;
  widthTiles: number;
  heightTiles: number;
  tileSize: number;              // 16 px for Phase 0
  tiles: Uint8Array;             // row-major, length widthTiles * heightTiles, values TileId
  playerSpawn: Vec2;             // center point
  checkpointPos: Vec2;           // punch-clock interaction point
  checkpointSpawn: Vec2;         // respawn point near checkpoint
  grappleAnchors: Vec2[];        // static anchor centers
  conveyorDefs: ConveyorDef[];
  gearDefs: GearDef[];
  enemyDefs: EnemyDef[];
  crateDefs: CrateDef[];
}

export interface ConveyorDef { x: number; y: number; width: number; height: number; dirX: -1 | 1; speed: number; }
export interface GearDef { x: number; y: number; radius: number; teeth: number; angularSpeed: number; }
export interface EnemyDef { kind: EnemyKind; x: number; y: number; yankable?: boolean; }
export interface CrateDef { x: number; y: number; width: number; height: number; hp: number; }
```

### `PlayerState`

```ts
export interface GrappleState {
  phase: GrapplePhase;
  dirX: number; dirY: number;      // normalized aim during extend
  tipX: number; tipY: number;      // chain tip position
  anchorIndex: number | null;      // index into TileMap.grappleAnchors
  anchorX: number; anchorY: number;
  targetEnemyId: number | null;    // yank target
  length: number;                  // current rope length when attached
  maxLength: number;
  retractSpeed: number;
  cooldown: number;                // seconds remaining before next attach
}

export interface PlayerState {
  id: 0 | 1;                       // Phase 0: 0 (P1)
  x: number; y: number;            // center
  vx: number; vy: number;
  width: number; height: number;
  facing: -1 | 1;                  // horizontal facing
  aimX: number; aimY: number;      // normalized aim direction
  grounded: boolean;
  onOneWay: boolean;
  crouched: boolean;               // Contra-style duck; shrinks to CROUCH_HEIGHT (12), crawls slowly (CROUCH_SPEED 42) on Down+Left/Right, can pop-jump with headroom
  coyoteTimer: number;             // seconds remaining
  jumpBufferTimer: number;         // seconds remaining
  jumpHeld: boolean;
  dashTimer: number;               // active dash seconds remaining
  dashCooldown: number;
  dashDirX: number; dashDirY: number;
  dashDeflectActive: boolean;      // true during active deflection window
  health: number; maxHealth: number;
  armor: number;
  invulnTimer: number;
  alive: boolean;
  respawnTimer: number;
  weapon: WeaponId;                // Phase 0: 'pile_driver'
  fireCooldown: number;
  clogState: 'ready' | 'active' | 'returning' | 'cooldown';
  clogCooldown: number;
  grapple: GrappleState;
}
```

### `ProjectileState` (pooled)

Player shotgun pellets and enemy test-turret bolts share a fixed-capacity pool with an `active` flag.

```ts
export interface ProjectileState {
  id: number;
  active: boolean;
  owner: ProjectileOwner;
  kind: ProjectileKind;
  x: number; y: number;            // center
  prevX: number; prevY: number;    // for interpolation/debug
  vx: number; vy: number;
  radius: number;
  damage: number;
  life: number;                    // seconds remaining
  deflected: boolean;              // dash-deflected, cannot hurt player
}
```

### `CrateState`

```ts
export interface CrateState {
  id: number;
  x: number; y: number;            // center
  width: number; height: number;
  hp: number; maxHp: number;
  hitFlash: number;                // seconds remaining (sim-visible feedback timer)
  destroyed: boolean;
}
```

### `EnemyState`

```ts
export interface EnemyState {
  id: number;
  kind: EnemyKind;                 // 'turret' | 'drone' (drone is light/yankable target)
  x: number; y: number;            // center
  vx: number; vy: number;
  width: number; height: number;
  hp: number; maxHp: number;
  facing: -1 | 1;
  mode: EnemyMode;
  aimX: number; aimY: number;
  fireTimer: number;               // seconds until next shot
  fireInterval: number;
  hitFlash: number;
  yankable: boolean;
  yankedBy: 0 | 1 | null;          // player id currently yanking, if any
}
```

### `GearObstacle`

```ts
export interface GearObstacle {
  id: number;
  x: number; y: number;            // center
  radius: number;
  teeth: number;
  angle: number;                   // radians, advances while spinning
  angularSpeed: number;            // rad/s
  mode: GearMode;
  jamTimer: number;                // seconds remaining in jam before chain explosion
  jamDuration: number;             // full jam time (0.9–1.2 s)
  explosionRadius: number;
  explosionDamage: number;
  explosionTimer: number;          // short detonation FX window before 'destroyed'
  hitFlash: number;
}
```

### `ClogProjectile`

```ts
export interface ClogProjectile {
  id: number;
  ownerId: 0 | 1;
  x: number; y: number;            // center
  prevX: number; prevY: number;
  vx: number; vy: number;
  radius: number;
  angle: number;
  angularVel: number;
  bounces: number;
  phase: ClogPhase;
  lifeTimer: number;               // bounded flight time; returns/reset when expired
  jammedGearId: number | null;
  hitCooldown: number;             // prevents multi-hit jitter against same body
}
```

### `ConveyorState`

```ts
export interface ConveyorState {
  id: number;
  x: number; y: number;            // center of conveyor surface AABB
  width: number; height: number;
  dirX: -1 | 1;
  speed: number;                   // px/s applied to grounded entities
  active: boolean;
}
```

### `CheckpointState`

The punch clock only fires when the player is alive, within `CHECKPOINT_TUNING.interactRadius` of `(x, y)`, the repunch cooldown has elapsed, **and** `InputSnapshot.interactPressed` is true on that tick (explicit interaction; proximity alone never punches).

```ts
export interface CheckpointState {
  x: number; y: number;            // center of punch-clock interaction
  spawnX: number; spawnY: number;  // respawn center
  punched: boolean;
  punchedAtTick: number | null;
  lastPunchTick: number;           // for re-punch cooldown/feedback
}
```

### `RunStats`

```ts
export interface RunStats {
  ticksTotal: number;
  ticksAlive: number;              // player alive ticks → Uptime %
  cratesDestroyed: number;
  turretsDestroyed: number;        // enemy turrets killed
  gearsDestroyed: number;
  yankedTargets: number;
  deaths: number;
  shotsFired: number;
  damageDealt: number;
  damageTaken: number;
}
```

### `ReceiptSnapshot`

```ts
export interface ReceiptSnapshot {
  roomId: string;
  tick: number;
  elapsedMs: number;
  uptimePct: number;               // 0–100, ticksAlive / ticksTotal
  systemLatencyMs: number;         // deterministic metric (e.g., run time / response proxy)
  downtimeCreated: number;         // deterministic Downtime score
  estimatedDamageEur: number;      // Estimated Damage (€) from destroyed hardware
  cratesDestroyed: number;
  turretsDestroyed: number;
  gearsDestroyed: number;
  yankedTargets: number;
  deaths: number;
  rank: ReceiptRank;
}
```

### `WorldState`

Top-level pure simulation state passed to `step(world, input, FIXED_DT)` and consumed read-only by the renderer.

```ts
export interface WorldState {
  tick: number;                    // fixed steps elapsed
  time: number;                    // seconds = tick * FIXED_DT
  rng: RngState;                   // deterministic PRNG state
  roomId: string;
  tileMap: TileMap;
  phase: GamePhase;
  player: PlayerState;
  enemies: EnemyState[];
  gears: GearObstacle[];
  crates: CrateState[];
  conveyors: ConveyorState[];
  projectiles: ProjectileState[];  // fixed-capacity pool; inactive slots reused
  clog: ClogProjectile | null;
  checkpoint: CheckpointState;
  stats: RunStats;
  receipt: ReceiptSnapshot | null;
}
```

## Invariants

1. `FIXED_DT = 1 / 60`; `WorldState.time` and all timers are advanced only by fixed steps, never wall-clock time.
2. Simulation randomness uses only `WorldState.rng` through `src/core/rng.ts`; `Math.random()` is forbidden in `src/sim/` and `src/data/`.
3. `src/sim/types.ts` imports only pure TypeScript modules (`src/core/rng.ts` type only); it must never import PixiJS or DOM types.
4. Player and entity AABBs never overlap solid tiles after collision resolution; `step` must be idempotent across save/restore of `WorldState` (no hidden mutable module globals).
5. Projectile pool slots with `active === false` are skipped by simulation and renderer; active slots are recycled, never grown unbounded.
6. A gear in `jammed` mode cannot be jammed again until `destroyed`; a clog that has jamming duty cannot be duplicated.
7. Destruction increments `RunStats` exactly once per entity; `ReceiptSnapshot` is derived from `RunStats` and never mutates gameplay state.
8. `ReceiptSnapshot.uptimePct` is clamped `[0, 100]`; receipt counts match `RunStats` at snapshot time.
9. `GrappleState.phase === 'idle'` implies no residual anchor/target IDs from a prior attach.
10. `PlayerState.dashDeflectActive` is true only during active dash frames; deflected projectiles set `deflected = true` and cannot damage the player.
