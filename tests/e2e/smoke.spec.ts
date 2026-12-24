/**
 * machinenstuermer Phase 0 — Playwright headless smoke test (T802).
 *
 * Covers the Phase 0 verification loop from ai-docs/tech.md §7:
 * - zero console.error / pageerror events across the whole session
 * - 480x270 canvas, crisp pixelated integer scaling, centered letterbox, no scroll
 * - title -> Enter start -> gameplay inputs (move/jump/fire/dash/clog/grapple)
 * - visible simulation response (decoded PNG pixel diffs + receipt paper detect)
 * - punch-clock receipt reachable by running right, then reset with R
 * - click-to-start on a fresh load
 * - screenshots saved under test-results/screenshots/
 */

import { test, expect } from 'playwright/test';
import type { Page } from 'playwright/test';
import { decodePng, nonUniformBlockRatio, pixelDiffRatio } from './png';
import type { DecodedImage, Region } from './png';

const SCREENSHOT_DIR = new URL('../../test-results/screenshots/', import.meta.url).pathname;
const VIEW_W = 480;
const VIEW_H = 270;
const PAGE_W = 1280;
const PAGE_H = 720;

// Receipt paper geometry in logical canvas pixels (src/render/hud.ts receipt panel).
const RECEIPT_X = 122;
const RECEIPT_Y = 26;
const RECEIPT_W = 236;
const RECEIPT_H = 214;

interface ErrorLog {
  consoleErrors: string[];
  pageErrors: string[];
}

interface CanvasInfo {
  width: number;
  height: number;
  cssWidth: number;
  cssHeight: number;
  inlineWidth: string;
  inlineHeight: string;
  rect: { x: number; y: number; width: number; height: number };
  imageRendering: string;
  innerWidth: number;
  innerHeight: number;
  scrollWidth: number;
  scrollHeight: number;
  bodyScrollWidth: number;
  bodyScrollHeight: number;
  scrollX: number;
  scrollY: number;
  bodyBackground: string;
  htmlBackground: string;
  hostBackground: string;
  canvasCount: number;
}

function attachErrorCollectors(page: Page): ErrorLog {
  const log: ErrorLog = { consoleErrors: [], pageErrors: [] };
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      log.consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    log.pageErrors.push(err.stack ?? err.message ?? String(err));
  });
  return log;
}

function expectZeroErrors(errors: ErrorLog): void {
  expect(
    errors.pageErrors,
    `pageerror events:\n${errors.pageErrors.join('\n---\n')}`,
  ).toEqual([]);
  expect(
    errors.consoleErrors,
    `console.error events:\n${errors.consoleErrors.join('\n---\n')}`,
  ).toEqual([]);
}

async function waitForPaint(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolve());
        });
      }),
  );
}

async function readCanvasInfo(page: Page): Promise<CanvasInfo> {
  const info = await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('#game canvas');
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const style = getComputedStyle(canvas);
    const bodyStyle = getComputedStyle(document.body);
    const htmlStyle = getComputedStyle(document.documentElement);
    const host = document.querySelector<HTMLElement>('#game');
    const hostStyle = host ? getComputedStyle(host) : null;
    return {
      width: canvas.width,
      height: canvas.height,
      cssWidth: rect.width,
      cssHeight: rect.height,
      inlineWidth: canvas.style.width,
      inlineHeight: canvas.style.height,
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      imageRendering: style.imageRendering,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      bodyScrollWidth: document.body.scrollWidth,
      bodyScrollHeight: document.body.scrollHeight,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      bodyBackground: bodyStyle.backgroundColor,
      htmlBackground: htmlStyle.backgroundColor,
      hostBackground: hostStyle?.backgroundColor ?? '',
      canvasCount: document.querySelectorAll('canvas').length,
    };
  });
  if (!info) {
    throw new Error('readCanvasInfo: #game canvas not found');
  }
  return info;
}

async function assertNoScroll(page: Page, label: string): Promise<void> {
  const state = await page.evaluate(() => ({
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    scrollWidth: document.documentElement.scrollWidth,
    scrollHeight: document.documentElement.scrollHeight,
    bodyScrollWidth: document.body.scrollWidth,
    bodyScrollHeight: document.body.scrollHeight,
  }));
  expect(state.scrollX, `${label}: window.scrollX`).toBe(0);
  expect(state.scrollY, `${label}: window.scrollY`).toBe(0);
  expect(state.scrollWidth, `${label}: documentElement.scrollWidth`).toBeLessThanOrEqual(
    state.innerWidth,
  );
  expect(state.scrollHeight, `${label}: documentElement.scrollHeight`).toBeLessThanOrEqual(
    state.innerHeight,
  );
  expect(state.bodyScrollWidth, `${label}: body.scrollWidth`).toBeLessThanOrEqual(
    state.innerWidth,
  );
  expect(state.bodyScrollHeight, `${label}: body.scrollHeight`).toBeLessThanOrEqual(
    state.innerHeight,
  );
}

async function grab(page: Page, name: string): Promise<Uint8Array> {
  const buffer: Uint8Array = await page.screenshot({ path: `${SCREENSHOT_DIR}${name}` });
  return buffer;
}

async function grabDecoded(page: Page, name: string): Promise<DecodedImage> {
  const buffer = await grab(page, name);
  return decodePng(buffer);
}

async function screenshotDecoded(page: Page): Promise<DecodedImage> {
  const buffer: Uint8Array = await page.screenshot();
  return decodePng(buffer);
}

async function waitForCanvasDiff(
  page: Page,
  region: Region,
  baseline: DecodedImage,
  minRatio: number,
  timeoutMs: number,
): Promise<{ image: DecodedImage; ratio: number }> {
  let latest = baseline;
  let ratio = 0;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await page.waitForTimeout(250);
    latest = await screenshotDecoded(page);
    ratio = pixelDiffRatio(baseline, latest, region);
    if (ratio >= minRatio) break;
  }
  return { image: latest, ratio };
}

/**
 * Fraction of bright cream receipt-paper pixels inside the logical receipt
 * panel area. Gameplay/title have ~0-5%, the receipt overlay has ~90%+, so
 * this detects the receipt independently of ambient parallax/snow animation.
 */
function receiptPaperRatio(image: DecodedImage, canvasRect: Region, scale: number): number {
  const x0 = Math.round(canvasRect.x + RECEIPT_X * scale);
  const y0 = Math.round(canvasRect.y + RECEIPT_Y * scale);
  const w = Math.round(RECEIPT_W * scale);
  const h = Math.round(RECEIPT_H * scale);
  let bright = 0;
  let total = 0;
  for (let y = y0; y < y0 + h; y++) {
    if (y < 0 || y >= image.height) continue;
    for (let x = x0; x < x0 + w; x++) {
      if (x < 0 || x >= image.width) continue;
      const i = (y * image.width + x) * 4;
      const r = image.data[i] ?? 0;
      const g = image.data[i + 1] ?? 0;
      const b = image.data[i + 2] ?? 0;
      if (r > 180 && g > 160 && b > 120) bright += 1;
      total += 1;
    }
  }
  return total === 0 ? 0 : bright / total;
}

/** Fraction of bright cream receipt-paper pixels across an entire clipped image. */
function brightPixelRatio(image: DecodedImage): number {
  let bright = 0;
  let total = 0;
  for (let i = 0; i < image.data.length; i += 4) {
    const r = image.data[i] ?? 0;
    const g = image.data[i + 1] ?? 0;
    const b = image.data[i + 2] ?? 0;
    if (r > 180 && g > 160 && b > 120) bright += 1;
    total += 1;
  }
  return total === 0 ? 0 : bright / total;
}

/**
 * Fraction of bright HUD accent-green pixels (accentGood #39ff9c) in a
 * clipped image. Used to detect the `ENTER - PUNCH CLOCK` prompt panel, whose
 * green text/borders sit in an otherwise green-free part of the scene/HUD.
 */
function greenPixelRatio(image: DecodedImage): number {
  let green = 0;
  let total = 0;
  for (let i = 0; i < image.data.length; i += 4) {
    const r = image.data[i] ?? 0;
    const g = image.data[i + 1] ?? 0;
    const b = image.data[i + 2] ?? 0;
    if (g > 180 && g - r > 60 && g - b > 30 && b > 60) green += 1;
    total += 1;
  }
  return total === 0 ? 0 : green / total;
}

function toClip(region: Region): { x: number; y: number; width: number; height: number } {
  return { x: region.x, y: region.y, width: region.w, height: region.h };
}

async function grabClipDecoded(
  page: Page,
  region: Region,
  savePath?: string,
): Promise<DecodedImage> {
  const clip = toClip(region);
  const buffer: Uint8Array = savePath
    ? await page.screenshot({ clip, path: savePath })
    : await page.screenshot({ clip });
  return decodePng(buffer);
}

async function promptVisible(
  page: Page,
  promptRegion: Region,
  savePath?: string,
): Promise<{ visible: boolean; ratio: number }> {
  const image = await grabClipDecoded(page, promptRegion, savePath);
  const ratio = greenPixelRatio(image);
  return { visible: ratio >= 0.01, ratio };
}

async function pollReceiptClip(
  page: Page,
  receiptRegion: Region,
  expectPresent: boolean,
  timeoutMs: number,
): Promise<{ ratio: number; matched: boolean }> {
  const deadline = Date.now() + timeoutMs;
  let ratio = 0;
  while (Date.now() < deadline) {
    const image = await grabClipDecoded(page, receiptRegion);
    ratio = brightPixelRatio(image);
    const matched = expectPresent ? ratio >= 0.5 : ratio <= 0.15;
    if (matched) return { ratio, matched: true };
    await page.waitForTimeout(150);
  }
  return { ratio, matched: false };
}

async function holdKey(page: Page, key: string, ms: number): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}

async function tapKey(page: Page, key: string, downMs = 90): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForTimeout(downMs);
  await page.keyboard.up(key);
}

test('boots to title, starts with Enter, plays, reaches receipt, resets, zero errors', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = attachErrorCollectors(page);
  const annotations = test.info().annotations;

  // -------------------------------------------------------------------------
  // Load and wait for Pixi canvas + first painted frames.
  // -------------------------------------------------------------------------
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const canvas = page.locator('#game canvas');
  await expect(canvas).toHaveCount(1, { timeout: 30_000 });
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  await waitForPaint(page);
  await page.waitForTimeout(1000);

  // -------------------------------------------------------------------------
  // Canvas pixel discipline: 480x270 internal, crisp integer CSS scale,
  // centered letterbox on black, no interpolation, no page scroll.
  // -------------------------------------------------------------------------
  const info = await readCanvasInfo(page);
  expect(info.width, 'canvas backing width').toBe(VIEW_W);
  expect(info.height, 'canvas backing height').toBe(VIEW_H);
  expect(info.imageRendering, 'computed image-rendering').toMatch(
    /^(pixelated|crisp-edges)$/,
  );
  expect(Number.isInteger(info.cssWidth), 'integer CSS width').toBe(true);
  expect(Number.isInteger(info.cssHeight), 'integer CSS height').toBe(true);
  expect(info.cssWidth, 'CSS width matches inline style').toBe(
    Number.parseFloat(info.inlineWidth),
  );
  expect(info.cssHeight, 'CSS height matches inline style').toBe(
    Number.parseFloat(info.inlineHeight),
  );
  const scale = info.cssWidth / VIEW_W;
  expect(Number.isInteger(scale), `CSS scale ${scale} must be an integer`).toBe(true);
  expect(scale, 'CSS scale').toBeGreaterThanOrEqual(1);
  expect(info.cssWidth, 'CSS width is 480 * scale').toBe(VIEW_W * scale);
  expect(info.cssHeight, 'CSS height is 270 * scale').toBe(VIEW_H * scale);
  expect(info.cssWidth * 9, '16:9 aspect').toBe(info.cssHeight * 16);
  expect(info.rect.x, 'horizontally centered').toBeCloseTo((PAGE_W - info.cssWidth) / 2, 0);
  expect(info.rect.y, 'vertically centered').toBeCloseTo((PAGE_H - info.cssHeight) / 2, 0);
  expect(info.bodyBackground, 'black letterbox background').toBe('rgb(0, 0, 0)');
  expect(info.htmlBackground, 'black html background').toBe('rgb(0, 0, 0)');
  expect(info.hostBackground, 'black host background').toBe('rgb(0, 0, 0)');
  await assertNoScroll(page, 'initial load');
  annotations.push({
    type: 'canvas',
    description: `internal=${info.width}x${info.height} css=${info.cssWidth}x${info.cssHeight} scale=${scale}x image-rendering=${info.imageRendering} rect=(${info.rect.x},${info.rect.y})`,
  });

  const canvasRegion: Region = {
    x: Math.round(info.rect.x),
    y: Math.round(info.rect.y),
    w: Math.round(info.rect.width),
    h: Math.round(info.rect.height),
  };
  // HUD prompt panel `ENTER - PUNCH CLOCK` (logical x 170..310, y 248..263).
  const promptRegion: Region = {
    x: Math.round(canvasRegion.x + 170 * scale),
    y: Math.round(canvasRegion.y + 248 * scale),
    w: Math.round(140 * scale),
    h: Math.round(15 * scale),
  };
  const receiptRegion: Region = {
    x: Math.round(canvasRegion.x + RECEIPT_X * scale),
    y: Math.round(canvasRegion.y + RECEIPT_Y * scale),
    w: Math.round(RECEIPT_W * scale),
    h: Math.round(RECEIPT_H * scale),
  };

  // -------------------------------------------------------------------------
  // Title screen screenshot + crisp-scaling pixel proof (uniform scale-blocks).
  // -------------------------------------------------------------------------
  const titleImg = await grabDecoded(page, '01-title.png');
  expect(titleImg.width).toBe(PAGE_W);
  expect(titleImg.height).toBe(PAGE_H);
  const crisp = nonUniformBlockRatio(titleImg, canvasRegion, scale);
  annotations.push({
    type: 'crispness',
    description: `non-uniform ${scale}x${scale} blocks: ${crisp.nonUniform}/${crisp.total} (${(crisp.ratio * 100).toFixed(4)}%)`,
  });
  expect(crisp.total, 'scale blocks counted').toBeGreaterThan(0);
  expect(
    crisp.ratio,
    `nearest-neighbor scaling expected uniform ${scale}x${scale} blocks, got ${crisp.nonUniform}/${crisp.total} non-uniform`,
  ).toBeLessThanOrEqual(0.005);

  // -------------------------------------------------------------------------
  // Start with Enter; verify the visible scene switches from title to gameplay.
  // -------------------------------------------------------------------------
  await page.keyboard.press('Enter');
  const started = await waitForCanvasDiff(page, canvasRegion, titleImg, 0.15, 10_000);
  expect(
    started.ratio,
    `title -> gameplay visual change too small (${started.ratio.toFixed(4)})`,
  ).toBeGreaterThanOrEqual(0.15);
  const gameplayImg = await grabDecoded(page, '02-gameplay.png');
  const gameplayStartRatio = pixelDiffRatio(titleImg, gameplayImg, canvasRegion);
  expect(gameplayStartRatio).toBeGreaterThanOrEqual(0.15);
  annotations.push({
    type: 'visual',
    description: `title->gameplay changed pixels=${(gameplayStartRatio * 100).toFixed(2)}%`,
  });

  // Wait a beat so the first gameplay frames settle before inputs.
  await page.waitForTimeout(400);

  // -------------------------------------------------------------------------
  // Real gameplay inputs: movement (arrows + WASD), jump, fire burst, dash,
  // Iron Clog, grapple, lock-aim. Generous holds for ~10fps headless software
  // WebGL; verify no page scroll from Arrow keys / Space.
  //
  // Stay left of the punch-clock (x=160, reach radius 16; spawn x=40) by
  // keeping horizontal movement short and aiming up before firing (so recoil
  // pushes down instead of drifting right).
  // -------------------------------------------------------------------------
  // Move right a short step with ArrowRight, release, then capture the moved
  // frame (release before screenshot so slow headless screenshots cannot let
  // the player run across the whole room while the key is still held).
  await holdKey(page, 'ArrowRight', 350);
  await page.waitForTimeout(250);
  const movingImg = await screenshotDecoded(page);
  const moveRatio = pixelDiffRatio(gameplayImg, movingImg, canvasRegion);
  expect(moveRatio, 'movement frame differs from idle gameplay').toBeGreaterThan(0.002);
  await assertNoScroll(page, 'after ArrowRight');

  // Move left (ArrowLeft) back toward spawn.
  await holdKey(page, 'ArrowLeft', 350);
  await assertNoScroll(page, 'after ArrowLeft');

  // WASD movement.
  await holdKey(page, 'KeyD', 300);
  await holdKey(page, 'KeyA', 350);

  // Jump (Space, K, X) — Space must not scroll the page.
  await tapKey(page, 'Space', 140);
  await page.waitForTimeout(350);
  await assertNoScroll(page, 'after Space jump');
  await tapKey(page, 'KeyK', 120);
  await page.waitForTimeout(300);
  await tapKey(page, 'KeyX', 120);
  await page.waitForTimeout(300);

  // Aim straight up so the Pile-Driver recoil pushes downward (no rightward drift).
  await tapKey(page, 'ArrowUp', 120);
  await page.waitForTimeout(150);

  // Fire Pile-Driver burst (J held) + Z taps; capture action screenshot mid-burst.
  await page.keyboard.down('KeyJ');
  await page.waitForTimeout(550);
  const actionsImg = await grabDecoded(page, '03-actions.png');
  await page.waitForTimeout(550);
  await page.keyboard.up('KeyJ');
  await page.waitForTimeout(150);
  for (let i = 0; i < 3; i++) {
    await tapKey(page, 'KeyZ', 90);
    await page.waitForTimeout(110);
  }

  // Dash (L then C).
  await tapKey(page, 'KeyL', 80);
  await page.waitForTimeout(350);
  await tapKey(page, 'KeyC', 80);
  await page.waitForTimeout(350);

  // Iron Clog toss (U then Q).
  await tapKey(page, 'KeyU', 100);
  await page.waitForTimeout(550);
  await tapKey(page, 'KeyQ', 100);
  await page.waitForTimeout(400);

  // Grapple (aim up, then I / E).
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(120);
  await tapKey(page, 'KeyI', 100);
  await page.waitForTimeout(500);
  await page.keyboard.up('ArrowUp');
  await tapKey(page, 'KeyE', 100);
  await page.waitForTimeout(450);
  await assertNoScroll(page, 'after grapple/aim');

  // Lock aim (Shift) hold, plus W1 lock-aim sanity: move while Shift is held.
  await page.keyboard.down('ShiftLeft');
  await holdKey(page, 'KeyD', 260);
  await page.keyboard.up('ShiftLeft');
  await page.waitForTimeout(300);

  // Action screenshot captured mid-fire-burst: verify it differs from idle play.
  const actionDiff = pixelDiffRatio(gameplayImg, actionsImg, canvasRegion);
  expect(actionDiff, 'action sequence visibly changed the canvas').toBeGreaterThan(0.01);
  annotations.push({
    type: 'visual',
    description: `idle->actions changed pixels=${(actionDiff * 100).toFixed(2)}%, moving->idle=${(moveRatio * 100).toFixed(2)}%`,
  });
  const preReceiptPaper = receiptPaperRatio(actionsImg, canvasRegion, scale);
  expect(
    preReceiptPaper,
    `receipt paper should not be visible before punching the clock (ratio ${preReceiptPaper.toFixed(3)})`,
  ).toBeLessThan(0.15);

  // -------------------------------------------------------------------------
  // Explicit punch-clock interaction (B2): approach the checkpoint at x=160
  // (spawn x=40) with small ArrowRight pulses, detect the HUD prompt
  // `ENTER - PUNCH CLOCK` (green pixels in its panel region), then press Enter
  // to punch. Enter is never pressed while far from the clock.
  // -------------------------------------------------------------------------
  await page.waitForTimeout(350);
  const promptProofPath = `${SCREENSHOT_DIR}07-punch-prompt.png`;
  let punched = false;
  let approachPulses = 0;
  let promptRatio = 0;
  let promptAttempts = 0;
  for (let attempt = 0; attempt < 4 && !punched; attempt++) {
    if (attempt > 0) {
      // Missed the interaction window (e.g. carried past on the conveyor or
      // punched while dead): reset the room to spawn and scan again.
      await page.keyboard.press('KeyR');
      await page.waitForTimeout(500);
    }
    // Each poll saves the clip, so the last poll before a successful Enter is
    // exactly the frame showing the `ENTER - PUNCH CLOCK` prompt.
    let check = await promptVisible(page, promptRegion, promptProofPath);
    let pulses = 0;
    while (!check.visible && pulses < 45) {
      await page.keyboard.down('ArrowRight');
      await page.waitForTimeout(120);
      await page.keyboard.up('ArrowRight');
      await page.waitForTimeout(100);
      check = await promptVisible(page, promptRegion, promptProofPath);
      pulses += 1;
      approachPulses += 1;
    }
    promptRatio = check.ratio;
    if (!check.visible) continue;
    promptAttempts += 1;

    // Immediately press Enter to punch the clock while still in reach.
    await page.keyboard.press('Enter');
    const receiptPoll = await pollReceiptClip(page, receiptRegion, true, 2500);
    if (receiptPoll.matched) {
      punched = true;
      break;
    }
  }
  expect(
    punched,
    `expected Enter near the punch clock to open the receipt (prompt green ratio ${promptRatio.toFixed(3)}, pulses ${approachPulses}, attempts ${promptAttempts})`,
  ).toBe(true);
  annotations.push({
    type: 'prompt',
    description: `ENTER - PUNCH CLOCK prompt green ratio=${(promptRatio * 100).toFixed(2)}% after ${approachPulses} right pulses (${promptAttempts} punch attempt(s))`,
  });
  await assertNoScroll(page, 'at checkpoint prompt');

  // Receipt must remain open after the punching Enter (W1: no double-use).
  await page.waitForTimeout(800);
  const stableImg = await grabClipDecoded(page, receiptRegion);
  const stableRatio = brightPixelRatio(stableImg);
  expect(
    stableRatio,
    `receipt stayed open after punching Enter (paper ratio ${stableRatio.toFixed(3)})`,
  ).toBeGreaterThanOrEqual(0.5);

  const receiptImg = await grabDecoded(page, '04-receipt.png');
  const receiptRatio = receiptPaperRatio(receiptImg, canvasRegion, scale);
  expect(receiptRatio, 'receipt paper visible').toBeGreaterThanOrEqual(0.5);
  const receiptVsActions = pixelDiffRatio(actionsImg, receiptImg, canvasRegion);
  expect(receiptVsActions, 'receipt overlay visibly changed the canvas').toBeGreaterThan(0.05);
  annotations.push({
    type: 'visual',
    description: `receipt paper ratio=${(receiptRatio * 100).toFixed(2)}%, receipt vs actions diff=${(receiptVsActions * 100).toFixed(2)}%`,
  });
  await assertNoScroll(page, 'at receipt');

  // -------------------------------------------------------------------------
  // Reset from the receipt screen with a NEW Enter (also covers R/Space/click);
  // verify the receipt overlay clears and gameplay resumes.
  // -------------------------------------------------------------------------
  await page.keyboard.press('Enter');
  const resetPoll = await pollReceiptClip(page, receiptRegion, false, 8_000);
  expect(
    resetPoll.matched,
    `receipt panel did not clear after a new Enter reset (paper ratio ${resetPoll.ratio.toFixed(3)})`,
  ).toBe(true);
  await page.waitForTimeout(250);
  const resetImg = await grabDecoded(page, '05-after-reset.png');
  const resetPaper = receiptPaperRatio(resetImg, canvasRegion, scale);
  expect(resetPaper, 'receipt paper cleared after reset').toBeLessThanOrEqual(0.15);
  const resetRatio = pixelDiffRatio(receiptImg, resetImg, canvasRegion);
  expect(resetRatio, 'receipt -> reset visibly changed the canvas').toBeGreaterThan(0.05);
  annotations.push({
    type: 'visual',
    description: `receipt->reset changed pixels=${(resetRatio * 100).toFixed(2)}%, post-reset paper=${(resetPaper * 100).toFixed(2)}%`,
  });
  await assertNoScroll(page, 'after reset');

  // -------------------------------------------------------------------------
  // Final gate: zero console.error and zero pageerror for the whole session.
  // -------------------------------------------------------------------------
  annotations.push({
    type: 'errors',
    description: `consoleErrors=${errors.consoleErrors.length} pageErrors=${errors.pageErrors.length}`,
  });
  expectZeroErrors(errors);
});

test('click-to-start on a fresh load also enters gameplay with zero errors', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = attachErrorCollectors(page);

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const canvas = page.locator('#game canvas');
  await expect(canvas).toHaveCount(1, { timeout: 30_000 });
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  await waitForPaint(page);
  await page.waitForTimeout(1000);

  const info = await readCanvasInfo(page);
  const canvasRegion: Region = {
    x: Math.round(info.rect.x),
    y: Math.round(info.rect.y),
    w: Math.round(info.rect.width),
    h: Math.round(info.rect.height),
  };

  const titleImg = await grabDecoded(page, '06-click-title.png');
  const box = await canvas.boundingBox();
  expect(box, 'canvas bounding box').not.toBeNull();
  if (!box) return;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

  const started = await waitForCanvasDiff(page, canvasRegion, titleImg, 0.15, 10_000);
  expect(
    started.ratio,
    `click start did not switch title -> gameplay (diff ${started.ratio.toFixed(4)})`,
  ).toBeGreaterThanOrEqual(0.15);
  const startImg = await grabDecoded(page, '06-click-start.png');
  const startRatio = pixelDiffRatio(titleImg, startImg, canvasRegion);
  expect(startRatio).toBeGreaterThanOrEqual(0.15);
  test.info().annotations.push({
    type: 'visual',
    description: `click title->gameplay changed pixels=${(startRatio * 100).toFixed(2)}%`,
  });

  await assertNoScroll(page, 'after click start');
  expectZeroErrors(errors);
});
