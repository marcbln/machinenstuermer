import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  // Dev port reserved in ~/devel/port-map/ports-private.yaml (machinenstuermer: 5197).
  server: {
    host: '127.0.0.1',
    port: 5197,
    strictPort: true,
  },
  // Production preview keeps Vite's default 4173, which Playwright's webServer owns.
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
  },
  // Vitest covers pure simulation unit tests only; Playwright specs under
  // tests/e2e use the `playwright/test` runner and must not be collected here.
  test: {
    include: ['tests/sim/**/*.test.ts'],
  },
});
