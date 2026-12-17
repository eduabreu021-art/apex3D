import { getSprite } from './assetLoader';
import { ArcadeAudioEngine } from './audio';
import {
  cleanupRegionalTrafficDriverState,
  computeOrganicSpawnSpeedKmh,
  computeRegionalSpawnLaneAndOffset,
  getRegionalTrafficCulture,
  getRegionalVehicleSpecById,
  pickRegionalFleetVehicle,
  pickRegionalPoliceUnitForStar,
  resolveRegionForTrack,
  stepRegionalTrafficCultureBehavior,
} from './regionalFleets';
import {
  CaduState,
  createInitialCaduState,
  renderCaduState,
  resetCaduState,
  stepCaduState,
} from './cadu';
import {
  PITSTOP_CONFIG,
  PITSTOP_ENTRY_RAMP_METERS,
  PITSTOP_EXIT_RAMP_METERS,
  PITSTOP_PIXELS_PER_METER,
  PitStopState,
  createInitialPitStopState,
  getPitStopRightBayAllowancePx,
  getStationScreenY,
  isDistanceNearPitStopRightZone,
  isNearPitStopZone,
  renderPitStopCanopyAndWarning,
  renderPitStopGround,
  resetPitStopState,
  stepPitStopState,
} from './pitstop';
import { SteerSensitivity, resolveSteerAxis } from './touchControls';
import { purgeTutorialWarnings, shouldEnqueueCallout } from './tacticalGuide';
import {
  RIO_LAP_LENGTH_METERS,
  RIO_METERS_PER_PX,
  RIO_TOTAL_LAPS,
  RIO_TOTAL_RACE_METERS,
  RioSectorSample,
  getRioElevationMeters,
  getRioRoadHeight,
  getRioRoadWidthMeters,
  getRioSlopeGrade,
  isRioCircuitTrack,
  sampleRioSectorInto,
} from './rioCircuit';
import {
  RushN64Physics,
  RushN64StepOutput,
  applyRushWallSlideAssist,
} from './rushN64Physics';
import {
  BRIDGE_JET_BONUS_POINTS,
  CHECKPOINT_INITIAL_TIME_SEC,
  CHECKPOINT_PASS_BONUS_POINTS,
  DOOR_GRIND_RANGE_Y_PX,
  DOOR_GRIND_SPARK_INTERVAL_SEC,
  EMP_HELI_RADIUS_PX,
  FINISH_LINE_VICTORY_BONUS_POINTS,
  GEAR_HI_MAX_KMH,
  GEAR_HI_NOS_MAX_KMH,
  HITSTOP_HEAVY_SEC,
  INTERCEPTOR_SPEED_BONUS_KMH,
  JUMP_RAMP_BASE_POINTS,
  JUMP_RAMP_OVERFLY_POINTS,
  MAX_ACTIVE_POLICE_ON_SCREEN,
  MOTO_TAKEDOWN_POINTS,
  NEMESIS_BONUS_POINTS,
  NEMESIS_MAX_HP,
  NEMESIS_VISUAL_PROFILE,
  PIT_MANEUVER_POINTS,
  PLAYER_MAX_HP,
  PLAYER_TAKEDOWN_MAX_HP,
  REPAIR_SPAWN_INTERVAL_METERS,
  RIVAL_BOSS_VISUAL_PROFILES,
  RIVAL_HEADSTART_METERS,
  RIVAL_REVENGE_DURATION_SEC,
  RIVAL_TAKEDOWN_BONUS_POINTS,
  ROADSIDE_BARREL_POINTS,
  ROADSIDE_HYDRANT_POINTS,
  ROADSIDE_SIGN_POINTS,
  SECTOR_PORTAL_HEAL_HP,
  SPIKE_STRIP_GRIP_MULT,
  SPIKE_STRIP_PUNCTURE_SEC,
  SPIKE_STRIP_SPEED_CAP_MULT,
  STUNT_FLIP_BONUS_POINTS,
  STUNT_FLIP_NOS_BONUS,
  SUPER_REPAIR_HEAL_HP,
  SUPER_REPAIR_INVULN_SEC,
  SUPER_REPAIR_MIN_SPACING_METERS,
  TAKEDOWN_NITRO_BONUS,
  TAKEDOWN_SPECIAL_BONUS_POINTS,
  TANKER_BLAST_RADIUS_PX,
  TANKER_STRONG_IMPACT_KMH,
  TRAFFIC_CHECK_POINTS,
  WORLD_SCROLL_PX_PER_KMH,
} from './constants';
import {
  assignCivilianArchetype,
  assignKaitoArchetype,
  assignPoliceArchetype,
  assignRivalArchetype,
  computeCheckpointPositions,
  computeLaneVariedTrafficSpeed,
  computeRivalArchetypeAction,
  computeRivalRubberBandSpeed,
  computeTankerExplosionChain,
  createEmpHelicopterState,
  evaluateAndSpawnKaitoNemesis,
  evaluatePoliceArchetypeDirective,
  getInitialCheckpointTimeSec,
  getPlayerJumpScale,
  getPlayerJumpShadowOffset,
  getRivalSpawnSpeed,
  isCheckpointTimerMode,
  isPlayerAirborne,
  KAITO_MIN_SPAWN_CLEARANCE_Y,
  KAITO_SPAWN_TOP_Y,
  KaitoSpawnObstacle,
  launchPlayerFromJumpRamp,
  pickPoliceUnitTier,
  pickRegionalTrafficVariant,
  resolveEffectiveRivalArchetype,
  resolveNpcCivilianSeparation,
  setEcosystemRepairBayZones,
  stepCheckpointTimer,
  stepOrganicTrafficAndPoliceAI,
  stepPlayerJumpArc,
  stepRivalNitroSystem,
  trackSupportsJumpRamps,
  TRAFFIC_VARIANT_CATALOG,
} from './ecosystem';
import {
  APEX_CURVE_LOOKAHEAD_PX,
  ApexExitState,
  createApexExitState,
  evaluateCampaignStageFinish,
  applyGuardrailWallGrind,
  applyOilSlickEffect,
  applyPinballCivilianImpact,
  applyPlayerHeal,
  applyPoliceChaosEvent,
  cancelPoliceEvade,
  canSpawnInLane,
  canTriggerCampaignSpecialAttack,
  CENTRIFUGAL_MAX_JERK,
  CENTRIFUGAL_STEER_MARGIN,
  CENTRIFUGAL_TAU,
  checkBridgeJetTrigger,
  clamp,
  clampCivilianRearCrashSpeedKmh,
  classifyTakedownFlavor,
  COMBAT_HIT_COOLDOWN_SEC,
  computeActiveCurveCentrifugalForce,
  computeCentrifugalPush,
  computeCivilianTrafficPlayerDamage,
  computeDifficultyModifiers,
  computeLateralImpulseExchange,
  computeOpponentImpactDamagePercent,
  computePoliceCombatDamageToPlayer,
  computePoliceDifficultyProfile,
  computeScaledPlayerDamage,
  computeSectorProgression,
  computeStackedFloatingTextY,
  computeTotalRelativeImpactSpeed,
  computeWantedModifiers,
  createInitialNemesisState,
  createInitialPoliceChaosHeatState,
  createInitialPoliceEvadeState,
  createRivalForStage,
  CREST_UNLOAD_DURATION,
  CURVE_FILTER_TAU,
  evaluateTakedownOutcome,
  EVADE_CONFIG,
  findFreeFuelCanLaneOffset,
  getCampaignBalanceConfig,
  getCarMaxSpeedKmh,
  getEffectiveRoadBoundsAtWorldY as rawGetEffectiveRoadBoundsAtWorldY,
  getEffectiveStageDistanceMeters,
  getHpDegradationStage,
  getMaxSteerLateralSpeedAtSpeed,
  getRivalHpSpeedMultiplier,
  getPlayerCombatMass,
  getPoliceCap,
  getPoliceMaxHp,
  getRoadCenterX,
  getRoadCurveSlope as rawGetRoadCurveSlope,
  getRoadLeftEdge,
  getRoadRightEdge,
  GuardrailImpactContext,
  getUnifiedOpponentMaxHp,
  getVehicleBaseY,
  getVisualDamageStage,
  isLowTorqueInHi,
  isNearActiveRoadblock,
  isPlayerWallRecoveryActive,
  isSpawnClearOfTraffic,
  laneToRoadOffset,
  laneToX,
  loadHighScore,
  loadUnlockedTakedownStage,
  PICKUP_OIL_VERTICAL_CLEARANCE_PX,
  pickConvoyCompanionSlot,
  POLICE_BUSTED_DURATION_SEC,
  POLICE_CAP_CONFIG,
  POLICE_CHAOS_STAR_THRESHOLDS,
  PoliceCap,
  PoliceEvadeState,
  resetApexExitState,
  resolveCarCollision,
  resolveHazardCollision,
  resolvePoliceCollision,
  resolveRivalCollision,
  resolveRivalEnvironmentImpact,
  resolveTrafficInteractions,
  saveHighScore,
  saveUnlockedTakedownStage,
  separatePlayerVsTraffic,
  shouldSpawnRegularRepair,
  shouldSpawnSuperRepair,
  stepApexExit,
  stepDoorGrinding,
  stepMagneticRepairPickup,
  stepNemesisState,
  stepNosState,
  stepOilSlip,
  stepPlayerRecoil,
  stepPlayerWeightAndDrift,
  stepPoliceBustedState,
  stepPoliceChaosHeatDecay,
  stepPoliceEvadeState,
  stepRivalBoss,
  stepSkidAndSteer,
  stepSpeedAndGear,
  stepTrafficCar,
  TRACK_PX_PER_METER,
  TRAFFIC_CRASH_BUST_RECOVERY_SEC,
  WALL_BOUNCE_COEF,
  WantedModifiers,
} from './physics';
import {
  applyCareerStatsDelta,
  CareerStats,
  loadCareerStats,
  saveCareerStats,
} from './stats';
import { preload16BitAssets } from './assetLoader';
import { heliCamera } from './camera';
import {
  computeHiBitPlayerDrawSize,
  drawHiBitPlayerSpriteCentered,
  getReadyHiBitPlayerSprite,
  isS05ZonaSulTrack,
  renderGameFrame,
  resolveS05TropicalSunsetPalette,
  S05_TROPICAL_SUNSET_PALETTE_OVERRIDE,
  triggerCameraBrakePulse,
  triggerCameraCrestPulse,
  triggerCameraDirectionalImpact,
  triggerCameraExitPulse,
  triggerCameraNearMissPulse,
  triggerCameraNitroPulse,
  VehicleShadowDescriptor,
} from './renderer';
import {
  DEFAULT_TRACK_PROFILE,
  findNextUpcomingCurveInto,
  formatSectorProfileId,
  getRoadSlopeAtDistance,
  getTrackCrestSignMarkers,
  getTrackCurvatureAtDistance,
  getTrackCurveSignMarkers,
  getTrackProfile,
  sampleTrackCurveInto,
  SLOPE_MAX_GRADE,
  TRACK_CURVE_CYCLE_METERS,
  TrackCurveSample,
  TrackProfile,
  UpcomingCurveInfo,
} from './trackProfiles';
import { renderScenery } from './trackScenery';
import {
  getPlayableVehicle,
  isValidPlayableVehicleId,
  loadSavedPlayableVehicleId,
  PlayableVehicleId,
} from './playableCars';
import {
  Biome3DKind,
  CelShadedRenderer3D,
  createRenderer3DFrameState,
  MAX_3D_HAZARDS,
  MAX_3D_REPAIR_BAYS,
  MAX_3D_VEHICLES,
  Renderer3DFrameState,
  Vehicle3DCategory,
  WeatherOverrideMode,
} from './renderer3d';

function resolveBiome3DKind(stage: { theme: string; biome?: string }): Biome3DKind {
  const b = (stage.biome ?? '').toLowerCase();
  const t = stage.theme;
  if (b.includes('floresta') || b.includes('bosque') || b.includes('pinheiro')) {
    return 'forest';
  }
  if (
    t === 'desert' ||
    t === 'lava_canyon' ||
    b.includes('deserto') ||
    b.includes('cânion') ||
    b.includes('canion')
  ) {
    return 'desert';
  }
  if (
    t === 'neon_city' ||
    t === 'cyber_overdrive' ||
    t === 'final_highway' ||
    b.includes('metrópole') ||
    b.includes('metropole') ||
    b.includes('rodovia') ||
    b.includes('neon')
  ) {
    return 'neon';
  }
  if (
    t === 'rain_mountain' ||
    t === 'tunnel' ||
    b.includes('serra') ||
    b.includes('penhasco') ||
    b.includes('touge')
  ) {
    return 'mountain';
  }
  return 'coast';
}

void preload16BitAssets();

const SAFE_CANVAS_ROAD_MARGIN_PX = 14;
const MIN_SAFE_HALF_ROAD_WIDTH_PX = 54;
const MAX_SAFE_HALF_ROAD_WIDTH_PX = 82;

// Exact conversion between visual road scroll pixels and real track meters (shared with physics.ts)
const WORLD_PX_PER_METER = TRACK_PX_PER_METER;
const METERS_PER_WORLD_PX = 1 / WORLD_PX_PER_METER;

// Pre-allocated per-frame curved road lookup tables (ZERO per-frame allocations)
const CURVE_LUT_MIN_Y = -200;
const CURVE_LUT_STEP_Y = 4;
const CURVE_LUT_LEN = 280; // covers screenY in [-200, 916]
const CURVE_VISUAL_BEND_GAIN = 240;
const CURVE_VISUAL_MAX_DEV_PX = 76;
const ZEBRA_CURB_WIDTH_PX = 6;

const curveCenterOffsetLut = new Float32Array(CURVE_LUT_LEN);
const curveCurvatureLut = new Float32Array(CURVE_LUT_LEN);
const curveApexLut = new Float32Array(CURVE_LUT_LEN);
const curveDirLut = new Int8Array(CURVE_LUT_LEN);
const curveSampleScratch: TrackCurveSample = {
  curvature: 0,
  severity: 0,
  direction: 0,
  apexFactor: 0,
  kind: 'straight',
};
const UPCOMING_CURVE_SCRATCH: UpcomingCurveInfo = {
  found: false,
  distanceToEntryMeters: 0,
  direction: 0,
  severity: 0,
  kind: 'straight',
};
const CURVE_DIST_LABELS: readonly string[] = [
  'CURVA',
  '10m',
  '20m',
  '30m',
  '40m',
  '50m',
  '60m',
  '70m',
  '80m',
  '90m',
  '100m',
  '110m',
  '120m',
  '130m',
  '140m',
  '150m',
  '160m',
  '170m',
  '180m',
  '190m',
  '200m',
  '210m',
  '220m',
  '230m',
];

interface CachedRoadBounds {
  left: number;
  right: number;
  center: number;
  curveOffset: number;
  narrowed: boolean;
  extraHalfWidth: number;
}

const ROAD_BOUNDS_RING_MASK = 15;
const ROAD_BOUNDS_RING: CachedRoadBounds[] = Array.from({ length: 16 }, () => ({
  left: ROAD_CENTER_X - ROAD_WIDTH / 2,
  right: ROAD_CENTER_X + ROAD_WIDTH / 2,
  center: ROAD_CENTER_X,
  curveOffset: 0,
  narrowed: false,
  extraHalfWidth: 0,
}));
let roadBoundsRingIdx = 0;

// Pre-allocated scratch buffers & shadow pool (ZERO per-frame allocations)
const PLAYER_HITBOX_SCRATCH = { w: 30, h: 58 };
const TRAFFIC_FLEET_ENTRY_SCRATCH: {
  sprite: HTMLCanvasElement;
  drawW: number;
  drawH: number;
  isHiBit: boolean;
} = {
  sprite: null as unknown as HTMLCanvasElement,
  drawW: 28,
  drawH: 54,
  isHiBit: false,
};
const VISIBLE_VEHICLE_SHADOWS_POOL: VehicleShadowDescriptor[] = [];
const VISIBLE_VEHICLE_SHADOWS_ACTIVE: VehicleShadowDescriptor[] = [];

function pushVisibleVehicleShadow(
  x: number,
  y: number,
  width: number,
  height: number,
  rotation: number
): void {
  const idx = VISIBLE_VEHICLE_SHADOWS_ACTIVE.length;
  let desc = VISIBLE_VEHICLE_SHADOWS_POOL[idx];
  if (!desc) {
    desc = { x, y, width, height, rotation };
    VISIBLE_VEHICLE_SHADOWS_POOL[idx] = desc;
  } else {
    desc.x = x;
    desc.y = y;
    desc.width = width;
    desc.height = height;
    desc.rotation = rotation;
  }
  VISIBLE_VEHICLE_SHADOWS_ACTIVE.push(desc);
}

let activeCurveFrameValid = false;
let activeCurveTrackId: AnyTrackId = 1;
let activeCurveMirrorMode = false;
let activeCurveTrackDistance = 0;
let activeCurveDistanceMeters = 0;
let activeCurvePlayerY = 440;
let activeCurveMaxDev = 68;
let activeCurveRoadWidthMult = 1;
let activeCurveExtraHalfWidthBase = 0;
let activeCurveIsCoast = false;
let activeCurveHasNarrowRange = false;
let activeCurveNarrowStart = 0;
let activeCurveNarrowEnd = 0;

function sampleCurveCenterOffsetLut(screenY: number): number {
  const idxF = (screenY - CURVE_LUT_MIN_Y) / CURVE_LUT_STEP_Y;
  if (idxF <= 0) return curveCenterOffsetLut[0];
  if (idxF >= CURVE_LUT_LEN - 1) return curveCenterOffsetLut[CURVE_LUT_LEN - 1];
  const i0 = idxF | 0;
  const frac = idxF - i0;
  return curveCenterOffsetLut[i0] + (curveCenterOffsetLut[i0 + 1] - curveCenterOffsetLut[i0]) * frac;
}

function sampleCurveCurvatureLut(screenY: number): number {
  const idxF = (screenY - CURVE_LUT_MIN_Y) / CURVE_LUT_STEP_Y;
  if (idxF <= 0) return curveCurvatureLut[0];
  if (idxF >= CURVE_LUT_LEN - 1) return curveCurvatureLut[CURVE_LUT_LEN - 1];
  const i0 = idxF | 0;
  const frac = idxF - i0;
  return curveCurvatureLut[i0] + (curveCurvatureLut[i0 + 1] - curveCurvatureLut[i0]) * frac;
}

function sampleCurveApexLut(screenY: number): number {
  const idxF = (screenY - CURVE_LUT_MIN_Y) / CURVE_LUT_STEP_Y;
  if (idxF <= 0) return curveApexLut[0];
  if (idxF >= CURVE_LUT_LEN - 1) return curveApexLut[CURVE_LUT_LEN - 1];
  const i0 = idxF | 0;
  const frac = idxF - i0;
  return curveApexLut[i0] + (curveApexLut[i0 + 1] - curveApexLut[i0]) * frac;
}

function sampleCurveDirLut(screenY: number): number {
  const idx = clamp(Math.round((screenY - CURVE_LUT_MIN_Y) / CURVE_LUT_STEP_Y), 0, CURVE_LUT_LEN - 1);
  return curveDirLut[idx];
}

function computeCurveEnvelopeForProgress(
  progress: number,
  hasBridge: boolean,
  bridgeStart: number,
  bridgeEnd: number
): number {
  const p = clamp(progress, 0, 1);
  let envelope = 1;
  if (p > 0.93) {
    envelope *= clamp((1 - p) / 0.07, 0, 1);
  }
  if (hasBridge && p >= bridgeStart - 0.03 && p <= bridgeEnd + 0.03) {
    if (p < bridgeStart) {
      envelope *= 1 - 0.82 * clamp((p - (bridgeStart - 0.03)) / 0.03, 0, 1);
    } else if (p > bridgeEnd) {
      envelope *= 0.18 + 0.82 * clamp((p - bridgeEnd) / 0.03, 0, 1);
    } else {
      envelope *= 0.18;
    }
  }
  return envelope;
}

function updateActiveRoadCurveFrameCache(
  trackId: AnyTrackId,
  distanceMeters: number,
  trackDistance: number,
  playerY: number,
  progress: number,
  stageDist: number,
  mirrorMode: boolean
): void {
  const stage = getTrackConfig(trackId);
  const profile = getTrackProfile(formatSectorProfileId(trackId));
  const roadWidthMult = clamp(profile.roadWidth, 0.75, 1.3);
  const baseRawWidth = ROAD_WIDTH + stage.extraHalfWidthBase * 2;
  const scaledWidth = clamp(
    Math.round(baseRawWidth * roadWidthMult),
    MIN_SAFE_HALF_ROAD_WIDTH_PX * 2,
    Math.min(MAX_SAFE_HALF_ROAD_WIDTH_PX * 2, CANVAS_W - SAFE_CANVAS_ROAD_MARGIN_PX * 2)
  );
  const halfWidth = scaledWidth * 0.5;
  const maxDev = Math.max(0, CANVAS_W * 0.5 - SAFE_CANVAS_ROAD_MARGIN_PX - halfWidth);

  activeCurveFrameValid = true;
  activeCurveTrackId = trackId;
  activeCurveMirrorMode = mirrorMode;
  activeCurveTrackDistance = trackDistance;
  activeCurveDistanceMeters = distanceMeters;
  activeCurvePlayerY = playerY;
  activeCurveMaxDev = maxDev;
  activeCurveRoadWidthMult = roadWidthMult;
  activeCurveExtraHalfWidthBase = stage.extraHalfWidthBase;
  activeCurveIsCoast = stage.theme === 'coast';
  activeCurveHasNarrowRange = Boolean(stage.narrowRange);
  activeCurveNarrowStart = stage.narrowRange ? stage.narrowRange[0] : 0;
  activeCurveNarrowEnd = stage.narrowRange ? stage.narrowRange[1] : 0;

  const isRio = isRioCircuitTrack(trackId);
  const hasBridge = Boolean(stage.bridgeRange);
  const bridgeStart = stage.bridgeRange ? stage.bridgeRange[0] : -1;
  const bridgeEnd = stage.bridgeRange ? stage.bridgeRange[1] : -1;
  const safeStageDist = Math.max(100, stageDist);
  const anchorIdx = clamp(
    Math.round((playerY - CURVE_LUT_MIN_Y) / CURVE_LUT_STEP_Y),
    0,
    CURVE_LUT_LEN - 1
  );

  // Sample curvature at the player anchor row (center offset = 0 at player Y)
  sampleTrackCurveInto(curveSampleScratch, trackId, distanceMeters, mirrorMode);
  const anchorEnv = isRio
    ? 1
    : computeCurveEnvelopeForProgress(progress, hasBridge, bridgeStart, bridgeEnd);
  const kAnchor = curveSampleScratch.curvature * anchorEnv;
  curveCenterOffsetLut[anchorIdx] = 0;
  curveCurvatureLut[anchorIdx] = kAnchor;
  curveApexLut[anchorIdx] = curveSampleScratch.apexFactor * anchorEnv;
  curveDirLut[anchorIdx] = curveSampleScratch.direction;

  const visualMaxDev = Math.min(maxDev, CURVE_VISUAL_MAX_DEV_PX);
  const visualMaxDevSq = visualMaxDev * visualMaxDev;
  const stepNorm = CURVE_LUT_STEP_Y / 370;

  // Integrate upward (screenY < playerY -> looking ahead on the track in a long sweeping arc)
  let slopeUp = kAnchor * stepNorm * 0.5;
  let dxUp = 0;
  for (let i = anchorIdx - 1; i >= 0; i--) {
    const sy = CURVE_LUT_MIN_Y + i * CURVE_LUT_STEP_Y;
    const aheadPx = playerY - sy;
    const sMeters = distanceMeters + aheadPx * METERS_PER_WORLD_PX;
    const sProg = clamp(progress + (aheadPx * METERS_PER_WORLD_PX) / safeStageDist, 0, 1);
    sampleTrackCurveInto(curveSampleScratch, trackId, sMeters, mirrorMode);
    const env = isRio
      ? 1
      : computeCurveEnvelopeForProgress(sProg, hasBridge, bridgeStart, bridgeEnd);
    const k = curveSampleScratch.curvature * env;
    slopeUp += k * stepNorm;
    dxUp += slopeUp * stepNorm * CURVE_VISUAL_BEND_GAIN;
    // Gentle algebraic saturation keeps a continuous broad arc from top to bottom (never an abrupt kink)
    const softDx =
      visualMaxDev > 0
        ? (visualMaxDev * dxUp) / Math.sqrt(visualMaxDevSq + dxUp * dxUp)
        : 0;
    curveCenterOffsetLut[i] = softDx;
    curveCurvatureLut[i] = k;
    curveApexLut[i] = curveSampleScratch.apexFactor * env;
    curveDirLut[i] = curveSampleScratch.direction;
  }

  // Integrate downward (screenY > playerY -> matching smooth circular arc behind player)
  let slopeDown = kAnchor * stepNorm * 0.5;
  let dxDown = 0;
  for (let i = anchorIdx + 1; i < CURVE_LUT_LEN; i++) {
    const sy = CURVE_LUT_MIN_Y + i * CURVE_LUT_STEP_Y;
    const behindPx = sy - playerY;
    const sMeters = Math.max(0, distanceMeters - behindPx * METERS_PER_WORLD_PX);
    const sProg = clamp(progress - (behindPx * METERS_PER_WORLD_PX) / safeStageDist, 0, 1);
    sampleTrackCurveInto(curveSampleScratch, trackId, sMeters, mirrorMode);
    const env = isRio
      ? 1
      : computeCurveEnvelopeForProgress(sProg, hasBridge, bridgeStart, bridgeEnd);
    const k = curveSampleScratch.curvature * env;
    slopeDown += k * stepNorm;
    dxDown += slopeDown * stepNorm * CURVE_VISUAL_BEND_GAIN;
    const softDx =
      visualMaxDev > 0
        ? (visualMaxDev * dxDown) / Math.sqrt(visualMaxDevSq + dxDown * dxDown)
        : 0;
    curveCenterOffsetLut[i] = softDx;
    curveCurvatureLut[i] = k;
    curveApexLut[i] = curveSampleScratch.apexFactor * env;
    curveDirLut[i] = curveSampleScratch.direction;
  }
}

function getEffectiveRoadBoundsAtWorldY(
  stageId: AnyTrackId,
  worldY: number,
  progress = 0,
  mirrorMode = false,
  sectorLevel?: number
): CachedRoadBounds {
  const out = ROAD_BOUNDS_RING[roadBoundsRingIdx++ & ROAD_BOUNDS_RING_MASK];

  if (activeCurveFrameValid && stageId === activeCurveTrackId && mirrorMode === activeCurveMirrorMode) {
    const screenY = activeCurvePlayerY - (worldY - activeCurveTrackDistance);
    const rawOffset = sampleCurveCenterOffsetLut(screenY);
    const isRioBounds = isRioCircuitTrack(stageId);
    const narrowed =
      !isRioBounds &&
      activeCurveHasNarrowRange &&
      progress >= activeCurveNarrowStart &&
      progress <= activeCurveNarrowEnd;
    let extraHalfWidth = activeCurveExtraHalfWidthBase;
    if (!isRioBounds && activeCurveIsCoast && activeCurveMaxDev > 0) {
      extraHalfWidth += clamp(Math.abs(rawOffset) / activeCurveMaxDev, 0, 1) * 8;
    }
    const narrowInset = narrowed ? 18 : 0;
    let halfWidth: number;
    if (isRioBounds) {
      const sMeters = Math.max(
        0,
        activeCurveDistanceMeters + (activeCurvePlayerY - screenY) * METERS_PER_WORLD_PX
      );
      halfWidth = clamp(
        (getRioRoadWidthMeters(sMeters) * 0.5) / RIO_METERS_PER_PX,
        MIN_SAFE_HALF_ROAD_WIDTH_PX,
        Math.min(MAX_SAFE_HALF_ROAD_WIDTH_PX, (CANVAS_W - SAFE_CANVAS_ROAD_MARGIN_PX * 2) * 0.5)
      );
    } else {
      halfWidth = clamp(
        Math.round((ROAD_WIDTH + extraHalfWidth * 2 - narrowInset * 2) * activeCurveRoadWidthMult) * 0.5,
        MIN_SAFE_HALF_ROAD_WIDTH_PX,
        Math.min(MAX_SAFE_HALF_ROAD_WIDTH_PX, (CANVAS_W - SAFE_CANVAS_ROAD_MARGIN_PX * 2) * 0.5)
      );
    }
    const maxCenterDeviation = Math.max(0, CANVAS_W * 0.5 - SAFE_CANVAS_ROAD_MARGIN_PX - halfWidth);
    const clampedOffset = clamp(rawOffset, -maxCenterDeviation, maxCenterDeviation);
    const center = clamp(
      ROAD_CENTER_X + clampedOffset,
      SAFE_CANVAS_ROAD_MARGIN_PX + halfWidth,
      CANVAS_W - SAFE_CANVAS_ROAD_MARGIN_PX - halfWidth
    );
    out.left = center - halfWidth;
    out.right = center + halfWidth;
    out.center = center;
    out.curveOffset = center - ROAD_CENTER_X;
    out.narrowed = narrowed;
    out.extraHalfWidth = extraHalfWidth;
    return out;
  }

  const raw = rawGetEffectiveRoadBoundsAtWorldY(stageId, worldY, progress, mirrorMode, sectorLevel);
  const profile = getTrackProfile(formatSectorProfileId(stageId));
  const roadWidthMult = clamp(profile.roadWidth, 0.75, 1.3);
  const curveMult = clamp(0.25 + profile.curveIntensity * 1.15, 0.25, 1.45);

  const rawWidth = raw.right - raw.left;
  const scaledWidth = clamp(
    Math.round(rawWidth * roadWidthMult),
    MIN_SAFE_HALF_ROAD_WIDTH_PX * 2,
    Math.min(MAX_SAFE_HALF_ROAD_WIDTH_PX * 2, CANVAS_W - SAFE_CANVAS_ROAD_MARGIN_PX * 2)
  );
  const halfWidth = scaledWidth / 2;
  const maxCenterDeviation = Math.max(0, CANVAS_W / 2 - SAFE_CANVAS_ROAD_MARGIN_PX - halfWidth);
  const scaledCurveOffset = clamp(
    raw.curveOffset * curveMult,
    -maxCenterDeviation,
    maxCenterDeviation
  );
  const center = clamp(
    ROAD_CENTER_X + scaledCurveOffset,
    SAFE_CANVAS_ROAD_MARGIN_PX + halfWidth,
    CANVAS_W - SAFE_CANVAS_ROAD_MARGIN_PX - halfWidth
  );
  out.left = center - halfWidth;
  out.right = center + halfWidth;
  out.center = center;
  out.curveOffset = center - ROAD_CENTER_X;
  out.narrowed = raw.narrowed;
  out.extraHalfWidth = raw.extraHalfWidth;
  return out;
}

function getRoadCurveSlope(
  worldY: number,
  stageId: AnyTrackId,
  mirrorMode = false,
  progress = 0,
  sectorLevel?: number
): number {
  if (activeCurveFrameValid && stageId === activeCurveTrackId && mirrorMode === activeCurveMirrorMode) {
    const screenY = activeCurvePlayerY - (worldY - activeCurveTrackDistance);
    const cAhead = sampleCurveCenterOffsetLut(screenY - 14);
    const cBehind = sampleCurveCenterOffsetLut(screenY + 14);
    return (cAhead - cBehind) / 28;
  }
  const rawSlope = rawGetRoadCurveSlope(worldY, stageId, mirrorMode, progress, sectorLevel);
  const profile = getTrackProfile(formatSectorProfileId(stageId));
  const curveMult = clamp(0.25 + profile.curveIntensity * 1.15, 0.25, 1.45);
  return rawSlope * curveMult;
}
import {
  computeHorizonParallaxX,
  computeNitroCameraZoom,
  drawCarExclusiveOverlay,
  DROP_SHADOW_OFFSET_X,
  DROP_SHADOW_OFFSET_Y,
  getBodyRollOffsetPx,
  getHorizonSkyPalette,
  HORIZON_HEIGHT_PX,
  pickSidePropIndices,
  shouldDrawCurveScrubMark,
} from './artDirection';
import {
  createEmptyStageRecords,
  getFirstSelectableStage,
  loadStageRecords,
  loadUnlockedCampaignStage,
  saveStageRecord,
  saveUnlockedCampaignStage,
} from './menuState';
import {
  drawValidatedSprite,
  drawVehicleProgressiveDamageOverlay,
  getSafeDefaultRivalSprite,
  getSpriteBank,
  isValidSpriteCanvas,
  resolveValidatedRivalSprite,
  SpriteBank,
} from './sprites';
import {
  CAR_SPECS,
  getActForStage,
  getCampaignOrder,
  getNextStageId,
  getTrackConfig,
  isBonusTrackId,
  isFinalCampaignStage,
  NEON_BY_ID,
  RIVAL_BOSSES,
  STAGE_ORDER,
  STAGES,
} from './stages';
import {
  DISTANCE_METERS_PER_KMH_FACTOR,
  DISTANCE_PACE_TIME_RATIO,
  evaluateCampaignPrimaryObjective,
  evaluateCampaignTacticalGoals,
  getActChampionshipStatus,
  getCampaignEffectiveDistanceMeters,
} from './tacticalCampaign';
export { DISTANCE_METERS_PER_KMH_FACTOR } from './tacticalCampaign';
import {
  createTheRunRaceState,
  evaluateTheRunCampaignFinish,
  getTheRunTelemetrySnapshot,
  isTheRunCampaignMode,
  stepTheRunRaceState,
  TheRunRaceState,
} from './theRunRanking';
import {
  evaluateUnlocks,
  loadUnlockState,
  saveUnlockState,
  UnlockState,
} from './unlocks';
import {
  applyRaceRewardToEconomy,
  calculateDuplicateRewardScrap,
  calculateRaceReward,
  computeEffectiveCarStats,
  EffectiveCarStatsResult,
  getEquippedPartsForCar,
  loadEconomyState,
  mergeRewardBreakdowns,
  saveEconomyState,
} from './economy';
import { JAMMER_BASE_COOLDOWN_SEC } from './jammer';
import {
  BIOME_CROSSFADE_DURATION_SEC,
  BiomePortalTransitionState,
  createBiomePortalTransition,
  createLaunchSequenceState,
  formatSectorBanner,
  isLaunchSafeTrafficZoneActive,
  LAUNCH_SAFE_TRAFFIC_ZONE_PX,
  LaunchSequenceState,
  PaletteTransitionState,
  renderBiomeTransitionPortal,
  renderLaunchCountdownOverlay,
  StagePalette,
  stepBiomePortalTransition,
  stepLaunchSequence,
  stepPaletteTransition,
} from './visualTransition';
import {
  computeGhostTimeDelta,
  createGhostRecorder,
  formatGhostDelta,
  formatTimeAttackClock,
  GhostRecorderState,
  loadTrackGhost,
  recordGhostSample,
  sampleGhostAtTime,
  saveTrackGhostIfFaster,
} from './timeAttack';
import {
  createInitialDrivingFlowState,
  DrivingFlowState,
  markVehicleCollided,
  markWallScrapeOrCrash,
  renderOvertakeAirStreaks,
  resetDrivingFlowForStage,
  snapshotTrafficPreStep,
  stepDrivingVisualEffects,
  stepJumpFlow,
  stepNearMissPasses,
  syncRaceTelemetry,
} from './drivingFlow';
import {
  AnyTrackId,
  BehaviorArchetype,
  BonusTrackId,
  CANVAS_H,
  CANVAS_W,
  CarId,
  EmpHelicopterState,
  FloatingText,
  FlyingDebris,
  GamePhase,
  GameSettings,
  HudSnapshot,
  InputState,
  InterpolatedGhostPose,
  JetEvent,
  LANE_COUNT,
  LANE_WIDTH,
  LegendaryCarId,
  NemesisState,
  PLAYER_HEIGHT,
  RivalArchetypeActiveMode,
  PLAYER_WIDTH,
  PlayerState,
  PoliceChaosEvent,
  PoliceChaosHeatState,
  RaceTelemetry,
  RewardBreakdown,
  ROAD_CENTER_X,
  ROAD_WIDTH,
  RivalState,
  RoadHazard,
  ShockwaveRing,
  SkidDirection,
  SkidMark,
  SlipstreamState,
  StageId,
  TakedownFlavor,
  TrackGhostRecording,
  TrafficCar,
  Particle,
  WantedLevel,
} from './types';
import {
  ArcadeExplosionSystemState,
  createArcadeExplosionSystemState,
  getArcadeExplosionShakeOffset,
  renderAmbientEffect,
  renderArcadeExplosions,
  renderSkidMarks,
  resetArcadeExplosionSystem,
  resetSkidMarks,
  stepArcadeExplosions,
  stepArcadeExplosionShake,
  triggerArcadeExplosion,
  updateSkidMarks,
} from './visualEffects';

export const CANVAS_FONT_FAMILY = '"Chakra Petch", sans-serif';

export function formatCanvasFont(sizePx: number, italic = true): string {
  return `${italic ? 'italic ' : ''}700 ${Math.max(1, Math.round(sizePx))}px ${CANVAS_FONT_FAMILY}`;
}

const CURVE_PLATE_FONT = formatCanvasFont(7, true);

export const WARNING_VISIBLE_MAX = 2;
export const WARNING_DISPLAY_DURATION_SEC = 1.1;
export const WARNING_FADEOUT_DURATION_SEC = 0.3;
export const WARNING_MAX_OPACITY = 0.85;
export const WARNING_QUEUE_EXPIRY_SEC = 1.5;
export const WARNING_LINE_GAP_PX = 6;
export const WARNING_PILL_PAD_Y = 3;
export const WARNING_PILL_PAD_X = 7;
export const WARNING_PILL_ACCENT_W = 3;
export const WARNING_FONT_MAX_PX = 13;
export const WARNING_FONT_MIN_PX = 11;
export const WARNING_MAX_WIDTH_PX = ROAD_WIDTH - 24; // 168px (12px inner margin each side)
export const WARNING_COLOR_GENERAL = '#ffffff';
export const WARNING_COLOR_GAIN = '#10b981';
export const WARNING_COLOR_DAMAGE = '#ef4444';

export type WarningSlot = 0 | 1;

export interface QueuedWarningActive {
  id: number;
  row: WarningSlot;
  text: string;
  color: string;
  priority: number;
  life: number;
  maxLife: number;
  isTutorial?: boolean;
}

export interface QueuedWarningPending {
  id: number;
  slot: WarningSlot;
  text: string;
  color: string;
  priority: number;
  waitTime: number;
  seq: number;
  isTutorial?: boolean;
}

export interface UnifiedWarningQueueState {
  active: QueuedWarningActive[];
  pending: QueuedWarningPending[];
  nextId: number;
  nextSeq: number;
}

export function classifyEventWarning(
  rawText: string
): { priority: number; color: string; slot: WarningSlot } {
  const text = rawText.trim();
  // Slot 0: Perigo / Status crítico
  const isCriticalDamage =
    /CARRO DESTRUÍDO/i.test(text) ||
    /PRESO/i.test(text) ||
    /^-\d+\s*(HP|%\s*GAS)/i.test(text);
  if (isCriticalDamage) {
    return { priority: 3, color: WARNING_COLOR_DAMAGE, slot: 0 };
  }
  if (/PNEUS FURADOS|PANE EMP|\bEMP\b(?!\s*ANULADO)/i.test(text)) {
    return { priority: 2, color: WARNING_COLOR_DAMAGE, slot: 0 };
  }
  if (/PENALIDADE|MURETA!|ÓLEO!|CONE!|TRANCÃO!|MURO!|TRAFFIC HIT!/i.test(text)) {
    return { priority: 1, color: WARNING_COLOR_DAMAGE, slot: 0 };
  }
  // Slot 1: Bônus / Combos / Recuperação
  if (
    /TAKEDOWN|VIATURA NEUTRALIZADA|JATO SUPERSÔNICO|BÔNUS|DESBLOQUEADO|CHECKPOINT|STUNT FLIP|SUPER REPARO|REPARO|ESCUDO|PERSEGUIÇÃO ENCERRADA|POLÍCIA DESPISTADA|PIT STOP|ABASTECIDO|PULSO|JAMMER|EMP ANULADO/i.test(
      text
    )
  ) {
    return { priority: 2, color: WARNING_COLOR_GAIN, slot: 1 };
  }
  if (/BLOQUEIO|PROCURADO|RIVAL FURIOSO|NÊMESIS|ESTREITAMENTO|SETOR|TANQUE|EXPLOSÃO/i.test(text)) {
    return { priority: 2, color: WARNING_COLOR_GENERAL, slot: 0 };
  }
  if (/FINA!|FINA EXTREMA|POUSO LIMPO|ESTILINGUE|VÁCUO|POSTO À FRENTE|NITRO|\+NOS|\bNOS\b|SOBREVOO|\+\d+%\s*GAS\b|\+\d+\s*HP\b|PIT MANEUVER/i.test(text)) {
    return { priority: 1, color: WARNING_COLOR_GAIN, slot: 1 };
  }
  if (/IMPACTO!|PIT!|SIDE-RAM|RASPÃO|POLÍCIA NA COLA|BAIXO TORQUE|CONTRA-ESTERÇO/i.test(text)) {
    return { priority: 1, color: WARNING_COLOR_GENERAL, slot: 0 };
  }
  if (/\+\d+|RECUPERADO/i.test(text)) {
    return { priority: 0, color: WARNING_COLOR_GAIN, slot: 1 };
  }
  return { priority: 0, color: WARNING_COLOR_GENERAL, slot: 0 };
}

export type HudBannerTone = 'danger' | 'gain' | 'info';

export interface HudBannerEvent {
  id: number;
  text: string;
  tone: HudBannerTone;
}

type HudBannerListener = (event: HudBannerEvent) => void;
type HudBannerClearListener = () => void;

const hudBannerListeners = new Set<HudBannerListener>();
const hudBannerClearListeners = new Set<HudBannerClearListener>();
let nextHudBannerEventId = 1;

export function subscribeHudBannerEvents(listener: HudBannerListener): () => void {
  hudBannerListeners.add(listener);
  return () => {
    hudBannerListeners.delete(listener);
  };
}

export function subscribeHudBannerClear(listener: HudBannerClearListener): () => void {
  hudBannerClearListeners.add(listener);
  return () => {
    hudBannerClearListeners.delete(listener);
  };
}

export function emitHudBannerEvent(rawText: string, tone: HudBannerTone = 'info'): void {
  const text = rawText.trim();
  if (!text) return;
  const ev: HudBannerEvent = { id: nextHudBannerEventId++, text, tone };
  hudBannerListeners.forEach((fn) => fn(ev));
}

export function clearHudBannerQueue(): void {
  hudBannerClearListeners.forEach((fn) => fn());
}

export function createWarningQueueState(): UnifiedWarningQueueState {
  return {
    active: [],
    pending: [],
    nextId: 1,
    nextSeq: 1,
  };
}

function sortPendingWarnings(pending: QueuedWarningPending[]): void {
  pending.sort((a, b) => b.priority - a.priority || a.seq - b.seq);
}

export function enqueueWarningToQueue(
  state: UnifiedWarningQueueState,
  rawText: string,
  isTutorial = false
): void {
  const text = rawText.trim();
  if (!text) return;

  const { priority, color, slot } = classifyEventWarning(text);
  const tone: HudBannerTone =
    color === WARNING_COLOR_DAMAGE
      ? 'danger'
      : color === WARNING_COLOR_GAIN
        ? 'gain'
        : 'info';
  emitHudBannerEvent(text, tone);

  const existingActive = state.active.find((w) => w.text === text);
  if (existingActive) {
    existingActive.life = WARNING_DISPLAY_DURATION_SEC;
    existingActive.maxLife = WARNING_DISPLAY_DURATION_SEC;
    existingActive.color = color;
    existingActive.priority = priority;
    existingActive.row = slot;
    existingActive.isTutorial = isTutorial;
    return;
  }

  const existingPending = state.pending.find((w) => w.text === text);
  if (existingPending) {
    existingPending.waitTime = 0;
    existingPending.color = color;
    existingPending.slot = slot;
    existingPending.priority = Math.max(existingPending.priority, priority);
    existingPending.isTutorial = isTutorial;
    sortPendingWarnings(state.pending);
    return;
  }

  // Dedicated 2-slot rule: Row 0 = Perigo/Status, Row 1 = Bônus/Combos (max 1 active per slot, zero overlap)
  const slotIdx = state.active.findIndex((w) => w.row === slot);
  if (slotIdx === -1) {
    state.active.push({
      id: state.nextId++,
      row: slot,
      text,
      color,
      priority,
      life: WARNING_DISPLAY_DURATION_SEC,
      maxLife: WARNING_DISPLAY_DURATION_SEC,
      isTutorial,
    });
    return;
  }

  const currentInSlot = state.active[slotIdx];
  const canPreempt =
    priority > currentInSlot.priority ||
    (priority === currentInSlot.priority && currentInSlot.life <= WARNING_DISPLAY_DURATION_SEC * 0.72);

  if (canPreempt) {
    if (priority > currentInSlot.priority && currentInSlot.life > 0.25) {
      state.pending.push({
        id: currentInSlot.id,
        slot: currentInSlot.row,
        text: currentInSlot.text,
        color: currentInSlot.color,
        priority: currentInSlot.priority,
        waitTime: 0,
        seq: state.nextSeq++,
        isTutorial: currentInSlot.isTutorial,
      });
      sortPendingWarnings(state.pending);
      if (state.pending.length > 12) {
        state.pending.length = 12;
      }
    }
    state.active[slotIdx] = {
      id: state.nextId++,
      row: slot,
      text,
      color,
      priority,
      life: WARNING_DISPLAY_DURATION_SEC,
      maxLife: WARNING_DISPLAY_DURATION_SEC,
      isTutorial,
    };
    return;
  }

  state.pending.push({
    id: state.nextId++,
    slot,
    text,
    color,
    priority,
    waitTime: 0,
    seq: state.nextSeq++,
    isTutorial,
  });
  sortPendingWarnings(state.pending);
  if (state.pending.length > 12) {
    state.pending.length = 12;
  }
}

export function stepWarningQueue(state: UnifiedWarningQueueState, dt: number): void {
  const safeDt = Math.max(0, dt);
  for (let i = state.active.length - 1; i >= 0; i--) {
    state.active[i].life -= safeDt;
    if (state.active[i].life <= 0) {
      state.active.splice(i, 1);
    }
  }

  for (let i = state.pending.length - 1; i >= 0; i--) {
    state.pending[i].waitTime += safeDt;
    if (state.pending[i].waitTime > WARNING_QUEUE_EXPIRY_SEC) {
      state.pending.splice(i, 1);
    }
  }

  sortPendingWarnings(state.pending);

  for (const targetSlot of [0, 1] as const) {
    if (state.active.some((w) => w.row === targetSlot)) continue;
    const pendIdx = state.pending.findIndex((p) => p.slot === targetSlot);
    if (pendIdx === -1) continue;
    const [next] = state.pending.splice(pendIdx, 1);
    state.active.push({
      id: next.id,
      row: targetSlot,
      text: next.text,
      color: next.color,
      priority: next.priority,
      life: WARNING_DISPLAY_DURATION_SEC,
      maxLife: WARNING_DISPLAY_DURATION_SEC,
      isTutorial: next.isTutorial,
    });
  }
}

export function computeWarningSlotOpacity(life: number): number {
  if (life <= 0) return 0;
  const fade =
    life <= WARNING_FADEOUT_DURATION_SEC
      ? clamp(life / WARNING_FADEOUT_DURATION_SEC, 0, 1)
      : 1;
  return WARNING_MAX_OPACITY * fade;
}

export function computeWarningRowTopY(horizonTopY: number, row: WarningSlot): number {
  const pillHeight = WARNING_FONT_MAX_PX + WARNING_PILL_PAD_Y * 2;
  return row === 0
    ? horizonTopY + WARNING_PILL_PAD_Y + 1
    : horizonTopY + WARNING_PILL_PAD_Y + 1 + pillHeight + WARNING_LINE_GAP_PX;
}

export function fitCanvasWarningText(
  measureWidth: (font: string, value: string) => number,
  text: string,
  maxWidth: number = Math.min(WARNING_MAX_WIDTH_PX, CANVAS_W - 24)
): { fontSize: number; font: string; text: string; width: number } {
  let fontSize = WARNING_FONT_MAX_PX;
  let font = formatCanvasFont(fontSize, true);
  let width = measureWidth(font, text);
  while (fontSize > WARNING_FONT_MIN_PX && width > maxWidth) {
    fontSize -= 1;
    font = formatCanvasFont(fontSize, true);
    width = measureWidth(font, text);
  }
  let fittedText = text;
  if (width > maxWidth && fittedText.length > 4) {
    let end = fittedText.length - 1;
    while (end > 3 && measureWidth(font, `${fittedText.slice(0, end).trimEnd()}…`) > maxWidth) {
      end -= 1;
    }
    fittedText = `${fittedText.slice(0, end).trimEnd()}…`;
    width = measureWidth(font, fittedText);
  }
  return { fontSize, font, text: fittedText, width };
}

export function computeLowHpVignetteAlpha(hpRatio: number, animTimeSec: number): number {
  if (hpRatio >= 0.25) return 0;
  const pulse = 0.5 + 0.5 * Math.sin(animTimeSec * Math.PI * 4);
  return 0.03 + 0.09 * pulse;
}

function triggerHaptic(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore on unsupported browsers
  }
}

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
}

interface PoliceOrganicAiState {
  role: 'flank_squeeze' | 'rear_pit' | 'heavy_ram' | 'front_intercept';
  reactionTimer: number;
  sensedPlayerOff: number;
  sensedPlayerY: number;
  steerVx: number;
  committedTargetOff: number;
  commitTimer: number;
  committedMode: 'flank' | 'pit' | 'dodge' | 'intercept';
  lungeState: 'idle' | 'telegraph' | 'committed';
  lungeTimer: number;
  lungeCooldown: number;
  lungeDir: -1 | 0 | 1;
  lungeTargetOff: number;
  preferredFlank: -1 | 1;
  turboTimer: number;
  turboCooldown: number;
  turboReactionTimer: number;
}

interface BossOrganicDuelAiState {
  reactionTimer: number;
  sensedPlayerOff: number;
  sensedPlayerY: number;
  steerVx: number;
  committedTargetOff: number;
  commitTimer: number;
  committedMode: 'flank' | 'pit' | 'dodge' | 'defend';
  preferredFlank: -1 | 1;
  lungeState: 'idle' | 'telegraph' | 'committed';
  lungeTimer: number;
  lungeCooldown: number;
  lungeDir: -1 | 0 | 1;
  lungeKind: 'side_shove' | 'rear_pit';
  tacticalNosTimer: number;
  tacticalNosCooldown: number;
  pitBiasTimer: number;
  pitModeActive: boolean;
  counterSteerTimer: number;
  counterSteerDir: -1 | 0 | 1;
}

function createBossOrganicDuelAiState(): BossOrganicDuelAiState {
  return {
    reactionTimer: 0.28,
    sensedPlayerOff: 0,
    sensedPlayerY: 220,
    steerVx: 0,
    committedTargetOff: 28,
    commitTimer: 0.85,
    committedMode: 'flank',
    preferredFlank: 1,
    lungeState: 'idle',
    lungeTimer: 0,
    lungeCooldown: 1.9,
    lungeDir: 0,
    lungeKind: 'side_shove',
    tacticalNosTimer: 0,
    tacticalNosCooldown: 4.0,
    pitBiasTimer: 4.2,
    pitModeActive: false,
    counterSteerTimer: 0,
    counterSteerDir: 0,
  };
}

export type FleetSheetId = 1 | 2 | 3 | 4 | 5 | 6;

export interface FleetSpriteCell {
  sheet: FleetSheetId;
  col: number;
  row: number;
}

export interface SelectedCarSpriteState extends FleetSpriteCell {
  carId: CarId;
}

export type GameSettingsWithSprite = GameSettings & {
  selectedCarSprite?: SelectedCarSpriteState;
};

export const CAR_FLEET_SPRITE_CELLS: Record<CarId, FleetSpriteCell> = {
  // 6 Base Cars
  apex_gt96: { sheet: 6, col: 0, row: 0 },
  torino_turbo: { sheet: 1, col: 2, row: 0 },
  vulcan_v6: { sheet: 6, col: 2, row: 0 },
  interceptor_rs: { sheet: 1, col: 0, row: 0 },
  ironclad_4x4: { sheet: 2, col: 1, row: 0 },
  cobra_s200: { sheet: 5, col: 0, row: 1 },
  // 25 Legendary Cars
  blackbird_v8: { sheet: 5, col: 1, row: 1 },
  chrono_85: { sheet: 1, col: 0, row: 0 },
  shadow_2000: { sheet: 5, col: 1, row: 1 },
  champs_53: { sheet: 2, col: 0, row: 0 },
  dominator_rt: { sheet: 1, col: 1, row: 0 },
  ecto_59: { sheet: 5, col: 2, row: 1 },
  akina_86: { sheet: 6, col: 4, row: 0 },
  midnight_devil_z: { sheet: 6, col: 2, row: 0 },
  silverstone_f1: { sheet: 1, col: 3, row: 0 },
  countach_lp88: { sheet: 1, col: 2, row: 0 },
  testa_rossa_89: { sheet: 6, col: 0, row: 0 },
  autobahn_konig: { sheet: 5, col: 1, row: 1 },
  war_rig_v8: { sheet: 3, col: 3, row: 0 },
  cyber_katana: { sheet: 1, col: 4, row: 0 },
  havana_cruiser_59: { sheet: 2, col: 2, row: 0 },
  siberia_rally_pro: { sheet: 5, col: 1, row: 0 },
  enforcer_swat: { sheet: 4, col: 0, row: 0 },
  golias_monster: { sheet: 4, col: 3, row: 0 },
  phantom_lmp: { sheet: 1, col: 3, row: 0 },
  diablo_canyon_gt: { sheet: 5, col: 0, row: 1 },
  hyperion_2099: { sheet: 6, col: 4, row: 0 },
  golden_apex: { sheet: 6, col: 3, row: 0 },
  nemesis_x1: { sheet: 6, col: 1, row: 0 },
  omega_prototype: { sheet: 6, col: 4, row: 0 },
  apex_tricolor: { sheet: 5, col: 0, row: 0 },
};

const FLEET_SHEET_META: Record<
  FleetSheetId,
  { cols: number; rows: number; srcs: string[]; allowInteriorKeyCells: Set<string> | null }
> = {
  1: {
    cols: 5,
    rows: 1,
    srcs: ['/sprites/car_sheet1.jpg', '/assets/aistudio/car_sheet1_90e4e69e.jpg'],
    allowInteriorKeyCells: null,
  },
  2: {
    cols: 5,
    rows: 1,
    srcs: ['/sprites/car_sheet2.jpg', '/assets/aistudio/car_sheet2_2ae8bebe.jpg'],
    allowInteriorKeyCells: null,
  },
  3: {
    cols: 5,
    rows: 1,
    srcs: ['/sprites/car_sheet3.jpg', '/assets/aistudio/car_sheet3_46de908c.jpg'],
    allowInteriorKeyCells: null,
  },
  4: {
    cols: 5,
    rows: 1,
    srcs: ['/sprites/car_sheet4.jpg', '/assets/aistudio/car_sheet4_c89819c6.jpg'],
    allowInteriorKeyCells: null,
  },
  5: {
    cols: 5,
    rows: 2,
    srcs: ['/sprites/car_sheet5.jpg', '/assets/aistudio/car_sheet5_671aecfb.jpg'],
    allowInteriorKeyCells: new Set<string>(['2,0', '3,0', '4,0']),
  },
  6: {
    cols: 5,
    rows: 1,
    srcs: ['/sprites/car_sheet6.jpg', '/assets/aistudio/car_sheet6_59f54f2d.jpg'],
    allowInteriorKeyCells: null,
  },
};

export function getFleetSpriteCellForCar(carId: CarId): FleetSpriteCell {
  return CAR_FLEET_SPRITE_CELLS[carId] ?? CAR_FLEET_SPRITE_CELLS.apex_gt96;
}

const SELECTED_CAR_SPRITE_STORAGE_KEY = 'road_fighter_selected_car_sprite_v1';

function isValidFleetCell(cell: Partial<FleetSpriteCell> | null | undefined): cell is FleetSpriteCell {
  if (!cell || typeof cell.sheet !== 'number' || typeof cell.col !== 'number' || typeof cell.row !== 'number') {
    return false;
  }
  const meta = FLEET_SHEET_META[cell.sheet as FleetSheetId];
  if (!meta) return false;
  return (
    Number.isInteger(cell.col) &&
    Number.isInteger(cell.row) &&
    cell.col >= 0 &&
    cell.col < meta.cols &&
    cell.row >= 0 &&
    cell.row < meta.rows
  );
}

export function loadSavedSelectedCarSprite(carId: CarId): SelectedCarSpriteState | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(SELECTED_CAR_SPRITE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SelectedCarSpriteState>;
    if (parsed.carId === carId && isValidFleetCell(parsed)) {
      return {
        carId,
        sheet: parsed.sheet,
        col: parsed.col,
        row: parsed.row,
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export function saveSelectedCarSprite(sel: SelectedCarSpriteState): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(SELECTED_CAR_SPRITE_STORAGE_KEY, JSON.stringify(sel));
  } catch {
    // Ignore storage write errors
  }
}

export function resolveSelectedPlayerSpriteState(
  carId: CarId,
  candidate?: Partial<SelectedCarSpriteState> | null
): SelectedCarSpriteState {
  if (candidate && candidate.carId === carId && isValidFleetCell(candidate)) {
    return {
      carId,
      sheet: candidate.sheet,
      col: candidate.col,
      row: candidate.row,
    };
  }
  const saved = loadSavedSelectedCarSprite(carId);
  if (saved) return saved;
  const mapped = getFleetSpriteCellForCar(carId);
  return {
    carId,
    sheet: mapped.sheet,
    col: mapped.col,
    row: mapped.row,
  };
}

function extractFleetSheetCellsFromImage(
  img: HTMLImageElement,
  cols: number,
  rows: number,
  allowInteriorKeyCells: Set<string> | null
): HTMLCanvasElement[] | null {
  try {
    const sheetW = img.naturalWidth;
    const sheetH = img.naturalHeight;
    const cellW = Math.floor(sheetW / cols);
    const cellH = Math.floor(sheetH / rows);
    if (cellW < 12 || cellH < 12) return null;

    const outCells: HTMLCanvasElement[] = [];
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const sx = col * cellW;
        const sw = col === cols - 1 ? sheetW - sx : cellW;
        const sy = row * cellH;
        const sh = row === rows - 1 ? sheetH - sy : cellH;

        const cellCanvas = document.createElement('canvas');
        cellCanvas.width = sw;
        cellCanvas.height = sh;
        const cellCtx = cellCanvas.getContext('2d', { willReadFrequently: true });
        if (!cellCtx) return null;
        cellCtx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

        const imgData = cellCtx.getImageData(0, 0, sw, sh);
        const data = imgData.data;
        const total = sw * sh;

        // 1. Exterior flood-fill BFS from all 4 cell borders: removes lime-green JPG background + olive cast shadow outside the dark vehicle outline while protecting green cars
        const visited = new Uint8Array(total);
        const queue = new Int32Array(total);
        let qHead = 0;
        let qTail = 0;

        const isOuterChromaOrShadow = (p: number): boolean => {
          const a = data[p + 3];
          if (a === 0) return true;
          const r = data[p];
          const g = data[p + 1];
          const b = data[p + 2];
          if (g > 125 && g > r * 1.12 && g > b * 1.25) return true;
          return g > 76 && g > r * 1.08 && g > b * 1.26 && (g > b * 1.75 || b < 48);
        };

        const enqueueIfOuter = (idx: number) => {
          if (visited[idx]) return;
          if (isOuterChromaOrShadow(idx * 4)) {
            visited[idx] = 1;
            data[idx * 4 + 3] = 0;
            queue[qTail++] = idx;
          }
        };

        for (let x = 0; x < sw; x++) {
          enqueueIfOuter(x);
          enqueueIfOuter((sh - 1) * sw + x);
        }
        for (let y = 1; y < sh - 1; y++) {
          enqueueIfOuter(y * sw);
          enqueueIfOuter(y * sw + (sw - 1));
        }

        while (qHead < qTail) {
          const cur = queue[qHead++];
          const cx = cur % sw;
          const cy = Math.floor(cur / sw);
          if (cx > 0) enqueueIfOuter(cur - 1);
          if (cx < sw - 1) enqueueIfOuter(cur + 1);
          if (cy > 0) enqueueIfOuter(cur - sw);
          if (cy < sh - 1) enqueueIfOuter(cur + sw);
        }

        // 2. Interior chroma-key pass ONLY on motorcycles (no green paint, clears small handlebar/arm gaps)
        if (allowInteriorKeyCells?.has(`${col},${row}`)) {
          for (let idx = 0; idx < total; idx++) {
            const p = idx * 4;
            if (data[p + 3] === 0) continue;
            const r = data[p];
            const g = data[p + 1];
            const b = data[p + 2];
            if (g > 125 && g > r * 1.12 && g > b * 1.25) {
              data[p + 3] = 0;
            }
          }
        }

        // 3a. Clean weak greenish JPG edge pixels bordering transparent areas
        const toErase: number[] = [];
        for (let y = 0; y < sh; y++) {
          for (let x = 0; x < sw; x++) {
            const idx = y * sw + x;
            const p = idx * 4;
            if (data[p + 3] === 0) continue;
            const hasTransparentNeighbor =
              (x > 0 && data[(idx - 1) * 4 + 3] === 0) ||
              (x < sw - 1 && data[(idx + 1) * 4 + 3] === 0) ||
              (y > 0 && data[(idx - sw) * 4 + 3] === 0) ||
              (y < sh - 1 && data[(idx + sw) * 4 + 3] === 0);
            if (!hasTransparentNeighbor) continue;
            const r = data[p];
            const g = data[p + 1];
            const b = data[p + 2];
            if (g > 110 && g > r * 1.08 && g > b * 1.22 && (g > b * 1.65 || b < 55)) {
              toErase.push(p);
            }
          }
        }
        for (let i = 0; i < toErase.length; i++) {
          data[toErase[i] + 3] = 0;
        }

        // 3b. Connected-component island filter (8-way BFS on opaque pixels alpha > 20)
        const compLabel = new Int32Array(total);
        const compQueue = new Int32Array(total);
        let currentLabel = 0;
        let bestLabel = 0;
        let bestCount = -1;
        let bestCenterDistSq = Infinity;
        const centerX = sw * 0.5;
        const centerY = sh * 0.5;

        for (let startIdx = 0; startIdx < total; startIdx++) {
          if (compLabel[startIdx] !== 0 || data[startIdx * 4 + 3] <= 20) continue;
          currentLabel++;
          let cHead = 0;
          let cTail = 0;
          compLabel[startIdx] = currentLabel;
          compQueue[cTail++] = startIdx;
          let count = 0;
          let minDistSq = Infinity;

          while (cHead < cTail) {
            const cur = compQueue[cHead++];
            count++;
            const cx = cur % sw;
            const cy = Math.floor(cur / sw);
            const dSq = (cx - centerX) * (cx - centerX) + (cy - centerY) * (cy - centerY);
            if (dSq < minDistSq) minDistSq = dSq;

            const xMin = cx > 0 ? cx - 1 : 0;
            const xMax = cx < sw - 1 ? cx + 1 : sw - 1;
            const yMin = cy > 0 ? cy - 1 : 0;
            const yMax = cy < sh - 1 ? cy + 1 : sh - 1;
            for (let ny = yMin; ny <= yMax; ny++) {
              const rowOff = ny * sw;
              for (let nx = xMin; nx <= xMax; nx++) {
                const nIdx = rowOff + nx;
                if (compLabel[nIdx] === 0 && data[nIdx * 4 + 3] > 20) {
                  compLabel[nIdx] = currentLabel;
                  compQueue[cTail++] = nIdx;
                }
              }
            }
          }

          if (count > bestCount || (count === bestCount && minDistSq < bestCenterDistSq)) {
            bestCount = count;
            bestLabel = currentLabel;
            bestCenterDistSq = minDistSq;
          }
        }

        if (bestLabel > 0) {
          for (let idx = 0; idx < total; idx++) {
            if (compLabel[idx] !== bestLabel) {
              data[idx * 4 + 3] = 0;
            }
          }
        }

        // 3c. Gentle border & semi-transparent despill
        for (let y = 0; y < sh; y++) {
          for (let x = 0; x < sw; x++) {
            const idx = y * sw + x;
            const p = idx * 4;
            const a = data[p + 3];
            if (a === 0) continue;
            const isSemiTransparent = a < 245;
            const hasTransparentNeighbor =
              (x > 0 && data[(idx - 1) * 4 + 3] === 0) ||
              (x < sw - 1 && data[(idx + 1) * 4 + 3] === 0) ||
              (y > 0 && data[(idx - sw) * 4 + 3] === 0) ||
              (y < sh - 1 && data[(idx + sw) * 4 + 3] === 0);
            if (!isSemiTransparent && !hasTransparentNeighbor) continue;
            if (a < 64) {
              data[p + 3] = 0;
              continue;
            }
            const r = data[p];
            const g = data[p + 1];
            const b = data[p + 2];
            if (g > r && g > b) {
              data[p + 1] = Math.min(r, b);
            }
          }
        }

        cellCtx.putImageData(imgData, 0, 0);

        // 4. Auto-trim transparent edges (0° upright orientation preserved)
        let minX = sw;
        let minY = sh;
        let maxX = -1;
        let maxY = -1;
        for (let y = 0; y < sh; y++) {
          for (let x = 0; x < sw; x++) {
            const alpha = data[(y * sw + x) * 4 + 3];
            if (alpha > 20) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (maxX < minX || maxY < minY) {
          minX = 0;
          minY = 0;
          maxX = sw - 1;
          maxY = sh - 1;
        }
        const trimW = maxX - minX + 1;
        const trimH = maxY - minY + 1;

        const outCanvas = document.createElement('canvas');
        outCanvas.width = trimW;
        outCanvas.height = trimH;
        const outCtx = outCanvas.getContext('2d');
        if (!outCtx) return null;
        outCtx.imageSmoothingEnabled = false;
        outCtx.drawImage(cellCanvas, minX, minY, trimW, trimH, 0, 0, trimW, trimH);
        outCells.push(outCanvas);
      }
    }

    return outCells;
  } catch {
    return null;
  }
}

const sharedFleetSheets: Partial<Record<FleetSheetId, HTMLCanvasElement[]>> = {};
let sharedFleetLoadStarted = false;
const sharedFleetListeners = new Set<() => void>();

function notifySharedFleetListeners(): void {
  sharedFleetListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore listener errors
    }
  });
}

export function ensureSharedFleetSpritesLoaded(): void {
  if (sharedFleetLoadStarted || typeof Image === 'undefined' || typeof document === 'undefined') return;
  sharedFleetLoadStarted = true;

  const sheetIds: FleetSheetId[] = [1, 2, 3, 4, 5, 6];
  for (const sheetId of sheetIds) {
    const meta = FLEET_SHEET_META[sheetId];
    let attemptIdx = 0;
    const tryNext = () => {
      if (attemptIdx >= meta.srcs.length) return;
      const src = meta.srcs[attemptIdx++];
      const img = new Image();
      img.onload = () => {
        if (img.naturalWidth < 40 || img.naturalHeight < 20) {
          tryNext();
          return;
        }
        const cells = extractFleetSheetCellsFromImage(
          img,
          meta.cols,
          meta.rows,
          meta.allowInteriorKeyCells
        );
        if (cells && cells.length === meta.cols * meta.rows) {
          sharedFleetSheets[sheetId] = cells;
          notifySharedFleetListeners();
        } else {
          tryNext();
        }
      };
      img.onerror = () => {
        tryNext();
      };
      img.src = src;
    };
    tryNext();
  }
}

export function subscribeSharedFleetSprites(listener: () => void): () => void {
  ensureSharedFleetSpritesLoaded();
  sharedFleetListeners.add(listener);
  return () => {
    sharedFleetListeners.delete(listener);
  };
}

export function getSharedFleetSpriteByCell(cell: FleetSpriteCell): HTMLCanvasElement | null {
  ensureSharedFleetSpritesLoaded();
  const meta = FLEET_SHEET_META[cell.sheet];
  const cells = sharedFleetSheets[cell.sheet];
  if (!meta || !cells) return null;
  if (cell.col < 0 || cell.col >= meta.cols || cell.row < 0 || cell.row >= meta.rows) {
    return null;
  }
  return cells[cell.row * meta.cols + cell.col] ?? null;
}

interface FleetSpriteBank {
  sheet1?: HTMLCanvasElement[];
  sheet2?: HTMLCanvasElement[];
  sheet3?: HTMLCanvasElement[];
  sheet4?: HTMLCanvasElement[];
  sheet5?: {
    greenTuned: HTMLCanvasElement;
    whiteOffroadSuv: HTMLCanvasElement;
    redSportMoto: HTMLCanvasElement;
    policeMoto: HTMLCanvasElement;
    blackChopper: HTMLCanvasElement;
    orangeSupercar: HTMLCanvasElement;
    blackCoupe: HTMLCanvasElement;
    whiteInterceptor: HTMLCanvasElement;
  };
  sheet6?: HTMLCanvasElement[];
}

export const directEngineInput: InputState = {
  left: false,
  right: false,
  steerAxis: 0,
  accelerate: false,
  brake: false,
  shiftJustPressed: false,
  nosJustPressed: false,
  autoGas: false,
};

let activeRoadFighterEngine: RoadFighterEngine | null = null;
const inputResetSubscribers = new Set<() => void>();

export function getActiveRoadFighterEngine(): RoadFighterEngine | null {
  return activeRoadFighterEngine;
}

export function registerInputResetListener(listener: () => void): () => void {
  inputResetSubscribers.add(listener);
  return () => {
    inputResetSubscribers.delete(listener);
  };
}

export function resetInputs(): void {
  directEngineInput.left = false;
  directEngineInput.right = false;
  directEngineInput.steerAxis = 0;
  directEngineInput.accelerate = false;
  directEngineInput.brake = false;
  directEngineInput.shiftJustPressed = false;
  directEngineInput.nosJustPressed = false;
  if (activeRoadFighterEngine && activeRoadFighterEngine.input !== directEngineInput) {
    activeRoadFighterEngine.input.left = false;
    activeRoadFighterEngine.input.right = false;
    activeRoadFighterEngine.input.steerAxis = 0;
    activeRoadFighterEngine.input.accelerate = false;
    activeRoadFighterEngine.input.brake = false;
    activeRoadFighterEngine.input.shiftJustPressed = false;
    activeRoadFighterEngine.input.nosJustPressed = false;
  }
  for (const listener of inputResetSubscribers) {
    try {
      listener();
    } catch {
      // Ignore detached UI listeners during teardown
    }
  }
}

export class RoadFighterEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private canvasH = CANVAS_H;
  private sprites: SpriteBank;
  private fleetSprites: FleetSpriteBank = {};
  private unsubscribeSharedFleet: (() => void) | null = null;
  private selectedPlayerSprite: SelectedCarSpriteState = resolveSelectedPlayerSpriteState('apex_gt96');
  private currentCurve = 0;
  private curvePushVx = 0;
  private currentRoadSlope = 0;
  private prevRawRoadSlope = 0;
  private crestUnloadTimer = 0;
  private crestUnloadCooldown = 0;
  private activeCrestOcclusionFactor = 0;
  private cameraOffsetX = 0;
  private playerVisualRot = 0;
  private nemesisVisualRot = 0;
  private rivalBossVisualRot = 0;
  private trafficVisualRotMap = new Map<number, number>();
  private rankingRivalVisualRotMap = new Map<number, number>();
  public audio: ArcadeAudioEngine;
  private onSnapshot: (snap: HudSnapshot) => void;

  private rafId: number | null = null;
  private lastTimeMs = 0;
  private lastHudEmitMs = 0;

  private selectedPlayableVehicleId: PlayableVehicleId = loadSavedPlayableVehicleId();
  private cachedEffectiveCarId: CarId | null = null;
  private cachedEffectiveVehicleId: PlayableVehicleId | null = null;
  private cachedEffectiveEconomy: EconomyState | null = null;
  private cachedEffectiveCarResult: EffectiveCarStatsResult | null = null;

  private phase: GamePhase = 'title';
  private settings: GameSettingsWithSprite = {
    mode: 'arcade',
    mirrorMode: false,
    difficultySystem: 'standard',
    standardDifficulty: 'medium',
    carId: 'apex_gt96',
    vehicleId: loadSavedPlayableVehicleId(),
    selectedCarSprite: resolveSelectedPlayerSpriteState('apex_gt96'),
    neonColor: 'green',
    takedownStartStage: 1,
    selectedStage: 1,
    bonusTrackId: 'rio_de_janeiro',
    transmission: 'MANUAL',
  };

  private stageId: StageId = 1;
  private get activeTrackId(): AnyTrackId {
    return this.settings.bonusTrackId ?? this.stageId;
  }
  private sectorCount = 1;
  private get effectiveSectorLevel(): number {
    return Math.max(this.stageId, this.sectorCount);
  }
  private distanceMeters = 0;
  private totalDistanceMeters = 0;
  private rioCurrentLap = 1;
  private rioLapStartTimeSec = 0;
  private rioBestLapTimeSec: number | null = null;
  private rioLastLapTimeSec: number | null = null;
  private readonly rioSectorScratch: RioSectorSample = {
    sectorId: 1,
    sectorName: 'ZONA SUL',
    lapMeters: 0,
    lapProgress: 0,
    w1: 1,
    w2: 0,
    w3: 0,
    roadWidthMeters: 14,
    miranteFactor: 0,
  };
  private wantedLevel: WantedLevel = 0;
  private chaosHeatState: PoliceChaosHeatState = createInitialPoliceChaosHeatState(0);
  private evadeState: PoliceEvadeState = createInitialPoliceEvadeState();
  private caduState: CaduState = createInitialCaduState();
  private drivingFlowState: DrivingFlowState = createInitialDrivingFlowState();
  private apexExitState: ApexExitState = createApexExitState();
  private theRunState: TheRunRaceState | null = null;
  private lastSyncedSectorRank = 0;
  private chaosEventThisFrame = false;
  private campaignSpecialAttackCooldown = 0;
  private hadActiveCampaignSpecial = false;
  private finalHeliRetreatY = 0;
  private unlockedTakedownStage: StageId = 1;
  private unlockedCampaignStage: StageId = 1;
  private stageRecords: Record<StageId, number> = createEmptyStageRecords();
  private rival: RivalState | null = null;
  private rivalDefeatedTimer = 0;
  private takedownVictoryKind: 'ko' | 'finish' | null = null;
  private playerDestroyedInDuel = false;
  private lastLossByCrash = false;
  private isRunValid = true;
  private score = 0;
  private highScore = 0;
  private stageTimeSec = 0;
  private crashesInStage = 0;
  private policeNeutralizedCount = 0;
  private endReason: HudSnapshot['endReason'] = null;
  private bannerText: string | null = null;
  private bannerTimer = 0;
  private vsBanner: {
    kind: 'rival' | 'nemesis';
    headline: string;
    opponentName: string;
    title: string;
    drivingStyle: string;
    timer: number;
    maxTimer: number;
  } | null = null;
  private careerStats: CareerStats = loadCareerStats();
  private unlockState: UnlockState = loadUnlockState();
  private economyState = loadEconomyState();
  private lastRewardBreakdown: RewardBreakdown | null = null;
  private newlyUnlockedCars: LegendaryCarId[] = [];
  private newlyUnlockedBonusTracks: BonusTrackId[] = [];
  private police3StarReachedThisRun = false;
  private police5StarElapsedSec = 0;
  private escapedPolice3StarsThisRun = false;
  private survivedPolice5Stars60sThisRun = false;
  private lightningFlashAlpha = 0;
  private lightningCooldown = 4.5;
  private hudStaticTimer = 0;
  private jumpRampCooldown = 5.5;
  private checkpointPositions: number[] = [];
  private nextCheckpointIndex = 0;
  private checkpointTimeSec = CHECKPOINT_INITIAL_TIME_SEC;
  private checkpointFlashTimer = 0;
  private empHeli: EmpHelicopterState = createEmpHelicopterState();
  private policeAlertCooldown = 0;
  private policeAiMap = new Map<number, PoliceOrganicAiState>();
  private rivalOrganicAi: BossOrganicDuelAiState = createBossOrganicDuelAiState();
  private nemesisOrganicAi: BossOrganicDuelAiState = createBossOrganicDuelAiState();
  private shockwaves: ShockwaveRing[] = [];
  private roadsideSpawnTimer = 0.7;
  private roadblockSpawnTimer = 6.5;
  private pendingRoadblockWarningTimer = 0;
  private policeWavePhase: 'cooldown' | 'warning' | 'active' = 'cooldown';
  private policeWaveNumber = 0;
  private policeWaveCooldownTimer = 5.5;
  private policeWaveWarningTimer = 0;
  private policeWaveWarningDuration = 2.4;
  private policeWavePendingUnits = 0;
  private policeWaveTargetCount = 0;
  private policeWaveSpawnIntervalTimer = 0;
  private policeWaveActiveElapsedSec = 0;
  private policeWaveHadUnitsOnTrack = false;
  private policeWaveUsedFrontCut = false;
  private readonly playerCombatMaxHpMult = 1.28;
  private nemesisBossHitCooldown = 0;
  private nemesisDuelSpeedKmh = 200;
  private kaitoSpawnedThisRun = false;
  private nemesisTimerCalibrated = true;
  private countedBeatenRivalKeys = new Set<string>();
  private nemesisEnvSlamCooldown = 0;
  private rivalEnvSlamCooldown = 0;
  private playerRacerContactSlowTimer = 0;
  private playerRacerSlowCapKmh = 9999;
  private playerRacerFrictionActive = false;
  private playerRacerFrictionCapKmh = 9999;
  private playerRacerRefSpeedKmh = 0;
  private nemesisContactSlowTimer = 0;
  private nemesisFrictionActive = false;
  private nemesisFrictionPrev = false;
  private rivalBossContactSlowTimer = 0;
  private rivalBossFrictionActive = false;
  private rivalBossFrictionPrev = false;
  private trafficCrashBustRecoveryTimer = 0;
  private readonly streetRacerSlowIds = new Int32Array(32);
  private readonly streetRacerSlowTimers = new Float32Array(32);
  private readonly streetRacerFrictionIds = new Int32Array(32);
  private streetRacerFrictionCount = 0;
  private readonly streetRacerFrictionPrevIds = new Int32Array(32);
  private streetRacerFrictionPrevCount = 0;
  private nemesisKoSpinTimer = 0;
  private nemesisKoSpinDir: -1 | 1 = 1;
  private nemesisKoSpinAngle = 0;
  private nemesisKoX = 0;
  private nemesisKoY = 0;
  private nemesisKoRoadOffsetX = 0;
  private nemesisKoVx = 0;
  private nemesisKoSpeedKmh = 0;
  private whiteFlashScratchCanvas: HTMLCanvasElement | null = null;
  private whiteFlashScratchCtx: CanvasRenderingContext2D | null = null;
  private caduSmoothShiftRemainingPx = 0;
  private caduSmoothShiftVelPx = 0;
  private caduSmoothSteerBlend = 0;
  private caduSkidRampTimer = 0;
  // Pre-allocated scratch containers for zero-allocation update/render loops
  private readonly speedStepOptsScratch: {
    isRaining: boolean;
    carId: CarId;
    overdriveSpeedBonusKmh: number;
    carProfile: (typeof CAR_SPECS)[CarId]['physics'];
    roadSlopeGrade: number;
  } = {
    isRaining: false,
    carId: 'apex_gt96',
    overdriveSpeedBonusKmh: 0,
    carProfile: CAR_SPECS.apex_gt96.physics,
    roadSlopeGrade: 0,
  };
  private readonly weightDriftOptsScratch: {
    tcsEnabled: boolean;
    driveMode: 'DRIVE' | 'SPORT';
    centrifugalForce: number;
    maxSpeedKmh: number;
    isRaining: boolean;
    currentCurvature: number;
    crestUnloadActive: boolean;
  } = {
    tcsEnabled: true,
    driveMode: 'DRIVE',
    centrifugalForce: 0,
    maxSpeedKmh: 360,
    isRaining: false,
    currentCurvature: 0,
    crestUnloadActive: false,
  };
  private readonly wallImpactCtxScratch: GuardrailImpactContext = {
    lateralApproachSpeedPx: 0,
    steerAngle: 0,
    inCurve: false,
  };
  private readonly sceneryBoundsAtYScratch = { roadLeftX: 0, roadRightX: 0 };
  private renderCacheTrackId: AnyTrackId = 1;
  private renderCacheProgress = 0;
  private renderCacheStageDist = 1000;
  private readonly getSceneryRoadBoundsAtY = (screenY: number): { roadLeftX: number; roadRightX: number } => {
    const yProg = this.getProgressAtScreenY(screenY, this.renderCacheProgress, this.renderCacheStageDist);
    const b = getEffectiveRoadBoundsAtWorldY(
      this.renderCacheTrackId,
      this.getWorldYAtScreenY(screenY),
      yProg,
      this.settings.mirrorMode,
      this.effectiveSectorLevel
    );
    this.sceneryBoundsAtYScratch.roadLeftX = Math.floor(b.left);
    this.sceneryBoundsAtYScratch.roadRightX = Math.ceil(b.right);
    return this.sceneryBoundsAtYScratch;
  };
  private rankingRivalPhysics = new Map<
    number,
    {
      rankPosition: number;
      duelActive: boolean;
      duelCompleted: boolean;
      duelDistanceMeters: number;
      lastRawGap: number;
      roadOffsetX: number;
      targetRoadOffsetX: number;
      lateralVx: number;
      steerAngle: number;
      hitCooldown: number;
      envHitCooldown: number;
      hitFlashTimer: number;
      shoveTimer: number;
      contactSlowTimer: number;
      frictionActive: boolean;
      counterSteerTimer: number;
      counterSteerDir: -1 | 0 | 1;
      speedBonusMps: number;
      currentMps: number;
      enteredVisibleDuel: boolean;
      duelDurationTargetSec: number;
      totalDuelElapsedSec: number;
      defendCooldown: number;
      laneDecisionTimer: number;
      duelTimer: number;
      counterAttackTimer: number;
      wasOvertakenLocal: boolean;
      lastDistanceMeters: number;
      hp: number;
      maxHp: number;
      takedownDefeated: boolean;
      isNeutralized: boolean;
      takedownSpinTimer: number;
      takedownSpinAngle: number;
      takedownSpinDir: -1 | 0 | 1;
      takedownAwarded: boolean;
      archetype: BehaviorArchetype;
      archetypeIntensity: number;
      archetypeTimer?: number;
      archetypeActiveMode?: RivalArchetypeActiveMode;
      nitroTimer: number;
      nitroCooldown: number;
      isUsingNitro: boolean;
      lockedSpriteIndex: number;
      lockedFleetSprite: HTMLCanvasElement | null;
    }
  >();
  private lockedRivalBossFleetSprite: HTMLCanvasElement | null = null;
  private lockedRivalBossStageKey: StageId = 1;
  private lockedNemesisFleetSprite: HTMLCanvasElement | null = null;
  private lockedNemesisSpriteInitialized = false;
  private lockedTrafficRacerSprites = new Map<number, HTMLCanvasElement | null>();
  private mtvPairCooldowns = new Map<string, number>();
  private bustedSirenTick = 0;
  private breachedRoadblockIds = new Set<number>();
  private pendingStatsDistanceKm = 0;
  private pendingStatsMaxSpeedKmh = 0;
  private pendingStatsRivalsDefeated = 0;
  private pendingStatsNemesesDefeated = 0;
  private pendingStatsTakedowns = 0;
  private pendingStatsNearMisses = 0;
  private pendingStatsPerfectStuntFlips = 0;
  private pendingStatsPolice5StarEscapes = 0;
  private statsFlushTimer = 0;

  private ghostRecorder: GhostRecorderState = createGhostRecorder();
  private activeGhost: TrackGhostRecording | null = null;
  private activeGhostPose: InterpolatedGhostPose | null = null;
  private ghostTrail: Array<{ roadOffsetX: number; worldY: number; nosActive: boolean; alpha: number }> = [];
  private timeAttackDeltaSec: number | null = null;
  private timeAttackBestSec: number | null = null;
  private timeAttackNewRecord = false;
  private timeAttackBeatGhost = false;

  private trackDistance = 0;
  private animTime = 0;
  private cameraZoom = 1.0;
  private hitstopTimer = 0;
  private shakeTrauma = 0;
  private shakeDirX = 0;
  private shakeDirY = 0;
  private doorGrindSparkTimer = 0;
  private doorGrindAudioTimer = 0;
  private doorGrindPlayerDamageAccum = 0;
  private npcSkidAudioCooldown = 0;
  private trafficSpawnTimer = 0.8;
  private fuelCarSpawnTimer = 18;
  private fuelCanSpawnTimer = 11;
  private nextRepairDistanceMeters = REPAIR_SPAWN_INTERVAL_METERS;
  private superRepairSpawnsInRace = 0;
  private lastSuperRepairDistanceMeters = -SUPER_REPAIR_MIN_SPACING_METERS;
  private nextEntityId = 1;
  private paletteTransition: PaletteTransitionState | null = null;
  private biomePortalTransition: BiomePortalTransitionState | null = null;
  private activePalette: StagePalette = STAGES[1].palette;
  private activeNightAlpha = 0;
  private activeSkyTopOverride: string | null = null;
  private crossingPortalY: number | null = null;
  private crossingPortalLabel = '';
  private launchSequence: LaunchSequenceState = createLaunchSequenceState(false);
  private launchRampEase = 1;
  private topHudInsetCssPx = 0;
  private topHudContainerCssH = 0;
  private downshiftBrakeTimer = 0;
  private prevStageIdForHorizon: AnyTrackId = 1;
  private horizonFadeAlpha = 1;
  private canvasFontPreloaded = false;
  private lowTorqueAlertCooldown = 0;
  private narrowWarningSent = false;

  private player: PlayerState;
  private activeTrackProfile: TrackProfile = DEFAULT_TRACK_PROFILE;
  private readonly rushPhysics = new RushN64Physics();
  private rushLastOutput: RushN64StepOutput | null = null;
  private lastFrameDt = 1 / 60;
  private pitStopState: PitStopState = createInitialPitStopState();
  private steerSensitivity: SteerSensitivity = 'standard';
  public readonly input: InputState = directEngineInput;
  private readonly handleWindowBlurForInput = () => {
    this.resetInputs();
  };
  private readonly handleVisibilityChangeForInput = () => {
    this.resetInputs();
  };

  private traffic: TrafficCar[] = [];
  private hazards: RoadHazard[] = [];
  private skidMarks: SkidMark[] = [];
  private warningQueue: UnifiedWarningQueueState = createWarningQueueState();
  private particles: Particle[] = [];
  private flyingDebris: FlyingDebris[] = [];
  private arcadeExplosions: ArcadeExplosionSystemState = createArcadeExplosionSystemState();
  private rainDrops: RainDrop[] = [];
  private jet: JetEvent = { active: false, x: 0, y: 0, triggeredThisStage: false };
  private nemesis: NemesisState = createInitialNemesisState();
  private tutorialEnabled = true;
  private slipstreamState: SlipstreamState = 'INACTIVE';
  private slipstreamCharge = 0; // 0..1 normalized non-linear slingshot charge
  private slipstreamCoyoteTimer = 0; // 0.18s (180ms) coyote grace before decay
  private slipstreamBoostTimer = 0; // 1.65s full overtake slingshot boost
  private slipstreamActiveTarget: {
    kind: 'RIVAL' | 'NEMESIS' | 'RACER' | 'TRAFFIC';
    x: number;
    y: number;
    w: number;
    h: number;
    speedRatio: number;
  } | null = null;
  private readonly slipstreamTargetScratch: {
    kind: 'RIVAL' | 'NEMESIS' | 'RACER' | 'TRAFFIC';
    x: number;
    y: number;
    w: number;
    h: number;
    speedRatio: number;
  } = {
    kind: 'TRAFFIC',
    x: 0,
    y: 0,
    w: 26,
    h: 48,
    speedRatio: 1,
  };
  private readonly slipstreamResultScratch = {
    speedBonusKmh: 0,
    boostAccelDeltaKmh: 0,
  };
  private airborneTutorialCooldown = 0;
  private airborneTutorialWasAir = false;
  private empTutorialCooldown = 0;
  private pitstopTutorialWarnedStation: number | null = null;
  private repairBayRepairingActive = false;
  private renderer3d: CelShadedRenderer3D | null = null;
  private readonly frame3dState: Renderer3DFrameState = createRenderer3DFrameState(
    STAGES[1].palette,
    getHorizonSkyPalette(1)
  );
  private cachedBiomeTrackId: AnyTrackId | null = null;
  private cachedBiomeKind: Biome3DKind = 'coast';
  private weatherOverride: WeatherOverrideMode = 'auto';
  private vfxNearMissSeq = 0;
  private vfxNearMissSide: -1 | 0 | 1 = 1;
  private vfxNearMissExtreme = false;
  private vfxImpactSeq = 0;
  private vfxImpactSide: -1 | 0 | 1 = 0;
  private vfxPulseSeq = 0;

  constructor(canvas: HTMLCanvasElement, onSnapshot: (snap: HudSnapshot) => void) {
    this.canvas = canvas;
    this.canvas.width = CANVAS_W;
    this.canvas.height = this.canvasH;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not acquire 2D context');
    }
    this.ctx = context;
    this.ctx.imageSmoothingEnabled = false;
    this.preloadCanvasFont();

    try {
      this.renderer3d = new CelShadedRenderer3D(canvas, this.selectedPlayableVehicleId);
    } catch {
      this.renderer3d = null;
    }

    this.sprites = getSpriteBank();
    this.loadFleetSprites();
    this.audio = new ArcadeAudioEngine();
    this.audio.setEngineProfileForCar(this.settings.carId);
    this.onSnapshot = onSnapshot;
    this.highScore = loadHighScore();
    this.unlockedTakedownStage = loadUnlockedTakedownStage();
    this.unlockedCampaignStage = loadUnlockedCampaignStage();
    this.stageRecords = loadStageRecords();

    for (let i = 0; i < 160; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 1,
        size: 3,
        color: '#ffffff',
        kind: 'smoke',
      });
    }

    for (let i = 0; i < 52; i++) {
      this.rainDrops.push({
        x: Math.random() * (CANVAS_W + 60),
        y: Math.random() * CANVAS_H,
        len: 8 + Math.random() * 8,
        speed: 380 + Math.random() * 140,
      });
    }

    this.player = this.createInitialPlayer('MANUAL');
    this.input.autoGas = false;
    activeRoadFighterEngine = this;
    this.resetInputs();
    if (typeof window !== 'undefined') {
      window.addEventListener('blur', this.handleWindowBlurForInput);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChangeForInput);
    }
    this.emitSnapshot(true);
  }

  public resize(cssWidth: number, cssHeight: number): void {
    if (cssWidth <= 0 || cssHeight <= 0) return;
    this.renderer3d?.resize(cssWidth, cssHeight);
    const nextH = clamp(Math.round(CANVAS_W * (cssHeight / cssWidth)), 480, 680);
    if (nextH !== this.canvasH) {
      this.canvasH = nextH;
      this.canvas.height = nextH;
      this.ctx.imageSmoothingEnabled = false;
      this.player.y = this.getPlayerY();
    }
  }

  public setTopHudInset(cssTopPx: number, containerHeightPx: number): void {
    this.topHudInsetCssPx = Math.max(0, cssTopPx);
    this.topHudContainerCssH = Math.max(0, containerHeightPx);
  }

  private preloadCanvasFont(): void {
    if (this.canvasFontPreloaded || typeof document === 'undefined' || !document.fonts?.load) {
      return;
    }
    this.canvasFontPreloaded = true;
    void Promise.allSettled([
      document.fonts.load(formatCanvasFont(14, true)),
      document.fonts.load(formatCanvasFont(12, true)),
      document.fonts.load(formatCanvasFont(14, false)),
    ]);
  }

  private getHorizonTopY(): number {
    if (this.topHudInsetCssPx <= 0 || this.topHudContainerCssH <= 0) {
      return 0;
    }
    const scaled = Math.round(this.topHudInsetCssPx * (this.canvasH / this.topHudContainerCssH));
    return clamp(scaled, 0, Math.round(this.canvasH * 0.25));
  }

  private getPlayerY(): number {
    return this.canvasH - 102;
  }

  public updateSettings(partial: Partial<GameSettings>): void {
    const prevCarId = this.settings.carId;
    const prevMode = this.settings.mode;
    const prevBonusTrackId = this.settings.bonusTrackId;
    const partialWithSprite = partial as Partial<GameSettingsWithSprite>;
    const merged: GameSettingsWithSprite = { ...this.settings, ...partialWithSprite };
    const nextCarId = merged.carId;
    const explicitCandidate =
      partialWithSprite.selectedCarSprite && partialWithSprite.selectedCarSprite.carId === nextCarId
        ? partialWithSprite.selectedCarSprite
        : nextCarId === prevCarId
          ? merged.selectedCarSprite
          : null;
    const resolvedSprite = resolveSelectedPlayerSpriteState(nextCarId, explicitCandidate);
    this.selectedPlayerSprite = resolvedSprite;
    merged.selectedCarSprite = resolvedSprite;
    this.settings = merged;
    if (
      partial.vehicleId &&
      isValidPlayableVehicleId(partial.vehicleId) &&
      partial.vehicleId !== this.selectedPlayableVehicleId
    ) {
      void this.setPlayableVehicle(partial.vehicleId);
    }
    this.audio.setEngineProfileForCar(nextCarId);
    saveSelectedCarSprite(resolvedSprite);
    if (partial.transmission && this.player) {
      this.player.transmission = partial.transmission;
    }
    if (
      (partial.mode !== undefined && partial.mode !== prevMode) ||
      (partial.bonusTrackId !== undefined && partial.bonusTrackId !== prevBonusTrackId)
    ) {
      this.resetInputs();
    }
    this.emitSnapshot(true);
  }

  public getSettings(): GameSettings {
    return this.settings;
  }

  public getPlayableVehicle(): PlayableVehicleId {
    return this.selectedPlayableVehicleId;
  }

  public setPlayableVehicle(vehicleId: PlayableVehicleId): Promise<void> {
    const safeId: PlayableVehicleId = isValidPlayableVehicleId(vehicleId) ? vehicleId : 'torino';
    this.selectedPlayableVehicleId = safeId;
    this.settings.vehicleId = safeId;
    this.cachedEffectiveCarResult = null;
    if (!this.renderer3d) return Promise.resolve();
    try {
      return this.renderer3d.setPlayerVehicle(safeId).catch((err) => {
        console.error(`[engine] Failed switching vehicle "${safeId}":`, err);
      });
    } catch (err) {
      console.error(`[engine] Failed switching vehicle "${safeId}":`, err);
      return Promise.resolve();
    }
  }

  public rotateShowroom(deltaRad: number): void {
    this.renderer3d?.rotateShowroomBy(deltaRad);
  }

  public setShowroomDragging(dragging: boolean): void {
    this.renderer3d?.setShowroomDragging(dragging);
  }

  private getEffectiveCarResult(): EffectiveCarStatsResult {
    const carId = this.settings.carId;
    const vehicleId = this.selectedPlayableVehicleId;
    if (
      this.cachedEffectiveCarResult &&
      this.cachedEffectiveCarId === carId &&
      this.cachedEffectiveVehicleId === vehicleId &&
      this.cachedEffectiveEconomy === this.economyState
    ) {
      return this.cachedEffectiveCarResult;
    }

    const baseCar = CAR_SPECS[carId] ?? CAR_SPECS.apex_gt96;
    const equipped = getEquippedPartsForCar(this.economyState, baseCar.id);
    const result = computeEffectiveCarStats(baseCar, equipped);
    const vehicle = getPlayableVehicle(vehicleId);
    const vPhys = vehicle.physics;

    // Authoritative 6-vehicle physics profile (Velocidade, Aceleração, Curva e Blindagem)
    result.physics.topSpeedDeltaKmh = vPhys.topSpeedDeltaKmh;
    result.physics.accelScale *= vPhys.accelMult;
    result.physics.steerAgilityScale *= vPhys.steerAgilityMult;
    result.physics.skidRecoveryScale *= vPhys.skidRecoveryMult;
    result.physics.curveDriftFactor = clamp(
      result.physics.curveDriftFactor + vPhys.curveDriftDelta,
      -0.35,
      0.55
    );
    result.physics.nosSpeedBonusKmh = vPhys.nosSpeedBonusKmh;
    result.physics.armorPenaltyScale = clamp(
      result.physics.armorPenaltyScale * vPhys.armorPenaltyScale,
      0.45,
      1.25
    );
    result.physics.takedownDamageMult = clamp(
      result.physics.takedownDamageMult * vPhys.takedownDamageMult,
      0.75,
      1.75
    );
    result.physics.impactWeightMult = clamp(
      (result.physics.impactWeightMult ?? 1) * vPhys.impactWeightMult,
      0.75,
      1.75
    );
    result.modifiers.maxHpMult = clamp(
      result.modifiers.maxHpMult * vPhys.maxHpMult,
      0.85,
      1.65
    );
    result.modifiers.effectiveGripStat = clamp(
      result.modifiers.effectiveGripStat + vPhys.gripStatDelta,
      1,
      12
    );
    result.stats = {
      speed: vehicle.stats.speed,
      accel: vehicle.stats.accel,
      grip: vehicle.stats.handling,
      armor: vehicle.stats.armor,
      impact: vehicle.stats.armor,
    };

    this.cachedEffectiveCarId = carId;
    this.cachedEffectiveVehicleId = vehicleId;
    this.cachedEffectiveEconomy = this.economyState;
    this.cachedEffectiveCarResult = result;
    return result;
  }

  private createInitialPlayer(transmission: 'MANUAL' | 'AUTO'): PlayerState {
    const effectiveMaxHp = Math.round(
      PLAYER_MAX_HP *
        this.playerCombatMaxHpMult *
        this.getEffectiveCarResult().modifiers.maxHpMult
    );
    return {
      x: ROAD_CENTER_X,
      y: this.getPlayerY(),
      vx: 0,
      speedKmh: 0,
      rpm: 0.1,
      gear: 'LO',
      transmission,
      fuel: 100,
      nos: 40, // Start with 40% NOS ready to test/use after a near miss or right away!
      nosActive: false,
      invulnTimer: 0,
      crashTimer: 0,
      skidDir: 0,
      skidTimer: 0,
      skidRecoveryProgress: 0,
      steerAngle: 0,
      scrapeCooldown: 0,
      shiftFlameTimer: 0,
      oilSlipTimer: 0,
      recoilVx: 0,
      recoilTimer: 0,
      hp: effectiveMaxHp,
      maxHp: effectiveMaxHp,
      trafficDamageIframeTimer: 0,
      policeHitCooldown: 0,
      nitroChainCount: 0,
      repairAuraTimer: 0,
      superRepairGlowTimer: 0,
      jumpTimer: 0,
      isBraking: false,
      isDecelerating: false,
    };
  }

  public startLoop(): void {
    if (this.rafId !== null) return;
    this.lastTimeMs = performance.now();
    const tick = (now: number) => {
      const rawDt = (now - this.lastTimeMs) / 1000;
      this.lastTimeMs = now;
      const dt = Math.min(Math.max(rawDt, 0), 0.05);
      this.update(dt, now);
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public destroy(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('blur', this.handleWindowBlurForInput);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChangeForInput);
    }
    this.resetInputs();
    if (activeRoadFighterEngine === this) {
      activeRoadFighterEngine = null;
    }
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.unsubscribeSharedFleet) {
      this.unsubscribeSharedFleet();
      this.unsubscribeSharedFleet = null;
    }
    if (this.renderer3d) {
      this.renderer3d.dispose();
      this.renderer3d = null;
    }
    this.audio.dispose();
  }

  public canAcceptGameplayTap(): boolean {
    return (
      this.phase === 'playing' &&
      this.player.crashTimer <= 0 &&
      !this.launchSequence.controlsLocked
    );
  }

  public setInputKey(
    key: keyof Omit<InputState, 'shiftJustPressed' | 'nosJustPressed' | 'steerAxis'>,
    pressed: boolean
  ): void {
    this.input[key] = pressed;
  }

  public setSteerAxis(axis: number): void {
    this.input.steerAxis = Number.isFinite(axis) ? clamp(axis, -1, 1) : 0;
  }

  public setSteerSensitivity(level: SteerSensitivity): void {
    this.steerSensitivity = level;
  }

  public setWeatherOverride(mode: WeatherOverrideMode): void {
    this.weatherOverride = mode;
  }

  private tcsEnabled = true;

  public toggleTcs(): boolean {
    this.tcsEnabled = !this.tcsEnabled;
    this.audio.playUiToggle();
    this.emitSnapshot(true);
    return this.tcsEnabled;
  }

  public isTcsEnabled(): boolean {
    return this.tcsEnabled;
  }

  public isPlayerVehicleReady(): boolean {
    return this.renderer3d ? this.renderer3d.isPlayerModelReady() : true;
  }

  public waitForPlayerVehicleReady(): Promise<void> {
    return this.renderer3d ? this.renderer3d.waitForPlayerModel() : Promise.resolve();
  }

  public triggerManualShift(): void {
    if (
      this.phase === 'playing' &&
      this.player.crashTimer <= 0 &&
      !this.launchSequence.controlsLocked
    ) {
      this.input.shiftJustPressed = true;
    }
  }

  public triggerNitro(): void {
    if (
      this.phase === 'playing' &&
      this.player.crashTimer <= 0 &&
      !this.launchSequence.controlsLocked
    ) {
      this.input.nosJustPressed = true;
    }
  }

  public toggleTransmission(): 'MANUAL' | 'AUTO' {
    this.player.transmission = this.player.transmission === 'MANUAL' ? 'AUTO' : 'MANUAL';
    this.settings.transmission = this.player.transmission;
    this.emitSnapshot(true);
    return this.player.transmission;
  }

  public setAutoGas(enabled: boolean): void {
    this.input.autoGas = enabled;
    this.emitSnapshot(true);
  }

  public setTutorialEnabled(enabled: boolean): void {
    this.tutorialEnabled = enabled;
    if (!enabled) {
      purgeTutorialWarnings(this.warningQueue);
    }
    this.emitSnapshot(true);
  }

  public resetInputs(): void {
    resetInputs();
  }

  public clearHeldInputs(): void {
    this.resetInputs();
  }

  public startNewGame(options?: { silentAudio?: boolean }): void {
    this.isRunValid = true;
    this.kaitoSpawnedThisRun = false;
    this.nemesisTimerCalibrated = true;
    this.countedBeatenRivalKeys.clear();
    this.resetInputs();
    if (!options?.silentAudio) {
      this.audio.unlock();
    }
    this.economyState = loadEconomyState();
    this.lastRewardBreakdown = null;
    this.score = 0;
    this.sectorCount = 1;
    this.totalDistanceMeters = 0;
    const requestedStage =
      this.settings.mode === 'takedown' && this.settings.takedownStartStage !== this.settings.selectedStage
        ? this.settings.selectedStage
        : this.settings.selectedStage;
    const initialStage = getFirstSelectableStage(
      requestedStage,
      this.settings.mode,
      this.unlockedCampaignStage,
      this.unlockedTakedownStage
    );
    this.wantedLevel = 0;
    this.chaosHeatState = createInitialPoliceChaosHeatState(0);
    this.evadeState = createInitialPoliceEvadeState();
    this.chaosEventThisFrame = false;
    this.campaignSpecialAttackCooldown = 0;
    this.hadActiveCampaignSpecial = false;
    this.finalHeliRetreatY = 0;
    this.selectedPlayerSprite = resolveSelectedPlayerSpriteState(
      this.settings.carId,
      this.settings.selectedCarSprite
    );
    this.settings.selectedCarSprite = this.selectedPlayerSprite;
    this.player.transmission = this.settings.transmission;
    this.audio.setEngineProfileForCar(this.settings.carId);
    this.setupStage(initialStage, true);
    this.phase = 'playing';
    if (!options?.silentAudio) {
      this.audio.startGameplayAudio();
    }
    this.emitSnapshot(true);
  }

  public startNextStage(): void {
    this.isRunValid = true;
    this.kaitoSpawnedThisRun = false;
    this.nemesisTimerCalibrated = true;
    this.countedBeatenRivalKeys.clear();
    this.resetInputs();
    this.audio.unlock();
    const idx = STAGE_ORDER.indexOf(this.stageId);
    if (idx >= 0 && idx < STAGE_ORDER.length - 1) {
      this.sectorCount += 1;
      this.distanceMeters = 0;
      if (this.settings.mode !== 'endless') {
        this.totalDistanceMeters = 0;
      }
      this.setupStage(STAGE_ORDER[idx + 1], false);
      this.phase = 'playing';
      this.audio.startGameplayAudio();
      this.emitSnapshot(true);
    } else {
      this.startNewGame();
    }
  }

  public reloadCareerStats(): void {
    this.careerStats = loadCareerStats();
    this.unlockState = loadUnlockState();
    this.economyState = loadEconomyState();
    this.pendingStatsDistanceKm = 0;
    this.pendingStatsMaxSpeedKmh = 0;
    this.pendingStatsRivalsDefeated = 0;
    this.pendingStatsNemesesDefeated = 0;
    this.pendingStatsTakedowns = 0;
    this.pendingStatsNearMisses = 0;
    this.pendingStatsPerfectStuntFlips = 0;
    this.pendingStatsPolice5StarEscapes = 0;
    this.statsFlushTimer = 0;
    this.emitSnapshot(true);
  }

  private getEffectiveStageDistance(trackId: AnyTrackId = this.activeTrackId): number {
    if (isRioCircuitTrack(trackId)) {
      return RIO_TOTAL_RACE_METERS;
    }
    if (this.settings.mode === 'arcade' && !isBonusTrackId(trackId)) {
      return getCampaignEffectiveDistanceMeters(trackId);
    }
    return getEffectiveStageDistanceMeters(trackId, this.settings.mode);
  }

  private invalidateRun(): void {
    this.isRunValid = false;
    this.newlyUnlockedCars = [];
    this.newlyUnlockedBonusTracks = [];
  }

  private isCurrentRunEligibleForCompletion(): boolean {
    if (this.isRunValid !== true) return false;
    if ((this.player?.hp ?? 0) <= 0) {
      this.invalidateRun();
      return false;
    }
    const isBonus = isBonusTrackId(this.activeTrackId);
    if (
      !isRioCircuitTrack(this.activeTrackId) &&
      isCheckpointTimerMode(this.settings.mode, isBonus) &&
      this.checkpointTimeSec <= 0
    ) {
      this.invalidateRun();
      return false;
    }
    return true;
  }

  private evaluateAndPersistUnlocks(options?: {
    clearedStageId?: StageId;
    clearedBonusTrackId?: BonusTrackId;
    defeatedSpecialBossTrackId?: BonusTrackId;
    timeAttackGhostBeatenDelta?: number;
  }): void {
    if (!this.isCurrentRunEligibleForCompletion()) {
      return;
    }
    const res = evaluateUnlocks(this.unlockState, {
      stats: this.careerStats,
      isRunValid: this.isRunValid,
      clearedStageId: options?.clearedStageId,
      clearedBonusTrackId: options?.clearedBonusTrackId,
      defeatedSpecialBossTrackId: options?.defeatedSpecialBossTrackId,
      maxSpeedKmh: Math.round(this.player.speedKmh),
      escapedPolice3Stars: this.escapedPolice3StarsThisRun,
      survivedPolice5Stars60s: this.survivedPolice5Stars60sThisRun,
      timeAttackGhostBeatenDelta: options?.timeAttackGhostBeatenDelta,
    });
    this.unlockState = saveUnlockState(res.state);
    if (res.newlyUnlockedCars.length > 0 || res.newlyUnlockedBonusTracks.length > 0) {
      for (const cid of res.newlyUnlockedCars) {
        if (!this.newlyUnlockedCars.includes(cid)) {
          this.newlyUnlockedCars.push(cid);
        }
      }
      for (const bid of res.newlyUnlockedBonusTracks) {
        if (!this.newlyUnlockedBonusTracks.includes(bid)) {
          this.newlyUnlockedBonusTracks.push(bid);
        }
      }
      this.audio.playUnlockFanfare();
      if (this.phase === 'playing') {
        const firstCar = res.newlyUnlockedCars[0];
        const firstTrack = res.newlyUnlockedBonusTracks[0];
        const unlockLabel = firstCar
          ? `CARRO LENDÁRIO: ${CAR_SPECS[firstCar].name}!`
          : firstTrack
            ? `PISTA ESPECIAL: ${getTrackConfig(firstTrack).name}!`
            : 'NOVO DESBLOQUEIO!';
        this.bannerText = null;
        this.bannerTimer = 0;
        this.addFloatingText(this.player.x, this.player.y - 52, unlockLabel, '#fde047');
      }
    }
  }

  private flushCareerStats(
    force = false,
    stageCleared?: { stageId: StageId; timeSec: number },
    extra?: {
      timeAttackCleared?: { trackId: AnyTrackId; timeSec: number };
      trackScoreCleared?: { trackId: AnyTrackId; score: number };
      winsDelta?: number;
      campaignStageResult?: {
        stageId: StageId;
        won: boolean;
        completedGoalIds: string[];
        position?: number;
        timeSec?: number;
      };
    }
  ): void {
    if (this.isRunValid !== true) {
      return;
    }
    const hasPendingEvents =
      this.pendingStatsRivalsDefeated > 0 ||
      this.pendingStatsNemesesDefeated > 0 ||
      this.pendingStatsTakedowns > 0 ||
      this.pendingStatsNearMisses > 0 ||
      this.pendingStatsPerfectStuntFlips > 0 ||
      this.pendingStatsPolice5StarEscapes > 0 ||
      stageCleared !== undefined ||
      extra?.timeAttackCleared !== undefined ||
      extra?.trackScoreCleared !== undefined ||
      extra?.campaignStageResult !== undefined ||
      (extra?.winsDelta ?? 0) > 0;
    if (!force && !hasPendingEvents && this.statsFlushTimer < 1.5) {
      return;
    }
    this.statsFlushTimer = 0;
    const updated = applyCareerStatsDelta(this.careerStats, {
      score: Math.floor(this.score),
      speedKmh: this.pendingStatsMaxSpeedKmh,
      distanceKmDelta: this.pendingStatsDistanceKm,
      rivalsDefeatedDelta: this.pendingStatsRivalsDefeated,
      nemesesDefeatedDelta: this.pendingStatsNemesesDefeated,
      takedownsAndPileupsDelta: this.pendingStatsTakedowns,
      nearMissesDelta: this.pendingStatsNearMisses,
      police5StarEscapesDelta: this.pendingStatsPolice5StarEscapes,
      perfectStuntFlipsDelta: this.pendingStatsPerfectStuntFlips,
      carId: this.settings.carId,
      winsDelta: extra?.winsDelta,
      stageCleared,
      campaignStageResult: extra?.campaignStageResult,
      timeAttackCleared: extra?.timeAttackCleared,
      trackScoreCleared: extra?.trackScoreCleared,
    });
    this.careerStats = saveCareerStats(updated);
    this.pendingStatsDistanceKm = 0;
    this.pendingStatsMaxSpeedKmh = 0;
    this.pendingStatsRivalsDefeated = 0;
    this.pendingStatsNemesesDefeated = 0;
    this.pendingStatsTakedowns = 0;
    this.pendingStatsNearMisses = 0;
    this.pendingStatsPerfectStuntFlips = 0;
    this.pendingStatsPolice5StarEscapes = 0;
    this.evaluateAndPersistUnlocks();
  }

  public pauseGame(): void {
    if (this.phase !== 'playing') return;
    this.phase = 'paused';
    this.flushCareerStats(true);
    this.resetInputs();
    this.audio.pauseGameplayAudio(true);
    this.emitSnapshot(true);
  }

  public resumeGame(): void {
    if (this.phase !== 'paused') return;
    this.resetInputs();
    this.audio.unlock();
    this.caduState = resetCaduState(this.caduState, true);
    this.phase = 'playing';
    this.audio.resumeGameplayAudio();
    this.emitSnapshot(true);
  }

  public suspendAudio(): void {
    this.audio.suspendContext();
  }

  public resumeAudio(): void {
    this.audio.resumeContext();
  }

  public openGarage(): void {
    this.audio.unlock();
    this.clearHeldInputs();
    this.phase = 'garage';
    this.emitSnapshot(true);
  }

  public returnToTitle(): void {
    this.flushCareerStats(true);
    this.phase = 'title';
    this.clearHeldInputs();
    this.audio.pauseGameplayAudio();
    this.setupStage(1, true);
    this.launchSequence = createLaunchSequenceState(false);
    this.launchRampEase = 1;
    this.biomePortalTransition = null;
    this.activeSkyTopOverride = null;
    this.phase = 'title';
    this.audio.startTitleTheme();
    this.emitSnapshot(true);
  }

  public getPhase(): GamePhase {
    return this.phase;
  }

  private setupStage(id: StageId, resetFull: boolean, preserveMomentum = false): void {
    this.selectedPlayerSprite = resolveSelectedPlayerSpriteState(
      this.settings.carId,
      this.settings.selectedCarSprite
    );
    this.settings.selectedCarSprite = this.selectedPlayerSprite;
    const prevTrack = this.activeTrackId;
    this.stageId = id;
    const trackId = this.activeTrackId;
    const isBonus = isBonusTrackId(trackId);
    const stage = getTrackConfig(trackId);
    this.activeTrackProfile = getTrackProfile(formatSectorProfileId(trackId));
    this.prevStageIdForHorizon = prevTrack;
    this.horizonFadeAlpha = preserveMomentum ? 0 : 1;
    this.audio.setRaceContext({
      sector: Math.max(this.sectorCount, id),
      wantedLevel: this.wantedLevel,
    });
    const prevTrans = this.player?.transmission ?? 'MANUAL';
    const prevSpeed = preserveMomentum ? Math.max(85, this.player.speedKmh) : 0;
    const prevGear = preserveMomentum ? this.player.gear : 'LO';
    const prevFuel = 100;
    const prevNos = preserveMomentum ? this.player.nos : 40;

    if (!preserveMomentum) {
      this.resetInputs();
      this.downshiftBrakeTimer = 0;
      if (resetFull) {
        this.trackDistance = 0;
        this.distanceMeters = 0;
      }
      this.player = this.createInitialPlayer(prevTrans);
      const startWorldY = resetFull ? 0 : this.trackDistance;
      this.syncRoadCurveFrameCache(
        trackId,
        resetFull ? 0 : this.distanceMeters,
        startWorldY,
        0,
        this.getEffectiveStageDistance()
      );
      const startBounds = getEffectiveRoadBoundsAtWorldY(
        trackId,
        startWorldY,
        0,
        this.settings.mirrorMode,
        this.effectiveSectorLevel
      );
      this.player.x = startBounds.center;
      this.player.vx = 0;
      this.player.steerAngle = 0;
      this.player.driftAngle = 0;
      this.player.steerMomentumVx = 0;
      this.curvePushVx = 0;
      this.player.rpm = 0.1;
      this.player.speedKmh = 0;
      this.player.gear = prevGear;
      this.player.fuel = prevFuel;
      this.player.nos = prevNos;
      this.player.invulnTimer = 1.2;
      this.launchSequence = createLaunchSequenceState(true);
      this.launchRampEase = 0;
      this.traffic = [];
      this.hazards = [];
      this.skidMarks = [];
      resetSkidMarks();
      this.warningQueue = createWarningQueueState();
      clearHudBannerQueue();
      this.lockedTrafficRacerSprites.clear();
      this.lockedNemesisFleetSprite = null;
      this.lockedNemesisSpriteInitialized = false;
      this.lowTorqueAlertCooldown = 0;
      this.flyingDebris = [];
      resetArcadeExplosionSystem(this.arcadeExplosions);
      for (const p of this.particles) p.active = false;
    } else {
      this.player.fuel = prevFuel;
      this.player.invulnTimer = Math.max(this.player.invulnTimer, 0.8);
    }
    this.narrowWarningSent = false;

    this.shakeDirX = 0;
    this.shakeDirY = 0;
    this.doorGrindSparkTimer = 0;
    this.doorGrindAudioTimer = 0;
    this.doorGrindPlayerDamageAccum = 0;
    this.lightningFlashAlpha = 0;
    this.lightningCooldown = 4.2;
    this.hudStaticTimer = 0;
    this.jumpRampCooldown = 4.8;
    this.roadsideSpawnTimer = 0.65;
    this.roadblockSpawnTimer = 5.8;
    this.pendingRoadblockWarningTimer = 0;
    this.traffic = [];
    this.hazards = [];
    const preserveActiveNemesis = false;
    this.resetPoliceWaveState(false);
    this.rivalEnvSlamCooldown = 0;
    this.playerRacerContactSlowTimer = 0;
    this.playerRacerSlowCapKmh = 9999;
    this.playerRacerFrictionActive = false;
    this.playerRacerFrictionCapKmh = 9999;
    this.playerRacerRefSpeedKmh = 0;
    this.rivalBossContactSlowTimer = 0;
    this.rivalBossFrictionActive = false;
    this.rivalBossFrictionPrev = false;
    this.trafficCrashBustRecoveryTimer = 0;
    this.streetRacerSlowIds.fill(0);
    this.streetRacerSlowTimers.fill(0);
    this.streetRacerFrictionCount = 0;
    this.streetRacerFrictionPrevCount = 0;
    if (!preserveActiveNemesis) {
      this.nemesisBossHitCooldown = 0;
      this.nemesisEnvSlamCooldown = 0;
      this.nemesisContactSlowTimer = 0;
      this.nemesisFrictionActive = false;
      this.nemesisFrictionPrev = false;
      this.nemesisKoSpinTimer = 0;
      this.nemesisKoSpinAngle = 0;
      this.nemesisDuelSpeedKmh = Math.max(180, this.player.speedKmh);
    }
    if (!preserveMomentum) {
      this.caduSmoothShiftRemainingPx = 0;
      this.caduSmoothShiftVelPx = 0;
      this.caduSmoothSteerBlend = 0;
      this.caduSkidRampTimer = 0;
    }
    this.rankingRivalPhysics.clear();
    this.bustedSirenTick = 0;
    this.breachedRoadblockIds.clear();
    this.player.bustedTimer = 0;
    const effDist = this.getEffectiveStageDistance();
    const checkpointScaleDist = effDist * DISTANCE_PACE_TIME_RATIO;
    this.checkpointPositions = computeCheckpointPositions(checkpointScaleDist);
    this.nextCheckpointIndex = 0;
    this.checkpointTimeSec = getInitialCheckpointTimeSec(checkpointScaleDist);
    this.checkpointFlashTimer = 0;
    this.empHeli = createEmpHelicopterState();
    this.policeAlertCooldown = 0;
    this.campaignSpecialAttackCooldown = 0;
    this.hadActiveCampaignSpecial = false;
    this.finalHeliRetreatY = 0;
    this.policeAiMap.clear();
    this.rivalOrganicAi = createBossOrganicDuelAiState();
    this.rivalOrganicAi.sensedPlayerY = this.getPlayerY();
    if (!preserveActiveNemesis) {
      this.nemesisOrganicAi = createBossOrganicDuelAiState();
      this.nemesisOrganicAi.sensedPlayerY = this.getPlayerY();
    }
    this.shockwaves = [];
    if (!preserveMomentum) {
      resetArcadeExplosionSystem(this.arcadeExplosions);
    }

    this.distanceMeters = 0;
    if (this.settings.mode !== 'endless' || isBonus) {
      this.totalDistanceMeters = 0;
    }
    this.rioCurrentLap = 1;
    this.rioLapStartTimeSec = 0;
    this.rioBestLapTimeSec = null;
    this.rioLastLapTimeSec = null;
    if (isRioCircuitTrack(trackId)) {
      this.rushPhysics.reset(getRioElevationMeters(0), getRioSlopeGrade(0));
    } else {
      this.rushPhysics.reset(0, 0);
    }
    this.rushLastOutput = null;
    this.stageTimeSec = 0;
    this.crashesInStage = 0;
    this.lastLossByCrash = false;
    this.rivalDefeatedTimer = 0;
    this.takedownVictoryKind = null;
    this.playerDestroyedInDuel = false;
    if (!preserveMomentum) {
      this.isRunValid = true;
    } else {
      this.isRunValid = this.isRunValid && (this.player.hp ?? 0) > 0;
    }
    const campaignCfg = getCampaignBalanceConfig(this.settings.mode);
    this.nextRepairDistanceMeters = campaignCfg.repairIntervalMeters;
    this.superRepairSpawnsInRace = 0;
    this.lastSuperRepairDistanceMeters = -SUPER_REPAIR_MIN_SPACING_METERS;
    const effCar = this.getEffectiveCarResult();
    const effectiveMaxHp = Math.round(
      PLAYER_MAX_HP * this.playerCombatMaxHpMult * effCar.modifiers.maxHpMult
    );
    if (preserveMomentum) {
      if (this.isRunValid) {
        const portalHealHp = Math.max(
          Math.round(SECTOR_PORTAL_HEAL_HP * 1.35),
          Math.round(effectiveMaxHp * 0.28)
        );
        this.player.hp = Math.min(
          effectiveMaxHp,
          (this.player.hp ?? effectiveMaxHp) + portalHealHp
        );
      }
      this.player.maxHp = effectiveMaxHp;
    } else {
      this.player.hp = effectiveMaxHp;
      this.player.maxHp = effectiveMaxHp;
      this.player.trafficDamageIframeTimer = 0;
      this.player.policeHitCooldown = 0;
      this.player.nitroChainCount = 0;
      this.player.repairAuraTimer = 0;
      this.player.superRepairGlowTimer = 0;
      this.player.jumpTimer = 0;
      this.player.z = 0;
      this.player.vz = 0;
      this.player.airborneRollAngle = 0;
      this.player.stuntFlipActive = false;
      this.player.stuntFlipRewarded = false;
      this.player.airborneOverflyAwarded = false;
      this.player.tirePunctureTimer = 0;
      this.player.empTimer = 0;
    }
    this.endReason = null;
    this.jet = { active: false, x: 0, y: 0, triggeredThisStage: false };
    this.kaitoSpawnedThisRun = false;
    this.nemesisTimerCalibrated = true;
    this.countedBeatenRivalKeys.clear();
    this.nemesis = {
      ...createInitialNemesisState(),
      hp: 0,
      phase: 'done',
      nitroTimer: 0,
      nitroCooldown: 9999,
      isUsingNitro: false,
      isNeutralized: true,
    };
    this.caduState = resetCaduState();
    this.pitStopState = resetPitStopState(id, this.getEffectiveStageDistance());
    this.theRunState = null;
    this.slipstreamState = 'INACTIVE';
    this.slipstreamCharge = 0;
    this.slipstreamCoyoteTimer = 0;
    this.slipstreamBoostTimer = 0;
    this.slipstreamActiveTarget = null;
    this.airborneTutorialCooldown = 0;
    this.airborneTutorialWasAir = false;
    this.empTutorialCooldown = 0;
    this.pitstopTutorialWarnedStation = null;
    this.repairBayRepairingActive = false;
    setEcosystemRepairBayZones(0, false, 0, 0);
    setEcosystemRepairBayZones(1, false, 0, 0);
    if (!preserveMomentum) {
      this.lastRewardBreakdown = null;
    }
    this.trafficSpawnTimer = 9999;
    this.fuelCarSpawnTimer = 9999;
    this.fuelCanSpawnTimer = 9999;

    this.vsBanner = null;
    this.rival = null;
    this.lockedRivalBossFleetSprite = null;

    if (!preserveMomentum) {
      this.paletteTransition = null;
      this.biomePortalTransition = null;
      this.activePalette = resolveS05TropicalSunsetPalette(
        trackId,
        this.activeTrackProfile.id,
        stage.palette
      );
      this.activeNightAlpha = this.activePalette.isNight ? 1 : 0;
      this.activeSkyTopOverride = isS05ZonaSulTrack(trackId, this.activeTrackProfile.id)
        ? S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.skyTop
        : null;
      this.crossingPortalY = null;
      this.crossingPortalLabel = '';
    } else if (isS05ZonaSulTrack(trackId, this.activeTrackProfile.id)) {
      this.activePalette = resolveS05TropicalSunsetPalette(
        trackId,
        this.activeTrackProfile.id,
        this.activePalette
      );
      this.activeNightAlpha = 0;
      this.activeSkyTopOverride = S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.skyTop;
    }

    this.ghostRecorder = createGhostRecorder();
    this.ghostTrail = [];
    this.activeGhostPose = null;
    this.timeAttackDeltaSec = null;
    this.timeAttackNewRecord = false;
    this.timeAttackBeatGhost = false;
    if (this.settings.mode === 'time_attack') {
      this.activeGhost = loadTrackGhost(trackId);
      this.timeAttackBestSec =
        this.activeGhost?.bestTimeSec ?? this.careerStats.timeAttackBestTimes[trackId] ?? null;
      const startCenter = getRoadCenterX(
        0,
        trackId,
        this.settings.mirrorMode,
        0,
        this.effectiveSectorLevel
      );
      recordGhostSample(
        this.ghostRecorder,
        0,
        this.player.x - startCenter,
        0,
        this.player.steerAngle,
        false,
        true
      );
      if (this.activeGhost) {
        this.activeGhostPose = sampleGhostAtTime(this.activeGhost.samples, 0);
        this.timeAttackDeltaSec = 0;
      }
    } else {
      this.activeGhost = null;
      this.timeAttackBestSec = null;
    }

    this.bannerText = null;
    this.bannerTimer = 0;

    if (resetFull) {
      this.score = 0;
      this.totalDistanceMeters = 0;
      this.sectorCount = 1;
      this.policeNeutralizedCount = 0;
      this.trackDistance = 0;
      this.npcSkidAudioCooldown = 0;
      this.newlyUnlockedCars = [];
      this.newlyUnlockedBonusTracks = [];
      this.police3StarReachedThisRun = false;
      this.police5StarElapsedSec = 0;
      this.escapedPolice3StarsThisRun = false;
      this.survivedPolice5Stars60sThisRun = false;
    }
    this.wantedLevel = 0;
    this.chaosHeatState = createInitialPoliceChaosHeatState(0);
    this.evadeState = createInitialPoliceEvadeState();
    this.chaosEventThisFrame = false;
    resetDrivingFlowForStage(
      this.drivingFlowState,
      this.player.x,
      this.player.y,
      this.wantedLevel,
      this.score
    );
    if (!preserveMomentum) {
      this.currentCurve = 0;
      this.currentRoadSlope = 0;
      this.prevRawRoadSlope = 0;
      this.crestUnloadTimer = 0;
      this.crestUnloadCooldown = 0;
      this.activeCrestOcclusionFactor = 0;
      this.cameraOffsetX = 0;
      resetApexExitState(this.apexExitState);
    }
    this.playerVisualRot = 0;
    this.nemesisVisualRot = 0;
    this.rivalBossVisualRot = 0;
    this.trafficVisualRotMap.clear();
    this.rankingRivalVisualRotMap.clear();
  }

  private getPoliceTrackIndex(): number {
    return this.settings.bonusTrackId ? 26 : this.stageId;
  }

  private getCurrentPoliceCap(): PoliceCap {
    return {
      ...getPoliceCap(this.settings.mode, this.getPoliceTrackIndex()),
      maxStars: 0,
      allowRoadblocks: false,
      allowHeavyBlocks: false,
      allowSpikes: false,
      allowHeli: false,
      allowEMP: false,
    };
  }

  private getEffectiveStarLevel(_progress = 0): WantedLevel {
    return 0;
  }

  private triggerPoliceEvadeRetreat(): void {
    this.pendingRoadblockWarningTimer = 0;
    this.player.bustedTimer = 0;
    this.empHeli.active = false;
    this.empHeli.retreating = false;
    this.empHeli.warningTimer = 0;
  }

  private registerChaosEvent(
    _event: PoliceChaosEvent,
    _options?: { sourceKey?: string }
  ): void {
    return;
  }

  private spawnParticle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    life: number,
    size: number,
    color: string,
    kind: Particle['kind']
  ): void {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.x = x;
        p.y = y;
        p.vx = vx;
        p.vy = vy;
        p.life = life;
        p.maxLife = life;
        p.size = size;
        p.color = color;
        p.kind = kind;
        return;
      }
    }
  }

  private triggerDirectionalShake(dirX: number, dirY: number, trauma: number): void {
    const len = Math.hypot(dirX, dirY);
    if (len > 0.01) {
      this.shakeDirX = dirX / len;
      this.shakeDirY = dirY / len;
    }
    this.shakeTrauma = Math.max(this.shakeTrauma, trauma);
    triggerCameraDirectionalImpact(dirX, dirY, trauma);
  }

  private triggerArcadeVehicleExplosion(
    x: number,
    y: number,
    scale = 1,
    triggerShake = true
  ): void {
    const hitstopSec = triggerArcadeExplosion(this.arcadeExplosions, x, y, {
      scale,
      triggerShake,
    });
    this.hitstopTimer = Math.max(this.hitstopTimer, hitstopSec);
  }

  private spawnFlyingDebris(x: number, y: number, primaryColor: string, count = 4): void {
    const kinds: FlyingDebris['kind'][] = ['bumper', 'hood', 'tire', 'shard'];
    for (let i = 0; i < count; i++) {
      if (this.flyingDebris.length >= 44) {
        this.flyingDebris.shift();
      }
      const kind = kinds[i % kinds.length];
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.7;
      const spd = 75 + Math.random() * 145;
      const color =
        kind === 'tire'
          ? '#0f172a'
          : kind === 'shard'
            ? i % 2 === 0
              ? '#e2e8f0'
              : '#94a3b8'
            : primaryColor;
      this.flyingDebris.push({
        active: true,
        x,
        y,
        z: 4 + Math.random() * 6,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd * 0.65 - 25,
        vz: 145 + Math.random() * 130,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() < 0.5 ? -1 : 1) * (8 + Math.random() * 10),
        color,
        kind,
        life: 0.95 + Math.random() * 0.45,
        maxLife: 1.4,
      });
    }
  }

  private updateFlyingDebris(dt: number, scrollPxPerSec: number): void {
    for (let i = this.flyingDebris.length - 1; i >= 0; i--) {
      const d = this.flyingDebris[i];
      if (!d.active) {
        this.flyingDebris.splice(i, 1);
        continue;
      }
      d.x += d.vx * dt;
      d.y += d.vy * dt + scrollPxPerSec * 0.45 * dt;
      d.z += d.vz * dt;
      d.vz -= 540 * dt;
      if (d.z <= 0) {
        d.z = 0;
        if (Math.abs(d.vz) > 45) {
          d.vz = -d.vz * 0.42;
          d.vx *= 0.72;
          d.vy *= 0.72;
        } else {
          d.vz = 0;
          d.vx *= 0.85;
          d.vy *= 0.85;
        }
      }
      d.angle += d.spin * dt;
      d.life -= dt;
      if (d.life <= 0 || d.y > this.canvasH + 40 || d.x < -30 || d.x > CANVAS_W + 30) {
        this.flyingDebris.splice(i, 1);
      }
    }
  }

  private renderFlyingDebris(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.flyingDebris.length; i++) {
      const d = this.flyingDebris[i];
      if (!d.active) continue;
      const w = d.kind === 'bumper' ? 9 : d.kind === 'hood' ? 8 : d.kind === 'tire' ? 5 : 4;
      const h = d.kind === 'bumper' ? 3 : d.kind === 'hood' ? 6 : d.kind === 'tire' ? 6 : 3;
      const alpha = clamp(d.life / 0.35, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha * 0.42;
      ctx.fillStyle = '#04060c';
      ctx.fillRect(Math.round(d.x - w * 0.5 + 3), Math.round(d.y - h * 0.5 + 4), w, h);
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(Math.round(d.x), Math.round(d.y - d.z));
      ctx.rotate(d.angle);
      ctx.fillStyle = '#090b10';
      ctx.fillRect(-Math.round(w * 0.5) - 1, -Math.round(h * 0.5) - 1, w + 2, h + 2);
      ctx.fillStyle = d.color;
      ctx.fillRect(-Math.round(w * 0.5), -Math.round(h * 0.5), w, h);
      if (d.kind === 'tire') {
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(-1, -1, 2, 2);
      }
      ctx.restore();
    }
  }

  private emitHpDegradationParticles(x: number, y: number, hp: number, maxHp: number): void {
    const visualStage = getVisualDamageStage(hp, maxHp);
    if (visualStage === 1) return; // Stage 1 (75%-100% HP): Intact

    // Stage 2 (45%-74% HP — Amassado): light gray smoke trail
    if (visualStage === 2) {
      if (Math.random() < 0.55) {
        this.spawnParticle(
          x + (Math.random() - 0.5) * 8,
          y - 11,
          (Math.random() - 0.5) * 18,
          42 + Math.random() * 42,
          0.38,
          Math.random() < 0.5 ? 2 : 3,
          Math.random() < 0.55 ? '#94a3b8' : '#cbd5e1',
          'smoke'
        );
      }
      return;
    }

    // Stage 3 (1%-44% HP — Desfigurado / Crítico): dense black smoke + orange sparks + hood fire tongues
    const ratio = maxHp > 0 ? hp / maxHp : 0;
    if (Math.random() < 0.85) {
      this.spawnParticle(
        x + (Math.random() - 0.5) * 10,
        y - 11,
        (Math.random() - 0.5) * 24,
        50 + Math.random() * 50,
        0.44,
        Math.random() < 0.5 ? 3 : 4,
        Math.random() < 0.7 ? '#090b10' : '#1e293b',
        'smoke'
      );
    }
    if (Math.random() < (ratio < 0.25 ? 0.75 : 0.45)) {
      this.spawnParticle(
        x + (Math.random() - 0.5) * 8,
        y - 10,
        (Math.random() - 0.5) * 32,
        28 + Math.random() * 42,
        0.24,
        Math.random() < 0.5 ? 2 : 3,
        Math.random() < 0.55 ? '#f97316' : '#facc15',
        'flame'
      );
    }
    if (Math.random() < 0.48) {
      this.spawnParticle(
        x + (Math.random() - 0.5) * 10,
        y - 9,
        (Math.random() - 0.5) * 75,
        35 + Math.random() * 55,
        0.2,
        2,
        Math.random() < 0.5 ? '#fde047' : '#fb923c',
        'spark'
      );
    }
  }

  private emitDualSkidMarks(roadOffsetX: number, y: number, alpha = 0.65): void {
    if (this.skidMarks.length > 260) {
      this.skidMarks.splice(0, 2);
    }
    this.skidMarks.push({ roadOffsetX: roadOffsetX - 7, y: y + 12, alpha });
    this.skidMarks.push({ roadOffsetX: roadOffsetX + 7, y: y + 12, alpha });
  }

  private formatNamedTakedownBanner(
    flavor: TakedownFlavor | null,
    targetLabel: string
  ): { banner: string; floating: string; bonusPoints: number } {
    if (flavor === 'wall') {
      return {
        banner: `WALL TAKEDOWN! ${targetLabel} +${TAKEDOWN_NITRO_BONUS}% NOS`,
        floating: `WALL TAKEDOWN! +${TAKEDOWN_SPECIAL_BONUS_POINTS}`,
        bonusPoints: TAKEDOWN_SPECIAL_BONUS_POINTS,
      };
    }
    if (flavor === 'traffic') {
      return {
        banner: `TRAFFIC TAKEDOWN! ${targetLabel} +${TAKEDOWN_NITRO_BONUS}% NOS`,
        floating: `TRAFFIC TAKEDOWN! +${TAKEDOWN_SPECIAL_BONUS_POINTS}`,
        bonusPoints: TAKEDOWN_SPECIAL_BONUS_POINTS,
      };
    }
    if (flavor === 'pit') {
      return {
        banner: `PIT TAKEDOWN! ${targetLabel} +${TAKEDOWN_NITRO_BONUS}% NOS`,
        floating: `PIT TAKEDOWN! +${TAKEDOWN_SPECIAL_BONUS_POINTS}`,
        bonusPoints: TAKEDOWN_SPECIAL_BONUS_POINTS,
      };
    }
    if (flavor === 'revenge') {
      return {
        banner: `REVENGE TAKEDOWN! ${targetLabel} +${TAKEDOWN_NITRO_BONUS}% NOS`,
        floating: `REVENGE TAKEDOWN! +${TAKEDOWN_SPECIAL_BONUS_POINTS}`,
        bonusPoints: TAKEDOWN_SPECIAL_BONUS_POINTS,
      };
    }
    return {
      banner: `${targetLabel} DESTRUÍDO! TAKEDOWN K.O. +5000`,
      floating: `TAKEDOWN K.O.! +5000`,
      bonusPoints: 0,
    };
  }

  private getFloatingTextMinY(): number {
    return Math.max(
      this.getHorizonTopY() + HORIZON_HEIGHT_PX + 20,
      Math.round(this.canvasH * 0.2) + 34
    );
  }

  private triggerPolicePursuitAlert(): void {
    const cap = this.getCurrentPoliceCap();
    if (
      cap.maxStars === 0 ||
      this.settings.mode === 'takedown' ||
      this.evadeState.phase === 'respite' ||
      this.wantedLevel <= 0
    ) {
      return;
    }
    if (this.policeAlertCooldown > 0) return;
    if (
      this.warningQueue.active.some((w) => w.text === 'POLÍCIA NA COLA!') ||
      this.warningQueue.pending.some((w) => w.text === 'POLÍCIA NA COLA!')
    ) {
      return;
    }
    this.policeAlertCooldown = 6.0;
    this.audio.playPoliceSiren();
    this.addFloatingText(CANVAS_W / 2, 120, 'POLÍCIA NA COLA!', '#60a5fa');
  }

  /**
   * Independent forward traffic & road-hazard scanner for Police, Rival, and Nemesis.
   * Scans vehicles and obstacles up to 145px ahead and returns the clearest adjacent corridor
   * (or signals boxed-in slowdown so AI eases smoothly instead of slamming blindly into traffic).
   */
  private findOrganicClearLaneOffset(
    selfId: number | null,
    selfOff: number,
    selfY: number,
    selfW: number,
    maxOff: number,
    preferredOff: number,
    lookaheadPx = 185
  ): { blocked: boolean; clearOffset: number | null; leadSpeedKmh: number } {
    let blockingDist = Infinity;
    let blockingOff = selfOff;
    let blockingHalfW = selfW * 0.5;
    let leadSpeedKmh = 999;
    const safeMaxOff = Math.max(16, maxOff - 3);

    for (let i = 0; i < this.traffic.length; i++) {
      const other = this.traffic[i];
      if (other.id === selfId || other.kind === 'fuel_car') continue;
      const isHeavyTruck =
        other.kind === 'truck' || Boolean(other.isArticulatedBus) || Boolean(other.isTanker);
      const effectiveLookahead = isHeavyTruck ? lookaheadPx + 34 : lookaheadPx;
      const dy = selfY - other.y; // > 0 when `other` is ahead on track
      if (dy < -12 || dy > effectiveLookahead) continue;
      const corridorHalf = (selfW + other.width) * 0.5 + (isHeavyTruck ? 11 : 8);
      if (Math.abs(other.roadOffsetX - selfOff) < corridorHalf && dy < blockingDist) {
        blockingDist = dy;
        blockingOff = other.roadOffsetX;
        blockingHalfW = (selfW + other.width) * 0.5 + (isHeavyTruck ? 16 : 14);
        leadSpeedKmh = other.wrecked ? 45 : other.speedKmh;
      }
    }

    for (let i = 0; i < this.hazards.length; i++) {
      const h = this.hazards[i];
      if (h.active === false || h.triggered || h.tossed) continue;
      if (h.kind !== 'cone' && h.kind !== 'roadblock' && h.kind !== 'oil') continue;
      const dy = selfY - h.y;
      if (dy < 4 || dy > lookaheadPx * 0.85) continue;
      const corridorHalf = (selfW + h.width) * 0.5 + 7;
      if (Math.abs(h.roadOffsetX - selfOff) < corridorHalf && dy < blockingDist) {
        blockingDist = dy;
        blockingOff = h.roadOffsetX;
        blockingHalfW = (selfW + h.width) * 0.5 + 14;
        leadSpeedKmh = Math.min(leadSpeedKmh, 110);
      }
    }

    if (!Number.isFinite(blockingDist)) {
      return { blocked: false, clearOffset: null, leadSpeedKmh };
    }

    const candidates: number[] = [];
    for (let l = 0; l < LANE_COUNT; l++) {
      const laneOff = clamp(laneToRoadOffset(l), -safeMaxOff, safeMaxOff);
      if (Math.abs(laneOff) <= safeMaxOff + 1) candidates.push(laneOff);
    }
    const leftBypass = clamp(blockingOff - blockingHalfW, -safeMaxOff, safeMaxOff);
    const rightBypass = clamp(blockingOff + blockingHalfW, -safeMaxOff, safeMaxOff);
    candidates.push(leftBypass, rightBypass);

    let bestOff: number | null = null;
    let bestScore = Infinity;

    for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
      const cand = candidates[cIdx];
      if (Math.abs(cand - blockingOff) < blockingHalfW - 4) continue;

      let obstructed = false;
      for (let i = 0; i < this.traffic.length; i++) {
        const other = this.traffic[i];
        if (other.id === selfId || other.kind === 'fuel_car') continue;
        const isHeavyTruck =
          other.kind === 'truck' || Boolean(other.isArticulatedBus) || Boolean(other.isTanker);
        const dy = selfY - other.y;
        if (dy < -42 || dy > lookaheadPx + (isHeavyTruck ? 32 : 12)) continue;
        if (Math.abs(other.roadOffsetX - cand) < (selfW + other.width) * 0.5 + (isHeavyTruck ? 10 : 7)) {
          obstructed = true;
          break;
        }
      }
      if (obstructed) continue;

      for (let i = 0; i < this.hazards.length; i++) {
        const h = this.hazards[i];
        if (h.active === false || h.triggered || h.tossed) continue;
        if (h.kind !== 'cone' && h.kind !== 'roadblock') continue;
        const dy = selfY - h.y;
        if (dy < -18 || dy > lookaheadPx * 0.85) continue;
        if (Math.abs(h.roadOffsetX - cand) < (selfW + h.width) * 0.5 + 6) {
          obstructed = true;
          break;
        }
      }
      if (obstructed) continue;

      const wallPenalty = Math.abs(cand) > safeMaxOff - 6 ? 12 : 0;
      const score = Math.abs(cand - selfOff) * 0.62 + Math.abs(cand - preferredOff) * 0.52 + wallPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestOff = cand;
      }
    }

    return { blocked: true, clearOffset: bestOff, leadSpeedKmh };
  }

  /**
   * Critically damped lateral steering with ±5px deadzone.
   * Eliminates horizontal oscillation ("sapateada") so Police, Rival, and Nemesis hold
   * rock-solid straight lines once aligned on their committed lane.
   */
  private stepStabilizedLateralSteer(
    currentOff: number,
    targetOff: number,
    currentVx: number,
    maxVx: number,
    accel: number,
    dt: number
  ): number {
    const err = targetOff - currentOff;
    // ±5px alignment deadzone: damp lateral velocity cleanly to 0 so the car holds a firm straight rail
    if (Math.abs(err) <= 5) {
      const damped = currentVx * Math.exp(-12.0 * dt);
      return Math.abs(damped) < 3.5 ? 0 : damped;
    }
    const effectiveErr = Math.abs(err) - 3.5;
    const desiredVx = Math.sign(err) * Math.min(maxVx, effectiveErr * 2.85);
    let nextVx = currentVx + clamp(desiredVx - currentVx, -accel * dt, accel * dt);
    // Extra damping inside final 16px approach prevents overshoot wobble
    if (Math.abs(err) < 16 && Math.sign(nextVx) === Math.sign(err)) {
      nextVx *= Math.exp(-3.4 * dt);
    }
    return clamp(nextVx, -maxVx, maxVx);
  }

  /**
   * Quick occupancy check used to verify whether a committed lane offset is still clear ahead.
   */
  private isCommittedLaneClearAhead(
    selfId: number | null,
    targetOff: number,
    selfY: number,
    selfW: number,
    lookaheadPx = 88
  ): boolean {
    for (let i = 0; i < this.traffic.length; i++) {
      const other = this.traffic[i];
      if (other.id === selfId || other.kind === 'fuel_car') continue;
      const dy = selfY - other.y;
      if (dy < -12 || dy > lookaheadPx) continue;
      if (Math.abs(other.roadOffsetX - targetOff) < (selfW + other.width) * 0.5 + 6) {
        return false;
      }
    }
    for (let i = 0; i < this.hazards.length; i++) {
      const h = this.hazards[i];
      if (h.active === false || h.triggered || h.tossed) continue;
      if (h.kind !== 'cone' && h.kind !== 'roadblock') continue;
      const dy = selfY - h.y;
      if (dy < 0 || dy > lookaheadPx * 0.85) continue;
      if (Math.abs(h.roadOffsetX - targetOff) < (selfW + h.width) * 0.5 + 5) {
        return false;
      }
    }
    return true;
  }

  /**
   * Organic Door-to-Door Police Pursuit & Team AI:
   * - Real Catch-Up Power: 112%–122% of player speed (scaled 1★→5★) when behind until reaching combat zone
   * - Door-to-Door Combat Lock: matches 98%–105% speed on a rock-solid parallel lane (±5px deadzone + damping)
   * - Maneuver Commitment Timer (0.75s–1.2s): sustains dodge/flank trajectories cleanly with zero sapateada
   * - Firm Telegraphed Lateral Shoves every 1.8s–2.4s (0.35s blinker -> 0.42s committed slam)
   * - 3★–5★ Police Turbo Bursts: elite interceptors & SWAT fire short turbo jets when player uses Nitro
   */
  private stepOrganicPoliceUnit(
    car: TrafficCar,
    role: 'flank_squeeze' | 'rear_pit' | 'heavy_ram' | 'front_intercept',
    carBounds: { left: number; right: number; center: number },
    effectiveStarLevel: number,
    dt: number
  ): void {
    const halfW = (carBounds.right - carBounds.left) * 0.5;
    const maxOff = Math.max(24, halfW - car.width * 0.5 - 4);
    const diffProfile = computePoliceDifficultyProfile(
      this.settings.standardDifficulty,
      effectiveStarLevel
    );
    let ai = this.policeAiMap.get(car.id);
    if (!ai) {
      const initPlayerOff = clamp(this.player.x - carBounds.center, -maxOff, maxOff);
      const initFlank: -1 | 1 = car.roadOffsetX >= initPlayerOff ? 1 : -1;
      const initGap = (PLAYER_WIDTH + car.width) * 0.5 + 8;
      let initTarget = initPlayerOff + initFlank * initGap;
      if (Math.abs(initTarget) > maxOff) initTarget = initPlayerOff - initFlank * initGap;
      ai = {
        role,
        reactionTimer: 0.25 + ((car.id * 37) % 6) * 0.01,
        sensedPlayerOff: initPlayerOff,
        sensedPlayerY: this.player.y,
        steerVx: 0,
        committedTargetOff: clamp(initTarget, -maxOff, maxOff),
        commitTimer: 0.78,
        committedMode:
          role === 'rear_pit' ? 'pit' : role === 'front_intercept' ? 'intercept' : 'flank',
        lungeState: 'idle',
        lungeTimer: 0,
        lungeCooldown: (1.6 + ((car.id * 17) % 7) * 0.1) * diffProfile.lungeCooldownScale,
        lungeDir: 0,
        lungeTargetOff: initPlayerOff,
        preferredFlank: initFlank,
        turboTimer: 0,
        turboCooldown: 1.6,
        turboReactionTimer: 0,
      };
      this.policeAiMap.set(car.id, ai);
    }
    ai.role = role;

    // 1. Delayed human sensing (~0.21–0.28s): NEVER mirror live player.x frame-by-frame
    const reactBase = effectiveStarLevel >= 2 ? 0.21 : 0.25;
    ai.reactionTimer -= dt;
    if (ai.reactionTimer <= 0) {
      ai.reactionTimer = reactBase + ((car.id * 37) % 6) * 0.01;
      ai.sensedPlayerOff = clamp(this.player.x - carBounds.center, -maxOff, maxOff);
      ai.sensedPlayerY = this.player.y;
    }
    if (ai.lungeCooldown > 0) ai.lungeCooldown = Math.max(0, ai.lungeCooldown - dt);
    if (ai.commitTimer > 0) ai.commitTimer = Math.max(0, ai.commitTimer - dt);
    if (ai.turboTimer > 0) ai.turboTimer = Math.max(0, ai.turboTimer - dt);
    if (ai.turboCooldown > 0) ai.turboCooldown = Math.max(0, ai.turboCooldown - dt);

    const tier = car.policeTier ?? 1;
    const starFactor = clamp((effectiveStarLevel - 1) / 4, 0, 1);
    const refSpeed = Math.max(175, this.player.speedKmh);
    const dyToPlayer = car.y - this.player.y; // > 0 when behind player

    // 2. 2★–5★ Police Turbo Burst (Elite Interceptors, SWAT & pursuing units react when player boosts or falls far back)
    const turboEligible = effectiveStarLevel >= 2 || tier === 2 || tier === 4;
    const farBehindTrigger = dyToPlayer > 72 && this.player.speedKmh > 250;
    if (
      turboEligible &&
      (this.player.nosActive || farBehindTrigger) &&
      ai.turboTimer <= 0 &&
      ai.turboCooldown <= 0 &&
      car.y > this.player.y - 70
    ) {
      ai.turboReactionTimer += dt;
      if (ai.turboReactionTimer >= 0.16) {
        ai.turboTimer = tier === 2 ? 2.4 : 2.0;
        ai.turboCooldown = (tier === 2 ? 3.5 : 4.1) * diffProfile.lungeCooldownScale;
        ai.turboReactionTimer = 0;
      }
    } else if (!this.player.nosActive && !farBehindTrigger) {
      ai.turboReactionTimer = 0;
    }

    // Emit crisp blue-cyan exhaust sparks during active Police Turbo burst
    if (ai.turboTimer > 0 && car.y > -20 && car.y < this.canvasH + 20 && Math.random() < 0.72) {
      for (const exOff of [-4, 4]) {
        this.spawnParticle(
          car.x + exOff,
          car.y + car.height * 0.52,
          (Math.random() - 0.5) * 14,
          125 + Math.random() * 65,
          0.18,
          2,
          Math.random() < 0.6 ? '#38bdf8' : '#e0f2fe',
          'nos'
        );
      }
    }

    // 3. Aceleração progressiva na entrada pela base da tela até emparelhar na lateral (sem velocidade absurda)
    const distGapBonus = dyToPlayer > 14 ? clamp((dyToPlayer - 14) / 145, 0, 0.12) : 0;
    const catchUpMult =
      1.12 +
      starFactor * 0.08 +
      clamp(diffProfile.catchUpBonus, 0, 0.08) +
      (tier === 2 ? 0.04 : 0) +
      distGapBonus;
    const turboBoostMult = ai.turboTimer > 0 ? 1.08 : 1.0;
    const maxPursuitSpeed = Math.min(545, refSpeed * Math.min(1.28, catchUpMult * turboBoostMult));
    const minPursuitSpeed = refSpeed * 0.91;

    // Compute desired lane offset by coordinated tactical role (emparelha e pressiona jogador para a mureta mais próxima ou corta a frente)
    const isNarrowRoad = carBounds.right - carBounds.left < 150;
    const policeAllowedLanes = isNarrowRoad ? [1, 2] : [0, 1, 2, 3];
    const starOneSlackPx = effectiveStarLevel === 1 ? 4 : 0;
    const doorGap =
      (PLAYER_WIDTH + car.width) * 0.5 +
      starOneSlackPx +
      (role === 'rear_pit' ? 3 : role === 'heavy_ram' ? 2 : 4);
    // Escolhe ativamente o flanco interno para empurrar o jogador contra a mureta mais próxima quando houver espaço (com histerese)
    if ((role === 'flank_squeeze' || role === 'heavy_ram') && Math.abs(ai.sensedPlayerOff) > 18 && ai.commitTimer <= 0) {
      const squeezeFromSide: -1 | 1 = ai.sensedPlayerOff > 0 ? -1 : 1;
      const squeezeCand = ai.sensedPlayerOff + squeezeFromSide * doorGap;
      if (Math.abs(squeezeCand) <= maxOff - 3) {
        ai.preferredFlank = squeezeFromSide;
      }
    }
    let preferredCand = ai.sensedPlayerOff + ai.preferredFlank * doorGap;
    if (Math.abs(preferredCand) > maxOff + 1) {
      ai.preferredFlank = ai.preferredFlank === 1 ? -1 : 1;
      preferredCand = ai.sensedPlayerOff + ai.preferredFlank * doorGap;
    }
    const policeDirective = evaluatePoliceArchetypeDirective(
      car,
      this.traffic,
      this.player,
      carBounds.center,
      (carBounds.right - carBounds.left) * 0.5
    );
    const rawTacticalDesiredOff =
      policeDirective.overrideDesiredOffsetX !== null
        ? clamp(policeDirective.overrideDesiredOffsetX, -maxOff, maxOff)
        : role === 'front_intercept' && dyToPlayer < -12
          ? clamp(ai.sensedPlayerOff, -maxOff, maxOff)
          : role === 'flank_squeeze' && dyToPlayer < -32
            ? clamp(ai.sensedPlayerOff, -maxOff, maxOff)
            : clamp(preferredCand, -maxOff, maxOff);

    // Regra Anti-Parede ativa na perseguição policial: impede viatura de fechar a última faixa livre na mesma altura
    const occupiedPoliceBand = this.getOccupiedLanesAtHeight(
      car.y,
      policeAllowedLanes,
      118,
      car.id
    );
    const wouldTargetSealRoad = (candOff: number): boolean => {
      if (policeAllowedLanes.length <= 1) return false;
      const candLane = clamp(
        Math.floor((candOff + ROAD_WIDTH * 0.5) / LANE_WIDTH),
        0,
        LANE_COUNT - 1
      );
      if (!policeAllowedLanes.includes(candLane)) return false;
      const sim = new Set(occupiedPoliceBand);
      sim.add(candLane);
      return sim.size >= policeAllowedLanes.length;
    };
    let tacticalDesiredOff = rawTacticalDesiredOff;
    if (wouldTargetSealRoad(tacticalDesiredOff)) {
      // Mantém pressão sem selar a pista: busca a faixa segura mais próxima que preserve ao menos 1 corredor livre
      let safeAlt: number | null = null;
      let safeAltDist = Infinity;
      for (let li = 0; li < policeAllowedLanes.length; li++) {
        const candOff = clamp(laneToRoadOffset(policeAllowedLanes[li]), -maxOff, maxOff);
        if (wouldTargetSealRoad(candOff)) continue;
        const d = Math.abs(candOff - rawTacticalDesiredOff);
        if (d < safeAltDist) {
          safeAltDist = d;
          safeAlt = candOff;
        }
      }
      tacticalDesiredOff = safeAlt !== null ? safeAlt : clamp(car.roadOffsetX, -maxOff, maxOff);
    }

    // Independent forward traffic & hazard scan
    const obs = this.findOrganicClearLaneOffset(
      car.id,
      car.roadOffsetX,
      car.y,
      car.width,
      maxOff,
      tacticalDesiredOff,
      142
    );

    // Longitudinal speed: Viaturas aceleram por trás até emparelhar na lateral para pressionar contra a mureta
    const targetDy =
      policeDirective.overrideTargetDy !== null
        ? policeDirective.overrideTargetDy
        : role === 'rear_pit'
          ? effectiveStarLevel >= 2
            ? 8
            : 14
          : role === 'front_intercept'
            ? -28
            : role === 'heavy_ram'
              ? 0
              : effectiveStarLevel >= 2
                ? -2
                : 2;
    let targetSpeed: number;
    if (dyToPlayer > targetDy + 12) {
      targetSpeed = Math.min(maxPursuitSpeed, refSpeed * policeDirective.speedCapMult);
    } else if (role === 'front_intercept' && dyToPlayer < -60) {
      // Interceptor à frente reduz suavemente para cortar a linha do jogador
      targetSpeed = refSpeed * 0.92;
    } else if (dyToPlayer < -54) {
      targetSpeed = minPursuitSpeed;
    } else if (dyToPlayer < targetDy - 10) {
      targetSpeed = refSpeed * (role === 'front_intercept' ? 0.96 : 0.99);
    } else if (dyToPlayer > targetDy + 4) {
      targetSpeed = refSpeed * (ai.turboTimer > 0 ? 1.08 : 1.045);
    } else {
      targetSpeed =
        refSpeed *
        (ai.lungeState === 'committed'
          ? 1.035
          : ai.turboTimer > 0
            ? 1.055
            : role === 'heavy_ram'
              ? 1.02
              : 1.01);
    }

    if (obs.blocked && obs.clearOffset === null) {
      targetSpeed = Math.min(targetSpeed, Math.max(95, obs.leadSpeedKmh * 0.96));
      car.isBraking = true;
    }

    const progressiveRearAccel =
      dyToPlayer > targetDy + 12
        ? 235 + clamp(dyToPlayer * 0.72, 0, 95)
        : ai.turboTimer > 0
          ? 345
          : 285;
    const accelRate =
      progressiveRearAccel * clamp(diffProfile.aggressiveness, 0.9, 1.25);
    if (car.speedKmh < targetSpeed) {
      car.speedKmh = Math.min(targetSpeed, car.speedKmh + accelRate * dt);
    } else {
      car.speedKmh = Math.max(targetSpeed, car.speedKmh - 210 * dt);
    }
    car.speedKmh = clamp(car.speedKmh, Math.min(minPursuitSpeed, targetSpeed), maxPursuitSpeed);

    // 4. Stabilized Lateral Control + Aggressive Difficulty-Scaled Shoves, PIT & Line Cutoffs
    const steerAggro = clamp(diffProfile.aggressiveness, 0.86, 1.24);
    const maxSteerVx = (tier === 2 ? 132 : tier === 4 ? 98 : 112) * steerAggro;
    const steerAccel = (tier === 2 ? 390 : tier === 4 ? 290 : 335) * steerAggro;

    if ((car.shovedByPlayerTimer ?? 0) > 0) {
      ai.lungeState = 'idle';
      ai.lungeTimer = 0;
      ai.lungeDir = 0;
      ai.commitTimer = 0.5;
      ai.committedTargetOff = clamp(car.roadOffsetX, -maxOff, maxOff);
      ai.steerVx *= Math.max(0, 1 - dt * 5.5);
      return;
    }

    const baseLungeCooldown = effectiveStarLevel >= 2 ? 1.25 : 2.15;
    if (ai.lungeState === 'telegraph') {
      ai.lungeTimer -= dt;
      ai.steerVx = this.stepStabilizedLateralSteer(
        car.roadOffsetX,
        clamp(car.roadOffsetX - ai.lungeDir * 3, -maxOff, maxOff),
        ai.steerVx,
        36,
        220,
        dt
      );
      if (ai.lungeTimer <= 0) {
        ai.lungeState = 'committed';
        ai.lungeTimer = role === 'heavy_ram' ? 0.48 : 0.42;
        const baseThrust =
          tier === 2 ? 214 : tier === 4 ? 180 : 194;
        const roleBonus = role === 'heavy_ram' ? 1.15 : role === 'rear_pit' ? 1.06 : 1.0;
        ai.steerVx = ai.lungeDir * baseThrust * roleBonus * diffProfile.lungeThrustScale;
      }
    } else if (ai.lungeState === 'committed') {
      ai.lungeTimer -= dt;
      const baseThrust =
        tier === 2 ? 208 : tier === 4 ? 174 : 188;
      const roleBonus = role === 'heavy_ram' ? 1.14 : role === 'rear_pit' ? 1.05 : 1.0;
      ai.steerVx = ai.lungeDir * baseThrust * roleBonus * diffProfile.lungeThrustScale;
      const hitWall =
        (ai.lungeDir < 0 && car.roadOffsetX <= -maxOff + 2) ||
        (ai.lungeDir > 0 && car.roadOffsetX >= maxOff - 2);
      if (ai.lungeTimer <= 0 || hitWall) {
        ai.lungeState = 'idle';
        ai.lungeTimer = 0;
        ai.lungeDir = 0;
        ai.lungeCooldown =
          (baseLungeCooldown + ((car.id * 17) % 7) * 0.08) * diffProfile.lungeCooldownScale;
        ai.commitTimer = effectiveStarLevel >= 2 ? 0.64 : 0.78;
        ai.committedMode =
          role === 'rear_pit' ? 'pit' : role === 'front_intercept' ? 'intercept' : 'flank';
        ai.committedTargetOff = tacticalDesiredOff;
        ai.steerVx *= 0.3;
      }
    } else {
      const inDoorStrikeWindow =
        (role === 'flank_squeeze' || role === 'heavy_ram') &&
        Math.abs(dyToPlayer) < 32 &&
        Math.abs(ai.sensedPlayerOff - car.roadOffsetX) >= 9 &&
        Math.abs(ai.sensedPlayerOff - car.roadOffsetX) < 62;
      const inRearPitWindow =
        role === 'rear_pit' &&
        dyToPlayer >= 4 &&
        dyToPlayer <= 36 &&
        Math.abs(ai.sensedPlayerOff - car.roadOffsetX) >= 8 &&
        Math.abs(ai.sensedPlayerOff - car.roadOffsetX) < 58;
      const inFrontCutoffWindow =
        role === 'front_intercept' &&
        dyToPlayer <= -14 &&
        dyToPlayer >= -64 &&
        Math.abs(ai.sensedPlayerOff - car.roadOffsetX) >= 10 &&
        Math.abs(ai.sensedPlayerOff - car.roadOffsetX) < 64;

      if (
        policeDirective.canEngagePlayer &&
        !obs.blocked &&
        ai.lungeCooldown <= 0 &&
        !wouldTargetSealRoad(ai.sensedPlayerOff) &&
        (inDoorStrikeWindow || inRearPitWindow || inFrontCutoffWindow)
      ) {
        ai.lungeState = 'telegraph';
        ai.lungeTimer = effectiveStarLevel >= 2 ? 0.26 : 0.3;
        ai.lungeDir = ai.sensedPlayerOff >= car.roadOffsetX ? 1 : -1;
        ai.lungeTargetOff = ai.sensedPlayerOff;
      } else {
        const committedStillClear = this.isCommittedLaneClearAhead(
          car.id,
          ai.committedTargetOff,
          car.y,
          car.width,
          84
        );

        if (obs.blocked && obs.clearOffset !== null && (ai.committedMode !== 'dodge' || !committedStillClear)) {
          ai.committedTargetOff = obs.clearOffset;
          ai.committedMode = 'dodge';
          ai.commitTimer = 0.85 + ((car.id * 13) % 3) * 0.1;
        } else if (ai.commitTimer <= 0) {
          ai.committedTargetOff = obs.blocked && obs.clearOffset !== null ? obs.clearOffset : tacticalDesiredOff;
          ai.committedMode = obs.blocked
            ? 'dodge'
            : role === 'rear_pit'
              ? 'pit'
              : role === 'front_intercept' || dyToPlayer < -30
                ? 'intercept'
                : 'flank';
          ai.commitTimer = 0.72 + ((car.id * 19) % 5) * 0.1;
        } else if (
          ai.committedMode === 'flank' ||
          ai.committedMode === 'pit' ||
          ai.committedMode === 'intercept'
        ) {
          if (
            Math.abs(tacticalDesiredOff - ai.committedTargetOff) > 16 &&
            this.isCommittedLaneClearAhead(car.id, tacticalDesiredOff, car.y, car.width, 92)
          ) {
            ai.committedTargetOff = tacticalDesiredOff;
            ai.commitTimer = Math.max(ai.commitTimer, 0.7);
          }
        }

        ai.steerVx = this.stepStabilizedLateralSteer(
          car.roadOffsetX,
          ai.committedTargetOff,
          ai.steerVx,
          maxSteerVx,
          steerAccel,
          dt
        );
      }
    }

    car.roadOffsetX = clamp(car.roadOffsetX + ai.steerVx * dt, -maxOff, maxOff);
    car.x = carBounds.center + car.roadOffsetX;
  }

  /**
   * Stabilized Door-to-Door Duel AI Layer for Nemesis:
   * - Zero "sapateada": critically damped steering + ±5px deadzone + 0.75s–1.2s maneuver commitment
   * - High-speed parallel door-to-door pressure & rear-diagonal PIT alternation
   * - 1.8s–2.4s firm telegraphed lateral slams committed strictly to locked trajectory
   * - Independent 148px avoidance of ALL civil cars, trucks & road hazards
   */
  private stepOrganicNemesisDuelAi(
    bounds: { left: number; right: number; center: number },
    prevOffsetX: number,
    prevY: number,
    dt: number
  ): void {
    if (this.nemesis.isNeutralized || this.nemesis.phase !== 'duel') return;
    const ai = this.nemesisOrganicAi;
    const halfW = (bounds.right - bounds.left) * 0.5;
    const nemBox = this.getNemesisVisualHitbox();
    const maxOff = Math.max(20, halfW - nemBox.w * 0.5 - 5);

    // Delayed reaction (~0.30s)
    ai.reactionTimer -= dt;
    if (ai.reactionTimer <= 0) {
      ai.reactionTimer = 0.3;
      ai.sensedPlayerOff = clamp(this.player.x - bounds.center, -maxOff, maxOff);
      ai.sensedPlayerY = this.player.y;
    }
    if (ai.lungeCooldown > 0) ai.lungeCooldown = Math.max(0, ai.lungeCooldown - dt);
    if (ai.commitTimer > 0) ai.commitTimer = Math.max(0, ai.commitTimer - dt);
    if (ai.tacticalNosTimer > 0) ai.tacticalNosTimer = Math.max(0, ai.tacticalNosTimer - dt);
    if (ai.tacticalNosCooldown > 0) ai.tacticalNosCooldown = Math.max(0, ai.tacticalNosCooldown - dt);
    if (ai.counterSteerTimer > 0) ai.counterSteerTimer = Math.max(0, ai.counterSteerTimer - dt);

    // Alternate smoothly between door-to-door squeeze and rear-diagonal PIT positioning
    ai.pitBiasTimer -= dt;
    if (ai.pitBiasTimer <= 0) {
      ai.pitModeActive = !ai.pitModeActive;
      ai.pitBiasTimer = ai.pitModeActive ? 3.4 : 4.6;
    }

    // Do not override active player-shove recoil or wall-slam launch, but allow counter-steer recovery
    if (this.nemesis.bumpFlashTimer > 0 || Math.abs(this.nemesis.vx ?? 0) > 65) {
      ai.lungeState = 'idle';
      ai.lungeTimer = 0;
      ai.commitTimer = 0.55;
      ai.committedTargetOff = clamp(prevOffsetX, -maxOff, maxOff);
      ai.steerVx = (this.nemesis.vx ?? 0) * 0.45;
      if (ai.counterSteerTimer > 0 && ai.counterSteerDir !== 0 && this.nemesis.bumpFlashTimer <= 0.14) {
        this.nemesis.steerAngle = clamp(ai.counterSteerDir * 0.85, -1, 1);
      }
      return;
    }

    // Arquétipo KAITO: transiciona por HP (>50% TECNICO, 20-50% AGRESSIVO, <=20% AGRESSIVO máximo)
    if (this.nemesis.archetype !== 'KAITO') {
      Object.assign(this.nemesis, assignKaitoArchetype());
    }
    const nemArchetypeState = resolveEffectiveRivalArchetype(this.nemesis, dt, 1);

    // Escolhe ativamente o flanco interno para disputar espaço sem raspar a mureta sozinho (com histerese)
    const preferredGap = ai.pitModeActive ? 22 : 25;
    if (Math.abs(ai.sensedPlayerOff) > 18 && ai.commitTimer <= 0) {
      const squeezeFlank: -1 | 1 = ai.sensedPlayerOff > 0 ? -1 : 1;
      const squeezeCand = ai.sensedPlayerOff + squeezeFlank * preferredGap;
      if (Math.abs(squeezeCand) <= maxOff - 5) {
        ai.preferredFlank = squeezeFlank;
      }
    }
    const prelimAction = computeRivalArchetypeAction({
      state: nemArchetypeState,
      entityRoadOffsetX: prevOffsetX,
      entityY: prevY,
      entityWidth: nemBox.w,
      playerRoadOffsetX: ai.sensedPlayerOff,
      playerY: this.player.y,
      playerWidth: PLAYER_WIDTH,
      maxHalf: maxOff,
      isUsingNitro: Boolean(this.nemesis.isUsingNitro),
    });
    let tacticalOff =
      prelimAction.effectiveMode === 'TECNICO'
        ? prelimAction.preferredOffsetX
        : ai.sensedPlayerOff + ai.preferredFlank * preferredGap;
    if (Math.abs(tacticalOff) > maxOff + 1) {
      ai.preferredFlank = ai.preferredFlank === 1 ? -1 : 1;
      tacticalOff = ai.sensedPlayerOff + ai.preferredFlank * preferredGap;
    }
    tacticalOff = clamp(tacticalOff, -maxOff + 2, maxOff - 2);

    // Independent forward scan over ALL civil cars, trucks & road hazards (~190px lookahead)
    const obs = this.findOrganicClearLaneOffset(
      null,
      prevOffsetX,
      prevY,
      nemBox.w,
      maxOff,
      tacticalOff,
      190
    );

    // Sistema de Nitro ativo do Nêmesis KAITO (>50% limpo com faixa livre; <=50% metade do cooldown ~2.5s caçando)
    const playerRefSpd = Math.max(95, this.player.speedKmh);
    const desiredY = ai.pitModeActive ? ai.sensedPlayerY + 14 : ai.sensedPlayerY - 4;
    const yErr = prevY - desiredY; // > 0 quando Nêmesis está atrás do jogador
    const playerOvertakingNem =
      Math.abs(prevY - this.player.y) < 250 ||
      this.player.nosActive ||
      this.player.speedKmh > this.nemesisDuelSpeedKmh + 8;
    const nemNitroRes = stepRivalNitroSystem({
      entity: this.nemesis,
      state: nemArchetypeState,
      rivalY: prevY,
      playerY: this.player.y,
      laneClearAhead: !obs.blocked,
      playerOvertakingOrAlongside: playerOvertakingNem,
      dt,
      canActivate: this.player.crashTimer <= 0,
    });
    if (nemNitroRes.isUsingNitro) {
      ai.tacticalNosTimer = Math.max(ai.tacticalNosTimer, this.nemesis.nitroTimer ?? 0);
    } else if (ai.lungeState !== 'committed') {
      ai.tacticalNosTimer = 0;
    }

    // Ritmo destravado e contínuo (sem degrau abrupto acima de 350 km/h): interpolação suave em yErr
    const nemSpeedRatio =
      yErr >= 0
        ? 1.0 + clamp(yErr / 115, 0, 0.14)
        : 1.0 - clamp(-yErr / 160, 0, 0.08);
    const nemHpSpeedMult = getRivalHpSpeedMultiplier(this.nemesis.hp, this.nemesis.maxHp);
    const nemContactSpeedMult = Math.min(
      this.nemesisContactSlowTimer > 0 ? 0.92 : 1,
      this.nemesisFrictionPrev ? 0.9 : 1
    );
    const nemTotalSpeedMult = nemHpSpeedMult * nemContactSpeedMult;
    const maxNemCeiling = Math.max(540, playerRefSpd * 1.15) * nemTotalSpeedMult;
    const minNemFloor = Math.max(85, playerRefSpd * 0.85) * nemTotalSpeedMult;
    let targetNemSpeed = playerRefSpd * clamp(nemSpeedRatio, 0.9, 1.15) * nemTotalSpeedMult;
    if (nemNitroRes.isUsingNitro) {
      targetNemSpeed = Math.min(maxNemCeiling, targetNemSpeed * nemNitroRes.speedBonusMult);
    }
    const speedAccelCap = 145 * nemNitroRes.accelMult * dt;
    const desiredSpeedDelta =
      (targetNemSpeed - this.nemesisDuelSpeedKmh) *
      (1 - Math.exp(-3.6 * nemNitroRes.accelMult * dt));
    this.nemesisDuelSpeedKmh += clamp(desiredSpeedDelta, -speedAccelCap, speedAccelCap);
    this.nemesisDuelSpeedKmh = clamp(this.nemesisDuelSpeedKmh, minNemFloor, maxNemCeiling);

    if (Math.abs(this.nemesis.vy ?? 0) <= 4) {
      const speedDeltaPx = (playerRefSpd - this.nemesisDuelSpeedKmh) * WORLD_SCROLL_PX_PER_KMH * dt;
      const gentleElasticRate = nemNitroRes.isUsingNitro ? 2.2 : 1.15;
      const rawElastic = clamp((desiredY - prevY) * gentleElasticRate * dt, -48 * dt, 48 * dt);
      const elasticDelta = prevY < 44 ? Math.max(rawElastic, 125 * dt) : rawElastic;
      const nextY = prevY + speedDeltaPx + elasticDelta;
      const minEntryY = Math.min(44, prevY);
      this.nemesis.y = clamp(nextY, minEntryY, this.canvasH - 28);
    }

    const nemArchetypeAction = computeRivalArchetypeAction({
      state: nemArchetypeState,
      entityRoadOffsetX: prevOffsetX,
      entityY: this.nemesis.y,
      entityWidth: nemBox.w,
      playerRoadOffsetX: ai.sensedPlayerOff,
      playerY: this.player.y,
      playerWidth: PLAYER_WIDTH,
      maxHalf: maxOff,
      isUsingNitro: nemNitroRes.isUsingNitro,
    });
    if (nemArchetypeAction.speedRatioBonus > 0) {
      this.nemesisDuelSpeedKmh = clamp(
        this.nemesisDuelSpeedKmh * (1 + nemArchetypeAction.speedRatioBonus * dt * 2.5),
        minNemFloor,
        maxNemCeiling
      );
    }

    if (obs.blocked && obs.clearOffset === null) {
      this.nemesisDuelSpeedKmh = Math.min(this.nemesisDuelSpeedKmh, Math.max(95, obs.leadSpeedKmh * 0.96));
    }

    const maxSteerVx = 128;
    const steerAccel = 350;
    let nextOffsetX = prevOffsetX;

    // Contact lunges & side-shoves disabled: Nemesis races cleanly by lane choice and pace
    ai.lungeState = 'idle';
    ai.lungeTimer = 0;
    ai.lungeDir = 0;
    this.nemesis.sideRamTelegraphTimer = 0;
    this.nemesis.sideRamLungeTimer = 0;

    const committedStillClear = this.isCommittedLaneClearAhead(null, ai.committedTargetOff, this.nemesis.y, nemBox.w, 108);
    if (obs.blocked && obs.clearOffset !== null && (ai.committedMode !== 'dodge' || !committedStillClear)) {
      ai.committedTargetOff = obs.clearOffset;
      ai.committedMode = 'dodge';
      ai.commitTimer = 0.95;
    } else if (ai.commitTimer <= 0) {
      ai.committedTargetOff = obs.blocked && obs.clearOffset !== null ? obs.clearOffset : tacticalOff;
      ai.committedMode = obs.blocked ? 'dodge' : ai.pitModeActive ? 'pit' : 'flank';
      ai.commitTimer = 0.88;
    } else if (
      (ai.committedMode === 'flank' || ai.committedMode === 'pit') &&
      Math.abs(tacticalOff - ai.committedTargetOff) > 18 &&
      this.isCommittedLaneClearAhead(null, tacticalOff, this.nemesis.y, nemBox.w, 108)
    ) {
      ai.committedTargetOff = tacticalOff;
      ai.commitTimer = Math.max(ai.commitTimer, 0.78);
    }

    ai.steerVx = this.stepStabilizedLateralSteer(
      prevOffsetX,
      ai.committedTargetOff,
      ai.steerVx,
      maxSteerVx,
      steerAccel,
      dt
    );

    nextOffsetX = clamp(prevOffsetX + ai.steerVx * dt, -maxOff, maxOff);
    this.nemesis.roadOffsetX = nextOffsetX;
    this.nemesis.x = bounds.center + nextOffsetX;
    this.nemesis.vx = ai.steerVx;
    const counterBoost =
      ai.counterSteerTimer > 0 && ai.counterSteerDir !== 0
        ? ai.counterSteerDir * 0.72 * clamp(ai.counterSteerTimer / 0.42, 0, 1)
        : 0;
    this.nemesis.steerAngle = clamp(ai.steerVx / 115 + counterBoost, -1, 1);
  }

  private applyPlayerRacerContactSlow(): void {
    const refKmh =
      this.playerRacerRefSpeedKmh > 0
        ? Math.max(this.playerRacerRefSpeedKmh, this.player.speedKmh)
        : this.player.speedKmh;
    this.playerRacerRefSpeedKmh = refKmh;
    const minImpactKmh = Math.max(45, refKmh * 0.92);
    this.playerRacerContactSlowTimer = 0.5;
    this.playerRacerSlowCapKmh = minImpactKmh;
    if (this.player.speedKmh > minImpactKmh) {
      this.player.speedKmh = minImpactKmh;
    }
  }

  private markPlayerRacerFriction(): void {
    const refKmh =
      this.playerRacerRefSpeedKmh > 0
        ? Math.max(this.playerRacerRefSpeedKmh, this.player.speedKmh)
        : this.player.speedKmh;
    this.playerRacerRefSpeedKmh = refKmh;
    this.playerRacerFrictionActive = true;
    this.playerRacerFrictionCapKmh = Math.max(45, refKmh * 0.9);
  }

  private stepStreetRacerContactSlows(dt: number): void {
    for (let i = 0; i < this.streetRacerSlowIds.length; i++) {
      if (this.streetRacerSlowTimers[i] > 0) {
        const next = this.streetRacerSlowTimers[i] - dt;
        if (next <= 0) {
          this.streetRacerSlowTimers[i] = 0;
          this.streetRacerSlowIds[i] = 0;
        } else {
          this.streetRacerSlowTimers[i] = next;
        }
      }
    }
  }

  private setStreetRacerContactSlow(carId: number, durationSec: number): void {
    let emptySlot = -1;
    for (let i = 0; i < this.streetRacerSlowIds.length; i++) {
      if (this.streetRacerSlowIds[i] === carId) {
        this.streetRacerSlowTimers[i] = durationSec;
        return;
      }
      if (emptySlot < 0 && this.streetRacerSlowIds[i] === 0) {
        emptySlot = i;
      }
    }
    const slot = emptySlot >= 0 ? emptySlot : 0;
    this.streetRacerSlowIds[slot] = carId;
    this.streetRacerSlowTimers[slot] = durationSec;
  }

  private getStreetRacerContactSlow(carId: number): number {
    for (let i = 0; i < this.streetRacerSlowIds.length; i++) {
      if (this.streetRacerSlowIds[i] === carId) {
        return this.streetRacerSlowTimers[i];
      }
    }
    return 0;
  }

  private markStreetRacerFriction(carId: number): void {
    for (let i = 0; i < this.streetRacerFrictionCount; i++) {
      if (this.streetRacerFrictionIds[i] === carId) return;
    }
    if (this.streetRacerFrictionCount < this.streetRacerFrictionIds.length) {
      this.streetRacerFrictionIds[this.streetRacerFrictionCount++] = carId;
    }
  }

  private isStreetRacerFrictionActive(carId: number): boolean {
    for (let i = 0; i < this.streetRacerFrictionPrevCount; i++) {
      if (this.streetRacerFrictionPrevIds[i] === carId) return true;
    }
    return false;
  }

  /**
   * Stabilized Door-to-Door Duel AI Layer for Rival Boss (Takedown Mode):
   * - Zero "sapateada": critically damped steering + ±5px deadzone + 0.75s–1.2s maneuver commitment
   * - Smooth, natural rubber-banding (no teleportation or sudden speed snapping)
   * - Clean ~190px truck/wall avoidance with comfortable guardrail clearance
   */
  private stepOrganicRivalDuelAi(
    rival: RivalState,
    prevOffsetX: number,
    rivalBounds: { left: number; right: number; center: number },
    dt: number
  ): void {
    const ai = this.rivalOrganicAi;
    const halfW = (rivalBounds.right - rivalBounds.left) * 0.5;
    const maxOff = Math.max(20, halfW - rival.width * 0.5 - 6);

    // Delayed reaction sampling (~0.29s)
    ai.reactionTimer -= dt;
    if (ai.reactionTimer <= 0) {
      ai.reactionTimer = 0.29;
      ai.sensedPlayerOff = clamp(this.player.x - rivalBounds.center, -maxOff, maxOff);
      ai.sensedPlayerY = this.player.y;
    }
    if (ai.lungeCooldown > 0) ai.lungeCooldown = Math.max(0, ai.lungeCooldown - dt);
    if (ai.commitTimer > 0) ai.commitTimer = Math.max(0, ai.commitTimer - dt);
    if (ai.tacticalNosCooldown > 0) ai.tacticalNosCooldown = Math.max(0, ai.tacticalNosCooldown - dt);
    if (ai.counterSteerTimer > 0) ai.counterSteerTimer = Math.max(0, ai.counterSteerTimer - dt);

    // Resolve arquétipo + escaneia pista à frente para guiar o Nitro por personalidade
    const rivalArchetypeState = resolveEffectiveRivalArchetype(
      rival,
      dt,
      Math.max(1, 100 - (rival.stageId - 1) * 14)
    );
    const dyToPlayer = rival.y - this.player.y;
    const inRevenge = (rival.revengeTimer ?? 0) > 0;
    const maxSteerVx = inRevenge ? 132 : 118;
    const steerAccel = inRevenge ? 360 : 315;

    const flankGap = (PLAYER_WIDTH + rival.width) * 0.5 + (inRevenge ? 8 : 10);
    let flankCand = ai.sensedPlayerOff + ai.preferredFlank * flankGap;
    if (Math.abs(flankCand) > maxOff + 1) {
      ai.preferredFlank = ai.preferredFlank === 1 ? -1 : 1;
      flankCand = ai.sensedPlayerOff + ai.preferredFlank * flankGap;
    }
    flankCand = clamp(flankCand, -maxOff + 2, maxOff - 2);

    const rivalArchetypeAction = computeRivalArchetypeAction({
      state: rivalArchetypeState,
      entityRoadOffsetX: prevOffsetX,
      entityY: rival.y,
      entityWidth: rival.width,
      playerRoadOffsetX: ai.sensedPlayerOff,
      playerY: this.player.y,
      playerWidth: PLAYER_WIDTH,
      maxHalf: maxOff,
      isUsingNitro: Boolean(rival.isUsingNitro),
    });

    let tacticalOff =
      rivalArchetypeAction.effectiveMode === 'TECNICO'
        ? rivalArchetypeAction.preferredOffsetX
        : flankCand;
    let tacticalMode: 'flank' | 'pit' | 'defend' = 'flank';
    if (rivalArchetypeAction.effectiveMode === 'AGRESSIVO') {
      if ((dyToPlayer < -28 && dyToPlayer > -115) || (rival.isUsingNitro && Math.abs(dyToPlayer) < 250)) {
        tacticalOff = clamp(ai.sensedPlayerOff, -maxOff + 2, maxOff - 2);
        tacticalMode = 'defend';
      } else if (dyToPlayer >= 10 && dyToPlayer <= 44) {
        const pitGap = (PLAYER_WIDTH + rival.width) * 0.5 + 8;
        let pitCand = ai.sensedPlayerOff + ai.preferredFlank * pitGap;
        if (Math.abs(pitCand) > maxOff - 3) pitCand = ai.sensedPlayerOff - ai.preferredFlank * pitGap;
        tacticalOff = clamp(pitCand, -maxOff + 2, maxOff - 2);
        tacticalMode = 'pit';
      }
    }

    // Independent forward traffic/truck/hazard avoidance (~190px lookahead)
    const obs = this.findOrganicClearLaneOffset(
      null,
      prevOffsetX,
      rival.y,
      rival.width,
      maxOff,
      tacticalOff,
      190
    );

    const gapMeters = rival.distanceMeters - this.distanceMeters;
    const playerOvertakingRival =
      Math.abs(dyToPlayer) < 250 ||
      (gapMeters < 18 && gapMeters > -22 && this.player.speedKmh > rival.speedKmh + 6);
    const rivalNitroRes = stepRivalNitroSystem({
      entity: rival,
      state: rivalArchetypeState,
      rivalY: rival.y,
      playerY: this.player.y,
      laneClearAhead: !obs.blocked && !rival.yieldBehindTraffic,
      playerOvertakingOrAlongside: playerOvertakingRival,
      dt,
      canActivate:
        (rival.spinTimer ?? 0) <= 0 &&
        (rival.playerInterventionTimer ?? 0) <= 0 &&
        this.player.crashTimer <= 0,
    });
    rival.nosActive = rivalNitroRes.isUsingNitro;
    rival.nosTimer = rival.nitroTimer ?? 0;

    // Velocidade destravada do Rival Boss + degradação por dano (<50%: -5%, <25%: -12%) e lentidão de contato/atrito
    const playerRefKmh = Math.max(95, this.player.speedKmh);
    const rivalTotalSpeedMult =
      getRivalHpSpeedMultiplier(rival.hp, rival.maxHp) *
      Math.min(
        this.rivalBossContactSlowTimer > 0 ? 0.92 : 1,
        this.rivalBossFrictionPrev ? 0.9 : 1
      );
    const maxRivalSpeedKmh = Math.max(540, playerRefKmh * 1.15) * rivalTotalSpeedMult;
    const minRivalSpeedKmh = Math.max(40, playerRefKmh * 0.85) * rivalTotalSpeedMult;
    if ((rival.spinTimer ?? 0) <= 0 && !rival.yieldBehindTraffic && (rival.playerInterventionTimer ?? 0) <= 0) {
      let targetSpeedKmh = rival.speedKmh;
      if (gapMeters < -4) {
        const behindRatio = 1.06 + clamp((-gapMeters - 4) / 28, 0, 0.09);
        targetSpeedKmh = Math.min(maxRivalSpeedKmh, Math.max(220, playerRefKmh * behindRatio) * rivalTotalSpeedMult);
      } else if (gapMeters > 26 && this.player.speedKmh > 140) {
        targetSpeedKmh = Math.max(minRivalSpeedKmh, playerRefKmh * 0.96 * rivalTotalSpeedMult);
      } else if (Math.abs(gapMeters) <= 26 && this.player.speedKmh > 120) {
        targetSpeedKmh = Math.min(
          maxRivalSpeedKmh,
          playerRefKmh * (1.015 + rivalArchetypeState.intensity * 0.035) * rivalTotalSpeedMult
        );
      }
      if (rivalNitroRes.isUsingNitro) {
        targetSpeedKmh = Math.min(
          maxRivalSpeedKmh,
          Math.max(targetSpeedKmh, playerRefKmh * rivalTotalSpeedMult) * rivalNitroRes.speedBonusMult
        );
      }
      const accelStep = 165 * rivalNitroRes.accelMult * dt;
      const decelStep = 115 * dt;
      const speedDiff = targetSpeedKmh - rival.speedKmh;
      const speedAlpha = 1 - Math.exp(-3.4 * rivalNitroRes.accelMult * dt);
      rival.speedKmh += clamp(speedDiff * speedAlpha, -decelStep, accelStep);
      if (rivalArchetypeAction.speedRatioBonus > 0) {
        rival.speedKmh = Math.min(
          maxRivalSpeedKmh,
          rival.speedKmh + rival.speedKmh * rivalArchetypeAction.speedRatioBonus * dt * 1.4
        );
      }
      rival.speedKmh = clamp(rival.speedKmh, minRivalSpeedKmh, maxRivalSpeedKmh);
    }

    // Do not fight player shove, pinball knockback, or spin-out physics, but reflect counter-steer angle
    if (
      (rival.spinTimer ?? 0) > 0 ||
      (rival.playerInterventionTimer ?? 0) > 0 ||
      Math.abs(rival.lateralVx ?? 0) > 22
    ) {
      ai.lungeState = 'idle';
      ai.lungeTimer = 0;
      ai.lungeDir = 0;
      ai.commitTimer = 0.6;
      ai.committedTargetOff = clamp(prevOffsetX, -maxOff, maxOff);
      ai.steerVx = (rival.lateralVx ?? 0) * 0.35;
      if ((rival.spinTimer ?? 0) <= 0 && ai.counterSteerTimer > 0 && ai.counterSteerDir !== 0) {
        rival.steerAngle = clamp(ai.counterSteerDir * 0.82, -1, 1);
      }
      return;
    }

    // Contact lunges & side-shoves disabled: Rival Boss races cleanly by lane choice and pace
    ai.lungeState = 'idle';
    ai.lungeTimer = 0;
    ai.lungeDir = 0;
    rival.doorBangLungeTimer = 0;
    rival.revengeShuntActive = false;

    const committedStillClear = this.isCommittedLaneClearAhead(
      null,
      ai.committedTargetOff,
      rival.y,
      rival.width,
      108
    );
    if (obs.blocked && obs.clearOffset !== null && (ai.committedMode !== 'dodge' || !committedStillClear)) {
      ai.committedTargetOff = obs.clearOffset;
      ai.committedMode = 'dodge';
      ai.commitTimer = 0.95;
    } else if (ai.commitTimer <= 0) {
      ai.committedTargetOff = obs.blocked && obs.clearOffset !== null ? obs.clearOffset : tacticalOff;
      ai.committedMode = obs.blocked ? 'dodge' : tacticalMode;
      ai.commitTimer = 0.92;
    } else if (
      (ai.committedMode === 'flank' || ai.committedMode === 'pit' || ai.committedMode === 'defend') &&
      Math.abs(tacticalOff - ai.committedTargetOff) > 20 &&
      this.isCommittedLaneClearAhead(null, tacticalOff, rival.y, rival.width, 108)
    ) {
      ai.committedTargetOff = tacticalOff;
      ai.commitTimer = Math.max(ai.commitTimer, 0.8);
    }

    ai.steerVx = this.stepStabilizedLateralSteer(
      prevOffsetX,
      ai.committedTargetOff,
      ai.steerVx,
      maxSteerVx,
      steerAccel,
      dt
    );
    rival.signalDir =
      ai.committedMode === 'dodge' && Math.abs(ai.committedTargetOff - prevOffsetX) > 10
        ? ai.committedTargetOff >= prevOffsetX
          ? 1
          : -1
        : 0;

    const nextOff = clamp(prevOffsetX + ai.steerVx * dt, -maxOff, maxOff);
    rival.roadOffsetX = nextOff;
    rival.x = rivalBounds.center + nextOff;
    const counterBoost =
      ai.counterSteerTimer > 0 && ai.counterSteerDir !== 0
        ? ai.counterSteerDir * 0.72 * clamp(ai.counterSteerTimer / 0.42, 0, 1)
        : 0;
    rival.steerAngle = clamp(ai.steerVx / 115 + counterBoost, -1, 1);
  }

  private addFloatingText(
    _x: number,
    _y: number,
    text: string,
    _color: string,
    isTutorial = false
  ): void {
    if (!shouldEnqueueCallout(isTutorial, this.tutorialEnabled)) return;
    if (text.includes('POLÍCIA') || text.includes('PROCURADO') || text.includes('JAMMER') || text.includes('NÊMESIS')) {
      return;
    }
    enqueueWarningToQueue(this.warningQueue, text, isTutorial);
  }

  private triggerCrash(reasonText?: string): void {
    if (this.player.crashTimer > 0 || this.player.invulnTimer > 0) return;
    this.player.crashTimer = 1.15;
    this.player.invulnTimer = 0;
    this.player.speedKmh = 0;
    this.player.rpm = 0.1;
    this.player.gear = 'LO';
    this.player.vx = 0;
    this.player.steerAngle = 0;
    this.player.nosActive = false;
    this.player.skidDir = 0;
    this.player.skidTimer = 0;
    this.player.skidRecoveryProgress = 0;
    this.player.scrapeCooldown = 0;
    this.player.shiftFlameTimer = 0;
    this.player.oilSlipTimer = 0;
    this.player.recoilVx = 0;
    this.player.recoilTimer = 0;
    this.player.isBraking = false;
    this.player.isDecelerating = false;
    this.input.nosJustPressed = false;
    this.input.shiftJustPressed = false;
    markWallScrapeOrCrash(this.drivingFlowState, true);
    resetApexExitState(this.apexExitState);
    const effPhys = this.getEffectiveCarResult().physics;
    this.player.fuel = 100;
    if (this.settings.mode === 'takedown' && !this.playerDestroyedInDuel) {
      const armorScale = effPhys.armorPenaltyScale ?? 1;
      const crashHpDmg = Math.round(45 * armorScale);
      this.player.hp = Math.max(0, (this.player.hp ?? PLAYER_TAKEDOWN_MAX_HP) - crashHpDmg);
      if (this.player.hp <= 0) {
        this.invalidateRun();
        this.playerDestroyedInDuel = true;
        this.lastLossByCrash = true;
      }
    }
    if ((this.player.hp ?? PLAYER_MAX_HP) <= 0) {
      this.invalidateRun();
      this.playerDestroyedInDuel = true;
      this.lastLossByCrash = true;
    }
    this.crashesInStage += 1;
    this.audio.playExplosion();
    triggerHaptic([80, 40, 120]);
    this.triggerArcadeVehicleExplosion(this.player.x, this.player.y, 1.1);

    this.addFloatingText(
      this.player.x,
      this.player.y - 24,
      this.playerDestroyedInDuel ? 'CARRO DESTRUÍDO!' : reasonText ?? 'COLISÃO!',
      '#f87171'
    );
    this.emitSnapshot(true);
  }

  private applyPlayerHpDamage(
    baseDamage: number,
    source: 'traffic' | 'combat',
    exactDamage = false
  ): number {
    if (this.settings.mode === 'time_attack') return 0;
    if (baseDamage <= 0 || this.player.crashTimer > 0) return 0;
    if (source === 'traffic') {
      if ((this.player.trafficDamageIframeTimer ?? 0) > 0) {
        return 0;
      }
      this.player.trafficDamageIframeTimer = COMBAT_HIT_COOLDOWN_SEC;
    }
    let scaledDamage: number;
    if (exactDamage) {
      scaledDamage = Math.max(1, Math.round(baseDamage));
    } else {
      const armorScale = this.getEffectiveCarResult().physics.armorPenaltyScale ?? 1;
      const rawScaled = computeScaledPlayerDamage(
        baseDamage,
        this.settings.difficultySystem,
        this.settings.standardDifficulty
      );
      scaledDamage = Math.max(1, Math.round(rawScaled * armorScale));
    }
    this.player.hp = Math.max(0, (this.player.hp ?? PLAYER_MAX_HP) - scaledDamage);
    if (this.player.hp <= 0) {
      this.invalidateRun();
      this.playerDestroyedInDuel = true;
      this.lastLossByCrash = true;
      this.player.invulnTimer = 0;
      this.triggerCrash('CARRO DESTRUÍDO!');
    }
    return scaledDamage;
  }

  private applyTimeAttackPenalty(seconds: number, reason: string): void {
    if (this.settings.mode !== 'time_attack' || this.player.crashTimer > 0) return;
    if ((this.player.taPenaltyCooldown ?? 0) > 0) return;
    this.player.taPenaltyCooldown = 0.65;
    this.stageTimeSec += seconds;
    this.addFloatingText(
      this.player.x,
      this.player.y - 62,
      `+${seconds.toFixed(1)}s PENALIDADE (${reason})`,
      '#ef4444'
    );
  }

  private applyPlayerRecovery(
    amount: number,
    options?: { triggerAura?: boolean; auraDuration?: number }
  ): number {
    if (this.player.crashTimer > 0) return 0;
    const maxHp = this.player.maxHp ?? PLAYER_MAX_HP;
    const res = applyPlayerHeal(this.player.hp, maxHp, amount);
    this.player.hp = res.hp;
    if (options?.triggerAura !== false && (res.healed > 0 || (options?.auraDuration ?? 0) > 0.7)) {
      this.player.repairAuraTimer = Math.max(
        this.player.repairAuraTimer ?? 0,
        options?.auraDuration ?? 0.6
      );
    }
    return res.healed;
  }

  private getProgressAtScreenY(screenY: number, currentProgress: number, stageDist: number): number {
    const deltaMeters = (this.player.y - screenY) * METERS_PER_WORLD_PX;
    return clamp(currentProgress + deltaMeters / stageDist, 0, 1);
  }

  private getWorldYAtScreenY(screenY: number): number {
    return this.trackDistance + (this.player.y - screenY);
  }

  private syncRoadCurveFrameCache(
    trackId: AnyTrackId,
    distanceMeters: number,
    trackDistance: number,
    progress: number,
    stageDist: number
  ): void {
    updateActiveRoadCurveFrameCache(
      trackId,
      distanceMeters,
      trackDistance,
      this.player.y,
      progress,
      stageDist,
      this.settings.mirrorMode
    );
  }

  private getRoadCenterXAtY(screenY: number): number {
    return ROAD_CENTER_X + sampleCurveCenterOffsetLut(screenY);
  }

  private getRoadCurvatureAtY(screenY: number): number {
    return sampleCurveCurvatureLut(screenY);
  }

  private getRoadApexAtY(screenY: number): number {
    return sampleCurveApexLut(screenY);
  }

  private getRoadCurveDirAtY(screenY: number): number {
    return sampleCurveDirLut(screenY);
  }

  private getRoadLocalSlopeAtY(screenY: number): number {
    return (this.getRoadCenterXAtY(screenY - 16) - this.getRoadCenterXAtY(screenY + 16)) / 32;
  }

  private update(dt: number, nowMs: number): void {
    this.lastFrameDt = dt;
    this.animTime += dt;

    if (this.phase === 'title' || this.phase === 'garage') {
      const idleStep = (this.phase === 'title' ? 320 : 260) * dt;
      this.trackDistance += idleStep;
      const idleTrackId: AnyTrackId = this.phase === 'title' ? 7 : this.stageId;
      this.syncRoadCurveFrameCache(
        idleTrackId,
        this.trackDistance * METERS_PER_WORLD_PX,
        this.trackDistance,
        0,
        12000
      );
      const demoCenter = this.getRoadCenterXAtY(this.player.y);
      this.player.x = demoCenter + laneToRoadOffset(1) + Math.sin(this.animTime * 0.9) * 14;
      this.player.steerAngle = Math.cos(this.animTime * 0.9) * 0.45;
      this.player.isBraking = false;
      this.player.isDecelerating = false;
      this.player.nosActive = false;
      this.player.shiftFlameTimer = 0;
      this.cameraZoom = 1.0;
      this.currentCurve = 0;
      this.cameraOffsetX = 0;
      return;
    }

    if (this.phase !== 'playing') {
      return;
    }

    this.cameraZoom = computeNitroCameraZoom(this.cameraZoom, this.player.nosActive, dt);
    this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.4);
    if (this.shakeTrauma <= 0.01) {
      this.shakeDirX = 0;
      this.shakeDirY = 0;
    }
    this.doorGrindSparkTimer = Math.max(0, this.doorGrindSparkTimer - dt);
    this.doorGrindAudioTimer = Math.max(0, this.doorGrindAudioTimer - dt);
    this.npcSkidAudioCooldown = Math.max(0, this.npcSkidAudioCooldown - dt);
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      stepArcadeExplosionShake(this.arcadeExplosions, dt);
      this.updateParticles(dt);
      this.updateFlyingDebris(dt, 0);
      return;
    }

    const trackId = this.activeTrackId;
    const stage = getTrackConfig(trackId);
    const stageDistBefore = this.getEffectiveStageDistance();
    const progressBefore = clamp(this.distanceMeters / stageDistBefore, 0, 1);
    this.syncRoadCurveFrameCache(
      trackId,
      this.distanceMeters,
      this.trackDistance,
      progressBefore,
      stageDistBefore
    );
    const boundsAtPlayer = getEffectiveRoadBoundsAtWorldY(
      trackId,
      this.trackDistance,
      progressBefore,
      this.settings.mirrorMode,
      this.effectiveSectorLevel
    );
    let playerRoadOffset = this.player.x - boundsAtPlayer.center;
    const mods = computeDifficultyModifiers(
      this.settings.difficultySystem,
      this.settings.standardDifficulty,
      this.totalDistanceMeters
    );
    void mods;

    if (this.launchSequence.phase === 'countdown' || this.launchSequence.controlsLocked) {
      this.player.speedKmh = 0;
      this.player.vx = 0;
      const launchRes = stepLaunchSequence(this.launchSequence, dt);
      this.launchSequence = launchRes.state;
      this.launchRampEase = launchRes.rampEase;

      if (launchRes.justReleasedGo) {
        this.audio.playCheckpointChime();
      } else if (launchRes.stepChanged) {
        this.audio.playRecoveryChime();
      }

      if (this.launchSequence.controlsLocked || this.launchSequence.phase === 'countdown') {
        this.player.x = boundsAtPlayer.center;
        this.player.vx = 0;
        this.player.speedKmh = 0;
        this.player.rpm = 0.14 + Math.sin(this.animTime * 14) * 0.03;
        this.player.steerAngle = 0;
        this.player.driftAngle = 0;
        this.player.nosActive = false;
        this.player.isBraking = false;
        this.player.isDecelerating = false;
        this.input.nosJustPressed = false;
        this.input.shiftJustPressed = false;
        this.currentCurve = 0;
        this.curvePushVx = 0;
        this.cameraOffsetX = 0;
        this.updateParticles(dt);
        this.syncTelemetrySnapshot();
        this.audio.updateEngine(this.player.rpm, 0, false, false, nowMs);
        this.emitSnapshot(false, nowMs);
        return;
      }
    } else if (this.launchSequence.phase === 'go_ramp') {
      const launchRes = stepLaunchSequence(this.launchSequence, dt);
      this.launchSequence = launchRes.state;
      this.launchRampEase = launchRes.rampEase;
    } else {
      this.launchRampEase = 1;
    }

    this.stageTimeSec += dt;
    snapshotTrafficPreStep(this.drivingFlowState, this.traffic, this.player.x, this.player.y);

    if (this.paletteTransition) {
      const tr = stepPaletteTransition(this.paletteTransition, dt);
      this.paletteTransition = tr.next;
      if (tr.palette) {
        this.activePalette = resolveS05TropicalSunsetPalette(
          trackId,
          this.activeTrackProfile.id,
          tr.palette
        );
      }
      if (tr.nightAlpha !== null) {
        this.activeNightAlpha = isS05ZonaSulTrack(trackId, this.activeTrackProfile.id)
          ? 0
          : tr.nightAlpha;
      }
    }
    if (!this.biomePortalTransition && this.horizonFadeAlpha < 1) {
      this.horizonFadeAlpha = Math.min(1, this.horizonFadeAlpha + dt * 0.5);
    }
    if (this.downshiftBrakeTimer > 0) {
      this.downshiftBrakeTimer = Math.max(0, this.downshiftBrakeTimer - dt);
    }
    if (this.hudStaticTimer > 0) {
      this.hudStaticTimer = Math.max(0, this.hudStaticTimer - dt);
    }
    if (this.checkpointFlashTimer > 0) {
      this.checkpointFlashTimer = Math.max(0, this.checkpointFlashTimer - dt);
    }
    if ((this.player.tirePunctureTimer ?? 0) > 0) {
      this.player.tirePunctureTimer = Math.max(0, (this.player.tirePunctureTimer ?? 0) - dt);
    }
    if ((this.player.empTimer ?? 0) > 0) {
      this.player.empTimer = Math.max(0, (this.player.empTimer ?? 0) - dt);
    }
    if (this.policeAlertCooldown > 0) {
      this.policeAlertCooldown = Math.max(0, this.policeAlertCooldown - dt);
    }
    if (this.lightningFlashAlpha > 0) {
      this.lightningFlashAlpha = Math.max(0, this.lightningFlashAlpha - dt * 2.8);
    }
    if ((this.player.jumpTimer ?? 0) > 0) {
      this.player.jumpTimer = Math.max(0, (this.player.jumpTimer ?? 0) - dt);
    }

    // Step expanding shockwaves (explosive tanker blast & 5★ EMP discharge)
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= dt;
      const t = 1 - clamp(sw.life / sw.maxLife, 0, 1);
      sw.radius = 12 + (sw.maxRadius - 12) * t;
      if (sw.life <= 0) {
        this.shockwaves.splice(i, 1);
      }
    }

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) {
        this.bannerText = null;
      }
    }
    if (this.vsBanner) {
      this.vsBanner.timer -= dt;
      if (this.vsBanner.timer <= 0) {
        this.vsBanner = null;
      }
    }

    if (stage.hasRain) {
      this.updateRain(dt);
    }
    if (stage.hasLightning) {
      this.lightningCooldown -= dt;
      if (this.lightningCooldown <= 0) {
        this.lightningCooldown = 4.5 + Math.random() * 5.0;
        this.lightningFlashAlpha = 0.85;
        this.audio.playLightningThunder();
      }
    }

    // Step real vertical jump arc (altitude z > 0, aerial invulnerability & 360° Nitro Stunt Flip)
    const jumpArc = stepPlayerJumpArc(this.player, dt);
    if (jumpArc.airborne && this.player.stuntFlipActive && Math.random() < 0.7) {
      this.spawnParticle(
        this.player.x + (Math.random() - 0.5) * 14,
        this.player.y + 8,
        (Math.random() - 0.5) * 55,
        90 + Math.random() * 50,
        0.24,
        3,
        Math.random() < 0.5 ? '#fde047' : '#38bdf8',
        'spark'
      );
    }
    if (jumpArc.justLanded) {
      this.shakeTrauma = Math.max(this.shakeTrauma, 0.28);
      for (let p = 0; p < 10; p++) {
        const ang = (Math.PI * 2 * p) / 10;
        this.spawnParticle(
          this.player.x,
          this.player.y + 10,
          Math.cos(ang) * 55,
          Math.sin(ang) * 35 + 45,
          0.28,
          3,
          jumpArc.completedStuntFlip ? (p % 2 === 0 ? '#fde047' : '#38bdf8') : '#cbd5e1',
          jumpArc.completedStuntFlip ? 'spark' : 'smoke'
        );
      }
      if (jumpArc.completedStuntFlip) {
        this.pendingStatsPerfectStuntFlips += 1;
        this.score += STUNT_FLIP_BONUS_POINTS;
        this.highScore = Math.max(this.highScore, Math.floor(this.score));
        this.player.nos = clamp(this.player.nos + STUNT_FLIP_NOS_BONUS, 0, 100);
        this.audio.playStuntFlipFanfare();
        triggerHaptic([35, 20, 45]);
        this.addFloatingText(this.player.x, this.player.y - 46, 'STUNT FLIP! +1500', '#fde047');
      }
    }
    this.airborneTutorialCooldown = Math.max(0, this.airborneTutorialCooldown - dt);
    this.empTutorialCooldown = Math.max(0, this.empTutorialCooldown - dt);

    if (jumpArc.airborne && !this.airborneTutorialWasAir && this.airborneTutorialCooldown <= 0) {
      this.airborneTutorialCooldown = 9;
      this.addFloatingText(
        this.player.x,
        this.player.y - 46,
        'NO AR — POUSO LIMPO DÁ +NITRO',
        '#38bdf8',
        true
      );
    }
    this.airborneTutorialWasAir = jumpArc.airborne;

    const jumpFlow = stepJumpFlow(this.drivingFlowState, {
      airborne: jumpArc.airborne,
      justLanded: jumpArc.justLanded,
      completedStuntFlip: jumpArc.completedStuntFlip,
      crashed: this.player.crashTimer > 0,
      dt,
    });
    const effCarResult = this.getEffectiveCarResult();
    const carProfile = effCarResult.physics;
    const carMods = effCarResult.modifiers;

    if (jumpFlow.airtimeNosDelta > 0) {
      this.player.nos = clamp(
        this.player.nos + jumpFlow.airtimeNosDelta * carMods.nosChargeMult,
        0,
        100
      );
    }
    if (jumpFlow.cleanLandingTriggered) {
      this.player.nos = clamp(
        this.player.nos + Math.round(jumpFlow.landingNosBonus * carMods.cleanLandingNosMult),
        0,
        100
      );
      this.score += jumpFlow.landingPoints;
      this.highScore = Math.max(this.highScore, Math.floor(this.score));
      if (jumpFlow.showLandingBanner) {
        this.addFloatingText(this.player.x, this.player.y - 46, 'POUSO LIMPO! +NOS', '#34d399');
      }
    }

    if (this.nemesisEnvSlamCooldown > 0) {
      this.nemesisEnvSlamCooldown = Math.max(0, this.nemesisEnvSlamCooldown - dt);
    }
    if (this.rivalEnvSlamCooldown > 0) {
      this.rivalEnvSlamCooldown = Math.max(0, this.rivalEnvSlamCooldown - dt);
    }

    this.nemesisKoSpinTimer = 0;

    if (this.player.crashTimer > 0) {
      this.player.crashTimer -= dt;
      if (this.player.crashTimer <= 0) {
        if (
          !this.isRunValid ||
          (this.player.hp ?? 0) <= 0 ||
          this.playerDestroyedInDuel
        ) {
          this.invalidateRun();
          this.lastLossByCrash = (this.player.hp ?? 0) <= 0 || this.playerDestroyedInDuel;
          this.finishGameOver();
          return;
        }
        this.player.x = boundsAtPlayer.center;
        this.player.vx = 0;
        this.player.gear = 'LO';
        this.player.speedKmh = 60;
        this.player.steerAngle = 0;
        this.player.steerMomentumVx = 0;
        this.player.driftAngle = 0;
        this.player.wallGrindTimer = 0;
        this.player.wallDamageCooldown = 0;
        this.player.taPenaltyCooldown = 0;
        this.player.skidDir = 0;
        this.player.skidTimer = 0;
        this.player.skidRecoveryProgress = 0;
        this.player.scrapeCooldown = 0;
        this.player.shiftFlameTimer = 0;
        this.player.oilSlipTimer = 0;
        this.player.recoilVx = 0;
        this.player.recoilTimer = 0;
        this.playerVisualRot = 0;
        this.currentCurve = 0;
        this.curvePushVx = 0;
        this.cameraOffsetX = 0;
        this.caduSmoothShiftRemainingPx = 0;
        this.caduSmoothShiftVelPx = 0;
        this.caduSmoothSteerBlend = 0;
        this.caduSkidRampTimer = 0;
        this.player.nosActive = false;
        this.slipstreamState = 'INACTIVE';
        this.slipstreamCharge = 0;
        this.slipstreamCoyoteTimer = 0;
        this.slipstreamBoostTimer = 0;
        this.slipstreamActiveTarget = null;
        this.player.invulnTimer = 1.5;
        this.player.trafficDamageIframeTimer = 0;
        this.player.policeHitCooldown = 0;
        this.playerRacerContactSlowTimer = 0;
        this.playerRacerSlowCapKmh = 9999;
        this.playerRacerFrictionActive = false;
        this.playerRacerFrictionCapKmh = 9999;
        this.playerRacerRefSpeedKmh = 0;
        this.player.nitroChainCount = 0;
        this.player.repairAuraTimer = 0;
        this.player.superRepairGlowTimer = 0;
        this.player.z = 0;
        this.player.vz = 0;
        this.player.airborneRollAngle = 0;
        this.player.stuntFlipActive = false;
        this.player.tirePunctureTimer = 0;
        this.player.empTimer = 0;
        this.input.nosJustPressed = false;
        this.input.shiftJustPressed = false;
        this.traffic = this.traffic.filter((c) => Math.abs(c.y - this.player.y) > 90);
        this.hazards = this.hazards.filter((h) => Math.abs(h.y - this.player.y) > 65);
      }
      const crashRelax = 1 - Math.exp(-5 * dt);
      this.currentCurve += (0 - this.currentCurve) * crashRelax;
      this.cameraOffsetX += (0 - this.cameraOffsetX) * crashRelax;
      this.updateParticles(dt);
      stepArcadeExplosions(this.arcadeExplosions, dt, 0);
      this.audio.updateEngine(0, 0, true, false, nowMs);
      this.emitSnapshot(false, nowMs);
      return;
    }

    if (!this.isRunValid || (this.player.hp ?? PLAYER_MAX_HP) <= 0) {
      this.invalidateRun();
      if ((this.player.hp ?? PLAYER_MAX_HP) <= 0) {
        this.playerDestroyedInDuel = true;
        this.lastLossByCrash = true;
      }
      this.finishGameOver();
      return;
    }

    if (this.player.invulnTimer > 0) {
      this.player.invulnTimer = Math.max(0, this.player.invulnTimer - dt);
    }
    if ((this.player.repairAuraTimer ?? 0) > 0) {
      this.player.repairAuraTimer = Math.max(0, (this.player.repairAuraTimer ?? 0) - dt);
    }
    if ((this.player.superRepairGlowTimer ?? 0) > 0) {
      this.player.superRepairGlowTimer = Math.max(0, (this.player.superRepairGlowTimer ?? 0) - dt);
    }
    if ((this.player.trafficDamageIframeTimer ?? 0) > 0) {
      this.player.trafficDamageIframeTimer = Math.max(
        0,
        (this.player.trafficDamageIframeTimer ?? 0) - dt
      );
    }
    if ((this.player.policeHitCooldown ?? 0) > 0) {
      this.player.policeHitCooldown = Math.max(0, (this.player.policeHitCooldown ?? 0) - dt);
    }
    if (this.player.scrapeCooldown > 0) {
      this.player.scrapeCooldown = Math.max(0, this.player.scrapeCooldown - dt);
    }
    if ((this.player.wallDamageCooldown ?? 0) > 0) {
      this.player.wallDamageCooldown = Math.max(0, (this.player.wallDamageCooldown ?? 0) - dt);
    }
    if ((this.player.taPenaltyCooldown ?? 0) > 0) {
      this.player.taPenaltyCooldown = Math.max(0, (this.player.taPenaltyCooldown ?? 0) - dt);
    }
    if ((this.player.shiftFlameTimer ?? 0) > 0) {
      this.player.shiftFlameTimer = Math.max(0, (this.player.shiftFlameTimer ?? 0) - dt);
    }
    if (this.trafficCrashBustRecoveryTimer > 0) {
      this.trafficCrashBustRecoveryTimer = Math.max(0, this.trafficCrashBustRecoveryTimer - dt);
    }
    if (this.playerRacerContactSlowTimer > 0) {
      this.playerRacerContactSlowTimer = Math.max(0, this.playerRacerContactSlowTimer - dt);
      if (this.playerRacerContactSlowTimer <= 0) {
        this.playerRacerSlowCapKmh = 9999;
      }
    }
    if (this.nemesisContactSlowTimer > 0) {
      this.nemesisContactSlowTimer = Math.max(0, this.nemesisContactSlowTimer - dt);
    }
    if (this.rivalBossContactSlowTimer > 0) {
      this.rivalBossContactSlowTimer = Math.max(0, this.rivalBossContactSlowTimer - dt);
    }
    this.stepStreetRacerContactSlows(dt);
    const playerInRacerFriction = this.playerRacerFrictionActive;
    this.playerRacerFrictionActive = false;
    if (!playerInRacerFriction) {
      this.playerRacerFrictionCapKmh = 9999;
    }
    if (this.playerRacerContactSlowTimer <= 0 && !playerInRacerFriction) {
      this.playerRacerRefSpeedKmh = 0;
    }
    this.nemesisFrictionPrev = this.nemesisFrictionActive;
    this.nemesisFrictionActive = false;
    this.rivalBossFrictionPrev = this.rivalBossFrictionActive;
    this.rivalBossFrictionActive = false;
    this.streetRacerFrictionPrevCount = this.streetRacerFrictionCount;
    for (let sfi = 0; sfi < this.streetRacerFrictionCount; sfi++) {
      this.streetRacerFrictionPrevIds[sfi] = this.streetRacerFrictionIds[sfi];
    }
    this.streetRacerFrictionCount = 0;

    // 1. Nitro (NOS) State (blocked during 3.5s 5★ EMP electrical failure)
    const empDisabled = (this.player.empTimer ?? 0) > 0;
    const nosRes = empDisabled
      ? { nos: this.player.nos, nosActive: false, justActivated: false }
      : stepNosState(
          this.player.nos,
          this.player.nosActive,
          this.input.nosJustPressed,
          this.input.brake,
          dt,
          this.settings.carId,
          carProfile
        );
    this.input.nosJustPressed = false;
    this.player.nos = nosRes.nos;
    this.player.nosActive = nosRes.nosActive;
    if (!this.player.nosActive) {
      this.player.nitroChainCount = 0;
    }

    if (empDisabled && Math.random() < 0.45) {
      this.spawnParticle(
        this.player.x + (Math.random() - 0.5) * 20,
        this.player.y + (Math.random() - 0.5) * 26,
        (Math.random() - 0.5) * 65,
        (Math.random() - 0.5) * 65,
        0.18,
        2,
        Math.random() < 0.5 ? '#38bdf8' : '#e0f2fe',
        'spark'
      );
    }

    if (nosRes.justActivated) {
      this.audio.playNitroBoost();
      this.shakeTrauma = Math.max(this.shakeTrauma, 0.35);
      triggerCameraNitroPulse();
      triggerCameraExitPulse();
      triggerHaptic(24);
      this.addFloatingText(this.player.x, this.player.y - 45, 'NITRO NOS!', '#38bdf8');
    }

    if (this.player.nosActive) {
      // Spawn twin exhaust sparks tinted by car's signature NOS trail style
      const trailStyle = carProfile.nosTrailStyle ?? 'default';
      const nosPrimary =
        trailStyle === 'electric_cyan'
          ? '#22d3ee'
          : trailStyle === 'plasma_magenta'
            ? '#ec4899'
            : trailStyle === 'lava_gold'
              ? '#f59e0b'
              : '#38bdf8';
      const nosSecondary =
        trailStyle === 'electric_cyan'
          ? '#ecfeff'
          : trailStyle === 'plasma_magenta'
            ? '#a855f7'
            : trailStyle === 'lava_gold'
              ? '#fef08a'
              : '#e0f2fe';
      for (const offset of [-6, 6]) {
        if (Math.random() < 0.85) {
          this.spawnParticle(
            this.player.x + offset,
            this.player.y + 19,
            (Math.random() - 0.5) * 18,
            150 + Math.random() * 90,
            0.22,
            3,
            Math.random() < 0.5 ? nosPrimary : nosSecondary,
            'nos'
          );
        }
      }
    }

    // Progressive visual HP degradation (steam 59-35%, dense black smoke 34-15%, flames <15%)
    this.emitHpDegradationParticles(
      this.player.x,
      this.player.y,
      this.player.hp ?? PLAYER_MAX_HP,
      this.player.maxHp ?? PLAYER_MAX_HP
    );

    // 2. Solo Time Trial Speed & 2-Gear Transmission (slipstream disabled in solo mode)
    const slipRes = { speedBonusKmh: 0, boostAccelDeltaKmh: 0 };
    const isRioTrack = isRioCircuitTrack(trackId);
    const rawBaseNormalMaxSpeed = GEAR_HI_MAX_KMH + (carProfile.topSpeedDeltaKmh ?? 0);
    const profileSpeedCapMult = isRioTrack ? 1 : clamp(this.activeTrackProfile.speedCap, 0.96, 1.02);
    const rioTopSpeedDeltaKmh = isRioTrack ? Math.max(0, 350 - rawBaseNormalMaxSpeed) : 0;
    const baseNormalMaxSpeed =
      Math.round(rawBaseNormalMaxSpeed * profileSpeedCapMult) + rioTopSpeedDeltaKmh;
    const profileSpeedCapDeltaKmh = baseNormalMaxSpeed - rawBaseNormalMaxSpeed;
    const rawSlopeHere = getRoadSlopeAtDistance(this.distanceMeters, trackId);
    const slopeEase = 1 - Math.exp(-Math.max(0, dt) / 0.22);
    this.currentRoadSlope += (rawSlopeHere - this.currentRoadSlope) * slopeEase;
    const roadSlopeGrade = clamp(this.currentRoadSlope / SLOPE_MAX_GRADE, -1, 1);

    if (this.crestUnloadTimer > 0) {
      this.crestUnloadTimer = Math.max(0, this.crestUnloadTimer - dt);
    }
    if (this.crestUnloadCooldown > 0) {
      this.crestUnloadCooldown = Math.max(0, this.crestUnloadCooldown - dt);
    }
    const rawSlopeAheadCrest = getRoadSlopeAtDistance(this.distanceMeters + 45, trackId);
    const crossedCrestPeak =
      this.prevRawRoadSlope > SLOPE_MAX_GRADE * 0.14 &&
      rawSlopeHere <= SLOPE_MAX_GRADE * 0.14 &&
      rawSlopeAheadCrest < -SLOPE_MAX_GRADE * 0.22;
    if (
      crossedCrestPeak &&
      this.crestUnloadCooldown <= 0 &&
      this.player.speedKmh >= baseNormalMaxSpeed * 0.82 &&
      this.player.crashTimer <= 0 &&
      this.player.skidDir === 0
    ) {
      this.crestUnloadTimer = CREST_UNLOAD_DURATION;
      this.crestUnloadCooldown = 1.4;
      triggerCameraCrestPulse(CREST_UNLOAD_DURATION);
    }
    this.prevRawRoadSlope = rawSlopeHere;

    const slipstreamBonusKmh =
      !empDisabled && (this.player.tirePunctureTimer ?? 0) <= 0 ? slipRes.speedBonusKmh : 0;
    this.speedStepOptsScratch.isRaining = stage.hasRain;
    this.speedStepOptsScratch.carId = this.settings.carId;
    this.speedStepOptsScratch.overdriveSpeedBonusKmh =
      profileSpeedCapDeltaKmh + slipstreamBonusKmh;
    this.speedStepOptsScratch.carProfile = carProfile;
    this.speedStepOptsScratch.roadSlopeGrade = roadSlopeGrade;
    const prevSpeedKmh = this.player.speedKmh;
    const speedRes = stepSpeedAndGear(this.player, this.input, dt, this.speedStepOptsScratch);
    this.input.shiftJustPressed = false;
    const normalMaxSpeed = baseNormalMaxSpeed;
    let nextSpeedKmh = speedRes.speedKmh;
    if (
      slipRes.boostAccelDeltaKmh > 0 &&
      !this.input.brake &&
      !empDisabled &&
      (this.player.tirePunctureTimer ?? 0) <= 0 &&
      (this.input.accelerate || this.input.autoGas)
    ) {
      nextSpeedKmh = Math.min(
        normalMaxSpeed + slipstreamBonusKmh,
        nextSpeedKmh + slipRes.boostAccelDeltaKmh
      );
    }
    if ((this.player.empTimer ?? 0) > 0) {
      // Fair 5★ EMP failure preserves at least 65% of normal top speed
      const empCap = normalMaxSpeed * 0.65;
      if (nextSpeedKmh > empCap) {
        nextSpeedKmh = Math.max(empCap, nextSpeedKmh - 210 * dt);
      }
    }
    if ((this.player.tirePunctureTimer ?? 0) > 0) {
      const punctureCap = normalMaxSpeed * SPIKE_STRIP_SPEED_CAP_MULT;
      if (nextSpeedKmh > punctureCap) {
        nextSpeedKmh = Math.max(punctureCap, nextSpeedKmh - 140 * dt);
      }
    }
    if (
      this.launchSequence.phase === 'go_ramp' &&
      !this.input.brake &&
      this.player.crashTimer <= 0
    ) {
      const cruiseTargetKmh = clamp(Math.round(normalMaxSpeed * 0.54), 145, 175);
      const launchSpeedTarget = cruiseTargetKmh * this.launchRampEase;
      if (nextSpeedKmh < launchSpeedTarget) {
        nextSpeedKmh = launchSpeedTarget;
      }
    }
    if (this.playerRacerContactSlowTimer > 0 || playerInRacerFriction) {
      if (this.player.nosActive) {
        const nosTopKmh =
          GEAR_HI_NOS_MAX_KMH +
          (carProfile.topSpeedDeltaKmh ?? 0) +
          (carProfile.nosSpeedBonusKmh ?? 0) +
          (stage.overdriveSpeedBonusKmh ?? 0) +
          profileSpeedCapDeltaKmh +
          slipstreamBonusKmh;
        this.playerRacerRefSpeedKmh = Math.max(
          this.playerRacerRefSpeedKmh,
          Math.min(nosTopKmh, Math.max(normalMaxSpeed + slipstreamBonusKmh, nextSpeedKmh))
        );
      }
      const activeRefKmh = Math.max(this.playerRacerRefSpeedKmh, nextSpeedKmh);
      let racerCapKmh = activeRefKmh;
      if (this.playerRacerContactSlowTimer > 0) {
        racerCapKmh = Math.min(racerCapKmh, activeRefKmh * 0.92);
      }
      if (playerInRacerFriction) {
        racerCapKmh = Math.min(racerCapKmh, activeRefKmh * 0.9);
      }
      nextSpeedKmh = Math.min(nextSpeedKmh, Math.max(45, racerCapKmh));
    }
    this.player.speedKmh = nextSpeedKmh;
    this.player.gear = speedRes.gear;
    this.player.rpm =
      this.launchSequence.phase === 'go_ramp'
        ? Math.max(speedRes.rpm, clamp(nextSpeedKmh / 190, 0.16, 0.92))
        : speedRes.rpm;
    this.player.isBraking = this.input.brake && this.player.speedKmh > 1;
    this.player.isDecelerating = speedRes.isDecelerating && this.player.speedKmh > 1;
    if (
      this.player.isBraking &&
      (prevSpeedKmh - this.player.speedKmh) / Math.max(1e-4, dt) > 25
    ) {
      triggerCameraBrakePulse();
    }

    if (speedRes.shiftedTo) {
      this.audio.playShift(speedRes.shiftedTo, this.player.rpm);
      triggerHaptic(12);
      if (speedRes.shiftedTo === 'LO') {
        this.downshiftBrakeTimer = 0.35;
      } else if (speedRes.shiftedTo === 'HI') {
        this.player.shiftFlameTimer = 0.35;
        for (const offset of [-6, 6]) {
          for (let f = 0; f < 3; f++) {
            this.spawnParticle(
              this.player.x + offset,
              this.player.y + 18,
              (Math.random() - 0.5) * 16,
              135 + Math.random() * 65,
              0.24,
              3,
              f % 2 === 0 ? '#f97316' : '#38bdf8',
              'flame'
            );
          }
        }
      }
    }

    if (this.lowTorqueAlertCooldown > 0) {
      this.lowTorqueAlertCooldown = Math.max(0, this.lowTorqueAlertCooldown - dt);
    }

    // 3. Steering, Simcade Centrifugal Force, Lateral Grip Limit & Braking Weight Transfer
    const hasBridgeNow = Boolean(stage.bridgeRange);
    const bridgeStartNow = stage.bridgeRange ? stage.bridgeRange[0] : -1;
    const bridgeEndNow = stage.bridgeRange ? stage.bridgeRange[1] : -1;
    const curveEnvNow = isRioTrack
      ? 1
      : computeCurveEnvelopeForProgress(
          progressBefore,
          hasBridgeNow,
          bridgeStartNow,
          bridgeEndNow
        );
    const hereCurvature =
      getTrackCurvatureAtDistance(trackId, this.distanceMeters, this.settings.mirrorMode) *
      curveEnvNow;
    const aheadCurvature =
      getTrackCurvatureAtDistance(trackId, this.distanceMeters + 18, this.settings.mirrorMode) *
      curveEnvNow;
    const targetCurve = clamp(hereCurvature * 0.72 + aheadCurvature * 0.28, -2.85, 2.85);
    const curveEase = 1 - Math.exp(-Math.max(0, dt) / CURVE_FILTER_TAU);
    this.currentCurve += (targetCurve - this.currentCurve) * curveEase;
    const roadSlope = this.currentCurve;

    // Deslocamento lateral suave da câmera proporcional à velocidade + retorno orgânico em retas
    this.cameraOffsetX += clamp(this.currentCurve, -1.6, 1.6) * this.player.speedKmh * 0.48 * dt;
    const straightness = clamp(1 - Math.abs(this.currentCurve) * 1.4, 0.22, 1);
    const cameraReturnRate = 2.4 + 2.8 * straightness;
    this.cameraOffsetX *= Math.exp(-cameraReturnRate * dt);
    this.cameraOffsetX = clamp(this.cameraOffsetX, -22, 22);

    const curveRatio = clamp(this.currentCurve, -1, 1);

    const curbAllowancePx = isRioTrack ? 0 : ZEBRA_CURB_WIDTH_PX;
    const preLeftEdge = getRoadLeftEdge(boundsAtPlayer, PLAYER_WIDTH);
    const preRightEdge =
      getRoadRightEdge(boundsAtPlayer, PLAYER_WIDTH) +
      getPitStopRightBayAllowancePx(this.pitStopState, this.distanceMeters);
    const preWallLeftEdge = preLeftEdge - curbAllowancePx;
    const preWallRightEdge = preRightEdge + curbAllowancePx;

    const skidRes = stepSkidAndSteer(
      this.player,
      this.input,
      dt,
      this.settings.carId,
      this.steerSensitivity,
      carProfile
    );
    this.player.skidDir = skidRes.skidDir;
    this.player.skidTimer = skidRes.skidTimer;
    this.player.skidRecoveryProgress = skidRes.skidRecoveryProgress;

    const currentDriveMode: 'DRIVE' | 'SPORT' = this.player.gear === 'HI' ? 'SPORT' : 'DRIVE';

    // Simcade quadratic centrifugal force: (speedKmh / maxSpeed)^2 * currentCurvature
    const baseCurveDifficultyScale =
      this.settings.standardDifficulty === 'easy'
        ? 0.88
        : this.settings.standardDifficulty === 'hard'
          ? 1.18
          : 1.04;
    const curveDifficultyScale = isRioTrack
      ? baseCurveDifficultyScale * (getRioRoadWidthMeters(this.distanceMeters) < 12.5 ? 1.24 : 1.08)
      : baseCurveDifficultyScale;
    const rawCentrifugalTarget =
      this.player.skidDir === 0 && !carProfile.zeroCurveSpeedLoss
        ? computeActiveCurveCentrifugalForce(
            this.player.speedKmh,
            roadSlope,
            curveRatio,
            this.settings.carId,
            curveDifficultyScale,
            carMods.effectiveGripStat,
            carProfile,
            this.tcsEnabled,
            currentDriveMode,
            normalMaxSpeed,
            this.currentCurve
          )
        : 0;

    const maxSteerLatSpeed = getMaxSteerLateralSpeedAtSpeed(
      this.player.speedKmh,
      normalMaxSpeed,
      this.settings.carId,
      this.steerSensitivity,
      carProfile
    );
    const curvePushCap = maxSteerLatSpeed * CENTRIFUGAL_STEER_MARGIN;
    let targetCurvePushVx = clamp(rawCentrifugalTarget, -curvePushCap, curvePushCap);
    if (isPlayerWallRecoveryActive()) {
      targetCurvePushVx *= 0.5;
    }

    if (this.player.skidDir !== 0) {
      this.curvePushVx = 0;
    } else {
      const safePushDt = Math.max(0, dt);
      const expAlpha = 1 - Math.exp(-safePushDt / CENTRIFUGAL_TAU);
      const desiredDelta = (targetCurvePushVx - this.curvePushVx) * expAlpha;
      const maxDelta = CENTRIFUGAL_MAX_JERK * safePushDt;
      this.curvePushVx += clamp(desiredDelta, -maxDelta, maxDelta);
      if (targetCurvePushVx === 0 && Math.abs(this.curvePushVx) < 0.05) {
        this.curvePushVx = 0;
      }
    }

    const touchingLeftWall = this.player.x <= preWallLeftEdge + 1.5;
    const touchingRightWall = this.player.x >= preWallRightEdge - 1.5;
    if ((touchingLeftWall && this.curvePushVx < 0) || (touchingRightWall && this.curvePushVx > 0)) {
      this.curvePushVx = 0;
    }
    const centrifugalPush = this.curvePushVx;

    this.weightDriftOptsScratch.tcsEnabled = this.tcsEnabled;
    this.weightDriftOptsScratch.driveMode = currentDriveMode;
    this.weightDriftOptsScratch.centrifugalForce = centrifugalPush;
    this.weightDriftOptsScratch.maxSpeedKmh = normalMaxSpeed;
    this.weightDriftOptsScratch.isRaining = stage.hasRain;
    this.weightDriftOptsScratch.currentCurvature = this.currentCurve;
    this.weightDriftOptsScratch.crestUnloadActive = this.crestUnloadTimer > 0;
    const driftRes = stepPlayerWeightAndDrift(
      this.player,
      this.input,
      skidRes.lateralVelocity,
      roadSlope,
      dt,
      this.settings.carId,
      carProfile,
      carMods.effectiveGripStat,
      this.weightDriftOptsScratch
    );
    this.player.steerMomentumVx = driftRes.steerMomentumVx;
    this.player.driftAngle = driftRes.driftAngle;
    if ((driftRes.driftNosGain ?? 0) > 0 && !empDisabled && !this.player.nosActive) {
      this.player.nos = clamp(
        this.player.nos + (driftRes.driftNosGain ?? 0) * carMods.nosChargeMult,
        0,
        100
      );
    }
    if (driftRes.driftSpeedLossKmh > 0 && !this.player.nosActive) {
      this.player.speedKmh = Math.max(70, this.player.speedKmh - driftRes.driftSpeedLossKmh);
    } else if ((driftRes.counterSteerSpeedRecoveryKmh ?? 0) > 0) {
      this.player.speedKmh = Math.min(
        normalMaxSpeed,
        this.player.speedKmh + (driftRes.counterSteerSpeedRecoveryKmh ?? 0)
      );
    }

    // 3b. "Boa Saída" (Apex Exit): rewards braked entry + clean inner-half line on medium/tight curves
    const apexCenterHere = this.getRoadCenterXAtY(this.player.y);
    const apexCenterAhead = this.getRoadCenterXAtY(this.player.y - APEX_CURVE_LOOKAHEAD_PX);
    const apexAheadCurvature = (apexCenterAhead - apexCenterHere) / APEX_CURVE_LOOKAHEAD_PX;
    const apexRes = stepApexExit(
      this.apexExitState,
      apexAheadCurvature,
      playerRoadOffset,
      this.player.speedKmh,
      driftRes.slipRatio,
      dt
    );
    if (apexRes.paidOut) {
      triggerCameraExitPulse();
      if (apexRes.nitroGain > 0 && !empDisabled) {
        this.player.nos = clamp(this.player.nos + apexRes.nitroGain, 0, 100);
      }
      if (apexRes.bonusPoints > 0) {
        this.score += apexRes.bonusPoints;
        this.highScore = Math.max(this.highScore, Math.floor(this.score));
      }
      if (apexRes.bannerTier !== 'none') {
        let apexBannerQueued = false;
        for (let wi = 0; wi < this.warningQueue.active.length; wi++) {
          const wt = this.warningQueue.active[wi].text;
          if (wt === 'BOA SAÍDA' || wt === 'SAÍDA PERFEITA') {
            apexBannerQueued = true;
            break;
          }
        }
        if (!apexBannerQueued) {
          for (let wi = 0; wi < this.warningQueue.pending.length; wi++) {
            const wt = this.warningQueue.pending[wi].text;
            if (wt === 'BOA SAÍDA' || wt === 'SAÍDA PERFEITA') {
              apexBannerQueued = true;
              break;
            }
          }
        }
        if (!apexBannerQueued) {
          const isPerfect = apexRes.bannerTier === 'perfect';
          this.addFloatingText(
            this.player.x,
            this.player.y - 36,
            isPerfect ? 'SAÍDA PERFEITA' : 'BOA SAÍDA',
            isPerfect ? '#fde047' : '#34d399'
          );
        }
      }
    }
    if (
      apexRes.activeBoostFrac > 0 &&
      !this.input.brake &&
      this.player.crashTimer <= 0 &&
      (this.input.accelerate || this.input.autoGas || this.player.nosActive)
    ) {
      const apexNosCeiling =
        GEAR_HI_NOS_MAX_KMH +
        (carProfile.topSpeedDeltaKmh ?? 0) +
        (carProfile.nosSpeedBonusKmh ?? 0) +
        (stage.overdriveSpeedBonusKmh ?? 0) +
        profileSpeedCapDeltaKmh;
      if (this.player.speedKmh < apexNosCeiling) {
        this.player.speedKmh = Math.min(
          apexNosCeiling,
          this.player.speedKmh + normalMaxSpeed * apexRes.activeBoostFrac * dt
        );
      }
    }

    const punctured = (this.player.tirePunctureTimer ?? 0) > 0;
    let caduSkidRampFactor = 1;
    if (this.caduSkidRampTimer > 0) {
      this.caduSkidRampTimer = Math.max(0, this.caduSkidRampTimer - dt);
      const rawT = clamp(1 - this.caduSkidRampTimer / 0.52, 0, 1);
      // Curva quíntica (smootherstep) natural ao iniciar o contraesterço do Cadu — zero corte seco
      const smoother = rawT * rawT * rawT * (rawT * (rawT * 6 - 15) + 10);
      caduSkidRampFactor = 0.06 + 0.94 * smoother;
    }
    const baseLateralVel =
      this.player.skidDir !== 0 && caduSkidRampFactor < 0.999
        ? driftRes.lateralVelocity * caduSkidRampFactor
        : driftRes.lateralVelocity;
    const effectiveLateralVel = punctured
      ? baseLateralVel * SPIKE_STRIP_GRIP_MULT + Math.sin(this.animTime * 22) * 32
      : baseLateralVel;
    if (punctured && Math.random() < 0.6) {
      this.spawnParticle(
        this.player.x + (Math.random() - 0.5) * 14,
        this.player.y + 14,
        (Math.random() - 0.5) * 36,
        90 + Math.random() * 45,
        0.26,
        3,
        Math.random() < 0.65 ? '#94a3b8' : '#fde047',
        Math.random() < 0.65 ? 'smoke' : 'spark'
      );
    }

    let rainBrakeWobble = 0;
    if (
      stage.hasRain &&
      !carProfile.rainGripBonus &&
      this.input.brake &&
      this.player.speedKmh > 140 &&
      this.player.skidDir === 0
    ) {
      rainBrakeWobble = Math.sin(this.animTime * 20) * 16;
    }

    // RWD tail slip on curves (scaled by TCS)
    let curveSlip = 0;
    if (carProfile.curveDriftFactor > 0 && this.player.skidDir === 0 && this.player.speedKmh > 160) {
      const tcsSlipMult = this.tcsEnabled ? 0.65 : 1.15;
      curveSlip = -curveRatio * carProfile.curveDriftFactor * tcsSlipMult;
    }

    this.player.oilSlipTimer = 0;
    const oilRes = { vx: this.player.vx, oilSlipTimer: 0, lateralStepPx: 0 };

    const recoilRes = stepPlayerRecoil(this.player, dt);
    this.player.recoilVx = recoilRes.recoilVx;
    this.player.recoilTimer = recoilRes.recoilTimer;

    // Transição lateral suave/interpolada (curva orgânica) do evento do Cadu — nunca corte seco entre faixas
    let caduCurveStepPx = 0;
    if (
      Math.abs(this.caduSmoothShiftRemainingPx) > 0.2 ||
      Math.abs(this.caduSmoothShiftVelPx) > 1.0
    ) {
      const desiredVel = clamp(this.caduSmoothShiftRemainingPx * 4.4, -135, 135);
      this.caduSmoothShiftVelPx +=
        (desiredVel - this.caduSmoothShiftVelPx) * Math.min(1, dt * 8.5);
      caduCurveStepPx = this.caduSmoothShiftVelPx * dt;
      if (
        Math.sign(caduCurveStepPx) === Math.sign(this.caduSmoothShiftRemainingPx) &&
        Math.abs(caduCurveStepPx) >= Math.abs(this.caduSmoothShiftRemainingPx)
      ) {
        caduCurveStepPx = this.caduSmoothShiftRemainingPx;
        this.caduSmoothShiftRemainingPx = 0;
        this.caduSmoothShiftVelPx *= 0.25;
      } else {
        this.caduSmoothShiftRemainingPx -= caduCurveStepPx;
      }
      this.caduSmoothSteerBlend = clamp(this.caduSmoothShiftVelPx / 120, -0.72, 0.72);
    } else {
      this.caduSmoothShiftRemainingPx = 0;
      this.caduSmoothShiftVelPx = 0;
      this.caduSmoothSteerBlend *= Math.exp(-8.5 * dt);
    }

    let rushLateralMult = 1.0;
    let rushIsGrounded = true;
    if (isRioTrack && this.player.crashTimer <= 0) {
      const rushSteerAxis = resolveSteerAxis(this.input);
      const rushThrottle =
        this.player.nosActive || this.input.accelerate || this.input.autoGas ? 1 : 0;
      const rushBrake = this.input.brake ? 1 : 0;
      const rushYawRad =
        (this.player.driftAngle ?? 0) * 0.65 + (this.player.steerAngle ?? 0) * 0.22;
      const rushOut = this.rushPhysics.step({
        dt,
        distanceMeters: this.distanceMeters,
        roadOffsetX: playerRoadOffset,
        speedKmh: this.player.speedKmh,
        maxSpeedKmh: normalMaxSpeed,
        steerAxis: rushSteerAxis,
        throttle: rushThrottle,
        brake: rushBrake,
        nosActive: this.player.nosActive,
        curvature: this.currentCurve,
        yawAngleRad: rushYawRad,
        getRoadHeight: getRioRoadHeight,
        getRoadSlope: getRioSlopeGrade,
      });
      this.rushLastOutput = rushOut;
      this.currentRoadSlope = getRioSlopeGrade(this.distanceMeters);
      rushLateralMult = rushOut.lateralControlMult;
      rushIsGrounded = rushOut.isGrounded;

      // Progressive power-slide feel: blend driftSlip without killing cornering momentum
      if (rushOut.isGrounded) {
        this.player.driftAngle = clamp(
          (this.player.driftAngle ?? 0) * 0.54 + rushOut.driftSlip * 0.48,
          -0.86,
          0.86
        );
        if (rushOut.driftSpeedRetention < 0.999 && !this.player.nosActive) {
          this.player.speedKmh = Math.max(
            85,
            this.player.speedKmh * (1 - (1 - rushOut.driftSpeedRetention) * dt * 2.2)
          );
        }
      }

      // Landing micro-shake proportional to |vy| + misaligned rear kick requiring counter-steer
      if (rushOut.justLanded) {
        this.shakeTrauma = Math.max(
          this.shakeTrauma,
          clamp(rushOut.landingShake * 0.58, 0.1, 0.54)
        );
        this.shakeDirX = 0;
        this.shakeDirY = 1;
        if (rushOut.landingImpactSpeed > 4.8) {
          this.audio.playCarImpact(false);
          triggerHaptic(rushOut.landingImpactSpeed > 10 ? [22, 12, 18] : 12);
        }
        if (Math.abs(rushOut.landingRearKickVx) > 2) {
          this.player.recoilVx = clamp(
            (this.player.recoilVx ?? 0) + rushOut.landingRearKickVx,
            -185,
            185
          );
          this.player.recoilTimer = Math.max(this.player.recoilTimer ?? 0, 0.24);
          this.player.steerMomentumVx = clamp(
            (this.player.steerMomentumVx ?? 0) + rushOut.landingRearKickVx * 0.55,
            -160,
            160
          );
          this.player.driftAngle = clamp(
            (this.player.driftAngle ?? 0) + rushOut.landingRearKickSlip * 0.45,
            -0.88,
            0.88
          );
        }
        if (rushOut.landingImpactSpeed > 4.2) {
          const burstCount = rushOut.landingImpactSpeed > 9.5 ? 10 : 6;
          for (let li = 0; li < burstCount; li++) {
            this.spawnParticle(
              this.player.x + (Math.random() - 0.5) * 20,
              this.player.y + 14,
              (Math.random() - 0.5) * 78,
              55 + Math.random() * 65,
              0.24,
              li % 3 === 0 ? 3 : 2,
              li % 3 === 0 ? '#fde047' : '#cbd5e1',
              li % 3 === 0 ? 'spark' : 'smoke'
            );
          }
        }
      }
    } else {
      this.rushLastOutput = null;
    }

    const appliedLateralVel = effectiveLateralVel * rushLateralMult;
    const appliedCentrifugalPush = rushIsGrounded
      ? centrifugalPush
      : centrifugalPush * rushLateralMult;
    const appliedCurveSlip = rushIsGrounded ? curveSlip : 0;

    const framePlayerLateralVx =
      appliedLateralVel +
      rainBrakeWobble +
      appliedCurveSlip +
      appliedCentrifugalPush +
      (oilRes.lateralStepPx + recoilRes.lateralStepPx + caduCurveStepPx) / Math.max(1e-4, dt);
    playerRoadOffset +=
      (appliedLateralVel + rainBrakeWobble + appliedCurveSlip + appliedCentrifugalPush) * dt +
      oilRes.lateralStepPx +
      recoilRes.lateralStepPx +
      caduCurveStepPx;
    this.player.x = this.getRoadCenterXAtY(this.player.y) + playerRoadOffset;

    if (skidRes.recovered) {
      this.score += 150;
      this.audio.playRecoveryChime();
      this.addFloatingText(this.player.x, this.player.y - 45, 'RECUPERADO! +150', '#4ade80');
    }

    const rawSteerInput = resolveSteerAxis(this.input);
    const caduVisualScale =
      this.caduSkidRampTimer > 0 ? 0.25 + 0.75 * caduSkidRampFactor : 1;
    const steerTarget =
      this.player.skidDir !== 0
        ? this.player.skidDir * 0.92 * caduVisualScale
        : clamp(
            rawSteerInput * 0.82 +
              (this.player.driftAngle ?? 0) * 0.45 +
              this.caduSmoothSteerBlend * 0.52,
            -1.15,
            1.15
          );
    const smoothCaduSteerActive =
      this.caduSkidRampTimer > 0 || Math.abs(this.caduSmoothSteerBlend) > 0.03;
    // Progressive steering entry & return curve (eliminates dry frame-1 digital snap)
    const isReversingSteer =
      rawSteerInput !== 0 &&
      Math.abs(this.player.steerAngle) > 0.08 &&
      Math.sign(rawSteerInput) !== Math.sign(this.player.steerAngle);
    const steerTau = smoothCaduSteerActive
      ? 0.14
      : rawSteerInput === 0
        ? 0.135
        : isReversingSteer
          ? 0.075
          : 0.095;
    const steerAlpha = 1 - Math.exp(-Math.max(0, dt) / steerTau);
    this.player.steerAngle += (steerTarget - this.player.steerAngle) * steerAlpha;
    if (rawSteerInput === 0 && Math.abs(steerTarget) < 0.01 && Math.abs(this.player.steerAngle) < 0.005) {
      this.player.steerAngle = 0;
    }

    if (
      this.player.skidDir !== 0 ||
      (this.player.oilSlipTimer ?? 0) > 0 ||
      driftRes.emitTireMarks
    ) {
      const relOff = playerRoadOffset;
      const isHeavySkid = this.player.skidDir !== 0 || (this.player.oilSlipTimer ?? 0) > 0;
      const markAlpha = isHeavySkid ? 0.72 : 0.46;
      this.skidMarks.push({ roadOffsetX: relOff - 7, y: this.player.y + 14, alpha: markAlpha });
      this.skidMarks.push({ roadOffsetX: relOff + 7, y: this.player.y + 14, alpha: markAlpha });
      if (isHeavySkid ? Math.random() < 0.75 : driftRes.emitDriftSmoke && Math.random() < 0.45) {
        const slipSign =
          this.player.skidDir !== 0
            ? this.player.skidDir
            : Math.sign(this.player.driftAngle || rawSteerInput || 1);
        this.spawnParticle(
          this.player.x + (Math.random() - 0.5) * 16,
          this.player.y + 15,
          -slipSign * 22 + (Math.random() - 0.5) * 18,
          85 + Math.random() * 45,
          isHeavySkid ? 0.35 : 0.24,
          isHeavySkid ? 4 : 3,
          '#cbd5e1',
          'smoke'
        );
      }
    }

    // 4. Road Progress & Scrolling
    const metersPerSec = isRioTrack
      ? this.player.speedKmh / 3.6
      : (this.player.speedKmh / 3.6) * DISTANCE_METERS_PER_KMH_FACTOR;
    const stepMeters = metersPerSec * dt;
    this.distanceMeters += stepMeters;
    this.totalDistanceMeters += stepMeters;
    if (isRioTrack) {
      const completedLaps = Math.floor(this.distanceMeters / RIO_LAP_LENGTH_METERS);
      if (completedLaps >= this.rioCurrentLap && this.rioCurrentLap <= RIO_TOTAL_LAPS) {
        const lapTime = Math.max(1, this.stageTimeSec - this.rioLapStartTimeSec);
        this.rioLastLapTimeSec = lapTime;
        const isNewBest = this.rioBestLapTimeSec === null || lapTime < this.rioBestLapTimeSec;
        if (isNewBest) {
          this.rioBestLapTimeSec = lapTime;
        }
        this.rioLapStartTimeSec = this.stageTimeSec;
        if (completedLaps < RIO_TOTAL_LAPS) {
          this.rioCurrentLap = completedLaps + 1;
          this.audio.playCheckpointChime();
          triggerHaptic(18);
          const lapLabel =
            this.rioCurrentLap === RIO_TOTAL_LAPS
              ? `ÚLTIMA VOLTA! (${this.rioCurrentLap}/${RIO_TOTAL_LAPS})`
              : isNewBest
                ? `VOLTA ${this.rioCurrentLap}/${RIO_TOTAL_LAPS} · MELHOR VOLTA!`
                : `VOLTA ${this.rioCurrentLap}/${RIO_TOTAL_LAPS}`;
          emitHudBannerEvent(lapLabel, 'gain');
          this.addFloatingText(this.player.x, this.player.y - 46, lapLabel, '#fde047');
        }
      }
    }
    const progress = clamp(this.distanceMeters / this.getEffectiveStageDistance(), 0, 1);
    this.theRunState = null;

    const campaignCfg = getCampaignBalanceConfig(this.settings.mode);
    this.pendingStatsDistanceKm += stepMeters / 1000;
    this.pendingStatsMaxSpeedKmh = Math.max(
      this.pendingStatsMaxSpeedKmh,
      Math.round(this.player.speedKmh)
    );
    this.statsFlushTimer += dt;

    this.wantedLevel = 0;
    this.chaosEventThisFrame = false;
    this.evadeState = createInitialPoliceEvadeState();

    const scrollPxPerSec = this.player.speedKmh * WORLD_SCROLL_PX_PER_KMH;
    this.trackDistance += scrollPxPerSec * dt;
    this.syncRoadCurveFrameCache(
      trackId,
      this.distanceMeters,
      this.trackDistance,
      progress,
      this.getEffectiveStageDistance()
    );

    this.repairBayRepairingActive = false;
    setEcosystemRepairBayZones(0, false, 0, 0);
    setEcosystemRepairBayZones(1, false, 0, 0);

    if (this.biomePortalTransition) {
      const biomeStep = stepBiomePortalTransition(
        this.biomePortalTransition,
        dt,
        scrollPxPerSec,
        this.canvasH
      );
      this.biomePortalTransition = biomeStep.next;
      this.activePalette = biomeStep.palette;
      this.activeNightAlpha = biomeStep.nightAlpha;
      this.horizonFadeAlpha = biomeStep.crossfadeProgress;
      this.activeSkyTopOverride = biomeStep.completed ? null : biomeStep.skyTop;
    }

    if (this.crossingPortalY !== null) {
      this.crossingPortalY += scrollPxPerSec * dt;
      if (this.crossingPortalY > this.canvasH + 64) {
        this.crossingPortalY = null;
      }
    }

    this.score += this.player.speedKmh * 0.14 * (carProfile.scoreMult ?? 1) * dt;
    if (this.score > this.highScore) {
      this.highScore = Math.floor(this.score);
    }

    // 5. Fuel system permanently removed — express repair happens in right-side REPAIR // 24H bays
    this.player.fuel = 100;

    // 6. Effective Road Bounds & Guardrails (grazing scrapes with sparks & gradual slowdown; never phantom-explodes)
    const bounds = getEffectiveRoadBoundsAtWorldY(
      trackId,
      this.trackDistance,
      progress,
      this.settings.mirrorMode,
      this.effectiveSectorLevel
    );
    this.player.x = bounds.center + playerRoadOffset;
    const leftEdge = getRoadLeftEdge(bounds, PLAYER_WIDTH);
    const rightEdge = getRoadRightEdge(bounds, PLAYER_WIDTH);
    // Outer zebra curb sits outside the driving lanes: drivable with light grip scrub & rumble, zero wall damage
    const wallLeftEdge = leftEdge - curbAllowancePx;
    const wallRightEdge = rightEdge + curbAllowancePx;

    if (this.player.x <= wallLeftEdge || this.player.x >= wallRightEdge) {
      const hitLeft = this.player.x <= wallLeftEdge;
      const wallDir: -1 | 1 = hitLeft ? -1 : 1;
      if (this.curvePushVx * wallDir > 0) {
        this.curvePushVx = 0;
      }
      const movingIntoWall = framePlayerLateralVx * wallDir > 1.0;

      if (isRioTrack) {
        // Rush N64 Wall-Slide Assist: smooth high-speed barrier slide at 300+ km/h with controlled speed bleed (never locks or clips)
        const slideRes = applyRushWallSlideAssist({
          dt,
          x: this.player.x,
          wallLeftEdge,
          wallRightEdge,
          speedKmh: this.player.speedKmh,
          vx: framePlayerLateralVx,
          steerAxis: resolveSteerAxis(this.input),
          driftSlip: this.rushLastOutput?.driftSlip ?? 0,
        });
        this.player.x = slideRes.clampedX;
        this.player.speedKmh = slideRes.nextSpeedKmh;
        this.player.vx = slideRes.nextVx;
        this.player.steerMomentumVx =
          (this.player.steerMomentumVx ?? 0) * 0.55 + slideRes.inwardPushVx * 0.35;
        this.player.wallGrindTimer = Math.max(this.player.wallGrindTimer ?? 0, 0.14);
        if (movingIntoWall) {
          this.player.x = clamp(
            this.player.x + (hitLeft ? 2.5 : -2.5),
            wallLeftEdge,
            wallRightEdge
          );
        }
        if (this.player.scrapeCooldown <= 0 && this.player.speedKmh > 55) {
          this.player.scrapeCooldown = 0.12;
          this.audio.playSpark();
          this.triggerDirectionalShake(hitLeft ? 1 : -1, 0, 0.12 + slideRes.sparkIntensity * 0.14);
          triggerHaptic(10);
          for (let i = 0; i < 6; i++) {
            this.spawnParticle(
              hitLeft ? bounds.left - 2 : bounds.right + 2,
              this.player.y + (Math.random() - 0.5) * 20,
              (hitLeft ? 1 : -1) * (42 + Math.random() * 64),
              48 + Math.random() * 72,
              0.2,
              i % 2 === 0 ? 3 : 2,
              i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#fde047' : '#fb923c',
              'spark'
            );
          }
        }
      } else {
      this.player.x = clamp(this.player.x, wallLeftEdge, wallRightEdge);

      if (this.player.invulnTimer <= 0) {
        const steerAxisNow = resolveSteerAxis(this.input);
        const pressingIntoWall =
          (hitLeft && (steerAxisNow < -0.1 || centrifugalPush < -15)) ||
          (!hitLeft && (steerAxisNow > 0.1 || centrifugalPush > 15));
        const pushedByRacerIntoRail =
          (this.playerRacerContactSlowTimer > 0 || playerInRacerFriction) && !pressingIntoWall;
        if (pushedByRacerIntoRail) {
          // Recuo lateral por contato com piloto não dispara dano pesado na mureta
          this.player.recoilVx = (hitLeft ? 1 : -1) * 52;
          this.player.recoilTimer = Math.max(this.player.recoilTimer ?? 0, 0.12);
          this.player.steerMomentumVx = (hitLeft ? 1 : -1) * 30;
          if (movingIntoWall) {
            this.player.x = clamp(this.player.x + (hitLeft ? 4.0 : -4.0), wallLeftEdge, wallRightEdge);
          }
          if (this.player.scrapeCooldown <= 0) {
            this.player.scrapeCooldown = 0.14;
            this.audio.playSpark();
            for (let i = 0; i < 4; i++) {
              this.spawnParticle(
                hitLeft ? bounds.left - 2 : bounds.right + 2,
                this.player.y + (Math.random() - 0.5) * 18,
                (hitLeft ? 1 : -1) * (40 + Math.random() * 55),
                45 + Math.random() * 65,
                0.2,
                2,
                i % 2 === 0 ? '#fde047' : '#fb923c',
                'spark'
              );
            }
          }
        } else {
          markWallScrapeOrCrash(this.drivingFlowState, false);
          this.wallImpactCtxScratch.lateralApproachSpeedPx = this.player.vx;
          this.wallImpactCtxScratch.steerAngle = this.player.steerAngle;
          this.wallImpactCtxScratch.inCurve = Math.abs(this.currentCurve) > 0.08;
          const wallRes = applyGuardrailWallGrind(
            this.player,
            hitLeft,
            pressingIntoWall,
            dt,
            this.wallImpactCtxScratch
          );
          this.player.speedKmh = wallRes.speedKmh;
          this.player.recoilVx = wallRes.recoilVx;
          this.player.recoilTimer = Math.max(this.player.recoilTimer ?? 0, wallRes.recoilTimer);
          this.player.driftAngle = wallRes.driftAngle;
          this.player.wallGrindTimer = wallRes.wallGrindTimer;
          const prevSteerMom = this.player.steerMomentumVx ?? 0;
          const reboundSign = hitLeft ? 1 : -1;
          if (prevSteerMom * wallDir > 0) {
            this.player.steerMomentumVx =
              reboundSign * Math.max(Math.abs(prevSteerMom) * WALL_BOUNCE_COEF, 38);
          } else {
            this.player.steerMomentumVx = prevSteerMom + reboundSign * 26;
          }
          if (wallRes.nosCancelled) {
            this.player.nosActive = false;
            this.player.nitroChainCount = 0;
          }
          if (movingIntoWall || pressingIntoWall) {
            this.player.x = clamp(this.player.x + reboundSign * 5.0, wallLeftEdge, wallRightEdge);
          }

          this.applyTimeAttackPenalty(wallRes.heavyImpact ? 0.8 : 0.4, 'MURETA');

          if ((this.player.wallDamageCooldown ?? 0) <= 0) {
            this.player.wallDamageCooldown = wallRes.damageCooldownSec;
            // Lateral scrape strictly 5..8 HP with 0.6s cooldown; heavy damage only on direct frontal wall slam
            const wallHp = wallRes.heavyImpact ? wallRes.damageHp : clamp(wallRes.damageHp, 5, 8);
            const wallDealt = this.applyPlayerHpDamage(wallHp, 'combat', true);
            if (this.playerDestroyedInDuel) return;
            if (wallDealt > 0) {
              this.addFloatingText(
                this.player.x,
                this.player.y - 28,
                `MURETA! -${wallDealt} HP`,
                wallRes.heavyImpact ? '#ef4444' : '#fb923c'
              );
            } else if (wallRes.heavyImpact) {
              this.addFloatingText(this.player.x, this.player.y - 42, 'MURETA! -14% VEL', '#fb923c');
            }
          }

          if (this.player.scrapeCooldown <= 0) {
            this.player.scrapeCooldown = 0.13;
            this.audio.playSpark();
            if (wallRes.heavyImpact) {
              this.audio.playCarImpact(false);
            }
            this.triggerDirectionalShake(hitLeft ? 1 : -1, 0, wallRes.heavyImpact ? 0.42 : 0.20);
            triggerHaptic(wallRes.heavyImpact ? [30, 15, 30] : 12);
            const sparkCount = wallRes.heavyImpact ? 8 : 5;
            for (let i = 0; i < sparkCount; i++) {
              this.spawnParticle(
                hitLeft ? bounds.left - 2 : bounds.right + 2,
                this.player.y + (Math.random() - 0.5) * 20,
                (hitLeft ? 1 : -1) * (44 + Math.random() * 68),
                50 + Math.random() * 78,
                0.22,
                i % 3 === 0 ? 3 : 2,
                i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#fde047' : '#fb923c',
                'spark'
              );
            }
          }
        }
      }
      }
    } else {
      if (this.player.x < leftEdge || this.player.x > rightEdge) {
        // Zebra / outer curb: zero wall collision and zero HP damage — only mild grip scrub & visual rumble
        if (!this.player.nosActive && this.player.speedKmh > 75) {
          this.player.speedKmh = Math.max(75, this.player.speedKmh - 26 * dt);
        }
        const rumble = Math.sin(this.animTime * 42) * 14 * dt;
        this.player.steerMomentumVx =
          (this.player.steerMomentumVx ?? 0) * (1 - clamp(dt * 3.0, 0, 0.35)) + rumble;
        if (this.player.speedKmh > 80) {
          this.shakeTrauma = Math.max(this.shakeTrauma, 0.085);
        }
      }
      if ((this.player.wallGrindTimer ?? 0) > 0) {
        this.player.wallGrindTimer = Math.max(0, (this.player.wallGrindTimer ?? 0) - dt * 3.5);
      }
    }

    // 6b. Time Attack Compact 10 Hz Ghost Recording & 60 FPS Lerp Playback
    if (this.settings.mode === 'time_attack') {
      const currentRoadOffset = this.player.x - bounds.center;
      recordGhostSample(
        this.ghostRecorder,
        this.stageTimeSec,
        currentRoadOffset,
        this.distanceMeters,
        this.player.steerAngle,
        this.player.nosActive,
        false
      );
      if (this.activeGhost) {
        this.activeGhostPose = sampleGhostAtTime(this.activeGhost.samples, this.stageTimeSec);
        this.timeAttackDeltaSec = computeGhostTimeDelta(
          this.activeGhost.samples,
          this.stageTimeSec,
          this.distanceMeters
        );
        if (this.activeGhostPose && !this.activeGhostPose.finished) {
          const ghostWorldY =
            this.trackDistance +
            (this.activeGhostPose.distanceMeters - this.distanceMeters) * WORLD_PX_PER_METER;
          const prevPt = this.ghostTrail[this.ghostTrail.length - 1];
          if (!prevPt || Math.abs(ghostWorldY - prevPt.worldY) >= 5) {
            this.ghostTrail.push({
              roadOffsetX: this.activeGhostPose.roadOffsetX,
              worldY: ghostWorldY,
              nosActive: this.activeGhostPose.nosActive,
              alpha: 0.72,
            });
            if (this.ghostTrail.length > 26) {
              this.ghostTrail.shift();
            }
          }
        }
        for (let i = this.ghostTrail.length - 1; i >= 0; i--) {
          this.ghostTrail[i].alpha -= dt * 1.45;
          if (this.ghostTrail[i].alpha <= 0.02) {
            this.ghostTrail.splice(i, 1);
          }
        }
      }
    }

    // 7. Secret Stage 1 Viaduct Supersonic Jet Event
    if (!isBonusTrackId(trackId) && checkBridgeJetTrigger(this.stageId, progress, this.player.speedKmh, this.jet)) {
      this.jet.active = true;
      this.jet.triggeredThisStage = true;
      this.jet.x = this.player.x;
      this.jet.y = this.canvasH + 40;
      this.score += BRIDGE_JET_BONUS_POINTS;
      this.highScore = Math.max(this.highScore, Math.floor(this.score));
      this.audio.playJetWhoosh();
      this.addFloatingText(CANVAS_W / 2, 160, 'JATO SUPERSÔNICO!', '#38bdf8');
      this.addFloatingText(CANVAS_W / 2, 160, 'BÔNUS SECRETO +3000', '#10b981');
    }

    if (this.jet.active) {
      this.jet.y -= 520 * dt;
      this.spawnParticle(this.jet.x - 4, this.jet.y + 22, 0, 120, 0.25, 3, '#e0f2fe', 'smoke');
      this.spawnParticle(this.jet.x + 4, this.jet.y + 22, 0, 120, 0.25, 3, '#f97316', 'flame');
      if (this.jet.y < -60) {
        this.jet.active = false;
      }
    }

    // 7b. Arcade Checkpoint Portals Countdown (+15s per portal in Campanha & Perseguição)
    const checkpointEnabled =
      !isRioTrack && isCheckpointTimerMode(this.settings.mode, isBonusTrackId(trackId));
    if (checkpointEnabled) {
      const cpStep = stepCheckpointTimer({
        enabled: true,
        timeSec: this.checkpointTimeSec,
        progress,
        checkpointPositions: this.checkpointPositions,
        nextCheckpointIndex: this.nextCheckpointIndex,
        dt,
      });
      this.checkpointTimeSec = cpStep.timeSec;
      if (cpStep.crossedIndex !== null) {
        this.nextCheckpointIndex = cpStep.crossedIndex + 1;
        this.checkpointFlashTimer = 1.65;
        this.score += CHECKPOINT_PASS_BONUS_POINTS;
        this.highScore = Math.max(this.highScore, Math.floor(this.score));
        this.audio.playCheckpointChime();
        triggerHaptic(18);
        this.addFloatingText(this.player.x, this.player.y - 48, 'CHECKPOINT! +15s', '#22d3ee');
      } else if (cpStep.timedOut || this.checkpointTimeSec <= 0) {
        this.invalidateRun();
        this.finishTimeout();
        return;
      }
    }

    // Legacy systems (civilian traffic, police, EMP heli, oil slicks, barrels/hazards, Nemesis Duel, rivals) removed for solo mode
    this.empHeli.active = false;
    this.empHeli.warningTimer = 0;
    this.empHeli.retreating = false;
    this.finalHeliRetreatY = -220;
    this.traffic.length = 0;
    this.hazards.length = 0;
    this.player.bustedTimer = 0;
    this.player.tirePunctureTimer = 0;
    this.player.empTimer = 0;
    this.player.oilSlipTimer = 0;

    // Nemesis, Rival Boss & Ranking Rivals update loops removed for solo mode

    // Traffic & Police update/collision loops removed for solo mode

    // Near-Miss, Police Busted & Hazards update loops removed for solo mode

    // 11. Scroll & Fade Skid Marks, Floating Texts, Particles
    for (let i = this.skidMarks.length - 1; i >= 0; i--) {
      const sm = this.skidMarks[i];
      sm.y += scrollPxPerSec * dt;
      sm.alpha -= dt * 0.4;
      if (sm.y > this.canvasH + 10 || sm.alpha <= 0) {
        this.skidMarks.splice(i, 1);
      }
    }
    const playerAirborneNow = isPlayerAirborne(this.player);
    const playerSkidIntensity =
      this.player.crashTimer <= 0 && !playerAirborneNow
        ? Math.max(
            this.player.skidDir !== 0 ? 1 : 0,
            (this.player.oilSlipTimer ?? 0) > 0 ? 0.85 : 0,
            Math.abs(this.player.driftAngle ?? 0)
          )
        : 0;
    const playerDriftingNow =
      this.player.crashTimer <= 0 &&
      !playerAirborneNow &&
      (this.player.skidDir !== 0 || Math.abs(this.player.driftAngle ?? 0) > 0.14);
    const playerBrakingNow =
      this.player.crashTimer <= 0 && !playerAirborneNow && Boolean(this.input.brake);
    updateSkidMarks({
      dt,
      scrollDelta: scrollPxPerSec * dt,
      canvasHeight: this.canvasH,
      playerX: this.player.x,
      playerY: this.player.y,
      carWidth: PLAYER_WIDTH,
      carHeight: PLAYER_HEIGHT,
      driftAngle: this.player.driftAngle ?? 0,
      isDrifting: playerDriftingNow,
      isBraking: playerBrakingNow,
      skidIntensity: playerSkidIntensity,
      speedKmh: this.player.speedKmh,
      ambientEffect: this.activeTrackProfile.ambientEffect,
    });

    stepWarningQueue(this.warningQueue, dt);
    if (stage.narrowRange && progress > stage.narrowRange[0] - 0.06 && progress < stage.narrowRange[0]) {
      if (!this.narrowWarningSent) {
        this.narrowWarningSent = true;
        this.addFloatingText(CANVAS_W / 2, 0, '! ESTREITAMENTO !', '#ffffff');
      }
    }

    this.updateParticles(dt);
    this.updateFlyingDebris(dt, scrollPxPerSec);
    stepArcadeExplosions(this.arcadeExplosions, dt, scrollPxPerSec);
    stepDrivingVisualEffects(this.drivingFlowState, dt);

    // 12. Audio Engine Update (continuous NOS turbine + clean solo BGM context)
    const lowFuel = false;
    this.audio.setRaceContext({
      sector: Math.max(this.sectorCount, this.stageId),
      wantedLevel: 0,
      policeActive: false,
    });
    const throttleActiveNow =
      !this.input.brake && (this.input.accelerate || this.input.autoGas || this.player.nosActive);
    this.audio.updateEngine(
      this.player.rpm,
      this.player.speedKmh,
      false,
      lowFuel,
      nowMs,
      this.player.gear,
      this.player.nosActive,
      playerSkidIntensity,
      throttleActiveNow
    );
    if (this.playerDestroyedInDuel) return;

    // 13. Check Stage / Sector Completion & Takedown Dual Victory
    if (!this.isCurrentRunEligibleForCompletion()) {
      if (isCheckpointTimerMode(this.settings.mode, isBonusTrackId(trackId)) && this.checkpointTimeSec <= 0) {
        this.finishTimeout();
      } else {
        this.lastLossByCrash = (this.player.hp ?? 0) <= 0 || this.playerDestroyedInDuel;
        this.finishGameOver();
      }
      return;
    }

    if (this.settings.mode === 'takedown' && this.rival && !this.rival.isNeutralized && !this.rival.destroyed) {
      const outcome = evaluateTakedownOutcome({
        playerHp: this.player.hp ?? PLAYER_TAKEDOWN_MAX_HP,
        rivalHp: this.rival.hp,
        rivalDestroyed: this.rival.destroyed,
        playerDistanceMeters: this.distanceMeters,
        rivalDistanceMeters: this.rival.distanceMeters,
        stageDistanceMeters: this.getEffectiveStageDistance(),
      });
      if (outcome === 'finish_victory') {
        this.handleTakedownFinishVictory();
        return;
      }
      if (outcome === 'rival_escaped') {
        this.invalidateRun();
        this.finishRivalEscaped();
        return;
      }
      if (outcome === 'player_destroyed') {
        this.invalidateRun();
        this.playerDestroyedInDuel = true;
        this.lastLossByCrash = true;
        this.player.invulnTimer = 0;
        this.triggerCrash('CARRO DESTRUÍDO!');
        return;
      }
    } else if (this.settings.mode === 'time_attack' && progress >= 1) {
      this.finishTimeAttackRun();
      return;
    } else if (this.settings.mode !== 'takedown' && progress >= 1) {
      if (this.settings.mode === 'arcade' && !isBonusTrackId(trackId)) {
        const finishTelemetry = this.syncTelemetrySnapshot();
        let verdict: 'pass' | 'position_missed' | 'time_missed' | 'wrecked';
        if (this.theRunState) {
          stepTheRunRaceState(this.theRunState, {
            progress: 1,
            distanceMeters: this.getEffectiveStageDistance(),
            raceTimeMs: finishTelemetry.raceTimeMs,
            dtSec: 0,
          });
          this.syncTheRunRealGridRank(true);
          verdict = evaluateTheRunCampaignFinish({
            hp: this.player.hp ?? PLAYER_MAX_HP,
            raceTimeMs: finishTelemetry.raceTimeMs,
            targetTimeMs: this.theRunState.targetTimeMs,
            liveRank: this.theRunState.liveRank,
            rankTarget: this.theRunState.rankTarget,
          });
        } else {
          verdict = evaluateCampaignStageFinish({
            mode: this.settings.mode,
            stageId: this.stageId,
            hp: this.player.hp ?? PLAYER_MAX_HP,
            position: finishTelemetry.position,
            raceTimeMs: finishTelemetry.raceTimeMs,
          });
        }
        if (verdict === 'wrecked') {
          this.invalidateRun();
          this.playerDestroyedInDuel = true;
          this.lastLossByCrash = true;
          this.finishGameOver();
          return;
        }
        if (verdict === 'position_missed' || verdict === 'time_missed') {
          this.invalidateRun();
          this.finishCampaignObjectiveMissed(verdict);
          return;
        }
      }
      if (!this.isCurrentRunEligibleForCompletion()) {
        this.lastLossByCrash = (this.player.hp ?? 0) <= 0 || this.playerDestroyedInDuel;
        this.finishGameOver();
        return;
      }
      this.handleStageClear();
      return;
    }

    this.stepVisualRotations(dt);
    this.syncTelemetrySnapshot();
    this.flushCareerStats(false);
    this.emitSnapshot(false, nowMs);
  }

  private updateRain(dt: number): void {
    for (let i = 0; i < this.rainDrops.length; i++) {
      const d = this.rainDrops[i];
      d.x -= 95 * dt;
      d.y += d.speed * dt;
      if (d.y > this.canvasH + 12 || d.x < -20) {
        d.x = Math.random() * (CANVAS_W + 70);
        d.y = -12 - Math.random() * 20;
      }
    }
  }

  private updateParticles(dt: number): void {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
      }
    }
  }

  private updateSpawners(
    _dt: number,
    _progress: number,
    _narrowed: boolean,
    _mods: ReturnType<typeof computeDifficultyModifiers>,
    _wantedMods?: WantedModifiers
  ): void {
    this.traffic.length = 0;
    this.hazards.length = 0;
  }

  private detonateExplosiveTanker(tanker: TrafficCar, directPlayerCollision = false): void {
    const chain = computeTankerExplosionChain(tanker, this.traffic, TANKER_BLAST_RADIUS_PX, {
      directPlayerCollision,
      playerX: this.player.x,
      playerY: this.player.y,
      playerNosActive: this.player.nosActive,
    });
    this.score += chain.totalBonusPoints;
    this.highScore = Math.max(this.highScore, Math.floor(this.score));
    this.policeNeutralizedCount += chain.policeDestroyedCount;
    if (chain.policeDestroyedCount > 0) {
      this.registerChaosEvent('police_takedown');
    }
    if (chain.nosBonus > 0) {
      this.player.nos = clamp(this.player.nos + chain.nosBonus, 0, 100);
    }
    if (chain.playerDamage > 0 && (directPlayerCollision || this.player.invulnTimer <= 0)) {
      this.applyPlayerHpDamage(chain.playerDamage, 'traffic');
    }
    this.pendingStatsTakedowns += 1 + chain.destroyedIds.length;
    this.audio.playTankerShockwave();
    this.audio.playExplosion();
    triggerHaptic([90, 35, 130]);
    this.triggerArcadeVehicleExplosion(chain.centerX, chain.centerY, 1.35);

    const secondaryLimit = Math.min(3, chain.destroyedIds.length);
    for (let ci = 0; ci < secondaryLimit; ci++) {
      const vic = this.traffic.find((t) => t.id === chain.destroyedIds[ci]);
      if (vic) {
        this.triggerArcadeVehicleExplosion(vic.x, vic.y, 0.95, false);
      }
    }

    const msg =
      chain.policeDestroyedCount > 0
        ? `TAKEDOWN EM CADEIA x${chain.policeDestroyedCount}! +${chain.totalBonusPoints} (+${chain.nosBonus}% NOS)`
        : chain.destroyedIds.length > 0
          ? `EXPLOSÃO EM CADEIA x${chain.destroyedIds.length + 1}! +${chain.totalBonusPoints}`
          : directPlayerCollision
            ? `EXPLOSÃO DE TANQUE! -${chain.playerDamage} HP`
            : `TANQUE DETONADO! +${chain.totalBonusPoints}`;
    this.addFloatingText(
      chain.centerX,
      chain.centerY - 26,
      msg,
      directPlayerCollision && chain.policeDestroyedCount === 0 ? '#ef4444' : '#facc15'
    );
  }

  private creditRaceEconomyRewards(params: {
    telemetry: RaceTelemetry;
    didFinish: boolean;
    didWin: boolean;
    newlyCompletedGoalIds?: readonly string[];
    repeatedGoalIds?: readonly string[];
    actChampionshipJustCompleted?: boolean;
    actChampionshipJustCompletedId?: import('./types').CampaignActId;
    isNewTimeAttackRecord?: boolean;
    beatTimeAttackGhost?: boolean;
    duplicateUnlockScrap?: number;
    accumulateSector?: boolean;
  }): RewardBreakdown {
    const track = getTrackConfig(this.activeTrackId);
    const breakdown = calculateRaceReward(params.telemetry, track, {
      mode: this.settings.mode,
      didFinish: params.didFinish,
      didWin: params.didWin,
      newlyCompletedGoalIds: params.newlyCompletedGoalIds,
      repeatedGoalIds: params.repeatedGoalIds,
      actChampionshipJustCompleted: params.actChampionshipJustCompleted,
      isNewTimeAttackRecord: params.isNewTimeAttackRecord,
      beatTimeAttackGhost: params.beatTimeAttackGhost,
      duplicateUnlockScrap: params.duplicateUnlockScrap,
    });
    this.economyState = saveEconomyState(
      applyRaceRewardToEconomy(this.economyState, breakdown, {
        newlyAwardedGoalIds: params.newlyCompletedGoalIds,
        actChampionshipJustCompletedId: params.actChampionshipJustCompletedId,
      })
    );
    this.lastRewardBreakdown = params.accumulateSector
      ? mergeRewardBreakdowns(this.lastRewardBreakdown, breakdown)
      : breakdown;
    return breakdown;
  }

  private handleStageClear(): void {
    if (!this.isCurrentRunEligibleForCompletion()) {
      const isBonusTrack = this.settings.bonusTrackId !== null;
      if (isCheckpointTimerMode(this.settings.mode, isBonusTrack) && this.checkpointTimeSec <= 0) {
        this.finishTimeout();
      } else {
        this.lastLossByCrash = (this.player.hp ?? 0) <= 0 || this.playerDestroyedInDuel;
        this.finishGameOver();
      }
      return;
    }

    const isBonus = this.settings.bonusTrackId !== null;
    const isEndless = !isBonus && this.settings.mode === 'endless';
    const isFinalCampaign = !isBonus && isFinalCampaignStage(this.stageId);
    const isContinuousCampaign = !isBonus && this.settings.mode === 'arcade' && !isFinalCampaign;

    const finishTelemetry = this.syncTelemetrySnapshot();
    const isCampaignArcade = !isBonus && this.settings.mode === 'arcade';
    const prevMasteryGoals = isCampaignArcade
      ? this.careerStats.campaignMastery?.[this.stageId]?.completedGoalIds ?? []
      : [];
    const evaluatedGoals = isCampaignArcade
      ? evaluateCampaignTacticalGoals(this.stageId, finishTelemetry, prevMasteryGoals, this.isRunValid)
      : [];
    const completedGoalIds = evaluatedGoals.filter((g) => g.completed).map((g) => g.id);
    const newlyCompletedGoalIds = evaluatedGoals
      .filter((g) => g.completed && g.newlyCompleted)
      .map((g) => g.id);
    const repeatedGoalIds = evaluatedGoals
      .filter((g) => g.completed && !g.newlyCompleted)
      .map((g) => g.id);
    const currentActId = !isBonus ? getActForStage(this.stageId).id : undefined;
    const wasActChampComplete =
      isCampaignArcade && currentActId
        ? getActChampionshipStatus(currentActId, this.careerStats.campaignMastery).completed ||
          this.economyState.awardedActChampionships.includes(currentActId)
        : false;
    const wasSpecialAlreadyCleared =
      isBonus && this.settings.bonusTrackId
        ? this.unlockState.clearedBonusTracks.includes(this.settings.bonusTrackId)
        : false;

    if (isEndless || isContinuousCampaign) {
      const fromPal = this.activePalette;
      const fromNight = this.activeNightAlpha;
      const idx = STAGE_ORDER.indexOf(this.stageId);
      const nextIdx = isEndless
        ? (idx + 1) % STAGE_ORDER.length
        : Math.min(STAGE_ORDER.length - 1, idx + 1);
      const nextStageId = STAGE_ORDER[nextIdx];

      this.sectorCount += 1;
      const curHpRatio = clamp(
        (this.player.hp ?? PLAYER_MAX_HP) / Math.max(1, this.player.maxHp ?? PLAYER_MAX_HP),
        0,
        1
      );
      const stageBonus = isEndless ? 1000 : Math.round(500 + curHpRatio * 1000);
      this.score += stageBonus;
      this.highScore = saveHighScore(this.score);
      this.stageRecords = saveStageRecord(this.stageId, this.score);
      this.flushCareerStats(true, { stageId: this.stageId, timeSec: this.stageTimeSec }, {
        trackScoreCleared: { trackId: this.stageId, score: Math.floor(this.score) },
        winsDelta: 1,
        campaignStageResult: isCampaignArcade
          ? {
              stageId: this.stageId,
              won: true,
              completedGoalIds,
              position: finishTelemetry.position,
              timeSec: this.stageTimeSec,
            }
          : undefined,
      });
      this.evaluateAndPersistUnlocks({ clearedStageId: this.stageId });
      const isActChampNow =
        isCampaignArcade && currentActId
          ? getActChampionshipStatus(currentActId, this.careerStats.campaignMastery).completed
          : false;
      const actJustCompleted = isCampaignArcade && !wasActChampComplete && isActChampNow;
      this.creditRaceEconomyRewards({
        telemetry: finishTelemetry,
        didFinish: true,
        didWin: true,
        newlyCompletedGoalIds,
        repeatedGoalIds,
        actChampionshipJustCompleted: actJustCompleted,
        actChampionshipJustCompletedId: actJustCompleted ? currentActId : undefined,
        accumulateSector: true,
      });
      if (this.settings.mode === 'arcade' && !isFinalCampaign) {
        const nextRank = Math.min(STAGE_ORDER.length, getCampaignOrder(nextStageId)) as StageId;
        this.unlockedCampaignStage = saveUnlockedCampaignStage(nextRank);
      }

      const fromSkyTop = this.activeSkyTopOverride ?? getHorizonSkyPalette(this.activeTrackId).top;
      const curCampaignOrder = getCampaignOrder(this.stageId);
      this.crossingPortalY = null;
      this.crossingPortalLabel = '';

      const goalsBadge =
        isCampaignArcade && completedGoalIds.length > 0
          ? ` · METAS ${completedGoalIds.length}/2`
          : '';
      const portalHealText = Math.max(
        Math.round(SECTOR_PORTAL_HEAL_HP * 1.35),
        Math.round((this.player.maxHp ?? PLAYER_MAX_HP) * 0.28)
      );
      this.addFloatingText(
        this.player.x,
        this.player.y - 26,
        isEndless
          ? `SETOR +1000 · +${portalHealText} HP`
          : `SETOR ${String(curCampaignOrder).padStart(2, '0')} OK! +${stageBonus}${goalsBadge} · +${portalHealText} HP`,
        '#38bdf8'
      );

      this.setupStage(nextStageId, false, true);
      const nextStageCfg = STAGES[nextStageId];
      const nextPal = nextStageCfg.palette;
      const toSkyTop = getHorizonSkyPalette(nextStageId).top;
      const horizonBottomY = this.getHorizonTopY() + HORIZON_HEIGHT_PX;
      this.paletteTransition = null;
      this.biomePortalTransition = createBiomePortalTransition({
        biomeName: nextStageCfg.name,
        fromPalette: fromPal,
        toPalette: nextPal,
        fromNightAlpha: fromNight,
        toNightAlpha: nextPal.isNight ? 1 : 0,
        fromSkyTop,
        toSkyTop,
        startY: horizonBottomY - 22,
        crossfadeDuration: BIOME_CROSSFADE_DURATION_SEC,
      });
      this.activePalette = fromPal;
      this.activeNightAlpha = fromNight;
      this.activeSkyTopOverride = fromSkyTop;
      this.horizonFadeAlpha = 0;
      this.emitSnapshot(true);
      return;
    }

    this.clearHeldInputs();
    this.audio.pauseGameplayAudio();
    this.audio.playVictoryFanfare();

    const finishHpRatio = clamp(
      (this.player.hp ?? PLAYER_MAX_HP) / Math.max(1, this.player.maxHp ?? PLAYER_MAX_HP),
      0,
      1
    );
    const integrityBonus = Math.round(1000 + finishHpRatio * 1000);
    this.score += integrityBonus;
    this.highScore = saveHighScore(this.score);
    if (!isBonus) {
      this.stageRecords = saveStageRecord(this.stageId, this.score);
      this.flushCareerStats(true, { stageId: this.stageId, timeSec: this.stageTimeSec }, {
        trackScoreCleared: { trackId: this.stageId, score: Math.floor(this.score) },
        winsDelta: 1,
        campaignStageResult: isCampaignArcade
          ? {
              stageId: this.stageId,
              won: true,
              completedGoalIds,
              position: finishTelemetry.position,
              timeSec: this.stageTimeSec,
            }
          : undefined,
      });
    } else {
      this.flushCareerStats(true, undefined, {
        trackScoreCleared: { trackId: this.activeTrackId, score: Math.floor(this.score) },
        winsDelta: 1,
      });
    }

    this.evaluateAndPersistUnlocks({
      clearedStageId: !isBonus ? this.stageId : undefined,
      clearedBonusTrackId: this.settings.bonusTrackId ?? undefined,
      timeAttackGhostBeatenDelta: !isBonus && this.settings.mode === 'arcade' ? 1 : 0,
    });

    const isActChampNow =
      isCampaignArcade && currentActId
        ? getActChampionshipStatus(currentActId, this.careerStats.campaignMastery).completed
        : false;
    const actJustCompleted = isCampaignArcade && !wasActChampComplete && isActChampNow;
    this.creditRaceEconomyRewards({
      telemetry: finishTelemetry,
      didFinish: true,
      didWin: true,
      newlyCompletedGoalIds,
      repeatedGoalIds,
      actChampionshipJustCompleted: actJustCompleted,
      actChampionshipJustCompletedId: actJustCompleted ? currentActId : undefined,
      duplicateUnlockScrap: wasSpecialAlreadyCleared
        ? calculateDuplicateRewardScrap('special')
        : 0,
      accumulateSector: this.sectorCount > 1,
    });

    const nextStageInOrder = !isBonus ? getNextStageId(this.stageId) : null;
    if (!isBonus && this.settings.mode === 'takedown' && nextStageInOrder !== null) {
      const nextUnlock = getCampaignOrder(nextStageInOrder) as StageId;
      this.unlockedTakedownStage = saveUnlockedTakedownStage(nextUnlock);
    }
    if (!isBonus && this.settings.mode === 'arcade' && nextStageInOrder !== null) {
      const nextUnlock = getCampaignOrder(nextStageInOrder) as StageId;
      this.unlockedCampaignStage = saveUnlockedCampaignStage(nextUnlock);
    }

    if (isBonus || isFinalCampaign) {
      this.phase = 'victory';
      this.endReason = 'victory';
    } else {
      this.phase = 'stage_clear';
      this.endReason = 'clear';
    }
    this.emitSnapshot(true);
  }

  private finishTimeAttackRun(): void {
    if (!this.isCurrentRunEligibleForCompletion()) {
      this.lastLossByCrash = (this.player.hp ?? 0) <= 0 || this.playerDestroyedInDuel;
      this.finishGameOver();
      return;
    }

    const trackId = this.activeTrackId;
    const bounds = getEffectiveRoadBoundsAtWorldY(
      trackId,
      this.trackDistance,
      1,
      this.settings.mirrorMode,
      this.effectiveSectorLevel
    );
    recordGhostSample(
      this.ghostRecorder,
      this.stageTimeSec,
      this.player.x - bounds.center,
      this.getEffectiveStageDistance(),
      this.player.steerAngle,
      this.player.nosActive,
      true
    );

    const saveRes = saveTrackGhostIfFaster(
      trackId,
      this.settings.carId,
      this.stageTimeSec,
      this.ghostRecorder.samples
    );
    this.timeAttackNewRecord = saveRes.isNewRecord;
    this.timeAttackBeatGhost = saveRes.beatPreviousGhost;
    if (saveRes.isNewRecord) {
      this.timeAttackBestSec = Math.round(this.stageTimeSec * 100) / 100;
    } else if (saveRes.previousBestSec !== null) {
      this.timeAttackBestSec = saveRes.previousBestSec;
    }
    if (this.activeGhost) {
      this.timeAttackDeltaSec =
        Math.round((this.stageTimeSec - this.activeGhost.bestTimeSec) * 100) / 100;
    }

    this.clearHeldInputs();
    this.audio.pauseGameplayAudio();
    this.audio.playVictoryFanfare();

    this.highScore = saveHighScore(this.score);
    if (!isBonusTrackId(trackId)) {
      this.stageRecords = saveStageRecord(this.stageId, this.score);
    }
    this.flushCareerStats(true, undefined, {
      timeAttackCleared: { trackId, timeSec: this.stageTimeSec },
      trackScoreCleared: { trackId, score: Math.floor(this.score) },
      winsDelta: saveRes.isNewRecord ? 1 : 0,
    });
    this.evaluateAndPersistUnlocks({
      timeAttackGhostBeatenDelta: saveRes.beatPreviousGhost ? 1 : 0,
    });
    const taTelemetry = this.syncTelemetrySnapshot();
    this.creditRaceEconomyRewards({
      telemetry: taTelemetry,
      didFinish: true,
      didWin: saveRes.isNewRecord || saveRes.beatPreviousGhost,
      isNewTimeAttackRecord: saveRes.isNewRecord,
      beatTimeAttackGhost: saveRes.beatPreviousGhost,
    });

    this.bannerText = saveRes.beatPreviousGhost
      ? `FANTASMA BATIDO! ${formatTimeAttackClock(this.stageTimeSec)}`
      : saveRes.isNewRecord
        ? `NOVO RECORDE! ${formatTimeAttackClock(this.stageTimeSec)}`
        : `VOLTA CONCLUÍDA · ${formatTimeAttackClock(this.stageTimeSec)}`;
    this.bannerTimer = 3.2;
    this.phase = 'victory';
    this.endReason = 'victory';
    this.emitSnapshot(true);
  }

  private handleTakedownFinishVictory(): void {
    if (!this.isCurrentRunEligibleForCompletion()) {
      this.lastLossByCrash = (this.player.hp ?? 0) <= 0 || this.playerDestroyedInDuel;
      this.finishGameOver();
      return;
    }
    this.takedownVictoryKind = 'finish';
    this.pendingStatsRivalsDefeated += 1;
    this.score += FINISH_LINE_VICTORY_BONUS_POINTS;
    this.highScore = Math.max(this.highScore, Math.floor(this.score));
    this.addFloatingText(
      this.player.x,
      this.player.y - 30,
      'VOCÊ CRUZOU NA FRENTE! +3000',
      '#4ade80'
    );
    this.handleStageClear();
  }

  private finishRivalEscaped(): void {
    this.invalidateRun();
    this.clearHeldInputs();
    this.audio.pauseGameplayAudio();
    this.lastRewardBreakdown = null;
    this.phase = 'gameover';
    this.endReason = 'rival_escaped';
    this.emitSnapshot(true);
  }

  private finishCampaignObjectiveMissed(reason: 'position_missed' | 'time_missed'): void {
    this.invalidateRun();
    this.clearHeldInputs();
    this.audio.pauseGameplayAudio();
    this.audio.playCarImpact(false);
    const telemetry = this.syncTelemetrySnapshot();
    this.lastRewardBreakdown = null;
    this.bannerText =
      reason === 'time_missed'
        ? 'TEMPO ALVO NÃO BATIDO!'
        : this.theRunState
          ? `RANK #${this.theRunState.liveRank} · ALCANCE #${this.theRunState.rankTarget} PARA VENCER!`
          : `CHEGOU EM ${telemetry.position}º! VENÇA EM 1º LUGAR`;
    this.bannerTimer = 3.2;
    this.phase = 'gameover';
    this.endReason = reason;
    this.emitSnapshot(true);
  }

  private finishTimeout(): void {
    this.invalidateRun();
    this.clearHeldInputs();
    this.audio.pauseGameplayAudio();
    this.audio.playCarImpact(false);
    this.lastRewardBreakdown = null;
    this.bannerText = 'TEMPO ESGOTADO!';
    this.bannerTimer = 3.0;
    this.phase = 'gameover';
    this.endReason = 'timeout';
    this.emitSnapshot(true);
  }

  private finishGameOver(): void {
    this.invalidateRun();
    this.clearHeldInputs();
    this.audio.pauseGameplayAudio();
    this.lastRewardBreakdown = null;
    this.phase = 'gameover';
    this.endReason = this.playerDestroyedInDuel
      ? 'player_destroyed'
      : 'wrecked';
    this.emitSnapshot(true);
  }

  private syncTelemetrySnapshot(): RaceTelemetry {
    const isBonus = isBonusTrackId(this.activeTrackId);
    const baseTelemetry = syncRaceTelemetry(this.drivingFlowState, {
      mode: this.settings.mode,
      distanceMeters: this.distanceMeters,
      stageTimeSec: this.stageTimeSec,
      stageDistanceMeters: this.getEffectiveStageDistance(),
      rival: this.rival,
      traffic: this.traffic,
      playerY: this.player.y,
      policeNeutralizedCount: this.policeNeutralizedCount,
      currentStarLevel: this.wantedLevel,
      score: this.score,
      actId: isBonus ? undefined : getActForStage(this.stageId).id,
    });
    const activeSectorRank =
      this.theRunState &&
      (this.phase === 'playing' || this.phase === 'paused' || this.phase === 'stage_clear')
        ? this.theRunState.liveRank
        : this.careerStats.campaignRank;
    const theRunSnap = getTheRunTelemetrySnapshot(this.theRunState, activeSectorRank);
    return {
      ...baseTelemetry,
      campaignRank: theRunSnap.campaignRank,
      ...(this.theRunState
        ? {
            position: theRunSnap.liveRank,
            liveRank: theRunSnap.liveRank,
            rankStart: theRunSnap.rankStart,
            rankTarget: theRunSnap.rankTarget,
            rivalsOvertaken: theRunSnap.rivalsOvertaken,
            rivalsTotal: theRunSnap.rivalsTotal,
            lastSplit: theRunSnap.lastSplit,
          }
        : {}),
    };
  }

  private emitSnapshot(force: boolean, nowMs = performance.now()): void {
    if (!force && nowMs - this.lastHudEmitMs < 65) return;
    this.lastHudEmitMs = nowMs;
    const raceTelemetry = { ...this.syncTelemetrySnapshot() };
    const trackId = this.activeTrackId;
    const stage = getTrackConfig(trackId);
    const isBonus = isBonusTrackId(trackId);
    const progress =
      this.settings.mode === 'endless' && !isBonus
        ? (this.distanceMeters % this.getEffectiveStageDistance()) / this.getEffectiveStageDistance()
        : clamp(this.distanceMeters / this.getEffectiveStageDistance(), 0, 1);
    const bounds = getEffectiveRoadBoundsAtWorldY(
      trackId,
      this.trackDistance,
      progress,
      this.settings.mirrorMode,
      this.effectiveSectorLevel
    );

    const runValid = this.isRunValid === true;
    const effectivePhase: GamePhase =
      !runValid && (this.phase === 'victory' || this.phase === 'stage_clear')
        ? 'gameover'
        : this.phase;
    const effectiveEndReason: HudSnapshot['endReason'] =
      !runValid &&
      (this.endReason === 'victory' || this.endReason === 'clear' || this.endReason === null)
        ? this.playerDestroyedInDuel
          ? 'player_destroyed'
          : isCheckpointTimerMode(this.settings.mode, isBonus) && this.checkpointTimeSec <= 0
            ? 'timeout'
            : 'wrecked'
        : this.endReason;
    const activeSnapshotRank =
      this.theRunState &&
      (effectivePhase === 'playing' || effectivePhase === 'paused' || effectivePhase === 'stage_clear')
        ? this.theRunState.liveRank
        : this.careerStats.campaignRank;
    const theRunSnapshot = getTheRunTelemetrySnapshot(
      !runValid && effectivePhase === 'gameover' ? null : this.theRunState,
      activeSnapshotRank
    );
    const hudDistanceMeters =
      this.settings.mode === 'endless' && !isBonus
        ? this.totalDistanceMeters
        : this.distanceMeters;
    const isRioSnap = isRioCircuitTrack(trackId);
    if (isRioSnap) {
      sampleRioSectorInto(this.rioSectorScratch, this.distanceMeters);
    }

    const snapshot: HudSnapshot & {
      isRunValid: boolean;
      tcsEnabled?: boolean;
      driveMode?: 'DRIVE' | 'SPORT';
    } = {
      phase: effectivePhase,
      isRunValid: runValid,
      tcsEnabled: this.tcsEnabled,
      driveMode: this.player.gear === 'HI' ? 'SPORT' : 'DRIVE',
      stageId: this.stageId,
      bonusTrackId: this.settings.bonusTrackId,
      stageName: stage.name,
      currentLap: isRioSnap ? Math.min(RIO_TOTAL_LAPS, this.rioCurrentLap) : undefined,
      totalLaps: isRioSnap ? RIO_TOTAL_LAPS : undefined,
      currentLapTimeSec: isRioSnap ? Math.max(0, this.stageTimeSec - this.rioLapStartTimeSec) : undefined,
      bestLapTimeSec: isRioSnap ? this.rioBestLapTimeSec : undefined,
      lastLapTimeSec: isRioSnap ? this.rioLastLapTimeSec : undefined,
      rioSectorName: isRioSnap ? this.rioSectorScratch.sectorName : undefined,
      roadWidthMeters: isRioSnap ? this.rioSectorScratch.roadWidthMeters : undefined,
      mode: this.settings.mode,
      mirrorMode: this.settings.mirrorMode,
      difficultySystem: this.settings.difficultySystem,
      standardDifficulty: this.settings.standardDifficulty,
      carId: this.settings.carId,
      neonColor: this.settings.neonColor,
      sectorCount: this.sectorCount,
      totalDistanceKm: Math.round((hudDistanceMeters / 1000) * 10) / 10,
      wantedLevel: 0,
      unlockedTakedownStage: this.unlockedTakedownStage,
      unlockedCampaignStage: this.unlockedCampaignStage,
      unlockedCars: this.unlockState.unlockedCars,
      unlockedBonusTracks: this.unlockState.unlockedBonusTracks,
      newlyUnlockedCars: runValid ? this.newlyUnlockedCars : [],
      newlyUnlockedBonusTracks: runValid ? this.newlyUnlockedBonusTracks : [],
      stageRecords: this.stageRecords,
      rival: null,
      nemesisHud: null,
      hudStaticActive: false,
      playerHp: Math.max(0, Math.round(this.player.hp ?? PLAYER_MAX_HP)),
      playerMaxHp: this.player.maxHp ?? PLAYER_MAX_HP,
      takedownVictoryKind: runValid ? this.takedownVictoryKind : null,
      speedKmh: Math.round(this.player.speedKmh),
      rpm: this.player.rpm,
      gear: this.player.gear,
      transmission: this.player.transmission,
      fuel: 100,
      nos: Math.round(this.player.nos),
      nosActive: this.player.nosActive,
      score: Math.floor(this.score),
      highScore: Math.max(this.highScore, Math.floor(this.score)),
      progress,
      skidDir: this.player.skidDir,
      lowTorqueWarning: false,
      lowFuelWarning: false,
      policePursuitActive: false,
      evadingActive: false,
      evadeProgress: 0,
      evadeRespiteSec: 0,
      narrowRoadActive: bounds.narrowed,
      isRaining: stage.hasRain,
      stageTimeSec: this.stageTimeSec,
      crashesInStage: this.crashesInStage,
      policeNeutralizedCount: 0,
      endReason: effectiveEndReason,
      checkpointTimeSec: null,
      checkpointFlashActive: false,
      empActive: false,
      tirePunctureActive: false,
      jammerReady: false,
      jammerCharge: 0,
      jammerCooldownSec: 0,
      jammerActive: false,
      slipstreamActive: false,
      slipstreamCharge: 0,
      timeAttackBestSec: this.timeAttackBestSec,
      timeAttackDeltaSec: this.timeAttackDeltaSec,
      timeAttackHasGhost: this.activeGhost !== null,
      timeAttackNewRecord: runValid ? this.timeAttackNewRecord : false,
      timeAttackBeatGhost: runValid ? this.timeAttackBeatGhost : false,
      bannerText: this.bannerText,
      raceTelemetry,
      campaignObjective:
        !isBonus && this.settings.mode === 'arcade'
          ? evaluateCampaignPrimaryObjective(this.stageId, raceTelemetry, runValid)
          : undefined,
      campaignGoalResults:
        !isBonus && this.settings.mode === 'arcade'
          ? evaluateCampaignTacticalGoals(
              this.stageId,
              raceTelemetry,
              this.careerStats.campaignMastery?.[this.stageId]?.completedGoalIds ?? [],
              runValid
            )
          : undefined,
      campaignActChampionshipComplete:
        !isBonus && this.settings.mode === 'arcade'
          ? runValid &&
            getActChampionshipStatus(
              getActForStage(this.stageId).id,
              this.careerStats.campaignMastery
            ).completed
          : undefined,
      tutorialEnabled: this.tutorialEnabled,
      credits: this.economyState.credits,
      scrap: this.economyState.scrap,
      lastRewardBreakdown: runValid ? this.lastRewardBreakdown : null,
      repairBayAheadMeters: null,
      repairBayUrgent: false,
      repairBayActive: false,
      ...theRunSnapshot,
    };

    this.onSnapshot(snapshot);
  }

  // ==================== 16-BIT SNES PIXEL ART RENDERING ====================

  private render(): void {
    const trackId = this.activeTrackId;
    const stage = getTrackConfig(trackId);
    const isBonus = isBonusTrackId(trackId);
    const stageDist = this.getEffectiveStageDistance();
    const progress = clamp(this.distanceMeters / stageDist, 0, 1);
    const curveDistForRender =
      this.phase === 'title' || this.phase === 'garage'
        ? this.trackDistance * METERS_PER_WORLD_PX
        : this.distanceMeters;
    this.syncRoadCurveFrameCache(
      trackId,
      curveDistForRender,
      this.trackDistance,
      progress,
      stageDist
    );
    this.renderCacheTrackId = trackId;
    this.renderCacheProgress = progress;
    this.renderCacheStageDist = stageDist;

    this.activePalette = resolveS05TropicalSunsetPalette(
      trackId,
      this.activeTrackProfile.id,
      this.activePalette
    );
    if (isS05ZonaSulTrack(trackId, this.activeTrackProfile.id)) {
      this.activeNightAlpha = 0;
      this.activeSkyTopOverride = S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.skyTop;
    }
    const pal = this.activePalette;

    const horizonTopY = this.getHorizonTopY();
    const horizonBottomY = horizonTopY + HORIZON_HEIGHT_PX;
    const expShake = getArcadeExplosionShakeOffset(this.arcadeExplosions);

    const sceneryRoadBounds = getEffectiveRoadBoundsAtWorldY(
      trackId,
      this.trackDistance,
      progress,
      this.settings.mirrorMode,
      this.effectiveSectorLevel
    );

    VISIBLE_VEHICLE_SHADOWS_ACTIVE.length = 0;
    const visibleVehicleShadows = VISIBLE_VEHICLE_SHADOWS_ACTIVE;
    if (this.player.crashTimer <= 0 && !isPlayerAirborne(this.player)) {
      const pBox = this.getPlayerVisualHitbox();
      pushVisibleVehicleShadow(
        Math.round(this.player.x),
        Math.round(this.player.y),
        pBox.w,
        pBox.h,
        this.getPlayerRenderRotation()
      );
    }

    const carSpecForCam = CAR_SPECS[this.settings.carId]?.physics ?? CAR_SPECS.apex_gt96.physics;
    const maxSpeedForCam = Math.max(
      240,
      getCarMaxSpeedKmh(this.settings.carId, carSpecForCam)
    );
    const rawActMaxForCam =
      GEAR_HI_MAX_KMH + (carSpecForCam.topSpeedDeltaKmh ?? 0) + (stage.overdriveSpeedBonusKmh ?? 0);
    const actMaxSpeedForCam = Math.max(
      200,
      Math.round(rawActMaxForCam * clamp(this.activeTrackProfile.speedCap, 0.75, 1.35))
    );
    const policeActiveForCam = false;

    heliCamera.update(this.lastFrameDt, {
      speed: this.player.speedKmh,
      maxSpeed: maxSpeedForCam,
      playerX: this.player.x,
      playerY: this.player.y,
      canvasWidth: CANVAS_W,
      canvasHeight: this.canvasH,
      policeActive: policeActiveForCam,
      heatLevel: 0,
      isMenuAttract: this.phase === 'title',
    });

    const slopeAheadForCrestView = getRoadSlopeAtDistance(this.distanceMeters + 78, trackId);
    const crestDropAhead = this.currentRoadSlope - slopeAheadForCrestView;
    this.activeCrestOcclusionFactor =
      this.phase === 'playing' &&
      this.currentRoadSlope > SLOPE_MAX_GRADE * 0.22 &&
      crestDropAhead > SLOPE_MAX_GRADE * 0.45
        ? clamp((crestDropAhead - SLOPE_MAX_GRADE * 0.45) / (SLOPE_MAX_GRADE * 0.95), 0, 1)
        : 0;

    if (this.renderer3d) {
      this.render3DSceneAndTransparentHudLayer(
        trackId,
        stage,
        pal,
        progress,
        curveDistForRender,
        horizonBottomY,
        maxSpeedForCam,
        expShake
      );
      return;
    }

    renderGameFrame(
      this.ctx,
      {
        phase: this.phase,
        trackId,
        profile: this.activeTrackProfile,
        canvasW: CANVAS_W,
        canvasH: this.canvasH,
        horizonTopY,
        horizonBottomY,
        groundBaseColor: pal.groundBase,
        shakeTrauma: this.shakeTrauma,
        shakeDirX: this.shakeDirX,
        shakeDirY: this.shakeDirY,
        explosionShakeOffset: expShake,
        cameraZoom: heliCamera.currentZoom,
        cameraOffsetX: heliCamera.offsetX,
        trackDistance: this.trackDistance,
        speed: this.player.speedKmh,
        maxSpeed: maxSpeedForCam,
        actMaxSpeed: actMaxSpeedForCam,
        roadSlope: this.currentRoadSlope,
        roadSlopeMaxGrade: SLOPE_MAX_GRADE,
        playerX: this.player.x,
        playerY: this.player.y,
        policeActive: false,
        heatLevel: 0,
        player: this.player,
        visibleVehicleShadows,
        sceneryBounds: {
          width: CANVAS_W,
          height: this.canvasH,
          roadLeftX: Math.floor(sceneryRoadBounds.left),
          roadRightX: Math.ceil(sceneryRoadBounds.right),
          getRoadBoundsAtY: this.getSceneryRoadBoundsAtY,
        },
        renderTitleScreen: (ctx) => {
          this.renderTitleNightHighway(ctx);
        },
        renderHorizon: (ctx) => {
          this.renderParallaxHorizon(ctx, trackId, progress, horizonTopY);
        },
        renderBaseGroundAndAsphalt: (ctx) => {
          this.renderEnvironmentSides(ctx, trackId, progress);
          this.renderRoad(ctx, trackId, progress, horizonBottomY);

          const pxPerProgress = stageDist * WORLD_PX_PER_METER;
          if (this.settings.mode !== 'endless' && this.sectorCount === 1 && progress < 0.04) {
            const startY = this.player.y + progress * pxPerProgress - 24;
            if (startY > -40 && startY < this.canvasH + 40) {
              const sProg = this.getProgressAtScreenY(startY, progress, stageDist);
              const sBounds = getEffectiveRoadBoundsAtWorldY(
                trackId,
                this.getWorldYAtScreenY(startY),
                sProg,
                this.settings.mirrorMode,
                this.effectiveSectorLevel
              );
              this.renderStartFinishStrip(ctx, Math.floor(startY), sBounds.left, sBounds.right);
            }
          }

          if (
            (isBonus ||
              this.settings.mode === 'takedown' ||
              this.settings.mode === 'time_attack' ||
              (this.settings.mode === 'arcade' && trackId === 17)) &&
            progress > 0.94
          ) {
            const finishY = this.player.y - (1 - progress) * pxPerProgress;
            if (finishY > -40 && finishY < this.canvasH + 40) {
              const fProg = this.getProgressAtScreenY(finishY, progress, stageDist);
              const fBounds = getEffectiveRoadBoundsAtWorldY(
                trackId,
                this.getWorldYAtScreenY(finishY),
                fProg,
                this.settings.mirrorMode,
                this.effectiveSectorLevel
              );
              this.renderStartFinishStrip(ctx, Math.floor(finishY), fBounds.left, fBounds.right);
            }
          }

          this.renderMilestoneShadows(ctx, trackId, progress, stageDist);
        },
        renderLegacyNpcSkidMarks: (ctx) => {
          for (let i = 0; i < this.skidMarks.length; i++) {
            const sm = this.skidMarks[i];
            const smProg = this.getProgressAtScreenY(sm.y, progress, stageDist);
            const smBounds = getEffectiveRoadBoundsAtWorldY(
              trackId,
              this.getWorldYAtScreenY(sm.y),
              smProg,
              this.settings.mirrorMode,
              this.effectiveSectorLevel
            );
            ctx.fillStyle = `rgba(12, 14, 18, ${sm.alpha.toFixed(2)})`;
            ctx.fillRect(Math.floor(smBounds.center + sm.roadOffsetX - 1), Math.floor(sm.y), 3, 6);
          }
        },
        renderPreVehicleGroundDetails: (ctx) => {
          const headlightAlpha = stage.isTunnel
            ? Math.max(0.75, this.activeNightAlpha)
            : this.activeNightAlpha;
          if (headlightAlpha > 0.02) {
            this.renderNightHeadlights(ctx, headlightAlpha);
          } else if (stage.hasRain) {
            this.renderWetRoadReflections(ctx);
          }
          if (stage.theme === 'neon_city') {
            this.renderNeonRoadGlow(ctx, progress);
          }

          if (
            this.settings.mode === 'time_attack' &&
            this.activeGhost &&
            this.activeGhostPose &&
            this.phase !== 'garage'
          ) {
            this.renderTimeAttackGhost(ctx, trackId, progress, horizonBottomY);
          }
        },
        renderVehiclesAndObstacles: (ctx) => {
          this.renderCurveApexZebras(ctx, trackId, progress, stageDist, horizonBottomY);
          this.renderCurveWarningChevrons(ctx, trackId, progress, stageDist, horizonBottomY);
          this.renderCrestWarningSigns(ctx, trackId, progress, stageDist, horizonBottomY);

          const playerStageNeon =
            this.activeNightAlpha > 0.35 || pal.isNight || stage.isTunnel || stage.hasNeonUnderglow;
          this.renderPlayer(ctx, stage.hasRain, playerStageNeon);
        },
        renderParticlesSparksAndOverheads: (ctx) => {
          if (this.jet.active) {
            ctx.drawImage(
              this.sprites.jet,
              Math.round(this.jet.x - this.sprites.jet.width / 2),
              Math.round(this.jet.y - this.sprites.jet.height / 2)
            );
          }

          for (let i = 0; i < this.particles.length; i++) {
            const p = this.particles[i];
            if (!p.active) continue;
            const lifeRatio = clamp(p.life / p.maxLife, 0, 1);
            ctx.globalAlpha = lifeRatio;
            const px = Math.round(p.x);
            const py = Math.round(p.y);

            if (p.kind === 'spark') {
              const speed = Math.hypot(p.vx, p.vy);
              if (speed >= 26) {
                const ux = p.vx / speed;
                const uy = p.vy / speed;
                const streakLen = Math.max(4, Math.min(11, Math.round(speed * 0.042 + p.size)));
                const midX = Math.round(px - ux * streakLen * 0.45);
                const midY = Math.round(py - uy * streakLen * 0.45);
                const tailX = Math.round(px - ux * streakLen);
                const tailY = Math.round(py - uy * streakLen);

                ctx.strokeStyle = lifeRatio > 0.35 ? '#ea580c' : p.color;
                ctx.lineWidth = Math.max(1, Math.min(2, p.size * 0.65));
                ctx.beginPath();
                ctx.moveTo(tailX, tailY);
                ctx.lineTo(midX, midY);
                ctx.stroke();

                ctx.strokeStyle = '#fbbf24';
                ctx.lineWidth = Math.max(1, Math.min(2, p.size * 0.55));
                ctx.beginPath();
                ctx.moveTo(midX, midY);
                ctx.lineTo(px, py);
                ctx.stroke();

                ctx.fillStyle = '#ffffff';
                ctx.fillRect(px, py, p.size >= 3 ? 2 : 1, p.size >= 3 ? 2 : 1);
              } else {
                ctx.fillStyle = lifeRatio > 0.5 ? '#fbbf24' : '#ea580c';
                ctx.fillRect(px - 1, py, Math.max(2, p.size), 1);
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(px, py, 1, 1);
              }
            } else {
              ctx.fillStyle = p.color;
              ctx.fillRect(px, py, p.size, p.size);
            }
          }
          ctx.globalAlpha = 1;
          this.renderFlyingDebris(ctx);
          this.renderShockwaves(ctx);
          renderArcadeExplosions(ctx, this.arcadeExplosions);

          this.renderOverheadLandmarks(ctx, trackId, progress, stageDist);

          if (stage.isTunnel) {
            this.renderTunnelLighting(ctx, progress);
          }
        },
        renderWeatherAtmosphere: (ctx) => {
          if (stage.hasRain) {
            this.renderRainOverlay(ctx);
          }
          if (stage.hasFog) {
            const fogGrad = ctx.createLinearGradient(0, horizonBottomY, 0, this.canvasH);
            fogGrad.addColorStop(0, 'rgba(148, 163, 184, 0.34)');
            fogGrad.addColorStop(0.45, 'rgba(148, 163, 184, 0.12)');
            fogGrad.addColorStop(1, 'rgba(15, 23, 42, 0.08)');
            ctx.fillStyle = fogGrad;
            ctx.fillRect(-48, horizonBottomY, CANVAS_W + 96, this.canvasH - horizonBottomY);
          }
          if (stage.hasAurora) {
            const shimmer = 0.09 + 0.05 * Math.sin(this.animTime * 2.2);
            const aurGrad = ctx.createLinearGradient(
              -48,
              horizonBottomY,
              CANVAS_W + 48,
              horizonBottomY + 110
            );
            aurGrad.addColorStop(0, `rgba(16, 185, 129, ${shimmer.toFixed(2)})`);
            aurGrad.addColorStop(0.5, `rgba(56, 189, 248, ${(shimmer * 1.1).toFixed(2)})`);
            aurGrad.addColorStop(1, `rgba(168, 85, 247, ${(shimmer * 0.85).toFixed(2)})`);
            ctx.fillStyle = aurGrad;
            ctx.fillRect(-48, horizonBottomY, CANVAS_W + 96, 110);
          }
          if (this.lightningFlashAlpha > 0.02) {
            ctx.fillStyle = `rgba(224, 242, 254, ${(this.lightningFlashAlpha * 0.55).toFixed(2)})`;
            ctx.fillRect(-48, horizonBottomY, CANVAS_W + 96, this.canvasH - horizonBottomY);
          }
        },
        renderHelicopterSpotlightLayer: (_ctx) => {
          // Legacy helicopters disabled in solo mode
        },
        renderScreenSpaceCanvasOverlays: (ctx) => {
          if (this.phase === 'playing' && this.player.skidDir !== 0 && this.player.crashTimer <= 0) {
            const blink = Math.floor(this.animTime * 16) % 2 === 0;
            const hintDir = -this.player.skidDir;
            const playerScreenX = this.player.x - Math.round(this.cameraOffsetX);
            const arrowX = Math.round(playerScreenX + hintDir * 24);
            const arrowY = Math.round(this.player.y);
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = 3;
            ctx.lineJoin = 'round';
            ctx.font = formatCanvasFont(14, true);
            ctx.textAlign = 'center';
            const arrowStr = hintDir < 0 ? '<<' : '>>';
            ctx.strokeText(arrowStr, arrowX, arrowY + 4);
            ctx.fillStyle = blink ? '#facc15' : '#f97316';
            ctx.fillText(arrowStr, arrowX, arrowY + 4);

            const csX = clamp(Math.round(playerScreenX), 68, CANVAS_W - 68);
            const csY = Math.round(this.player.y - 45);
            ctx.font = formatCanvasFont(9, true);
            ctx.strokeText('CONTRA-ESTERÇO!', csX, csY);
            ctx.fillStyle = '#ffffff';
            ctx.fillText('CONTRA-ESTERÇO!', csX, csY);
          }

          if (this.phase === 'playing' && this.launchSequence.displayText !== null) {
            renderLaunchCountdownOverlay(
              ctx,
              this.launchSequence,
              CANVAS_W,
              this.canvasH,
              horizonBottomY,
              formatCanvasFont
            );
          }
        },
      },
      this.lastFrameDt
    );
  }

  private render3DSceneAndTransparentHudLayer(
    trackId: AnyTrackId,
    stage: ReturnType<typeof getTrackConfig>,
    pal: StagePalette,
    progress: number,
    curveDistForRender: number,
    horizonBottomY: number,
    maxSpeedForCam: number,
    expShake: { x: number; y: number }
  ): void {
    if (!this.renderer3d) return;

    const f = this.frame3dState;
    f.dt = this.lastFrameDt;
    f.animTime = this.animTime;
    f.phase = this.phase;
    f.trackId = trackId;
    f.mirrorMode = this.settings.mirrorMode;
    f.distanceMeters = curveDistForRender;
    f.trackDistance = this.trackDistance;
    f.roadWidthMult = activeCurveRoadWidthMult;
    f.palette = pal;
    f.skyPalette = getHorizonSkyPalette(trackId);
    f.skyTopOverride = this.activeSkyTopOverride;
    f.isTunnel = Boolean(stage.isTunnel);
    f.hasRain = Boolean(stage.hasRain);
    f.hasFog = Boolean(stage.hasFog);
    f.weatherOverride = this.weatherOverride;
    f.nightAlpha = this.activeNightAlpha;
    if (this.cachedBiomeTrackId !== trackId) {
      this.cachedBiomeTrackId = trackId;
      this.cachedBiomeKind = resolveBiome3DKind(stage);
    }
    f.biomeKind = this.cachedBiomeKind;

    // Jammer EMP shockwave ring removed
    f.jammerWaveActive = false;
    f.jammerWaveProgress = 0;
    f.jammerWaveRadiusMeters = 0;

    // Player road-relative position & kinematics (zero allocation)
    const playerBounds = getEffectiveRoadBoundsAtWorldY(
      trackId,
      this.trackDistance,
      progress,
      this.settings.mirrorMode,
      this.effectiveSectorLevel
    );
    f.roadWidthMult = clamp((playerBounds.right - playerBounds.left) / ROAD_WIDTH, 0.82, 1.18);
    const playerRoadOffsetX = this.player.x - playerBounds.center;
    const playerHalfRoadPx = Math.max(40, (playerBounds.right - playerBounds.left) * 0.5);
    const onCurb = Math.abs(playerRoadOffsetX) >= playerHalfRoadPx - 14;
    const carMeta = CAR_SPECS[this.settings.carId] ?? CAR_SPECS.apex_gt96;
    const neonMeta = NEON_BY_ID[this.settings.neonColor] ?? NEON_BY_ID.blue;

    const pOut = f.player;
    pOut.roadOffsetX = playerRoadOffsetX;
    pOut.speedKmh = this.player.speedKmh;
    pOut.maxSpeedKmh = maxSpeedForCam;
    pOut.steerAngle = this.player.steerAngle;
    pOut.driftAngle = this.player.driftAngle ?? 0;
    pOut.vx = this.player.vx;
    pOut.nosActive = this.player.nosActive;
    pOut.isBraking = this.player.isBraking;
    pOut.isDecelerating = this.player.isDecelerating;
    pOut.shiftFlameTimer = this.player.shiftFlameTimer ?? 0;
    pOut.jumpZ = this.player.z ?? 0;
    pOut.airborneRollAngle = this.player.airborneRollAngle ?? 0;
    pOut.crashTimer = this.player.crashTimer;
    pOut.invulnTimer = this.player.invulnTimer;
    pOut.carColorHex = carMeta.accentColor;
    pOut.neonHex = neonMeta.hex;
    pOut.rpm = this.player.rpm;
    pOut.gear = this.player.gear === 'HI' ? 2 : 1;
    const rushOutFrame = this.rushLastOutput;
    if (rushOutFrame && isRioCircuitTrack(trackId)) {
      pOut.rushActive = true;
      pOut.rushAltitudeM = rushOutFrame.altitude;
      pOut.rushIsGrounded = rushOutFrame.isGrounded;
      pOut.rushSuspensionOffsetY = rushOutFrame.suspensionOffsetY;
      pOut.rushVisualPitch = rushOutFrame.visualPitch;
      pOut.rushVisualRoll = rushOutFrame.visualRoll;
      pOut.rushDriftSlip = rushOutFrame.driftSlip;
    } else {
      pOut.rushActive = false;
      pOut.rushAltitudeM = 0;
      pOut.rushIsGrounded = true;
      pOut.rushSuspensionOffsetY = 0;
      pOut.rushVisualPitch = 0;
      pOut.rushVisualRoll = 0;
      pOut.rushDriftSlip = 0;
    }

    const cOut = f.camera;
    cOut.shakeTrauma = this.shakeTrauma;
    cOut.shakeDirX = this.shakeDirX;
    cOut.shakeDirY = this.shakeDirY;
    cOut.explosionShakeX = expShake.x;
    cOut.explosionShakeY = expShake.y;
    cOut.zoomScale = heliCamera.currentZoom;
    cOut.currentRoadSlope = this.currentRoadSlope;
    cOut.currentCurvature = sampleCurveCurvatureLut(this.player.y);
    cOut.onCurb = onCurb;

    const vfxOut = f.vfx;
    vfxOut.isDrifting =
      this.player.crashTimer <= 0 &&
      (this.player.z ?? 0) <= 1 &&
      (!pOut.rushActive || pOut.rushIsGrounded) &&
      (this.player.skidDir !== 0 || Math.abs(this.player.driftAngle ?? 0) > 0.14);
    vfxOut.skidDir = this.player.skidDir;
    vfxOut.wallGrindSide =
      (this.player.wallGrindTimer ?? 0) > 0.01 ||
      (onCurb && Math.abs(playerRoadOffsetX) >= playerHalfRoadPx - 6 && this.player.speedKmh > 60)
        ? playerRoadOffsetX >= 0
          ? 1
          : -1
        : 0;
    vfxOut.nearMissSeq = this.vfxNearMissSeq;
    vfxOut.nearMissSide = this.vfxNearMissSide;
    vfxOut.nearMissExtreme = this.vfxNearMissExtreme;
    vfxOut.impactSeq = this.vfxImpactSeq;
    vfxOut.impactSide = this.vfxImpactSide;
    vfxOut.pulseSeq = this.vfxPulseSeq;
    vfxOut.slipstreamActive = false;
    vfxOut.slipstreamIntensity = 0;
    vfxOut.repairParticlesActive = false;

    // Solo mode: zero traffic, police, rivals, Nemesis, hazards, or repair bays on track
    f.vehicleCount = 0;
    f.hazardCount = 0;
    f.repairBayCount = 0;

    // Render 3D Auto Modellista cel-shaded scene on WebGL canvas
    this.renderer3d.render(f);

    // Keep the top 2D canvas strictly transparent and render ONLY essential screen-space cues
    const ctx = this.ctx;
    ctx.clearRect(0, 0, CANVAS_W, this.canvasH);
    if (this.phase !== 'playing') return;

    ctx.save();
    if (this.player.skidDir !== 0 && this.player.crashTimer <= 0) {
      const blink = Math.floor(this.animTime * 16) % 2 === 0;
      const hintDir = -this.player.skidDir;
      const arrowX = Math.round(CANVAS_W * 0.5 + hintDir * 44);
      const arrowY = Math.round(this.player.y - 18);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.font = formatCanvasFont(14, true);
      ctx.textAlign = 'center';
      const arrowStr = hintDir < 0 ? '<<' : '>>';
      ctx.strokeText(arrowStr, arrowX, arrowY + 4);
      ctx.fillStyle = blink ? '#facc15' : '#f97316';
      ctx.fillText(arrowStr, arrowX, arrowY + 4);

      ctx.font = formatCanvasFont(9, true);
      ctx.strokeText('CONTRA-ESTERÇO!', CANVAS_W * 0.5, arrowY - 22);
      ctx.fillStyle = '#ffffff';
      ctx.fillText('CONTRA-ESTERÇO!', CANVAS_W * 0.5, arrowY - 22);
    }

    if (this.launchSequence.displayText !== null) {
      renderLaunchCountdownOverlay(
        ctx,
        this.launchSequence,
        CANVAS_W,
        this.canvasH,
        horizonBottomY,
        formatCanvasFont
      );
    }
    ctx.restore();
  }

  private renderParallaxHorizon(
    ctx: CanvasRenderingContext2D,
    stageId: AnyTrackId,
    progress: number,
    horizonY: number
  ): void {
    const sky = getHorizonSkyPalette(stageId);
    if (horizonY > 0) {
      ctx.fillStyle = this.activeSkyTopOverride ?? sky.top;
      ctx.fillRect(0, 0, CANVAS_W, horizonY);
    }

    const upcomingCenter = getRoadCenterX(
      this.trackDistance + 190,
      stageId,
      this.settings.mirrorMode,
      progress,
      this.effectiveSectorLevel
    );
    const tileW = 640;
    const parallaxX =
      computeHorizonParallaxX(
        upcomingCenter - ROAD_CENTER_X,
        this.player.x - ROAD_CENTER_X,
        tileW
      ) +
      this.cameraOffsetX * 0.38;

    const drawStrip = (sid: AnyTrackId, alpha: number) => {
      const strip = isBonusTrackId(sid)
        ? this.sprites.bonusHorizons[sid]
        : this.sprites.horizons[sid] ?? this.sprites.horizons[1];
      ctx.save();
      ctx.globalAlpha = alpha;
      const sx = ((parallaxX % tileW) + tileW) % tileW;
      ctx.drawImage(strip, -sx, horizonY);
      ctx.drawImage(strip, tileW - sx, horizonY);
      ctx.restore();
    };

    if (this.horizonFadeAlpha < 1 && this.prevStageIdForHorizon !== stageId) {
      drawStrip(this.prevStageIdForHorizon, 1 - this.horizonFadeAlpha);
      drawStrip(stageId, this.horizonFadeAlpha);
    } else {
      drawStrip(stageId, 1);
    }

    // Distant horizon mist line & 1px border separating horizon from asphalt perspective
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(0, horizonY + HORIZON_HEIGHT_PX - 2, CANVAS_W, 1);
    ctx.fillStyle = '#090b10';
    ctx.fillRect(0, horizonY + HORIZON_HEIGHT_PX - 1, CANVAS_W, 1);
  }

  private renderEnvironmentSides(ctx: CanvasRenderingContext2D, stageId: AnyTrackId, progress: number): void {
    const stage = getTrackConfig(stageId);
    const pal = this.activePalette;
    const h = this.canvasH;
    const mirror = this.settings.mirrorMode;
    const scrollInt = Math.floor(this.trackDistance);
    const camOffsetPx = Math.round(this.cameraOffsetX);
    const bgParallaxPx = Math.round(this.cameraOffsetX * 0.65);
    const bgShift = camOffsetPx - bgParallaxPx;
    const propDepthShift = clamp(Math.round(this.cameraOffsetX * 0.14), -3, 3);

    // Camada de terreno distante (0.65x paralaxe consistente em relação à pista)
    ctx.save();
    ctx.translate(bgShift, 0);
    ctx.fillStyle = pal.groundBase;
    ctx.fillRect(-48, 0, CANVAS_W + 96, h);

    // SNES 3-tone terrain shading & pixel dithering locked to trackDistance
    const terrainPeriod = 32;
    const terrainOff = scrollInt % terrainPeriod;
    for (let ty = terrainOff - terrainPeriod; ty < h + terrainPeriod; ty += terrainPeriod) {
      const yInt = Math.floor(ty);
      ctx.fillStyle = pal.groundAccent;
      ctx.fillRect(-48, yInt, CANVAS_W + 96, 12);
      // 3rd highlight tone dither checkerboard bands along terrain ridges
      ctx.fillStyle = pal.groundHighlight;
      for (let gx = -44; gx < CANVAS_W + 48; gx += 12) {
        ctx.fillRect(gx, yInt + 12, 4, 2);
        ctx.fillRect(gx + 6, yInt + 14, 4, 2);
      }
      ctx.fillStyle = pal.groundAccent;
      for (let gx = -46; gx < CANVAS_W + 48; gx += 10) {
        ctx.fillRect(gx, yInt + 22, 3, 2);
      }
    }
    ctx.restore();

    // Quando renderScenery (trackScenery.ts) está ativo, manter apenas o terreno base
    // e suprimir prédios, calçadas e props laterais legados para evitar sobreposição visual.
    if (this.activeTrackProfile) {
      return;
    }

    // Stage 1: River Viaduct / Bridge water reflection (sliced along road curve)
    const onBridge =
      stageId === 1 &&
      stage.bridgeRange &&
      progress >= stage.bridgeRange[0] &&
      progress <= stage.bridgeRange[1];

    if (onBridge && pal.waterBase && pal.waterFoam) {
      const waveOff = Math.floor(this.animTime * 22) % 32;
      for (let y = 0; y < h; y += 4) {
        const bProg = this.getProgressAtScreenY(y, progress, this.getEffectiveStageDistance());
        const bBounds = getEffectiveRoadBoundsAtWorldY(stageId, this.getWorldYAtScreenY(y), bProg, mirror, this.effectiveSectorLevel);
        const bl = Math.floor(bBounds.left);
        const br = Math.floor(bBounds.right);
        ctx.fillStyle = pal.waterBase;
        ctx.fillRect(-48, y, Math.max(0, bl + 49), 5);
        ctx.fillRect(br - 1, y, Math.max(0, CANVAS_W + 48 - br + 1), 5);
      }

      for (let y = (scrollInt % 16) - 16; y < h + 16; y += 16) {
        const wy = Math.floor(y);
        const bProg = this.getProgressAtScreenY(wy, progress, this.getEffectiveStageDistance());
        const bBounds = getEffectiveRoadBoundsAtWorldY(stageId, this.getWorldYAtScreenY(wy), bProg, mirror, this.effectiveSectorLevel);
        const xShift = (((wy - (scrollInt % 16)) + waveOff) % 32) < 16 ? 4 : -4;
        ctx.fillStyle = pal.waterFoam;
        ctx.fillRect(Math.floor(bBounds.left) - 42 + xShift, wy, 22, 2);
        ctx.fillRect(Math.floor(bBounds.right) + 14 - xShift, wy + 6, 22, 2);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.38)';
        ctx.fillRect(Math.floor(bBounds.left) - 12, wy, 10, 11);
        ctx.fillRect(Math.floor(bBounds.right) + 2, wy, 10, 11);
      }
      return;
    }

    // Stage 3: Costa do Pacífico boardwalk + ocean curving smoothly alongside the highway
    if (stage.theme === 'coast' && pal.waterBase && pal.waterFoam) {
      const wavePulse = Math.round(Math.sin(this.animTime * 4.2) * 3);
      const waveOff16 = scrollInt % 16;
      const plankOff8 = scrollInt % 8;

      for (let y = 0; y < h; y += 4) {
        const bProg = this.getProgressAtScreenY(y, progress, this.getEffectiveStageDistance());
        const b = getEffectiveRoadBoundsAtWorldY(stageId, this.getWorldYAtScreenY(y), bProg, mirror, this.effectiveSectorLevel);
        if (!mirror) {
          const bwStart = Math.floor(b.right + 16);
          const seaStart = bwStart + 12;
          ctx.fillStyle = '#92400e';
          ctx.fillRect(bwStart, y, 12, 5);
          ctx.fillStyle = pal.waterBase;
          ctx.fillRect(seaStart, y, Math.max(0, CANVAS_W + 48 - seaStart), 5);
          ctx.fillStyle = '#0369a1';
          ctx.fillRect(seaStart + 18, y, Math.max(0, CANVAS_W + 48 - (seaStart + 18)), 5);
        } else {
          const bwEnd = Math.floor(b.left - 16);
          const seaEnd = bwEnd - 12;
          ctx.fillStyle = '#92400e';
          ctx.fillRect(seaEnd, y, 12, 5);
          ctx.fillStyle = pal.waterBase;
          ctx.fillRect(-48, y, Math.max(0, seaEnd + 48), 5);
          ctx.fillStyle = '#0369a1';
          ctx.fillRect(-48, y, Math.max(0, seaEnd - 18 + 48), 5);
        }
      }

      ctx.fillStyle = '#b45309';
      for (let y = plankOff8 - 16; y < h + 16; y += 8) {
        const py = Math.floor(y);
        const b = getEffectiveRoadBoundsAtWorldY(
          stageId,
          this.getWorldYAtScreenY(py),
          this.getProgressAtScreenY(py, progress, this.getEffectiveStageDistance()),
          mirror,
          this.effectiveSectorLevel
        );
        if (!mirror) {
          const bwStart = Math.floor(b.right + 16);
          ctx.fillRect(bwStart + 1, py, 10, 6);
        } else {
          const bwEnd = Math.floor(b.left - 16);
          ctx.fillRect(bwEnd - 11, py, 10, 6);
        }
      }

      ctx.fillStyle = pal.waterFoam;
      for (let y = waveOff16 - 32; y < h + 32; y += 16) {
        const wy = Math.floor(y);
        const b = getEffectiveRoadBoundsAtWorldY(
          stageId,
          this.getWorldYAtScreenY(wy),
          this.getProgressAtScreenY(wy, progress, this.getEffectiveStageDistance()),
          mirror,
          this.effectiveSectorLevel
        );
        if (!mirror) {
          const seaStart = Math.floor(b.right + 28);
          ctx.fillRect(seaStart - 2 + wavePulse, wy, 4, 11);
          ctx.fillRect(seaStart + 10 - wavePulse, wy + 5, 10, 2);
        } else {
          const seaEnd = Math.floor(b.left - 28);
          ctx.fillRect(seaEnd - 2 - wavePulse, wy, 4, 11);
          ctx.fillRect(seaEnd - 20 + wavePulse, wy + 5, 10, 2);
        }
      }
    }

    // Stage 4: Mojave Layered Canyon Rock Formations & Desert Dust Streaks (0.65x paralaxe)
    if (stage.theme === 'desert') {
      ctx.save();
      ctx.translate(bgShift, 0);
      ctx.fillStyle = '#5c1d0c';
      ctx.fillRect(-48, 0, 68, h);
      ctx.fillRect(CANVAS_W - 20, 0, 68, h);
      ctx.fillStyle = '#7c2d12';
      ctx.fillRect(14, 0, 10, h);
      ctx.fillRect(CANVAS_W - 24, 0, 10, h);
      const off32 = scrollInt % 32;
      for (let y = -32; y < h + 32; y += 32) {
        const sy = Math.floor(y + off32);
        ctx.fillStyle = pal.groundAccent;
        ctx.fillRect(18, sy, 9, 17);
        ctx.fillRect(CANVAS_W - 27, sy + 12, 9, 17);
        ctx.fillStyle = pal.groundHighlight;
        ctx.fillRect(22, sy + 2, 4, 10);
        ctx.fillRect(CANVAS_W - 26, sy + 14, 4, 10);
        ctx.fillStyle = 'rgba(253, 186, 116, 0.18)';
        ctx.fillRect(30, sy + 8, 14, 2);
        ctx.fillRect(CANVAS_W - 44, sy + 22, 14, 2);
      }
      ctx.restore();
    }

    // Stage 6: Concrete Tiled Tunnel Walls & 5 Tunnel Wall Props
    if (stage.isTunnel) {
      for (let y = 0; y < h; y += 4) {
        const bProg = this.getProgressAtScreenY(y, progress, this.getEffectiveStageDistance());
        const b = getEffectiveRoadBoundsAtWorldY(stageId, this.getWorldYAtScreenY(y), bProg, mirror, this.effectiveSectorLevel);
        const wallL = Math.floor(b.left - 8);
        const wallR = Math.floor(b.right + 8);

        ctx.fillStyle = '#09090b';
        ctx.fillRect(-48, y, Math.max(0, wallL - 18 + 48), 5);
        ctx.fillRect(wallR + 18, y, Math.max(0, CANVAS_W + 48 - (wallR + 18)), 5);

        ctx.fillStyle = '#18181b';
        ctx.fillRect(wallL - 18, y, 18, 5);
        ctx.fillRect(wallR, y, 18, 5);

        ctx.fillStyle = '#3f3f46';
        ctx.fillRect(wallL - 22, y, 6, 5);
        ctx.fillRect(wallR + 16, y, 6, 5);
        ctx.fillStyle = '#71717a';
        ctx.fillRect(wallL - 20, y, 2, 5);
        ctx.fillRect(wallR + 18, y, 2, 5);
      }

      const off48 = scrollInt % 48;
      const tunnelCatalog = this.sprites.sectorProps[6];
      const baseTunnelIdx = Math.floor(scrollInt / 48);
      for (let k = 0, y = off48 - 48; y < h + 48; k++, y += 48) {
        const ry = Math.floor(y);
        const tId = ((baseTunnelIdx - k) % 10 + 10) % 10;
        const b = getEffectiveRoadBoundsAtWorldY(
          stageId,
          this.getWorldYAtScreenY(ry),
          this.getProgressAtScreenY(ry, progress, this.getEffectiveStageDistance()),
          mirror,
          this.effectiveSectorLevel
        );
        const wallL = Math.floor(b.left - 8);
        const wallR = Math.floor(b.right + 8);
        ctx.fillStyle = '#27272a';
        ctx.fillRect(-48, ry, Math.max(0, wallL + 48), 9);
        ctx.fillRect(wallR, ry, Math.max(0, CANVAS_W + 48 - wallR), 9);
        ctx.fillStyle = '#52525b';
        ctx.fillRect(wallL - 24, ry + 20, 10, 4);
        ctx.fillRect(wallR + 14, ry + 20, 10, 4);
        const { leftIdx, rightIdx } = pickSidePropIndices(tId, tunnelCatalog.length);
        const lSpr = tunnelCatalog[leftIdx];
        const rSpr = tunnelCatalog[rightIdx];
        const lW = Math.round(lSpr.width * 1.4);
        const lH = Math.round(lSpr.height * 1.4);
        const rW = Math.round(rSpr.width * 1.4);
        const rH = Math.round(rSpr.height * 1.4);
        ctx.drawImage(lSpr, Math.floor(wallL - 4 - lW), ry + 10, lW, lH);
        ctx.drawImage(rSpr, Math.floor(wallR + 4), ry + 14, rW, rH);
      }
      return;
    }

    // Bonus Track B2 (Canyon do Diabo): glowing volcanic lava rivers flanking the canyon ledges (0.65x paralaxe)
    if (stage.hasLavaCanyon) {
      ctx.save();
      ctx.translate(bgShift, 0);
      const lavaPulse = 0.55 + 0.35 * Math.sin(this.animTime * 4.5);
      ctx.fillStyle = '#7f1d1d';
      ctx.fillRect(-48, 0, 74, h);
      ctx.fillRect(CANVAS_W - 26, 0, 74, h);
      ctx.fillStyle = `rgba(249, 115, 22, ${lavaPulse.toFixed(2)})`;
      ctx.fillRect(4, 0, 14, h);
      ctx.fillRect(CANVAS_W - 18, 0, 14, h);
      const lavaOff = scrollInt % 32;
      ctx.fillStyle = '#fde047';
      for (let ly = lavaOff - 32; ly < h + 32; ly += 32) {
        ctx.fillRect(8, ly, 4, 12);
        ctx.fillRect(CANVAS_W - 12, ly + 12, 4, 12);
      }
      ctx.restore();
    }

    // Repeating roadside props scaled up (~1.55x) so buildings, trees & poles tower over cars for depth & speed
    const spacing = 96;
    const scrollOffset = scrollInt % spacing;
    const baseTileIdx = Math.floor(scrollInt / spacing);
    const catalog = isBonusTrackId(stageId)
      ? this.sprites.bonusProps[stageId]
      : this.sprites.sectorProps[stageId] ?? this.sprites.sectorProps[1];
    const propScale = 1.55;
    const drawScaledLeft = (spr: HTMLCanvasElement, roadLeftX: number, yPos: number, scale = propScale) => {
      const sw = Math.round(spr.width * scale);
      const sh = Math.round(spr.height * scale);
      ctx.drawImage(spr, Math.floor(roadLeftX - 15 - sw) + propDepthShift, yPos, sw, sh);
    };
    const drawScaledRight = (spr: HTMLCanvasElement, roadRightX: number, yPos: number, scale = propScale) => {
      const sw = Math.round(spr.width * scale);
      const sh = Math.round(spr.height * scale);
      ctx.drawImage(spr, Math.floor(roadRightX + 15) + propDepthShift, yPos, sw, sh);
    };

    for (let k = 0, y = -spacing; y < h + spacing; k++, y += spacing) {
      const py = Math.floor(y + scrollOffset);
      const tileId = ((baseTileIdx - k) % 15 + 15) % 15;
      const pProg = this.getProgressAtScreenY(py, progress, this.getEffectiveStageDistance());
      const b = getEffectiveRoadBoundsAtWorldY(stageId, this.getWorldYAtScreenY(py), pProg, mirror, this.effectiveSectorLevel);

      // Roadside Kilometer Milepost every 3rd prop slot (staggered clear of right-side prop)
      if (tileId % 3 === 1) {
        const mw = Math.round(this.sprites.milePost.width * 1.3);
        const mh = Math.round(this.sprites.milePost.height * 1.3);
        const mx = mirror ? Math.floor(b.left - 11 - mw) : Math.floor(b.right + 10);
        ctx.drawImage(this.sprites.milePost, mx, py + 8, mw, mh);
      }

      const { leftIdx, rightIdx } = pickSidePropIndices(tileId, catalog.length);

      if (stage.theme === 'suburb') {
        const atStartGrandstand =
          this.phase !== 'title' &&
          this.settings.mode !== 'endless' &&
          progress < 0.035 &&
          Math.abs(py - (this.player.y - 24)) < 48;
        if (atStartGrandstand) {
          drawScaledLeft(this.sprites.crowdStand, b.left, py);
          drawScaledRight(this.sprites.crowdStand, b.right, py);
        } else {
          const leftSprite =
            leftIdx === 0 && tileId % 2 === 1 ? this.sprites.houseBlue : catalog[leftIdx];
          const rightSprite =
            rightIdx === 0 && tileId % 2 === 0 ? this.sprites.houseBlue : catalog[rightIdx];
          drawScaledLeft(leftSprite, b.left, py);
          drawScaledRight(rightSprite, b.right, py + 44);
        }
      } else if (stage.theme === 'port') {
        const leftSprite =
          leftIdx === 0 ? this.sprites.containers[tileId % this.sprites.containers.length] : catalog[leftIdx];
        const rightSprite =
          rightIdx === 0
            ? this.sprites.containers[(tileId + 2) % this.sprites.containers.length]
            : catalog[rightIdx];
        drawScaledLeft(leftSprite, b.left, py);
        drawScaledRight(rightSprite, b.right, py + 42);
      } else if (stage.theme === 'coast') {
        const u1 = this.sprites.umbrellas[tileId % this.sprites.umbrellas.length];
        const leftSprite = catalog[leftIdx];
        const rightSprite = catalog[rightIdx];
        if (!mirror) {
          drawScaledLeft(leftSprite, b.left, py);
          drawScaledRight(u1, b.right, py + 12, 1.35);
          drawScaledLeft(rightSprite, b.left, py + 48);
        } else {
          drawScaledRight(leftSprite, b.right, py);
          drawScaledLeft(u1, b.left, py + 12, 1.35);
          drawScaledRight(rightSprite, b.right, py + 48);
        }
      } else {
        const leftSprite = catalog[leftIdx];
        const rightSprite = catalog[rightIdx];
        drawScaledLeft(leftSprite, b.left, py);
        drawScaledRight(rightSprite, b.right, py + 44);
      }
    }
  }

  private renderRoad(
    ctx: CanvasRenderingContext2D,
    stageId: AnyTrackId,
    progress: number,
    horizonBottomY = 68
  ): void {
    const stage = getTrackConfig(stageId);
    const pal = this.activePalette;
    const h = this.canvasH;
    const sliceH = 4;
    const drawH = sliceH + 1; // +1px vertical overlap eliminates horizontal micro-seams
    const scrollPx = Math.floor(this.trackDistance);
    const reflectorBlink = Math.floor(this.animTime * 6) % 2 === 0;
    const stageDist = this.getEffectiveStageDistance();

    // 1. Continuous curved asphalt + apex rumble strips (zebras) + metallic specular guardrails (4px slices)
    for (let y = 0; y < h; y += sliceH) {
      const yInt = Math.floor(y);
      const worldY = this.getWorldYAtScreenY(yInt);
      const sProg = this.getProgressAtScreenY(yInt, progress, stageDist);
      const b = getEffectiveRoadBoundsAtWorldY(
        stageId,
        worldY,
        sProg,
        this.settings.mirrorMode,
        this.effectiveSectorLevel
      );
      const roadL = Math.floor(b.left - (b.narrowed ? 18 : 0));
      const roadR = Math.floor(b.right + (b.narrowed ? 18 : 0));
      const fullW = roadR - roadL;

      ctx.fillStyle = pal.asphaltBase;
      ctx.fillRect(roadL, yInt, fullW, drawH);

      if (stage.theme === 'port') {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.19)';
        ctx.fillRect(roadL + 16, yInt, 6, drawH);
        ctx.fillRect(roadL + 30, yInt, 6, drawH);
        ctx.fillRect(roadR - 36, yInt, 6, drawH);
        ctx.fillRect(roadR - 22, yInt, 6, drawH);
      }

      // Subtle rubber tire-scrub marks on curved entries
      const slope = this.getRoadLocalSlopeAtY(yInt);
      const localCurvature = this.getRoadCurvatureAtY(yInt);
      if (shouldDrawCurveScrubMark(slope) || Math.abs(localCurvature) > 0.34) {
        const scrubSide = localCurvature !== 0 ? (localCurvature > 0 ? 1 : -1) : slope > 0 ? 1 : -1;
        const innerX = Math.floor(b.center + scrubSide * (fullW * 0.28));
        const outerX = Math.floor(b.center + scrubSide * (fullW * 0.36));
        ctx.fillStyle = 'rgba(10, 12, 18, 0.24)';
        ctx.fillRect(innerX, yInt, 2, drawH);
        ctx.fillRect(outerX, yInt, 2, drawH);
      }

      // Apex rumble strips ("zebras") are rendered via renderCurveApexZebras in renderPreVehicleGroundDetails

      // Metallic guardrails with specular highlight sheen + periodic support posts
      const isPostSlice = ((scrollPx - yInt) % 24 + 24) % 24 < 5;
      if (stage.theme === 'final_highway') {
        ctx.fillStyle = pal.railShadow;
        ctx.fillRect(roadL - 12, yInt, 7, drawH);
        ctx.fillRect(roadR + 5, yInt, 7, drawH);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(roadL - 11, yInt, 2, drawH);
        ctx.fillRect(roadL - 7, yInt, 2, drawH);
        ctx.fillRect(roadR + 5, yInt, 2, drawH);
        ctx.fillRect(roadR + 9, yInt, 2, drawH);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(roadL - 10, yInt, 1, drawH);
        ctx.fillRect(roadR + 6, yInt, 1, drawH);
      } else {
        ctx.fillStyle = pal.railShadow;
        ctx.fillRect(roadL - 9, yInt, 4, drawH);
        ctx.fillRect(roadR + 5, yInt, 4, drawH);
        ctx.fillStyle = pal.railBody;
        ctx.fillRect(roadL - 8, yInt, 3, drawH);
        ctx.fillRect(roadR + 5, yInt, 3, drawH);
        // Specular metallic glint edge
        ctx.fillStyle = isPostSlice ? '#ffffff' : 'rgba(248, 250, 252, 0.72)';
        ctx.fillRect(roadL - 7, yInt, 1, drawH);
        ctx.fillRect(roadR + 6, yInt, 1, drawH);
        if (isPostSlice) {
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(roadL - 11, yInt, 2, drawH);
          ctx.fillRect(roadR + 9, yInt, 2, drawH);
        }
      }
    }

    // 2. Exact pixel-locked asphalt surface details (single trackDistance % period)
    if (stage.hasRain) {
      const shimmerOff = scrollPx % 64;
      for (let sy = shimmerOff - 64; sy < h; sy += 64) {
        const y0 = Math.max(0, sy);
        const y1 = Math.min(h, sy + 18);
        if (y1 <= y0) continue;
        for (let subY = y0; subY < y1; subY += 4) {
          const subH = Math.min(4, y1 - subY);
          const b = getEffectiveRoadBoundsAtWorldY(
            stageId,
            this.getWorldYAtScreenY(subY),
            this.getProgressAtScreenY(subY, progress, stageDist),
            this.settings.mirrorMode,
            this.effectiveSectorLevel
          );
          const roadL = Math.floor(b.left - (b.narrowed ? 18 : 0));
          const roadR = Math.floor(b.right + (b.narrowed ? 18 : 0));
          ctx.fillStyle = 'rgba(148, 163, 184, 0.13)';
          ctx.fillRect(roadL + 16, subY, roadR - roadL - 32, subH);
        }
      }
    } else if (stage.theme === 'port') {
      const jointOff = scrollPx % 64;
      for (let jy = jointOff - 64; jy < h; jy += 64) {
        if (jy < -2 || jy >= h) continue;
        const b = getEffectiveRoadBoundsAtWorldY(
          stageId,
          this.getWorldYAtScreenY(jy),
          this.getProgressAtScreenY(jy, progress, stageDist),
          this.settings.mirrorMode,
          this.effectiveSectorLevel
        );
        ctx.fillStyle = 'rgba(15, 23, 42, 0.38)';
        ctx.fillRect(Math.floor(b.left) + 2, jy, Math.floor(b.right - b.left) - 4, 2);
      }
    } else {
      // Granulated 16-bit pixel asphalt texture locked to trackDistance % 32
      const texOff = scrollPx % 32;
      for (let ty = texOff - 32; ty < h; ty += 32) {
        const y0 = Math.max(0, ty);
        const y1 = Math.min(h, ty + 4);
        if (y1 <= y0) continue;
        const b = getEffectiveRoadBoundsAtWorldY(
          stageId,
          this.getWorldYAtScreenY(y0),
          this.getProgressAtScreenY(y0, progress, stageDist),
          this.settings.mirrorMode,
          this.effectiveSectorLevel
        );
        const rl = Math.floor(b.left);
        const rw = Math.floor(b.right - b.left);
        ctx.fillStyle = 'rgba(255,255,255,0.035)';
        ctx.fillRect(rl + 6, y0, rw - 12, y1 - y0);
        for (let gx = 12; gx < rw - 14; gx += 18) {
          const jx = (gx + (ty < 0 ? 7 : 13)) % Math.max(20, rw - 24);
          ctx.fillStyle = (gx / 18) % 2 === 0 ? 'rgba(255,255,255,0.065)' : 'rgba(9,11,16,0.22)';
          ctx.fillRect(rl + 10 + jx, y0 + 1, 2, 2);
          if (y0 + 14 < h) {
            ctx.fillStyle = (gx / 18) % 2 === 1 ? 'rgba(255,255,255,0.05)' : 'rgba(9,11,16,0.18)';
            ctx.fillRect(rl + 14 + ((jx + 9) % Math.max(16, rw - 28)), y0 + 14, 2, 2);
          }
        }
      }
    }

    // 3. Exact 24px alternating shoulder curbs (zebras, period = 48px) locked to trackDistance
    const curbPeriod = 48;
    const curbOffset = scrollPx % curbPeriod;
    const baseCurbIdx = Math.floor(scrollPx / curbPeriod);
    for (let k = -2, cy = curbOffset - curbPeriod; cy < h; k++, cy += 24) {
      const y0 = Math.max(0, cy);
      const y1 = Math.min(h, cy + 24);
      if (y1 <= y0) continue;
      const parity = ((baseCurbIdx * 2 - k) % 2 + 2) % 2;
      ctx.fillStyle = parity === 0 ? pal.shoulderA : pal.shoulderB;
      for (let subY = y0; subY < y1; subY += 4) {
        const subH = Math.min(4, y1 - subY);
        const b = getEffectiveRoadBoundsAtWorldY(
          stageId,
          this.getWorldYAtScreenY(subY),
          this.getProgressAtScreenY(subY, progress, stageDist),
          this.settings.mirrorMode,
          this.effectiveSectorLevel
        );
        const roadL = Math.floor(b.left - (b.narrowed ? 18 : 0));
        const roadR = Math.floor(b.right + (b.narrowed ? 18 : 0));
        ctx.fillRect(roadL - 5, subY, 5, subH);
        ctx.fillRect(roadR, subY, 5, subH);
      }
    }

    // 4. Exact 22px yellow center dashes & white lane dashes (period = 48px) locked to trackDistance
    const dashPeriod = 48;
    const dashLen = 22;
    const dashOffset = scrollPx % dashPeriod;
    for (let dy = dashOffset - dashPeriod; dy < h; dy += dashPeriod) {
      const y0 = Math.max(0, dy);
      const y1 = Math.min(h, dy + dashLen);
      if (y1 <= y0) continue;

      for (let subY = y0; subY < y1; subY += 4) {
        const subH = Math.min(4, y1 - subY);
        const b = getEffectiveRoadBoundsAtWorldY(
          stageId,
          this.getWorldYAtScreenY(subY),
          this.getProgressAtScreenY(subY, progress, stageDist),
          this.settings.mirrorMode,
          this.effectiveSectorLevel
        );
        const roadL = Math.floor(b.left - (b.narrowed ? 18 : 0));
        const roadR = Math.floor(b.right + (b.narrowed ? 18 : 0));
        const fullW = roadR - roadL;
        const laneHalf = fullW / 4;
        const roadC = Math.floor(b.center);

        ctx.fillStyle = pal.asphaltStripe;
        ctx.fillRect(Math.floor(roadL + laneHalf - 1), subY, 2, subH);
        ctx.fillRect(Math.floor(roadR - laneHalf - 1), subY, 2, subH);
        ctx.fillStyle = pal.asphaltCenter;
        ctx.fillRect(roadC - 2, subY, 4, subH);
      }

      if (stage.theme === 'final_highway' && dy >= -4 && dy < h) {
        const b = getEffectiveRoadBoundsAtWorldY(
          stageId,
          this.getWorldYAtScreenY(Math.max(0, dy)),
          this.getProgressAtScreenY(Math.max(0, dy), progress, stageDist),
          this.settings.mirrorMode,
          this.effectiveSectorLevel
        );
        const roadL = Math.floor(b.left - (b.narrowed ? 18 : 0));
        const roadR = Math.floor(b.right + (b.narrowed ? 18 : 0));
        ctx.fillStyle = reflectorBlink ? '#ef4444' : '#facc15';
        ctx.fillRect(roadL - 8, dy + 2, 3, 3);
        ctx.fillRect(roadR + 5, dy + 2, 3, 3);
      }

      const bMid = getEffectiveRoadBoundsAtWorldY(
        stageId,
        this.getWorldYAtScreenY(Math.max(0, dy)),
        this.getProgressAtScreenY(Math.max(0, dy), progress, stageDist),
        this.settings.mirrorMode,
        this.effectiveSectorLevel
      );
      if (bMid.narrowed && dy > -18 && dy < h) {
        ctx.drawImage(this.sprites.cone, Math.round(bMid.left - 12), dy);
        ctx.drawImage(this.sprites.cone, Math.round(bMid.right - 2), dy);
      }
    }

    // 5. Shoulder warning chevron signs are rendered via renderCurveWarningChevrons in renderVehiclesAndObstacles
  }

  private renderCurveApexZebras(
    ctx: CanvasRenderingContext2D,
    stageId: AnyTrackId,
    progress: number,
    stageDist: number,
    horizonBottomY: number
  ): void {
    if (progress > 0.95) return;
    const h = this.canvasH;
    const startY = Math.max(0, Math.floor(horizonBottomY));
    const sliceH = 4;
    const drawH = sliceH + 1;
    const scrollPx = Math.floor(this.trackDistance);
    const hiBitMaxHalfW = Math.floor(CANVAS_W * 0.30); // matches calibrated 60% asphalt half-width
    const zebraW = ZEBRA_CURB_WIDTH_PX;

    for (let y = startY; y < h; y += sliceH) {
      const apexFactor = this.getRoadApexAtY(y);
      if (apexFactor <= 0.10) continue;
      const curveDir = this.getRoadCurveDirAtY(y);
      if (curveDir === 0) continue;

      const worldY = this.getWorldYAtScreenY(y);
      const sProg = this.getProgressAtScreenY(y, progress, stageDist);
      const b = getEffectiveRoadBoundsAtWorldY(
        stageId,
        worldY,
        sProg,
        this.settings.mirrorMode,
        this.effectiveSectorLevel
      );
      // Strictly OUTSIDE the asphalt lanes on the outer curb of the turn (never invading driving lanes)
      const asphaltL = Math.min(Math.floor(b.left), Math.floor(b.center - hiBitMaxHalfW));
      const asphaltR = Math.max(Math.ceil(b.right), Math.ceil(b.center + hiBitMaxHalfW));
      const zebraParity = (((scrollPx - y) % 24) + 24) % 24 < 12;
      // Right-hand turn (curveDir > 0) -> outer curb is LEFT; left-hand turn (curveDir < 0) -> outer curb is RIGHT
      const zebraX =
        curveDir > 0
          ? Math.max(0, asphaltL - zebraW)
          : Math.min(CANVAS_W - zebraW, asphaltR);

      ctx.fillStyle = zebraParity ? '#ef4444' : '#f8fafc';
      ctx.fillRect(zebraX, y, zebraW, drawH);
      // Crisp 1px border separating outer curb from asphalt edge without entering driving lanes
      ctx.fillStyle = 'rgba(9, 11, 16, 0.52)';
      ctx.fillRect(curveDir > 0 ? zebraX + zebraW : zebraX - 1, y, 1, drawH);
    }
  }

  private renderCurveWarningChevrons(
    ctx: CanvasRenderingContext2D,
    stageId: AnyTrackId,
    progress: number,
    stageDist: number,
    horizonBottomY: number
  ): void {
    if (progress > 0.94) return;
    const markers = getTrackCurveSignMarkers(stageId);
    if (markers.length === 0) return;

    const currentDist =
      this.phase === 'title' || this.phase === 'garage'
        ? this.trackDistance * METERS_PER_WORLD_PX
        : this.distanceMeters;
    const cycleDist =
      ((currentDist % TRACK_CURVE_CYCLE_METERS) + TRACK_CURVE_CYCLE_METERS) %
      TRACK_CURVE_CYCLE_METERS;
    const minVisibleY = Math.floor(horizonBottomY) + 10;
    // Keep chevrons strictly above the bottom touch control zone
    const maxVisibleY = Math.min(this.canvasH - 140, Math.floor(this.player.y) - 36);
    const hiBitHalfW = Math.ceil(CANVAS_W * 0.30);

    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      let deltaMeters = m.distanceMeters - cycleDist;
      if (deltaMeters < -TRACK_CURVE_CYCLE_METERS * 0.5) {
        deltaMeters += TRACK_CURVE_CYCLE_METERS;
      } else if (deltaMeters > TRACK_CURVE_CYCLE_METERS * 0.5) {
        deltaMeters -= TRACK_CURVE_CYCLE_METERS;
      }
      if (deltaMeters < -16 || deltaMeters > 235) continue;
      // Suppress chevrons right on top of the starting grid line
      if (currentDist + deltaMeters < 50) continue;

      const sy = Math.floor(this.player.y - deltaMeters * WORLD_PX_PER_METER);
      if (sy < minVisibleY || sy > maxVisibleY) continue;

      const b = getEffectiveRoadBoundsAtWorldY(
        stageId,
        this.getWorldYAtScreenY(sy),
        this.getProgressAtScreenY(sy, progress, stageDist),
        this.settings.mirrorMode,
        this.effectiveSectorLevel
      );
      const shoulderL = Math.min(
        Math.floor(b.left - (b.narrowed ? 18 : 0)),
        Math.floor(b.center - hiBitHalfW)
      );
      const shoulderR = Math.max(
        Math.ceil(b.right + (b.narrowed ? 18 : 0)),
        Math.ceil(b.center + hiBitHalfW)
      );
      const effectiveDir = this.settings.mirrorMode ? -m.direction : m.direction;
      const arrowCount = m.severity >= 3 ? 3 : m.severity === 2 ? 2 : 1;
      const boardW = arrowCount === 3 ? 22 : arrowCount === 2 ? 18 : 14;
      const boardH = arrowCount === 3 ? 14 : arrowCount === 2 ? 13 : 12;

      // Place chevron on the OUTSIDE shoulder pointing INTO the upcoming turn
      const sx =
        effectiveDir > 0
          ? clamp(shoulderL - boardW - 8, 2, CANVAS_W - boardW - 2)
          : clamp(shoulderR + 8, 2, CANVAS_W - boardW - 2);
      const topY = sy - (boardH >> 1);

      // Post & urgency-coded border (1 arrow = dark, 2 arrows = orange, 3 arrows = red)
      ctx.fillStyle = '#090b10';
      ctx.fillRect(sx + (boardW >> 1) - 1, topY + boardH, 2, 5);
      ctx.fillStyle = arrowCount === 3 ? '#ef4444' : arrowCount === 2 ? '#f97316' : '#090b10';
      ctx.fillRect(sx - 1, topY - 1, boardW + 2, boardH + 2);

      // High-contrast 16-bit reflective yellow plate
      ctx.fillStyle = arrowCount === 1 ? '#fde047' : '#facc15';
      ctx.fillRect(sx, topY, boardW, boardH);

      // Crisp pixel chevron arrows (1 = open/high-speed, 2 = medium, 3 = tight/chicane)
      ctx.fillStyle = '#090b10';
      const cy = topY + (boardH >> 1);
      const startX = arrowCount === 3 ? sx + 3 : arrowCount === 2 ? sx + 4 : sx + 5;
      for (let a = 0; a < arrowCount; a++) {
        const ax = startX + a * 6;
        if (effectiveDir > 0) {
          // '>' pointing right
          ctx.fillRect(ax, cy - 4, 2, 2);
          ctx.fillRect(ax + 1, cy - 2, 2, 2);
          ctx.fillRect(ax + 2, cy - 1, 2, 2);
          ctx.fillRect(ax + 1, cy + 1, 2, 2);
          ctx.fillRect(ax, cy + 3, 2, 2);
        } else {
          // '<' pointing left
          ctx.fillRect(ax + 2, cy - 4, 2, 2);
          ctx.fillRect(ax + 1, cy - 2, 2, 2);
          ctx.fillRect(ax, cy - 1, 2, 2);
          ctx.fillRect(ax + 1, cy + 1, 2, 2);
          ctx.fillRect(ax + 2, cy + 3, 2, 2);
        }
      }
    }

    // Advance ~220m curve warning indicator in the upper/middle third of the road (above touch buttons, never blocking top HUD)
    if (this.phase === 'playing' && currentDist >= 60) {
      findNextUpcomingCurveInto(
        UPCOMING_CURVE_SCRATCH,
        stageId,
        currentDist,
        225,
        this.settings.mirrorMode
      );
      if (UPCOMING_CURVE_SCRATCH.found && UPCOMING_CURVE_SCRATCH.direction !== 0) {
        const distToEntry = UPCOMING_CURVE_SCRATCH.distanceToEntryMeters;
        const dir = UPCOMING_CURVE_SCRATCH.direction;
        const sev = UPCOMING_CURVE_SCRATCH.severity;
        const arrowCount = sev >= 3 ? 3 : sev === 2 ? 2 : 1;

        // Upper/middle third of the road, safely below top horizon/HUD and well above bottom touch controls
        const plateY = clamp(
          Math.round(this.canvasH * 0.28),
          Math.floor(horizonBottomY) + 28,
          Math.round(this.canvasH * 0.42)
        );
        const bPlate = getEffectiveRoadBoundsAtWorldY(
          stageId,
          this.getWorldYAtScreenY(plateY),
          this.getProgressAtScreenY(plateY, progress, stageDist),
          this.settings.mirrorMode,
          this.effectiveSectorLevel
        );
        const plateShoulderL = Math.min(Math.floor(bPlate.left), Math.floor(bPlate.center - hiBitHalfW));
        const plateShoulderR = Math.max(Math.ceil(bPlate.right), Math.ceil(bPlate.center + hiBitHalfW));

        const plateW = 34;
        const plateH = 26;
        // Anchor on the outer shoulder of the upcoming curve without covering the driving lanes or top HUD
        const plateX =
          dir > 0
            ? clamp(plateShoulderL - plateW - 4, 4, CANVAS_W - plateW - 4)
            : clamp(plateShoulderR + 4, 4, CANVAS_W - plateW - 4);
        const pulseBorder =
          sev >= 2 && distToEntry <= 110 && Math.floor(this.animTime * 10) % 2 === 0;

        // Compact 16-bit reflective warning sign with dark outline + urgency border
        ctx.fillStyle = '#090b10';
        ctx.fillRect(plateX - 2, plateY - 2, plateW + 4, plateH + 4);
        ctx.fillStyle =
          pulseBorder || sev >= 3 ? '#ef4444' : sev === 2 ? '#f97316' : '#facc15';
        ctx.fillRect(plateX - 1, plateY - 1, plateW + 2, plateH + 2);

        // Top yellow chevron band
        ctx.fillStyle = '#facc15';
        ctx.fillRect(plateX, plateY, plateW, 14);
        // Bottom dark distance badge
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(plateX, plateY + 14, plateW, plateH - 14);

        // Draw 1 / 2 / 3 crisp pixel arrows pointing into the turn
        ctx.fillStyle = '#090b10';
        const arrowCy = plateY + 7;
        const totalArrowSpan = arrowCount * 6 - 1;
        const arrowStartX = plateX + ((plateW - totalArrowSpan) >> 1);
        for (let a = 0; a < arrowCount; a++) {
          const ax = arrowStartX + a * 6;
          if (dir > 0) {
            ctx.fillRect(ax, arrowCy - 4, 2, 2);
            ctx.fillRect(ax + 1, arrowCy - 2, 2, 2);
            ctx.fillRect(ax + 2, arrowCy - 1, 2, 2);
            ctx.fillRect(ax + 1, arrowCy + 1, 2, 2);
            ctx.fillRect(ax, arrowCy + 3, 2, 2);
          } else {
            ctx.fillRect(ax + 2, arrowCy - 4, 2, 2);
            ctx.fillRect(ax + 1, arrowCy - 2, 2, 2);
            ctx.fillRect(ax, arrowCy - 1, 2, 2);
            ctx.fillRect(ax + 1, arrowCy + 1, 2, 2);
            ctx.fillRect(ax + 2, arrowCy + 3, 2, 2);
          }
        }

        // Static pre-allocated distance label & font (zero per-frame allocation)
        const labelIdx = clamp(Math.round(distToEntry / 10), 0, CURVE_DIST_LABELS.length - 1);
        const distLabel = CURVE_DIST_LABELS[labelIdx];
        ctx.save();
        ctx.fillStyle = sev >= 3 ? '#fca5a5' : '#fef08a';
        ctx.font = CURVE_PLATE_FONT;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(distLabel, plateX + (plateW >> 1), plateY + 20);
        ctx.restore();
      }
    }
  }

  private renderTunnelLighting(ctx: CanvasRenderingContext2D, progress: number): void {
    const trackId = this.activeTrackId;
    const step = 96;
    const scrollOff = Math.floor(this.trackDistance) % step;
    for (let y = -step; y < this.canvasH + step; y += step) {
      const ly = Math.floor(y + scrollOff);
      const b = getEffectiveRoadBoundsAtWorldY(
        trackId,
        this.getWorldYAtScreenY(ly + 10),
        this.getProgressAtScreenY(ly + 10, progress, this.getEffectiveStageDistance()),
        this.settings.mirrorMode,
        this.effectiveSectorLevel
      );
      const glowW = Math.floor(b.right - b.left);
      // Warm orange sodium-vapor glow band aligned cleanly with curved tunnel road & vehicles
      ctx.fillStyle = 'rgba(249, 115, 22, 0.14)';
      ctx.fillRect(Math.floor(b.left), ly, glowW, 27);
      ctx.fillStyle = 'rgba(253, 186, 116, 0.19)';
      ctx.fillRect(Math.floor(b.left + 32), ly + 8, Math.max(20, glowW - 64), 11);
      // Orange ceiling/wall lamp fixtures on tunnel walls
      ctx.fillStyle = '#fdba74';
      ctx.fillRect(Math.max(2, Math.floor(b.left - 12)), ly + 8, 8, 6);
      ctx.fillRect(Math.min(CANVAS_W - 10, Math.floor(b.right + 4)), ly + 8, 8, 6);
    }
  }

  private renderStartFinishStrip(
    ctx: CanvasRenderingContext2D,
    y: number,
    roadL: number,
    roadR: number
  ): void {
    const sq = 8;
    const startX = Math.floor(roadL);
    const endX = Math.floor(roadR);
    for (let row = 0; row < 2; row++) {
      for (let x = startX; x < endX; x += sq) {
        const white = (Math.floor((x - startX) / sq) + row) % 2 === 0;
        ctx.fillStyle = white ? '#f8fafc' : '#0f172a';
        ctx.fillRect(x, y + row * sq, Math.min(sq, endX - x), sq + 1);
      }
    }
  }

  private renderStartFinishArch(
    ctx: CanvasRenderingContext2D,
    y: number,
    roadL: number,
    roadR: number,
    label: string
  ): void {
    const startX = Math.floor(roadL);
    const endX = Math.floor(roadR);
    ctx.fillStyle = '#475569';
    ctx.fillRect(startX - 4, y - 16, 4, 24);
    ctx.fillRect(endX, y - 16, 4, 24);
    ctx.fillStyle = label === 'LARGADA' ? '#15803d' : '#b91c1c';
    ctx.fillRect(startX, y - 18, endX - startX, 11);
    ctx.fillStyle = '#f8fafc';
    ctx.font = formatCanvasFont(9, true);
    ctx.textAlign = 'center';
    ctx.fillText(label, Math.floor((startX + endX) / 2), y - 10);
  }

  private renderMilestoneShadows(
    ctx: CanvasRenderingContext2D,
    stageId: AnyTrackId,
    progress: number,
    stageDistanceMeters: number
  ): void {
    const pxPerProgress = stageDistanceMeters * WORLD_PX_PER_METER;
    // Checkpoint Portal or 25%/50%/75% gantry shadows
    if (this.settings.mode !== 'endless') {
      const useCheckpoints =
        isCheckpointTimerMode(this.settings.mode, isBonusTrackId(stageId)) &&
        this.checkpointPositions.length > 0;
      const markers = useCheckpoints ? this.checkpointPositions : [0.25, 0.5, 0.75];
      for (const m of markers) {
        const gy = Math.floor(this.player.y - (m - progress) * pxPerProgress);
        if (gy > -36 && gy < this.canvasH + 36) {
          const gProg = this.getProgressAtScreenY(gy + 16, progress, stageDistanceMeters);
          const gb = getEffectiveRoadBoundsAtWorldY(
            stageId,
            this.getWorldYAtScreenY(gy + 16),
            gProg,
            this.settings.mirrorMode,
            this.effectiveSectorLevel
          );
          ctx.fillStyle = useCheckpoints ? 'rgba(6, 78, 59, 0.36)' : 'rgba(9, 11, 16, 0.34)';
          ctx.fillRect(Math.floor(gb.left), gy + 14, Math.floor(gb.right - gb.left), 12);
          if (useCheckpoints) {
            ctx.fillStyle = 'rgba(34, 211, 238, 0.42)';
            ctx.fillRect(Math.floor(gb.left), gy + 6, Math.floor(gb.right - gb.left), 3);
          }
        }
      }
    }

    // Giant sector/stage transition viaduct shadow (approaching 100% and crossing past)
    const hasTransitionPortal =
      !isBonusTrackId(stageId) &&
      (this.settings.mode === 'endless' ||
        (this.settings.mode === 'arcade' && !isFinalCampaignStage(stageId)));
    if (hasTransitionPortal && progress > 0.9) {
      const py = Math.floor(this.player.y - (1 - progress) * pxPerProgress);
      if (py > -56 && py < this.canvasH + 56) {
        const pb = getEffectiveRoadBoundsAtWorldY(
          stageId,
          this.getWorldYAtScreenY(py + 20),
          this.getProgressAtScreenY(py + 20, progress, stageDistanceMeters),
          this.settings.mirrorMode,
          this.effectiveSectorLevel
        );
        ctx.fillStyle = 'rgba(9, 11, 16, 0.52)';
        ctx.fillRect(Math.floor(pb.left), py + 14, Math.floor(pb.right - pb.left), 26);
      }
    }
    if (this.crossingPortalY !== null) {
      const cy = Math.floor(this.crossingPortalY);
      const cb = getEffectiveRoadBoundsAtWorldY(
        stageId,
        this.getWorldYAtScreenY(cy + 20),
        this.getProgressAtScreenY(cy + 20, progress, stageDistanceMeters),
        this.settings.mirrorMode,
        this.effectiveSectorLevel
      );
      ctx.fillStyle = 'rgba(9, 11, 16, 0.52)';
      ctx.fillRect(Math.floor(cb.left), cy + 14, Math.floor(cb.right - cb.left), 26);
    }

    // Stage 1 highway overpass viaduct shadows (cast on asphalt BEFORE traffic & lines)
    if (stageId === 1) {
      for (const ov of [0.16, 0.42, 0.72]) {
        const oy = Math.floor(this.player.y - (ov - progress) * pxPerProgress);
        if (oy > -48 && oy < this.canvasH + 48) {
          const oProg = this.getProgressAtScreenY(oy + 22, progress, stageDistanceMeters);
          const ob = getEffectiveRoadBoundsAtWorldY(
            stageId,
            this.getWorldYAtScreenY(oy + 22),
            oProg,
            this.settings.mirrorMode,
            this.effectiveSectorLevel
          );
          ctx.fillStyle = 'rgba(9, 11, 16, 0.5)';
          ctx.fillRect(Math.floor(ob.left), oy + 16, Math.floor(ob.right - ob.left), 26);
        }
      }
    }
  }

  private renderTransitionViaduct(
    ctx: CanvasRenderingContext2D,
    y: number,
    roadL: number,
    roadR: number,
    roadCenter: number,
    label: string
  ): void {
    const blink = Math.floor(this.animTime * 8) % 2 === 0;
    // Projected +4px X, +5px Y drop shadow beneath elevated viaduct deck & abutments
    ctx.fillStyle = 'rgba(4, 6, 12, 0.44)';
    ctx.fillRect(Math.floor(roadL - 16) + DROP_SHADOW_OFFSET_X, y - 20 + DROP_SHADOW_OFFSET_Y, 12, 42);
    ctx.fillRect(Math.floor(roadR + 4) + DROP_SHADOW_OFFSET_X, y - 20 + DROP_SHADOW_OFFSET_Y, 12, 42);
    ctx.fillRect(-48, y - 20 + DROP_SHADOW_OFFSET_Y, CANVAS_W + 96, 38);

    // Heavy concrete abutment pillars flanking the road
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(Math.floor(roadL - 16), y - 20, 12, 42);
    ctx.fillRect(Math.floor(roadR + 4), y - 20, 12, 42);
    ctx.fillStyle = '#475569';
    ctx.fillRect(Math.floor(roadL - 14), y - 18, 8, 36);
    ctx.fillRect(Math.floor(roadR + 6), y - 18, 8, 36);

    // Full-width elevated highway viaduct deck + steel girder truss crossing ABOVE cars
    ctx.fillStyle = '#090b10';
    ctx.fillRect(-48, y + 14, CANVAS_W + 96, 4);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-48, y - 20, CANVAS_W + 96, 34);
    ctx.fillStyle = '#64748b';
    ctx.fillRect(-48, y - 20, CANVAS_W + 96, 3);
    ctx.fillRect(-48, y + 11, CANVAS_W + 96, 3);
    ctx.fillStyle = '#334155';
    ctx.fillRect(-48, y - 15, CANVAS_W + 96, 24);
    // Viaduct highway deck yellow lane dashes
    ctx.fillStyle = '#facc15';
    for (let dx = -42; dx < CANVAS_W + 48; dx += 22) {
      ctx.fillRect(dx, y - 4, 11, 2);
    }

    // Giant overhead directional sign panel centered over the highway
    const signW = 112;
    const signX = Math.floor(roadCenter - signW / 2);
    ctx.fillStyle = '#090b10';
    ctx.fillRect(signX - 2, y - 17, signW + 4, 22);
    ctx.fillStyle = '#064e3b';
    ctx.fillRect(signX, y - 15, signW, 18);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1;
    ctx.strokeRect(signX + 1, y - 14, signW - 2, 16);

    // Top warning beacons on viaduct gantry
    ctx.fillStyle = blink ? '#38bdf8' : '#facc15';
    ctx.fillRect(signX + 4, y - 21, 5, 3);
    ctx.fillRect(signX + signW - 9, y - 21, 5, 3);

    ctx.fillStyle = '#f8fafc';
    ctx.font = formatCanvasFont(9, true);
    ctx.textAlign = 'center';
    ctx.fillText(label, Math.floor(roadCenter), y - 3);
  }

  private renderOverheadLandmarks(
    ctx: CanvasRenderingContext2D,
    stageId: AnyTrackId,
    progress: number,
    stageDistanceMeters: number
  ): void {
    const pxPerProgress = stageDistanceMeters * WORLD_PX_PER_METER;
    const isBonus = isBonusTrackId(stageId);

    // LARGADA & final CHEGADA overhead arches (drawn cleanly above vehicles)
    if (this.settings.mode !== 'endless' && this.sectorCount === 1 && progress < 0.04) {
      const startY = this.player.y + progress * pxPerProgress - 24;
      if (startY > -40 && startY < this.canvasH + 40) {
        const sProg = this.getProgressAtScreenY(startY, progress, stageDistanceMeters);
        const sb = getEffectiveRoadBoundsAtWorldY(
          stageId,
          this.getWorldYAtScreenY(startY),
          sProg,
          this.settings.mirrorMode,
          this.effectiveSectorLevel
        );
        this.renderStartFinishArch(ctx, Math.floor(startY), sb.left, sb.right, 'LARGADA');
      }
    }
    if (
      (isBonus ||
        this.settings.mode === 'takedown' ||
        (this.settings.mode === 'arcade' && !isBonus && isFinalCampaignStage(stageId))) &&
      progress > 0.94
    ) {
      const finishY = this.player.y - (1 - progress) * pxPerProgress;
      if (finishY > -40 && finishY < this.canvasH + 40) {
        const fProg = this.getProgressAtScreenY(finishY, progress, stageDistanceMeters);
        const fb = getEffectiveRoadBoundsAtWorldY(
          stageId,
          this.getWorldYAtScreenY(finishY),
          fProg,
          this.settings.mirrorMode,
          this.effectiveSectorLevel
        );
        this.renderStartFinishArch(ctx, Math.floor(finishY), fb.left, fb.right, 'CHEGADA');
      }
    }

    // Giant continuous transition viaduct when hitting 100% of a sector/stage (Endless or Campaign Acts I..V)
    const hasTransitionPortal =
      !isBonus &&
      (this.settings.mode === 'endless' ||
        (this.settings.mode === 'arcade' && !isFinalCampaignStage(stageId)));
    if (hasTransitionPortal && progress > 0.9) {
      const finishY = Math.floor(this.player.y - (1 - progress) * pxPerProgress);
      if (finishY > -56 && finishY < this.canvasH + 56) {
        const fb = getEffectiveRoadBoundsAtWorldY(
          stageId,
          this.getWorldYAtScreenY(finishY),
          this.getProgressAtScreenY(finishY, progress, stageDistanceMeters),
          this.settings.mirrorMode,
          this.effectiveSectorLevel
        );
        const nextNum =
          this.settings.mode === 'endless'
            ? this.sectorCount + 1
            : Math.min(STAGE_ORDER.length, getCampaignOrder(stageId) + 1);
        const label = `SETOR ${String(nextNum).padStart(2, '0')} >>`;
        this.renderTransitionViaduct(ctx, finishY, fb.left, fb.right, fb.center, label);
      }
    }
    if (this.biomePortalTransition && this.biomePortalTransition.portalVisible) {
      const by = Math.floor(this.biomePortalTransition.portalY);
      const bb = getEffectiveRoadBoundsAtWorldY(
        stageId,
        this.getWorldYAtScreenY(by),
        this.getProgressAtScreenY(by, progress, stageDistanceMeters),
        this.settings.mirrorMode,
        this.effectiveSectorLevel
      );
      renderBiomeTransitionPortal(
        ctx,
        this.biomePortalTransition,
        bb.left,
        bb.right,
        bb.center,
        this.animTime,
        formatCanvasFont
      );
    }
    if (this.crossingPortalY !== null) {
      const cy = Math.floor(this.crossingPortalY);
      const cb = getEffectiveRoadBoundsAtWorldY(
        stageId,
        this.getWorldYAtScreenY(cy),
        this.getProgressAtScreenY(cy, progress, stageDistanceMeters),
        this.settings.mirrorMode,
        this.effectiveSectorLevel
      );
      this.renderTransitionViaduct(
        ctx,
        cy,
        cb.left,
        cb.right,
        cb.center,
        `${this.crossingPortalLabel} >>`
      );
    }

    // Overhead glowing CHECKPOINT Portals (Campaign/Takedown) or steel truss gantries (25%, 50%, 75%)
    if (this.settings.mode !== 'endless') {
      const useCheckpoints =
        isCheckpointTimerMode(this.settings.mode, isBonusTrackId(stageId)) &&
        this.checkpointPositions.length > 0;
      const markers = useCheckpoints ? this.checkpointPositions : [0.25, 0.5, 0.75];
      const blink = Math.floor(this.animTime * 10) % 2 === 0;
      for (let idx = 0; idx < markers.length; idx++) {
        const m = markers[idx];
        const gy = Math.floor(this.player.y - (m - progress) * pxPerProgress);
        if (gy > -40 && gy < this.canvasH + 40) {
          const gProg = this.getProgressAtScreenY(gy, progress, stageDistanceMeters);
          const gb = getEffectiveRoadBoundsAtWorldY(
            stageId,
            this.getWorldYAtScreenY(gy),
            gProg,
            this.settings.mirrorMode,
            this.effectiveSectorLevel
          );
          const left = Math.floor(gb.left - 8);
          const right = Math.floor(gb.right + 8);
          const width = right - left;

          // Support pillars
          ctx.fillStyle = useCheckpoints ? '#0f172a' : '#334155';
          ctx.fillRect(left, gy - 8, 6, 22);
          ctx.fillRect(right - 6, gy - 8, 6, 22);
          if (useCheckpoints) {
            ctx.fillStyle = blink ? '#22d3ee' : '#fde047';
            ctx.fillRect(left + 1, gy - 6, 4, 16);
            ctx.fillRect(right - 5, gy - 6, 4, 16);
          }

          // Steel truss crossbar
          ctx.fillStyle = useCheckpoints ? '#1e293b' : '#64748b';
          ctx.fillRect(left, gy - 12, width, 6);
          ctx.fillStyle = useCheckpoints ? '#38bdf8' : '#94a3b8';
          ctx.fillRect(left + 2, gy - 11, width - 4, 2);
          for (let tx = left + 8; tx < right - 8; tx += 12) {
            ctx.fillStyle = useCheckpoints ? '#090b10' : '#1e293b';
            ctx.fillRect(tx, gy - 11, 4, 4);
          }

          if (useCheckpoints) {
            const signW = 92;
            const sx = Math.floor(gb.center - signW / 2);
            // Neon cyan/amber glow halo around CHECKPOINT portal sign
            ctx.fillStyle = blink ? 'rgba(34, 211, 238, 0.28)' : 'rgba(250, 204, 21, 0.24)';
            ctx.fillRect(sx - 4, gy - 20, signW + 8, 20);
            ctx.fillStyle = '#090b10';
            ctx.fillRect(sx, gy - 17, signW, 14);
            ctx.strokeStyle = blink ? '#22d3ee' : '#fde047';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(sx, gy - 17, signW, 14);
            // Flashing corner beacons
            ctx.fillStyle = blink ? '#fde047' : '#22d3ee';
            ctx.fillRect(sx + 2, gy - 20, 6, 3);
            ctx.fillRect(sx + signW - 8, gy - 20, 6, 3);
            ctx.fillStyle = blink ? '#e0f2fe' : '#fef08a';
            ctx.font = formatCanvasFont(9, true);
            ctx.textAlign = 'center';
            ctx.fillText('CHECKPOINT', Math.floor(gb.center), gy - 7);
          } else {
            // Green highway directional sign panel
            const signW = 72;
            const sx = Math.floor(gb.center - signW / 2);
            ctx.fillStyle = '#064e3b';
            ctx.fillRect(sx, gy - 16, signW, 13);
            ctx.strokeStyle = '#e2e8f0';
            ctx.lineWidth = 1;
            ctx.strokeRect(sx, gy - 16, signW, 13);
            ctx.fillStyle = '#f8fafc';
            ctx.font = formatCanvasFont(8, true);
            ctx.textAlign = 'center';
            ctx.fillText(`${Math.round(m * 100)}% ROTA`, Math.floor(gb.center), gy - 7);
          }
        }
      }
    }

    // Stage 1 concrete highway overpasses crossing ABOVE the road, lane stripes, and vehicles
    if (stageId === 1) {
      const overpassPositions = [0.16, 0.42, 0.72];
      for (let idx = 0; idx < overpassPositions.length; idx++) {
        const ov = overpassPositions[idx];
        const oy = Math.floor(this.player.y - (ov - progress) * pxPerProgress);
        if (oy > -52 && oy < this.canvasH + 52) {
          const oProg = this.getProgressAtScreenY(oy, progress, stageDistanceMeters);
          const ob = getEffectiveRoadBoundsAtWorldY(
            stageId,
            this.getWorldYAtScreenY(oy),
            oProg,
            this.settings.mirrorMode,
            this.effectiveSectorLevel
          );
          // Projected +4px X, +5px Y drop shadow beneath overpass deck & abutments
          ctx.fillStyle = 'rgba(4, 6, 12, 0.42)';
          ctx.fillRect(Math.floor(ob.left - 14) + DROP_SHADOW_OFFSET_X, oy - 16 + DROP_SHADOW_OFFSET_Y, 10, 38);
          ctx.fillRect(Math.floor(ob.right + 4) + DROP_SHADOW_OFFSET_X, oy - 16 + DROP_SHADOW_OFFSET_Y, 10, 38);
          ctx.fillRect(-48, oy - 16 + DROP_SHADOW_OFFSET_Y, CANVAS_W + 96, 34);

          // Concrete abutment pillars flanking the highway beneath the bridge
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(Math.floor(ob.left - 14), oy - 16, 10, 38);
          ctx.fillRect(Math.floor(ob.right + 4), oy - 16, 10, 38);
          // Opaque concrete overpass deck + asphalt top + parapets + yellow deck dashes
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(-48, oy + 14, CANVAS_W + 96, 4);
          ctx.fillStyle = '#334155';
          ctx.fillRect(-48, oy - 16, CANVAS_W + 96, 30);
          ctx.fillStyle = '#94a3b8';
          ctx.fillRect(-48, oy - 16, CANVAS_W + 96, 3);
          ctx.fillRect(-48, oy + 11, CANVAS_W + 96, 3);
          ctx.fillStyle = '#64748b';
          ctx.fillRect(-48, oy - 13, CANVAS_W + 96, 2);
          ctx.fillRect(-48, oy + 9, CANVAS_W + 96, 2);
          ctx.fillStyle = '#facc15';
          for (let dx = -40; dx < CANVAS_W + 48; dx += 24) {
            ctx.fillRect(dx, oy - 2, 12, 2);
          }

          // Cross-traffic silhouettes gliding laterally across the overpass deck above the highway
          const crossX1 = ((Math.round(this.animTime * 95) + idx * 110) % (CANVAS_W + 40)) - 20;
          const crossX2 = CANVAS_W - (((Math.round(this.animTime * 78) + idx * 145) % (CANVAS_W + 40)) - 20);
          ctx.fillStyle = '#090b10';
          ctx.fillRect(crossX1, oy - 10, 16, 6);
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(crossX1 + 14, oy - 9, 2, 4);
          ctx.fillStyle = '#ef4444';
          ctx.fillRect(crossX1, oy - 9, 2, 4);

          ctx.fillStyle = '#1e293b';
          ctx.fillRect(crossX2, oy + 2, 18, 6);
          ctx.fillStyle = '#fde047';
          ctx.fillRect(crossX2, oy + 3, 2, 4);
          ctx.fillStyle = '#ef4444';
          ctx.fillRect(crossX2 + 16, oy + 3, 2, 4);
        }
      }
    }
  }

  private renderWetRoadReflections(ctx: CanvasRenderingContext2D): void {
    if (this.player.crashTimer <= 0) {
      ctx.fillStyle = 'rgba(254, 240, 138, 0.14)';
      ctx.beginPath();
      ctx.moveTo(this.player.x - 6, this.player.y - 16);
      ctx.lineTo(this.player.x - 24, this.player.y - 110);
      ctx.lineTo(this.player.x + 24, this.player.y - 110);
      ctx.lineTo(this.player.x + 6, this.player.y - 16);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(239, 68, 68, 0.2)';
    for (let i = 0; i < this.traffic.length; i++) {
      const car = this.traffic[i];
      ctx.fillRect(Math.round(car.x - 8), Math.round(car.y + car.height / 2), 5, 11);
      ctx.fillRect(Math.round(car.x + 3), Math.round(car.y + car.height / 2), 5, 11);
    }
  }

  private renderNeonRoadGlow(ctx: CanvasRenderingContext2D, progress: number): void {
    const trackId = this.activeTrackId;
    const spacing = 96;
    const scrollPx = Math.floor(this.trackDistance);
    const scrollOffset = scrollPx % spacing;
    const baseTileIdx = Math.floor(scrollPx / spacing);
    const glows = ['rgba(236, 72, 153, 0.14)', 'rgba(34, 211, 238, 0.14)', 'rgba(250, 204, 21, 0.12)'];

    for (let k = 0, y = -spacing; y < this.canvasH + spacing; k++, y += spacing) {
      const py = Math.floor(y + scrollOffset);
      const tileId = ((baseTileIdx - k) % 12 + 12) % 12;
      const pProg = this.getProgressAtScreenY(py, progress, this.getEffectiveStageDistance());
      const b = getEffectiveRoadBoundsAtWorldY(
        trackId,
        this.getWorldYAtScreenY(py),
        pProg,
        this.settings.mirrorMode,
        this.effectiveSectorLevel
      );
      ctx.fillStyle = glows[tileId % glows.length];
      ctx.fillRect(Math.floor(b.left + 2), py + 6, 44, 20);
      ctx.fillStyle = glows[(tileId + 1) % glows.length];
      ctx.fillRect(Math.floor(b.right - 46), py + 48, 44, 20);
    }
  }

  private renderFinalHelicopter(ctx: CanvasRenderingContext2D): void {
    const hx = Math.round(ROAD_CENTER_X + Math.sin(this.animTime * 0.85) * 62);
    const hy = Math.round(
      Math.max(this.getHorizonTopY() + HORIZON_HEIGHT_PX + 24, 92) +
        Math.cos(this.animTime * 1.2) * 12 +
        this.finalHeliRetreatY
    );
    if (hy < -32) return;
    const sweepX = Math.round(ROAD_CENTER_X + Math.sin(this.animTime * 1.9) * 86);
    const sweepY = Math.round(this.player.y - 34 + Math.sin(this.animTime * 2.5) * 28);

    // Sweeping spotlight beam across the highway
    ctx.save();
    ctx.fillStyle = 'rgba(254, 249, 195, 0.14)';
    ctx.beginPath();
    ctx.moveTo(hx - 4, hy + 6);
    ctx.lineTo(sweepX - 38, sweepY);
    ctx.lineTo(sweepX + 38, sweepY);
    ctx.lineTo(hx + 4, hy + 6);
    ctx.closePath();
    ctx.fill();

    // Spotlight oval pool on asphalt
    ctx.fillStyle = 'rgba(254, 240, 138, 0.2)';
    ctx.beginPath();
    ctx.ellipse(sweepX, sweepY, 34, 18, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.drawImage(
      this.sprites.helicopter,
      Math.round(hx - this.sprites.helicopter.width / 2),
      Math.round(hy - this.sprites.helicopter.height / 2)
    );
  }

  private drawVehicleDropShadow(
    _ctx: CanvasRenderingContext2D,
    _w: number,
    _h: number
  ): void {
    // Camada 2 de sombras projetadas agora é renderizada centralizadamente no Gancho 4 de renderer.ts
  }

  private drawWhiteSpriteFlashOverlay(
    ctx: CanvasRenderingContext2D,
    sprite: HTMLCanvasElement,
    drawW: number,
    drawH: number,
    alpha: number
  ): void {
    const a = clamp(alpha, 0, 1);
    if (a <= 0.02 || typeof document === 'undefined') return;
    const w = Math.max(1, Math.round(drawW));
    const h = Math.max(1, Math.round(drawH));
    if (!this.whiteFlashScratchCanvas) {
      this.whiteFlashScratchCanvas = document.createElement('canvas');
      this.whiteFlashScratchCtx = this.whiteFlashScratchCanvas.getContext('2d');
    }
    const scratch = this.whiteFlashScratchCanvas;
    const sCtx = this.whiteFlashScratchCtx;
    if (!scratch || !sCtx) return;
    if (scratch.width < w) scratch.width = w;
    if (scratch.height < h) scratch.height = h;
    sCtx.save();
    sCtx.globalCompositeOperation = 'source-over';
    sCtx.clearRect(0, 0, w, h);
    sCtx.drawImage(sprite, 0, 0, w, h);
    sCtx.globalCompositeOperation = 'source-in';
    sCtx.fillStyle = '#ffffff';
    sCtx.fillRect(0, 0, w, h);
    sCtx.restore();

    ctx.save();
    ctx.globalAlpha = a;
    ctx.drawImage(scratch, 0, 0, w, h, Math.round(-drawW / 2), Math.round(-drawH / 2), drawW, drawH);
    ctx.restore();
  }

  private triggerNemesisTakedownKo(
    crashX = this.nemesis.x,
    crashY = this.nemesis.y,
    causeHint?: TakedownFlavor
  ): void {
    if (this.nemesis.isNeutralized) return;
    const campaignCfg = getCampaignBalanceConfig(this.settings.mode);
    this.nemesis.hp = 0;
    this.nemesis.isNeutralized = true;
    this.nemesis.phase = 'done';
    this.nemesis.vx = 0;
    this.nemesis.vy = 0;
    this.nemesis.sideRamTelegraphTimer = 0;
    this.nemesis.sideRamLungeTimer = 0;
    this.nemesis.bumpFlashTimer = 0.24;

    this.registerChaosEvent('rival_takedown');
    const koSpinDir: -1 | 1 = (crashX >= this.player.x ? 1 : -1) as -1 | 1;
    this.nemesisKoSpinTimer = 1.35;
    this.nemesisKoSpinDir = koSpinDir;
    this.nemesisKoSpinAngle = 0;
    this.nemesisKoX = crashX;
    this.nemesisKoY = crashY;
    this.nemesisKoRoadOffsetX = this.nemesis.roadOffsetX;
    this.nemesisKoVx = koSpinDir * 145;
    this.nemesisKoSpeedKmh = Math.max(95, this.nemesisDuelSpeedKmh * 0.65);

    const nemFlavor =
      causeHint ??
      classifyTakedownFlavor({
        causeHint: this.nemesis.lastTakedownCause,
        hitPlayerRecentlyTimer: this.nemesis.hitPlayerRecentlyTimer,
      });
    const nemMeta = this.formatNamedTakedownBanner(nemFlavor, 'NÊMESIS');
    this.player.nos = clamp(this.player.nos + Math.max(TAKEDOWN_NITRO_BONUS, 100), 0, 100);
    this.pendingStatsNemesesDefeated += 1;
    this.pendingStatsTakedowns += 1;
    if (this.settings.bonusTrackId) {
      this.evaluateAndPersistUnlocks({
        defeatedSpecialBossTrackId: this.settings.bonusTrackId,
      });
    }
    const nemHeal = this.applyPlayerRecovery(campaignCfg.nemesisKoHealHp, { auraDuration: 0.9 });
    this.score += NEMESIS_BONUS_POINTS + nemMeta.bonusPoints;
    this.highScore = Math.max(this.highScore, Math.floor(this.score));
    this.audio.playHeavyImpact(1.4);
    this.audio.playExplosion();
    this.audio.playRepairPickup(true);
    this.triggerArcadeVehicleExplosion(crashX, crashY, 1.25);
    triggerHaptic([90, 40, 140]);
    this.addFloatingText(
      crashX,
      crashY - 26,
      nemFlavor ? nemMeta.floating : `TAKEDOWN NÊMESIS! +${NEMESIS_BONUS_POINTS} · NOS 100%`,
      '#facc15'
    );
    this.addFloatingText(
      this.player.x,
      this.player.y - 45,
      nemHeal > 0
        ? `NÊMESIS NEUTRALIZADO! +${campaignCfg.nemesisKoHealHp} HP`
        : 'NÊMESIS NEUTRALIZADO! +NOS 100%',
      '#00ff88'
    );
    this.syncTheRunRealGridRank();
  }

  private applyNemesisHpDamage(
    rawDamage: number,
    opts?: { cause?: TakedownFlavor; crashX?: number; crashY?: number }
  ): { applied: number; koTriggered: boolean } {
    if (this.nemesis.isNeutralized || (this.nemesis.phase !== 'duel' && this.nemesis.phase !== 'exiting')) {
      return { applied: 0, koTriggered: false };
    }
    const maxHp = Math.max(950, this.nemesis.maxHp ?? 950);
    const prevHp = Math.max(0, this.nemesis.hp ?? maxHp);
    if (prevHp <= 0) {
      this.triggerNemesisTakedownKo(
        opts?.crashX ?? this.nemesis.x,
        opts?.crashY ?? this.nemesis.y,
        opts?.cause
      );
      return { applied: 0, koTriggered: true };
    }
    const dmg = Math.max(0, Math.round(rawDamage));
    this.nemesis.maxHp = maxHp;
    this.nemesis.hp = Math.max(0, prevHp - dmg);
    // Checagem imediata (<= 0) ANTES de qualquer cooldown
    if (this.nemesis.hp <= 0 && !this.nemesis.isNeutralized) {
      this.triggerNemesisTakedownKo(
        opts?.crashX ?? this.nemesis.x,
        opts?.crashY ?? this.nemesis.y,
        opts?.cause
      );
      return { applied: dmg, koTriggered: true };
    }
    return { applied: dmg, koTriggered: false };
  }

  private applyRivalBossHpDamage(rawDamage: number): boolean {
    if (!this.rival || this.rival.isNeutralized || this.rival.destroyed) return true;
    const dmg = Math.max(0, rawDamage);
    this.rival.hp = Math.max(0, this.rival.hp - dmg);
    // Checagem imediata (<= 0) ANTES de qualquer cooldown
    if (this.rival.hp <= 0 && !this.rival.isNeutralized) {
      this.triggerRivalBossTakedownKo();
      return true;
    }
    return false;
  }

  private triggerRivalBossTakedownKo(): void {
    if (!this.rival || this.rival.isNeutralized || this.rival.destroyed) return;
    this.rival.hp = 0;
    this.rival.isNeutralized = true;
    this.rival.destroyed = true;
    this.rival.doorBangLungeTimer = 0;
    this.rival.revengeShuntActive = false;
    this.rivalDefeatedTimer = 1.35;
    this.rival.spinDir = this.rival.spinDir || (this.rival.x >= this.player.x ? 1 : -1);
    this.rival.spinAngle = this.rival.spinAngle ?? 0;
    this.rival.lateralVx =
      Math.abs(this.rival.lateralVx ?? 0) > 25 ? this.rival.lateralVx : this.rival.spinDir * 135;
    this.takedownVictoryKind = 'ko';
    this.pendingStatsRivalsDefeated += 1;
    this.pendingStatsTakedowns += 1;
    const flavor = classifyTakedownFlavor({
      causeHint: this.rival.lastTakedownCause,
      spinTimer: this.rival.spinTimer,
      hitPlayerRecentlyTimer: this.rival.hitPlayerRecentlyTimer,
      revengeTimer: this.rival.revengeTimer,
    });
    const meta = this.formatNamedTakedownBanner(flavor, 'RIVAL');
    this.player.nos = clamp(this.player.nos + TAKEDOWN_NITRO_BONUS, 0, 100);
    this.score += RIVAL_TAKEDOWN_BONUS_POINTS + meta.bonusPoints;
    this.highScore = Math.max(this.highScore, Math.floor(this.score));
    this.audio.playHeavyImpact(1.4);
    this.audio.playExplosion();
    this.triggerArcadeVehicleExplosion(this.rival.x, this.rival.y, 1.25);
    triggerHaptic([90, 40, 140]);
    this.addFloatingText(this.rival.x, this.rival.y - 28, meta.floating, '#4ade80');
  }

  private syncFleetSpritesFromShared(): void {
    if (sharedFleetSheets[1]) this.fleetSprites.sheet1 = sharedFleetSheets[1];
    if (sharedFleetSheets[2]) this.fleetSprites.sheet2 = sharedFleetSheets[2];
    if (sharedFleetSheets[3]) this.fleetSprites.sheet3 = sharedFleetSheets[3];
    if (sharedFleetSheets[4]) this.fleetSprites.sheet4 = sharedFleetSheets[4];
    const s5 = sharedFleetSheets[5];
    if (s5 && s5.length >= 8) {
      this.fleetSprites.sheet5 = {
        greenTuned: s5[0],
        whiteOffroadSuv: s5[1],
        redSportMoto: s5[2],
        policeMoto: s5[3],
        blackChopper: s5[4],
        orangeSupercar: s5[5],
        blackCoupe: s5[6],
        whiteInterceptor: s5[7],
      };
    }
    if (sharedFleetSheets[6]) this.fleetSprites.sheet6 = sharedFleetSheets[6];
  }

  private loadFleetSprites(): void {
    if (typeof Image === 'undefined' || typeof document === 'undefined') return;
    if (this.unsubscribeSharedFleet) {
      this.unsubscribeSharedFleet();
    }
    this.unsubscribeSharedFleet = subscribeSharedFleetSprites(() => {
      this.syncFleetSpritesFromShared();
    });
    this.syncFleetSpritesFromShared();
  }

  private getFleetCarDrawSize(
    sprite: HTMLCanvasElement,
    targetH: number,
    minW = 24,
    maxW = 35
  ): { w: number; h: number } {
    const aspect = sprite.height > 0 ? sprite.width / sprite.height : 0.52;
    return {
      w: clamp(Math.round(targetH * aspect), minW, maxW),
      h: Math.round(targetH),
    };
  }

  private getFleetProportionalDrawSize(
    sprite: HTMLCanvasElement,
    targetH: number
  ): { w: number; h: number } {
    const h = Math.round(targetH);
    const aspect = sprite.height > 0 ? sprite.width / sprite.height : 0.45;
    return {
      w: Math.max(10, Math.round(h * aspect)),
      h,
    };
  }

  private getPlayerFleetSprite(carId?: string): HTMLCanvasElement | null {
    const targetCarId = (carId ?? this.settings.carId) as CarId;
    if (targetCarId === this.settings.carId) {
      if (this.selectedPlayerSprite.carId !== targetCarId) {
        this.selectedPlayerSprite = resolveSelectedPlayerSpriteState(
          targetCarId,
          this.settings.selectedCarSprite
        );
      }
      return getSharedFleetSpriteByCell(this.selectedPlayerSprite);
    }
    return getSharedFleetSpriteByCell(getFleetSpriteCellForCar(targetCarId));
  }

  private getNemesisFleetSprite(): HTMLCanvasElement | null {
    const candidate = this.fleetSprites.sheet6?.[1] ?? null;
    return isValidSpriteCanvas(candidate) ? candidate : null;
  }

  private getLockedNemesisFleetSprite(): HTMLCanvasElement | null {
    if (!this.lockedNemesisSpriteInitialized) {
      this.lockedNemesisSpriteInitialized = true;
      this.lockedNemesisFleetSprite = this.getNemesisFleetSprite();
    }
    return isValidSpriteCanvas(this.lockedNemesisFleetSprite) ? this.lockedNemesisFleetSprite : null;
  }

  private getRivalBossFleetSprite(stageId: number): HTMLCanvasElement | null {
    const candidates: Array<HTMLCanvasElement | undefined> = [];
    if (this.fleetSprites.sheet6) {
      candidates.push(
        this.fleetSprites.sheet6[4],
        this.fleetSprites.sheet6[2],
        this.fleetSprites.sheet6[3]
      );
    }
    if (this.fleetSprites.sheet5) {
      candidates.push(this.fleetSprites.sheet5.orangeSupercar, this.fleetSprites.sheet5.greenTuned);
    }
    if (this.fleetSprites.sheet1) {
      candidates.push(this.fleetSprites.sheet1[1], this.fleetSprites.sheet1[2]);
    }
    const pool = candidates.filter((c): c is HTMLCanvasElement => isValidSpriteCanvas(c));
    if (pool.length === 0) return null;
    return pool[Math.abs(stageId - 1) % pool.length] ?? null;
  }

  private getSportyRacerFleetPool(): HTMLCanvasElement[] {
    const s1 = this.fleetSprites.sheet1;
    const s5 = this.fleetSprites.sheet5;
    const s6 = this.fleetSprites.sheet6;
    const candidates: Array<HTMLCanvasElement | undefined> = [];
    if (s6) candidates.push(s6[2]);
    if (s1) candidates.push(s1[1]);
    if (s5) candidates.push(s5.greenTuned);
    if (s6) candidates.push(s6[3]);
    if (s1) candidates.push(s1[0]);
    if (s5) candidates.push(s5.orangeSupercar);
    if (s6) candidates.push(s6[4]);
    if (s1) candidates.push(s1[3]);
    if (s5) candidates.push(s5.blackCoupe);
    if (s1) candidates.push(s1[2], s1[4]);
    return candidates.filter((c): c is HTMLCanvasElement => isValidSpriteCanvas(c));
  }

  private getRankingRivalFleetSprite(slotIndex: number): HTMLCanvasElement | null {
    const pool = this.getSportyRacerFleetPool();
    if (pool.length === 0) return null;
    const idx = Math.abs(slotIndex * 4 + this.stageId * 3) % pool.length;
    const picked = pool[idx];
    return isValidSpriteCanvas(picked) ? picked : null;
  }

  private getTrafficFleetSprite(
    car: TrafficCar
  ): { sprite: HTMLCanvasElement; drawW: number; drawH: number; isHiBit?: boolean } | null {
    const s2 = this.fleetSprites.sheet2;
    const s3 = this.fleetSprites.sheet3;
    const s4 = this.fleetSprites.sheet4;
    const s5 = this.fleetSprites.sheet5;

    // 0. Verifica se há especificação da Tabela de Frotas Regionais (`regionalFleets.ts`)
    const regionalSpec = getRegionalVehicleSpecById(car.variant);
    if (regionalSpec) {
      // Se um sprite Hi-Bit dedicado estiver carregado e pronto em assetLoader, usa-o com exclusividade
      const dedicatedSprite = getSprite(regionalSpec.spriteKey);
      // Escala proporcional do chassi regional (ex.: Kei cars no Japão mais estreitos; SUVs/Picapes/Road Trains nos EUA/Deserto mais largos e longos; motos estreitas)
      const scaleW = clamp(regionalSpec.width / 22, 0.78, 1.18);
      const scaleH = clamp(regionalSpec.height / 36, 0.78, 1.24);
      if (
        dedicatedSprite &&
        dedicatedSprite.complete &&
        (dedicatedSprite.naturalWidth > 0 || dedicatedSprite.width > 0)
      ) {
        TRAFFIC_FLEET_ENTRY_SCRATCH.sprite = dedicatedSprite as unknown as HTMLCanvasElement;
        TRAFFIC_FLEET_ENTRY_SCRATCH.drawW = Math.round(28 * scaleW);
        TRAFFIC_FLEET_ENTRY_SCRATCH.drawH = Math.round(54 * scaleH);
        TRAFFIC_FLEET_ENTRY_SCRATCH.isHiBit = true;
        return TRAFFIC_FLEET_ENTRY_SCRATCH;
      }
      // Fallback automático para os sprites já existentes nas folhas sheet2..sheet5 aplicando a proporção regional exata
      if (regionalSpec.category === 'police') {
        if (regionalSpec.isMotorcycle || regionalSpec.policeTier === 3) {
          if (s5?.policeMoto) {
            const { w, h } = this.getFleetProportionalDrawSize(s5.policeMoto, 45);
            return { sprite: s5.policeMoto, drawW: w, drawH: h };
          }
        } else if (regionalSpec.policeTier === 4) {
          // Caveirão BOPE / SWAT Van / 4x4 Tático: chassi blindado mais largo e comprido
          const heavyPolSprite = s5?.whiteOffroadSuv ?? s5?.whiteInterceptor ?? s4?.[0];
          if (heavyPolSprite) {
            const { w, h } = this.getFleetCarDrawSize(heavyPolSprite, 64, 27, 37);
            return { sprite: heavyPolSprite, drawW: w, drawH: h };
          }
        } else if (regionalSpec.policeTier === 2) {
          if (s5?.whiteInterceptor) {
            const { w, h } = this.getFleetCarDrawSize(
              s5.whiteInterceptor,
              Math.round(57 * scaleH),
              Math.round(24 * scaleW),
              Math.round(35 * scaleW)
            );
            return { sprite: s5.whiteInterceptor, drawW: w, drawH: h };
          }
        } else if (s4?.[0]) {
          const { w, h } = this.getFleetCarDrawSize(
            s4[0],
            Math.round(55 * scaleH),
            Math.round(24 * scaleW),
            Math.round(35 * scaleW)
          );
          return { sprite: s4[0], drawW: w, drawH: h };
        }
      } else if (regionalSpec.isMotorcycle) {
        if (s5) {
          const motoSprite =
            regionalSpec.id.includes('cg') || regionalSpec.id.includes('sport')
              ? s5.redSportMoto
              : car.id % 2 === 0
                ? s5.redSportMoto
                : s5.blackChopper;
          const { w, h } = this.getFleetProportionalDrawSize(
            motoSprite,
            regionalSpec.region === 'br' ? 42 : 45
          );
          return {
            sprite: motoSprite,
            drawW: regionalSpec.region === 'br' ? Math.max(14, w - 2) : w,
            drawH: h,
          };
        }
      } else if (regionalSpec.category === 'taxi' && s4?.[1]) {
        const { w, h } = this.getFleetCarDrawSize(
          s4[1],
          Math.round(53 * scaleH),
          Math.round(23 * scaleW),
          Math.round(34 * scaleW)
        );
        return { sprite: s4[1], drawW: w, drawH: h };
      } else if (regionalSpec.category === 'heavy' && s3) {
        if (regionalSpec.isBus && s3[2]) {
          const { w, h } = this.getFleetCarDrawSize(s3[2], 86, 28, 38);
          return { sprite: s3[2], drawW: w, drawH: h };
        }
        if (regionalSpec.isTankerOrRoadTrain && s3[3]) {
          const { w, h } = this.getFleetCarDrawSize(s3[3], 82, 28, 38);
          return { sprite: s3[3], drawW: w, drawH: h };
        }
        const truckSprite = regionalSpec.isDekotoraNight ? s3[4] ?? s3[1] : s3[4] ?? s3[3];
        if (truckSprite) {
          const { w, h } = this.getFleetCarDrawSize(
            truckSprite,
            Math.round(68 * clamp(scaleH, 0.92, 1.18)),
            27,
            37
          );
          return { sprite: truckSprite, drawW: w, drawH: h };
        }
      } else {
        // Civis Clássicos e Nova Geração com largura/comprimento proporcionais (Kei cars estreitos no JP, SUVs/Picapes largos nos EUA/Deserto)
        const targetH = Math.round(54 * scaleH);
        const minW = Math.max(18, Math.round(23 * scaleW));
        const maxW = Math.max(minW + 2, Math.round(33 * scaleW));
        if (regionalSpec.fallbackVariant === 'pickup_blue' && (s2?.[3] || s4?.[3])) {
          const sp = (car.id % 2 === 0 ? s2?.[3] : s4?.[3]) ?? s2?.[3] ?? s4![3];
          const { w, h } = this.getFleetCarDrawSize(sp, targetH, minW, maxW);
          return { sprite: sp, drawW: w, drawH: h };
        }
        if (regionalSpec.fallbackVariant === 'suv_black' && (s5?.whiteOffroadSuv || s2?.[1])) {
          const sp =
            regionalSpec.region === 'desert'
              ? s5?.whiteOffroadSuv ?? s2![1]
              : (car.id % 2 === 0 ? s2?.[1] : s5?.whiteOffroadSuv) ?? s2![1];
          const { w, h } = this.getFleetCarDrawSize(sp, targetH, minW, maxW);
          return { sprite: sp, drawW: w, drawH: h };
        }
        if (regionalSpec.fallbackVariant === 'van_white' && (s2?.[4] || s4?.[2])) {
          const sp = (car.id % 2 === 0 ? s2?.[4] : s4?.[2]) ?? s2![4];
          const { w, h } = this.getFleetCarDrawSize(sp, targetH, minW, maxW);
          return { sprite: sp, drawW: w, drawH: h };
        }
        if (s2?.[0] || s2?.[2] || s4?.[4]) {
          const pool = [s2?.[0], s2?.[2], s4?.[4]].filter(Boolean) as HTMLCanvasElement[];
          if (pool.length > 0) {
            const sp = pool[Math.abs(car.id) % pool.length];
            const { w, h } = this.getFleetCarDrawSize(sp, targetH, minW, maxW);
            return { sprite: sp, drawW: w, drawH: h };
          }
        }
      }
    }

    if (car.kind === 'police') {
      if (car.isMotorcycle || car.policeTier === 3) {
        if (!s5?.policeMoto) return null;
        const { w, h } = this.getFleetProportionalDrawSize(s5.policeMoto, 45);
        return { sprite: s5.policeMoto, drawW: w, drawH: h };
      }
      if (car.policeTier === 2 || car.policeTier === 4) {
        if (!s5?.whiteInterceptor) return null;
        const { w, h } = this.getFleetCarDrawSize(s5.whiteInterceptor, 57, 25, 35);
        return { sprite: s5.whiteInterceptor, drawW: w, drawH: h };
      }
      if (!s4?.[0]) return null;
      const { w, h } = this.getFleetCarDrawSize(s4[0], 55, 25, 35);
      return { sprite: s4[0], drawW: w, drawH: h };
    }

    if (car.isMotorcycle) {
      if (!s5) return null;
      const motoSprite = car.id % 2 === 0 ? s5.redSportMoto : s5.blackChopper;
      const { w, h } = this.getFleetProportionalDrawSize(motoSprite, 44);
      return { sprite: motoSprite, drawW: w, drawH: h };
    }

    if (car.variant === 'ambulance') {
      if (!s3?.[0]) return null;
      const { w, h } = this.getFleetCarDrawSize(s3[0], 64, 26, 36);
      return { sprite: s3[0], drawW: w, drawH: h };
    }

    if (car.isArticulatedBus || car.variant?.includes('bus')) {
      if (!s3?.[2]) return null;
      const { w, h } = this.getFleetCarDrawSize(s3[2], 86, 28, 38);
      return { sprite: s3[2], drawW: w, drawH: h };
    }

    if (car.isTanker || car.variant?.includes('tanker') || car.variant?.includes('dump')) {
      if (!s3?.[3]) return null;
      const { w, h } = this.getFleetCarDrawSize(s3[3], 74, 28, 38);
      return { sprite: s3[3], drawW: w, drawH: h };
    }

    if (car.variant?.includes('tow') || car.kind === 'fuel_car') {
      if (!s3?.[1]) return null;
      const { w, h } = this.getFleetCarDrawSize(s3[1], 64, 26, 36);
      return { sprite: s3[1], drawW: w, drawH: h };
    }

    if (car.kind === 'truck') {
      if (!s3) return null;
      const heavySpecs = [
        { sprite: s3[4], targetH: 74, minW: 28, maxW: 38 },
        { sprite: s3[1], targetH: 64, minW: 26, maxW: 36 },
        { sprite: s3[3], targetH: 74, minW: 28, maxW: 38 },
        { sprite: s3[2], targetH: 86, minW: 28, maxW: 38 },
      ];
      const pick = heavySpecs[Math.abs(car.id) % heavySpecs.length];
      const { w, h } = this.getFleetCarDrawSize(pick.sprite, pick.targetH, pick.minW, pick.maxW);
      return { sprite: pick.sprite, drawW: w, drawH: h };
    }

    if (car.isStreetRacer) {
      if (!this.lockedTrafficRacerSprites.has(car.id)) {
        const racerPool = this.getSportyRacerFleetPool();
        const picked =
          racerPool.length > 0
            ? racerPool[Math.abs(car.id * 5 + this.stageId * 2) % racerPool.length]
            : null;
        this.lockedTrafficRacerSprites.set(car.id, isValidSpriteCanvas(picked) ? picked : null);
      }
      const locked = this.lockedTrafficRacerSprites.get(car.id) ?? null;
      if (isValidSpriteCanvas(locked)) {
        const { w, h } = this.getFleetCarDrawSize(locked, 56, 24, 34);
        return { sprite: locked, drawW: w, drawH: h };
      }
    }

    // Civilian vehicles from sheet2[0..4], sheet4[1..4], and sheet5.whiteOffroadSuv
    const v = car.variant?.toLowerCase() ?? '';
    if (v.includes('taxi') && s4?.[1]) {
      const { w, h } = this.getFleetCarDrawSize(s4[1], 52, 23, 33);
      return { sprite: s4[1], drawW: w, drawH: h };
    }
    if ((v.includes('box') || v.includes('mini')) && s4?.[4]) {
      const { w, h } = this.getFleetCarDrawSize(s4[4], 60, 25, 34);
      return { sprite: s4[4], drawW: w, drawH: h };
    }
    if (v.includes('van')) {
      const vanChoices: HTMLCanvasElement[] = [];
      if (s2?.[4]) vanChoices.push(s2[4]);
      if (s4?.[2]) vanChoices.push(s4[2]);
      if (vanChoices.length > 0) {
        const picked = vanChoices[Math.abs(car.id) % vanChoices.length];
        const { w, h } = this.getFleetCarDrawSize(picked, 60, 24, 34);
        return { sprite: picked, drawW: w, drawH: h };
      }
    }
    if (v.includes('pickup')) {
      const pickupChoices: HTMLCanvasElement[] = [];
      if (s2?.[3]) pickupChoices.push(s2[3]);
      if (s4?.[3]) pickupChoices.push(s4[3]);
      if (pickupChoices.length > 0) {
        const picked = pickupChoices[Math.abs(car.id) % pickupChoices.length];
        const { w, h } = this.getFleetCarDrawSize(picked, 56, 24, 34);
        return { sprite: picked, drawW: w, drawH: h };
      }
    }
    if (v.includes('suv')) {
      const suvChoices: HTMLCanvasElement[] = [];
      if (s2?.[1]) suvChoices.push(s2[1]);
      if (s5?.whiteOffroadSuv) suvChoices.push(s5.whiteOffroadSuv);
      if (suvChoices.length > 0) {
        const picked = suvChoices[Math.abs(car.id) % suvChoices.length];
        const { w, h } = this.getFleetCarDrawSize(picked, 56, 24, 34);
        return { sprite: picked, drawW: w, drawH: h };
      }
    }

    const civilPool: Array<{ sprite: HTMLCanvasElement; targetH: number }> = [];
    if (s2) {
      civilPool.push(
        { sprite: s2[0], targetH: 52 },
        { sprite: s2[1], targetH: 56 },
        { sprite: s2[2], targetH: 52 },
        { sprite: s2[3], targetH: 56 },
        { sprite: s2[4], targetH: 60 }
      );
    }
    if (s4) {
      civilPool.push(
        { sprite: s4[1], targetH: 52 },
        { sprite: s4[2], targetH: 60 },
        { sprite: s4[3], targetH: 56 },
        { sprite: s4[4], targetH: 60 }
      );
    }
    if (s5?.whiteOffroadSuv) {
      civilPool.push({ sprite: s5.whiteOffroadSuv, targetH: 56 });
    }
    if (civilPool.length === 0) return null;
    const picked = civilPool[Math.abs(car.id) % civilPool.length];
    const { w, h } = this.getFleetCarDrawSize(picked.sprite, picked.targetH, 23, 34);
    return { sprite: picked.sprite, drawW: w, drawH: h };
  }

  private getPlayerVisualHitbox(): { w: number; h: number } {
    const hiBitPlayer = getReadyHiBitPlayerSprite();
    if (hiBitPlayer) {
      return computeHiBitPlayerDrawSize(hiBitPlayer, 60, 26, 36, PLAYER_HITBOX_SCRATCH);
    }
    const fleet = this.getPlayerFleetSprite(this.settings.carId);
    if (fleet) {
      const aspect = fleet.height > 0 ? fleet.width / fleet.height : 0.52;
      PLAYER_HITBOX_SCRATCH.w = clamp(Math.round(58 * aspect), 24, 34);
      PLAYER_HITBOX_SCRATCH.h = 58;
      return PLAYER_HITBOX_SCRATCH;
    }
    const carSet = this.sprites?.playerCars?.[this.settings.carId] ?? this.sprites?.playerCars?.apex_gt96;
    if (carSet?.normal) {
      const sz = this.getOnTrackCarDrawSize(carSet.normal);
      PLAYER_HITBOX_SCRATCH.w = sz.w;
      PLAYER_HITBOX_SCRATCH.h = sz.h;
      return PLAYER_HITBOX_SCRATCH;
    }
    PLAYER_HITBOX_SCRATCH.w = 30;
    PLAYER_HITBOX_SCRATCH.h = 58;
    return PLAYER_HITBOX_SCRATCH;
  }

  private getNemesisVisualHitbox(): { w: number; h: number } {
    const fleet = this.getLockedNemesisFleetSprite();
    if (fleet) {
      return this.getFleetCarDrawSize(fleet, 61, 25, 35);
    }
    const nSet = this.nemesis.bossCarId
      ? this.sprites?.playerCars?.[this.nemesis.bossCarId] ?? this.sprites?.nemesisCar
      : this.sprites?.nemesisCar;
    if (nSet?.normal && isValidSpriteCanvas(nSet.normal)) {
      return this.getOnTrackCarDrawSize(nSet.normal);
    }
    return { w: 31, h: 61 };
  }

  private getRivalBossVisualHitbox(stageId: number): { w: number; h: number } {
    const fleet = isValidSpriteCanvas(this.lockedRivalBossFleetSprite)
      ? this.lockedRivalBossFleetSprite
      : null;
    if (fleet) {
      return this.getFleetCarDrawSize(fleet, 61, 25, 35);
    }
    const rSet =
      this.sprites?.rivalCars?.[this.lockedRivalBossStageKey] ??
      this.sprites?.rivalCars?.[stageId as StageId] ??
      this.sprites?.rivalCars?.[1];
    if (rSet?.normal && isValidSpriteCanvas(rSet.normal)) {
      return this.getOnTrackCarDrawSize(rSet.normal);
    }
    return { w: 31, h: 61 };
  }

  private getRankingRivalVisualHitbox(slotIndex: number): { w: number; h: number } {
    const phys = this.rankingRivalPhysics.get(slotIndex);
    if (phys) {
      const resolved = resolveValidatedRivalSprite(
        this.sprites,
        phys.lockedSpriteIndex,
        phys.steerAngle,
        phys.lockedFleetSprite
      );
      if (resolved.isFleet) {
        return this.getFleetCarDrawSize(resolved.sprite, 60, 25, 35);
      }
      return this.getOnTrackCarDrawSize(resolved.sprite);
    }
    const fallbackIdx = Math.abs(slotIndex) % Math.max(1, this.sprites?.rankingRivalCars?.length ?? 1);
    const resolved = resolveValidatedRivalSprite(this.sprites, fallbackIdx, 0, null);
    return this.getOnTrackCarDrawSize(resolved.sprite);
  }

  private getTrafficVisualHitbox(car: TrafficCar): { w: number; h: number } {
    const fleetEntry = this.getTrafficFleetSprite(car);
    if (fleetEntry) {
      // Motos no corredor brasileiro (`br_moto_cg` / `br_moto_xre`) têm hitbox física estreita para passagem limpa entre faixas
      if (car.isMotorcycle && car.variant?.startsWith('br_moto_')) {
        return { w: Math.min(14, fleetEntry.drawW), h: fleetEntry.drawH };
      }
      return { w: fleetEntry.drawW, h: fleetEntry.drawH };
    }
    if (this.sprites) {
      let sprite: HTMLCanvasElement | undefined;
      if (car.kind === 'police') {
        sprite =
          car.policeTier === 2
            ? this.sprites.policeInterceptorFrames?.[0]
            : car.policeTier === 4
              ? this.sprites.policeSwatFrames?.[0]
              : this.sprites.policeFrames?.[0];
      } else if (car.kind === 'fuel_car') {
        sprite = this.sprites.fuelCarFrames?.[0];
      } else if (car.variant === 'ambulance') {
        sprite = this.sprites.ambulanceFrames?.[0];
      } else if (
        car.variant &&
        this.sprites.trafficVariants?.[car.variant as keyof typeof TRAFFIC_VARIANT_CATALOG]
      ) {
        sprite = this.sprites.trafficVariants[car.variant as keyof typeof TRAFFIC_VARIANT_CATALOG];
      } else if (car.kind === 'yellow') {
        sprite = this.sprites.yellowCar;
      } else if (car.kind === 'blue') {
        sprite = this.sprites.blueCar;
      } else {
        sprite = this.sprites.truck;
      }
      if (sprite) {
        return this.getOnTrackTrafficDrawSize(sprite, car);
      }
    }
    if (car.isMotorcycle || car.policeTier === 3) {
      return { w: car.variant?.startsWith('br_moto_') ? 13 : 18, h: 42 };
    }
    if (car.isArticulatedBus || car.variant?.includes('bus')) {
      return { w: 31, h: 86 };
    }
    if (car.kind === 'truck' || car.isTanker) {
      return { w: 32, h: 74 };
    }
    if (car.variant === 'ambulance' || car.variant?.includes('tow') || car.kind === 'fuel_car') {
      return { w: 30, h: 64 };
    }
    if (car.variant?.includes('van') || car.variant?.includes('box') || car.variant?.includes('mini')) {
      return { w: 29, h: 60 };
    }
    if (car.kind === 'police') {
      return { w: 30, h: 56 };
    }
    return { w: 29, h: 54 };
  }

  private getVehicleMtvMass(car: TrafficCar): number {
    if (car.combatMass && car.combatMass > 0) return car.combatMass;
    const regionalSpec = getRegionalVehicleSpecById(car.variant);
    if (regionalSpec) return regionalSpec.mass;
    if (car.isMotorcycle || car.policeTier === 3) return 0.4;
    if (car.kind === 'truck' || car.isArticulatedBus || car.isTanker) return 2.6;
    const v = car.variant?.toLowerCase() ?? '';
    if (
      v.includes('van') ||
      v.includes('pickup') ||
      v.includes('box') ||
      v.includes('mini') ||
      v.includes('ambulance') ||
      v.includes('tow') ||
      car.kind === 'fuel_car'
    ) {
      return 1.5;
    }
    if (car.kind === 'police') {
      return car.policeTier === 4 ? 2.75 : car.policeTier === 2 ? 1.65 : 1.25;
    }
    if (v.includes('suv')) return 1.35;
    return 1.0;
  }

  private resolveAllVehiclesMtvPass(
    dt: number,
    trackId: AnyTrackId,
    progress: number,
    playerBounds: { left: number; right: number; center: number; narrowed: boolean }
  ): void {
    for (const [k, rem] of this.mtvPairCooldowns.entries()) {
      const next = rem - dt;
      if (next <= 0) this.mtvPairCooldowns.delete(k);
      else this.mtvPairCooldowns.set(k, next);
    }

    const stageDist = this.getEffectiveStageDistance();
    const horizonBottomY = this.getHorizonTopY() + HORIZON_HEIGHT_PX;
    const pxPerMeter = WORLD_PX_PER_METER;
    const PX_PER_KMH = WORLD_SCROLL_PX_PER_KMH;

    type MtvBody = {
      key: string;
      kind: 'player' | 'nemesis' | 'rival_boss' | 'ranking_rival' | 'traffic';
      x: number;
      y: number;
      roadOffsetX: number;
      w: number;
      h: number;
      mass: number;
      invMass: number;
      speedKmh: number;
      vx: number;
      vy: number;
      initVx: number;
      initVy: number;
      activeRecoilBaseVx: number;
      isMoto: boolean;
      anchorY: boolean;
      center: number;
      leftBound: number;
      rightBound: number;
      slotIndex?: number;
      car?: TrafficCar;
      tiltNudge: number;
      dirty: boolean;
      velDirty: boolean;
    };

    const bodies: MtvBody[] = [];

    if (this.player.crashTimer <= 0 && !isPlayerAirborne(this.player)) {
      const pBox = this.getPlayerVisualHitbox();
      const bayAllow = getPitStopRightBayAllowancePx(this.pitStopState, this.distanceMeters);
      const pHalfW = pBox.w * 0.5;
      const activeRecoilVx = (this.player.recoilTimer ?? 0) > 0 ? (this.player.recoilVx ?? 0) : 0;
      const pVx = (this.player.steerMomentumVx ?? 0) + (this.player.vx ?? 0) + activeRecoilVx;
      const pVy = -this.player.speedKmh * PX_PER_KMH;
      bodies.push({
        key: 'player',
        kind: 'player',
        x: this.player.x,
        y: this.player.y,
        roadOffsetX: this.player.x - playerBounds.center,
        w: pBox.w,
        h: pBox.h,
        mass: 1.0,
        invMass: 1.0,
        speedKmh: this.player.speedKmh,
        vx: pVx,
        vy: pVy,
        initVx: pVx,
        initVy: pVy,
        activeRecoilBaseVx: activeRecoilVx,
        isMoto: false,
        anchorY: true,
        center: playerBounds.center,
        leftBound: playerBounds.left + pHalfW + 1,
        rightBound: playerBounds.right + bayAllow - pHalfW - 1,
        tiltNudge: 0,
        dirty: false,
        velDirty: false,
      });
    }

    if (
      !this.nemesis.isNeutralized &&
      (this.nemesis.hp ?? 950) > 0 &&
      (this.nemesis.phase === 'duel' || this.nemesis.phase === 'exiting') &&
      this.nemesis.y >= horizonBottomY - 64 &&
      this.nemesis.y <= this.canvasH + 64
    ) {
      const nBox = this.getNemesisVisualHitbox();
      const nProg = this.getProgressAtScreenY(this.nemesis.y, progress, stageDist);
      const nBounds = getEffectiveRoadBoundsAtWorldY(
        trackId,
        this.getWorldYAtScreenY(this.nemesis.y),
        nProg,
        this.settings.mirrorMode,
        this.effectiveSectorLevel
      );
      const nHalfW = nBox.w * 0.5;
      const nVx = this.nemesis.vx ?? 0;
      const nVy = -this.nemesisDuelSpeedKmh * PX_PER_KMH;
      bodies.push({
        key: 'nemesis',
        kind: 'nemesis',
        x: nBounds.center + this.nemesis.roadOffsetX,
        y: this.nemesis.y,
        roadOffsetX: this.nemesis.roadOffsetX,
        w: nBox.w,
        h: nBox.h,
        mass: 1.0,
        invMass: 1.0,
        speedKmh: this.nemesisDuelSpeedKmh,
        vx: nVx,
        vy: nVy,
        initVx: nVx,
        initVy: nVy,
        activeRecoilBaseVx: 0,
        isMoto: false,
        anchorY: false,
        center: nBounds.center,
        leftBound: nBounds.left + nHalfW + 1,
        rightBound: nBounds.right - nHalfW - 1,
        tiltNudge: 0,
        dirty: false,
        velDirty: false,
      });
    }

    if (
      this.settings.mode === 'takedown' &&
      this.rival &&
      !this.rival.isNeutralized &&
      !this.rival.destroyed &&
      this.rival.hp > 0 &&
      this.rival.y >= horizonBottomY - 64 &&
      this.rival.y <= this.canvasH + 64
    ) {
      const rbBox = this.getRivalBossVisualHitbox(this.rival.stageId);
      const rbProg = this.getProgressAtScreenY(this.rival.y, progress, stageDist);
      const rbBounds = getEffectiveRoadBoundsAtWorldY(
        this.rival.stageId,
        this.getWorldYAtScreenY(this.rival.y),
        rbProg,
        this.settings.mirrorMode,
        this.effectiveSectorLevel
      );
      const rbHalfW = rbBox.w * 0.5;
      const rbVx = this.rival.lateralVx ?? 0;
      const rbVy = -this.rival.speedKmh * PX_PER_KMH;
      bodies.push({
        key: 'rival_boss',
        kind: 'rival_boss',
        x: rbBounds.center + this.rival.roadOffsetX,
        y: this.rival.y,
        roadOffsetX: this.rival.roadOffsetX,
        w: rbBox.w,
        h: rbBox.h,
        mass: 1.0,
        invMass: 1.0,
        speedKmh: this.rival.speedKmh,
        vx: rbVx,
        vy: rbVy,
        initVx: rbVx,
        initVy: rbVy,
        activeRecoilBaseVx: 0,
        isMoto: false,
        anchorY: false,
        center: rbBounds.center,
        leftBound: rbBounds.left + rbHalfW + 1,
        rightBound: rbBounds.right - rbHalfW - 1,
        tiltNudge: 0,
        dirty: false,
        velDirty: false,
      });
    }

    if (this.theRunState && this.theRunState.rivals.length > 0) {
      for (let i = 0; i < this.theRunState.rivals.length; i++) {
        const rival = this.theRunState.rivals[i];
        const phys = this.rankingRivalPhysics.get(rival.slotIndex);
        if (!phys || !phys.duelActive || phys.duelCompleted) continue;
        if (phys.isNeutralized || phys.takedownDefeated) continue;
        const ry = this.getRankingRivalScreenY(phys.duelDistanceMeters);
        if (ry < horizonBottomY - 64 || ry > this.canvasH + 64) continue;
        const rrBox = this.getRankingRivalVisualHitbox(rival.slotIndex);
        const rrProg = this.getProgressAtScreenY(ry, progress, stageDist);
        const rrBounds = getEffectiveRoadBoundsAtWorldY(
          trackId,
          this.getWorldYAtScreenY(ry),
          rrProg,
          this.settings.mirrorMode,
          this.effectiveSectorLevel
        );
        const rrHalfW = rrBox.w * 0.5;
        const maxHalf = Math.max(8, (rrBounds.right - rrBounds.left) * 0.5 - rrHalfW - 1);
        const clampedOff = clamp(phys.roadOffsetX, -maxHalf, maxHalf);
        const rrSpeedKmh = Math.max(35, (phys.currentMps / DISTANCE_METERS_PER_KMH_FACTOR) * 3.6);
        const rrVx = phys.lateralVx;
        const rrVy = -rrSpeedKmh * PX_PER_KMH;
        bodies.push({
          key: `rr_${rival.slotIndex}`,
          kind: 'ranking_rival',
          x: rrBounds.center + clampedOff,
          y: ry,
          roadOffsetX: clampedOff,
          w: rrBox.w,
          h: rrBox.h,
          mass: 1.0,
          invMass: 1.0,
          speedKmh: rrSpeedKmh,
          vx: rrVx,
          vy: rrVy,
          initVx: rrVx,
          initVy: rrVy,
          activeRecoilBaseVx: 0,
          isMoto: false,
          anchorY: false,
          center: rrBounds.center,
          leftBound: rrBounds.left + rrHalfW + 1,
          rightBound: rrBounds.right - rrHalfW - 1,
          slotIndex: rival.slotIndex,
          tiltNudge: 0,
          dirty: false,
          velDirty: false,
        });
      }
    }

    for (let i = 0; i < this.traffic.length; i++) {
      const car = this.traffic[i];
      if (car.wrecked || car.pinballLaunched) continue;
      if (car.y < -160 || car.y > this.canvasH + 95) continue;
      const tBox = this.getTrafficVisualHitbox(car);
      car.width = tBox.w;
      car.height = tBox.h;
      const cProg = this.getProgressAtScreenY(car.y, progress, stageDist);
      const cBounds = getEffectiveRoadBoundsAtWorldY(
        trackId,
        this.getWorldYAtScreenY(car.y),
        cProg,
        this.settings.mirrorMode,
        this.effectiveSectorLevel
      );
      const cHalfW = tBox.w * 0.5;
      const mass = car.isStreetRacer && car.kind !== 'police' ? 1.0 : this.getVehicleMtvMass(car);
      const trVx = car.lateralVx ?? 0;
      const trVy = -car.speedKmh * PX_PER_KMH;
      bodies.push({
        key: `tr_${car.id}`,
        kind: 'traffic',
        x: cBounds.center + car.roadOffsetX,
        y: car.y,
        roadOffsetX: car.roadOffsetX,
        w: tBox.w,
        h: tBox.h,
        mass,
        invMass: 1 / mass,
        speedKmh: car.speedKmh,
        vx: trVx,
        vy: trVy,
        initVx: trVx,
        initVy: trVy,
        activeRecoilBaseVx: 0,
        isMoto: Boolean(car.isMotorcycle || car.policeTier === 3),
        anchorY: false,
        center: cBounds.center,
        leftBound: cBounds.left + cHalfW + 1,
        rightBound: cBounds.right - cHalfW - 1,
        car,
        tiltNudge: 0,
        dirty: false,
        velDirty: false,
      });
    }

    const emitContactSparks = (cx: number, cy: number, count: number, heavy: boolean): void => {
      for (let s = 0; s < count; s++) {
        const ang = (Math.PI * 2 * s) / count + Math.random() * 0.35;
        const spd = (heavy ? 70 : 48) + Math.random() * (heavy ? 75 : 50);
        this.spawnParticle(
          cx,
          cy,
          Math.cos(ang) * spd,
          Math.sin(ang) * spd,
          0.22 + Math.random() * 0.08,
          heavy && s % 3 === 0 ? 3 : 2,
          s % 2 === 0 ? '#fde047' : '#fb923c',
          'spark'
        );
      }
    };

    const pushBodyX = (body: MtvBody, dx: number): number => {
      const prev = body.x;
      body.x = clamp(body.x + dx, body.leftBound, body.rightBound);
      body.roadOffsetX = body.x - body.center;
      body.dirty = true;
      return body.x - prev;
    };

    let playedImpactAudioThisFrame = false;
    let playerHadNonRacerMtvImpulse = false;
    let playerHadCivilianMtvImpulse = false;
    let playerHadPoliceMtvImpulse = false;

    const isMtvBodyNeutralized = (body: MtvBody): boolean => {
      if (body.kind === 'nemesis') return Boolean(this.nemesis.isNeutralized);
      if (body.kind === 'rival_boss') return !this.rival || Boolean(this.rival.isNeutralized) || this.rival.destroyed;
      if (body.kind === 'ranking_rival' && body.slotIndex !== undefined) {
        const phys = this.rankingRivalPhysics.get(body.slotIndex);
        return !phys || phys.isNeutralized || phys.takedownDefeated || phys.duelCompleted;
      }
      return false;
    };

    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < bodies.length; i++) {
        const a = bodies[i];
        if (isMtvBodyNeutralized(a)) continue;
        for (let j = i + 1; j < bodies.length; j++) {
          const b = bodies[j];
          if (isMtvBodyNeutralized(a) || isMtvBodyNeutralized(b)) continue;
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const reqX = (a.w + b.w) * 0.5;
          const reqY = (a.h + b.h) * 0.5;
          const overlapX = reqX - Math.abs(dx);
          const overlapY = reqY - Math.abs(dy);
          if (overlapX <= 0 || overlapY <= 0) continue;

          const aIsRacer =
            a.kind === 'nemesis' ||
            a.kind === 'rival_boss' ||
            a.kind === 'ranking_rival' ||
            (a.kind === 'traffic' && Boolean(a.car?.isStreetRacer) && a.car?.kind !== 'police');
          const bIsRacer =
            b.kind === 'nemesis' ||
            b.kind === 'rival_boss' ||
            b.kind === 'ranking_rival' ||
            (b.kind === 'traffic' && Boolean(b.car?.isStreetRacer) && b.car?.kind !== 'police');
          const isPlayerVsRacer =
            (a.kind === 'player' && bIsRacer) || (b.kind === 'player' && aIsRacer);

          const pairKey = a.key < b.key ? `${a.key}|${b.key}` : `${b.key}|${a.key}`;
          const canEmitEffects = !this.mtvPairCooldowns.has(pairKey);
          if (canEmitEffects) {
            this.mtvPairCooldowns.set(pairKey, 0.20);
          }

          const totalInv = a.invMass + b.invMass;
          const aShare = a.invMass / totalInv;
          const bShare = b.invMass / totalInv;
          const signX: -1 | 1 =
            Math.abs(dx) > 0.25
              ? dx > 0
                ? 1
                : -1
              : a.roadOffsetX >= b.roadOffsetX
                ? 1
                : -1;
          const signY: -1 | 1 =
            Math.abs(dy) > 0.25
              ? dy > 0
                ? 1
                : -1
              : a.speedKmh >= b.speedKmh
                ? 1
                : -1;

          // 1. Separação Posicional (MTV) com viés lateral na zona de quina AABB + normal = normalize(MTV)
          const penX = Math.abs(overlapX);
          const penY = Math.abs(overlapY);
          const penSum = penX + penY;
          const ratio = penSum > 0 ? penX / penSum : 0;
          const cornerThreshold = 0.4;
          const isCornerZone = ratio > cornerThreshold && ratio < 1 - cornerThreshold;
          const resolveOnX = isCornerZone || penX < penY;

          let nx = 0;
          let ny = 0;
          if (resolveOnX) {
            nx = signX;
            const sepX = overlapX + 1.0;
            if (isPlayerVsRacer) {
              const pBody = a.kind === 'player' ? a : b;
              const rBody = a.kind === 'player' ? b : a;
              const pDir = a.kind === 'player' ? nx : -nx;
              const safeLeft = Math.min(pBody.rightBound, pBody.leftBound + 2);
              const safeRight = Math.max(safeLeft, pBody.rightBound - 2);
              const prevPx = pBody.x;
              pBody.x = clamp(pBody.x + pDir * sepX * 0.5, safeLeft, safeRight);
              pBody.roadOffsetX = pBody.x - pBody.center;
              pBody.dirty = true;
              const movedP = Math.abs(pBody.x - prevPx);
              const remForRacer = Math.max(0, sepX - movedP);
              const movedR = Math.abs(pushBodyX(rBody, -pDir * remForRacer));
              const leftover = Math.max(0, remForRacer - movedR);
              if (leftover > 0.1) {
                pushBodyX(pBody, pDir * leftover);
              }
            } else {
              const movedA = pushBodyX(a, nx * sepX * aShare);
              const movedB = pushBodyX(b, -nx * sepX * bShare);
              const residual = sepX - (Math.abs(movedA) + Math.abs(movedB));
              if (residual > 0.1) {
                if (Math.abs(movedA) < sepX * aShare - 0.1) {
                  pushBodyX(b, -nx * residual);
                } else {
                  pushBodyX(a, nx * residual);
                }
              }
            }
          } else {
            ny = signY;
            const sepY = overlapY + 1.0;
            if (a.anchorY) {
              b.y -= ny * sepY;
              b.dirty = true;
            } else if (b.anchorY) {
              a.y += ny * sepY;
              a.dirty = true;
            } else {
              a.y += ny * sepY * aShare;
              b.y -= ny * sepY * bShare;
              a.dirty = true;
              b.dirty = true;
            }
          }

          // 2. Checagem de aproximação: dot(relVel, normal) < 0 antes de aplicar decomposição de velocidade
          const relVx = a.vx - b.vx;
          const relVy = a.vy - b.vy;
          const relDotN = relVx * nx + relVy * ny;
          const isMotoInvolved = a.isMoto || b.isMoto;

          if (isCornerZone) {
            // Zona de quina: amortecimento/ricochete lateral leve sem reduzir velocidade frontal (vy / speedKmh)
            a.vx *= 0.7;
            b.vx *= 0.7;
            const cornerBounce = clamp(Math.abs(relVx) * 0.18 + 18, 18, 52);
            a.vx += nx * cornerBounce * aShare;
            b.vx -= nx * cornerBounce * bShare;
            a.velDirty = true;
            b.velDirty = true;

            const cornerTilt = clamp(cornerBounce / 260, 0.05, 0.14);
            a.tiltNudge += nx * cornerTilt * clamp(aShare, 0.25, 1);
            b.tiltNudge -= nx * cornerTilt * clamp(bShare, 0.25, 1);

            if (a.kind === 'traffic' && a.car && !a.car.isMotorcycle && a.car.kind !== 'police') {
              a.car.changingLane = false;
              a.car.signalDir = 0;
            }
            if (b.kind === 'traffic' && b.car && !b.car.isMotorcycle && b.car.kind !== 'police') {
              b.car.changingLane = false;
              b.car.signalDir = 0;
            }
            if (canEmitEffects && relDotN >= -2) {
              const contactX = a.x - nx * (a.w * 0.48);
              const contactY = (a.y + b.y) * 0.5;
              emitContactSparks(contactX, contactY, 4, false);
              if (!playedImpactAudioThisFrame) {
                playedImpactAudioThisFrame = true;
                this.audio.playSpark();
              }
            }
          } else if (relDotN < 0) {
            const totalMass = a.mass + b.mass;
            const vComX = (a.mass * a.vx + b.mass * b.vx) / totalMass;
            const restitution = isMotoInvolved ? 0.6 : 0.3;

            if (isPlayerVsRacer) {
              // Contato jogador x piloto no MTV: resolve separação e ricochete lateral suave (vx) sem derrubar vy/speedKmh
              const uAx = a.vx - vComX;
              const uAPerpX = (uAx * nx) * nx;
              const uAParalX = uAx - uAPerpX;
              const nextAx = vComX + uAParalX * 0.85 + uAPerpX * -restitution;
              a.vx = a.kind === 'player' ? a.vx + clamp(nextAx - a.vx, -95, 95) : nextAx;

              const uBx = b.vx - vComX;
              const uBPerpX = (uBx * nx) * nx;
              const uBParalX = uBx - uBPerpX;
              const nextBx = vComX + uBParalX * 0.85 + uBPerpX * -restitution;
              b.vx = b.kind === 'player' ? b.vx + clamp(nextBx - b.vx, -95, 95) : nextBx;

              a.velDirty = true;
              b.velDirty = true;
            } else {
              if (a.kind === 'player' || b.kind === 'player') {
                playerHadNonRacerMtvImpulse = true;
                const otherBody = a.kind === 'player' ? b : a;
                if (otherBody.kind === 'traffic' && otherBody.car?.kind === 'police') {
                  playerHadPoliceMtvImpulse = true;
                } else {
                  playerHadCivilianMtvImpulse = true;
                  if (ny !== 0) {
                    this.trafficCrashBustRecoveryTimer = Math.max(
                      this.trafficCrashBustRecoveryTimer,
                      TRAFFIC_CRASH_BUST_RECOVERY_SEC
                    );
                  }
                }
              }
              const vComY = (a.mass * a.vy + b.mass * b.vy) / totalMass;

              const uAx = a.vx - vComX;
              const uAy = a.vy - vComY;
              const uADotN = uAx * nx + uAy * ny;
              const uAPerpX = uADotN * nx;
              const uAPerpY = uADotN * ny;
              const uAParalX = uAx - uAPerpX;
              const uAParalY = uAy - uAPerpY;
              a.vx = vComX + uAParalX * 0.85 + uAPerpX * -restitution;
              a.vy = vComY + uAParalY * 0.85 + uAPerpY * -restitution;

              const uBx = b.vx - vComX;
              const uBy = b.vy - vComY;
              const uBDotN = uBx * nx + uBy * ny;
              const uBPerpX = uBDotN * nx;
              const uBPerpY = uBDotN * ny;
              const uBParalX = uBx - uBPerpX;
              const uBParalY = uBy - uBPerpY;
              b.vx = vComX + uBParalX * 0.85 + uBPerpX * -restitution;
              b.vy = vComY + uBParalY * 0.85 + uBPerpY * -restitution;

              a.speedKmh = Math.max(0, -a.vy / PX_PER_KMH);
              b.speedKmh = Math.max(0, -b.vy / PX_PER_KMH);
              a.velDirty = true;
              b.velDirty = true;
            }

            const tiltScale = clamp(Math.abs(relDotN) / 145, 0.08, 0.28);
            if (nx !== 0) {
              a.tiltNudge += nx * tiltScale * clamp(aShare, 0.25, 1);
              b.tiltNudge -= nx * tiltScale * clamp(bShare, 0.25, 1);
            }

            // Cancela troca de faixa civil em contato para evitar re-colisão imediata
            if (a.kind === 'traffic' && a.car && !a.car.isMotorcycle && a.car.kind !== 'police') {
              a.car.changingLane = false;
              a.car.signalDir = 0;
            }
            if (b.kind === 'traffic' && b.car && !b.car.isMotorcycle && b.car.kind !== 'police') {
              b.car.changingLane = false;
              b.car.signalDir = 0;
            }

            // 3. Motos: ricochete perpendicular mais forte (~0.6) + leve giro/desestabilização para sair limpa da trajetória
            if (isMotoInvolved) {
              const applyMotoSpinToss = (moto: MtvBody, other: MtvBody) => {
                const motoDir: -1 | 1 =
                  Math.abs(moto.x - other.x) > 0.4
                    ? moto.x >= other.x
                      ? 1
                      : -1
                    : moto.roadOffsetX >= 0
                      ? -1
                      : 1;
                if (ny !== 0) {
                  moto.vx += motoDir * 155;
                  pushBodyX(moto, motoDir * 3.0);
                }
                moto.tiltNudge += motoDir * 0.34;
                if (moto.car) {
                  moto.car.spinTimer = Math.max(moto.car.spinTimer ?? 0, ny !== 0 ? 0.56 : 0.44);
                  moto.car.spinDir = motoDir;
                  moto.car.shovedByPlayerTimer = Math.max(moto.car.shovedByPlayerTimer ?? 0, 0.55);
                }
              };
              if (a.isMoto) applyMotoSpinToss(a, b);
              if (b.isMoto) applyMotoSpinToss(b, a);
            }
          }

          // 4. Cooldown curto (~0.20s) para faíscas no ponto de contato, áudio de batida e combate com peso
          if (canEmitEffects && relDotN < -2) {
            const impactStrength = Math.abs(relDotN);
            const heavyHit = impactStrength > 135 || Math.max(a.mass, b.mass) >= 2.5;
            const contactX = nx !== 0 ? a.x - nx * (a.w * 0.48) : (a.x + b.x) * 0.5;
            const contactY = ny !== 0 ? a.y - ny * (a.h * 0.48) : (a.y + b.y) * 0.5;
            emitContactSparks(
              contactX,
              contactY,
              isMotoInvolved ? 7 : heavyHit ? 9 : 6,
              heavyHit
            );
            if (!playedImpactAudioThisFrame && (impactStrength > 22 || isMotoInvolved)) {
              playedImpactAudioThisFrame = true;
              this.audio.playCarImpact(heavyHit);
              if (impactStrength > 65 || isMotoInvolved) {
                this.audio.playSpark();
              }
            }

            // Jogador <-> Nêmesis / Rival Boss / Ranking Rival no MTV: apenas contra-esterço visual (dano simétrico ocorre nos handlers primários)
            if (
              nx !== 0 &&
              ((a.kind === 'player' &&
                (b.kind === 'nemesis' || b.kind === 'rival_boss' || b.kind === 'ranking_rival')) ||
                (b.kind === 'player' &&
                  (a.kind === 'nemesis' || a.kind === 'rival_boss' || a.kind === 'ranking_rival')))
            ) {
              const pBody = a.kind === 'player' ? a : b;
              const oppBody = a.kind === 'player' ? b : a;
              const oppPushDir: -1 | 1 = oppBody.x >= pBody.x ? 1 : -1;

              if (oppBody.kind === 'nemesis' && !this.nemesis.isNeutralized && this.nemesis.phase === 'duel') {
                this.nemesisOrganicAi.counterSteerTimer = 0.42;
                this.nemesisOrganicAi.counterSteerDir = (-oppPushDir) as -1 | 1;
              } else if (oppBody.kind === 'rival_boss' && this.rival && !this.rival.isNeutralized && !this.rival.destroyed) {
                this.rivalOrganicAi.counterSteerTimer = 0.42;
                this.rivalOrganicAi.counterSteerDir = (-oppPushDir) as -1 | 1;
                this.rival.playerInterventionTimer = Math.max(this.rival.playerInterventionTimer ?? 0, 0.8);
              } else if (oppBody.kind === 'ranking_rival' && oppBody.slotIndex !== undefined) {
                const rrPhys = this.rankingRivalPhysics.get(oppBody.slotIndex);
                if (rrPhys && !rrPhys.isNeutralized && !rrPhys.takedownDefeated && !rrPhys.duelCompleted) {
                  rrPhys.counterSteerTimer = 0.42;
                  rrPhys.counterSteerDir = (-oppPushDir) as -1 | 1;
                }
              }
            }

            // Nêmesis <-> Tráfego (Traffic Slam bônus no MTV)
            if (
              (a.kind === 'nemesis' && b.kind === 'traffic') ||
              (b.kind === 'nemesis' && a.kind === 'traffic')
            ) {
              const nemBody = a.kind === 'nemesis' ? a : b;
              const trBody = a.kind === 'traffic' ? a : b;
              if (
                !this.nemesis.isNeutralized &&
                this.nemesis.phase === 'duel' &&
                this.nemesisEnvSlamCooldown <= 0 &&
                (this.nemesis.bumpFlashTimer > 0 ||
                  Math.abs(nemBody.initVx) > 45 ||
                  trBody.mass >= 1.5 ||
                  Math.abs(nemBody.speedKmh - trBody.speedKmh) > 38)
              ) {
                const trDmg = trBody.mass >= 2.5 ? 130 : trBody.mass >= 1.5 ? 105 : 85;
                this.nemesis.bumpFlashTimer = 0.24;
                const pushDir: -1 | 1 = nemBody.x >= trBody.x ? 1 : -1;
                this.nemesisOrganicAi.counterSteerTimer = 0.42;
                this.nemesisOrganicAi.counterSteerDir = (-pushDir) as -1 | 1;
                const trRes = this.applyNemesisHpDamage(trDmg, {
                  cause: 'traffic',
                  crashX: this.nemesis.x,
                  crashY: this.nemesis.y,
                });
                this.nemesisEnvSlamCooldown = 0.75;
                if (!trRes.koTriggered) {
                  this.score += 350;
                  this.highScore = Math.max(this.highScore, Math.floor(this.score));
                  this.audio.playHeavyImpact(1.08);
                  this.triggerDirectionalShake(pushDir, -0.35, 0.52);
                  this.spawnFlyingDebris(contactX, contactY, '#1e293b', 4);
                  this.addFloatingText(contactX, contactY - 24, `TRAFFIC SLAM! -${trDmg} HP`, '#facc15');
                }
              }
            }

            // Rival Boss <-> Tráfego (Traffic Slam bônus no MTV)
            if (
              (a.kind === 'rival_boss' && b.kind === 'traffic') ||
              (b.kind === 'rival_boss' && a.kind === 'traffic')
            ) {
              const rbBody = a.kind === 'rival_boss' ? a : b;
              const trBody = a.kind === 'traffic' ? a : b;
              if (
                this.rival &&
                !this.rival.isNeutralized &&
                !this.rival.destroyed &&
                this.rivalEnvSlamCooldown <= 0 &&
                ((this.rival.playerInterventionTimer ?? 0) > 0 ||
                  this.rival.hitFlashTimer > 0 ||
                  Math.abs(rbBody.initVx) > 45 ||
                  trBody.mass >= 1.5)
              ) {
                const pct = trBody.mass >= 2.5 ? 0.14 : trBody.mass >= 1.5 ? 0.11 : 0.08;
                const trDmg = Math.max(16, Math.round((this.rival.maxHp || 300) * pct));
                this.rival.hitFlashTimer = 0.24;
                const pushDir: -1 | 1 = rbBody.x >= trBody.x ? 1 : -1;
                this.rivalOrganicAi.counterSteerTimer = 0.42;
                this.rivalOrganicAi.counterSteerDir = (-pushDir) as -1 | 1;
                const rTrKo = this.applyRivalBossHpDamage(trDmg);
                this.rivalEnvSlamCooldown = 0.75;
                if (!rTrKo) {
                  this.score += 350;
                  this.highScore = Math.max(this.highScore, Math.floor(this.score));
                  this.audio.playHeavyImpact(1.08);
                  this.triggerDirectionalShake(pushDir, -0.35, 0.52);
                  this.spawnFlyingDebris(contactX, contactY, '#ef4444', 4);
                  this.addFloatingText(contactX, contactY - 24, `TRAFFIC SLAM! -${trDmg} HP`, '#facc15');
                }
              }
            }

            if (
              (a.kind === 'ranking_rival' && b.kind === 'traffic') ||
              (b.kind === 'ranking_rival' && a.kind === 'traffic')
            ) {
              const rrBody = a.kind === 'ranking_rival' ? a : b;
              const trBody = a.kind === 'traffic' ? a : b;
              const phys =
                rrBody.slotIndex !== undefined
                  ? this.rankingRivalPhysics.get(rrBody.slotIndex)
                  : undefined;
              if (
                phys &&
                !phys.isNeutralized &&
                !phys.takedownDefeated &&
                phys.envHitCooldown <= 0 &&
                (phys.shoveTimer > 0 ||
                  Math.abs(phys.lateralVx) > 45 ||
                  trBody.mass >= 1.5 ||
                  Math.abs(rrBody.speedKmh - trBody.speedKmh) > 35)
              ) {
                phys.envHitCooldown = 0.55;
                const impactDmg = trBody.mass >= 2.5 ? 36 : trBody.mass >= 1.5 ? 28 : 20;
                const rrPush: -1 | 1 = rrBody.x >= trBody.x ? 1 : -1;
                this.applyRankingRivalDamage(
                  rrBody.slotIndex!,
                  impactDmg,
                  rrPush,
                  'TRAFFIC SLAM!',
                  contactX,
                  contactY,
                  trBody.mass >= 1.5
                );
              }
            }
          }
        }
      }
    }

    // Commit posições, velocidades de ricochete (sem travar velocidade no carro da frente) e inclinação
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (!b.dirty && !b.velDirty && b.tiltNudge === 0) {
        continue;
      }

      if (b.kind === 'player') {
        if (b.dirty) {
          this.player.x = b.x;
        }
        if (b.velDirty) {
          const dvx = b.vx - b.initVx;
          if (Math.abs(dvx) > 0.5) {
            const maxRecoil = playerHadNonRacerMtvImpulse ? 280 : 95;
            this.player.recoilVx = clamp(b.activeRecoilBaseVx + dvx, -maxRecoil, maxRecoil);
            this.player.recoilTimer = Math.max(
              this.player.recoilTimer ?? 0,
              playerHadNonRacerMtvImpulse ? 0.2 : 0.16
            );
          }
          if (playerHadNonRacerMtvImpulse && Math.abs(b.vy - b.initVy) > 0.5) {
            const preMtvKmh = Math.abs(b.initVy) / PX_PER_KMH;
            const maxPlayerMtvKmh = Math.max(460, preMtvKmh);
            const rawNextMtvKmh = clamp(-b.vy / PX_PER_KMH, 42, maxPlayerMtvKmh);
            this.player.speedKmh =
              playerHadCivilianMtvImpulse && !playerHadPoliceMtvImpulse
                ? clampCivilianRearCrashSpeedKmh(preMtvKmh, rawNextMtvKmh)
                : rawNextMtvKmh;
          }
        }
        if (Math.abs(b.tiltNudge) > 0.01) {
          this.player.driftAngle = clamp((this.player.driftAngle ?? 0) + b.tiltNudge, -1, 1);
          this.playerVisualRot = clamp(this.playerVisualRot + b.tiltNudge * 0.5, -0.58, 0.58);
        }
      } else if (b.kind === 'nemesis' && !this.nemesis.isNeutralized) {
        if (b.dirty) {
          this.nemesis.roadOffsetX = b.roadOffsetX;
          this.nemesis.x = b.x;
          this.nemesis.y = b.y;
          if (
            this.nemesis.phase === 'duel' &&
            !this.nemesis.isNeutralized &&
            this.nemesisEnvSlamCooldown <= 0 &&
            (b.x <= b.leftBound + 1.5 || b.x >= b.rightBound - 1.5) &&
            (this.nemesis.bumpFlashTimer > 0 || Math.abs(b.vx) > 55 || Math.abs(b.initVx) > 55)
          ) {
            const bounceDir: -1 | 1 = b.x <= b.leftBound + 1.5 ? 1 : -1;
            const wallDmg = 120;
            this.nemesis.bumpFlashTimer = 0.24;
            this.nemesisOrganicAi.counterSteerTimer = 0.42;
            this.nemesisOrganicAi.counterSteerDir = (-bounceDir) as -1 | 1;
            const wallRes = this.applyNemesisHpDamage(wallDmg, {
              cause: 'wall',
              crashX: this.nemesis.x,
              crashY: this.nemesis.y,
            });
            this.nemesisEnvSlamCooldown = 0.75;
            if (!wallRes.koTriggered) {
              this.score += 450;
              this.highScore = Math.max(this.highScore, Math.floor(this.score));
              this.audio.playHeavyImpact(1.15);
              this.audio.playSpark();
              this.triggerDirectionalShake(bounceDir, 0, 0.55);
              emitContactSparks(b.x - bounceDir * (b.w * 0.48), b.y, 10, true);
              this.addFloatingText(b.x, b.y - 26, `WALL SLAM! -${wallDmg} HP`, '#fb923c');
            }
          }
        }
        if (b.velDirty && !this.nemesis.isNeutralized) {
          if (Math.abs(b.vx - b.initVx) > 0.5) {
            this.nemesis.vx = clamp(b.vx, -240, 240);
          }
          if (Math.abs(b.vy - b.initVy) > 0.5) {
            const nemMaxMtv = Math.max(540, this.player.speedKmh * 1.15);
            this.nemesisDuelSpeedKmh = clamp(-b.vy / PX_PER_KMH, 60, nemMaxMtv);
          }
        }
        if (Math.abs(b.tiltNudge) > 0.01 && !this.nemesis.isNeutralized) {
          this.nemesisVisualRot = clamp(this.nemesisVisualRot + b.tiltNudge * 0.5, -0.45, 0.45);
        }
      } else if (b.kind === 'rival_boss' && this.rival && !this.rival.isNeutralized) {
        if (b.dirty) {
          this.rival.roadOffsetX = b.roadOffsetX;
          this.rival.x = b.x;
          this.rival.y = b.y;
          this.rival.distanceMeters = Math.max(
            0,
            this.distanceMeters + (this.player.y - b.y) / pxPerMeter
          );
          if (
            !this.rival.isNeutralized &&
            !this.rival.destroyed &&
            this.rivalEnvSlamCooldown <= 0 &&
            (b.x <= b.leftBound + 1.5 || b.x >= b.rightBound - 1.5) &&
            ((this.rival.playerInterventionTimer ?? 0) > 0 ||
              this.rival.hitFlashTimer > 0 ||
              Math.abs(b.vx) > 55 ||
              Math.abs(b.initVx) > 55)
          ) {
            const bounceDir: -1 | 1 = b.x <= b.leftBound + 1.5 ? 1 : -1;
            const wallDmg = Math.max(18, Math.round((this.rival.maxHp || 300) * 0.12));
            this.rival.hitFlashTimer = 0.24;
            this.rivalOrganicAi.counterSteerTimer = 0.42;
            this.rivalOrganicAi.counterSteerDir = (-bounceDir) as -1 | 1;
            const rWallKo = this.applyRivalBossHpDamage(wallDmg);
            this.rivalEnvSlamCooldown = 0.75;
            if (!rWallKo) {
              this.score += 450;
              this.highScore = Math.max(this.highScore, Math.floor(this.score));
              this.audio.playHeavyImpact(1.15);
              this.audio.playSpark();
              this.triggerDirectionalShake(bounceDir, 0, 0.55);
              emitContactSparks(b.x - bounceDir * (b.w * 0.48), b.y, 10, true);
              this.addFloatingText(b.x, b.y - 26, `WALL SLAM! -${wallDmg} HP`, '#fb923c');
            }
          }
        }
        if (b.velDirty && !this.rival.isNeutralized) {
          if (Math.abs(b.vx - b.initVx) > 0.5) {
            this.rival.lateralVx = clamp(b.vx, -240, 240);
          }
          if (Math.abs(b.vy - b.initVy) > 0.5) {
            const rivMaxMtv = Math.max(540, this.player.speedKmh * 1.15);
            this.rival.speedKmh = clamp(-b.vy / PX_PER_KMH, 65, rivMaxMtv);
          }
        }
        if (Math.abs(b.tiltNudge) > 0.01 && !this.rival.isNeutralized) {
          this.rivalBossVisualRot = clamp(this.rivalBossVisualRot + b.tiltNudge * 0.5, -0.45, 0.45);
        }
      } else if (b.kind === 'ranking_rival' && b.slotIndex !== undefined && this.theRunState) {
        const phys = this.rankingRivalPhysics.get(b.slotIndex);
        const rival = this.theRunState.rivals.find((r) => r.slotIndex === b.slotIndex);
        if (phys && !phys.isNeutralized) {
          if (b.dirty) {
            phys.roadOffsetX = b.roadOffsetX;
            phys.duelDistanceMeters = Math.max(
              0,
              this.distanceMeters + (this.player.y - b.y) / pxPerMeter
            );
            if (rival) {
              rival.distanceMeters = phys.duelDistanceMeters;
            }
            if (
              !phys.isNeutralized &&
              !phys.takedownDefeated &&
              !phys.duelCompleted &&
              phys.envHitCooldown <= 0 &&
              (b.x <= b.leftBound + 1.5 || b.x >= b.rightBound - 1.5) &&
              (phys.shoveTimer > 0 || Math.abs(b.vx) > 55 || Math.abs(b.initVx) > 55)
            ) {
              phys.envHitCooldown = 0.55;
              const bounceDir: -1 | 1 = b.x <= b.leftBound + 1.5 ? 1 : -1;
              const wallForce = clamp(Math.max(Math.abs(b.vx), Math.abs(b.initVx)) / 145, 0.65, 1.4);
              const wallDmg = Math.round(24 * wallForce);
              phys.currentMps = Math.max(22, phys.currentMps * 0.88);
              this.audio.playHeavyImpact(1.0);
              this.audio.playSpark();
              this.triggerDirectionalShake(bounceDir, 0, 0.48);
              this.applyRankingRivalDamage(
                b.slotIndex,
                wallDmg,
                bounceDir,
                'WALL SLAM!',
                b.x - bounceDir * (b.w * 0.48),
                b.y,
                true
              );
            }
          }
          if (b.velDirty) {
            if (Math.abs(b.vx - b.initVx) > 0.5) {
              phys.lateralVx = clamp(b.vx, -240, 240);
              phys.shoveTimer = Math.max(phys.shoveTimer, 0.22);
            }
            if (Math.abs(b.vy - b.initVy) > 0.5) {
              const rrMaxMtv = Math.max(540, this.player.speedKmh * 1.15);
              const nextKmh = clamp(-b.vy / PX_PER_KMH, 55, rrMaxMtv);
              phys.currentMps = (nextKmh / 3.6) * DISTANCE_METERS_PER_KMH_FACTOR;
            }
          }
          if (Math.abs(b.tiltNudge) > 0.01) {
            const prevRot = this.rankingRivalVisualRotMap.get(b.slotIndex) ?? 0;
            this.rankingRivalVisualRotMap.set(
              b.slotIndex,
              clamp(prevRot + b.tiltNudge * 0.5, -0.48, 0.48)
            );
          }
        }
      } else if (b.kind === 'traffic' && b.car) {
        const car = b.car;
        if (b.dirty) {
          car.roadOffsetX = b.roadOffsetX;
          car.x = b.x;
          car.y = b.y;
        }
        if (b.velDirty) {
          if (Math.abs(b.vx - b.initVx) > 0.5) {
            car.lateralVx = clamp(b.vx, b.isMoto ? -320 : -240, b.isMoto ? 320 : 240);
            car.shovedByPlayerTimer = Math.max(car.shovedByPlayerTimer ?? 0, 0.3);
          }
          if (Math.abs(b.vy - b.initVy) > 0.5) {
            const minSpd = car.isRoadblockCruiser ? 0 : 40;
            car.speedKmh = clamp(-b.vy / PX_PER_KMH, minSpd, 420);
          }
        }
        if (Math.abs(b.tiltNudge) > 0.01) {
          const prevRot = this.trafficVisualRotMap.get(car.id) ?? 0;
          this.trafficVisualRotMap.set(car.id, clamp(prevRot + b.tiltNudge * 0.5, -0.45, 0.45));
        }
      }
    }
  }

  private stepVisualRotations(dt: number): void {
    const leanSmoothRate = 1 - Math.pow(1 - 0.16, clamp(dt * 60, 0.25, 2.5));
    const speedGripFactor = clamp(this.player.speedKmh / 220, 0.25, 1.15);

    // 1. Jogador: combina esterço com curvatura ativa (currentCurve) via lerp suave em ângulo arcade discreto
    const steerTilt = this.player.steerAngle * 0.13;
    const curveLean = clamp(this.currentCurve * 0.14 * speedGripFactor, -0.12, 0.12);
    const driftTilt = (this.player.driftAngle ?? 0) * 0.14;
    const velTilt = clamp(this.player.vx / 280, -1, 1) * 0.03;
    const hasImpactOrSkid =
      (this.player.recoilTimer ?? 0) > 0 || (this.player.skidTimer > 0 && this.player.skidDir !== 0);
    const recoilSpin =
      (this.player.recoilTimer ?? 0) > 0
        ? clamp((this.player.recoilVx ?? 0) / 210, -1, 1) *
          (0.14 + Math.sin(this.animTime * 30) * 0.09)
        : 0;
    const skidKick =
      this.player.skidTimer > 0 && this.player.skidDir !== 0
        ? this.player.skidDir * 0.11 * clamp(this.player.skidTimer / 0.75, 0, 1)
        : 0;
    const maxLeanRad = hasImpactOrSkid ? 0.34 : 0.22;
    const targetPlayerRot = clamp(
      steerTilt + curveLean + driftTilt + velTilt + recoilSpin + skidKick,
      -maxLeanRad,
      maxLeanRad
    );
    this.playerVisualRot += (targetPlayerRot - this.playerVisualRot) * leanSmoothRate;

    // 2. Nêmesis: inclinação por velocidade lateral/esterço + alinhamento local com a curva no próprio Y
    if (!this.nemesis.isNeutralized) {
      const nemCurveLean = clamp(this.getRoadLocalSlopeAtY(this.nemesis.y) * 0.42 + this.currentCurve * 0.08, -0.14, 0.14);
      const nemBase =
        this.nemesis.steerAngle * 0.13 + clamp((this.nemesis.vx ?? 0) / 160, -1, 1) * 0.06 + nemCurveLean;
      const nemCounter =
        this.nemesisOrganicAi.counterSteerTimer > 0 && this.nemesisOrganicAi.counterSteerDir !== 0
          ? this.nemesisOrganicAi.counterSteerDir *
            0.22 *
            clamp(this.nemesisOrganicAi.counterSteerTimer / 0.42, 0, 1)
          : 0;
      const nemBump =
        this.nemesis.bumpFlashTimer > 0
          ? Math.sin(this.animTime * 30) * 0.18 * clamp(this.nemesis.bumpFlashTimer / 0.24, 0, 1)
          : 0;
      const targetNemRot = clamp(nemBase + nemCounter + nemBump, -0.45, 0.45);
      this.nemesisVisualRot += (targetNemRot - this.nemesisVisualRot) * (1 - Math.exp(-15 * dt));
    } else {
      this.nemesisVisualRot = 0;
    }

    // 3. Rival Boss (Takedown)
    if (this.rival && !this.rival.isNeutralized && !this.rival.destroyed) {
      const rivalCurveLean = clamp(this.getRoadLocalSlopeAtY(this.rival.y) * 0.42 + this.currentCurve * 0.08, -0.14, 0.14);
      const rBase =
        this.rival.steerAngle * 0.13 + clamp((this.rival.lateralVx ?? 0) / 160, -1, 1) * 0.06 + rivalCurveLean;
      const rCounter =
        this.rivalOrganicAi.counterSteerTimer > 0 && this.rivalOrganicAi.counterSteerDir !== 0
          ? this.rivalOrganicAi.counterSteerDir *
            0.22 *
            clamp(this.rivalOrganicAi.counterSteerTimer / 0.42, 0, 1)
          : 0;
      const rBump =
        this.rival.hitFlashTimer > 0
          ? Math.sin(this.animTime * 28) * 0.16 * clamp(this.rival.hitFlashTimer / 0.24, 0, 1)
          : 0;
      const targetRivalRot = clamp(rBase + rCounter + rBump, -0.45, 0.45);
      this.rivalBossVisualRot += (targetRivalRot - this.rivalBossVisualRot) * (1 - Math.exp(-15 * dt));
    } else {
      this.rivalBossVisualRot = 0;
    }

    // 4. Rivais do Ranking
    const activeSlots = new Set<number>();
    this.rankingRivalPhysics.forEach((phys, slotIdx) => {
      activeSlots.add(slotIdx);
      const rrApproxY = this.player.y - (phys.lastDistanceMeters - this.distanceMeters) * WORLD_PX_PER_METER;
      const rrCurveLean = clamp(this.getRoadLocalSlopeAtY(rrApproxY) * 0.42 + this.currentCurve * 0.08, -0.14, 0.14);
      const base = phys.steerAngle * 0.13 + clamp(phys.lateralVx / 165, -1, 1) * 0.08 + rrCurveLean;
      const counter =
        phys.counterSteerTimer > 0 && phys.counterSteerDir !== 0
          ? phys.counterSteerDir * 0.24 * clamp(phys.counterSteerTimer / 0.42, 0, 1)
          : 0;
      const bump =
        phys.shoveTimer > 0 || phys.hitFlashTimer > 0
          ? Math.sin(this.animTime * 28 + slotIdx) *
            0.18 *
            clamp(Math.max(phys.shoveTimer, phys.hitFlashTimer) / 0.35, 0, 1)
          : 0;
      const target = clamp(base + counter + bump, -0.48, 0.48);
      const prev = this.rankingRivalVisualRotMap.get(slotIdx) ?? 0;
      this.rankingRivalVisualRotMap.set(slotIdx, prev + (target - prev) * (1 - Math.exp(-15 * dt)));
    });
    for (const slotIdx of this.rankingRivalVisualRotMap.keys()) {
      if (!activeSlots.has(slotIdx)) {
        this.rankingRivalVisualRotMap.delete(slotIdx);
      }
    }

    // 5. Todo o Tráfego (Polícia, Motos, Tráfego Civil e Pesados) com alinhamento suave à curva da pista
    const activeTrafficIds = new Set<number>();
    for (let i = 0; i < this.traffic.length; i++) {
      const car = this.traffic[i];
      if (car.wrecked) continue;
      activeTrafficIds.add(car.id);
      let base = 0;
      if (car.kind === 'police') {
        const polAi = this.policeAiMap.get(car.id);
        const latVel = polAi ? polAi.steerVx : car.lateralVx ?? 0;
        base = clamp(latVel / 150, -1, 1) * (car.isMotorcycle ? 0.24 : 0.16);
      } else {
        const laneDiff = car.targetLane - car.lane;
        const laneHint = car.changingLane
          ? Math.sign(laneDiff) * 0.14
          : car.signalDir !== 0
            ? car.signalDir * 0.05
            : 0;
        const velHint = clamp((car.lateralVx ?? 0) / 145, -1, 1) * (car.isMotorcycle ? 0.22 : 0.14);
        const weaveHint = car.isMotorcycle
          ? Math.cos(this.animTime * 2.6 + car.flashPhase) * 0.14
          : 0;
        base = velHint + laneHint + weaveHint;
      }
      const carCurveLean = clamp(this.getRoadLocalSlopeAtY(car.y) * 0.40, -0.14, 0.14);
      const shoveWobble =
        (car.shovedByPlayerTimer ?? 0) > 0
          ? Math.sin(this.animTime * 26 + car.id) *
            0.2 *
            clamp((car.shovedByPlayerTimer ?? 0) / 0.5, 0, 1)
          : 0;
      const maxTilt = car.kind === 'truck' ? 0.22 : car.isMotorcycle ? 0.38 : 0.45;
      const target = clamp(base + carCurveLean + shoveWobble, -maxTilt, maxTilt);
      const prev = this.trafficVisualRotMap.get(car.id) ?? 0;
      this.trafficVisualRotMap.set(car.id, prev + (target - prev) * (1 - Math.exp(-14 * dt)));
    }
    for (const id of this.trafficVisualRotMap.keys()) {
      if (!activeTrafficIds.has(id)) {
        this.trafficVisualRotMap.delete(id);
      }
    }
  }

  private getOnTrackCarDrawSize(sprite: HTMLCanvasElement, scaleOverride?: number): { w: number; h: number } {
    if (sprite.height >= 90) {
      // Sculpted 48x96 widebody Rival/Nemesis sprites -> imposing ~31x61 proportional presence in 48px lane
      const s = scaleOverride ?? 0.64;
      return { w: Math.round(sprite.width * s), h: Math.round(sprite.height * s) };
    }
    if (sprite.height >= 72) {
      // Sculpted 40x80 Player sprites -> crisp 28x56 (+27%) proportional footprint in 48px lane
      const s = scaleOverride ?? 0.7;
      return { w: Math.round(sprite.width * s), h: Math.round(sprite.height * s) };
    }
    return { w: Math.round(sprite.width * 1.27), h: Math.round(sprite.height * 1.27) };
  }

  private drawPixelCrown(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    const x = Math.round(cx - 4);
    const y = Math.round(cy - 3);
    ctx.fillStyle = '#090b10';
    ctx.fillRect(x - 1, y - 1, 11, 8);
    // 3-peak golden pixel crown
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(x, y + 4, 9, 2);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(x, y + 1, 2, 4);
    ctx.fillRect(x + 3, y, 3, 5);
    ctx.fillRect(x + 7, y + 1, 2, 4);
    ctx.fillRect(x, y + 3, 9, 2);
    // Bright gold crown tips & ruby center gem
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(x, y + 1, 1, 1);
    ctx.fillRect(x + 4, y, 1, 1);
    ctx.fillRect(x + 8, y + 1, 1, 1);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(x + 4, y + 3, 1, 1);
  }

  private drawPixelSkull(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    const x = Math.round(cx - 4);
    const y = Math.round(cy - 4);
    ctx.fillStyle = '#090b10';
    ctx.fillRect(x, y, 8, 8);
    // Bone-white pixel cranium & jaw
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(x + 1, y + 1, 6, 4);
    ctx.fillRect(x + 2, y + 5, 4, 2);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(x + 1, y + 4, 6, 1);
    // Glowing crimson eye sockets & jaw teeth
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(x + 2, y + 2, 1, 2);
    ctx.fillRect(x + 5, y + 2, 1, 2);
    ctx.fillStyle = '#090b10';
    ctx.fillRect(x + 3, y + 6, 1, 1);
    ctx.fillRect(x + 5, y + 6, 1, 1);
  }

  private drawSegmentedBossHpBar(
    ctx: CanvasRenderingContext2D,
    cx: number,
    y: number,
    barW: number,
    barH: number,
    ratio: number,
    segments: number,
    highColor: string,
    midColor: string,
    lowColor: string
  ): void {
    const bx = Math.round(cx - barW / 2);
    const clamped = clamp(ratio, 0, 1);
    ctx.fillStyle = '#07090f';
    ctx.fillRect(bx - 1, y - 1, barW + 2, barH + 2);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(bx, y, barW, barH);

    const fillW = clamped > 0 ? Math.max(1, Math.round(barW * clamped)) : 0;
    if (fillW > 0) {
      const fillColor = clamped > 0.55 ? highColor : clamped > 0.25 ? midColor : lowColor;
      ctx.fillStyle = fillColor;
      ctx.fillRect(bx, y, fillW, barH);
      // Crisp 1px top specular highlight
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.fillRect(bx, y, fillW, 1);
    }

    // Crisp 1px dark vertical segment dividers
    ctx.fillStyle = '#090b10';
    for (let s = 1; s < segments; s++) {
      const sx = bx + Math.round((barW * s) / segments);
      ctx.fillRect(sx, y, 1, barH);
    }
  }

  private drawBossOvalUnderglow(
    ctx: CanvasRenderingContext2D,
    drawW: number,
    drawH: number,
    outerRgba: string,
    innerRgba: string
  ): void {
    // Smooth translucent oval Neon Underglow (ZERO boxy rectangles!)
    ctx.fillStyle = outerRgba;
    ctx.beginPath();
    ctx.ellipse(0, 1, drawW * 0.74, drawH * 0.58, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = innerRgba;
    ctx.beginPath();
    ctx.ellipse(0, 1, drawW * 0.56, drawH * 0.49, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawBossDualNitroFlames(
    ctx: CanvasRenderingContext2D,
    drawH: number,
    outerColor: string,
    midColor: string,
    coreColor: string,
    haloRgba: string,
    intensity = 1,
    drawW = 31
  ): void {
    const baseY = Math.round(drawH / 2) - 2;
    const flameLen = Math.round((15 + Math.sin(this.animTime * 54) * 4) * intensity);
    const flick = Math.floor(this.animTime * 40) % 2 === 0;
    const exOff = Math.max(5, Math.round(drawW * 0.19));

    // Translucent oval exhaust backwash glow on the asphalt
    ctx.fillStyle = haloRgba;
    ctx.beginPath();
    ctx.ellipse(0, baseY + flameLen * 0.45, 11, Math.max(8, flameLen * 0.65), 0, 0, Math.PI * 2);
    ctx.fill();

    for (const ex of [-exOff, exOff]) {
      // Outer flame plume
      ctx.fillStyle = outerColor;
      ctx.beginPath();
      ctx.moveTo(ex - 3, baseY);
      ctx.lineTo(ex + 3, baseY);
      ctx.lineTo(ex, baseY + flameLen + (flick ? 4 : 2));
      ctx.closePath();
      ctx.fill();

      // Intense mid plasma jet
      ctx.fillStyle = midColor;
      ctx.beginPath();
      ctx.moveTo(ex - 2, baseY);
      ctx.lineTo(ex + 2, baseY);
      ctx.lineTo(ex, baseY + Math.max(6, flameLen - 2));
      ctx.closePath();
      ctx.fill();

      // White-hot core spear
      ctx.fillStyle = coreColor;
      ctx.fillRect(ex - 1, baseY, 2, Math.max(4, Math.round(flameLen * 0.48)));
    }
  }

  /**
   * Chama de escapamento em pixel art (azul/laranja vibrante) desenhada atrás de Rivais e Nêmesis
   * sempre que isUsingNitro === true para leitura imediata na pista.
   */
  private renderRivalNitroExhaustFlame(
    ctx: CanvasRenderingContext2D,
    drawW: number,
    drawH: number,
    seed = 0
  ): void {
    const baseY = Math.round(drawH / 2) - 1;
    const pulse = Math.sin(this.animTime * 66 + seed * 1.7);
    const flameLen = 20 + Math.floor(pulse * 5);
    const flick = Math.floor(this.animTime * 44 + seed) % 2 === 0;
    const exLeft = -Math.max(5, Math.round(drawW * 0.21));
    const exRight = Math.max(3, Math.round(drawW * 0.21) - 3);

    // Brilho sutil no asfalto logo atrás do escapamento
    ctx.fillStyle = flick ? 'rgba(56, 189, 248, 0.34)' : 'rgba(249, 115, 22, 0.34)';
    ctx.fillRect(exLeft - 2, baseY, exRight - exLeft + 7, Math.max(8, Math.round(flameLen * 0.7)));

    for (const ex of [exLeft, exRight]) {
      const seg1 = Math.max(5, Math.floor(flameLen * 0.38));
      const seg2 = Math.max(5, Math.floor(flameLen * 0.34));
      const seg3 = Math.max(4, flameLen - seg1 - seg2);

      // Halo externo azul elétrico em pixel art (4px -> 3px -> 1px)
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(ex - 1, baseY, 5, seg1 + 2);
      ctx.fillRect(ex, baseY + seg1, 3, seg2 + 2);
      ctx.fillRect(ex + 1, baseY + seg1 + seg2, 1, seg3 + 3);

      // Jato médio azul-ciano / laranja vibrante alternando em alta frequência
      ctx.fillStyle = flick ? '#38bdf8' : '#f97316';
      ctx.fillRect(ex, baseY, 3, seg1 + Math.floor(seg2 * 0.78));
      ctx.fillRect(ex + 1, baseY + seg1 + Math.floor(seg2 * 0.78), 1, Math.max(3, seg3));

      // Língua interna laranja quente
      ctx.fillStyle = flick ? '#fb923c' : '#38bdf8';
      ctx.fillRect(ex + 1, baseY + 2, 2, Math.max(6, Math.floor(flameLen * 0.56)));

      // Núcleo incandescente branco/amarelo na saída do escapamento
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(ex, baseY, 3, 3);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(ex + 1, baseY, 1, Math.max(5, Math.floor(flameLen * 0.42)));

      // Fagulha pixel art solta na ponta da chama
      const sparkOffset = (Math.floor(this.animTime * 36 + seed + ex) % 5) + 2;
      ctx.fillStyle = flick ? '#fb923c' : '#38bdf8';
      ctx.fillRect(ex + (flick ? 0 : 2), baseY + flameLen + sparkOffset, 1, 2);
    }
  }

  private formatBossShortName(raw: string): string {
    return raw.replace(/\s*\([^)]*\)\s*/g, '').trim().toUpperCase();
  }

  private drawPixelDirectionArrow(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    isUp: boolean,
    color: string
  ): void {
    const x = Math.round(cx);
    const y = Math.round(cy);
    ctx.fillStyle = '#090b12';
    if (isUp) {
      ctx.fillRect(x - 1, y - 3, 3, 2);
      ctx.fillRect(x - 3, y - 1, 7, 2);
      ctx.fillRect(x - 4, y + 1, 9, 2);
      ctx.fillStyle = color;
      ctx.fillRect(x, y - 2, 1, 1);
      ctx.fillRect(x - 1, y - 1, 3, 1);
      ctx.fillRect(x - 2, y, 5, 1);
      ctx.fillRect(x - 3, y + 1, 7, 1);
    } else {
      ctx.fillRect(x - 4, y - 2, 9, 2);
      ctx.fillRect(x - 3, y, 7, 2);
      ctx.fillRect(x - 1, y + 2, 3, 2);
      ctx.fillStyle = color;
      ctx.fillRect(x - 3, y - 1, 7, 1);
      ctx.fillRect(x - 2, y, 5, 1);
      ctx.fillRect(x - 1, y + 1, 3, 1);
      ctx.fillRect(x, y + 2, 1, 1);
    }
  }

  private renderBossOffscreenTracker(
    ctx: CanvasRenderingContext2D,
    opts: {
      kind: 'rival' | 'nemesis';
      name: string;
      x: number;
      isAhead: boolean;
      distanceMeters: number;
      hudSafeTop: number;
    }
  ): void {
    const blink = Math.floor(this.animTime * 10) % 2 === 0;
    const sign = opts.isAhead ? '+' : '-';
    const dist = Math.max(1, Math.round(opts.distanceMeters));
    const nameText = this.formatBossShortName(opts.name);
    const distText = `${sign}${dist}m`;
    const isNemesis = opts.kind === 'nemesis';

    ctx.save();
    ctx.font = formatCanvasFont(8, true);
    const nameW = Math.ceil(ctx.measureText(nameText).width);
    const distW = Math.ceil(ctx.measureText(distText).width);
    const padX = 7;
    const iconSlot = 12;
    const arrowSlot = 13;
    const boxW = Math.max(96, Math.min(CANVAS_W - 24, iconSlot + nameW + arrowSlot + distW + padX * 2 + 4));
    const boxH = 18;
    const camOff = Math.round(this.cameraOffsetX);
    const cx = clamp(
      Math.round(opts.x),
      camOff + Math.ceil(boxW / 2) + 8,
      camOff + CANVAS_W - Math.ceil(boxW / 2) - 8
    );
    const by = opts.isAhead ? opts.hudSafeTop + 4 : this.canvasH - 42;
    const bx = Math.round(cx - boxW / 2);

    // Compact dark arcade bevel badge
    ctx.fillStyle = isNemesis ? 'rgba(20, 6, 26, 0.92)' : 'rgba(11, 14, 24, 0.92)';
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.strokeStyle = isNemesis
      ? blink
        ? '#ef4444'
        : '#a855f7'
      : blink
        ? '#facc15'
        : '#f97316';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx + 0.5, by + 0.5, boxW - 1, boxH - 1);

    // Top 1px arcade accent highlight strip
    ctx.fillStyle = isNemesis ? 'rgba(239, 68, 68, 0.32)' : 'rgba(250, 204, 21, 0.28)';
    ctx.fillRect(bx + 1, by + 1, boxW - 2, 2);

    // Pixel-art Crown (Rival) or Skull (Nemesis) icon
    if (isNemesis) {
      this.drawPixelSkull(ctx, bx + 9, by + 9);
    } else {
      this.drawPixelCrown(ctx, bx + 9, by + 9);
    }

    const labelColor = isNemesis
      ? blink
        ? '#fecaca'
        : '#f5d0fe'
      : blink
        ? '#fef08a'
        : '#fdba74';
    const arrowColor = isNemesis
      ? blink
        ? '#ef4444'
        : '#c084fc'
      : blink
        ? '#facc15'
        : '#fb923c';

    // Crisp boss name + pixel-art directional arrow + exact meters
    ctx.textAlign = 'left';
    ctx.fillStyle = labelColor;
    const nameX = bx + iconSlot + 5;
    ctx.fillText(nameText, nameX, by + 12);

    const arrowCx = nameX + nameW + 7;
    this.drawPixelDirectionArrow(ctx, arrowCx, by + 9, opts.isAhead, arrowColor);

    ctx.fillStyle = '#ffffff';
    ctx.fillText(distText, arrowCx + 7, by + 12);
    ctx.restore();
  }

  private renderVsClashBanner(ctx: CanvasRenderingContext2D): void {
    const vb = this.vsBanner;
    if (!vb || vb.timer <= 0) return;

    const elapsed = vb.maxTimer - vb.timer;
    const fadeIn = clamp(elapsed / 0.16, 0, 1);
    const fadeOut = clamp(vb.timer / 0.28, 0, 1);
    const alpha = Math.min(fadeIn, fadeOut);
    if (alpha <= 0.02) return;

    const hudSafeTop = Math.max(
      this.getHorizonTopY() + HORIZON_HEIGHT_PX + 10,
      Math.round(this.canvasH * 0.19)
    );
    const slideX = Math.round((1 - fadeIn) * 42);
    const isNemesis = vb.kind === 'nemesis';
    const bannerH = 46;
    const bannerW = CANVAS_W - 20;
    const bx = 10 + slideX;
    const by = hudSafeTop + 8;
    const cx = Math.round(bx + bannerW / 2);
    const pulse = 0.5 + 0.5 * Math.sin(this.animTime * 20);

    ctx.save();
    ctx.globalAlpha = alpha;

    // Semi-transparent 16-bit arcade horizontal strip (never blocks visibility or control)
    const bgGrad = ctx.createLinearGradient(bx, by, bx + bannerW, by);
    if (isNemesis) {
      bgGrad.addColorStop(0, 'rgba(24, 6, 28, 0.80)');
      bgGrad.addColorStop(0.5, 'rgba(69, 10, 26, 0.88)');
      bgGrad.addColorStop(1, 'rgba(24, 6, 28, 0.80)');
    } else {
      bgGrad.addColorStop(0, 'rgba(9, 13, 28, 0.80)');
      bgGrad.addColorStop(0.5, 'rgba(30, 20, 44, 0.88)');
      bgGrad.addColorStop(1, 'rgba(9, 13, 28, 0.80)');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(bx, by, bannerW, bannerH);

    // Subtle Neo Geo diagonal speed stripes inside banner
    ctx.fillStyle = isNemesis ? 'rgba(239, 68, 68, 0.11)' : 'rgba(250, 204, 21, 0.10)';
    for (let sx = bx + 8; sx < bx + bannerW - 12; sx += 26) {
      ctx.beginPath();
      ctx.moveTo(sx, by + bannerH);
      ctx.lineTo(sx + 10, by);
      ctx.lineTo(sx + 16, by);
      ctx.lineTo(sx + 6, by + bannerH);
      ctx.closePath();
      ctx.fill();
    }

    // Double arcade top & bottom neon trim bars
    const borderMain = isNemesis
      ? pulse > 0.5
        ? '#ef4444'
        : '#c084fc'
      : pulse > 0.5
        ? '#facc15'
        : '#fb923c';
    ctx.fillStyle = borderMain;
    ctx.fillRect(bx, by, bannerW, 2);
    ctx.fillRect(bx, by + bannerH - 2, bannerW, 2);
    ctx.fillStyle = isNemesis ? '#7e22ce' : '#ea580c';
    ctx.fillRect(bx, by + 2, bannerW, 1);
    ctx.fillRect(bx, by + bannerH - 3, bannerW, 1);

    // Left & right pixel-art boss emblem icons
    if (isNemesis) {
      this.drawPixelSkull(ctx, bx + 14, by + Math.round(bannerH / 2));
      this.drawPixelSkull(ctx, bx + bannerW - 14, by + Math.round(bannerH / 2));
    } else {
      this.drawPixelCrown(ctx, bx + 14, by + Math.round(bannerH / 2));
      this.drawPixelCrown(ctx, bx + bannerW - 14, by + Math.round(bannerH / 2));
    }

    // Headline row ("DUELO RIVAL: VOCÊ VS KAITO" or "ALERTA DE NÊMESIS! • KAITO") with safe width auto-fit
    const shortOpp = this.formatBossShortName(vb.opponentName);
    const mainLine = isNemesis
      ? `${vb.headline} ${shortOpp}`
      : `${vb.headline}: VOCÊ VS ${shortOpp}`;
    const maxTextW = bannerW - 44;
    let headlineSize = 11;
    ctx.font = formatCanvasFont(headlineSize, true);
    while (headlineSize > 8 && ctx.measureText(mainLine).width > maxTextW) {
      headlineSize -= 1;
      ctx.font = formatCanvasFont(headlineSize, true);
    }
    ctx.textAlign = 'center';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.strokeText(mainLine, cx, by + 17, maxTextW);
    ctx.fillStyle = isNemesis ? '#fecaca' : '#fef08a';
    ctx.fillText(mainLine, cx, by + 17, maxTextW);

    // Subtitle row 1: Boss Title
    ctx.font = formatCanvasFont(8, true);
    ctx.lineWidth = 2;
    ctx.strokeText(vb.title, cx, by + 29, maxTextW);
    ctx.fillStyle = isNemesis ? '#e9d5ff' : '#fb923c';
    ctx.fillText(vb.title, cx, by + 29, maxTextW);

    // Subtitle row 2: Driving style badge
    const styleLine = `ESTILO: ${vb.drivingStyle}`;
    ctx.font = formatCanvasFont(7, true);
    ctx.strokeText(styleLine, cx, by + 40, maxTextW);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(styleLine, cx, by + 40, maxTextW);

    ctx.restore();
  }

  private renderNemesisCar(ctx: CanvasRenderingContext2D, _stageNeon: boolean): void {
    const hudSafeTop = Math.max(
      this.getHorizonTopY() + HORIZON_HEIGHT_PX + 6,
      Math.round(this.canvasH * 0.175) + 4
    );
    const shortBossName = this.formatBossShortName(
      this.nemesis.bossName ?? RIVAL_BOSSES[this.stageId]?.name ?? 'CAÇADOR'
    );
    const isKoSpinning =
      this.nemesisKoSpinTimer > 0 && (this.nemesis.isNeutralized || this.nemesis.phase !== 'duel');
    if (this.nemesis.isNeutralized && !isKoSpinning) {
      return;
    }
    const nemDrawX = isKoSpinning ? this.nemesisKoX : this.nemesis.x;
    const nemDrawY = isKoSpinning ? this.nemesisKoY : this.nemesis.y;

    // Off-screen directional tracker when Nemesis leaves viewport (skip during KO spin-out)
    if (!isKoSpinning && (nemDrawY < hudSafeTop - 12 || nemDrawY > this.canvasH + 14)) {
      const isAhead = nemDrawY < hudSafeTop - 12;
      const distMeters = Math.max(1, Math.round(Math.abs(this.player.y - nemDrawY) * METERS_PER_WORLD_PX));
      this.renderBossOffscreenTracker(ctx, {
        kind: 'nemesis',
        name: this.nemesis.bossName ? shortBossName : 'NÊMESIS',
        x: nemDrawX,
        isAhead,
        distanceMeters: distMeters,
        hudSafeTop,
      });
      return;
    }

    const fleetNemSprite = this.getLockedNemesisFleetSprite();
    const nSet = this.nemesis.bossCarId
      ? this.sprites.playerCars[this.nemesis.bossCarId] ?? this.sprites.nemesisCar
      : this.sprites.nemesisCar;
    const resolvedNem = resolveValidatedRivalSprite(
      this.sprites,
      0,
      this.nemesis.steerAngle,
      fleetNemSprite,
      nSet
    );
    const sprite = resolvedNem.sprite;
    const { w: drawW, h: drawH } = resolvedNem.isFleet
      ? this.getFleetCarDrawSize(sprite, 61, 25, 35)
      : this.getOnTrackCarDrawSize(sprite);
    const isTelegraphing = !isKoSpinning && (this.nemesis.sideRamTelegraphTimer ?? 0) > 0;
    const isLunging = !isKoSpinning && (this.nemesis.sideRamLungeTimer ?? 0) > 0;

    ctx.save();
    ctx.translate(Math.round(nemDrawX), Math.round(nemDrawY));
    if (isKoSpinning) {
      ctx.rotate(this.nemesisKoSpinAngle);
    } else if (Math.abs(this.nemesisVisualRot) > 0.005) {
      ctx.rotate(this.nemesisVisualRot);
    }

    // Soft grounded drop shadow beneath chassis (no colored ellipse/aura)
    this.drawVehicleDropShadow(ctx, Math.round(drawW * 0.92), Math.round(drawH * 0.94));

    const headBaseY = -Math.round(drawH * 0.46);
    if (!isKoSpinning) {
      // Intense forward twin headlight beams projecting ahead of Nemesis nose
      for (const hx of [-Math.round(drawW * 0.24), Math.round(drawW * 0.24)]) {
        const beamGrad = ctx.createLinearGradient(hx, headBaseY, hx, headBaseY - 56);
        beamGrad.addColorStop(0, 'rgba(254, 202, 202, 0.38)');
        beamGrad.addColorStop(0.35, 'rgba(254, 240, 138, 0.20)');
        beamGrad.addColorStop(1, 'rgba(254, 240, 138, 0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(hx - 2, headBaseY);
        ctx.lineTo(hx - 11, headBaseY - 56);
        ctx.lineTo(hx + 11, headBaseY - 56);
        ctx.lineTo(hx + 2, headBaseY);
        ctx.closePath();
        ctx.fill();
      }

      // Chama de Nitro azul/laranja vibrante em pixel art sempre que KAITO dispara Nitro ativo
      const nemNosSurge = this.nemesisOrganicAi.tacticalNosTimer > 0;
      if (this.nemesis.isUsingNitro) {
        this.renderRivalNitroExhaustFlame(ctx, drawW, drawH, 7);
      } else if (isLunging || isTelegraphing || nemNosSurge || this.nemesis.phase === 'duel') {
        this.drawBossDualNitroFlames(
          ctx,
          drawH,
          '#991b1b',
          '#ef4444',
          '#fef08a',
          'rgba(220, 38, 38, 0.28)',
          isLunging || nemNosSurge ? 1.25 : 0.85,
          drawW
        );
      }
    }

    if (resolvedNem.isFleet) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
    } else {
      ctx.imageSmoothingEnabled = false;
    }
    drawValidatedSprite(
      ctx,
      sprite,
      Math.round(-drawW / 2),
      Math.round(-drawH / 2),
      drawW,
      drawH,
      getSafeDefaultRivalSprite(this.sprites)
    );

    if (!isKoSpinning) {
      // Intense glowing twin projector headlight flares at the front bumper corners
      for (const hx of [-Math.round(drawW * 0.24), Math.round(drawW * 0.24)]) {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.55)';
        ctx.beginPath();
        ctx.arc(hx, headBaseY + 1, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fef2f2';
        ctx.fillRect(hx - 1, headBaseY, 2, 2);
      }
    }

    drawVehicleProgressiveDamageOverlay(ctx, {
      hp: isKoSpinning ? 0 : this.nemesis.hp,
      maxHp: this.nemesis.maxHp,
      width: drawW,
      height: drawH,
      isPolice: false,
      isWrecked: isKoSpinning,
      animTime: this.animTime,
      seed: 77,
    });

    // Side directional telegraph chevron during 0.35s committed shove/PIT wind-up
    if (isTelegraphing && this.nemesis.sideRamDir && Math.floor(this.animTime * 24) % 2 === 0) {
      const sDir = this.nemesis.sideRamDir;
      const tx = sDir > 0 ? Math.round(drawW / 2) + 2 : -Math.round(drawW / 2) - 5;
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(tx, -8, 3, 16);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(tx + 1, -5, 1, 10);
    }

    // Flash branco nítido na silhueta do sprite do Nêmesis ao receber impacto
    if (!isKoSpinning && this.nemesis.bumpFlashTimer > 0) {
      const flashAlpha = clamp(this.nemesis.bumpFlashTimer / 0.24, 0, 1) * 0.85;
      this.drawWhiteSpriteFlashOverlay(ctx, sprite, drawW, drawH, flashAlpha);
    } else if (isKoSpinning && this.nemesisKoSpinTimer > 1.12) {
      this.drawWhiteSpriteFlashOverlay(ctx, sprite, drawW, drawH, 0.72);
    }
    ctx.restore();

    if (isKoSpinning) {
      return;
    }

    // Overhead Boss Nameplate: [Pixel Skull] NÊMESIS • <NAME> + Clear 10-Segment Boss HP Bar
    const nemMaxHp = Math.max(950, this.nemesis.maxHp ?? 950);
    const nemHp = clamp(Math.round(this.nemesis.hp ?? nemMaxHp), 0, nemMaxHp);
    const nemPct = clamp(nemHp / Math.max(1, nemMaxHp), 0, 1);
    const nemInvuln = this.nemesisBossHitCooldown > 0;
    const label = `NÊMESIS • ${shortBossName}`;
    ctx.save();
    ctx.font = formatCanvasFont(7, true);
    const textW = Math.ceil(ctx.measureText(label).width);
    const boxW = Math.max(76, textW + 20);
    const barW = Math.max(66, Math.min(88, boxW - 8));
    const boxH = 22;
    const plateY =
      this.nemesis.y < hudSafeTop + 44
        ? Math.round(this.nemesis.y + drawH * 0.5 + 4)
        : Math.round(this.nemesis.y - drawH * 0.5 - 24);
    const camOff = Math.round(this.cameraOffsetX);
    const plateX = clamp(
      Math.round(this.nemesis.x),
      camOff + Math.ceil(boxW / 2) + 4,
      camOff + CANVAS_W - Math.ceil(boxW / 2) - 4
    );

    ctx.fillStyle = 'rgba(10, 6, 20, 0.94)';
    ctx.fillRect(Math.round(plateX - boxW / 2), plateY, boxW, boxH);
    ctx.strokeStyle = isTelegraphing
      ? '#ef4444'
      : nemInvuln && Math.floor(this.animTime * 20) % 2 === 0
        ? '#f8fafc'
        : '#c084fc';
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(plateX - boxW / 2) + 0.5, plateY + 0.5, boxW - 1, boxH - 1);

    this.drawPixelSkull(ctx, Math.round(plateX - boxW / 2) + 7, plateY + 6);
    ctx.fillStyle = isTelegraphing ? '#fca5a5' : '#f5d0fe';
    ctx.textAlign = 'left';
    ctx.fillText(label, Math.round(plateX - boxW / 2) + 13, plateY + 8);

    this.drawSegmentedBossHpBar(
      ctx,
      plateX,
      plateY + 12,
      barW,
      6,
      nemPct,
      10,
      nemInvuln ? '#e2e8f0' : '#c084fc',
      '#f97316',
      '#ef4444'
    );
    ctx.restore();
  }

  private renderNightHeadlights(ctx: CanvasRenderingContext2D, alpha = 1): void {
    const a = clamp(alpha, 0, 1);
    if (a <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = a;
    if (this.player.crashTimer <= 0) {
      const px = Math.round(this.player.x);
      const py = Math.round(this.player.y);
      const pRot = this.getPlayerRenderRotation();
      ctx.save();
      ctx.translate(px, py);
      if (Math.abs(pRot) > 0.002) {
        ctx.rotate(pRot);
      }
      // Soft wide twin headlight cone aligned 1:1 with player pivot and rotation
      ctx.fillStyle = 'rgba(254, 249, 195, 0.16)';
      ctx.beginPath();
      ctx.moveTo(-10, -24);
      ctx.lineTo(-40, -154);
      ctx.lineTo(40, -154);
      ctx.lineTo(10, -24);
      ctx.closePath();
      ctx.fill();

      // Focused left & right headlight beams
      ctx.fillStyle = 'rgba(254, 240, 138, 0.22)';
      for (let side = 0; side < 2; side++) {
        const hx = side === 0 ? -8 : 8;
        ctx.beginPath();
        ctx.moveTo(hx - 2, -24);
        ctx.lineTo(hx - 13, -96);
        ctx.lineTo(hx + 13, -96);
        ctx.lineTo(hx + 2, -24);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    const drawCarBeam = (cx: number, cy: number, halfH: number) => {
      ctx.beginPath();
      ctx.moveTo(cx - 7, cy - halfH);
      ctx.lineTo(cx - 24, cy - halfH - 76);
      ctx.lineTo(cx + 24, cy - halfH - 76);
      ctx.lineTo(cx + 7, cy - halfH);
      ctx.closePath();
      ctx.fill();
    };

    ctx.fillStyle = 'rgba(253, 224, 71, 0.13)';
    for (let i = 0; i < this.traffic.length; i++) {
      const car = this.traffic[i];
      if (!car.wrecked) {
        drawCarBeam(car.x, car.y, Math.round(car.height * 0.62));
      }
    }
    if (this.rival && !this.rival.isNeutralized && !this.rival.destroyed) {
      drawCarBeam(this.rival.x, this.rival.y, 26);
    }
    if (!this.nemesis.isNeutralized && (this.nemesis.phase === 'duel' || this.nemesis.phase === 'exiting')) {
      drawCarBeam(this.nemesis.x, this.nemesis.y, 26);
    }
    ctx.restore();
  }

  private getOnTrackTrafficDrawSize(
    sprite: HTMLCanvasElement,
    car: TrafficCar
  ): { w: number; h: number } {
    if (car.kind === 'police') {
      return { w: Math.round(sprite.width * 1.27), h: Math.round(sprite.height * 1.27) };
    }
    if (sprite.height >= 72 && sprite.height < 90) {
      return { w: Math.round(sprite.width * 0.7), h: Math.round(sprite.height * 0.7) };
    }
    if (sprite.width >= 36 || (car.isMotorcycle && sprite.width >= 20)) {
      return {
        w: Math.round(sprite.width * 0.64),
        h: Math.round(sprite.height * 0.64),
      };
    }
    return { w: Math.round(sprite.width * 1.27), h: Math.round(sprite.height * 1.27) };
  }

  private renderCrestWarningSigns(
    ctx: CanvasRenderingContext2D,
    trackId: AnyTrackId,
    progress: number,
    stageDist: number,
    horizonBottomY: number
  ): void {
    if (this.phase === 'title' || this.phase === 'garage') return;
    const markers = getTrackCrestSignMarkers(trackId);
    if (markers.length === 0) return;

    const cycleDist =
      ((this.distanceMeters % TRACK_CURVE_CYCLE_METERS) + TRACK_CURVE_CYCLE_METERS) %
      TRACK_CURVE_CYCLE_METERS;
    const halfCycle = TRACK_CURVE_CYCLE_METERS * 0.5;
    const minVisibleY = Math.max(horizonBottomY - 8, -18);
    const maxVisibleY = this.canvasH + 26;

    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      let deltaM = m.signDistanceMeters - cycleDist;
      if (deltaM < -halfCycle) deltaM += TRACK_CURVE_CYCLE_METERS;
      else if (deltaM > halfCycle) deltaM -= TRACK_CURVE_CYCLE_METERS;

      const signY = this.player.y - deltaM * WORLD_PX_PER_METER;
      if (signY < minVisibleY || signY > maxVisibleY) continue;

      const yProg = this.getProgressAtScreenY(signY, progress, stageDist);
      const b = getEffectiveRoadBoundsAtWorldY(
        trackId,
        this.getWorldYAtScreenY(signY),
        yProg,
        this.settings.mirrorMode,
        this.effectiveSectorLevel
      );
      const signX = Math.min(CANVAS_W - 14, Math.round(b.right + 14));
      const sy = Math.round(signY);

      ctx.save();
      // Poste metálico 16-bit
      ctx.fillStyle = '#334155';
      ctx.fillRect(signX - 1, sy + 6, 3, 12);
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(signX, sy + 6, 1, 12);

      // Losango amarelo de advertência viária (CRISTA / LOMBADA)
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.moveTo(signX, sy - 11);
      ctx.lineTo(signX + 11, sy);
      ctx.lineTo(signX, sy + 11);
      ctx.lineTo(signX - 11, sy);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(signX, sy - 9);
      ctx.lineTo(signX + 9, sy);
      ctx.lineTo(signX, sy + 9);
      ctx.lineTo(signX - 9, sy);
      ctx.closePath();
      ctx.fill();

      // Ícone pixel-art de lombada/crista em preto no centro do losango
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(signX - 5, sy + 2, 10, 2);
      ctx.fillRect(signX - 3, sy, 6, 2);
      ctx.fillRect(signX - 1, sy - 2, 2, 2);

      // Se houver curva logo após a crista, mostra micro-seta direcional acima do ícone
      if (m.hasCurveAfter && m.curveDirectionAfter !== 0) {
        const dir = this.settings.mirrorMode ? -m.curveDirectionAfter : m.curveDirectionAfter;
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(signX - 1, sy - 6, 2, 3);
        ctx.fillRect(dir > 0 ? signX + 1 : signX - 3, sy - 6, 2, 2);
      }
      ctx.restore();
    }
  }

  private renderTrafficCar(ctx: CanvasRenderingContext2D, car: TrafficCar): void {
    if (car.wrecked) {
      return;
    }

    let sprite: HTMLCanvasElement;
    let drawW: number;
    let drawH: number;
    const fleetEntry = this.getTrafficFleetSprite(car);
    const isFleetSprite = fleetEntry !== null;
    const isHiBitSprite = Boolean(fleetEntry?.isHiBit);
    const isInterceptorPolice = car.policeTier === 2 || car.policeTier === 4;
    if (fleetEntry) {
      sprite = fleetEntry.sprite;
      drawW = fleetEntry.drawW;
      drawH = fleetEntry.drawH;
    } else {
      if (car.kind === 'police') {
        const pIdx = Math.floor(car.flashPhase * 0.8) % 2;
        if (car.policeTier === 2) {
          sprite = this.sprites.policeInterceptorFrames[pIdx];
        } else if (car.policeTier === 4) {
          sprite = this.sprites.policeSwatFrames[pIdx];
        } else {
          sprite = this.sprites.policeFrames[pIdx];
        }
      } else if (car.kind === 'fuel_car') {
        const idx = Math.floor(car.flashPhase) % this.sprites.fuelCarFrames.length;
        sprite = this.sprites.fuelCarFrames[idx];
      } else if (car.variant === 'ambulance') {
        const aIdx = Math.floor(car.flashPhase * 0.9) % 2;
        sprite = this.sprites.ambulanceFrames[aIdx];
      } else if (
        car.variant &&
        this.sprites.trafficVariants?.[car.variant as keyof typeof TRAFFIC_VARIANT_CATALOG]
      ) {
        sprite = this.sprites.trafficVariants[car.variant as keyof typeof TRAFFIC_VARIANT_CATALOG];
      } else if (car.kind === 'yellow') {
        sprite = this.sprites.yellowCar;
      } else if (car.kind === 'blue') {
        sprite = this.sprites.blueCar;
      } else {
        sprite = this.sprites.truck;
      }
      ({ w: drawW, h: drawH } = this.getOnTrackTrafficDrawSize(sprite, car));
    }

    const dx = Math.round(car.x - drawW / 2);
    const dy = Math.round(car.y - drawH / 2);

    // Ocultação parcial 2.5D de veículos logo além do topo de uma crista em subida
    const crestBrowY = this.canvasH * 0.36;
    const crestHideFrac =
      this.activeCrestOcclusionFactor > 0.05 && car.y < crestBrowY
        ? clamp((crestBrowY - car.y) / 96, 0, 0.44) * this.activeCrestOcclusionFactor
        : 0;

    ctx.save();
    ctx.translate(Math.round(car.x), Math.round(car.y + crestHideFrac * drawH * 0.28));
    if (crestHideFrac > 0.02) {
      const visibleH = Math.max(8, Math.round(drawH * (1 - crestHideFrac)));
      ctx.beginPath();
      ctx.rect(-Math.ceil(drawW), -Math.ceil(drawH * 0.65), Math.ceil(drawW * 2), visibleH + Math.ceil(drawH * 0.15));
      ctx.clip();
    }
    if (car.pinballLaunched && car.spinAngle !== undefined) {
      ctx.rotate(car.spinAngle);
    } else if (car.spinTimer && car.spinDir) {
      const wobble = Math.sin(car.spinTimer * 26) * 0.28 + car.spinDir * 0.22;
      ctx.rotate(wobble);
    } else if (car.isRoadblockCruiser && car.roadblockAngle) {
      ctx.rotate(car.roadblockAngle);
    } else {
      const smoothRot = this.trafficVisualRotMap.get(car.id) ?? 0;
      if (Math.abs(smoothRot) > 0.005) {
        ctx.rotate(smoothRot);
      }
    }

    // Subtle dark cast shadow directly beneath the vehicle (zero colored ellipses/auras)
    if (crestHideFrac < 0.12) {
      this.drawVehicleDropShadow(ctx, Math.max(8, drawW - 3), Math.max(14, drawH - 3));
    }

    // Dual cyan-white exhaust jets when 3★-5★ Police Turbo burst is active
    if (car.kind === 'police') {
      const polAi = this.policeAiMap.get(car.id);
      if (polAi && polAi.turboTimer > 0) {
        const baseY = Math.round(drawH / 2) - 1;
        const fLen = 15 + Math.floor(Math.sin(this.animTime * 54 + car.id) * 4);
        const exOff = Math.max(4, Math.round(drawW * 0.2));
        for (let side = 0; side < 2; side++) {
          const ex = side === 0 ? -exOff : exOff - 2;
          ctx.fillStyle = 'rgba(14, 165, 233, 0.45)';
          ctx.fillRect(ex - 1, baseY, 4, fLen + 4);
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(ex, baseY, 2, fLen);
          ctx.fillStyle = '#e0f2fe';
          ctx.fillRect(ex, baseY, 1, Math.max(4, Math.floor(fLen * 0.55)));
        }
      }
    }

    if (isFleetSprite) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
    } else {
      ctx.imageSmoothingEnabled = false;
    }
    ctx.drawImage(sprite, Math.round(-drawW / 2), Math.round(-drawH / 2), drawW, drawH);

    // Detalhes procedurais das Frotas Regionais apenas quando NÃO houver sprite Hi-Bit dedicado
    const regionalSpec = isHiBitSprite ? null : getRegionalVehicleSpecById(car.variant);
    if (regionalSpec) {
      if (regionalSpec.region === 'br' && regionalSpec.category === 'taxi') {
        // Faixa lateral azul típica dos táxis amarelos do Rio de Janeiro + luminoso no teto
        ctx.fillStyle = '#0284c7';
        ctx.fillRect(Math.round(-drawW * 0.44), -Math.round(drawH * 0.18), 2, Math.round(drawH * 0.36));
        ctx.fillRect(Math.round(drawW * 0.44) - 2, -Math.round(drawH * 0.18), 2, Math.round(drawH * 0.36));
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(-3, -Math.round(drawH * 0.08), 6, 3);
      } else if (regionalSpec.isDekotoraNight) {
        // Caminhão Dekotora iluminado raro à noite no Japão (filetes neon magenta/ciano/ouro ao redor do baú)
        const pulse = 0.72 + 0.28 * Math.sin(this.animTime * 9 + car.id);
        const halfBx = Math.round(drawW * 0.44);
        const halfBy = Math.round(drawH * 0.44);
        ctx.strokeStyle = `rgba(244, 114, 182, ${pulse.toFixed(2)})`;
        ctx.lineWidth = 1.6;
        ctx.strokeRect(-halfBx, -halfBy + 6, halfBx * 2, halfBy * 2 - 8);
        ctx.fillStyle = '#38bdf8';
        for (let ly = -halfBy + 8; ly <= halfBy - 4; ly += 6) {
          ctx.fillRect(-halfBx - 1, ly, 2, 2);
          ctx.fillRect(halfBx - 1, ly, 2, 2);
        }
        ctx.fillStyle = '#fde047';
        ctx.fillRect(-halfBx + 2, -halfBy + 5, halfBx * 2 - 4, 2);
      } else if (regionalSpec.id === 'br_police_caveirao') {
        // Blindado Caveirão BOPE: pintura tática escura no teto e para-choque de impulsão reforçado
        ctx.fillStyle = 'rgba(15, 23, 42, 0.58)';
        ctx.fillRect(-Math.round(drawW * 0.38), -Math.round(drawH * 0.38), Math.round(drawW * 0.76), Math.round(drawH * 0.74));
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(-Math.round(drawW * 0.44), -Math.round(drawH * 0.48), Math.round(drawW * 0.88), 2.5);
      }
    }

    // Legacy police/siren giroflex rendering removed

    drawVehicleProgressiveDamageOverlay(ctx, {
      hp: car.hp,
      maxHp: car.maxHp,
      width: drawW,
      height: drawH,
      isPolice: car.kind === 'police',
      isMotorcycle: car.isMotorcycle,
      isWrecked: car.wrecked,
      animTime: this.animTime,
      seed: car.damageSeed ?? car.id,
    });

    if (car.hitFlashTimer && car.hitFlashTimer > 0 && Math.floor(this.animTime * 40) % 2 === 0) {
      ctx.fillStyle = isFleetSprite ? 'rgba(255, 255, 255, 0.45)' : 'rgba(255, 255, 255, 0.65)';
      if (isFleetSprite) {
        ctx.beginPath();
        ctx.ellipse(0, 0, drawW * 0.44, drawH * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(Math.round(-drawW / 2), Math.round(-drawH / 2), drawW, drawH);
      }
    }

    // Red brake lights when slowing down behind slower traffic
    if (car.isBraking) {
      const tailY = Math.round(drawH / 2 - 5);
      const wingX = Math.max(5, Math.round(drawW / 2 - 7));
      ctx.fillStyle = 'rgba(239, 68, 68, 0.55)';
      ctx.fillRect(-wingX - 2, tailY - 1, 7, 5);
      ctx.fillRect(wingX - 5, tailY - 1, 7, 5);
      ctx.fillStyle = '#ff1f3d';
      ctx.fillRect(-wingX, tailY, 4, 2);
      ctx.fillRect(wingX - 4, tailY, 4, 2);
      ctx.fillStyle = '#fecaca';
      ctx.fillRect(-wingX + 1, tailY, 2, 1);
      ctx.fillRect(wingX - 3, tailY, 2, 1);
    }
    ctx.restore();

    // Ultra-thin discrete micro-HP bar ONLY after first damage on any opponent (police, street racer, motorcycle)
    if (
      (car.kind === 'police' || car.isStreetRacer || car.isMotorcycle) &&
      !car.wrecked &&
      car.hp !== undefined &&
      car.maxHp &&
      car.hp > 0 &&
      car.hp < car.maxHp
    ) {
      const barW = car.policeTier === 4 ? 28 : car.kind === 'police' ? 22 : car.isMotorcycle ? 16 : 20;
      const bx = Math.round(car.x - barW / 2);
      const by = dy - 5;
      const ratio = clamp(car.hp / car.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(9, 11, 16, 0.85)';
      ctx.fillRect(bx - 1, by - 1, barW + 2, 4);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(bx, by, barW, 2);
      ctx.fillStyle =
        ratio < 0.45
          ? '#ef4444'
          : car.policeTier === 4
            ? '#f97316'
            : car.kind === 'police'
              ? '#38bdf8'
              : '#22c55e';
      ctx.fillRect(bx, by, Math.max(1, Math.round(barW * ratio)), 2);
    }

    // Crisp 0.35s side telegraph blinker on pursuing police cruiser right before a committed lunge/PIT
    if (car.kind === 'police' && !car.wrecked) {
      const polAi = this.policeAiMap.get(car.id);
      if (polAi && polAi.lungeState === 'telegraph' && polAi.lungeDir !== 0 && Math.floor(this.animTime * 24) % 2 === 0) {
        const bx = polAi.lungeDir > 0 ? dx + drawW : dx - 3;
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(bx, dy + 4, 3, drawH - 8);
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(bx + 1, dy + 8, 1, drawH - 16);
      }
    }

    if (car.kind === 'fuel_car') {
      ctx.fillStyle = '#090b10';
      ctx.fillRect(Math.round(car.x - 11), dy - 9, 22, 8);
      ctx.fillStyle = Math.floor(car.flashPhase) % 2 === 0 ? '#f472b6' : '#fde047';
      ctx.font = formatCanvasFont(8, true);
      ctx.textAlign = 'center';
      ctx.fillText('GAS', Math.round(car.x), dy - 2);
    } else if (car.isTanker && !car.wrecked) {
      // Subtle animated hazard blinkers (pisca-alerta) and rear taillights on Fuel Tanker Truck (no "TNT" text)
      const tailY = dy + drawH - 3;
      ctx.fillStyle = 'rgba(239, 68, 68, 0.78)';
      ctx.fillRect(dx + 4, tailY, 4, 2);
      ctx.fillRect(dx + drawW - 8, tailY, 4, 2);
      if (Math.floor(this.animTime * 6.5 + car.id) % 2 === 0) {
        ctx.fillStyle = 'rgba(245, 158, 11, 0.45)';
        ctx.fillRect(dx - 1, dy + 3, 4, 4);
        ctx.fillRect(dx + drawW - 3, dy + 3, 4, 4);
        ctx.fillRect(dx - 1, tailY - 1, 4, 4);
        ctx.fillRect(dx + drawW - 3, tailY - 1, 4, 4);
        ctx.fillStyle = '#fde047';
        ctx.fillRect(dx, dy + 4, 2, 2);
        ctx.fillRect(dx + drawW - 2, dy + 4, 2, 2);
        ctx.fillRect(dx, tailY, 2, 2);
        ctx.fillRect(dx + drawW - 2, tailY, 2, 2);
      }
    }

    // Universal amber turn-signal blinkers on signaling civilian cars
    if (
      car.kind !== 'truck' &&
      car.kind !== 'police' &&
      car.kind !== 'fuel_car' &&
      car.signalDir !== 0 &&
      Math.floor(car.flashPhase * 1.4) % 2 === 0
    ) {
      const bx = car.signalDir > 0 ? dx + drawW - 3 : dx - 1;
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(bx, dy + 4, 4, 5);
      ctx.fillRect(bx, dy + drawH - 9, 4, 5);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(bx + 1, dy + 5, 2, 3);
      ctx.fillRect(bx + 1, dy + drawH - 8, 2, 3);

      // Clear amber directional blinker arrow next to the signaling car
      const ax = car.signalDir > 0 ? dx + drawW + 7 : dx - 7;
      ctx.fillStyle = '#090b10';
      ctx.fillRect(ax - 5, Math.round(car.y - 6), 10, 10);
      ctx.fillStyle = '#facc15';
      ctx.font = formatCanvasFont(10, true);
      ctx.textAlign = 'center';
      ctx.fillText(car.signalDir > 0 ? '▶' : '◀', ax, Math.round(car.y + 2));
    }

    if (car.kind === 'truck' && car.signalDir !== 0 && Math.floor(car.flashPhase * 1.3) % 2 === 0) {
      // Large, unmistakable orange side blinker lamps on the truck trailer
      const bx = car.signalDir > 0 ? dx + drawW - 3 : dx - 2;
      ctx.fillStyle = '#ea580c';
      ctx.fillRect(bx, dy + 6, 5, 8);
      ctx.fillRect(bx, dy + Math.round(drawH * 0.5) - 4, 5, 8);
      ctx.fillRect(bx, dy + drawH - 14, 5, 8);
      ctx.fillStyle = '#fed7aa';
      ctx.fillRect(bx + 1, dy + 8, 3, 4);
      ctx.fillRect(bx + 1, dy + Math.round(drawH * 0.5) - 2, 3, 4);
      ctx.fillRect(bx + 1, dy + drawH - 12, 3, 4);

      // Large high-contrast orange lateral arrow badge signaling heavy overtake
      const ax = car.signalDir > 0 ? dx + drawW + 10 : dx - 10;
      const ay = Math.round(car.y);
      ctx.fillStyle = '#090b10';
      ctx.fillRect(ax - 8, ay - 8, 16, 16);
      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(ax - 7, ay - 7, 14, 14);
      ctx.fillStyle = '#fb923c';
      ctx.font = formatCanvasFont(12, true);
      ctx.textAlign = 'center';
      ctx.fillText(car.signalDir > 0 ? '▶' : '◀', ax, ay + 4);
    }
  }

  private renderRivalBoss(ctx: CanvasRenderingContext2D, rival: RivalState, _stageNeon: boolean): void {
    const hudSafeTop = Math.max(
      this.getHorizonTopY() + HORIZON_HEIGHT_PX + 6,
      Math.round(this.canvasH * 0.175) + 4
    );
    const rivalName = this.formatBossShortName(rival.name);

    const rivalOut = rival.destroyed || Boolean(rival.isNeutralized);
    // Off-screen directional distance tracker at top or bottom road border (e.g., "KAITO ▲ +28m" / "KAITO ▼ -14m")
    if (!rivalOut && (rival.y < hudSafeTop - 12 || rival.y > this.canvasH + 14)) {
      const isAhead = rival.y < hudSafeTop - 12;
      const gapMeters = Math.max(
        1,
        Math.round(Math.abs(rival.distanceMeters - this.distanceMeters))
      );
      this.renderBossOffscreenTracker(ctx, {
        kind: 'rival',
        name: rivalName,
        x: rival.x,
        isAhead,
        distanceMeters: gapMeters,
        hudSafeTop,
      });
      return;
    }

    const rSet =
      this.sprites.rivalCars[this.lockedRivalBossStageKey] ??
      this.sprites.rivalCars[rival.stageId] ??
      this.sprites.rivalCars[1];
    const resolvedBoss = resolveValidatedRivalSprite(
      this.sprites,
      0,
      rival.steerAngle,
      this.lockedRivalBossFleetSprite,
      rSet
    );
    const sprite = resolvedBoss.sprite;
    const { w: drawW, h: drawH } = resolvedBoss.isFleet
      ? this.getFleetCarDrawSize(sprite, 61, 25, 35)
      : this.getOnTrackCarDrawSize(sprite);
    const fallbackRivalSprite = getSafeDefaultRivalSprite(this.sprites);

    if (rivalOut) {
      if (this.rivalDefeatedTimer > 0) {
        ctx.save();
        ctx.translate(Math.round(rival.x), Math.round(rival.y));
        ctx.rotate(rival.spinAngle ?? 0);
        this.drawVehicleDropShadow(ctx, Math.round(drawW * 0.92), Math.round(drawH * 0.94));
        if (resolvedBoss.isFleet) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
        } else {
          ctx.imageSmoothingEnabled = false;
        }
        drawValidatedSprite(
          ctx,
          sprite,
          Math.round(-drawW / 2),
          Math.round(-drawH / 2),
          drawW,
          drawH,
          fallbackRivalSprite
        );
        drawVehicleProgressiveDamageOverlay(ctx, {
          hp: 0,
          maxHp: rival.maxHp,
          width: drawW,
          height: drawH,
          isPolice: false,
          isWrecked: true,
          animTime: this.animTime,
          seed: 33,
        });
        if (this.rivalDefeatedTimer > 1.12) {
          this.drawWhiteSpriteFlashOverlay(ctx, sprite, drawW, drawH, 0.72);
        }
        ctx.restore();
      }
      return;
    }

    ctx.save();
    ctx.translate(Math.round(rival.x), Math.round(rival.y));
    if ((rival.spinTimer ?? 0) > 0 && rival.spinAngle !== undefined) {
      ctx.rotate(rival.spinAngle);
    } else if (Math.abs(this.rivalBossVisualRot) > 0.005) {
      ctx.rotate(this.rivalBossVisualRot);
    }

    const isRevenge = (rival.revengeTimer ?? 0) > 0;

    // Soft grounded drop shadow beneath chassis (zero colored ellipses/auras)
    this.drawVehicleDropShadow(ctx, Math.round(drawW * 0.92), Math.round(drawH * 0.94));

    // Chama de Nitro azul/laranja vibrante em pixel art quando isUsingNitro === true
    if (rival.isUsingNitro) {
      this.renderRivalNitroExhaustFlame(ctx, drawW, drawH, rival.stageId);
    } else if (isRevenge || rival.nosActive || rival.recoveryNosActive) {
      this.drawBossDualNitroFlames(
        ctx,
        drawH,
        isRevenge ? '#dc2626' : '#0284c7',
        isRevenge ? '#f97316' : '#38bdf8',
        isRevenge ? '#fef08a' : '#e0f2fe',
        isRevenge ? 'rgba(249, 115, 22, 0.32)' : 'rgba(56, 189, 248, 0.30)',
        isRevenge ? 1.25 : 1.1,
        drawW
      );
    }

    if (resolvedBoss.isFleet) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
    } else {
      ctx.imageSmoothingEnabled = false;
    }
    drawValidatedSprite(
      ctx,
      sprite,
      Math.round(-drawW / 2),
      Math.round(-drawH / 2),
      drawW,
      drawH,
      fallbackRivalSprite
    );
    drawVehicleProgressiveDamageOverlay(ctx, {
      hp: rival.hp,
      maxHp: rival.maxHp,
      width: drawW,
      height: drawH,
      isPolice: false,
      animTime: this.animTime,
      seed: 33,
    });

    // Flash branco nítido na silhueta do sprite do Rival ao receber impacto
    if (rival.hitFlashTimer > 0) {
      const flashAlpha = clamp(rival.hitFlashTimer / 0.24, 0, 1) * 0.85;
      this.drawWhiteSpriteFlashOverlay(ctx, sprite, drawW, drawH, flashAlpha);
    }

    const rivalTelegraphing =
      this.rivalOrganicAi.lungeState === 'telegraph' && this.rivalOrganicAi.lungeDir !== 0;
    if (rivalTelegraphing && Math.floor(this.animTime * 24) % 2 === 0) {
      const sDir = this.rivalOrganicAi.lungeDir;
      const tx = sDir > 0 ? Math.round(drawW / 2) + 1 : -Math.round(drawW / 2) - 4;
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(tx, -9, 3, 18);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(tx + 1, -6, 1, 12);
    }

    const rSig = rival.signalDir ?? 0;
    if (rSig !== 0 && Math.floor(this.animTime * 12) % 2 === 0) {
      const sx = rSig > 0 ? Math.round(drawW / 2) - 2 : -Math.round(drawW / 2) - 1;
      const syTop = -Math.round(drawH / 2) + 4;
      const syBot = Math.round(drawH / 2) - 8;
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(sx, syTop, 3, 4);
      ctx.fillRect(sx, syBot, 3, 4);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(sx + 1, syTop + 1, 1, 2);
      ctx.fillRect(sx + 1, syBot + 1, 1, 2);
    }
    ctx.restore();

    // Overhead Boss Nameplate: [Pixel Crown] REAL RIVAL NAME + Segmented HP Bar
    const hpRatio = clamp(rival.hp / Math.max(1, rival.maxHp), 0, 1);
    ctx.save();
    ctx.font = formatCanvasFont(7, true);
    const nameW = Math.ceil(ctx.measureText(rivalName).width);
    const boxW = Math.max(48, nameW + 18);
    const barW = Math.max(40, Math.min(56, boxW - 6));
    const plateY =
      rival.y < hudSafeTop + 40
        ? Math.round(rival.y + drawH * 0.5 + 4)
        : Math.round(rival.y - drawH * 0.5 - 20);
    const camOff = Math.round(this.cameraOffsetX);
    const plateX = clamp(
      Math.round(rival.x),
      camOff + Math.ceil(boxW / 2) + 4,
      camOff + CANVAS_W - Math.ceil(boxW / 2) - 4
    );

    ctx.fillStyle = 'rgba(9, 12, 22, 0.9)';
    ctx.fillRect(Math.round(plateX - boxW / 2), plateY, boxW, 18);
    ctx.strokeStyle = isRevenge ? '#f97316' : '#facc15';
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(plateX - boxW / 2) + 0.5, plateY + 0.5, boxW - 1, 17);

    this.drawPixelCrown(ctx, Math.round(plateX - boxW / 2) + 7, plateY + 6);
    ctx.fillStyle = isRevenge ? '#fdba74' : '#fef08a';
    ctx.textAlign = 'left';
    ctx.fillText(rivalName, Math.round(plateX - boxW / 2) + 14, plateY + 8);

    this.drawSegmentedBossHpBar(ctx, plateX, plateY + 11, barW, 4, hpRatio, 8, '#22c55e', '#f59e0b', '#ef4444');
    ctx.restore();
  }

  private getOccupiedLanesAtHeight(
    targetY: number,
    allowedLanes: readonly number[],
    bandHalfH: number,
    ignoreTrafficId?: number,
    ignoreRankingSlot?: number
  ): Set<number> {
    const allowedSet = new Set(allowedLanes);
    const occupiedLanes = new Set<number>();

    // 1. Tráfego civil + viaturas policiais ativas
    for (let i = 0; i < this.traffic.length; i++) {
      const c = this.traffic[i];
      if (c.wrecked) continue;
      if (ignoreTrafficId !== undefined && c.id === ignoreTrafficId) continue;
      if (Math.abs(c.y - targetY) > bandHalfH + c.height * 0.35) continue;

      const physicalLane = clamp(
        Math.floor((c.roadOffsetX + ROAD_WIDTH * 0.5) / LANE_WIDTH),
        0,
        LANE_COUNT - 1
      );
      if (allowedSet.has(physicalLane)) occupiedLanes.add(physicalLane);
      if (allowedSet.has(c.lane)) occupiedLanes.add(c.lane);
      if ((c.changingLane || c.signalDir !== 0) && allowedSet.has(c.targetLane)) {
        occupiedLanes.add(c.targetLane);
      }
      // Caminhões centralizados na linha divisória ocupam fisicamente as duas faixas centrais (1 e 2)
      if (c.kind === 'truck' && Math.abs(c.roadOffsetX) < 12) {
        if (allowedSet.has(1)) occupiedLanes.add(1);
        if (allowedSet.has(2)) occupiedLanes.add(2);
      }
    }

    // 2. Rivais do Ranking na pista
    if (this.theRunState && this.theRunState.rivals.length > 0) {
      for (let i = 0; i < this.theRunState.rivals.length; i++) {
        const rival = this.theRunState.rivals[i];
        if (ignoreRankingSlot !== undefined && rival.slotIndex === ignoreRankingSlot) continue;
        const rPhys = this.rankingRivalPhysics.get(rival.slotIndex);
        if (rPhys && (rPhys.isNeutralized || rPhys.takedownDefeated || rPhys.duelCompleted)) continue;
        const ry = this.getRankingRivalScreenY(rival.distanceMeters);
        if (Math.abs(ry - targetY) > bandHalfH + 18) continue;
        const rOff = this.getRankingRivalRoadOffset(rival.slotIndex, allowedLanes.length <= 2);
        const rLane = clamp(
          Math.floor((rOff + ROAD_WIDTH * 0.5) / LANE_WIDTH),
          0,
          LANE_COUNT - 1
        );
        if (allowedSet.has(rLane)) occupiedLanes.add(rLane);
      }
    }

    // 3. Nêmesis Blindado ativo na pista
    if (
      !this.nemesis.isNeutralized &&
      (this.nemesis.hp ?? 950) > 0 &&
      (this.nemesis.phase === 'duel' || this.nemesis.phase === 'exiting') &&
      Math.abs(this.nemesis.y - targetY) <= bandHalfH + 22
    ) {
      const nemLane = clamp(
        Math.floor((this.nemesis.roadOffsetX + ROAD_WIDTH * 0.5) / LANE_WIDTH),
        0,
        LANE_COUNT - 1
      );
      if (allowedSet.has(nemLane)) occupiedLanes.add(nemLane);
    }

    // 4. Rival de Takedown ativo na pista
    if (
      this.rival &&
      !this.rival.isNeutralized &&
      !this.rival.destroyed &&
      this.rival.hp > 0 &&
      Math.abs(this.rival.y - targetY) <= bandHalfH + 20
    ) {
      const rivLane = clamp(
        Math.floor((this.rival.roadOffsetX + ROAD_WIDTH * 0.5) / LANE_WIDTH),
        0,
        LANE_COUNT - 1
      );
      if (allowedSet.has(rivLane)) occupiedLanes.add(rivLane);
    }

    return occupiedLanes;
  }

  private getVerticalYSafetyZone(y: number): number {
    const yMin = -95;
    const yMax = this.canvasH + 35;
    const span = Math.max(200, yMax - yMin);
    const zone = Math.floor(((y - yMin) / span) * 5);
    return clamp(zone, 0, 4);
  }

  private canSpawnCivilianInVerticalZone(spawnY: number): boolean {
    const targetZone = this.getVerticalYSafetyZone(spawnY);
    let vehiclesInZone = 0;
    const yMax = this.canvasH + 35;
    for (let i = 0; i < this.traffic.length; i++) {
      const c = this.traffic[i];
      if (c.wrecked) continue;
      if (c.y < -150 || c.y > yMax) continue;
      if (this.getVerticalYSafetyZone(c.y) === targetZone) {
        vehiclesInZone += 1;
        if (vehiclesInZone >= 2) {
          return false;
        }
      }
    }
    return true;
  }

  private wouldCivilianSpawnCreateWall(
    spawnY: number,
    candidateLanes: readonly number[],
    allowedLanes: readonly number[],
    isTruck = false,
    ignoreCarId?: number
  ): boolean {
    if (allowedLanes.length <= 1) return false;
    const allowedSet = new Set(allowedLanes);
    // Janela vertical de ~260px (bandHalfH = 130px; levemente maior para caminhões)
    const bandHalfH = isTruck ? 138 : 130;
    const occupiedLanes = this.getOccupiedLanesAtHeight(spawnY, allowedLanes, bandHalfH, ignoreCarId);

    for (let i = 0; i < candidateLanes.length; i++) {
      if (allowedSet.has(candidateLanes[i])) {
        occupiedLanes.add(candidateLanes[i]);
      }
    }

    // Regra Anti-Parede universal: garante sempre pelo menos 1 corredor livre para ultrapassagem
    if (occupiedLanes.size >= allowedSet.size) return true;

    // Nunca permitir mais de 2 veículos ocupando faixas adjacentes na mesma janela de ~260px
    const sortedAllowed = [...allowedSet].sort((a, b) => a - b);
    if (sortedAllowed.length <= 2) {
      return occupiedLanes.size >= 2;
    }
    let adjacentStreak = 0;
    for (let i = 0; i < sortedAllowed.length; i++) {
      if (occupiedLanes.has(sortedAllowed[i])) {
        adjacentStreak += 1;
        if (adjacentStreak > 2) return true;
      } else {
        adjacentStreak = 0;
      }
    }
    return false;
  }

  private getRhythmDirectorState(): {
    nemesisActive: boolean;
    heavyPoliceWaveActive: boolean;
    nearPitOrRecovery: boolean;
    rankingRivalVisible: boolean;
    pauseNewPoliceWaves: boolean;
    deferNemesisTrigger: boolean;
    civilianDensityScale: number;
  } {
    const nemesisActive =
      this.nemesis.phase === 'warning' ||
      this.nemesis.phase === 'duel' ||
      this.nemesis.phase === 'exiting';
    const activeChasersCount = this.traffic.filter(
      (c) => c.kind === 'police' && !c.wrecked && !c.isRoadblockCruiser && !c.retreating
    ).length;
    const heavyPoliceWaveActive =
      this.policeWavePhase === 'warning' ||
      activeChasersCount >= 2 ||
      (this.policeWavePhase === 'active' && this.policeWaveTargetCount >= 2) ||
      this.pendingRoadblockWarningTimer > 0;
    const hasVisibleRecoveryPickup = this.hazards.some(
      (h) =>
        h.active !== false &&
        !h.triggered &&
        (h.kind === 'repair' || h.kind === 'super_repair' || h.kind === 'fuel_can') &&
        h.y >= -45 &&
        h.y <= this.canvasH + 10
    );
    const nearPitOrRecovery =
      isNearPitStopZone(this.pitStopState, this.distanceMeters) ||
      this.pitStopState.activeWarningStationIndex !== null ||
      hasVisibleRecoveryPickup;
    const rankingRivalVisible = this.hasVisibleRankingRival();

    // Nunca empilhar eventos críticos:
    // - Nêmesis ativo ou janela de Pit Stop/HP pausa/adia novas Ondas de Patrulha
    // - Onda de Patrulha pesada ou janela de Pit Stop/HP adia disparo do Nêmesis (sem congelar duelo já ativo)
    const pauseNewPoliceWaves = nemesisActive || nearPitOrRecovery;
    const deferNemesisTrigger = heavyPoliceWaveActive || nearPitOrRecovery;

    // Pressão civil ajustada dinamicamente pelo Diretor de Ritmo
    let civilianDensityScale = 1.0;
    if (nemesisActive) {
      civilianDensityScale = Math.min(civilianDensityScale, 0.62);
    }
    if (nearPitOrRecovery) {
      civilianDensityScale = Math.min(civilianDensityScale, 0.72);
    }
    if (rankingRivalVisible) {
      civilianDensityScale = Math.min(civilianDensityScale, 0.75);
    }
    if (heavyPoliceWaveActive) {
      civilianDensityScale = Math.min(civilianDensityScale, 0.80);
    }

    return {
      nemesisActive,
      heavyPoliceWaveActive,
      nearPitOrRecovery,
      rankingRivalVisible,
      pauseNewPoliceWaves,
      deferNemesisTrigger,
      civilianDensityScale,
    };
  }

  private resetPoliceWaveState(preserveMomentum = false): void {
    this.policeWavePhase = 'cooldown';
    if (!preserveMomentum) {
      this.policeWaveNumber = 0;
    }
    // 1ª onda policial garantida entre ~15.5 e 19.0s (ou distância equivalente)
    this.policeWaveCooldownTimer = preserveMomentum
      ? 14.5 + Math.random() * 3.5
      : 15.5 + Math.random() * 3.5;
    this.policeWaveWarningTimer = 0;
    this.policeWaveWarningDuration = 2.6;
    this.policeWavePendingUnits = 0;
    this.policeWaveTargetCount = 0;
    this.policeWaveSpawnIntervalTimer = 0;
    this.policeWaveActiveElapsedSec = 0;
    this.policeWaveHadUnitsOnTrack = false;
    this.policeWaveUsedFrontCut = false;
  }

  private enterPoliceWaveCooldown(minCooldownSec: number): void {
    this.policeWavePhase = 'cooldown';
    this.policeWaveWarningTimer = 0;
    this.policeWavePendingUnits = 0;
    this.policeWaveSpawnIntervalTimer = 0;
    this.policeWaveActiveElapsedSec = 0;
    this.policeWaveHadUnitsOnTrack = false;
    this.policeWaveUsedFrontCut = false;
    this.policeWaveCooldownTimer = Math.max(this.policeWaveCooldownTimer, minCooldownSec);
  }

  private computePoliceWaveSize(
    progress: number,
    effectiveStarLevel: number,
    allowedLanesCount: number,
    diffTargetPolice: number
  ): number {
    const raceProgress =
      this.settings.mode === 'endless'
        ? clamp(this.totalDistanceMeters / 10000, 0, 1)
        : clamp(progress, 0, 1);

    // Pista estreita (2 faixas): limita a 1 viatura para nunca fechar todas as faixas
    if (allowedLanesCount <= 2) {
      return 1;
    }

    if (this.settings.mode === 'takedown') {
      const takedownCap = effectiveStarLevel >= 2 && raceProgress >= 0.45 ? 2 : 1;
      return clamp(takedownCap, 1, Math.min(2, allowedLanesCount - 1));
    }

    // Escala justa ao longo da corrida: 1–2 na 1ª onda, 2–3 no meio, até 3–4 (com reforço em fila, máx 3 simultâneas)
    let desired: number;
    if (this.policeWaveNumber === 0) {
      desired = effectiveStarLevel >= 3 || raceProgress >= 0.32 ? 2 : 1;
    } else if (this.policeWaveNumber === 1 || raceProgress < 0.46) {
      desired = effectiveStarLevel >= 2 ? 2 : 1;
    } else if (raceProgress < 0.75) {
      desired = effectiveStarLevel >= 3 ? 3 : 2;
    } else {
      desired = effectiveStarLevel >= 4 ? 4 : 3;
    }

    // Limite total da onda (até 4 nas ondas finais; simultaneous cap de <= allowedLanes - 1 garantido no spawner)
    const maxWaveTotal = Math.min(4, Math.max(2, diffTargetPolice + 1));
    return clamp(desired, 1, maxWaveTotal);
  }

  private computePoliceWaveCooldownSec(
    progress: number,
    effectiveStarLevel: number,
    clearedByPlayer: boolean
  ): number {
    // Cooldown de respiro (~15 a 25s) contado somente após escapar ou neutralizar toda a onda
    if (this.settings.mode === 'takedown') {
      return clamp(19.5 + Math.random() * 4.0 + (clearedByPlayer ? 1.5 : 0), 17.0, 25.0);
    }
    const raceProgress =
      this.settings.mode === 'endless'
        ? clamp(this.totalDistanceMeters / 10000, 0, 1)
        : clamp(progress, 0, 1);
    const starTighten = Math.max(0, effectiveStarLevel - 1) * 1.1;
    const progressTighten = raceProgress * 2.8;
    const baseCooldown = clamp(22.0 - starTighten - progressTighten, 15.0, 23.0);
    const clearBonus = clearedByPlayer ? 1.8 : 0;
    return clamp(baseCooldown + Math.random() * 2.2 + clearBonus, 15.0, 25.0);
  }

  private wouldPoliceSpawnSealRoad(
    spawnY: number,
    lane: number,
    allowedLanes: readonly number[]
  ): boolean {
    if (allowedLanes.length <= 1) return false;
    const allowedSet = new Set(allowedLanes);
    const occupiedLanes = this.getOccupiedLanesAtHeight(spawnY, allowedLanes, 130);
    if (allowedSet.has(lane)) {
      occupiedLanes.add(lane);
    }
    return occupiedLanes.size >= allowedSet.size;
  }

  private renderPoliceWaveWarning(ctx: CanvasRenderingContext2D, horizonBottomY: number): void {
    const remaining = clamp(this.policeWaveWarningTimer, 0, this.policeWaveWarningDuration);
    const elapsed = this.policeWaveWarningDuration - remaining;
    const fadeIn = clamp(elapsed / 0.14, 0, 1);
    const fadeOut = clamp(remaining / 0.22, 0, 1);
    const alpha = Math.min(fadeIn, fadeOut);
    if (alpha <= 0.02) return;

    const redPhase = Math.floor(this.animTime * 12) % 2 === 0;
    const leftBeacon = redPhase ? '#ef4444' : '#38bdf8';
    const rightBeacon = redPhase ? '#38bdf8' : '#ef4444';
    const countLabel =
      this.policeWaveTargetCount === 1
        ? '1 VIATURA'
        : `${this.policeWaveTargetCount} VIATURAS`;
    const label = `SIRENE! ONDA ${this.policeWaveNumber} · ${countLabel}`;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = formatCanvasFont(8, true);
    const textW = Math.ceil(ctx.measureText(label).width);
    const boxW = Math.min(CANVAS_W - 20, Math.max(162, textW + 32));
    const boxH = 20;
    const bx = Math.round((CANVAS_W - boxW) / 2);
    const by = Math.round(horizonBottomY + (this.vsBanner ? 58 : 6));
    const cx = Math.round(CANVAS_W / 2);

    // Faixa compacta de alto contraste com giroflex alternado vermelho/azul
    ctx.fillStyle = 'rgba(8, 12, 22, 0.92)';
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.strokeStyle = redPhase ? '#ef4444' : '#38bdf8';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, by + 0.5, boxW - 1, boxH - 1);

    // Faróis laterais de sirene pulsando em oposição
    ctx.fillStyle = leftBeacon;
    ctx.fillRect(bx + 3, by + 4, 5, boxH - 10);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(bx + 4, by + 6, 3, 2);

    ctx.fillStyle = rightBeacon;
    ctx.fillRect(bx + boxW - 8, by + 4, 5, boxH - 10);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(bx + boxW - 7, by + 6, 3, 2);

    // Texto nítido centralizado
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
    ctx.lineWidth = 2;
    ctx.strokeText(label, cx, by + 9, boxW - 24);
    ctx.fillStyle = redPhase ? '#fecaca' : '#e0f2fe';
    ctx.fillText(label, cx, by + 9, boxW - 24);

    // Barra fina de aproximação regressiva (2px) na base da faixa
    const pct = clamp(remaining / Math.max(0.01, this.policeWaveWarningDuration), 0, 1);
    const barW = boxW - 6;
    ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
    ctx.fillRect(bx + 3, by + boxH - 3, barW, 2);
    ctx.fillStyle = redPhase ? '#ef4444' : '#38bdf8';
    ctx.fillRect(bx + 3, by + boxH - 3, Math.max(1, Math.round(barW * pct)), 2);

    ctx.restore();
  }

  private getRankingRivalBaseOffset(slotIndex: number, narrowed: boolean): number {
    const laneOrder = [1, 2, 0, 3];
    const baseRawLane = laneOrder[(slotIndex + this.stageId) % laneOrder.length];
    const effRawLane = narrowed ? (baseRawLane <= 1 ? 1 : 2) : baseRawLane;
    const lane = this.settings.mirrorMode ? LANE_COUNT - 1 - effRawLane : effRawLane;
    return laneToRoadOffset(lane);
  }

  private getRankingRivalRoadOffset(slotIndex: number, narrowed: boolean): number {
    const phys = this.rankingRivalPhysics.get(slotIndex);
    if (phys) return phys.roadOffsetX;
    return this.getRankingRivalBaseOffset(slotIndex, narrowed);
  }

  private ensureRankingRivalPhysicalState(
    slotIndex: number,
    rankPosition: number,
    initialOffsetX: number,
    initialDistanceMeters: number
  ) {
    let phys = this.rankingRivalPhysics.get(slotIndex);
    if (!phys || phys.rankPosition !== rankPosition) {
      const assignedArchetype = assignRivalArchetype(rankPosition);
      const initPlayerMps = Math.max(40, (this.player.speedKmh / 3.6) * DISTANCE_METERS_PER_KMH_FACTOR);
      // Lock sprite key/index once at spawn — never reassign during the rival's lifetime
      const validBankCount = Math.max(1, this.sprites?.rankingRivalCars?.length ?? 1);
      const lockedSpriteIndex = Math.abs(rankPosition * 3 + slotIndex) % validBankCount;
      const initialFleetSprite = this.getRankingRivalFleetSprite(slotIndex);
      const lockedFleetSprite = isValidSpriteCanvas(initialFleetSprite) ? initialFleetSprite : null;
      phys = {
        rankPosition,
        duelActive: false,
        duelCompleted: false,
        duelDistanceMeters: initialDistanceMeters,
        lastRawGap: initialDistanceMeters - this.distanceMeters,
        roadOffsetX: initialOffsetX,
        targetRoadOffsetX: initialOffsetX,
        lateralVx: 0,
        steerAngle: 0,
        hitCooldown: 0,
        envHitCooldown: 0,
        hitFlashTimer: 0,
        shoveTimer: 0,
        contactSlowTimer: 0,
        frictionActive: false,
        counterSteerTimer: 0,
        counterSteerDir: 0,
        speedBonusMps: 0,
        currentMps: getRivalSpawnSpeed(initPlayerMps, 65),
        enteredVisibleDuel: false,
        duelDurationTargetSec: 5.2 + (slotIndex % 3) * 0.75,
        totalDuelElapsedSec: 0,
        defendCooldown: 0.8 + (slotIndex % 3) * 0.35,
        laneDecisionTimer: 0.15 + (slotIndex % 4) * 0.08,
        duelTimer: 0,
        counterAttackTimer: 0,
        wasOvertakenLocal: false,
        lastDistanceMeters: initialDistanceMeters,
        hp: 100,
        maxHp: 100,
        takedownDefeated: false,
        isNeutralized: false,
        takedownSpinTimer: 0,
        takedownSpinAngle: 0,
        takedownSpinDir: 0,
        takedownAwarded: false,
        archetype: assignedArchetype.archetype,
        archetypeIntensity: assignedArchetype.archetypeIntensity,
        archetypeTimer: assignedArchetype.archetypeTimer,
        archetypeActiveMode: assignedArchetype.archetypeActiveMode,
        nitroTimer: 0,
        nitroCooldown: 1.6 + (slotIndex % 3) * 0.9,
        isUsingNitro: false,
        lockedSpriteIndex,
        lockedFleetSprite,
      };
      this.rankingRivalPhysics.set(slotIndex, phys);
    }
    return phys;
  }

  private alignTheRunRankingToStageGrid(): void {
    if (!this.theRunState) return;
    const rivals = this.theRunState.rivals;
    rivals.sort((a, b) => a.distanceMeters - b.distanceMeters);
    // 3 common grid rivals (#4, #3, #2) + 1 stage Nemesis (#1) = 4 real opponents -> starts at #5/5
    if (rivals.length > 3) {
      rivals.length = 3;
    }
    const stageDist = Math.max(1000, this.theRunState.stageDistanceMeters);
    const targetTimeMs = Math.max(30000, this.theRunState.targetTimeMs);
    const totalOpponents = rivals.length + 1;
    const startRank = totalOpponents + 1;
    this.theRunState.rivalsTotal = totalOpponents;
    this.theRunState.rankStart = startRank;
    this.theRunState.rankTarget = 1;
    this.theRunState.rivalsOvertaken = 0;
    this.theRunState.liveRank = startRank;
    this.lastSyncedSectorRank = startRank;
    for (let i = 0; i < rivals.length; i++) {
      const r = rivals[i];
      const startFrac = i === 0 ? 0.06 : i === 1 ? 0.13 : 0.20;
      const finishRatio = i === 0 ? 1.12 : i === 1 ? 1.06 : 1.01;
      const startDist = stageDist * startFrac;
      const finishMs = Math.round(targetTimeMs * finishRatio);
      r.slotIndex = i;
      r.rankPosition = Math.max(2, startRank - 1 - i);
      r.startFraction = startFrac;
      r.startDistanceMeters = startDist;
      r.finishTimeMs = finishMs;
      r.speedMps = (stageDist - startDist) / Math.max(1, finishMs / 1000);
      r.distanceMeters = startDist;
      r.overtaken = false;
      r.finishedAhead = false;
    }
  }

  private isStageNemesisBeatenForRank(atFinish = false): boolean {
    if (this.nemesis.isNeutralized || this.nemesis.phase === 'done') {
      return true;
    }
    if (this.nemesis.phase === 'duel' || this.nemesis.phase === 'exiting') {
      return atFinish
        ? this.nemesis.y >= this.player.y - 4
        : this.nemesis.y > this.player.y + 34;
    }
    return atFinish && !this.kaitoSpawnedThisRun;
  }

  private syncTheRunRealGridRank(atFinish = false): void {
    if (!this.theRunState) return;
    const prevTrackedRank =
      this.lastSyncedSectorRank > 0 ? this.lastSyncedSectorRank : this.theRunState.rankStart;
    let beatenGrid = 0;
    const rivals = this.theRunState.rivals;
    for (let i = 0; i < rivals.length; i++) {
      const r = rivals[i];
      const phys = this.rankingRivalPhysics.get(r.slotIndex);
      const isBeaten =
        r.overtaken ||
        (phys !== undefined &&
          phys.rankPosition === r.rankPosition &&
          (phys.duelCompleted || phys.takedownDefeated || phys.isNeutralized));
      if (isBeaten) {
        beatenGrid += 1;
      }
    }
    const totalBeaten = Math.min(
      this.theRunState.rivalsTotal,
      beatenGrid + (this.isStageNemesisBeatenForRank(atFinish) ? 1 : 0)
    );
    const nextLiveRank = Math.max(1, this.theRunState.rankStart - totalBeaten);
    this.theRunState.rivalsOvertaken = totalBeaten;
    this.theRunState.liveRank = nextLiveRank;
    this.lastSyncedSectorRank = nextLiveRank;
    if (nextLiveRank < prevTrackedRank) {
      this.theRunState.eventSeq += 1;
      this.theRunState.rankPassEvent = {
        id: this.theRunState.eventSeq,
        fromRank: prevTrackedRank,
        toRank: nextLiveRank,
        rivalsOvertaken: totalBeaten,
        rivalsTotal: this.theRunState.rivalsTotal,
        raceTimeMs: Math.round(this.stageTimeSec * 1000),
      };
      this.theRunState.rankPassDisplayTimerSec = 1.6;
    }
  }

  private getRankingRivalVisibleTopGapMeters(): number {
    const horizonBottomY = this.getHorizonTopY() + HORIZON_HEIGHT_PX;
    const visibleTopY = horizonBottomY + 14;
    return Math.max(14, (this.player.y - visibleTopY) * METERS_PER_WORLD_PX);
  }

  private prepareRankingRivalsBeforeStep(): void {
    if (!this.theRunState || this.theRunState.rivals.length === 0) return;
    const visibleTopGapMeters = this.getRankingRivalVisibleTopGapMeters();
    for (let i = 0; i < this.theRunState.rivals.length; i++) {
      const rival = this.theRunState.rivals[i];
      const phys = this.rankingRivalPhysics.get(rival.slotIndex);
      if (phys && phys.rankPosition === rival.rankPosition) {
        if (phys.duelCompleted) {
          // Já ultrapassado com folga: mantém atrás do jogador para que stepTheRunRaceState valide no ranking
          rival.distanceMeters = Math.min(rival.distanceMeters, this.distanceMeters - 40);
          continue;
        }
        if (phys.duelActive) {
          // Impede que stepTheRunRaceState marque ultrapassagem ou recicle o Rival no meio do duelo ou spin-out de Takedown
          rival.overtaken = false;
          rival.distanceMeters = phys.takedownDefeated
            ? phys.duelDistanceMeters
            : Math.max(phys.duelDistanceMeters, this.distanceMeters + 4);
          continue;
        }
      }
      // Garante que todo Rival prestes a entrar no alcance apareça visivelmente na pista antes de poder ser contabilizado
      const gap = rival.distanceMeters - this.distanceMeters;
      if (!rival.overtaken && gap <= visibleTopGapMeters + 14) {
        rival.overtaken = false;
        rival.distanceMeters = Math.max(rival.distanceMeters, this.distanceMeters + 4);
      }
    }
  }

  private syncRankingRivalsAfterStep(trackId: AnyTrackId, progress: number): void {
    if (!this.theRunState || this.theRunState.rivals.length === 0) return;
    const stageDist = this.getEffectiveStageDistance();
    const horizonBottomY = this.getHorizonTopY() + HORIZON_HEIGHT_PX;
    const visibleTopY = horizonBottomY + 14;
    const visibleTopGapMeters = this.getRankingRivalVisibleTopGapMeters();
    const playerMps = Math.max(25, (this.player.speedKmh / 3.6) * DISTANCE_METERS_PER_KMH_FACTOR);

    let activeDuelCount = 0;
    let completedCount = 0;
    for (let i = 0; i < this.theRunState.rivals.length; i++) {
      const r = this.theRunState.rivals[i];
      const p = this.rankingRivalPhysics.get(r.slotIndex);
      if (p && p.rankPosition === r.rankPosition) {
        if (p.duelActive && !p.duelCompleted && !p.takedownDefeated) activeDuelCount += 1;
        if (p.duelCompleted || p.takedownDefeated || r.overtaken) completedCount += 1;
      } else if (r.overtaken) {
        completedCount += 1;
      }
    }

    for (let i = 0; i < this.theRunState.rivals.length; i++) {
      const rival = this.theRunState.rivals[i];
      const rProg = this.getProgressAtScreenY(visibleTopY, progress, stageDist);
      const spawnBounds = getEffectiveRoadBoundsAtWorldY(
        trackId,
        this.getWorldYAtScreenY(visibleTopY),
        rProg,
        this.settings.mirrorMode,
        this.effectiveSectorLevel
      );
      const maxHalf = Math.max(12, (spawnBounds.right - spawnBounds.left) * 0.5 - 14);
      const baseOff = clamp(
        this.getRankingRivalBaseOffset(rival.slotIndex, spawnBounds.narrowed),
        -maxHalf,
        maxHalf
      );
      const phys = this.ensureRankingRivalPhysicalState(
        rival.slotIndex,
        rival.rankPosition,
        baseOff,
        rival.distanceMeters
      );

      if (phys.duelActive && !phys.duelCompleted) {
        // Motor da pista mantém posse autoritativa da posição do Rival em duelo ativo
        rival.distanceMeters = phys.duelDistanceMeters;
        rival.overtaken = false;
        continue;
      }

      if (phys.duelCompleted) {
        rival.overtaken = true;
        rival.distanceMeters = Math.min(rival.distanceMeters, this.distanceMeters - 45);
        continue;
      }

      const rawGap = rival.distanceMeters - this.distanceMeters;
      const enteredRange =
        (!rival.overtaken && rawGap <= visibleTopGapMeters + 10 && rawGap >= -22) ||
        (phys.lastRawGap > 0 && rawGap <= 0);

      if (enteredRange && activeDuelCount < 2 && this.player.crashTimer <= 0) {
        // Evita spawn colado em outro Rival que acabou de entrar no topo da pista
        let topCrowded = false;
        for (let oi = 0; oi < this.theRunState.rivals.length; oi++) {
          const other = this.theRunState.rivals[oi];
          if (other.slotIndex === rival.slotIndex) continue;
          const oPhys = this.rankingRivalPhysics.get(other.slotIndex);
          if (oPhys && oPhys.duelActive && !oPhys.duelCompleted) {
            const oSy = this.getRankingRivalScreenY(oPhys.duelDistanceMeters);
            if (Math.abs(oSy - visibleTopY) < 54) {
              topCrowded = true;
              break;
            }
          }
        }

        if (!topCrowded) {
          // Escolhe uma faixa garantidamente livre no topo da pista respeitando a Regra Anti-Parede
          const allowedLanes = spawnBounds.narrowed ? [1, 2] : [0, 1, 2, 3];
          const occupiedAtTop = this.getOccupiedLanesAtHeight(
            visibleTopY,
            allowedLanes,
            120,
            undefined,
            rival.slotIndex
          );
          const preferredOrder = [
            clamp(
              Math.floor((baseOff + ROAD_WIDTH * 0.5) / LANE_WIDTH),
              0,
              LANE_COUNT - 1
            ),
            ...allowedLanes.map((l) => (this.settings.mirrorMode ? LANE_COUNT - 1 - l : l)),
          ];
          let chosenOff = baseOff;
          for (let li = 0; li < preferredOrder.length; li++) {
            const candLane = preferredOrder[li];
            const candOff = clamp(laneToRoadOffset(candLane), -maxHalf, maxHalf);
            let blocked = false;
            for (let ti = 0; ti < this.traffic.length; ti++) {
              const c = this.traffic[ti];
              if (c.wrecked) continue;
              if (
                Math.abs(c.y - visibleTopY) < 76 &&
                Math.abs(c.roadOffsetX - candOff) < c.width * 0.5 + 15
              ) {
                blocked = true;
                break;
              }
            }
            if (blocked) continue;
            const sim = new Set(occupiedAtTop);
            sim.add(candLane);
            if (allowedLanes.length > 1 && sim.size >= allowedLanes.length) continue;
            chosenOff = candOff;
            break;
          }

          phys.duelActive = true;
          phys.duelCompleted = false;
          phys.enteredVisibleDuel = true;
          phys.duelTimer = 0;
          phys.totalDuelElapsedSec = 0;
          phys.counterAttackTimer = 0;
          phys.wasOvertakenLocal = false;
          phys.roadOffsetX = chosenOff;
          phys.targetRoadOffsetX = chosenOff;
          phys.lateralVx = 0;
          phys.steerAngle = 0;
          phys.contactSlowTimer = 0;
          phys.frictionActive = false;
          phys.counterSteerTimer = 0;
          phys.counterSteerDir = 0;
          phys.hp = phys.maxHp > 0 ? phys.hp : 100;
          phys.maxHp = 100;
          phys.takedownDefeated = false;
          phys.isNeutralized = false;
          phys.takedownSpinTimer = 0;
          phys.takedownSpinAngle = 0;
          phys.takedownSpinDir = 0;
          phys.takedownAwarded = false;
          phys.nitroTimer = 0;
          phys.nitroCooldown = 1.4 + (rival.slotIndex % 3) * 0.7;
          phys.isUsingNitro = false;
          // Rival já nasce embalado (>= 85% da velocidade atual do jogador)
          phys.currentMps = Math.max(getRivalSpawnSpeed(playerMps, 42), playerMps * 0.90);
          phys.duelDistanceMeters = this.distanceMeters + visibleTopGapMeters;
          phys.lastDistanceMeters = phys.duelDistanceMeters;
          rival.distanceMeters = phys.duelDistanceMeters;
          rival.overtaken = false;
          activeDuelCount += 1;
        }
      }

      phys.lastRawGap = rawGap;
    }

    void completedCount;
    this.syncTheRunRealGridRank();
  }

  private getNextRankingRivalAhead(): {
    rankPosition: number;
    gapMeters: number;
    inDuel: boolean;
  } | null {
    if (!this.theRunState || this.theRunState.rivals.length === 0) return null;

    // Prioriza Rival ativo em duelo que ainda esteja à frente (assim que distance <= 0, avança imediatamente para o próximo à frente)
    let activeBest: { rankPosition: number; gapMeters: number; inDuel: boolean } | null = null;
    for (let i = 0; i < this.theRunState.rivals.length; i++) {
      const r = this.theRunState.rivals[i];
      const phys = this.rankingRivalPhysics.get(r.slotIndex);
      if (
        phys &&
        phys.rankPosition === r.rankPosition &&
        phys.duelActive &&
        !phys.duelCompleted &&
        !phys.isNeutralized &&
        !phys.takedownDefeated
      ) {
        const signedGap = phys.duelDistanceMeters - this.distanceMeters;
        if (signedGap > 0 && (!activeBest || signedGap < activeBest.gapMeters)) {
          activeBest = { rankPosition: r.rankPosition, gapMeters: signedGap, inDuel: true };
        }
      }
    }
    if (activeBest) return activeBest;

    let best: { rankPosition: number; gapMeters: number; inDuel: boolean } | null = null;
    for (let i = 0; i < this.theRunState.rivals.length; i++) {
      const r = this.theRunState.rivals[i];
      const phys = this.rankingRivalPhysics.get(r.slotIndex);
      if (
        r.overtaken ||
        (phys &&
          phys.rankPosition === r.rankPosition &&
          (phys.duelCompleted || phys.isNeutralized || phys.takedownDefeated))
      ) {
        continue;
      }
      const rivalDist =
        phys && phys.rankPosition === r.rankPosition && phys.duelActive
          ? phys.duelDistanceMeters
          : r.distanceMeters;
      const gap = rivalDist - this.distanceMeters;
      if (gap <= 0) continue;
      if (!best || gap < best.gapMeters) {
        best = { rankPosition: r.rankPosition, gapMeters: gap, inDuel: false };
      }
    }
    return best;
  }

  private renderNextRankingRivalIndicator(
    ctx: CanvasRenderingContext2D,
    horizonBottomY: number
  ): void {
    // Oculta temporariamente o indicador de ALVO enquanto o card ALERTA DE NÊMESIS: KAITO / VS estiver visível
    if (this.vsBanner && this.vsBanner.timer > 0) return;

    const next = this.getNextRankingRivalAhead();
    if (!next) return;

    const safeGapMeters = Math.max(0, Math.round(next.gapMeters));
    const inDuelRange = next.inDuel || safeGapMeters <= 42;
    const isDuelLabel = next.inDuel && safeGapMeters <= 6;
    const displayedMeters = isDuelLabel
      ? -1
      : inDuelRange
        ? safeGapMeters
        : Math.max(0, Math.round(safeGapMeters / 5) * 5);

    const cache = this.renderNextRankingRivalIndicator as unknown as {
      fontSize?: number;
      fontStr?: string;
      rank?: number;
      meters?: number;
      label?: string;
    };

    const fontSize = clamp(Math.round(CANVAS_W * 0.034), 12, 18);
    if (cache.fontSize !== fontSize || cache.fontStr === undefined) {
      cache.fontSize = fontSize;
      cache.fontStr = formatCanvasFont(fontSize, false);
    }

    if (
      cache.label === undefined ||
      cache.rank !== next.rankPosition ||
      cache.meters !== displayedMeters
    ) {
      cache.rank = next.rankPosition;
      cache.meters = displayedMeters;
      cache.label = isDuelLabel
        ? `ALVO #${next.rankPosition} · DUELO`
        : `ALVO #${next.rankPosition} · ${displayedMeters}m`;
    }

    const policeWarnVisible =
      this.policeWavePhase === 'warning' && this.policeWaveWarningTimer > 0;
    const baseOffsetY = policeWarnVisible ? 30 : 6;
    const halfTextH = Math.ceil(fontSize * 0.5) + 2;
    const minSafeCenterY = Math.ceil(this.canvasH / 3) + halfTextH;
    const preferredCenterY = Math.round(horizonBottomY + baseOffsetY + halfTextH);
    const ty = Math.min(
      this.canvasH - halfTextH - 8,
      Math.max(preferredCenterY, minSafeCenterY)
    );
    const cx = Math.round(CANVAS_W / 2);
    const maxTextW = CANVAS_W - 16;

    const textColor =
      next.gapMeters < 60
        ? '#ff5a4d'
        : next.gapMeters < 150
          ? '#ffd23f'
          : '#ffffff';

    ctx.save();
    ctx.font = cache.fontStr;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 3;
    ctx.strokeText(cache.label, cx, ty, maxTextW);
    ctx.fillStyle = textColor;
    ctx.fillText(cache.label, cx, ty, maxTextW);
    ctx.restore();
  }

  private applyRankingRivalDamage(
    slotIndex: number,
    rawDamage: number,
    pushDir: -1 | 1,
    reasonLabel: string,
    impactX: number,
    impactY: number,
    heavy: boolean
  ): boolean {
    const phys = this.rankingRivalPhysics.get(slotIndex);
    if (!phys || phys.isNeutralized || phys.takedownDefeated || phys.duelCompleted) return false;
    const dmg = rawDamage <= 0 ? 0 : Math.max(1, Math.round(rawDamage));
    phys.hp = Math.max(0, phys.hp - dmg);
    if (dmg > 0) {
      phys.hitFlashTimer = Math.max(phys.hitFlashTimer, 0.24);
      phys.shoveTimer = Math.max(phys.shoveTimer, 0.34);
      phys.counterSteerTimer = 0.42;
      phys.counterSteerDir = (-pushDir) as -1 | 1;
      phys.lateralVx = clamp(phys.lateralVx + pushDir * (heavy ? 165 : 115), -210, 210);

      for (let p = 0; p < (heavy ? 12 : 8); p++) {
        const ang = (Math.PI * 2 * p) / (heavy ? 12 : 8) + Math.random() * 0.25;
        const spd = (heavy ? 68 : 48) + Math.random() * 64;
        this.spawnParticle(
          impactX,
          impactY,
          Math.cos(ang) * spd,
          Math.sin(ang) * spd,
          0.26,
          heavy && p % 3 === 0 ? 3 : 2,
          p % 2 === 0 ? '#fde047' : '#fb923c',
          'spark'
        );
      }
    }

    if (phys.hp <= 0 && !phys.isNeutralized) {
      phys.hp = 0;
      phys.isNeutralized = true;
      phys.takedownDefeated = true;
      phys.takedownSpinTimer = 1.45;
      phys.takedownSpinAngle = 0;
      phys.takedownSpinDir = pushDir;
      phys.counterAttackTimer = 0;
      phys.counterSteerTimer = 0;
      const playerMps = Math.max(25, (this.player.speedKmh / 3.6) * DISTANCE_METERS_PER_KMH_FACTOR);
      phys.currentMps = Math.min(phys.currentMps, Math.max(16, playerMps * 0.42));

      if (!phys.takedownAwarded) {
        phys.takedownAwarded = true;
        this.registerChaosEvent('rival_takedown');
        this.pendingStatsRivalsDefeated += 1;
        this.pendingStatsTakedowns += 1;
        this.score += 1500;
        this.highScore = Math.max(this.highScore, Math.floor(this.score));
        this.player.nos = clamp(this.player.nos + Math.max(25, TAKEDOWN_NITRO_BONUS), 0, 100);
        this.syncTheRunRealGridRank();
        this.audio.playHeavyImpact(1.3);
        this.audio.playExplosion();
        this.triggerArcadeVehicleExplosion(impactX, impactY, 1.15);
        triggerHaptic([70, 30, 100]);
        const rankCallout = this.theRunState
          ? `TAKEDOWN #${phys.rankPosition} → POS #${this.theRunState.liveRank}! +1500 · +NOS`
          : `TAKEDOWN #${phys.rankPosition}! +1500 · +NOS`;
        this.addFloatingText(impactX, impactY - 26, rankCallout, '#4ade80');
      }
      return true;
    }

    this.addFloatingText(
      impactX,
      impactY - 22,
      `${reasonLabel} -${dmg} HP`,
      heavy ? '#facc15' : '#fbbf24'
    );
    return false;
  }

  private stepRankingRivalsPhysics(
    dt: number,
    trackId: AnyTrackId,
    progress: number,
    leftEdge: number,
    rightEdge: number,
    steerDir: -1 | 0 | 1
  ): void {
    if (!this.theRunState || this.theRunState.rivals.length === 0) return;

    const stageDist = this.getEffectiveStageDistance();
    const playerAirborne = isPlayerAirborne(this.player);
    const playerMaxHp = this.player.maxHp ?? PLAYER_MAX_HP;
    const playerMps = (this.player.speedKmh / 3.6) * DISTANCE_METERS_PER_KMH_FACTOR;
    const horizonBottomY = this.getHorizonTopY() + HORIZON_HEIGHT_PX;
    const visibleTopGapMeters = this.getRankingRivalVisibleTopGapMeters();
    const bottomExitGapMeters = Math.max(
      14,
      (this.canvasH + 46 - this.player.y) * METERS_PER_WORLD_PX
    );
    const pBox = this.getPlayerVisualHitbox();

    for (let i = 0; i < this.theRunState.rivals.length; i++) {
      const rival = this.theRunState.rivals[i];
      const syPre = this.getRankingRivalScreenY(rival.distanceMeters);
      const rProg = this.getProgressAtScreenY(syPre, progress, stageDist);
      const rBounds = getEffectiveRoadBoundsAtWorldY(
        trackId,
        this.getWorldYAtScreenY(syPre),
        rProg,
        this.settings.mirrorMode,
        this.effectiveSectorLevel
      );
      const rrBox = this.getRankingRivalVisualHitbox(rival.slotIndex);
      const maxHalf = Math.max(10, (rBounds.right - rBounds.left) * 0.5 - rrBox.w * 0.5 - 1);
      const baseOff = clamp(
        this.getRankingRivalBaseOffset(rival.slotIndex, rBounds.narrowed),
        -maxHalf,
        maxHalf
      );
      const phys = this.ensureRankingRivalPhysicalState(
        rival.slotIndex,
        rival.rankPosition,
        baseOff,
        rival.distanceMeters
      );

      // Atualiza temporizadores
      if (phys.hitCooldown > 0) phys.hitCooldown = Math.max(0, phys.hitCooldown - dt);
      if (phys.envHitCooldown > 0) phys.envHitCooldown = Math.max(0, phys.envHitCooldown - dt);
      if (phys.hitFlashTimer > 0) phys.hitFlashTimer = Math.max(0, phys.hitFlashTimer - dt);
      if (phys.shoveTimer > 0) phys.shoveTimer = Math.max(0, phys.shoveTimer - dt);
      if (phys.contactSlowTimer > 0) phys.contactSlowTimer = Math.max(0, phys.contactSlowTimer - dt);
      const rivalInFriction = phys.frictionActive;
      phys.frictionActive = false;
      if (phys.counterSteerTimer > 0) phys.counterSteerTimer = Math.max(0, phys.counterSteerTimer - dt);
      if (phys.defendCooldown > 0) phys.defendCooldown = Math.max(0, phys.defendCooldown - dt);
      if (phys.laneDecisionTimer > 0) phys.laneDecisionTimer = Math.max(0, phys.laneDecisionTimer - dt);
      if (phys.counterAttackTimer > 0) phys.counterAttackTimer = Math.max(0, phys.counterAttackTimer - dt);

      // Guarda de segurança: se HP <= 0 por qualquer fonte, neutraliza no mesmo frame
      if (phys.duelActive && !phys.duelCompleted && phys.hp <= 0 && !phys.isNeutralized) {
        const syCur = this.getRankingRivalScreenY(phys.duelDistanceMeters);
        const rxCur = rBounds.center + phys.roadOffsetX;
        this.applyRankingRivalDamage(
          rival.slotIndex,
          0,
          rxCur >= this.player.x ? 1 : -1,
          'TAKEDOWN!',
          rxCur,
          syCur,
          true
        );
      }

      // Takedown spin-out: gira com fumaça, perde velocidade e sai da disputa
      if (phys.duelActive && (phys.takedownDefeated || phys.isNeutralized) && !phys.duelCompleted) {
        phys.takedownSpinTimer = Math.max(0, phys.takedownSpinTimer - dt);
        phys.takedownSpinAngle += (phys.takedownSpinDir || 1) * 11.5 * dt;
        phys.lateralVx *= Math.exp(-3.2 * dt);
        phys.roadOffsetX = clamp(phys.roadOffsetX + phys.lateralVx * dt, -maxHalf, maxHalf);
        phys.currentMps = Math.max(12, phys.currentMps * Math.exp(-2.3 * dt));
        phys.duelDistanceMeters = Math.max(0, phys.duelDistanceMeters + phys.currentMps * dt);
        rival.distanceMeters = phys.duelDistanceMeters;
        rival.overtaken = false;

        const spinSy = this.getRankingRivalScreenY(phys.duelDistanceMeters);
        const spinRx = rBounds.center + phys.roadOffsetX;
        if (spinSy > horizonBottomY - 30 && spinSy < this.canvasH + 35) {
          this.emitDualSkidMarks(phys.roadOffsetX, spinSy, 0.56);
          if (Math.random() < 0.72) {
            this.spawnParticle(
              spinRx + (Math.random() - 0.5) * 14,
              spinSy + (Math.random() - 0.5) * 14,
              (Math.random() - 0.5) * 35,
              55 + Math.random() * 45,
              0.44,
              4,
              Math.random() < 0.55 ? '#334155' : '#64748b',
              'smoke'
            );
          }
        }
        const spinGap = phys.duelDistanceMeters - this.distanceMeters;
        if (
          spinSy > this.canvasH + 32 ||
          spinGap <= -Math.max(16, bottomExitGapMeters * 0.85) ||
          phys.takedownSpinTimer <= 0
        ) {
          phys.duelActive = false;
          phys.duelCompleted = true;
          phys.duelDistanceMeters = Math.min(phys.duelDistanceMeters, this.distanceMeters - 40);
          rival.distanceMeters = phys.duelDistanceMeters;
          rival.overtaken = true;
        }
        phys.lastDistanceMeters = rival.distanceMeters;
        continue;
      }

      // Fora de duelo ativo: relaxa suavemente física/offsets sem interferir na distância base
      if (!phys.duelActive || phys.duelCompleted) {
        phys.lateralVx *= Math.exp(-5 * dt);
        phys.speedBonusMps *= Math.exp(-3 * dt);
        phys.steerAngle *= Math.exp(-6 * dt);
        phys.roadOffsetX += (baseOff - phys.roadOffsetX) * Math.min(1, dt * 2.0);
        phys.targetRoadOffsetX = baseOff;
        phys.lastDistanceMeters = rival.distanceMeters;
        continue;
      }

      const sy = this.getRankingRivalScreenY(phys.duelDistanceMeters);
      const allowedLanes = [0, 1, 2];
      const gapMeters = phys.duelDistanceMeters - this.distanceMeters;
      phys.totalDuelElapsedSec += dt;

      // Detecta ultrapassagem sem vantagem limpa para disparar reação/contra-ataque justo dentro da janela de 5–7s
      if (gapMeters < -0.5) {
        if (
          !phys.wasOvertakenLocal &&
          gapMeters > -14 &&
          !this.player.nosActive &&
          phys.duelTimer < phys.duelDurationTargetSec &&
          phys.totalDuelElapsedSec < 6.4
        ) {
          phys.counterAttackTimer = 2.4 + (rival.slotIndex % 3) * 0.4;
        }
        phys.wasOvertakenLocal = true;
      } else if (gapMeters > 2.5) {
        phys.wasOvertakenLocal = false;
      }

      // 1. Escaneamento de tráfego civil à frente + arquétipo + sistema de Nitro guiado por personalidade
      const safeMaxHalf = Math.max(10, maxHalf - 4);
      let blockedAhead = false;
      let leadBlockingSpeedKmh = 999;
      for (let ti = 0; ti < this.traffic.length; ti++) {
        const c = this.traffic[ti];
        if (c.wrecked) continue;
        const lookAheadPx = c.kind === 'truck' || c.height >= 40 ? 195 : 175;
        if (
          c.y < sy + 18 &&
          c.y > sy - lookAheadPx &&
          Math.abs(c.roadOffsetX - phys.roadOffsetX) < c.width * 0.5 + rrBox.w * 0.5 + 3
        ) {
          blockedAhead = true;
          if (c.speedKmh < leadBlockingSpeedKmh) {
            leadBlockingSpeedKmh = c.speedKmh;
          }
        }
      }

      const liveArchState = resolveEffectiveRivalArchetype(phys, dt, rival.rankPosition);
      const playerOvertakingOrAlongside =
        Math.abs(sy - this.player.y) < 250 ||
        (gapMeters < 16 && gapMeters > -18 && playerMps > phys.currentMps + 2.5);
      const rivalNitroRes = stepRivalNitroSystem({
        entity: phys,
        state: liveArchState,
        rivalY: sy,
        playerY: this.player.y,
        laneClearAhead: !blockedAhead,
        playerOvertakingOrAlongside,
        dt,
        canActivate:
          this.player.crashTimer <= 0 &&
          this.player.speedKmh >= 45 &&
          !phys.takedownDefeated &&
          !phys.isNeutralized,
      });

      // 2. Velocidade destravada com rubber-banding + degradação por dano (<50%: -5%, <25%: -12%) + contato/atrito
      const nearWheelToWheel = sy >= this.player.y - 118 || phys.totalDuelElapsedSec >= 2.0;
      const safeLeadGapMeters = Math.max(12, bottomExitGapMeters * 0.78);
      const playerHasCleanLead = gapMeters <= -safeLeadGapMeters;
      const duelTimedOut =
        phys.duelTimer >= phys.duelDurationTargetSec || phys.totalDuelElapsedSec >= 7.5;
      const rivalTotalSpeedMult =
        getRivalHpSpeedMultiplier(phys.hp, phys.maxHp) *
        Math.min(phys.contactSlowTimer > 0 ? 0.92 : 1, rivalInFriction ? 0.9 : 1);
      const maxUnlockedMps = Math.max(55, playerMps * 1.15) * rivalTotalSpeedMult;
      const minUnlockedMps = Math.max(36, playerMps * 0.85) * rivalTotalSpeedMult;
      let directSpeedOverrideMps: number;

      if (this.player.crashTimer <= 0 && this.player.speedKmh >= 45) {
        if (!nearWheelToWheel && gapMeters > 6) {
          const approachRatio = this.player.nosActive ? 0.86 : 0.92;
          directSpeedOverrideMps = Math.max(minUnlockedMps, playerMps * approachRatio * rivalTotalSpeedMult);
        } else if (!playerHasCleanLead && !duelTimedOut) {
          phys.duelTimer = Math.min(phys.duelDurationTargetSec, phys.duelTimer + dt);
          const rbSpeed = computeRivalRubberBandSpeed({
            rivalSpeed: phys.currentMps,
            playerSpeed: Math.max(36, playerMps),
            rivalY: sy,
            playerY: this.player.y,
            dt,
            state: liveArchState,
            phaseTimeSec: this.animTime + rival.slotIndex * 0.7,
            isUsingNitro: rivalNitroRes.isUsingNitro,
          });
          let targetRatio: number;
          if (this.player.nosActive && !rivalNitroRes.isUsingNitro) {
            targetRatio = 0.88;
          } else if (gapMeters > 6) {
            targetRatio = 0.96 + 0.02 * Math.sin(this.animTime * 1.6 + rival.slotIndex);
          } else if (gapMeters >= -8) {
            targetRatio = 0.995 + 0.045 * Math.sin(this.animTime * 2.1 + rival.slotIndex);
          } else {
            // Perseguição / contra-ataque destravado até 115% da velocidade do jogador
            targetRatio = phys.counterAttackTimer > 0 ? 1.12 : 1.04;
          }
          const baseOverrideMps = Math.max(
            minUnlockedMps,
            Math.max(rbSpeed.speed, playerMps * clamp(targetRatio, 0.85, 1.15)) * rivalTotalSpeedMult
          );
          directSpeedOverrideMps = rivalNitroRes.isUsingNitro
            ? Math.min(maxUnlockedMps, baseOverrideMps * rivalNitroRes.speedBonusMult)
            : Math.min(maxUnlockedMps, baseOverrideMps);
        } else if (rivalNitroRes.isUsingNitro) {
          // Mesmo perto do fim da janela de duelo, Nitro ativo sustenta a arrancada
          directSpeedOverrideMps = Math.min(maxUnlockedMps, Math.max(minUnlockedMps, playerMps * 1.15 * rivalTotalSpeedMult));
        } else {
          // Após o duelo ou vantagem limpa aberta sem Nitro ativo: Rival cede sem travar abaixo de 85% durante briga
          phys.counterAttackTimer = 0;
          directSpeedOverrideMps = Math.max(30, playerMps * (this.player.nosActive ? 0.76 : 0.84)) * rivalTotalSpeedMult;
        }
      } else {
        // Jogador parado ou em crash: Rival segue em ritmo firme sem sumir instantaneamente
        directSpeedOverrideMps = Math.max(40, playerMps * 0.96) * rivalTotalSpeedMult;
      }

      const livePlayerOff = clamp(this.player.x - rBounds.center, -safeMaxHalf, safeMaxHalf);
      const liveArchAction = computeRivalArchetypeAction({
        state: liveArchState,
        entityRoadOffsetX: phys.roadOffsetX,
        entityY: sy,
        entityWidth: rrBox.w,
        playerRoadOffsetX: livePlayerOff,
        playerY: this.player.y,
        playerWidth: pBox.w,
        maxHalf: safeMaxHalf,
        isUsingNitro: rivalNitroRes.isUsingNitro,
      });
      if (liveArchAction.speedRatioBonus > 0 && !blockedAhead) {
        directSpeedOverrideMps = Math.min(
          maxUnlockedMps,
          directSpeedOverrideMps * (1 + liveArchAction.speedRatioBonus * 0.5)
        );
      }

      const aggroNitroPush =
        rivalNitroRes.isUsingNitro &&
        liveArchAction.effectiveMode === 'AGRESSIVO' &&
        Math.abs(sy - this.player.y) < 250;

      if (blockedAhead || phys.laneDecisionTimer <= 0 || aggroNitroPush) {
        phys.laneDecisionTimer = blockedAhead ? 0.28 : 1.25 + Math.random() * 0.45;

        const occupiedAtRivalY = this.getOccupiedLanesAtHeight(
          sy,
          allowedLanes,
          125,
          undefined,
          rival.slotIndex
        );
        const isLaneSafeForRival = (laneIdx: number): boolean => {
          const candOff = clamp(laneToRoadOffset(laneIdx), -safeMaxHalf, safeMaxHalf);
          for (let ti = 0; ti < this.traffic.length; ti++) {
            const c = this.traffic[ti];
            if (c.wrecked) continue;
            const lookAheadPx = c.kind === 'truck' || c.height >= 40 ? 195 : 175;
            if (
              c.y < sy + 42 &&
              c.y > sy - lookAheadPx &&
              Math.abs(c.roadOffsetX - candOff) < c.width * 0.5 + rrBox.w * 0.5 + 3
            ) {
              return false;
            }
          }
          // Evita colar em outro Rival do Ranking na mesma altura
          if (this.theRunState) {
            for (let oi = 0; oi < this.theRunState.rivals.length; oi++) {
              const other = this.theRunState.rivals[oi];
              if (other.slotIndex === rival.slotIndex) continue;
              const oSy = this.getRankingRivalScreenY(other.distanceMeters);
              if (Math.abs(oSy - sy) < 46) {
                const oOff = this.getRankingRivalRoadOffset(other.slotIndex, rBounds.narrowed);
                if (Math.abs(oOff - candOff) < rrBox.w + 4) return false;
              }
            }
          }
          // Respeita a Regra Anti-Parede (nunca fecha a última faixa livre)
          const simOccupied = new Set(occupiedAtRivalY);
          simOccupied.add(laneIdx);
          if (allowedLanes.length > 1 && simOccupied.size >= allowedLanes.length) {
            return false;
          }
          return true;
        };

        if (blockedAhead) {
          // Escolhe a faixa livre mais próxima para desviar do tráfego civil
          let bestOff: number | null = null;
          let bestDist = Infinity;
          for (let li = 0; li < allowedLanes.length; li++) {
            const rawL = allowedLanes[li];
            const effL = this.settings.mirrorMode ? LANE_COUNT - 1 - rawL : rawL;
            if (!isLaneSafeForRival(effL)) continue;
            const candOff = clamp(laneToRoadOffset(effL), -safeMaxHalf, safeMaxHalf);
            const dist = Math.abs(candOff - phys.roadOffsetX);
            if (dist < bestDist) {
              bestDist = dist;
              bestOff = candOff;
            }
          }
          if (bestOff !== null) {
            phys.targetRoadOffsetX = bestOff;
          } else {
            // Encaixotado brevemente: tira o pé em vez de atravessar tráfego
            const leadMps = (leadBlockingSpeedKmh / 3.6) * DISTANCE_METERS_PER_KMH_FACTOR;
            directSpeedOverrideMps = Math.min(directSpeedOverrideMps, Math.max(25, leadMps * 0.98));
          }
        } else if (
          (aggroNitroPush || phys.defendCooldown <= 0) &&
          phys.shoveTimer <= 0 &&
          ((sy < this.player.y - 10 && sy > this.player.y - 102 && gapMeters >= -1) ||
            (phys.counterAttackTimer > 0 && Math.abs(sy - this.player.y) < 88) ||
            Math.abs(sy - this.player.y) < (aggroNitroPush ? 250 : 120))
        ) {
          // Aplica o arquétipo do Rival (AGRESSIVO fecha a linha no Nitro; TECNICO abre vantagem na faixa livre)
          const desiredTargetRaw = clamp(
            aggroNitroPush ? livePlayerOff : liveArchAction.preferredOffsetX,
            -safeMaxHalf,
            safeMaxHalf
          );
          const desiredLane = clamp(
            Math.floor((desiredTargetRaw + ROAD_WIDTH * 0.5) / LANE_WIDTH),
            0,
            LANE_COUNT - 1
          );
          if (Math.abs(desiredTargetRaw - phys.roadOffsetX) > 8 && isLaneSafeForRival(desiredLane)) {
            phys.targetRoadOffsetX = desiredTargetRaw;
            phys.defendCooldown =
              liveArchAction.effectiveMode === 'TECNICO'
                ? 0.75 + Math.random() * 0.4
                : aggroNitroPush
                  ? 0.35
                  : phys.counterAttackTimer > 0
                    ? 0.85
                    : 1.05 + Math.random() * 0.5;
          }
        } else {
          // Retorna gradualmente à linha natural quando a pista está livre
          const baseLane = clamp(
            Math.floor((baseOff + ROAD_WIDTH * 0.5) / LANE_WIDTH),
            0,
            LANE_COUNT - 1
          );
          if (isLaneSafeForRival(baseLane)) {
            phys.targetRoadOffsetX = clamp(baseOff, -safeMaxHalf, safeMaxHalf);
          }
        }
      }

      // Controle suave de distância no topo da tela via teto gradual de aceleração (sem clamp brusco acima de 350 km/h)
      if (
        this.player.crashTimer <= 0 &&
        !rivalNitroRes.isUsingNitro &&
        phys.duelTimer < phys.duelDurationTargetSec &&
        phys.duelDistanceMeters > this.distanceMeters + visibleTopGapMeters * 0.92
      ) {
        const excessRatio = clamp(
          (phys.duelDistanceMeters - (this.distanceMeters + visibleTopGapMeters * 0.92)) /
            Math.max(8, visibleTopGapMeters * 0.12),
          0,
          1
        );
        const topPaceCapMps = Math.max(36, playerMps * (1.0 - 0.06 * excessRatio));
        directSpeedOverrideMps = Math.min(directSpeedOverrideMps, topPaceCapMps);
      }

      // Aplica velocidade real suave do Rival com aceleração exponencial FPS-independente (sem teleporte/puxão brusco)
      const mpsAccelCap = 24 * rivalNitroRes.accelMult * dt;
      const speedBlend = 1 - Math.exp(-4.2 * rivalNitroRes.accelMult * dt);
      phys.currentMps += clamp(
        (directSpeedOverrideMps - phys.currentMps) * speedBlend,
        -mpsAccelCap,
        mpsAccelCap
      );
      phys.currentMps = Math.min(maxUnlockedMps, phys.currentMps);
      phys.duelDistanceMeters = Math.max(0, phys.duelDistanceMeters + phys.currentMps * dt);
      rival.distanceMeters = phys.duelDistanceMeters;
      rival.overtaken = false;
      phys.speedBonusMps = 0;

      // Integra movimento lateral criticamente amortecido (empurrão + direção orgânica sem oscilação)
      const prevOff = phys.roadOffsetX;
      phys.lateralVx *= Math.exp(-6.4 * dt);
      if (Math.abs(phys.lateralVx) < 1.2) phys.lateralVx = 0;

      let organicVx = 0;
      if (phys.shoveTimer <= 0) {
        const steerRate = blockedAhead ? 112 : phys.counterAttackTimer > 0 ? 90 : 78;
        const diffOff = phys.targetRoadOffsetX - phys.roadOffsetX;
        if (Math.abs(diffOff) > 3.5) {
          const effErr = Math.abs(diffOff) - 3.0;
          organicVx = Math.sign(diffOff) * Math.min(steerRate, effErr * 4.5);
        }
        if (!blockedAhead && liveArchAction.lateralShoveForce !== 0) {
          organicVx += liveArchAction.lateralShoveForce * 0.42;
        }
      }
      const nextOff = phys.roadOffsetX + (organicVx + phys.lateralVx) * dt;
      phys.roadOffsetX = clamp(nextOff, -maxHalf, maxHalf);

      // Separação física do Rival de Ranking contra tráfego civil e Kaito (evita clipping)
      const postMoveSyPreSep = this.getRankingRivalScreenY(phys.duelDistanceMeters);
      const otherRivalsForRanking: KaitoSpawnObstacle[] = [];
      if (
        !this.nemesis.isNeutralized &&
        (this.nemesis.phase === 'duel' || this.nemesis.phase === 'exiting') &&
        Math.abs(this.nemesis.y - postMoveSyPreSep) <= 150
      ) {
        const nemBoxRef = this.getNemesisVisualHitbox();
        otherRivalsForRanking.push({
          roadOffsetX: this.nemesis.roadOffsetX,
          y: this.nemesis.y,
          width: nemBoxRef.w,
          height: nemBoxRef.h,
        });
      }
      const rankingSep = resolveNpcCivilianSeparation({
        roadOffsetX: phys.roadOffsetX,
        targetRoadOffsetX: phys.targetRoadOffsetX,
        y: postMoveSyPreSep,
        width: rrBox.w,
        height: rrBox.h,
        speed: phys.currentMps,
        lateralVx: phys.lateralVx,
        roadHalfWidth: (rBounds.right - rBounds.left) * 0.5,
        traffic: this.traffic,
        dt,
        speedUnitFromKmh: DISTANCE_METERS_PER_KMH_FACTOR / 3.6,
        otherRivals: otherRivalsForRanking,
      });
      if (rankingSep.separated || rankingSep.blockedAhead) {
        phys.roadOffsetX = clamp(rankingSep.roadOffsetX, -maxHalf, maxHalf);
        phys.targetRoadOffsetX = clamp(rankingSep.targetRoadOffsetX, -maxHalf, maxHalf);
        phys.lateralVx = clamp(rankingSep.lateralVx, -220, 220);
        phys.currentMps = Math.min(maxUnlockedMps, rankingSep.speed);
      }

      const actualLatVel = (phys.roadOffsetX - prevOff) / Math.max(0.001, dt);
      const targetSteer = clamp(actualLatVel / 95, -1, 1);
      phys.steerAngle += (targetSteer - phys.steerAngle) * (1 - Math.exp(-12 * dt));

      const postMoveSy = this.getRankingRivalScreenY(phys.duelDistanceMeters);
      const postMoveRx = rBounds.center + phys.roadOffsetX;
      this.emitHpDegradationParticles(postMoveRx, postMoveSy, phys.hp, phys.maxHp);
      if (
        phys.isUsingNitro &&
        postMoveSy > horizonBottomY - 24 &&
        postMoveSy < this.canvasH + 30
      ) {
        for (const offset of [-5, 5]) {
          if (Math.random() < 0.78) {
            this.spawnParticle(
              postMoveRx + offset,
              postMoveSy + 20,
              (Math.random() - 0.5) * 16,
              140 + Math.random() * 75,
              0.2,
              2,
              Math.random() < 0.52 ? '#38bdf8' : '#f97316',
              'nos'
            );
          }
        }
      }
      if (
        phys.counterSteerTimer > 0 &&
        postMoveSy > horizonBottomY - 20 &&
        postMoveSy < this.canvasH + 25
      ) {
        this.emitDualSkidMarks(phys.roadOffsetX, postMoveSy, 0.42);
      }

      // Batida na mureta ao ser empurrado contra a borda da pista
      if (
        Math.abs(phys.roadOffsetX) >= maxHalf - 1.5 &&
        (phys.shoveTimer > 0 || Math.abs(phys.lateralVx) > 68) &&
        phys.envHitCooldown <= 0
      ) {
        phys.envHitCooldown = 0.55;
        const hitLeftWall = phys.roadOffsetX < 0;
        const bounceDir: -1 | 1 = hitLeftWall ? 1 : -1;
        const wallForce = clamp(Math.abs(phys.lateralVx) / 145, 0.55, 1.35);
        const wallDmg = Math.round(24 * wallForce);
        phys.currentMps = Math.max(22, phys.currentMps * 0.88);
        this.audio.playHeavyImpact(0.95);
        this.audio.playSpark();
        this.triggerDirectionalShake(bounceDir, 0, 0.48);
        const koNow = this.applyRankingRivalDamage(
          rival.slotIndex,
          wallDmg,
          bounceDir,
          'WALL SLAM!',
          hitLeftWall ? rBounds.left + 2 : rBounds.right - 2,
          postMoveSy,
          true
        );
        if (koNow) {
          phys.lastDistanceMeters = rival.distanceMeters;
          continue;
        }
      }

      // 3. Colisão física sólida (hitbox visual exata) com MTV + decomposição de velocidade sem travar para-choque
      if (this.player.crashTimer <= 0 && !playerAirborne && this.phase === 'playing') {
        const ry = this.getRankingRivalScreenY(phys.duelDistanceMeters);
        const rx = rBounds.center + phys.roadOffsetX;
        const halfW = (pBox.w + rrBox.w) * 0.5;
        const halfH = (pBox.h + rrBox.h) * 0.5;
        const dx = this.player.x - rx;
        const dy = this.player.y - ry;

        if (Math.abs(dx) < halfW && Math.abs(dy) < halfH) {
          const overlapX = halfW - Math.abs(dx);
          const overlapY = halfH - Math.abs(dy);
          const penX = Math.abs(overlapX);
          const penY = Math.abs(overlapY);
          const penSum = penX + penY;
          const ratio = penSum > 0 ? penX / penSum : 0;
          const cornerThreshold = 0.4;
          const isCornerZone = ratio > cornerThreshold && ratio < 1 - cornerThreshold;
          const resolveOnX = isCornerZone || penX < penY;
          const pushSign: -1 | 1 =
            dx !== 0 ? (dx > 0 ? 1 : -1) : this.player.x >= rBounds.center ? -1 : 1;
          const signY: -1 | 1 = dy >= 0 ? 1 : -1;
          const contactX =
            resolveOnX ? this.player.x - pushSign * (pBox.w * 0.48) : (this.player.x + rx) * 0.5;
          const contactY =
            resolveOnX ? (this.player.y + ry) * 0.5 : this.player.y - signY * (pBox.h * 0.48);
          const PX_PER_KMH = WORLD_SCROLL_PX_PER_KMH;

          const activeRecoilVx =
            (this.player.recoilTimer ?? 0) > 0 ? (this.player.recoilVx ?? 0) : 0;
          const pVx = (this.player.steerMomentumVx ?? 0) + (this.player.vx ?? 0) + activeRecoilVx;
          const pVy = -this.player.speedKmh * PX_PER_KMH;
          const rivalSpeedKmh = Math.max(35, (phys.currentMps / DISTANCE_METERS_PER_KMH_FACTOR) * 3.6);
          const rVx = phys.lateralVx;
          const rVy = -rivalSpeedKmh * PX_PER_KMH;

          // MTV posicional primeiro (com viés lateral na zona de quina AABB)
          let nx = 0;
          let ny = 0;
          if (resolveOnX) {
            nx = pushSign;
            const sep = (overlapX + 1.0) * 0.5;
            const safeMinX = Math.min(rightEdge, leftEdge + 2);
            const safeMaxX = Math.max(safeMinX, rightEdge - 2);
            const prevPx = this.player.x;
            this.player.x = clamp(this.player.x + nx * sep, safeMinX, safeMaxX);
            const movedP = Math.abs(this.player.x - prevPx);
            const rivalSep = sep + Math.max(0, sep - movedP);
            phys.roadOffsetX = clamp(phys.roadOffsetX - nx * rivalSep, -maxHalf, maxHalf);
          } else {
            ny = signY;
            const sepMeters = (overlapY + 1.2) * METERS_PER_WORLD_PX;
            if (ny > 0) {
              phys.duelDistanceMeters += sepMeters;
            } else {
              phys.duelDistanceMeters = Math.max(0, phys.duelDistanceMeters - sepMeters);
            }
            rival.distanceMeters = phys.duelDistanceMeters;
          }

          // Decomposição de velocidade apenas se estiverem se aproximando (dot(relVel, normal) < 0)
          const relDotN = (pVx - rVx) * nx + (pVy - rVy) * ny;
          const playerPushingIntoRival = resolveOnX && steerDir === -pushSign;
          if (isCornerZone) {
            // Zona de quina: amortecimento/ricochete lateral leve sem alterar speedKmh nem currentMps
            const cornerBounce = clamp(Math.abs(pVx - rVx) * 0.18 + 18, 18, 52);
            const dampedPVx = pVx * 0.7 + nx * cornerBounce * 0.5;
            const dvx = dampedPVx - pVx;
            if (Math.abs(dvx) > 0.5) {
              this.player.recoilVx = clamp(activeRecoilVx + dvx, -95, 95);
              this.player.recoilTimer = Math.max(this.player.recoilTimer ?? 0, 0.16);
            }
            phys.lateralVx = clamp(rVx * 0.7 - nx * cornerBounce * 0.5, -180, 180);
            phys.shoveTimer = Math.max(phys.shoveTimer, 0.2);
            phys.targetRoadOffsetX = clamp(phys.roadOffsetX - pushSign * 12, -maxHalf, maxHalf);
          } else if (relDotN < 0) {
            // Contato jogador x rival do grid: resolve apenas impulso lateral (vx); perda longitudinal é limitada a -8%/-10%
            const vComX = (pVx + rVx) * 0.5;
            const restitution = 0.3;

            const uPx = pVx - vComX;
            const uPPerpX = (uPx * nx) * nx;
            const newPVx = vComX + (uPx - uPPerpX) * 0.85 + uPPerpX * -restitution;

            const uRx = rVx - vComX;
            const uRPerpX = (uRx * nx) * nx;
            const newRVx = vComX + (uRx - uRPerpX) * 0.85 + uRPerpX * -restitution;

            const dvx = newPVx - pVx;
            if (Math.abs(dvx) > 0.5) {
              this.player.recoilVx = clamp(activeRecoilVx + dvx, -95, 95);
              this.player.recoilTimer = Math.max(this.player.recoilTimer ?? 0, 0.16);
            }

            phys.lateralVx = clamp(newRVx, -220, 220);
            phys.shoveTimer = Math.max(phys.shoveTimer, 0.26);
            if (resolveOnX) {
              phys.targetRoadOffsetX = clamp(phys.roadOffsetX - pushSign * 18, -maxHalf, maxHalf);
              phys.counterSteerTimer = 0.42;
              phys.counterSteerDir = pushSign;
            }
          }

          if (phys.hitCooldown <= 0) {
            phys.hitCooldown = 0.6;
            markWallScrapeOrCrash(this.drivingFlowState, false);

            const rivalDmg = Math.max(1, Math.round(phys.maxHp * 0.02));
            const playerDmg = Math.max(1, Math.round(playerMaxHp * 0.02));

            this.applyPlayerRacerContactSlow();
            phys.contactSlowTimer = 0.5;
            phys.currentMps = Math.max(16, phys.currentMps * 0.92);

            const koNow = this.applyRankingRivalDamage(
              rival.slotIndex,
              rivalDmg,
              (-pushSign) as -1 | 1,
              'CONTATO!',
              contactX,
              contactY,
              false
            );
            if (!koNow) {
              // Impulso simétrico sem vantagem de massa para nenhum lado
              phys.lateralVx = (-pushSign) * 95;
              this.player.recoilVx = pushSign * 95;
              this.player.recoilTimer = 0.16;
              phys.shoveTimer = Math.max(phys.shoveTimer, 0.5);
            }

            this.audio.playCarImpact(false);
            this.audio.playSpark();
            this.triggerDirectionalShake(pushSign, 0, 0.32);
            triggerHaptic([22, 12, 22]);

            const dealt = this.applyPlayerHpDamage(playerDmg, 'combat');
            if (dealt > 0 && !this.playerDestroyedInDuel) {
              this.addFloatingText(
                this.player.x,
                this.player.y - 36,
                `-${dealt} HP`,
                '#f87171'
              );
            }
            if (this.playerDestroyedInDuel) return;
          }
        }

        // Atrito lateral prolongado com rival do grid: apenas -10% de velocidade para ambos, zero dano contínuo
        if (!phys.isNeutralized && !phys.takedownDefeated) {
          const postRx = rBounds.center + phys.roadOffsetX;
          const postRy = this.getRankingRivalScreenY(phys.duelDistanceMeters);
          const rrGrindDx = Math.abs(this.player.x - postRx);
          const rrGrindDy = Math.abs(this.player.y - postRy);
          if (rrGrindDy <= DOOR_GRIND_RANGE_Y_PX && rrGrindDx <= (pBox.w + rrBox.w) * 0.5 + 3.5) {
            this.markPlayerRacerFriction();
            phys.frictionActive = true;
            if (this.doorGrindSparkTimer <= 0) {
              this.doorGrindSparkTimer = DOOR_GRIND_SPARK_INTERVAL_SEC;
              const spX = (this.player.x + postRx) * 0.5;
              const spY = (this.player.y + postRy) * 0.5;
              for (let s = 0; s < 4; s++) {
                this.spawnParticle(
                  spX,
                  spY + (Math.random() - 0.5) * 14,
                  (Math.random() - 0.5) * 85,
                  45 + Math.random() * 60,
                  0.18,
                  2,
                  s % 2 === 0 ? '#fde047' : '#fb923c',
                  'spark'
                );
              }
            }
            if (this.doorGrindAudioTimer <= 0) {
              this.doorGrindAudioTimer = 0.095;
              this.audio.playDoorGrind();
            }
          }
        }
      }

      // 4. Encerramento natural do duelo: valida ultrapassagem no ranking somente após abrir folga limpa e sair pela base
      const postSy = this.getRankingRivalScreenY(phys.duelDistanceMeters);
      const postGap = phys.duelDistanceMeters - this.distanceMeters;
      if (postSy > this.canvasH + 38 || postGap <= -Math.max(18, bottomExitGapMeters)) {
        phys.duelActive = false;
        phys.duelCompleted = true;
        phys.duelDistanceMeters = Math.min(phys.duelDistanceMeters, this.distanceMeters - 38);
        rival.distanceMeters = phys.duelDistanceMeters;
        this.score += 450;
        this.highScore = Math.max(this.highScore, Math.floor(this.score));
        this.audio.playRecoveryChime();
        this.addFloatingText(
          this.player.x,
          this.player.y - 44,
          `ULTRAPASSADO #${rival.rankPosition}! +450`,
          '#4ade80'
        );
      } else if (postSy < horizonBottomY - 90 && this.player.crashTimer > 0) {
        // Jogador bateu e o Rival sumiu lá na frente: devolve para re-encontro natural ao recuperar velocidade
        phys.duelActive = false;
      }

      phys.lastDistanceMeters = rival.distanceMeters;
    }
  }

  private getRankingRivalScreenY(rivalDistanceMeters: number): number {
    return this.player.y - (rivalDistanceMeters - this.distanceMeters) * WORLD_PX_PER_METER;
  }

  private hasVisibleRankingRival(): boolean {
    if (!this.theRunState || this.theRunState.rivals.length === 0) return false;
    const horizonBottomY = this.getHorizonTopY() + HORIZON_HEIGHT_PX;
    for (let i = 0; i < this.theRunState.rivals.length; i++) {
      const sy = this.getRankingRivalScreenY(this.theRunState.rivals[i].distanceMeters);
      if (sy >= horizonBottomY - 30 && sy <= this.canvasH + 24) {
        return true;
      }
    }
    return false;
  }

  private getVisibleRankingRivals(
    trackId: AnyTrackId,
    progress: number,
    horizonBottomY: number
  ): Array<{
    slotIndex: number;
    rankPosition: number;
    overtaken: boolean;
    x: number;
    y: number;
    drawW: number;
    drawH: number;
    steerAngle: number;
    visualRot: number;
    hitFlashTimer: number;
    hp: number;
    maxHp: number;
    takedownDefeated: boolean;
    takedownSpinAngle: number;
    isUsingNitro: boolean;
    isEliteSprite: boolean;
    sprite: HTMLCanvasElement;
  }> {
    if (!this.theRunState || this.theRunState.rivals.length === 0) return [];
    const stageDist = this.getEffectiveStageDistance();
    const visible: Array<{
      slotIndex: number;
      rankPosition: number;
      overtaken: boolean;
      x: number;
      y: number;
      drawW: number;
      drawH: number;
      steerAngle: number;
      visualRot: number;
      hitFlashTimer: number;
      hp: number;
      maxHp: number;
      takedownDefeated: boolean;
      takedownSpinAngle: number;
      isUsingNitro: boolean;
      isEliteSprite: boolean;
      sprite: HTMLCanvasElement;
    }> = [];

    for (let i = 0; i < this.theRunState.rivals.length; i++) {
      const rival = this.theRunState.rivals[i];
      const sy = this.getRankingRivalScreenY(rival.distanceMeters);
      if (sy < horizonBottomY - 28 || sy > this.canvasH + 28) continue;

      const rProg = this.getProgressAtScreenY(sy, progress, stageDist);
      const rBounds = getEffectiveRoadBoundsAtWorldY(
        trackId,
        this.getWorldYAtScreenY(sy),
        rProg,
        this.settings.mirrorMode,
        this.effectiveSectorLevel
      );
      const phys = this.rankingRivalPhysics.get(rival.slotIndex);
      const steerAngle = phys ? phys.steerAngle : 0;
      const hitFlashTimer = phys ? phys.hitFlashTimer : 0;
      const visualRot = this.rankingRivalVisualRotMap.get(rival.slotIndex) ?? steerAngle * 0.12;
      const hp = phys ? phys.hp : 100;
      const maxHp = phys ? phys.maxHp : 100;
      const takedownDefeated = phys ? phys.takedownDefeated : false;
      const takedownSpinAngle = phys ? phys.takedownSpinAngle : 0;
      const isUsingNitro = phys ? Boolean(phys.isUsingNitro && !phys.takedownDefeated && !phys.isNeutralized) : false;

      const lockedBankCount = Math.max(1, this.sprites.rankingRivalCars.length);
      const lockedIndex = phys
        ? phys.lockedSpriteIndex
        : Math.abs(rival.rankPosition * 3 + rival.slotIndex) % lockedBankCount;
      const resolvedRival = resolveValidatedRivalSprite(
        this.sprites,
        lockedIndex,
        steerAngle,
        phys ? phys.lockedFleetSprite : null
      );
      const sprite = resolvedRival.sprite;
      const isEliteSprite = resolvedRival.isFleet;
      const { w: drawW, h: drawH } = isEliteSprite
        ? this.getFleetCarDrawSize(sprite, 60, 25, 35)
        : this.getOnTrackCarDrawSize(sprite);

      const maxHalf = Math.max(10, (rBounds.right - rBounds.left) * 0.5 - drawW * 0.5 - 1);
      const baseOff = clamp(this.getRankingRivalBaseOffset(rival.slotIndex, rBounds.narrowed), -maxHalf, maxHalf);
      const roadOffsetX = clamp(phys ? phys.roadOffsetX : baseOff, -maxHalf, maxHalf);

      visible.push({
        slotIndex: rival.slotIndex,
        rankPosition: rival.rankPosition,
        overtaken: rival.overtaken,
        x: rBounds.center + roadOffsetX,
        y: sy,
        drawW,
        drawH,
        steerAngle,
        visualRot,
        hitFlashTimer,
        hp,
        maxHp,
        takedownDefeated,
        takedownSpinAngle,
        isUsingNitro,
        isEliteSprite,
        sprite,
      });
    }

    return visible;
  }

  private renderRankingRival(
    ctx: CanvasRenderingContext2D,
    rr: {
      slotIndex: number;
      rankPosition: number;
      overtaken: boolean;
      x: number;
      y: number;
      drawW: number;
      drawH: number;
      steerAngle: number;
      visualRot: number;
      hitFlashTimer: number;
      hp: number;
      maxHp: number;
      takedownDefeated: boolean;
      takedownSpinAngle: number;
      isUsingNitro: boolean;
      isEliteSprite: boolean;
      sprite: HTMLCanvasElement;
    },
    horizonBottomY: number
  ): void {
    const rx = Math.round(rr.x);
    const ry = Math.round(rr.y);

    ctx.save();
    ctx.translate(rx, ry);
    if (rr.takedownDefeated) {
      ctx.rotate(rr.takedownSpinAngle);
    } else if (Math.abs(rr.visualRot) > 0.005) {
      ctx.rotate(rr.visualRot);
    }

    // Soft grounded contact shadow gluing the race car to the asphalt (no colored rim/ellipse)
    this.drawVehicleDropShadow(ctx, Math.round(rr.drawW * 0.9), Math.round(rr.drawH * 0.94));

    // Chama de Nitro azul/laranja vibrante em pixel art quando isUsingNitro === true
    if (rr.isUsingNitro && !rr.takedownDefeated) {
      this.renderRivalNitroExhaustFlame(ctx, rr.drawW, rr.drawH, rr.slotIndex + 1);
    }

    if (rr.isEliteSprite) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
    } else {
      ctx.imageSmoothingEnabled = false;
    }
    drawValidatedSprite(
      ctx,
      rr.sprite,
      Math.round(-rr.drawW / 2),
      Math.round(-rr.drawH / 2),
      rr.drawW,
      rr.drawH,
      getSafeDefaultRivalSprite(this.sprites)
    );

    drawVehicleProgressiveDamageOverlay(ctx, {
      hp: rr.hp,
      maxHp: rr.maxHp,
      width: rr.drawW,
      height: rr.drawH,
      isPolice: false,
      animTime: this.animTime,
      seed: 41 + rr.slotIndex,
    });

    // Flash branco rápido no sprite inteiro ao receber impacto
    if (rr.hitFlashTimer > 0) {
      const flashAlpha = clamp(rr.hitFlashTimer / 0.24, 0, 1) * 0.85;
      this.drawWhiteSpriteFlashOverlay(ctx, rr.sprite, rr.drawW, rr.drawH, flashAlpha);
    }
    ctx.restore();

    // Tag discreta + barra de HP pequena acima do Rival do Ranking na pista
    if (!rr.takedownDefeated && rr.y >= horizonBottomY - 16 && rr.y <= this.canvasH + 12) {
      const label = `#${rr.rankPosition}`;
      ctx.save();
      ctx.font = formatCanvasFont(7, true);
      const textW = Math.ceil(ctx.measureText(label).width);
      const barW = 30;
      const boxW = Math.max(barW + 6, textW + 10);
      const boxH = 18;
      const camOff = Math.round(this.cameraOffsetX);
      const bx = clamp(Math.round(rx - boxW / 2), camOff + 4, camOff + CANVAS_W - boxW - 4);
      const by = clamp(
        Math.round(ry - rr.drawH * 0.5 - boxH - 4),
        horizonBottomY + 2,
        this.canvasH - boxH - 2
      );
      const accent = rr.overtaken ? '#4ade80' : '#facc15';
      const hpRatio = clamp(rr.hp / Math.max(1, rr.maxHp), 0, 1);

      ctx.fillStyle = 'rgba(8, 12, 22, 0.90)';
      ctx.fillRect(bx, by, boxW, boxH);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, boxW - 1, boxH - 1);

      // Pequeno marcador apontando para o carro do rival
      ctx.fillStyle = accent;
      ctx.fillRect(clamp(rx - 1, bx + 2, bx + boxW - 4), by + boxH, 2, 2);

      ctx.fillStyle = rr.overtaken ? '#bbf7d0' : '#fef08a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, Math.round(bx + boxW / 2), Math.round(by + 6));

      this.drawSegmentedBossHpBar(
        ctx,
        Math.round(bx + boxW / 2),
        by + 12,
        barW,
        4,
        hpRatio,
        5,
        '#22c55e',
        '#f59e0b',
        '#ef4444'
      );
      ctx.restore();
    }
  }

  private getPlayerRenderRotation(): number {
    const airborne = (this.player.z ?? 0) > 0.01;
    if (this.player.stuntFlipActive && airborne) {
      return this.player.airborneRollAngle ?? 0;
    }
    return this.playerVisualRot;
  }

  private renderPlayer(ctx: CanvasRenderingContext2D, isWetRoad: boolean, stageNeon: boolean): void {
    if (this.player.crashTimer > 0) {
      return;
    }

    const superGlow = (this.player.superRepairGlowTimer ?? 0) > 0;
    if (this.player.invulnTimer > 0 && !superGlow && Math.floor(this.animTime * 18) % 2 === 0) {
      return;
    }

    void getBodyRollOffsetPx;
    const carPhysics = CAR_SPECS[this.settings.carId]?.physics ?? CAR_SPECS.apex_gt96.physics;
    const z = this.player.z ?? 0;
    const airborne = z > 0.01;
    const jumpTimer = this.player.jumpTimer ?? 0;
    const jumpScale = airborne
      ? getPlayerJumpScale(z)
      : jumpTimer > 0
      ? 1 + Math.sin((jumpTimer / 0.58) * Math.PI) * 0.24
      : 1;

    // Pivô único (x, y) e rotação única compartilhados entre sombra, hitbox, efeitos e sprite (zero camada fantasma)
    const px = Math.round(this.player.x);
    const py = Math.round(this.player.y);
    const rot = this.getPlayerRenderRotation();

    // Seleção estritamente exclusiva: Hi-Bit -> Frota -> 16-bit procedural (NUNCA desenha 16-bit por baixo do Hi-Bit)
    const hiBitPlayerSprite = getReadyHiBitPlayerSprite();
    let fleetPlayerSprite: HTMLCanvasElement | null = null;
    let pixelSprite: HTMLCanvasElement | null = null;
    let drawW: number;
    let drawH: number;

    if (hiBitPlayerSprite) {
      const sz = computeHiBitPlayerDrawSize(hiBitPlayerSprite, 60, 26, 36, PLAYER_HITBOX_SCRATCH);
      drawW = sz.w;
      drawH = sz.h;
    } else {
      fleetPlayerSprite = this.getPlayerFleetSprite(this.settings.carId);
      if (fleetPlayerSprite) {
        const aspect = fleetPlayerSprite.height > 0 ? fleetPlayerSprite.width / fleetPlayerSprite.height : 0.52;
        drawW = clamp(Math.round(58 * aspect), 24, 34);
        drawH = 58;
      } else {
        const visualTilt = clamp(
          this.player.steerAngle + (this.player.driftAngle ?? 0) * 0.45 + this.currentCurve * 0.35,
          -1.35,
          1.35
        );
        const carSet = this.sprites.playerCars[this.settings.carId] ?? this.sprites.playerCars.apex_gt96;
        pixelSprite = carSet.normal;
        if (visualTilt < -0.22) pixelSprite = carSet.left;
        else if (visualTilt > 0.22) pixelSprite = carSet.right;
        const sz = this.getOnTrackCarDrawSize(pixelSprite);
        drawW = sz.w;
        drawH = sz.h;
      }
    }

    // Sombra destacada no asfalto durante salto (mesmo centro e ângulo de rotação)
    if (airborne) {
      const shOff = getPlayerJumpShadowOffset(z);
      ctx.save();
      ctx.translate(px + Math.round(shOff.dx), py + Math.round(shOff.dy));
      if (Math.abs(rot) > 0.002) {
        ctx.rotate(rot);
      }
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.beginPath();
      ctx.ellipse(0, 0, drawW * 0.44, drawH * 0.44, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(px, py - Math.round(z * 0.42));
    if (jumpScale > 1.01) {
      ctx.scale(jumpScale, jumpScale);
    }
    if (Math.abs(rot) > 0.002) {
      ctx.rotate(rot);
    }

    // Sombra simples de contato no chão sob o chassi (sem elipses coloridas)
    if (!airborne) {
      this.drawVehicleDropShadow(ctx, drawW - 2, drawH - 2);
    }

    // Desenho estritamente exclusivo do chassi (if / else): Hi-Bit OU Frota OU 16-bit puro
    if (hiBitPlayerSprite) {
      drawHiBitPlayerSpriteCentered(ctx, hiBitPlayerSprite, drawW, drawH);
    } else if (fleetPlayerSprite) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(fleetPlayerSprite, Math.round(-drawW * 0.5), Math.round(-drawH * 0.5), drawW, drawH);
    } else if (pixelSprite) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(pixelSprite, Math.round(-drawW * 0.5), Math.round(-drawH * 0.5), drawW, drawH);
      ctx.save();
      ctx.scale(drawW / pixelSprite.width, drawH / pixelSprite.height);
      drawCarExclusiveOverlay(
        ctx,
        this.settings.carId,
        this.animTime,
        pixelSprite.width,
        pixelSprite.height,
        this.player.rpm
      );
      ctx.restore();
    }

    drawVehicleProgressiveDamageOverlay(ctx, {
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      width: drawW,
      height: drawH,
      isPolice: false,
      animTime: this.animTime,
      seed: 12,
    });

    // Electric blue EMP static arcs crackling over chassis during EMP failure
    if ((this.player.empTimer ?? 0) > 0) {
      const tick = Math.floor(this.animTime * 28);
      ctx.strokeStyle = tick % 2 === 0 ? '#38bdf8' : '#e0f2fe';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-10, -12 + ((tick * 5) % 10));
      ctx.lineTo(-2, -4 + ((tick * 7) % 8));
      ctx.lineTo(9, -10 + ((tick * 3) % 12));
      ctx.moveTo(-9, 8 - ((tick * 4) % 8));
      ctx.lineTo(3, 4 + ((tick * 6) % 8));
      ctx.lineTo(10, 12 - ((tick * 5) % 9));
      ctx.stroke();
    }

    // Clean Dual Afterburner Nitro Jets (alinhados ao mesmo pivô, rotação e dimensões do sprite)
    const baseY = Math.round(drawH * 0.5) - 1;
    const exLeft = -Math.max(5, Math.round(drawW * 0.21));
    const exRight = Math.max(3, Math.round(drawW * 0.21) - 3);
    if (this.player.nosActive) {
      const trailStyle = carPhysics.nosTrailStyle ?? 'default';
      const pulse = Math.sin(this.animTime * 68);
      const flameLen = 22 + Math.floor(pulse * 5);
      const flick = Math.floor(this.animTime * 48) % 2 === 0;
      const darkSheath =
        trailStyle === 'plasma_magenta'
          ? '#9d174d'
          : trailStyle === 'lava_gold'
            ? '#b45309'
            : '#0369a1';
      const midPlasma =
        trailStyle === 'plasma_magenta'
          ? '#ec4899'
          : trailStyle === 'lava_gold'
            ? '#f59e0b'
            : '#0ea5e9';
      const iceCore =
        trailStyle === 'plasma_magenta'
          ? '#fce7f3'
          : trailStyle === 'lava_gold'
            ? '#fef3c7'
            : '#bae6fd';

      const seg1 = Math.max(5, Math.floor(flameLen * 0.36));
      const seg2 = Math.max(5, Math.floor(flameLen * 0.36));
      const seg3 = Math.max(4, flameLen - seg1 - seg2);
      const midLen = seg1 + Math.floor(seg2 * 0.72);
      const tipLen = Math.max(3, seg3);
      const coreLen = Math.max(7, Math.floor(flameLen * 0.62));
      const shockY = baseY + Math.floor(flameLen * 0.34);

      for (let side = 0; side < 2; side++) {
        const ex = side === 0 ? exLeft : exRight;
        ctx.fillStyle = darkSheath;
        ctx.fillRect(ex - 1, baseY, 4, seg1 + 2);
        ctx.fillRect(ex, baseY + seg1, 3, seg2 + 2);
        ctx.fillRect(ex + 1, baseY + seg1 + seg2, 1, seg3 + 3);

        ctx.fillStyle = midPlasma;
        ctx.fillRect(ex, baseY, 3, midLen);
        ctx.fillRect(ex + 1, baseY + midLen, 1, tipLen);

        ctx.fillStyle = flick ? iceCore : '#ffffff';
        ctx.fillRect(ex + 1, baseY, 1, coreLen);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(ex, baseY + 1, 3, 2);
        ctx.fillRect(ex + 1, shockY, 1, 2);
      }
    } else if (this.slipstreamState === 'RELEASED' && this.slipstreamBoostTimer > 0) {
      const burstPulse = clamp(this.slipstreamBoostTimer / 1.65, 0.35, 1);
      const boostLen = Math.round((11 + 5 * burstPulse) + Math.sin(this.animTime * 60) * 3);
      const boostCoreLen = Math.max(5, Math.floor(boostLen * 0.65));
      for (let side = 0; side < 2; side++) {
        const ex = side === 0 ? exLeft : exRight;
        ctx.fillStyle = 'rgba(56, 189, 248, 0.6)';
        ctx.fillRect(ex - 1, baseY, 4, boostLen + 2);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(ex, baseY, 3, boostLen);
        ctx.fillStyle = '#e0f2fe';
        ctx.fillRect(ex + 1, baseY, 1, boostCoreLen);
      }
    } else if (this.slipstreamState === 'READY') {
      const readyFlick = Math.floor(this.animTime * 20) % 2 === 0;
      const glintLen = readyFlick ? 5 : 3;
      const glintCoreLen = Math.max(2, glintLen - 2);
      for (let side = 0; side < 2; side++) {
        const ex = side === 0 ? exLeft : exRight;
        ctx.fillStyle = readyFlick ? 'rgba(253, 224, 71, 0.72)' : 'rgba(56, 189, 248, 0.68)';
        ctx.fillRect(ex, baseY, 3, glintLen);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(ex + 1, baseY, 1, glintCoreLen);
      }
    } else if ((this.player.shiftFlameTimer ?? 0) > 0) {
      const popLen = 9 + Math.floor(Math.sin(this.animTime * 64) * 4);
      const flick = Math.floor(this.animTime * 40) % 2 === 0;
      const popCoreLen = Math.max(3, Math.floor(popLen * 0.55));
      for (let side = 0; side < 2; side++) {
        const ex = side === 0 ? exLeft : exRight;
        ctx.fillStyle = 'rgba(234, 88, 12, 0.55)';
        ctx.fillRect(ex - 1, baseY, 5, popLen + 2);
        ctx.fillStyle = flick ? '#f97316' : '#fb923c';
        ctx.fillRect(ex, baseY, 3, popLen);
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(ex + 1, baseY, 1, popCoreLen);
      }
    }

    // Faróis dianteiros acesos no chassi à noite, na chuva ou em túnel (alinhados ao mesmo pivô/rotação)
    if (hiBitPlayerSprite && (stageNeon || isWetRoad)) {
      const halfW = drawW * 0.5;
      const headGlowY = -Math.round(drawH * 0.5) + 5;
      ctx.fillStyle = 'rgba(254, 240, 138, 0.90)';
      ctx.beginPath();
      ctx.ellipse(-halfW * 0.54, headGlowY, 2.6, 1.7, 0, 0, Math.PI * 2);
      ctx.ellipse(halfW * 0.54, headGlowY, 2.6, 1.7, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Bright red brake taillights aligned to rear fascia when pressing FREIO, decelerating, or downshifting
    const downshiftBraking = this.downshiftBrakeTimer > 0;
    if (this.player.isBraking || this.player.isDecelerating || downshiftBraking) {
      const intense = this.player.isBraking || downshiftBraking;
      const tailY = baseY - 4;
      const tailX = Math.max(7, Math.round(drawW * 0.34));
      const tailW = 6;
      ctx.fillStyle = intense ? 'rgba(239, 68, 68, 0.75)' : 'rgba(239, 68, 68, 0.42)';
      ctx.fillRect(-tailX - 2, tailY - 1, tailW + 3, 7);
      ctx.fillRect(tailX - tailW - 1, tailY - 1, tailW + 3, 7);

      if (isWetRoad || intense) {
        ctx.fillStyle = 'rgba(220, 38, 38, 0.36)';
        ctx.fillRect(-tailX - 1, tailY + 4, tailW + 1, 11);
        ctx.fillRect(tailX - tailW, tailY + 4, tailW + 1, 11);
      }

      ctx.fillStyle = '#ff1f3d';
      ctx.fillRect(-tailX, tailY, tailW, 3);
      ctx.fillRect(tailX - tailW, tailY, tailW, 3);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-tailX + 1, tailY + 1, tailW - 2, 1);
      ctx.fillRect(tailX - tailW + 1, tailY + 1, tailW - 2, 1);
    }

    ctx.restore();
  }

  private stepTacticalSlipstream(
    dt: number,
    trackId: AnyTrackId,
    progress: number,
    stage: ReturnType<typeof getTrackConfig>,
    carProfile: (typeof CAR_SPECS)[keyof typeof CAR_SPECS]['physics'],
    carMods: EffectiveCarStatsResult['modifiers'],
    empDisabled: boolean
  ): { speedBonusKmh: number; boostAccelDeltaKmh: number } {
    const SLINGSHOT_COYOTE_SEC = 0.2;
    const SLINGSHOT_BOOST_DURATION_SEC = 1.65;
    const SLIPSTREAM_MIN_AHEAD_M = 8;
    const SLIPSTREAM_MAX_AHEAD_M = 36;
    const res = this.slipstreamResultScratch;
    res.speedBonusKmh = 0;
    res.boostAccelDeltaKmh = 0;

    const playerAirborne = isPlayerAirborne(this.player);
    const hardCancel =
      this.phase !== 'playing' ||
      this.player.crashTimer > 0 ||
      this.input.brake ||
      empDisabled ||
      (this.player.tirePunctureTimer ?? 0) > 0;

    if (hardCancel) {
      this.slipstreamState = 'INACTIVE';
      this.slipstreamCharge = 0;
      this.slipstreamCoyoteTimer = 0;
      this.slipstreamBoostTimer = 0;
      this.slipstreamActiveTarget = null;
      return res;
    }

    const triggerSlingshotRelease = (): { speedBonusKmh: number; boostAccelDeltaKmh: number } => {
      this.slipstreamState = 'RELEASED';
      this.slipstreamCharge = 1;
      this.slipstreamCoyoteTimer = 0;
      this.slipstreamBoostTimer = SLINGSHOT_BOOST_DURATION_SEC;
      this.slipstreamActiveTarget = null;
      this.drivingFlowState.telemetry.slingshots += 1;
      this.audio.playNitroBoost();
      this.shakeTrauma = Math.max(this.shakeTrauma, 0.22);
      triggerHaptic(18);
      this.addFloatingText(this.player.x, this.player.y - 44, 'VÁCUO! +VEL', '#38bdf8');
      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const offset = sideIdx === 0 ? -7 : 7;
        for (let k = 0; k < 4; k++) {
          this.spawnParticle(
            this.player.x + offset,
            this.player.y + 22,
            (Math.random() - 0.5) * 26,
            145 + Math.random() * 85,
            0.24,
            2,
            k % 2 === 0 ? '#38bdf8' : '#e0f2fe',
            'nos'
          );
        }
      }
      res.speedBonusKmh = Math.round(48 * carMods.slingshotPowerMult);
      res.boostAccelDeltaKmh = 18 + 165 * carMods.slingshotPowerMult * dt;
      return res;
    };

    // Estado RELEASED: boost completo de ultrapassagem por 1.65s
    if (this.slipstreamState === 'RELEASED') {
      this.slipstreamActiveTarget = null;
      this.slipstreamBoostTimer = Math.max(0, this.slipstreamBoostTimer - dt);
      if (this.slipstreamBoostTimer <= 0) {
        this.slipstreamState = 'INACTIVE';
        this.slipstreamCharge = 0;
        this.slipstreamCoyoteTimer = 0;
        return res;
      }
      if (Math.random() < 0.72) {
        const side = Math.random() < 0.5 ? -6 : 6;
        this.spawnParticle(
          this.player.x + side,
          this.player.y + 20,
          (Math.random() - 0.5) * 14,
          140 + Math.random() * 65,
          0.18,
          2,
          Math.random() < 0.5 ? '#38bdf8' : '#bae6fd',
          'nos'
        );
      }
      const boostFactor = clamp(this.slipstreamBoostTimer / 0.35, 0.55, 1);
      res.speedBonusKmh = Math.round(48 * carMods.slingshotPowerMult * boostFactor);
      res.boostAccelDeltaKmh = 165 * carMods.slingshotPowerMult * dt;
      return res;
    }

    const canDraft =
      !playerAirborne &&
      (this.input.accelerate || this.input.autoGas) &&
      this.player.speedKmh >= 115;

    let hasBest = false;
    let bestAheadMeters = Infinity;
    let bestKind: 'RIVAL' | 'NEMESIS' | 'RACER' | 'TRAFFIC' = 'TRAFFIC';
    let bestX = 0;
    let bestY = 0;
    let bestW = 26;
    let bestH = 48;
    let bestSpeedRatio = 1;

    if (canDraft) {
      const pBox = this.getPlayerVisualHitbox();
      const stageDist = this.getEffectiveStageDistance();
      const playerRefMaxKmh = Math.max(
        220,
        GEAR_HI_MAX_KMH + (carProfile.topSpeedDeltaKmh ?? 0) + (stage.overdriveSpeedBonusKmh ?? 0)
      );

      const evaluateCandidate = (
        kind: 'RIVAL' | 'NEMESIS' | 'RACER' | 'TRAFFIC',
        x: number,
        y: number,
        w: number,
        h: number,
        speedKmh: number,
        maxSpeedKmh: number
      ): void => {
        const aheadMeters = (this.player.y - y) * METERS_PER_WORLD_PX;
        if (aheadMeters < SLIPSTREAM_MIN_AHEAD_M || aheadMeters > SLIPSTREAM_MAX_AHEAD_M) return;

        const refWidth = Math.max(pBox.w, w);
        const lateralTol = Math.max(24, refWidth * 0.72);
        if (Math.abs(this.player.x - x) > lateralTol) return;

        if (aheadMeters < bestAheadMeters) {
          hasBest = true;
          bestAheadMeters = aheadMeters;
          bestKind = kind;
          bestX = x;
          bestY = y;
          bestW = w;
          bestH = h;
          bestSpeedRatio = maxSpeedKmh > 0 ? clamp(speedKmh / maxSpeedKmh, 0.5, 1.2) : 0.9;
        }
      };

      // 1. RIVAL (Modo Takedown)
      if (
        this.settings.mode === 'takedown' &&
        this.rival &&
        !this.rival.isNeutralized &&
        !this.rival.destroyed &&
        this.rival.hp > 0 &&
        (this.rival.spinTimer ?? 0) <= 0
      ) {
        const rbBox = this.getRivalBossVisualHitbox(this.rival.stageId);
        evaluateCandidate(
          'RIVAL',
          this.rival.x,
          this.rival.y,
          rbBox.w,
          rbBox.h,
          this.rival.speedKmh,
          playerRefMaxKmh
        );
      }

      // 2. RIVAL (Ranking / The Run)
      if (this.theRunState && this.theRunState.rivals.length > 0) {
        for (let i = 0; i < this.theRunState.rivals.length; i++) {
          const rr = this.theRunState.rivals[i];
          const phys = this.rankingRivalPhysics.get(rr.slotIndex);
          if (!phys || !phys.duelActive || phys.duelCompleted || phys.isNeutralized || phys.takedownDefeated) continue;
          const sy = this.getRankingRivalScreenY(phys.duelDistanceMeters);
          if (sy < -180 || sy > this.player.y) continue;
          const rProg = this.getProgressAtScreenY(sy, progress, stageDist);
          const rBounds = getEffectiveRoadBoundsAtWorldY(
            trackId,
            this.getWorldYAtScreenY(sy),
            rProg,
            this.settings.mirrorMode,
            this.effectiveSectorLevel
          );
          const rx = rBounds.center + phys.roadOffsetX;
          const rrBox = this.getRankingRivalVisualHitbox(rr.slotIndex);
          const speedKmh = (phys.currentMps / DISTANCE_METERS_PER_KMH_FACTOR) * 3.6;
          evaluateCandidate('RIVAL', rx, sy, rrBox.w, rrBox.h, speedKmh, playerRefMaxKmh);
        }
      }

      // 3. NEMESIS
      if (
        !this.nemesis.isNeutralized &&
        (this.nemesis.hp ?? 950) > 0 &&
        (this.nemesis.phase === 'duel' || this.nemesis.phase === 'exiting')
      ) {
        const nBox = this.getNemesisVisualHitbox();
        evaluateCandidate(
          'NEMESIS',
          this.nemesis.x,
          this.nemesis.y,
          nBox.w,
          nBox.h,
          this.nemesisDuelSpeedKmh,
          playerRefMaxKmh
        );
      }

      // 4. QUALQUER VEÍCULO DO TRÁFEGO (civis, caminhões, ônibus, polícia, street racers)
      for (let i = 0; i < this.traffic.length; i++) {
        const car = this.traffic[i];
        if (car.wrecked || car.pinballLaunched) continue;
        const aheadM = (this.player.y - car.y) * METERS_PER_WORLD_PX;
        if (aheadM < SLIPSTREAM_MIN_AHEAD_M || aheadM > SLIPSTREAM_MAX_AHEAD_M) continue;
        const tBox = this.getTrafficVisualHitbox(car);
        evaluateCandidate(
          car.isStreetRacer ? 'RACER' : 'TRAFFIC',
          car.x,
          car.y,
          tBox.w,
          tBox.h,
          car.speedKmh,
          playerRefMaxKmh
        );
      }
    }

    const steerAxis = resolveSteerAxis(this.input);

    // Estado READY: armado — ao sair do alinhamento lateral ou puxar o volante para ultrapassar, dispara RELEASED na hora
    if (this.slipstreamState === 'READY') {
      if (!canDraft) {
        this.slipstreamState = 'INACTIVE';
        this.slipstreamCharge = 0;
        this.slipstreamCoyoteTimer = 0;
        this.slipstreamActiveTarget = null;
        return res;
      }

      if (!hasBest) {
        return triggerSlingshotRelease();
      }

      const dxFromTarget = this.player.x - bestX;
      const lateralSpeed = (this.player.steerMomentumVx ?? 0) + (this.player.vx ?? 0);
      const pullingOutFromRear =
        (Math.abs(steerAxis) >= 0.45 &&
          Math.abs(dxFromTarget) >= bestW * 0.2 &&
          Math.sign(steerAxis) === Math.sign(dxFromTarget)) ||
        (Math.abs(steerAxis) >= 0.65 &&
          Math.abs(lateralSpeed) > 55 &&
          Math.sign(steerAxis) === Math.sign(lateralSpeed));
      if (pullingOutFromRear) {
        return triggerSlingshotRelease();
      }

      this.slipstreamCharge = 1;
      this.slipstreamCoyoteTimer = SLINGSHOT_COYOTE_SEC;
      this.slipstreamTargetScratch.kind = bestKind;
      this.slipstreamTargetScratch.x = bestX;
      this.slipstreamTargetScratch.y = bestY;
      this.slipstreamTargetScratch.w = bestW;
      this.slipstreamTargetScratch.h = bestH;
      this.slipstreamTargetScratch.speedRatio = bestSpeedRatio;
      this.slipstreamActiveTarget = this.slipstreamTargetScratch;
      this.drivingFlowState.telemetry.slipstreamSeconds += dt;
      if (!this.player.nosActive) {
        this.player.nos = clamp(this.player.nos + 18 * carMods.nosChargeMult * dt, 0, 100);
      }
      res.speedBonusKmh = Math.round(34 * carMods.slipstreamPowerMult);
      res.boostAccelDeltaKmh = 76 * carMods.slipstreamPowerMult * dt;
      return res;
    }

    // Estados INACTIVE / CHARGING: ganho progressivo de aceleração, velocidade máxima e recarga contínua de Nitro
    if (hasBest) {
      this.slipstreamState = 'CHARGING';
      this.slipstreamCoyoteTimer = SLINGSHOT_COYOTE_SEC;
      this.slipstreamTargetScratch.kind = bestKind;
      this.slipstreamTargetScratch.x = bestX;
      this.slipstreamTargetScratch.y = bestY;
      this.slipstreamTargetScratch.w = bestW;
      this.slipstreamTargetScratch.h = bestH;
      this.slipstreamTargetScratch.speedRatio = bestSpeedRatio;
      this.slipstreamActiveTarget = this.slipstreamTargetScratch;
      this.drivingFlowState.telemetry.slipstreamSeconds += dt;
      // Carga progressiva (0..1) com tensão crescente
      this.slipstreamCharge = Math.min(
        1,
        this.slipstreamCharge + dt * (0.55 + this.slipstreamCharge * 1.45)
      );
      if (!this.player.nosActive) {
        const nosGainPerSec = (10 + 8 * this.slipstreamCharge) * carMods.nosChargeMult;
        this.player.nos = clamp(this.player.nos + nosGainPerSec * dt, 0, 100);
      }
      if (this.slipstreamCharge >= 1) {
        this.slipstreamCharge = 1;
        this.slipstreamState = 'READY';
        for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
          const offset = sideIdx === 0 ? -6 : 6;
          this.spawnParticle(
            this.player.x + offset,
            this.player.y + 20,
            (Math.random() - 0.5) * 18,
            115 + Math.random() * 45,
            0.18,
            2,
            '#38bdf8',
            'spark'
          );
        }
      }
      const prog = this.slipstreamCharge;
      res.speedBonusKmh = Math.round((14 + 18 * prog) * carMods.slipstreamPowerMult);
      res.boostAccelDeltaKmh = (28 + 42 * prog) * carMods.slipstreamPowerMult * dt;
      return res;
    }

    // Desalinhado fora de READY: mantém carga intacta durante o Coyote Time; decai suavemente depois
    this.slipstreamActiveTarget = null;
    if (this.slipstreamState === 'CHARGING') {
      if (this.slipstreamCoyoteTimer > 0) {
        this.slipstreamCoyoteTimer = Math.max(0, this.slipstreamCoyoteTimer - dt);
      } else {
        this.slipstreamCharge = Math.max(0, this.slipstreamCharge - 0.4 * dt);
        if (this.slipstreamCharge <= 0) {
          this.slipstreamCharge = 0;
          this.slipstreamState = 'INACTIVE';
        }
      }
    } else {
      this.slipstreamState = 'INACTIVE';
      this.slipstreamCharge = 0;
      this.slipstreamCoyoteTimer = 0;
    }

    return res;
  }

  private renderSlipstreamWakeLines(ctx: CanvasRenderingContext2D): void {
    const t = this.slipstreamActiveTarget;
    if (
      !t ||
      (this.slipstreamState !== 'CHARGING' && this.slipstreamState !== 'READY') ||
      this.phase !== 'playing' ||
      this.player.crashTimer > 0 ||
      isPlayerAirborne(this.player)
    ) {
      return;
    }

    const rearY = Math.round(t.y + t.h * 0.5 + 2);
    const playerNoseY = Math.round(this.player.y - 26);
    const wakeSpan = clamp(playerNoseY - rearY, 18, 128);
    const cx = Math.round(t.x);
    const chargeNorm = clamp(this.slipstreamCharge, 0, 1);
    const isReady = this.slipstreamState === 'READY';

    ctx.save();
    for (let i = 0; i < 5; i++) {
      const phase = (this.animTime * (isReady ? 12.5 : 9.5) + i * 0.2) % 1;
      const rowY = Math.round(rearY + phase * wakeSpan);
      const shimmerX = Math.round(Math.sin(this.animTime * 22 + i * 2.1) * 1.5);
      const halfSpan = Math.max(4, Math.round(t.w * (0.34 - phase * 0.11)));
      const segW = Math.max(3, Math.round(halfSpan * 0.72));
      const alpha = (1 - phase) * (isReady ? 0.52 : 0.26 + 0.22 * chargeNorm);

      ctx.fillStyle = isReady
        ? i % 2 === 0
          ? `rgba(254, 240, 138, ${alpha.toFixed(2)})`
          : `rgba(186, 230, 253, ${alpha.toFixed(2)})`
        : i % 2 === 0
          ? `rgba(224, 242, 254, ${alpha.toFixed(2)})`
          : `rgba(125, 211, 252, ${alpha.toFixed(2)})`;
      ctx.fillRect(cx - halfSpan + shimmerX, rowY, segW, 1);
      ctx.fillRect(cx + halfSpan - segW + shimmerX, rowY, segW, 1);
    }
    ctx.restore();
  }

  private renderSlipstreamChargeBar(ctx: CanvasRenderingContext2D): void {
    if (this.player.crashTimer > 0) return;
    if (this.slipstreamState === 'INACTIVE') return;
    const isReleased = this.slipstreamState === 'RELEASED' && this.slipstreamBoostTimer > 0;
    const isReady = this.slipstreamState === 'READY';
    const isCharging = this.slipstreamState === 'CHARGING' && this.slipstreamCharge > 0.005;
    if (!isReleased && !isReady && !isCharging) return;

    const barW = 28;
    const barH = 3;
    const bx = Math.round(this.player.x - barW * 0.5);
    const by = Math.round(this.player.y + 34 - (this.player.z ?? 0) * 0.42);
    const ratio = isReleased
      ? clamp(this.slipstreamBoostTimer / 1.65, 0, 1)
      : isReady
        ? 1
        : clamp(this.slipstreamCharge, 0, 1);
    const fillW = Math.max(1, Math.round(barW * ratio));
    const holdingCoyoteOrAligned = Boolean(this.slipstreamActiveTarget) || this.slipstreamCoyoteTimer > 0;

    ctx.save();
    ctx.fillStyle = isReady
      ? Math.floor(this.animTime * 16) % 2 === 0
        ? 'rgba(253, 224, 71, 0.92)'
        : 'rgba(56, 189, 248, 0.92)'
      : 'rgba(6, 10, 18, 0.86)';
    ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(bx, by, barW, barH);
    ctx.fillStyle = isReleased
      ? Math.floor(this.animTime * 24) % 2 === 0
        ? '#e0f2fe'
        : '#38bdf8'
      : isReady
        ? Math.floor(this.animTime * 18) % 2 === 0
          ? '#fde047'
          : '#38bdf8'
        : holdingCoyoteOrAligned
          ? '#38bdf8'
          : '#64748b';
    ctx.fillRect(bx, by, fillW, barH);
    if (isReady || isReleased || holdingCoyoteOrAligned) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.fillRect(bx, by, fillW, 1);
    }
    ctx.restore();
  }

  private renderShockwaves(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.shockwaves.length; i++) {
      const sw = this.shockwaves[i];
      const alpha = clamp(sw.life / Math.max(0.01, sw.maxLife), 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha * 0.85;
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(Math.round(sw.x), Math.round(sw.y), Math.round(sw.radius), 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = alpha * 0.55;
      ctx.strokeStyle = sw.innerColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(Math.round(sw.x), Math.round(sw.y), Math.max(2, Math.round(sw.radius * 0.72)), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private renderEmpTargetCircle(ctx: CanvasRenderingContext2D): void {
    const heli = this.empHeli;
    if (heli.warningTimer <= 0 && heli.dischargeFlashTimer <= 0) return;
    const cx = Math.round(heli.targetX);
    const cy = Math.round(heli.targetY);
    const radius = EMP_HELI_RADIUS_PX;

    ctx.save();
    if (heli.dischargeFlashTimer > 0) {
      const a = clamp(heli.dischargeFlashTimer / 0.45, 0, 1);
      ctx.fillStyle = `rgba(56, 189, 248, ${(a * 0.55).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const ratio = clamp(1 - heli.warningTimer / 2.2, 0, 1);
    const pulse = 0.5 + 0.5 * Math.sin(this.animTime * 22);
    ctx.fillStyle = `rgba(14, 165, 233, ${(0.16 + pulse * 0.18).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = pulse > 0.5 ? '#38bdf8' : '#e0f2fe';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Shrinking inner lock-on countdown ring
    const innerR = Math.max(4, Math.round(radius * (1 - ratio)));
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.stroke();

    // ALERTA EMP label inside target zone
    ctx.font = formatCanvasFont(8, true);
    ctx.textAlign = 'center';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 2;
    ctx.strokeText('ALERTA EMP', cx, cy + 2);
    ctx.fillStyle = pulse > 0.5 ? '#e0f2fe' : '#38bdf8';
    ctx.fillText('ALERTA EMP', cx, cy + 2);
    ctx.restore();
  }

  private renderEmpHelicopter(ctx: CanvasRenderingContext2D): void {
    const heli = this.empHeli;
    const hx = Math.round(heli.x);
    const hy = Math.round(heli.y);
    const body = this.sprites.empHeliBody;

    // Offset ground shadow projected down-right on the road
    ctx.save();
    ctx.translate(hx + 22, hy + 26);
    ctx.fillStyle = 'rgba(4, 6, 12, 0.34)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 14, 24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Helicopter fuselage + blinking warning beacons
    ctx.save();
    ctx.translate(hx, hy);
    ctx.drawImage(body, Math.round(-body.width / 2), Math.round(-body.height / 2));

    // Spinning 4-blade top-down main rotor + translucent motion blur disc
    ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.beginPath();
    ctx.arc(0, -6, 26, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(0, -6);
    ctx.rotate(heli.rotorAngle);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-26, -2, 52, 4);
    ctx.fillRect(-2, -26, 4, 52);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(-24, -1, 48, 2);
    ctx.fillRect(-1, -24, 2, 48);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(-3, -3, 6, 6);
    ctx.restore();

    // EMP energy discharge beam from nose emitter down to target circle
    if (heli.dischargeFlashTimer > 0) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 8);
      ctx.lineTo(Math.round(heli.targetX - hx), Math.round(heli.targetY - hy));
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, 8);
      ctx.lineTo(Math.round(heli.targetX - hx), Math.round(heli.targetY - hy));
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderTimeAttackGhost(
    ctx: CanvasRenderingContext2D,
    trackId: AnyTrackId,
    progress: number,
    horizonBottomY: number
  ): void {
    const pose = this.activeGhostPose;
    const ghost = this.activeGhost;
    if (!pose || !ghost) return;

    const stageDist = this.getEffectiveStageDistance();
    const gapMeters = pose.distanceMeters - this.distanceMeters;
    const ghostScreenY = this.player.y - gapMeters * WORLD_PX_PER_METER;

    // 1. Luminous cyan holographic light trail following curved asphalt
    if (this.ghostTrail.length >= 2) {
      ctx.save();
      for (let i = 0; i < this.ghostTrail.length; i++) {
        const pt = this.ghostTrail[i];
        const sy = this.player.y - (pt.worldY - this.trackDistance);
        if (sy < horizonBottomY - 12 || sy > this.canvasH + 16) continue;
        const pProg = this.getProgressAtScreenY(sy, progress, stageDist);
        const pBounds = getEffectiveRoadBoundsAtWorldY(
          trackId,
          pt.worldY,
          pProg,
          this.settings.mirrorMode,
          this.effectiveSectorLevel
        );
        const px = pBounds.center + pt.roadOffsetX;
        const a = clamp(pt.alpha, 0, 0.72);
        const w = pt.nosActive ? 7 : 4;
        ctx.fillStyle = pt.nosActive
          ? `rgba(103, 232, 249, ${(a * 0.85).toFixed(2)})`
          : `rgba(34, 211, 238, ${(a * 0.55).toFixed(2)})`;
        ctx.fillRect(Math.round(px - 6 - w / 2), Math.round(sy - 2), w, 6);
        ctx.fillRect(Math.round(px + 6 - w / 2), Math.round(sy - 2), w, 6);
      }
      ctx.restore();
    }

    // 2. On-screen semi-transparent cyan hologram car
    if (ghostScreenY > horizonBottomY - 38 && ghostScreenY < this.canvasH + 38) {
      const gProg = this.getProgressAtScreenY(ghostScreenY, progress, stageDist);
      const gBounds = getEffectiveRoadBoundsAtWorldY(
        trackId,
        this.getWorldYAtScreenY(ghostScreenY),
        gProg,
        this.settings.mirrorMode,
        this.effectiveSectorLevel
      );
      const gx = gBounds.center + pose.roadOffsetX;
      const gy = ghostScreenY;
      const fleetGhostSprite = this.getPlayerFleetSprite(ghost.carId);
      const carSet = this.sprites.playerCars[ghost.carId] ?? this.sprites.playerCars.apex_gt96;
      const sprite =
        fleetGhostSprite ??
        (pose.steerAngle < -0.25 ? carSet.left : pose.steerAngle > 0.25 ? carSet.right : carSet.normal);
      const flicker = 0.46 + 0.1 * Math.sin(this.animTime * 22);

      ctx.save();
      ctx.translate(Math.round(gx), Math.round(gy));
      if (Math.abs(pose.steerAngle) > 0.04) {
        ctx.rotate(clamp(pose.steerAngle * 0.14, -0.35, 0.35));
      }

      // Semi-transparent ghost car body
      const { w: gW, h: gH } = fleetGhostSprite
        ? this.getFleetCarDrawSize(fleetGhostSprite, 58, 24, 34)
        : this.getOnTrackCarDrawSize(sprite);
      ctx.globalAlpha = flicker;
      if (fleetGhostSprite) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
      } else {
        ctx.imageSmoothingEnabled = false;
      }
      ctx.drawImage(sprite, Math.round(-gW / 2), Math.round(-gH / 2), gW, gH);

      // Holographic cyan tint wash + scanlines
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.34;
      ctx.fillStyle = '#22d3ee';
      ctx.fillRect(Math.round(-gW / 2 + 2), Math.round(-gH / 2 + 2), gW - 4, gH - 4);
      ctx.globalCompositeOperation = 'source-over';

      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 1;
      ctx.strokeRect(
        Math.round(-gW / 2),
        Math.round(-gH / 2),
        gW,
        gH
      );

      // Horizontal hologram scanlines
      ctx.fillStyle = 'rgba(165, 243, 252, 0.45)';
      for (let sy = -Math.floor(gH / 2) + 2; sy < gH / 2; sy += 4) {
        ctx.fillRect(Math.round(-gW / 2 + 1), sy, gW - 2, 1);
      }

      // Bright cyan plasma flame when ghost is firing Nitro
      if (pose.nosActive) {
        const flameLen = 10 + Math.round(Math.abs(Math.sin(this.animTime * 40)) * 7);
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = '#67e8f9';
        ctx.fillRect(-5, Math.round(gH / 2 - 1), 3, flameLen);
        ctx.fillRect(2, Math.round(gH / 2 - 1), 3, flameLen);
        ctx.fillStyle = '#ecfeff';
        ctx.fillRect(-4, Math.round(gH / 2 - 1), 1, Math.round(flameLen * 0.65));
        ctx.fillRect(3, Math.round(gH / 2 - 1), 1, Math.round(flameLen * 0.65));
      }

      // Crisp GHOST tag above hologram
      ctx.globalAlpha = 0.92;
      ctx.font = formatCanvasFont(7, true);
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(8, 47, 73, 0.88)';
      ctx.fillRect(-16, Math.round(-gH / 2 - 11), 32, 8);
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 1;
      ctx.strokeRect(-16, Math.round(-gH / 2 - 11), 32, 8);
      ctx.fillStyle = '#a5f3fc';
      ctx.fillText('GHOST', 0, Math.round(-gH / 2 - 4));

      ctx.restore();
    } else if (this.phase === 'playing') {
      // Offscreen ghost directional tracker chip (top or bottom edge)
      const isAhead = gapMeters > 0;
      const chipY = isAhead ? horizonBottomY + 26 : this.canvasH - 20;
      const gBounds = getEffectiveRoadBoundsAtWorldY(
        trackId,
        this.getWorldYAtScreenY(chipY),
        progress,
        this.settings.mirrorMode,
        this.effectiveSectorLevel
      );
      const camOff = Math.round(this.cameraOffsetX);
      const chipX = clamp(Math.round(gBounds.center + pose.roadOffsetX), camOff + 52, camOff + CANVAS_W - 52);
      const distLabel = `${isAhead ? '▲' : '▼'} GHOST ${Math.abs(Math.round(gapMeters))}m`;
      ctx.save();
      ctx.fillStyle = 'rgba(8, 47, 73, 0.88)';
      ctx.fillRect(chipX - 38, chipY - 6, 76, 12);
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 1;
      ctx.strokeRect(chipX - 38, chipY - 6, 76, 12);
      ctx.font = formatCanvasFont(7, true);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#a5f3fc';
      ctx.fillText(distLabel, chipX, chipY + 2);
      ctx.restore();
    }
  }

  private renderArcadeCheckpointOverlay(ctx: CanvasRenderingContext2D, _trackId: AnyTrackId): void {
    const topAnchor = this.getHorizonTopY() + HORIZON_HEIGHT_PX + 5;
    // Dynamic Police Capture Progress Alert ("SENDO PRESO!") above player car when pinned below 55 km/h
    const bustedTimer = this.player.bustedTimer ?? 0;
    if (bustedTimer > 0.12 && this.player.crashTimer <= 0) {
      const ratio = clamp(bustedTimer / POLICE_BUSTED_DURATION_SEC, 0, 1);
      const blink = Math.floor(this.animTime * 16) % 2 === 0;
      const cx = Math.round(CANVAS_W / 2);
      const by = clamp(Math.round(this.player.y - 68), topAnchor + 22, this.canvasH - 120);
      const boxW = 148;
      const boxH = 26;
      const bx = Math.round(cx - boxW / 2);
      ctx.save();
      ctx.fillStyle = 'rgba(9, 11, 18, 0.92)';
      ctx.fillRect(bx, by, boxW, boxH);
      ctx.strokeStyle = blink ? '#ef4444' : '#3b82f6';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx, by, boxW, boxH);
      ctx.font = formatCanvasFont(10, true);
      ctx.textAlign = 'center';
      ctx.fillStyle = blink ? '#fca5a5' : '#93c5fd';
      ctx.fillText('SENDO PRESO!', cx, by + 11);
      const barX = bx + 8;
      const barY = by + 16;
      const barW = boxW - 16;
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(barX, barY, barW, 5);
      ctx.fillStyle = blink ? '#ef4444' : '#3b82f6';
      ctx.fillRect(barX, barY, Math.round(barW * ratio), 5);
      ctx.restore();
    }
  }

  private renderRainOverlay(ctx: CanvasRenderingContext2D): void {
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.38)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < this.rainDrops.length; i++) {
      const d = this.rainDrops[i];
      const rx = Math.round(d.x);
      const ry = Math.round(d.y);
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 3, ry + d.len);
    }
    ctx.stroke();

    const splashTick = Math.floor(this.animTime * 18);
    ctx.fillStyle = 'rgba(224, 242, 254, 0.32)';
    for (let i = 0; i < 6; i++) {
      const sx = ROAD_CENTER_X - 75 + ((i * 53 + splashTick * 17) % 150);
      const sy = ((i * 89 + splashTick * 31) % (this.canvasH - 40)) + 20;
      ctx.fillRect(sx, sy, 3, 1);
    }
  }

  private renderTitleNightHighway(ctx: CanvasRenderingContext2D): void {
    const h = this.canvasH;
    const scrollInt = Math.floor(this.trackDistance * 1.15);
    ctx.imageSmoothingEnabled = false;

    // 1. Living 16-bit Neo Geo Night Coastal Highway (Ocean + Copacabana Calçadão left, Neon City right)
    const roadLeft = 96;
    const roadRight = CANVAS_W - 88;
    const roadCenter = Math.round((roadLeft + roadRight) / 2);

    // Left: Deep midnight Atlantic Ocean + animated foam surf + wet beach sand
    ctx.fillStyle = '#07142b';
    ctx.fillRect(0, 0, 50, h);
    ctx.fillStyle = '#0c274d';
    ctx.fillRect(22, 0, 26, h);
    ctx.fillStyle = '#1e3a5f';
    ctx.fillRect(42, 0, 14, h);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(54, 0, 18, h); // Night beach strip

    // Animated ocean waves & white surf foam
    for (let y = 0; y < h; y += 8) {
      const waveX = 40 + Math.round(Math.sin((y + scrollInt * 0.35) * 0.055 + this.animTime * 2.8) * 5);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(waveX, y, 3, 6);
      ctx.fillStyle = '#bae6fd';
      ctx.fillRect(waveX + 3, y + 1, 2, 4);
      const shimmerX = 8 + ((y * 7 + Math.floor(this.animTime * 14)) % 24);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.fillRect(shimmerX, y, 5, 2);
    }

    // Copacabana black-and-white mosaic wave promenade (calçadão) along left curb!
    const promX = 70;
    const promW = 24;
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(promX, 0, promW, h);
    for (let y = 0; y < h; y += 4) {
      const wy = y + scrollInt;
      const shift = Math.round(Math.sin(wy * 0.095) * 4);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(promX + 2 + shift, y, 6, 4);
      ctx.fillRect(promX + 14 + shift, y, 5, 4);
    }
    ctx.fillStyle = '#475569';
    ctx.fillRect(roadLeft - 3, 0, 3, h);

    // Right: Urban Night Sidewalk + Neon Hotel / Arcade Buildings
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(roadRight, 0, CANVAS_W - roadRight, h);
    ctx.fillStyle = '#334155';
    ctx.fillRect(roadRight, 0, 4, h);

    // Scrolling sidewalk tiles & neon-lit rooftops on the right
    const bldgPeriod = 128;
    const bldgOff = scrollInt % bldgPeriod;
    const neonWords = ['HOTEL', 'APEX', 'NIGHTS'];
    const neonColors = ['#22d3ee', '#ec4899', '#a855f7'];
    for (let idx = -1; idx <= Math.ceil(h / bldgPeriod) + 1; idx++) {
      const by = idx * bldgPeriod + bldgOff - bldgPeriod;
      const bIdx = Math.abs(idx + Math.floor(scrollInt / bldgPeriod)) % neonWords.length;
      const bx = roadRight + 14;
      const bw = CANVAS_W - bx;

      // Building dark shadow & roof mass
      ctx.fillStyle = '#090f1d';
      ctx.fillRect(bx - 3, by + 6, bw + 3, 98);
      ctx.fillStyle = '#172554';
      ctx.fillRect(bx, by + 4, bw, 94);
      ctx.fillStyle = '#1e3a8a';
      ctx.fillRect(bx + 3, by + 7, bw - 6, 86);
      // Rooftop AC unit & glowing skylight
      ctx.fillStyle = '#334155';
      ctx.fillRect(bx + 14, by + 16, 18, 16);
      ctx.fillStyle = '#64748b';
      ctx.fillRect(bx + 16, by + 18, 14, 4);
      // Lit windows along facade
      ctx.fillStyle = bIdx % 2 === 0 ? '#fde047' : '#38bdf8';
      for (let wy = by + 18; wy < by + 84; wy += 16) {
        ctx.fillRect(bx + 3, wy, 5, 7);
      }

      // Glowing Vertical Neon Sign protruding over sidewalk + wet reflection on asphalt!
      const signColor = neonColors[bIdx];
      const signY = by + 34;
      ctx.fillStyle = '#020617';
      ctx.fillRect(roadRight + 2, signY, 13, 44);
      ctx.strokeStyle = signColor;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(roadRight + 2.5, signY + 0.5, 12, 43);
      ctx.fillStyle = signColor;
      ctx.globalAlpha = 0.24;
      ctx.fillRect(roadRight - 26, signY - 4, 30, 52);
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#f8fafc';
      for (let c = 0; c < 4; c++) {
        ctx.fillRect(roadRight + 6, signY + 6 + c * 9, 5, 4);
      }
    }

    // Left scrolling coastal palm trees scaled up for real foreground depth
    const palmPeriod = 96;
    const palmOff = scrollInt % palmPeriod;
    for (let py = palmOff - palmPeriod; py < h + 40; py += palmPeriod) {
      if (this.sprites.palmTree) {
        const pw = Math.round(this.sprites.palmTree.width * 1.45);
        const ph = Math.round(this.sprites.palmTree.height * 1.45);
        ctx.drawImage(this.sprites.palmTree, 32, Math.round(py), pw, ph);
      }
    }

    // 2. Crisp Night Highway Asphalt with Wet Neon Puddle Reflections
    ctx.fillStyle = '#111827';
    ctx.fillRect(roadLeft, 0, roadRight - roadLeft, h);
    ctx.fillStyle = '#172033';
    ctx.fillRect(roadLeft + 6, 0, roadRight - roadLeft - 12, h);

    // Tire wear tracks
    ctx.fillStyle = 'rgba(2, 6, 23, 0.35)';
    for (const laneX of [roadLeft + 26, roadLeft + 62, roadRight - 62, roadRight - 26]) {
      ctx.fillRect(laneX - 7, 0, 4, h);
      ctx.fillRect(laneX + 3, 0, 4, h);
    }

    // Double yellow center median + white dashed lane dividers
    ctx.fillStyle = '#facc15';
    ctx.fillRect(roadCenter - 3, 0, 2, h);
    ctx.fillRect(roadCenter + 1, 0, 2, h);
    ctx.fillStyle = '#94a3b8';
    const dashPeriod = 44;
    const dashOff = scrollInt % dashPeriod;
    const laneStep = (roadRight - roadLeft) / 4;
    for (let dy = dashOff - dashPeriod; dy < h; dy += dashPeriod) {
      ctx.fillRect(Math.round(roadLeft + laneStep - 1), dy, 2, 22);
      ctx.fillRect(Math.round(roadRight - laneStep - 1), dy, 2, 22);
    }

    // Warm yellow streetlight pools along both curbs
    const lampPeriod = 112;
    const lampOff = scrollInt % lampPeriod;
    for (let ly = lampOff - lampPeriod; ly < h + 60; ly += lampPeriod) {
      ctx.fillStyle = 'rgba(253, 224, 71, 0.14)';
      ctx.beginPath();
      ctx.arc(roadLeft + 10, ly, 24, 0, Math.PI * 2);
      ctx.arc(roadRight - 10, ly + 48, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(roadLeft - 2, ly - 2, 6, 4);
      ctx.fillRect(roadRight - 4, ly + 46, 6, 4);
    }

    // 3. Ambient highway light streaks (passing night traffic far lanes)
    const span = h + 120;
    const streakY1 = (((Math.round(this.animTime * 360) + 40) % span) - 60);
    const streakY2 = (((Math.round(this.animTime * 420) + 280) % span) - 60);
    const leftFastX = Math.round(roadLeft + laneStep * 0.5);
    const rightFastX = Math.round(roadRight - laneStep * 0.5);
    ctx.fillStyle = 'rgba(224, 242, 254, 0.72)';
    ctx.fillRect(leftFastX - 6, streakY1 - 46, 2, 46);
    ctx.fillRect(leftFastX + 4, streakY1 - 46, 2, 46);
    ctx.fillStyle = 'rgba(239, 68, 68, 0.78)';
    ctx.fillRect(rightFastX - 6, streakY2 - 52, 2, 52);
    ctx.fillRect(rightFastX + 4, streakY2 - 52, 2, 52);

    // 4. Hero Selected Player Car ripping upward at 450 km/h with dual blue-plasma Nitro flames!
    const fleetHeroSprite = this.getPlayerFleetSprite(this.settings.carId);
    const carSprites =
      this.sprites.playerCars[this.settings.carId] ?? this.sprites.playerCars.apex_gt96;
    const carSprite = fleetHeroSprite ?? carSprites.normal;
    const heroX = Math.round(roadCenter + Math.sin(this.animTime * 1.15) * 16);
    const heroY = Math.round(h * 0.57 + Math.sin(this.animTime * 2.4) * 5);

    ctx.save();
    ctx.translate(heroX, heroY);
    ctx.rotate(Math.cos(this.animTime * 1.15) * 0.075);

    // Bright twin headlight cones illuminating wet night asphalt ahead
    const headGrad = ctx.createLinearGradient(0, -18, 0, -110);
    headGrad.addColorStop(0, 'rgba(254, 249, 195, 0.42)');
    headGrad.addColorStop(1, 'rgba(254, 249, 195, 0)');
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.moveTo(-10, -16);
    ctx.lineTo(-28, -110);
    ctx.lineTo(-2, -110);
    ctx.lineTo(-4, -16);
    ctx.moveTo(4, -16);
    ctx.lineTo(2, -110);
    ctx.lineTo(28, -110);
    ctx.lineTo(10, -16);
    ctx.fill();

    // Clean subtle cast shadow beneath hero car (zero colored under-car ellipses)
    const { w: heroW, h: heroH } = fleetHeroSprite
      ? this.getFleetCarDrawSize(fleetHeroSprite, 58, 24, 34)
      : this.getOnTrackCarDrawSize(carSprite, 0.7);
    this.drawVehicleDropShadow(ctx, heroW - 2, heroH - 2);

    // Dual Blue-Plasma Nitro Jets + Orange Sparks behind the Hero Car!
    const flameLen = 32 + Math.floor(Math.sin(this.animTime * 54) * 8);
    const baseY = Math.round(heroH / 2) - 1;
    for (const ex of [-6, 4]) {
      ctx.fillStyle = 'rgba(14, 165, 233, 0.48)';
      ctx.fillRect(ex - 2, baseY, 6, flameLen + 8);
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(ex - 1, baseY, 4, flameLen + 3);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(ex, baseY, 3, flameLen - 2);
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(ex + 1, baseY, 1, Math.floor(flameLen * 0.6));
    }

    // Flying sparks & drift smoke puffs
    const sparkTick = Math.floor(this.animTime * 24);
    for (let s = 0; s < 8; s++) {
      const sx = ((s * 17 + sparkTick * 7) % 28) - 14;
      const sy = baseY + 6 + ((s * 13 + sparkTick * 11) % 34);
      ctx.fillStyle = s % 2 === 0 ? '#fde047' : '#fb923c';
      ctx.fillRect(sx, sy, 2, 2);
    }

    // Hero Car Sprite
    if (fleetHeroSprite) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
    } else {
      ctx.imageSmoothingEnabled = false;
    }
    ctx.drawImage(carSprite, Math.round(-heroW / 2), Math.round(-heroH / 2), heroW, heroH);
    if (!fleetHeroSprite) {
      ctx.save();
      ctx.scale(heroW / carSprite.width, heroH / carSprite.height);
      drawCarExclusiveOverlay(
        ctx,
        this.settings.carId,
        this.animTime,
        carSprite.width,
        carSprite.height,
        0.85
      );
      ctx.restore();
    }
    ctx.restore();

    // Subtle kinetic edge speed lines for living cover energy
    const lineTick = Math.floor(this.animTime * 30);
    for (let i = 0; i < 10; i++) {
      const sx = i % 2 === 0 ? 4 + (i * 5) % 24 : CANVAS_W - 8 - (i * 7) % 24;
      const sy = ((i * 67 + lineTick * 29) % h);
      ctx.fillStyle = i % 3 === 0 ? 'rgba(56, 189, 248, 0.35)' : 'rgba(248, 250, 252, 0.25)';
      ctx.fillRect(sx, sy, 1, 24);
    }
  }
}
