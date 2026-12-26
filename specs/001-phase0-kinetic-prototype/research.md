# Research & Decisions: Phase 0 — Kinetic Graybox Prototype

**Feature**: `001-phase0-kinetic-prototype`
**Date**: 2026-12-24
**Sources of truth**: `.specify/memory/constitution.md`, `ai-docs/tech.md` (§2–§6, §9), `ai-docs/machinenstuermer-bible.md` (§4, §5, §9, §12)

## R1. PixiJS v8 API and skill verification

**Decision**: Use only `pixi.js` v8 APIs, verified against the installed `pixijs` skill (from `pixijs/pixijs-skills`) before writing render code.

**Verified rules**:
- `const app = new Application(); await app.init({ width: 480, height: 270, antialias: false, roundPixels: true, resolution: 1, autoDensity: false, preference: 'webgl', background: '#0b1021' });`
- Append `app.canvas` to the host element, never `app.view`.
- Set `TextureStyle.defaultOptions.scaleMode = 'nearest'` before creating pixel textures.
- `Graphics` uses shape-then-style: `g.rect(x, y, w, h).fill(0xff0000)`; never `beginFill()`/`endFill()`/`lineStyle()`.
- No children on leaf nodes (`Sprite`, `Graphics`, `Mesh`, `Text`); wrap composed visuals in a `Container`.
- Static layer caching uses `container.cacheAsTexture({ scaleMode: 'nearest' })`, never `cacheAsBitmap = true`.
- Import only from `'pixi.js'`; never `@pixi/core`, `@pixi/sprite`, `@pixi/settings`, etc.
- Ticker callback uses `deltaTime`/`deltaMS`; manual loop can call `app.ticker.update()` but our fixed-step accumulator runs simulation ticks independent of render ticks.

**Rationale**: The largest project risk is regressing to v7 syntax that Vite/TS may not catch at runtime. Installing and reading the v8 skill before rendering is mandatory per tech.md §1.

## R2. Fixed-timestep loop and frame ordering

**Decision**: `FIXED_DT = 1 / 60` seconds. Maintain a `simAccumulator`; each animation frame compute `frameDt = Math.min(rawDeltaSeconds, 0.05)`, add to accumulator, and run `step(world, input, FIXED_DT)` while `simAccumulator >= FIXED_DT` (with a max-steps cap e.g. 5 to avoid spiral of death). Render once per animation frame from the latest state with snapped/integer positions. Hitstop pauses simulation ticks for 2–4 frames while render shake continues.

**Rationale**: Guarantees deterministic feel and tests independent of display refresh rate, and clamping prevents tunneling after tab switches (spec FR-002).

## R3. Custom AABB + one-way ledges + slopes (no physics engine)

**Decision**: Implement tilemap collision in `src/sim/physics.ts`: axis-separated sweeps against solid tiles, one-way ledge collision only when falling from above, and slope height resolution. Entities are center-based AABBs (`x,y` = center, `width,height`). No Matter.js/Box2D/Rapier.

**Rationale**: Arcade platformer feel requires crisp, deterministic behavior and cannot tolerate rigid-body softness; constitution Principle III and tech.md §2 forbid physics engines. Unit tests will pin behavior for tunneling, wall clamp, and one-way drop-through.

## R4. Deterministic seeded RNG

**Decision**: `src/core/rng.ts` exposes a tiny pure PRNG state (e.g., xorshift32/mulberry32) with `createRng(seed)`, `nextFloat(rng)`, `nextRange(rng, min, max)`, `nextInt(rng, min, max)`. `WorldState.rng` stores the mutable state. All spread, particle seed, turret jitter, and any gameplay randomness uses it. `Math.random()` is banned in `src/sim/`.

**Rationale**: Enables reproducible tests, replays, and bug reports; required by constitution Principle I.

## R5. Pile-Driver recoil-shotgun model

**Decision**: `src/sim/weapons.ts` spawns a fan of short-lived pellet projectiles from the player's aim direction, with high damage and a contextual recoil model: every shot applies a gentle opposite-aim base recoil (85 px/s) that is easy to counter with movement, and only an airborne shot aimed downward past `recoilSurfMinAimY` adds the strong upward surf impulse (255 px/s, mostly vertical). Fire cadence from `src/data/weapons.ts`. Downward airborne shots launch the player upward; horizontal shots nudge rather than fling. Player movement damping and max recoil velocity keep control responsive.

**Rationale**: Recoil is a mobility verb (recoil-surfing); deterministic impulses in sim make the feel tunable via data tables and testable (`player.vy` changes sign/delta on downward fire).

## R6. Iron Clog sabotage state machine

**Decision**: One active clog (`WorldState.clog`). Player throws via `clogPressed` when `clogState === 'ready'`; projectile has velocity, spin, bounce/ricochet, and a bounded lifetime. On overlap with a gear in `spinning` mode, the clog transitions to jammed and gear enters `jammed` with `jamTimer`; sparks/swell feedback is derived from timer/mode. When jam elapses, gear enters `exploding`/`destroyed`, damages nearby crates/turrets, then the clog returns or resets to ready. Clog can also bounce and be caught by player to return to `ready`.

**Rationale**: Meets spec FR-005 and gives sim deterministic state transitions that can be unit tested without rendering.

## R7. Scrap-Whirl grapple constraint

**Decision**: `src/sim/grapple.ts` implements an 8-way ray/probe to find the nearest valid anchor or yankable enemy within range. On attach, the player is constrained to a rope length with simple pendulum integration at fixed dt (project velocity, gravity, tension along rope) and release preserves tangential velocity. Firing at a light enemy enters `yanking`, pulls the enemy toward the player, applies damage, and recovers. Invalid attachments retract with a short cooldown.

**Rationale**: A lightweight deterministic rope constraint is sufficient for Phase 0 and avoids a physics engine; unit tests can assert attach, length constraint, release momentum, and yank damage.

## R8. Test room hazards and receipt

**Decision**: `src/data/stages/room0.ts` defines the 480×270 test room (tile size 16 px, playable area fitting view) with solid platforms, one-way ledges, a conveyor strip, a rotating gear, breakable crates, a test turret, a yankable drone/target, grapple anchors, and a punch-clock checkpoint. `src/sim/receipt.ts` derives `ReceiptSnapshot` deterministically from `WorldState.stats`, ticks, and elapsed time. Destruction events increment tallies; receipt display reads the snapshot.

**Rationale**: Single self-contained sandbox for the 10-minute fun loop and deterministic receipt reconciliation (spec SC-005).

## R9. Procedural textures, parallax, pooling, and layer order

**Decision**: `src/render/textures.ts` generates crisp pixel-art textures procedurally at boot (offscreen canvas / Graphics) with nearest sampling as the fallback and for tiles/parallax/FX; entity and prop sprites are baked by sibling `spriteforge` recipes into schema-2 atlases (`public/baked/`, loaded via `src/render/atlasRig.ts` + `bakedSprites.ts`). Layer stack follows tech.md §4: `skyLayer`, `parallaxFar/Mid/Near`, `worldTiles`, `decalLayer`, `entityLayer`, `fxLayer`, `bulletLayer`, `foregroundParallax`, `hudLayer`. Bullets always render above smoky FX in reserved hot acid-yellow/magenta/white-core crimson. `src/render/particles.ts` uses fixed-size pools for casings, sparks, shards, and smoke (optional polygon snow crystals, disabled by default); no per-frame allocations. `ParticleContainer`/recycled sprites are preferred.

**Rationale**: Satisfies constitution Principles II/III and spec FR-011/FR-012 while delivering a cohesive winter-2026 look without external assets.

## R10. Web Audio synthesized SFX

**Decision**: `src/audio/audio.ts` wraps a Web Audio `AudioContext` created/resumed on first user gesture (click/keydown). Procedural SFX (shoot, shotgun blast, clog clang/jam, explosion, jump, dash-deflect, punch-clock) are synthesized with oscillators/noise buffers and gain envelopes. `@pixi/sound` remains available for later assets; Phase 0 must never throw if audio is unavailable/blocked and remains playable silently.

**Rationale**: Zero external audio assets, immediate tactile feedback, and no autoplay errors (spec FR-013).

## R11. Verification and QA pipeline

**Decision**: Phase 0 milestone gates run in order: `npx tsc --noEmit` → `npx vitest run` → `npm run build` → serve `dist/` with `npx vite preview --port 4173` → Playwright at 1280×720 verifies zero `console.error`/`pageerror`, simulates Play + movement/jump/fire/clog/grapple/dash, checks pixelated scaling, and saves screenshots to `test-results/screenshots/`. `qa-verifier` owns `tests/e2e/**`; `reviewer` audits constitution compliance. `test-results/`, `playwright-report/`, and local screenshots are gitignored.

**Rationale**: Enforces constitution Principle IV and tech.md §7; catches API/runtime regressions and visual blur.

## Open Questions Resolved

- **Gamepad support in Phase 0?** Required — gamepad-only play (A/B/X/Y + Start, no Select) is the primary Phase 0 playtest path; keyboard is fully supported as an equivalent path.
- **Persistence?** Not required for Phase 0; save module deferred to later phases.
- **Timeline-Snap, emotions, co-op?** Deferred behind Phase 0 exit gate per Principle V.
- **Exact art palette?** Defined in `src/core/constants.ts` from bible's winter-2026 twilight direction; reserved threat colors locked for bullets.
