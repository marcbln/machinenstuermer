/**
 * Spriteforge schema-2 baked sprite loader.
 *
 * Fetches the baked atlases under `public/baked/<asset>/` (`atlas.json` +
 * `atlas.png`), validates them with `atlasRig.ts` and slices each clip's
 * frames into nearest-sampled PixiJS v8 `Texture`s on one `CanvasSource` per
 * asset.
 *
 * Bakes are authored on the renderer's 3x art grid (`ART_SCALE = 3` texels per
 * logical world pixel), so the source is created with `resolution: 3` and
 * frame rectangles are converted to logical units: a 48x78 hero frame becomes
 * a 16x26 logical texture (scale 1 on sprites). Pivots are exposed as anchor
 * ratios per frame (`pivotX / w`, `pivotY / h`).
 *
 * Failure policy: any asset whose atlas is missing, malformed, unsupported or
 * fails to decode returns `null` for that asset only, so the renderer silently
 * keeps its procedural texture for it. `loadBakedSprites()` never throws, so
 * the game boots offline and from `dist/` alike.
 */

import { CanvasSource, Rectangle, Texture, TextureStyle } from 'pixi.js';
import { ART_SCALE } from './textures';
import { framePivot, parseAtlasDocument } from './atlasRig';
import type { AtlasClip, AtlasDocument, AtlasFrame, FramePivot } from './atlasRig';

export type BakedAssetName =
  | 'hero'
  | 'crate'
  | 'turret'
  | 'drone'
  | 'gear'
  | 'clog'
  | 'anchor'
  | 'clock';

/** Directory under `public/baked/` for each in-game asset. */
export const BAKED_ASSET_DIRS: Readonly<Record<BakedAssetName, string>> = {
  hero: 'unplugged-unit',
  crate: 'supply-crate',
  turret: 'test-turret',
  drone: 'hunt-drone',
  gear: 'heavy-gear',
  clog: 'iron-clog',
  anchor: 'grapple-anchor',
  clock: 'punch-clock',
};

/** Clips the renderer consumes for each asset; a missing one rejects the asset. */
const REQUIRED_CLIPS: Readonly<Record<BakedAssetName, readonly string[]>> = {
  hero: ['idle', 'run', 'jump', 'fall', 'dash', 'crouch'],
  crate: ['idle', 'damaged'],
  turret: ['idle', 'fire', 'wreck'],
  drone: ['idle', 'wreck'],
  gear: ['bind'],
  clog: ['bind'],
  anchor: ['idle', 'attached'],
  clock: ['idle', 'punched'],
};

/**
 * Optional clips: sliced and exposed when the atlas ships them, silently
 * omitted (renderer falls back to its required clip) when an older bake lacks
 * them. `crawl` is the crouch-walk cycle added to the hero recipe.
 */
const OPTIONAL_CLIPS: Partial<Record<BakedAssetName, readonly string[]>> = {
  hero: ['crawl'],
};

const ASSET_NAMES: readonly BakedAssetName[] = [
  'hero',
  'crate',
  'turret',
  'drone',
  'gear',
  'clog',
  'anchor',
  'clock',
];

/** One playable clip: frame textures (logical world size at scale 1) + pivots. */
export interface BakedClip {
  readonly name: string;
  readonly fps: number;
  readonly loop: boolean;
  readonly frames: readonly Texture[];
  /** Anchor ratio per frame (`pivotX / w`, `pivotY / h`). */
  readonly pivots: readonly FramePivot[];
}

/** A loaded baked asset: named clips keyed by bare clip name (`idle`, `run`, ...). */
export interface BakedAsset {
  readonly name: BakedAssetName;
  readonly dir: string;
  readonly clips: Readonly<Record<string, BakedClip>>;
}

/** Loaded baked assets per game entity; `null` means use the procedural texture. */
export interface BakedSpriteSet {
  readonly hero: BakedAsset | null;
  readonly crate: BakedAsset | null;
  readonly turret: BakedAsset | null;
  readonly drone: BakedAsset | null;
  readonly gear: BakedAsset | null;
  readonly clog: BakedAsset | null;
  readonly anchor: BakedAsset | null;
  readonly clock: BakedAsset | null;
  /** Destroy every sliced frame texture and atlas source. */
  destroy(): void;
}

interface LoadedBakedAsset {
  readonly asset: BakedAsset;
  readonly source: CanvasSource;
  readonly textures: readonly Texture[];
}

/**
 * Resolve the URL prefix that `baked/<asset>/...` hangs off. Handles Vite's
 * `base: './'` (dev serves `/`, build emits `./`) by resolving relative to the
 * current document so dev, dist preview and sub-path hosting all work.
 */
function resolveAssetBase(baseUrl?: string): string {
  let raw = baseUrl;
  if (raw === undefined) {
    const env = (import.meta as unknown as { env?: { BASE_URL?: string } }).env;
    raw = env?.BASE_URL ?? './';
  }
  if (raw === '' || raw === '.' || raw === './') {
    if (typeof document !== 'undefined' && typeof document.baseURI === 'string') {
      try {
        return new URL('./', document.baseURI).href;
      } catch {
        return './';
      }
    }
    return './';
  }
  return raw.endsWith('/') ? raw : `${raw}/`;
}

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`bakedSprites: failed to load ${url}`));
    image.src = url;
  });
}

function parseResponseJson(response: Response): Promise<unknown> {
  return response.json() as Promise<unknown>;
}

async function loadBakedAsset(
  baseRoot: string,
  name: BakedAssetName,
  dir: string,
): Promise<LoadedBakedAsset> {
  if (typeof document === 'undefined') {
    throw new Error('bakedSprites: DOM unavailable');
  }
  const assetRoot = `${baseRoot}baked/${dir}/`;
  const response = await fetch(`${assetRoot}atlas.json`);
  if (!response.ok) {
    throw new Error(`bakedSprites: ${dir}/atlas.json returned HTTP ${response.status}`);
  }
  const doc: AtlasDocument = parseAtlasDocument(await parseResponseJson(response));
  const image = await loadHtmlImage(`${assetRoot}${doc.atlas.file}`);
  if (image.naturalWidth !== doc.atlas.width || image.naturalHeight !== doc.atlas.height) {
    throw new Error(
      `bakedSprites: ${dir} atlas.png is ${image.naturalWidth}x${image.naturalHeight}, expected ${doc.atlas.width}x${doc.atlas.height}`,
    );
  }

  // Copy the sheet onto a canvas so CanvasSource can upload it and so frame
  // slicing never depends on image decoding state.
  const sheet = document.createElement('canvas');
  sheet.width = doc.atlas.width;
  sheet.height = doc.atlas.height;
  const ctx = sheet.getContext('2d');
  if (!ctx) throw new Error('bakedSprites: 2D canvas context unavailable');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(image, 0, 0);

  TextureStyle.defaultOptions.scaleMode = 'nearest';
  const source = new CanvasSource({
    resource: sheet,
    scaleMode: 'nearest',
    resolution: ART_SCALE,
  });

  const frameByName = new Map<string, AtlasFrame>();
  for (const frame of doc.frames) frameByName.set(frame.name, frame);

  const clips: Record<string, BakedClip> = {};
  const textures: Texture[] = [];
  const sliceClip = (clipName: string, clip: AtlasClip): void => {
    const frames: Texture[] = [];
    const pivots: FramePivot[] = [];
    for (const frameName of clip.frames) {
      const frame = frameByName.get(frameName);
      if (!frame) throw new Error(`bakedSprites: ${dir} is missing frame '${frameName}'`);
      // Resolution-3 source: frame rectangles are in logical world units
      // (texels / ART_SCALE), so texture.width/height are the world size.
      const texture = new Texture({
        source,
        frame: new Rectangle(
          frame.x / ART_SCALE,
          frame.y / ART_SCALE,
          frame.w / ART_SCALE,
          frame.h / ART_SCALE,
        ),
        label: `${dir}/${frameName}`,
      });
      textures.push(texture);
      frames.push(texture);
      pivots.push(framePivot(frame));
    }
    clips[clipName] = { name: clipName, fps: clip.fps, loop: clip.loop, frames, pivots };
  };
  try {
    for (const clipName of REQUIRED_CLIPS[name]) {
      const clip: AtlasClip | undefined = doc.clips[`root/${clipName}`];
      if (!clip) throw new Error(`bakedSprites: ${dir} is missing clip '${clipName}'`);
      sliceClip(clipName, clip);
    }
    const optional: readonly string[] | undefined = OPTIONAL_CLIPS[name];
    if (optional) {
      for (const clipName of optional) {
        const clip: AtlasClip | undefined = doc.clips[`root/${clipName}`];
        if (clip) sliceClip(clipName, clip);
      }
    }
  } catch (error) {
    for (const texture of textures) texture.destroy(false);
    source.destroy();
    throw error;
  }

  return {
    asset: { name, dir, clips },
    source,
    textures,
  };
}

/**
 * Preload every baked atlas (parallel). Never rejects: any asset that fails
 * validation, fetch, decode or slicing is simply `null` in the returned set.
 */
export async function loadBakedSprites(baseUrl?: string): Promise<BakedSpriteSet> {
  const baseRoot = resolveAssetBase(baseUrl);
  const loaded = await Promise.all(
    ASSET_NAMES.map(async (name): Promise<{ name: BakedAssetName; entry: LoadedBakedAsset | null }> => {
      try {
        const entry = await loadBakedAsset(baseRoot, name, BAKED_ASSET_DIRS[name]);
        return { name, entry };
      } catch {
        return { name, entry: null };
      }
    }),
  );

  const assets: Record<BakedAssetName, BakedAsset | null> = {
    hero: null,
    crate: null,
    turret: null,
    drone: null,
    gear: null,
    clog: null,
    anchor: null,
    clock: null,
  };
  const entries: LoadedBakedAsset[] = [];
  for (const result of loaded) {
    if (!result.entry) continue;
    assets[result.name] = result.entry.asset;
    entries.push(result.entry);
  }

  let destroyed = false;
  return {
    hero: assets.hero,
    crate: assets.crate,
    turret: assets.turret,
    drone: assets.drone,
    gear: assets.gear,
    clog: assets.clog,
    anchor: assets.anchor,
    clock: assets.clock,
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      for (const entry of entries) {
        for (const texture of entry.textures) texture.destroy(false);
        entry.source.destroy();
      }
    },
  };
}
