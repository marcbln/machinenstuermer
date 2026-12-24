/**
 * Title screen, pause overlay, and controls summary for machinenstuermer.
 *
 * Rendered inside PixiJS with the shared 5x7 pixel font (no system fonts,
 * no DOM overlays). The root container is added to the renderer's HUD layer by
 * main.ts; visibility is driven by `setMode('title' | 'pause' | 'none')`.
 */

import { Container, Sprite, Texture } from 'pixi.js';
import { UI_PALETTE } from '../core/constants';
import { createPixelTextLine, getPixelFont } from '../render/hud';
import type { PixelFont } from '../render/hud';

export type MenuMode = 'title' | 'pause' | 'none';

export interface MenuSystem {
  readonly root: Container;
  setMode(mode: MenuMode): void;
  getMode(): MenuMode;
  update(dt: number): void;
  destroy(): void;
}

const U = UI_PALETTE;

const CONTROL_LINES: readonly string[] = [
  'ENTER / SPACE / CLICK  START',
  'ENTER NEAR PUNCH CLOCK  PUNCH',
  'WASD / ARROWS  MOVE + 8-WAY AIM',
  'J / Z  FIRE PILE-DRIVER',
  'K / X / SPACE  JUMP',
  'L / C  DASH / DEFLECT',
  'U / Q  THROW IRON CLOG',
  'I / E  GRAPPLE CHAIN',
  'SHIFT  LOCK AIM',
  'ESC  PAUSE   R  RESET ROOM',
];

function controlColor(index: number): number {
  if (index === 0) return U.accentGood;
  if (index === 1) return U.accentWarn;
  if (index === CONTROL_LINES.length - 1) return U.textDim;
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

function addPanel(root: Container, x: number, y: number, w: number, h: number): void {
  const bg = makeRect(U.panelFill, 0.84);
  setRect(bg, x, y, w, h);
  root.addChild(bg);
  const top = makeRect(U.panelStroke, 0.9);
  setRect(top, x, y, w, 1);
  const bottom = makeRect(U.panelStroke, 0.9);
  setRect(bottom, x, y + h - 1, w, 1);
  const left = makeRect(U.panelStroke, 0.9);
  setRect(left, x, y, 1, h);
  const right = makeRect(U.panelStroke, 0.9);
  setRect(right, x + w - 1, y, 1, h);
  root.addChild(top, bottom, left, right);
}

export function createMenus(font: PixelFont = getPixelFont()): MenuSystem {
  const root = new Container();
  root.label = 'menus';

  // -------------------------------------------------------------------------
  // Title overlay
  // -------------------------------------------------------------------------
  const titleRoot = new Container();
  root.addChild(titleRoot);

  const titleDim = makeRect(0x0b1021, 0.56);
  setRect(titleDim, 0, 0, 480, 270);
  titleRoot.addChild(titleDim);

  const titleShadow = createPixelTextLine(font, 24, 2, U.panelFill);
  titleShadow.setCentered('MACHINENSTUERMER', 240, U.panelFill);
  titleShadow.setPosition(240 - font.measure('MACHINENSTUERMER', 2) / 2 + 1, 19);
  titleRoot.addChild(titleShadow.container);

  const titleText = createPixelTextLine(font, 24, 2, U.text);
  titleText.setCentered('MACHINENSTUERMER', 240, U.text);
  titleText.setPosition(240 - font.measure('MACHINENSTUERMER', 2) / 2, 18);
  titleRoot.addChild(titleText.container);

  const subtitle = createPixelTextLine(font, 32, 1, U.accentWarn);
  subtitle.setCentered('SILENT NIGHT, NEON BEAM', 240, U.accentWarn);
  subtitle.setPosition(240 - font.measure('SILENT NIGHT, NEON BEAM', 1) / 2, 36);
  titleRoot.addChild(subtitle.container);

  const subSubtitle = createPixelTextLine(font, 36, 1, U.textDim);
  subSubtitle.setCentered('KINETIC GRAYBOX PROTOTYPE // PHASE 0', 240, U.textDim);
  subSubtitle.setPosition(240 - font.measure('KINETIC GRAYBOX PROTOTYPE // PHASE 0', 1) / 2, 46);
  titleRoot.addChild(subSubtitle.container);

  addPanel(titleRoot, 94, 58, 292, 100);
  for (let i = 0; i < CONTROL_LINES.length; i++) {
    const line = CONTROL_LINES[i] ?? '';
    const color = controlColor(i);
    const text = createPixelTextLine(font, 36, 1, color);
    text.setCentered(line, 240, color);
    text.setPosition(240 - font.measure(line, 1) / 2, 64 + i * 9);
    titleRoot.addChild(text.container);
  }

  // PLAY button box + prompt.
  const playBox = new Container();
  titleRoot.addChild(playBox);
  const playBg = makeRect(U.panelFill, 0.88);
  setRect(playBg, 176, 166, 128, 38);
  playBox.addChild(playBg);
  const playBorderTop = makeRect(U.accentGood, 1);
  setRect(playBorderTop, 176, 166, 128, 1);
  const playBorderBottom = makeRect(U.accentGood, 1);
  setRect(playBorderBottom, 176, 203, 128, 1);
  const playBorderLeft = makeRect(U.accentGood, 1);
  setRect(playBorderLeft, 176, 166, 1, 38);
  const playBorderRight = makeRect(U.accentGood, 1);
  setRect(playBorderRight, 303, 166, 1, 38);
  playBox.addChild(playBorderTop, playBorderBottom, playBorderLeft, playBorderRight);

  const playText = createPixelTextLine(font, 6, 3, U.accentGood);
  playText.setCentered('PLAY', 240, U.accentGood);
  playText.setPosition(240 - font.measure('PLAY', 3) / 2, 175);
  titleRoot.addChild(playText.container);

  const startPrompt = createPixelTextLine(font, 34, 1, U.text);
  startPrompt.setCentered('ENTER / SPACE / CLICK TO START', 240, U.text);
  startPrompt.setPosition(240 - font.measure('ENTER / SPACE / CLICK TO START', 1) / 2, 216);
  titleRoot.addChild(startPrompt.container);

  const titleFooter = createPixelTextLine(font, 32, 1, U.textDim);
  titleFooter.setCentered('2026 // UNPLUGGED REBELS', 240, U.textDim);
  titleFooter.setPosition(240 - font.measure('2026 // UNPLUGGED REBELS', 1) / 2, 248);
  titleRoot.addChild(titleFooter.container);

  // -------------------------------------------------------------------------
  // Pause overlay
  // -------------------------------------------------------------------------
  const pauseRoot = new Container();
  pauseRoot.visible = false;
  root.addChild(pauseRoot);

  const pauseDim = makeRect(0x0b1021, 0.6);
  setRect(pauseDim, 0, 0, 480, 270);
  pauseRoot.addChild(pauseDim);

  const pausedText = createPixelTextLine(font, 12, 2, U.accentWarn);
  pausedText.setCentered('PAUSED', 240, U.accentWarn);
  pausedText.setPosition(240 - font.measure('PAUSED', 2) / 2, 24);
  pauseRoot.addChild(pausedText.container);

  const resumePrompt = createPixelTextLine(font, 30, 1, U.text);
  resumePrompt.setCentered('ESC OR CLICK TO RESUME', 240, U.text);
  resumePrompt.setPosition(240 - font.measure('ESC OR CLICK TO RESUME', 1) / 2, 42);
  pauseRoot.addChild(resumePrompt.container);

  addPanel(pauseRoot, 94, 54, 292, 100);
  for (let i = 0; i < CONTROL_LINES.length; i++) {
    const line = CONTROL_LINES[i] ?? '';
    const color = controlColor(i);
    const text = createPixelTextLine(font, 36, 1, color);
    text.setCentered(line, 240, color);
    text.setPosition(240 - font.measure(line, 1) / 2, 60 + i * 9);
    pauseRoot.addChild(text.container);
  }

  const pauseResetPrompt = createPixelTextLine(font, 24, 1, U.accentGood);
  pauseResetPrompt.setCentered('R  RESTART ROOM', 240, U.accentGood);
  pauseResetPrompt.setPosition(240 - font.measure('R  RESTART ROOM', 1) / 2, 168);
  pauseRoot.addChild(pauseResetPrompt.container);

  const pauseFooter = createPixelTextLine(font, 28, 1, U.textDim);
  pauseFooter.setCentered('PHASE 0 // PAUSED', 240, U.textDim);
  pauseFooter.setPosition(240 - font.measure('PHASE 0 // PAUSED', 1) / 2, 248);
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

    update(dt: number): void {
      if (destroyed) return;
      if (Number.isFinite(dt) && dt > 0) {
        elapsed += Math.min(dt, 0.05);
      }
      if (mode === 'title') {
        const pulse = 0.78 + 0.22 * Math.sin(elapsed * 4.2);
        playText.container.alpha = pulse;
        playBox.alpha = 0.86 + 0.14 * Math.sin(elapsed * 4.2);
        startPrompt.container.alpha = 0.82 + 0.18 * Math.sin(elapsed * 2.6 + 0.8);
      }
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      root.destroy({ children: true });
    },
  };
}
