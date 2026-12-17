import { LEGACY_TO_NEW_TRACK_MAP } from './tracks';
import { StorageLike } from './stats';
import {
  AnyTrackId,
  CAREER_STATS_STORAGE_KEY,
  HIGH_SCORE_STORAGE_KEY,
  LEGACY_TRACK_RECORDS_STORAGE_KEY,
  SAVE_BACKUP_PRE_V3_STORAGE_KEY,
  SAVE_VERSION_STORAGE_KEY,
  TIME_ATTACK_GHOSTS_STORAGE_KEY,
} from './types';

export const SAVE_SCHEMA_VERSION = 3;

export interface LegacyTrackArchive {
  schemaFromVersion: number;
  migratedAt: string;
  trackHighScores: Record<string, number>;
  timeAttackBestTimes: Record<string, number>;
}

export interface SaveMigrationResult {
  migrated: boolean;
  backedUp: boolean;
  fromVersion: number;
  toVersion: number;
  mappedCount: number;
  archivedLegacyCount: number;
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

function safeParseJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function mapLegacyKey(key: string): AnyTrackId | null {
  const entry = LEGACY_TO_NEW_TRACK_MAP[key];
  return entry ? entry.engineId : null;
}

/**
 * One-time safe migration from pre-v3 saves to v3:
 * 1. Backs up raw pre-v3 save keys verbatim under SAVE_BACKUP_PRE_V3_STORAGE_KEY.
 * 2. Remaps track scores, Time Attack times, and ghosts via LEGACY_TO_NEW_TRACK_MAP.
 * 3. Archives any unmapped legacy track records under LEGACY_TRACK_RECORDS_STORAGE_KEY without deleting data.
 * 4. Writes SAVE_VERSION_STORAGE_KEY = '3' so migration executes strictly once.
 */
export function runSaveMigrationV3(storage?: StorageLike | null): SaveMigrationResult {
  const store = resolveStorage(storage);
  if (!store) {
    return {
      migrated: false,
      backedUp: false,
      fromVersion: SAVE_SCHEMA_VERSION,
      toVersion: SAVE_SCHEMA_VERSION,
      mappedCount: 0,
      archivedLegacyCount: 0,
    };
  }

  const currentVersionRaw = store.getItem(SAVE_VERSION_STORAGE_KEY);
  const currentVersion = currentVersionRaw ? parseInt(currentVersionRaw, 10) : 0;
  if (Number.isFinite(currentVersion) && currentVersion >= SAVE_SCHEMA_VERSION) {
    return {
      migrated: false,
      backedUp: false,
      fromVersion: currentVersion,
      toVersion: SAVE_SCHEMA_VERSION,
      mappedCount: 0,
      archivedLegacyCount: 0,
    };
  }

  const rawHighScore = store.getItem(HIGH_SCORE_STORAGE_KEY);
  const rawCareerStats = store.getItem(CAREER_STATS_STORAGE_KEY);
  const rawGhosts = store.getItem(TIME_ATTACK_GHOSTS_STORAGE_KEY);

  const hasAnyExistingSave = Boolean(rawHighScore || rawCareerStats || rawGhosts);

  if (!hasAnyExistingSave) {
    try {
      store.setItem(SAVE_VERSION_STORAGE_KEY, String(SAVE_SCHEMA_VERSION));
    } catch {
      // Ignore quota errors
    }
    return {
      migrated: false,
      backedUp: false,
      fromVersion: 0,
      toVersion: SAVE_SCHEMA_VERSION,
      mappedCount: 0,
      archivedLegacyCount: 0,
    };
  }

  let backedUp = false;
  if (!store.getItem(SAVE_BACKUP_PRE_V3_STORAGE_KEY)) {
    const backupPayload = {
      schemaFromVersion: currentVersion || 2,
      backedUpAt: new Date().toISOString(),
      keys: {
        [HIGH_SCORE_STORAGE_KEY]: rawHighScore,
        [CAREER_STATS_STORAGE_KEY]: rawCareerStats,
        [TIME_ATTACK_GHOSTS_STORAGE_KEY]: rawGhosts,
      },
    };
    try {
      store.setItem(SAVE_BACKUP_PRE_V3_STORAGE_KEY, JSON.stringify(backupPayload));
      backedUp = true;
    } catch {
      // Ignore quota errors
    }
  }

  const legacyArchive: LegacyTrackArchive = {
    schemaFromVersion: currentVersion || 2,
    migratedAt: new Date().toISOString(),
    trackHighScores: {},
    timeAttackBestTimes: {},
  };

  let mappedCount = 0;
  let archivedLegacyCount = 0;

  // Migrate apex96_stats (trackHighScores & timeAttackBestTimes)
  const parsedStats = safeParseJson<Record<string, unknown>>(rawCareerStats);
  if (parsedStats && typeof parsedStats === 'object') {
    const oldTrackScores = parsedStats.trackHighScores as Record<string, unknown> | undefined;
    const nextTrackScores: Record<string, number> = {};
    if (oldTrackScores && typeof oldTrackScores === 'object') {
      for (const [oldKey, rawVal] of Object.entries(oldTrackScores)) {
        const score = Number(rawVal);
        if (!Number.isFinite(score) || score <= 0) continue;
        const floored = Math.floor(score);
        const mapped = mapLegacyKey(oldKey);
        if (mapped !== null) {
          const targetKey = String(mapped);
          nextTrackScores[targetKey] = Math.max(nextTrackScores[targetKey] ?? 0, floored);
          mappedCount += 1;
        } else {
          legacyArchive.trackHighScores[oldKey] = floored;
          archivedLegacyCount += 1;
        }
      }
    }

    const oldTaTimes = parsedStats.timeAttackBestTimes as Record<string, unknown> | undefined;
    const nextTaTimes: Record<string, number> = {};
    if (oldTaTimes && typeof oldTaTimes === 'object') {
      for (const [oldKey, rawVal] of Object.entries(oldTaTimes)) {
        const sec = Number(rawVal);
        if (!Number.isFinite(sec) || sec <= 0) continue;
        const rounded = Math.round(sec * 100) / 100;
        const mapped = mapLegacyKey(oldKey);
        if (mapped !== null) {
          const targetKey = String(mapped);
          nextTaTimes[targetKey] =
            nextTaTimes[targetKey] !== undefined
              ? Math.min(nextTaTimes[targetKey], rounded)
              : rounded;
          mappedCount += 1;
        } else {
          legacyArchive.timeAttackBestTimes[oldKey] = rounded;
          archivedLegacyCount += 1;
        }
      }
    }

    const updatedStats = {
      ...parsedStats,
      trackHighScores: nextTrackScores,
      timeAttackBestTimes: nextTaTimes,
    };
    try {
      store.setItem(CAREER_STATS_STORAGE_KEY, JSON.stringify(updatedStats));
    } catch {
      // Ignore quota errors
    }
  }

  // Migrate apex96_ta_ghosts
  const parsedGhosts = safeParseJson<Record<string, { bestTimeSec?: number; trackId?: AnyTrackId }>>(
    rawGhosts
  );
  if (parsedGhosts && typeof parsedGhosts === 'object') {
    const nextGhosts: Record<string, unknown> = {};
    for (const [oldKey, ghost] of Object.entries(parsedGhosts)) {
      if (!ghost || typeof ghost !== 'object') continue;
      const mapped = mapLegacyKey(oldKey);
      if (mapped !== null) {
        const targetKey = String(mapped);
        const prev = nextGhosts[targetKey] as { bestTimeSec?: number } | undefined;
        if (!prev || (ghost.bestTimeSec ?? Infinity) < (prev.bestTimeSec ?? Infinity)) {
          nextGhosts[targetKey] = { ...ghost, trackId: mapped };
        }
      }
    }
    try {
      store.setItem(TIME_ATTACK_GHOSTS_STORAGE_KEY, JSON.stringify(nextGhosts));
    } catch {
      // Ignore quota errors
    }
  }

  try {
    if (archivedLegacyCount > 0) {
      store.setItem(LEGACY_TRACK_RECORDS_STORAGE_KEY, JSON.stringify(legacyArchive));
    }
    store.setItem(SAVE_VERSION_STORAGE_KEY, String(SAVE_SCHEMA_VERSION));
  } catch {
    // Ignore quota errors
  }

  return {
    migrated: true,
    backedUp,
    fromVersion: currentVersion || 2,
    toVersion: SAVE_SCHEMA_VERSION,
    mappedCount,
    archivedLegacyCount,
  };
}
