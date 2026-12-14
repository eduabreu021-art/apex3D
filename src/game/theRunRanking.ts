import { getCampaignOrder, STAGE_ORDER } from './stages';
import {
  CAMPAIGN_TACTICAL_SPECS,
  CampaignTrackMastery,
  getRecommendedTargetTimeSec,
} from './tacticalCampaign';
import {
  CheckpointSplit,
  GameMode,
  RankPassEvent,
  StageId,
} from './types';

export const THE_RUN_INITIAL_RANK = 100;
export const THE_RUN_FINAL_RANK = 1;
export const THE_RUN_TOTAL_OVERTAKES = THE_RUN_INITIAL_RANK - THE_RUN_FINAL_RANK; // 99
export const THE_RUN_CP1_PROGRESS = 0.33;
export const THE_RUN_CP2_PROGRESS = 0.66;
export const THE_RUN_RANK_PASS_DISPLAY_SEC = 1.6;
export const THE_RUN_SPLIT_DISPLAY_SEC = 1.25;

// Progressive rival spacing & finish pacing relative to the track's targetTimeMs.
// A player finishing ~5-6% ahead of target time naturally catches rivals around 27%, 51%, 71%, 89%
// (or 37%, 69%, 89% on the 3-rival Act V Finale).
const FOUR_RIVAL_START_FRACTIONS: readonly number[] = [0.06, 0.12, 0.18, 0.24];
const FOUR_RIVAL_FINISH_RATIOS: readonly number[] = [1.14, 1.08, 1.03, 0.98];

const THREE_RIVAL_START_FRACTIONS: readonly number[] = [0.08, 0.16, 0.24];
const THREE_RIVAL_FINISH_RATIOS: readonly number[] = [1.10, 1.03, 0.98];

export interface CampaignTrackRankSpec {
  stageId: StageId;
  index: number; // 0..24
  rankStart: number; // 100 down to 4
  rankTarget: number; // 96 down to 1
  rivalsCount: 3 | 4;
  targetTimeMs: number;
}

export interface TheRunRivalSlot {
  slotIndex: number; // 0..rivalsTotal-1
  rankPosition: number; // e.g., 99, 98, 97, 96 for Stage 1
  startFraction: number;
  startDistanceMeters: number;
  finishTimeMs: number;
  speedMps: number;
  distanceMeters: number;
  overtaken: boolean;
  finishedAhead: boolean;
}

export interface TheRunRaceState {
  stageId: StageId;
  rankStart: number;
  rankTarget: number;
  rivalsTotal: number;
  targetTimeMs: number;
  stageDistanceMeters: number;
  rivals: TheRunRivalSlot[];
  liveRank: number;
  rivalsOvertaken: number;
  cp1Split: CheckpointSplit | null;
  cp2Split: CheckpointSplit | null;
  lastSplit: CheckpointSplit | null;
  splitDisplayTimerSec: number;
  rankPassEvent: RankPassEvent | null;
  rankPassDisplayTimerSec: number;
  eventSeq: number;
}

export interface TheRunStepResult {
  liveRank: number;
  prevLiveRank: number;
  rivalsOvertaken: number;
  rivalsTotal: number;
  rankPassEvent: RankPassEvent | null;
  newSplit: CheckpointSplit | null;
}

export interface TheRunTelemetrySnapshot {
  campaignRank: number;
  liveRank?: number;
  rankStart?: number;
  rankTarget?: number;
  rivalsOvertaken?: number;
  rivalsTotal?: number;
  lastSplit?: CheckpointSplit | null;
  splitFlashActive?: boolean;
  checkpointSplits?: CheckpointSplit[];
  rankPassEvent?: RankPassEvent | null;
  theRunTargetTimeMs?: number;
}

export function clampCampaignRank(rank: unknown): number {
  if (typeof rank !== 'number' || !Number.isFinite(rank)) {
    return THE_RUN_INITIAL_RANK;
  }
  return Math.max(THE_RUN_FINAL_RANK, Math.min(THE_RUN_INITIAL_RANK, Math.floor(rank)));
}

export function isTheRunCampaignMode(mode: GameMode, isBonusTrack: boolean): boolean {
  return mode === 'arcade' && !isBonusTrack;
}

export function getCampaignTrackTargetTimeMs(stageId: StageId): number {
  const spec = CAMPAIGN_TACTICAL_SPECS[stageId];
  const explicitSec = spec?.primary.targetTimeSec;
  const targetSec =
    typeof explicitSec === 'number' && Number.isFinite(explicitSec) && explicitSec > 0
      ? explicitSec
      : getRecommendedTargetTimeSec(stageId);
  return Math.round(targetSec * 1000);
}

/**
 * Pure mapping for the 25 Campaign tracks (index 0..24):
 * - Tracks 1..24 (index 0..23): 4 ranking rivals each (#100->#96, #96->#92, ..., #8->#4)
 * - Track 25 (index 24, Act V Finale): 3 podium rivals (#4->#3->#2->#1 APEX)
 * - Exact total: 24*4 + 3 = 99 overtakes (#100 -> #1).
 */
export function getCampaignTrackRankSpecByIndex(index: number): CampaignTrackRankSpec {
  const safeIndex = Math.max(0, Math.min(STAGE_ORDER.length - 1, Math.floor(index)));
  const stageId = STAGE_ORDER[safeIndex];
  const isFinalTrack = safeIndex === STAGE_ORDER.length - 1;
  const rivalsCount: 3 | 4 = isFinalTrack ? 3 : 4;
  const rankStart = isFinalTrack ? 4 : THE_RUN_INITIAL_RANK - safeIndex * 4;
  const rankTarget = isFinalTrack ? THE_RUN_FINAL_RANK : rankStart - rivalsCount;

  return {
    stageId,
    index: safeIndex,
    rankStart,
    rankTarget,
    rivalsCount,
    targetTimeMs: getCampaignTrackTargetTimeMs(stageId),
  };
}

export const THE_RUN_CAMPAIGN_RANK_TABLE: readonly CampaignTrackRankSpec[] = Object.freeze(
  STAGE_ORDER.map((_, index) => Object.freeze(getCampaignTrackRankSpecByIndex(index)))
);

export function getCampaignTrackRankSpec(stageId: StageId): CampaignTrackRankSpec {
  const idx = STAGE_ORDER.indexOf(stageId);
  return THE_RUN_CAMPAIGN_RANK_TABLE[idx >= 0 ? idx : 0];
}

export function applyCampaignVictoryRank(currentCampaignRank: number, stageId: StageId): number {
  const safeCurrent = clampCampaignRank(currentCampaignRank);
  const spec = getCampaignTrackRankSpec(stageId);
  return Math.max(THE_RUN_FINAL_RANK, Math.min(safeCurrent, spec.rankTarget));
}

export function calculateCampaignRankFromWonStages(wonStageIds: Iterable<StageId>): number {
  let rank = THE_RUN_INITIAL_RANK;
  for (const sid of wonStageIds) {
    if (STAGE_ORDER.includes(sid)) {
      rank = Math.min(rank, getCampaignTrackRankSpec(sid).rankTarget);
    }
  }
  return clampCampaignRank(rank);
}

/**
 * Migration helper: derives the player's initial `campaignRank` automatically from
 * all already-won Campaign tracks (campaignMastery, unlocks.clearedStages, unlockedCampaignStage)
 * without ever losing progress or regressing an already-better rank.
 */
export function calculateInitialCampaignRankFromProgress(params: {
  campaignMastery?: Partial<Record<StageId, CampaignTrackMastery>>;
  clearedStages?: ReadonlyArray<number>;
  unlockedCampaignStage?: number;
  existingRank?: number;
}): number {
  const wonSet = new Set<StageId>();

  if (params.campaignMastery) {
    for (const sid of STAGE_ORDER) {
      if (params.campaignMastery[sid]?.won) {
        wonSet.add(sid);
      }
    }
  }

  if (Array.isArray(params.clearedStages)) {
    for (const item of params.clearedStages) {
      const sid = Number(item);
      if (Number.isInteger(sid) && sid >= 1 && sid <= STAGE_ORDER.length) {
        wonSet.add(sid as StageId);
      }
    }
  }

  if (
    typeof params.unlockedCampaignStage === 'number' &&
    Number.isFinite(params.unlockedCampaignStage) &&
    params.unlockedCampaignStage > 1
  ) {
    const unlockedOrder = Math.floor(params.unlockedCampaignStage);
    for (const sid of STAGE_ORDER) {
      if (getCampaignOrder(sid) < unlockedOrder) {
        wonSet.add(sid);
      }
    }
  }

  const derived = calculateCampaignRankFromWonStages(wonSet);
  if (typeof params.existingRank === 'number' && Number.isFinite(params.existingRank)) {
    return Math.min(clampCampaignRank(params.existingRank), derived);
  }
  return derived;
}

export function createTheRunRaceState(
  stageId: StageId,
  stageDistanceMeters: number,
  targetTimeMsOverride?: number
): TheRunRaceState {
  const spec = getCampaignTrackRankSpec(stageId);
  const safeDistance = Math.max(1000, stageDistanceMeters);
  const targetTimeMs =
    typeof targetTimeMsOverride === 'number' &&
    Number.isFinite(targetTimeMsOverride) &&
    targetTimeMsOverride > 0
      ? Math.round(targetTimeMsOverride)
      : spec.targetTimeMs;

  const startFractions =
    spec.rivalsCount === 3 ? THREE_RIVAL_START_FRACTIONS : FOUR_RIVAL_START_FRACTIONS;
  const finishRatios =
    spec.rivalsCount === 3 ? THREE_RIVAL_FINISH_RATIOS : FOUR_RIVAL_FINISH_RATIOS;

  const rivals: TheRunRivalSlot[] = [];
  for (let i = 0; i < spec.rivalsCount; i++) {
    const startFraction = startFractions[i];
    const startDistanceMeters = safeDistance * startFraction;
    const finishTimeMs = Math.round(targetTimeMs * finishRatios[i]);
    const finishTimeSec = Math.max(1, finishTimeMs / 1000);
    const speedMps = (safeDistance - startDistanceMeters) / finishTimeSec;

    rivals.push({
      slotIndex: i,
      rankPosition: spec.rankStart - 1 - i,
      startFraction,
      startDistanceMeters,
      finishTimeMs,
      speedMps,
      distanceMeters: startDistanceMeters,
      overtaken: false,
      finishedAhead: false,
    });
  }

  return {
    stageId,
    rankStart: spec.rankStart,
    rankTarget: spec.rankTarget,
    rivalsTotal: spec.rivalsCount,
    targetTimeMs,
    stageDistanceMeters: safeDistance,
    rivals,
    liveRank: spec.rankStart,
    rivalsOvertaken: 0,
    cp1Split: null,
    cp2Split: null,
    lastSplit: null,
    splitDisplayTimerSec: 0,
    rankPassEvent: null,
    rankPassDisplayTimerSec: 0,
    eventSeq: 0,
  };
}

export function stepTheRunRaceState(
  state: TheRunRaceState,
  params: {
    progress: number;
    distanceMeters: number;
    raceTimeMs: number;
    dtSec?: number;
  }
): TheRunStepResult {
  const dtSec = Math.max(0, params.dtSec ?? 0);
  const raceTimeMs = Math.max(0, Math.round(params.raceTimeMs));
  const raceTimeSec = raceTimeMs / 1000;
  const distanceMeters = Math.max(0, params.distanceMeters);
  const progress = Math.max(0, Math.min(1, params.progress));

  if (state.rankPassDisplayTimerSec > 0 && dtSec > 0) {
    state.rankPassDisplayTimerSec = Math.max(0, state.rankPassDisplayTimerSec - dtSec);
    if (state.rankPassDisplayTimerSec === 0) {
      state.rankPassEvent = null;
    }
  }
  if (state.splitDisplayTimerSec > 0 && dtSec > 0) {
    state.splitDisplayTimerSec = Math.max(0, state.splitDisplayTimerSec - dtSec);
  }

  const prevLiveRank = state.liveRank;
  const playerAtFinish = distanceMeters >= state.stageDistanceMeters || progress >= 1;

  let overtakenCount = 0;
  for (let i = 0; i < state.rivals.length; i++) {
    const rival = state.rivals[i];
    const rawDist = rival.startDistanceMeters + rival.speedMps * raceTimeSec;
    rival.distanceMeters = Math.min(state.stageDistanceMeters, rawDist);

    if (playerAtFinish) {
      // At the finish line, a rival is beaten if the player crossed on or before the rival's finish time
      const beaten = raceTimeMs <= rival.finishTimeMs;
      rival.overtaken = beaten;
      rival.finishedAhead = !beaten;
    } else if (rawDist >= state.stageDistanceMeters) {
      // Rival already crossed the finish line ahead of the player
      rival.finishedAhead = true;
      rival.overtaken = false;
    } else {
      rival.finishedAhead = false;
      rival.overtaken = distanceMeters >= rawDist;
    }

    if (rival.overtaken) {
      overtakenCount += 1;
    }
  }

  const newLiveRank = Math.max(state.rankTarget, state.rankStart - overtakenCount);
  state.rivalsOvertaken = overtakenCount;
  state.liveRank = newLiveRank;

  let emittedPass: RankPassEvent | null = null;
  if (newLiveRank < prevLiveRank) {
    state.eventSeq += 1;
    emittedPass = {
      id: state.eventSeq,
      fromRank: prevLiveRank,
      toRank: newLiveRank,
      rivalsOvertaken: overtakenCount,
      rivalsTotal: state.rivalsTotal,
      raceTimeMs,
    };
    state.rankPassEvent = emittedPass;
    state.rankPassDisplayTimerSec = THE_RUN_RANK_PASS_DISPLAY_SEC;
  }

  // Informative pace checkpoints at 33% (CP1) and 66% (CP2) — never terminate the race early
  let newSplit: CheckpointSplit | null = null;
  if (state.cp1Split === null && progress >= THE_RUN_CP1_PROGRESS) {
    const expectedTimeMs = Math.round(state.targetTimeMs * THE_RUN_CP1_PROGRESS);
    const split: CheckpointSplit = {
      cp: 1,
      deltaMs: raceTimeMs - expectedTimeMs,
      raceTimeMs,
      expectedTimeMs,
    };
    state.cp1Split = split;
    state.lastSplit = split;
    state.splitDisplayTimerSec = THE_RUN_SPLIT_DISPLAY_SEC;
    newSplit = split;
  }

  if (state.cp2Split === null && progress >= THE_RUN_CP2_PROGRESS) {
    const expectedTimeMs = Math.round(state.targetTimeMs * THE_RUN_CP2_PROGRESS);
    const split: CheckpointSplit = {
      cp: 2,
      deltaMs: raceTimeMs - expectedTimeMs,
      raceTimeMs,
      expectedTimeMs,
    };
    state.cp2Split = split;
    state.lastSplit = split;
    state.splitDisplayTimerSec = THE_RUN_SPLIT_DISPLAY_SEC;
    newSplit = split;
  }

  return {
    liveRank: state.liveRank,
    prevLiveRank,
    rivalsOvertaken: state.rivalsOvertaken,
    rivalsTotal: state.rivalsTotal,
    rankPassEvent: emittedPass,
    newSplit,
  };
}

/**
 * Campaign "The Run" finish condition:
 * Player must cross the finish line within `targetTimeMs` AND having overtaken
 * all rivals in the sector (`liveRank <= rankTarget`).
 */
export function evaluateTheRunCampaignFinish(params: {
  hp: number;
  raceTimeMs: number;
  targetTimeMs: number;
  liveRank: number;
  rankTarget: number;
}): 'pass' | 'position_missed' | 'time_missed' | 'wrecked' {
  if (params.hp <= 0) return 'wrecked';
  if (params.raceTimeMs > params.targetTimeMs) return 'time_missed';
  if (params.liveRank > params.rankTarget) return 'position_missed';
  return 'pass';
}

export function getTheRunTelemetrySnapshot(
  state: TheRunRaceState | null,
  campaignRank: number
): TheRunTelemetrySnapshot {
  const safeCampaignRank = clampCampaignRank(campaignRank);
  if (!state) {
    return {
      campaignRank: safeCampaignRank,
    };
  }
  const splits: CheckpointSplit[] = [];
  if (state.cp1Split) splits.push(state.cp1Split);
  if (state.cp2Split) splits.push(state.cp2Split);

  return {
    campaignRank: safeCampaignRank,
    liveRank: state.liveRank,
    rankStart: state.rankStart,
    rankTarget: state.rankTarget,
    rivalsOvertaken: state.rivalsOvertaken,
    rivalsTotal: state.rivalsTotal,
    lastSplit: state.lastSplit ? { ...state.lastSplit } : null,
    splitFlashActive: state.splitDisplayTimerSec > 0,
    checkpointSplits: splits,
    rankPassEvent: state.rankPassEvent ? { ...state.rankPassEvent } : null,
    theRunTargetTimeMs: state.targetTimeMs,
  };
}

export function formatSplitDeltaSec(deltaMs: number): string {
  const sec = Math.abs(deltaMs) / 1000;
  const sign = deltaMs <= 0 ? '-' : '+';
  return `${sign}${sec.toFixed(1)}s`;
}
