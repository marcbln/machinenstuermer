# machinenstuermer Constitution

## Core Principles

### I. Simulation / Render Firewall (NON-NEGOTIABLE)

`src/sim/` MUST remain pure, deterministic TypeScript with **zero imports** from `pixi.js`, `pixi-filters`, `@pixi/sound`, or any DOM/Browser API (`window`, `document`, `performance`, `requestAnimationFrame`, etc.). All simulation state advances through fixed-step ticks at `FIXED_DT = 1 / 60` seconds, and all randomness MUST flow through the seeded deterministic generator in `src/core/rng.ts`. Render code reads simulation snapshots; simulation code never reads render state, canvas state, or wall-clock time.

Rationale: deterministic physics, testable gameplay, replays, and reproducible bug reports depend on a hard wall between simulation and rendering.

### II. Arcade Feel & Pixel Discipline

The logical resolution is fixed at `480×270` (16:9). Pixel art MUST render with nearest-neighbor sampling (`TextureStyle.defaultOptions.scaleMode = 'nearest'`), CSS `image-rendering: pixelated`, and integer-rounded final display coordinates for sprites, tiles, camera, and HUD. Gameplay feel prioritizes tight run/jump/coyote/buffer controls, 8-way analog-style aiming, snappy dash-deflect, and juicy recoil. Visual readability MUST follow the strict bullet-pop hierarchy: smoky/softened FX and parallax stay low-contrast, while enemy bullets and threats use reserved hot acid-yellow, electric magenta, and white-core crimson so they read instantly at 60 fps.

### III. Lean Stack & PixiJS v8 Compliance

The project uses TypeScript with `strict: true`, Vite with `base: './'`, PixiJS v8 (`pixi.js`), `pixi-filters`, `@pixi/sound`, Vitest, and Playwright. All PixiJS code MUST follow v8 APIs: `await app.init(...)`, `app.canvas` (never `app.view`), shape-then-style `Graphics` (`.rect(...).fill(...)`), no children on leaf nodes (`Sprite`, `Graphics`, `Mesh`, `Text`), a single `'pixi.js'` import source, and `cacheAsTexture` rather than v7 bitmap caching. High-churn entities (bullets, casings, sparks, shards, snow, ash) MUST be object-pooled or recycled, never allocated and destroyed en masse per frame.

Explicitly forbidden: Matter.js, Box2D, Rapier, React, Vue, Tailwind, backends, accounts, and analytics. The build is a 100% client-side, offline-first static web game.

### IV. Test-First Simulation & Verification Gate

Every feature under `src/sim/` MUST be covered by Vitest unit tests under `tests/sim/`. Physics, collision, weapon recoil, grapple, sabotage, timeline-snap safety, and receipt calculations MUST be verified headlessly. Every buildable milestone MUST pass, in order:

1. `npx tsc --noEmit` with zero errors
2. `npx vitest run` with all tests passing
3. `npm run build` succeeding with `base: './'`
4. Playwright headless smoke checks under `tests/e2e/` against the built `dist/` served on localhost, asserting zero `console.error`/`pageerror` events and saving gameplay screenshots for visual inspection

No milestone is complete until all four gates pass.

### V. Phase-Gated Scope Discipline

Prove the **Phase 0 kinetic graybox prototype** is genuinely fun — moving, shooting, recoil-surfing, gear-jamming, grappling, and smashing test boxes for ten minutes — before building the Stage 01 vertical slice or any Stages 02–06 campaign content. Do not add post-MVP features, co-op netcode, online leaderboards, or extra biomes while earlier phase exit gates remain unmet.

## Technical Constraints & Architecture Standards

- **Folder architecture**: `src/sim/` owns pure simulation; `src/data/` owns static tuning/tilemap data; `src/render/` owns PixiJS v8 rendering, procedural textures, parallax, pooled particles, effects, and HUD; `src/audio/` owns `@pixi/sound` and Web Audio procedural SFX; `src/ui/` owns menus; `src/core/` owns constants, seeded RNG, input, and save utilities. Tests live under `tests/sim/` and `tests/e2e/`.
- **Shared contracts**: `src/core/constants.ts`, `src/sim/types.ts`, and `package.json` are shared contract files. Changes to them MUST be serialized before parallel workers edit dependent modules.
- **Physics**: custom AABB tilemap collision, one-way platforms, slopes, and deterministic fixed-step movement; no rigid-body engine.
- **Assets & audio**: procedural pixel textures and Web Audio synthesized SFX are acceptable and preferred for Phase 0; external art/audio assets may be added later without breaking the procedural fallback.
- **Saves**: localStorage JSON with versioned schema and `_bak` backup fallback, wrapped in safe error handling.

## Development Workflow & Quality Gates

- Spec-driven development: feature requirements live in `specs/NNN-slug/spec.md`, technical design in `plan.md`, and ordered work in `tasks.md`.
- Orchestration: the `orchestrator` delegates all `src/` and `tests/` edits to `sim-worker` and `render-worker`; `qa-verifier` owns browser verification and `tests/e2e/`; `reviewer` audits changes against this constitution and `ai-docs/tech.md`.
- Every wave of work requires `qa-verifier` sign-off (type-check, unit tests, production build, Playwright smoke with zero errors) and `reviewer` sign-off before closing tasks.
- Reviewer audit checks MUST cover: simulation/render firewall violations, PixiJS v7 API regressions, unpooled per-frame allocations, bullet-pop layer ordering, and missing simulation tests.
- Scope changes or new dependencies MUST be checked against Principle III and Principle V before implementation.

## Governance

This constitution supersedes ad-hoc coding preferences and conflicting plans. Amendments require an explicit documented change, rationale, and a version bump. All feature plans, tasks, code reviews, and QA reports MUST verify compliance with these principles. Any unavoidable complexity or exception MUST be justified in the feature plan's Complexity Tracking section and approved by the reviewer before merge. Runtime engineering guidance lives in `ai-docs/tech.md` and `ai-docs/machinenstuermer-bible.md`.

**Version**: 1.0.0 | **Ratified**: 2026-12-24 | **Last Amended**: 2026-12-24
