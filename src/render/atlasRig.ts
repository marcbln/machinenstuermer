/**
 * Schema-2 spriteforge atlas model and validator (runtime, DOM-free).
 *
 * Baked atlases under `public/baked/<asset>/atlas.json` use spriteforge's
 * schema-2 contract: a single `root` part, clips keyed `root/<clip>`, frames
 * named `root/<clip>-<tick:04d>` with an atlas rect (`x,y,w,h`), a per-frame
 * pivot (`pivotX,pivotY`), sockets, hitboxes and event markers.
 *
 * Every atlas shipped for machinenstuermer Phase 0 is a single upright `root`
 * part with an origin attach and identity transform, so frames can be sliced
 * straight from the atlas sheet at their declared pivot ratio. Anything that
 * does not match this contract throws here so `bakedSprites.ts` can fall back
 * silently to the procedural textures.
 */

export interface AtlasTransform {
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
}

export interface AtlasAttach {
  mode: 'origin' | 'socket';
  socket?: string;
}

export interface AtlasPart {
  id: string;
  parent: string | null;
  attach: AtlasAttach;
  transform: AtlasTransform;
  z: number;
  canvas: { width: number; height: number };
}

export interface AtlasClip {
  part: string;
  name: string;
  fps: number;
  loop: boolean;
  duration: number;
  frames: string[];
}

export interface AtlasSocket {
  name: string;
  x: number;
  y: number;
}

export interface AtlasHitbox {
  name: string;
  role: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AtlasFrame {
  name: string;
  part: string;
  clip: string;
  tick: number;
  time: number;
  x: number;
  y: number;
  w: number;
  h: number;
  pivotX: number;
  pivotY: number;
  events: string[];
  sockets: AtlasSocket[];
  hitboxes: AtlasHitbox[];
}

export interface AtlasDocument {
  schema: 2;
  tool: string;
  version: string;
  source: {
    kind: 'glb' | 'sprite-recipe';
    name: string;
    version: string | null;
    digests: Record<string, string | null>;
    effectiveParams: Record<string, unknown>;
  };
  atlas: {
    file: string;
    width: number;
    height: number;
    sha256: string;
  };
  parts: AtlasPart[];
  clips: Record<string, AtlasClip>;
  frames: AtlasFrame[];
  warnings: string[];
}

/** Pivot as a texture anchor ratio (0..1 across the frame). */
export interface FramePivot {
  u: number;
  v: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function expectRecord(value: unknown, path: string): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`atlas: ${path} must be an object`);
  return value;
}

function expectNumber(value: unknown, path: string): number {
  if (!isFiniteNumber(value)) throw new Error(`atlas: ${path} must be a finite number`);
  return value;
}

function expectPositiveInt(value: unknown, path: string): number {
  const n = expectNumber(value, path);
  if (!Number.isInteger(n) || n < 1) {
    throw new Error(`atlas: ${path} must be a positive integer`);
  }
  return n;
}

function expectString(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`atlas: ${path} must be a non-empty string`);
  }
  return value;
}

function expectArray(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`atlas: ${path} must be an array`);
  return value;
}

function parsePart(raw: unknown, index: number): AtlasPart {
  const path = `parts[${index}]`;
  const data = expectRecord(raw, path);
  const parentRaw = data.parent;
  if (parentRaw !== null && typeof parentRaw !== 'string') {
    throw new Error(`atlas: ${path}.parent must be a string or null`);
  }
  const attachRaw = expectRecord(data.attach, `${path}.attach`);
  const mode = expectString(attachRaw.mode, `${path}.attach.mode`);
  if (mode !== 'origin' && mode !== 'socket') {
    throw new Error(`atlas: ${path}.attach.mode has unknown mode '${mode}'`);
  }
  const transformRaw = expectRecord(data.transform, `${path}.transform`);
  const canvasRaw = expectRecord(data.canvas, `${path}.canvas`);
  return {
    id: expectString(data.id, `${path}.id`),
    parent: parentRaw,
    attach: mode === 'origin' ? { mode } : { mode, socket: expectString(attachRaw.socket, `${path}.attach.socket`) },
    transform: {
      x: expectNumber(transformRaw.x, `${path}.transform.x`),
      y: expectNumber(transformRaw.y, `${path}.transform.y`),
      rotation: expectNumber(transformRaw.rotation, `${path}.transform.rotation`),
      scaleX: expectNumber(transformRaw.scaleX, `${path}.transform.scaleX`),
      scaleY: expectNumber(transformRaw.scaleY, `${path}.transform.scaleY`),
    },
    z: expectNumber(data.z, `${path}.z`),
    canvas: {
      width: expectPositiveInt(canvasRaw.width, `${path}.canvas.width`),
      height: expectPositiveInt(canvasRaw.height, `${path}.canvas.height`),
    },
  };
}

function parseSockets(value: unknown, path: string): AtlasSocket[] {
  return expectArray(value ?? [], path).map((entry, index) => {
    const socket = expectRecord(entry, `${path}[${index}]`);
    return {
      name: expectString(socket.name, `${path}[${index}].name`),
      x: expectNumber(socket.x, `${path}[${index}].x`),
      y: expectNumber(socket.y, `${path}[${index}].y`),
    };
  });
}

function parseHitboxes(value: unknown, path: string): AtlasHitbox[] {
  return expectArray(value ?? [], path).map((entry, index) => {
    const box = expectRecord(entry, `${path}[${index}]`);
    return {
      name: expectString(box.name, `${path}[${index}].name`),
      role: expectString(box.role, `${path}[${index}].role`),
      x: expectNumber(box.x, `${path}[${index}].x`),
      y: expectNumber(box.y, `${path}[${index}].y`),
      w: expectNumber(box.w, `${path}[${index}].w`),
      h: expectNumber(box.h, `${path}[${index}].h`),
    };
  });
}

function parseFrame(raw: unknown, index: number, atlasW: number, atlasH: number): AtlasFrame {
  const path = `frames[${index}]`;
  const data = expectRecord(raw, path);
  const x = expectNumber(data.x, `${path}.x`);
  const y = expectNumber(data.y, `${path}.y`);
  const w = expectPositiveInt(data.w, `${path}.w`);
  const h = expectPositiveInt(data.h, `${path}.h`);
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x + w > atlasW || y + h > atlasH) {
    throw new Error(`atlas: ${path} rect (${x},${y},${w},${h}) is outside the atlas ${atlasW}x${atlasH}`);
  }
  const pivotX = expectNumber(data.pivotX, `${path}.pivotX`);
  const pivotY = expectNumber(data.pivotY, `${path}.pivotY`);
  if (pivotX < 0 || pivotX > w || pivotY < 0 || pivotY > h) {
    throw new Error(`atlas: ${path} pivot (${pivotX},${pivotY}) is outside frame ${w}x${h}`);
  }
  const events = expectArray(data.events ?? [], `${path}.events`).map((entry, eventIndex) =>
    expectString(entry, `${path}.events[${eventIndex}]`),
  );
  return {
    name: expectString(data.name, `${path}.name`),
    part: expectString(data.part, `${path}.part`),
    clip: expectString(data.clip, `${path}.clip`),
    tick: expectNumber(data.tick, `${path}.tick`),
    time: expectNumber(data.time, `${path}.time`),
    x,
    y,
    w,
    h,
    pivotX,
    pivotY,
    events,
    sockets: parseSockets(data.sockets, `${path}.sockets`),
    hitboxes: parseHitboxes(data.hitboxes, `${path}.hitboxes`),
  };
}

function parseClips(raw: unknown, partsById: Map<string, AtlasPart>): Record<string, AtlasClip> {
  const data = expectRecord(raw, 'clips');
  const clips: Record<string, AtlasClip> = {};
  for (const [key, value] of Object.entries(data)) {
    const path = `clips['${key}']`;
    const entry = expectRecord(value, path);
    const part = expectString(entry.part, `${path}.part`);
    const name = expectString(entry.name, `${path}.name`);
    if (`${part}/${name}` !== key) {
      throw new Error(`atlas: clips['${key}'] key must equal '${part}/${name}'`);
    }
    if (!partsById.has(part)) {
      throw new Error(`atlas: clip '${key}' references missing part '${part}'`);
    }
    const fps = expectNumber(entry.fps, `${path}.fps`);
    if (fps <= 0) throw new Error(`atlas: ${path}.fps must be positive`);
    if (typeof entry.loop !== 'boolean') throw new Error(`atlas: ${path}.loop must be a boolean`);
    const duration = expectNumber(entry.duration, `${path}.duration`);
    if (duration < 0) throw new Error(`atlas: ${path}.duration must be non-negative`);
    const frames = expectArray(entry.frames, `${path}.frames`).map((frameName, frameIndex) =>
      expectString(frameName, `${path}.frames[${frameIndex}]`),
    );
    if (frames.length === 0) throw new Error(`atlas: ${path}.frames must not be empty`);
    clips[key] = { part, name, fps, loop: entry.loop, duration, frames };
  }
  return clips;
}

/**
 * Validate and narrow a parsed schema-2 atlas document. Throws on any schema
 * violation or unsupported rig shape so the loader can fall back to procedural
 * art.
 */
export function parseAtlasDocument(raw: unknown): AtlasDocument {
  const data = expectRecord(raw, 'root');
  if (data.schema !== 2) {
    throw new Error(`atlas: unsupported schema ${String(data.schema)} (expected 2)`);
  }
  const tool = expectString(data.tool, 'tool');
  const version = expectString(data.version, 'version');

  const sourceRaw = expectRecord(data.source, 'source');
  const kind = expectString(sourceRaw.kind, 'source.kind');
  if (kind !== 'glb' && kind !== 'sprite-recipe') {
    throw new Error("atlas: source.kind must be 'glb' or 'sprite-recipe'");
  }
  const sourceVersion = sourceRaw.version;
  if (sourceVersion !== null && typeof sourceVersion !== 'string') {
    throw new Error('atlas: source.version must be a string or null');
  }
  const digestsRaw = expectRecord(sourceRaw.digests ?? {}, 'source.digests');
  const digests: Record<string, string | null> = {};
  for (const [key, value] of Object.entries(digestsRaw)) {
    if (value !== null && typeof value !== 'string') {
      throw new Error(`atlas: source.digests.${key} must be a string or null`);
    }
    digests[key] = value;
  }

  const atlasRaw = expectRecord(data.atlas, 'atlas');
  const atlasFile = expectString(atlasRaw.file, 'atlas.file');
  if (atlasFile.includes('/') || atlasFile.includes('\\') || atlasFile.includes('..')) {
    throw new Error('atlas: atlas.file must be a plain file name');
  }
  const atlasWidth = expectPositiveInt(atlasRaw.width, 'atlas.width');
  const atlasHeight = expectPositiveInt(atlasRaw.height, 'atlas.height');
  const atlasSha = expectString(atlasRaw.sha256, 'atlas.sha256');

  const parts = expectArray(data.parts, 'parts').map(parsePart);
  if (parts.length !== 1) {
    throw new Error(`atlas: this loader supports a single 'root' part (found ${parts.length})`);
  }
  const root = parts[0];
  if (!root || root.id !== 'root' || root.parent !== null || root.attach.mode !== 'origin') {
    throw new Error("atlas: single part must be 'root' with parent null and origin attach");
  }
  const t = root.transform;
  if (t.x !== 0 || t.y !== 0 || t.rotation !== 0 || t.scaleX !== 1 || t.scaleY !== 1) {
    throw new Error('atlas: root part transform must be identity');
  }
  const partsById = new Map<string, AtlasPart>([['root', root]]);
  const clips = parseClips(data.clips, partsById);

  const frames = expectArray(data.frames, 'frames').map((entry, index) =>
    parseFrame(entry, index, atlasWidth, atlasHeight),
  );
  const frameNames = new Set<string>();
  for (const frame of frames) {
    if (frameNames.has(frame.name)) throw new Error(`atlas: duplicate frame name '${frame.name}'`);
    frameNames.add(frame.name);
    if (frame.part !== 'root') {
      throw new Error(`atlas: frame '${frame.name}' references unknown part '${frame.part}'`);
    }
    const clip = clips[`${frame.part}/${frame.clip}`];
    if (!clip) {
      throw new Error(`atlas: frame '${frame.name}' references missing clip '${frame.part}/${frame.clip}'`);
    }
    if (frame.w !== root.canvas.width || frame.h !== root.canvas.height) {
      throw new Error(
        `atlas: frame '${frame.name}' size ${frame.w}x${frame.h} does not match root canvas ${root.canvas.width}x${root.canvas.height}`,
      );
    }
  }
  for (const clip of Object.values(clips)) {
    for (const frameName of clip.frames) {
      if (!frameNames.has(frameName)) {
        throw new Error(`atlas: clip '${clip.part}/${clip.name}' references missing frame '${frameName}'`);
      }
    }
  }

  const warnings = expectArray(data.warnings ?? [], 'warnings').map((entry, index) =>
    expectString(entry, `warnings[${index}]`),
  );

  return {
    schema: 2,
    tool,
    version,
    source: {
      kind,
      name: expectString(sourceRaw.name, 'source.name'),
      version: sourceVersion,
      digests,
      effectiveParams: expectRecord(sourceRaw.effectiveParams ?? {}, 'source.effectiveParams'),
    },
    atlas: { file: atlasFile, width: atlasWidth, height: atlasHeight, sha256: atlasSha },
    parts,
    clips,
    frames,
    warnings,
  };
}

/** Look up a clip for a part (`root/<name>`); returns null when absent. */
export function findClip(doc: AtlasDocument, part: string, name: string): AtlasClip | null {
  return doc.clips[`${part}/${name}`] ?? null;
}

/** Look up a frame by its atlas name; returns null when absent. */
export function findFrame(doc: AtlasDocument, name: string): AtlasFrame | null {
  return doc.frames.find((frame) => frame.name === name) ?? null;
}

/** Pivot ratio for a frame: anchor that places the pivot on the entity anchor. */
export function framePivot(frame: AtlasFrame): FramePivot {
  return { u: frame.pivotX / frame.w, v: frame.pivotY / frame.h };
}

/** Look up a named socket on a frame; returns null when absent. */
export function frameSocket(frame: AtlasFrame, name: string): AtlasSocket | null {
  return frame.sockets.find((socket) => socket.name === name) ?? null;
}
