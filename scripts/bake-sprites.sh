#!/usr/bin/env bash
# bake-sprites.sh
# Description: Re-bake every committed spriteforge atlas under public/baked/ from pinned recipe sources.
#
# Usage: ./scripts/bake-sprites.sh
#
# Recipes live in the sibling spriteforge checkout at
# ../spriteforge/library/sprites/<asset>/1.0.0.yaml and are baked with the
# repo's "winter" palette (the exact machinenstuermer WINTER_2026 / THREAT /
# UI / ART hex set). Outputs are deterministic: re-running with the same tool
# version produces byte-identical atlas.png/atlas.json/contact-sheet.png files,
# so `git diff public/baked` is the drift check.
set -euo pipefail

readonly ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
readonly SPRITEFORGE_DIR="${SPRITEFORGE_DIR:-$ROOT/../spriteforge}"

if [[ ! -d "$SPRITEFORGE_DIR" ]]; then
  echo "bake-sprites.sh: spriteforge checkout not found at $SPRITEFORGE_DIR" >&2
  echo "Set SPRITEFORGE_DIR to the sibling spriteforge repository." >&2
  exit 1
fi

cd "$SPRITEFORGE_DIR"

# Assets are authored on the 3x art grid (3 texels per logical world pixel,
# matching machinenstuermer's ART_SCALE) as schema-2 sprite recipes. Each one is
# baked into its own directory under public/baked/<asset>/.
readonly ASSETS=(
  unplugged-unit
  supply-crate
  test-turret
  hunt-drone
  heavy-gear
  iron-clog
  grapple-anchor
  punch-clock
)

for asset in "${ASSETS[@]}"; do
  uv run spriteforge bake "sprite:${asset}@1.0.0" \
    --palette winter \
    -o "$ROOT/public/baked/${asset}" --force
done

echo "bake-sprites.sh: baked ${#ASSETS[@]} spriteforge atlases into $ROOT/public/baked"
