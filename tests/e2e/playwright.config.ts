/**
 * Playwright configuration for machinenstuermer Phase 0 (T801).
 *
 * Serves the built `dist/` bundle via `vite preview` on 127.0.0.1:4173 and runs
 * headless Chromium at 1280x720. The canvas is full-bleed 100vw x 100vh
 * (backing = CSS px x DPR capped at 2); the 480x270 playfield + HUD are
 * fit-scaled and centered while the backdrop/parallax is cover-scaled behind.
 * Suite also covers 1024x768 (4:3) and 1680x720 (21:9) viewports.
 * Run with:
 *   npx playwright test -c tests/e2e/playwright.config.ts
 *   npm run test:e2e
 */

import { defineConfig, devices } from 'playwright/test';

// Absolute paths derived from this config file so the suite works regardless
// of the caller's cwd (`playwright test -c tests/e2e/...` from repo root).
const repoRoot = new URL('../..', import.meta.url).pathname;
const testDir = new URL('.', import.meta.url).pathname;
const artifactsRoot = new URL('../../test-results', import.meta.url).pathname;
const reportJson = new URL(
  '../../test-results/playwright-report.json',
  import.meta.url,
).pathname;

export default defineConfig({
  testDir,
  testMatch: '**/*.spec.ts',
  outputDir: `${artifactsRoot}/playwright-output`,
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  workers: 1,
  timeout: 300_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [
    ['list'],
    ['json', { outputFile: reportJson }],
  ],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    headless: true,
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 720 },
        deviceScaleFactor: 1,
        headless: true,
      },
    },
  ],
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    cwd: repoRoot,
    reuseExistingServer: true,
    timeout: 60_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
