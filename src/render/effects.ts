/**
 * Pooled combat / traversal effects for machinenstuermer (PixiJS v8).
 *
 * Owns a single `root` Container destined for the renderer's FX layer:
 * - pooled additive flash sprites (muzzle blasts, dash-deflect clangs, hits)
 * - pooled expanding shockwave rings (jam impacts, explosions, checkpoint)
 * - pooled Scrap-Whirl chain links + additive grapple tip
 * - pooled particle bursts delegated to the fixed-capacity ParticleSystem
 *
 * All sprites are preallocated at creation; update() performs zero allocations.
 */

import { Container, Sprite } from 'pixi.js';
import type { Texture } from 'pixi.js';
import { THREAT_PALETTE, WINTER_2026_PALETTE } from '../core/constants';
import type { WorldState } from '../sim/types';
import type { ParticleSystem } from './particles';
import type { ProceduralTextures } from './textures';

const P = WINTER_2026_PALETTE;
const T = THREAT_PALETTE;

const FLASH_CAPACITY = 12;
const CLANG_CAPACITY = 8;
const SHOCKWAVE_CAPACITY = 8;
const CHAIN_CAPACITY = 36;

interface PooledFlash {
  readonly sprite: Sprite;
  active: boolean;
  x: number;
  y: number;
  life: number;
  maxLife: number;
  scaleStart: number;
  scaleEnd: number;
  scale: number;
  rotation: number;
  spin: number;
  alphaStart: number;
  alpha: number;
  color: number;
}

interface PooledShockwave {
  readonly sprite: Sprite;
  active: boolean;
  x: number;
  y: number;
  life: number;
  maxLife: number;
  scaleStart: number;
  scaleEnd: number;
  scale: number;
  alphaStart: number;
  alpha: number;
  color: number;
}

function createFlashPool(
  parent: Container,
  texture: Texture,
  capacity: number,
  blend: 'add' | 'normal',
): PooledFlash[] {
  const pool: PooledFlash[] = [];
  for (let i = 0; i < capacity; i++) {
    const sprite = new Sprite({ texture, anchor: 0.5, roundPixels: true, visible: false });
    sprite.blendMode = blend;
    parent.addChild(sprite);
    pool.push({
      sprite,
      active: false,
      x: 0,
      y: 0,
      life: 0,
      maxLife: 1,
      scaleStart: 1,
      scaleEnd: 1,
      scale: 1,
      rotation: 0,
      spin: 0,
      alphaStart: 1,
      alpha: 1,
      color: 0xffffff,
    });
  }
  return pool;
}

function createShockwavePool(
  parent: Container,
  texture: Texture,
  capacity: number,
): PooledShockwave[] {
  const pool: PooledShockwave[] = [];
  for (let i = 0; i < capacity; i++) {
    const sprite = new Sprite({ texture, anchor: 0.5, roundPixels: true, visible: false });
    sprite.blendMode = 'add';
    parent.addChild(sprite);
    pool.push({
      sprite,
      active: false,
      x: 0,
      y: 0,
      life: 0,
      maxLife: 1,
      scaleStart: 0.2,
      scaleEnd: 1,
      scale: 1,
      alphaStart: 0.9,
      alpha: 0,
      color: 0xffffff,
    });
  }
  return pool;
}

function acquireFlash(pool: PooledFlash[]): PooledFlash | null {
  for (let i = 0; i < pool.length; i++) {
    const slot = pool[i];
    if (slot && !slot.active) return slot;
  }
  return null;
}

function acquireShockwave(pool: PooledShockwave[]): PooledShockwave | null {
  for (let i = 0; i < pool.length; i++) {
    const slot = pool[i];
    if (slot && !slot.active) return slot;
  }
  return null;
}

function syncFlash(slot: PooledFlash): void {
  const s = slot.sprite;
  if (!slot.active) {
    s.visible = false;
    return;
  }
  s.visible = true;
  s.x = Math.round(slot.x);
  s.y = Math.round(slot.y);
  s.rotation = slot.rotation;
  s.scale.set(slot.scale);
  s.tint = slot.color;
  s.alpha = slot.alpha;
}

function syncShockwave(slot: PooledShockwave): void {
  const s = slot.sprite;
  if (!slot.active) {
    s.visible = false;
    return;
  }
  s.visible = true;
  s.x = Math.round(slot.x);
  s.y = Math.round(slot.y);
  s.scale.set(slot.scale);
  s.tint = slot.color;
  s.alpha = slot.alpha;
}

export interface EffectsSystem {
  /** Add to the renderer's fxLayer (below bullets, above entities). */
  readonly root: Container;
  /** Muzzle flash + casing + smoke + sparks for one Pile-Driver blast. */
  shot(world: WorldState): void;
  jump(world: WorldState): void;
  dash(world: WorldState): void;
  deflect(x: number, y: number): void;
  clogThrown(world: WorldState): void;
  gearJammed(x: number, y: number): void;
  gearExplosion(x: number, y: number, radius: number): void;
  crateDestroyed(x: number, y: number, w: number, h: number): void;
  enemyDestroyed(x: number, y: number, w: number, h: number, kind: 'turret' | 'drone'): void;
  playerHit(x: number, y: number): void;
  respawn(x: number, y: number): void;
  checkpointPunch(world: WorldState): void;
  grappleAttached(x: number, y: number): void;
  grappleRelease(x: number, y: number): void;
  /** Sync pooled flashes, chain links, and continuous FX emitters. */
  update(world: WorldState, dt: number): void;
  /** Hide/recycle all effect sprites (room reset). */
  reset(): void;
  destroy(): void;
}

export interface EffectsDeps {
  textures: ProceduralTextures;
  particles: ParticleSystem;
}

export function createEffects(deps: EffectsDeps): EffectsSystem {
  const { textures, particles } = deps;
  const root = new Container();
  root.label = 'fx-layer-dynamics';

  const flashTexture = textures.get('muzzle_flash');
  const shockwaveTexture = textures.get('shockwave');
  const chainTexture = textures.get('chain_link');
  const tipTexture = textures.get('particle_spark');

  const flashPool = createFlashPool(root, flashTexture, FLASH_CAPACITY, 'add');
  const clangPool = createFlashPool(root, flashTexture, CLANG_CAPACITY, 'add');
  const shockwavePool = createShockwavePool(root, shockwaveTexture, SHOCKWAVE_CAPACITY);

  const chainLinks: Sprite[] = [];
  for (let i = 0; i < CHAIN_CAPACITY; i++) {
    const link = new Sprite({ texture: chainTexture, anchor: 0.5, roundPixels: true, visible: false });
    root.addChild(link);
    chainLinks.push(link);
  }
  const tipSprite = new Sprite({ texture: tipTexture, anchor: 0.5, roundPixels: true, visible: false });
  tipSprite.blendMode = 'add';
  root.addChild(tipSprite);

  let floorY = 256;
  let destroyed = false;
  let flashSequence = 0;
  let jamSparkTimer = 0;
  let yankSparkTimer = 0;
  let dashSparkTimer = 0;

  // -------------------------------------------------------------------------
  // Internal spawners
  // -------------------------------------------------------------------------

  const spawnFlash = (
    pool: PooledFlash[],
    x: number,
    y: number,
    rotation: number,
    scaleStart: number,
    scaleEnd: number,
    life: number,
    color: number,
    spin = 0,
    alphaStart = 1,
  ): void => {
    const slot = acquireFlash(pool);
    if (!slot) return;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.life = life;
    slot.maxLife = life;
    slot.scaleStart = scaleStart;
    slot.scaleEnd = scaleEnd;
    slot.scale = scaleStart;
    slot.rotation = rotation;
    slot.spin = spin;
    slot.alphaStart = alphaStart;
    slot.alpha = alphaStart;
    slot.color = color;
    syncFlash(slot);
  };

  const spawnShockwave = (
    x: number,
    y: number,
    radius: number,
    life: number,
    color: number,
    alphaStart = 0.85,
  ): void => {
    const slot = acquireShockwave(shockwavePool);
    if (!slot) return;
    const endScale = (radius * 2) / 32;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.life = life;
    slot.maxLife = life;
    slot.scaleStart = endScale * 0.28;
    slot.scaleEnd = endScale;
    slot.scale = slot.scaleStart;
    slot.alphaStart = alphaStart;
    slot.alpha = alphaStart;
    slot.color = color;
    syncShockwave(slot);
  };

  // -------------------------------------------------------------------------
  // Public event hooks
  // -------------------------------------------------------------------------

  const shot = (world: WorldState): void => {
    const p = world.player;
    const len = Math.hypot(p.aimX, p.aimY) || 1;
    const ax = p.aimX / len;
    const ay = p.aimY / len;
    const sx = p.x + ax * 12;
    const sy = p.y + ay * 8;
    const rotation = Math.atan2(ay, ax);
    spawnFlash(flashPool, sx, sy, rotation, 0.9, 2.4, 0.085, 0xffffff, 0, 1);
    spawnFlash(flashPool, sx, sy, rotation + Math.PI * 0.5, 0.6, 1.4, 0.06, P.muzzleWarm, 0, 0.85);

    particles.spawnSparkBurst(sx, sy, {
      count: 5,
      speed: 150,
      life: 0.2,
      colors: [P.sparkHot, P.muzzleWarm, 0xffffff],
      spreadX: 0.6,
      spreadY: 0.6,
    });
    particles.spawnSmoke(sx, sy, {
      color: P.smokeDim,
      life: 0.32,
      rise: 12,
      driftX: -ax * 20,
      scaleStart: 0.45,
      scaleEnd: 1.5,
      alpha: 0.38,
    });

    // Eject a brass casing to the player's back side. Alternate side.
    flashSequence = (flashSequence + 1) & 0x7fffffff;
    const side = (flashSequence & 1) === 0 ? 1 : -1;
    const perpX = -ay * side;
    const perpY = ax * side;
    particles.spawnCasing(
      p.x + perpX * 4,
      p.y - 3 + perpY * 3,
      perpX * 46 - ax * 24,
      perpY * 36 - 82,
      { floorY, life: 1.5, bounces: 2 },
    );
  };

  const jump = (world: WorldState): void => {
    const p = world.player;
    const fx = p.x;
    const fy = p.y + p.height * 0.5;
    particles.spawnSmoke(fx, fy, {
      color: P.snowLight,
      life: 0.26,
      rise: 9,
      driftX: -p.vx * 0.08,
      scaleStart: 0.4,
      scaleEnd: 1.35,
      alpha: 0.34,
    });
    particles.spawnSparkBurst(fx, fy, {
      count: 3,
      speed: 55,
      life: 0.16,
      colors: [P.snowLight, P.snowShadow],
      gravity: 120,
      spreadY: 0.5,
    });
  };

  const dash = (world: WorldState): void => {
    const p = world.player;
    const dirX = p.dashDirX || p.facing;
    const dirY = p.dashDirY;
    spawnFlash(flashPool, p.x - dirX * 5, p.y - dirY * 5, 0, 0.7, 1.5, 0.1, P.goggleGlass, 6, 0.6);
    particles.spawnSparkBurst(p.x - dirX * 4, p.y - dirY * 4, {
      count: 7,
      speed: 95,
      life: 0.22,
      colors: [P.goggleGlass, P.snowLight, P.tileBevel],
      gravity: 60,
      spreadX: 0.5,
      spreadY: 0.8,
    });
    particles.spawnSmoke(p.x, p.y + 4, {
      color: P.snowShadow,
      life: 0.24,
      rise: 4,
      driftX: -dirX * 30,
      scaleStart: 0.4,
      scaleEnd: 1.2,
      alpha: 0.28,
    });
  };

  const deflect = (x: number, y: number): void => {
    // Bright metallic clang: cyan/white flash + ring + hot sparks.
    spawnFlash(clangPool, x, y, 0.35, 0.55, 1.9, 0.17, 0xffffff, 8, 1);
    spawnFlash(clangPool, x, y, -0.5, 0.45, 1.4, 0.14, P.goggleGlass, -10, 0.9);
    spawnShockwave(x, y, 11, 0.2, P.goggleGlass, 0.8);
    particles.spawnSparkBurst(x, y, {
      count: 10,
      speed: 145,
      life: 0.28,
      colors: [P.goggleGlass, P.snowLight, 0xffffff, P.sparkHot],
      gravity: 120,
    });
  };

  const clogThrown = (world: WorldState): void => {
    const p = world.player;
    particles.spawnSmoke(p.x, p.y, {
      color: P.smokeDim,
      life: 0.22,
      rise: 10,
      scaleStart: 0.35,
      scaleEnd: 1.0,
      alpha: 0.3,
    });
    particles.spawnSparkBurst(p.x, p.y, {
      count: 3,
      speed: 65,
      life: 0.16,
      colors: [P.copper, P.casingBrass],
      gravity: 80,
    });
  };

  const gearJammed = (x: number, y: number): void => {
    spawnShockwave(x, y, 15, 0.22, P.sparkHot, 0.8);
    spawnFlash(clangPool, x, y, 0.6, 0.7, 1.8, 0.16, P.muzzleWarm, 0, 0.95);
    particles.spawnSparkBurst(x, y, {
      count: 14,
      speed: 150,
      life: 0.35,
      colors: [P.sparkHot, P.muzzleWarm, P.steel, P.brass],
      gravity: 220,
    });
    particles.spawnSmoke(x, y, {
      color: P.smokeDim,
      life: 0.45,
      rise: 16,
      scaleStart: 0.6,
      scaleEnd: 2.0,
      alpha: 0.4,
    });
  };

  const gearExplosion = (x: number, y: number, radius: number): void => {
    spawnShockwave(x, y, radius, 0.3, P.sparkHot, 0.95);
    spawnShockwave(x, y, radius * 0.65, 0.22, 0xffffff, 0.7);
    spawnFlash(flashPool, x, y, 0, 1.4, 4.4, 0.2, 0xffffff, 4, 0.95);
    spawnFlash(flashPool, x, y, Math.PI * 0.25, 1.0, 3.2, 0.24, P.muzzleWarm, -3, 0.9);
    particles.spawnSparkBurst(x, y, {
      count: 22,
      speed: 210,
      life: 0.48,
      colors: [P.sparkHot, P.muzzleWarm, T.hazardAmber, 0xffffff],
      gravity: 180,
    });
    particles.spawnShardBurst(x, y, {
      count: 12,
      speed: 165,
      colors: [P.steel, P.tileBevel, P.brass, P.rustMid, P.saucerDark],
      floorY,
      life: 1.1,
    });
    for (let i = 0; i < 4; i++) {
      particles.spawnSmoke(x + (i - 1.5) * 8, y + (i % 2 === 0 ? -4 : 4), {
        color: i % 2 === 0 ? P.smokeDim : 0x8a93ab,
        life: 0.6 + i * 0.06,
        rise: 24,
        scaleStart: 0.8,
        scaleEnd: 2.8,
        alpha: 0.5,
      });
    }
  };

  const crateDestroyed = (x: number, y: number, w: number, h: number): void => {
    const halfH = h * 0.5;
    spawnShockwave(x, y, Math.max(w, h) * 0.75, 0.18, P.muzzleWarm, 0.65);
    spawnFlash(clangPool, x, y, 0.4, 0.6, 1.5, 0.11, 0xffffff, 5, 0.8);
    particles.spawnShardBurst(x, y, {
      count: 10,
      speed: 120,
      colors: [P.rustMid, P.copper, P.rustDark, P.tileMid, P.brass],
      floorY,
      life: 0.95,
    });
    particles.spawnSparkBurst(x, y, {
      count: 7,
      speed: 120,
      life: 0.26,
      colors: [P.sparkHot, P.muzzleWarm, P.brass],
      gravity: 220,
    });
    particles.spawnSmoke(x, y - halfH * 0.2, {
      color: P.smokeDim,
      life: 0.48,
      rise: 18,
      scaleStart: 0.55,
      scaleEnd: 1.9,
      alpha: 0.42,
    });
  };

  const enemyDestroyed = (
    x: number,
    y: number,
    w: number,
    h: number,
    kind: 'turret' | 'drone',
  ): void => {
    const radius = Math.max(w, h) * 0.75;
    spawnShockwave(x, y, radius, 0.22, kind === 'turret' ? P.muzzleWarm : P.goggleGlass, 0.85);
    spawnFlash(flashPool, x, y, 0.3, 0.9, 2.6, 0.15, 0xffffff, 6, 0.95);
    spawnFlash(flashPool, x, y, -0.6, 0.6, 1.7, 0.18, kind === 'turret' ? P.muzzleWarm : P.saucerSteel, -5, 0.8);
    particles.spawnShardBurst(x, y, {
      count: kind === 'turret' ? 10 : 8,
      speed: 135,
      colors: [P.steel, P.saucerSteel, P.saucerDark, P.tileBevel, P.brass],
      floorY,
      life: 1.0,
    });
    particles.spawnSparkBurst(x, y, {
      count: 12,
      speed: 150,
      life: 0.32,
      colors: [P.sparkHot, P.muzzleWarm, 0xffffff, P.tileBevel],
      gravity: 200,
    });
    particles.spawnSmoke(x, y, {
      color: P.smokeDim,
      life: 0.5,
      rise: 20,
      scaleStart: 0.55,
      scaleEnd: 2.2,
      alpha: 0.45,
    });
  };

  const playerHit = (x: number, y: number): void => {
    spawnShockwave(x, y, 14, 0.2, T.crimson, 0.8);
    spawnFlash(clangPool, x, y, 0.2, 0.7, 1.8, 0.14, T.crimson, 9, 0.85);
    particles.spawnSparkBurst(x, y, {
      count: 10,
      speed: 135,
      life: 0.3,
      colors: [T.crimson, T.hazardAmber, P.snowLight],
      gravity: 180,
    });
    particles.spawnSmoke(x, y, {
      color: P.smokeDim,
      life: 0.32,
      rise: 10,
      scaleStart: 0.5,
      scaleEnd: 1.6,
      alpha: 0.35,
    });
  };

  const respawn = (x: number, y: number): void => {
    spawnShockwave(x, y, 14, 0.24, P.beamEmerald, 0.85);
    spawnFlash(flashPool, x, y, 0.1, 0.5, 2.1, 0.2, P.beamEmerald, 5, 0.8);
    particles.spawnSparkBurst(x, y, {
      count: 10,
      speed: 100,
      life: 0.35,
      colors: [P.beamEmerald, P.snowLight, P.muzzleWarm],
      gravity: 60,
    });
    particles.spawnSmoke(x, y + 6, {
      color: P.snowShadow,
      life: 0.35,
      rise: 14,
      scaleStart: 0.5,
      scaleEnd: 1.7,
      alpha: 0.32,
    });
  };

  const checkpointPunch = (world: WorldState): void => {
    const cp = world.checkpoint;
    spawnShockwave(cp.x, cp.y, 22, 0.3, P.cabinWindow, 0.9);
    spawnFlash(flashPool, cp.x, cp.y - 2, 0.3, 0.7, 2.2, 0.18, P.cabinWindow, 0, 0.9);
    spawnFlash(flashPool, cp.x, cp.y - 2, -0.4, 0.5, 1.4, 0.14, 0xffffff, 6, 0.85);
    particles.spawnSparkBurst(cp.x, cp.y - 4, {
      count: 12,
      speed: 120,
      life: 0.32,
      colors: [P.cabinWindow, P.brass, P.snowLight],
      gravity: 160,
    });
    particles.spawnSmoke(cp.x, cp.y - 6, {
      color: P.snowShadow,
      life: 0.35,
      rise: 14,
      scaleStart: 0.4,
      scaleEnd: 1.4,
      alpha: 0.3,
    });
  };

  const grappleAttached = (x: number, y: number): void => {
    spawnShockwave(x, y, 10, 0.16, P.snowLight, 0.75);
    spawnFlash(clangPool, x, y, 0.2, 0.4, 1.3, 0.12, P.snowLight, 5, 0.8);
    particles.spawnSparkBurst(x, y, {
      count: 6,
      speed: 95,
      life: 0.2,
      colors: [P.muzzleWarm, P.snowLight, P.steel],
      gravity: 100,
    });
  };

  const grappleRelease = (x: number, y: number): void => {
    spawnShockwave(x, y, 10, 0.15, P.goggleGlass, 0.65);
    particles.spawnSparkBurst(x, y, {
      count: 5,
      speed: 80,
      life: 0.18,
      colors: [P.snowLight, P.goggleGlass, P.steel],
      gravity: 80,
    });
  };

  // -------------------------------------------------------------------------
  // Per-frame update (allocation-free)
  // -------------------------------------------------------------------------

  const updateFlashPool = (pool: PooledFlash[], dt: number): void => {
    for (let i = 0; i < pool.length; i++) {
      const slot = pool[i];
      if (!slot || !slot.active) continue;
      if (dt > 0) {
        slot.life -= dt;
        if (slot.life <= 0) {
          slot.active = false;
          slot.sprite.visible = false;
          continue;
        }
        const t = 1 - slot.life / slot.maxLife;
        slot.scale = slot.scaleStart + (slot.scaleEnd - slot.scaleStart) * t;
        slot.rotation += slot.spin * dt;
        slot.alpha = slot.alphaStart * (1 - t) * (1 - t);
      }
      syncFlash(slot);
    }
  };

  const updateShockwavePool = (dt: number): void => {
    for (let i = 0; i < shockwavePool.length; i++) {
      const slot = shockwavePool[i];
      if (!slot || !slot.active) continue;
      if (dt > 0) {
        slot.life -= dt;
        if (slot.life <= 0) {
          slot.active = false;
          slot.sprite.visible = false;
          continue;
        }
        const t = 1 - slot.life / slot.maxLife;
        const eased = 1 - (1 - t) * (1 - t);
        slot.scale = slot.scaleStart + (slot.scaleEnd - slot.scaleStart) * eased;
        slot.alpha = slot.alphaStart * (1 - t);
      }
      syncShockwave(slot);
    }
  };

  const updateChain = (world: WorldState, dt: number): void => {
    const p = world.player;
    const g = p.grapple;
    if (!p.alive || g.phase === 'idle') {
      for (let i = 0; i < chainLinks.length; i++) {
        const link = chainLinks[i];
        if (link) link.visible = false;
      }
      tipSprite.visible = false;
      return;
    }

    const startX = p.x + p.facing * 2;
    const startY = p.y - 2;
    const endX = g.tipX;
    const endY = g.tipY;
    const dx = endX - startX;
    const dy = endY - startY;
    const dist = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    const links = Math.min(CHAIN_CAPACITY, Math.floor(dist / 5));
    for (let i = 0; i < chainLinks.length; i++) {
      const link = chainLinks[i];
      if (!link) continue;
      if (i < links) {
        const t = (i + 1) / (links + 1);
        link.visible = true;
        link.x = Math.round(startX + dx * t);
        link.y = Math.round(startY + dy * t);
        link.rotation = angle + (i % 2 === 0 ? Math.PI * 0.5 : 0);
        link.alpha = 0.95;
      } else {
        link.visible = false;
      }
    }

    tipSprite.visible = true;
    tipSprite.x = Math.round(endX);
    tipSprite.y = Math.round(endY);
    if (dt > 0) tipSprite.rotation += dt * 12;
    const pulse = 1.1 + 0.2 * Math.sin(world.time * 24);
    tipSprite.scale.set(pulse);
    tipSprite.alpha = g.phase === 'attached' || g.phase === 'yanking' ? 1 : 0.82;
    tipSprite.tint =
      g.phase === 'attached'
        ? P.beamEmerald
        : g.phase === 'yanking'
          ? P.muzzleWarm
          : P.snowLight;
  };

  const updateContinuous = (world: WorldState, dt: number): void => {
    if (dt <= 0) return;
    const p = world.player;
    const g = p.grapple;

    // Yank sparks stream off the towed target.
    if (p.alive && g.phase === 'yanking') {
      yankSparkTimer -= dt;
      if (yankSparkTimer <= 0) {
        yankSparkTimer = 0.055;
        particles.spawnSparkBurst(g.tipX, g.tipY, {
          count: 3,
          speed: 85,
          life: 0.22,
          colors: [P.muzzleWarm, P.sparkHot, P.snowLight],
          gravity: 80,
        });
      }
    } else {
      yankSparkTimer = 0;
    }

    // Jammed gears spit sparks and smoke while swelling.
    jamSparkTimer -= dt;
    if (jamSparkTimer <= 0) {
      jamSparkTimer = 0.075;
      for (let i = 0; i < world.gears.length; i++) {
        const gear = world.gears[i];
        if (!gear || gear.mode !== 'jammed') continue;
        particles.spawnSparkBurst(gear.x, gear.y, {
          count: 3,
          speed: 95,
          life: 0.24,
          colors: [P.sparkHot, P.muzzleWarm, T.hazardAmber],
          gravity: 180,
        });
        if (i === 0 || gear.jamTimer < gear.jamDuration * 0.5) {
          particles.spawnSmoke(gear.x, gear.y, {
            color: P.smokeDim,
            life: 0.32,
            rise: 16,
            scaleStart: 0.4,
            scaleEnd: 1.35,
            alpha: 0.28,
          });
        }
      }
    }

    // Dash-deflect trail embers while dash frames are active.
    if (p.alive && p.dashDeflectActive) {
      dashSparkTimer -= dt;
      if (dashSparkTimer <= 0) {
        dashSparkTimer = 0.035;
        particles.spawnSpark(p.x - p.dashDirX * 5, p.y - p.dashDirY * 5, -p.dashDirX * 40, -p.dashDirY * 40, {
          color: P.goggleGlass,
          life: 0.18,
          gravity: 20,
          drag: 3,
          scaleEnd: 0.25,
        });
      }
    } else {
      dashSparkTimer = 0;
    }
  };

  const reset = (): void => {
    for (let i = 0; i < flashPool.length; i++) {
      const slot = flashPool[i];
      if (slot) {
        slot.active = false;
        slot.sprite.visible = false;
      }
    }
    for (let i = 0; i < clangPool.length; i++) {
      const slot = clangPool[i];
      if (slot) {
        slot.active = false;
        slot.sprite.visible = false;
      }
    }
    for (let i = 0; i < shockwavePool.length; i++) {
      const slot = shockwavePool[i];
      if (slot) {
        slot.active = false;
        slot.sprite.visible = false;
      }
    }
    for (let i = 0; i < chainLinks.length; i++) {
      const link = chainLinks[i];
      if (link) link.visible = false;
    }
    tipSprite.visible = false;
    jamSparkTimer = 0;
    yankSparkTimer = 0;
    dashSparkTimer = 0;
  };

  return {
    root,
    shot,
    jump,
    dash,
    deflect,
    clogThrown,
    gearJammed,
    gearExplosion,
    crateDestroyed,
    enemyDestroyed,
    playerHit,
    respawn,
    checkpointPunch,
    grappleAttached,
    grappleRelease,

    update(world: WorldState, dt: number): void {
      if (destroyed) return;
      floorY = (world.tileMap.heightTiles - 1) * world.tileMap.tileSize;
      updateFlashPool(flashPool, dt);
      updateFlashPool(clangPool, dt);
      updateShockwavePool(dt);
      updateChain(world, dt);
      updateContinuous(world, dt);
    },

    reset,

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      root.destroy({ children: true });
    },
  };
}
