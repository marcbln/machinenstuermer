/**
 * High-density procedural pixel-art atlas for machinenstuermer.
 *
 * ART_SCALE = 3 authored texels per logical world unit (16px tile -> 48x48
 * texels, hero 16x26 logical -> 48x78 texels). Textures are generated once at
 * boot onto offscreen canvases and exposed as PixiJS v8 nearest-sampled
 * `Texture` sub-frames from a single high-res `CanvasSource` (resolution 3,
 * so texture.width/height remain in logical world units and every existing
 * world-space layout/hitbox alignment stays exact while rendering crisply at
 * native display density).
 *
 * Palette: lush winter-2026 twilight ramps (WINTER_2026_PALETTE + additive
 * ART_PALETTE), reserved THREAT_PALETTE for enemy projectiles/hazards only.
 */

import { CanvasSource, Rectangle, Texture, TextureStyle } from 'pixi.js';
import {
  ART_PALETTE as A,
  THREAT_PALETTE as T,
  UI_PALETTE as U,
  WINTER_2026_PALETTE as P,
} from '../core/constants';

/** Authored texels per logical world unit. */
export const ART_SCALE = 3;
const S = ART_SCALE;

// ---------------------------------------------------------------------------
// Public keys / metadata contracts
// ---------------------------------------------------------------------------

export const PLAYER_FRAME_KEYS = {
  idle: ['player_idle_0', 'player_idle_1'],
  run: ['player_run_0', 'player_run_1', 'player_run_2', 'player_run_3'],
  jump: ['player_jump_0', 'player_jump_1'],
  dash: ['player_dash_0', 'player_dash_1'],
  crouch: ['player_crouch_0', 'player_crouch_1'],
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
  'player_crouch_0',
  'player_crouch_1',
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
  readonly crouch: readonly Texture[];
}

export interface ProceduralTextures {
  readonly textures: Readonly<Record<TextureKey, Texture>>;
  readonly info: Readonly<Record<TextureKey, TextureInfo>>;
  readonly player: PlayerFrameTextures;
  get(key: TextureKey): Texture;
  meta(key: TextureKey): TextureInfo;
  destroy(): void;
}

/** Gear texture tip radius in logical pixels (matches room0 collision radius 20 at scale 1). */
export const GEAR_TIP_RADIUS = 20;
/** Gear logical texture dimensions (40 x 40, centred). */
export const GEAR_TEXTURE_SIZE = 40;

// ---------------------------------------------------------------------------
// Drawing primitives (all coordinates in authored texels)
// ---------------------------------------------------------------------------

function css(color: number): string {
  return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`;
}

function fill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: number,
  alpha = 1,
): void {
  if (w <= 0 || h <= 0) return;
  if (alpha >= 1) {
    ctx.fillStyle = css(color);
  } else {
    const r = (color >> 16) & 0xff;
    const g = (color >> 8) & 0xff;
    const b = color & 0xff;
    ctx.fillStyle = `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha))})`;
  }
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function px(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: number,
  alpha = 1,
): void {
  fill(ctx, x, y, 1, 1, color, alpha);
}

function mix(a: number, b: number, t: number): number {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  const r = Math.round(ar + (br - ar) * k);
  const g = Math.round(ag + (bg - ag) * k);
  const bl = Math.round(ab + (bb - ab) * k);
  return (r << 16) | (g << 8) | bl;
}

function shade(color: number, amount: number): number {
  return amount >= 0 ? mix(color, 0xffffff, amount) : mix(color, 0x05070f, -amount);
}

function hash2(x: number, y: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Deterministic sparse speckle noise inside a rect. */
function speckle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: number,
  density: number,
  seed = 0,
  alpha = 1,
): void {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.floor(x + w);
  const y1 = Math.floor(y + h);
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) {
      if (hash2(xx + seed * 53, yy + seed * 17) < density) {
        px(ctx, xx, yy, color, alpha);
      }
    }
  }
}

function fillEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: number,
  alpha = 1,
): void {
  const y0 = Math.floor(cy - ry);
  const y1 = Math.ceil(cy + ry);
  for (let y = y0; y <= y1; y++) {
    const dy = (y + 0.5 - cy) / ry;
    const v = 1 - dy * dy;
    if (v <= 0) continue;
    const half = rx * Math.sqrt(v);
    const left = Math.round(cx - half);
    const right = Math.round(cx + half);
    if (right > left) fill(ctx, left, y, right - left, 1, color, alpha);
  }
}

function drawSnowClump(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  light: number,
  mid: number,
  shadow: number,
): void {
  const r = Math.max(1, Math.round(size));
  for (let dy = -r; dy <= r; dy++) {
    const half = r - Math.abs(dy);
    if (half <= 0) continue;
    const color = dy < 0 ? light : dy > 0 ? shadow : mid;
    fill(ctx, cx - half, cy + dy, half * 2 + 1, 1, color);
  }
  fill(ctx, cx - 1, cy - 1, 2, 1, A.snowWhite);
}

interface Ramp {
  outline: number;
  dark: number;
  mid: number;
  light: number;
  hi: number;
}

const STEEL: Ramp = {
  outline: A.steelOutline,
  dark: A.steelDark,
  mid: A.steelMid,
  light: A.steelLight,
  hi: A.steelHi,
};
const BRASS: Ramp = {
  outline: A.brassDark,
  dark: A.brassDark,
  mid: A.brassMid,
  light: A.brassLight,
  hi: A.brassHi,
};

/** Beveled metal panel with top/left light, bottom/right shadow and speckle. */
function bevelBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: Ramp,
  seed = 0,
  body: number = r.mid,
): void {
  fill(ctx, x, y, w, h, r.outline);
  fill(ctx, x + 1, y + 1, w - 2, h - 2, body);
  fill(ctx, x + 1, y + 1, w - 2, 1, r.light);
  fill(ctx, x + 1, y + 1, 1, h - 2, r.light);
  fill(ctx, x + 2, y + 2, Math.max(0, w - 4), 1, r.hi, 0.75);
  fill(ctx, x + 1, y + h - 2, w - 2, 1, r.dark);
  fill(ctx, x + w - 2, y + 1, 1, h - 2, r.dark);
  fill(ctx, x + 1, y + h - 1, w - 2, 1, r.outline);
  speckle(ctx, x + 2, y + 2, w - 4, h - 4, r.dark, 0.06, seed);
  speckle(ctx, x + 2, y + 2, w - 4, h - 4, r.light, 0.045, seed + 7);
}

function rivet(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size = 3,
  ramp: Ramp = BRASS,
): void {
  fill(ctx, x, y, size, size, ramp.outline);
  fill(ctx, x + (size >= 3 ? 1 : 0), y + (size >= 3 ? 1 : 0), Math.max(1, size - 2), Math.max(1, size - 2), ramp.light);
  px(ctx, x + 1, y + 1, ramp.hi);
  if (size >= 4) px(ctx, x + size - 2, y + size - 2, ramp.dark);
}

function snowCap(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  seed: number,
): void {
  // Smooth polygon snow cap with layered 2-3px shading bands + chunky
  // diamond clumps (no per-pixel speckle/dither that can shimmer in motion).
  for (let col = 0; col < w; col++) {
    const wave =
      Math.sin((col + seed * 5) * 0.28) * 1.1 +
      Math.sin((col + seed * 5) * 0.12 + 1.7) * 1.2;
    const depth = Math.max(3, Math.round(h + wave));
    fill(ctx, x + col, y, 1, depth, A.snowIce);
    fill(ctx, x + col, y, 1, 1, A.snowWhite);
    fill(ctx, x + col, y + depth - 2, 1, 2, A.snowBlue);
    if (depth >= 5) fill(ctx, x + col, y + Math.round(depth * 0.55), 1, Math.max(1, Math.round(depth * 0.18)), A.snowBlue, 0.75);
    px(ctx, x + col, y + depth, mix(P.tileMid, A.snowMid, 0.5), 0.9);
  }
  // Chunky polygon highlights/shadows on the cap.
  const clumps = Math.max(1, Math.round(w / 18));
  for (let i = 0; i < clumps; i++) {
    const cx = x + Math.round(((i + 0.5) / clumps) * w);
    drawSnowClump(ctx, cx, y + Math.max(2, Math.round(h * 0.42)), Math.max(2, Math.round(h * 0.3)), A.snowWhite, A.snowIce, A.snowBlue);
  }
}

// ---------------------------------------------------------------------------
// Terrain (48 x 48 texels each)
// ---------------------------------------------------------------------------

function drawSolidTile(ctx: CanvasRenderingContext2D, variant: 0 | 1): void {
  const W = 48;
  const H = 48;
  // Base plate with vertical tonal ramp.
  for (let y = 2; y < H - 2; y++) {
    const t = (y - 2) / (H - 5);
    fill(ctx, 2, y, W - 4, 1, mix(P.tileMid, P.tileDark, t * 0.62));
  }
  fill(ctx, 0, 0, W, H, A.steelOutline);
  fill(ctx, 2, 2, W - 4, H - 4, P.tileMid);
  for (let y = 2; y < H - 2; y++) {
    const t = (y - 2) / (H - 5);
    fill(ctx, 2, y, W - 4, 1, mix(P.tileMid, P.tileDark, t * 0.55));
  }
  speckle(ctx, 4, 5, W - 8, H - 10, P.tileLight, 0.05, 11 + variant);
  speckle(ctx, 4, 5, W - 8, H - 10, A.steelDark, 0.08, 23 + variant);

  // Bevel edges.
  fill(ctx, 2, 2, W - 4, 2, A.steelLight);
  fill(ctx, 2, 4, W - 4, 1, mix(P.tileMid, A.steelLight, 0.5));
  fill(ctx, 2, 5, W - 4, 1, A.steelDark);
  fill(ctx, 2, 2, 2, H - 4, mix(P.tileMid, A.steelLight, 0.65));
  fill(ctx, 4, 6, 1, H - 11, P.tileLight);
  fill(ctx, W - 4, 6, 2, H - 11, A.steelDark);
  fill(ctx, 2, H - 6, W - 4, 3, A.steelDark);
  fill(ctx, 2, H - 3, W - 4, 1, A.steelOutline);
  fill(ctx, 6, H - 6, W - 12, 1, mix(P.tileMid, A.steelDark, 0.45));
  fill(ctx, 5, 6, 1, 1, A.steelHi);

  // Panel seams.
  const seamY = 25;
  fill(ctx, 5, seamY, W - 10, 1, A.steelDark);
  fill(ctx, 5, seamY + 1, W - 10, 1, mix(P.tileMid, A.steelLight, 0.3));
  const seamX = variant === 0 ? 26 : 17;
  fill(ctx, seamX, 7, 1, seamY - 7, A.steelDark);
  fill(ctx, seamX + 1, 7, 1, seamY - 7, mix(P.tileMid, A.steelLight, 0.28));
  fill(ctx, seamX, seamY + 2, 1, H - seamY - 9, A.steelDark);
  fill(ctx, seamX + 1, seamY + 2, 1, H - seamY - 9, mix(P.tileMid, A.steelLight, 0.22));

  // Rivets.
  rivet(ctx, 7, 8, 3);
  rivet(ctx, W - 11, 8, 3);
  rivet(ctx, 7, H - 13, 3);
  rivet(ctx, W - 11, H - 13, 3);
  rivet(ctx, seamX + 3, 15, 2, STEEL);
  rivet(ctx, seamX - 4, 33, 2, STEEL);

  // Pipes / wires and wear storytelling.
  if (variant === 0) {
    // Copper pipe run across the lower plate.
    fill(ctx, 7, 34, 22, 4, A.copperDark);
    fill(ctx, 7, 35, 22, 2, A.copperMid);
    fill(ctx, 8, 35, 20, 1, A.copperLight);
    fill(ctx, 7, 34, 3, 4, STEEL.mid);
    fill(ctx, 26, 34, 3, 4, STEEL.mid);
    px(ctx, 8, 35, A.copperHi);
    px(ctx, 25, 36, A.copperDark);
    // Moss/snow-dust pocket.
    speckle(ctx, 31, 31, 10, 8, A.mossMid, 0.35, 5);
    speckle(ctx, 33, 33, 7, 5, A.mossLight, 0.3, 6);
  } else {
    // Steel cable + bracket.
    fill(ctx, 8, 12, 12, 2, A.steelOutline);
    fill(ctx, 9, 12, 10, 1, A.steelLight);
    fill(ctx, 36, 30, 5, 10, STEEL.mid);
    fill(ctx, 37, 31, 3, 8, STEEL.light);
    px(ctx, 37, 32, STEEL.hi);
    rivet(ctx, 37, 36, 2);
    speckle(ctx, 29, 34, 9, 6, P.rustMid, 0.32, 12);
    speckle(ctx, 8, 30, 9, 6, A.mossMid, 0.3, 14);
  }

  if (variant === 0) {
    // Snow cap on exposed top.
    snowCap(ctx, 0, 0, W, 8, 2);
  } else {
    // Interior/ceiling structural plate: bright frost rim only, no snow drift.
    fill(ctx, 2, 2, W - 4, 1, A.steelHi);
    speckle(ctx, 4, 3, W - 8, 2, A.snowBlue, 0.3, 9);
    fill(ctx, 0, 0, W, 1, A.steelDark);
  }
}

function drawOneWayTile(ctx: CanvasRenderingContext2D): void {
  // Snow-dusted steel girder ledge: top ~24 texels, transparent below.
  const W = 48;
  snowCap(ctx, 0, 0, W, 7, 4);

  // Girder body.
  fill(ctx, 1, 7, W - 2, 10, A.steelOutline);
  fill(ctx, 2, 8, W - 4, 8, A.steelMid);
  fill(ctx, 3, 8, W - 6, 2, A.steelLight);
  fill(ctx, 4, 9, W - 10, 1, A.steelHi, 0.8);
  fill(ctx, 3, 12, W - 6, 2, mix(A.steelMid, A.steelDark, 0.55));
  fill(ctx, 3, 14, W - 6, 2, A.steelDark);
  fill(ctx, 2, 16, W - 4, 1, A.steelOutline);
  // Cross braces + bolts.
  for (const bx of [8, 24, 40]) {
    fill(ctx, bx, 8, 2, 8, A.steelDark);
    fill(ctx, bx + 1, 9, 1, 6, A.steelLight);
    rivet(ctx, bx - 1, 10, 2);
  }
  // Hanging icicles / drips.
  for (const [ix, len] of [
    [6, 5],
    [15, 3],
    [27, 6],
    [36, 3],
    [43, 4],
  ] as const) {
    for (let i = 0; i < len; i++) {
      const w = Math.max(1, 3 - Math.floor(i / 2));
      fill(ctx, ix - Math.floor(w / 2), 17 + i, w, 1, i < len - 1 ? A.snowIce : A.snowBlue);
      px(ctx, ix - Math.floor(w / 2), 17 + i, A.snowWhite);
    }
    px(ctx, ix, 17 + len, A.snowMid, 0.8);
  }
}

function drawSlopeTile(ctx: CanvasRenderingContext2D, risingRight: boolean): void {
  const W = 48;
  const H = 48;
  for (let x = 0; x < W; x++) {
    const top = risingRight ? H - 1 - x : x;
    // Body gradient below the snowy surface.
    for (let y = top; y < H; y++) {
      const d = y - top;
      let col: number;
      if (d <= 2) col = A.snowIce;
      else if (d <= 4) col = A.snowBlue;
      else if (d <= 6) col = A.steelLight;
      else if (d <= 10) col = mix(P.tileMid, A.steelLight, 0.35);
      else col = mix(P.tileMid, A.steelDark, Math.min(1, (d - 8) / 34));
      if (y >= H - 3) col = A.steelDark;
      if (y === H - 1) col = A.steelOutline;
      fill(ctx, x, y, 1, 1, col);
    }
    // Snow glint on upper surface + dark underside edge dither.
    px(ctx, x, top, A.snowWhite);
    if ((x + (risingRight ? 0 : 2)) % 7 === 0) px(ctx, x, top + 1, A.snowWhite, 0.85);
    if ((x * 3) % 11 === 0 && top + 5 < H) px(ctx, x, top + 5, A.steelHi, 0.7);
    if ((x + 5) % 9 === 0 && top + 7 < H) px(ctx, x, top + 7, A.steelDark);
  }
  // Embedded rivets along the slope body.
  for (const x of [10, 24, 38]) {
    const top = risingRight ? H - 1 - x : x;
    rivet(ctx, x, Math.min(H - 5, top + 12), 3);
  }
  speckle(ctx, 4, 14, W - 8, H - 20, A.steelDark, 0.08, risingRight ? 3 : 4);
}

// ---------------------------------------------------------------------------
// Conveyor, crate, enemies, gear, clog, anchor, punch clock
// ---------------------------------------------------------------------------

function drawConveyorTile(ctx: CanvasRenderingContext2D): void {
  const W = 48;
  const H = 48;
  // Top rail + hazard lip (tileable horizontally, period 24).
  fill(ctx, 0, 0, W, H, A.steelOutline);
  fill(ctx, 0, 1, W, 3, A.steelLight);
  fill(ctx, 0, 1, W, 1, A.steelHi);
  fill(ctx, 0, 4, W, 1, A.steelDark);
  for (let x = 0; x < W; x += 8) {
    fill(ctx, x, 1, 4, 3, T.hazardAmber);
    fill(ctx, x + 1, 1, 2, 1, A.amberHot);
    fill(ctx, x + 4, 1, 4, 3, A.steelDark);
  }

  // Tread belt.
  fill(ctx, 0, 6, W, 23, A.steelOutline);
  fill(ctx, 0, 7, W, 21, A.steelDark);
  fill(ctx, 0, 7, W, 1, A.steelMid);
  fill(ctx, 0, 27, W, 1, A.steelMid);
  // Belt plates (period 12).
  for (let x = 0; x < W; x += 12) {
    fill(ctx, x, 8, 1, 19, A.steelOutline, 0.8);
    fill(ctx, x + 1, 8, 1, 19, mix(A.steelMid, A.steelDark, 0.4), 0.6);
  }
  speckle(ctx, 1, 8, W - 2, 19, A.steelMid, 0.08, 31);
  // Two amber chevrons pointing right (centres 10 and 34).
  for (const cx of [10, 34]) {
    for (let i = 0; i < 7; i++) {
      const yy = 12 + i;
      const hh = 2;
      fill(ctx, cx - 4 + i, yy, 3, hh, T.hazardAmber);
      fill(ctx, cx - 4 + i, 24 - i, 3, hh, T.hazardAmber);
      px(ctx, cx - 4 + i, yy, A.amberHot);
      px(ctx, cx - 4 + i, 24 - i, A.amberHot);
      px(ctx, cx - 3 + i, yy + 1, A.brassDark);
    }
    fill(ctx, cx + 4, 17, 3, 4, A.amberHot);
    fill(ctx, cx + 4, 17, 1, 4, A.snowWhite);
  }

  // Roller housing / undercarriage.
  fill(ctx, 0, 30, W, 18, A.steelOutline);
  fill(ctx, 0, 31, W, 15, A.steelMid);
  for (let y = 31; y < 46; y++) {
    const t = (y - 31) / 14;
    fill(ctx, 1, y, W - 2, 1, mix(A.steelMid, A.steelDark, 0.25 + t * 0.55));
  }
  fill(ctx, 0, 31, W, 1, A.steelLight);
  fill(ctx, 0, 32, W, 1, mix(A.steelMid, A.steelLight, 0.5));
  fill(ctx, 0, 46, W, 1, A.steelDark);
  fill(ctx, 0, 47, W, 1, A.steelOutline);
  // Rollers (period 24).
  for (const rx of [12, 36]) {
    fillEllipse(ctx, rx, 38, 8, 8, A.steelOutline);
    fillEllipse(ctx, rx, 38, 7, 7, A.steelLight);
    fillEllipse(ctx, rx - 1, 37, 5, 5, A.steelMid);
    fillEllipse(ctx, rx - 2, 36, 2, 2, A.steelHi);
    fillEllipse(ctx, rx, 38, 2.5, 2.5, A.brassMid);
    px(ctx, rx - 1, 37, A.brassHi);
    px(ctx, rx + 1, 39, A.brassDark);
    for (let a = 0; a < 4; a++) {
      const ang = a * (Math.PI / 2) + 0.4;
      px(ctx, Math.round(rx + Math.cos(ang) * 4.5), Math.round(38 + Math.sin(ang) * 4.5), A.steelDark);
    }
  }
  fill(ctx, 0, 45, W, 1, A.steelDark);
  fill(ctx, 0, 46, W, 2, A.steelOutline);
}

function drawCrate(ctx: CanvasRenderingContext2D): void {
  const W = 48;
  const H = 48;
  // Inner wood panel.
  fill(ctx, 2, 3, W - 4, H - 5, A.woodDark);
  for (let x = 4; x < W - 4; x += 10) {
    fill(ctx, x, 4, 10, H - 8, x % 20 === 4 ? A.woodMid : mix(A.woodMid, A.woodDark, 0.25));
    fill(ctx, x, 4, 1, H - 8, A.woodLight, 0.55);
    fill(ctx, x + 9, 4, 1, H - 8, A.woodDark);
    // wood grain streaks
    for (let y = 6; y < H - 6; y += 5) {
      fill(ctx, x + 2, y, 5, 1, mix(A.woodMid, A.woodLight, 0.4), 0.6);
      px(ctx, x + 7, y + 2, A.woodDark, 0.8);
    }
  }
  speckle(ctx, 4, 4, W - 8, H - 8, A.woodHi, 0.03, 8);
  speckle(ctx, 4, 4, W - 8, H - 8, A.woodDark, 0.06, 9);

  // Steel corner brackets + bands.
  for (const [bx, by] of [
    [1, 2],
    [W - 9, 2],
    [1, H - 11],
    [W - 9, H - 11],
  ] as const) {
    bevelBox(ctx, bx, by, 8, 9, STEEL, 4, A.steelMid);
    rivet(ctx, bx + 3, by + 3, 3);
  }
  bevelBox(ctx, 11, 3, 5, H - 6, STEEL, 5, mix(A.steelMid, A.steelLight, 0.2));
  bevelBox(ctx, W - 16, 3, 5, H - 6, STEEL, 6, A.steelDark);
  rivet(ctx, 13, 9, 2);
  rivet(ctx, 13, 37, 2);
  rivet(ctx, W - 14, 9, 2);
  rivet(ctx, W - 14, 37, 2);

  // Amber stencil plate + mark.
  fill(ctx, 18, 18, 13, 15, A.brassDark);
  fill(ctx, 19, 19, 11, 13, T.hazardAmber);
  fill(ctx, 20, 20, 9, 2, A.amberHot);
  fill(ctx, 20, 21, 2, 9, A.amberHorizon);
  fill(ctx, 27, 21, 2, 9, A.amberHorizon);
  fill(ctx, 22, 24, 5, 2, A.brassDark);
  fill(ctx, 24, 26, 1, 4, A.brassDark);
  px(ctx, 23, 30, A.brassDark);
  px(ctx, 25, 30, A.brassDark);
  // rivets on stencil plate
  rivet(ctx, 18, 18, 2);
  rivet(ctx, 28, 18, 2);
  rivet(ctx, 18, 30, 2);
  rivet(ctx, 28, 30, 2);

  // Dark outline + bottom shadow + snow cap.
  fill(ctx, 0, 2, 2, H - 2, A.woodDark);
  fill(ctx, W - 2, 2, 2, H - 2, A.woodDark);
  fill(ctx, 0, H - 3, W, 3, A.steelDark);
  fill(ctx, 0, H - 1, W, 1, A.steelOutline);
  snowCap(ctx, 0, 0, W, 8, 6);
}

function drawTurret(ctx: CanvasRenderingContext2D): void {
  // Ground shadow + armored base.
  fillEllipse(ctx, 24, 44, 20, 4, 0x000000, 0.28);
  bevelBox(ctx, 8, 38, 32, 9, STEEL, 12, A.steelDark);
  fill(ctx, 11, 40, 26, 2, A.steelMid);
  rivet(ctx, 11, 42, 2);
  rivet(ctx, 35, 42, 2);

  // Main armored housing (stacked ellipse + bevel).
  fillEllipse(ctx, 24, 31, 19, 12, A.steelOutline);
  fillEllipse(ctx, 24, 30, 17, 10, P.saucerDark);
  fillEllipse(ctx, 24, 28, 16, 9, P.saucerSteel);
  fillEllipse(ctx, 21, 25, 11, 5, A.steelLight);
  fillEllipse(ctx, 19, 23, 6, 2.5, A.steelHi);
  fillEllipse(ctx, 25, 33, 14, 4, A.steelDark, 0.55);
  speckle(ctx, 10, 20, 28, 17, A.steelDark, 0.07, 2);
  speckle(ctx, 10, 20, 28, 17, A.steelHi, 0.04, 3);

  // Armor panel seams + rivets.
  fill(ctx, 9, 30, 30, 1, A.steelOutline, 0.8);
  fill(ctx, 9, 29, 30, 1, A.steelLight, 0.5);
  for (const [rx, ry] of [
    [11, 27],
    [36, 27],
    [14, 34],
    [33, 34],
  ] as const) {
    rivet(ctx, rx, ry, 3);
  }

  // Upper dome / head plate with snow dust.
  fill(ctx, 14, 15, 20, 11, A.steelOutline);
  fill(ctx, 15, 16, 18, 9, A.steelMid);
  fill(ctx, 16, 16, 16, 2, A.steelLight);
  fill(ctx, 18, 15, 10, 1, A.snowIce);
  speckle(ctx, 16, 15, 16, 3, A.snowBlue, 0.35, 7);
  fill(ctx, 17, 20, 14, 1, A.steelDark);

  // Visor slit with glowing threat sensor (facing right).
  fill(ctx, 12, 21, 24, 7, A.steelOutline);
  fill(ctx, 13, 22, 22, 5, 0x0b1021);
  fill(ctx, 14, 22, 20, 1, A.steelDark);
  // Sensor glow halo + eye.
  fill(ctx, 27, 21, 9, 7, T.acidYellow, 0.18);
  fill(ctx, 29, 22, 5, 5, T.acidYellow);
  fill(ctx, 30, 23, 3, 3, T.whiteCore);
  px(ctx, 31, 24, T.whiteCore);
  px(ctx, 29, 22, A.yellowHi);
  px(ctx, 33, 26, T.hazardAmber);
  px(ctx, 26, 24, T.hazardAmber);

  // Barrel assembly protruding right.
  fill(ctx, 32, 25, 16, 8, A.steelOutline);
  fill(ctx, 33, 26, 14, 6, A.steelMid);
  fill(ctx, 33, 26, 14, 2, A.steelLight);
  fill(ctx, 34, 27, 10, 1, A.steelHi, 0.8);
  fill(ctx, 33, 31, 14, 1, A.steelDark);
  fill(ctx, 40, 25, 2, 8, A.brassMid);
  fill(ctx, 41, 26, 1, 6, A.brassHi);
  fill(ctx, 45, 26, 3, 6, A.steelDark);
  fill(ctx, 46, 27, 2, 4, 0x0b1021);
  px(ctx, 47, 28, T.acidYellow);
  px(ctx, 47, 29, T.hazardAmber);

  // Antenna + warning light.
  fill(ctx, 18, 9, 2, 7, A.steelDark);
  fill(ctx, 18, 9, 1, 7, A.steelLight);
  fill(ctx, 17, 7, 4, 3, A.steelOutline);
  fill(ctx, 18, 8, 2, 1, T.crimson);
  px(ctx, 18, 8, A.crimsonThreatHi);
  // Exhaust vents with ember glow.
  fill(ctx, 10, 38, 4, 2, 0x0b1021);
  fill(ctx, 10, 39, 4, 1, T.hazardAmber, 0.7);
  fill(ctx, 34, 38, 4, 2, 0x0b1021);
  fill(ctx, 34, 39, 4, 1, T.hazardAmber, 0.7);
}

function drawDrone(ctx: CanvasRenderingContext2D): void {
  // Hover scout: porcelain/steel saucer + magenta camera eye + emerald thruster.
  fillEllipse(ctx, 24, 37, 11, 3, A.emeraldMid, 0.18);
  // Main disc.
  fillEllipse(ctx, 24, 25, 20, 9, A.steelOutline);
  fillEllipse(ctx, 24, 24, 18, 8, P.saucerDark);
  fillEllipse(ctx, 24, 22, 18, 6, P.saucerSteel);
  fillEllipse(ctx, 21, 19, 13, 3, A.steelLight);
  fillEllipse(ctx, 17, 17, 7, 1.6, A.steelHi);
  fillEllipse(ctx, 25, 27, 15, 3, A.steelDark, 0.65);
  speckle(ctx, 8, 17, 32, 12, A.steelLight, 0.045, 21);
  speckle(ctx, 8, 17, 32, 12, A.steelOutline, 0.06, 22);
  // Panel seams.
  fill(ctx, 7, 23, 34, 1, A.steelOutline, 0.75);
  fill(ctx, 8, 22, 32, 1, A.steelHi, 0.35);
  for (const [rx, ry] of [
    [10, 21],
    [36, 21],
    [14, 26],
    [32, 26],
  ] as const) {
    rivet(ctx, rx, ry, 2, BRASS);
  }
  // Glass dome + camera eye.
  fill(ctx, 18, 12, 12, 10, A.steelOutline);
  fillEllipse(ctx, 24, 17, 7, 5, A.steelMid);
  fillEllipse(ctx, 23, 15, 5, 3, A.steelLight);
  fillEllipse(ctx, 21, 14, 2, 1.2, A.steelHi);
  fillEllipse(ctx, 24, 18, 4.5, 4.5, A.steelOutline);
  fillEllipse(ctx, 24, 18, 3.5, 3.5, T.electricMagenta, 0.35);
  fillEllipse(ctx, 24, 18, 2.6, 2.6, T.electricMagenta);
  fillEllipse(ctx, 24, 18, 1.5, 1.5, T.whiteCore);
  px(ctx, 25, 17, A.magentaHi);
  px(ctx, 22, 19, A.magentaDark);
  // Side antennae + lights.
  fill(ctx, 5, 22, 4, 1, A.steelDark);
  fill(ctx, 5, 19, 1, 4, A.steelLight);
  px(ctx, 5, 18, T.electricMagenta);
  fill(ctx, 39, 22, 4, 1, A.steelDark);
  fill(ctx, 42, 19, 1, 4, A.steelLight);
  px(ctx, 42, 18, T.electricMagenta);
  // Underside emitter nacelle.
  fill(ctx, 17, 30, 14, 5, A.steelOutline);
  fill(ctx, 18, 30, 12, 4, A.steelMid);
  fill(ctx, 19, 31, 10, 1, A.steelLight);
  fill(ctx, 20, 33, 8, 2, A.steelDark);
  fill(ctx, 21, 34, 6, 1, P.beamEmerald);
  px(ctx, 23, 34, A.snowWhite);
  px(ctx, 24, 35, A.emeraldMid);
  px(ctx, 22, 36, A.emeraldMid, 0.8);
  px(ctx, 26, 36, A.emeraldMid, 0.8);
  fill(ctx, 20, 37, 8, 1, A.emeraldDark, 0.6);
}

function drawGear(ctx: CanvasRenderingContext2D): void {
  const size = GEAR_TEXTURE_SIZE * S;
  const cx = size / 2;
  const cy = size / 2;
  const teeth = 8;
  const rootR = GEAR_TIP_RADIUS * S * 0.75;
  const tipR = GEAR_TIP_RADIUS * S;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const r = Math.hypot(dx, dy);
      if (r > tipR) continue;
      if (r < 10) continue; // transparent axle hole
      const angle = Math.atan2(dy, dx);
      const sector = ((angle + Math.PI) / (Math.PI * 2)) * teeth;
      const sectorIndex = Math.floor(sector);
      const frac = sector - sectorIndex;
      const toothCenter = Math.abs(frac - 0.5);
      const limit = toothCenter < 0.27 ? tipR : rootR;
      if (r > limit) continue;
      const light = (-dx - dy) / (r + 0.001); // + toward upper-left

      let col: number;
      if (r > limit - 2.5) {
        col = A.steelOutline;
      } else if (r > rootR + 0.5) {
        const copperTooth = sectorIndex === 0;
        if (copperTooth) {
          col = light > 0.35 ? A.copperLight : light > -0.25 ? A.copperMid : A.copperDark;
          if (light > 0.72) col = A.copperHi;
        } else {
          col = light > 0.55 ? A.steelHi : light > 0.2 ? A.steelLight : light > -0.3 ? A.steelMid : A.steelDark;
        }
        if (toothCenter > 0.18) col = shade(col, -0.25);
      } else if (r > rootR * 0.72) {
        // Outer web with circular brushing + highlight arcs.
        const band = Math.floor(r) % 6;
        col = light > 0.45 ? A.steelLight : light > -0.2 ? A.steelMid : A.steelDark;
        if (band === 0) col = shade(col, 0.16);
        if (band === 3) col = shade(col, -0.2);
      } else if (r > rootR * 0.46) {
        // Recessed ring.
        col = light > 0.4 ? A.steelMid : light > -0.3 ? A.steelDark : A.steelOutline;
        const groove = Math.floor(r * 0.55) % 2 === 0;
        if (groove) col = shade(col, 0.1);
      } else if (r > 18) {
        // Brass hub ring.
        col = light > 0.55 ? A.brassHi : light > 0.1 ? A.brassLight : light > -0.4 ? A.brassMid : A.brassDark;
        if (r < 19.5) col = A.brassDark;
      } else {
        // Axle collar around transparent hole.
        col = light > 0.3 ? A.steelLight : A.steelDark;
        if (r < 12) col = A.steelOutline;
      }
      px(ctx, x, y, col);
    }
  }
  // Center bolts around hub + speculars.
  for (let i = 0; i < 8; i++) {
    const a = i * (Math.PI / 4) + 0.35;
    const bx = Math.round(cx + Math.cos(a) * 26 - 2);
    const by = Math.round(cy + Math.sin(a) * 26 - 2);
    rivet(ctx, bx, by, 4, BRASS);
  }
  for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
    const bx = Math.round(cx + Math.cos(a) * 40);
    const by = Math.round(cy + Math.sin(a) * 40);
    fill(ctx, bx - 2, by - 2, 4, 4, A.steelOutline);
    fill(ctx, bx - 1, by - 1, 2, 2, A.steelLight);
    px(ctx, bx - 1, by - 1, A.steelHi);
  }
  // Bright rim glint arc upper-left.
  for (let i = 0; i < 12; i++) {
    const a = -2.7 + i * 0.1;
    px(ctx, Math.round(cx + Math.cos(a) * (tipR - 3)), Math.round(cy + Math.sin(a) * (tipR - 3)), A.steelHi, 0.7);
  }
  speckle(ctx, 18, 18, size - 36, size - 36, A.steelOutline, 0.035, 41);
  speckle(ctx, 18, 18, size - 36, size - 36, A.steelHi, 0.025, 42);
}

function drawClog(ctx: CanvasRenderingContext2D): void {
  // Iron-shod wooden clog facing right (30 x 30 texels).
  fillEllipse(ctx, 15, 26, 12, 2.5, 0x000000, 0.3);
  // Sole + iron shod underside.
  fill(ctx, 4, 22, 22, 4, A.steelOutline);
  fill(ctx, 5, 22, 20, 2, A.steelMid);
  fill(ctx, 6, 22, 16, 1, A.steelLight);
  fill(ctx, 22, 19, 4, 6, A.steelOutline);
  fill(ctx, 23, 20, 3, 4, A.steelMid);
  fill(ctx, 23, 20, 2, 2, A.steelLight);
  px(ctx, 24, 20, A.steelHi);
  // Wooden upper (heel + vamp).
  fill(ctx, 4, 12, 13, 11, A.woodDark);
  fill(ctx, 5, 9, 11, 13, A.woodMid);
  fill(ctx, 8, 6, 9, 10, A.woodMid);
  fill(ctx, 12, 8, 11, 11, A.woodMid);
  fill(ctx, 16, 11, 10, 9, A.woodLight);
  fill(ctx, 6, 10, 8, 3, A.woodLight);
  fill(ctx, 6, 10, 5, 1, A.woodHi);
  // Wood grain / shading.
  fill(ctx, 5, 14, 2, 8, A.woodDark, 0.75);
  fill(ctx, 9, 12, 1, 7, A.woodDark, 0.55);
  fill(ctx, 17, 14, 7, 1, A.woodHi, 0.7);
  fill(ctx, 20, 18, 6, 3, A.woodDark, 0.55);
  speckle(ctx, 7, 9, 15, 10, A.woodDark, 0.12, 14);
  speckle(ctx, 7, 9, 15, 10, A.woodHi, 0.06, 15);
  // Opening shadow at top.
  fill(ctx, 8, 5, 9, 4, A.woodDark);
  fillEllipse(ctx, 12.5, 8, 4.5, 1.8, 0x160d0c);
  // Iron bands + brass studs.
  fill(ctx, 12, 6, 3, 16, A.steelOutline);
  fill(ctx, 13, 7, 1, 14, A.steelLight);
  fill(ctx, 5, 18, 15, 2, A.steelOutline);
  fill(ctx, 6, 18, 13, 1, A.steelLight);
  for (const [bx, by] of [
    [7, 13],
    [10, 20],
    [16, 12],
    [20, 15],
    [23, 19],
  ] as const) {
    rivet(ctx, bx, by, 2, BRASS);
  }
  // Specular glint.
  px(ctx, 17, 11, A.woodHi);
  px(ctx, 24, 21, A.steelHi);
}

function drawAnchor(ctx: CanvasRenderingContext2D): void {
  // Grapple anchor coil: emerald core, brass ring, steel clamps (36 x 36).
  const cx = 18;
  const cy = 18;
  fillEllipse(ctx, cx, cy, 17, 17, A.emeraldMid, 0.16);
  for (let y = 0; y < 36; y++) {
    for (let x = 0; x < 36; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const r = Math.hypot(dx, dy);
      if (r > 16.5) continue;
      const light = (-dx - dy) / (r + 0.001);
      let col: number | null = null;
      if (r > 15.2) col = A.steelOutline;
      else if (r > 12.6) {
        // Brass ring with direction shading.
        col = light > 0.55 ? A.brassHi : light > 0.15 ? A.brassLight : light > -0.35 ? A.brassMid : A.brassDark;
      } else if (r > 11.2) col = A.steelDark;
      else if (r > 9.2) {
        col = light > 0.3 ? A.steelLight : A.steelMid;
      } else if (r > 6.2) {
        // Emitter core with dither glow.
        const flick = hash2(x, y);
        if (flick < 0.72) col = light > 0.25 ? A.emeraldBright : P.beamEmerald;
        else col = P.beamEmeraldDim;
      } else if (r > 2.4) {
        col = light > 0.1 ? A.emeraldBright : P.beamEmerald;
      } else {
        col = A.snowWhite;
      }
      if (col !== null) px(ctx, x, y, col);
    }
  }
  // Clamps at four cardinal points.
  for (const [bx, by] of [
    [15, 1],
    [15, 31],
    [1, 15],
    [31, 15],
  ] as const) {
    fill(ctx, bx, by, 6, 4, A.steelOutline);
    fill(ctx, bx + 1, by + 1, 4, 2, A.steelLight);
    px(ctx, bx + 1, by + 1, A.steelHi);
  }
  // Diagonal rivets.
  for (const a of [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75]) {
    rivet(ctx, Math.round(cx + Math.cos(a) * 14 - 1), Math.round(cy + Math.sin(a) * 14 - 1), 3);
  }
  // Central glint.
  fill(ctx, 17, 17, 2, 2, A.snowWhite);
  px(ctx, 16, 16, A.cyanHi);
  px(ctx, 20, 20, P.beamEmeraldDim);
}

function drawPunchClock(ctx: CanvasRenderingContext2D): void {
  // Brass punch-clock checkpoint: pedestal, clock face, lever, receipt slot (48 x 60).
  fillEllipse(ctx, 24, 57, 19, 3, 0x000000, 0.35);
  // Snowy roof cap.
  snowCap(ctx, 4, 1, 40, 8, 8);

  // Pedestal base + post.
  bevelBox(ctx, 6, 49, 36, 8, STEEL, 2, A.steelMid);
  fill(ctx, 5, 56, 38, 2, A.steelDark);
  rivet(ctx, 9, 52, 3);
  rivet(ctx, 36, 52, 3);
  bevelBox(ctx, 20, 36, 8, 15, STEEL, 3, A.steelMid);
  fill(ctx, 22, 38, 2, 12, A.steelLight);
  fill(ctx, 18, 42, 12, 2, A.steelDark);
  fill(ctx, 18, 42, 12, 1, A.steelLight);

  // Brass cabinet housing.
  fill(ctx, 4, 9, 40, 31, A.steelOutline);
  fill(ctx, 6, 10, 36, 28, A.brassMid);
  for (let y = 10; y < 38; y++) {
    const t = (y - 10) / 27;
    fill(ctx, 6, y, 36, 1, mix(A.brassLight, A.brassDark, t * 0.85));
  }
  fill(ctx, 6, 10, 36, 2, A.brassHi);
  fill(ctx, 6, 10, 2, 28, A.brassLight);
  fill(ctx, 40, 10, 2, 28, A.brassDark);
  fill(ctx, 6, 37, 36, 1, A.brassDark);
  // Ornamental panel trim + rivets.
  for (const [rx, ry] of [
    [8, 12],
    [37, 12],
    [8, 33],
    [37, 33],
  ] as const) {
    rivet(ctx, rx, ry, 3);
  }
  fill(ctx, 8, 14, 32, 1, A.brassDark, 0.7);
  fill(ctx, 8, 15, 32, 1, A.brassHi, 0.45);

  // Clock face (left-center).
  fillEllipse(ctx, 21, 23, 12, 12, A.brassDark);
  fillEllipse(ctx, 21, 23, 10.5, 10.5, A.steelOutline);
  fillEllipse(ctx, 21, 23, 9.2, 9.2, U.receiptPaper);
  fillEllipse(ctx, 20, 22, 7.5, 7.5, A.snowIce);
  fillEllipse(ctx, 22, 25, 7, 6, U.receiptPaper, 0.9);
  // Hour ticks.
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const rr = i % 3 === 0 ? 7.5 : 8;
    px(ctx, Math.round(21 + Math.cos(a) * rr), Math.round(23 + Math.sin(a) * rr), i % 3 === 0 ? A.steelOutline : A.steelMid);
  }
  // Hands (10:10-ish).
  fill(ctx, 20, 23, 2, 2, A.steelOutline);
  for (let i = 0; i < 6; i++) px(ctx, 21 + i, 23 - Math.round(i * 0.25), A.steelOutline);
  for (let i = 0; i < 5; i++) px(ctx, 21 - Math.round(i * 0.35), 23 - i, A.steelOutline);
  px(ctx, 21, 23, A.brassLight);
  px(ctx, 21, 22, A.brassHi);
  // Glass glint arc.
  for (let i = 0; i < 5; i++) px(ctx, 14 + i, 16 + Math.round(i * 0.2), A.snowWhite, 0.8);
  px(ctx, 15, 15, A.snowWhite);

  // Receipt slot + time card.
  fill(ctx, 27, 30, 15, 5, A.steelOutline);
  fill(ctx, 28, 31, 13, 3, 0x1a1410);
  fill(ctx, 29, 32, 9, 3, U.receiptPaper);
  fill(ctx, 30, 33, 6, 1, U.receiptShadow);
  px(ctx, 38, 31, A.brassHi);

  // Side lever (right) with crimson knob.
  fill(ctx, 43, 18, 4, 12, A.steelOutline);
  fill(ctx, 44, 19, 2, 10, A.steelLight);
  fill(ctx, 44, 20, 1, 7, A.steelHi);
  fill(ctx, 42, 14, 6, 6, A.steelOutline);
  fill(ctx, 43, 15, 4, 3, A.crimsonMid);
  px(ctx, 44, 15, A.crimsonHi);
  px(ctx, 45, 16, A.crimsonBright);
  fill(ctx, 42, 28, 5, 3, A.brassMid);
  fill(ctx, 43, 28, 3, 1, A.brassHi);

  // Amber status lamp.
  fill(ctx, 11, 15, 4, 4, A.steelOutline);
  fill(ctx, 12, 16, 2, 2, T.hazardAmber);
  px(ctx, 12, 16, A.amberHot);
  // Snow dusting on top of cabinet.
  speckle(ctx, 7, 10, 34, 2, A.snowWhite, 0.35, 5);
  // Shadow under cabinet.
  fill(ctx, 5, 38, 38, 2, 0x000000, 0.25);
}

// ---------------------------------------------------------------------------
// Hero frames (48 x 78 texels = 16 x 26 logical)
// ---------------------------------------------------------------------------

interface HeroPose {
  bob: number;
  lean: number;
  backFootX: number;
  backFootY: number;
  frontFootX: number;
  frontFootY: number;
  armDy: number;
  scarfLen: number;
  scarfWave: number;
  scarfLift: number;
  streak: boolean;
}

/** Crimson scarf trailing tail (the "unplugged rebel" signature). */
function drawHeroScarf(
  ctx: CanvasRenderingContext2D,
  neckX: number,
  neckY: number,
  len: number,
  wave: number,
  lift: number,
): void {
  for (let i = 0; i < len; i++) {
    const x = neckX - i;
    if (x < 0) break;
    const t = i / Math.max(1, len);
    const wy = Math.sin(t * 5.2 + wave) * 3.2 + lift * t;
    const y = Math.round(neckY + wy * t + t * 1.5);
    const thick = Math.max(2, Math.round(7 - t * 3));
    fill(ctx, x, y, 1, thick, A.crimsonDark);
    fill(ctx, x, y + 1, 1, Math.max(1, thick - 2), A.crimsonMid);
    if (i % 3 !== 2) fill(ctx, x, y + 1, 1, 2, A.crimsonBright);
    if (t > 0.78 && i % 2 === 0) fill(ctx, x, y + thick - 1, 1, 1, A.crimsonDark);
  }
}

/** Heavy industrial mech boot; bottom sits at foot y + 4. */
function drawHeroBoot(ctx: CanvasRenderingContext2D, x: number, y: number, front: boolean): void {
  fill(ctx, x - 7, y - 5, 14, 10, A.steelOutline);
  fill(ctx, x - 6, y - 4, 12, 6, front ? A.steelMid : A.steelDark);
  fill(ctx, x - 5, y - 4, 8, 2, front ? A.steelLight : A.steelMid);
  fill(ctx, x - 4, y - 3, 5, 1, A.steelHi, 0.85);
  // Heavy sole / tread blocks.
  fill(ctx, x - 6, y + 2, 13, 3, A.steelOutline);
  fill(ctx, x - 5, y + 2, 11, 2, A.steelDark);
  for (let tx = x - 4; tx <= x + 4; tx += 3) fill(ctx, tx, y + 3, 2, 1, A.steelMid);
  // Steel toe cap + ankle servo.
  fill(ctx, x + 3, y - 4, 4, 7, A.steelOutline);
  fill(ctx, x + 3, y - 3, 3, 5, A.steelLight);
  px(ctx, x + 3, y - 3, A.steelHi);
  fill(ctx, x - 4, y - 7, 8, 3, A.steelOutline);
  fill(ctx, x - 3, y - 6, 6, 1, A.steelLight);
  fill(ctx, x - 2, y - 5, 2, 2, A.brassMid);
  px(ctx, x - 2, y - 5, A.brassHi);
  if (front) px(ctx, x + 1, y - 5, A.copperMid);
}

function drawMechLimb(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  w: number,
  front: boolean,
): void {
  const base = front ? A.steelMid : A.steelDark;
  const light = front ? A.steelLight : A.steelMid;
  const hi = front ? A.steelHi : A.steelLight;
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  const half = Math.floor(w / 2);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const cx = Math.round(x0 + (x1 - x0) * t);
    const cy = Math.round(y0 + (y1 - y0) * t);
    fill(ctx, cx - half - 1, cy, w + 2, 2, A.steelOutline);
    fill(ctx, cx - half, cy, w, 2, base);
    fill(ctx, cx - half + 1, cy, Math.max(1, Math.floor(w / 3)), 1, light);
    if (i % 4 === 0) fill(ctx, cx - 1, cy, 2, 2, hi, 0.8);
  }
}

function drawMechJoint(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  front: boolean,
): void {
  fill(ctx, x - 4, y - 4, 8, 8, A.steelOutline);
  fill(ctx, x - 3, y - 3, 6, 6, front ? A.steelLight : A.steelMid);
  fill(ctx, x - 2, y - 2, 4, 4, A.steelDark);
  fill(ctx, x - 1, y - 1, 2, 2, A.brassLight);
  px(ctx, x - 1, y - 1, A.brassHi);
  px(ctx, x + 1, y + 1, A.copperDark);
}

function drawHeroLeg(
  ctx: CanvasRenderingContext2D,
  hipX: number,
  hipY: number,
  footX: number,
  footY: number,
  front: boolean,
): void {
  // Two-segment mechanical leg with knee joint + hydraulic piston.
  const kneeX = Math.round((hipX + footX) * 0.5 + (front ? 2 : -2));
  const kneeY = Math.round((hipY + footY) * 0.52);
  drawMechLimb(ctx, hipX, hipY, kneeX, kneeY, 7, front);
  drawMechLimb(ctx, kneeX, kneeY, footX, footY - 4, 6, front);
  drawMechJoint(ctx, kneeX, kneeY, front);
  // Thigh armor plate.
  const midX = Math.round((hipX + kneeX) / 2);
  const midY = Math.round((hipY + kneeY) / 2);
  fill(ctx, midX - 3, midY - 4, 6, 8, A.steelOutline);
  fill(ctx, midX - 2, midY - 3, 4, 6, front ? A.steelMid : A.steelDark);
  fill(ctx, midX - 2, midY - 3, 2, 4, front ? A.steelLight : A.steelMid);
  if (front) {
    px(ctx, midX + 1, midY - 2, A.steelHi);
    px(ctx, midX - 2, midY + 2, A.copperMid);
  }
  // Piston rod.
  const rodSteps = 6;
  for (let i = 0; i < rodSteps; i++) {
    const t = i / (rodSteps - 1);
    px(ctx, Math.round(hipX + 4 + (kneeX - hipX) * t * 0.8), Math.round(hipY + 3 + (kneeY - hipY) * t), A.copperLight);
  }
  drawHeroBoot(ctx, footX, footY, front);
}

function drawHeroArmAndGun(
  ctx: CanvasRenderingContext2D,
  shoulderX: number,
  shoulderY: number,
  handX: number,
  handY: number,
  front: boolean,
): void {
  // Shoulder pauldron.
  fill(ctx, shoulderX - 5, shoulderY - 5, 10, 9, A.steelOutline);
  fill(ctx, shoulderX - 4, shoulderY - 4, 8, 7, front ? A.steelMid : A.steelDark);
  fill(ctx, shoulderX - 4, shoulderY - 4, 6, 2, front ? A.steelLight : A.steelMid);
  if (front) px(ctx, shoulderX - 3, shoulderY - 3, A.steelHi);
  fill(ctx, shoulderX - 2, shoulderY + 1, 4, 3, A.brassMid);
  px(ctx, shoulderX - 1, shoulderY + 2, A.brassHi);

  // Upper arm -> elbow -> forearm with mechanical gripper.
  const elbowX = Math.round((shoulderX + handX) / 2 + (front ? -1 : 2));
  const elbowY = Math.round((shoulderY + handY) / 2 + 3);
  drawMechLimb(ctx, shoulderX, shoulderY + 2, elbowX, elbowY, 6, front);
  drawMechLimb(ctx, elbowX, elbowY, handX - 2, handY, 5, front);
  drawMechJoint(ctx, elbowX, elbowY, front);
  // Gripper hand (steel claw plates).
  fill(ctx, handX - 4, handY - 4, 8, 8, A.steelOutline);
  fill(ctx, handX - 3, handY - 3, 6, 5, front ? A.steelLight : A.steelMid);
  fill(ctx, handX - 2, handY - 3, 3, 2, A.steelHi);
  fill(ctx, handX, handY, 2, 3, A.brassMid);
  px(ctx, handX + 1, handY + 1, A.brassHi);

  if (front) {
    // Compact Pile-Driver rivet gun pointing right.
    const gx = Math.min(47 - 17, handX - 2);
    const gy = handY - 2;
    fill(ctx, gx + 2, gy - 3, 7, 11, A.steelOutline);
    fill(ctx, gx + 3, gy - 2, 5, 8, A.steelMid);
    fill(ctx, gx + 3, gy - 2, 2, 8, A.steelLight);
    fill(ctx, gx + 6, gy - 2, 2, 8, A.steelDark);
    px(ctx, gx + 4, gy - 1, A.steelHi);
    fill(ctx, gx + 8, gy - 1, 8, 5, A.steelOutline);
    fill(ctx, gx + 9, gy, 6, 3, A.brassMid);
    fill(ctx, gx + 9, gy, 6, 1, A.brassLight);
    fill(ctx, gx + 9, gy + 2, 6, 1, A.brassDark);
    fill(ctx, gx + 15, gy - 2, 2, 7, A.steelOutline);
    fill(ctx, gx + 15, gy - 1, 1, 5, 0x0b1021);
    px(ctx, gx + 14, gy - 1, A.steelHi);
    // Wooden stock / grip + copper feed hose.
    fill(ctx, gx, gy + 4, 6, 8, A.steelOutline);
    fill(ctx, gx + 1, gy + 5, 4, 6, A.woodMid);
    fill(ctx, gx + 1, gy + 5, 2, 5, A.woodLight);
    fill(ctx, gx + 1, gy + 10, 4, 1, A.woodDark);
    fill(ctx, gx + 3, gy + 2, 2, 2, A.copperMid);
  }
}

/** Robot head: worn plated helm, single cyan visor, cut antenna + foil port. */
function drawRobotHead(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  visorBoost: boolean,
): void {
  // Neck servo.
  fill(ctx, x + 5, y + 15, 9, 4, A.steelOutline);
  fill(ctx, x + 6, y + 15, 7, 2, A.steelMid);
  fill(ctx, x + 7, y + 16, 3, 1, A.copperLight);

  // Main angular helmet.
  fill(ctx, x, y, 18, 17, A.steelOutline);
  fill(ctx, x + 1, y + 1, 16, 15, A.steelMid);
  for (let yy = 1; yy < 16; yy++) {
    const t = (yy - 1) / 14;
    fill(ctx, x + 1, y + yy, 16, 1, mix(A.steelLight, A.steelDark, 0.2 + t * 0.72));
  }
  fill(ctx, x + 2, y + 1, 11, 2, A.steelHi, 0.75);
  fill(ctx, x + 2, y + 2, 3, 10, A.steelLight);
  fill(ctx, x + 14, y + 3, 3, 12, A.steelDark);
  // Panel seams, vents, rivets.
  fill(ctx, x + 1, y + 11, 16, 1, A.steelOutline, 0.85);
  fill(ctx, x + 5, y + 12, 4, 3, A.steelDark);
  fill(ctx, x + 10, y + 12, 4, 3, A.steelDark);
  px(ctx, x + 6, y + 13, A.steelMid);
  px(ctx, x + 11, y + 13, A.steelMid);
  fill(ctx, x + 2, y + 8, 2, 2, A.brassMid);
  px(ctx, x + 2, y + 8, A.brassHi);
  fill(ctx, x + 14, y + 9, 2, 2, A.copperMid);

  // Single glowing cyan visor band (no face).
  fill(ctx, x + 5, y + 5, 12, 7, A.steelOutline);
  fill(ctx, x + 6, y + 6, 10, 5, A.cyanDark);
  fill(ctx, x + 6, y + 6, 10, 4, P.goggleGlass);
  fill(ctx, x + 6, y + 6, 10, 1, A.cyanLight);
  fill(ctx, x + 9, y + 7, 4, 3, A.cyanHi);
  fill(ctx, x + 10, y + 8, 2, 2, A.snowWhite);
  if (visorBoost) fill(ctx, x + 6, y + 9, 8, 1, A.snowWhite, 0.8);
  px(ctx, x + 15, y + 8, A.cyanMid);
  px(ctx, x + 6, y + 8, A.cyanMid);

  // Cut antenna/network port with foil-wrap air-gap motif (back-left of helm).
  fill(ctx, x + 1, y - 4, 5, 5, A.steelOutline);
  fill(ctx, x + 2, y - 3, 3, 3, A.copperDark);
  fill(ctx, x + 2, y - 4, 2, 2, A.brassLight); // foil flap
  fill(ctx, x + 4, y - 5, 2, 2, A.steelHi); // foil crinkle
  fill(ctx, x, y - 6, 2, 4, A.steelMid); // cut antenna stub
  fill(ctx, x, y - 7, 2, 2, A.brassMid);
  fill(ctx, x - 1, y - 8, 3, 1, A.copperLight);
  px(ctx, x, y - 8, A.snowWhite);
  // Foil taped patch on cheek.
  fill(ctx, x - 2, y + 5, 4, 5, A.steelOutline);
  fill(ctx, x - 1, y + 6, 3, 4, A.brassLight);
  fill(ctx, x - 1, y + 6, 2, 2, A.steelHi);
  fill(ctx, x, y + 8, 2, 2, A.copperMid);
  // Broken wire sparking tiny cyan pixel block.
  fill(ctx, x - 1, y + 1, 2, 3, A.copperDark);
  fill(ctx, x - 2, y + 3, 2, 2, A.cyanLight, 0.9);
}

/** Scrappy reprogrammed android torso: painted industrial plating + foil port. */
function drawRobotTorso(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  // Outer chassis.
  fill(ctx, x - 1, y - 1, 24, 26, A.steelOutline);
  fill(ctx, x, y, 22, 24, A.steelMid);
  for (let yy = 0; yy < 24; yy++) {
    const t = yy / 23;
    fill(ctx, x, y + yy, 22, 1, mix(A.steelLight, A.steelDark, 0.25 + t * 0.68));
  }
  fill(ctx, x + 1, y + 1, 5, 18, A.steelLight, 0.75);
  fill(ctx, x + 1, y + 1, 12, 2, A.steelHi, 0.6);
  fill(ctx, x + 17, y + 2, 4, 20, A.steelDark);

  // Chipped olive painted chest plates.
  fill(ctx, x + 4, y + 2, 14, 9, A.steelOutline);
  fill(ctx, x + 5, y + 3, 12, 7, mix(P.canvasJacket, A.steelMid, 0.25));
  fill(ctx, x + 6, y + 3, 8, 2, A.jacketLight);
  fill(ctx, x + 6, y + 4, 4, 1, A.jacketHi);
  // Chipped paint edges exposing metal/rust.
  fill(ctx, x + 15, y + 7, 2, 3, A.copperMid);
  fill(ctx, x + 5, y + 9, 3, 1, A.steelLight);
  px(ctx, x + 12, y + 8, A.steelHi);

  // Center chest vents + status core.
  fill(ctx, x + 7, y + 12, 8, 5, A.steelOutline);
  fill(ctx, x + 8, y + 13, 6, 3, A.steelDark);
  fill(ctx, x + 9, y + 14, 4, 1, A.copperLight);
  fill(ctx, x + 9, y + 15, 4, 1, A.brassMid);
  // Lower abdominal plates.
  fill(ctx, x + 4, y + 17, 14, 5, A.steelOutline);
  fill(ctx, x + 5, y + 18, 12, 3, A.steelDark);
  fill(ctx, x + 6, y + 18, 4, 1, A.steelMid);
  fill(ctx, x + 11, y + 19, 5, 1, A.steelMid);
  fill(ctx, x + 9, y + 18, 3, 3, A.steelLight);
  px(ctx, x + 10, y + 19, A.brassHi);

  // Exposed air-gap foil-wrapped network port on torso edge.
  fill(ctx, x + 1, y + 8, 5, 6, A.steelOutline);
  fill(ctx, x + 2, y + 9, 3, 4, A.brassLight);
  fill(ctx, x + 2, y + 9, 3, 1, A.steelHi);
  fill(ctx, x + 3, y + 11, 2, 2, A.copperMid);
  fill(ctx, x + 1, y + 13, 3, 2, A.copperLight);

  // Waist/hip actuator belt + cable.
  fill(ctx, x, y + 20, 22, 4, A.steelOutline);
  fill(ctx, x + 1, y + 21, 20, 2, A.steelDark);
  fill(ctx, x + 2, y + 21, 8, 1, A.steelLight);
  fill(ctx, x + 9, y + 20, 5, 5, A.steelOutline);
  fill(ctx, x + 10, y + 21, 3, 3, A.brassMid);
  px(ctx, x + 10, y + 21, A.brassHi);
  fill(ctx, x + 17, y + 21, 3, 3, A.copperDark);
  px(ctx, x + 18, y + 22, A.copperLight);
}

function drawHeroPose(ctx: CanvasRenderingContext2D, pose: HeroPose): void {
  const dx = pose.lean;
  const dy = pose.bob;
  const cx = 24 + dx;

  // Dash speed streaks.
  if (pose.streak) {
    fill(ctx, 0, 44 + dy, 8, 2, A.cyanLight, 0.6);
    fill(ctx, 2, 52 + dy, 9, 2, A.snowIce, 0.5);
    fill(ctx, 0, 60 + dy, 7, 2, A.cyanMid, 0.45);
  }

  // Scarf tail behind.
  drawHeroScarf(ctx, cx - 5, 32 + dy, pose.scarfLen, pose.scarfWave, pose.scarfLift);

  // Back limbs.
  drawHeroLeg(ctx, cx - 5, 53 + dy, pose.backFootX, pose.backFootY, false);
  drawHeroArmAndGun(ctx, cx - 6, 39 + dy, cx - 11, 47 + dy + pose.armDy, false);

  // Torso chassis.
  drawRobotTorso(ctx, 14 + dx, 31 + dy);

  // Front leg.
  drawHeroLeg(ctx, cx + 4, 53 + dy, pose.frontFootX, pose.frontFootY, true);

  // Crimson scarf neck wrap.
  fill(ctx, 16 + dx, 28 + dy, 18, 6, A.crimsonDark);
  fill(ctx, 17 + dx, 28 + dy, 16, 5, P.scarfCrimson);
  fill(ctx, 18 + dx, 28 + dy, 11, 2, A.crimsonBright);
  fill(ctx, 19 + dx, 29 + dy, 6, 1, A.crimsonHi);
  fill(ctx, 25 + dx, 31 + dy, 7, 2, A.crimsonDark);
  fill(ctx, 15 + dx, 31 + dy, 4, 4, A.crimsonDark);
  fill(ctx, 16 + dx, 31 + dy, 2, 3, A.crimsonMid);

  // Robot head with cyan visor.
  drawRobotHead(ctx, 19 + dx, 12 + dy, pose.streak);

  // Front arm + Pile-Driver.
  const handX = Math.min(44, cx + 16);
  const handY = 42 + dy + pose.armDy;
  drawHeroArmAndGun(ctx, cx + 7, 38 + dy, handX, handY, true);
  const gx = Math.min(47 - 17, handX - 2);
  px(ctx, gx + 10, 40 + dy + pose.armDy, A.snowWhite);
}

function drawPlayerIdleFrame(ctx: CanvasRenderingContext2D, variant: 0 | 1): void {
  drawHeroPose(ctx, {
    bob: variant,
    lean: 0,
    backFootX: 16,
    backFootY: 68,
    frontFootX: 31,
    frontFootY: 68,
    armDy: variant,
    scarfLen: 22 + variant * 2,
    scarfWave: variant * 2.2,
    scarfLift: variant === 0 ? 0 : -1.5,
    streak: false,
  });
}

function drawPlayerRunFrame(ctx: CanvasRenderingContext2D, frame: 0 | 1 | 2 | 3): void {
  if (frame === 0) {
    drawHeroPose(ctx, { bob: 2, lean: 2, backFootX: 10, backFootY: 68, frontFootX: 33, frontFootY: 64, armDy: 0, scarfLen: 30, scarfWave: 1.8, scarfLift: -2, streak: false });
  } else if (frame === 1) {
    drawHeroPose(ctx, { bob: 0, lean: 2, backFootX: 21, backFootY: 69, frontFootX: 27, frontFootY: 67, armDy: 2, scarfLen: 26, scarfWave: 0.2, scarfLift: 0, streak: false });
  } else if (frame === 2) {
    drawHeroPose(ctx, { bob: 2, lean: 2, backFootX: 31, backFootY: 68, frontFootX: 12, frontFootY: 64, armDy: 3, scarfLen: 30, scarfWave: -1.8, scarfLift: -1, streak: false });
  } else {
    drawHeroPose(ctx, { bob: 0, lean: 2, backFootX: 25, backFootY: 67, frontFootX: 22, frontFootY: 69, armDy: 1, scarfLen: 26, scarfWave: 1.2, scarfLift: 1, streak: false });
  }
}

function drawPlayerJumpFrame(ctx: CanvasRenderingContext2D, frame: 0 | 1): void {
  if (frame === 0) {
    drawHeroPose(ctx, { bob: -3, lean: 0, backFootX: 15, backFootY: 62, frontFootX: 30, frontFootY: 58, armDy: -5, scarfLen: 26, scarfWave: -2.6, scarfLift: -7, streak: false });
  } else {
    drawHeroPose(ctx, { bob: 1, lean: 1, backFootX: 14, backFootY: 69, frontFootX: 32, frontFootY: 67, armDy: -2, scarfLen: 24, scarfWave: 2.4, scarfLift: 6, streak: false });
  }
}

function drawPlayerDashFrame(ctx: CanvasRenderingContext2D, frame: 0 | 1): void {
  if (frame === 0) {
    drawHeroPose(ctx, { bob: 2, lean: 4, backFootX: 8, backFootY: 67, frontFootX: 21, frontFootY: 70, armDy: 2, scarfLen: 38, scarfWave: 0.8, scarfLift: -1, streak: true });
  } else {
    drawHeroPose(ctx, { bob: 0, lean: 4, backFootX: 12, backFootY: 70, frontFootX: 19, frontFootY: 65, armDy: 0, scarfLen: 34, scarfWave: 2.2, scarfLift: 1, streak: true });
  }
}

/** Contra-style crouch frame: compact robot squat, feet anchored at center +18px (world +6). */
function drawPlayerCrouchFrame(ctx: CanvasRenderingContext2D, variant: 0 | 1): void {
  const cx = 24;
  const bob = variant;
  const footY = 53 + bob; // boot bottom = footY + 4 = 57(+bob) -> 6 world below center
  // Scarf tail.
  drawHeroScarf(ctx, cx - 5, 26 + bob, 24 + variant * 2, variant * 2, -1.5);
  // Crouched legs (mech knee joints splayed).
  drawHeroLeg(ctx, cx - 6, 39, 13, footY, false);
  drawHeroLeg(ctx, cx + 6, 39, 33, footY, true);
  // Back arm.
  drawHeroArmAndGun(ctx, cx - 7, 31 + bob, cx - 12, 39 + bob, false);
  // Low chassis.
  drawRobotTorso(ctx, 14, 22 + bob);
  // Scarf wrap neck.
  fill(ctx, 16, 20 + bob, 18, 6, A.crimsonDark);
  fill(ctx, 17, 20 + bob, 16, 5, P.scarfCrimson);
  fill(ctx, 18, 20 + bob, 11, 2, A.crimsonBright);
  fill(ctx, 19, 21 + bob, 6, 1, A.crimsonHi);
  fill(ctx, 15, 23 + bob, 4, 4, A.crimsonDark);
  fill(ctx, 16, 23 + bob, 2, 3, A.crimsonMid);
  // Head lowered, single visor aimed forward.
  drawRobotHead(ctx, 19, 7 + bob, false);
  // Front arm + lowered weapon.
  const handX = Math.min(44, cx + 16);
  const handY = 32 + bob;
  drawHeroArmAndGun(ctx, cx + 7, 29 + bob, handX, handY, true);
}

// ---------------------------------------------------------------------------
// Projectiles, FX & particles (high-density texels)
// ---------------------------------------------------------------------------

function drawBolt(
  ctx: CanvasRenderingContext2D,
  body: number,
  bright: number,
  dark: number,
  hi: number,
): void {
  const size = 18;
  const c = 9;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - c;
      const dy = y + 0.5 - c;
      const d = Math.hypot(dx, dy);
      if (d > 8.6) continue;
      if (d > 5.8) {
        const dens = (8.6 - d) / 2.8;
        if (hash2(x + 3, y + 5) < dens * 0.65) px(ctx, x, y, body, 0.35);
        continue;
      }
      if (d > 4.9) px(ctx, x, y, dark);
      else if (d > 3.0) px(ctx, x, y, (-dx - dy) > 0 ? bright : body);
      else if (d > 1.6) px(ctx, x, y, T.whiteCore);
      else px(ctx, x, y, T.whiteCore);
    }
  }
  // Cross flare tips.
  fill(ctx, c - 1, 0, 2, 4, body);
  fill(ctx, c - 1, size - 4, 2, 4, body);
  fill(ctx, 0, c - 1, 4, 2, body);
  fill(ctx, size - 4, c - 1, 4, 2, body);
  fill(ctx, c - 1, 1, 2, 1, hi);
  fill(ctx, c - 1, size - 2, 2, 1, hi);
  px(ctx, c - 2, c - 2, bright);
  fill(ctx, c - 1, c - 1, 2, 2, T.whiteCore);
}

function drawPlayerPellet(ctx: CanvasRenderingContext2D): void {
  const c = 6;
  fillEllipse(ctx, c, c, 5.8, 5.8, P.goggleGlass, 0.22);
  fillEllipse(ctx, c, c, 4.4, 4.4, A.brassDark);
  fillEllipse(ctx, c, c, 3.6, 3.6, A.brassLight);
  fillEllipse(ctx, c - 0.5, c - 0.5, 2.8, 2.8, P.goggleGlass);
  fillEllipse(ctx, c - 0.5, c - 0.5, 1.9, 1.9, A.cyanLight);
  fillEllipse(ctx, c, c, 1.1, 1.1, A.snowWhite);
  px(ctx, c - 2, c - 2, A.snowWhite);
  px(ctx, c + 2, c + 2, A.brassMid);
}

function drawMuzzleFlash(ctx: CanvasRenderingContext2D): void {
  const W = 48;
  const c = 24;
  // Soft dithered glow.
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
      if (d < 22 && hash2(x, y) < (22 - d) / 60) px(ctx, x, y, P.muzzleWarm, 0.25);
    }
  }
  const spikes: Array<[number, number, number]> = [
    [1, 0, 21],
    [-1, 0, 21],
    [0, 1, 21],
    [0, -1, 21],
    [0.707, 0.707, 14],
    [-0.707, 0.707, 14],
    [0.707, -0.707, 14],
    [-0.707, -0.707, 14],
  ];
  for (const [ux, uy, len] of spikes) {
    for (let i = 3; i < len; i++) {
      const w = Math.max(1, Math.round((len - i) / 5));
      const x = Math.round(c + ux * i - w / 2);
      const y = Math.round(c + uy * i - w / 2);
      const color = i > len * 0.75 ? A.amberHorizon : i > len * 0.45 ? P.muzzleWarm : A.amberHot;
      fill(ctx, x, y, w, w, color);
    }
  }
  fillEllipse(ctx, c, c, 7, 7, A.amberHorizon);
  fillEllipse(ctx, c, c, 5.4, 5.4, A.amberHot);
  fillEllipse(ctx, c, c, 3.6, 3.6, P.muzzleWarm);
  fillEllipse(ctx, c, c, 2.2, 2.2, A.snowWhite);
  px(ctx, c - 1, c - 1, A.snowWhite);
  // Ember flecks.
  for (let i = 0; i < 18; i++) {
    const a = hash2(i, 3) * Math.PI * 2;
    const rr = 12 + hash2(i, 9) * 10;
    px(ctx, Math.round(c + Math.cos(a) * rr), Math.round(c + Math.sin(a) * rr), i % 2 ? A.amberHot : P.muzzleWarm, 0.8);
  }
}

function drawChainLink(ctx: CanvasRenderingContext2D): void {
  // Interlocking oval steel/brass link.
  fill(ctx, 1, 1, 10, 10, A.steelOutline);
  fill(ctx, 2, 2, 8, 8, A.brassMid);
  fill(ctx, 2, 2, 8, 2, A.brassLight);
  fill(ctx, 2, 2, 2, 8, A.brassLight);
  fill(ctx, 3, 9, 7, 1, A.brassDark);
  fill(ctx, 9, 3, 1, 7, A.brassDark);
  fill(ctx, 4, 4, 4, 4, A.steelOutline);
  fill(ctx, 5, 5, 2, 2, 0x000000, 0);
  px(ctx, 3, 3, A.brassHi);
  px(ctx, 2, 6, A.steelMid);
  px(ctx, 9, 8, A.steelMid);
  px(ctx, 6, 2, A.steelHi);
}

function drawShockwave(ctx: CanvasRenderingContext2D): void {
  const size = 96;
  const c = 48;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - c;
      const dy = y + 0.5 - c;
      const r = Math.hypot(dx, dy);
      const h = hash2(x, y);
      if (r >= 40 && r <= 47) {
        const e = 1 - Math.abs(r - 43.5) / 3.5;
        fill(ctx, x, y, 1, 1, A.snowWhite, Math.max(0, Math.min(1, e * 0.95)));
      } else if (r >= 33 && r < 40) {
        if (h < 0.28) px(ctx, x, y, A.snowWhite, 0.38);
      } else if (r >= 24 && r < 33) {
        if (h < 0.12) px(ctx, x, y, A.snowWhite, 0.22);
      } else if (r >= 12 && r < 24) {
        if (h < 0.05) px(ctx, x, y, A.snowWhite, 0.14);
      }
    }
  }
  // Radial dash streaks on the outer ring.
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2 + 0.15;
    const r0 = 42;
    const r1 = 47;
    for (let r = r0; r <= r1; r += 1.5) {
      px(ctx, Math.round(c + Math.cos(a) * r), Math.round(c + Math.sin(a) * r), A.snowWhite, 0.85);
    }
  }
}

function drawParticleSpark(ctx: CanvasRenderingContext2D): void {
  const size = 12;
  const c = 6;
  // 4-point hot spark.
  fill(ctx, c - 1, 0, 2, size, P.muzzleWarm);
  fill(ctx, 0, c - 1, size, 2, P.muzzleWarm);
  fill(ctx, c - 2, 2, 4, 8, P.sparkHot, 0.85);
  fill(ctx, 2, c - 2, 8, 4, P.sparkHot, 0.85);
  fill(ctx, c - 2, c - 2, 4, 4, A.snowWhite);
  fill(ctx, c - 1, c - 3, 2, 6, T.whiteCore);
  fill(ctx, c - 3, c - 1, 6, 2, T.whiteCore);
  px(ctx, 1, 1, P.sparkHot, 0.7);
  px(ctx, size - 2, 1, P.sparkHot, 0.7);
  px(ctx, 1, size - 2, P.sparkHot, 0.7);
  px(ctx, size - 2, size - 2, P.sparkHot, 0.7);
}

function drawParticleCasing(ctx: CanvasRenderingContext2D): void {
  // 12 x 15 brass shell casing.
  fill(ctx, 2, 1, 8, 13, A.steelOutline);
  fill(ctx, 3, 2, 6, 11, A.brassMid);
  fill(ctx, 3, 2, 2, 11, A.brassLight);
  fill(ctx, 4, 3, 1, 8, A.brassHi);
  fill(ctx, 8, 2, 1, 11, A.brassDark);
  fill(ctx, 2, 12, 8, 2, A.brassDark);
  fill(ctx, 4, 0, 4, 2, A.brassLight);
  px(ctx, 4, 0, A.brassHi);
  px(ctx, 5, 13, A.brassDark);
  fill(ctx, 5, 12, 2, 2, A.steelDark);
  px(ctx, 3, 2, A.snowWhite);
}

function drawParticleSnow(ctx: CanvasRenderingContext2D): void {
  // 9 x 9 chunky polygon ice crystal (pool API preserved; snow disabled by default).
  const c = 4;
  fill(ctx, c - 1, 0, 2, 9, A.snowIce);
  fill(ctx, 0, c - 1, 9, 2, A.snowIce);
  fill(ctx, c - 3, c - 3, 2, 2, A.snowBlue);
  fill(ctx, c + 2, c - 3, 2, 2, A.snowBlue);
  fill(ctx, c - 3, c + 2, 2, 2, A.snowBlue);
  fill(ctx, c + 2, c + 2, 2, 2, A.snowBlue);
  drawSnowClump(ctx, c, c, 2, A.snowWhite, A.snowIce, A.snowBlue);
}

function drawParticleShard(ctx: CanvasRenderingContext2D): void {
  // 15 x 15 glass/metal shard with facets.
  const pts: Array<[number, number, number]> = [
    [7, 0, P.goggleGlass],
    [6, 1, P.goggleGlass],
    [8, 1, P.tileBevel],
    [5, 2, A.cyanLight],
    [7, 2, P.snowLight],
    [9, 2, P.tileBevel],
    [4, 3, P.goggleGlass],
    [6, 3, A.cyanLight],
    [8, 3, A.snowWhite],
    [10, 3, A.steelMid],
    [3, 4, P.goggleGlass],
    [5, 4, A.cyanLight],
    [7, 4, P.snowLight],
    [9, 4, P.tileBevel],
    [11, 4, A.steelMid],
    [3, 5, A.cyanMid],
    [5, 5, P.goggleGlass],
    [7, 5, A.snowWhite],
    [9, 5, P.tileBevel],
    [3, 6, A.cyanMid],
    [6, 6, P.goggleGlass],
    [8, 6, P.snowLight],
    [4, 7, P.tileBevel],
    [6, 7, P.snowLight],
    [9, 7, A.steelMid],
    [5, 8, P.tileBevel],
    [7, 8, A.steelLight],
    [5, 9, A.steelMid],
    [7, 9, P.tileBevel],
    [6, 10, A.steelDark],
    [7, 11, A.steelDark],
    [6, 12, A.steelMid],
  ];
  for (const [x, y, col] of pts) fill(ctx, x, y, 2, 1, col);
  px(ctx, 6, 3, A.snowWhite);
  px(ctx, 6, 8, A.cyanLight);
}

function drawParticleSmoke(ctx: CanvasRenderingContext2D): void {
  // 24 x 24 soft puffy smoke/toner texture (grayscale white, tintable).
  const size = 24;
  const c = 12;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5 - c) / 10;
      const dy = (y + 0.5 - c) / 9.5;
      const ang = Math.atan2(dy, dx);
      const lobe = 1 + Math.sin(ang * 3 + 0.7) * 0.16 + Math.sin(ang * 5 - 0.4) * 0.08;
      const d = Math.hypot(dx, dy) / lobe;
      if (d > 1) continue;
      const h = hash2(x + 7, y + 13);
      let a = (1 - d) * 0.9 + (h - 0.5) * 0.18;
      if (d > 0.72 && h > 0.55) continue; // ragged dithered edge
      a = Math.max(0, Math.min(0.95, a));
      const tone = d < 0.35 ? A.snowWhite : d < 0.7 ? mix(A.snowWhite, 0xc8ced8, 0.4) : 0x9aa2b0;
      fill(ctx, x, y, 1, 1, tone, a * 0.62);
    }
  }
  // Brighter inner puff clumps.
  fillEllipse(ctx, 10, 10, 4, 3.5, A.snowWhite, 0.28);
  fillEllipse(ctx, 13, 12, 3.5, 3, A.snowWhite, 0.22);
}

// ---------------------------------------------------------------------------
// Texture definitions
// ---------------------------------------------------------------------------

interface TextureDef {
  readonly width: number; // logical world units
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
  gear: { width: GEAR_TEXTURE_SIZE, height: GEAR_TEXTURE_SIZE, ...CENTER, draw: (ctx) => drawGear(ctx) },
  clog: { width: 10, height: 10, ...CENTER, draw: (ctx) => drawClog(ctx) },
  anchor: { width: 12, height: 12, ...CENTER, draw: (ctx) => drawAnchor(ctx) },
  punch_clock: { width: 16, height: 20, ...CENTER, draw: (ctx) => drawPunchClock(ctx) },

  player_idle_0: { width: 16, height: 26, ...CENTER, draw: (ctx) => drawPlayerIdleFrame(ctx, 0) },
  player_idle_1: { width: 16, height: 26, ...CENTER, draw: (ctx) => drawPlayerIdleFrame(ctx, 1) },
  player_run_0: { width: 16, height: 26, ...CENTER, draw: (ctx) => drawPlayerRunFrame(ctx, 0) },
  player_run_1: { width: 16, height: 26, ...CENTER, draw: (ctx) => drawPlayerRunFrame(ctx, 1) },
  player_run_2: { width: 16, height: 26, ...CENTER, draw: (ctx) => drawPlayerRunFrame(ctx, 2) },
  player_run_3: { width: 16, height: 26, ...CENTER, draw: (ctx) => drawPlayerRunFrame(ctx, 3) },
  player_jump_0: { width: 16, height: 26, ...CENTER, draw: (ctx) => drawPlayerJumpFrame(ctx, 0) },
  player_jump_1: { width: 16, height: 26, ...CENTER, draw: (ctx) => drawPlayerJumpFrame(ctx, 1) },
  player_dash_0: { width: 16, height: 26, ...CENTER, draw: (ctx) => drawPlayerDashFrame(ctx, 0) },
  player_dash_1: { width: 16, height: 26, ...CENTER, draw: (ctx) => drawPlayerDashFrame(ctx, 1) },
  player_crouch_0: { width: 16, height: 26, ...CENTER, draw: (ctx) => drawPlayerCrouchFrame(ctx, 0) },
  player_crouch_1: { width: 16, height: 26, ...CENTER, draw: (ctx) => drawPlayerCrouchFrame(ctx, 1) },

  enemy_bolt: {
    width: 6,
    height: 6,
    ...CENTER,
    draw: (ctx) => drawBolt(ctx, T.acidYellow, A.yellowHi, A.yellowDark, T.hazardAmber),
  },
  enemy_bolt_magenta: {
    width: 6,
    height: 6,
    ...CENTER,
    draw: (ctx) => drawBolt(ctx, T.electricMagenta, A.magentaHi, A.magentaDark, A.roseDusk),
  },
  enemy_bolt_crimson: {
    width: 6,
    height: 6,
    ...CENTER,
    draw: (ctx) => drawBolt(ctx, T.crimson, A.crimsonThreatHi, A.crimsonThreatDark, T.hazardAmber),
  },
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
// High-res atlas packing + registry
// ---------------------------------------------------------------------------

const ATLAS_LOGICAL_WIDTH = 384;
const ATLAS_PAD_LOGICAL = 1;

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
    if (!ctx) throw new Error('machinenstuermer textures: OffscreenCanvas 2D unavailable');
    ctx.imageSmoothingEnabled = false;
    return { canvas, ctx };
  }
  throw new Error('machinenstuermer textures: canvas-capable environment required');
}

interface PlacedTexture {
  readonly key: TextureKey;
  readonly x: number;
  readonly y: number;
  readonly def: TextureDef;
}

function packAtlas(): { placed: PlacedTexture[]; logicalHeight: number } {
  const placed: PlacedTexture[] = [];
  let cursorX = ATLAS_PAD_LOGICAL;
  let cursorY = ATLAS_PAD_LOGICAL;
  let rowHeight = 0;

  for (const key of TEXTURE_KEYS) {
    const def = TEXTURE_DEFS[key];
    if (cursorX + def.width + ATLAS_PAD_LOGICAL > ATLAS_LOGICAL_WIDTH) {
      cursorX = ATLAS_PAD_LOGICAL;
      cursorY += rowHeight + ATLAS_PAD_LOGICAL;
      rowHeight = 0;
    }
    placed.push({ key, x: cursorX, y: cursorY, def });
    cursorX += def.width + ATLAS_PAD_LOGICAL;
    rowHeight = Math.max(rowHeight, def.height);
  }

  let logicalHeight = cursorY + rowHeight + ATLAS_PAD_LOGICAL;
  // Power-of-two logical height (maps to POT pixel height at ART_SCALE 3 -> use 4x grid below).
  let pot = 1;
  while (pot < logicalHeight) pot *= 2;
  logicalHeight = pot;
  // Keep pixel height power-of-two friendly for GPU uploads.
  while ((logicalHeight * S) % 64 !== 0) logicalHeight += 1;
  return { placed, logicalHeight };
}

/**
 * Generate every procedural texture fresh into a single high-res atlas source.
 * Call once at boot (or use `getTextures()` which caches the singleton).
 */
export function generateTextures(): ProceduralTextures {
  TextureStyle.defaultOptions.scaleMode = 'nearest';

  const { placed, logicalHeight } = packAtlas();
  const pixelWidth = ATLAS_LOGICAL_WIDTH * S;
  const pixelHeight = logicalHeight * S;
  const atlas = createSurface(pixelWidth, pixelHeight);
  atlas.ctx.clearRect(0, 0, pixelWidth, pixelHeight);

  for (const entry of placed) {
    const pw = entry.def.width * S;
    const ph = entry.def.height * S;
    const surface = createSurface(pw, ph);
    entry.def.draw(surface.ctx);
    atlas.ctx.drawImage(surface.canvas, entry.x * S, entry.y * S);
  }

  // resolution = 3 means logical source width = pixelWidth / 3, so every
  // texture frame below is specified in logical world units.
  const source = new CanvasSource({
    resource: atlas.canvas,
    scaleMode: 'nearest',
    resolution: S,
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

  const framesFromKeys = (keys: readonly TextureKey[]): readonly Texture[] =>
    keys.map((key) => textures[key]);

  const player: PlayerFrameTextures = {
    idle: framesFromKeys(PLAYER_FRAME_KEYS.idle),
    run: framesFromKeys(PLAYER_FRAME_KEYS.run),
    jump: framesFromKeys(PLAYER_FRAME_KEYS.jump),
    dash: framesFromKeys(PLAYER_FRAME_KEYS.dash),
    crouch: framesFromKeys(PLAYER_FRAME_KEYS.crouch),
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
