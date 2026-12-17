import {
  CAR_SPECS,
  CarPhysicsProfile,
  STAGES,
  STAGE_ORDER,
  getTrackConfig,
  isBonusTrackId,
  migrateLegacyUnlockRank,
} from './stages';
import {
  DISTANCE_METERS_PER_KMH_FACTOR,
  evaluateCampaignRaceOutcome,
  getCampaignEffectiveDistanceMeters,
} from './tacticalCampaign';
import { SteerSensitivity, getSteerSensitivityMultiplier, resolveSteerAxis } from './touchControls';
import {
  AGGRESSION_SPECIAL_HEAL_HP,
  BLUE_CAR_LANE_GLIDE_DURATION_SEC,
  BLUE_CAR_SIGNAL_DURATION_SEC,
  CAMPAIGN_NEMESIS_DUEL_SECONDS,
  CAMPAIGN_NEMESIS_KO_HEAL_HP,
  CAMPAIGN_NEMESIS_SCORE_STEAL,
  CAMPAIGN_NEMESIS_STRIKE_DAMAGE,
  CAMPAIGN_REPAIR_HEAL_HP,
  CAMPAIGN_REPAIR_SPAWN_HP_THRESHOLD,
  CAMPAIGN_REPAIR_SPAWN_INTERVAL_METERS,
  CAMPAIGN_SECTOR_TARGET_QUOTAS,
  CAMPAIGN_SPECIAL_HEAL_HP,
  DAMAGE_NEMESIS_STRIKE,
  GEAR_HI_LUG_THRESHOLD_KMH,
  GEAR_HI_MAX_KMH,
  GEAR_HI_NOS_MAX_KMH,
  NEMESIS_DUEL_SECONDS,
  NEMESIS_KO_HEAL_HP,
  NEMESIS_MAX_HP,
  NEMESIS_SIDE_RAM_INTERVAL_SEC,
  NITRO_CHAIN_HEAL_HP,
  NOS_DRAIN_PER_SEC,
  NOS_MIN_ACTIVATION,
  NOS_NEAR_MISS_CHARGE,
  NOS_NEAR_MISS_POINTS,
  PLAYER_PIT_FISHTAIL_DURATION_SEC,
  PLAYER_PIT_FISHTAIL_FREQ_RAD,
  REPAIR_HEAL_HP,
  REPAIR_SPAWN_HP_THRESHOLD,
  REPAIR_SPAWN_INTERVAL_METERS,
  TRUCK_OVERTAKE_RATIO,
  WORLD_SCROLL_PX_PER_KMH,
} from './constants';
import {
  AnyTrackId,
  CANVAS_H,
  CarId,
  DifficultySystem,
  FloatingText,
  GameMode,
  Gear,
  HIGH_SCORE_STORAGE_KEY,
  HpDegradationStage,
  InputState,
  JetEvent,
  LANE_COUNT,
  LANE_WIDTH,
  NemesisState,
  PLAYER_WIDTH,
  PLAYER_Y,
  PlayerState,
  PoliceCap,
  ROAD_CENTER_X,
  ROAD_WIDTH,
  SkidDirection,
  StageId,
  StandardDifficulty,
  TAKEDOWN_UNLOCK_STORAGE_KEY,
  WantedLevel,
} from './types';

export type { PoliceCap, WantedLevel } from './types';

export const FLOATING_TEXT_STACK_SPACING_PX = 22;
export const COMBAT_HIT_COOLDOWN_SEC = 0.3; // 0.25s-0.35s cooldown on same target

export const STEER_TAU_LOW = 0.115;
export const STEER_TAU_HIGH = 0.195;
export const STEER_LAT_MAX_FRAC_TOP = 0.6;
export const STEER_RETURN_TAU = 0.145;
export const STEER_BRAKE_BONUS = 0.18;
export const STEER_GAS_PENALTY = 0.05;

export const APEX_MIN_CURVATURE = 0.13;
export const APEX_LINE_FILL_TIME = 1.8;
export const APEX_BOOST_FRAC = 0.1;
export const APEX_BOOST_TIME = 1.2;
export const APEX_NITRO_FRAC = 0.08;
export const APEX_CURVE_LOOKAHEAD_PX = 185;
export const APEX_ENTRY_SPEED_DROP_FRAC = 0.08;
export const APEX_ENTRY_LOOKBACK_SEC = 1.5;
export const APEX_SPEED_SAMPLE_INTERVAL_SEC = 0.025;
export const APEX_SPEED_HISTORY_SIZE = 64;
export const APEX_SLIP_FILL_MAX_RATIO = 0.5;
export const APEX_SLIP_RESET_RATIO = 0.8;
export const APEX_LINE_DECAY_RATE = 0.5;
export const APEX_GOOD_LINE_THRESHOLD = 0.6;
export const APEX_PERFECT_LINE_THRESHOLD = 0.9;
export const APEX_PAYOUT_COOLDOWN_SEC = 2.0;
export const APEX_GOOD_EXIT_POINTS = 250;
export const APEX_PERFECT_EXIT_POINTS = 600;

export const CENTRIFUGAL_TAU = 0.3;
export const CENTRIFUGAL_MAX_JERK = 1500;
export const CENTRIFUGAL_STEER_MARGIN = 0.9;
export const CURVE_FILTER_TAU = 0.22;

export const CENTRIFUGAL_RAMP_TIME = 0.4;
export const WALL_BOUNCE_COEF = 0.52;
export const WALL_RECOVERY_BOOST = 1.45;
export const WALL_RECOVERY_TIME = 0.6;
export const WALL_SCRAPE_MAX_DECEL_KMH_PER_S = 28;

export const CREST_UNLOAD_DURATION = 0.35;
export const CREST_GRIP_PENALTY = 0.14;

const WALL_ZEBRA_CURB_PX = 6;
const WALL_TOUCH_EPSILON_PX = 1.5;
const WALL_POST_HIT_TOUCH_PX = 4.5;
const WALL_RECOVERY_PROXIMITY_PX = 6;
const WALL_RECOVERY_REARM_PX = 12;

let wallStateCachedLeftX =
  ROAD_CENTER_X - ROAD_WIDTH * 0.5 + PLAYER_WIDTH * 0.5 + 2 - WALL_ZEBRA_CURB_PX;
let wallStateCachedRightX =
  ROAD_CENTER_X + ROAD_WIDTH * 0.5 - PLAYER_WIDTH * 0.5 - 2 + WALL_ZEBRA_CURB_PX;
let wallStateHitPending = false;
let wallStateHitSide: -1 | 0 | 1 = 0;
let wallStateAgainstSide: -1 | 0 | 1 = 0;
let wallStateRecoveryActive = false;
let wallStateRecoverySide: -1 | 0 | 1 = 0;
let wallStateRecoveryTimer = 0;
let wallStateRecoveryExhaustedSide: -1 | 0 | 1 = 0;
let currentGripSlipPushVx = 0;
let lastFrameTotalLateralVx = 0;
let hasLastFrameTotalLateralVx = false;

export function isPlayerWallRecoveryActive(): boolean {
  return wallStateRecoveryActive;
}

export function getMaxSteerLateralSpeedAtSpeed(
  speedKmh: number,
  maxSpeedKmh: number,
  carId: CarId = 'apex_gt96',
  steerSensitivity: SteerSensitivity = 'standard',
  carProfileOverride?: CarPhysicsProfile
): number {
  const carProfile =
    carProfileOverride ?? CAR_SPECS[carId]?.physics ?? CAR_SPECS.apex_gt96.physics;
  const sensMult = getSteerSensitivityMultiplier(steerSensitivity);
  const speedFrac = clamp(speedKmh / Math.max(180, maxSpeedKmh), 0, 1);
  const speedLatScale = 1 - (1 - STEER_LAT_MAX_FRAC_TOP) * speedFrac;
  return 192 * carProfile.steerAgilityScale * sensMult * speedLatScale;
}

function updateWallProximityAndRecoveryState(
  player: Pick<PlayerState, 'skidDir' | 'speedKmh'> & Partial<Pick<PlayerState, 'x'>>,
  steerInput: number,
  dt: number
): void {
  const safeDt = Math.max(0, Math.min(0.1, dt));

  const wasTouchingLastFrame = wallStateHitPending;
  const lastHitSide = wallStateHitSide;
  wallStateHitPending = false;
  hasLastFrameTotalLateralVx = false;

  if (player.speedKmh <= 1 || player.skidDir !== 0) {
    wallStateAgainstSide = 0;
    wallStateRecoveryActive = false;
    wallStateRecoverySide = 0;
    wallStateRecoveryTimer = 0;
    wallStateRecoveryExhaustedSide = 0;
    currentGripSlipPushVx = 0;
    lastFrameTotalLateralVx = 0;
    return;
  }

  const px = player.x;
  if (px === undefined) {
    wallStateAgainstSide = 0;
    wallStateRecoveryActive = false;
    wallStateRecoverySide = 0;
    wallStateRecoveryTimer = 0;
    return;
  }

  const distLeft = px - wallStateCachedLeftX;
  const distRight = wallStateCachedRightX - px;

  let againstSide: -1 | 0 | 1 = 0;
  if (
    distLeft <= WALL_TOUCH_EPSILON_PX ||
    (wasTouchingLastFrame && lastHitSide === -1 && distLeft <= WALL_POST_HIT_TOUCH_PX)
  ) {
    againstSide = -1;
  } else if (
    distRight <= WALL_TOUCH_EPSILON_PX ||
    (wasTouchingLastFrame && lastHitSide === 1 && distRight <= WALL_POST_HIT_TOUCH_PX)
  ) {
    againstSide = 1;
  }
  wallStateAgainstSide = againstSide;

  let nearSide: -1 | 0 | 1 = 0;
  if (distLeft <= WALL_RECOVERY_PROXIMITY_PX) {
    nearSide = -1;
  } else if (distRight <= WALL_RECOVERY_PROXIMITY_PX) {
    nearSide = 1;
  }

  if (
    (wallStateRecoveryExhaustedSide === -1 && distLeft > WALL_RECOVERY_REARM_PX) ||
    (wallStateRecoveryExhaustedSide === 1 && distRight > WALL_RECOVERY_REARM_PX)
  ) {
    wallStateRecoveryExhaustedSide = 0;
  }

  if (wallStateRecoveryTimer > 0 && wallStateRecoverySide !== 0) {
    const stillSteeringInward = steerInput * -wallStateRecoverySide > 0.05;
    if (stillSteeringInward) {
      wallStateRecoveryTimer = Math.max(0, wallStateRecoveryTimer - safeDt);
      wallStateRecoveryActive = true;
      if (wallStateRecoveryTimer <= 0) {
        wallStateRecoveryExhaustedSide = wallStateRecoverySide;
        wallStateRecoverySide = 0;
      }
    } else {
      wallStateRecoveryActive = false;
      wallStateRecoverySide = 0;
      wallStateRecoveryTimer = 0;
    }
  } else {
    wallStateRecoveryActive = false;
    wallStateRecoverySide = 0;
    if (nearSide !== 0 && nearSide !== wallStateRecoveryExhaustedSide) {
      const steeringInward = steerInput * -nearSide > 0.05;
      if (steeringInward) {
        wallStateRecoverySide = nearSide;
        wallStateRecoveryTimer = Math.max(0, WALL_RECOVERY_TIME - safeDt);
        wallStateRecoveryActive = true;
      }
    }
  }
}

export function getHpDegradationStage(hp: number, maxHp: number): HpDegradationStage {
  if (maxHp <= 0) return 'clean';
  const ratio = hp / maxHp;
  if (ratio >= 0.6) return 'clean';
  if (ratio >= 0.35) return 'steam';
  if (ratio >= 0.15) return 'smoke';
  return 'fire';
}

/**
 * Returns the 4-stage progressive visual damage stage for any vehicle:
 *  - Stage 1 (75%-100% HP): Intact
 *  - Stage 2 (45%-74% HP): Dented / Amassado (scratches, 1 broken headlight, light gray smoke)
 *  - Stage 3 (1%-44% HP): Disfigured / Crítico (crumpled bumpers, cracked windshield, dark smoke + sparks + hood fire, wobble)
 *  - Stage 4 (0% HP): Takedown / Wrecked
 */
export function getVisualDamageStage(hp: number, maxHp: number): 1 | 2 | 3 | 4 {
  if (maxHp <= 0 || hp <= 0) return 4;
  const ratio = hp / maxHp;
  if (ratio >= 0.75) return 1;
  if (ratio >= 0.45) return 2;
  return 3;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function laneToRoadOffset(lane: number): number {
  return (lane + 0.5) * LANE_WIDTH - ROAD_WIDTH / 2;
}

export function laneToX(lane: number, roadCenter = ROAD_CENTER_X): number {
  return roadCenter + laneToRoadOffset(lane);
}

export function xToLane(x: number, roadCenter = ROAD_CENTER_X): number {
  const localX = x - (roadCenter - ROAD_WIDTH / 2);
  return clamp(Math.floor(localX / LANE_WIDTH), 0, LANE_COUNT - 1);
}

export function computeRpm(speedKmh: number, gear: Gear): number {
  if (gear === 'LO') {
    // Modo DRIVE: progressão linear e suave de giros até ~82% da velocidade máxima
    const driveTopKmh = GEAR_HI_MAX_KMH * 0.82;
    return clamp(0.12 + (speedKmh / driveTopKmh) * 0.76, 0.1, 0.88);
  }
  // Modo SPORT: giros mais altos e agressivos até o corte de giro (redline)
  return clamp(0.28 + (speedKmh / GEAR_HI_MAX_KMH) * 0.72, 0.22, 1);
}

export function isLowTorqueInHi(speedKmh: number, gear: Gear, accelerating: boolean): boolean {
  return accelerating && gear === 'HI' && speedKmh < GEAR_HI_LUG_THRESHOLD_KMH;
}

export interface DifficultyModifiers {
  spawnIntervalScale: number;
  maxTrafficDelta: number;
  blueReactionRangePx: number;
  blueSignalDuration: number;
  blueLaneSpeed: number;
  oilChanceScale: number;
  fuelDrainScale: number;
}

export function computeDifficultyModifiers(
  system: DifficultySystem,
  standardLevel: StandardDifficulty,
  totalDistanceMeters: number
): DifficultyModifiers {
  const baseBlueSpeed = LANE_WIDTH / BLUE_CAR_LANE_GLIDE_DURATION_SEC; // ~87.27 px/s (0.55s)
  if (system === 'standard') {
    if (standardLevel === 'easy') {
      return {
        spawnIntervalScale: 1.28,
        maxTrafficDelta: -1,
        blueReactionRangePx: 376,
        blueSignalDuration: BLUE_CAR_SIGNAL_DURATION_SEC,
        blueLaneSpeed: baseBlueSpeed * 0.94,
        oilChanceScale: 0.72,
        fuelDrainScale: 0.84,
      };
    }
    if (standardLevel === 'hard') {
      return {
        spawnIntervalScale: 0.76,
        maxTrafficDelta: 2,
        blueReactionRangePx: 388,
        blueSignalDuration: BLUE_CAR_SIGNAL_DURATION_SEC,
        blueLaneSpeed: baseBlueSpeed * 1.08,
        oilChanceScale: 1.32,
        fuelDrainScale: 1.18,
      };
    }
    return {
      spawnIntervalScale: 1.0,
      maxTrafficDelta: 0,
      blueReactionRangePx: 382,
      blueSignalDuration: BLUE_CAR_SIGNAL_DURATION_SEC,
      blueLaneSpeed: baseBlueSpeed,
      oilChanceScale: 1.0,
      fuelDrainScale: 1.0,
    };
  }

  // Gradual mode: scales smoothly across an 8-stage campaign (~85,000 meters)
  const t = clamp(totalDistanceMeters / 80000, 0, 1);
  return {
    spawnIntervalScale: 1.2 - t * 0.48, // 1.20 -> 0.72
    maxTrafficDelta: Math.round(-1 + t * 4), // -1 -> +3
    blueReactionRangePx: 376 + t * 14,
    blueSignalDuration: BLUE_CAR_SIGNAL_DURATION_SEC,
    blueLaneSpeed: baseBlueSpeed * (0.96 + t * 0.12),
    oilChanceScale: 0.78 + t * 0.58,
    fuelDrainScale: 0.88 + t * 0.3,
  };
}

export function getDifficultyDamageMultiplier(
  system: DifficultySystem,
  standardLevel: StandardDifficulty
): number {
  if (system === 'standard') {
    if (standardLevel === 'easy') return 0.75;
    if (standardLevel === 'hard') return 1.25;
    return 1.0;
  }
  return 1.0;
}

export function computeScaledPlayerDamage(
  baseDamage: number,
  system: DifficultySystem,
  standardLevel: StandardDifficulty
): number {
  if (baseDamage <= 0) return 0;
  return Math.max(1, Math.round(baseDamage * getDifficultyDamageMultiplier(system, standardLevel)));
}

export interface SectorProgressionProfile {
  sectorLevel: number;
  trafficSpeedScale: number;
  blueLaneChangeChance: number;
  truckOvertakeChance: number;
  curveTightnessScale: number;
  chicaneScale: number;
  convoyChance: number;
  obstacleChanceScale: number;
}

/**
 * Progressive sector/level scaling (1 -> 2 -> 3 -> 4+):
 * - Sector 1: moderate traffic, gentle curves, few lane changes
 * - Sector 2: +12% traffic base speed, more frequent blue lane changes, trucks begin overtaking (35%)
 * - Sector 3: tighter diagonal curves & chained chicanes + truck/car convoy formations
 * - Sector 4+: intense highway pace, technical curves, and denser obstacles
 */
export function computeSectorProgression(sectorLevel: number): SectorProgressionProfile {
  const lvl = Math.max(1, Math.floor(sectorLevel));
  if (lvl === 1) {
    return {
      sectorLevel: 1,
      trafficSpeedScale: 1.0,
      blueLaneChangeChance: 0.38,
      truckOvertakeChance: 0,
      curveTightnessScale: 0.78,
      chicaneScale: 0.64,
      convoyChance: 0,
      obstacleChanceScale: 0.85,
    };
  }
  if (lvl === 2) {
    return {
      sectorLevel: 2,
      trafficSpeedScale: 1.12,
      blueLaneChangeChance: 0.74,
      truckOvertakeChance: TRUCK_OVERTAKE_RATIO,
      curveTightnessScale: 0.96,
      chicaneScale: 0.78,
      convoyChance: 0.12,
      obstacleChanceScale: 1.0,
    };
  }
  if (lvl === 3) {
    return {
      sectorLevel: 3,
      trafficSpeedScale: 1.18,
      blueLaneChangeChance: 0.86,
      truckOvertakeChance: TRUCK_OVERTAKE_RATIO,
      curveTightnessScale: 1.14,
      chicaneScale: 0.94,
      convoyChance: 0.42,
      obstacleChanceScale: 1.16,
    };
  }
  const extra = Math.min(4, lvl - 4);
  return {
    sectorLevel: lvl,
    trafficSpeedScale: 1.24 + extra * 0.03,
    blueLaneChangeChance: 0.95,
    truckOvertakeChance: TRUCK_OVERTAKE_RATIO,
    curveTightnessScale: 1.22 + extra * 0.03,
    chicaneScale: 0.98,
    convoyChance: 0.48,
    obstacleChanceScale: 1.32 + extra * 0.05,
  };
}

export interface NosStepResult {
  nos: number;
  nosActive: boolean;
  justActivated: boolean;
}

export function stepNosState(
  nos: number,
  nosActive: boolean,
  nosJustPressed: boolean,
  isBraking: boolean,
  dt: number,
  carId: CarId = 'apex_gt96',
  carProfileOverride?: CarPhysicsProfile
): NosStepResult {
  let active = nosActive;
  let nextNos = nos;
  let justActivated = false;

  if (nosJustPressed && !active && nextNos >= NOS_MIN_ACTIVATION && !isBraking) {
    active = true;
    justActivated = true;
  }

  if (active) {
    if (isBraking) {
      active = false;
    } else {
      const durationMult =
        carProfileOverride?.nosDurationMult ?? CAR_SPECS[carId]?.physics.nosDurationMult ?? 1;
      const drainPerSec = NOS_DRAIN_PER_SEC / durationMult;
      nextNos = Math.max(0, nextNos - drainPerSec * dt);
      if (nextNos <= 0) {
        active = false;
      }
    }
  }

  return { nos: nextNos, nosActive: active, justActivated };
}

export interface NearMissNitroChainResult {
  nos: number;
  chainCount: number;
  points: number;
  label: string;
  isChain: boolean;
  healHp: number;
}

export function applyNearMissNitroChain(
  nos: number,
  nosActive: boolean,
  currentChainCount: number,
  nearMissNosMult = 1
): NearMissNitroChainResult {
  const charge = Math.round(NOS_NEAR_MISS_CHARGE * nearMissNosMult);
  const nextNos = clamp(nos + charge, 0, 100);
  if (nosActive) {
    const nextChain = currentChainCount < 2 ? 2 : currentChainCount + 1;
    const healHp = nextChain >= 3 ? NITRO_CHAIN_HEAL_HP : 0;
    return {
      nos: nextNos,
      chainCount: nextChain,
      points: NOS_NEAR_MISS_POINTS * nextChain,
      label:
        healHp > 0
          ? `NITRO CHAIN x${nextChain}! +${healHp} HP`
          : `NITRO CHAIN x${nextChain}! +NOS`,
      isChain: true,
      healHp,
    };
  }
  return {
    nos: nextNos,
    chainCount: 0,
    points: NOS_NEAR_MISS_POINTS,
    label: 'FINA! +NOS',
    isChain: false,
    healHp: 0,
  };
}

export function applyPlayerHeal(
  currentHp: number | undefined,
  maxHp: number,
  healAmount: number
): { hp: number; healed: number } {
  const safeMax = Math.max(1, maxHp);
  const baseHp = clamp(currentHp ?? safeMax, 0, safeMax);
  if (healAmount <= 0 || baseHp <= 0) {
    return { hp: baseHp, healed: 0 };
  }
  const nextHp = clamp(baseHp + healAmount, 0, safeMax);
  return {
    hp: nextHp,
    healed: Math.max(0, Math.round(nextHp - baseHp)),
  };
}

export function getEffectiveStageDistanceMeters(trackId: AnyTrackId, mode: GameMode): number {
  const base = getTrackConfig(trackId).distanceMeters;
  if (mode === 'arcade' && !isBonusTrackId(trackId)) {
    return getCampaignEffectiveDistanceMeters(trackId);
  }
  return base;
}

export interface CampaignBalanceConfig {
  specialHealHp: number;
  nemesisKoHealHp: number;
  repairHealHp: number;
  repairIntervalMeters: number;
  repairHpThreshold: number;
  nemesisDuelSeconds: number;
  nemesisStrikeDamage: number;
  nemesisScoreSteal: number;
}

export function getCampaignBalanceConfig(mode: GameMode): CampaignBalanceConfig {
  if (mode === 'arcade') {
    return {
      specialHealHp: CAMPAIGN_SPECIAL_HEAL_HP,
      nemesisKoHealHp: CAMPAIGN_NEMESIS_KO_HEAL_HP,
      repairHealHp: CAMPAIGN_REPAIR_HEAL_HP,
      repairIntervalMeters: CAMPAIGN_REPAIR_SPAWN_INTERVAL_METERS,
      repairHpThreshold: CAMPAIGN_REPAIR_SPAWN_HP_THRESHOLD,
      nemesisDuelSeconds: CAMPAIGN_NEMESIS_DUEL_SECONDS,
      nemesisStrikeDamage: CAMPAIGN_NEMESIS_STRIKE_DAMAGE,
      nemesisScoreSteal: CAMPAIGN_NEMESIS_SCORE_STEAL,
    };
  }
  return {
    specialHealHp: AGGRESSION_SPECIAL_HEAL_HP,
    nemesisKoHealHp: NEMESIS_KO_HEAL_HP,
    repairHealHp: REPAIR_HEAL_HP,
    repairIntervalMeters: REPAIR_SPAWN_INTERVAL_METERS,
    repairHpThreshold: REPAIR_SPAWN_HP_THRESHOLD,
    nemesisDuelSeconds: NEMESIS_DUEL_SECONDS,
    nemesisStrikeDamage: DAMAGE_NEMESIS_STRIKE,
    nemesisScoreSteal: 0,
  };
}

export function getCampaignSectorTargetScore(stageId: StageId, sectorStartScore: number): number {
  return Math.max(0, Math.floor(sectorStartScore)) + CAMPAIGN_SECTOR_TARGET_QUOTAS[stageId];
}

export function evaluateCampaignStageFinish(params: {
  mode: GameMode;
  stageId: StageId;
  hp: number;
  position: number;
  raceTimeMs: number;
}): 'pass' | 'position_missed' | 'time_missed' | 'wrecked' {
  return evaluateCampaignRaceOutcome({
    mode: params.mode,
    stageId: params.stageId,
    hp: params.hp,
    telemetry: {
      position: params.position,
      raceTimeMs: params.raceTimeMs,
    },
  });
}

export interface SpeedStepResult {
  speedKmh: number;
  gear: Gear;
  rpm: number;
  shiftedTo: Gear | null;
  lowTorque: boolean;
  isDecelerating: boolean;
}

const SPEED_STEP_RESULT_SCRATCH: SpeedStepResult = {
  speedKmh: 0,
  gear: 'LO',
  rpm: 0,
  shiftedTo: null,
  lowTorque: false,
  isDecelerating: false,
};

export function stepSpeedAndGear(
  player: Pick<PlayerState, 'speedKmh' | 'gear' | 'transmission'> & { nosActive?: boolean },
  input: Pick<InputState, 'accelerate' | 'brake' | 'shiftJustPressed' | 'autoGas'>,
  dt: number,
  options?: {
    isRaining?: boolean;
    carId?: CarId;
    overdriveSpeedBonusKmh?: number;
    carProfile?: CarPhysicsProfile;
    roadSlopeGrade?: number;
  }
): SpeedStepResult {
  const carProfile =
    options?.carProfile ??
    CAR_SPECS[options?.carId ?? 'apex_gt96']?.physics ??
    CAR_SPECS.apex_gt96.physics;
  const overdriveBonus = Math.max(0, options?.overdriveSpeedBonusKmh ?? 0);
  const nosSpeedBonus = carProfile.nosSpeedBonusKmh ?? 0;
  const slopeGrade = clamp(options?.roadSlopeGrade ?? 0, -1, 1);
  // Resposta física leve de relevo (±6% em velocidade máx./aceleração; Nitro mantém força total em subidas)
  const slopeTopSpeedMult = 1 - slopeGrade * 0.06;
  const slopeAccelMult = 1 - slopeGrade * 0.06;
  const slopeNosTopMult = slopeGrade < 0 ? 1 + -slopeGrade * 0.03 : 1;
  const baseMaxHiNormal = GEAR_HI_MAX_KMH + carProfile.topSpeedDeltaKmh + overdriveBonus;
  const maxHiNormal = Math.round(baseMaxHiNormal * slopeTopSpeedMult);
  const maxHiNos = Math.round(
    (GEAR_HI_NOS_MAX_KMH + carProfile.topSpeedDeltaKmh + nosSpeedBonus + overdriveBonus) *
      slopeNosTopMult
  );

  let gear: Gear = player.gear;
  let shiftedTo: Gear | null = null;
  const startSpeed = player.speedKmh;
  let speed = startSpeed;
  const nosBoost = Boolean(player.nosActive);

  const isAccelerating = (input.accelerate || input.autoGas || nosBoost) && !input.brake;

  // Seletor de Modo de Condução: DRIVE ('LO') vs SPORT ('HI')
  if (input.shiftJustPressed) {
    gear = gear === 'LO' ? 'HI' : 'LO';
    shiftedTo = gear;
  } else if (player.transmission === 'AUTO' && nosBoost && gear === 'LO' && speed >= 165) {
    // Em AUTO com NOS ativo em alta velocidade, engata SPORT automaticamente
    gear = 'HI';
    shiftedTo = 'HI';
  }

  // Impulso imediato ao ativar o modo SPORT em velocidade de cruzeiro
  if (shiftedTo === 'HI' && carProfile.shiftSpeedMult > 1.1 && speed >= 120) {
    speed = Math.min(maxHiNormal, speed + 8 * carProfile.shiftSpeedMult);
  }

  const driveMaxSpeed = Math.round(maxHiNormal * 0.82);
  const lowTorque = false;
  const topHiSpeed = nosBoost ? maxHiNos : maxHiNormal;

  if (input.brake) {
    // Simcade braking: decisive Frame-1 speed reduction with progressive high-speed aero bite
    const highSpeedBrakeAssist = Math.max(0, speed - 180);
    const wetBrake = (carProfile.rainGripBonus ? 320 : 280) + highSpeedBrakeAssist * 0.28;
    const dryBrake = 385 + highSpeedBrakeAssist * 0.42;
    const brakeDecel = options?.isRaining ? wetBrake : dryBrake;
    speed -= brakeDecel * dt;
  } else if (isAccelerating) {
    const accelMult = carProfile.accelScale;
    if (nosBoost) {
      // Intense NOS surge pushing smoothly past 400 up to maxHiNos (valoriza o Nitro nas subidas)
      const nosSlopeBonus = slopeGrade < 0 ? 1 + -slopeGrade * 0.04 : 1;
      speed += 185 * (0.65 + 0.35 * accelMult) * nosSlopeBonus * dt;
      if (speed > maxHiNos) speed = maxHiNos;
    } else if (gear === 'LO') {
      // Modo DRIVE: aceleração mais suave e progressiva, velocidade final controlada (~82% do limite)
      if (speed < driveMaxSpeed) {
        const ratio = clamp(1 - (speed / driveMaxSpeed) * 0.45, 0.26, 1);
        speed += 134 * accelMult * slopeAccelMult * ratio * dt;
        if (speed > driveMaxSpeed) speed = driveMaxSpeed;
      } else {
        speed -= 75 * dt;
        if (speed < driveMaxSpeed) speed = driveMaxSpeed;
      }
    } else {
      // Modo SPORT: aceleração agressiva desde baixa velocidade e velocidade máxima liberada (100%)
      if (speed > maxHiNormal) {
        // Gently bleed down from NOS overspeed back to car's top speed
        speed -= 52 * dt;
        if (speed < maxHiNormal) speed = maxHiNormal;
      } else {
        const sportRatio = clamp(1 - (speed / maxHiNormal) * 0.46, 0.25, 1);
        speed +=
          172 *
          accelMult *
          slopeAccelMult *
          (carProfile.shiftSpeedMult > 1.1 ? 1.14 : 1) *
          sportRatio *
          dt;
        if (speed > maxHiNormal) speed = maxHiNormal;
      }
    }
  } else {
    speed -= (32 + speed * 0.14) * (1 + slopeGrade * 0.18) * dt;
  }

  speed = clamp(speed, 0, Math.max(topHiSpeed, maxHiNos));
  const rpm = computeRpm(Math.min(speed, Math.max(baseMaxHiNormal, maxHiNormal)), gear);
  const isDecelerating = input.brake || speed < startSpeed - 0.5;

  SPEED_STEP_RESULT_SCRATCH.speedKmh = speed;
  SPEED_STEP_RESULT_SCRATCH.gear = gear;
  SPEED_STEP_RESULT_SCRATCH.rpm = rpm;
  SPEED_STEP_RESULT_SCRATCH.shiftedTo = shiftedTo;
  SPEED_STEP_RESULT_SCRATCH.lowTorque = lowTorque;
  SPEED_STEP_RESULT_SCRATCH.isDecelerating = isDecelerating;
  return SPEED_STEP_RESULT_SCRATCH;
}

export function getCarMaxSpeedKmh(
  carId: CarId = 'apex_gt96',
  carProfileOverride?: CarPhysicsProfile
): number {
  const delta = carProfileOverride?.topSpeedDeltaKmh ?? CAR_SPECS[carId]?.physics.topSpeedDeltaKmh ?? 0;
  return GEAR_HI_MAX_KMH + delta;
}

export interface SkidUpdateResult {
  skidDir: SkidDirection;
  skidTimer: number;
  skidRecoveryProgress: number;
  recovered: boolean;
  failedToCrash: boolean;
  lateralVelocity: number;
  pitFishtailActive?: boolean;
}

export function stepSkidAndSteer(
  player: Pick<PlayerState, 'skidDir' | 'skidTimer' | 'skidRecoveryProgress' | 'speedKmh'> &
    Partial<Pick<PlayerState, 'pitFishtailTimer' | 'pitFishtailDir' | 'pitFishtailPhase' | 'x'>>,
  input: Pick<InputState, 'left' | 'right'> & Partial<Pick<InputState, 'steerAxis'>>,
  dt: number,
  carId: CarId = 'apex_gt96',
  steerSensitivity: SteerSensitivity = 'standard',
  carProfileOverride?: CarPhysicsProfile
): SkidUpdateResult {
  const carProfile =
    carProfileOverride ?? CAR_SPECS[carId]?.physics ?? CAR_SPECS.apex_gt96.physics;
  const steerInput = resolveSteerAxis(input);
  updateWallProximityAndRecoveryState(player, steerInput, dt);

  // Rear-Quarter PIT Fishtail Instability (~0.72s): rear end wags/oscillates laterally
  // until player counter-steers into the opposite side to stabilize, or the ~0.72s window decays.
  const pitTimer = player.pitFishtailTimer ?? 0;
  if (pitTimer > 0) {
    const pitDir = ((player.pitFishtailDir || player.skidDir || 1) as SkidDirection);
    const isCounterSteering = Math.abs(steerInput) >= 0.18 && Math.sign(steerInput) === -pitDir;
    const nextPhase = (player.pitFishtailPhase ?? 0) + dt * PLAYER_PIT_FISHTAIL_FREQ_RAD;
    const nextPitTimer = Math.max(0, pitTimer - dt);
    let recovery = player.skidRecoveryProgress;

    if (isCounterSteering) {
      recovery += 3.45 * carProfile.skidRecoveryScale * dt;
    } else {
      recovery = Math.max(0, recovery - 0.35 * dt);
    }

    player.pitFishtailPhase = nextPhase;
    player.pitFishtailTimer = nextPitTimer;

    if (recovery >= 1) {
      player.pitFishtailTimer = 0;
      player.pitFishtailDir = 0;
      player.pitFishtailPhase = 0;
      return {
        skidDir: 0,
        skidTimer: 0,
        skidRecoveryProgress: 0,
        recovered: true,
        failedToCrash: false,
        lateralVelocity: steerInput * 125 * carProfile.steerAgilityScale,
        pitFishtailActive: false,
      };
    }

    if (nextPitTimer <= 0) {
      player.pitFishtailTimer = 0;
      player.pitFishtailDir = 0;
      player.pitFishtailPhase = 0;
      return {
        skidDir: 0,
        skidTimer: 0,
        skidRecoveryProgress: 0,
        recovered: false,
        failedToCrash: false,
        lateralVelocity: steerInput * 110 * carProfile.steerAgilityScale,
        pitFishtailActive: false,
      };
    }

    const decayRatio = clamp(nextPitTimer / PLAYER_PIT_FISHTAIL_DURATION_SEC, 0.25, 1);
    const oscMag = isCounterSteering ? 18 : 84 * decayRatio;
    const baseDrift = isCounterSteering ? 12 : 64 * decayRatio;
    const wrongSteerBias = Math.abs(steerInput) >= 0.18 && Math.sign(steerInput) === pitDir ? 42 : 0;
    const lateralVelocity =
      pitDir * (baseDrift + wrongSteerBias) + Math.sin(nextPhase) * oscMag;

    return {
      skidDir: pitDir,
      skidTimer: nextPitTimer,
      skidRecoveryProgress: recovery,
      recovered: false,
      failedToCrash: false,
      lateralVelocity,
      pitFishtailActive: true,
    };
  }

  if (player.skidDir === 0) {
    // 16-bit Arcade 1:1 Steering: Frame-1 full lateral velocity with zero speed-damping or ramp lag
    const sensMult = getSteerSensitivityMultiplier(steerSensitivity);
    return {
      skidDir: 0,
      skidTimer: 0,
      skidRecoveryProgress: 0,
      recovered: false,
      failedToCrash: false,
      lateralVelocity: steerInput * 192 * carProfile.steerAgilityScale * sensMult,
    };
  }

  const isCounterSteering = Math.abs(steerInput) >= 0.18 && Math.sign(steerInput) === -player.skidDir;
  let recovery = player.skidRecoveryProgress;
  let timer = player.skidTimer - dt;

  if (isCounterSteering) {
    recovery += 2.85 * carProfile.skidRecoveryScale * dt;
  } else {
    recovery = Math.max(0, recovery - 0.5 * dt);
  }

  if (recovery >= 1) {
    return {
      skidDir: 0,
      skidTimer: 0,
      skidRecoveryProgress: 0,
      recovered: true,
      failedToCrash: false,
      lateralVelocity: steerInput * 115 * carProfile.steerAgilityScale,
    };
  }

  if (timer <= 0) {
    // Never explode or drop to 0 km/h when counter-steer window expires
    return {
      skidDir: 0,
      skidTimer: 0,
      skidRecoveryProgress: 0,
      recovered: false,
      failedToCrash: false,
      lateralVelocity: 0,
    };
  }

  // Skid lateral drift is strictly independent of Nitro speed
  const driftSpeed = isCounterSteering ? 15 : 122;
  const pushBias = Math.abs(steerInput) >= 0.18 && Math.sign(steerInput) === player.skidDir ? 48 : 0;

  return {
    skidDir: player.skidDir,
    skidTimer: timer,
    skidRecoveryProgress: recovery,
    recovered: false,
    failedToCrash: false,
    lateralVelocity: player.skidDir * (driftSpeed + pushBias),
  };
}

export function stepPlayerRecoil(
  player: Pick<PlayerState, 'recoilVx' | 'recoilTimer'>,
  dt: number
): { recoilVx: number; recoilTimer: number; lateralStepPx: number } {
  const timer = player.recoilTimer ?? 0;
  const vx = player.recoilVx ?? 0;
  if (timer <= 0 || Math.abs(vx) < 1) {
    return { recoilVx: 0, recoilTimer: 0, lateralStepPx: 0 };
  }
  const nextTimer = Math.max(0, timer - dt);
  const nextVx = nextTimer <= 0 ? 0 : vx * Math.max(0, 1 - dt * 6.5);
  return {
    recoilVx: nextVx,
    recoilTimer: nextTimer,
    lateralStepPx: vx * dt,
  };
}

function smoothCosine(t: number): number {
  const c = clamp(t, 0, 1);
  return 0.5 - 0.5 * Math.cos(Math.PI * c);
}

export const ROAD_SECTION_CYCLE_PX = 3600;

export function getStageCurveAmplitude(trackId: AnyTrackId, sectorLevel?: number): number {
  const stage = getTrackConfig(trackId);
  const defaultLevel = isBonusTrackId(trackId) ? 6 : trackId;
  const effectiveLevel = Math.max(1, sectorLevel ?? defaultLevel);
  const sectorProg = computeSectorProgression(effectiveLevel);
  const baseCurve = effectiveLevel >= 4 ? Math.max(stage.curveAmplitude, 18) : stage.curveAmplitude;
  const raw = Math.round(baseCurve * 1.72 * sectorProg.curveTightnessScale);
  const minAmp = effectiveLevel === 1 ? 22 : effectiveLevel === 2 ? 26 : 30;
  const maxAmp =
    stage.extraHalfWidthBase > 0
      ? effectiveLevel >= 3
        ? 34
        : 30
      : effectiveLevel === 1
        ? 26
        : effectiveLevel === 2
          ? 32
          : 42;
  return clamp(raw, minAmp, maxAmp);
}

/**
 * Continuous Road Fighter-style track curvature at a given forward worldY coordinate.
 * Combines straightaways, long left/right diagonal bends, and smooth S-chicanes.
 */
export function getRoadCurveOffsetAtWorldY(
  worldY: number,
  trackId: AnyTrackId = 1,
  mirrorMode = false,
  progress?: number,
  sectorLevel?: number
): number {
  const stage = getTrackConfig(trackId);
  const defaultLevel = isBonusTrackId(trackId) ? 6 : trackId;
  const effectiveLevel = Math.max(1, sectorLevel ?? defaultLevel);
  const sectorProg = computeSectorProgression(effectiveLevel);
  const amp = getStageCurveAmplitude(trackId, effectiveLevel);
  const chicaneScale = sectorProg.chicaneScale;
  const w = ((worldY % ROAD_SECTION_CYCLE_PX) + ROAD_SECTION_CYCLE_PX) % ROAD_SECTION_CYCLE_PX;

  let raw = 0;
  if (w < 320) {
    // 1. Straightaway lead-in
    raw = 0;
  } else if (w < 700) {
    // 2. Diagonal curve right entry
    raw = amp * smoothCosine((w - 320) / 380);
  } else if (w < 860) {
    // 3. Right curve apex
    raw = amp;
  } else if (w < 1380) {
    // 4. Long cross-screen diagonal sweep (right -> left)
    raw = amp * (1 - 2 * smoothCosine((w - 860) / 520));
  } else if (w < 1540) {
    // 5. Left curve apex
    raw = -amp;
  } else if (w < 1920) {
    // 6. Diagonal curve return to center
    raw = -amp * (1 - smoothCosine((w - 1540) / 380));
  } else if (w < 2380) {
    // 7. Straightaway in Sector 1-2; chained technical bend leading into S-chicane in Sector 3+
    if (effectiveLevel >= 3 && w >= 2000 && w < 2360) {
      if (w < 2180) {
        raw = amp * 0.72 * smoothCosine((w - 2000) / 180);
      } else {
        raw = amp * 0.72 * (1 - smoothCosine((w - 2180) / 180));
      }
    } else {
      raw = 0;
    }
  } else if (w < 2660) {
    // 8a. S-chicane left entry
    raw = -amp * chicaneScale * smoothCosine((w - 2380) / 280);
  } else if (w < 3040) {
    // 8b. S-chicane continuous sweep (left -> right)
    raw = amp * chicaneScale * (-1 + 2 * smoothCosine((w - 2660) / 380));
  } else if (w < 3320) {
    // 8c. S-chicane exit back to center
    raw = amp * chicaneScale * (1 - smoothCosine((w - 3040) / 280));
  } else {
    // 9. Straight exit
    raw = 0;
  }

  // Keep the first ~300px off the starting line straight, and ease cleanly near bridges / finish
  if (worldY >= 0 && worldY < 320) {
    raw = 0;
  }

  if (progress !== undefined) {
    const p = clamp(progress, 0, 1);
    let envelope = 1;
    if (p > 0.92) {
      envelope *= clamp((1 - p) / 0.08, 0, 1);
    }
    if (stage.bridgeRange && p >= stage.bridgeRange[0] - 0.03 && p <= stage.bridgeRange[1] + 0.03) {
      const [b0, b1] = stage.bridgeRange;
      if (p < b0) {
        envelope *= 1 - 0.85 * clamp((p - (b0 - 0.03)) / 0.03, 0, 1);
      } else if (p > b1) {
        envelope *= 0.15 + 0.85 * clamp((p - b1) / 0.03, 0, 1);
      } else {
        envelope *= 0.15;
      }
    }
    raw *= envelope;
  }

  return mirrorMode ? -raw : raw;
}

export function getRoadCenterX(
  worldY: number,
  trackId: AnyTrackId = 1,
  mirrorMode = false,
  progress?: number,
  sectorLevel?: number
): number {
  return ROAD_CENTER_X + getRoadCurveOffsetAtWorldY(worldY, trackId, mirrorMode, progress, sectorLevel);
}

export function getRoadCurveSlope(
  worldY: number,
  trackId: AnyTrackId = 1,
  mirrorMode = false,
  progress?: number,
  sectorLevel?: number
): number {
  const cAhead = getRoadCenterX(worldY + 14, trackId, mirrorMode, progress, sectorLevel);
  const cBehind = getRoadCenterX(worldY - 14, trackId, mirrorMode, progress, sectorLevel);
  return (cAhead - cBehind) / 28;
}

/**
 * Gentle outward centrifugal push during sharp curves above 300 km/h
 * to reward active steering and counter-steering.
 */
export function computeCentrifugalPush(speedKmh: number, curveSlope: number): number {
  if (speedKmh <= 300 || Math.abs(curveSlope) < 0.035) {
    return 0;
  }
  const speedFactor = clamp((speedKmh - 300) / 165, 0, 1.15);
  const curveIntensity = clamp((Math.abs(curveSlope) - 0.035) / 0.24, 0, 1.25);
  return -Math.sign(curveSlope) * speedFactor * curveIntensity * 44;
}

/**
 * Real outward centrifugal force on medium and tight curves proportional to speed
 * and curve slope/radius. Guarantees that if the player releases steering on a curve
 * (even with Auto-Gás enabled), the car inevitably drifts out of the lane and hits
 * the outside shoulder/guardrail, while remaining responsive and controllable when steering.
 */
export function computeActiveCurveCentrifugalForce(
  speedKmh: number,
  curveSlope: number,
  curveOffsetRatio = 0,
  carId: CarId = 'apex_gt96',
  difficultyScale = 1.0,
  effectiveGripStat?: number,
  carProfileOverride?: CarPhysicsProfile,
  tcsEnabled = true,
  driveMode: 'DRIVE' | 'SPORT' = 'DRIVE',
  maxSpeedKmh?: number,
  trackCurvature?: number
): number {
  const carSpec = CAR_SPECS[carId] ?? CAR_SPECS.apex_gt96;
  const carPhys = carProfileOverride ?? carSpec.physics;

  let targetPush = 0;

  if (!carPhys.zeroCurveSpeedLoss && speedKmh > 70) {
    // Higher grip cars resist lateral push slightly better, RWD / low-grip cars feel livelier
    const gripStat = clamp(effectiveGripStat ?? carSpec.stats.grip ?? 7, 4, 10);
    const gripResistance = 1.18 - ((gripStat - 4) / 6) * 0.26; // 1.18 (low grip) .. 0.92 (max grip)

    // TCS ON garante maior aderência lateral nas curvas; TCS OFF reduz aderência lateral em alta velocidade
    const tcsCurveMult = tcsEnabled ? (driveMode === 'DRIVE' ? 0.80 : 0.92) : 1.22;
    const diffScale = clamp(difficultyScale, 0.8, 1.25);

    if (trackCurvature !== undefined) {
      const absCurv = Math.abs(trackCurvature);
      if (absCurv >= 0.012) {
        // Simcade centrifugal force: proportional to (speedKmh / maxSpeed)^2 * currentCurvature,
        // with steep overspeed surge above 320 km/h so entering medium/tight curves flat-out breaks grip and washes wide.
        // Right curve (curvature > 0) pushes left (-x, outside); left curve (< 0) pushes right (+x, outside)
        const refMaxSpeed = Math.max(140, maxSpeedKmh ?? GEAR_HI_MAX_KMH + (carPhys.topSpeedDeltaKmh ?? 0));
        const speedRatio = clamp(speedKmh / refMaxSpeed, 0, 1.32);
        const speedSq = speedRatio * speedRatio;
        const overspeedExcess = speedRatio > 0.72 ? speedRatio - 0.72 : 0;
        const over240 = speedKmh > 240 ? (speedKmh - 240) / 70 : 0;
        const highSpeedSurge =
          1 + overspeedExcess * overspeedExcess * 1.9 + over240 * 0.85 + over240 * over240 * 1.1;
        const rawPush =
          -trackCurvature * speedSq * highSpeedSurge * 215 * gripResistance * tcsCurveMult * diffScale;
        targetPush = clamp(rawPush, -480, 480);
      }
    } else if (speedKmh > 95) {
      const absSlope = Math.abs(curveSlope);
      const absApex = Math.abs(curveOffsetRatio);
      if (absSlope >= 0.014 || absApex >= 0.14) {
        const normSpeed = clamp((speedKmh - 95) / 300, 0, 1.24);
        const speedCurveMult = 0.3 + normSpeed * 0.74 + normSpeed * normSpeed * 0.38;
        const slopeIntensity = absSlope >= 0.014 ? clamp((absSlope - 0.014) / 0.2, 0, 1.38) : 0;
        const apexIntensity = absApex >= 0.14 ? clamp((absApex - 0.14) / 0.84, 0, 1.18) : 0;
        const slopeDir = curveSlope !== 0 ? -Math.sign(curveSlope) : 0;
        const apexDir = curveOffsetRatio !== 0 ? -Math.sign(curveOffsetRatio) : 0;

        const rawPush =
          (slopeDir * slopeIntensity * 94 + apexDir * apexIntensity * 46) *
          speedCurveMult *
          gripResistance *
          tcsCurveMult *
          diffScale;

        targetPush = clamp(rawPush, -146, 146);
      }
    }
  }

  return targetPush;
}

export interface WeightAndDriftStepResult {
  lateralVelocity: number;
  steerMomentumVx: number;
  driftAngle: number;
  driftSpeedLossKmh: number;
  counterSteerSpeedRecoveryKmh?: number;
  driftNosGain?: number;
  counterSteerActive: boolean;
  overSliding: boolean;
  emitTireMarks: boolean;
  emitDriftSmoke: boolean;
  slipRatio: number;
}

const WEIGHT_DRIFT_RESULT_SCRATCH: WeightAndDriftStepResult = {
  lateralVelocity: 0,
  steerMomentumVx: 0,
  driftAngle: 0,
  driftSpeedLossKmh: 0,
  counterSteerSpeedRecoveryKmh: 0,
  driftNosGain: 0,
  counterSteerActive: false,
  overSliding: false,
  emitTireMarks: false,
  emitDriftSmoke: false,
  slipRatio: 0,
};

/**
 * Models lateral weight transfer, rear slip/drift angle, grip limit slip-out,
 * braking front weight transfer (turn-in bite), and counter-steer stabilization.
 */
export function stepPlayerWeightAndDrift(
  player: Pick<PlayerState, 'speedKmh' | 'skidDir'> &
    Partial<Pick<PlayerState, 'steerMomentumVx' | 'driftAngle' | 'nosActive'>>,
  input: Pick<InputState, 'left' | 'right'> &
    Partial<Pick<InputState, 'brake' | 'steerAxis' | 'accelerate' | 'autoGas'>>,
  baseSteerVelocity: number,
  roadSlope: number,
  dt: number,
  carId: CarId = 'apex_gt96',
  carProfileOverride?: CarPhysicsProfile,
  effectiveGripStat?: number,
  tcsOptions?: {
    tcsEnabled?: boolean;
    driveMode?: 'DRIVE' | 'SPORT';
    centrifugalForce?: number;
    maxSpeedKmh?: number;
    isRaining?: boolean;
    currentCurvature?: number;
    crestUnloadActive?: boolean;
  }
): WeightAndDriftStepResult {
  const carSpec = CAR_SPECS[carId] ?? CAR_SPECS.apex_gt96;
  const carPhys = carProfileOverride ?? carSpec.physics;
  const steerInput = resolveSteerAxis(input);
  const prevMomentumVx = player.steerMomentumVx ?? 0;
  const prevDrift = player.driftAngle ?? 0;
  const tcsEnabled = tcsOptions?.tcsEnabled ?? true;
  const driveMode = tcsOptions?.driveMode ?? 'DRIVE';
  const centrifugalForce = tcsOptions?.centrifugalForce ?? 0;
  const maxSpeedKmh = Math.max(180, tcsOptions?.maxSpeedKmh ?? GEAR_HI_MAX_KMH + (carPhys.topSpeedDeltaKmh ?? 0));
  const isRaining = Boolean(tcsOptions?.isRaining);
  const currentCurvature = tcsOptions?.currentCurvature ?? roadSlope;

  // During active collision skid, defer to collision skid velocity while keeping drift angle aligned
  if (player.skidDir !== 0) {
    currentGripSlipPushVx = 0;
    const skidDrift = clamp(prevDrift + (player.skidDir * 0.85 - prevDrift) * Math.min(1, dt * 10), -1, 1);
    WEIGHT_DRIFT_RESULT_SCRATCH.lateralVelocity = baseSteerVelocity;
    WEIGHT_DRIFT_RESULT_SCRATCH.steerMomentumVx = baseSteerVelocity;
    WEIGHT_DRIFT_RESULT_SCRATCH.driftAngle = skidDrift;
    WEIGHT_DRIFT_RESULT_SCRATCH.driftSpeedLossKmh = 0;
    WEIGHT_DRIFT_RESULT_SCRATCH.counterSteerSpeedRecoveryKmh = 0;
    WEIGHT_DRIFT_RESULT_SCRATCH.driftNosGain = 0;
    WEIGHT_DRIFT_RESULT_SCRATCH.counterSteerActive =
      Math.abs(steerInput) >= 0.15 && Math.sign(steerInput) === -player.skidDir;
    WEIGHT_DRIFT_RESULT_SCRATCH.overSliding = false;
    WEIGHT_DRIFT_RESULT_SCRATCH.emitTireMarks = true;
    WEIGHT_DRIFT_RESULT_SCRATCH.emitDriftSmoke = true;
    WEIGHT_DRIFT_RESULT_SCRATCH.slipRatio = 1;
    return WEIGHT_DRIFT_RESULT_SCRATCH;
  }

  const gripStat = clamp(effectiveGripStat ?? carSpec.stats.grip ?? 7, 4, 10);
  const drivetrainStr = (carSpec.drivetrain ?? 'RWD').toUpperCase();
  const isRwd = drivetrainStr.includes('RWD') || drivetrainStr.includes('TRASEIRA') || carPhys.curveDriftFactor > 4;
  const isAwd = drivetrainStr.includes('AWD') || drivetrainStr.includes('4WD') || drivetrainStr.includes('INTEGRAL');

  // TCS ON: menos derrapagem traseira e maior estabilidade; TCS OFF: facilita entrar e manter drifts mais longos
  const tcsDriftFactor = tcsEnabled ? (driveMode === 'DRIVE' ? 0.72 : 0.86) : 1.36;

  // Liveliness factor: RWD and lower-grip cars step out more; AWD / high-grip cars track cleaner
  const driftLiveliness =
    (isRwd ? 1.24 : isAwd ? 0.82 : 1.0) *
    (1.18 - ((gripStat - 4) / 6) * 0.34) *
    tcsDriftFactor;

  // 1. Weighted Exponential Steering (speed-scaled tau & max lateral velocity + weight-transfer authority)
  const directionSnap =
    steerInput !== 0 &&
    Math.abs(prevMomentumVx) > 2 &&
    Math.sign(steerInput) !== Math.sign(prevMomentumVx);

  const speedFrac = clamp(player.speedKmh / maxSpeedKmh, 0, 1);
  const speedLatScale = 1 - (1 - STEER_LAT_MAX_FRAC_TOP) * speedFrac;
  const isFullThrottle = !input.brake && Boolean(input.accelerate || input.autoGas);
  const lateralAuthorityMult = input.brake
    ? 1 + STEER_BRAKE_BONUS
    : isFullThrottle
      ? 1 - STEER_GAS_PENALTY * speedFrac * speedFrac
      : 1;

  const effectiveSpeedLatScale = wallStateRecoveryActive ? 1 : speedLatScale;
  const recoveryAuthorityMult = wallStateRecoveryActive ? WALL_RECOVERY_BOOST : 1;
  const targetLateralVx =
    steerInput === 0
      ? 0
      : baseSteerVelocity * effectiveSpeedLatScale * lateralAuthorityMult * recoveryAuthorityMult;
  const steerTau =
    steerInput === 0
      ? STEER_RETURN_TAU
      : STEER_TAU_LOW + (STEER_TAU_HIGH - STEER_TAU_LOW) * speedFrac;
  const safeDt = Math.max(0, dt);
  const steerAlpha = safeDt > 0 ? 1 - Math.exp(-safeDt / steerTau) : 0;
  let nextMomentumVx = prevMomentumVx + (targetLateralVx - prevMomentumVx) * steerAlpha;
  if (steerInput === 0 && Math.abs(nextMomentumVx) < 0.05) {
    nextMomentumVx = 0;
  }

  // 2. Lateral Grip Limit & Simcade Slip Evaluation (|centrifugalForce| + |steerDemand| > gripLimit)
  const gripBase = (158 + (gripStat - 4) * 12) * (isAwd ? 1.06 : isRwd ? 0.93 : 1.0);
  const rainGripScale = isRaining ? (carPhys.rainGripBonus ? 0.90 : 0.80) : 1.0;
  const tcsGripScale = tcsEnabled ? (driveMode === 'DRIVE' ? 1.06 : 1.0) : 0.86;
  const brakeGripBonus = input.brake && player.speedKmh <= 265 ? 1.16 : 1.0;
  const crestGripScale = tcsOptions?.crestUnloadActive ? 1 - CREST_GRIP_PENALTY : 1.0;
  const gripLimit = gripBase * rainGripScale * tcsGripScale * brakeGripBonus * crestGripScale;

  const absCentrifugal = Math.abs(centrifugalForce);
  const absCurvature = Math.abs(currentCurvature);
  const speedRatioForGrip = clamp(player.speedKmh / maxSpeedKmh, 0, 1.32);
  const steerDemand = Math.abs(nextMomentumVx) * (0.48 + 0.36 * speedRatioForGrip);
  const lateralDemand = absCentrifugal + steerDemand;
  const inCurveZone = absCentrifugal > 18 || absCurvature > 0.14;
  const unbrakedOverspeedCurve =
    !input.brake && player.speedKmh > 240 && absCurvature > 0.72;

  let gripSlipExcess = 0;
  if (inCurveZone && player.speedKmh > 110 && lateralDemand > gripLimit) {
    gripSlipExcess = clamp((lateralDemand - gripLimit) / Math.max(45, gripLimit), 0, 1.5);
  }
  if (unbrakedOverspeedCurve) {
    const over240Frac = clamp((player.speedKmh - 240) / 75, 0.12, 1.25);
    const curveFrac = clamp((absCurvature - 0.65) / 1.15, 0.25, 1.25);
    gripSlipExcess = Math.max(gripSlipExcess, clamp(over240Frac * curveFrac * 1.05, 0.16, 1.5));
  }
  const gripExceeded = gripSlipExcess > 0.02;

  // 3. Slip / Drift Angle & Subtle Counter-Steer Dynamics
  const highSpeedRatio = clamp((player.speedKmh - (tcsEnabled ? 132 : 112)) / 225, 0, 1.15);
  const counterSteerActive =
    steerInput !== 0 &&
    Math.abs(prevDrift) >= 0.18 &&
    Math.sign(steerInput) === -Math.sign(prevDrift);

  const maxDriftCap = tcsEnabled ? (driveMode === 'DRIVE' ? 0.84 : 0.94) : 1.0;

  let nextDrift = prevDrift;
  if (counterSteerActive) {
    const tcsRecoveryMult = tcsEnabled ? 1.35 : 0.98;
    const recoveryRate = (6.6 + (gripStat - 5) * 0.42) * carPhys.skidRecoveryScale * tcsRecoveryMult;
    const step = Math.sign(prevDrift) * recoveryRate * dt;
    if (Math.abs(step) >= Math.abs(prevDrift)) {
      nextDrift = 0;
    } else {
      nextDrift = prevDrift - step;
    }
  } else if (gripExceeded) {
    // Exceeding lateral grip steps the rear out smoothly into a slide
    const slideDir =
      steerInput !== 0
        ? Math.sign(steerInput)
        : currentCurvature !== 0
          ? Math.sign(currentCurvature)
          : -Math.sign(centrifugalForce || 1);
    const slipBuildRate = (1.75 + gripSlipExcess * 2.45) * driftLiveliness;
    nextDrift = clamp(prevDrift + slideDir * slipBuildRate * dt, -maxDriftCap, maxDriftCap);
  } else if (steerInput !== 0 && (highSpeedRatio > 0.05 || (input.brake && player.speedKmh > 85))) {
    const curveAssist =
      Math.abs(currentCurvature) > 0.03 && Math.sign(steerInput) === Math.sign(currentCurvature)
        ? tcsEnabled
          ? 1.28
          : 1.48
        : 1.0;
    const snapBoost = directionSnap ? 1.52 : 1.0;
    const brakeDrifting = Boolean(input.brake && player.speedKmh > 85);
    const brakeDriftBoost = brakeDrifting ? (tcsEnabled ? 1.72 : 2.05) : 1.0;
    const effectiveSpeedRatio = Math.max(highSpeedRatio, brakeDrifting ? 0.72 : 0);
    const buildRate =
      1.85 * effectiveSpeedRatio * driftLiveliness * curveAssist * snapBoost * brakeDriftBoost;
    nextDrift = clamp(prevDrift + steerInput * buildRate * dt, -maxDriftCap, maxDriftCap);
  } else {
    const tcsCenterMult = tcsEnabled ? 1.24 : 0.72;
    const selfCenterRate =
      ((isAwd ? 3.1 : isRwd ? 2.25 : 2.65) + (gripStat - 5) * 0.22) * tcsCenterMult;
    const step = Math.sign(prevDrift) * selfCenterRate * dt;
    if (Math.abs(step) >= Math.abs(prevDrift)) {
      nextDrift = 0;
    } else {
      nextDrift = prevDrift - step;
    }
  }

  // 4. Over-Slide & Grip-Loss Trajectory Push + Speed Scrub
  const absDrift = Math.abs(nextDrift);
  const overSliding =
    gripExceeded ||
    (!counterSteerActive &&
      absDrift > 0.54 &&
      steerInput !== 0 &&
      Math.sign(steerInput) === Math.sign(nextDrift));

  // When exceeding lateral grip, front steering bite drops and car washes wide toward the outer guardrail
  const steerTractionScale =
    wallStateRecoveryActive || !gripExceeded ? 1 : clamp(1 - gripSlipExcess * 0.48, 0.36, 1);
  const slipOutDir =
    centrifugalForce !== 0
      ? Math.sign(centrifugalForce)
      : currentCurvature !== 0
        ? -Math.sign(currentCurvature)
        : 0;
  let targetGripSlipPushVx = gripExceeded
    ? slipOutDir * gripSlipExcess * 185 * (isRaining ? 1.2 : 1.0)
    : 0;
  if (wallStateAgainstSide !== 0 && slipOutDir === wallStateAgainstSide) {
    targetGripSlipPushVx = 0;
  } else if (wallStateRecoveryActive && slipOutDir === wallStateRecoverySide) {
    targetGripSlipPushVx *= 0.5;
  }
  const maxGripSlipDelta = CENTRIFUGAL_MAX_JERK * safeDt;
  currentGripSlipPushVx += clamp(
    targetGripSlipPushVx - currentGripSlipPushVx,
    -maxGripSlipDelta,
    maxGripSlipDelta
  );
  if (wallStateAgainstSide !== 0 && currentGripSlipPushVx * wallStateAgainstSide > 0) {
    currentGripSlipPushVx = 0;
  }
  if (targetGripSlipPushVx === 0 && Math.abs(currentGripSlipPushVx) < 0.05) {
    currentGripSlipPushVx = 0;
  }
  const gripSlipPushVx = currentGripSlipPushVx;

  const extraSlideVx =
    gripSlipPushVx +
    (!gripExceeded && overSliding
      ? Math.sign(nextDrift) * (absDrift - 0.52) * 62 * driftLiveliness
      : counterSteerActive
        ? -Math.sign(prevDrift) * 20
        : 0);

  const driftBleedMult = tcsEnabled ? 1.0 : 0.68;
  const overDriftLoss =
    !counterSteerActive && absDrift > 0.52
      ? (absDrift - 0.52) * (66 * (isRwd ? 1.14 : 0.96)) * driftBleedMult * dt
      : 0;
  const gripScrubLoss = gripExceeded ? gripSlipExcess * 38 * dt : 0;
  const driftSpeedLossKmh = overDriftLoss + gripScrubLoss;

  const counterSteerSpeedRecoveryKmh =
    counterSteerActive && player.speedKmh > 135 ? 18 * dt : 0;

  // Recarga de Nitro (NOS) durante o drift ativo (+25% de bônus extra com TCS OFF)
  const isActivelyDrifting =
    !player.nosActive &&
    player.speedKmh > 125 &&
    (gripExceeded || absDrift >= 0.26 || (counterSteerActive && Math.abs(prevDrift) >= 0.24));
  const baseDriftNosRate = 4.6;
  const driftNosGain = isActivelyDrifting
    ? baseDriftNosRate * (tcsEnabled ? 1.0 : 1.25) * dt
    : 0;

  const emitTireMarks =
    gripExceeded ||
    (player.speedKmh > 155 &&
      (absDrift >= (tcsEnabled ? 0.36 : 0.28) || (counterSteerActive && Math.abs(prevDrift) >= 0.26)));
  const emitDriftSmoke =
    (gripExceeded && gripSlipExcess > 0.14) ||
    (player.speedKmh > 165 &&
      (absDrift >= (tcsEnabled ? 0.44 : 0.34) || (counterSteerActive && Math.abs(prevDrift) >= 0.3)));

  const overSlideSlip =
    absDrift > 0.4 ? (absDrift - 0.4) / Math.max(0.25, maxDriftCap - 0.4) : 0;

  const finalLateralVelocity = nextMomentumVx * steerTractionScale + extraSlideVx;
  lastFrameTotalLateralVx = finalLateralVelocity + centrifugalForce;
  hasLastFrameTotalLateralVx = true;

  WEIGHT_DRIFT_RESULT_SCRATCH.lateralVelocity = finalLateralVelocity;
  WEIGHT_DRIFT_RESULT_SCRATCH.steerMomentumVx = nextMomentumVx;
  WEIGHT_DRIFT_RESULT_SCRATCH.driftAngle = nextDrift;
  WEIGHT_DRIFT_RESULT_SCRATCH.driftSpeedLossKmh = driftSpeedLossKmh;
  WEIGHT_DRIFT_RESULT_SCRATCH.counterSteerSpeedRecoveryKmh = counterSteerSpeedRecoveryKmh;
  WEIGHT_DRIFT_RESULT_SCRATCH.driftNosGain = driftNosGain;
  WEIGHT_DRIFT_RESULT_SCRATCH.counterSteerActive = counterSteerActive;
  WEIGHT_DRIFT_RESULT_SCRATCH.overSliding = overSliding;
  WEIGHT_DRIFT_RESULT_SCRATCH.emitTireMarks = emitTireMarks;
  WEIGHT_DRIFT_RESULT_SCRATCH.emitDriftSmoke = emitDriftSmoke;
  WEIGHT_DRIFT_RESULT_SCRATCH.slipRatio = clamp(Math.max(gripSlipExcess, overSlideSlip), 0, 1.5);
  return WEIGHT_DRIFT_RESULT_SCRATCH;
}

export interface ApexExitState {
  speedHistory: Float32Array;
  historyWriteIdx: number;
  historyCount: number;
  historyAccumSec: number;
  inCurve: boolean;
  curveDir: -1 | 0 | 1;
  brakedEntry: boolean;
  line: number;
  boostTimerSec: number;
  boostPeakLine: number;
  payoutCooldownSec: number;
}

export interface ApexExitStepResult {
  activeBoostFrac: number;
  paidOut: boolean;
  paidLine: number;
  nitroGain: number;
  bonusPoints: number;
  bannerTier: 'none' | 'good' | 'perfect';
  line: number;
}

const APEX_EXIT_STEP_RESULT_SCRATCH: ApexExitStepResult = {
  activeBoostFrac: 0,
  paidOut: false,
  paidLine: 0,
  nitroGain: 0,
  bonusPoints: 0,
  bannerTier: 'none',
  line: 0,
};

export function createApexExitState(): ApexExitState {
  return {
    speedHistory: new Float32Array(APEX_SPEED_HISTORY_SIZE),
    historyWriteIdx: 0,
    historyCount: 0,
    historyAccumSec: 0,
    inCurve: false,
    curveDir: 0,
    brakedEntry: false,
    line: 0,
    boostTimerSec: 0,
    boostPeakLine: 0,
    payoutCooldownSec: 0,
  };
}

export function resetApexExitState(state: ApexExitState): void {
  state.speedHistory.fill(0);
  state.historyWriteIdx = 0;
  state.historyCount = 0;
  state.historyAccumSec = 0;
  state.inCurve = false;
  state.curveDir = 0;
  state.brakedEntry = false;
  state.line = 0;
  state.boostTimerSec = 0;
  state.boostPeakLine = 0;
  state.payoutCooldownSec = 0;
}

/**
 * Evaluates the "Boa Saída" corner-exit mechanic with zero per-frame allocations:
 * - Valid curve when |aheadCurvature| > APEX_MIN_CURVATURE.
 * - Requires braking/lift-off on entry (speed <= 1.5s-ago speed * (1 - 8%)).
 * - Fills inner-half clean line over APEX_LINE_FILL_TIME while slipRatio < 50%; decays at 0.5/s outside;
 *   resets to 0 if slipRatio > 80%.
 * - Pays smoothly decaying exit acceleration + nitro charge on curve exit with 2s minimum interval.
 */
export function stepApexExit(
  state: ApexExitState,
  aheadCurvature: number,
  playerRoadOffset: number,
  speedKmh: number,
  slipRatio: number,
  dt: number
): ApexExitStepResult {
  const safeDt = Math.max(0, Math.min(0.1, dt));
  APEX_EXIT_STEP_RESULT_SCRATCH.activeBoostFrac = 0;
  APEX_EXIT_STEP_RESULT_SCRATCH.paidOut = false;
  APEX_EXIT_STEP_RESULT_SCRATCH.paidLine = 0;
  APEX_EXIT_STEP_RESULT_SCRATCH.nitroGain = 0;
  APEX_EXIT_STEP_RESULT_SCRATCH.bonusPoints = 0;
  APEX_EXIT_STEP_RESULT_SCRATCH.bannerTier = 'none';

  const historyMask = APEX_SPEED_HISTORY_SIZE - 1;
  const lookbackSteps = Math.round(APEX_ENTRY_LOOKBACK_SEC / APEX_SPEED_SAMPLE_INTERVAL_SEC);
  let speedLookback = speedKmh;
  if (state.historyCount > 0) {
    const stepsBack = state.historyCount > lookbackSteps ? lookbackSteps : state.historyCount - 1;
    const readIdx = (state.historyWriteIdx - stepsBack) & historyMask;
    speedLookback = state.speedHistory[readIdx];
  }

  if (state.historyCount === 0) {
    state.historyWriteIdx = 0;
    state.speedHistory[0] = speedKmh;
    state.historyCount = 1;
    state.historyAccumSec = 0;
  } else {
    state.historyAccumSec += safeDt;
    while (state.historyAccumSec >= APEX_SPEED_SAMPLE_INTERVAL_SEC) {
      state.historyAccumSec -= APEX_SPEED_SAMPLE_INTERVAL_SEC;
      state.historyWriteIdx = (state.historyWriteIdx + 1) & historyMask;
      state.speedHistory[state.historyWriteIdx] = speedKmh;
      if (state.historyCount < APEX_SPEED_HISTORY_SIZE) {
        state.historyCount += 1;
      }
    }
  }

  if (state.payoutCooldownSec > 0) {
    state.payoutCooldownSec = Math.max(0, state.payoutCooldownSec - safeDt);
  }

  const inValidCurve = Math.abs(aheadCurvature) > APEX_MIN_CURVATURE;
  const nextCurveDir: -1 | 0 | 1 = inValidCurve ? (aheadCurvature > 0 ? 1 : -1) : 0;

  const exitedCurve =
    state.inCurve && (!inValidCurve || (nextCurveDir !== 0 && nextCurveDir !== state.curveDir));
  if (exitedCurve) {
    if (state.brakedEntry && state.line > 0 && state.payoutCooldownSec <= 0) {
      const paidLine = clamp(state.line, 0, 1);
      state.boostTimerSec = APEX_BOOST_TIME;
      state.boostPeakLine = paidLine;
      state.payoutCooldownSec = APEX_PAYOUT_COOLDOWN_SEC;
      APEX_EXIT_STEP_RESULT_SCRATCH.paidOut = true;
      APEX_EXIT_STEP_RESULT_SCRATCH.paidLine = paidLine;
      APEX_EXIT_STEP_RESULT_SCRATCH.nitroGain = APEX_NITRO_FRAC * 100 * paidLine;
      if (paidLine >= APEX_PERFECT_LINE_THRESHOLD) {
        APEX_EXIT_STEP_RESULT_SCRATCH.bannerTier = 'perfect';
        APEX_EXIT_STEP_RESULT_SCRATCH.bonusPoints = APEX_PERFECT_EXIT_POINTS;
      } else if (paidLine >= APEX_GOOD_LINE_THRESHOLD) {
        APEX_EXIT_STEP_RESULT_SCRATCH.bannerTier = 'good';
        APEX_EXIT_STEP_RESULT_SCRATCH.bonusPoints = APEX_GOOD_EXIT_POINTS;
      }
    }
    state.inCurve = false;
    state.curveDir = 0;
    state.brakedEntry = false;
    state.line = 0;
  }

  if (!state.inCurve && inValidCurve) {
    state.inCurve = true;
    state.curveDir = nextCurveDir;
    state.line = 0;
    state.brakedEntry =
      speedLookback > 1 && speedKmh <= speedLookback * (1 - APEX_ENTRY_SPEED_DROP_FRAC);
  }

  if (state.inCurve && state.brakedEntry) {
    if (slipRatio > APEX_SLIP_RESET_RATIO) {
      state.line = 0;
    } else {
      const inInnerHalf = playerRoadOffset * state.curveDir > 0;
      if (slipRatio < APEX_SLIP_FILL_MAX_RATIO && inInnerHalf) {
        state.line = clamp(state.line + safeDt / APEX_LINE_FILL_TIME, 0, 1);
      } else {
        state.line = Math.max(0, state.line - APEX_LINE_DECAY_RATE * safeDt);
      }
    }
  }

  if (state.boostTimerSec > 0) {
    const ratio = clamp(state.boostTimerSec / APEX_BOOST_TIME, 0, 1);
    const smoothDecay = ratio * ratio * (3 - 2 * ratio);
    APEX_EXIT_STEP_RESULT_SCRATCH.activeBoostFrac =
      APEX_BOOST_FRAC * state.boostPeakLine * smoothDecay;
    state.boostTimerSec = Math.max(0, state.boostTimerSec - safeDt);
    if (state.boostTimerSec <= 0) {
      state.boostPeakLine = 0;
    }
  }

  APEX_EXIT_STEP_RESULT_SCRATCH.line = state.line;
  return APEX_EXIT_STEP_RESULT_SCRATCH;
}

export interface GuardrailWallPenaltyResult {
  speedKmh: number;
  recoilVx: number;
  recoilTimer: number;
  driftAngle: number;
  wallGrindTimer: number;
  nosCancelled: boolean;
  heavyImpact: boolean;
  damageHp: number;
  damageCooldownSec: number;
}

export interface GuardrailImpactContext {
  lateralApproachSpeedPx?: number;
  steerAngle?: number;
  inCurve?: boolean;
}

const GUARDRAIL_WALL_RESULT_SCRATCH: GuardrailWallPenaltyResult = {
  speedKmh: 0,
  recoilVx: 0,
  recoilTimer: 0,
  driftAngle: 0,
  wallGrindTimer: 0,
  nosCancelled: false,
  heavyImpact: false,
  damageHp: 4,
  damageCooldownSec: 0.6,
};

/**
 * Applies angle-proportional guardrail wall friction & damage:
 * - Lateral scrapes (especially during curves): light friction (4–10 HP, 0.6s cooldown) + gentle inward pushback.
 * - High damage is strictly reserved for direct high-speed frontal impacts at steep impact angle.
 * Zero per-frame allocation via GUARDRAIL_WALL_RESULT_SCRATCH.
 */
export function applyGuardrailWallGrind(
  player: Pick<PlayerState, 'speedKmh' | 'nosActive'> &
    Partial<Pick<PlayerState, 'wallGrindTimer' | 'driftAngle' | 'x' | 'steerMomentumVx'>>,
  hitLeft: boolean,
  pressingIntoWall: boolean,
  dt: number,
  impactContext?: GuardrailImpactContext
): GuardrailWallPenaltyResult {
  const safeDt = Math.max(0, Math.min(0.1, dt));
  const prevGrind = player.wallGrindTimer ?? 0;
  const isInitialHit = prevGrind < 0.04;
  const wallDir: -1 | 1 = hitLeft ? -1 : 1;
  const reboundDir: -1 | 1 = hitLeft ? 1 : -1;
  const absLatSpeed = Math.abs(impactContext?.lateralApproachSpeedPx ?? 0);
  const rawSteerAngle = impactContext?.steerAngle ?? player.driftAngle ?? 0;
  const absHeading = Math.abs(rawSteerAngle);
  const inCurve = Boolean(impactContext?.inCurve);

  wallStateHitPending = true;
  wallStateHitSide = wallDir;
  if (player.x !== undefined) {
    if (hitLeft) {
      wallStateCachedLeftX = player.x;
    } else {
      wallStateCachedRightX = player.x;
    }
  }

  // Reflect incoming lateral velocity back onto the track with guaranteed elastic guardrail bounce
  const frameIntoWall = hasLastFrameTotalLateralVx
    ? Math.max(0, lastFrameTotalLateralVx * wallDir)
    : 0;
  const steerIntoWall = Math.max(0, (player.steerMomentumVx ?? 0) * wallDir);
  const intoWallSpeed = Math.max(frameIntoWall, steerIntoWall, absLatSpeed);
  const minElasticBounce = isInitialHit ? 66 : pressingIntoWall ? 44 : 52;
  const reboundSpeed = clamp(Math.max(intoWallSpeed * WALL_BOUNCE_COEF, minElasticBounce), 42, 165);

  let nextSpeed = player.speedKmh;
  // Reserve heavy frontal impact strictly for steep, direct high-speed collisions outside curve grazing
  const isDirectFrontalImpact =
    isInitialHit &&
    !inCurve &&
    nextSpeed > 265 &&
    absLatSpeed > 195 &&
    absHeading > 0.62;

  let damageHp: number;
  let damageCooldownSec: number;
  let recoilTimer: number;
  let driftKick: number;

  if (isDirectFrontalImpact) {
    nextSpeed *= 0.90;
    const frontalFactor = clamp((nextSpeed - 240) / 180, 0, 1);
    damageHp = Math.round(18 + frontalFactor * 10); // 18..28 HP for direct frontal wall slam
    damageCooldownSec = 0.65;
    recoilTimer = 0.22;
    driftKick = 0.30;
  } else {
    // Contact-angle proportional wall scrape deceleration capped at WALL_SCRAPE_MAX_DECEL_KMH_PER_S
    const forwardSpeedPx = Math.max(60, player.speedKmh * WORLD_SCROLL_PX_PER_KMH);
    const velAngleRad = Math.atan2(intoWallSpeed, forwardSpeedPx);
    const headingIntoWallRad = Math.max(0, rawSteerAngle * wallDir);
    const contactAngleRad = Math.max(velAngleRad, headingIntoWallRad * 0.75, absHeading * 0.25);
    const angleRatio = clamp(contactAngleRad / 0.65, 0.08, 1);
    const scrapeDragRate = WALL_SCRAPE_MAX_DECEL_KMH_PER_S * angleRatio;
    nextSpeed = Math.max(82, nextSpeed - scrapeDragRate * safeDt);
    const speedFactor = clamp(player.speedKmh / 420, 0, 1);
    const latFactor = clamp(intoWallSpeed / 190, 0, 1);
    damageHp = clamp(Math.round(5 + speedFactor * 2 + latFactor * 1), 5, 8);
    damageCooldownSec = 0.6;
    recoilTimer = 0.18;
    driftKick = 0.14;
  }

  const nextGrindTimer = prevGrind + safeDt;
  const nosCancelled = Boolean(
    player.nosActive && (isDirectFrontalImpact || (pressingIntoWall && nextGrindTimer > 0.45))
  );
  const nextDrift = clamp((player.driftAngle ?? 0) + reboundDir * driftKick, -0.85, 0.85);

  GUARDRAIL_WALL_RESULT_SCRATCH.speedKmh = nextSpeed;
  GUARDRAIL_WALL_RESULT_SCRATCH.recoilVx = reboundDir * reboundSpeed;
  GUARDRAIL_WALL_RESULT_SCRATCH.recoilTimer = recoilTimer;
  GUARDRAIL_WALL_RESULT_SCRATCH.driftAngle = nextDrift;
  GUARDRAIL_WALL_RESULT_SCRATCH.wallGrindTimer = nextGrindTimer;
  GUARDRAIL_WALL_RESULT_SCRATCH.nosCancelled = nosCancelled;
  GUARDRAIL_WALL_RESULT_SCRATCH.heavyImpact = isDirectFrontalImpact;
  GUARDRAIL_WALL_RESULT_SCRATCH.damageHp = damageHp;
  GUARDRAIL_WALL_RESULT_SCRATCH.damageCooldownSec = damageCooldownSec;
  return GUARDRAIL_WALL_RESULT_SCRATCH;
}

export function getRoadCurveOffset(
  trackId: AnyTrackId,
  progress: number,
  mirrorMode = false,
  sectorLevel?: number
): number {
  const stage = getTrackConfig(trackId);
  const worldY = clamp(progress, 0, 1) * stage.distanceMeters * 2.15;
  return getRoadCurveOffsetAtWorldY(worldY, trackId, mirrorMode, progress, sectorLevel);
}

export interface RoadBounds {
  left: number;
  right: number;
  center: number;
  curveOffset: number;
  narrowed: boolean;
  extraHalfWidth: number;
}

export function getEffectiveRoadBoundsAtWorldY(
  trackId: AnyTrackId,
  worldY: number,
  progress: number,
  mirrorMode = false,
  sectorLevel?: number
): RoadBounds {
  const stage = getTrackConfig(trackId);
  const curveOffset = getRoadCurveOffsetAtWorldY(worldY, trackId, mirrorMode, progress, sectorLevel);
  const center = ROAD_CENTER_X + curveOffset;

  const extraHalfWidth = Math.min(4, Math.max(0, stage.extraHalfWidthBase * 0.25));

  const narrowed = Boolean(
    stage.narrowRange && progress >= stage.narrowRange[0] && progress <= stage.narrowRange[1]
  );
  const narrowInset = narrowed ? 6 : 0;

  return {
    left: center - ROAD_WIDTH / 2 - extraHalfWidth + narrowInset,
    right: center + ROAD_WIDTH / 2 + extraHalfWidth - narrowInset,
    center,
    curveOffset,
    narrowed,
    extraHalfWidth,
  };
}

export function getRoadLeftEdge(
  bounds: Pick<RoadBounds, 'left'> & Partial<Pick<RoadBounds, 'center'>>,
  entityWidth = 0
): number {
  const edge = bounds.left + entityWidth * 0.5 + 2;
  if (
    entityWidth === PLAYER_WIDTH &&
    (bounds.center === undefined || Math.abs(bounds.center - ROAD_CENTER_X) <= 0.5)
  ) {
    wallStateCachedLeftX = edge - WALL_ZEBRA_CURB_PX;
  }
  return edge;
}

export function getRoadRightEdge(
  bounds: Pick<RoadBounds, 'right'> & Partial<Pick<RoadBounds, 'center'>>,
  entityWidth = 0
): number {
  const edge = bounds.right - entityWidth * 0.5 - 2;
  if (
    entityWidth === PLAYER_WIDTH &&
    (bounds.center === undefined || Math.abs(bounds.center - ROAD_CENTER_X) <= 0.5)
  ) {
    wallStateCachedRightX = edge + WALL_ZEBRA_CURB_PX;
  }
  return edge;
}

export function getEffectiveRoadBounds(
  trackId: AnyTrackId,
  progress: number,
  mirrorMode = false
): RoadBounds {
  const stage = getTrackConfig(trackId);
  const worldY = clamp(progress, 0, 1) * stage.distanceMeters * 2.15;
  return getEffectiveRoadBoundsAtWorldY(trackId, worldY, progress, mirrorMode);
}

/**
 * Computes the vertical base Y coordinate (bottom of chassis on screen) for 2.5D Z-order rendering.
 * Vehicles with a higher base Y (closer to the bottom of the screen) render on top of vehicles above them.
 */
export function getVehicleBaseY(vehicle: { y: number; height?: number; z?: number }): number {
  const h = vehicle.height ?? 36;
  const airborneBias = (vehicle.z ?? 0) > 0.01 ? (vehicle.z ?? 0) * 2 : 0;
  return vehicle.y + h * 0.5 + airborneBias;
}

export function sortVehiclesByBaseY<T extends { y: number; height?: number; id?: number; z?: number }>(
  vehicles: readonly T[]
): T[] {
  return [...vehicles].sort((a, b) => {
    const diff = getVehicleBaseY(a) - getVehicleBaseY(b);
    if (Math.abs(diff) > 0.001) return diff;
    return (a.id ?? 0) - (b.id ?? 0);
  });
}

export const TRACK_PX_PER_METER =
  (3.6 * WORLD_SCROLL_PX_PER_KMH) / DISTANCE_METERS_PER_KMH_FACTOR;

export function checkBridgeJetTrigger(
  stageId: StageId,
  progress: number,
  speedKmh: number,
  jet: JetEvent
): boolean {
  if (stageId !== 1 || jet.triggeredThisStage) return false;
  const bridge = STAGES[1].bridgeRange;
  if (!bridge) return false;
  return progress >= bridge[0] && progress <= bridge[1] && speedKmh > 245;
}

export function applyFuelTick(
  _fuel: number,
  _drainPerSec: number,
  _speedKmh: number,
  _dt: number,
  _gear: Gear = 'LO'
): number {
  return 100;
}

export function applyFuelPickup(_fuel: number): number {
  return 100;
}

export function applyFuelCanPickup(_fuel: number): number {
  return 100;
}

export function applyCrashFuelPenalty(
  _fuel: number,
  _carId?: CarId,
  _carProfileOverride?: CarPhysicsProfile
): number {
  return 100;
}

export function loadHighScore(): number {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 0;
    const raw = window.localStorage.getItem(HIGH_SCORE_STORAGE_KEY);
    const parsed = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function saveHighScore(score: number): number {
  const best = Math.max(Math.round(score), loadHighScore());
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(HIGH_SCORE_STORAGE_KEY, String(best));
    }
  } catch {
    // Ignore storage quota errors
  }
  return best;
}

const TAKEDOWN_UNLOCK_V2_KEY = 'apex96_takedown_unlock_v2';

export function loadUnlockedTakedownStage(): StageId {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 1;
    const raw = window.localStorage.getItem(TAKEDOWN_UNLOCK_STORAGE_KEY);
    const parsed = raw ? parseInt(raw, 10) : 1;
    if (!Number.isFinite(parsed) || parsed < 1) return 1;
    const isV2 = window.localStorage.getItem(TAKEDOWN_UNLOCK_V2_KEY) === '1';
    if (!isV2 && parsed <= 17) {
      const migrated = migrateLegacyUnlockRank(parsed);
      window.localStorage.setItem(TAKEDOWN_UNLOCK_STORAGE_KEY, String(migrated));
      window.localStorage.setItem(TAKEDOWN_UNLOCK_V2_KEY, '1');
      return migrated;
    }
    return clamp(parsed, 1, STAGE_ORDER.length) as StageId;
  } catch {
    return 1;
  }
}

export function saveUnlockedTakedownStage(stageRank: StageId): StageId {
  const current = loadUnlockedTakedownStage();
  const next = clamp(Math.max(current, stageRank), 1, STAGE_ORDER.length) as StageId;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(TAKEDOWN_UNLOCK_STORAGE_KEY, String(next));
      window.localStorage.setItem(TAKEDOWN_UNLOCK_V2_KEY, '1');
    }
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export const POLICE_CAP_CONFIG = {
  campaignStarsByTrack: [
    { minTrack: 1, maxTrack: 6, maxStars: 2 as WantedLevel },
    { minTrack: 7, maxTrack: 12, maxStars: 3 as WantedLevel },
    { minTrack: 13, maxTrack: 18, maxStars: 4 as WantedLevel },
    { minTrack: 19, maxTrack: 25, maxStars: 5 as WantedLevel },
  ],
  endlessMaxStars: 5 as WantedLevel,
  rivalMaxStars: 2 as WantedLevel,
  timeAttackMaxStars: 0 as WantedLevel,
  campaignMaxActiveSpecialAttacks: 1,
  campaignSpecialAttackIntervalSec: 8.0,
  maxHeatByMaxStars: {
    0: 0,
    1: 99,
    2: 199,
    3: 299,
    4: 399,
    5: 500,
  } as Record<WantedLevel, number>,
} as const;

export function getPoliceCap(mode: GameMode, trackIndex: number | AnyTrackId): PoliceCap {
  if (mode === 'time_attack') {
    return {
      maxStars: POLICE_CAP_CONFIG.timeAttackMaxStars,
      allowHeli: false,
      allowEMP: false,
      allowSpikes: false,
      allowHeavyBlocks: false,
    };
  }

  if (mode === 'takedown') {
    return {
      maxStars: POLICE_CAP_CONFIG.rivalMaxStars,
      allowHeli: false,
      allowEMP: false,
      allowSpikes: false,
      allowHeavyBlocks: false,
    };
  }

  if (mode === 'endless') {
    return {
      maxStars: POLICE_CAP_CONFIG.endlessMaxStars,
      allowHeli: true,
      allowEMP: true,
      allowSpikes: true,
      allowHeavyBlocks: true,
    };
  }

  if (isBonusTrackId(trackIndex as AnyTrackId) || (typeof trackIndex === 'number' && trackIndex >= 26)) {
    return {
      maxStars: 2,
      allowHeli: false,
      allowEMP: false,
      allowSpikes: false,
      allowHeavyBlocks: false,
    };
  }

  const numericTrack = typeof trackIndex === 'number' ? trackIndex : 1;
  const safeTrack = clamp(Math.floor(numericTrack || 1), 1, STAGE_ORDER.length) as StageId;
  const stageMeta = STAGES[safeTrack];
  const maxStars: WantedLevel = stageMeta?.maxStars ?? 2;

  return {
    maxStars,
    allowHeli: maxStars >= 5,
    allowEMP: maxStars >= 5,
    allowSpikes: maxStars >= 3,
    allowHeavyBlocks: maxStars >= 2,
  };
}

export function createInitialNemesisState(): NemesisState {
  return {
    phase: 'idle',
    triggeredThisStage: false,
    streakSeconds: 0,
    timer: 0,
    x: ROAD_CENTER_X,
    roadOffsetX: 0,
    y: PLAYER_Y + 80,
    vx: 0,
    vy: 0,
    hp: NEMESIS_MAX_HP,
    maxHp: NEMESIS_MAX_HP,
    hitCooldown: 0,
    playerHitCooldown: 0,
    steerAngle: 0,
    shoveCooldown: 0,
    bumpFlashTimer: 0,
    entrySide: 1,
    sideRamCooldown: NEMESIS_SIDE_RAM_INTERVAL_SEC,
    sideRamTelegraphTimer: 0,
    sideRamLungeTimer: 0,
    sideRamDir: 1,
    hitPlayerRecentlyTimer: 0,
    lastTakedownCause: undefined,
  };
}

export function computeStackedFloatingTextY(
  desiredY: number,
  x: number,
  activeTexts: Pick<FloatingText, 'x' | 'y'>[],
  minY: number,
  reservedZone?: { y: number; clearance: number }
): number {
  let targetY = clamp(desiredY, minY, CANVAS_H - 36);
  const spacing = FLOATING_TEXT_STACK_SPACING_PX;

  if (reservedZone && Math.abs(targetY - reservedZone.y) < reservedZone.clearance) {
    targetY = reservedZone.y - spacing;
  }

  const collides = (candY: number): boolean =>
    activeTexts.some((ft) => Math.abs(ft.x - x) < 160 && Math.abs(ft.y - candY) < spacing) ||
    (reservedZone ? Math.abs(candY - reservedZone.y) < reservedZone.clearance : false);

  let guard = 0;
  while (guard < 6 && collides(targetY) && targetY - spacing >= minY) {
    targetY -= spacing;
    guard++;
  }

  if (collides(targetY)) {
    let downY = Math.max(minY, targetY);
    let downGuard = 0;
    while (downGuard < 6 && collides(downY) && downY + spacing <= CANVAS_H - 36) {
      downY += spacing;
      downGuard++;
    }
    if (!collides(downY)) {
      targetY = downY;
    }
  }

  return clamp(targetY, minY, CANVAS_H - 36);
}
