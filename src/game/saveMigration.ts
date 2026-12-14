import {
  BONUS_TRACK_ORDER,
  LEGACY_TO_NEW_TRACK_MAP,
  STAGE_ORDER,
  getCampaignOrder,
  isBonusTrackId,
} from './tracks';
import { loadCareerStats, saveCareerStats, StorageLike } from './stats';
import { sanitizeCampaignMasteryMap } from './tacticalCampaign';
import { calculateInitialCampaignRankFromProgress, THE_RUN_INITIAL_RANK } from './theRunRanking';
import {
  AnyTrackId,
  BonusTrackId,
  CAMPAIGN_UNLOCK_STORAGE_KEY,
  CAREER_STATS_STORAGE_KEY,
  HIGH_SCORE_STORAGE_KEY,
  LEGACY_TRACK_RECORDS_STORAGE_KEY,
  SAVE_BACKUP_PRE_V3_STORAGE_KEY,
  SAVE_TACTICAL_V4_KEY,
  SAVE_THE_RUN_V5_KEY,
  SAVE_VERSION_STORAGE_KEY,
  STAGE_RECORDS_STORAGE_KEY,
  StageId,
  TAKEDOWN_UNLOCK_STORAGE_KEY,
  TIME_ATTACK_GHOSTS_STORAGE_KEY,
  UNLOCKS_STORAGE_KEY,
} from './types';

export const SAVE_SCHEMA_VERSION = 3;

export interface LegacyTrackArchive {
  schemaFromVersion: number;
  migratedAt: string;
  stageRecords: Record<string, number>;
  trackHighScores: Record<string, number>;
  timeAttackBestTimes: Record<string, number>;
  clearedLegacyStages: string[];
  clearedLegacyBonusTracks: string[];
}

export interface SaveMigrationResult {
  migrated: boolean;
  backedUp: boolean;
  fromVersion: number;
  toVersion: number;
  mappedCount: number;
  archivedLegacyCount: number;
  newCampaignUnlock: StageId;
  newTakedownUnlock: StageId;
}

const PRE_V3_LEGACY_CAMPAIGN_ORDER: readonly number[] = [
  1, 2, 3, 4, 5, 18, 6, 14, 19, 8, 7, 20, 11, 12, 13, 21, 9, 10, 22, 15, 16, 23, 24, 25, 17,
];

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
 * One-time safe migration from pre-4B-2 saves (v1/v2: 17 or 28 tracks) to v3 (30 definitive tracks):
 * 1. Backs up raw pre-v3 save keys verbatim under SAVE_BACKUP_PRE_V3_STORAGE_KEY (if not already backed up).
 * 2. Remaps track scores, Time Attack times, ghosts, and cleared track IDs strictly via LEGACY_TO_NEW_TRACK_MAP.
 * 3. Archives any unmapped legacy track records under LEGACY_TRACK_RECORDS_STORAGE_KEY without deleting data.
 * 4. Keeps all global progress (high score, cars, career stats, rank, mastery) 100% intact.
 * 5. Unlocks all campaign tracks sequentially up to the position of the most advanced cleared/unlocked track.
 * 6. Writes SAVE_VERSION_STORAGE_KEY = '3' so migration executes strictly once.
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
      newCampaignUnlock: 1,
      newTakedownUnlock: 1,
    };
  }

  const currentVersionRaw = store.getItem(SAVE_VERSION_STORAGE_KEY);
  const currentVersion = currentVersionRaw ? parseInt(currentVersionRaw, 10) : 0;
  if (Number.isFinite(currentVersion) && currentVersion >= SAVE_SCHEMA_VERSION) {
    const existingCampaign = Math.max(
      1,
      Math.min(STAGE_ORDER.length, parseInt(store.getItem(CAMPAIGN_UNLOCK_STORAGE_KEY) ?? '1', 10) || 1)
    ) as StageId;
    const existingTakedown = Math.max(
      1,
      Math.min(STAGE_ORDER.length, parseInt(store.getItem(TAKEDOWN_UNLOCK_STORAGE_KEY) ?? '1', 10) || 1)
    ) as StageId;
    return {
      migrated: false,
      backedUp: false,
      fromVersion: currentVersion,
      toVersion: SAVE_SCHEMA_VERSION,
      mappedCount: 0,
      archivedLegacyCount: 0,
      newCampaignUnlock: existingCampaign,
      newTakedownUnlock: existingTakedown,
    };
  }

  // Gather raw pre-v3 values
  const rawHighScore = store.getItem(HIGH_SCORE_STORAGE_KEY);
  const rawStageRecords = store.getItem(STAGE_RECORDS_STORAGE_KEY);
  const rawCampaignUnlock = store.getItem(CAMPAIGN_UNLOCK_STORAGE_KEY);
  const rawTakedownUnlock = store.getItem(TAKEDOWN_UNLOCK_STORAGE_KEY);
  const rawCareerStats = store.getItem(CAREER_STATS_STORAGE_KEY);
  const rawUnlocks = store.getItem(UNLOCKS_STORAGE_KEY);
  const rawGhosts = store.getItem(TIME_ATTACK_GHOSTS_STORAGE_KEY);

  const hasAnyExistingSave = Boolean(
    rawHighScore ||
      rawStageRecords ||
      rawCampaignUnlock ||
      rawTakedownUnlock ||
      rawCareerStats ||
      rawUnlocks ||
      rawGhosts
  );

  // If brand-new player with empty storage, just stamp v3 cleanly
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
      newCampaignUnlock: 1,
      newTakedownUnlock: 1,
    };
  }

  // 1. Backup full pre-v3 save verbatim before touching any key
  let backedUp = false;
  if (!store.getItem(SAVE_BACKUP_PRE_V3_STORAGE_KEY)) {
    const backupPayload = {
      schemaFromVersion: currentVersion || 2,
      backedUpAt: new Date().toISOString(),
      keys: {
        [HIGH_SCORE_STORAGE_KEY]: rawHighScore,
        [STAGE_RECORDS_STORAGE_KEY]: rawStageRecords,
        [CAMPAIGN_UNLOCK_STORAGE_KEY]: rawCampaignUnlock,
        [TAKEDOWN_UNLOCK_STORAGE_KEY]: rawTakedownUnlock,
        [CAREER_STATS_STORAGE_KEY]: rawCareerStats,
        [UNLOCKS_STORAGE_KEY]: rawUnlocks,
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
    stageRecords: {},
    trackHighScores: {},
    timeAttackBestTimes: {},
    clearedLegacyStages: [],
    clearedLegacyBonusTracks: [],
  };

  let mappedCount = 0;
  let archivedLegacyCount = 0;
  let maxClearedNewStagePos = 0;

  // 2. Migrate apex_96_stage_records
  const parsedStageRecords = safeParseJson<Record<string, unknown>>(rawStageRecords);
  if (parsedStageRecords && typeof parsedStageRecords === 'object') {
    const nextRecords: Record<string, number> = {};
    for (const sid of STAGE_ORDER) {
      nextRecords[String(sid)] = 0;
    }
    for (const [oldKey, rawVal] of Object.entries(parsedStageRecords)) {
      const score = Number(rawVal);
      if (!Number.isFinite(score) || score <= 0) continue;
      const floored = Math.floor(score);
      const mapped = mapLegacyKey(oldKey);
      if (mapped !== null && !isBonusTrackId(mapped)) {
        nextRecords[String(mapped)] = Math.max(nextRecords[String(mapped)] ?? 0, floored);
        mappedCount += 1;
      } else {
        legacyArchive.stageRecords[oldKey] = floored;
        archivedLegacyCount += 1;
      }
    }
    try {
      store.setItem(STAGE_RECORDS_STORAGE_KEY, JSON.stringify(nextRecords));
    } catch {
      // Ignore quota errors
    }
  }

  // 3. Migrate apex96_stats (trackHighScores & timeAttackBestTimes ONLY — global metrics untouched!)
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

  // 4. Migrate apex96_unlocks (unlockedCars & global achievements 100% intact; remap cleared/unlocked tracks)
  const parsedUnlocks = safeParseJson<Record<string, unknown>>(rawUnlocks);
  if (parsedUnlocks && typeof parsedUnlocks === 'object') {
    const nextClearedStages = new Set<StageId>();
    const nextClearedBonus = new Set<BonusTrackId>();
    const nextUnlockedBonus = new Set<BonusTrackId>();

    if (Array.isArray(parsedUnlocks.clearedStages)) {
      for (const item of parsedUnlocks.clearedStages) {
        const oldKey = String(item);
        const mapped = mapLegacyKey(oldKey);
        if (mapped !== null && !isBonusTrackId(mapped)) {
          nextClearedStages.add(mapped);
          if (mapped > maxClearedNewStagePos) maxClearedNewStagePos = mapped;
          mappedCount += 1;
        } else {
          legacyArchive.clearedLegacyStages.push(oldKey);
          archivedLegacyCount += 1;
        }
      }
    }

    if (Array.isArray(parsedUnlocks.clearedBonusTracks)) {
      for (const item of parsedUnlocks.clearedBonusTracks) {
        const oldKey = String(item);
        const mapped = mapLegacyKey(oldKey);
        if (mapped !== null && isBonusTrackId(mapped)) {
          nextClearedBonus.add(mapped);
          nextUnlockedBonus.add(mapped);
          mappedCount += 1;
        } else {
          legacyArchive.clearedLegacyBonusTracks.push(oldKey);
          archivedLegacyCount += 1;
        }
      }
    }

    if (Array.isArray(parsedUnlocks.unlockedBonusTracks)) {
      for (const item of parsedUnlocks.unlockedBonusTracks) {
        const oldKey = String(item);
        const mapped = mapLegacyKey(oldKey);
        if (mapped !== null && isBonusTrackId(mapped)) {
          nextUnlockedBonus.add(mapped);
        }
      }
    }

    const updatedUnlocks = {
      ...parsedUnlocks,
      clearedStages: Array.from(nextClearedStages).sort((a, b) => a - b),
      clearedBonusTracks: BONUS_TRACK_ORDER.filter((b) => nextClearedBonus.has(b)),
      unlockedBonusTracks: BONUS_TRACK_ORDER.filter((b) => nextUnlockedBonus.has(b)),
    };
    try {
      store.setItem(UNLOCKS_STORAGE_KEY, JSON.stringify(updatedUnlocks));
    } catch {
      // Ignore quota errors
    }
  }

  // 5. Migrate apex96_ta_ghosts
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

  // 6. Compute migrated unlock ranks: unlock all tracks up to the position of the most advanced cleared/unlocked track
  const computeNextUnlock = (rawRank: string | null, clearedPeak: number): StageId => {
    const parsed = rawRank ? parseInt(rawRank, 10) : 1;
    const validOldRank = Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
    let peakPos = clearedPeak > 0 ? Math.min(STAGE_ORDER.length, clearedPeak + 1) : 1;

    // Also preserve progress for saves where campaign rank was tracked without clearedStages
    if (validOldRank >= 17 && !store.getItem('apex96_campaign_unlock_v2')) {
      peakPos = STAGE_ORDER.length;
    } else if (validOldRank >= 25) {
      peakPos = STAGE_ORDER.length;
    } else if (validOldRank > 1) {
      const legacyOrderedIds = PRE_V3_LEGACY_CAMPAIGN_ORDER.slice(0, Math.min(validOldRank, 25));
      for (const oldId of legacyOrderedIds) {
        const mapped = mapLegacyKey(String(oldId));
        if (mapped !== null && !isBonusTrackId(mapped)) {
          peakPos = Math.max(peakPos, mapped);
        }
      }
    }
    return Math.max(1, Math.min(STAGE_ORDER.length, peakPos)) as StageId;
  };

  const newCampaignUnlock = computeNextUnlock(rawCampaignUnlock, maxClearedNewStagePos);
  const newTakedownUnlock = computeNextUnlock(rawTakedownUnlock, 0);

  try {
    store.setItem(CAMPAIGN_UNLOCK_STORAGE_KEY, String(newCampaignUnlock));
    store.setItem(TAKEDOWN_UNLOCK_STORAGE_KEY, String(newTakedownUnlock));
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
    newCampaignUnlock,
    newTakedownUnlock,
  };
}

/**
 * One-time safe upgrade for Passo 4C Parte B (Tactical Campaign):
 * Preserves existing Campaign clears (from unlocks.clearedStages or unlockedCampaignStage rank)
 * as `won: true` inside `careerStats.campaignMastery` without touching scores, cars, or records.
 */
export function runSaveMigrationV4(storage?: StorageLike | null): {
  migrated: boolean;
  preservedWonStages: number;
} {
  const store = resolveStorage(storage);
  if (!store) return { migrated: false, preservedWonStages: 0 };

  if (store.getItem(SAVE_TACTICAL_V4_KEY) === '1') {
    return { migrated: false, preservedWonStages: 0 };
  }

  const parsedUnlocks = safeParseJson<{ clearedStages?: unknown }>(
    store.getItem(UNLOCKS_STORAGE_KEY)
  );
  const rawCampaignRank = parseInt(store.getItem(CAMPAIGN_UNLOCK_STORAGE_KEY) ?? '1', 10) || 1;
  const clearedSet = new Set<StageId>();

  if (parsedUnlocks && Array.isArray(parsedUnlocks.clearedStages)) {
    for (const item of parsedUnlocks.clearedStages) {
      const sid = Number(item);
      if (Number.isInteger(sid) && sid >= 1 && sid <= STAGE_ORDER.length) {
        clearedSet.add(sid as StageId);
      }
    }
  }

  for (const sid of STAGE_ORDER) {
    if (getCampaignOrder(sid) < rawCampaignRank) {
      clearedSet.add(sid);
    }
  }

  if (clearedSet.size > 0) {
    const stats = loadCareerStats(store);
    const mastery = sanitizeCampaignMasteryMap(stats.campaignMastery);
    for (const sid of clearedSet) {
      const existing = mastery[sid] ?? { won: false, completedGoalIds: [] };
      mastery[sid] = {
        ...existing,
        won: true,
      };
    }
    saveCareerStats({ ...stats, campaignMastery: mastery }, store);
  }

  try {
    store.setItem(SAVE_TACTICAL_V4_KEY, '1');
  } catch {
    // Ignore storage quota errors
  }

  return {
    migrated: clearedSet.size > 0,
    preservedWonStages: clearedSet.size,
  };
}

/**
 * One-time safe upgrade for Passo 5C ("The Run" Campaign Ranking #100 -> #1):
 * Automatically calculates the player's initial `campaignRank` from already-won Campaign tracks
 * (campaignMastery, unlocks.clearedStages, unlockedCampaignStage) without altering scores, cars,
 * records, mastery, or economy balances.
 */
export function runSaveMigrationV5TheRun(storage?: StorageLike | null): {
  migrated: boolean;
  campaignRank: number;
} {
  const store = resolveStorage(storage);
  if (!store) return { migrated: false, campaignRank: THE_RUN_INITIAL_RANK };

  const currentStats = loadCareerStats(store);
  if (store.getItem(SAVE_THE_RUN_V5_KEY) === '1') {
    return { migrated: false, campaignRank: currentStats.campaignRank };
  }

  const parsedUnlocks = safeParseJson<{ clearedStages?: unknown }>(
    store.getItem(UNLOCKS_STORAGE_KEY)
  );
  const clearedStages: number[] = Array.isArray(parsedUnlocks?.clearedStages)
    ? parsedUnlocks.clearedStages
        .map((v) => Number(v))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= STAGE_ORDER.length)
    : [];
  const rawCampaignUnlock = parseInt(store.getItem(CAMPAIGN_UNLOCK_STORAGE_KEY) ?? '1', 10) || 1;

  const computedRank = calculateInitialCampaignRankFromProgress({
    campaignMastery: currentStats.campaignMastery,
    clearedStages,
    unlockedCampaignStage: rawCampaignUnlock,
    existingRank: currentStats.campaignRank,
  });

  const hasExistingSave = Boolean(
    store.getItem(CAREER_STATS_STORAGE_KEY) ||
      store.getItem(UNLOCKS_STORAGE_KEY) ||
      store.getItem(CAMPAIGN_UNLOCK_STORAGE_KEY) ||
      store.getItem(HIGH_SCORE_STORAGE_KEY)
  );

  if (hasExistingSave) {
    saveCareerStats(
      {
        ...currentStats,
        campaignRank: computedRank,
      },
      store
    );
  }

  try {
    store.setItem(SAVE_THE_RUN_V5_KEY, '1');
  } catch {
    // Ignore storage quota errors
  }

  return {
    migrated: hasExistingSave,
    campaignRank: computedRank,
  };
}


