---
title: "machinenstuermer — Technical Architecture & Agent Guide"
file: "tech.md"
companion_doc: "machinenstuermer-bible.md"
version: "1.0.0"
created: "2026-12-24"
target: "Free Browser Game (Static Hosting)"
runtime: "TypeScript + Vite + PixiJS v8 (WebGPU / WebGL2)"
resolution: "480x270 (16:9) logical playfield, full-bleed native-res canvas, 3x art grid nearest-neighbor"
timestep: "60 Hz fixed simulation"
audience: "AI Coding Agents & Human Maintainer"
---

# tech.md — AI Agent Engineering Guide for *machinenstuermer*

> **Read Order:** Before writing code, read **`machinenstuermer-bible.md`** (game design, lore, feel, biomes) and then follow every rule in this file. When creative scope conflicts with shippability, prioritize **tight arcade feel, crisp retro 2D visuals, and clean Phase 0–1 deliverables**.

---

## 1. Mandatory Agent Bootstrap (Install PixiJS v8 Skills First)

PixiJS v8 has major breaking changes from v7. **Before generating rendering code, install or load the official PixiJS v8 Agent Skills** so you do not hallucinate deprecated v7 APIs.

### Option A — Universal CLI (Recommended: Claude Code, Cursor, Codex, Windsurf, Copilot, 40+ agents)
```bash
npx skills add https://github.com/pixijs/pixijs-skills
```

### Option B — Agent-Specific Installation
- **Claude Code (Plugin Marketplace):**
  ```text
  /plugin marketplace add pixijs/pixijs-skills
  ```
- **Cursor (Remote Rule):**
  `Settings → Rules → Add Rule → Remote Rule (GitHub)` → `pixijs/pixijs-skills`
- **Manual Clone & Copy:**
  Clone `https://github.com/pixijs/pixijs-skills` and copy the skill folders into your agent's directory:
  - Claude Code: `~/.claude/skills/`
  - Cursor: `~/.cursor/skills/`
  - OpenCode: `~/.config/opencode/skills/`
  - OpenAI Codex: `~/.codex/skills/`
  - Pi: `~/.pi/agent/skills/`

### Option C — Plain-Text Documentation Fallback (No Skill Loader Available)
Fetch or reference the official LLM-friendly PixiJS docs directly:
- Overview index: `https://pixijs.com/llms.txt`
- Full reference: `https://pixijs.com/llms-full.txt`
- v8 migration guide: `https://pixijs.com/8.x/guides/migrations/v8`

> **Verify Installation:** Confirm you know how to use v8 `await app.init(...)`, `app.canvas`, `TextureStyle.defaultOptions.scaleMode = 'nearest'`, and `Graphics` shape-then-fill syntax before starting Phase 0.

---

## 2. Core Tech Stack

Keep dependencies lean, MIT-friendly, and tiny for instant free browser loading.

### Required Packages
```bash
# Option 1: Scaffold fresh Vite + TS (cleanest control for AI agents)
npm create vite@latest . -- --template vanilla-ts
npm install pixi.js pixi-filters @pixi/sound
npm install -D vitest playwright @pixi/devtools
```
*(Alternative official interactive scaffold: `npm create pixi.js@latest` — choose TypeScript + Vite web template.)*

| Package | Role | Why |
| :--- | :--- | :--- |
| **`pixi.js` (v8)** | 2D Renderer (WebGPU / WebGL2) | Blazing sprite/particle speed, custom filters, crisp pixel rendering. |
| **`pixi-filters`** | Ready-made GPU Shaders | Powers optional **CRT scanlines**, **Shockwave** (*Timeline-Snap*), **Glitch/Pixelate** (*Compression Wyrm*), and **Glow** (muzzle/bullet pop). |
| **`@pixi/sound` (v6+)** | Web Audio API Layer | Handles sound effects, looping music stems, filters, and audio unlock on first user gesture. |
| **`typescript` (`strict: true`)** | Language | Catches API drift & refactors cleanly for AI agents. |
| **`vite`** | Dev Server & Bundler | Instant HMR, fast static production build (`base: './'`). |
| **`vitest`** | Headless Unit Tests | Tests pure simulation physics, collision, sabotage state, and receipts. |
| **`playwright`** | Automated Browser Verification | Launches built app headless, catches console errors, simulates key input, saves screenshots for visual inspection. |
| **`@pixi/devtools`** *(dev)* | Scene Graph Inspector | Optional Chrome DevTools debugging during development. |

### Explicitly DO NOT Install
- **Do NOT add Matter.js, Box2D, or Rapier** for platformer movement. *Contra*/*Turrican* feel requires crisp, deterministic **custom AABB + one-way platform + slope physics**—never mushy rigid-body physics.
- **Do NOT add React / Vue / Tailwind** around the game canvas unless explicitly requested later. Render HUD/menus cleanly inside PixiJS (bitmap/pixel fonts) or minimal crisp DOM overlay.
- **Do NOT add any backend, accounts, or analytics.** This is a **100% client-side, offline-first free browser game**.

---

## 3. Non-Negotiable PixiJS v8 Guardrails

Agents frequently regress to PixiJS v7 syntax. **Obey all of these rules strictly:**

1. **Async Initialization:**
   ```ts
   import { Application, TextureStyle } from 'pixi.js';

   // MUST be set before creating pixel-art textures
   TextureStyle.defaultOptions.scaleMode = 'nearest';

   const app = new Application();
   await app.init({
     width: 480,          // logical world size; renderer.resize() sets full-bleed native backing
     height: 270,
     background: '#0b1021',
     antialias: false,
     roundPixels: true,
     resolution: 1,
     autoDensity: false,
     preference: 'webgl', // safe default; allow 'webgpu' opt-in once tested
   });
   document.getElementById('game')!.appendChild(app.canvas); // NOT app.view!
   ```
2. **Single Package Imports Only:** Import strictly from `'pixi.js'`. Never import `@pixi/core`, `@pixi/sprite`, `@pixi/display`, or `@pixi/settings`.
3. **No Children on Leaf Nodes:** `Sprite`, `Graphics`, `Mesh`, and `Text` **cannot** have children. Always wrap composed entities inside a `Container`.
4. **Graphics Shape-Then-Fill API:** Use `g.rect(x, y, w, h).fill(0xff0000)` — never `beginFill()` / `endFill()`.
5. **Nearest-Neighbor Caching:** If caching a static container layer, pass `container.cacheAsTexture({ scaleMode: 'nearest' })` — never `cacheAsBitmap = true`.
6. **Crisp Pixel Positioning:** Round final display coordinates of sprites, tiles, and the camera (`Math.round(...)`) while keeping **high-precision floats inside `src/sim/`**.
7. **Object Pooling:** Pool high-churn entities (bullets, brass shell casings, sparks, glass shards, snow, ash) and prefer `ParticleContainer` or recycled `Sprite` pools—never allocate/destroy hundreds of objects per second (prevents browser GC stutter).

---

## 4. Rendering, Viewport & Retro 2D Rules

- **Native Logical Resolution:** `480×270` (16:9).
- **Display Scaling:** Render the `480×270` logical world with a native-resolution canvas (`100vw × 100vh` CSS, backing store = CSS px × DPR capped at 2, `image-rendering: pixelated; image-rendering: crisp-edges;`). The full playfield is **fit-scaled** so it is never cropped, while the backdrop/parallax **cover-fills** the entire viewport edge-to-edge (no black letterbox/pillarbox bars); HUD/menus live in the fit-scaled safe area and menu dim overlays cover the full canvas. All sprites/textures use nearest-neighbor sampling with a 3× art grid (`ART_SCALE = 3`).
- **Layer Stack (Back → Front):**
  1. `skyLayer` — Gradient sky / nebula / horizon sun
  2. `parallaxFar` / `parallaxMid` / `parallaxNear` — 3–5 looping atmospheric layers (excavators, turbines, pines, ruined viaducts)
  3. `worldTiles` — Era-locked tilemap (**2026** and **2089** stacked layers toggle instantly on *Timeline-Snap*)
  4. `decalLayer` — Persistent shell casings, scorch marks, shattered glass piles, CMYK toner stains, wreckage scars
  5. `entityLayer` — Bystanders, machines, pickups, players (with cape/scarf physics segments)
  6. `fxLayer` — Additive sparks, muzzle flashes, lighting cones, tractor beams, explosion bursts
  7. `bulletLayer` — **Always drawn cleanly above smoky FX** using reserved high-contrast colors (**hot acid-yellow, electric magenta, white-core crimson**)
  8. `foregroundParallax` — optional polygon snow/dust overlay (snow disabled by default in Phase 0; 1-px dot speckle is never used in moving layers)
  9. `hudLayer` — Bitmap/pixel HUD (**HP/Armor, Implant state, Active Weapon, Emotion buff, Uptime %, Downtime €**)
- **Filter Discipline (`pixi-filters`):**
  - *Optional CRT Shader:* Off or subtle by default—must **never** dim or smear the palette.
  - *Timeline-Snap:* Trigger a brief `ShockwaveFilter` + horizontal wave ripple as world layers swap.
  - *Compression Wyrm:* Dynamically raise `PixelateFilter` / `GlitchFilter` intensity on damaged zones only.
  - *Performance Budget:* Avoid stacking heavy full-screen filters; apply bloom/glow selectively and keep frame time `< 8 ms` on integrated GPUs.
- **Baked Sprites + Procedural Fallback:** Entity and prop sprites are authored as versioned recipes in the sibling `../spriteforge` library and baked offline into schema-2 atlases under `public/baked/<asset>/` (`./scripts/bake-sprites.sh`); `src/render/atlasRig.ts` + `src/render/bakedSprites.ts` validate and load them into animated clips with per-asset silent fallback to the procedural `<canvas>` textures in `src/render/textures.ts` (tiles, parallax, FX, HUD remain procedural). No external non-repo assets; any build boots offline.

---

## 5. Folder Architecture (Simulation / Render Split)

**Critical Rule:** `src/sim/` must have **ZERO imports from `pixi.js` or the DOM**. This keeps physics deterministic, bug-free, and 100% unit-testable with Vitest.

```text
machinenstuermer/
├── machinenstuermer-bible.md   # Design & lore source of truth
├── tech.md                     # This file
├── index.html                  # Fullscreen black host + pixelated canvas CSS
├── vite.config.ts              # base: './' (itch.io & GitHub Pages safe)
├── tsconfig.json               # strict: true
├── public/
│   ├── baked/                  # Committed spriteforge schema-2 atlases (procedural fallback)
│   └── assets/                 # Optional other static assets (fonts, audio stems)
├── src/
│   ├── main.ts                 # Bootstraps Pixi app, audio unlock, main loop
│   ├── core/
│   │   ├── constants.ts        # 480x270, FIXED_DT, physics tuning, palette
│   │   ├── input.ts            # Unified Keyboard + Gamepad polling (P1/P2)
│   │   ├── rng.ts              # Seeded PRNG for deterministic FX & replays
│   │   └── save.ts             # Versioned localStorage save + .bak safety
│   ├── sim/                    # PURE TypeScript — NO PixiJS imports!
│   │   ├── types.ts                # Entity, WorldState, Era, InputSnapshot
│   │   ├── physics.ts              # AABB vs tilemap, one-way ledges, slopes
│   │   ├── demo.ts                 # Deterministic title-screen attract bot (NST-3R self-test)
│   │   ├── player.ts               # Movement, coyote/jump-buffer, duck/crawl/pop-jump, dash, recoil
│   │   ├── weapons.ts          # Rivet, Pile-Driver, Rail, Echo, Iron Clog
│   │   ├── grapple.ts          # 8-way Scrap-Whirl tow-chain & drone yank
│   │   ├── timeline.ts         # 2026 ↔ 2089 era swap & collision safety check
│   │   ├── enemies.ts          # Disguised Gray, drones, turrets, Form 404
│   │   ├── sabotage.ts         # Cooling pipes, radars, pod cables → world effects
│   │   ├── receipt.ts          # Downtime (€), latency, rank calculator
│   │   └── step.ts             # Fixed-step tick(state, inputs, dt)
│   ├── data/
│   │   ├── weapons.ts          # Static tuning tables
│   │   ├── emotions.ts         # RAGE, SPITE, NOSTALGIA, JOY + cocktails
│   │   └── stages/             # Tilemaps + entity spawns (JSON or TS; LDtk-ready)
│   ├── render/                 # PixiJS v8 ONLY
│   │   ├── renderer.ts         # Owns Application, layers, camera, shake, hitstop
│   │   ├── textures.ts         # Procedural pixel sprites + spritesheet loader
│   │   ├── parallax.ts         # 6-layer era-aware atmospheric parallax
│   │   ├── particles.ts        # Pooled casings, shards, sparks, toner, snow
│   │   ├── effects.ts          # CRT, Shockwave, Glitch filters, lighting cones
│   │   └── hud.ts              # Crisp pixel HUD, Implant popups, Thermal Receipt
│   ├── audio/
│   │   ├── audio.ts            # @pixi/sound wrapper + first-gesture unlock
│   │   └── chronoMusic.ts      # Synchronized era crossfading stems (2026/2089/UFO/Dyson)
│   └── ui/
│       └── menus.ts            # Title screen, pause, controls, audio/CRT toggles
└── tests/
    ├── sim/                    # Vitest physics, sabotage, grapple, timeline tests
    └── e2e/                    # Playwright smoke test + screenshot capture
```

---

## 6. Core Technical Specifications

### Fixed-Timestep Loop & Game Feel
- `FIXED_DT = 1 / 60` seconds. Clamp frame delta to `<= 0.05s` (prevents tunneling on tab-switch).
- Accumulator runs `step(state, input, FIXED_DT)`; renderer interpolates or renders snapped pixel coordinates.
- **Hitstop:** Freeze simulation ticks for `2–4` frames on heavy kills, Iron Clog jams, and boss phase breaks while keeping subtle micro-shake active.
- **Coyote Time:** `~0.10s` (6 frames) after walking off a ledge.
- **Jump Buffering:** `~0.12s` (7 frames) before landing.
- **Dash-Deflect:** Snappy air/ground dash with brief pellet-deflection hitbox and metallic spark burst.

### Input Mapping (Keyboard + Gamepad API)
Support both **Player 1** and **Player 2** simultaneously for couch co-op:
- **P1 Keyboard Default:** `WASD` / `Arrow Keys` (move + 8-way aim), `J` / `Z` (Fire), `K` / `X` / `Space` (Jump), `L` / `C` (Dash), `U` / `Q` (Iron Clog / *Sabot*), `I` / `E` (Grapple Chain), `O` / `F` (Timeline-Snap / EMP), `Shift` (Lock Aim).
- **Gamepad API:** Standard mapping (`axes` + D-pad, face buttons, shoulders), hot-plug safe, deadzone `0.2`.
- Always call `e.preventDefault()` on `Arrow*` and `Space` keys so the browser never scrolls.

### Audio Unlock & *Chrono-Cassette* Era Morphing
- Browsers mute audio until the first user click/keypress. Unlock `@pixi/sound` on the `PLAY` button / first keydown.
- Play era music stems (**2026 lo-fi synth**, **2089 kraut-metal**, **Saucer crystal**, **Dyson chiptune**) **in locked parallel sync**, crossfading their gain smoothly over `~0.35s` when `state.era` switches.
- For early prototypes without external `.ogg`/`.mp3` files, synthesize crisp chiptune SFX & driving basslines directly via Web Audio API oscillators/noise buffers.

### Timeline-Snap Safety Rule
When flipping between `2026` and `2089`, check if the player's AABB overlaps solid geometry in the target era:
- If blocked, nudge out to nearest free tile within `<= 24px` (with a glowing displacement burst), or bounce back briefly with a spark warning so players can **never get trapped inside a wall**.

### Save & Persistence (`src/core/save.ts`)
- Store JSON in `localStorage` under `machinenstuermer_save_v1` matching the bible's schema (`schema_version`, `profile`, `progress`, `records`, `polaroids`).
- Wrap reads/writes in `try/catch` (handles strict private-browsing modes cleanly).
- Keep a shadow backup key (`_bak`) written only after valid parse; migrate gracefully on `schema_version` bumps.

---

## 7. AI-Agent Workflow & Verification Loop

For every meaningful task/feature, follow this strict loop:

1. **Plan small:** Touch the minimum modules needed; keep `src/sim/` pure and typed.
2. **Type-check:** `npx tsc --noEmit` (zero errors).
3. **Unit test simulation:** `npx vitest run` (add tests for new physics/weapon/sabotage logic).
4. **Production build:** `npm run build` (must succeed cleanly with `base: './'`).
5. **Browser smoke test (Playwright):**
   - Serve `dist/` locally (e.g., `npx vite preview --port 4173`).
   - Open at `1280×720`, press `Enter`/click `PLAY`, hold movement/fire/jump/clog keys for a couple seconds.
   - Assert **zero `console.error` / `pageerror` exceptions**.
   - Capture PNG screenshot(s) to inspect visual crispness, palette contrast, bullet readability, and HUD alignment.
6. **Check pixel hygiene:** Verify zero blurry interpolation, native-resolution backing store with fit-scaled full-bleed playfield, and locked 60fps feel.

---

## 8. Free Static Deployment Configuration

Because PixiJS builds to pure static HTML/JS/CSS (tiny bundle, zero WASM bloat):

- Set `base: './'` in `vite.config.ts` so relative paths work inside **itch.io** iframes and **GitHub Pages** project subpaths.
- Compatible free hosts: **itch.io** (upload zipped `dist/`), **GitHub Pages**, **Cloudflare Pages**, **Netlify**.
- Keep total initial bundle + core Phase 1 assets lightweight (`< 5–10 MB` compressed) so friends open the link and play in seconds.

---

## 9. Agent Kickoff Checklist (Phase 0 — First Playable Build)

Hand this checklist directly to your AI coding agent to build **Phase 0** in one focused push:

1. Verify/install PixiJS v8 skills (`npx skills add https://github.com/pixijs/pixijs-skills`).
2. Initialize Vite + TypeScript (`strict: true`) + `pixi.js` + `pixi-filters` + `@pixi/sound` + `vitest` + `playwright`.
3. Configure full-bleed `480×270` pixel-perfect canvas (native-resolution backing, nearest-neighbor `ART_SCALE = 3`), CSS crisp scaling, `base: './'`, and `TextureStyle.defaultOptions.scaleMode = 'nearest'`.
4. Build `src/sim/` core: fixed 60 Hz step, tilemap AABB + one-way platforms, coyote time, jump buffer, 8-way aim, **dash-deflect**, **Pile-Driver recoil**, **Iron Clog (*Sabot*)** gear-jamming, **Scrap-Whirl Grapple**, and destructible test crates/turrets + spinning gear obstacle.
5. Build `src/render/`: lush procedural winter-indigo 2026 twilight parallax (*Stage 01* preview; snow deferred/polygon-only), glowing muzzle flashes, pooled brass casings/sparks, crisp hot-yellow enemy bullets, and minimal Downtime (€) HUD; wire spriteforge baked atlases with procedural fallback.
6. Add Web Audio procedural arcade SFX (shoot, shotgun blast, clog *clang-jam*, explosion, jump, punch-clock).
7. Pass `tsc`, `vitest`, `vite build`, and a Playwright smoke test confirming zero errors + captured gameplay screenshot.
8. **Stop and playtest!** Tune jump/recoil/clog feel until running around smashing test bots feels insanely fun before building Stage 01 enemies, *Form 404*, and *Timeline-Snap*.

