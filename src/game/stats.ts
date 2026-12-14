import { ALL_CARS, BONUS_TRACK_ORDER, LEGENDARY_CAR_IDS, STAGE_ORDER } from './stages';
import {
  CampaignTrackMastery,
  getTrackTacticalSpec,
  sanitizeCampaignMasteryMap,
} from './tacticalCampaign';
import {
  applyCampaignVictoryRank,
  calculateInitialCampaignRankFromProgress,
  clampCampaignRank,
  THE_RUN_INITIAL_RANK,
} from './theRunRanking';
import {
  AnyTrackId,
  CAREER_STATS_STORAGE_KEY,
  CarId,
  CarMasteryStats,
  HIGH_SCORE_STORAGE_KEY,
  StageId,
} from './types';

export interface CareerStats {
  highScore: number;
  maxSpeedKmh: number;
  totalDistanceKm: number;
  rivalsDefeated: number;
  nemesesDefeated: number;
  takedownsAndPileups: number;
  civilCrashes: number;
  nearMisses: number;
  timeAttackBestTimes: Partial<Record<AnyTrackId, number>>;
  trackHighScores: Partial<Record<AnyTrackId, number>>;
  police5StarEscapes: number;
  perfectStuntFlips: number;
  carMastery: Partial<Record<CarId, CarMasteryStats>>;
  legendaryCarsUnlocked: number;
  campaignMastery?: Partial<Record<StageId, CampaignTrackMastery>>;
  campaignRank: number;
}

export interface CareerStatsDelta {
  score?: number;
  speedKmh?: number;
  distanceKmDelta?: number;
  rivalsDefeatedDelta?: number;
  nemesesDefeatedDelta?: number;
  takedownsAndPileupsDelta?: number;
  civilCrashesDelta?: number;
  nearMissesDelta?: number;
  police5StarEscapesDelta?: number;
  perfectStuntFlipsDelta?: number;
  carId?: CarId;
  winsDelta?: number;
  stageCleared?: {
    stageId: StageId;
    timeSec: number;
  };
  campaignStageResult?: {
    stageId: StageId;
    won: boolean;
    completedGoalIds: string[];
    position?: number;
    timeSec?: number;
  };
  timeAttackCleared?: {
    trackId: AnyTrackId;
    timeSec: number;
  };
  trackScoreCleared?: {
    trackId: AnyTrackId;
    score: number;
  };
  legendaryCarsUnlocked?: number;
  campaignRank?: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const LEGENDARY_CAR_TOTAL = LEGENDARY_CAR_IDS.length;

const ALL_TRACK_IDS: readonly AnyTrackId[] = [...STAGE_ORDER, ...BONUS_TRACK_ORDER];
const VALID_CAR_IDS = new Set<string>(ALL_CARS.map((c) => c.id));

export function createEmptyCareerStats(): CareerStats {
  return {
    highScore: 0,
    maxSpeedKmh: 0,
    totalDistanceKm: 0,
    rivalsDefeated: 0,
    nemesesDefeated: 0,
    takedownsAndPileups: 0,
    civilCrashes: 0,
    nearMisses: 0,
    timeAttackBestTimes: {},
    trackHighScores: {},
    police5StarEscapes: 0,
    perfectStuntFlips: 0,
    carMastery: {},
    legendaryCarsUnlocked: 0,
    campaignMastery: {},
    campaignRank: THE_RUN_INITIAL_RANK,
  };
}

function getBrowserStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

function clampNonNegativeInt(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return 0;
  return Math.floor(v);
}

function clampNonNegativeFloat(v: unknown, decimals = 2): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return 0;
  const mult = Math.pow(10, decimals);
  return Math.round(v * mult) / mult;
}

export function sanitizeCareerStats(raw: Partial<CareerStats> | null | undefined): CareerStats {
  const base = createEmptyCareerStats();
  if (!raw || typeof raw !== 'object') return base;

  const cleanTimes: Partial<Record<AnyTrackId, number>> = {};
  if (raw.timeAttackBestTimes && typeof raw.timeAttackBestTimes === 'object') {
    const map = raw.timeAttackBestTimes as Record<string, unknown>;
    for (const tid of ALL_TRACK_IDS) {
      const val = map[String(tid)];
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        cleanTimes[tid] = Math.round(val * 100) / 100;
      }
    }
  }

  const cleanTrackScores: Partial<Record<AnyTrackId, number>> = {};
  if (raw.trackHighScores && typeof raw.trackHighScores === 'object') {
    const map = raw.trackHighScores as Record<string, unknown>;
    for (const tid of ALL_TRACK_IDS) {
      const val = map[String(tid)];
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        cleanTrackScores[tid] = Math.floor(val);
      }
    }
  }

  const cleanMastery: Partial<Record<CarId, CarMasteryStats>> = {};
  if (raw.carMastery && typeof raw.carMastery === 'object') {
    for (const [cid, entry] of Object.entries(raw.carMastery)) {
      if (!VALID_CAR_IDS.has(cid) || !entry || typeof entry !== 'object') continue;
      const m = entry as Partial<CarMasteryStats>;
      const distanceKm = clampNonNegativeFloat(m.distanceKm, 2);
      const wins = clampNonNegativeInt(m.wins);
      const takedowns = clampNonNegativeInt(m.takedowns);
      if (distanceKm > 0 || wins > 0 || takedowns > 0) {
        cleanMastery[cid as CarId] = { distanceKm, wins, takedowns };
      }
    }
  }

  const cleanCampaignMastery = sanitizeCampaignMasteryMap(raw.campaignMastery);
  const derivedCampaignRank = calculateInitialCampaignRankFromProgress({
    campaignMastery: cleanCampaignMastery,
    existingRank: typeof raw.campaignRank === 'number' ? raw.campaignRank : undefined,
  });

  return {
    highScore: clampNonNegativeInt(raw.highScore),
    maxSpeedKmh: clampNonNegativeInt(raw.maxSpeedKmh),
    totalDistanceKm: clampNonNegativeFloat(raw.totalDistanceKm, 2),
    rivalsDefeated: clampNonNegativeInt(raw.rivalsDefeated),
    nemesesDefeated: clampNonNegativeInt(raw.nemesesDefeated),
    takedownsAndPileups: clampNonNegativeInt(raw.takedownsAndPileups),
    civilCrashes: clampNonNegativeInt(raw.civilCrashes),
    nearMisses: clampNonNegativeInt(raw.nearMisses),
    timeAttackBestTimes: cleanTimes,
    trackHighScores: cleanTrackScores,
    police5StarEscapes: clampNonNegativeInt(raw.police5StarEscapes),
    perfectStuntFlips: clampNonNegativeInt(raw.perfectStuntFlips),
    carMastery: cleanMastery,
    legendaryCarsUnlocked: Math.min(
      LEGENDARY_CAR_TOTAL,
      clampNonNegativeInt(raw.legendaryCarsUnlocked)
    ),
    campaignMastery: cleanCampaignMastery,
    campaignRank: derivedCampaignRank,
  };
}

export function computeLegendaryCarsFromStats(stats: CareerStats): number {
  let count = 0;
  if (stats.totalDistanceKm >= 5) count += 1;
  if (stats.totalDistanceKm >= 25) count += 1;
  if (stats.maxSpeedKmh >= 420) count += 1;
  if (stats.maxSpeedKmh >= 450) count += 1;
  if (stats.nearMisses >= 25) count += 1;
  if (stats.takedownsAndPileups >= 15) count += 1;
  if (stats.takedownsAndPileups >= 30) count += 1;
  if (stats.takedownsAndPileups >= 75) count += 1;
  if (stats.rivalsDefeated >= 1) count += 1;
  if (stats.rivalsDefeated >= 4) count += 1;
  if (stats.nemesesDefeated >= 1) count += 1;
  if (Object.keys(stats.timeAttackBestTimes).length >= 5) count += 1;
  return Math.max(stats.legendaryCarsUnlocked, Math.min(LEGENDARY_CAR_TOTAL, count));
}

export function loadCareerStats(storage?: StorageLike | null): CareerStats {
  const store = getBrowserStorage(storage);
  if (!store) return createEmptyCareerStats();
  try {
    const raw = store.getItem(CAREER_STATS_STORAGE_KEY);
    if (!raw) {
      const legacyHigh = Number(store.getItem(HIGH_SCORE_STORAGE_KEY) ?? '0');
      const seeded = createEmptyCareerStats();
      if (Number.isFinite(legacyHigh) && legacyHigh > 0) {
        seeded.highScore = Math.floor(legacyHigh);
      }
      return seeded;
    }
    const parsed = JSON.parse(raw) as Partial<CareerStats>;
    const sanitized = sanitizeCareerStats(parsed);
    sanitized.legendaryCarsUnlocked = computeLegendaryCarsFromStats(sanitized);
    return sanitized;
  } catch {
    return createEmptyCareerStats();
  }
}

export function saveCareerStats(
  stats: CareerStats,
  storage?: StorageLike | null
): CareerStats {
  const sanitized = sanitizeCareerStats(stats);
  sanitized.legendaryCarsUnlocked = computeLegendaryCarsFromStats(sanitized);
  const store = getBrowserStorage(storage);
  if (store) {
    try {
      store.setItem(CAREER_STATS_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore storage quota / disabled storage
    }
  }
  return sanitized;
}

export function applyCareerStatsDelta(
  current: CareerStats,
  delta: CareerStatsDelta
): CareerStats {
  const nextMastery: Partial<Record<CarId, CarMasteryStats>> = {};
  if (current.carMastery) {
    for (const [k, v] of Object.entries(current.carMastery)) {
      if (v) nextMastery[k as CarId] = { ...v };
    }
  }

  const nextCampaignMastery = sanitizeCampaignMasteryMap(current.campaignMastery);

  const next: CareerStats = {
    ...current,
    civilCrashes: clampNonNegativeInt(current.civilCrashes),
    timeAttackBestTimes: { ...current.timeAttackBestTimes },
    trackHighScores: { ...(current.trackHighScores ?? {}) },
    police5StarEscapes: current.police5StarEscapes ?? 0,
    perfectStuntFlips: current.perfectStuntFlips ?? 0,
    carMastery: nextMastery,
    campaignMastery: nextCampaignMastery,
    campaignRank: clampCampaignRank(current.campaignRank),
  };

  if (delta.score !== undefined && Number.isFinite(delta.score)) {
    next.highScore = Math.max(next.highScore, Math.floor(delta.score));
  }
  if (delta.speedKmh !== undefined && Number.isFinite(delta.speedKmh)) {
    next.maxSpeedKmh = Math.max(next.maxSpeedKmh, Math.round(delta.speedKmh));
  }
  if (delta.distanceKmDelta !== undefined && delta.distanceKmDelta > 0) {
    next.totalDistanceKm = Math.round((next.totalDistanceKm + delta.distanceKmDelta) * 1000) / 1000;
  }
  if (delta.rivalsDefeatedDelta && delta.rivalsDefeatedDelta > 0) {
    next.rivalsDefeated += Math.floor(delta.rivalsDefeatedDelta);
  }
  if (delta.nemesesDefeatedDelta && delta.nemesesDefeatedDelta > 0) {
    next.nemesesDefeated += Math.floor(delta.nemesesDefeatedDelta);
  }
  if (delta.takedownsAndPileupsDelta && delta.takedownsAndPileupsDelta > 0) {
    next.takedownsAndPileups += Math.floor(delta.takedownsAndPileupsDelta);
  }
  if (delta.civilCrashesDelta && delta.civilCrashesDelta > 0) {
    next.civilCrashes += Math.floor(delta.civilCrashesDelta);
  }
  if (delta.nearMissesDelta && delta.nearMissesDelta > 0) {
    next.nearMisses += Math.floor(delta.nearMissesDelta);
  }
  if (delta.police5StarEscapesDelta && delta.police5StarEscapesDelta > 0) {
    next.police5StarEscapes += Math.floor(delta.police5StarEscapesDelta);
  }
  if (delta.perfectStuntFlipsDelta && delta.perfectStuntFlipsDelta > 0) {
    next.perfectStuntFlips += Math.floor(delta.perfectStuntFlipsDelta);
  }

  if (delta.carId && VALID_CAR_IDS.has(delta.carId)) {
    const prevCar = next.carMastery[delta.carId] ?? { distanceKm: 0, wins: 0, takedowns: 0 };
    const distAdd = delta.distanceKmDelta && delta.distanceKmDelta > 0 ? delta.distanceKmDelta : 0;
    const winsAdd = delta.winsDelta && delta.winsDelta > 0 ? Math.floor(delta.winsDelta) : 0;
    const tdAdd =
      delta.takedownsAndPileupsDelta && delta.takedownsAndPileupsDelta > 0
        ? Math.floor(delta.takedownsAndPileupsDelta)
        : 0;
    if (distAdd > 0 || winsAdd > 0 || tdAdd > 0) {
      next.carMastery[delta.carId] = {
        distanceKm: Math.round((prevCar.distanceKm + distAdd) * 1000) / 1000,
        wins: prevCar.wins + winsAdd,
        takedowns: prevCar.takedowns + tdAdd,
      };
    }
  }

  if (delta.stageCleared && delta.stageCleared.timeSec > 0) {
    const sid = delta.stageCleared.stageId;
    const prevTime = next.timeAttackBestTimes[sid];
    const rounded = Math.round(delta.stageCleared.timeSec * 100) / 100;
    if (prevTime === undefined || rounded < prevTime) {
      next.timeAttackBestTimes[sid] = rounded;
    }
  }
  if (delta.timeAttackCleared && delta.timeAttackCleared.timeSec > 0) {
    const tid = delta.timeAttackCleared.trackId;
    const prevTime = next.timeAttackBestTimes[tid];
    const rounded = Math.round(delta.timeAttackCleared.timeSec * 100) / 100;
    if (prevTime === undefined || rounded < prevTime) {
      next.timeAttackBestTimes[tid] = rounded;
    }
  }
  if (delta.trackScoreCleared && delta.trackScoreCleared.score > 0) {
    const tid = delta.trackScoreCleared.trackId;
    const prevScore = next.trackHighScores[tid] ?? 0;
    next.trackHighScores[tid] = Math.max(prevScore, Math.floor(delta.trackScoreCleared.score));
  }
  if (delta.campaignStageResult) {
    const res = delta.campaignStageResult;
    const sid = res.stageId;
    const validGoalIds = new Set(getTrackTacticalSpec(sid).goals.map((g) => g.id));
    const prev = nextCampaignMastery[sid] ?? { won: false, completedGoalIds: [] };
    const mergedGoals = Array.from(
      new Set([
        ...prev.completedGoalIds,
        ...res.completedGoalIds.filter((gid) => validGoalIds.has(gid)),
      ])
    );
    const bestPosCandidates = [prev.bestPosition, res.position].filter(
      (p): p is number => typeof p === 'number' && Number.isInteger(p) && p >= 1 && p <= 6
    );
    const bestTimeCandidates = [prev.bestTimeSec, res.timeSec].filter(
      (t): t is number => typeof t === 'number' && Number.isFinite(t) && t > 0
    );
    nextCampaignMastery[sid] = {
      won: prev.won || Boolean(res.won),
      completedGoalIds: mergedGoals,
      ...(bestPosCandidates.length > 0 ? { bestPosition: Math.min(...bestPosCandidates) } : {}),
      ...(bestTimeCandidates.length > 0
        ? { bestTimeSec: Math.round(Math.min(...bestTimeCandidates) * 100) / 100 }
        : {}),
    };
    if (res.won) {
      next.campaignRank = applyCampaignVictoryRank(next.campaignRank, sid);
    }
  }
  if (delta.campaignRank !== undefined) {
    next.campaignRank = Math.min(next.campaignRank, clampCampaignRank(delta.campaignRank));
  }
  if (delta.legendaryCarsUnlocked !== undefined) {
    next.legendaryCarsUnlocked = Math.min(
      LEGENDARY_CAR_TOTAL,
      Math.max(next.legendaryCarsUnlocked, Math.floor(delta.legendaryCarsUnlocked))
    );
  }

  next.legendaryCarsUnlocked = computeLegendaryCarsFromStats(next);
  return next;
}

export function resetCareerStats(storage?: StorageLike | null): CareerStats {
  const empty = createEmptyCareerStats();
  const store = getBrowserStorage(storage);
  if (store) {
    try {
      store.setItem(CAREER_STATS_STORAGE_KEY, JSON.stringify(empty));
    } catch {
      // Ignore
    }
  }
  return empty;
}

export function formatPtNumber(value: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(value) ? value : 0));
  return safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatCareerTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '--:--';
  const totalSec = Math.round(seconds);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function summarizeTimeAttackRecords(stats: CareerStats): {
  recordedTracks: number;
  bestTimeFormatted: string;
} {
  const values = Object.values(stats.timeAttackBestTimes).filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0
  );
  if (values.length === 0) {
    return { recordedTracks: 0, bestTimeFormatted: '--:--' };
  }
  const fastest = Math.min(...values);
  return {
    recordedTracks: values.length,
    bestTimeFormatted: formatCareerTime(fastest),
  };
}
