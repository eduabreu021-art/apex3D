import * as THREE from 'three';
import { HorizonSkyPalette } from './artDirection';
import { createCarToonGradientTexture } from './carModels';
import { CAR_BLUEPRINTS_BR } from './carBlueprintsBR';
import { buildCadCar3D, type CadCarRig3D } from './carCadBuilder3d';
import { PlayableVehicleId } from './playableCars';
import { AnyTrackId, GamePhase } from './types';
import { StagePalette } from './visualTransition';
import { createWorldTextureSuite, WorldTextureSuite } from './worldTextures';
import {
  RIO_METERS_PER_PX,
  RioAtmosphereSample,
  isRioCircuitTrack,
  sampleRioAtmosphereInto,
  wrapRioLapMeters,
} from './rioCircuit';
import {
  RIO_SPLINE_LENGTH_METERS,
  RioSplineFrame,
  RioSurfaceKind,
  RioSurfaceSample,
  createRioSplineFrame,
  createRioSurfaceSample,
  sampleRioSplineInto,
  sampleRioSurfaceAtInto,
} from './rioSpline3d';
import { rioLiveShaderUniforms } from './rioTerrain3d';
import { RIO_MOON_DIR, rioGlobalLightUniforms } from './rioLightingSystem';
import { RioWorld3D, getRioTunnelFactor } from './rioWorld3d';
import { RIO_SCENE_CONFIG } from './rioSceneConfig';

export interface RioDebugTelemetry {
  frameMs: number;
  fps: number;
  drawCalls: number;
  triangles: number;
  carS: number;
  carD: number;
  brake: boolean;
  nitro: boolean;
  speedKmh: number;
  dpr?: number;
  bloom?: string;
}

export type InspectCameraPreset = 'wheel' | 'rear' | 'general';

export interface InspectAuditOverrides {
  steerRad: number;
  brake: boolean;
  nitro: boolean;
}

let activeRioRendererRef: CelShadedRenderer3D | null = null;

export function getActiveRioRenderer(): CelShadedRenderer3D | null {
  return activeRioRendererRef;
}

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
  freeWorldActive: boolean;
  worldX: number;
  worldY: number;
  worldZ: number;
  roadHeightY: number;
  headingYaw: number;
  velX: number;
  velZ: number;
  roadUpX: number;
  roadUpY: number;
  roadUpZ: number;
  steerAngleRad: number;
  tireSquealIntensity: number;
  surfaceKind: RioSurfaceKind;
  isReversing: boolean;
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
  freeCamActive: boolean;
  freeCamMoveForward: number;
  freeCamMoveRight: number;
  freeCamMoveUp: number;
  freeCamSpeedMult: number;
}

export interface Player3DVfxState {
  isDrifting: boolean;
  skidDir: -1 | 0 | 1;
  wallGrindSide: -1 | 0 | 1;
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
  vfx: Player3DVfxState;
  player: Player3DState;
  camera: Camera3DInputState;
}

export function createRenderer3DFrameState(
  initialPalette: StagePalette,
  initialSky: HorizonSkyPalette
): Renderer3DFrameState {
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
    vfx: {
      isDrifting: false,
      skidDir: 0,
      wallGrindSide: 0,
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
      freeWorldActive: false,
      worldX: 0,
      worldY: 0,
      worldZ: 0,
      roadHeightY: 0,
      headingYaw: 0,
      velX: 0,
      velZ: 0,
      roadUpX: 0,
      roadUpY: 1,
      roadUpZ: 0,
      steerAngleRad: 0,
      tireSquealIntensity: 0,
      surfaceKind: 'asphalt',
      isReversing: false,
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
      freeCamActive: false,
      freeCamMoveForward: 0,
      freeCamMoveRight: 0,
      freeCamMoveUp: 0,
      freeCamSpeedMult: 1,
    },
  };
}

// ==================== CONSTANTS & PRE-ALLOCATED SCRATCH MATH ====================

const SPEED_LINE_3D_COUNT = 10;

const RAIN_STREAK_COUNT = 180;
const WATER_SPRAY_POOL = 16;
const AUTUMN_LEAF_COUNT = 32;

const FOG_EXP2_DENSITY_NIGHT = 0.0056;
const NIGHT_FOG_HEX = 0x132036;

// Stage 3: Pre-allocated anime/arcade VFX particle pools (zero allocation per frame)
const DRIFT_SMOKE_POOL = 28;
const SPARK_POOL = 36;

const SCRATCH_V3_A = new THREE.Vector3();
const SCRATCH_V3_B = new THREE.Vector3();
const SCRATCH_QUAT = new THREE.Quaternion();
const SCRATCH_EULER = new THREE.Euler(0, 0, 0, 'YXZ');
const SCRATCH_MAT4 = new THREE.Matrix4();
const SCRATCH_COLOR_A = new THREE.Color();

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

function createStudioSoftboxPMREM(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  // Pure dark studio softbox IBL baked ONCE in 1 pass at startup (< 5 ms):
  //  - Deep studio void background (#050911)
  //  - 3 narrow high-HDR cool-white softbox strips [3.4, 3.6, 4.0] at v in [0.68..0.76] and [0.84..0.90]
  //  - 1 crisp cyan horizon line [0.35, 0.95, 1.35] at v ~ 0.51
  const width = 256;
  const height = 128;
  const data = new Uint16Array(width * height * 4);
  const toHalf = THREE.DataUtils.toHalfFloat;

  const smooth = (e0: number, e1: number, x: number): number => {
    const t = THREE.MathUtils.clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };

  for (let py = 0; py < height; py++) {
    const v = (py + 0.5) / height;

    // #050911 linear base
    const baseR = 0.0015;
    const baseG = 0.0028;
    const baseB = 0.0068;

    // 2 upper elevation softbox bands (v in [0.68..0.76] and [0.84..0.90])
    const midSoftboxElev = smooth(0.68, 0.70, v) * (1 - smooth(0.74, 0.76, v));
    const topSoftboxElev = smooth(0.84, 0.855, v) * (1 - smooth(0.885, 0.90, v));
    // Crisp cyan horizon line at v ~ 0.51
    const cyanHorizBand = smooth(0.495, 0.505, v) * (1 - smooth(0.515, 0.530, v));

    for (let px = 0; px < width; px++) {
      const u = (px + 0.5) / width;

      // Softbox 1: long front-3/4 horizontal strip (u in [0.08..0.46], v in [0.68..0.76])
      const sb1Az = smooth(0.08, 0.12, u) * (1 - smooth(0.42, 0.46, u));
      // Softbox 2: rear-3/4 sculpting strip (u in [0.58..0.90], v in [0.68..0.76])
      const sb2Az = smooth(0.58, 0.62, u) * (1 - smooth(0.86, 0.90, u));
      // Softbox 3: overhead roof/hood key strip (u in [0.16..0.78], v in [0.84..0.90])
      const sb3Az = smooth(0.16, 0.22, u) * (1 - smooth(0.72, 0.78, u));

      const whitePower =
        midSoftboxElev * Math.min(1.0, sb1Az + sb2Az) + topSoftboxElev * sb3Az;

      const r = baseR + whitePower * 3.4 + cyanHorizBand * 0.35;
      const g = baseG + whitePower * 3.6 + cyanHorizBand * 0.95;
      const b = baseB + whitePower * 4.0 + cyanHorizBand * 1.35;

      const idx = (py * width + px) * 4;
      data[idx] = toHalf(r);
      data[idx + 1] = toHalf(g);
      data[idx + 2] = toHalf(b);
      data[idx + 3] = toHalf(1.0);
    }
  }

  const eqTex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  eqTex.mapping = THREE.EquirectangularReflectionMapping;
  eqTex.magFilter = THREE.LinearFilter;
  eqTex.minFilter = THREE.LinearFilter;
  eqTex.wrapS = THREE.RepeatWrapping;
  eqTex.wrapT = THREE.ClampToEdgeWrapping;
  eqTex.generateMipmaps = false;
  eqTex.needsUpdate = true;

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();
  const envTarget = pmremGenerator.fromEquirectangular(eqTex);

  eqTex.dispose();
  pmremGenerator.dispose();
  return envTarget;
}

function createNightRioPMREM(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  // Nocturnal contrasted coastal Orla IBL baked ONCE in 1 pass at startup (< 5 ms, zero per-frame cost).
  // Applied to car materials ONLY on the Track (Showroom uses createStudioSoftboxPMREM).
  const width = 256;
  const height = 128;
  const data = new Uint16Array(width * height * 4);
  const toHalf = THREE.DataUtils.toHalfFloat;

  const skyTop = new THREE.Color(0x040a16);
  const horizCool = new THREE.Color(0x1e2836);
  const groundDark = new THREE.Color(0x04060a);
  const amberStrip = new THREE.Color(0xffc270);
  const moonCool = new THREE.Color(0x7fb4f0);

  const smooth = (e0: number, e1: number, x: number): number => {
    const t = THREE.MathUtils.clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };

  for (let py = 0; py < height; py++) {
    const v = (py + 0.5) / height;
    const elev = (v - 0.5) * Math.PI;
    const sinY = Math.sin(elev);

    let baseR: number;
    let baseG: number;
    let baseB: number;
    if (sinY >= 0) {
      const skyT = Math.pow(smooth(0.0, 0.62, sinY), 0.78);
      baseR = THREE.MathUtils.lerp(horizCool.r, skyTop.r, skyT);
      baseG = THREE.MathUtils.lerp(horizCool.g, skyTop.g, skyT);
      baseB = THREE.MathUtils.lerp(horizCool.b, skyTop.b, skyT);
    } else {
      const gndT = smooth(0.0, -0.22, sinY);
      baseR = THREE.MathUtils.lerp(horizCool.r * 0.55, groundDark.r, gndT);
      baseG = THREE.MathUtils.lerp(horizCool.g * 0.55, groundDark.g, gndT);
      baseB = THREE.MathUtils.lerp(horizCool.b * 0.55, groundDark.b, gndT);
    }

    const bandMain = smooth(0.18, 0.21, sinY) * (1 - smooth(0.27, 0.32, sinY));
    const bandCore = smooth(0.21, 0.235, sinY) * (1 - smooth(0.255, 0.285, sinY));
    const upperCoolRim = smooth(0.54, 0.58, sinY) * (1 - smooth(0.61, 0.66, sinY));

    for (let px = 0; px < width; px++) {
      const u = (px + 0.5) / width;
      const az = u * Math.PI * 2;

      const lampWave = Math.pow(Math.max(0, Math.sin(az * 7.0)), 10.0);
      const wideFacade = smooth(0.10, 0.65, Math.cos(az - 0.6)) * 0.24;
      const amberPower = bandMain * (0.08 + wideFacade) + bandCore * (2.15 * lampWave);

      const moonAz = Math.pow(Math.max(0, Math.cos(az + 2.35)), 16.0);
      const moonEl = smooth(0.32, 0.42, sinY) * (1 - smooth(0.46, 0.56, sinY));
      const coolPower = upperCoolRim * 0.22 + moonAz * moonEl * 1.45;

      const r = baseR + amberStrip.r * amberPower + moonCool.r * coolPower;
      const g = baseG + amberStrip.g * amberPower + moonCool.g * coolPower;
      const b = baseB + amberStrip.b * amberPower + moonCool.b * coolPower;

      const idx = (py * width + px) * 4;
      data[idx] = toHalf(r);
      data[idx + 1] = toHalf(g);
      data[idx + 2] = toHalf(b);
      data[idx + 3] = toHalf(1.0);
    }
  }

  const eqTex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  eqTex.mapping = THREE.EquirectangularReflectionMapping;
  eqTex.magFilter = THREE.LinearFilter;
  eqTex.minFilter = THREE.LinearFilter;
  eqTex.wrapS = THREE.RepeatWrapping;
  eqTex.wrapT = THREE.ClampToEdgeWrapping;
  eqTex.generateMipmaps = false;
  eqTex.needsUpdate = true;

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();
  const envTarget = pmremGenerator.fromEquirectangular(eqTex);

  eqTex.dispose();
  pmremGenerator.dispose();
  return envTarget;
}

function createCityNightScenePMREM(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  // Global Nocturnal Urban & Coastal IBL baked ONCE via PMREMGenerator.fromScene(envScene, 0.04) -> 256x256 CubeUV
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x060c1a);

  const domeGeo = new THREE.SphereGeometry(20, 24, 14);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uZenith: { value: new THREE.Color(0x060c1a) },
      uHorizon: { value: new THREE.Color(0x121f36) },
      uGround: { value: new THREE.Color(0x04070e) },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      varying vec3 vDir;
      void main() {
        float y = vDir.y;
        vec3 col = y >= 0.0
          ? mix(uHorizon, uZenith, pow(clamp(y * 1.45, 0.0, 1.0), 0.72))
          : mix(uHorizon * 0.65, uGround, smoothstep(0.0, -0.35, y));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const domeMesh = new THREE.Mesh(domeGeo, domeMat);
  envScene.add(domeMesh);

  // 2 soft warm sodium strips (#ff9c42, HDR intensity 1.8) along the urban avenue horizon
  const stripGeo = new THREE.PlaneGeometry(14, 1.35);
  const stripMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xff9c42).multiplyScalar(1.8),
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const strip1 = new THREE.Mesh(stripGeo, stripMat);
  strip1.position.set(14.5, 1.4, -4.5);
  strip1.lookAt(0, 0, 0);
  const strip2 = new THREE.Mesh(stripGeo, stripMat);
  strip2.position.set(13.5, 1.3, 6.2);
  strip2.lookAt(0, 0, 0);
  envScene.add(strip1, strip2);

  // 1 cool lunar disc (#b8d0ff, HDR intensity 2.2) in the oceanic quadrant
  const moonDir = RIO_MOON_DIR.clone().normalize();
  const moonGeo = new THREE.CircleGeometry(1.8, 24);
  const moonMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xb8d0ff).multiplyScalar(2.2),
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const moonMesh = new THREE.Mesh(moonGeo, moonMat);
  moonMesh.position.copy(moonDir).multiplyScalar(16.0);
  moonMesh.lookAt(0, 0, 0);
  envScene.add(moonMesh);

  const prevToneMapping = renderer.toneMapping;
  renderer.toneMapping = THREE.NoToneMapping;
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envTarget = pmremGenerator.fromScene(envScene, 0.04, 0.1, 100, { size: 256 });
  renderer.toneMapping = prevToneMapping;

  envScene.clear();
  domeGeo.dispose();
  domeMat.dispose();
  stripGeo.dispose();
  stripMat.dispose();
  moonGeo.dispose();
  moonMat.dispose();
  pmremGenerator.dispose();

  return envTarget;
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

// ==================== SCENERY & PROP RIGS ====================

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

    // Linear roughness strictly mapped inside [0.18..0.38] -> [46..97] (brushed radial studio metal/epoxy!)
    const grad = ctx.createRadialGradient(cx, cy, 12, cx, cy, size * 0.5);
    grad.addColorStop(0.0, 'rgb(52, 52, 52)'); // ~0.20 glossy center reflecting softboxes
    grad.addColorStop(0.55, 'rgb(74, 74, 74)'); // ~0.29 mid brushed ring
    grad.addColorStop(0.84, 'rgb(58, 58, 58)'); // ~0.23 perimeter sheen ring
    grad.addColorStop(1.0, 'rgb(88, 88, 88)'); // ~0.34 rim edge
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Deterministic concentric brushed machining rings reflecting softboxes as crisp circular halos
    let seed = 0x51a7c3;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let r = 10; r < size * 0.5; r += 3) {
      const wave = 0.5 + 0.5 * Math.sin(r * 0.34);
      const v = Math.round(50 + wave * 34 + nextRand() * 8); // strictly [50..92] => [0.20..0.36]
      ctx.strokeStyle = `rgba(${v}, ${v}, ${v}, 0.40)`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Subtle arc scratches inside brushed [0.18..0.38] range
    for (let i = 0; i < 120; i++) {
      const r = 18 + nextRand() * (size * 0.46);
      const a0 = nextRand() * Math.PI * 2;
      const span = 0.35 + nextRand() * 1.8;
      const v = Math.round(48 + nextRand() * 44);
      ctx.strokeStyle = `rgba(${v}, ${v}, ${v}, 0.22)`;
      ctx.lineWidth = 0.9 + nextRand() * 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, r, a0, a0 + span);
      ctx.stroke();
    }

    // Subtle machined concentric accent grooves (~0.19)
    ctx.strokeStyle = 'rgba(48, 48, 48, 0.85)';
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.arc(cx, cy, 224, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 2.0;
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

function createShowroomFloorReflectionTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const cx = size * 0.5;
    const cy = size * 0.5;

    // Diffuse soft body reflection patch (Gol GTI Colorado Red bounce directly beneath chassis)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(0.56, 1.0);
    const bodyRefl = ctx.createRadialGradient(0, 0, 14, 0, 0, 108);
    bodyRefl.addColorStop(0.0, 'rgba(176, 28, 34, 0.72)');
    bodyRefl.addColorStop(0.52, 'rgba(148, 22, 28, 0.42)');
    bodyRefl.addColorStop(0.84, 'rgba(92, 16, 24, 0.12)');
    bodyRefl.addColorStop(1.0, 'rgba(40, 8, 12, 0.0)');
    ctx.fillStyle = bodyRefl;
    ctx.beginPath();
    ctx.arc(0, 0, 108, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Warm halogen reflection pools under front headlamps (-Z -> top of canvas)
    for (const fx of [cx - 34, cx + 34]) {
      const fPool = ctx.createRadialGradient(fx, 44, 4, fx, 34, 46);
      fPool.addColorStop(0.0, 'rgba(255, 232, 196, 0.78)');
      fPool.addColorStop(0.45, 'rgba(255, 214, 152, 0.30)');
      fPool.addColorStop(1.0, 'rgba(255, 200, 130, 0.0)');
      ctx.fillStyle = fPool;
      ctx.beginPath();
      ctx.arc(fx, 38, 46, 0, Math.PI * 2);
      ctx.fill();
    }

    // Soft ruby taillight reflection pools under rear bumper (+Z -> bottom of canvas)
    for (const rx of [cx - 32, cx + 32]) {
      const rPool = ctx.createRadialGradient(rx, size - 40, 4, rx, size - 32, 42);
      rPool.addColorStop(0.0, 'rgba(255, 38, 46, 0.74)');
      rPool.addColorStop(0.48, 'rgba(220, 20, 32, 0.28)');
      rPool.addColorStop(1.0, 'rgba(180, 0, 20, 0.0)');
      ctx.fillStyle = rPool;
      ctx.beginPath();
      ctx.arc(rx, size - 36, 42, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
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
  private softwareGlRenderCount = 0;
  private lastSoftwareGlRenderMs = 0;
  private cssWidth = 360;
  private cssHeight = 640;
  private dynamicPixelRatio = 1;
  private appliedPixelRatio = 1;
  private drsEvalAccumSec = 0;
  private drsEmaFrameMs = 16.67;
  private drsFastStreak = 0;
  private drsUnlocked2x = false;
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
  private mangaSpeedLinesOverlay: HTMLDivElement | null = null;
  private lastMangaSpeedOpacity = -1;
  private mangaSpeedPulseFrame = 0;
  private readonly studioEnvMapTarget: THREE.WebGLRenderTarget;
  private readonly nightRioEnvMapTarget: THREE.WebGLRenderTarget;
  private readonly cityNightEnvMapTarget: THREE.WebGLRenderTarget;
  private activeCarEnvMap: THREE.Texture;
  private desiredExposure = 0.78;
  private readonly bloomEnabled: boolean;
  private readonly bloomSceneRT: THREE.WebGLRenderTarget;
  private readonly bloomMipRTs: THREE.WebGLRenderTarget[] = [];
  private readonly bloomSceneTexelSize = new THREE.Vector2(1 / 1280, 1 / 720);
  private readonly bloomMipTexelSizes: THREE.Vector2[] = [
    new THREE.Vector2(1 / 640, 1 / 360),
    new THREE.Vector2(1 / 320, 1 / 180),
    new THREE.Vector2(1 / 160, 1 / 90),
    new THREE.Vector2(1 / 80, 1 / 45),
  ];
  private readonly bloomDrawBufSizeScratch = new THREE.Vector2(1280, 720);
  private bloomRtWidth = 0;
  private bloomRtHeight = 0;
  private readonly bloomQuadGeo: THREE.PlaneGeometry;
  private readonly bloomOrthoCam: THREE.OrthographicCamera;
  private readonly bloomQuadScene: THREE.Scene;
  private readonly bloomQuadMesh: THREE.Mesh;
  private readonly bloomPrefilterMat: THREE.ShaderMaterial;
  private readonly bloomDownsampleMat: THREE.ShaderMaterial;
  private readonly bloomUpsampleMat: THREE.ShaderMaterial;
  private readonly bloomCompositeMat: THREE.ShaderMaterial;
  private readonly shadowTex: THREE.CanvasTexture;
  private readonly neonUnderglowTex: THREE.CanvasTexture;
  private readonly lampHaloTex: THREE.CanvasTexture;
  private readonly worldTextures: WorldTextureSuite;

  // Shared materials & geometries reused across player rig and showroom
  private readonly sharedDarkTrimMat: THREE.MeshToonMaterial;
  private readonly sharedContactShadowMat: THREE.MeshBasicMaterial;
  private readonly sharedUnitBoxGeo: THREE.BoxGeometry;
  private readonly sharedShadowGeo: THREE.PlaneGeometry;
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
  private readonly playerRimUniforms = {
    uRimColor: { value: new THREE.Color(0xe8edf5) },
    uRimStrength: { value: 0.08 },
    uNitroRimBoost: { value: 0 },
    uNitroRimColor: { value: new THREE.Color(0xe8edf5) },
  };

  private isRioTrackActive = false;
  private biomePaletteDirty = true;
  private readonly rioWorld: RioWorld3D;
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
  private hasLoadedSkyboxTex = false;
  private rioTunnelFactor = 0;

  // World-space Rio spline scratches & vectors (ZERO per-frame heap allocations)
  private readonly playerFrameScratch: RioSplineFrame = createRioSplineFrame();
  private readonly playerSurfaceScratch: RioSurfaceSample = createRioSurfaceSample();
  private readonly lookFrameScratch: RioSplineFrame = createRioSplineFrame();
  private readonly playerWorldPos = new THREE.Vector3();
  private readonly playerRoadBasePos = new THREE.Vector3();
  private readonly playerForwardDir = new THREE.Vector3(0, 0, -1);
  private readonly playerRightDir = new THREE.Vector3(1, 0, 0);
  private readonly playerUpDir = new THREE.Vector3(0, 1, 0);
  private readonly basisColZ = new THREE.Vector3(0, 0, 1);
  private readonly roadBasisMat4 = new THREE.Matrix4();
  private readonly roadQuat = new THREE.Quaternion();
  private readonly localQuat = new THREE.Quaternion();
  private readonly worldUpVec = new THREE.Vector3(0, 1, 0);
  private readonly sunDirVec = new THREE.Vector3(0.4, 0.5, -0.7);
  private readonly vfxPosScratch = new THREE.Vector3();
  private readonly freeRawFwdScratch = new THREE.Vector3(0, 0, -1);
  private readonly freeUpScratch = new THREE.Vector3(0, 1, 0);
  private readonly freeRightScratch = new THREE.Vector3(1, 0, 0);
  private readonly freeOrthoFwdScratch = new THREE.Vector3(0, 0, -1);
  private readonly camCarFwdXZ = new THREE.Vector3(0, 0, -1);
  private readonly camVelDirXZ = new THREE.Vector3(0, 0, -1);
  private readonly camDesiredFwdXZ = new THREE.Vector3(0, 0, -1);
  private readonly camLookFwdXZ = new THREE.Vector3(0, 0, -1);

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
  private smoothRainWetness = 0;
  private autumnLeavesMesh!: THREE.InstancedMesh;
  private readonly leafX = new Float32Array(AUTUMN_LEAF_COUNT);
  private readonly leafY = new Float32Array(AUTUMN_LEAF_COUNT);
  private readonly leafZ = new Float32Array(AUTUMN_LEAF_COUNT);
  private readonly leafPhase = new Float32Array(AUTUMN_LEAF_COUNT);
  private readonly leafSpeed = new Float32Array(AUTUMN_LEAF_COUNT);

  // Camera-anchored anime Speed Lines (zero allocation per frame)
  private readonly speedLinesGroup: THREE.Group;
  private readonly speedLineMeshes: THREE.Mesh[] = [];
  private readonly speedLineMat: THREE.MeshBasicMaterial;

  // Stage 3: Pre-allocated Drift Smoke & Guardrail Grind Spark pools
  private readonly driftSmokePool: DriftSmokeParticle[] = [];
  private driftSmokeCursor = 0;
  private driftSmokeEmitAccum = 0;
  private driftSmokeTireFlip = 1;

  private readonly sparkPool: SparkParticle[] = [];
  private sparkCursor = 0;
  private wallGrindSparkAccum = 0;
  private vfxPrngState = 1337;

  // Player 3D CAD car rig powered by tire-first hard-surface engine (carCadBuilder3d.ts — #1 VW Gol GTI 1993)
  private readonly playerRoot: THREE.Group;
  private readonly chassisGroup: THREE.Group;
  private readonly playerGlbGroup: THREE.Group;
  private readonly playerGlbWheelsGroup: THREE.Group;
  private readonly playerGlbFrontSteerPivots: THREE.Group[] = [];
  private readonly playerGlbWheelSpinPivots: THREE.Group[] = [];
  private playerGlbWheelRadius = CAR_BLUEPRINTS_BR.gol_gti_1993.Rw;
  private playerGlbRearHalfTrack = CAR_BLUEPRINTS_BR.gol_gti_1993.TrR * 0.5;
  private playerGlbRearAxleZ = 1.2485;
  private activeBuiltCar: CadCarRig3D | null = null;
  private hasPlayerGlb = false;
  private activePlayerVehicleId: PlayableVehicleId = 'torino';
  private playerModelSettled = true;
  private playerModelReadyPromise: Promise<void> = Promise.resolve();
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
  private readonly playerShadowMesh: THREE.Mesh;
  private readonly playerShadowMat: THREE.MeshBasicMaterial;
  private playerShadowBaseW = 1.95;
  private playerShadowBaseL = 4.30;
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
  private readonly camSmoothFwdXZ = new THREE.Vector3(0, 0, -1);
  private readonly camTrackFwdXZ = new THREE.Vector3(0, 0, -1);
  private readonly camRightXZ = new THREE.Vector3(1, 0, 0);
  private readonly camTargetPos = new THREE.Vector3(0, 2.22, 7.45);
  private readonly camSmoothedPos = new THREE.Vector3(0, 2.22, 7.45);
  private readonly camLookTarget = new THREE.Vector3(0, 0.72, -32);
  private readonly camLastPlayerWorldPos = new THREE.Vector3();
  private readonly camBasePos = new THREE.Vector3(0, 2.22, 7.45);
  private readonly camBaseQuat = new THREE.Quaternion();
  private readonly camShakeRightVec = new THREE.Vector3(1, 0, 0);
  private camShakeTime = 0;
  private camActiveTrauma = 0;
  private camShakeApplied = false;
  private lastCameraS = 0;
  private hasRaceCamInitialized = false;
  private lastCameraPhase: GamePhase = 'title';
  private renderedRaceFrameCount = 0;
  private perfBaselineLogged = false;
  private readonly rioPerfGetter: () => {
    calls: number;
    triangles: number;
    lines: number;
    points: number;
    geometries: number;
    textures: number;
    programs: number;
    dpr: number;
    near: number;
    far: number;
    bloom: string;
    cityNightEnv: boolean;
  };

  // Zero-allocation Free Inspection Camera state (yaw/pitch clamped to ±1.45 rad)
  private static readonly FREE_CAM_BASE_SPEED_MPS = 42;
  private static readonly FREE_CAM_PITCH_LIMIT_RAD = 1.45;
  private freeCamInitialized = false;
  private freeCamYaw = 0;
  private freeCamPitch = 0;
  private freeCamNearestS = 0;
  private readonly freeCamPos = new THREE.Vector3();
  private readonly freeCamEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly freeCamQuat = new THREE.Quaternion();
  private readonly freeCamForward = new THREE.Vector3(0, 0, -1);
  private readonly freeCamRight = new THREE.Vector3(1, 0, 0);
  private readonly freeCamProbeFrame: RioSplineFrame = createRioSplineFrame();

  // Zero-allocation 360° Orbital Car Inspection & Audit Mode
  private static readonly INSPECT_PITCH_MIN = 0.06;
  private static readonly INSPECT_PITCH_MAX = 0.95;
  private static readonly INSPECT_RADIUS_MIN = 2.6;
  private static readonly INSPECT_RADIUS_MAX = 9.5;
  private static readonly INSPECT_DEFAULT_RADIUS = 4.4;
  private inspectModeActive = false;
  private inspectInitialized = false;
  private inspectYaw = 2.48;
  private inspectPitch = 0.28;
  private inspectRadius = 4.4;
  private smoothInspectYaw = 2.48;
  private smoothInspectPitch = 0.28;
  private smoothInspectRadius = 4.4;
  private inspectSteerRad = 0;
  private inspectBrakeActive = false;
  private inspectNitroActive = false;

  // Pre-allocated zero-GC Debug Telemetry Snapshot (read at <= 4 Hz only when DBG overlay is open)
  private emaFrameMs = 16.67;
  private lastTelemetryTimestampMs = 0;
  private readonly debugTelemetrySnapshot: RioDebugTelemetry = {
    frameMs: 16.67,
    fps: 60,
    drawCalls: 0,
    triangles: 0,
    carS: 0,
    carD: 0,
    brake: false,
    nitro: false,
    speedKmh: 0,
    dpr: 1,
    bloom: 'ON (half-res)',
  };

  // Exclusive 3D Garage Showroom scene isolation & interactive turntable rig
  private readonly raceWorldGroup = new THREE.Group();
  private readonly garageShowroomGroup = new THREE.Group();
  private garageTurntableGroup: THREE.Group | null = null;
  private garageTurntableRingMat: THREE.MeshBasicMaterial | null = null;
  private garageTurntableHaloMat: THREE.MeshBasicMaterial | null = null;
  private garageFloorReflectionMesh: THREE.Mesh | null = null;
  private garageTurntableAngle = 0.62;
  private garageTurntableDragVel = 0;
  private garageIsDragging = false;
  private wasShowroomMode = false;
  private readonly isMobile: boolean;
  private readonly showroomCamScratch = { camY: 2.08, camZ: 6.45, lookY: 0.54, fov: 35 };

  // Tracked resources for clean dispose()
  private readonly disposableGeometries: THREE.BufferGeometry[] = [];
  private readonly disposableMaterials: THREE.Material[] = [];
  private readonly disposableTextures: THREE.Texture[] = [];
  private playerLoadingBadge: HTMLDivElement | null = null;
  private disposed = false;

  constructor(hostCanvas: HTMLCanvasElement, initialVehicleId: PlayableVehicleId = 'torino') {
    this.hostCanvas = hostCanvas;
    this.activePlayerVehicleId = initialVehicleId;
    activeRioRendererRef = this;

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
    this.isMobile = this.detectMobileDevice();

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !softwareGl && !this.isMobile,
      alpha: false,
      preserveDrawingBuffer: softwareGl,
      precision: 'highp',
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.debug.checkShaderErrors = Boolean(
      (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV
    );
    this.renderer.debug.checkShaderErrors = Boolean(
      (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV
    );
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.AgXToneMapping;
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

    const targetAniso = Math.max(1, Math.min(this.renderer.capabilities.getMaxAnisotropy(), 8));
    const maxAniso = targetAniso;
    const roadAniso = targetAniso;

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(NIGHT_FOG_HEX, FOG_EXP2_DENSITY_NIGHT);
    this.scene.fog = this.fog;
    this.scene.background = new THREE.Color(NIGHT_FOG_HEX);
    this.studioEnvMapTarget = createStudioSoftboxPMREM(this.renderer);
    this.nightRioEnvMapTarget = createNightRioPMREM(this.renderer);
    this.cityNightEnvMapTarget = createCityNightScenePMREM(this.renderer);
    this.activeCarEnvMap = this.studioEnvMapTarget.texture;
    // Keep scene.environment null in Showroom; bound dynamically to cityNightEnvMapTarget on Track
    this.scene.environment = null;

    // Native WebGL2 half-res HDR Bloom pipeline (zero dependencies, zero per-frame allocations)
    this.bloomEnabled = this.renderer.capabilities.isWebGL2;
    this.bloomSceneRT = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: true,
      stencilBuffer: false,
      generateMipmaps: false,
      samples: 0,
    });
    for (let i = 0; i < 4; i++) {
      this.bloomMipRTs.push(
        new THREE.WebGLRenderTarget(1, 1, {
          type: THREE.HalfFloatType,
          format: THREE.RGBAFormat,
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
          wrapS: THREE.ClampToEdgeWrapping,
          wrapT: THREE.ClampToEdgeWrapping,
          depthBuffer: false,
          stencilBuffer: false,
          generateMipmaps: false,
          samples: 0,
        })
      );
    }

    const fullscreenVert = `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `;

    this.bloomPrefilterMat = new THREE.ShaderMaterial({
      toneMapped: false,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: null },
        uTexelSize: { value: this.bloomSceneTexelSize },
        uThreshold: { value: 1.08 },
        uKnee: { value: 0.35 },
      },
      vertexShader: fullscreenVert,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec2 uTexelSize;
        uniform float uThreshold;
        uniform float uKnee;
        varying vec2 vUv;
        float rec709Luma(vec3 c) {
          return dot(c, vec3(0.2126, 0.7152, 0.0722));
        }
        void main() {
          vec2 h = 0.5 * uTexelSize;
          vec3 c0 = max(vec3(0.0), texture2D(tDiffuse, vUv + vec2(-h.x, -h.y)).rgb);
          vec3 c1 = max(vec3(0.0), texture2D(tDiffuse, vUv + vec2( h.x, -h.y)).rgb);
          vec3 c2 = max(vec3(0.0), texture2D(tDiffuse, vUv + vec2(-h.x,  h.y)).rgb);
          vec3 c3 = max(vec3(0.0), texture2D(tDiffuse, vUv + vec2( h.x,  h.y)).rgb);
          float w0 = 1.0 / (1.0 + rec709Luma(c0));
          float w1 = 1.0 / (1.0 + rec709Luma(c1));
          float w2 = 1.0 / (1.0 + rec709Luma(c2));
          float w3 = 1.0 / (1.0 + rec709Luma(c3));
          vec3 col = (c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3) / max(w0 + w1 + w2 + w3, 1e-4);
          float y = rec709Luma(col);
          float soft = clamp(y - uThreshold + uKnee, 0.0, 2.0 * uKnee);
          soft = (soft * soft) / (4.0 * uKnee + 1e-5);
          float contrib = max(soft, y - uThreshold) / max(y, 1e-4);
          gl_FragColor = vec4(col * min(contrib, 12.0), 1.0);
        }
      `,
    });

    this.bloomDownsampleMat = new THREE.ShaderMaterial({
      toneMapped: false,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 640, 1 / 360) },
      },
      vertexShader: fullscreenVert,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec2 uTexelSize;
        varying vec2 vUv;
        void main() {
          vec3 c = texture2D(tDiffuse, vUv).rgb * 0.5;
          vec3 d0 = texture2D(tDiffuse, vUv + vec2(-uTexelSize.x, -uTexelSize.y)).rgb;
          vec3 d1 = texture2D(tDiffuse, vUv + vec2( uTexelSize.x, -uTexelSize.y)).rgb;
          vec3 d2 = texture2D(tDiffuse, vUv + vec2(-uTexelSize.x,  uTexelSize.y)).rgb;
          vec3 d3 = texture2D(tDiffuse, vUv + vec2( uTexelSize.x,  uTexelSize.y)).rgb;
          gl_FragColor = vec4(c + (d0 + d1 + d2 + d3) * 0.125, 1.0);
        }
      `,
    });

    this.bloomUpsampleMat = new THREE.ShaderMaterial({
      toneMapped: false,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 80, 1 / 45) },
      },
      vertexShader: fullscreenVert,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec2 uTexelSize;
        varying vec2 vUv;
        void main() {
          vec4 d = uTexelSize.xyxy * vec4(1.0, 1.0, -1.0, 0.0);
          vec3 s = texture2D(tDiffuse, vUv - d.xy).rgb;
          s += texture2D(tDiffuse, vUv - d.wy).rgb * 2.0;
          s += texture2D(tDiffuse, vUv - d.zy).rgb;
          s += texture2D(tDiffuse, vUv + d.zw).rgb * 2.0;
          s += texture2D(tDiffuse, vUv       ).rgb * 4.0;
          s += texture2D(tDiffuse, vUv + d.xw).rgb * 2.0;
          s += texture2D(tDiffuse, vUv + d.zy).rgb;
          s += texture2D(tDiffuse, vUv + d.wy).rgb * 2.0;
          s += texture2D(tDiffuse, vUv + d.xy).rgb;
          gl_FragColor = vec4(s * (1.0 / 16.0), 1.0);
        }
      `,
    });

    this.bloomCompositeMat = new THREE.ShaderMaterial({
      toneMapped: false,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tScene: { value: null },
        tBloom: { value: null },
        uBloomIntensity: { value: 0.32 },
        uExposure: { value: 1.05 },
      },
      vertexShader: fullscreenVert,
      fragmentShader: `
        uniform sampler2D tScene;
        uniform sampler2D tBloom;
        uniform float uBloomIntensity;
        uniform float uExposure;
        varying vec2 vUv;

        const mat3 LINEAR_REC2020_TO_LINEAR_SRGB = mat3(
          vec3( 1.6605, -0.1246, -0.0182),
          vec3(-0.5876,  1.1329, -0.1006),
          vec3(-0.0728, -0.0083,  1.1187)
        );
        const mat3 LINEAR_SRGB_TO_LINEAR_REC2020 = mat3(
          vec3(0.6274, 0.0691, 0.0164),
          vec3(0.3293, 0.9195, 0.0880),
          vec3(0.0433, 0.0113, 0.8956)
        );
        vec3 agxDefaultContrastApprox(vec3 x) {
          vec3 x2 = x * x;
          vec3 x4 = x2 * x2;
          return + 15.5 * x4 * x2
            - 40.14 * x4 * x
            + 31.96 * x4
            - 6.868 * x2 * x
            + 0.4298 * x2
            + 0.1191 * x
            - 0.00232;
        }
        vec3 applyAgXToneMapping(vec3 color, float exposure) {
          const mat3 AgXInsetMatrix = mat3(
            vec3(0.856627153315983,  0.137318972929847,  0.11189821299995),
            vec3(0.0951212405381588, 0.761241990602591,  0.0767994186031903),
            vec3(0.0482516061458583, 0.101439036467562,  0.811302368396859)
          );
          const mat3 AgXOutsetMatrix = mat3(
            vec3( 1.1271005818144368, -0.1413297634984383, -0.14132976349843826),
            vec3(-0.11060664309660323, 1.157823702216272,  -0.11060664309660294),
            vec3(-0.016493938717834573,-0.016493938717834257, 1.2519364065950405)
          );
          const float AgxMinEv = -12.47393;
          const float AgxMaxEv =  4.026069;
          color *= exposure;
          color = LINEAR_SRGB_TO_LINEAR_REC2020 * color;
          color = AgXInsetMatrix * color;
          color = max(color, 1e-10);
          color = log2(color);
          color = clamp((color - AgxMinEv) / (AgxMaxEv - AgxMinEv), 0.0, 1.0);
          color = agxDefaultContrastApprox(color);
          color = AgXOutsetMatrix * color;
          color = pow(max(vec3(0.0), color), vec3(2.2));
          color = LINEAR_REC2020_TO_LINEAR_SRGB * color;
          return clamp(color, 0.0, 1.0);
        }
        vec3 linearToSrgb(vec3 c) {
          return mix(pow(c, vec3(0.41666)) * 1.055 - vec3(0.055), c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
        }
        void main() {
          vec3 sceneCol = max(vec3(0.0), texture2D(tScene, vUv).rgb);
          vec3 bloomCol = max(vec3(0.0), texture2D(tBloom, vUv).rgb);
          vec3 hdrColor = sceneCol + bloomCol * uBloomIntensity;
          vec3 mapped = applyAgXToneMapping(hdrColor, uExposure);
          vec3 srgb = linearToSrgb(mapped);
          float n1 = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
          float n2 = fract(sin(dot(gl_FragCoord.xy + vec2(17.0, 31.0), vec2(12.9898, 78.233))) * 43758.5453);
          float tpdf = (n1 + n2 - 1.0) * (0.5 / 255.0);
          gl_FragColor = vec4(clamp(srgb + tpdf, 0.0, 1.0), 1.0);
        }
      `,
    });

    this.bloomQuadGeo = new THREE.PlaneGeometry(2, 2);
    this.bloomOrthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.bloomQuadScene = new THREE.Scene();
    this.bloomQuadMesh = new THREE.Mesh(this.bloomQuadGeo, this.bloomPrefilterMat);
    this.bloomQuadMesh.frustumCulled = false;
    this.bloomQuadScene.add(this.bloomQuadMesh);

    const initW = Math.max(1, hostCanvas.clientWidth || 1280);
    const initH = Math.max(1, hostCanvas.clientHeight || 720);
    this.cssWidth = initW;
    this.cssHeight = initH;
    this.dynamicPixelRatio = this.getMaxPixelRatio();
    this.appliedPixelRatio = this.dynamicPixelRatio;
    this.updateQualityTier();
    this.camera = new THREE.PerspectiveCamera(58, initW / initH, 0.5, 4400);
    this.camera.updateProjectionMatrix();
    this.camera.position.set(3.6, 1.92, -4.6);
    this.camera.lookAt(0, 0.78, 0);

    // Shared cel-shading textures & base materials
    this.toonGradient = createToonGradientTexture();
    this.shadowTex = createContactShadowTexture();
    this.neonUnderglowTex = createNeonUnderglowTexture();
    // Single reusable procedural radial gradient texture for taillight flares & glow halos
    this.lampHaloTex = createLampHaloTexture();

    this.worldTextures = createWorldTextureSuite(roadAniso);

    this.sharedDarkTrimMat = this.trackMat(
      new THREE.MeshToonMaterial({ color: 0x1e293b, gradientMap: this.toonGradient })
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

    // Shared geometries reused across player rig & showroom
    this.sharedUnitBoxGeo = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    this.sharedShadowGeo = this.trackGeo(new THREE.PlaneGeometry(1, 1));
    this.sharedShadowGeo.rotateX(-Math.PI / 2);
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
        dithering: true,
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
              // Subtle high-altitude nocturnal pinpoint stars (radial sub-cell falloff eliminates blocky squares)
              if (h > 0.22 && uStarOpacity > 0.01) {
                vec2 starCoord = vec2(atan(dir.x, -dir.z) * 58.0, asin(clamp(dir.y, -1.0, 1.0)) * 58.0);
                vec2 starGrid = floor(starCoord);
                vec2 starLocal = fract(starCoord) - 0.5;
                float starHash = fract(sin(dot(starGrid, vec2(127.1, 311.7))) * 43758.5453);
                float starDot = 1.0 - smoothstep(0.03, 0.11, length(starLocal));
                float starVis = smoothstep(0.985, 0.998, starHash) * starDot * smoothstep(0.22, 0.52, h);
                col += vec3(0.76, 0.84, 0.96) * (starVis * 0.42 * uStarOpacity);
              }
              // Keep lower hemisphere seamlessly locked to exact FogExp2 horizon tone
              col = mix(col, uHorizonColor, smoothstep(0.01, -0.09, h));
              col = min(col, vec3(uMaxLuma));
            }
            gl_FragColor = vec4(col, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            // Subtle screen-space sRGB dither (±1.5/255) eliminates dark navy 8-bit gradient banding
            float skyNoise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            gl_FragColor.rgb = clamp(gl_FragColor.rgb + vec3((skyNoise - 0.5) * (3.0 / 255.0)), 0.0, 1.0);
          }
        `,
      })
    );
    const skyDomeMesh = new THREE.Mesh(skyDomeGeo, this.skyDomeMat);
    skyDomeMesh.frustumCulled = false;
    skyDomeMesh.renderOrder = -10;
    this.skyGroup.add(skyDomeMesh);
    this.scene.add(this.skyGroup);

    const asphaltPbr = this.worldTextures.asphalt;
    const asphaltAniso = Math.min(2, targetAniso);
    // Explicit colorSpace & LinearMipmapNearestFilter + max 2x anisotropy for mobile Adreno/Mali fillrate budget
    asphaltPbr.map.colorSpace = THREE.SRGBColorSpace;
    asphaltPbr.map.anisotropy = asphaltAniso;
    asphaltPbr.map.generateMipmaps = true;
    asphaltPbr.map.minFilter = THREE.LinearMipmapNearestFilter;
    asphaltPbr.map.needsUpdate = true;
    asphaltPbr.bumpMap.colorSpace = THREE.NoColorSpace;
    asphaltPbr.bumpMap.anisotropy = asphaltAniso;
    asphaltPbr.bumpMap.generateMipmaps = true;
    asphaltPbr.bumpMap.minFilter = THREE.LinearMipmapNearestFilter;
    asphaltPbr.bumpMap.needsUpdate = true;
    asphaltPbr.roughnessMap.colorSpace = THREE.NoColorSpace;
    asphaltPbr.roughnessMap.anisotropy = asphaltAniso;
    asphaltPbr.roughnessMap.generateMipmaps = true;
    asphaltPbr.roughnessMap.minFilter = THREE.LinearMipmapNearestFilter;
    asphaltPbr.roughnessMap.needsUpdate = true;

    this.rioRoadMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd8dde6,
        map: asphaltPbr.map,
        roughnessMap: asphaltPbr.roughnessMap,
        bumpMap: asphaltPbr.bumpMap,
        bumpScale: 0.028,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.18,
        emissive: 0x000000,
        emissiveIntensity: 0.0,
        fog: true,
      })
    );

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

    this.camera.add(this.speedLinesGroup);
    this.scene.add(this.camera);

    // Build Auto Modellista 3D Player Car container (GLB-only; red procedural fallback permanently removed)
    this.playerRoot = new THREE.Group();
    this.chassisGroup = new THREE.Group();
    this.playerGlbGroup = new THREE.Group();
    this.playerGlbGroup.visible = false;
    this.playerGlbWheelsGroup = new THREE.Group();
    this.playerGlbWheelsGroup.visible = false;
    this.chassisGroup.add(this.playerGlbGroup);
    this.playerRoot.add(this.chassisGroup, this.playerGlbWheelsGroup);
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

    // Stage 3: Build pre-allocated anime & weather VFX pools
    this.initAnimeVfxPools();
    this.initWeatherVfxPools();

    // Isolate all race-track/sky/scenery/VFX roots inside raceWorldGroup so Garage Showroom hides the track 100%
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
    this.rioWorld = new RioWorld3D({
      asphaltMaterial: this.rioRoadMat,
      maxAnisotropy: targetAniso,
    });
    this.rioWorld.setVisible(true);
    this.raceWorldGroup.add(this.rioWorld.group);
    this.scene.add(this.raceWorldGroup);
    this.garageShowroomGroup.visible = false;
    this.scene.add(this.garageShowroomGroup);
    this.initGarageShowroom(maxAniso);

    // Mount selected procedural 3D player vehicle instantaneously (zero external GLB / DRACOLoader)
    this.initFpsDebugBadge();
    this.initMangaSpeedLinesOverlay();
    this.preloadAiTextures();
    this.mountPlayerVehicleModel(this.activePlayerVehicleId);

    this.resize(initW, initH);

    // Real renderer.info telemetry hook (zero per-frame overhead; snapshot computed only on demand or frame 120)
    this.rioPerfGetter = () => this.getPerfSnapshot();
    if (typeof window !== 'undefined') {
      (
        window as unknown as {
          __rioPerf?: () => ReturnType<CelShadedRenderer3D['getPerfSnapshot']>;
        }
      ).__rioPerf = this.rioPerfGetter;
    }

    // Non-blocking WebGL2 shader pre-compilation after scene, lights, rioWorld and player car are mounted
    if (typeof this.renderer.compileAsync === 'function') {
      void this.renderer.compileAsync(this.scene, this.camera).catch(() => {});
      void this.renderer.compileAsync(this.bloomQuadScene, this.bloomOrthoCam).catch(() => {});
    }
  }

  private applyVehicleRimShader<T extends THREE.MeshToonMaterial | THREE.MeshStandardMaterial>(
    mat: T
  ): T {
    const rimUniforms = this.playerRimUniforms;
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
          if (!this.isRioTrackActive) {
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
    badge.textContent = `60 FPS · DPR ${this.appliedPixelRatio.toFixed(2)}x · BLOOM: ${this.bloomEnabled ? 'ON (half-res)' : 'OFF'} · T${this.qualityTier}`;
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
    // Lock #1 VW Gol GTI 1993 to official Vermelho Colorado (#B21E24) "Saia e Blusa" across ALL showroom slots
    // (including LEMANS 64 / blackbird / shadow) and on Track — zero Cinza Spectrus override.
    void vehicleId;
    const colorIndex = 0;
    const maxAniso = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());

    let built: CadCarRig3D | null = null;
    try {
      built = buildCadCar3D(CAR_BLUEPRINTS_BR.gol_gti_1993, {
        colorIndex,
        maxAnisotropy: maxAniso,
      });
    } catch (err) {
      console.error(`[renderer3d] Failed to build CAD Gol GTI 1993:`, err);
      built = null;
    }

    if (!built) {
      this.playerModelSettled = true;
      this.playerModelReadyPromise = Promise.resolve();
      this.hidePlayerLoadingBadge();
      return false;
    }

    // Strict WebGL2 cleanup order: detach previous car from scene graph BEFORE calling .dispose()
    this.playerGlbGroup.clear();
    this.playerGlbWheelsGroup.clear();

    if (prevBuilt) {
      prevBuilt.dispose();
    }
    this.activeBuiltCar = built;

    // Apply active PMREM envMap EXCLUSIVELY to car materials (initial bind compiles USE_ENVMAP once)
    const bindCarEnvMap = (root: THREE.Object3D, envTex: THREE.Texture, firstBind: boolean): void => {
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (let i = 0; i < mats.length; i++) {
          const m = mats[i];
          if (m instanceof THREE.MeshStandardMaterial) {
            m.envMap = envTex;
            if (firstBind) m.needsUpdate = true;
          }
        }
      });
    };
    bindCarEnvMap(built.bodyGroup, this.activeCarEnvMap, true);
    bindCarEnvMap(built.wheelsGroup, this.activeCarEnvMap, true);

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
      mesh.visible = false;
    }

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
    this.playerShadowMesh.visible = false;
    this.playerTailHaloLeft.visible = !this.inspectModeActive;
    this.playerTailHaloRight.visible = !this.inspectModeActive;
    this.hidePlayerLoadingBadge();
    return true;
  }

  private applyActiveCarEnvMap(envTex: THREE.Texture): void {
    if (this.activeCarEnvMap === envTex) return;
    this.activeCarEnvMap = envTex;
    const car = this.activeBuiltCar;
    if (!car) return;
    const assignEnv = (root: THREE.Object3D) => {
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (let i = 0; i < mats.length; i++) {
          const m = mats[i];
          if (m instanceof THREE.MeshStandardMaterial && m.envMap !== null) {
            m.envMap = envTex;
          }
        }
      });
    };
    assignEnv(car.bodyGroup);
    assignEnv(car.wheelsGroup);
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
    this.showroomCamScratch.camY = lookY + (baseCamY - lookY) * fovDistFactor;
    this.showroomCamScratch.camZ = baseCamZ * fovDistFactor;
    this.showroomCamScratch.lookY = lookY;
    this.showroomCamScratch.fov = fov;
    return this.showroomCamScratch;
  }

  private initGarageShowroom(maxAniso: number): void {
    const showroom = this.garageShowroomGroup;
    const floorY = -0.08;

    // Procedural showroom textures (tracked for clean dispose)
    const turntableDeckTex = createTurntableDeckTexture(maxAniso);
    const turntableRoughnessTex = createTurntableRoughnessTexture(maxAniso);
    const turntableHaloTex = createTurntableHaloTexture();
    const showroomFloorReflTex = createShowroomFloorReflectionTexture(maxAniso);
    const spotlightConeTex = createSpotlightConeTexture();
    const showroomBacklightTex = createShowroomBacklightTexture();
    this.disposableTextures.push(
      turntableDeckTex,
      turntableRoughnessTex,
      turntableHaloTex,
      showroomFloorReflTex,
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
        roughness: 1.0, // roughnessMap encodes concentric brushed rings strictly in [0.18..0.38]
        metalness: 0.42,
        envMap: this.studioEnvMapTarget.texture,
        envMapIntensity: 1.45,
      })
    );
    const plinthGeo = this.trackGeo(new THREE.CylinderGeometry(2.94, 3.08, 0.08, 48));
    const plinthMesh = new THREE.Mesh(plinthGeo, [deckSideMat, deckTopMat, deckSideMat]);
    plinthMesh.position.set(0, -0.04, 0);
    turntableGroup.add(plinthMesh);

    // Showroom-exclusive soft floor reflection decal (y = 0.005 m, hidden on Track -> +0 draw calls on Track!)
    const floorReflGeo = this.trackGeo(new THREE.PlaneGeometry(4.6, 5.4));
    floorReflGeo.rotateX(-Math.PI / 2);
    const floorReflMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: showroomFloorReflTex,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const floorReflMesh = new THREE.Mesh(floorReflGeo, floorReflMat);
    floorReflMesh.name = 'showroom_floorCarReflection';
    floorReflMesh.position.set(0, 0.005, 0);
    floorReflMesh.renderOrder = 0;
    this.garageFloorReflectionMesh = floorReflMesh;
    turntableGroup.add(floorReflMesh);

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

    // Freeze static garage showroom meshes & disable shadow flags (skip rotating turntable group)
    const turntable = this.garageTurntableGroup;
    showroom.traverse((obj) => {
      obj.castShadow = false;
      obj.receiveShadow = false;
      if (obj === showroom || obj === turntable) return;
      let ancestor = obj.parent;
      while (ancestor && ancestor !== showroom) {
        if (ancestor === turntable) return;
        ancestor = ancestor.parent;
      }
      obj.matrixAutoUpdate = false;
      obj.updateMatrix();
    });
    showroom.updateMatrixWorld(true);
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.disposableGeometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.disposableMaterials.push(mat);
    return mat;
  }

  // ==================== PLAYER 3D NITRO EXHAUST FLAME RIG (BLUE / ORANGE) ====================

  private buildPlayerCarModel(): void {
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
        color: 0xcfe2ff,
        transparent: true,
        opacity: 0.36,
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

    // 2. Stretched Anime Sparks (guardrail scrape)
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
    baseScale: number,
    colorHex = 0xe8e8e8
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
    p.mat.color.setHex(colorHex);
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


  // ==================== DYNAMIC RESOLUTION, QUALITY TIER & OUTLINE CULLING ====================

  private detectMobileDevice(): boolean {
    if (typeof window === 'undefined') return false;
    const isCoarsePointer =
      typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    const isMobileUa =
      typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    const hasTouch = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
    const compactShortSide = Math.min(window.innerWidth, window.innerHeight) <= 920;
    return isCoarsePointer || isMobileUa || hasTouch || compactShortSide;
  }

  private getMaxPixelRatio(): number {
    if (this.isSoftwareGl) return 1;
    if (typeof window === 'undefined') return 1;
    const rawDpr = Math.max(0.5, window.devicePixelRatio || 1);
    const maxCap = rawDpr >= 2.0 && this.drsUnlocked2x ? 2.0 : 1.75;
    return Math.min(rawDpr, maxCap);
  }

  private clampPixelRatio(value: number, maxDpr: number): number {
    const minDpr = Math.min(1.15, maxDpr);
    const rounded = Math.round(value * 100) / 100;
    return Math.max(minDpr, Math.min(maxDpr, rounded));
  }

  private updateQualityTier(): void {
    if (this.appliedPixelRatio < 1.1) {
      this.qualityTier = 0;
    } else if (this.appliedPixelRatio < 1.45) {
      this.qualityTier = 1;
    } else {
      this.qualityTier = 2;
    }
  }

  private resizeBloomTargets(): void {
    if (!this.bloomEnabled) return;
    this.renderer.getDrawingBufferSize(this.bloomDrawBufSizeScratch);
    const w = Math.max(1, Math.round(this.bloomDrawBufSizeScratch.x));
    const h = Math.max(1, Math.round(this.bloomDrawBufSizeScratch.y));
    if (w === this.bloomRtWidth && h === this.bloomRtHeight) return;
    this.bloomRtWidth = w;
    this.bloomRtHeight = h;

    this.bloomSceneRT.setSize(w, h);
    this.bloomSceneTexelSize.set(1 / w, 1 / h);

    for (let i = 0; i < 4; i++) {
      const mw = Math.max(1, w >> (i + 1));
      const mh = Math.max(1, h >> (i + 1));
      this.bloomMipRTs[i].setSize(mw, mh);
      this.bloomMipTexelSizes[i].set(1 / mw, 1 / mh);
    }
  }

  private applyRendererResolution(cssWidth: number, cssHeight: number, dpr: number): void {
    const fixedDpr = this.clampPixelRatio(dpr, this.getMaxPixelRatio());
    this.appliedPixelRatio = fixedDpr;
    this.renderer.setPixelRatio(fixedDpr);
    this.renderer.setSize(cssWidth, cssHeight, false);
    this.resizeBloomTargets();
    this.updateQualityTier();
  }

  private updateDynamicResolution(dtInput: number): void {
    const frameDt = Math.max(
      0.001,
      Math.min(0.25, Number.isFinite(dtInput) && dtInput > 0 ? dtInput : 1 / 60)
    );
    this.emaDt = this.emaDt + 0.05 * (frameDt - this.emaDt);
    const avgFps = 1 / this.emaDt;
    this.estimatedFps = avgFps;

    const frameMs = frameDt * 1000;
    this.drsEmaFrameMs += 0.12 * (frameMs - this.drsEmaFrameMs);
    this.drsEvalAccumSec += frameDt;

    if (!this.isSoftwareGl && this.drsEvalAccumSec >= 0.5) {
      this.drsEvalAccumSec = 0;
      const rawDpr = typeof window !== 'undefined' ? Math.max(0.5, window.devicePixelRatio || 1) : 1;
      if (rawDpr >= 2.0 && this.drsEmaFrameMs < 10.5) {
        this.drsFastStreak++;
        if (this.drsFastStreak >= 2) {
          this.drsUnlocked2x = true;
        }
      } else {
        this.drsFastStreak = 0;
        if (this.drsEmaFrameMs > 14.5) {
          this.drsUnlocked2x = false;
        }
      }

      const maxDpr = this.getMaxPixelRatio();
      const minDpr = Math.min(1.15, maxDpr);
      let nextDpr = this.dynamicPixelRatio;
      if (this.drsEmaFrameMs > 17.4) {
        nextDpr = Math.max(minDpr, nextDpr - 0.12);
      } else if (this.drsEmaFrameMs < 13.0) {
        nextDpr = Math.min(maxDpr, nextDpr + 0.08);
      }
      this.dynamicPixelRatio = this.clampPixelRatio(nextDpr, maxDpr);

      if (Math.abs(this.dynamicPixelRatio - this.appliedPixelRatio) >= 0.08) {
        this.applyRendererResolution(this.cssWidth, this.cssHeight, this.dynamicPixelRatio);
      }
    }

    if (this.fpsDebugBadge) {
      this.fpsBadgeUpdateAccum += frameDt;
      if (this.fpsBadgeUpdateAccum >= 0.25) {
        this.fpsBadgeUpdateAccum = 0;
        const fpsInt = Math.round(this.estimatedFps);
        if (fpsInt !== this.lastDisplayedFps || this.appliedPixelRatio !== this.lastDisplayedDpr) {
          this.lastDisplayedFps = fpsInt;
          this.lastDisplayedDpr = this.appliedPixelRatio;
          this.fpsDebugBadge.textContent =
            `${fpsInt} FPS · DPR ${this.appliedPixelRatio.toFixed(2)}x · BLOOM: ${this.bloomEnabled ? 'ON (half-res)' : 'OFF'} · T${this.qualityTier}`;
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
    this.dynamicPixelRatio = this.clampPixelRatio(this.dynamicPixelRatio, maxDpr);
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
    if (activeRioRendererRef === this) {
      activeRioRendererRef = null;
    }
    this.hidePlayerLoadingBadge();
    this.disposeFpsDebugBadge();
    this.disposeMangaSpeedLinesOverlay();

    if (typeof window !== 'undefined') {
      const win = window as unknown as {
        __rioPerf?: () => ReturnType<CelShadedRenderer3D['getPerfSnapshot']>;
      };
      if (win.__rioPerf === this.rioPerfGetter) {
        delete win.__rioPerf;
      }
    }

    // Strict WebGL2 cleanup order: detach meshes/groups from Scene graph FIRST, then .dispose() GPU resources
    this.playerGlbGroup.clear();
    this.playerGlbWheelsGroup.clear();
    this.camera.remove(this.speedLinesGroup);
    this.raceWorldGroup.remove(this.rioWorld.group);
    this.raceWorldGroup.clear();
    this.garageShowroomGroup.clear();
    this.bloomQuadScene.clear();
    while (this.scene.children.length > 0) {
      this.scene.remove(this.scene.children[this.scene.children.length - 1]);
    }
    this.scene.environment = null;
    this.scene.fog = null;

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
    this.studioEnvMapTarget.dispose();
    this.nightRioEnvMapTarget.dispose();
    this.cityNightEnvMapTarget.dispose();
    this.bloomSceneRT.dispose();
    for (let i = 0; i < this.bloomMipRTs.length; i++) {
      this.bloomMipRTs[i].dispose();
    }
    this.bloomQuadGeo.dispose();
    this.bloomPrefilterMat.dispose();
    this.bloomDownsampleMat.dispose();
    this.bloomUpsampleMat.dispose();
    this.bloomCompositeMat.dispose();
    this.shadowTex.dispose();
    this.neonUnderglowTex.dispose();
    this.lampHaloTex.dispose();
    this.skyboxFallbackTex.dispose();
    this.worldTextures.dispose();
    this.rioWorld.dispose();

    this.renderer.dispose();
    if (this.canvas.parentElement) {
      this.canvas.parentElement.removeChild(this.canvas);
    }
  }

  public rotateFreeCamera(deltaYawRad: number, deltaPitchRad: number): void {
    if (!Number.isFinite(deltaYawRad) || !Number.isFinite(deltaPitchRad)) return;
    this.freeCamYaw += deltaYawRad;
    this.freeCamPitch = THREE.MathUtils.clamp(
      this.freeCamPitch + deltaPitchRad,
      -CelShadedRenderer3D.FREE_CAM_PITCH_LIMIT_RAD,
      CelShadedRenderer3D.FREE_CAM_PITCH_LIMIT_RAD
    );
  }

  public getDebugTelemetry(): RioDebugTelemetry {
    return this.debugTelemetrySnapshot;
  }

  public isInspectModeActive(): boolean {
    return this.inspectModeActive;
  }

  public setInspectMode(enabled: boolean): void {
    this.inspectSteerRad = 0;
    this.inspectBrakeActive = false;
    this.inspectNitroActive = false;
    this.localBackfireTimer = 0;
    // S2-C.37: Zera halos traseiros aditivos e partículas residuais de spray/fumaça ao alternar Modo 360° (0 alocações)
    if (enabled) {
      this.playerTailHaloLeft.visible = false;
      this.playerTailHaloRight.visible = false;
      this.playerBrakeHaloMesh.visible = false;
      this.playerNitroGroup.visible = false;
    }
    this.waterSprayEmitAccum = 0;
    for (let i = 0; i < this.waterSprayPool.length; i++) {
      const s = this.waterSprayPool[i];
      s.active = false;
      s.mesh.visible = false;
    }
    this.driftSmokeEmitAccum = 0;
    for (let i = 0; i < this.driftSmokePool.length; i++) {
      const s = this.driftSmokePool[i];
      s.active = false;
      s.mesh.visible = false;
    }
    if (enabled) {
      this.inspectModeActive = true;
      this.inspectInitialized = false;
      this.camActiveTrauma = 0;
      this.setInspectPreset('general');
    } else {
      this.inspectModeActive = false;
      this.inspectInitialized = false;
      this.hasRaceCamInitialized = false;
    }
  }

  public orbitInspectCamera(deltaYawRad: number, deltaPitchRad: number): void {
    if (!this.inspectModeActive) return;
    if (!Number.isFinite(deltaYawRad) || !Number.isFinite(deltaPitchRad)) return;
    this.inspectYaw += deltaYawRad;
    this.inspectPitch = THREE.MathUtils.clamp(
      this.inspectPitch + deltaPitchRad,
      CelShadedRenderer3D.INSPECT_PITCH_MIN,
      CelShadedRenderer3D.INSPECT_PITCH_MAX
    );
  }

  public zoomInspectCamera(deltaRadiusM: number): void {
    if (!this.inspectModeActive || !Number.isFinite(deltaRadiusM)) return;
    this.inspectRadius = THREE.MathUtils.clamp(
      this.inspectRadius + deltaRadiusM,
      CelShadedRenderer3D.INSPECT_RADIUS_MIN,
      CelShadedRenderer3D.INSPECT_RADIUS_MAX
    );
  }

  public setInspectRadius(radiusM: number): void {
    if (!this.inspectModeActive || !Number.isFinite(radiusM)) return;
    this.inspectRadius = THREE.MathUtils.clamp(
      radiusM,
      CelShadedRenderer3D.INSPECT_RADIUS_MIN,
      CelShadedRenderer3D.INSPECT_RADIUS_MAX
    );
  }

  public setInspectPreset(preset: InspectCameraPreset): void {
    if (preset === 'wheel') {
      this.inspectYaw = 2.12;
      this.inspectPitch = 0.16;
      this.inspectRadius = 3.55;
    } else if (preset === 'rear') {
      this.inspectYaw = -0.24;
      this.inspectPitch = 0.19;
      this.inspectRadius = 4.1;
    } else {
      this.inspectYaw = 2.48;
      this.inspectPitch = 0.26;
      this.inspectRadius = 4.6;
    }
  }

  public setInspectAuditOverrides(overrides: Partial<InspectAuditOverrides>): void {
    if (!this.inspectModeActive) return;
    if (typeof overrides.steerRad === 'number' && Number.isFinite(overrides.steerRad)) {
      const maxSteerRad = THREE.MathUtils.degToRad(28);
      this.inspectSteerRad = THREE.MathUtils.clamp(overrides.steerRad, -maxSteerRad, maxSteerRad);
    }
    if (typeof overrides.brake === 'boolean') {
      this.inspectBrakeActive = overrides.brake;
    }
    if (typeof overrides.nitro === 'boolean') {
      this.inspectNitroActive = overrides.nitro;
    }
  }

  private updateFreeCamNearestS(): void {
    const cx = this.freeCamPos.x;
    const cz = this.freeCamPos.z;
    const lapLen = RIO_SPLINE_LENGTH_METERS;
    const probe = this.freeCamProbeFrame;

    // Coarse scan around Rio spline (80 m step) + fine refinement (10 m step), zero allocations
    let bestS = this.freeCamNearestS;
    let bestDistSq = Infinity;
    for (let s = 0; s < lapLen; s += 80) {
      sampleRioSplineInto(probe, s);
      const dx = probe.posX - cx;
      const dz = probe.posZ - cz;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestS = s;
      }
    }

    let refinedS = bestS;
    for (let offset = -70; offset <= 70; offset += 10) {
      const s = ((bestS + offset) % lapLen + lapLen) % lapLen;
      sampleRioSplineInto(probe, s);
      const dx = probe.posX - cx;
      const dz = probe.posZ - cz;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        refinedS = s;
      }
    }
    this.freeCamNearestS = refinedS;
  }

  // ==================== WORLD-SPACE ATMOSPHERE & BIOME UPDATES ====================

  private updateBiomePalette(state: Renderer3DFrameState): void {
    if (isRioCircuitTrack(state.trackId)) {
      this.isRioTrackActive = true;
      this.biomePaletteDirty = true;
      const effectiveS =
        state.camera.freeCamActive && this.freeCamInitialized
          ? this.freeCamNearestS
          : state.distanceMeters;
      sampleRioAtmosphereInto(this.rioAtmosScratch, effectiveS);
      const a = this.rioAtmosScratch;
      const wrappedS = wrapRioLapMeters(effectiveS);
      const tunnelFactor = getRioTunnelFactor(wrappedS);
      this.rioTunnelFactor = tunnelFactor;

      // Atmosfera Noturna Carioca (Street Racing) lida de rioSceneConfig.ts
      const cfgL = RIO_SCENE_CONFIG.lighting;
      a.skyTopR = cfgL.skyTopLinear[0];
      a.skyTopG = cfgL.skyTopLinear[1];
      a.skyTopB = cfgL.skyTopLinear[2];
      a.skyMidR = cfgL.skyMidLinear[0];
      a.skyMidG = cfgL.skyMidLinear[1];
      a.skyMidB = cfgL.skyMidLinear[2];
      a.skyHorR = cfgL.skyHorLinear[0];
      a.skyHorG = cfgL.skyHorLinear[1];
      a.skyHorB = cfgL.skyHorLinear[2];

      // FogExp2 azul-noturno profundo calibrado para camera.far = 4400 e oceano expandido
      a.fogR = cfgL.fogColorLinear[0];
      a.fogG = cfgL.fogColorLinear[1];
      a.fogB = cfgL.fogColorLinear[2];
      let rioFogDensity = cfgL.fogDensity;

      // HemisphereLight: céu noturno profundo + bounce urbano quente
      a.hemiSkyR = cfgL.hemiSkyLinear[0];
      a.hemiSkyG = cfgL.hemiSkyLinear[1];
      a.hemiSkyB = cfgL.hemiSkyLinear[2];
      a.hemiGndR = cfgL.hemiGroundLinear[0];
      a.hemiGndG = cfgL.hemiGroundLinear[1];
      a.hemiGndB = cfgL.hemiGroundLinear[2];
      a.hemiIntensity = cfgL.hemiIntensity;

      // DirectionalLight (luar): azul-prateado frio
      a.sunR = cfgL.sunLinear[0];
      a.sunG = cfgL.sunLinear[1];
      a.sunB = cfgL.sunLinear[2];
      a.sunIntensity = cfgL.sunIntensity;
      a.sunPosX = cfgL.sunPosition[0];
      a.sunPosY = cfgL.sunPosition[1];
      a.sunPosZ = cfgL.sunPosition[2];

      // AgXToneMapping exposure
      a.exposure = cfgL.agxExposure;
      a.headlightOpacity = 0.34;
      a.taillightBoost = 1.35;
      a.asphaltRoughness = 0.88;
      a.asphaltReflectTintR = 0.86;
      a.asphaltReflectTintG = 0.89;
      a.asphaltReflectTintB = 0.94;
      a.rimR = 0.62;
      a.rimG = 0.76;
      a.rimB = 0.96;
      a.rimStrength = 0.22;
      a.starOpacity = 0.85;

      if (tunnelFactor > 0.0005) {
        a.sunIntensity *= 1 - tunnelFactor * 0.88;
        a.hemiIntensity = a.hemiIntensity + (0.78 - a.hemiIntensity) * tunnelFactor;
        a.hemiSkyR = a.hemiSkyR + (0.74 - a.hemiSkyR) * tunnelFactor;
        a.hemiSkyG = a.hemiSkyG + (0.54 - a.hemiSkyG) * tunnelFactor;
        a.hemiSkyB = a.hemiSkyB + (0.30 - a.hemiSkyB) * tunnelFactor;
        a.hemiGndR = a.hemiGndR + (0.24 - a.hemiGndR) * tunnelFactor;
        a.hemiGndG = a.hemiGndG + (0.20 - a.hemiGndG) * tunnelFactor;
        a.hemiGndB = a.hemiGndB + (0.16 - a.hemiGndB) * tunnelFactor;
        a.fogR = a.fogR + (0.14 - a.fogR) * tunnelFactor;
        a.fogG = a.fogG + (0.12 - a.fogG) * tunnelFactor;
        a.fogB = a.fogB + (0.10 - a.fogB) * tunnelFactor;
        rioFogDensity = rioFogDensity + (0.0018 - rioFogDensity) * tunnelFactor;
        a.exposure = a.exposure + (cfgL.tunnelExposure - a.exposure) * tunnelFactor;
        a.headlightOpacity = a.headlightOpacity + (0.52 - a.headlightOpacity) * tunnelFactor;
        a.taillightBoost = a.taillightBoost + (1.65 - a.taillightBoost) * tunnelFactor;
        a.asphaltRoughness = 0.88;
        a.rimR = a.rimR + (1.0 - a.rimR) * tunnelFactor;
        a.rimG = a.rimG + (0.72 - a.rimG) * tunnelFactor;
        a.rimB = a.rimB + (0.32 - a.rimB) * tunnelFactor;
        a.rimStrength = a.rimStrength + (0.28 - a.rimStrength) * tunnelFactor;
        a.starOpacity *= 1 - tunnelFactor;
      }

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
      (uniforms.uGlowColor.value as THREE.Color).setHex(0x2d4a78);
      (uniforms.uSecondaryGlowColor.value as THREE.Color).setHex(0x4a3628);
      (uniforms.uGlowDir.value as THREE.Vector3).copy(RIO_MOON_DIR);
      uniforms.uGlowStrength.value = 0.42 * (1 - tunnelFactor * 0.85);
      uniforms.uMaxLuma.value = 0.72;
      uniforms.uStarOpacity.value = a.starOpacity;
      uniforms.uUseSkyboxTex.value = 0.0;

      // Dynamic Rio directional + hemisphere lighting + global nocturnal urban PMREM IBL
      this.scene.environment = this.cityNightEnvMapTarget.texture;
      this.scene.environmentIntensity = 0.22;
      this.hemiLight.color.setRGB(a.hemiSkyR, a.hemiSkyG, a.hemiSkyB, THREE.SRGBColorSpace);
      this.hemiLight.groundColor.setRGB(
        a.hemiGndR,
        a.hemiGndG,
        a.hemiGndB,
        THREE.SRGBColorSpace
      );
      // Regra Three.js r188: compensa ~40% a HemisphereLight para evitar dupla exposição difusa com o novo PMREM global
      this.hemiLight.intensity = a.hemiIntensity * 0.6;
      this.dirLight.color.setRGB(a.sunR, a.sunG, a.sunB, THREE.SRGBColorSpace);
      this.dirLight.intensity = a.sunIntensity;
      this.desiredExposure = a.exposure;
      this.renderer.toneMapping = THREE.AgXToneMapping;
      this.renderer.toneMappingExposure = a.exposure;

      const effectiveRainAtmos =
        state.weatherOverride === 'rain'
          ? true
          : state.weatherOverride !== 'auto'
            ? false
            : Boolean(state.hasRain);
      const dtAtmos = Math.max(0.001, Math.min(0.05, state.dt));
      const targetWet = effectiveRainAtmos && !state.isTunnel ? 1.0 : 0.0;
      this.smoothRainWetness +=
        (targetWet - this.smoothRainWetness) * (1.0 - Math.exp(-2.8 * dtAtmos));
      if (targetWet === 0 && this.smoothRainWetness < 0.0005) {
        this.smoothRainWetness = 0;
      }
      rioGlobalLightUniforms.uRainWetness.value = this.smoothRainWetness;

      this.rioRoadMat.color.setRGB(
        a.asphaltReflectTintR,
        a.asphaltReflectTintG,
        a.asphaltReflectTintB,
        THREE.SRGBColorSpace
      );
      this.rioRoadMat.roughness =
        this.smoothRainWetness > 0.01
          ? THREE.MathUtils.lerp(a.asphaltRoughness, 0.34, this.smoothRainWetness)
          : a.asphaltRoughness;
      this.rioRoadMat.metalness = 0.0;
      this.rioRoadMat.envMapIntensity = 0.18;

      this.playerRimUniforms.uRimColor.value.setRGB(
        a.rimR,
        a.rimG,
        a.rimB,
        THREE.SRGBColorSpace
      );
      this.playerRimUniforms.uRimStrength.value = a.rimStrength;

      this.fog.color.setRGB(a.fogR, a.fogG, a.fogB, THREE.SRGBColorSpace);
      this.fog.density =
        this.smoothRainWetness > 0.01
          ? rioFogDensity * THREE.MathUtils.lerp(1.0, 1.32, this.smoothRainWetness)
          : rioFogDensity;
      if (this.scene.background instanceof THREE.Color) {
        this.scene.background.setRGB(a.fogR, a.fogG, a.fogB, THREE.SRGBColorSpace);
      }

      this.rioWorld.setVisible(true);
      const liveShaderTimeSec = (performance.now() * 0.001) % 3600.0;
      this.rioWorld.update(liveShaderTimeSec, effectiveS, this.rioAtmosScratch);
      return;
    }

    this.rioTunnelFactor = 0;
    this.rioWorld.setVisible(false);
    if (!this.biomePaletteDirty && !this.isRioTrackActive) {
      return;
    }
    this.isRioTrackActive = false;
    this.biomePaletteDirty = false;

    const uniforms = this.skyDomeMat.uniforms;
    (uniforms.uHorizonColor.value as THREE.Color).set(state.skyPalette.bottom || NIGHT_FOG_HEX);
    (uniforms.uMidColor.value as THREE.Color).set(state.skyPalette.mid || 0x0c1934);
    (uniforms.uZenithColor.value as THREE.Color).set(state.skyTopOverride || state.skyPalette.top || 0x040814);
    (uniforms.uGlowColor.value as THREE.Color).set(state.skyPalette.haze || 0x284e88);
    (uniforms.uSecondaryGlowColor.value as THREE.Color).set(state.skyPalette.bottom || 0x6e4728);
    (uniforms.uGlowDir.value as THREE.Vector3).set(0.14, 0.05, -0.99).normalize();
    uniforms.uGlowStrength.value = 0.44;
    uniforms.uMaxLuma.value = 0.58;
    uniforms.uStarOpacity.value = state.nightAlpha;
    uniforms.uUseSkyboxTex.value = this.hasLoadedSkyboxTex ? 1.0 : 0.0;

    this.scene.environment = this.cityNightEnvMapTarget.texture;
    this.scene.environmentIntensity = 0.22;
    this.hemiLight.color.setHex(0xd4e6fa);
    this.hemiLight.groundColor.setHex(0x1b2436);
    this.hemiLight.intensity = 0.56 * 0.6;
    this.dirLight.color.setHex(0xfffaf2);
    this.dirLight.intensity = 1.48;
    this.dirLight.position.set(-14, 15, 10);
    this.desiredExposure = 1.06;
    this.renderer.toneMappingExposure = 1.06;

    this.playerRimUniforms.uRimColor.value.setHex(0xe8edf5);
    this.playerRimUniforms.uRimStrength.value = 0.08;

    this.fog.color.setHex(NIGHT_FOG_HEX);
    this.fog.density = FOG_EXP2_DENSITY_NIGHT;
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.setHex(NIGHT_FOG_HEX);
    }
  }

  // ==================== PLAYER 3D CAR & PULSO RING ====================

  private updatePlayerCar(state: Renderer3DFrameState): void {
    const p = state.player;
    const dt = Math.max(0.001, Math.min(0.05, state.dt));

    if (p.carColorHex && p.carColorHex !== this.lastPlayerPaintHex) {
      this.lastPlayerPaintHex = p.carColorHex;
    }

    const isShowroom = state.phase === 'title' || state.phase === 'garage';
    const isRio = isRioCircuitTrack(state.trackId);
    const freeWorld = !isShowroom && p.freeWorldActive;
    const rushActive = !isShowroom && (p.rushActive || freeWorld);
    const jumpHeight = isShowroom
      ? 0
      : rushActive
        ? Math.max(0, p.rushAltitudeM)
        : Math.max(0, p.jumpZ * 0.085);

    if (isShowroom) {
      this.playerRoadBasePos.set(0, 0, 0);
      this.playerWorldPos.set(0, 0, 0);
      this.playerForwardDir.set(0, 0, -1);
      this.playerRightDir.set(1, 0, 0);
      this.playerUpDir.set(0, 1, 0);
      this.playerRoot.position.set(0, 0, 0);
      // Dark nocturnal showroom rig: Front 3/4 Key Light + Rear-Upper Rim Light focused strictly on turntable center
      this.dirLight.position.set(-4.6, 5.8, 6.2);
      this.dirLight.target.position.set(0, 0.58, 0);
      this.dirLight.target.updateMatrixWorld();
      this.garageRimLight.position.set(2.4, 5.4, -6.2);
      this.garageRimLight.target.position.set(0, 0.72, 0);
      this.garageRimLight.target.updateMatrixWorld();
    } else if (freeWorld) {
      // state.worldY already includes roadHeightY + altitudeM (do NOT add rushAltitudeM again)
      sampleRioSplineInto(this.playerFrameScratch, state.distanceMeters);
      this.playerRoadBasePos.set(p.worldX, p.roadHeightY, p.worldZ);
      this.playerWorldPos.set(p.worldX, p.worldY, p.worldZ);

      const hx = -Math.sin(p.headingYaw);
      const hz = -Math.cos(p.headingYaw);
      this.freeRawFwdScratch.set(hx, 0, hz);
      if (this.freeRawFwdScratch.lengthSq() < 1e-6) {
        this.freeRawFwdScratch.set(0, 0, -1);
      } else {
        this.freeRawFwdScratch.normalize();
      }

      const airBlend = THREE.MathUtils.clamp((jumpHeight - 0.08) / 0.45, 0, 1);
      this.freeUpScratch.set(p.roadUpX, p.roadUpY, p.roadUpZ);
      if (this.freeUpScratch.lengthSq() < 1e-6) {
        this.freeUpScratch.set(0, 1, 0);
      } else {
        this.freeUpScratch.normalize();
      }
      if (airBlend > 0) {
        this.freeUpScratch.lerp(this.worldUpVec, airBlend).normalize();
      }

      this.freeRightScratch.crossVectors(this.freeRawFwdScratch, this.freeUpScratch);
      if (this.freeRightScratch.lengthSq() < 1e-6) {
        this.freeRightScratch.set(1, 0, 0);
      } else {
        this.freeRightScratch.normalize();
      }
      this.freeOrthoFwdScratch
        .crossVectors(this.freeUpScratch, this.freeRightScratch)
        .normalize();

      this.playerForwardDir.copy(this.freeOrthoFwdScratch);
      this.playerRightDir.copy(this.freeRightScratch);
      this.playerUpDir.copy(this.freeUpScratch);
      this.playerRoot.position.copy(this.playerWorldPos);

      // Align lunar directional light strictly with RIO_MOON_DIR across the entire Rio circuit
      if (isRio) {
        this.sunDirVec.copy(RIO_MOON_DIR);
      } else {
        this.sunDirVec
          .set(
            this.rioAtmosScratch.sunPosX,
            this.rioAtmosScratch.sunPosY,
            this.rioAtmosScratch.sunPosZ
          )
          .normalize();
      }
      this.dirLight.target.position.copy(this.playerWorldPos);
      this.dirLight.position.copy(this.playerWorldPos).addScaledVector(this.sunDirVec, 220);
      this.dirLight.target.updateMatrixWorld();
    } else {
      const lateralM = p.roadOffsetX * RIO_METERS_PER_PX;
      sampleRioSplineInto(this.playerFrameScratch, state.distanceMeters);
      sampleRioSurfaceAtInto(this.playerSurfaceScratch, state.distanceMeters, lateralM);
      const frame = this.playerFrameScratch;
      const surf = this.playerSurfaceScratch;

      this.playerRoadBasePos.set(surf.worldX, surf.worldY, surf.worldZ);
      this.playerWorldPos.set(surf.worldX, surf.worldY + jumpHeight, surf.worldZ);
      this.playerForwardDir.set(frame.tangentX, frame.tangentY, frame.tangentZ).normalize();
      this.playerRightDir.set(frame.rightX, frame.rightY, frame.rightZ).normalize();
      this.playerUpDir.set(frame.upX, frame.upY, frame.upZ).normalize();
      this.playerRoot.position.copy(this.playerWorldPos);

      // Align lunar directional light strictly with RIO_MOON_DIR across the entire Rio circuit
      if (isRio) {
        this.sunDirVec.copy(RIO_MOON_DIR);
      } else {
        this.sunDirVec
          .set(
            this.rioAtmosScratch.sunPosX,
            this.rioAtmosScratch.sunPosY,
            this.rioAtmosScratch.sunPosZ
          )
          .normalize();
      }
      this.dirLight.target.position.copy(this.playerWorldPos);
      this.dirLight.position.copy(this.playerWorldPos).addScaledVector(this.sunDirVec, 220);
      this.dirLight.target.updateMatrixWorld();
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

    let localPitch = 0;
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
      this.playerRoot.quaternion.identity();
      this.playerRoot.rotation.set(0, this.garageTurntableAngle, 0);
      this.chassisGroup.rotation.set(0, 0, 0);
      this.chassisGroup.position.y = 0;
    } else {
      const roadSlopePitch = Math.atan(this.playerFrameScratch.slopeGrade);
      if (freeWorld) {
        const airBlendPitch = THREE.MathUtils.clamp((jumpHeight - 0.08) / 0.45, 0, 1);
        localPitch = p.rushVisualPitch - (1 - airBlendPitch) * roadSlopePitch;
      } else {
        localPitch = rushActive ? p.rushVisualPitch - roadSlopePitch : 0;
      }
      const crashSpin = p.crashTimer > 0 ? p.crashTimer * 9.5 : 0;

      // Right-handed basis (right, up, -tangent) aligns local -Z with car/spline forward
      this.basisColZ.copy(this.playerForwardDir).negate();
      this.roadBasisMat4.makeBasis(this.playerRightDir, this.playerUpDir, this.basisColZ);
      this.roadQuat.setFromRotationMatrix(this.roadBasisMat4);

      SCRATCH_EULER.set(
        localPitch,
        freeWorld ? crashSpin : this.smoothBodyYaw + crashSpin,
        rushActive || freeWorld ? 0 : p.airborneRollAngle || 0,
        'YXZ'
      );
      this.localQuat.setFromEuler(SCRATCH_EULER);
      this.playerRoot.quaternion.copy(this.roadQuat).multiply(this.localQuat);

      if (rushActive) {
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
    }

    // Grounded contact shadow anchored strictly to asphalt y = roadY + 0.014 (aligned to road slope):
    // When built-in 256x512 AO decal is active on activeBuiltCar, hide legacy 5 shadow meshes (-5 draw calls!)
    const shadowScale = rushActive
      ? 1.0 + Math.min(0.45, jumpHeight * 0.048)
      : Math.max(0.45, 1 - jumpHeight * 0.09);
    const builtShadow = this.activeBuiltCar?.groundShadowMesh ?? null;
    const builtShadowMat = this.activeBuiltCar?.groundShadowMat ?? null;
    if (builtShadow && builtShadowMat) {
      this.playerShadowMesh.visible = false;
      for (let i = 0; i < this.playerWheelShadowMeshes.length; i++) {
        this.playerWheelShadowMeshes[i].visible = false;
      }
      builtShadow.visible = this.hasPlayerGlb;
      builtShadow.position.y = isShowroom ? 0.008 : -jumpHeight + 0.014;
      builtShadow.rotation.x = isShowroom ? 0 : -localPitch;
      const sc = isShowroom ? 1 : shadowScale;
      builtShadow.scale.set(sc, 1, sc);
      builtShadowMat.opacity = isShowroom
        ? 1.0
        : THREE.MathUtils.clamp(0.95 - jumpHeight * 0.22, 0.16, 0.95);
    } else {
      this.playerShadowMesh.visible = this.hasPlayerGlb;
      this.playerShadowMesh.position.y = isShowroom ? 0.004 : -jumpHeight + 0.025;
      this.playerShadowMesh.rotation.x = isShowroom ? 0 : -localPitch;
      this.playerShadowMesh.scale.set(
        this.playerShadowBaseW * (isShowroom ? 1 : shadowScale),
        1,
        this.playerShadowBaseL * (isShowroom ? 1 : shadowScale)
      );
      this.playerShadowMat.opacity = isShowroom
        ? 0.78
        : rushActive
          ? THREE.MathUtils.clamp(0.68 - jumpHeight * 0.16, 0.12, 0.68)
          : THREE.MathUtils.clamp(0.66 - jumpHeight * 0.16, 0.12, 0.66);

      const tireAoVisible = this.hasPlayerGlb && jumpHeight < 1.2;
      this.playerWheelShadowMat.opacity = THREE.MathUtils.clamp(0.92 - jumpHeight * 0.42, 0.0, 0.92);
      for (let i = 0; i < this.playerWheelShadowMeshes.length; i++) {
        const wheelShadow = this.playerWheelShadowMeshes[i];
        const spec = this.playerWheelShadowSpecs[i];
        wheelShadow.visible = tireAoVisible;
        if (tireAoVisible) {
          wheelShadow.position.set(spec.x, isShowroom ? 0.003 : -jumpHeight + 0.012, spec.z);
          wheelShadow.scale.set(spec.w * shadowScale, 1, spec.l * shadowScale);
        }
      }
    }

    // 2. Front steering (FL/FR strictly clamped to ±28° = ±0.4887 rad) & 4-wheel speed-synced rolling
    const speedMps = isShowroom ? 0 : p.speedKmh / 3.6;
    const wheelRadius =
      this.hasPlayerGlb && this.playerGlbWheelSpinPivots.length > 0
        ? this.playerGlbWheelRadius
        : CAR_BLUEPRINTS_BR.gol_gti_1993.Rw;
    this.wheelSpinRad = (this.wheelSpinRad + (speedMps / wheelRadius) * dt) % (Math.PI * 2);

    const maxFrontSteerRad = THREE.MathUtils.degToRad(
      this.activeBuiltCar?.spec.telemetry.maxSteerDeg ?? 28
    );
    const inspectActive = this.inspectModeActive && state.phase === 'playing';
    const targetFrontSteerRad = isShowroom
      ? 0
      : inspectActive
        ? THREE.MathUtils.clamp(this.inspectSteerRad, -maxFrontSteerRad, maxFrontSteerRad)
        : freeWorld
          ? THREE.MathUtils.clamp(p.steerAngleRad, -maxFrontSteerRad, maxFrontSteerRad)
          : THREE.MathUtils.clamp(
              -steerInput * 0.45 + driftSign * driftIntensity * 0.22,
              -maxFrontSteerRad,
              maxFrontSteerRad
            );
    const wheelSteerAlpha = 1 - Math.exp(-16 * dt);
    this.smoothWheelSteerRad += (targetFrontSteerRad - this.smoothWheelSteerRad) * wheelSteerAlpha;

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

    const effectiveNitro = p.nosActive || (inspectActive && this.inspectNitroActive);
    const showFlames =
      state.phase === 'playing' &&
      this.hasPlayerGlb &&
      (inspectActive
        ? effectiveNitro
        : effectiveNitro || p.shiftFlameTimer > 0 || this.localBackfireTimer > 0);
    this.playerNitroGroup.visible = showFlames;
    if (showFlames) {
      const oscA = 1 + 0.14 * Math.sin(state.animTime * 74);
      const oscB = 1 + 0.14 * Math.cos(state.animTime * 92 + 0.7);
      const baseLen = effectiveNitro ? 0.88 : 0.52;
      const wScale = effectiveNitro ? 0.86 : 0.66;
      const lenOuter = Math.min(1.04, baseLen * oscA);
      const lenMid = Math.min(1.02, baseLen * oscB);
      this.playerNitroOuterMat.opacity = effectiveNitro
        ? 0.56 + 0.08 * Math.sin(state.animTime * 64)
        : 0.38;
      this.playerNitroMidMat.opacity = effectiveNitro
        ? 0.68 + 0.08 * Math.cos(state.animTime * 78)
        : 0.44;
      this.playerBackfireGlowMat.color.setHex(effectiveNitro ? 0x38bdf8 : 0xff7a1a);
      this.playerBackfireGlowMat.opacity = effectiveNitro ? 0.64 : 0.48;
      const backfireGlowScale = effectiveNitro ? 0.86 + 0.16 * oscA : 0.68 + 0.14 * oscB;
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

    // Stage 3: Thin 2D Border Manga Speed Lines overlay (max opacity 0.45) + subtle 3D edge speed lines
    // Strictly suppressed whenever Free Camera (freeCamActive) or 360° Inspect Mode is active; automatically restored in race camera
    const freeCamActive = state.camera.freeCamActive;
    const suppressSpeedLines = freeCamActive || inspectActive;
    const speedRatio = p.maxSpeedKmh > 0 ? p.speedKmh / p.maxSpeedKmh : 0;
    if (this.mangaSpeedLinesOverlay) {
      const mangaFactor =
        !suppressSpeedLines && state.phase === 'playing' && speedRatio > 0.6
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
    const showLines = !suppressSpeedLines && state.phase === 'playing' && speedRatio > 0.7;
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
  }

  private updateVehicleLights(
    state: Renderer3DFrameState,
    isShowroom: boolean,
    dt: number
  ): void {
    const p = state.player;
    const isPlaying = state.phase === 'playing';
    const inspectBrake = isPlaying && this.inspectModeActive && this.inspectBrakeActive;
    const isBrakingOrDrifting =
      isPlaying &&
      (inspectBrake ||
        p.isBraking ||
        p.isDecelerating ||
        state.vfx.isDrifting ||
        Math.abs(p.driftAngle) > 0.12);

    const inRio = isRioCircuitTrack(state.trackId);
    const tunnelLightBoost = inRio ? this.rioTunnelFactor : 0;
    const targetFront = isShowroom ? 2.4 : 2.2 + tunnelLightBoost * 2.2;
    const targetRear = isShowroom
      ? 2.4
      : (isBrakingOrDrifting ? 4.2 : 2.2) + tunnelLightBoost * 0.65;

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
      for (let i = 0; i < built.taillightEmissiveMats.length; i++) {
        const mat = built.taillightEmissiveMats[i];
        if (mat !== built.rearLightMat) {
          mat.emissiveIntensity = this.smoothRearEmissive;
        }
      }
      const isReversing = isPlaying && (p.speedKmh < -0.5 || p.gear < 0);
      built.setReverseLightActive(isReversing);
      const dynamicBrakeIntensity = isShowroom
        ? 0.0
        : inspectBrake || (isPlaying && p.isBraking)
          ? 1.0
          : 0.0;
      built.setLightingState(dynamicBrakeIntensity, isShowroom);
    }

    // Secondary race-only taillight halos (hidden in Showroom and 360° Inspect Mode to prevent floating strips & ±90° FrontSide pop)
    const showTailHalos =
      !isShowroom && !this.inspectModeActive && this.hasPlayerGlb && p.crashTimer <= 0;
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

    // Secondary brake bloom plane behind rear cluster on active brake/drift in race (hidden in 360° Inspect Mode)
    const showBrakeHalo =
      !isShowroom &&
      !this.inspectModeActive &&
      this.hasPlayerGlb &&
      p.crashTimer <= 0 &&
      brakeBlend > 0.04;
    this.playerBrakeHaloMesh.visible = showBrakeHalo;
    if (showBrakeHalo) {
      this.playerBrakeHaloMat.opacity = brakeBlend * 0.44;
      const bScale = 0.92 + brakeBlend * 0.32;
      this.playerBrakeHaloMesh.scale.set(bScale, bScale, 1);
    }
  }

  // ==================== LANDSCAPE WIDESCREEN CHASE & SHOWROOM CAMERA ====================

  private updateCamera(state: Renderer3DFrameState): void {
    const dt = Math.max(0.001, Math.min(0.05, state.dt));
    const p = state.player;
    const camIn = state.camera;

    if (state.phase === 'title' || state.phase === 'garage') {
      this.freeCamInitialized = false;
      this.camActiveTrauma = 0;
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
        this.hasRaceCamInitialized = false;
      } else {
        const showroomAlpha = 1 - Math.exp(-10 * dt);
        this.camSmoothedX += (0 - this.camSmoothedX) * showroomAlpha;
        this.camSmoothedY += (rig.camY - this.camSmoothedY) * showroomAlpha;
        this.camSmoothedZ += (rig.camZ - this.camSmoothedZ) * showroomAlpha;
        this.camSmoothedFov += (rig.fov - this.camSmoothedFov) * showroomAlpha;
        this.camSmoothedRoll += (0 - this.camSmoothedRoll) * showroomAlpha;
        this.camLookY += (rig.lookY - this.camLookY) * showroomAlpha;
      }

      if (Math.abs(this.camera.fov - this.camSmoothedFov) > 0.02 || enteringShowroom) {
        this.camera.fov = this.camSmoothedFov;
        this.camera.updateProjectionMatrix();
      }
      this.camera.position.set(this.camSmoothedX, this.camSmoothedY, this.camSmoothedZ);
      this.camera.lookAt(0, this.camLookY, 0);
      this.camBasePos.copy(this.camera.position);
      this.camBaseQuat.copy(this.camera.quaternion);
      this.lastCameraPhase = state.phase;
      return;
    }

    // Free Inspection Camera (zero per-frame allocations, seamless entry/exit, strictly ZERO shake)
    if (camIn.freeCamActive) {
      this.camActiveTrauma = 0;
      if (!this.freeCamInitialized) {
        this.freeCamPos.copy(this.hasRaceCamInitialized ? this.camBasePos : this.camera.position);
        this.freeCamEuler.setFromQuaternion(
          this.hasRaceCamInitialized ? this.camBaseQuat : this.camera.quaternion,
          'YXZ'
        );
        this.freeCamYaw = this.freeCamEuler.y;
        this.freeCamPitch = THREE.MathUtils.clamp(
          this.freeCamEuler.x,
          -CelShadedRenderer3D.FREE_CAM_PITCH_LIMIT_RAD,
          CelShadedRenderer3D.FREE_CAM_PITCH_LIMIT_RAD
        );
        this.freeCamNearestS = state.distanceMeters;
        this.freeCamInitialized = true;
      }

      this.freeCamEuler.set(this.freeCamPitch, this.freeCamYaw, 0, 'YXZ');
      this.freeCamQuat.setFromEuler(this.freeCamEuler);

      this.freeCamForward.set(0, 0, -1).applyQuaternion(this.freeCamQuat);
      this.freeCamRight.set(1, 0, 0).applyQuaternion(this.freeCamQuat);

      const moveSpeed =
        CelShadedRenderer3D.FREE_CAM_BASE_SPEED_MPS * Math.max(1, camIn.freeCamSpeedMult);
      if (camIn.freeCamMoveForward !== 0) {
        this.freeCamPos.addScaledVector(
          this.freeCamForward,
          camIn.freeCamMoveForward * moveSpeed * dt
        );
      }
      if (camIn.freeCamMoveRight !== 0) {
        this.freeCamPos.addScaledVector(
          this.freeCamRight,
          camIn.freeCamMoveRight * moveSpeed * dt
        );
      }
      if (camIn.freeCamMoveUp !== 0) {
        this.freeCamPos.y += camIn.freeCamMoveUp * moveSpeed * 0.78 * dt;
      }
      this.freeCamPos.y = THREE.MathUtils.clamp(this.freeCamPos.y, -4, 650);

      this.camera.position.copy(this.freeCamPos);
      this.camera.quaternion.copy(this.freeCamQuat);
      this.camBasePos.copy(this.freeCamPos);
      this.camBaseQuat.copy(this.freeCamQuat);
      const inspectFov = 58;
      if (Math.abs(this.camera.fov - inspectFov) > 0.02) {
        this.camera.fov = inspectFov;
        this.camera.updateProjectionMatrix();
      }
      this.skyGroup.position.copy(this.camera.position);
      if (this.isRioTrackActive) {
        this.updateFreeCamNearestS();
      }
      this.lastCameraPhase = state.phase;
      return;
    }

    if (this.freeCamInitialized) {
      this.freeCamInitialized = false;
      this.hasRaceCamInitialized = false;
    }

    // 360° Orbital Car Inspection Mode (locked on car center, damped orbit, zero shake, zero allocs)
    if (this.inspectModeActive && state.phase === 'playing') {
      this.camActiveTrauma = 0;
      if (!this.inspectInitialized) {
        this.smoothInspectYaw = this.inspectYaw;
        this.smoothInspectPitch = this.inspectPitch;
        this.smoothInspectRadius = this.inspectRadius;
        this.inspectInitialized = true;
      } else {
        const inspectAlpha = 1 - Math.exp(-12 * dt);
        this.smoothInspectYaw += (this.inspectYaw - this.smoothInspectYaw) * inspectAlpha;
        this.smoothInspectPitch += (this.inspectPitch - this.smoothInspectPitch) * inspectAlpha;
        this.smoothInspectRadius += (this.inspectRadius - this.smoothInspectRadius) * inspectAlpha;
      }

      const targetX = this.playerWorldPos.x;
      const targetY = this.playerWorldPos.y + 0.72;
      const targetZ = this.playerWorldPos.z;

      SCRATCH_V3_A.set(this.playerForwardDir.x, 0, this.playerForwardDir.z);
      if (SCRATCH_V3_A.lengthSq() < 1e-6) {
        SCRATCH_V3_A.set(0, 0, -1);
      } else {
        SCRATCH_V3_A.normalize();
      }
      SCRATCH_V3_B.set(-SCRATCH_V3_A.z, 0, SCRATCH_V3_A.x);

      const cosP = Math.cos(this.smoothInspectPitch);
      const sinP = Math.sin(this.smoothInspectPitch);
      const cosY = Math.cos(this.smoothInspectYaw);
      const sinY = Math.sin(this.smoothInspectYaw);
      const horizR = this.smoothInspectRadius * cosP;

      const camX = targetX + (-SCRATCH_V3_A.x * cosY + SCRATCH_V3_B.x * sinY) * horizR;
      const camZ = targetZ + (-SCRATCH_V3_A.z * cosY + SCRATCH_V3_B.z * sinY) * horizR;
      const camY = Math.max(
        this.playerRoadBasePos.y + 0.35,
        targetY + this.smoothInspectRadius * sinP
      );

      this.camera.position.set(camX, camY, camZ);
      this.camera.lookAt(targetX, targetY, targetZ);
      this.camBasePos.copy(this.camera.position);
      this.camBaseQuat.copy(this.camera.quaternion);
      const inspectOrbitFov = 48;
      if (Math.abs(this.camera.fov - inspectOrbitFov) > 0.02) {
        this.camera.fov = inspectOrbitFov;
        this.camera.updateProjectionMatrix();
      }
      this.skyGroup.position.copy(this.camera.position);
      this.freeCamNearestS = state.distanceMeters;
      this.lastCameraS = state.distanceMeters;
      this.camLastPlayerWorldPos.copy(this.playerWorldPos);
      this.lastCameraPhase = state.phase;
      return;
    }

    if (p.freeWorldActive) {
      const s = state.distanceMeters;
      const speedRatio = Math.max(0, Math.min(1, p.speedKmh / Math.max(180, p.maxSpeedKmh)));
      const baseDist = 6.8;
      const baseHeight = 2.15;
      const baseFov = 56;

      this.camCarFwdXZ.set(-Math.sin(p.headingYaw), 0, -Math.cos(p.headingYaw));
      if (this.camCarFwdXZ.lengthSq() < 1e-6) {
        this.camCarFwdXZ.set(0, 0, -1);
      } else {
        this.camCarFwdXZ.normalize();
      }

      const horizSpeed = Math.hypot(p.velX, p.velZ);
      if (horizSpeed > 4.0 && !p.isReversing) {
        this.camVelDirXZ.set(p.velX, 0, p.velZ).normalize();
        this.camDesiredFwdXZ
          .copy(this.camCarFwdXZ)
          .multiplyScalar(0.65)
          .addScaledVector(this.camVelDirXZ, 0.35);
        if (this.camDesiredFwdXZ.lengthSq() < 1e-6) {
          this.camDesiredFwdXZ.copy(this.camCarFwdXZ);
        } else {
          this.camDesiredFwdXZ.normalize();
        }
      } else {
        this.camDesiredFwdXZ.copy(this.camCarFwdXZ);
      }

      const worldJumpSq = this.camLastPlayerWorldPos.distanceToSquared(this.playerWorldPos);
      const shouldSnap =
        !this.hasRaceCamInitialized ||
        this.lastCameraPhase === 'title' ||
        this.lastCameraPhase === 'garage' ||
        ((this.lastCameraPhase === 'gameover' || this.lastCameraPhase === 'victory') &&
          state.phase === 'playing') ||
        worldJumpSq > 3600;

      if (shouldSnap) {
        this.camSmoothFwdXZ.copy(this.camDesiredFwdXZ);
        this.camLateralLag = 0;
        this.camSmoothedRoll = 0;
        this.rushCamAirLagY = 0;
        this.smoothBodyYaw = 0;
        this.smoothBodyRoll = 0;
        this.smoothBodyPitch = 0;
        this.camSmoothedFov = baseFov;
      } else {
        const fwdAlpha = 1 - Math.exp(-6.5 * dt);
        this.camSmoothFwdXZ.lerp(this.camDesiredFwdXZ, fwdAlpha);
        if (this.camSmoothFwdXZ.lengthSq() < 1e-6) {
          this.camSmoothFwdXZ.copy(this.camDesiredFwdXZ);
        } else {
          this.camSmoothFwdXZ.normalize();
        }
      }

      this.camRightXZ.crossVectors(this.camSmoothFwdXZ, this.worldUpVec);
      if (this.camRightXZ.lengthSq() < 1e-6) {
        this.camRightXZ.set(1, 0, 0);
      } else {
        this.camRightXZ.normalize();
      }

      const nitroPull = p.nosActive ? 0.72 : 0;
      const rushAltitude = Math.max(0, p.rushAltitudeM);
      const rushAirPullZ = !p.rushIsGrounded ? Math.min(1.15, rushAltitude * 0.14) : 0;
      const camDist = THREE.MathUtils.clamp(baseDist + nitroPull + rushAirPullZ, 6.8, 8.7);

      const targetAirLagY = p.rushIsGrounded
        ? THREE.MathUtils.clamp(p.rushSuspensionOffsetY * 0.25, -0.08, 0.05)
        : rushAltitude * 0.48;
      const airLagRate = !p.rushIsGrounded ? 2.4 : 6.8;
      if (!shouldSnap) {
        const airLagAlpha = 1 - Math.exp(-airLagRate * dt);
        this.rushCamAirLagY += (targetAirLagY - this.rushCamAirLagY) * airLagAlpha;
      }
      const camHeight = baseHeight + this.rushCamAirLagY;

      const speedFov = speedRatio * 5.8;
      const highSpeedFovExtra =
        p.speedKmh > 250 ? THREE.MathUtils.clamp((p.speedKmh - 250) / 100, 0, 1) * 3.0 : 0;
      const nitroFov = p.nosActive ? 2.2 : 0;
      const targetFov = THREE.MathUtils.clamp(
        baseFov + speedFov + highSpeedFovExtra + nitroFov,
        56,
        67
      );

      const steerClamped = THREE.MathUtils.clamp(p.steerAngle, -1, 1);
      if (shouldSnap) {
        this.camSmoothedFov = targetFov;
        this.camSmoothedRoll = 0;
      } else {
        const fovAlpha = 1 - Math.exp(-6.5 * dt);
        this.camSmoothedFov += (targetFov - this.camSmoothedFov) * fovAlpha;
        const targetCamRoll = THREE.MathUtils.clamp(
          -p.driftAngle * 0.02 - steerClamped * 0.008,
          -0.026,
          0.026
        );
        const rollAlpha = 1 - Math.exp(-6.2 * dt);
        this.camSmoothedRoll += (targetCamRoll - this.camSmoothedRoll) * rollAlpha;
      }

      // Compute clean unshaken base chase pose (trauma shake is applied ONLY right before renderer.render)
      this.camera.position
        .copy(this.playerRoadBasePos)
        .addScaledVector(this.camSmoothFwdXZ, -camDist);
      this.camera.position.y = Math.max(
        p.roadHeightY + 0.85,
        this.camera.position.y + camHeight
      );
      this.camSmoothedPos.copy(this.camera.position);

      this.camLookFwdXZ
        .copy(this.camSmoothFwdXZ)
        .multiplyScalar(0.55)
        .addScaledVector(this.camCarFwdXZ, 0.45);
      if (this.camLookFwdXZ.lengthSq() < 1e-6) {
        this.camLookFwdXZ.copy(this.camCarFwdXZ);
      } else {
        this.camLookFwdXZ.normalize();
      }
      this.camLookTarget
        .copy(this.playerRoadBasePos)
        .addScaledVector(this.camLookFwdXZ, 18);
      this.camLookTarget.y = p.roadHeightY + 1.15 + rushAltitude * 0.35;

      if (shouldSnap || Math.abs(this.camera.fov - this.camSmoothedFov) > 0.02) {
        this.camera.fov = this.camSmoothedFov;
        this.camera.updateProjectionMatrix();
      }

      this.camera.lookAt(this.camLookTarget);
      if (Math.abs(this.camSmoothedRoll) > 1e-4) {
        this.camera.rotateZ(this.camSmoothedRoll);
      }

      this.camBasePos.copy(this.camera.position);
      this.camBaseQuat.copy(this.camera.quaternion);
      this.camActiveTrauma = THREE.MathUtils.clamp(camIn.shakeTrauma, 0, 1);
      this.camShakeTime += dt;

      this.skyGroup.position.copy(this.camBasePos);
      this.lastCameraS = s;
      this.camLastPlayerWorldPos.copy(this.playerWorldPos);
      this.hasRaceCamInitialized = true;
      this.lastCameraPhase = state.phase;
      return;
    }

    const s = state.distanceMeters;
    const frame = this.playerFrameScratch;
    const surf = this.playerSurfaceScratch;
    const lateralM = p.roadOffsetX * RIO_METERS_PER_PX;
    const speedRatio = Math.max(0, Math.min(1, p.speedKmh / Math.max(180, p.maxSpeedKmh)));

    const baseDist = 6.9;
    const baseHeight = 2.18;
    const baseFov = 56;

    // Horizontal forward direction from current spline tangent (zero allocation)
    this.camTrackFwdXZ.set(frame.tangentX, 0, frame.tangentZ);
    if (this.camTrackFwdXZ.lengthSq() < 1e-6) {
      this.camTrackFwdXZ.set(0, 0, -1);
    } else {
      this.camTrackFwdXZ.normalize();
    }

    // Wrap-aware lap delta + world-space distance jump check for anti-teleport snap
    let deltaS = s - this.lastCameraS;
    const halfLap = RIO_SPLINE_LENGTH_METERS * 0.5;
    if (deltaS > halfLap) deltaS -= RIO_SPLINE_LENGTH_METERS;
    else if (deltaS < -halfLap) deltaS += RIO_SPLINE_LENGTH_METERS;
    const worldJumpSq = this.camLastPlayerWorldPos.distanceToSquared(this.playerWorldPos);

    const shouldSnap =
      !this.hasRaceCamInitialized ||
      this.lastCameraPhase === 'title' ||
      this.lastCameraPhase === 'garage' ||
      ((this.lastCameraPhase === 'gameover' || this.lastCameraPhase === 'victory') &&
        state.phase === 'playing') ||
      Math.abs(deltaS) > 100 ||
      worldJumpSq > 6400;

    if (shouldSnap) {
      this.camSmoothFwdXZ.copy(this.camTrackFwdXZ);
      this.camLateralLag = 0;
      this.camSmoothedRoll = 0;
      this.rushCamAirLagY = 0;
      this.smoothBodyYaw = 0;
      this.smoothBodyRoll = 0;
      this.smoothBodyPitch = 0;
      this.camSmoothedFov = baseFov;
    } else {
      const fwdAlpha = 1 - Math.exp(-7.5 * dt);
      this.camSmoothFwdXZ.lerp(this.camTrackFwdXZ, fwdAlpha);
      if (this.camSmoothFwdXZ.lengthSq() < 1e-6) {
        this.camSmoothFwdXZ.copy(this.camTrackFwdXZ);
      } else {
        this.camSmoothFwdXZ.normalize();
      }
    }

    this.camRightXZ.crossVectors(this.camSmoothFwdXZ, this.worldUpVec);
    if (this.camRightXZ.lengthSq() < 1e-6) {
      this.camRightXZ.set(1, 0, 0);
    } else {
      this.camRightXZ.normalize();
    }

    const nitroPull = p.nosActive ? 0.75 : 0;
    const rushAltitude = p.rushActive ? Math.max(0, p.rushAltitudeM) : 0;
    const rushAirPullZ =
      p.rushActive && !p.rushIsGrounded ? Math.min(1.2, rushAltitude * 0.14) : 0;
    const camDist = THREE.MathUtils.clamp(baseDist + nitroPull + rushAirPullZ, 6.9, 8.9);

    const isDriftingCam =
      state.vfx.isDrifting || state.vfx.skidDir !== 0 || Math.abs(p.driftAngle) > 0.08;
    const steerClamped = THREE.MathUtils.clamp(p.steerAngle, -1, 1);
    const targetLag = THREE.MathUtils.clamp(
      -p.driftAngle * 0.62 - steerClamped * 0.2 - camIn.currentCurvature * 0.18 - (p.vx / 280) * 0.14,
      -0.55,
      0.55
    );
    if (!shouldSnap) {
      const lagAlpha = 1 - Math.exp(-(isDriftingCam ? 5.0 : 7.5) * dt);
      this.camLateralLag = THREE.MathUtils.clamp(
        this.camLateralLag + (targetLag - this.camLateralLag) * lagAlpha,
        -0.55,
        0.55
      );
    }

    // Rush N64 vertical-only Y offset: lags smoothly on Y while soaring to showcase air gap above asphalt
    const targetAirLagY = p.rushActive
      ? p.rushIsGrounded
        ? THREE.MathUtils.clamp(p.rushSuspensionOffsetY * 0.25, -0.08, 0.05)
        : rushAltitude * 0.48
      : 0;
    const airLagRate = p.rushActive && !p.rushIsGrounded ? 2.4 : 6.8;
    if (!shouldSnap) {
      const airLagAlpha = 1 - Math.exp(-airLagRate * dt);
      this.rushCamAirLagY += (targetAirLagY - this.rushCamAirLagY) * airLagAlpha;
    }
    const camAirOffset = p.rushActive ? this.rushCamAirLagY : Math.max(0, p.jumpZ * 0.022);
    const camHeight = baseHeight + camAirOffset;

    const speedFov = speedRatio * 6.0;
    const highSpeedFovExtra =
      p.speedKmh > 250 ? THREE.MathUtils.clamp((p.speedKmh - 250) / 100, 0, 1) * 3.5 : 0;
    const nitroFov = p.nosActive ? 2.5 : 0;
    const targetFov = THREE.MathUtils.clamp(
      baseFov + speedFov + highSpeedFovExtra + nitroFov,
      56,
      68
    );

    if (shouldSnap) {
      this.camSmoothedFov = targetFov;
      this.camSmoothedRoll = 0;
    } else {
      const fovAlpha = 1 - Math.exp(-6.5 * dt);
      this.camSmoothedFov += (targetFov - this.camSmoothedFov) * fovAlpha;
      const targetCamRoll = THREE.MathUtils.clamp(
        -camIn.currentCurvature * 0.015 - p.driftAngle * 0.022 - steerClamped * 0.007,
        -0.028,
        0.028
      );
      const rollAlpha = 1 - Math.exp(-6.2 * dt);
      this.camSmoothedRoll += (targetCamRoll - this.camSmoothedRoll) * rollAlpha;
    }

    // Compute clean unshaken base chase pose (trauma shake is applied ONLY right before renderer.render)
    this.camera.position
      .copy(this.playerRoadBasePos)
      .addScaledVector(this.camSmoothFwdXZ, -camDist)
      .addScaledVector(this.camRightXZ, this.camLateralLag);
    this.camera.position.y = Math.max(
      surf.worldY + 0.85,
      this.camera.position.y + camHeight
    );
    this.camSmoothedPos.copy(this.camera.position);

    // Look ahead 28m along the closed 3D spline with slight lateral car tracking
    sampleRioSplineInto(this.lookFrameScratch, s + 28);
    const lf = this.lookFrameScratch;
    const lookLat = lateralM * 0.45 - this.camLateralLag * 0.32;
    this.camLookTarget.set(
      lf.posX + lf.rightX * lookLat,
      lf.posY + 0.78 + rushAltitude * 0.32,
      lf.posZ + lf.rightZ * lookLat
    );

    if (shouldSnap || Math.abs(this.camera.fov - this.camSmoothedFov) > 0.02) {
      this.camera.fov = this.camSmoothedFov;
      this.camera.updateProjectionMatrix();
    }

    this.camera.lookAt(this.camLookTarget);
    if (Math.abs(this.camSmoothedRoll) > 1e-4) {
      this.camera.rotateZ(this.camSmoothedRoll);
    }

    this.camBasePos.copy(this.camera.position);
    this.camBaseQuat.copy(this.camera.quaternion);
    this.camActiveTrauma = THREE.MathUtils.clamp(camIn.shakeTrauma, 0, 1);
    this.camShakeTime += dt;

    this.skyGroup.position.copy(this.camBasePos);
    this.lastCameraS = s;
    this.camLastPlayerWorldPos.copy(this.playerWorldPos);
    this.hasRaceCamInitialized = true;
    this.lastCameraPhase = state.phase;
  }

  private applyCameraTraumaShake(state: Renderer3DFrameState): void {
    this.camShakeApplied = false;
    if (
      state.phase !== 'playing' ||
      state.camera.freeCamActive ||
      this.inspectModeActive ||
      this.camActiveTrauma <= 1e-4
    ) {
      return;
    }

    const shake = this.camActiveTrauma * this.camActiveTrauma;
    const t = this.camShakeTime;
    const nX = Math.sin(t * 37.3) * 0.6 + Math.sin(t * 71.9 + 1.3) * 0.4;
    const nY = Math.sin(t * 43.1 + 2.1) * 0.6 + Math.sin(t * 67.7 + 0.7) * 0.4;
    const nR = Math.sin(t * 29.7 + 4.2) * 0.6 + Math.sin(t * 53.3 + 2.8) * 0.4;

    this.camShakeRightVec.set(1, 0, 0).applyQuaternion(this.camBaseQuat);
    this.camera.position
      .copy(this.camBasePos)
      .addScaledVector(this.camShakeRightVec, nX * 0.2 * shake);
    this.camera.position.y += nY * 0.12 * shake;
    this.camera.quaternion.copy(this.camBaseQuat);
    this.camera.rotateZ(nR * 0.02 * shake);
    this.camShakeApplied = true;
  }

  private restoreCameraBasePose(): void {
    if (!this.camShakeApplied) return;
    this.camera.position.copy(this.camBasePos);
    this.camera.quaternion.copy(this.camBaseQuat);
    this.camShakeApplied = false;
  }

  private getPerfSnapshot(): {
    calls: number;
    triangles: number;
    lines: number;
    points: number;
    geometries: number;
    textures: number;
    programs: number;
    dpr: number;
    near: number;
    far: number;
    bloom: string;
    cityNightEnv: boolean;
  } {
    const info = this.renderer.info;
    return {
      calls: info.render.calls,
      triangles: info.render.triangles,
      lines: info.render.lines,
      points: info.render.points,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      programs: info.programs ? info.programs.length : 0,
      dpr: this.renderer.getPixelRatio(),
      near: this.camera.near,
      far: this.camera.far,
      bloom: this.bloomEnabled ? 'ON (half-res)' : 'OFF',
      cityNightEnv: this.scene.environment === this.cityNightEnvMapTarget.texture,
    };
  }

  private recordRenderTelemetry(isShowroom: boolean): void {
    if (isShowroom || this.perfBaselineLogged) return;
    this.renderedRaceFrameCount += 1;
    if (this.renderedRaceFrameCount === 120) {
      this.perfBaselineLogged = true;
      console.info('[RIO_PERF_BASELINE]', this.getPerfSnapshot());
    }
  }

  // ==================== WORLD-SPACE ANIME & WEATHER VFX ====================

  private updateAnimeVfx(state: Renderer3DFrameState): void {
    const dt = Math.max(0.001, Math.min(0.05, state.dt));
    const p = state.player;
    const vfx = state.vfx;
    const speedMps = p.speedKmh / 3.6;

    // 1. Emit light translucent drift smoke or off-road dust puffs from actual RL/RR rear tires in world space (max 1 puff / 0.045s)
    const surfKind = p.freeWorldActive ? p.surfaceKind : this.playerSurfaceScratch.surfaceKind;
    const isLooseOffroad =
      surfKind === 'sand' || surfKind === 'dirt' || surfKind === 'grass';
    const strongLateralSlide = vfx.skidDir !== 0 || Math.abs(p.driftAngle) > 0.14;
    const isDriftingSmoke =
      p.speedKmh > 60 &&
      (vfx.isDrifting ||
        strongLateralSlide ||
        (p.freeWorldActive && p.tireSquealIntensity > 0.65));
    const isOffroadDust = p.speedKmh > 45 && isLooseOffroad;
    const shouldEmitSmoke =
      state.phase === 'playing' &&
      p.crashTimer <= 0 &&
      p.jumpZ <= 1 &&
      (!p.rushActive || p.rushIsGrounded) &&
      (isDriftingSmoke || isOffroadDust);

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
        this.vfxPosScratch
          .set(localTireX, 0.14, rearAxleZ)
          .applyQuaternion(this.playerRoot.quaternion)
          .add(this.playerWorldPos);

        const slipLat = -p.steerAngle * 1.35 + (this.nextVfxRand() - 0.5) * 0.65;
        const puffBackSpeed = Math.min(22, 6 + speedMps * 0.18);
        const dustColorHex =
          surfKind === 'sand'
            ? 0xe6cfa1
            : surfKind === 'dirt'
              ? 0x9c7853
              : surfKind === 'grass'
                ? 0x6b8e4e
                : 0xe8e8e8;
        const puffBaseScale = isLooseOffroad
          ? 0.54 + this.nextVfxRand() * 0.28
          : 0.46 + this.nextVfxRand() * 0.24;
        this.spawnDriftSmokePuff(
          this.vfxPosScratch.x,
          this.vfxPosScratch.y,
          this.vfxPosScratch.z,
          -this.playerForwardDir.x * puffBackSpeed + this.playerRightDir.x * slipLat,
          0.9 + this.nextVfxRand() * 0.5 - this.playerForwardDir.y * puffBackSpeed,
          -this.playerForwardDir.z * puffBackSpeed + this.playerRightDir.z * slipLat,
          puffBaseScale,
          dustColorHex
        );
      }
    } else {
      this.driftSmokeEmitAccum = 0;
    }

    // 2. Continuous sparks while grinding along the outer guardrail in world space
    if (state.phase === 'playing') {
      if (vfx.wallGrindSide !== 0 && p.speedKmh > 55) {
        this.wallGrindSparkAccum += dt * 36;
        while (this.wallGrindSparkAccum >= 1) {
          this.wallGrindSparkAccum -= 1;
          const side = vfx.wallGrindSide;
          const r1 = this.nextVfxRand();
          const r2 = this.nextVfxRand();
          this.vfxPosScratch
            .copy(this.playerWorldPos)
            .addScaledVector(this.playerRightDir, side * 1.14)
            .addScaledVector(this.playerUpDir, 0.46 + r1 * 0.25)
            .addScaledVector(this.playerForwardDir, (r2 - 0.5) * 1.8);

          const inwardV = -side * (3.5 + r1 * 6.5);
          const backV = -(10 + speedMps * 0.22);
          const upV = 1.6 + r2 * 3.2;
          this.spawnSparkStreak(
            this.vfxPosScratch.x,
            this.vfxPosScratch.y,
            this.vfxPosScratch.z,
            this.playerRightDir.x * inwardV + this.playerForwardDir.x * backV,
            upV + this.playerForwardDir.y * backV,
            this.playerRightDir.z * inwardV + this.playerForwardDir.z * backV,
            r1 > 0.45 ? 0xfde047 : 0xf97316,
            0.85 + r2 * 0.65,
            0.18 + r1 * 0.12
          );
        }
      } else {
        this.wallGrindSparkAccum = 0;
      }
    } else {
      this.wallGrindSparkAccum = 0;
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

    // 4. Step active anime sparks with world-space road-floor bounce (zero allocations)
    const minSparkY = this.playerRoadBasePos.y + 0.08;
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
      if (sp.y < minSparkY) {
        sp.y = minSparkY;
        sp.vy = Math.abs(sp.vy) * 0.35;
      }
      sp.mesh.position.set(sp.x, sp.y, sp.z);
      SCRATCH_V3_A.set(sp.x + sp.vx, sp.y + sp.vy, sp.z + sp.vz);
      sp.mesh.lookAt(SCRATCH_V3_A);
      sp.mesh.scale.set(1, 1, sp.length * (0.45 + remain * 0.75));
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
    const speedMps = state.phase === 'playing' ? p.speedKmh / 3.6 : 16;

    const effectiveRain =
      state.weatherOverride === 'rain'
        ? true
        : state.weatherOverride !== 'auto'
          ? false
          : Boolean(state.hasRain);
    const showRain =
      (state.phase === 'playing' || state.phase === 'paused' ? state.phase === 'playing' : false) &&
      !state.isTunnel &&
      effectiveRain;
    const showLeaves = false;

    // 1. Crisp Slanted Rain Streaks anchored in world space around camera & road elevation (180 streaks, zero allocations)
    this.rainLineSegments.visible = showRain;
    if (showRain) {
      const posArr = this.rainPositions;
      const forwardVz = 13 + speedMps * 0.42;
      const slantX = -0.14;
      const streakLenZ = 0.26 + Math.min(0.45, speedMps * 0.008);
      const camPos = this.camera.position;
      const baseRoadY = this.playerRoadBasePos.y;
      const rX = this.camRightXZ.x;
      const rZ = this.camRightXZ.z;
      const fX = this.camSmoothFwdXZ.x;
      const fZ = this.camSmoothFwdXZ.z;

      for (let i = 0; i < RAIN_STREAK_COUNT; i++) {
        let rx = this.rainBaseX[i] - 3.2 * dt;
        let ry = this.rainBaseY[i] - this.rainSpeed[i] * dt;
        let rz = this.rainBaseZ[i] + forwardVz * dt;

        if (ry < 0.05) {
          ry += 16.5;
          rx = (this.nextVfxRand() - 0.5) * 34;
        }
        if (rz > 14) {
          rz -= 60;
        }
        if (rx < -18) rx += 36;
        if (rx > 18) rx -= 36;

        this.rainBaseX[i] = rx;
        this.rainBaseY[i] = ry;
        this.rainBaseZ[i] = rz;

        const wx = camPos.x + rX * rx - fX * rz;
        const wy = baseRoadY + ry;
        const wz = camPos.z + rZ * rx - fZ * rz;
        const streakLenY = 0.55 + (i % 5) * 0.10; // crisp 0.55..0.95 m variation

        const base = i * 6;
        posArr[base] = wx;
        posArr[base + 1] = wy;
        posArr[base + 2] = wz;
        posArr[base + 3] = wx + rX * slantX - fX * streakLenZ;
        posArr[base + 4] = wy - streakLenY;
        posArr[base + 5] = wz + rZ * slantX - fZ * streakLenZ;
      }
      this.rainLineSegments.geometry.attributes.position.needsUpdate = true;
    }

    // 2. Rear-Tire Rain Water Mist behind player car in world space (> 40 km/h urban speed, zero allocations; suppressed in 360° Inspect Mode)
    const shouldEmitSpray =
      showRain &&
      !this.inspectModeActive &&
      state.phase === 'playing' &&
      p.crashTimer <= 0 &&
      p.jumpZ <= 1 &&
      p.speedKmh > 40;
    if (shouldEmitSpray) {
      this.waterSprayEmitAccum += dt;
      if (this.waterSprayEmitAccum >= 0.055) {
        this.waterSprayEmitAccum = Math.min(this.waterSprayEmitAccum - 0.055, 0.054);
        this.waterSprayTireFlip = -this.waterSprayTireFlip;
        const tireSide = this.waterSprayTireFlip * 0.92;
        this.vfxPosScratch
          .copy(this.playerWorldPos)
          .addScaledVector(this.playerRightDir, tireSide)
          .addScaledVector(this.playerForwardDir, -1.46);
        this.vfxPosScratch.y += 0.13;

        const latV = this.waterSprayTireFlip * (0.38 + this.nextVfxRand() * 0.55);
        const backV = -Math.min(22, 7.0 + speedMps * 0.2);
        const upV = 1.05 + this.nextVfxRand() * 0.65;
        this.spawnWaterSprayPuff(
          this.vfxPosScratch.x,
          this.vfxPosScratch.y,
          this.vfxPosScratch.z,
          this.playerRightDir.x * latV + this.playerForwardDir.x * backV,
          upV + this.playerForwardDir.y * backV,
          this.playerRightDir.z * latV + this.playerForwardDir.z * backV,
          0.36 + this.nextVfxRand() * 0.2
        );
      }
    } else {
      this.waterSprayEmitAccum = 0;
    }

    const minSprayY = this.playerRoadBasePos.y + 0.08;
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
      if (s.y < minSprayY) s.y = minSprayY;
      s.mesh.position.set(s.x, s.y, s.z);
      const expand = s.baseScale + progress * 0.34;
      s.mesh.scale.set(expand, expand * 0.66, expand * 1.38);
      s.mat.opacity = Math.max(0, 1 - progress) * 0.34;
    }

    // 3. Drifting Autumn Leaves / Petals (InstancedMesh, disabled for Rio)
    this.autumnLeavesMesh.visible = showLeaves;
    if (showLeaves) {
      const t = state.animTime;
      const windZ = 10 + speedMps * 0.32;
      const baseX = this.playerWorldPos.x;
      for (let i = 0; i < AUTUMN_LEAF_COUNT; i++) {
        const phase = this.leafPhase[i];
        const gustX = Math.sin(t * 1.9 + phase) * 3.8 + 2.4;
        let lx = this.leafX[i] + gustX * dt;
        let ly = this.leafY[i] - (1.45 + Math.cos(t * 2.6 + phase) * 0.65) * dt;
        let lz = this.leafZ[i] + (windZ + this.leafSpeed[i]) * dt;

        if (ly < 0.25) {
          ly = 10.5 + this.nextVfxRand() * 2.5;
          lx = baseX + (this.nextVfxRand() - 0.5) * 30;
        }
        if (lz > 11) {
          lz -= 62;
        }
        if (lx > baseX + 17) lx -= 34;
        if (lx < baseX - 17) lx += 34;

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

  private renderWithHdrBloom(bloomIntensity: number, exposure: number): void {
    if (!this.bloomEnabled) {
      this.renderer.toneMapping = THREE.AgXToneMapping;
      this.renderer.toneMappingExposure = exposure;
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    const prevAutoClear = this.renderer.autoClear;
    const prevAutoReset = this.renderer.info.autoReset;
    this.renderer.info.autoReset = false;
    this.renderer.info.reset();

    // 1. Render scene into full-res HalfFloat HDR target WITHOUT tone mapping (preserves radiance > 1.0)
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = exposure;
    this.renderer.autoClear = true;
    this.renderer.setRenderTarget(this.bloomSceneRT);
    this.renderer.render(this.scene, this.camera);

    // 2. Pass 1: Prefilter Rec.709 (threshold=1.08, knee=0.35) + Karis anti-firefly -> mip0 (half-res)
    const prefilterU = this.bloomPrefilterMat.uniforms;
    prefilterU.tDiffuse.value = this.bloomSceneRT.texture;
    (prefilterU.uTexelSize.value as THREE.Vector2).copy(this.bloomSceneTexelSize);
    this.bloomQuadMesh.material = this.bloomPrefilterMat;
    this.renderer.setRenderTarget(this.bloomMipRTs[0]);
    this.renderer.render(this.bloomQuadScene, this.bloomOrthoCam);

    // 3. Downsample passes (mip0 -> mip1 -> mip2 -> mip3)
    const downU = this.bloomDownsampleMat.uniforms;
    this.bloomQuadMesh.material = this.bloomDownsampleMat;
    for (let i = 0; i < 3; i++) {
      downU.tDiffuse.value = this.bloomMipRTs[i].texture;
      (downU.uTexelSize.value as THREE.Vector2).copy(this.bloomMipTexelSizes[i]);
      this.renderer.setRenderTarget(this.bloomMipRTs[i + 1]);
      this.renderer.render(this.bloomQuadScene, this.bloomOrthoCam);
    }

    // 4. Upsample + Additive tent filter passes (mip3 -> mip2 -> mip1 -> mip0)
    const upU = this.bloomUpsampleMat.uniforms;
    this.bloomQuadMesh.material = this.bloomUpsampleMat;
    this.renderer.autoClear = false;
    for (let i = 3; i > 0; i--) {
      upU.tDiffuse.value = this.bloomMipRTs[i].texture;
      (upU.uTexelSize.value as THREE.Vector2).copy(this.bloomMipTexelSizes[i]);
      this.renderer.setRenderTarget(this.bloomMipRTs[i - 1]);
      this.renderer.render(this.bloomQuadScene, this.bloomOrthoCam);
    }

    // 5. Final Composite pass -> Screen: HDR (scene + bloom * intensity) -> AgXToneMapping -> sRGB -> TPDF dither
    const compU = this.bloomCompositeMat.uniforms;
    compU.tScene.value = this.bloomSceneRT.texture;
    compU.tBloom.value = this.bloomMipRTs[0].texture;
    compU.uBloomIntensity.value = bloomIntensity;
    compU.uExposure.value = exposure;
    this.bloomQuadMesh.material = this.bloomCompositeMat;
    this.renderer.autoClear = true;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.bloomQuadScene, this.bloomOrthoCam);

    this.renderer.info.autoReset = prevAutoReset;
    this.renderer.autoClear = prevAutoClear;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = exposure;
  }

  public render(state: Renderer3DFrameState): void {
    if (this.disposed) return;

    this.updateDynamicResolution(state.dt);

    const isShowroom = state.phase === 'title' || state.phase === 'garage';
    if (isShowroom) {
      if (!this.wasShowroomMode) {
        this.wasShowroomMode = true;
        this.raceWorldGroup.visible = false;
        this.garageShowroomGroup.visible = true;
        if (this.garageFloorReflectionMesh) this.garageFloorReflectionMesh.visible = true;
        this.fog.color.setHex(0x050911);
        this.fog.density = 0.014;
        if (this.scene.background instanceof THREE.Color) {
          this.scene.background.setHex(0x050911);
        }
        this.scene.environment = null;
        this.scene.environmentIntensity = 1.0;
        this.applyActiveCarEnvMap(this.studioEnvMapTarget.texture);
        this.hemiLight.color.setHex(0xb8c8de);
        this.hemiLight.groundColor.setHex(0x202836);
        this.hemiLight.intensity = 0.36;
        this.dirLight.color.setHex(0xfffcf6);
        this.dirLight.intensity = 1.15;
        this.dirLight.position.set(-4.6, 5.8, 6.2);
        this.dirLight.target.position.set(0, 0.58, 0);
        this.garageRimLight.color.setHex(0xdff2ff);
        this.garageRimLight.intensity = 1.75;
        this.garageRimLight.position.set(2.8, 5.2, -6.6);
        this.garageRimLight.target.position.set(0, 0.85, 0.2);
        this.desiredExposure = 0.88;
        this.renderer.toneMappingExposure = 0.88;
        this.biomePaletteDirty = true;
      }

      this.updatePlayerCar(state);
      this.updateCamera(state);
      this.renderWithHdrBloom(0.16, this.desiredExposure);
      return;
    }

    if (this.wasShowroomMode) {
      this.wasShowroomMode = false;
      this.garageShowroomGroup.visible = false;
      if (this.garageFloorReflectionMesh) this.garageFloorReflectionMesh.visible = false;
      this.raceWorldGroup.visible = true;
      this.garageIsDragging = false;
      this.garageTurntableDragVel = 0;
      this.scene.environment = this.cityNightEnvMapTarget.texture;
      this.scene.environmentIntensity = 0.22;
      this.applyActiveCarEnvMap(this.nightRioEnvMapTarget.texture);
      this.hemiLight.color.setHex(0xd4e6fa);
      this.hemiLight.groundColor.setHex(0x1b2436);
      this.hemiLight.intensity = 0.56 * 0.6;
      this.dirLight.color.setHex(0xfffaf2);
      this.dirLight.intensity = 1.48;
      this.garageRimLight.intensity = 0;
      this.desiredExposure = 1.06;
      this.renderer.toneMappingExposure = 1.06;
      this.biomePaletteDirty = true;
      this.hasRaceCamInitialized = false;
      this.playerRoot.quaternion.identity();
      this.playerRoot.rotation.set(0, 0, 0);
      this.chassisGroup.rotation.set(0, 0, 0);
      this.smoothBodyYaw = 0;
      this.smoothBodyRoll = 0;
      this.smoothBodyPitch = 0;
    }

    if (this.inspectModeActive && state.phase !== 'playing') {
      this.setInspectMode(false);
    }

    this.updateBiomePalette(state);
    this.updatePlayerCar(state);
    // S2-A.11f Zero-GC real-time shader uniform bridge (5 pre-allocated .value updates)
    const effectiveBrakeFlag =
      state.phase === 'playing' &&
      !state.camera.freeCamActive &&
      (state.player.isBraking || (this.inspectModeActive && this.inspectBrakeActive));
    const effectiveNitroFlag =
      state.phase === 'playing' &&
      (state.player.nosActive || (this.inspectModeActive && this.inspectNitroActive));
    {
      const dtClamped = Math.max(0.001, Math.min(0.05, state.dt));
      const liveShaderTimeSec = (performance.now() * 0.001) % 3600.0;
      rioLiveShaderUniforms.uTime.value = liveShaderTimeSec;
      rioGlobalLightUniforms.uTime.value = liveShaderTimeSec;
      rioLiveShaderUniforms.uCarPos.value.copy(this.playerWorldPos);
      SCRATCH_V3_A.set(0, 0, -1).applyQuaternion(this.playerRoot.quaternion).normalize();
      rioLiveShaderUniforms.uCarFwd.value.copy(SCRATCH_V3_A);
      const targetBrake = effectiveBrakeFlag ? 1.0 : 0.0;
      rioLiveShaderUniforms.uCarBrake.value = THREE.MathUtils.damp(
        rioLiveShaderUniforms.uCarBrake.value,
        targetBrake,
        14.0,
        dtClamped
      );
      rioLiveShaderUniforms.uCarNitro.value = THREE.MathUtils.damp(
        rioLiveShaderUniforms.uCarNitro.value,
        effectiveNitroFlag ? 1.0 : 0.0,
        12.0,
        dtClamped
      );
    }
    this.updateCamera(state);
    this.updateAnimeVfx(state);
    this.updateWeatherVfx(state);

    this.applyCameraTraumaShake(state);
    if (this.isSoftwareGl) {
      const nowRenderMs = performance.now();
      if (this.softwareGlRenderCount >= 2 && nowRenderMs - this.lastSoftwareGlRenderMs < 550) {
        this.restoreCameraBasePose();
        return;
      }
      this.softwareGlRenderCount++;
      this.lastSoftwareGlRenderMs = nowRenderMs;
    }
    if (this.isRioTrackActive) {
      this.rioWorld.syncSkyToCamera(this.camera.position);
    }
    this.renderWithHdrBloom(0.32, this.desiredExposure);
    this.restoreCameraBasePose();

    // Update zero-GC telemetry snapshot in-place
    {
      const nowMs = performance.now();
      if (this.lastTelemetryTimestampMs > 0) {
        const dtMs = THREE.MathUtils.clamp(nowMs - this.lastTelemetryTimestampMs, 1.0, 250.0);
        this.emaFrameMs += (dtMs - this.emaFrameMs) * 0.12;
      }
      this.lastTelemetryTimestampMs = nowMs;
      const snap = this.debugTelemetrySnapshot;
      const infoRender = this.renderer.info.render;
      snap.frameMs = this.emaFrameMs;
      snap.fps = this.emaFrameMs > 0.01 ? 1000 / this.emaFrameMs : 0;
      snap.drawCalls = infoRender.calls;
      snap.triangles = infoRender.triangles;
      snap.carS = state.distanceMeters;
      snap.carD = state.player.roadOffsetX * RIO_METERS_PER_PX;
      snap.brake = effectiveBrakeFlag;
      snap.nitro = effectiveNitroFlag;
      snap.speedKmh = state.player.speedKmh;
      snap.dpr = this.appliedPixelRatio;
      snap.bloom = this.bloomEnabled ? 'ON (half-res)' : 'OFF';
    }

    this.recordRenderTelemetry(false);
  }
}
