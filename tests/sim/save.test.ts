import { describe, expect, it } from 'vitest';
import {
  SAVE_BACKUP_KEY,
  SAVE_KEY,
  SAVE_SCHEMA_VERSION,
  clearSave,
  createDefaultSave,
  isNewerSchemaPayload,
  loadSave,
  normalizeSave,
  parseSave,
  writeSave,
} from '../../src/core/save';

interface StorageWrite {
  type: 'set' | 'remove' | 'clear';
  key?: string;
  value?: string;
}

/**
 * Pure in-memory Storage fake for deterministic save tests.
 * Never touches real localStorage.
 */
class FakeStorage implements Storage {
  private readonly store = new Map<string, string>();
  readonly writes: StorageWrite[] = [];

  get length(): number {
    return this.store.size;
  }

  clear(): void {
    this.writes.push({ type: 'clear' });
    this.store.clear();
  }

  getItem(key: string): string | null {
    const value = this.store.get(key);
    return value === undefined ? null : value;
  }

  key(index: number): string | null {
    const keys = Array.from(this.store.keys());
    return keys[index] ?? null;
  }

  removeItem(key: string): void {
    this.writes.push({ type: 'remove', key });
    this.store.delete(key);
  }

  setItem(key: string, value: string): void {
    this.writes.push({ type: 'set', key, value });
    this.store.set(key, value);
  }

  /** Seed raw values without recording a write. */
  seed(key: string, value: string): void {
    this.store.set(key, value);
  }
}

function sampleSave(tag: string): ReturnType<typeof createDefaultSave> {
  const data = createDefaultSave();
  data.profile.display_tag = tag;
  data.profile.screen_shake = 0.5;
  data.profile.flash_reduction = true;
  data.progress.stages_cleared = [1, 2];
  data.progress.unlocked_cassettes = ['tape_a'];
  data.progress.unlocked_relics = ['relic_x'];
  data.records.stage_01 = {
    best_downtime_eur: 4900,
    best_time_ms: 61234,
    civilians_rescued: 3,
    rank: 'S',
  };
  data.polaroids = [
    {
      id: 'p1',
      stage_id: 'stage_01',
      image_path: 'shots/p1.png',
      caption: 'punch!',
    },
  ];
  return data;
}

describe('save — newer schema payload detection', () => {
  it('isNewerSchemaPayload is true only for finite numeric versions greater than current', () => {
    expect(
      isNewerSchemaPayload(
        JSON.stringify({ schema_version: SAVE_SCHEMA_VERSION + 1 }),
      ),
    ).toBe(true);
    expect(
      isNewerSchemaPayload(
        JSON.stringify({ schema_version: SAVE_SCHEMA_VERSION + 5, extra: 1 }),
      ),
    ).toBe(true);

    expect(
      isNewerSchemaPayload(
        JSON.stringify({ schema_version: SAVE_SCHEMA_VERSION }),
      ),
    ).toBe(false);
    expect(
      isNewerSchemaPayload(
        JSON.stringify({ schema_version: SAVE_SCHEMA_VERSION - 1 }),
      ),
    ).toBe(false);
    expect(
      isNewerSchemaPayload(
        JSON.stringify({ schema_version: String(SAVE_SCHEMA_VERSION + 1) }),
      ),
    ).toBe(false);
    expect(isNewerSchemaPayload('{not json')).toBe(false);
    expect(isNewerSchemaPayload('null')).toBe(false);
    expect(isNewerSchemaPayload('[]')).toBe(false);
    expect(isNewerSchemaPayload('42')).toBe(false);
    expect(isNewerSchemaPayload(JSON.stringify({ schema_version: null }))).toBe(
      false,
    );
    expect(isNewerSchemaPayload(null)).toBe(false);
  });
});

describe('save — newer primary schema protection', () => {
  it('loadSave returns default and leaves newer primary + valid older backup byte-identical', () => {
    const newerRaw = JSON.stringify({
      schema_version: SAVE_SCHEMA_VERSION + 1,
      profile: { display_tag: 'FUTURE' },
      future_payload: { nested: [1, 2, 3] },
    });
    const backupRaw = JSON.stringify(sampleSave('OLDER_BACKUP'));
    const storage = new FakeStorage();
    storage.seed(SAVE_KEY, newerRaw);
    storage.seed(SAVE_BACKUP_KEY, backupRaw);

    const loaded = loadSave(storage);

    expect(loaded).toEqual(createDefaultSave());
    expect(loaded.profile.display_tag).toBe('UNPLUGGED');
    expect(loaded.profile.display_tag).not.toBe('OLDER_BACKUP');
    expect(loaded.profile.display_tag).not.toBe('FUTURE');
    expect(storage.getItem(SAVE_KEY)).toBe(newerRaw);
    expect(storage.getItem(SAVE_BACKUP_KEY)).toBe(backupRaw);
    expect(storage.writes).toHaveLength(0);
  });

  it('writeSave refuses to overwrite a newer-schema primary and touches nothing', () => {
    const newerRaw = JSON.stringify({
      schema_version: SAVE_SCHEMA_VERSION + 2,
      profile: { display_tag: 'FUTURE' },
    });
    const backupRaw = JSON.stringify(sampleSave('OLDER_BACKUP'));
    const storage = new FakeStorage();
    storage.seed(SAVE_KEY, newerRaw);
    storage.seed(SAVE_BACKUP_KEY, backupRaw);

    const result = writeSave(sampleSave('ATTEMPT'), storage);

    expect(result).toBe(false);
    expect(storage.getItem(SAVE_KEY)).toBe(newerRaw);
    expect(storage.getItem(SAVE_BACKUP_KEY)).toBe(backupRaw);
    expect(storage.writes).toHaveLength(0);
  });
});

describe('save — backup recovery', () => {
  it('recovers a valid backup when primary is corrupt and restores primary', () => {
    const recovered = sampleSave('RECOVERED');
    const expected = normalizeSave(recovered);
    expect(expected).not.toBeNull();
    const backupRaw = JSON.stringify(recovered);
    const corruptPrimary = '{"schema_version":1,"profile":';
    const storage = new FakeStorage();
    storage.seed(SAVE_KEY, corruptPrimary);
    storage.seed(SAVE_BACKUP_KEY, backupRaw);

    const loaded = loadSave(storage);

    expect(loaded).toEqual(expected);
    expect(loaded.profile.display_tag).toBe('RECOVERED');
    const restoredRaw = storage.getItem(SAVE_KEY);
    expect(restoredRaw).not.toBeNull();
    expect(restoredRaw).not.toBe(corruptPrimary);
    expect(parseSave(restoredRaw)).toEqual(expected);
    expect(storage.getItem(SAVE_BACKUP_KEY)).toBe(backupRaw);
    expect(storage.writes).toEqual([
      { type: 'set', key: SAVE_KEY, value: JSON.stringify(expected) },
    ]);
  });
});

describe('save — round-trip and backup promotion', () => {
  it('writes and loads a current-schema save round-trip', () => {
    const storage = new FakeStorage();
    const first = sampleSave('ROUNDTRIP');
    const expected = normalizeSave(first);
    expect(expected).not.toBeNull();

    expect(writeSave(first, storage)).toBe(true);
    const primaryRaw = storage.getItem(SAVE_KEY);
    expect(primaryRaw).toBe(JSON.stringify(expected));
    expect(storage.getItem(SAVE_BACKUP_KEY)).toBeNull();

    const loaded = loadSave(storage);
    expect(loaded).toEqual(expected);
    expect(loaded.progress.stages_cleared).toEqual([1, 2]);
    expect(loaded.records.stage_01?.rank).toBe('S');
    expect(loaded.polaroids).toHaveLength(1);
    // Successful load mirrors the validated primary into the shadow backup.
    expect(storage.getItem(SAVE_BACKUP_KEY)).toBe(primaryRaw);
  });

  it('promotes the previous primary to backup on the second write', () => {
    const storage = new FakeStorage();
    const first = sampleSave('FIRST');
    const second = sampleSave('SECOND');
    second.progress.stages_cleared.push(3);
    const firstExpected = normalizeSave(first);
    const secondExpected = normalizeSave(second);
    expect(firstExpected).not.toBeNull();
    expect(secondExpected).not.toBeNull();

    expect(writeSave(first, storage)).toBe(true);
    const firstRaw = JSON.stringify(firstExpected);
    expect(storage.getItem(SAVE_KEY)).toBe(firstRaw);
    expect(storage.getItem(SAVE_BACKUP_KEY)).toBeNull();

    expect(writeSave(second, storage)).toBe(true);
    const secondRaw = JSON.stringify(secondExpected);
    expect(storage.getItem(SAVE_BACKUP_KEY)).toBe(firstRaw);
    expect(storage.getItem(SAVE_KEY)).toBe(secondRaw);

    const loaded = loadSave(storage);
    expect(loaded).toEqual(secondExpected);
    // Loading the valid second save refreshes the shadow backup to current.
    expect(storage.getItem(SAVE_BACKUP_KEY)).toBe(secondRaw);
  });
});

describe('save — headless / unavailable storage safety', () => {
  it('loadSave(null) returns a fresh default save without throwing', () => {
    expect(() => loadSave(null)).not.toThrow();
    const a = loadSave(null);
    const b = loadSave(null);
    expect(a).toEqual(createDefaultSave());
    expect(b).toEqual(createDefaultSave());
    expect(a).not.toBe(b);
    expect(writeSave(createDefaultSave(), null)).toBe(false);
    expect(clearSave(null)).toBe(false);
  });
});
