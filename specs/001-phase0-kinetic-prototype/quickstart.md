# Quickstart: Phase 0 — Kinetic Graybox Prototype

**Feature**: `001-phase0-kinetic-prototype`
**Date**: 2026-12-24

## Prerequisites

- Node.js (v20+ recommended; verified locally on v26.13.1) and npm
- Project dependencies installed (`npm install`)
- Playwright Chromium browser installed for smoke tests (`npx playwright install chromium`)

## Install & Run Locally

```bash
npm install
npm run dev
```

Open the printed Vite URL; the game renders in a 480×270 letterboxed pixel-perfect canvas inside a black host page.

## Production Build & Preview

```bash
npm run build
npx vite preview --port 4173
```

Open `http://localhost:4173` in a desktop browser at `1280×720` for verification.

## Phase 0 Player Controls (P1 Keyboard)

| Action | Keys |
| :--- | :--- |
| Move / 8-way aim | `WASD` / `Arrow Keys` |
| Fire Pile-Driver | `J` / `Z` |
| Jump | `K` / `X` / `Space` |
| Dash (deflect pellets) | `L` / `C` |
| Throw Iron Clog (*Sabot*) | `U` / `Q` |
| Fire Scrap-Whirl Grapple | `I` / `E` |
| Lock Aim | `Shift` |
| Punch clock / interact | `Enter` (while standing within reach of the punch clock) |
| Start / Play | `Enter`, `Space`, or click `PLAY` / canvas |
| Reset room / pause (if implemented) | `R` / `Escape` |

Arrow keys and `Space` must not scroll the page (`preventDefault`).

## Verification Gates (must all pass)

```bash
# 1. Type-check
npx tsc --noEmit

# 2. Simulation unit tests
npx vitest run

# 3. Production static build (base: './')
npm run build

# 4. Headless browser smoke + screenshots (serves dist on port 4173)
npm run test:e2e
# or: npx playwright test -c tests/e2e/playwright.config.ts
```

The Playwright smoke test must:

- Open the built app at viewport `1280×720`
- Click `PLAY` / press `Enter` (unlocking audio)
- Simulate movement, jump, fire, Iron Clog, grapple, and dash
- Assert **zero `console.error` and zero `pageerror`** events
- Verify pixelated canvas rendering and integer canvas scaling
- Save screenshots under `test-results/screenshots/` for visual inspection

## Phase 0 Playtest Checklist (Exit Gate)

Play the test room for at least 10 minutes and confirm:

- [ ] Run/jump/8-way aim/coyote/buffer/dash-deflect feel tight and immediate
- [ ] Pile-Driver downward shots let you recoil-surf up the test shaft; horizontal shots push you sideways
- [ ] Iron Clog jams the spinning gear with sparks, then chain-explodes and damages nearby targets
- [ ] Scrap-Whirl grapple swings across the gap, preserves release momentum, and yanks the light target
- [ ] Conveyor hazard, crates, turret, and gear are all readable and reset cleanly
- [ ] Punching the clock prints a receipt whose € total matches destroyed items
- [ ] Winter parallax/snow, pooled casings/sparks, high-contrast bullets above smoky FX, crisp pixel scaling, and SFX are all visibly/audibly present
- [ ] No soft-locks or page errors during repeated loops

## Files to Expect

- `src/core/constants.ts`, `src/core/rng.ts`, `src/sim/types.ts` — Wave 1 shared contracts
- `src/sim/*`, `src/data/*`, `tests/sim/*` — simulation and tests (Wave 2/3)
- `src/render/*`, `src/audio/*`, `src/ui/*`, `src/main.ts`, `index.html` — rendering, audio, UI (Wave 2/3)
- `tests/e2e/playwright.config.ts` — Playwright config (viewport 1280×720, port 4173)
- `tests/e2e/smoke.spec.ts` — Playwright smoke + screenshots (Wave 4)

## Notes for Agents

- The simulation/render firewall is non-negotiable: never import `pixi.js` or DOM APIs in `src/sim/` or `src/data/`.
- Use PixiJS v8 APIs only (`await app.init`, `app.canvas`, nearest-neighbor textures, shape-then-fill `Graphics`, no children on leaf nodes).
- Serialize edits to `src/core/constants.ts`, `src/sim/types.ts`, and `package.json` before parallel worker dispatch.
- Stop after Phase 0 playtest approval; do not begin Stage 01 or Stages 02–06 until the exit gate is met.
