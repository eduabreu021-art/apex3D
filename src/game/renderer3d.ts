import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { HorizonSkyPalette } from './artDirection';
import {
  getRoadSlopeAtDistance,
  getTrackCurveSignMarkers,
  sampleTrackCurveInto,
  TRACK_CURVE_CYCLE_METERS,
  TrackCurveSample,
} from './trackProfiles';
import { AnyTrackId, GamePhase, ROAD_WIDTH } from './types';
import { StagePalette } from './visualTransition';

// ==================== EXTERNAL & LOCAL 3D MODEL CONFIG ====================

const APP_BASE_URL = (import.meta.env.BASE_URL || './').replace(/\/?$/, '/');

function resolveBaseAssetUrl(assetPath: string): string {
  const trimmed = assetPath.trim();
  if (!trimmed) return '';
  if (/^(https?:|data:|blob:)/i.test(trimmed)) return trimmed;
  return `${APP_BASE_URL}${trimmed.replace(/^\/+/, '')}`;
}

export const PLAYER_MODEL_URL = `${APP_BASE_URL}models/civic.glb`;
export const PLAYER_MODEL_FALLBACK_URL = 'https://files.catbox.moe/x5ga5q.glb';
export const PLAYER_MODEL_YAW_OFFSET = Math.PI; // 180 deg — rear faces chase camera (+Z), nose points down track (-Z)

export const PLAYER_YAW_MAX_DEG = 9;
export const PLAYER_YAW_DRIFT_EXTRA_DEG = 10;
export const PLAYER_YAW_SMOOTH_TAU = 0.12;

// ==================== OPTIONAL EXTERNAL/LOCAL NPC 3D MODELS (.GLB) ====================

export const NPC_CUSTOM_GLB_URLS: {
  traffic?: string;
  police?: string;
  truck?: string;
  rival?: string;
} = {};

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

const SPINE_BEHIND_STEPS = 8;
const SPINE_AHEAD_STEPS = 80;
const SPINE_COUNT = SPINE_BEHIND_STEPS + SPINE_AHEAD_STEPS + 1;
const PLAYER_SPINE_IDX = SPINE_BEHIND_STEPS;

const BASE_ROAD_WORLD_WIDTH = 9.75; // 3 narrow urban expressway lanes (~30% narrower than 4-lane road)
const BASE_HALF_ROAD_W = BASE_ROAD_WORLD_WIDTH * 0.5;
const LAT_PX_TO_WORLD = BASE_ROAD_WORLD_WIDTH / ROAD_WIDTH;
const CURB_WIDTH = 0.288;
const CURB_HEIGHT = 0.098;
const RAIL_OFFSET = 0.44;
const WALL_BOTTOM_Y = -0.52;
const WALL_TOP_Y = 1.18;
const WALL_CAP_WIDTH = 0.34;
const JERSEY_TOE_HEIGHT = 0.34;
const LOWER_RAIL_BOTTOM_Y = 0.28;
const LOWER_RAIL_TOP_Y = 0.48;
const UPPER_RAIL_BOTTOM_Y = 0.68;
const UPPER_RAIL_TOP_Y = 0.88;
const TERRAIN_OUTER_W = 115.0;

const CURVE_YAW_GAIN = 0.0086;
const SLOPE_ELEV_GAIN = 1.65;

const GUARDRAIL_POST_POOL = 44;
const CURVE_REFLECTOR_POOL = 48;
const CATS_EYE_POOL = 56;
const LANE_DASH_POOL = 96;
const ROAD_ARROW_POOL = 24;
const DISTANT_SKYLINE_COUNT = 32;
const TUNNEL_SEGMENT_POOL = 18;
const TUNNEL_SEGMENT_LEN = 15.0;
const CROSS_VIADUCT_POOL = 4;
const CROSS_VIADUCT_LIGHT_COUNT = 40;
const SPEED_LINE_3D_COUNT = 10;
const SLIPSTREAM_LINE_COUNT = 16;

// Dedicated pre-allocated fleet sub-pools (zero allocation per frame)
const CIVILIAN_POOL_SIZE = 18;
const TRUCK_POOL_SIZE = 8;
const MOTO_POOL_SIZE = 6;
const RIVAL_POOL_SIZE = 8;
const NPC_SMOOTH_POOL_SIZE = 48;

// Kanjozoku / Osaka Loop Elevated Urban Expressway pools (zero allocation per frame)
const URBAN_BUILDING_POOL = 36;
const MOUNTAIN_CLIFF_POOL = 22;
const URBAN_GANTRY_POOL = 6;
const URBAN_LAMP_POOL = 22;
const VIADUCT_PILLAR_POOL = 14;
const URBAN_EXIT_POOL = 2;
const REPAIR_BAY_POOL = MAX_3D_REPAIR_BAYS;
const REPAIR_BAY_FLARE_W = 3.8;
const CURVE_SIGN_POOL = 12;

const LOWER_CITY_Y = -22;
const LOWER_TRAFFIC_LIGHT_COUNT = 80;
const RAIN_STREAK_COUNT = 160;
const WATER_SPRAY_POOL = 24;
const AUTUMN_LEAF_COUNT = 64;

const FOG_EXP2_DENSITY_NIGHT = 0.0038;
const NIGHT_FOG_HEX = 0x070b14;
const NIGHT_BG_HEX = 0x050811;
const TUNNEL_FOG_HEX = 0x080d1a;
const TUNNEL_FOG_EXP2_DENSITY = 0.0084;
const WET_REFLECTION_POOL = 52;
const OUTLINE_MAX_DIST = 120;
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
  const data = new Uint8Array([76, 182, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RedFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function nextInitTexRand(seedState: { s: number }): number {
  seedState.s = (seedState.s * 1664525 + 1013904223) >>> 0;
  return seedState.s / 4294967296;
}

function createRoadAsphaltTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 1024;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const rng = { s: 48271 };

  // Calibrated mineral slate base so multiplying by roadMat.color (0x111827) preserves rich wet asphalt detail
  ctx.fillStyle = '#b4becd';
  ctx.fillRect(0, 0, w, h);

  // Crisp fine mineral aggregate granulation across 512x1024 tile
  for (let i = 0; i < 9200; i++) {
    const gx = Math.floor(nextInitTexRand(rng) * (w - 32)) + 16;
    const gy = Math.floor(nextInitTexRand(rng) * h);
    const sz = nextInitTexRand(rng) > 0.74 ? 2 : 1;
    const tone = nextInitTexRand(rng);
    if (tone < 0.42) {
      ctx.fillStyle = 'rgba(84, 94, 110, 0.45)';
    } else if (tone < 0.78) {
      ctx.fillStyle = 'rgba(154, 166, 184, 0.34)';
    } else {
      ctx.fillStyle = 'rgba(206, 214, 226, 0.22)';
    }
    ctx.fillRect(gx, gy, sz, sz);
  }

  // Glossy dark rubber tire-wear tracks centered along all 3 expressway lanes (1/6, 1/2, 5/6)
  const laneCenters = [w / 6, w * 0.5, (w * 5) / 6];
  for (let i = 0; i < laneCenters.length; i++) {
    const cx = laneCenters[i];
    ctx.fillStyle = 'rgba(72, 82, 98, 0.42)';
    ctx.fillRect(cx - 34, 0, 18, h);
    ctx.fillRect(cx + 16, 0, 18, h);
    ctx.fillStyle = 'rgba(92, 102, 120, 0.28)';
    ctx.fillRect(cx - 40, 0, 28, h);
    ctx.fillRect(cx + 12, 0, 28, h);
    ctx.fillStyle = 'rgba(56, 65, 80, 0.32)';
    for (let s = 0; s < 30; s++) {
      const sy = Math.floor(nextInitTexRand(rng) * h);
      const sh = 24 + Math.floor(nextInitTexRand(rng) * 52);
      const sx = s % 2 === 0 ? cx - 28 : cx + 20;
      ctx.fillRect(sx, sy, 6, Math.min(sh, h - sy));
    }
  }

  // Painted Japanese C1 expressway floor markings ("80" speed stencil & directional arrows) detected cleanly in shader
  ctx.save();
  ctx.fillStyle = 'rgba(244, 247, 252, 0.88)';
  ctx.font = '900 72px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('80', laneCenters[1], 256);

  for (let a = 0; a < 2; a++) {
    const ax = laneCenters[a === 0 ? 0 : 2];
    const ay = 755;
    ctx.fillRect(ax - 7, ay + 12, 14, 72);
    ctx.beginPath();
    ctx.moveTo(ax, ay - 38);
    ctx.lineTo(ax - 24, ay + 14);
    ctx.lineTo(ax + 24, ay + 14);
    ctx.closePath();
    ctx.fill();
  }

  // Right shoulder warning hatch markings
  ctx.fillStyle = 'rgba(238, 242, 248, 0.72)';
  for (let y = 390; y < 620; y += 36) {
    ctx.beginPath();
    ctx.moveTo(w - 28, y + 18);
    ctx.lineTo(w - 17, y);
    ctx.lineTo(w - 17, y + 12);
    ctx.lineTo(w - 28, y + 30);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Dark metallic viaduct expansion joints with recessed steel plate & bolts
  const jointYs = [0, 512];
  for (let j = 0; j < jointYs.length; j++) {
    const jy = jointYs[j];
    if (jy === 0) {
      ctx.fillStyle = 'rgba(42, 50, 64, 0.85)';
      ctx.fillRect(6, 0, w - 12, 5);
      ctx.fillRect(6, h - 5, w - 12, 5);
      ctx.fillStyle = 'rgba(154, 168, 190, 0.55)';
      ctx.fillRect(6, 5, w - 12, 3);
      ctx.fillRect(6, h - 8, w - 12, 3);
    } else {
      ctx.fillStyle = 'rgba(42, 50, 64, 0.82)';
      ctx.fillRect(6, jy - 4, w - 12, 8);
      ctx.fillStyle = 'rgba(154, 168, 190, 0.52)';
      ctx.fillRect(6, jy - 1, w - 12, 2);
      ctx.fillStyle = 'rgba(184, 196, 214, 0.45)';
      for (let bx = 24; bx < w - 20; bx += 32) {
        ctx.fillRect(bx, jy - 2, 4, 4);
      }
    }
  }

  // Crisp non-blooming outer solid shoulder edge lines at ±X (lane dashes & arrows sit on staggered Y = +0.017..+0.022 overlay layers)
  ctx.fillStyle = '#4e586a';
  ctx.fillRect(0, 0, 6, h);
  ctx.fillRect(w - 6, 0, 6, h);

  ctx.fillStyle = '#f2f5fa';
  ctx.fillRect(8, 0, 7, h);
  ctx.fillRect(w - 15, 0, 7, h);
  ctx.fillStyle = '#4e586a';
  ctx.fillRect(6, 0, 2, h);
  ctx.fillRect(15, 0, 2, h);
  ctx.fillRect(w - 17, 0, 2, h);
  ctx.fillRect(w - 8, 0, 2, h);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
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
      ctx.fillRect(px, py, pw, Math.min(ph, h - py));
    }
  }

  // Painted dividers slightly glossy when wet
  const div1 = Math.round(w / 3);
  const div2 = Math.round((w * 2) / 3);
  ctx.fillStyle = 'rgb(132, 132, 132)';
  for (let y = 20; y < h; y += 128) {
    ctx.fillRect(div1 - 3, y, 7, 66);
    ctx.fillRect(div2 - 3, y, 7, 66);
  }

  // Metallic expansion joints
  ctx.fillStyle = 'rgb(210, 210, 210)';
  ctx.fillRect(0, 0, w, 6);
  ctx.fillRect(0, h - 5, w, 5);
  ctx.fillRect(0, 508, w, 8);
  ctx.fillStyle = 'rgb(122, 122, 122)';
  ctx.fillRect(0, 511, w, 2);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createProceduralEnvironmentMap(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const envScene = new THREE.Scene();
  const tempGeos: THREE.BufferGeometry[] = [];
  const tempMats: THREE.Material[] = [];

  // Dark indigo sky enclosure
  const skyGeo = new THREE.SphereGeometry(40, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 nadir = vec3(0.012, 0.018, 0.042);
        vec3 horizon = vec3(0.032, 0.058, 0.145);
        vec3 zenith = vec3(0.010, 0.016, 0.055);
        vec3 col = mix(nadir, horizon, smoothstep(-0.25, 0.06, h));
        col = mix(col, zenith, smoothstep(0.08, 0.72, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  tempGeos.push(skyGeo);
  tempMats.push(skyMat);
  envScene.add(new THREE.Mesh(skyGeo, skyMat));

  // Restrained midnight urban horizon bands (deep navy-indigo & distant streetlamp amber)
  const bandGeo = new THREE.PlaneGeometry(34, 2.8);
  tempGeos.push(bandGeo);

  const indigoHorizonMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color().setRGB(0.06, 0.14, 0.30),
    side: THREE.DoubleSide,
  });
  const amberHorizonMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color().setRGB(0.45, 0.28, 0.10),
    side: THREE.DoubleSide,
  });
  tempMats.push(indigoHorizonMat, amberHorizonMat);

  const horizonAhead = new THREE.Mesh(bandGeo, indigoHorizonMat);
  horizonAhead.position.set(-7, 2.2, -26);
  horizonAhead.rotation.y = 0.26;
  envScene.add(horizonAhead);

  const horizonRight = new THREE.Mesh(bandGeo, amberHorizonMat);
  horizonRight.position.set(22, 2.4, -14);
  horizonRight.rotation.y = -Math.PI * 0.36;
  envScene.add(horizonRight);

  const horizonLeft = new THREE.Mesh(bandGeo, indigoHorizonMat);
  horizonLeft.position.set(-24, 2.0, -6);
  horizonLeft.rotation.y = Math.PI * 0.42;
  envScene.add(horizonLeft);

  // Overhead soft cool-white streetlamp strips + realistic warm sodium-vapor accents
  const stripGeo = new THREE.PlaneGeometry(1.4, 5.2);
  stripGeo.rotateX(Math.PI / 2);
  tempGeos.push(stripGeo);

  const whiteLampMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color().setRGB(1.30, 1.36, 1.48),
    side: THREE.DoubleSide,
  });
  const amberLampMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color().setRGB(1.45, 0.92, 0.36),
    side: THREE.DoubleSide,
  });
  tempMats.push(whiteLampMat, amberLampMat);

  const lampZs = [-22, -11, 0, 11, 22];
  for (let i = 0; i < lampZs.length; i++) {
    const z = lampZs[i];
    const lampL = new THREE.Mesh(stripGeo, i % 3 === 1 ? amberLampMat : whiteLampMat);
    lampL.position.set(-6.2, 13.5, z);
    envScene.add(lampL);

    const lampR = new THREE.Mesh(stripGeo, i % 3 === 2 ? amberLampMat : whiteLampMat);
    lampR.position.set(6.2, 13.5, z);
    envScene.add(lampR);
  }

  const overheadBarGeo = new THREE.PlaneGeometry(14, 1.1);
  overheadBarGeo.rotateX(Math.PI / 2);
  tempGeos.push(overheadBarGeo);
  const gantryStripA = new THREE.Mesh(overheadBarGeo, whiteLampMat);
  gantryStripA.position.set(0, 14.5, -16);
  const gantryStripB = new THREE.Mesh(overheadBarGeo, whiteLampMat);
  gantryStripB.position.set(0, 14.5, 14);
  envScene.add(gantryStripA, gantryStripB);

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();
  const envTarget = pmremGenerator.fromScene(envScene, 0.032);
  pmremGenerator.dispose();

  for (let i = 0; i < tempGeos.length; i++) {
    tempGeos[i].dispose();
  }
  for (let i = 0; i < tempMats.length; i++) {
    tempMats[i].dispose();
  }

  return envTarget;
}

function createCurbZebraTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const rng = { s: 23497 };

  // Matte muted red (#8c2d29) & dark slate-gray (#2b3342) alternating curb blocks (zero bright white/yellow, zero Bloom blowout)
  ctx.fillStyle = '#8c2d29';
  ctx.fillRect(0, 0, w, h / 2);
  ctx.fillStyle = '#2b3342';
  ctx.fillRect(0, h / 2, w, h / 2);

  for (let i = 0; i < 280; i++) {
    const x = 8 + Math.floor(nextInitTexRand(rng) * (w - 16));
    const y = Math.floor(nextInitTexRand(rng) * h);
    const sz = nextInitTexRand(rng) > 0.72 ? 2 : 1;
    const isDark = nextInitTexRand(rng) > 0.44;
    ctx.fillStyle = isDark ? 'rgba(9, 13, 22, 0.28)' : 'rgba(148, 163, 184, 0.14)';
    ctx.fillRect(x, y, sz, sz);
  }

  ctx.fillStyle = 'rgba(203, 213, 225, 0.08)';
  ctx.fillRect(10, 0, 16, h);

  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, 6, h);
  ctx.fillRect(w - 6, 0, 6, h);
  ctx.fillRect(0, 0, w, 4);
  ctx.fillRect(0, h / 2 - 2, w, 4);
  ctx.fillRect(0, h - 4, w, 4);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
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
    size * 0.14,
    size * 0.5,
    size * 0.5,
    size * 0.48
  );
  grad.addColorStop(0, 'rgba(3, 5, 10, 0.94)');
  grad.addColorStop(0.62, 'rgba(4, 6, 12, 0.64)');
  grad.addColorStop(1, 'rgba(4, 6, 12, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createBuildingFacadeAtlasTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const rng = { s: 73159 };

  // Dark night architectural glass & steel tower base (#0b1220)
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(0, 0, w, h);

  const cols = 8;
  const rows = 12;
  const cellW = w / cols;
  const cellH = h / rows;

  for (let r = 0; r < rows; r++) {
    const y = r * cellH;
    // Horizontal precast concrete / steel spandrel beam
    ctx.fillStyle = '#141f33';
    ctx.fillRect(0, y, w, 7);

    // Subtle mechanical floor neon trim line every 6 stories
    if (r % 6 === 0) {
      ctx.fillStyle = r === 0 ? 'rgba(34, 211, 238, 0.36)' : 'rgba(245, 158, 11, 0.28)';
      ctx.fillRect(0, y + 2, w, 3);
    }

    for (let col = 0; col < cols; col++) {
      const x = col * cellW;
      const gx = x + 4;
      const gy = y + 9;
      const gw = cellW - 8;
      const gh = cellH - 13;

      // Deep dark tinted glass bay (#0b1220)
      ctx.fillStyle = '#0b1220';
      ctx.fillRect(gx, gy, gw, gh);

      const litRoll = nextInitTexRand(rng);
      if (litRoll > 0.58) {
        if (litRoll > 0.84) {
          ctx.fillStyle = 'rgba(251, 191, 36, 0.78)'; // Warm amber interior office glow
        } else if (litRoll > 0.68) {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.76)'; // Cool cyan fluorescent office glow
        } else {
          ctx.fillStyle = 'rgba(186, 230, 253, 0.58)'; // Crisp cool white interior
        }
        ctx.fillRect(gx + 2, gy + 3, gw - 4, gh - 5);
        // Subtle ceiling louver / blind bar
        ctx.fillStyle = 'rgba(11, 18, 32, 0.42)';
        ctx.fillRect(gx + 2, gy + gh * 0.46, gw - 4, 2);
      } else {
        // Subtle midnight reflection sheen on dark glass
        ctx.fillStyle = 'rgba(56, 189, 248, 0.09)';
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
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createHeadlightBeamTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const vertGrad = ctx.createLinearGradient(0, h, 0, 0);
  vertGrad.addColorStop(0.0, 'rgba(224, 242, 254, 0.92)');
  vertGrad.addColorStop(0.24, 'rgba(186, 230, 253, 0.62)');
  vertGrad.addColorStop(0.65, 'rgba(125, 211, 252, 0.24)');
  vertGrad.addColorStop(1.0, 'rgba(125, 211, 252, 0.0)');

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(w * 0.34, h);
  ctx.lineTo(w * 0.66, h);
  ctx.lineTo(w * 0.98, 0);
  ctx.lineTo(w * 0.02, 0);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = vertGrad;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  ctx.globalCompositeOperation = 'destination-in';
  const horizGrad = ctx.createLinearGradient(0, 0, w, 0);
  horizGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  horizGrad.addColorStop(0.24, 'rgba(255, 255, 255, 0.85)');
  horizGrad.addColorStop(0.5, 'rgba(255, 255, 255, 1.0)');
  horizGrad.addColorStop(0.76, 'rgba(255, 255, 255, 0.85)');
  horizGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = horizGrad;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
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
  const w = 256;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Flat cel-shaded ocean bands (turquoise -> deep azure -> crisp white anime foam)
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#0ea5e9';
  ctx.fillRect(0, 0, w * 0.42, h);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(0, 0, w * 0.16, h);

  // Crisp cel-shaded white shoreline surf wave band
  ctx.fillStyle = '#e0f2fe';
  ctx.fillRect(0, 0, 18, h);
  ctx.fillStyle = '#ffffff';
  for (let y = 0; y < h; y += 32) {
    ctx.fillRect(10, y + 4, 14, 18);
    ctx.fillRect(46, y + 12, 24, 6);
    ctx.fillRect(118, y + 2, 34, 5);
    ctx.fillRect(184, y + 18, 28, 5);
  }
  // Thin ink border on inner surf edge
  ctx.fillStyle = '#090b10';
  ctx.fillRect(0, 0, 4, h);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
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

  // Deep nocturnal metropolitan tarmac base far beneath the elevated viaduct
  ctx.fillStyle = '#050811';
  ctx.fillRect(0, 0, size, size);

  // Stylized dark city blocks
  ctx.fillStyle = '#0a1120';
  const blockStep = 128;
  for (let y = 0; y < size; y += blockStep) {
    for (let x = 0; x < size; x += blockStep) {
      ctx.fillRect(x + 14, y + 14, blockStep - 28, blockStep - 28);
      ctx.fillStyle = (x + y) % 256 === 0 ? 'rgba(34, 211, 238, 0.24)' : 'rgba(251, 191, 36, 0.2)';
      ctx.fillRect(x + 24, y + 26, 20, 8);
      ctx.fillRect(x + 68, y + 54, 24, 10);
      ctx.fillRect(x + 32, y + 84, 30, 8);
      ctx.fillStyle = '#0a1120';
    }
  }

  // Subtle wet nocturnal avenue gridlines (cool cyan + muted amber)
  for (let p = 0; p < size; p += blockStep) {
    ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.fillRect(p - 5, 0, 10, size);
    ctx.fillRect(0, p - 5, size, 10);

    ctx.fillStyle = 'rgba(186, 230, 253, 0.34)';
    ctx.fillRect(p - 1, 0, 2, size);
    ctx.fillRect(0, p - 1, size, 2);
  }

  // Cool intersection streetlights
  for (let y = 0; y < size; y += blockStep) {
    for (let x = 0; x < size; x += blockStep) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.62)';
      ctx.fillRect(x - 4, y - 4, 8, 8);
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
  policeLiveryGroup: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  cabinGroup: THREE.Group;
  trunkMesh: THREE.Mesh;
  trunkOutline: THREE.Mesh;
  taillightMat: THREE.MeshStandardMaterial;
  brakeHaloMesh: THREE.Mesh;
  brakeHaloMat: THREE.MeshBasicMaterial;
  signalLeftMat: THREE.MeshBasicMaterial;
  signalRightMat: THREE.MeshBasicMaterial;
  signalLeftHalo: THREE.Mesh;
  signalRightHalo: THREE.Mesh;
  sirenGroup: THREE.Group;
  sirenRedMat: THREE.MeshStandardMaterial;
  sirenBlueMat: THREE.MeshStandardMaterial;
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
  taillightMat: THREE.MeshStandardMaterial;
  brakeHaloMesh: THREE.Mesh;
  brakeHaloMat: THREE.MeshBasicMaterial;
  signalLeftMat: THREE.MeshBasicMaterial;
  signalRightMat: THREE.MeshBasicMaterial;
  signalLeftHalo: THREE.Mesh;
  signalRightHalo: THREE.Mesh;
  lastHex: string;
  lastAccentHex: string;
}

interface MotoRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  helmetMat: THREE.MeshToonMaterial;
  taillightMat: THREE.MeshStandardMaterial;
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
  taillightMat: THREE.MeshStandardMaterial;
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
  neonMat: THREE.MeshStandardMaterial;
  taillightMat: THREE.MeshStandardMaterial;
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
  boardMat: THREE.MeshStandardMaterial;
}

interface RepairBayRig {
  root: THREE.Group;
  entryGroup: THREE.Group;
  deckSegs: THREE.Group[];
  centerGroup: THREE.Group;
  exitGroup: THREE.Group;
  padMat: THREE.MeshStandardMaterial;
  signMat: THREE.MeshStandardMaterial;
  stripMat: THREE.MeshStandardMaterial;
  mergeMat: THREE.MeshStandardMaterial;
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

// ==================== REUSABLE GLB CEL-SHADED MODEL LOADER ====================

// Enable Three.js FileLoader cache before instantiating GLTFLoader to avoid re-downloading large .glb models
THREE.Cache.enabled = true;
const SHARED_DRACO_LOADER = new DRACOLoader();
SHARED_DRACO_LOADER.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
const SHARED_GLTF_LOADER = new GLTFLoader();
SHARED_GLTF_LOADER.setCrossOrigin('anonymous');
SHARED_GLTF_LOADER.setDRACOLoader(SHARED_DRACO_LOADER);
const SHARED_TEXTURE_LOADER = new THREE.TextureLoader();
SHARED_TEXTURE_LOADER.setCrossOrigin('anonymous');
const GLASS_OR_LENS_PATTERN = /glass|window|windshield|vidro|lens|light|lamp|glow|mirror/i;
const SKIP_OUTLINE_PATTERN = /shadow|ground|plane|decal/i;

function isGlassOrTransparentMaterial(meshName: string, mat: THREE.Material): boolean {
  const matName = mat.name || '';
  if (GLASS_OR_LENS_PATTERN.test(meshName) || GLASS_OR_LENS_PATTERN.test(matName)) {
    return true;
  }
  if (mat.transparent || mat.opacity < 0.96) {
    return true;
  }
  const phys = mat as THREE.MeshPhysicalMaterial;
  if (typeof phys.transmission === 'number' && phys.transmission > 0.05) {
    return true;
  }
  return false;
}

function optimizeMaterialTexturesForMobile(mat: THREE.Material): void {
  const std = mat as THREE.MeshStandardMaterial;
  if (std.map) {
    std.map.anisotropy = 1;
    std.map.colorSpace = THREE.SRGBColorSpace;
  }
  if (std.emissiveMap) std.emissiveMap.anisotropy = 1;
  if (std.alphaMap) std.alphaMap.anisotropy = 1;
  if (std.normalMap) std.normalMap.anisotropy = 1;
  if (std.roughnessMap) std.roughnessMap.anisotropy = 1;
  if (std.metalnessMap) std.metalnessMap.anisotropy = 1;
}

function convertOpaqueMaterialToCelToon(
  orig: THREE.Material,
  toonGradient: THREE.DataTexture
): THREE.MeshToonMaterial {
  const src = orig as THREE.MeshStandardMaterial;
  const color =
    src.color instanceof THREE.Color ? src.color.clone() : new THREE.Color(0xffffff);
  const map = src.map ?? null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 1;
  }
  const alphaMap = src.alphaMap ?? null;
  if (alphaMap) {
    alphaMap.anisotropy = 1;
  }
  const emissiveMap = src.emissiveMap ?? null;
  if (emissiveMap) {
    emissiveMap.anisotropy = 1;
  }
  const emissive =
    src.emissive instanceof THREE.Color ? src.emissive.clone() : new THREE.Color(0x000000);
  const toonMat = new THREE.MeshToonMaterial({
    color,
    map,
    alphaMap,
    emissive,
    emissiveMap,
    emissiveIntensity: typeof src.emissiveIntensity === 'number' ? src.emissiveIntensity : 1,
    gradientMap: toonGradient,
    transparent: false,
    opacity: 1,
    side: orig.side,
    vertexColors: orig.vertexColors,
    alphaTest: orig.alphaTest,
  });
  toonMat.name = orig.name;
  orig.dispose();
  return toonMat;
}

function convertOpaqueMaterialToCarStandard(
  orig: THREE.Material,
  isTireLike: boolean
): THREE.MeshStandardMaterial {
  const src = orig as THREE.MeshStandardMaterial;
  const color =
    src.color instanceof THREE.Color ? src.color.clone() : new THREE.Color(0xffffff);
  const map = src.map ?? null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 1;
  }
  const alphaMap = src.alphaMap ?? null;
  if (alphaMap) alphaMap.anisotropy = 1;
  const emissiveMap = src.emissiveMap ?? null;
  if (emissiveMap) emissiveMap.anisotropy = 1;
  const normalMap = src.normalMap ?? null;
  if (normalMap) normalMap.anisotropy = 1;
  const emissive =
    src.emissive instanceof THREE.Color ? src.emissive.clone() : new THREE.Color(0x000000);
  const stdMat = new THREE.MeshStandardMaterial({
    color,
    map,
    alphaMap,
    normalMap,
    emissive,
    emissiveMap,
    emissiveIntensity: typeof src.emissiveIntensity === 'number' ? src.emissiveIntensity : 1,
    roughness: isTireLike ? 0.85 : 0.22,
    metalness: isTireLike ? 0.05 : 0.36,
    envMapIntensity: isTireLike ? 0.2 : 1.35,
    transparent: false,
    opacity: 1,
    side: orig.side,
    vertexColors: orig.vertexColors,
    alphaTest: orig.alphaTest,
  });
  stdMat.name = orig.name;
  orig.dispose();
  return stdMat;
}

/**
 * Loads a real .glb model (local public/models/... or external CORS URL via GLTFLoader
 * with setCrossOrigin('anonymous')), scales proportionally to targetLength (~4.2 units),
 * centers X and Z with tire base resting at y = 0, applies optional yawOffset (radians),
 * converts opaque materials to MeshToonMaterial or reflective car-paint MeshStandardMaterial,
 * adds a thin BackSide ink outline (~1.012) strictly on opaque body parts (never on glass or
 * transparent materials), and disables frustum culling on all children.
 * Returns null gracefully on 404 or network/CORS errors without throwing.
 */
export async function loadCelShadedModel(
  url: string,
  targetLength: number,
  outlineScale = 1.012,
  sharedToonGradient?: THREE.DataTexture,
  sharedOutlineMat?: THREE.MeshBasicMaterial,
  yawOffset?: number,
  onToonMaterial?: (mat: THREE.MeshToonMaterial, matName: string, meshName: string) => void,
  onStandardCarMaterial?: (mat: THREE.MeshStandardMaterial, matName: string, meshName: string) => void
): Promise<THREE.Group | null> {
  try {
    const isExternalUrl = /^https?:\/\//i.test(url);
    let rawScene: THREE.Group;

    if (isExternalUrl) {
      rawScene = await new Promise<THREE.Group>((resolve, reject) => {
        SHARED_GLTF_LOADER.load(
          url,
          (gltf) => resolve(gltf.scene),
          undefined,
          (err) => reject(err)
        );
      });
    } else {
      if (typeof fetch !== 'function') return null;
      const response = await fetch(url);
      if (!response.ok) return null;

      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('text/html')) return null;

      const buffer = await response.arrayBuffer();
      if (buffer.byteLength < 12) return null;

      // Verify binary GLB magic header ("glTF") or JSON GLTF opening brace ("{")
      const header = new Uint8Array(buffer, 0, 4);
      const isGlb =
        header[0] === 0x67 && header[1] === 0x6c && header[2] === 0x54 && header[3] === 0x46;
      const isJsonGltf = header[0] === 0x7b;
      if (!isGlb && !isJsonGltf) return null;

      rawScene = await new Promise<THREE.Group>((resolve, reject) => {
        SHARED_GLTF_LOADER.parse(
          buffer,
          '',
          (gltf) => resolve(gltf.scene),
          (err) => reject(err)
        );
      });
    }

    // 1. Apply orientation (explicit yawOffset when provided, or auto-align rear to +Z)
    rawScene.updateMatrixWorld(true);
    const initialBox = new THREE.Box3().setFromObject(rawScene);
    const initialSize = initialBox.getSize(new THREE.Vector3());
    if (initialSize.x <= 0 && initialSize.y <= 0 && initialSize.z <= 0) {
      return null;
    }

    if (typeof yawOffset === 'number') {
      rawScene.rotation.y = yawOffset;
    } else if (initialSize.x > initialSize.z * 1.15) {
      rawScene.rotation.y = Math.PI / 2;
    } else {
      rawScene.rotation.y = Math.PI;
    }
    rawScene.updateMatrixWorld(true);

    // 2. Scale proportionally so car length matches targetLength (~4.2 units on track)
    const orientedBox = new THREE.Box3().setFromObject(rawScene);
    const orientedSize = orientedBox.getSize(new THREE.Vector3());
    const currentLen = Math.max(orientedSize.z, orientedSize.x, 0.001);
    const scaleFactor = targetLength / currentLen;
    rawScene.scale.multiplyScalar(scaleFactor);
    rawScene.updateMatrixWorld(true);

    // 3. Center X and Z cleanly and rest the tire base exactly at y = 0
    const scaledBox = new THREE.Box3().setFromObject(rawScene);
    const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
    rawScene.position.set(
      rawScene.position.x - scaledCenter.x,
      rawScene.position.y - scaledBox.min.y,
      rawScene.position.z - scaledCenter.z
    );

    const wrapper = new THREE.Group();
    wrapper.add(rawScene);

    // 4. Convert opaque materials to cel-shaded MeshToonMaterial (anisotropy = 1) & add thin BackSide ink outline
    const toonGradient = sharedToonGradient ?? createToonGradientTexture();
    const outlineMat =
      sharedOutlineMat ??
      new THREE.MeshBasicMaterial({
        color: 0x090b10,
        side: THREE.BackSide,
      });

    const meshes: THREE.Mesh[] = [];
    wrapper.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        meshes.push(obj as THREE.Mesh);
      }
    });

    const centroid = new THREE.Vector3();
    for (let i = 0; i < meshes.length; i++) {
      const mesh = meshes[i];
      const origMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      let hasOpaqueBodyMat = false;
      let isGlassMesh = false;

      const converted: THREE.Material[] = [];
      for (let m = 0; m < origMats.length; m++) {
        const orig = origMats[m];
        if (!orig) continue;
        const glassLike = isGlassOrTransparentMaterial(mesh.name || '', orig);
        if (glassLike) {
          isGlassMesh = true;
          optimizeMaterialTexturesForMobile(orig);
          converted.push(orig);
        } else {
          hasOpaqueBodyMat = true;
          if (onStandardCarMaterial) {
            const isTireLike = /tire|pneu|rubber/i.test(`${orig.name || ''} ${mesh.name || ''}`);
            const stdMat = convertOpaqueMaterialToCarStandard(orig, isTireLike);
            onStandardCarMaterial(stdMat, orig.name || '', mesh.name || '');
            converted.push(stdMat);
          } else {
            const toonMat = convertOpaqueMaterialToCelToon(orig, toonGradient);
            if (onToonMaterial) {
              onToonMaterial(toonMat, orig.name || '', mesh.name || '');
            }
            converted.push(toonMat);
          }
        }
      }

      if (converted.length === 1) {
        mesh.material = converted[0];
      } else if (converted.length > 1) {
        mesh.material = converted;
      }

      // Add thin BackSide ink outline (~1.012) ONLY on opaque body parts (never on glass or transparent parts)
      const skipOutline = SKIP_OUTLINE_PATTERN.test(mesh.name || '');
      if (hasOpaqueBodyMat && !isGlassMesh && !skipOutline && outlineScale > 1.0 && mesh.geometry) {
        mesh.geometry.computeBoundingBox();
        const bb = mesh.geometry.boundingBox;
        const outlineMesh = new THREE.Mesh(mesh.geometry, outlineMat);
        outlineMesh.scale.setScalar(outlineScale);
        if (bb) {
          bb.getCenter(centroid);
          const offsetFactor = 1 - outlineScale;
          outlineMesh.position.set(
            centroid.x * offsetFactor,
            centroid.y * offsetFactor,
            centroid.z * offsetFactor
          );
        }
        outlineMesh.frustumCulled = false;
        outlineMesh.userData.isCelOutline = true;
        mesh.add(outlineMesh);
      }
    }

    // 5. Disable frustum culling across the entire loaded hierarchy for stable mobile rendering
    wrapper.traverse((obj) => {
      obj.frustumCulled = false;
    });

    return wrapper;
  } catch {
    return null;
  }
}

// ==================== GPU SPEED/NITRO POST-PROCESSING SHADER ====================

const SPEED_NITRO_POST_SHADER = {
  name: 'SpeedNitroPostShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uChromaticPx: { value: 0 },
    uVignetteAmount: { value: 0 },
    uVignetteTint: { value: new THREE.Color(0x0f172a) },
    uTexelSize: { value: new THREE.Vector2(1 / 360, 1 / 640) },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uChromaticPx;
    uniform float uVignetteAmount;
    uniform vec3 uVignetteTint;
    uniform vec2 uTexelSize;
    varying vec2 vUv;
    void main() {
      vec4 baseSample = texture2D(tDiffuse, vUv);
      vec3 col = baseSample.rgb;

      float xFromCenter = vUv.x - 0.5;
      float xDist = abs(xFromCenter) * 2.0;
      float lateralEdge = smoothstep(0.44, 0.98, xDist);
      float chromaPx = clamp(uChromaticPx, 0.0, 1.2) * lateralEdge;

      if (chromaPx > 0.001) {
        vec2 offset = vec2((xFromCenter >= 0.0 ? 1.0 : -1.0) * chromaPx * uTexelSize.x, 0.0);
        col.r = texture2D(tDiffuse, clamp(vUv + offset, 0.001, 0.999)).r;
        col.b = texture2D(tDiffuse, clamp(vUv - offset, 0.001, 0.999)).b;
      }

      // Vignette strictly on lateral borders and lower half; zero in upper third (uv.y > 0.66) and crisp center
      float upperCutoff = vUv.y > 0.66 ? 0.0 : smoothstep(0.66, 0.46, vUv.y);
      float sideVig = smoothstep(0.42, 0.98, xDist);
      float lowerCornerVig = smoothstep(0.48, 0.0, vUv.y) * smoothstep(0.18, 0.62, xDist);
      float bottomEdgeVig = smoothstep(0.14, 0.0, vUv.y);
      float vigMask = clamp(max(sideVig, max(lowerCornerVig, bottomEdgeVig)), 0.0, 1.0) * upperCutoff;
      float vig = vigMask * clamp(uVignetteAmount, 0.0, 0.25);
      col = mix(col, col * uVignetteTint, vig);

      gl_FragColor = vec4(col, baseSample.a);
    }
  `,
};

// ==================== MAIN CEL-SHADED 3D RENDERER ====================

export class CelShadedRenderer3D {
  private readonly hostCanvas: HTMLCanvasElement;
  public readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly bloomPass: UnrealBloomPass;
  private readonly speedPostPass: ShaderPass;
  private readonly outputPass: OutputPass;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly isSoftwareGl: boolean;
  private lastComposerDpr = -1;
  private cssWidth = 360;
  private cssHeight = 640;
  private dynamicPixelRatio = 1;
  public qualityTier: 0 | 1 | 2 = 2;
  private emaDt = 1 / 60;
  private estimatedFps = 60;
  private lowFpsTimer = 0;
  private highFpsTimer = 0;
  private resolutionCooldownTimer = 0;
  private fpsDebugBadge: HTMLDivElement | null = null;
  private fpsBadgeUpdateAccum = 0.25;
  private lastDisplayedFps = -1;
  private lastDisplayedDpr = -1;
  private smoothedSpeedPostLevel = 0;
  private smoothedNitroPostLevel = 0;
  private speedPostFade = 0;
  private nitroRimFlashProgress = 0;

  // Shared cel-shading assets (zero allocation per frame)
  private readonly toonGradient: THREE.DataTexture;
  private readonly outlineMat: THREE.MeshBasicMaterial;
  private readonly playerOutlineMat: THREE.MeshBasicMaterial;
  private readonly roadTex: THREE.CanvasTexture;
  private readonly roadArrowTex: THREE.CanvasTexture;
  private readonly roadRoughnessTex: THREE.CanvasTexture;
  private readonly envMapTarget: THREE.WebGLRenderTarget;
  private readonly curbTex: THREE.CanvasTexture;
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
  private readonly headlightBeamTex: THREE.CanvasTexture;
  private readonly lampHaloTex: THREE.CanvasTexture;
  private readonly wetReflectionTex: THREE.CanvasTexture;
  private readonly verticalNeonSignTexs: THREE.CanvasTexture[];

  // Shared vehicle materials reused across all fleet pools
  private readonly sharedDarkTrimMat: THREE.MeshToonMaterial;
  private readonly sharedGlassMat: THREE.MeshToonMaterial;
  private readonly sharedWhiteReflectMat: THREE.MeshBasicMaterial;
  private readonly sharedTireMat: THREE.MeshToonMaterial;
  private readonly sharedRimMat: THREE.MeshToonMaterial;
  private readonly sharedHeadlightMat: THREE.MeshBasicMaterial;
  private readonly sharedExhaustMat: THREE.MeshToonMaterial;
  private readonly sharedNitroInnerMat: THREE.MeshStandardMaterial;
  private readonly sharedRivalNitroOuterMat: THREE.MeshStandardMaterial;
  private readonly sharedNemesisNitroOuterMat: THREE.MeshStandardMaterial;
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

  // Lighting, Road Reflection PointLights & Smooth Gradient SkyDome
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly dirLight: THREE.DirectionalLight;
  private readonly rimDirLight: THREE.DirectionalLight;
  private readonly wetReflectLight: THREE.DirectionalLight;
  private readonly playerTailReflectLight: THREE.PointLight;
  private readonly aheadTailReflectLight: THREE.PointLight;
  private readonly overheadPoolLightA: THREE.PointLight;
  private readonly overheadPoolLightB: THREE.PointLight;
  private readonly fog: THREE.FogExp2;
  private readonly skyGroup: THREE.Group;
  private readonly skyDomeMat: THREE.ShaderMaterial;
  private readonly skyboxFallbackTex: THREE.DataTexture;
  private readonly horizonRingMat: THREE.MeshBasicMaterial;
  private readonly cableStayedBridgeGroup: THREE.Group;
  private readonly bridgeDeckLightsMat: THREE.MeshBasicMaterial;
  private readonly bridgeBeaconMat: THREE.MeshBasicMaterial;
  private readonly playerRimUniforms = {
    uRimColor: { value: new THREE.Color(0x38bdf8) },
    uRimStrength: { value: 0.34 },
    uNitroRimBoost: { value: 0 },
    uNitroRimColor: { value: new THREE.Color(0x38bdf8) },
  };
  private readonly npcRimUniforms = {
    uRimColor: { value: new THREE.Color(0x38bdf8) },
    uRimStrength: { value: 0.28 },
    uNitroRimBoost: { value: 0 },
    uNitroRimColor: { value: new THREE.Color(0x38bdf8) },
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
  private readonly concreteWallMat: THREE.MeshToonMaterial;
  private readonly wallCapMat: THREE.MeshToonMaterial;
  private readonly railMat: THREE.MeshToonMaterial;
  private readonly railOutlineMat: THREE.MeshBasicMaterial;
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
  private readonly leftWallOutlineRibbon: RibbonMeshBundle;
  private readonly rightWallOutlineRibbon: RibbonMeshBundle;
  private readonly leftRailRibbon: RibbonMeshBundle;
  private readonly rightRailRibbon: RibbonMeshBundle;
  private readonly leftRailUpperRibbon: RibbonMeshBundle;
  private readonly rightRailUpperRibbon: RibbonMeshBundle;
  private readonly leftRailOutlineRibbon: RibbonMeshBundle;
  private readonly rightRailOutlineRibbon: RibbonMeshBundle;
  private readonly leftTerrainRibbon: RibbonMeshBundle;
  private readonly rightTerrainRibbon: RibbonMeshBundle;
  private readonly oceanMat: THREE.MeshToonMaterial;
  private readonly oceanRibbon: RibbonMeshBundle;
  private readonly guardrailPosts: THREE.InstancedMesh;
  private readonly guardrailPostOutlines: THREE.InstancedMesh;
  private readonly curveReflectors: THREE.InstancedMesh;
  private readonly curveReflectorOutlines: THREE.InstancedMesh;
  private readonly catsEyes: THREE.InstancedMesh;
  private readonly laneDashMesh: THREE.InstancedMesh;
  private readonly roadArrowMesh: THREE.InstancedMesh;
  private readonly wetReflectionStrips: THREE.InstancedMesh;
  private wetReflectCount = 0;

  // Deep lower city avenue floor (y = -22), moving city traffic lights, staggered skyline & crossing multi-level viaducts
  private readonly lowerCityPlane: THREE.Mesh;
  private readonly lowerCityMat: THREE.MeshBasicMaterial;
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
  private readonly mountainCliffPool: THREE.Group[] = [];
  private readonly urbanGantryPool: THREE.Group[] = [];
  private readonly urbanLampPool: THREE.Group[] = [];
  private readonly viaductPillarPool: THREE.Group[] = [];
  private readonly urbanExitPool: THREE.Group[] = [];
  private readonly repairBaysGroup: THREE.Group;
  private readonly repairBayPool: RepairBayRig[] = [];

  // Reusable themeable urban scenery materials (mutated only on theme switch, zero per-frame allocs)
  private readonly towerBodyMats: THREE.MeshToonMaterial[];
  private readonly verticalNeonSignMats: THREE.MeshStandardMaterial[];
  private readonly windowPrimaryMat: THREE.MeshBasicMaterial;
  private readonly windowSecondaryMat: THREE.MeshBasicMaterial;
  private readonly windowAccentMat: THREE.MeshBasicMaterial;
  private readonly rooftopBeaconMat: THREE.MeshStandardMaterial;
  private readonly gantrySignMatA: THREE.MeshStandardMaterial;
  private readonly gantrySignMatB: THREE.MeshStandardMaterial;
  private readonly gantrySignMatC: THREE.MeshStandardMaterial;
  private readonly lampPoleMat: THREE.MeshToonMaterial;
  private readonly lampGlowMat: THREE.MeshStandardMaterial;
  private readonly lampGlowAmberMat: THREE.MeshStandardMaterial;
  private readonly lampHaloMat: THREE.MeshBasicMaterial;
  private readonly lampHaloAmberMat: THREE.MeshBasicMaterial;
  private activeUrbanTheme: UrbanExpresswayTheme | null = null;
  private activeClimate: ActiveClimate | null = null;
  private lastTunnelFogMode = -1;
  private lastFogTrackId: AnyTrackId | null = null;
  private lastFogBiome: Biome3DKind | null = null;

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

  // Player 3D car composite rig (supports automatic GLB swap with procedural fallback)
  private readonly playerRoot: THREE.Group;
  private readonly chassisGroup: THREE.Group;
  private readonly playerProceduralGroup: THREE.Group;
  private readonly playerGlbGroup: THREE.Group;
  private readonly playerGlbWheelsGroup: THREE.Group;
  private readonly playerGlbWheelSlots: {
    fl: THREE.Group | null;
    fr: THREE.Group | null;
    rl: THREE.Group | null;
    rr: THREE.Group | null;
  } = { fl: null, fr: null, rl: null, rr: null };
  private readonly playerGlbFrontSteerPivots: THREE.Group[] = [];
  private readonly playerGlbWheelSpinPivots: THREE.Group[] = [];
  private playerGlbWheelRadius = 0.37;
  private playerGlbRearHalfTrack = 0.92;
  private playerGlbRearAxleZ = 1.28;
  private readonly playerGlbBrakeMats: Array<{
    mat: THREE.MeshToonMaterial | THREE.MeshStandardMaterial;
    baseEmissiveHex: number;
    baseIntensity: number;
  }> = [];
  private hasPlayerGlb = false;
  private readonly playerWheelSteerRoots: THREE.Group[] = [];
  private readonly playerPaintMat: THREE.MeshStandardMaterial;
  private readonly playerTaillightMat: THREE.MeshStandardMaterial;
  private readonly playerBrakeHaloMat: THREE.MeshBasicMaterial;
  private readonly playerBrakeHaloMesh: THREE.Mesh;
  private readonly playerNitroGroup: THREE.Group;
  private readonly playerNitroOuterMeshes: THREE.Mesh[] = [];
  private readonly playerNitroMidMeshes: THREE.Mesh[] = [];
  private readonly playerNitroInnerMeshes: THREE.Mesh[] = [];
  private readonly playerNitroOuterMat: THREE.MeshBasicMaterial;
  private readonly playerNitroMidMat: THREE.MeshBasicMaterial;
  private readonly playerWheels: THREE.Group[] = [];
  private readonly playerFrontSteerPivots: THREE.Group[] = [];
  private readonly playerShadowMesh: THREE.Mesh;
  private readonly playerShadowMat: THREE.MeshBasicMaterial;
  private readonly playerHeadlightGroup: THREE.Group;
  private readonly playerHeadlightMat: THREE.MeshBasicMaterial;
  private lastPlayerPaintHex = '';
  private lastPlayerNeonHex = '';

  // Smoothed player kinematics & centered 9:16 chase camera state
  private smoothBodyRoll = 0;
  private smoothBodyPitch = 0;
  private smoothBodyYaw = 0;
  private smoothChassisVibY = 0;
  private smoothWheelSteerRad = 0;
  private wheelSpinRad = 0;
  private camSmoothedX = 0;
  private camLateralLag = 0;
  private camSmoothedY = 3.65;
  private camSmoothedZ = 11.2;
  private camSmoothedFov = 62;
  private camLookY = -4.2;
  private garageOrbitAngle = 0.45;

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

  constructor(hostCanvas: HTMLCanvasElement) {
    this.hostCanvas = hostCanvas;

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
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = false;

    if (hostCanvas.parentElement) {
      hostCanvas.parentElement.insertBefore(this.canvas, hostCanvas);
      hostCanvas.style.zIndex = '1';
      if (getComputedStyle(hostCanvas).position === 'static') {
        hostCanvas.style.position = 'relative';
      }
    }

    const maxAniso = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    const roadAniso = Math.min(2, Math.max(1, this.renderer.capabilities.getMaxAnisotropy()));

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(NIGHT_FOG_HEX, FOG_EXP2_DENSITY_NIGHT);
    this.scene.fog = this.fog;
    this.scene.background = new THREE.Color(NIGHT_BG_HEX);
    this.envMapTarget = createProceduralEnvironmentMap(this.renderer);
    this.scene.environment = this.envMapTarget.texture;

    const initW = Math.max(1, hostCanvas.clientWidth || 360);
    const initH = Math.max(1, hostCanvas.clientHeight || 640);
    this.cssWidth = initW;
    this.cssHeight = initH;
    this.dynamicPixelRatio = this.getMaxPixelRatio();
    this.updateQualityTier();
    this.camera = new THREE.PerspectiveCamera(62, initW / initH, 0.35, 340);
    this.camera.position.set(0, 3.65, 11.2);
    this.camera.lookAt(0, -4.2, -34);

    // Mobile-optimized half-resolution EffectComposer + UnrealBloomPass + OutputPass
    const initBloomW = Math.max(1, Math.floor(initW * 0.5));
    const initBloomH = Math.max(1, Math.floor(initH * 0.5));
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(initBloomW, initBloomH),
      0.35, // strength
      0.4,  // radius
      0.92  // threshold
    );
    this.speedPostPass = new ShaderPass(SPEED_NITRO_POST_SHADER);
    this.speedPostPass.enabled = false;
    this.outputPass = new OutputPass();
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.speedPostPass);
    this.composer.addPass(this.outputPass);

    // Shared cel-shading textures & base materials (polygonOffset prevents outline z-fighting)
    this.toonGradient = createToonGradientTexture();
    this.outlineMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x090b10,
        side: THREE.BackSide,
        fog: true,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      })
    );
    this.playerOutlineMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x090b10,
        side: THREE.BackSide,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      })
    );
    this.roadTex = createRoadAsphaltTexture(roadAniso);
    this.roadArrowTex = createRoadArrowDecalTexture(roadAniso);
    this.roadRoughnessTex = createRoadRoughnessTexture(roadAniso);
    this.curbTex = createCurbZebraTexture(roadAniso);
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
    this.buildingFacadeTex = createBuildingFacadeAtlasTexture(maxAniso);
    this.buildingFacadeTex.repeat.set(1, 3);
    this.headlightBeamTex = createHeadlightBeamTexture();
    this.lampHaloTex = createLampHaloTexture();
    this.wetReflectionTex = createWetReflectionStreakTexture();
    this.verticalNeonSignTexs = [
      createVerticalNeonSignTexture('首都高', '#22d3ee', maxAniso),
      createVerticalNeonSignTexture('C1', '#e879f9', maxAniso),
      createVerticalNeonSignTexture('銀座', '#f8fafc', maxAniso),
      createVerticalNeonSignTexture('SHIBA', '#38bdf8', maxAniso),
      createVerticalNeonSignTexture('TURBO', '#e879f9', maxAniso),
    ];

    this.towerBodyMats = [
      this.trackMat(
        new THREE.MeshToonMaterial({
          color: 0x94a3b8,
          map: this.buildingFacadeTex,
          gradientMap: this.toonGradient,
        })
      ),
      this.trackMat(
        new THREE.MeshToonMaterial({
          color: 0x7c8ea8,
          map: this.buildingFacadeTex,
          gradientMap: this.toonGradient,
        })
      ),
      this.trackMat(
        new THREE.MeshToonMaterial({
          color: 0x6b7f9c,
          map: this.buildingFacadeTex,
          gradientMap: this.toonGradient,
        })
      ),
      this.trackMat(
        new THREE.MeshToonMaterial({
          color: 0x8799b4,
          map: this.buildingFacadeTex,
          gradientMap: this.toonGradient,
        })
      ),
    ];
    this.verticalNeonSignMats = this.verticalNeonSignTexs.map((tex) =>
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x090b12,
          map: tex,
          emissive: 0xffffff,
          emissiveMap: tex,
          emissiveIntensity: 1.75,
          roughness: 0.42,
          metalness: 0.0,
          side: THREE.DoubleSide,
        })
      )
    );
    this.windowPrimaryMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    this.windowSecondaryMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
    this.windowAccentMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xbae6fd }));
    this.rooftopBeaconMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1a0408,
        emissive: 0xff1e3c,
        emissiveIntensity: 2.35,
        roughness: 0.35,
        metalness: 0.0,
      })
    );
    this.gantrySignMatA = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0b1220,
        map: this.gantryTexC1,
        emissive: 0xffffff,
        emissiveMap: this.gantryTexC1,
        emissiveIntensity: 0.78,
        roughness: 0.55,
        metalness: 0.0,
      })
    );
    this.gantrySignMatB = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0b1220,
        map: this.gantryTexShibaura,
        emissive: 0xffffff,
        emissiveMap: this.gantryTexShibaura,
        emissiveIntensity: 0.78,
        roughness: 0.55,
        metalness: 0.0,
      })
    );
    this.gantrySignMatC = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0b1220,
        map: this.gantryTexGinza,
        emissive: 0xffffff,
        emissiveMap: this.gantryTexGinza,
        emissiveIntensity: 0.78,
        roughness: 0.55,
        metalness: 0.0,
      })
    );
    this.lampPoleMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x263244, gradientMap: this.toonGradient })
    );
    this.lampGlowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0c1424,
        emissive: 0xe0f2fe,
        emissiveIntensity: 1.95,
        roughness: 0.25,
        metalness: 0.0,
      })
    );
    this.lampGlowAmberMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1a1004,
        emissive: 0xfbbf24,
        emissiveIntensity: 1.85,
        roughness: 0.25,
        metalness: 0.0,
      })
    );
    this.lampHaloMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.lampHaloTex,
        color: 0xbae6fd,
        transparent: true,
        opacity: 0.44,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.lampHaloAmberMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.lampHaloTex,
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.4,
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
      new THREE.MeshStandardMaterial({
        color: 0x000000,
        emissive: 0xfdba74,
        emissiveIntensity: 0.85,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        roughness: 1.0,
        metalness: 0.0,
      })
    );
    this.sharedRivalNitroOuterMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x000000,
        emissive: 0xf97316,
        emissiveIntensity: 0.88,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        roughness: 1.0,
        metalness: 0.0,
      })
    );
    this.sharedNemesisNitroOuterMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x000000,
        emissive: 0xe11d48,
        emissiveIntensity: 0.92,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        roughness: 1.0,
        metalness: 0.0,
      })
    );
    this.sharedContactShadowMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.shadowTex,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    this.sharedSignalHaloMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.78,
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

    // High-contrast rainy midnight Shuto Expressway C1 lighting rig
    this.hemiLight = new THREE.HemisphereLight(0x38bdf8, 0x0f172a, 0.65);
    this.scene.add(this.hemiLight);

    // Slightly warm key directional light behind/above to sculpt the car silhouette
    this.dirLight = new THREE.DirectionalLight(0xffe4b5, 1.4);
    this.dirLight.position.set(-9, 22, 18);
    this.scene.add(this.dirLight);

    // Soft cool-white directional rim light separating edges against deep midnight sky
    this.rimDirLight = new THREE.DirectionalLight(0xcbd5e1, 0.65);
    this.rimDirLight.position.set(12, 9, -22);
    this.scene.add(this.rimDirLight);

    this.wetReflectLight = new THREE.DirectionalLight(0x64748b, 0.1);
    this.wetReflectLight.position.set(6, 5, -38);
    this.scene.add(this.wetReflectLight);

    this.playerTailReflectLight = new THREE.PointLight(0xff2442, 0, 14, 2);
    this.playerTailReflectLight.position.set(0, 0.75, 2.6);
    this.scene.add(this.playerTailReflectLight);

    this.aheadTailReflectLight = new THREE.PointLight(0xff2442, 0, 18, 2);
    this.aheadTailReflectLight.position.set(0, 0.75, -18);
    this.scene.add(this.aheadTailReflectLight);

    this.overheadPoolLightA = new THREE.PointLight(0xbae6fd, 0, 32, 2);
    this.overheadPoolLightA.position.set(0, 6.2, -16);
    this.scene.add(this.overheadPoolLightA);

    this.overheadPoolLightB = new THREE.PointLight(0xfbbf24, 0, 32, 2);
    this.overheadPoolLightB.position.set(0, 6.2, -44);
    this.scene.add(this.overheadPoolLightB);

    this.initSpineZProfile();

    // Midnight Shuto Expressway SkyDome: bluish-black zenith -> deep indigo -> #060a14 horizon with cyan/magenta distant glow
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
          uMidColor: { value: new THREE.Color(0x0c1636) },
          uZenithColor: { value: new THREE.Color(0x03050d) },
          uGlowColor: { value: new THREE.Color(0x22d3ee) },
          uSecondaryGlowColor: { value: new THREE.Color(0xd946ef) },
          uGlowDir: { value: new THREE.Vector3(0.12, 0.08, -0.99).normalize() },
          uGlowStrength: { value: 0.38 },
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
          uniform sampler2D uSkyboxTex;
          uniform float uUseSkyboxTex;
          varying vec3 vLocalDir;
          void main() {
            vec3 dir = normalize(vLocalDir);
            float h = clamp(dir.y, -0.18, 1.0);
            vec3 col;
            if (uUseSkyboxTex > 0.5) {
              vec2 skyUv = vec2(
                atan(dir.x, -dir.z) * 0.15915494 + 0.5,
                asin(clamp(dir.y, -1.0, 1.0)) * 0.318309886 + 0.5
              );
              vec3 texCol = texture2D(uSkyboxTex, skyUv).rgb;
              col = mix(texCol, uHorizonColor, smoothstep(0.08, -0.06, h) * 0.72);
            } else {
              float tLow = smoothstep(-0.02, 0.24, h);
              float tHigh = smoothstep(0.20, 0.78, h);
              col = mix(uHorizonColor, uMidColor, tLow);
              col = mix(col, uZenithColor, tHigh);
              float horizonBand = pow(1.0 - clamp(abs(h - 0.02) * 4.2, 0.0, 1.0), 2.4);
              float citySide = 0.5 + 0.5 * sin(atan(dir.x, -dir.z) * 2.0 + 0.4);
              float forwardDot = max(dot(dir, normalize(uGlowDir)), 0.0);
              float cyanLobe = pow(forwardDot, 5.0) * 0.52;
              vec3 horizGlow = mix(uGlowColor, uSecondaryGlowColor, citySide * 0.58);
              col += horizGlow * (horizonBand * 0.22 * uGlowStrength);
              col += uGlowColor * (cyanLobe * 0.24 * uGlowStrength);
              col = min(col, vec3(0.55));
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
        opacity: 0.88,
      })
    );
    const horizonRing = new THREE.Mesh(horizonGeo, this.horizonRingMat);
    horizonRing.position.y = -11;
    horizonRing.renderOrder = -8;
    horizonRing.frustumCulled = false;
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

    // Wet Reflective Night Asphalt MeshStandardMaterials (color: 0x111827, roughness: 0.34, metalness: 0.28, envMapIntensity: 0.60)
    const applyWetRoadTrackShader = (mat: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial => {
      mat.customProgramCacheKey = () => 'shuto-c1-wet-asphalt-v3';
      mat.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
varying vec2 vRoadTrackUv;`
          )
          .replace(
            '#include <uv_vertex>',
            `#include <uv_vertex>
vRoadTrackUv = uv;`
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            'uniform float opacity;',
            `uniform float opacity;
varying vec2 vRoadTrackUv;`
          )
          .replace(
            '#include <map_fragment>',
            `#include <map_fragment>
#ifdef USE_MAP
float roadMarkLuma = dot(sampledDiffuseColor.rgb, vec3(0.299, 0.587, 0.114));
float roadMarkMask = smoothstep(0.74, 0.88, roadMarkLuma);
diffuseColor.rgb = mix(diffuseColor.rgb, sampledDiffuseColor.rgb * 0.56, roadMarkMask);
#endif`
          )
          .replace(
            'vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;',
            `vec3 wetViewDir = normalize(vViewPosition);
float wetNdotV = clamp(dot(normalize(normal), wetViewDir), 0.0, 1.0);
float wetFresnel = pow(1.0 - wetNdotV, 3.2);
float wetGloss = clamp(1.0 - roughnessFactor, 0.12, 0.85);
float laneRipple = 0.55 + 0.45 * sin(vRoadTrackUv.x * 18.84955 + sin(vRoadTrackUv.y * 24.0) * 0.65);
float longStreak = 0.5 + 0.5 * sin(vRoadTrackUv.y * 12.56637 + vRoadTrackUv.x * 6.28318);
vec3 wetCityBounce = mix(vec3(0.015, 0.055, 0.11), vec3(0.075, 0.025, 0.105), longStreak * 0.48);
vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance + wetCityBounce * (wetFresnel * wetGloss * laneRipple * 0.15);
outgoingLight = min(outgoingLight, vec3(0.76));`
          );
      };
      return mat;
    };

    this.roadMat = applyWetRoadTrackShader(
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x111827,
          map: this.roadTex,
          roughnessMap: this.roadRoughnessTex,
          roughness: 0.34,
          metalness: 0.28,
          envMapIntensity: 0.6,
          fog: true,
        })
      )
    );
    this.wetRoadMat = applyWetRoadTrackShader(
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x111827,
          map: this.roadTex,
          roughnessMap: this.roadRoughnessTex,
          roughness: 0.34,
          metalness: 0.28,
          envMapIntensity: 0.6,
          fog: true,
        })
      )
    );
    this.shoulderMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0c111b,
        roughness: 0.55,
        metalness: 0.15,
        fog: true,
      })
    );
    this.curbMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        map: this.curbTex,
        roughness: 0.85,
        metalness: 0.0,
        emissive: 0x000000,
        emissiveIntensity: 0,
        envMapIntensity: 0.2,
        fog: true,
      })
    );
    this.concreteWallMat = this.trackMat(
      new THREE.MeshToonMaterial({
        color: 0x222c3c,
        gradientMap: this.toonGradient,
        side: THREE.DoubleSide,
        fog: true,
      })
    );
    this.wallCapMat = this.trackMat(
      new THREE.MeshToonMaterial({
        color: 0x334155,
        gradientMap: this.toonGradient,
        side: THREE.DoubleSide,
        fog: true,
      })
    );
    this.railMat = this.trackMat(
      new THREE.MeshToonMaterial({
        color: 0x526076,
        gradientMap: this.toonGradient,
        side: THREE.DoubleSide,
        fog: true,
      })
    );
    this.railOutlineMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0x070a11, side: THREE.DoubleSide, fog: true })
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
    this.leftWallOutlineRibbon = createRibbonBundle(SPINE_COUNT, 2, this.railOutlineMat, 0);
    this.rightWallOutlineRibbon = createRibbonBundle(SPINE_COUNT, 2, this.railOutlineMat, 0);
    this.leftRailRibbon = createRibbonBundle(SPINE_COUNT, 2, this.railMat, 4);
    this.rightRailRibbon = createRibbonBundle(SPINE_COUNT, 2, this.railMat, 4);
    this.leftRailUpperRibbon = createRibbonBundle(SPINE_COUNT, 2, this.railMat, 4);
    this.rightRailUpperRibbon = createRibbonBundle(SPINE_COUNT, 2, this.railMat, 4);
    this.leftRailOutlineRibbon = createRibbonBundle(SPINE_COUNT, 2, this.railOutlineMat, 3);
    this.rightRailOutlineRibbon = createRibbonBundle(SPINE_COUNT, 2, this.railOutlineMat, 3);
    this.leftTerrainRibbon = createRibbonBundle(SPINE_COUNT, 2, this.terrainMat, -2);
    this.rightTerrainRibbon = createRibbonBundle(SPINE_COUNT, 2, this.terrainMat, -2);

    this.oceanMat = this.trackMat(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        map: this.oceanTex,
        gradientMap: this.toonGradient,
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
      this.leftWallOutlineRibbon.geometry,
      this.rightWallOutlineRibbon.geometry,
      this.leftRailRibbon.geometry,
      this.rightRailRibbon.geometry,
      this.leftRailUpperRibbon.geometry,
      this.rightRailUpperRibbon.geometry,
      this.leftRailOutlineRibbon.geometry,
      this.rightRailOutlineRibbon.geometry,
      this.leftTerrainRibbon.geometry,
      this.rightTerrainRibbon.geometry,
      this.oceanRibbon.geometry
    );

    this.leftTerrainRibbon.mesh.visible = false;
    this.rightTerrainRibbon.mesh.visible = false;

    // Deep lower city avenue floor (y = -22), far skyline towers & instanced moving city traffic lights below the viaduct
    const lowerCityGeo = this.trackGeo(new THREE.PlaneGeometry(480, 480));
    lowerCityGeo.rotateX(-Math.PI / 2);
    this.lowerCityMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.lowerCityGridTex,
        color: 0xdbeafe,
      })
    );
    this.lowerCityPlane = new THREE.Mesh(lowerCityGeo, this.lowerCityMat);
    this.lowerCityPlane.position.set(0, LOWER_CITY_Y, -90);
    this.lowerCityPlane.frustumCulled = false;
    this.lowerCityPlane.renderOrder = -5;

    const skylineGeo = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const skylineMat = this.trackMat(
      new THREE.MeshToonMaterial({
        color: 0x0c1322,
        map: this.buildingFacadeTex,
        gradientMap: this.toonGradient,
        fog: true,
      })
    );
    this.distantSkylineMesh = new THREE.InstancedMesh(
      skylineGeo,
      skylineMat,
      DISTANT_SKYLINE_COUNT
    );
    this.distantSkylineMesh.frustumCulled = false;
    this.distantSkylineMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < DISTANT_SKYLINE_COUNT; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const tier = i % 3;
      this.distantSkylineLat[i] = side * (46 + tier * 14 + ((i * 7) % 9));
      this.distantSkylineScaleX[i] = 9 + (i % 4) * 2.8;
      this.distantSkylineScaleY[i] = 52 + ((i * 11) % 42);
      this.distantSkylineScaleZ[i] = 10 + ((i * 3) % 5) * 2.4;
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
      const sideSign = i % 2 === 0 ? -1 : 1;
      const laneBand = 12 + (i % 7) * 14.5 + ((i * 13) % 5) * 1.8;
      this.lowerTrafficX[i] = sideSign * laneBand;
      this.lowerTrafficZ[i] = -230 + ((i * 37) % 250);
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
      this.leftWallOutlineRibbon.mesh,
      this.rightWallOutlineRibbon.mesh,
      this.leftWallRibbon.mesh,
      this.rightWallRibbon.mesh,
      this.leftWallCapRibbon.mesh,
      this.rightWallCapRibbon.mesh,
      this.leftRailOutlineRibbon.mesh,
      this.rightRailOutlineRibbon.mesh,
      this.leftRailRibbon.mesh,
      this.rightRailRibbon.mesh,
      this.leftRailUpperRibbon.mesh,
      this.rightRailUpperRibbon.mesh
    );

    // Instanced Guardrail Support Brackets + Outlines (lighter profile)
    const postGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 1.02, 0.18));
    const postMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x475569, gradientMap: this.toonGradient })
    );
    this.guardrailPosts = new THREE.InstancedMesh(postGeo, postMat, GUARDRAIL_POST_POOL);
    this.guardrailPosts.frustumCulled = false;
    this.guardrailPostOutlines = new THREE.InstancedMesh(
      postGeo,
      this.outlineMat,
      GUARDRAIL_POST_POOL
    );
    this.guardrailPostOutlines.frustumCulled = false;
    this.scene.add(this.guardrailPostOutlines, this.guardrailPosts);

    // Instanced Orange Curve Reflectors mounted on concrete retaining walls along curves
    const reflectorGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.28, 0.44));
    const reflectorMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xf97316 }));
    this.curveReflectors = new THREE.InstancedMesh(
      reflectorGeo,
      reflectorMat,
      CURVE_REFLECTOR_POOL
    );
    this.curveReflectors.frustumCulled = false;
    this.curveReflectorOutlines = new THREE.InstancedMesh(
      reflectorGeo,
      this.outlineMat,
      CURVE_REFLECTOR_POOL
    );
    this.curveReflectorOutlines.frustumCulled = false;
    this.scene.add(this.curveReflectorOutlines, this.curveReflectors);

    // Staggered anti-z-fighting road paint overlays: dashed lane dividers (y = +0.017) & directional arrows (y = +0.022)
    const laneDashGeo = this.trackGeo(new THREE.PlaneGeometry(0.15, 3.6));
    laneDashGeo.rotateX(-Math.PI / 2);
    const laneDashMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xcbd5e1,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        fog: true,
      })
    );
    this.laneDashMesh = new THREE.InstancedMesh(laneDashGeo, laneDashMat, LANE_DASH_POOL);
    this.laneDashMesh.frustumCulled = false;
    this.laneDashMesh.renderOrder = 3;
    this.laneDashMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.laneDashMesh);

    const roadArrowGeo = this.trackGeo(new THREE.PlaneGeometry(1.15, 3.4));
    roadArrowGeo.rotateX(-Math.PI / 2);
    const roadArrowMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.roadArrowTex,
        color: 0xd8e0ea,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
        fog: true,
      })
    );
    this.roadArrowMesh = new THREE.InstancedMesh(roadArrowGeo, roadArrowMat, ROAD_ARROW_POOL);
    this.roadArrowMesh.frustumCulled = false;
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
      SCRATCH_COLOR_A.setHex(i % 2 === 0 ? 0xfbbf24 : 0xbae6fd);
      this.catsEyes.setColorAt(i, SCRATCH_COLOR_A);
    }
    if (this.catsEyes.instanceColor) {
      this.catsEyes.instanceColor.needsUpdate = true;
    }
    this.scene.add(this.catsEyes);

    // Pre-allocated Wet Asphalt Luminous Reflection Strips (y = +0.014, zero allocs/frame)
    const wetStreakGeo = this.trackGeo(new THREE.PlaneGeometry(1, 1));
    wetStreakGeo.rotateX(-Math.PI / 2);
    const wetStreakMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.wetReflectionTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.42,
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
    SCRATCH_COLOR_A.setHex(0xbae6fd);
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

    // Camera-anchored anime Speed Lines strictly on left & right screen edges
    this.speedLinesGroup = new THREE.Group();
    const speedLineGeo = this.trackGeo(new THREE.BoxGeometry(0.016, 0.016, 2.66));
    this.speedLineMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xdff3ff,
        transparent: true,
        opacity: 0.35,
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

    // Build stylized Auto Modellista 3D Player Car (with async GLB upgrade slot; fog: false)
    this.playerRoot = new THREE.Group();
    this.chassisGroup = new THREE.Group();
    this.playerProceduralGroup = new THREE.Group();
    this.playerGlbGroup = new THREE.Group();
    this.playerGlbGroup.visible = false;
    this.playerGlbWheelsGroup = new THREE.Group();
    this.playerGlbWheelsGroup.visible = false;
    this.chassisGroup.add(this.playerProceduralGroup, this.playerGlbGroup);
    this.playerRoot.add(this.chassisGroup, this.playerGlbWheelsGroup);

    this.playerPaintMat = this.applyVehicleRimShader(
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xe11d2a,
          roughness: 0.22,
          metalness: 0.36,
          envMapIntensity: 1.35,
          fog: false,
        })
      ),
      true
    );
    this.playerTaillightMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1f0508,
        emissive: 0x991b1b,
        emissiveIntensity: 0.65,
        roughness: 0.35,
        metalness: 0.0,
        fog: false,
      })
    );
    this.playerBrakeHaloMat = this.trackMat(
      new THREE.MeshBasicMaterial({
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
        opacity: 0.62,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        fog: false,
      })
    );
    this.playerShadowMesh = new THREE.Mesh(this.sharedShadowGeo, this.playerShadowMat);
    this.playerShadowMesh.scale.set(2.2, 1, 4.5);
    this.playerShadowMesh.position.y = 0.01;
    this.playerShadowMesh.renderOrder = 1;
    this.playerRoot.add(this.playerShadowMesh);

    // Dual crisp LED headlight beams projected onto the wet night asphalt ahead of the player Civic
    this.playerHeadlightGroup = new THREE.Group();
    const headlightConeGeo = this.trackGeo(new THREE.PlaneGeometry(2.85, 18.5));
    headlightConeGeo.rotateX(-Math.PI / 2);
    this.playerHeadlightMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.headlightBeamTex,
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.36,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: true,
      })
    );
    const beamL = new THREE.Mesh(headlightConeGeo, this.playerHeadlightMat);
    beamL.position.set(-0.72, 0.038, -11.2);
    beamL.rotation.y = 0.05;
    beamL.renderOrder = 2;
    const beamR = new THREE.Mesh(headlightConeGeo, this.playerHeadlightMat);
    beamR.position.set(0.72, 0.038, -11.2);
    beamR.rotation.y = -0.05;
    beamR.renderOrder = 2;
    this.playerHeadlightGroup.add(beamL, beamR);
    this.playerRoot.add(this.playerHeadlightGroup);

    this.playerNitroGroup = new THREE.Group();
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

    // Attempt non-blocking preload of real .glb models and optional external AI textures
    this.registerAllOutlineCullGroups();
    this.initFpsDebugBadge();
    this.preloadAiTextures();
    this.preloadExternalGlbModels();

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
          this.skyDomeMat.uniforms.uSkyboxTex.value = tex;
          this.skyDomeMat.uniforms.uUseSkyboxTex.value = 1.0;
        },
        undefined,
        () => {}
      );
    }

    const asphaltUrl = resolveBaseAssetUrl(AI_TEXTURES.asphaltUrl);
    if (asphaltUrl) {
      SHARED_TEXTURE_LOADER.load(
        asphaltUrl,
        (tex) => {
          if (this.disposed || !this.clampLoadedTextureMaxSize(tex, 1024)) {
            tex.dispose();
            return;
          }
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 2;
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          tex.needsUpdate = true;
          this.disposableTextures.push(tex);
          this.roadMat.map = tex;
          this.roadMat.needsUpdate = true;
          this.wetRoadMat.map = tex;
          this.wetRoadMat.needsUpdate = true;
        },
        undefined,
        () => {}
      );
    }

    const buildingUrl = resolveBaseAssetUrl(AI_TEXTURES.buildingAtlasUrl);
    if (buildingUrl) {
      SHARED_TEXTURE_LOADER.load(
        buildingUrl,
        (tex) => {
          if (this.disposed || !this.clampLoadedTextureMaxSize(tex, 1024)) {
            tex.dispose();
            return;
          }
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 2;
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          tex.repeat.set(1, 3);
          tex.needsUpdate = true;
          this.disposableTextures.push(tex);
          for (let i = 0; i < this.towerBodyMats.length; i++) {
            this.towerBodyMats[i].map = tex;
            this.towerBodyMats[i].needsUpdate = true;
          }
        },
        undefined,
        () => {}
      );
    }
  }

  public loadCelShadedModel(
    url: string,
    targetLength: number,
    outlineScale = 1.012,
    yawOffset?: number,
    onToonMaterial?: (mat: THREE.MeshToonMaterial, matName: string, meshName: string) => void,
    onStandardCarMaterial?: (mat: THREE.MeshStandardMaterial, matName: string, meshName: string) => void
  ): Promise<THREE.Group | null> {
    return loadCelShadedModel(
      url,
      targetLength,
      outlineScale,
      this.toonGradient,
      this.outlineMat,
      yawOffset,
      onToonMaterial,
      onStandardCarMaterial
    );
  }

  private trackLoadedModelResources(group: THREE.Group): void {
    const seenGeo = new Set<THREE.BufferGeometry>();
    const seenMat = new Set<THREE.Material>();
    const seenTex = new Set<THREE.Texture>();
    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (mesh.geometry && !seenGeo.has(mesh.geometry)) {
        seenGeo.add(mesh.geometry);
        this.disposableGeometries.push(mesh.geometry);
      }
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (let i = 0; i < mats.length; i++) {
        const mat = mats[i];
        if (!mat || mat === this.outlineMat || seenMat.has(mat)) continue;
        seenMat.add(mat);
        this.disposableMaterials.push(mat);
        const std = mat as THREE.MeshStandardMaterial;
        const maps = [
          std.map,
          std.emissiveMap,
          std.alphaMap,
          std.normalMap,
          std.roughnessMap,
          std.metalnessMap,
        ];
        for (let t = 0; t < maps.length; t++) {
          const tex = maps[t];
          if (tex && !seenTex.has(tex)) {
            seenTex.add(tex);
            this.disposableTextures.push(tex);
          }
        }
      }
    });
  }

  private showPlayerLoadingBadge(): void {
    if (this.disposed || this.playerLoadingBadge || !this.hostCanvas.parentElement) return;
    const badge = document.createElement('div');
    badge.setAttribute('data-testid', 'player-glb-loading');
    badge.textContent = 'CARREGANDO CARRO...';
    badge.style.position = 'absolute';
    badge.style.top = 'max(10px, env(safe-area-inset-top))';
    badge.style.right = '10px';
    badge.style.zIndex = '60';
    badge.style.pointerEvents = 'none';
    badge.style.padding = '5px 9px';
    badge.style.borderRadius = '4px';
    badge.style.background = 'rgba(9, 11, 16, 0.82)';
    badge.style.border = '1px solid rgba(255, 255, 255, 0.2)';
    badge.style.color = '#f8fafc';
    badge.style.fontFamily = 'system-ui, -apple-system, sans-serif';
    badge.style.fontSize = '10px';
    badge.style.fontWeight = '700';
    badge.style.letterSpacing = '0.08em';
    badge.style.lineHeight = '1';
    badge.style.textTransform = 'uppercase';
    badge.style.boxShadow = '0 2px 8px rgba(0, 0, 0, 0.45)';
    this.hostCanvas.parentElement.appendChild(badge);
    this.playerLoadingBadge = badge;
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

  private preloadExternalGlbModels(): void {
    const onPlayerGlbStdMat = (mat: THREE.MeshStandardMaterial, matName: string, meshName: string): void => {
      if (!/tire|pneu|rubber/i.test(`${matName} ${meshName}`)) {
        this.applyVehicleRimShader(mat, true);
      }
    };
    const onNpcGlbStdMat = (mat: THREE.MeshStandardMaterial, matName: string, meshName: string): void => {
      if (!/tire|pneu|rubber/i.test(`${matName} ${meshName}`)) {
        this.applyVehicleRimShader(mat, false);
      }
    };

    // 1. Player hero car GLB model: try local ./models/civic.glb first, then fall back to Catbox URL on 404
    this.showPlayerLoadingBadge();
    void this.loadCelShadedModel(
      PLAYER_MODEL_URL,
      4.2,
      1.012,
      PLAYER_MODEL_YAW_OFFSET,
      undefined,
      onPlayerGlbStdMat
    )
      .then((localModel) => {
        if (localModel || this.disposed) {
          return localModel;
        }
        return this.loadCelShadedModel(
          PLAYER_MODEL_FALLBACK_URL,
          4.2,
          1.012,
          PLAYER_MODEL_YAW_OFFSET,
          undefined,
          onPlayerGlbStdMat
        );
      })
      .then((model) => {
        if (!model || this.disposed) return;
        this.trackLoadedModelResources(model);
        model.updateMatrixWorld(true);

        // Identify GLB rear taillight materials & FL/FR/RL/RR wheel nodes in clean car-local space before mounting (zero per-frame allocs)
        this.playerGlbBrakeMats.length = 0;
        this.playerGlbFrontSteerPivots.length = 0;
        this.playerGlbWheelSpinPivots.length = 0;
        this.playerGlbWheelSlots.fl = null;
        this.playerGlbWheelSlots.fr = null;
        this.playerGlbWheelSlots.rl = null;
        this.playerGlbWheelSlots.rr = null;
        this.playerGlbWheelsGroup.clear();

        const largeBodyMats = new Set<THREE.Material>();
        const candidateTailMeshes: THREE.Mesh[] = [];
        const meshBox = new THREE.Box3();
        const meshSize = new THREE.Vector3();
        const meshCenter = new THREE.Vector3();

        const wheelNodeNameRe = /wheel|tire|rim|fl_|fr_|rl_|rr_|roda|pneu/i;
        const wheelExcludeNameRe = /steer|arch|well|house|fender|caliper|disc|brake|shadow|volante/i;
        const tailNameRe = /tail|brake|rear_?light|stop_?light|lanterna|freio|back_?light|red_?light|lamp_?r/i;
        const headNameRe = /head|front|farol/i;

        interface WheelNodeCandidate {
          node: THREE.Object3D;
          center: THREE.Vector3;
          size: THREE.Vector3;
        }
        const wheelCandidates: WheelNodeCandidate[] = [];

        const collectWheelNodes = (node: THREE.Object3D): void => {
          if (node.userData.isCelOutline) return;
          const name = node.name || '';
          if (name && wheelNodeNameRe.test(name) && !wheelExcludeNameRe.test(name)) {
            meshBox.setFromObject(node);
            if (!meshBox.isEmpty()) {
              meshBox.getSize(meshSize);
              meshBox.getCenter(meshCenter);
              const isIndividualWheel =
                meshSize.x > 0.04 &&
                meshSize.x < 0.78 &&
                meshSize.y > 0.14 &&
                meshSize.y < 1.15 &&
                meshSize.z > 0.14 &&
                meshSize.z < 1.15 &&
                Math.abs(meshCenter.x) > 0.35 &&
                Math.abs(meshCenter.z) > 0.35 &&
                meshCenter.y < 0.78;
              if (isIndividualWheel) {
                wheelCandidates.push({
                  node,
                  center: meshCenter.clone(),
                  size: meshSize.clone(),
                });
                return;
              }
            }
          }
          for (let c = 0; c < node.children.length; c++) {
            collectWheelNodes(node.children[c]);
          }
        };
        collectWheelNodes(model);

        model.traverse((child) => {
          child.frustumCulled = false;
          const mesh = child as THREE.Mesh;
          if (!mesh.isMesh) return;
          if (child.userData.isCelOutline) {
            mesh.material = this.playerOutlineMat;
            return;
          }
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (let m = 0; m < mats.length; m++) {
            const mat = mats[m] as THREE.Material & { fog?: boolean };
            if (mat && mat.fog !== false) {
              mat.fog = false;
              mat.needsUpdate = true;
            }
          }
          if (!mesh.geometry) return;

          meshBox.setFromObject(mesh);
          meshBox.getSize(meshSize);
          meshBox.getCenter(meshCenter);

          if (meshSize.z > 1.4 || meshSize.y > 0.85) {
            for (let i = 0; i < mats.length; i++) {
              if (mats[i]) largeBodyMats.add(mats[i]);
            }
          } else {
            const isRearZone =
              meshCenter.z > 1.0 &&
              meshBox.max.z > 1.35 &&
              meshCenter.y > 0.3 &&
              meshCenter.y < 1.25;
            const nameMatch =
              Boolean(child.name) && tailNameRe.test(child.name) && !headNameRe.test(child.name);
            if (isRearZone || nameMatch) {
              candidateTailMeshes.push(mesh);
            }
          }
        });

        // Cluster separated wheel nodes (e.g. separate tire + rim meshes at same hub) into FL/FR/RL/RR pivots
        interface WheelCluster {
          nodes: THREE.Object3D[];
          center: THREE.Vector3;
          minZ: number;
          maxZ: number;
          avgHeight: number;
        }
        const wheelClusters: WheelCluster[] = [];
        for (let i = 0; i < wheelCandidates.length; i++) {
          const cand = wheelCandidates[i];
          let matched: WheelCluster | null = null;
          for (let k = 0; k < wheelClusters.length; k++) {
            const cl = wheelClusters[k];
            const dx = cand.center.x - cl.center.x;
            const dz = cand.center.z - cl.center.z;
            if (dx * dx + dz * dz < 0.38 * 0.38) {
              matched = cl;
              break;
            }
          }
          if (matched) {
            matched.nodes.push(cand.node);
            matched.avgHeight = Math.max(matched.avgHeight, cand.size.y);
          } else {
            wheelClusters.push({
              nodes: [cand.node],
              center: cand.center.clone(),
              minZ: cand.center.z,
              maxZ: cand.center.z,
              avgHeight: cand.size.y,
            });
          }
        }

        if (wheelClusters.length >= 2) {
          let minWheelZ = Infinity;
          let maxWheelZ = -Infinity;
          let heightSum = 0;
          let rearTrackSum = 0;
          let rearZSum = 0;
          let rearCount = 0;

          for (let i = 0; i < wheelClusters.length; i++) {
            const cl = wheelClusters[i];
            meshBox.makeEmpty();
            for (let n = 0; n < cl.nodes.length; n++) {
              meshBox.expandByObject(cl.nodes[n]);
            }
            meshBox.getCenter(cl.center);
            meshBox.getSize(meshSize);
            cl.avgHeight = Math.max(cl.avgHeight, meshSize.y);
            heightSum += cl.avgHeight;
            if (cl.center.z < minWheelZ) minWheelZ = cl.center.z;
            if (cl.center.z > maxWheelZ) maxWheelZ = cl.center.z;
          }

          // Only detach wheel pivots when distinct front and rear axles exist; otherwise leave merged wheels intact
          if (maxWheelZ - minWheelZ > 0.6) {
            const splitZ = (minWheelZ + maxWheelZ) * 0.5;
            this.playerGlbWheelRadius = THREE.MathUtils.clamp(
              (heightSum / wheelClusters.length) * 0.5,
              0.24,
              0.55
            );

            const attachedSteerPivots: THREE.Group[] = [];
            for (let i = 0; i < wheelClusters.length; i++) {
              const cl = wheelClusters[i];
              const steerPivot = new THREE.Group();
              steerPivot.position.copy(cl.center);
              steerPivot.frustumCulled = false;

              const spinPivot = new THREE.Group();
              spinPivot.frustumCulled = false;
              steerPivot.add(spinPivot);

              model.add(steerPivot);
              model.updateMatrixWorld(true);
              for (let n = 0; n < cl.nodes.length; n++) {
                spinPivot.attach(cl.nodes[n]);
              }
              attachedSteerPivots.push(steerPivot);

              const isFront = cl.center.z < splitZ;
              const isLeft = cl.center.x < 0;
              this.playerGlbWheelSpinPivots.push(spinPivot);
              if (isFront) {
                this.playerGlbFrontSteerPivots.push(steerPivot);
                if (isLeft) this.playerGlbWheelSlots.fl = steerPivot;
                else this.playerGlbWheelSlots.fr = steerPivot;
              } else {
                if (isLeft) this.playerGlbWheelSlots.rl = steerPivot;
                else this.playerGlbWheelSlots.rr = steerPivot;
                rearTrackSum += Math.abs(cl.center.x);
                rearZSum += cl.center.z;
                rearCount += 1;
              }
            }

            for (let i = 0; i < attachedSteerPivots.length; i++) {
              this.playerGlbWheelsGroup.add(attachedSteerPivots[i]);
            }
            if (rearCount > 0) {
              this.playerGlbRearHalfTrack = THREE.MathUtils.clamp(rearTrackSum / rearCount, 0.72, 1.15);
              this.playerGlbRearAxleZ = THREE.MathUtils.clamp(rearZSum / rearCount, 0.85, 1.65);
            }
          }
        }

        const seenBrakeMats = new Set<THREE.Material>();
        for (let i = 0; i < candidateTailMeshes.length; i++) {
          const mesh = candidateTailMeshes[i];
          const meshName = mesh.name || '';
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (let m = 0; m < mats.length; m++) {
            const mat = mats[m];
            if (!mat || seenBrakeMats.has(mat) || largeBodyMats.has(mat)) continue;
            if (!('emissive' in mat)) continue;
            const emissiveMat = mat as THREE.MeshToonMaterial | THREE.MeshStandardMaterial;
            if (!(emissiveMat.emissive instanceof THREE.Color)) continue;

            const matName = mat.name || '';
            const explicitName =
              (tailNameRe.test(meshName) || tailNameRe.test(matName)) &&
              !headNameRe.test(meshName) &&
              !headNameRe.test(matName);
            const col = emissiveMat.color;
            const isReddishLens =
              col instanceof THREE.Color &&
              col.r > 0.38 &&
              col.r > col.g * 1.65 &&
              col.r > col.b * 1.65;

            if (explicitName || isReddishLens) {
              seenBrakeMats.add(mat);
              this.playerGlbBrakeMats.push({
                mat: emissiveMat,
                baseEmissiveHex: emissiveMat.emissive.getHex(),
                baseIntensity:
                  typeof emissiveMat.emissiveIntensity === 'number'
                    ? emissiveMat.emissiveIntensity
                    : 1,
              });
            }
          }
        }

        // Anchor Nitro exhaust flame flush against the GLB rear bumper/exhaust (zero gap)
        meshBox.setFromObject(model);
        this.playerNitroGroup.position.set(0.5, 0.27, meshBox.max.z - 0.14);
        this.playerNitroGroup.rotation.set(-0.04, 0.06, 0);

        // Swap atomically only after the GLB hierarchy is fully mounted in the scene; permanently hide legacy brake plane
        this.playerGlbGroup.clear();
        this.playerGlbGroup.add(model);
        this.hasPlayerGlb = true;
        this.playerBrakeHaloMesh.visible = false;
        this.playerBrakeHaloMat.opacity = 0;
        this.playerGlbGroup.visible = true;
        this.playerGlbWheelsGroup.visible = this.playerGlbWheelSpinPivots.length > 0;
        this.playerProceduralGroup.visible = false;
        for (let i = 0; i < this.playerWheelSteerRoots.length; i++) {
          this.playerWheelSteerRoots[i].visible = false;
        }
      })
      .finally(() => {
        this.hidePlayerLoadingBadge();
      });

    // 2. Civilian traffic car slot (custom URL or BASE_URL + models/traffic_car.glb)
    const trafficGlbUrl = NPC_CUSTOM_GLB_URLS.traffic
      ? resolveBaseAssetUrl(NPC_CUSTOM_GLB_URLS.traffic)
      : `${APP_BASE_URL}models/traffic_car.glb`;
    void this.loadCelShadedModel(trafficGlbUrl, 4.05, 1.012, undefined, undefined, onNpcGlbStdMat).then((template) => {
      if (!template || this.disposed) return;
      this.trackLoadedModelResources(template);
      for (let i = 0; i < this.civilianPool.length; i++) {
        const rig = this.civilianPool[i];
        const inst = i === 0 ? template : template.clone(true);
        inst.traverse((obj) => {
          obj.frustumCulled = false;
        });
        rig.glbGroup.clear();
        rig.glbGroup.add(inst);
        this.refreshOutlineGroupMeshes(rig.root);
      }
      this.hasTrafficCarGlb = true;
    });

    // 2B. Optional police cruiser custom .glb slot (NPC_CUSTOM_GLB_URLS.police)
    if (NPC_CUSTOM_GLB_URLS.police) {
      const policeGlbUrl = resolveBaseAssetUrl(NPC_CUSTOM_GLB_URLS.police);
      void this.loadCelShadedModel(policeGlbUrl, 4.15, 1.012, undefined, undefined, onNpcGlbStdMat).then((template) => {
        if (!template || this.disposed) return;
        this.trackLoadedModelResources(template);
        for (let i = 0; i < this.civilianPool.length; i++) {
          const rig = this.civilianPool[i];
          const inst = i === 0 ? template : template.clone(true);
          inst.traverse((obj) => {
            obj.frustumCulled = false;
          });
          rig.policeGlbGroup.clear();
          rig.policeGlbGroup.add(inst);
          this.refreshOutlineGroupMeshes(rig.root);
        }
        this.hasPoliceCarGlb = true;
      });
    }

    // 3. Heavy traffic truck slot (custom URL or BASE_URL + models/traffic_truck.glb)
    const truckGlbUrl = NPC_CUSTOM_GLB_URLS.truck
      ? resolveBaseAssetUrl(NPC_CUSTOM_GLB_URLS.truck)
      : `${APP_BASE_URL}models/traffic_truck.glb`;
    void this.loadCelShadedModel(truckGlbUrl, 7.35, 1.012, undefined, undefined, onNpcGlbStdMat).then((template) => {
      if (!template || this.disposed) return;
      this.trackLoadedModelResources(template);
      for (let i = 0; i < this.truckPool.length; i++) {
        const rig = this.truckPool[i];
        const inst = i === 0 ? template : template.clone(true);
        inst.traverse((obj) => {
          obj.frustumCulled = false;
        });
        rig.glbGroup.clear();
        rig.glbGroup.add(inst);
        rig.glbGroup.visible = true;
        rig.proceduralGroup.visible = false;
        this.refreshOutlineGroupMeshes(rig.root);
      }
      this.hasTrafficTruckGlb = true;
    });

    // 4. Rival sport coupe slot (custom URL or BASE_URL + models/rival_car.glb)
    const rivalGlbUrl = NPC_CUSTOM_GLB_URLS.rival
      ? resolveBaseAssetUrl(NPC_CUSTOM_GLB_URLS.rival)
      : `${APP_BASE_URL}models/rival_car.glb`;
    void this.loadCelShadedModel(rivalGlbUrl, 4.45, 1.012, undefined, undefined, onNpcGlbStdMat).then((template) => {
      if (!template || this.disposed) return;
      this.trackLoadedModelResources(template);
      for (let i = 0; i < this.rivalPool.length; i++) {
        const rig = this.rivalPool[i];
        const inst = i === 0 ? template : template.clone(true);
        inst.traverse((obj) => {
          obj.frustumCulled = false;
        });
        rig.glbGroup.clear();
        rig.glbGroup.add(inst);
        rig.glbGroup.visible = true;
        rig.proceduralGroup.visible = false;
        this.refreshOutlineGroupMeshes(rig.root);
      }
      this.hasRivalCarGlb = true;
    });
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
      this.spineZ[i] = stepsBehind * 2.0;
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
    rotX = 0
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
    const outline = new THREE.Mesh(this.sharedUnitBoxGeo, this.outlineMat);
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
    outlineScale = 1.045
  ): void {
    const tire = new THREE.Mesh(this.sharedWheelTireGeo, this.sharedTireMat);
    tire.position.set(x, y, z);
    tire.scale.set(scale, scale, scale);
    parent.add(tire);

    const outline = new THREE.Mesh(this.sharedWheelTireGeo, this.outlineMat);
    outline.position.set(x, y, z);
    outline.scale.set(scale * outlineScale, scale * outlineScale, scale * outlineScale);
    outline.userData.isCelOutline = true;
    parent.add(outline);

    const rim = new THREE.Mesh(this.sharedWheelRimGeo, this.sharedRimMat);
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

  // ==================== PLAYER 3D MODEL (90s JDM HOT HATCH / CIVIC '96) ====================

  private buildPlayerCarModel(): void {
    const bp = this.playerProceduralGroup;

    // Pre-allocated cel-shaded materials specific to the sculpted JDM Hot Hatch (fog: false)
    const hatchGlassMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x1e293b, gradientMap: this.toonGradient, fog: false })
    );
    const hatchReflectMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xd0dae6,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const rubStripMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x111827, gradientMap: this.toonGradient, fog: false })
    );
    const wheelWellMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0x090b10, fog: false })
    );
    const tailCrystalMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xd8e0ea, fog: false })
    );
    const tailAmberMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, fog: false })
    );
    const plateBgMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xd8e0ea, fog: false })
    );
    const plateAccentMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0x15803d, fog: false })
    );
    const alloyRimMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0xd0dae6, gradientMap: this.toonGradient, fog: false })
    );
    const exhaustTipRingMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0xcbd5e1, gradientMap: this.toonGradient, fog: false })
    );
    const playerHeadlightMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xd8d3a8, fog: false })
    );
    const playerExhaustMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x94a3b8, gradientMap: this.toonGradient, fog: false })
    );
    const playerTireMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x111827, gradientMap: this.toonGradient, fog: false })
    );
    const playerNitroInnerMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x000000,
        emissive: 0xfb923c,
        emissiveIntensity: 0.72,
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
        roughness: 1.0,
        metalness: 0.0,
        fog: false,
      })
    );

    // 1. SCULPTED ROUNDED LOWER BODY (ExtrudeGeometry with 3-segment smooth bevels, zero sharp boxy corners)
    // 2D shape coordinates map shapeX -> car Z (-Z front nose, +Z rear hatch) and shapeY -> car Y
    const lowerShape = new THREE.Shape();
    lowerShape.moveTo(-1.86, 0.28);
    lowerShape.lineTo(1.8, 0.28);
    lowerShape.quadraticCurveTo(1.93, 0.36, 1.91, 0.62);
    lowerShape.quadraticCurveTo(1.88, 0.84, 1.66, 0.9);
    lowerShape.bezierCurveTo(0.85, 0.92, -0.15, 0.9, -0.84, 0.86);
    lowerShape.bezierCurveTo(-1.26, 0.82, -1.62, 0.76, -1.84, 0.66);
    lowerShape.quadraticCurveTo(-1.97, 0.54, -1.94, 0.38);
    lowerShape.quadraticCurveTo(-1.92, 0.28, -1.86, 0.28);

    const lowerBodyGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(lowerShape, {
        depth: 1.72,
        bevelEnabled: true,
        bevelThickness: 0.14,
        bevelSize: 0.08,
        bevelSegments: 3,
        curveSegments: 12,
      })
    );
    lowerBodyGeo.translate(0, 0, -0.86);
    lowerBodyGeo.rotateY(-Math.PI / 2);
    this.addCenteredCelGeo(bp, lowerBodyGeo, this.playerPaintMat, 1.03, 1.032, 1.026, 0, 0, 0, 0, 0, 0, this.playerOutlineMat);

    // 2. SCULPTED ROUNDED HATCHBACK GREENHOUSE / CABIN (raked windshield, long hatch roof, fast tailgate drop)
    const cabinShape = new THREE.Shape();
    cabinShape.moveTo(-0.92, 0.8);
    cabinShape.lineTo(1.74, 0.84);
    cabinShape.bezierCurveTo(1.66, 1.08, 1.48, 1.28, 1.24, 1.35);
    cabinShape.bezierCurveTo(0.76, 1.41, 0.2, 1.41, -0.22, 1.35);
    cabinShape.bezierCurveTo(-0.48, 1.28, -0.72, 1.06, -0.92, 0.8);

    const cabinGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(cabinShape, {
        depth: 1.2,
        bevelEnabled: true,
        bevelThickness: 0.17,
        bevelSize: 0.065,
        bevelSegments: 3,
        curveSegments: 12,
      })
    );
    cabinGeo.translate(0, 0, -0.6);
    cabinGeo.rotateY(-Math.PI / 2);
    this.addCenteredCelGeo(bp, cabinGeo, this.playerPaintMat, 1.03, 1.032, 1.028, 0, 0, 0, 0, 0, 0, this.playerOutlineMat);

    // 3. MUSCULAR ROUNDED WHEEL ARCH FLARES & DARK INNER WHEEL WELLS
    const archShape = new THREE.Shape();
    archShape.absarc(0, 0, 0.49, 0.04 * Math.PI, 0.96 * Math.PI, false);
    archShape.absarc(0, 0, 0.37, 0.96 * Math.PI, 0.04 * Math.PI, true);
    archShape.closePath();

    const archGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(archShape, {
        depth: 0.14,
        bevelEnabled: true,
        bevelThickness: 0.045,
        bevelSize: 0.024,
        bevelSegments: 2,
        curveSegments: 12,
      })
    );
    archGeo.translate(0, 0, -0.07);
    archGeo.rotateY(-Math.PI / 2);
    // Center arch geometry once around its bounding centroid for uniform 1.03x ink outlines
    archGeo.computeBoundingBox();
    let archCy = 0;
    if (archGeo.boundingBox) {
      archCy = (archGeo.boundingBox.min.y + archGeo.boundingBox.max.y) * 0.5;
      archGeo.translate(0, -archCy, 0);
    }

    const wheelWellGeo = this.trackGeo(new THREE.CylinderGeometry(0.41, 0.41, 0.34, 14));
    wheelWellGeo.rotateZ(Math.PI / 2);

    const archCoords: Array<[number, number, number]> = [
      [-0.94, 0.37, -1.26],
      [0.94, 0.37, -1.26],
      [-0.95, 0.37, 1.28],
      [0.95, 0.37, 1.28],
    ];
    for (let i = 0; i < archCoords.length; i++) {
      const [ax, ay, az] = archCoords[i];
      this.addCelPart(bp, archGeo, this.playerPaintMat, ax, ay + archCy, az, 1.035, 1.035, 1.03, 0, 0, 0, this.playerOutlineMat);
      const well = new THREE.Mesh(wheelWellGeo, wheelWellMat);
      well.position.set(ax * 0.91, ay, az);
      bp.add(well);
    }

    // 4. THIN BLACK DOOR & BUMPER RUB STRIPS + SPORTY FRONT CHIN LIP & SIDE SKIRTS
    const doorStripGeo = this.trackGeo(new THREE.BoxGeometry(0.045, 0.068, 1.56));
    const doorStripL = new THREE.Mesh(doorStripGeo, rubStripMat);
    doorStripL.position.set(-1.002, 0.56, 0.01);
    const doorStripR = new THREE.Mesh(doorStripGeo, rubStripMat);
    doorStripR.position.set(1.002, 0.56, 0.01);
    bp.add(doorStripL, doorStripR);

    const cornerStripGeo = this.trackGeo(new THREE.BoxGeometry(0.045, 0.068, 0.24));
    const cornerPositions: Array<[number, number]> = [
      [-0.995, -1.82],
      [0.995, -1.82],
      [-0.995, 1.82],
      [0.995, 1.82],
    ];
    for (let i = 0; i < cornerPositions.length; i++) {
      const strip = new THREE.Mesh(cornerStripGeo, rubStripMat);
      strip.position.set(cornerPositions[i][0], 0.56, cornerPositions[i][1]);
      bp.add(strip);
    }

    const frontBumperStripGeo = this.trackGeo(new THREE.BoxGeometry(1.78, 0.064, 0.05));
    const frontBumperStrip = new THREE.Mesh(frontBumperStripGeo, rubStripMat);
    frontBumperStrip.position.set(0, 0.54, -2.01);
    const rearBumperStrip = new THREE.Mesh(frontBumperStripGeo, rubStripMat);
    rearBumperStrip.position.set(0, 0.54, 1.995);
    bp.add(frontBumperStrip, rearBumperStrip);

    // Front EK9 Type-R chin spoiler & slim lower side skirts
    const chinLipGeo = this.trackGeo(new THREE.BoxGeometry(1.94, 0.09, 0.34));
    this.addCelPart(bp, chinLipGeo, rubStripMat, 0, 0.22, -1.94, 1.03, 1.15, 1.06, 0, 0, 0, this.playerOutlineMat);

    const sideSkirtGeo = this.trackGeo(new THREE.BoxGeometry(0.09, 0.1, 1.66));
    const skirtL = new THREE.Mesh(sideSkirtGeo, rubStripMat);
    skirtL.position.set(-0.98, 0.23, 0.01);
    const skirtR = new THREE.Mesh(sideSkirtGeo, rubStripMat);
    skirtR.position.set(0.98, 0.23, 0.01);
    bp.add(skirtL, skirtR);

    // 5. DARK SLATE-BLUE GLASS (#1E293B) + DIAGONAL ANIME WHITE REFLECTION STRIPES
    // Helper shape for rounded trapezoidal front/rear glass panels
    const makeRoundedTrapGlass = (botW: number, topW: number, h: number): THREE.ExtrudeGeometry => {
      const s = new THREE.Shape();
      const hb = botW * 0.5;
      const ht = topW * 0.5;
      const hh = h * 0.5;
      const r = 0.06;
      s.moveTo(-hb + r, -hh);
      s.lineTo(hb - r, -hh);
      s.quadraticCurveTo(hb, -hh, hb - 0.02, -hh + r);
      s.lineTo(ht + 0.02, hh - r);
      s.quadraticCurveTo(ht, hh, ht - r, hh);
      s.lineTo(-ht + r, hh);
      s.quadraticCurveTo(-ht, hh, -ht - 0.02, hh - r);
      s.lineTo(-hb + 0.02, -hh + r);
      s.quadraticCurveTo(-hb, -hh, -hb + r, -hh);
      const g = this.trackGeo(
        new THREE.ExtrudeGeometry(s, {
          depth: 0.024,
          bevelEnabled: true,
          bevelThickness: 0.008,
          bevelSize: 0.012,
          bevelSegments: 2,
          curveSegments: 6,
        })
      );
      g.translate(0, 0, -0.012);
      return g;
    };

    const glassReflWideGeo = this.trackGeo(new THREE.PlaneGeometry(0.16, 0.44));
    const glassReflThinGeo = this.trackGeo(new THREE.PlaneGeometry(0.065, 0.4));

    // Rear hatchback tailgate window (flush with the fast-dropping hatch slope)
    const rearGlassGroup = new THREE.Group();
    rearGlassGroup.position.set(0, 1.15, 1.56);
    rearGlassGroup.rotation.x = -0.72;
    const rearGlassGeo = makeRoundedTrapGlass(1.26, 1.12, 0.52);
    rearGlassGroup.add(new THREE.Mesh(rearGlassGeo, hatchGlassMat));

    const rRefl1 = new THREE.Mesh(glassReflWideGeo, hatchReflectMat);
    rRefl1.position.set(-0.26, 0.0, 0.024);
    rRefl1.rotation.z = -0.45;
    const rRefl2 = new THREE.Mesh(glassReflThinGeo, hatchReflectMat);
    rRefl2.position.set(-0.04, 0.0, 0.024);
    rRefl2.rotation.z = -0.45;
    const rRefl3 = new THREE.Mesh(glassReflThinGeo, hatchReflectMat);
    rRefl3.position.set(0.36, 0.0, 0.024);
    rRefl3.rotation.z = -0.45;
    rearGlassGroup.add(rRefl1, rRefl2, rRefl3);
    bp.add(rearGlassGroup);

    // Front raked windshield
    const frontGlassGroup = new THREE.Group();
    frontGlassGroup.rotation.order = 'YXZ';
    frontGlassGroup.position.set(0, 1.12, -0.58);
    frontGlassGroup.rotation.set(-0.84, Math.PI, 0);
    const frontGlassGeo = makeRoundedTrapGlass(1.26, 1.1, 0.62);
    frontGlassGroup.add(new THREE.Mesh(frontGlassGeo, hatchGlassMat));

    const fRefl1 = new THREE.Mesh(glassReflWideGeo, hatchReflectMat);
    fRefl1.position.set(-0.24, 0.0, 0.024);
    fRefl1.rotation.z = -0.44;
    const fRefl2 = new THREE.Mesh(glassReflThinGeo, hatchReflectMat);
    fRefl2.position.set(0.02, 0.0, 0.024);
    fRefl2.rotation.z = -0.44;
    frontGlassGroup.add(fRefl1, fRefl2);
    bp.add(frontGlassGroup);

    // Sculpted 3-door EG6/EK9 side window silhouette (with upward rear quarter window kick)
    const sideWinShape = new THREE.Shape();
    sideWinShape.moveTo(-0.56, 0.96);
    sideWinShape.lineTo(1.22, 0.99);
    sideWinShape.quadraticCurveTo(1.3, 1.06, 1.16, 1.28);
    sideWinShape.bezierCurveTo(0.74, 1.33, 0.22, 1.33, -0.14, 1.29);
    sideWinShape.quadraticCurveTo(-0.38, 1.16, -0.56, 0.96);

    const sideWinGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(sideWinShape, {
        depth: 1.51,
        bevelEnabled: true,
        bevelThickness: 0.03,
        bevelSize: 0.01,
        bevelSegments: 2,
        curveSegments: 10,
      })
    );
    sideWinGeo.translate(0, 0, -0.755);
    sideWinGeo.rotateY(-Math.PI / 2);
    bp.add(new THREE.Mesh(sideWinGeo, hatchGlassMat));

    // Slim black B-pillar dividers & diagonal white side glass anime reflections
    const bPillarGeo = this.trackGeo(new THREE.BoxGeometry(1.585, 0.34, 0.08));
    const bPillar = new THREE.Mesh(bPillarGeo, rubStripMat);
    bPillar.position.set(0, 1.14, 0.34);
    bp.add(bPillar);

    const sideReflGeo = this.trackGeo(new THREE.PlaneGeometry(0.11, 0.28));
    const sideReflL = new THREE.Mesh(sideReflGeo, hatchReflectMat);
    sideReflL.position.set(-0.79, 1.14, -0.02);
    sideReflL.rotation.set(0, -Math.PI / 2, -0.42);
    const sideReflL2 = new THREE.Mesh(sideReflGeo, hatchReflectMat);
    sideReflL2.position.set(-0.79, 1.14, 0.78);
    sideReflL2.rotation.set(0, -Math.PI / 2, -0.42);
    const sideReflR = new THREE.Mesh(sideReflGeo, hatchReflectMat);
    sideReflR.position.set(0.79, 1.14, -0.02);
    sideReflR.rotation.set(0, Math.PI / 2, 0.42);
    const sideReflR2 = new THREE.Mesh(sideReflGeo, hatchReflectMat);
    sideReflR2.position.set(0.79, 1.14, 0.78);
    sideReflR2.rotation.set(0, Math.PI / 2, 0.42);
    bp.add(sideReflL, sideReflL2, sideReflR, sideReflR2);

    // Compact rounded JDM Spoon-style side mirrors
    const mirrorGeo = this.trackGeo(new THREE.SphereGeometry(0.11, 8, 6));
    mirrorGeo.scale(1.25, 0.78, 1.0);
    this.addCelPart(bp, mirrorGeo, this.playerPaintMat, -0.89, 0.98, -0.52, 1.08, 1.12, 1.1, 0, 0, 0, this.playerOutlineMat);
    this.addCelPart(bp, mirrorGeo, this.playerPaintMat, 0.89, 0.98, -0.52, 1.08, 1.12, 1.1, 0, 0, 0, this.playerOutlineMat);

    // Subtle cel-shaded anime roof & hood white specular highlight bands
    const roofShineGeo = this.trackGeo(new THREE.PlaneGeometry(0.2, 1.24));
    const roofShine = new THREE.Mesh(roofShineGeo, hatchReflectMat);
    roofShine.position.set(-0.34, 1.468, 0.46);
    roofShine.rotation.x = -Math.PI / 2;
    const roofShineThinGeo = this.trackGeo(new THREE.PlaneGeometry(0.065, 1.05));
    const roofShine2 = new THREE.Mesh(roofShineThinGeo, hatchReflectMat);
    roofShine2.position.set(-0.14, 1.468, 0.46);
    roofShine2.rotation.x = -Math.PI / 2;
    const hoodShineGeo = this.trackGeo(new THREE.PlaneGeometry(0.15, 0.78));
    const hoodShine = new THREE.Mesh(hoodShineGeo, hatchReflectMat);
    hoodShine.position.set(-0.48, 0.895, -1.36);
    hoodShine.rotation.set(-Math.PI / 2 + 0.14, 0, 0);
    bp.add(roofShine, roofShine2, hoodShine);

    // 6. EK9/EG6 ROOF-MOUNTED REAR SPOILER (slightly tilted upward at trailing edge + subtle ink outline)
    const roofWingShape = new THREE.Shape();
    roofWingShape.moveTo(-0.18, 0.0);
    roofWingShape.lineTo(0.24, 0.015);
    roofWingShape.quadraticCurveTo(0.29, 0.055, 0.25, 0.095);
    roofWingShape.quadraticCurveTo(0.04, 0.088, -0.18, 0.05);
    roofWingShape.quadraticCurveTo(-0.22, 0.025, -0.18, 0.0);

    const roofWingGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(roofWingShape, {
        depth: 1.38,
        bevelEnabled: true,
        bevelThickness: 0.055,
        bevelSize: 0.02,
        bevelSegments: 2,
        curveSegments: 8,
      })
    );
    roofWingGeo.translate(0, 0, -0.69);
    roofWingGeo.rotateY(-Math.PI / 2);
    // Negative X rotation lifts the +Z trailing lip upward in true EK9 Type-R / Spoon duckbill fashion
    this.addCenteredCelGeo(bp, roofWingGeo, this.playerPaintMat, 1.032, 1.09, 1.045, 0, 1.44, 1.34, -0.24, 0, 0, this.playerOutlineMat);

    const wingBaseGeo = this.trackGeo(new THREE.BoxGeometry(1.26, 0.065, 0.22));
    const wingBase = new THREE.Mesh(wingBaseGeo, rubStripMat);
    wingBase.position.set(0, 1.425, 1.24);
    bp.add(wingBase);

    // 7. SIGNATURE 90s CIVIC REAR: SPLIT HORIZONTAL TAILLIGHTS + DIFFUSER + ANGLED RIGHT-SIDE N1 EXHAUST
    const tailBezelGeo = this.trackGeo(new THREE.BoxGeometry(1.76, 0.23, 0.06));
    const tailBezel = new THREE.Mesh(tailBezelGeo, rubStripMat);
    tailBezel.position.set(0, 0.72, 1.982);
    bp.add(tailBezel);

    // Outer red emissive taillight housings (glow intensely when braking)
    const outerTailGeo = this.trackGeo(new THREE.BoxGeometry(0.46, 0.165, 0.065));
    const tailOuterL = new THREE.Mesh(outerTailGeo, this.playerTaillightMat);
    tailOuterL.position.set(-0.63, 0.72, 2.002);
    const tailOuterR = new THREE.Mesh(outerTailGeo, this.playerTaillightMat);
    tailOuterR.position.set(0.63, 0.72, 2.002);
    bp.add(tailOuterL, tailOuterR);

    // Inner split crystal (upper reverse) + amber (lower turn indicator) lenses
    const innerSplitGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 0.072, 0.062));
    const crystalL = new THREE.Mesh(innerSplitGeo, tailCrystalMat);
    crystalL.position.set(-0.3, 0.758, 2.001);
    const crystalR = new THREE.Mesh(innerSplitGeo, tailCrystalMat);
    crystalR.position.set(0.3, 0.758, 2.001);
    const amberL = new THREE.Mesh(innerSplitGeo, tailAmberMat);
    amberL.position.set(-0.3, 0.68, 2.001);
    const amberR = new THREE.Mesh(innerSplitGeo, tailAmberMat);
    amberR.position.set(0.3, 0.68, 2.001);
    bp.add(crystalL, crystalR, amberL, amberR);

    // Centered JDM rear license plate recess between split taillights
    const plateBgGeo = this.trackGeo(new THREE.BoxGeometry(0.34, 0.18, 0.04));
    const plateBg = new THREE.Mesh(plateBgGeo, plateBgMat);
    plateBg.position.set(0, 0.62, 1.995);
    const plateBarGeo = this.trackGeo(new THREE.BoxGeometry(0.24, 0.032, 0.045));
    const plateBar = new THREE.Mesh(plateBarGeo, plateAccentMat);
    plateBar.position.set(0, 0.665, 1.998);
    const plateNumGeo = this.trackGeo(new THREE.BoxGeometry(0.22, 0.048, 0.045));
    const plateNum = new THREE.Mesh(plateNumGeo, plateAccentMat);
    plateNum.position.set(0, 0.59, 1.998);
    bp.add(plateBg, plateBar, plateNum);

    // Additive brake light halo for procedural fallback only (hidden permanently once GLB is mounted)
    this.playerBrakeHaloMesh.position.set(0, 0.72, 2.1);
    bp.add(this.playerBrakeHaloMesh);

    // Wrap-around 90s Civic headlights, amber corner markers & EK9 front mesh grille (visible in garage/orbit)
    const headLampGeo = this.trackGeo(new THREE.BoxGeometry(0.46, 0.14, 0.08));
    const headL = new THREE.Mesh(headLampGeo, playerHeadlightMat);
    headL.position.set(-0.62, 0.63, -1.995);
    const headR = new THREE.Mesh(headLampGeo, playerHeadlightMat);
    headR.position.set(0.62, 0.63, -1.995);
    const cornerAmberGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.13, 0.1));
    const cornerL = new THREE.Mesh(cornerAmberGeo, tailAmberMat);
    cornerL.position.set(-0.88, 0.63, -1.97);
    const cornerR = new THREE.Mesh(cornerAmberGeo, tailAmberMat);
    cornerR.position.set(0.88, 0.63, -1.97);
    const frontGrilleGeo = this.trackGeo(new THREE.BoxGeometry(0.64, 0.12, 0.06));
    const frontGrille = new THREE.Mesh(frontGrilleGeo, rubStripMat);
    frontGrille.position.set(0, 0.62, -2.01);
    bp.add(headL, headR, cornerL, cornerR, frontGrille);

    // Dark lower rear bumper diffuser with 4 vertical aero fins
    const diffuserGeo = this.trackGeo(new THREE.BoxGeometry(1.72, 0.2, 0.26));
    this.addCelPart(bp, diffuserGeo, rubStripMat, 0, 0.26, 1.9, 1.03, 1.12, 1.08, 0, 0, 0, this.playerOutlineMat);
    const finGeo = this.trackGeo(new THREE.BoxGeometry(0.045, 0.17, 0.22));
    const finXs = [-0.52, -0.18, 0.18, 0.42];
    for (let i = 0; i < finXs.length; i++) {
      const fin = new THREE.Mesh(finGeo, rubStripMat);
      fin.position.set(finXs[i], 0.24, 1.97);
      bp.add(fin);
    }

    // Single diagonal sport N1 exhaust cannon (right side, angled outward & slightly upward)
    const n1Group = new THREE.Group();
    n1Group.rotation.order = 'YXZ';
    n1Group.position.set(0.58, 0.26, 2.02);
    n1Group.rotation.set(-0.14, 0.24, 0);

    const n1PipeGeo = this.trackGeo(new THREE.CylinderGeometry(0.105, 0.125, 0.42, 14));
    n1PipeGeo.rotateX(Math.PI / 2);
    this.addCelPart(n1Group, n1PipeGeo, playerExhaustMat, 0, 0, 0, 1.14, 1.14, 1.05, 0, 0, 0, this.playerOutlineMat);

    const n1RimGeo = this.trackGeo(new THREE.TorusGeometry(0.098, 0.018, 8, 14));
    const n1Rim = new THREE.Mesh(n1RimGeo, exhaustTipRingMat);
    n1Rim.position.set(0, 0, 0.205);
    n1Group.add(n1Rim);

    const n1BoreGeo = this.trackGeo(new THREE.CylinderGeometry(0.082, 0.082, 0.06, 12));
    n1BoreGeo.rotateX(Math.PI / 2);
    const n1Bore = new THREE.Mesh(n1BoreGeo, wheelWellMat);
    n1Bore.position.set(0, 0, 0.185);
    n1Group.add(n1Bore);
    bp.add(n1Group);

    // Translucent orange-to-blue Nitro flame cones anchored tightly into rear exhaust (max 1.2m)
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

    const playerNitroOuterGeo = this.trackGeo(new THREE.ConeGeometry(0.098, 0.72, 10));
    playerNitroOuterGeo.rotateX(Math.PI / 2);
    playerNitroOuterGeo.translate(0, 0, 0.36);
    applyFlameGradient(playerNitroOuterGeo, 0.72, 0.85, 0.42, 0.08, 0.18, 0.56, 0.82);

    const playerNitroMidGeo = this.trackGeo(new THREE.ConeGeometry(0.068, 0.54, 10));
    playerNitroMidGeo.rotateX(Math.PI / 2);
    playerNitroMidGeo.translate(0, 0, 0.27);
    applyFlameGradient(playerNitroMidGeo, 0.54, 0.88, 0.56, 0.14, 0.26, 0.6, 0.84);

    const playerNitroInnerGeo = this.trackGeo(new THREE.ConeGeometry(0.038, 0.34, 8));
    playerNitroInnerGeo.rotateX(Math.PI / 2);
    playerNitroInnerGeo.translate(0, 0, 0.17);

    // Coaxial Nitro flame rig seated inside the N1 exhaust tip (updated to GLB rear when mounted)
    this.playerNitroGroup.rotation.order = 'YXZ';
    this.playerNitroGroup.position.set(0.61, 0.285, 2.14);
    this.playerNitroGroup.rotation.set(-0.08, 0.14, 0);

    const outerFlame = new THREE.Mesh(playerNitroOuterGeo, this.playerNitroOuterMat);
    this.playerNitroGroup.add(outerFlame);
    this.playerNitroOuterMeshes.push(outerFlame);

    const midFlame = new THREE.Mesh(playerNitroMidGeo, this.playerNitroMidMat);
    this.playerNitroGroup.add(midFlame);
    this.playerNitroMidMeshes.push(midFlame);

    const innerFlame = new THREE.Mesh(playerNitroInnerGeo, playerNitroInnerMat);
    this.playerNitroGroup.add(innerFlame);
    this.playerNitroInnerMeshes.push(innerFlame);

    this.playerNitroGroup.visible = false;
    this.chassisGroup.add(this.playerNitroGroup);

    // 8. FOUR SMOOTH 16-SEGMENT 3D WHEELS WITH STYLIZED 5-SPOKE LIGHT ALLOY RIMS
    const playerTireGeo = this.trackGeo(new THREE.CylinderGeometry(0.37, 0.37, 0.32, 16));
    playerTireGeo.rotateZ(Math.PI / 2);

    const playerRimLipGeo = this.trackGeo(new THREE.CylinderGeometry(0.255, 0.255, 0.334, 16));
    playerRimLipGeo.rotateZ(Math.PI / 2);

    const playerInnerBarrelGeo = this.trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.34, 16));
    playerInnerBarrelGeo.rotateZ(Math.PI / 2);

    const playerHubGeo = this.trackGeo(new THREE.CylinderGeometry(0.068, 0.068, 0.362, 10));
    playerHubGeo.rotateZ(Math.PI / 2);

    const playerCenterCapGeo = this.trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.368, 8));
    playerCenterCapGeo.rotateZ(Math.PI / 2);

    const playerSpokeGeo = this.trackGeo(new THREE.BoxGeometry(0.354, 0.21, 0.052));

    const wheelCoords: Array<[number, number, boolean]> = [
      [-0.96, -1.26, true],
      [0.96, -1.26, true],
      [-0.97, 1.28, false],
      [0.97, 1.28, false],
    ];

    for (let i = 0; i < wheelCoords.length; i++) {
      const [wx, wz, isFront] = wheelCoords[i];
      const steerPivot = new THREE.Group();
      steerPivot.position.set(wx, 0.37, wz);

      const spinGroup = new THREE.Group();
      // Matte black smooth 16-segment tire + subtle BackSide ink outline
      this.addCelPart(spinGroup, playerTireGeo, playerTireMat, 0, 0, 0, 1.07, 1.06, 1.06, 0, 0, 0, this.playerOutlineMat);
      // Light alloy rim lip + dark recessed brake backdrop + center hub
      spinGroup.add(new THREE.Mesh(playerRimLipGeo, alloyRimMat));
      spinGroup.add(new THREE.Mesh(playerInnerBarrelGeo, rubStripMat));
      spinGroup.add(new THREE.Mesh(playerHubGeo, alloyRimMat));
      spinGroup.add(new THREE.Mesh(playerCenterCapGeo, this.playerPaintMat));

      // 5 radial spokes spaced every 72 deg around the wheel spin axis
      for (let s = 0; s < 5; s++) {
        const ang = (Math.PI * 2 * s) / 5;
        const spoke = new THREE.Mesh(playerSpokeGeo, alloyRimMat);
        spoke.position.set(0, Math.cos(ang) * 0.125, Math.sin(ang) * 0.125);
        spoke.rotation.x = ang;
        spinGroup.add(spoke);
      }

      steerPivot.add(spinGroup);
      this.playerRoot.add(steerPivot);
      this.playerWheelSteerRoots.push(steerPivot);
      this.playerWheels.push(spinGroup);
      if (isFront) {
        this.playerFrontSteerPivots.push(steerPivot);
      }
    }

    // Strict mobile performance: prevent accidental culling on any part of the player car rig
    this.playerRoot.traverse((obj) => {
      obj.frustumCulled = false;
    });
  }

  // ==================== STAGE 2 CEL-SHADED 3D FLEET POOLS ====================

  private initCivilianPool(): void {
    const windshieldGeo = this.trackGeo(new THREE.PlaneGeometry(1.44, 0.56));
    const rearGlassGeo = this.trackGeo(new THREE.PlaneGeometry(1.42, 0.5));
    const glassReflGeo = this.trackGeo(new THREE.PlaneGeometry(0.14, 0.42));
    const wheelWellGeo = this.trackGeo(new THREE.BoxGeometry(0.32, 0.42, 0.86));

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
      const policeContrastMat = this.trackMat(
        new THREE.MeshToonMaterial({ color: 0x111827, gradientMap: this.toonGradient })
      );
      const taillightMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x1f0508,
          emissive: 0x991b1b,
          emissiveIntensity: 0.65,
          roughness: 0.35,
          metalness: 0.0,
        })
      );
      const brakeHaloMat = this.trackMat(
        new THREE.MeshBasicMaterial({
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
        new THREE.MeshStandardMaterial({
          color: 0x0f080a,
          emissive: 0xff4a5c,
          emissiveIntensity: 3.4,
          roughness: 0.3,
          metalness: 0.0,
        })
      );
      const sirenBlueMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x08101a,
          emissive: 0x4cc9ff,
          emissiveIntensity: 2.6,
          roughness: 0.3,
          metalness: 0.0,
        })
      );

      // Lower sculpted sedan/coupe chassis + sloped hood + clean bumpers
      this.addCelScaledBox(proceduralGroup, bodyMat, 1.94, 0.52, 4.02, 0, 0.52, 0, 0.045);
      this.addCelScaledBox(proceduralGroup, bodyMat, 1.78, 0.16, 1.24, 0, 0.8, -1.24, 0.038, 0.1);
      // Dark recessed front grille + headlights + front/rear bumpers
      this.addCelScaledBox(proceduralGroup, this.sharedDarkTrimMat, 1.98, 0.17, 0.2, 0, 0.33, 1.98, 0.032);
      this.addCelScaledBox(proceduralGroup, this.sharedDarkTrimMat, 1.98, 0.16, 0.2, 0, 0.33, -1.98, 0.032);
      const headL = new THREE.Mesh(this.sharedUnitBoxGeo, this.sharedHeadlightMat);
      headL.scale.set(0.42, 0.12, 0.06);
      headL.position.set(-0.62, 0.56, -2.01);
      const headR = new THREE.Mesh(this.sharedUnitBoxGeo, this.sharedHeadlightMat);
      headR.scale.set(0.42, 0.12, 0.06);
      headR.position.set(0.62, 0.56, -2.01);
      proceduralGroup.add(headL, headR);

      // Dark wheel well recesses so tires tuck inside body cleanly
      const wellCoords: Array<[number, number]> = [
        [-0.84, -1.22],
        [0.84, -1.22],
        [-0.84, 1.24],
        [0.84, 1.24],
      ];
      for (let w = 0; w < wellCoords.length; w++) {
        const well = new THREE.Mesh(wheelWellGeo, this.sharedDarkTrimMat);
        well.position.set(wellCoords[w][0], 0.42, wellCoords[w][1]);
        proceduralGroup.add(well);
      }

      // Optional rear trunk deck (shown on sedans & police, hidden on compacts/hatchbacks)
      const trunkPair = this.addCelScaledBox(proceduralGroup, bodyMat, 1.82, 0.18, 0.86, 0, 0.81, 1.48, 0.038);
      trunkPair.outline.userData.isSedanTrunkOutline = true;

      // Sleek cabin with dark raked front & rear windshields + anime diagonal reflection
      const cabinGroup = new THREE.Group();
      this.addCelScaledBox(cabinGroup, bodyMat, 1.6, 0.48, 1.88, 0, 1.06, 0.12, 0.042);
      const sideGlass = new THREE.Mesh(this.sharedUnitBoxGeo, this.sharedGlassMat);
      sideGlass.scale.set(1.63, 0.32, 1.48);
      sideGlass.position.set(0, 1.06, 0.12);
      cabinGroup.add(sideGlass);

      const frontWindshield = new THREE.Mesh(windshieldGeo, this.sharedGlassMat);
      frontWindshield.position.set(0, 1.04, -0.84);
      frontWindshield.rotation.set(0.32, Math.PI, 0);
      cabinGroup.add(frontWindshield);

      const rearGlass = new THREE.Mesh(rearGlassGeo, this.sharedGlassMat);
      rearGlass.position.set(0, 1.05, 1.08);
      rearGlass.rotation.x = -0.26;
      cabinGroup.add(rearGlass);

      const refl = new THREE.Mesh(glassReflGeo, this.sharedWhiteReflectMat);
      refl.position.set(-0.28, 1.05, 1.1);
      refl.rotation.set(-0.26, 0, -0.4);
      cabinGroup.add(refl);

      const roofShine = new THREE.Mesh(this.sharedUnitBoxGeo, this.sharedWhiteReflectMat);
      roofShine.scale.set(0.2, 0.015, 1.32);
      roofShine.position.set(-0.4, 1.31, 0.12);
      cabinGroup.add(roofShine);
      proceduralGroup.add(cabinGroup);

      // Crisp Black-and-White Police Cruiser Livery overlay (black hood, black trunk & rear flanks; white doors)
      const policeLiveryGroup = new THREE.Group();
      const polHood = new THREE.Mesh(this.sharedUnitBoxGeo, policeContrastMat);
      polHood.scale.set(1.8, 0.17, 1.25);
      polHood.position.set(0, 0.806, -1.24);
      polHood.rotation.x = 0.1;
      const polNose = new THREE.Mesh(this.sharedUnitBoxGeo, policeContrastMat);
      polNose.scale.set(1.96, 0.53, 1.05);
      polNose.position.set(0, 0.525, -1.5);
      const polTrunk = new THREE.Mesh(this.sharedUnitBoxGeo, policeContrastMat);
      polTrunk.scale.set(1.84, 0.19, 0.87);
      polTrunk.position.set(0, 0.816, 1.48);
      const polRear = new THREE.Mesh(this.sharedUnitBoxGeo, policeContrastMat);
      polRear.scale.set(1.96, 0.53, 1.1);
      polRear.position.set(0, 0.525, 1.48);
      const polPushBar = new THREE.Mesh(this.sharedUnitBoxGeo, this.sharedDarkTrimMat);
      polPushBar.scale.set(1.25, 0.28, 0.16);
      polPushBar.position.set(0, 0.44, -2.06);
      policeLiveryGroup.add(polHood, polNose, polTrunk, polRear, polPushBar);
      policeLiveryGroup.visible = false;
      proceduralGroup.add(policeLiveryGroup);

      // Rear taillights (brake) + amber left/right turn signal blinkers
      const tailL = new THREE.Mesh(this.sharedUnitBoxGeo, taillightMat);
      tailL.scale.set(0.52, 0.14, 0.07);
      tailL.position.set(-0.48, 0.62, 2.02);
      proceduralGroup.add(tailL);
      const tailR = new THREE.Mesh(this.sharedUnitBoxGeo, taillightMat);
      tailR.scale.set(0.52, 0.14, 0.07);
      tailR.position.set(0.48, 0.62, 2.02);
      proceduralGroup.add(tailR);

      const brakeHaloMesh = new THREE.Mesh(this.sharedBrakeHaloGeo, brakeHaloMat);
      brakeHaloMesh.scale.set(0.84, 0.78, 1);
      brakeHaloMesh.position.set(0, 0.62, 2.09);
      brakeHaloMesh.visible = false;
      bodyPivot.add(brakeHaloMesh);

      const sigL = new THREE.Mesh(this.sharedUnitBoxGeo, signalLeftMat);
      sigL.scale.set(0.22, 0.14, 0.08);
      sigL.position.set(-0.84, 0.62, 2.02);
      proceduralGroup.add(sigL);
      const sigR = new THREE.Mesh(this.sharedUnitBoxGeo, signalRightMat);
      sigR.scale.set(0.22, 0.14, 0.08);
      sigR.position.set(0.84, 0.62, 2.02);
      proceduralGroup.add(sigR);

      const signalLeftHalo = new THREE.Mesh(this.sharedSignalHaloGeo, this.sharedSignalHaloMat);
      signalLeftHalo.position.set(-0.86, 0.62, 2.1);
      signalLeftHalo.visible = false;
      bodyPivot.add(signalLeftHalo);

      const signalRightHalo = new THREE.Mesh(this.sharedSignalHaloGeo, this.sharedSignalHaloMat);
      signalRightHalo.position.set(0.86, 0.62, 2.1);
      signalRightHalo.visible = false;
      bodyPivot.add(signalRightHalo);

      // Sleek low-profile aerodynamic roof lightbar for police cruisers (no bulky cubes)
      const sirenGroup = new THREE.Group();
      this.addCelScaledBox(sirenGroup, this.sharedDarkTrimMat, 1.14, 0.05, 0.22, 0, 1.29, 0.06, 0.025);
      const sRed = new THREE.Mesh(this.sharedUnitBoxGeo, sirenRedMat);
      sRed.scale.set(0.46, 0.09, 0.19);
      sRed.position.set(-0.29, 1.35, 0.06);
      const sMid = new THREE.Mesh(this.sharedUnitBoxGeo, this.sharedWhiteReflectMat);
      sMid.scale.set(0.12, 0.09, 0.19);
      sMid.position.set(0, 1.35, 0.06);
      const sBlue = new THREE.Mesh(this.sharedUnitBoxGeo, sirenBlueMat);
      sBlue.scale.set(0.46, 0.09, 0.19);
      sBlue.position.set(0.29, 1.35, 0.06);
      sirenGroup.add(sRed, sMid, sBlue);
      sirenGroup.visible = false;
      bodyPivot.add(sirenGroup);

      // 4 grounded wheels touching y = 0 cleanly (radius = 0.38 * 0.95 = 0.361)
      this.addStaticWheel(proceduralGroup, -0.94, 0.361, -1.22, 0.95, 1.045);
      this.addStaticWheel(proceduralGroup, 0.94, 0.361, -1.22, 0.95, 1.045);
      this.addStaticWheel(proceduralGroup, -0.94, 0.361, 1.24, 0.95, 1.045);
      this.addStaticWheel(proceduralGroup, 0.94, 0.361, 1.24, 0.95, 1.045);

      const shadow = new THREE.Mesh(this.sharedShadowGeo, this.sharedContactShadowMat);
      shadow.scale.set(2.17, 1, 4.5);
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
        policeLiveryGroup,
        bodyMat,
        cabinGroup,
        trunkMesh: trunkPair.mesh,
        trunkOutline: trunkPair.outline,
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
        new THREE.MeshStandardMaterial({
          color: 0x1f0508,
          emissive: 0x991b1b,
          emissiveIntensity: 0.65,
          roughness: 0.35,
          metalness: 0.0,
        })
      );
      const brakeHaloMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xff2442,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      const signalLeftMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x451a03 }));
      const signalRightMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x451a03 }));

      // Heavy chassis rail + fuel tanks
      this.addCelScaledBox(proceduralGroup, this.sharedDarkTrimMat, 2.24, 0.34, 7.0, 0, 0.56, 0, 0.045);

      // Detailed front cab + raked windshield + grille + headlights + side mirrors
      this.addCelScaledBox(proceduralGroup, cabMat, 2.26, 1.5, 1.72, 0, 1.44, -2.6, 0.05);
      this.addCelScaledBox(proceduralGroup, cabMat, 2.28, 0.16, 0.42, 0, 2.22, -2.74, 0.035);
      const cabGlass = new THREE.Mesh(this.sharedUnitBoxGeo, this.sharedGlassMat);
      cabGlass.scale.set(2.3, 0.58, 1.32);
      cabGlass.position.set(0, 1.72, -2.7);
      const cabWindshield = new THREE.Mesh(cabWindshieldGeo, this.sharedGlassMat);
      cabWindshield.position.set(0, 1.72, -3.47);
      cabWindshield.rotation.y = Math.PI;
      const cabGrille = new THREE.Mesh(this.sharedUnitBoxGeo, this.sharedDarkTrimMat);
      cabGrille.scale.set(1.52, 0.5, 0.06);
      cabGrille.position.set(0, 1.0, -3.47);
      const cabHeadL = new THREE.Mesh(this.sharedUnitBoxGeo, this.sharedHeadlightMat);
      cabHeadL.scale.set(0.38, 0.18, 0.06);
      cabHeadL.position.set(-0.85, 0.88, -3.47);
      const cabHeadR = new THREE.Mesh(this.sharedUnitBoxGeo, this.sharedHeadlightMat);
      cabHeadR.scale.set(0.38, 0.18, 0.06);
      cabHeadR.position.set(0.85, 0.88, -3.47);
      proceduralGroup.add(cabGlass, cabWindshield, cabGrille, cabHeadL, cabHeadR);

      // Clean cargo box trailer / bus shell with bold side stripe & rear door frame
      const cargoGroup = new THREE.Group();
      this.addCelScaledBox(cargoGroup, cargoMat, 2.58, 2.34, 5.18, 0, 1.88, 0.86, 0.055);
      const stripeL = new THREE.Mesh(this.sharedUnitBoxGeo, stripeMat);
      stripeL.scale.set(0.04, 0.28, 4.9);
      stripeL.position.set(-1.31, 1.82, 0.86);
      const stripeR = new THREE.Mesh(this.sharedUnitBoxGeo, stripeMat);
      stripeR.scale.set(0.04, 0.28, 4.9);
      stripeR.position.set(1.31, 1.82, 0.86);
      const rearFrame = new THREE.Mesh(this.sharedUnitBoxGeo, this.sharedDarkTrimMat);
      rearFrame.scale.set(0.08, 2.15, 0.05);
      rearFrame.position.set(0, 1.88, 3.47);
      const roofShine = new THREE.Mesh(this.sharedUnitBoxGeo, this.sharedWhiteReflectMat);
      roofShine.scale.set(0.36, 0.025, 4.6);
      roofShine.position.set(-0.7, 3.06, 0.86);
      cargoGroup.add(stripeL, stripeR, rearFrame, roofShine);
      proceduralGroup.add(cargoGroup);

      // Cylindrical Tanker body (toggled on for tankers / fuel_car)
      const tankerGroup = new THREE.Group();
      this.addCelPart(tankerGroup, tankerCylGeo, cargoMat, 0, 1.82, 0.86, 1.028, 1.028, 1.016);
      const tankCap = new THREE.Mesh(tankerCapGeo, stripeMat);
      tankCap.position.set(0, 1.82, 0.86);
      tankerGroup.add(tankCap);
      tankerGroup.visible = false;
      proceduralGroup.add(tankerGroup);

      // Continuous side window band (shown only when rendering a bus)
      const busWindowBand = new THREE.Mesh(this.sharedUnitBoxGeo, this.sharedGlassMat);
      busWindowBand.scale.set(2.62, 0.68, 6.72);
      busWindowBand.position.set(0, 2.02, 0.1);
      busWindowBand.visible = false;
      proceduralGroup.add(busWindowBand);

      // Low rear underride steel bumper + glowing taillights + amber turn signals
      this.addCelScaledBox(proceduralGroup, this.sharedDarkTrimMat, 2.52, 0.24, 0.22, 0, 0.48, 3.52, 0.035);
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
      this.addStaticWheel(proceduralGroup, -1.2, 0.437, -2.42, 1.15, 1.045);
      this.addStaticWheel(proceduralGroup, 1.2, 0.437, -2.42, 1.15, 1.045);
      this.addStaticWheel(proceduralGroup, -1.2, 0.437, 1.38, 1.15, 1.045);
      this.addStaticWheel(proceduralGroup, 1.2, 0.437, 1.38, 1.15, 1.045);
      this.addStaticWheel(proceduralGroup, -1.2, 0.437, 2.48, 1.15, 1.045);
      this.addStaticWheel(proceduralGroup, 1.2, 0.437, 2.48, 1.15, 1.045);

      const shadow = new THREE.Mesh(this.sharedShadowGeo, this.sharedContactShadowMat);
      shadow.scale.set(2.89, 1, 7.84);
      shadow.position.y = 0.01;
      shadow.renderOrder = 1;
      root.add(shadow);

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
        new THREE.MeshStandardMaterial({
          color: 0x1f0508,
          emissive: 0x991b1b,
          emissiveIntensity: 0.65,
          roughness: 0.35,
          metalness: 0.0,
        })
      );
      const brakeHaloMat = this.trackMat(
        new THREE.MeshBasicMaterial({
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
    const frontGlassGeo = this.trackGeo(new THREE.PlaneGeometry(1.46, 0.56));
    const rearGlassGeo = this.trackGeo(new THREE.PlaneGeometry(1.46, 0.5));
    const glassReflWideGeo = this.trackGeo(new THREE.PlaneGeometry(0.15, 0.44));
    const glassReflThinGeo = this.trackGeo(new THREE.PlaneGeometry(0.06, 0.4));
    const wheelWellGeo = this.trackGeo(new THREE.BoxGeometry(0.34, 0.42, 0.88));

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
        new THREE.MeshStandardMaterial({
          color: 0x1f0508,
          emissive: 0xdc2626,
          emissiveIntensity: 0.95,
          roughness: 0.35,
          metalness: 0.0,
        })
      );
      const brakeHaloMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xff2442,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );

      // Low wide JDM sport coupe silhouette + sloped hood + clean fender wells (zero giant blocks)
      this.addCelScaledBox(proceduralGroup, bodyMat, 2.08, 0.48, 4.44, 0, 0.48, 0, 0.042);
      this.addCelScaledBox(proceduralGroup, bodyMat, 1.88, 0.16, 1.56, 0, 0.74, -1.26, 0.036, 0.1);
      this.addCelScaledBox(proceduralGroup, bodyMat, 0.24, 0.22, 1.5, -0.96, 0.62, 1.15, 0.032);
      this.addCelScaledBox(proceduralGroup, bodyMat, 0.24, 0.22, 1.5, 0.96, 0.62, 1.15, 0.032);

      // Dark wheel well recesses
      const rWellCoords: Array<[number, number]> = [
        [-0.92, -1.36],
        [0.92, -1.36],
        [-0.94, 1.38],
        [0.94, 1.38],
      ];
      for (let w = 0; w < rWellCoords.length; w++) {
        const well = new THREE.Mesh(wheelWellGeo, this.sharedDarkTrimMat);
        well.position.set(rWellCoords[w][0], 0.42, rWellCoords[w][1]);
        proceduralGroup.add(well);
      }

      // Subtle front lip splitter, side skirts & rear diffuser
      this.addCelScaledBox(proceduralGroup, accentMat, 2.14, 0.08, 0.36, 0, 0.2, -2.18, 0.025);
      this.addCelScaledBox(proceduralGroup, accentMat, 2.04, 0.16, 0.3, 0, 0.25, 2.16, 0.025);

      // Sleek fastback cabin + dark raked front/rear glass + crisp diagonal anime reflections
      this.addCelScaledBox(proceduralGroup, bodyMat, 1.62, 0.4, 1.9, 0, 0.96, 0.16, 0.038);
      const sideGlass = new THREE.Mesh(this.sharedUnitBoxGeo, this.sharedGlassMat);
      sideGlass.scale.set(1.66, 0.28, 1.44);
      sideGlass.position.set(0, 0.95, 0.16);
      proceduralGroup.add(sideGlass);

      const frontGlass = new THREE.Mesh(frontGlassGeo, this.sharedGlassMat);
      frontGlass.position.set(0, 0.94, -0.82);
      frontGlass.rotation.set(0.36, Math.PI, 0);
      proceduralGroup.add(frontGlass);

      const rearGlass = new THREE.Mesh(rearGlassGeo, this.sharedGlassMat);
      rearGlass.position.set(0, 0.95, 1.14);
      rearGlass.rotation.x = -0.32;
      proceduralGroup.add(rearGlass);

      const r1 = new THREE.Mesh(glassReflWideGeo, this.sharedWhiteReflectMat);
      r1.position.set(-0.3, 0.95, 1.16);
      r1.rotation.set(-0.32, 0, -0.44);
      const r2 = new THREE.Mesh(glassReflThinGeo, this.sharedWhiteReflectMat);
      r2.position.set(-0.06, 0.95, 1.16);
      r2.rotation.set(-0.32, 0, -0.44);
      proceduralGroup.add(r1, r2);

      // Subtle roof reflection + racing hood stripe
      const roofShine = new THREE.Mesh(this.sharedUnitBoxGeo, this.sharedWhiteReflectMat);
      roofShine.scale.set(0.2, 0.015, 1.42);
      roofShine.position.set(-0.44, 1.175, 0.16);
      const hoodStripe = new THREE.Mesh(this.sharedUnitBoxGeo, accentMat);
      hoodStripe.scale.set(0.34, 0.022, 1.46);
      hoodStripe.position.set(0, 0.832, -1.24);
      hoodStripe.rotation.x = 0.1;
      proceduralGroup.add(roofShine, hoodStripe);

      // Realistic discrete low-profile GT rear wing (thin blade, compact endplates, slim struts)
      this.addCelScaledBox(proceduralGroup, accentMat, 2.08, 0.055, 0.32, 0, 1.04, 1.98, 0.022, 0.06);
      this.addCelScaledBox(proceduralGroup, accentMat, 0.04, 0.17, 0.34, -1.04, 1.03, 1.98, 0.018);
      this.addCelScaledBox(proceduralGroup, accentMat, 0.04, 0.17, 0.34, 1.04, 1.03, 1.98, 0.018);
      this.addCelScaledBox(proceduralGroup, accentMat, 0.055, 0.28, 0.16, -0.58, 0.86, 1.95, 0.018);
      this.addCelScaledBox(proceduralGroup, accentMat, 0.055, 0.28, 0.16, 0.58, 0.86, 1.95, 0.018);

      // Emissive rear taillight cluster + brake glow halo
      const tailBar = new THREE.Mesh(this.sharedUnitBoxGeo, taillightMat);
      tailBar.scale.set(1.82, 0.14, 0.08);
      tailBar.position.set(0, 0.55, 2.23);
      proceduralGroup.add(tailBar);

      const brakeHaloMesh = new THREE.Mesh(this.sharedBrakeHaloGeo, brakeHaloMat);
      brakeHaloMesh.scale.set(0.95, 0.8, 1);
      brakeHaloMesh.position.set(0, 0.55, 2.31);
      brakeHaloMesh.visible = false;
      bodyPivot.add(brakeHaloMesh);

      // Discrete dual exhaust tips under rear bumper + short inner emissive glow (no protruding cones)
      const nitroGroup = new THREE.Group();
      const nitroOuterMeshes: THREE.Mesh[] = [];
      for (let e = 0; e < 2; e++) {
        const ex = e === 0 ? -0.54 : 0.54;
        this.addCelPart(
          proceduralGroup,
          this.sharedRivalExhaustPipeGeo,
          this.sharedExhaustMat,
          ex,
          0.235,
          2.21,
          1.12,
          1.12,
          1.05
        );
        const rim = new THREE.Mesh(this.sharedRivalExhaustRimGeo, this.sharedRimMat);
        rim.position.set(ex, 0.235, 2.34);
        const bore = new THREE.Mesh(this.sharedRivalExhaustCoreGeo, this.sharedDarkTrimMat);
        bore.position.set(ex, 0.235, 2.24);
        proceduralGroup.add(rim, bore);

        const outer = new THREE.Mesh(this.sharedRivalExhaustGlowGeo, this.sharedRivalNitroOuterMat);
        outer.position.set(ex, 0.235, 2.26);
        const inner = new THREE.Mesh(this.sharedRivalExhaustCoreGeo, this.sharedNitroInnerMat);
        inner.position.set(ex, 0.235, 2.27);
        nitroGroup.add(outer, inner);
        nitroOuterMeshes.push(outer);
      }
      nitroGroup.visible = false;
      bodyPivot.add(nitroGroup);

      // 4 grounded sporty wheels touching y = 0 cleanly (radius = 0.38)
      this.addStaticWheel(proceduralGroup, -1.04, 0.38, -1.36, 1.0, 1.045);
      this.addStaticWheel(proceduralGroup, 1.04, 0.38, -1.36, 1.0, 1.045);
      this.addStaticWheel(proceduralGroup, -1.06, 0.38, 1.38, 1.0, 1.045);
      this.addStaticWheel(proceduralGroup, 1.06, 0.38, 1.38, 1.0, 1.045);

      const shadow = new THREE.Mesh(this.sharedShadowGeo, this.sharedContactShadowMat);
      shadow.scale.set(2.33, 1, 4.97);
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
    const crimsonAccentMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x991b1b, gradientMap: this.toonGradient })
    );
    const neonMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1a0408,
        emissive: 0xff3b52,
        emissiveIntensity: 2.5,
        roughness: 0.35,
        metalness: 0.0,
      })
    );
    const taillightMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1a0408,
        emissive: 0xff3b52,
        emissiveIntensity: 2.5,
        roughness: 0.35,
        metalness: 0.0,
      })
    );
    const brakeHaloMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff1e3c,
        transparent: true,
        opacity: 0.45,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const underglowMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.neonUnderglowTex,
        color: 0xff1e3c,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );

    // Sleek aggressive widebody JDM hero coupe (clean proportional outlines, zero chunky blocks)
    this.addCelScaledBox(bodyPivot, bodyMat, 2.24, 0.5, 4.62, 0, 0.49, 0, 0.045);
    this.addCelScaledBox(bodyPivot, bodyMat, 2.02, 0.18, 1.66, 0, 0.76, -1.3, 0.038, 0.1);
    // Subtle widebody rear quarter flares
    this.addCelScaledBox(bodyPivot, crimsonAccentMat, 0.24, 0.24, 1.62, -1.06, 0.64, 1.2, 0.034);
    this.addCelScaledBox(bodyPivot, crimsonAccentMat, 0.24, 0.24, 1.62, 1.06, 0.64, 1.2, 0.034);

    // Dark recessed wheel wells so wide sport tires never clip body
    const wheelWellGeo = this.trackGeo(new THREE.BoxGeometry(0.36, 0.44, 0.92));
    const nWellCoords: Array<[number, number]> = [
      [-1.02, -1.44],
      [1.02, -1.44],
      [-1.04, 1.46],
      [1.04, 1.46],
    ];
    for (let w = 0; w < nWellCoords.length; w++) {
      const well = new THREE.Mesh(wheelWellGeo, this.sharedDarkTrimMat);
      well.position.set(nWellCoords[w][0], 0.43, nWellCoords[w][1]);
      bodyPivot.add(well);
    }

    // Front razor lip splitter & rear diffuser fins
    this.addCelScaledBox(bodyPivot, this.sharedDarkTrimMat, 2.34, 0.08, 0.4, 0, 0.2, -2.28, 0.025);
    this.addCelScaledBox(bodyPivot, this.sharedDarkTrimMat, 2.2, 0.18, 0.34, 0, 0.25, 2.26, 0.025);

    // Low predatory cockpit + dark raked front/rear glass + crisp anime reflection
    this.addCelScaledBox(bodyPivot, bodyMat, 1.68, 0.4, 1.98, 0, 0.97, 0.16, 0.04);
    const sideGlass = new THREE.Mesh(this.sharedUnitBoxGeo, this.sharedGlassMat);
    sideGlass.scale.set(1.72, 0.28, 1.48);
    sideGlass.position.set(0, 0.96, 0.16);
    bodyPivot.add(sideGlass);

    const frontGlass = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(1.52, 0.56)),
      this.sharedGlassMat
    );
    frontGlass.position.set(0, 0.95, -0.85);
    frontGlass.rotation.set(0.36, Math.PI, 0);
    bodyPivot.add(frontGlass);

    const rearGlass = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(1.52, 0.5)),
      this.sharedGlassMat
    );
    rearGlass.position.set(0, 0.96, 1.18);
    rearGlass.rotation.x = -0.32;
    bodyPivot.add(rearGlass);

    const refl1 = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(0.18, 0.44)),
      this.sharedWhiteReflectMat
    );
    refl1.position.set(-0.32, 0.96, 1.2);
    refl1.rotation.set(-0.32, 0, -0.44);
    bodyPivot.add(refl1);

    // Realistic discrete GT Boss Wing (clean horizontal carbon blade, slim endplates & struts — zero bulky blocks)
    this.addCelScaledBox(bodyPivot, bodyMat, 2.24, 0.06, 0.36, 0, 1.09, 2.06, 0.022, 0.06);
    this.addCelScaledBox(bodyPivot, bodyMat, 0.045, 0.2, 0.38, -1.12, 1.07, 2.06, 0.018);
    this.addCelScaledBox(bodyPivot, bodyMat, 0.045, 0.2, 0.38, 1.12, 1.07, 2.06, 0.018);
    this.addCelScaledBox(bodyPivot, this.sharedDarkTrimMat, 0.06, 0.32, 0.18, -0.62, 0.89, 2.04, 0.018);
    this.addCelScaledBox(bodyPivot, this.sharedDarkTrimMat, 0.06, 0.32, 0.18, 0.62, 0.89, 2.04, 0.018);

    // Sleek glowing crimson-red accent trim strips along wing edge, side skirts & roof
    const wingNeon = new THREE.Mesh(this.sharedUnitBoxGeo, neonMat);
    wingNeon.scale.set(2.2, 0.03, 0.04);
    wingNeon.position.set(0, 1.11, 2.24);
    const sideNeonL = new THREE.Mesh(this.sharedUnitBoxGeo, neonMat);
    sideNeonL.scale.set(0.035, 0.055, 3.85);
    sideNeonL.position.set(-1.14, 0.38, 0);
    const sideNeonR = new THREE.Mesh(this.sharedUnitBoxGeo, neonMat);
    sideNeonR.scale.set(0.035, 0.055, 3.85);
    sideNeonR.position.set(1.14, 0.38, 0);
    const roofNeonL = new THREE.Mesh(this.sharedUnitBoxGeo, neonMat);
    roofNeonL.scale.set(0.06, 0.02, 1.68);
    roofNeonL.position.set(-0.56, 1.18, 0.16);
    const roofNeonR = new THREE.Mesh(this.sharedUnitBoxGeo, neonMat);
    roofNeonR.scale.set(0.06, 0.02, 1.68);
    roofNeonR.position.set(0.56, 1.18, 0.16);
    bodyPivot.add(wingNeon, sideNeonL, sideNeonR, roofNeonL, roofNeonR);

    // Full-width glowing crimson rear taillight laser bar + balanced halo
    const tailBar = new THREE.Mesh(this.sharedUnitBoxGeo, taillightMat);
    tailBar.scale.set(2.04, 0.15, 0.08);
    tailBar.position.set(0, 0.57, 2.33);
    bodyPivot.add(tailBar);

    const brakeHaloMesh = new THREE.Mesh(this.sharedBrakeHaloGeo, brakeHaloMat);
    brakeHaloMesh.scale.set(1.04, 0.92, 1);
    brakeHaloMesh.position.set(0, 0.57, 2.41);
    bodyPivot.add(brakeHaloMesh);

    // Discrete dual exhaust tips under rear bumper + short inner emissive glow (no white/pink cones)
    const nitroGroup = new THREE.Group();
    const nitroOuterMeshes: THREE.Mesh[] = [];
    for (let e = 0; e < 2; e++) {
      const ex = e === 0 ? -0.58 : 0.58;
      this.addCelPart(
        bodyPivot,
        this.sharedRivalExhaustPipeGeo,
        this.sharedExhaustMat,
        ex,
        0.24,
        2.32,
        1.12,
        1.12,
        1.05
      );
      const rim = new THREE.Mesh(this.sharedRivalExhaustRimGeo, this.sharedRimMat);
      rim.position.set(ex, 0.24, 2.45);
      const bore = new THREE.Mesh(this.sharedRivalExhaustCoreGeo, this.sharedDarkTrimMat);
      bore.position.set(ex, 0.24, 2.35);
      bodyPivot.add(rim, bore);

      const outer = new THREE.Mesh(this.sharedRivalExhaustGlowGeo, this.sharedNemesisNitroOuterMat);
      outer.position.set(ex, 0.24, 2.37);
      const inner = new THREE.Mesh(this.sharedRivalExhaustCoreGeo, this.sharedNitroInnerMat);
      inner.position.set(ex, 0.24, 2.38);
      nitroGroup.add(outer, inner);
      nitroOuterMeshes.push(outer);
    }
    nitroGroup.visible = false;
    bodyPivot.add(nitroGroup);

    // 4 grounded sport wheels touching y = 0 cleanly (radius = 0.38 * 1.04 = 0.3952)
    this.addStaticWheel(bodyPivot, -1.14, 0.395, -1.44, 1.04, 1.045);
    this.addStaticWheel(bodyPivot, 1.14, 0.395, -1.44, 1.04, 1.045);
    this.addStaticWheel(bodyPivot, -1.16, 0.395, 1.46, 1.04, 1.045);
    this.addStaticWheel(bodyPivot, 1.16, 0.395, 1.46, 1.04, 1.045);

    // Pulsing neon-red underglow on the asphalt + grounded contact shadow
    const underglowMesh = new THREE.Mesh(this.sharedShadowGeo, underglowMat);
    underglowMesh.scale.set(3.25, 1, 5.35);
    underglowMesh.position.y = 0.042;
    root.add(underglowMesh);

    const shadow = new THREE.Mesh(this.sharedShadowGeo, this.sharedContactShadowMat);
    shadow.scale.set(2.51, 1, 5.17);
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

    // 1. SHUTO EXPRESSWAY METROPOLITAN TOWERS: multi-tiered architecture (commercial podium, dark #0b1220 glass shaft, setbacks, blinking red antennas & neon signs)
    const podiumMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x111a2c, gradientMap: this.toonGradient })
    );
    const frameRibMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x182336, gradientMap: this.toonGradient })
    );
    const roofHardwareMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x2a374c, gradientMap: this.toonGradient })
    );
    const roofTankMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x3b4a62, gradientMap: this.toonGradient })
    );
    const shopSignCyanMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x22d3ee }));
    const shopSignAmberMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
    const shopSignWhiteMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xe0f2fe }));
    const verticalNeonGeo = this.trackGeo(new THREE.PlaneGeometry(1.65, 6.6));

    for (let i = 0; i < URBAN_BUILDING_POOL; i++) {
      const g = new THREE.Group();
      g.visible = false;
      const bodyMat = this.towerBodyMats[i % this.towerBodyMats.length];
      const depthTier = Math.floor(i / 2) % 3;
      const h = (depthTier === 0 ? 22 : depthTier === 1 ? 34 : 46) + (i % 5) * 6.5;
      const w = 7.4 + depthTier * 1.6 + (i % 3) * 1.9;
      const d = 8.6 + depthTier * 1.4 + (i % 2) * 2.4;
      const baseDropY = LOWER_CITY_Y - 1.5;
      const podiumTopY = 5.4 + (i % 3) * 1.1;
      const innerFaceDir = i % 2 === 0 ? 1 : -1;

      // A. Wider Lit Commercial Podium Base seated down to LOWER_CITY_Y (-22)
      const podW = w + 1.8;
      const podD = d + 1.4;
      this.addCelScaledBox(
        g,
        podiumMat,
        podW,
        podiumTopY - baseDropY,
        podD,
        0,
        (podiumTopY + baseDropY) * 0.5,
        0,
        0.26
      );
      // Glowing commercial shopfront canopy band & recessed storefront bays
      const shopMat =
        i % 3 === 0 ? shopSignCyanMat : i % 3 === 1 ? shopSignAmberMat : shopSignWhiteMat;
      const fasciaBand = new THREE.Mesh(this.sharedUnitBoxGeo, shopMat);
      fasciaBand.scale.set(podW + 0.16, 0.36, podD + 0.16);
      fasciaBand.position.set(0, podiumTopY - 0.55, 0);
      g.add(fasciaBand);

      const arcadeBay = new THREE.Mesh(
        this.sharedUnitBoxGeo,
        i % 2 === 0 ? this.windowSecondaryMat : this.windowPrimaryMat
      );
      arcadeBay.scale.set(podW + 0.1, 1.35, podD * 0.72);
      arcadeBay.position.set(0, 1.65, 0);
      g.add(arcadeBay);

      // B. Main Dark-Glass Tower Shaft (#0b1220 glass grid with cyan & amber lit offices)
      const midH = h * 0.72;
      this.addCelScaledBox(
        g,
        bodyMat,
        w,
        midH - podiumTopY,
        d,
        0,
        (midH + podiumTopY) * 0.5,
        0,
        0.24
      );

      // Vertical architectural corner pilasters & recessed structural fins (breaks any flat box look)
      const cornerXs = [-w * 0.49, w * 0.49];
      const cornerZs = [-d * 0.49, d * 0.49];
      for (let cx = 0; cx < cornerXs.length; cx++) {
        for (let cz = 0; cz < cornerZs.length; cz++) {
          this.addCelScaledBox(
            g,
            frameRibMat,
            0.52,
            midH - podiumTopY + 0.2,
            0.52,
            cornerXs[cx],
            (midH + podiumTopY) * 0.5,
            cornerZs[cz],
            0.12
          );
        }
      }

      // Lit cool-cyan & warm-amber horizontal architectural window accents across shaft
      const primaryWinMat =
        i % 3 === 0
          ? this.windowPrimaryMat
          : i % 3 === 1
          ? this.windowSecondaryMat
          : this.windowAccentMat;
      const altWinMat = i % 3 === 0 ? this.windowSecondaryMat : this.windowPrimaryMat;
      const rows = 3 + (i % 3);
      for (let r = 0; r < rows; r++) {
        const wy = podiumTopY + 2.1 + r * ((midH - podiumTopY - 2.4) / rows);
        const winBand = new THREE.Mesh(this.sharedUnitBoxGeo, r % 2 === 0 ? primaryWinMat : altWinMat);
        winBand.scale.set(w + 0.14, 0.58, d * 0.72);
        winBand.position.set(0, wy, 0);
        g.add(winBand);

        const mullion = new THREE.Mesh(this.sharedUnitBoxGeo, this.outlineMat);
        mullion.scale.set(w + 0.18, 0.64, d * 0.16);
        mullion.position.set(0, wy, ((r + i) % 3 - 1) * (d * 0.2));
        g.add(mullion);
      }

      // C. Stepped Upper Setback Tier + Crown Cornice + Mechanical Penthouse
      const upperTierH = h - midH;
      const upW = w * 0.78;
      const upD = d * 0.78;
      this.addCelScaledBox(
        g,
        bodyMat,
        upW,
        upperTierH,
        upD,
        -innerFaceDir * (w * 0.08),
        midH + upperTierH * 0.5,
        0,
        0.2
      );
      this.addCelScaledBox(
        g,
        frameRibMat,
        upW + 0.36,
        0.48,
        upD + 0.36,
        -innerFaceDir * (w * 0.08),
        h + 0.18,
        0,
        0.12
      );

      const pentH = 2.6 + (i % 2) * 1.4;
      const roofTopY = h + pentH;
      this.addCelScaledBox(
        g,
        podiumMat,
        upW * 0.58,
        pentH,
        upD * 0.56,
        -innerFaceDir * (w * 0.08),
        h + pentH * 0.5,
        0,
        0.16
      );

      // Rooftop water tank / chiller unit
      if (i % 2 === 1) {
        const tankX = innerFaceDir * (w * 0.16);
        const tankZ = (i % 3 - 1) * (d * 0.16);
        this.addCelScaledBox(g, roofHardwareMat, 0.2, 1.2, 0.2, tankX - 0.5, h + 0.6, tankZ, 0.08);
        this.addCelScaledBox(g, roofHardwareMat, 0.2, 1.2, 0.2, tankX + 0.5, h + 0.6, tankZ, 0.08);
        this.addCelScaledBox(g, roofTankMat, 1.7, 1.9, 1.7, tankX, h + 2.0, tankZ, 0.14);
      }

      // D. Rooftop Spire Antennas with Blinking Red Aviation Beacons
      const mastH = 5.6 + (i % 3) * 2.2;
      const mastX = -innerFaceDir * (w * 0.08);
      this.addCelScaledBox(g, roofHardwareMat, 0.22, mastH, 0.22, mastX, roofTopY + mastH * 0.5, 0, 0.08);
      this.addCelScaledBox(
        g,
        this.rooftopBeaconMat,
        0.46,
        0.52,
        0.46,
        mastX,
        roofTopY + mastH + 0.24,
        0,
        0.08
      );

      // E. Vertical Japanese Neon Signboards (Cyan / Magenta / White) mounted on steel brackets
      const signX = innerFaceDir * (w * 0.5 + 0.56);
      const signY = Math.min(midH - 2.4, podiumTopY + 4.4 + (i % 3) * 2.2);
      const signZ = d * 0.24;
      this.addCelScaledBox(
        g,
        roofHardwareMat,
        0.74,
        0.22,
        0.22,
        innerFaceDir * (w * 0.5 + 0.24),
        signY + 1.95,
        signZ,
        0.06
      );
      this.addCelScaledBox(
        g,
        roofHardwareMat,
        0.74,
        0.22,
        0.22,
        innerFaceDir * (w * 0.5 + 0.24),
        signY - 1.95,
        signZ,
        0.06
      );
      const neonBoard = new THREE.Mesh(
        verticalNeonGeo,
        this.verticalNeonSignMats[i % this.verticalNeonSignMats.length]
      );
      neonBoard.position.set(signX, signY, signZ);
      g.add(neonBoard);

      disableCulling(g);
      this.urbanSceneryGroup.add(g);
      this.urbanBuildingPool.push(g);
    }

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

    // 2. DARK METALLIC TRANSVERSE OVERHEAD HIGHWAY GANTRIES (two lateral pillars anchored to walls + full-X truss crossbeam)
    const gantrySteelMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x1c2536, gradientMap: this.toonGradient })
    );
    const gantryDarkSteelMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x0f172a, gradientMap: this.toonGradient })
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

      // Grounded base flange + vertical metallic mast (+Y)
      this.addCelScaledBox(g, lampFixtureMat, 0.42, 0.28, 0.42, 0, 0.14, 0, 0.06);
      this.addCelScaledBox(g, this.lampPoleMat, 0.2, 6.45, 0.2, 0, 3.22, 0, 0.08);

      // Inward-cantilevered two-stage boom (+Y and shifted inward toward the track in +X local)
      const armPivot = new THREE.Group();
      armPivot.position.set(0, 6.25, 0);
      const primaryBoom = new THREE.Group();
      primaryBoom.rotation.z = -0.32;
      this.addCelScaledBox(primaryBoom, this.lampPoleMat, 1.65, 0.14, 0.16, 0.78, 0.12, 0, 0.06);
      const brace = new THREE.Mesh(this.sharedUnitBoxGeo, this.lampPoleMat);
      brace.scale.set(0.9, 0.08, 0.09);
      brace.position.set(0.42, -0.22, 0);
      brace.rotation.z = 0.56;
      primaryBoom.add(brace);
      armPivot.add(primaryBoom);

      // Outer horizontal-inward knuckle & downward-angled luminaire housing aimed -Y onto the asphalt
      const headMount = new THREE.Group();
      headMount.position.set(2.25, 0.52, 0);
      headMount.rotation.z = -0.14;
      this.addCelScaledBox(headMount, this.lampPoleMat, 0.85, 0.12, 0.14, -0.38, 0.04, 0, 0.05);
      this.addCelScaledBox(headMount, lampFixtureMat, 0.92, 0.18, 0.42, 0.14, -0.02, 0, 0.07);
      const glowLens = new THREE.Mesh(this.sharedUnitBoxGeo, glowMat);
      glowLens.scale.set(0.76, 0.07, 0.32);
      glowLens.position.set(0.14, -0.11, 0); // Underside emitter facing -Y toward asphalt
      const haloDown = new THREE.Mesh(lampHaloGeo, haloMat);
      haloDown.position.set(0.14, -0.22, 0);
      haloDown.rotation.x = Math.PI * 0.48;
      haloDown.renderOrder = 2;
      const haloFront = new THREE.Mesh(lampHaloGeo, haloMat);
      haloFront.position.set(0.14, -0.16, 0.04);
      haloFront.renderOrder = 2;
      headMount.add(glowLens, haloDown, haloFront);
      armPivot.add(headMount);
      g.add(armPivot);

      disableCulling(g);
      this.urbanSceneryGroup.add(g);
      this.urbanLampPool.push(g);
    }

    // 4. ELEVATED VIADUCT PIER BUTTRESSES: dark wet concrete columns reaching down to y = -22 city floor
    const pierMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x1c2536, gradientMap: this.toonGradient })
    );
    const pierHeight = Math.abs(LOWER_CITY_Y) + 1.0;
    for (let i = 0; i < VIADUCT_PILLAR_POOL; i++) {
      const g = new THREE.Group();
      g.visible = false;
      this.addCelScaledBox(g, pierMat, 1.5, pierHeight, 1.9, 0, -pierHeight * 0.5 - 0.2, 0, 0.18);
      this.addCelScaledBox(g, pierMat, 2.4, 1.2, 2.3, 0, -0.75, 0, 0.14);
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
      new THREE.MeshStandardMaterial({
        color: 0x1f1206,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.3,
        roughness: 0.4,
        metalness: 0.0,
        fog: true,
      })
    );
    const ceilLampMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x111827,
        emissive: 0xbae6fd,
        emissiveIntensity: 1.25,
        roughness: 0.35,
        metalness: 0.0,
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
      new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        map: this.exitSignTex,
        roughness: 0.85,
        metalness: 0.0,
        emissive: 0x94a3b8,
        emissiveMap: this.exitSignTex,
        emissiveIntensity: 0.45,
      })
    );
    const exitChevronMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        map: this.exitChevronTex,
        roughness: 0.85,
        metalness: 0.0,
        emissive: 0x000000,
        emissiveIntensity: 0,
        transparent: true,
        depthWrite: false,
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
      new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        roughness: 0.85,
        metalness: 0.0,
        emissive: 0x000000,
        emissiveIntensity: 0,
      })
    );
    const entryChevronMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        map: this.exitChevronTex,
        roughness: 0.85,
        metalness: 0.0,
        emissive: 0x000000,
        emissiveIntensity: 0,
        transparent: true,
        depthWrite: false,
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
        new THREE.MeshStandardMaterial({
          color: 0x0b222c,
          map: this.repairPadTex,
          emissive: 0x0ea5e9,
          emissiveMap: this.repairPadTex,
          emissiveIntensity: 0.52,
          roughness: 0.85,
          metalness: 0.0,
        })
      );
      const signMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xcbd5e1,
          map: this.repairSignTex,
          emissive: 0xbae6fd,
          emissiveMap: this.repairSignTex,
          emissiveIntensity: 0.62,
          roughness: 0.85,
          metalness: 0.0,
        })
      );
      const stripMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x0b2530,
          emissive: 0x22d3ee,
          emissiveIntensity: 0.9,
          roughness: 0.4,
          metalness: 0.0,
        })
      );
      const mergeMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xcbd5e1,
          map: this.repairMergeTex,
          emissive: 0xcbd5e1,
          emissiveMap: this.repairMergeTex,
          emissiveIntensity: 0.58,
          roughness: 0.85,
          metalness: 0.0,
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
        new THREE.MeshStandardMaterial({
          color: 0x141414,
          map: this.curveSignYellowRightFrames[0],
          emissive: 0xffffff,
          emissiveMap: this.curveSignYellowRightFrames[0],
          emissiveIntensity: 1.45,
          roughness: 0.75,
          metalness: 0.0,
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
        color: 0xdbeafe,
        transparent: true,
        opacity: 0.44,
        depthWrite: false,
        fog: false,
      })
    );
    this.rainLineSegments = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLineSegments.visible = false;
    this.rainLineSegments.frustumCulled = false;
    this.scene.add(this.rainLineSegments);

    // 2. Rear-Tire Rain Water Spray Pool (lightweight mist spheres, zero outline, zero allocs/frame)
    const sprayGeo = this.trackGeo(new THREE.SphereGeometry(0.11, 6, 5));
    for (let i = 0; i < WATER_SPRAY_POOL; i++) {
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xdbeafe,
          transparent: true,
          opacity: 0.34,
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
    return Math.max(0.6, Math.min(rawDpr, 1.5));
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
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(cssWidth, cssHeight, false);
    if (dpr !== this.lastComposerDpr) {
      this.lastComposerDpr = dpr;
      this.composer.setPixelRatio(dpr);
    }
    this.composer.setSize(cssWidth, cssHeight);
    const bufW = Math.max(1, Math.round(cssWidth * dpr));
    const bufH = Math.max(1, Math.round(cssHeight * dpr));
    (this.speedPostPass.uniforms.uTexelSize.value as THREE.Vector2).set(1 / bufW, 1 / bufH);
    const bloomW = Math.max(1, Math.floor(cssWidth * dpr * 0.5));
    const bloomH = Math.max(1, Math.floor(cssHeight * dpr * 0.5));
    this.bloomPass.resolution.set(bloomW, bloomH);
    this.bloomPass.setSize(bloomW, bloomH);
  }

  private updateDynamicResolution(dtInput: number): void {
    const frameDt = Math.max(
      0.001,
      Math.min(0.25, Number.isFinite(dtInput) && dtInput > 0 ? dtInput : 1 / 60)
    );
    this.emaDt = this.emaDt + 0.05 * (frameDt - this.emaDt);
    const avgFps = 1 / this.emaDt;
    this.estimatedFps = avgFps;

    if (this.resolutionCooldownTimer > 0) {
      this.resolutionCooldownTimer = Math.max(0, this.resolutionCooldownTimer - frameDt);
    }

    if (avgFps < 52) {
      this.lowFpsTimer += frameDt;
      this.highFpsTimer = 0;
    } else if (avgFps > 58) {
      this.highFpsTimer += frameDt;
      this.lowFpsTimer = 0;
    } else {
      this.lowFpsTimer = 0;
      this.highFpsTimer = 0;
    }

    const maxDpr = this.getMaxPixelRatio();
    let nextDpr = this.dynamicPixelRatio;
    if (this.resolutionCooldownTimer <= 0) {
      if (this.lowFpsTimer >= 1.5 && this.dynamicPixelRatio > 0.6) {
        nextDpr = this.clampPixelRatio(this.dynamicPixelRatio - 0.1, maxDpr);
      } else if (this.highFpsTimer >= 4.0 && this.dynamicPixelRatio < maxDpr) {
        nextDpr = this.clampPixelRatio(this.dynamicPixelRatio + 0.05, maxDpr);
      }
    }

    if (nextDpr !== this.dynamicPixelRatio) {
      this.dynamicPixelRatio = nextDpr;
      this.updateQualityTier();
      this.lowFpsTimer = 0;
      this.highFpsTimer = 0;
      this.resolutionCooldownTimer = 2.0;
      this.applyRendererResolution(this.cssWidth, this.cssHeight, nextDpr);
    }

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
      if (
        mesh.isMesh &&
        mesh.userData.isCelOutline === true &&
        !mesh.userData.isSedanTrunkOutline
      ) {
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
    const maxDpr = this.getMaxPixelRatio();
    const clampedDpr = this.clampPixelRatio(this.dynamicPixelRatio, maxDpr);
    if (clampedDpr !== this.dynamicPixelRatio) {
      this.dynamicPixelRatio = clampedDpr;
      this.updateQualityTier();
    }
    this.applyRendererResolution(cssWidth, cssHeight, this.dynamicPixelRatio);
    this.camera.aspect = cssWidth / cssHeight;
    this.camera.updateProjectionMatrix();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.hidePlayerLoadingBadge();
    this.disposeFpsDebugBadge();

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
    this.headlightBeamTex.dispose();
    this.lampHaloTex.dispose();
    this.wetReflectionTex.dispose();
    this.skyboxFallbackTex.dispose();
    for (let i = 0; i < this.verticalNeonSignTexs.length; i++) {
      this.verticalNeonSignTexs[i].dispose();
    }

    this.bloomPass.dispose();
    this.speedPostPass.dispose();
    this.outputPass.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    if (this.canvas.parentElement) {
      this.canvas.parentElement.removeChild(this.canvas);
    }
  }

  // ==================== SPINE & BIOME UPDATES ====================

  private updateTrackSpine(state: Renderer3DFrameState): void {
    const baseHalfW =
      BASE_HALF_ROAD_W * Math.max(0.82, Math.min(1.18, state.roadWidthMult || 1));

    this.spineX[PLAYER_SPINE_IDX] = 0;
    this.spineY[PLAYER_SPINE_IDX] = 0;
    this.spineHalfW[PLAYER_SPINE_IDX] = baseHalfW;
    this.spineHeading[PLAYER_SPINE_IDX] = 0;
    this.spineRightX[PLAYER_SPINE_IDX] = 1;
    this.spineRightZ[PLAYER_SPINE_IDX] = 0;

    sampleTrackCurveInto(SCRATCH_CURVE, state.trackId, state.distanceMeters, state.mirrorMode);
    this.spineApex[PLAYER_SPINE_IDX] = SCRATCH_CURVE.apexFactor;
    this.spineCurvature[PLAYER_SPINE_IDX] = SCRATCH_CURVE.curvature;
    this.spinePitch[PLAYER_SPINE_IDX] =
      getRoadSlopeAtDistance(state.distanceMeters, state.trackId) * SLOPE_ELEV_GAIN;

    let cx = 0;
    let cy = 0;
    let heading = 0;
    for (let i = PLAYER_SPINE_IDX + 1; i < SPINE_COUNT; i++) {
      const zPrev = this.spineZ[i - 1];
      const zCurr = this.spineZ[i];
      const dMeters = zPrev - zCurr;
      const distAhead = -zCurr;

      sampleTrackCurveInto(
        SCRATCH_CURVE,
        state.trackId,
        state.distanceMeters + distAhead,
        state.mirrorMode
      );
      const slope = getRoadSlopeAtDistance(state.distanceMeters + distAhead, state.trackId);

      heading += SCRATCH_CURVE.curvature * dMeters * CURVE_YAW_GAIN;
      if (heading > 0.92) heading = 0.92;
      else if (heading < -0.92) heading = -0.92;

      cx += Math.sin(heading) * dMeters;
      cy += slope * dMeters * SLOPE_ELEV_GAIN;

      this.spineX[i] = cx;
      this.spineY[i] = cy;
      this.spineHalfW[i] = baseHalfW;
      this.spineHeading[i] = heading;
      this.spinePitch[i] = slope * SLOPE_ELEV_GAIN;
      this.spineCurvature[i] = SCRATCH_CURVE.curvature;
      this.spineRightX[i] = Math.cos(heading);
      this.spineRightZ[i] = Math.sin(heading);
      this.spineApex[i] = SCRATCH_CURVE.apexFactor;
    }

    cx = 0;
    cy = 0;
    heading = 0;
    for (let i = PLAYER_SPINE_IDX - 1; i >= 0; i--) {
      const zNext = this.spineZ[i + 1];
      const zCurr = this.spineZ[i];
      const dMeters = zCurr - zNext;
      const distBack = zCurr;

      sampleTrackCurveInto(
        SCRATCH_CURVE,
        state.trackId,
        Math.max(0, state.distanceMeters - distBack),
        state.mirrorMode
      );
      const slope = getRoadSlopeAtDistance(
        Math.max(0, state.distanceMeters - distBack),
        state.trackId
      );

      heading -= SCRATCH_CURVE.curvature * dMeters * CURVE_YAW_GAIN;
      if (heading > 0.45) heading = 0.45;
      else if (heading < -0.45) heading = -0.45;

      cx -= Math.sin(heading) * dMeters;
      cy -= slope * dMeters * SLOPE_ELEV_GAIN;

      this.spineX[i] = cx;
      this.spineY[i] = cy;
      this.spineHalfW[i] = baseHalfW;
      this.spineHeading[i] = heading;
      this.spinePitch[i] = slope * SLOPE_ELEV_GAIN;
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
    const roadPos = this.roadRibbon.positions;
    const roadUv = this.roadRibbon.uvs;
    const lShoulderPos = this.leftShoulderRibbon.positions;
    const rShoulderPos = this.rightShoulderRibbon.positions;
    const lCurbPos = this.leftCurbRibbon.positions;
    const lCurbUv = this.leftCurbRibbon.uvs;
    const rCurbPos = this.rightCurbRibbon.positions;
    const rCurbUv = this.rightCurbRibbon.uvs;
    const lSlopePos = this.leftWallBaseSlopeRibbon.positions;
    const rSlopePos = this.rightWallBaseSlopeRibbon.positions;
    const lWallPos = this.leftWallRibbon.positions;
    const rWallPos = this.rightWallRibbon.positions;
    const lCapPos = this.leftWallCapRibbon.positions;
    const rCapPos = this.rightWallCapRibbon.positions;
    const lWallOutPos = this.leftWallOutlineRibbon.positions;
    const rWallOutPos = this.rightWallOutlineRibbon.positions;
    const lRailPos = this.leftRailRibbon.positions;
    const rRailPos = this.rightRailRibbon.positions;
    const lRailUpPos = this.leftRailUpperRibbon.positions;
    const rRailUpPos = this.rightRailUpperRibbon.positions;
    const lRailOutPos = this.leftRailOutlineRibbon.positions;
    const rRailOutPos = this.rightRailOutlineRibbon.positions;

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

      rSlopePos[p0] = rCurbOutX;
      rSlopePos[p0 + 1] = curbTopY;
      rSlopePos[p0 + 2] = rCurbOutZ;
      rSlopePos[p0 + 3] = rWallX;
      rSlopePos[p0 + 4] = toeTopY;
      rSlopePos[p0 + 5] = rWallZ;

      // Grounded concrete viaduct retaining walls + top horizontal coping cap (width WALL_CAP_WIDTH)
      lWallPos[p0] = lWallX;
      lWallPos[p0 + 1] = cy + WALL_BOTTOM_Y;
      lWallPos[p0 + 2] = lWallZ;
      lWallPos[p0 + 3] = lWallX;
      lWallPos[p0 + 4] = cy + WALL_TOP_Y;
      lWallPos[p0 + 5] = lWallZ;

      rWallPos[p0] = rWallX;
      rWallPos[p0 + 1] = cy + WALL_TOP_Y;
      rWallPos[p0 + 2] = rWallZ;
      rWallPos[p0 + 3] = rWallX;
      rWallPos[p0 + 4] = cy + WALL_BOTTOM_Y;
      rWallPos[p0 + 5] = rWallZ;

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

      rCapPos[p0] = rCapInX;
      rCapPos[p0 + 1] = capY;
      rCapPos[p0 + 2] = rCapInZ;
      rCapPos[p0 + 3] = rCapOutX;
      rCapPos[p0 + 4] = capY;
      rCapPos[p0 + 5] = rCapOutZ;

      const lWallOutDist = lWallDist + 0.05;
      const rWallOutDist = rWallDist + 0.05;
      const lWOutX = cx - rx * lWallOutDist;
      const lWOutZ = cz - rz * lWallOutDist;
      const rWOutX = cx + rx * rWallOutDist;
      const rWOutZ = cz + rz * rWallOutDist;

      lWallOutPos[p0] = lWOutX;
      lWallOutPos[p0 + 1] = cy + WALL_BOTTOM_Y - 0.06;
      lWallOutPos[p0 + 2] = lWOutZ;
      lWallOutPos[p0 + 3] = lWOutX;
      lWallOutPos[p0 + 4] = cy + WALL_TOP_Y + 0.06;
      lWallOutPos[p0 + 5] = lWOutZ;

      rWallOutPos[p0] = rWOutX;
      rWallOutPos[p0 + 1] = cy + WALL_TOP_Y + 0.06;
      rWallOutPos[p0 + 2] = rWOutZ;
      rWallOutPos[p0 + 3] = rWOutX;
      rWallOutPos[p0 + 4] = cy + WALL_BOTTOM_Y - 0.06;
      rWallOutPos[p0 + 5] = rWOutZ;

      // Slimmer double metallic guard-rails mounted inside the concrete retaining wall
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
      lRailPos[p0 + 4] = cy + LOWER_RAIL_TOP_Y;
      lRailPos[p0 + 5] = lRailZ;

      rRailPos[p0] = rRailX;
      rRailPos[p0 + 1] = cy + LOWER_RAIL_TOP_Y;
      rRailPos[p0 + 2] = rRailZ;
      rRailPos[p0 + 3] = rRailX;
      rRailPos[p0 + 4] = cy + LOWER_RAIL_BOTTOM_Y;
      rRailPos[p0 + 5] = rRailZ;

      lRailUpPos[p0] = lRailX;
      lRailUpPos[p0 + 1] = cy + UPPER_RAIL_BOTTOM_Y;
      lRailUpPos[p0 + 2] = lRailZ;
      lRailUpPos[p0 + 3] = lRailX;
      lRailUpPos[p0 + 4] = cy + UPPER_RAIL_TOP_Y;
      lRailUpPos[p0 + 5] = lRailZ;

      rRailUpPos[p0] = rRailX;
      rRailUpPos[p0 + 1] = cy + UPPER_RAIL_TOP_Y;
      rRailUpPos[p0 + 2] = rRailZ;
      rRailUpPos[p0 + 3] = rRailX;
      rRailUpPos[p0 + 4] = cy + UPPER_RAIL_BOTTOM_Y;
      rRailUpPos[p0 + 5] = rRailZ;

      const lRailOutDist = lRailDist + 0.035;
      const rRailOutDist = rRailDist + 0.035;
      const lROutX = cx - rx * lRailOutDist;
      const lROutZ = cz - rz * lRailOutDist;
      const rROutX = cx + rx * rRailOutDist;
      const rROutZ = cz + rz * rRailOutDist;

      lRailOutPos[p0] = lROutX;
      lRailOutPos[p0 + 1] = cy + LOWER_RAIL_BOTTOM_Y - 0.045;
      lRailOutPos[p0 + 2] = lROutZ;
      lRailOutPos[p0 + 3] = lROutX;
      lRailOutPos[p0 + 4] = cy + UPPER_RAIL_TOP_Y + 0.045;
      lRailOutPos[p0 + 5] = lROutZ;

      rRailOutPos[p0] = rROutX;
      rRailOutPos[p0 + 1] = cy + UPPER_RAIL_TOP_Y + 0.045;
      rRailOutPos[p0 + 2] = rROutZ;
      rRailOutPos[p0 + 3] = rROutX;
      rRailOutPos[p0 + 4] = cy + LOWER_RAIL_BOTTOM_Y - 0.045;
      rRailOutPos[p0 + 5] = rROutZ;

      // Legacy shallow terrain strips remain hidden so the deep y = -22 lower city floor & traffic are unobstructed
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
    this.rightWallBaseSlopeRibbon.geometry.attributes.position.needsUpdate = true;
    this.leftWallRibbon.geometry.attributes.position.needsUpdate = true;
    this.rightWallRibbon.geometry.attributes.position.needsUpdate = true;
    this.leftWallCapRibbon.geometry.attributes.position.needsUpdate = true;
    this.rightWallCapRibbon.geometry.attributes.position.needsUpdate = true;
    this.leftWallOutlineRibbon.geometry.attributes.position.needsUpdate = true;
    this.rightWallOutlineRibbon.geometry.attributes.position.needsUpdate = true;
    this.leftRailRibbon.geometry.attributes.position.needsUpdate = true;
    this.rightRailRibbon.geometry.attributes.position.needsUpdate = true;
    this.leftRailUpperRibbon.geometry.attributes.position.needsUpdate = true;
    this.rightRailUpperRibbon.geometry.attributes.position.needsUpdate = true;
    this.leftRailOutlineRibbon.geometry.attributes.position.needsUpdate = true;
    this.rightRailOutlineRibbon.geometry.attributes.position.needsUpdate = true;
    this.leftTerrainRibbon.mesh.visible = false;
    this.rightTerrainRibbon.mesh.visible = false;
    this.oceanRibbon.mesh.visible = false;

    // Guardrail vertical brackets & spaced orange curve reflectors along curved retaining walls
    const camX = this.camera.position.x;
    const camY = this.camera.position.y;
    const camZ = this.camera.position.z;
    const postSpacing = 11.0;
    const firstPostOffset = -(scrollDist % postSpacing);
    let postIdx = 0;
    let postOutlineIdx = 0;
    let reflIdx = 0;
    let reflOutlineIdx = 0;
    for (let k = -1; k < GUARDRAIL_POST_POOL / 2 && postIdx + 1 < GUARDRAIL_POST_POOL; k++) {
      const zPos = firstPostOffset - k * postSpacing;
      if (zPos > 14 || zPos < -225) continue;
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
      const lPostDistSq =
        (lxPost - camX) * (lxPost - camX) +
        (lyPost - camY) * (lyPost - camY) +
        (lzPost - camZ) * (lzPost - camZ);
      if (lPostDistSq <= OUTLINE_MAX_DIST_SQ) {
        SCRATCH_V3_B.set(1.24, 1.04, 1.24);
        SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
        this.guardrailPostOutlines.setMatrixAt(postOutlineIdx++, SCRATCH_MAT4);
      }

      const rxPost = sp.x + sp.rightX * rLat;
      const ryPost = sp.y + 0.52;
      const rzPost = sp.z + sp.rightZ * rLat;
      SCRATCH_V3_A.set(rxPost, ryPost, rzPost);
      SCRATCH_V3_B.set(1, 1, 1);
      SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
      this.guardrailPosts.setMatrixAt(postIdx++, SCRATCH_MAT4);
      const rPostDistSq =
        (rxPost - camX) * (rxPost - camX) +
        (ryPost - camY) * (ryPost - camY) +
        (rzPost - camZ) * (rzPost - camZ);
      if (rPostDistSq <= OUTLINE_MAX_DIST_SQ) {
        SCRATCH_V3_B.set(1.24, 1.04, 1.24);
        SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
        this.guardrailPostOutlines.setMatrixAt(postOutlineIdx++, SCRATCH_MAT4);
      }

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
        const lReflDistSq =
          (lxRefl - camX) * (lxRefl - camX) +
          (lyRefl - camY) * (lyRefl - camY) +
          (lzRefl - camZ) * (lzRefl - camZ);
        if (lReflDistSq <= OUTLINE_MAX_DIST_SQ) {
          SCRATCH_V3_B.set(1.36, 1.28, 1.2);
          SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
          this.curveReflectorOutlines.setMatrixAt(reflOutlineIdx++, SCRATCH_MAT4);
        }

        const rxRefl = sp.x + sp.rightX * rReflLat;
        const ryRefl = sp.y + 1.04;
        const rzRefl = sp.z + sp.rightZ * rReflLat;
        SCRATCH_V3_A.set(rxRefl, ryRefl, rzRefl);
        SCRATCH_V3_B.set(1, 1, 1);
        SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
        this.curveReflectors.setMatrixAt(reflIdx++, SCRATCH_MAT4);
        const rReflDistSq =
          (rxRefl - camX) * (rxRefl - camX) +
          (ryRefl - camY) * (ryRefl - camY) +
          (rzRefl - camZ) * (rzRefl - camZ);
        if (rReflDistSq <= OUTLINE_MAX_DIST_SQ) {
          SCRATCH_V3_B.set(1.36, 1.28, 1.2);
          SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
          this.curveReflectorOutlines.setMatrixAt(reflOutlineIdx++, SCRATCH_MAT4);
        }
      }
    }
    this.guardrailPosts.count = postIdx;
    this.guardrailPostOutlines.count = postOutlineIdx;
    this.guardrailPosts.instanceMatrix.needsUpdate = true;
    this.guardrailPostOutlines.instanceMatrix.needsUpdate = true;

    this.curveReflectors.count = reflIdx;
    this.curveReflectorOutlines.count = reflOutlineIdx;
    this.curveReflectors.instanceMatrix.needsUpdate = true;
    this.curveReflectorOutlines.instanceMatrix.needsUpdate = true;

    // Staggered anti-z-fighting lane divider dashes (y = +0.017, zero allocations)
    const dashSpacing = 8.0;
    const firstDashIdx = Math.floor(scrollDist / dashSpacing);
    let dashIdx = 0;
    for (let k = -1; k < 30 && dashIdx + 1 < LANE_DASH_POOL; k++) {
      const distMeters = (firstDashIdx + k) * dashSpacing;
      const ahead = distMeters - scrollDist;
      if (ahead < -6 || ahead > 218) continue;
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

    // Staggered anti-z-fighting directional highway arrows + speed markings (y = +0.022, zero allocations)
    const arrowSpacing = 36.0;
    const firstArrowIdx = Math.floor(scrollDist / arrowSpacing);
    let arrowIdx = 0;
    for (let k = -1; k < 9 && arrowIdx + 1 < ROAD_ARROW_POOL; k++) {
      const distMeters = (firstArrowIdx + k) * arrowSpacing + 12.0;
      const ahead = distMeters - scrollDist;
      if (ahead < -8 || ahead > 216) continue;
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

    // Reflective Cat's Eyes road studs along the 3-lane divider lines (y = +0.026, zero allocations)
    const catsEyeSpacing = 9.0;
    const firstStudIdx = Math.floor(scrollDist / catsEyeSpacing);
    let studIdx = 0;
    for (let k = -1; k < CATS_EYE_POOL / 2 && studIdx + 1 < CATS_EYE_POOL; k++) {
      const distMeters = (firstStudIdx + k) * catsEyeSpacing;
      const ahead = distMeters - scrollDist;
      if (ahead < -6 || ahead > 218) continue;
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

    // 1. Midnight Shuto Expressway C1 SkyDome + Horizon Rainbow Bridge + High-Contrast Night Fog (0x070b14, 0.0038)
    const uniforms = this.skyDomeMat.uniforms;
    (uniforms.uHorizonColor.value as THREE.Color).setHex(NIGHT_FOG_HEX);
    (uniforms.uMidColor.value as THREE.Color).setHex(0x0c1636);
    (uniforms.uZenithColor.value as THREE.Color).setHex(0x03050d);
    (uniforms.uGlowColor.value as THREE.Color).setHex(0x22d3ee);
    (uniforms.uSecondaryGlowColor.value as THREE.Color).setHex(0xd946ef);
    (uniforms.uGlowDir.value as THREE.Vector3).set(0.12, 0.08, -0.99).normalize();
    uniforms.uGlowStrength.value = 0.38;

    this.horizonRingMat.color.setHex(NIGHT_BG_HEX);
    this.lowerCityMat.color.setHex(0x64748b);
    this.cableStayedBridgeGroup.visible = true;
    this.bridgeDeckLightsMat.color.setHex(0x38bdf8);

    // High-contrast rainy midnight lighting: cool sky fill + warm overhead rear key + soft cool-white rim
    this.hemiLight.color.setHex(0x38bdf8);
    this.hemiLight.groundColor.setHex(0x0f172a);
    this.hemiLight.intensity = 0.65;
    this.dirLight.color.setHex(0xffe4b5);
    this.dirLight.intensity = 1.4;
    this.dirLight.position.set(-9, 22, 18);
    this.rimDirLight.color.setHex(0xcbd5e1);
    this.rimDirLight.intensity = 0.65;
    this.rimDirLight.position.set(12, 9, -22);
    this.wetReflectLight.color.setHex(0x64748b);
    this.wetReflectLight.intensity = 0.1;

    if (this.roadRibbon.mesh.material !== this.wetRoadMat) {
      this.roadRibbon.mesh.material = this.wetRoadMat;
    }
    this.wetRoadMat.color.setHex(0x111827);
    this.concreteWallMat.color.setHex(0x222c3c);
    this.railMat.color.setHex(0x526076);

    this.towerBodyMats[0].color.setHex(0x94a3b8);
    this.towerBodyMats[1].color.setHex(0x7c8ea8);
    this.towerBodyMats[2].color.setHex(0x6b7f9c);
    this.towerBodyMats[3].color.setHex(0x8799b4);
    this.windowPrimaryMat.color.setHex(0x38bdf8);
    this.windowSecondaryMat.color.setHex(0xf59e0b);
    this.windowAccentMat.color.setHex(0xbae6fd);
    this.lampPoleMat.color.setHex(0x263244);
    this.lampGlowMat.emissive.setHex(0xe0f2fe);
    this.lampGlowAmberMat.emissive.setHex(0xfbbf24);
    this.lampHaloMat.color.setHex(0xbae6fd);
    this.lampHaloAmberMat.color.setHex(0xfbbf24);
    this.overheadPoolLightA.color.setHex(0xbae6fd);
    this.overheadPoolLightB.color.setHex(0xfbbf24);

    // Sync vehicle anime Fresnel rim shader with cool cyan-blue night stage lighting
    this.playerRimUniforms.uRimColor.value.setHex(0x38bdf8);
    this.playerRimUniforms.uRimStrength.value = 0.34;
    this.npcRimUniforms.uRimColor.value.setHex(0x38bdf8);
    this.npcRimUniforms.uRimStrength.value = 0.28;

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
        this.scene.background.setHex(NIGHT_BG_HEX);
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

    const worldX = p.roadOffsetX * LAT_PX_TO_WORLD;
    const jumpHeight = Math.max(0, p.jumpZ * 0.085);
    this.playerRoot.position.set(worldX, jumpHeight, 0);

    if (p.invulnTimer > 0 && p.crashTimer <= 0) {
      this.playerRoot.visible = Math.floor(state.animTime * 18) % 2 === 0;
    } else {
      this.playerRoot.visible = true;
    }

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

    // 1. Suspension kinematics on chassisGroup (exponential smoothing 1 - exp(-k * dt))
    const targetRoll = THREE.MathUtils.clamp(-steerInput * 0.09, -0.09, 0.09);
    const brakeInput = p.isBraking ? 1 : p.isDecelerating ? 0.35 : 0;
    const throttleOrNitro = p.nosActive
      ? 1
      : !p.isBraking && !p.isDecelerating && state.phase === 'playing' && p.speedKmh > 10
        ? THREE.MathUtils.clamp(0.45 + p.rpm * 0.55, 0, 1)
        : 0;
    const targetPitch = throttleOrNitro * 0.035 - brakeInput * 0.04;

    const maxTotalYawDeg = PLAYER_YAW_MAX_DEG + PLAYER_YAW_DRIFT_EXTRA_DEG;
    const targetYawDeg = THREE.MathUtils.clamp(
      steerInput * PLAYER_YAW_MAX_DEG +
        driftIntensity * driftSign * PLAYER_YAW_DRIFT_EXTRA_DEG,
      -maxTotalYawDeg,
      maxTotalYawDeg
    );
    const targetYawRad = -THREE.MathUtils.degToRad(targetYawDeg);

    const rollAlpha = 1 - Math.exp(-11 * dt);
    const pitchAlpha = 1 - Math.exp(-10 * dt);
    const yawAlpha = 1 - Math.exp(-dt / PLAYER_YAW_SMOOTH_TAU);
    this.smoothBodyRoll += (targetRoll - this.smoothBodyRoll) * rollAlpha;
    this.smoothBodyPitch += (targetPitch - this.smoothBodyPitch) * pitchAlpha;
    this.smoothBodyYaw += (targetYawRad - this.smoothBodyYaw) * yawAlpha;
    if (targetYawRad === 0 && Math.abs(this.smoothBodyYaw) < 1e-4) {
      this.smoothBodyYaw = 0;
    }

    const crashSpin = p.crashTimer > 0 ? p.crashTimer * 9.5 : 0;
    this.playerRoot.rotation.set(
      this.spinePitch[PLAYER_SPINE_IDX] * 0.5,
      this.smoothBodyYaw + crashSpin,
      p.airborneRollAngle || 0
    );
    this.chassisGroup.rotation.set(this.smoothBodyPitch, 0, this.smoothBodyRoll);

    // High-speed (> 220 km/h) micro-oscillation along local Y (strictly <= 0.005)
    const highSpeedNorm =
      state.phase === 'playing' && p.speedKmh > 220
        ? THREE.MathUtils.clamp((p.speedKmh - 220) / 140, 0.25, 1)
        : 0;
    const targetVibY =
      highSpeedNorm > 0
        ? (Math.sin(state.animTime * 46) * 0.65 + Math.cos(state.animTime * 73) * 0.35) *
          (0.0048 * highSpeedNorm)
        : 0;
    const vibAlpha = 1 - Math.exp(-18 * dt);
    this.smoothChassisVibY += (targetVibY - this.smoothChassisVibY) * vibAlpha;
    this.chassisGroup.position.y = THREE.MathUtils.clamp(this.smoothChassisVibY, -0.005, 0.005);

    const shadowScale = Math.max(0.45, 1 - jumpHeight * 0.09);
    this.playerShadowMesh.position.y = -jumpHeight + 0.01;
    this.playerShadowMesh.scale.set(2.2 * shadowScale, 1, 4.5 * shadowScale);
    this.playerShadowMat.opacity = Math.max(0.24, 0.62 - jumpHeight * 0.06);

    const showHeadlights = state.phase !== 'garage' && p.crashTimer <= 0 && jumpHeight < 0.45;
    this.playerHeadlightGroup.visible = showHeadlights;
    if (showHeadlights) {
      const inTunnelNow = state.isTunnel || this.isDistInTunnel(state.distanceMeters, state);
      this.playerHeadlightMat.opacity = inTunnelNow ? 0.42 : 0.36;
    }

    // 2. Front steering (FL/FR up to ±0.45 rad with drift counter-steer) & 4-wheel speed-synced rolling
    const speedMps = p.speedKmh / 3.6;
    const wheelRadius =
      this.hasPlayerGlb && this.playerGlbWheelSpinPivots.length > 0
        ? this.playerGlbWheelRadius
        : 0.37;
    this.wheelSpinRad = (this.wheelSpinRad + (speedMps / wheelRadius) * dt) % (Math.PI * 2);

    const targetFrontSteerRad = THREE.MathUtils.clamp(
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

    if (this.hasPlayerGlb) {
      // Keep legacy procedural brake plane permanently hidden; drive integrated emissive glow on GLB taillights
      this.playerBrakeHaloMesh.visible = false;
      this.playerBrakeHaloMat.opacity = 0;
      const brakeCount = this.playerGlbBrakeMats.length;
      if (p.isBraking) {
        const brakeIntensity = 3.35 + Math.sin(state.animTime * 28) * 0.25;
        for (let i = 0; i < brakeCount; i++) {
          const entry = this.playerGlbBrakeMats[i];
          entry.mat.emissive.setHex(0xff4a5c);
          entry.mat.emissiveIntensity = Math.max(entry.baseIntensity, brakeIntensity);
        }
      } else if (p.isDecelerating) {
        for (let i = 0; i < brakeCount; i++) {
          const entry = this.playerGlbBrakeMats[i];
          entry.mat.emissive.setHex(0xff3b52);
          entry.mat.emissiveIntensity = Math.max(entry.baseIntensity, 1.65);
        }
      } else {
        for (let i = 0; i < brakeCount; i++) {
          const entry = this.playerGlbBrakeMats[i];
          entry.mat.emissive.setHex(entry.baseEmissiveHex);
          entry.mat.emissiveIntensity = Math.min(entry.baseIntensity, 0.85);
        }
      }
    } else if (p.isBraking) {
      this.playerTaillightMat.emissive.setHex(0xff4a5c);
      this.playerTaillightMat.emissiveIntensity = 3.4;
      this.playerBrakeHaloMat.opacity = 0.72 + Math.sin(state.animTime * 34) * 0.12;
      this.playerBrakeHaloMesh.visible = true;
    } else if (p.isDecelerating) {
      this.playerTaillightMat.emissive.setHex(0xff3b52);
      this.playerTaillightMat.emissiveIntensity = 1.8;
      this.playerBrakeHaloMat.opacity = 0.34;
      this.playerBrakeHaloMesh.visible = true;
    } else {
      this.playerTaillightMat.emissive.setHex(0x991b1b);
      this.playerTaillightMat.emissiveIntensity = 0.65;
      this.playerBrakeHaloMat.opacity = 0;
      this.playerBrakeHaloMesh.visible = false;
    }

    const showFlames = p.nosActive || p.shiftFlameTimer > 0;
    this.playerNitroGroup.visible = showFlames;
    if (showFlames) {
      const oscA = 1 + 0.15 * Math.sin(state.animTime * 74);
      const oscB = 1 + 0.15 * Math.cos(state.animTime * 92 + 0.7);
      const baseLen = p.nosActive ? 0.84 : 0.55;
      const wScale = p.nosActive ? 0.82 : 0.68;
      const lenOuter = Math.min(0.98, baseLen * oscA);
      const lenMid = Math.min(0.98, baseLen * oscB);
      this.playerNitroOuterMat.opacity = p.nosActive
        ? 0.36 + 0.06 * Math.sin(state.animTime * 64)
        : 0.28;
      this.playerNitroMidMat.opacity = p.nosActive
        ? 0.42 + 0.06 * Math.cos(state.animTime * 78)
        : 0.34;
      for (let i = 0; i < this.playerNitroOuterMeshes.length; i++) {
        this.playerNitroOuterMeshes[i].scale.set(wScale * oscA, wScale * oscA, lenOuter);
        this.playerNitroMidMeshes[i].scale.set(wScale * oscB, wScale * oscB, lenMid);
        this.playerNitroInnerMeshes[i].scale.set(wScale * oscB, wScale * oscB, lenMid);
      }
    }

    // Soft asphalt reflection directly behind player taillights & Nitro flames (zero allocs)
    const tailReflectScale = state.isTunnel ? 0.95 : 1.0;
    this.playerTailReflectLight.position.set(
      worldX,
      (p.nosActive ? 0.38 : 0.72) + jumpHeight * 0.5,
      2.55
    );
    if (p.nosActive) {
      this.playerTailReflectLight.color.setHex(0x38bdf8);
      this.playerTailReflectLight.intensity = (p.isBraking ? 4.0 : 2.4) * tailReflectScale;
    } else if (p.isBraking) {
      this.playerTailReflectLight.color.setHex(0xff2b48);
      this.playerTailReflectLight.intensity = 9.5 * tailReflectScale;
    } else if (p.isDecelerating) {
      this.playerTailReflectLight.color.setHex(0xef4444);
      this.playerTailReflectLight.intensity = 4.8 * tailReflectScale;
    } else {
      this.playerTailReflectLight.color.setHex(0xdc2626);
      this.playerTailReflectLight.intensity = 2.4 * tailReflectScale;
    }

    if (
      state.phase !== 'garage' &&
      p.crashTimer <= 0 &&
      jumpHeight < 0.4 &&
      this.wetReflectCount < WET_REFLECTION_POOL
    ) {
      const spRear = this.sampleSpineAtZ(-0.2);
      SCRATCH_EULER.set(spRear.pitch * 0.65, -spRear.heading, 0, 'YXZ');
      SCRATCH_QUAT.setFromEuler(SCRATCH_EULER);
      SCRATCH_V3_A.set(worldX, 0.014, 3.8);
      SCRATCH_V3_B.set(p.isBraking ? 1.85 : 1.45, 1, p.nosActive ? 5.6 : p.isBraking ? 4.8 : 3.4);
      SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
      this.wetReflectionStrips.setMatrixAt(this.wetReflectCount, SCRATCH_MAT4);
      SCRATCH_COLOR_A.setHex(p.nosActive ? 0x38bdf8 : p.isBraking ? 0xff2b48 : 0xb91c1c);
      this.wetReflectionStrips.setColorAt(this.wetReflectCount, SCRATCH_COLOR_A);
      this.wetReflectCount++;
    }

    // Update Auto Modellista Fresnel Nitro rim boost (max 0.5 on Nitro flash, smooth 0.4s decay) & GPU speed/nitro screen ShaderPass (zero allocations)
    if (p.neonHex && p.neonHex !== this.lastPlayerNeonHex) {
      this.lastPlayerNeonHex = p.neonHex;
      this.playerRimUniforms.uNitroRimColor.value.set(p.neonHex);
    }
    const nitroRimFlashActive = state.phase === 'playing' && (p.nosActive || p.shiftFlameTimer > 0);
    if (nitroRimFlashActive) {
      this.nitroRimFlashProgress = Math.min(1, this.nitroRimFlashProgress + dt / 0.08);
    } else {
      this.nitroRimFlashProgress = Math.max(0, this.nitroRimFlashProgress - dt / 0.4);
    }
    const rimFlashSmooth =
      this.nitroRimFlashProgress *
      this.nitroRimFlashProgress *
      (3 - 2 * this.nitroRimFlashProgress);
    this.playerRimUniforms.uNitroRimBoost.value = rimFlashSmooth;

    const postActiveCondition = state.phase === 'playing' && (p.speedKmh >= 300 || p.nosActive);
    if (postActiveCondition) {
      this.speedPostFade = Math.min(1, this.speedPostFade + dt / 0.3);
    } else {
      this.speedPostFade = Math.max(0, this.speedPostFade - dt / 0.3);
    }

    const over300 =
      state.phase === 'playing' && p.speedKmh >= 300
        ? THREE.MathUtils.clamp(
            0.35 + 0.65 * ((p.speedKmh - 300) / Math.max(40, p.maxSpeedKmh - 300)),
            0,
            1
          )
        : 0;
    const nitroPostTarget = state.phase === 'playing' && p.nosActive ? 1 : 0;
    this.smoothedSpeedPostLevel = THREE.MathUtils.damp(this.smoothedSpeedPostLevel, over300, 9.0, dt);
    this.smoothedNitroPostLevel = THREE.MathUtils.damp(
      this.smoothedNitroPostLevel,
      nitroPostTarget,
      11.0,
      dt
    );

    if (this.speedPostFade <= 0) {
      this.speedPostPass.enabled = false;
    } else {
      const fadeSmooth =
        this.speedPostFade * this.speedPostFade * (3 - 2 * this.speedPostFade);
      const effectMix = Math.max(this.smoothedSpeedPostLevel, this.smoothedNitroPostLevel);
      const combinedStrength = Math.max(effectMix, postActiveCondition ? 0.35 : effectMix) * fadeSmooth;
      this.speedPostPass.enabled = true;
      this.speedPostPass.uniforms.uChromaticPx.value = Math.min(1.2, combinedStrength * 1.2);
      this.speedPostPass.uniforms.uVignetteAmount.value = Math.min(0.25, combinedStrength * 0.25);
      SCRATCH_COLOR_A.setHex(0x0f172a);
      SCRATCH_COLOR_B.setHex(0x0c4a6e);
      (this.speedPostPass.uniforms.uVignetteTint.value as THREE.Color)
        .copy(SCRATCH_COLOR_A)
        .lerp(SCRATCH_COLOR_B, this.smoothedNitroPostLevel * 0.75);
    }

    // 3D PULSO (Jammer EMP) expanding cyan shockwave ring centered on player car
    if (state.jammerWaveActive && state.jammerWaveRadiusMeters > 0.2) {
      this.jammerRingGroup.visible = true;
      this.jammerRingGroup.position.set(worldX, 0.24, 0);
      const r = state.jammerWaveRadiusMeters;
      this.jammerRingGroup.scale.set(r, 1, r);
      const fade = Math.max(0, 1 - state.jammerWaveProgress);
      this.jammerRingOuterMat.opacity = 0.85 * fade;
      this.jammerRingInnerMat.opacity = 0.95 * fade;
    } else {
      this.jammerRingGroup.visible = false;
    }

    // Stage 3: Anime Speed Lines strictly along outer left & right screen margins (>70% max speed, max 10)
    const speedRatio = p.maxSpeedKmh > 0 ? p.speedKmh / p.maxSpeedKmh : 0;
    const speedFactor = THREE.MathUtils.clamp((speedRatio - 0.7) / 0.3, 0, 1);
    const showLines = state.phase === 'playing' && speedRatio > 0.7;
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const aspect = this.camera.aspect > 0 ? this.camera.aspect : 9 / 16;

    this.speedLinesGroup.visible = showLines;
    if (showLines) {
      const intensity = p.nosActive ? Math.max(0.55, speedFactor) : speedFactor;
      const activeLineCount = Math.min(
        SPEED_LINE_3D_COUNT,
        Math.max(2, Math.round(SPEED_LINE_3D_COUNT * (0.35 + intensity * 0.65)))
      );
      this.speedLineMat.opacity = Math.min(
        0.35,
        p.nosActive ? 0.35 : 0.1 + speedFactor * 0.25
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
        // Depth-proportional camera-space margins: strictly outer left/right edges, never over the car
        const zCycle = -15.5 + ((state.animTime * lineSpeed + i * 2.17) % 10.7);
        const distZ = -zCycle;
        const halfH = distZ * tanHalfFov;
        const halfW = halfH * aspect;
        const edgeX = side * halfW * (0.88 + (i % 4) * 0.032);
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

  // ==================== CENTERED 9:16 VERTICAL CHASE CAMERA ====================

  private updateCamera(state: Renderer3DFrameState): void {
    const dt = Math.max(0.001, Math.min(0.05, state.dt));
    const p = state.player;
    const camIn = state.camera;

    if (state.phase === 'garage') {
      this.garageOrbitAngle += dt * 0.55;
      const radius = 6.6;
      const targetCamX = this.playerRoot.position.x + Math.sin(this.garageOrbitAngle) * radius;
      const targetCamZ = Math.cos(this.garageOrbitAngle) * radius;
      const targetCamY = 2.55;

      this.camSmoothedX = THREE.MathUtils.damp(this.camSmoothedX, targetCamX, 5, dt);
      this.camSmoothedY = THREE.MathUtils.damp(this.camSmoothedY, targetCamY, 5, dt);
      this.camSmoothedZ = THREE.MathUtils.damp(this.camSmoothedZ, targetCamZ, 5, dt);
      this.camSmoothedFov = THREE.MathUtils.damp(this.camSmoothedFov, 46, 5, dt);

      this.camera.fov = this.camSmoothedFov;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(this.camSmoothedX, this.camSmoothedY, this.camSmoothedZ);
      this.camera.lookAt(this.playerRoot.position.x, 0.9, 0);
      this.skyGroup.position.set(this.camSmoothedX, this.camSmoothedY, this.camSmoothedZ);
      return;
    }

    const playerWorldX = p.roadOffsetX * LAT_PX_TO_WORLD;
    const speedRatio = Math.max(0, Math.min(1.25, p.speedKmh / Math.max(180, p.maxSpeedKmh)));

    // 9:16 centered chase framing:
    // - Horizontal axis strictly locked to playerWorldX so the car stays dead-center between
    //   ESQ/DIR (left) and FREIO/GÁS (right) touch controls in every lane & curve.
    // - Height/distance & ~13.2° downward pitch place the car's full rear, tires, and exhausts
    //   cleanly above the bottom speedometer bar (~34% up from bottom), while the entire upper
    //   third displays upcoming curves, crests, and descents unobstructed.
    const isTitle = state.phase === 'title';
    const baseZ = isTitle ? 10.2 : 11.2;
    const baseY = isTitle ? 3.35 : 3.65;
    const baseFov = isTitle ? 58 : 62;

    const nitroPullZ = p.nosActive ? 1.45 : 0;
    const nitroLiftY = p.nosActive ? 0.18 : 0;
    const nitroFov = p.nosActive ? 5.2 : 0;

    const brakePushZ = p.isBraking ? -0.95 : p.isDecelerating ? -0.28 : 0;
    const brakeDipY = p.isBraking ? -0.14 : 0;

    const speedPullZ = speedRatio * 0.45;
    const highSpeedFovRatio = THREE.MathUtils.clamp(
      (p.speedKmh - 110) / Math.max(90, p.maxSpeedKmh - 110),
      0,
      1
    );
    const speedFov = highSpeedFovRatio * 6.8;

    const titleSwayX = isTitle ? Math.sin(state.animTime * 0.65) * 0.65 : 0;
    const isDriftingCam =
      state.vfx.isDrifting || state.vfx.skidDir !== 0 || Math.abs(p.driftAngle) > 0.08;
    const targetLag = isTitle
      ? 0
      : THREE.MathUtils.clamp(
          -p.driftAngle * 0.72 - camIn.currentCurvature * 0.24 - (p.vx / 260) * 0.22,
          -0.45,
          0.45
        );
    const lagAlpha = 1 - Math.exp(-(isDriftingCam ? 5.5 : 8.5) * dt);
    this.camLateralLag += (targetLag - this.camLateralLag) * lagAlpha;

    const targetCamX = playerWorldX + titleSwayX + this.camLateralLag;
    const targetCamY = baseY + nitroLiftY + brakeDipY + Math.max(0, p.jumpZ * 0.025);
    const targetCamZ = baseZ + speedPullZ + nitroPullZ + brakePushZ;
    const targetFov = isTitle
      ? THREE.MathUtils.clamp(baseFov + speedFov * 0.5, 56, 66)
      : THREE.MathUtils.clamp(baseFov + speedFov + nitroFov, 62, 74);

    // Subtle lateral lag during curves/drift while keeping the car cleanly framed in 9:16
    const camXRate = isTitle ? 8 : isDriftingCam ? 13 : 20;
    this.camSmoothedX = THREE.MathUtils.damp(this.camSmoothedX, targetCamX, camXRate, dt);
    this.camSmoothedY = THREE.MathUtils.damp(this.camSmoothedY, targetCamY, 8.0, dt);
    this.camSmoothedZ = THREE.MathUtils.damp(this.camSmoothedZ, targetCamZ, 7.0, dt);
    this.camSmoothedFov = THREE.MathUtils.damp(this.camSmoothedFov, targetFov, 6.8, dt);

    const traumaSq = camIn.shakeTrauma * camIn.shakeTrauma;
    const impactAmp = Math.min(0.55, traumaSq * 0.48);
    const curbAmp = camIn.onCurb && p.speedKmh > 60 ? 0.055 : 0;
    const shakeX =
      Math.sin(state.animTime * 79) * impactAmp +
      camIn.shakeDirX * impactAmp * 0.35 +
      camIn.explosionShakeX * 0.035 +
      Math.sin(state.animTime * 95) * curbAmp;
    const shakeY =
      Math.cos(state.animTime * 91) * impactAmp * 0.75 +
      camIn.shakeDirY * impactAmp * 0.3 +
      camIn.explosionShakeY * 0.035 +
      Math.cos(state.animTime * 112) * curbAmp;

    // Look ahead straight along the player's horizontal center plane while tracking hill elevation
    const lookZ = -34;
    const lookSpine = this.sampleSpineAtZ(lookZ);
    const lookDist = this.camSmoothedZ - lookZ;
    const basePitchTan = isTitle ? 0.21 : 0.234; // ~13.2 deg downward tilt lifts player cleanly above speedometer
    const targetLookY = this.camSmoothedY - lookDist * basePitchTan + lookSpine.y * 0.26;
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
    this.camera.lookAt(this.camSmoothedX - this.camLateralLag * 0.28, this.camLookY, lookZ);

    this.skyGroup.position.set(this.camSmoothedX, this.camSmoothedY, this.camSmoothedZ);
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
    const latWorld = smoothed.roadOffsetX * LAT_PX_TO_WORLD;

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

    let nearestAheadDist = 999;
    let nearestAheadOffsetX = 0;
    let nearestAheadBraking = false;
    let nearestAheadNemesis = false;

    for (let i = 0; i < count; i++) {
      const v = state.vehicles[i];
      if (!v.active || v.wrecked || v.aheadMeters < -15 || v.aheadMeters > 235) {
        continue;
      }

      if (v.aheadMeters >= 3.5 && v.aheadMeters <= 58 && v.aheadMeters < nearestAheadDist) {
        nearestAheadDist = v.aheadMeters;
        nearestAheadOffsetX = v.roadOffsetX;
        nearestAheadBraking = v.isBraking;
        nearestAheadNemesis = v.category === 'nemesis';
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
        rig.underglowMat.opacity = 0.65 + neonPulse * 0.3;
        rig.taillightMat.emissive.setHex(v.isBraking ? 0xff4a5c : 0xff3b52);
        rig.taillightMat.emissiveIntensity = v.isBraking ? 3.6 : 2.3 + neonPulse * 0.4;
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

        rig.taillightMat.emissive.setHex(v.isBraking ? 0xff4a5c : 0xb91c1c);
        rig.taillightMat.emissiveIntensity = v.isBraking ? 3.4 : 0.95;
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

        rig.taillightMat.emissive.setHex(v.isBraking ? 0xff4a5c : 0x991b1b);
        rig.taillightMat.emissiveIntensity = v.isBraking ? 3.3 : 0.65;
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
        if (truckIdx >= TRUCK_POOL_SIZE) continue;
        const rig = this.truckPool[truckIdx++];
        rig.root.visible = true;
        this.applyVehiclePoseAndMotion(rig.root, rig.bodyPivot, v, state.animTime, dt, truckIdx, false);

        const isBus = v.category === 'bus';
        const isTanker = !isBus && (v.category === 'fuel_car' || v.primaryHex === '#ef4444');
        const useTruckGlb = this.hasTrafficTruckGlb && !isBus && !isTanker;
        rig.glbGroup.visible = useTruckGlb;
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

        rig.taillightMat.emissive.setHex(v.isBraking ? 0xff4a5c : 0x991b1b);
        rig.taillightMat.emissiveIntensity = v.isBraking ? 3.3 : 0.65;
        rig.brakeHaloMesh.visible = v.isBraking;
        if (v.isBraking) {
          rig.brakeHaloMat.opacity = 0.74;
        }

        const sigLeftOn = v.signalDir < 0 && amberBlinkOn;
        const sigRightOn = v.signalDir > 0 && amberBlinkOn;
        rig.signalLeftMat.color.setHex(sigLeftOn ? 0xfbbf24 : 0x451a03);
        rig.signalRightMat.color.setHex(sigRightOn ? 0xfbbf24 : 0x451a03);
        rig.signalLeftHalo.visible = sigLeftOn;
        rig.signalRightHalo.visible = sigRightOn;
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
      rig.policeLiveryGroup.visible = isPolice && !usePoliceGlb;
      rig.trunkMesh.visible = isSedan;
      const trunkDx = rig.root.position.x - this.camera.position.x;
      const trunkDy = rig.root.position.y - this.camera.position.y;
      const trunkDz = rig.root.position.z - this.camera.position.z;
      rig.trunkOutline.visible =
        isSedan && trunkDx * trunkDx + trunkDy * trunkDy + trunkDz * trunkDz <= OUTLINE_MAX_DIST_SQ;
      rig.cabinGroup.scale.set(1, isSedan ? 0.96 : 1.06, isSedan ? 0.94 : 1.08);
      rig.cabinGroup.position.z = isSedan ? -0.06 : 0.14;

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
        rig.sirenRedMat.emissive.setHex(flashA ? 0xff4a5c : 0x7f1d1d);
        rig.sirenRedMat.emissiveIntensity = flashA ? 3.4 : 0.25;
        rig.sirenBlueMat.emissive.setHex(flashA ? 0x1e3a8a : 0x4cc9ff);
        rig.sirenBlueMat.emissiveIntensity = flashA ? 0.25 : 2.6;
      }

      rig.taillightMat.emissive.setHex(v.isBraking ? 0xff4a5c : 0x991b1b);
      rig.taillightMat.emissiveIntensity = v.isBraking ? 3.3 : 0.65;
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
      // Append wet asphalt red taillight reflection streak behind nearby vehicles (zero allocs)
      if (v.aheadMeters >= 2.0 && v.aheadMeters <= 115 && this.wetReflectCount < WET_REFLECTION_POOL) {
        const spRef = this.sampleSpineAtZ(-Math.max(0.5, v.aheadMeters - 3.6));
        const latRef = v.roadOffsetX * LAT_PX_TO_WORLD;
        SCRATCH_EULER.set(spRef.pitch * 0.65, -spRef.heading, 0, 'YXZ');
        SCRATCH_QUAT.setFromEuler(SCRATCH_EULER);
        SCRATCH_V3_A.set(
          spRef.x + spRef.rightX * latRef,
          spRef.y + 0.014,
          spRef.z + spRef.rightZ * latRef
        );
        SCRATCH_V3_B.set(v.isBraking ? 1.7 : 1.3, 1, v.isBraking ? 4.8 : 3.2);
        SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
        this.wetReflectionStrips.setMatrixAt(this.wetReflectCount, SCRATCH_MAT4);
        SCRATCH_COLOR_A.setHex(v.isBraking ? 0xff2b48 : 0xb91c1c);
        this.wetReflectionStrips.setColorAt(this.wetReflectCount, SCRATCH_COLOR_A);
        this.wetReflectCount++;
      }
    }

    // Nearest ahead vehicle taillight/brake reflection onto asphalt (zero allocs)
    if (nearestAheadDist < 999) {
      const sp = this.sampleSpineAtZ(-Math.max(1.5, nearestAheadDist - 2.3));
      const latWorld = nearestAheadOffsetX * LAT_PX_TO_WORLD;
      this.aheadTailReflectLight.position.set(
        sp.x + sp.rightX * latWorld,
        sp.y + 0.74,
        sp.z + sp.rightZ * latWorld
      );
      this.aheadTailReflectLight.color.setHex(nearestAheadNemesis ? 0xff1e3c : 0xff2b48);
      this.aheadTailReflectLight.intensity =
        nearestAheadBraking ? 11.5 : nearestAheadNemesis ? 8.0 : 3.8;
    } else {
      this.aheadTailReflectLight.intensity = 0;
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
      if (!h.active || h.aheadMeters < -12 || h.aheadMeters > 220) {
        slot.root.visible = false;
        continue;
      }

      slot.root.visible = true;
      const sp = this.sampleSpineAtZ(-h.aheadMeters);
      const latWorld = h.roadOffsetX * LAT_PX_TO_WORLD;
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
    const segBase = Math.floor(scrollDist / TUNNEL_SEGMENT_LEN) - 1;
    let anyVisible = false;

    for (let i = 0; i < TUNNEL_SEGMENT_POOL; i++) {
      const rig = this.tunnelSegmentPool[i];
      const distMeters = (segBase + i) * TUNNEL_SEGMENT_LEN + TUNNEL_SEGMENT_LEN * 0.5;
      const ahead = distMeters - scrollDist;
      if (ahead < -16 || ahead > 232 || !this.isDistInTunnel(distMeters, state)) {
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
    const showExterior = !state.isTunnel;
    this.urbanSceneryGroup.visible = showExterior;
    this.lowerCityPlane.visible = showExterior;
    this.distantSkylineMesh.visible = showExterior;
    this.lowerTrafficMesh.visible = showExterior;
    this.crossTrafficMesh.visible = showExterior;

    this.updateTunnelSegments(state);

    const scrollDist = state.distanceMeters;
    if (!showExterior) {
      const tunSpacing = 28;
      const tunBase = Math.floor(scrollDist / tunSpacing);
      const aheadA = (tunBase + 1) * tunSpacing - scrollDist;
      const aheadB = (tunBase + 2) * tunSpacing - scrollDist;
      const spA = this.sampleSpineAtZ(-aheadA);
      this.overheadPoolLightA.color.setHex(0xf59e0b);
      this.overheadPoolLightA.position.set(spA.x, spA.y + 5.8, spA.z);
      this.overheadPoolLightA.intensity = 18;
      const spB = this.sampleSpineAtZ(-aheadB);
      this.overheadPoolLightB.color.setHex(0xbae6fd);
      this.overheadPoolLightB.position.set(spB.x, spB.y + 5.8, spB.z);
      this.overheadPoolLightB.intensity = 16;
      return;
    }

    const dt = Math.max(0.001, Math.min(0.05, state.dt));
    const playerSpeedMps = state.phase === 'playing' ? state.player.speedKmh / 3.6 : 18;

    // Blinking red rooftop aviation warning beacons across Shuto Expressway skyscrapers (zero allocs)
    const beaconPulse = 0.2 + 2.35 * Math.pow(Math.max(0, Math.sin(state.animTime * 3.8)), 2.0);
    this.rooftopBeaconMat.emissiveIntensity = beaconPulse;

    // 0. Deep Lower City Plane (y = -22) UV scroll & moving lower-avenue traffic lights
    this.lowerCityPlane.position.set(this.spineX[PLAYER_SPINE_IDX], LOWER_CITY_Y, -90);
    this.lowerCityGridTex.offset.y = -((scrollDist * 0.014) % 1);
    SCRATCH_QUAT.identity();
    SCRATCH_V3_B.set(1, 1, 1);
    for (let i = 0; i < LOWER_TRAFFIC_LIGHT_COUNT; i++) {
      let z = this.lowerTrafficZ[i] + (playerSpeedMps * 0.62 + this.lowerTrafficSpeed[i]) * dt;
      if (z > 24) z -= 255;
      if (z < -235) z += 255;
      this.lowerTrafficZ[i] = z;
      SCRATCH_V3_A.set(this.lowerTrafficX[i], LOWER_CITY_Y + 0.35, z);
      SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
      this.lowerTrafficMesh.setMatrixAt(i, SCRATCH_MAT4);
    }
    this.lowerTrafficMesh.instanceMatrix.needsUpdate = true;

    // 0B. Secondary Multi-Level Crossing Viaducts + continuous sliding red/white distant traffic lights
    const crossSpacing = 92;
    const crossBase = Math.floor(scrollDist / crossSpacing);
    let crossLightPtr = 0;
    const lightsPerCross = Math.floor(CROSS_VIADUCT_LIGHT_COUNT / CROSS_VIADUCT_POOL);
    for (let i = 0; i < CROSS_VIADUCT_POOL; i++) {
      const rig = this.crossViaductPool[i];
      const distMeters = (crossBase + i) * crossSpacing + 46;
      const ahead = distMeters - scrollDist;
      if (ahead < -32 || ahead > 224) {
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

    // 1. Flanking Scenery: Staggered Multi-Depth Shuto Expressway C1 Metropolitan Towers (grounded at LOWER_CITY_Y)
    for (let i = 0; i < MOUNTAIN_CLIFF_POOL; i++) {
      this.mountainCliffPool[i].visible = false;
    }
    const bldgSpacing = 16.5;
    const bldgBase = Math.floor(scrollDist / bldgSpacing);
    for (let i = 0; i < URBAN_BUILDING_POOL; i++) {
      const g = this.urbanBuildingPool[i];
      const row = Math.floor(i / 2);
      const side = i % 2 === 0 ? -1 : 1;
      const worldIdx = bldgBase + row;
      const distMeters = worldIdx * bldgSpacing + (side > 0 ? 8 : 0);
      const ahead = distMeters - scrollDist;
      if (ahead < -20 || ahead > 238 || this.isDistInTunnel(distMeters, state)) {
        g.visible = false;
        continue;
      }
      const sp = this.sampleSpineAtZ(-ahead);
      const depthTier = row % 3;
      const tierOffset = depthTier === 0 ? 10.0 : depthTier === 1 ? 21.5 : 34.0;
      const lat = sp.halfW + CURB_WIDTH + RAIL_OFFSET + tierOffset + ((worldIdx * 7 + i) % 4) * 2.4;
      g.visible = true;
      g.position.set(sp.x + side * sp.rightX * lat, sp.y - 0.4, sp.z + side * sp.rightZ * lat);
      g.rotation.set(0, -sp.heading, 0);
    }

    // 1B. Deep Distant Urban Skyline Instanced Layer (far ±X background towers seated at LOWER_CITY_Y = -22)
    const skySpacing = 14.0;
    const skyBase = Math.floor(scrollDist / skySpacing);
    let skyCount = 0;
    for (let i = 0; i < DISTANT_SKYLINE_COUNT; i++) {
      const worldIdx = skyBase + Math.floor(i / 2);
      const distMeters = worldIdx * skySpacing + (i % 2 === 0 ? 3 : 9);
      const ahead = distMeters - scrollDist;
      if (ahead < -25 || ahead > 242 || this.isDistInTunnel(distMeters, state)) continue;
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

    let poolAheadA = 999;
    let poolAheadB = 999;
    let poolAmberA = false;
    let poolAmberB = false;

    // 2. Overhead Highway Gantries spanning periodically across all 3 lanes
    const gantrySpacing = 74;
    const gantryBase = Math.floor(scrollDist / gantrySpacing);
    for (let i = 0; i < URBAN_GANTRY_POOL; i++) {
      const g = this.urbanGantryPool[i];
      const distMeters = (gantryBase + i) * gantrySpacing + 28;
      const ahead = distMeters - scrollDist;
      if (ahead < -14 || ahead > 232 || this.isDistInTunnel(distMeters, state)) {
        g.visible = false;
        continue;
      }
      const sp = this.sampleSpineAtZ(-ahead);
      g.visible = true;
      g.position.set(sp.x, sp.y - 0.06, sp.z);
      g.rotation.set(0, -sp.heading, 0);
      if (ahead >= -2 && ahead <= 60) {
        if (ahead < poolAheadA) {
          poolAheadB = poolAheadA;
          poolAmberB = poolAmberA;
          poolAheadA = ahead;
          poolAmberA = false;
        } else if (ahead < poolAheadB) {
          poolAheadB = ahead;
          poolAmberB = false;
        }
      }
    }

    // 3. Angled Metallic Urban Streetlights + Wet Asphalt Reflection Streaks under each luminaire
    const lampSpacing = 24;
    const lampBase = Math.floor(scrollDist / lampSpacing);
    for (let i = 0; i < URBAN_LAMP_POOL; i++) {
      const g = this.urbanLampPool[i];
      const row = Math.floor(i / 2);
      const side = i % 2 === 0 ? -1 : 1;
      const distMeters = (lampBase + row) * lampSpacing + 8;
      const ahead = distMeters - scrollDist;
      if (ahead < -12 || ahead > 224 || this.isDistInTunnel(distMeters, state)) {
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

      // Longitudinal wet-asphalt reflection strip beneath the lamp arm over the outer lane (y = +0.014)
      if (ahead >= -6 && ahead <= 175 && this.wetReflectCount < WET_REFLECTION_POOL) {
        const reflLat = Math.max(0, sp.halfW - 1.35);
        SCRATCH_EULER.set(sp.pitch * 0.65, -sp.heading, 0, 'YXZ');
        SCRATCH_QUAT.setFromEuler(SCRATCH_EULER);
        SCRATCH_V3_A.set(
          sp.x + side * sp.rightX * reflLat,
          sp.y + 0.014,
          sp.z + side * sp.rightZ * reflLat
        );
        SCRATCH_V3_B.set(2.05, 1, 10.5);
        SCRATCH_MAT4.compose(SCRATCH_V3_A, SCRATCH_QUAT, SCRATCH_V3_B);
        this.wetReflectionStrips.setMatrixAt(this.wetReflectCount, SCRATCH_MAT4);
        SCRATCH_COLOR_A.setHex(isAmberLamp ? 0xfbbf24 : 0xbae6fd);
        this.wetReflectionStrips.setColorAt(this.wetReflectCount, SCRATCH_COLOR_A);
        this.wetReflectCount++;
      }

      if (side < 0 && ahead >= -2 && ahead <= 60) {
        if (ahead < poolAheadA) {
          poolAheadB = poolAheadA;
          poolAmberB = poolAmberA;
          poolAheadA = ahead;
          poolAmberA = isAmberLamp;
        } else if (ahead < poolAheadB) {
          poolAheadB = ahead;
          poolAmberB = isAmberLamp;
        }
      }
    }

    // Place 2 pooled PointLights under the nearest lampposts/gantries for wet-asphalt specular pools
    const poolIntensity = 28;
    if (poolAheadA < 999) {
      const spA = this.sampleSpineAtZ(-poolAheadA);
      this.overheadPoolLightA.color.setHex(poolAmberA ? 0xfbbf24 : 0xbae6fd);
      this.overheadPoolLightA.position.set(spA.x, spA.y + 6.2, spA.z);
      this.overheadPoolLightA.intensity = poolIntensity;
    } else {
      this.overheadPoolLightA.intensity = 0;
    }
    if (poolAheadB < 999) {
      const spB = this.sampleSpineAtZ(-poolAheadB);
      this.overheadPoolLightB.color.setHex(poolAmberB ? 0xfbbf24 : 0xbae6fd);
      this.overheadPoolLightB.position.set(spB.x, spB.y + 6.2, spB.z);
      this.overheadPoolLightB.intensity = poolIntensity;
    } else {
      this.overheadPoolLightB.intensity = 0;
    }

    // 4. Elevated Viaduct Concrete Support Piers beneath both sides of the roadway
    const pierSpacing = 34;
    const pierBase = Math.floor(scrollDist / pierSpacing);
    for (let i = 0; i < VIADUCT_PILLAR_POOL; i++) {
      const g = this.viaductPillarPool[i];
      const row = Math.floor(i / 2);
      const side = i % 2 === 0 ? -1 : 1;
      const distMeters = (pierBase + row) * pierSpacing + 14;
      const ahead = distMeters - scrollDist;
      if (ahead < -16 || ahead > 225) {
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

    // 5. Recyclable Side Expressway Exits (EXIT // 出口) anchored to the Y-split right edge (suppressed near Express Repair Bays & Tunnels)
    const exitSpacing = 210;
    const exitBase = Math.floor(scrollDist / exitSpacing);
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
        ahead < -48 ||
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
      if (!b.active || b.aheadMeters + maxSpan < -18 || b.aheadMeters - maxSpan > 232) {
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

      // Dynamic emissive glow feedback calibrated strictly below Bloom blowout threshold
      if (b.repairing || b.flashTimer > 0) {
        rig.padMat.emissive.setHex(0x34d399);
        rig.padMat.emissiveIntensity = 0.72 + 0.1 * pulse;
        rig.stripMat.emissive.setHex(0x34d399);
        rig.stripMat.emissiveIntensity = 1.2;
        rig.signMat.emissiveIntensity = 0.82;
        rig.mergeMat.emissiveIntensity = 0.78;
      } else if (b.used) {
        rig.padMat.emissive.setHex(0x10b981);
        rig.padMat.emissiveIntensity = 0.4;
        rig.stripMat.emissive.setHex(0x10b981);
        rig.stripMat.emissiveIntensity = 0.72;
        rig.signMat.emissiveIntensity = 0.52;
        rig.mergeMat.emissiveIntensity = 0.58;
      } else {
        rig.padMat.emissive.setHex(0x22d3ee);
        rig.padMat.emissiveIntensity = 0.52 * pulse;
        rig.stripMat.emissive.setHex(0x22d3ee);
        rig.stripMat.emissiveIntensity = 0.9 * pulse;
        rig.signMat.emissiveIntensity = 0.66;
        rig.mergeMat.emissiveIntensity = 0.6;
      }
    }
  }

  private updateCurveSigns(state: Renderer3DFrameState): void {
    const markers = getTrackCurveSignMarkers(state.trackId);
    const cycleDist =
      ((state.distanceMeters % TRACK_CURVE_CYCLE_METERS) + TRACK_CURVE_CYCLE_METERS) %
      TRACK_CURVE_CYCLE_METERS;
    const mirrorSign = state.mirrorMode ? -1 : 1;
    const seqFrame = Math.floor(state.animTime * 8) % 3;

    let used = 0;
    for (let i = 0; i < markers.length && used < CURVE_SIGN_POOL; i++) {
      const m = markers[i];
      // Show 3D >>> warning boards on shoulder ahead of medium (2) & tight (3) curves
      if (m.severity < 2) continue;

      let ahead = m.distanceMeters - cycleDist;
      if (ahead < -TRACK_CURVE_CYCLE_METERS * 0.5) {
        ahead += TRACK_CURVE_CYCLE_METERS;
      } else if (ahead > TRACK_CURVE_CYCLE_METERS * 0.5) {
        ahead -= TRACK_CURVE_CYCLE_METERS;
      }

      if (ahead < -8 || ahead > 215) continue;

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
        rig.boardMat.emissiveMap = targetTex;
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
    const playerWorldX = p.roadOffsetX * LAT_PX_TO_WORLD;
    const speedMps = p.speedKmh / 3.6;

    // 1. Emit light translucent drift smoke puffs from actual RL/RR rear tires during drift (max 1 puff / 0.045s)
    const strongLateralSlide = vfx.skidDir !== 0 || Math.abs(p.driftAngle) > 0.14;
    const shouldEmitSmoke =
      state.phase === 'playing' &&
      p.crashTimer <= 0 &&
      p.jumpZ <= 1 &&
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
    p.mat.opacity = 0.34;
  }

  private updateWeatherVfx(state: Renderer3DFrameState): void {
    const dt = Math.max(0.001, Math.min(0.05, state.dt));
    const p = state.player;
    const playerWorldX = p.roadOffsetX * LAT_PX_TO_WORLD;
    const speedMps = state.phase === 'playing' ? p.speedKmh / 3.6 : 16;

    const showRain = !state.isTunnel;
    const showLeaves = false;

    // 1. Slanted Anime Rain Streaks (zero allocations)
    this.rainLineSegments.visible = showRain;
    if (showRain) {
      const posArr = this.rainPositions;
      const forwardVz = 14 + speedMps * 0.45;
      const slantX = -0.22;
      const streakLenY = 1.65;
      const streakLenZ = 0.55;
      for (let i = 0; i < RAIN_STREAK_COUNT; i++) {
        let rx = this.rainBaseX[i] - 3.6 * dt;
        let ry = this.rainBaseY[i] - this.rainSpeed[i] * dt;
        let rz = this.rainBaseZ[i] + forwardVz * dt;

        if (ry < 0.05) {
          ry += 16.5;
          rx = playerWorldX + (this.nextVfxRand() - 0.5) * 28;
        }
        if (rz > 12) {
          rz -= 56;
        }
        if (rx < playerWorldX - 15) rx += 30;
        if (rx > playerWorldX + 15) rx -= 30;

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

    // 2. Rear-Tire Rain Water Spray behind player car (zero allocations)
    const shouldEmitSpray =
      showRain &&
      state.phase === 'playing' &&
      p.crashTimer <= 0 &&
      p.jumpZ <= 1 &&
      p.speedKmh > 55;
    if (shouldEmitSpray) {
      this.waterSprayEmitAccum += dt;
      if (this.waterSprayEmitAccum >= 0.036) {
        this.waterSprayEmitAccum = Math.min(this.waterSprayEmitAccum - 0.036, 0.035);
        this.waterSprayTireFlip = -this.waterSprayTireFlip;
        const tireX = playerWorldX + this.waterSprayTireFlip * 0.92;
        const sprayVz = Math.min(24, 7.5 + speedMps * 0.22);
        this.spawnWaterSprayPuff(
          tireX,
          0.14,
          1.46,
          this.waterSprayTireFlip * (0.45 + this.nextVfxRand() * 0.65),
          1.25 + this.nextVfxRand() * 0.85,
          sprayVz,
          0.48 + this.nextVfxRand() * 0.26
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
      const expand = s.baseScale + progress * 0.42;
      s.mesh.scale.set(expand, expand * 0.68, expand * 1.45);
      s.mat.opacity = Math.max(0, 1 - progress) * 0.34;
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

    if (this.isSoftwareGl) {
      this.renderer.render(this.scene, this.camera);
    } else {
      this.composer.render();
    }
  }
}
