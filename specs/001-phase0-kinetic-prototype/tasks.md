---
description: "Task list for Phase 0 — Kinetic Graybox Prototype"
---

# Tasks: Phase 0 — Kinetic Graybox Prototype

**Input**: Design documents from `/specs/001-phase0-kinetic-prototype/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, quickstart.md

**Tests**: Required by constitution Principle IV. Every `src/sim/` feature task MUST have failing Vitest tests written first under `tests/sim/`. Playwright smoke tests under `tests/e2e/` are required for the milestone gate.

**Organization**: Tasks are grouped by Spec Kit phases and tagged with execution waves so the `orchestrator` can dispatch `sim-worker`, `render-worker`, and `qa-verifier` cleanly.

## Worker Ownership & Wave Legend

| Worker | Owned paths |
| :--- | :--- |
| `sim-worker` | `src/sim/**`, `src/data/**`, `tests/sim/**` |
| `render-worker` | `src/render/**`, `src/audio/**`, `src/ui/**`, `src/core/**`, `src/main.ts`, `index.html` |
| `qa-verifier` | `tests/e2e/**`, `test-results/**` |
| `reviewer` | read-only audit |
| `orchestrator` | specs, docs, root configs, `package.json`; serializes shared contracts (`src/core/constants.ts`, `src/sim/types.ts`, `package.json`) |

**Execution Waves**:
- **Wave 1A + 1B (COMPLETE)**: Setup + Foundational shared contracts. Parallel workers MUST NOT start until this is stable.
- **Wave 2**: Pure simulation, data tables, and Vitest tests (`sim-worker`). Parallelize independent sim modules only after shared contracts are stable.
- **Wave 3**: PixiJS v8 render, procedural art, Web Audio SFX, HUD/menus, input, and bootstrap (`render-worker`). Non-sim files can start once Wave 1 is stable, but `src/main.ts` integration depends on Wave 2 `src/sim/step.ts`.
- **Wave 4**: Playwright smoke tests, full verification gate, and reviewer audit (`qa-verifier` + `reviewer`), followed by orchestrator sign-off and human playtest.

> **Orchestrator sequencing note**: Phase 9 (`T701`–`T703`, `src/sim/step.ts` and deterministic integration tests) belongs to **Wave 2** despite appearing after Phases 3–8. Complete Wave 2 (including T702) before Wave 3 `src/main.ts` integration (T607) and before any Wave 4 QA run.

## Format: `[ID] [P?] [Wave] [Story] [Worker] Description`

- **[P]**: Can run in parallel (different files, no dependencies). Do not run `[P]` tasks in parallel if they edit a shared contract or the same file.
- **[Story]**: Maps to user stories US1–US6 in `spec.md`.
- Exact file paths are included for every task.

## Path Conventions

Single project at repository root: `src/`, `tests/`, `index.html`, `vite.config.ts`, `tsconfig.json`, `package.json`, `specs/001-phase0-kinetic-prototype/`.

---

## Phase 1: Setup — Wave 1A (COMPLETE)

**Purpose**: Project initialization, dependencies, tooling, and directory skeleton.

- [x] T001 Initialize Vite + TypeScript (`strict: true`) project files in `package.json`, `tsconfig.json`, `vite.config.ts` (`base: './'`), and `index.html` (fullscreen black host + pixelated canvas CSS).
- [x] T002 Install runtime deps `pixi.js`, `pixi-filters`, `@pixi/sound` and dev deps `vitest`, `playwright`, `@pixi/devtools`, `typescript`, `vite`; install/verify PixiJS v8 skills (`npx skills add https://github.com/pixijs/pixijs-skills`) under `.agents/skills/` with `skills-lock.json` and confirm v8 APIs (`app.init`, `app.canvas`, `TextureStyle.defaultOptions.scaleMode = 'nearest'`, `.rect().fill()`, no leaf children, single `'pixi.js'` import).
- [x] T003 Create skeleton directories `src/core/`, `src/sim/`, `src/data/`, `src/render/`, `src/audio/`, `src/ui/`, `tests/sim/`, `tests/e2e/`; update `.gitignore` to ignore `test-results/`, `playwright-report/`, `playwright/.cache/`, local screenshots, `node_modules/`, and `dist/`.

---

## Phase 2: Foundational Shared Contracts — Wave 1B (COMPLETE)

**Purpose**: Stable shared contracts required before any parallel worker dispatch.

**⚠️ CRITICAL**: Wave 2 and Wave 3 work MUST NOT begin until this phase is complete.

- [x] T004 [Wave 1B] Implement `src/core/constants.ts`: `480x270` logical viewport, `FIXED_DT = 1/60`, physics tuning constants (coyote, buffer, dash, recoil, grapple, gear jam/explosion timings), reserved bullet/threat palette, and winter-2026 twilight palette.
- [x] T005 [Wave 1B] Implement `src/core/rng.ts`: deterministic seeded PRNG (`RngState`, `createRng`, `nextFloat`, `nextRange`, `nextInt`) with zero DOM/browser imports.
- [x] T006 [Wave 1B] Implement `src/sim/types.ts`: pure TypeScript contracts for `WorldState`, `PlayerState`, `WeaponId`, `InputSnapshot`, `TileMap`, `EnemyState`, `GearObstacle`, `ClogProjectile`, `GrappleState`, `ReceiptSnapshot`, plus supporting types per `data-model.md`.
- [x] T007 [Wave 1B] Verify `npx tsc --noEmit` passes with zero errors for the Wave 1 scaffold and contracts.

**Checkpoint**: Wave 1 foundation ready; shared contracts are stable for parallel workers.

---

## Phase 3: User Story 1 — Tight Run, Jump, Aim, and Dash-Deflect (Priority: P1)

**Goal**: Immediate, precise platforming and combat readiness with tilemap physics, coyote time, jump buffer, 8-way aim, and dash-deflect.

**Independent Test**: Run, jump, coyote-jump, buffer-jump, aim 8 ways, and dash-deflect a test projectile in the test room.

### Tests & Simulation for US1 (Wave 2, `sim-worker`)

- [x] T101 [Wave 2] [US1] [sim-worker] Write failing Vitest tests in `tests/sim/physics.test.ts` covering AABB vs solid tiles, wall clamp/no tunnel, one-way ledge landing/drop, slopes, and conveyor floor velocity carry.
- [x] T102 [Wave 2] [US1] [sim-worker] Implement tilemap AABB collision, one-way ledges, slopes, and conveyor surface application in `src/sim/physics.ts` (depends on T101).
- [x] T103 [Wave 2] [US1] [sim-worker] Write failing Vitest tests in `tests/sim/player.test.ts` covering run acceleration, jump, coyote time, jump buffer, 8-way aim normalization, dash movement, dash-deflect window, wall-safe dash clamping, and no soft-lock on reset.
- [x] T104 [Wave 2] [US1] [sim-worker] Implement player movement, coyote/jump-buffer timers, 8-way aim, dash and dash-deflect state in `src/sim/player.ts` (depends on T102).

### Rendering & Input for US1 (Wave 3, `render-worker`)

- [x] T105 [P] [Wave 3] [US1] [render-worker] Implement keyboard polling, key `preventDefault` for arrows/space, edge latch generation for `InputSnapshot`, and safe gamepad scaffold in `src/core/input.ts` (independent of sim implementation).
- [x] T106 [Wave 3] [US1] [render-worker] Implement procedural pixel-art textures for tiles, player idle/run/jump/dash frames, and hazard/entity base sprites in `src/render/textures.ts` (nearest-neighbor, crisp pixel silhouettes).
- [x] T107 [Wave 3] [US1] [render-worker] Implement pooled particle infrastructure for brass casings, sparks, shards, smoke (and optional polygon snow crystals, disabled by default) in `src/render/particles.ts` (fixed pools, recycled objects, no per-frame allocations).
- [x] T108 [Wave 3] [US1] [render-worker] Implement muzzle flash, jump/dash sparks, and dash-deflect clang flash in `src/render/effects.ts`.

**Checkpoint**: US1 simulation tests pass; input and base render layers are ready.

---

## Phase 4: User Story 2 — Pile-Driver Recoil Shotgun (Priority: P1)

**Goal**: Multi-pellet shotgun blast that damages breakables and imparts a gentle controllable base recoil plus a strong upward recoil-surf when airborne and aiming down.

**Independent Test**: Fire downward while airborne to launch upward; fire at crates/turret to destroy them; fire horizontally to push sideways.

- [x] T201 [Wave 2] [US2] [sim-worker] Write failing Vitest tests in `tests/sim/weapons.test.ts` covering multi-pellet spread/damage, fire cadence, downward recoil upward launch, horizontal recoil opposite-aim impulse, projectile pool reuse, and projectile lifetime cleanup.
- [x] T202 [Wave 2] [US2] [sim-worker] Implement static Pile-Driver tuning table (damage, pellets, spread, cadence, recoil impulse, speed, lifetime) in `src/data/weapons.ts`.
- [x] T203 [Wave 2] [US2] [sim-worker] Implement Pile-Driver firing, pellet spawning, recoil impulse, cooldown, and pool management in `src/sim/weapons.ts` (depends on T201, T202).
- [x] T204 [Wave 3] [US2] [render-worker] Render Pile-Driver blast flash, pellet visuals, and pooled ejected brass casings in `src/render/effects.ts` / `src/render/particles.ts`.
- [x] T205 [P] [Wave 3] [US6] [render-worker] Implement procedural Web Audio SFX foundation and unlock-on-first-gesture in `src/audio/audio.ts`, including shot/shotgun blast/explosion/jump/dash/clog clang-jam/punch-clock cues shared by US2/US3/US5 (no external audio assets).

**Checkpoint**: Recoil-surfing is demonstrably testable in unit tests; blast visuals/audio hooks exist.

---

## Phase 5: User Story 3 — Iron Clog (*Sabot*) Gear-Jamming (Priority: P1)

**Goal**: Indestructible iron clog that bounces, can be caught/reused, jams spinning gears, emits sparks/swells, and chain-explodes.

**Independent Test**: Throw the clog at the test gear; observe jam, timer-driven sparks/swell, and delayed chain explosion damaging nearby targets; catch a ricochet to reuse.

- [x] T301 [Wave 2] [US3] [sim-worker] Write failing Vitest tests in `tests/sim/sabotage.test.ts` covering clog throw/bounce, catch-return, single-clog/no-duplicate, gear jam transition, jam timer, chain explosion damage/radius, and clog reset after expiry/off-screen.
- [x] T302 [Wave 2] [US3] [sim-worker] Implement Iron Clog projectile state machine and `GearObstacle` jam/explode logic in `src/sim/sabotage.ts` (depends on T301).
- [x] T303 [Wave 3] [US3] [render-worker] Implement clog and gear sprites, gear rotation/jam strain visuals, spark/swell/explosion FX using pools in `src/render/textures.ts`, `src/render/effects.ts`, and `src/render/particles.ts`.

**Checkpoint**: Gear jamming chain is deterministic in tests and visibly readable in renderer.

---

## Phase 6: User Story 4 — Scrap-Whirl Grapple Chain (Priority: P1)

**Goal**: 8-way tow-chain grapple that attaches to anchors, swings/pulls the player with clean release momentum, and yanks light machines boot-first.

**Independent Test**: Grapple an anchor across the test gap, swing and release with momentum; grapple the light target to yank and damage it; fire into empty space and retract cleanly.

- [x] T401 [Wave 2] [US4] [sim-worker] Write failing Vitest tests in `tests/sim/grapple.test.ts` covering 8-way probe/attach, anchor validity, rope length constraint, swing momentum, clean release velocity, empty-space retract, yank target damage, and cancellation on anchor loss.
- [x] T402 [Wave 2] [US4] [sim-worker] Implement Scrap-Whirl anchor search, chain state machine, deterministic rope constraint, release momentum, and enemy yank in `src/sim/grapple.ts` (depends on T401).
- [x] T403 [Wave 3] [US4] [render-worker] Render chain links, anchor markers, grapple tip, yank sparks, and release flash in `src/render/effects.ts` and `src/render/textures.ts`.

**Checkpoint**: Grapple traversal/yank is unit-tested and visually clear.

---

## Phase 7: User Story 5 — Living Test Room, Hazards, and Downtime Receipt (Priority: P2)

**Goal**: One self-contained test room with conveyor hazard, rotating gear, breakable crates, test turret, light yankable target, anchors, and punch-clock checkpoint producing a deterministic receipt.

**Independent Test**: Play the room, destroy all breakables, jam gear, yank target, punch the clock, and verify the receipt tallies match destruction events and reset works cleanly.

- [x] T501 [Wave 2] [US5] [sim-worker] Write failing Vitest tests in `tests/sim/enemies.test.ts` covering test turret firing/cadence/projectiles, turret damage/death, light target yankability, and deterministic behavior with seeded RNG.
- [x] T502 [Wave 2] [US5] [sim-worker] Implement test turret and light yankable target logic in `src/sim/enemies.ts` (depends on T501).
- [x] T503 [Wave 2] [US5] [sim-worker] Write failing Vitest tests in `tests/sim/receipt.test.ts` covering Uptime %, System Latency, Downtime, Estimated Damage (€), destruction count reconciliation, rank boundaries, and deterministic snapshot.
- [x] T504 [Wave 2] [US5] [sim-worker] Implement tallies/receipt calculation in `src/sim/receipt.ts` (depends on T503).
- [x] T505 [Wave 2] [US5] [sim-worker] Write failing Vitest tests in `tests/sim/room0.test.ts` validating test room spawns are not inside solids, required entities/hazards/anchors/checkpoint exist, and tilemap dimensions fit 480×270 logical view.
- [x] T506 [Wave 2] [US5] [sim-worker] Implement Phase 0 test room tilemap and spawn definitions in `src/data/stages/room0.ts` (depends on T505).
- [x] T507 [Wave 3] [US5] [render-worker] Implement crisp HUD (HP/armor, weapon, clog state, Uptime %, Downtime €, checkpoint/receipt overlay) in `src/render/hud.ts`.
- [x] T508 [Wave 3] [US5] [render-worker] Implement punch-clock checkpoint sprite/feedback and receipt panel rendering integration in `src/render/textures.ts` / `src/render/hud.ts`.

**Checkpoint**: Test room data validates, receipt math reconciles, HUD displays live values.

---

## Phase 8: User Story 6 — Procedural Winter Night Presentation and Audio Feedback (Priority: P2)

**Goal**: Crisp full-bleed pixel presentation (fit-scaled 480×270 playfield + cover-filled parallax backdrop), layered winter-2026 parallax (snow deferred/polygon-only, static-when-idle), spriteforge-baked entity sprites with procedural fallback, pooled effects, bullet-pop layering, Web Audio SFX, menu flow, and bootstrapped fixed-step loop.

**Independent Test**: Build and open at 1280×720; start game, verify crisp full-bleed pixels/parallax/pooled FX (readable HUD, bullets above smoky FX), gamepad-only and keyboard controls, and distinct synthesized SFX after first gesture.

- [x] T601 [P] [Wave 3] [US6] [render-worker] Implement 6-layer procedural winter-2026 twilight parallax (snow disabled/polygon-only; static-when-idle, movement-driven scroll, no 1-px dot speckle in moving layers) in `src/render/parallax.ts`.
- [x] T602 [Wave 3] [US6] [render-worker] Finalize procedural pixel textures for tiles, hazards, crates, turrets, checkpoint, bullets, and palette-consistent silhouettes in `src/render/textures.ts`; wire spriteforge schema-2 atlases (`src/render/atlasRig.ts`, `src/render/bakedSprites.ts`) with per-asset procedural fallback.
- [x] T603 [Wave 3] [US6] [render-worker] Finalize pooled particle systems (casings, sparks, shards, smoke; optional polygon snow crystals disabled by default) with fixed capacities and update/draw loops in `src/render/particles.ts`.
- [x] T604 [Wave 3] [US6] [render-worker] Implement `src/render/renderer.ts`: PixiJS v8 `await app.init(...)`, `app.canvas`, `TextureStyle.defaultOptions.scaleMode = 'nearest'`, ordered layers (sky→parallax→tiles→decals→entities→fx→bulletLayer→foreground→hud), integer-rounded render coordinates, camera, shake, and hitstop visual response; bullets always above smoky FX.
- [x] T605 [P] [Wave 3] [US6] [render-worker] Complete Web Audio procedural SFX in `src/audio/audio.ts` (distinct shoot, shotgun blast, clog clang/jam, explosion, jump, dash-deflect, punch-clock; unlock on first gesture; graceful silence on failure).
- [x] T606 [P] [Wave 3] [US6] [render-worker] Implement title/PLAY prompt, pause/reset, and controls overlay in `src/ui/menus.ts`.
- [x] T607 [Wave 3] [US6] [render-worker] Implement `src/main.ts`: bootstrap Pixi app, input polling, audio unlock, fixed-step accumulator (clamped frame delta ≤ 0.05 s, `FIXED_DT = 1/60`), step simulation, render, and reset loop. Depends on Wave 2 `src/sim/step.ts`.
- [x] T608 [Wave 3] [US6] [render-worker] Finalize `index.html` full-bleed black host, edge-to-edge pixelated canvas CSS (`image-rendering: pixelated; image-rendering: crisp-edges;`), native-resolution backing (DPR cap 2), fit-scaled playfield + cover-filled backdrop, HUD safe area, and zero-scroll page behavior.

**Checkpoint**: Bootstrapped game renders and runs with audio/UI/presentation; bullets visually pop above FX.

---

## Phase 9: Wave 2 Integration & Simulation Gate

**Purpose**: Wire all simulation modules into the fixed-step tick and prove deterministic scripted gameplay before Wave 4 QA.

- [x] T701 [Wave 2] [US1–US5] [sim-worker] Write failing integration tests in `tests/sim/step.test.ts` covering deterministic scripted sequences (run/jump/shoot/recoil/clog/jam/grapple/yank/checkpoint/receipt/death-respawn/reset), seeded replay determinism, fixed-step timer behavior, and no entity leaks/soft-locks.
- [x] T702 [Wave 2] [US1–US5] [sim-worker] Implement fixed-step `step(world, input, dt)` orchestrating physics, player, weapons, sabotage/gears, grapple, enemies, conveyors, checkpoint, stats/receipt, hitstop hooks, and clean reset in `src/sim/step.ts` (depends on T701 and all Wave 2 modules T102, T104, T203, T302, T402, T502, T504, T506).
- [x] T703 [Wave 2] [US1–US5] [sim-worker] Run `npx tsc --noEmit && npx vitest run` and confirm all sim tests pass with zero errors before Wave 3 integration/QA.

**Checkpoint**: Pure simulation is complete, deterministic, and fully unit-tested.

---

## Phase 10: Wave 4 — Verification Gate, Audit, and Playtest Handoff

**Purpose**: End-to-end browser verification, constitution audit, and Phase 0 exit playtest handoff.

- [x] T801 [P] [Wave 4] [US1–US6] [qa-verifier] Implement Playwright config in `tests/e2e/playwright.config.ts` (viewport 1280×720, baseURL `http://127.0.0.1:4173`, webServer `npx vite preview --port 4173`, screenshots/output under `test-results/`).
- [x] T802 [Wave 4] [US1–US6] [qa-verifier] Implement `tests/e2e/smoke.spec.ts`: listen for `console.error`/`pageerror`, assert full-bleed native-res canvas (16:9 + 4:3), baked atlas 200s, keyboard and mocked gamepad-only flows (A start/jump/punch, no Select) with receipt staying open, crouch, static-when-idle parallax, baked-fallback (schema 1 HTTP 200), zero errors/scroll, and screenshots under `test-results/screenshots/`.
- [x] T803 [Wave 4] [US1–US6] [qa-verifier] Run and report full gate: `npx tsc --noEmit`, `npx vitest run`, `npm run build`, `npx playwright test -c tests/e2e/playwright.config.ts`; confirm zero console/page errors and provide screenshot paths.
- [x] T804 [Wave 4] [US1–US6] [reviewer] Read-only audit of final diff against `.specify/memory/constitution.md` and `ai-docs/tech.md`: sim/render firewall, PixiJS v8 (no v7 APIs), pooling, bullet-above-FX order, test coverage, lean stack/no forbidden deps, Phase 0 scope discipline. Report Blockers/Warnings/Notes and approve or request changes.
- [x] T805 [Wave 4] [US1–US6] [orchestrator] If QA or reviewer reports blockers, delegate fixes to the owning worker, re-run the full gate and audit until both sign off; then close Wave 2–4 tasks.
- [x] T807 [Post-audit] [US1/US6] [sim-worker] Implement deterministic title-screen attract demo director `src/sim/demo.ts` + `tests/sim/demo.test.ts` (NST-3R offline firmware self-test: run/hop/duck-shoot crates+turret/dash/platform/grapple-yank drone/clog gear jam+explode/anchor/punch clock; pure, allocation-free, loop-safe; ~504 ticks).
- [x] T808 [Post-audit] [US1] [sim-worker] Add Contra duck upgrades: headroom-checked pop-jump out of crouch + slow crawl (`CROUCH_SPEED = 42`) with tests across player/weapons/step/demo.
- [x] T809 [Post-audit] [US1] [render-worker] Add 4-frame `crawl` clip to `unplugged-unit` spriteforge recipe, deterministically re-bake `public/baked/unplugged-unit`, update `public/baked/README.md`.
- [x] T810 [Post-audit] [US1/US6] [render-worker] Wire attract-mode title (fixed-step real-sim demo, silent SFX, 48-tick hold + loop reset, pristine fresh run on start), compact top-band NST-3R title layout, and crawl clip selection/fallback in renderer.
- [x] T811 [Post-audit] [US1/US6] [qa-verifier] Extend Playwright smoke for attract-mode motion + mid-demo fresh start, crawl/crouch-jump, updated title layout; rerun full gate (`tsc` / 13 files 178 Vitest / build / Playwright 8/8) and report.
- [x] T812 [Post-audit] [US1/US6] [reviewer] Re-audit attract demo, duck/crawl/pop-jump, crawl clip, docs/bible and e2e; final APPROVE sign-off (QA gate green).
- [x] T813 [Post-audit] [US1/US6] [orchestrator] Update bible/README/spec/quickstart/data-model/plan/tech for UNIT NST-3R lore, attract demo, combat duck/crawl/pop-jump, crawl clip; keep T806 open until human playtest.
- [x] T814 [Post-audit] [US1/US6] [sim-worker] Enrich title attract demo with crawl → pop-jump opening and airborne downward recoil-surf beat (602 ticks ≈ 10.0 s) + tests asserting crawl/pop-jump/surf, deterministic loop and stats.
- [x] T815 [Post-audit] [US1/US6] [render-worker] Update title-band and pause control hints for Down duck/crawl and Jump-while-down pop-jump (fit within 64/48-char lines, verified no truncation at 1280×720 / 1024×768).
- [x] T816 [Post-audit] [US1/US6] [qa-verifier] Re-run full gate after demo enrichment + hint text update (`tsc` / 13 files 178 Vitest / build / Playwright 8/8, zero errors) and refresh screenshots.
- [x] T817 [Post-audit] [US1/US6] [reviewer] Quick read-only re-audit of enriched demo + hints + docs/bible/tasks; final APPROVE sign-off.
- [ ] T806 [Wave 4] [US1–US6] [orchestrator] Preserve verification artifacts/screenshots, present the built prototype to the user for the 10-minute Phase 0 playtest and exit gate, and STOP — do not start Stage 01 or Stages 02–06.

**Checkpoint**: All four verification gates pass, reviewer approves, and user playtest is ready.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Wave 1A (Phase 1 Setup)**: Complete; no blockers.
- **Wave 1B (Phase 2 Foundational)**: Complete; blocks all Wave 2/3 work.
- **Wave 2 (Phases 3–8 sim tasks + Phase 9 integration)**: Starts after Wave 1B. `T104` depends on `T102`; `T203` depends on `T202`; `T302` depends on physics/step integration later; `T502`/`T504`/`T506` independent of each other; `T702` depends on all Wave 2 module tasks. All sim tests (T101, T103, T201, T301, T401, T501, T503, T505, T701) must be written and fail before their paired implementation task.
- **Wave 3 (Phases 3–8 render/input/audio/ui tasks)**: Can begin non-sim scaffolding after Wave 1B (e.g., T105 input, T106 textures, T107 particles, T601 parallax, T605 audio, T606 menus), but `T604`/`T607` final integration and `T703`-dependent wiring require Wave 2 `src/sim/step.ts` and `src/data/stages/room0.ts`. Never edit shared contract files in parallel.
- **Wave 4 (Phase 10)**: Starts only after Wave 2 and Wave 3 complete and `T703` passes. Requires `qa-verifier` then `reviewer`, then orchestrator sign-off.

### Within Each User Story

- Vitest tests MUST be written and FAIL before implementation.
- Sim implementation modules land in Wave 2; rendering/audio/UI integration lands in Wave 3.
- Shared shared-contract files (`src/core/constants.ts`, `src/sim/types.ts`, `package.json`) are serialized by the orchestrator before parallel worker dispatch.

### Parallel Opportunities

- `[P]` tasks edit different files with no dependency and can run in parallel across separate worker subagents.
- Wave 2 independent sim modules (e.g., `src/sim/grapple.ts`, `src/sim/sabotage.ts`, `src/sim/weapons.ts`, `src/sim/enemies.ts`, `src/sim/receipt.ts`) can be developed in parallel once each has its own test file and no shared-contract edit is in flight.
- Wave 3 independent files (`src/core/input.ts`, `src/render/parallax.ts`, `src/audio/audio.ts`, `src/ui/menus.ts`) can run in parallel, while shared render files (`textures.ts`, `particles.ts`, `effects.ts`, `renderer.ts`, `hud.ts`) must be serialized.
- `qa-verifier` Playwright config (T801) can be drafted before final integration, but smoke execution (T802–T803) waits for build success.

## Implementation Strategy

### MVP First (US1 + US2)

1. Complete Wave 1 (done).
2. Complete Wave 2 US1 physics/player and US2 weapons + tests.
3. Wire renderer/input/main enough to move, jump, dash-deflect, and recoil-surf.
4. Validate independently before adding clog/grapple/test-room/receipt polish.

### Incremental Delivery

1. Wave 1 contracts → stable foundation.
2. Wave 2 simulation modules + Vitest (US1–US6) → deterministic core.
3. Wave 3 render/audio/ui/bootstrap → playable look, sound, HUD.
4. Wave 4 Playwright + reviewer → verified milestone.
5. Human Phase 0 playtest → exit gate decision before Stage 01.

## Notes

- Mark tasks `[x]` only after their paired verification/test passes.
- Do not skip Wave 2 test-first tasks; simulation coverage is mandatory.
- Keep all commands typed in `quickstart.md` green before closing Wave 4.
- Screenshots live under `test-results/screenshots/` and are gitignored.
- Stop at the Phase 0 exit gate; later stages are explicitly out of scope.
