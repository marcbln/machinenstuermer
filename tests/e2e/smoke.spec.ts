/**
 * machinenstuermer Phase 0 — Playwright headless smoke suite.
 *
 * Headless Chromium uses SwiftShader (~1.8 fps here), so gameplay progression
 * is driven by requestAnimationFrame frame counts (`waitFrames`) and visual
 * state checks use direct WebGL framebuffer probes (`probe.ts`), not fragile
 * wall-clock sleeps. Screenshots are still captured as visual artifacts under
 * test-results/screenshots/.
 *
 * Coverage:
 *  A. 1280x720 full-bleed viewport, baked atlas 200 responses, title -> Enter
 *  B. 1024x768 (4:3) hybrid viewport: full-bleed backdrop, fit-scaled uncropped
 *     480x270 playfield (wall/floor probes + full-canvas dim stretch), click-start
 *  C. Keyboard flow: move/run, crouch, Down+Right crawl, Down+Space pop-jump,
 *     jump/fire/dash/clog/grapple/lock-aim, walk to clock -> Enter punch ->
 *     receipt stays open >=800ms -> Enter restart -> Escape pause (frozen) ->
 *     Escape resume -> R reset
 *  D. Mocked gamepad-only flow: A start/jump/punch/restart, stick move + walk to
 *     clock, X fire, B dash, Y clog, RB grapple, LB lock aim, Start pause/resume
 *  E. Baked atlas fallback (HTTP 200 schema 1) boots/plays procedurally, no errors
 *  F. Parallax backdrop static when idle, scrolls from player movement, settles
 *  G. 1680x720 (21:9) hybrid viewport: full-bleed backdrop-filled side strips,
 *     fit-scaled full-height playfield (top wall + ground row visible)
 *  H. Title attract demo: live deterministic sim animation below title band,
 *     HUD hidden, title UI present; mid-demo Enter/click/pad-A start pristine run
 *  I. Zero console.error / pageerror assertions in every test
 */

import { test, expect } from 'playwright/test';
import type { Page } from 'playwright/test';
import { decodePng, pixelDiffRatio } from './png';
import type { DecodedImage, Region } from './png';
import {
  installPixelProbe,
  probeDiff,
  probeSnapshot,
  probeStats,
} from './probe';
import type { ProbeStats } from './probe';

const SCREENSHOT_DIR = new URL('../../test-results/screenshots/', import.meta.url).pathname;
const VIEW_W = 480;
const VIEW_H = 270;

// Logical canvas-space HUD/scene regions (480x270), mapped to page CSS pixels.
// Title marquee PLAY button box (green border/text): logical x192..288, y72..94.
const LOGICAL_PLAY: Region = { x: 192, y: 72, w: 96, h: 22 };
const LOGICAL_PROMPT: Region = { x: 162, y: 248, w: 156, h: 15 };
const LOGICAL_RECEIPT: Region = { x: 122, y: 26, w: 236, h: 214 };
const LOGICAL_PLAYER: Region = { x: 4, y: 205, w: 60, h: 65 };
// HUD full-HP green bar (hidden during title attract demo, bright once playing).
const LOGICAL_HP_BAR: Region = { x: 8, y: 18, w: 120, h: 5 };
// Lower playfield below the title marquee band (demo action area).
const LOGICAL_LOWER_DEMO: Region = { x: 0, y: 115, w: 480, h: 155 };
// Wide hero region for crawl movement (covers spawn through conveyor edge).
const LOGICAL_CRAWL: Region = { x: 4, y: 170, w: 140, h: 100 };

// Gamepad button indices (standard mapping) used by the mocked pad.
const PAD_A = 0;
const PAD_B = 1;
const PAD_X = 2;
const PAD_Y = 3;
const PAD_LB = 4;
const PAD_RB = 5;
const PAD_START = 9;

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
  dpr: number;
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

interface Geometry {
  info: CanvasInfo;
  playRegion: Region;
  promptRegion: Region;
  receiptRegion: Region;
  playerRegion: Region;
  hpRegion: Region;
  lowerDemoRegion: Region;
}

interface MockPadApi {
  setButton(index: number, pressed: boolean): void;
  setAxis(index: number, value: number): void;
}

interface MockPadWindow extends Window {
  __mockPad?: MockPadApi;
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

function attachErrorCollectors(page: Page): ErrorLog {
  const log: ErrorLog = { consoleErrors: [], pageErrors: [] };
  page.on('console', (msg) => {
    if (msg.type() === 'error') log.consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    log.pageErrors.push(err.stack ?? err.message ?? String(err));
  });
  return log;
}

function expectZeroErrors(errors: ErrorLog, annotations?: { type: string; description?: string }[]): void {
  annotations?.push({
    type: 'errors',
    description: `consoleErrors=${errors.consoleErrors.length} pageErrors=${errors.pageErrors.length}`,
  });
  expect(errors.pageErrors, `pageerror events:\n${errors.pageErrors.join('\n---\n')}`).toEqual([]);
  expect(errors.consoleErrors, `console.error events:\n${errors.consoleErrors.join('\n---\n')}`).toEqual([]);
}

// ---------------------------------------------------------------------------
// Frame-based timing (robust under slow SwiftShader rendering)
// ---------------------------------------------------------------------------

async function waitFrames(page: Page, n = 1): Promise<void> {
  await page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        let seen = 0;
        const tick = (): void => {
          seen += 1;
          if (seen >= count) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    n,
  );
}

async function holdKeyFrames(page: Page, key: string, frames: number): Promise<void> {
  await page.keyboard.down(key);
  await waitFrames(page, frames);
  await page.keyboard.up(key);
}

async function tapKeyFrames(page: Page, key: string): Promise<void> {
  await holdKeyFrames(page, key, 1);
}

// ---------------------------------------------------------------------------
// Canvas / layout checks
// ---------------------------------------------------------------------------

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
      dpr: window.devicePixelRatio,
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
  if (!info) throw new Error('readCanvasInfo: #game canvas not found');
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
  expect(state.scrollWidth, `${label}: documentElement.scrollWidth`).toBeLessThanOrEqual(state.innerWidth);
  expect(state.scrollHeight, `${label}: documentElement.scrollHeight`).toBeLessThanOrEqual(state.innerHeight);
  expect(state.bodyScrollWidth, `${label}: body.scrollWidth`).toBeLessThanOrEqual(state.innerWidth);
  expect(state.bodyScrollHeight, `${label}: body.scrollHeight`).toBeLessThanOrEqual(state.innerHeight);
}

function hudRegion(info: CanvasInfo, logical: Region): Region {
  const bw = info.width;
  const bh = info.height;
  const cssPerBacking = info.rect.width / Math.max(1, bw);
  const fit = Math.min(bw / VIEW_W, bh / VIEW_H);
  const ox = Math.round((bw - VIEW_W * fit) / 2);
  const oy = Math.round((bh - VIEW_H * fit) / 2);
  return {
    x: Math.round(info.rect.x + (ox + logical.x * fit) * cssPerBacking),
    y: Math.round(info.rect.y + (oy + logical.y * fit) * cssPerBacking),
    w: Math.round(logical.w * fit * cssPerBacking),
    h: Math.round(logical.h * fit * cssPerBacking),
  };
}

/**
 * Map a logical 480x270 playfield region to page CSS pixels. The playfield is
 * now FIT-scaled (full room always visible, centered), same transform as HUD.
 */
function sceneRegion(info: CanvasInfo, logical: Region): Region {
  const bw = info.width;
  const bh = info.height;
  const cssPerBacking = info.rect.width / Math.max(1, bw);
  const fit = Math.min(bw / VIEW_W, bh / VIEW_H);
  const ox = Math.round((bw - VIEW_W * fit) / 2);
  const oy = Math.round((bh - VIEW_H * fit) / 2);
  return {
    x: Math.round(info.rect.x + (ox + logical.x * fit) * cssPerBacking),
    y: Math.round(info.rect.y + (oy + logical.y * fit) * cssPerBacking),
    w: Math.round(logical.w * fit * cssPerBacking),
    h: Math.round(logical.h * fit * cssPerBacking),
  };
}

function buildGeometry(info: CanvasInfo): Geometry {
  return {
    info,
    playRegion: hudRegion(info, LOGICAL_PLAY),
    promptRegion: hudRegion(info, LOGICAL_PROMPT),
    receiptRegion: hudRegion(info, LOGICAL_RECEIPT),
    playerRegion: sceneRegion(info, LOGICAL_PLAYER),
    hpRegion: hudRegion(info, LOGICAL_HP_BAR),
    lowerDemoRegion: sceneRegion(info, LOGICAL_LOWER_DEMO),
  };
}

/**
 * Assert full-bleed canvas: CSS fills the viewport edge-to-edge (no bars),
 * backing store matches CSS x DPR (capped at 2), crisp image-rendering, black
 * page, no scroll.
 */
async function assertFullBleed(page: Page, label: string): Promise<Geometry> {
  const info = await readCanvasInfo(page);
  const dpr = Math.max(1, Math.min(2, Number.isFinite(info.dpr) ? info.dpr : 1));
  const expectedW = Math.round(info.innerWidth * dpr);
  const expectedH = Math.round(info.innerHeight * dpr);
  expect(info.canvasCount, `${label}: canvas count`).toBeGreaterThanOrEqual(1);
  expect(info.width, `${label}: canvas backing width`).toBe(expectedW);
  expect(info.height, `${label}: canvas backing height`).toBe(expectedH);
  expect(info.width, `${label}: backing width <= 2x viewport`).toBeLessThanOrEqual(info.innerWidth * 2);
  expect(info.height, `${label}: backing height <= 2x viewport`).toBeLessThanOrEqual(info.innerHeight * 2);
  expect(info.rect.x, `${label}: full-bleed rect x`).toBe(0);
  expect(info.rect.y, `${label}: full-bleed rect y`).toBe(0);
  expect(info.rect.width, `${label}: full-bleed rect width`).toBe(info.innerWidth);
  expect(info.rect.height, `${label}: full-bleed rect height`).toBe(info.innerHeight);
  expect(info.cssWidth, `${label}: CSS width`).toBe(info.innerWidth);
  expect(info.cssHeight, `${label}: CSS height`).toBe(info.innerHeight);
  expect(info.imageRendering, `${label}: computed image-rendering`).toMatch(/^(pixelated|crisp-edges)$/);
  expect(info.bodyBackground, `${label}: black body`).toBe('rgb(0, 0, 0)');
  expect(info.htmlBackground, `${label}: black html`).toBe('rgb(0, 0, 0)');
  expect(info.hostBackground, `${label}: black host`).toBe('rgb(0, 0, 0)');
  await assertNoScroll(page, label);
  return buildGeometry(info);
}

// ---------------------------------------------------------------------------
// Probe condition helpers
// ---------------------------------------------------------------------------

async function waitForStats(
  page: Page,
  region: Region,
  predicate: (stats: ProbeStats) => boolean,
  timeoutMs: number,
  label: string,
): Promise<ProbeStats> {
  const deadline = Date.now() + timeoutMs;
  let last = await probeStats(page, region);
  while (!predicate(last) && Date.now() < deadline) {
    last = await probeStats(page, region);
  }
  expect(
    predicate(last),
    `${label} (hash=${last.hash} green=${last.greenRatio.toFixed(4)} bright=${last.brightRatio.toFixed(4)} visible=${last.visibleRatio.toFixed(4)})`,
  ).toBe(true);
  return last;
}

async function waitForDiff(
  page: Page,
  snapshotId: string,
  region: Region | undefined,
  minRatio: number,
  timeoutMs: number,
  label: string,
  threshold = 8,
): Promise<{ ratio: number; changed: number; total: number; hash: number }> {
  const deadline = Date.now() + timeoutMs;
  let last = await probeDiff(page, snapshotId, region, threshold);
  while (last.ratio < minRatio && Date.now() < deadline) {
    last = await probeDiff(page, snapshotId, region, threshold);
  }
  expect(last.ratio, `${label} (last ratio ${last.ratio.toFixed(4)})`).toBeGreaterThanOrEqual(minRatio);
  return last;
}

async function waitForFrozen(
  page: Page,
  region: Region | undefined,
  excludedHash: number | null,
  timeoutMs: number,
  label: string,
): Promise<ProbeStats> {
  const deadline = Date.now() + timeoutMs;
  let prevHash: number | null = null;
  let last: ProbeStats | null = null;
  while (Date.now() < deadline) {
    const stats = await probeStats(page, region);
    last = stats;
    if (
      (excludedHash === null || stats.hash !== excludedHash) &&
      prevHash !== null &&
      stats.hash === prevHash
    ) {
      return stats;
    }
    prevHash = stats.hash;
  }
  throw new Error(`${label}: did not reach a frozen frame (last hash ${String(last?.hash)})`);
}

// ---------------------------------------------------------------------------
// Screenshot helpers
// ---------------------------------------------------------------------------

async function grab(page: Page, name: string): Promise<Uint8Array> {
  const buffer: Uint8Array = await page.screenshot({ path: `${SCREENSHOT_DIR}${name}` });
  return buffer;
}

async function grabDecoded(page: Page, name: string): Promise<DecodedImage> {
  return decodePng(await grab(page, name));
}

function assertScreenshotSize(img: DecodedImage, width: number, height: number, label: string): void {
  expect(img.width, `${label} width`).toBe(width);
  expect(img.height, `${label} height`).toBe(height);
}

function regionVisibleRatio(img: DecodedImage, region: Region): number {
  const x0 = Math.max(0, Math.round(region.x));
  const y0 = Math.max(0, Math.round(region.y));
  const x1 = Math.min(img.width, Math.round(region.x + region.w));
  const y1 = Math.min(img.height, Math.round(region.y + region.h));
  let visible = 0;
  let total = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * img.width + x) * 4;
      const sum = (img.data[i] ?? 0) + (img.data[i + 1] ?? 0) + (img.data[i + 2] ?? 0);
      if (sum > 24) visible += 1;
      total += 1;
    }
  }
  return total === 0 ? 0 : visible / total;
}

/**
 * Assert the screenshot is filled edge-to-edge by rendered scene (no black
 * letterbox/pillarbox bars): corners and edge midpoints are non-black.
 */
function assertFullBleedScreenshot(img: DecodedImage, width: number, height: number, label: string): void {
  assertScreenshotSize(img, width, height, label);
  const s = 24;
  const samples: Array<[string, Region]> = [
    ['top-left', { x: 0, y: 0, w: s, h: s }],
    ['top-right', { x: width - s, y: 0, w: s, h: s }],
    ['bottom-left', { x: 0, y: height - s, w: s, h: s }],
    ['bottom-right', { x: width - s, y: height - s, w: s, h: s }],
    ['top-mid', { x: Math.round(width / 2 - s / 2), y: 0, w: s, h: s }],
    ['bottom-mid', { x: Math.round(width / 2 - s / 2), y: height - s, w: s, h: s }],
    ['left-mid', { x: 0, y: Math.round(height / 2 - s / 2), w: s, h: s }],
    ['right-mid', { x: width - s, y: Math.round(height / 2 - s / 2), w: s, h: s }],
  ];
  for (const [name, region] of samples) {
    const ratio = regionVisibleRatio(img, region);
    expect(ratio, `${label}: ${name} edge must not be black bar (visible ${ratio.toFixed(3)})`).toBeGreaterThan(0.5);
  }
}

function canvasScreenshotDiff(a: DecodedImage, b: DecodedImage): number {
  return pixelDiffRatio(a, b, { x: 0, y: 0, w: Math.min(a.width, b.width), h: Math.min(a.height, b.height) }, 8);
}

interface FitRect {
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
}

/** Fit-scaled 480x270 playfield rect (CSS/screenshot pixels). */
function fitPlayfieldRect(width: number, height: number): FitRect {
  const scale = Math.min(width / VIEW_W, height / VIEW_H);
  return {
    x: Math.round((width - VIEW_W * scale) / 2),
    y: Math.round((height - VIEW_H * scale) / 2),
    w: Math.round(VIEW_W * scale),
    h: Math.round(VIEW_H * scale),
    scale,
  };
}

/**
 * Exact steel-tile palette colors from the procedural `drawSolidTile` texture
 * (tileMid/tileDark mixes + steel bevels). The tilemap border walls/floor are
 * ~40-60% these colors, while the parallax backdrop strips contain <~6% of
 * them — a robust playfield-vs-backdrop discriminator at any aspect ratio.
 */
const TILE_STEEL_RGB: ReadonlyArray<readonly [number, number, number]> = [
  [32, 40, 63],
  [12, 18, 32],
  [33, 38, 63],
  [35, 40, 67],
  [42, 48, 78],
  [78, 88, 120],
];

function tileSteelRatio(img: DecodedImage, region: Region): number {
  const x0 = Math.max(0, Math.round(region.x));
  const y0 = Math.max(0, Math.round(region.y));
  const x1 = Math.min(img.width, Math.round(region.x + region.w));
  const y1 = Math.min(img.height, Math.round(region.y + region.h));
  let hits = 0;
  let total = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * img.width + x) * 4;
      const r = img.data[i] ?? 0;
      const g = img.data[i + 1] ?? 0;
      const b = img.data[i + 2] ?? 0;
      total += 1;
      for (const [tr, tg, tb] of TILE_STEEL_RGB) {
        if (Math.abs(r - tr) <= 2 && Math.abs(g - tg) <= 2 && Math.abs(b - tb) <= 2) {
          hits += 1;
          break;
        }
      }
    }
  }
  return total === 0 ? 0 : hits / total;
}

/**
 * Assert the full 480x270 room border is visible inside the fit rect:
 * left/right wall columns, top ceiling band and bottom floor/ground band all
 * show solid tile steel colors (proves the playfield is fit-scaled, uncropped).
 */
function assertPlayfieldBordersVisible(img: DecodedImage, label: string, fit: FitRect): Record<string, number> {
  const s = fit.scale;
  const lx = (logicalX: number): number => Math.round(fit.x + logicalX * s);
  const ly = (logicalY: number): number => Math.round(fit.y + logicalY * s);
  const lw = (logicalW: number): number => Math.round(logicalW * s);
  const left = tileSteelRatio(img, { x: lx(1), y: ly(24), w: lw(15), h: lw(220) });
  const right = tileSteelRatio(img, { x: lx(464), y: ly(24), w: lw(15), h: lw(220) });
  const top = tileSteelRatio(img, { x: lx(20), y: ly(2), w: lw(440), h: lw(12) });
  const floor = tileSteelRatio(img, { x: lx(20), y: ly(257), w: lw(440), h: lw(11) });
  expect(left, `${label}: left wall column tile ratio ${left.toFixed(3)}`).toBeGreaterThan(0.2);
  expect(right, `${label}: right wall column tile ratio ${right.toFixed(3)}`).toBeGreaterThan(0.2);
  expect(top, `${label}: top wall band tile ratio ${top.toFixed(3)}`).toBeGreaterThan(0.2);
  expect(floor, `${label}: bottom floor row tile ratio ${floor.toFixed(3)}`).toBeGreaterThan(0.2);
  return { left, right, top, floor };
}

/**
 * Assert every strip outside the fit rect is filled with backdrop/parallax
 * (no black bars) and is NOT playfield tilework (low steel-tile ratio).
 */
function assertBackdropStripsFilled(img: DecodedImage, label: string, fit: FitRect): Record<string, number> {
  const out: Record<string, number> = {};
  let checked = 0;
  if (fit.y > 8) {
    checked += 1;
    const topH = fit.y - 4;
    const topTile = tileSteelRatio(img, { x: 0, y: 0, w: img.width, h: topH });
    const topVis = regionVisibleRatio(img, { x: 20, y: 4, w: img.width - 40, h: Math.max(1, fit.y - 16) });
    expect(topTile, `${label}: top backdrop strip tile ratio ${topTile.toFixed(3)}`).toBeLessThan(0.12);
    expect(topVis, `${label}: top backdrop strip visible ${topVis.toFixed(3)}`).toBeGreaterThan(0.5);
    out.topTile = topTile;
    out.topVisible = topVis;

    const botY = fit.y + fit.h + 4;
    const botH = img.height - botY - 4;
    const botTile = tileSteelRatio(img, { x: 0, y: botY, w: img.width, h: Math.max(1, botH) });
    const botVis = regionVisibleRatio(img, { x: 20, y: fit.y + fit.h + 8, w: img.width - 40, h: Math.max(1, img.height - (fit.y + fit.h) - 16) });
    expect(botTile, `${label}: bottom backdrop strip tile ratio ${botTile.toFixed(3)}`).toBeLessThan(0.12);
    expect(botVis, `${label}: bottom backdrop strip visible ${botVis.toFixed(3)}`).toBeGreaterThan(0.5);
    out.bottomTile = botTile;
    out.bottomVisible = botVis;
  }
  if (fit.x > 8) {
    checked += 1;
    const leftW = fit.x - 4;
    const leftTile = tileSteelRatio(img, { x: 0, y: 0, w: leftW, h: img.height });
    const leftVis = regionVisibleRatio(img, { x: 4, y: 20, w: Math.max(1, fit.x - 12), h: img.height - 40 });
    expect(leftTile, `${label}: left backdrop strip tile ratio ${leftTile.toFixed(3)}`).toBeLessThan(0.12);
    expect(leftVis, `${label}: left backdrop strip visible ${leftVis.toFixed(3)}`).toBeGreaterThan(0.5);
    out.leftTile = leftTile;
    out.leftVisible = leftVis;

    const rightX = fit.x + fit.w + 4;
    const rightW = img.width - rightX - 4;
    const rightTile = tileSteelRatio(img, { x: rightX, y: 0, w: Math.max(1, rightW), h: img.height });
    const rightVis = regionVisibleRatio(img, { x: fit.x + fit.w + 8, y: 20, w: Math.max(1, img.width - (fit.x + fit.w) - 16), h: img.height - 40 });
    expect(rightTile, `${label}: right backdrop strip tile ratio ${rightTile.toFixed(3)}`).toBeLessThan(0.12);
    expect(rightVis, `${label}: right backdrop strip visible ${rightVis.toFixed(3)}`).toBeGreaterThan(0.5);
    out.rightTile = rightTile;
    out.rightVisible = rightVis;
  }
  expect(checked, `${label}: expected non-16:9 backdrop strips outside fit rect`).toBeGreaterThan(0);
  return out;
}

async function waitForTitleReady(page: Page, geom: Geometry): Promise<void> {
  await waitForStats(
    page,
    geom.playRegion,
    (s) => s.greenRatio > 0.02,
    45_000,
    'title PLAY prompt rendered',
  );
}

async function waitForTitleCleared(page: Page, geom: Geometry): Promise<void> {
  await waitForStats(
    page,
    geom.playRegion,
    (s) => s.greenRatio < 0.02,
    30_000,
    'title PLAY cleared (gameplay entered)',
  );
}

/** Wait until the attract-demo hero has run out of the spawn region. */
async function waitForTitleDemoAway(page: Page, geom: Geometry, timeoutMs = 20_000): Promise<ProbeStats> {
  const deadline = Date.now() + timeoutMs;
  let last = await probeStats(page, geom.playerRegion);
  while (last.crimsonPixels >= 2 && Date.now() < deadline) {
    last = await probeStats(page, geom.playerRegion);
  }
  expect(
    last.crimsonPixels,
    `attract demo hero should leave spawn region (crimson ${last.crimsonPixels})`,
  ).toBeLessThan(2);
  return last;
}

/**
 * Assert a start from the mid-demo title yields a pristine fresh run:
 * HUD visible (full green HP bar), title UI gone, receipt closed, not at the
 * clock prompt, and the hero standing on the floor at spawn (crimson scarf
 * signature at the expected X/Y and not airborne).
 */
async function assertFreshRunAfterTitleStart(
  page: Page,
  geom: Geometry,
  label: string,
): Promise<Record<string, number>> {
  const play = await probeStats(page, geom.playRegion);
  expect(play.greenRatio, `${label}: title PLAY UI cleared`).toBeLessThan(0.02);
  const hp = await probeStats(page, geom.hpRegion);
  expect(hp.greenRatio, `${label}: HUD visible with full HP bar`).toBeGreaterThan(0.7);
  const receipt = await probeStats(page, geom.receiptRegion);
  expect(receipt.brightRatio, `${label}: receipt closed`).toBeLessThan(0.15);
  const prompt = await probeStats(page, geom.promptRegion);
  expect(prompt.greenRatio, `${label}: player not at clock prompt`).toBeLessThan(0.01);
  const hero = await probeStats(page, geom.playerRegion);
  expect(hero.crimsonPixels, `${label}: hero present at spawn`).toBeGreaterThanOrEqual(2);
  expect(hero.crimsonMeanY, `${label}: hero standing on floor (not airborne)`).toBeGreaterThan(0.34);
  expect(hero.crimsonMeanY, `${label}: hero standing on floor (not airborne)`).toBeLessThan(0.6);
  return {
    hpGreen: hp.greenRatio,
    receiptBright: receipt.brightRatio,
    heroCrimson: hero.crimsonPixels,
    heroMeanY: hero.crimsonMeanY,
  };
}

// ---------------------------------------------------------------------------
// Mock gamepad helpers
// ---------------------------------------------------------------------------

async function installMockGamepad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0, touched: false }));
    const axes = [0, 0, 0, 0];
    const pad = {
      id: 'mock-standard-pad',
      index: 0,
      connected: true,
      mapping: 'standard',
      timestamp: 0,
      axes,
      buttons,
    };
    const setButton = (index: number, pressed: boolean): void => {
      const button = buttons[index];
      if (button) {
        button.pressed = pressed;
        button.value = pressed ? 1 : 0;
      }
      pad.timestamp = performance.now();
    };
    const setAxis = (index: number, value: number): void => {
      axes[index] = value;
      pad.timestamp = performance.now();
    };
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => [pad, null, null, null],
    });
    Object.defineProperty(window, '__mockPad', {
      configurable: true,
      value: { setButton, setAxis },
    });
  });
}

async function padSetAxis(page: Page, index: number, value: number): Promise<void> {
  await page.evaluate(
    ({ i, v }) => {
      const api = (window as unknown as MockPadWindow).__mockPad;
      if (!api) throw new Error('mock pad not installed');
      api.setAxis(i, v);
    },
    { i: index, v: value },
  );
}

/**
 * Batched pad tap: press, wait exactly one rendered frame (Pixi ticker samples
 * the pressed state), release, then wait one frame so the release is sampled
 * before the next button press. All inside one evaluate to avoid slow
 * cross-process round trips under SwiftShader.
 */
async function padTap(page: Page, index: number): Promise<void> {
  await page.evaluate(
    (buttonIndex) =>
      new Promise<void>((resolve) => {
        const api = (window as unknown as MockPadWindow).__mockPad;
        if (!api) throw new Error('mock pad not installed');
        api.setButton(buttonIndex, true);
        requestAnimationFrame(() => {
          api.setButton(buttonIndex, false);
          requestAnimationFrame(() => resolve());
        });
      }),
    index,
  );
}

/** Batched stick hold: hold axis value for N frames, release, wait 1 frame. */
async function padAxisFrames(
  page: Page,
  axisIndex: number,
  value: number,
  frames: number,
): Promise<void> {
  await page.evaluate(
    ({ axis, v, count }) =>
      new Promise<void>((resolve) => {
        const api = (window as unknown as MockPadWindow).__mockPad;
        if (!api) throw new Error('mock pad not installed');
        api.setAxis(axis, v);
        let seen = 0;
        const tick = (): void => {
          seen += 1;
          if (seen >= count) {
            api.setAxis(axis, 0);
            requestAnimationFrame(() => resolve());
          } else {
            requestAnimationFrame(tick);
          }
        };
        requestAnimationFrame(tick);
      }),
    { axis: axisIndex, v: value, count: frames },
  );
}

/** Batched LB lock-aim + stick-right movement for exact frames. */
async function padLockAimMove(page: Page, frames = 2): Promise<void> {
  await page.evaluate(
    ({ button, count }) =>
      new Promise<void>((resolve) => {
        const api = (window as unknown as MockPadWindow).__mockPad;
        if (!api) throw new Error('mock pad not installed');
        api.setButton(button, true);
        api.setAxis(0, 1);
        let seen = 0;
        const tick = (): void => {
          seen += 1;
          if (seen >= count) {
            api.setButton(button, false);
            api.setAxis(0, 0);
            requestAnimationFrame(() => resolve());
          } else {
            requestAnimationFrame(tick);
          }
        };
        requestAnimationFrame(tick);
      }),
    { button: PAD_LB, count: frames },
  );
}

// ===========================================================================
// A. 1280x720 full-bleed, baked atlas requests, Enter start
// ===========================================================================

test('A: 1280x720 full-bleed canvas, oracles baked atlases 200, Enter starts gameplay, zero errors', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = attachErrorCollectors(page);
  const annotations = test.info().annotations;
  const baked: Array<{ url: string; status: number }> = [];
  page.on('response', (res) => {
    if (res.url().includes('/baked/')) baked.push({ url: res.url(), status: res.status() });
  });

  await installPixelProbe(page);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const canvas = page.locator('#game canvas');
  await expect(canvas).toHaveCount(1, { timeout: 30_000 });
  await expect(canvas).toBeVisible({ timeout: 30_000 });

  const geom = await assertFullBleed(page, '1280x720 initial');
  await waitForTitleReady(page, geom);

  // Baked schema-2 atlases: 8 atlas.json + 8 atlas.png = 16 HTTP 200 responses.
  const waitDeadline = Date.now() + 20_000;
  while (baked.length < 16 && Date.now() < waitDeadline) {
    await page.waitForTimeout(100);
  }
  const jsonRes = baked.filter((r) => /\/baked\/[^/]+\/atlas\.json$/.test(r.url));
  const pngRes = baked.filter((r) => /\/baked\/[^/]+\/atlas\.png$/.test(r.url));
  expect(jsonRes.length, `atlas.json responses: ${jsonRes.map((r) => r.url).join(', ')}`).toBe(8);
  expect(pngRes.length, `atlas.png responses: ${pngRes.map((r) => r.url).join(', ')}`).toBe(8);
  for (const r of [...jsonRes, ...pngRes]) {
    expect(r.status, `baked response status for ${r.url}`).toBe(200);
  }
  const dirs = [...new Set(jsonRes.map((r) => new URL(r.url).pathname.split('/')[2]))].sort();
  expect(dirs).toEqual([
    'grapple-anchor',
    'heavy-gear',
    'hunt-drone',
    'iron-clog',
    'punch-clock',
    'supply-crate',
    'test-turret',
    'unplugged-unit',
  ]);
  annotations.push({
    type: 'canvas',
    description: `backing=${geom.info.width}x${geom.info.height} css=${geom.info.cssWidth}x${geom.info.cssHeight} dpr=${geom.info.dpr} image-rendering=${geom.info.imageRendering}`,
  });
  annotations.push({
    type: 'baked',
    description: `atlas.json=${jsonRes.length} atlas.png=${pngRes.length} all200=true`,
  });

  const titleImg = await grabDecoded(page, '01-title.png');
  assertFullBleedScreenshot(titleImg, 1280, 720, '01-title');
  await probeSnapshot(page, 'title', undefined);

  await page.keyboard.press('Enter');
  await waitForTitleCleared(page, geom);
  const startDiff = await waitForDiff(
    page,
    'title',
    undefined,
    0.15,
    30_000,
    'title -> gameplay visual change',
  );
  const gameplayImg = await grabDecoded(page, '02-gameplay-idle.png');
  assertFullBleedScreenshot(gameplayImg, 1280, 720, '02-gameplay-idle');
  const screenshotDiff = canvasScreenshotDiff(titleImg, gameplayImg);
  expect(screenshotDiff, 'title->gameplay screenshot diff').toBeGreaterThan(0.15);
  annotations.push({
    type: 'visual',
    description: `title->gameplay probe diff=${(startDiff.ratio * 100).toFixed(2)}% screenshot diff=${(screenshotDiff * 100).toFixed(2)}%`,
  });

  await assertNoScroll(page, 'after Enter start');
  expectZeroErrors(errors, annotations);
});

// ===========================================================================
// B. 1024x768 non-16:9 full-bleed + click start
// ===========================================================================

test('B: 1024x768 (4:3) hybrid viewport — full-bleed backdrop, fit-scaled uncropped playfield, click starts, zero errors', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = attachErrorCollectors(page);
  const annotations = test.info().annotations;
  await page.setViewportSize({ width: 1024, height: 768 });
  await installPixelProbe(page);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const canvas = page.locator('#game canvas');
  await expect(canvas).toHaveCount(1, { timeout: 30_000 });
  await expect(canvas).toBeVisible({ timeout: 30_000 });

  const geom = await assertFullBleed(page, '1024x768 initial');
  expect(geom.info.innerWidth).toBe(1024);
  expect(geom.info.innerHeight).toBe(768);
  expect(geom.info.width).toBe(1024);
  expect(geom.info.height).toBe(768);
  await waitForTitleReady(page, geom);

  const titleImg = await grabDecoded(page, '09-1024x768-title.png');
  assertFullBleedScreenshot(titleImg, 1024, 768, '09-1024x768-title');
  await probeSnapshot(page, 'title-1024', undefined);

  await page.mouse.click(512, 384);
  await waitForTitleCleared(page, geom);
  const startDiff = await waitForDiff(page, 'title-1024', undefined, 0.15, 30_000, 'click start 1024');
  const gameplayImg = await grabDecoded(page, '10-1024x768-gameplay.png');
  assertFullBleedScreenshot(gameplayImg, 1024, 768, '10-1024x768-gameplay');
  const shotDiff = canvasScreenshotDiff(titleImg, gameplayImg);
  expect(shotDiff, '1024 title->gameplay screenshot diff').toBeGreaterThan(0.15);

  // Hybrid layout: fit-scaled 480x270 playfield centered in the 4:3 viewport
  // (1024x576 at y=96) with cover-scaled backdrop filling top/bottom strips.
  const fit = fitPlayfieldRect(1024, 768);
  expect(fit.x, '4:3 fit rect x').toBe(0);
  expect(fit.y, '4:3 fit rect y').toBe(96);
  expect(fit.w, '4:3 fit rect width').toBe(1024);
  expect(fit.h, '4:3 fit rect height').toBe(576);
  const borders = assertPlayfieldBordersVisible(gameplayImg, '1024x768', fit);
  const strips = assertBackdropStripsFilled(gameplayImg, '1024x768', fit);

  // Menu dim overlay stretches over the full canvas: outer backdrop strips
  // change between title (dimmed) and gameplay (undimmed) despite static parallax.
  // Title dim is light (alpha 0.24), so small channel deltas count: threshold 2.
  const titleGameTopStripDiff = pixelDiffRatio(
    titleImg,
    gameplayImg,
    { x: 20, y: 8, w: 984, h: 80 },
    2,
  );
  expect(
    titleGameTopStripDiff,
    `title dim overlay should stretch over top backdrop strip (diff ${titleGameTopStripDiff.toFixed(3)})`,
  ).toBeGreaterThan(0.4);

  annotations.push({
    type: 'layout',
    description: `1024x768 hybrid backing=1024x768 fit=${fit.w}x${fit.h}@${fit.x},${fit.y}; borders L/R/T/F=${borders.left.toFixed(2)}/${borders.right.toFixed(2)}/${borders.top.toFixed(2)}/${borders.floor.toFixed(2)}; strips tile=${strips.topTile?.toFixed(3)}/${strips.bottomTile?.toFixed(3)} visible=${strips.topVisible?.toFixed(2)}/${strips.bottomVisible?.toFixed(2)}; dimStretchDiff=${(titleGameTopStripDiff * 100).toFixed(2)}%; click start probe=${(startDiff.ratio * 100).toFixed(2)}% screenshot=${(shotDiff * 100).toFixed(2)}%`,
  });

  await assertNoScroll(page, 'after click start 1024');
  expectZeroErrors(errors, annotations);
});

// ===========================================================================
// C. Keyboard full flow
// ===========================================================================

test('C: keyboard full flow — run, crouch, crawl, pop-jump, fire, dash, clog, grapple, punch clock receipt, restart, pause/resume, reset', async ({
  page,
}) => {
  test.setTimeout(480_000);
  const errors = attachErrorCollectors(page);
  const annotations = test.info().annotations;
  await installPixelProbe(page);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const canvas = page.locator('#game canvas');
  await expect(canvas).toHaveCount(1, { timeout: 30_000 });
  await expect(canvas).toBeVisible({ timeout: 30_000 });

  const geom = await assertFullBleed(page, 'keyboard flow');
  await waitForTitleReady(page, geom);
  await page.keyboard.press('Enter');
  await waitForTitleCleared(page, geom);
  await waitFrames(page, 1);

  const { playerRegion, promptRegion, receiptRegion } = geom;

  // ---- Crouch: hold Down on solid ground; pose change must be visible ----
  await probeSnapshot(page, 'idle-a', playerRegion);
  await waitFrames(page, 3);
  const idleDrift = await probeDiff(page, 'idle-a', playerRegion, 8);
  await probeSnapshot(page, 'stand', playerRegion);
  await page.keyboard.down('ArrowDown');
  await waitFrames(page, 2);
  const crouchDiff = await probeDiff(page, 'stand', playerRegion, 8);
  expect(
    crouchDiff.ratio,
    `holding Down should visibly crouch the player (crouch diff ${crouchDiff.ratio.toFixed(4)}, idle drift ${idleDrift.ratio.toFixed(4)})`,
  ).toBeGreaterThan(0.02);
  expect(crouchDiff.ratio, 'crouch change must exceed idle animation drift').toBeGreaterThan(idleDrift.ratio * 1.5);
  const crouchImg = await grabDecoded(page, '04-crouch.png');
  assertFullBleedScreenshot(crouchImg, 1280, 720, '04-crouch');
  await page.keyboard.up('ArrowDown');
  await waitFrames(page, 2);
  annotations.push({
    type: 'crouch',
    description: `idleDrift=${(idleDrift.ratio * 100).toFixed(2)}% crouchDiff=${(crouchDiff.ratio * 100).toFixed(2)}%`,
  });

  // ---- Duck + Right crawl: crouched slow movement + crawl pose ----
  const crawlRegion = sceneRegion(geom.info, LOGICAL_CRAWL);
  await probeSnapshot(page, 'pre-crawl', crawlRegion);
  await page.keyboard.down('ArrowDown');
  await page.keyboard.down('ArrowRight');
  await waitFrames(page, 4);
  const crawlDiff = await probeDiff(page, 'pre-crawl', crawlRegion, 8);
  expect(
    crawlDiff.ratio,
    `Down+Right crawl should visibly move/change the hero (diff ${crawlDiff.ratio.toFixed(4)})`,
  ).toBeGreaterThan(0.02);
  const crawlImg = await grabDecoded(page, '16-crawl.png');
  assertFullBleedScreenshot(crawlImg, 1280, 720, '16-crawl');
  await page.keyboard.up('ArrowRight');
  await page.keyboard.up('ArrowDown');
  await waitFrames(page, 2);

  // Reset to the pristine spawn so pop-jump is measured at the known hero region.
  await page.keyboard.press('KeyR');
  await waitFrames(page, 2);

  // ---- Down+Space pop-jump: crouched jump launches full airborne jump ----
  await page.keyboard.down('ArrowDown');
  await waitFrames(page, 2);
  const preJumpStats = await probeStats(page, crawlRegion);
  await probeSnapshot(page, 'pre-popjump', crawlRegion);
  await page.keyboard.down('Space');
  await waitFrames(page, 1);
  const jumpStats = await probeStats(page, crawlRegion);
  const jumpDiff = await probeDiff(page, 'pre-popjump', crawlRegion, 8);
  expect(
    jumpDiff.ratio,
    `Down+Space pop-jump should visibly launch the hero (diff ${jumpDiff.ratio.toFixed(4)})`,
  ).toBeGreaterThan(0.005);
  expect(
    jumpStats.crimsonPixels,
    `pop-jump hero crimson signature visible (pixels ${jumpStats.crimsonPixels})`,
  ).toBeGreaterThanOrEqual(2);
  expect(
    jumpStats.crimsonMeanY,
    `pop-jump hero should rise off the floor (preY ${preJumpStats.crimsonMeanY.toFixed(2)} -> ${jumpStats.crimsonMeanY.toFixed(2)})`,
  ).toBeGreaterThan(preJumpStats.crimsonMeanY + 0.08);
  const crouchJumpImg = await grabDecoded(page, '17-crouch-jump.png');
  assertFullBleedScreenshot(crouchJumpImg, 1280, 720, '17-crouch-jump');
  await page.keyboard.up('Space');
  await page.keyboard.up('ArrowDown');
  await waitFrames(page, 2);
  annotations.push({
    type: 'crawl-jump',
    description: `crawlDiff=${(crawlDiff.ratio * 100).toFixed(2)}% popJumpDiff=${(jumpDiff.ratio * 100).toFixed(2)}% preCrimson=${preJumpStats.crimsonPixels}@y${preJumpStats.crimsonMeanY.toFixed(2)} airborneCrimson=${jumpStats.crimsonPixels}@y${jumpStats.crimsonMeanY.toFixed(2)}`,
  });

  // ---- Run right + screenshot while running, then return left ----
  await page.keyboard.down('ArrowRight');
  await waitFrames(page, 1);
  const runImg = await grabDecoded(page, '03-run.png');
  assertFullBleedScreenshot(runImg, 1280, 720, '03-run');
  await page.keyboard.up('ArrowRight');
  await waitFrames(page, 2);
  const runDiff = await probeDiff(page, 'stand', playerRegion, 8);
  expect(runDiff.ratio, `running should visibly change the player region (diff ${runDiff.ratio.toFixed(4)})`).toBeGreaterThan(0.02);
  await assertNoScroll(page, 'after run');
  await holdKeyFrames(page, 'ArrowLeft', 5);
  await waitFrames(page, 2);

  // ---- Jump, aim up, fire burst (screenshot), Z tap ----
  await tapKeyFrames(page, 'Space');
  await tapKeyFrames(page, 'ArrowUp');
  await page.keyboard.down('KeyJ');
  await waitFrames(page, 1);
  const fireImg = await grabDecoded(page, '05-fire.png');
  assertFullBleedScreenshot(fireImg, 1280, 720, '05-fire');
  await page.keyboard.up('KeyJ');
  await waitFrames(page, 1);
  await tapKeyFrames(page, 'KeyZ');

  // ---- Dash (L, cooldown gap, C), clog (U/Q), grapple (I/E), lock aim + move ----
  await tapKeyFrames(page, 'KeyL');
  await waitFrames(page, 5);
  await tapKeyFrames(page, 'KeyC');
  await tapKeyFrames(page, 'KeyU');
  await tapKeyFrames(page, 'KeyQ');
  await tapKeyFrames(page, 'KeyI');
  await tapKeyFrames(page, 'KeyE');
  await page.keyboard.down('ShiftLeft');
  await waitFrames(page, 1);
  await holdKeyFrames(page, 'KeyD', 1);
  await page.keyboard.up('ShiftLeft');
  await waitFrames(page, 2);
  await assertNoScroll(page, 'after keyboard actions');

  // Let airborne states settle before walking to the punch clock.
  await waitFrames(page, 16);

  // ---- Walk to punch clock with small frame-based pulses, detect prompt ----
  let punched = false;
  let totalPulses = 0;
  let attempts = 0;
  let promptRatio = 0;
  for (let attempt = 0; attempt < 2 && !punched; attempt++) {
    if (attempt > 0) {
      await page.keyboard.press('KeyR');
      await waitFrames(page, 2);
    }
    let promptStats = await probeStats(page, promptRegion);
    let pulses = 0;
    while (promptStats.greenRatio < 0.01 && pulses < 12) {
      await holdKeyFrames(page, 'ArrowRight', 3);
      await waitFrames(page, 1);
      promptStats = await probeStats(page, promptRegion);
      pulses += 1;
      totalPulses += 1;
    }
    promptRatio = promptStats.greenRatio;
    if (promptStats.greenRatio < 0.01) continue;
    attempts += 1;
    await page.keyboard.press('Enter');
    const receiptStats = await waitForStats(
      page,
      receiptRegion,
      (s) => s.brightRatio >= 0.5,
      15_000,
      'Enter at clock prompt opens receipt',
    );
    if (receiptStats.brightRatio >= 0.5) punched = true;
  }
  expect(
    punched,
    `expected Enter at the clock prompt to open the receipt (prompt green ${promptRatio.toFixed(3)}, pulses ${totalPulses}, attempts ${attempts})`,
  ).toBe(true);
  annotations.push({
    type: 'punch',
    description: `prompt green=${(promptRatio * 100).toFixed(2)}% after ${totalPulses} pulses (${attempts} attempt(s))`,
  });

  // ---- Receipt stays open >= 800 ms ----
  const receiptOpenedAt = Date.now();
  await page.waitForTimeout(800);
  const receiptStill = await probeStats(page, receiptRegion);
  expect(Date.now() - receiptOpenedAt, 'receipt stability observation time').toBeGreaterThanOrEqual(800);
  expect(
    receiptStill.brightRatio,
    `receipt must stay open after punching Enter (bright ${receiptStill.brightRatio.toFixed(3)})`,
  ).toBeGreaterThanOrEqual(0.5);
  const receiptImg = await grabDecoded(page, '06-receipt.png');
  assertFullBleedScreenshot(receiptImg, 1280, 720, '06-receipt');
  await assertNoScroll(page, 'at receipt');

  // ---- Enter restarts from receipt ----
  await page.keyboard.press('Enter');
  const cleared = await waitForStats(
    page,
    receiptRegion,
    (s) => s.brightRatio <= 0.15,
    15_000,
    'Enter restarts from receipt (receipt clears)',
  );
  expect(cleared.brightRatio).toBeLessThanOrEqual(0.15);
  const fresh = await probeSnapshot(page, 'fresh', undefined);

  // ---- Escape pauses: frozen Pause overlay ----
  await page.keyboard.press('Escape');
  const paused = await waitForFrozen(page, undefined, fresh.hash, 20_000, 'Escape pause overlay');
  expect(paused.brightRatio, 'pause screen is not the receipt').toBeLessThan(0.15);
  const pausedVsFresh = await probeDiff(page, 'fresh', undefined, 8);
  expect(
    pausedVsFresh.ratio,
    `paused overlay should visibly replace gameplay (diff ${pausedVsFresh.ratio.toFixed(4)})`,
  ).toBeGreaterThan(0.05);
  const pauseImg = await grabDecoded(page, '07-pause.png');
  assertFullBleedScreenshot(pauseImg, 1280, 720, '07-pause');
  const pausedSnap = await probeSnapshot(page, 'paused', undefined);
  // Confirm frozen across consecutive frames while paused.
  const pausedAgain = await probeStats(page);
  expect(pausedAgain.hash, 'paused canvas stays frozen').toBe(pausedSnap.hash);

  // ---- Escape resumes ----
  await page.keyboard.press('Escape');
  const resumeDeadline = Date.now() + 15_000;
  let resumed: ProbeStats | null = null;
  while (Date.now() < resumeDeadline) {
    const s = await probeStats(page);
    if (s.hash !== pausedSnap.hash) {
      resumed = s;
      break;
    }
  }
  expect(resumed, 'Escape resumes from pause').not.toBeNull();
  const resumeDiff = await probeDiff(page, 'paused', undefined, 8);
  expect(resumeDiff.ratio, 'resuming changes canvas away from pause overlay').toBeGreaterThan(0.05);
  expect(resumed?.brightRatio ?? 1, 'resumed gameplay has no receipt').toBeLessThan(0.15);
  annotations.push({
    type: 'flow',
    description: `pauseDiff=${(pausedVsFresh.ratio * 100).toFixed(2)}% resumeDiff=${(resumeDiff.ratio * 100).toFixed(2)}%`,
  });

  // ---- R resets anytime ----
  await page.keyboard.press('KeyR');
  await waitFrames(page, 2);
  const resetReceipt = await probeStats(page, receiptRegion);
  expect(resetReceipt.brightRatio, 'no receipt after R reset').toBeLessThan(0.15);
  const resetPrompt = await probeStats(page, promptRegion);
  expect(resetPrompt.greenRatio, 'R reset returns player away from clock prompt').toBeLessThan(0.01);
  const resetImg = await grabDecoded(page, '08-after-reset.png');
  assertFullBleedScreenshot(resetImg, 1280, 720, '08-after-reset');
  await assertNoScroll(page, 'after keyboard flow');
  expectZeroErrors(errors, annotations);
});

// ===========================================================================
// D. Mocked gamepad-only flow
// ===========================================================================

test('D: mocked gamepad-only flow — A start/jump/punch/restart, stick walk, buttons, Start pause/resume', async ({
  page,
}) => {
  test.setTimeout(420_000);
  const errors = attachErrorCollectors(page);
  const annotations = test.info().annotations;
  await installMockGamepad(page);
  await installPixelProbe(page);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const canvas = page.locator('#game canvas');
  await expect(canvas).toHaveCount(1, { timeout: 30_000 });
  await expect(canvas).toBeVisible({ timeout: 30_000 });

  const geom = await assertFullBleed(page, 'gamepad flow');
  await waitForTitleReady(page, geom);
  const { playerRegion, promptRegion, receiptRegion } = geom;

  // A starts from title.
  await probeSnapshot(page, 'pad-title', undefined);
  await padTap(page, PAD_A);
  await waitForTitleCleared(page, geom);
  const startDiff = await waitForDiff(page, 'pad-title', undefined, 0.15, 20_000, 'pad A starts gameplay');
  annotations.push({ type: 'pad', description: `A start diff=${(startDiff.ratio * 100).toFixed(2)}%` });
  await waitFrames(page, 1);

  // Left stick moves the player, then push all the way back to the left wall
  // so jumps/dashes and the clock walk stay on the floor far from the clock.
  await probeSnapshot(page, 'pad-player', playerRegion);
  await padAxisFrames(page, 0, 1, 3);
  const moveDiff = await probeDiff(page, 'pad-player', playerRegion, 8);
  expect(
    moveDiff.ratio,
    `left stick should visibly move the player (diff ${moveDiff.ratio.toFixed(4)})`,
  ).toBeGreaterThan(0.02);
  await padAxisFrames(page, 0, -1, 8);
  await waitFrames(page, 1);

  // Buttons: hold stick up for X fire (aim up, no horizontal recoil), then
  // A jump, B dash left into the wall, Y clog, RB grapple, LB lock aim+stick.
  await probeSnapshot(page, 'pad-pre-actions', undefined);
  await padSetAxis(page, 1, -1);
  await waitFrames(page, 1);
  await padTap(page, PAD_X);
  await padSetAxis(page, 1, 0);
  await waitFrames(page, 1);
  await padTap(page, PAD_A);
  await padTap(page, PAD_B);
  await padTap(page, PAD_Y);
  await padTap(page, PAD_RB);
  await padLockAimMove(page, 2);
  const actionDiff = await probeDiff(page, 'pad-pre-actions', undefined, 8);
  expect(
    actionDiff.ratio,
    `gamepad actions should visibly change the scene (diff ${actionDiff.ratio.toFixed(4)})`,
  ).toBeGreaterThan(0.01);
  await waitFrames(page, 12);
  const prePunchReceipt = await probeStats(page, receiptRegion);
  expect(
    prePunchReceipt.brightRatio,
    `pad actions must not accidentally punch the clock (receipt bright ${prePunchReceipt.brightRatio.toFixed(3)})`,
  ).toBeLessThan(0.15);
  const preWalkPrompt = await probeStats(page, promptRegion);
  expect(
    preWalkPrompt.greenRatio,
    `pad actions should leave the player away from the clock prompt (green ${preWalkPrompt.greenRatio.toFixed(3)})`,
  ).toBeLessThan(0.01);

  // Walk to punch clock with stick pulses + prompt detection.
  let punched = false;
  let totalPulses = 0;
  let promptAttempts = 0;
  let promptRatio = 0;
  for (let attempt = 0; attempt < 3 && !punched; attempt++) {
    if (attempt > 0) {
      await padAxisFrames(page, 0, -1, 8);
      await waitFrames(page, 1);
    }
    let promptStats = await probeStats(page, promptRegion);
    let pulses = 0;
    while (promptStats.greenRatio < 0.01 && pulses < 12) {
      await padAxisFrames(page, 0, 1, 3);
      promptStats = await probeStats(page, promptRegion);
      pulses += 1;
      totalPulses += 1;
    }
    promptRatio = promptStats.greenRatio;
    if (promptStats.greenRatio < 0.01) continue;
    promptAttempts += 1;
    await padTap(page, PAD_A);
    const receiptStats = await waitForStats(
      page,
      receiptRegion,
      (s) => s.brightRatio >= 0.5,
      15_000,
      'pad A near clock opens receipt',
    );
    if (receiptStats.brightRatio >= 0.5) punched = true;
  }
  expect(
    punched,
    `expected pad A near clock to punch and open receipt (prompt green ${promptRatio.toFixed(3)}, pulses ${totalPulses}, attempts ${promptAttempts})`,
  ).toBe(true);
  expect(totalPulses, 'gamepad flow must walk to the punch clock before punching').toBeGreaterThan(0);
  annotations.push({
    type: 'pad',
    description: `stick pulses=${totalPulses} prompt green=${(promptRatio * 100).toFixed(2)}% attempts=${promptAttempts}; A punch opened receipt`,
  });

  // Receipt must stay open >= 800ms (punching A must not also restart).
  const receiptOpenedAt = Date.now();
  await page.waitForTimeout(800);
  const receiptStable = await probeStats(page, receiptRegion);
  expect(Date.now() - receiptOpenedAt).toBeGreaterThanOrEqual(800);
  expect(
    receiptStable.brightRatio,
    `pad A punch receipt must stay open (bright ${receiptStable.brightRatio.toFixed(3)})`,
  ).toBeGreaterThanOrEqual(0.5);
  const padReceiptImg = await grabDecoded(page, '11-pad-receipt.png');
  assertFullBleedScreenshot(padReceiptImg, 1280, 720, '11-pad-receipt');

  // A restarts from receipt.
  await padTap(page, PAD_A);
  const cleared = await waitForStats(
    page,
    receiptRegion,
    (s) => s.brightRatio <= 0.15,
    15_000,
    'pad A restarts from receipt',
  );
  expect(cleared.brightRatio).toBeLessThanOrEqual(0.15);
  const fresh = await probeSnapshot(page, 'pad-fresh', undefined);

  // Start pauses: frozen Pause overlay.
  await padTap(page, PAD_START);
  const paused = await waitForFrozen(page, undefined, fresh.hash, 20_000, 'pad Start pause overlay');
  expect(paused.brightRatio, 'pad pause is not the receipt').toBeLessThan(0.15);
  const pausedVsFresh = await probeDiff(page, 'pad-fresh', undefined, 8);
  expect(
    pausedVsFresh.ratio,
    `pad Start pause should visibly replace gameplay (diff ${pausedVsFresh.ratio.toFixed(4)})`,
  ).toBeGreaterThan(0.05);
  const padPauseImg = await grabDecoded(page, '12-pad-pause.png');
  assertFullBleedScreenshot(padPauseImg, 1280, 720, '12-pad-pause');
  const pausedSnap = await probeSnapshot(page, 'pad-paused', undefined);
  const pausedAgain = await probeStats(page);
  expect(pausedAgain.hash, 'pad paused canvas stays frozen').toBe(pausedSnap.hash);

  // Start resumes.
  await padTap(page, PAD_START);
  const resumeDeadline = Date.now() + 15_000;
  let resumed: ProbeStats | null = null;
  while (Date.now() < resumeDeadline) {
    const s = await probeStats(page);
    if (s.hash !== pausedSnap.hash) {
      resumed = s;
      break;
    }
  }
  expect(resumed, 'pad Start resumes from pause').not.toBeNull();
  const resumeDiff = await probeDiff(page, 'pad-paused', undefined, 8);
  expect(resumeDiff.ratio, 'pad resume changes canvas away from pause overlay').toBeGreaterThan(0.05);
  expect(resumed?.brightRatio ?? 1, 'resumed pad gameplay has no receipt').toBeLessThan(0.15);
  annotations.push({
    type: 'pad',
    description: `Start pause diff=${(pausedVsFresh.ratio * 100).toFixed(2)}% Start resume diff=${(resumeDiff.ratio * 100).toFixed(2)}%`,
  });

  await assertNoScroll(page, 'after gamepad flow');
  expectZeroErrors(errors, annotations);
});

// ===========================================================================
// E. Baked atlas fallback (schema 1, HTTP 200)
// ===========================================================================

test('E: schema-1 baked atlas response (HTTP 200) falls back silently to procedural art and still plays', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = attachErrorCollectors(page);
  const annotations = test.info().annotations;
  const fulfilled: string[] = [];
  const bakedRequests: Array<{ url: string; resource: string }> = [];
  const bakedResponses: Array<{ url: string; status: number }> = [];

  await page.route('**/baked/**/atlas.json', async (route) => {
    const url = route.request().url();
    fulfilled.push(url);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ schema: 1 }),
    });
  });
  page.on('request', (req) => {
    if (req.url().includes('/baked/')) bakedRequests.push({ url: req.url(), resource: req.resourceType() });
  });
  page.on('response', (res) => {
    if (res.url().includes('/baked/')) bakedResponses.push({ url: res.url(), status: res.status() });
  });

  await installPixelProbe(page);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const canvas = page.locator('#game canvas');
  await expect(canvas).toHaveCount(1, { timeout: 30_000 });
  await expect(canvas).toBeVisible({ timeout: 30_000 });

  const geom = await assertFullBleed(page, 'fallback');
  await waitForTitleReady(page, geom);

  expect(fulfilled.length, 'schema-1 atlas.json interceptions').toBe(8);
  expect(new Set(fulfilled).size).toBe(8);
  expect(
    bakedRequests.filter((r) => r.url.endsWith('/atlas.png')).length,
    'schema-1 fallback must not load atlas.png',
  ).toBe(0);
  for (const r of bakedResponses) {
    expect(r.status, `fallback atlas response ${r.url}`).toBe(200);
  }
  await probeSnapshot(page, 'fallback-title', undefined);

  await page.keyboard.press('Enter');
  await waitForTitleCleared(page, geom);
  await waitForDiff(page, 'fallback-title', undefined, 0.15, 30_000, 'fallback title->gameplay');
  await waitFrames(page, 1);

  // Exercise movement + fire with procedural art.
  await holdKeyFrames(page, 'ArrowRight', 2);
  await waitFrames(page, 1);
  await tapKeyFrames(page, 'KeyJ');
  await waitFrames(page, 1);
  const fallbackGameplay = await waitForDiff(page, 'fallback-title', undefined, 0.15, 10_000, 'fallback gameplay diff');
  const fallbackImg = await grabDecoded(page, '13-fallback-gameplay.png');
  assertFullBleedScreenshot(fallbackImg, 1280, 720, '13-fallback-gameplay');
  annotations.push({
    type: 'fallback',
    description: `schema1 atlas.json=8 HTTP200; atlas.png requests=0; gameplay diff=${(fallbackGameplay.ratio * 100).toFixed(2)}%`,
  });
  await assertNoScroll(page, 'after fallback gameplay');
  expectZeroErrors(errors, annotations);
});

// ===========================================================================
// F. Parallax static when idle, moves with the player, settles after stop
// ===========================================================================

test('F: parallax backdrop is static when idle, scrolls with player movement, and settles after stopping', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = attachErrorCollectors(page);
  const annotations = test.info().annotations;
  await installPixelProbe(page);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const canvas = page.locator('#game canvas');
  await expect(canvas).toHaveCount(1, { timeout: 30_000 });
  await expect(canvas).toBeVisible({ timeout: 30_000 });

  const geom = await assertFullBleed(page, 'parallax');
  await waitForTitleReady(page, geom);
  await page.keyboard.press('Enter');
  await waitForTitleCleared(page, geom);
  await waitFrames(page, 2);

  // Midground pine/forest parallax region: no HUD, no entities/floor.
  const bgRegion: Region = { x: 420, y: 440, w: 360, h: 100 };

  // Idle: identical across frames.
  const idleA = await probeStats(page, bgRegion);
  await waitFrames(page, 3);
  const idleB = await probeStats(page, bgRegion);
  expect(idleB.hash, `idle backdrop must be static (a=${idleA.hash}, b=${idleB.hash})`).toBe(idleA.hash);
  await probeSnapshot(page, 'bg-idle', bgRegion);

  // Move right 5 frames, stop: backdrop shifts with the player.
  await holdKeyFrames(page, 'ArrowRight', 5);
  await waitFrames(page, 2);
  const movedDiff = await probeDiff(page, 'bg-idle', bgRegion, 8);
  expect(
    movedDiff.ratio,
    `player movement should scroll the backdrop (diff ${movedDiff.ratio.toFixed(4)})`,
  ).toBeGreaterThan(0.01);

  // After stopping, the backdrop becomes static again (two identical frames).
  let stable: ProbeStats | null = null;
  let prevHash: number | null = idleA.hash;
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    const s = await probeStats(page, bgRegion);
    if (prevHash !== null && s.hash === prevHash && s.hash !== idleA.hash) {
      stable = s;
      break;
    }
    prevHash = s.hash;
  }
  expect(stable, 'backdrop should settle to a static frame after stopping').not.toBeNull();
  const settledDiff = await probeDiff(page, 'bg-idle', bgRegion, 8);
  expect(
    settledDiff.ratio,
    `settled backdrop should remain shifted vs idle (diff ${settledDiff.ratio.toFixed(4)})`,
  ).toBeGreaterThan(0.01);

  annotations.push({
    type: 'parallax',
    description: `idle hash equal=true; move diff=${(movedDiff.ratio * 100).toFixed(2)}%; settled diff=${(settledDiff.ratio * 100).toFixed(2)}% static=true`,
  });
  await assertNoScroll(page, 'after parallax test');
  expectZeroErrors(errors, annotations);
});

// ===========================================================================
// G. 1680x720 (21:9) hybrid viewport — backdrop side strips + full-height room
// ===========================================================================

test('G: 1680x720 (21:9) hybrid viewport — backdrop-filled side strips and full-height fit-scaled playfield, zero errors', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = attachErrorCollectors(page);
  const annotations = test.info().annotations;
  await page.setViewportSize({ width: 1680, height: 720 });
  await installPixelProbe(page);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const canvas = page.locator('#game canvas');
  await expect(canvas).toHaveCount(1, { timeout: 30_000 });
  await expect(canvas).toBeVisible({ timeout: 30_000 });

  const geom = await assertFullBleed(page, '1680x720 initial');
  expect(geom.info.innerWidth).toBe(1680);
  expect(geom.info.innerHeight).toBe(720);
  expect(geom.info.width).toBe(1680);
  expect(geom.info.height).toBe(720);
  await waitForTitleReady(page, geom);

  const titleImg = await grabDecoded(page, '14-1680x720-title.png');
  assertFullBleedScreenshot(titleImg, 1680, 720, '14-1680x720-title');
  await probeSnapshot(page, 'title-1680', undefined);

  await page.keyboard.press('Enter');
  await waitForTitleCleared(page, geom);
  const startDiff = await waitForDiff(page, 'title-1680', undefined, 0.15, 30_000, 'Enter start 1680');
  const gameplayImg = await grabDecoded(page, '15-1680x720-gameplay.png');
  assertFullBleedScreenshot(gameplayImg, 1680, 720, '15-1680x720-gameplay');
  const shotDiff = canvasScreenshotDiff(titleImg, gameplayImg);
  expect(shotDiff, '1680 title->gameplay screenshot diff').toBeGreaterThan(0.15);

  // 21:9: playfield scales to full height (1280x720) centered at x=200; the
  // 200px side strips are cover-scaled backdrop (not black bars, not tiles).
  const fit = fitPlayfieldRect(1680, 720);
  expect(fit.x, '21:9 fit rect x').toBe(200);
  expect(fit.y, '21:9 fit rect y').toBe(0);
  expect(fit.w, '21:9 fit rect width').toBe(1280);
  expect(fit.h, '21:9 fit rect height').toBe(720);
  const borders = assertPlayfieldBordersVisible(gameplayImg, '1680x720', fit);
  const strips = assertBackdropStripsFilled(gameplayImg, '1680x720', fit);

  // Title dim alpha 0.24: use threshold 2 to detect the light full-canvas dim.
  const titleGameLeftStripDiff = pixelDiffRatio(titleImg, gameplayImg, { x: 4, y: 20, w: 180, h: 680 }, 2);
  const titleGameRightStripDiff = pixelDiffRatio(titleImg, gameplayImg, { x: 1496, y: 20, w: 180, h: 680 }, 2);
  expect(
    titleGameLeftStripDiff,
    `title dim overlay should stretch over left side strip (diff ${titleGameLeftStripDiff.toFixed(3)})`,
  ).toBeGreaterThan(0.4);
  expect(
    titleGameRightStripDiff,
    `title dim overlay should stretch over right side strip (diff ${titleGameRightStripDiff.toFixed(3)})`,
  ).toBeGreaterThan(0.4);

  annotations.push({
    type: 'layout',
    description: `1680x720 hybrid backing=1680x720 fit=${fit.w}x${fit.h}@${fit.x},${fit.y}; borders L/R/T/F=${borders.left.toFixed(2)}/${borders.right.toFixed(2)}/${borders.top.toFixed(2)}/${borders.floor.toFixed(2)}; side strips tile=${strips.leftTile?.toFixed(3)}/${strips.rightTile?.toFixed(3)} visible=${strips.leftVisible?.toFixed(2)}/${strips.rightVisible?.toFixed(2)}; dimStretchDiff=${(titleGameLeftStripDiff * 100).toFixed(2)}%/${(titleGameRightStripDiff * 100).toFixed(2)}%; start diff=${(startDiff.ratio * 100).toFixed(2)}% screenshot=${(shotDiff * 100).toFixed(2)}%`,
  });

  await assertNoScroll(page, 'after 21:9 start');
  expectZeroErrors(errors, annotations);
});

// ===========================================================================
// H. Title attract demo: live sim below marquee, HUD hidden, clean mid-demo start
// ===========================================================================

test('H: title attract demo animates below marquee with HUD hidden; mid-demo Enter/click/pad-A starts a pristine run', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = attachErrorCollectors(page);
  const annotations = test.info().annotations;
  // 480x270 runs much faster under SwiftShader (~0.45x sim/wall vs ~0.09x at 720p).
  await page.setViewportSize({ width: 480, height: 270 });
  await installMockGamepad(page);
  await installPixelProbe(page);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const canvas = page.locator('#game canvas');
  await expect(canvas).toHaveCount(1, { timeout: 30_000 });
  await expect(canvas).toBeVisible({ timeout: 30_000 });

  const geom = await assertFullBleed(page, 'attract demo 480x270');
  await waitForTitleReady(page, geom);

  // Title UI/band present (green PLAY box) and HUD hidden (no green HP bar).
  const titlePlay = await probeStats(page, geom.playRegion);
  const titleHp = await probeStats(page, geom.hpRegion);
  expect(titlePlay.greenRatio, 'title PLAY UI present').toBeGreaterThan(0.02);
  const titlePrompt = await probeStats(page, geom.promptRegion);
  expect(titlePrompt.greenRatio, 'interaction prompt hidden on title').toBeLessThan(0.01);
  expect(titleHp.greenRatio, `HUD hidden on title (HP green ${titleHp.greenRatio.toFixed(3)})`).toBeLessThan(0.05);

  // Lower playfield (below the marquee band) visibly animates as the demo runs.
  await probeSnapshot(page, 'attract-lower', geom.lowerDemoRegion);
  const lowerAnim = await waitForDiff(
    page,
    'attract-lower',
    geom.lowerDemoRegion,
    0.01,
    30_000,
    'attract demo animates lower playfield',
  );
  const lowerProgress = await waitForDiff(
    page,
    'attract-lower',
    geom.lowerDemoRegion,
    0.05,
    30_000,
    'attract demo visibly progresses',
  );
  const attractShot = await grabDecoded(page, '18-attract-demo-title.png');
  assertFullBleedScreenshot(attractShot, 480, 270, '18-attract-demo-title');
  annotations.push({
    type: 'attract',
    description: `480x270 title PLAY green=${(titlePlay.greenRatio * 100).toFixed(1)}% HP green=${titleHp.greenRatio.toFixed(3)} (HUD hidden); lower diff=${(lowerAnim.ratio * 100).toFixed(2)}% -> ${(lowerProgress.ratio * 100).toFixed(2)}%`,
  });

  // Wait until the demo hero has run out of spawn (mid-demo), then start via Enter.
  await waitForTitleDemoAway(page, geom);
  await waitFrames(page, 8);
  await page.keyboard.press('Enter');
  await waitForTitleCleared(page, geom);
  await waitFrames(page, 2);
  const freshEnter = await assertFreshRunAfterTitleStart(page, geom, 'mid-demo Enter');
  const freshShot = await grabDecoded(page, '19-mid-demo-start-fresh.png');
  assertFullBleedScreenshot(freshShot, 480, 270, '19-mid-demo-start-fresh');

  // Mid-demo click start on a fresh reload.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#game canvas')).toHaveCount(1, { timeout: 30_000 });
  await expect(page.locator('#game canvas')).toBeVisible({ timeout: 30_000 });
  await waitForTitleReady(page, geom);
  await waitForTitleDemoAway(page, geom);
  await waitFrames(page, 8);
  await page.mouse.click(240, 135);
  await waitForTitleCleared(page, geom);
  await waitFrames(page, 2);
  const freshClick = await assertFreshRunAfterTitleStart(page, geom, 'mid-demo click');

  // Mid-demo pad A start on a fresh reload (mock gamepad persists addInitScript).
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#game canvas')).toHaveCount(1, { timeout: 30_000 });
  await expect(page.locator('#game canvas')).toBeVisible({ timeout: 30_000 });
  await waitForTitleReady(page, geom);
  await waitForTitleDemoAway(page, geom);
  await waitFrames(page, 8);
  await padTap(page, PAD_A);
  await waitForTitleCleared(page, geom);
  await waitFrames(page, 2);
  const freshPad = await assertFreshRunAfterTitleStart(page, geom, 'mid-demo pad A');

  annotations.push({
    type: 'mid-demo-start',
    description: `Enter: hpGreen=${freshEnter.hpGreen.toFixed(2)} crimson=${freshEnter.heroCrimson}@y${freshEnter.heroMeanY.toFixed(2)} receipt=${freshEnter.receiptBright.toFixed(3)}; click: hpGreen=${freshClick.hpGreen.toFixed(2)} crimson=${freshClick.heroCrimson}@y${freshClick.heroMeanY.toFixed(2)} receipt=${freshClick.receiptBright.toFixed(3)}; padA: hpGreen=${freshPad.hpGreen.toFixed(2)} crimson=${freshPad.heroCrimson}@y${freshPad.heroMeanY.toFixed(2)} receipt=${freshPad.receiptBright.toFixed(3)}`,
  });

  await assertNoScroll(page, 'after attract demo test');
  expectZeroErrors(errors, annotations);
});
