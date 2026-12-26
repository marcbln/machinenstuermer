# Implementation Plan: Phase 0 — Kinetic Graybox Prototype

**Branch**: `001-phase0-kinetic-prototype` | **Date**: 2026-12-24 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-phase0-kinetic-prototype/spec.md`

**Note**: This plan is filled in following the Spec Kit plan workflow and is governed by `.specify/memory/constitution.md` and `ai-docs/tech.md`.

## Summary

Deliver a playable, testable Phase 0 graybox prototype: a 480×270 logical pixel-art playfield on a full-bleed native-resolution PixiJS v8 canvas rendering a deterministic fixed-60Hz simulation of one test room. The player — UNIT NST-3R “Stürmer”, a reprogrammed, air-gapped android/mech robot — runs, jumps (coyote time + jump buffer), combat-ducks, crawls slowly, pop-jumps out of duck, aims 8-way, dash-deflects, fires a contextual recoil-surfing Pile-Driver shotgun, throws an Iron Clog that jams and chain-explodes rotating gears, and uses an 8-way Scrap-Whirl grapple to swing across gaps or yank light machines. The title screen plays NST-3R’s deterministic offline firmware self-test (attract-mode demo of the live room) behind a compact sky-band menu. The room includes a conveyor hazard, breakable crates, test turrets, a punch-clock checkpoint that stamps a Downtime receipt, procedural winter-2026 parallax, spriteforge-baked entity/prop sprites with procedural fallback, pooled casings/sparks, and Web Audio synthesized SFX. All simulation logic is pure TypeScript with Vitest coverage; the built static bundle is verified by Playwright with zero console/page errors and screenshots.

## Technical Context

**Language/Version**: TypeScript (strict: true), targeting modern evergreen Chrome/Chromium; Node 26.13.1 / npm 12.2.2 used locally for tooling.

**Primary Dependencies**: `pixi.js` v8, `pixi-filters` (v8-compatible), `@pixi/sound` (v6+), Vite (static build, `base: './'`); dev: `vitest`, `playwright`, `@pixi/devtools`, TypeScript.

**Storage**: None required for Phase 0 gameplay (in-memory deterministic state). `src/core/save.ts` localStorage schema/backup is reserved for later phases; no backend, accounts, or analytics.

**Testing**: Vitest unit tests under `tests/sim/` for all simulation modules; Playwright headless smoke tests under `tests/e2e/` against `dist/` served on localhost with screenshots and zero `console.error`/`pageerror`.

**Target Platform**: Client-side static web game (Chromium desktop verified at 1280×720; free static hosts such as itch.io / GitHub Pages / Cloudflare Pages / Netlify with relative paths).

**Project Type**: Single frontend web project (Vite + TypeScript), pure sim modules + PixiJS v8 render/audio/UI layers.

**Performance Goals**: Locked 60 fps feel, frame time budget `< 8 ms` on integrated GPUs, fixed-step simulation at `FIXED_DT = 1/60`, pooled/recycled high-churn objects, zero unbounded per-frame allocations.

**Constraints**: 480×270 logical playfield (16:9), full-bleed native-resolution canvas with fit-scaled playfield and cover-filled backdrop, nearest-neighbor 3× art grid, integer-rounded render coordinates, CSS `image-rendering: pixelated`; hard simulation/render firewall; no physics engine, no React/Vue/Tailwind, no backends/analytics; PixiJS v8 APIs only.

**Scale/Scope**: One looping graybox test room, single player (P1 gamepad + keyboard), one primary weapon (Pile-Driver), Iron Clog, Scrap-Whirl grapple, one conveyor hazard, one rotating gear, breakable crates, one test turret, one light grapple target, one punch-clock checkpoint + receipt snapshot, procedural winter parallax, spriteforge-baked entity sprites with procedural fallback, and SFX. Co-op, extra weapons, emotions, Timeline-Snap, bosses, Stages 01–06 are out of Phase 0 scope.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Gate Question | Status |
| :--- | :--- | :--- |
| I. Simulation / Render Firewall (NON-NEGOTIABLE) | Is `src/sim/` and `src/data/` pure deterministic TS with zero PixiJS/DOM imports, seeded RNG (`src/core/rng.ts`), and `FIXED_DT = 1/60`? | PASS — architecture enforces sim/data purity; render reads snapshots only. |
| II. Arcade Feel & Pixel Discipline | Are 480×270 logical resolution, nearest-neighbor scaling, integer-rounded render coords, CSS pixelated, and strict bullet-pop hierarchy specified? | PASS — all are explicit requirements and layer-stack rules. |
| III. Lean Stack & PixiJS v8 Compliance | Does the stack stay TypeScript strict + Vite `base: './'` + PixiJS v8 + pooling, and exclude Matter/Box2D/Rapier, React/Vue/Tailwind, backends/analytics? | PASS — no forbidden dependencies; custom AABB/one-way/slope physics; pooled high-churn entities. |
| IV. Test-First Simulation & Verification Gate | Does every `src/sim/` feature have Vitest coverage, and is the milestone gated by `tsc --noEmit`, `vitest run`, `npm run build`, and Playwright smoke with zero console/page errors? | PASS — tasks include test-first sim tests and QA verification gate. |
| V. Phase-Gated Scope Discipline | Is the work strictly limited to proving Phase 0 graybox fun before Stage 01+ content? | PASS — spec assumptions and plan scope cap Phase 0; no later-stage systems. |

**Post-Design Check**: All gates remain PASS after data-model and task design; no Complexity Tracking violations are required.

## Project Structure

### Documentation (this feature)

```text
specs/001-phase0-kinetic-prototype/
├── spec.md              # What & why (user stories, requirements, success criteria)
├── plan.md              # This file
├── research.md          # Key technical decisions and rationale
├── data-model.md        # Shared types/entities and invariants
├── quickstart.md        # Setup, controls, validation commands
├── checklists/
│   └── requirements.md  # Requirements-quality checklist
├── tasks.md             # Execution waves and tasks
└── contracts/           # (optional; type contracts captured in data-model.md)
```

### Source Code (repository root)

```text
machinenstuermer/
├── index.html                      # Fullscreen black host + pixelated canvas CSS
├── package.json                    # Dependencies and scripts
├── tsconfig.json                   # strict: true
├── vite.config.ts                  # base: './'
├── tests/e2e/playwright.config.ts  # Headless smoke config (port 4173)
├── public/assets/                  # Optional future assets (empty for Phase 0)
├── src/
│   ├── main.ts                     # Bootstrap Pixi app, audio unlock, fixed-step loop
│   ├── core/
│   │   ├── constants.ts            # 480x270, FIXED_DT, physics tuning, palette
│   │   ├── input.ts                # Keyboard + gamepad (A/B/X/Y + Start, no Select), edge latches
│   │   ├── rng.ts                  # Deterministic seeded PRNG
│   │   └── save.ts                 # Reserved versioned localStorage save (later)
│   ├── sim/                        # PURE TypeScript — NO PixiJS/DOM imports
│   │   ├── types.ts                # WorldState, PlayerState, etc.
│   │   ├── physics.ts              # Tilemap AABB, one-way ledges, slopes
│   │   ├── demo.ts                 # Deterministic title-screen attract bot (NST-3R self-test)
│   │   ├── player.ts               # Movement, coyote, buffer, duck/crawl/pop-jump, dash-deflect
│   │   ├── weapons.ts              # Pile-Driver pellets, recoil, cadence
│   │   ├── grapple.ts              # 8-way Scrap-Whirl chain and yank
│   │   ├── sabotage.ts             # Iron Clog throw, bounce, gear jam/chain explosion
│   │   ├── enemies.ts              # Test turret + light yankable target
│   │   ├── receipt.ts              # Downtime tally, latency, rank snapshot
│   │   └── step.ts                 # Fixed-step tick(state, input, dt)
│   ├── data/
│   │   ├── weapons.ts              # Pile-Driver tuning table
│   │   └── stages/room0.ts         # Phase 0 test room tilemap + spawns
│   ├── render/
│   │   ├── renderer.ts             # Application init, layers, camera, shake, hitstop, viewports
│   │   ├── atlasRig.ts             # Schema-2 spriteforge atlas validation/clip helpers
│   │   ├── bakedSprites.ts         # Async atlas loader + frame textures (procedural fallback)
│   │   ├── textures.ts             # Procedural pixel sprites/textures (fallback + tiles/FX)
│   │   ├── parallax.ts             # Layered winter-2026 twilight parallax (static-when-idle; snow polygon-only)
│   │   ├── particles.ts            # Pooled casings, sparks, shards, optional polygon snow
│   │   ├── effects.ts              # Optional filters, muzzle flashes, lighting cones
│   │   └── hud.ts                  # Crisp HUD + receipt display
│   ├── audio/
│   │   └── audio.ts                # Web Audio synthesized SFX + unlock
│   └── ui/
│       └── menus.ts                # Title/play prompt, pause/reset overlay
└── tests/
    ├── sim/                        # Vitest unit tests for sim modules
    └── e2e/                        # Playwright smoke + screenshots
```

**Structure Decision**: Single Vite + TypeScript web project matching `ai-docs/tech.md` §5 exactly, with the simulation/render split enforced by folder ownership and tests under `tests/sim/` and `tests/e2e/`. `src/sim/` and `src/data/` are pure; `src/core/constants.ts`, `src/sim/types.ts`, and `package.json` are shared contract files serialized before parallel worker dispatch.

## Complexity Tracking

> No constitution violations; this section is intentionally empty.

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| — | — | — |
