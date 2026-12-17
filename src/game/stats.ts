import { ALL_CARS, BONUS_TRACK_ORDER, STAGE_ORDER } from './stages';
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
  timeAttackBestTimes: Partial<Record<AnyTrackId, number>>;
  trackHighScores: Partial<Record<AnyTrackId, number>>;
  perfectStuntFlips: number;
  carMastery: Partial<Record<CarId, CarMasteryStats>>;
}

export interface CareerStatsDelta {
  score?: number;
  speedKmh?: number;
  distanceKmDelta?: number;
  perfectStuntFlipsDelta?: number;
  carId?: CarId;
  winsDelta?: number;
  stageCleared?: {
    stageId: StageId;
    timeSec: number;
  };
  timeAttackCleared?: {
    trackId: AnyTrackId;
    timeSec: number;
  };
  trackScoreCleared?: {
    trackId: AnyTrackId;
    score: number;
  };
}

export interface CareerRankInfo {
  rank: string;
  score: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const ALL_TRACK_IDS: readonly AnyTrackId[] = [...STAGE_ORDER, ...BONUS_TRACK_ORDER];
const VALID_CAR_IDS = new Set<string>(ALL_CARS.map((c) => c.id));

export function createEmptyCareerStats(): CareerStats {
  return {
    highScore: 0,
    maxSpeedKmh: 0,
    totalDistanceKm: 0,
    timeAttackBestTimes: {},
    trackHighScores: {},
    perfectStuntFlips: 0,
    carMastery: {},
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
      if (distanceKm > 0 || wins > 0) {
        cleanMastery[cid as CarId] = { distanceKm, wins };
      }
    }
  }

  return {
    highScore: clampNonNegativeInt(raw.highScore),
    maxSpeedKmh: clampNonNegativeInt(raw.maxSpeedKmh),
    totalDistanceKm: clampNonNegativeFloat(raw.totalDistanceKm, 2),
    timeAttackBestTimes: cleanTimes,
    trackHighScores: cleanTrackScores,
    perfectStuntFlips: clampNonNegativeInt(raw.perfectStuntFlips),
    carMastery: cleanMastery,
  };
}

export function computeCareerRank(stats: CareerStats): CareerRankInfo {
  const recordedTracks = Object.keys(stats.timeAttackBestTimes).length;
  const score =
    Math.floor(stats.totalDistanceKm * 4) +
    Math.floor(stats.maxSpeedKmh * 0.25) +
    Math.floor(stats.highScore / 1500) +
    recordedTracks * 35;

  if (score >= 520) return { rank: 'MESTRE APEX', score };
  if (score >= 340) return { rank: 'LENDA', score };
  if (score >= 210) return { rank: 'VETERANO', score };
  if (score >= 110) return { rank: 'CORREDOR', score };
  if (score >= 35) return { rank: 'VELOCISTA', score };
  return { rank: 'NOVATO', score };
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
    return sanitizeCareerStats(parsed);
  } catch {
    return createEmptyCareerStats();
  }
}

export function saveCareerStats(
  stats: CareerStats,
  storage?: StorageLike | null
): CareerStats {
  const sanitized = sanitizeCareerStats(stats);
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

  const next: CareerStats = {
    ...current,
    timeAttackBestTimes: { ...current.timeAttackBestTimes },
    trackHighScores: { ...(current.trackHighScores ?? {}) },
    perfectStuntFlips: current.perfectStuntFlips ?? 0,
    carMastery: nextMastery,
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
  if (delta.perfectStuntFlipsDelta && delta.perfectStuntFlipsDelta > 0) {
    next.perfectStuntFlips += Math.floor(delta.perfectStuntFlipsDelta);
  }

  if (delta.carId && VALID_CAR_IDS.has(delta.carId)) {
    const prevCar = next.carMastery[delta.carId] ?? { distanceKm: 0, wins: 0 };
    const distAdd = delta.distanceKmDelta && delta.distanceKmDelta > 0 ? delta.distanceKmDelta : 0;
    const winsAdd = delta.winsDelta && delta.winsDelta > 0 ? Math.floor(delta.winsDelta) : 0;
    if (distAdd > 0 || winsAdd > 0) {
      next.carMastery[delta.carId] = {
        distanceKm: Math.round((prevCar.distanceKm + distAdd) * 1000) / 1000,
        wins: prevCar.wins + winsAdd,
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
