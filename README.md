# machinenstuermer

Phase 0 kinetic graybox prototype — a 480×270 retro 2D run-and-gun
(*Contra* × *Turrican*) built with TypeScript, Vite, PixiJS v8, and a pure
deterministic 60 Hz simulation.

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

Open the printed URL at a desktop viewport of **1280×720** for verification
(the 480×270 canvas integer-scales to 960×540, centered and letterboxed).

## Controls (P1 keyboard)

| Action | Keys |
| :--- | :--- |
| Move / 8-way aim | `WASD` / `Arrows` |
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
pauses the room until a new `Enter`/`Space`/click/`R` resets the loop.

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
