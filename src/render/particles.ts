/**
 * Pooled particle infrastructure for machinenstuermer (PixiJS v8).
 *
 * Five fixed-capacity systems share recycled `Particle` slots inside
 * `ParticleContainer`s:
 *   - casings (brass shell casings that bounce and settle)
 *   - sparks  (additive hot spark bursts)
 *   - shards  (glass/metal debris)
 *   - smoke   (drifting smoke / toner puffs; keep BELOW the bullet layer)
 *   - snow    (ambient drifting pixel snow; place in the foreground layer)
 *
 * No slot is ever added/removed after construction and update performs zero
 * allocations, so the pools can never grow or churn the GC.
 */

import { Particle, ParticleContainer, Rectangle } from 'pixi.js';
import type { Texture } from 'pixi.js';
import { VIEW_H, VIEW_W, WINTER_2026_PALETTE } from '../core/constants';
import { createRng, nextFloat, nextRange } from '../core/rng';
import type { RngState } from '../core/rng';
import { getTextures } from './textures';
import type { ProceduralTextures } from './textures';

const P = WINTER_2026_PALETTE;

export type ParticleKind = 'casing' | 'spark' | 'snow' | 'shard' | 'smoke';

/** Fixed pool capacities (never grown at runtime). */
export const PARTICLE_CAPACITIES = {
  casing: 64,
  spark: 192,
  snow: 220,
  shard: 96,
  smoke: 64,
} as const satisfies Record<ParticleKind, number>;

export const DEFAULT_PARTICLE_SEED = 0x2026_5a0c;
const TAU = Math.PI * 2;

export interface ParticleTextures {
  readonly casing: Texture;
  readonly spark: Texture;
  readonly snow: Texture;
  readonly shard: Texture;
  readonly smoke: Texture;
}

/** Pull the five particle sprites from the procedural atlas registry. */
export function particleTexturesFromAtlas(atlas: ProceduralTextures): ParticleTextures {
  return {
    casing: atlas.get('particle_casing'),
    spark: atlas.get('particle_spark'),
    snow: atlas.get('particle_snow'),
    shard: atlas.get('particle_shard'),
    smoke: atlas.get('particle_smoke'),
  };
}

export interface ParticleSystemOptions {
  /** Defaults to the procedural atlas from `getTextures()`. */
  textures?: ParticleTextures;
  /** Logical view dimensions used for snow wrapping. */
  width?: number;
  height?: number;
  /** Deterministic seed for FX randomness. */
  seed?: number;
  /** Continuous snow emission in particles/second (0 disables; default 0). */
  snowRate?: number;
  /** Snow particles spawned immediately at creation (default 0; disabled). */
  snowPrefill?: number;
}

export interface CasingSpawnOptions {
  floorY?: number;
  life?: number;
  bounces?: number;
  spin?: number;
}

export interface SparkSpawnOptions {
  color?: number;
  life?: number;
  gravity?: number;
  drag?: number;
  scaleEnd?: number;
}

export interface SparkBurstOptions {
  count?: number;
  speed?: number;
  life?: number;
  color?: number;
  colors?: readonly number[];
  gravity?: number;
  spreadX?: number;
  spreadY?: number;
}

export interface ShardSpawnOptions {
  color?: number;
  floorY?: number;
  bounces?: number;
  life?: number;
  spin?: number;
  gravity?: number;
}

export interface ShardBurstOptions {
  count?: number;
  speed?: number;
  color?: number;
  colors?: readonly number[];
  floorY?: number;
  life?: number;
  gravity?: number;
}

export interface SmokeSpawnOptions {
  color?: number;
  life?: number;
  rise?: number;
  driftX?: number;
  scaleStart?: number;
  scaleEnd?: number;
  alpha?: number;
}

export interface SnowSpawnOptions {
  /** Spawn along the top edge (used by the continuous emitter). */
  fromTop?: boolean;
}

export interface ParticleKindStats {
  active: number;
  capacity: number;
}

export interface ParticleStats {
  casing: ParticleKindStats;
  spark: ParticleKindStats;
  snow: ParticleKindStats;
  shard: ParticleKindStats;
  smoke: ParticleKindStats;
  totalActive: number;
  totalCapacity: number;
}

export interface ParticleSystem {
  /**
   * Containers to add to the renderer's layers:
   * - casings/shards -> decal or fx layer
   * - smoke -> fx layer (must sit BELOW bulletLayer)
   * - sparks -> fx layer (additive)
   * - snow -> foregroundParallax layer
   */
  readonly containers: {
    readonly casings: ParticleContainer<Particle>;
    readonly sparks: ParticleContainer<Particle>;
    readonly shards: ParticleContainer<Particle>;
    readonly smoke: ParticleContainer<Particle>;
    readonly snow: ParticleContainer<Particle>;
  };
  readonly textures: ParticleTextures;
  readonly width: number;
  readonly height: number;

  spawnCasing(x: number, y: number, vx: number, vy: number, options?: CasingSpawnOptions): boolean;
  spawnSpark(x: number, y: number, vx: number, vy: number, options?: SparkSpawnOptions): boolean;
  spawnSparkBurst(x: number, y: number, options?: SparkBurstOptions): number;
  spawnShard(x: number, y: number, vx: number, vy: number, options?: ShardSpawnOptions): boolean;
  spawnShardBurst(x: number, y: number, options?: ShardBurstOptions): number;
  spawnSmoke(x: number, y: number, options?: SmokeSpawnOptions): boolean;
  spawnSnow(count?: number, options?: SnowSpawnOptions): number;

  /** Deactivate every slot of one kind, or all kinds when omitted. */
  clear(kind?: ParticleKind): void;
  /** Advance particle physics. Allocation-free. */
  update(dt: number): void;
  /** Snapshot of active/capacity counts for QA and perf HUD. */
  getStats(): ParticleStats;
  activeCount(kind: ParticleKind): number;
  setSnowRate(rate: number): void;
  /** Clear everything, reset time/emitters, and optionally re-seed the RNG. */
  reset(seed?: number): void;
  destroy(): void;
}

// ---------------------------------------------------------------------------
// Internal slot storage
// ---------------------------------------------------------------------------

interface Slot {
  readonly particle: Particle;
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotation: number;
  vRot: number;
  scaleStart: number;
  scaleEnd: number;
  scale: number;
  alphaStart: number;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
  drag: number;
  /** `Number.POSITIVE_INFINITY` means no floor collision. */
  floorY: number;
  bounces: number;
  color: number;
  // Ambient snow fields.
  swayAmp: number;
  swayFreq: number;
  phase: number;
  fallSpeed: number;
}

interface SlotPool {
  readonly slots: Slot[];
  readonly capacity: number;
  cursor: number;
  active: number;
}

interface PoolBundle {
  container: ParticleContainer<Particle>;
  pool: SlotPool;
}

function createSlot(particle: Particle): Slot {
  return {
    particle,
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    rotation: 0,
    vRot: 0,
    scaleStart: 1,
    scaleEnd: 1,
    scale: 1,
    alphaStart: 1,
    alpha: 1,
    life: 0,
    maxLife: 1,
    gravity: 0,
    drag: 0,
    floorY: Number.POSITIVE_INFINITY,
    bounces: 0,
    color: 0xffffff,
    swayAmp: 0,
    swayFreq: 0,
    phase: 0,
    fallSpeed: 0,
  };
}

function createPoolBundle(
  texture: Texture,
  capacity: number,
  width: number,
  height: number,
  rotationDynamic: boolean,
): PoolBundle {
  const container = new ParticleContainer<Particle>({
    texture,
    boundsArea: new Rectangle(-16, -16, width + 32, height + 32),
    dynamicProperties: {
      position: true,
      rotation: rotationDynamic,
      vertex: true,
      color: true,
    },
    roundPixels: true,
  });

  const particles: Particle[] = [];
  const slots: Slot[] = [];
  for (let i = 0; i < capacity; i++) {
    const particle = new Particle({
      texture,
      anchorX: 0.5,
      anchorY: 0.5,
      x: -100,
      y: -100,
      scaleX: 0,
      scaleY: 0,
      alpha: 0,
    });
    particles.push(particle);
    slots.push(createSlot(particle));
  }
  // Added once at construction; slots are recycled in place from here on.
  container.addParticle(...particles);

  return {
    container,
    pool: { slots, capacity, cursor: 0, active: 0 },
  };
}

function acquireSlot(pool: SlotPool): Slot | null {
  const count = pool.capacity;
  const slots = pool.slots;
  for (let i = 0; i < count; i++) {
    const index = (pool.cursor + i) % count;
    const slot = slots[index];
    if (!slot) continue;
    if (!slot.active) {
      pool.cursor = (index + 1) % count;
      slot.active = true;
      pool.active += 1;
      return slot;
    }
  }
  return null;
}

function deactivateSlot(pool: SlotPool, slot: Slot): void {
  if (!slot.active) return;
  slot.active = false;
  pool.active = Math.max(0, pool.active - 1);
  const particle = slot.particle;
  particle.alpha = 0;
  particle.scaleX = 0;
  particle.scaleY = 0;
}

function syncParticle(slot: Slot): void {
  const particle = slot.particle;
  particle.x = Math.round(slot.x);
  particle.y = Math.round(slot.y);
  particle.rotation = slot.rotation;
  particle.scaleX = slot.scale;
  particle.scaleY = slot.scale;
  particle.tint = slot.color;
  particle.alpha = slot.alpha;
}

function resetSlot(slot: Slot): void {
  slot.active = false;
  slot.x = 0;
  slot.y = 0;
  slot.vx = 0;
  slot.vy = 0;
  slot.rotation = 0;
  slot.vRot = 0;
  slot.scaleStart = 1;
  slot.scaleEnd = 1;
  slot.scale = 1;
  slot.alphaStart = 1;
  slot.alpha = 1;
  slot.life = 0;
  slot.maxLife = 1;
  slot.gravity = 0;
  slot.drag = 0;
  slot.floorY = Number.POSITIVE_INFINITY;
  slot.bounces = 0;
  slot.color = 0xffffff;
  slot.swayAmp = 0;
  slot.swayFreq = 0;
  slot.phase = 0;
  slot.fallSpeed = 0;
  const particle = slot.particle;
  particle.x = -100;
  particle.y = -100;
  particle.rotation = 0;
  particle.scaleX = 0;
  particle.scaleY = 0;
  particle.alpha = 0;
}

function clampDt(dt: number): number {
  if (!Number.isFinite(dt) || dt <= 0) return 0;
  return dt > 0.05 ? 0.05 : dt;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createParticleSystem(options: ParticleSystemOptions = {}): ParticleSystem {
  const textures = options.textures ?? particleTexturesFromAtlas(getTextures());
  const width = options.width ?? VIEW_W;
  const height = options.height ?? VIEW_H;

  const rng: RngState = createRng(options.seed ?? DEFAULT_PARTICLE_SEED);
  const initialSeed = options.seed ?? DEFAULT_PARTICLE_SEED;

  const casingBundle = createPoolBundle(textures.casing, PARTICLE_CAPACITIES.casing, width, height, true);
  const sparkBundle = createPoolBundle(textures.spark, PARTICLE_CAPACITIES.spark, width, height, true);
  const shardBundle = createPoolBundle(textures.shard, PARTICLE_CAPACITIES.shard, width, height, true);
  const smokeBundle = createPoolBundle(textures.smoke, PARTICLE_CAPACITIES.smoke, width, height, true);
  const snowBundle = createPoolBundle(textures.snow, PARTICLE_CAPACITIES.snow, width, height, false);

  // Sparks read best as additive hot embers.
  sparkBundle.container.blendMode = 'add';

  let time = 0;
  let snowRate = Math.max(0, options.snowRate ?? 0);
  let snowAccumulator = 0;
  let destroyed = false;

  // -------------------------------------------------------------------------
  // Snow internals
  // -------------------------------------------------------------------------

  const spawnSnowSlot = (fromTop: boolean): boolean => {
    const pool = snowBundle.pool;
    const slot = acquireSlot(pool);
    if (!slot) return false;

    const x = nextRange(rng, -4, width + 4);
    const y = fromTop ? nextRange(rng, -4, 0) : nextRange(rng, -4, height);
    slot.x = x;
    slot.y = y;
    slot.vx = nextRange(rng, -18, -4);
    slot.vy = 0;
    slot.rotation = 0;
    slot.vRot = 0;
    slot.fallSpeed = nextRange(rng, 16, 38);
    slot.swayAmp = nextRange(rng, 4, 11);
    slot.swayFreq = nextRange(rng, 0.7, 1.9);
    slot.phase = nextRange(rng, 0, TAU);
    slot.scaleStart = nextRange(rng, 0.75, 1.5);
    slot.scaleEnd = slot.scaleStart;
    slot.scale = slot.scaleStart;
    slot.alphaStart = nextRange(rng, 0.55, 0.95);
    slot.alpha = slot.alphaStart;
    slot.life = 0;
    slot.maxLife = 0;
    slot.gravity = 0;
    slot.drag = 0;
    slot.floorY = Number.POSITIVE_INFINITY;
    slot.bounces = 0;
    const tintRoll = nextFloat(rng);
    slot.color = tintRoll < 0.45 ? P.snowLight : tintRoll < 0.85 ? P.snowShadow : 0xffffff;
    syncParticle(slot);
    return true;
  };

  // -------------------------------------------------------------------------
  // Spawners
  // -------------------------------------------------------------------------

  const spawnCasing: ParticleSystem['spawnCasing'] = (x, y, vx, vy, opts = {}) => {
    const pool = casingBundle.pool;
    const slot = acquireSlot(pool);
    if (!slot) return false;
    slot.x = x;
    slot.y = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.rotation = nextRange(rng, 0, TAU);
    slot.vRot = opts.spin ?? nextRange(rng, -16, 16);
    slot.scaleStart = 1;
    slot.scaleEnd = 1;
    slot.scale = 1;
    slot.alphaStart = 1;
    slot.alpha = 1;
    slot.life = opts.life ?? 1.6;
    slot.maxLife = slot.life;
    slot.gravity = 520;
    slot.drag = 0;
    slot.floorY = opts.floorY ?? Number.POSITIVE_INFINITY;
    slot.bounces = opts.bounces ?? 2;
    slot.color = P.casingBrass;
    syncParticle(slot);
    return true;
  };

  const spawnSpark: ParticleSystem['spawnSpark'] = (x, y, vx, vy, opts = {}) => {
    const pool = sparkBundle.pool;
    const slot = acquireSlot(pool);
    if (!slot) return false;
    slot.x = x;
    slot.y = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.rotation = nextRange(rng, 0, TAU);
    slot.vRot = nextRange(rng, -8, 8);
    slot.scaleStart = 1.15;
    slot.scaleEnd = opts.scaleEnd ?? 0.35;
    slot.scale = slot.scaleStart;
    slot.alphaStart = 1;
    slot.alpha = 1;
    slot.life = opts.life ?? nextRange(rng, 0.18, 0.38);
    slot.maxLife = slot.life;
    slot.gravity = opts.gravity ?? 180;
    slot.drag = opts.drag ?? 2.2;
    slot.floorY = Number.POSITIVE_INFINITY;
    slot.bounces = 0;
    slot.color = opts.color ?? (nextFloat(rng) < 0.35 ? P.muzzleWarm : P.sparkHot);
    syncParticle(slot);
    return true;
  };

  const spawnSparkBurst: ParticleSystem['spawnSparkBurst'] = (x, y, opts = {}) => {
    const count = Math.max(0, Math.floor(opts.count ?? 8));
    const baseSpeed = opts.speed ?? 130;
    let spawned = 0;
    for (let i = 0; i < count; i++) {
      const angle = nextRange(rng, 0, TAU);
      const speed = baseSpeed * nextRange(rng, 0.35, 1.15);
      const vx = Math.cos(angle) * speed * (opts.spreadX ?? 1);
      const vy = Math.sin(angle) * speed * (opts.spreadY ?? 1);
      const color =
        opts.colors && opts.colors.length > 0
          ? opts.colors[Math.floor(nextFloat(rng) * opts.colors.length) % opts.colors.length]
          : opts.color;
      if (
        spawnSpark(x + nextRange(rng, -2, 2), y + nextRange(rng, -2, 2), vx, vy, {
          color,
          life: opts.life !== undefined ? nextRange(rng, opts.life * 0.6, opts.life) : undefined,
          gravity: opts.gravity,
        })
      ) {
        spawned += 1;
      }
    }
    return spawned;
  };

  const spawnShard: ParticleSystem['spawnShard'] = (x, y, vx, vy, opts = {}) => {
    const pool = shardBundle.pool;
    const slot = acquireSlot(pool);
    if (!slot) return false;
    slot.x = x;
    slot.y = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.rotation = nextRange(rng, 0, TAU);
    slot.vRot = opts.spin ?? nextRange(rng, -12, 12);
    slot.scaleStart = 1;
    slot.scaleEnd = 1;
    slot.scale = 1;
    slot.alphaStart = 1;
    slot.alpha = 1;
    slot.life = opts.life ?? nextRange(rng, 0.6, 1.1);
    slot.maxLife = slot.life;
    slot.gravity = opts.gravity ?? 540;
    slot.drag = 0;
    slot.floorY = opts.floorY ?? Number.POSITIVE_INFINITY;
    slot.bounces = opts.bounces ?? 1;
    slot.color = opts.color ?? (nextFloat(rng) < 0.5 ? P.tileBevel : P.goggleGlass);
    syncParticle(slot);
    return true;
  };

  const spawnShardBurst: ParticleSystem['spawnShardBurst'] = (x, y, opts = {}) => {
    const count = Math.max(0, Math.floor(opts.count ?? 6));
    const baseSpeed = opts.speed ?? 110;
    let spawned = 0;
    for (let i = 0; i < count; i++) {
      const angle = nextRange(rng, -Math.PI, 0) + nextRange(rng, -0.6, 0.6);
      const speed = baseSpeed * nextRange(rng, 0.4, 1.2);
      const vx = Math.cos(angle) * speed;
      const vy = Math.sin(angle) * speed;
      const color =
        opts.colors && opts.colors.length > 0
          ? opts.colors[Math.floor(nextFloat(rng) * opts.colors.length) % opts.colors.length]
          : opts.color;
      if (
        spawnShard(x + nextRange(rng, -3, 3), y + nextRange(rng, -3, 3), vx, vy, {
          color,
          floorY: opts.floorY,
          life: opts.life !== undefined ? nextRange(rng, opts.life * 0.6, opts.life) : undefined,
          gravity: opts.gravity,
        })
      ) {
        spawned += 1;
      }
    }
    return spawned;
  };

  const spawnSmoke: ParticleSystem['spawnSmoke'] = (x, y, opts = {}) => {
    const pool = smokeBundle.pool;
    const slot = acquireSlot(pool);
    if (!slot) return false;
    slot.x = x + nextRange(rng, -2, 2);
    slot.y = y + nextRange(rng, -2, 2);
    slot.vx = opts.driftX ?? nextRange(rng, -16, 16);
    slot.vy = -(opts.rise ?? nextRange(rng, 16, 34));
    slot.rotation = nextRange(rng, 0, TAU);
    slot.vRot = nextRange(rng, -1.4, 1.4);
    slot.scaleStart = opts.scaleStart ?? nextRange(rng, 0.7, 1.0);
    slot.scaleEnd = opts.scaleEnd ?? nextRange(rng, 2.0, 3.0);
    slot.scale = slot.scaleStart;
    slot.alphaStart = opts.alpha ?? nextRange(rng, 0.45, 0.7);
    slot.alpha = slot.alphaStart;
    slot.life = opts.life ?? nextRange(rng, 0.45, 0.85);
    slot.maxLife = slot.life;
    slot.gravity = 0;
    slot.drag = 1.6;
    slot.floorY = Number.POSITIVE_INFINITY;
    slot.bounces = 0;
    slot.color = opts.color ?? (nextFloat(rng) < 0.3 ? P.smokeDim : 0x8a93ab);
    syncParticle(slot);
    return true;
  };

  const spawnSnow: ParticleSystem['spawnSnow'] = (count = 1, opts = {}) => {
    const total = Math.max(0, Math.floor(count));
    let spawned = 0;
    for (let i = 0; i < total; i++) {
      if (spawnSnowSlot(opts.fromTop ?? false)) spawned += 1;
    }
    return spawned;
  };

  // -------------------------------------------------------------------------
  // Update loops (allocation-free)
  // -------------------------------------------------------------------------

  const updateCasings = (dt: number): void => {
    const pool = casingBundle.pool;
    const slots = pool.slots;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (!s || !s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        deactivateSlot(pool, s);
        continue;
      }
      s.vy += s.gravity * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.y >= s.floorY) {
        if (s.bounces > 0 && s.vy > 40) {
          s.y = s.floorY;
          s.vy = -s.vy * 0.42;
          s.vx *= 0.55;
          s.vRot *= 0.6;
          s.bounces -= 1;
        } else {
          s.y = s.floorY;
          s.vy = 0;
          s.vx *= Math.max(0, 1 - 9 * dt);
          s.vRot = 0;
        }
      }
      s.rotation += s.vRot * dt;
      const fade = Math.min(0.25, s.maxLife * 0.3);
      s.alpha = s.life < fade ? Math.max(0, s.life / fade) : s.alphaStart;
      syncParticle(s);
    }
  };

  const updateSparks = (dt: number): void => {
    const pool = sparkBundle.pool;
    const slots = pool.slots;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (!s || !s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        deactivateSlot(pool, s);
        continue;
      }
      s.vy += s.gravity * dt;
      if (s.drag > 0) {
        const factor = Math.max(0, 1 - s.drag * dt);
        s.vx *= factor;
        s.vy *= factor;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.rotation += s.vRot * dt;
      const t = 1 - s.life / s.maxLife;
      s.scale = s.scaleStart + (s.scaleEnd - s.scaleStart) * t;
      const fadeWindow = s.maxLife * 0.5;
      s.alpha = s.life < fadeWindow ? Math.max(0, s.life / fadeWindow) * s.alphaStart : s.alphaStart;
      syncParticle(s);
    }
  };

  const updateShards = (dt: number): void => {
    const pool = shardBundle.pool;
    const slots = pool.slots;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (!s || !s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        deactivateSlot(pool, s);
        continue;
      }
      s.vy += s.gravity * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.y >= s.floorY) {
        if (s.bounces > 0 && s.vy > 45) {
          s.y = s.floorY;
          s.vy = -s.vy * 0.35;
          s.vx *= 0.6;
          s.vRot *= 0.65;
          s.bounces -= 1;
        } else {
          s.y = s.floorY;
          s.vy = 0;
          s.vx *= Math.max(0, 1 - 10 * dt);
          s.vRot = 0;
        }
      }
      s.rotation += s.vRot * dt;
      const fade = Math.min(0.3, s.maxLife * 0.35);
      s.alpha = s.life < fade ? Math.max(0, s.life / fade) : s.alphaStart;
      syncParticle(s);
    }
  };

  const updateSmoke = (dt: number): void => {
    const pool = smokeBundle.pool;
    const slots = pool.slots;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (!s || !s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        deactivateSlot(pool, s);
        continue;
      }
      const dragFactor = Math.max(0, 1 - s.drag * dt);
      s.vx *= dragFactor;
      s.vy *= dragFactor;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.rotation += s.vRot * dt;
      const t = 1 - s.life / s.maxLife;
      s.scale = s.scaleStart + (s.scaleEnd - s.scaleStart) * t;
      const inv = 1 - t;
      s.alpha = s.alphaStart * inv * inv;
      syncParticle(s);
    }
  };

  const updateSnow = (dt: number): void => {
    if (snowRate > 0) {
      snowAccumulator += snowRate * dt;
      let emit = Math.floor(snowAccumulator);
      if (emit > 0) {
        snowAccumulator -= emit;
        if (emit > 16) emit = 16;
        for (let i = 0; i < emit; i++) {
          spawnSnowSlot(true);
        }
      }
    }

    const pool = snowBundle.pool;
    const slots = pool.slots;
    const margin = 3;
    const span = width + margin * 2;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (!s || !s.active) continue;
      const sway = Math.sin(time * s.swayFreq + s.phase) * s.swayAmp;
      s.x += (s.vx + sway) * dt;
      s.y += s.fallSpeed * dt;
      if (s.y > height + 2) {
        s.y = -2;
        s.x = nextRange(rng, -margin, width + margin);
      }
      if (s.x < -margin) s.x += span;
      else if (s.x > width + margin) s.x -= span;
      syncParticle(s);
    }
  };

  const clearPool = (pool: SlotPool): void => {
    for (let i = 0; i < pool.slots.length; i++) {
      const slot = pool.slots[i];
      if (slot) resetSlot(slot);
    }
    pool.cursor = 0;
    pool.active = 0;
  };

  // Optional initial snow field (disabled by default: prefill 0 spawns nothing).
  const prefill = Math.max(0, Math.min(PARTICLE_CAPACITIES.snow, Math.floor(options.snowPrefill ?? 0)));
  for (let i = 0; i < prefill; i++) {
    spawnSnowSlot(false);
  }

  const system: ParticleSystem = {
    containers: {
      casings: casingBundle.container,
      sparks: sparkBundle.container,
      shards: shardBundle.container,
      smoke: smokeBundle.container,
      snow: snowBundle.container,
    },
    textures,
    width,
    height,

    spawnCasing,
    spawnSpark,
    spawnSparkBurst,
    spawnShard,
    spawnShardBurst,
    spawnSmoke,
    spawnSnow,

    clear(kind?: ParticleKind): void {
      if (!kind) {
        clearPool(casingBundle.pool);
        clearPool(sparkBundle.pool);
        clearPool(shardBundle.pool);
        clearPool(smokeBundle.pool);
        clearPool(snowBundle.pool);
        return;
      }
      switch (kind) {
        case 'casing':
          clearPool(casingBundle.pool);
          break;
        case 'spark':
          clearPool(sparkBundle.pool);
          break;
        case 'shard':
          clearPool(shardBundle.pool);
          break;
        case 'smoke':
          clearPool(smokeBundle.pool);
          break;
        case 'snow':
          clearPool(snowBundle.pool);
          break;
      }
    },

    update(dt: number): void {
      if (destroyed) return;
      const step = clampDt(dt);
      if (step <= 0) return;
      time += step;
      updateCasings(step);
      updateSparks(step);
      updateShards(step);
      updateSmoke(step);
      updateSnow(step);
    },

    getStats(): ParticleStats {
      const casing = { active: casingBundle.pool.active, capacity: casingBundle.pool.capacity };
      const spark = { active: sparkBundle.pool.active, capacity: sparkBundle.pool.capacity };
      const snow = { active: snowBundle.pool.active, capacity: snowBundle.pool.capacity };
      const shard = { active: shardBundle.pool.active, capacity: shardBundle.pool.capacity };
      const smoke = { active: smokeBundle.pool.active, capacity: smokeBundle.pool.capacity };
      return {
        casing,
        spark,
        snow,
        shard,
        smoke,
        totalActive: casing.active + spark.active + snow.active + shard.active + smoke.active,
        totalCapacity:
          casing.capacity + spark.capacity + snow.capacity + shard.capacity + smoke.capacity,
      };
    },

    activeCount(kind: ParticleKind): number {
      switch (kind) {
        case 'casing':
          return casingBundle.pool.active;
        case 'spark':
          return sparkBundle.pool.active;
        case 'snow':
          return snowBundle.pool.active;
        case 'shard':
          return shardBundle.pool.active;
        case 'smoke':
          return smokeBundle.pool.active;
      }
    },

    setSnowRate(rate: number): void {
      snowRate = Number.isFinite(rate) ? Math.max(0, rate) : 0;
    },

    reset(seed?: number): void {
      if (seed !== undefined) {
        rng.state = createRng(seed).state;
      } else {
        rng.state = createRng(initialSeed).state;
      }
      time = 0;
      snowAccumulator = 0;
      clearPool(casingBundle.pool);
      clearPool(sparkBundle.pool);
      clearPool(shardBundle.pool);
      clearPool(smokeBundle.pool);
      clearPool(snowBundle.pool);
      // Re-prefill only when snow was enabled at construction (prefill > 0);
      // with snow disabled (prefill 0) the pool stays empty across resets.
      for (let i = 0; i < prefill; i++) {
        spawnSnowSlot(false);
      }
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      casingBundle.container.destroy();
      sparkBundle.container.destroy();
      shardBundle.container.destroy();
      smokeBundle.container.destroy();
      snowBundle.container.destroy();
    },
  };

  return system;
}
