/**
 * PixiJS v8 scene renderer for machinenstuermer Phase 0.
 *
 * Owns the ordered layer stack:
 *   sky -> parallax (5 layers) -> worldTiles -> decal (casings/shards/smoke)
 *   -> entity (conveyor/anchors/checkpoint/crates/gears/enemies/clog/player)
 *   -> fx (effects + additive sparks) -> bullet (ALL projectiles, above smoke)
 *   -> foreground (empty; snow disabled) -> hud.
 *
 * Hybrid full-bleed viewports: the sky/parallax backdrop is cover-scaled to
 * fill the whole canvas edge-to-edge, while the 480x270 playfield layers and
 * the HUD safe area are fit-scaled and centered (nothing cropped on 4:3/21:9;
 * on 16:9 fit == cover so everything is pixel-identical).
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
import type { BakedAsset, BakedClip, BakedSpriteSet } from './bakedSprites';

export interface RendererDeps {
  textures: ProceduralTextures;
  particles: ParticleSystem;
  parallax: ParallaxApi;
  effects: EffectsSystem;
  /** Baked schema-2 sprites; null/omitted (or a null asset) keeps procedural art. */
  baked?: BakedSpriteSet | null;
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
  /**
   * Resize the backing store and re-fit the hybrid viewports: cover-scaled
   * backdrop (sky + parallax), fit-scaled masked 480x270 playfield scene and
   * fit-scaled HUD safe area (width/height in backing pixels). The playfield
   * mask lives in sceneViewport-local coords so it follows automatically.
   */
  resize(width: number, height: number): void;
  destroy(): void;
}

interface ConveyorView {
  readonly sprite: TilingSprite;
}

/**
 * Per-sprite clip playback state (mutable, preallocated once per view).
 * `clip` is the active clip name; `time` is the dt-driven clip clock;
 * `frame` is the last applied frame index (texture/anchor swap only happens
 * when it changes); `done` holds the last frame of non-looping clips.
 */
interface ClipPlayback {
  clip: string;
  time: number;
  frame: number;
  done: boolean;
}

function createPlayback(): ClipPlayback {
  return { clip: '', time: 0, frame: -1, done: false };
}

function resetPlayback(pb: ClipPlayback): void {
  pb.clip = '';
  pb.time = 0;
  pb.frame = -1;
  pb.done = false;
}

/** Apply a specific clip frame, swapping texture/anchor only on change. */
function applyClipFrame(sprite: Sprite, pb: ClipPlayback, clip: BakedClip, index: number): void {
  const count = clip.frames.length;
  if (count === 0) return;
  const idx = Math.max(0, Math.min(count - 1, index));
  if (pb.clip !== clip.name) {
    pb.clip = clip.name;
    pb.time = 0;
    pb.frame = -1;
    pb.done = false;
  }
  if (pb.frame !== idx) {
    pb.frame = idx;
    const texture = clip.frames[idx];
    if (texture && sprite.texture !== texture) sprite.texture = texture;
    const pivot = clip.pivots[idx];
    if (pivot && (sprite.anchor.x !== pivot.u || sprite.anchor.y !== pivot.v)) {
      sprite.anchor.set(pivot.u, pivot.v);
    }
  }
  if (!clip.loop && idx >= count - 1) pb.done = true;
}

/**
 * Advance a baked clip by `dt` (dt = 0 freezes on pause) and apply its frame.
 * Looping clips wrap; non-looping clips clamp/hold their final frame.
 */
function playClip(
  sprite: Sprite,
  pb: ClipPlayback,
  clip: BakedClip,
  dt: number,
  restart = false,
): void {
  const count = clip.frames.length;
  if (count === 0) return;
  if (restart || pb.clip !== clip.name) {
    pb.clip = clip.name;
    pb.time = 0;
    pb.frame = -1;
    pb.done = false;
  } else if (!pb.done && dt > 0) {
    pb.time += dt;
  }
  let idx = Math.floor(pb.time * clip.fps);
  if (clip.loop) {
    if (idx < 0) idx = 0;
    idx = idx % count;
  } else if (idx >= count) {
    idx = count - 1;
  }
  applyClipFrame(sprite, pb, clip, idx);
}

/** First frame of a clip from a baked asset (for single-frame `bind` props). */
function clipFirstFrame(asset: BakedAsset | null, clipName: string): Texture | null {
  const clip = asset?.clips[clipName];
  return clip && clip.frames.length > 0 ? (clip.frames[0] ?? null) : null;
}

/** Pivot ratio of a clip's first frame, if the clip exists. */
function clipFirstPivot(asset: BakedAsset | null, clipName: string): { u: number; v: number } | null {
  const clip = asset?.clips[clipName];
  return clip && clip.pivots.length > 0 ? (clip.pivots[0] ?? null) : null;
}

interface AnchorView {
  readonly sprite: Sprite;
  readonly asset: BakedAsset | null;
  readonly pb: ClipPlayback;
}

interface CrateView {
  readonly sprite: Sprite;
  readonly baseScaleX: number;
  readonly baseScaleY: number;
  readonly asset: BakedAsset | null;
  readonly pb: ClipPlayback;
}

interface GearView {
  readonly sprite: Sprite;
  readonly baseScale: number;
}

interface EnemyView {
  readonly sprite: Sprite;
  readonly kind: 'turret' | 'drone';
  readonly asset: BakedAsset | null;
  readonly pb: ClipPlayback;
  prevFireTimer: number;
  prevHitFlash: number;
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
  const baked = deps.baked ?? null;
  // Cached per-asset references: `null` falls back to procedural textures.
  const heroAsset = baked?.hero ?? null;
  const crateAsset = baked?.crate ?? null;
  const turretAsset = baked?.turret ?? null;
  const droneAsset = baked?.drone ?? null;
  const gearAsset = baked?.gear ?? null;
  const clogAsset = baked?.clog ?? null;
  const anchorAsset = baked?.anchor ?? null;
  const clockAsset = baked?.clock ?? null;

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

  // Parallax background (layers 1-5: sky, ridges, pines, forest, near saucer/beam).
  // Falling snow is intentionally not rendered: `parallax.foreground` and
  // `particles.containers.snow` stay off-stage (their APIs/types are preserved)
  // and `foregroundLayer` remains an empty ordered slot.
  parallax.root.position.set(0, 0);
  parallaxLayer.addChild(parallax.root);

  // Pooled particle systems assigned to their review-mandated layers.
  decalLayer.addChild(
    particles.containers.casings,
    particles.containers.shards,
    particles.containers.smoke,
  );
  fxLayer.addChild(effects.root, particles.containers.sparks);

  // Hybrid full-bleed viewport hierarchy (no black bars on any aspect ratio,
  // and the entire 480x270 playfield always visible):
  //  - backdropViewport: sky + parallax layers, COVER-scaled and centered, so
  //    the atmospheric backdrop fills the whole canvas edge-to-edge behind
  //    everything (the 480x270 logical backdrop content crops inward only, so
  //    it always covers the viewport with no gaps).
  //  - sceneViewport: tiles/decals/entities/FX/bullets/foreground (the
  //    playfield), FIT-scaled and centered, so the full 480x270 room is never
  //    cropped on 4:3 / 21:9 / portrait. Masked to the 480x270 playfield rect
  //    in viewport-local coordinates so the ~2px ceiling-tile camera overhang,
  //    screen-shake offsets and out-of-room particles/casings can never bleed
  //    into the backdrop strips outside the fit rect (mask scales/translates
  //    with sceneViewport, so it tracks resizes without redraw).
  //  - hudViewport: HUD/menus/receipt in the FIT-scaled safe area. Dim rects
  //    inside the HUD/menu roots are stretched by main's resize hook to cover
  //    the full backing canvas (see setDimExtent) so outer strips dim too.
  // On 16:9 fit == cover and all three viewports coincide (pixel-identical).
  const backdropViewport = new Container();
  backdropViewport.label = 'backdropViewport';
  const sceneViewport = new Container();
  sceneViewport.label = 'sceneViewport';
  const hudViewport = new Container();
  hudViewport.label = 'hudViewport';
  // Playfield clip mask: 480x270 logical rect in sceneViewport-local space.
  const sceneMask = new Graphics().rect(0, 0, VIEW_W, VIEW_H).fill(0xffffff);
  sceneMask.label = 'sceneMask';
  sceneViewport.addChild(sceneMask);
  sceneViewport.mask = sceneMask;
  backdropViewport.addChild(skyLayer, parallaxLayer);
  sceneViewport.addChild(
    worldTilesLayer,
    decalLayer,
    entityLayer,
    fxLayer,
    bulletLayer,
    foregroundLayer,
  );
  hudViewport.addChild(hudLayer);
  app.stage.addChild(backdropViewport, sceneViewport, hudViewport);

  let viewportW = Math.max(1, app.screen.width);
  let viewportH = Math.max(1, app.screen.height);
  const applyViewports = (): void => {
    const cover = Math.max(viewportW / VIEW_W, viewportH / VIEW_H);
    backdropViewport.scale.set(cover);
    backdropViewport.position.set(
      Math.round((viewportW - VIEW_W * cover) / 2),
      Math.round((viewportH - VIEW_H * cover) / 2),
    );
    const fit = Math.min(viewportW / VIEW_W, viewportH / VIEW_H);
    const fitX = Math.round((viewportW - VIEW_W * fit) / 2);
    const fitY = Math.round((viewportH - VIEW_H * fit) / 2);
    sceneViewport.scale.set(fit);
    sceneViewport.position.set(fitX, fitY);
    hudViewport.scale.set(fit);
    hudViewport.position.set(fitX, fitY);
  };
  applyViewports();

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
  const clockPlayback: ClipPlayback = createPlayback();
  const heroPlayback: ClipPlayback = createPlayback();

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
        let canFlip = false;
        if (id === 1) {
          // Exposed solid tops (empty tile above, not the ceiling row) get the
          // snow-capped tile; interior/ceiling structure uses the steel plate.
          const above = ty > 0 ? (tiles[(ty - 1) * w + tx] ?? 0) : 1;
          const exposedTop = ty > 0 && above === 0;
          texture = textures.get(exposedTop ? 'tile_solid' : 'tile_solid_alt');
          canFlip = true;
        } else if (id === 2) {
          texture = textures.get('tile_oneway');
          canFlip = true;
        } else if (id === 3) {
          texture = textures.get('tile_slope_ur');
        } else {
          texture = textures.get('tile_slope_ul');
        }
        const sprite = new Sprite({ texture, roundPixels: true });
        if (canFlip && ((tx + ty) & 1) === 1) {
          sprite.scale.x = -1;
          sprite.x = (tx + 1) * ts;
        } else {
          sprite.x = tx * ts;
        }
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

    resetPlayback(clockPlayback);
    resetPlayback(heroPlayback);

    // Grapple anchor markers (baked `idle`/`attached` clips when available).
    const anchorIdleFrame = clipFirstFrame(anchorAsset, 'idle');
    const anchorIdlePivot = clipFirstPivot(anchorAsset, 'idle');
    const anchorIdleTex = anchorIdleFrame ?? textures.get('anchor');
    const anchors = world.tileMap.grappleAnchors;
    for (let i = 0; i < anchors.length; i++) {
      const anchor = anchors[i];
      if (!anchor) continue;
      const sprite = new Sprite({ texture: anchorIdleTex, roundPixels: true });
      sprite.anchor.set(anchorIdlePivot?.u ?? 0.5, anchorIdlePivot?.v ?? 0.5);
      sprite.x = Math.round(anchor.x);
      sprite.y = Math.round(anchor.y);
      entityLayer.addChild(sprite);
      anchorViews.push({ sprite, asset: anchorAsset, pb: createPlayback() });
    }

    // Punch-clock checkpoint (baked `idle`/`punched` clips when available).
    const cp = world.checkpoint;
    const clockIdleFrame = clipFirstFrame(clockAsset, 'idle');
    const clockPivot = clipFirstPivot(clockAsset, 'idle');
    checkpointSprite = new Sprite({
      texture: clockIdleFrame ?? textures.get('punch_clock'),
      roundPixels: true,
    });
    checkpointSprite.anchor.set(clockPivot?.u ?? 0.5, clockPivot?.v ?? 0.5);
    checkpointSprite.x = Math.round(cp.x);
    checkpointSprite.y = Math.round(cp.y);
    entityLayer.addChild(checkpointSprite);

    // Breakable crates (baked `idle`/`damaged` clips when available).
    const crateIdleFrame = clipFirstFrame(crateAsset, 'idle');
    const crateTex = crateIdleFrame ?? textures.get('crate');
    const cratePivot = clipFirstPivot(crateAsset, 'idle');
    const crateMeta = textures.meta('crate');
    const crateBaseW = crateIdleFrame ? crateIdleFrame.width : crateMeta.width;
    const crateBaseH = crateIdleFrame ? crateIdleFrame.height : crateMeta.height;
    for (let i = 0; i < world.crates.length; i++) {
      const crate = world.crates[i];
      if (!crate) continue;
      const baseScaleX = crate.width / crateBaseW;
      const baseScaleY = crate.height / crateBaseH;
      const sprite = new Sprite({ texture: crateTex, roundPixels: true });
      sprite.anchor.set(cratePivot?.u ?? 0.5, cratePivot?.v ?? 0.5);
      sprite.scale.set(baseScaleX, baseScaleY);
      entityLayer.addChild(sprite);
      crateViews.push({ sprite, baseScaleX, baseScaleY, asset: crateAsset, pb: createPlayback() });
    }

    // Rotating gears (baked `bind` frame; tip radius 20 logical matches scale 1).
    const gearBindFrame = clipFirstFrame(gearAsset, 'bind');
    const gearPivot = clipFirstPivot(gearAsset, 'bind');
    const gearTex = gearBindFrame ?? textures.get('gear');
    for (let i = 0; i < world.gears.length; i++) {
      const gear = world.gears[i];
      if (!gear) continue;
      const sprite = new Sprite({ texture: gearTex, roundPixels: true });
      sprite.anchor.set(gearPivot?.u ?? 0.5, gearPivot?.v ?? 0.5);
      const baseScale = gear.radius / GEAR_TIP_RADIUS;
      sprite.scale.set(baseScale);
      entityLayer.addChild(sprite);
      gearViews.push({ sprite, baseScale });
    }

    // Enemies (turret + light yankable drone), animated baked clips if loaded.
    for (let i = 0; i < world.enemies.length; i++) {
      const enemy = world.enemies[i];
      if (!enemy) continue;
      const kind: 'turret' | 'drone' = enemy.kind === 'turret' ? 'turret' : 'drone';
      const asset = kind === 'turret' ? turretAsset : droneAsset;
      const idleFrame = clipFirstFrame(asset, 'idle');
      const pivot = clipFirstPivot(asset, 'idle');
      const texture = idleFrame ?? textures.get(kind === 'turret' ? 'turret' : 'drone');
      const sprite = new Sprite({ texture, roundPixels: true });
      sprite.anchor.set(pivot?.u ?? 0.5, pivot?.v ?? 0.5);
      entityLayer.addChild(sprite);
      enemyViews.push({
        sprite,
        kind,
        asset,
        pb: createPlayback(),
        prevFireTimer: enemy.fireTimer,
        prevHitFlash: enemy.hitFlash,
      });
    }

    // Iron Clog projectile sprite (baked `bind` frame; hidden while world.clog is null).
    const clogBindFrame = clipFirstFrame(clogAsset, 'bind');
    const clogPivot = clipFirstPivot(clogAsset, 'bind');
    clogSprite = new Sprite({
      texture: clogBindFrame ?? textures.get('clog'),
      visible: false,
      roundPixels: true,
    });
    clogSprite.anchor.set(clogPivot?.u ?? 0.5, clogPivot?.v ?? 0.5);
    entityLayer.addChild(clogSprite);

    // Player sprite (baked hero clips or procedural frames; chosen in syncPlayer).
    const heroIdleFrame = clipFirstFrame(heroAsset, 'idle');
    const heroPivot = clipFirstPivot(heroAsset, 'idle');
    const idle0 = heroIdleFrame ?? textures.player.idle[0] ?? textures.get('player_idle_0');
    playerSprite = new Sprite({ texture: idle0, roundPixels: true });
    playerSprite.anchor.set(heroPivot?.u ?? 0.5, heroPivot?.v ?? 0.5);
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

  const syncAnchors = (world: WorldState, dt: number): void => {
    const g = world.player.grapple;
    const t = world.time;
    for (let i = 0; i < anchorViews.length; i++) {
      const view = anchorViews[i];
      if (!view) continue;
      const sprite = view.sprite;
      const attached = g.phase === 'attached' && g.anchorIndex === i;
      if (view.asset) {
        const clip = view.asset.clips[attached ? 'attached' : 'idle'] ?? view.asset.clips['idle'];
        if (clip) playClip(sprite, view.pb, clip, dt);
      }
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

  const syncCheckpoint = (world: WorldState, dt: number): void => {
    const sprite = checkpointSprite;
    if (!sprite) return;
    const cp = world.checkpoint;
    sprite.visible = true;
    sprite.x = Math.round(cp.x);
    sprite.y = Math.round(cp.y);
    const recent = cp.punched && world.tick - cp.lastPunchTick <= 24;
    if (clockAsset) {
      if (recent) {
        // `punched` plays once from the impact tick, then holds its final
        // frame until the recent-punch window ends and `idle` resumes.
        const punchedClip = clockAsset.clips['punched'];
        const idleClip = clockAsset.clips['idle'];
        if (punchedClip) {
          const sinceTicks = Math.max(0, world.tick - cp.lastPunchTick);
          const idx = Math.floor((sinceTicks / 60) * punchedClip.fps);
          applyClipFrame(sprite, clockPlayback, punchedClip, idx);
        } else if (idleClip) {
          playClip(sprite, clockPlayback, idleClip, dt);
        }
      } else {
        const idleClip = clockAsset.clips['idle'];
        if (idleClip) playClip(sprite, clockPlayback, idleClip, dt);
      }
    }
    if (recent) {
      const pulse = 1 + 0.12 * Math.sin(world.time * 42);
      sprite.scale.set(pulse);
      sprite.tint = 0xfff1c4;
    } else {
      sprite.scale.set(1);
      sprite.tint = 0xffffff;
    }
  };

  const syncCrates = (world: WorldState, dt: number): void => {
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
      if (view.asset) {
        const clip =
          (crate.maxHp > 0 && crate.hp < crate.maxHp * 0.5
            ? view.asset.clips['damaged']
            : view.asset.clips['idle']) ?? view.asset.clips['idle'];
        if (clip) playClip(sprite, view.pb, clip, dt);
      }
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

  const syncEnemies = (world: WorldState, dt: number): void => {
    const count = Math.min(enemyViews.length, world.enemies.length);
    for (let i = 0; i < count; i++) {
      const enemy: EnemyState | undefined = world.enemies[i];
      const view = enemyViews[i];
      if (!enemy || !view) continue;
      const sprite = view.sprite;
      const dead = enemy.mode === 'dead';
      if (dead && !view.asset) {
        sprite.visible = false;
        view.prevFireTimer = enemy.fireTimer;
        view.prevHitFlash = enemy.hitFlash;
        continue;
      }
      if (view.asset) {
        if (dead) {
          // Destroyed hull: `wreck` plays once and holds its final frame.
          const wreck = view.asset.clips['wreck'];
          if (wreck) playClip(sprite, view.pb, wreck, dt);
        } else {
          const idleClip = view.asset.clips['idle'];
          const fireClip = view.kind === 'turret' ? view.asset.clips['fire'] : null;
          const fired = enemy.fireTimer > view.prevFireTimer + 0.0001;
          const hit = enemy.hitFlash > 0 && view.prevHitFlash <= 0;
          const firing = fireClip !== null && view.pb.clip === 'fire' && !view.pb.done;
          if (fireClip && (fired || hit || firing)) {
            playClip(sprite, view.pb, fireClip, dt, fired || hit);
          } else if (idleClip) {
            playClip(sprite, view.pb, idleClip, dt);
          }
        }
      }
      view.prevFireTimer = enemy.fireTimer;
      view.prevHitFlash = enemy.hitFlash;
      sprite.visible = true;
      sprite.x = Math.round(enemy.x);
      sprite.y = Math.round(enemy.y);
      if (dead) {
        sprite.scale.set(enemy.facing, 1);
        sprite.tint = 0xffffff;
        sprite.alpha = 1;
        continue;
      }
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

  const syncPlayer = (world: WorldState, dt: number): void => {
    const sprite = playerSprite;
    if (!sprite) return;
    const p: PlayerState = world.player;
    if (!p.alive) {
      sprite.visible = false;
      return;
    }
    sprite.visible = true;
    if (heroAsset) {
      // Baked hero: the feet-center pivot lands on (player.x, feet bottom) so
      // standing and crouched feet stay planted; art faces right (flip below).
      sprite.x = Math.round(p.x);
      sprite.y = Math.round(p.y + p.height * 0.5);
      let clipName = 'idle';
      if (p.crouched) {
        // Crouch-walking plays the optional baked `crawl` clip when the atlas
        // ships one (feet stay anchored on the same 48x78 feet-center pivot);
        // stationary crouch — or an older bake without `crawl` — uses `crouch`.
        clipName = Math.abs(p.vx) > 8 && heroAsset.clips['crawl'] ? 'crawl' : 'crouch';
      } else if (p.dashTimer > 0 || p.dashDeflectActive) {
        clipName = 'dash';
      } else if (!p.grounded) {
        clipName = p.vy < 0 ? 'jump' : 'fall';
      } else if (Math.abs(p.vx) > 14) {
        clipName = 'run';
      }
      const clip = heroAsset.clips[clipName] ?? heroAsset.clips['idle'];
      if (clip) playClip(sprite, heroPlayback, clip, dt);
    } else {
      sprite.x = Math.round(p.x);
      sprite.y = Math.round(p.y);

      const frames = textures.player;
      let texture: Texture;
      if (p.crouched) {
        const crouchFrames = frames.crouch;
        const idx = Math.floor(world.time * 2.5) % Math.max(1, crouchFrames.length);
        texture = crouchFrames[idx] ?? crouchFrames[0] ?? sprite.texture;
      } else if (p.dashTimer > 0 || p.dashDeflectActive) {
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
    }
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
        // Player-driven parallax only (no idle time drift): layers shift
        // subtly as the player moves left/right and stop when the player stops.
        const focusX = world.player.x - (camX + VIEW_W * 0.5);
        const parallaxX = camX + focusX * 0.2;
        parallax.update(step, parallaxX);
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
      syncAnchors(world, step);
      syncCheckpoint(world, step);
      syncCrates(world, step);
      syncGears(world);
      syncEnemies(world, step);
      syncClog(world);
      syncPlayer(world, step);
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
      resetPlayback(clockPlayback);
      resetPlayback(heroPlayback);
    },

    resize(width: number, height: number): void {
      if (destroyed) return;
      const w = Math.max(1, Math.round(width));
      const h = Math.max(1, Math.round(height));
      if (app.renderer) app.renderer.resize(w, h);
      viewportW = w;
      viewportH = h;
      applyViewports();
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
      sceneViewport.mask = null;
      detachFromParent(sceneMask);
      sceneMask.destroy();
      detachFromParent(backdropViewport);
      detachFromParent(sceneViewport);
      detachFromParent(hudViewport);
      backdropViewport.destroy();
      sceneViewport.destroy();
      hudViewport.destroy();
    },
  };
}
