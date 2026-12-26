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

Open the printed Vite URL; the canvas fills the entire browser viewport
(fit-scaled 480×270 playfield so the whole room is always visible, parallax
backdrop cover-filling the rest, HUD in a fit-scaled safe area) with a
native-resolution backing store (capped DPR 2) and crisp nearest-neighbor art.

## Production Build & Preview

```bash
npm run build
npx vite preview --port 4173
```

Open `http://localhost:4173` in a desktop browser at `1280×720` for verification.

## Phase 0 Player Controls

Gamepad: left stick / D-pad move + 8-way aim; **Down** ducks, **Down +
Left/Right** crawls slowly, **A** jump (also pops out of duck) · confirm ·
punch clock; **B**/LT dash; **X**/RT fire; **Y** Iron Clog; **RB** grapple;
**LB** optional lock aim; **Start** start/pause/resume/restart. No `Select`
anywhere. The title screen plays NST-3R's offline attract-mode demo; any start
input cuts in and resets for a clean run.

| Action | Keyboard |
| :--- | :--- |
| Move / 8-way aim | `WASD` / `Arrow Keys` |
| Duck / crawl (ground only) | Hold `S` / `Down`; add `Left`/`Right` to crawl slowly |
| Pop-jump out of duck | `K` / `X` / `Space` while holding Down |
| Fire Pile-Driver | `J` / `Z` |
| Jump | `K` / `X` / `Space` |
| Dash (deflect pellets) | `L` / `C` |
| Throw Iron Clog (*Sabot*) | `U` / `Q` |
| Fire Scrap-Whirl Grapple | `I` / `E` |
| Lock Aim | `Shift` |
| Punch clock / interact | `Enter` (while standing within reach of the punch clock) |
| Start / Play | `Enter`, `Space`, or click `PLAY` / canvas |
| Pause / Reset room | `Escape` / `R` |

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
- Verify pixelated canvas rendering and full-bleed native-density scaling
- Save screenshots under `test-results/screenshots/` for visual inspection

## Phase 0 Playtest Checklist (Exit Gate)

Play the test room for at least 10 minutes and confirm:

- [ ] Run/jump/8-way aim/coyote/buffer/dash-deflect feel tight and immediate
- [ ] Pile-Driver downward shots let you recoil-surf up the test shaft; horizontal shots push you sideways
- [ ] Title screen plays the looping attract demo (visible gameplay behind the compact title band); Start/A/Enter/click cuts in to a clean fresh run with no demo leftovers
- [ ] Holding Down (`S`) on solid ground ducks Contra-style: low hitbox, horizontal shots, headroom-checked standup, and turret bolts pass overhead
- [ ] Down + Left/Right crawls slowly with the crawl animation (no dash while ducked); Jump while ducked pops up into a full jump when headroom is clear (stays ducked under low ceilings)
- [ ] Iron Clog jams the spinning gear with sparks, then chain-explodes and damages nearby targets
- [ ] Scrap-Whirl grapple swings across the gap, preserves release momentum, and yanks the light target
- [ ] Conveyor hazard, crates, turret, and gear are all readable and reset cleanly
- [ ] Punching the clock prints a receipt whose € total matches destroyed items
- [ ] Winter parallax, pooled casings/sparks, high-contrast bullets above smoky FX, crisp pixel scaling, and SFX are all visibly/audibly present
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
