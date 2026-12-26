# Baked sprites (spriteforge, schema 2)

These atlases are baked offline by spriteforge (sibling repo
`ai-games/spriteforge`, v0.2.0) from versioned procedural sprite recipes in
`../spriteforge/library/sprites/<name>/<version>.yaml`, then committed here so
the game boots with no bake step. Every atlas uses the schema-2 contract
(`schema: 2`) with explicit `parts[]`, part-owned clips, per-frame
pivots/sockets/hitboxes and source digests (`recipeSha256`).

Recipes are authored on machinenstuermer's 3x art grid (`ART_SCALE = 3`): one
artwork texel = 1/3 logical world pixel, so each baked canvas maps 1:1 to the
renderer's art grid with nearest sampling (no blur). All recipes select the
single `winter` palette, whose slots are exact hexes copied from
`src/core/constants.ts` (`WINTER_2026_PALETTE`, `THREAT_PALETTE`, `UI_PALETTE`
and the additive `ART_PALETTE`); reserved threat hot colors appear on enemy
eye / muzzle glows and warning beacons, while `hazardAmber` also appears on
small warning stencils/stripes (hero air-gap antenna, crate stencil).

| In-game asset | Source recipe | Canvas / pivot | Clips (frames) | Bake command |
| --- | --- | --- | --- | --- |
| `unplugged-unit` (hero) | `sprite:unplugged-unit@1.0.0` | 48x78 / feet-center `[24,76]`, faces right | `idle`(4), `run`(6), `jump`(2), `fall`(2), `dash`(2), `crouch`(2), `crawl`(4) | `spriteforge bake sprite:unplugged-unit@1.0.0 --palette winter -o public/baked/unplugged-unit` |
| `supply-crate` | `sprite:supply-crate@1.0.0` | 48x48 / center `[24,24]` | `idle`(2), `damaged`(2) | `spriteforge bake sprite:supply-crate@1.0.0 --palette winter -o public/baked/supply-crate` |
| `test-turret` | `sprite:test-turret@1.0.0` | 48x54 / center `[24,27]` (14x14 AABB centered) | `idle`(3), `fire`(3), `wreck`(4) | `spriteforge bake sprite:test-turret@1.0.0 --palette winter -o public/baked/test-turret` |
| `hunt-drone` | `sprite:hunt-drone@1.0.0` | 48x42 / center `[24,21]` | `idle`(4), `wreck`(4) | `spriteforge bake sprite:hunt-drone@1.0.0 --palette winter -o public/baked/hunt-drone` |
| `heavy-gear` | `sprite:heavy-gear@1.0.0` | 120x120 / center `[60,60]` (upright, rotated by code) | `bind`(1) | `spriteforge bake sprite:heavy-gear@1.0.0 --palette winter -o public/baked/heavy-gear` |
| `iron-clog` | `sprite:iron-clog@1.0.0` | 30x30 / center `[15,15]` (upright, spun by code) | `bind`(1) | `spriteforge bake sprite:iron-clog@1.0.0 --palette winter -o public/baked/iron-clog` |
| `grapple-anchor` | `sprite:grapple-anchor@1.0.0` | 36x36 / center `[18,18]` | `idle`(4), `attached`(2) | `spriteforge bake sprite:grapple-anchor@1.0.0 --palette winter -o public/baked/grapple-anchor` |
| `punch-clock` | `sprite:punch-clock@1.0.0` | 48x60 / center `[24,30]` | `idle`(2), `punched`(3, event `punched` tick 1) | `spriteforge bake sprite:punch-clock@1.0.0 --palette winter -o public/baked/punch-clock` |

Each directory holds `atlas.png`, `atlas.json` and `contact-sheet.png`.
`spriteforge` is a baker only: the runtime loader lives in
`src/render/atlasRig.ts` (schema-2 validation/clip helpers) and
`src/render/bakedSprites.ts` (fetch + frame textures), wired in `src/main.ts`
and `src/render/renderer.ts`. It reads `atlas.json` + `atlas.png`, resolves
the single `root` part, selects `root/<clip>` as
`<part>/<clip>-<tick:04d>` frame names, and positions each frame so the frame
pivot lands on the entity's world anchor (feet-center for the hero,
body/entity center for props, enemies, gear, clog, anchor and clock). Hero art
is drawn facing right; flip horizontally from `facing = -1`. Per-frame
`sockets` give local art-space offsets (`muzzle` for the hero and turret, `eye`
for the drone/turret, `center`/`top`/`clock`/`punch`/`hook`/`axle` for the other
props) and are available for consumers, to be transformed with the same flip /
rotation as the frame (the Phase 0 renderer currently uses pivots/clips and
does not yet consume sockets). The
hero muzzle socket sits at `[46,38]` standing (per-frame values vary with bob
and gun height; crouch `muzzle` is `[46,55]`/`[46,56]`, crawl `muzzle` is
`[46,64]`/`[46,63]`). Anchor clip details such as fps, loop flags and `hold`
durations are in each `atlas.json` under `clips`.

`crawl` (unplugged-unit, 4 frames @ 8 fps, loop) is selected by the runtime for
crouched horizontal movement ("Kriechmodus", Down + Left/Right); renderer
wiring follows.

The loader consumes this data contract and owns frame selection, tinting,
flip and rotation. Missing, invalid, or unsupported-schema atlases degrade
silently per asset to the procedural textures; note that an actual missing
file still produces the browser's own 404 network notice.

Bake prerequisites: the sibling `../spriteforge` checkout with Python 3.12+
and `uv` (`uv sync` there), spriteforge `0.2.0`.

Regenerate everything after a recipe or spriteforge change:

```bash
./scripts/bake-sprites.sh
git diff public/baked
```

Baking is deterministic: same recipe bytes + effective params + palette +
spriteforge version produce byte-identical `atlas.png` / `atlas.json` /
`contact-sheet.png`, verified by re-baking an asset and comparing `sha256sum`.
The loader falls back to the runtime's generated textures if an atlas is
missing, has an unsupported schema, or fails to compose.
