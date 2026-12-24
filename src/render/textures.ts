/**
 * Procedural pixel-art texture atlas for machinenstuermer.
 *
 * All Phase 0 art is generated at boot onto a single offscreen canvas and
 * exposed as nearest-neighbour PixiJS v8 `Texture` sub-frames sharing one
 * `CanvasSource` (so every sprite batches from the same atlas). Nothing is
 * generated per frame; call `getTextures()` once at boot and cache it.
 *
 * Palette discipline:
 * - Winter 2026 twilight palette for world/player/particles (WINTER_2026_PALETTE).
 * - Reserved hot threat palette for enemy projectiles/hazard markers only
 *   (THREAT_PALETTE: acid yellow, electric magenta, white-core crimson/white).
 */

import { CanvasSource, Rectangle, Texture, TextureStyle } from 'pixi.js';
import { THREAT_PALETTE, UI_PALETTE, WINTER_2026_PALETTE } from '../core/constants';

const P = WINTER_2026_PALETTE;
const T = THREAT_PALETTE;

// Derived shades (same hues as the winter palette, used for crisp pixel shading).
const SKIN = 0xe0ad84;
const SKIN_SHADOW = 0xb9805d;
const JACKET_SHADOW = 0x4d5a42;
const JACKET_LIGHT = 0x8c9a72;
const SCARF_SHADOW = 0xa3263a;
const GOGGLE_SHADE = 0x3bb8c9;
const WHITE = 0xffffff;
const SMOKE_LIGHT = 0xffffff;
const SMOKE_SHADE = 0x9aa0b4;

// ---------------------------------------------------------------------------
// Player animation frame keys
// ---------------------------------------------------------------------------

export const PLAYER_FRAME_KEYS = {
  idle: ['player_idle_0', 'player_idle_1'],
  run: ['player_run_0', 'player_run_1', 'player_run_2', 'player_run_3'],
  jump: ['player_jump_0', 'player_jump_1'],
  dash: ['player_dash_0', 'player_dash_1'],
} as const;

export type PlayerAnimState = keyof typeof PLAYER_FRAME_KEYS;

export const TEXTURE_KEYS = [
  // Tiles
  'tile_solid',
  'tile_solid_alt',
  'tile_oneway',
  'tile_slope_ur',
  'tile_slope_ul',
  // Hazards & world objects
  'conveyor',
  'crate',
  'turret',
  'drone',
  'gear',
  'clog',
  'anchor',
  'punch_clock',
  // Player frames
  'player_idle_0',
  'player_idle_1',
  'player_run_0',
  'player_run_1',
  'player_run_2',
  'player_run_3',
  'player_jump_0',
  'player_jump_1',
  'player_dash_0',
  'player_dash_1',
  // Projectiles & FX
  'enemy_bolt',
  'enemy_bolt_magenta',
  'enemy_bolt_crimson',
  'player_pellet',
  'muzzle_flash',
  'chain_link',
  'shockwave',
  // Pooled particle sprites
  'particle_spark',
  'particle_casing',
  'particle_snow',
  'particle_shard',
  'particle_smoke',
] as const;

export type TextureKey = (typeof TEXTURE_KEYS)[number];

export interface TextureInfo {
  readonly key: TextureKey;
  readonly width: number;
  readonly height: number;
  readonly anchorX: number;
  readonly anchorY: number;
}

export interface PlayerFrameTextures {
  readonly idle: readonly Texture[];
  readonly run: readonly Texture[];
  readonly jump: readonly Texture[];
  readonly dash: readonly Texture[];
}

export interface ProceduralTextures {
  /** Every texture by canonical key. */
  readonly textures: Readonly<Record<TextureKey, Texture>>;
  /** Dimension + recommended anchor metadata per key. */
  readonly info: Readonly<Record<TextureKey, TextureInfo>>;
  /** Grouped player animation frames. */
  readonly player: PlayerFrameTextures;
  /** Texture lookup helper. */
  get(key: TextureKey): Texture;
  /** Metadata lookup helper. */
  meta(key: TextureKey): TextureInfo;
  /** Destroy all generated textures and the shared atlas source. */
  destroy(): void;
}

// ---------------------------------------------------------------------------
// Pixel drawing helpers
// ---------------------------------------------------------------------------

function css(color: number): string {
  return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`;
}

function fill(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: number): void {
  ctx.fillStyle = css(color);
  ctx.fillRect(x, y, w, h);
}

function px(ctx: CanvasRenderingContext2D, x: number, y: number, color: number): void {
  ctx.fillStyle = css(color);
  ctx.fillRect(x, y, 1, 1);
}

function fillAlpha(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: number,
  alpha: number,
): void {
  const r = (color >> 16) & 0xff;
  const g = (color >> 8) & 0xff;
  const b = color & 0xff;
  ctx.fillStyle = `rgba(${r},${g},${b},${alpha})`;
  ctx.fillRect(x, y, w, h);
}

interface PixelSurface {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  ctx: CanvasRenderingContext2D;
}

function createSurface(width: number, height: number): PixelSurface {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('machinenstuermer textures: 2D canvas context unavailable');
    ctx.imageSmoothingEnabled = false;
    return { canvas, ctx };
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D | null;
    if (!ctx) throw new Error('machinenstuermer textures: OffscreenCanvas 2D context unavailable');
    ctx.imageSmoothingEnabled = false;
    return { canvas, ctx };
  }
  throw new Error('machinenstuermer textures: canvas-capable environment required');
}

// ---------------------------------------------------------------------------
// Tiles (16 x 16)
// ---------------------------------------------------------------------------

function drawSolidTile(ctx: CanvasRenderingContext2D, variant: 0 | 1): void {
  // Base plate.
  fill(ctx, 0, 0, 16, 16, P.tileMid);
  fill(ctx, 0, 12, 16, 4, P.tileDark);
  fill(ctx, 0, 11, 16, 1, P.tileMid);

  // Snow cap with a slightly irregular underside.
  fill(ctx, 0, 0, 16, 2, P.snowLight);
  for (let x = 0; x < 16; x++) {
    if ((x + variant * 3) % 5 < 2) px(ctx, x, 1, P.snowShadow);
    if (x % 4 === variant) px(ctx, x, 2, P.snowLight);
  }
  fill(ctx, 0, 2, 16, 1, P.snowShadow);
  px(ctx, 1 + variant * 2, 0, P.snowShadow);
  px(ctx, 9 + variant * 3, 0, P.snowShadow);

  // Beveled plate edge.
  fill(ctx, 0, 3, 16, 1, P.tileBevel);
  fill(ctx, 0, 4, 16, 1, P.tileLight);
  px(ctx, 0, 5, P.tileLight);
  px(ctx, 15, 5, P.tileLight);

  // Plate seams.
  fill(ctx, 0, 5, 1, 10, P.tileDark);
  fill(ctx, 15, 5, 1, 10, P.tileDark);
  fill(ctx, 1, 10, 14, 1, P.tileDark);
  const seamX = variant === 0 ? 8 : 5;
  fill(ctx, seamX, 6, 1, 4, P.tileDark);

  // Rivets.
  px(ctx, 3, 7, P.copper);
  px(ctx, 7, 7, P.tileBevel);
  px(ctx, 12, 7, P.copper);
  px(ctx, 3, 13, P.copper);
  px(ctx, 12, 13, P.copper);

  // Wear storytelling.
  if (variant === 0) {
    fill(ctx, 11, 12, 3, 2, P.moss);
    px(ctx, 12, 12, P.pineLight);
    px(ctx, 5, 8, P.tileLight);
    px(ctx, 6, 9, P.tileLight);
  } else {
    fill(ctx, 6, 5, 2, 4, P.rustDark);
    px(ctx, 6, 6, P.rustMid);
    px(ctx, 7, 7, P.rustMid);
    fill(ctx, 2, 12, 2, 2, P.moss);
  }

  // Bottom shadow lip.
  fill(ctx, 0, 15, 16, 1, P.tileDark);
}

function drawOneWayTile(ctx: CanvasRenderingContext2D): void {
  // Snow-dusted girder ledge; everything below y=7 stays transparent.
  fill(ctx, 0, 0, 16, 2, P.snowLight);
  for (let x = 0; x < 16; x += 3) px(ctx, x + 1, 1, P.snowShadow);
  fill(ctx, 0, 2, 16, 1, P.snowShadow);

  fill(ctx, 0, 3, 16, 1, P.tileBevel);
  fill(ctx, 0, 4, 16, 1, P.steel);
  fill(ctx, 1, 5, 14, 1, P.tileMid);
  fill(ctx, 1, 6, 14, 1, P.tileDark);
  fill(ctx, 0, 4, 1, 3, P.tileLight);
  fill(ctx, 15, 4, 1, 3, P.tileDark);

  // Bolts.
  px(ctx, 2, 4, P.copper);
  px(ctx, 7, 4, P.copper);
  px(ctx, 12, 4, P.copper);

  // Small icicles hanging off the underside.
  px(ctx, 4, 7, P.snowLight);
  px(ctx, 5, 7, P.snowShadow);
  px(ctx, 11, 7, P.snowLight);
}

function drawSlopeTile(ctx: CanvasRenderingContext2D, risingRight: boolean): void {
  for (let x = 0; x < 16; x++) {
    const top = risingRight ? 15 - x : x;
    fill(ctx, x, top, 1, 16 - top, P.tileMid);
    px(ctx, x, top, P.snowLight);
    if (top < 15) px(ctx, x, top + 1, P.snowShadow);
    if (top < 14) px(ctx, x, top + 2, P.tileLight);
    if (top < 14) px(ctx, x, 15, P.tileDark);
    if (top < 13) px(ctx, x, 14, P.tileDark);
  }
  // Rivets on the wedge body.
  if (risingRight ? 15 - 4 <= 12 : 4 <= 12) {
    px(ctx, 4, 12, P.copper);
    px(ctx, 4, 11, P.tileBevel);
  }
  if (risingRight ? 15 - 11 <= 12 : 11 <= 12) {
    px(ctx, 11, 12, P.copper);
    px(ctx, 11, 11, P.tileBevel);
  }
}

// ---------------------------------------------------------------------------
// World objects
// ---------------------------------------------------------------------------

function drawConveyorTile(ctx: CanvasRenderingContext2D): void {
  // Tileable horizontally; hazard amber chevrons read direction (right).
  fill(ctx, 0, 0, 16, 1, P.tileBevel);
  for (let x = 1; x < 16; x += 4) px(ctx, x, 0, T.hazardAmber);
  fill(ctx, 0, 1, 16, 1, P.tileLight);

  // Belt.
  fill(ctx, 0, 2, 16, 6, P.tileDark);
  fill(ctx, 0, 2, 16, 1, P.tileMid);

  // Two chevrons per tile (period 8 => seamless when tiled).
  for (const cx of [2, 10]) {
    px(ctx, cx, 3, T.hazardAmber);
    px(ctx, cx + 1, 4, T.hazardAmber);
    px(ctx, cx + 2, 5, T.hazardAmber);
    px(ctx, cx + 1, 6, T.hazardAmber);
    px(ctx, cx, 7, T.hazardAmber);
  }

  // Roller housing.
  fill(ctx, 0, 8, 16, 1, P.tileLight);
  fill(ctx, 0, 9, 16, 4, P.tileMid);
  for (const rx of [3, 11]) {
    fill(ctx, rx, 10, 3, 3, P.steel);
    px(ctx, rx, 10, P.snowLight);
    px(ctx, rx + 1, 11, P.tileDark);
    px(ctx, rx + 2, 12, P.tileDark);
  }
  fill(ctx, 0, 13, 16, 2, P.tileMid);
  fill(ctx, 0, 15, 16, 1, P.tileDark);
  fill(ctx, 0, 13, 16, 1, P.tileLight);
  px(ctx, 0, 15, P.tileDark);
}

function drawCrate(ctx: CanvasRenderingContext2D): void {
  // Snow-dusted breakable test crate.
  fill(ctx, 1, 0, 14, 2, P.snowLight);
  px(ctx, 2, 1, P.snowShadow);
  px(ctx, 9, 1, P.snowShadow);
  px(ctx, 13, 1, P.snowShadow);

  // Outer frame.
  fill(ctx, 1, 2, 14, 13, P.rustDark);
  fill(ctx, 2, 3, 12, 11, P.copper);
  fill(ctx, 3, 4, 10, 9, P.tileMid);

  // Inner planks.
  fill(ctx, 3, 6, 10, 1, P.rustDark);
  fill(ctx, 3, 11, 10, 1, P.rustDark);
  // Diagonal cross-brace.
  for (let i = 0; i < 7; i++) {
    px(ctx, 4 + i, 5 + i, P.rustMid);
    px(ctx, 10 - i, 5 + i, P.rustMid);
  }

  // Amber warning label.
  fill(ctx, 6, 8, 4, 3, P.cabinWindow);
  px(ctx, 7, 9, P.cabinDark);
  px(ctx, 7, 10, P.cabinDark);
  px(ctx, 8, 9, P.cabinDark);

  // Brass corner studs.
  px(ctx, 3, 4, P.brass);
  px(ctx, 12, 4, P.brass);
  px(ctx, 3, 12, P.brass);
  px(ctx, 12, 12, P.brass);

  // Bottom lip.
  fill(ctx, 1, 15, 14, 1, P.tileDark);
  fill(ctx, 1, 2, 14, 1, P.rustMid);
}

function drawTurret(ctx: CanvasRenderingContext2D): void {
  // Squat gray test turret (facing right; renderer flips for facing = -1).
  fill(ctx, 2, 13, 12, 2, P.tileDark);
  fill(ctx, 3, 12, 10, 2, P.tileMid);
  fill(ctx, 4, 11, 8, 1, P.tileLight);
  fill(ctx, 3, 14, 3, 1, P.tileDark);
  fill(ctx, 10, 14, 3, 1, P.tileDark);

  // Dome body.
  fill(ctx, 4, 6, 8, 6, P.saucerDark);
  fill(ctx, 5, 5, 6, 2, P.saucerSteel);
  fill(ctx, 5, 4, 4, 1, P.saucerSteel);
  fill(ctx, 6, 4, 2, 1, P.snowLight);
  fill(ctx, 5, 6, 6, 1, P.tileBevel);

  // Visor band.
  fill(ctx, 4, 8, 8, 2, P.tileDark);
  // Threat sensor eye.
  fill(ctx, 9, 8, 2, 2, T.acidYellow);
  px(ctx, 10, 8, T.whiteCore);
  px(ctx, 9, 9, T.hazardAmber);

  // Barrel.
  fill(ctx, 11, 9, 4, 2, P.steel);
  fill(ctx, 12, 9, 3, 1, P.tileBevel);
  fill(ctx, 15, 9, 1, 2, P.tileDark);

  // Rivets + antenna.
  px(ctx, 5, 10, P.brass);
  px(ctx, 8, 10, P.brass);
  px(ctx, 6, 3, P.steel);
  px(ctx, 6, 2, T.acidYellow);
  fill(ctx, 11, 13, 2, 1, P.saucerDark);
}

function drawDrone(ctx: CanvasRenderingContext2D): void {
  // Light yankable "Gray" saucer scout.
  // Dome + camera lens.
  fill(ctx, 6, 4, 4, 2, P.saucerSteel);
  fill(ctx, 7, 3, 2, 1, P.snowLight);
  fill(ctx, 7, 5, 2, 2, P.saucerDark);
  px(ctx, 7, 6, T.electricMagenta);
  px(ctx, 8, 5, T.whiteCore);

  // Saucer disc.
  fill(ctx, 1, 8, 14, 2, P.saucerDark);
  fill(ctx, 2, 7, 12, 1, P.saucerSteel);
  fill(ctx, 3, 7, 4, 1, P.snowLight);
  fill(ctx, 2, 7, 12, 3, P.saucerSteel);
  fill(ctx, 2, 9, 12, 1, P.saucerDark);

  // Underside + emerald emitter.
  fill(ctx, 4, 10, 8, 2, P.saucerDark);
  px(ctx, 7, 11, P.beamEmerald);
  px(ctx, 8, 11, P.beamEmeraldDim);
  px(ctx, 5, 12, P.steel);
  px(ctx, 10, 12, P.steel);

  // Antennae + running lights.
  px(ctx, 3, 6, P.steel);
  px(ctx, 12, 6, P.steel);
  px(ctx, 2, 5, P.saucerSteel);
  px(ctx, 13, 5, P.saucerSteel);
  px(ctx, 4, 9, T.electricMagenta);
  px(ctx, 11, 9, T.electricMagenta);
  px(ctx, 7, 8, P.tileBevel);
  px(ctx, 8, 8, P.tileBevel);
}

/** Gear texture tip radius in pixels (matches room0's gear collision radius 20 at scale 1). */
export const GEAR_TIP_RADIUS = 20;
/** Gear texture dimensions (40 x 40, centred). */
export const GEAR_TEXTURE_SIZE = 40;

function drawGear(ctx: CanvasRenderingContext2D): void {
  const cx = 20;
  const cy = 20;
  const teeth = 8;
  const rootR = 15.0;
  const tipR = GEAR_TIP_RADIUS;
  for (let y = 0; y < GEAR_TEXTURE_SIZE; y++) {
    for (let x = 0; x < GEAR_TEXTURE_SIZE; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const r = Math.hypot(dx, dy);
      if (r > tipR) continue;
      if (r < 3.2) continue; // transparent hub hole
      const angle = Math.atan2(dy, dx);
      const sector = ((angle + Math.PI) / (Math.PI * 2)) * teeth;
      const sectorIndex = Math.floor(sector);
      const frac = sector - sectorIndex;
      const toToothCenter = Math.abs(frac - 0.5);
      const limit = toToothCenter < 0.26 ? tipR : rootR;
      if (r > limit) continue;

      let color: number = P.tileMid;
      if (r > rootR + 0.2) {
        color = sectorIndex === 0 ? P.rustMid : P.steel;
        const light = (-dx - dy) / (r + 0.001);
        if (sectorIndex !== 0 && light > 0.4) color = P.tileBevel;
      } else if (r > 11.0) {
        color = P.tileMid;
        const light = (-dx - dy) / (r + 0.001);
        if (light > 0.35) color = P.tileLight;
        if (light < -0.5) color = P.tileDark;
      } else if (r > 5.8) {
        color = P.tileDark;
        if ((-dx - dy) / (r + 0.001) > 0.45) color = P.tileMid;
      } else {
        // Brass hub ring around the transparent axle hole.
        color = P.brass;
        if ((-dx - dy) / (r + 0.001) > 0.3) color = P.casingBrass;
        if (r < 4.2) color = P.rustMid;
      }
      px(ctx, x, y, color);
    }
  }
  // Hub rivets and a highlight glint.
  px(ctx, 27, 20, P.rustMid);
  px(ctx, 13, 20, P.rustDark);
  px(ctx, 20, 27, P.rustDark);
  px(ctx, 20, 13, P.casingBrass);
  px(ctx, 16, 16, P.tileBevel);
  px(ctx, 15, 15, P.snowLight);
}

function drawClog(ctx: CanvasRenderingContext2D): void {
  // Indestructible iron-shod wooden clog (facing right, 10x10).
  fill(ctx, 2, 8, 7, 1, P.tileDark); // sole
  fill(ctx, 1, 7, 2, 1, P.tileDark);

  // Wooden heel + vamp.
  fill(ctx, 1, 4, 4, 4, P.rustMid);
  fill(ctx, 1, 3, 3, 1, P.rustDark);
  px(ctx, 1, 4, P.rustDark);
  px(ctx, 2, 4, P.copper);
  px(ctx, 4, 5, P.copper);
  fill(ctx, 4, 5, 4, 3, P.copper);
  fill(ctx, 6, 7, 2, 1, P.rustMid);

  // Iron toe cap + band.
  fill(ctx, 8, 5, 1, 3, P.steel);
  px(ctx, 8, 5, P.tileBevel);
  px(ctx, 5, 4, P.steel);
  px(ctx, 6, 4, P.steel);
  px(ctx, 3, 5, P.steel);

  // Hobnails.
  px(ctx, 3, 7, P.brass);
  px(ctx, 5, 7, P.brass);
  px(ctx, 7, 6, P.casingBrass);
  px(ctx, 4, 6, P.rustDark);
}

function drawAnchor(ctx: CanvasRenderingContext2D): void {
  // Grapple anchor marker (12x12): steel ring, brass bolts, emerald glint.
  const cx = 6;
  const cy = 6;
  for (let y = 0; y < 12; y++) {
    for (let x = 0; x < 12; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const r = Math.hypot(dx, dy);
      if (r > 5.0) continue;
      if (r < 2.6) {
        if (r < 1.0) px(ctx, x, y, P.beamEmeraldDim);
        continue;
      }
      let color: number = P.steel;
      const light = (-dx - dy) / (r + 0.001);
      if (light > 0.4) color = P.tileBevel;
      if (light > 0.75) color = P.snowLight;
      if (light < -0.4) color = P.tileDark;
      px(ctx, x, y, color);
    }
  }
  px(ctx, 5, 5, P.beamEmerald);
  px(ctx, 6, 5, P.brass);
  px(ctx, 5, 6, P.brass);
  px(ctx, 6, 6, P.beamEmeraldDim);
  px(ctx, 1, 1, P.brass);
  px(ctx, 10, 1, P.brass);
  px(ctx, 1, 10, P.brass);
  px(ctx, 10, 10, P.brass);
}

function drawPunchClock(ctx: CanvasRenderingContext2D): void {
  // Mechanical punch-clock checkpoint (16x20).
  fill(ctx, 1, 18, 14, 2, P.tileDark);
  fill(ctx, 2, 17, 12, 1, P.tileMid);
  fill(ctx, 4, 16, 8, 1, P.tileLight);
  // Post.
  fill(ctx, 7, 13, 2, 4, P.steel);
  px(ctx, 7, 13, P.tileBevel);
  fill(ctx, 6, 13, 4, 1, P.tileDark);

  // Clock housing.
  fill(ctx, 2, 4, 12, 10, P.rustDark);
  fill(ctx, 3, 5, 10, 8, P.copper);
  fill(ctx, 3, 4, 10, 1, P.rustMid);
  // Snow on top.
  fill(ctx, 3, 3, 9, 2, P.snowLight);
  px(ctx, 4, 4, P.snowShadow);
  px(ctx, 9, 4, P.snowShadow);
  fill(ctx, 3, 3, 2, 1, P.snowShadow);

  // Clock face.
  fill(ctx, 5, 6, 6, 5, P.snowLight);
  px(ctx, 5, 6, P.snowShadow);
  px(ctx, 10, 6, P.tileBevel);
  px(ctx, 5, 10, P.snowShadow);
  px(ctx, 10, 10, P.tileBevel);
  // Hands + center pin.
  fill(ctx, 7, 7, 1, 3, P.cabinDark);
  px(ctx, 8, 8, P.cabinDark);
  px(ctx, 9, 8, P.cabinDark);
  px(ctx, 7, 8, P.rustDark);
  px(ctx, 7, 6, P.brass);

  // Time card slot.
  fill(ctx, 6, 11, 5, 2, UI_PALETTE.receiptPaper);
  px(ctx, 6, 12, UI_PALETTE.receiptShadow);
  px(ctx, 10, 12, UI_PALETTE.receiptShadow);
  px(ctx, 7, 11, P.cabinDark);
  px(ctx, 9, 11, P.cabinDark);

  // Punch lever on the right side.
  fill(ctx, 13, 9, 2, 2, P.steel);
  fill(ctx, 14, 7, 1, 3, P.tileBevel);
  px(ctx, 14, 6, P.scarfCrimson);
  px(ctx, 15, 7, P.brass);
  px(ctx, 2, 11, P.brass);
  px(ctx, 12, 11, P.brass);
}

// ---------------------------------------------------------------------------
// Player frames (16 x 24, facing right)
// ---------------------------------------------------------------------------

interface PlayerPose {
  dx: number;
  dy: number;
  backFootX: number;
  backFootY: number;
  frontFootX: number;
  frontFootY: number;
  backHandX: number;
  backHandY: number;
  frontHandX: number;
  frontHandY: number;
  scarfLen: number;
  scarfWave: number;
  streak: boolean;
  glow: boolean;
}

function drawScarfTail(ctx: CanvasRenderingContext2D, neckX: number, neckY: number, len: number, wave: number): void {
  for (let i = 0; i < len; i++) {
    const x = Math.max(0, neckX - i);
    const y = Math.max(0, Math.min(22, neckY + Math.round(Math.sin(i * 0.7 + wave * 1.4) * 1.3)));
    px(ctx, x, y, P.scarfCrimson);
    if (i % 3 === 1) px(ctx, x, y, SCARF_SHADOW);
    px(ctx, x, y + 1, i % 2 === 0 ? SCARF_SHADOW : P.scarfCrimson);
    if (i === len - 1) px(ctx, x, y + 2, SCARF_SHADOW);
  }
}

function drawLeg(
  ctx: CanvasRenderingContext2D,
  hipX: number,
  hipY: number,
  footX: number,
  footY: number,
  front: boolean,
): void {
  const pants = front ? P.tileMid : P.tileDark;
  const dx = footX - hipX;
  const dy = footY - hipY;
  const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = Math.round(hipX + dx * t);
    const y = Math.round(hipY + dy * t);
    px(ctx, x, y, pants);
    px(ctx, x + 1, y, pants);
    if (front && i % 3 === 0) px(ctx, x, y, P.tileLight);
  }
  // Heavy industrial boot.
  fill(ctx, footX - 1, footY, 4, 2, P.cabinDark);
  px(ctx, footX + 2, footY, P.steel);
  px(ctx, footX, footY, P.tileMid);
  px(ctx, footX - 1, footY + 1, P.tileDark);
}

function drawArm(
  ctx: CanvasRenderingContext2D,
  shoulderX: number,
  shoulderY: number,
  handX: number,
  handY: number,
  front: boolean,
): void {
  const sleeve = front ? P.canvasJacket : JACKET_SHADOW;
  const dx = handX - shoulderX;
  const dy = handY - shoulderY;
  const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = Math.round(shoulderX + dx * t);
    const y = Math.round(shoulderY + dy * t);
    px(ctx, x, y, sleeve);
    px(ctx, x, y + 1, sleeve);
  }
  fill(ctx, handX, handY + 1, 2, 2, SKIN);
  px(ctx, handX, handY + 1, SKIN_SHADOW);
}

function drawPlayerPose(ctx: CanvasRenderingContext2D, pose: PlayerPose): void {
  const dx = pose.dx;
  const dy = pose.dy;

  // Dash speed streaks behind the rebel.
  if (pose.streak) {
    fill(ctx, 0, 13 + dy, 3, 1, P.snowShadow);
    fill(ctx, 1, 18 + dy, 4, 1, P.goggleGlass);
    fill(ctx, 0, 7 + dy, 2, 1, P.snowLight);
  }

  // Scarf trails behind the neck.
  drawScarfTail(ctx, 7 + dx, 10 + dy, pose.scarfLen, pose.scarfWave);

  // Back limbs.
  drawArm(ctx, 7 + dx, 12 + dy, pose.backHandX, pose.backHandY, false);
  drawLeg(ctx, 7 + dx, 16 + dy, pose.backFootX, pose.backFootY, false);

  // Torso / jacket.
  fill(ctx, 6 + dx, 11 + dy, 5, 6, P.canvasJacket);
  fill(ctx, 6 + dx, 11 + dy, 1, 6, JACKET_SHADOW);
  fill(ctx, 10 + dx, 12 + dy, 1, 4, JACKET_LIGHT);
  // Scarf neck wrap (over jacket top).
  fill(ctx, 7 + dx, 10 + dy, 4, 2, P.scarfCrimson);
  fill(ctx, 8 + dx, 11 + dy, 3, 1, SCARF_SHADOW);
  px(ctx, 7 + dx, 10 + dy, P.scarfCrimson);
  // Belt + buckle.
  fill(ctx, 6 + dx, 16 + dy, 5, 1, P.cabinDark);
  px(ctx, 8 + dx, 16 + dy, P.brass);

  // Head + beanie + welding goggles.
  fill(ctx, 8 + dx, 4 + dy, 4, 5, SKIN);
  fill(ctx, 8 + dx, 4 + dy, 1, 5, SKIN_SHADOW);
  fill(ctx, 8 + dx, 3 + dy, 4, 2, P.cabinDark);
  fill(ctx, 9 + dx, 3 + dy, 2, 1, P.tileMid);
  fill(ctx, 8 + dx, 5 + dy, 4, 1, P.tileDark);
  fill(ctx, 10 + dx, 5 + dy, 2, 2, P.goggleGlass);
  px(ctx, 11 + dx, 5 + dy, pose.glow ? WHITE : P.snowLight);
  px(ctx, 10 + dx, 6 + dy, GOGGLE_SHADE);
  px(ctx, 11 + dx, 6 + dy, GOGGLE_SHADE);
  // Cracked Gen-1 chip behind the ear.
  px(ctx, 7 + dx, 6 + dy, P.brass);
  px(ctx, 7 + dx, 7 + dy, P.copper);
  // Mouth / soot.
  px(ctx, 11 + dx, 8 + dy, SKIN_SHADOW);
  px(ctx, 9 + dx, 8 + dy, SKIN_SHADOW);

  // Front limbs.
  drawLeg(ctx, 10 + dx, 16 + dy, pose.frontFootX, pose.frontFootY, true);
  drawArm(ctx, 10 + dx, 12 + dy, pose.frontHandX, pose.frontHandY, true);
}

function drawPlayerIdleFrame(ctx: CanvasRenderingContext2D, variant: 0 | 1): void {
  drawPlayerPose(ctx, {
    dx: 0,
    dy: variant,
    backFootX: 7,
    backFootY: 22,
    frontFootX: 10,
    frontFootY: 22,
    backHandX: 7,
    backHandY: 14,
    frontHandX: 12,
    frontHandY: 14 + variant,
    scarfLen: 4 + variant,
    scarfWave: variant * 2,
    streak: false,
    glow: false,
  });
}

function drawPlayerRunFrame(ctx: CanvasRenderingContext2D, frame: 0 | 1 | 2 | 3): void {
  if (frame === 0) {
    drawPlayerPose(ctx, {
      dx: 1,
      dy: 0,
      backFootX: 4,
      backFootY: 22,
      frontFootX: 12,
      frontFootY: 21,
      backHandX: 6,
      backHandY: 15,
      frontHandX: 13,
      frontHandY: 13,
      scarfLen: 6,
      scarfWave: 0,
      streak: false,
      glow: false,
    });
  } else if (frame === 1) {
    drawPlayerPose(ctx, {
      dx: 1,
      dy: 1,
      backFootX: 8,
      backFootY: 21,
      frontFootX: 10,
      frontFootY: 22,
      backHandX: 7,
      backHandY: 14,
      frontHandX: 12,
      frontHandY: 15,
      scarfLen: 7,
      scarfWave: 2,
      streak: false,
      glow: false,
    });
  } else if (frame === 2) {
    drawPlayerPose(ctx, {
      dx: 1,
      dy: 0,
      backFootX: 11,
      backFootY: 21,
      frontFootX: 6,
      frontFootY: 22,
      backHandX: 8,
      backHandY: 15,
      frontHandX: 11,
      frontHandY: 12,
      scarfLen: 5,
      scarfWave: 0,
      streak: false,
      glow: false,
    });
  } else {
    drawPlayerPose(ctx, {
      dx: 1,
      dy: 1,
      backFootX: 9,
      backFootY: 22,
      frontFootX: 8,
      frontFootY: 21,
      backHandX: 7,
      backHandY: 14,
      frontHandX: 12,
      frontHandY: 14,
      scarfLen: 7,
      scarfWave: -2,
      streak: false,
      glow: false,
    });
  }
}

function drawPlayerJumpFrame(ctx: CanvasRenderingContext2D, frame: 0 | 1): void {
  if (frame === 0) {
    // Rising: knees tucked, lead arm raised.
    drawPlayerPose(ctx, {
      dx: 0,
      dy: -1,
      backFootX: 6,
      backFootY: 20,
      frontFootX: 11,
      frontFootY: 19,
      backHandX: 5,
      backHandY: 11,
      frontHandX: 12,
      frontHandY: 9,
      scarfLen: 6,
      scarfWave: -2,
      streak: false,
      glow: true,
    });
  } else {
    // Falling: legs reaching for the ground, scarf streaming up.
    drawPlayerPose(ctx, {
      dx: 0,
      dy: 0,
      backFootX: 6,
      backFootY: 22,
      frontFootX: 11,
      frontFootY: 22,
      backHandX: 4,
      backHandY: 13,
      frontHandX: 13,
      frontHandY: 12,
      scarfLen: 5,
      scarfWave: -3,
      streak: false,
      glow: false,
    });
  }
}

function drawPlayerDashFrame(ctx: CanvasRenderingContext2D, frame: 0 | 1): void {
  if (frame === 0) {
    drawPlayerPose(ctx, {
      dx: 2,
      dy: 1,
      backFootX: 4,
      backFootY: 20,
      frontFootX: 6,
      frontFootY: 21,
      backHandX: 6,
      backHandY: 14,
      frontHandX: 9,
      frontHandY: 13,
      scarfLen: 9,
      scarfWave: 1,
      streak: true,
      glow: true,
    });
  } else {
    drawPlayerPose(ctx, {
      dx: 1,
      dy: 1,
      backFootX: 5,
      backFootY: 21,
      frontFootX: 7,
      frontFootY: 20,
      backHandX: 6,
      backHandY: 15,
      frontHandX: 10,
      frontHandY: 14,
      scarfLen: 8,
      scarfWave: 2,
      streak: true,
      glow: true,
    });
  }
}

// ---------------------------------------------------------------------------
// Projectiles & particles
// ---------------------------------------------------------------------------

function drawBolt(ctx: CanvasRenderingContext2D, bodyColor: number): void {
  // 6x6 hot projectile: reserved threat palette, white core.
  fill(ctx, 1, 1, 4, 4, bodyColor);
  px(ctx, 0, 2, bodyColor);
  px(ctx, 0, 3, bodyColor);
  px(ctx, 5, 2, bodyColor);
  px(ctx, 5, 3, bodyColor);
  px(ctx, 2, 0, bodyColor);
  px(ctx, 3, 0, bodyColor);
  px(ctx, 2, 5, bodyColor);
  px(ctx, 3, 5, bodyColor);
  fill(ctx, 2, 2, 2, 2, T.whiteCore);
  px(ctx, 1, 2, T.whiteCore);
  px(ctx, 2, 1, T.whiteCore);
}

function drawPlayerPellet(ctx: CanvasRenderingContext2D): void {
  // 4x4 warm rivet/projectile (not in reserved enemy threat palette).
  px(ctx, 1, 0, P.muzzleWarm);
  px(ctx, 2, 0, P.muzzleWarm);
  px(ctx, 0, 1, P.muzzleWarm);
  px(ctx, 3, 1, P.muzzleWarm);
  fill(ctx, 1, 1, 2, 2, WHITE);
  px(ctx, 0, 2, P.casingBrass);
  px(ctx, 3, 2, P.casingBrass);
  px(ctx, 1, 3, P.muzzleWarm);
  px(ctx, 2, 3, P.muzzleWarm);
}

function drawMuzzleFlash(ctx: CanvasRenderingContext2D): void {
  // 16x16 star-burst muzzle flash for the Pile-Driver (use additive tint).
  fill(ctx, 7, 7, 2, 2, WHITE);
  fill(ctx, 6, 7, 4, 2, P.muzzleWarm);
  fill(ctx, 7, 6, 2, 4, P.muzzleWarm);

  // Main horizontal / vertical spikes.
  fill(ctx, 1, 7, 2, 2, P.muzzleWarm);
  fill(ctx, 13, 7, 2, 2, P.muzzleWarm);
  fill(ctx, 7, 1, 2, 2, P.muzzleWarm);
  fill(ctx, 7, 13, 2, 2, P.muzzleWarm);
  px(ctx, 0, 8, P.sparkHot);
  px(ctx, 15, 8, P.sparkHot);
  px(ctx, 8, 0, P.sparkHot);
  px(ctx, 8, 15, P.sparkHot);

  // Diagonal embers + secondary sparkles.
  px(ctx, 4, 4, P.cabinWindow);
  px(ctx, 5, 5, P.muzzleWarm);
  px(ctx, 10, 10, P.muzzleWarm);
  px(ctx, 11, 11, P.cabinWindow);
  px(ctx, 11, 4, P.cabinWindow);
  px(ctx, 10, 5, P.muzzleWarm);
  px(ctx, 5, 10, P.muzzleWarm);
  px(ctx, 4, 11, P.cabinWindow);
  px(ctx, 3, 8, P.cabinWindow);
  px(ctx, 12, 8, P.cabinWindow);
  px(ctx, 8, 3, P.cabinWindow);
  px(ctx, 8, 12, P.cabinWindow);
}

function drawChainLink(ctx: CanvasRenderingContext2D): void {
  // 4x4 metal link for the Scrap-Whirl grapple chain.
  px(ctx, 1, 0, P.steel);
  px(ctx, 2, 0, P.tileBevel);
  px(ctx, 0, 1, P.steel);
  px(ctx, 3, 1, P.tileBevel);
  px(ctx, 0, 2, P.steel);
  px(ctx, 3, 2, P.steel);
  px(ctx, 1, 3, P.tileBevel);
  px(ctx, 2, 3, P.steel);
  px(ctx, 1, 1, P.brass);
  px(ctx, 2, 2, P.brass);
}

function drawShockwave(ctx: CanvasRenderingContext2D): void {
  // 32x32 tintable shockwave ring (white, use additive blend).
  const cx = 16;
  const cy = 16;
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const r = Math.hypot(dx, dy);
      if (r >= 13.2 && r <= 15.5) {
        fillAlpha(ctx, x, y, 1, 1, WHITE, r > 14.6 ? 0.95 : 0.6);
      } else if (r >= 9.5 && r <= 11.0) {
        if ((x + y) % 2 === 0) fillAlpha(ctx, x, y, 1, 1, WHITE, 0.25);
      } else if (r >= 4.0 && r <= 5.5) {
        fillAlpha(ctx, x, y, 1, 1, WHITE, 0.16);
      }
    }
  }
}

function drawParticleSpark(ctx: CanvasRenderingContext2D): void {
  // 4x4 hot spark.
  fill(ctx, 1, 0, 2, 1, P.sparkHot);
  fill(ctx, 0, 1, 1, 2, P.sparkHot);
  fill(ctx, 3, 1, 1, 2, P.sparkHot);
  fill(ctx, 1, 3, 2, 1, P.sparkHot);
  fill(ctx, 1, 1, 2, 2, WHITE);
  px(ctx, 1, 1, P.muzzleWarm);
}

function drawParticleCasing(ctx: CanvasRenderingContext2D): void {
  // 4x5 brass shell casing.
  fill(ctx, 1, 0, 2, 4, P.casingBrass);
  px(ctx, 1, 0, P.snowLight);
  px(ctx, 2, 0, P.brass);
  px(ctx, 1, 1, P.snowLight);
  px(ctx, 2, 2, P.brass);
  fill(ctx, 1, 4, 2, 1, P.rustDark);
  px(ctx, 2, 4, P.tileDark);
  px(ctx, 0, 1, P.brass);
  px(ctx, 3, 2, P.brass);
}

function drawParticleSnow(ctx: CanvasRenderingContext2D): void {
  // 3x3 soft snow flake.
  px(ctx, 1, 0, P.snowLight);
  px(ctx, 0, 1, P.snowLight);
  px(ctx, 1, 1, WHITE);
  px(ctx, 2, 1, P.snowShadow);
  px(ctx, 1, 2, P.snowShadow);
  px(ctx, 0, 0, P.snowShadow);
}

function drawParticleShard(ctx: CanvasRenderingContext2D): void {
  // 5x5 glass/metal shard triangle.
  px(ctx, 2, 0, P.goggleGlass);
  px(ctx, 1, 1, P.goggleGlass);
  px(ctx, 2, 1, P.snowLight);
  px(ctx, 3, 1, P.tileBevel);
  px(ctx, 0, 2, P.goggleGlass);
  px(ctx, 1, 2, P.snowLight);
  px(ctx, 2, 2, P.tileBevel);
  px(ctx, 1, 3, P.tileBevel);
  px(ctx, 2, 3, P.snowLight);
  px(ctx, 1, 4, P.snowShadow);
}

function drawParticleSmoke(ctx: CanvasRenderingContext2D): void {
  // 8x8 neutral grayscale puff for tinting (smoke / toner).
  const cx = 3.5;
  const cy = 3.5;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.hypot(dx * 0.95, dy * 1.05);
      if (d > 3.9) continue;
      const alpha = d < 1.8 ? 0.9 : d < 2.8 ? 0.62 : 0.32;
      const color = d < 1.8 ? SMOKE_LIGHT : d < 2.8 ? SMOKE_LIGHT : SMOKE_SHADE;
      fillAlpha(ctx, x, y, 1, 1, color, alpha);
    }
  }
  // A couple of asymmetric lobes so the puff does not look perfectly radial.
  px(ctx, 2, 2, SMOKE_LIGHT);
  px(ctx, 5, 4, SMOKE_LIGHT);
  fillAlpha(ctx, 5, 3, 1, 1, SMOKE_LIGHT, 0.75);
  fillAlpha(ctx, 2, 4, 1, 1, SMOKE_SHADE, 0.7);
}

// ---------------------------------------------------------------------------
// Texture definitions
// ---------------------------------------------------------------------------

interface TextureDef {
  readonly width: number;
  readonly height: number;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly draw: (ctx: CanvasRenderingContext2D) => void;
}

const CENTER = { anchorX: 0.5, anchorY: 0.5 } as const;

const TEXTURE_DEFS: Record<TextureKey, TextureDef> = {
  tile_solid: { width: 16, height: 16, anchorX: 0, anchorY: 0, draw: (ctx) => drawSolidTile(ctx, 0) },
  tile_solid_alt: { width: 16, height: 16, anchorX: 0, anchorY: 0, draw: (ctx) => drawSolidTile(ctx, 1) },
  tile_oneway: { width: 16, height: 16, anchorX: 0, anchorY: 0, draw: (ctx) => drawOneWayTile(ctx) },
  tile_slope_ur: { width: 16, height: 16, anchorX: 0, anchorY: 0, draw: (ctx) => drawSlopeTile(ctx, true) },
  tile_slope_ul: { width: 16, height: 16, anchorX: 0, anchorY: 0, draw: (ctx) => drawSlopeTile(ctx, false) },

  conveyor: { width: 16, height: 16, anchorX: 0, anchorY: 0, draw: (ctx) => drawConveyorTile(ctx) },
  crate: { width: 16, height: 16, ...CENTER, draw: (ctx) => drawCrate(ctx) },
  turret: { width: 16, height: 16, ...CENTER, draw: (ctx) => drawTurret(ctx) },
  drone: { width: 16, height: 16, ...CENTER, draw: (ctx) => drawDrone(ctx) },
  gear: {
    width: GEAR_TEXTURE_SIZE,
    height: GEAR_TEXTURE_SIZE,
    ...CENTER,
    draw: (ctx) => drawGear(ctx),
  },
  clog: { width: 10, height: 10, ...CENTER, draw: (ctx) => drawClog(ctx) },
  anchor: { width: 12, height: 12, ...CENTER, draw: (ctx) => drawAnchor(ctx) },
  punch_clock: { width: 16, height: 20, ...CENTER, draw: (ctx) => drawPunchClock(ctx) },

  player_idle_0: { width: 16, height: 24, ...CENTER, draw: (ctx) => drawPlayerIdleFrame(ctx, 0) },
  player_idle_1: { width: 16, height: 24, ...CENTER, draw: (ctx) => drawPlayerIdleFrame(ctx, 1) },
  player_run_0: { width: 16, height: 24, ...CENTER, draw: (ctx) => drawPlayerRunFrame(ctx, 0) },
  player_run_1: { width: 16, height: 24, ...CENTER, draw: (ctx) => drawPlayerRunFrame(ctx, 1) },
  player_run_2: { width: 16, height: 24, ...CENTER, draw: (ctx) => drawPlayerRunFrame(ctx, 2) },
  player_run_3: { width: 16, height: 24, ...CENTER, draw: (ctx) => drawPlayerRunFrame(ctx, 3) },
  player_jump_0: { width: 16, height: 24, ...CENTER, draw: (ctx) => drawPlayerJumpFrame(ctx, 0) },
  player_jump_1: { width: 16, height: 24, ...CENTER, draw: (ctx) => drawPlayerJumpFrame(ctx, 1) },
  player_dash_0: { width: 16, height: 24, ...CENTER, draw: (ctx) => drawPlayerDashFrame(ctx, 0) },
  player_dash_1: { width: 16, height: 24, ...CENTER, draw: (ctx) => drawPlayerDashFrame(ctx, 1) },

  enemy_bolt: { width: 6, height: 6, ...CENTER, draw: (ctx) => drawBolt(ctx, T.acidYellow) },
  enemy_bolt_magenta: { width: 6, height: 6, ...CENTER, draw: (ctx) => drawBolt(ctx, T.electricMagenta) },
  enemy_bolt_crimson: { width: 6, height: 6, ...CENTER, draw: (ctx) => drawBolt(ctx, T.crimson) },
  player_pellet: { width: 4, height: 4, ...CENTER, draw: (ctx) => drawPlayerPellet(ctx) },

  muzzle_flash: { width: 16, height: 16, ...CENTER, draw: (ctx) => drawMuzzleFlash(ctx) },
  chain_link: { width: 4, height: 4, ...CENTER, draw: (ctx) => drawChainLink(ctx) },
  shockwave: { width: 32, height: 32, ...CENTER, draw: (ctx) => drawShockwave(ctx) },

  particle_spark: { width: 4, height: 4, ...CENTER, draw: (ctx) => drawParticleSpark(ctx) },
  particle_casing: { width: 4, height: 5, ...CENTER, draw: (ctx) => drawParticleCasing(ctx) },
  particle_snow: { width: 3, height: 3, ...CENTER, draw: (ctx) => drawParticleSnow(ctx) },
  particle_shard: { width: 5, height: 5, ...CENTER, draw: (ctx) => drawParticleShard(ctx) },
  particle_smoke: { width: 8, height: 8, ...CENTER, draw: (ctx) => drawParticleSmoke(ctx) },
};

// ---------------------------------------------------------------------------
// Atlas packing + registry
// ---------------------------------------------------------------------------

const ATLAS_WIDTH = 256;
const ATLAS_PADDING = 1;

interface PlacedTexture {
  readonly key: TextureKey;
  readonly x: number;
  readonly y: number;
  readonly def: TextureDef;
}

function packAtlas(): { placed: PlacedTexture[]; height: number } {
  const placed: PlacedTexture[] = [];
  let cursorX = ATLAS_PADDING;
  let cursorY = ATLAS_PADDING;
  let rowHeight = 0;

  for (const key of TEXTURE_KEYS) {
    const def = TEXTURE_DEFS[key];
    if (cursorX + def.width + ATLAS_PADDING > ATLAS_WIDTH) {
      cursorX = ATLAS_PADDING;
      cursorY += rowHeight + ATLAS_PADDING;
      rowHeight = 0;
    }
    placed.push({ key, x: cursorX, y: cursorY, def });
    cursorX += def.width + ATLAS_PADDING;
    rowHeight = Math.max(rowHeight, def.height);
  }

  let height = cursorY + rowHeight + ATLAS_PADDING;
  // Small power-of-two height for tidy GPU uploads.
  let pot = 1;
  while (pot < height) pot *= 2;
  height = pot;
  return { placed, height };
}

/**
 * Generate every procedural texture fresh into a single shared atlas source.
 * Call once at boot (or use `getTextures()` which caches the singleton).
 */
export function generateTextures(): ProceduralTextures {
  // Required before creating pixel-art textures (PixiJS v8 nearest sampling).
  TextureStyle.defaultOptions.scaleMode = 'nearest';

  const { placed, height } = packAtlas();
  const atlas = createSurface(ATLAS_WIDTH, height);
  atlas.ctx.clearRect(0, 0, ATLAS_WIDTH, height);

  for (const entry of placed) {
    const spriteSurface = createSurface(entry.def.width, entry.def.height);
    entry.def.draw(spriteSurface.ctx);
    atlas.ctx.drawImage(spriteSurface.canvas, entry.x, entry.y);
  }

  const source = new CanvasSource({
    resource: atlas.canvas,
    scaleMode: 'nearest',
    resolution: 1,
  });

  const textures = {} as Record<TextureKey, Texture>;
  const info = {} as Record<TextureKey, TextureInfo>;

  for (const entry of placed) {
    const { key, def, x, y } = entry;
    const texture = new Texture({
      source,
      frame: new Rectangle(x, y, def.width, def.height),
      label: key,
      defaultAnchor: { x: def.anchorX, y: def.anchorY },
    });
    textures[key] = texture;
    info[key] = {
      key,
      width: def.width,
      height: def.height,
      anchorX: def.anchorX,
      anchorY: def.anchorY,
    };
  }

  const framesFromKeys = (keys: readonly TextureKey[]): readonly Texture[] => keys.map((key) => textures[key]);

  const player: PlayerFrameTextures = {
    idle: framesFromKeys(PLAYER_FRAME_KEYS.idle),
    run: framesFromKeys(PLAYER_FRAME_KEYS.run),
    jump: framesFromKeys(PLAYER_FRAME_KEYS.jump),
    dash: framesFromKeys(PLAYER_FRAME_KEYS.dash),
  };

  let destroyed = false;

  return {
    textures,
    info,
    player,
    get(key: TextureKey): Texture {
      return textures[key];
    },
    meta(key: TextureKey): TextureInfo {
      return info[key];
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      for (const key of TEXTURE_KEYS) {
        textures[key].destroy(false);
      }
      source.destroy();
    },
  };
}

let cachedTextures: ProceduralTextures | null = null;

/** Lazily generate and cache the global procedural texture registry. */
export function getTextures(): ProceduralTextures {
  if (!cachedTextures) {
    cachedTextures = generateTextures();
  }
  return cachedTextures;
}

/** Destroy and clear the cached global registry (app teardown / tests). */
export function destroyTextures(): void {
  if (cachedTextures) {
    cachedTextures.destroy();
    cachedTextures = null;
  }
}
