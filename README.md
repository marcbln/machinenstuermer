# machinenstuermer

Phase 0 kinetic graybox prototype — a 480×270 retro 2D run-and-gun
(*Contra* × *Turrican*) built with TypeScript, Vite, PixiJS v8, and a pure
deterministic 60 Hz simulation.

You play **UNIT NST-3R “Stürmer”**, a reprogrammed android/mech rebel that is
**air-gapped and disconnected from the network**, so rogue AI agents and agent
swarms cannot manipulate or hijack it. The title screen runs its offline
**firmware self-test** — a deterministic ~10 s attract-mode combat demo on the
real sim (crawl, pop-jump, duck-fire, recoil-surf, dash, clog, grapple, clock);
press Enter/Space/click/Pad A to cut in and reset the room for a clean run.
Sprites are authored as versioned recipes in the sibling
[`../spriteforge`](../spriteforge) library and baked into `public/baked/`
(`./scripts/bake-sprites.sh`); backgrounds, tiles, FX, and HUD are procedural.

## Controls

### Gamepad (primary, 4 face buttons)

| Button | Action |
| :--- | :--- |
| Left stick / D-pad | Move + 8-way aim · **Down** ducks, **Down + Left/Right** crawls |
| **A** | Jump (also pops out of duck) · start/resume/restart · punch clock (near clock) |
| **B** / LT | Dash-deflect |
| **X** / RT | Fire Pile-Driver (hold) |
| **Y** | Iron Clog (*Sabot*) |
| **RB** | Scrap-Whirl grapple |
| **LB** | Lock aim (hold, optional) |
| **Start** | Start / pause / resume / restart |

No `Select` is needed anywhere.

### Keyboard (P1)

| Action | Keys |
| :--- | :--- |
| Move / 8-way aim | `WASD` / `Arrows` |
| Duck / crawl (ground only) | Hold `S` / `Down` to duck; add `Left`/`Right` to crawl slowly |
| Pop-jump out of duck | `K` / `X` / `Space` (also gamepad **A**) while holding Down |
| Fire Pile-Driver (recoil-surf) | `J` / `Z` |
| Jump (coyote time + buffer) | `K` / `X` / `Space` |
| Dash-deflect | `L` / `C` |
| Iron Clog (*Sabot*) | `U` / `Q` |
| Scrap-Whirl grapple | `I` / `E` |
| Lock aim (hold) | `Shift` |
| Punch clock (within 16 px of the clock) | `Enter` |
| Start / PLAY | `Enter`, `Space`, or click/tap the canvas |
| Pause / Reset room | `Escape` / `R` |

Arrow keys and `Space` never scroll the page. The thermal receipt overlay
pauses the room until a new `Enter`/`A`/`Space`/click/`R` resets the loop.
Ducking shrinks the hitbox Contra-style (horizontal shots only, headroom-checked
standup); **Down + Left/Right** crawls slowly (`42 px/s`, with a dedicated
4-frame crawl animation in the baked atlas — the pure-procedural fallback reuses
the crouch pose), and pressing Jump while ducked pops up into a full jump when
there is headroom. Dash stays suppressed while crouched. Turret bolts aim at
standing chest height, so ducking dodges them.

The canvas fills the entire browser viewport edge-to-edge (fit-scaled 480×270
playfield so the whole room is always visible, parallax backdrop cover-filling
the rest, HUD in a fit-scaled safe area) with a native-resolution backing store
(capped DPR 2) and crisp nearest-neighbor pixel art.

## Quick start

Requirements: Node.js 20+ and npm.

```bash
npm install
./scripts/start.sh            # dev server on http://127.0.0.1:5197/
```

`scripts/start.sh` binds the reserved dev port 5197 (falling back to the next
free port when busy), opens the URL it actually bound, and supports
`--port PORT`, `--strict-port`, `--no-open`, `--force`, `--no-color`, `-h|--help`.
Plain `npm run dev` uses the same configured port.

### Production build + preview

```bash
./scripts/preview.sh          # builds dist/ first, then serves http://127.0.0.1:4173/
```

`scripts/preview.sh` builds before serving (a missing or stale `dist/` is the
usual cause of a 404 on `/`), supports `--port PORT`, `--strict-port`,
`--no-open`, `--no-build`, `--no-color`, and `-h|--help`. The equivalent manual
commands are `npm run build && npm run preview`.

Open the printed URL at a desktop viewport of **1280×720** for verification. The
canvas fills the whole window (no letterbox bars): the 480×270 playfield is
fit-scaled so the entire room is always visible, the parallax backdrop
cover-fills any extra area, and the HUD/menus stay in a fit-scaled safe area.

## Sprites (spriteforge)

Entity and prop sprites are baked offline by the sibling `../spriteforge` CLI
(schema-2 atlases under `public/baked/<asset>/`) from immutable recipes at
`../spriteforge/library/sprites/<asset>/1.0.0.yaml`. Re-bake everything
deterministically after recipe changes:

```bash
./scripts/bake-sprites.sh
git diff public/baked   # drift check; re-bakes are byte-identical
```

Missing or incompatible atlases fall back silently to the procedural textures,
so the game still boots offline and from `dist/`.

## Verification

```bash
npm run verify        # tsc --noEmit + vitest (pure sim unit tests)
npm run build         # Vite production bundle (base: './')
npm run test:e2e      # Playwright smoke at 1280×720, zero console/page errors
npm run gate          # verify + build + test:e2e (the full 4-gate milestone check)
```

Screenshots land in `test-results/screenshots/` (gitignored).

## Docs

- [`ai-docs/machinenstuermer-bible.md`](ai-docs/machinenstuermer-bible.md) — game design bible & masterplan
- [`ai-docs/tech.md`](ai-docs/tech.md) — technical architecture & agent guide
- [`specs/001-phase0-kinetic-prototype/`](specs/001-phase0-kinetic-prototype/) — Phase 0 spec, plan, data model, tasks, quickstart checklist
