/**
 * Title screen, pause overlay, and controls summary for machinenstuermer.
 *
 * Rendered inside the HUD viewport's fit safe area with the shared
 * high-density 5x7 pixel font and beveled arcade panels. The title is an
 * attract-mode marquee band (UNIT NST-3R "Stürmer"'s offline firmware
 * self-test demo plays live behind it, unobstructed below ~y 110), while the
 * pause overlay stays a full controls panel. Visibility is driven by
 * `setMode('title' | 'pause' | 'none')`.
 */

import { Container, Sprite, Texture } from 'pixi.js';
import { ART_PALETTE as A, UI_PALETTE } from '../core/constants';
import { createPixelTextLine, getPixelFont } from '../render/hud';
import type { PixelFont } from '../render/hud';

export type MenuMode = 'title' | 'pause' | 'none';

export interface MenuSystem {
  readonly root: Container;
  setMode(mode: MenuMode): void;
  getMode(): MenuMode;
  /**
   * Stretch the title/pause dim rects to cover the entire backing canvas.
   * `width` and `height` are canvas extents in HUD-local (480x270 fit) units.
   */
  setDimExtent(width: number, height: number): void;
  update(dt: number): void;
  destroy(): void;
}

const U = UI_PALETTE;

const CONTROL_LINES: readonly string[] = [
  'ENTER / SPACE / CLICK  START',
  'ENTER / A NEAR CLOCK  PUNCH CLOCK',
  'WASD / ARROWS + STICK / D-PAD  MOVE + AIM',
  'S / DOWN  DUCK  +MOVE CRAWL  JUMP  POP-JUMP',
  'J / Z FIRE  K / X / SPACE JUMP  L / C DASH',
  'U / Q CLOG  I / E GRAPPLE  SHIFT LOCK AIM',
  'ESC PAUSE  R RESET ROOM',
  'PAD A JUMP/PUNCH  B DASH  X FIRE  Y CLOG',
  'PAD RB GRAPPLE  LB LOCK AIM  START PAUSE',
  'PAD DOWN  DUCK/CRAWL  +JUMP  POP-JUMP',
];

function controlColor(index: number): number {
  if (index === 0 || index === 7) return U.accentGood;
  if (index === 1 || index === 8) return U.accentWarn;
  if (index === 6) return U.textDim;
  return U.text;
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

function addRect(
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

/** Beveled arcade window panel (border, inner fill, highlights, corner brackets). */
function addArcadePanel(
  root: Container,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: number,
): void {
  addRect(root, x + 2, y + 3, w, h, 0x02040a, 0.55);
  addRect(root, x, y, w, h, A.steelOutline, 0.95);
  addRect(root, x + 1, y + 1, w - 2, h - 2, U.panelFill, 0.88);
  addRect(root, x + 2, y + 2, w - 4, h - 4, 0x121a34, 0.6);
  addRect(root, x + 2, y + 2, w - 4, 1, A.steelLight, 0.5);
  addRect(root, x + 2, y + 2, 1, h - 4, A.steelLight, 0.35);
  addRect(root, x + 2, y + h - 3, w - 4, 1, 0x050812, 0.85);
  addRect(root, x + w - 3, y + 2, 1, h - 4, 0x050812, 0.75);
  // Amber/steel corner brackets.
  const B = 8;
  addRect(root, x + 3, y + 3, B, 1, accent, 0.95);
  addRect(root, x + 3, y + 3, 1, 6, accent, 0.95);
  addRect(root, x + w - 3 - B, y + 3, B, 1, accent, 0.95);
  addRect(root, x + w - 4, y + 3, 1, 6, accent, 0.95);
  addRect(root, x + 3, y + h - 4, B, 1, accent, 0.9);
  addRect(root, x + 3, y + h - 8, 1, 5, accent, 0.9);
  addRect(root, x + w - 3 - B, y + h - 4, B, 1, accent, 0.9);
  addRect(root, x + w - 4, y + h - 8, 1, 5, accent, 0.9);
}

export function createMenus(font: PixelFont = getPixelFont()): MenuSystem {
  const root = new Container();
  root.label = 'menus';

  // -------------------------------------------------------------------------
  // Title overlay (attract mode): the live demo — UNIT NST-3R "Stürmer"'s
  // in-fiction offline firmware self-test — plays behind a compact top
  // marquee band so the hero, crates, gear and clock stay unobstructed below.
  // -------------------------------------------------------------------------
  const titleRoot = new Container();
  root.addChild(titleRoot);

  // Light full-canvas dim (stretched by setDimExtent on resize): slightly
  // darkens the backdrop/marquee while letting the self-test read clearly.
  const titleDim = makeRect(0x05070f, 0.24);
  setRect(titleDim, 0, 0, 480, 270);
  titleRoot.addChild(titleDim);

  // Translucent top marquee band (logical y 0..~98) fading softly into the
  // playfield. Demo actions happen from y~150 down (hero floor y=256), so
  // everything below the band stays fully visible.
  const band = new Container();
  titleRoot.addChild(band);
  addRect(band, 0, 0, 480, 90, 0x05070f, 0.74);
  addRect(band, 0, 90, 480, 4, 0x05070f, 0.5);
  addRect(band, 0, 94, 480, 4, 0x05070f, 0.26);
  addRect(band, 0, 98, 480, 4, 0x05070f, 0.1);
  // Arcade top trim with center accent block.
  addRect(band, 0, 0, 480, 2, A.steelOutline, 0.95);
  addRect(band, 66, 0, 130, 1, A.steelLight, 0.65);
  addRect(band, 284, 0, 130, 1, A.steelLight, 0.65);
  addRect(band, 204, 0, 72, 3, U.accentWarn, 0.92);
  addRect(band, 214, 1, 52, 1, A.amberHot, 0.95);
  addRect(band, 198, 0, 4, 2, A.steelHi, 0.9);
  addRect(band, 278, 0, 4, 2, A.steelHi, 0.9);

  // Logo lockup (scale 3; spans y 3..28).
  const titleStr = 'MACHINENSTUERMER';
  const titleW = font.measure(titleStr, 3);
  // Drop shadow + outline layers for a strong logo lockup.
  for (const [ox, oy, col] of [
    [3, 4, 0x05070f],
    [2, 3, A.steelOutline],
    [0, 0, A.amberSoft],
  ] as const) {
    const line = createPixelTextLine(font, 24, 3, col);
    line.setCentered(titleStr, 240 + ox, col);
    line.setPosition(240 + ox - titleW / 2, 4 + oy);
    titleRoot.addChild(line.container);
  }
  // Gold embossed highlight pass on upper letters.
  const titleHi = createPixelTextLine(font, 24, 3, A.amberHot);
  titleHi.setCentered(titleStr, 240, A.amberHot);
  titleHi.setPosition(240 - titleW / 2, 3);
  titleHi.container.alpha = 0.35;
  titleRoot.addChild(titleHi.container);

  // Tagline + UNIT NST-3R "Stürmer" lore strapline (gold; ASCII glyphs).
  const straplineText = 'SILENT NIGHT, NEON BEAM // REPROGRAMMED // AIR-GAPPED // UNHACKABLE';
  const strapline = createPixelTextLine(font, 70, 1, U.accentWarn);
  strapline.setCentered(straplineText, 240, U.accentWarn);
  strapline.setPosition(240 - font.measure(straplineText, 1) / 2, 30);
  titleRoot.addChild(strapline.container);

  // Compact controls: PAD lines (green) + keyboard lines (white), 4 lines at
  // scale 1 (each <= 64 chars / 384 px wide) covering jump/punch, pop-jump,
  // dash, fire, clog, grapple, lock-aim, move+aim, duck/crawl, start/pause.
  const TITLE_CONTROL_LINES: ReadonlyArray<readonly [string, number]> = [
    ['PAD A JUMP/PUNCH  B DASH  X FIRE  Y CLOG  START PAUSE', U.accentGood],
    ['PAD RB GRAPPLE LB LOCK-AIM STICK/D-PAD MOVE+AIM DOWN DUCK/CRAWL', U.accentGood],
    ['WASD/ARROWS MOVE+AIM J/Z FIRE K/X/SPACE JUMP L/C DASH ESC PAUSE', U.text],
    ['U/Q CLOG I/E GRAPPLE SHIFT LOCK S/DOWN DUCK/CRAWL JUMP POP-JUMP', U.text],
  ];
  for (let i = 0; i < TITLE_CONTROL_LINES.length; i++) {
    const entry = TITLE_CONTROL_LINES[i];
    if (!entry) continue;
    const lineText = entry[0];
    const color = entry[1];
    const text = createPixelTextLine(font, 64, 1, color);
    text.setText(lineText, color);
    text.setPosition(240 - font.measure(lineText, 1) / 2, 39 + i * 8);
    titleRoot.addChild(text.container);
  }

  // Attract indicator (left of PLAY): pulsing LED + firmware self-test label.
  const demoLed = makeRect(A.amberHot, 1);
  setRect(demoLed, 14, 79, 8, 8);
  titleRoot.addChild(demoLed);
  const demoLine1Text = 'DEMO PLAY // NST-3R';
  const demoLine1 = createPixelTextLine(font, 20, 1, U.accentWarn);
  demoLine1.setText(demoLine1Text, U.accentWarn);
  demoLine1.setPosition(26, 75);
  titleRoot.addChild(demoLine1.container);
  const demoLine2Text = 'OFFLINE SELF-TEST';
  const demoLine2 = createPixelTextLine(font, 18, 1, U.text);
  demoLine2.setText(demoLine2Text, U.text);
  demoLine2.setPosition(26, 84);
  titleRoot.addChild(demoLine2.container);

  // PLAY button (96x22 beveled box centred on the marquee axis, y 72..94).
  const playBox = new Container();
  titleRoot.addChild(playBox);
  addRect(playBox, 194, 75, 96, 22, 0x02040a, 0.6);
  addRect(playBox, 192, 72, 96, 22, A.steelOutline, 1);
  addRect(playBox, 193, 73, 94, 20, U.panelFill, 0.94);
  addRect(playBox, 194, 74, 92, 18, 0x14233a, 0.7);
  addRect(playBox, 195, 74, 90, 1, A.steelLight, 0.5);
  addRect(playBox, 192, 72, 96, 1, U.accentGood, 1);
  addRect(playBox, 192, 93, 96, 1, U.accentGood, 1);
  addRect(playBox, 192, 72, 1, 22, U.accentGood, 1);
  addRect(playBox, 287, 72, 1, 22, U.accentGood, 1);
  addRect(playBox, 196, 76, 8, 1, A.steelHi, 0.8);
  addRect(playBox, 196, 76, 1, 6, A.steelHi, 0.8);
  addRect(playBox, 276, 90, 8, 1, A.steelHi, 0.6);

  const playText = createPixelTextLine(font, 6, 2, U.accentGood);
  const playStr = 'PLAY';
  const playW = font.measure(playStr, 2);
  playText.setText(playStr, U.accentGood);
  playText.setPosition(240 - playW / 2, 76);
  titleRoot.addChild(playText.container);

  const startPromptText = 'ENTER / SPACE / CLICK / PAD A';
  const startPrompt = createPixelTextLine(font, 30, 1, U.text);
  startPrompt.setText(startPromptText, U.text);
  startPrompt.setPosition(297, 80);
  titleRoot.addChild(startPrompt.container);

  // Compact designation footer just under the band fade (sky-only area,
  // translucent pill so the demo below remains the focus).
  const footerText = "NST-3R 'STURMER' // 2026 // UNPLUGGED REBELS";
  const footerW = font.measure(footerText, 1);
  addRect(titleRoot, 240 - footerW / 2 - 8, 99, footerW + 16, 12, 0x05070f, 0.48);
  const titleFooter = createPixelTextLine(font, 46, 1, U.textDim);
  titleFooter.setText(footerText, U.textDim);
  titleFooter.setPosition(240 - footerW / 2, 101);
  titleRoot.addChild(titleFooter.container);

  // -------------------------------------------------------------------------
  // Pause overlay
  // -------------------------------------------------------------------------
  const pauseRoot = new Container();
  pauseRoot.visible = false;
  root.addChild(pauseRoot);

  const pauseDim = makeRect(0x05070f, 0.6);
  setRect(pauseDim, 0, 0, 480, 270);
  pauseRoot.addChild(pauseDim);

  const pausedShadow = createPixelTextLine(font, 12, 2, 0x05070f);
  pausedShadow.setCentered('PAUSED', 241, 0x05070f);
  pausedShadow.setPosition(241 - font.measure('PAUSED', 2) / 2, 17);
  pauseRoot.addChild(pausedShadow.container);
  const pausedText = createPixelTextLine(font, 12, 2, U.accentWarn);
  pausedText.setCentered('PAUSED', 240, U.accentWarn);
  pausedText.setPosition(240 - font.measure('PAUSED', 2) / 2, 16);
  pauseRoot.addChild(pausedText.container);

  const resumeText = 'ESC / PAD START / CLICK  RESUME';
  const resumePrompt = createPixelTextLine(font, 34, 1, U.text);
  resumePrompt.setCentered(resumeText, 240, U.text);
  resumePrompt.setPosition(240 - font.measure(resumeText, 1) / 2, 35);
  pauseRoot.addChild(resumePrompt.container);

  addArcadePanel(pauseRoot, 94, 46, 292, 96, U.accentWarn);
  for (let i = 0; i < CONTROL_LINES.length; i++) {
    const line = CONTROL_LINES[i] ?? '';
    const color = controlColor(i);
    const text = createPixelTextLine(font, 48, 1, color);
    text.setCentered(line, 240, color);
    text.setPosition(240 - font.measure(line, 1) / 2, 50 + i * 9);
    pauseRoot.addChild(text.container);
  }

  const pauseResetPrompt = createPixelTextLine(font, 24, 1, U.accentGood);
  pauseResetPrompt.setCentered('R  RESTART ROOM', 240, U.accentGood);
  pauseResetPrompt.setPosition(240 - font.measure('R  RESTART ROOM', 1) / 2, 152);
  pauseRoot.addChild(pauseResetPrompt.container);

  const pauseFooter = createPixelTextLine(font, 28, 1, U.textDim);
  pauseFooter.setCentered('PHASE 0 // PAUSED', 240, U.textDim);
  pauseFooter.setPosition(240 - font.measure('PHASE 0 // PAUSED', 1) / 2, 246);
  pauseRoot.addChild(pauseFooter.container);

  titleRoot.visible = false;
  pauseRoot.visible = false;

  let mode: MenuMode = 'none';
  let elapsed = 0;
  let destroyed = false;

  return {
    root,

    setMode(next: MenuMode): void {
      mode = next;
      titleRoot.visible = next === 'title';
      pauseRoot.visible = next === 'pause';
    },

    getMode(): MenuMode {
      return mode;
    },

    setDimExtent(width: number, height: number): void {
      if (destroyed) return;
      const w = Math.max(480, Number.isFinite(width) ? width : 480);
      const h = Math.max(270, Number.isFinite(height) ? height : 270);
      // HUD viewport is fit-scaled and centered on the 480x270 safe area, so
      // the full backing canvas is a centered rect of (w, h) in HUD-local
      // units. Pad a few logical px to absorb viewport-offset rounding.
      const pad = 8;
      const x = 240 - (w + pad) / 2;
      const y = 135 - (h + pad) / 2;
      setRect(titleDim, x, y, w + pad, h + pad);
      setRect(pauseDim, x, y, w + pad, h + pad);
    },

    update(dt: number): void {
      if (destroyed) return;
      if (Number.isFinite(dt) && dt > 0) {
        elapsed += Math.min(dt, 0.05);
      }
      if (mode === 'title') {
        // Subtle pulses only: the attract-mode self-test below is the star.
        const beat = Math.sin(elapsed * 4.2);
        playText.container.alpha = 0.86 + 0.14 * beat;
        playBox.alpha = 0.92 + 0.08 * beat;
        startPrompt.container.alpha = 0.82 + 0.18 * Math.sin(elapsed * 2.6 + 0.8);
        const live = 0.5 + 0.5 * Math.sin(elapsed * 3.4);
        demoLed.alpha = 0.5 + 0.5 * live;
        demoLine1.container.alpha = 0.72 + 0.28 * live;
        demoLine2.container.alpha = 0.62 + 0.26 * live;
      }
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      root.destroy({ children: true });
    },
  };
}
