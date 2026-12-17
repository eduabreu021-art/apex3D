import * as THREE from 'three';
import { HorizonSkyPalette } from './artDirection';
import {
  BuiltCarModel,
  createCarToonGradientTexture,
  createNpcSculptedHullGeometry,
  createPoliceLiveryTexture,
  createSculptedSpoilerGeometry,
  createStylizedCarModel,
} from './carModels';
import { PlayableVehicleId } from './playableCars';
import {
  getRoadSlopeAtDistance,
  getTrackCurveSignMarkers,
  sampleTrackCurveInto,
  TRACK_CURVE_CYCLE_METERS,
  TrackCurveSample,
} from './trackProfiles';
import { AnyTrackId, GamePhase, ROAD_WIDTH } from './types';
import { StagePalette } from './visualTransition';
import { createWorldTextureSuite, WorldTextureSuite } from './worldTextures';
import {
  RIO_LAP_LENGTH_METERS,
  RIO_METERS_PER_PX,
  RioAtmosphereSample,
  getRioElevationMeters,
  getRioRoadWidthMeters,
  getRioSlopeGrade,
  isRioCircuitTrack,
  sampleRioAtmosphereInto,
} from './rioCircuit';
import { RioScenery3D } from './rioScenery3d';

// ==================== LOCAL ASSET PATH HELPER & PLAYER YAW CONFIG ====================

const APP_BASE_URL = (import.meta.env.BASE_URL || './').replace(/\/?$/, '/');

function resolveBaseAssetUrl(assetPath: string): string {
  const trimmed = assetPath.trim();
  if (!trimmed) return '';
  if (/^(https?:|data:|blob:)/i.test(trimmed)) return trimmed;
  return `${APP_BASE_URL}${trimmed.replace(/^\/+/, '')}`;
}

export const PLAYER_YAW_MAX_DEG = 10;
export const PLAYER_YAW_DRIFT_EXTRA_DEG = 10;
export const PLAYER_YAW_SMOOTH_TAU = 0.14;

// Relative paths under public/ resolved via import.meta.env.BASE_URL (e.g. 'textures/asphalt.jpg', 'textures/buildings.jpg', 'textures/skybox.jpg')
export const AI_TEXTURES = {
  asphaltUrl: '',
  buildingAtlasUrl: '',
  skyboxUrl: '',
};

// ==================== PUBLIC FRAME DATA CONTRACTS (ZERO PER-FRAME ALLOCS) ====================

export type Biome3DKind = 'coast' | 'neon' | 'desert' | 'forest' | 'mountain';

export type WeatherOverrideMode = 'auto' | 'rain' | 'sunset' | 'fog_autumn';

export function isValidWeatherOverrideMode(value: unknown): value is WeatherOverrideMode {
  return (
    value === 'auto' ||
    value === 'rain' ||
    value === 'sunset' ||
    value === 'fog_autumn'
  );
}

export function cycleWeatherOverrideMode(current: WeatherOverrideMode): WeatherOverrideMode {
  if (current === 'auto') return 'rain';
  if (current === 'rain') return 'sunset';
  if (current === 'sunset') return 'fog_autumn';
  return 'auto';
}

export function getWeatherOverrideLabel(mode: WeatherOverrideMode): string {
  switch (mode) {
    case 'rain':
      return 'CHUVA';
    case 'sunset':
      return 'PÔR DO SOL';
    case 'fog_autumn':
      return 'NEBLINA';
    default:
      return 'PISTA';
  }
}

export type Vehicle3DCategory =
  | 'civilian'
  | 'sedan'
  | 'truck'
  | 'bus'
  | 'moto'
  | 'police'
  | 'rival'
  | 'nemesis'
  | 'fuel_car';

export type Hazard3DKind =
  | 'oil'
  | 'cone'
  | 'fuel_can'
  | 'repair'
  | 'super_repair'
  | 'jump_ramp'
  | 'spike_strip'
  | 'roadblock';

export interface Vehicle3DSlot {
  id?: number;
  active: boolean;
  category: Vehicle3DCategory;
  roadOffsetX: number;
  aheadMeters: number;
  widthPx: number;
  heightPx: number;
  yawRad: number;
  lateralVx: number;
  isBraking: boolean;
  signalDir: -1 | 0 | 1;
  pulseReaction: number; // 0..1 visual shove/sway intensity (PULSO / impact)
  shoveDir: -1 | 0 | 1;
  isUsingNitro: boolean;
  sirenPhase: number;
  primaryHex: string;
  accentHex: string;
  hitFlash: number;
  wrecked: boolean;
}

export interface Hazard3DSlot {
  active: boolean;
  kind: Hazard3DKind;
  roadOffsetX: number;
  aheadMeters: number;
  tossed: boolean;
  spinAngle: number;
}

export interface Player3DState {
  roadOffsetX: number;
  speedKmh: number;
  maxSpeedKmh: number;
  steerAngle: number;
  driftAngle: number;
  vx: number;
  nosActive: boolean;
  isBraking: boolean;
  isDecelerating: boolean;
  shiftFlameTimer: number;
  jumpZ: number;
  airborneRollAngle: number;
  crashTimer: number;
  invulnTimer: number;
  carColorHex: string;
  neonHex: string;
  rpm: number;
  gear: number;
  rushActive: boolean;
  rushAltitudeM: number;
  rushIsGrounded: boolean;
  rushSuspensionOffsetY: number;
  rushVisualPitch: number;
  rushVisualRoll: number;
  rushDriftSlip: number;
}

export interface Camera3DInputState {
  shakeTrauma: number;
  shakeDirX: number;
  shakeDirY: number;
  explosionShakeX: number;
  explosionShakeY: number;
  zoomScale: number;
  currentRoadSlope: number;
  currentCurvature: number;
  onCurb: boolean;
}

export interface Player3DVfxState {
  isDrifting: boolean;
  skidDir: -1 | 0 | 1;
  wallGrindSide: -1 | 0 | 1;
  nearMissSeq: number;
  nearMissSide: -1 | 0 | 1;
  nearMissExtreme: boolean;
  impactSeq: number;
  impactSide: -1 | 0 | 1;
  pulseSeq: number;
  slipstreamActive: boolean;
  slipstreamIntensity: number;
  repairParticlesActive: boolean;
}

export interface RepairBay3DSlot {
  active: boolean;
  distMeters: number;
  aheadMeters: number;
  bayHalfMeters: number;
  entryRampMeters: number;
  exitRampMeters: number;
  used: boolean;
  repairing: boolean;
  flashTimer: number;
}

export interface Renderer3DFrameState {
  dt: number;
  animTime: number;
  phase: GamePhase;
  trackId: AnyTrackId;
  biomeKind: Biome3DKind;
  mirrorMode: boolean;
  distanceMeters: number;
  trackDistance: number;
  roadWidthMult: number;
  palette: StagePalette;
  skyPalette: HorizonSkyPalette;
  skyTopOverride: string | null;
  isTunnel: boolean;
  hasRain: boolean;
  hasFog: boolean;
  weatherOverride: WeatherOverrideMode;
  nightAlpha: number;
  jammerWaveActive: boolean;
  jammerWaveProgress: number;
  jammerWaveRadiusMeters: number;
  vfx: Player3DVfxState;
  player: Player3DState;
  camera: Camera3DInputState;
  vehicles: Vehicle3DSlot[];
  vehicleCount: number;
  hazards: Hazard3DSlot[];
  hazardCount: number;
  repairBays: RepairBay3DSlot[];
  repairBayCount: number;
}

export const MAX_3D_VEHICLES = 40;
export const MAX_3D_HAZARDS = 24;
export const MAX_3D_REPAIR_BAYS = 2;

export function createRenderer3DFrameState(
  initialPalette: StagePalette,
  initialSky: HorizonSkyPalette
): Renderer3DFrameState {
  const vehicles: Vehicle3DSlot[] = new Array(MAX_3D_VEHICLES);
  for (let i = 0; i < MAX_3D_VEHICLES; i++) {
    vehicles[i] = {
      id: 0,
      active: false,
      category: 'civilian',
      roadOffsetX: 0,
      aheadMeters: 0,
      widthPx: 24,
      heightPx: 42,
      yawRad: 0,
      lateralVx: 0,
      isBraking: false,
      signalDir: 0,
      pulseReaction: 0,
      shoveDir: 0,
      isUsingNitro: false,
      sirenPhase: 0,
      primaryHex: '#f59e0b',
      accentHex: '#f8fafc',
      hitFlash: 0,
      wrecked: false,
    };
  }

  const hazards: Hazard3DSlot[] = new Array(MAX_3D_HAZARDS);
  for (let i = 0; i < MAX_3D_HAZARDS; i++) {
    hazards[i] = {
      active: false,
      kind: 'cone',
      roadOffsetX: 0,
      aheadMeters: 0,
      tossed: false,
      spinAngle: 0,
    };
  }

  const repairBays: RepairBay3DSlot[] = new Array(MAX_3D_REPAIR_BAYS);
  for (let i = 0; i < MAX_3D_REPAIR_BAYS; i++) {
    repairBays[i] = {
      active: false,
      distMeters: 0,
      aheadMeters: 0,
      bayHalfMeters: 30,
      entryRampMeters: 21.75,
      exitRampMeters: 21.75,
      used: false,
      repairing: false,
      flashTimer: 0,
    };
  }

  return {
    dt: 1 / 60,
    animTime: 0,
    phase: 'title',
    trackId: 1,
    biomeKind: 'coast',
    mirrorMode: false,
    distanceMeters: 0,
    trackDistance: 0,
    roadWidthMult: 1,
    palette: initialPalette,
    skyPalette: initialSky,
    skyTopOverride: null,
    isTunnel: false,
    hasRain: false,
    hasFog: false,
    weatherOverride: 'auto',
    nightAlpha: 0,
    jammerWaveActive: false,
    jammerWaveProgress: 0,
    jammerWaveRadiusMeters: 0,
    vfx: {
      isDrifting: false,
      skidDir: 0,
      wallGrindSide: 0,
      nearMissSeq: 0,
      nearMissSide: 1,
      nearMissExtreme: false,
      impactSeq: 0,
      impactSide: 0,
      pulseSeq: 0,
      slipstreamActive: false,
      slipstreamIntensity: 0,
      repairParticlesActive: false,
    },
    player: {
      roadOffsetX: 0,
      speedKmh: 0,
      maxSpeedKmh: 360,
      steerAngle: 0,
      driftAngle: 0,
      vx: 0,
      nosActive: false,
      isBraking: false,
      isDecelerating: false,
      shiftFlameTimer: 0,
      jumpZ: 0,
      airborneRollAngle: 0,
      crashTimer: 0,
      invulnTimer: 0,
      carColorHex: '#E11D2A',
      neonHex: '#22d3ee',
      rpm: 0.25,
      gear: 1,
      rushActive: false,
      rushAltitudeM: 0,
      rushIsGrounded: true,
      rushSuspensionOffsetY: 0,
      rushVisualPitch: 0,
      rushVisualRoll: 0,
      rushDriftSlip: 0,
    },
    camera: {
      shakeTrauma: 0,
      shakeDirX: 0,
      shakeDirY: 0,
      explosionShakeX: 0,
      explosionShakeY: 0,
      zoomScale: 1,
      currentRoadSlope: 0,
      currentCurvature: 0,
      onCurb: false,
    },
    vehicles,
    vehicleCount: 0,
    hazards,
    hazardCount: 0,
    repairBays,
    repairBayCount: 0,
  };
}

// ==================== CONSTANTS & PRE-ALLOCATED SCRATCH MATH ====================

const SPINE_BEHIND_STEPS = 28;
const SPINE_AHEAD_STEPS = 80;
const SPINE_COUNT = SPINE_BEHIND_STEPS + SPINE_AHEAD_STEPS + 1;
const PLAYER_SPINE_IDX = SPINE_BEHIND_STEPS;

const BASE_ROAD_WORLD_WIDTH = 9.75; // 3 narrow urban expressway lanes (~30% narrower than 4-lane road)
const BASE_HALF_ROAD_W = BASE_ROAD_WORLD_WIDTH * 0.5;
const LAT_PX_TO_WORLD = BASE_ROAD_WORLD_WIDTH / ROAD_WIDTH;
const CURB_WIDTH = 0.288;
const CURB_HEIGHT = 0.098;
const RAIL_OFFSET = 0.44;
const WALL_BOTTOM_Y = -0.68;
const WALL_TOP_Y = 1.18;
const WALL_CAP_WIDTH = 0.34;
const VIADUCT_DECK_BOTTOM_Y = -1.48;
const VIADUCT_APRON_OUTSET = 0.92;
const JERSEY_TOE_HEIGHT = 0.34;
const LOWER_RAIL_BOTTOM_Y = 0.28;
const LOWER_RAIL_TOP_Y = 0.48;
const UPPER_RAIL_BOTTOM_Y = 0.68;
const UPPER_RAIL_TOP_Y = 0.88;
const TERRAIN_OUTER_W = 115.0;

const CURVE_YAW_GAIN = 0.0086;
const SLOPE_ELEV_GAIN = 1.65;

const GUARDRAIL_POST_POOL = 60;
const CURVE_REFLECTOR_POOL = 64;
const CATS_EYE_POOL = 72;
const LANE_DASH_POOL = 120;
const ROAD_ARROW_POOL = 28;
const DISTANT_SKYLINE_COUNT = 44;
const TUNNEL_SEGMENT_POOL = 22;
const TUNNEL_SEGMENT_LEN = 15.0;
const CROSS_VIADUCT_POOL = 5;
const CROSS_VIADUCT_LIGHT_COUNT = 45;
const SPEED_LINE_3D_COUNT = 10;
const SLIPSTREAM_LINE_COUNT = 16;

// Dedicated pre-allocated fleet sub-pools (zero allocation per frame)
const CIVILIAN_POOL_SIZE = 18;
const TRUCK_POOL_SIZE = 8;
const MOTO_POOL_SIZE = 6;
const RIVAL_POOL_SIZE = 8;
const NPC_SMOOTH_POOL_SIZE = 48;

// Coastal Ocean Drive '86 / Shuto Expressway elevated viaduct pools (zero allocation per frame)
const URBAN_BUILDING_POOL = 32;
const ROADSIDE_TREE_POOL = 60;
const MOUNTAIN_CLIFF_POOL = 12;
const URBAN_GANTRY_POOL = 7;
const URBAN_LAMP_POOL = 22;
const VIADUCT_PILLAR_POOL = 22;
const URBAN_EXIT_POOL = 3;
const REPAIR_BAY_POOL = MAX_3D_REPAIR_BAYS;
const REPAIR_BAY_FLARE_W = 3.8;
const CURVE_SIGN_POOL = 10;

const LOWER_CITY_Y = -18;
const LOWER_TRAFFIC_LIGHT_COUNT = 64;
const RAIN_STREAK_COUNT = 84;
const WATER_SPRAY_POOL = 16;
const AUTUMN_LEAF_COUNT = 32;

const FOG_EXP2_DENSITY_NIGHT = 0.0056;
const NIGHT_FOG_HEX = 0x132036;
const NIGHT_BG_HEX = 0x0b1426;
const TUNNEL_FOG_HEX = 0x070c18;
const TUNNEL_FOG_EXP2_DENSITY = 0.0084;
const WET_REFLECTION_POOL = 44;
const OUTLINE_MAX_DIST = 110;
const OUTLINE_MAX_DIST_SQ = OUTLINE_MAX_DIST * OUTLINE_MAX_DIST;

type UrbanExpresswayTheme = 'night_neon' | 'coastal_sunset' | 'mountain_canyon';
type ActiveClimate = 'rain' | 'sunset' | 'fog_autumn';

type ExpresswaySignVariant = 'c1_inner_loop' | 'shibaura' | 'ginza';

function resolveUrbanExpresswayTheme(
  trackId: AnyTrackId,
  biomeKind: Biome3DKind,
  isNight: boolean
): UrbanExpresswayTheme {
  // Coastal / Sunset expressways (Ocean Drive '86, Riviera, Barra/Joá, Viaduto SF, Copa Tricolor)
  if (
    trackId === 1 ||
    trackId === 7 ||
    trackId === 10 ||
    trackId === 23 ||
    trackId === 'b5'
  ) {
    return 'coastal_sunset';
  }
  // Mountain / Canyon / Touge / Desert expressways (Rota 66, Touge, Stelvio, Andes, Outback, Nevada, etc.)
  if (
    trackId === 2 ||
    trackId === 3 ||
    trackId === 6 ||
    trackId === 9 ||
    trackId === 12 ||
    trackId === 14 ||
    trackId === 16 ||
    trackId === 17 ||
    trackId === 19 ||
    trackId === 20 ||
    trackId === 21 ||
    trackId === 22 ||
    trackId === 24 ||
    trackId === 'b2' ||
    trackId === 'b3' ||
    trackId === 'b4'
  ) {
    return 'mountain_canyon';
  }
  // Night / Neon metropolitan expressways (Via Expressa Neon, Wangan, Distrito Neon, Autobahn, APEX Finale, etc.)
  if (
    trackId === 4 ||
    trackId === 5 ||
    trackId === 8 ||
    trackId === 11 ||
    trackId === 13 ||
    trackId === 15 ||
    trackId === 18 ||
    trackId === 25 ||
    trackId === 'b1'
  ) {
    return 'night_neon';
  }
  if (biomeKind === 'desert' || biomeKind === 'mountain' || biomeKind === 'forest') {
    return 'mountain_canyon';
  }
  if (biomeKind === 'coast' && !isNight) {
    return 'coastal_sunset';
  }
  return 'night_neon';
}

// Stage 3: Pre-allocated anime/arcade VFX particle pools (zero allocation per frame)
const DRIFT_SMOKE_POOL = 28;
const SPARK_POOL = 36;
const REPAIR_SPARK_POOL = 20;

const SCRATCH_CURVE: TrackCurveSample = {
  curvature: 0,
  severity: 0,
  direction: 0,
  apexFactor: 0,
  kind: 'straight',
};

const SCRATCH_SPINE_POINT = {
  x: 0,
  y: 0,
  z: 0,
  halfW: BASE_HALF_ROAD_W,
  heading: 0,
  pitch: 0,
  curvature: 0,
  rightX: 1,
  rightZ: 0,
  apex: 0,
};

const SCRATCH_V3_A = new THREE.Vector3();
const SCRATCH_V3_B = new THREE.Vector3();
const SCRATCH_QUAT = new THREE.Quaternion();
const SCRATCH_EULER = new THREE.Euler(0, 0, 0, 'YXZ');
const SCRATCH_MAT4 = new THREE.Matrix4();
const SCRATCH_COLOR_A = new THREE.Color();
const SCRATCH_COLOR_B = new THREE.Color();
const SCRATCH_COLOR_C = new THREE.Color();
const SCRATCH_COLOR_D = new THREE.Color();

// ==================== PROCEDURAL CEL-SHADED TEXTURES & GRADIENT MAP ====================

function createToonGradientTexture(): THREE.DataTexture {
  return createCarToonGradientTexture();
}

function createInkOutlineMaterial(fog: boolean, offset = 0.015): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({
    color: 0x09090d,
    side: THREE.BackSide,
    fog,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  mat.customProgramCacheKey = () =>
    `auto-modellista-ink-outline-v2-${fog ? 'fog' : 'nofog'}-${offset.toFixed(4)}`;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
#if !defined ( USE_ENVMAP ) && !defined ( USE_SKINNING )
  vec3 objectNormal = vec3( normal );
#endif
float outlineModelScale = max(0.0001, length(vec3(modelMatrix[0][0], modelMatrix[0][1], modelMatrix[0][2])));
transformed += normalize(objectNormal) * (${offset.toFixed(4)} / outlineModelScale);`
    );
  };
  return mat;
}

function nextInitTexRand(seedState: { s: number }): number {
  seedState.s = (seedState.s * 1664525 + 1013904223) >>> 0;
  return seedState.s / 4294967296;
}

function createRoadAsphaltTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const rng = { s: 48271 };

  // Clean dark nocturnal charcoal-graphite asphalt (100% vertically seamless, zero cross-seams)
  ctx.fillStyle = '#151a22';
  ctx.fillRect(0, 0, w, h);

  // Subtle shoulder tone framing the outer asphalt edges
  ctx.fillStyle = '#11161e';
  ctx.fillRect(0, 0, 22, h);
  ctx.fillRect(w - 22, 0, 22, h);

  // Fine dark & cool-graphite aggregate micro-grain wrapped modulo h (zero vertical seam)
  for (let i = 0; i < 10400; i++) {
    const gx = Math.floor(nextInitTexRand(rng) * (w - 24)) + 12;
    const gy = Math.floor(nextInitTexRand(rng) * h);
    const sz = nextInitTexRand(rng) > 0.8 ? 2 : 1;
    const tone = nextInitTexRand(rng);
    if (tone < 0.54) {
      ctx.fillStyle = 'rgba(7, 9, 14, 0.44)';
    } else if (tone < 0.88) {
      ctx.fillStyle = 'rgba(32, 39, 52, 0.34)';
    } else {
      ctx.fillStyle = 'rgba(56, 66, 84, 0.18)';
    }
    ctx.fillRect(gx, gy, sz, Math.min(sz, h - gy));
    if (gy + sz > h) {
      ctx.fillRect(gx, 0, sz, gy + sz - h);
    }
  }

  // Continuous rubber-polished tire tracks wrapped modulo h for 100% seamless vertical tiling
  const laneCenters = [w / 6, w * 0.5, (w * 5) / 6];
  for (let i = 0; i < laneCenters.length; i++) {
    const cx = laneCenters[i];
    ctx.fillStyle = 'rgba(10, 13, 20, 0.24)';
    ctx.fillRect(cx - 42, 0, 30, h);
    ctx.fillRect(cx + 12, 0, 30, h);
    ctx.fillStyle = 'rgba(7, 9, 15, 0.34)';
    ctx.fillRect(cx - 33, 0, 14, h);
    ctx.fillRect(cx + 19, 0, 14, h);
    ctx.fillStyle = 'rgba(5, 7, 12, 0.28)';
    for (let s = 0; s < 18; s++) {
      const sy = Math.floor(nextInitTexRand(rng) * h);
      const sh = 36 + Math.floor(nextInitTexRand(rng) * 56);
      const sx = s % 2 === 0 ? cx - 28 : cx + 21;
      const firstH = Math.min(sh, h - sy);
      ctx.fillRect(sx, sy, 3, firstH);
      if (firstH < sh) {
        ctx.fillRect(sx, 0, 3, sh - firstH);
      }
    }
  }

  // Crisp continuous outer lane boundary lines + subtle dark edge pin-stripes
  ctx.fillStyle = '#0b0e15';
  ctx.fillRect(0, 0, 6, h);
  ctx.fillRect(w - 6, 0, 6, h);

  ctx.fillStyle = '#a2b0c4';
  ctx.fillRect(7, 0, 6, h);
  ctx.fillRect(w - 13, 0, 6, h);
  ctx.fillStyle = '#0c1018';
  ctx.fillRect(13, 0, 2, h);
  ctx.fillRect(w - 15, 0, 2, h);

  // Subtle painted inner dashed lane dividers (period 128 divides 512 cleanly -> 0 vertical seam)
  const div1 = Math.round(w / 3);
  const div2 = Math.round((w * 2) / 3);
  ctx.fillStyle = 'rgba(176, 188, 206, 0.48)';
  for (let y = 32; y < h; y += 128) {
    ctx.fillRect(div1 - 2, y, 4, 48);
    ctx.fillRect(div2 - 2, y, 4, 48);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(4, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createRoadArrowDecalTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Crisp non-blooming painted highway directional arrow & speed stencil (y = +0.022 overlay)
  ctx.fillStyle = 'rgba(203, 213, 225, 0.88)';
  ctx.beginPath();
  ctx.moveTo(w * 0.5, 18);
  ctx.lineTo(w * 0.82, 82);
  ctx.lineTo(w * 0.62, 82);
  ctx.lineTo(w * 0.62, 166);
  ctx.lineTo(w * 0.38, 166);
  ctx.lineTo(w * 0.38, 82);
  ctx.lineTo(w * 0.18, 82);
  ctx.closePath();
  ctx.fill();

  ctx.font = '900 48px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
  ctx.fillText('80', w * 0.5, 216);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createRoadRoughnessTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 1024;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const rng = { s: 91733 };

  // Wet night asphalt roughness map calibrated to multiply with material roughness (0.28)
  ctx.fillStyle = 'rgb(218, 218, 218)';
  ctx.fillRect(0, 0, w, h);

  // Micro-granulation roughness variation
  for (let i = 0; i < 6800; i++) {
    const gx = Math.floor(nextInitTexRand(rng) * w);
    const gy = Math.floor(nextInitTexRand(rng) * h);
    const sz = nextInitTexRand(rng) > 0.65 ? 3 : 2;
    const v = 186 + Math.floor(nextInitTexRand(rng) * 58);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(gx, gy, sz, sz);
  }

  // Slick wet tire tracks & rainwater sheen pools across all 3 lanes
  const laneCenters = [w / 6, w * 0.5, (w * 5) / 6];
  for (let i = 0; i < laneCenters.length; i++) {
    const cx = laneCenters[i];
    ctx.fillStyle = 'rgb(138, 138, 138)';
    ctx.fillRect(cx - 36, 0, 24, h);
    ctx.fillRect(cx + 12, 0, 24, h);

    ctx.fillStyle = 'rgb(96, 96, 96)';
    ctx.fillRect(cx - 30, 0, 14, h);
    ctx.fillRect(cx + 16, 0, 14, h);

    for (let p = 0; p < 38; p++) {
      const py = Math.floor(nextInitTexRand(rng) * h);
      const ph = 28 + Math.floor(nextInitTexRand(rng) * 64);
      const px = cx + (nextInitTexRand(rng) - 0.5) * 64;
      const pw = 10 + Math.floor(nextInitTexRand(rng) * 18);
      ctx.fillStyle = 'rgb(82, 82, 82)';
      const firstH = Math.min(ph, h - py);
      ctx.fillRect(px, py, pw, firstH);
      if (firstH < ph) {
        ctx.fillRect(px, 0, pw, ph - firstH);
      }
    }
  }

  // Painted dividers slightly glossy when wet (seamless period 128)
  const div1 = Math.round(w / 3);
  const div2 = Math.round((w * 2) / 3);
  ctx.fillStyle = 'rgb(132, 132, 132)';
  for (let y = 32; y < h; y += 128) {
    ctx.fillRect(div1 - 3, y, 7, 54);
    ctx.fillRect(div2 - 3, y, 7, 54);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createDarkShowroomPMREM(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  // Dark nocturnal automotive studio IBL baked ONCE offline via PMREMGenerator (zero per-frame cost):
  // Near-black #060911 enclosure with ONLY 2 narrow soft overhead ceiling strips (#9bb8d8).
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x060911);

  const boxGeo = new THREE.BoxGeometry(24, 14, 24);
  const boxMat = new THREE.MeshBasicMaterial({ color: 0x060911, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(boxGeo, boxMat));

  const stripGeo = new THREE.PlaneGeometry(1.1, 10.5);
  stripGeo.rotateX(Math.PI * 0.5);
  // Overhead ceiling light strips dimmed by 40% (0x9bb8d8 -> 0x5d6e82) to prevent white glare burning vulcan's blue hood
  const stripMat = new THREE.MeshBasicMaterial({ color: 0x5d6e82 });
  for (const sx of [-2.4, 2.4]) {
    const strip = new THREE.Mesh(stripGeo, stripMat);
    strip.position.set(sx, 6.2, 0);
    envScene.add(strip);
  }

  const envTarget = pmremGenerator.fromScene(envScene, 0.04);
  boxGeo.dispose();
  boxMat.dispose();
  stripGeo.dispose();
  stripMat.dispose();
  pmremGenerator.dispose();
  return envTarget;
}

function createCurbZebraTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const rng = { s: 31415 };

  // Clean nocturnal racing curb: deep motorsport red (#9e2a2b) & muted off-white (#b6c0ce)
  ctx.fillStyle = '#9e2a2b';
  ctx.fillRect(0, 0, w, h / 2);
  ctx.fillStyle = '#b6c0ce';
  ctx.fillRect(0, h / 2, w, h / 2);

  // Subtle dark slate inner trim
  ctx.fillStyle = '#192130';
  ctx.fillRect(0, 0, 26, h);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.fillRect(30, 0, 30, h);
  ctx.fillStyle = 'rgba(9, 11, 18, 0.24)';
  ctx.fillRect(w - 42, 0, 34, h);

  // Light rubber scuff marks across curb blocks
  for (let i = 0; i < 48; i++) {
    const sx = 28 + nextInitTexRand(rng) * (w - 60);
    const sy = nextInitTexRand(rng) * h;
    const sw = 10 + nextInitTexRand(rng) * 30;
    const sh = 2 + nextInitTexRand(rng) * 3;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(12, 15, 22, 0.22)' : 'rgba(18, 22, 30, 0.14)';
    ctx.fillRect(sx, sy, sw, sh);
  }

  ctx.fillStyle = '#0c0f16';
  ctx.fillRect(0, 0, 6, h);
  ctx.fillRect(w - 6, 0, 6, h);
  ctx.fillRect(0, h / 2 - 2, w, 4);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(4, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createConcreteBarrierTexture(anisotropy: number): THREE.CanvasTexture {
  // u (canvas X): vertical wall height 0=bottom..w=top; v (canvas Y): distance along track Z
  const w = 256;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const rng = { s: 60211 };

  // Sober dark nocturnal concrete retaining barrier
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.0, '#1e2531');
  grad.addColorStop(0.32, '#2b3444');
  grad.addColorStop(0.75, '#343f51');
  grad.addColorStop(1.0, '#3e4a5e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle fine concrete grain
  for (let i = 0; i < 1800; i++) {
    const px = Math.floor(nextInitTexRand(rng) * w);
    const py = Math.floor(nextInitTexRand(rng) * h);
    const sz = nextInitTexRand(rng) > 0.76 ? 2 : 1;
    ctx.fillStyle =
      nextInitTexRand(rng) > 0.5 ? 'rgba(10, 14, 22, 0.24)' : 'rgba(128, 142, 166, 0.12)';
    ctx.fillRect(px, py, sz, sz);
  }

  // Discreet low-contrast precast panel seams
  ctx.fillStyle = 'rgba(10, 14, 22, 0.45)';
  ctx.fillRect(0, 0, w, 3);
  ctx.fillRect(0, h / 2 - 1, w, 3);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.10)';
  ctx.fillRect(0, 3, w, 1);
  ctx.fillRect(0, h / 2 + 2, w, 1);

  ctx.fillStyle = '#0d111a';
  ctx.fillRect(0, 0, 6, h);
  ctx.fillRect(w - 5, 0, 5, h);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(4, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createGuardrailReflectiveTexture(anisotropy: number): THREE.CanvasTexture {
  // u (canvas X): rail height 0=bottom..w=top; v (canvas Y): distance along track Z
  const w = 256;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const rng = { s: 88241 };

  // Sober galvanized nocturnal steel W-beam guardrail (discreet, zero harsh hazard stripes)
  const beamGrad = ctx.createLinearGradient(0, 0, w, 0);
  beamGrad.addColorStop(0.0, '#273140');
  beamGrad.addColorStop(0.24, '#475569');
  beamGrad.addColorStop(0.48, '#334155');
  beamGrad.addColorStop(0.54, '#242e3d');
  beamGrad.addColorStop(0.78, '#536278');
  beamGrad.addColorStop(1.0, '#2e394a');
  ctx.fillStyle = beamGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle recessed metallic valley + intermittent warm-amber/off-white reflector tabs
  ctx.fillStyle = 'rgba(12, 16, 24, 0.42)';
  ctx.fillRect(114, 0, 28, h);
  ctx.fillStyle = 'rgba(218, 184, 108, 0.65)';
  for (let y = 18; y < h; y += 64) {
    ctx.fillRect(119, y, 18, 14);
  }

  // Light metallic wear marks
  for (let s = 0; s < 18; s++) {
    const sx = 30 + nextInitTexRand(rng) * 196;
    const sy = nextInitTexRand(rng) * h;
    const sh = 16 + nextInitTexRand(rng) * 44;
    ctx.fillStyle = s % 2 === 0 ? 'rgba(15, 20, 32, 0.22)' : 'rgba(180, 194, 214, 0.14)';
    ctx.fillRect(sx, sy, 2, Math.min(sh, h - sy));
  }

  // Clean thin ink borders
  ctx.fillStyle = '#0c1018';
  ctx.fillRect(0, 0, 10, h);
  ctx.fillRect(w - 10, 0, 10, h);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(4, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createWetReflectionStreakTexture(): THREE.CanvasTexture {
  const w = 64;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const vertGrad = ctx.createLinearGradient(0, 0, 0, h);
  vertGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  vertGrad.addColorStop(0.22, 'rgba(255, 255, 255, 0.55)');
  vertGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.95)');
  vertGrad.addColorStop(0.78, 'rgba(255, 255, 255, 0.55)');
  vertGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = vertGrad;
  ctx.fillRect(0, 0, w, h);

  ctx.globalCompositeOperation = 'destination-in';
  const horizGrad = ctx.createLinearGradient(0, 0, w, 0);
  horizGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  horizGrad.addColorStop(0.35, 'rgba(255, 255, 255, 0.72)');
  horizGrad.addColorStop(0.5, 'rgba(255, 255, 255, 1.0)');
  horizGrad.addColorStop(0.65, 'rgba(255, 255, 255, 0.72)');
  horizGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = horizGrad;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createTerrainBandTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, 0, w, h / 2);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
  ctx.fillRect(0, h / 2 - 3, w, 6);
  ctx.fillRect(0, h - 3, w, 3);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.12,
    size * 0.5,
    size * 0.5,
    size * 0.49
  );
  grad.addColorStop(0.0, 'rgba(1, 2, 5, 0.99)');
  grad.addColorStop(0.36, 'rgba(1, 2, 6, 0.96)');
  grad.addColorStop(0.62, 'rgba(2, 4, 9, 0.80)');
  grad.addColorStop(0.84, 'rgba(3, 5, 11, 0.30)');
  grad.addColorStop(1.0, 'rgba(4, 7, 14, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createBuildingFacadeAtlasTexture(
  anisotropy: number,
  variant: 0 | 1 = 0
): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const rng = { s: variant === 0 ? 73159 : 41927 };

  // Sober dark nocturnal architectural tower base (zero neon cyan/magenta wash)
  ctx.fillStyle = variant === 0 ? '#0a101d' : '#0e1526';
  ctx.fillRect(0, 0, w, h);

  const cols = variant === 0 ? 8 : 6;
  const rows = variant === 0 ? 12 : 10;
  const cellW = w / cols;
  const cellH = h / rows;

  for (let r = 0; r < rows; r++) {
    const y = r * cellH;
    // Horizontal concrete / steel spandrel beam
    ctx.fillStyle = variant === 0 ? '#121b2e' : '#162136';
    ctx.fillRect(0, y, w, variant === 0 ? 7 : 10);

    // Subtle mechanical floor line (warm amber or muted slate-white)
    if (r % 6 === 0) {
      ctx.fillStyle =
        variant === 0
          ? 'rgba(236, 184, 96, 0.18)'
          : 'rgba(186, 204, 228, 0.15)';
      ctx.fillRect(0, y + 3, w, 2);
    }

    for (let col = 0; col < cols; col++) {
      const x = col * cellW;
      const gx = x + (variant === 0 ? 4 : 6);
      const gy = y + (variant === 0 ? 9 : 13);
      const gw = cellW - (variant === 0 ? 8 : 12);
      const gh = cellH - (variant === 0 ? 13 : 17);

      // Deep dark tinted glass bay
      ctx.fillStyle = '#080e1a';
      ctx.fillRect(gx, gy, gw, gh);

      const litRoll = nextInitTexRand(rng);
      const threshold = variant === 0 ? 0.62 : 0.58;
      if (litRoll > threshold) {
        const hueRoll = nextInitTexRand(rng);
        if (hueRoll < 0.58) {
          // Warm amber / tungsten residential & office glow (cohesive nocturnal warmth)
          ctx.fillStyle =
            hueRoll < 0.30 ? 'rgba(244, 188, 92, 0.80)' : 'rgba(228, 156, 66, 0.66)';
        } else if (hueRoll < 0.94) {
          // Soft cool-white architectural interior lighting
          ctx.fillStyle =
            hueRoll < 0.78 ? 'rgba(212, 224, 240, 0.60)' : 'rgba(178, 198, 224, 0.48)';
        } else if (hueRoll < 0.97) {
          // Rare discreet cool-cyan office accent
          ctx.fillStyle = 'rgba(92, 194, 224, 0.52)';
        } else {
          // Rare discreet muted red accent
          ctx.fillStyle = 'rgba(214, 72, 86, 0.50)';
        }
        ctx.fillRect(gx + 2, gy + 2, gw - 4, gh - 4);
        // Subtle window blind / mullion detail
        ctx.fillStyle = 'rgba(8, 12, 22, 0.42)';
        ctx.fillRect(gx + 2, gy + gh * 0.46, gw - 4, 2);
        if (variant === 1) {
          ctx.fillRect(gx + gw * 0.5 - 1, gy + 2, 2, gh - 4);
        }
      } else {
        // Subtle dark-navy sky reflection on unlit glass
        ctx.fillStyle = 'rgba(72, 98, 140, 0.07)';
        ctx.fillRect(gx + 3, gy + 2, 6, gh - 4);
      }

      // Dark structural vertical mullion
      ctx.fillStyle = '#060a14';
      ctx.fillRect(x, y, 3, cellH);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(4, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createHeadlightBeamTexture(): THREE.CanvasTexture {
  // Dual soft overlapping warm-white (#fff3d1) headlight cones projected strictly forward along -Z
  // Canvas bottom (y = h, v = 0) = front bumper emitter origin; canvas top (y = 0, v = 1) = far road (-Z)
  const w = 256;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const drawCone = (originX: number, spreadLeft: number, spreadRight: number): void => {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(originX - 8, h);
    ctx.lineTo(originX + 8, h);
    ctx.lineTo(spreadRight, 0);
    ctx.lineTo(spreadLeft, 0);
    ctx.closePath();
    ctx.clip();

    // Smooth radial falloff from headlight emitter forward across the asphalt (#fff3d1 -> transparent)
    const beamGrad = ctx.createRadialGradient(originX, h + 6, 6, originX, h * 0.56, h * 0.96);
    beamGrad.addColorStop(0.0, 'rgba(255, 243, 209, 0.76)');
    beamGrad.addColorStop(0.24, 'rgba(255, 243, 209, 0.44)');
    beamGrad.addColorStop(0.56, 'rgba(255, 239, 196, 0.19)');
    beamGrad.addColorStop(0.84, 'rgba(255, 235, 186, 0.05)');
    beamGrad.addColorStop(1.0, 'rgba(255, 235, 186, 0.0)');
    ctx.fillStyle = beamGrad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  };

  ctx.globalCompositeOperation = 'lighter';
  // Emitter origins aligned to ±0.61m headlights on a 7.2m beam plane (0.415 / 0.585)
  drawCone(w * 0.415, w * 0.05, w * 0.78);
  drawCone(w * 0.585, w * 0.22, w * 0.95);

  // Soft warm foreground hotspot pools right ahead of each headlamp lens
  const hotOffsets = [w * 0.415, w * 0.585];
  for (let i = 0; i < hotOffsets.length; i++) {
    const hx = hotOffsets[i];
    const pool = ctx.createRadialGradient(hx, h - 12, 2, hx, h - 20, 38);
    pool.addColorStop(0.0, 'rgba(255, 246, 218, 0.40)');
    pool.addColorStop(0.55, 'rgba(255, 243, 209, 0.13)');
    pool.addColorStop(1.0, 'rgba(255, 243, 209, 0.0)');
    ctx.fillStyle = pool;
    ctx.fillRect(0, 0, w, h);
  }

  // Smooth horizontal & longitudinal feathering so plane edges are 100% invisible
  ctx.globalCompositeOperation = 'destination-in';
  const horizMask = ctx.createLinearGradient(0, 0, w, 0);
  horizMask.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  horizMask.addColorStop(0.14, 'rgba(255, 255, 255, 0.85)');
  horizMask.addColorStop(0.5, 'rgba(255, 255, 255, 1.0)');
  horizMask.addColorStop(0.86, 'rgba(255, 255, 255, 0.85)');
  horizMask.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = horizMask;
  ctx.fillRect(0, 0, w, h);

  const vertMask = ctx.createLinearGradient(0, 0, 0, h);
  vertMask.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  vertMask.addColorStop(0.18, 'rgba(255, 255, 255, 0.78)');
  vertMask.addColorStop(0.92, 'rgba(255, 255, 255, 1.0)');
  vertMask.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = vertMask;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = true;
  tex.needsUpdate = true;
  return tex;
}

function createLampHaloTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.04,
    size * 0.5,
    size * 0.5,
    size * 0.48
  );
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.92)');
  grad.addColorStop(0.32, 'rgba(255, 255, 255, 0.34)');
  grad.addColorStop(0.7, 'rgba(255, 255, 255, 0.08)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createNeonUnderglowTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.1,
    size * 0.5,
    size * 0.5,
    size * 0.5
  );
  grad.addColorStop(0, 'rgba(255, 32, 68, 0.92)');
  grad.addColorStop(0.55, 'rgba(239, 68, 68, 0.48)');
  grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createOceanSurfaceTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const rng = { s: 55109 };

  // Deep nocturnal Ocean Drive '86 water base (midnight navy -> dark coastal slate-blue, seamlessly tileable)
  ctx.fillStyle = '#061122';
  ctx.fillRect(0, 0, w, h);

  // Broad periodic nocturnal swell bands (100% seamless across both X and Y edges)
  for (let i = 0; i < 48; i++) {
    const y = Math.floor(nextInitTexRand(rng) * h);
    const bandH = 6 + Math.floor(nextInitTexRand(rng) * 14);
    ctx.fillStyle =
      i % 2 === 0 ? 'rgba(13, 30, 58, 0.42)' : 'rgba(4, 11, 24, 0.38)';
    const firstH = Math.min(bandH, h - y);
    ctx.fillRect(0, y, w, firstH);
    if (firstH < bandH) {
      ctx.fillRect(0, 0, w, bandH - firstH);
    }
  }

  // Subtle moonlight & coastal city horizon reflection glints on dark waves (wrapped modulo w & h)
  for (let i = 0; i < 420; i++) {
    const rx = Math.floor(nextInitTexRand(rng) * w);
    const ry = Math.floor(nextInitTexRand(rng) * h);
    const rw = 14 + Math.floor(nextInitTexRand(rng) * 44);
    const rh = nextInitTexRand(rng) > 0.72 ? 2 : 1;
    const roll = nextInitTexRand(rng);
    if (roll < 0.74) {
      ctx.fillStyle = 'rgba(92, 146, 210, 0.14)';
    } else if (roll < 0.90) {
      ctx.fillStyle = 'rgba(148, 190, 234, 0.18)';
    } else {
      // Subtle warm coastal amber shimmer
      ctx.fillStyle = 'rgba(222, 174, 102, 0.10)';
    }
    const firstW = Math.min(rw, w - rx);
    ctx.fillRect(rx, ry, firstW, rh);
    if (firstW < rw) {
      ctx.fillRect(0, ry, rw - firstW, rh);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 12);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(4, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createCurveSignTexture(
  isSharp: boolean,
  pointsRight: boolean,
  activeChevronIdx = -1
): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Bold high-contrast anime highway chevron sign with sequential LED pulse support
  ctx.fillStyle = '#090b10';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = isSharp ? '#991b1b' : '#b45309';
  ctx.fillRect(8, 8, w - 16, h - 16);
  ctx.fillStyle = isSharp ? '#dc2626' : '#eab308';
  ctx.fillRect(11, 11, w - 22, h - 22);

  // Draw 3 crisp chevrons >>> or <<< with active sequential highlight
  const dir = pointsRight ? 1 : -1;
  const centers = [64, 128, 192];
  // Sequential sweep follows turn direction: left-to-right for right curves, right-to-left for left curves
  const litIdx =
    activeChevronIdx < 0
      ? -1
      : pointsRight
      ? activeChevronIdx % 3
      : 2 - (activeChevronIdx % 3);

  for (let i = 0; i < centers.length; i++) {
    const cx = centers[i];
    const isLit = litIdx === i;
    if (isLit) {
      ctx.fillStyle = isSharp ? 'rgba(255, 255, 255, 0.35)' : 'rgba(254, 249, 195, 0.55)';
      ctx.fillRect(cx - 32, 14, 64, h - 28);
    }
    ctx.fillStyle = isSharp
      ? isLit
        ? '#ffffff'
        : 'rgba(255, 228, 230, 0.48)'
      : isLit
      ? '#fef08a'
      : '#090b10';

    ctx.beginPath();
    ctx.moveTo(cx - dir * 24, 24);
    ctx.lineTo(cx - dir * 2, 24);
    ctx.lineTo(cx + dir * 24, 64);
    ctx.lineTo(cx - dir * 2, 104);
    ctx.lineTo(cx - dir * 24, 104);
    ctx.lineTo(cx + dir * 2, 64);
    ctx.closePath();
    ctx.fill();

    if (isLit && !isSharp) {
      ctx.strokeStyle = '#090b10';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  }

  // Subtle top anime cel highlight bar
  ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.fillRect(12, 12, w - 24, 9);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createLowerCityGridTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  // Deep nocturnal city base beneath viaduct (warm amber & subtle cool-white street grid, zero cyan wash)
  ctx.fillStyle = '#060a14';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#0a1020';
  const blockStep = 128;
  for (let y = 0; y < size; y += blockStep) {
    for (let x = 0; x < size; x += blockStep) {
      ctx.fillRect(x + 14, y + 14, blockStep - 28, blockStep - 28);
      ctx.fillStyle = (x + y) % 256 === 0 ? 'rgba(244, 188, 92, 0.18)' : 'rgba(196, 212, 232, 0.14)';
      ctx.fillRect(x + 24, y + 26, 20, 8);
      ctx.fillRect(x + 68, y + 54, 24, 10);
      ctx.fillRect(x + 32, y + 84, 30, 8);
      ctx.fillStyle = '#0a1020';
    }
  }

  for (let p = 0; p < size; p += blockStep) {
    ctx.fillStyle = 'rgba(232, 184, 104, 0.10)';
    ctx.fillRect(p - 4, 0, 8, size);
    ctx.fillRect(0, p - 4, size, 8);

    ctx.fillStyle = 'rgba(208, 220, 236, 0.18)';
    ctx.fillRect(p - 1, 0, 2, size);
    ctx.fillRect(0, p - 1, size, 2);
  }

  for (let y = 0; y < size; y += blockStep) {
    for (let x = 0; x < size; x += blockStep) {
      ctx.fillStyle = 'rgba(246, 202, 118, 0.45)';
      ctx.fillRect(x - 3, y - 3, 6, 6);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 9);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function createVerticalNeonSignTexture(
  label: string,
  accentHex: string,
  maxAniso: number
): THREE.CanvasTexture {
  const w = 128;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Dark signboard casing with bold neon frame
  ctx.fillStyle = '#090b12';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  // Subtle vertical neon inner glow strip
  ctx.fillStyle = accentHex;
  ctx.globalAlpha = 0.16;
  ctx.fillRect(16, 16, w - 32, h - 32);
  ctx.globalAlpha = 1;

  // Stacked vertical glyphs
  const chars = Array.from(label);
  const stepY = (h - 72) / Math.max(1, chars.length);
  const fontSize = chars.length <= 2 ? 78 : chars.length <= 4 ? 64 : 54;
  ctx.font = `900 ${fontSize}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < chars.length; i++) {
    const cy = 44 + stepY * (i + 0.5);
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 6;
    ctx.strokeText(chars[i], w * 0.5, cy);
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(chars[i], w * 0.5, cy);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function createExitSignTexture(maxAniso: number): THREE.CanvasTexture {
  const w = 512;
  const h = 160;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Classic illuminated green Japanese expressway EXIT // 出口 sign
  ctx.fillStyle = '#090b10';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(6, 6, w - 12, h - 12);
  ctx.fillStyle = '#047857';
  ctx.fillRect(13, 13, w - 26, h - 26);

  // Top cel highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.fillRect(13, 13, w - 26, 20);

  // EXIT // 出口 typography
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 54px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('EXIT', 32, 68);

  ctx.fillStyle = '#fef08a';
  ctx.font = '900 46px sans-serif';
  ctx.fillText('// 出口', 180, 68);

  // Diagonal right-outward exit arrow
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(395, 118);
  ctx.lineTo(445, 58);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(462, 38);
  ctx.lineTo(422, 46);
  ctx.lineTo(454, 78);
  ctx.closePath();
  ctx.fill();

  // Sub-strip bar
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(32, 114, 315, 12);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function createExitChevronTexture(maxAniso: number): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);

  // Tapered triangular gore wedge widening forward (-Z / top of canvas) between main viaduct & exit ramp
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(16, h - 12);
  ctx.lineTo(16, 12);
  ctx.lineTo(w - 16, 12);
  ctx.closePath();
  ctx.clip();

  ctx.fillStyle = '#242b38';
  ctx.fillRect(0, 0, w, h);

  // Matte light-gray (#cbd5e1) diagonal chevron hatch lines (never blows out Bloom)
  ctx.fillStyle = '#cbd5e1';
  for (let y = -120; y < h + 160; y += 54) {
    ctx.beginPath();
    ctx.moveTo(0, y + 92);
    ctx.lineTo(w, y);
    ctx.lineTo(w, y + 26);
    ctx.lineTo(0, y + 118);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Outer painted gore border lines in matte light-gray (#cbd5e1)
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(16, h - 12);
  ctx.lineTo(16, 12);
  ctx.moveTo(16, h - 12);
  ctx.lineTo(w - 16, 12);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function createExpresswaySignTexture(
  variant: ExpresswaySignVariant,
  maxAniso: number
): THREE.CanvasTexture {
  const w = 512;
  const h = 160;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  let boardHex = '#046c4e';
  let shieldCode = 'C1';
  let shieldHex = '#facc15';
  let titleText = 'C1 INNER LOOP';
  let subText = 'SHUTO EXPWY // 都心環状';

  switch (variant) {
    case 'c1_inner_loop':
      boardHex = '#046c4e';
      shieldCode = 'C1';
      shieldHex = '#facc15';
      titleText = 'C1 INNER LOOP';
      subText = 'SHUTO EXPWY // 都心環状';
      break;
    case 'shibaura':
      boardHex = '#0369a1';
      shieldCode = '11';
      shieldHex = '#38bdf8';
      titleText = 'SHIBAURA';
      subText = 'DAIBA // 芝浦 1.2KM';
      break;
    case 'ginza':
      boardHex = '#065f46';
      shieldCode = 'C1';
      shieldHex = '#fde047';
      titleText = 'GINZA';
      subText = 'KYOBASHI // 銀座 800M';
      break;
  }

  // Black ink frame
  ctx.fillStyle = '#090b10';
  ctx.fillRect(0, 0, w, h);
  // Crisp white highway border
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(6, 6, w - 12, h - 12);
  // Theme-specific highway board fill
  ctx.fillStyle = boardHex;
  ctx.fillRect(13, 13, w - 26, h - 26);

  // Subtle top anime cel highlight strip
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillRect(13, 13, w - 26, 20);

  // Route shield badge
  ctx.fillStyle = shieldHex;
  ctx.fillRect(24, 24, 72, 46);
  ctx.strokeStyle = '#090b10';
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 24, 72, 46);
  ctx.fillStyle = '#090b10';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(shieldCode, 60, 48);

  // Bold expressway destination title + Japanese/distance callout
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 32px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(titleText, 110, 40);

  ctx.fillStyle = '#fef08a';
  ctx.font = '800 20px sans-serif';
  ctx.fillText(subText, 112, 68);

  // 3 crisp downward lane arrows aligned to the 3 lanes
  const arrowXs = [104, 256, 408];
  ctx.fillStyle = '#f8fafc';
  for (let i = 0; i < arrowXs.length; i++) {
    const ax = arrowXs[i];
    ctx.fillRect(ax - 7, 92, 14, 24);
    ctx.beginPath();
    ctx.moveTo(ax - 22, 114);
    ctx.lineTo(ax + 22, 114);
    ctx.lineTo(ax, 138);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function createRepairBaySignTexture(maxAniso: number): THREE.CanvasTexture {
  const w = 512;
  const h = 160;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#090b10';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(6, 6, w - 12, h - 12);
  ctx.fillStyle = '#062c30';
  ctx.fillRect(13, 13, w - 26, h - 26);

  // Top cel highlight & glowing accent bar
  ctx.fillStyle = 'rgba(34, 211, 238, 0.22)';
  ctx.fillRect(13, 13, w - 26, 22);
  ctx.fillStyle = '#10b981';
  ctx.fillRect(13, 122, w - 26, 14);

  // Repair cross badge
  ctx.fillStyle = '#22d3ee';
  ctx.fillRect(26, 28, 72, 72);
  ctx.strokeStyle = '#090b10';
  ctx.lineWidth = 4;
  ctx.strokeRect(26, 28, 72, 72);
  ctx.fillStyle = '#052e16';
  ctx.fillRect(54, 38, 16, 52);
  ctx.fillRect(36, 56, 52, 16);

  // REPAIR // PIT 24H title
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 44px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('REPAIR', 114, 54);

  ctx.fillStyle = '#5eead4';
  ctx.font = '900 32px sans-serif';
  ctx.fillText('// PIT 24H', 114, 96);

  // Downward bay entry arrow
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(428, 30, 18, 44);
  ctx.beginPath();
  ctx.moveTo(405, 70);
  ctx.lineTo(469, 70);
  ctx.lineTo(437, 108);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function createRepairBayPadTexture(maxAniso: number): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#071b24';
  ctx.fillRect(0, 0, w, h);

  // Outer luminous side rails
  ctx.fillStyle = '#22d3ee';
  ctx.fillRect(8, 0, 14, h);
  ctx.fillRect(w - 22, 0, 14, h);

  // Subtle diagonal technical stripes
  ctx.fillStyle = 'rgba(52, 211, 153, 0.22)';
  for (let y = 16; y < h; y += 64) {
    ctx.beginPath();
    ctx.moveTo(42, y + 36);
    ctx.lineTo(w * 0.5, y);
    ctx.lineTo(w - 42, y + 36);
    ctx.lineTo(w - 42, y + 52);
    ctx.lineTo(w * 0.5, y + 16);
    ctx.lineTo(42, y + 52);
    ctx.closePath();
    ctx.fill();
  }

  // Center emblem text rotated/stamped cleanly
  ctx.fillStyle = '#a7f3d0';
  ctx.font = '900 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('REPAIR', w * 0.5, h * 0.5 - 24);
  ctx.fillStyle = '#67e8f9';
  ctx.font = '900 26px sans-serif';
  ctx.fillText('24H PIT', w * 0.5, h * 0.5 + 18);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function createRepairMergeSignTexture(maxAniso: number): THREE.CanvasTexture {
  const w = 256;
  const h = 160;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#090b10';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(6, 6, w - 12, h - 12);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(12, 12, w - 24, h - 24);

  ctx.fillStyle = '#fef08a';
  ctx.font = '900 42px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MERGE', w * 0.5, 52);

  // Bold left-merge arrow back onto lane 3
  ctx.fillStyle = '#34d399';
  ctx.fillRect(102, 98, 86, 18);
  ctx.beginPath();
  ctx.moveTo(62, 107);
  ctx.lineTo(112, 78);
  ctx.lineTo(112, 136);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

// ==================== DYNAMIC RIBBON GEOMETRY HELPER ====================

interface RibbonMeshBundle {
  geometry: THREE.BufferGeometry;
  positions: Float32Array;
  uvs: Float32Array;
  mesh: THREE.Mesh;
}

function createRibbonGeometry(
  segmentCount: number,
  colsPerRow: number
): { geometry: THREE.BufferGeometry; positions: Float32Array; uvs: Float32Array } {
  const vertexCount = segmentCount * colsPerRow;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);

  for (let i = 0; i < vertexCount; i++) {
    normals[i * 3] = 0;
    normals[i * 3 + 1] = 1;
    normals[i * 3 + 2] = 0;
  }

  const quadRows = segmentCount - 1;
  const quadCols = colsPerRow - 1;
  const indices = new Uint16Array(quadRows * quadCols * 6);
  let ptr = 0;
  for (let r = 0; r < quadRows; r++) {
    for (let c = 0; c < quadCols; c++) {
      const a = r * colsPerRow + c;
      const b = a + 1;
      const d = (r + 1) * colsPerRow + c;
      const e = d + 1;
      indices[ptr++] = a;
      indices[ptr++] = b;
      indices[ptr++] = d;
      indices[ptr++] = b;
      indices[ptr++] = e;
      indices[ptr++] = d;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return { geometry, positions, uvs };
}

function createRibbonBundle(
  segmentCount: number,
  colsPerRow: number,
  material: THREE.Material,
  renderOrder = 0
): RibbonMeshBundle {
  const { geometry, positions, uvs } = createRibbonGeometry(segmentCount, colsPerRow);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = renderOrder;
  return { geometry, positions, uvs, mesh };
}

// ==================== DEDICATED CEL-SHADED 3D FLEET POOL RIGS ====================

interface NpcSmoothEntry {
  id: number;
  roadOffsetX: number;
  aheadMeters: number;
  yawRad: number;
  rollRad: number;
  pitchRad: number;
  lastFrame: number;
}

interface CivilianCarRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  proceduralGroup: THREE.Group;
  glbGroup: THREE.Group;
  policeGlbGroup: THREE.Group;
  hatchGroup: THREE.Group;
  sedanGroup: THREE.Group;
  sedanMesh: THREE.Mesh;
  sedanCivMaterials: THREE.Material[];
  sedanPoliceMaterials: THREE.Material[];
  policePushBar: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  taillightMat: THREE.MeshBasicMaterial;
  brakeHaloMesh: THREE.Mesh;
  brakeHaloMat: THREE.MeshBasicMaterial;
  signalLeftMat: THREE.MeshBasicMaterial;
  signalRightMat: THREE.MeshBasicMaterial;
  signalLeftHalo: THREE.Mesh;
  signalRightHalo: THREE.Mesh;
  sirenGroup: THREE.Group;
  sirenRedMat: THREE.MeshBasicMaterial;
  sirenBlueMat: THREE.MeshBasicMaterial;
  lastHex: string;
}

interface TruckBusRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  proceduralGroup: THREE.Group;
  glbGroup: THREE.Group;
  cabMat: THREE.MeshStandardMaterial;
  cargoMat: THREE.MeshStandardMaterial;
  stripeMat: THREE.MeshBasicMaterial;
  cargoGroup: THREE.Group;
  tankerGroup: THREE.Group;
  busWindowBand: THREE.Mesh;
  taillightMat: THREE.MeshBasicMaterial;
  brakeHaloMesh: THREE.Mesh;
  brakeHaloMat: THREE.MeshBasicMaterial;
  signalLeftMat: THREE.MeshBasicMaterial;
  signalRightMat: THREE.MeshBasicMaterial;
  signalLeftHalo: THREE.Mesh;
  signalRightHalo: THREE.Mesh;
  fadeMaterials: THREE.Material[];
  shadowMat: THREE.MeshBasicMaterial;
  lastFadeAlpha: number;
  lastHex: string;
  lastAccentHex: string;
}

interface MotoRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  helmetMat: THREE.MeshToonMaterial;
  taillightMat: THREE.MeshBasicMaterial;
  brakeHaloMesh: THREE.Mesh;
  brakeHaloMat: THREE.MeshBasicMaterial;
  signalLeftMat: THREE.MeshBasicMaterial;
  signalRightMat: THREE.MeshBasicMaterial;
  lastHex: string;
}

interface RivalCoupeRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  proceduralGroup: THREE.Group;
  glbGroup: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  taillightMat: THREE.MeshBasicMaterial;
  brakeHaloMesh: THREE.Mesh;
  brakeHaloMat: THREE.MeshBasicMaterial;
  nitroGroup: THREE.Group;
  nitroOuterMeshes: THREE.Mesh[];
  lastHex: string;
  lastAccentHex: string;
}

interface NemesisHeroRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  neonMat: THREE.MeshBasicMaterial;
  taillightMat: THREE.MeshBasicMaterial;
  brakeHaloMesh: THREE.Mesh;
  brakeHaloMat: THREE.MeshBasicMaterial;
  underglowMesh: THREE.Mesh;
  underglowMat: THREE.MeshBasicMaterial;
  nitroGroup: THREE.Group;
  nitroOuterMeshes: THREE.Mesh[];
}

interface PooledHazard3D {
  root: THREE.Group;
  coneGroup: THREE.Group;
  pickupGroup: THREE.Group;
  pickupMat: THREE.MeshToonMaterial;
  rampGroup: THREE.Group;
  barricadeGroup: THREE.Group;
  oilMesh: THREE.Mesh;
}

interface CurveSignRig {
  root: THREE.Group;
  boardMesh: THREE.Mesh;
  boardMat: THREE.MeshBasicMaterial;
}

interface RepairBayRig {
  root: THREE.Group;
  entryGroup: THREE.Group;
  deckSegs: THREE.Group[];
  centerGroup: THREE.Group;
  exitGroup: THREE.Group;
  padMat: THREE.MeshBasicMaterial;
  signMat: THREE.MeshBasicMaterial;
  stripMat: THREE.MeshBasicMaterial;
  mergeMat: THREE.MeshBasicMaterial;
}

interface TunnelSegmentRig {
  root: THREE.Group;
  rightWall: THREE.Mesh;
  rightTileWall: THREE.Mesh;
  rightPlinth: THREE.Mesh;
  rightHaunch: THREE.Mesh;
  rightEaveStrip: THREE.Mesh;
}

interface CrossViaductRig {
  root: THREE.Group;
  rotY: number;
  baseY: number;
}

interface OutlineCullGroup {
  anchor: THREE.Object3D;
  visibilityRoot: THREE.Object3D;
  meshes: THREE.Mesh[];
  visible: boolean;
}

interface DriftSmokeParticle {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  baseScale: number;
}

interface SparkParticle {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  length: number;
}

// ==================== EXCLUSIVE 3D GARAGE SHOWROOM PROCEDURAL TEXTURES ====================

function createWorkshopFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Dark charcoal industrial epoxy concrete base
    ctx.fillStyle = '#181e2a';
    ctx.fillRect(0, 0, size, size);

    // Subtle concrete surface micro-grain
    for (let i = 0; i < 1600; i++) {
      const gx = (i * 97) % size;
      const gy = (i * 193) % size;
      const shade = i % 3 === 0 ? 'rgba(255,255,255,0.028)' : 'rgba(4,7,14,0.08)';
      ctx.fillStyle = shade;
      ctx.fillRect(gx, gy, 2, 2);
    }

    // Subtle poured-concrete slab seams (4x4 workshop grid)
    ctx.strokeStyle = 'rgba(8, 12, 20, 0.52)';
    ctx.lineWidth = 2;
    const step = size / 4;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(i * step, 0);
      ctx.lineTo(i * step, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * step);
      ctx.lineTo(size, i * step);
      ctx.stroke();
    }

    // Subtle epoxy sheen highlight along slab edges
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(i * step + 2, 0);
      ctx.lineTo(i * step + 2, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * step + 2);
      ctx.lineTo(size, i * step + 2);
      ctx.stroke();
    }

    // Circular rubber tire scuff marks framing the central turntable bay
    const cx = size * 0.5;
    const cy = size * 0.5;
    const scuffRadii = [82, 92, 108, 122, 144, 158];
    for (let s = 0; s < scuffRadii.length; s++) {
      const r = scuffRadii[s];
      const startA = s * 1.15;
      const arcLen = 1.65 + (s % 3) * 0.55;
      ctx.strokeStyle = s % 2 === 0 ? 'rgba(6, 9, 15, 0.44)' : 'rgba(10, 14, 22, 0.30)';
      ctx.lineWidth = s % 2 === 0 ? 7 : 4;
      ctx.beginPath();
      ctx.arc(cx, cy, r, startA, startA + arcLen);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(8, 11, 18, 0.24)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 5, startA + Math.PI, startA + Math.PI + arcLen * 0.72);
      ctx.stroke();
    }

    // 4 recessed metallic floor drainage grates surrounding the turntable
    const drawMetalGrate = (x: number, y: number, w: number, h: number) => {
      ctx.fillStyle = '#0a0e16';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = '#263244';
      const verticalBars = w > h;
      if (verticalBars) {
        for (let bx = x + 5; bx < x + w - 4; bx += 7) {
          ctx.fillRect(bx, y + 3, 3, h - 6);
        }
      } else {
        for (let by = y + 5; by < y + h - 4; by += 7) {
          ctx.fillRect(x + 3, by, w - 6, 3);
        }
      }
    };
    drawMetalGrate(172, 104, 168, 22);
    drawMetalGrate(172, 386, 168, 22);
    drawMetalGrate(104, 172, 22, 168);
    drawMetalGrate(386, 172, 22, 168);

    // Subtle outer studio vignette so walls blend seamlessly into floor perimeter
    const vig = ctx.createRadialGradient(cx, cy, size * 0.22, cx, cy, size * 0.56);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(0.75, 'rgba(5,8,14,0.18)');
    vig.addColorStop(1, 'rgba(4,7,13,0.62)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, size, size);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createTurntableDeckTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size * 0.5;
    const cy = size * 0.5;
    const grad = ctx.createRadialGradient(cx, cy, 12, cx, cy, size * 0.5);
    grad.addColorStop(0, '#1e2636');
    grad.addColorStop(0.68, '#141b28');
    grad.addColorStop(1, '#0d131f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Brushed radial seam plates (makes 360 turntable spin unmistakably visible)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.10)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 58, cy + Math.sin(a) * 58);
      ctx.lineTo(cx + Math.cos(a) * 242, cy + Math.sin(a) * 242);
      ctx.stroke();
    }

    // Concentric machined deck rings
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 224, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 166, 0, Math.PI * 2);
    ctx.stroke();

    // Precision perimeter degree ticks
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const major = i % 6 === 0;
      const r0 = major ? 228 : 234;
      const r1 = 244;
      ctx.strokeStyle = major ? 'rgba(34, 211, 238, 0.55)' : 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = major ? 3 : 1.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }

    // Subtle dark rubber tire contact tracks along vehicle wheelbases
    ctx.fillStyle = 'rgba(4, 7, 13, 0.34)';
    ctx.fillRect(cx - 72, cy - 132, 28, 264);
    ctx.fillRect(cx + 44, cy - 132, 28, 264);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createTurntableRoughnessTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size * 0.5;
    const cy = size * 0.5;

    // Linear roughness values strictly mapped inside [0.28..0.62] -> [71..158]
    const grad = ctx.createRadialGradient(cx, cy, 16, cx, cy, size * 0.5);
    grad.addColorStop(0.0, 'rgb(138, 138, 138)'); // ~0.54 satin center
    grad.addColorStop(0.58, 'rgb(112, 112, 112)'); // ~0.44 mid deck
    grad.addColorStop(0.86, 'rgb(84, 84, 84)'); // ~0.33 glossy perimeter band catching cyan neon ring
    grad.addColorStop(1.0, 'rgb(96, 96, 96)'); // ~0.38 rim edge
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Deterministic subtle circular brushed grain + dark garage asphalt roughness micro-variation
    let seed = 0x51a7c3;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < 160; i++) {
      const r = 24 + nextRand() * (size * 0.46);
      const a0 = nextRand() * Math.PI * 2;
      const span = 0.25 + nextRand() * 1.45;
      const v = Math.round(74 + nextRand() * 82); // 0.29..0.61
      ctx.strokeStyle = `rgba(${v}, ${v}, ${v}, ${(0.18 + nextRand() * 0.22).toFixed(2)})`;
      ctx.lineWidth = 0.8 + nextRand() * 2.2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, a0, a0 + span);
      ctx.stroke();
    }

    // Subtle matte asphalt micro-speckle within 0.28..0.62
    for (let i = 0; i < 1600; i++) {
      const x = nextRand() * size;
      const y = nextRand() * size;
      const v = Math.round(72 + nextRand() * 86); // 0.28..0.62
      ctx.fillStyle = `rgba(${v}, ${v}, ${v}, 0.22)`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Slightly rougher matte tire lane tracks matching turntable deck artwork (~0.59)
    ctx.fillStyle = 'rgba(152, 152, 152, 0.55)';
    ctx.fillRect(cx - 72, cy - 132, 28, 264);
    ctx.fillRect(cx + 44, cy - 132, 28, 264);

    // Subtle glossier machined ring channels catching dark studio specular highlights (~0.29)
    ctx.strokeStyle = 'rgba(74, 74, 74, 0.65)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 224, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 166, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createTurntableHaloTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const cx = size * 0.5;
    const cy = size * 0.5;
    // Soft cyan ring glow strictly around the outer edge of the turntable plinth
    const grad = ctx.createRadialGradient(cx, cy, size * 0.32, cx, cy, size * 0.5);
    grad.addColorStop(0.0, 'rgba(34, 211, 238, 0.0)');
    grad.addColorStop(0.32, 'rgba(34, 211, 238, 0.52)');
    grad.addColorStop(0.55, 'rgba(14, 165, 233, 0.22)');
    grad.addColorStop(0.82, 'rgba(14, 165, 233, 0.05)');
    grad.addColorStop(1.0, 'rgba(14, 165, 233, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSpotlightConeTexture(): THREE.CanvasTexture {
  const w = 64;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    // Smooth longitudinal decay: bright at lamp aperture (top), zero before touching floor (bottom)
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, 'rgba(224, 244, 255, 0.72)');
    grad.addColorStop(0.16, 'rgba(198, 234, 255, 0.42)');
    grad.addColorStop(0.45, 'rgba(176, 224, 255, 0.16)');
    grad.addColorStop(0.76, 'rgba(154, 214, 255, 0.035)');
    grad.addColorStop(0.92, 'rgba(148, 210, 255, 0.0)');
    grad.addColorStop(1.0, 'rgba(148, 210, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createShowroomBacklightTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    const cx = w * 0.5;
    const cy = h * 0.55;
    ctx.save();
    ctx.scale(1.0, 0.58);
    const grad = ctx.createRadialGradient(cx, cy / 0.58, 8, cx, cy / 0.58, w * 0.48);
    grad.addColorStop(0.0, 'rgba(56, 217, 245, 0.56)');
    grad.addColorStop(0.34, 'rgba(14, 138, 168, 0.28)');
    grad.addColorStop(0.68, 'rgba(12, 74, 110, 0.10)');
    grad.addColorStop(1.0, 'rgba(8, 47, 73, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h / 0.58);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ==================== OPTIONAL TEXTURE LOADER (ZERO EXTERNAL GLB / DRACO) ====================

const SHARED_TEXTURE_LOADER = new THREE.TextureLoader();
SHARED_TEXTURE_LOADER.setCrossOrigin('anonymous');

// ==================== MAIN CEL-SHADED 3D RENDERER ====================

export class CelShadedRenderer3D {
  private readonly hostCanvas: HTMLCanvasElement;
  public readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly isSoftwareGl: boolean;
  private cssWidth = 360;
  private cssHeight = 640;
  private dynamicPixelRatio = 1;
  public qualityTier: 0 | 1 | 2 = 2;
  private emaDt = 1 / 60;
  private estimatedFps = 60;
  private fpsDebugBadge: HTMLDivElement | null = null;
  private fpsBadgeUpdateAccum = 0.25;
  private lastDisplayedFps = -1;
  private lastDisplayedDpr = -1;
  private nitroRimFlashProgress = 0;

  // Shared cel-shading assets (zero allocation per frame)
  private readonly toonGradient: THREE.DataTexture;
  private readonly outlineMat: THREE.MeshBasicMaterial;
  private readonly playerOutlineMat: THREE.MeshBasicMaterial;
  private readonly glbInkOutlineMat: THREE.MeshBasicMaterial;
  private readonly playerGlbInkOutlineMat: THREE.MeshBasicMaterial;
  private mangaSpeedLinesOverlay: HTMLDivElement | null = null;
  private lastMangaSpeedOpacity = -1;
  private mangaSpeedPulseFrame = 0;
  private readonly roadTex: THREE.CanvasTexture;
  private readonly roadArrowTex: THREE.CanvasTexture;
  private readonly roadRoughnessTex: THREE.CanvasTexture;
  private readonly envMapTarget: THREE.WebGLRenderTarget;
  private readonly curbTex: THREE.CanvasTexture;
  private readonly concreteWallTex: THREE.CanvasTexture;
  private readonly guardrailTex: THREE.CanvasTexture;
  private readonly terrainTex: THREE.CanvasTexture;
  private readonly shadowTex: THREE.CanvasTexture;
  private readonly neonUnderglowTex: THREE.CanvasTexture;
  private readonly oceanTex: THREE.CanvasTexture;
  private readonly curveSignYellowRightFrames: THREE.CanvasTexture[];
  private readonly curveSignYellowLeftFrames: THREE.CanvasTexture[];
  private readonly curveSignRedRightFrames: THREE.CanvasTexture[];
  private readonly curveSignRedLeftFrames: THREE.CanvasTexture[];
  private readonly gantryTexC1: THREE.CanvasTexture;
  private readonly gantryTexShibaura: THREE.CanvasTexture;
  private readonly gantryTexGinza: THREE.CanvasTexture;
  private readonly lowerCityGridTex: THREE.CanvasTexture;
  private readonly exitSignTex: THREE.CanvasTexture;
  private readonly exitChevronTex: THREE.CanvasTexture;
  private readonly repairSignTex: THREE.CanvasTexture;
  private readonly repairPadTex: THREE.CanvasTexture;
  private readonly repairMergeTex: THREE.CanvasTexture;
  private readonly buildingFacadeTex: THREE.CanvasTexture;
  private readonly buildingFacadeTexB: THREE.CanvasTexture;
  private readonly headlightBeamTex: THREE.CanvasTexture;
  private readonly lampHaloTex: THREE.CanvasTexture;
  private readonly verticalNeonSignTexs: THREE.CanvasTexture[];
  private readonly worldTextures: WorldTextureSuite;

  // Shared vehicle materials reused across all fleet pools
  private readonly sharedDarkTrimMat: THREE.MeshToonMaterial;
  private readonly sharedGlassMat: THREE.MeshToonMaterial;
  private readonly sharedWhiteReflectMat: THREE.MeshBasicMaterial;
  private readonly sharedTireMat: THREE.MeshToonMaterial;
  private readonly sharedRimMat: THREE.MeshToonMaterial;
  private readonly sharedHeadlightMat: THREE.MeshBasicMaterial;
  private readonly sharedExhaustMat: THREE.MeshToonMaterial;
  private readonly sharedNitroInnerMat: THREE.MeshBasicMaterial;
  private readonly sharedRivalNitroOuterMat: THREE.MeshBasicMaterial;
  private readonly sharedNemesisNitroOuterMat: THREE.MeshBasicMaterial;
  private readonly sharedContactShadowMat: THREE.MeshBasicMaterial;
  private readonly sharedSignalHaloMat: THREE.MeshBasicMaterial;
  private readonly sharedRiderSuitMat: THREE.MeshToonMaterial;

  // Shared vehicle geometries reused across all fleet pools
  private readonly sharedUnitBoxGeo: THREE.BoxGeometry;
  private readonly sharedWheelTireGeo: THREE.CylinderGeometry;
  private readonly sharedWheelRimGeo: THREE.CylinderGeometry;
  private readonly sharedMotoWheelGeo: THREE.CylinderGeometry;
  private readonly sharedRivalExhaustPipeGeo: THREE.CylinderGeometry;
  private readonly sharedRivalExhaustRimGeo: THREE.TorusGeometry;
  private readonly sharedRivalExhaustGlowGeo: THREE.CylinderGeometry;
  private readonly sharedRivalExhaustCoreGeo: THREE.CylinderGeometry;
  private readonly sharedConeGeo: THREE.ConeGeometry;
  private readonly sharedPickupGeo: THREE.OctahedronGeometry;
  private readonly sharedShadowGeo: THREE.PlaneGeometry;
  private readonly sharedSignalHaloGeo: THREE.PlaneGeometry;
  private readonly sharedBrakeHaloGeo: THREE.PlaneGeometry;

  // Minimal high-FPS lighting rig (1 soft HemisphereLight + 1 Front 3/4 Key Light + showroom-only Rear-Upper Rim Light)
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly dirLight: THREE.DirectionalLight;
  private readonly garageRimLight: THREE.DirectionalLight;
  private smoothFrontEmissive = 3.0;
  private smoothRearEmissive = 2.8;
  private readonly fog: THREE.FogExp2;
  private readonly skyGroup: THREE.Group;
  private readonly skyDomeMat: THREE.ShaderMaterial;
  private readonly skyboxFallbackTex: THREE.DataTexture;
  private readonly horizonRingMat: THREE.MeshBasicMaterial;
  private readonly cableStayedBridgeGroup: THREE.Group;
  private readonly bridgeDeckLightsMat: THREE.MeshBasicMaterial;
  private readonly bridgeBeaconMat: THREE.MeshBasicMaterial;
  private readonly playerRimUniforms = {
    uRimColor: { value: new THREE.Color(0xe8edf5) },
    uRimStrength: { value: 0.08 },
    uNitroRimBoost: { value: 0 },
    uNitroRimColor: { value: new THREE.Color(0xe8edf5) },
  };
  private readonly npcRimUniforms = {
    uRimColor: { value: new THREE.Color(0xe8edf5) },
    uRimStrength: { value: 0.08 },
    uNitroRimBoost: { value: 0 },
    uNitroRimColor: { value: new THREE.Color(0xe8edf5) },
  };

  // Spine lookup tables (pre-allocated)
  private readonly spineZ = new Float32Array(SPINE_COUNT);
  private readonly spineX = new Float32Array(SPINE_COUNT);
  private readonly spineY = new Float32Array(SPINE_COUNT);
  private readonly spineHalfW = new Float32Array(SPINE_COUNT);
  private readonly spineHeading = new Float32Array(SPINE_COUNT);
  private readonly spinePitch = new Float32Array(SPINE_COUNT);
  private readonly spineCurvature = new Float32Array(SPINE_COUNT);
  private readonly spineRightX = new Float32Array(SPINE_COUNT);
  private readonly spineRightZ = new Float32Array(SPINE_COUNT);
  private readonly spineApex = new Float32Array(SPINE_COUNT);

  // Dynamic curved & elevated urban viaduct track strips
  private readonly roadMat: THREE.MeshStandardMaterial;
  private readonly wetRoadMat: THREE.MeshStandardMaterial;
  private readonly shoulderMat: THREE.MeshStandardMaterial;
  private readonly curbMat: THREE.MeshStandardMaterial;
  private readonly concreteWallMat: THREE.MeshStandardMaterial;
  private readonly wallCapMat: THREE.MeshStandardMaterial;
  private readonly viaductApronMat: THREE.MeshStandardMaterial;
  private readonly railMat: THREE.MeshStandardMaterial;
  private readonly terrainMat: THREE.MeshToonMaterial;
  private readonly roadRibbon: RibbonMeshBundle;
  private readonly leftShoulderRibbon: RibbonMeshBundle;
  private readonly rightShoulderRibbon: RibbonMeshBundle;
  private readonly leftCurbRibbon: RibbonMeshBundle;
  private readonly rightCurbRibbon: RibbonMeshBundle;
  private readonly leftWallBaseSlopeRibbon: RibbonMeshBundle;
  private readonly rightWallBaseSlopeRibbon: RibbonMeshBundle;
  private readonly leftWallRibbon: RibbonMeshBundle;
  private readonly rightWallRibbon: RibbonMeshBundle;
  private readonly leftWallCapRibbon: RibbonMeshBundle;
  private readonly rightWallCapRibbon: RibbonMeshBundle;
  private readonly leftDeckApronRibbon: RibbonMeshBundle;
  private readonly rightDeckApronRibbon: RibbonMeshBundle;
  private readonly viaductUndersideRibbon: RibbonMeshBundle;
  private readonly leftRailRibbon: RibbonMeshBundle;
  private readonly rightRailRibbon: RibbonMeshBundle;
  private readonly leftTerrainRibbon: RibbonMeshBundle;
  private readonly rightTerrainRibbon: RibbonMeshBundle;
  private readonly oceanMat: THREE.MeshStandardMaterial;
  private readonly oceanRibbon: RibbonMeshBundle;
  private readonly guardrailPosts: THREE.InstancedMesh;
  private readonly curveReflectors: THREE.InstancedMesh;
  private readonly catsEyes: THREE.InstancedMesh;
  private readonly laneDashMesh: THREE.InstancedMesh;
  private readonly roadArrowMesh: THREE.InstancedMesh;
  private readonly wetReflectionStrips: THREE.InstancedMesh;
  private wetReflectCount = 0;

  // Continuous nocturnal world below viaduct: coastal night ocean (-X), seawall, and urban ground (+X)
  private readonly lowerCityPlane: THREE.Mesh;
  private readonly lowerCityMat: THREE.MeshBasicMaterial;
  private readonly coastalOceanPlane: THREE.Mesh;
  private readonly coastalOceanMat: THREE.MeshStandardMaterial;
  private readonly coastalSeawallMesh: THREE.Mesh;
  private readonly coastalSeawallMat: THREE.MeshStandardMaterial;
  private readonly distantSkylineMesh: THREE.InstancedMesh;
  private readonly distantSkylineLat = new Float32Array(DISTANT_SKYLINE_COUNT);
  private readonly distantSkylineScaleX = new Float32Array(DISTANT_SKYLINE_COUNT);
  private readonly distantSkylineScaleY = new Float32Array(DISTANT_SKYLINE_COUNT);
  private readonly distantSkylineScaleZ = new Float32Array(DISTANT_SKYLINE_COUNT);
  private readonly lowerTrafficMesh: THREE.InstancedMesh;
  private readonly lowerTrafficX = new Float32Array(LOWER_TRAFFIC_LIGHT_COUNT);
  private readonly lowerTrafficZ = new Float32Array(LOWER_TRAFFIC_LIGHT_COUNT);
  private readonly lowerTrafficSpeed = new Float32Array(LOWER_TRAFFIC_LIGHT_COUNT);
  private readonly crossViaductPool: CrossViaductRig[] = [];
  private readonly crossTrafficMesh: THREE.InstancedMesh;
  private readonly crossTrafficLaneOffset = new Float32Array(CROSS_VIADUCT_LIGHT_COUNT);
  private readonly crossTrafficProgress = new Float32Array(CROSS_VIADUCT_LIGHT_COUNT);
  private readonly crossTrafficSpeed = new Float32Array(CROSS_VIADUCT_LIGHT_COUNT);

  // Kanjozoku / Osaka Loop Pre-allocated 3D Urban Expressway & Tunnel pools (zero allocation per frame)
  private readonly urbanSceneryGroup: THREE.Group;
  private readonly tunnelGroup: THREE.Group;
  private readonly tunnelSegmentPool: TunnelSegmentRig[] = [];
  private readonly urbanBuildingPool: THREE.Group[] = [];
  private roadsideTreeTrunkMesh!: THREE.InstancedMesh;
  private roadsideTreeCanopyLowMesh!: THREE.InstancedMesh;
  private roadsideTreeCanopyTopMesh!: THREE.InstancedMesh;
  private readonly mountainCliffPool: THREE.Group[] = [];
  private readonly urbanGantryPool: THREE.Group[] = [];
  private readonly urbanLampPool: THREE.Group[] = [];
  private readonly viaductPillarPool: THREE.Group[] = [];
  private readonly urbanExitPool: THREE.Group[] = [];
  private readonly repairBaysGroup: THREE.Group;
  private readonly repairBayPool: RepairBayRig[] = [];

  // Reusable PBR architectural facades & backlit expressway sign materials
  private readonly towerBodyMats: THREE.MeshStandardMaterial[];
  private readonly verticalNeonSignMats: THREE.MeshBasicMaterial[];
  private readonly windowPrimaryMat: THREE.MeshBasicMaterial;
  private readonly windowSecondaryMat: THREE.MeshBasicMaterial;
  private readonly windowAccentMat: THREE.MeshBasicMaterial;
  private readonly rooftopBeaconMat: THREE.MeshBasicMaterial;
  private readonly gantrySignMatA: THREE.MeshStandardMaterial;
  private readonly gantrySignMatB: THREE.MeshStandardMaterial;
  private readonly gantrySignMatC: THREE.MeshStandardMaterial;
  private readonly lampPoleMat: THREE.MeshToonMaterial;
  private readonly lampGlowMat: THREE.MeshBasicMaterial;
  private readonly lampGlowAmberMat: THREE.MeshBasicMaterial;
  private readonly lampHaloMat: THREE.MeshBasicMaterial;
  private readonly lampHaloAmberMat: THREE.MeshBasicMaterial;
  private activeUrbanTheme: UrbanExpresswayTheme | null = null;
  private activeClimate: ActiveClimate | null = null;
  private lastTunnelFogMode = -1;
  private lastFogTrackId: AnyTrackId | null = null;
  private lastFogBiome: Biome3DKind | null = null;
  private readonly rioScenery: RioScenery3D;
  private readonly rioRoadMat: THREE.MeshStandardMaterial;
  private readonly rioAtmosScratch: RioAtmosphereSample = {
    skyTopR: 0.22,
    skyTopG: 0.741,
    skyTopB: 0.973,
    skyMidR: 0.49,
    skyMidG: 0.827,
    skyMidB: 0.988,
    skyHorR: 0.984,
    skyHorG: 0.573,
    skyHorB: 0.235,
    fogR: 0.729,
    fogG: 0.902,
    fogB: 0.992,
    fogNear: 115,
    fogFar: 440,
    sunR: 1.0,
    sunG: 0.89,
    sunB: 0.72,
    sunIntensity: 2.25,
    sunPosX: 32,
    sunPosY: 26,
    sunPosZ: -48,
    hemiSkyR: 0.72,
    hemiSkyG: 0.88,
    hemiSkyB: 0.99,
    hemiGndR: 0.54,
    hemiGndG: 0.45,
    hemiGndB: 0.32,
    hemiIntensity: 1.32,
    rimR: 1.0,
    rimG: 0.78,
    rimB: 0.48,
    rimStrength: 0.18,
    exposure: 1.12,
    headlightOpacity: 0.1,
    taillightBoost: 1.0,
    asphaltRoughness: 0.7,
    asphaltReflectTintR: 0.96,
    asphaltReflectTintG: 0.9,
    asphaltReflectTintB: 0.84,
    starOpacity: 0,
  };
  private activeLatScale = LAT_PX_TO_WORLD;
  private activeRioPlayerElevY = 0;
  private horizonRingMesh!: THREE.Mesh;
  private hasLoadedSkyboxTex = false;

  // Dynamic weather VFX pools (rain streaks, rear-tire water spray, autumn leaves — zero allocs/frame)
  private rainLineSegments!: THREE.LineSegments;
  private readonly rainPositions = new Float32Array(RAIN_STREAK_COUNT * 6);
  private readonly rainBaseX = new Float32Array(RAIN_STREAK_COUNT);
  private readonly rainBaseY = new Float32Array(RAIN_STREAK_COUNT);
  private readonly rainBaseZ = new Float32Array(RAIN_STREAK_COUNT);
  private readonly rainSpeed = new Float32Array(RAIN_STREAK_COUNT);
  private readonly waterSprayPool: DriftSmokeParticle[] = [];
  private waterSprayCursor = 0;
  private waterSprayEmitAccum = 0;
  private waterSprayTireFlip = 1;
  private autumnLeavesMesh!: THREE.InstancedMesh;
  private readonly leafX = new Float32Array(AUTUMN_LEAF_COUNT);
  private readonly leafY = new Float32Array(AUTUMN_LEAF_COUNT);
  private readonly leafZ = new Float32Array(AUTUMN_LEAF_COUNT);
  private readonly leafPhase = new Float32Array(AUTUMN_LEAF_COUNT);
  private readonly leafSpeed = new Float32Array(AUTUMN_LEAF_COUNT);

  private readonly curveSignPool: CurveSignRig[] = [];

  // Camera-anchored anime Speed Lines & Slipstream Wind Lines (zero allocation per frame)
  private readonly speedLinesGroup: THREE.Group;
  private readonly speedLineMeshes: THREE.Mesh[] = [];
  private readonly speedLineMat: THREE.MeshBasicMaterial;
  private readonly slipstreamLinesGroup: THREE.Group;
  private readonly slipstreamLineMeshes: THREE.Mesh[] = [];
  private readonly slipstreamLineMat: THREE.MeshBasicMaterial;

  // Stage 3: Pre-allocated Drift Smoke & Impact/Near-Miss/PULSO Spark pools
  private readonly driftSmokePool: DriftSmokeParticle[] = [];
  private driftSmokeCursor = 0;
  private driftSmokeEmitAccum = 0;
  private driftSmokeTireFlip = 1;

  private readonly sparkPool: SparkParticle[] = [];
  private sparkCursor = 0;
  private readonly repairSparkPool: SparkParticle[] = [];
  private repairSparkCursor = 0;
  private repairSparkAccum = 0;
  private wallGrindSparkAccum = 0;
  private lastNearMissSeq = 0;
  private lastImpactSeq = 0;
  private lastPulseSeq = 0;
  private vfxPrngState = 1337;

  // 3D PULSO (Jammer EMP) expanding shockwave ring
  private readonly jammerRingGroup: THREE.Group;
  private readonly jammerRingOuterMat: THREE.MeshBasicMaterial;
  private readonly jammerRingInnerMat: THREE.MeshBasicMaterial;

  // Player 3D car rig powered by instant procedural stylized car factory (carModels.ts)
  private readonly playerRoot: THREE.Group;
  private readonly chassisGroup: THREE.Group;
  private readonly playerProceduralGroup: THREE.Group;
  private readonly playerGlbGroup: THREE.Group;
  private readonly playerGlbWheelsGroup: THREE.Group;
  private readonly playerGlbFrontSteerPivots: THREE.Group[] = [];
  private readonly playerGlbWheelSpinPivots: THREE.Group[] = [];
  private playerGlbWheelRadius = 0.36;
  private playerGlbRearHalfTrack = 0.96;
  private playerGlbRearAxleZ = 1.26;
  private activeBuiltCar: BuiltCarModel | null = null;
  private hasPlayerGlb = false;
  private activePlayerVehicleId: PlayableVehicleId = 'torino';
  private playerModelSettled = true;
  private playerModelReadyPromise: Promise<void> = Promise.resolve();
  private readonly playerWheelSteerRoots: THREE.Group[] = [];
  private readonly playerPaintMat: THREE.MeshToonMaterial;
  private readonly playerTaillightMat: THREE.MeshBasicMaterial;
  private readonly playerBrakeHaloMat: THREE.MeshBasicMaterial;
  private readonly playerBrakeHaloMesh: THREE.Mesh;
  private readonly playerNitroGroup: THREE.Group;
  private readonly playerNitroExhaustGroups: THREE.Group[] = [];
  private readonly playerNitroOuterMeshes: THREE.Mesh[] = [];
  private readonly playerNitroMidMeshes: THREE.Mesh[] = [];
  private readonly playerNitroInnerMeshes: THREE.Mesh[] = [];
  private readonly playerNitroOuterMat: THREE.MeshBasicMaterial;
  private readonly playerNitroMidMat: THREE.MeshBasicMaterial;
  private readonly playerBackfireGlowMat: THREE.MeshBasicMaterial;
  private readonly playerBackfireGlowMeshes: THREE.Mesh[] = [];
  private lastPlayerGear = 1;
  private localBackfireTimer = 0;
  private readonly playerWheels: THREE.Group[] = [];
  private readonly playerFrontSteerPivots: THREE.Group[] = [];
  private readonly playerShadowMesh: THREE.Mesh;
  private readonly playerShadowMat: THREE.MeshBasicMaterial;
  private playerShadowBaseW = 2.15;
  private playerShadowBaseL = 4.45;
  private readonly playerWheelShadowMat: THREE.MeshBasicMaterial;
  private readonly playerWheelShadowMeshes: THREE.Mesh[] = [];
  private readonly playerWheelShadowSpecs: Array<{ x: number; z: number; w: number; l: number }> = [
    { x: -0.98, z: -1.32, w: 0.44, l: 0.78 },
    { x: 0.98, z: -1.32, w: 0.44, l: 0.78 },
    { x: -1.02, z: 1.24, w: 0.52, l: 0.84 },
    { x: 1.02, z: 1.24, w: 0.52, l: 0.84 },
  ];
  private readonly playerTailHaloMat: THREE.MeshBasicMaterial;
  private readonly playerTailHaloLeft: THREE.Mesh;
  private readonly playerTailHaloRight: THREE.Mesh;
  private readonly playerHeadlightGroup: THREE.Group;
  private readonly playerHeadlightPlane: THREE.Mesh;
  private readonly playerHeadlightMat: THREE.MeshBasicMaterial;
  private lastPlayerPaintHex = '';

  // Smoothed player kinematics & dynamic chase camera state
  private smoothBodyRoll = 0;
  private smoothBodyPitch = 0;
  private smoothBodyYaw = 0;
  private smoothChassisVibY = 0;
  private smoothWheelSteerRad = 0;
  private wheelSpinRad = 0;
  private camSmoothedX = 0;
  private camLateralLag = 0;
  private camSmoothedY = 1.92;
  private rushCamAirLagY = 0;
  private camSmoothedZ = -4.6;
  private camSmoothedFov = 58;
  private camSmoothedRoll = 0;
  private camLookY = 0.78;
  private garageOrbitAngle = 2.48;
  private lastCameraPhase: GamePhase = 'title';

  // Exclusive 3D Garage Showroom scene isolation & interactive turntable rig
  private readonly raceWorldGroup = new THREE.Group();
  private readonly garageShowroomGroup = new THREE.Group();
  private garageTurntableGroup: THREE.Group | null = null;
  private garageTurntableRingMat: THREE.MeshBasicMaterial | null = null;
  private garageTurntableHaloMat: THREE.MeshBasicMaterial | null = null;
  private garageTurntableAngle = 0.62;
  private garageTurntableDragVel = 0;
  private garageIsDragging = false;
  private wasShowroomMode = false;

  // Pre-allocated cel-shaded 3D fleet pools + smoothing buffer + GLB availability flags
  private readonly civilianPool: CivilianCarRig[] = [];
  private readonly truckPool: TruckBusRig[] = [];
  private readonly motoPool: MotoRig[] = [];
  private readonly rivalPool: RivalCoupeRig[] = [];
  private readonly nemesisRig: NemesisHeroRig;
  private readonly hazardPool: PooledHazard3D[] = [];
  private readonly npcSmoothPool: NpcSmoothEntry[] = [];
  private npcSmoothFrameSeq = 0;
  private hasTrafficCarGlb = false;
  private hasPoliceCarGlb = false;
  private hasTrafficTruckGlb = false;
  private hasRivalCarGlb = false;

  // Tracked resources for clean dispose()
  private readonly outlineCullGroups: OutlineCullGroup[] = [];
  private readonly disposableGeometries: THREE.BufferGeometry[] = [];
  private readonly disposableMaterials: THREE.Material[] = [];
  private readonly disposableTextures: THREE.Texture[] = [];
  private playerLoadingBadge: HTMLDivElement | null = null;
  private disposed = false;

  constructor(hostCanvas: HTMLCanvasElement, initialVehicleId: PlayableVehicleId = 'torino') {
    this.hostCanvas = hostCanvas;
    this.activePlayerVehicleId = initialVehicleId;

    const webglCanvas = document.createElement('canvas');
    webglCanvas.setAttribute('data-testid', 'game-canvas-3d');
    webglCanvas.style.position = 'absolute';
    webglCanvas.style.inset = '0';
    webglCanvas.style.width = '100%';
    webglCanvas.style.height = '100%';
    webglCanvas.style.display = 'block';
    webglCanvas.style.pointerEvents = 'none';
    webglCanvas.style.zIndex = '0';
    this.canvas = webglCanvas;

    let softwareGl = false;
    try {
      const probe =
        document.createElement('canvas').getContext('webgl2') ||
        document.createElement('canvas').getContext('webgl');
      if (probe) {
        const dbg = probe.getExtension('WEBGL_debug_renderer_info');
        const rendererStr = dbg ? String(probe.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
        softwareGl = /SwiftShader|llvmpipe|Software|Mesa/i.test(rendererStr);
      }
    } catch {
      softwareGl = false;
    }
    this.isSoftwareGl = softwareGl;

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !softwareGl,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.78;
    // Disabled real-time shadow pass; lightweight dark MeshBasicMaterial contact shadows sit under every car
    this.renderer.shadowMap.enabled = false;

    if (hostCanvas.parentElement) {
      hostCanvas.parentElement.insertBefore(this.canvas, hostCanvas);
      hostCanvas.style.zIndex = '1';
      if (getComputedStyle(hostCanvas).position === 'static') {
        hostCanvas.style.position = 'relative';
      }
    }

    const maxAniso = Math.min(8, Math.max(1, this.renderer.capabilities.getMaxAnisotropy()));
    const roadAniso = Math.min(8, Math.max(1, this.renderer.capabilities.getMaxAnisotropy()));

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(NIGHT_FOG_HEX, FOG_EXP2_DENSITY_NIGHT);
    this.scene.fog = this.fog;
    this.scene.background = new THREE.Color(NIGHT_FOG_HEX);
    this.envMapTarget = createDarkShowroomPMREM(this.renderer);
    // Keep scene.environment strictly null so garage walls, tools & floor stay high-contrast dark neon (PMREM applied ONLY to cars)
    this.scene.environment = null;

    const initW = Math.max(1, hostCanvas.clientWidth || 1280);
    const initH = Math.max(1, hostCanvas.clientHeight || 720);
    this.cssWidth = initW;
    this.cssHeight = initH;
    this.dynamicPixelRatio = this.getMaxPixelRatio();
    this.updateQualityTier();
    this.camera = new THREE.PerspectiveCamera(58, initW / initH, 0.35, 340);
    this.camera.position.set(3.6, 1.92, -4.6);
    this.camera.lookAt(0, 0.78, 0);

    // Shared cel-shading textures & base materials (polygonOffset prevents outline z-fighting)
    this.toonGradient = createToonGradientTexture();
    this.outlineMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x09090d,
        side: THREE.BackSide,
        fog: true,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      })
    );
    this.playerOutlineMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x09090d,
        side: THREE.BackSide,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      })
    );
    this.glbInkOutlineMat = this.trackMat(createInkOutlineMaterial(true, 0.015));
    this.playerGlbInkOutlineMat = this.trackMat(createInkOutlineMaterial(false, 0.015));
    this.roadTex = createRoadAsphaltTexture(roadAniso);
    this.roadArrowTex = createRoadArrowDecalTexture(roadAniso);
    this.roadRoughnessTex = createRoadRoughnessTexture(roadAniso);
    this.curbTex = createCurbZebraTexture(roadAniso);
    this.concreteWallTex = createConcreteBarrierTexture(roadAniso);
    this.guardrailTex = createGuardrailReflectiveTexture(roadAniso);
    this.terrainTex = createTerrainBandTexture(maxAniso);
    this.shadowTex = createContactShadowTexture();
    this.neonUnderglowTex = createNeonUnderglowTexture();
    this.oceanTex = createOceanSurfaceTexture(maxAniso);
    this.curveSignYellowRightFrames = [
      createCurveSignTexture(false, true, 0),
      createCurveSignTexture(false, true, 1),
      createCurveSignTexture(false, true, 2),
    ];
    this.curveSignYellowLeftFrames = [
      createCurveSignTexture(false, false, 0),
      createCurveSignTexture(false, false, 1),
      createCurveSignTexture(false, false, 2),
    ];
    this.curveSignRedRightFrames = [
      createCurveSignTexture(true, true, 0),
      createCurveSignTexture(true, true, 1),
      createCurveSignTexture(true, true, 2),
    ];
    this.curveSignRedLeftFrames = [
      createCurveSignTexture(true, false, 0),
      createCurveSignTexture(true, false, 1),
      createCurveSignTexture(true, false, 2),
    ];
    this.gantryTexC1 = createExpresswaySignTexture('c1_inner_loop', maxAniso);
    this.gantryTexShibaura = createExpresswaySignTexture('shibaura', maxAniso);
    this.gantryTexGinza = createExpresswaySignTexture('ginza', maxAniso);
    this.lowerCityGridTex = createLowerCityGridTexture(maxAniso);
    this.exitSignTex = createExitSignTexture(maxAniso);
    this.exitChevronTex = createExitChevronTexture(maxAniso);
    this.repairSignTex = createRepairBaySignTexture(maxAniso);
    this.repairPadTex = createRepairBayPadTexture(maxAniso);
    this.repairMergeTex = createRepairMergeSignTexture(maxAniso);
    this.buildingFacadeTex = createBuildingFacadeAtlasTexture(maxAniso, 0);
    this.buildingFacadeTex.repeat.set(1, 3);
    this.buildingFacadeTexB = createBuildingFacadeAtlasTexture(maxAniso, 1);
    this.buildingFacadeTexB.repeat.set(1, 3);
    this.headlightBeamTex = createHeadlightBeamTexture();
    // Single reusable procedural radial gradient texture for lamppost halos, taillight flares & asphalt reflections
    this.lampHaloTex = createLampHaloTexture();
    this.verticalNeonSignTexs = [
      createVerticalNeonSignTexture('首都高', '#22d3ee', maxAniso),
      createVerticalNeonSignTexture('C1', '#e879f9', maxAniso),
      createVerticalNeonSignTexture('銀座', '#f8fafc', maxAniso),
      createVerticalNeonSignTexture('SHIBA', '#38bdf8', maxAniso),
      createVerticalNeonSignTexture('TURBO', '#e879f9', maxAniso),
    ];

    this.worldTextures = createWorldTextureSuite(roadAniso);
    const [bldgCorp, bldgComm, bldgInd, bldgSky] = this.worldTextures.buildings;

    // 4 Distinct PBR Architectural Building Facades (map + emissiveMap + roughnessMap reacting to PMREM envMap)
    this.towerBodyMats = [
      // 0: Corporate Glass Curtain-Wall Tower (low glass roughness reflects scene envMap)
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xd0ddef,
          map: bldgCorp.map,
          emissive: 0xffffff,
          emissiveMap: bldgCorp.emissiveMap,
          emissiveIntensity: 0.92,
          roughnessMap: bldgCorp.roughnessMap,
          roughness: 1.0,
          metalness: 0.36,
          envMapIntensity: 1.25,
          fog: true,
        })
      ),
      // 1: Nocturnal Commercial / Residential Concrete Block (blinds + warm/cool apartments + lit lobby)
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xc2cfe0,
          map: bldgComm.map,
          emissive: 0xffffff,
          emissiveMap: bldgComm.emissiveMap,
          emissiveIntensity: 0.88,
          roughnessMap: bldgComm.roughnessMap,
          roughness: 1.0,
          metalness: 0.08,
          envMapIntensity: 0.45,
          fog: true,
        })
      ),
      // 2: Industrial / Retro Shuto Expressway Tower (ribbed steel + subtle vertical glowing signage)
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xbac8dc,
          map: bldgInd.map,
          emissive: 0xffffff,
          emissiveMap: bldgInd.emissiveMap,
          emissiveIntensity: 0.96,
          roughnessMap: bldgInd.roughnessMap,
          roughness: 1.0,
          metalness: 0.38,
          envMapIntensity: 0.72,
          fog: true,
        })
      ),
      // 3: High-Contrast Distant Parallax Skyscraper Facade
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xb8c8de,
          map: bldgSky.map,
          emissive: 0xffffff,
          emissiveMap: bldgSky.emissiveMap,
          emissiveIntensity: 0.86,
          roughnessMap: bldgSky.roughnessMap,
          roughness: 1.0,
          metalness: 0.22,
          envMapIntensity: 0.65,
          fog: true,
        })
      ),
    ];
    this.verticalNeonSignMats = this.verticalNeonSignTexs.map((tex) =>
      this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          map: tex,
          side: THREE.DoubleSide,
          fog: true,
        })
      )
    );
    this.windowPrimaryMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    this.windowSecondaryMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
    this.windowAccentMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xbae6fd }));
    this.rooftopBeaconMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff1e3c,
        fog: true,
      })
    );
    this.gantrySignMatA = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd8e8f8,
        map: this.worldTextures.gantrySigns.c1.map,
        emissive: 0xffffff,
        emissiveMap: this.worldTextures.gantrySigns.c1.emissiveMap,
        emissiveIntensity: 0.62,
        roughness: 0.42,
        metalness: 0.1,
        envMapIntensity: 0.4,
        fog: true,
      })
    );
    this.gantrySignMatB = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd8e8f8,
        map: this.worldTextures.gantrySigns.shibaura.map,
        emissive: 0xffffff,
        emissiveMap: this.worldTextures.gantrySigns.shibaura.emissiveMap,
        emissiveIntensity: 0.62,
        roughness: 0.42,
        metalness: 0.1,
        envMapIntensity: 0.4,
        fog: true,
      })
    );
    this.gantrySignMatC = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd8e8f8,
        map: this.worldTextures.gantrySigns.oceanDrive.map,
        emissive: 0xffffff,
        emissiveMap: this.worldTextures.gantrySigns.oceanDrive.emissiveMap,
        emissiveIntensity: 0.62,
        roughness: 0.42,
        metalness: 0.1,
        envMapIntensity: 0.4,
        fog: true,
      })
    );
    this.lampPoleMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x1e293b, gradientMap: this.toonGradient })
    );
    this.lampGlowMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf4ecd8,
        fog: true,
      })
    );
    this.lampGlowAmberMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf4c26b,
        fog: true,
      })
    );
    this.lampHaloMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.lampHaloTex,
        color: 0xefe3c8,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.lampHaloAmberMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.lampHaloTex,
        color: 0xf2be66,
        transparent: true,
        opacity: 0.30,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );

    this.sharedDarkTrimMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x1e293b, gradientMap: this.toonGradient })
    );
    this.sharedGlassMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x0f172a, gradientMap: this.toonGradient })
    );
    this.sharedWhiteReflectMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xcbd5e1 }));
    this.sharedTireMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x111827, gradientMap: this.toonGradient })
    );
    this.sharedRimMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0xd0dae6, gradientMap: this.toonGradient })
    );
    this.sharedHeadlightMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xd8d3a8 }));
    this.sharedExhaustMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x94a3b8, gradientMap: this.toonGradient })
    );
    this.sharedNitroInnerMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfdba74,
        transparent: true,
        opacity: 0.8,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.sharedRivalNitroOuterMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.sharedNemesisNitroOuterMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xe11d48,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.sharedContactShadowMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.shadowTex,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    this.sharedSignalHaloMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.lampHaloTex,
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.sharedRiderSuitMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x1f2937, gradientMap: this.toonGradient })
    );

    // Shared geometries reused across all vehicles & hazards (smooth 14-seg wheels)
    this.sharedUnitBoxGeo = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    this.sharedWheelTireGeo = this.trackGeo(new THREE.CylinderGeometry(0.38, 0.38, 0.34, 14));
    this.sharedWheelTireGeo.rotateZ(Math.PI / 2);
    this.sharedWheelRimGeo = this.trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.365, 10));
    this.sharedWheelRimGeo.rotateZ(Math.PI / 2);
    this.sharedMotoWheelGeo = this.trackGeo(new THREE.CylinderGeometry(0.36, 0.36, 0.22, 12));
    this.sharedMotoWheelGeo.rotateZ(Math.PI / 2);
    this.sharedRivalExhaustPipeGeo = this.trackGeo(new THREE.CylinderGeometry(0.068, 0.076, 0.26, 12));
    this.sharedRivalExhaustPipeGeo.rotateX(Math.PI / 2);
    this.sharedRivalExhaustRimGeo = this.trackGeo(new THREE.TorusGeometry(0.066, 0.012, 8, 12));
    this.sharedRivalExhaustGlowGeo = this.trackGeo(new THREE.CylinderGeometry(0.05, 0.032, 0.16, 10));
    this.sharedRivalExhaustGlowGeo.rotateX(Math.PI / 2);
    this.sharedRivalExhaustGlowGeo.translate(0, 0, 0.06);
    this.sharedRivalExhaustCoreGeo = this.trackGeo(new THREE.CylinderGeometry(0.032, 0.018, 0.11, 8));
    this.sharedRivalExhaustCoreGeo.rotateX(Math.PI / 2);
    this.sharedRivalExhaustCoreGeo.translate(0, 0, 0.04);
    this.sharedConeGeo = this.trackGeo(new THREE.ConeGeometry(0.32, 0.85, 6));
    this.sharedPickupGeo = this.trackGeo(new THREE.OctahedronGeometry(0.68, 0));
    this.sharedShadowGeo = this.trackGeo(new THREE.PlaneGeometry(1, 1));
    this.sharedShadowGeo.rotateX(-Math.PI / 2);
    this.sharedSignalHaloGeo = this.trackGeo(new THREE.PlaneGeometry(0.46, 0.42));
    this.sharedBrakeHaloGeo = this.trackGeo(new THREE.PlaneGeometry(2.3, 0.62));

    // Calibrated 3-point Dark Nocturnal Showroom rig (ZERO duplicate AmbientLight/FillLight):
    // 1. Soft HemisphereLight with gently lifted low ground bounce (0x222d3f) so dark wheels remain legible
    this.hemiLight = new THREE.HemisphereLight(0x7aa2d4, 0x222d3f, 0.32);
    this.scene.add(this.hemiLight);

    // 2. Front 3/4 Key DirectionalLight (intensity 0.95)
    this.dirLight = new THREE.DirectionalLight(0xfffaf2, 0.95);
    this.dirLight.position.set(-4.6, 5.8, 6.2);
    this.dirLight.target.position.set(0, 0.58, 0);
    this.dirLight.castShadow = false;
    this.scene.add(this.dirLight);
    this.scene.add(this.dirLight.target);

    // 3. Rear-upper cyan-white Rim Light (#9ce0ff, focused tightly onto turntable center — sculpts roofline & GT wing)
    this.garageRimLight = new THREE.DirectionalLight(0x9ce0ff, 2.95);
    this.garageRimLight.position.set(2.4, 5.4, -6.2);
    this.garageRimLight.target.position.set(0, 0.72, 0);
    this.garageRimLight.castShadow = false;
    this.scene.add(this.garageRimLight);
    this.scene.add(this.garageRimLight.target);

    this.initSpineZProfile();

    // Clean Deep-Navy Nocturnal SkyDome matched to FogExp2 (Super Woden GP III aesthetic)
    this.skyGroup = new THREE.Group();
    this.skyboxFallbackTex = new THREE.DataTexture(
      new Uint8Array([255, 255, 255, 255]),
      1,
      1,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    this.skyboxFallbackTex.needsUpdate = true;
    const skyDomeGeo = this.trackGeo(new THREE.SphereGeometry(280, 28, 16));
    this.skyDomeMat = this.trackMat(
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        fog: false,
        depthWrite: false,
        uniforms: {
          uHorizonColor: { value: new THREE.Color(NIGHT_FOG_HEX) },
          uMidColor: { value: new THREE.Color(0x0c1934) },
          uZenithColor: { value: new THREE.Color(0x040814) },
          uGlowColor: { value: new THREE.Color(0x284e88) },
          uSecondaryGlowColor: { value: new THREE.Color(0x6e4728) },
          uGlowDir: { value: new THREE.Vector3(0.14, 0.05, -0.99).normalize() },
          uGlowStrength: { value: 0.44 },
          uMaxLuma: { value: 0.58 },
          uStarOpacity: { value: 1.0 },
          uSkyboxTex: { value: this.skyboxFallbackTex },
          uUseSkyboxTex: { value: 0.0 },
        },
        vertexShader: `
          varying vec3 vLocalDir;
          void main() {
            vLocalDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uHorizonColor;
          uniform vec3 uMidColor;
          uniform vec3 uZenithColor;
          uniform vec3 uGlowColor;
          uniform vec3 uSecondaryGlowColor;
          uniform vec3 uGlowDir;
          uniform float uGlowStrength;
          uniform float uMaxLuma;
          uniform float uStarOpacity;
          uniform sampler2D uSkyboxTex;
          uniform float uUseSkyboxTex;
          varying vec3 vLocalDir;
          void main() {
            vec3 dir = normalize(vLocalDir);
            float h = clamp(dir.y, -0.22, 1.0);
            vec3 col;
            if (uUseSkyboxTex > 0.5) {
              vec2 skyUv = vec2(
                atan(dir.x, -dir.z) * 0.15915494 + 0.5,
                asin(clamp(dir.y, -1.0, 1.0)) * 0.318309886 + 0.5
              );
              vec3 texCol = texture2D(uSkyboxTex, skyUv).rgb;
              col = mix(texCol, uHorizonColor, smoothstep(0.08, -0.06, h) * 0.72);
            } else {
              float tLow = smoothstep(-0.02, 0.26, h);
              float tHigh = smoothstep(0.20, 0.78, h);
              col = mix(uHorizonColor, uMidColor, tLow);
              col = mix(col, uZenithColor, tHigh);
              float horizonBand = pow(1.0 - clamp(abs(h - 0.025) * 3.8, 0.0, 1.0), 2.2);
              float citySide = smoothstep(-0.25, 0.65, dir.x);
              float forwardDot = max(dot(dir, normalize(uGlowDir)), 0.0);
              float atmosLobe = pow(forwardDot, 4.5) * 0.38;
              vec3 horizGlow = mix(uGlowColor, uSecondaryGlowColor, citySide * 0.62);
              col += horizGlow * (horizonBand * 0.28 * uGlowStrength);
              col += uGlowColor * (atmosLobe * 0.18 * uGlowStrength);
              // Subtle high-altitude nocturnal stars (strictly above horizon haze, zero extra draw calls)
              if (h > 0.22 && uStarOpacity > 0.01) {
                vec2 starGrid = floor(vec2(atan(dir.x, -dir.z) * 52.0, asin(clamp(dir.y, -1.0, 1.0)) * 52.0));
                float starHash = fract(sin(dot(starGrid, vec2(127.1, 311.7))) * 43758.5453);
                float starVis = smoothstep(0.992, 0.999, starHash) * smoothstep(0.22, 0.52, h);
                col += vec3(0.76, 0.84, 0.96) * (starVis * 0.32 * uStarOpacity);
              }
              // Keep lower hemisphere seamlessly locked to exact FogExp2 horizon tone
              col = mix(col, uHorizonColor, smoothstep(0.01, -0.09, h));
              col = min(col, vec3(uMaxLuma));
            }
            gl_FragColor = vec4(col, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      })
    );
    const skyDomeMesh = new THREE.Mesh(skyDomeGeo, this.skyDomeMat);
    skyDomeMesh.frustumCulled = false;
    skyDomeMesh.renderOrder = -10;
    this.skyGroup.add(skyDomeMesh);

    const horizonGeo = this.buildHorizonSilhouetteGeometry();
    this.horizonRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: NIGHT_BG_HEX,
        side: THREE.DoubleSide,
        fog: false,
        depthWrite: false,
        transparent: true,
        opacity: 0.84,
      })
    );
    const horizonRing = new THREE.Mesh(horizonGeo, this.horizonRingMat);
    horizonRing.position.y = -11;
    horizonRing.renderOrder = -8;
    horizonRing.frustumCulled = false;
    this.horizonRingMesh = horizonRing;
    this.skyGroup.add(horizonRing);

    // Monumental Illuminated Rainbow Bridge Landmark on the Horizon (integrated with SkyDome & FogExp2)
    this.cableStayedBridgeGroup = new THREE.Group();
    this.cableStayedBridgeGroup.position.set(-18, -14, -206);
    this.cableStayedBridgeGroup.rotation.y = 0.24;
    const bridgeSteelMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x94a3b8,
        fog: false,
        transparent: true,
        opacity: 0.78,
      })
    );
    const bridgeDeckMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x334155,
        fog: false,
        transparent: true,
        opacity: 0.85,
      })
    );
    this.bridgeDeckLightsMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        fog: false,
        transparent: true,
        opacity: 0.92,
      })
    );
    this.bridgeBeaconMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf43f5e,
        fog: false,
      })
    );

    // Bridge span deck + double truss
    const deckGeo = this.trackGeo(new THREE.BoxGeometry(188, 2.4, 7.2));
    const bridgeDeck = new THREE.Mesh(deckGeo, bridgeDeckMat);
    bridgeDeck.position.set(0, 12, 0);
    bridgeDeck.renderOrder = -7;
    this.cableStayedBridgeGroup.add(bridgeDeck);

    // Twin H-pylon towers
    const pylonLegGeo = this.trackGeo(new THREE.BoxGeometry(1.7, 50, 1.7));
    const pylonCrossGeo = this.trackGeo(new THREE.BoxGeometry(2.0, 1.8, 10.5));
    const pylonBeaconGeo = this.trackGeo(new THREE.BoxGeometry(1.4, 1.4, 1.4));
    const towerXs = [-42, 42];
    for (let t = 0; t < towerXs.length; t++) {
      const tx = towerXs[t];
      const legA = new THREE.Mesh(pylonLegGeo, bridgeSteelMat);
      legA.position.set(tx, 24, -4.4);
      legA.renderOrder = -7;
      const legB = new THREE.Mesh(pylonLegGeo, bridgeSteelMat);
      legB.position.set(tx, 24, 4.4);
      legB.renderOrder = -7;
      const crossTop = new THREE.Mesh(pylonCrossGeo, bridgeSteelMat);
      crossTop.position.set(tx, 46, 0);
      crossTop.renderOrder = -7;
      const crossMid = new THREE.Mesh(pylonCrossGeo, bridgeSteelMat);
      crossMid.position.set(tx, 31, 0);
      crossMid.renderOrder = -7;
      const beacon = new THREE.Mesh(pylonBeaconGeo, this.bridgeBeaconMat);
      beacon.position.set(tx, 49.6, 0);
      beacon.renderOrder = -7;
      this.cableStayedBridgeGroup.add(legA, legB, crossTop, crossMid, beacon);
    }

    // Illuminated deck string lights (1 InstancedMesh draw call)
    const bridgeLightGeo = this.trackGeo(new THREE.BoxGeometry(1.1, 0.75, 1.1));
    const bridgeLightsMesh = new THREE.InstancedMesh(bridgeLightGeo, this.bridgeDeckLightsMat, 44);
    bridgeLightsMesh.frustumCulled = false;
    bridgeLightsMesh.renderOrder = -7;
    SCRATCH_QUAT.identity();
    SCRATCH_V3_B.set(1, 1, 1);
    for (let i = 0; i < 44; i++) {
      const bx = -90 + (i / 43) * 180;
      SCRATCH_V3_A.set(bx, 13.7, 3.6);
      SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
      bridgeLightsMesh.setMatrixAt(i, SCRATCH_MAT4);
    }
    bridgeLightsMesh.instanceMatrix.needsUpdate = true;
    this.cableStayedBridgeGroup.add(bridgeLightsMesh);

    // Pre-computed stay cables + suspension catenary via single LineSegments
    const cableCoords: number[] = [];
    const anchorOffsets = [-38, -30, -22, -14, 14, 22, 30, 38];
    for (let t = 0; t < towerXs.length; t++) {
      const tx = towerXs[t];
      for (let a = 0; a < anchorOffsets.length; a++) {
        const ax = tx + anchorOffsets[a];
        cableCoords.push(tx, 45.5, 0, ax, 13.2, 0);
      }
    }
    const catSegs = 16;
    for (let s = 0; s < catSegs; s++) {
      const u0 = s / catSegs;
      const u1 = (s + 1) / catSegs;
      const x0 = -42 + u0 * 84;
      const x1 = -42 + u1 * 84;
      const sag0 = 14.5 + 31.5 * Math.pow((u0 - 0.5) * 2, 2);
      const sag1 = 14.5 + 31.5 * Math.pow((u1 - 0.5) * 2, 2);
      cableCoords.push(x0, sag0, 0, x1, sag1, 0);
    }
    const cableGeo = this.trackGeo(new THREE.BufferGeometry());
    cableGeo.setAttribute('position', new THREE.Float32BufferAttribute(cableCoords, 3));
    const cableMat = this.trackMat(
      new THREE.LineBasicMaterial({
        color: 0xe2e8f0,
        fog: false,
        transparent: true,
        opacity: 0.62,
      })
    );
    const cableLines = new THREE.LineSegments(cableGeo, cableMat);
    cableLines.renderOrder = -7;
    this.cableStayedBridgeGroup.add(cableLines);

    this.cableStayedBridgeGroup.traverse((obj) => {
      obj.frustumCulled = false;
    });
    this.skyGroup.add(this.cableStayedBridgeGroup);
    this.scene.add(this.skyGroup);

    // Live Night PBR Asphalt (512x1024 seamless map + roughnessMap + bumpMap wired to scene PMREM envMap)
    const applyWetRoadTrackShader = (mat: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial => {
      mat.customProgramCacheKey = () => 'shuto-c1-wet-asphalt-pbr-v4';
      mat.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          'vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;',
          `vec3 wetViewDir = normalize(vViewPosition);
float wetNdotV = clamp(dot(normalize(normal), wetViewDir), 0.0, 1.0);
float wetFresnel = pow(1.0 - wetNdotV, 3.6);
float wetGloss = clamp(1.0 - roughnessFactor, 0.06, 0.78);
vec3 nightSkyBounce = vec3(0.022, 0.032, 0.056);
vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance + nightSkyBounce * (wetFresnel * wetGloss * 0.16);
outgoingLight = min(outgoingLight, vec3(0.72));`
        );
      };
      return mat;
    };

    const asphaltPbr = this.worldTextures.asphalt;
    this.roadMat = applyWetRoadTrackShader(
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xd4dce8,
          map: asphaltPbr.map,
          roughnessMap: asphaltPbr.roughnessMap,
          bumpMap: asphaltPbr.bumpMap,
          bumpScale: 0.03,
          roughness: 1.0,
          metalness: 0.06,
          envMapIntensity: 0.9,
          fog: true,
        })
      )
    );
    this.wetRoadMat = applyWetRoadTrackShader(
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xd4dce8,
          map: asphaltPbr.map,
          roughnessMap: asphaltPbr.roughnessMap,
          bumpMap: asphaltPbr.bumpMap,
          bumpScale: 0.03,
          roughness: 1.0,
          metalness: 0.06,
          envMapIntensity: 0.9,
          fog: true,
        })
      )
    );
    this.rioRoadMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd8dde6,
        map: asphaltPbr.map,
        roughnessMap: asphaltPbr.roughnessMap,
        bumpMap: asphaltPbr.bumpMap,
        bumpScale: 0.028,
        roughness: 0.62,
        metalness: 0.08,
        envMapIntensity: 0.58,
        fog: true,
      })
    );
    this.shoulderMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x161e2c,
        roughness: 0.86,
        metalness: 0.04,
        envMapIntensity: 0.25,
        fog: true,
      })
    );
    const curbPbr = this.worldTextures.curb;
    this.curbMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xdce3ee,
        map: curbPbr.map,
        roughnessMap: curbPbr.roughnessMap,
        bumpMap: curbPbr.bumpMap,
        bumpScale: 0.026,
        roughness: 1.0,
        metalness: 0.02,
        envMapIntensity: 0.26,
        fog: true,
      })
    );
    const barrierPbr = this.worldTextures.concreteBarrier;
    this.concreteWallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd0d8e6,
        map: barrierPbr.map,
        roughnessMap: barrierPbr.roughnessMap,
        bumpMap: barrierPbr.bumpMap,
        bumpScale: 0.036,
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: 0.34,
        side: THREE.DoubleSide,
        fog: true,
      })
    );
    this.wallCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xbcc8d8,
        map: barrierPbr.map,
        roughnessMap: barrierPbr.roughnessMap,
        bumpMap: barrierPbr.bumpMap,
        bumpScale: 0.028,
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: 0.34,
        side: THREE.DoubleSide,
        fog: true,
      })
    );
    const viaductPbr = this.worldTextures.viaductConcrete;
    this.viaductApronMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x8ea0b8,
        map: viaductPbr.map,
        roughnessMap: viaductPbr.roughnessMap,
        bumpMap: viaductPbr.bumpMap,
        bumpScale: 0.04,
        roughness: 1.0,
        metalness: 0.05,
        envMapIntensity: 0.28,
        side: THREE.DoubleSide,
        fog: true,
      })
    );
    const railPbr = this.worldTextures.guardrail;
    this.railMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xdce6f2,
        map: railPbr.map,
        roughnessMap: railPbr.roughnessMap,
        bumpMap: railPbr.bumpMap,
        bumpScale: 0.045,
        emissive: 0xffffff,
        emissiveMap: railPbr.emissiveMap,
        emissiveIntensity: 1.15,
        roughness: 1.0,
        metalness: 0.65,
        envMapIntensity: 1.05,
        side: THREE.DoubleSide,
        fog: true,
      })
    );
    this.terrainMat = this.trackMat(
      new THREE.MeshToonMaterial({
        color: 0x0f172a,
        map: this.terrainTex,
        gradientMap: this.toonGradient,
        fog: true,
      })
    );

    this.roadRibbon = createRibbonBundle(SPINE_COUNT, 2, this.roadMat, 0);
    this.leftShoulderRibbon = createRibbonBundle(SPINE_COUNT, 2, this.shoulderMat, 0);
    this.rightShoulderRibbon = createRibbonBundle(SPINE_COUNT, 2, this.shoulderMat, 0);
    this.leftCurbRibbon = createRibbonBundle(SPINE_COUNT, 2, this.curbMat, 5);
    this.rightCurbRibbon = createRibbonBundle(SPINE_COUNT, 2, this.curbMat, 5);
    this.leftWallBaseSlopeRibbon = createRibbonBundle(SPINE_COUNT, 2, this.concreteWallMat, 2);
    this.rightWallBaseSlopeRibbon = createRibbonBundle(SPINE_COUNT, 2, this.concreteWallMat, 2);
    this.leftWallRibbon = createRibbonBundle(SPINE_COUNT, 2, this.concreteWallMat, 1);
    this.rightWallRibbon = createRibbonBundle(SPINE_COUNT, 2, this.concreteWallMat, 1);
    this.leftWallCapRibbon = createRibbonBundle(SPINE_COUNT, 2, this.wallCapMat, 2);
    this.rightWallCapRibbon = createRibbonBundle(SPINE_COUNT, 2, this.wallCapMat, 2);
    this.leftDeckApronRibbon = createRibbonBundle(SPINE_COUNT, 2, this.viaductApronMat, 1);
    this.rightDeckApronRibbon = createRibbonBundle(SPINE_COUNT, 2, this.viaductApronMat, 1);
    this.viaductUndersideRibbon = createRibbonBundle(SPINE_COUNT, 2, this.viaductApronMat, -1);
    this.leftRailRibbon = createRibbonBundle(SPINE_COUNT, 2, this.railMat, 4);
    this.rightRailRibbon = createRibbonBundle(SPINE_COUNT, 2, this.railMat, 4);
    this.leftTerrainRibbon = createRibbonBundle(SPINE_COUNT, 2, this.terrainMat, -2);
    this.rightTerrainRibbon = createRibbonBundle(SPINE_COUNT, 2, this.terrainMat, -2);

    const oceanPbr = this.worldTextures.ocean;
    this.oceanMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xc8dff5,
        map: oceanPbr.map,
        bumpMap: oceanPbr.bumpMap,
        bumpScale: 0.08,
        roughnessMap: oceanPbr.roughnessMap,
        roughness: 1.0,
        metalness: 0.28,
        envMapIntensity: 1.05,
        fog: true,
      })
    );
    this.oceanRibbon = createRibbonBundle(SPINE_COUNT, 2, this.oceanMat, -1);
    this.oceanRibbon.mesh.visible = false;

    this.disposableGeometries.push(
      this.roadRibbon.geometry,
      this.leftShoulderRibbon.geometry,
      this.rightShoulderRibbon.geometry,
      this.leftCurbRibbon.geometry,
      this.rightCurbRibbon.geometry,
      this.leftWallBaseSlopeRibbon.geometry,
      this.rightWallBaseSlopeRibbon.geometry,
      this.leftWallRibbon.geometry,
      this.rightWallRibbon.geometry,
      this.leftWallCapRibbon.geometry,
      this.rightWallCapRibbon.geometry,
      this.leftDeckApronRibbon.geometry,
      this.rightDeckApronRibbon.geometry,
      this.viaductUndersideRibbon.geometry,
      this.leftRailRibbon.geometry,
      this.rightRailRibbon.geometry,
      this.leftTerrainRibbon.geometry,
      this.rightTerrainRibbon.geometry,
      this.oceanRibbon.geometry
    );

    this.leftTerrainRibbon.mesh.visible = false;
    this.rightTerrainRibbon.mesh.visible = false;

    // Continuous nocturnal world below the elevated viaduct (zero black abyss):
    // Right (+X & beneath viaduct): dark urban ground plane where buildings physically anchor
    const lowerCityGeo = this.trackGeo(new THREE.PlaneGeometry(460, 680));
    lowerCityGeo.rotateX(-Math.PI / 2);
    this.lowerCityMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.lowerCityGridTex,
        color: 0x8ea4c2,
        fog: true,
      })
    );
    this.lowerCityPlane = new THREE.Mesh(lowerCityGeo, this.lowerCityMat);
    this.lowerCityPlane.position.set(214, LOWER_CITY_Y, -100);
    this.lowerCityPlane.frustumCulled = false;
    this.lowerCityPlane.renderOrder = -5;

    // Left (-X coastal side): animated nocturnal Ocean Drive '86 water plane with bump ripples & envMap specular glints
    const coastalOceanGeo = this.trackGeo(new THREE.PlaneGeometry(460, 680));
    coastalOceanGeo.rotateX(-Math.PI / 2);
    this.coastalOceanMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xc8dff5,
        map: oceanPbr.map,
        bumpMap: oceanPbr.bumpMap,
        bumpScale: 0.09,
        roughnessMap: oceanPbr.roughnessMap,
        roughness: 1.0,
        metalness: 0.28,
        envMapIntensity: 1.08,
        fog: true,
      })
    );
    this.coastalOceanPlane = new THREE.Mesh(coastalOceanGeo, this.coastalOceanMat);
    this.coastalOceanPlane.position.set(-246, LOWER_CITY_Y - 0.12, -100);
    this.coastalOceanPlane.frustumCulled = false;
    this.coastalOceanPlane.renderOrder = -5;

    // Concrete coastal seawall / boardwalk coping separating the dark night ocean (-X) from urban ground (+X)
    const seawallGeo = this.trackGeo(new THREE.BoxGeometry(3.4, 1.8, 680));
    this.coastalSeawallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x7c8ea8,
        map: viaductPbr.map,
        roughnessMap: viaductPbr.roughnessMap,
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: 0.25,
        fog: true,
      })
    );
    this.coastalSeawallMesh = new THREE.Mesh(seawallGeo, this.coastalSeawallMat);
    this.coastalSeawallMesh.position.set(-16, LOWER_CITY_Y + 0.55, -100);
    this.coastalSeawallMesh.frustumCulled = false;
    this.coastalSeawallMesh.renderOrder = -4;

    const skylineGeo = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const skylineMat = this.towerBodyMats[3];
    this.distantSkylineMesh = new THREE.InstancedMesh(
      skylineGeo,
      skylineMat,
      DISTANT_SKYLINE_COUNT
    );
    this.distantSkylineMesh.frustumCulled = false;
    this.distantSkylineMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < DISTANT_SKYLINE_COUNT; i++) {
      // City side (+X) dense distant skyline; occasional far across-the-bay silhouette on coastal (-X) horizon
      const isFarBay = i % 5 === 0;
      const tier = i % 3;
      this.distantSkylineLat[i] = isFarBay
        ? -(135 + tier * 24 + ((i * 7) % 16))
        : 54 + tier * 16 + ((i * 7) % 11);
      this.distantSkylineScaleX[i] = (isFarBay ? 14 : 9.5) + (i % 4) * 2.8;
      this.distantSkylineScaleY[i] = (isFarBay ? 34 : 50) + ((i * 11) % 40);
      this.distantSkylineScaleZ[i] = (isFarBay ? 13 : 10) + ((i * 3) % 5) * 2.4;
    }

    const lowerLightGeo = this.trackGeo(new THREE.BoxGeometry(0.42, 0.24, 1.9));
    const lowerLightMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xcbd5e1 }));
    this.lowerTrafficMesh = new THREE.InstancedMesh(
      lowerLightGeo,
      lowerLightMat,
      LOWER_TRAFFIC_LIGHT_COUNT
    );
    this.lowerTrafficMesh.frustumCulled = false;
    this.lowerTrafficMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < LOWER_TRAFFIC_LIGHT_COUNT; i++) {
      // Keep lower-avenue traffic lights strictly on the urban ground plane (x >= -10 -> city side)
      const laneBand = -8 + (i % 9) * 14.0 + ((i * 13) % 5) * 1.6;
      this.lowerTrafficX[i] = laneBand;
      this.lowerTrafficZ[i] = -235 + ((i * 37) % 295);
      const isHeadlight = i % 3 !== 0;
      this.lowerTrafficSpeed[i] = isHeadlight ? 26 + (i % 5) * 6 : -(18 + (i % 4) * 5);
      SCRATCH_COLOR_A.setHex(isHeadlight ? 0xfef08a : 0xf43f5e);
      this.lowerTrafficMesh.setColorAt(i, SCRATCH_COLOR_A);
    }
    if (this.lowerTrafficMesh.instanceColor) {
      this.lowerTrafficMesh.instanceColor.needsUpdate = true;
    }

    // Crossing multi-level viaduct traffic beads (red/white sliding lights along crossing overpasses)
    const crossLightGeo = this.trackGeo(new THREE.BoxGeometry(0.38, 0.24, 1.8));
    this.crossTrafficMesh = new THREE.InstancedMesh(
      crossLightGeo,
      lowerLightMat,
      CROSS_VIADUCT_LIGHT_COUNT
    );
    this.crossTrafficMesh.frustumCulled = false;
    this.crossTrafficMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < CROSS_VIADUCT_LIGHT_COUNT; i++) {
      const isHeadlight = i % 2 === 0;
      this.crossTrafficLaneOffset[i] = isHeadlight ? -1.55 : 1.55;
      this.crossTrafficProgress[i] = -42 + ((i * 19) % 84);
      this.crossTrafficSpeed[i] = isHeadlight ? 24 + (i % 4) * 4 : -(20 + (i % 4) * 4);
      SCRATCH_COLOR_A.setHex(isHeadlight ? 0xf8fafc : 0xf43f5e);
      this.crossTrafficMesh.setColorAt(i, SCRATCH_COLOR_A);
    }
    if (this.crossTrafficMesh.instanceColor) {
      this.crossTrafficMesh.instanceColor.needsUpdate = true;
    }

    this.scene.add(
      this.lowerCityPlane,
      this.coastalOceanPlane,
      this.coastalSeawallMesh,
      this.distantSkylineMesh,
      this.lowerTrafficMesh,
      this.crossTrafficMesh,
      this.leftTerrainRibbon.mesh,
      this.rightTerrainRibbon.mesh,
      this.oceanRibbon.mesh,
      this.roadRibbon.mesh,
      this.leftShoulderRibbon.mesh,
      this.rightShoulderRibbon.mesh,
      this.leftCurbRibbon.mesh,
      this.rightCurbRibbon.mesh,
      this.leftWallBaseSlopeRibbon.mesh,
      this.rightWallBaseSlopeRibbon.mesh,
      this.leftWallRibbon.mesh,
      this.rightWallRibbon.mesh,
      this.leftWallCapRibbon.mesh,
      this.rightWallCapRibbon.mesh,
      this.leftDeckApronRibbon.mesh,
      this.rightDeckApronRibbon.mesh,
      this.viaductUndersideRibbon.mesh,
      this.leftRailRibbon.mesh,
      this.rightRailRibbon.mesh
    );

    // Instanced Guardrail Support Brackets (single InstancedMesh draw call)
    const postGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 1.02, 0.18));
    const postMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x475569, gradientMap: this.toonGradient })
    );
    this.guardrailPosts = new THREE.InstancedMesh(postGeo, postMat, GUARDRAIL_POST_POOL);
    this.guardrailPosts.frustumCulled = false;
    this.scene.add(this.guardrailPosts);

    // Instanced Orange Curve Reflectors mounted on concrete retaining walls along curves
    const reflectorGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.28, 0.44));
    const reflectorMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xf97316 }));
    this.curveReflectors = new THREE.InstancedMesh(
      reflectorGeo,
      reflectorMat,
      CURVE_REFLECTOR_POOL
    );
    this.curveReflectors.frustumCulled = false;
    this.scene.add(this.curveReflectors);

    // Seamless lane dashes & floor arrows are now baked cleanly into worldTextures.asphalt.map (zero z-fighting)
    const laneDashGeo = this.trackGeo(new THREE.PlaneGeometry(0.15, 3.6));
    laneDashGeo.rotateX(-Math.PI / 2);
    const laneDashMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xb0bccb,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        fog: true,
      })
    );
    this.laneDashMesh = new THREE.InstancedMesh(laneDashGeo, laneDashMat, LANE_DASH_POOL);
    this.laneDashMesh.frustumCulled = false;
    this.laneDashMesh.visible = false;
    this.laneDashMesh.renderOrder = 3;
    this.laneDashMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.laneDashMesh);

    const roadArrowGeo = this.trackGeo(new THREE.PlaneGeometry(1.15, 3.4));
    roadArrowGeo.rotateX(-Math.PI / 2);
    const roadArrowMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.roadArrowTex,
        color: 0xb8c4d4,
        transparent: true,
        opacity: 0.46,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
        fog: true,
      })
    );
    this.roadArrowMesh = new THREE.InstancedMesh(roadArrowGeo, roadArrowMat, ROAD_ARROW_POOL);
    this.roadArrowMesh.frustumCulled = false;
    this.roadArrowMesh.visible = false;
    this.roadArrowMesh.renderOrder = 4;
    this.roadArrowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.roadArrowMesh);

    // Instanced Reflective Road Studs (Cat's Eyes) along the 3-lane divider dashes (y = +0.026)
    const catsEyeGeo = this.trackGeo(new THREE.BoxGeometry(0.12, 0.036, 0.16));
    const catsEyeMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    this.catsEyes = new THREE.InstancedMesh(catsEyeGeo, catsEyeMat, CATS_EYE_POOL);
    this.catsEyes.frustumCulled = false;
    this.catsEyes.renderOrder = 5;
    this.catsEyes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < CATS_EYE_POOL; i++) {
      SCRATCH_COLOR_A.setHex(i % 2 === 0 ? 0xeab308 : 0xd4dde8);
      this.catsEyes.setColorAt(i, SCRATCH_COLOR_A);
    }
    if (this.catsEyes.instanceColor) {
      this.catsEyes.instanceColor.needsUpdate = true;
    }
    this.scene.add(this.catsEyes);

    // Single InstancedMesh for lamppost asphalt halos & red taillight reflections reusing lampHaloTex in AdditiveBlending
    const wetStreakGeo = this.trackGeo(new THREE.PlaneGeometry(1, 1));
    wetStreakGeo.rotateX(-Math.PI / 2);
    const wetStreakMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.lampHaloTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.32,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: true,
      })
    );
    this.wetReflectionStrips = new THREE.InstancedMesh(
      wetStreakGeo,
      wetStreakMat,
      WET_REFLECTION_POOL
    );
    this.wetReflectionStrips.frustumCulled = false;
    this.wetReflectionStrips.renderOrder = 2;
    this.wetReflectionStrips.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    SCRATCH_QUAT.identity();
    SCRATCH_V3_A.set(0, -100, 0);
    SCRATCH_V3_B.set(1, 1, 1);
    SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
    SCRATCH_COLOR_A.setHex(0xefe3c8);
    for (let i = 0; i < WET_REFLECTION_POOL; i++) {
      this.wetReflectionStrips.setMatrixAt(i, SCRATCH_MAT4);
      this.wetReflectionStrips.setColorAt(i, SCRATCH_COLOR_A);
    }
    this.wetReflectionStrips.count = 0;
    this.scene.add(this.wetReflectionStrips);

    // Kanjozoku / Osaka Loop Urban Elevated Expressway & Illuminated Tunnel containers (zero per-frame allocs)
    this.urbanSceneryGroup = new THREE.Group();
    this.scene.add(this.urbanSceneryGroup);

    this.tunnelGroup = new THREE.Group();
    this.scene.add(this.tunnelGroup);

    // Express Repair Bays container directly on scene so bays remain visible inside tunnels too
    this.repairBaysGroup = new THREE.Group();
    this.scene.add(this.repairBaysGroup);

    // Camera-anchored anime Speed Lines strictly on left & right screen edges (razor thin)
    this.speedLinesGroup = new THREE.Group();
    const speedLineGeo = this.trackGeo(new THREE.BoxGeometry(0.008, 0.008, 2.35));
    this.speedLineMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xdff3ff,
        transparent: true,
        opacity: 0.24,
        fog: false,
        depthWrite: false,
      })
    );
    for (let i = 0; i < SPEED_LINE_3D_COUNT; i++) {
      const m = new THREE.Mesh(speedLineGeo, this.speedLineMat);
      m.frustumCulled = false;
      m.visible = false;
      this.speedLineMeshes.push(m);
      this.speedLinesGroup.add(m);
    }

    // Camera-anchored translucent Slipstream Wind Lines along screen edges (VÁCUO)
    this.slipstreamLinesGroup = new THREE.Group();
    this.slipstreamLinesGroup.visible = false;
    const slipLineGeo = this.trackGeo(new THREE.BoxGeometry(0.044, 0.024, 4.6));
    this.slipstreamLineMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.56,
        fog: false,
        depthWrite: false,
      })
    );
    for (let i = 0; i < SLIPSTREAM_LINE_COUNT; i++) {
      const m = new THREE.Mesh(slipLineGeo, this.slipstreamLineMat);
      m.frustumCulled = false;
      m.visible = false;
      this.slipstreamLineMeshes.push(m);
      this.slipstreamLinesGroup.add(m);
    }

    this.camera.add(this.speedLinesGroup);
    this.camera.add(this.slipstreamLinesGroup);
    this.scene.add(this.camera);

    // 3D PULSO (Jammer EMP) expanding cel-shaded cyan shockwave ring
    this.jammerRingGroup = new THREE.Group();
    this.jammerRingGroup.visible = false;
    const outerRingGeo = this.trackGeo(new THREE.RingGeometry(0.84, 1.0, 32));
    outerRingGeo.rotateX(-Math.PI / 2);
    const innerRingGeo = this.trackGeo(new THREE.RingGeometry(0.92, 0.97, 32));
    innerRingGeo.rotateX(-Math.PI / 2);
    this.jammerRingOuterMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      })
    );
    this.jammerRingInnerMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xd8e0ea,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false,
      })
    );
    this.jammerRingGroup.add(
      new THREE.Mesh(outerRingGeo, this.jammerRingOuterMat),
      new THREE.Mesh(innerRingGeo, this.jammerRingInnerMat)
    );
    this.jammerRingGroup.position.y = 0.22;
    this.scene.add(this.jammerRingGroup);

    // Build Auto Modellista 3D Player Car container (GLB-only; red procedural fallback permanently removed)
    this.playerRoot = new THREE.Group();
    this.chassisGroup = new THREE.Group();
    this.playerProceduralGroup = new THREE.Group();
    this.playerProceduralGroup.visible = false;
    this.playerGlbGroup = new THREE.Group();
    this.playerGlbGroup.visible = false;
    this.playerGlbWheelsGroup = new THREE.Group();
    this.playerGlbWheelsGroup.visible = false;
    this.chassisGroup.add(this.playerGlbGroup);
    this.playerRoot.add(this.chassisGroup, this.playerGlbWheelsGroup);

    this.playerPaintMat = this.applyVehicleRimShader(
      this.trackMat(
        new THREE.MeshToonMaterial({
          color: 0xe11d2a,
          gradientMap: this.toonGradient,
          fog: false,
        })
      ),
      true
    );
    this.playerTaillightMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xb91c1c,
        fog: false,
      })
    );
    this.playerBrakeHaloMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.lampHaloTex,
        color: 0xff2442,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      })
    );
    this.playerNitroOuterMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        vertexColors: true,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
        fog: false,
      })
    );
    this.playerNitroMidMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        vertexColors: true,
        transparent: true,
        opacity: 0.44,
        depthWrite: false,
        fog: false,
      })
    );
    this.playerShadowMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.shadowTex,
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        fog: false,
      })
    );
    this.playerShadowMesh = new THREE.Mesh(this.sharedShadowGeo, this.playerShadowMat);
    this.playerShadowMesh.scale.set(this.playerShadowBaseW, 1, this.playerShadowBaseL);
    this.playerShadowMesh.position.y = 0.02;
    this.playerShadowMesh.renderOrder = 1;
    this.playerShadowMesh.visible = false;
    this.playerRoot.add(this.playerShadowMesh);

    // 4 individual elliptical tire contact AO patches (grounding each rubber patch in garage & on track)
    this.playerWheelShadowMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.shadowTex,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        fog: false,
      })
    );
    for (let i = 0; i < 4; i++) {
      const spec = this.playerWheelShadowSpecs[i];
      const wheelShadow = new THREE.Mesh(this.sharedShadowGeo, this.playerWheelShadowMat);
      wheelShadow.position.set(spec.x, 0.012, spec.z);
      wheelShadow.scale.set(spec.w, 1, spec.l);
      wheelShadow.renderOrder = 2;
      wheelShadow.visible = false;
      this.playerWheelShadowMeshes.push(wheelShadow);
      this.playerRoot.add(wheelShadow);
    }

    // Dual discrete additive taillight halos anchored directly to the left & right rear taillight corners on chassisGroup
    const tailHaloGeo = this.trackGeo(new THREE.PlaneGeometry(0.68, 0.44));
    this.playerTailHaloMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.lampHaloTex,
        color: 0xff2b45,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      })
    );
    this.playerTailHaloLeft = new THREE.Mesh(tailHaloGeo, this.playerTailHaloMat);
    this.playerTailHaloRight = new THREE.Mesh(tailHaloGeo, this.playerTailHaloMat);
    this.playerTailHaloLeft.position.set(-0.68, 0.68, 2.08);
    this.playerTailHaloRight.position.set(0.68, 0.68, 2.08);
    this.playerTailHaloLeft.renderOrder = 3;
    this.playerTailHaloRight.renderOrder = 3;
    this.playerTailHaloLeft.visible = false;
    this.playerTailHaloRight.visible = false;
    this.chassisGroup.add(this.playerTailHaloLeft, this.playerTailHaloRight);

    // Single horizontal additive headlight beam quad extending strictly forward from z = 0 (front bumper) to z = -19.5 (-Z)
    this.playerHeadlightGroup = new THREE.Group();
    const beamHalfW = 3.6;
    const beamLen = 19.5;
    const headlightPlaneGeo = this.trackGeo(new THREE.BufferGeometry());
    headlightPlaneGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([
          -beamHalfW, 0, 0,
           beamHalfW, 0, 0,
           beamHalfW, 0, -beamLen,
          -beamHalfW, 0, 0,
           beamHalfW, 0, -beamLen,
          -beamHalfW, 0, -beamLen,
        ]),
        3
      )
    );
    headlightPlaneGeo.setAttribute(
      'normal',
      new THREE.BufferAttribute(
        new Float32Array([
          0, 1, 0,
          0, 1, 0,
          0, 1, 0,
          0, 1, 0,
          0, 1, 0,
          0, 1, 0,
        ]),
        3
      )
    );
    headlightPlaneGeo.setAttribute(
      'uv',
      new THREE.BufferAttribute(
        new Float32Array([
          0, 0,
          1, 0,
          1, 1,
          0, 0,
          1, 1,
          0, 1,
        ]),
        2
      )
    );
    this.playerHeadlightMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.headlightBeamTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.44,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: true,
      })
    );
    this.playerHeadlightPlane = new THREE.Mesh(headlightPlaneGeo, this.playerHeadlightMat);
    this.playerHeadlightPlane.position.set(0, 0.03, -2.26);
    this.playerHeadlightPlane.rotation.set(0, 0, 0);
    this.playerHeadlightPlane.renderOrder = 2;
    this.playerHeadlightGroup.add(this.playerHeadlightPlane);
    this.playerRoot.add(this.playerHeadlightGroup);

    this.playerNitroGroup = new THREE.Group();
    this.playerBackfireGlowMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.lampHaloTex,
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.66,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      })
    );
    this.playerBrakeHaloMesh = new THREE.Mesh(this.sharedBrakeHaloGeo, this.playerBrakeHaloMat);
    this.buildPlayerCarModel();
    this.scene.add(this.playerRoot);

    // Build dedicated pre-allocated cel-shaded 3D fleet pools (zero per-frame allocs)
    this.initCivilianPool();
    this.initTruckPool();
    this.initMotoPool();
    this.initRivalPool();
    this.nemesisRig = this.buildNemesisHeroRig();
    this.initHazardPool();

    // Stage 3: Build pre-allocated 3D biome scenery, crossing viaducts, tunnel segments, side exits, express repair bays, curve-sign, weather & anime VFX pools
    this.initBiomePropPools();
    this.initCrossViaductPool();
    this.initTunnelSegmentPool();
    this.initUrbanExitPool();
    this.initRepairBayPool();
    this.initCurveSignPool();
    this.initAnimeVfxPools();
    this.initWeatherVfxPools();
    for (let i = 0; i < NPC_SMOOTH_POOL_SIZE; i++) {
      this.npcSmoothPool.push({
        id: 0,
        roadOffsetX: 0,
        aheadMeters: 0,
        yawRad: 0,
        rollRad: 0,
        pitchRad: 0,
        lastFrame: -99,
      });
    }

    // Isolate all race-track/sky/scenery/fleet/hazard/VFX roots inside raceWorldGroup so Garage Showroom hides the track 100%
    const initialSceneChildren = this.scene.children.slice();
    for (let i = 0; i < initialSceneChildren.length; i++) {
      const child = initialSceneChildren[i];
      if (
        child === this.camera ||
        child === this.hemiLight ||
        child === this.dirLight ||
        child === this.dirLight.target ||
        child === this.garageRimLight ||
        child === this.garageRimLight.target ||
        child === this.playerRoot
      ) {
        continue;
      }
      this.raceWorldGroup.add(child);
    }
    this.rioScenery = new RioScenery3D(SPINE_COUNT);
    this.rioScenery.setVisible(false);
    this.raceWorldGroup.add(this.rioScenery.root);
    this.scene.add(this.raceWorldGroup);
    this.garageShowroomGroup.visible = false;
    this.scene.add(this.garageShowroomGroup);
    this.initGarageShowroom(maxAniso);

    // Mount selected procedural 3D player vehicle instantaneously (zero external GLB / DRACOLoader)
    this.registerAllOutlineCullGroups();
    this.initFpsDebugBadge();
    this.initMangaSpeedLinesOverlay();
    this.preloadAiTextures();
    this.mountPlayerVehicleModel(this.activePlayerVehicleId);

    this.resize(initW, initH);
  }

  private applyVehicleRimShader<T extends THREE.MeshToonMaterial | THREE.MeshStandardMaterial>(
    mat: T,
    isPlayer: boolean
  ): T {
    const rimUniforms = isPlayer ? this.playerRimUniforms : this.npcRimUniforms;
    const isStandard = (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial === true;
    mat.customProgramCacheKey = () =>
      isStandard ? 'auto-modellista-std-rim-v3' : 'auto-modellista-rim-v2';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uRimColor = rimUniforms.uRimColor;
      shader.uniforms.uRimStrength = rimUniforms.uRimStrength;
      shader.uniforms.uNitroRimBoost = rimUniforms.uNitroRimBoost;
      shader.uniforms.uNitroRimColor = rimUniforms.uNitroRimColor;

      const targetLine = isStandard
        ? 'vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;'
        : 'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;';
      const baseLitExpr = isStandard
        ? 'totalDiffuse + totalSpecular'
        : 'reflectedLight.directDiffuse + reflectedLight.indirectDiffuse';

      shader.fragmentShader = shader.fragmentShader
        .replace(
          'uniform float opacity;',
          `uniform float opacity;
uniform vec3 uRimColor;
uniform float uRimStrength;
uniform float uNitroRimBoost;
uniform vec3 uNitroRimColor;`
        )
        .replace(
          targetLine,
          `vec3 rimBaseLit = ${baseLitExpr};
vec3 rimViewDir = normalize(vViewPosition);
float rimNdotV = clamp(dot(normalize(normal), rimViewDir), 0.0, 1.0);
float rimBand = smoothstep(0.46, 0.86, 1.0 - rimNdotV);
float rimBaseLuma = dot(rimBaseLit, vec3(0.299, 0.587, 0.114));
float rimBrightClamp = 1.0 - smoothstep(0.50, 0.92, rimBaseLuma) * 0.76;
vec3 rimTint = mix(uRimColor, uNitroRimColor, clamp(uNitroRimBoost, 0.0, 1.0) * 0.75);
float baseRim = clamp(uRimStrength, 0.0, 0.35);
float totalRim = clamp(baseRim + clamp(uNitroRimBoost, 0.0, 1.0) * (0.50 - baseRim), 0.0, 0.50);
float rimAmt = rimBand * totalRim * rimBrightClamp;
vec3 outgoingLight = clamp(rimBaseLit + rimTint * rimAmt, vec3(0.0), vec3(0.92)) + totalEmissiveRadiance;`
        );
    };
    return mat;
  }

  private clampLoadedTextureMaxSize(tex: THREE.Texture, maxDim = 1024): boolean {
    try {
      const img = tex.image as
        | { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number }
        | undefined;
      const srcW = img?.naturalWidth || img?.width || 0;
      const srcH = img?.naturalHeight || img?.height || 0;
      if (srcW <= 0 || srcH <= 0) return false;
      if (srcW > maxDim || srcH > maxDim) {
        const scale = maxDim / Math.max(srcW, srcH);
        const targetW = Math.max(1, Math.round(srcW * scale));
        const targetH = Math.max(1, Math.round(srcH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return false;
        ctx.drawImage(img as CanvasImageSource, 0, 0, targetW, targetH);
        tex.image = canvas;
      }
      return true;
    } catch {
      return false;
    }
  }

  private preloadAiTextures(): void {
    const skyUrl = resolveBaseAssetUrl(AI_TEXTURES.skyboxUrl);
    if (skyUrl) {
      SHARED_TEXTURE_LOADER.load(
        skyUrl,
        (tex) => {
          if (this.disposed || !this.clampLoadedTextureMaxSize(tex, 1024)) {
            tex.dispose();
            return;
          }
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 2;
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          tex.needsUpdate = true;
          this.disposableTextures.push(tex);
          this.hasLoadedSkyboxTex = true;
          this.skyDomeMat.uniforms.uSkyboxTex.value = tex;
          if (!this.lastFogTrackId || !isRioCircuitTrack(this.lastFogTrackId)) {
            this.skyDomeMat.uniforms.uUseSkyboxTex.value = 1.0;
          }
        },
        undefined,
        () => {}
      );
    }

    // Procedural PBR asphalt & 4 architectural building facades stay authoritative (never overwritten by external flat textures)
  }

  private hidePlayerLoadingBadge(): void {
    if (!this.playerLoadingBadge) return;
    if (this.playerLoadingBadge.parentElement) {
      this.playerLoadingBadge.parentElement.removeChild(this.playerLoadingBadge);
    }
    this.playerLoadingBadge = null;
  }

  private initFpsDebugBadge(): void {
    if (this.disposed || this.fpsDebugBadge || !this.hostCanvas.parentElement) return;
    let showDebug = false;
    try {
      if (typeof window !== 'undefined' && window.location) {
        showDebug = new URLSearchParams(window.location.search).get('debug') === '1';
      }
    } catch {
      showDebug = false;
    }
    if (!showDebug) return;

    const badge = document.createElement('div');
    badge.setAttribute('data-testid', 'fps-debug-meter');
    badge.textContent = `60 FPS · ${this.dynamicPixelRatio.toFixed(2)}x · T${this.qualityTier}`;
    badge.style.position = 'absolute';
    badge.style.bottom = 'max(8px, env(safe-area-inset-bottom))';
    badge.style.left = '8px';
    badge.style.zIndex = '60';
    badge.style.pointerEvents = 'none';
    badge.style.padding = '3px 6px';
    badge.style.borderRadius = '3px';
    badge.style.background = 'rgba(6, 10, 20, 0.72)';
    badge.style.border = '1px solid rgba(148, 163, 184, 0.25)';
    badge.style.color = '#cbd5e1';
    badge.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
    badge.style.fontSize = '10px';
    badge.style.fontWeight = '600';
    badge.style.letterSpacing = '0.04em';
    badge.style.lineHeight = '1.1';
    this.hostCanvas.parentElement.appendChild(badge);
    this.fpsDebugBadge = badge;
  }

  private disposeFpsDebugBadge(): void {
    if (!this.fpsDebugBadge) return;
    if (this.fpsDebugBadge.parentElement) {
      this.fpsDebugBadge.parentElement.removeChild(this.fpsDebugBadge);
    }
    this.fpsDebugBadge = null;
  }

  private initMangaSpeedLinesOverlay(): void {
    if (this.disposed || this.mangaSpeedLinesOverlay || !this.hostCanvas.parentElement) return;
    const overlay = document.createElement('div');
    overlay.setAttribute('data-testid', 'manga-speed-lines');
    overlay.style.position = 'absolute';
    overlay.style.inset = '0';
    overlay.style.width = '100%';
    overlay.style.height = '100%';
    overlay.style.pointerEvents = 'none';
    overlay.style.overflow = 'hidden';
    overlay.style.zIndex = '0';
    overlay.style.opacity = '0';
    overlay.style.willChange = 'opacity, transform';

    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('viewBox', '0 0 360 640');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.style.width = '100%';
    svg.style.height = '100%';
    svg.style.display = 'block';

    // Razor-thin (1px-2px) radial manga speed lines concentrated near the outer screen edges
    const cx = 180;
    const cy = 315;
    const lineCount = 54;
    for (let i = 0; i < lineCount; i++) {
      const angle = (i / lineCount) * Math.PI * 2 + (i % 3) * 0.015;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      // Keep top/bottom center & car corridor completely clear
      if (Math.abs(cosA) < 0.34) continue;
      const innerR = 204 + (i % 5) * 11;
      const outerR = 445;

      const x0 = cx + cosA * innerR;
      const y0 = cy + sinA * innerR * 1.44;
      const x1 = cx + cosA * outerR;
      const y1 = cy + sinA * outerR * 1.44;

      const line = document.createElementNS(svgNs, 'line');
      line.setAttribute('x1', x0.toFixed(1));
      line.setAttribute('y1', y0.toFixed(1));
      line.setAttribute('x2', x1.toFixed(1));
      line.setAttribute('y2', y1.toFixed(1));
      line.setAttribute('stroke', i % 4 === 0 ? '#bae6fd' : '#f1f5f9');
      line.setAttribute('stroke-width', i % 3 === 0 ? '1.8' : '1.1');
      line.setAttribute('stroke-opacity', i % 2 === 0 ? '0.82' : '0.52');
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('vector-effect', 'non-scaling-stroke');
      svg.appendChild(line);
    }

    overlay.appendChild(svg);
    this.hostCanvas.parentElement.insertBefore(overlay, this.hostCanvas);
    this.mangaSpeedLinesOverlay = overlay;
  }

  private disposeMangaSpeedLinesOverlay(): void {
    if (!this.mangaSpeedLinesOverlay) return;
    if (this.mangaSpeedLinesOverlay.parentElement) {
      this.mangaSpeedLinesOverlay.parentElement.removeChild(this.mangaSpeedLinesOverlay);
    }
    this.mangaSpeedLinesOverlay = null;
  }

  public getPlayerVehicle(): PlayableVehicleId {
    return this.activePlayerVehicleId;
  }

  public isPlayerModelReady(): boolean {
    return this.playerModelSettled;
  }

  public waitForPlayerModel(): Promise<void> {
    return this.playerModelReadyPromise;
  }

  private mountPlayerVehicleModel(vehicleId: PlayableVehicleId): boolean {
    if (this.disposed) return false;

    const prevBuilt = this.activeBuiltCar;
    let built: BuiltCarModel | null = null;
    try {
      built = createStylizedCarModel(
        vehicleId,
        this.toonGradient,
        this.playerGlbInkOutlineMat
      );
    } catch (err) {
      console.error(`[renderer3d] Failed to build vehicle "${vehicleId}":`, err);
      if (!prevBuilt && vehicleId !== 'torino') {
        try {
          built = createStylizedCarModel(
            'torino',
            this.toonGradient,
            this.playerGlbInkOutlineMat
          );
          this.activePlayerVehicleId = 'torino';
        } catch (fallbackErr) {
          console.error('[renderer3d] Fallback vehicle build failed:', fallbackErr);
          built = null;
        }
      }
    }

    if (!built) {
      this.playerModelSettled = true;
      this.playerModelReadyPromise = Promise.resolve();
      this.hidePlayerLoadingBadge();
      return false;
    }

    this.playerGlbGroup.clear();
    this.playerGlbWheelsGroup.clear();
    this.playerProceduralGroup.clear();
    this.playerProceduralGroup.visible = false;

    if (prevBuilt) {
      prevBuilt.dispose();
    }
    this.activeBuiltCar = built;

    // Apply dark studio PMREM envMap EXCLUSIVELY to car materials (never to garage walls/floor)
    const applyCarEnvMap = (root: THREE.Object3D): void => {
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (let i = 0; i < mats.length; i++) {
          const m = mats[i];
          if (m instanceof THREE.MeshStandardMaterial) {
            m.envMap = this.envMapTarget.texture;
            m.needsUpdate = true;
          }
        }
      });
    };
    applyCarEnvMap(built.bodyGroup);
    applyCarEnvMap(built.wheelsGroup);

    // Mount sculpted chassis on chassisGroup (suspension pitch/roll/squat) & grounded wheels on playerRoot
    this.playerGlbGroup.add(built.bodyGroup);
    this.playerGlbWheelsGroup.add(built.wheelsGroup);

    this.playerGlbFrontSteerPivots.length = 0;
    for (let i = 0; i < built.frontSteerPivots.length; i++) {
      this.playerGlbFrontSteerPivots.push(built.frontSteerPivots[i]);
    }
    this.playerGlbWheelSpinPivots.length = 0;
    for (let i = 0; i < built.wheelSpinPivots.length; i++) {
      this.playerGlbWheelSpinPivots.push(built.wheelSpinPivots[i]);
    }
    this.playerGlbWheelRadius = built.wheelRadius;
    this.playerGlbRearHalfTrack = built.rearHalfTrack;
    this.playerGlbRearAxleZ = built.rearAxleZ;

    // Fit soft radial contact shadow (y = 0.02) tightly beneath chassis bounds
    const b = built.bounds;
    this.playerShadowBaseW = THREE.MathUtils.clamp(b.width * 1.18, 1.95, 2.75);
    this.playerShadowBaseL = THREE.MathUtils.clamp(b.length * 1.12, 3.9, 5.2);
    this.playerShadowMesh.scale.set(this.playerShadowBaseW, 1, this.playerShadowBaseL);
    this.playerShadowMesh.position.set(0, 0.02, (b.minZ + b.maxZ) * 0.5);

    // Fit 4 elliptical tire contact AO shadows directly beneath each tire's ground patch
    for (let i = 0; i < this.playerWheelShadowMeshes.length; i++) {
      const wf = built.wheelFootprints[i];
      const mesh = this.playerWheelShadowMeshes[i];
      if (!wf) {
        mesh.visible = false;
        continue;
      }
      const w = THREE.MathUtils.clamp(wf.width * 1.42, 0.36, 0.68);
      const l = THREE.MathUtils.clamp(wf.radius * 2.18, 0.64, 1.02);
      this.playerWheelShadowSpecs[i] = { x: wf.x, z: wf.z, w, l };
      mesh.position.set(wf.x, 0.012, wf.z);
      mesh.scale.set(w, 1, l);
      mesh.visible = true;
    }

    // Anchor warm-white headlight beam quad flush at the front bumper (z = b.minZ - 0.04) projecting strictly into -Z
    this.playerHeadlightPlane.position.set(0, 0.03, b.minZ - 0.04);
    this.playerHeadlightPlane.rotation.set(0, 0, 0);

    // Anchor 2 discrete red additive halos directly on this car's left & right taillights
    const leftTail = built.taillightAnchors[0];
    const rightTail = built.taillightAnchors[1];
    this.playerTailHaloLeft.position.set(leftTail.x, leftTail.y, leftTail.z);
    this.playerTailHaloRight.position.set(rightTail.x, rightTail.y, rightTail.z);

    // Position single or dual blue/orange Nitro exhaust flame clusters at this car's exact tailpipes
    this.playerNitroGroup.position.set(0, 0, 0);
    this.playerNitroGroup.rotation.set(0, 0, 0);
    for (let i = 0; i < this.playerNitroExhaustGroups.length; i++) {
      const exhaustGroup = this.playerNitroExhaustGroups[i];
      const anchor = built.exhaustAnchors[i];
      if (anchor) {
        exhaustGroup.visible = true;
        exhaustGroup.position.set(anchor.x, anchor.y, anchor.z);
      } else {
        exhaustGroup.visible = false;
      }
    }

    this.hasPlayerGlb = true;
    this.playerModelSettled = true;
    this.playerModelReadyPromise = Promise.resolve();
    this.playerRoot.visible = true;
    this.chassisGroup.visible = true;
    this.playerBrakeHaloMesh.visible = false;
    this.playerBrakeHaloMat.opacity = 0;
    this.playerGlbGroup.visible = true;
    this.playerGlbWheelsGroup.visible = true;
    this.playerShadowMesh.visible = true;
    this.playerTailHaloLeft.visible = true;
    this.playerTailHaloRight.visible = true;
    this.hidePlayerLoadingBadge();
    return true;
  }

  public setPlayerVehicle(vehicleId: PlayableVehicleId): Promise<void> {
    const prevId = this.activePlayerVehicleId;
    this.activePlayerVehicleId = vehicleId;
    try {
      const ok = this.mountPlayerVehicleModel(vehicleId);
      if (!ok && this.activeBuiltCar) {
        this.activePlayerVehicleId = prevId;
      }
    } catch (err) {
      console.error(`[renderer3d] Failed to switch vehicle to "${vehicleId}":`, err);
      if (this.activeBuiltCar) {
        this.activePlayerVehicleId = prevId;
      }
    }
    return this.playerModelReadyPromise;
  }

  public rotateShowroomBy(deltaRad: number): void {
    if (!Number.isFinite(deltaRad)) return;
    this.garageTurntableAngle += deltaRad;
    this.garageTurntableDragVel = THREE.MathUtils.clamp(deltaRad * 26, -4.8, 4.8);
  }

  public setShowroomDragging(dragging: boolean): void {
    this.garageIsDragging = dragging;
  }

  private getShowroomCameraTargets(): { camY: number; camZ: number; lookY: number; fov: number } {
    const safeAspect = THREE.MathUtils.clamp(this.camera.aspect || 16 / 9, 1.15, 2.55);
    const oldFov = 42;
    const fov = 35;
    // Telephoto automotive lens compensation: keeps identical screen framing while removing wide-angle nose/fender distortion
    const fovDistFactor =
      Math.tan(THREE.MathUtils.degToRad(oldFov * 0.5)) /
      Math.tan(THREE.MathUtils.degToRad(fov * 0.5));
    // Pull slightly back on narrower landscape viewports so side HUD panels never cover the car
    const aspectScale = safeAspect < 1.68 ? 1.68 / safeAspect : 1.0;
    const wideScale = safeAspect > 2.05 ? 1.0 + (safeAspect - 2.05) * 0.12 : 1.0;
    const distScale = aspectScale * wideScale;
    const lookY = 0.54;
    const baseCamY = 2.08 * Math.pow(distScale, 0.58);
    const baseCamZ = 6.45 * distScale;
    return {
      camY: lookY + (baseCamY - lookY) * fovDistFactor,
      camZ: baseCamZ * fovDistFactor,
      lookY,
      fov,
    };
  }

  private initGarageShowroom(maxAniso: number): void {
    const showroom = this.garageShowroomGroup;
    const floorY = -0.08;

    // Procedural showroom textures (tracked for clean dispose)
    const turntableDeckTex = createTurntableDeckTexture(maxAniso);
    const turntableRoughnessTex = createTurntableRoughnessTexture(maxAniso);
    const turntableHaloTex = createTurntableHaloTexture();
    const spotlightConeTex = createSpotlightConeTexture();
    const showroomBacklightTex = createShowroomBacklightTexture();
    this.disposableTextures.push(
      turntableDeckTex,
      turntableRoughnessTex,
      turntableHaloTex,
      spotlightConeTex,
      showroomBacklightTex
    );

    // 1. Enclosed Workshop Floor (matte concrete roughness 0.86 outside turntable — ZERO cyan-white glare under cones!)
    const floorGeo = this.trackGeo(new THREE.PlaneGeometry(28, 28));
    floorGeo.rotateX(-Math.PI / 2);
    const garageFloorPbr = this.worldTextures.garageFloor;
    const floorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x8da0b8,
        map: garageFloorPbr.map,
        bumpMap: garageFloorPbr.bumpMap,
        bumpScale: 0.016,
        roughness: 0.86,
        metalness: 0.05,
        envMapIntensity: 0.0,
      })
    );
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.position.set(0, floorY, 0);
    showroom.add(floorMesh);

    // 2. Enclosed Nocturnal Workshop Shell (Corrugated PBR Metal Walls, Ceiling, Steel Columns, Rolling Bay Door)
    const garageWallPbr = this.worldTextures.garageWall;
    const wallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x64768f,
        map: garageWallPbr.map,
        roughnessMap: garageWallPbr.roughnessMap,
        bumpMap: garageWallPbr.bumpMap,
        bumpScale: 0.048,
        roughness: 1.0,
        metalness: 0.36,
        envMapIntensity: 0.0,
      })
    );
    const wallLowerMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x141b29,
        roughness: 0.72,
        metalness: 0.24,
        envMapIntensity: 0.0,
      })
    );
    const girderMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1a2335,
        roughness: 0.56,
        metalness: 0.42,
        envMapIntensity: 0.0,
      })
    );
    const ceilingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x090d16,
      })
    );
    const wallStripeMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x164e63,
      })
    );
    const ceilingStripMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.32,
      })
    );

    const roomHalfW = 11.4;
    const roomHalfD = 9.4;
    const frontWallZ = 12.6;
    const roomDepth = roomHalfD + frontWallZ;
    const roomMidZ = (frontWallZ - roomHalfD) * 0.5;
    const roomH = 7.4;

    const fbWallGeo = this.trackGeo(new THREE.PlaneGeometry(roomHalfW * 2, roomH));
    const backWall = new THREE.Mesh(fbWallGeo, wallMat);
    backWall.position.set(0, floorY + roomH * 0.5, -roomHalfD);
    showroom.add(backWall);

    const frontWall = new THREE.Mesh(fbWallGeo, wallMat);
    frontWall.rotation.y = Math.PI;
    frontWall.position.set(0, floorY + roomH * 0.5, frontWallZ);
    showroom.add(frontWall);

    const lrWallGeo = this.trackGeo(new THREE.PlaneGeometry(roomDepth, roomH));
    const leftWall = new THREE.Mesh(lrWallGeo, wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-roomHalfW, floorY + roomH * 0.5, roomMidZ);
    showroom.add(leftWall);

    const rightWall = new THREE.Mesh(lrWallGeo, wallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(roomHalfW, floorY + roomH * 0.5, roomMidZ);
    showroom.add(rightWall);

    const roofGeo = this.trackGeo(new THREE.PlaneGeometry(roomHalfW * 2, roomDepth));
    roofGeo.rotateX(Math.PI / 2);
    const roofMesh = new THREE.Mesh(roofGeo, ceilingMat);
    roofMesh.position.set(0, floorY + roomH, roomMidZ);
    showroom.add(roofMesh);

    // Lower wainscot band + dim technical cyan wall trim along back & side walls
    const backDado = new THREE.Mesh(this.sharedUnitBoxGeo, wallLowerMat);
    backDado.scale.set(roomHalfW * 2, 1.55, 0.14);
    backDado.position.set(0, floorY + 0.775, -roomHalfD + 0.08);
    showroom.add(backDado);

    const backTrim = new THREE.Mesh(this.sharedUnitBoxGeo, wallStripeMat);
    backTrim.scale.set(roomHalfW * 2, 0.06, 0.18);
    backTrim.position.set(0, floorY + 1.58, -roomHalfD + 0.1);
    showroom.add(backTrim);

    // Recessed corrugated rolling garage bay door centered on back wall
    const shutterFrameMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x172030, gradientMap: this.toonGradient })
    );
    const shutterFrame = new THREE.Mesh(this.sharedUnitBoxGeo, shutterFrameMat);
    shutterFrame.scale.set(7.4, 4.3, 0.18);
    shutterFrame.position.set(0, floorY + 2.15, -roomHalfD + 0.12);
    showroom.add(shutterFrame);

    const slatMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x0e1421 }));
    for (let s = 0; s < 10; s++) {
      const slat = new THREE.Mesh(this.sharedUnitBoxGeo, slatMat);
      slat.scale.set(6.95, 0.06, 0.06);
      slat.position.set(0, floorY + 0.42 + s * 0.39, -roomHalfD + 0.22);
      showroom.add(slat);
    }

    // Subtle radial dark-cyan studio backlight halo behind turntable for dark-car figure-ground separation
    const backlightGeo = this.trackGeo(new THREE.PlaneGeometry(13.6, 6.4));
    const backlightMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: showroomBacklightTex,
        color: 0x22c8e8,
        transparent: true,
        opacity: 0.48,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      })
    );
    const backlightMesh = new THREE.Mesh(backlightGeo, backlightMat);
    backlightMesh.position.set(0, floorY + 2.35, -roomHalfD + 0.34);
    showroom.add(backlightMesh);

    // Structural steel workshop pillars & overhead roof trusses
    const pillarXs = [-9.6, -5.2, 5.2, 9.6];
    for (let i = 0; i < pillarXs.length; i++) {
      const col = new THREE.Mesh(this.sharedUnitBoxGeo, girderMat);
      col.scale.set(0.46, roomH, 0.52);
      col.position.set(pillarXs[i], floorY + roomH * 0.5, -roomHalfD + 0.28);
      showroom.add(col);
    }
    const sidePillarZs = [-5.5, 0, 5.5];
    for (let i = 0; i < sidePillarZs.length; i++) {
      const lCol = new THREE.Mesh(this.sharedUnitBoxGeo, girderMat);
      lCol.scale.set(0.5, roomH, 0.46);
      lCol.position.set(-roomHalfW + 0.28, floorY + roomH * 0.5, sidePillarZs[i]);
      showroom.add(lCol);

      const rCol = new THREE.Mesh(this.sharedUnitBoxGeo, girderMat);
      rCol.scale.set(0.5, roomH, 0.46);
      rCol.position.set(roomHalfW - 0.28, floorY + roomH * 0.5, sidePillarZs[i]);
      showroom.add(rCol);
    }

    // Overhead dark steel trusses + subtle cyan LED light bars
    const trussZs = [-5.4, 0, 5.0];
    for (let i = 0; i < trussZs.length; i++) {
      const beam = new THREE.Mesh(this.sharedUnitBoxGeo, girderMat);
      beam.scale.set(roomHalfW * 2, 0.32, 0.34);
      beam.position.set(0, floorY + roomH - 0.45, trussZs[i]);
      showroom.add(beam);

      const ledBar = new THREE.Mesh(this.sharedUnitBoxGeo, ceilingStripMat);
      ledBar.scale.set(6.8, 0.04, 0.08);
      ledBar.position.set(0, floorY + roomH - 0.63, trussZs[i]);
      showroom.add(ledBar);
    }

    // 3. Central Rotating Turntable (top surface flush at y = 0.00 so player tires sit natively at y = 0)
    const turntableGroup = new THREE.Group();
    turntableGroup.position.set(0, 0, 0);
    this.garageTurntableGroup = turntableGroup;
    showroom.add(turntableGroup);

    const deckSideMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.62,
        metalness: 0.35,
      })
    );
    const deckTopMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xb2c2d6,
        map: turntableDeckTex,
        roughnessMap: turntableRoughnessTex,
        roughness: 1.0, // roughnessMap encodes exact 0.28..0.62 circular brushed / dark garage asphalt variation
        metalness: 0.12,
        envMapIntensity: 0.0,
      })
    );
    const plinthGeo = this.trackGeo(new THREE.CylinderGeometry(2.94, 3.08, 0.08, 48));
    const plinthMesh = new THREE.Mesh(plinthGeo, [deckSideMat, deckTopMat, deckSideMat]);
    plinthMesh.position.set(0, -0.04, 0);
    turntableGroup.add(plinthMesh);

    // Glowing cyan perimeter ring on turntable bevel + inner accent hairline
    const cyanRingGeo = this.trackGeo(new THREE.TorusGeometry(3.04, 0.042, 10, 56));
    cyanRingGeo.rotateX(Math.PI / 2);
    const cyanRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
      })
    );
    this.garageTurntableRingMat = cyanRingMat;
    const cyanRingMesh = new THREE.Mesh(cyanRingGeo, cyanRingMat);
    cyanRingMesh.position.set(0, -0.015, 0);
    turntableGroup.add(cyanRingMesh);

    const innerRingGeo = this.trackGeo(new THREE.TorusGeometry(2.68, 0.014, 6, 48));
    innerRingGeo.rotateX(Math.PI / 2);
    const innerRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x0ea5e9,
        transparent: true,
        opacity: 0.72,
      })
    );
    const innerRingMesh = new THREE.Mesh(innerRingGeo, innerRingMat);
    innerRingMesh.position.set(0, 0.003, 0);
    turntableGroup.add(innerRingMesh);

    // Soft additive cyan floor halo around turntable perimeter (zero PointLight)
    const haloGeo = this.trackGeo(new THREE.PlaneGeometry(7.7, 7.7));
    haloGeo.rotateX(-Math.PI / 2);
    const haloMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: turntableHaloTex,
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.44,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.garageTurntableHaloMat = haloMat;
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    haloMesh.position.set(0, floorY + 0.008, 0);
    showroom.add(haloMesh);

    // 4. Four Corner Spotlights with Soft Volumetric Cones Converging on the Car (Zero Floor Glare)
    const lampHousingGeo = this.trackGeo(new THREE.CylinderGeometry(0.16, 0.25, 0.44, 12));
    lampHousingGeo.rotateX(Math.PI / 2);
    const lampHousingMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x1e293b, gradientMap: this.toonGradient })
    );
    const lampLensGeo = this.trackGeo(new THREE.CircleGeometry(0.21, 12));
    const lampLensMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xe0f2fe }));

    // Open-ended cone extending along +Z from lamp aperture (z = 0.2) toward car; fades cleanly to 0 before floor
    const coneLen = 7.25;
    const coneGeo = this.trackGeo(new THREE.CylinderGeometry(0.18, 1.72, coneLen, 18, 1, true));
    coneGeo.translate(0, -coneLen * 0.5, 0);
    coneGeo.rotateX(-Math.PI / 2);
    const coneMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: spotlightConeTex,
        color: 0xcbeeff,
        transparent: true,
        opacity: 0.125,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );

    const spotCorners: Array<[number, number, number]> = [
      [-5.6, 4.75, 4.9],
      [5.6, 4.75, 4.9],
      [-5.6, 4.75, -4.9],
      [5.6, 4.75, -4.9],
    ];
    for (let i = 0; i < spotCorners.length; i++) {
      const [sx, sy, sz] = spotCorners[i];
      // Vertical steel mounting stem from ceiling truss down to spotlight fixture
      const stemH = floorY + roomH - sy;
      const stem = new THREE.Mesh(this.sharedUnitBoxGeo, girderMat);
      stem.scale.set(0.1, stemH, 0.1);
      stem.position.set(sx, sy + stemH * 0.5, sz);
      showroom.add(stem);

      const rig = new THREE.Group();
      rig.position.set(sx, sy, sz);
      rig.lookAt(0, 0.72, 0);

      const housing = new THREE.Mesh(lampHousingGeo, lampHousingMat);
      rig.add(housing);

      const lens = new THREE.Mesh(lampLensGeo, lampLensMat);
      lens.position.set(0, 0, 0.225);
      rig.add(lens);

      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.set(0, 0, 0.21);
      rig.add(cone);

      showroom.add(rig);
    }

    // 5. Workshop Perimeter Props (Muted/Darkened ~25% + Soft Ground Contact Shadows so the Car Owns Focus)
    const addPropContactShadow = (x: number, z: number, scaleX: number, scaleZ: number, rotY = 0) => {
      const shadow = new THREE.Mesh(this.sharedShadowGeo, this.sharedContactShadowMat);
      shadow.position.set(x, floorY + 0.008, z);
      shadow.scale.set(scaleX, 1, scaleZ);
      shadow.rotation.y = rotY;
      showroom.add(shadow);
    };

    // 5a. Tire Stacks
    const tirePropGeo = this.trackGeo(new THREE.TorusGeometry(0.36, 0.15, 8, 16));
    tirePropGeo.rotateX(Math.PI / 2);
    const tirePropMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x131720, gradientMap: this.toonGradient })
    );
    const tireRimPropGeo = this.trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.18, 10));
    const tireStacks: Array<{ x: number; z: number; count: number }> = [
      { x: -4.95, z: -4.55, count: 4 },
      { x: -5.65, z: -3.85, count: 2 },
      { x: 5.2, z: -4.35, count: 3 },
      { x: 6.1, z: -2.1, count: 2 },
      { x: -6.3, z: -1.8, count: 3 },
    ];
    for (let i = 0; i < tireStacks.length; i++) {
      const st = tireStacks[i];
      addPropContactShadow(st.x, st.z, 1.28, 1.28);
      for (let t = 0; t < st.count; t++) {
        const y = floorY + 0.15 + t * 0.285;
        const jitterX = (t % 2 === 0 ? 1 : -1) * 0.025 * t;
        const tire = new THREE.Mesh(tirePropGeo, tirePropMat);
        tire.position.set(st.x + jitterX, y, st.z);
        showroom.add(tire);
        if (t === st.count - 1) {
          const innerRim = new THREE.Mesh(tireRimPropGeo, this.sharedDarkTrimMat);
          innerRim.position.set(st.x + jitterX, y, st.z);
          showroom.add(innerRim);
        }
      }
    }

    // 5b. Muted Racing Cones with Subdued Reflective Collar
    const coneBaseGeo = this.trackGeo(new THREE.BoxGeometry(0.42, 0.05, 0.42));
    const coneBodyGeo = this.trackGeo(new THREE.ConeGeometry(0.165, 0.56, 10));
    const coneStripeGeo = this.trackGeo(new THREE.CylinderGeometry(0.088, 0.125, 0.13, 10));
    const coneOrangeMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x9e5428, gradientMap: this.toonGradient })
    );
    const coneStripeMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xa6b2c2 }));
    const coneCoords: Array<[number, number]> = [
      [-4.15, 2.25],
      [4.25, 2.05],
      [-4.95, -2.6],
      [4.65, -3.2],
      [3.75, -5.05],
    ];
    for (let i = 0; i < coneCoords.length; i++) {
      const [cx, cz] = coneCoords[i];
      addPropContactShadow(cx, cz, 0.74, 0.74);

      const coneGroup = new THREE.Group();
      coneGroup.position.set(cx, floorY, cz);

      const base = new THREE.Mesh(coneBaseGeo, this.sharedDarkTrimMat);
      base.position.y = 0.025;
      coneGroup.add(base);

      const body = new THREE.Mesh(coneBodyGeo, coneOrangeMat);
      body.position.y = 0.31;
      coneGroup.add(body);

      const stripe = new THREE.Mesh(coneStripeGeo, coneStripeMat);
      stripe.position.y = 0.36;
      coneGroup.add(stripe);

      showroom.add(coneGroup);
    }

    // 5c. Muted Deep-Crimson Mechanic Rolling Toolboxes / Cabinets
    const toolboxRedMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x872b2e, gradientMap: this.toonGradient })
    );
    const toolboxHandleMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x8792a3, gradientMap: this.toonGradient })
    );
    const addToolbox = (tx: number, tz: number, rotY: number) => {
      addPropContactShadow(tx, tz, 1.68, 1.06, rotY);

      const boxGroup = new THREE.Group();
      boxGroup.position.set(tx, floorY, tz);
      boxGroup.rotation.y = rotY;

      // Main red cabinet chassis
      const body = new THREE.Mesh(this.sharedUnitBoxGeo, toolboxRedMat);
      body.scale.set(1.22, 1.02, 0.64);
      body.position.set(0, 0.58, 0);
      boxGroup.add(body);

      // Black rubber top tray & side push handle
      const topMat = new THREE.Mesh(this.sharedUnitBoxGeo, this.sharedDarkTrimMat);
      topMat.scale.set(1.26, 0.06, 0.68);
      topMat.position.set(0, 1.11, 0);
      boxGroup.add(topMat);

      const sideBar = new THREE.Mesh(this.sharedUnitBoxGeo, toolboxHandleMat);
      sideBar.scale.set(0.08, 0.06, 0.52);
      sideBar.position.set(0.67, 0.98, 0);
      boxGroup.add(sideBar);

      // 4 silver drawer strips on front face
      for (let d = 0; d < 4; d++) {
        const drawer = new THREE.Mesh(this.sharedUnitBoxGeo, toolboxHandleMat);
        drawer.scale.set(1.06, 0.045, 0.04);
        drawer.position.set(0, 0.28 + d * 0.21, 0.325);
        boxGroup.add(drawer);
      }

      // 4 dark caster wheels underneath
      const wheelOffsets: Array<[number, number]> = [
        [-0.48, -0.22],
        [0.48, -0.22],
        [-0.48, 0.22],
        [0.48, 0.22],
      ];
      for (let w = 0; w < wheelOffsets.length; w++) {
        const caster = new THREE.Mesh(this.sharedUnitBoxGeo, this.sharedDarkTrimMat);
        caster.scale.set(0.1, 0.09, 0.1);
        caster.position.set(wheelOffsets[w][0], 0.045, wheelOffsets[w][1]);
        boxGroup.add(caster);
      }

      showroom.add(boxGroup);
    };
    addToolbox(-4.35, -5.85, 0.36);
    addToolbox(4.85, -5.65, -0.44);

    // 5d. Muted Steel-Blue Garage Jack Stands (Cavaletes)
    const jackBaseGeo = this.trackGeo(new THREE.ConeGeometry(0.23, 0.36, 4));
    jackBaseGeo.rotateY(Math.PI / 4);
    const jackBaseMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x294b7a, gradientMap: this.toonGradient })
    );
    const jackCoords: Array<[number, number]> = [
      [-3.75, -3.55],
      [-3.18, -3.95],
      [3.92, -3.85],
      [4.42, -3.35],
    ];
    for (let i = 0; i < jackCoords.length; i++) {
      const [jx, jz] = jackCoords[i];
      addPropContactShadow(jx, jz, 0.72, 0.72);

      const jackGroup = new THREE.Group();
      jackGroup.position.set(jx, floorY, jz);

      const pyramid = new THREE.Mesh(jackBaseGeo, jackBaseMat);
      pyramid.position.y = 0.18;
      jackGroup.add(pyramid);

      const post = new THREE.Mesh(this.sharedUnitBoxGeo, toolboxHandleMat);
      post.scale.set(0.06, 0.22, 0.06);
      post.position.y = 0.42;
      jackGroup.add(post);

      const saddle = new THREE.Mesh(this.sharedUnitBoxGeo, this.sharedDarkTrimMat);
      saddle.scale.set(0.18, 0.045, 0.1);
      saddle.position.y = 0.53;
      jackGroup.add(saddle);

      showroom.add(jackGroup);
    }
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.disposableGeometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.disposableMaterials.push(mat);
    return mat;
  }

  private initSpineZProfile(): void {
    for (let i = 0; i < SPINE_BEHIND_STEPS; i++) {
      const stepsBehind = SPINE_BEHIND_STEPS - i;
      this.spineZ[i] = stepsBehind * 2.2;
    }
    this.spineZ[PLAYER_SPINE_IDX] = 0;
    let z = 0;
    for (let i = 1; i <= SPINE_AHEAD_STEPS; i++) {
      const t = i / SPINE_AHEAD_STEPS;
      const step = 1.65 + t * t * 4.45;
      z -= step;
      this.spineZ[PLAYER_SPINE_IDX + i] = z;
    }
  }

  private buildHorizonSilhouetteGeometry(): THREE.BufferGeometry {
    const segs = 48;
    const radius = 250;
    const positions = new Float32Array((segs + 1) * 2 * 3);
    const indices = new Uint16Array(segs * 6);

    for (let i = 0; i <= segs; i++) {
      const angle = (i / segs) * Math.PI * 2;
      const cx = Math.cos(angle) * radius;
      const cz = Math.sin(angle) * radius;
      const ridge =
        10 +
        Math.abs(Math.sin(angle * 7.0)) * 18 +
        Math.abs(Math.cos(angle * 13.0 + 0.8)) * 11 +
        (i % 5 === 0 ? 8 : 0);

      const bIdx = i * 2 * 3;
      positions[bIdx] = cx;
      positions[bIdx + 1] = -24;
      positions[bIdx + 2] = cz;

      const tIdx = (i * 2 + 1) * 3;
      positions[tIdx] = cx;
      positions[tIdx + 1] = ridge;
      positions[tIdx + 2] = cz;
    }

    let ptr = 0;
    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices[ptr++] = a;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = b;
      indices[ptr++] = d;
      indices[ptr++] = c;
    }

    const geo = this.trackGeo(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    return geo;
  }

  private addCelPart(
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    outlineScaleX = 1.055,
    outlineScaleY = 1.08,
    outlineScaleZ = 1.045,
    rotX = 0,
    rotY = 0,
    rotZ = 0,
    outlineMatOverride?: THREE.MeshBasicMaterial
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    if (rotX !== 0 || rotY !== 0 || rotZ !== 0) {
      mesh.rotation.set(rotX, rotY, rotZ);
    }
    parent.add(mesh);

    const outline = new THREE.Mesh(geo, outlineMatOverride ?? this.outlineMat);
    outline.position.set(x, y, z);
    if (rotX !== 0 || rotY !== 0 || rotZ !== 0) {
      outline.rotation.set(rotX, rotY, rotZ);
    }
    outline.scale.set(outlineScaleX, outlineScaleY, outlineScaleZ);
    outline.userData.isCelOutline = true;
    parent.add(outline);

    return mesh;
  }

  private addCelScaledBox(
    parent: THREE.Object3D,
    mat: THREE.Material,
    sx: number,
    sy: number,
    sz: number,
    x: number,
    y: number,
    z: number,
    outlinePad = 0.045,
    rotX = 0,
    outlineMatOverride?: THREE.MeshBasicMaterial
  ): { mesh: THREE.Mesh; outline: THREE.Mesh } {
    const mesh = new THREE.Mesh(this.sharedUnitBoxGeo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    if (rotX !== 0) mesh.rotation.x = rotX;
    parent.add(mesh);

    // Proportional clamped outline pad so thin trims/wings never expand into heavy black blocks
    const padX = Math.max(sx * 0.014, Math.min(outlinePad, sx * 0.22));
    const padY = Math.max(sy * 0.014, Math.min(outlinePad, sy * 0.22));
    const padZ = Math.max(sz * 0.014, Math.min(outlinePad, sz * 0.22));
    const outline = new THREE.Mesh(this.sharedUnitBoxGeo, outlineMatOverride ?? this.outlineMat);
    outline.position.set(x, y, z);
    outline.scale.set(sx + padX, sy + padY, sz + padZ);
    if (rotX !== 0) outline.rotation.x = rotX;
    outline.userData.isCelOutline = true;
    parent.add(outline);

    return { mesh, outline };
  }

  private addStaticWheel(
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    scale = 1,
    outlineScale = 1.045,
    matOverrides?: {
      tireMat?: THREE.Material;
      rimMat?: THREE.Material;
      outlineMat?: THREE.MeshBasicMaterial;
    }
  ): void {
    const tire = new THREE.Mesh(this.sharedWheelTireGeo, matOverrides?.tireMat ?? this.sharedTireMat);
    tire.position.set(x, y, z);
    tire.scale.set(scale, scale, scale);
    parent.add(tire);

    const outline = new THREE.Mesh(
      this.sharedWheelTireGeo,
      matOverrides?.outlineMat ?? this.outlineMat
    );
    outline.position.set(x, y, z);
    outline.scale.set(scale * outlineScale, scale * outlineScale, scale * outlineScale);
    outline.userData.isCelOutline = true;
    parent.add(outline);

    const rim = new THREE.Mesh(this.sharedWheelRimGeo, matOverrides?.rimMat ?? this.sharedRimMat);
    rim.position.set(x, y, z);
    rim.scale.set(scale, scale, scale);
    parent.add(rim);
  }

  private addCenteredCelGeo(
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    outlineScaleX = 1.03,
    outlineScaleY = 1.032,
    outlineScaleZ = 1.028,
    posX = 0,
    posY = 0,
    posZ = 0,
    rotX = 0,
    rotY = 0,
    rotZ = 0,
    outlineMatOverride?: THREE.MeshBasicMaterial
  ): THREE.Mesh {
    geo.computeBoundingBox();
    let cx = 0;
    let cy = 0;
    let cz = 0;
    if (geo.boundingBox) {
      cx = (geo.boundingBox.min.x + geo.boundingBox.max.x) * 0.5;
      cy = (geo.boundingBox.min.y + geo.boundingBox.max.y) * 0.5;
      cz = (geo.boundingBox.min.z + geo.boundingBox.max.z) * 0.5;
      geo.translate(-cx, -cy, -cz);
    }

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(posX + cx, posY + cy, posZ + cz);
    if (rotX !== 0 || rotY !== 0 || rotZ !== 0) {
      mesh.rotation.set(rotX, rotY, rotZ);
    }
    parent.add(mesh);

    const outline = new THREE.Mesh(geo, outlineMatOverride ?? this.outlineMat);
    outline.position.set(posX + cx, posY + cy, posZ + cz);
    if (rotX !== 0 || rotY !== 0 || rotZ !== 0) {
      outline.rotation.set(rotX, rotY, rotZ);
    }
    outline.scale.set(outlineScaleX, outlineScaleY, outlineScaleZ);
    outline.userData.isCelOutline = true;
    parent.add(outline);

    return mesh;
  }

  // ==================== PLAYER 3D NITRO EXHAUST FLAME RIG (BLUE / ORANGE) ====================

  private buildPlayerCarModel(): void {
    this.playerProceduralGroup.clear();
    this.playerProceduralGroup.visible = false;
    this.playerBrakeHaloMesh.visible = false;
    this.playerBrakeHaloMat.opacity = 0;

    const playerNitroInnerMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      })
    );

    // Layered blue + orange Nitro & shift exhaust flame cones (anchored tightly to each vehicle's real exhaust tips)
    const applyFlameGradient = (
      geo: THREE.BufferGeometry,
      len: number,
      baseR: number,
      baseG: number,
      baseB: number,
      tipR: number,
      tipG: number,
      tipB: number
    ): void => {
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const colors = new Float32Array(pos.count * 3);
      for (let v = 0; v < pos.count; v++) {
        const t = THREE.MathUtils.clamp(pos.getZ(v) / len, 0, 1);
        const blend = t * t * (3 - 2 * t);
        colors[v * 3] = baseR + (tipR - baseR) * blend;
        colors[v * 3 + 1] = baseG + (tipG - baseG) * blend;
        colors[v * 3 + 2] = baseB + (tipB - baseB) * blend;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    };

    const playerNitroOuterGeo = this.trackGeo(new THREE.ConeGeometry(0.105, 0.72, 10));
    playerNitroOuterGeo.rotateX(Math.PI / 2);
    playerNitroOuterGeo.translate(0, 0, 0.36);
    // Electric blue base -> vivid fiery orange tip
    applyFlameGradient(playerNitroOuterGeo, 0.72, 0.16, 0.68, 1.0, 1.0, 0.44, 0.08);

    const playerNitroMidGeo = this.trackGeo(new THREE.ConeGeometry(0.072, 0.52, 10));
    playerNitroMidGeo.rotateX(Math.PI / 2);
    playerNitroMidGeo.translate(0, 0, 0.26);
    // Bright cyan-blue core -> warm amber-orange tail
    applyFlameGradient(playerNitroMidGeo, 0.52, 0.42, 0.86, 1.0, 1.0, 0.68, 0.16);

    const playerNitroInnerGeo = this.trackGeo(new THREE.ConeGeometry(0.042, 0.30, 8));
    playerNitroInnerGeo.rotateX(Math.PI / 2);
    playerNitroInnerGeo.translate(0, 0, 0.15);

    const backfireGlowGeo = this.trackGeo(new THREE.PlaneGeometry(0.58, 0.58));

    this.playerNitroGroup.rotation.order = 'YXZ';
    this.playerNitroExhaustGroups.length = 0;
    this.playerNitroOuterMeshes.length = 0;
    this.playerNitroMidMeshes.length = 0;
    this.playerNitroInnerMeshes.length = 0;
    this.playerBackfireGlowMeshes.length = 0;

    // Pre-allocate 2 exhaust flame clusters (1 shown for single-pipe cars, 2 shown for dual-exhaust cars)
    for (let e = 0; e < 2; e++) {
      const exGroup = new THREE.Group();
      const outerFlame = new THREE.Mesh(playerNitroOuterGeo, this.playerNitroOuterMat);
      const midFlame = new THREE.Mesh(playerNitroMidGeo, this.playerNitroMidMat);
      const innerFlame = new THREE.Mesh(playerNitroInnerGeo, playerNitroInnerMat);
      const glowMesh = new THREE.Mesh(backfireGlowGeo, this.playerBackfireGlowMat);
      glowMesh.position.set(0, 0, 0.14);
      glowMesh.renderOrder = 4;

      exGroup.add(outerFlame, midFlame, innerFlame, glowMesh);
      this.playerNitroGroup.add(exGroup);
      this.playerNitroExhaustGroups.push(exGroup);
      this.playerNitroOuterMeshes.push(outerFlame);
      this.playerNitroMidMeshes.push(midFlame);
      this.playerNitroInnerMeshes.push(innerFlame);
      this.playerBackfireGlowMeshes.push(glowMesh);
    }

    this.playerNitroGroup.visible = false;
    this.chassisGroup.add(this.playerNitroGroup);

    // Prevent accidental culling on any part of the player rig
    this.playerRoot.traverse((obj) => {
      obj.frustumCulled = false;
    });
  }

  // ==================== STAGE 2 CEL-SHADED 3D FLEET POOLS ====================

  private initCivilianPool(): void {
    const npcGlassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0b1628,
        roughness: 0.08,
        metalness: 0.78,
        envMapIntensity: 1.5,
        fog: true,
      })
    );
    const npcTrimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x161b24,
        roughness: 0.78,
        metalness: 0.14,
        envMapIntensity: 0.5,
        fog: true,
      })
    );
    const npcEdgeMat = this.trackMat(
      new THREE.LineBasicMaterial({
        color: 0x0b0f19,
        transparent: true,
        opacity: 0.45,
        fog: true,
      })
    );
    const policeLiveryTex = createPoliceLiveryTexture();
    this.disposableTextures.push(policeLiveryTex);
    const policeBodyMat = this.applyVehicleRimShader(
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: policeLiveryTex,
          roughness: 0.24,
          metalness: 0.28,
          envMapIntensity: 1.25,
        })
      ),
      false
    );

    const dummyHullMats = {
      paint: npcTrimMat,
      glass: npcGlassMat,
      trim: npcTrimMat,
      accent: npcTrimMat,
    };
    const hatchHull = createNpcSculptedHullGeometry('hatch', dummyHullMats);
    this.trackGeo(hatchHull.geometry);
    this.trackGeo(hatchHull.edgesGeometry);
    const sedanHull = createNpcSculptedHullGeometry('sedan', dummyHullMats);
    this.trackGeo(sedanHull.geometry);
    this.trackGeo(sedanHull.edgesGeometry);

    // Sculpted wheel arch liners (half-cylinders, zero BoxGeometry)
    const wheelArchGeo = this.trackGeo(
      new THREE.CylinderGeometry(0.41, 0.41, 0.34, 10, 1, false, 0, Math.PI)
    );
    wheelArchGeo.rotateZ(Math.PI * 0.5);

    // Chamfered ExtrudeGeometry light lenses & aerodynamic police lightbar parts
    const makeLensGeo = (w: number, h: number, d: number): THREE.BufferGeometry => {
      const hw = w * 0.5;
      const hh = h * 0.5;
      const shape = new THREE.Shape();
      shape.moveTo(-hw, -hh);
      shape.lineTo(hw, -hh);
      shape.lineTo(hw * 0.92, hh);
      shape.lineTo(-hw * 0.92, hh);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: d,
        bevelEnabled: true,
        bevelSize: 0.008,
        bevelThickness: 0.008,
        bevelSegments: 1,
      });
      geo.translate(0, 0, -d * 0.5);
      geo.computeVertexNormals();
      return this.trackGeo(geo);
    };
    const headlightLensGeo = makeLensGeo(0.38, 0.11, 0.035);
    const taillightLensGeo = makeLensGeo(0.46, 0.12, 0.038);
    const signalLensGeo = makeLensGeo(0.2, 0.12, 0.04);
    const sirenBaseGeo = makeLensGeo(1.06, 0.045, 0.22);
    const sirenWingGeo = makeLensGeo(0.42, 0.08, 0.18);
    const sirenCenterGeo = makeLensGeo(0.14, 0.08, 0.18);

    // Tubular front pushbar geometries for police cruisers (zero BoxGeometry)
    const pushUprightGeo = this.trackGeo(new THREE.CylinderGeometry(0.032, 0.038, 0.34, 8));
    const pushCrossGeo = this.trackGeo(new THREE.CylinderGeometry(0.028, 0.028, 1.06, 8));
    pushCrossGeo.rotateZ(Math.PI * 0.5);

    const wellCoords: Array<[number, number]> = [
      [-0.84, -1.22],
      [0.84, -1.22],
      [-0.84, 1.24],
      [0.84, 1.24],
    ];

    for (let i = 0; i < CIVILIAN_POOL_SIZE; i++) {
      const root = new THREE.Group();
      root.visible = false;
      const bodyPivot = new THREE.Group();
      root.add(bodyPivot);
      const proceduralGroup = new THREE.Group();
      const glbGroup = new THREE.Group();
      glbGroup.visible = false;
      const policeGlbGroup = new THREE.Group();
      policeGlbGroup.visible = false;
      bodyPivot.add(proceduralGroup, glbGroup, policeGlbGroup);

      const bodyMat = this.applyVehicleRimShader(
        this.trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xfacc15,
            roughness: 0.24,
            metalness: 0.34,
            envMapIntensity: 1.25,
          })
        ),
        false
      );
      const taillightMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xb91c1c,
        })
      );
      const brakeHaloMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          map: this.lampHaloTex,
          color: 0xff2442,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      const signalLeftMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x451a03 }));
      const signalRightMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x451a03 }));
      const sirenRedMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xff4a5c,
        })
      );
      const sirenBlueMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x4cc9ff,
        })
      );

      const civMaterials: THREE.Material[] = [bodyMat, npcGlassMat, npcTrimMat, bodyMat];
      const sedanPoliceMaterials: THREE.Material[] = [
        policeBodyMat,
        npcGlassMat,
        npcTrimMat,
        policeBodyMat,
      ];

      // 1. Sculpted Compact/Hatchback silhouette (continuous lofted hull + integrated glass + thin crease lines)
      const hatchGroup = new THREE.Group();
      const hatchMesh = new THREE.Mesh(hatchHull.geometry, civMaterials);
      const hatchEdges = new THREE.LineSegments(hatchHull.edgesGeometry, npcEdgeMat);
      hatchGroup.add(hatchMesh, hatchEdges);

      const hHeadL = new THREE.Mesh(headlightLensGeo, this.sharedHeadlightMat);
      hHeadL.position.set(-0.56, 0.50, -1.945);
      const hHeadR = new THREE.Mesh(headlightLensGeo, this.sharedHeadlightMat);
      hHeadR.position.set(0.56, 0.50, -1.945);
      const hTailL = new THREE.Mesh(taillightLensGeo, taillightMat);
      hTailL.position.set(-0.46, 0.60, 1.945);
      const hTailR = new THREE.Mesh(taillightLensGeo, taillightMat);
      hTailR.position.set(0.46, 0.60, 1.945);
      const hSigL = new THREE.Mesh(signalLensGeo, signalLeftMat);
      hSigL.position.set(-0.76, 0.60, 1.94);
      const hSigR = new THREE.Mesh(signalLensGeo, signalRightMat);
      hSigR.position.set(0.76, 0.60, 1.94);
      hatchGroup.add(hHeadL, hHeadR, hTailL, hTailR, hSigL, hSigR);
      proceduralGroup.add(hatchGroup);

      // 2. Sculpted Sedan / Police Interceptor silhouette (continuous lofted 3-box hull + integrated glass)
      const sedanGroup = new THREE.Group();
      const sedanMesh = new THREE.Mesh(sedanHull.geometry, civMaterials);
      const sedanEdges = new THREE.LineSegments(sedanHull.edgesGeometry, npcEdgeMat);
      sedanGroup.add(sedanMesh, sedanEdges);

      const sHeadL = new THREE.Mesh(headlightLensGeo, this.sharedHeadlightMat);
      sHeadL.position.set(-0.58, 0.50, -2.065);
      const sHeadR = new THREE.Mesh(headlightLensGeo, this.sharedHeadlightMat);
      sHeadR.position.set(0.58, 0.50, -2.065);
      const sTailL = new THREE.Mesh(taillightLensGeo, taillightMat);
      sTailL.position.set(-0.48, 0.60, 2.065);
      const sTailR = new THREE.Mesh(taillightLensGeo, taillightMat);
      sTailR.position.set(0.48, 0.60, 2.065);
      const sSigL = new THREE.Mesh(signalLensGeo, signalLeftMat);
      sSigL.position.set(-0.78, 0.60, 2.06);
      const sSigR = new THREE.Mesh(signalLensGeo, signalRightMat);
      sSigR.position.set(0.78, 0.60, 2.06);
      sedanGroup.add(sHeadL, sHeadR, sTailL, sTailR, sSigL, sSigR);
      sedanGroup.visible = false;
      proceduralGroup.add(sedanGroup);

      // Sleek tubular front pushbar (visible only on Police Interceptors)
      const policePushBar = new THREE.Group();
      const upL = new THREE.Mesh(pushUprightGeo, npcTrimMat);
      upL.position.set(-0.38, 0.42, -2.12);
      const upR = new THREE.Mesh(pushUprightGeo, npcTrimMat);
      upR.position.set(0.38, 0.42, -2.12);
      const barTop = new THREE.Mesh(pushCrossGeo, npcTrimMat);
      barTop.position.set(0, 0.52, -2.13);
      const barBot = new THREE.Mesh(pushCrossGeo, npcTrimMat);
      barBot.position.set(0, 0.34, -2.13);
      policePushBar.add(upL, upR, barTop, barBot);
      policePushBar.visible = false;
      proceduralGroup.add(policePushBar);

      // Dark wheel well arch liners so tires sit recessed cleanly
      for (let w = 0; w < wellCoords.length; w++) {
        const well = new THREE.Mesh(wheelArchGeo, npcTrimMat);
        well.position.set(wellCoords[w][0], 0.36, wellCoords[w][1]);
        proceduralGroup.add(well);
      }

      const brakeHaloMesh = new THREE.Mesh(this.sharedBrakeHaloGeo, brakeHaloMat);
      brakeHaloMesh.scale.set(0.84, 0.78, 1);
      brakeHaloMesh.position.set(0, 0.60, 2.13);
      brakeHaloMesh.visible = false;
      bodyPivot.add(brakeHaloMesh);

      const signalLeftHalo = new THREE.Mesh(this.sharedSignalHaloGeo, this.sharedSignalHaloMat);
      signalLeftHalo.position.set(-0.82, 0.60, 2.14);
      signalLeftHalo.visible = false;
      bodyPivot.add(signalLeftHalo);

      const signalRightHalo = new THREE.Mesh(this.sharedSignalHaloGeo, this.sharedSignalHaloMat);
      signalRightHalo.position.set(0.82, 0.60, 2.14);
      signalRightHalo.visible = false;
      bodyPivot.add(signalRightHalo);

      // Aerodynamic low-profile roof lightbar for police interceptors
      const sirenGroup = new THREE.Group();
      const sBase = new THREE.Mesh(sirenBaseGeo, npcTrimMat);
      sBase.position.set(0, 1.30, 0.16);
      const sRed = new THREE.Mesh(sirenWingGeo, sirenRedMat);
      sRed.position.set(-0.28, 1.355, 0.16);
      const sMid = new THREE.Mesh(sirenCenterGeo, this.sharedWhiteReflectMat);
      sMid.position.set(0, 1.355, 0.16);
      const sBlue = new THREE.Mesh(sirenWingGeo, sirenBlueMat);
      sBlue.position.set(0.28, 1.355, 0.16);
      sirenGroup.add(sBase, sRed, sMid, sBlue);
      sirenGroup.visible = false;
      bodyPivot.add(sirenGroup);

      // 4 grounded wheels touching y = 0 cleanly (radius = 0.38 * 0.95 = 0.361)
      this.addStaticWheel(proceduralGroup, -0.92, 0.361, -1.22, 0.95, 1.03);
      this.addStaticWheel(proceduralGroup, 0.92, 0.361, -1.22, 0.95, 1.03);
      this.addStaticWheel(proceduralGroup, -0.92, 0.361, 1.24, 0.95, 1.03);
      this.addStaticWheel(proceduralGroup, 0.92, 0.361, 1.24, 0.95, 1.03);

      const shadow = new THREE.Mesh(this.sharedShadowGeo, this.sharedContactShadowMat);
      shadow.scale.set(2.14, 1, 4.46);
      shadow.position.y = 0.01;
      shadow.renderOrder = 1;
      root.add(shadow);

      root.traverse((obj) => {
        obj.frustumCulled = false;
      });
      this.scene.add(root);
      this.civilianPool.push({
        root,
        bodyPivot,
        proceduralGroup,
        glbGroup,
        policeGlbGroup,
        hatchGroup,
        sedanGroup,
        sedanMesh,
        sedanCivMaterials: civMaterials,
        sedanPoliceMaterials,
        policePushBar,
        bodyMat,
        taillightMat,
        brakeHaloMesh,
        brakeHaloMat,
        signalLeftMat,
        signalRightMat,
        signalLeftHalo,
        signalRightHalo,
        sirenGroup,
        sirenRedMat,
        sirenBlueMat,
        lastHex: '#facc15',
      });
    }
  }

  private initTruckPool(): void {
    const tankerCylGeo = this.trackGeo(new THREE.CylinderGeometry(1.08, 1.08, 5.0, 14));
    tankerCylGeo.rotateX(Math.PI / 2);
    const tankerCapGeo = this.trackGeo(new THREE.CylinderGeometry(0.92, 0.92, 5.12, 12));
    tankerCapGeo.rotateX(Math.PI / 2);
    const cabWindshieldGeo = this.trackGeo(new THREE.PlaneGeometry(2.05, 0.68));

    for (let i = 0; i < TRUCK_POOL_SIZE; i++) {
      const root = new THREE.Group();
      root.visible = false;
      const bodyPivot = new THREE.Group();
      root.add(bodyPivot);
      const proceduralGroup = new THREE.Group();
      const glbGroup = new THREE.Group();
      glbGroup.visible = false;
      bodyPivot.add(proceduralGroup, glbGroup);

      const cabMat = this.applyVehicleRimShader(
        this.trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xe2e8f0,
            roughness: 0.28,
            metalness: 0.28,
            envMapIntensity: 1.15,
          })
        ),
        false
      );
      const cargoMat = this.applyVehicleRimShader(
        this.trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xd8e0ea,
            roughness: 0.34,
            metalness: 0.22,
            envMapIntensity: 1.05,
          })
        ),
        false
      );
      const stripeMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xdc2626 }));
      const taillightMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xb91c1c,
        })
      );
      const brakeHaloMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          map: this.lampHaloTex,
          color: 0xff2442,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      const signalLeftMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x451a03 }));
      const signalRightMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x451a03 }));

      // Per-rig fadeable materials (pre-allocated once for 8 trucks) so a near-camera truck fades without affecting other traffic
      const trimMat = this.trackMat(this.sharedDarkTrimMat.clone());
      const glassMat = this.trackMat(this.sharedGlassMat.clone());
      const tireMat = this.trackMat(this.sharedTireMat.clone());
      const rimMat = this.trackMat(this.sharedRimMat.clone());
      const whiteReflectMat = this.trackMat(this.sharedWhiteReflectMat.clone());
      const headlightMat = this.trackMat(this.sharedHeadlightMat.clone());
      const truckOutlineMat = this.trackMat(this.outlineMat.clone());
      const shadowMat = this.trackMat(this.sharedContactShadowMat.clone());
      const wheelMatOverrides = { tireMat, rimMat, outlineMat: truckOutlineMat };

      // Heavy chassis rail + fuel tanks
      this.addCelScaledBox(proceduralGroup, trimMat, 2.24, 0.34, 7.0, 0, 0.56, 0, 0.045, 0, truckOutlineMat);

      // Detailed front cab + raked windshield + grille + headlights + side mirrors
      this.addCelScaledBox(proceduralGroup, cabMat, 2.26, 1.5, 1.72, 0, 1.44, -2.6, 0.05, 0, truckOutlineMat);
      this.addCelScaledBox(proceduralGroup, cabMat, 2.28, 0.16, 0.42, 0, 2.22, -2.74, 0.035, 0, truckOutlineMat);
      const cabGlass = new THREE.Mesh(this.sharedUnitBoxGeo, glassMat);
      cabGlass.scale.set(2.3, 0.58, 1.32);
      cabGlass.position.set(0, 1.72, -2.7);
      const cabWindshield = new THREE.Mesh(cabWindshieldGeo, glassMat);
      cabWindshield.position.set(0, 1.72, -3.47);
      cabWindshield.rotation.y = Math.PI;
      const cabGrille = new THREE.Mesh(this.sharedUnitBoxGeo, trimMat);
      cabGrille.scale.set(1.52, 0.5, 0.06);
      cabGrille.position.set(0, 1.0, -3.47);
      const cabHeadL = new THREE.Mesh(this.sharedUnitBoxGeo, headlightMat);
      cabHeadL.scale.set(0.38, 0.18, 0.06);
      cabHeadL.position.set(-0.85, 0.88, -3.47);
      const cabHeadR = new THREE.Mesh(this.sharedUnitBoxGeo, headlightMat);
      cabHeadR.scale.set(0.38, 0.18, 0.06);
      cabHeadR.position.set(0.85, 0.88, -3.47);
      proceduralGroup.add(cabGlass, cabWindshield, cabGrille, cabHeadL, cabHeadR);

      // Clean cargo box trailer / bus shell with bold side stripe & rear door frame
      const cargoGroup = new THREE.Group();
      this.addCelScaledBox(cargoGroup, cargoMat, 2.58, 2.34, 5.18, 0, 1.88, 0.86, 0.055, 0, truckOutlineMat);
      const stripeL = new THREE.Mesh(this.sharedUnitBoxGeo, stripeMat);
      stripeL.scale.set(0.04, 0.28, 4.9);
      stripeL.position.set(-1.31, 1.82, 0.86);
      const stripeR = new THREE.Mesh(this.sharedUnitBoxGeo, stripeMat);
      stripeR.scale.set(0.04, 0.28, 4.9);
      stripeR.position.set(1.31, 1.82, 0.86);
      const rearFrame = new THREE.Mesh(this.sharedUnitBoxGeo, trimMat);
      rearFrame.scale.set(0.08, 2.15, 0.05);
      rearFrame.position.set(0, 1.88, 3.47);
      const roofShine = new THREE.Mesh(this.sharedUnitBoxGeo, whiteReflectMat);
      roofShine.scale.set(0.36, 0.025, 4.6);
      roofShine.position.set(-0.7, 3.06, 0.86);
      cargoGroup.add(stripeL, stripeR, rearFrame, roofShine);
      proceduralGroup.add(cargoGroup);

      // Cylindrical Tanker body (toggled on for tankers / fuel_car)
      const tankerGroup = new THREE.Group();
      this.addCelPart(
        tankerGroup,
        tankerCylGeo,
        cargoMat,
        0,
        1.82,
        0.86,
        1.028,
        1.028,
        1.016,
        0,
        0,
        0,
        truckOutlineMat
      );
      const tankCap = new THREE.Mesh(tankerCapGeo, stripeMat);
      tankCap.position.set(0, 1.82, 0.86);
      tankerGroup.add(tankCap);
      tankerGroup.visible = false;
      proceduralGroup.add(tankerGroup);

      // Continuous side window band (shown only when rendering a bus)
      const busWindowBand = new THREE.Mesh(this.sharedUnitBoxGeo, glassMat);
      busWindowBand.scale.set(2.62, 0.68, 6.72);
      busWindowBand.position.set(0, 2.02, 0.1);
      busWindowBand.visible = false;
      proceduralGroup.add(busWindowBand);

      // Low rear underride steel bumper + glowing taillights + amber turn signals
      this.addCelScaledBox(proceduralGroup, trimMat, 2.52, 0.24, 0.22, 0, 0.48, 3.52, 0.035, 0, truckOutlineMat);
      const tailL = new THREE.Mesh(this.sharedUnitBoxGeo, taillightMat);
      tailL.scale.set(0.56, 0.18, 0.08);
      tailL.position.set(-0.66, 0.76, 3.52);
      proceduralGroup.add(tailL);
      const tailR = new THREE.Mesh(this.sharedUnitBoxGeo, taillightMat);
      tailR.scale.set(0.56, 0.18, 0.08);
      tailR.position.set(0.66, 0.76, 3.52);
      proceduralGroup.add(tailR);

      const brakeHaloMesh = new THREE.Mesh(this.sharedBrakeHaloGeo, brakeHaloMat);
      brakeHaloMesh.scale.set(1.06, 0.85, 1);
      brakeHaloMesh.position.set(0, 0.76, 3.6);
      brakeHaloMesh.visible = false;
      bodyPivot.add(brakeHaloMesh);

      const sigL = new THREE.Mesh(this.sharedUnitBoxGeo, signalLeftMat);
      sigL.scale.set(0.24, 0.18, 0.08);
      sigL.position.set(-1.1, 0.76, 3.52);
      proceduralGroup.add(sigL);
      const sigR = new THREE.Mesh(this.sharedUnitBoxGeo, signalRightMat);
      sigR.scale.set(0.24, 0.18, 0.08);
      sigR.position.set(1.1, 0.76, 3.52);
      proceduralGroup.add(sigR);

      const signalLeftHalo = new THREE.Mesh(this.sharedSignalHaloGeo, this.sharedSignalHaloMat);
      signalLeftHalo.position.set(-1.12, 0.76, 3.62);
      signalLeftHalo.visible = false;
      bodyPivot.add(signalLeftHalo);
      const signalRightHalo = new THREE.Mesh(this.sharedSignalHaloGeo, this.sharedSignalHaloMat);
      signalRightHalo.position.set(1.12, 0.76, 3.62);
      signalRightHalo.visible = false;
      bodyPivot.add(signalRightHalo);

      // 6 grounded heavy wheels touching y = 0 cleanly (radius = 0.38 * 1.15 = 0.437)
      this.addStaticWheel(proceduralGroup, -1.2, 0.437, -2.42, 1.15, 1.045, wheelMatOverrides);
      this.addStaticWheel(proceduralGroup, 1.2, 0.437, -2.42, 1.15, 1.045, wheelMatOverrides);
      this.addStaticWheel(proceduralGroup, -1.2, 0.437, 1.38, 1.15, 1.045, wheelMatOverrides);
      this.addStaticWheel(proceduralGroup, 1.2, 0.437, 1.38, 1.15, 1.045, wheelMatOverrides);
      this.addStaticWheel(proceduralGroup, -1.2, 0.437, 2.48, 1.15, 1.045, wheelMatOverrides);
      this.addStaticWheel(proceduralGroup, 1.2, 0.437, 2.48, 1.15, 1.045, wheelMatOverrides);

      const shadow = new THREE.Mesh(this.sharedShadowGeo, shadowMat);
      shadow.scale.set(2.89, 1, 7.84);
      shadow.position.y = 0.01;
      shadow.renderOrder = 1;
      root.add(shadow);

      const fadeMaterials: THREE.Material[] = [
        cabMat,
        cargoMat,
        stripeMat,
        taillightMat,
        signalLeftMat,
        signalRightMat,
        trimMat,
        glassMat,
        tireMat,
        rimMat,
        whiteReflectMat,
        headlightMat,
        truckOutlineMat,
      ];

      root.traverse((obj) => {
        obj.frustumCulled = false;
      });
      this.scene.add(root);
      this.truckPool.push({
        root,
        bodyPivot,
        proceduralGroup,
        glbGroup,
        cabMat,
        cargoMat,
        stripeMat,
        cargoGroup,
        tankerGroup,
        busWindowBand,
        taillightMat,
        brakeHaloMesh,
        brakeHaloMat,
        signalLeftMat,
        signalRightMat,
        signalLeftHalo,
        signalRightHalo,
        fadeMaterials,
        shadowMat,
        lastFadeAlpha: 1,
        lastHex: '#f8fafc',
        lastAccentHex: '#ef4444',
      });
    }
  }

  private initMotoPool(): void {
    const helmetGeo = this.trackGeo(new THREE.SphereGeometry(0.22, 12, 10));

    for (let i = 0; i < MOTO_POOL_SIZE; i++) {
      const root = new THREE.Group();
      root.visible = false;
      const bodyPivot = new THREE.Group();
      root.add(bodyPivot);

      const bodyMat = this.applyVehicleRimShader(
        this.trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xec4899,
            roughness: 0.22,
            metalness: 0.36,
            envMapIntensity: 1.25,
          })
        ),
        false
      );
      const helmetMat = this.trackMat(
        new THREE.MeshToonMaterial({ color: 0xd8e0ea, gradientMap: this.toonGradient })
      );
      const taillightMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xb91c1c,
        })
      );
      const brakeHaloMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          map: this.lampHaloTex,
          color: 0xff2442,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      const signalLeftMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x451a03 }));
      const signalRightMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x451a03 }));

      // Streamlined sportbike fairing, tank, tail cowl & dark windscreen (clean proportional outline)
      this.addCelScaledBox(bodyPivot, bodyMat, 0.5, 0.42, 1.56, 0, 0.62, 0, 0.032);
      this.addCelScaledBox(bodyPivot, bodyMat, 0.42, 0.24, 0.56, 0, 0.8, 0.6, 0.028, 0.16);
      this.addCelScaledBox(bodyPivot, this.sharedGlassMat, 0.38, 0.26, 0.42, 0, 0.94, -0.64, 0.024, -0.4);
      // Exhaust canister + handlebars
      this.addCelScaledBox(bodyPivot, this.sharedExhaustMat, 0.1, 0.12, 0.62, 0.28, 0.42, 0.48, 0.02, 0.12);
      this.addCelScaledBox(bodyPivot, this.sharedDarkTrimMat, 0.72, 0.06, 0.08, 0, 0.88, -0.46, 0.02);
      // Seated rider torso + smooth outlined helmet
      this.addCelScaledBox(bodyPivot, this.sharedRiderSuitMat, 0.52, 0.5, 0.46, 0, 1.08, 0.08, 0.032, 0.34);
      this.addCelPart(bodyPivot, helmetGeo, helmetMat, 0, 1.44, -0.08, 1.055, 1.055, 1.055);

      // Front & rear tires grounded cleanly at y = 0.36 (radius = 0.36)
      this.addCelPart(bodyPivot, this.sharedMotoWheelGeo, this.sharedTireMat, 0, 0.36, -0.78, 1.045, 1.045, 1.045);
      this.addCelPart(bodyPivot, this.sharedMotoWheelGeo, this.sharedTireMat, 0, 0.36, 0.78, 1.045, 1.045, 1.045);

      // Taillight & rear amber turn signals
      const tail = new THREE.Mesh(this.sharedUnitBoxGeo, taillightMat);
      tail.scale.set(0.28, 0.11, 0.06);
      tail.position.set(0, 0.78, 0.88);
      bodyPivot.add(tail);

      const brakeHaloMesh = new THREE.Mesh(this.sharedBrakeHaloGeo, brakeHaloMat);
      brakeHaloMesh.scale.set(0.32, 0.52, 1);
      brakeHaloMesh.position.set(0, 0.78, 0.94);
      brakeHaloMesh.visible = false;
      bodyPivot.add(brakeHaloMesh);

      const sigL = new THREE.Mesh(this.sharedUnitBoxGeo, signalLeftMat);
      sigL.scale.set(0.12, 0.09, 0.06);
      sigL.position.set(-0.24, 0.74, 0.88);
      bodyPivot.add(sigL);
      const sigR = new THREE.Mesh(this.sharedUnitBoxGeo, signalRightMat);
      sigR.scale.set(0.12, 0.09, 0.06);
      sigR.position.set(0.24, 0.74, 0.88);
      bodyPivot.add(sigR);

      const shadow = new THREE.Mesh(this.sharedShadowGeo, this.sharedContactShadowMat);
      shadow.scale.set(0.81, 1, 2.07);
      shadow.position.y = 0.01;
      shadow.renderOrder = 1;
      root.add(shadow);

      root.traverse((obj) => {
        obj.frustumCulled = false;
      });
      this.scene.add(root);
      this.motoPool.push({
        root,
        bodyPivot,
        bodyMat,
        helmetMat,
        taillightMat,
        brakeHaloMesh,
        brakeHaloMat,
        signalLeftMat,
        signalRightMat,
        lastHex: '#ec4899',
      });
    }
  }

  private initRivalPool(): void {
    const npcGlassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0b1628,
        roughness: 0.08,
        metalness: 0.78,
        envMapIntensity: 1.55,
        fog: true,
      })
    );
    const npcTrimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x161b24,
        roughness: 0.78,
        metalness: 0.14,
        envMapIntensity: 0.55,
        fog: true,
      })
    );
    const npcEdgeMat = this.trackMat(
      new THREE.LineBasicMaterial({
        color: 0x0b0f19,
        transparent: true,
        opacity: 0.46,
        fog: true,
      })
    );

    const dummyHullMats = {
      paint: npcTrimMat,
      glass: npcGlassMat,
      trim: npcTrimMat,
      accent: npcTrimMat,
    };
    const coupeHull = createNpcSculptedHullGeometry('coupe', dummyHullMats);
    this.trackGeo(coupeHull.geometry);
    this.trackGeo(coupeHull.edgesGeometry);

    // Sculpted GT airfoil spoiler + swept struts & endplates (zero BoxGeometry)
    const wingBladeGeo = this.trackGeo(createSculptedSpoilerGeometry(2.04, 0.3));
    const endplateShape = new THREE.Shape();
    endplateShape.moveTo(-0.16, -0.075);
    endplateShape.lineTo(0.15, -0.055);
    endplateShape.lineTo(0.18, 0.085);
    endplateShape.lineTo(-0.14, 0.06);
    endplateShape.closePath();
    const endplateGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(endplateShape, {
        depth: 0.032,
        bevelEnabled: true,
        bevelSize: 0.004,
        bevelThickness: 0.004,
        bevelSegments: 1,
      })
    );
    endplateGeo.rotateY(Math.PI * 0.5);
    endplateGeo.translate(-0.016, 0, 0);
    endplateGeo.computeVertexNormals();

    const strutShape = new THREE.Shape();
    strutShape.moveTo(-0.06, 0);
    strutShape.lineTo(0.06, 0);
    strutShape.lineTo(0.025, 0.25);
    strutShape.lineTo(-0.08, 0.25);
    strutShape.closePath();
    const strutGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(strutShape, {
        depth: 0.038,
        bevelEnabled: false,
      })
    );
    strutGeo.rotateY(Math.PI * 0.5);
    strutGeo.translate(-0.019, 0, 0);
    strutGeo.computeVertexNormals();

    // Sculpted front splitter, headlights & rear taillight bar (ExtrudeGeometry, zero BoxGeometry)
    const makeTrapezoidGeo = (
      wBot: number,
      wTop: number,
      h: number,
      d: number
    ): THREE.BufferGeometry => {
      const shape = new THREE.Shape();
      shape.moveTo(-wBot * 0.5, -h * 0.5);
      shape.lineTo(wBot * 0.5, -h * 0.5);
      shape.lineTo(wTop * 0.5, h * 0.5);
      shape.lineTo(-wTop * 0.5, h * 0.5);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: d,
        bevelEnabled: true,
        bevelSize: 0.008,
        bevelThickness: 0.008,
        bevelSegments: 1,
      });
      geo.translate(0, 0, -d * 0.5);
      geo.computeVertexNormals();
      return this.trackGeo(geo);
    };
    const splitterGeo = makeTrapezoidGeo(1.94, 1.72, 0.055, 0.28);
    const headLensGeo = makeTrapezoidGeo(0.4, 0.32, 0.085, 0.036);
    const tailBarGeo = makeTrapezoidGeo(1.66, 1.56, 0.11, 0.04);

    // Half-cylinder wheel arch liners
    const wheelArchGeo = this.trackGeo(
      new THREE.CylinderGeometry(0.43, 0.43, 0.36, 10, 1, false, 0, Math.PI)
    );
    wheelArchGeo.rotateZ(Math.PI * 0.5);

    const rWellCoords: Array<[number, number]> = [
      [-0.92, -1.36],
      [0.92, -1.36],
      [-0.94, 1.38],
      [0.94, 1.38],
    ];

    for (let i = 0; i < RIVAL_POOL_SIZE; i++) {
      const root = new THREE.Group();
      root.visible = false;
      const bodyPivot = new THREE.Group();
      root.add(bodyPivot);
      const proceduralGroup = new THREE.Group();
      const glbGroup = new THREE.Group();
      glbGroup.visible = false;
      bodyPivot.add(proceduralGroup, glbGroup);

      const bodyMat = this.applyVehicleRimShader(
        this.trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xf97316,
            roughness: 0.22,
            metalness: 0.36,
            envMapIntensity: 1.3,
          })
        ),
        false
      );
      const accentMat = this.applyVehicleRimShader(
        this.trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x0f172a,
            roughness: 0.26,
            metalness: 0.38,
            envMapIntensity: 1.2,
          })
        ),
        false
      );
      const taillightMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xdc2626,
        })
      );
      const brakeHaloMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          map: this.lampHaloTex,
          color: 0xff2442,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );

      // Continuous sculpted low-poly JDM sport coupe hull + integrated glass + crisp crease lines
      const coupeMesh = new THREE.Mesh(coupeHull.geometry, [
        bodyMat,
        npcGlassMat,
        npcTrimMat,
        accentMat,
      ]);
      const coupeEdges = new THREE.LineSegments(coupeHull.edgesGeometry, npcEdgeMat);
      proceduralGroup.add(coupeMesh, coupeEdges);

      // Recessed half-cylinder wheel arches
      for (let w = 0; w < rWellCoords.length; w++) {
        const well = new THREE.Mesh(wheelArchGeo, npcTrimMat);
        well.position.set(rWellCoords[w][0], 0.38, rWellCoords[w][1]);
        proceduralGroup.add(well);
      }

      // Front aero splitter + angular headlights
      const splitter = new THREE.Mesh(splitterGeo, accentMat);
      splitter.position.set(0, 0.2, -2.18);
      const headL = new THREE.Mesh(headLensGeo, this.sharedHeadlightMat);
      headL.position.set(-0.58, 0.48, -2.225);
      const headR = new THREE.Mesh(headLensGeo, this.sharedHeadlightMat);
      headR.position.set(0.58, 0.48, -2.225);
      proceduralGroup.add(splitter, headL, headR);

      // Sculpted airfoil GT rear wing + swept struts + compact endplates
      const wingBlade = new THREE.Mesh(wingBladeGeo, accentMat);
      wingBlade.position.set(0, 1.03, 1.98);
      wingBlade.rotation.x = 0.08;
      const endL = new THREE.Mesh(endplateGeo, accentMat);
      endL.position.set(-1.02, 1.03, 1.98);
      const endR = new THREE.Mesh(endplateGeo, accentMat);
      endR.position.set(1.02, 1.03, 1.98);
      const strutL = new THREE.Mesh(strutGeo, npcTrimMat);
      strutL.position.set(-0.56, 0.78, 1.96);
      const strutR = new THREE.Mesh(strutGeo, npcTrimMat);
      strutR.position.set(0.56, 0.78, 1.96);
      proceduralGroup.add(wingBlade, endL, endR, strutL, strutR);

      // Emissive rear taillight cluster + brake glow halo
      const tailBar = new THREE.Mesh(tailBarGeo, taillightMat);
      tailBar.position.set(0, 0.58, 2.225);
      proceduralGroup.add(tailBar);

      const brakeHaloMesh = new THREE.Mesh(this.sharedBrakeHaloGeo, brakeHaloMat);
      brakeHaloMesh.scale.set(0.95, 0.8, 1);
      brakeHaloMesh.position.set(0, 0.58, 2.31);
      brakeHaloMesh.visible = false;
      bodyPivot.add(brakeHaloMesh);

      // Discrete dual exhaust tips under rear bumper + short inner emissive glow
      const nitroGroup = new THREE.Group();
      const nitroOuterMeshes: THREE.Mesh[] = [];
      for (let e = 0; e < 2; e++) {
        const ex = e === 0 ? -0.54 : 0.54;
        const pipe = new THREE.Mesh(this.sharedRivalExhaustPipeGeo, this.sharedExhaustMat);
        pipe.position.set(ex, 0.235, 2.21);
        const rim = new THREE.Mesh(this.sharedRivalExhaustRimGeo, this.sharedRimMat);
        rim.position.set(ex, 0.235, 2.34);
        const bore = new THREE.Mesh(this.sharedRivalExhaustCoreGeo, npcTrimMat);
        bore.position.set(ex, 0.235, 2.24);
        proceduralGroup.add(pipe, rim, bore);

        const outer = new THREE.Mesh(
          this.sharedRivalExhaustGlowGeo,
          this.sharedRivalNitroOuterMat
        );
        outer.position.set(ex, 0.235, 2.26);
        const inner = new THREE.Mesh(this.sharedRivalExhaustCoreGeo, this.sharedNitroInnerMat);
        inner.position.set(ex, 0.235, 2.27);
        nitroGroup.add(outer, inner);
        nitroOuterMeshes.push(outer);
      }
      nitroGroup.visible = false;
      bodyPivot.add(nitroGroup);

      // 4 grounded sporty wheels touching y = 0 cleanly (radius = 0.38)
      this.addStaticWheel(proceduralGroup, -1.0, 0.38, -1.36, 1.0, 1.03);
      this.addStaticWheel(proceduralGroup, 1.0, 0.38, -1.36, 1.0, 1.03);
      this.addStaticWheel(proceduralGroup, -1.02, 0.38, 1.38, 1.0, 1.03);
      this.addStaticWheel(proceduralGroup, 1.02, 0.38, 1.38, 1.0, 1.03);

      const shadow = new THREE.Mesh(this.sharedShadowGeo, this.sharedContactShadowMat);
      shadow.scale.set(2.3, 1, 4.92);
      shadow.position.y = 0.01;
      shadow.renderOrder = 1;
      root.add(shadow);

      root.traverse((obj) => {
        obj.frustumCulled = false;
      });
      this.scene.add(root);
      this.rivalPool.push({
        root,
        bodyPivot,
        proceduralGroup,
        glbGroup,
        bodyMat,
        accentMat,
        taillightMat,
        brakeHaloMesh,
        brakeHaloMat,
        nitroGroup,
        nitroOuterMeshes,
        lastHex: '#f97316',
        lastAccentHex: '#0f172a',
      });
    }
  }

  private buildNemesisHeroRig(): NemesisHeroRig {
    const root = new THREE.Group();
    root.visible = false;
    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    const bodyMat = this.applyVehicleRimShader(
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x1b0b12,
          roughness: 0.2,
          metalness: 0.42,
          envMapIntensity: 1.35,
        })
      ),
      false
    );
    const npcGlassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x090f1d,
        roughness: 0.07,
        metalness: 0.82,
        envMapIntensity: 1.6,
        fog: true,
      })
    );
    const npcTrimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x12151e,
        roughness: 0.76,
        metalness: 0.16,
        envMapIntensity: 0.55,
        fog: true,
      })
    );
    const crimsonAccentMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x991b1b,
        roughness: 0.28,
        metalness: 0.45,
        envMapIntensity: 1.25,
      })
    );
    const nemesisEdgeMat = this.trackMat(
      new THREE.LineBasicMaterial({
        color: 0x2a0c18,
        transparent: true,
        opacity: 0.55,
        fog: true,
      })
    );
    const neonMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff3b52,
      })
    );
    const taillightMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff3b52,
      })
    );
    const brakeHaloMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.lampHaloTex,
        color: 0xff1e3c,
        transparent: true,
        opacity: 0.48,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const underglowMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.lampHaloTex,
        color: 0xff1e3c,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );

    // Sculpted widebody Nemesis hyper-coupe hull + integrated predatory cockpit + crease lines (zero BoxGeometry)
    const nemesisHull = createNpcSculptedHullGeometry('nemesis', {
      paint: bodyMat,
      glass: npcGlassMat,
      trim: npcTrimMat,
      accent: crimsonAccentMat,
    });
    this.trackGeo(nemesisHull.geometry);
    this.trackGeo(nemesisHull.edgesGeometry);
    const hullMesh = new THREE.Mesh(nemesisHull.geometry, [
      bodyMat,
      npcGlassMat,
      npcTrimMat,
      crimsonAccentMat,
    ]);
    const hullEdges = new THREE.LineSegments(nemesisHull.edgesGeometry, nemesisEdgeMat);
    bodyPivot.add(hullMesh, hullEdges);

    // Recessed half-cylinder wheel arch liners
    const wheelArchGeo = this.trackGeo(
      new THREE.CylinderGeometry(0.45, 0.45, 0.38, 10, 1, false, 0, Math.PI)
    );
    wheelArchGeo.rotateZ(Math.PI * 0.5);
    const nWellCoords: Array<[number, number]> = [
      [-1.0, -1.44],
      [1.0, -1.44],
      [-1.02, 1.46],
      [1.02, 1.46],
    ];
    for (let w = 0; w < nWellCoords.length; w++) {
      const well = new THREE.Mesh(wheelArchGeo, npcTrimMat);
      well.position.set(nWellCoords[w][0], 0.39, nWellCoords[w][1]);
      bodyPivot.add(well);
    }

    // Sculpted front razor splitter & rear diffuser fins (ExtrudeGeometry)
    const makeTrapezoidGeo = (
      wBot: number,
      wTop: number,
      h: number,
      d: number
    ): THREE.BufferGeometry => {
      const shape = new THREE.Shape();
      shape.moveTo(-wBot * 0.5, -h * 0.5);
      shape.lineTo(wBot * 0.5, -h * 0.5);
      shape.lineTo(wTop * 0.5, h * 0.5);
      shape.lineTo(-wTop * 0.5, h * 0.5);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: d,
        bevelEnabled: true,
        bevelSize: 0.008,
        bevelThickness: 0.008,
        bevelSegments: 1,
      });
      geo.translate(0, 0, -d * 0.5);
      geo.computeVertexNormals();
      return this.trackGeo(geo);
    };
    const splitter = new THREE.Mesh(makeTrapezoidGeo(2.14, 1.9, 0.06, 0.34), npcTrimMat);
    splitter.position.set(0, 0.18, -2.26);
    bodyPivot.add(splitter);

    const diffuserFinShape = new THREE.Shape();
    diffuserFinShape.moveTo(0, 0);
    diffuserFinShape.lineTo(0.28, 0.03);
    diffuserFinShape.lineTo(0.26, 0.17);
    diffuserFinShape.lineTo(0, 0.14);
    diffuserFinShape.closePath();
    const diffuserFinGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(diffuserFinShape, { depth: 0.028, bevelEnabled: false })
    );
    diffuserFinGeo.rotateY(Math.PI * 0.5);
    diffuserFinGeo.translate(-0.014, 0, 0);
    for (const fx of [-0.62, -0.31, 0, 0.31, 0.62]) {
      const fin = new THREE.Mesh(diffuserFinGeo, npcTrimMat);
      fin.position.set(fx, 0.18, 2.08);
      bodyPivot.add(fin);
    }

    // Predatory crimson LED headlights
    const headGeo = makeTrapezoidGeo(0.42, 0.28, 0.075, 0.036);
    const headL = new THREE.Mesh(headGeo, neonMat);
    headL.position.set(-0.62, 0.45, -2.325);
    const headR = new THREE.Mesh(headGeo, neonMat);
    headR.position.set(0.62, 0.45, -2.325);
    bodyPivot.add(headL, headR);

    // Sculpted GT Boss Wing (airfoil ExtrudeGeometry + swept struts + ruby endplates)
    const bossWingGeo = this.trackGeo(createSculptedSpoilerGeometry(2.22, 0.34));
    const wingBlade = new THREE.Mesh(bossWingGeo, bodyMat);
    wingBlade.position.set(0, 1.09, 2.06);
    wingBlade.rotation.x = 0.09;

    const endplateShape = new THREE.Shape();
    endplateShape.moveTo(-0.18, -0.09);
    endplateShape.lineTo(0.17, -0.065);
    endplateShape.lineTo(0.2, 0.1);
    endplateShape.lineTo(-0.15, 0.07);
    endplateShape.closePath();
    const endplateGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(endplateShape, {
        depth: 0.036,
        bevelEnabled: true,
        bevelSize: 0.004,
        bevelThickness: 0.004,
        bevelSegments: 1,
      })
    );
    endplateGeo.rotateY(Math.PI * 0.5);
    endplateGeo.translate(-0.018, 0, 0);
    const endL = new THREE.Mesh(endplateGeo, crimsonAccentMat);
    endL.position.set(-1.11, 1.08, 2.06);
    const endR = new THREE.Mesh(endplateGeo, crimsonAccentMat);
    endR.position.set(1.11, 1.08, 2.06);

    const strutShape = new THREE.Shape();
    strutShape.moveTo(-0.07, 0);
    strutShape.lineTo(0.07, 0);
    strutShape.lineTo(0.025, 0.3);
    strutShape.lineTo(-0.09, 0.3);
    strutShape.closePath();
    const strutGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(strutShape, { depth: 0.044, bevelEnabled: false })
    );
    strutGeo.rotateY(Math.PI * 0.5);
    strutGeo.translate(-0.022, 0, 0);
    const strutL = new THREE.Mesh(strutGeo, npcTrimMat);
    strutL.position.set(-0.62, 0.78, 2.04);
    const strutR = new THREE.Mesh(strutGeo, npcTrimMat);
    strutR.position.set(0.62, 0.78, 2.04);
    bodyPivot.add(wingBlade, endL, endR, strutL, strutR);

    // Sleek glowing crimson accent tubes along wing edge & side skirts (zero BoxGeometry)
    const wingNeonGeo = this.trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 2.18, 6));
    wingNeonGeo.rotateZ(Math.PI * 0.5);
    const wingNeon = new THREE.Mesh(wingNeonGeo, neonMat);
    wingNeon.position.set(0, 1.11, 2.23);

    const sideNeonGeo = this.trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 3.3, 6));
    sideNeonGeo.rotateX(Math.PI * 0.5);
    const sideNeonL = new THREE.Mesh(sideNeonGeo, neonMat);
    sideNeonL.position.set(-1.02, 0.24, 0.04);
    const sideNeonR = new THREE.Mesh(sideNeonGeo, neonMat);
    sideNeonR.position.set(1.02, 0.24, 0.04);
    bodyPivot.add(wingNeon, sideNeonL, sideNeonR);

    // Full-width glowing crimson rear taillight laser bar + balanced halo
    const tailBar = new THREE.Mesh(makeTrapezoidGeo(1.86, 1.78, 0.11, 0.042), taillightMat);
    tailBar.position.set(0, 0.59, 2.325);
    bodyPivot.add(tailBar);

    const brakeHaloMesh = new THREE.Mesh(this.sharedBrakeHaloGeo, brakeHaloMat);
    brakeHaloMesh.scale.set(1.04, 0.92, 1);
    brakeHaloMesh.position.set(0, 0.59, 2.41);
    bodyPivot.add(brakeHaloMesh);

    // Discrete dual exhaust tips under rear bumper + short inner emissive glow
    const nitroGroup = new THREE.Group();
    const nitroOuterMeshes: THREE.Mesh[] = [];
    for (let e = 0; e < 2; e++) {
      const ex = e === 0 ? -0.58 : 0.58;
      const pipe = new THREE.Mesh(this.sharedRivalExhaustPipeGeo, this.sharedExhaustMat);
      pipe.position.set(ex, 0.24, 2.32);
      const rim = new THREE.Mesh(this.sharedRivalExhaustRimGeo, this.sharedRimMat);
      rim.position.set(ex, 0.24, 2.45);
      const bore = new THREE.Mesh(this.sharedRivalExhaustCoreGeo, npcTrimMat);
      bore.position.set(ex, 0.24, 2.35);
      bodyPivot.add(pipe, rim, bore);

      const outer = new THREE.Mesh(
        this.sharedRivalExhaustGlowGeo,
        this.sharedNemesisNitroOuterMat
      );
      outer.position.set(ex, 0.24, 2.37);
      const inner = new THREE.Mesh(this.sharedRivalExhaustCoreGeo, this.sharedNitroInnerMat);
      inner.position.set(ex, 0.24, 2.38);
      nitroGroup.add(outer, inner);
      nitroOuterMeshes.push(outer);
    }
    nitroGroup.visible = false;
    bodyPivot.add(nitroGroup);

    // 4 grounded sport wheels touching y = 0 cleanly (radius = 0.38 * 1.04 = 0.3952)
    this.addStaticWheel(bodyPivot, -1.08, 0.395, -1.44, 1.04, 1.03);
    this.addStaticWheel(bodyPivot, 1.08, 0.395, -1.44, 1.04, 1.03);
    this.addStaticWheel(bodyPivot, -1.11, 0.395, 1.46, 1.04, 1.03);
    this.addStaticWheel(bodyPivot, 1.11, 0.395, 1.46, 1.04, 1.03);

    // Pulsing neon-red underglow on the asphalt + grounded contact shadow
    const underglowMesh = new THREE.Mesh(this.sharedShadowGeo, underglowMat);
    underglowMesh.scale.set(3.25, 1, 5.35);
    underglowMesh.position.y = 0.042;
    root.add(underglowMesh);

    const shadow = new THREE.Mesh(this.sharedShadowGeo, this.sharedContactShadowMat);
    shadow.scale.set(2.48, 1, 5.14);
    shadow.position.y = 0.01;
    shadow.renderOrder = 1;
    root.add(shadow);

    root.traverse((obj) => {
      obj.frustumCulled = false;
    });
    this.scene.add(root);
    return {
      root,
      bodyPivot,
      bodyMat,
      neonMat,
      taillightMat,
      brakeHaloMesh,
      brakeHaloMat,
      underglowMesh,
      underglowMat,
      nitroGroup,
      nitroOuterMeshes,
    };
  }

  private initHazardPool(): void {
    const coneMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0xf97316, gradientMap: this.toonGradient })
    );
    const rampMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0xfacc15, gradientMap: this.toonGradient })
    );
    const barricadeMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0xef4444, gradientMap: this.toonGradient })
    );
    const oilMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x111827,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      })
    );
    const oilGeo = this.trackGeo(new THREE.CircleGeometry(1.15, 12));
    oilGeo.rotateX(-Math.PI / 2);

    for (let i = 0; i < MAX_3D_HAZARDS; i++) {
      const root = new THREE.Group();
      root.visible = false;

      const coneGroup = new THREE.Group();
      this.addCelPart(coneGroup, this.sharedConeGeo, coneMat, 0, 0.42, 0, 1.15, 1.1, 1.15);
      root.add(coneGroup);

      const pickupGroup = new THREE.Group();
      const pickupMat = this.trackMat(
        new THREE.MeshToonMaterial({ color: 0x22c55e, gradientMap: this.toonGradient })
      );
      this.addCelPart(pickupGroup, this.sharedPickupGeo, pickupMat, 0, 0.85, 0, 1.14, 1.14, 1.14);
      root.add(pickupGroup);

      const rampGroup = new THREE.Group();
      this.addCelPart(rampGroup, this.sharedUnitBoxGeo, rampMat, 0, 0.32, 0, 1.05, 1.12, 1.04, 0.24, 0, 0);
      rampGroup.scale.set(2.3, 0.55, 3.2);
      root.add(rampGroup);

      const barricadeGroup = new THREE.Group();
      this.addCelPart(barricadeGroup, this.sharedUnitBoxGeo, barricadeMat, 0, 0.45, 0, 1.05, 1.1, 1.12);
      barricadeGroup.scale.set(2.8, 0.85, 0.65);
      root.add(barricadeGroup);

      const oilMesh = new THREE.Mesh(oilGeo, oilMat);
      oilMesh.position.y = 0.04;
      root.add(oilMesh);

      this.scene.add(root);
      this.hazardPool.push({
        root,
        coneGroup,
        pickupGroup,
        pickupMat,
        rampGroup,
        barricadeGroup,
        oilMesh,
      });
    }
  }

  // ==================== KANJOZOKU / OSAKA LOOP ELEVATED EXPRESSWAY POOLS ====================

  private initBiomePropPools(): void {
    const disableCulling = (root: THREE.Object3D): void => {
      root.traverse((obj) => {
        obj.frustumCulled = false;
      });
    };

    // 1. GROUNDED NOCTURNAL URBAN TOWERS: local base strictly at y = 0 (anchored into urban ground plane at LOWER_CITY_Y)
    const podiumMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x121b2d,
        roughness: 0.82,
        metalness: 0.12,
        envMapIntensity: 0.35,
        fog: true,
      })
    );
    const roofMechMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x162134,
        roughness: 0.76,
        metalness: 0.28,
        envMapIntensity: 0.45,
        fog: true,
      })
    );
    const groundSpanH = Math.abs(LOWER_CITY_Y) + 1.2;

    for (let i = 0; i < URBAN_BUILDING_POOL; i++) {
      const g = new THREE.Group();
      g.visible = false;
      // Rotate through the 3 foreground architectural archetypes (Corporate Glass, Commercial/Residential, Industrial/Retro)
      // and mix the 4th high-contrast tower facade on deeper tier buildings
      const depthTier = i % 3;
      const facadeIdx = depthTier === 2 && i % 2 === 1 ? 3 : i % 3;
      const bodyMat = this.towerBodyMats[facadeIdx];
      const aboveDeckH = (depthTier === 0 ? 18 : depthTier === 1 ? 30 : 44) + (i % 5) * 5.8;
      const totalH = groundSpanH + aboveDeckH;
      const w = 7.8 + depthTier * 1.8 + (i % 3) * 1.9;
      const d = 9.0 + depthTier * 1.6 + (i % 2) * 2.4;
      const podiumTopY = groundSpanH + 3.6 + (i % 3) * 1.2;

      // A. Grounded Commercial Podium seated directly at local y = 0 on the urban floor
      const podW = w + 1.5;
      const podD = d + 1.3;
      const podiumMesh = new THREE.Mesh(this.sharedUnitBoxGeo, podiumMat);
      podiumMesh.scale.set(podW, podiumTopY, podD);
      podiumMesh.position.set(0, podiumTopY * 0.5, 0);
      g.add(podiumMesh);

      // B. Main Lit-Facade PBR Tower Shaft (glass reflections + emissive windows)
      const midH = podiumTopY + (totalH - podiumTopY) * 0.72;
      const shaftMesh = new THREE.Mesh(this.sharedUnitBoxGeo, bodyMat);
      shaftMesh.scale.set(w, midH - podiumTopY, d);
      shaftMesh.position.set(0, (midH + podiumTopY) * 0.5, 0);
      g.add(shaftMesh);

      // C. Stepped Upper Architectural Setback Tier (breaks box silhouette cleanly)
      const upperTierH = totalH - midH;
      const upW = w * 0.76;
      const upD = d * 0.76;
      const upperMesh = new THREE.Mesh(this.sharedUnitBoxGeo, bodyMat);
      upperMesh.scale.set(upW, upperTierH, upD);
      upperMesh.position.set(w * 0.08, midH + upperTierH * 0.5, 0);
      g.add(upperMesh);

      // D. Rooftop Technical Penthouse / HVAC Equipment Boxes + Soft Blinking Aviation Warning Beacon
      const mechW = upW * 0.44;
      const mechH = 1.6 + (i % 3) * 0.65;
      const mechD = upD * 0.42;
      const mechBox = new THREE.Mesh(this.sharedUnitBoxGeo, roofMechMat);
      mechBox.scale.set(mechW, mechH, mechD);
      mechBox.position.set(w * 0.08 - upW * 0.14, totalH + mechH * 0.5, -upD * 0.12);
      g.add(mechBox);

      const hvacUnit = new THREE.Mesh(this.sharedUnitBoxGeo, roofMechMat);
      hvacUnit.scale.set(upW * 0.24, 1.05, upD * 0.28);
      hvacUnit.position.set(w * 0.08 + upW * 0.22, totalH + 0.52, upD * 0.16);
      g.add(hvacUnit);

      if (i % 2 === 0) {
        const mastH = 3.2 + (i % 3) * 1.5;
        const mast = new THREE.Mesh(this.sharedUnitBoxGeo, roofMechMat);
        mast.scale.set(0.14, mastH, 0.14);
        mast.position.set(w * 0.08 - upW * 0.14, totalH + mechH + mastH * 0.5, -upD * 0.12);
        g.add(mast);

        const beacon = new THREE.Mesh(this.sharedUnitBoxGeo, this.rooftopBeaconMat);
        beacon.scale.set(0.46, 0.48, 0.46);
        beacon.position.set(w * 0.08 - upW * 0.14, totalH + mechH + mastH + 0.22, -upD * 0.12);
        g.add(beacon);
      }

      disableCulling(g);
      this.urbanSceneryGroup.add(g);
      this.urbanBuildingPool.push(g);
    }

    // 1A. Volumetric Nocturnal Coastal Palm Trees (textured bark trunks + alpha-tested feathered moonlit fronds)
    // Trunk extends down to y = -22 so coastal palms remain physically rooted into the seawall embankment even on hills
    const trunkTopY = 5.4;
    const trunkBotY = -22.0;
    const trunkTotalH = trunkTopY - trunkBotY;
    const treeTrunkGeo = this.trackGeo(
      new THREE.CylinderGeometry(0.12, 0.30, trunkTotalH, 7, 8)
    );
    treeTrunkGeo.translate(0, (trunkTopY + trunkBotY) * 0.5, 0);
    const trunkPosAttr = treeTrunkGeo.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < trunkPosAttr.count; v++) {
      const py = trunkPosAttr.getY(v);
      if (py > -4.0) {
        const t = THREE.MathUtils.clamp((py + 4.0) / (trunkTopY + 4.0), 0, 1);
        trunkPosAttr.setX(v, trunkPosAttr.getX(v) + t * t * 0.72);
      }
    }
    treeTrunkGeo.computeVertexNormals();

    const buildPalmCrownGeo = (
      frondCount: number,
      crownX: number,
      crownY: number,
      midR: number,
      tipR: number,
      archH: number,
      droopH: number,
      halfWidth: number,
      angleOffset: number
    ): THREE.BufferGeometry => {
      const verts: number[] = [];
      const uvs: number[] = [];
      for (let f = 0; f < frondCount; f++) {
        const a = (f / frondCount) * Math.PI * 2 + angleOffset;
        const cosA = Math.cos(a);
        const sinA = Math.sin(a);
        const sideX = -sinA * halfWidth;
        const sideZ = cosA * halfWidth;
        const baseSideX = -sinA * (halfWidth * 0.32);
        const baseSideZ = cosA * (halfWidth * 0.32);
        const tipSideX = -sinA * (halfWidth * 0.42);
        const tipSideZ = cosA * (halfWidth * 0.42);

        const r0x = crownX + cosA * 0.06;
        const r0y = crownY;
        const r0z = sinA * 0.06;

        const mx = crownX + cosA * midR;
        const my = crownY + archH;
        const mz = sinA * midR;

        const tx = crownX + cosA * tipR;
        const ty = crownY - droopH;
        const tz = sinA * tipR;

        // Inner rising palm frond quad (2 triangles with clean frond UVs: v = 0 -> 0.55)
        verts.push(
          r0x - baseSideX, r0y, r0z - baseSideZ,
          r0x + baseSideX, r0y, r0z + baseSideZ,
          mx + sideX, my, mz + sideZ,
          r0x - baseSideX, r0y, r0z - baseSideZ,
          mx + sideX, my, mz + sideZ,
          mx - sideX, my, mz - sideZ
        );
        uvs.push(
          0, 0,
          1, 0,
          1, 0.55,
          0, 0,
          1, 0.55,
          0, 0.55
        );

        // Outer drooping palm frond quad (2 triangles with clean frond UVs: v = 0.55 -> 1.0)
        verts.push(
          mx - sideX, my, mz - sideZ,
          mx + sideX, my, mz + sideZ,
          tx + tipSideX, ty, tz + tipSideZ,
          mx - sideX, my, mz - sideZ,
          tx + tipSideX, ty, tz + tipSideZ,
          tx - tipSideX, ty, tz - tipSideZ
        );
        uvs.push(
          0, 0.55,
          1, 0.55,
          1, 1.0,
          0, 0.55,
          1, 1.0,
          0, 1.0
        );
      }
      const geo = this.trackGeo(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.computeVertexNormals();
      return geo;
    };

    const treeCanopyLowGeo = buildPalmCrownGeo(8, 0.72, trunkTopY - 0.14, 1.65, 3.25, 0.62, 1.15, 0.72, 0.12);
    const treeCanopyTopGeo = buildPalmCrownGeo(7, 0.72, trunkTopY + 0.14, 1.35, 2.55, 0.94, 0.46, 0.62, 0.56);

    const treeTrunkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xaab6c6,
        map: this.worldTextures.palmBark,
        roughness: 0.9,
        metalness: 0.02,
        envMapIntensity: 0.25,
        fog: true,
      })
    );
    const treeCanopyLowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xb6d8e4,
        map: this.worldTextures.foliageFrond,
        alphaTest: 0.42,
        roughness: 0.74,
        metalness: 0.04,
        envMapIntensity: 0.46,
        side: THREE.DoubleSide,
        fog: true,
      })
    );
    const treeCanopyTopMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xcce8f2,
        map: this.worldTextures.foliageFrond,
        alphaTest: 0.42,
        roughness: 0.68,
        metalness: 0.05,
        envMapIntensity: 0.54,
        side: THREE.DoubleSide,
        fog: true,
      })
    );

    this.roadsideTreeTrunkMesh = new THREE.InstancedMesh(
      treeTrunkGeo,
      treeTrunkMat,
      ROADSIDE_TREE_POOL
    );
    this.roadsideTreeCanopyLowMesh = new THREE.InstancedMesh(
      treeCanopyLowGeo,
      treeCanopyLowMat,
      ROADSIDE_TREE_POOL
    );
    this.roadsideTreeCanopyTopMesh = new THREE.InstancedMesh(
      treeCanopyTopGeo,
      treeCanopyTopMat,
      ROADSIDE_TREE_POOL
    );
    this.roadsideTreeTrunkMesh.frustumCulled = false;
    this.roadsideTreeCanopyLowMesh.frustumCulled = false;
    this.roadsideTreeCanopyTopMesh.frustumCulled = false;
    this.roadsideTreeTrunkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.roadsideTreeCanopyLowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.roadsideTreeCanopyTopMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const foliageShades = [0x90bdd0, 0xa8d4e2, 0xbce0ec, 0x89b3c9];
    for (let i = 0; i < ROADSIDE_TREE_POOL; i++) {
      SCRATCH_COLOR_A.setHex(foliageShades[i % foliageShades.length]);
      this.roadsideTreeCanopyLowMesh.setColorAt(i, SCRATCH_COLOR_A);
      SCRATCH_COLOR_B.setHex(foliageShades[(i + 1) % foliageShades.length]);
      this.roadsideTreeCanopyTopMesh.setColorAt(i, SCRATCH_COLOR_B);
    }
    if (this.roadsideTreeCanopyLowMesh.instanceColor) {
      this.roadsideTreeCanopyLowMesh.instanceColor.needsUpdate = true;
    }
    if (this.roadsideTreeCanopyTopMesh.instanceColor) {
      this.roadsideTreeCanopyTopMesh.instanceColor.needsUpdate = true;
    }
    this.roadsideTreeTrunkMesh.count = 0;
    this.roadsideTreeCanopyLowMesh.count = 0;
    this.roadsideTreeCanopyTopMesh.count = 0;
    this.urbanSceneryGroup.add(
      this.roadsideTreeTrunkMesh,
      this.roadsideTreeCanopyLowMesh,
      this.roadsideTreeCanopyTopMesh
    );

    // 1B. Mountain cliff pool kept inactive in C1 metropolitan mode (zero runtime allocation)
    const cliffRockMats = [
      this.trackMat(new THREE.MeshToonMaterial({ color: 0x1e293b, gradientMap: this.toonGradient })),
    ];
    for (let i = 0; i < MOUNTAIN_CLIFF_POOL; i++) {
      const g = new THREE.Group();
      g.visible = false;
      this.addCelScaledBox(g, cliffRockMats[0], 4, 4, 4, 0, 0, 0, 0.2);
      disableCulling(g);
      this.urbanSceneryGroup.add(g);
      this.mountainCliffPool.push(g);
    }

    // 2. PBR TRUSSED METALLIC OVERHEAD HIGHWAY GANTRIES + BACKLIT EXPRESSWAY SIGNS
    const trussPbr = this.worldTextures.gantryTruss;
    const gantrySteelMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xaabbd0,
        map: trussPbr.map,
        roughnessMap: trussPbr.roughnessMap,
        bumpMap: trussPbr.bumpMap,
        bumpScale: 0.036,
        roughness: 1.0,
        metalness: 0.58,
        envMapIntensity: 0.85,
        fog: true,
      })
    );
    const gantryDarkSteelMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x7a8ca4,
        map: trussPbr.map,
        roughnessMap: trussPbr.roughnessMap,
        bumpMap: trussPbr.bumpMap,
        bumpScale: 0.03,
        roughness: 1.0,
        metalness: 0.52,
        envMapIntensity: 0.72,
        fog: true,
      })
    );
    const gantrySignGeo = this.trackGeo(new THREE.PlaneGeometry(8.2, 2.55));
    const gantrySpotMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xe0f2fe }));

    for (let i = 0; i < URBAN_GANTRY_POOL; i++) {
      const g = new THREE.Group();
      g.visible = false;
      const spanHalf = BASE_HALF_ROAD_W + CURB_WIDTH + RAIL_OFFSET + 1.05;
      const clearanceY = 7.45;

      // Twin grounded lateral H-frame columns with concrete plinth bases seated at wall level (-0.45..+1.2)
      for (let side = -1; side <= 1; side += 2) {
        const colX = side * spanHalf;
        this.addCelScaledBox(g, gantryDarkSteelMat, 0.88, 1.7, 1.15, colX, 0.4, 0, 0.1);
        this.addCelScaledBox(
          g,
          gantrySteelMat,
          0.34,
          clearanceY + 1.45,
          0.34,
          colX,
          (clearanceY + 1.45) * 0.5,
          -0.24,
          0.1
        );
        this.addCelScaledBox(
          g,
          gantrySteelMat,
          0.34,
          clearanceY + 1.45,
          0.34,
          colX,
          (clearanceY + 1.45) * 0.5,
          0.24,
          0.1
        );
        this.addCelScaledBox(g, gantryDarkSteelMat, 0.44, 0.24, 0.92, colX, clearanceY * 0.48, 0, 0.08);
        this.addCelScaledBox(g, gantryDarkSteelMat, 0.44, 0.24, 0.92, colX, clearanceY * 0.78, 0, 0.08);
      }

      // Full-X horizontal box-truss crossbeam above vehicle clearance + maintenance catwalk + diagonal web struts
      this.addCelScaledBox(g, gantrySteelMat, spanHalf * 2 + 1.0, 0.34, 0.56, 0, clearanceY + 1.15, 0, 0.11);
      this.addCelScaledBox(g, gantryDarkSteelMat, spanHalf * 2 + 1.0, 0.3, 0.56, 0, clearanceY + 0.08, 0, 0.1);
      this.addCelScaledBox(g, gantryDarkSteelMat, 8.8, 0.12, 0.72, 0, clearanceY - 0.18, 0.55, 0.08);
      for (let s = -3; s <= 3; s++) {
        this.addCelScaledBox(
          g,
          gantryDarkSteelMat,
          0.16,
          1.08,
          0.32,
          s * (spanHalf * 0.28),
          clearanceY + 0.62,
          0,
          0.08
        );
      }

      // Vertical signboard hangers attaching expressway sign directly to the crossbeam + downward floodlight hoods
      this.addCelScaledBox(g, gantrySteelMat, 0.16, 0.9, 0.18, -2.5, clearanceY + 0.72, 0.2, 0.05);
      this.addCelScaledBox(g, gantrySteelMat, 0.16, 0.9, 0.18, 2.5, clearanceY + 0.72, 0.2, 0.05);
      this.addCelScaledBox(g, gantryDarkSteelMat, 8.4, 2.7, 0.22, 0, clearanceY + 0.76, 0.3, 0.14);
      const signMat =
        i % 3 === 0 ? this.gantrySignMatA : i % 3 === 1 ? this.gantrySignMatB : this.gantrySignMatC;
      const signFace = new THREE.Mesh(gantrySignGeo, signMat);
      signFace.position.set(0, clearanceY + 0.76, 0.44);
      g.add(signFace);

      for (let sp = -1; sp <= 1; sp++) {
        this.addCelScaledBox(g, gantrySteelMat, 0.42, 0.16, 0.48, sp * 2.5, clearanceY - 0.12, 0.86, 0.06);
        const lampHead = new THREE.Mesh(this.sharedUnitBoxGeo, gantrySpotMat);
        lampHead.scale.set(0.32, 0.08, 0.18);
        lampHead.position.set(sp * 2.5, clearanceY - 0.1, 0.78);
        g.add(lampHead);
      }

      disableCulling(g);
      this.urbanSceneryGroup.add(g);
      this.urbanGantryPool.push(g);
    }

    // 3. COMPOSITE CANTILEVERED METALLIC STREETLIGHTS: grounded post + inward-cantilevered arm (+Y, inward X) + downward-aimed luminaire (-Y)
    const lampFixtureMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x111827, gradientMap: this.toonGradient })
    );
    const lampHaloGeo = this.trackGeo(new THREE.PlaneGeometry(3.2, 3.2));

    for (let i = 0; i < URBAN_LAMP_POOL; i++) {
      const g = new THREE.Group();
      g.visible = false;
      const isAmberLamp = Math.floor(i / 2) % 3 === 1;
      const glowMat = isAmberLamp ? this.lampGlowAmberMat : this.lampGlowMat;
      const haloMat = isAmberLamp ? this.lampHaloAmberMat : this.lampHaloMat;

      // Grounded vertical metallic mast + single cantilevered arm (sharedUnitBoxGeo, zero extra sub-mesh bloat)
      const mast = new THREE.Mesh(this.sharedUnitBoxGeo, this.lampPoleMat);
      mast.scale.set(0.22, 6.45, 0.22);
      mast.position.set(0, 3.22, 0);
      g.add(mast);

      const arm = new THREE.Mesh(this.sharedUnitBoxGeo, this.lampPoleMat);
      arm.scale.set(2.35, 0.14, 0.16);
      arm.position.set(1.15, 6.55, 0);
      arm.rotation.z = 0.22;
      g.add(arm);

      const head = new THREE.Mesh(this.sharedUnitBoxGeo, lampFixtureMat);
      head.scale.set(0.92, 0.18, 0.42);
      head.position.set(2.36, 6.72, 0);
      g.add(head);

      const glowLens = new THREE.Mesh(this.sharedUnitBoxGeo, glowMat);
      glowLens.scale.set(0.76, 0.08, 0.32);
      glowLens.position.set(2.36, 6.62, 0);
      g.add(glowLens);

      // Single additive radial halo sprite reusing shared lampHaloTex
      const haloFront = new THREE.Mesh(lampHaloGeo, haloMat);
      haloFront.position.set(2.36, 6.56, 0.05);
      haloFront.renderOrder = 2;
      g.add(haloFront);

      disableCulling(g);
      this.urbanSceneryGroup.add(g);
      this.urbanLampPool.push(g);
    }

    // 4. ELEVATED VIADUCT STRUCTURAL PIER COLUMNS + HAMMERHEAD CAP BEAMS with PBR Structural Concrete & Baked Under-Deck AO
    const pierViaductPbr = this.worldTextures.viaductConcrete;
    const pierMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x7c8ea8,
        map: pierViaductPbr.map,
        roughnessMap: pierViaductPbr.roughnessMap,
        bumpMap: pierViaductPbr.bumpMap,
        bumpScale: 0.04,
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: 0.26,
        fog: true,
      })
    );
    const pierCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x90a3be,
        map: pierViaductPbr.map,
        roughnessMap: pierViaductPbr.roughnessMap,
        bumpMap: pierViaductPbr.bumpMap,
        bumpScale: 0.036,
        roughness: 1.0,
        metalness: 0.05,
        envMapIntensity: 0.3,
        fog: true,
      })
    );
    const pierHeight = Math.abs(LOWER_CITY_Y) + 7.5;
    for (let i = 0; i < VIADUCT_PILLAR_POOL; i++) {
      const g = new THREE.Group();
      g.visible = false;
      // Heavy concrete shaft seated solidly into lower urban/coastal floor even on elevated hills
      this.addCelScaledBox(
        g,
        pierMat,
        1.55,
        pierHeight,
        1.85,
        0,
        VIADUCT_DECK_BOTTOM_Y - pierHeight * 0.5,
        0,
        0.16
      );
      // Structural hammerhead cap beam bracing the elevated viaduct deck slab
      this.addCelScaledBox(
        g,
        pierCapMat,
        2.75,
        1.15,
        2.35,
        0,
        VIADUCT_DECK_BOTTOM_Y - 0.35,
        0,
        0.14
      );
      disableCulling(g);
      this.urbanSceneryGroup.add(g);
      this.viaductPillarPool.push(g);
    }
  }

  private initCrossViaductPool(): void {
    const deckMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x262d3c, gradientMap: this.toonGradient, fog: true })
    );
    const wallMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x475569, gradientMap: this.toonGradient, fog: true })
    );
    const dividerMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xe2e8f0, fog: true })
    );

    const rotYs = [Math.PI * 0.42, -Math.PI * 0.44, Math.PI * 0.48, -Math.PI * 0.39];
    const baseYs = [-7.6, -9.2, 10.8, -8.4];

    for (let i = 0; i < CROSS_VIADUCT_POOL; i++) {
      const root = new THREE.Group();
      root.visible = false;
      const rotY = rotYs[i % rotYs.length];
      const baseY = baseYs[i % baseYs.length];

      // Crossing viaduct deck top rests at local y = 0 (aligned with crossTrafficMesh at baseY + 0.24)
      this.addCelScaledBox(root, deckMat, 7.2, 0.85, 92.0, 0, -0.425, 0, 0.18);
      this.addCelScaledBox(root, wallMat, 0.36, 1.05, 92.0, -3.42, 0.52, 0, 0.1);
      this.addCelScaledBox(root, wallMat, 0.36, 1.05, 92.0, 3.42, 0.52, 0, 0.1);

      const centerStrip = new THREE.Mesh(this.sharedUnitBoxGeo, dividerMat);
      centerStrip.scale.set(0.14, 0.02, 88.0);
      centerStrip.position.set(0, 0.015, 0);
      root.add(centerStrip);

      // Heavy concrete piers descending to LOWER_CITY_Y outside the main viaduct corridor
      const pierH = Math.max(4.0, Math.abs(LOWER_CITY_Y - baseY) + 1.0);
      this.addCelScaledBox(root, wallMat, 1.6, pierH, 1.8, 0, -pierH * 0.5 - 0.8, -24, 0.16);
      this.addCelScaledBox(root, wallMat, 1.6, pierH, 1.8, 0, -pierH * 0.5 - 0.8, 24, 0.16);

      root.traverse((obj) => {
        obj.frustumCulled = false;
      });
      this.urbanSceneryGroup.add(root);
      this.crossViaductPool.push({ root, rotY, baseY });
    }
  }

  private initTunnelSegmentPool(): void {
    const wallMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x1a2232, gradientMap: this.toonGradient, fog: true })
    );
    const tileMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x475569, gradientMap: this.toonGradient, fog: true })
    );
    const ribMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x0f172a, gradientMap: this.toonGradient, fog: true })
    );
    const troughMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x090d16, gradientMap: this.toonGradient, fog: true })
    );
    const eaveLampMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        fog: true,
      })
    );
    const ceilLampMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xbae6fd,
        fog: true,
      })
    );

    const segLen = TUNNEL_SEGMENT_LEN + 0.25;
    const wallGeo = this.trackGeo(new THREE.BoxGeometry(0.55, 5.7, segLen));
    const tileGeo = this.trackGeo(new THREE.BoxGeometry(0.22, 3.25, segLen));
    const plinthGeo = this.trackGeo(new THREE.BoxGeometry(0.58, 0.52, segLen));
    const haunchGeo = this.trackGeo(new THREE.BoxGeometry(2.55, 0.55, segLen));
    const ceilingVaultGeo = this.trackGeo(new THREE.BoxGeometry(10.6, 0.65, segLen));
    const ribColGeo = this.trackGeo(new THREE.BoxGeometry(0.32, 5.15, 0.44));
    const ribBeamGeo = this.trackGeo(new THREE.BoxGeometry(10.4, 0.42, 0.44));
    const ceilTroughGeo = this.trackGeo(new THREE.BoxGeometry(0.58, 0.16, segLen - 1.2));
    const eaveStripGeo = this.trackGeo(new THREE.BoxGeometry(0.24, 0.14, segLen - 0.6));
    const ceilStripGeo = this.trackGeo(new THREE.BoxGeometry(0.32, 0.1, segLen - 2.0));

    for (let i = 0; i < TUNNEL_SEGMENT_POOL; i++) {
      const root = new THREE.Group();
      root.visible = false;

      // Grounded left & right structural walls + plinth curbs + lower ceramic tile lining (no air gap)
      const leftWall = new THREE.Mesh(wallGeo, wallMat);
      leftWall.position.set(-5.74, 2.42, 0);
      const leftPlinth = new THREE.Mesh(plinthGeo, ribMat);
      leftPlinth.position.set(-5.48, 0.2, 0);
      const leftTileWall = new THREE.Mesh(tileGeo, tileMat);
      leftTileWall.position.set(-5.48, 1.66, 0);

      const rightWall = new THREE.Mesh(wallGeo, wallMat);
      rightWall.position.set(5.74, 2.42, 0);
      const rightPlinth = new THREE.Mesh(plinthGeo, ribMat);
      rightPlinth.position.set(5.48, 0.2, 0);
      const rightTileWall = new THREE.Mesh(tileGeo, tileMat);
      rightTileWall.position.set(5.48, 1.66, 0);

      // Angled upper arch haunches connecting walls seamlessly into vaulted central roof deck
      const leftHaunch = new THREE.Mesh(haunchGeo, wallMat);
      leftHaunch.position.set(-4.72, 5.95, 0);
      leftHaunch.rotation.z = 0.66;
      const rightHaunch = new THREE.Mesh(haunchGeo, wallMat);
      rightHaunch.position.set(4.72, 5.95, 0);
      rightHaunch.rotation.z = -0.66;

      const ceiling = new THREE.Mesh(ceilingVaultGeo, wallMat);
      ceiling.position.set(0, 6.82, 0);
      root.add(
        leftWall,
        leftPlinth,
        leftTileWall,
        rightWall,
        rightPlinth,
        rightTileWall,
        leftHaunch,
        rightHaunch,
        ceiling
      );

      // Structural transverse arch ribs grounded into both walls
      const ribZs = [-3.75, 3.75];
      for (let r = 0; r < ribZs.length; r++) {
        const rz = ribZs[r];
        const beam = new THREE.Mesh(ribBeamGeo, ribMat);
        beam.position.set(0, 6.42, rz);
        const colL = new THREE.Mesh(ribColGeo, ribMat);
        colL.position.set(-5.36, 2.58, rz);
        root.add(beam, colL);
      }

      // Recessed ceiling luminaire light slots/troughs along Z + warm amber eave luminaires
      const leftEaveStrip = new THREE.Mesh(eaveStripGeo, eaveLampMat);
      leftEaveStrip.position.set(-5.16, 5.22, 0);
      const rightEaveStrip = new THREE.Mesh(eaveStripGeo, eaveLampMat);
      rightEaveStrip.position.set(5.16, 5.22, 0);

      const ceilTroughL = new THREE.Mesh(ceilTroughGeo, troughMat);
      ceilTroughL.position.set(-2.45, 6.52, 0);
      const ceilTroughR = new THREE.Mesh(ceilTroughGeo, troughMat);
      ceilTroughR.position.set(2.45, 6.52, 0);

      const ceilStripL = new THREE.Mesh(ceilStripGeo, ceilLampMat);
      ceilStripL.position.set(-2.45, 6.45, 0);
      const ceilStripR = new THREE.Mesh(ceilStripGeo, ceilLampMat);
      ceilStripR.position.set(2.45, 6.45, 0);

      root.add(leftEaveStrip, rightEaveStrip, ceilTroughL, ceilTroughR, ceilStripL, ceilStripR);

      root.traverse((obj) => {
        obj.frustumCulled = false;
      });
      this.tunnelGroup.add(root);
      this.tunnelSegmentPool.push({
        root,
        rightWall,
        rightTileWall,
        rightPlinth,
        rightHaunch,
        rightEaveStrip,
      });
    }
  }

  private initUrbanExitPool(): void {
    const exitDeckMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.85,
        metalness: 0.05,
        emissive: 0x000000,
        emissiveIntensity: 0,
      })
    );
    const exitApronMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2c3342,
        roughness: 0.85,
        metalness: 0.05,
        emissive: 0x000000,
        emissiveIntensity: 0,
        side: THREE.DoubleSide,
      })
    );
    const exitSteelMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x64748b, gradientMap: this.toonGradient })
    );
    const exitSignMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xe2e8f0,
        map: this.exitSignTex,
        fog: true,
      })
    );
    const exitChevronMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xcbd5e1,
        map: this.exitChevronTex,
        transparent: true,
        depthWrite: false,
        fog: true,
      })
    );
    const exitSignGeo = this.trackGeo(new THREE.PlaneGeometry(5.6, 1.75));
    const exitChevronGeo = this.trackGeo(new THREE.PlaneGeometry(2.6, 13.5));
    exitChevronGeo.rotateX(-Math.PI / 2);

    // Pre-allocated Y-throat asphalt apron bridging right road edge (x=0) to flaring wall (x=1.04 -> 5.54)
    const throatApronGeo = this.trackGeo(new THREE.BufferGeometry());
    throatApronGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([
          -0.06, -0.01, 0.0,
          1.04, -0.01, 0.0,
          -0.06, -0.01, -15.6,
          5.54, -0.01, -15.6,
        ]),
        3
      )
    );
    throatApronGeo.setAttribute(
      'normal',
      new THREE.BufferAttribute(
        new Float32Array([
          0, 1, 0,
          0, 1, 0,
          0, 1, 0,
          0, 1, 0,
        ]),
        3
      )
    );
    throatApronGeo.setIndex([0, 1, 3, 0, 3, 2]);

    for (let i = 0; i < URBAN_EXIT_POOL; i++) {
      const g = new THREE.Group();
      g.visible = false;

      // Y-split asphalt apron flush with the 3-lane main viaduct edge
      const apronMesh = new THREE.Mesh(throatApronGeo, exitApronMat);
      g.add(apronMesh);

      // Painted diagonal chevron gore wedge on the diverging Y-throat (y = +0.026 anti-z-fighting layer)
      const goreMesh = new THREE.Mesh(exitChevronGeo, exitChevronMat);
      goreMesh.position.set(1.38, 0.026, -8.8);
      goreMesh.renderOrder = 6;
      g.add(goreMesh);

      // Sloping downward side exit ramp branching right off the Y-split
      const rampGroup = new THREE.Group();
      rampGroup.position.set(5.6, -2.16, -31.2);
      rampGroup.rotation.set(-0.13, -0.18, 0, 'YXZ');
      this.addCelScaledBox(rampGroup, exitDeckMat, 4.6, 0.54, 33.0, 0, -0.25, 0, 0.16);
      this.addCelScaledBox(rampGroup, this.concreteWallMat, 0.42, 1.4, 33.0, 2.22, 0.72, 0, 0.12);
      this.addCelScaledBox(rampGroup, this.concreteWallMat, 0.34, 1.15, 29.0, -2.18, 0.6, -2.0, 0.1);
      // Ramp support concrete column reaching down toward lower city
      this.addCelScaledBox(rampGroup, exitDeckMat, 1.4, 21.0, 1.6, 0, -10.6, -7.5, 0.16);
      g.add(rampGroup);

      // Overhead green illuminated EXIT // 出口 cantilever truss mounted beside the split mouth
      this.addCelScaledBox(g, exitSteelMat, 0.44, 7.2, 0.44, 5.45, 3.6, -12.2, 0.11);
      this.addCelScaledBox(g, exitSteelMat, 5.4, 0.3, 0.36, 2.95, 6.7, -12.2, 0.1);
      this.addCelScaledBox(g, this.sharedDarkTrimMat, 5.8, 1.92, 0.2, 2.75, 6.1, -11.95, 0.12);
      const signFace = new THREE.Mesh(exitSignGeo, exitSignMat);
      signFace.position.set(2.75, 6.1, -11.8);
      g.add(signFace);

      g.traverse((obj) => {
        obj.frustumCulled = false;
      });
      this.urbanSceneryGroup.add(g);
      this.urbanExitPool.push(g);
    }
  }

  private initRepairBayPool(): void {
    const bayAsphaltMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x262d3b,
        roughness: 0.85,
        metalness: 0.05,
        emissive: 0x000000,
        emissiveIntensity: 0,
      })
    );
    const steelMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x64748b, gradientMap: this.toonGradient })
    );
    const roofMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x1e293b, gradientMap: this.toonGradient })
    );
    const bollardMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x0ea5e9, gradientMap: this.toonGradient })
    );
    const cabinetMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x0f766e, gradientMap: this.toonGradient })
    );
    const dividerMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xcbd5e1,
        fog: true,
      })
    );
    const entryChevronMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xcbd5e1,
        map: this.exitChevronTex,
        transparent: true,
        depthWrite: false,
        fog: true,
      })
    );

    const entryApronGeo = this.trackGeo(new THREE.BufferGeometry());
    entryApronGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([
          -0.06, 0.008, 11.2,
          0.18, 0.008, 11.2,
          -0.06, 0.008, -11.2,
          REPAIR_BAY_FLARE_W + 0.15, 0.008, -11.2,
        ]),
        3
      )
    );
    entryApronGeo.setAttribute(
      'normal',
      new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3)
    );
    entryApronGeo.setIndex([0, 1, 3, 0, 3, 2]);

    const exitApronGeo = this.trackGeo(new THREE.BufferGeometry());
    exitApronGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([
          -0.06, 0.008, 11.2,
          REPAIR_BAY_FLARE_W + 0.15, 0.008, 11.2,
          -0.06, 0.008, -11.2,
          0.18, 0.008, -11.2,
        ]),
        3
      )
    );
    exitApronGeo.setAttribute(
      'normal',
      new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3)
    );
    exitApronGeo.setIndex([0, 1, 3, 0, 3, 2]);

    const entryChevronGeo = this.trackGeo(new THREE.PlaneGeometry(1.9, 13.0));
    entryChevronGeo.rotateX(-Math.PI / 2);
    const padGeo = this.trackGeo(new THREE.PlaneGeometry(2.95, 26.0));
    padGeo.rotateX(-Math.PI / 2);
    const signGeo = this.trackGeo(new THREE.PlaneGeometry(4.6, 1.44));
    const mergeGeo = this.trackGeo(new THREE.PlaneGeometry(2.2, 1.38));

    for (let i = 0; i < REPAIR_BAY_POOL; i++) {
      const root = new THREE.Group();
      root.visible = false;

      const padMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          map: this.repairPadTex,
          fog: true,
        })
      );
      const signMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xe0f2fe,
          map: this.repairSignTex,
          fog: true,
        })
      );
      const stripMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x22d3ee,
          fog: true,
        })
      );
      const mergeMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xe2e8f0,
          map: this.repairMergeTex,
          fog: true,
        })
      );

      // 1. Entry taper apron + gore chevron (y = +0.024)
      const entryGroup = new THREE.Group();
      const entryApron = new THREE.Mesh(entryApronGeo, bayAsphaltMat);
      entryGroup.add(entryApron);
      const entryGore = new THREE.Mesh(entryChevronGeo, entryChevronMat);
      entryGore.position.set(1.1, 0.024, 1.5);
      entryGore.renderOrder = 6;
      entryGroup.add(entryGore);
      root.add(entryGroup);

      // 2. Segmented bay lane decks (follow track curves cleanly along the spine)
      const deckSegs: THREE.Group[] = [];
      for (let s = 0; s < 4; s++) {
        const seg = new THREE.Group();
        const deck = new THREE.Mesh(this.sharedUnitBoxGeo, bayAsphaltMat);
        deck.scale.set(REPAIR_BAY_FLARE_W + 0.16, 0.14, 16.4);
        deck.position.set(REPAIR_BAY_FLARE_W * 0.5, -0.07, 0);
        seg.add(deck);

        // Dashed divider line separating lane 3 from repair bay (y = +0.018)
        const dashA = new THREE.Mesh(this.sharedUnitBoxGeo, dividerMat);
        dashA.scale.set(0.16, 0.014, 4.6);
        dashA.position.set(0.06, 0.018, -4.0);
        const dashB = new THREE.Mesh(this.sharedUnitBoxGeo, dividerMat);
        dashB.scale.set(0.16, 0.014, 4.6);
        dashB.position.set(0.06, 0.018, 4.0);
        seg.add(dashA, dashB);

        // Flexible cyan bollard markers on first & last bay segments
        if (s === 0 || s === 3) {
          this.addCelScaledBox(seg, bollardMat, 0.18, 0.72, 0.18, 0.14, 0.36, 0, 0.06);
        }
        root.add(seg);
        deckSegs.push(seg);
      }

      // 3. Center Repair Gantry, Illuminated Floor Pad (y = +0.029), Canopy & Diagnostic Units
      const centerGroup = new THREE.Group();
      const padMesh = new THREE.Mesh(padGeo, padMat);
      padMesh.position.set(REPAIR_BAY_FLARE_W * 0.52, 0.029, 0);
      padMesh.renderOrder = 7;
      centerGroup.add(padMesh);

      // Steel gantry legs + overhead cross-beam + canopy roof
      this.addCelScaledBox(centerGroup, steelMat, 0.34, 4.7, 0.34, 0.16, 2.35, 3.2, 0.09);
      this.addCelScaledBox(centerGroup, steelMat, 0.34, 4.7, 0.34, REPAIR_BAY_FLARE_W - 0.1, 2.35, 3.2, 0.09);
      this.addCelScaledBox(centerGroup, steelMat, 0.34, 4.7, 0.34, REPAIR_BAY_FLARE_W - 0.1, 2.35, -6.5, 0.09);
      this.addCelScaledBox(centerGroup, roofMat, REPAIR_BAY_FLARE_W + 0.5, 0.34, 12.6, REPAIR_BAY_FLARE_W * 0.52, 4.75, -1.5, 0.12);

      // Emissive side neon strips under canopy edge (Bloom-friendly)
      const stripLeft = new THREE.Mesh(this.sharedUnitBoxGeo, stripMat);
      stripLeft.scale.set(0.14, 0.14, 12.2);
      stripLeft.position.set(0.18, 4.54, -1.5);
      const stripRight = new THREE.Mesh(this.sharedUnitBoxGeo, stripMat);
      stripRight.scale.set(0.14, 0.14, 12.2);
      stripRight.position.set(REPAIR_BAY_FLARE_W - 0.05, 4.54, -1.5);
      centerGroup.add(stripLeft, stripRight);

      // Front-facing illuminated REPAIR // PIT 24H signboard
      this.addCelScaledBox(centerGroup, this.sharedDarkTrimMat, 4.82, 1.62, 0.22, REPAIR_BAY_FLARE_W * 0.52, 5.15, 4.9, 0.1);
      const signMesh = new THREE.Mesh(signGeo, signMat);
      signMesh.position.set(REPAIR_BAY_FLARE_W * 0.52, 5.15, 5.03);
      centerGroup.add(signMesh);

      // Roadside diagnostic tool cabinets along outer bay wall
      this.addCelScaledBox(centerGroup, cabinetMat, 0.65, 1.55, 1.5, REPAIR_BAY_FLARE_W - 0.32, 0.78, -2.5, 0.08);
      this.addCelScaledBox(centerGroup, cabinetMat, 0.65, 1.55, 1.5, REPAIR_BAY_FLARE_W - 0.32, 0.78, 1.2, 0.08);
      const cabGlow = new THREE.Mesh(this.sharedUnitBoxGeo, stripMat);
      cabGlow.scale.set(0.08, 0.24, 3.8);
      cabGlow.position.set(REPAIR_BAY_FLARE_W - 0.66, 1.25, -0.65);
      centerGroup.add(cabGlow);
      root.add(centerGroup);

      // 4. Exit MERGE ramp apron + illuminated MERGE ◄ sign post
      const exitGroup = new THREE.Group();
      const exitApron = new THREE.Mesh(exitApronGeo, bayAsphaltMat);
      exitGroup.add(exitApron);
      this.addCelScaledBox(exitGroup, steelMat, 0.22, 3.4, 0.22, 2.7, 1.7, 2.0, 0.08);
      this.addCelScaledBox(exitGroup, this.sharedDarkTrimMat, 2.38, 1.52, 0.18, 2.7, 3.25, 2.05, 0.09);
      const mergeMesh = new THREE.Mesh(mergeGeo, mergeMat);
      mergeMesh.position.set(2.7, 3.25, 2.16);
      exitGroup.add(mergeMesh);
      root.add(exitGroup);

      root.traverse((obj) => {
        obj.frustumCulled = false;
      });
      this.repairBaysGroup.add(root);
      this.repairBayPool.push({
        root,
        entryGroup,
        deckSegs,
        centerGroup,
        exitGroup,
        padMat,
        signMat,
        stripMat,
        mergeMat,
      });
    }
  }

  private getExitWallFlareAtDist(
    worldDistMeters: number,
    isTunnel: boolean,
    state?: Renderer3DFrameState
  ): number {
    let bayFlare = 0;
    let suppressDecorativeExit = false;

    if (state && state.repairBayCount > 0) {
      for (let i = 0; i < state.repairBayCount; i++) {
        const b = state.repairBays[i];
        if (!b.active) continue;
        const rel = worldDistMeters - b.distMeters;
        if (Math.abs(rel) <= 72) {
          suppressDecorativeExit = true;
        }
        const half = b.bayHalfMeters;
        const entryR = Math.max(1, b.entryRampMeters);
        const exitR = Math.max(1, b.exitRampMeters);
        if (Math.abs(rel) <= half) {
          bayFlare = Math.max(bayFlare, REPAIR_BAY_FLARE_W);
        } else if (rel >= -(half + entryR) && rel < -half) {
          const t = (rel + half + entryR) / entryR;
          const s = t * t * (3 - 2 * t);
          bayFlare = Math.max(bayFlare, REPAIR_BAY_FLARE_W * s);
        } else if (rel > half && rel <= half + exitR) {
          const t = 1 - (rel - half) / exitR;
          const s = t * t * (3 - 2 * t);
          bayFlare = Math.max(bayFlare, REPAIR_BAY_FLARE_W * s);
        }
      }
    }

    if (isTunnel || suppressDecorativeExit) {
      return bayFlare;
    }

    const cycle = (((worldDistMeters - 95) % 210) + 210) % 210;
    let decoFlare = 0;
    if (cycle <= 15) {
      decoFlare = (cycle / 15) * 4.5;
    } else if (cycle < 18) {
      decoFlare = (1 - (cycle - 15) / 3) * 4.5;
    }
    return Math.max(bayFlare, decoFlare);
  }

  private initCurveSignPool(): void {
    const boardGeo = this.trackGeo(new THREE.PlaneGeometry(2.55, 1.25));
    const postMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0xcbd5e1, gradientMap: this.toonGradient })
    );

    for (let i = 0; i < CURVE_SIGN_POOL; i++) {
      const root = new THREE.Group();
      root.visible = false;

      // Dual outlined steel posts + cel-outlined backing frame
      this.addCelScaledBox(root, postMat, 0.16, 2.4, 0.16, -0.82, 1.2, 0, 0.08);
      this.addCelScaledBox(root, postMat, 0.16, 2.4, 0.16, 0.82, 1.2, 0, 0.08);
      this.addCelScaledBox(root, this.sharedDarkTrimMat, 2.68, 1.38, 0.16, 0, 2.38, 0, 0.13);

      const boardMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          map: this.curveSignYellowRightFrames[0],
          fog: true,
        })
      );
      const boardMesh = new THREE.Mesh(boardGeo, boardMat);
      boardMesh.position.set(0, 2.38, 0.095);
      root.add(boardMesh);

      this.scene.add(root);
      this.curveSignPool.push({ root, boardMesh, boardMat });
    }
  }

  private initWeatherVfxPools(): void {
    // 1. Slanted Anime Rain Streaks (pre-allocated LineSegments buffer, zero allocs/frame)
    for (let i = 0; i < RAIN_STREAK_COUNT; i++) {
      this.rainBaseX[i] = (this.nextVfxRand() - 0.5) * 28;
      this.rainBaseY[i] = this.nextVfxRand() * 16 + 0.3;
      this.rainBaseZ[i] = -this.nextVfxRand() * 54 + 11;
      this.rainSpeed[i] = 34 + this.nextVfxRand() * 16;
    }
    const rainGeo = this.trackGeo(new THREE.BufferGeometry());
    const rainPosAttr = new THREE.BufferAttribute(this.rainPositions, 3);
    rainPosAttr.setUsage(THREE.DynamicDrawUsage);
    rainGeo.setAttribute('position', rainPosAttr);
    const rainMat = this.trackMat(
      new THREE.LineBasicMaterial({
        color: 0x9eb4cc,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
        fog: false,
      })
    );
    this.rainLineSegments = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLineSegments.visible = false;
    this.rainLineSegments.frustumCulled = false;
    this.scene.add(this.rainLineSegments);

    // 2. Rear-Tire Rain Water Spray Pool (discreet lightweight mist spheres, zero outline, zero allocs/frame)
    const sprayGeo = this.trackGeo(new THREE.SphereGeometry(0.085, 6, 5));
    for (let i = 0; i < WATER_SPRAY_POOL; i++) {
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xcbdcf0,
          transparent: true,
          opacity: 0.18,
          depthWrite: false,
          fog: false,
        })
      );
      const mesh = new THREE.Mesh(sprayGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.waterSprayPool.push({
        active: false,
        mesh,
        mat,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.36,
        baseScale: 0.6,
      });
    }

    // 3. Drifting Autumn Leaves / Petals (InstancedMesh, zero allocs/frame)
    const leafGeo = this.trackGeo(new THREE.PlaneGeometry(0.34, 0.18));
    const leafMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
        fog: false,
      })
    );
    this.autumnLeavesMesh = new THREE.InstancedMesh(leafGeo, leafMat, AUTUMN_LEAF_COUNT);
    this.autumnLeavesMesh.visible = false;
    this.autumnLeavesMesh.frustumCulled = false;
    this.autumnLeavesMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const leafPalette = [0xea580c, 0xf59e0b, 0xdc2626, 0xfbbf24, 0xfda4af];
    for (let i = 0; i < AUTUMN_LEAF_COUNT; i++) {
      this.leafX[i] = (this.nextVfxRand() - 0.5) * 32;
      this.leafY[i] = this.nextVfxRand() * 11 + 0.5;
      this.leafZ[i] = -this.nextVfxRand() * 58 + 10;
      this.leafPhase[i] = this.nextVfxRand() * Math.PI * 2;
      this.leafSpeed[i] = 4.2 + this.nextVfxRand() * 4.5;
      SCRATCH_COLOR_A.setHex(leafPalette[i % leafPalette.length]);
      this.autumnLeavesMesh.setColorAt(i, SCRATCH_COLOR_A);
    }
    if (this.autumnLeavesMesh.instanceColor) {
      this.autumnLeavesMesh.instanceColor.needsUpdate = true;
    }
    this.scene.add(this.autumnLeavesMesh);
  }

  // ==================== STAGE 3: ANIME / ARCADE VFX POOLS ====================

  private initAnimeVfxPools(): void {
    // 1. Soft Light-Gray Drift Smoke Puffs (small smooth spheres, radius 0.10, no outline)
    const puffGeo = this.trackGeo(new THREE.SphereGeometry(0.1, 10, 8));

    for (let i = 0; i < DRIFT_SMOKE_POOL; i++) {
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xe8e8e8,
          transparent: true,
          opacity: 0.3,
          depthWrite: false,
          fog: false,
        })
      );
      const mesh = new THREE.Mesh(puffGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;

      this.scene.add(mesh);
      this.driftSmokePool.push({
        active: false,
        mesh,
        mat,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.55,
        baseScale: 0.65,
      });
    }

    // 2. Stretched Anime Sparks (near-miss, guardrail scrape, impact & PULSO discharge)
    const sparkGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.08, 1.0));
    for (let i = 0; i < SPARK_POOL; i++) {
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: i % 3 === 0 ? 0xfde047 : i % 3 === 1 ? 0xfb923c : 0xffffff,
          transparent: true,
          opacity: 1,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        })
      );
      const mesh = new THREE.Mesh(sparkGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;

      this.scene.add(mesh);
      this.sparkPool.push({
        active: false,
        mesh,
        mat,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.28,
        length: 0.9,
      });
    }

    // 3. Express Repair Bay Cyan/Emerald Sparks (pre-allocated pool, zero allocs/frame)
    for (let i = 0; i < REPAIR_SPARK_POOL; i++) {
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: i % 3 === 0 ? 0x22d3ee : i % 3 === 1 ? 0x34d399 : 0xa7f3d0,
          transparent: true,
          opacity: 1,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        })
      );
      const mesh = new THREE.Mesh(sparkGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;

      this.scene.add(mesh);
      this.repairSparkPool.push({
        active: false,
        mesh,
        mat,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.34,
        length: 0.85,
      });
    }
  }

  private nextVfxRand(): number {
    // Fast deterministic zero-allocation LCG for particle spread
    this.vfxPrngState = (this.vfxPrngState * 1664525 + 1013904223) >>> 0;
    return this.vfxPrngState / 4294967296;
  }

  private spawnDriftSmokePuff(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    baseScale: number
  ): void {
    const p = this.driftSmokePool[this.driftSmokeCursor];
    this.driftSmokeCursor = (this.driftSmokeCursor + 1) % DRIFT_SMOKE_POOL;
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.maxLife = 0.45 + this.nextVfxRand() * 0.2;
    p.life = p.maxLife;
    p.baseScale = baseScale;
    p.mesh.visible = true;
    p.mesh.position.set(x, y, z);
    p.mesh.rotation.set(
      this.nextVfxRand() * 3.14,
      this.nextVfxRand() * 3.14,
      this.nextVfxRand() * 3.14
    );
    p.mesh.scale.set(baseScale, baseScale * 0.6, baseScale);
    p.mat.opacity = 0.3;
  }

  private spawnSparkStreak(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: number,
    length: number,
    maxLife: number
  ): void {
    const s = this.sparkPool[this.sparkCursor];
    this.sparkCursor = (this.sparkCursor + 1) % SPARK_POOL;
    s.active = true;
    s.x = x;
    s.y = y;
    s.z = z;
    s.vx = vx;
    s.vy = vy;
    s.vz = vz;
    s.maxLife = maxLife;
    s.life = maxLife;
    s.length = length;
    s.mat.color.setHex(colorHex);
    s.mat.opacity = 1;
    s.mesh.visible = true;
    s.mesh.position.set(x, y, z);
    s.mesh.scale.set(1, 1, length);
  }

  private spawnSparkBurst(
    originX: number,
    originY: number,
    originZ: number,
    side: -1 | 0 | 1,
    count: number,
    mode: 'nearmiss' | 'impact' | 'pulse'
  ): void {
    for (let i = 0; i < count; i++) {
      const r1 = this.nextVfxRand();
      const r2 = this.nextVfxRand();
      const r3 = this.nextVfxRand();

      let vx: number;
      let vy: number;
      let vz: number;
      let colorHex: number;
      let len: number;

      if (mode === 'pulse') {
        const ang = (Math.PI * 2 * i) / count + (r1 - 0.5) * 0.25;
        const spd = 14 + r2 * 14;
        vx = Math.cos(ang) * spd;
        vz = Math.sin(ang) * spd + 4;
        vy = 2.4 + r3 * 4.2;
        colorHex = i % 3 === 0 ? 0xfde047 : i % 3 === 1 ? 0x22d3ee : 0xfb923c;
        len = 1.15 + r2 * 0.7;
      } else if (mode === 'nearmiss') {
        const dir = side !== 0 ? side : i % 2 === 0 ? 1 : -1;
        vx = dir * (4.5 + r1 * 8.5);
        vy = 1.2 + r2 * 3.2;
        vz = 14 + r3 * 16;
        colorHex = i % 3 === 0 ? 0xfde047 : i % 3 === 1 ? 0xfb923c : 0xffffff;
        len = 1.25 + r2 * 0.85;
      } else {
        const dir = side !== 0 ? -side : i % 2 === 0 ? 1 : -1;
        vx = dir * (5.5 + r1 * 10.5) + (r3 - 0.5) * 4;
        vy = 2.2 + r2 * 4.8;
        vz = 8 + r3 * 14;
        colorHex = i % 2 === 0 ? 0xfde047 : 0xf97316;
        len = 0.95 + r1 * 0.75;
      }

      this.spawnSparkStreak(
        originX + (r1 - 0.5) * 0.35,
        originY + r2 * 0.3,
        originZ + (r3 - 0.5) * 0.7,
        vx,
        vy,
        vz,
        colorHex,
        len,
        0.2 + r2 * 0.16
      );
    }
  }

  // ==================== DYNAMIC RESOLUTION, QUALITY TIER & OUTLINE CULLING ====================

  private getMaxPixelRatio(): number {
    if (this.isSoftwareGl) return 1;
    const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return Math.min(rawDpr, 1.5);
  }

  private clampPixelRatio(value: number, maxDpr: number): number {
    const rounded = Math.round(value * 100) / 100;
    return Math.max(0.6, Math.min(maxDpr, rounded));
  }

  private updateQualityTier(): void {
    if (this.dynamicPixelRatio < 0.8) {
      this.qualityTier = 0;
    } else if (this.dynamicPixelRatio < 1.2) {
      this.qualityTier = 1;
    } else {
      this.qualityTier = 2;
    }
  }

  private applyRendererResolution(cssWidth: number, cssHeight: number, dpr: number): void {
    const fixedDpr = Math.min(dpr, 1.5);
    this.renderer.setPixelRatio(fixedDpr);
    this.renderer.setSize(cssWidth, cssHeight, false);
  }

  private updateDynamicResolution(dtInput: number): void {
    const frameDt = Math.max(
      0.001,
      Math.min(0.25, Number.isFinite(dtInput) && dtInput > 0 ? dtInput : 1 / 60)
    );
    this.emaDt = this.emaDt + 0.05 * (frameDt - this.emaDt);
    const avgFps = 1 / this.emaDt;
    this.estimatedFps = avgFps;

    if (this.fpsDebugBadge) {
      this.fpsBadgeUpdateAccum += frameDt;
      if (this.fpsBadgeUpdateAccum >= 0.25) {
        this.fpsBadgeUpdateAccum = 0;
        const fpsInt = Math.round(this.estimatedFps);
        if (fpsInt !== this.lastDisplayedFps || this.dynamicPixelRatio !== this.lastDisplayedDpr) {
          this.lastDisplayedFps = fpsInt;
          this.lastDisplayedDpr = this.dynamicPixelRatio;
          this.fpsDebugBadge.textContent =
            `${fpsInt} FPS · ${this.dynamicPixelRatio.toFixed(2)}x · T${this.qualityTier}`;
        }
      }
    }
  }

  private collectOutlineMeshes(anchor: THREE.Object3D, out: THREE.Mesh[]): void {
    out.length = 0;
    anchor.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.userData.isCelOutline === true) {
        out.push(mesh);
      }
    });
  }

  private registerOutlineGroup(anchor: THREE.Object3D, visibilityRoot: THREE.Object3D): void {
    const meshes: THREE.Mesh[] = [];
    this.collectOutlineMeshes(anchor, meshes);
    if (meshes.length > 0) {
      this.outlineCullGroups.push({
        anchor,
        visibilityRoot,
        meshes,
        visible: true,
      });
    }
  }

  private refreshOutlineGroupMeshes(anchor: THREE.Object3D): void {
    for (let i = 0; i < this.outlineCullGroups.length; i++) {
      const entry = this.outlineCullGroups[i];
      if (entry.anchor === anchor) {
        this.collectOutlineMeshes(anchor, entry.meshes);
        for (let m = 0; m < entry.meshes.length; m++) {
          entry.meshes[m].visible = entry.visible;
        }
        return;
      }
    }
  }

  private registerAllOutlineCullGroups(): void {
    this.outlineCullGroups.length = 0;
    for (let i = 0; i < this.civilianPool.length; i++) {
      const r = this.civilianPool[i].root;
      this.registerOutlineGroup(r, r);
    }
    for (let i = 0; i < this.truckPool.length; i++) {
      const r = this.truckPool[i].root;
      this.registerOutlineGroup(r, r);
    }
    for (let i = 0; i < this.motoPool.length; i++) {
      const r = this.motoPool[i].root;
      this.registerOutlineGroup(r, r);
    }
    for (let i = 0; i < this.rivalPool.length; i++) {
      const r = this.rivalPool[i].root;
      this.registerOutlineGroup(r, r);
    }
    this.registerOutlineGroup(this.nemesisRig.root, this.nemesisRig.root);
    for (let i = 0; i < this.hazardPool.length; i++) {
      const r = this.hazardPool[i].root;
      this.registerOutlineGroup(r, r);
    }
    for (let i = 0; i < this.urbanBuildingPool.length; i++) {
      const g = this.urbanBuildingPool[i];
      this.registerOutlineGroup(g, g);
    }
    for (let i = 0; i < this.mountainCliffPool.length; i++) {
      const g = this.mountainCliffPool[i];
      this.registerOutlineGroup(g, g);
    }
    for (let i = 0; i < this.urbanGantryPool.length; i++) {
      const g = this.urbanGantryPool[i];
      this.registerOutlineGroup(g, g);
    }
    for (let i = 0; i < this.urbanLampPool.length; i++) {
      const g = this.urbanLampPool[i];
      this.registerOutlineGroup(g, g);
    }
    for (let i = 0; i < this.viaductPillarPool.length; i++) {
      const g = this.viaductPillarPool[i];
      this.registerOutlineGroup(g, g);
    }
    for (let i = 0; i < this.urbanExitPool.length; i++) {
      const g = this.urbanExitPool[i];
      this.registerOutlineGroup(g, g);
    }
    for (let i = 0; i < this.crossViaductPool.length; i++) {
      const r = this.crossViaductPool[i].root;
      this.registerOutlineGroup(r, r);
    }
    for (let i = 0; i < this.curveSignPool.length; i++) {
      const r = this.curveSignPool[i].root;
      this.registerOutlineGroup(r, r);
    }
    for (let i = 0; i < this.repairBayPool.length; i++) {
      const bay = this.repairBayPool[i];
      for (let s = 0; s < bay.deckSegs.length; s++) {
        this.registerOutlineGroup(bay.deckSegs[s], bay.root);
      }
      this.registerOutlineGroup(bay.centerGroup, bay.root);
      this.registerOutlineGroup(bay.exitGroup, bay.root);
    }
  }

  private updateOutlineDistanceCulling(): void {
    const camX = this.camera.position.x;
    const camY = this.camera.position.y;
    const camZ = this.camera.position.z;
    for (let i = 0; i < this.outlineCullGroups.length; i++) {
      const entry = this.outlineCullGroups[i];
      if (!entry.visibilityRoot.visible) continue;
      const pos = entry.anchor.position;
      const dx = pos.x - camX;
      const dy = pos.y - camY;
      const dz = pos.z - camZ;
      const shouldShow = dx * dx + dy * dy + dz * dz <= OUTLINE_MAX_DIST_SQ;
      if (shouldShow !== entry.visible) {
        entry.visible = shouldShow;
        const meshes = entry.meshes;
        for (let m = 0; m < meshes.length; m++) {
          meshes[m].visible = shouldShow;
        }
      }
    }
  }

  // ==================== RESIZE & LIFECYCLE ====================

  public resize(cssWidth: number, cssHeight: number): void {
    if (this.disposed || cssWidth <= 0 || cssHeight <= 0) return;
    this.cssWidth = cssWidth;
    this.cssHeight = cssHeight;
    const fixedDpr = this.getMaxPixelRatio();
    if (fixedDpr !== this.dynamicPixelRatio) {
      this.dynamicPixelRatio = fixedDpr;
      this.updateQualityTier();
    }
    this.applyRendererResolution(cssWidth, cssHeight, this.dynamicPixelRatio);
    this.camera.aspect = cssWidth / cssHeight;
    if (this.lastCameraPhase === 'title' || this.lastCameraPhase === 'garage') {
      const rig = this.getShowroomCameraTargets();
      this.camSmoothedX = 0;
      this.camSmoothedY = rig.camY;
      this.camSmoothedZ = rig.camZ;
      this.camSmoothedFov = rig.fov;
      this.camLookY = rig.lookY;
      this.camera.fov = rig.fov;
      this.camera.position.set(0, rig.camY, rig.camZ);
      this.camera.lookAt(0, rig.lookY, 0);
    } else {
      this.camera.fov = THREE.MathUtils.clamp(this.camSmoothedFov, 44, 72);
    }
    this.camera.updateProjectionMatrix();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.hidePlayerLoadingBadge();
    this.disposeFpsDebugBadge();
    this.disposeMangaSpeedLinesOverlay();
    if (this.activeBuiltCar) {
      this.activeBuiltCar.dispose();
      this.activeBuiltCar = null;
    }

    for (let i = 0; i < this.disposableGeometries.length; i++) {
      this.disposableGeometries[i].dispose();
    }
    for (let i = 0; i < this.disposableMaterials.length; i++) {
      this.disposableMaterials[i].dispose();
    }
    for (let i = 0; i < this.disposableTextures.length; i++) {
      this.disposableTextures[i].dispose();
    }
    this.toonGradient.dispose();
    this.roadTex.dispose();
    this.roadArrowTex.dispose();
    this.roadRoughnessTex.dispose();
    this.scene.environment = null;
    this.envMapTarget.dispose();
    this.curbTex.dispose();
    this.concreteWallTex.dispose();
    this.guardrailTex.dispose();
    this.terrainTex.dispose();
    this.shadowTex.dispose();
    this.neonUnderglowTex.dispose();
    this.oceanTex.dispose();
    for (let i = 0; i < this.curveSignYellowRightFrames.length; i++) {
      this.curveSignYellowRightFrames[i].dispose();
      this.curveSignYellowLeftFrames[i].dispose();
      this.curveSignRedRightFrames[i].dispose();
      this.curveSignRedLeftFrames[i].dispose();
    }
    this.gantryTexC1.dispose();
    this.gantryTexShibaura.dispose();
    this.gantryTexGinza.dispose();
    this.lowerCityGridTex.dispose();
    this.exitSignTex.dispose();
    this.exitChevronTex.dispose();
    this.repairSignTex.dispose();
    this.repairPadTex.dispose();
    this.repairMergeTex.dispose();
    this.buildingFacadeTex.dispose();
    this.buildingFacadeTexB.dispose();
    this.headlightBeamTex.dispose();
    this.lampHaloTex.dispose();
    this.skyboxFallbackTex.dispose();
    for (let i = 0; i < this.verticalNeonSignTexs.length; i++) {
      this.verticalNeonSignTexs[i].dispose();
    }
    this.worldTextures.dispose();
    this.rioScenery.dispose();

    this.renderer.dispose();
    if (this.canvas.parentElement) {
      this.canvas.parentElement.removeChild(this.canvas);
    }
  }

  // ==================== SPINE & BIOME UPDATES ====================

  private updateTrackSpine(state: Renderer3DFrameState): void {
    const isRio = isRioCircuitTrack(state.trackId);
    this.activeLatScale = isRio ? RIO_METERS_PER_PX : LAT_PX_TO_WORLD;
    const baseHalfW = isRio
      ? getRioRoadWidthMeters(state.distanceMeters) * 0.5
      : BASE_HALF_ROAD_W * Math.max(0.82, Math.min(1.18, state.roadWidthMult || 1));
    const rioPlayerElevY = isRio ? getRioElevationMeters(state.distanceMeters) : 0;
    this.activeRioPlayerElevY = rioPlayerElevY;

    this.spineX[PLAYER_SPINE_IDX] = 0;
    this.spineY[PLAYER_SPINE_IDX] = 0;
    this.spineHalfW[PLAYER_SPINE_IDX] = baseHalfW;
    this.spineHeading[PLAYER_SPINE_IDX] = 0;
    this.spineRightX[PLAYER_SPINE_IDX] = 1;
    this.spineRightZ[PLAYER_SPINE_IDX] = 0;

    sampleTrackCurveInto(SCRATCH_CURVE, state.trackId, state.distanceMeters, state.mirrorMode);
    this.spineApex[PLAYER_SPINE_IDX] = SCRATCH_CURVE.apexFactor;
    this.spineCurvature[PLAYER_SPINE_IDX] = SCRATCH_CURVE.curvature;
    this.spinePitch[PLAYER_SPINE_IDX] = isRio
      ? Math.atan(getRioSlopeGrade(state.distanceMeters))
      : getRoadSlopeAtDistance(state.distanceMeters, state.trackId) * SLOPE_ELEV_GAIN;

    let cx = 0;
    let cy = 0;
    let heading = 0;
    for (let i = PLAYER_SPINE_IDX + 1; i < SPINE_COUNT; i++) {
      const zPrev = this.spineZ[i - 1];
      const zCurr = this.spineZ[i];
      const dMeters = zPrev - zCurr;
      const distAhead = -zCurr;
      const sampleDist = state.distanceMeters + distAhead;

      sampleTrackCurveInto(
        SCRATCH_CURVE,
        state.trackId,
        sampleDist,
        state.mirrorMode
      );

      heading += SCRATCH_CURVE.curvature * dMeters * CURVE_YAW_GAIN;
      if (heading > 0.92) heading = 0.92;
      else if (heading < -0.92) heading = -0.92;

      cx += Math.sin(heading) * dMeters;
      if (isRio) {
        cy = getRioElevationMeters(sampleDist) - rioPlayerElevY;
        this.spineHalfW[i] = getRioRoadWidthMeters(sampleDist) * 0.5;
        this.spinePitch[i] = Math.atan(getRioSlopeGrade(sampleDist));
      } else {
        const slope = getRoadSlopeAtDistance(sampleDist, state.trackId);
        cy += slope * dMeters * SLOPE_ELEV_GAIN;
        this.spineHalfW[i] = baseHalfW;
        this.spinePitch[i] = slope * SLOPE_ELEV_GAIN;
      }

      this.spineX[i] = cx;
      this.spineY[i] = cy;
      this.spineHeading[i] = heading;
      this.spineCurvature[i] = SCRATCH_CURVE.curvature;
      this.spineRightX[i] = Math.cos(heading);
      this.spineRightZ[i] = Math.sin(heading);
      this.spineApex[i] = SCRATCH_CURVE.apexFactor;
    }

    cx = 0;
    cy = 0;
    heading = 0;
    const cycleLen = isRio ? RIO_LAP_LENGTH_METERS : TRACK_CURVE_CYCLE_METERS;
    for (let i = PLAYER_SPINE_IDX - 1; i >= 0; i--) {
      const zNext = this.spineZ[i + 1];
      const zCurr = this.spineZ[i];
      const dMeters = zCurr - zNext;
      const distBack = zCurr;
      const rawBackDist = state.distanceMeters - distBack;
      const backDist = ((rawBackDist % cycleLen) + cycleLen) % cycleLen;

      sampleTrackCurveInto(SCRATCH_CURVE, state.trackId, backDist, state.mirrorMode);

      heading -= SCRATCH_CURVE.curvature * dMeters * CURVE_YAW_GAIN;
      if (heading > 0.92) heading = 0.92;
      else if (heading < -0.92) heading = -0.92;

      cx -= Math.sin(heading) * dMeters;
      if (isRio) {
        cy = getRioElevationMeters(backDist) - rioPlayerElevY;
        this.spineHalfW[i] = getRioRoadWidthMeters(backDist) * 0.5;
        this.spinePitch[i] = Math.atan(getRioSlopeGrade(backDist));
      } else {
        const slope = getRoadSlopeAtDistance(backDist, state.trackId);
        cy -= slope * dMeters * SLOPE_ELEV_GAIN;
        this.spineHalfW[i] = baseHalfW;
        this.spinePitch[i] = slope * SLOPE_ELEV_GAIN;
      }

      this.spineX[i] = cx;
      this.spineY[i] = cy;
      this.spineHeading[i] = heading;
      this.spineCurvature[i] = SCRATCH_CURVE.curvature;
      this.spineRightX[i] = Math.cos(heading);
      this.spineRightZ[i] = Math.sin(heading);
      this.spineApex[i] = SCRATCH_CURVE.apexFactor;
    }
  }

  private sampleSpineAtZ(targetZ: number): typeof SCRATCH_SPINE_POINT {
    const firstZ = this.spineZ[0];
    const lastZ = this.spineZ[SPINE_COUNT - 1];
    if (targetZ >= firstZ) {
      SCRATCH_SPINE_POINT.x = this.spineX[0];
      SCRATCH_SPINE_POINT.y = this.spineY[0];
      SCRATCH_SPINE_POINT.z = firstZ;
      SCRATCH_SPINE_POINT.halfW = this.spineHalfW[0];
      SCRATCH_SPINE_POINT.heading = this.spineHeading[0];
      SCRATCH_SPINE_POINT.pitch = this.spinePitch[0];
      SCRATCH_SPINE_POINT.curvature = this.spineCurvature[0];
      SCRATCH_SPINE_POINT.rightX = this.spineRightX[0];
      SCRATCH_SPINE_POINT.rightZ = this.spineRightZ[0];
      SCRATCH_SPINE_POINT.apex = this.spineApex[0];
      return SCRATCH_SPINE_POINT;
    }
    if (targetZ <= lastZ) {
      const k = SPINE_COUNT - 1;
      SCRATCH_SPINE_POINT.x = this.spineX[k];
      SCRATCH_SPINE_POINT.y = this.spineY[k];
      SCRATCH_SPINE_POINT.z = lastZ;
      SCRATCH_SPINE_POINT.halfW = this.spineHalfW[k];
      SCRATCH_SPINE_POINT.heading = this.spineHeading[k];
      SCRATCH_SPINE_POINT.pitch = this.spinePitch[k];
      SCRATCH_SPINE_POINT.curvature = this.spineCurvature[k];
      SCRATCH_SPINE_POINT.rightX = this.spineRightX[k];
      SCRATCH_SPINE_POINT.rightZ = this.spineRightZ[k];
      SCRATCH_SPINE_POINT.apex = this.spineApex[k];
      return SCRATCH_SPINE_POINT;
    }

    let lo = 0;
    let hi = SPINE_COUNT - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.spineZ[mid] >= targetZ) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    const z0 = this.spineZ[lo];
    const z1 = this.spineZ[hi];
    const denom = z1 - z0;
    const t = Math.abs(denom) > 1e-5 ? (targetZ - z0) / denom : 0;

    SCRATCH_SPINE_POINT.x = this.spineX[lo] + (this.spineX[hi] - this.spineX[lo]) * t;
    SCRATCH_SPINE_POINT.y = this.spineY[lo] + (this.spineY[hi] - this.spineY[lo]) * t;
    SCRATCH_SPINE_POINT.z = targetZ;
    SCRATCH_SPINE_POINT.halfW = this.spineHalfW[lo] + (this.spineHalfW[hi] - this.spineHalfW[lo]) * t;
    SCRATCH_SPINE_POINT.heading =
      this.spineHeading[lo] + (this.spineHeading[hi] - this.spineHeading[lo]) * t;
    SCRATCH_SPINE_POINT.pitch =
      this.spinePitch[lo] + (this.spinePitch[hi] - this.spinePitch[lo]) * t;
    SCRATCH_SPINE_POINT.curvature =
      this.spineCurvature[lo] + (this.spineCurvature[hi] - this.spineCurvature[lo]) * t;
    SCRATCH_SPINE_POINT.rightX =
      this.spineRightX[lo] + (this.spineRightX[hi] - this.spineRightX[lo]) * t;
    SCRATCH_SPINE_POINT.rightZ =
      this.spineRightZ[lo] + (this.spineRightZ[hi] - this.spineRightZ[lo]) * t;
    SCRATCH_SPINE_POINT.apex = this.spineApex[lo] + (this.spineApex[hi] - this.spineApex[lo]) * t;
    return SCRATCH_SPINE_POINT;
  }

  private updateTrackMeshes(state: Renderer3DFrameState): void {
    const isRio = isRioCircuitTrack(state.trackId);
    const showViaductBorders = !isRio;
    this.leftShoulderRibbon.mesh.visible = showViaductBorders;
    this.rightShoulderRibbon.mesh.visible = showViaductBorders;
    this.leftCurbRibbon.mesh.visible = showViaductBorders;
    this.rightCurbRibbon.mesh.visible = showViaductBorders;
    this.leftWallBaseSlopeRibbon.mesh.visible = showViaductBorders;
    this.rightWallBaseSlopeRibbon.mesh.visible = showViaductBorders;
    this.leftWallRibbon.mesh.visible = showViaductBorders;
    this.rightWallRibbon.mesh.visible = showViaductBorders;
    this.leftWallCapRibbon.mesh.visible = showViaductBorders;
    this.rightWallCapRibbon.mesh.visible = showViaductBorders;
    this.leftDeckApronRibbon.mesh.visible = showViaductBorders;
    this.rightDeckApronRibbon.mesh.visible = showViaductBorders;
    this.viaductUndersideRibbon.mesh.visible = showViaductBorders;
    this.leftRailRibbon.mesh.visible = showViaductBorders;
    this.rightRailRibbon.mesh.visible = showViaductBorders;
    this.guardrailPosts.visible = showViaductBorders;
    this.curveReflectors.visible = showViaductBorders;

    const roadPos = this.roadRibbon.positions;
    const roadUv = this.roadRibbon.uvs;
    const lShoulderPos = this.leftShoulderRibbon.positions;
    const rShoulderPos = this.rightShoulderRibbon.positions;
    const lCurbPos = this.leftCurbRibbon.positions;
    const lCurbUv = this.leftCurbRibbon.uvs;
    const rCurbPos = this.rightCurbRibbon.positions;
    const rCurbUv = this.rightCurbRibbon.uvs;
    const lSlopePos = this.leftWallBaseSlopeRibbon.positions;
    const lSlopeUv = this.leftWallBaseSlopeRibbon.uvs;
    const rSlopePos = this.rightWallBaseSlopeRibbon.positions;
    const rSlopeUv = this.rightWallBaseSlopeRibbon.uvs;
    const lWallPos = this.leftWallRibbon.positions;
    const lWallUv = this.leftWallRibbon.uvs;
    const rWallPos = this.rightWallRibbon.positions;
    const rWallUv = this.rightWallRibbon.uvs;
    const lCapPos = this.leftWallCapRibbon.positions;
    const lCapUv = this.leftWallCapRibbon.uvs;
    const rCapPos = this.rightWallCapRibbon.positions;
    const rCapUv = this.rightWallCapRibbon.uvs;
    const lApronPos = this.leftDeckApronRibbon.positions;
    const lApronUv = this.leftDeckApronRibbon.uvs;
    const rApronPos = this.rightDeckApronRibbon.positions;
    const rApronUv = this.rightDeckApronRibbon.uvs;
    const underPos = this.viaductUndersideRibbon.positions;
    const underUv = this.viaductUndersideRibbon.uvs;
    const lRailPos = this.leftRailRibbon.positions;
    const lRailUv = this.leftRailRibbon.uvs;
    const rRailPos = this.rightRailRibbon.positions;
    const rRailUv = this.rightRailRibbon.uvs;

    const scrollDist = state.distanceMeters;

    for (let i = 0; i < SPINE_COUNT; i++) {
      const cx = this.spineX[i];
      const cy = this.spineY[i];
      const cz = this.spineZ[i];
      const hw = this.spineHalfW[i];
      const rx = this.spineRightX[i];
      const rz = this.spineRightZ[i];
      const apexLift = this.spineApex[i] * 0.042;

      const worldDistAtRow = scrollDist - cz;
      const roadV = worldDistAtRow / 36.0;
      const curbV = worldDistAtRow / 5.5;
      const wallV = worldDistAtRow / 7.5;
      const railV = worldDistAtRow / 4.5;

      const p0 = i * 6;
      const u0 = i * 4;

      const leftRoadX = cx - rx * hw;
      const leftRoadZ = cz - rz * hw;
      const rightRoadX = cx + rx * hw;
      const rightRoadZ = cz + rz * hw;

      roadPos[p0] = leftRoadX;
      roadPos[p0 + 1] = cy;
      roadPos[p0 + 2] = leftRoadZ;
      roadPos[p0 + 3] = rightRoadX;
      roadPos[p0 + 4] = cy;
      roadPos[p0 + 5] = rightRoadZ;

      roadUv[u0] = 0;
      roadUv[u0 + 1] = roadV;
      roadUv[u0 + 2] = 1;
      roadUv[u0 + 3] = roadV;

      // Narrow containment curbs & full lateral shoulders reaching outer retaining walls (±X)
      const exitFlare = this.getExitWallFlareAtDist(worldDistAtRow, state.isTunnel, state);
      const lWallDist = hw + CURB_WIDTH + RAIL_OFFSET;
      const rWallDist = lWallDist + exitFlare;
      const lWallX = cx - rx * lWallDist;
      const lWallZ = cz - rz * lWallDist;
      const rWallX = cx + rx * rWallDist;
      const rWallZ = cz + rz * rWallDist;

      // Continuous asphalt shoulders at y = cy (no air gap between road edge and outer wall base)
      lShoulderPos[p0] = lWallX;
      lShoulderPos[p0 + 1] = cy;
      lShoulderPos[p0 + 2] = lWallZ;
      lShoulderPos[p0 + 3] = leftRoadX;
      lShoulderPos[p0 + 4] = cy;
      lShoulderPos[p0 + 5] = leftRoadZ;

      rShoulderPos[p0] = rightRoadX;
      rShoulderPos[p0 + 1] = cy;
      rShoulderPos[p0 + 2] = rightRoadZ;
      rShoulderPos[p0 + 3] = rWallX;
      rShoulderPos[p0 + 4] = cy;
      rShoulderPos[p0 + 5] = rWallZ;

      // Sloped zebra curbs (y = +0.025 .. +0.123) above asphalt (y = 0)
      const lCurbOutX = cx - rx * (hw + CURB_WIDTH);
      const lCurbOutZ = cz - rz * (hw + CURB_WIDTH);
      const rCurbInX = cx + rx * (hw + exitFlare);
      const rCurbInZ = cz + rz * (hw + exitFlare);
      const rCurbOutX = cx + rx * (hw + CURB_WIDTH + exitFlare);
      const rCurbOutZ = cz + rz * (hw + CURB_WIDTH + exitFlare);
      const curbLowY = cy + 0.025;
      const curbTopY = cy + 0.025 + CURB_HEIGHT + apexLift;

      lCurbPos[p0] = lCurbOutX;
      lCurbPos[p0 + 1] = curbTopY;
      lCurbPos[p0 + 2] = lCurbOutZ;
      lCurbPos[p0 + 3] = leftRoadX;
      lCurbPos[p0 + 4] = curbLowY;
      lCurbPos[p0 + 5] = leftRoadZ;

      lCurbUv[u0] = 0;
      lCurbUv[u0 + 1] = curbV;
      lCurbUv[u0 + 2] = 1;
      lCurbUv[u0 + 3] = curbV;

      rCurbPos[p0] = rCurbInX;
      rCurbPos[p0 + 1] = curbLowY;
      rCurbPos[p0 + 2] = rCurbInZ;
      rCurbPos[p0 + 3] = rCurbOutX;
      rCurbPos[p0 + 4] = curbTopY;
      rCurbPos[p0 + 5] = rCurbOutZ;

      rCurbUv[u0] = 0;
      rCurbUv[u0 + 1] = curbV;
      rCurbUv[u0 + 2] = 1;
      rCurbUv[u0 + 3] = curbV;

      // Sloped concrete Jersey toe connecting curb outer edge seamlessly into retaining wall
      const toeTopY = cy + JERSEY_TOE_HEIGHT;
      lSlopePos[p0] = lWallX;
      lSlopePos[p0 + 1] = toeTopY;
      lSlopePos[p0 + 2] = lWallZ;
      lSlopePos[p0 + 3] = lCurbOutX;
      lSlopePos[p0 + 4] = curbTopY;
      lSlopePos[p0 + 5] = lCurbOutZ;

      lSlopeUv[u0] = 0.35;
      lSlopeUv[u0 + 1] = wallV;
      lSlopeUv[u0 + 2] = 0.05;
      lSlopeUv[u0 + 3] = wallV;

      rSlopePos[p0] = rCurbOutX;
      rSlopePos[p0 + 1] = curbTopY;
      rSlopePos[p0 + 2] = rCurbOutZ;
      rSlopePos[p0 + 3] = rWallX;
      rSlopePos[p0 + 4] = toeTopY;
      rSlopePos[p0 + 5] = rWallZ;

      rSlopeUv[u0] = 0.05;
      rSlopeUv[u0 + 1] = wallV;
      rSlopeUv[u0 + 2] = 0.35;
      rSlopeUv[u0 + 3] = wallV;

      // Grounded concrete viaduct retaining walls + top horizontal coping cap (width WALL_CAP_WIDTH)
      lWallPos[p0] = lWallX;
      lWallPos[p0 + 1] = cy + WALL_BOTTOM_Y;
      lWallPos[p0 + 2] = lWallZ;
      lWallPos[p0 + 3] = lWallX;
      lWallPos[p0 + 4] = cy + WALL_TOP_Y;
      lWallPos[p0 + 5] = lWallZ;

      lWallUv[u0] = 0;
      lWallUv[u0 + 1] = wallV;
      lWallUv[u0 + 2] = 1;
      lWallUv[u0 + 3] = wallV;

      rWallPos[p0] = rWallX;
      rWallPos[p0 + 1] = cy + WALL_TOP_Y;
      rWallPos[p0 + 2] = rWallZ;
      rWallPos[p0 + 3] = rWallX;
      rWallPos[p0 + 4] = cy + WALL_BOTTOM_Y;
      rWallPos[p0 + 5] = rWallZ;

      rWallUv[u0] = 1;
      rWallUv[u0 + 1] = wallV;
      rWallUv[u0 + 2] = 0;
      rWallUv[u0 + 3] = wallV;

      const capY = cy + WALL_TOP_Y;
      const lCapOutX = cx - rx * (lWallDist + WALL_CAP_WIDTH * 0.65);
      const lCapOutZ = cz - rz * (lWallDist + WALL_CAP_WIDTH * 0.65);
      const lCapInX = cx - rx * (lWallDist - WALL_CAP_WIDTH * 0.35);
      const lCapInZ = cz - rz * (lWallDist - WALL_CAP_WIDTH * 0.35);
      const rCapInX = cx + rx * (rWallDist - WALL_CAP_WIDTH * 0.35);
      const rCapInZ = cz + rz * (rWallDist - WALL_CAP_WIDTH * 0.35);
      const rCapOutX = cx + rx * (rWallDist + WALL_CAP_WIDTH * 0.65);
      const rCapOutZ = cz + rz * (rWallDist + WALL_CAP_WIDTH * 0.65);

      lCapPos[p0] = lCapOutX;
      lCapPos[p0 + 1] = capY;
      lCapPos[p0 + 2] = lCapOutZ;
      lCapPos[p0 + 3] = lCapInX;
      lCapPos[p0 + 4] = capY;
      lCapPos[p0 + 5] = lCapInZ;

      lCapUv[u0] = 0.85;
      lCapUv[u0 + 1] = wallV;
      lCapUv[u0 + 2] = 1.0;
      lCapUv[u0 + 3] = wallV;

      rCapPos[p0] = rCapInX;
      rCapPos[p0 + 1] = capY;
      rCapPos[p0 + 2] = rCapInZ;
      rCapPos[p0 + 3] = rCapOutX;
      rCapPos[p0 + 4] = capY;
      rCapPos[p0 + 5] = rCapOutZ;

      rCapUv[u0] = 1.0;
      rCapUv[u0 + 1] = wallV;
      rCapUv[u0 + 2] = 0.85;
      rCapUv[u0 + 3] = wallV;

      // Real elevated viaduct structural concrete fascia/aprons + bridge underside soffit
      const deckBottomY = cy + VIADUCT_DECK_BOTTOM_Y;
      const lDeckOutX = cx - rx * (lWallDist + VIADUCT_APRON_OUTSET);
      const lDeckOutZ = cz - rz * (lWallDist + VIADUCT_APRON_OUTSET);
      const rDeckOutX = cx + rx * (rWallDist + VIADUCT_APRON_OUTSET);
      const rDeckOutZ = cz + rz * (rWallDist + VIADUCT_APRON_OUTSET);

      lApronPos[p0] = lCapOutX;
      lApronPos[p0 + 1] = capY;
      lApronPos[p0 + 2] = lCapOutZ;
      lApronPos[p0 + 3] = lDeckOutX;
      lApronPos[p0 + 4] = deckBottomY;
      lApronPos[p0 + 5] = lDeckOutZ;

      lApronUv[u0] = 0.95;
      lApronUv[u0 + 1] = wallV;
      lApronUv[u0 + 2] = 0.05;
      lApronUv[u0 + 3] = wallV;

      rApronPos[p0] = rDeckOutX;
      rApronPos[p0 + 1] = deckBottomY;
      rApronPos[p0 + 2] = rDeckOutZ;
      rApronPos[p0 + 3] = rCapOutX;
      rApronPos[p0 + 4] = capY;
      rApronPos[p0 + 5] = rCapOutZ;

      rApronUv[u0] = 0.05;
      rApronUv[u0 + 1] = wallV;
      rApronUv[u0 + 2] = 0.95;
      rApronUv[u0 + 3] = wallV;

      underPos[p0] = lDeckOutX;
      underPos[p0 + 1] = deckBottomY;
      underPos[p0 + 2] = lDeckOutZ;
      underPos[p0 + 3] = rDeckOutX;
      underPos[p0 + 4] = deckBottomY;
      underPos[p0 + 5] = rDeckOutZ;

      underUv[u0] = 0;
      underUv[u0 + 1] = wallV;
      underUv[u0 + 2] = 1;
      underUv[u0 + 3] = wallV;

      // Single crisp metallic reflective guard-rail mounted inside the concrete retaining wall
      const lRailDist = lWallDist - 0.11;
      const rRailDist = rWallDist - 0.11;
      const lRailX = cx - rx * lRailDist;
      const lRailZ = cz - rz * lRailDist;
      const rRailX = cx + rx * rRailDist;
      const rRailZ = cz + rz * rRailDist;

      lRailPos[p0] = lRailX;
      lRailPos[p0 + 1] = cy + LOWER_RAIL_BOTTOM_Y;
      lRailPos[p0 + 2] = lRailZ;
      lRailPos[p0 + 3] = lRailX;
      lRailPos[p0 + 4] = cy + UPPER_RAIL_TOP_Y;
      lRailPos[p0 + 5] = lRailZ;

      lRailUv[u0] = 0;
      lRailUv[u0 + 1] = railV;
      lRailUv[u0 + 2] = 1;
      lRailUv[u0 + 3] = railV;

      rRailPos[p0] = rRailX;
      rRailPos[p0 + 1] = cy + UPPER_RAIL_TOP_Y;
      rRailPos[p0 + 2] = rRailZ;
      rRailPos[p0 + 3] = rRailX;
      rRailPos[p0 + 4] = cy + LOWER_RAIL_BOTTOM_Y;
      rRailPos[p0 + 5] = rRailZ;

      rRailUv[u0] = 1;
      rRailUv[u0 + 1] = railV;
      rRailUv[u0 + 2] = 0;
      rRailUv[u0 + 3] = railV;

      // Legacy shallow terrain strips remain hidden so the continuous ocean + lower city floor are unobstructed
    }

    this.roadRibbon.geometry.attributes.position.needsUpdate = true;
    this.roadRibbon.geometry.attributes.uv.needsUpdate = true;
    this.leftShoulderRibbon.geometry.attributes.position.needsUpdate = true;
    this.rightShoulderRibbon.geometry.attributes.position.needsUpdate = true;
    this.leftCurbRibbon.geometry.attributes.position.needsUpdate = true;
    this.leftCurbRibbon.geometry.attributes.uv.needsUpdate = true;
    this.rightCurbRibbon.geometry.attributes.position.needsUpdate = true;
    this.rightCurbRibbon.geometry.attributes.uv.needsUpdate = true;
    this.leftWallBaseSlopeRibbon.geometry.attributes.position.needsUpdate = true;
    this.leftWallBaseSlopeRibbon.geometry.attributes.uv.needsUpdate = true;
    this.rightWallBaseSlopeRibbon.geometry.attributes.position.needsUpdate = true;
    this.rightWallBaseSlopeRibbon.geometry.attributes.uv.needsUpdate = true;
    this.leftWallRibbon.geometry.attributes.position.needsUpdate = true;
    this.leftWallRibbon.geometry.attributes.uv.needsUpdate = true;
    this.rightWallRibbon.geometry.attributes.position.needsUpdate = true;
    this.rightWallRibbon.geometry.attributes.uv.needsUpdate = true;
    this.leftWallCapRibbon.geometry.attributes.position.needsUpdate = true;
    this.leftWallCapRibbon.geometry.attributes.uv.needsUpdate = true;
    this.rightWallCapRibbon.geometry.attributes.position.needsUpdate = true;
    this.rightWallCapRibbon.geometry.attributes.uv.needsUpdate = true;
    this.leftDeckApronRibbon.geometry.attributes.position.needsUpdate = true;
    this.leftDeckApronRibbon.geometry.attributes.uv.needsUpdate = true;
    this.rightDeckApronRibbon.geometry.attributes.position.needsUpdate = true;
    this.rightDeckApronRibbon.geometry.attributes.uv.needsUpdate = true;
    this.viaductUndersideRibbon.geometry.attributes.position.needsUpdate = true;
    this.viaductUndersideRibbon.geometry.attributes.uv.needsUpdate = true;
    this.leftRailRibbon.geometry.attributes.position.needsUpdate = true;
    this.leftRailRibbon.geometry.attributes.uv.needsUpdate = true;
    this.rightRailRibbon.geometry.attributes.position.needsUpdate = true;
    this.rightRailRibbon.geometry.attributes.uv.needsUpdate = true;
    this.leftTerrainRibbon.mesh.visible = false;
    this.rightTerrainRibbon.mesh.visible = false;
    this.oceanRibbon.mesh.visible = false;

    // Guardrail vertical brackets & spaced orange curve reflectors continuously behind and ahead
    const postSpacing = 11.0;
    const firstPostOffset = -(scrollDist % postSpacing);
    let postIdx = 0;
    let reflIdx = 0;
    for (let k = -6; k < 24 && postIdx + 1 < GUARDRAIL_POST_POOL; k++) {
      const zPos = firstPostOffset - k * postSpacing;
      if (zPos > 58 || zPos < -226) continue;
      const sp = this.sampleSpineAtZ(zPos);
      const exitFlare = this.getExitWallFlareAtDist(scrollDist - zPos, state.isTunnel, state);
      const lLat = sp.halfW + CURB_WIDTH + RAIL_OFFSET - 0.04;
      const rLat = lLat + exitFlare;
      SCRATCH_EULER.set(0, -sp.heading, 0);
      SCRATCH_QUAT.setFromEuler(SCRATCH_EULER);

      const lxPost = sp.x - sp.rightX * lLat;
      const lyPost = sp.y + 0.52;
      const lzPost = sp.z - sp.rightZ * lLat;
      SCRATCH_V3_A.set(lxPost, lyPost, lzPost);
      SCRATCH_V3_B.set(1, 1, 1);
      SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
      this.guardrailPosts.setMatrixAt(postIdx++, SCRATCH_MAT4);

      const rxPost = sp.x + sp.rightX * rLat;
      const ryPost = sp.y + 0.52;
      const rzPost = sp.z + sp.rightZ * rLat;
      SCRATCH_V3_A.set(rxPost, ryPost, rzPost);
      SCRATCH_V3_B.set(1, 1, 1);
      SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
      this.guardrailPosts.setMatrixAt(postIdx++, SCRATCH_MAT4);

      // Place crisp glowing orange reflectors mounted atop the retaining walls on curves
      if (Math.abs(sp.curvature) > 0.075 && reflIdx + 1 < CURVE_REFLECTOR_POOL) {
        const lReflLat = sp.halfW + CURB_WIDTH + RAIL_OFFSET - 0.08;
        const rReflLat = lReflLat + exitFlare;
        const lxRefl = sp.x - sp.rightX * lReflLat;
        const lyRefl = sp.y + 1.04;
        const lzRefl = sp.z - sp.rightZ * lReflLat;
        SCRATCH_V3_A.set(lxRefl, lyRefl, lzRefl);
        SCRATCH_V3_B.set(1, 1, 1);
        SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
        this.curveReflectors.setMatrixAt(reflIdx++, SCRATCH_MAT4);

        const rxRefl = sp.x + sp.rightX * rReflLat;
        const ryRefl = sp.y + 1.04;
        const rzRefl = sp.z + sp.rightZ * rReflLat;
        SCRATCH_V3_A.set(rxRefl, ryRefl, rzRefl);
        SCRATCH_V3_B.set(1, 1, 1);
        SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
        this.curveReflectors.setMatrixAt(reflIdx++, SCRATCH_MAT4);
      }
    }
    this.guardrailPosts.count = postIdx;
    this.guardrailPosts.instanceMatrix.needsUpdate = true;

    this.curveReflectors.count = reflIdx;
    this.curveReflectors.instanceMatrix.needsUpdate = true;

    // Staggered anti-z-fighting lane divider dashes (skipped when baked into seamless PBR asphalt)
    if (this.laneDashMesh.visible) {
      const dashSpacing = 8.0;
      const firstDashIdx = Math.floor(scrollDist / dashSpacing);
      let dashIdx = 0;
      for (let k = -8; k < 36 && dashIdx + 1 < LANE_DASH_POOL; k++) {
        const distMeters = (firstDashIdx + k) * dashSpacing;
        const ahead = distMeters - scrollDist;
        if (ahead < -58 || ahead > 220) continue;
        const sp = this.sampleSpineAtZ(-ahead);
        const divLat = sp.halfW / 3;
        SCRATCH_EULER.set(sp.pitch * 0.65, -sp.heading, 0, 'YXZ');
        SCRATCH_QUAT.setFromEuler(SCRATCH_EULER);
        SCRATCH_V3_B.set(1, 1, 1);

        SCRATCH_V3_A.set(sp.x - sp.rightX * divLat, sp.y + 0.017, sp.z - sp.rightZ * divLat);
        SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
        this.laneDashMesh.setMatrixAt(dashIdx++, SCRATCH_MAT4);

        SCRATCH_V3_A.set(sp.x + sp.rightX * divLat, sp.y + 0.017, sp.z + sp.rightZ * divLat);
        SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
        this.laneDashMesh.setMatrixAt(dashIdx++, SCRATCH_MAT4);
      }
      this.laneDashMesh.count = dashIdx;
      this.laneDashMesh.instanceMatrix.needsUpdate = true;
    }

    // Staggered anti-z-fighting directional highway arrows (skipped when baked into seamless PBR asphalt)
    if (this.roadArrowMesh.visible) {
      const arrowSpacing = 36.0;
      const firstArrowIdx = Math.floor(scrollDist / arrowSpacing);
      let arrowIdx = 0;
      for (let k = -2; k < 10 && arrowIdx + 1 < ROAD_ARROW_POOL; k++) {
        const distMeters = (firstArrowIdx + k) * arrowSpacing + 12.0;
        const ahead = distMeters - scrollDist;
        if (ahead < -56 || ahead > 218) continue;
        const sp = this.sampleSpineAtZ(-ahead);
        const laneLat = (sp.halfW * 2) / 3;
        SCRATCH_EULER.set(sp.pitch * 0.65, -sp.heading, 0, 'YXZ');
        SCRATCH_QUAT.setFromEuler(SCRATCH_EULER);
        SCRATCH_V3_B.set(1, 1, 1);

        SCRATCH_V3_A.set(sp.x - sp.rightX * laneLat, sp.y + 0.022, sp.z - sp.rightZ * laneLat);
        SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
        this.roadArrowMesh.setMatrixAt(arrowIdx++, SCRATCH_MAT4);

        SCRATCH_V3_A.set(sp.x + sp.rightX * laneLat, sp.y + 0.022, sp.z + sp.rightZ * laneLat);
        SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
        this.roadArrowMesh.setMatrixAt(arrowIdx++, SCRATCH_MAT4);
      }
      this.roadArrowMesh.count = arrowIdx;
      this.roadArrowMesh.instanceMatrix.needsUpdate = true;
    }

    // Reflective Cat's Eyes road studs continuously behind and ahead (y = +0.026)
    const catsEyeSpacing = 9.0;
    const firstStudIdx = Math.floor(scrollDist / catsEyeSpacing);
    let studIdx = 0;
    for (let k = -7; k < 29 && studIdx + 1 < CATS_EYE_POOL; k++) {
      const distMeters = (firstStudIdx + k) * catsEyeSpacing;
      const ahead = distMeters - scrollDist;
      if (ahead < -58 || ahead > 220) continue;
      const sp = this.sampleSpineAtZ(-ahead);
      const divLat = sp.halfW / 3;
      SCRATCH_EULER.set(sp.pitch * 0.65, -sp.heading, 0, 'YXZ');
      SCRATCH_QUAT.setFromEuler(SCRATCH_EULER);
      SCRATCH_V3_B.set(1, 1, 1);

      SCRATCH_V3_A.set(sp.x - sp.rightX * divLat, sp.y + 0.026, sp.z - sp.rightZ * divLat);
      SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
      this.catsEyes.setMatrixAt(studIdx++, SCRATCH_MAT4);

      SCRATCH_V3_A.set(sp.x + sp.rightX * divLat, sp.y + 0.026, sp.z + sp.rightZ * divLat);
      SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
      this.catsEyes.setMatrixAt(studIdx++, SCRATCH_MAT4);
    }
    this.catsEyes.count = studIdx;
    this.catsEyes.instanceMatrix.needsUpdate = true;
  }

  private updateBiomePalette(state: Renderer3DFrameState): void {
    if (isRioCircuitTrack(state.trackId)) {
      this.lastFogTrackId = state.trackId;
      this.lastTunnelFogMode = -1;
      sampleRioAtmosphereInto(this.rioAtmosScratch, state.distanceMeters);
      const a = this.rioAtmosScratch;

      const uniforms = this.skyDomeMat.uniforms;
      (uniforms.uHorizonColor.value as THREE.Color).setRGB(
        a.skyHorR,
        a.skyHorG,
        a.skyHorB,
        THREE.SRGBColorSpace
      );
      (uniforms.uMidColor.value as THREE.Color).setRGB(
        a.skyMidR,
        a.skyMidG,
        a.skyMidB,
        THREE.SRGBColorSpace
      );
      (uniforms.uZenithColor.value as THREE.Color).setRGB(
        a.skyTopR,
        a.skyTopG,
        a.skyTopB,
        THREE.SRGBColorSpace
      );
      (uniforms.uGlowColor.value as THREE.Color).setRGB(
        a.sunR,
        a.sunG,
        a.sunB,
        THREE.SRGBColorSpace
      );
      (uniforms.uSecondaryGlowColor.value as THREE.Color).setRGB(
        a.skyHorR,
        a.skyHorG,
        a.skyHorB,
        THREE.SRGBColorSpace
      );
      (uniforms.uGlowDir.value as THREE.Vector3)
        .set(a.sunPosX, a.sunPosY, a.sunPosZ)
        .normalize();
      uniforms.uGlowStrength.value = 0.85;
      uniforms.uMaxLuma.value = 1.35;
      uniforms.uStarOpacity.value = a.starOpacity;
      uniforms.uUseSkyboxTex.value = 0.0;

      this.horizonRingMesh.visible = false;
      this.cableStayedBridgeGroup.visible = false;

      // Dynamic Rio directional + hemisphere lighting reflected on all cars' clearcoat
      this.hemiLight.color.setRGB(a.hemiSkyR, a.hemiSkyG, a.hemiSkyB, THREE.SRGBColorSpace);
      this.hemiLight.groundColor.setRGB(
        a.hemiGndR,
        a.hemiGndG,
        a.hemiGndB,
        THREE.SRGBColorSpace
      );
      this.hemiLight.intensity = a.hemiIntensity;
      this.dirLight.color.setRGB(a.sunR, a.sunG, a.sunB, THREE.SRGBColorSpace);
      this.dirLight.intensity = a.sunIntensity;
      this.renderer.toneMappingExposure = a.exposure;

      if (this.roadRibbon.mesh.material !== this.rioRoadMat) {
        this.roadRibbon.mesh.material = this.rioRoadMat;
      }
      this.rioRoadMat.color.setRGB(
        a.asphaltReflectTintR,
        a.asphaltReflectTintG,
        a.asphaltReflectTintB,
        THREE.SRGBColorSpace
      );
      this.rioRoadMat.roughness = a.asphaltRoughness;

      this.playerRimUniforms.uRimColor.value.setRGB(
        a.rimR,
        a.rimG,
        a.rimB,
        THREE.SRGBColorSpace
      );
      this.playerRimUniforms.uRimStrength.value = a.rimStrength;
      this.npcRimUniforms.uRimColor.value.setRGB(
        a.rimR,
        a.rimG,
        a.rimB,
        THREE.SRGBColorSpace
      );
      this.npcRimUniforms.uRimStrength.value = a.rimStrength * 0.85;

      this.fog.color.setRGB(a.fogR, a.fogG, a.fogB, THREE.SRGBColorSpace);
      this.fog.density = THREE.MathUtils.clamp(1.25 / Math.max(95, a.fogFar), 0.0024, 0.0115);
      if (this.scene.background instanceof THREE.Color) {
        this.scene.background.setRGB(a.fogR, a.fogG, a.fogB, THREE.SRGBColorSpace);
      }
      return;
    }

    const theme: UrbanExpresswayTheme = 'night_neon';
    const climate: ActiveClimate = 'rain';
    const tunnelFogMode = state.isTunnel ? 2 : 0;

    // Zero-allocation fast path: update night Shuto Expressway C1 lighting, SkyDome & FogExp2 only when tunnel state changes
    if (
      theme === this.activeUrbanTheme &&
      climate === this.activeClimate &&
      tunnelFogMode === this.lastTunnelFogMode &&
      state.trackId === this.lastFogTrackId &&
      state.biomeKind === this.lastFogBiome
    ) {
      return;
    }
    this.activeUrbanTheme = theme;
    this.activeClimate = climate;
    this.lastTunnelFogMode = tunnelFogMode;
    this.lastFogTrackId = state.trackId;
    this.lastFogBiome = state.biomeKind;

    // 1. Nocturnal Coastal Gradient SkyDome + Matched FogExp2 (Ocean Drive '86)
    const uniforms = this.skyDomeMat.uniforms;
    (uniforms.uHorizonColor.value as THREE.Color).setHex(NIGHT_FOG_HEX);
    (uniforms.uMidColor.value as THREE.Color).setHex(0x0c1934);
    (uniforms.uZenithColor.value as THREE.Color).setHex(0x040814);
    (uniforms.uGlowColor.value as THREE.Color).setHex(0x284e88);
    (uniforms.uSecondaryGlowColor.value as THREE.Color).setHex(0x6e4728);
    (uniforms.uGlowDir.value as THREE.Vector3).set(0.14, 0.05, -0.99).normalize();
    uniforms.uGlowStrength.value = 0.44;
    uniforms.uMaxLuma.value = 0.58;
    uniforms.uStarOpacity.value = 1.0;
    uniforms.uUseSkyboxTex.value = this.hasLoadedSkyboxTex ? 1.0 : 0.0;

    this.horizonRingMesh.visible = true;
    this.horizonRingMat.color.setHex(NIGHT_BG_HEX);
    this.lowerCityMat.color.setHex(0x8ea4c2);
    this.coastalOceanMat.color.setHex(0xc2d8f0);
    this.cableStayedBridgeGroup.visible = true;
    this.bridgeDeckLightsMat.color.setHex(0xf4c26b);

    // Clean arcade PBR race lighting rig: balanced cool sky HemisphereLight + crisp warm-white DirectionalLight
    this.hemiLight.color.setHex(0xd4e6fa);
    this.hemiLight.groundColor.setHex(0x1b2436);
    this.hemiLight.intensity = 0.56;
    this.dirLight.color.setHex(0xfffaf2);
    this.dirLight.intensity = 1.48;
    this.dirLight.position.set(-14, 15, 10);
    this.renderer.toneMappingExposure = 1.06;

    if (this.roadRibbon.mesh.material !== this.wetRoadMat) {
      this.roadRibbon.mesh.material = this.wetRoadMat;
    }
    this.wetRoadMat.color.setHex(0xd4dce8);
    this.concreteWallMat.color.setHex(0xd0d8e6);
    this.railMat.color.setHex(0xdce6f2);

    this.towerBodyMats[0].color.setHex(0xd0ddef);
    this.towerBodyMats[1].color.setHex(0xc2cfe0);
    this.towerBodyMats[2].color.setHex(0xbac8dc);
    this.towerBodyMats[3].color.setHex(0xb8c8de);
    this.windowPrimaryMat.color.setHex(0xf5b841);
    this.windowSecondaryMat.color.setHex(0xcbd5e1);
    this.windowAccentMat.color.setHex(0xe2e8f0);
    this.lampPoleMat.color.setHex(0x263244);
    this.lampGlowMat.color.setHex(0xf4ecd8);
    this.lampGlowAmberMat.color.setHex(0xf4c26b);
    this.lampHaloMat.color.setHex(0xefe3c8);
    this.lampHaloAmberMat.color.setHex(0xf4c26b);

    // Subtle neutral rim edge highlight so bodywork paint colors stay 100% faithful
    this.playerRimUniforms.uRimColor.value.setHex(0xe8edf5);
    this.playerRimUniforms.uRimStrength.value = 0.08;
    this.npcRimUniforms.uRimColor.value.setHex(0xe8edf5);
    this.npcRimUniforms.uRimStrength.value = 0.08;

    if (state.isTunnel) {
      this.fog.color.setHex(TUNNEL_FOG_HEX);
      this.fog.density = TUNNEL_FOG_EXP2_DENSITY;
      if (this.scene.background instanceof THREE.Color) {
        this.scene.background.setHex(TUNNEL_FOG_HEX);
      }
    } else {
      this.fog.color.setHex(NIGHT_FOG_HEX);
      this.fog.density = FOG_EXP2_DENSITY_NIGHT;
      if (this.scene.background instanceof THREE.Color) {
        this.scene.background.setHex(NIGHT_FOG_HEX);
      }
    }
  }

  // ==================== PLAYER 3D CAR & PULSO RING ====================

  private updatePlayerCar(state: Renderer3DFrameState): void {
    const p = state.player;
    const dt = Math.max(0.001, Math.min(0.05, state.dt));

    if (p.carColorHex && p.carColorHex !== this.lastPlayerPaintHex) {
      this.lastPlayerPaintHex = p.carColorHex;
      if (
        p.carColorHex === '#ef4444' ||
        p.carColorHex === '#EF4444' ||
        p.carColorHex === '#dc2626' ||
        p.carColorHex === '#E11D2A' ||
        p.carColorHex === '#e11d2a'
      ) {
        this.playerPaintMat.color.setHex(0xe11d2a);
      } else {
        this.playerPaintMat.color.set(p.carColorHex);
      }
    }

    const isShowroom = state.phase === 'title' || state.phase === 'garage';
    const isRio = isRioCircuitTrack(state.trackId);
    const rushActive = !isShowroom && p.rushActive;
    const worldX = isShowroom ? 0 : p.roadOffsetX * this.activeLatScale;
    const jumpHeight = isShowroom
      ? 0
      : rushActive
        ? Math.max(0, p.rushAltitudeM)
        : Math.max(0, p.jumpZ * 0.085);
    this.playerRoot.position.set(worldX, jumpHeight, 0);
    if (isShowroom) {
      // Dark nocturnal showroom rig: Front 3/4 Key Light + Rear-Upper Rim Light focused strictly on turntable center
      this.dirLight.position.set(-4.6, 5.8, 6.2);
      this.dirLight.target.position.set(0, 0.58, 0);
      this.garageRimLight.position.set(2.4, 5.4, -6.2);
      this.garageRimLight.target.position.set(0, 0.72, 0);
    } else if (isRio) {
      // Follow active Rio sector sun angle (Zona Sul golden afternoon / Tijuca forest canopy / Barra low sunset)
      this.dirLight.position.set(
        worldX + this.rioAtmosScratch.sunPosX,
        this.rioAtmosScratch.sunPosY,
        this.rioAtmosScratch.sunPosZ
      );
      this.dirLight.target.position.set(worldX, 0.3, 0);
    } else {
      // Keep 3/4 lateral-diagonal directional key light tracking player across all lanes (zero allocations)
      this.dirLight.position.set(worldX - 15, 14, 11);
      this.dirLight.target.position.set(worldX, 0.3, 0);
    }

    // Keep player car solidly visible (never flicker/blink during collision grace period)
    this.playerRoot.visible = true;

    const steerInput = THREE.MathUtils.clamp(p.steerAngle, -1, 1);
    const hasDrift = state.vfx.isDrifting || state.vfx.skidDir !== 0;
    const absDrift = Math.abs(p.driftAngle);
    const driftIntensity = hasDrift
      ? absDrift > 1e-4
        ? THREE.MathUtils.clamp(absDrift / 0.42, 0, 1)
        : state.vfx.skidDir !== 0
          ? 1
          : 0
      : 0;
    const driftSign = hasDrift
      ? absDrift > 1e-4
        ? Math.sign(p.driftAngle)
        : state.vfx.skidDir !== 0
          ? state.vfx.skidDir
          : Math.sign(steerInput)
      : 0;

    // 1. Suspension weight transfer kinematics on chassisGroup (leans toward outside of curve, squats on Nitro, dives on brake)
    const curveRoll = isRio
      ? -state.camera.currentCurvature * THREE.MathUtils.clamp(p.speedKmh / 350, 0, 1) * 0.055
      : 0;
    const targetRoll = THREE.MathUtils.clamp(
      steerInput * 0.075 + driftSign * driftIntensity * 0.045 + curveRoll,
      -0.135,
      0.135
    );
    const brakeInput = p.isBraking ? 1 : p.isDecelerating ? 0.35 : 0;
    const throttleOrNitro = p.nosActive
      ? 1
      : !p.isBraking && !p.isDecelerating && state.phase === 'playing' && p.speedKmh > 10
        ? THREE.MathUtils.clamp(0.4 + p.rpm * 0.6, 0, 1)
        : 0;
    const accelSquat = p.nosActive ? 0.048 : throttleOrNitro * 0.022;
    const targetPitch = accelSquat - brakeInput * (isRio ? 0.064 : 0.052);

    const maxTotalYawDeg = PLAYER_YAW_MAX_DEG + PLAYER_YAW_DRIFT_EXTRA_DEG;
    const targetYawDeg = THREE.MathUtils.clamp(
      steerInput * PLAYER_YAW_MAX_DEG +
        driftIntensity * driftSign * PLAYER_YAW_DRIFT_EXTRA_DEG,
      -maxTotalYawDeg,
      maxTotalYawDeg
    );
    const targetYawRad = -THREE.MathUtils.degToRad(targetYawDeg);

    const rollAlpha = 1 - Math.exp(-9.5 * dt);
    const pitchAlpha = 1 - Math.exp(-9.0 * dt);
    const yawAlpha = 1 - Math.exp(-dt / PLAYER_YAW_SMOOTH_TAU);
    this.smoothBodyRoll += (targetRoll - this.smoothBodyRoll) * rollAlpha;
    this.smoothBodyPitch += (targetPitch - this.smoothBodyPitch) * pitchAlpha;
    this.smoothBodyYaw += (targetYawRad - this.smoothBodyYaw) * yawAlpha;
    if (targetYawRad === 0 && Math.abs(this.smoothBodyYaw) < 1e-4) {
      this.smoothBodyYaw = 0;
    }

    if (isShowroom) {
      // Rotate turntable platform and selected car in perfect sync (auto-spin + manual drag momentum)
      if (!this.garageIsDragging) {
        this.garageTurntableDragVel *= Math.exp(-6.5 * dt);
        if (Math.abs(this.garageTurntableDragVel) < 0.002) {
          this.garageTurntableDragVel = 0;
        }
        this.garageTurntableAngle += (0.28 + this.garageTurntableDragVel) * dt;
      }
      if (this.garageTurntableGroup) {
        this.garageTurntableGroup.rotation.y = this.garageTurntableAngle;
      }
      if (this.garageTurntableHaloMat) {
        this.garageTurntableHaloMat.opacity = 0.40 + 0.06 * Math.sin(state.animTime * 2.4);
      }
      this.smoothBodyRoll = 0;
      this.smoothBodyPitch = 0;
      this.smoothBodyYaw = 0;
      this.smoothChassisVibY = 0;
      this.playerRoot.rotation.set(0, this.garageTurntableAngle, 0);
      this.chassisGroup.rotation.set(0, 0, 0);
      this.chassisGroup.position.y = 0;
    } else if (rushActive) {
      const crashSpin = p.crashTimer > 0 ? p.crashTimer * 9.5 : 0;
      this.playerRoot.rotation.set(
        p.rushVisualPitch,
        this.smoothBodyYaw + crashSpin,
        0
      );
      this.chassisGroup.rotation.set(0, 0, p.rushVisualRoll);

      // Long-travel damped spring squat/rebound + subtle >250 km/h tire vibration while grounded
      const highSpeedNorm =
        state.phase === 'playing' && p.rushIsGrounded && p.speedKmh > 250
          ? THREE.MathUtils.clamp((p.speedKmh - 250) / 130, 0.25, 1)
          : 0;
      const targetVibY =
        highSpeedNorm > 0
          ? (Math.sin(state.animTime * 48) * 0.65 + Math.cos(state.animTime * 79) * 0.35) *
            (0.0048 * highSpeedNorm)
          : 0;
      const vibAlpha = 1 - Math.exp(-18 * dt);
      this.smoothChassisVibY += (targetVibY - this.smoothChassisVibY) * vibAlpha;
      const suspY = THREE.MathUtils.clamp(p.rushSuspensionOffsetY, -0.30, 0.15);
      this.chassisGroup.position.y = THREE.MathUtils.clamp(
        suspY + this.smoothChassisVibY,
        -0.31,
        0.16
      );
    } else {
      const crashSpin = p.crashTimer > 0 ? p.crashTimer * 9.5 : 0;
      this.playerRoot.rotation.set(
        this.spinePitch[PLAYER_SPINE_IDX] * (isRio ? 1.0 : 0.5),
        this.smoothBodyYaw + crashSpin,
        p.airborneRollAngle || 0
      );
      this.chassisGroup.rotation.set(this.smoothBodyPitch, 0, this.smoothBodyRoll);

      // High-speed (> 250 km/h) suspension micro-vibration along local Y (strictly <= 0.005)
      const highSpeedNorm =
        state.phase === 'playing' && p.speedKmh > 250
          ? THREE.MathUtils.clamp((p.speedKmh - 250) / 130, 0.25, 1)
          : 0;
      const targetVibY =
        highSpeedNorm > 0
          ? (Math.sin(state.animTime * 48) * 0.65 + Math.cos(state.animTime * 79) * 0.35) *
            (0.0048 * highSpeedNorm)
          : 0;
      const vibAlpha = 1 - Math.exp(-18 * dt);
      this.smoothChassisVibY += (targetVibY - this.smoothChassisVibY) * vibAlpha;
      this.chassisGroup.position.y = THREE.MathUtils.clamp(this.smoothChassisVibY, -0.005, 0.005);
    }

    // Grounded contact shadow anchored strictly to asphalt y = roadY + 0.02:
    // In Rush N64 mode, altitude expands shadow slightly while reducing opacity for depth reading
    const shadowScale = rushActive
      ? 1.0 + Math.min(0.45, jumpHeight * 0.048)
      : Math.max(0.45, 1 - jumpHeight * 0.09);
    const builtCar = this.activeBuiltCar;
    if (builtCar && this.hasPlayerGlb) {
      builtCar.contactShadowMesh.visible = true;
      builtCar.contactShadowMesh.position.y = isShowroom ? 0.004 : -jumpHeight + 0.02;
      builtCar.contactShadowMesh.rotation.x = rushActive
        ? this.spinePitch[PLAYER_SPINE_IDX] - this.playerRoot.rotation.x
        : 0;
      builtCar.contactShadowMesh.scale.set(
        isShowroom ? 1 : shadowScale,
        1,
        isShowroom ? 1 : shadowScale
      );
      builtCar.contactShadowMat.opacity = isShowroom
        ? 1.0
        : rushActive
          ? THREE.MathUtils.clamp(1.0 - jumpHeight * 0.105, 0.14, 1.0)
          : THREE.MathUtils.clamp(1.0 - jumpHeight * 0.24, 0.14, 1.0);
      this.playerShadowMesh.visible = false;
      for (let i = 0; i < this.playerWheelShadowMeshes.length; i++) {
        this.playerWheelShadowMeshes[i].visible = false;
      }
    } else {
      this.playerShadowMesh.visible = this.hasPlayerGlb;
      this.playerShadowMesh.position.y = -jumpHeight + 0.02;
      this.playerShadowMesh.scale.set(
        this.playerShadowBaseW * shadowScale,
        1,
        this.playerShadowBaseL * shadowScale
      );
      this.playerShadowMat.opacity = rushActive
        ? THREE.MathUtils.clamp(0.88 - jumpHeight * 0.095, 0.12, 0.88)
        : THREE.MathUtils.clamp(0.86 - jumpHeight * 0.22, 0.12, 0.86);

      const tireAoVisible = this.hasPlayerGlb && jumpHeight < 1.2;
      this.playerWheelShadowMat.opacity = THREE.MathUtils.clamp(0.92 - jumpHeight * 0.42, 0.0, 0.92);
      for (let i = 0; i < this.playerWheelShadowMeshes.length; i++) {
        const wheelShadow = this.playerWheelShadowMeshes[i];
        const spec = this.playerWheelShadowSpecs[i];
        wheelShadow.visible = tireAoVisible;
        if (tireAoVisible) {
          wheelShadow.position.set(spec.x, -jumpHeight + 0.012, spec.z);
          wheelShadow.scale.set(spec.w * shadowScale, 1, spec.l * shadowScale);
        }
      }
    }

    const showHeadlights =
      this.hasPlayerGlb && state.phase === 'playing' && p.crashTimer <= 0 && jumpHeight < 0.45;
    this.playerHeadlightGroup.visible = showHeadlights;
    if (showHeadlights) {
      this.playerHeadlightGroup.position.set(0, -jumpHeight, 0);
      this.playerHeadlightGroup.rotation.set(0, 0, 0);
      const inTunnelNow = state.isTunnel || this.isDistInTunnel(state.distanceMeters, state);
      this.playerHeadlightMat.opacity = isRio
        ? this.rioAtmosScratch.headlightOpacity
        : inTunnelNow
          ? 0.36
          : 0.30;
    }

    // 2. Front steering (FL/FR up to ±0.45 rad with drift counter-steer) & 4-wheel speed-synced rolling
    const speedMps = isShowroom ? 0 : p.speedKmh / 3.6;
    const wheelRadius =
      this.hasPlayerGlb && this.playerGlbWheelSpinPivots.length > 0
        ? this.playerGlbWheelRadius
        : 0.36;
    this.wheelSpinRad = (this.wheelSpinRad + (speedMps / wheelRadius) * dt) % (Math.PI * 2);

    const targetFrontSteerRad = isShowroom
      ? 0
      : THREE.MathUtils.clamp(
          -steerInput * 0.45 + driftSign * driftIntensity * 0.22,
          -0.45,
          0.45
        );
    const wheelSteerAlpha = 1 - Math.exp(-16 * dt);
    this.smoothWheelSteerRad += (targetFrontSteerRad - this.smoothWheelSteerRad) * wheelSteerAlpha;

    for (let i = 0; i < this.playerWheels.length; i++) {
      this.playerWheels[i].rotation.x = -this.wheelSpinRad;
    }
    for (let i = 0; i < this.playerFrontSteerPivots.length; i++) {
      this.playerFrontSteerPivots[i].rotation.y = this.smoothWheelSteerRad;
    }
    for (let i = 0; i < this.playerGlbWheelSpinPivots.length; i++) {
      this.playerGlbWheelSpinPivots[i].rotation.x = -this.wheelSpinRad;
    }
    for (let i = 0; i < this.playerGlbFrontSteerPivots.length; i++) {
      this.playerGlbFrontSteerPivots[i].rotation.y = this.smoothWheelSteerRad;
    }

    this.updateVehicleLights(state, isShowroom, dt);

    // Blue + orange exhaust flames on Nitro or gear shift (NEVER alters bodywork paint color)
    if (state.phase === 'playing' && p.speedKmh > 40 && p.gear !== this.lastPlayerGear) {
      this.localBackfireTimer = 0.24;
    }
    this.lastPlayerGear = p.gear;
    this.localBackfireTimer = Math.max(0, this.localBackfireTimer - dt);

    const showFlames =
      state.phase === 'playing' &&
      this.hasPlayerGlb &&
      (p.nosActive || p.shiftFlameTimer > 0 || this.localBackfireTimer > 0);
    this.playerNitroGroup.visible = showFlames;
    if (showFlames) {
      const oscA = 1 + 0.14 * Math.sin(state.animTime * 74);
      const oscB = 1 + 0.14 * Math.cos(state.animTime * 92 + 0.7);
      const baseLen = p.nosActive ? 0.88 : 0.52;
      const wScale = p.nosActive ? 0.86 : 0.66;
      const lenOuter = Math.min(1.04, baseLen * oscA);
      const lenMid = Math.min(1.02, baseLen * oscB);
      this.playerNitroOuterMat.opacity = p.nosActive
        ? 0.56 + 0.08 * Math.sin(state.animTime * 64)
        : 0.38;
      this.playerNitroMidMat.opacity = p.nosActive
        ? 0.68 + 0.08 * Math.cos(state.animTime * 78)
        : 0.44;
      this.playerBackfireGlowMat.color.setHex(p.nosActive ? 0x38bdf8 : 0xff7a1a);
      this.playerBackfireGlowMat.opacity = p.nosActive ? 0.64 : 0.48;
      const backfireGlowScale = p.nosActive ? 0.86 + 0.16 * oscA : 0.68 + 0.14 * oscB;
      for (let i = 0; i < this.playerNitroOuterMeshes.length; i++) {
        this.playerNitroOuterMeshes[i].scale.set(wScale * oscA, wScale * oscA, lenOuter);
        this.playerNitroMidMeshes[i].scale.set(wScale * oscB, wScale * oscB, lenMid);
        this.playerNitroInnerMeshes[i].scale.set(wScale * oscB, wScale * oscB, lenMid);
        this.playerBackfireGlowMeshes[i].scale.set(backfireGlowScale, backfireGlowScale, 1);
      }
    }

    // Never apply colored Nitro or drift tint to car bodywork
    this.nitroRimFlashProgress = 0;
    this.playerRimUniforms.uNitroRimBoost.value = 0;

    // Jammer EMP pulse removed in solo mode
    this.jammerRingGroup.visible = false;

    // Stage 3: Thin 2D Border Manga Speed Lines overlay (max opacity 0.45) + subtle 3D edge speed lines
    const speedRatio = p.maxSpeedKmh > 0 ? p.speedKmh / p.maxSpeedKmh : 0;
    if (this.mangaSpeedLinesOverlay) {
      const mangaFactor =
        state.phase === 'playing' && speedRatio > 0.6
          ? THREE.MathUtils.clamp((speedRatio - 0.6) / 0.4, 0, 1)
          : 0;
      const targetMangaOpacity =
        mangaFactor > 0
          ? Math.min(0.45, mangaFactor * 0.36 + (p.nosActive ? 0.09 : 0))
          : 0;
      const quantizedOpacity = Math.round(targetMangaOpacity * 100) / 100;
      if (quantizedOpacity !== this.lastMangaSpeedOpacity) {
        this.lastMangaSpeedOpacity = quantizedOpacity;
        this.mangaSpeedLinesOverlay.style.opacity = quantizedOpacity.toString();
      }
      if (quantizedOpacity > 0) {
        this.mangaSpeedPulseFrame = (this.mangaSpeedPulseFrame + 1) & 3;
        const pulseScale =
          this.mangaSpeedPulseFrame === 0
            ? 'scale(1)'
            : this.mangaSpeedPulseFrame === 1
              ? 'scale(1.025)'
              : this.mangaSpeedPulseFrame === 2
                ? 'scale(0.99)'
                : 'scale(1.015)';
        this.mangaSpeedLinesOverlay.style.transform = pulseScale;
      }
    }

    const speedFactor = THREE.MathUtils.clamp((speedRatio - 0.7) / 0.3, 0, 1);
    const showLines = state.phase === 'playing' && speedRatio > 0.7;
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const aspect = this.camera.aspect > 0 ? this.camera.aspect : 16 / 9;

    this.speedLinesGroup.visible = showLines;
    if (showLines) {
      const intensity = p.nosActive ? Math.max(0.55, speedFactor) : speedFactor;
      const activeLineCount = Math.min(
        SPEED_LINE_3D_COUNT,
        Math.max(2, Math.round(SPEED_LINE_3D_COUNT * (0.35 + intensity * 0.65)))
      );
      this.speedLineMat.opacity = Math.min(
        0.24,
        p.nosActive ? 0.24 : 0.08 + speedFactor * 0.16
      );
      this.speedLineMat.color.setHex(0xdff3ff);
      const lineSpeed = 38 + intensity * 46;
      const lenScale = 0.75 + intensity * 0.95;

      for (let i = 0; i < SPEED_LINE_3D_COUNT; i++) {
        const m = this.speedLineMeshes[i];
        if (i >= activeLineCount) {
          m.visible = false;
          continue;
        }
        m.visible = true;
        const side = i % 2 === 0 ? -1 : 1;
        // Depth-proportional camera-space margins concentrated strictly at screen borders
        const zCycle = -15.5 + ((state.animTime * lineSpeed + i * 2.17) % 10.7);
        const distZ = -zCycle;
        const halfH = distZ * tanHalfFov;
        const halfW = halfH * aspect;
        const edgeX = side * halfW * (0.90 + (i % 4) * 0.028);
        const edgeY = (-0.64 + ((i * 0.27) % 0.86)) * halfH;
        m.position.set(edgeX, edgeY, zCycle);
        m.scale.set(1, 1, lenScale);
      }
    }

    // Translucent Slipstream Wind Lines along camera edges while drafting (VÁCUO)
    const showSlipstream = state.phase === 'playing' && state.vfx.slipstreamActive;
    this.slipstreamLinesGroup.visible = showSlipstream;
    if (showSlipstream) {
      const slipInt = THREE.MathUtils.clamp(state.vfx.slipstreamIntensity, 0.25, 1);
      this.slipstreamLineMat.opacity = 0.28 + slipInt * 0.36;
      const windSpeed = 48 + slipInt * 36;
      const windLenScale = 0.85 + slipInt * 0.85;
      for (let i = 0; i < SLIPSTREAM_LINE_COUNT; i++) {
        const m = this.slipstreamLineMeshes[i];
        m.visible = true;
        const side = i % 2 === 0 ? -1 : 1;
        const zCycle = -14.5 + ((state.animTime * windSpeed + i * 1.93) % 11.8);
        const distZ = -zCycle;
        const halfH = distZ * tanHalfFov;
        const halfW = halfH * aspect;
        const edgeX = side * halfW * (0.76 + (i % 4) * 0.055);
        const edgeY = (-0.58 + ((i * 0.31) % 0.96)) * halfH;
        m.position.set(edgeX, edgeY, zCycle);
        m.scale.set(1, 1, windLenScale);
      }
    }
  }

  private updateVehicleLights(
    state: Renderer3DFrameState,
    isShowroom: boolean,
    dt: number
  ): void {
    const p = state.player;
    const isPlaying = state.phase === 'playing';
    const isBrakingOrDrifting =
      isPlaying &&
      (p.isBraking ||
        p.isDecelerating ||
        state.vfx.isDrifting ||
        Math.abs(p.driftAngle) > 0.12);

    const targetFront = isShowroom ? 2.4 : 2.2;
    const targetRear = isShowroom ? 2.4 : isBrakingOrDrifting ? 4.2 : 2.2;

    const frontRate = 8.0;
    const rearRate = targetRear > this.smoothRearEmissive ? 16.0 : 8.5;
    this.smoothFrontEmissive = THREE.MathUtils.damp(
      this.smoothFrontEmissive,
      targetFront,
      frontRate,
      dt
    );
    this.smoothRearEmissive = THREE.MathUtils.damp(
      this.smoothRearEmissive,
      targetRear,
      rearRate,
      dt
    );

    const brakeBlend = THREE.MathUtils.clamp((this.smoothRearEmissive - 1.6) / 2.6, 0, 1);

    const built = this.activeBuiltCar;
    if (built) {
      built.frontLightMat.emissiveIntensity = this.smoothFrontEmissive;
      built.rearLightMat.emissiveIntensity = this.smoothRearEmissive;
      for (let i = 0; i < built.taillightEmissiveMats.length; i++) {
        built.taillightEmissiveMats[i].emissiveIntensity = this.smoothRearEmissive;
      }
      const tailHex = !isShowroom && brakeBlend > 0.35 ? 0xff465a : 0xff1e34;
      for (let i = 0; i < built.taillightMats.length; i++) {
        built.taillightMats[i].color.setHex(tailHex);
      }
    }

    // Secondary race-only taillight halos (showroom uses precision per-lamp additive THREE.Sprite fake bloom)
    const showTailHalos = !isShowroom && this.hasPlayerGlb && p.crashTimer <= 0;
    this.playerTailHaloLeft.visible = showTailHalos;
    this.playerTailHaloRight.visible = showTailHalos;
    if (showTailHalos) {
      const haloOpacity = 0.34 + brakeBlend * 0.44;
      const haloScale = 0.98 + brakeBlend * 0.36;
      this.playerTailHaloMat.opacity = haloOpacity;
      this.playerTailHaloMat.color.setHex(brakeBlend > 0.35 ? 0xff1e38 : 0xff2b45);
      this.playerTailHaloLeft.scale.set(haloScale, haloScale, 1);
      this.playerTailHaloRight.scale.set(haloScale, haloScale, 1);
    }

    // Secondary brake bloom plane behind rear cluster on active brake/drift in race
    const showBrakeHalo = !isShowroom && this.hasPlayerGlb && p.crashTimer <= 0 && brakeBlend > 0.04;
    this.playerBrakeHaloMesh.visible = showBrakeHalo;
    if (showBrakeHalo) {
      this.playerBrakeHaloMat.opacity = brakeBlend * 0.44;
      const bScale = 0.92 + brakeBlend * 0.32;
      this.playerBrakeHaloMesh.scale.set(bScale, bScale, 1);
    }

    this.playerTaillightMat.color.setHex(brakeBlend > 0.35 ? 0xff2442 : 0xb91c1c);
  }

  // ==================== LANDSCAPE WIDESCREEN CHASE & SHOWROOM CAMERA ====================

  private updateCamera(state: Renderer3DFrameState): void {
    const dt = Math.max(0.001, Math.min(0.05, state.dt));
    const p = state.player;
    const camIn = state.camera;

    if (state.phase === 'title' || state.phase === 'garage') {
      // Elevated 3/4 Garage Showroom framing dead-center on the rotating turntable (adapts cleanly to resize/fullscreen)
      const rig = this.getShowroomCameraTargets();
      const enteringShowroom =
        this.lastCameraPhase !== 'title' && this.lastCameraPhase !== 'garage';
      if (enteringShowroom) {
        this.camSmoothedX = 0;
        this.camSmoothedY = rig.camY;
        this.camSmoothedZ = rig.camZ;
        this.camSmoothedFov = rig.fov;
        this.camSmoothedRoll = 0;
        this.camLookY = rig.lookY;
      } else {
        this.camSmoothedX = THREE.MathUtils.damp(this.camSmoothedX, 0, 10, dt);
        this.camSmoothedY = THREE.MathUtils.damp(this.camSmoothedY, rig.camY, 10, dt);
        this.camSmoothedZ = THREE.MathUtils.damp(this.camSmoothedZ, rig.camZ, 10, dt);
        this.camSmoothedFov = THREE.MathUtils.damp(this.camSmoothedFov, rig.fov, 10, dt);
        this.camSmoothedRoll = THREE.MathUtils.damp(this.camSmoothedRoll, 0, 10, dt);
        this.camLookY = THREE.MathUtils.damp(this.camLookY, rig.lookY, 10, dt);
      }

      if (Math.abs(this.camera.fov - this.camSmoothedFov) > 0.02 || enteringShowroom) {
        this.camera.fov = this.camSmoothedFov;
        this.camera.updateProjectionMatrix();
      }
      this.camera.position.set(this.camSmoothedX, this.camSmoothedY, this.camSmoothedZ);
      this.camera.lookAt(0, this.camLookY, 0);
      this.lastCameraPhase = state.phase;
      return;
    }

    const isRioCam = isRioCircuitTrack(state.trackId);
    const playerWorldX = p.roadOffsetX * this.activeLatScale;
    const speedRatio = Math.max(0, Math.min(1.25, p.speedKmh / Math.max(180, p.maxSpeedKmh)));

    // Closer, lower dynamic landscape chase camera with smooth lateral inertia & subtle corner roll
    const baseZ = 7.45;
    const baseY = 2.22;
    const baseFov = 56;
    const basePitchTan = 0.152;
    const lookZ = -34;

    // Snap chase camera dead-center on frame 0 of race start (3-2-1) so zero showroom angle or orbit drift carries over
    if (this.lastCameraPhase !== 'playing' && state.phase === 'playing') {
      this.camLateralLag = 0;
      this.camSmoothedRoll = 0;
      this.rushCamAirLagY = 0;
      this.smoothBodyYaw = 0;
      this.smoothBodyRoll = 0;
      this.smoothBodyPitch = 0;
      this.camSmoothedX = playerWorldX;
      this.camSmoothedY = baseY;
      this.camSmoothedZ = baseZ;
      this.camSmoothedFov = baseFov;
      this.camLookY = baseY - (baseZ - lookZ) * basePitchTan;
      this.camera.fov = baseFov;
      this.camera.updateProjectionMatrix();
    }

    const nitroPullZ = p.nosActive ? 0.95 : 0;
    const nitroLiftY = p.nosActive ? 0.10 : 0;
    const nitroFov = p.nosActive ? 2.2 : 0;

    const brakePushZ = p.isBraking ? -0.68 : p.isDecelerating ? -0.20 : 0;
    const brakeDipY = p.isBraking ? -0.09 : 0;

    const speedPullZ = speedRatio * 0.36;
    const normalizedSpeed = THREE.MathUtils.clamp(speedRatio, 0, 1);
    const speedFov = normalizedSpeed * 4.8;
    // Gradual FOV widening above 250 km/h (+8° up to 350 km/h in Rush N64 mode)
    const highSpeedFovExtra =
      p.speedKmh > 250
        ? THREE.MathUtils.clamp((p.speedKmh - 250) / 100, 0, 1) * (p.rushActive ? 8.0 : 5.2)
        : 0;

    const isDriftingCam =
      state.vfx.isDrifting || state.vfx.skidDir !== 0 || Math.abs(p.driftAngle) > 0.08;
    const steerClamped = THREE.MathUtils.clamp(p.steerAngle, -1, 1);
    const targetLag = THREE.MathUtils.clamp(
      -p.driftAngle * 0.72 - steerClamped * 0.24 - camIn.currentCurvature * 0.22 - (p.vx / 260) * 0.18,
      -0.68,
      0.68
    );
    const lagAlpha = 1 - Math.exp(-(isDriftingCam ? 4.2 : 6.4) * dt);
    this.camLateralLag += (targetLag - this.camLateralLag) * lagAlpha;

    // Rush N64 airborne camera vertical lag: lags smoothly below the soaring car to highlight air gap above asphalt
    const rushAltitude = p.rushActive ? Math.max(0, p.rushAltitudeM) : 0;
    const targetAirLagY = p.rushActive
      ? p.rushIsGrounded
        ? THREE.MathUtils.clamp(p.rushSuspensionOffsetY * 0.28, -0.10, 0.06)
        : rushAltitude * 0.56
      : 0;
    const airLagRate = p.rushActive && !p.rushIsGrounded ? 2.2 : 6.4;
    this.rushCamAirLagY = THREE.MathUtils.damp(this.rushCamAirLagY, targetAirLagY, airLagRate, dt);
    const rushAirPullZ =
      p.rushActive && !p.rushIsGrounded ? Math.min(1.45, rushAltitude * 0.16) : 0;

    const targetCamX = playerWorldX + this.camLateralLag;
    const targetCamY =
      baseY +
      nitroLiftY +
      brakeDipY +
      (p.rushActive ? this.rushCamAirLagY : Math.max(0, p.jumpZ * 0.025));
    const targetCamZ = baseZ + speedPullZ + nitroPullZ + brakePushZ + rushAirPullZ;
    const targetFov = THREE.MathUtils.clamp(
      baseFov + speedFov + highSpeedFovExtra + nitroFov,
      56,
      p.rushActive ? 72 : 68
    );

    // Smooth lateral X damping lets the car shift organically inside the frame during turns & drifts
    const camXRate = isDriftingCam ? 5.6 : 8.4;
    this.camSmoothedX = THREE.MathUtils.damp(this.camSmoothedX, targetCamX, camXRate, dt);
    this.camSmoothedY = THREE.MathUtils.damp(
      this.camSmoothedY,
      targetCamY,
      p.rushActive && !p.rushIsGrounded ? 4.6 : 7.5,
      dt
    );
    this.camSmoothedZ = THREE.MathUtils.damp(this.camSmoothedZ, targetCamZ, 6.8, dt);
    this.camSmoothedFov = THREE.MathUtils.damp(this.camSmoothedFov, targetFov, 6.5, dt);

    // Subtle camera roll (rotation.z) during strong curves & drifts
    const targetCamRoll = THREE.MathUtils.clamp(
      -camIn.currentCurvature * 0.015 - p.driftAngle * 0.022 - steerClamped * 0.007,
      -0.028,
      0.028
    );
    this.camSmoothedRoll = THREE.MathUtils.damp(this.camSmoothedRoll, targetCamRoll, 6.2, dt);

    const traumaSq = camIn.shakeTrauma * camIn.shakeTrauma;
    const impactAmp = Math.min(0.55, traumaSq * 0.48);
    const curbAmp = camIn.onCurb && p.speedKmh > 60 && (!p.rushActive || p.rushIsGrounded) ? 0.055 : 0;
    const highSpdVib =
      state.phase === 'playing' && p.speedKmh > 250 && (!p.rushActive || p.rushIsGrounded)
        ? THREE.MathUtils.clamp((p.speedKmh - 250) / 100, 0, 1) * 0.014
        : 0;
    const shakeX =
      Math.sin(state.animTime * 79) * impactAmp +
      camIn.shakeDirX * impactAmp * 0.35 +
      camIn.explosionShakeX * 0.035 +
      Math.sin(state.animTime * 95) * curbAmp +
      Math.sin(state.animTime * 118) * highSpdVib;
    const shakeY =
      Math.cos(state.animTime * 91) * impactAmp * 0.75 +
      camIn.shakeDirY * impactAmp * 0.3 +
      camIn.explosionShakeY * 0.035 +
      Math.cos(state.animTime * 112) * curbAmp +
      Math.cos(state.animTime * 134) * highSpdVib * 0.72;

    // Look ahead straight along the player's horizontal center plane while tracking hill elevation & Rush jumps
    const lookSpine = this.sampleSpineAtZ(lookZ);
    const lookDist = this.camSmoothedZ - lookZ;
    const targetLookY =
      this.camSmoothedY -
      lookDist * basePitchTan +
      lookSpine.y * (isRioCam ? 0.52 : 0.26) +
      rushAltitude * 0.34;
    this.camLookY = THREE.MathUtils.damp(this.camLookY, targetLookY, 7.5, dt);

    if (Math.abs(this.camera.fov - this.camSmoothedFov) > 0.02) {
      this.camera.fov = this.camSmoothedFov;
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.set(
      this.camSmoothedX + shakeX,
      this.camSmoothedY + shakeY,
      this.camSmoothedZ
    );
    this.camera.lookAt(this.camSmoothedX - this.camLateralLag * 0.36, this.camLookY, lookZ);
    if (Math.abs(this.camSmoothedRoll) > 1e-4) {
      this.camera.rotateZ(this.camSmoothedRoll);
    }

    this.skyGroup.position.set(this.camSmoothedX, this.camSmoothedY, this.camSmoothedZ);
    this.lastCameraPhase = state.phase;
  }

  // ==================== STAGE 2 CEL-SHADED 3D FLEET UPDATES ====================

  private getOrUpdateNpcSmooth(
    entityId: number,
    targetRoadOffsetX: number,
    targetAheadMeters: number,
    targetYawRad: number,
    targetRollRad: number,
    targetPitchRad: number,
    dt: number
  ): NpcSmoothEntry {
    const seq = this.npcSmoothFrameSeq;
    let found: NpcSmoothEntry | null = null;
    let recycle: NpcSmoothEntry = this.npcSmoothPool[0];

    for (let i = 0; i < NPC_SMOOTH_POOL_SIZE; i++) {
      const e = this.npcSmoothPool[i];
      if (entityId > 0 && e.id === entityId) {
        found = e;
        break;
      }
      if (e.lastFrame < recycle.lastFrame) {
        recycle = e;
      }
    }

    const entry = found ?? recycle;
    const isFresh =
      !found ||
      entry.lastFrame < seq - 1 ||
      Math.abs(targetAheadMeters - entry.aheadMeters) > 25 ||
      Math.abs(targetRoadOffsetX - entry.roadOffsetX) > 75;

    if (isFresh) {
      entry.id = entityId;
      entry.roadOffsetX = targetRoadOffsetX;
      entry.aheadMeters = targetAheadMeters;
      entry.yawRad = targetYawRad;
      entry.rollRad = targetRollRad;
      entry.pitchRad = targetPitchRad;
    } else {
      const latAlpha = 1 - Math.exp(-18 * dt);
      const lonAlpha = 1 - Math.exp(-16 * dt);
      const yawAlpha = 1 - Math.exp(-16 * dt);
      const attAlpha = 1 - Math.exp(-14 * dt);

      entry.roadOffsetX += (targetRoadOffsetX - entry.roadOffsetX) * latAlpha;
      entry.aheadMeters += (targetAheadMeters - entry.aheadMeters) * lonAlpha;
      const dYaw = Math.atan2(
        Math.sin(targetYawRad - entry.yawRad),
        Math.cos(targetYawRad - entry.yawRad)
      );
      entry.yawRad += dYaw * yawAlpha;
      entry.rollRad += (targetRollRad - entry.rollRad) * attAlpha;
      entry.pitchRad += (targetPitchRad - entry.pitchRad) * attAlpha;
    }

    entry.lastFrame = seq;
    return entry;
  }

  private applyVehiclePoseAndMotion(
    root: THREE.Group,
    bodyPivot: THREE.Group,
    v: Vehicle3DSlot,
    animTime: number,
    dt: number,
    slotSeed: number,
    isMoto: boolean
  ): void {
    const entityId = v.id ?? slotSeed + 900000;
    const curveRoll = -this.sampleSpineAtZ(-v.aheadMeters).curvature * (isMoto ? 0.24 : 0.1);
    const laneRoll = -(v.lateralVx / 145) * (isMoto ? 0.3 : 0.12);

    // Expressive shove/wobble reaction when struck by PULSO or shoved by impact
    let pulseRoll = 0;
    let pulsePitch = 0;
    let pulseBounceY = 0;
    if (v.pulseReaction > 0.01) {
      const pr = Math.min(1, v.pulseReaction);
      const dir = v.shoveDir !== 0 ? v.shoveDir : slotSeed % 2 === 0 ? 1 : -1;
      pulseRoll = (Math.sin(animTime * 42 + slotSeed * 2.1) * 0.24 + dir * 0.18) * pr;
      pulsePitch = Math.cos(animTime * 34 + slotSeed) * 0.1 * pr;
      pulseBounceY = Math.abs(Math.sin(animTime * 28 + slotSeed)) * 0.26 * pr;
    }

    const rawRoll = THREE.MathUtils.clamp(
      curveRoll + laneRoll + pulseRoll,
      isMoto ? -0.52 : -0.32,
      isMoto ? 0.52 : 0.32
    );
    const rawPitch = (v.isBraking ? -0.05 : 0) + pulsePitch;

    const smoothed = this.getOrUpdateNpcSmooth(
      entityId,
      v.roadOffsetX,
      v.aheadMeters,
      v.yawRad,
      rawRoll,
      rawPitch,
      dt
    );

    const sp = this.sampleSpineAtZ(-smoothed.aheadMeters);
    const latWorld = smoothed.roadOffsetX * this.activeLatScale;

    root.position.set(sp.x + sp.rightX * latWorld, sp.y, sp.z + sp.rightZ * latWorld);
    root.rotation.set(sp.pitch * 0.78, -sp.heading - smoothed.yawRad, 0, 'YXZ');

    bodyPivot.position.y = pulseBounceY;
    bodyPivot.rotation.set(smoothed.pitchRad, 0, smoothed.rollRad);
  }

  private updateFleetVehicles(state: Renderer3DFrameState): void {
    const dt = Math.max(0.001, Math.min(0.05, state.dt));
    this.npcSmoothFrameSeq += 1;
    const count = Math.min(state.vehicleCount, MAX_3D_VEHICLES);
    const amberBlinkOn = Math.floor(state.animTime * 8.5) % 2 === 0;
    const pulseElectricFlick = Math.floor(state.animTime * 24) % 2 === 0;

    let civIdx = 0;
    let truckIdx = 0;
    let motoIdx = 0;
    let rivalIdx = 0;
    let nemesisUsed = false;

    for (let i = 0; i < count; i++) {
      const v = state.vehicles[i];
      if (!v.active || v.wrecked || v.aheadMeters < -4.2 || v.aheadMeters > 235) {
        continue;
      }

      if (v.category === 'nemesis') {
        if (nemesisUsed) continue;
        nemesisUsed = true;
        const rig = this.nemesisRig;
        rig.root.visible = true;
        this.applyVehiclePoseAndMotion(rig.root, rig.bodyPivot, v, state.animTime, dt, 99, false);

        if (v.hitFlash > 0.02) {
          rig.bodyMat.color.setHex(0xd8e0ea);
        } else if (v.pulseReaction > 0.12 && pulseElectricFlick) {
          rig.bodyMat.color.setHex(0x38bdf8);
        } else {
          rig.bodyMat.color.setHex(0x1b0b12);
        }

        const neonPulse = 0.72 + 0.28 * Math.sin(state.animTime * 11);
        rig.underglowMat.opacity = 0.55 + neonPulse * 0.25;
        rig.taillightMat.color.setHex(v.isBraking ? 0xff4a5c : 0xff2b48);
        rig.brakeHaloMat.opacity = v.isBraking ? 0.85 : 0.42 + neonPulse * 0.16;
        rig.brakeHaloMesh.visible = true;

        rig.nitroGroup.visible = v.isUsingNitro;
        if (v.isUsingNitro) {
          const nfScale = 0.94 + Math.sin(state.animTime * 62) * 0.14;
          for (let e = 0; e < rig.nitroOuterMeshes.length; e++) {
            rig.nitroOuterMeshes[e].scale.set(1.0, 1.0, nfScale);
          }
        }
        continue;
      }

      if (v.category === 'rival') {
        if (rivalIdx >= RIVAL_POOL_SIZE) continue;
        const rig = this.rivalPool[rivalIdx++];
        rig.root.visible = true;
        rig.glbGroup.visible = this.hasRivalCarGlb;
        rig.proceduralGroup.visible = !this.hasRivalCarGlb;
        this.applyVehiclePoseAndMotion(rig.root, rig.bodyPivot, v, state.animTime, dt, rivalIdx, false);

        if (v.hitFlash > 0.02) {
          rig.bodyMat.color.setHex(0xd8e0ea);
          rig.lastHex = '#d8e0ea';
        } else if (v.pulseReaction > 0.12 && pulseElectricFlick) {
          rig.bodyMat.color.setHex(0x38bdf8);
          rig.lastHex = '#38bdf8';
        } else if (v.primaryHex !== rig.lastHex) {
          rig.bodyMat.color.set(v.primaryHex);
          rig.lastHex = v.primaryHex;
        }

        if (v.accentHex && v.accentHex !== rig.lastAccentHex) {
          rig.accentMat.color.set(v.accentHex);
          rig.lastAccentHex = v.accentHex;
        }

        rig.taillightMat.color.setHex(v.isBraking ? 0xff4a5c : 0xdc2626);
        rig.brakeHaloMesh.visible = v.isBraking;
        if (v.isBraking) {
          rig.brakeHaloMat.opacity = 0.72;
        }

        rig.nitroGroup.visible = v.isUsingNitro;
        if (v.isUsingNitro) {
          const nfScale = 0.92 + Math.sin(state.animTime * 58 + rivalIdx) * 0.14;
          for (let e = 0; e < rig.nitroOuterMeshes.length; e++) {
            rig.nitroOuterMeshes[e].scale.set(1, 1, nfScale);
          }
        }
        continue;
      }

      if (v.category === 'moto') {
        if (motoIdx >= MOTO_POOL_SIZE) continue;
        const rig = this.motoPool[motoIdx++];
        rig.root.visible = true;
        this.applyVehiclePoseAndMotion(rig.root, rig.bodyPivot, v, state.animTime, dt, motoIdx, true);

        if (v.hitFlash > 0.02) {
          rig.bodyMat.color.setHex(0xd8e0ea);
          rig.lastHex = '#d8e0ea';
        } else if (v.pulseReaction > 0.12 && pulseElectricFlick) {
          rig.bodyMat.color.setHex(0x38bdf8);
          rig.lastHex = '#38bdf8';
        } else if (v.primaryHex !== rig.lastHex) {
          rig.bodyMat.color.set(v.primaryHex);
          rig.lastHex = v.primaryHex;
        }

        rig.taillightMat.color.setHex(v.isBraking ? 0xff4a5c : 0xb91c1c);
        rig.brakeHaloMesh.visible = v.isBraking;
        if (v.isBraking) {
          rig.brakeHaloMat.opacity = 0.72;
        }

        const sigLeftOn = v.signalDir < 0 && amberBlinkOn;
        const sigRightOn = v.signalDir > 0 && amberBlinkOn;
        rig.signalLeftMat.color.setHex(sigLeftOn ? 0xfbbf24 : 0x451a03);
        rig.signalRightMat.color.setHex(sigRightOn ? 0xfbbf24 : 0x451a03);
        continue;
      }

      if (v.category === 'truck' || v.category === 'bus' || v.category === 'fuel_car') {
        if (v.aheadMeters <= -3.2 || truckIdx >= TRUCK_POOL_SIZE) continue;
        const rig = this.truckPool[truckIdx++];
        rig.root.visible = true;
        this.applyVehiclePoseAndMotion(rig.root, rig.bodyPivot, v, state.animTime, dt, truckIdx, false);

        // Smooth near-camera transparency fade-out so tall trucks/buses never block or clip the chase camera
        const fadeAlpha =
          v.aheadMeters < 1.8
            ? THREE.MathUtils.clamp((v.aheadMeters + 3.2) / 5.0, 0, 1)
            : 1;
        if (Math.abs(fadeAlpha - rig.lastFadeAlpha) > 0.005) {
          rig.lastFadeAlpha = fadeAlpha;
          const needTrans = fadeAlpha < 0.99;
          for (let fm = 0; fm < rig.fadeMaterials.length; fm++) {
            const mat = rig.fadeMaterials[fm];
            mat.opacity = fadeAlpha;
            if (mat.transparent !== needTrans) {
              mat.transparent = needTrans;
              mat.depthWrite = !needTrans;
              mat.needsUpdate = true;
            }
          }
          rig.shadowMat.opacity = 0.78 * fadeAlpha;
        }

        const isBus = v.category === 'bus';
        const isTanker = !isBus && (v.category === 'fuel_car' || v.primaryHex === '#ef4444');
        const useTruckGlb = this.hasTrafficTruckGlb && !isBus && !isTanker;
        rig.glbGroup.visible = useTruckGlb && fadeAlpha > 0.12;
        rig.proceduralGroup.visible = !useTruckGlb;
        rig.tankerGroup.visible = isTanker;
        rig.cargoGroup.visible = !isTanker;
        rig.busWindowBand.visible = isBus;
        rig.cargoGroup.scale.set(1, isBus ? 0.96 : 1, isBus ? 1.28 : 1);
        rig.cargoGroup.position.z = isBus ? -0.75 : 0;

        if (v.hitFlash > 0.02) {
          rig.cargoMat.color.setHex(0xd8e0ea);
          rig.cabMat.color.setHex(0xd8e0ea);
          rig.lastHex = '#d8e0ea';
        } else if (v.pulseReaction > 0.12 && pulseElectricFlick) {
          rig.cargoMat.color.setHex(0x38bdf8);
          rig.cabMat.color.setHex(0x38bdf8);
          rig.lastHex = '#38bdf8';
        } else if (v.primaryHex !== rig.lastHex) {
          rig.cargoMat.color.set(v.primaryHex).multiplyScalar(0.9);
          rig.cabMat.color.set(v.primaryHex).multiplyScalar(0.82);
          rig.lastHex = v.primaryHex;
        }

        if (v.accentHex && v.accentHex !== rig.lastAccentHex) {
          rig.stripeMat.color.set(v.accentHex);
          rig.lastAccentHex = v.accentHex;
        }

        rig.taillightMat.color.setHex(v.isBraking ? 0xff4a5c : 0xb91c1c);
        rig.brakeHaloMesh.visible = v.isBraking && fadeAlpha > 0.2;
        if (v.isBraking) {
          rig.brakeHaloMat.opacity = 0.74 * fadeAlpha;
        }

        const sigLeftOn = v.signalDir < 0 && amberBlinkOn;
        const sigRightOn = v.signalDir > 0 && amberBlinkOn;
        rig.signalLeftMat.color.setHex(sigLeftOn ? 0xfbbf24 : 0x451a03);
        rig.signalRightMat.color.setHex(sigRightOn ? 0xfbbf24 : 0x451a03);
        rig.signalLeftHalo.visible = sigLeftOn && fadeAlpha > 0.35;
        rig.signalRightHalo.visible = sigRightOn && fadeAlpha > 0.35;
        continue;
      }

      // Civilian Compact / Sedan / Police Cruiser
      if (civIdx >= CIVILIAN_POOL_SIZE) continue;
      const rig = this.civilianPool[civIdx++];
      rig.root.visible = true;
      this.applyVehiclePoseAndMotion(rig.root, rig.bodyPivot, v, state.animTime, dt, civIdx, false);

      const isPolice = v.category === 'police';
      const isSedan = v.category === 'sedan' || isPolice;
      const usePoliceGlb = isPolice && this.hasPoliceCarGlb;
      const useCivGlb = !isPolice && this.hasTrafficCarGlb;
      rig.policeGlbGroup.visible = usePoliceGlb;
      rig.glbGroup.visible = useCivGlb;
      rig.proceduralGroup.visible = !usePoliceGlb && !useCivGlb;
      rig.hatchGroup.visible = !isSedan;
      rig.sedanGroup.visible = isSedan;
      rig.policePushBar.visible = isPolice && !usePoliceGlb;

      const isFlashing = v.hitFlash > 0.02 || (v.pulseReaction > 0.12 && pulseElectricFlick);
      const targetSedanMats =
        isPolice && !isFlashing ? rig.sedanPoliceMaterials : rig.sedanCivMaterials;
      if (rig.sedanMesh.material !== targetSedanMats) {
        rig.sedanMesh.material = targetSedanMats;
      }

      if (v.hitFlash > 0.02) {
        rig.bodyMat.color.setHex(0xd8e0ea);
        rig.lastHex = '#d8e0ea';
      } else if (v.pulseReaction > 0.12 && pulseElectricFlick) {
        rig.bodyMat.color.setHex(0x38bdf8);
        rig.lastHex = '#38bdf8';
      } else if (isPolice) {
        if (rig.lastHex !== '#d8e0ea') {
          rig.bodyMat.color.setHex(0xd8e0ea);
          rig.lastHex = '#d8e0ea';
        }
      } else if (v.primaryHex !== rig.lastHex) {
        rig.bodyMat.color.set(v.primaryHex);
        rig.lastHex = v.primaryHex;
      }

      rig.sirenGroup.visible = isPolice;
      if (isPolice) {
        const flashA = Math.floor(state.animTime * 14 + v.sirenPhase) % 2 === 0;
        rig.sirenRedMat.color.setHex(flashA ? 0xff4a5c : 0x5c1118);
        rig.sirenBlueMat.color.setHex(flashA ? 0x172554 : 0x4cc9ff);
      }

      rig.taillightMat.color.setHex(v.isBraking ? 0xff4a5c : 0xb91c1c);
      rig.brakeHaloMesh.visible = v.isBraking;
      if (v.isBraking) {
        rig.brakeHaloMat.opacity = 0.72;
      }

      const sigLeftOn = !isPolice && v.signalDir < 0 && amberBlinkOn;
      const sigRightOn = !isPolice && v.signalDir > 0 && amberBlinkOn;
      rig.signalLeftMat.color.setHex(sigLeftOn ? 0xfbbf24 : 0x451a03);
      rig.signalRightMat.color.setHex(sigRightOn ? 0xfbbf24 : 0x451a03);
      rig.signalLeftHalo.visible = sigLeftOn;
      rig.signalRightHalo.visible = sigRightOn;
      // Append wet asphalt red taillight radial halo behind nearby vehicles (only during race, zero allocs)
      if (
        state.phase === 'playing' &&
        v.aheadMeters >= 2.0 &&
        v.aheadMeters <= 115 &&
        this.wetReflectCount < WET_REFLECTION_POOL
      ) {
        const spRef = this.sampleSpineAtZ(-Math.max(0.5, v.aheadMeters - 3.4));
        const latRef = v.roadOffsetX * this.activeLatScale;
        SCRATCH_EULER.set(spRef.pitch * 0.65, -spRef.heading, 0, 'YXZ');
        SCRATCH_QUAT.setFromEuler(SCRATCH_EULER);
        SCRATCH_V3_A.set(
          spRef.x + spRef.rightX * latRef,
          spRef.y + 0.014,
          spRef.z + spRef.rightZ * latRef
        );
        SCRATCH_V3_B.set(v.isBraking ? 2.1 : 1.65, 1, v.isBraking ? 5.0 : 3.4);
        SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
        this.wetReflectionStrips.setMatrixAt(this.wetReflectCount, SCRATCH_MAT4);
        SCRATCH_COLOR_A.setHex(v.isBraking ? 0xff2b48 : 0xdc2626);
        this.wetReflectionStrips.setColorAt(this.wetReflectCount, SCRATCH_COLOR_A);
        this.wetReflectCount++;
      }
    }

    // Commit wet asphalt reflection streaks InstancedMesh (streetlamps + player + traffic)
    this.wetReflectionStrips.count = this.wetReflectCount;
    this.wetReflectionStrips.instanceMatrix.needsUpdate = true;
    if (this.wetReflectionStrips.instanceColor) {
      this.wetReflectionStrips.instanceColor.needsUpdate = true;
    }

    // Hide unused pooled rigs
    for (let i = civIdx; i < CIVILIAN_POOL_SIZE; i++) {
      this.civilianPool[i].root.visible = false;
    }
    for (let i = truckIdx; i < TRUCK_POOL_SIZE; i++) {
      this.truckPool[i].root.visible = false;
    }
    for (let i = motoIdx; i < MOTO_POOL_SIZE; i++) {
      this.motoPool[i].root.visible = false;
    }
    for (let i = rivalIdx; i < RIVAL_POOL_SIZE; i++) {
      this.rivalPool[i].root.visible = false;
    }
    if (!nemesisUsed) {
      this.nemesisRig.root.visible = false;
    }
  }

  private updatePooledHazards(state: Renderer3DFrameState): void {
    const count = Math.min(state.hazardCount, MAX_3D_HAZARDS);

    for (let i = 0; i < MAX_3D_HAZARDS; i++) {
      const slot = this.hazardPool[i];
      if (i >= count) {
        slot.root.visible = false;
        continue;
      }

      const h = state.hazards[i];
      if (!h.active || h.aheadMeters < -48 || h.aheadMeters > 220) {
        slot.root.visible = false;
        continue;
      }

      slot.root.visible = true;
      const sp = this.sampleSpineAtZ(-h.aheadMeters);
      const latWorld = h.roadOffsetX * this.activeLatScale;
      slot.root.position.set(sp.x + sp.rightX * latWorld, sp.y, sp.z + sp.rightZ * latWorld);
      slot.root.rotation.set(sp.pitch * 0.65, -sp.heading + (h.tossed ? h.spinAngle : 0), 0, 'YXZ');

      slot.coneGroup.visible = h.kind === 'cone';
      slot.rampGroup.visible = h.kind === 'jump_ramp';
      slot.barricadeGroup.visible = h.kind === 'roadblock' || h.kind === 'spike_strip';
      slot.oilMesh.visible = h.kind === 'oil';

      const isPickup = h.kind === 'fuel_can' || h.kind === 'repair' || h.kind === 'super_repair';
      slot.pickupGroup.visible = isPickup;
      if (isPickup) {
        slot.pickupGroup.rotation.y = state.animTime * 3.2 + i;
        slot.pickupGroup.position.y = Math.sin(state.animTime * 5 + i) * 0.16;
        if (h.kind === 'fuel_can') {
          slot.pickupMat.color.setHex(0xf97316);
        } else if (h.kind === 'super_repair') {
          slot.pickupMat.color.setHex(0xfacc15);
        } else {
          slot.pickupMat.color.setHex(0x10b981);
        }
      }
    }
  }

  // ==================== KANJOZOKU / OSAKA LOOP SCENERY, CURVE SIGNS & ANIME VFX ====================

  private isDistInTunnel(distMeters: number, state: Renderer3DFrameState): boolean {
    if (isRioCircuitTrack(state.trackId)) return false;
    if (state.isTunnel) return true;
    if (this.activeUrbanTheme === 'mountain_canyon') return false;

    const cyclePeriod = 420;
    const cycleStart = Math.floor(distMeters / cyclePeriod) * cyclePeriod + 145;
    const cycleEnd = cycleStart + 75;
    if (distMeters < cycleStart || distMeters > cycleEnd) return false;

    // Suppress periodic tunnel block if it overlaps an Express Repair Bay or Urban Exit ramp
    for (let r = 0; r < state.repairBayCount; r++) {
      const rb = state.repairBays[r];
      if (rb.active && rb.distMeters >= cycleStart - 75 && rb.distMeters <= cycleEnd + 75) {
        return false;
      }
    }
    const exitSpacing = 210;
    const nearExitIdx = Math.round((cycleStart + 37.5 - 95) / exitSpacing);
    const exitDist = nearExitIdx * exitSpacing + 95;
    if (exitDist >= cycleStart - 55 && exitDist <= cycleEnd + 35) {
      return false;
    }
    return true;
  }

  private updateTunnelSegments(state: Renderer3DFrameState): void {
    const scrollDist = state.distanceMeters;
    const segBase = Math.floor(scrollDist / TUNNEL_SEGMENT_LEN) - 4;
    let anyVisible = false;

    for (let i = 0; i < TUNNEL_SEGMENT_POOL; i++) {
      const rig = this.tunnelSegmentPool[i];
      const distMeters = (segBase + i) * TUNNEL_SEGMENT_LEN + TUNNEL_SEGMENT_LEN * 0.5;
      const ahead = distMeters - scrollDist;
      if (ahead < -56 || ahead > 232 || !this.isDistInTunnel(distMeters, state)) {
        rig.root.visible = false;
        continue;
      }
      const flare = this.getExitWallFlareAtDist(distMeters, state.isTunnel, state);
      if (flare > 0.35 && !state.isTunnel) {
        rig.root.visible = false;
        continue;
      }

      anyVisible = true;
      rig.root.visible = true;
      const sp = this.sampleSpineAtZ(-ahead);
      rig.root.position.set(sp.x, sp.y, sp.z);
      rig.root.rotation.set(sp.pitch * 0.65, -sp.heading, 0, 'YXZ');
      rig.rightPlinth.position.x = 5.48 + flare;
      rig.rightTileWall.position.x = 5.48 + flare;
      rig.rightWall.position.x = 5.74 + flare;
      rig.rightHaunch.position.x = 4.72 + flare;
      rig.rightEaveStrip.position.x = 5.16 + flare;
    }
    this.tunnelGroup.visible = anyVisible;
  }

  private updateBiomeScenery(state: Renderer3DFrameState): void {
    this.wetReflectCount = 0;
    if (isRioCircuitTrack(state.trackId)) {
      this.urbanSceneryGroup.visible = false;
      this.lowerCityPlane.visible = false;
      this.coastalOceanPlane.visible = false;
      this.coastalSeawallMesh.visible = false;
      this.distantSkylineMesh.visible = false;
      this.lowerTrafficMesh.visible = false;
      this.crossTrafficMesh.visible = false;
      this.tunnelGroup.visible = false;
      this.wetReflectionStrips.count = 0;
      this.rioScenery.setVisible(true);
      this.rioScenery.update({
        spineCount: SPINE_COUNT,
        spineStepZ: 2.2,
        spineZ: this.spineZ,
        spineX: this.spineX,
        spineY: this.spineY,
        spineHalfW: this.spineHalfW,
        spineHeading: this.spineHeading,
        distanceMeters: state.distanceMeters,
        playerElevationY: this.activeRioPlayerElevY,
        cameraX: this.camSmoothedX,
        cameraY: this.camSmoothedY,
        cameraZ: this.camSmoothedZ,
        elapsedSec: state.animTime,
      });
      return;
    }
    this.rioScenery.setVisible(false);

    const showExterior = !state.isTunnel;
    this.urbanSceneryGroup.visible = showExterior;
    this.lowerCityPlane.visible = showExterior;
    this.coastalOceanPlane.visible = showExterior;
    this.coastalSeawallMesh.visible = showExterior;
    this.distantSkylineMesh.visible = showExterior;
    this.lowerTrafficMesh.visible = showExterior;
    this.crossTrafficMesh.visible = showExterior;

    this.updateTunnelSegments(state);

    const scrollDist = state.distanceMeters;
    if (!showExterior) {
      return;
    }

    const dt = Math.max(0.001, Math.min(0.05, state.dt));
    const playerSpeedMps = state.phase === 'playing' ? state.player.speedKmh / 3.6 : 18;

    // Blinking red rooftop aviation warning beacons (unlit MeshBasicMaterial color modulation)
    const beaconPulse = 0.25 + 0.75 * Math.pow(Math.max(0, Math.sin(state.animTime * 3.8)), 2.0);
    this.rooftopBeaconMat.color.setRGB(beaconPulse, 0.12 * beaconPulse, 0.24 * beaconPulse);

    // 0. Continuous Paired Ground Planes below Viaduct (y = LOWER_CITY_Y = -18):
    //    Left (-X): dark nocturnal ocean with gentle scrolling reflections; Right (+X & below deck): urban ground
    const px = this.spineX[PLAYER_SPINE_IDX];
    this.lowerCityPlane.position.set(px + 214, LOWER_CITY_Y, -100);
    this.coastalOceanPlane.position.set(px - 246, LOWER_CITY_Y - 0.12, -100);
    this.coastalSeawallMesh.position.set(px - 16, LOWER_CITY_Y + 0.55, -100);
    this.lowerCityGridTex.offset.y = -((scrollDist * 0.011) % 1);
    const oceanOffY = -((scrollDist * 0.014 + state.animTime * 0.032) % 1);
    const oceanOffX = Math.sin(state.animTime * 0.22) * 0.018;
    const oceanSet = this.worldTextures.ocean;
    oceanSet.map.offset.set(oceanOffX, oceanOffY);
    oceanSet.bumpMap.offset.set(oceanOffX * 1.15, (oceanOffY - state.animTime * 0.014) % 1);
    oceanSet.roughnessMap.offset.set(oceanOffX, oceanOffY);

    SCRATCH_QUAT.identity();
    SCRATCH_V3_B.set(1, 1, 1);
    for (let i = 0; i < LOWER_TRAFFIC_LIGHT_COUNT; i++) {
      let z = this.lowerTrafficZ[i] + (playerSpeedMps * 0.62 + this.lowerTrafficSpeed[i]) * dt;
      if (z > 62) z -= 297;
      if (z < -235) z += 297;
      this.lowerTrafficZ[i] = z;
      SCRATCH_V3_A.set(px + this.lowerTrafficX[i], LOWER_CITY_Y + 0.35, z);
      SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
      this.lowerTrafficMesh.setMatrixAt(i, SCRATCH_MAT4);
    }
    this.lowerTrafficMesh.instanceMatrix.needsUpdate = true;

    // 0B. Secondary Multi-Level Crossing Viaducts continuously behind and ahead
    const crossSpacing = 74;
    const crossBase = Math.floor(scrollDist / crossSpacing) - 1;
    let crossLightPtr = 0;
    const lightsPerCross = Math.floor(CROSS_VIADUCT_LIGHT_COUNT / CROSS_VIADUCT_POOL);
    for (let i = 0; i < CROSS_VIADUCT_POOL; i++) {
      const rig = this.crossViaductPool[i];
      const distMeters = (crossBase + i) * crossSpacing + 46;
      const ahead = distMeters - scrollDist;
      if (ahead < -58 || ahead > 226) {
        rig.root.visible = false;
        continue;
      }
      const sp = this.sampleSpineAtZ(-ahead);
      const yaw = -sp.heading + rig.rotY;
      const baseY = sp.y + rig.baseY;
      rig.root.visible = true;
      rig.root.position.set(sp.x, baseY, sp.z);
      rig.root.rotation.set(0, yaw, 0);

      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      SCRATCH_EULER.set(0, yaw, 0);
      SCRATCH_QUAT.setFromEuler(SCRATCH_EULER);
      SCRATCH_V3_B.set(1, 1, 1);

      for (let l = 0; l < lightsPerCross && crossLightPtr < CROSS_VIADUCT_LIGHT_COUNT; l++) {
        const idx = i * lightsPerCross + l;
        let prog = this.crossTrafficProgress[idx] + this.crossTrafficSpeed[idx] * dt;
        if (prog > 42) prog -= 84;
        if (prog < -42) prog += 84;
        this.crossTrafficProgress[idx] = prog;

        const lx = this.crossTrafficLaneOffset[idx];
        const wx = sp.x + lx * cosY + prog * sinY;
        const wz = sp.z - lx * sinY + prog * cosY;
        SCRATCH_V3_A.set(wx, baseY + 0.24, wz);
        SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
        this.crossTrafficMesh.setMatrixAt(crossLightPtr++, SCRATCH_MAT4);
      }
    }
    this.crossTrafficMesh.count = crossLightPtr;
    this.crossTrafficMesh.instanceMatrix.needsUpdate = true;

    // 1. Grounded Urban Coastal Towers strictly on the City Right (+X), base physically locked at LOWER_CITY_Y
    for (let i = 0; i < MOUNTAIN_CLIFF_POOL; i++) {
      this.mountainCliffPool[i].visible = false;
    }
    const bldgSpacing = 18.0;
    const bldgBase = Math.floor(scrollDist / bldgSpacing) - 4;
    for (let i = 0; i < URBAN_BUILDING_POOL; i++) {
      const g = this.urbanBuildingPool[i];
      const row = Math.floor(i / 2);
      const colSlot = i % 2;
      const worldIdx = bldgBase + row;
      const distMeters = worldIdx * bldgSpacing + (colSlot === 1 ? 9.0 : 0);
      const ahead = distMeters - scrollDist;
      if (ahead < -58 || ahead > 238 || this.isDistInTunnel(distMeters, state)) {
        g.visible = false;
        continue;
      }
      const sp = this.sampleSpineAtZ(-ahead);
      const hash = ((worldIdx * 1103515245 + i * 12345) >>> 16) & 0xff;
      const tierOffset =
        colSlot === 0
          ? hash % 2 === 0
            ? 12.0
            : 20.0
          : hash % 2 === 0
          ? 28.5
          : 41.0;
      const latJitter = ((hash & 0x0f) / 15) * 6.5;
      const lat = sp.halfW + CURB_WIDTH + RAIL_OFFSET + tierOffset + latJitter;
      const scaleW = 0.88 + (((hash >> 4) & 0x07) / 7) * 0.34;
      const scaleH = 0.94 + ((hash & 0x07) / 7) * 0.26;
      g.visible = true;
      // Local tower base is at localY = 0, so LOWER_CITY_Y - 0.6 guarantees zero floating towers
      g.position.set(sp.x + sp.rightX * lat, LOWER_CITY_Y - 0.6, sp.z + sp.rightZ * lat);
      g.scale.set(scaleW, scaleH, scaleW);
      g.rotation.set(0, -sp.heading, 0);
    }

    // 1B. Deep Distant Urban Skyline Instanced Layer (seated on LOWER_CITY_Y, bidirectional behind & ahead)
    const skySpacing = 14.0;
    const skyBase = Math.floor(scrollDist / skySpacing) - 4;
    let skyCount = 0;
    for (let i = 0; i < DISTANT_SKYLINE_COUNT; i++) {
      const worldIdx = skyBase + Math.floor(i / 2);
      const distMeters = worldIdx * skySpacing + (i % 2 === 0 ? 3 : 9);
      const ahead = distMeters - scrollDist;
      if (ahead < -58 || ahead > 242 || this.isDistInTunnel(distMeters, state)) continue;
      const sp = this.sampleSpineAtZ(-ahead);
      const lat = this.distantSkylineLat[i];
      const h = this.distantSkylineScaleY[i];
      SCRATCH_EULER.set(0, -sp.heading, 0);
      SCRATCH_QUAT.setFromEuler(SCRATCH_EULER);
      SCRATCH_V3_A.set(
        sp.x + sp.rightX * lat,
        LOWER_CITY_Y + h * 0.5 - 1.0,
        sp.z + sp.rightZ * lat
      );
      SCRATCH_V3_B.set(this.distantSkylineScaleX[i], h, this.distantSkylineScaleZ[i]);
      SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
      this.distantSkylineMesh.setMatrixAt(skyCount++, SCRATCH_MAT4);
    }
    this.distantSkylineMesh.count = skyCount;
    this.distantSkylineMesh.instanceMatrix.needsUpdate = true;

    // 2. Overhead Highway Gantries continuously behind and ahead
    const gantrySpacing = 54;
    const gantryBase = Math.floor(scrollDist / gantrySpacing) - 1;
    for (let i = 0; i < URBAN_GANTRY_POOL; i++) {
      const g = this.urbanGantryPool[i];
      const distMeters = (gantryBase + i) * gantrySpacing + 28;
      const ahead = distMeters - scrollDist;
      if (ahead < -56 || ahead > 232 || this.isDistInTunnel(distMeters, state)) {
        g.visible = false;
        continue;
      }
      const sp = this.sampleSpineAtZ(-ahead);
      g.visible = true;
      g.position.set(sp.x, sp.y - 0.06, sp.z);
      g.rotation.set(0, -sp.heading, 0);
    }

    // 3. Angled Metallic Urban Streetlights + Additive Radial Asphalt Pools (bidirectional, zero PointLights)
    const lampSpacing = 26;
    const lampBase = Math.floor(scrollDist / lampSpacing) - 2;
    for (let i = 0; i < URBAN_LAMP_POOL; i++) {
      const g = this.urbanLampPool[i];
      const row = Math.floor(i / 2);
      const side = i % 2 === 0 ? -1 : 1;
      const distMeters = (lampBase + row) * lampSpacing + 8;
      const ahead = distMeters - scrollDist;
      if (ahead < -56 || ahead > 226 || this.isDistInTunnel(distMeters, state)) {
        g.visible = false;
        continue;
      }
      const sp = this.sampleSpineAtZ(-ahead);
      const flare = side > 0 ? this.getExitWallFlareAtDist(distMeters, false, state) : 0;
      const lat = sp.halfW + CURB_WIDTH + RAIL_OFFSET + 0.34 + flare;
      const isAmberLamp = row % 3 === 1;
      g.visible = true;
      g.position.set(sp.x + side * sp.rightX * lat, sp.y + WALL_TOP_Y - 0.06, sp.z + side * sp.rightZ * lat);
      g.rotation.set(0, -sp.heading + (side < 0 ? 0 : Math.PI), 0);

      // Additive radial light pool on the night asphalt beneath the luminaire
      if (
        state.phase === 'playing' &&
        ahead >= -36 &&
        ahead <= 175 &&
        this.wetReflectCount < WET_REFLECTION_POOL
      ) {
        const reflLat = Math.max(0, sp.halfW - 1.35);
        SCRATCH_EULER.set(sp.pitch * 0.65, -sp.heading, 0, 'YXZ');
        SCRATCH_QUAT.setFromEuler(SCRATCH_EULER);
        SCRATCH_V3_A.set(
          sp.x + side * sp.rightX * reflLat,
          sp.y + 0.014,
          sp.z + side * sp.rightZ * reflLat
        );
        SCRATCH_V3_B.set(3.0, 1, 9.5);
        SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
        this.wetReflectionStrips.setMatrixAt(this.wetReflectCount, SCRATCH_MAT4);
        SCRATCH_COLOR_A.setHex(isAmberLamp ? 0xf4c26b : 0xefe3c8);
        this.wetReflectionStrips.setColorAt(this.wetReflectCount, SCRATCH_COLOR_A);
        this.wetReflectCount++;
      }
    }

    // 4. Elevated Viaduct Concrete Support Piers beneath both edges continuously behind & ahead
    const pierSpacing = 26;
    const pierBase = Math.floor(scrollDist / pierSpacing) - 2;
    for (let i = 0; i < VIADUCT_PILLAR_POOL; i++) {
      const g = this.viaductPillarPool[i];
      const row = Math.floor(i / 2);
      const side = i % 2 === 0 ? -1 : 1;
      const distMeters = (pierBase + row) * pierSpacing + 14;
      const ahead = distMeters - scrollDist;
      if (ahead < -58 || ahead > 226) {
        g.visible = false;
        continue;
      }
      const sp = this.sampleSpineAtZ(-ahead);
      const flare = side > 0 ? this.getExitWallFlareAtDist(distMeters, false, state) : 0;
      const lat = sp.halfW + CURB_WIDTH + RAIL_OFFSET + 0.35 + flare;
      g.visible = true;
      g.position.set(sp.x + side * sp.rightX * lat, sp.y, sp.z + side * sp.rightZ * lat);
      g.rotation.set(0, -sp.heading, 0);
    }

    // 5. Recyclable Side Expressway Exits (EXIT // 出口) anchored to the Y-split right edge
    const exitSpacing = 210;
    const exitBase = Math.floor(scrollDist / exitSpacing) - 1;
    for (let i = 0; i < URBAN_EXIT_POOL; i++) {
      const g = this.urbanExitPool[i];
      const distMeters = (exitBase + i) * exitSpacing + 95;
      const ahead = distMeters - scrollDist;
      let overlapsRepairBay = false;
      for (let r = 0; r < state.repairBayCount; r++) {
        const rb = state.repairBays[r];
        if (rb.active && Math.abs(distMeters - rb.distMeters) <= 72) {
          overlapsRepairBay = true;
          break;
        }
      }
      if (
        overlapsRepairBay ||
        ahead < -58 ||
        ahead > 226 ||
        this.isDistInTunnel(distMeters, state)
      ) {
        g.visible = false;
        continue;
      }
      const sp = this.sampleSpineAtZ(-ahead);
      const roadRightEdgeLat = sp.halfW;
      g.visible = true;
      g.position.set(sp.x + sp.rightX * roadRightEdgeLat, sp.y, sp.z + sp.rightZ * roadRightEdgeLat);
      g.rotation.set(0, -sp.heading, 0);
    }

    // 6. Nocturnal Coastal Palm Silhouettes framing the ocean flank (-X) & sparse right promenade (3 instanced draw calls)
    const treeSpacing = 9.5;
    const treeBase = Math.floor(scrollDist / treeSpacing) - 6;
    let treeCount = 0;
    for (let i = 0; i < ROADSIDE_TREE_POOL; i++) {
      const row = Math.floor(i / 2);
      const col = i % 2;
      const worldIdx = treeBase + row;
      const hash = ((worldIdx * 1664525 + col * 1013904223) >>> 16) & 0xff;
      const side = col === 0 || hash % 3 !== 0 ? -1 : 1;
      const distMeters = worldIdx * treeSpacing + (col === 1 ? 4.8 : 0.6);
      const ahead = distMeters - scrollDist;
      if (ahead < -56 || ahead > 220 || this.isDistInTunnel(distMeters, state)) continue;
      const flare = side > 0 ? this.getExitWallFlareAtDist(distMeters, false, state) : 0;
      if (flare > 0.35) continue;
      const sp = this.sampleSpineAtZ(-ahead);
      const latExtra =
        side < 0
          ? col === 0
            ? 2.4 + ((hash & 0x0f) / 15) * 3.4
            : 6.0 + ((hash & 0x0f) / 15) * 4.2
          : 2.6 + ((hash & 0x0f) / 15) * 2.2;
      const lat = sp.halfW + CURB_WIDTH + RAIL_OFFSET + latExtra;
      const scaleXZ = 0.88 + (((hash >> 4) & 0x07) / 7) * 0.34;
      const scaleY = 0.88 + ((hash & 0x07) / 7) * 0.38;
      SCRATCH_EULER.set(0, -sp.heading + (hash & 0x07) * 0.78, 0);
      SCRATCH_QUAT.setFromEuler(SCRATCH_EULER);
      SCRATCH_V3_A.set(
        sp.x + side * sp.rightX * lat,
        sp.y - 0.35,
        sp.z + side * sp.rightZ * lat
      );
      SCRATCH_V3_B.set(scaleXZ, scaleY, scaleXZ);
      SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
      this.roadsideTreeTrunkMesh.setMatrixAt(treeCount, SCRATCH_MAT4);
      this.roadsideTreeCanopyLowMesh.setMatrixAt(treeCount, SCRATCH_MAT4);
      this.roadsideTreeCanopyTopMesh.setMatrixAt(treeCount, SCRATCH_MAT4);
      treeCount++;
    }
    this.roadsideTreeTrunkMesh.count = treeCount;
    this.roadsideTreeCanopyLowMesh.count = treeCount;
    this.roadsideTreeCanopyTopMesh.count = treeCount;
    this.roadsideTreeTrunkMesh.instanceMatrix.needsUpdate = true;
    this.roadsideTreeCanopyLowMesh.instanceMatrix.needsUpdate = true;
    this.roadsideTreeCanopyTopMesh.instanceMatrix.needsUpdate = true;
  }

  private updateRepairBays(state: Renderer3DFrameState): void {
    const deckOffsets = [-22.5, -7.5, 7.5, 22.5];
    const pulse = 0.86 + 0.14 * Math.sin(state.animTime * 9.5);

    for (let i = 0; i < REPAIR_BAY_POOL; i++) {
      const rig = this.repairBayPool[i];
      if (i >= state.repairBayCount) {
        rig.root.visible = false;
        continue;
      }
      const b = state.repairBays[i];
      const maxSpan = b.bayHalfMeters + Math.max(b.entryRampMeters, b.exitRampMeters);
      if (!b.active || b.aheadMeters + maxSpan < -56 || b.aheadMeters - maxSpan > 232) {
        rig.root.visible = false;
        continue;
      }

      rig.root.visible = true;

      // Entry taper apron at bay start
      const entryAhead = b.aheadMeters - b.bayHalfMeters - b.entryRampMeters * 0.5;
      const spEntry = this.sampleSpineAtZ(-entryAhead);
      rig.entryGroup.position.set(
        spEntry.x + spEntry.rightX * spEntry.halfW,
        spEntry.y,
        spEntry.z + spEntry.rightZ * spEntry.halfW
      );
      rig.entryGroup.rotation.set(0, -spEntry.heading, 0);

      // Segmented bay floor decks aligned to spine
      for (let s = 0; s < rig.deckSegs.length; s++) {
        const segAhead = b.aheadMeters + deckOffsets[s];
        const spSeg = this.sampleSpineAtZ(-segAhead);
        const seg = rig.deckSegs[s];
        seg.position.set(
          spSeg.x + spSeg.rightX * spSeg.halfW,
          spSeg.y,
          spSeg.z + spSeg.rightZ * spSeg.halfW
        );
        seg.rotation.set(0, -spSeg.heading, 0);
      }

      // Center gantry, illuminated REPAIR // PIT 24H sign & floor pad
      const spCenter = this.sampleSpineAtZ(-b.aheadMeters);
      rig.centerGroup.position.set(
        spCenter.x + spCenter.rightX * spCenter.halfW,
        spCenter.y,
        spCenter.z + spCenter.rightZ * spCenter.halfW
      );
      rig.centerGroup.rotation.set(0, -spCenter.heading, 0);

      // Exit merge ramp + MERGE ◄ sign post
      const exitAhead = b.aheadMeters + b.bayHalfMeters + b.exitRampMeters * 0.5;
      const spExit = this.sampleSpineAtZ(-exitAhead);
      rig.exitGroup.position.set(
        spExit.x + spExit.rightX * spExit.halfW,
        spExit.y,
        spExit.z + spExit.rightZ * spExit.halfW
      );
      rig.exitGroup.rotation.set(0, -spExit.heading, 0);

      // Unlit MeshBasicMaterial color feedback for repair bay state (zero per-pixel lighting)
      if (b.repairing || b.flashTimer > 0) {
        rig.padMat.color.setHex(0x34d399).multiplyScalar(pulse);
        rig.stripMat.color.setHex(0x34d399);
        rig.signMat.color.setHex(0xd1fae5);
        rig.mergeMat.color.setHex(0xd1fae5);
      } else if (b.used) {
        rig.padMat.color.setHex(0x059669);
        rig.stripMat.color.setHex(0x10b981);
        rig.signMat.color.setHex(0x94a3b8);
        rig.mergeMat.color.setHex(0x94a3b8);
      } else {
        rig.padMat.color.setHex(0x22d3ee).multiplyScalar(pulse);
        rig.stripMat.color.setHex(0x22d3ee).multiplyScalar(pulse);
        rig.signMat.color.setHex(0xe0f2fe);
        rig.mergeMat.color.setHex(0xe2e8f0);
      }
    }
  }

  private updateCurveSigns(state: Renderer3DFrameState): void {
    const markers = getTrackCurveSignMarkers(state.trackId);
    const cycleLen = isRioCircuitTrack(state.trackId)
      ? RIO_LAP_LENGTH_METERS
      : TRACK_CURVE_CYCLE_METERS;
    const cycleDist = ((state.distanceMeters % cycleLen) + cycleLen) % cycleLen;
    const mirrorSign = state.mirrorMode ? -1 : 1;
    const seqFrame = Math.floor(state.animTime * 8) % 3;

    let used = 0;
    for (let i = 0; i < markers.length && used < CURVE_SIGN_POOL; i++) {
      const m = markers[i];
      // Show 3D >>> warning boards on shoulder ahead of medium (2) & tight (3) curves
      if (m.severity < 2) continue;

      let ahead = m.distanceMeters - cycleDist;
      if (ahead < -cycleLen * 0.5) {
        ahead += cycleLen;
      } else if (ahead > cycleLen * 0.5) {
        ahead -= cycleLen;
      }

      if (ahead < -48 || ahead > 215) continue;

      const dir = m.direction * mirrorSign; // +1 = right turn, -1 = left turn
      const outerSide = dir > 0 ? -1 : 1; // Place chevron board on the outer edge of the curve
      const sp = this.sampleSpineAtZ(-ahead);
      const lat = sp.halfW + CURB_WIDTH + RAIL_OFFSET + 1.55;

      const rig = this.curveSignPool[used++];
      rig.root.visible = true;
      rig.root.position.set(
        sp.x + outerSide * sp.rightX * lat,
        sp.y - 0.04,
        sp.z + outerSide * sp.rightZ * lat
      );
      // Angle slightly inward toward the oncoming player for maximum readability
      rig.root.rotation.set(0, -sp.heading + outerSide * 0.2, 0);

      const isSharp = m.severity >= 3;
      const frames = isSharp
        ? dir > 0
          ? this.curveSignRedRightFrames
          : this.curveSignRedLeftFrames
        : dir > 0
        ? this.curveSignYellowRightFrames
        : this.curveSignYellowLeftFrames;
      const targetTex = frames[seqFrame];
      if (rig.boardMat.map !== targetTex) {
        rig.boardMat.map = targetTex;
        rig.boardMat.needsUpdate = true;
      }
      // Subtle anime pulse when approaching within 80m
      const pulse = ahead < 80 ? 1.0 + Math.sin(state.animTime * 14) * 0.06 : 1.0;
      rig.root.scale.set(pulse, pulse, 1);
    }

    for (let i = used; i < CURVE_SIGN_POOL; i++) {
      this.curveSignPool[i].root.visible = false;
    }
  }

  private updateAnimeVfx(state: Renderer3DFrameState): void {
    const dt = Math.max(0.001, Math.min(0.05, state.dt));
    const p = state.player;
    const vfx = state.vfx;
    const playerWorldX = p.roadOffsetX * this.activeLatScale;
    const speedMps = p.speedKmh / 3.6;

    // 1. Emit light translucent drift smoke puffs from actual RL/RR rear tires during drift (max 1 puff / 0.045s)
    const strongLateralSlide = vfx.skidDir !== 0 || Math.abs(p.driftAngle) > 0.14;
    const shouldEmitSmoke =
      state.phase === 'playing' &&
      p.crashTimer <= 0 &&
      p.jumpZ <= 1 &&
      (!p.rushActive || p.rushIsGrounded) &&
      p.speedKmh > 60 &&
      (vfx.isDrifting || strongLateralSlide);

    if (shouldEmitSmoke) {
      this.driftSmokeEmitAccum += dt;
      if (this.driftSmokeEmitAccum >= 0.045) {
        this.driftSmokeEmitAccum = Math.min(this.driftSmokeEmitAccum - 0.045, 0.044);
        this.driftSmokeTireFlip = -this.driftSmokeTireFlip;
        const rearHalfTrack =
          this.hasPlayerGlb && this.playerGlbWheelSpinPivots.length > 0
            ? this.playerGlbRearHalfTrack
            : 0.97;
        const rearAxleZ =
          this.hasPlayerGlb && this.playerGlbWheelSpinPivots.length > 0
            ? this.playerGlbRearAxleZ
            : 1.28;
        const localTireX = this.driftSmokeTireFlip * rearHalfTrack;
        const cosYaw = Math.cos(this.smoothBodyYaw);
        const sinYaw = Math.sin(this.smoothBodyYaw);
        const tireX = playerWorldX + localTireX * cosYaw + rearAxleZ * sinYaw;
        const tireZ = -localTireX * sinYaw + rearAxleZ * cosYaw;
        const slipVx = -p.steerAngle * 1.35 + (this.nextVfxRand() - 0.5) * 0.65;
        const puffVz = Math.min(22, 6 + speedMps * 0.18);
        this.spawnDriftSmokePuff(
          tireX,
          0.14,
          tireZ,
          slipVx,
          0.9 + this.nextVfxRand() * 0.5,
          puffVz,
          0.46 + this.nextVfxRand() * 0.24
        );
      }
    } else {
      this.driftSmokeEmitAccum = 0;
    }

    // 2. Trigger spark bursts on NEAR MISS, Impact, Guardrail Grind, and PULSO
    if (state.phase === 'playing') {
      if (vfx.nearMissSeq !== this.lastNearMissSeq) {
        this.lastNearMissSeq = vfx.nearMissSeq;
        const side = vfx.nearMissSide !== 0 ? vfx.nearMissSide : 1;
        this.spawnSparkBurst(
          playerWorldX + side * 1.15,
          0.62,
          0.1,
          side,
          vfx.nearMissExtreme ? 12 : 8,
          'nearmiss'
        );
      }

      if (vfx.impactSeq !== this.lastImpactSeq) {
        this.lastImpactSeq = vfx.impactSeq;
        const side = vfx.impactSide;
        this.spawnSparkBurst(
          playerWorldX + (side !== 0 ? side * 1.1 : 0),
          0.58,
          -0.2,
          side,
          12,
          'impact'
        );
      }

      if (vfx.pulseSeq !== this.lastPulseSeq) {
        this.lastPulseSeq = vfx.pulseSeq;
        this.spawnSparkBurst(playerWorldX, 0.55, 0.0, 0, 16, 'pulse');
      }

      // Continuous sparks while grinding along the guardrail
      if (vfx.wallGrindSide !== 0 && p.speedKmh > 55) {
        this.wallGrindSparkAccum += dt * 36;
        while (this.wallGrindSparkAccum >= 1) {
          this.wallGrindSparkAccum -= 1;
          const side = vfx.wallGrindSide;
          const r1 = this.nextVfxRand();
          const r2 = this.nextVfxRand();
          this.spawnSparkStreak(
            playerWorldX + side * 1.14,
            0.46 + r1 * 0.25,
            (r2 - 0.5) * 1.8,
            -side * (3.5 + r1 * 6.5),
            1.6 + r2 * 3.2,
            10 + speedMps * 0.22,
            r1 > 0.45 ? 0xfde047 : 0xf97316,
            0.85 + r2 * 0.65,
            0.18 + r1 * 0.12
          );
        }
      } else {
        this.wallGrindSparkAccum = 0;
      }

      // Emit cyan/emerald repair sparks around player car while repairing on the Express Bay pad
      if (vfx.repairParticlesActive) {
        this.repairSparkAccum += dt * 42;
        while (this.repairSparkAccum >= 1) {
          this.repairSparkAccum -= 1;
          const sp = this.repairSparkPool[this.repairSparkCursor];
          this.repairSparkCursor = (this.repairSparkCursor + 1) % REPAIR_SPARK_POOL;
          const r1 = this.nextVfxRand();
          const r2 = this.nextVfxRand();
          const r3 = this.nextVfxRand();
          const side = r1 > 0.5 ? 1 : -1;
          sp.active = true;
          sp.x = playerWorldX + side * (0.72 + r2 * 0.45);
          sp.y = 0.25 + r3 * 0.65;
          sp.z = (r1 - 0.5) * 2.8;
          sp.vx = side * (1.4 + r2 * 2.4);
          sp.vy = 2.6 + r3 * 3.8;
          sp.vz = 3.5 + r1 * 6.5;
          sp.maxLife = 0.28 + r2 * 0.14;
          sp.life = sp.maxLife;
          sp.length = 0.65 + r3 * 0.45;
          sp.mat.color.setHex(r2 > 0.55 ? 0x34d399 : r2 > 0.2 ? 0x22d3ee : 0xa7f3d0);
          sp.mat.opacity = 1;
          sp.mesh.visible = true;
          sp.mesh.position.set(sp.x, sp.y, sp.z);
        }
      } else {
        this.repairSparkAccum = 0;
      }
    } else {
      this.lastNearMissSeq = vfx.nearMissSeq;
      this.lastImpactSeq = vfx.impactSeq;
      this.lastPulseSeq = vfx.pulseSeq;
      this.repairSparkAccum = 0;
    }

    // 3. Step active drift smoke puffs (zero allocations)
    for (let i = 0; i < DRIFT_SMOKE_POOL; i++) {
      const s = this.driftSmokePool[i];
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      const progress = 1 - s.life / s.maxLife;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.vy *= 0.95;
      s.mesh.position.set(s.x, s.y, s.z);
      const expand = s.baseScale + progress * 0.14;
      s.mesh.scale.set(expand, expand * 0.6, expand);
      s.mesh.rotation.y += dt * 1.8;
      const remain = Math.max(0, 1 - progress);
      s.mat.opacity = remain * 0.3;
    }

    // 4. Step active anime sparks (zero allocations)
    for (let i = 0; i < SPARK_POOL; i++) {
      const sp = this.sparkPool[i];
      if (!sp.active) continue;
      sp.life -= dt;
      if (sp.life <= 0) {
        sp.active = false;
        sp.mesh.visible = false;
        continue;
      }
      const remain = sp.life / sp.maxLife;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;
      sp.vy -= 14.5 * dt; // Crisp gravity arc
      if (sp.y < 0.08) {
        sp.y = 0.08;
        sp.vy = Math.abs(sp.vy) * 0.35;
      }
      sp.mesh.position.set(sp.x, sp.y, sp.z);
      SCRATCH_V3_A.set(sp.x + sp.vx, sp.y + sp.vy, sp.z + sp.vz);
      sp.mesh.lookAt(SCRATCH_V3_A);
      sp.mesh.scale.set(1, 1, sp.length * (0.45 + remain * 0.75));
      sp.mat.opacity = remain;
    }

    // 5. Step active Express Repair cyan/emerald sparks (zero allocations)
    for (let i = 0; i < REPAIR_SPARK_POOL; i++) {
      const sp = this.repairSparkPool[i];
      if (!sp.active) continue;
      sp.life -= dt;
      if (sp.life <= 0) {
        sp.active = false;
        sp.mesh.visible = false;
        continue;
      }
      const remain = sp.life / sp.maxLife;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;
      sp.vy -= 4.5 * dt;
      sp.mesh.position.set(sp.x, sp.y, sp.z);
      SCRATCH_V3_A.set(sp.x + sp.vx, sp.y + sp.vy, sp.z + sp.vz);
      sp.mesh.lookAt(SCRATCH_V3_A);
      sp.mesh.scale.set(0.9, 0.9, sp.length * (0.45 + remain * 0.75));
      sp.mat.opacity = remain;
    }
  }

  private spawnWaterSprayPuff(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    baseScale: number
  ): void {
    const p = this.waterSprayPool[this.waterSprayCursor];
    this.waterSprayCursor = (this.waterSprayCursor + 1) % WATER_SPRAY_POOL;
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.maxLife = 0.28 + this.nextVfxRand() * 0.16;
    p.life = p.maxLife;
    p.baseScale = baseScale;
    p.mesh.visible = true;
    p.mesh.position.set(x, y, z);
    p.mesh.scale.set(baseScale, baseScale * 0.72, baseScale * 1.35);
    p.mat.opacity = 0.18;
  }

  private updateWeatherVfx(state: Renderer3DFrameState): void {
    const dt = Math.max(0.001, Math.min(0.05, state.dt));
    const p = state.player;
    const playerWorldX = p.roadOffsetX * this.activeLatScale;
    const speedMps = state.phase === 'playing' ? p.speedKmh / 3.6 : 16;

    const showRain = state.phase === 'playing' && !state.isTunnel && state.hasRain;
    const showLeaves = false;

    // 1. Discreet Fine Night Rain Streaks (sparse, fine & unobtrusive, zero allocations)
    this.rainLineSegments.visible = showRain;
    if (showRain) {
      const posArr = this.rainPositions;
      const forwardVz = 13 + speedMps * 0.42;
      const slantX = -0.11;
      const streakLenY = 0.68;
      const streakLenZ = 0.22;
      for (let i = 0; i < RAIN_STREAK_COUNT; i++) {
        let rx = this.rainBaseX[i] - 3.0 * dt;
        let ry = this.rainBaseY[i] - this.rainSpeed[i] * dt;
        let rz = this.rainBaseZ[i] + forwardVz * dt;

        if (ry < 0.05) {
          ry += 16.5;
          rx = playerWorldX + (this.nextVfxRand() - 0.5) * 34;
        }
        if (rz > 14) {
          rz -= 60;
        }
        if (rx < playerWorldX - 18) rx += 36;
        if (rx > playerWorldX + 18) rx -= 36;

        this.rainBaseX[i] = rx;
        this.rainBaseY[i] = ry;
        this.rainBaseZ[i] = rz;

        const base = i * 6;
        posArr[base] = rx;
        posArr[base + 1] = ry;
        posArr[base + 2] = rz;
        posArr[base + 3] = rx + slantX;
        posArr[base + 4] = ry - streakLenY;
        posArr[base + 5] = rz + streakLenZ;
      }
      this.rainLineSegments.geometry.attributes.position.needsUpdate = true;
    }

    // 2. Discreet Rear-Tire Rain Water Mist behind player car (zero allocations)
    const shouldEmitSpray =
      showRain &&
      state.phase === 'playing' &&
      p.crashTimer <= 0 &&
      p.jumpZ <= 1 &&
      p.speedKmh > 65;
    if (shouldEmitSpray) {
      this.waterSprayEmitAccum += dt;
      if (this.waterSprayEmitAccum >= 0.055) {
        this.waterSprayEmitAccum = Math.min(this.waterSprayEmitAccum - 0.055, 0.054);
        this.waterSprayTireFlip = -this.waterSprayTireFlip;
        const tireX = playerWorldX + this.waterSprayTireFlip * 0.92;
        const sprayVz = Math.min(22, 7.0 + speedMps * 0.2);
        this.spawnWaterSprayPuff(
          tireX,
          0.13,
          1.46,
          this.waterSprayTireFlip * (0.38 + this.nextVfxRand() * 0.55),
          1.05 + this.nextVfxRand() * 0.65,
          sprayVz,
          0.36 + this.nextVfxRand() * 0.2
        );
      }
    } else {
      this.waterSprayEmitAccum = 0;
    }

    for (let i = 0; i < WATER_SPRAY_POOL; i++) {
      const s = this.waterSprayPool[i];
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0 || !showRain) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      const progress = 1 - s.life / s.maxLife;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.vy -= 4.2 * dt;
      if (s.y < 0.08) s.y = 0.08;
      s.mesh.position.set(s.x, s.y, s.z);
      const expand = s.baseScale + progress * 0.34;
      s.mesh.scale.set(expand, expand * 0.66, expand * 1.38);
      s.mat.opacity = Math.max(0, 1 - progress) * 0.18;
    }

    // 3. Drifting Autumn Leaves / Petals in Foggy Mountain Season (InstancedMesh, zero allocations)
    this.autumnLeavesMesh.visible = showLeaves;
    if (showLeaves) {
      const t = state.animTime;
      const windZ = 10 + speedMps * 0.32;
      for (let i = 0; i < AUTUMN_LEAF_COUNT; i++) {
        const phase = this.leafPhase[i];
        const gustX = Math.sin(t * 1.9 + phase) * 3.8 + 2.4;
        let lx = this.leafX[i] + gustX * dt;
        let ly = this.leafY[i] - (1.45 + Math.cos(t * 2.6 + phase) * 0.65) * dt;
        let lz = this.leafZ[i] + (windZ + this.leafSpeed[i]) * dt;

        if (ly < 0.25) {
          ly = 10.5 + this.nextVfxRand() * 2.5;
          lx = playerWorldX + (this.nextVfxRand() - 0.5) * 30;
        }
        if (lz > 11) {
          lz -= 62;
        }
        if (lx > playerWorldX + 17) lx -= 34;
        if (lx < playerWorldX - 17) lx += 34;

        this.leafX[i] = lx;
        this.leafY[i] = ly;
        this.leafZ[i] = lz;

        SCRATCH_V3_A.set(lx, ly, lz);
        SCRATCH_EULER.set(t * 3.2 + phase, t * 2.4 + phase * 1.3, t * 4.1 + phase);
        SCRATCH_QUAT.setFromEuler(SCRATCH_EULER);
        SCRATCH_V3_B.set(1, 1, 1);
        SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
        this.autumnLeavesMesh.setMatrixAt(i, SCRATCH_MAT4);
      }
      this.autumnLeavesMesh.instanceMatrix.needsUpdate = true;
    }
  }

  // ==================== MAIN 60 FPS RENDER PASS ====================

  public render(state: Renderer3DFrameState): void {
    if (this.disposed) return;

    this.updateDynamicResolution(state.dt);

    const isShowroom = state.phase === 'title' || state.phase === 'garage';
    if (isShowroom) {
      if (!this.wasShowroomMode) {
        this.wasShowroomMode = true;
        this.raceWorldGroup.visible = false;
        this.garageShowroomGroup.visible = true;
        this.fog.color.setHex(0x090d16);
        this.fog.density = 0.016;
        if (this.scene.background instanceof THREE.Color) {
          this.scene.background.setHex(0x090d16);
        }
        this.scene.environment = null;
        this.hemiLight.color.setHex(0x7aa2d4);
        this.hemiLight.groundColor.setHex(0x222d3f);
        this.hemiLight.intensity = 0.32;
        this.dirLight.color.setHex(0xfffaf2);
        this.dirLight.intensity = 0.95;
        this.dirLight.position.set(-4.6, 5.8, 6.2);
        this.dirLight.target.position.set(0, 0.58, 0);
        this.garageRimLight.color.setHex(0x9ce0ff);
        this.garageRimLight.intensity = 2.8;
        this.garageRimLight.position.set(2.8, 5.2, -6.6);
        this.garageRimLight.target.position.set(0, 0.85, 0.2);
        this.renderer.toneMappingExposure = 0.78;
        this.lastTunnelFogMode = -1;
      }

      this.updatePlayerCar(state);
      this.updateCamera(state);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (this.wasShowroomMode) {
      this.wasShowroomMode = false;
      this.garageShowroomGroup.visible = false;
      this.raceWorldGroup.visible = true;
      this.garageIsDragging = false;
      this.garageTurntableDragVel = 0;
      this.hemiLight.color.setHex(0xd4e6fa);
      this.hemiLight.groundColor.setHex(0x1b2436);
      this.hemiLight.intensity = 0.56;
      this.dirLight.color.setHex(0xfffaf2);
      this.dirLight.intensity = 1.48;
      this.garageRimLight.intensity = 0;
      this.renderer.toneMappingExposure = 1.06;
      this.lastTunnelFogMode = -1;
      this.playerRoot.rotation.set(0, 0, 0);
      this.chassisGroup.rotation.set(0, 0, 0);
      this.smoothBodyYaw = 0;
      this.smoothBodyRoll = 0;
      this.smoothBodyPitch = 0;
    }

    this.updateTrackSpine(state);
    this.updateTrackMeshes(state);
    this.updateBiomePalette(state);
    this.updateBiomeScenery(state);
    this.updateRepairBays(state);
    this.updateCurveSigns(state);
    this.updatePlayerCar(state);
    this.updateAnimeVfx(state);
    this.updateWeatherVfx(state);
    this.updateFleetVehicles(state);
    this.updatePooledHazards(state);
    this.updateCamera(state);
    this.updateOutlineDistanceCulling();

    this.renderer.render(this.scene, this.camera);
  }
}
