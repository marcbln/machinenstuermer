/**
 * Procedural 6-layer winter-2026 twilight parallax + foreground pixel snow.
 *
 * Layers (back -> front):
 *   1. sky          - dithered indigo->horizon gradient, moon halo, stars
 *   2. ridgesFar    - distant snow-rimmed ridges
 *   3. pinesFar     - far frosted pines + warm amber cabin windows
 *   4. forestMid    - mid forest silhouettes + utility poles & sagging wires
 *   5. pinesNear    - near pines/structures + emerald saucer beam accent
 *   6. foregroundSnow - two drifting pixel-snow sheets (TilingSprites)
 *
 * `root` contains layers 1-5 (add it below the world tilemap layer).
 * `foreground` is layer 6 (add it after the bullet layer, in foregroundParallax).
 * All offsets scroll modulo their tile widths; update() is allocation-free.
 */

import { CanvasSource, Container, Sprite, Texture, TextureStyle, TilingSprite } from 'pixi.js';
import { VIEW_H, VIEW_W, WINTER_2026_PALETTE } from '../core/constants';
import { createRng, nextFloat, nextInt } from '../core/rng';
import type { RngState } from '../core/rng';

const P = WINTER_2026_PALETTE;
const WHITE = 0xffffff;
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
  /** Foreground snow density multiplier; 0 disables both snow sheets. */
  snowIntensity?: number;
}

export interface ParallaxApi {
  /** Layers 1-5 (sky through near pines), for the background stack. */
  readonly root: Container;
  /** Layer 6 (foreground drifting snow), for the foreground parallax stack. */
  readonly foreground: Container;
  readonly layers: Readonly<Record<ParallaxLayerName, Container>>;
  readonly layerOrder: readonly ParallaxLayerName[];
  /** Advance drift/snow scroll. `cameraX` is the world camera position in px. */
  update(dt: number, cameraX?: number): void;
  setSnowEnabled(enabled: boolean): void;
  destroy(): void;
}

// ---------------------------------------------------------------------------
// Pixel canvas + color helpers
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

function toCss(color: number): string {
  return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`;
}

function fill(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: number): void {
  if (w <= 0 || h <= 0) return;
  ctx.fillStyle = toCss(color);
  ctx.fillRect(x, y, w, h);
}

function px(ctx: CanvasRenderingContext2D, x: number, y: number, color: number): void {
  ctx.fillStyle = toCss(color);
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
  if (w <= 0 || h <= 0) return;
  const r = (color >> 16) & 0xff;
  const g = (color >> 8) & 0xff;
  const b = color & 0xff;
  ctx.fillStyle = `rgba(${r},${g},${b},${alpha})`;
  ctx.fillRect(x, y, w, h);
}

function mixColor(a: number, b: number, t: number): number {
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

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5] as const;

function bayer4(x: number, y: number): number {
  return ((BAYER4[((y & 3) << 2) | (x & 3)] ?? 0) + 0.5) / 16;
}

function modulo(value: number, period: number): number {
  const m = value % period;
  return m < 0 ? m + period : m;
}

function surfaceToTexture(surface: PixelSurface, label: string): Texture {
  const source = new CanvasSource({
    resource: surface.canvas,
    scaleMode: 'nearest',
    resolution: 1,
  });
  return new Texture({ source, label });
}

// ---------------------------------------------------------------------------
// Layer 1: sky gradient + horizon glow + moon glow + stars
// ---------------------------------------------------------------------------

function buildSkyTexture(width: number, height: number, rng: RngState): Texture {
  const surface = createSurface(width, height);
  const ctx = surface.ctx;
  const image = ctx.createImageData(width, height);
  const data = image.data;

  const stops: ReadonlyArray<{ pos: number; color: number }> = [
    { pos: 0.0, color: P.skyTop },
    { pos: 0.28, color: P.skyMid },
    { pos: 0.54, color: P.skyHorizon },
    { pos: 0.69, color: mixColor(P.skyHorizon, P.horizonGlow, 0.72) },
    { pos: 0.78, color: P.horizonGlow },
    { pos: 0.86, color: mixColor(P.horizonGlow, P.skyMid, 0.6) },
    { pos: 1.0, color: mixColor(P.skyTop, 0x05070f, 0.35) },
  ];

  const moonX = Math.round(width * 0.78);
  const moonY = Math.round(height * 0.17);
  const moonR = Math.max(9, Math.round(height * 0.042));
  const moonHalo = moonR * 3.4;
  const bands = 6;

  for (let y = 0; y < height; y++) {
    const fy = height > 1 ? y / (height - 1) : 0;
    let seg = 0;
    while (seg < stops.length - 2 && fy > (stops[seg + 1]?.pos ?? 1)) seg += 1;
    const s0 = stops[seg] ?? { pos: 0, color: P.skyTop };
    const s1 = stops[seg + 1] ?? s0;
    const span = s1.pos - s0.pos || 1;
    const t = Math.max(0, Math.min(1, (fy - s0.pos) / span));

    for (let x = 0; x < width; x++) {
      const dither = bayer4(x, y);
      const level = Math.max(0, Math.min(bands, Math.floor(t * bands + dither))) / bands;
      let color = mixColor(s0.color, s1.color, level);

      const dx = x - moonX;
      const dy = y - moonY;
      if (dx > -moonHalo && dx < moonHalo && dy > -moonHalo && dy < moonHalo) {
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < moonHalo) {
          const falloff = Math.pow(1 - dist / moonHalo, 2.6);
          const glow = Math.max(0, Math.min(0.72, falloff * 2.8 + (dither - 0.5) * 0.2));
          color = mixColor(color, P.moonGlow, glow);
        }
      }

      const idx = (y * width + x) * 4;
      data[idx] = (color >> 16) & 0xff;
      data[idx + 1] = (color >> 8) & 0xff;
      data[idx + 2] = color & 0xff;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);

  // Moon disc with soft pixel craters.
  const craterA = mixColor(P.moonGlow, P.skyMid, 0.22);
  const craterB = mixColor(P.moonGlow, P.skyHorizon, 0.28);
  for (let y = moonY - moonR; y <= moonY + moonR; y++) {
    for (let x = moonX - moonR; x <= moonX + moonR; x++) {
      const dx = x - moonX + 0.5;
      const dy = y - moonY + 0.5;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > moonR) continue;
      let color: number = P.moonGlow;
      if (dist > moonR - 1.3) color = mixColor(P.moonGlow, P.snowLight, 0.55);
      if (dx > 1.5 && dy > 0.5) color = mixColor(P.moonGlow, P.snowShadow, 0.22);
      px(ctx, x, y, color);
    }
  }
  // Craters and a bright upper-left rim highlight.
  fill(ctx, moonX - 4, moonY - 2, 3, 2, craterA);
  fill(ctx, moonX + 2, moonY + 3, 2, 2, craterB);
  fill(ctx, moonX - 1, moonY + 4, 2, 1, craterA);
  px(ctx, moonX - 3, moonY - 3, craterB);
  px(ctx, moonX - 5, moonY - 4, WHITE);
  px(ctx, moonX - 6, moonY - 3, P.snowLight);

  // Star field (upper sky only, avoiding the moon halo).
  const starColors = [P.snowLight, P.moonGlow, P.snowShadow] as const;
  const attempts = Math.round((width * height) / 900);
  for (let i = 0; i < attempts; i++) {
    const sx = nextInt(rng, 1, width - 2);
    const sy = nextInt(rng, 1, Math.max(2, Math.round(height * 0.58)));
    const mdx = sx - moonX;
    const mdy = sy - moonY;
    if (mdx * mdx + mdy * mdy < moonHalo * moonHalo * 0.5) continue;
    const roll = nextFloat(rng);
    const color = starColors[nextInt(rng, 0, starColors.length - 1)] ?? P.snowLight;
    if (roll > 0.88) {
      // Bright cross star.
      fill(ctx, sx - 1, sy, 3, 1, P.snowLight);
      fill(ctx, sx, sy - 1, 1, 3, P.snowLight);
      px(ctx, sx, sy, WHITE);
    } else if (roll > 0.55) {
      fill(ctx, sx, sy, 2, 1, color);
    } else {
      px(ctx, sx, sy, color);
    }
  }

  // Faint horizontal cloud bands near the horizon glow for depth.
  for (let i = 0; i < 5; i++) {
    const cy = Math.round(height * (0.63 + i * 0.028));
    const cx = nextInt(rng, 10, width - 80);
    const cw = nextInt(rng, 45, 110);
    for (let x = 0; x < cw; x++) {
      if (bayer4(cx + x, cy) < 0.55) {
        px(ctx, cx + x, cy, mixColor(P.skyHorizon, P.horizonGlow, 0.35));
      }
      if (x > 8 && x < cw - 8 && bayer4(cx + x, cy + 1) < 0.35) {
        px(ctx, cx + x, cy + 1, mixColor(P.skyMid, P.horizonGlow, 0.3));
      }
    }
  }

  return surfaceToTexture(surface, 'parallax-sky');
}

// ---------------------------------------------------------------------------
// Silhouette drawing helpers
// ---------------------------------------------------------------------------

function drawPine(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  height: number,
  bodyColor: number,
  shadeColor: number,
  snowColor: number,
): void {
  const trunkH = Math.max(3, Math.round(height * 0.16));
  const trunkW = height > 60 ? 4 : height > 34 ? 3 : 2;
  fill(ctx, cx - Math.floor(trunkW / 2), baseY - trunkH, trunkW, trunkH, shadeColor);

  const tiers = height > 60 ? 4 : 3;
  const foliageH = Math.max(height - trunkH, 3);
  const foliageBottom = baseY - trunkH;
  const foliageTop = foliageBottom - foliageH;

  for (let tier = 0; tier < tiers; tier++) {
    const t0 = tier / tiers;
    const t1 = (tier + 1) / tiers;
    const yTop = Math.round(foliageTop + foliageH * t0);
    const yBottom = Math.round(foliageTop + foliageH * t1) + 1;
    const maxHalf = Math.max(2, Math.round((0.26 + 0.74 * t1) * height * 0.34));
    const tierH = Math.max(2, yBottom - yTop);
    for (let y = yTop; y < yBottom && y < baseY; y++) {
      const k = (y - yTop) / tierH;
      const half = Math.max(1, Math.round(maxHalf * k));
      fill(ctx, cx - half, y, half * 2 + 1, 1, bodyColor);
      if (height > 40) px(ctx, cx - half, y, shadeColor);
      if (y === yTop) {
        fill(ctx, cx - half, y, half * 2 + 1, 1, snowColor);
      } else if (y === yTop + 1 && half >= 2) {
        fill(ctx, cx + 1, y, half, 1, snowColor);
      } else if (height > 46 && (y + cx) % 7 === 0 && half > 2) {
        px(ctx, cx + half, y, snowColor);
      }
    }
  }
  px(ctx, cx, Math.max(0, Math.round(baseY - height)), snowColor);
}

function drawGroundBand(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  groundY: number,
  bodyColor: number,
  rimColor: number,
  snowColor: number,
  waveAmp: number,
  waveCount: number,
): void {
  for (let x = 0; x < width; x++) {
    const wave = Math.round(Math.sin((x / width) * TAU * waveCount) * waveAmp);
    const top = Math.max(0, Math.min(height - 1, groundY - wave));
    fill(ctx, x, top, 1, height - top, bodyColor);
    px(ctx, x, top, rimColor);
    if ((x * 7) % 19 < 2 && top + 1 < height) px(ctx, x, top + 1, snowColor);
    if ((x * 3) % 17 === 0 && top > 0) px(ctx, x, top - 1, rimColor);
  }
}

function drawCabin(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  w: number,
  h: number,
  windowColor: number,
): void {
  const left = Math.round(cx - w / 2);
  const top = baseY - h;

  // Warm amber halo (semi-transparent, layered for glow).
  fillAlpha(ctx, left + Math.floor(w * 0.12), top + Math.floor(h * 0.38), w + 6, h + 6, windowColor, 0.08);
  fillAlpha(ctx, left + Math.floor(w * 0.24), top + Math.floor(h * 0.44), w * 0.45 + 6, h * 0.5 + 4, windowColor, 0.14);

  // Body + snowy roof.
  fill(ctx, left, top, w, h, P.cabinDark);
  fill(ctx, left, top, 1, h, mixColor(P.cabinDark, P.skyTop, 0.35));
  fill(ctx, left - 2, top - 2, w + 4, 2, P.cabinRoofSnow);
  fill(ctx, left - 1, top - 3, w + 2, 1, P.snowLight);
  px(ctx, left - 1, top - 2, P.snowShadow);
  px(ctx, left + w - 1, top - 2, P.snowShadow);

  // Amber windows.
  const winY = top + Math.round(h * 0.42);
  fill(ctx, left + 3, winY, 3, 4, windowColor);
  px(ctx, left + 3, winY, P.snowLight);
  px(ctx, left + 4, winY + 1, P.muzzleWarm);
  if (w >= 16) {
    fill(ctx, left + w - 6, winY, 3, 4, windowColor);
    px(ctx, left + w - 6, winY, P.snowLight);
    px(ctx, left + w - 5, winY + 1, P.muzzleWarm);
  }

  // Chimney.
  const chimneyX = left + w - 4;
  fill(ctx, chimneyX, top - 6, 2, 5, P.cabinDark);
  fill(ctx, chimneyX, top - 7, 2, 1, P.cabinRoofSnow);
}

function drawUtilityPole(
  ctx: CanvasRenderingContext2D,
  x: number,
  groundY: number,
  height: number,
  color: number,
  snowColor: number,
): void {
  fill(ctx, x, groundY - height, 1, height, color);
  fill(ctx, x - 5, groundY - height + 6, 11, 1, color);
  fill(ctx, x - 3, groundY - height + 10, 7, 1, color);
  px(ctx, x - 5, groundY - height + 5, snowColor);
  px(ctx, x + 5, groundY - height + 5, snowColor);
}

function drawWire(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  sag: number,
  color: number,
  wrapWidth: number,
): void {
  const steps = Math.max(1, Math.round(Math.abs(x1 - x0)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + (x1 - x0) * t;
    const y = y0 + (y1 - y0) * t + Math.sin(Math.PI * t) * sag;
    const wx = modulo(Math.round(x), wrapWidth);
    const wy = Math.round(y);
    px(ctx, wx, wy, color);
    if (i % 7 === 0) px(ctx, wx, wy - 1, mixColor(color, P.snowLight, 0.45));
  }
}

function drawRidge(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  baseY: number,
  amp1: number,
  freq1: number,
  phase1: number,
  amp2: number,
  freq2: number,
  phase2: number,
  bodyColor: number,
  rimColor: number,
  snowColor: number,
): void {
  for (let x = 0; x < width; x++) {
    const a = (x / width) * TAU;
    const y = Math.round(baseY + Math.sin(a * freq1 + phase1) * amp1 + Math.sin(a * freq2 + phase2) * amp2);
    const top = Math.max(0, Math.min(height - 1, y));
    fill(ctx, x, top, 1, height - top, bodyColor);
    px(ctx, x, top, rimColor);
    if (x % 3 === 0 && top + 1 < height) px(ctx, x, top + 1, snowColor);
    if (x % 11 === 5 && top + 2 < height) px(ctx, x, top + 2, rimColor);
  }
}

// ---------------------------------------------------------------------------
// Layer 2: far ridges
// ---------------------------------------------------------------------------

function buildRidgesFarTexture(width: number, height: number): Texture {
  const surface = createSurface(width, height);
  const ctx = surface.ctx;

  const farBody = mixColor(P.skyHorizon, P.skyTop, 0.4);
  const farRim = mixColor(farBody, P.snowShadow, 0.35);
  drawRidge(ctx, width, height, height * 0.69, 13, 2, 0.6, 5, 5, 1.7, farBody, farRim, mixColor(farRim, P.snowShadow, 0.4));

  const nearBody = mixColor(P.skyHorizon, P.pineDark, 0.42);
  const nearRim = mixColor(nearBody, P.snowShadow, 0.45);
  drawRidge(ctx, width, height, height * 0.78, 10, 3, 2.4, 4, 7, 0.4, nearBody, nearRim, mixColor(nearRim, P.snowLight, 0.25));

  return surfaceToTexture(surface, 'parallax-ridges-far');
}

// ---------------------------------------------------------------------------
// Layer 3: far pines + amber cabin windows
// ---------------------------------------------------------------------------

function buildPinesFarTexture(width: number, height: number, rng: RngState): Texture {
  const surface = createSurface(width, height);
  const ctx = surface.ctx;

  const groundY = Math.round(height * 0.77);
  const groundBody = mixColor(P.skyHorizon, P.pineDark, 0.55);
  const groundRim = mixColor(groundBody, P.snowShadow, 0.45);
  const groundSnow = mixColor(groundRim, P.snowLight, 0.2);

  drawGroundBand(ctx, width, height, groundY, groundBody, groundRim, groundSnow, 1.6, 3);

  const body = mixColor(P.skyHorizon, P.pineDark, 0.66);
  const shade = mixColor(P.skyMid, P.pineDark, 0.85);
  const snow = mixColor(P.snowShadow, P.skyHorizon, 0.22);

  let x = 20;
  while (x < width - 20) {
    const spacing = nextInt(rng, 17, 32);
    if (nextFloat(rng) > 0.16) {
      const h = nextInt(rng, 20, 42);
      const baseY = groundY + nextInt(rng, 2, 7);
      drawPine(ctx, x, baseY, h, body, shade, snow);
    }
    x += spacing;
  }

  // Cabins with warm amber windows.
  drawCabin(ctx, Math.round(width * 0.27), groundY + 5, 20, 11, P.cabinWindow);
  drawCabin(ctx, Math.round(width * 0.7), groundY + 4, 14, 9, P.cabinWindow);

  // A couple more far pines in front of the cabins for depth.
  drawPine(ctx, Math.round(width * 0.37), groundY + 8, 26, body, shade, snow);
  drawPine(ctx, Math.round(width * 0.82), groundY + 8, 30, body, shade, snow);

  return surfaceToTexture(surface, 'parallax-pines-far');
}

// ---------------------------------------------------------------------------
// Layer 4: mid forest + utility poles and sagging wires
// ---------------------------------------------------------------------------

function buildForestMidTexture(width: number, height: number, rng: RngState): Texture {
  const surface = createSurface(width, height);
  const ctx = surface.ctx;

  const groundY = Math.round(height * 0.855);
  const groundBody = mixColor(P.pineDark, P.skyMid, 0.22);
  const groundRim = mixColor(P.snowShadow, P.skyHorizon, 0.22);
  const groundSnow = mixColor(P.snowShadow, P.snowLight, 0.25);

  const body = mixColor(P.pineDark, P.pineMid, 0.5);
  const shade = P.pineDark;
  const snow = mixColor(P.snowShadow, P.skyHorizon, 0.12);

  // Back pines.
  let x = 26;
  while (x < width - 26) {
    const spacing = nextInt(rng, 26, 48);
    if (nextFloat(rng) > 0.14) {
      const h = nextInt(rng, 32, 62);
      const baseY = groundY + nextInt(rng, 3, 9);
      drawPine(ctx, x, baseY, h, body, shade, snow);
    }
    x += spacing;
  }

  drawGroundBand(ctx, width, height, groundY, groundBody, groundRim, groundSnow, 2.2, 4);

  // Utility poles + wires.
  const poleH = Math.round(height * 0.23);
  const poleColor = mixColor(P.cabinDark, P.skyTop, 0.25);
  const wireColor = mixColor(P.cabinDark, P.skyTop, 0.45);
  const poleCount = 4;
  for (let i = 0; i < poleCount; i++) {
    const poleX = Math.round(((i + 0.4) / poleCount) * width);
    drawUtilityPole(ctx, poleX, groundY + 2, poleH, poleColor, snow);
  }
  const wireY = groundY + 2 - poleH + 6;
  for (let i = 0; i < poleCount; i++) {
    const x0 = Math.round(((i + 0.4) / poleCount) * width);
    const x1 = Math.round(((i + 1.4) / poleCount) * width);
    drawWire(ctx, x0 - 4, wireY, x1 - 4, wireY, 9, wireColor, width);
    drawWire(ctx, x0 + 4, wireY + 4, x1 + 4, wireY + 4, 12, wireColor, width);
  }

  // Front pines (darker, overlapping ground + poles).
  const frontBody = P.pineDark;
  const frontShade = mixColor(P.pineDark, P.skyTop, 0.35);
  const frontSnow = P.snowShadow;
  const frontXs = [Math.round(width * 0.14), Math.round(width * 0.53), Math.round(width * 0.9)];
  for (let i = 0; i < frontXs.length; i++) {
    const fx = frontXs[i] ?? 0;
    const h = 34 + i * 8;
    drawPine(ctx, fx, groundY + 10, h, frontBody, frontShade, frontSnow);
  }

  return surfaceToTexture(surface, 'parallax-forest-mid');
}

// ---------------------------------------------------------------------------
// Layer 5: near pines/structures + emerald saucer beam accent
// ---------------------------------------------------------------------------

function drawSaucer(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  // Dome.
  fill(ctx, cx - 4, cy - 6, 8, 4, P.saucerSteel);
  fill(ctx, cx - 2, cy - 8, 4, 2, P.saucerSteel);
  px(ctx, cx - 3, cy - 8, P.snowLight);
  px(ctx, cx - 1, cy - 5, P.saucerDark);
  px(ctx, cx, cy - 5, P.beamEmerald);

  // Disc rim.
  fill(ctx, cx - 16, cy - 2, 32, 4, P.saucerDark);
  fill(ctx, cx - 17, cy - 1, 34, 2, P.saucerSteel);
  fill(ctx, cx - 12, cy - 3, 24, 1, P.tileBevel);
  fill(ctx, cx - 8, cy - 3, 7, 1, P.snowLight);

  // Underside + emitter.
  fill(ctx, cx - 10, cy + 2, 20, 3, P.saucerDark);
  fill(ctx, cx - 4, cy + 4, 8, 2, P.saucerSteel);
  px(ctx, cx - 2, cy + 3, P.beamEmeraldDim);

  // Navigation lights + antenna.
  px(ctx, cx - 12, cy, P.beamEmerald);
  px(ctx, cx + 12, cy, P.beamEmerald);
  px(ctx, cx - 11, cy, P.beamEmeraldDim);
  px(ctx, cx + 11, cy, P.beamEmeraldDim);
  px(ctx, cx + 6, cy - 9, P.saucerSteel);
  px(ctx, cx + 6, cy - 10, P.beamEmerald);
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
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const y = topY + i;
    const half = Math.round(topHalf + (bottomHalf - topHalf) * t);
    const left = cx - half;
    const right = cx + half;
    fillAlpha(ctx, left, y, half * 2 + 1, 1, P.beamEmerald, 0.085);
    fillAlpha(ctx, left, y, 1, 1, P.beamEmerald, 0.4);
    fillAlpha(ctx, right, y, 1, 1, P.beamEmerald, 0.4);
    // Crisp dithered emerald motes inside the cone.
    for (let x = left + 2; x < right - 1; x += 2) {
      if (bayer4(x, y) < 0.15) {
        const c = bayer4(x + 1, y) < 0.4 ? P.beamEmerald : P.beamEmeraldDim;
        px(ctx, x, y, c);
      }
    }
    // Brighter core near the emitter.
    if (t < 0.4) {
      fillAlpha(ctx, cx - 1, y, 3, 1, P.beamEmerald, 0.3 * (1 - t));
    }
  }
}

function buildPinesNearTexture(width: number, height: number): Texture {
  const surface = createSurface(width, height);
  const ctx = surface.ctx;

  const saucerX = Math.round(width * 0.25);
  const saucerY = Math.round(height * 0.25);
  const groundY = Math.round(height * 0.93);
  const beamBottom = Math.round(height * 0.86);

  // Beam behind everything.
  drawEmeraldBeam(ctx, saucerX, saucerY + 6, beamBottom, 6, 27);

  // Saucer silhouette.
  drawSaucer(ctx, saucerX, saucerY);

  // Near ground silhouette.
  const groundBody = P.pineDark;
  const groundRim = mixColor(P.pineDark, P.snowShadow, 0.45);
  const groundSnow = mixColor(P.snowShadow, P.snowLight, 0.35);
  drawGroundBand(ctx, width, height, groundY, groundBody, groundRim, groundSnow, 2.4, 2);

  // Emerald landing glow ellipse on the snow.
  for (let dy = -5; dy <= 5; dy++) {
    for (let dx = -30; dx <= 30; dx++) {
      const nx = dx / 30;
      const ny = dy / 5;
      const d = nx * nx + ny * ny;
      if (d > 1) continue;
      const x = saucerX + dx;
      const y = beamBottom + dy;
      if (x < 0 || x >= width || y < 0 || y >= height) continue;
      if (d < 0.35) {
        fillAlpha(ctx, x, y, 1, 1, P.beamEmerald, 0.34);
      } else if (d < 0.75) {
        if (bayer4(x, y) < 0.75) fillAlpha(ctx, x, y, 1, 1, P.beamEmerald, 0.18);
      } else if (bayer4(x, y) < 0.45) {
        fillAlpha(ctx, x, y, 1, 1, P.beamEmeraldDim, 0.22);
      }
    }
  }

  // Tall framing pines at the left/right edges (keep center open for gameplay).
  // Kept clear of the tile seam so the scrolled layer wraps without cut trunks.
  const nearBody = P.pineDark;
  const nearShade = mixColor(P.pineDark, P.skyTop, 0.35);
  const nearSnow = P.snowShadow;
  drawPine(ctx, Math.round(width * 0.1), groundY + 12, Math.round(height * 0.42), nearBody, nearShade, nearSnow);
  drawPine(ctx, Math.round(width * 0.86), groundY + 14, Math.round(height * 0.48), nearBody, nearShade, nearSnow);
  drawPine(ctx, Math.round(width * 0.72), groundY + 10, Math.round(height * 0.28), nearBody, nearShade, nearSnow);

  // Small near structure silhouette (snow-laden shed) on the right.
  const shedW = 34;
  const shedH = 15;
  const shedLeft = width - 48;
  const shedTop = groundY - shedH + 4;
  fill(ctx, shedLeft, shedTop, shedW, shedH, mixColor(P.cabinDark, P.skyTop, 0.25));
  fill(ctx, shedLeft - 2, shedTop - 2, shedW + 4, 2, P.cabinRoofSnow);
  fill(ctx, shedLeft - 1, shedTop - 3, shedW + 2, 1, P.snowLight);
  px(ctx, shedLeft + 4, shedTop - 2, P.snowShadow);
  px(ctx, shedLeft + 15, shedTop - 2, P.snowShadow);
  // One warm slit window on the shed.
  fill(ctx, shedLeft + 6, shedTop + 5, 3, 4, P.cabinWindow);
  px(ctx, shedLeft + 6, shedTop + 5, P.snowLight);

  return surfaceToTexture(surface, 'parallax-pines-near');
}

// ---------------------------------------------------------------------------
// Layer 6: foreground pixel snow sheets
// ---------------------------------------------------------------------------

function buildSnowTile(
  width: number,
  height: number,
  count: number,
  rng: RngState,
  bigFlakes: boolean,
): Texture {
  const surface = createSurface(width, height);
  const ctx = surface.ctx;
  for (let i = 0; i < count; i++) {
    const x = nextInt(rng, 1, width - 2);
    const y = nextInt(rng, 1, height - 2);
    const roll = nextFloat(rng);
    if (bigFlakes && roll > 0.78) {
      fill(ctx, x, y, 2, 2, P.snowLight);
      px(ctx, x, y, WHITE);
      px(ctx, x + 1, y + 1, P.snowShadow);
    } else if (roll > 0.45) {
      fill(ctx, x, y, 2, 1, bigFlakes ? P.snowLight : P.snowShadow);
      if (bigFlakes && roll > 0.68) px(ctx, x, y + 1, P.snowShadow);
    } else {
      px(ctx, x, y, roll > 0.22 ? P.snowLight : P.snowShadow);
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
  // Required before creating pixel-art textures (PixiJS v8 nearest sampling).
  TextureStyle.defaultOptions.scaleMode = 'nearest';

  const width = options.width ?? VIEW_W;
  const height = options.height ?? VIEW_H;
  const rng = createRng(options.seed ?? 0x2026_1201);
  const driftSpeed = options.autoDriftSpeed ?? 1;
  const snowIntensity = Math.max(0, options.snowIntensity ?? 1);

  const ownedTextures: Texture[] = [];

  const makeLayerContainer = (): Container => new Container();

  const sky = makeLayerContainer();
  const ridgesFar = makeLayerContainer();
  const pinesFar = makeLayerContainer();
  const forestMid = makeLayerContainer();
  const pinesNear = makeLayerContainer();
  const foregroundSnow = makeLayerContainer();

  // Layer 1: static sky sprite.
  const skyTexture = buildSkyTexture(width, height, rng);
  ownedTextures.push(skyTexture);
  const skySprite = new Sprite({ texture: skyTexture, x: 0, y: 0, roundPixels: true });
  sky.addChild(skySprite);

  // Layers 2-5: tileable silhouette textures.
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
    { sprite: ridgesSprite, tileWidth: width, factor: 0.05, drift: 0.6 * driftSpeed },
    { sprite: pinesFarSprite, tileWidth: width, factor: 0.12, drift: 1.2 * driftSpeed },
    { sprite: forestMidSprite, tileWidth: width, factor: 0.25, drift: 2.0 * driftSpeed },
    { sprite: pinesNearSprite, tileWidth: width, factor: 0.45, drift: 3.2 * driftSpeed },
  ];

  // Layer 6: two foreground snow sheets scrolling at different depths.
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

  // Background stack contains layers 1-5; foreground snow is separate so the
  // renderer can sandwich the world/bullets between them.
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

      // Modulo-scrolled silhouette layers (integer offsets keep pixels crisp).
      for (let i = 0; i < scrollLayers.length; i++) {
        const layer = scrollLayers[i];
        if (!layer) continue;
        const offset = modulo(cam * layer.factor + elapsed * layer.drift, layer.tileWidth);
        layer.sprite.tilePosition.x = Math.round(offset);
      }

      for (let i = 0; i < snowLayers.length; i++) {
        const snow = snowLayers[i];
        if (!snow) continue;
        const x = modulo(cam * snow.factor + elapsed * snow.wind, snow.tileWidth);
        const y = modulo(-elapsed * snow.fall, snow.tileHeight);
        snow.sprite.tilePosition.x = Math.round(x);
        snow.sprite.tilePosition.y = Math.round(y);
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
