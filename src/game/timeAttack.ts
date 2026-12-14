import { StorageLike } from './stats';
import {
  AnyTrackId,
  CarId,
  GhostSample,
  InterpolatedGhostPose,
  TIME_ATTACK_GHOSTS_STORAGE_KEY,
  TrackGhostRecording,
} from './types';

/** 10 Hz recording cadence (100ms per frame) keeps 20 tracks well below the 5 MB localStorage cap. */
export const GHOST_SAMPLE_INTERVAL_SEC = 0.1;
export const MAX_GHOST_SAMPLES_PER_RUN = 4500; // 7.5 minutes cap at 10 Hz

function roundTo(val: number, decimals: number): number {
  const mult = Math.pow(10, decimals);
  return Math.round(val * mult) / mult;
}

function getStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export function createGhostSample(
  elapsedSec: number,
  roadOffsetX: number,
  distanceMeters: number,
  steerAngle: number,
  nosActive: boolean
): GhostSample {
  return [
    roundTo(Math.max(0, elapsedSec), 2),
    roundTo(roadOffsetX, 1),
    roundTo(Math.max(0, distanceMeters), 1),
    roundTo(Math.max(-1, Math.min(1, steerAngle)), 2),
    nosActive ? 1 : 0,
  ];
}

export interface GhostRecorderState {
  samples: GhostSample[];
  nextSampleTimeSec: number;
}

export function createGhostRecorder(): GhostRecorderState {
  return {
    samples: [],
    nextSampleTimeSec: 0,
  };
}

/**
 * Records a compact [tempo, x, distancia, angulo, nitro] sample at 10 Hz (every 100ms).
 * Pass force=true on start/finish so exact endpoints are preserved.
 */
export function recordGhostSample(
  recorder: GhostRecorderState,
  elapsedSec: number,
  roadOffsetX: number,
  distanceMeters: number,
  steerAngle: number,
  nosActive: boolean,
  force = false
): boolean {
  if (recorder.samples.length >= MAX_GHOST_SAMPLES_PER_RUN) return false;
  if (!force && elapsedSec < recorder.nextSampleTimeSec) return false;

  const sample = createGhostSample(elapsedSec, roadOffsetX, distanceMeters, steerAngle, nosActive);
  const last = recorder.samples[recorder.samples.length - 1];
  if (last && Math.abs(last[0] - sample[0]) < 0.005) {
    recorder.samples[recorder.samples.length - 1] = sample;
  } else {
    recorder.samples.push(sample);
  }
  if (!force) {
    while (recorder.nextSampleTimeSec <= elapsedSec) {
      recorder.nextSampleTimeSec = roundTo(
        recorder.nextSampleTimeSec + GHOST_SAMPLE_INTERVAL_SEC,
        3
      );
    }
  }
  return true;
}

/**
 * Smooth 60 FPS linear interpolation (lerp) between consecutive 10 Hz recorded ghost samples.
 */
export function sampleGhostAtTime(
  samples: readonly GhostSample[],
  elapsedSec: number
): InterpolatedGhostPose | null {
  if (!samples || samples.length === 0) return null;

  const first = samples[0];
  if (elapsedSec <= first[0]) {
    return {
      roadOffsetX: first[1],
      distanceMeters: first[2],
      steerAngle: first[3],
      nosActive: first[4] === 1,
      finished: false,
    };
  }

  const last = samples[samples.length - 1];
  if (elapsedSec >= last[0]) {
    return {
      roadOffsetX: last[1],
      distanceMeters: last[2],
      steerAngle: last[3],
      nosActive: last[4] === 1,
      finished: true,
    };
  }

  // Binary search for bracketing pair samples[lo] <= elapsedSec <= samples[hi]
  let lo = 0;
  let hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid][0] <= elapsedSec) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const a = samples[lo];
  const b = samples[hi];
  const span = Math.max(0.0001, b[0] - a[0]);
  const t = Math.max(0, Math.min(1, (elapsedSec - a[0]) / span));

  return {
    roadOffsetX: a[1] + (b[1] - a[1]) * t,
    distanceMeters: a[2] + (b[2] - a[2]) * t,
    steerAngle: a[3] + (b[3] - a[3]) * t,
    nosActive: t < 0.5 ? a[4] === 1 : b[4] === 1,
    finished: false,
  };
}

/**
 * Computes real-time split delta (seconds) between player and ghost at the player's current distance.
 * Negative (-0.42s) = player is ahead of ghost (green).
 * Positive (+0.35s) = player is behind ghost (red).
 */
export function computeGhostTimeDelta(
  samples: readonly GhostSample[],
  playerElapsedSec: number,
  playerDistanceMeters: number
): number | null {
  if (!samples || samples.length < 2) return null;

  const first = samples[0];
  if (playerDistanceMeters <= first[2]) {
    return roundTo(playerElapsedSec - first[0], 2);
  }

  const last = samples[samples.length - 1];
  if (playerDistanceMeters >= last[2]) {
    return roundTo(playerElapsedSec - last[0], 2);
  }

  // Binary search on monotonic distanceMeters (index 2)
  let lo = 0;
  let hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid][2] <= playerDistanceMeters) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const a = samples[lo];
  const b = samples[hi];
  const distSpan = b[2] - a[2];
  const ghostTimeAtDist =
    distSpan > 0.0001
      ? a[0] + ((playerDistanceMeters - a[2]) / distSpan) * (b[0] - a[0])
      : a[0];

  return roundTo(playerElapsedSec - ghostTimeAtDist, 2);
}

export function formatGhostDelta(deltaSec: number | null | undefined): string {
  if (deltaSec === null || deltaSec === undefined || !Number.isFinite(deltaSec)) {
    return '--.--s';
  }
  const abs = Math.abs(deltaSec).toFixed(2);
  if (deltaSec < -0.005) return `-${abs}s`;
  if (deltaSec > 0.005) return `+${abs}s`;
  return '0.00s';
}

export function formatTimeAttackClock(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '--:--.--';
  }
  const totalCs = Math.round(seconds * 100);
  const mins = Math.floor(totalCs / 6000);
  const secs = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}.${cs
    .toString()
    .padStart(2, '0')}`;
}

export type TrackGhostMap = Record<string, TrackGhostRecording>;

function sanitizeGhostSamples(raw: unknown): GhostSample[] {
  if (!Array.isArray(raw)) return [];
  const out: GhostSample[] = [];
  for (let i = 0; i < raw.length && out.length < MAX_GHOST_SAMPLES_PER_RUN; i++) {
    const item = raw[i];
    if (!Array.isArray(item) || item.length < 5) continue;
    const t = Number(item[0]);
    const x = Number(item[1]);
    const d = Number(item[2]);
    const a = Number(item[3]);
    const n = Number(item[4]) ? 1 : 0;
    if (Number.isFinite(t) && Number.isFinite(x) && Number.isFinite(d) && Number.isFinite(a)) {
      out.push([roundTo(t, 2), roundTo(x, 1), roundTo(d, 1), roundTo(a, 2), n]);
    }
  }
  return out;
}

export function loadAllTrackGhosts(storage?: StorageLike | null): TrackGhostMap {
  const store = getStorage(storage);
  if (!store) return {};
  try {
    const raw = store.getItem(TIME_ATTACK_GHOSTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Partial<TrackGhostRecording>>;
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: TrackGhostMap = {};
    for (const [key, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry !== 'object') continue;
      const samples = sanitizeGhostSamples(entry.samples);
      const bestTimeSec = Number(entry.bestTimeSec);
      if (samples.length < 2 || !Number.isFinite(bestTimeSec) || bestTimeSec <= 0) continue;
      clean[key] = {
        trackId: (key.startsWith('b') ? key : Number(key)) as AnyTrackId,
        carId: (typeof entry.carId === 'string' ? entry.carId : 'apex_gt96') as CarId,
        bestTimeSec: roundTo(bestTimeSec, 2),
        samples,
        recordedAt:
          typeof entry.recordedAt === 'number' && Number.isFinite(entry.recordedAt)
            ? entry.recordedAt
            : Date.now(),
      };
    }
    return clean;
  } catch {
    return {};
  }
}

export function loadTrackGhost(
  trackId: AnyTrackId,
  storage?: StorageLike | null
): TrackGhostRecording | null {
  const all = loadAllTrackGhosts(storage);
  return all[String(trackId)] ?? null;
}

export interface SaveGhostResult {
  saved: boolean;
  isNewRecord: boolean;
  beatPreviousGhost: boolean;
  previousBestSec: number | null;
}

/**
 * Persists a compact 10 Hz ghost only if faster than the existing track best.
 * Wrapped in safe try/catch with oldest-entry pruning fallback against QuotaExceededError.
 */
export function saveTrackGhostIfFaster(
  trackId: AnyTrackId,
  carId: CarId,
  finishTimeSec: number,
  samples: readonly GhostSample[],
  storage?: StorageLike | null
): SaveGhostResult {
  const cleanTime = roundTo(Math.max(0.01, finishTimeSec), 2);
  const all = loadAllTrackGhosts(storage);
  const key = String(trackId);
  const prev = all[key] ?? null;
  const previousBestSec = prev ? prev.bestTimeSec : null;

  if (prev && cleanTime >= prev.bestTimeSec) {
    return {
      saved: false,
      isNewRecord: false,
      beatPreviousGhost: false,
      previousBestSec,
    };
  }

  const cleanSamples = sanitizeGhostSamples(samples);
  if (cleanSamples.length < 2) {
    return {
      saved: false,
      isNewRecord: prev === null || cleanTime < prev.bestTimeSec,
      beatPreviousGhost: prev !== null && cleanTime < prev.bestTimeSec,
      previousBestSec,
    };
  }

  all[key] = {
    trackId,
    carId,
    bestTimeSec: cleanTime,
    samples: cleanSamples,
    recordedAt: Date.now(),
  };

  const store = getStorage(storage);
  let saved = false;
  if (store) {
    try {
      store.setItem(TIME_ATTACK_GHOSTS_STORAGE_KEY, JSON.stringify(all));
      saved = true;
    } catch {
      // Fallback: prune oldest other-track ghosts if quota is near 5 MB and retry safely
      try {
        const otherKeys = Object.keys(all)
          .filter((k) => k !== key)
          .sort((a, b) => (all[a].recordedAt ?? 0) - (all[b].recordedAt ?? 0));
        while (otherKeys.length > 0 && !saved) {
          const dropKey = otherKeys.shift()!;
          delete all[dropKey];
          try {
            store.setItem(TIME_ATTACK_GHOSTS_STORAGE_KEY, JSON.stringify(all));
            saved = true;
          } catch {
            // Keep pruning
          }
        }
      } catch {
        // Never crash gameplay on storage errors
      }
    }
  }

  return {
    saved,
    isNewRecord: true,
    beatPreviousGhost: prev !== null,
    previousBestSec,
  };
}

export function clearAllTrackGhosts(storage?: StorageLike | null): void {
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.removeItem(TIME_ATTACK_GHOSTS_STORAGE_KEY);
  } catch {
    // Ignore
  }
}
