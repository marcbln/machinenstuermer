/**
 * PixiJS v8 scene renderer for machinenstuermer Phase 0.
 *
 * Owns the ordered layer stack:
 *   sky -> parallax (5 layers) -> worldTiles -> decal (casings/shards/smoke)
 *   -> entity (conveyor/anchors/checkpoint/crates/gears/enemies/clog/player)
 *   -> fx (effects + additive sparks) -> bullet (ALL projectiles, above smoke)
 *   -> foreground (snow) -> hud.
 *
 * The renderer reads pure WorldState snapshots; it never mutates simulation
 * state or uses wall-clock time. High-churn views (64 pooled projectiles,
 * entity sprites) are preallocated and updated in place; the hot render loop
 * performs no allocations.
 */

import { Application, Container, Graphics, Sprite, TextureStyle, TilingSprite } from 'pixi.js';
import type { Texture } from 'pixi.js';
import { VIEW_H, VIEW_W, WINTER_2026_PALETTE } from '../core/constants';
import type {
  ConveyorState,
  EnemyState,
  GearObstacle,
  PlayerState,
  ProjectileState,
  TileMap,
  WorldState,
} from '../sim/types';
import type { EffectsSystem } from './effects';
import type { ParallaxApi } from './parallax';
import type { ParticleSystem } from './particles';
import { GEAR_TIP_RADIUS } from './textures';
import type { ProceduralTextures } from './textures';

export interface RendererDeps {
  textures: ProceduralTextures;
  particles: ParticleSystem;
  parallax: ParallaxApi;
  effects: EffectsSystem;
}

export interface RendererLayers {
  readonly sky: Container;
  readonly parallax: Container;
  readonly worldTiles: Container;
  readonly decal: Container;
  readonly entity: Container;
  readonly fx: Container;
  readonly bullet: Container;
  readonly foreground: Container;
  readonly hud: Container;
}

export interface RendererApi {
  readonly layers: RendererLayers;
  readonly cameraX: number;
  readonly cameraY: number;
  /** Render the latest world snapshot. Pass dt = 0 to freeze animation (pause). */
  render(world: WorldState, dt: number): void;
  /** Directional integer screen shake (strength in logical pixels). */
  triggerShake(dirX: number, dirY: number, strength: number, duration: number): void;
  /** Reset camera/shake and force a view rebind on the next render. */
  reset(): void;
  destroy(): void;
}

interface ConveyorView {
  readonly sprite: TilingSprite;
}

interface AnchorView {
  readonly sprite: Sprite;
}

interface CrateView {
  readonly sprite: Sprite;
  readonly baseScaleX: number;
  readonly baseScaleY: number;
}

interface GearView {
  readonly sprite: Sprite;
  readonly baseScale: number;
}

interface EnemyView {
  readonly sprite: Sprite;
}

interface BulletView {
  readonly sprite: Sprite;
  readonly trail: Sprite;
}

const P = WINTER_2026_PALETTE;

function clearContainer(container: Container): void {
  while (container.children.length > 0) {
    const child = container.children[container.children.length - 1];
    if (!child) break;
    container.removeChild(child);
    child.destroy({ children: true });
  }
}

function detachFromParent(child: Container): void {
  const parent = child.parent;
  if (parent) parent.removeChild(child);
}

export function createRenderer(app: Application, deps: RendererDeps): RendererApi {
  TextureStyle.defaultOptions.scaleMode = 'nearest';

  const { textures, particles, parallax, effects } = deps;

  // -------------------------------------------------------------------------
  // Ordered layers (back -> front)
  // -------------------------------------------------------------------------
  const skyLayer = new Container();
  skyLayer.label = 'skyLayer';
  const parallaxLayer = new Container();
  parallaxLayer.label = 'parallaxLayer';
  const worldTilesLayer = new Container();
  worldTilesLayer.label = 'worldTiles';
  const decalLayer = new Container();
  decalLayer.label = 'decalLayer';
  const entityLayer = new Container();
  entityLayer.label = 'entityLayer';
  const fxLayer = new Container();
  fxLayer.label = 'fxLayer';
  const bulletLayer = new Container();
  bulletLayer.label = 'bulletLayer';
  const foregroundLayer = new Container();
  foregroundLayer.label = 'foregroundParallax';
  const hudLayer = new Container();
  hudLayer.label = 'hudLayer';

  const skyBg = new Graphics().rect(0, 0, VIEW_W, VIEW_H).fill(P.skyTop);
  skyLayer.addChild(skyBg);

  // Parallax background (5 layers) and foreground snow sheet.
  parallax.root.position.set(0, 0);
  parallax.foreground.position.set(0, 0);
  parallaxLayer.addChild(parallax.root);
  foregroundLayer.addChild(parallax.foreground);

  // Pooled particle systems assigned to their review-mandated layers.
  decalLayer.addChild(
    particles.containers.casings,
    particles.containers.shards,
    particles.containers.smoke,
  );
  fxLayer.addChild(effects.root, particles.containers.sparks);
  foregroundLayer.addChild(particles.containers.snow);

  app.stage.addChild(
    skyLayer,
    parallaxLayer,
    worldTilesLayer,
    decalLayer,
    entityLayer,
    fxLayer,
    bulletLayer,
    foregroundLayer,
    hudLayer,
  );

  const layers: RendererLayers = {
    sky: skyLayer,
    parallax: parallaxLayer,
    worldTiles: worldTilesLayer,
    decal: decalLayer,
    entity: entityLayer,
    fx: fxLayer,
    bullet: bulletLayer,
    foreground: foregroundLayer,
    hud: hudLayer,
  };

  // -------------------------------------------------------------------------
  // View state
  // -------------------------------------------------------------------------
  let boundTileMap: TileMap | null = null;

  const conveyorViews: ConveyorView[] = [];
  const anchorViews: AnchorView[] = [];
  const crateViews: CrateView[] = [];
  const gearViews: GearView[] = [];
  const enemyViews: EnemyView[] = [];
  const bulletViews: BulletView[] = [];

  let checkpointSprite: Sprite | null = null;
  let clogSprite: Sprite | null = null;
  let playerSprite: Sprite | null = null;

  // Camera + shake.
  let camX = 0;
  let camY = 0;
  let camInitialized = false;
  let shakeTime = 0;
  let shakeDuration = 0;
  let shakeStrength = 0;
  let shakeDirX = 1;
  let shakeDirY = 0;
  let shakeX = 0;
  let shakeY = 0;

  let destroyed = false;

  const computeCameraTarget = (
    world: WorldState,
    out: { x: number; y: number },
  ): void => {
    const map = world.tileMap;
    const roomW = map.widthTiles * map.tileSize;
    const roomH = map.heightTiles * map.tileSize;
    const maxX = Math.max(0, roomW - VIEW_W);
    const maxY = Math.max(0, roomH - VIEW_H);
    const p = world.player;
    let tx = p.x - VIEW_W * 0.5;
    let ty = p.y - VIEW_H * 0.5 - 6;
    if (tx < 0) tx = 0;
    else if (tx > maxX) tx = maxX;
    if (ty < 0) ty = 0;
    else if (ty > maxY) ty = maxY;
    out.x = tx;
    out.y = ty;
  };

  const cameraTarget = { x: 0, y: 0 };

  // -------------------------------------------------------------------------
  // World rebinding (boot + room reset)
  // -------------------------------------------------------------------------
  const buildTileLayer = (world: WorldState): void => {
    clearContainer(worldTilesLayer);
    const map = world.tileMap;
    const ts = map.tileSize;
    const tiles = map.tiles;
    const w = map.widthTiles;
    const h = map.heightTiles;
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const id = tiles[ty * w + tx] ?? 0;
        if (id === 0) continue;
        let texture: Texture;
        if (id === 1) {
          texture = textures.get((tx + ty) & 1 ? 'tile_solid_alt' : 'tile_solid');
        } else if (id === 2) {
          texture = textures.get('tile_oneway');
        } else if (id === 3) {
          texture = textures.get('tile_slope_ur');
        } else {
          texture = textures.get('tile_slope_ul');
        }
        const sprite = new Sprite({ texture, roundPixels: true });
        sprite.x = tx * ts;
        sprite.y = ty * ts;
        worldTilesLayer.addChild(sprite);
      }
    }
  };

  const buildEntityViews = (world: WorldState): void => {
    clearContainer(entityLayer);
    conveyorViews.length = 0;
    anchorViews.length = 0;
    crateViews.length = 0;
    gearViews.length = 0;
    enemyViews.length = 0;
    checkpointSprite = null;
    clogSprite = null;
    playerSprite = null;

    // Conveyor strips (tiled texture scrolled by direction/speed).
    for (let i = 0; i < world.conveyors.length; i++) {
      const conv = world.conveyors[i];
      if (!conv) continue;
      const sprite = new TilingSprite({
        texture: textures.get('conveyor'),
        width: conv.width,
        height: 16,
        roundPixels: true,
      });
      entityLayer.addChild(sprite);
      conveyorViews.push({ sprite });
    }

    // Grapple anchor markers.
    const anchors = world.tileMap.grappleAnchors;
    for (let i = 0; i < anchors.length; i++) {
      const anchor = anchors[i];
      if (!anchor) continue;
      const sprite = new Sprite({
        texture: textures.get('anchor'),
        anchor: 0.5,
        roundPixels: true,
      });
      sprite.x = Math.round(anchor.x);
      sprite.y = Math.round(anchor.y);
      entityLayer.addChild(sprite);
      anchorViews.push({ sprite });
    }

    // Punch-clock checkpoint.
    const cp = world.checkpoint;
    checkpointSprite = new Sprite({
      texture: textures.get('punch_clock'),
      anchor: 0.5,
      roundPixels: true,
    });
    checkpointSprite.x = Math.round(cp.x);
    checkpointSprite.y = Math.round(cp.y);
    entityLayer.addChild(checkpointSprite);

    // Breakable crates.
    const crateTex = textures.get('crate');
    const crateMeta = textures.meta('crate');
    for (let i = 0; i < world.crates.length; i++) {
      const crate = world.crates[i];
      if (!crate) continue;
      const baseScaleX = crate.width / crateMeta.width;
      const baseScaleY = crate.height / crateMeta.height;
      const sprite = new Sprite({ texture: crateTex, anchor: 0.5, roundPixels: true });
      sprite.scale.set(baseScaleX, baseScaleY);
      entityLayer.addChild(sprite);
      crateViews.push({ sprite, baseScaleX, baseScaleY });
    }

    // Rotating gears (texture tip radius matches collision radius at scale 1).
    for (let i = 0; i < world.gears.length; i++) {
      const gear = world.gears[i];
      if (!gear) continue;
      const sprite = new Sprite({
        texture: textures.get('gear'),
        anchor: 0.5,
        roundPixels: true,
      });
      const baseScale = gear.radius / GEAR_TIP_RADIUS;
      sprite.scale.set(baseScale);
      entityLayer.addChild(sprite);
      gearViews.push({ sprite, baseScale });
    }

    // Enemies (turret + light yankable drone).
    for (let i = 0; i < world.enemies.length; i++) {
      const enemy = world.enemies[i];
      if (!enemy) continue;
      const key = enemy.kind === 'turret' ? 'turret' : 'drone';
      const sprite = new Sprite({
        texture: textures.get(key),
        anchor: 0.5,
        roundPixels: true,
      });
      entityLayer.addChild(sprite);
      enemyViews.push({ sprite });
    }

    // Iron Clog projectile sprite (hidden while world.clog is null).
    clogSprite = new Sprite({
      texture: textures.get('clog'),
      anchor: 0.5,
      roundPixels: true,
      visible: false,
    });
    entityLayer.addChild(clogSprite);

    // Player sprite (frame chosen per state in syncPlayer).
    const idle0 = textures.player.idle[0] ?? textures.get('player_idle_0');
    playerSprite = new Sprite({ texture: idle0, anchor: 0.5, roundPixels: true });
    entityLayer.addChild(playerSprite);
  };

  const buildBulletViews = (world: WorldState): void => {
    clearContainer(bulletLayer);
    bulletViews.length = 0;
    const count = world.projectiles.length;
    const bulletSprites: Sprite[] = [];
    const trailTexture = textures.get('player_pellet');
    const bulletTexture = textures.get('enemy_bolt');
    for (let i = 0; i < count; i++) {
      const trail = new Sprite({
        texture: trailTexture,
        anchor: 0.5,
        roundPixels: true,
        visible: false,
      });
      trail.blendMode = 'add';
      bulletLayer.addChild(trail);
      const sprite = new Sprite({
        texture: bulletTexture,
        anchor: 0.5,
        roundPixels: true,
        visible: false,
      });
      bulletViews.push({ sprite, trail });
      bulletSprites.push(sprite);
    }
    // All bullets render above all trails so every projectile reads cleanly.
    for (let i = 0; i < bulletSprites.length; i++) {
      const sprite = bulletSprites[i];
      if (sprite) bulletLayer.addChild(sprite);
    }
  };

  const rebindWorld = (world: WorldState): void => {
    boundTileMap = world.tileMap;
    buildTileLayer(world);
    buildEntityViews(world);
    buildBulletViews(world);
    shakeTime = 0;
    shakeStrength = 0;
    shakeX = 0;
    shakeY = 0;
    computeCameraTarget(world, cameraTarget);
    camX = cameraTarget.x;
    camY = cameraTarget.y;
    camInitialized = true;
  };

  // -------------------------------------------------------------------------
  // Per-frame syncing (allocation-free)
  // -------------------------------------------------------------------------
  const syncConveyors = (world: WorldState): void => {
    const count = Math.min(conveyorViews.length, world.conveyors.length);
    for (let i = 0; i < count; i++) {
      const conv: ConveyorState | undefined = world.conveyors[i];
      const view = conveyorViews[i];
      if (!conv || !view) continue;
      const sprite = view.sprite;
      sprite.visible = conv.active;
      if (!conv.active) continue;
      const left = conv.x - conv.width * 0.5;
      const top = conv.y - conv.height * 0.5;
      if (conv.dirX >= 0) {
        sprite.scale.x = 1;
        sprite.x = Math.round(left);
      } else {
        sprite.scale.x = -1;
        sprite.x = Math.round(left + conv.width);
      }
      sprite.y = Math.round(top);
      let scroll = (conv.dirX * conv.speed * world.time) % 16;
      if (scroll < 0) scroll += 16;
      sprite.tilePosition.x = Math.round(scroll);
      sprite.tilePosition.y = 0;
    }
  };

  const syncAnchors = (world: WorldState): void => {
    const g = world.player.grapple;
    const t = world.time;
    for (let i = 0; i < anchorViews.length; i++) {
      const view = anchorViews[i];
      if (!view) continue;
      const sprite = view.sprite;
      const attached = g.phase === 'attached' && g.anchorIndex === i;
      if (attached) {
        const pulse = 1.22 + 0.1 * Math.sin(t * 16);
        sprite.scale.set(pulse);
        sprite.alpha = 1;
        sprite.tint = 0xffffff;
      } else {
        const pulse = 1 + 0.07 * Math.sin(t * 3.2 + i * 1.7);
        sprite.scale.set(pulse);
        sprite.alpha = 0.78 + 0.12 * Math.sin(t * 2.1 + i * 0.9);
        sprite.tint = 0xffffff;
      }
    }
  };

  const syncCheckpoint = (world: WorldState): void => {
    const sprite = checkpointSprite;
    if (!sprite) return;
    const cp = world.checkpoint;
    sprite.visible = true;
    sprite.x = Math.round(cp.x);
    sprite.y = Math.round(cp.y);
    const recent = cp.punched && world.tick - cp.lastPunchTick <= 24;
    if (recent) {
      const pulse = 1 + 0.12 * Math.sin(world.time * 42);
      sprite.scale.set(pulse);
      sprite.tint = 0xfff1c4;
    } else {
      sprite.scale.set(1);
      sprite.tint = 0xffffff;
    }
  };

  const syncCrates = (world: WorldState): void => {
    const count = Math.min(crateViews.length, world.crates.length);
    for (let i = 0; i < count; i++) {
      const crate = world.crates[i];
      const view = crateViews[i];
      if (!crate || !view) continue;
      const sprite = view.sprite;
      if (crate.destroyed) {
        sprite.visible = false;
        continue;
      }
      sprite.visible = true;
      sprite.x = Math.round(crate.x);
      sprite.y = Math.round(crate.y);
      if (crate.hitFlash > 0) {
        const wobble = 1 + 0.08 * Math.sin(crate.hitFlash * 95);
        sprite.scale.set(view.baseScaleX * wobble, view.baseScaleY * wobble);
        sprite.tint = 0xfff0b8;
      } else {
        sprite.scale.set(view.baseScaleX, view.baseScaleY);
        sprite.tint = 0xffffff;
      }
    }
  };

  const syncGears = (world: WorldState): void => {
    const count = Math.min(gearViews.length, world.gears.length);
    for (let i = 0; i < count; i++) {
      const gear: GearObstacle | undefined = world.gears[i];
      const view = gearViews[i];
      if (!gear || !view) continue;
      const sprite = view.sprite;
      if (gear.mode === 'destroyed') {
        sprite.visible = false;
        continue;
      }
      sprite.visible = true;
      sprite.x = Math.round(gear.x);
      sprite.y = Math.round(gear.y);
      sprite.rotation = gear.angle;

      let scale = view.baseScale;
      let tint = 0xffffff;
      if (gear.mode === 'jammed') {
        const prog =
          gear.jamDuration > 0
            ? 1 - Math.max(0, Math.min(1, gear.jamTimer / gear.jamDuration))
            : 0;
        scale *= 1 + 0.16 * prog + 0.045 * Math.sin(world.time * 42);
        tint = gear.hitFlash > 0 ? 0xfff0c0 : 0xffc9a2;
      } else if (gear.mode === 'exploding') {
        scale *= 1.12 + 0.06 * Math.sin(world.time * 60);
        tint = gear.explosionTimer > 0.12 ? 0xffffff : 0xffe37a;
      }
      sprite.scale.set(scale);
      sprite.tint = tint;
    }
  };

  const syncEnemies = (world: WorldState): void => {
    const count = Math.min(enemyViews.length, world.enemies.length);
    for (let i = 0; i < count; i++) {
      const enemy: EnemyState | undefined = world.enemies[i];
      const view = enemyViews[i];
      if (!enemy || !view) continue;
      const sprite = view.sprite;
      if (enemy.mode === 'dead') {
        sprite.visible = false;
        continue;
      }
      sprite.visible = true;
      sprite.x = Math.round(enemy.x);
      sprite.y = Math.round(enemy.y);
      let sx = enemy.facing;
      let sy = 1;
      if (enemy.yankedBy !== null) {
        const wobble = 1 + 0.08 * Math.sin(world.time * 30);
        sx *= wobble;
        sy = wobble;
      }
      sprite.scale.set(sx, sy);
      sprite.tint =
        enemy.mode === 'stunned' ? 0xbfd0ff : enemy.hitFlash > 0 ? 0xfff2c0 : 0xffffff;
      sprite.alpha = enemy.mode === 'stunned' ? 0.72 + 0.2 * Math.sin(world.time * 24) : 1;
    }
  };

  const syncClog = (world: WorldState): void => {
    const sprite = clogSprite;
    if (!sprite) return;
    const clog = world.clog;
    if (!clog) {
      sprite.visible = false;
      return;
    }
    sprite.visible = true;
    sprite.x = Math.round(clog.x);
    sprite.y = Math.round(clog.y);
    sprite.rotation = clog.angle;
    let scale = 1;
    let tint = 0xffffff;
    if (clog.phase === 'jammed') {
      let prog = 0;
      if (clog.jammedGearId !== null) {
        for (let i = 0; i < world.gears.length; i++) {
          const gear = world.gears[i];
          if (!gear || gear.id !== clog.jammedGearId) continue;
          prog =
            gear.jamDuration > 0
              ? 1 - Math.max(0, Math.min(1, gear.jamTimer / gear.jamDuration))
              : 0;
          break;
        }
      }
      scale = 1 + 0.45 * prog + 0.08 * Math.sin(world.time * 44);
      tint = 0xffd8a0;
    } else if (clog.phase === 'returning') {
      scale = 0.95;
      tint = 0xf7e2b0;
    } else if (clog.phase === 'spent') {
      scale = 0.6;
      tint = 0xbfb6a0;
    }
    sprite.scale.set(scale);
    sprite.tint = tint;
  };

  const syncPlayer = (world: WorldState): void => {
    const sprite = playerSprite;
    if (!sprite) return;
    const p: PlayerState = world.player;
    if (!p.alive) {
      sprite.visible = false;
      return;
    }
    sprite.visible = true;
    sprite.x = Math.round(p.x);
    sprite.y = Math.round(p.y);

    const frames = textures.player;
    let texture: Texture;
    if (p.dashTimer > 0 || p.dashDeflectActive) {
      const idx = Math.floor(world.time * 30) % frames.dash.length;
      texture = frames.dash[idx] ?? frames.dash[0] ?? sprite.texture;
    } else if (!p.grounded) {
      const framesJump = p.vy < 0 ? frames.jump[0] : frames.jump[1];
      texture = framesJump ?? frames.jump[0] ?? sprite.texture;
    } else if (Math.abs(p.vx) > 14) {
      const idx = Math.floor(world.time * 14) % frames.run.length;
      texture = frames.run[idx] ?? frames.run[0] ?? sprite.texture;
    } else {
      const idx = Math.floor(world.time * 2.4) % frames.idle.length;
      texture = frames.idle[idx] ?? frames.idle[0] ?? sprite.texture;
    }
    if (sprite.texture !== texture) sprite.texture = texture;
    sprite.scale.set(p.facing, 1);
    if (p.invulnTimer > 0 && p.dashTimer <= 0) {
      sprite.alpha = (Math.floor(world.time * 30) & 1) === 0 ? 0.45 : 1;
    } else {
      sprite.alpha = 1;
    }
  };

  const syncProjectiles = (world: WorldState): void => {
    const projectiles: readonly ProjectileState[] = world.projectiles;
    const count = bulletViews.length;
    for (let i = 0; i < count; i++) {
      const view = bulletViews[i];
      if (!view) continue;
      const p = i < projectiles.length ? projectiles[i] : undefined;
      if (!p || !p.active) {
        view.sprite.visible = false;
        view.trail.visible = false;
        continue;
      }
      let tex: Texture;
      if (p.owner === 'player') {
        tex = textures.get('player_pellet');
      } else if (p.deflected) {
        tex = textures.get('enemy_bolt_magenta');
      } else {
        tex = textures.get('enemy_bolt');
      }
      if (view.sprite.texture !== tex) view.sprite.texture = tex;
      if (view.trail.texture !== tex) view.trail.texture = tex;

      const bx = Math.round(p.x);
      const by = Math.round(p.y);
      view.sprite.visible = true;
      view.sprite.x = bx;
      view.sprite.y = by;
      let scale = 1;
      if (p.owner === 'enemy') {
        scale = 1 + 0.12 * Math.sin(world.time * 22 + p.id);
      }
      view.sprite.scale.set(scale);
      view.sprite.alpha = 1;
      view.sprite.tint = 0xffffff;

      let tx = p.prevX;
      let ty = p.prevY;
      if (tx === p.x && ty === p.y) {
        tx = p.x - p.vx * 0.022;
        ty = p.y - p.vy * 0.022;
      }
      view.trail.visible = true;
      view.trail.x = Math.round(tx);
      view.trail.y = Math.round(ty);
      view.trail.scale.set(p.owner === 'enemy' ? 0.72 : 0.58);
      view.trail.alpha = 0.42;
      view.trail.tint = 0xffffff;
    }
  };

  // -------------------------------------------------------------------------
  // Public render
  // -------------------------------------------------------------------------
  return {
    layers,

    get cameraX(): number {
      return camX;
    },

    get cameraY(): number {
      return camY;
    },

    render(world: WorldState, dt: number): void {
      if (destroyed) return;
      const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 0;

      if (world.tileMap !== boundTileMap) {
        rebindWorld(world);
      }

      // Camera follow (clamped to room, integer-rounded at layer offset time).
      computeCameraTarget(world, cameraTarget);
      if (!camInitialized) {
        camX = cameraTarget.x;
        camY = cameraTarget.y;
        camInitialized = true;
      } else if (step > 0) {
        const alpha = 1 - Math.exp(-10 * step);
        camX += (cameraTarget.x - camX) * alpha;
        camY += (cameraTarget.y - camY) * alpha;
      }

      // Screen shake decay (keeps moving via render dt during hitstop).
      if (step > 0 && shakeTime > 0) {
        shakeTime = Math.max(0, shakeTime - step);
      }
      if (shakeTime > 0 && shakeStrength > 0) {
        const k = shakeDuration > 0 ? shakeTime / shakeDuration : 0;
        const mag = shakeStrength * k * k;
        const elapsed = shakeDuration - shakeTime;
        const osc = Math.sin(elapsed * 72);
        shakeX = Math.round(shakeDirX * mag - shakeDirY * osc * mag * 0.35);
        shakeY = Math.round(shakeDirY * mag + shakeDirX * osc * mag * 0.35);
      } else {
        shakeX = 0;
        shakeY = 0;
      }

      // FX chain always syncs (even at dt = 0 while paused/receipt).
      effects.update(world, step);
      if (step > 0) {
        particles.update(step);
        parallax.update(step, camX);
      }

      // Apply integer camera + shake offsets to world-space layers.
      const offsetX = -Math.round(camX) + shakeX;
      const offsetY = -Math.round(camY) + shakeY;
      worldTilesLayer.position.set(offsetX, offsetY);
      decalLayer.position.set(offsetX, offsetY);
      entityLayer.position.set(offsetX, offsetY);
      fxLayer.position.set(offsetX, offsetY);
      bulletLayer.position.set(offsetX, offsetY);

      syncConveyors(world);
      syncAnchors(world);
      syncCheckpoint(world);
      syncCrates(world);
      syncGears(world);
      syncEnemies(world);
      syncClog(world);
      syncPlayer(world);
      syncProjectiles(world);
    },

    triggerShake(dirX: number, dirY: number, strength: number, duration: number): void {
      if (destroyed || strength <= 0 || duration <= 0) return;
      const len = Math.hypot(dirX, dirY);
      const nx = len > 1e-6 ? dirX / len : 0;
      const ny = len > 1e-6 ? dirY / len : 1;
      const remaining = shakeDuration > 0 ? shakeStrength * (shakeTime / shakeDuration) : 0;
      if (strength < remaining) return;
      shakeDirX = nx;
      shakeDirY = ny;
      shakeStrength = strength;
      shakeDuration = duration;
      shakeTime = duration;
      shakeX = Math.round(nx * strength);
      shakeY = Math.round(ny * strength);
    },

    reset(): void {
      boundTileMap = null;
      camInitialized = false;
      shakeTime = 0;
      shakeDuration = 0;
      shakeStrength = 0;
      shakeX = 0;
      shakeY = 0;
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      // Detach borrowed subsystem containers before destroying our layers.
      detachFromParent(parallax.root);
      detachFromParent(parallax.foreground);
      detachFromParent(effects.root);
      detachFromParent(particles.containers.casings);
      detachFromParent(particles.containers.shards);
      detachFromParent(particles.containers.smoke);
      detachFromParent(particles.containers.sparks);
      detachFromParent(particles.containers.snow);
      const allLayers = [
        skyLayer,
        parallaxLayer,
        worldTilesLayer,
        decalLayer,
        entityLayer,
        fxLayer,
        bulletLayer,
        foregroundLayer,
        hudLayer,
      ];
      for (let i = 0; i < allLayers.length; i++) {
        const layer = allLayers[i];
        if (!layer) continue;
        if (layer.parent) layer.parent.removeChild(layer);
        layer.destroy({ children: true });
      }
    },
  };
}
