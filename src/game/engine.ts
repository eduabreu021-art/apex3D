import { ArcadeAudioEngine } from './audio';
import { SteerSensitivity, resolveSteerAxis } from './touchControls';
import {
  RIO_METERS_PER_PX,
  RIO_PX_PER_METER,
  RIO_SPRINT_FINISH_S,
  RIO_SPRINT_LENGTH_KM,
  RIO_TOTAL_LAPS,
  RIO_TOTAL_RACE_METERS,
  RioSectorSample,
  isRioCircuitTrack,
  sampleRioSectorInto,
} from './rioCircuit';
import {
  RIO_ORLA_MANHOLES,
  type RioLapProgressState,
  type RioSplineFrame,
  type RioSurfaceSample,
  advanceRioLapProgress,
  clampRioSprintS,
  createRioLapProgressState,
  createRioSplineFrame,
  createRioSurfaceSample,
  getRoadHalfWidth,
  getRoadLateralBoundsInto,
  isInOrlaMedianOpening,
  resetRioLapProgressState,
  sampleRioSplineInto,
  sampleRioSurfaceAtInto,
  type RioRoadLateralBounds,
} from './rioSpline3d';
import {
  RushN64Physics,
  RushN64StepOutput,
  applyRushWallSlideAssist,
} from './rushN64Physics';
import {
  DEFAULT_RUSH_CAR_HANDLING_SPEC,
  type RushCarHandlingSpec,
  type RushCarInput3D,
  type RushCarState3D,
  createRushCarState3D,
  resetRushCarState3D,
  stepRushCarPhysics3D,
} from './rushCarPhysics3d';
import {
  BRIDGE_JET_BONUS_POINTS,
  CHECKPOINT_INITIAL_TIME_SEC,
  CHECKPOINT_INTERVAL_METERS,
  CHECKPOINT_MAX_TIME_SEC,
  CHECKPOINT_PASS_BONUS_POINTS,
  CHECKPOINT_TIME_BONUS_SEC,
  DISTANCE_METERS_PER_KMH_FACTOR,
  DISTANCE_PACE_TIME_RATIO,
  GEAR_HI_MAX_KMH,
  GEAR_HI_NOS_MAX_KMH,
  JUMP_RAMP_GRAVITY,
  JUMP_RAMP_LAUNCH_VZ,
  PLAYER_MAX_HP,
  PLAYER_TAKEDOWN_MAX_HP,
  SECTOR_PORTAL_HEAL_HP,
  STUNT_FLIP_BONUS_POINTS,
  STUNT_FLIP_NOS_BONUS,
  WORLD_SCROLL_PX_PER_KMH,
} from './constants';
import {
  APEX_CURVE_LOOKAHEAD_PX,
  ApexExitState,
  CENTRIFUGAL_MAX_JERK,
  CENTRIFUGAL_STEER_MARGIN,
  CENTRIFUGAL_TAU,
  COMBAT_HIT_COOLDOWN_SEC,
  CREST_UNLOAD_DURATION,
  CURVE_FILTER_TAU,
  GuardrailImpactContext,
  TRACK_PX_PER_METER,
  WALL_BOUNCE_COEF,
  applyGuardrailWallGrind,
  checkBridgeJetTrigger,
  clamp,
  computeActiveCurveCentrifugalForce,
  computeScaledPlayerDamage,
  createApexExitState,
  getCarMaxSpeedKmh,
  getEffectiveRoadBoundsAtWorldY as rawGetEffectiveRoadBoundsAtWorldY,
  getMaxSteerLateralSpeedAtSpeed,
  getRoadCenterX,
  getRoadLeftEdge,
  getRoadRightEdge,
  getVisualDamageStage,
  isPlayerWallRecoveryActive,
  laneToRoadOffset,
  loadHighScore,
  resetApexExitState,
  saveHighScore,
  stepApexExit,
  stepNosState,
  stepPlayerRecoil,
  stepPlayerWeightAndDrift,
  stepSkidAndSteer,
  stepSpeedAndGear,
} from './physics';
import {
  applyCareerStatsDelta,
  CareerStats,
  loadCareerStats,
  saveCareerStats,
} from './stats';
// ==================== PALETA S05 ZONA SUL (EXTRAÍDA PARA PIPELINE 3D) ====================

export const S05_TROPICAL_SUNSET_PALETTE_OVERRIDE = {
  groundBase: '#4d3a2c',
  groundAccent: '#634a36',
  groundHighlight: '#856447',
  asphaltBase: '#2d292e',
  asphaltEdge: '#3b353d',
  curbPrimary: '#f97316',
  curbSecondary: '#fef3c7',
  laneMarker: '#fde68a',
  skyTop: '#c2410c',
  isNight: false,
} as const;

export function isS05ZonaSulTrack(trackId: number | string, profileId?: string): boolean {
  return profileId === 'S05' || trackId === 5 || trackId === '5' || trackId === 'S05';
}

export function resolveS05TropicalSunsetPalette<
  T extends {
    groundBase: string;
    groundAccent: string;
    groundHighlight: string;
    asphaltBase?: string;
    isNight?: boolean;
  }
>(trackId: number | string, profileId: string | undefined, palette: T): T {
  if (!isS05ZonaSulTrack(trackId, profileId)) {
    return palette;
  }
  return {
    ...palette,
    groundBase: S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.groundBase,
    groundAccent: S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.groundAccent,
    groundHighlight: S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.groundHighlight,
    ...(palette.asphaltBase !== undefined
      ? { asphaltBase: S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.asphaltBase }
      : {}),
    isNight: false,
  };
}

function stepCameraZoomScale(
  currentZoom: number,
  dt: number,
  speedKmh: number,
  maxSpeedKmh: number,
  isMenuAttract: boolean
): number {
  if (isMenuAttract) return 1.0;
  const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 1 / 60;
  const safeMaxSpeed = Math.max(1, maxSpeedKmh || 320);
  const speedRatio = clamp((speedKmh || 0) / safeMaxSpeed, 0, 1);
  const targetZoom = clamp(1.0 - speedRatio * 0.08, 0.92, 1.0);
  const zoomAlpha = 1 - Math.exp(-3.5 * safeDt);
  return clamp(currentZoom + (targetZoom - currentZoom) * zoomAlpha, 0.92, 1.0);
}

interface ExplosionShakeState {
  shakeTimer: number;
  shakeDuration: number;
  shakeAmplitude: number;
  shakeOffsetX: number;
  shakeOffsetY: number;
}

function createExplosionShakeState(): ExplosionShakeState {
  return {
    shakeTimer: 0,
    shakeDuration: 0.26,
    shakeAmplitude: 0,
    shakeOffsetX: 0,
    shakeOffsetY: 0,
  };
}

function resetExplosionShakeState(state: ExplosionShakeState): void {
  state.shakeTimer = 0;
  state.shakeAmplitude = 0;
  state.shakeOffsetX = 0;
  state.shakeOffsetY = 0;
}

function triggerExplosionShakeAndHitstop(
  state: ExplosionShakeState,
  options?: { scale?: number; triggerShake?: boolean }
): number {
  const scale = Math.max(0.5, Math.min(2.2, options?.scale ?? 1));
  if (options?.triggerShake !== false) {
    state.shakeDuration = 0.26;
    state.shakeTimer = state.shakeDuration;
    state.shakeAmplitude = Math.max(state.shakeAmplitude, Math.min(8, 4.5 * scale));
  }
  return scale >= 1.15 ? 0.045 : 0.028;
}

function stepExplosionShake(state: ExplosionShakeState, dt: number): void {
  if (state.shakeTimer <= 0) {
    state.shakeTimer = 0;
    state.shakeAmplitude = 0;
    state.shakeOffsetX = 0;
    state.shakeOffsetY = 0;
    return;
  }
  state.shakeTimer = Math.max(0, state.shakeTimer - dt);
  const ratio = state.shakeDuration > 0 ? state.shakeTimer / state.shakeDuration : 0;
  const mag = state.shakeAmplitude * ratio;
  state.shakeOffsetX = Math.round((Math.random() - 0.5) * 2 * mag);
  state.shakeOffsetY = Math.round((Math.random() - 0.5) * 2 * mag);
}

function getExplosionShakeOffset(state: ExplosionShakeState): { x: number; y: number } {
  return {
    x: state.shakeOffsetX,
    y: state.shakeOffsetY,
  };
}
import {
  DEFAULT_TRACK_PROFILE,
  formatSectorProfileId,
  getRoadSlopeAtDistance,
  getTrackCurvatureAtDistance,
  getTrackProfile,
  sampleTrackCurveInto,
  SLOPE_MAX_GRADE,
  TrackCurveSample,
  TrackProfile,
} from './trackProfiles';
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
  Renderer3DFrameState,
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

// Conversion factor from real 3D spline curvature (rad/m) to Simcade curvature scale
const RIO_SPLINE_CURV_TO_ARCADE = 250;
const RIO_CACHE_FRAME_SCRATCH: RioSplineFrame = createRioSplineFrame();
const RIO_BOUNDS_FRAME_SCRATCH: RioSplineFrame = createRioSplineFrame();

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

function sampleRioCurveFromSplineInto(out: TrackCurveSample, sMeters: number): void {
  sampleRioSplineInto(RIO_CACHE_FRAME_SCRATCH, sMeters);
  const k = clamp(RIO_CACHE_FRAME_SCRATCH.curvature * RIO_SPLINE_CURV_TO_ARCADE, -1.55, 1.55);
  const absK = Math.abs(k);
  out.curvature = k;
  out.direction = absK < 0.04 ? 0 : k > 0 ? 1 : -1;
  out.severity = absK < 0.14 ? 0 : absK < 0.5 ? 1 : absK < 0.9 ? 2 : 3;
  out.apexFactor = clamp(absK / 1.1, 0, 1);
  out.kind =
    absK < 0.08
      ? 'straight'
      : absK < 0.45
        ? 'long_high'
        : absK < 0.85
          ? 'medium'
          : 'tight';
}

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
  if (isRio) {
    sampleRioCurveFromSplineInto(curveSampleScratch, distanceMeters);
  } else {
    sampleTrackCurveInto(curveSampleScratch, trackId, distanceMeters, mirrorMode);
  }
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
    if (isRio) {
      sampleRioCurveFromSplineInto(curveSampleScratch, sMeters);
    } else {
      sampleTrackCurveInto(curveSampleScratch, trackId, sMeters, mirrorMode);
    }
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
    if (isRio) {
      sampleRioCurveFromSplineInto(curveSampleScratch, sMeters);
    } else {
      sampleTrackCurveInto(curveSampleScratch, trackId, sMeters, mirrorMode);
    }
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
      sampleRioSplineInto(RIO_BOUNDS_FRAME_SCRATCH, sMeters);
      halfWidth = clamp(
        getRoadHalfWidth(sMeters) * RIO_PX_PER_METER,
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

import {
  computeNitroCameraZoom,
  getHorizonSkyPalette,
  HORIZON_HEIGHT_PX,
} from './artDirection';
import {
  CAR_SPECS,
  getNextStageId,
  getTrackConfig,
  isBonusTrackId,
  NEON_BY_ID,
  STAGE_ORDER,
  STAGES,
} from './stages';
export { DISTANCE_METERS_PER_KMH_FACTOR } from './constants';
import {
  BIOME_CROSSFADE_DURATION_SEC,
  BiomePortalTransitionState,
  createBiomePortalTransition,
  createLaunchSequenceState,
  LaunchSequenceState,
  PaletteTransitionState,
  renderLaunchCountdownOverlay,
  StagePalette,
  stepBiomePortalTransition,
  stepLaunchSequence,
  stepPaletteTransition,
} from './visualTransition';
import {
  computeGhostTimeDelta,
  createGhostRecorder,
  formatTimeAttackClock,
  GhostRecorderState,
  loadTrackGhost,
  recordGhostSample,
  sampleGhostAtTime,
  saveTrackGhostIfFaster,
} from './timeAttack';
import {
  AnyTrackId,
  CANVAS_H,
  CANVAS_W,
  CarId,
  GameMode,
  GamePhase,
  GameSettings,
  HudSnapshot,
  InputState,
  InterpolatedGhostPose,
  JetEvent,
  PLAYER_WIDTH,
  Particle,
  PlayerState,
  RaceTelemetry,
  ROAD_CENTER_X,
  ROAD_WIDTH,
  StageId,
  TrackGhostRecording,
} from './types';

interface EffectiveCarStatsResult {
  physics: (typeof CAR_SPECS)[CarId]['physics'];
  modifiers: {
    maxHpMult: number;
    nosChargeMult: number;
    cleanLandingNosMult: number;
    effectiveGripStat: number;
  };
  stats: {
    speed: number;
    accel: number;
    grip: number;
    armor: number;
    impact: number;
  };
}

const JUMP_AIRTIME_NOS_PER_SEC = 22;
const JUMP_CLEAN_LANDING_WINDOW_SEC = 0.08;
const JUMP_CLEAN_LANDING_MIN_AIRTIME_SEC = 0.25;
const JUMP_CLEAN_LANDING_NOS_BONUS = 12;
const JUMP_CLEAN_LANDING_POINTS = 300;

function isPlayerAirborne(player: Pick<PlayerState, 'z'>): boolean {
  return (player.z ?? 0) > 0.5;
}

function stepPlayerJumpArc(
  player: PlayerState,
  dt: number
): { airborne: boolean; justLanded: boolean; completedStuntFlip: boolean } {
  const z = player.z ?? 0;
  if (z <= 0 && (player.vz ?? 0) <= 0) {
    player.z = 0;
    player.vz = 0;
    player.airborneRollAngle = 0;
    player.stuntFlipActive = false;
    return { airborne: false, justLanded: false, completedStuntFlip: false };
  }

  const nextVz = (player.vz ?? 0) - JUMP_RAMP_GRAVITY * dt;
  const nextZ = z + nextVz * dt;

  if (nextZ <= 0) {
    const completedStuntFlip = Boolean(player.stuntFlipActive && !player.stuntFlipRewarded);
    player.z = 0;
    player.vz = 0;
    player.jumpTimer = 0;
    player.airborneRollAngle = 0;
    player.stuntFlipActive = false;
    player.stuntFlipRewarded = completedStuntFlip;
    player.airborneOverflyAwarded = false;
    return { airborne: false, justLanded: true, completedStuntFlip };
  }

  player.z = nextZ;
  player.vz = nextVz;
  if (player.stuntFlipActive) {
    const totalFlightTime = Math.max(0.65, (2 * JUMP_RAMP_LAUNCH_VZ) / JUMP_RAMP_GRAVITY);
    const omega = (Math.PI * 2) / totalFlightTime;
    player.airborneRollAngle = Math.min(Math.PI * 2, (player.airborneRollAngle ?? 0) + omega * dt);
  }
  return { airborne: true, justLanded: false, completedStuntFlip: false };
}

function isCheckpointTimerMode(mode: GameMode, isBonusTrack: boolean): boolean {
  return !isBonusTrack && (mode === 'arcade' || mode === 'takedown');
}

function computeCheckpointPositions(effectiveDistanceMeters: number): number[] {
  const safeDist = Math.max(4000, effectiveDistanceMeters);
  const segments = Math.max(4, Math.round(safeDist / CHECKPOINT_INTERVAL_METERS));
  const positions: number[] = [];
  for (let i = 1; i < segments; i++) {
    positions.push(Number((i / segments).toFixed(4)));
  }
  return positions;
}

function getInitialCheckpointTimeSec(effectiveDistanceMeters: number): number {
  const segCount = Math.max(4, Math.round(effectiveDistanceMeters / CHECKPOINT_INTERVAL_METERS));
  const legMeters = effectiveDistanceMeters / segCount;
  const bonus = legMeters > 1950 ? 4 : 0;
  return CHECKPOINT_INITIAL_TIME_SEC + bonus;
}

function stepCheckpointTimer(params: {
  enabled: boolean;
  timeSec: number;
  progress: number;
  checkpointPositions: number[];
  nextCheckpointIndex: number;
  dt: number;
}): { timeSec: number; crossedIndex: number | null; timedOut: boolean; addedSec: number } {
  if (!params.enabled) {
    return {
      timeSec: params.timeSec,
      crossedIndex: null,
      timedOut: false,
      addedSec: 0,
    };
  }

  let nextTime = Math.max(0, params.timeSec - params.dt);
  let crossedIndex: number | null = null;
  let addedSec = 0;

  if (
    params.nextCheckpointIndex < params.checkpointPositions.length &&
    params.progress >= params.checkpointPositions[params.nextCheckpointIndex]
  ) {
    crossedIndex = params.nextCheckpointIndex;
    addedSec = CHECKPOINT_TIME_BONUS_SEC;
    nextTime = Math.min(CHECKPOINT_MAX_TIME_SEC, nextTime + CHECKPOINT_TIME_BONUS_SEC);
  }

  return {
    timeSec: nextTime,
    crossedIndex,
    timedOut: nextTime <= 0 && crossedIndex === null,
    addedSec,
  };
}

export const CANVAS_FONT_FAMILY = '"Chakra Petch", sans-serif';

export function formatCanvasFont(sizePx: number, italic = true): string {
  return `${italic ? 'italic ' : ''}700 ${Math.max(1, Math.round(sizePx))}px ${CANVAS_FONT_FAMILY}`;
}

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

  if (state.pending.length > 1) {
    sortPendingWarnings(state.pending);
  }

  if (state.pending.length > 0) {
    for (let slotNum = 0; slotNum < 2; slotNum++) {
      const targetSlot: WarningSlot = slotNum === 0 ? 0 : 1;
      let rowOccupied = false;
      for (let i = 0; i < state.active.length; i++) {
        if (state.active[i].row === targetSlot) {
          rowOccupied = true;
          break;
        }
      }
      if (rowOccupied) continue;
      let pendIdx = -1;
      for (let i = 0; i < state.pending.length; i++) {
        if (state.pending[i].slot === targetSlot) {
          pendIdx = i;
          break;
        }
      }
      if (pendIdx === -1) continue;
      const next = state.pending[pendIdx];
      state.pending.splice(pendIdx, 1);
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
  }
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
  private currentCurve = 0;
  private curvePushVx = 0;
  private currentRoadSlope = 0;
  private prevRawRoadSlope = 0;
  private crestUnloadTimer = 0;
  private crestUnloadCooldown = 0;
  private activeCrestOcclusionFactor = 0;
  private cameraOffsetX = 0;
  private cameraZoomScale = 1.0;
  private playerVisualRot = 0;
  public audio: ArcadeAudioEngine;
  private onSnapshot: (snap: HudSnapshot) => void;

  private rafId: number | null = null;
  private lastTimeMs = 0;
  private lastHudEmitMs = 0;

  private selectedPlayableVehicleId: PlayableVehicleId = loadSavedPlayableVehicleId();
  private cachedEffectiveCarId: CarId | null = null;
  private cachedEffectiveVehicleId: PlayableVehicleId | null = null;
  private cachedEffectiveCarResult: EffectiveCarStatsResult | null = null;

  private phase: GamePhase = 'title';
  private settings: GameSettings = {
    mode: 'arcade',
    mirrorMode: false,
    difficultySystem: 'standard',
    standardDifficulty: 'medium',
    carId: 'apex_gt96',
    vehicleId: loadSavedPlayableVehicleId(),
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
  private rioSprintFinished = false;
  private rioSprintFinishTimeSec: number | null = null;
  private rioSprintCoastTimer = 0;
  private readonly rioSectorScratch: RioSectorSample = {
    sectorId: 1,
    sectorName: 'IPANEMA · LEBLON',
    sprintSector: 'orla_ipanema_leblon',
    lapMeters: 0,
    lapProgress: 0,
    w1: 1,
    w2: 0,
    w3: 0,
    roadWidthMeters: 10,
    miranteFactor: 0,
  };
  private readonly rioFrameScratch: RioSplineFrame = createRioSplineFrame();
  private readonly rioAheadFrameScratch: RioSplineFrame = createRioSplineFrame();
  private readonly rioSlopeFrameScratch: RioSplineFrame = createRioSplineFrame();
  private readonly rioSurfaceScratch: RioSurfaceSample = createRioSurfaceSample();
  private readonly rioHeightSurfaceScratch: RioSurfaceSample = createRioSurfaceSample();
  private readonly rioLapProgress: RioLapProgressState = createRioLapProgressState(0);
  private readonly rioGetRoadHeight = (roadOffsetPx: number, distanceMeters: number): number => {
    const lateralM = roadOffsetPx * RIO_METERS_PER_PX;
    sampleRioSurfaceAtInto(this.rioHeightSurfaceScratch, distanceMeters, lateralM);
    const surf = this.rioHeightSurfaceScratch;
    const microUndulation =
      surf.bumpAmpM > 0
        ? Math.sin(surf.s * 0.35 + Math.abs(lateralM) * 0.85) * surf.bumpAmpM * 0.45
        : 0;
    return surf.worldY + microUndulation;
  };
  private readonly rioGetRoadSlope = (distanceMeters: number): number => {
    sampleRioSplineInto(this.rioSlopeFrameScratch, distanceMeters);
    return this.rioSlopeFrameScratch.slopeGrade;
  };
  private cleanJumpsInRun = 0;
  private currentJumpAirtimeSec = 0;
  private currentJumpContaminated = false;
  private currentJumpHadStuntFlip = false;
  private pendingCleanLandingTimer = 0;
  private pendingCleanLandingContaminated = false;
  private pendingCleanLandingHadStuntFlip = false;
  private apexExitState: ApexExitState = createApexExitState();
  private playerDestroyedInDuel = false;
  private lastLossByCrash = false;
  private isRunValid = true;
  private score = 0;
  private highScore = 0;
  private stageTimeSec = 0;
  private crashesInStage = 0;
  private endReason: HudSnapshot['endReason'] = null;
  private bannerText: string | null = null;
  private bannerTimer = 0;
  private careerStats: CareerStats = loadCareerStats();
  private lightningFlashAlpha = 0;
  private lightningCooldown = 4.5;
  private checkpointPositions: number[] = [];
  private nextCheckpointIndex = 0;
  private checkpointTimeSec = CHECKPOINT_INITIAL_TIME_SEC;
  private checkpointFlashTimer = 0;
  private readonly playerCombatMaxHpMult = 1.28;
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
  private pendingStatsDistanceKm = 0;
  private pendingStatsMaxSpeedKmh = 0;
  private pendingStatsPerfectStuntFlips = 0;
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
  private readonly rushCar3d: RushCarState3D = createRushCarState3D();
  private readonly rioLateralBoundsScratch: RioRoadLateralBounds = {
    left: -5.25,
    right: 5.25,
    hasMedian: false,
    medianLeft: 0,
    medianRight: 0,
  };
  private readonly rushInput3d: RushCarInput3D = {
    throttle: 0,
    brake: 0,
    steer: 0,
    nitroActive: false,
    tcsEnabled: true,
    handbrakeOrDrift: false,
  };
  private readonly rushHandlingSpecScratch: RushCarHandlingSpec = {
    ...DEFAULT_RUSH_CAR_HANDLING_SPEC,
  };
  private lastRushWallImpactSeq = 0;
  private smoothCurbElevationM = 0;
  private prevTargetCurbElevationM = 0;
  private manholeCooldownSec = 0;
  private manholeDipY = 0;
  private lastFrameDt = 1 / 60;
  private steerSensitivity: SteerSensitivity = 'standard';
  public readonly input: InputState = directEngineInput;
  private readonly handleWindowBlurForInput = () => {
    this.resetInputs();
  };
  private readonly handleVisibilityChangeForInput = () => {
    this.resetInputs();
  };

  private warningQueue: UnifiedWarningQueueState = createWarningQueueState();
  private particles: Particle[] = [];
  private explosionShake: ExplosionShakeState = createExplosionShakeState();
  private jet: JetEvent = { active: false, x: 0, y: 0, triggeredThisStage: false };
  private tutorialEnabled = true;
  private airborneTutorialCooldown = 0;
  private airborneTutorialWasAir = false;
  private renderer3d: CelShadedRenderer3D | null = null;
  private readonly frame3dState: Renderer3DFrameState = createRenderer3DFrameState(
    STAGES[1].palette,
    getHorizonSkyPalette(1)
  );
  private cachedBiomeTrackId: AnyTrackId | null = null;
  private cachedBiomeKind: Biome3DKind = 'coast';
  private weatherOverride: WeatherOverrideMode = 'auto';
  private readonly raceAudioCtxScratch = { sector: 1, wantedLevel: 0, policeActive: false };
  private overlay2DHasContent = false;
  private freeCamActive = false;
  private freeCamSpeedMult: 1 | 3 = 1;
  private freeCamAscend = false;
  private freeCamDescend = false;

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

    this.audio = new ArcadeAudioEngine();
    this.audio.setEngineProfileForCar(this.settings.carId);
    this.onSnapshot = onSnapshot;
    this.highScore = loadHighScore();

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
    const prevMode = this.settings.mode;
    const prevBonusTrackId = this.settings.bonusTrackId;
    const merged: GameSettings = { ...this.settings, ...partial };
    const nextCarId = merged.carId;
    this.settings = merged;
    if (
      partial.vehicleId &&
      isValidPlayableVehicleId(partial.vehicleId) &&
      partial.vehicleId !== this.selectedPlayableVehicleId
    ) {
      void this.setPlayableVehicle(partial.vehicleId);
    }
    this.audio.setEngineProfileForCar(nextCarId);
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
      this.cachedEffectiveVehicleId === vehicleId
    ) {
      return this.cachedEffectiveCarResult;
    }

    const baseCar = CAR_SPECS[carId] ?? CAR_SPECS.apex_gt96;
    const result: EffectiveCarStatsResult = {
      physics: { ...baseCar.physics },
      modifiers: {
        maxHpMult: 1,
        nosChargeMult: 1,
        cleanLandingNosMult: 1,
        effectiveGripStat: baseCar.stats.grip,
      },
      stats: { ...baseCar.stats },
    };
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
    this.cachedEffectiveCarResult = result;
    return result;
  }

  private buildRushCarHandlingSpec(out: RushCarHandlingSpec): RushCarHandlingSpec {
    const vehicle = getPlayableVehicle(this.selectedPlayableVehicleId);
    const vStats = vehicle.stats;
    const vPhys = vehicle.physics;

    out.topSpeedKmh = Math.round(
      clamp(256 + (vStats.speed - 6) * 9.5 + (vPhys.topSpeedDeltaKmh ?? 0) * 0.08, 258, 296)
    );
    out.nitroBoostKmh = Math.round(
      clamp(28 + (vPhys.nosSpeedBonusKmh ?? 0) * 1.4 + (vStats.speed - 6) * 1.2, 28, 38)
    );
    out.accelPower = clamp(
      0.88 + (vStats.accel - 6) * 0.065 + (vPhys.accelMult - 1) * 0.35,
      0.9,
      1.14
    );
    out.brakePower = clamp(0.92 + (vStats.handling - 5) * 0.036, 0.92, 1.12);
    out.gripLevel = clamp(
      0.93 + (vStats.handling - 5) * 0.034 + (vPhys.gripStatDelta ?? 0) * 0.008,
      0.94,
      1.1
    );
    out.turnResponse = clamp(
      0.92 + (vStats.handling - 5) * 0.036 + (vPhys.steerAgilityMult - 1) * 0.12,
      0.92,
      1.12
    );
    out.chassisRollScale = clamp(
      1.12 - (vStats.handling - 5) * 0.044 + (vPhys.impactWeightMult - 1) * 0.12,
      0.88,
      1.15
    );
    return out;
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
      recoilVx: 0,
      recoilTimer: 0,
      hp: effectiveMaxHp,
      maxHp: effectiveMaxHp,
      trafficDamageIframeTimer: 0,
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
      this.warningQueue.active = this.warningQueue.active.filter((w) => !w.isTutorial);
      this.warningQueue.pending = this.warningQueue.pending.filter((w) => !w.isTutorial);
    }
    this.emitSnapshot(true);
  }

  public isFreeCamActive(): boolean {
    return this.freeCamActive;
  }

  public setFreeCamActive(active: boolean): boolean {
    const next = active && this.phase === 'playing';
    if (this.freeCamActive === next) return this.freeCamActive;
    this.freeCamActive = next;
    this.freeCamAscend = false;
    this.freeCamDescend = false;
    this.resetInputs();
    this.audio.playUiToggle();
    return this.freeCamActive;
  }

  public toggleFreeCam(): boolean {
    return this.setFreeCamActive(!this.freeCamActive);
  }

  public getFreeCamSpeedMult(): 1 | 3 {
    return this.freeCamSpeedMult;
  }

  public setFreeCamSpeedMult(mult: 1 | 3): 1 | 3 {
    this.freeCamSpeedMult = mult === 3 ? 3 : 1;
    this.audio.playUiToggle();
    return this.freeCamSpeedMult;
  }

  public toggleFreeCamSpeedMult(): 1 | 3 {
    return this.setFreeCamSpeedMult(this.freeCamSpeedMult === 1 ? 3 : 1);
  }

  public setFreeCamAltitudeInput(dir: 'up' | 'down', pressed: boolean): void {
    if (dir === 'up') {
      this.freeCamAscend = pressed;
    } else {
      this.freeCamDescend = pressed;
    }
  }

  public rotateFreeCamera(deltaYawRad: number, deltaPitchRad: number): void {
    if (!this.freeCamActive || this.phase !== 'playing') return;
    this.renderer3d?.rotateFreeCamera(deltaYawRad, deltaPitchRad);
  }

  public resetInputs(): void {
    this.freeCamAscend = false;
    this.freeCamDescend = false;
    resetInputs();
  }

  public clearHeldInputs(): void {
    this.resetInputs();
  }

  public startNewGame(options?: { silentAudio?: boolean }): void {
    this.freeCamActive = false;
    this.isRunValid = true;
    this.resetInputs();
    if (!options?.silentAudio) {
      this.audio.unlock();
    }
    this.score = 0;
    this.sectorCount = 1;
    this.totalDistanceMeters = 0;
    const initialStage = this.settings.selectedStage;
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
    this.freeCamActive = false;
    this.isRunValid = true;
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
    this.pendingStatsDistanceKm = 0;
    this.pendingStatsMaxSpeedKmh = 0;
    this.pendingStatsPerfectStuntFlips = 0;
    this.statsFlushTimer = 0;
    this.emitSnapshot(true);
  }

  private getEffectiveStageDistance(trackId: AnyTrackId = this.activeTrackId): number {
    if (isRioCircuitTrack(trackId)) {
      return RIO_TOTAL_RACE_METERS;
    }
    return getTrackConfig(trackId).distanceMeters;
  }

  private invalidateRun(): void {
    this.isRunValid = false;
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

  private flushCareerStats(
    force = false,
    stageCleared?: { stageId: StageId; timeSec: number },
    extra?: {
      timeAttackCleared?: { trackId: AnyTrackId; timeSec: number };
      trackScoreCleared?: { trackId: AnyTrackId; score: number };
      winsDelta?: number;
    }
  ): void {
    if (this.isRunValid !== true) {
      return;
    }
    const hasPendingEvents =
      this.pendingStatsPerfectStuntFlips > 0 ||
      stageCleared !== undefined ||
      extra?.timeAttackCleared !== undefined ||
      extra?.trackScoreCleared !== undefined ||
      (extra?.winsDelta ?? 0) > 0;
    if (!force && !hasPendingEvents && this.statsFlushTimer < 1.5) {
      return;
    }
    this.statsFlushTimer = 0;
    const updated = applyCareerStatsDelta(this.careerStats, {
      score: Math.floor(this.score),
      speedKmh: this.pendingStatsMaxSpeedKmh,
      distanceKmDelta: this.pendingStatsDistanceKm,
      perfectStuntFlipsDelta: this.pendingStatsPerfectStuntFlips,
      carId: this.settings.carId,
      winsDelta: extra?.winsDelta,
      stageCleared,
      timeAttackCleared: extra?.timeAttackCleared,
      trackScoreCleared: extra?.trackScoreCleared,
    });
    this.careerStats = saveCareerStats(updated);
    this.pendingStatsDistanceKm = 0;
    this.pendingStatsMaxSpeedKmh = 0;
    this.pendingStatsPerfectStuntFlips = 0;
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
    this.freeCamActive = false;
    this.audio.unlock();
    this.clearHeldInputs();
    this.phase = 'garage';
    this.emitSnapshot(true);
  }

  public returnToTitle(): void {
    this.freeCamActive = false;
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
      wantedLevel: 0,
    });
    const prevTrans = this.player?.transmission ?? 'MANUAL';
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
      this.warningQueue = createWarningQueueState();
      clearHudBannerQueue();
      this.lowTorqueAlertCooldown = 0;
      resetExplosionShakeState(this.explosionShake);
      for (const p of this.particles) p.active = false;
    } else {
      this.player.fuel = prevFuel;
      this.player.invulnTimer = Math.max(this.player.invulnTimer, 0.8);
    }
    this.narrowWarningSent = false;

    this.shakeDirX = 0;
    this.shakeDirY = 0;
    this.lightningFlashAlpha = 0;
    this.lightningCooldown = 4.2;
    const effDist = this.getEffectiveStageDistance();
    const checkpointScaleDist = effDist * DISTANCE_PACE_TIME_RATIO;
    this.checkpointPositions = computeCheckpointPositions(checkpointScaleDist);
    this.nextCheckpointIndex = 0;
    this.checkpointTimeSec = getInitialCheckpointTimeSec(checkpointScaleDist);
    this.checkpointFlashTimer = 0;
    if (!preserveMomentum) {
      resetExplosionShakeState(this.explosionShake);
    }

    this.distanceMeters = 0;
    if (this.settings.mode !== 'endless' || isBonus) {
      this.totalDistanceMeters = 0;
    }
    this.rioCurrentLap = 1;
    this.rioLapStartTimeSec = 0;
    this.rioBestLapTimeSec = null;
    this.rioLastLapTimeSec = null;
    this.rioSprintFinished = false;
    this.rioSprintFinishTimeSec = null;
    this.rioSprintCoastTimer = 0;
    if (isRioCircuitTrack(trackId)) {
      resetRioLapProgressState(this.rioLapProgress, 0);
      resetRushCarState3D(this.rushCar3d, 0, 0);
      this.buildRushCarHandlingSpec(this.rushHandlingSpecScratch);
      this.lastRushWallImpactSeq = 0;
      this.smoothCurbElevationM = 0;
      this.prevTargetCurbElevationM = 0;
      this.manholeCooldownSec = 0;
      this.manholeDipY = 0;
      sampleRioSplineInto(this.rioFrameScratch, 0);
      this.rushPhysics.reset(this.rioFrameScratch.posY, this.rioFrameScratch.slopeGrade);
    } else {
      this.smoothCurbElevationM = 0;
      this.prevTargetCurbElevationM = 0;
      this.manholeCooldownSec = 0;
      this.manholeDipY = 0;
      this.rushPhysics.reset(0, 0);
    }
    this.rushLastOutput = null;
    this.stageTimeSec = 0;
    this.crashesInStage = 0;
    this.lastLossByCrash = false;
    this.playerDestroyedInDuel = false;
    if (!preserveMomentum) {
      this.isRunValid = true;
    } else {
      this.isRunValid = this.isRunValid && (this.player.hp ?? 0) > 0;
    }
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
    }
    this.endReason = null;
    this.jet = { active: false, x: 0, y: 0, triggeredThisStage: false };
    this.airborneTutorialCooldown = 0;
    this.airborneTutorialWasAir = false;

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
      this.trackDistance = 0;
    }
    if (!preserveMomentum) {
      this.cleanJumpsInRun = 0;
      this.currentJumpAirtimeSec = 0;
      this.currentJumpContaminated = false;
      this.currentJumpHadStuntFlip = false;
      this.pendingCleanLandingTimer = 0;
      this.pendingCleanLandingContaminated = false;
      this.pendingCleanLandingHadStuntFlip = false;
    }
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

  private addCameraTrauma(impactStrength: number): void {
    const impulse = clamp(impactStrength, 0.16, 0.68);
    this.shakeTrauma = Math.min(1.0, this.shakeTrauma + impulse);
  }

  private triggerDirectionalShake(dirX: number, dirY: number, trauma: number): void {
    const len = Math.hypot(dirX, dirY);
    if (len > 0.01) {
      this.shakeDirX = dirX / len;
      this.shakeDirY = dirY / len;
    }
    this.addCameraTrauma(trauma);
  }

  private triggerArcadeVehicleExplosion(
    _x: number,
    _y: number,
    scale = 1,
    triggerShake = true
  ): void {
    const hitstopSec = triggerExplosionShakeAndHitstop(this.explosionShake, {
      scale,
      triggerShake,
    });
    this.hitstopTimer = Math.max(this.hitstopTimer, hitstopSec);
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

  private addFloatingText(
    _x: number,
    _y: number,
    text: string,
    _color: string,
    isTutorial = false
  ): void {
    if (isTutorial && !this.tutorialEnabled) return;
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
    this.player.recoilVx = 0;
    this.player.recoilTimer = 0;
    this.player.isBraking = false;
    this.player.isDecelerating = false;
    this.input.nosJustPressed = false;
    this.input.shiftJustPressed = false;
    this.currentJumpContaminated = true;
    this.pendingCleanLandingTimer = 0;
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
    this.addCameraTrauma(0.68);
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

  private getRoadCenterXAtY(screenY: number): number {
    return ROAD_CENTER_X + sampleCurveCenterOffsetLut(screenY);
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
      this.shakeTrauma = 0;
      return;
    }

    if (this.phase !== 'playing') {
      return;
    }

    // Freeze car physics and race timers cleanly while inspecting with Free Camera
    if (this.freeCamActive) {
      return;
    }

    this.cameraZoom = computeNitroCameraZoom(this.cameraZoom, this.player.nosActive, dt);
    this.shakeTrauma = Math.max(0, this.shakeTrauma - 1.65 * dt);
    if (this.shakeTrauma <= 0.005) {
      this.shakeDirX = 0;
      this.shakeDirY = 0;
    }
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      stepExplosionShake(this.explosionShake, dt);
      this.updateParticles(dt);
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

    if (isRioCircuitTrack(trackId)) {
      this.updateRioFreeWorld(dt, nowMs, trackId, stage);
      return;
    }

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
    if (this.checkpointFlashTimer > 0) {
      this.checkpointFlashTimer = Math.max(0, this.checkpointFlashTimer - dt);
    }
    if (this.lightningFlashAlpha > 0) {
      this.lightningFlashAlpha = Math.max(0, this.lightningFlashAlpha - dt * 2.8);
    }
    if ((this.player.jumpTimer ?? 0) > 0) {
      this.player.jumpTimer = Math.max(0, (this.player.jumpTimer ?? 0) - dt);
    }

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) {
        this.bannerText = null;
      }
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
      this.addCameraTrauma(0.28);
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

    let airtimeNosDelta = 0;
    if (jumpArc.airborne) {
      this.currentJumpAirtimeSec += dt;
      airtimeNosDelta = JUMP_AIRTIME_NOS_PER_SEC * dt;
      if (jumpArc.completedStuntFlip) {
        this.currentJumpHadStuntFlip = true;
      }
      if (this.player.crashTimer > 0) {
        this.currentJumpContaminated = true;
      }
    }
    if (jumpArc.justLanded) {
      if (
        this.currentJumpAirtimeSec >= JUMP_CLEAN_LANDING_MIN_AIRTIME_SEC &&
        !this.currentJumpContaminated &&
        this.player.crashTimer <= 0
      ) {
        this.pendingCleanLandingTimer = JUMP_CLEAN_LANDING_WINDOW_SEC;
        this.pendingCleanLandingContaminated = false;
        this.pendingCleanLandingHadStuntFlip =
          jumpArc.completedStuntFlip || this.currentJumpHadStuntFlip;
      }
      this.currentJumpAirtimeSec = 0;
      this.currentJumpContaminated = false;
      this.currentJumpHadStuntFlip = false;
    }

    let cleanLandingTriggered = false;
    let showLandingBanner = false;
    if (this.pendingCleanLandingTimer > 0) {
      if (this.player.crashTimer > 0) {
        this.pendingCleanLandingContaminated = true;
        this.pendingCleanLandingTimer = 0;
      } else {
        this.pendingCleanLandingTimer -= dt;
        if (this.pendingCleanLandingTimer <= 0) {
          this.pendingCleanLandingTimer = 0;
          if (!this.pendingCleanLandingContaminated) {
            cleanLandingTriggered = true;
            this.cleanJumpsInRun += 1;
            showLandingBanner = !this.pendingCleanLandingHadStuntFlip;
          }
        }
      }
    }

    const effCarResult = this.getEffectiveCarResult();
    const carProfile = effCarResult.physics;
    const carMods = effCarResult.modifiers;

    if (airtimeNosDelta > 0) {
      this.player.nos = clamp(
        this.player.nos + airtimeNosDelta * carMods.nosChargeMult,
        0,
        100
      );
    }
    if (cleanLandingTriggered) {
      this.player.nos = clamp(
        this.player.nos + Math.round(JUMP_CLEAN_LANDING_NOS_BONUS * carMods.cleanLandingNosMult),
        0,
        100
      );
      this.score += JUMP_CLEAN_LANDING_POINTS;
      this.highScore = Math.max(this.highScore, Math.floor(this.score));
      if (showLandingBanner) {
        this.addFloatingText(this.player.x, this.player.y - 46, 'POUSO LIMPO! +NOS', '#34d399');
      }
    }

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
        this.player.recoilVx = 0;
        this.player.recoilTimer = 0;
        this.playerVisualRot = 0;
        this.currentCurve = 0;
        this.curvePushVx = 0;
        this.cameraOffsetX = 0;
        this.player.nosActive = false;
        this.player.invulnTimer = 1.5;
        this.player.trafficDamageIframeTimer = 0;
        this.player.nitroChainCount = 0;
        this.player.repairAuraTimer = 0;
        this.player.superRepairGlowTimer = 0;
        this.player.z = 0;
        this.player.vz = 0;
        this.player.airborneRollAngle = 0;
        this.player.stuntFlipActive = false;
        this.input.nosJustPressed = false;
        this.input.shiftJustPressed = false;
      }
      const crashRelax = 1 - Math.exp(-5 * dt);
      this.currentCurve += (0 - this.currentCurve) * crashRelax;
      this.cameraOffsetX += (0 - this.cameraOffsetX) * crashRelax;
      this.updateParticles(dt);
      stepExplosionShake(this.explosionShake, dt);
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

    // 1. Nitro (NOS) State
    const nosRes = stepNosState(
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

    if (nosRes.justActivated) {
      this.audio.playNitroBoost();
      this.shakeTrauma = Math.min(1.0, this.shakeTrauma + 0.22);
      triggerHaptic(24);
      this.addFloatingText(this.player.x, this.player.y - 45, 'NITRO NOS!', '#38bdf8');
    }

    if (this.player.nosActive) {
      if (this.player.speedKmh > 180) {
        this.shakeTrauma = Math.max(this.shakeTrauma, 0.1);
      }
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

    // 2. Solo Time Trial Speed & 2-Gear Transmission
    const isRioTrack = isRioCircuitTrack(trackId);
    const rawBaseNormalMaxSpeed = GEAR_HI_MAX_KMH + (carProfile.topSpeedDeltaKmh ?? 0);
    const profileSpeedCapMult = isRioTrack ? 1 : clamp(this.activeTrackProfile.speedCap, 0.96, 1.02);
    const rioTopSpeedDeltaKmh = isRioTrack ? Math.max(0, 350 - rawBaseNormalMaxSpeed) : 0;
    const baseNormalMaxSpeed =
      Math.round(rawBaseNormalMaxSpeed * profileSpeedCapMult) + rioTopSpeedDeltaKmh;
    const profileSpeedCapDeltaKmh = baseNormalMaxSpeed - rawBaseNormalMaxSpeed;
    let rawSlopeHere: number;
    let rawSlopeAheadCrest: number;
    if (isRioTrack) {
      sampleRioSplineInto(this.rioSlopeFrameScratch, this.distanceMeters);
      rawSlopeHere = this.rioSlopeFrameScratch.slopeGrade;
      sampleRioSplineInto(this.rioSlopeFrameScratch, this.distanceMeters + 45);
      rawSlopeAheadCrest = this.rioSlopeFrameScratch.slopeGrade;
    } else {
      rawSlopeHere = getRoadSlopeAtDistance(this.distanceMeters, trackId);
      rawSlopeAheadCrest = getRoadSlopeAtDistance(this.distanceMeters + 45, trackId);
    }
    const slopeEase = 1 - Math.exp(-Math.max(0, dt) / 0.22);
    this.currentRoadSlope += (rawSlopeHere - this.currentRoadSlope) * slopeEase;
    const roadSlopeGrade = clamp(this.currentRoadSlope / SLOPE_MAX_GRADE, -1, 1);

    if (this.crestUnloadTimer > 0) {
      this.crestUnloadTimer = Math.max(0, this.crestUnloadTimer - dt);
    }
    if (this.crestUnloadCooldown > 0) {
      this.crestUnloadCooldown = Math.max(0, this.crestUnloadCooldown - dt);
    }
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
    }
    this.prevRawRoadSlope = rawSlopeHere;

    this.speedStepOptsScratch.isRaining = stage.hasRain;
    this.speedStepOptsScratch.carId = this.settings.carId;
    this.speedStepOptsScratch.overdriveSpeedBonusKmh = profileSpeedCapDeltaKmh;
    this.speedStepOptsScratch.carProfile = carProfile;
    this.speedStepOptsScratch.roadSlopeGrade = roadSlopeGrade;
    const speedRes = stepSpeedAndGear(this.player, this.input, dt, this.speedStepOptsScratch);
    this.input.shiftJustPressed = false;
    const normalMaxSpeed = baseNormalMaxSpeed;
    let nextSpeedKmh = speedRes.speedKmh;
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
    this.player.speedKmh = nextSpeedKmh;
    this.player.gear = speedRes.gear;
    this.player.rpm =
      this.launchSequence.phase === 'go_ramp'
        ? Math.max(speedRes.rpm, clamp(nextSpeedKmh / 190, 0.16, 0.92))
        : speedRes.rpm;
    this.player.isBraking = this.input.brake && this.player.speedKmh > 1;
    this.player.isDecelerating = speedRes.isDecelerating && this.player.speedKmh > 1;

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
    let hereCurvature: number;
    let aheadCurvature: number;
    if (isRioTrack) {
      sampleRioSplineInto(this.rioFrameScratch, this.distanceMeters);
      sampleRioSplineInto(this.rioAheadFrameScratch, this.distanceMeters + 22);
      sampleRioSurfaceAtInto(
        this.rioSurfaceScratch,
        this.distanceMeters,
        playerRoadOffset * RIO_METERS_PER_PX
      );
      hereCurvature = clamp(
        this.rioFrameScratch.curvature * RIO_SPLINE_CURV_TO_ARCADE,
        -1.55,
        1.55
      );
      aheadCurvature = clamp(
        this.rioAheadFrameScratch.curvature * RIO_SPLINE_CURV_TO_ARCADE,
        -1.55,
        1.55
      );
    } else {
      hereCurvature =
        getTrackCurvatureAtDistance(trackId, this.distanceMeters, this.settings.mirrorMode) *
        curveEnvNow;
      aheadCurvature =
        getTrackCurvatureAtDistance(trackId, this.distanceMeters + 18, this.settings.mirrorMode) *
        curveEnvNow;
    }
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
    const preRightEdge = getRoadRightEdge(boundsAtPlayer, PLAYER_WIDTH);
    if (isRioTrack) {
      getRoadLateralBoundsInto(this.rioLateralBoundsScratch, this.distanceMeters);
    }
    const preWallLeftEdge = isRioTrack
      ? boundsAtPlayer.center + Math.min(-12, (this.rioLateralBoundsScratch.left + 0.95) * RIO_PX_PER_METER)
      : preLeftEdge - curbAllowancePx;
    const preWallRightEdge = isRioTrack
      ? boundsAtPlayer.center + Math.max(12, (this.rioLateralBoundsScratch.right - 0.95) * RIO_PX_PER_METER)
      : preRightEdge + curbAllowancePx;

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
    const effectiveSurfaceGripStat = isRioTrack
      ? clamp(carMods.effectiveGripStat * (0.42 + 0.58 * this.rioSurfaceScratch.gripMult), 3.5, 10)
      : carMods.effectiveGripStat;

    // Simcade quadratic centrifugal force: (speedKmh / maxSpeed)^2 * currentCurvature
    const baseCurveDifficultyScale =
      this.settings.standardDifficulty === 'easy'
        ? 0.88
        : this.settings.standardDifficulty === 'hard'
          ? 1.18
          : 1.04;
    const curveDifficultyScale = isRioTrack
      ? baseCurveDifficultyScale * (this.rioFrameScratch.halfRoadW * 2 < 12.5 ? 1.24 : 1.08)
      : baseCurveDifficultyScale;
    let rawCentrifugalTarget =
      this.player.skidDir === 0 && !carProfile.zeroCurveSpeedLoss
        ? computeActiveCurveCentrifugalForce(
            this.player.speedKmh,
            roadSlope,
            curveRatio,
            this.settings.carId,
            curveDifficultyScale,
            effectiveSurfaceGripStat,
            carProfile,
            this.tcsEnabled,
            currentDriveMode,
            normalMaxSpeed,
            this.currentCurve
          )
        : 0;
    if (
      isRioTrack &&
      this.player.skidDir === 0 &&
      Math.abs(this.rioFrameScratch.bankRad) > 1e-4
    ) {
      const bankSpeedRatio = clamp(
        this.player.speedKmh / Math.max(120, normalMaxSpeed),
        0,
        1.15
      );
      rawCentrifugalTarget +=
        Math.sin(this.rioFrameScratch.bankRad) * bankSpeedRatio * bankSpeedRatio * 240;
    }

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
      effectiveSurfaceGripStat,
      this.weightDriftOptsScratch
    );
    this.player.steerMomentumVx = driftRes.steerMomentumVx;
    this.player.driftAngle = driftRes.driftAngle;
    if ((driftRes.driftNosGain ?? 0) > 0 && !this.player.nosActive) {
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
      if (apexRes.nitroGain > 0) {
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

    const effectiveLateralVel = driftRes.lateralVelocity;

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

    const recoilRes = stepPlayerRecoil(this.player, dt);
    this.player.recoilVx = recoilRes.recoilVx;
    this.player.recoilTimer = recoilRes.recoilTimer;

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
        getRoadHeight: this.rioGetRoadHeight,
        getRoadSlope: this.rioGetRoadSlope,
      });
      this.rushLastOutput = rushOut;
      this.currentRoadSlope = this.rioGetRoadSlope(this.distanceMeters);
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
        this.addCameraTrauma(clamp(rushOut.landingShake * 0.58, 0.16, 0.54));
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

    const rioSurfaceSteerScale =
      isRioTrack && rushIsGrounded
        ? clamp(0.76 + this.rioSurfaceScratch.gripMult * 0.24, 0.84, 1.0)
        : 1.0;
    const appliedLateralVel = effectiveLateralVel * rushLateralMult * rioSurfaceSteerScale;
    const appliedCentrifugalPush = rushIsGrounded
      ? centrifugalPush
      : centrifugalPush * rushLateralMult;
    const appliedCurveSlip = rushIsGrounded ? curveSlip : 0;

    const framePlayerLateralVx =
      appliedLateralVel +
      rainBrakeWobble +
      appliedCurveSlip +
      appliedCentrifugalPush +
      recoilRes.lateralStepPx / Math.max(1e-4, dt);
    playerRoadOffset +=
      (appliedLateralVel + rainBrakeWobble + appliedCurveSlip + appliedCentrifugalPush) * dt +
      recoilRes.lateralStepPx;
    this.player.x = this.getRoadCenterXAtY(this.player.y) + playerRoadOffset;

    if (skidRes.recovered) {
      this.score += 150;
      this.audio.playRecoveryChime();
      this.addFloatingText(this.player.x, this.player.y - 45, 'RECUPERADO! +150', '#4ade80');
    }

    const rawSteerInput = resolveSteerAxis(this.input);
    const steerTarget =
      this.player.skidDir !== 0
        ? this.player.skidDir * 0.92
        : clamp(
            rawSteerInput * 0.82 + (this.player.driftAngle ?? 0) * 0.45,
            -1.15,
            1.15
          );
    // Progressive steering entry & return curve (eliminates dry frame-1 digital snap)
    const isReversingSteer =
      rawSteerInput !== 0 &&
      Math.abs(this.player.steerAngle) > 0.08 &&
      Math.sign(rawSteerInput) !== Math.sign(this.player.steerAngle);
    const steerTau =
      rawSteerInput === 0
        ? 0.135
        : isReversingSteer
          ? 0.075
          : 0.095;
    const steerAlpha = 1 - Math.exp(-Math.max(0, dt) / steerTau);
    this.player.steerAngle += (steerTarget - this.player.steerAngle) * steerAlpha;
    if (rawSteerInput === 0 && Math.abs(steerTarget) < 0.01 && Math.abs(this.player.steerAngle) < 0.005) {
      this.player.steerAngle = 0;
    }

    if (this.player.skidDir !== 0 || driftRes.emitTireMarks) {
      const isHeavySkid = this.player.skidDir !== 0;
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
      const clampedSprintS = clampRioSprintS(this.distanceMeters);
      const sprintJustFinished = advanceRioLapProgress(this.rioLapProgress, clampedSprintS);
      if (sprintJustFinished && !this.rioSprintFinished) {
        this.rioSprintFinished = true;
        this.rioSprintFinishTimeSec = this.stageTimeSec;
        this.rioLastLapTimeSec = this.stageTimeSec;
        if (this.rioBestLapTimeSec === null || this.stageTimeSec < this.rioBestLapTimeSec) {
          this.rioBestLapTimeSec = this.stageTimeSec;
        }
        this.audio.playCheckpointChime();
        triggerHaptic(24);
        emitHudBannerEvent(`CHEGADA · ${RIO_SPRINT_LENGTH_KM.toFixed(1)} KM BARRA!`, 'gain');
        this.addFloatingText(
          this.player.x,
          this.player.y - 46,
          `CHEGADA ${RIO_SPRINT_LENGTH_KM.toFixed(1)} KM!`,
          '#34d399'
        );
      }
    }
    const progress = clamp(this.distanceMeters / this.getEffectiveStageDistance(), 0, 1);

    this.pendingStatsDistanceKm += stepMeters / 1000;
    this.pendingStatsMaxSpeedKmh = Math.max(
      this.pendingStatsMaxSpeedKmh,
      Math.round(this.player.speedKmh)
    );
    this.statsFlushTimer += dt;

    const scrollPxPerSec = this.player.speedKmh * WORLD_SCROLL_PX_PER_KMH;
    this.trackDistance += scrollPxPerSec * dt;
    this.syncRoadCurveFrameCache(
      trackId,
      this.distanceMeters,
      this.trackDistance,
      progress,
      this.getEffectiveStageDistance()
    );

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
    if (isRioTrack) {
      sampleRioSurfaceAtInto(
        this.rioSurfaceScratch,
        this.distanceMeters,
        playerRoadOffset * RIO_METERS_PER_PX
      );
    }
    if (isRioTrack) {
      getRoadLateralBoundsInto(this.rioLateralBoundsScratch, this.distanceMeters);
    }
    const wallLeftEdge = isRioTrack
      ? bounds.center + Math.min(-12, (this.rioLateralBoundsScratch.left + 0.95) * RIO_PX_PER_METER)
      : leftEdge - curbAllowancePx;
    const wallRightEdge = isRioTrack
      ? bounds.center + Math.max(12, (this.rioLateralBoundsScratch.right - 0.95) * RIO_PX_PER_METER)
      : rightEdge + curbAllowancePx;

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
          this.triggerDirectionalShake(
            hitLeft ? 1 : -1,
            0,
            clamp(0.16 + slideRes.sparkIntensity * 0.18, 0.16, 0.34)
          );
          triggerHaptic(10);
          for (let i = 0; i < 6; i++) {
            this.spawnParticle(
              hitLeft ? wallLeftEdge : wallRightEdge,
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
        if (this.currentJumpAirtimeSec > 0) {
          this.currentJumpContaminated = true;
        }
        if (this.pendingCleanLandingTimer > 0) {
          this.pendingCleanLandingContaminated = true;
        }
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
          this.triggerDirectionalShake(hitLeft ? 1 : -1, 0, wallRes.heavyImpact ? 0.52 : 0.24);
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
    } else {
      if (isRioTrack) {
        const surf = this.rioSurfaceScratch;
        if (rushIsGrounded && this.player.crashTimer <= 0 && surf.surfaceKind !== 'asphalt') {
          if (surf.rollingDragMult > 1.01) {
            const dragExcess = surf.rollingDragMult - 1.0;
            const nosShield = this.player.nosActive ? 0.35 : 1.0;
            const speedFracDrag = clamp(
              this.player.speedKmh / Math.max(120, normalMaxSpeed),
              0.15,
              1.15
            );
            const dragDecelKmhPerSec = dragExcess * (24 + speedFracDrag * 58) * nosShield;
            const dragMinSpeed = Math.min(
              this.player.speedKmh,
              Math.max(55, 115 - dragExcess * 45)
            );
            if (this.player.speedKmh > dragMinSpeed) {
              this.player.speedKmh = Math.max(
                dragMinSpeed,
                this.player.speedKmh - dragDecelKmhPerSec * dt
              );
            }
          }
          if (this.player.speedKmh > 45) {
            const rumbleFreq = Math.max(12, surf.bumpFreqHz);
            const rumbleAmp = surf.bumpAmpM * 420;
            const surfRumble = Math.sin(this.animTime * rumbleFreq * 2.1) * rumbleAmp * dt;
            this.player.steerMomentumVx =
              (this.player.steerMomentumVx ?? 0) *
                (1 - clamp(dt * (surf.offroad ? 2.4 : 1.5), 0, 0.28)) +
              surfRumble;
            const surfTrauma = clamp(
              (surf.bumpAmpM / 0.032) *
                clamp((this.player.speedKmh - 45) / 220, 0.2, 1) *
                0.11,
              0,
              0.12
            );
            this.shakeTrauma = Math.max(this.shakeTrauma, surfTrauma);
          }
        }
      } else if (this.player.x < leftEdge || this.player.x > rightEdge) {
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

    // 11. Step Warning Queue & Visual Effects
    const playerAirborneNow = isPlayerAirborne(this.player);
    const playerSkidIntensity =
      this.player.crashTimer <= 0 && !playerAirborneNow
        ? Math.max(
            this.player.skidDir !== 0 ? 1 : 0,
            Math.abs(this.player.driftAngle ?? 0)
          )
        : 0;

    stepWarningQueue(this.warningQueue, dt);
    if (stage.narrowRange && progress > stage.narrowRange[0] - 0.06 && progress < stage.narrowRange[0]) {
      if (!this.narrowWarningSent) {
        this.narrowWarningSent = true;
        this.addFloatingText(CANVAS_W / 2, 0, '! ESTREITAMENTO !', '#ffffff');
      }
    }

    this.updateParticles(dt);
    stepExplosionShake(this.explosionShake, dt);

    // 12. Audio Engine Update (continuous NOS turbine + clean solo BGM context)
    const lowFuel = false;
    this.raceAudioCtxScratch.sector = Math.max(this.sectorCount, this.stageId);
    this.raceAudioCtxScratch.wantedLevel = 0;
    this.raceAudioCtxScratch.policeActive = false;
    this.audio.setRaceContext(this.raceAudioCtxScratch);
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

    const rioRaceCompleted =
      !isRioTrack || this.rioLapProgress.completedLaps >= RIO_TOTAL_LAPS;
    if (this.settings.mode === 'time_attack' && progress >= 1 && rioRaceCompleted) {
      this.finishTimeAttackRun();
      return;
    } else if (progress >= 1 && rioRaceCompleted) {
      if (!this.isCurrentRunEligibleForCompletion()) {
        this.lastLossByCrash = (this.player.hp ?? 0) <= 0 || this.playerDestroyedInDuel;
        this.finishGameOver();
        return;
      }
      this.handleStageClear();
      return;
    }

    this.stepVisualRotations(dt);
    this.flushCareerStats(false);
    this.emitSnapshot(false, nowMs);
  }

  private updateRioFreeWorld(
    dt: number,
    nowMs: number,
    trackId: AnyTrackId,
    stage: ReturnType<typeof getTrackConfig>
  ): void {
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
    if (this.checkpointFlashTimer > 0) {
      this.checkpointFlashTimer = Math.max(0, this.checkpointFlashTimer - dt);
    }
    if (this.lightningFlashAlpha > 0) {
      this.lightningFlashAlpha = Math.max(0, this.lightningFlashAlpha - dt * 2.8);
    }
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) {
        this.bannerText = null;
      }
    }
    if (this.player.invulnTimer > 0) {
      this.player.invulnTimer = Math.max(0, this.player.invulnTimer - dt);
    }
    if (this.player.scrapeCooldown > 0) {
      this.player.scrapeCooldown = Math.max(0, this.player.scrapeCooldown - dt);
    }
    if ((this.player.taPenaltyCooldown ?? 0) > 0) {
      this.player.taPenaltyCooldown = Math.max(0, (this.player.taPenaltyCooldown ?? 0) - dt);
    }
    if ((this.player.shiftFlameTimer ?? 0) > 0) {
      this.player.shiftFlameTimer = Math.max(0, (this.player.shiftFlameTimer ?? 0) - dt);
    }

    const effCarResult = this.getEffectiveCarResult();
    const carProfile = effCarResult.physics;

    // 1. Nitro (NOS) State
    const nosRes = stepNosState(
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
    if (nosRes.justActivated) {
      this.audio.playNitroBoost();
      this.shakeTrauma = Math.min(1.0, this.shakeTrauma + 0.22);
      triggerHaptic(24);
      this.addFloatingText(this.player.x, this.player.y - 45, 'NITRO NOS!', '#38bdf8');
    }
    if (this.player.nosActive && this.rushCar3d.speedKmh > 180) {
      this.shakeTrauma = Math.max(this.shakeTrauma, 0.1);
    }

    // 2. Step Free-World 3D Rush Car Physics (open 10 km Sprint with [-180, +10320] escape zones)
    const spec = this.buildRushCarHandlingSpec(this.rushHandlingSpecScratch);
    const inPostFinishCoast = this.rioSprintFinished;
    const atPreStartStop = this.rushCar3d.trackS <= -145 && this.rushCar3d.forwardSpeedMs < -0.5;
    const brakePressed = inPostFinishCoast ? true : this.input.brake;
    const throttleHeld =
      !inPostFinishCoast &&
      !brakePressed &&
      (this.input.accelerate || this.input.autoGas || this.player.nosActive);
    const steerAxis = inPostFinishCoast ? resolveSteerAxis(this.input) * 0.35 : resolveSteerAxis(this.input);

    this.rushInput3d.throttle = throttleHeld ? 1 : 0;
    this.rushInput3d.brake = inPostFinishCoast
      ? clamp(0.28 + this.rioSprintCoastTimer * 0.24, 0.28, 0.72)
      : brakePressed
        ? 1
        : 0;
    this.rushInput3d.steer = steerAxis;
    this.rushInput3d.nitroActive = !inPostFinishCoast && this.player.nosActive;
    this.rushInput3d.tcsEnabled = this.tcsEnabled;
    this.rushInput3d.handbrakeOrDrift =
      !inPostFinishCoast &&
      brakePressed &&
      Math.abs(steerAxis) > 0.25 &&
      this.rushCar3d.speedKmh > 65;

    const prevGrounded = this.rushCar3d.isGrounded;
    stepRushCarPhysics3D(this.rushCar3d, this.rushInput3d, spec, dt);
    const rc = this.rushCar3d;
    // Enforce exact asymmetric lateral containment from getRoadLateralBounds(s)
    // (unlocks full dual-carriageway Av. Vieira Souto / Av. Delfim Moreira d ∈ [-16.35, +5.25]
    //  with smooth funnel before C1, keeping car cleanly inside curbs everywhere)
    sampleRioSplineInto(this.rioFrameScratch, rc.trackS);
    const bnd = this.rioLateralBoundsScratch;
    getRoadLateralBoundsInto(bnd, rc.trackS);
    rc.wallHalfW = Math.max(Math.abs(bnd.left), Math.abs(bnd.right));
    const leftLimitM = bnd.left + 0.95;
    const rightLimitM = bnd.right - 0.95;
    if (rc.lateralOffsetM < leftLimitM || rc.lateralOffsetM > rightLimitM) {
      const wallSide = (rc.lateralOffsetM > rightLimitM ? 1 : -1) as -1 | 1;
      const clampedLat = wallSide > 0 ? rightLimitM : leftLimitM;
      rc.lateralOffsetM = clampedLat;
      rc.worldX = this.rioFrameScratch.posX + this.rioFrameScratch.rightX * clampedLat;
      rc.worldZ = this.rioFrameScratch.posZ + this.rioFrameScratch.rightZ * clampedLat;
      const vOut =
        (rc.vx * this.rioFrameScratch.rightX + rc.vz * this.rioFrameScratch.rightZ) * wallSide;
      if (vOut > 0) {
        const pushBack = vOut * 1.18 * wallSide;
        rc.vx -= this.rioFrameScratch.rightX * pushBack;
        rc.vz -= this.rioFrameScratch.rightZ * pushBack;
        const speedScrub = 1 - clamp(vOut * 0.016, 0, 0.24);
        rc.vx *= speedScrub;
        rc.vz *= speedScrub;
        rc.speedMs = Math.hypot(rc.vx, rc.vz);
        rc.speedKmh = rc.speedMs * 3.6;
        rc.wallGrindSide = wallSide;
        if (vOut > 3.2 && rc._wallImpactCooldownSec <= 0) {
          rc.wallImpactSeq += 1;
          rc.wallImpactIntensity = clamp(vOut / 14, 0.22, 1.0);
          rc._wallImpactCooldownSec = 0.22;
        }
      } else {
        rc.wallGrindSide = wallSide;
      }
    }

    // Gentle tactile drag (~2.5%) & suspension micro-vibration when crossing a raised central median island
    // (14 m cross-street openings pass completely smooth on flat asphalt!)
    const onRaisedMedianIsland =
      bnd.hasMedian &&
      rc.lateralOffsetM >= bnd.medianLeft &&
      rc.lateralOffsetM <= bnd.medianRight &&
      !isInOrlaMedianOpening(rc.trackS);
    if (onRaisedMedianIsland && rc.isGrounded && rc.speedKmh > 12) {
      const medianDrag = Math.exp(-0.52 * dt);
      rc.vx *= medianDrag;
      rc.vz *= medianDrag;
      rc.speedMs = Math.hypot(rc.vx, rc.vz);
      rc.speedKmh = rc.speedMs * 3.6;
      rc.onCurb = true;
      const vibAmp = clamp((rc.speedKmh - 12) / 220, 0.04, 0.14);
      this.addCameraTrauma(vibAmp * dt * 6.5);
    }

    // S3-V3: Damped physical curb/median/bike-lane elevation + tactile curb-lip & sunken manhole jolts (zero allocs/frame)
    sampleRioSurfaceAtInto(this.rioSurfaceScratch, rc.trackS, rc.lateralOffsetM);
    const targetCurbY = this.rioSurfaceScratch.curbElevationM;
    const prevCurbY = this.smoothCurbElevationM;
    this.smoothCurbElevationM +=
      (targetCurbY - this.smoothCurbElevationM) * (1.0 - Math.exp(-20.0 * dt));
    if (
      Math.abs(targetCurbY - prevCurbY) > 0.08 &&
      Math.abs(targetCurbY - this.prevTargetCurbElevationM) > 0.08 &&
      rc.isGrounded &&
      rc.speedKmh > 12
    ) {
      this.shakeTrauma = Math.min(1.0, this.shakeTrauma + 0.16);
    }
    this.prevTargetCurbElevationM = targetCurbY;

    if (this.manholeCooldownSec > 0) {
      this.manholeCooldownSec = Math.max(0, this.manholeCooldownSec - dt);
    }
    if (
      rc.isGrounded &&
      this.manholeCooldownSec <= 0 &&
      rc.speedKmh > 18 &&
      rc.trackS >= 38 &&
      rc.trackS <= 1965
    ) {
      for (let mi = 0; mi < RIO_ORLA_MANHOLES.length; mi++) {
        const mh = RIO_ORLA_MANHOLES[mi];
        if (mh.s > rc.trackS + 1.0) break;
        if (
          Math.abs(rc.trackS - mh.s) < 0.75 &&
          Math.abs(rc.lateralOffsetM - mh.d) < 0.72
        ) {
          this.manholeCooldownSec = 0.35;
          this.shakeTrauma = Math.min(1.0, this.shakeTrauma + 0.13);
          this.manholeDipY = -0.025;
          break;
        }
      }
    }
    if (this.manholeDipY !== 0) {
      this.manholeDipY *= Math.exp(-16.0 * dt);
      if (Math.abs(this.manholeDipY) < 0.0005) {
        this.manholeDipY = 0;
      }
    }

    rc.onOffroad = rc.lateralOffsetM < bnd.left - 0.35 || rc.lateralOffsetM > bnd.right + 0.35;
    if (atPreStartStop && rc.forwardSpeedMs < 0) {
      rc.vx *= Math.exp(-8.0 * dt);
      rc.vz *= Math.exp(-8.0 * dt);
    }

    // 3. Sync HUD & audio state from 3D world telemetry
    this.player.speedKmh = rc.speedKmh;
    this.player.vx = rc.lateralSpeedMs * RIO_PX_PER_METER;
    this.player.steerAngle = steerAxis;
    this.player.driftAngle = clamp(-rc.slipAngleRad, -0.86, 0.86);
    this.player.isBraking = brakePressed && !rc.isReversing && rc.speedKmh > 2;
    this.player.isDecelerating = !throttleHeld && rc.speedKmh > 2;
    this.player.fuel = 100;
    this.player.skidDir = 0;
    this.currentRoadSlope = rc.roadSlopeGrade;
    this.currentCurve = 0;
    this.curvePushVx = 0;
    this.cameraOffsetX = clamp(-rc.slipAngleRad * 24, -22, 22);

    const prevGear = this.player.gear;
    if (this.player.transmission === 'AUTO') {
      if (rc.isReversing || rc.speedKmh <= 112) {
        this.player.gear = 'LO';
      } else if (rc.speedKmh >= 132) {
        this.player.gear = 'HI';
      }
    }
    if (this.input.shiftJustPressed) {
      this.input.shiftJustPressed = false;
      this.player.gear = this.player.gear === 'LO' ? 'HI' : 'LO';
    }
    if (this.player.gear !== prevGear) {
      this.audio.playShift(this.player.gear, this.player.rpm);
      triggerHaptic(12);
      if (this.player.gear === 'HI') {
        this.player.shiftFlameTimer = 0.35;
      } else {
        this.downshiftBrakeTimer = 0.35;
      }
    }

    let targetRpm: number;
    if (rc.isReversing) {
      targetRpm = clamp(0.18 + (rc.speedKmh / 65) * 0.68, 0.14, 0.92);
    } else if (this.player.gear === 'LO') {
      targetRpm = clamp(0.14 + (rc.speedKmh / 155) * 0.8, 0.12, 0.98);
    } else {
      targetRpm = clamp(
        0.28 +
          (Math.max(0, rc.speedKmh - 70) / Math.max(120, spec.topSpeedKmh + 20 - 70)) * 0.68,
        0.22,
        0.99
      );
    }
    if (!throttleHeld && rc.speedKmh < 2) {
      targetRpm = 0.14;
    }
    const rpmAlpha = 1 - Math.exp(-12 * dt);
    this.player.rpm += (targetRpm - this.player.rpm) * rpmAlpha;

    const rioRoadOffsetPx = rc.lateralOffsetM * RIO_PX_PER_METER;
    this.player.x = ROAD_CENTER_X + rioRoadOffsetPx;

    // 4. Open 10 km Sprint Linear Progress (s ∈ [-180, +10320] m, ZERO modular wrap)
    const sprintJustFinished = advanceRioLapProgress(this.rioLapProgress, rc.trackS);
    if (sprintJustFinished && !this.rioSprintFinished) {
      this.rioSprintFinished = true;
      this.rioSprintFinishTimeSec = this.stageTimeSec;
      this.rioSprintCoastTimer = 0;
      this.rioLastLapTimeSec = this.stageTimeSec;
      const isNewBest =
        this.rioBestLapTimeSec === null || this.stageTimeSec < this.rioBestLapTimeSec;
      if (isNewBest) {
        this.rioBestLapTimeSec = this.stageTimeSec;
      }
      this.audio.playCheckpointChime();
      triggerHaptic([24, 18, 32]);
      const sprintKmLabel = RIO_SPRINT_LENGTH_KM.toFixed(1);
      const finishLabel = `CHEGADA! ${sprintKmLabel} KM · ${formatTimeAttackClock(this.stageTimeSec)}`;
      emitHudBannerEvent(finishLabel, 'gain');
      this.addFloatingText(
        this.player.x,
        this.player.y - 46,
        `CHEGADA · BARRA ${sprintKmLabel} KM!`,
        '#34d399'
      );
    }
    if (this.rioSprintFinished) {
      this.rioSprintCoastTimer += dt;
    }

    this.distanceMeters = clamp(rc.trackS, 0, RIO_SPRINT_FINISH_S);
    this.totalDistanceMeters = this.distanceMeters;
    const stepForwardMeters = Math.max(0, rc.forwardSpeedMs) * dt;
    this.trackDistance += stepForwardMeters * RIO_PX_PER_METER;

    this.pendingStatsDistanceKm += Math.max(0, rc.speedMs * dt) / 1000;
    this.pendingStatsMaxSpeedKmh = Math.max(this.pendingStatsMaxSpeedKmh, Math.round(rc.speedKmh));
    this.statsFlushTimer += dt;

    this.score += Math.max(0, rc.forwardSpeedMs * 3.6) * 0.14 * (carProfile.scoreMult ?? 1) * dt;
    if (this.score > this.highScore) {
      this.highScore = Math.floor(this.score);
    }

    // 5. Wall impact, barrier scrape, crest landing & off-road trauma feedback
    if (rc.wallImpactSeq !== this.lastRushWallImpactSeq) {
      this.lastRushWallImpactSeq = rc.wallImpactSeq;
      const hitDirX = rc.lateralOffsetM >= 0 ? -1 : 1;
      this.audio.playCarImpact(rc.wallImpactIntensity > 0.65);
      this.audio.playSpark();
      this.triggerDirectionalShake(
        hitDirX,
        0,
        clamp(0.18 + rc.wallImpactIntensity * 0.5, 0.16, 0.68)
      );
      triggerHaptic(rc.wallImpactIntensity > 0.6 ? [28, 14, 24] : 12);
      this.player.wallGrindTimer = Math.max(this.player.wallGrindTimer ?? 0, 0.18);
      if (this.settings.mode === 'time_attack' && rc.wallImpactIntensity > 0.45) {
        this.applyTimeAttackPenalty(0.4, 'MURETA');
      }
    } else if (rc.wallGrindSide !== 0 && rc.speedKmh > 55) {
      this.player.wallGrindTimer = Math.max(this.player.wallGrindTimer ?? 0, 0.14);
      if (this.player.scrapeCooldown <= 0) {
        this.player.scrapeCooldown = 0.12;
        this.audio.playSpark();
        this.triggerDirectionalShake(-rc.wallGrindSide, 0, 0.18);
        triggerHaptic(10);
      }
    } else if ((this.player.wallGrindTimer ?? 0) > 0) {
      this.player.wallGrindTimer = Math.max(0, (this.player.wallGrindTimer ?? 0) - dt * 3.5);
    }

    if (!prevGrounded && rc.isGrounded) {
      const comp = rc.landingCompression;
      if (comp > 0.08) {
        this.addCameraTrauma(clamp(comp * 0.52, 0.16, 0.52));
      }
      this.shakeDirX = 0;
      this.shakeDirY = 1;
      if (comp > 0.32) {
        this.audio.playCarImpact(false);
        triggerHaptic(comp > 0.68 ? [22, 12, 18] : 12);
      }
      if (comp > 0.16) {
        this.player.nos = clamp(this.player.nos + Math.round(comp * 10), 0, 100);
      }
    }

    if (rc.isGrounded && rc.onOffroad && rc.speedKmh > 45) {
      const offroadTrauma = clamp(
        ((rc.speedKmh - 45) / 220) * 0.11,
        0.03,
        0.12
      );
      this.shakeTrauma = Math.max(this.shakeTrauma, offroadTrauma);
    }

    // 6. Time Attack ghost recording
    if (this.settings.mode === 'time_attack') {
      recordGhostSample(
        this.ghostRecorder,
        this.stageTimeSec,
        rioRoadOffsetPx,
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
      }
    }

    stepWarningQueue(this.warningQueue, dt);
    this.updateParticles(dt);
    stepExplosionShake(this.explosionShake, dt);

    // 7. Continuous engine, turbo/NOS and progressive tire squeal audio
    this.raceAudioCtxScratch.sector = Math.max(this.sectorCount, this.stageId);
    this.raceAudioCtxScratch.wantedLevel = 0;
    this.raceAudioCtxScratch.policeActive = false;
    this.audio.setRaceContext(this.raceAudioCtxScratch);
    this.audio.updateEngine(
      this.player.rpm,
      rc.speedKmh,
      false,
      false,
      nowMs,
      this.player.gear,
      this.player.nosActive,
      rc.tireSquealIntensity,
      throttleHeld
    );

    if (
      this.rioSprintFinished &&
      (this.rioSprintCoastTimer >= 2.1 || rc.trackS >= RIO_SPRINT_FINISH_S + 260 || rc.speedKmh <= 18)
    ) {
      if (!this.isCurrentRunEligibleForCompletion()) {
        this.lastLossByCrash = (this.player.hp ?? 0) <= 0 || this.playerDestroyedInDuel;
        this.finishGameOver();
        return;
      }
      if (this.settings.mode === 'time_attack') {
        this.finishTimeAttackRun();
      } else {
        this.handleStageClear();
      }
      return;
    }

    void stage;
    this.stepVisualRotations(dt);
    this.flushCareerStats(false);
    this.emitSnapshot(false, nowMs);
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
    const isFinalCampaign = !isBonus && this.stageId === STAGE_ORDER[STAGE_ORDER.length - 1];
    const isContinuousCampaign = !isBonus && this.settings.mode === 'arcade' && !isFinalCampaign;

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
      this.flushCareerStats(true, { stageId: this.stageId, timeSec: this.stageTimeSec }, {
        trackScoreCleared: { trackId: this.stageId, score: Math.floor(this.score) },
        winsDelta: 1,
      });

      const fromSkyTop = this.activeSkyTopOverride ?? getHorizonSkyPalette(this.activeTrackId).top;
      this.crossingPortalY = null;
      this.crossingPortalLabel = '';

      const portalHealText = Math.max(
        Math.round(SECTOR_PORTAL_HEAL_HP * 1.35),
        Math.round((this.player.maxHp ?? PLAYER_MAX_HP) * 0.28)
      );
      this.addFloatingText(
        this.player.x,
        this.player.y - 26,
        isEndless
          ? `SETOR +1000 · +${portalHealText} HP`
          : `SETOR OK! +${stageBonus} · +${portalHealText} HP`,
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
      this.flushCareerStats(true, { stageId: this.stageId, timeSec: this.stageTimeSec }, {
        trackScoreCleared: { trackId: this.stageId, score: Math.floor(this.score) },
        winsDelta: 1,
      });
    } else {
      this.flushCareerStats(true, undefined, {
        trackScoreCleared: { trackId: this.activeTrackId, score: Math.floor(this.score) },
        winsDelta: 1,
      });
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
    const finalRoadOffset = isRioCircuitTrack(trackId)
      ? this.rushCar3d.lateralOffsetM * RIO_PX_PER_METER
      : this.player.x -
        getEffectiveRoadBoundsAtWorldY(
          trackId,
          this.trackDistance,
          1,
          this.settings.mirrorMode,
          this.effectiveSectorLevel
        ).center;
    recordGhostSample(
      this.ghostRecorder,
      this.stageTimeSec,
      finalRoadOffset,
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
    this.flushCareerStats(true, undefined, {
      timeAttackCleared: { trackId, timeSec: this.stageTimeSec },
      trackScoreCleared: { trackId, score: Math.floor(this.score) },
      winsDelta: saveRes.isNewRecord ? 1 : 0,
    });

    this.bannerText = saveRes.beatPreviousGhost
      ? `FANTASMA BATIDO! ${formatTimeAttackClock(this.stageTimeSec)}`
      : saveRes.isNewRecord
        ? `NOVO RECORDE! ${formatTimeAttackClock(this.stageTimeSec)}`
        : `SPRINT 10 KM CONCLUÍDO · ${formatTimeAttackClock(this.stageTimeSec)}`;
    this.bannerTimer = 3.2;
    this.phase = 'victory';
    this.endReason = 'victory';
    this.emitSnapshot(true);
  }

  private finishTimeout(): void {
    this.invalidateRun();
    this.clearHeldInputs();
    this.audio.pauseGameplayAudio();
    this.audio.playCarImpact(false);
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
    this.phase = 'gameover';
    this.endReason = this.playerDestroyedInDuel
      ? 'player_destroyed'
      : 'wrecked';
    this.emitSnapshot(true);
  }

  private syncTelemetrySnapshot(): RaceTelemetry {
    return {
      position: 1,
      raceTimeMs: Math.max(0, Math.round(this.stageTimeSec * 1000)),
      cleanJumps: this.cleanJumpsInRun,
      score: Math.max(0, Math.floor(this.score)),
    };
  }

  private emitSnapshot(force: boolean, nowMs = performance.now()): void {
    if (!force && nowMs - this.lastHudEmitMs < 65) return;
    this.lastHudEmitMs = nowMs;
    const raceTelemetry = this.syncTelemetrySnapshot();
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
    const hudDistanceMeters =
      this.settings.mode === 'endless' && !isBonus
        ? this.totalDistanceMeters
        : this.distanceMeters;
    const isRioSnap = isRioCircuitTrack(trackId);
    if (isRioSnap) {
      const rioSectorDist =
        this.phase === 'title' || this.phase === 'garage'
          ? this.distanceMeters
          : this.rushCar3d.trackS;
      sampleRioSectorInto(this.rioSectorScratch, rioSectorDist);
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
      stageName: isRioSnap ? `RIO SPRINT ${RIO_SPRINT_LENGTH_KM.toFixed(1)} KM` : stage.name,
      currentLap: isRioSnap ? 1 : undefined,
      totalLaps: isRioSnap ? RIO_TOTAL_LAPS : undefined,
      currentLapTimeSec: isRioSnap
        ? Math.max(0, this.rioSprintFinishTimeSec ?? this.stageTimeSec)
        : undefined,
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
      playerHp: Math.max(0, Math.round(this.player.hp ?? PLAYER_MAX_HP)),
      playerMaxHp: this.player.maxHp ?? PLAYER_MAX_HP,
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
      narrowRoadActive: bounds.narrowed,
      isRaining: stage.hasRain,
      stageTimeSec: this.stageTimeSec,
      crashesInStage: this.crashesInStage,
      endReason: effectiveEndReason,
      timeAttackBestSec: this.timeAttackBestSec,
      timeAttackDeltaSec: this.timeAttackDeltaSec,
      timeAttackHasGhost: this.activeGhost !== null,
      timeAttackNewRecord: runValid ? this.timeAttackNewRecord : false,
      timeAttackBeatGhost: runValid ? this.timeAttackBeatGhost : false,
      bannerText: this.bannerText,
      raceTelemetry,
      tutorialEnabled: this.tutorialEnabled,
    };

    this.onSnapshot(snapshot);
  }

  // ==================== 3D WEBGL + TRANSPARENT OVERLAY RENDERING ====================

  private render(): void {
    const trackId = this.activeTrackId;
    const stage = getTrackConfig(trackId);
    const stageDist = this.getEffectiveStageDistance();
    const progress = clamp(this.distanceMeters / stageDist, 0, 1);
    const curveDistForRender =
      this.phase === 'title' || this.phase === 'garage'
        ? this.trackDistance * METERS_PER_WORLD_PX
        : isRioCircuitTrack(trackId)
          ? this.rushCar3d.trackS
          : this.distanceMeters;
    this.syncRoadCurveFrameCache(
      trackId,
      curveDistForRender,
      this.trackDistance,
      progress,
      stageDist
    );

    if (isS05ZonaSulTrack(trackId, this.activeTrackProfile.id)) {
      if (this.activePalette.groundBase !== S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.groundBase) {
        this.activePalette = resolveS05TropicalSunsetPalette(
          trackId,
          this.activeTrackProfile.id,
          this.activePalette
        );
      }
      this.activeNightAlpha = 0;
      this.activeSkyTopOverride = S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.skyTop;
    }
    const pal = this.activePalette;

    const horizonTopY = this.getHorizonTopY();
    const horizonBottomY = horizonTopY + HORIZON_HEIGHT_PX;
    const expShakeX = this.explosionShake.shakeOffsetX;
    const expShakeY = this.explosionShake.shakeOffsetY;

    const carSpecForCam = CAR_SPECS[this.settings.carId]?.physics ?? CAR_SPECS.apex_gt96.physics;
    const maxSpeedForCam = Math.max(
      240,
      getCarMaxSpeedKmh(this.settings.carId, carSpecForCam)
    );

    this.cameraZoomScale = stepCameraZoomScale(
      this.cameraZoomScale,
      this.lastFrameDt,
      this.player.speedKmh,
      maxSpeedForCam,
      this.phase === 'title' || this.phase === 'garage'
    );

    let slopeAheadForCrestView: number;
    if (isRioCircuitTrack(trackId)) {
      sampleRioSplineInto(this.rioSlopeFrameScratch, this.distanceMeters + 78);
      slopeAheadForCrestView = this.rioSlopeFrameScratch.slopeGrade;
    } else {
      slopeAheadForCrestView = getRoadSlopeAtDistance(this.distanceMeters + 78, trackId);
    }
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
        expShakeX,
        expShakeY
      );
    }
  }

  private render3DSceneAndTransparentHudLayer(
    trackId: AnyTrackId,
    stage: ReturnType<typeof getTrackConfig>,
    pal: StagePalette,
    progress: number,
    curveDistForRender: number,
    horizonBottomY: number,
    maxSpeedForCam: number,
    expShakeX: number,
    expShakeY: number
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

    const isRioFrame = isRioCircuitTrack(trackId);
    const isShowroom = this.phase === 'title' || this.phase === 'garage';
    const useRioFreeWorld = isRioFrame && !isShowroom;

    // Player road-relative & free-world 3D kinematics (zero allocation)
    const playerBounds = getEffectiveRoadBoundsAtWorldY(
      trackId,
      this.trackDistance,
      progress,
      this.settings.mirrorMode,
      this.effectiveSectorLevel
    );
    f.roadWidthMult = clamp((playerBounds.right - playerBounds.left) / ROAD_WIDTH, 0.82, 1.18);
    const playerRoadOffsetX = useRioFreeWorld
      ? this.rushCar3d.lateralOffsetM * RIO_PX_PER_METER
      : this.player.x - playerBounds.center;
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

    if (useRioFreeWorld) {
      const rc = this.rushCar3d;
      pOut.freeWorldActive = true;
      pOut.worldX = rc.worldX;
      pOut.worldY = rc.worldY + this.smoothCurbElevationM + this.manholeDipY;
      pOut.worldZ = rc.worldZ;
      pOut.roadHeightY = rc.roadHeightY + this.smoothCurbElevationM;
      pOut.headingYaw = rc.headingYaw;
      pOut.velX = rc.vx;
      pOut.velZ = rc.vz;
      pOut.roadUpX = rc.roadUpX;
      pOut.roadUpY = rc.roadUpY;
      pOut.roadUpZ = rc.roadUpZ;
      pOut.steerAngleRad = rc.steerAngleRad;
      pOut.tireSquealIntensity = rc.tireSquealIntensity;
      pOut.surfaceKind = rc.surfaceKind;
      pOut.isReversing = rc.isReversing;
      pOut.rushActive = true;
      pOut.rushAltitudeM = rc.altitudeM;
      pOut.rushIsGrounded = rc.isGrounded;
      pOut.rushSuspensionOffsetY = rc.suspensionOffsetY;
      pOut.rushVisualPitch = rc.visualPitch;
      pOut.rushVisualRoll = rc.visualRoll;
      pOut.rushDriftSlip = rc.slipAngleRad;
    } else {
      pOut.freeWorldActive = false;
      pOut.worldX = 0;
      pOut.worldY = 0;
      pOut.worldZ = 0;
      pOut.roadHeightY = 0;
      pOut.headingYaw = 0;
      pOut.velX = 0;
      pOut.velZ = 0;
      pOut.roadUpX = 0;
      pOut.roadUpY = 1;
      pOut.roadUpZ = 0;
      pOut.steerAngleRad = 0;
      pOut.tireSquealIntensity = 0;
      pOut.surfaceKind = 'asphalt';
      pOut.isReversing = false;
      const rushOutFrame = this.rushLastOutput;
      if (rushOutFrame && isRioFrame) {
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
    }

    const cOut = f.camera;
    const freeCamOn = this.freeCamActive && this.phase === 'playing';
    cOut.shakeTrauma = freeCamOn ? 0 : this.shakeTrauma;
    cOut.shakeDirX = freeCamOn ? 0 : this.shakeDirX;
    cOut.shakeDirY = freeCamOn ? 0 : this.shakeDirY;
    cOut.explosionShakeX = freeCamOn ? 0 : expShakeX;
    cOut.explosionShakeY = freeCamOn ? 0 : expShakeY;
    cOut.zoomScale = this.cameraZoomScale;
    cOut.currentRoadSlope = this.currentRoadSlope;
    cOut.currentCurvature = useRioFreeWorld ? 0 : sampleCurveCurvatureLut(this.player.y);
    cOut.onCurb = useRioFreeWorld
      ? (this.rushCar3d.onCurb || this.rushCar3d.onOffroad) && this.rushCar3d.isGrounded
      : isRioFrame
        ? (!pOut.rushActive || pOut.rushIsGrounded) &&
          this.rioSurfaceScratch.surfaceKind !== 'asphalt'
        : onCurb;

    cOut.freeCamActive = freeCamOn;
    if (freeCamOn) {
      cOut.freeCamMoveForward = (this.input.accelerate ? 1 : 0) - (this.input.brake ? 1 : 0);
      const freeCamSteerAxis = this.input.steerAxis ?? 0;
      cOut.freeCamMoveRight =
        Math.abs(freeCamSteerAxis) > 0.05
          ? freeCamSteerAxis
          : (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
      cOut.freeCamMoveUp = (this.freeCamAscend ? 1 : 0) - (this.freeCamDescend ? 1 : 0);
      cOut.freeCamSpeedMult = this.freeCamSpeedMult;
    } else {
      cOut.freeCamMoveForward = 0;
      cOut.freeCamMoveRight = 0;
      cOut.freeCamMoveUp = 0;
      cOut.freeCamSpeedMult = 1;
    }

    const vfxOut = f.vfx;
    if (useRioFreeWorld) {
      vfxOut.isDrifting =
        this.rushCar3d.isDrifting || this.rushCar3d.tireSquealIntensity > 0.55;
      vfxOut.skidDir = 0;
      vfxOut.wallGrindSide = this.rushCar3d.wallGrindSide;
    } else {
      vfxOut.isDrifting =
        this.player.crashTimer <= 0 &&
        (this.player.z ?? 0) <= 1 &&
        (!pOut.rushActive || pOut.rushIsGrounded) &&
        (this.player.skidDir !== 0 || Math.abs(this.player.driftAngle ?? 0) > 0.14);
      vfxOut.skidDir = this.player.skidDir;
      const rioWallLimitForVfxPx = isRioFrame
        ? Math.max(12, (this.rioSurfaceScratch.wallHalfW - 0.95) * RIO_PX_PER_METER)
        : playerHalfRoadPx;
      const touchingBarrierForVfx = isRioFrame
        ? Math.abs(playerRoadOffsetX) >= rioWallLimitForVfxPx - 3
        : onCurb && Math.abs(playerRoadOffsetX) >= playerHalfRoadPx - 6;
      vfxOut.wallGrindSide =
        (this.player.wallGrindTimer ?? 0) > 0.01 ||
        (touchingBarrierForVfx && this.player.speedKmh > 60)
          ? playerRoadOffsetX >= 0
            ? 1
            : -1
          : 0;
    }

    // Render 3D Auto Modellista cel-shaded scene on WebGL canvas
    this.renderer3d.render(f);

    // Keep the top 2D canvas strictly transparent and render ONLY essential screen-space cues
    // Skip full-screen clearRect + 2D compositor upload on frames with no active 2D cue
    const hasSkidHint =
      this.phase === 'playing' && this.player.skidDir !== 0 && this.player.crashTimer <= 0;
    const hasCountdownCue = this.phase === 'playing' && this.launchSequence.displayText !== null;
    const needsOverlayDraw = hasSkidHint || hasCountdownCue;
    if (!needsOverlayDraw && !this.overlay2DHasContent) return;

    const ctx = this.ctx;
    ctx.clearRect(0, 0, CANVAS_W, this.canvasH);
    this.overlay2DHasContent = needsOverlayDraw;
    if (!needsOverlayDraw) return;

    ctx.save();
    if (hasSkidHint) {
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

    if (hasCountdownCue) {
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

  private stepVisualRotations(dt: number): void {
    const leanSmoothRate = 1 - Math.pow(1 - 0.16, clamp(dt * 60, 0.25, 2.5));
    const speedGripFactor = clamp(this.player.speedKmh / 220, 0.25, 1.15);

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
  }
}
