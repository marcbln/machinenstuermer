/**
 * Procedural 5x7 pixel bitmap font + crisp pixel HUD and thermal receipt
 * overlay for machinenstuermer (PixiJS v8).
 *
 * - `createPixelFont()` builds a cached single-source glyph atlas on an
 *   offscreen canvas (nearest sampling, no system fonts / blurry text).
 * - `createPixelTextLine()` pools glyph sprites per line; setText() only
 *   touches sprites when the string/color actually changes.
 * - `createHud()` renders HP/armor bars, weapon, clog state, Uptime %,
 *   System Latency ms, live Downtime EUR, elapsed time, checkpoint toast, and
 *   the full thermal-receipt panel when world.phase === 'receipt'.
 */

import { CanvasSource, Container, Rectangle, Sprite, Texture, TextureStyle } from 'pixi.js';
import { ART_PALETTE as A, UI_PALETTE, WINTER_2026_PALETTE } from '../core/constants';
import { CHECKPOINT_TUNING } from '../data/tuning';
import {
  computeDowntimeCreated,
  computeSystemLatencyMs,
  computeUptimePct,
} from '../sim/receipt';
import type { ReceiptSnapshot, WorldState } from '../sim/types';

// ---------------------------------------------------------------------------
// 5x7 bitmap font
// ---------------------------------------------------------------------------

/**
 * Glyphs are 7 rows of 5-bit masks (bit 4 = leftmost column, bit 0 = rightmost).
 */
const GLYPHS: Record<string, readonly number[]> = {
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  D: [0x1e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1e],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f],
  H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  J: [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
  N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  Q: [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d],
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x15, 0x0a],
  X: [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  Y: [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04],
  Z: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
  '0': [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  '1': [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  '2': [0x0e, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1f],
  '3': [0x1f, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0e],
  '4': [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  '5': [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  '6': [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  '7': [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  '8': [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  '9': [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  ' ': [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
  ':': [0x00, 0x04, 0x00, 0x00, 0x00, 0x04, 0x00],
  '.': [0x00, 0x00, 0x00, 0x00, 0x00, 0x04, 0x04],
  ',': [0x00, 0x00, 0x00, 0x00, 0x04, 0x04, 0x08],
  '%': [0x19, 0x1a, 0x02, 0x04, 0x08, 0x0b, 0x13],
  '-': [0x00, 0x00, 0x00, 0x1f, 0x00, 0x00, 0x00],
  '_': [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1f],
  '/': [0x01, 0x01, 0x02, 0x04, 0x08, 0x10, 0x10],
  '+': [0x00, 0x04, 0x04, 0x1f, 0x04, 0x04, 0x00],
  '€': [0x07, 0x08, 0x1e, 0x08, 0x1e, 0x08, 0x07],
  '!': [0x04, 0x04, 0x04, 0x04, 0x04, 0x00, 0x04],
  '?': [0x0e, 0x11, 0x01, 0x02, 0x04, 0x00, 0x04],
  '(': [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
  ')': [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
  '[': [0x0e, 0x08, 0x08, 0x08, 0x08, 0x08, 0x0e],
  ']': [0x0e, 0x02, 0x02, 0x02, 0x02, 0x02, 0x0e],
  '<': [0x02, 0x04, 0x08, 0x10, 0x08, 0x04, 0x02],
  '>': [0x08, 0x04, 0x02, 0x01, 0x02, 0x04, 0x08],
  '=': [0x00, 0x00, 0x1f, 0x00, 0x1f, 0x00, 0x00],
  "'": [0x04, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00],
  '*': [0x00, 0x04, 0x15, 0x0e, 0x15, 0x04, 0x00],
  '#': [0x0a, 0x0a, 0x1f, 0x0a, 0x1f, 0x0a, 0x0a],
};

const GLYPH_W = 5;
const GLYPH_H = 7;
const GLYPH_ADVANCE = 6;
const GLYPH_CELL_W = 6;
const GLYPH_CELL_H = 8;
const FONT_COLS = 16;

export interface PixelFont {
  readonly glyphWidth: number;
  readonly glyphHeight: number;
  readonly spacing: number;
  glyph(ch: string): Texture | null;
  /** Rendered width in logical pixels. */
  measure(text: string, scale?: number): number;
  destroy(): void;
}

export interface PixelTextLine {
  readonly container: Container;
  setText(text: string, color?: number): void;
  setCentered(text: string, centerX: number, color?: number): void;
  setVisible(visible: boolean): void;
  setPosition(x: number, y: number): void;
  destroy(): void;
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
    if (!ctx) throw new Error('machinenstuermer hud: 2D canvas context unavailable');
    ctx.imageSmoothingEnabled = false;
    return { canvas, ctx };
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D | null;
    if (!ctx) throw new Error('machinenstuermer hud: OffscreenCanvas 2D unavailable');
    ctx.imageSmoothingEnabled = false;
    return { canvas, ctx };
  }
  throw new Error('machinenstuermer hud: canvas-capable environment required');
}

const FONT_ART_SCALE = 3;

/** Create a fresh cached 5x7 logical pixel bitmap font at 3x texel density. */
export function createPixelFont(): PixelFont {
  TextureStyle.defaultOptions.scaleMode = 'nearest';

  const chars = Object.keys(GLYPHS);
  const rows = Math.max(1, Math.ceil(chars.length / FONT_COLS));
  const width = FONT_COLS * GLYPH_CELL_W;
  const height = rows * GLYPH_CELL_H;
  const surface = createSurface(width * FONT_ART_SCALE, height * FONT_ART_SCALE);
  const ctx = surface.ctx;
  const FS = FONT_ART_SCALE;
  ctx.clearRect(0, 0, width * FS, height * FS);
  ctx.fillStyle = '#ffffff';

  const glyphFrames = new Map<string, { x: number; y: number }>();
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (!ch) continue;
    const mask = GLYPHS[ch];
    if (!mask) continue;
    const col = i % FONT_COLS;
    const row = Math.floor(i / FONT_COLS);
    const gx = col * GLYPH_CELL_W;
    const gy = row * GLYPH_CELL_H;
    glyphFrames.set(ch, { x: gx, y: gy });
    for (let r = 0; r < GLYPH_H; r++) {
      const bits = mask[r] ?? 0;
      for (let c = 0; c < GLYPH_W; c++) {
        if ((bits & (1 << (GLYPH_W - 1 - c))) !== 0) {
          // Rounded/crisp 2-texel core with 3-texel block for high-density fill.
          ctx.fillRect((gx + c) * FS, (gy + r) * FS, FS, FS);
        }
      }
    }
  }

  const source = new CanvasSource({
    resource: surface.canvas,
    scaleMode: 'nearest',
    resolution: FONT_ART_SCALE,
  });

  const glyphTextures = new Map<string, Texture>();
  for (const [ch, frame] of glyphFrames) {
    glyphTextures.set(
      ch,
      new Texture({
        source,
        frame: new Rectangle(frame.x, frame.y, GLYPH_W, GLYPH_H),
        label: `glyph-${ch}`,
      }),
    );
  }
  const spaceTexture = glyphTextures.get(' ') ?? null;

  let destroyed = false;
  return {
    glyphWidth: GLYPH_W,
    glyphHeight: GLYPH_H,
    spacing: GLYPH_ADVANCE - GLYPH_W,
    glyph(ch: string): Texture | null {
      return glyphTextures.get(ch) ?? spaceTexture;
    },
    measure(text: string, scale = 1): number {
      if (text.length === 0) return 0;
      return (text.length * GLYPH_ADVANCE - (GLYPH_ADVANCE - GLYPH_W)) * scale;
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      for (const tex of glyphTextures.values()) tex.destroy(false);
      glyphTextures.clear();
      source.destroy();
    },
  };
}

let cachedFont: PixelFont | null = null;

/** Lazily create/cache the shared pixel font. */
export function getPixelFont(): PixelFont {
  if (!cachedFont) cachedFont = createPixelFont();
  return cachedFont;
}

/** Destroy the cached shared pixel font (teardown/tests). */
export function destroyPixelFont(): void {
  if (cachedFont) {
    cachedFont.destroy();
    cachedFont = null;
  }
}

/** Create a pooled single-line pixel text object (fixed glyph capacity). */
export function createPixelTextLine(
  font: PixelFont,
  capacity: number,
  scale = 1,
  defaultColor: number = UI_PALETTE.text,
): PixelTextLine {
  const container = new Container();
  const sprites: Sprite[] = [];
  const count = Math.max(1, Math.floor(capacity));
  for (let i = 0; i < count; i++) {
    const glyph = font.glyph(' ') ?? Texture.EMPTY;
    const sprite = new Sprite({ texture: glyph, roundPixels: true, visible: false });
    sprite.x = i * GLYPH_ADVANCE * scale;
    sprite.scale.set(scale);
    container.addChild(sprite);
    sprites.push(sprite);
  }

  let currentText = '';
  let currentColor = defaultColor;
  let lastCenterX = Number.NaN;
  let destroyed = false;

  const applyText = (raw: string, color: number): void => {
    const text = raw.toUpperCase();
    if (text === currentText && color === currentColor) return;
    currentText = text;
    currentColor = color;
    const len = Math.min(text.length, sprites.length);
    for (let i = 0; i < sprites.length; i++) {
      const sprite = sprites[i];
      if (!sprite) continue;
      if (i < len) {
        const ch = text[i] ?? ' ';
        sprite.texture = font.glyph(ch) ?? Texture.EMPTY;
        sprite.tint = color;
        sprite.visible = true;
      } else {
        sprite.visible = false;
      }
    }
  };

  return {
    container,
    setText(text: string, color: number = defaultColor): void {
      if (destroyed) return;
      applyText(text, color);
    },
    setCentered(text: string, centerX: number, color: number = defaultColor): void {
      if (destroyed) return;
      applyText(text, color);
      if (centerX !== lastCenterX) {
        lastCenterX = centerX;
      }
      const upper = currentText;
      container.x = Math.round(centerX - font.measure(upper, scale) / 2);
    },
    setVisible(visible: boolean): void {
      container.visible = visible;
    },
    setPosition(x: number, y: number): void {
      container.x = Math.round(x);
      container.y = Math.round(y);
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      container.destroy({ children: true });
    },
  };
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------

export interface HudSystem {
  readonly root: Container;
  update(world: WorldState): void;
  reset(): void;
  /**
   * Stretch the receipt dim to cover the entire backing canvas. `width` and
   * `height` are the canvas extents expressed in HUD-local (480x270 fit)
   * units, e.g. backingW / fit by backingH / fit. Keeps 16:9 identical.
   */
  setDimExtent(width: number, height: number): void;
  destroy(): void;
}

export interface HudDeps {
  font?: PixelFont;
}

function makeRect(color: number, alpha = 1): Sprite {
  const sprite = new Sprite({ texture: Texture.WHITE, roundPixels: true });
  sprite.tint = color;
  sprite.alpha = alpha;
  return sprite;
}

function setRect(sprite: Sprite, x: number, y: number, w: number, h: number): void {
  sprite.position.set(x, y);
  sprite.width = Math.max(1, w);
  sprite.height = Math.max(1, h);
}

function addUIRect(
  parent: Container,
  x: number,
  y: number,
  w: number,
  h: number,
  color: number,
  alpha = 1,
): Sprite {
  const sprite = makeRect(color, alpha);
  setRect(sprite, x, y, w, h);
  parent.addChild(sprite);
  return sprite;
}

/** Arcade-style beveled panel: drop shadow, dark fill, steel border, corner brackets. */
function makeArcadePanel(width: number, height: number, accent: number): Container {
  const panel = new Container();
  addUIRect(panel, 1, 2, width, height, 0x02040a, 0.55);
  addUIRect(panel, 0, 0, width, height, A.steelOutline, 0.95);
  addUIRect(panel, 1, 1, width - 2, height - 2, UI_PALETTE.panelFill, 0.86);
  addUIRect(panel, 2, 2, width - 4, height - 4, 0x121a34, 0.62);
  // Top/left bevel highlight, bottom/right shadow.
  addUIRect(panel, 2, 2, width - 4, 1, A.steelLight, 0.5);
  addUIRect(panel, 2, 2, 1, height - 4, A.steelLight, 0.38);
  addUIRect(panel, 2, height - 3, width - 4, 1, 0x050812, 0.85);
  addUIRect(panel, width - 3, 2, 1, height - 4, 0x050812, 0.75);
  // Accent corner brackets.
  const B = 7;
  addUIRect(panel, 3, 3, B, 1, accent, 0.95);
  addUIRect(panel, 3, 3, 1, 5, accent, 0.95);
  addUIRect(panel, width - 3 - B, 3, B, 1, accent, 0.95);
  addUIRect(panel, width - 4, 3, 1, 5, accent, 0.95);
  addUIRect(panel, 3, height - 4, B, 1, accent, 0.9);
  addUIRect(panel, 3, height - 7, 1, 4, accent, 0.9);
  addUIRect(panel, width - 3 - B, height - 4, B, 1, accent, 0.9);
  addUIRect(panel, width - 4, height - 7, 1, 4, accent, 0.9);
  return panel;
}

function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function weaponLabel(weapon: string): string {
  switch (weapon) {
    case 'pile_driver':
      return 'PILE-DRIVER';
    case 'rivet':
      return 'RIVET';
    case 'rail':
      return 'RAIL';
    case 'echo':
      return 'ECHO';
    default:
      return 'PILE-DRIVER';
  }
}

function clogLabel(state: string): { text: string; color: number } {
  switch (state) {
    case 'ready':
      return { text: 'CLOG READY', color: UI_PALETTE.accentGood };
    case 'active':
      return { text: 'CLOG ACTIVE', color: UI_PALETTE.accentWarn };
    case 'returning':
      return { text: 'CLOG RETURNING', color: UI_PALETTE.textDim };
    case 'cooldown':
      return { text: 'CLOG COOLDOWN', color: UI_PALETTE.textDim };
    default:
      return { text: 'CLOG READY', color: UI_PALETTE.accentGood };
  }
}

export function createHud(deps: HudDeps = {}): HudSystem {
  const font = deps.font ?? getPixelFont();
  const root = new Container();
  root.label = 'hud';

  const P = WINTER_2026_PALETTE;
  const U = UI_PALETTE;

  // -------------------------------------------------------------------------
  // Top-left panel: HP / armor bars, weapon, clog state
  // -------------------------------------------------------------------------
  const leftPanel = new Container();
  leftPanel.position.set(4, 4);
  root.addChild(leftPanel);

  const leftW = 132;
  const leftH = 52;
  leftPanel.addChild(makeArcadePanel(leftW, leftH, U.accentWarn));

  const hpText = createPixelTextLine(font, 12, 1, U.accentGood);
  hpText.setPosition(8, 8);
  hpText.setText('HP 100', U.accentGood);
  root.addChild(hpText.container);

  const armorText = createPixelTextLine(font, 12, 1, U.textDim);
  armorText.setPosition(72, 8);
  armorText.setText('ARMOR 0', U.textDim);
  root.addChild(armorText.container);

  const barX = 8;
  const barW = 120;
  // Segmented HP bar: recessed trough, dynamic fill, divider ticks, gloss.
  addUIRect(root, barX - 1, 17, barW + 2, 7, A.steelOutline, 0.9);
  addUIRect(root, barX, 18, barW, 5, 0x1c2340, 1);
  const hpBarFill = makeRect(U.accentGood, 1);
  setRect(hpBarFill, barX, 18, barW, 5);
  root.addChild(hpBarFill);
  addUIRect(root, barX, 18, barW, 1, A.snowWhite, 0.16);
  for (let i = 1; i < 10; i++) {
    addUIRect(root, barX + Math.round((barW * i) / 10), 18, 1, 5, 0x050812, 0.88);
  }
  // Armor pips (10 pips = 10 armor each).
  addUIRect(root, barX - 1, 24, barW + 2, 5, A.steelOutline, 0.85);
  addUIRect(root, barX, 25, barW, 3, 0x151c33, 1);
  const armorPips: Sprite[] = [];
  for (let i = 0; i < 10; i++) {
    const pip = makeRect(A.snowBlue, 1);
    setRect(pip, barX + i * 12, 25, 11, 3);
    pip.visible = false;
    root.addChild(pip);
    armorPips.push(pip);
  }

  const weaponText = createPixelTextLine(font, 16, 1, U.accentWarn);
  weaponText.setPosition(8, 31);
  weaponText.setText('PILE-DRIVER', U.accentWarn);
  root.addChild(weaponText.container);

  const clogText = createPixelTextLine(font, 20, 1, U.accentGood);
  clogText.setPosition(8, 41);
  clogText.setText('CLOG READY', U.accentGood);
  root.addChild(clogText.container);

  // -------------------------------------------------------------------------
  // Top-right panel: Uptime %, Latency ms, Downtime EUR, elapsed time
  // -------------------------------------------------------------------------
  const rightPanel = new Container();
  rightPanel.position.set(480 - 136, 4);
  root.addChild(rightPanel);
  const rightW = 132;
  const rightH = 46;
  rightPanel.addChild(makeArcadePanel(rightW, rightH, A.steelLight));

  const uptimeText = createPixelTextLine(font, 18, 1, U.text);
  uptimeText.setPosition(480 - 130, 8);
  uptimeText.setText('UPTIME 100%', U.text);
  root.addChild(uptimeText.container);

  const latencyText = createPixelTextLine(font, 20, 1, U.textDim);
  latencyText.setPosition(480 - 130, 18);
  latencyText.setText('LATENCY 16 MS', U.textDim);
  root.addChild(latencyText.container);

  const downtimeText = createPixelTextLine(font, 20, 1, U.accentWarn);
  downtimeText.setPosition(480 - 130, 28);
  downtimeText.setText('DOWNTIME €0', U.accentWarn);
  root.addChild(downtimeText.container);

  const timeText = createPixelTextLine(font, 16, 1, U.textDim);
  timeText.setPosition(480 - 130, 38);
  timeText.setText('TIME 0:00', U.textDim);
  root.addChild(timeText.container);

  // -------------------------------------------------------------------------
  // Checkpoint feedback toast
  // -------------------------------------------------------------------------
  const toastRoot = new Container();
  toastRoot.position.set(240, 64);
  root.addChild(toastRoot);
  addUIRect(toastRoot, -76, -8, 152, 18, A.steelOutline, 0.95);
  addUIRect(toastRoot, -75, -7, 150, 16, U.panelFill, 0.86);
  addUIRect(toastRoot, -75, -7, 150, 1, A.steelLight, 0.55);
  addUIRect(toastRoot, -76, -8, 152, 2, U.accentWarn, 0.95);
  addUIRect(toastRoot, -76, 8, 152, 2, U.accentWarn, 0.95);
  const toastText = createPixelTextLine(font, 24, 1, U.accentWarn);
  toastText.setCentered('CHECKPOINT STAMPED', 240, U.accentWarn);
  toastText.setPosition(240 - font.measure('CHECKPOINT STAMPED', 1) / 2, 58);
  root.addChild(toastText.container);
  toastRoot.visible = false;
  toastText.setVisible(false);

  // -------------------------------------------------------------------------
  // Near-checkpoint interaction prompt (keyboard Enter or pad A)
  // -------------------------------------------------------------------------
  const interactRoot = new Container();
  interactRoot.position.set(240, 248);
  interactRoot.visible = false;
  root.addChild(interactRoot);
  addUIRect(interactRoot, -78, 0, 156, 15, A.steelOutline, 0.95);
  addUIRect(interactRoot, -77, 1, 154, 13, U.panelFill, 0.88);
  addUIRect(interactRoot, -77, 1, 154, 1, A.steelLight, 0.5);
  addUIRect(interactRoot, -78, 0, 156, 2, U.accentGood, 0.95);
  addUIRect(interactRoot, -78, 13, 156, 2, U.accentGood, 0.95);
  const interactLabel = 'ENTER / A - PUNCH CLOCK';
  const interactText = createPixelTextLine(font, 28, 1, U.accentGood);
  interactText.setPosition(-font.measure(interactLabel, 1) / 2, 4);
  interactText.setText(interactLabel, U.accentGood);
  interactRoot.addChild(interactText.container);

  // -------------------------------------------------------------------------
  // Thermal receipt overlay
  // -------------------------------------------------------------------------
  const receiptRoot = new Container();
  receiptRoot.visible = false;
  root.addChild(receiptRoot);

  const dim = makeRect(0x0b1021, 0.64);
  setRect(dim, 0, 0, 480, 270);
  receiptRoot.addChild(dim);

  const receiptX = 122;
  const receiptY = 26;
  const receiptW = 236;
  const receiptH = 214;
  const paperShadow = makeRect(U.receiptShadow, 0.85);
  setRect(paperShadow, receiptX + 3, receiptY + 3, receiptW, receiptH);
  receiptRoot.addChild(paperShadow);
  const paper = makeRect(U.receiptPaper, 1);
  setRect(paper, receiptX, receiptY, receiptW, receiptH);
  receiptRoot.addChild(paper);
  const paperEdge = makeRect(U.receiptShadow, 0.8);
  setRect(paperEdge, receiptX, receiptY, receiptW, 1);
  receiptRoot.addChild(paperEdge);
  const paperEdgeBottom = makeRect(U.receiptShadow, 0.8);
  setRect(paperEdgeBottom, receiptX, receiptY + receiptH - 1, receiptW, 1);
  receiptRoot.addChild(paperEdgeBottom);
  // Outer ink border + inner double rule for a printed-ticket look.
  addUIRect(receiptRoot, receiptX - 1, receiptY - 1, receiptW + 2, 1, A.steelOutline, 0.9);
  addUIRect(receiptRoot, receiptX - 1, receiptY + receiptH, receiptW + 2, 1, A.steelOutline, 0.9);
  addUIRect(receiptRoot, receiptX - 1, receiptY - 1, 1, receiptH + 2, A.steelOutline, 0.9);
  addUIRect(receiptRoot, receiptX + receiptW, receiptY - 1, 1, receiptH + 2, A.steelOutline, 0.9);
  addUIRect(receiptRoot, receiptX + 3, receiptY + 3, receiptW - 6, 1, U.receiptShadow, 0.55);
  addUIRect(receiptRoot, receiptX + 3, receiptY + receiptH - 4, receiptW - 6, 1, U.receiptShadow, 0.55);
  addUIRect(receiptRoot, receiptX + 3, receiptY + 3, 1, receiptH - 6, U.receiptShadow, 0.4);
  addUIRect(receiptRoot, receiptX + receiptW - 4, receiptY + 3, 1, receiptH - 6, U.receiptShadow, 0.4);
  // Perforation dots along the bottom edge.
  for (let i = 0; i < 15; i++) {
    const dot = makeRect(U.receiptShadow, 0.7);
    setRect(dot, receiptX + 10 + i * 15, receiptY + receiptH - 5, 4, 2);
    receiptRoot.addChild(dot);
  }

  const receiptTitle = createPixelTextLine(font, 24, 2, U.receiptInk);
  receiptTitle.setPosition(0, 32);
  receiptTitle.setText('MACHINENSTUERMER', U.receiptInk);
  receiptRoot.addChild(receiptTitle.container);

  const receiptSubtitle = createPixelTextLine(font, 24, 1, U.receiptInk);
  receiptSubtitle.setPosition(0, 50);
  receiptSubtitle.setText('DOWNTIME RECEIPT', U.receiptInk);
  receiptRoot.addChild(receiptSubtitle.container);

  const addInkLine = (y: number, width: number): Sprite => {
    const line = makeRect(U.receiptInk, 0.7);
    setRect(line, 132, y, width, 1);
    receiptRoot.addChild(line);
    return line;
  };
  addInkLine(61, 216);
  addInkLine(154, 216);
  addInkLine(190, 216);

  const receiptMeta = createPixelTextLine(font, 34, 1, U.receiptInk);
  receiptMeta.setPosition(0, 66);
  receiptMeta.setText('ROOM ROOM0  //  TIME 0:00', U.receiptInk);
  receiptRoot.addChild(receiptMeta.container);

  const rankBox = new Container();
  rankBox.position.set(314, 80);
  receiptRoot.addChild(rankBox);
  const rankBorderTop = makeRect(U.receiptInk, 0.95);
  setRect(rankBorderTop, 0, 0, 34, 1);
  const rankBorderBottom = makeRect(U.receiptInk, 0.95);
  setRect(rankBorderBottom, 0, 27, 34, 1);
  const rankBorderLeft = makeRect(U.receiptInk, 0.95);
  setRect(rankBorderLeft, 0, 0, 1, 28);
  const rankBorderRight = makeRect(U.receiptInk, 0.95);
  setRect(rankBorderRight, 33, 0, 1, 28);
  rankBox.addChild(rankBorderTop, rankBorderBottom, rankBorderLeft, rankBorderRight);
  addUIRect(rankBox, 3, 3, 28, 1, U.receiptShadow, 0.7);
  addUIRect(rankBox, 3, 24, 28, 1, U.receiptShadow, 0.7);
  addUIRect(rankBox, 3, 3, 1, 22, U.receiptShadow, 0.55);
  addUIRect(rankBox, 30, 3, 1, 22, U.receiptShadow, 0.55);

  const rankLabel = createPixelTextLine(font, 8, 1, U.receiptInk);
  rankLabel.setPosition(132, 88);
  rankLabel.setText('RANK', U.receiptInk);
  receiptRoot.addChild(rankLabel.container);

  const rankLetter = createPixelTextLine(font, 1, 3, U.receiptInk);
  rankLetter.setPosition(0, 0);
  rankLetter.setCentered('C', 331, U.receiptInk);
  rankLetter.setPosition(331 - font.measure('C', 3) / 2, 83);
  receiptRoot.addChild(rankLetter.container);

  const receiptUptime = createPixelTextLine(font, 28, 1, U.receiptInk);
  receiptUptime.setPosition(132, 112);
  receiptRoot.addChild(receiptUptime.container);
  const receiptLatency = createPixelTextLine(font, 28, 1, U.receiptInk);
  receiptLatency.setPosition(132, 122);
  receiptRoot.addChild(receiptLatency.container);
  const receiptDowntime = createPixelTextLine(font, 30, 1, U.receiptInk);
  receiptDowntime.setPosition(132, 132);
  receiptRoot.addChild(receiptDowntime.container);
  const receiptDamage = createPixelTextLine(font, 32, 1, U.receiptInk);
  receiptDamage.setPosition(132, 142);
  receiptRoot.addChild(receiptDamage.container);

  const receiptCounts1 = createPixelTextLine(font, 34, 1, U.receiptInk);
  receiptCounts1.setPosition(132, 160);
  receiptRoot.addChild(receiptCounts1.container);
  const receiptCounts2 = createPixelTextLine(font, 34, 1, U.receiptInk);
  receiptCounts2.setPosition(132, 170);
  receiptRoot.addChild(receiptCounts2.container);
  const receiptCounts3 = createPixelTextLine(font, 24, 1, U.receiptInk);
  receiptCounts3.setPosition(132, 180);
  receiptRoot.addChild(receiptCounts3.container);

  const receiptPrompt = createPixelTextLine(font, 36, 1, U.receiptInk);
  receiptPrompt.setPosition(0, 196);
  receiptPrompt.setText('ENTER / A / CLICK - RESTART', U.receiptInk);
  receiptRoot.addChild(receiptPrompt.container);
  const receiptFooter = createPixelTextLine(font, 32, 1, U.receiptShadow);
  receiptFooter.setPosition(0, 206);
  receiptFooter.setText('R  RESET ROOM  //  THERMAL', U.receiptShadow);
  receiptRoot.addChild(receiptFooter.container);

  // -------------------------------------------------------------------------
  // Cached update state
  // -------------------------------------------------------------------------
  let lastHp = -1;
  let lastArmor = -1;
  let lastHpBarW = -1;
  let lastArmorPips = -1;
  let lastHpColor = -1;
  let lastClogState = '';
  let lastWeapon = '';
  let lastUptime = -1;
  let lastLatency = -1;
  let lastDowntime = -1;
  let lastTimeSec = -1;
  let lastToast = false;
  let lastInteractPrompt = false;
  let shownReceipt: ReceiptSnapshot | null = null;
  let shownReceiptTick = -1;
  let destroyed = false;

  const updateReceipt = (receipt: ReceiptSnapshot): void => {
    if (receipt === shownReceipt && receipt.tick === shownReceiptTick) return;
    shownReceipt = receipt;
    shownReceiptTick = receipt.tick;

    receiptTitle.setCentered('MACHINENSTUERMER', 240, U.receiptInk);
    receiptSubtitle.setCentered('DOWNTIME RECEIPT', 240, U.receiptInk);
    receiptMeta.setCentered(`ROOM ${receipt.roomId.toUpperCase()}  //  TIME ${formatElapsed(receipt.elapsedMs)}`, 240, U.receiptInk);
    const rankColor =
      receipt.rank === 'S' ? U.accentDanger : receipt.rank === 'A' ? U.accentWarn : U.receiptInk;
    rankLetter.setCentered(receipt.rank, 331, rankColor);
    rankLetter.setPosition(331 - font.measure(receipt.rank, 3) / 2, 83);
    receiptUptime.setText(`UPTIME: ${Math.round(receipt.uptimePct)}%`, U.receiptInk);
    receiptLatency.setText(`LATENCY: ${receipt.systemLatencyMs} MS`, U.receiptInk);
    receiptDowntime.setText(`DOWNTIME: €${receipt.downtimeCreated}`, U.receiptInk);
    receiptDamage.setText(`EST DAMAGE: €${receipt.estimatedDamageEur}`, U.receiptInk);
    receiptCounts1.setText(`CRATES ${receipt.cratesDestroyed}   TURRETS ${receipt.turretsDestroyed}`, U.receiptInk);
    receiptCounts2.setText(`GEARS ${receipt.gearsDestroyed}   YANKED ${receipt.yankedTargets}`, U.receiptInk);
    receiptCounts3.setText(`DEATHS ${receipt.deaths}`, U.receiptInk);
    receiptPrompt.setCentered('ENTER / A / CLICK - RESTART', 240, U.receiptInk);
    receiptFooter.setCentered('R  RESET ROOM  //  THERMAL', 240, U.receiptShadow);
  };

  return {
    root,

    update(world: WorldState): void {
      if (destroyed) return;
      const player = world.player;
      const stats = world.stats;

      // HP + armor text and bars.
      const hp = Math.max(0, Math.ceil(player.health));
      const hpColor = hp <= 25 ? U.accentDanger : hp <= 50 ? U.accentWarn : U.accentGood;
      if (hp !== lastHp || hpColor !== lastHpColor) {
        lastHp = hp;
        lastHpColor = hpColor;
        hpText.setText(`HP ${hp}`, hpColor);
        hpBarFill.tint = hpColor;
      }
      const hpRatio = player.maxHealth > 0 ? Math.max(0, Math.min(1, player.health / player.maxHealth)) : 0;
      const hpBarWNow = Math.max(0, Math.round(barW * hpRatio));
      if (hpBarWNow !== lastHpBarW) {
        lastHpBarW = hpBarWNow;
        hpBarFill.width = Math.max(1, hpBarWNow);
        hpBarFill.visible = hpBarWNow > 0;
      }

      const armor = Math.max(0, Math.round(player.armor));
      if (armor !== lastArmor) {
        lastArmor = armor;
        armorText.setText(`ARMOR ${armor}`, armor > 0 ? P.snowShadow : U.textDim);
      }
      const pipsOn = Math.max(0, Math.min(10, Math.ceil(armor / 10)));
      if (pipsOn !== lastArmorPips) {
        lastArmorPips = pipsOn;
        for (let i = 0; i < armorPips.length; i++) {
          const pip = armorPips[i];
          if (!pip) continue;
          pip.visible = i < pipsOn;
          pip.tint = i >= 7 ? A.snowIce : A.snowBlue;
        }
      }

      if (player.weapon !== lastWeapon) {
        lastWeapon = player.weapon;
        weaponText.setText(weaponLabel(player.weapon), U.accentWarn);
      }
      if (player.clogState !== lastClogState) {
        lastClogState = player.clogState;
        const info = clogLabel(player.clogState);
        clogText.setText(info.text, info.color);
      }

      // Live score readouts.
      const uptime = Math.round(computeUptimePct(stats));
      if (uptime !== lastUptime) {
        lastUptime = uptime;
        uptimeText.setText(`UPTIME ${uptime}%`, U.text);
      }
      const latency = computeSystemLatencyMs(stats);
      if (latency !== lastLatency) {
        lastLatency = latency;
        latencyText.setText(`LATENCY ${latency} MS`, U.textDim);
      }
      const downtime = computeDowntimeCreated(stats);
      if (downtime !== lastDowntime) {
        lastDowntime = downtime;
        downtimeText.setText(`DOWNTIME €${downtime}`, U.accentWarn);
      }
      const timeSec = Math.floor(world.time);
      if (timeSec !== lastTimeSec) {
        lastTimeSec = timeSec;
        timeText.setText(`TIME ${formatElapsed(world.time * 1000)}`, U.textDim);
      }

      // Checkpoint toast (hidden while the receipt overlay is up).
      const recentPunch =
        world.checkpoint.punched &&
        world.phase !== 'receipt' &&
        world.tick - world.checkpoint.lastPunchTick <= 90;
      if (recentPunch !== lastToast) {
        lastToast = recentPunch;
        toastRoot.visible = recentPunch;
        toastText.setVisible(recentPunch);
      }

      // Near-checkpoint interact affordance (matches sim interact radius).
      const cp = world.checkpoint;
      const nearCheckpoint =
        world.phase === 'playing' &&
        player.alive &&
        Math.hypot(player.x - cp.x, player.y - cp.y) <= CHECKPOINT_TUNING.interactRadius;
      if (nearCheckpoint !== lastInteractPrompt) {
        lastInteractPrompt = nearCheckpoint;
        interactRoot.visible = nearCheckpoint;
      }

      // Receipt overlay.
      const receipt = world.phase === 'receipt' ? world.receipt : null;
      const showReceipt = receipt !== null;
      if (showReceipt !== receiptRoot.visible) {
        receiptRoot.visible = showReceipt;
        if (!showReceipt) {
          shownReceipt = null;
          shownReceiptTick = -1;
        }
      }
      if (receipt) {
        updateReceipt(receipt);
      }
    },

    reset(): void {
      lastHp = -1;
      lastArmor = -1;
      lastHpBarW = -1;
      lastArmorPips = -1;
      lastHpColor = -1;
      lastClogState = '';
      lastWeapon = '';
      lastUptime = -1;
      lastLatency = -1;
      lastDowntime = -1;
      lastTimeSec = -1;
      lastToast = false;
      toastRoot.visible = false;
      toastText.setVisible(false);
      lastInteractPrompt = false;
      interactRoot.visible = false;
      receiptRoot.visible = false;
      shownReceipt = null;
      shownReceiptTick = -1;
    },

    setDimExtent(width: number, height: number): void {
      if (destroyed) return;
      const w = Math.max(480, Number.isFinite(width) ? width : 480);
      const h = Math.max(270, Number.isFinite(height) ? height : 270);
      // HUD viewport is fit-scaled and centered on the 480x270 safe area, so
      // the full backing canvas maps to a centered rect of (w, h) in HUD-local
      // units. Pad a few logical px to absorb viewport-offset rounding.
      const pad = 8;
      setRect(dim, 240 - (w + pad) / 2, 135 - (h + pad) / 2, w + pad, h + pad);
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      root.destroy({ children: true });
    },
  };
}
