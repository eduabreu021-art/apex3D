import { CAMPAIGN_DISTANCE_MULT } from './constants';
import { getActForStage, STAGE_ORDER, STAGES } from './stages';
import {
  CampaignActId,
  GameMode,
  RaceTelemetry,
  StageId,
} from './types';

function formatMinSec(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '--:--';
  const totalSec = Math.round(seconds);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export type CampaignPrimaryObjectiveKind = 'finish_1st' | 'target_time';

export interface CampaignPrimaryObjective {
  kind: CampaignPrimaryObjectiveKind;
  label: string;
  shortLabel: string;
  targetTimeSec?: number;
}

export type TacticalGoalMetric =
  | 'clean_near_misses'
  | 'extreme_near_misses'
  | 'total_near_misses'
  | 'slingshots'
  | 'slipstream_seconds'
  | 'police_takedowns'
  | 'clean_jumps'
  | 'max_stars_survived';

export interface TacticalGoalDefinition {
  id: string;
  label: string;
  shortLabel: string;
  metric: TacticalGoalMetric;
  targetValue: number;
}

export interface TrackTacticalSpec {
  stageId: StageId;
  primary: CampaignPrimaryObjective;
  goals: readonly [TacticalGoalDefinition, TacticalGoalDefinition];
}

export interface CampaignTrackMastery {
  won: boolean;
  completedGoalIds: string[];
  bestPosition?: number;
  bestTimeSec?: number;
}

export interface EvaluatedTacticalGoal {
  id: string;
  label: string;
  shortLabel: string;
  currentValue: number;
  targetValue: number;
  completed: boolean;
  newlyCompleted?: boolean;
}

export interface EvaluatedCampaignObjective {
  kind: CampaignPrimaryObjectiveKind;
  label: string;
  shortLabel: string;
  targetTimeSec?: number;
  met: boolean;
}

function makeFinish1st(): CampaignPrimaryObjective {
  return {
    kind: 'finish_1st',
    label: 'Chegar em 1º Lugar',
    shortLabel: '1º LUGAR',
  };
}

/**
 * World distance conversion factor: metersPerSec = (speedKmh / 3.6) * DISTANCE_METERS_PER_KMH_FACTOR.
 * Lowered from 1.15 to 0.80 so campaign races last ~3 to 4 minutes without altering vehicle speeds.
 */
export const DISTANCE_METERS_PER_KMH_FACTOR = 0.8;
export const LEGACY_DISTANCE_METERS_PER_KMH_FACTOR = 1.15;
export const DISTANCE_PACE_TIME_RATIO =
  LEGACY_DISTANCE_METERS_PER_KMH_FACTOR / DISTANCE_METERS_PER_KMH_FACTOR;
export const FUEL_TIME_DRAIN_SCALE =
  DISTANCE_METERS_PER_KMH_FACTOR / LEGACY_DISTANCE_METERS_PER_KMH_FACTOR;

/**
 * Duration/distance scaling factor per Campaign Act.
 * Flattened to 1.00 across all five Acts because track base distances already scale per Act
 * and DISTANCE_METERS_PER_KMH_FACTOR = 0.80 stretches real race duration to ~3–4 minutes.
 */
export const CAMPAIGN_DURATION_SCALE_BY_ACT: Readonly<Record<CampaignActId, number>> = {
  1: 1.0,
  2: 1.0,
  3: 1.0,
  4: 1.0,
  5: 1.0,
};

export function getCampaignDurationScale(actId: CampaignActId): number {
  return CAMPAIGN_DURATION_SCALE_BY_ACT[actId] ?? 1.0;
}

export function getCampaignDistanceMultForAct(actId: CampaignActId): number {
  return CAMPAIGN_DISTANCE_MULT * getCampaignDurationScale(actId);
}

export function getCampaignDistanceMultForStage(stageId: StageId): number {
  const stage = STAGES[stageId];
  const actId = (stage?.act ?? getActForStage(stageId).id) as CampaignActId;
  return getCampaignDistanceMultForAct(actId);
}

export function getCampaignEffectiveDistanceMeters(stageId: StageId): number {
  const stage = STAGES[stageId];
  return Math.round(stage.distanceMeters * getCampaignDistanceMultForStage(stageId));
}

function makeTargetTime(targetTimeSec: number, actId?: CampaignActId): CampaignPrimaryObjective {
  const scale = actId ? (CAMPAIGN_DURATION_SCALE_BY_ACT[actId] ?? 1) : 1;
  const scaledSec = Math.round(targetTimeSec * scale * DISTANCE_PACE_TIME_RATIO);
  const formatted = formatMinSec(scaledSec);
  return {
    kind: 'target_time',
    targetTimeSec: scaledSec,
    label: `Fuga até ${formatted}`,
    shortLabel: `ALVO ${formatted}`,
  };
}

function goal(
  id: string,
  label: string,
  shortLabel: string,
  metric: TacticalGoalMetric,
  targetValue: number
): TacticalGoalDefinition {
  return { id, label, shortLabel, metric, targetValue };
}

/**
 * Average pack speed (km/h) per Act in Campaign pack-race tracks.
 * Engine translates speedKmh -> m/s using (speedKmh / 3.6) * DISTANCE_METERS_PER_KMH_FACTOR.
 */
export const CAMPAIGN_PACK_PACE_KMH_BY_ACT: Readonly<Record<CampaignActId, number>> = {
  1: 315,
  2: 325,
  3: 335,
  4: 345,
  5: 355,
};

export function getCampaignPackPaceMps(actId: CampaignActId): number {
  const kmh = CAMPAIGN_PACK_PACE_KMH_BY_ACT[actId] ?? 315;
  return (kmh / 3.6) * DISTANCE_METERS_PER_KMH_FACTOR;
}

export function getRecommendedTargetTimeSec(stageId: StageId): number {
  const stage = STAGES[stageId];
  const actId = (stage?.act ?? getActForStage(stageId).id) as CampaignActId;
  const effDist = getCampaignEffectiveDistanceMeters(stageId);
  const paceMps = getCampaignPackPaceMps(actId);
  return Math.ceil(effDist / paceMps / 5) * 5;
}

/**
 * Definitive Primary Objective + 2 Tactical Goals for all 25 Campaign tracks.
 * Every track requiring `clean_jumps` has `hasJumpRamps: true`, and every
 * `max_stars_survived` goal respects the track's `maxStars` cap.
 */
export const CAMPAIGN_TACTICAL_SPECS: Readonly<Record<StageId, TrackTacticalSpec>> = {
  // -------------------- ATO I (★2) --------------------
  1: {
    stageId: 1,
    primary: makeFinish1st(),
    goals: [
      goal('s01_finas', '4 Finas no tráfego', '4 Finas', 'total_near_misses', 4),
      goal('s01_estilingue', '1 Estilingue de vácuo', '1 Estilingue', 'slingshots', 1),
    ],
  },
  2: {
    stageId: 2,
    primary: makeFinish1st(),
    goals: [
      goal('s02_vacuo', '2s no vácuo', '2s Vácuo', 'slipstream_seconds', 2),
      goal('s02_kos', '2 Viaturas K.O.', '2 K.O.s', 'police_takedowns', 2),
    ],
  },
  3: {
    stageId: 3,
    primary: makeTargetTime(140, 1),
    goals: [
      goal('s03_finas', '5 Finas na neblina', '5 Finas', 'total_near_misses', 5),
      goal('s03_estilingue', '2 Estilingues', '2 Estilingues', 'slingshots', 2),
    ],
  },
  4: {
    stageId: 4,
    primary: makeFinish1st(),
    goals: [
      goal('s04_extremas', '2 Finas Extremas', '2 Extremas', 'extreme_near_misses', 2),
      goal('s04_vacuo', '3s no vácuo', '3s Vácuo', 'slipstream_seconds', 3),
    ],
  },
  5: {
    stageId: 5,
    primary: makeFinish1st(),
    goals: [
      goal('s05_finas', '6 Finas na orla', '6 Finas', 'total_near_misses', 6),
      goal('s05_kos', '3 Viaturas K.O.', '3 K.O.s', 'police_takedowns', 3),
    ],
  },

  // -------------------- ATO II (★3) --------------------
  6: {
    stageId: 6,
    primary: makeTargetTime(145, 2),
    goals: [
      goal('s06_finas', '6 Finas sob chuva', '6 Finas', 'total_near_misses', 6),
      goal('s06_stars', 'Sobreviver ★3', 'Fuga ★3', 'max_stars_survived', 3),
    ],
  },
  7: {
    stageId: 7,
    primary: makeFinish1st(),
    goals: [
      goal('s07_extremas', '2 Finas Extremas', '2 Extremas', 'extreme_near_misses', 2),
      goal('s07_estilingue', '2 Estilingues', '2 Estilingues', 'slingshots', 2),
    ],
  },
  8: {
    stageId: 8,
    primary: makeFinish1st(),
    goals: [
      goal('s08_vacuo', '4s no vácuo', '4s Vácuo', 'slipstream_seconds', 4),
      goal('s08_estilingue', '3 Estilingues', '3 Estilingues', 'slingshots', 3),
    ],
  },
  9: {
    stageId: 9,
    primary: makeTargetTime(155, 2),
    goals: [
      goal('s09_limpas', '5 Finas Limpas', '5 Limpas', 'clean_near_misses', 5),
      goal('s09_kos', '3 Viaturas K.O.', '3 K.O.s', 'police_takedowns', 3),
    ],
  },
  10: {
    stageId: 10,
    primary: makeFinish1st(),
    goals: [
      goal('s10_saltos', '2 Saltos Limpos', '2 Saltos', 'clean_jumps', 2),
      goal('s10_stars', 'Sobreviver ★3', 'Fuga ★3', 'max_stars_survived', 3),
    ],
  },

  // -------------------- ATO III (★3–★4) --------------------
  11: {
    stageId: 11,
    primary: makeFinish1st(),
    goals: [
      goal('s11_extremas', '3 Finas Extremas', '3 Extremas', 'extreme_near_misses', 3),
      goal('s11_vacuo', '4s no vácuo', '4s Vácuo', 'slipstream_seconds', 4),
    ],
  },
  12: {
    stageId: 12,
    primary: makeTargetTime(156, 3),
    goals: [
      goal('s12_finas', '8 Finas no touge', '8 Finas', 'total_near_misses', 8),
      goal('s12_estilingue', '3 Estilingues', '3 Estilingues', 'slingshots', 3),
    ],
  },
  13: {
    stageId: 13,
    primary: makeFinish1st(),
    goals: [
      goal('s13_extremas', '3 Finas Extremas', '3 Extremas', 'extreme_near_misses', 3),
      goal('s13_kos', '4 Viaturas K.O.', '4 K.O.s', 'police_takedowns', 4),
    ],
  },
  14: {
    stageId: 14,
    primary: makeTargetTime(160, 3),
    goals: [
      goal('s14_saltos', '2 Saltos Limpos', '2 Saltos', 'clean_jumps', 2),
      goal('s14_stars', 'Sobreviver ★4', 'Fuga ★4', 'max_stars_survived', 4),
    ],
  },
  15: {
    stageId: 15,
    primary: makeFinish1st(),
    goals: [
      goal('s15_finas', '8 Finas no Centro', '8 Finas', 'total_near_misses', 8),
      goal('s15_stars', 'Sobreviver ★4', 'Fuga ★4', 'max_stars_survived', 4),
    ],
  },

  // -------------------- ATO IV (★4) --------------------
  16: {
    stageId: 16,
    primary: makeTargetTime(160, 4),
    goals: [
      goal('s16_finas', '8 Finas na serra', '8 Finas', 'total_near_misses', 8),
      goal('s16_vacuo', '4s no vácuo', '4s Vácuo', 'slipstream_seconds', 4),
    ],
  },
  17: {
    stageId: 17,
    primary: makeFinish1st(),
    goals: [
      goal('s17_saltos', '3 Saltos Limpos', '3 Saltos', 'clean_jumps', 3),
      goal('s17_estilingue', '4 Estilingues', '4 Estilingues', 'slingshots', 4),
    ],
  },
  18: {
    stageId: 18,
    primary: makeFinish1st(),
    goals: [
      goal('s18_extremas', '4 Finas Extremas', '4 Extremas', 'extreme_near_misses', 4),
      goal('s18_kos', '5 Viaturas K.O.', '5 K.O.s', 'police_takedowns', 5),
    ],
  },
  19: {
    stageId: 19,
    primary: makeTargetTime(165, 4),
    goals: [
      goal('s19_finas', '9 Finas na tempestade', '9 Finas', 'total_near_misses', 9),
      goal('s19_stars', 'Sobreviver ★4', 'Fuga ★4', 'max_stars_survived', 4),
    ],
  },
  20: {
    stageId: 20,
    primary: makeFinish1st(),
    goals: [
      goal('s20_saltos', '3 Saltos Limpos', '3 Saltos', 'clean_jumps', 3),
      goal('s20_kos', '5 Viaturas K.O.', '5 K.O.s', 'police_takedowns', 5),
    ],
  },

  // -------------------- ATO V (★5) --------------------
  21: {
    stageId: 21,
    primary: makeTargetTime(162, 5),
    goals: [
      goal('s21_saltos', '3 Saltos Limpos', '3 Saltos', 'clean_jumps', 3),
      goal('s21_stars', 'Sobreviver ★5', 'Fuga ★5', 'max_stars_survived', 5),
    ],
  },
  22: {
    stageId: 22,
    primary: makeTargetTime(163, 5),
    goals: [
      goal('s22_extremas', '5 Finas Extremas', '5 Extremas', 'extreme_near_misses', 5),
      goal('s22_vacuo', '5s no vácuo', '5s Vácuo', 'slipstream_seconds', 5),
    ],
  },
  23: {
    stageId: 23,
    primary: makeFinish1st(),
    goals: [
      goal('s23_saltos', '3 Saltos Limpos', '3 Saltos', 'clean_jumps', 3),
      goal('s23_kos', '6 Viaturas K.O.', '6 K.O.s', 'police_takedowns', 6),
    ],
  },
  24: {
    stageId: 24,
    primary: makeTargetTime(164, 5),
    goals: [
      goal('s24_finas', '10 Finas na nevasca', '10 Finas', 'total_near_misses', 10),
      goal('s24_stars', 'Sobreviver ★5', 'Fuga ★5', 'max_stars_survived', 5),
    ],
  },
  25: {
    stageId: 25,
    primary: makeFinish1st(),
    goals: [
      goal('s25_extremas', '5 Finas Extremas', '5 Extremas', 'extreme_near_misses', 5),
      goal('s25_stars', 'Sobreviver ★5', 'Fuga ★5', 'max_stars_survived', 5),
    ],
  },
};

export function getTrackTacticalSpec(stageId: StageId): TrackTacticalSpec {
  return CAMPAIGN_TACTICAL_SPECS[stageId] ?? CAMPAIGN_TACTICAL_SPECS[1];
}

export function getTacticalMetricValue(
  telemetry: RaceTelemetry,
  metric: TacticalGoalMetric
): number {
  switch (metric) {
    case 'clean_near_misses':
      return Math.max(0, Math.floor(telemetry.cleanNearMisses));
    case 'extreme_near_misses':
      return Math.max(0, Math.floor(telemetry.extremeNearMisses));
    case 'total_near_misses':
      return Math.max(
        0,
        Math.floor(telemetry.cleanNearMisses) + Math.floor(telemetry.extremeNearMisses)
      );
    case 'slingshots':
      return Math.max(0, Math.floor(telemetry.slingshots));
    case 'slipstream_seconds':
      return Math.max(0, Math.round(telemetry.slipstreamSeconds * 10) / 10);
    case 'police_takedowns':
      return Math.max(0, Math.floor(telemetry.policeTakedowns));
    case 'clean_jumps':
      return Math.max(0, Math.floor(telemetry.cleanJumps));
    case 'max_stars_survived':
      return Math.max(0, Math.floor(telemetry.maxStarsSurvived));
  }
}

export function evaluateCampaignPrimaryObjective(
  stageId: StageId,
  telemetry: Pick<RaceTelemetry, 'position' | 'raceTimeMs'>,
  isRunValid = true
): EvaluatedCampaignObjective {
  const { primary } = getTrackTacticalSpec(stageId);
  if (!isRunValid) {
    return {
      ...primary,
      met: false,
    };
  }
  if (primary.kind === 'finish_1st') {
    return {
      ...primary,
      met: telemetry.position === 1,
    };
  }
  const targetSec = primary.targetTimeSec ?? getRecommendedTargetTimeSec(stageId);
  const elapsedSec = telemetry.raceTimeMs / 1000;
  return {
    ...primary,
    met: elapsedSec <= targetSec,
  };
}

export function evaluateCampaignTacticalGoals(
  stageId: StageId,
  telemetry: RaceTelemetry,
  previouslyCompletedIds: ReadonlyArray<string> = [],
  isRunValid = true
): EvaluatedTacticalGoal[] {
  const spec = getTrackTacticalSpec(stageId);
  const prevSet = new Set(previouslyCompletedIds);

  return spec.goals.map((g) => {
    const currentValue = getTacticalMetricValue(telemetry, g.metric);
    const completed = isRunValid && currentValue >= g.targetValue;
    return {
      id: g.id,
      label: g.label,
      shortLabel: g.shortLabel,
      currentValue,
      targetValue: g.targetValue,
      completed,
      newlyCompleted: isRunValid && completed && !prevSet.has(g.id),
    };
  });
}

export function evaluateCampaignRaceOutcome(params: {
  mode: GameMode;
  stageId: StageId;
  hp: number;
  telemetry: Pick<RaceTelemetry, 'position' | 'raceTimeMs'>;
  isRunValid?: boolean;
  remainingTimeSec?: number | null;
}): 'pass' | 'position_missed' | 'time_missed' | 'wrecked' {
  if (params.isRunValid === false || params.hp <= 0) return 'wrecked';
  if (
    params.remainingTimeSec !== undefined &&
    params.remainingTimeSec !== null &&
    params.remainingTimeSec <= 0
  ) {
    return 'time_missed';
  }
  if (params.mode !== 'arcade') return 'pass';

  const obj = evaluateCampaignPrimaryObjective(
    params.stageId,
    params.telemetry,
    true
  );
  if (!obj.met) {
    return obj.kind === 'target_time' ? 'time_missed' : 'position_missed';
  }
  return 'pass';
}

export function sanitizeCampaignMasteryMap(
  raw: unknown
): Partial<Record<StageId, CampaignTrackMastery>> {
  const out: Partial<Record<StageId, CampaignTrackMastery>> = {};
  if (!raw || typeof raw !== 'object') return out;
  const map = raw as Record<string, unknown>;

  for (const sid of STAGE_ORDER) {
    const entry = map[String(sid)];
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Partial<CampaignTrackMastery>;
    const validIds = new Set(getTrackTacticalSpec(sid).goals.map((g) => g.id));
    const completedGoalIds = Array.isArray(obj.completedGoalIds)
      ? Array.from(
          new Set(
            obj.completedGoalIds.filter(
              (gid): gid is string => typeof gid === 'string' && validIds.has(gid)
            )
          )
        )
      : [];
    const won = Boolean(obj.won);
    const bestPosition =
      typeof obj.bestPosition === 'number' &&
      Number.isInteger(obj.bestPosition) &&
      obj.bestPosition >= 1 &&
      obj.bestPosition <= 6
        ? obj.bestPosition
        : undefined;
    const bestTimeSec =
      typeof obj.bestTimeSec === 'number' && Number.isFinite(obj.bestTimeSec) && obj.bestTimeSec > 0
        ? Math.round(obj.bestTimeSec * 100) / 100
        : undefined;

    if (won || completedGoalIds.length > 0 || bestPosition !== undefined || bestTimeSec !== undefined) {
      out[sid] = {
        won,
        completedGoalIds,
        ...(bestPosition !== undefined ? { bestPosition } : {}),
        ...(bestTimeSec !== undefined ? { bestTimeSec } : {}),
      };
    }
  }
  return out;
}

export function getActChampionshipStatus(
  actId: CampaignActId,
  masteryMap: Partial<Record<StageId, CampaignTrackMastery>> | undefined
): {
  wonCount: number;
  totalTracks: number;
  goalsCompleted: number;
  totalGoals: number;
  completed: boolean;
} {
  const act = getActForStage(
    actId === 1 ? 1 : actId === 2 ? 6 : actId === 3 ? 11 : actId === 4 ? 16 : 21
  );
  let wonCount = 0;
  let goalsCompleted = 0;
  for (const sid of act.stageIds) {
    const entry = masteryMap?.[sid];
    if (entry?.won) wonCount += 1;
    goalsCompleted += Math.min(2, entry?.completedGoalIds?.length ?? 0);
  }
  return {
    wonCount,
    totalTracks: act.stageIds.length,
    goalsCompleted,
    totalGoals: act.stageIds.length * 2,
    completed: wonCount === act.stageIds.length,
  };
}
