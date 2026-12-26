/**
 * High-density procedural 6-layer winter-2026 twilight parallax.
 *
 * Authored at ART_SCALE = 3 texels per logical world unit and exposed through
 * CanvasSources with resolution 3, so TilingSprites still scroll in logical
 * 480x270 world units while rendering crisp native-density art.
 *
 * Layers (back -> front):
 *   1. sky          - dithered indigo->magenta->amber twilight, nebula wisps,
 *                     stars, large moon with halo + craters
 *   2. ridgesFar    - distant snow-capped mountain ridges
 *   3. pinesFar     - far frosted pines + warm amber cabins with light halos
 *   4. forestMid    - mid pines, utility poles, sagging wire bundles, shed
 *   5. pinesNear    - near framing pines/structures + emerald saucer beam
 *   6. foregroundSnow - API preserved, DISABLED by default (snowIntensity 0)
 *
 * `root` contains layers 1-5; `foreground` is normally empty / not added to the
 * stage while snow is disabled. update() is allocation-free.
 */

import { CanvasSource, Container, Sprite, Texture, TextureStyle, TilingSprite } from 'pixi.js';
import { ART_PALETTE as A, WINTER_2026_PALETTE as P } from '../core/constants';
import { createRng, nextFloat, nextInt } from '../core/rng';
import type { RngState } from '../core/rng';

const S = 3;
const TAU = Math.PI * 2;

export type ParallaxLayerName =
  | 'sky'
  | 'ridgesFar'
  | 'pinesFar'
  | 'forestMid'
  | 'pinesNear'
  | 'foregroundSnow';

export const PARALLAX_LAYER_ORDER: readonly ParallaxLayerName[] = [
  'sky',
  'ridgesFar',
  'pinesFar',
  'forestMid',
  'pinesNear',
  'foregroundSnow',
];

export interface ParallaxOptions {
  width?: number;
  height?: number;
  seed?: number;
  /** Ambient wind drift in px/s (set 0 to freeze drift; camera scroll still applies). */
  autoDriftSpeed?: number;
  /** Foreground snow density multiplier; 0 disables both snow sheets (default 0). */
  snowIntensity?: number;
}

export interface ParallaxApi {
  /** Layers 1-5 (sky through near pines), for the background stack. */
  readonly root: Container;
  /** Layer 6 container (foreground snow API preserved; inactive when snow is disabled). */
  readonly foreground: Container;
  readonly layers: Readonly<Record<ParallaxLayerName, Container>>;
  readonly layerOrder: readonly ParallaxLayerName[];
  /** Advance drift/snow scroll. `cameraX` is the world camera position in px. */
  update(dt: number, cameraX?: number): void;
  setSnowEnabled(enabled: boolean): void;
  destroy(): void;
}

// ---------------------------------------------------------------------------
// Canvas + color helpers (pixel-space)
// ---------------------------------------------------------------------------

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
    if (!ctx) throw new Error('machinenstuermer parallax: 2D canvas context unavailable');
    ctx.imageSmoothingEnabled = false;
    return { canvas, ctx };
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D | null;
    if (!ctx) throw new Error('machinenstuermer parallax: OffscreenCanvas 2D unavailable');
    ctx.imageSmoothingEnabled = false;
    return { canvas, ctx };
  }
  throw new Error('machinenstuermer parallax: canvas-capable environment required');
}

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

/** Polygon (stepped ellipse) fill with optional translucency. */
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

/**
 * Chunky polygon snow clump (rotated diamond / petal, 5-9 texels across)
 * with 3-tone shading + highlight block. Never a single-pixel dot.
 */
function drawSnowClump(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  light: number,
  mid: number,
  shadow: number,
): void {
  const r = Math.max(2, Math.round(size));
  for (let dy = -r; dy <= r; dy++) {
    const half = r - Math.abs(dy);
    if (half <= 0) continue;
    const color = dy <= -Math.max(1, Math.floor(r * 0.35)) ? light : dy >= Math.max(1, Math.floor(r * 0.45)) ? shadow : mid;
    fill(ctx, cx - half, cy + dy, half * 2 + 1, 1, color);
  }
  fill(ctx, cx - Math.max(1, Math.floor(r * 0.5)), cy - Math.max(1, Math.floor(r * 0.45)), Math.max(2, Math.floor(r * 0.65)), Math.max(1, Math.floor(r * 0.35)), A.snowWhite);
  fill(ctx, cx + Math.max(1, Math.floor(r * 0.25)), cy + 1, Math.max(1, Math.floor(r * 0.45)), 2, shadow);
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

/** 4x4 Bayer matrix (module-scoped: never re-allocated during texture build). */
const BAYER4: readonly number[] = [
  0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5,
];

function bayer4(x: number, y: number): number {
  return ((BAYER4[((y & 3) << 2) | (x & 3)] ?? 0) + 0.5) / 16;
}

function modulo(value: number, period: number): number {
  const m = value % period;
  return m < 0 ? m + period : m;
}

function quantize(value: number): number {
  return Math.round(value * S) / S;
}

function surfaceToTexture(surface: PixelSurface, label: string): Texture {
  // resolution 3 keeps logical width/height in world units (480 x 270).
  const source = new CanvasSource({
    resource: surface.canvas,
    scaleMode: 'nearest',
    resolution: S,
  });
  return new Texture({ source, label });
}

// ---------------------------------------------------------------------------
// Shared high-res natural shapes
// ---------------------------------------------------------------------------

interface PinePalette {
  trunk: number;
  trunkLight: number;
  dark: number;
  mid: number;
  light: number;
  snowLight: number;
  snowMid: number;
  snowShadow: number;
}

function drawPine(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  height: number,
  pal: PinePalette,
  seed: number,
): void {
  const trunkH = Math.max(8, Math.round(height * 0.16));
  const trunkW = Math.max(4, Math.round(height * (height > 160 ? 0.045 : 0.06)));
  // Trunk with highlight/shadow.
  fill(ctx, cx - trunkW, baseY - trunkH, trunkW * 2, trunkH + 3, pal.dark);
  fill(ctx, cx - trunkW + 1, baseY - trunkH, Math.max(1, trunkW - 1), trunkH + 3, pal.trunk);
  fill(ctx, cx - trunkW + 1, baseY - trunkH, 2, trunkH, pal.trunkLight);
  fill(ctx, cx + trunkW - 3, baseY - trunkH, 2, trunkH, pal.dark);

  const tiers = height > 190 ? 5 : height > 100 ? 4 : 3;
  const foliageBottom = baseY - trunkH;
  const top = baseY - height;
  const foliageH = Math.max(4, foliageBottom - top);
  const baseHalf = Math.max(6, Math.round(height * 0.33));

  for (let tier = 0; tier < tiers; tier++) {
    const t0 = tier / tiers;
    const t1 = (tier + 1) / tiers;
    const yTop = Math.round(top + foliageH * t0);
    const yBot = Math.round(top + foliageH * t1) + 3;
    const maxHalf = Math.round(baseHalf * (0.38 + 0.62 * t1));
    const tierH = Math.max(3, yBot - yTop);
    for (let y = yTop; y < yBot; y++) {
      const k = (y - yTop) / tierH;
      const half = Math.max(2, Math.round(maxHalf * (0.18 + 0.82 * k)));
      const left = cx - half;
      const right = cx + half;
      fill(ctx, left, y, right - left + 1, 1, pal.mid);
      fill(ctx, cx + Math.round(half * 0.15), y, Math.round(half * 0.85) + 1, 1, pal.dark);
      fill(ctx, left, y, Math.max(2, Math.round(half * 0.42)), 1, pal.light);
      // Blocky branch-edge notches (2px chunks, no single-pixel noise).
      if ((y - yTop) % 7 === 0 && half > 8) {
        fill(ctx, left, y, 3, 2, pal.dark);
        fill(ctx, right - 2, y, 3, 2, pal.dark);
      }
    }
    // Polygon snow loads on boughs: tip clump + right-bough petals.
    const tipSize = Math.min(4, Math.max(2, Math.round(tierH / 22)));
    if (maxHalf >= 8) {
      drawSnowClump(ctx, cx + 1, yTop + 1, tipSize, pal.snowLight, pal.snowMid, pal.snowShadow);
      const clumps = tierH > 22 ? 2 : 1;
      for (let c = 0; c < clumps; c++) {
        const side = ((c + tier + seed) & 1) === 0 ? 1 : -1;
        const sx = cx + side * Math.round(maxHalf * (0.46 + c * 0.18));
        const sy = yTop + Math.round(tierH * (0.36 + c * 0.22));
        const size = 2 + (((c + tier + seed) >> 1) & 1);
        drawSnowClump(ctx, sx, sy, size, pal.snowLight, pal.snowMid, pal.snowShadow);
      }
      // Larger cap mass on the upper-right slope of each tier.
      const capW = Math.max(4, Math.round(maxHalf * 0.5));
      fill(ctx, cx + 1, yTop + 2, capW, 2, pal.snowMid);
      fill(ctx, cx + 2, yTop + 1, Math.max(2, Math.round(capW * 0.7)), 2, pal.snowLight);
      fill(ctx, cx + 4, yTop + 1, Math.max(2, Math.round(capW * 0.35)), 1, A.snowWhite);
    }
  }
  // Tip snow polygon.
  drawSnowClump(ctx, cx, top + 1, 2, A.snowWhite, pal.snowLight, pal.snowMid);
}

function drawGround(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  groundY: number,
  body: number,
  bodyDeep: number,
  snowLight: number,
  snowMid: number,
  snowShadow: number,
  waveAmp: number,
  waveCount: number,
  seed: number,
): void {
  // Smooth snow-capped ground polygon (no per-pixel speckle/dither).
  for (let x = 0; x < W; x++) {
    const wave =
      Math.sin((x / W) * TAU * waveCount + seed * 0.7) * waveAmp +
      Math.sin((x / W) * TAU * (waveCount * 2 + 1) + seed * 1.3) * waveAmp * 0.35;
    const top = Math.round(groundY + wave);
    fill(ctx, x, top, 1, H - top, body);
    const deepStart = Math.round(top + (H - top) * 0.45);
    fill(ctx, x, deepStart, 1, H - deepStart, bodyDeep);
    // Smooth snow rim bands (thicker/shorter as polygon, no dots).
    const rim = Math.max(4, Math.round(6 + Math.sin(x * 0.07 + seed) * 1.8 + Math.sin(x * 0.19 + seed * 2) * 0.9));
    fill(ctx, x, top, 1, rim, snowLight);
    fill(ctx, x, top, 1, 1, A.snowWhite);
    fill(ctx, x, top + rim - 2, 1, 2, snowMid);
    fill(ctx, x, top + rim, 1, 2, snowShadow);
  }
  // Chunky drift polygons along the ground crest.
  const spacing = Math.max(70, Math.round(W / 9));
  let k = 0;
  for (let mx = Math.round(W * 0.06) + (seed % 3) * 17; mx < W - 20; mx += spacing) {
    const wave =
      Math.sin((mx / W) * TAU * waveCount + seed * 0.7) * waveAmp +
      Math.sin((mx / W) * TAU * (waveCount * 2 + 1) + seed * 1.3) * waveAmp * 0.35;
    const my = Math.round(groundY + wave) - 1;
    const size = 4 + ((k + seed) % 3);
    drawSnowClump(ctx, mx, my + Math.round(size * 0.2), size, A.snowWhite, snowLight, snowMid);
    if (k % 2 === 0) drawSnowClump(ctx, mx + Math.round(size * 2.2), my + 2, Math.max(3, size - 1), snowLight, snowMid, snowShadow);
    k++;
  }
}

function drawCabin(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  wLogical: number,
  hLogical: number,
  seed: number,
): void {
  const w = Math.round(wLogical * S);
  const h = Math.round(hLogical * S);
  const left = Math.round(cx - w / 2);
  const top = Math.round(baseY - h);

  // Warm window light halos: layered translucent polygons (no pixel noise).
  const glowCx = left + Math.round(w * 0.42);
  const glowCy = top + Math.round(h * 0.55);
  const R = Math.round(w * 0.95);
  fillEllipse(ctx, glowCx, glowCy, R, Math.round(R * 0.85), P.cabinWindow, 0.07);
  fillEllipse(ctx, glowCx, glowCy, Math.round(R * 0.7), Math.round(R * 0.6), P.cabinWindow, 0.11);
  fillEllipse(ctx, glowCx, glowCy, Math.round(R * 0.45), Math.round(R * 0.4), A.amberHorizon, 0.16);
  fillEllipse(ctx, glowCx, glowCy, Math.round(R * 0.26), Math.round(R * 0.24), P.cabinWindow, 0.22);

  // Cabin timber body.
  fill(ctx, left, top, w, h, A.woodDark);
  fill(ctx, left + 2, top + 2, w - 4, h - 2, A.woodMid);
  fill(ctx, left + 2, top + 2, w - 4, 2, A.woodLight);
  fill(ctx, left + 2, top + 2, 2, h - 2, A.woodLight, 0.65);
  fill(ctx, left + w - 4, top + 2, 2, h - 2, A.woodDark);
  // Log/plank seams.
  for (let yy = top + Math.round(h * 0.32); yy < baseY; yy += Math.max(5, Math.round(h * 0.24))) {
    fill(ctx, left + 2, yy, w - 4, 1, A.woodDark, 0.8);
    fill(ctx, left + 2, yy + 1, w - 4, 1, A.woodLight, 0.28);
  }
  // Snowy roof overhang.
  fill(ctx, left - 3, top - 2, w + 6, Math.round(h * 0.2) + 2, A.snowIce);
  fill(ctx, left - 4, top - 4, w + 8, 3, A.snowWhite);
  fill(ctx, left - 2, top + Math.round(h * 0.15), w + 4, 2, A.snowBlue);
  drawSnowClump(ctx, left + Math.round(w * 0.24), top - 1, 3, A.snowWhite, A.snowIce, A.snowBlue);
  drawSnowClump(ctx, left + Math.round(w * 0.72), top, 2, A.snowWhite, A.snowIce, A.snowBlue);
  // Chimney + smoke wisps.
  const chimX = left + w - Math.round(w * 0.22);
  fill(ctx, chimX, top - Math.round(h * 0.34), Math.max(4, Math.round(w * 0.12)), Math.round(h * 0.3), A.woodDark);
  fill(ctx, chimX + 1, top - Math.round(h * 0.34), Math.max(2, Math.round(w * 0.06)), Math.round(h * 0.3), A.woodMid);
  fill(ctx, chimX - 1, top - Math.round(h * 0.37), Math.max(6, Math.round(w * 0.16)), 2, A.snowIce);
  for (let i = 0; i < 4; i++) {
    const puff = 4 - i;
    fillEllipse(
      ctx,
      chimX + 3 + Math.round(Math.sin(i * 0.9 + seed) * 4),
      top - Math.round(h * 0.44) - i * 6,
      puff + 1,
      puff,
      i === 0 ? A.snowMid : A.snowBlue,
      0.34 - i * 0.06,
    );
  }

  // Warm amber window with frame, mullions and glow core.
  const winW = Math.max(6, Math.round(w * 0.24));
  const winH = Math.max(8, Math.round(h * 0.34));
  const winX = left + Math.round(w * 0.24);
  const winY = top + Math.round(h * 0.4);
  fill(ctx, winX - 2, winY - 2, winW + 4, winH + 4, A.woodDark);
  fill(ctx, winX, winY, winW, winH, A.amberHorizon);
  fill(ctx, winX + 1, winY + 1, winW - 2, winH - 2, P.cabinWindow);
  fill(ctx, winX + 1, winY + 1, winW - 2, Math.max(1, Math.round(winH * 0.35)), A.amberHot);
  fill(ctx, winX + 1, winY + 1, 2, 2, A.snowWhite);
  fill(ctx, winX + Math.floor(winW / 2), winY, 1, winH, A.woodDark);
  fill(ctx, winX, winY + Math.floor(winH / 2), winW, 1, A.woodDark);
  // Receipt-warm reflected light on ground/roof edge.
  fill(ctx, winX, baseY - 2, winW, 2, mix(P.cabinWindow, A.woodDark, 0.55), 0.6);
}

function drawUtilityPole(
  ctx: CanvasRenderingContext2D,
  x: number,
  groundY: number,
  height: number,
  thick: number,
): void {
  // Pole with side highlight and snow cap.
  fill(ctx, x, groundY - height, thick, height + 2, A.woodDark);
  fill(ctx, x + 1, groundY - height, Math.max(1, thick - 2), height + 2, A.woodMid);
  fill(ctx, x + 1, groundY - height, 1, height, A.woodLight);
  const armY = groundY - height + Math.round(height * 0.16);
  fill(ctx, x - Math.round(thick * 4), armY, thick * 9, Math.max(2, thick), A.woodDark);
  fill(ctx, x - Math.round(thick * 4) + 1, armY, thick * 9 - 2, 1, A.woodLight);
  // Insulators + snow.
  for (const off of [-thick * 3, thick * 3]) {
    const insW = Math.max(2, thick);
    fill(ctx, x + off, armY - 4, insW, 5, A.steelMid);
    fill(ctx, x + off, armY - 5, insW, 1, A.snowIce);
    fill(ctx, x + off + 1, armY - 3, Math.min(2, insW), 2, A.steelHi);
  }
  fill(ctx, x - Math.round(thick * 4), armY - 1, thick * 2, 2, A.snowIce);
  fill(ctx, x + Math.round(thick * 2), armY - 1, thick * 2, 2, A.snowBlue);
  // Lower crossbar.
  const arm2 = armY + Math.round(height * 0.14);
  fill(ctx, x - Math.round(thick * 2.5), arm2, thick * 6, Math.max(2, thick - 1), A.woodDark);
  fill(ctx, x - Math.round(thick * 2.5), arm2, thick * 6, 1, A.woodMid);
}

function drawWire(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  sag: number,
  wrapWidth: number,
  color: number,
): void {
  const steps = Math.max(1, Math.round(Math.abs(x1 - x0)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + (x1 - x0) * t;
    const y = y0 + (y1 - y0) * t + Math.sin(Math.PI * t) * sag;
    const wx = modulo(Math.round(x), wrapWidth);
    const wy = Math.round(y);
    fill(ctx, wx, wy, 2, 1, color, 0.95);
    fill(ctx, wx, wy + 1, 1, 1, mix(color, A.midnight, 0.35), 0.8);
  }
}

// ---------------------------------------------------------------------------
// Layer 1: sky
// ---------------------------------------------------------------------------

function buildSkyTexture(width: number, height: number, rng: RngState): Texture {
  const W = width * S;
  const H = height * S;
  const surface = createSurface(W, H);
  const ctx = surface.ctx;
  const image = ctx.createImageData(W, H);
  const data = image.data;

  const stops: ReadonlyArray<{ pos: number; color: number }> = [
    { pos: 0.0, color: A.midnight },
    { pos: 0.16, color: A.indigoDeep },
    { pos: 0.34, color: A.indigoMid },
    { pos: 0.5, color: mix(A.indigoMid, P.skyHorizon, 0.55) },
    { pos: 0.64, color: mix(P.skyHorizon, A.violetMid, 0.35) },
    { pos: 0.75, color: A.magentaDusk },
    { pos: 0.83, color: A.roseDusk },
    { pos: 0.89, color: mix(A.roseDusk, A.amberHorizon, 0.55) },
    { pos: 0.94, color: mix(A.indigoMid, P.skyHorizon, 0.55) },
    { pos: 1.0, color: A.midnight },
  ];

  const moonX = W * 0.79;
  const moonY = H * 0.175;
  const moonR = 11 * S;
  const moonHalo = moonR * 3.8;
  const bands = 8;

  for (let y = 0; y < H; y++) {
    const fy = H > 1 ? y / (H - 1) : 0;
    let seg = 0;
    while (seg < stops.length - 2 && fy > (stops[seg + 1]?.pos ?? 1)) seg += 1;
    const s0 = stops[seg] ?? { pos: 0, color: A.midnight };
    const s1 = stops[seg + 1] ?? s0;
    const span = s1.pos - s0.pos || 1;
    const t = Math.max(0, Math.min(1, (fy - s0.pos) / span));
    const dyMoon = y - moonY;
    for (let x = 0; x < W; x++) {
      // Coarser 2x2 stable dither bands (less high-frequency moire at 0.89 px/texel).
      const dither = bayer4(x >> 1, y >> 1);
      const level = Math.max(0, Math.min(1, Math.floor(t * bands + dither) / bands));
      let color = mix(s0.color, s1.color, level);

      // Faint northern nebula/aurora bands in the upper sky.
      const ax = x / W;
      const ay = y / H;
      const aurora =
        Math.sin(ax * 11 + ay * 6 + 0.6) * 0.5 +
        Math.sin(ax * 23 - ay * 9 + 1.8) * 0.3;
      if (aurora > 0.42 && ay < 0.62) {
        const k = (aurora - 0.42) * 0.35 * (1 - ay / 0.62);
        color = mix(color, A.violetLight, k);
      } else if (aurora < -0.5 && ay < 0.5) {
        color = mix(color, A.emeraldDark, (-aurora - 0.5) * 0.22);
      }

      // Moon halo + disc with banded shading.
      const dxMoon = x - moonX;
      if (dxMoon > -moonHalo && dxMoon < moonHalo && dyMoon > -moonHalo && dyMoon < moonHalo) {
        const dist = Math.sqrt(dxMoon * dxMoon + dyMoon * dyMoon);
        if (dist < moonHalo && dist > moonR * 0.98) {
          const falloff = Math.pow(1 - (dist - moonR) / (moonHalo - moonR), 2.4);
          const glow = Math.max(0, Math.min(0.82, falloff * 2.5));
          color = mix(color, A.snowBlue, glow);
        } else if (dist <= moonR) {
          const nx = dxMoon / moonR;
          const ny = dyMoon / moonR;
          const light = -nx * 0.55 - ny * 0.65;
          let mc: number = A.snowIce;
          if (light > 0.38) mc = A.snowWhite;
          else if (light < -0.15) mc = A.snowBlue;
          if (light < -0.52) mc = A.steelLight;
          // Craters + maria.
          const crater =
            Math.hypot(nx + 0.28, ny + 0.12) < 0.2 ||
            Math.hypot(nx - 0.22, ny - 0.3) < 0.15 ||
            Math.hypot(nx - 0.08, ny + 0.42) < 0.12 ||
            Math.hypot(nx + 0.45, ny - 0.35) < 0.1;
          if (crater) mc = mix(mc, A.snowMid, 0.55);
          if (dist > moonR - 2 && dither < 0.5) mc = mix(mc, P.skyHorizon, 0.35);
          // Subtle dither on terminator.
          if (Math.abs(light + 0.15) < 0.12 && dither < 0.5) mc = mix(mc, A.snowMid, 0.4);
          color = mc;
        }
      }

      const idx = (y * W + x) * 4;
      data[idx] = (color >> 16) & 0xff;
      data[idx + 1] = (color >> 8) & 0xff;
      data[idx + 2] = color & 0xff;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);

  // Chunky polygon star field (no single-pixel dots; fewer, larger shapes).
  const starColors = [A.snowWhite, A.snowIce, A.snowBlue, A.cyanLight, A.amberSoft] as const;
  const attempts = Math.round((W * H) / 13500);
  for (let i = 0; i < attempts; i++) {
    const sx = nextInt(rng, 6, W - 7);
    const sy = nextInt(rng, 6, Math.round(H * 0.68));
    const mdx = sx - moonX;
    const mdy = sy - moonY;
    if (mdx * mdx + mdy * mdy < moonHalo * moonHalo * 0.4) continue;
    const roll = nextFloat(rng);
    const color = starColors[nextInt(rng, 0, starColors.length - 1)] ?? A.snowIce;
    if (roll > 0.82) {
      // Bright chunky cross star: 2px-thick arms + diamond core.
      fill(ctx, sx - 4, sy - 1, 9, 2, color, 0.85);
      fill(ctx, sx - 1, sy - 4, 2, 9, color, 0.85);
      drawSnowClump(ctx, sx, sy, 2, A.snowWhite, color, color);
      fill(ctx, sx - 1, sy - 1, 2, 2, A.snowWhite);
      fill(ctx, sx - 5, sy - 1, 2, 2, color, 0.7);
      fill(ctx, sx + 4, sy - 1, 2, 2, color, 0.7);
      fill(ctx, sx - 1, sy - 5, 2, 2, color, 0.7);
      fill(ctx, sx - 1, sy + 4, 2, 2, color, 0.7);
    } else if (roll > 0.42) {
      // Small diamond / square cluster (5-7 texels across).
      drawSnowClump(ctx, sx, sy, 2, A.snowWhite, color, mix(color, A.indigoMid, 0.45));
      fill(ctx, sx - 1, sy - 1, 2, 2, A.snowWhite, 0.9);
    } else {
      // Chunky 3x3 block with bright 2x2 core (not 1px).
      fill(ctx, sx - 1, sy - 1, 3, 3, color, 0.9);
      fill(ctx, sx - 1, sy - 1, 2, 2, A.snowWhite, 0.95);
    }
  }

  // Layered translucent polygon cloud bands near the horizon (no pixel dither).
  for (let i = 0; i < 8; i++) {
    const cy = Math.round(H * (0.67 + i * 0.026));
    const cx = nextInt(rng, 40, W - 40);
    const cw = nextInt(rng, 120, 260);
    const ch = nextInt(rng, 8, 18);
    const tone = i % 3 === 0 ? A.roseDusk : i % 3 === 1 ? A.violetLight : A.amberHorizon;
    fillEllipse(ctx, cx, cy, cw, ch, tone, 0.05);
    fillEllipse(ctx, cx + 30, cy + 3, Math.round(cw * 0.7), Math.round(ch * 0.6), tone, 0.055);
    fillEllipse(ctx, cx - 40, cy + 2, Math.round(cw * 0.5), Math.round(ch * 0.55), tone, 0.05);
  }

  return surfaceToTexture(surface, 'parallax-sky');
}

// ---------------------------------------------------------------------------
// Layer 2: far mountain ridges
// ---------------------------------------------------------------------------

function buildRidgesFarTexture(width: number, height: number): Texture {
  const W = width * S;
  const H = height * S;
  const surface = createSurface(W, H);
  const ctx = surface.ctx;
  const base = H;

  const drawRidge = (
    baseY: number,
    amp1: number,
    f1: number,
    ph1: number,
    amp2: number,
    f2: number,
    ph2: number,
    bodyTop: number,
    bodyBottom: number,
    rimLight: number,
    rimMid: number,
    rimShadow: number,
    seed: number,
  ): void => {
    for (let x = 0; x < W; x++) {
      const a = (x / W) * TAU;
      const yRaw =
        baseY +
        Math.sin(a * f1 + ph1) * amp1 +
        Math.sin(a * f2 + ph2) * amp2 +
        Math.sin(a * (f1 * 2 + 1) + ph2 * 1.7) * amp2 * 0.35;
      const y = Math.max(0, Math.min(H - 1, Math.round(yRaw)));
      const h = base - y;
      // Body with subtle vertical shade (banded fill for speed).
      fill(ctx, x, y, 1, h, bodyTop);
      const deepStart = y + Math.round(h * 0.45);
      fill(ctx, x, deepStart, 1, base - deepStart, bodyBottom);
      // Smooth polygon snow rim with layered bands (no per-pixel noise).
      const rim = Math.max(4, Math.round(6 + Math.sin(x * 0.055 + seed) * 2.2 + Math.sin(x * 0.16 + seed * 2) * 1.1));
      fill(ctx, x, y, 1, rim, rimLight);
      fill(ctx, x, y, 1, 1, A.snowWhite);
      fill(ctx, x, y + rim - 2, 1, 2, rimMid);
      fill(ctx, x, y + rim, 1, 2, rimShadow);
      // Slanted rock facet bands (crisp polygon strips, deterministic not random).
      const facet = (x + seed * 37) % 113;
      if (facet < 7) {
        fill(ctx, x, y + rim + 2, 1, Math.min(h - rim - 4, 26 + facet * 3), mix(bodyBottom, A.midnight, 0.3));
      }
    }
    // Sparse polygon snow patches sitting on the ridge crest.
    const step = Math.round(W / 7);
    for (let mx = 14 + (seed * 53) % step; mx < W - 14; mx += step) {
      const a2 = (mx / W) * TAU;
      const yr =
        baseY +
        Math.sin(a2 * f1 + ph1) * amp1 +
        Math.sin(a2 * f2 + ph2) * amp2 +
        Math.sin(a2 * (f1 * 2 + 1) + ph2 * 1.7) * amp2 * 0.35;
      drawSnowClump(ctx, mx, Math.round(yr) + 2, 2 + (seed & 1), A.snowWhite, rimMid, rimShadow);
    }
  };

  // Far ridge (lighter, atmospheric).
  drawRidge(
    Math.round(H * 0.67),
    34,
    2,
    0.6,
    12,
    5,
    1.7,
    mix(P.skyHorizon, A.indigoMid, 0.42),
    mix(P.skyHorizon, A.indigoDeep, 0.55),
    A.snowBlue,
    A.snowMid,
    mix(A.snowMid, P.skyHorizon, 0.35),
    1,
  );
  // Nearer ridge (darker, sharper).
  drawRidge(
    Math.round(H * 0.77),
    28,
    3,
    2.4,
    10,
    7,
    0.4,
    mix(A.indigoMid, P.pineDark, 0.35),
    mix(A.indigoDeep, P.pineDark, 0.55),
    A.snowIce,
    A.snowBlue,
    A.snowMid,
    2,
  );
  // Low fog haze between ridges: layered translucent polygon banks, each kept
  // inside the tile width so the layer tiles seamlessly (no 1-texel dither).
  const fogCy = Math.round(H * 0.75);
  const fogRy = Math.round(H * 0.045);
  const fogBanks: ReadonlyArray<readonly [number, number]> = [
    [0.2, 0.17],
    [0.52, 0.17],
    [0.82, 0.17],
  ];
  for (let i = 0; i < fogBanks.length; i++) {
    const bank = fogBanks[i];
    if (!bank) continue;
    const cx = Math.round(W * bank[0]);
    const rx = Math.round(W * bank[1]);
    fillEllipse(ctx, cx, fogCy, rx, fogRy, A.violetLight, 0.05);
    fillEllipse(
      ctx,
      cx - Math.round(rx * 0.2),
      fogCy + Math.round(fogRy * 0.45),
      Math.round(rx * 0.7),
      Math.max(2, Math.round(fogRy * 0.7)),
      A.violetLight,
      0.055,
    );
    fillEllipse(
      ctx,
      cx + Math.round(rx * 0.25),
      fogCy - Math.round(fogRy * 0.3),
      Math.round(rx * 0.55),
      Math.max(2, Math.round(fogRy * 0.6)),
      A.violetLight,
      0.05,
    );
  }

  return surfaceToTexture(surface, 'parallax-ridges-far');
}

// ---------------------------------------------------------------------------
// Layer 3: far pines + glowing cabins
// ---------------------------------------------------------------------------

function buildPinesFarTexture(width: number, height: number, rng: RngState): Texture {
  const W = width * S;
  const H = height * S;
  const surface = createSurface(W, H);
  const ctx = surface.ctx;
  const groundY = Math.round(H * 0.79);

  drawGround(
    ctx,
    W,
    H,
    groundY,
    mix(P.skyHorizon, P.pineDark, 0.55),
    mix(A.indigoDeep, P.pineDark, 0.6),
    mix(A.snowBlue, P.skyHorizon, 0.2),
    mix(A.snowMid, P.skyHorizon, 0.25),
    mix(A.snowMid, A.indigoMid, 0.5),
    4,
    3,
    3,
  );

  const pal: PinePalette = {
    trunk: mix(A.woodMid, P.pineDark, 0.35),
    trunkLight: mix(A.woodLight, A.indigoMid, 0.4),
    dark: mix(P.skyHorizon, P.pineDark, 0.6),
    mid: mix(P.pineMid, A.indigoMid, 0.35),
    light: mix(P.pineLight, A.violetLight, 0.15),
    snowLight: mix(A.snowIce, P.skyHorizon, 0.14),
    snowMid: mix(A.snowBlue, P.skyHorizon, 0.2),
    snowShadow: mix(A.snowMid, A.indigoMid, 0.35),
  };

  // Far pine silhouettes with spacing.
  let x = 6 * S;
  while (x < W - 6 * S) {
    const spacing = nextInt(rng, 16, 31) * S;
    if (nextFloat(rng) > 0.16) {
      const heightPx = nextInt(rng, 22, 44) * S;
      const baseY = groundY + nextInt(rng, 4, 12);
      drawPine(ctx, x, baseY, heightPx, pal, x);
    }
    x += Math.max(12, spacing);
  }

  // Cabins batched to the right of the beam corridor (warm amber windows).
  drawCabin(ctx, W * 0.26, groundY + 10, 20, 11, 5);
  drawCabin(ctx, W * 0.68, groundY + 8, 15, 9, 9);
  drawCabin(ctx, W * 0.87, groundY + 12, 12, 8, 13);

  // A couple of closer pines over the cabin bases for depth.
  drawPine(ctx, Math.round(W * 0.36), groundY + 16, 28 * S, pal, 31);
  drawPine(ctx, Math.round(W * 0.78), groundY + 16, 32 * S, pal, 37);
  drawPine(ctx, Math.round(W * 0.51), groundY + 14, 24 * S, pal, 41);

  // Atmospheric haze over the far ground line: layered translucent polygon
  // banks kept inside the tile width (seamless, no 1-texel dither/dots).
  const hazeRy = Math.round(H * 0.045);
  const hazeBanks: ReadonlyArray<readonly [number, number]> = [
    [0.18, 0.16],
    [0.5, 0.18],
    [0.82, 0.16],
  ];
  for (let i = 0; i < hazeBanks.length; i++) {
    const bank = hazeBanks[i];
    if (!bank) continue;
    const cx = Math.round(W * bank[0]);
    const rx = Math.round(W * bank[1]);
    fillEllipse(ctx, cx, groundY + 2, rx, hazeRy, A.roseDusk, 0.055);
    fillEllipse(
      ctx,
      cx - Math.round(rx * 0.18),
      groundY,
      Math.round(rx * 0.68),
      Math.max(2, Math.round(hazeRy * 0.72)),
      A.roseDusk,
      0.05,
    );
    fillEllipse(
      ctx,
      cx + Math.round(rx * 0.22),
      groundY + 4,
      Math.round(rx * 0.5),
      Math.max(2, Math.round(hazeRy * 0.55)),
      A.amberHorizon,
      0.04,
    );
  }

  return surfaceToTexture(surface, 'parallax-pines-far');
}

// ---------------------------------------------------------------------------
// Layer 4: mid forest + utility poles & wires
// ---------------------------------------------------------------------------

function buildForestMidTexture(width: number, height: number, rng: RngState): Texture {
  const W = width * S;
  const H = height * S;
  const surface = createSurface(W, H);
  const ctx = surface.ctx;
  const groundY = Math.round(H * 0.875);

  const backPal: PinePalette = {
    trunk: A.woodDark,
    trunkLight: A.woodMid,
    dark: mix(P.pineDark, A.indigoDeep, 0.3),
    mid: mix(P.pineDark, P.pineMid, 0.55),
    light: mix(P.pineLight, A.violetLight, 0.12),
    snowLight: A.snowIce,
    snowMid: A.snowBlue,
    snowShadow: A.snowMid,
  };
  const frontPal: PinePalette = {
    trunk: A.woodDark,
    trunkLight: A.woodMid,
    dark: mix(P.pineDark, A.midnight, 0.28),
    mid: P.pineDark,
    light: mix(P.pineMid, P.pineLight, 0.5),
    snowLight: A.snowIce,
    snowMid: A.snowBlue,
    snowShadow: A.snowMid,
  };

  // Back pines row.
  let x = 12 * S;
  while (x < W - 12 * S) {
    const spacing = nextInt(rng, 25, 44) * S;
    if (nextFloat(rng) > 0.14) {
      const hPx = nextInt(rng, 32, 62) * S;
      const baseY = groundY + nextInt(rng, 2, 10);
      drawPine(ctx, x, baseY, hPx, backPal, x + 3);
    }
    x += Math.max(20 * S, spacing);
  }

  drawGround(
    ctx,
    W,
    H,
    groundY,
    mix(P.pineDark, A.indigoDeep, 0.35),
    mix(P.pineDark, A.midnight, 0.45),
    A.snowBlue,
    A.snowMid,
    mix(A.snowMid, A.indigoMid, 0.4),
    5,
    4,
    5,
  );

  // Utility poles + sagging wire bundles (wrapped seamlessly across width).
  const poleH = Math.round(H * 0.26);
  const poleCount = 4;
  const wireColor = mix(A.midnight, A.indigoDeep, 0.5);
  const poleX: number[] = [];
  for (let i = 0; i < poleCount; i++) {
    const pxp = Math.round(((i + 0.42) / poleCount) * W);
    poleX.push(pxp);
    drawUtilityPole(ctx, pxp, groundY + 6, poleH + ((i * 13) % 14), 4);
  }
  // Wires between consecutive poles (wrap from last to first+width).
  const wires = [
    { dy: -poleH * 0.83, sag: 24, dx: -30 },
    { dy: -poleH * 0.82, sag: 28, dx: 30 },
    { dy: -poleH * 0.7, sag: 34, dx: -12 },
    { dy: -poleH * 0.68, sag: 30, dx: 18 },
  ];
  for (let i = 0; i < poleCount; i++) {
    const x0 = poleX[i] ?? 0;
    const x1 = (poleX[(i + 1) % poleCount] ?? 0) + (i === poleCount - 1 ? W : 0);
    for (const wire of wires) {
      const baseX0 = x0 + wire.dx;
      const baseX1 = x1 + wire.dx;
      const baseY0 = groundY + 6 + wire.dy + ((i * 13) % 14);
      const baseY1 = groundY + 6 + wire.dy + (((i + 1) % poleCount) * 13) % 14;
      drawWire(ctx, baseX0, baseY0, baseX1, baseY1, wire.sag, W, wireColor);
    }
  }

  // Small mid-ground relay shed with warm light strip.
  const shedW = 34 * S;
  const shedH = 17 * S;
  const shedX = Math.round(W * 0.62);
  const shedY = groundY - shedH + 20;
  fill(ctx, shedX, shedY, shedW, shedH, A.woodDark);
  fill(ctx, shedX + 3, shedY + 3, shedW - 6, shedH - 3, A.woodMid);
  fill(ctx, shedX + 3, shedY + 3, shedW - 6, 2, A.woodLight);
  fill(ctx, shedX - 4, shedY - 2, shedW + 8, 6, A.snowIce);
  fill(ctx, shedX - 5, shedY - 4, shedW + 10, 3, A.snowWhite);
  fill(ctx, shedX + 6, shedY + 8, 8, 6, P.cabinWindow);
  fill(ctx, shedX + 7, shedY + 9, 4, 3, A.amberHot);
  fill(ctx, shedX + shedW - 16, shedY + 7, 9, 9, A.steelDark);
  fill(ctx, shedX + shedW - 15, shedY + 8, 7, 7, A.steelMid);
  fill(ctx, shedX + shedW - 13, shedY + 10, 3, 3, A.steelLight);
  // Chunky polygon snow patches along the shed base (no 1-texel specks).
  for (let i = 0; i < 5; i++) {
    const patchW = 7 + (i % 3) * 2;
    const px0 = shedX + 6 + Math.round(((shedW - 16 - patchW) * i) / 4);
    const py0 = shedY + shedH - 5 - (i % 2) * 3;
    fill(ctx, px0, py0, patchW, 2, A.snowBlue, 0.55);
    fill(ctx, px0 + 1, py0 - 1, patchW - 2, 2, A.snowIce, 0.4);
  }

  // Front pines overlapping poles/ground.
  const frontXs = [0.14, 0.5, 0.83];
  for (let i = 0; i < frontXs.length; i++) {
    const fx = Math.round(W * (frontXs[i] ?? 0));
    const hPx = (40 + i * 9) * S;
    drawPine(ctx, fx, groundY + 22 + i * 3, hPx, frontPal, 70 + i * 11);
  }

  return surfaceToTexture(surface, 'parallax-forest-mid');
}

// ---------------------------------------------------------------------------
// Layer 5: near framing pines/structures + emerald saucer beam
// ---------------------------------------------------------------------------

function drawSaucer(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  // Detailed hull plating.
  fill(ctx, cx - 52, cy - 4, 104, 10, A.steelOutline);
  fill(ctx, cx - 50, cy - 2, 100, 6, A.steelMid);
  fill(ctx, cx - 44, cy - 8, 88, 6, P.saucerSteel);
  fill(ctx, cx - 36, cy - 11, 72, 4, A.steelLight);
  fill(ctx, cx - 26, cy - 13, 48, 2, A.steelHi);
  fill(ctx, cx - 18, cy + 4, 36, 5, A.steelDark);
  fill(ctx, cx - 12, cy + 8, 24, 3, A.steelMid);
  fill(ctx, cx - 8, cy + 6, 16, 3, P.saucerDark);
  // Rim highlights / panel seams.
  fill(ctx, cx - 44, cy - 4, 88, 1, A.steelHi, 0.85);
  for (let i = -4; i <= 4; i++) {
    if (i === 0) continue;
    fill(ctx, cx + i * 11, cy - 6, 1, 9, A.steelDark, 0.55);
  }
  // Dome.
  fill(ctx, cx - 22, cy - 22, 44, 11, A.steelOutline);
  fill(ctx, cx - 20, cy - 21, 40, 9, P.saucerSteel);
  fill(ctx, cx - 16, cy - 22, 20, 4, A.steelLight);
  fill(ctx, cx - 10, cy - 23, 10, 2, A.snowIce);
  fill(ctx, cx + 4, cy - 19, 12, 4, A.steelMid);
  fill(ctx, cx + 10, cy - 18, 4, 2, A.steelHi);
  // Dome camera eye.
  fill(ctx, cx - 4, cy - 16, 8, 5, A.steelOutline);
  fill(ctx, cx - 3, cy - 15, 6, 3, P.beamEmerald);
  fill(ctx, cx - 1, cy - 15, 2, 2, A.snowWhite);
  // Antenna + lights.
  fill(ctx, cx + 20, cy - 27, 2, 8, A.steelLight);
  fill(ctx, cx + 19, cy - 29, 4, 3, P.beamEmerald);
  fill(ctx, cx + 20, cy - 29, 2, 2, A.snowWhite);
  for (const lx of [-44, -30, 30, 44]) {
    fill(ctx, cx + lx - 2, cy - 1, 4, 3, P.beamEmerald);
    fill(ctx, cx + lx - 1, cy - 1, 2, 2, A.emeraldBright);
  }
  // Cool rim light on hull top-left + underside emerald emitter.
  fill(ctx, cx - 48, cy - 7, 14, 2, A.steelHi, 0.75);
  fill(ctx, cx - 10, cy + 11, 20, 4, A.steelOutline);
  fill(ctx, cx - 6, cy + 12, 12, 3, P.beamEmerald);
  fill(ctx, cx - 2, cy + 12, 4, 2, A.snowWhite);
}

function drawEmeraldBeam(
  ctx: CanvasRenderingContext2D,
  cx: number,
  topY: number,
  bottomY: number,
  topHalf: number,
  bottomHalf: number,
): void {
  const rows = bottomY - topY;
  if (rows <= 0) return;
  // Translucent polygon cone (single banded fills per row, zero per-pixel noise).
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const y = topY + i;
    const half = Math.round(topHalf + (bottomHalf - topHalf) * Math.pow(t, 1.15));
    const left = cx - half;
    const width = half * 2 + 1;
    fill(ctx, left, y, width, 1, P.beamEmerald, 0.09 + 0.08 * (1 - t));
    const innerHalf = Math.round(half * 0.55);
    fill(ctx, cx - innerHalf, y, innerHalf * 2 + 1, 1, P.beamEmerald, 0.06 + 0.1 * (1 - t));
    const coreHalf = Math.max(2, Math.round(half * 0.18));
    fill(ctx, cx - coreHalf, y, coreHalf * 2 + 1, 1, A.emeraldBright, 0.12 * (1 - t) + 0.05);
    // Bright polygon edges.
    fill(ctx, left, y, 2, 1, P.beamEmerald, 0.55);
    fill(ctx, cx + half - 1, y, 2, 1, P.beamEmerald, 0.55);
  }
  // Sparse chunky diamond motes drifting in the beam.
  const motes = 12;
  for (let m = 0; m < motes; m++) {
    const t = (m + 0.5) / motes;
    const y = Math.round(topY + rows * (1 - Math.pow(1 - t, 1.35) * 0.92 - 0.04));
    const half = topHalf + (bottomHalf - topHalf) * Math.pow((y - topY) / Math.max(1, rows), 1.15);
    const spread = Math.sin(m * 2.3 + 0.7) * half * 0.55;
    const mx = Math.round(cx + spread);
    const size = 2 + (m % 3);
    drawSnowClump(ctx, mx, y, size, A.snowWhite, A.emeraldBright, P.beamEmerald);
  }
}

function buildPinesNearTexture(width: number, height: number): Texture {
  const W = width * S;
  const H = height * S;
  const surface = createSurface(W, H);
  const ctx = surface.ctx;

  // Beam corridor (keep center open).
  const saucerX = Math.round(W * 0.25);
  const saucerY = Math.round(H * 0.25);
  const groundY = Math.round(H * 0.935);
  const beamBottom = Math.round(H * 0.86);
  drawEmeraldBeam(ctx, saucerX, saucerY + 12, beamBottom, 12, 64);

  // Landing glow: layered translucent polygon ellipses (no dither noise).
  fillEllipse(ctx, saucerX, beamBottom, 90, 15, P.beamEmerald, 0.10);
  fillEllipse(ctx, saucerX, beamBottom, 68, 11, P.beamEmerald, 0.14);
  fillEllipse(ctx, saucerX, beamBottom, 46, 8, A.emeraldBright, 0.16);
  fillEllipse(ctx, saucerX, beamBottom, 24, 4, A.emeraldBright, 0.22);

  drawSaucer(ctx, saucerX, saucerY);

  // Near ground silhouette.
  drawGround(
    ctx,
    W,
    H,
    groundY,
    mix(P.pineDark, A.midnight, 0.35),
    mix(P.pineDark, A.midnight, 0.55),
    A.snowIce,
    A.snowBlue,
    A.snowMid,
    5,
    2,
    8,
  );

  // Snow drift mound under the landing glow (polygon ellipses).
  fillEllipse(ctx, saucerX, beamBottom + 8, 34, 5, A.snowIce, 0.75);
  fillEllipse(ctx, saucerX, beamBottom + 6, 21, 3, A.snowWhite, 0.85);

  const nearPal: PinePalette = {
    trunk: A.woodDark,
    trunkLight: A.woodMid,
    dark: mix(P.pineDark, A.midnight, 0.45),
    mid: mix(P.pineDark, P.pineMid, 0.25),
    light: mix(P.pineMid, P.pineLight, 0.45),
    snowLight: A.snowIce,
    snowMid: A.snowBlue,
    snowShadow: A.snowMid,
  };
  // Tall framing pines (clear of tile seam).
  drawPine(ctx, Math.round(W * 0.1), groundY + 24, Math.round(H * 0.44), nearPal, 101);
  drawPine(ctx, Math.round(W * 0.86), groundY + 28, Math.round(H * 0.5), nearPal, 103);
  drawPine(ctx, Math.round(W * 0.72), groundY + 20, Math.round(H * 0.3), nearPal, 107);

  // Near snow-laden shed with warm window at right edge.
  const shedW = 34 * S;
  const shedH = 16 * S;
  const shedLeft = W - 48 * S - shedW;
  const shedTop = groundY - shedH + 16;
  fill(ctx, shedLeft, shedTop, shedW, shedH, A.woodDark);
  fill(ctx, shedLeft + 3, shedTop + 3, shedW - 6, shedH - 3, A.woodMid);
  fill(ctx, shedLeft + 3, shedTop + 3, shedW - 6, 2, A.woodLight);
  // Snowy roof with overhang & dithering.
  fill(ctx, shedLeft - 5, shedTop - 4, shedW + 10, 8, A.snowIce);
  fill(ctx, shedLeft - 6, shedTop - 7, shedW + 12, 4, A.snowWhite);
  fill(ctx, shedLeft - 3, shedTop + 2, shedW + 6, 3, A.snowBlue);
  drawSnowClump(ctx, shedLeft + 24, shedTop - 6, 4, A.snowWhite, A.snowIce, A.snowBlue);
  drawSnowClump(ctx, shedLeft + 68, shedTop - 5, 3, A.snowWhite, A.snowIce, A.snowBlue);
  drawSnowClump(ctx, shedLeft + 102, shedTop - 4, 3, A.snowIce, A.snowBlue, A.snowMid);
  // Door + glowing window + icicles.
  fill(ctx, shedLeft + 7, shedTop + 12, 15, shedH - 12, A.woodDark);
  fill(ctx, shedLeft + 8, shedTop + 13, 13, shedH - 13, A.woodMid);
  fill(ctx, shedLeft + 9, shedTop + 14, 2, shedH - 14, A.woodLight);
  fill(ctx, shedLeft + 55, shedTop + 16, 18, 14, A.steelOutline);
  fill(ctx, shedLeft + 56, shedTop + 17, 16, 12, A.amberHorizon);
  fill(ctx, shedLeft + 57, shedTop + 18, 14, 8, P.cabinWindow);
  fill(ctx, shedLeft + 58, shedTop + 19, 6, 4, A.amberHot);
  fill(ctx, shedLeft + 58, shedTop + 19, 2, 2, A.snowWhite);
  fill(ctx, shedLeft + 63, shedTop + 17, 1, 12, A.woodDark);
  fill(ctx, shedLeft + 56, shedTop + 23, 16, 1, A.woodDark);
  for (let i = 0; i < 6; i++) {
    const ix = shedLeft - 4 + i * 17;
    const len = 6 + ((i * 5) % 7);
    fill(ctx, ix, shedTop + 1, 3, len, A.snowIce);
    fill(ctx, ix, shedTop + 1, 3, 1, A.snowWhite);
    fill(ctx, ix, shedTop + len, 3, 1, A.snowBlue);
  }

  return surfaceToTexture(surface, 'parallax-pines-near');
}

// ---------------------------------------------------------------------------
// Layer 6: foreground snow (API preserved; disabled by default)
// ---------------------------------------------------------------------------

function buildSnowTile(
  width: number,
  height: number,
  count: number,
  rng: RngState,
  bigFlakes: boolean,
): Texture {
  const W = width * S;
  const H = height * S;
  const surface = createSurface(W, H);
  const ctx = surface.ctx;
  // Polygon flakes / petal clusters (chunky diamonds, never tiny dots).
  for (let i = 0; i < count; i++) {
    const x = nextInt(rng, 8, W - 8);
    const y = nextInt(rng, 8, H - 8);
    const big = bigFlakes && nextFloat(rng) > 0.45;
    const size = big ? 4 : 2;
    drawSnowClump(ctx, x, y, size, A.snowWhite, A.snowIce, A.snowBlue);
    if (nextFloat(rng) > 0.72) {
      drawSnowClump(ctx, x + size + 3, y + 2, Math.max(2, size - 1), A.snowIce, A.snowBlue, A.snowMid);
    }
  }
  return surfaceToTexture(surface, bigFlakes ? 'parallax-snow-near' : 'parallax-snow-far');
}

// ---------------------------------------------------------------------------
// Public factory
// ---------------------------------------------------------------------------

interface ScrollLayer {
  readonly sprite: TilingSprite;
  readonly tileWidth: number;
  readonly factor: number;
  readonly drift: number;
}

interface SnowLayer {
  readonly sprite: TilingSprite;
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly factor: number;
  readonly wind: number;
  readonly fall: number;
}

export function createParallax(options: ParallaxOptions = {}): ParallaxApi {
  TextureStyle.defaultOptions.scaleMode = 'nearest';

  const width = options.width ?? 480;
  const height = options.height ?? 270;
  const rng = createRng(options.seed ?? 0x2026_1201);
  const driftSpeed = options.autoDriftSpeed ?? 0;
  const snowIntensity = Math.max(0, options.snowIntensity ?? 0);

  const ownedTextures: Texture[] = [];
  const makeLayerContainer = (): Container => new Container();

  const sky = makeLayerContainer();
  const ridgesFar = makeLayerContainer();
  const pinesFar = makeLayerContainer();
  const forestMid = makeLayerContainer();
  const pinesNear = makeLayerContainer();
  const foregroundSnow = makeLayerContainer();
  foregroundSnow.visible = snowIntensity > 0;

  // Layer 1: static sky splash.
  const skyTexture = buildSkyTexture(width, height, rng);
  ownedTextures.push(skyTexture);
  sky.addChild(new Sprite({ texture: skyTexture, x: 0, y: 0, roundPixels: true }));

  // Layers 2-5: horizontally tileable silhouette layers (logical 480 wide).
  const ridgesTex = buildRidgesFarTexture(width, height);
  ownedTextures.push(ridgesTex);
  const ridgesSprite = new TilingSprite({ texture: ridgesTex, width, height, roundPixels: true });
  ridgesFar.addChild(ridgesSprite);

  const pinesFarTex = buildPinesFarTexture(width, height, rng);
  ownedTextures.push(pinesFarTex);
  const pinesFarSprite = new TilingSprite({ texture: pinesFarTex, width, height, roundPixels: true });
  pinesFar.addChild(pinesFarSprite);

  const forestMidTex = buildForestMidTexture(width, height, rng);
  ownedTextures.push(forestMidTex);
  const forestMidSprite = new TilingSprite({ texture: forestMidTex, width, height, roundPixels: true });
  forestMid.addChild(forestMidSprite);

  const pinesNearTex = buildPinesNearTexture(width, height);
  ownedTextures.push(pinesNearTex);
  const pinesNearSprite = new TilingSprite({ texture: pinesNearTex, width, height, roundPixels: true });
  pinesNear.addChild(pinesNearSprite);

  const scrollLayers: ScrollLayer[] = [
    { sprite: ridgesSprite, tileWidth: width, factor: 0.05, drift: 0 },
    { sprite: pinesFarSprite, tileWidth: width, factor: 0.12, drift: 0 },
    { sprite: forestMidSprite, tileWidth: width, factor: 0.25, drift: 0 },
    { sprite: pinesNearSprite, tileWidth: width, factor: 0.45, drift: 0 },
  ];

  // Layer 6: foreground snow (only built when explicitly enabled; main passes 0).
  const snowLayers: SnowLayer[] = [];
  if (snowIntensity > 0) {
    const farSnowTex = buildSnowTile(240, 180, Math.round(52 * snowIntensity), rng, false);
    ownedTextures.push(farSnowTex);
    const farSnowSprite = new TilingSprite({ texture: farSnowTex, width, height, roundPixels: true });
    foregroundSnow.addChild(farSnowSprite);
    snowLayers.push({
      sprite: farSnowSprite,
      tileWidth: 240,
      tileHeight: 180,
      factor: 0.72,
      wind: 7 * driftSpeed,
      fall: 15,
    });

    const nearSnowTex = buildSnowTile(192, 144, Math.round(40 * snowIntensity), rng, true);
    ownedTextures.push(nearSnowTex);
    const nearSnowSprite = new TilingSprite({ texture: nearSnowTex, width, height, roundPixels: true });
    foregroundSnow.addChild(nearSnowSprite);
    snowLayers.push({
      sprite: nearSnowSprite,
      tileWidth: 192,
      tileHeight: 144,
      factor: 1.12,
      wind: 13 * driftSpeed,
      fall: 27,
    });
  }

  const root = new Container();
  root.addChild(sky, ridgesFar, pinesFar, forestMid, pinesNear);

  const layers: Readonly<Record<ParallaxLayerName, Container>> = {
    sky,
    ridgesFar,
    pinesFar,
    forestMid,
    pinesNear,
    foregroundSnow,
  };

  let elapsed = 0;
  let destroyed = false;

  return {
    root,
    foreground: foregroundSnow,
    layers,
    layerOrder: PARALLAX_LAYER_ORDER,

    update(dt: number, cameraX = 0): void {
      if (destroyed) return;
      if (!Number.isFinite(dt) || dt <= 0) return;
      const step = dt > 0.05 ? 0.05 : dt;
      elapsed += step;
      const cam = Number.isFinite(cameraX) ? cameraX : 0;

      // Layers scroll ONLY from the supplied camera/player offset (static when idle);
      // tilePosition is quantized to whole art texels to avoid subpixel crawling.
      for (let i = 0; i < scrollLayers.length; i++) {
        const layer = scrollLayers[i];
        if (!layer) continue;
        const offset = modulo(cam * layer.factor, layer.tileWidth);
        layer.sprite.tilePosition.x = quantize(offset);
      }

      for (let i = 0; i < snowLayers.length; i++) {
        const snow = snowLayers[i];
        if (!snow) continue;
        const x = modulo(cam * snow.factor + elapsed * snow.wind, snow.tileWidth);
        const y = modulo(-elapsed * snow.fall, snow.tileHeight);
        snow.sprite.tilePosition.x = quantize(x);
        snow.sprite.tilePosition.y = quantize(y);
      }
    },

    setSnowEnabled(enabled: boolean): void {
      foregroundSnow.visible = enabled;
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      root.destroy({ children: true });
      foregroundSnow.destroy({ children: true });
      for (let i = 0; i < ownedTextures.length; i++) {
        const texture = ownedTextures[i];
        if (texture) texture.destroy(true);
      }
      ownedTextures.length = 0;
    },
  };
}
