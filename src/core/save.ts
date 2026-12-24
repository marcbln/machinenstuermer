/**
 * Versioned localStorage save with shadow backup (bible §11 / tech.md §6).
 *
 * Reserved for later phases (meta unlocks, records, polaroids). Phase 0 has no
 * gameplay dependency on this module. Every storage access is wrapped in
 * try/catch so private-browsing modes, full quotas, or a headless environment
 * degrade to an in-memory default instead of throwing.
 */

export const SAVE_KEY = 'machinenstuermer_save_v1';
export const SAVE_BACKUP_KEY = `${SAVE_KEY}_bak`;
export const SAVE_SCHEMA_VERSION = 1;

export type SaveRank = 'S' | 'A' | 'B' | 'C';

export interface SaveProfile {
  display_tag: string;
  crt_shader: 'off' | 'subtle';
  screen_shake: number;
  difficulty: 'standard' | 'contra' | 'assist';
  flash_reduction: boolean;
  aim_mode: '8way';
}

export interface SaveProgress {
  stages_cleared: number[];
  unlocked_cassettes: string[];
  unlocked_relics: string[];
}

export interface SaveStageRecord {
  best_downtime_eur: number;
  best_time_ms: number;
  civilians_rescued: number;
  rank: SaveRank;
}

export type SaveRecords = Record<string, SaveStageRecord>;

export interface SavePolaroid {
  id: string;
  stage_id: string;
  image_path: string;
  caption: string;
}

export interface SaveData {
  schema_version: number;
  profile: SaveProfile;
  progress: SaveProgress;
  records: SaveRecords;
  polaroids: SavePolaroid[];
}

/**
 * Migration hook: transforms a payload at `fromVersion` into the next schema
 * version's shape. Registered migrations run in ascending order until the
 * payload reaches `SAVE_SCHEMA_VERSION`.
 */
export type SaveMigration = (data: Record<string, unknown>) => Record<string, unknown>;

const migrations = new Map<number, SaveMigration>();

/** Register (or replace) a migration from `fromVersion` to `fromVersion + 1`. */
export function registerSaveMigration(fromVersion: number, migration: SaveMigration): void {
  migrations.set(fromVersion, migration);
}

/** Create a fresh default save payload for new players. */
export function createDefaultSave(): SaveData {
  return {
    schema_version: SAVE_SCHEMA_VERSION,
    profile: {
      display_tag: 'UNPLUGGED',
      crt_shader: 'subtle',
      screen_shake: 0.85,
      difficulty: 'standard',
      flash_reduction: false,
      aim_mode: '8way',
    },
    progress: {
      stages_cleared: [],
      unlocked_cassettes: [],
      unlocked_relics: [],
    },
    records: {},
    polaroids: [],
  };
}

/** Clone a save payload so callers cannot mutate a shared default by accident. */
export function cloneSave(data: SaveData): SaveData {
  return {
    schema_version: data.schema_version,
    profile: { ...data.profile },
    progress: {
      stages_cleared: [...data.progress.stages_cleared],
      unlocked_cassettes: [...data.progress.unlocked_cassettes],
      unlocked_relics: [...data.progress.unlocked_relics],
    },
    records: Object.fromEntries(
      Object.entries(data.records).map(([id, record]) => [id, { ...record }]),
    ),
    polaroids: data.polaroids.map((polaroid) => ({ ...polaroid })),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function stringValue(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const item of value) {
    if (typeof item === 'string') result.push(item);
  }
  return result;
}

function numberArray(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  const result: number[] = [];
  for (const item of value) {
    if (typeof item === 'number' && Number.isFinite(item)) result.push(item);
  }
  return result;
}

function normalizeRank(value: unknown): SaveRank {
  return value === 'S' || value === 'A' || value === 'B' || value === 'C' ? value : 'C';
}

/**
 * Normalize and validate an arbitrary parsed value into a SaveData object.
 * Missing/invalid fields fall back to defaults; wrong top-level shapes are
 * rejected with `null`. Applies registered schema migrations first.
 */
export function normalizeSave(raw: unknown): SaveData | null {
  if (!isRecord(raw)) return null;

  let data: Record<string, unknown> = raw;
  const version = finiteNumber(data.schema_version, 0);
  if (version > SAVE_SCHEMA_VERSION) {
    // Do not downgrade/corrupt a save written by a newer build.
    return null;
  }
  if (version < SAVE_SCHEMA_VERSION) {
    if (version <= 0) return null;
    let current = Math.floor(version);
    while (current < SAVE_SCHEMA_VERSION) {
      const migrate = migrations.get(current);
      if (!migrate) return null;
      try {
        const next = migrate(data);
        if (!isRecord(next)) return null;
        data = next;
      } catch {
        return null;
      }
      current += 1;
    }
  }

  const defaults = createDefaultSave();

  const rawProfile = isRecord(data.profile) ? data.profile : {};
  const crt = rawProfile.crt_shader === 'off' ? 'off' : defaults.profile.crt_shader;
  const difficulty =
    rawProfile.difficulty === 'contra' || rawProfile.difficulty === 'assist'
      ? rawProfile.difficulty
      : defaults.profile.difficulty;
  const profile: SaveProfile = {
    display_tag: stringValue(rawProfile.display_tag, defaults.profile.display_tag).slice(0, 32),
    crt_shader: crt,
    screen_shake: Math.min(1, Math.max(0, finiteNumber(rawProfile.screen_shake, defaults.profile.screen_shake))),
    difficulty,
    flash_reduction: rawProfile.flash_reduction === true,
    aim_mode: '8way',
  };

  const rawProgress = isRecord(data.progress) ? data.progress : {};
  const progress: SaveProgress = {
    stages_cleared: numberArray(rawProgress.stages_cleared).map((n) => Math.floor(n)),
    unlocked_cassettes: stringArray(rawProgress.unlocked_cassettes),
    unlocked_relics: stringArray(rawProgress.unlocked_relics),
  };

  const records: SaveRecords = {};
  if (isRecord(data.records)) {
    for (const [stageId, value] of Object.entries(data.records)) {
      if (!isRecord(value)) continue;
      if (records[stageId] !== undefined) continue;
      records[stageId] = {
        best_downtime_eur: Math.max(0, finiteNumber(value.best_downtime_eur, 0)),
        best_time_ms: Math.max(0, finiteNumber(value.best_time_ms, 0)),
        civilians_rescued: Math.max(0, Math.floor(finiteNumber(value.civilians_rescued, 0))),
        rank: normalizeRank(value.rank),
      };
    }
  }

  const polaroids: SavePolaroid[] = [];
  if (Array.isArray(data.polaroids)) {
    for (const item of data.polaroids) {
      if (!isRecord(item)) continue;
      const id = stringValue(item.id, '');
      if (!id) continue;
      polaroids.push({
        id,
        stage_id: stringValue(item.stage_id, ''),
        image_path: stringValue(item.image_path, ''),
        caption: stringValue(item.caption, '').slice(0, 120),
      });
    }
  }

  return {
    schema_version: SAVE_SCHEMA_VERSION,
    profile,
    progress,
    records,
    polaroids,
  };
}

/** Parse a JSON string into validated save data, or `null`. Never throws. */
export function parseSave(rawJson: string | null): SaveData | null {
  if (!rawJson) return null;
  try {
    return normalizeSave(JSON.parse(rawJson) as unknown);
  } catch {
    return null;
  }
}

/**
 * Detect a raw JSON payload written by a newer build (a valid object whose
 * `schema_version` is a finite number greater than SAVE_SCHEMA_VERSION).
 * Never throws. Used by `loadSave` so newer saves are left untouched instead
 * of being downgraded or clobbered by the `_bak` shadow backup.
 */
export function isNewerSchemaPayload(rawJson: string | null): boolean {
  if (!rawJson) return false;
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    if (!isRecord(parsed)) return false;
    const version = parsed.schema_version;
    return typeof version === 'number' && Number.isFinite(version) && version > SAVE_SCHEMA_VERSION;
  } catch {
    return false;
  }
}

/** Get localStorage if it is usable from this environment, else `null`. */
function getStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function readKey(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeKey(storage: Storage, key: string, value: string): boolean {
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/**
 * Load the save from localStorage (or an injected Storage for tests).
 *
 * 1. If the primary payload declares a newer `schema_version` than this build
 *    understands, return a fresh default save and leave BOTH keys untouched:
 *    no `_bak` fallback and no write to the primary key (never downgrade or
 *    clobber a newer build's save).
 * 2. Parse and validate the primary key. On success, mirror the validated
 *    payload into the `_bak` shadow key (backup is only ever overwritten after
 *    a valid parse) and return it.
 * 3. If the primary key is missing or corrupt (or needs an unavailable
 *    migration), try the `_bak` shadow backup.
 * 4. Otherwise return a fresh default save.
 *
 * Never throws; returns an in-memory default when storage is unavailable.
 */
export function loadSave(storageOverride?: Storage | null): SaveData {
  const storage = storageOverride === undefined ? getStorage() : storageOverride;
  if (!storage) return createDefaultSave();

  const primaryRaw = readKey(storage, SAVE_KEY);

  // A newer build owns this save: do not fall back to `_bak` or overwrite it.
  if (isNewerSchemaPayload(primaryRaw)) {
    return createDefaultSave();
  }

  const primary = parseSave(primaryRaw);
  if (primary) {
    if (primaryRaw !== null) {
      // Mirror the last known-good payload into the shadow backup.
      writeKey(storage, SAVE_BACKUP_KEY, primaryRaw);
    }
    return primary;
  }

  const backup = parseSave(readKey(storage, SAVE_BACKUP_KEY));
  if (backup) {
    // Restore the last-known-good payload to the primary key.
    writeKey(storage, SAVE_KEY, JSON.stringify(backup));
    return backup;
  }

  return createDefaultSave();
}

/**
 * Persist a save payload. The data is round-trip validated before writing;
 * any previously valid primary payload becomes the `_bak` shadow backup before
 * the new payload replaces it. Returns false without touching storage if the
 * existing primary belongs to a newer schema version (never downgrade a newer
 * build's save) or if the primary write fails.
 */
export function writeSave(data: SaveData, storageOverride?: Storage | null): boolean {
  const normalized = normalizeSave(data);
  if (!normalized) return false;

  let serialized: string;
  try {
    serialized = JSON.stringify(normalized);
  } catch {
    return false;
  }

  // Verify the serialized payload parses back cleanly before touching storage.
  const verified = parseSave(serialized);
  if (!verified) return false;

  const storage = storageOverride === undefined ? getStorage() : storageOverride;
  if (!storage) return false;

  // Never overwrite a save written by a newer build; it remains untouched.
  const previousRaw = readKey(storage, SAVE_KEY);
  if (previousRaw !== null) {
    if (isNewerSchemaPayload(previousRaw)) return false;
    // Only promote the existing primary to backup if it is itself valid.
    if (parseSave(previousRaw)) {
      writeKey(storage, SAVE_BACKUP_KEY, previousRaw);
    }
  }

  return writeKey(storage, SAVE_KEY, serialized);
}

/** Remove the primary save and its shadow backup. Returns true if both cleared. */
export function clearSave(storageOverride?: Storage | null): boolean {
  const storage = storageOverride === undefined ? getStorage() : storageOverride;
  if (!storage) return false;
  let ok = true;
  try {
    storage.removeItem(SAVE_KEY);
  } catch {
    ok = false;
  }
  try {
    storage.removeItem(SAVE_BACKUP_KEY);
  } catch {
    ok = false;
  }
  return ok;
}
