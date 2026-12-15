import {
  BonusBossConfig,
  CAR_SPECS,
  CarPhysicsProfile,
  RIVAL_BOSSES,
  STAGES,
  STAGE_ORDER,
  getTrackConfig,
  isBonusTrackId,
  migrateLegacyUnlockRank,
} from './stages';
import {
  DISTANCE_METERS_PER_KMH_FACTOR,
  FUEL_TIME_DRAIN_SCALE,
  evaluateCampaignRaceOutcome,
  getCampaignEffectiveDistanceMeters,
} from './tacticalCampaign';
import { SteerSensitivity, getSteerSensitivityMultiplier, resolveSteerAxis } from './touchControls';
import {
  AGGRESSION_SPECIAL_HEAL_HP,
  BLUE_CAR_LANE_GLIDE_DURATION_SEC,
  BLUE_CAR_SIGNAL_DURATION_SEC,
  BLUE_CAR_UPPER_THIRD_Y,
  CAMPAIGN_DISTANCE_MULT,
  CAMPAIGN_NEMESIS_DUEL_SECONDS,
  CAMPAIGN_NEMESIS_KO_HEAL_HP,
  CAMPAIGN_NEMESIS_SCORE_STEAL,
  CAMPAIGN_NEMESIS_STRIKE_DAMAGE,
  CAMPAIGN_REPAIR_HEAL_HP,
  CAMPAIGN_REPAIR_SPAWN_HP_THRESHOLD,
  CAMPAIGN_REPAIR_SPAWN_INTERVAL_METERS,
  CAMPAIGN_SECTOR_TARGET_QUOTAS,
  CAMPAIGN_SPECIAL_HEAL_HP,
  CONE_HITBOX_SCALE,
  CRASH_FUEL_PENALTY_PERCENT,
  DAMAGE_NEMESIS_STRIKE,
  DAMAGE_RIVAL_CLASH,
  DOOR_GRIND_RANGE_Y_PX,
  FUEL_CAN_BONUS_PERCENT,
  FUEL_CAR_BONUS_PERCENT,
  GEAR_HI_LUG_THRESHOLD_KMH,
  GEAR_HI_MAX_KMH,
  GEAR_HI_NOS_MAX_KMH,
  GEAR_LO_MAX_KMH,
  MAX_ACTIVE_POLICE_ON_SCREEN,
  NEMESIS_BOSS_MASS,
  NEMESIS_DUEL_SECONDS,
  NEMESIS_KO_HEAL_HP,
  NEMESIS_MAX_HP,
  NEMESIS_MIN_FUEL_PERCENT,
  NEMESIS_MIN_SPEED_KMH,
  NEMESIS_PLAYER_HIT_COOLDOWN_SEC,
  NEMESIS_SAFE_SPAWN_CLEARANCE_PX,
  NEMESIS_SIDE_RAM_INTERVAL_SEC,
  NEMESIS_SIDE_RAM_LUNGE_SEC,
  NEMESIS_SIDE_RAM_TELEGRAPH_SEC,
  NEMESIS_STREAK_SECONDS,
  NEMESIS_WARNING_SECONDS,
  NITRO_CHAIN_HEAL_HP,
  NOS_DRAIN_PER_SEC,
  NOS_MIN_ACTIVATION,
  NOS_NEAR_MISS_CHARGE,
  NOS_NEAR_MISS_POINTS,
  PIT_MANEUVER_POINTS,
  PLAYER_PIT_FISHTAIL_DURATION_SEC,
  PLAYER_PIT_FISHTAIL_FREQ_RAD,
  POLICE_INTERCEPTOR_MASS,
  POLICE_PURSUIT_SPEED_THRESHOLD_KMH,
  POLICE_STANDARD_MASS,
  POLICE_SWAT_MASS,
  POLICE_TRAFFIC_SLAM_DAMAGE,
  POLICE_TRUCK_SLAM_DAMAGE,
  POLICE_WALL_SLAM_DAMAGE,
  REPAIR_HEAL_HP,
  REPAIR_MAGNET_MARGIN_PX,
  REPAIR_SPAWN_HP_THRESHOLD,
  REPAIR_SPAWN_INTERVAL_METERS,
  RIVAL_BOSS_MASS,
  RIVAL_DOOR_BANG_COOLDOWN_SEC,
  RIVAL_DOOR_BANG_RANGE_Y_PX,
  RIVAL_RECOVERY_NOS_GAP_METERS,
  RIVAL_REVENGE_DURATION_SEC,
  SUPER_REPAIR_MAX_PER_RACE,
  SUPER_REPAIR_MIN_SPACING_METERS,
  SUPER_REPAIR_SPAWN_HP_THRESHOLD,
  TRAFFIC_CHECK_POINTS,
  TRAFFIC_CHECK_SPEED_RETENTION,
  TRUCK_LANE_GLIDE_DURATION_SEC,
  TRUCK_OVERTAKE_RATIO,
  TRUCK_SIGNAL_DURATION_SEC,
  VEHICLE_PAIR_HIT_COOLDOWN_SEC,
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
  PLAYER_HEIGHT,
  PLAYER_WIDTH,
  PLAYER_Y,
  PlayerState,
  PoliceCap,
  PoliceChaosEvent,
  PoliceChaosHeatState,
  PoliceEvadePhase,
  PoliceEvadeState,
  PoliceTier,
  ROAD_CENTER_X,
  ROAD_WIDTH,
  RivalState,
  RoadHazard,
  SkidDirection,
  StageId,
  StandardDifficulty,
  TAKEDOWN_UNLOCK_STORAGE_KEY,
  TakedownFlavor,
  TrafficCar,
  WantedLevel,
} from './types';

export type { PoliceCap, PoliceEvadePhase, PoliceEvadeState, WantedLevel } from './types';

export const PICKUP_OIL_VERTICAL_CLEARANCE_PX = 110;
export const FLOATING_TEXT_STACK_SPACING_PX = 22;
export const COMBAT_HIT_COOLDOWN_SEC = 0.3; // 0.25s-0.35s cooldown on same target
export const COMBAT_NITRO_FINISHER_HP_RATIO = 0.7; // <70% HP + Nitro (or Nitro Wall/Traffic Slam) = instant Takedown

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

const RACER_WALL_SLAM_MAX_HP_RATIO = 0.15;
const RACER_WALL_SLAM_COOLDOWN_SEC = 1.5;
const RACER_GUARDRAIL_AVOID_PX = 40;
const NEMESIS_DUEL_MIN_LATERAL_GAP_LANES = 0.6;
const NEMESIS_ENV_STAGE_HIT_COOLDOWN_SEC = 0.8;

const physicsWallSlamCooldownMap = new WeakMap<object, number>();
const nemesisEnvStageCooldownMap = new WeakMap<object, number>();
const nemesisPrevRoadCenterMap = new WeakMap<object, number>();
const defeatedNemesisPermanentSet = new WeakSet<object>();

function stepPhysicsWallSlamCooldown(entity: object, dt: number): void {
  const cur = physicsWallSlamCooldownMap.get(entity);
  if (cur !== undefined && cur > 0) {
    const next = cur - Math.max(0, Math.min(0.1, dt));
    physicsWallSlamCooldownMap.set(entity, next > 0 ? next : 0);
  }
}

function getRacerSafeHalfOffset(roadHalfWidth: number, vehicleWidth: number): number {
  return Math.max(8, roadHalfWidth - vehicleWidth * 1.5);
}

function finalizeDefeatedNemesis(nemesis: NemesisState): void {
  defeatedNemesisPermanentSet.add(nemesis);
  nemesis.phase = 'done';
  nemesis.hp = 0;
  nemesis.isNeutralized = true;
  nemesis.triggeredThisStage = true;
  nemesis.timer = 0;
  nemesis.bumpFlashTimer = 0;
  nemesis.sideRamTelegraphTimer = 0;
  nemesis.sideRamLungeTimer = 0;
  nemesis.isUsingNitro = false;
  nemesis.nitroTimer = 0;
  const meta = nemesis as NemesisState & {
    defeated?: boolean;
    isDead?: boolean;
    hideLabel?: boolean;
    hideHpBar?: boolean;
    alertText?: string;
    bannerTitle?: string;
    bannerSubtitle?: string;
  };
  meta.defeated = true;
  meta.isDead = true;
  meta.hideLabel = true;
  meta.hideHpBar = true;
  meta.alertText = undefined;
  meta.bannerTitle = undefined;
  meta.bannerSubtitle = undefined;
}

/**
 * Progressive speed degradation for damaged racers (grid rivals, street racers, Rival Boss, Nemesis):
 * < 25% HP -> -12% max speed (0.88), < 50% HP -> -5% max speed (0.95), >= 50% HP -> 1.0.
 */
export function getRivalHpSpeedMultiplier(hp?: number, maxHp?: number): number {
  if (hp === undefined || maxHp === undefined || maxHp <= 0 || hp <= 0) return 1;
  const ratio = hp / maxHp;
  if (ratio < 0.25) return 0.88;
  if (ratio < 0.5) return 0.95;
  return 1;
}

const RIVAL_COLLISION_RESULT: RivalCollisionResult = {
  outcome: 'none',
  damage: 0,
  playerDamage: 0,
  playerSkidDir: 0,
  playerRecoilVx: 0,
  rivalPushX: 0,
  rivalLateralVx: 0,
  retainedSpeedKmh: 0,
  pitManeuver: false,
  revengeShunt: false,
  playerPitFishtail: false,
};

const DOOR_GRIND_RESULT: DoorGrindResult = {
  grinding: false,
  sparkX: 0,
  sparkY: 0,
  playerChipDamage: 0,
  targetChipDamage: 0,
  pushSign: 1,
};

const NEMESIS_STEP_RESULT: NemesisStepResult = {
  triggerWarning: false,
  enteredTrack: false,
  nemesisDefeated: false,
  playerSkidDir: 0,
  playerHitSpark: false,
  hitDamage: 0,
  playerDamage: 0,
  retainedSpeedKmh: null,
  playerRecoilVx: 0,
  nemesisCrashX: 0,
  nemesisCrashY: 0,
  startedSideRamTelegraph: false,
  launchedSideRam: false,
  trafficMissileHit: false,
  knockedTraffic: false,
  wallSlamImpact: false,
  takedownCause: undefined,
  playerPitFishtail: false,
};

export function computeTotalRelativeImpactSpeed(params: {
  playerSpeedKmh: number;
  targetSpeedKmh: number;
  playerLateralVx?: number;
  targetLateralVx?: number;
  playerSteerDir?: -1 | 0 | 1;
  playerPressingIntoTarget?: boolean;
}): number {
  const vyDelta = Math.abs(params.playerSpeedKmh - params.targetSpeedKmh);
  const pLat =
    params.playerLateralVx !== undefined && Math.abs(params.playerLateralVx) > 1
      ? params.playerLateralVx
      : params.playerPressingIntoTarget
        ? 145
        : (params.playerSteerDir ?? 0) !== 0
          ? 125
          : 0;
  const tLat = params.targetLateralVx ?? 0;
  const vxDelta = Math.abs(pLat - tLat) * 0.72;
  return Math.hypot(vyDelta, vxDelta);
}

export function computeOpponentImpactDamagePercent(params: {
  maxHp: number;
  currentHp: number;
  isHeavy: boolean;
  relSpeedKmh: number;
  nosActive?: boolean;
  dmgMult?: number;
  isPit?: boolean;
  allowLegacyOneHit?: boolean;
}): { damage: number; nextHp: number; neutralized: boolean } {
  const maxHp = Math.max(1, params.maxHp);
  const currentHp = Math.max(0, params.currentHp);
  const dmgMult = params.dmgMult ?? 1;
  const relIntensity = clamp((params.relSpeedKmh - 25) / 165, 0, 1);

  if (params.nosActive) {
    if (params.allowLegacyOneHit || currentHp < maxHp * COMBAT_NITRO_FINISHER_HP_RATIO) {
      return {
        damage: Math.max(1, Math.round(currentHp)),
        nextHp: 0,
        neutralized: true,
      };
    }
    // Intact opponent under Nitro: NO 1-hit KO in open field
    const nosScale = clamp(0.95 + (dmgMult - 1) * 0.25, 0.95, 1.12);
    const rawPct = params.isHeavy
      ? clamp((0.52 + 0.11 * relIntensity) * nosScale, 0.5, 0.72)
      : clamp((0.66 + 0.06 * relIntensity) * nosScale, 0.65, 0.75);
    const maxSafe = Math.max(1, currentHp - Math.max(1, Math.round(maxHp * 0.24)));
    const damage = clamp(Math.round(maxHp * rawPct), 1, maxSafe);
    const nextHp = Math.max(0, currentHp - damage);
    return { damage, nextHp, neutralized: nextHp <= 0 };
  }

  // Standard combat hits: 35%-45% of maxHp on common/standard opponents, 28%-35% on heavy/bosses
  const basePct = params.isHeavy
    ? 0.28 + 0.06 * relIntensity + (params.isPit ? 0.01 : 0)
    : 0.35 + 0.08 * relIntensity + (params.isPit ? 0.02 : 0);
  let damage = Math.max(1, Math.round(maxHp * basePct * dmgMult));

  // Prevent non-Nitro 1-hit KO against intact opponents (>= 90% HP)
  if (!params.allowLegacyOneHit && currentHp >= maxHp * 0.9) {
    const intactFloor = Math.max(1, Math.round(maxHp * 0.22));
    damage = Math.min(damage, Math.max(1, currentHp - intactFloor));
  }
  const nextHp = Math.max(0, currentHp - damage);
  return {
    damage,
    nextHp,
    neutralized: nextHp <= 0,
  };
}

export function computeCivilianTrafficPlayerDamage(params: {
  playerMaxHp?: number;
  isLateral: boolean;
  isPit: boolean;
  isTruck: boolean;
  isRearCrash: boolean;
  relSpeedKmh: number;
}): number {
  const maxHp = Math.max(1, params.playerMaxHp ?? 200);
  if (params.isRearCrash) {
    return Math.round(maxHp * 0.15);
  }
  if (params.isTruck && params.isLateral) {
    return Math.round(maxHp * 0.09);
  }
  if (params.isLateral) {
    return Math.round(maxHp * 0.045);
  }
  if (params.isPit) {
    return Math.round(maxHp * 0.05);
  }
  // High-speed frontal/rear collision with civilian traffic: 10%-15% of player maxHp
  const relRatio = clamp((params.relSpeedKmh - 70) / 180, 0, 1);
  return Math.round(maxHp * clamp(0.1 + relRatio * 0.05, 0.1, 0.15));
}

export function getHpDegradationStage(hp: number, maxHp: number): HpDegradationStage {
  if (maxHp <= 0) return 'clean';
  const ratio = hp / maxHp;
  if (ratio >= 0.6) return 'clean';
  if (ratio >= 0.35) return 'steam';
  if (ratio >= 0.15) return 'smoke';
  return 'fire';
}

export type UnifiedOpponentCategory =
  | 'street_racer'
  | 'motorcycle'
  | 'police_standard'
  | 'police_interceptor'
  | 'police_swat'
  | 'rival'
  | 'nemesis';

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

export const CALIBRATED_POLICE_STANDARD_HP = 100;
export const CALIBRATED_POLICE_INTERCEPTOR_HP = 160;
export const CALIBRATED_POLICE_SWAT_HP = 240;

/**
 * Unified opponent durability scale (Step 4C-0.8):
 *  - Street racer / common opponent: 110 HP (2-3 strong hits)
 *  - Motorcycle racer: 85 HP (2 strong hits)
 *  - Standard Police Cruiser: 100 HP (survives prolonged melee / 3-4 hits)
 *  - Police Interceptor: 160 HP (5-6 hits)
 *  - Police SWAT SUV: 240 HP (heavy hits or high-speed wall/traffic slams)
 *  - Rival / Boss: 260..550 HP (4-6 heavy hits)
 *  - Nemesis: 380 HP (5-6 heavy hits)
 */
export function getUnifiedOpponentMaxHp(category: UnifiedOpponentCategory, stageIndex = 0): number {
  switch (category) {
    case 'motorcycle':
      return 85;
    case 'street_racer':
      return 110;
    case 'police_standard':
      return CALIBRATED_POLICE_STANDARD_HP;
    case 'police_interceptor':
      return CALIBRATED_POLICE_INTERCEPTOR_HP;
    case 'police_swat':
      return CALIBRATED_POLICE_SWAT_HP;
    case 'rival':
      return Math.min(550, 260 + Math.max(0, stageIndex) * 15);
    case 'nemesis':
      return NEMESIS_MAX_HP;
  }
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

export function shouldSpawnRegularRepair(params: {
  hp: number;
  distanceMeters: number;
  nextRepairDistanceMeters: number;
  mode: GameMode;
  progress: number;
}): boolean {
  const threshold = getCampaignBalanceConfig(params.mode).repairHpThreshold;
  if (params.hp <= 0 || params.hp >= threshold) return false;
  if (params.mode !== 'endless' && params.progress >= 0.94) return false;
  return params.distanceMeters >= params.nextRepairDistanceMeters;
}

export function shouldSpawnSuperRepair(params: {
  hp: number;
  superSpawnsInRace: number;
  distanceMeters: number;
  lastSuperSpawnDistanceMeters: number;
  mode: GameMode;
  progress: number;
}): boolean {
  if (params.hp <= 0 || params.hp >= SUPER_REPAIR_SPAWN_HP_THRESHOLD) return false;
  if (params.superSpawnsInRace >= SUPER_REPAIR_MAX_PER_RACE) return false;
  if (params.mode !== 'endless' && params.progress >= 0.94) return false;
  return params.distanceMeters - params.lastSuperSpawnDistanceMeters >= SUPER_REPAIR_MIN_SPACING_METERS;
}

export function stepMagneticRepairPickup(
  player: Pick<PlayerState, 'x' | 'y' | 'crashTimer'>,
  hazard: RoadHazard,
  roadCenterX: number,
  dt: number,
  magnetMarginPx = REPAIR_MAGNET_MARGIN_PX
): boolean {
  if (
    (hazard.kind !== 'repair' && hazard.kind !== 'super_repair') ||
    hazard.active === false ||
    hazard.triggered ||
    player.crashTimer > 0
  ) {
    return false;
  }
  const pHalfW = PLAYER_WIDTH / 2 - 1;
  const pHalfH = PLAYER_HEIGHT / 2 - 1;
  const hHalfW = hazard.width / 2;
  const hHalfH = hazard.height / 2;
  // Pull smoothly inside an outer halo slightly wider than the +14px instant magnetic capture box
  const pullReachX = pHalfW + hHalfW + magnetMarginPx + 14;
  const pullReachY = pHalfH + hHalfH + magnetMarginPx + 14;
  const dx = player.x - hazard.x;
  const dy = player.y - hazard.y;
  if (Math.abs(dx) <= pullReachX && Math.abs(dy) <= pullReachY) {
    const pullFactor = Math.min(1, Math.max(0.15, dt * 18));
    hazard.x += dx * pullFactor;
    hazard.y += dy * pullFactor;
    hazard.roadOffsetX = hazard.x - roadCenterX;
    return true;
  }
  return false;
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

export function getPoliceMaxHp(tier?: PoliceTier): number {
  if (tier === 4) return CALIBRATED_POLICE_SWAT_HP;
  if (tier === 2 || tier === 3) return CALIBRATED_POLICE_INTERCEPTOR_HP;
  return CALIBRATED_POLICE_STANDARD_HP;
}

export function getPoliceCombatMass(tier?: PoliceTier): number {
  if (tier === 4) return POLICE_SWAT_MASS;
  if (tier === 2 || tier === 3) return POLICE_INTERCEPTOR_MASS;
  return POLICE_STANDARD_MASS;
}

export function getPlayerCombatMass(
  carId: CarId = 'apex_gt96',
  carProfileOverride?: CarPhysicsProfile
): number {
  const spec = CAR_SPECS[carId] ?? CAR_SPECS.apex_gt96;
  const weightMult = carProfileOverride?.impactWeightMult ?? spec.physics.impactWeightMult ?? 1.0;
  const armorFactor = clamp((spec.stats.armor ?? 7) / 7, 0.75, 1.45);
  return clamp(weightMult * 0.65 + armorFactor * 0.35, 0.85, 1.65);
}

/**
 * Detects when a pursuer (Police, Rival, or Nemesis) clips the rear quarter / rear corner
 * of the player's car (attempting a PIT spin-out).
 */
export function isRearQuarterPitOnPlayer(
  playerY: number,
  opponentY: number,
  dx: number,
  combinedHalfW: number,
  playerHalfH = PLAYER_HEIGHT * 0.5 - 1
): boolean {
  // Screen Y increases downward: opponentY > playerY means opponent is behind the player
  const behindOffset = opponentY - playerY;
  return (
    behindOffset >= playerHalfH * 0.45 &&
    behindOffset <= playerHalfH * 2.15 &&
    Math.abs(dx) >= combinedHalfW * 0.28
  );
}

export interface LateralImpulseExchange {
  opponentLateralVx: number;
  playerRecoilVx: number;
  opponentShare: number;
  playerShare: number;
}

/**
 * Transfers door-to-door lateral momentum proportionally to vehicle mass/armor and active lean.
 * Heavier vehicles (e.g. Ironclad 4x4, SWAT SUV, Elite Interceptor, Nemesis) dominate shoves
 * unless the lighter vehicle actively counter-leans or uses Nitro.
 */
export function computeLateralImpulseExchange(params: {
  playerMass: number;
  opponentMass: number;
  baseImpulse: number;
  pushToOpponentDir: -1 | 1;
  playerPressing?: boolean;
  opponentPressing?: boolean;
  nosActive?: boolean;
}): LateralImpulseExchange {
  const pMass = Math.max(0.5, params.playerMass);
  const oMass = Math.max(0.5, params.opponentMass);
  const totalMass = pMass + oMass;
  let opponentShare = clamp((pMass / totalMass) * 2.0, 0.52, 1.48);
  let playerShare = clamp((oMass / totalMass) * 2.0, 0.48, 1.52);

  if (params.nosActive) {
    opponentShare = Math.min(1.6, opponentShare * 1.22);
    playerShare = Math.max(0.4, playerShare * 0.82);
  }
  if (params.playerPressing) {
    opponentShare = Math.min(1.65, opponentShare * 1.18);
    playerShare = Math.max(0.42, playerShare * 0.78);
  }
  if (params.opponentPressing) {
    playerShare = Math.min(1.68, playerShare * 1.24);
    opponentShare = Math.max(0.48, opponentShare * 0.86);
  }

  return {
    opponentLateralVx: Math.round(params.pushToOpponentDir * params.baseImpulse * opponentShare),
    playerRecoilVx: Math.round(-params.pushToOpponentDir * params.baseImpulse * 0.72 * playerShare),
    opponentShare,
    playerShare,
  };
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

export function applyOilSlickEffect(
  player: Pick<PlayerState, 'x' | 'speedKmh'>,
  roadCenter: number
): { vx: number; oilSlipTimer: number; speedKmh: number } {
  const dir: -1 | 1 = player.x < roadCenter ? 1 : -1;
  return {
    vx: dir * 92,
    oilSlipTimer: 0.5,
    speedKmh: Math.max(40, player.speedKmh * 0.9),
  };
}

export function stepOilSlip(
  player: Pick<PlayerState, 'vx' | 'oilSlipTimer'>,
  dt: number
): { vx: number; oilSlipTimer: number; lateralStepPx: number } {
  const timer = player.oilSlipTimer ?? 0;
  if (timer <= 0) {
    return { vx: 0, oilSlipTimer: 0, lateralStepPx: 0 };
  }
  const nextTimer = Math.max(0, timer - dt);
  return {
    vx: nextTimer <= 0 ? 0 : player.vx,
    oilSlipTimer: nextTimer,
    lateralStepPx: player.vx * dt,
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
 * Relative closing speed (px/s) for traffic vehicles.
 * Compresses closing speed above +150 km/h delta so even at 465+ km/h with NOS
 * the player always has >= 1.3s of clear road visibility before crossing any vehicle.
 */
export function computeTrafficRelSpeedPx(playerSpeedKmh: number, carSpeedKmh: number): number {
  const rawDelta = playerSpeedKmh - carSpeedKmh;
  if (rawDelta <= 0) {
    return rawDelta * 1.05;
  }
  const effectiveDelta = rawDelta <= 150 ? rawDelta : 150 + (rawDelta - 150) * 0.22;
  return effectiveDelta * 1.05;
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

/**
 * Checks whether a candidate spawn Y is on top of, immediately before, or immediately behind
 * an active police roadblock (stationary angled cruisers or roadblock barricade hazard).
 */
export function isNearActiveRoadblock(
  traffic: readonly (Pick<TrafficCar, 'y'> & Partial<Pick<TrafficCar, 'isRoadblockCruiser' | 'wrecked'>>)[],
  hazards?: readonly (Pick<RoadHazard, 'kind' | 'y' | 'triggered'> &
    Partial<Pick<RoadHazard, 'active' | 'tossed'>>)[],
  spawnY = -56,
  clearanceBehindPx = 240,
  clearanceAheadPx = 180
): boolean {
  for (let i = 0; i < traffic.length; i++) {
    const c = traffic[i];
    if (!c.isRoadblockCruiser || c.wrecked) continue;
    if (spawnY >= c.y - clearanceAheadPx && spawnY <= c.y + clearanceBehindPx) {
      return true;
    }
  }
  if (hazards) {
    for (let i = 0; i < hazards.length; i++) {
      const h = hazards[i];
      if (h.active === false || h.triggered || h.tossed || h.kind !== 'roadblock') continue;
      if (spawnY >= h.y - clearanceAheadPx && spawnY <= h.y + clearanceBehindPx) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Prevents spawning directly on top of another car, on top of a cone hazard,
 * near an active police roadblock, OR blocking all active lanes simultaneously
 * (guarantees at least 1 navigable free lane in both 4-lane and 2-lane narrowed sections).
 */
export function canSpawnInLane(
  traffic: (Pick<TrafficCar, 'y' | 'lane' | 'targetLane' | 'roadOffsetX'> &
    Partial<Pick<TrafficCar, 'width' | 'height' | 'kind' | 'isRoadblockCruiser' | 'wrecked'>>)[],
  spawnY: number,
  lane: number,
  roadOffsetX: number,
  hazards?: (Pick<RoadHazard, 'kind' | 'y' | 'roadOffsetX' | 'triggered'> &
    Partial<Pick<RoadHazard, 'active' | 'tossed'>>)[],
  isTruck = false,
  allowedLanes: readonly number[] = [0, 1, 2]
): boolean {
  if (isNearActiveRoadblock(traffic, hazards, spawnY)) {
    return false;
  }

  const activeLanes = allowedLanes.length > 0 ? allowedLanes : [0, 1, 2];
  const isNarrowedBand = activeLanes.length < LANE_COUNT;
  if (isNarrowedBand && !activeLanes.includes(lane)) {
    return false;
  }

  const spawnW = isTruck ? 26 : 22;
  const bandBehind = isNarrowedBand ? 175 : 145;
  const bandAhead = isNarrowedBand ? 155 : 125;
  const sameBandCars = traffic.filter(
    (c) => !c.wrecked && c.y < spawnY + bandBehind && c.y > spawnY - bandAhead
  );

  if (
    sameBandCars.some((c) => {
      const cW = c.width ?? 22;
      const cTruck = isTruck || c.kind === 'truck' || (c.height ?? 36) > 40;
      const minDy = cTruck ? 96 : 80;
      const minDx = Math.max(30, (cW + spawnW) * 0.5 + 4);
      return Math.abs(c.roadOffsetX - roadOffsetX) < minDx && Math.abs(c.y - spawnY) < minDy;
    })
  ) {
    return false;
  }

  if (
    hazards?.some(
      (h) =>
        h.active !== false &&
        !h.triggered &&
        !h.tossed &&
        Math.abs(h.y - spawnY) < (h.kind === 'cone' ? 52 : 96) &&
        Math.abs(h.roadOffsetX - roadOffsetX) < 32
    )
  ) {
    return false;
  }

  const activeLaneSet = new Set<number>(activeLanes);
  const occupiedActiveLanes = new Set<number>();

  const markOffsetLanes = (off: number, width: number) => {
    for (let i = 0; i < activeLanes.length; i++) {
      const al = activeLanes[i];
      const alOff = laneToRoadOffset(al);
      if (Math.abs(off - alOff) < (width + 22) * 0.5 + 4) {
        occupiedActiveLanes.add(al);
      }
    }
  };

  for (const c of sameBandCars) {
    if (activeLaneSet.has(c.lane)) occupiedActiveLanes.add(c.lane);
    if (activeLaneSet.has(c.targetLane)) occupiedActiveLanes.add(c.targetLane);
    markOffsetLanes(c.roadOffsetX, c.width ?? 22);
  }

  if (hazards && isNarrowedBand) {
    for (const h of hazards) {
      if (h.active === false || h.triggered || h.tossed) continue;
      if (h.kind !== 'cone' && h.kind !== 'roadblock') continue;
      if (Math.abs(h.y - spawnY) < 96) {
        markOffsetLanes(h.roadOffsetX, 16);
      }
    }
  }

  if (activeLaneSet.has(lane)) {
    occupiedActiveLanes.add(lane);
  }
  markOffsetLanes(roadOffsetX, spawnW);

  // Never allow all active lanes to be blocked in the same passing band (always keep >= 1 free lane)
  if (occupiedActiveLanes.size >= activeLaneSet.size) {
    return false;
  }
  return true;
}

export function pickConvoyCompanionSlot(
  anchorLane: number,
  anchorY: number,
  allowedLanes: number[],
  traffic: (Pick<TrafficCar, 'y' | 'lane' | 'targetLane' | 'roadOffsetX'> &
    Partial<Pick<TrafficCar, 'width' | 'height' | 'kind' | 'isRoadblockCruiser' | 'wrecked'>>)[],
  hazards?: (Pick<RoadHazard, 'kind' | 'y' | 'roadOffsetX' | 'triggered'> &
    Partial<Pick<RoadHazard, 'active' | 'tossed'>>)[],
  mirrorMode = false
): { lane: number; roadOffsetX: number; spawnY: number } | null {
  // Never spawn side-by-side convoy companions inside 2-lane narrowed sections
  if (allowedLanes.length <= 2) {
    return null;
  }
  const neighborRaw = [anchorLane - 1, anchorLane + 1].filter((l) => allowedLanes.includes(l));
  for (const raw of neighborRaw) {
    const lane = mirrorMode ? LANE_COUNT - 1 - raw : raw;
    const roadOffsetX = laneToRoadOffset(lane);
    const spawnY = anchorY - 46;
    if (canSpawnInLane(traffic, spawnY, lane, roadOffsetX, hazards, false, allowedLanes)) {
      return { lane, roadOffsetX, spawnY };
    }
  }
  return null;
}

export function stepTrafficCar(
  car: TrafficCar,
  playerX: number,
  playerY: number,
  playerSpeedKmh: number,
  dt: number,
  roadCenterAtCar = ROAD_CENTER_X,
  mods?: Pick<DifficultyModifiers, 'blueReactionRangePx' | 'blueSignalDuration' | 'blueLaneSpeed'>,
  wanted?: Pick<WantedModifiers, 'policePursuitThresholdKmh' | 'policeMaxSpeedKmh'>,
  nearbyTraffic?: TrafficCar[],
  nearbyHazards?: RoadHazard[],
  roadHalfWidth = ROAD_WIDTH / 2,
  sectorLevel = 1,
  streetRacerSpeedMult = 1
): void {
  car.flashPhase += dt * (car.pursuitActive ? 18 : 10);
  car.isBraking = false;
  const maxRoadOffset = Math.max(24, roadHalfWidth - car.width * 0.5 - 2);
  if (car.isStreetRacer && car.kind !== 'police') {
    stepPhysicsWallSlamCooldown(car, dt);
  }

  // Calibrate live police units to authentic tier durability (145 Standard / 195 Interceptor / 260 SWAT) & mass
  if (car.kind === 'police' && !car.durabilityCalibrated) {
    const tierHp = getPoliceMaxHp(car.policeTier);
    car.combatMass = getPoliceCombatMass(car.policeTier);
    if (
      car.maxHp === undefined ||
      car.hp === undefined ||
      car.maxHp === 100 ||
      car.maxHp === 170 ||
      car.maxHp === 110
    ) {
      car.maxHp = tierHp;
      car.hp = tierHp;
    }
    car.durabilityCalibrated = true;
  }

  if (car.shovedByPlayerTimer && car.shovedByPlayerTimer > 0) {
    car.shovedByPlayerTimer = Math.max(0, car.shovedByPlayerTimer - dt);
  }
  if (car.playerPinballTimer && car.playerPinballTimer > 0) {
    car.playerPinballTimer = Math.max(0, car.playerPinballTimer - dt);
  }
  if (car.hitCooldown && car.hitCooldown > 0) {
    car.hitCooldown = Math.max(0, car.hitCooldown - dt);
  }
  if (car.hitFlashTimer && car.hitFlashTimer > 0) {
    car.hitFlashTimer = Math.max(0, car.hitFlashTimer - dt);
  }

  if (car.wrecked) {
    car.crashTimer = Math.max(0, (car.crashTimer ?? 0) - dt);
    car.speedKmh = Math.max(0, car.speedKmh - 260 * dt);
    car.lateralVx = (car.lateralVx ?? 0) * Math.max(0, 1 - dt * 3);
    car.roadOffsetX = clamp(car.roadOffsetX + (car.lateralVx ?? 0) * dt, -maxRoadOffset, maxRoadOffset);
    const relSpeedPx = computeTrafficRelSpeedPx(playerSpeedKmh, car.speedKmh);
    car.y += relSpeedPx * dt;
    car.x = roadCenterAtCar + car.roadOffsetX;
    return;
  }

  // Stationary angled police roadblock cruisers hold formation with flashing giroflex until struck
  if (
    car.kind === 'police' &&
    car.isRoadblockCruiser &&
    !car.pinballLaunched &&
    (car.spinTimer ?? 0) <= 0 &&
    (car.shovedByPlayerTimer ?? 0) <= 0
  ) {
    car.speedKmh = 0;
    car.pursuitActive = true;
    car.flashPhase += dt * 11;
    const relSpeedPx = computeTrafficRelSpeedPx(playerSpeedKmh, 0);
    car.y += relSpeedPx * dt;
    car.x = roadCenterAtCar + car.roadOffsetX;
    return;
  }

  // Apply lateral skid/knockback physics when spinning or bumped
  if (car.spinTimer && car.spinTimer > 0) {
    car.spinTimer = Math.max(0, car.spinTimer - dt);
    car.roadOffsetX += (car.lateralVx ?? 0) * dt;
    const latDecay = car.pinballLaunched ? 1.45 : 2.2;
    car.lateralVx = (car.lateralVx ?? 0) * Math.max(0, 1 - dt * latDecay);
    if (car.pinballLaunched) {
      car.spinAngle = (car.spinAngle ?? 0) + (car.spinDir || 1) * 14 * dt;
      car.speedKmh = Math.max(115, car.speedKmh - 85 * dt);
    }
    if (car.spinTimer <= 0) {
      car.spinDir = 0;
      car.pinballLaunched = false;
      car.playerPinballTimer = 0;
      car.spinAngle = 0;
    }
  } else if (car.lateralVx && Math.abs(car.lateralVx) > 1) {
    car.roadOffsetX += car.lateralVx * dt;
    car.lateralVx *= Math.max(0, 1 - dt * 4.5);
  } else {
    car.lateralVx = 0;
  }

  // Police cruiser pursuit behavior with human 0.35s reaction delay & Level 3+ lead side-by-side pressure
  if (car.kind === 'police' && !(car.spinTimer && car.spinTimer > 0)) {
    if (car.trackedPlayerX === undefined) {
      car.trackedPlayerX = playerX;
    }
    if (car.reactionTimer === undefined) {
      car.reactionTimer = 0.35;
    } else {
      car.reactionTimer -= dt;
      if (car.reactionTimer <= 0) {
        car.reactionTimer = 0.35;
        car.trackedPlayerX = playerX;
      }
    }

    const pursuitThreshold = wanted?.policePursuitThresholdKmh ?? POLICE_PURSUIT_SPEED_THRESHOLD_KMH;
    const maxCopSpeed = wanted?.policeMaxSpeedKmh ?? 340;
    if (playerSpeedKmh > pursuitThreshold && car.y > -40 && car.y < playerY + 55) {
      car.pursuitActive = true;
    }
    if (car.pursuitActive) {
      let isLeadPolice = true;
      if (nearbyTraffic && nearbyTraffic.length > 0) {
        let bestDist = Math.abs(car.y - playerY);
        let bestId = car.id;
        for (let i = 0; i < nearbyTraffic.length; i++) {
          const other = nearbyTraffic[i];
          if (other.kind === 'police' && !other.wrecked && other.pursuitActive) {
            const d = Math.abs(other.y - playerY);
            if (d < bestDist || (d === bestDist && other.id < bestId)) {
              bestDist = d;
              bestId = other.id;
            }
          }
        }
        isLeadPolice = bestId === car.id;
      }

      const sidePressureActive = sectorLevel >= 3 && isLeadPolice;
      const inSideWindow = car.y >= playerY - 95 && car.y <= playerY + 55;

      if (sidePressureActive && inSideWindow) {
        // Pacing speed alongside player: never brake-checks ahead of player
        const paceTarget = clamp(
          playerSpeedKmh + (car.y > playerY + 14 ? 14 : car.y < playerY - 24 ? -8 : 2),
          140,
          maxCopSpeed
        );
        if (car.speedKmh < paceTarget) {
          car.speedKmh = Math.min(paceTarget, car.speedKmh + 170 * dt);
        } else {
          car.speedKmh = Math.max(paceTarget, car.speedKmh - 55 * dt);
        }
      } else {
        car.speedKmh = Math.min(maxCopSpeed, car.speedKmh + 195 * dt);
      }

      const closeVertical = Math.abs(car.y - playerY) < 120;
      const nearbyCone = nearbyHazards?.find(
        (h) =>
          h.active !== false &&
          !h.triggered &&
          !h.tossed &&
          h.kind === 'cone' &&
          Math.abs(h.y - car.y) < 130 &&
          Math.abs(h.roadOffsetX - car.roadOffsetX) < 36
      );
      const blockingTraffic = nearbyTraffic?.find(
        (o) =>
          o.id !== car.id &&
          !o.wrecked &&
          Math.abs(o.y - car.y) < (o.height + car.height) * 0.5 + 32 &&
          Math.abs(o.roadOffsetX - car.roadOffsetX) < (o.width + car.width) * 0.5 + 8
      );

      let targetOffset = car.roadOffsetX;
      let lateralStepRate = wanted ? 86 : 72;
      if (blockingTraffic) {
        const passDir = car.roadOffsetX >= blockingTraffic.roadOffsetX ? 1 : -1;
        targetOffset = clamp(
          blockingTraffic.roadOffsetX + passDir * ((blockingTraffic.width + car.width) * 0.5 + 14),
          -maxRoadOffset,
          maxRoadOffset
        );
      } else if (nearbyCone) {
        const dodgeDir = car.roadOffsetX >= nearbyCone.roadOffsetX ? 1 : -1;
        targetOffset = clamp(nearbyCone.roadOffsetX + dodgeDir * 44, -maxRoadOffset, maxRoadOffset);
      } else if (sidePressureActive) {
        // Contest lane space gradually beside trackedPlayerX (updated every 0.35s, zero telepathy)
        const trackedOffset = clamp(car.trackedPlayerX - roadCenterAtCar, -maxRoadOffset, maxRoadOffset);
        const sideGap = (car.width + PLAYER_WIDTH) * 0.5 + 10;
        const preferredSide =
          Math.abs(car.roadOffsetX - trackedOffset) > 4
            ? car.roadOffsetX >= trackedOffset
              ? 1
              : -1
            : trackedOffset >= 0
              ? -1
              : 1;
        let candSideOffset = trackedOffset + preferredSide * sideGap;
        if (Math.abs(candSideOffset) > maxRoadOffset) {
          candSideOffset = trackedOffset - preferredSide * sideGap;
        }
        targetOffset = clamp(candSideOffset, -maxRoadOffset, maxRoadOffset);
        lateralStepRate = 54;
      } else if (!closeVertical) {
        targetOffset = clamp(
          car.trackedPlayerX - roadCenterAtCar,
          -maxRoadOffset,
          maxRoadOffset
        );
      }

      const dx = targetOffset - car.roadOffsetX;
      const step = lateralStepRate * dt;
      if (Math.abs(dx) <= step) {
        car.roadOffsetX = targetOffset;
      } else {
        car.roadOffsetX += Math.sign(dx) * step;
      }
    }
  }

  // Civilian Roadblock Awareness: steer early into the open breach lane or brake/stop before blocking cruisers
  let roadblockAheadActive = false;
  let closestRoadblockBlocker: { y: number; roadOffsetX: number; width: number; height: number } | null = null;
  if (
    car.kind !== 'police' &&
    !car.pinballLaunched &&
    !(car.spinTimer && car.spinTimer > 0)
  ) {
    const rbBlockers: Array<{ y: number; roadOffsetX: number; width: number; height: number }> = [];
    if (nearbyTraffic) {
      for (let i = 0; i < nearbyTraffic.length; i++) {
        const other = nearbyTraffic[i];
        if (other.id === car.id || !other.isRoadblockCruiser || other.wrecked) continue;
        const dy = car.y - other.y;
        if (dy >= -14 && dy <= 240) {
          rbBlockers.push(other);
        }
      }
    }
    if (nearbyHazards) {
      for (let i = 0; i < nearbyHazards.length; i++) {
        const h = nearbyHazards[i];
        if (h.active === false || h.triggered || h.tossed || h.kind !== 'roadblock') continue;
        const dy = car.y - h.y;
        if (dy >= -14 && dy <= 240) {
          rbBlockers.push({ y: h.y, roadOffsetX: h.roadOffsetX, width: h.width, height: h.height });
        }
      }
    }

    if (rbBlockers.length > 0) {
      roadblockAheadActive = true;
      const isOffsetBlockedByRoadblock = (off: number): boolean =>
        rbBlockers.some((rb) => Math.abs(rb.roadOffsetX - off) < (car.width + rb.width) * 0.5 + 8);

      const currentBlocked = isOffsetBlockedByRoadblock(car.roadOffsetX);
      const targetBlocked = isOffsetBlockedByRoadblock(laneToRoadOffset(car.targetLane));

      if (currentBlocked || targetBlocked) {
        let bestOpenLane: number | null = null;
        let bestDist = Infinity;
        for (let l = 0; l < LANE_COUNT; l++) {
          const lOff = laneToRoadOffset(l);
          if (Math.abs(lOff) > maxRoadOffset + 4) continue;
          if (isOffsetBlockedByRoadblock(lOff)) continue;
          const dist = Math.abs(lOff - car.roadOffsetX);
          if (dist < bestDist) {
            bestDist = dist;
            bestOpenLane = l;
          }
        }

        if (bestOpenLane !== null) {
          const openOff = clamp(laneToRoadOffset(bestOpenLane), -maxRoadOffset, maxRoadOffset);
          const dirToOpen: -1 | 1 = openOff >= car.roadOffsetX ? 1 : -1;
          const sideOccupied =
            nearbyTraffic?.some(
              (o) =>
                o.id !== car.id &&
                !o.wrecked &&
                !o.isRoadblockCruiser &&
                Math.abs(o.y - car.y) < (o.height + car.height) * 0.5 + 6 &&
                Math.sign(o.roadOffsetX - car.roadOffsetX) === dirToOpen &&
                Math.abs(o.roadOffsetX - car.roadOffsetX) < (o.width + car.width) * 0.5 + 14
            ) ?? false;

          car.targetLane = bestOpenLane;
          car.signalDir = dirToOpen;
          car.signalTimer = 0;
          if (!sideOccupied) {
            car.changingLane = true;
            if (car.isMotorcycle) {
              car.motoWeaveDir = dirToOpen;
              car.motoWeaveTimer = 0.65;
            }
          }
        }
      }

      // Check if still aligned with any blocking cruiser/barricade ahead
      let minRbDy = Infinity;
      for (let i = 0; i < rbBlockers.length; i++) {
        const rb = rbBlockers[i];
        const dy = car.y - rb.y;
        if (dy >= -12 && dy < minRbDy && Math.abs(rb.roadOffsetX - car.roadOffsetX) < (car.width + rb.width) * 0.5 + 6) {
          minRbDy = dy;
          closestRoadblockBlocker = rb;
        }
      }

      if (closestRoadblockBlocker) {
        const minSafeDy = (car.height + closestRoadblockBlocker.height) * 0.5 + 12;
        const dy = car.y - closestRoadblockBlocker.y;
        car.isBraking = true;
        if (dy <= minSafeDy + 6) {
          car.speedKmh = 0;
        } else {
          const approachRatio = clamp((dy - (minSafeDy + 6)) / 135, 0, 1);
          const speedCap = approachRatio * 95;
          car.speedKmh = Math.min(car.speedKmh, Math.max(speedCap, car.speedKmh - 290 * dt));
        }
      }
    }
  }

  // Same-lane Traffic AI: brake with red lights when approaching slower car ahead, or dodge/overtake cleanly
  let closestFront: TrafficCar | null = null;
  let closestDy = 999;
  if (!car.pinballLaunched && nearbyTraffic && nearbyTraffic.length > 1) {
    const lateralGapThreshold = car.width * 0.5 + 14;
    for (let i = 0; i < nearbyTraffic.length; i++) {
      const other = nearbyTraffic[i];
      if (other.id === car.id) continue;
      const dy = car.y - other.y; // positive when `other` is physically ahead on track
      if (dy > 0 && dy < 115 && Math.abs(other.roadOffsetX - car.roadOffsetX) < lateralGapThreshold) {
        if (dy < closestDy) {
          closestDy = dy;
          closestFront = other;
        }
      }
    }

    const policeAheadOfPlayer =
      car.kind === 'police' &&
      car.pursuitActive &&
      sectorLevel >= 3 &&
      car.y < playerY &&
      Math.abs(car.roadOffsetX - (playerX - roadCenterAtCar)) < 28;

    if (closestFront && closestDy < 92 && !policeAheadOfPlayer && (closestFront.speedKmh < car.speedKmh + 6 || closestDy < 54)) {
      car.isBraking = true;
      const frontStoppedOrRoadblock = Boolean(closestFront.isRoadblockCruiser) || closestFront.speedKmh <= 5;
      const decel = frontStoppedOrRoadblock || closestDy < 54 ? 260 : 135;
      const targetSpeed = frontStoppedOrRoadblock ? 0 : Math.max(48, closestFront.speedKmh - 14);
      if (car.speedKmh > targetSpeed) {
        car.speedKmh = Math.max(targetSpeed, car.speedKmh - decel * dt);
      }
      const minFrontDy = (car.height + closestFront.height) * 0.5 + 10;
      if (frontStoppedOrRoadblock && closestDy <= minFrontDy + 4) {
        car.speedKmh = 0;
      }

      // Non-truck / non-police cars attempt a safe avoidance lane change if a neighbor lane is clear
      if (
        !roadblockAheadActive &&
        car.kind !== 'truck' &&
        car.kind !== 'police' &&
        !car.changingLane &&
        car.signalDir === 0 &&
        !(car.spinTimer && car.spinTimer > 0) &&
        closestDy < 82
      ) {
        for (const dir of [-1, 1] as const) {
          const cand = car.lane + dir;
          if (cand < 0 || cand >= LANE_COUNT) continue;
          const candOff = laneToRoadOffset(cand);
          if (Math.abs(candOff) > maxRoadOffset) continue;
          const blocked = nearbyTraffic.some(
            (o) =>
              o.id !== car.id &&
              !o.wrecked &&
              Math.abs(o.y - car.y) <= 90 &&
              (o.lane === cand || o.targetLane === cand || Math.abs(o.roadOffsetX - candOff) < 34)
          );
          if (!blocked) {
            car.targetLane = cand;
            car.signalDir = dir;
            car.signalTimer = 0.25;
            break;
          }
        }
      }
    }
  }

  // Heavy Truck Overtake (35% eligible): 0.75s large orange lateral arrow, then 1.1s heavy glide into free adjacent lane
  if (
    !roadblockAheadActive &&
    car.kind === 'truck' &&
    car.heavyOvertakeEligible &&
    !car.hasChangedLane &&
    !car.changingLane &&
    !(car.spinTimer && car.spinTimer > 0)
  ) {
    const approachingSlower = Boolean(closestFront && closestFront.speedKmh < car.speedKmh + 12 && closestDy < 115);
    const inUpperHalf = car.y >= -10 && car.y <= 245;
    if (car.signalDir === 0 && (approachingSlower || inUpperHalf)) {
      const candidateDirs: (-1 | 1)[] = car.lane >= 2 ? [-1, 1] : [1, -1];
      for (const dir of candidateDirs) {
        const cand = car.lane + dir;
        if (cand < 0 || cand >= LANE_COUNT) continue;
        const candOff = laneToRoadOffset(cand);
        if (Math.abs(candOff) > maxRoadOffset) continue;
        const blocked = nearbyTraffic?.some(
          (o) =>
            o.id !== car.id &&
            !o.wrecked &&
            Math.abs(o.y - car.y) <= 90 &&
            (o.lane === cand || o.targetLane === cand || Math.abs(o.roadOffsetX - candOff) < 36)
        );
        if (!blocked) {
          car.targetLane = cand;
          car.signalDir = dir;
          car.signalTimer = TRUCK_SIGNAL_DURATION_SEC;
          car.laneChangeDuration = TRUCK_LANE_GLIDE_DURATION_SEC;
          break;
        }
      }
    } else if (car.signalDir !== 0 && !car.changingLane) {
      car.signalTimer -= dt;
      if (car.signalTimer <= 0) {
        car.signalTimer = 0;
        car.changingLane = true;
      }
    }
  }

  // Cone avoidance AI for non-truck cars (nudge away from cones ahead when safe, never into a roadblock cruiser)
  if (
    !roadblockAheadActive &&
    !car.pinballLaunched &&
    nearbyHazards &&
    car.kind !== 'truck' &&
    !(car.spinTimer && car.spinTimer > 0)
  ) {
    for (let i = 0; i < nearbyHazards.length; i++) {
      const h = nearbyHazards[i];
      if (h.active === false || h.triggered || h.tossed || h.kind !== 'cone') continue;
      const dy = car.y - h.y;
      const dx = car.roadOffsetX - h.roadOffsetX;
      if (dy > 10 && dy < 88 && Math.abs(dx) < car.width / 2 + h.width / 2 + 4) {
        const steerOut = dx >= 0 ? 1 : -1;
        car.roadOffsetX = clamp(car.roadOffsetX + steerOut * 58 * dt, -maxRoadOffset, maxRoadOffset);
        break;
      }
    }
  }

  const effectiveTrafficSpeedKmh =
    car.isStreetRacer && car.kind !== 'police'
      ? car.speedKmh * getRivalHpSpeedMultiplier(car.hp, car.maxHp) * streetRacerSpeedMult
      : car.speedKmh;
  const relSpeedPx = computeTrafficRelSpeedPx(playerSpeedKmh, effectiveTrafficSpeedKmh);
  car.y += relSpeedPx * dt;

  // Adapt blue car lane-change pace to player's relative closing speed so HI (>400 km/h) completes reliably
  const hiPaceFactor = clamp(1 + Math.max(0, relSpeedPx - 140) / 220, 1, 1.4);
  const baseBlueSignal = mods?.blueSignalDuration ?? BLUE_CAR_SIGNAL_DURATION_SEC;
  const baseBlueSpeed = mods?.blueLaneSpeed ?? LANE_WIDTH / BLUE_CAR_LANE_GLIDE_DURATION_SEC;

  // Blue sports cars: trigger immediately upon entering upper third of screen (y <= 165)
  // Blink amber for 0.45s then glide across lane in 0.55s; NEVER abort once blinking started
  if (
    !roadblockAheadActive &&
    car.kind === 'blue' &&
    !car.pinballLaunched &&
    !car.hasChangedLane &&
    !car.changingLane &&
    !(car.spinTimer && car.spinTimer > 0)
  ) {
    const dy = playerY - car.y;
    const inUpperThird = car.y >= -10 && car.y <= BLUE_CAR_UPPER_THIRD_Y;
    if (car.signalDir === 0 && (inUpperThird || (dy > 145 && car.y >= -10))) {
      const playerLane = xToLane(playerX, roadCenterAtCar);
      if (playerLane !== car.lane) {
        const dir: -1 | 1 = playerLane > car.lane ? 1 : -1;
        const candidateLane = clamp(car.lane + dir, 0, LANE_COUNT - 1);
        const candidateOffset = laneToRoadOffset(candidateLane);
        const targetBlocked =
          Math.abs(candidateOffset) > maxRoadOffset ||
          (nearbyTraffic?.some(
            (o) =>
              o.id !== car.id &&
              !o.wrecked &&
              Math.abs(o.y - car.y) <= 90 &&
              (o.lane === candidateLane ||
                o.targetLane === candidateLane ||
                Math.abs(o.roadOffsetX - candidateOffset) < 34)
          ) ??
            false);

        if (candidateLane !== car.lane && !targetBlocked) {
          car.targetLane = candidateLane;
          car.signalDir = dir;
          car.signalTimer = baseBlueSignal;
          car.laneChangeDuration = BLUE_CAR_LANE_GLIDE_DURATION_SEC;
        }
      }
    } else if (car.signalDir !== 0 && car.signalTimer > 0) {
      car.signalTimer -= dt * hiPaceFactor;
      if (car.signalTimer <= 0) {
        car.signalTimer = 0;
        car.changingLane = true;
      }
    }
  }

  if (car.changingLane && !(car.spinTimer && car.spinTimer > 0)) {
    const targetOffset = clamp(laneToRoadOffset(car.targetLane), -maxRoadOffset, maxRoadOffset);
    const dx = targetOffset - car.roadOffsetX;
    const laneChangeSpeed = roadblockAheadActive
      ? Math.max(92, baseBlueSpeed * hiPaceFactor)
      : car.kind === 'truck'
        ? LANE_WIDTH / (car.laneChangeDuration ?? TRUCK_LANE_GLIDE_DURATION_SEC)
        : (car.laneChangeDuration ? LANE_WIDTH / car.laneChangeDuration : baseBlueSpeed) * hiPaceFactor;
    const step = laneChangeSpeed * dt;

    // Yield only if directly overlapping side-by-side with another NPC; otherwise never abort maneuver
    const directNpcCollision =
      nearbyTraffic?.some(
        (o) =>
          o.id !== car.id &&
          !o.wrecked &&
          Math.abs(o.y - car.y) < (o.height + car.height) * 0.5 + 2 &&
          Math.abs(o.roadOffsetX - (car.roadOffsetX + Math.sign(dx) * Math.min(Math.abs(dx), step))) <
            (o.width + car.width) * 0.5 + 1
      ) ?? false;

    if (!directNpcCollision) {
      if (Math.abs(dx) <= step) {
        car.roadOffsetX = targetOffset;
        car.lane = car.targetLane;
        car.changingLane = false;
        car.hasChangedLane = true;
        car.signalDir = 0;
      } else {
        car.roadOffsetX += Math.sign(dx) * step;
      }
    }
  }

  // Enforce hard stop standoff behind any blocking roadblock cruiser so civilian traffic never penetrates it
  if (
    closestRoadblockBlocker &&
    Math.abs(closestRoadblockBlocker.roadOffsetX - car.roadOffsetX) <
      (car.width + closestRoadblockBlocker.width) * 0.5 + 5
  ) {
    const minSafeDy = (car.height + closestRoadblockBlocker.height) * 0.5 + 12;
    if (car.y - closestRoadblockBlocker.y < minSafeDy && car.y >= closestRoadblockBlocker.y - 16) {
      car.y = closestRoadblockBlocker.y + minSafeDy;
      car.speedKmh = 0;
      car.isBraking = true;
    }
  }

  // Civilian blue lane-contest behavior (street racers do NOT squeeze-ram the player)
  if (
    !roadblockAheadActive &&
    car.kind === 'blue' &&
    !car.isStreetRacer &&
    !car.changingLane &&
    !car.pinballLaunched &&
    !(car.spinTimer && car.spinTimer > 0)
  ) {
    const dyToPlayer = playerY - car.y;
    const playerOffset = playerX - roadCenterAtCar;
    const dxToPlayer = playerOffset - car.roadOffsetX;
    if (dyToPlayer >= -28 && dyToPlayer <= 155 && Math.abs(dxToPlayer) > 12 && Math.abs(dxToPlayer) < 92) {
      const squeezeDir = Math.sign(dxToPlayer);
      const squeezeSpeed = dyToPlayer <= 55 ? 28 : 22; // door-to-door squeeze or line closing
      const candidateOff = car.roadOffsetX + squeezeDir * squeezeSpeed * dt;
      const npcBlocked =
        nearbyTraffic?.some(
          (o) =>
            o.id !== car.id &&
            !o.wrecked &&
            Math.abs(o.y - car.y) < (o.height + car.height) * 0.55 &&
            Math.abs(o.roadOffsetX - candidateOff) < (o.width + car.width) * 0.52
        ) ?? false;
      if (!npcBlocked) {
        car.roadOffsetX = clamp(candidateOff, -maxRoadOffset, maxRoadOffset);
      }
    }
  }

  // Stage 3 Critical Damage (<45% HP): slight steering wobble/instability on critically damaged opponents
  if (
    (car.kind === 'police' || car.isStreetRacer || car.kind === 'blue') &&
    car.hp !== undefined &&
    car.maxHp &&
    car.hp > 0 &&
    car.hp / car.maxHp < 0.45 &&
    !(car.spinTimer && car.spinTimer > 0)
  ) {
    const wobble = Math.sin(car.flashPhase * 2.4 + car.id * 1.7) * 20 * dt;
    car.roadOffsetX = clamp(car.roadOffsetX + wobble, -maxRoadOffset, maxRoadOffset);
  }

  // Rule 2 (street racers only; civilians and police unchanged): >= 1 car width from guardrail & <40px inward steering
  if (
    car.isStreetRacer &&
    car.kind !== 'police' &&
    !(car.spinTimer && car.spinTimer > 0) &&
    (car.shovedByPlayerTimer ?? 0) <= 0
  ) {
    const racerSafeMax = getRacerSafeHalfOffset(roadHalfWidth, car.width);
    const distToWall = roadHalfWidth - car.width * 0.5 - Math.abs(car.roadOffsetX);
    if (distToWall < RACER_GUARDRAIL_AVOID_PX) {
      const wallSign = car.roadOffsetX >= 0 ? 1 : -1;
      const inwardLimit = Math.max(
        0,
        Math.min(racerSafeMax, roadHalfWidth - car.width * 0.5 - RACER_GUARDRAIL_AVOID_PX)
      );
      const targetOff = wallSign * inwardLimit;
      const stepInward = (95 + (RACER_GUARDRAIL_AVOID_PX - distToWall) * 2.5) * dt;
      const dxInward = targetOff - car.roadOffsetX;
      if (Math.abs(dxInward) <= stepInward) {
        car.roadOffsetX = targetOff;
      } else {
        car.roadOffsetX += Math.sign(dxInward) * stepInward;
      }
      if ((car.lateralVx ?? 0) * wallSign > 0) {
        car.lateralVx = -wallSign * 65;
      }
      if (car.changingLane && Math.abs(laneToRoadOffset(car.targetLane)) > racerSafeMax) {
        car.changingLane = false;
        car.signalDir = 0;
        car.targetLane = xToLane(roadCenterAtCar + car.roadOffsetX, roadCenterAtCar);
      }
    }
    if (Math.abs(car.lateralVx ?? 0) <= 110) {
      car.roadOffsetX = clamp(car.roadOffsetX, -racerSafeMax, racerSafeMax);
    }
  } else if (!(car.spinTimer && car.spinTimer > 0) && Math.abs(car.lateralVx ?? 0) <= 110) {
    // Strictly clamp every vehicle inside the inner curb bounds (never drives on grass)
    car.roadOffsetX = clamp(car.roadOffsetX, -maxRoadOffset, maxRoadOffset);
  }
  car.x = roadCenterAtCar + car.roadOffsetX;
}

export interface TrafficInteractionEvent {
  impacts: Array<{ x: number; y: number; heavy: boolean }>;
  playerPileupCount: number;
  guardrailWrecks: Array<{ x: number; y: number; byPlayer?: boolean }>;
  neutralizedPolice: Array<{ x: number; y: number }>;
  tossedCones: Array<{ x: number; y: number }>;
  oilSkids: Array<{ x: number; y: number }>;
  detonatedTankerIds?: number[];
}

/**
 * Resolves real physical collisions between ALL traffic vehicles (preventing ghost overlaps),
 * NPC-vs-guardrail wrecks while skidding, NPC-vs-cone tossing, and NPC-vs-oil slick skidding.
 */
export function resolveTrafficInteractions(
  traffic: TrafficCar[],
  hazards: RoadHazard[],
  roadCenterAtPlayer: number,
  roadHalfWidth: number,
  dt = 0.016,
  options?: { playerNosActive?: boolean }
): TrafficInteractionEvent {
  const result: TrafficInteractionEvent = {
    impacts: [],
    playerPileupCount: 0,
    guardrailWrecks: [],
    neutralizedPolice: [],
    tossedCones: [],
    oilSkids: [],
    detonatedTankerIds: [],
  };

  // 1. Gentle side-by-side lateral repulsion & strict zero-overlap collision resolution
  for (let i = 0; i < traffic.length; i++) {
    const a = traffic[i];
    if (a.wrecked) continue;

    for (let j = i + 1; j < traffic.length; j++) {
      const b = traffic[j];
      if (b.wrecked) continue;

      const aPlayerDriven = Boolean(a.pinballLaunched || (a.shovedByPlayerTimer && a.shovedByPlayerTimer > 0));
      const bPlayerDriven = Boolean(b.pinballLaunched || (b.shovedByPlayerTimer && b.shovedByPlayerTimer > 0));
      if ((a.isRoadblockCruiser || b.isRoadblockCruiser) && !aPlayerDriven && !bPlayerDriven) {
        if (a.isRoadblockCruiser && !b.isRoadblockCruiser && b.kind !== 'police') {
          const minDxRb = (a.width + b.width) * 0.5 + 4;
          const minDyRb = (a.height + b.height) * 0.5 + 10;
          if (Math.abs(a.roadOffsetX - b.roadOffsetX) < minDxRb && Math.abs(b.y - a.y) < minDyRb) {
            b.y = Math.max(b.y, a.y + minDyRb);
            b.speedKmh = 0;
            b.isBraking = true;
          }
        } else if (b.isRoadblockCruiser && !a.isRoadblockCruiser && a.kind !== 'police') {
          const minDxRb = (a.width + b.width) * 0.5 + 4;
          const minDyRb = (a.height + b.height) * 0.5 + 10;
          if (Math.abs(a.roadOffsetX - b.roadOffsetX) < minDxRb && Math.abs(a.y - b.y) < minDyRb) {
            a.y = Math.max(a.y, b.y + minDyRb);
            a.speedKmh = 0;
            a.isBraking = true;
          }
        }
        continue;
      }

      const minDx = (a.width + b.width) * 0.5 + 2;
      const minDy = (a.height + b.height) * 0.5 + 1;
      const dx = a.roadOffsetX - b.roadOffsetX;
      const dy = a.y - b.y;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);
      const overlapX = minDx - absDx;
      const overlapY = minDy - absDy;

      const maxA = Math.max(24, roadHalfWidth - a.width * 0.5 - 2);
      const maxB = Math.max(24, roadHalfWidth - b.width * 0.5 - 2);

      // Gentle lateral repulsion cushion when side-by-side within 8px visual air gap
      if (absDy < minDy + 4 && absDx < minDx + 8 && overlapX <= 0) {
        const sepDir: -1 | 1 = dx !== 0 ? (dx > 0 ? 1 : -1) : a.id >= b.id ? 1 : -1;
        const proximity = minDx + 8 - absDx;
        const push = Math.min(proximity, (38 + proximity * 16) * dt);
        const aHeavy = a.kind === 'truck';
        const bHeavy = b.kind === 'truck';
        if (aHeavy && !bHeavy) {
          b.roadOffsetX -= sepDir * push * 0.85;
          a.roadOffsetX += sepDir * push * 0.15;
        } else if (bHeavy && !aHeavy) {
          a.roadOffsetX += sepDir * push * 0.85;
          b.roadOffsetX -= sepDir * push * 0.15;
        } else {
          a.roadOffsetX += sepDir * push * 0.5;
          b.roadOffsetX -= sepDir * push * 0.5;
        }
        a.roadOffsetX = clamp(a.roadOffsetX, -maxA, maxA);
        b.roadOffsetX = clamp(b.roadOffsetX, -maxB, maxB);
        a.x = roadCenterAtPlayer + a.roadOffsetX;
        b.x = roadCenterAtPlayer + b.roadOffsetX;
        continue;
      }

      if (overlapX <= 0 || overlapY <= 0) continue;

      const midX = (a.x + b.x) * 0.5;
      const midY = (a.y + b.y) * 0.5;
      const aHeavy = a.kind === 'truck';
      const bHeavy = b.kind === 'truck';

      // Award ENGAVETAMENTO! +500 if player shoved/pinball-launched either vehicle into this collision
      const aShoved = Boolean(a.shovedByPlayerTimer && a.shovedByPlayerTimer > 0);
      const bShoved = Boolean(b.shovedByPlayerTimer && b.shovedByPlayerTimer > 0);
      const triggeredByPlayer = aShoved || bShoved;
      const aPinball = Boolean(a.pinballLaunched);
      const bPinball = Boolean(b.pinballLaunched);
      if (triggeredByPlayer) {
        result.playerPileupCount++;
        a.shovedByPlayerTimer = 0;
        b.shovedByPlayerTimer = 0;
        if (a.isRoadblockCruiser) a.isRoadblockCruiser = false;
        if (b.isRoadblockCruiser) b.isRoadblockCruiser = false;
      }

      // Tactical Fuel Tanker detonation when hit by a pursuing police cruiser or a player-shoved/launched car
      if (a.isTanker || b.isTanker) {
        const tanker = a.isTanker ? a : b;
        const other = a.isTanker ? b : a;
        const violentImpact =
          other.kind === 'police' ||
          triggeredByPlayer ||
          aPinball ||
          bPinball ||
          (other.spinTimer ?? 0) > 0 ||
          Math.abs(a.speedKmh - b.speedKmh) >= 42;
        if (violentImpact && result.detonatedTankerIds && !result.detonatedTankerIds.includes(tanker.id)) {
          result.detonatedTankerIds.push(tanker.id);
        }
      }

      if ((a.kind === 'police' || a.isStreetRacer) && aShoved) {
        const maxHp = a.maxHp ?? (a.kind === 'police' ? getPoliceMaxHp(a.policeTier) : 110);
        const curHp = a.hp ?? maxHp;
        const isCalibrated = Boolean(a.durabilityCalibrated || a.isStreetRacer || maxHp >= 80);
        const violentNitroSlam = Boolean(options?.playerNosActive) || Math.abs(a.lateralVx ?? 0) >= 245;
        let slamDmg: number;
        if (a.isStreetRacer && a.kind !== 'police') {
          // Rule 1: Nenhum piloto morre com uma única batida
          const pct = violentNitroSlam ? 0.35 : bHeavy ? 0.3 : 0.24;
          slamDmg = Math.max(1, Math.round(maxHp * pct));
          if (curHp >= maxHp && slamDmg >= curHp) {
            slamDmg = Math.max(0, curHp - 1);
          }
        } else if (!isCalibrated) {
          slamDmg = bHeavy ? POLICE_TRUCK_SLAM_DAMAGE : POLICE_TRAFFIC_SLAM_DAMAGE;
        } else if (violentNitroSlam) {
          slamDmg = curHp;
        } else {
          const pct = bHeavy
            ? curHp < maxHp * COMBAT_NITRO_FINISHER_HP_RATIO
              ? 1.0
              : 0.65
            : curHp < maxHp * COMBAT_NITRO_FINISHER_HP_RATIO
              ? 0.6
              : 0.48;
          slamDmg = Math.max(1, Math.round(maxHp * pct));
        }
        const minFirstHitFloor =
          a.isStreetRacer && a.kind !== 'police'
            ? curHp >= maxHp * 0.9
              ? Math.max(1, Math.round(maxHp * 0.25))
              : 0
            : isCalibrated && !violentNitroSlam && curHp >= maxHp * 0.9
              ? Math.max(16, Math.round(maxHp * 0.16))
              : 0;
        const nextHp = Math.max(minFirstHitFloor, curHp - slamDmg);
        a.hp = nextHp;
        a.hitFlashTimer = 0.25;
        a.hitCooldown = Math.max(a.hitCooldown ?? 0, COMBAT_HIT_COOLDOWN_SEC);
        if (nextHp <= 0) {
          a.wrecked = true;
          a.crashTimer = 0.85;
          if (a.kind === 'police') {
            result.neutralizedPolice.push({ x: a.x, y: a.y });
          } else {
            result.guardrailWrecks.push({ x: a.x, y: a.y, byPlayer: true });
          }
        }
      }
      if ((b.kind === 'police' || b.isStreetRacer) && bShoved) {
        const maxHp = b.maxHp ?? (b.kind === 'police' ? getPoliceMaxHp(b.policeTier) : 110);
        const curHp = b.hp ?? maxHp;
        const isCalibrated = Boolean(b.durabilityCalibrated || b.isStreetRacer || maxHp >= 80);
        const violentNitroSlam = Boolean(options?.playerNosActive) || Math.abs(b.lateralVx ?? 0) >= 245;
        let slamDmg: number;
        if (b.isStreetRacer && b.kind !== 'police') {
          // Rule 1: Nenhum piloto morre com uma única batida
          const pct = violentNitroSlam ? 0.35 : aHeavy ? 0.3 : 0.24;
          slamDmg = Math.max(1, Math.round(maxHp * pct));
          if (curHp >= maxHp && slamDmg >= curHp) {
            slamDmg = Math.max(0, curHp - 1);
          }
        } else if (!isCalibrated) {
          slamDmg = aHeavy ? POLICE_TRUCK_SLAM_DAMAGE : POLICE_TRAFFIC_SLAM_DAMAGE;
        } else if (violentNitroSlam) {
          slamDmg = curHp;
        } else {
          const pct = aHeavy
            ? curHp < maxHp * COMBAT_NITRO_FINISHER_HP_RATIO
              ? 1.0
              : 0.65
            : curHp < maxHp * COMBAT_NITRO_FINISHER_HP_RATIO
              ? 0.6
              : 0.48;
          slamDmg = Math.max(1, Math.round(maxHp * pct));
        }
        const minFirstHitFloor =
          b.isStreetRacer && b.kind !== 'police'
            ? curHp >= maxHp * 0.9
              ? Math.max(1, Math.round(maxHp * 0.25))
              : 0
            : isCalibrated && !violentNitroSlam && curHp >= maxHp * 0.9
              ? Math.max(16, Math.round(maxHp * 0.16))
              : 0;
        const nextHp = Math.max(minFirstHitFloor, curHp - slamDmg);
        b.hp = nextHp;
        b.hitFlashTimer = 0.25;
        b.hitCooldown = Math.max(b.hitCooldown ?? 0, COMBAT_HIT_COOLDOWN_SEC);
        if (nextHp <= 0) {
          b.wrecked = true;
          b.crashTimer = 0.85;
          if (b.kind === 'police') {
            result.neutralizedPolice.push({ x: b.x, y: b.y });
          } else {
            result.guardrailWrecks.push({ x: b.x, y: b.y, byPlayer: true });
          }
        }
      }

      if (overlapX < overlapY) {
        // Lateral cut-off / side-slam collision (with pinball chain momentum propagation)
        const sepDir: -1 | 1 = dx !== 0 ? (dx > 0 ? 1 : -1) : a.id >= b.id ? 1 : -1;
        const policeVsTraffic =
          (a.kind === 'police' && b.kind !== 'police') ||
          (b.kind === 'police' && a.kind !== 'police');
        if (aHeavy && !bHeavy) {
          b.roadOffsetX -= sepDir * (overlapX + 2);
          if (
            (bPinball || bShoved) &&
            (b.kind !== 'police' || !b.durabilityCalibrated || (b.hp ?? 0) <= 0) &&
            (!b.isStreetRacer || (b.hp ?? 0) <= 0)
          ) {
            b.wrecked = true;
            b.crashTimer = 0.85;
            b.lateralVx = -sepDir * 120;
            if (b.kind === 'police') {
              result.neutralizedPolice.push({ x: b.x, y: b.y });
            } else {
              result.guardrailWrecks.push({ x: b.x, y: b.y, byPlayer: true });
            }
          } else {
            b.lateralVx = -sepDir * 195;
            b.spinTimer = 0.78;
            b.spinDir = (-sepDir) as SkidDirection;
            b.changingLane = false;
            b.signalDir = 0;
            b.speedKmh = Math.max(62, b.speedKmh * 0.72);
          }
        } else if (bHeavy && !aHeavy) {
          a.roadOffsetX += sepDir * (overlapX + 2);
          if (
            (aPinball || aShoved) &&
            (a.kind !== 'police' || !a.durabilityCalibrated || (a.hp ?? 0) <= 0) &&
            (!a.isStreetRacer || (a.hp ?? 0) <= 0)
          ) {
            a.wrecked = true;
            a.crashTimer = 0.85;
            a.lateralVx = sepDir * 120;
            if (a.kind === 'police') {
              result.neutralizedPolice.push({ x: a.x, y: a.y });
            } else {
              result.guardrailWrecks.push({ x: a.x, y: a.y, byPlayer: true });
            }
          } else {
            a.lateralVx = sepDir * 195;
            a.spinTimer = 0.78;
            a.spinDir = sepDir;
            a.changingLane = false;
            a.signalDir = 0;
            a.speedKmh = Math.max(62, a.speedKmh * 0.72);
          }
        } else if (policeVsTraffic && !triggeredByPlayer) {
          // Police cruisers actively separate from civilian cars unless shoved into a takedown pileup
          a.roadOffsetX += sepDir * (overlapX * 0.6 + 2);
          b.roadOffsetX -= sepDir * (overlapX * 0.6 + 2);
          a.lateralVx = sepDir * 75;
          b.lateralVx = -sepDir * 75;
          a.speedKmh = Math.max(70, a.speedKmh * 0.9);
          b.speedKmh = Math.max(70, b.speedKmh * 0.9);
        } else {
          a.roadOffsetX += sepDir * (overlapX * 0.55 + 1.5);
          b.roadOffsetX -= sepDir * (overlapX * 0.55 + 1.5);
          const chainActive = aPinball || bPinball || triggeredByPlayer;
          a.lateralVx = sepDir * (chainActive ? 195 : 145);
          b.lateralVx = -sepDir * (chainActive ? 195 : 145);
          a.spinTimer = chainActive ? 0.95 : 0.62;
          b.spinTimer = chainActive ? 0.95 : 0.62;
          a.spinDir = sepDir;
          b.spinDir = (-sepDir) as SkidDirection;
          a.changingLane = false;
          b.changingLane = false;
          a.signalDir = 0;
          b.signalDir = 0;
          if (chainActive) {
            const chainPlayerOwned =
              (a.playerPinballTimer ?? 0) > 0 ||
              (b.playerPinballTimer ?? 0) > 0 ||
              triggeredByPlayer;
            // Transfer pinball forward spin momentum to civilian victim for chain pileups
            if (aPinball && !bPinball && (b.kind === 'yellow' || b.kind === 'blue')) {
              b.pinballLaunched = true;
              b.spinAngle = b.spinAngle ?? 0;
              b.speedKmh = clamp(Math.max(b.speedKmh + 145, a.speedKmh * 0.92, 310), 280, 520);
              b.shovedByPlayerTimer = chainPlayerOwned ? 1.4 : 0;
              b.playerPinballTimer = chainPlayerOwned ? 1.6 : 0;
              b.hitFlashTimer = 0.22;
            } else if (bPinball && !aPinball && (a.kind === 'yellow' || a.kind === 'blue')) {
              a.pinballLaunched = true;
              a.spinAngle = a.spinAngle ?? 0;
              a.speedKmh = clamp(Math.max(a.speedKmh + 145, b.speedKmh * 0.92, 310), 280, 520);
              a.shovedByPlayerTimer = chainPlayerOwned ? 1.4 : 0;
              a.playerPinballTimer = chainPlayerOwned ? 1.6 : 0;
              a.hitFlashTimer = 0.22;
            }
          } else {
            a.speedKmh = Math.max(68, a.speedKmh * 0.8);
            b.speedKmh = Math.max(68, b.speedKmh * 0.8);
          }
        }
        result.impacts.push({ x: midX, y: midY, heavy: aHeavy || bHeavy || triggeredByPlayer });
      } else {
        // Rear-end collision (higher y on screen = rear car)
        const rear = a.y >= b.y ? a : b;
        const front = rear === a ? b : a;
        const closingDelta = Math.abs(rear.speedKmh - front.speedKmh);

        rear.y = front.y + minDy + 2;
        rear.isBraking = true;

        if (front.kind === 'truck' && (closingDelta > 42 || (rear.spinTimer && rear.spinTimer > 0) || triggeredByPlayer)) {
          if (rear.isStreetRacer && rear.kind !== 'police') {
            // Rule 1: Street racers never die in a single hit from rear-ending a truck
            const rMaxHp = rear.maxHp ?? 110;
            const rCurHp = rear.hp ?? rMaxHp;
            let truckDmg = Math.max(1, Math.round(rMaxHp * 0.25));
            if (rCurHp >= rMaxHp && truckDmg >= rCurHp) {
              truckDmg = Math.max(0, rCurHp - 1);
            }
            rear.hp = Math.max(0, rCurHp - truckDmg);
            rear.hitFlashTimer = 0.24;
            rear.speedKmh = Math.max(65, front.speedKmh * 0.88);
            rear.lateralVx = (rear.roadOffsetX >= front.roadOffsetX ? 1 : -1) * 95;
            if (rear.hp <= 0) {
              rear.wrecked = true;
              rear.crashTimer = 0.85;
            }
          } else {
            rear.wrecked = true;
            rear.crashTimer = 0.85;
            rear.lateralVx = (rear.roadOffsetX >= front.roadOffsetX ? 1 : -1) * 90;
          }
          result.impacts.push({ x: rear.x, y: rear.y - 8, heavy: true });
        } else if (rear.pinballLaunched || triggeredByPlayer) {
          // High-speed pinball rear ram launches the front civilian car spinning forward & sideways!
          const wobble: -1 | 1 = rear.roadOffsetX >= front.roadOffsetX ? -1 : 1;
          const launchSpd = clamp(Math.max(front.speedKmh + 165, rear.speedKmh * 0.95, 320), 290, 540);
          rear.speedKmh = Math.max(85, rear.speedKmh * 0.72);
          rear.lateralVx = -wobble * 135;
          if (front.kind === 'yellow' || front.kind === 'blue') {
            const chainPlayerOwned =
              (rear.playerPinballTimer ?? 0) > 0 || (rear.shovedByPlayerTimer ?? 0) > 0 || triggeredByPlayer;
            front.pinballLaunched = true;
            front.spinAngle = front.spinAngle ?? 0;
            front.speedKmh = launchSpd;
            front.lateralVx = wobble * 195;
            front.spinTimer = 1.05;
            front.spinDir = wobble;
            front.shovedByPlayerTimer = chainPlayerOwned ? 1.5 : 0;
            front.playerPinballTimer = chainPlayerOwned ? 1.6 : 0;
            front.hitFlashTimer = 0.22;
            front.changingLane = false;
            front.signalDir = 0;
          } else {
            front.speedKmh = Math.min(320, front.speedKmh + 40);
            front.lateralVx = wobble * 145;
            front.spinTimer = 0.65;
            front.spinDir = wobble;
          }
          result.impacts.push({ x: midX, y: midY, heavy: true });
        } else {
          rear.speedKmh = Math.max(52, front.speedKmh - 26);
          front.speedKmh = Math.min(260, front.speedKmh + 16);
          const wobble: -1 | 1 = rear.roadOffsetX >= front.roadOffsetX ? 1 : -1;
          rear.lateralVx = wobble * 105;
          rear.spinTimer = 0.48;
          rear.spinDir = wobble;
          front.lateralVx = -wobble * 65;
          result.impacts.push({ x: midX, y: midY, heavy: closingDelta > 40 });
        }
      }

      a.roadOffsetX = clamp(a.roadOffsetX, -maxA, maxA);
      b.roadOffsetX = clamp(b.roadOffsetX, -maxB, maxB);

      // Edge-safe final separation guarantee if one vehicle hit a guardrail
      const finalDx = a.roadOffsetX - b.roadOffsetX;
      if (Math.abs(a.y - b.y) < minDy && Math.abs(finalDx) < minDx) {
        const sepDir: -1 | 1 = finalDx !== 0 ? (finalDx > 0 ? 1 : -1) : a.id >= b.id ? 1 : -1;
        const deficit = minDx - Math.abs(finalDx);
        if (Math.abs(a.roadOffsetX) >= maxA - 1) {
          b.roadOffsetX = clamp(b.roadOffsetX - sepDir * deficit, -maxB, maxB);
        } else if (Math.abs(b.roadOffsetX) >= maxB - 1) {
          a.roadOffsetX = clamp(a.roadOffsetX + sepDir * deficit, -maxA, maxA);
        }
        // If still overlapping horizontally due to tight lane squeeze, separate cleanly on Y too
        if (Math.abs(a.roadOffsetX - b.roadOffsetX) < minDx && Math.abs(a.y - b.y) < minDy) {
          const rear = a.y >= b.y ? a : b;
          const front = rear === a ? b : a;
          rear.y = front.y + minDy + 1;
        }
      }

      a.x = roadCenterAtPlayer + a.roadOffsetX;
      b.x = roadCenterAtPlayer + b.roadOffsetX;
    }
  }

  // 2. Traffic vs Guardrails while skidding/pushed (strictly inside curb boundaries)
  for (let i = 0; i < traffic.length; i++) {
    const car = traffic[i];
    if (car.wrecked) continue;
    const maxOff = Math.max(24, roadHalfWidth - car.width * 0.5 - 2);
    if (Math.abs(car.roadOffsetX) > maxOff) {
      const hitSign = Math.sign(car.roadOffsetX);
      car.roadOffsetX = hitSign * maxOff;
      car.x = roadCenterAtPlayer + car.roadOffsetX;
      const latSpeed = Math.abs(car.lateralVx ?? 0);
      if ((car.spinTimer && car.spinTimer > 0 && latSpeed > 110) || latSpeed > 145) {
        const byPlayer = Boolean(car.pinballLaunched || (car.shovedByPlayerTimer ?? 0) > 0);
        if (car.isStreetRacer && car.kind !== 'police') {
          // Rule 1: Street racers take <=15% maxHp wall-slam damage with 1.5s protection and never die in 1 hit
          const wallCd = physicsWallSlamCooldownMap.get(car) ?? 0;
          if (wallCd <= 0) {
            const maxHp = car.maxHp ?? 110;
            const curHp = car.hp ?? maxHp;
            let wallDmg = Math.max(1, Math.round(maxHp * RACER_WALL_SLAM_MAX_HP_RATIO));
            if (curHp >= maxHp && wallDmg >= curHp) {
              wallDmg = Math.max(0, curHp - 1);
            }
            const nextHp = Math.max(0, curHp - wallDmg);
            car.hp = nextHp;
            car.hitFlashTimer = 0.26;
            car.shovedByPlayerTimer = 0;
            car.hitCooldown = Math.max(car.hitCooldown ?? 0, COMBAT_HIT_COOLDOWN_SEC);
            physicsWallSlamCooldownMap.set(car, RACER_WALL_SLAM_COOLDOWN_SEC);
            if (nextHp <= 0) {
              car.wrecked = true;
              car.crashTimer = 0.85;
              car.lateralVx = -hitSign * 55;
              result.guardrailWrecks.push({ x: car.x, y: car.y, byPlayer });
            } else {
              car.lateralVx = -hitSign * 95;
              car.spinTimer = 0.25;
              car.spinDir = (-hitSign) as SkidDirection;
              result.impacts.push({ x: car.x + hitSign * 8, y: car.y, heavy: true });
            }
          } else {
            car.lateralVx = -hitSign * 90;
            car.spinTimer = Math.min(car.spinTimer ?? 0, 0.2);
            car.spinDir = 0;
          }
        } else if (car.kind === 'police' && (car.shovedByPlayerTimer ?? 0) > 0) {
          const maxHp = car.maxHp ?? getPoliceMaxHp(car.policeTier);
          const curHp = car.hp ?? maxHp;
          const isCalibrated = Boolean(car.durabilityCalibrated || maxHp >= 80);
          const violentNitroSlam = Boolean(options?.playerNosActive) || Math.abs(car.lateralVx ?? 0) >= 245;
          let slamDmg: number;
          if (!isCalibrated) {
            slamDmg = POLICE_WALL_SLAM_DAMAGE;
          } else if (violentNitroSlam) {
            slamDmg = curHp;
          } else {
            const pct = curHp < maxHp * COMBAT_NITRO_FINISHER_HP_RATIO ? 0.65 : 0.48;
            slamDmg = Math.max(1, Math.round(maxHp * pct));
          }
          const minFirstHitFloor =
            isCalibrated && !violentNitroSlam && curHp >= maxHp * 0.9 ? Math.max(16, Math.round(maxHp * 0.16)) : 0;
          const nextHp = Math.max(minFirstHitFloor, curHp - slamDmg);
          car.hp = nextHp;
          car.hitFlashTimer = 0.26;
          car.shovedByPlayerTimer = 0;
          car.hitCooldown = Math.max(car.hitCooldown ?? 0, COMBAT_HIT_COOLDOWN_SEC);
          if (nextHp <= 0) {
            car.wrecked = true;
            car.crashTimer = 0.85;
            car.lateralVx = -hitSign * 55;
            result.neutralizedPolice.push({ x: car.x, y: car.y });
          } else {
            // Opponent survives wall slam with heavy damage and rebounds with sparks
            car.lateralVx = -hitSign * 95;
            car.spinTimer = 0.32;
            car.spinDir = (-hitSign) as SkidDirection;
            result.impacts.push({ x: car.x + hitSign * 8, y: car.y, heavy: true });
          }
        } else {
          car.wrecked = true;
          car.crashTimer = 0.85;
          car.lateralVx = -hitSign * 55;
          result.guardrailWrecks.push({ x: car.x, y: car.y, byPlayer });
        }
      } else {
        car.lateralVx = -hitSign * 80;
        car.spinDir = 0;
      }
    }
  }

  // 3. Traffic vs Cones: toss cones sideways instead of ghosting through them
  for (let hIdx = 0; hIdx < hazards.length; hIdx++) {
    const h = hazards[hIdx];
    if (h.kind !== 'cone' || h.active === false || h.triggered || h.tossed) continue;
    for (let cIdx = 0; cIdx < traffic.length; cIdx++) {
      const car = traffic[cIdx];
      if (
        Math.abs(car.roadOffsetX - h.roadOffsetX) < car.width * 0.5 + (h.width * CONE_HITBOX_SCALE) * 0.5 &&
        Math.abs(car.y - h.y) < car.height * 0.5 + (h.height * CONE_HITBOX_SCALE) * 0.5
      ) {
        const side: -1 | 1 = h.roadOffsetX >= car.roadOffsetX ? 1 : -1;
        h.active = false;
        h.tossed = true;
        h.triggered = true; // Tossed flying cone won't trigger phantom collision on player
        h.vx = side * (145 + Math.random() * 65);
        h.vy = -85;
        h.spinAngle = 0;
        result.tossedCones.push({ x: h.x, y: h.y });
        break;
      }
    }
  }

  // 4. Traffic & Police vs Oil Slicks: trigger visible lateral skid when rolling over oil
  for (let hIdx = 0; hIdx < hazards.length; hIdx++) {
    const h = hazards[hIdx];
    if (h.kind !== 'oil' || h.active === false || h.triggered) continue;
    for (let cIdx = 0; cIdx < traffic.length; cIdx++) {
      const car = traffic[cIdx];
      if (car.wrecked || car.kind === 'truck' || (car.spinTimer && car.spinTimer > 0)) continue;
      if (
        Math.abs(car.roadOffsetX - h.roadOffsetX) < car.width * 0.5 + h.width * 0.5 - 3 &&
        Math.abs(car.y - h.y) < car.height * 0.5 + h.height * 0.5 - 2
      ) {
        const skidDir: SkidDirection = car.roadOffsetX >= h.roadOffsetX ? 1 : -1;
        car.spinDir = skidDir;
        car.spinTimer = 0.68;
        car.lateralVx = skidDir * 140;
        car.changingLane = false;
        car.signalDir = 0;
        result.oilSkids.push({ x: car.x, y: car.y });
      }
    }
  }

  return result;
}

export function checkNearMiss(
  player: Pick<PlayerState, 'x' | 'y' | 'speedKmh' | 'crashTimer'>,
  car: TrafficCar
): boolean {
  if (car.nearMissed || car.kind === 'fuel_car' || car.wrecked || player.crashTimer > 0 || player.speedKmh < 180) {
    return false;
  }

  const pHalfW = PLAYER_WIDTH / 2;
  const pHalfH = PLAYER_HEIGHT / 2;
  const cHalfW = car.width / 2;
  const cHalfH = car.height / 2;

  const dy = Math.abs(player.y - car.y);
  if (dy > pHalfH + cHalfH - 4) return false;

  const dx = Math.abs(player.x - car.x);
  const touchDist = pHalfW + cHalfW - 4;
  // Close lateral pass ("fina") without hitting hitbox
  if (dx >= touchDist && dx <= touchDist + 17) {
    return true;
  }
  return false;
}

export type CarCollisionOutcome =
  | 'none'
  | 'fuel_pickup'
  | 'side_skid'
  | 'rear_crash'
  | 'pinball_impact';

export function resolveCarCollision(
  player: Pick<PlayerState, 'x' | 'y' | 'invulnTimer' | 'crashTimer'>,
  car: TrafficCar
): { outcome: CarCollisionOutcome; skidDir: SkidDirection; hitZone?: 'side' | 'rear' | 'pit' } {
  if (player.crashTimer > 0 || car.wrecked || (car.hitCooldown ?? 0) > 0) {
    return { outcome: 'none', skidDir: 0 };
  }

  const dx = player.x - car.x;
  const dy = player.y - car.y;
  const cHalfW = car.width * 0.5 - 1;
  const cHalfH = car.height * 0.5 - 2;

  // Friendly fuel cars retain generous pickup bounds
  if (car.kind === 'fuel_car') {
    const fuelOverlapX = PLAYER_WIDTH * 0.5 + cHalfW - Math.abs(dx);
    const fuelOverlapY = PLAYER_HEIGHT * 0.5 - 2 + cHalfH - Math.abs(dy);
    if (fuelOverlapX > 0 && fuelOverlapY > 0) {
      return { outcome: 'fuel_pickup', skidDir: 0 };
    }
    return { outcome: 'none', skidDir: 0 };
  }

  if (player.invulnTimer > 0) {
    return { outcome: 'none', skidDir: 0 };
  }

  // Overall visual body AABB (-3px on player X, -4px on Y) eliminates empty-space phantom collisions.
  const pOuterHalfW = PLAYER_WIDTH * 0.5 - 3;
  const pOuterHalfH = PLAYER_HEIGHT * 0.5 - 4;
  const overlapX = pOuterHalfW + cHalfW - Math.abs(dx);
  const overlapY = pOuterHalfH + cHalfH - Math.abs(dy);

  if (overlapX <= 0 || overlapY <= 0) {
    return { outcome: 'none', skidDir: 0 };
  }

  const pFrontalHalfW = PLAYER_WIDTH * 0.5 - 5;
  const frontalOverlapX = pFrontalHalfW + cHalfW - Math.abs(dx);
  const isSideBySideTouch = Math.abs(dy) < (pOuterHalfH + cHalfH) * 0.58 || dy <= 0;

  // Civilian cars (yellow & blue) NEVER dead-stop at 0 km/h:
  // - Rear 25% lateral corner -> PIT Maneuver (spin-out + dual tire skid marks)
  // - Clean Rear -> Traffic Check (-8% player speed, forward missile launch)
  // - Side rub -> lateral pinball bounce
  if (car.kind === 'yellow' || car.kind === 'blue') {
    const skidDir: SkidDirection = dx >= 0 ? 1 : -1;
    const isRearQuarterCorner =
      dy >= cHalfH * 0.75 &&
      dy <= pOuterHalfH + cHalfH &&
      Math.abs(dx) >= (pOuterHalfW + cHalfW) * 0.45;
    if (isRearQuarterCorner) {
      return {
        outcome: 'pinball_impact',
        skidDir,
        hitZone: 'pit',
      };
    }
    return {
      outcome: 'pinball_impact',
      skidDir,
      hitZone: isSideBySideTouch || frontalOverlapX <= 0 ? 'side' : 'rear',
    };
  }

  // Heavy Trucks: side-by-side / outer-edge touches yield non-fatal side_skid; center rear hit stays rear_crash (heavy jolt)
  if (isSideBySideTouch || frontalOverlapX <= 0) {
    const skidDir: SkidDirection = dx >= 0 ? 1 : -1;
    return { outcome: 'side_skid', skidDir, hitZone: 'side' };
  }

  return { outcome: 'rear_crash', skidDir: 0, hitZone: 'rear' };
}

export interface PinballImpactResult {
  points: number;
  retainedSpeedKmh: number;
  playerBounceDir: -1 | 1;
  playerRecoilVx: number;
  playerRecoilTimer: number;
  carLaunchSpeedKmh: number;
  carLateralVx: number;
  carPushDir: -1 | 1;
  impactX: number;
  impactY: number;
  isPitManeuver: boolean;
  isTrafficCheck: boolean;
}

/**
 * Directional arcade collision on civilian cars (yellow & blue):
 * - Traffic Check (rear hit): player retains 92% speed (-8%), launches civilian car forward at high velocity to trigger chain pileups.
 * - PIT Maneuver (rear 25% corner): player retains 92% speed (-8%), applies angular spin-out torque with dual skid marks (+500 pts).
 * - Lateral graze: player retains 90% speed (-10%) with short bounce.
 */
export function applyPinballCivilianImpact(
  player: Pick<PlayerState, 'x' | 'y' | 'speedKmh' | 'recoilVx' | 'recoilTimer'> &
    Partial<Pick<PlayerState, 'nosActive'>>,
  car: TrafficCar,
  nearbyTraffic: Pick<TrafficCar, 'id' | 'y' | 'roadOffsetX' | 'wrecked' | 'kind'>[],
  roadCenter: number,
  roadHalfWidth: number,
  playerLeftEdge: number,
  playerRightEdge: number,
  options?: { isLateral?: boolean; isPit?: boolean; carId?: CarId; carProfile?: CarPhysicsProfile }
): PinballImpactResult {
  const dx = player.x - car.x;
  const dy = player.y - car.y;
  const isPit = Boolean(options?.isPit);
  const isLateral = Boolean(options?.isLateral) && !isPit;
  const isTrafficCheck = !isPit && !isLateral;
  const carProfile = options?.carProfile ?? (options?.carId ? CAR_SPECS[options.carId]?.physics : undefined);
  const impactWeightMult = carProfile?.impactWeightMult ?? 1;

  let carPushDir: -1 | 1;
  if (Math.abs(dx) >= 2.5) {
    carPushDir = dx > 0 ? -1 : 1;
  } else {
    const chainTarget = nearbyTraffic.find(
      (o) =>
        o.id !== car.id &&
        !o.wrecked &&
        o.kind !== 'fuel_car' &&
        o.y < car.y &&
        o.y >= car.y - 160 &&
        Math.abs(o.roadOffsetX - car.roadOffsetX) >= 22 &&
        Math.abs(o.roadOffsetX - car.roadOffsetX) <= 95
    );
    if (chainTarget) {
      carPushDir = chainTarget.roadOffsetX >= car.roadOffsetX ? 1 : -1;
    } else {
      carPushDir = car.roadOffsetX >= 0 ? -1 : 1;
    }
  }

  const playerBounceDir: -1 | 1 = (-carPushDir) as -1 | 1;
  const prevPlayerSpeed = player.speedKmh;
  const prevCarSpeed = car.speedKmh;
  const speedDelta = Math.max(0, prevPlayerSpeed - prevCarSpeed);

  const baseRetention = carProfile?.trafficCheckSpeedRetention ?? TRAFFIC_CHECK_SPEED_RETENTION;
  const retentionRatio = Math.max(
    1 - TRAFFIC_REAR_CRASH_MAX_SPEED_LOSS_RATIO,
    isLateral ? Math.max(0.9, baseRetention - 0.02) : baseRetention
  );
  const retainedSpeedKmh = clampCivilianRearCrashSpeedKmh(
    prevPlayerSpeed,
    Math.max(45, prevPlayerSpeed * retentionRatio)
  );
  const recoilScale = 1 / Math.max(0.85, impactWeightMult);
  const playerRecoilVx = playerBounceDir * (isPit ? 120 : isTrafficCheck ? 110 : 145) * recoilScale;
  const playerRecoilTimer = isPit || isTrafficCheck ? 0.14 : 0.16;

  const carLaunchSpeedKmh = isPit
    ? clamp(Math.max(prevCarSpeed + 145, prevPlayerSpeed * 0.96, 290) * Math.min(1.2, impactWeightMult), 290, 540)
    : clamp(
        Math.max(prevCarSpeed + (isTrafficCheck ? 225 : 195), prevPlayerSpeed * (isTrafficCheck ? 1.38 : 1.28), 350) *
          Math.min(1.2, impactWeightMult),
        350,
        640
      );
  const carLateralVx =
    carPushDir *
    (isPit
      ? clamp((245 + speedDelta * 0.35) * Math.min(1.25, impactWeightMult), 245, 380)
      : isTrafficCheck
        ? clamp((165 + speedDelta * 0.28) * Math.min(1.25, impactWeightMult), 165, 300)
        : clamp((195 + speedDelta * 0.32) * Math.min(1.25, impactWeightMult), 195, 340));

  const impactX = (player.x + car.x) * 0.5;
  const impactY = (player.y + car.y) * 0.5;

  // Apply to player
  player.speedKmh = retainedSpeedKmh;
  player.recoilVx = playerRecoilVx;
  player.recoilTimer = playerRecoilTimer;
  player.x = clamp(player.x + playerBounceDir * 5, playerLeftEdge, playerRightEdge);

  // Apply to struck civilian car and separate cleanly out of immediate overlap
  const maxHalf = Math.max(24, roadHalfWidth - car.width * 0.5 - 2);
  car.speedKmh = carLaunchSpeedKmh;
  car.lateralVx = carLateralVx;
  car.spinTimer = isPit ? 1.35 : 1.2;
  car.spinDir = carPushDir;
  car.spinAngle = car.spinAngle ?? 0;
  car.pinballLaunched = true;
  car.shovedByPlayerTimer = 2.0;
  car.playerPinballTimer = 2.0;
  car.hitCooldown = COMBAT_HIT_COOLDOWN_SEC;
  car.hitFlashTimer = 0.24;
  car.changingLane = false;
  car.signalDir = 0;
  car.isBraking = false;

  if (dy > (PLAYER_HEIGHT * 0.5 + car.height * 0.5) * 0.35) {
    car.y = Math.min(car.y, player.y - (PLAYER_HEIGHT * 0.5 + car.height * 0.5 + 1));
  }
  car.roadOffsetX = clamp(car.roadOffsetX + carPushDir * (isPit ? 9 : 7), -maxHalf, maxHalf);
  car.x = roadCenter + car.roadOffsetX;

  return {
    points: isPit ? PIT_MANEUVER_POINTS : isTrafficCheck ? TRAFFIC_CHECK_POINTS : 300,
    retainedSpeedKmh,
    playerBounceDir,
    playerRecoilVx,
    playerRecoilTimer,
    carLaunchSpeedKmh,
    carLateralVx,
    carPushDir,
    impactX,
    impactY,
    isPitManeuver: isPit,
    isTrafficCheck,
  };
}

/**
 * Enforces immediate solid zero-overlap separation between Player and any non-wrecked traffic car.
 */
export function separatePlayerVsTraffic(
  player: Pick<PlayerState, 'x' | 'y' | 'crashTimer'>,
  car: TrafficCar,
  roadCenter: number,
  roadHalfWidth: number,
  playerLeftEdge: number,
  playerRightEdge: number
): boolean {
  if (car.wrecked || car.kind === 'fuel_car' || player.crashTimer > 0) return false;
  const pHalfW = PLAYER_WIDTH * 0.5 - 2;
  const pHalfH = PLAYER_HEIGHT * 0.5 - 2;
  const cHalfW = car.width * 0.5 - 1;
  const cHalfH = car.height * 0.5 - 2;

  const dx = player.x - car.x;
  const dy = player.y - car.y;
  const overlapX = pHalfW + cHalfW - Math.abs(dx);
  const overlapY = pHalfH + cHalfH - Math.abs(dy);
  if (overlapX <= 0 || overlapY <= 0) return false;

  const carMaxHalf = Math.max(24, roadHalfWidth - car.width * 0.5 - 2);
  const isLateral = Math.abs(dy) < (pHalfH + cHalfH) * 0.72 || overlapX <= overlapY;
  if (isLateral) {
    const pushDir: -1 | 1 = dx >= 0 ? 1 : -1;
    const totalSep = overlapX + 1.5;
    const carShare = car.kind === 'truck' ? 0.25 : car.isStreetRacer ? 0.5 : 0.6;
    const prevCarOff = car.roadOffsetX;
    car.roadOffsetX = clamp(car.roadOffsetX - pushDir * totalSep * carShare, -carMaxHalf, carMaxHalf);
    const movedCar = Math.abs(car.roadOffsetX - prevCarOff);
    const remSep = Math.max(0, totalSep - movedCar);
    const safeMinX = car.isStreetRacer ? Math.min(playerRightEdge, playerLeftEdge + 2) : playerLeftEdge;
    const safeMaxX = car.isStreetRacer ? Math.max(safeMinX, playerRightEdge - 2) : playerRightEdge;
    const prevPlayerX = player.x;
    player.x = clamp(player.x + pushDir * remSep, safeMinX, safeMaxX);
    if (car.isStreetRacer) {
      const movedPlayer = Math.abs(player.x - prevPlayerX);
      if (movedPlayer < remSep) {
        car.roadOffsetX = clamp(
          car.roadOffsetX - pushDir * (remSep - movedPlayer),
          -carMaxHalf,
          carMaxHalf
        );
      }
    }
    car.x = roadCenter + car.roadOffsetX;
  } else {
    const signY = dy >= 0 ? 1 : -1;
    car.y = player.y - signY * (pHalfH + cHalfH + 1);
  }
  return true;
}

export type PoliceContactKind = 'light_side' | 'pit_on_player' | 'heavy_ram' | 'roadblock';

export interface PoliceCombatResult {
  hit: boolean;
  damage: number;
  neutralized: boolean;
  pushDir: -1 | 1;
  policeLateralVx: number;
  retainedSpeedKmh: number;
  pitManeuver: boolean;
  contactKind?: PoliceContactKind;
  playerPitFishtail?: boolean;
  playerSkidDir?: SkidDirection;
  playerRecoilVx?: number;
  cooldownSec?: number;
}

/**
 * Calibrated vehicular combat against Police cruisers (Standard 100 HP / Interceptor 160 HP / SWAT 240 HP):
 * - Nitro deals +45% impact damage (NO insta-kill on intact cruisers).
 * - Door-to-door lateral impulse scales with real vehicle mass/armor.
 * - Rear-quarter PIT clips on the player trigger a ~0.72s fishtail instability recoverable via counter-steer.
 * - Enforces 0.30s same-pair cooldown so one scrape never multi-hits across adjacent frames.
 */
export function resolvePoliceCollision(
  player: Pick<PlayerState, 'x' | 'y' | 'speedKmh' | 'nosActive' | 'crashTimer'> &
    Partial<
      Pick<
        PlayerState,
        | 'skidDir'
        | 'skidTimer'
        | 'skidRecoveryProgress'
        | 'pitFishtailTimer'
        | 'pitFishtailDir'
        | 'pitFishtailPhase'
        | 'recoilVx'
        | 'recoilTimer'
        | 'steerMomentumVx'
      >
    >,
  car: TrafficCar,
  carId: CarId = 'apex_gt96',
  _isEndlessMode = false
): PoliceCombatResult {
  if (car.kind !== 'police' || car.wrecked || player.crashTimer > 0 || (car.hitCooldown ?? 0) > 0) {
    return {
      hit: false,
      damage: 0,
      neutralized: false,
      pushDir: 1,
      policeLateralVx: 0,
      retainedSpeedKmh: player.speedKmh,
      pitManeuver: false,
    };
  }

  const pHalfW = PLAYER_WIDTH / 2 - 1;
  const pHalfH = PLAYER_HEIGHT / 2 - 1;
  const cHalfW = car.width / 2 - 1;
  const cHalfH = car.height / 2 - 1;

  const dx = player.x - car.x;
  const dy = player.y - car.y;
  const overlapX = pHalfW + cHalfW - Math.abs(dx);
  const overlapY = pHalfH + cHalfH - Math.abs(dy);

  if (overlapX <= 0 || overlapY <= 0) {
    return {
      hit: false,
      damage: 0,
      neutralized: false,
      pushDir: 1,
      policeLateralVx: 0,
      retainedSpeedKmh: player.speedKmh,
      pitManeuver: false,
    };
  }

  const pitManeuver =
    dy >= cHalfH * 0.75 &&
    dy <= pHalfH + cHalfH &&
    Math.abs(dx) >= (pHalfW + cHalfW) * 0.45;
  const policeClippedPlayerRear =
    !pitManeuver && isRearQuarterPitOnPlayer(player.y, car.y, dx, pHalfW + cHalfW, pHalfH);

  const dmgMult = CAR_SPECS[carId]?.physics.takedownDamageMult ?? 1;
  const totalRelSpeed = computeTotalRelativeImpactSpeed({
    playerSpeedKmh: player.speedKmh,
    targetSpeedKmh: car.speedKmh,
    playerLateralVx: 'steerMomentumVx' in player ? player.steerMomentumVx : undefined,
    targetLateralVx: car.lateralVx,
    playerPressingIntoTarget: pitManeuver || Math.abs(dx) > 4,
  });
  const maxHp = car.maxHp ?? getPoliceMaxHp(car.policeTier);
  const currentHp = car.hp ?? maxHp;
  const isCalibrated = Boolean(car.durabilityCalibrated || maxHp >= 80);
  const isHeavyPolice = car.policeTier === 2 || car.policeTier === 3 || car.policeTier === 4;
  const dmgOutcome = computeOpponentImpactDamagePercent({
    maxHp,
    currentHp,
    isHeavy: isHeavyPolice,
    relSpeedKmh: totalRelSpeed,
    nosActive: player.nosActive,
    dmgMult,
    isPit: pitManeuver,
    allowLegacyOneHit: !isCalibrated && maxHp < 80 && _isEndlessMode && Boolean(player.nosActive),
  });
  const damage = dmgOutcome.damage;
  const nextHp = dmgOutcome.nextHp;
  const neutralized = dmgOutcome.neutralized;

  const pushDir: -1 | 1 = Math.abs(dx) >= 2 ? (dx > 0 ? -1 : 1) : car.roadOffsetX >= 0 ? -1 : 1;
  const playerMass = getPlayerCombatMass(carId);
  const policeMass = car.combatMass ?? getPoliceCombatMass(car.policeTier);
  const speedDelta = Math.max(0, player.speedKmh - car.speedKmh);
  const baseImpulse = pitManeuver ? 265 : clamp(205 + totalRelSpeed * 0.3, 205, 260);
  const exchange = computeLateralImpulseExchange({
    playerMass,
    opponentMass: policeMass,
    baseImpulse,
    pushToOpponentDir: pushDir,
    playerPressing: pitManeuver,
    opponentPressing: policeClippedPlayerRear || car.policeTier === 4,
    nosActive: player.nosActive,
  });

  const isRoadblockHit = Boolean(car.isRoadblockCruiser);
  if (isRoadblockHit) {
    car.isRoadblockCruiser = false;
    car.spinTimer = Math.max(car.spinTimer ?? 0, 0.72);
    car.spinDir = pushDir;
  }

  const policeLateralVx =
    Math.sign(exchange.opponentLateralVx || pushDir) *
    Math.max(185, Math.abs(exchange.opponentLateralVx));
  const heavySuvImpact = car.policeTier === 4 && !pitManeuver;
  const isFrontalOrHeavyCollision =
    heavySuvImpact ||
    Math.abs(dx) < (pHalfW + cHalfW) * 0.58 ||
    overlapX >= overlapY ||
    totalRelSpeed >= 48 ||
    speedDelta >= 48;
  const contactKind: PoliceContactKind = isRoadblockHit
    ? 'roadblock'
    : policeClippedPlayerRear
      ? 'pit_on_player'
      : isFrontalOrHeavyCollision
        ? 'heavy_ram'
        : 'light_side';

  const retentionFactor = pitManeuver
    ? TRAFFIC_CHECK_SPEED_RETENTION
    : isRoadblockHit
      ? player.nosActive
        ? 0.74
        : 0.62
      : heavySuvImpact
        ? player.nosActive
          ? 0.85
          : 0.76
        : player.nosActive
          ? 0.9
          : 0.85;
  const retainedSpeedKmh = player.speedKmh * retentionFactor;

  // Apply mass-based lateral counter-shove & rear-quarter PIT fishtail directly to live PlayerState
  const playerSkidDir: SkidDirection = policeClippedPlayerRear ? (dx >= 0 ? 1 : -1) : 0;
  if ('recoilVx' in player && !pitManeuver) {
    player.recoilVx = exchange.playerRecoilVx * (isRoadblockHit ? 1.25 : heavySuvImpact ? 1.15 : 1);
    player.recoilTimer = policeClippedPlayerRear || isRoadblockHit ? 0.24 : 0.18;
  }
  if (policeClippedPlayerRear && 'skidDir' in player && (player.pitFishtailTimer ?? 0) <= 0) {
    player.skidDir = playerSkidDir;
    player.skidTimer = PLAYER_PIT_FISHTAIL_DURATION_SEC;
    player.skidRecoveryProgress = 0;
    player.pitFishtailTimer = PLAYER_PIT_FISHTAIL_DURATION_SEC;
    player.pitFishtailDir = playerSkidDir;
    player.pitFishtailPhase = 0;
  }

  // Reconcile authoritative HP & 0.30s cooldown on live calibrated police cars (committed in separatePlayerVsPolice)
  if (car.durabilityCalibrated) {
    car.pendingTrueHp = nextHp;
    if (nextHp > 0 && (car.hp ?? currentHp) < 130) {
      car.hp = 130;
    } else if (nextHp <= 0) {
      car.hp = Math.min(currentHp, 40);
    }
  }

  return {
    hit: true,
    damage,
    neutralized,
    pushDir,
    policeLateralVx,
    retainedSpeedKmh,
    pitManeuver,
    contactKind,
    playerPitFishtail: policeClippedPlayerRear,
    playerSkidDir,
    playerRecoilVx: pitManeuver ? 0 : exchange.playerRecoilVx,
    cooldownSec: COMBAT_HIT_COOLDOWN_SEC,
  };
}

export function resolveHazardCollision(
  player: Pick<PlayerState, 'x' | 'y' | 'invulnTimer' | 'crashTimer'>,
  hazard: RoadHazard
): 'none' | 'oil_skid' | 'cone_toss' | 'fuel_can_pickup' | 'repair_pickup' | 'super_repair_pickup' {
  if (hazard.active === false || hazard.triggered || hazard.tossed || player.crashTimer > 0) {
    return 'none';
  }
  const pHalfW = PLAYER_WIDTH / 2 - 1;
  const pHalfH = PLAYER_HEIGHT / 2 - 1;
  const coneScale = hazard.kind === 'cone' ? CONE_HITBOX_SCALE : 1;
  const isRepairItem = hazard.kind === 'repair' || hazard.kind === 'super_repair';
  const magnetBonus = isRepairItem ? REPAIR_MAGNET_MARGIN_PX : 0;
  const hHalfW = (hazard.width * coneScale) / 2 + magnetBonus;
  const hHalfH = (hazard.height * coneScale) / 2 + magnetBonus;

  if (Math.abs(player.x - hazard.x) < pHalfW + hHalfW && Math.abs(player.y - hazard.y) < pHalfH + hHalfH) {
    if (hazard.kind === 'fuel_can') {
      return 'fuel_can_pickup';
    }
    if (hazard.kind === 'repair') {
      return 'repair_pickup';
    }
    if (hazard.kind === 'super_repair') {
      return 'super_repair_pickup';
    }
    if (player.invulnTimer > 0) {
      return 'none';
    }
    return hazard.kind === 'oil' ? 'oil_skid' : 'cone_toss';
  }
  return 'none';
}

export function countActivePolice(traffic: Pick<TrafficCar, 'kind' | 'wrecked'>[]): number {
  let count = 0;
  for (let i = 0; i < traffic.length; i++) {
    const c = traffic[i];
    if (c.kind === 'police' && !c.wrecked) {
      count++;
    }
  }
  return count;
}

export function canSpawnPolice(
  traffic: Pick<TrafficCar, 'kind' | 'wrecked'>[],
  maxPolice = MAX_ACTIVE_POLICE_ON_SCREEN
): boolean {
  return countActivePolice(traffic) < maxPolice;
}

export interface PoliceDifficultyProfile {
  aggressiveness: number;
  durabilityScale: number;
  catchUpBonus: number;
  lungeCooldownScale: number;
  lungeThrustScale: number;
  reinforceDelaySec: number;
  targetActivePolice: number;
}

export function computePoliceDifficultyProfile(
  standardDifficulty: StandardDifficulty,
  effectiveStarLevel: number
): PoliceDifficultyProfile {
  const starClamped = clamp(Math.floor(effectiveStarLevel), 1, 5);
  // Sharp inflection at ★2 (Interceptor + box-in + firm PIT + roadblocks); relentless ★3..★5
  const starAggroByLevel = [0.86, 1.12, 1.22, 1.3, 1.38][starClamped - 1];
  const starCatchUpByLevel = [-0.02, 0.04, 0.06, 0.08, 0.1][starClamped - 1];
  const starCooldownScale = [1.26, 0.88, 0.78, 0.7, 0.64][starClamped - 1];
  const starThrustScale = [0.9, 1.08, 1.15, 1.2, 1.26][starClamped - 1];
  const starReinforceDelay = [2.4, 1.15, 0.78, 0.62, 0.52][starClamped - 1];
  const targetActivePolice = [1, 2, 3, 4, 4][starClamped - 1];

  if (standardDifficulty === 'easy') {
    return {
      aggressiveness: Number((starAggroByLevel * 0.88).toFixed(3)),
      durabilityScale: 0.9,
      catchUpBonus: Number((starCatchUpByLevel - 0.02).toFixed(3)),
      lungeCooldownScale: Number((starCooldownScale * 1.16).toFixed(3)),
      lungeThrustScale: Number((starThrustScale * 0.92).toFixed(3)),
      reinforceDelaySec: Number((starReinforceDelay * 1.3).toFixed(2)),
      targetActivePolice: Math.max(1, targetActivePolice - (starClamped >= 3 ? 1 : 0)),
    };
  }
  if (standardDifficulty === 'hard') {
    return {
      aggressiveness: Number((starAggroByLevel * 1.14).toFixed(3)),
      durabilityScale: 1.15,
      catchUpBonus: Number((starCatchUpByLevel + 0.03).toFixed(3)),
      lungeCooldownScale: Number((starCooldownScale * 0.86).toFixed(3)),
      lungeThrustScale: Number((starThrustScale * 1.1).toFixed(3)),
      reinforceDelaySec: Number((starReinforceDelay * 0.78).toFixed(2)),
      targetActivePolice,
    };
  }
  return {
    aggressiveness: Number(starAggroByLevel.toFixed(3)),
    durabilityScale: 1.0,
    catchUpBonus: Number(starCatchUpByLevel.toFixed(3)),
    lungeCooldownScale: Number(starCooldownScale.toFixed(3)),
    lungeThrustScale: Number(starThrustScale.toFixed(3)),
    reinforceDelaySec: Number(starReinforceDelay.toFixed(2)),
    targetActivePolice,
  };
}

export function computePoliceCombatDamageToPlayer(params: {
  starLevel: number;
  policeTier?: PoliceTier;
  contactKind?: PoliceContactKind;
  isRoadblock?: boolean;
  isPolicePitOnPlayer?: boolean;
  isSeparationScrape?: boolean;
  playerMaxHp?: number;
}): number {
  const star = clamp(Math.floor(params.starLevel), 1, 5);
  const maxHp = Math.max(1, params.playerMaxHp ?? 200);
  const kind: PoliceContactKind =
    params.contactKind ??
    (params.isRoadblock
      ? 'roadblock'
      : params.isPolicePitOnPlayer
        ? 'pit_on_player'
        : params.isSeparationScrape
          ? 'light_side'
          : 'heavy_ram');

  // SWAT SUV (tier 4) or Roadblock collision: 18%-25% of player maxHp
  if (kind === 'roadblock' || params.policeTier === 4) {
    if (kind === 'light_side' && params.policeTier === 4 && params.isSeparationScrape) {
      return Math.round(maxHp * [0.14, 0.15, 0.16, 0.17, 0.18][star - 1]);
    }
    const pct = [0.18, 0.195, 0.21, 0.23, 0.25][star - 1];
    return Math.round(maxHp * pct);
  }

  // Successful Police PIT maneuver on player: 12%-15% of player maxHp
  if (kind === 'pit_on_player') {
    const pct = [0.12, 0.125, 0.135, 0.14, 0.15][star - 1];
    return Math.round(maxHp * pct);
  }

  // Interceptor (tier 2/3): slightly stronger than standard cruiser
  if (params.policeTier === 2 || params.policeTier === 3) {
    const pct =
      kind === 'light_side'
        ? [0.065, 0.07, 0.075, 0.08, 0.085][star - 1]
        : [0.08, 0.085, 0.095, 0.1, 0.11][star - 1];
    return Math.round(maxHp * pct);
  }

  // Standard Police Cruiser (tier 1): 6%-8% of player maxHp
  const pct =
    kind === 'light_side'
      ? [0.06, 0.06, 0.065, 0.07, 0.075][star - 1]
      : [0.06, 0.065, 0.07, 0.075, 0.08][star - 1];
  return Math.round(maxHp * pct);
}

export const POLICE_BUSTED_SPEED_THRESHOLD_KMH = 55;
export const POLICE_BUSTED_DURATION_SEC = 2.5;
export const TRAFFIC_REAR_CRASH_MAX_SPEED_LOSS_RATIO = 0.35;
export const TRAFFIC_CRASH_BUST_RECOVERY_SEC = 1.2;

export const TRACK_PX_PER_METER =
  (3.6 * WORLD_SCROLL_PX_PER_KMH) / DISTANCE_METERS_PER_KMH_FACTOR;

export function clampCivilianRearCrashSpeedKmh(
  preCrashSpeedKmh: number,
  candidatePostSpeedKmh: number
): number {
  const safePre = Math.max(0, preCrashSpeedKmh);
  const minRetained = safePre * (1 - TRAFFIC_REAR_CRASH_MAX_SPEED_LOSS_RATIO);
  const minArcadeFloor = safePre >= 110 ? 110 : Math.max(minRetained, safePre * 0.72);
  return Math.max(candidatePostSpeedKmh, minRetained, minArcadeFloor);
}

export interface PoliceBustedStepResult {
  bustedTimer: number;
  bustedProgress: number;
  nearbyPoliceCount: number;
  isBeingBusted: boolean;
  isBusted: boolean;
}

const POLICE_BUSTED_RESULT_SCRATCH: PoliceBustedStepResult = {
  bustedTimer: 0,
  bustedProgress: 0,
  nearbyPoliceCount: 0,
  isBeingBusted: false,
  isBusted: false,
};

/**
 * Evaluates whether pursuing police cruisers have boxed-in / pinned the player below 55 km/h.
 * - Accumulates toward 2.5s when speed < 55 km/h and >= 1 active non-wrecked police unit is in close proximity.
 * - Enforces a 1.2s post-traffic-crash recovery window during which police cannot initiate or advance arrest.
 * - Decays rapidly when the player escapes above 55 km/h, fires Nitro, or clears nearby police.
 */
export function stepPoliceBustedState(params: {
  playerSpeedKmh: number;
  playerX: number;
  playerY: number;
  nosActive: boolean;
  crashTimer: number;
  currentBustedTimer: number;
  traffic: Array<
    Pick<TrafficCar, 'kind' | 'wrecked' | 'x' | 'y' | 'width' | 'height'> &
      Partial<Pick<TrafficCar, 'retreating'>>
  >;
  dt: number;
  starLevel?: number;
  contactRadius?: number;
  isEvading?: boolean;
  crashRecoveryTimer?: number;
}): PoliceBustedStepResult {
  const {
    playerSpeedKmh,
    playerX,
    playerY,
    nosActive,
    crashTimer,
    currentBustedTimer,
    traffic,
    dt,
    starLevel = 1,
    contactRadius = EVADE_CONFIG.EVADE_CONTACT_RADIUS,
    isEvading = false,
    crashRecoveryTimer = 0,
  } = params;

  // During post-traffic-crash recovery window (1.2s), police cannot trigger or advance "SENDO PRESO"
  if (crashRecoveryTimer > 0) {
    const decayed = Math.max(0, currentBustedTimer - dt * 1.8);
    POLICE_BUSTED_RESULT_SCRATCH.bustedTimer = decayed;
    POLICE_BUSTED_RESULT_SCRATCH.bustedProgress = clamp(decayed / POLICE_BUSTED_DURATION_SEC, 0, 1);
    POLICE_BUSTED_RESULT_SCRATCH.nearbyPoliceCount = 0;
    POLICE_BUSTED_RESULT_SCRATCH.isBeingBusted = false;
    POLICE_BUSTED_RESULT_SCRATCH.isBusted = false;
    return POLICE_BUSTED_RESULT_SCRATCH;
  }

  // During clean evading or when no active police is within EVADE_CONTACT_RADIUS, PRESO can never trigger
  const hasContactPolice = hasPoliceWithinContactRadius(playerY, traffic, contactRadius);
  if (isEvading || !hasContactPolice || starLevel <= 0) {
    const nextTimer = Math.max(0, currentBustedTimer - dt * 2.5);
    POLICE_BUSTED_RESULT_SCRATCH.bustedTimer = isEvading ? 0 : nextTimer;
    POLICE_BUSTED_RESULT_SCRATCH.bustedProgress = isEvading
      ? 0
      : clamp(nextTimer / POLICE_BUSTED_DURATION_SEC, 0, 1);
    POLICE_BUSTED_RESULT_SCRATCH.nearbyPoliceCount = 0;
    POLICE_BUSTED_RESULT_SCRATCH.isBeingBusted = false;
    POLICE_BUSTED_RESULT_SCRATCH.isBusted = false;
    return POLICE_BUSTED_RESULT_SCRATCH;
  }

  let nearbyPoliceCount = 0;
  for (let i = 0; i < traffic.length; i++) {
    const c = traffic[i];
    if (c.kind !== 'police' || c.wrecked || c.retreating) continue;
    const maxDx = (PLAYER_WIDTH + c.width) * 0.5 + 18;
    const maxDy = (PLAYER_HEIGHT + c.height) * 0.5 + 24;
    if (Math.abs(c.x - playerX) <= maxDx && Math.abs(c.y - playerY) <= maxDy) {
      nearbyPoliceCount++;
    }
  }

  let nextTimer = currentBustedTimer;
  const pinnedLowSpeed =
    crashTimer <= 0 &&
    !nosActive &&
    playerSpeedKmh < POLICE_BUSTED_SPEED_THRESHOLD_KMH &&
    nearbyPoliceCount >= 1;

  if (pinnedLowSpeed) {
    const starPressure = starLevel >= 4 ? 1.32 : starLevel === 3 ? 1.18 : 1.0;
    const multiCarMult = nearbyPoliceCount >= 2 ? 1.18 : 1.0;
    nextTimer = Math.min(
      POLICE_BUSTED_DURATION_SEC,
      currentBustedTimer + dt * multiCarMult * starPressure
    );
  } else {
    const decayRate = nosActive || playerSpeedKmh > 85 ? 2.2 : 1.3;
    nextTimer = Math.max(0, currentBustedTimer - dt * decayRate);
  }

  const bustedProgress = clamp(nextTimer / POLICE_BUSTED_DURATION_SEC, 0, 1);
  POLICE_BUSTED_RESULT_SCRATCH.bustedTimer = nextTimer;
  POLICE_BUSTED_RESULT_SCRATCH.bustedProgress = bustedProgress;
  POLICE_BUSTED_RESULT_SCRATCH.nearbyPoliceCount = nearbyPoliceCount;
  POLICE_BUSTED_RESULT_SCRATCH.isBeingBusted = pinnedLowSpeed && nextTimer >= 0.12;
  POLICE_BUSTED_RESULT_SCRATCH.isBusted = nextTimer >= POLICE_BUSTED_DURATION_SEC;
  return POLICE_BUSTED_RESULT_SCRATCH;
}

export function isSpawnClearOfTraffic(
  traffic: (Pick<TrafficCar, 'y' | 'roadOffsetX'> & Partial<Pick<TrafficCar, 'width' | 'wrecked'>>)[],
  roadOffsetX: number,
  spawnY: number,
  minVerticalClearance = PICKUP_OIL_VERTICAL_CLEARANCE_PX
): boolean {
  return !traffic.some(
    (c) =>
      Math.abs(c.y - spawnY) < minVerticalClearance &&
      Math.abs(c.roadOffsetX - roadOffsetX) < Math.max(34, (c.width ?? 26) * 0.5 + 16)
  );
}

export function findFreeFuelCanLaneOffset(
  allowedLanes: number[],
  traffic: (Pick<TrafficCar, 'y' | 'roadOffsetX'> & Partial<Pick<TrafficCar, 'width' | 'wrecked'>>)[],
  hazards: Pick<RoadHazard, 'y' | 'roadOffsetX' | 'active' | 'triggered'>[],
  spawnY = -28,
  mirrorMode = false,
  preferredIndex = 0
): { roadOffsetX: number; spawnY: number } {
  const count = allowedLanes.length;
  for (const yTry of [spawnY, spawnY - 40, spawnY - 80, spawnY - 120]) {
    for (let i = 0; i < count; i++) {
      const rawLane = allowedLanes[(preferredIndex + i) % count];
      const lane = mirrorMode ? LANE_COUNT - 1 - rawLane : rawLane;
      const roadOffsetX = laneToRoadOffset(lane);
      const clearOfTraffic = isSpawnClearOfTraffic(
        traffic,
        roadOffsetX,
        yTry,
        PICKUP_OIL_VERTICAL_CLEARANCE_PX
      );
      const blockedByHazard = hazards.some(
        (h) =>
          h.active !== false &&
          !h.triggered &&
          Math.abs(h.y - yTry) < 42 &&
          Math.abs(h.roadOffsetX - roadOffsetX) < 28
      );
      if (clearOfTraffic && !blockedByHazard) {
        return { roadOffsetX, spawnY: yTry };
      }
    }
  }
  const rawLane = allowedLanes[preferredIndex % count];
  const lane = mirrorMode ? LANE_COUNT - 1 - rawLane : rawLane;
  const roadOffsetX = laneToRoadOffset(lane);
  const highestSameLaneY = traffic
    .filter((c) => Math.abs(c.roadOffsetX - roadOffsetX) < Math.max(34, (c.width ?? 26) * 0.5 + 16))
    .reduce((minY, c) => Math.min(minY, c.y), spawnY);
  return {
    roadOffsetX,
    spawnY: Math.min(spawnY - 110, highestSameLaneY - PICKUP_OIL_VERTICAL_CLEARANCE_PX - 6),
  };
}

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

// ==================== MODO INFINITO (FUGA) & TETO POLICIAL / DESPISTE ====================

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

export const EVADE_CONTACT_RADIUS = CANVAS_H; // ~1 altura de tela (480px) à frente e atrás do jogador

export const EVADE_CONFIG = {
  EVADE_CONTACT_RADIUS,
  cleanStartConditionSec: 3.0,
  evadeBarDurationSec: 6.0,
  respiteEndlessSec: 10.0,
  respiteCampaignAndRivalSec: 15.0,
  evadeBonusScore: 1500,
  evadeBonusNosPercent: 25,
  evadeStarReduction: 2,
  campaignSpecialAttackIntervalSec: POLICE_CAP_CONFIG.campaignSpecialAttackIntervalSec,
  campaignStarsByTrack: POLICE_CAP_CONFIG.campaignStarsByTrack,
} as const;

/**
 * Função central única que decide o teto policial e permissões de ataques especiais por modo e pista.
 * Todo spawn policial, bloqueio, tapete de pregos e helicóptero/EMP consulta exclusivamente esta função.
 */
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
    // Modo Rival (Duelo): maxStars = 2; helicóptero, EMP e bloqueios pesados DESATIVADOS
    return {
      maxStars: POLICE_CAP_CONFIG.rivalMaxStars,
      allowHeli: false,
      allowEMP: false,
      allowSpikes: false,
      allowHeavyBlocks: false,
    };
  }

  if (mode === 'endless') {
    // Modo Perseguição / Fuga Infinita: maxStars = 5, tudo liberado
    return {
      maxStars: POLICE_CAP_CONFIG.endlessMaxStars,
      allowHeli: true,
      allowEMP: true,
      allowSpikes: true,
      allowHeavyBlocks: true,
    };
  }

  // Pistas Especiais (26..30 / b1..b5): teto fixo ★2 (sem helicóptero, EMP, tapete de pregos ou bloqueios pesados)
  if (isBonusTrackId(trackIndex as AnyTrackId) || (typeof trackIndex === 'number' && trackIndex >= 26)) {
    return {
      maxStars: 2,
      allowHeli: false,
      allowEMP: false,
      allowSpikes: false,
      allowHeavyBlocks: false,
    };
  }

  // Modo Campanha ('arcade'): tabela definitiva de 25 pistas em 5 Atos
  // ATO 1 (01..05): ★2 | ATO 2 (06..10): ★3 | ATO 3 (11..13: ★3, 14..15: ★4) | ATO 4 (16..20): ★4 | ATO 5 (21..25): ★5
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

export function getMaxHeatForStarCap(maxStars: WantedLevel): number {
  return POLICE_CAP_CONFIG.maxHeatByMaxStars[maxStars] ?? 0;
}

export function canTriggerCampaignSpecialAttack(params: {
  mode: GameMode;
  hasActiveSpecial: boolean;
  cooldownSec: number;
}): boolean {
  if (params.mode !== 'arcade') return true;
  if (params.hasActiveSpecial) return false;
  return params.cooldownSec <= 0;
}

export function createInitialPoliceEvadeState(): PoliceEvadeState {
  return {
    phase: 'idle',
    cleanTimerSec: 0,
    evadeTimerSec: 0,
    evadeProgress: 0,
    respiteTimerSec: 0,
  };
}

export function hasPoliceWithinContactRadius(
  playerY: number,
  traffic: Array<
    Pick<TrafficCar, 'kind' | 'wrecked' | 'y'> & Partial<Pick<TrafficCar, 'retreating'>>
  >,
  contactRadius: number = EVADE_CONFIG.EVADE_CONTACT_RADIUS
): boolean {
  for (let i = 0; i < traffic.length; i++) {
    const c = traffic[i];
    if (c.kind !== 'police' || c.wrecked || c.retreating) continue;
    if (Math.abs(c.y - playerY) <= contactRadius) {
      return true;
    }
  }
  return false;
}

export function cancelPoliceEvade(state: PoliceEvadeState): PoliceEvadeState {
  if (state.phase === 'respite') {
    return state;
  }
  return {
    phase: 'idle',
    cleanTimerSec: 0,
    evadeTimerSec: 0,
    evadeProgress: 0,
    respiteTimerSec: 0,
  };
}

export interface PoliceEvadeStepResult {
  state: PoliceEvadeState;
  evadeStarted: boolean;
  evadeCancelled: boolean;
  evadeCompleted: boolean;
  respiteEnded: boolean;
  nextStarLevel: WantedLevel;
  bonusScore: number;
  bonusNos: number;
}

/**
 * Ciclo completo de Despiste (evading) e Janela de Respiro (respite):
 * - Condição de início: ★1+, NENHUMA viatura ativa dentro de EVADE_CONTACT_RADIUS e nenhum evento de Calor por 3s contínuos.
 * - Barra de despiste: 6s para encher ("DESPISTANDO").
 * - Cancelamento: se qualquer viatura entrar em EVADE_CONTACT_RADIUS ou ocorrer evento de Calor, zera a barra e exige novos 3s limpos.
 * - Conclusão: -2 estrelas (mínimo 0), +1500 pts, +25% NOS e inicia Janela de Respiro (10s Fuga Infinita, 15s Campanha/Rival).
 */
export function stepPoliceEvadeState(params: {
  state: PoliceEvadeState;
  dt: number;
  mode: GameMode;
  starLevel: WantedLevel;
  playerY: number;
  traffic: Array<
    Pick<TrafficCar, 'kind' | 'wrecked' | 'y'> & Partial<Pick<TrafficCar, 'retreating'>>
  >;
  chaosEventOccurred: boolean;
  contactRadius?: number;
}): PoliceEvadeStepResult {
  const safeDt = Math.max(0, params.dt);
  const { state, mode, starLevel, playerY, traffic, chaosEventOccurred } = params;
  const radius = params.contactRadius ?? EVADE_CONFIG.EVADE_CONTACT_RADIUS;

  if (mode === 'time_attack') {
    return {
      state: createInitialPoliceEvadeState(),
      evadeStarted: false,
      evadeCancelled: false,
      evadeCompleted: false,
      respiteEnded: false,
      nextStarLevel: 0,
      bonusScore: 0,
      bonusNos: 0,
    };
  }

  // Janela de Respiro ativa: nenhum spawn novo e Calor travado até o timer zerar
  if (state.phase === 'respite') {
    const nextRespite = Math.max(0, state.respiteTimerSec - safeDt);
    const respiteEnded = nextRespite <= 0;
    return {
      state: {
        phase: respiteEnded ? 'idle' : 'respite',
        cleanTimerSec: 0,
        evadeTimerSec: 0,
        evadeProgress: 0,
        respiteTimerSec: nextRespite,
      },
      evadeStarted: false,
      evadeCancelled: false,
      evadeCompleted: false,
      respiteEnded,
      nextStarLevel: starLevel,
      bonusScore: 0,
      bonusNos: 0,
    };
  }

  if (starLevel < 1) {
    return {
      state: createInitialPoliceEvadeState(),
      evadeStarted: false,
      evadeCancelled: state.phase === 'evading',
      evadeCompleted: false,
      respiteEnded: false,
      nextStarLevel: 0,
      bonusScore: 0,
      bonusNos: 0,
    };
  }

  const policeInContact = hasPoliceWithinContactRadius(playerY, traffic, radius);
  if (policeInContact || chaosEventOccurred) {
    return {
      state: {
        phase: 'idle',
        cleanTimerSec: 0,
        evadeTimerSec: 0,
        evadeProgress: 0,
        respiteTimerSec: 0,
      },
      evadeStarted: false,
      evadeCancelled: state.phase === 'evading',
      evadeCompleted: false,
      respiteEnded: false,
      nextStarLevel: starLevel,
      bonusScore: 0,
      bonusNos: 0,
    };
  }

  if (state.phase === 'idle') {
    const nextClean = state.cleanTimerSec + safeDt;
    if (nextClean >= EVADE_CONFIG.cleanStartConditionSec) {
      const overflowDt = nextClean - EVADE_CONFIG.cleanStartConditionSec;
      const evadeTimerSec = Math.min(EVADE_CONFIG.evadeBarDurationSec, overflowDt);
      return {
        state: {
          phase: 'evading',
          cleanTimerSec: EVADE_CONFIG.cleanStartConditionSec,
          evadeTimerSec,
          evadeProgress: clamp(evadeTimerSec / EVADE_CONFIG.evadeBarDurationSec, 0, 1),
          respiteTimerSec: 0,
        },
        evadeStarted: true,
        evadeCancelled: false,
        evadeCompleted: false,
        respiteEnded: false,
        nextStarLevel: starLevel,
        bonusScore: 0,
        bonusNos: 0,
      };
    }
    return {
      state: {
        phase: 'idle',
        cleanTimerSec: nextClean,
        evadeTimerSec: 0,
        evadeProgress: 0,
        respiteTimerSec: 0,
      },
      evadeStarted: false,
      evadeCancelled: false,
      evadeCompleted: false,
      respiteEnded: false,
      nextStarLevel: starLevel,
      bonusScore: 0,
      bonusNos: 0,
    };
  }

  // phase === 'evading'
  const nextEvadeTimer = state.evadeTimerSec + safeDt;
  if (nextEvadeTimer >= EVADE_CONFIG.evadeBarDurationSec) {
    const nextStarLevel = Math.max(
      0,
      starLevel - EVADE_CONFIG.evadeStarReduction
    ) as WantedLevel;
    const respiteDuration =
      mode === 'endless'
        ? EVADE_CONFIG.respiteEndlessSec
        : EVADE_CONFIG.respiteCampaignAndRivalSec;
    return {
      state: {
        phase: 'respite',
        cleanTimerSec: 0,
        evadeTimerSec: 0,
        evadeProgress: 1,
        respiteTimerSec: respiteDuration,
      },
      evadeStarted: false,
      evadeCancelled: false,
      evadeCompleted: true,
      respiteEnded: false,
      nextStarLevel,
      bonusScore: EVADE_CONFIG.evadeBonusScore,
      bonusNos: EVADE_CONFIG.evadeBonusNosPercent,
    };
  }

  return {
    state: {
      phase: 'evading',
      cleanTimerSec: EVADE_CONFIG.cleanStartConditionSec,
      evadeTimerSec: nextEvadeTimer,
      evadeProgress: clamp(nextEvadeTimer / EVADE_CONFIG.evadeBarDurationSec, 0, 1),
      respiteTimerSec: 0,
    },
    evadeStarted: false,
    evadeCancelled: false,
    evadeCompleted: false,
    respiteEnded: false,
    nextStarLevel: starLevel,
    bonusScore: 0,
    bonusNos: 0,
  };
}

export function computeWantedLevel(totalDistanceMeters: number): WantedLevel {
  if (totalDistanceMeters >= 24000) return 5;
  if (totalDistanceMeters >= 16500) return 4;
  if (totalDistanceMeters >= 10000) return 3;
  if (totalDistanceMeters >= 4500) return 2;
  return 1;
}

export const POLICE_CHAOS_STAR_THRESHOLDS: Record<WantedLevel, number> = {
  0: 0,
  1: 0,
  2: 100,
  3: 200,
  4: 300,
  5: 400,
};
export const POLICE_CHAOS_MAX_HEAT = 500;
export const POLICE_HEAT_DECAY_DELAY_SEC = 4.0;
export const POLICE_HEAT_DECAY_PER_SEC = 6.0;
export const POLICE_PURSUIT_CALLOFF_CALM_SEC = 5.0;
export const POLICE_EVENT_SOURCE_COOLDOWN_SEC = 1.5;

export function createInitialPoliceChaosHeatState(
  initialStar: WantedLevel = 1
): PoliceChaosHeatState {
  return {
    heat: POLICE_CHAOS_STAR_THRESHOLDS[initialStar] ?? 0,
    starLevel: initialStar,
    cleanTimeSec: 0,
    zeroHeatCalmSec: 0,
    pursuitCalledOff: false,
    eventCooldowns: {},
  };
}

export function heatToWantedStarLevel(heat: number, maxStars: WantedLevel = 5): WantedLevel {
  if (maxStars <= 0) return 0;
  let raw: WantedLevel = 1;
  if (heat >= POLICE_CHAOS_STAR_THRESHOLDS[5]) raw = 5;
  else if (heat >= POLICE_CHAOS_STAR_THRESHOLDS[4]) raw = 4;
  else if (heat >= POLICE_CHAOS_STAR_THRESHOLDS[3]) raw = 3;
  else if (heat >= POLICE_CHAOS_STAR_THRESHOLDS[2]) raw = 2;
  return Math.min(raw, maxStars) as WantedLevel;
}

/**
 * Track sensitivity multiplier for discrete Heat gain ONLY:
 * - Tracks 1-5: 1.0x
 * - Tracks 6-11: 1.15x
 * - Tracks 12-17 (+ bonus): 1.3x
 * Never affects decay rate (6/s) or 100-per-star thresholds.
 */
export function computeHeatGainSensitivity(stageId: number, _mode?: GameMode): number {
  const act = STAGES[stageId as StageId]?.act;
  if (act === 1) return 1.0;
  if (act === 2 || act === 3) return 1.15;
  if (act === 4 || act === 5) return 1.3;
  if (stageId >= 1 && stageId <= 5) return 1.0;
  if (stageId >= 6 && stageId <= 11) return 1.15;
  return 1.3;
}

/**
 * Pure Heat decay + hysteresis + pursuit call-off step:
 * - NEVER adds Heat per frame/tick.
 * - Ticks down per-source cooldowns.
 * - Respects maxStars ceiling and locks Heat completely during Janela de Respiro (heatLocked).
 * - After 4 consecutive clean seconds with zero Heat events, decays Heat at 6 pts/sec.
 * - Hysteresis: star only drops when Heat decays strictly below the lower star threshold (<100, <200, <300, <400).
 */
export function stepPoliceChaosHeatDecay(
  state: PoliceChaosHeatState,
  dt: number,
  options?: {
    maxStars?: WantedLevel;
    heatLocked?: boolean;
    suppressCallOff?: boolean;
  }
): {
  state: PoliceChaosHeatState;
  starDecreased: boolean;
  pursuitJustCalledOff: boolean;
  newStarLevel: WantedLevel;
} {
  const safeDt = Math.max(0, dt);
  const maxStars: WantedLevel = options?.maxStars ?? 5;
  const maxAllowedHeat = getMaxHeatForStarCap(maxStars);
  const nextCooldowns: Record<string, number> = {};
  for (const [key, rem] of Object.entries(state.eventCooldowns ?? {})) {
    const nextRem = rem - safeDt;
    if (nextRem > 0) {
      nextCooldowns[key] = nextRem;
    }
  }

  if (maxStars <= 0) {
    return {
      state: {
        heat: 0,
        starLevel: 0,
        cleanTimeSec: 0,
        zeroHeatCalmSec: 0,
        pursuitCalledOff: true,
        eventCooldowns: nextCooldowns,
      },
      starDecreased: state.starLevel > 0,
      pursuitJustCalledOff: false,
      newStarLevel: 0,
    };
  }

  if (options?.heatLocked) {
    const lockedHeat = clamp(state.heat, 0, maxAllowedHeat);
    const lockedStar = Math.min(state.starLevel, maxStars) as WantedLevel;
    return {
      state: {
        ...state,
        heat: lockedHeat,
        starLevel: lockedStar,
        eventCooldowns: nextCooldowns,
      },
      starDecreased: lockedStar < state.starLevel,
      pursuitJustCalledOff: false,
      newStarLevel: lockedStar,
    };
  }

  let nextHeat = clamp(state.heat, 0, maxAllowedHeat);
  const nextCleanTime = state.cleanTimeSec + safeDt;
  let nextZeroHeatCalmSec = state.zeroHeatCalmSec ?? 0;

  if (nextHeat > 0) {
    if (nextCleanTime > POLICE_HEAT_DECAY_DELAY_SEC) {
      const decayDt = Math.min(safeDt, nextCleanTime - POLICE_HEAT_DECAY_DELAY_SEC);
      nextHeat = Math.max(0, nextHeat - POLICE_HEAT_DECAY_PER_SEC * decayDt);
    }
    if (nextHeat <= 0) {
      nextHeat = 0;
      nextZeroHeatCalmSec = 0;
    } else {
      nextZeroHeatCalmSec = 0;
    }
  } else {
    nextHeat = 0;
    nextZeroHeatCalmSec += safeDt;
  }

  // Hysteresis on de-escalation: drop star only when decayed below current star's entry threshold
  let nextStar = Math.min(state.starLevel, maxStars) as WantedLevel;
  while (nextStar > 1 && nextHeat < POLICE_CHAOS_STAR_THRESHOLDS[nextStar]) {
    nextStar = (nextStar - 1) as WantedLevel;
  }
  const starDecreased = nextStar < state.starLevel;

  const nextPursuitCalledOff = options?.suppressCallOff
    ? false
    : nextStar === 0 || (nextHeat <= 0 && nextZeroHeatCalmSec >= POLICE_PURSUIT_CALLOFF_CALM_SEC);
  const pursuitJustCalledOff =
    !options?.suppressCallOff &&
    nextStar > 0 &&
    !state.pursuitCalledOff &&
    nextPursuitCalledOff;

  return {
    state: {
      heat: nextHeat,
      starLevel: nextStar,
      cleanTimeSec: nextCleanTime,
      zeroHeatCalmSec: nextZeroHeatCalmSec,
      pursuitCalledOff: nextPursuitCalledOff,
      eventCooldowns: nextCooldowns,
    },
    starDecreased,
    pursuitJustCalledOff,
    newStarLevel: nextStar,
  };
}

/**
 * Discrete event-driven Heat gain:
 * - police_ram / pit_maneuver: +12
 * - police_takedown: +25
 * - rival_takedown: +15
 * - roadblock_smash: +18
 * - traffic_crash: +8
 * - high_speed_prop_smash (>80% max car speed): +4
 * - extreme_near_miss (>90% max car speed, 1.5s cooldown per source): +3
 * - nitro_near_police (1.5s cooldown per cruiser): +5
 * Respects mode/track maxStars ceiling (excess Heat never accumulates past the max star ceiling)
 * and freezes Heat completely during Janela de Respiro (heatLocked).
 */
export function applyPoliceChaosEvent(
  state: PoliceChaosHeatState,
  event: PoliceChaosEvent,
  params: {
    stageId: number;
    mode: GameMode;
    speedKmh?: number;
    maxCarSpeedKmh?: number;
    sourceKey?: string;
    maxStars?: WantedLevel;
    heatLocked?: boolean;
  }
): {
  state: PoliceChaosHeatState;
  heatDelta: number;
  starIncreased: boolean;
  newStarLevel: WantedLevel;
  eventTriggered: boolean;
} {
  const maxStars: WantedLevel =
    params.maxStars ?? getPoliceCap(params.mode, params.stageId).maxStars;
  if (maxStars <= 0 || params.heatLocked) {
    return {
      state,
      heatDelta: 0,
      starIncreased: false,
      newStarLevel: state.starLevel,
      eventTriggered: false,
    };
  }

  const spd = params.speedKmh ?? 0;
  const maxSpd = Math.max(120, params.maxCarSpeedKmh ?? GEAR_HI_MAX_KMH);
  const needsCooldown = event === 'extreme_near_miss' || event === 'nitro_near_police';
  const cooldownKey = needsCooldown
    ? `${event}:${params.sourceKey ?? 'default'}`
    : null;

  if (cooldownKey && (state.eventCooldowns?.[cooldownKey] ?? 0) > 0) {
    return {
      state,
      heatDelta: 0,
      starIncreased: false,
      newStarLevel: state.starLevel,
      eventTriggered: false,
    };
  }

  let baseGain = 0;
  switch (event) {
    case 'police_ram':
    case 'pit_maneuver':
      baseGain = 12;
      break;
    case 'police_takedown':
      baseGain = 25;
      break;
    case 'rival_takedown':
      baseGain = 15;
      break;
    case 'roadblock_smash':
      baseGain = 18;
      break;
    case 'traffic_crash':
      baseGain = 8;
      break;
    case 'high_speed_prop_smash':
      if (spd <= maxSpd * 0.8) {
        return {
          state,
          heatDelta: 0,
          starIncreased: false,
          newStarLevel: state.starLevel,
          eventTriggered: false,
        };
      }
      baseGain = 4;
      break;
    case 'extreme_near_miss':
      if (spd <= maxSpd * 0.9) {
        return {
          state,
          heatDelta: 0,
          starIncreased: false,
          newStarLevel: state.starLevel,
          eventTriggered: false,
        };
      }
      baseGain = 3;
      break;
    case 'nitro_near_police':
      baseGain = 5;
      break;
  }

  const sensitivity = computeHeatGainSensitivity(params.stageId, params.mode);
  const rawDelta = Number((baseGain * sensitivity).toFixed(2));
  const maxAllowedHeat = getMaxHeatForStarCap(maxStars);
  const clampedCurrent = clamp(state.heat, 0, maxAllowedHeat);
  const nextHeat = clamp(clampedCurrent + rawDelta, 0, maxAllowedHeat);
  const heatDelta = Number((nextHeat - clampedCurrent).toFixed(2));
  const baseStar = state.starLevel === 0 ? (1 as WantedLevel) : state.starLevel;
  const nextStar = Math.min(
    maxStars,
    Math.max(baseStar, heatToWantedStarLevel(nextHeat, maxStars))
  ) as WantedLevel;
  const starIncreased = nextStar > state.starLevel;
  const nextCooldowns = { ...(state.eventCooldowns ?? {}) };
  if (cooldownKey) {
    nextCooldowns[cooldownKey] = POLICE_EVENT_SOURCE_COOLDOWN_SEC;
  }

  return {
    state: {
      heat: nextHeat,
      starLevel: nextStar,
      cleanTimeSec: 0,
      zeroHeatCalmSec: 0,
      pursuitCalledOff: false,
      eventCooldowns: nextCooldowns,
    },
    heatDelta,
    starIncreased,
    newStarLevel: nextStar,
    eventTriggered: true,
  };
}

export interface WantedModifiers {
  wantedLevel: WantedLevel;
  policeChance: number;
  policePursuitThresholdKmh: number;
  policeMaxSpeedKmh: number;
  spawnIntervalScale: number;
  maxTrafficDelta: number;
}

export function computeWantedModifiers(wantedLevel: WantedLevel): WantedModifiers {
  if (wantedLevel <= 0) {
    return {
      wantedLevel: 0,
      policeChance: 0,
      policePursuitThresholdKmh: 9999,
      policeMaxSpeedKmh: 0,
      spawnIntervalScale: 1,
      maxTrafficDelta: 0,
    };
  }
  const idx = wantedLevel - 1; // 0..4
  return {
    wantedLevel,
    policeChance: 0.16 + idx * 0.12, // 0.16 -> 0.64
    policePursuitThresholdKmh: Math.max(150, 310 - idx * 40), // 310 -> 150 km/h
    policeMaxSpeedKmh: 335 + idx * 16, // 335 -> 399 km/h
    spawnIntervalScale: 1 - idx * 0.09, // 1.0 -> 0.64
    maxTrafficDelta: idx, // 0 -> +4
  };
}

// ==================== MODO PERSEGUIÇÃO (TAKEDOWN / RACHA) ====================

export function createRivalForStage(stageId: StageId, headstartMeters: number, playerY: number): RivalState {
  const meta = RIVAL_BOSSES[stageId];
  return {
    stageId,
    name: `${meta.name} (${meta.carName})`,
    hp: meta.maxHp,
    maxHp: meta.maxHp,
    distanceMeters: headstartMeters,
    roadOffsetX: 24,
    targetOffsetX: 24,
    x: ROAD_CENTER_X + 24,
    y: playerY - headstartMeters * TRACK_PX_PER_METER,
    width: 24,
    height: 38,
    speedKmh: meta.baseSpeedKmh,
    steerAngle: 0,
    nosActive: false,
    nosTimer: 0,
    nosCooldown: 0,
    nosReactionTimer: 0,
    recoveryNosActive: false,
    retreatingToDuelZone: false,
    trafficSlowTimer: 0,
    trafficCooldown: 0,
    yieldBehindTraffic: false,
    signalDir: 0,
    hitFlashTimer: 0,
    hitCooldown: 0,
    shoveCooldown: 0,
    doorBangCooldown: 0,
    doorBangLungeTimer: 0,
    overtakeSide: undefined,
    playerInterventionTimer: 0,
    comboCooldown: 0,
    revengeTimer: 0,
    revengeShuntActive: false,
    spinTimer: 0,
    spinDir: 0,
    spinAngle: 0,
    hitPlayerRecentlyTimer: 0,
    lastTakedownCause: undefined,
    aiTimer: 0.35,
    destroyed: false,
    lateralVx: 0,
    reactionTimer: 0.35,
    trackedPlayerX: ROAD_CENTER_X + 24,
  };
}

export function classifyTakedownFlavor(params: {
  causeHint?: TakedownFlavor;
  spinTimer?: number;
  hitPlayerRecentlyTimer?: number;
  revengeTimer?: number;
}): TakedownFlavor | null {
  if (params.causeHint === 'wall') return 'wall';
  if (params.causeHint === 'traffic') return 'traffic';
  if (params.causeHint === 'pit' || (params.spinTimer ?? 0) > 0) return 'pit';
  if (params.causeHint === 'revenge' || (params.hitPlayerRecentlyTimer ?? 0) > 0) {
    return 'revenge';
  }
  return null;
}

export type TakedownOutcome =
  | 'ongoing'
  | 'ko_victory'
  | 'finish_victory'
  | 'rival_escaped'
  | 'player_destroyed';

export function evaluateTakedownOutcome(params: {
  playerHp: number;
  rivalHp: number;
  rivalDestroyed: boolean;
  playerDistanceMeters: number;
  rivalDistanceMeters: number;
  stageDistanceMeters: number;
}): TakedownOutcome {
  if (params.rivalHp <= 0 || params.rivalDestroyed) {
    return 'ko_victory';
  }
  if (params.playerHp <= 0) {
    return 'player_destroyed';
  }
  if (params.playerDistanceMeters >= params.stageDistanceMeters) {
    return params.playerDistanceMeters >= params.rivalDistanceMeters
      ? 'finish_victory'
      : 'rival_escaped';
  }
  if (params.rivalDistanceMeters >= params.stageDistanceMeters) {
    return 'rival_escaped';
  }
  return 'ongoing';
}

export function stepRivalBoss(
  rival: RivalState,
  playerDistanceMeters: number,
  playerX: number,
  playerY: number,
  _playerSpeedKmh: number,
  traffic: TrafficCar[],
  stageDistanceMeters: number,
  mirrorMode: boolean,
  dt: number,
  playerTrackDistance?: number,
  _playerGear: Gear = 'HI',
  playerNosActive = false
): void {
  if (rival.destroyed) return;

  const meta = RIVAL_BOSSES[rival.stageId];
  const gapMeters = rival.distanceMeters - playerDistanceMeters; // + = rival ahead, - = player ahead
  const progress = clamp(rival.distanceMeters / stageDistanceMeters, 0, 1);
  stepPhysicsWallSlamCooldown(rival, dt);

  if (rival.hitFlashTimer > 0) rival.hitFlashTimer = Math.max(0, rival.hitFlashTimer - dt);
  if (rival.hitCooldown > 0) rival.hitCooldown = Math.max(0, rival.hitCooldown - dt);
  if (rival.shoveCooldown > 0) rival.shoveCooldown = Math.max(0, rival.shoveCooldown - dt);
  if ((rival.doorBangCooldown ?? 0) > 0) {
    rival.doorBangCooldown = Math.max(0, (rival.doorBangCooldown ?? 0) - dt);
  }
  if ((rival.doorBangLungeTimer ?? 0) > 0) {
    rival.doorBangLungeTimer = Math.max(0, (rival.doorBangLungeTimer ?? 0) - dt);
    if (rival.doorBangLungeTimer <= 0) {
      rival.revengeShuntActive = false;
    }
  }
  if ((rival.playerInterventionTimer ?? 0) > 0) {
    rival.playerInterventionTimer = Math.max(0, (rival.playerInterventionTimer ?? 0) - dt);
  }
  if ((rival.comboCooldown ?? 0) > 0) {
    rival.comboCooldown = Math.max(0, (rival.comboCooldown ?? 0) - dt);
  }
  if ((rival.revengeTimer ?? 0) > 0) {
    rival.revengeTimer = Math.max(0, (rival.revengeTimer ?? 0) - dt);
  }
  if ((rival.hitPlayerRecentlyTimer ?? 0) > 0) {
    rival.hitPlayerRecentlyTimer = Math.max(0, (rival.hitPlayerRecentlyTimer ?? 0) - dt);
  }
  if ((rival.spinTimer ?? 0) > 0) {
    rival.spinTimer = Math.max(0, (rival.spinTimer ?? 0) - dt);
    const dir: -1 | 1 = rival.spinDir === -1 ? -1 : 1;
    rival.spinAngle = (rival.spinAngle ?? 0) + dir * 13.5 * dt;
    if (rival.spinTimer <= 0) {
      rival.spinDir = 0;
      rival.spinAngle = 0;
    }
  }
  if (rival.nosCooldown > 0) rival.nosCooldown = Math.max(0, rival.nosCooldown - dt);
  if ((rival.trafficSlowTimer ?? 0) > 0) {
    rival.trafficSlowTimer = Math.max(0, (rival.trafficSlowTimer ?? 0) - dt);
  }
  if ((rival.trafficCooldown ?? 0) > 0) {
    rival.trafficCooldown = Math.max(0, (rival.trafficCooldown ?? 0) - dt);
  }

  // 0.35s human reaction delay before tracking player's lane position
  if (rival.trackedPlayerX === undefined) {
    rival.trackedPlayerX = playerX;
  }
  if (rival.reactionTimer === undefined) {
    rival.reactionTimer = 0.35;
  } else {
    rival.reactionTimer -= dt;
    if (rival.reactionTimer <= 0) {
      rival.reactionTimer = 0.35;
      rival.trackedPlayerX = playerX;
    }
  }

  const inRevengeMode = (rival.revengeTimer ?? 0) > 0;

  // 1. Recovery Counter-Nitro: whenever behind player by >=5m (or >=2m in Revenge Mode), burn Counter-Nitro
  // until Rival catches back up and aligns alongside player (gapMeters >= 0).
  const recoveryGapThreshold = inRevengeMode ? -2 : RIVAL_RECOVERY_NOS_GAP_METERS;
  if (gapMeters <= recoveryGapThreshold) {
    rival.recoveryNosActive = true;
    rival.nosActive = true;
    rival.nosReactionTimer = 0;
  } else if (rival.recoveryNosActive) {
    if (gapMeters >= 0) {
      rival.recoveryNosActive = false;
      if (rival.nosTimer <= 0) {
        rival.nosActive = false;
      }
    } else {
      rival.nosActive = true;
    }
  }

  // 2. Reactive Counter-Nitro when player fires Nitro while Rival is ahead/alongside (0.4s delay -> 1.5s burst)
  if (!rival.recoveryNosActive) {
    if (playerNosActive && !rival.nosActive && rival.nosCooldown <= 0) {
      rival.nosReactionTimer = (rival.nosReactionTimer ?? 0) + dt;
      if (rival.nosReactionTimer >= 0.4 - 1e-6) {
        rival.nosActive = true;
        rival.nosTimer = 1.5;
        rival.nosCooldown = 3.5;
        rival.nosReactionTimer = 0;
      }
    } else if (!playerNosActive) {
      rival.nosReactionTimer = 0;
    }

    if (rival.nosActive) {
      rival.nosTimer -= dt;
      if (rival.nosTimer <= 0) {
        rival.nosActive = false;
        rival.nosTimer = 0;
      }
    }
  }

  // Pre-compute bounds & 160px forward traffic sensor so obstacle dodge & yield stay smooth
  const preWorldY =
    playerTrackDistance !== undefined
      ? playerTrackDistance + (playerY - rival.y)
      : progress * stageDistanceMeters * 2.15;
  const preBounds = getEffectiveRoadBoundsAtWorldY(rival.stageId, preWorldY, progress, mirrorMode);
  const preAheadBounds = getEffectiveRoadBoundsAtWorldY(
    rival.stageId,
    preWorldY + 150,
    progress,
    mirrorMode
  );
  const preRoadHalf = ROAD_WIDTH / 2 + Math.min(preBounds.extraHalfWidth, preAheadBounds.extraHalfWidth);
  const preMaxHalf = getRacerSafeHalfOffset(preRoadHalf, rival.width);
  const playerRelAtPre = playerX - preBounds.center;

  const aheadTraffic = traffic.find(
    (c) =>
      !c.wrecked &&
      c.kind !== 'fuel_car' &&
      c.y < rival.y - 4 &&
      c.y >= rival.y - 160 &&
      Math.abs(c.roadOffsetX - rival.roadOffsetX) < (rival.width + c.width) * 0.5 + 8
  );

  let chosenDodgeOffset: number | null = null;
  if (aheadTraffic) {
    const candidateLanes = [0, 1, 2, 3]
      .map((l) => laneToRoadOffset(l))
      .filter((off) => Math.abs(off) <= preMaxHalf && Math.abs(off - rival.roadOffsetX) >= 16)
      .sort((a, b) => Math.abs(a - rival.roadOffsetX) - Math.abs(b - rival.roadOffsetX));

    for (const candOff of candidateLanes) {
      const blockedByTraffic = traffic.some(
        (o) =>
          !o.wrecked &&
          o.kind !== 'fuel_car' &&
          o.y < rival.y + 38 &&
          o.y >= rival.y - 165 &&
          Math.abs(o.roadOffsetX - candOff) < (rival.width + o.width) * 0.5 + 8
      );
      if (blockedByTraffic) continue;

      const blockedByPlayerLane =
        Math.abs(playerY - rival.y) < 58 && Math.abs(playerRelAtPre - candOff) < 32;
      const blockedMidPathByPlayer =
        Math.abs(playerY - rival.y) < 48 &&
        Math.sign(candOff - rival.roadOffsetX) === Math.sign(playerRelAtPre - rival.roadOffsetX) &&
        Math.abs(playerRelAtPre - rival.roadOffsetX) < Math.abs(candOff - rival.roadOffsetX) + 18;

      if (!blockedByPlayerLane && !blockedMidPathByPlayer) {
        chosenDodgeOffset = candOff;
        break;
      }
    }
    rival.yieldBehindTraffic = chosenDodgeOffset === null;
  } else {
    rival.yieldBehindTraffic = false;
  }

  // Independent HI racing pace (420..460 km/h by stage) or Counter-Nitro (460..482 km/h) + Revenge surge.
  // ZERO brake-lock or speed coupling to player's LO gear or crash recovery; ZERO 100m lead cap.
  let targetSpeed = rival.nosActive ? meta.nosBurstSpeedKmh : meta.maxSpeedKmh;
  if (inRevengeMode && !rival.nosActive) {
    targetSpeed += 14;
  }

  // Slow down smoothly only when all lanes within 160px are blocked by traffic
  if (rival.yieldBehindTraffic && aheadTraffic) {
    targetSpeed = Math.min(targetSpeed, Math.max(65, aheadTraffic.speedKmh * 0.88));
  }

  if ((rival.spinTimer ?? 0) > 0) {
    targetSpeed *= 0.86;
  }

  // 20% speed penalty for 0.8s after colliding with traffic
  const trafficSlowed = (rival.trafficSlowTimer ?? 0) > 0;
  if (trafficSlowed) {
    targetSpeed *= 0.8;
  }

  // Damage-based performance degradation (<50% HP: -5%, <25% HP: -12%)
  targetSpeed *= getRivalHpSpeedMultiplier(rival.hp, rival.maxHp);

  const accelRate = rival.nosActive ? 260 : rival.speedKmh < 320 ? 120 : 190;
  const decelRate = trafficSlowed || rival.yieldBehindTraffic ? 190 : 115;
  if (rival.speedKmh < targetSpeed) {
    rival.speedKmh = Math.min(targetSpeed, rival.speedKmh + accelRate * dt);
  } else {
    rival.speedKmh = Math.max(targetSpeed, rival.speedKmh - decelRate * dt);
  }

  // Advance rival distance freely along road
  const metersPerSec = (rival.speedKmh / 3.6) * DISTANCE_METERS_PER_KMH_FACTOR;
  rival.distanceMeters += metersPerSec * dt;
  rival.retreatingToDuelZone = false;
  if (rival.recoveryNosActive && rival.distanceMeters - playerDistanceMeters >= 0) {
    rival.recoveryNosActive = false;
    if (rival.nosTimer <= 0) {
      rival.nosActive = false;
    }
  }

  // Screen Y relative to player & road curve at rival's worldY (unified track meter-to-pixel scale)
  rival.y = playerY - (rival.distanceMeters - playerDistanceMeters) * TRACK_PX_PER_METER;
  const rivalWorldY =
    playerTrackDistance !== undefined
      ? playerTrackDistance + (playerY - rival.y)
      : progress * stageDistanceMeters * 2.15;
  const bounds = getEffectiveRoadBoundsAtWorldY(rival.stageId, rivalWorldY, progress, mirrorMode);
  const aheadBounds = getEffectiveRoadBoundsAtWorldY(
    rival.stageId,
    rivalWorldY + 150,
    progress,
    mirrorMode
  );

  // AI steering:
  // 1) 160px obstacle avoidance
  // 2) Active Overtake (never park behind player's rear bumper)
  // 3) Side-by-side racing line
  // 4) High-speed highway line with 1-car-width guardrail clearance & curve anticipation
  rival.aiTimer -= dt;
  const curRoadHalf = ROAD_WIDTH / 2 + bounds.extraHalfWidth;
  const aheadRoadHalf = ROAD_WIDTH / 2 + Math.min(bounds.extraHalfWidth, aheadBounds.extraHalfWidth);
  const maxHalf = getRacerSafeHalfOffset(aheadRoadHalf, rival.width);
  const physMaxHalf = Math.max(maxHalf, curRoadHalf - rival.width * 0.5 - 2);
  const playerRel = clamp(playerX - bounds.center, -maxHalf, maxHalf);
  const minPassGap = (rival.width + PLAYER_WIDTH) * 0.5 + 10; // ~33px clear lateral lane margin
  const isClosingBehindPlayer =
    rival.y > playerY + 12 &&
    rival.y <= playerY + 145 &&
    (Math.abs(rival.roadOffsetX - playerRel) < minPassGap ||
      Math.abs(rival.targetOffsetX - playerRel) < minPassGap);
  const isSideBySideForDoorBang =
    Math.abs(rival.y - playerY) < RIVAL_DOOR_BANG_RANGE_Y_PX &&
    !(rival.y > playerY + 12 && Math.abs(rival.roadOffsetX - playerRel) < minPassGap);

  if (aheadTraffic && chosenDodgeOffset !== null) {
    const clampedDodge = clamp(chosenDodgeOffset, -maxHalf, maxHalf);
    rival.targetOffsetX = clampedDodge;
    rival.signalDir = clampedDodge >= rival.roadOffsetX ? 1 : -1;
  } else if (rival.yieldBehindTraffic && aheadTraffic) {
    const dodgeDir = aheadTraffic.roadOffsetX >= 0 ? -1 : 1;
    rival.targetOffsetX = clamp(aheadTraffic.roadOffsetX + dodgeDir * 44, -maxHalf, maxHalf);
    rival.signalDir = 0;
  } else if (isClosingBehindPlayer) {
    // Active Overtake: pick a free lateral lane to pass player, never parking behind bumper
    const candidatePassOffsets = [0, 1, 2, 3]
      .map((l) => laneToRoadOffset(l))
      .filter((off) => {
        if (Math.abs(off) > maxHalf) return false;
        if (Math.abs(off - playerRel) < minPassGap) return false;
        const blocked = traffic.some(
          (o) =>
            !o.wrecked &&
            o.kind !== 'fuel_car' &&
            o.y < rival.y + 42 &&
            o.y >= rival.y - 165 &&
            Math.abs(o.roadOffsetX - off) < (rival.width + o.width) * 0.5 + 8
        );
        return !blocked;
      })
      .sort((a, b) => {
        if (rival.overtakeSide !== undefined) {
          const aMatch = Math.sign(a - playerRel) === rival.overtakeSide ? 0 : 1;
          const bMatch = Math.sign(b - playerRel) === rival.overtakeSide ? 0 : 1;
          if (aMatch !== bMatch) return aMatch - bMatch;
        }
        return Math.abs(a - rival.roadOffsetX) - Math.abs(b - rival.roadOffsetX);
      });

    let chosenPassOffset: number;
    if (candidatePassOffsets.length > 0) {
      chosenPassOffset = candidatePassOffsets[0];
    } else {
      const side: -1 | 1 =
        rival.overtakeSide ?? (Math.abs(rival.roadOffsetX - playerRel) >= 4
          ? rival.roadOffsetX >= playerRel
            ? 1
            : -1
          : playerRel >= 0
            ? -1
            : 1);
      chosenPassOffset = clamp(playerRel + side * minPassGap, -maxHalf, maxHalf);
    }

    rival.overtakeSide = chosenPassOffset >= playerRel ? 1 : -1;
    rival.targetOffsetX = clamp(chosenPassOffset, -maxHalf, maxHalf);
    rival.signalDir =
      Math.abs(rival.targetOffsetX - rival.roadOffsetX) > 4
        ? rival.targetOffsetX >= rival.roadOffsetX
          ? 1
          : -1
        : 0;
  } else if (isSideBySideForDoorBang) {
    rival.overtakeSide = undefined;
    rival.doorBangLungeTimer = 0;
    rival.revengeShuntActive = false;
    if (Math.abs(rival.targetOffsetX - rival.roadOffsetX) < 5) {
      rival.signalDir = 0;
    }
    if (rival.aiTimer <= 0) {
      rival.aiTimer = 0.22 + (1 - meta.aggressiveness) * 0.12;
      const sideSign = rival.roadOffsetX >= playerRel ? 1 : -1;
      rival.targetOffsetX = clamp(playerRel + sideSign * 28, -maxHalf, maxHalf);
    }
  } else {
    rival.overtakeSide = undefined;
    if (Math.abs(rival.targetOffsetX - rival.roadOffsetX) < 5) {
      rival.signalDir = 0;
    }
    if (rival.aiTimer <= 0) {
      rival.aiTimer = 0.25 + (1 - meta.aggressiveness) * 0.15;

      if (Math.abs(gapMeters) < 30 || inRevengeMode) {
        const trackedRel = (inRevengeMode ? playerX : (rival.trackedPlayerX ?? playerX)) - bounds.center;
        const closeFrontGuard = rival.y < playerY && playerY - rival.y < 52;
        if (closeFrontGuard && Math.abs(trackedRel - rival.roadOffsetX) < 34) {
          const contestSide = rival.roadOffsetX >= trackedRel ? 1 : -1;
          rival.targetOffsetX = clamp(trackedRel + contestSide * 30, -maxHalf, maxHalf);
        } else {
          rival.targetOffsetX = clamp(trackedRel, -maxHalf, maxHalf);
        }
      } else {
        const cruiseWave = Math.sin(rival.distanceMeters * 0.014) * (maxHalf * 0.65);
        rival.targetOffsetX = cruiseWave;
      }
    }
  }

  // Rule 2: Curve anticipation & <40px guardrail inward trajectory correction before impact
  const curveShift = aheadBounds.center - bounds.center;
  if (!aheadTraffic && Math.abs(curveShift) > 3) {
    const apexBias = Math.sign(curveShift) * Math.min(18, Math.abs(curveShift) * 0.45);
    rival.targetOffsetX = clamp(rival.targetOffsetX + apexBias, -maxHalf, maxHalf);
  }
  const distToWall = curRoadHalf - rival.width * 0.5 - Math.abs(rival.roadOffsetX);
  const correctingWall =
    distToWall < RACER_GUARDRAIL_AVOID_PX &&
    (rival.playerInterventionTimer ?? 0) <= 0 &&
    Math.abs(rival.lateralVx ?? 0) <= 25;
  if (correctingWall) {
    const inwardMax = Math.max(
      0,
      Math.min(maxHalf, curRoadHalf - rival.width * 0.5 - RACER_GUARDRAIL_AVOID_PX)
    );
    if (rival.roadOffsetX >= 0) {
      rival.targetOffsetX = Math.min(rival.targetOffsetX, inwardMax);
    } else {
      rival.targetOffsetX = Math.max(rival.targetOffsetX, -inwardMax);
    }
  }

  const prevOffset = rival.roadOffsetX;
  const latVx = rival.lateralVx ?? 0;
  const isLunging = (rival.doorBangLungeTimer ?? 0) > 0;
  const lateralRate =
    (isLunging
      ? 240 + meta.aggressiveness * 65 + (inRevengeMode ? 45 : 0)
      : 130 + meta.aggressiveness * 60 + (inRevengeMode ? 35 : 0)) *
    (correctingWall ? 1.35 : 1) *
    dt;

  if (Math.abs(latVx) > 25) {
    // Player/traffic knockback pushes rival laterally toward traffic/cones/guardrails
    rival.roadOffsetX += latVx * dt;
    rival.lateralVx = latVx * Math.max(0, 1 - dt * 2.8);
    rival.targetOffsetX = clamp(rival.roadOffsetX, -maxHalf, maxHalf);
    rival.roadOffsetX = clamp(rival.roadOffsetX, -physMaxHalf, physMaxHalf);
  } else {
    rival.lateralVx = 0;
    const dx = rival.targetOffsetX - rival.roadOffsetX;
    if (Math.abs(dx) <= lateralRate) {
      rival.roadOffsetX = rival.targetOffsetX;
    } else {
      rival.roadOffsetX += Math.sign(dx) * lateralRate;
    }
    rival.roadOffsetX = clamp(rival.roadOffsetX, -maxHalf, maxHalf);
  }

  rival.x = bounds.center + rival.roadOffsetX;
  const steerTarget = clamp((rival.roadOffsetX - prevOffset) / Math.max(0.01, lateralRate), -1, 1);
  rival.steerAngle += (steerTarget - rival.steerAngle) * Math.min(1, dt * 12);
}

export interface RivalEnvironmentImpactResult {
  extraDamage: number;
  impactKind: 'none' | 'guardrail' | 'truck' | 'traffic' | 'cone';
  impactX: number;
  impactY: number;
  lateralSpark?: boolean;
  isCriticalCombo?: boolean;
}

/**
 * Enforces solid AABB collision and lateral repulsion between the Rival Boss and ALL traffic vehicles
 * (zero no-clipping/ghosting):
 * - Rival's own unassisted traffic contact still pinball-launches civilian cars, but caps Rival self-damage at <=3 HP (2s cooldown).
 * - Player-launched Pinball cars OR Player shoving the Rival into traffic deal massive critical combo damage (25-35 HP).
 */
export function resolveRivalEnvironmentImpact(
  rival: RivalState,
  traffic: TrafficCar[],
  hazards: RoadHazard[],
  roadCenterAtRival: number,
  roadHalfWidth: number,
  carId: CarId = 'apex_gt96',
  options?: { playerNosActive?: boolean; percentScaling?: boolean; carProfile?: CarPhysicsProfile }
): RivalEnvironmentImpactResult {
  if (rival.destroyed) {
    return { extraDamage: 0, impactKind: 'none', impactX: rival.x, impactY: rival.y };
  }

  const dmgMult = options?.carProfile?.takedownDamageMult ?? CAR_SPECS[carId]?.physics.takedownDamageMult ?? 1;
  const maxHalf = roadHalfWidth - rival.width * 0.5 - 2;
  const isShoved =
    (rival.playerInterventionTimer ?? 0) > 0 ||
    Math.abs(rival.lateralVx ?? 0) > 65 ||
    rival.shoveCooldown > 0;
  let result: RivalEnvironmentImpactResult = {
    extraDamage: 0,
    impactKind: 'none',
    impactX: rival.x,
    impactY: rival.y,
    lateralSpark: false,
    isCriticalCombo: false,
  };

  // 1. Guardrail boundary clamp & shove impact damage (Rule 1: max 15% maxHp, 1.5s protection, no 1-hit kill)
  if (Math.abs(rival.roadOffsetX) > maxHalf) {
    const hitSign = Math.sign(rival.roadOffsetX);
    const latSpeed = Math.abs(rival.lateralVx ?? 0);
    rival.roadOffsetX = hitSign * maxHalf;
    rival.x = roadCenterAtRival + rival.roadOffsetX;
    rival.lateralVx = -hitSign * Math.max(80, Math.min(110, latSpeed * 0.45));

    const wallCd = physicsWallSlamCooldownMap.get(rival) ?? 0;
    if (isShoved && latSpeed > 55 && wallCd <= 0) {
      let extraDamage = Math.max(1, Math.round(rival.maxHp * RACER_WALL_SLAM_MAX_HP_RATIO));
      if (rival.hp >= rival.maxHp && extraDamage >= rival.hp) {
        extraDamage = Math.max(0, rival.hp - 1);
      }
      rival.hp = Math.max(0, rival.hp - extraDamage);
      rival.hitFlashTimer = 0.28;
      rival.lastTakedownCause = 'wall';
      physicsWallSlamCooldownMap.set(rival, RACER_WALL_SLAM_COOLDOWN_SEC);
      result = {
        extraDamage,
        impactKind: 'guardrail',
        impactX: rival.x + hitSign * 8,
        impactY: rival.y,
        lateralSpark: true,
        isCriticalCombo: false,
      };
    }
  }

  // 2. Always-on rigid AABB collision + lateral repulsion vs ALL traffic cars & trucks (zero ghosting)
  for (let i = 0; i < traffic.length; i++) {
    const car = traffic[i];
    if (car.wrecked || car.kind === 'fuel_car') continue;
    const dx = rival.roadOffsetX - car.roadOffsetX;
    const dy = rival.y - car.y;
    const minDx = (rival.width + car.width) * 0.5;
    const minDy = (rival.height + car.height) * 0.5;
    const overlapX = minDx - Math.abs(dx);
    const overlapY = minDy - Math.abs(dy);

    if (overlapX > 0 && overlapY > 0) {
      const sepDir: -1 | 1 = dx >= 0 ? 1 : -1;
      const isTruck = car.kind === 'truck';
      const isCivilian = car.kind === 'yellow' || car.kind === 'blue';
      const carMaxHalf = roadHalfWidth - car.width * 0.5 - 2;

      const isPlayerPinballCar = Boolean(
        car.pinballLaunched &&
          ((car.playerPinballTimer ?? 0) > 0 || (car.shovedByPlayerTimer ?? 0) > 0)
      );
      const isRivalShovedByPlayer =
        (rival.playerInterventionTimer ?? 0) > 0 ||
        rival.shoveCooldown > 0 ||
        Math.abs(rival.lateralVx ?? 0) > 65;
      const isPlayerCombo = isPlayerPinballCar || isRivalShovedByPlayer;

      const isLateralContact =
        Math.abs(dy) < minDy * 0.35 ||
        (Math.abs(dx) >= minDx * 0.42 && overlapX <= overlapY);

      if (isLateralContact) {
        const totalSep = overlapX + 2;
        const carShare = isTruck ? 0.3 : 0.5;
        const prevCarOff = car.roadOffsetX;
        car.roadOffsetX = clamp(car.roadOffsetX - sepDir * totalSep * carShare, -carMaxHalf, carMaxHalf);
        const movedCar = Math.abs(car.roadOffsetX - prevCarOff);
        const remSep = Math.max(0, totalSep - movedCar);

        const prevRivalOff = rival.roadOffsetX;
        rival.roadOffsetX = clamp(rival.roadOffsetX + sepDir * remSep, -maxHalf, maxHalf);
        const movedRival = Math.abs(rival.roadOffsetX - prevRivalOff);
        if (movedRival < remSep) {
          car.roadOffsetX = clamp(
            car.roadOffsetX - sepDir * (remSep - movedRival),
            -carMaxHalf,
            carMaxHalf
          );
        }

        // Keep Rival self-rebound <= 60 so Rival's own bounce never spoofs isShoved on the next car
        rival.lateralVx = sepDir * (isPlayerCombo ? 115 : 58);
        car.lateralVx = -sepDir * (isTruck ? 70 : 185);
        car.spinTimer = isTruck ? 0.24 : 0.95;
        car.spinDir = (-sepDir) as SkidDirection;
      } else {
        // Vertical bumper contact: separate outside AABB vertically and nudge laterally so no-clipping never happens
        const pushSignY = dy >= 0 ? 1 : -1;
        rival.y = car.y + pushSignY * (minDy + 1);
        rival.distanceMeters += (-pushSignY * (overlapY + 1)) / TRACK_PX_PER_METER;
        rival.roadOffsetX = clamp(rival.roadOffsetX + sepDir * 6, -maxHalf, maxHalf);
        car.roadOffsetX = clamp(car.roadOffsetX - sepDir * 5, -carMaxHalf, carMaxHalf);
        if (dy >= 0) {
          rival.speedKmh = Math.min(rival.speedKmh, Math.max(70, car.speedKmh));
        }
      }

      // Struck civilian cars always launch forward & sideways spinning (Pinball traffic chaos continues),
      // without granting player ownership if the Rival hit them on its own.
      if (isCivilian) {
        const prevPlayerPinball = car.playerPinballTimer ?? 0;
        const prevShovedByPlayer = car.shovedByPlayerTimer ?? 0;
        car.pinballLaunched = true;
        car.spinAngle = car.spinAngle ?? 0;
        car.spinTimer = Math.max(car.spinTimer ?? 0, 0.95);
        car.spinDir = (-sepDir) as SkidDirection;
        car.lateralVx = -sepDir * clamp(Math.abs(car.lateralVx ?? 0) || 180, 165, 250);
        car.speedKmh = isPlayerPinballCar
          ? Math.max(125, car.speedKmh * 0.72)
          : clamp(Math.max(car.speedKmh + 145, rival.speedKmh * 1.05, 290), 260, 480);
        car.changingLane = false;
        car.signalDir = 0;
        if (!isPlayerCombo) {
          car.playerPinballTimer = 0;
          car.shovedByPlayerTimer = 0;
        } else {
          car.playerPinballTimer = prevPlayerPinball;
          car.shovedByPlayerTimer = prevShovedByPlayer;
        }
      }

      rival.x = roadCenterAtRival + rival.roadOffsetX;
      car.x = roadCenterAtRival + car.roadOffsetX;
      result.lateralSpark = true;
      result.impactX = (rival.x + car.x) * 0.5;
      result.impactY = (rival.y + car.y) * 0.5;

      if (result.extraDamage === 0) {
        if (isPlayerCombo && (rival.comboCooldown ?? 0) <= 0) {
          let extraDamage: number;
          if (options?.playerNosActive) {
            extraDamage = Math.max(1, Math.round(rival.maxHp * 0.35));
          } else if (options?.percentScaling) {
            const slamPct = isTruck ? 0.35 : 0.3;
            extraDamage = Math.max(1, Math.round(rival.maxHp * slamPct * Math.min(1.18, dmgMult)));
          } else {
            const rawCombo =
              (isTruck ? 31 : 27) +
              (isPlayerPinballCar ? 2 : 0) +
              (dmgMult > 1 ? 4 : 0);
            extraDamage = clamp(Math.round(rawCombo), 25, 35);
          }
          if (rival.hp >= rival.maxHp && extraDamage >= rival.hp) {
            extraDamage = Math.max(0, rival.hp - 1);
          }
          rival.hp = Math.max(0, rival.hp - extraDamage);
          rival.hitFlashTimer = 0.34;
          rival.shoveCooldown = 0;
          rival.comboCooldown = COMBAT_HIT_COOLDOWN_SEC;
          rival.trafficCooldown = Math.max(rival.trafficCooldown ?? 0, COMBAT_HIT_COOLDOWN_SEC);
          rival.trafficSlowTimer = 0.85;
          rival.speedKmh = Math.max(60, rival.speedKmh * 0.78);
          rival.lastTakedownCause = 'traffic';
          rival.revengeTimer = RIVAL_REVENGE_DURATION_SEC;
          car.playerPinballTimer = 0;
          car.shovedByPlayerTimer = 0;

          result = {
            extraDamage,
            impactKind: isTruck ? 'truck' : 'traffic',
            impactX: (rival.x + car.x) * 0.5,
            impactY: (rival.y + car.y) * 0.5,
            lateralSpark: true,
            isCriticalCombo: true,
          };
        } else if (!isPlayerCombo && (rival.trafficCooldown ?? 0) <= 0) {
          // Rival's own unassisted collision: max 3 HP damage with 2s cooldown so Rival never self-destructs
          const extraDamage = isTruck ? 3 : 2;
          rival.hp = Math.max(0, rival.hp - extraDamage);
          rival.hitFlashTimer = 0.18;
          rival.trafficCooldown = 2.0;
          rival.trafficSlowTimer = 0.8;
          rival.speedKmh = Math.max(60, rival.speedKmh * 0.8);

          result = {
            extraDamage,
            impactKind: isTruck ? 'truck' : 'traffic',
            impactX: (rival.x + car.x) * 0.5,
            impactY: (rival.y + car.y) * 0.5,
            lateralSpark: true,
            isCriticalCombo: false,
          };
        }
      }
    }
  }

  if (result.extraDamage > 0 || !isShoved) {
    return result;
  }

  // 3. Rival shoved into Cone barriers
  for (let i = 0; i < hazards.length; i++) {
    const h = hazards[i];
    if (h.active === false || h.triggered || h.tossed || h.kind !== 'cone') continue;
    if (
      Math.abs(rival.roadOffsetX - h.roadOffsetX) < (rival.width + h.width * CONE_HITBOX_SCALE) * 0.5 &&
      Math.abs(rival.y - h.y) < (rival.height + h.height * CONE_HITBOX_SCALE) * 0.5
    ) {
      const side: -1 | 1 = h.roadOffsetX >= rival.roadOffsetX ? 1 : -1;
      h.active = false;
      h.tossed = true;
      h.triggered = true;
      h.vx = side * 165;
      h.vy = -85;
      h.spinAngle = 0;

      const extraDamage = Math.round(9 * dmgMult);
      rival.hp = Math.max(0, rival.hp - extraDamage);
      rival.hitFlashTimer = 0.24;
      rival.shoveCooldown = 0;
      return {
        extraDamage,
        impactKind: 'cone',
        impactX: h.x,
        impactY: h.y,
        lateralSpark: true,
        isCriticalCombo: false,
      };
    }
  }

  return { extraDamage: 0, impactKind: 'none', impactX: rival.x, impactY: rival.y };
}

export type RivalCollisionOutcome =
  | 'none'
  | 'side_slam'
  | 'rear_ram'
  | 'rival_shove'
  | 'pit_maneuver';

export interface RivalCollisionResult {
  outcome: RivalCollisionOutcome;
  damage: number;
  playerDamage: number;
  playerSkidDir: SkidDirection;
  playerRecoilVx: number;
  rivalPushX: number;
  rivalLateralVx: number;
  retainedSpeedKmh: number;
  pitManeuver?: boolean;
  revengeShunt?: boolean;
  playerPitFishtail?: boolean;
}

export function resolveRivalCollision(
  player: Pick<PlayerState, 'x' | 'y' | 'speedKmh' | 'nosActive' | 'crashTimer'> &
    Partial<
      Pick<PlayerState, 'pitFishtailTimer' | 'pitFishtailDir' | 'pitFishtailPhase' | 'steerMomentumVx'>
    >,
  rival: RivalState,
  _carId: CarId = 'apex_gt96',
  playerMaxHp = 200,
  _carProfileOverride?: CarPhysicsProfile
): RivalCollisionResult {
  RIVAL_COLLISION_RESULT.outcome = 'none';
  RIVAL_COLLISION_RESULT.damage = 0;
  RIVAL_COLLISION_RESULT.playerDamage = 0;
  RIVAL_COLLISION_RESULT.playerSkidDir = 0;
  RIVAL_COLLISION_RESULT.playerRecoilVx = 0;
  RIVAL_COLLISION_RESULT.rivalPushX = 0;
  RIVAL_COLLISION_RESULT.rivalLateralVx = 0;
  RIVAL_COLLISION_RESULT.retainedSpeedKmh = player.speedKmh;
  RIVAL_COLLISION_RESULT.pitManeuver = false;
  RIVAL_COLLISION_RESULT.revengeShunt = false;
  RIVAL_COLLISION_RESULT.playerPitFishtail = false;

  if (rival.destroyed || player.crashTimer > 0 || rival.hitCooldown > 0) {
    return RIVAL_COLLISION_RESULT;
  }

  const pHalfW = PLAYER_WIDTH / 2 - 1;
  const pHalfH = PLAYER_HEIGHT / 2 - 1;
  const rHalfW = rival.width / 2 - 1;
  const rHalfH = rival.height / 2 - 1;

  const dx = player.x - rival.x;
  const dy = player.y - rival.y;
  const overlapX = pHalfW + rHalfW - Math.abs(dx);
  const overlapY = pHalfH + rHalfH - Math.abs(dy);

  if (overlapX <= 0 || overlapY <= 0) {
    return RIVAL_COLLISION_RESULT;
  }

  // Symmetric player x racer contact: both lose 8% speed (0.5s in engine) and 2% of own maxHp, equal separation
  const pushSign: -1 | 1 = dx >= 0 ? -1 : 1;
  const rivalDamage = Math.max(1, Math.round(rival.maxHp * 0.02));
  const playerDamage = Math.max(1, Math.round(playerMaxHp * 0.02));

  RIVAL_COLLISION_RESULT.outcome = 'side_slam';
  RIVAL_COLLISION_RESULT.damage = rivalDamage;
  RIVAL_COLLISION_RESULT.playerDamage = playerDamage;
  RIVAL_COLLISION_RESULT.playerSkidDir = 0;
  RIVAL_COLLISION_RESULT.playerRecoilVx = -pushSign * 95;
  RIVAL_COLLISION_RESULT.rivalPushX = pushSign * 4;
  RIVAL_COLLISION_RESULT.rivalLateralVx = pushSign * 95;
  RIVAL_COLLISION_RESULT.retainedSpeedKmh = Math.max(45, player.speedKmh * 0.92);
  RIVAL_COLLISION_RESULT.pitManeuver = false;
  RIVAL_COLLISION_RESULT.revengeShunt = false;
  RIVAL_COLLISION_RESULT.playerPitFishtail = false;
  return RIVAL_COLLISION_RESULT;
}

export interface DoorGrindResult {
  grinding: boolean;
  sparkX: number;
  sparkY: number;
  playerChipDamage: number;
  targetChipDamage: number;
  pushSign: -1 | 1;
}

/**
 * Resolves continuous lateral Door-Grinding between Player and Rival/Nemesis:
 * maintains mutual push resistance, emits metallic spark coordinates, and chips HP until yield or guardrail.
 */
export function stepDoorGrinding(params: {
  playerX: number;
  playerY: number;
  targetX: number;
  targetY: number;
  targetWidth: number;
  playerSteerInput: -1 | 0 | 1;
  targetSteerInput?: number;
  dt: number;
  carId?: CarId;
  carProfile?: CarPhysicsProfile;
}): DoorGrindResult {
  const dx = params.playerX - params.targetX;
  const dy = Math.abs(params.playerY - params.targetY);
  const touchThreshold = (PLAYER_WIDTH + params.targetWidth) * 0.5 + 3.5;

  if (dy > DOOR_GRIND_RANGE_Y_PX || Math.abs(dx) > touchThreshold) {
    DOOR_GRIND_RESULT.grinding = false;
    DOOR_GRIND_RESULT.sparkX = 0;
    DOOR_GRIND_RESULT.sparkY = 0;
    DOOR_GRIND_RESULT.playerChipDamage = 0;
    DOOR_GRIND_RESULT.targetChipDamage = 0;
    DOOR_GRIND_RESULT.pushSign = 1;
    return DOOR_GRIND_RESULT;
  }

  const pushSign: -1 | 1 = dx >= 0 ? -1 : 1; // direction from player toward target
  DOOR_GRIND_RESULT.grinding = true;
  DOOR_GRIND_RESULT.sparkX = (params.playerX + params.targetX) * 0.5;
  DOOR_GRIND_RESULT.sparkY = (params.playerY + params.targetY) * 0.5;
  // Zero continuous HP damage during prolonged lateral friction (speed-only penalty handled in engine)
  DOOR_GRIND_RESULT.playerChipDamage = 0;
  DOOR_GRIND_RESULT.targetChipDamage = 0;
  DOOR_GRIND_RESULT.pushSign = pushSign;
  return DOOR_GRIND_RESULT;
}

/**
 * Enforces immediate solid physical separation on X (or Y on dead-center rear bumps) between Player and Rival,
 * strictly inside asphalt bounds, even while hitCooldown is active (zero sprite overlap / no-clipping).
 */
export function separatePlayerVsRival(
  player: Pick<PlayerState, 'x' | 'y' | 'crashTimer'>,
  rival: RivalState,
  roadCenter: number,
  roadHalfWidth: number,
  playerLeftEdge: number,
  playerRightEdge: number
): boolean {
  if (rival.destroyed || player.crashTimer > 0) return false;

  const pHalfW = PLAYER_WIDTH * 0.5 - 2;
  const pHalfH = PLAYER_HEIGHT * 0.5 - 2;
  const rHalfW = rival.width * 0.5 - 1;
  const rHalfH = rival.height * 0.5 - 2;

  const dx = player.x - rival.x;
  const dy = player.y - rival.y;
  const overlapX = pHalfW + rHalfW - Math.abs(dx);
  const overlapY = pHalfH + rHalfH - Math.abs(dy);
  if (overlapX <= 0 || overlapY <= 0) return false;

  const rivalMaxHalf = roadHalfWidth - rival.width * 0.5 - 2;
  const isLateral = Math.abs(dy) < (pHalfH + rHalfH) * 0.72 || overlapX <= overlapY;

  if (isLateral) {
    const pushDir: -1 | 1 = dx >= 0 ? 1 : -1;
    const totalSep = overlapX + 1.5;

    const prevRivalOff = rival.roadOffsetX;
    rival.roadOffsetX = clamp(rival.roadOffsetX - pushDir * totalSep * 0.5, -rivalMaxHalf, rivalMaxHalf);
    const movedRival = Math.abs(rival.roadOffsetX - prevRivalOff);
    const remSep = Math.max(0, totalSep - movedRival);

    const safeMinX = Math.min(playerRightEdge, playerLeftEdge + 2);
    const safeMaxX = Math.max(safeMinX, playerRightEdge - 2);
    const prevPlayerX = player.x;
    player.x = clamp(player.x + pushDir * remSep, safeMinX, safeMaxX);
    const movedPlayer = Math.abs(player.x - prevPlayerX);
    if (movedPlayer < remSep) {
      rival.roadOffsetX = clamp(
        rival.roadOffsetX - pushDir * (remSep - movedPlayer),
        -rivalMaxHalf,
        rivalMaxHalf
      );
    }
    rival.x = roadCenter + rival.roadOffsetX;
  } else {
    const signY = dy >= 0 ? 1 : -1;
    const pushMeters = (overlapY + 1) / TRACK_PX_PER_METER;
    rival.distanceMeters += signY * pushMeters;
    rival.y = player.y - signY * (pHalfH + rHalfH + 1);
  }
  return true;
}

/**
 * Enforces immediate solid physical separation on X (or Y on dead-center rear bumps) between Player and Nemesis.
 */
export function separatePlayerVsNemesis(
  player: Pick<PlayerState, 'x' | 'y' | 'crashTimer'>,
  nemesis: NemesisState,
  roadCenter: number,
  roadHalfWidth: number,
  playerLeftEdge: number,
  playerRightEdge: number
): boolean {
  if (
    nemesis.phase !== 'duel' ||
    nemesis.isNeutralized ||
    defeatedNemesisPermanentSet.has(nemesis) ||
    (nemesis.hp !== undefined && nemesis.hp <= 0) ||
    player.crashTimer > 0
  ) {
    return false;
  }

  const pHalfW = PLAYER_WIDTH * 0.5 - 2;
  const pHalfH = PLAYER_HEIGHT * 0.5 - 2;
  const nHalfW = 11;
  const nHalfH = 16;

  const dx = player.x - nemesis.x;
  const dy = player.y - nemesis.y;
  const overlapX = pHalfW + nHalfW - Math.abs(dx);
  const overlapY = pHalfH + nHalfH - Math.abs(dy);
  if (overlapX <= 0 || overlapY <= 0) return false;

  const nemMaxHalf = Math.max(24, roadHalfWidth - 14);
  const isLateral = Math.abs(dy) < (pHalfH + nHalfH) * 0.72 || overlapX <= overlapY;
  if (isLateral) {
    const pushDir: -1 | 1 = dx >= 0 ? 1 : -1;
    const totalSep = overlapX + 1.5;

    const prevOff = nemesis.roadOffsetX;
    nemesis.roadOffsetX = clamp(nemesis.roadOffsetX - pushDir * totalSep * 0.5, -nemMaxHalf, nemMaxHalf);
    const movedNem = Math.abs(nemesis.roadOffsetX - prevOff);
    const remSep = Math.max(0, totalSep - movedNem);

    const prevPlayerX = player.x;
    player.x = clamp(player.x + pushDir * remSep, playerLeftEdge, playerRightEdge);
    const movedPlayer = Math.abs(player.x - prevPlayerX);
    if (movedPlayer < remSep) {
      nemesis.roadOffsetX = clamp(
        nemesis.roadOffsetX - pushDir * (remSep - movedPlayer),
        -nemMaxHalf,
        nemMaxHalf
      );
    }
    nemesis.x = roadCenter + nemesis.roadOffsetX;
  } else {
    const signY = dy >= 0 ? 1 : -1;
    nemesis.y = clamp(player.y - signY * (pHalfH + nHalfH + 1), 70, player.y + 82);
  }
  return true;
}

/**
 * Enforces immediate solid physical separation on X (or Y on dead-center rear bumps) between Player and Police,
 * strictly inside asphalt bounds, even while hitCooldown is active (zero sprite overlap / no-clipping).
 */
export function separatePlayerVsPolice(
  player: Pick<PlayerState, 'x' | 'y' | 'crashTimer'>,
  car: TrafficCar,
  roadCenter: number,
  roadHalfWidth: number,
  playerLeftEdge: number,
  playerRightEdge: number
): boolean {
  // Commit reconciled HP & exact 0.30s same-pair hitCooldown immediately after resolvePoliceCollision
  if (car.kind === 'police' && car.pendingTrueHp !== undefined) {
    if (!car.wrecked) {
      car.hp = car.pendingTrueHp;
    }
    car.pendingTrueHp = undefined;
    car.hitCooldown = Math.max(car.hitCooldown ?? 0, VEHICLE_PAIR_HIT_COOLDOWN_SEC);
  }

  if (car.kind !== 'police' || car.wrecked || player.crashTimer > 0) return false;

  const pHalfW = PLAYER_WIDTH * 0.5 - 2;
  const pHalfH = PLAYER_HEIGHT * 0.5 - 2;
  const cHalfW = car.width * 0.5 - 1;
  const cHalfH = car.height * 0.5 - 2;

  const dx = player.x - car.x;
  const dy = player.y - car.y;
  const overlapX = pHalfW + cHalfW - Math.abs(dx);
  const overlapY = pHalfH + cHalfH - Math.abs(dy);
  if (overlapX <= 0 || overlapY <= 0) return false;

  const carMaxHalf = roadHalfWidth - car.width * 0.5 - 2;
  const isLateral = Math.abs(dy) < (pHalfH + cHalfH) * 0.72 || overlapX <= overlapY;

  if (isLateral) {
    const pushDir: -1 | 1 = dx >= 0 ? 1 : -1;
    const totalSep = overlapX + 1.5;
    // Mass-weighted separation: SWAT SUV (1.65) yields less than Standard Cruiser (1.0)
    const policeMass = car.combatMass ?? getPoliceCombatMass(car.policeTier);
    const carShare = clamp(1.0 / (1.0 + policeMass * 0.72), 0.34, 0.62);

    const prevCarOff = car.roadOffsetX;
    car.roadOffsetX = clamp(car.roadOffsetX - pushDir * totalSep * carShare, -carMaxHalf, carMaxHalf);
    const movedCar = Math.abs(car.roadOffsetX - prevCarOff);
    const remSep = Math.max(0, totalSep - movedCar);

    const prevPlayerX = player.x;
    player.x = clamp(player.x + pushDir * remSep, playerLeftEdge, playerRightEdge);
    const movedPlayer = Math.abs(player.x - prevPlayerX);
    if (movedPlayer < remSep) {
      car.roadOffsetX = clamp(
        car.roadOffsetX - pushDir * (remSep - movedPlayer),
        -carMaxHalf,
        carMaxHalf
      );
    }
    car.x = roadCenter + car.roadOffsetX;
  } else {
    const signY = dy >= 0 ? 1 : -1;
    car.y = player.y - signY * (pHalfH + cHalfH + 1);
  }
  return true;
}

// ==================== EVENTO ALEATÓRIO: NÊMESIS NA PISTA ====================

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

/**
 * Scans all 4 lanes to pick a clean spawn offset at least 220px clear of any vehicle.
 */
export function findCleanNemesisSpawnOffset(
  traffic: Pick<TrafficCar, 'y' | 'roadOffsetX' | 'width' | 'wrecked'>[],
  extraHalfWidth: number,
  spawnY: number,
  preferredSide: -1 | 1
): { roadOffsetX: number; spawnY: number } {
  const halfLimit = getRacerSafeHalfOffset(ROAD_WIDTH / 2 + extraHalfWidth, 24);
  const preferredOffset = preferredSide * Math.min(54, halfLimit);
  const candidateLanes = [0, 1, 2, 3]
    .map((l) => clamp(laneToRoadOffset(l), -halfLimit, halfLimit))
    .sort((a, b) => Math.abs(a - preferredOffset) - Math.abs(b - preferredOffset));

  let bestOffset = candidateLanes[0] ?? clamp(preferredOffset, -halfLimit, halfLimit);
  let bestMinDist = -1;

  for (const candOff of candidateLanes) {
    let minVerticalDist = 9999;
    for (let i = 0; i < traffic.length; i++) {
      const c = traffic[i];
      if (c.wrecked) continue;
      if (Math.abs(c.roadOffsetX - candOff) < c.width * 0.5 + 24) {
        minVerticalDist = Math.min(minVerticalDist, Math.abs(c.y - spawnY));
      }
    }
    if (minVerticalDist >= NEMESIS_SAFE_SPAWN_CLEARANCE_PX) {
      return { roadOffsetX: candOff, spawnY };
    }
    if (minVerticalDist > bestMinDist) {
      bestMinDist = minVerticalDist;
      bestOffset = candOff;
    }
  }

  // Fallback: keep off-screen ahead spawn strictly ahead & off-screen; otherwise push below lowest blocker
  let highestBlockerY = 9999;
  let lowestBlockerY = -9999;
  for (let i = 0; i < traffic.length; i++) {
    const c = traffic[i];
    if (c.wrecked) continue;
    if (Math.abs(c.roadOffsetX - bestOffset) < c.width * 0.5 + 24) {
      if (c.y < highestBlockerY) highestBlockerY = c.y;
      if (c.y > lowestBlockerY) lowestBlockerY = c.y;
    }
  }
  const adjustedY =
    spawnY < 0
      ? highestBlockerY < 9000
        ? Math.min(spawnY, highestBlockerY - NEMESIS_SAFE_SPAWN_CLEARANCE_PX - 8)
        : spawnY
      : lowestBlockerY > -9000
        ? Math.max(spawnY, lowestBlockerY + NEMESIS_SAFE_SPAWN_CLEARANCE_PX + 8)
        : spawnY;
  return { roadOffsetX: bestOffset, spawnY: adjustedY };
}

export interface NemesisStepResult {
  triggerWarning: boolean;
  enteredTrack: boolean;
  nemesisDefeated: boolean;
  playerSkidDir: SkidDirection;
  playerHitSpark: boolean;
  hitDamage: number;
  playerDamage: number;
  retainedSpeedKmh: number | null;
  playerRecoilVx: number;
  nemesisCrashX: number;
  nemesisCrashY: number;
  startedSideRamTelegraph: boolean;
  launchedSideRam: boolean;
  trafficMissileHit: boolean;
  knockedTraffic: boolean;
  wallSlamImpact: boolean;
  takedownCause?: TakedownFlavor;
  playerPitFishtail?: boolean;
}

export function stepNemesisState(
  nemesis: NemesisState,
  player: Pick<PlayerState, 'x' | 'y' | 'speedKmh' | 'fuel' | 'crashTimer' | 'skidDir'> &
    Partial<
      Pick<
        PlayerState,
        'nosActive' | 'pitFishtailTimer' | 'pitFishtailDir' | 'pitFishtailPhase' | 'steerMomentumVx'
      >
    >,
  playerSteerInput: -1 | 0 | 1,
  bounds: Pick<RoadBounds, 'left' | 'right' | 'center' | 'extraHalfWidth'>,
  traffic: TrafficCar[],
  hazards: RoadHazard[],
  dt: number,
  carId: CarId = 'apex_gt96',
  options?: {
    duelDurationSec?: number;
    strikeDamage?: number;
    bonusBoss?: BonusBossConfig;
    hitCooldownSec?: number;
    playerHitCooldownSec?: number;
    playerMaxHp?: number;
    carProfile?: CarPhysicsProfile;
    stageProgress?: number;
  }
): NemesisStepResult {
  const bonusBoss = options?.bonusBoss;
  const duelDurationSec = bonusBoss?.duelDurationSec ?? options?.duelDurationSec ?? NEMESIS_DUEL_SECONDS;
  const bossMaxHp = bonusBoss?.maxHp ?? NEMESIS_MAX_HP;
  const bossRamInterval = bonusBoss?.sideRamCooldownSec ?? NEMESIS_SIDE_RAM_INTERVAL_SEC;
  const triggerStreakSec = bonusBoss ? 2.5 : NEMESIS_STREAK_SECONDS;
  const result = NEMESIS_STEP_RESULT;
  result.triggerWarning = false;
  result.enteredTrack = false;
  result.nemesisDefeated = false;
  result.playerSkidDir = 0;
  result.playerHitSpark = false;
  result.hitDamage = 0;
  result.playerDamage = 0;
  result.retainedSpeedKmh = null;
  result.playerRecoilVx = 0;
  result.nemesisCrashX = nemesis.x;
  result.nemesisCrashY = nemesis.y;
  result.startedSideRamTelegraph = false;
  result.launchedSideRam = false;
  result.trafficMissileHit = false;
  result.knockedTraffic = false;
  result.wallSlamImpact = false;
  result.takedownCause = undefined;
  result.playerPitFishtail = false;

  stepPhysicsWallSlamCooldown(nemesis, dt);
  const envStageCd = nemesisEnvStageCooldownMap.get(nemesis);
  if (envStageCd !== undefined && envStageCd > 0) {
    const nextCd = envStageCd - Math.max(0, Math.min(0.1, dt));
    nemesisEnvStageCooldownMap.set(nemesis, nextCd > 0 ? nextCd : 0);
  }

  // Rule 5: Após o K.O. / spin-out, a Nemesis nunca volta para a corrida e seu rótulo/barra de HP desaparecem
  const nemesisSpinCarrier = nemesis as NemesisState & { spinTimer?: number };
  const nemesisKnockedOut =
    Boolean(nemesis.isNeutralized) ||
    defeatedNemesisPermanentSet.has(nemesis) ||
    (nemesis.triggeredThisStage && nemesis.hp !== undefined && nemesis.hp <= 0);
  if (nemesisKnockedOut) {
    finalizeDefeatedNemesis(nemesis);
    if ((nemesisSpinCarrier.spinTimer ?? 0) <= 0) {
      nemesis.y = Math.max(nemesis.y + 420 * dt, CANVAS_H + 180);
      nemesis.vx = 0;
      nemesis.vy = 0;
    }
    return result;
  }

  if (nemesis.phase === 'done') {
    return result;
  }

  if (nemesis.phase === 'idle') {
    if (nemesis.triggeredThisStage) return result;
    if (
      player.crashTimer > 0 ||
      (!bonusBoss && player.speedKmh <= NEMESIS_MIN_SPEED_KMH) ||
      (bonusBoss && player.speedKmh < 120)
    ) {
      nemesis.streakSeconds = 0;
      return result;
    }
    nemesis.streakSeconds += dt;
    if (nemesis.streakSeconds >= triggerStreakSec) {
      nemesis.triggeredThisStage = true;
      nemesis.phase = 'warning';
      nemesis.timer = NEMESIS_WARNING_SECONDS;
      nemesis.entrySide = player.x >= bounds.center ? -1 : 1;
      if (bonusBoss) {
        nemesis.bossName = bonusBoss.name;
        nemesis.bossCarId = bonusBoss.carId;
        nemesis.maxHp = bossMaxHp;
        nemesis.hp = bossMaxHp;
      }
      result.triggerWarning = true;
    }
    return result;
  }

  if (nemesis.phase === 'warning') {
    nemesis.timer -= dt;
    if (nemesis.timer <= 0) {
      // Nemesis spawns ~160m ahead of player on the unified track meter-to-pixel scale
      const aheadMeters = Math.max(
        140,
        Math.min(185, ((Math.max(120, player.speedKmh) / 3.6) * DISTANCE_METERS_PER_KMH_FACTOR) * 2.2)
      );
      const aheadDistPx = Math.round(aheadMeters * TRACK_PX_PER_METER);
      const spawnAheadY = Math.min(-52, player.y - aheadDistPx);
      const cleanSlot = findCleanNemesisSpawnOffset(
        traffic,
        bounds.extraHalfWidth,
        spawnAheadY,
        nemesis.entrySide
      );
      nemesis.phase = 'duel';
      nemesis.timer = duelDurationSec;
      nemesis.roadOffsetX = cleanSlot.roadOffsetX;
      nemesis.x = bounds.center + nemesis.roadOffsetX;
      nemesis.y = cleanSlot.spawnY;
      nemesis.vx = 0;
      nemesis.vy = 0;
      nemesis.hp = bossMaxHp;
      nemesis.maxHp = bossMaxHp;
      if (bonusBoss) {
        nemesis.bossName = bonusBoss.name;
        nemesis.bossCarId = bonusBoss.carId;
      }
      nemesis.hitCooldown = 0;
      nemesis.playerHitCooldown = 0;
      nemesis.shoveCooldown = 0.5;
      nemesis.bumpFlashTimer = 0;
      nemesis.sideRamCooldown = bossRamInterval;
      nemesis.sideRamTelegraphTimer = 0;
      nemesis.sideRamLungeTimer = 0;
      nemesis.hitPlayerRecentlyTimer = 0;
      nemesis.lastTakedownCause = undefined;
      nemesisPrevRoadCenterMap.set(nemesis, bounds.center);
      result.enteredTrack = true;
    }
    return result;
  }

  if (nemesis.phase === 'exiting') {
    nemesis.timer -= dt;
    nemesis.y -= 310 * dt;
    nemesis.x = bounds.center + nemesis.roadOffsetX;
    if (nemesis.y < -70 || nemesis.timer <= 0) {
      nemesis.phase = 'done';
    }
    return result;
  }

  // Active duel phase (tracks HI & NITRO speed seamlessly)
  nemesis.timer -= dt;
  if (nemesis.shoveCooldown > 0) nemesis.shoveCooldown = Math.max(0, nemesis.shoveCooldown - dt);
  if ((nemesis.hitCooldown ?? 0) > 0) {
    nemesis.hitCooldown = Math.max(0, (nemesis.hitCooldown ?? 0) - dt);
  }
  if ((nemesis.playerHitCooldown ?? 0) > 0) {
    nemesis.playerHitCooldown = Math.max(0, (nemesis.playerHitCooldown ?? 0) - dt);
  }
  if ((nemesis.hitPlayerRecentlyTimer ?? 0) > 0) {
    nemesis.hitPlayerRecentlyTimer = Math.max(0, (nemesis.hitPlayerRecentlyTimer ?? 0) - dt);
  }
  if (nemesis.bumpFlashTimer > 0) nemesis.bumpFlashTimer = Math.max(0, nemesis.bumpFlashTimer - dt);

  // Rule 4: Keep Nemesis positioned ahead of the player during the duel, approaching smoothly from ~3s ahead
  const duelTargetY = player.y - 56;
  if (Math.abs(nemesis.vy ?? 0) > 4) {
    const minClampY = Math.min(70, nemesis.y);
    nemesis.y = clamp(nemesis.y + (nemesis.vy ?? 0) * dt, minClampY, player.y + 84);
    nemesis.vy = (nemesis.vy ?? 0) * Math.max(0, 1 - dt * 3.2);
  } else {
    nemesis.vy = 0;
    const dyToTarget = duelTargetY - nemesis.y;
    if (dyToTarget > 80) {
      const approachStep = Math.max(190, player.speedKmh * 0.55) * dt;
      nemesis.y += Math.min(dyToTarget, approachStep);
    } else {
      const matchGain = player.nosActive ? 7.5 : 5.8;
      nemesis.y += dyToTarget * Math.min(1, dt * matchGain);
    }
  }

  const nemWidth = 24;
  const playerOffset = player.x - bounds.center;
  const roadHalfWidth = ROAD_WIDTH / 2 + bounds.extraHalfWidth;
  const maxOff = Math.max(24, roadHalfWidth - nemWidth * 0.5 - 2);
  const safeMaxOff = getRacerSafeHalfOffset(roadHalfWidth, nemWidth);
  const prevRoadCenter = nemesisPrevRoadCenterMap.get(nemesis) ?? bounds.center;
  const roadCurveDelta = bounds.center - prevRoadCenter;
  nemesisPrevRoadCenterMap.set(nemesis, bounds.center);

  // Dodge trucks ahead within 155px unless actively shoved by player
  const aheadTruck = traffic.find(
    (c) =>
      !c.wrecked &&
      c.kind === 'truck' &&
      c.y < nemesis.y + 10 &&
      c.y >= nemesis.y - 155 &&
      Math.abs(c.roadOffsetX - nemesis.roadOffsetX) < c.width * 0.5 + 16
  );

  // Side-Ram attacks disabled: Nemesis races cleanly without lunging into the player
  nemesis.sideRamTelegraphTimer = 0;
  nemesis.sideRamLungeTimer = 0;

  const isPreDuelEnvImmune = options?.stageProgress !== undefined && options.stageProgress < 0.8;

  if (nemesis.bumpFlashTimer <= 0) {
    let targetOffset: number;
    if (aheadTruck) {
      const dodgeSide = aheadTruck.roadOffsetX >= 0 ? -1 : 1;
      targetOffset = clamp(aheadTruck.roadOffsetX + dodgeSide * 44, -safeMaxOff, safeMaxOff);
    } else {
      // Rule 4: Maintain >= 0.6 * LANE_WIDTH lateral distance from player, except when actively closing an overtake
      const isClosingOvertake =
        nemesis.archetype === 'AGRESSIVO' &&
        nemesis.y < player.y &&
        player.y - nemesis.y < 140 &&
        Math.abs(playerOffset - nemesis.roadOffsetX) < LANE_WIDTH * 1.4;
      if (isClosingOvertake) {
        targetOffset = clamp(playerOffset, -safeMaxOff, safeMaxOff);
      } else {
        const minDuelCenterGap =
          (PLAYER_WIDTH + nemWidth) * 0.5 + LANE_WIDTH * NEMESIS_DUEL_MIN_LATERAL_GAP_LANES;
        const cycle = Math.sin((duelDurationSec - nemesis.timer) * 3.4);
        const desiredGap = minDuelCenterGap + (cycle > 0.2 ? 0 : 6);
        const roomRight = safeMaxOff - playerOffset;
        const roomLeft = playerOffset + safeMaxOff;
        let sideBias: -1 | 1 = nemesis.roadOffsetX >= playerOffset ? 1 : -1;
        if (sideBias === 1 && roomRight < minDuelCenterGap && roomLeft > roomRight) {
          sideBias = -1;
        } else if (sideBias === -1 && roomLeft < minDuelCenterGap && roomRight > roomLeft) {
          sideBias = 1;
        }
        targetOffset = clamp(playerOffset + sideBias * desiredGap, -safeMaxOff, safeMaxOff);
      }
    }

    // Rule 2: Curve anticipation & <40px guardrail inward trajectory correction before impact
    if (Math.abs(roadCurveDelta) > 0.25) {
      const curveAnticipation = Math.sign(roadCurveDelta) * Math.min(16, Math.abs(roadCurveDelta) * 2.5);
      targetOffset = clamp(targetOffset + curveAnticipation, -safeMaxOff, safeMaxOff);
    }
    const distToWall = roadHalfWidth - nemWidth * 0.5 - Math.abs(nemesis.roadOffsetX);
    if (distToWall < RACER_GUARDRAIL_AVOID_PX) {
      const inwardLimit = Math.max(
        0,
        Math.min(safeMaxOff, roadHalfWidth - nemWidth * 0.5 - RACER_GUARDRAIL_AVOID_PX)
      );
      if (nemesis.roadOffsetX >= 0) {
        targetOffset = Math.min(targetOffset, inwardLimit);
      } else {
        targetOffset = Math.max(targetOffset, -inwardLimit);
      }
      const wallSign = nemesis.roadOffsetX >= 0 ? 1 : -1;
      if (nemesis.vx * wallSign > 0) {
        nemesis.vx = -wallSign * 75;
      }
    }

    const steerGain = aheadTruck ? 6.4 : distToWall < RACER_GUARDRAIL_AVOID_PX ? 7.2 : 6.0;
    const steerMax = aheadTruck || distToWall < RACER_GUARDRAIL_AVOID_PX ? 210 : 195;
    const steerPull = clamp((targetOffset - nemesis.roadOffsetX) * steerGain, -steerMax, steerMax);
    nemesis.vx += (steerPull - nemesis.vx) * Math.min(1, dt * (aheadTruck ? 9.0 : 8.2));
  } else {
    // Decay shove velocity slowly so player can still drive Nemesis into guardrail
    nemesis.vx *= Math.max(0, 1 - dt * 1.4);
  }

  const prevOff = nemesis.roadOffsetX;
  nemesis.roadOffsetX += nemesis.vx * dt;

  // Guardrail impact check (Rules 1 & 3: max 15% maxHp, 1.5s protection, no 1-hit kill, immune before 80% duel)
  const railMin = bounds.left + 12;
  const railMax = bounds.right - 12;
  nemesis.x = bounds.center + nemesis.roadOffsetX;

  const shovedRecently = nemesis.bumpFlashTimer > 0 || Math.abs(nemesis.vx) > 65;
  if ((nemesis.x <= railMin || nemesis.x >= railMax) && shovedRecently) {
    const hitSign = Math.sign(nemesis.roadOffsetX) || 1;
    nemesis.roadOffsetX = hitSign * maxOff;
    nemesis.x = bounds.center + nemesis.roadOffsetX;
    nemesis.vx = -hitSign * 115;
    nemesis.bumpFlashTimer = 0;

    const wallCd = physicsWallSlamCooldownMap.get(nemesis) ?? 0;
    if (!isPreDuelEnvImmune && wallCd <= 0) {
      const nemMaxHp = nemesis.maxHp ?? NEMESIS_MAX_HP;
      const curHp = nemesis.hp ?? nemMaxHp;
      let wallDmg = Math.max(1, Math.round(nemMaxHp * RACER_WALL_SLAM_MAX_HP_RATIO));
      if (curHp >= nemMaxHp && wallDmg >= curHp) {
        wallDmg = Math.max(0, curHp - 1);
      }
      const nextHp = Math.max(0, curHp - wallDmg);
      nemesis.hp = nextHp;
      nemesis.lastTakedownCause = 'wall';
      physicsWallSlamCooldownMap.set(nemesis, RACER_WALL_SLAM_COOLDOWN_SEC);
      result.wallSlamImpact = true;
      result.hitDamage += wallDmg;

      if (nextHp <= 0) {
        result.nemesisDefeated = true;
        result.takedownCause = 'wall';
        result.nemesisCrashX = clamp(nemesis.x, bounds.left + 8, bounds.right - 8);
        result.nemesisCrashY = nemesis.y;
        finalizeDefeatedNemesis(nemesis);
        return result;
      }
    }
  }

  const activeClampHalf = nemesis.bumpFlashTimer > 0 ? maxOff : safeMaxOff;
  nemesis.roadOffsetX = clamp(nemesis.roadOffsetX, -activeClampHalf, activeClampHalf);
  nemesis.x = bounds.center + nemesis.roadOffsetX;
  const latDelta = (nemesis.roadOffsetX - prevOff) / Math.max(0.001, dt * 140);
  nemesis.steerAngle += (clamp(latDelta, -1, 1) - nemesis.steerAngle) * Math.min(1, dt * 12);

  // Tank-Armored Nemesis vs Traffic:
  // - 0 HP self-damage from civilian traffic (solidly separates & knocks common cars aside)
  // - ONLY takes staged damage from Player-launched Traffic Check missiles during duel!
  for (let i = 0; i < traffic.length; i++) {
    const car = traffic[i];
    if (car.wrecked || car.kind === 'fuel_car') continue;
    const dx = nemesis.x - car.x;
    const dy = nemesis.y - car.y;
    const minDx = 11 + car.width * 0.5;
    const minDy = 17 + car.height * 0.5;
    const overlapX = minDx - Math.abs(dx);
    const overlapY = minDy - Math.abs(dy);
    if (overlapX <= 0 || overlapY <= 0) continue;

    const pushAway: -1 | 1 = dx >= 0 ? -1 : 1;
    const carMaxHalf = Math.max(24, roadHalfWidth - car.width * 0.5 - 2);
    const isPlayerMissile = Boolean(
      car.pinballLaunched && ((car.playerPinballTimer ?? 0) > 0 || (car.shovedByPlayerTimer ?? 0) > 0)
    );

    if (overlapX <= overlapY) {
      const totalSep = overlapX + 2;
      const carShare = car.kind === 'truck' ? 0.35 : 0.75;
      car.roadOffsetX = clamp(car.roadOffsetX + pushAway * totalSep * carShare, -carMaxHalf, carMaxHalf);
      nemesis.roadOffsetX = clamp(
        nemesis.roadOffsetX - pushAway * totalSep * (1 - carShare),
        -activeClampHalf,
        activeClampHalf
      );
    } else {
      const signY = dy >= 0 ? -1 : 1;
      car.y = nemesis.y + signY * (minDy + 2);
    }
    nemesis.x = bounds.center + nemesis.roadOffsetX;
    car.x = bounds.center + car.roadOffsetX;

    if (car.kind === 'yellow' || car.kind === 'blue') {
      car.pinballLaunched = true;
      car.spinAngle = car.spinAngle ?? 0;
      car.spinTimer = Math.max(car.spinTimer ?? 0, 1.0);
      car.spinDir = pushAway;
      car.lateralVx = pushAway * 225;
      car.speedKmh = clamp(Math.max(car.speedKmh + 140, 320), 300, 500);
      car.changingLane = false;
      car.signalDir = 0;
      result.knockedTraffic = true;
    }

    if (isPlayerMissile) {
      car.playerPinballTimer = 0;
      car.shovedByPlayerTimer = 0;
      const stageCd = nemesisEnvStageCooldownMap.get(nemesis) ?? 0;
      if (!isPreDuelEnvImmune && stageCd <= 0) {
        // Rule 3: HP drops in stages over multiple strong hits (never 1-shot by Nitro or chained hits)
        const nemMaxHp = nemesis.maxHp ?? NEMESIS_MAX_HP;
        const curHp = nemesis.hp ?? nemMaxHp;
        let missileDmg = Math.max(1, Math.round(nemMaxHp * 0.2));
        if (curHp >= nemMaxHp && missileDmg >= curHp) {
          missileDmg = Math.max(0, curHp - 1);
        }
        nemesis.hp = Math.max(0, curHp - missileDmg);
        nemesis.bumpFlashTimer = 0.45;
        nemesis.lastTakedownCause = 'traffic';
        nemesisEnvStageCooldownMap.set(nemesis, NEMESIS_ENV_STAGE_HIT_COOLDOWN_SEC);
        result.trafficMissileHit = true;
        result.hitDamage += missileDmg;
        if (nemesis.hp <= 0) {
          result.nemesisDefeated = true;
          result.takedownCause = 'traffic';
          result.nemesisCrashX = nemesis.x;
          result.nemesisCrashY = nemesis.y;
          finalizeDefeatedNemesis(nemesis);
          return result;
        }
      }
    }
  }

  // Shoved Nemesis tossing cones without taking damage
  if (shovedRecently) {
    for (let i = 0; i < hazards.length; i++) {
      const h = hazards[i];
      if (h.active !== false && !h.triggered && h.kind === 'cone') {
        if (Math.abs(nemesis.x - h.x) < 12 + h.width / 2 && Math.abs(nemesis.y - h.y) < 17 + h.height / 2) {
          h.active = false;
          h.triggered = true;
          h.tossed = true;
          h.vx = (h.x >= nemesis.x ? 1 : -1) * 160;
          h.vy = -80;
        }
      }
    }
  }

  // Symmetric Player <-> Nemesis contact: 0.6s cooldown, both take 2% of own maxHp & -8% speed, equal bounce
  const reHitCooldown = Math.max(nemesis.shoveCooldown, nemesis.hitCooldown ?? 0);
  if (player.crashTimer <= 0 && reHitCooldown <= 0) {
    const dx = player.x - nemesis.x;
    const dy = player.y - nemesis.y;
    if (Math.abs(dx) < 23 && Math.abs(dy) < 33) {
      const pushDir: -1 | 1 = dx >= 0 ? -1 : 1; // direction from player toward Nemesis
      const nemMaxHp = nemesis.maxHp ?? NEMESIS_MAX_HP;
      const curHp = nemesis.hp ?? nemMaxHp;
      const pMaxHp = options?.playerMaxHp ?? 200;
      const nemDamage = Math.max(1, Math.round(nemMaxHp * 0.02));
      const playerDamage = Math.max(1, Math.round(pMaxHp * 0.02));
      const appliedCooldown = options?.hitCooldownSec ?? 0.6;

      nemesis.hp = Math.max(0, curHp - nemDamage);
      nemesis.shoveCooldown = appliedCooldown;
      nemesis.hitCooldown = appliedCooldown;
      nemesis.playerHitCooldown = appliedCooldown;
      nemesis.bumpFlashTimer = 0.35;
      nemesis.vx = pushDir * 95;
      nemesis.vy = 0;
      nemesis.roadOffsetX = clamp(nemesis.roadOffsetX + pushDir * 4, -maxOff, maxOff);
      nemesis.x = bounds.center + nemesis.roadOffsetX;

      result.playerHitSpark = true;
      result.hitDamage += nemDamage;
      result.playerDamage = playerDamage;
      result.retainedSpeedKmh = Math.max(45, player.speedKmh * 0.92);
      result.playerRecoilVx = -pushDir * 95;
      result.playerSkidDir = 0;
      result.playerPitFishtail = false;

      if (nemesis.hp <= 0) {
        result.nemesisDefeated = true;
        result.takedownCause = classifyTakedownFlavor({
          causeHint: nemesis.lastTakedownCause,
          hitPlayerRecentlyTimer: nemesis.hitPlayerRecentlyTimer,
        }) ?? undefined;
        result.nemesisCrashX = nemesis.x;
        result.nemesisCrashY = nemesis.y;
        finalizeDefeatedNemesis(nemesis);
        return result;
      }
    }
  }

  if (nemesis.timer <= 0) {
    nemesis.phase = 'exiting';
    nemesis.timer = 2.0;
  }

  return result;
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
