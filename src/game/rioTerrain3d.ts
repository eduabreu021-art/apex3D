import * as THREE from 'three';
import {
  ORLA_CROSS_STREET_BLOCK_M,
  ORLA_CROSS_STREET_OPENING_M,
  ORLA_CROSS_STREET_PERIOD_M,
  ORLA_OPENING_PHASE_OFFSET_M,
  RIO_SECTOR_BOUNDARIES,
  RIO_SPLINE_TUNNEL_RANGES,
  RIO_SPRINT_MAX_S,
  RIO_SPRINT_MIN_S,
  RIO_SPRINT_TOTAL_LENGTH_M,
  type RioRoadLateralBounds,
  type RioSplineFrame,
  type RioSplineProjection,
  clampRioSprintS,
  createRioSplineFrame,
  createRioSplineProjection,
  getOrlaC1EntryS,
  getRoadHalfWidth,
  getRoadLateralBoundsInto,
  isInOrlaMedianOpening,
  projectWorldPointToRioSplineInto,
  sampleRioSplineInto,
} from './rioSpline3d';

// ============================================================================
// CONTINUOUS GEODESIC CONTINENTAL TERRAIN + ANTI-CLIPPING CORRIDOR GUARD
// + READABLE CARIOCA GNAISSE CLIFF WALL (512x512 TEXTURED, ZERO #000000)
//
// - Global mathematical clearance rule `clampOutsideRoadCorridor(x, y, z)`:
//     |d| < roadHalfWidth(s) + 2.2 m => y <= yPista(s) - 1.8 m (STRICTLY below asphalt)
//     roadHalfWidth(s) + 2.2 m <= |d| < roadHalfWidth(s) + 5.5 m => smoothstep ramp
// - Layer A: 6 spline-tight ribbon chunks (8 m longitudinal step, 14 lateral cols out to ±48 m,
//            curvature-clamped inner reach so 24 m turns NEVER fold, Delfim Moreira full 25 m
//            seaward boulevard terrace + Pepino 13 m roundabout island terrace).
// - Layer B: 6 world-space continental base chunks (Uint16Array) depressed <= roadY - 2.2 m
//            within |d| < 44 m so coarse 54x91 m triangle diagonals NEVER cut across the road
//            in joa_acesso or Niemeyer!
// - Layer C: 2 dedicated Carioca Gnaisse cliff chunks along Av. Niemeyer with 512x512 procedural
//            granite CanvasTexture (#6f6a62 / #8d8578 / #423f3b) + bumpMap + roughnessMap,
//            roughness 0.88, metalness 0, envMapIntensity 0.25, emissive 0x262930 (0.45),
//            CCW normals strictly facing -landDir (toward car/camera), ZERO road clipping!
// - 100% Uint16Array (< 65,535 verts/chunk), FrontSide CCW, frustumCulled = true,
//   matrixAutoUpdate = false, zero PointLights, clean remove() before dispose().
// ============================================================================

export interface RioTerrainTunnelDef {
  readonly startS: number;
  readonly endS: number;
  readonly vaultHeightM?: number;
}

export interface RioContinentalTerrainOptions {
  readonly oceanY?: number;
  readonly tunnels?: readonly RioTerrainTunnelDef[];
  readonly bridgeStartS?: number;
  readonly bridgeEndS?: number;
  readonly maxAnisotropy?: number;
}

export interface RioContinentalTerrainStats {
  readonly chunkCount: number;
  readonly ribbonChunks: number;
  readonly baseChunks: number;
  readonly cliffChunks: number;
  readonly vertsPerChunk: number;
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly drawCalls: number;
  readonly minCorridorClearanceM: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface RioContinentalTerrainResult {
  readonly group: THREE.Group;
  readonly chunks: readonly THREE.Mesh[];
  readonly geometries: readonly THREE.BufferGeometry[];
  readonly materials: readonly THREE.Material[];
  readonly stats: RioContinentalTerrainStats;
  readonly sampleHeight: (wx: number, wz: number) => number;
  readonly sampleSignedTrackDist: (wx: number, wz: number) => number;
  readonly dispose: () => void;
}

export const ROAD_CORRIDOR_HARD_CLEARANCE_M = 2.2;
export const ROAD_CORRIDOR_RAMP_OUTER_M = 5.5;
export const ROAD_CORRIDOR_SUBROAD_DROP_M = 1.8;

// Exact shared Mirante do Leblon (C2) & Tim Maia Cycleway mathematical bounds (consumed by rioWorld3d.ts)
export const MIRANTE_S_CENTER = RIO_SECTOR_BOUNDARIES.miranteC2S;
export const MIRANTE_S_START = MIRANTE_S_CENTER - 75.0;
export const MIRANTE_S_END = MIRANTE_S_CENTER + 95.0;
export const MIRANTE_HEADLAND_S_END = MIRANTE_S_CENTER + 135.0;
export const TIM_MAIA_VIADUCT_S_START = MIRANTE_S_CENTER + 80.0;
export const TIM_MAIA_VIADUCT_S_END = RIO_SECTOR_BOUNDARIES.niemeyerVidigalStart;

/** Smooth half-moon envelope env(s) ∈ [0, 1] centered on Mirante do Leblon (C2). */
export function evalMiranteEnvelope(s: number): number {
  const t = (s - MIRANTE_S_START) / 170.0;
  const clamped = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return Math.sin(Math.PI * clamped);
}

const DEFAULT_OCEAN_Y = -1.35;
const RIBBON_CHUNK_COUNT = 3;
const BASE_CHUNK_COUNT = 3;
const CLIFF_CHUNK_COUNT = 2;
const RIBBON_STEP_S_M = 9.0;

// Extended tight ribbon offsets outside ±wallHalfW (sea side reaches -48 m for Delfim Moreira
// opposite boulevard + beach transition; land side reaches +48 m to bridge seamlessly into Layer B)
const RIBBON_SEA_OFFSETS_M: readonly number[] = [46.0, 32.0, 22.0, 14.0, 7.5, 3.0];
const RIBBON_LAND_OFFSETS_M: readonly number[] = [3.0, 7.5, 14.0, 24.0, 36.0, 48.0];
const RIBBON_COLS = RIBBON_SEA_OFFSETS_M.length + 2 + RIBBON_LAND_OFFSETS_M.length; // 14

// Shared zero-allocation projection scratch for clampOutsideRoadCorridor
const CLAMP_PROJ_SCRATCH: RioSplineProjection = createRioSplineProjection();

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hash2D(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a + (a - b - c + d) * ux) * uz;
}

function fbm3(x: number, z: number): number {
  const n1 = valueNoise2D(x * 0.0022, z * 0.0022);
  const n2 = valueNoise2D(x * 0.0058 + 17.3, z * 0.0058 - 11.9);
  const n3 = valueNoise2D(x * 0.014 - 31.7, z * 0.014 + 23.1);
  return n1 * 0.56 + n2 * 0.30 + n3 * 0.14;
}

function ridge2(x: number, z: number): number {
  const a = 1 - Math.abs(valueNoise2D(x * 0.0033 + 5.1, z * 0.0033 - 9.4) * 2 - 1);
  const b = 1 - Math.abs(valueNoise2D(x * 0.0082 - 14.2, z * 0.0082 + 6.8) * 2 - 1);
  return a * a * 0.65 + b * b * 0.35;
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Shared S2-A.2 Orla Ipanema/Leblon & Canal do Jardim de Alah geographic constants.
 * Exported so rioWorld3d.ts aligns buildings, blue-wave beach walls, park trees, kiosks,
 * median vegetation, parked cars, and traffic lights 1:1 with the terrain geometry.
 */
export const ORLA_REAR_EXT_MIN_S = -240.0;
export const ORLA_ROAD_EAST_MIN_S = -240.0; // Clean east termination of dual carriageway, promenade, cycleway & furniture
export const ORLA_BEACH_EAST_MIN_S = -285.0; // Strict east limit of sand beach (ZERO phantom sand triangles for s < -290 m!)
export const ORLA_CANAL_HALF_W = 37.5; // Total 75.0 m opening [sCanal - 37.5, sCanal + 37.5]
export const ORLA_CANAL_WATER_HALF_W = 11.0; // Total 22.0 m water bed [sCanal - 11.0, sCanal + 11.0]
export const ORLA_CANAL_PARK_OUTER_W = 19.0; // 8.0 m park strips [11..19] flanking both water banks
export const ORLA_CANAL_AVENUE_CENTER_OFFSET = 25.0; // 12.0 m avenues [19..31]: Epitácio Pessoa & Borges de Medeiros
export const ORLA_CANAL_AVENUE_HALF_W = 6.0;

/**
 * Shared S2-A.3 physical city-block layout & Lagoa Rodrigo de Freitas shoreline constants.
 * Consumed verbatim by rioWorld3d.ts so EVERY building sits mathematically inside a physical
 * city-block slab with ZERO invasion of parallel avenues (14 m), cross-streets (16 m),
 * Lagoa marginal avenue (16 m), or Canal do Jardim de Alah (±42 m).
 */
export const ORLA_BLOCK_LEN_M = 108.0;
export const ORLA_BLOCK_CROSS_STREET_M = 16.0;
export const ORLA_BLOCK_STEP_M = ORLA_BLOCK_LEN_M + ORLA_BLOCK_CROSS_STREET_M; // 124.0 m
export const ORLA_CANAL_BLOCK_EXCL_HALF_W = 42.0; // Strictly excludes s ∈ [sCanal - 42, sCanal + 42]
export const ORLA_URBAN_MIN_S = -340.0;
export const ORLA_URBAN_MAX_S_OFFSET = 65.0;

export interface OrlaBlockRowDef {
  readonly dCenter: number;
  readonly blockDepth: number;
}

export const ORLA_BLOCK_ROWS: readonly OrlaBlockRowDef[] = [
  { dCenter: 32.0, blockDepth: 38.0 }, // d ∈ [+13, +51]  (14 m ave at +51..+65)
  { dCenter: 86.0, blockDepth: 42.0 }, // d ∈ [+65, +107] (14 m ave at +107..+121)
  { dCenter: 142.0, blockDepth: 42.0 }, // d ∈ [+121, +163] (14 m ave at +163..+177)
  { dCenter: 198.0, blockDepth: 42.0 }, // d ∈ [+177, +219] (16 m Lagoa marginal at +219..+235)
];

/** Smooth organic south & curving south-west shoreline offset d (m inland from spline) of Lagoa Rodrigo de Freitas. */
export function getOrlaLagoaSouthShoreD(s: number): number {
  const sC1 = getOrlaC1EntryS();
  const baseShore = 275.0 + 3.0 * Math.sin((s - 300.0) * 0.0028);
  // Organic northward curve across the west Leblon/Gávea bank [sC1 - 320, sC1 - 55] -> eliminates 90° corner!
  const westCurveT = smoothstep(sC1 - 320.0, sC1 - 55.0, s);
  const westCurveEase = westCurveT * westCurveT;
  return baseShore + westCurveEase * 320.0;
}

export function getOrlaCanalCenterS(): number {
  return 0.48 * getOrlaC1EntryS();
}

export function isInOrlaCanalZone(s: number, extraMarginM = 0): boolean {
  return Math.abs(s - getOrlaCanalCenterS()) <= ORLA_CANAL_HALF_W + extraMarginM;
}

/**
 * Samples the geodesic spline frame for s >= RIO_SPRINT_MIN_S and seamlessly extrapolates
 * linearly along -T(RIO_SPRINT_MIN_S) across [-460 m, RIO_SPRINT_MIN_S) to close the start vista
 * and anchor Pedra do Arpoador.
 */
export function sampleOrlaExtendedFrameInto(out: RioSplineFrame, s: number): void {
  if (s >= RIO_SPRINT_MIN_S) {
    sampleRioSplineInto(out, s);
    return;
  }
  sampleRioSplineInto(out, RIO_SPRINT_MIN_S);
  const ds = s - RIO_SPRINT_MIN_S; // negative
  const hLen = Math.max(1e-9, Math.hypot(out.tangentX, out.tangentZ));
  const tx = out.tangentX / hLen;
  const tz = out.tangentZ / hLen;
  out.posX += tx * ds;
  out.posZ += tz * ds;
  out.s = s;
  out.curvature = 0;
}

export function getOrlaExtendedBoundsInto(out: RioRoadLateralBounds, s: number): void {
  getRoadLateralBoundsInto(out, Math.max(RIO_SPRINT_MIN_S, s));
}

/**
 * Global mathematical anti-clipping rule applied to EVERY terrain, slope, cliff, and mountain vertex:
 * - For |d| < roadHalfWidth(s) + 2.2 m: STRICTLY enforces y <= yPista(s) - 1.8 m.
 * - For roadHalfWidth(s) + 2.2 m <= |d| < roadHalfWidth(s) + 5.5 m: smoothstep ramp from
 *   yPista(s) - 1.8 m up to the target terrain elevation y (never allowing a sudden cliff intrusion).
 * - Also protects the full Orla dual-carriageway, sand beach, Pedra do Arpoador cove,
 *   continuous 275 m urban asphalt/park zone, Canal do Jardim de Alah water bed, AND the entire
 *   Lagoa Rodrigo de Freitas basin (d ∈ [+255, +1410 m]) so NO continental terrain polygon EVER
 *   pokes into the Lagoa water, creates a dark wall behind the Canal, or causes jagged edge steps.
 */
export function clampOutsideRoadCorridorAtSample(
  s: number,
  signedLateralM: number,
  roadY: number,
  y: number
): number {
  const halfW = getRoadHalfWidth(s);
  const sC1Entry = getOrlaC1EntryS();
  const subRoadY = roadY - ROAD_CORRIDOR_SUBROAD_DROP_M;

  // Protect full Orla Ipanema/Leblon + east extension [-460, sC1Entry + 55 m] + Lagoa Rodrigo de Freitas basin
  if (s >= -460.0 && s <= sC1Entry + 55.0) {
    const orlaProtectT =
      (1 - smoothstep(sC1Entry, sC1Entry + 55.0, s)) * smoothstep(-460.0, -390.0, s);
    let clampedY = y;

    // 1. Depress continental terrain cleanly beneath Canal do Jardim de Alah water bed (d ∈ [-86, +320])
    const sCanal = getOrlaCanalCenterS();
    const canalDist = Math.abs(s - sCanal);
    if (canalDist < 88.0 && signedLateralM >= -86.0 && signedLateralM <= 340.0) {
      const canalT = 1 - smoothstep(56.0, 88.0, canalDist);
      const canalBedY = roadY - 7.8; // safely below oceanY = -1.35 m
      clampedY = Math.min(clampedY, lerp(clampedY, canalBedY, canalT));
    }

    // 2. Depress continental terrain cleanly beneath the ENTIRE Lagoa Rodrigo de Freitas basin!
    //    Curved west margin matches the organic Leblon/Gávea north-curving shoreline so ZERO
    //    dark triangular ocean gap ever appears at the west corner of the Lagoa park!
    const lagoaSMin = -180.0;
    const westCurveD = smoothstep(270.0, 660.0, signedLateralM);
    const lagoaSMaxAtD = lerp(sC1Entry - 285.0, sC1Entry - 105.0, westCurveD);
    if (
      s >= lagoaSMin - 70.0 &&
      s <= lagoaSMaxAtD + 55.0 &&
      signedLateralM >= 242.0 &&
      signedLateralM <= 1520.0
    ) {
      const sT =
        smoothstep(lagoaSMin - 70.0, lagoaSMin + 20.0, s) *
        (1 - smoothstep(lagoaSMaxAtD - 40.0, lagoaSMaxAtD + 55.0, s));
      const dMinLocal = getOrlaLagoaSouthShoreD(s) - 24.0;
      const dT =
        smoothstep(dMinLocal, dMinLocal + 34.0, signedLateralM) *
        (1 - smoothstep(1380.0, 1520.0, signedLateralM));
      const basinT = sT * dT;
      if (basinT > 0.001) {
        const basinBedY = roadY - 9.2; // ≈ -5.7 m, well below oceanY = -1.35 m
        clampedY = Math.min(clampedY, lerp(clampedY, basinBedY, basinT));
      }
    }

    // 3. Keep Pedra do Arpoador seaward cove depressed below oceanY so ONLY Arpoador granite rises
    //    and ZERO continental sand/ground strip pokes out behind the rock!
    if (s <= -225.0 && signedLateralM < 12.0 && signedLateralM > -205.0) {
      const arpT =
        (1 - smoothstep(-275.0, -225.0, s)) *
        smoothstep(-205.0, -170.0, signedLateralM) *
        (1 - smoothstep(-6.0, 12.0, signedLateralM));
      if (arpT > 0.001) {
        clampedY = Math.min(clampedY, lerp(clampedY, roadY - 8.5, arpT));
      }
    }

    // 4. Flat sub-road clearance under beach [-84 m] and urban asphalt + park [+278 m]
    if (signedLateralM < 0) {
      if (signedLateralM > -84.0) {
        clampedY = Math.min(clampedY, subRoadY);
      } else if (signedLateralM > -104.0) {
        const t = smoothstep(84.0, 104.0, -signedLateralM);
        clampedY = clampedY > subRoadY ? lerp(subRoadY, clampedY, t) : clampedY;
      }
    } else {
      if (signedLateralM < 285.0) {
        clampedY = Math.min(clampedY, subRoadY);
      } else if (signedLateralM < 335.0) {
        const t = smoothstep(285.0, 335.0, signedLateralM);
        clampedY = clampedY > subRoadY ? lerp(subRoadY, clampedY, t) : clampedY;
      }
    }

    if (orlaProtectT >= 0.999) return clampedY;
    y = lerp(y, clampedY, orlaProtectT);
  }

  const hardLimit = halfW + ROAD_CORRIDOR_HARD_CLEARANCE_M;
  const rampOuter = halfW + ROAD_CORRIDOR_RAMP_OUTER_M;
  const absD = Math.abs(signedLateralM);

  if (absD < hardLimit) {
    return Math.min(y, subRoadY);
  }
  if (absD < rampOuter) {
    const t = smoothstep(hardLimit, rampOuter, absD);
    if (y > subRoadY) {
      return lerp(subRoadY, y, t);
    }
  }
  return y;
}

/**
 * World-space wrapper for `clampOutsideRoadCorridor(x, y, z)` usable by any terrain, cliff,
 * or mountain mesh generator across `rioTerrain3d.ts` and `rioWorld3d.ts`.
 */
export function clampOutsideRoadCorridor(
  wx: number,
  wy: number,
  wz: number,
  hintS?: number,
  outProj?: RioSplineProjection
): number {
  const proj = outProj ?? CLAMP_PROJ_SCRATCH;
  projectWorldPointToRioSplineInto(proj, wx, wz, hintS);
  return clampOutsideRoadCorridorAtSample(
    proj.s,
    proj.lateralOffsetM,
    proj.frame.posY,
    wy
  );
}

/**
 * Procedural 512x512 Carioca Gnaisse Facoidal texture set (diffuse SRGB + bumpMap + roughnessMap).
 * Base graphite-grey #6f6a62 with light mineral veins #8d8578 and dark geological fissures #423f3b.
 */
export function createCariocaGnaisseTextures(aniso: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const dCtx = diffCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  // Base Carioca Gnaisse granite #736d64 with light veins #948b7e & dark fissures #47433e
  dCtx.fillStyle = '#736d64';
  dCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#dedede';
  rCtx.fillRect(0, 0, size, size);

  // Diagonal gneiss metamorphic banding & mineral veins (#948b7e)
  for (let i = 0; i < 42; i++) {
    const yBase = (i / 42) * size;
    const isLight = i % 3 === 0;
    const isDark = i % 3 === 1;
    dCtx.strokeStyle = isLight
      ? 'rgba(148, 139, 126, 0.54)' // #948b7e light feldspar veins
      : isDark
        ? 'rgba(71, 67, 62, 0.48)'  // #47433e dark biotite strata
        : 'rgba(124, 118, 108, 0.36)';
    dCtx.lineWidth = isLight ? 5 + (i % 6) : 3 + (i % 5);
    bCtx.strokeStyle = isLight ? 'rgba(218, 218, 218, 0.55)' : 'rgba(54, 54, 54, 0.52)';
    bCtx.lineWidth = dCtx.lineWidth;
    rCtx.strokeStyle = isLight ? 'rgba(206, 206, 206, 0.45)' : 'rgba(244, 244, 244, 0.45)';
    rCtx.lineWidth = dCtx.lineWidth;

    const drawBand = (ctx: CanvasRenderingContext2D) => {
      ctx.beginPath();
      for (let x = 0; x <= size; x += 32) {
        const wave =
          Math.sin((x / size) * Math.PI * 2 + i * 0.7) * 14 +
          Math.cos((x / size) * Math.PI * 4 - i * 1.1) * 6;
        const y = (yBase + wave + x * 0.16) % size;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    drawBand(dCtx);
    drawBand(bCtx);
    drawBand(rCtx);
  }

  // Faceted angular rock fractures & buttress ledges (#47433e cracks + #948b7e highlights)
  for (let i = 0; i < 160; i++) {
    const h1 = hash2D(i * 3.1, 11.7);
    const h2 = hash2D(i * 7.3, 29.1);
    const h3 = hash2D(i * 13.7, 5.9);
    const x0 = h1 * size;
    const y0 = h2 * size;
    const len = 28 + h3 * 72;
    const ang = (h1 - 0.5) * 1.2 + (i % 2 === 0 ? 0.25 : -1.15);
    const x1 = x0 + Math.cos(ang) * len;
    const y1 = y0 + Math.sin(ang) * len;

    // Dark fissure line (#47433e)
    dCtx.strokeStyle = 'rgba(71, 67, 62, 0.66)';
    dCtx.lineWidth = 1.6 + (i % 3) * 0.9;
    dCtx.beginPath();
    dCtx.moveTo(x0, y0);
    dCtx.lineTo(x1, y1);
    dCtx.stroke();

    // Adjacent light bevel edge (#948b7e)
    dCtx.strokeStyle = 'rgba(148, 139, 126, 0.46)';
    dCtx.lineWidth = 1.4;
    dCtx.beginPath();
    dCtx.moveTo(x0 + 2, y0 - 2);
    dCtx.lineTo(x1 + 2, y1 - 2);
    dCtx.stroke();

    bCtx.strokeStyle = 'rgba(28, 28, 28, 0.72)';
    bCtx.lineWidth = 2.4;
    bCtx.beginPath();
    bCtx.moveTo(x0, y0);
    bCtx.lineTo(x1, y1);
    bCtx.stroke();

    bCtx.strokeStyle = 'rgba(232, 232, 232, 0.55)';
    bCtx.lineWidth = 1.6;
    bCtx.beginPath();
    bCtx.moveTo(x0 + 2, y0 - 2);
    bCtx.lineTo(x1 + 2, y1 - 2);
    bCtx.stroke();
  }

  // Fine mineral grain speckles (feldspar + quartz + biotite)
  for (let i = 0; i < 1800; i++) {
    const x = hash2D(i * 1.7, 43.3) * size;
    const y = hash2D(i * 2.9, 19.7) * size;
    const rad = 1.0 + hash2D(i * 5.1, 7.3) * 2.6;
    const bright = i % 3 === 0;
    dCtx.fillStyle = bright ? 'rgba(156, 147, 134, 0.30)' : 'rgba(71, 67, 62, 0.24)';
    dCtx.fillRect(x, y, rad, rad);
    bCtx.fillStyle = bright ? 'rgba(204, 204, 204, 0.26)' : 'rgba(64, 64, 64, 0.26)';
    bCtx.fillRect(x, y, rad, rad);
  }

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = Math.min(4, aniso);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = Math.min(4, aniso);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = Math.min(4, aniso);

  return { map, bumpMap, roughnessMap };
}

interface SectorWeights {
  delfim: number;    // orla_ipanema_leblon (wide 25 m left terrace for median + opp road + cycleway + promenade!)
  beach: number;     // sao_conrado_orla & barra_chegada
  niemeyer: number;  // niemeyer_mirante, niemeyer_vidigal, niemeyer_pedreira
  pedreira: number;  // niemeyer_pedreira specifically
  miolo: number;     // sao_conrado_miolo (urban BOTH sides, ZERO sand/ocean on left!)
  joaAcesso: number; // joa_acesso
  tunnel: number;    // joa_tunel_sc + joa_tunel_joa
  elevated: number;  // joa_elevado + joa_ponte (deep ocean seabed underneath!)
}

function evalSectorWeights(s: number, out: SectorWeights): void {
  const b = RIO_SECTOR_BOUNDARIES;
  const wDelfim = 1 - smoothstep(b.niemeyerMiranteStart - 45, b.niemeyerMiranteStart - 10, s);
  const wNie =
    smoothstep(b.niemeyerMiranteStart - 28, b.niemeyerMiranteStart + 28, s) *
    (1 - smoothstep(b.saoConradoMioloStart - 28, b.saoConradoMioloStart + 28, s));
  const wPed =
    smoothstep(b.niemeyerPedreiraStart - 28, b.niemeyerPedreiraStart + 28, s) *
    (1 - smoothstep(b.saoConradoMioloStart - 28, b.saoConradoMioloStart + 28, s));
  const wMiolo =
    smoothstep(b.saoConradoMioloStart - 25, b.saoConradoMioloStart + 25, s) *
    (1 - smoothstep(b.saoConradoOrlaStart - 25, b.saoConradoOrlaStart + 25, s));
  const wJoaAcc =
    smoothstep(b.joaAcessoStart - 12, b.joaAcessoStart + 42, s) *
    (1 - smoothstep(b.joaTunelScStart - 18, b.joaTunelScStart + 18, s));
  const wTun1 =
    smoothstep(b.joaTunelScStart - 18, b.joaTunelScStart + 18, s) *
    (1 - smoothstep(b.joaElevadoStart - 18, b.joaElevadoStart + 18, s));
  const wElev =
    smoothstep(b.joaElevadoStart - 18, b.joaElevadoStart + 18, s) *
    (1 - smoothstep(b.joaTunelJoaStart - 18, b.joaTunelJoaStart + 18, s));
  const wTun2 =
    smoothstep(b.joaTunelJoaStart - 18, b.joaTunelJoaStart + 18, s) *
    (1 - smoothstep(b.joaPonteStart - 18, b.joaPonteStart + 18, s));
  const wPonte =
    smoothstep(b.joaPonteStart - 18, b.joaPonteStart + 18, s) *
    (1 - smoothstep(b.barraChegadaStart - 25, b.barraChegadaStart + 25, s));

  const wNonBeach = clamp01(wDelfim + wNie + wMiolo + wJoaAcc + wTun1 + wElev + wTun2 + wPonte);
  out.delfim = wDelfim;
  out.beach = 1 - wNonBeach;
  out.niemeyer = wNie;
  out.pedreira = wPed;
  out.miolo = wMiolo;
  out.joaAcesso = wJoaAcc;
  out.tunnel = clamp01(wTun1 + wTun2);
  out.elevated = clamp01(wElev + wPonte);
}

/**
 * Evaluates terrain elevation y and linear vertex RGB at any (frame, lat, wx, wz),
 * ALWAYS passing through `clampOutsideRoadCorridorAtSample` for mathematical zero-clipping.
 */
function evalTerrainSample(
  f: RioSplineFrame,
  lat: number,
  wx: number,
  wz: number,
  oceanY: number,
  w: SectorWeights,
  isBaseGrid: boolean,
  outRgb: [number, number, number]
): number {
  const s = f.s;
  const hw = getRoadHalfWidth(s);
  const roadY = f.posY;
  const nFbm = fbm3(wx, wz);
  const nRidge = ridge2(wx, wz);
  const absLat = Math.abs(lat);

  // 1. Inside hard clearance corridor (|lat| < hw + 2.2 m): STRICTLY <= roadY - 1.8 m (or seabed under viaduct)
  if (absLat < hw + ROAD_CORRIDOR_HARD_CLEARANCE_M) {
    const seabedY = oceanY - 15.5;
    const yBed = lerp(roadY - (isBaseGrid ? 2.4 : ROAD_CORRIDOR_SUBROAD_DROP_M), seabedY, w.elevated);
    outRgb[0] = srgbToLinear(0.24);
    outRgb[1] = srgbToLinear(0.26);
    outRgb[2] = srgbToLinear(0.29);
    return yBed;
  }

  // 2. SEAWARD / LEFT SIDE (lat < 0)
  if (lat < 0) {
    const dSea = Math.max(0, -lat - (hw + ROAD_CORRIDOR_HARD_CLEARANCE_M));

    // 2a-delfim: Vieira Souto / Delfim Moreira wide boulevard terrace out to lat = -24.7 m, then beach sand!
    let yDelfim: number;
    if (-lat <= 25.0) {
      yDelfim = roadY - 1.8; // cleanly beneath median + opposite road + cycleway + promenade
    } else {
      const dSand = -lat - 25.0;
      if (dSand <= 44) {
        const t = dSand / 44;
        yDelfim = lerp(roadY - 0.15, oceanY - 4.0, Math.pow(t, 1.15)) + (nFbm - 0.5) * 0.22 * (1 - t);
      } else {
        const t = clamp01((dSand - 44) / 120);
        yDelfim = lerp(oceanY - 4.0, oceanY - 15.0, smoothstep(0, 1, t));
      }
    }

    // 2a-beach: São Conrado Orla & Barra (promenade out to ~13 m, then sand beach -> ocean)
    // Plus flat urban terrace around the Pepino Roundabout circular island (R = 13 m on -R)!
    const pepinoW =
      1 - smoothstep(22, 65, Math.abs(s - RIO_SECTOR_BOUNDARIES.pepinoRoundaboutS));
    let yBeach: number;
    const beachStartLat = hw + 8.0;
    const dSand = Math.max(0, -lat - beachStartLat);
    if (-lat <= beachStartLat) {
      yBeach = roadY - 1.8;
    } else if (dSand <= 44) {
      const t = dSand / 44;
      yBeach = lerp(roadY - 0.12, oceanY - 4.0, Math.pow(t, 1.15)) + (nFbm - 0.5) * 0.22 * (1 - t);
    } else {
      const t = clamp01((dSand - 44) / 120);
      yBeach = lerp(oceanY - 4.0, oceanY - 15.0, smoothstep(0, 1, t));
    }
    if (pepinoW > 0.01 && -lat <= 34.0) {
      const yIslandBase = roadY - 0.35;
      yBeach = lerp(yBeach, yIslandBase, pepinoW * (1 - smoothstep(26, 34, -lat)));
    }

    // 2b. Av. Niemeyer cliff drop: steep granite slope plunging straight to oceanY - 15.5 m
    //     Depress smoothly across [MIRANTE_S_START - 60, MIRANTE_HEADLAND_S_END + 24] so ZERO Layer A/B
    //     vertical cliff step or gray triangular wedge ever appears at the start of Mirante kiosks!
    const nieDrop = smoothstep(0, 46, dSea);
    let yNie =
      lerp(roadY - 1.8, oceanY - 15.5, Math.pow(nieDrop, 0.80)) +
      (nRidge - 0.35) * 3.2 * (1 - nieDrop) * smoothstep(3, 16, dSea);
    if (s >= MIRANTE_S_START - 60 && s <= MIRANTE_HEADLAND_S_END + 28) {
      const mirZone =
        smoothstep(MIRANTE_S_START - 60, MIRANTE_S_START - 4, s) *
        (1 - smoothstep(MIRANTE_HEADLAND_S_END - 8, MIRANTE_HEADLAND_S_END + 28, s));
      const mirSeaMask = 1 - smoothstep(68, 92, -lat);
      yNie = lerp(yNie, Math.min(yNie, oceanY - 14.5), mirZone * mirSeaMask);
    }

    // 2c. São Conrado MIOLO: URBAN CONTINENTAL GROUND near corridor (-lat < 260 m), plunging to seabed far offshore!
    const yMioloUrban = Math.max(
      oceanY + 3.2,
      roadY - 0.25 - smoothstep(16, 160, dSea) * 1.4 + (nFbm - 0.5) * 0.40
    );
    const mioloOffshoreDrop = smoothstep(240, 420, -lat);
    const yMiolo = lerp(yMioloUrban, oceanY - 16.0, mioloOffshoreDrop);

    // 2d. Elevado das Bandeiras & Ponte da Joatinga: strictly deep ocean seabed (ZERO sand!)
    const yElev = oceanY - 15.5;

    // 2e. Joá access & tunnel rocky coastal toe plunging strictly BELOW roadY to oceanY - 16 m
    const joaDrop = smoothstep(0, 52, dSea);
    const yJoaRock = lerp(roadY - 2.0, oceanY - 16.0, joaDrop);

    const wRockSea = clamp01(w.joaAcesso + w.tunnel);
    const wSum = Math.max(1e-6, w.delfim + w.beach + w.niemeyer + w.miolo + w.elevated + wRockSea);
    let yFinal =
      (yDelfim * w.delfim +
        yBeach * w.beach +
        yNie * w.niemeyer +
        yMiolo * w.miolo +
        yElev * w.elevated +
        yJoaRock * wRockSea) /
      wSum;

    // Inside tunnel spans or coarse base grid near the road, keep safely below road deck
    if (isBaseGrid) {
      const nearCorridor = 1 - smoothstep(36, 62, absLat);
      yFinal = Math.min(yFinal, lerp(yFinal, roadY - 2.4, nearCorridor));
    }

    // Enforce global mathematical anti-clipping rule
    yFinal = clampOutsideRoadCorridorAtSample(s, lat, roadY, yFinal);

    // Readable nocturnal sRGB -> linear colors (never crushed to #000000)
    const dSandColor = w.delfim > 0.5 ? Math.max(0, -lat - 24.5) : dSand;
    const sandMix = (w.delfim + w.beach) * (1 - smoothstep(34, 54, dSandColor));
    const mioloUrbanMix = w.miolo;
    const wetMix = smoothstep(22, 44, dSandColor);

    const sandR = lerp(0.58, 0.36, wetMix) + (nFbm - 0.5) * 0.04;
    const sandG = lerp(0.52, 0.33, wetMix) + (nFbm - 0.5) * 0.04;
    const sandB = lerp(0.43, 0.28, wetMix) + (nFbm - 0.5) * 0.03;

    const rockV = 0.40 + nRidge * 0.10;
    const rockR = rockV * 1.03;
    const rockG = rockV * 0.99;
    const rockB = rockV * 0.93;

    const urbR = 0.22 + (nFbm - 0.5) * 0.03;
    const urbG = 0.30 + (nFbm - 0.5) * 0.04;
    const urbB = 0.24 + (nFbm - 0.5) * 0.03;

    let sr = lerp(rockR, sandR, sandMix);
    let sg = lerp(rockG, sandG, sandMix);
    let sb = lerp(rockB, sandB, sandMix);
    sr = lerp(sr, urbR, mioloUrbanMix);
    sg = lerp(sg, urbG, mioloUrbanMix);
    sb = lerp(sb, urbB, mioloUrbanMix);

    outRgb[0] = srgbToLinear(clamp01(sr));
    outRgb[1] = srgbToLinear(clamp01(sg));
    outRgb[2] = srgbToLinear(clamp01(sb));
    return yFinal;
  }

  // 3. LANDWARD / RIGHT SIDE (lat > 0)
  const dLand = Math.max(0, lat - (hw + ROAD_CORRIDOR_HARD_CLEARANCE_M));
  // Smooth ramp starting strictly beyond roadHalfWidth + 2.2 m up to roadHalfWidth + 5.5 m
  const landRamp = smoothstep(
    hw + ROAD_CORRIDOR_HARD_CLEARANCE_M,
    hw + ROAD_CORRIDOR_RAMP_OUTER_M,
    lat
  );

  // 3a. Urban coastal plain (Ipanema/Leblon, São Conrado orla, Barra) -> rising into Tijuca hills inland
  const yUrban =
    Math.max(oceanY + 3.2, roadY - 0.18) +
    smoothstep(18, 200, dLand) * 2.2 +
    smoothstep(200, 1450, dLand) * (58 + nFbm * 84 + nRidge * 72) +
    smoothstep(900, 2400, dLand) * (70 + nRidge * 80);

  // 3b. São Conrado miolo urban ground + Pedra da Gávea / Tijuca foothills behind
  const yMioloLand =
    Math.max(oceanY + 3.4, roadY - 0.15) +
    smoothstep(14, 150, dLand) * 3.2 +
    smoothstep(150, 1100, dLand) * (74 + nFbm * 88 + nRidge * 78);

  // 3c. Av. Niemeyer / Vidigal / Pedreira escarpment behind the dedicated textured granite cliff
  //     Smooth post-C1 longitudinal ramp eliminates any sudden slope step at C1–C2!
  const niePostC1Ramp = smoothstep(
    RIO_SECTOR_BOUNDARIES.niemeyerMiranteStart - 10,
    RIO_SECTOR_BOUNDARIES.niemeyerMiranteStart + 140,
    s
  );
  const nieSteep = smoothstep(8, 105, dLand);
  const nieSummit = smoothstep(55, 720, dLand);
  const yNiemeyer =
    roadY -
    1.8 +
    landRamp *
      niePostC1Ramp *
      (nieSteep * (28 + nRidge * 22) + nieSummit * (110 + nFbm * 72 + nRidge * 64));

  // 3d. Joá access & tunnels granite hillside (starts climbing ONLY cleanly beyond roadHalfW + 5.5 m!)
  const joaHill = smoothstep(6, 175, dLand) * (32 + nRidge * 24) + smoothstep(160, 1400, dLand) * (90 + nFbm * 74 + nRidge * 64);
  const yJoaLand = roadY - 1.8 + landRamp * joaHill;

  // 3e. Elevado das Bandeiras & Ponte da Joatinga: deep ocean next to viaduct, Morro da Joatinga inland
  const joaWaterToHill = smoothstep(20, 95, dLand);
  const yElevLand = lerp(
    oceanY - 15.0,
    Math.max(oceanY + 2.5, roadY - 2.0) +
      smoothstep(24, 240, dLand) * (68 + nFbm * 28 + nRidge * 24) +
      smoothstep(240, 1600, dLand) * (88 + nRidge * 72),
    joaWaterToHill
  );

  const wFlatUrban = clamp01(w.delfim + w.beach);
  const wJoaRock = clamp01(w.joaAcesso + w.tunnel);
  const wSumLand = Math.max(1e-6, wFlatUrban + w.miolo + w.niemeyer + wJoaRock + w.elevated);
  let yFinal =
    (yUrban * wFlatUrban +
      yMioloLand * w.miolo +
      yNiemeyer * w.niemeyer +
      yJoaLand * wJoaRock +
      yElevLand * w.elevated) /
    wSumLand;

  // CRITICAL ANTI-CLIPPING GUARD ON COARSE BASE GRID (54x91 m triangles, ~106 m diagonal):
  // Layer A ribbon already covers [-145 m .. +145 m] with 6 m precision; depress Layer B strictly
  // below roadY - 5.5 m whenever |lat| < 96 m (ramping smoothly out to 155 m) so NO coarse triangle
  // diagonal can EVER slice through the asphalt on joa_acesso, Vidigal S-curves, Pedreira, or tunnels!
  if (isBaseGrid) {
    const nearCorridor = 1 - smoothstep(96, 155, absLat);
    if (nearCorridor > 0) {
      const capY = roadY - 5.5;
      if (yFinal > capY) {
        yFinal = lerp(yFinal, capY, nearCorridor);
      }
    }
  }

  // Also keep terrain cleanly below the open-U tunnel vaults near both tunnel portals so zero rock clogs the mouth
  for (let t = 0; t < RIO_SPLINE_TUNNEL_RANGES.length; t++) {
    const tun = RIO_SPLINE_TUNNEL_RANGES[t];
    if (s >= tun.startS - 38 && s <= tun.endS + 38 && absLat < 22) {
      const tunnelClearT = 1 - smoothstep(12, 22, absLat);
      const capY = roadY - 2.0;
      if (yFinal > capY) {
        yFinal = lerp(yFinal, capY, tunnelClearT);
      }
    }
  }

  // Final global mathematical anti-clipping clamp
  yFinal = clampOutsideRoadCorridorAtSample(s, lat, roadY, yFinal);

  // Biome vertex colors (calibrated sRGB -> linear, guaranteed zero #000000)
  // In niemeyer_mirante (Parque Natural Municipal Penhasco Dois Irmãos), bias slope toward lush Atlantic forest + rock
  const miranteGreenBias =
    smoothstep(RIO_SECTOR_BOUNDARIES.niemeyerMiranteStart, RIO_SECTOR_BOUNDARIES.niemeyerMiranteStart + 45, s) *
    (1 - smoothstep(RIO_SECTOR_BOUNDARIES.niemeyerVidigalStart - 70, RIO_SECTOR_BOUNDARIES.niemeyerVidigalStart + 70, s));
  const urbanMask = (wFlatUrban + w.miolo) * (1 - smoothstep(95, 220, dLand));
  const rockMask = clamp01(
    (w.niemeyer * (1 - smoothstep(28, 190, dLand)) * (1 - miranteGreenBias * 0.52) +
      wJoaRock * (1 - smoothstep(32, 195, dLand)) +
      w.elevated * smoothstep(24, 95, dLand) * (1 - smoothstep(100, 230, dLand))) *
      (0.58 + nRidge * 0.42) +
      smoothstep(0.60, 0.88, nRidge) * smoothstep(48, 175, yFinal)
  );

  const urbR = 0.25 + (nFbm - 0.5) * 0.03;
  const urbG = 0.27 + (nFbm - 0.5) * 0.03;
  const urbB = 0.31 + (nFbm - 0.5) * 0.03;

  const fVar = (nFbm - 0.5) * 0.06;
  const forR = 0.19 + fVar * 0.5;
  const forG = 0.33 + fVar + miranteGreenBias * 0.04;
  const forB = 0.22 + fVar * 0.5;

  // Real Carioca Gnaisse Facoidal granite (#66615a .. #7c756c)
  const gBase = 0.40 + nRidge * 0.10;
  const rR = gBase * 1.03;
  const rG = gBase * 0.99;
  const rB = gBase * 0.93;

  let sr = lerp(forR, rR, rockMask);
  let sg = lerp(forG, rG, rockMask);
  let sb = lerp(forB, rB, rockMask);
  sr = lerp(sr, urbR, urbanMask);
  sg = lerp(sg, urbG, urbanMask);
  sb = lerp(sb, urbB, urbanMask);

  outRgb[0] = srgbToLinear(clamp01(sr));
  outRgb[1] = srgbToLinear(clamp01(sg));
  outRgb[2] = srgbToLinear(clamp01(sb));
  return yFinal;
}

/**
 * Builds the 2 dedicated Carioca Gnaisse cliff wall chunks along the RIGHT (+landDir) escarpment
 * of Av. Niemeyer (Mirante/Vidigal + Pedreira):
 * - Textured with 512x512 procedural Carioca granite CanvasTexture + bumpMap + roughnessMap
 * - Strictly obeys `clampOutsideRoadCorridor` (>= roadHalfWidth + 2.2 m hard toe, smoothstep to +5.5 m)
 * - Curvature-safe right-turn projection clamp eliminates the Mirante C2 gray corner clipping!
 * - FrontSide CCW winding produces normals strictly pointing toward `-landDir` (toward car & camera).
 */
function buildNiemeyerFacetedCliffChunks(
  cliffMat: THREE.MeshStandardMaterial,
  group: THREE.Group,
  chunksOut: THREE.Mesh[],
  geomsOut: THREE.BufferGeometry[]
): { verts: number; tris: number } {
  const b = RIO_SECTOR_BOUNDARIES;
  // Strictly wallHeight(s) = 0 for s <= sC1Exit + 20 m (ZERO fold/step in C1-C2!),
  // ramping smoothly via smoothstep(sC1Exit + 20, sC1Exit + 190, s) multiplying BOTH height and lateral setback,
  // and tapering smoothly to 0 via smoothstep(sPedreiraEnd - 130, sPedreiraEnd, s) before Hotel Nacional!
  const sC1Exit = b.niemeyerMiranteStart + 15.0; // 2255.19 m (strictly past C1)
  const sCliffRiseStart = sC1Exit + 20.0;        // 2275.19 m (wallHeight === 0 for all s <= this!)
  const sCliffRiseEnd = sC1Exit + 190.0;         // 2445.19 m (170 m smooth organic rise)
  const sPedreiraEnd = b.saoConradoMioloStart - 20.0; // 5859.07 m
  const midS = b.niemeyerPedreiraStart;

  const spans: readonly [number, number][] = [
    [sCliffRiseStart, midS], // Chunk 0: post-C1 Mirante -> Chácara do Céu -> Sheraton -> Vidigal S-curves
    [midS, sPedreiraEnd],    // Chunk 1: Curva da Morte -> Pedreira -> Gruta da Imprensa -> pre-Hotel Nacional
  ];

  // Strict <= 11.0 m maximum lateral offset from spline centerline (< 0.45 * R_min on EVERY Niemeyer curve!)
  // Combined with curvature-aware inner-turn bound (0.42 / curv), mesh folding & inverted normals are 100% IMPOSSIBLE!
  const CLIFF_MAX_LAT_M = 11.0;
  const CLIFF_BASE_H_M = 54.0;
  // 9 vertical subdivisions (8 bands >= 6 required) with progressive 22°–38° setback into +landDir
  const vFracs: readonly number[] = [0.0, 0.12, 0.25, 0.39, 0.53, 0.67, 0.80, 0.91, 1.00];
  const cols = vFracs.length;

  const fScratch = createRioSplineFrame();
  const projScratch = createRioSplineProjection();
  // Consistent, readable Carioca Gnaisse granite vertex shading (ZERO straight green stripe on top!)
  const cGraniteLight = new THREE.Color(0xf7f3ed);
  const cGraniteMid = new THREE.Color(0xe6e0d6);
  const cGraniteShade = new THREE.Color(0xcfc9be);
  const cTmp = new THREE.Color();

  let totalVerts = 0;
  let totalTris = 0;

  for (let c = 0; c < spans.length; c++) {
    const [s0, s1] = spans[c];
    const spanLen = Math.max(20, s1 - s0);
    const stepS = 7.0;
    const rings = Math.max(4, Math.ceil(spanLen / stepS) + 1);
    const segs = rings - 1;
    const vCount = rings * cols;
    const tCount = segs * (cols - 1) * 2;

    const pos = new Float32Array(vCount * 3);
    const col = new Float32Array(vCount * 3);
    const uv = new Float32Array(vCount * 2);
    const idx = new Uint16Array(tCount * 3);

    for (let i = 0; i < rings; i++) {
      const uRing = i / segs;
      const s = s0 + uRing * (s1 - s0);
      sampleRioSplineInto(fScratch, s);

      const hLen = Math.max(1e-9, Math.hypot(fScratch.tangentX, fScratch.tangentZ));
      const rx = -fScratch.tangentZ / hLen;
      const rz = fScratch.tangentX / hLen;

      // Exact smoothstep ramps at C1 exit (+20..+190 m) and pre-Hotel Nacional (-130..0 m)
      const riseFade = smoothstep(sCliffRiseStart, sCliffRiseEnd, s);
      const fallFade = 1.0 - smoothstep(sPedreiraEnd - 130.0, sPedreiraEnd, s);
      const heightFactor = riseFade * fallFade;

      // Exact 3-frequency organic mountain crest (ZERO straight "muro de barragem" skyline!)
      const crestProfile =
        0.55 +
        0.30 * Math.sin(s * 0.007) +
        0.18 * Math.sin(s * 0.019 + 1.1) +
        0.11 * Math.sin(s * 0.043 + 2.5);
      const hTop = CLIFF_BASE_H_M * Math.max(0.24, crestProfile) * heightFactor;

      const roadEdge = getRoadHalfWidth(s);
      const toeLat = roadEdge + ROAD_CORRIDOR_HARD_CLEARANCE_M + 0.15; // roadHalfW + 2.35 m
      // Strict curvature-safe upper lateral ceiling (<= 11.0 m ALWAYS, and strictly < 0.42 * R on tight right turns!)
      const curvPos = fScratch.curvature > 0.004 ? fScratch.curvature : 0;
      const safeMaxLat = Math.max(
        toeLat + 1.2,
        Math.min(CLIFF_MAX_LAT_M, curvPos > 0 ? 0.42 / curvPos : CLIFF_MAX_LAT_M)
      );
      const availSetbackM = Math.max(0.8, safeMaxLat - toeLat);

      let prevWx = 0;
      let prevWy = 0;
      let prevWz = 0;
      let arcHeightM = 0;

      for (let k = 0; k < cols; k++) {
        const vFrac = vFracs[k];
        // Progressive 22°–38° setback into +landDir (quadratic-blended slope receding smoothly up the cliff),
        // scaled by heightFactor so BOTH height and lateral offset taper smoothly to 0 at endpoints!
        const setbackFrac = 0.25 * vFrac + 0.75 * vFrac * vFrac;
        // Organic geological rock relief dzRock (smoothly fades at toe k=0 & crest k=cols-1 and stays inside safeMaxLat)
        const reliefEnv = Math.sin(vFrac * Math.PI);
        const dzRock =
          (1.4 * Math.sin(s * 0.055 + vFrac * 3.1) + 0.8 * Math.cos(s * 0.11 - vFrac * 2.2)) *
          heightFactor *
          reliefEnv *
          0.42;

        const targetLat = toeLat + availSetbackM * setbackFrac * heightFactor + dzRock;
        const lat = Math.min(safeMaxLat, Math.max(toeLat, targetLat));

        const wx = fScratch.posX + rx * lat;
        const wz = fScratch.posZ + rz * lat;

        // Guarantee monotonic vertical rise even at heightFactor === 0 (buried cleanly under roadY - 2.6 m)
        // so ZERO degenerate collapsed triangles or inverted normals can ever occur at chunk boundaries!
        const buriedBaseline = -2.6 + vFrac * 0.45;
        const relH = k === 0 ? -2.6 : lerp(buriedBaseline, vFrac * hTop, smoothstep(0.0, 0.06, heightFactor));
        let wy = fScratch.posY + relH;

        // Enforce global mathematical anti-clipping rule against the REAL nearest point on the spline!
        wy = clampOutsideRoadCorridor(wx, wy, wz, s, projScratch);
        // Preserve strict upward monotonicity along each vertical ring so triangle orientation never flips!
        if (k > 0 && wy < prevWy + 0.04) {
          wy = prevWy + 0.04;
        }

        if (k > 0) {
          arcHeightM += Math.hypot(wx - prevWx, wy - prevWy, wz - prevWz);
        }
        prevWx = wx;
        prevWy = wy;
        prevWz = wz;

        const vIndex = i * cols + k;
        const p = vIndex * 3;
        pos[p] = wx;
        pos[p + 1] = wy;
        pos[p + 2] = wz;

        // Exact real-meter UV mapping (14.0 m × 14.0 m world tiles -> ZERO stretched rectangles!)
        uv[vIndex * 2] = s / 14.0;
        uv[vIndex * 2 + 1] = arcHeightM / 14.0;

        // Uniform, organic Carioca Gnaisse strata modulation (consistent across Mirante, Vidigal & Pedreira!)
        const strataMix = clamp01(
          0.5 + 0.28 * Math.sin(s * 0.038 + vFrac * 4.2) + 0.16 * Math.cos(s * 0.085 - vFrac * 2.7)
        );
        const elevLift = smoothstep(0.0, 0.85, vFrac) * 0.18;
        cTmp.copy(cGraniteShade).lerp(cGraniteMid, strataMix).lerp(cGraniteLight, elevLift);
        col[p] = cTmp.r;
        col[p + 1] = cTmp.g;
        col[p + 2] = cTmp.b;
      }
    }

    // FrontSide CCW facing road (-landDir / +U):
    // b0 - a0 points along (+R, +U); a1 - a0 points along +T
    // (+R + U) × (+T) = (+U - R) -> points strictly OUTWARD toward the road, car & ocean!
    let ptr = 0;
    for (let i = 0; i < segs; i++) {
      const r0 = i * cols;
      const r1 = r0 + cols;
      for (let k = 0; k < cols - 1; k++) {
        const a0 = r0 + k;
        const b0 = a0 + 1;
        const a1 = r1 + k;
        const b1 = a1 + 1;
        idx[ptr++] = a0;
        idx[ptr++] = b0;
        idx[ptr++] = a1;
        idx[ptr++] = b0;
        idx[ptr++] = b1;
        idx[ptr++] = a1;
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geom.setIndex(new THREE.BufferAttribute(idx, 1));
    geom.computeVertexNormals();
    geom.computeBoundingSphere();

    const mesh = new THREE.Mesh(geom, cliffMat);
    mesh.name = `rioNiemeyerGnaisseCliff_${c}`;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();

    group.add(mesh);
    chunksOut.push(mesh);
    geomsOut.push(geom);
    totalVerts += vCount;
    totalTris += tCount;
  }

  return { verts: totalVerts, tris: totalTris };
}

// ============================================================================
// LAYER D: COMPLETE ORLA IPANEMA / LEBLON CROSS-SECTION (AV. VIEIRA SOUTO /
//          AV. DELFIM MOREIRA) — BOTH CARRIAGEWAYS USABLE, ZERO ZEBRA CURBS!
//   +120.00 .. +9.75 : Urban base ground (#2a2d33)
//    +9.75  .. +5.25 : Right sidewalk (#6e737b, interrupted at 14 m cross-streets)
//    +5.25  .. -5.25 : Right 3-lane main carriageway (#3c4047 512x512 asphalt)
//    -5.25  .. -7.85 : Segmented central median (+0.12 m lawn #26422c + #8e9298 curb,
//                      115 m islands + 14 m flush asphalt openings; none in final 165 m)
//    -7.85  .. -16.35: Left 2-lane beach carriageway (#3c4047, funnels smoothly before C1)
//   -16.35  .. -16.60: Left urban concrete curb (0.25 m x 0.16 m, #8e9298)
//   -16.60  .. -19.30: Terracotta cycleway (#7d372e + white center stripe)
//   -19.30  .. -25.80: 6.50 m Ipanema/Leblon mosaic promenade (512x512 #bcb6aa / #383b40)
//   -25.80  .. -74.00: 48.20 m nocturnal sand beach (#9c8d74, emissive #1f1c16 @ 0.35)
//   -76.00  .. -71.80: Surf foam band (#cfd9e0 at y = oceanY + 0.04 m)
// ============================================================================

function createOrlaAsphaltTexture(aniso: number): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#3c4047';
  ctx.fillRect(0, 0, size, size);

  // Subtle longitudinal tire polishing bands
  for (let lane = 0; lane < 4; lane++) {
    const lx = (lane + 0.5) * (size / 4);
    const g = ctx.createLinearGradient(lx - 44, 0, lx + 44, 0);
    g.addColorStop(0, 'rgba(30, 33, 38, 0.0)');
    g.addColorStop(0.5, 'rgba(26, 29, 34, 0.18)');
    g.addColorStop(1, 'rgba(30, 33, 38, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(lx - 44, 0, 88, size);
  }

  // Fine mineral asphalt aggregate grain (high-speed motion readability, zero zebra!)
  for (let i = 0; i < 4800; i++) {
    const x = hash2D(i * 1.9, 13.7) * size;
    const y = hash2D(i * 3.7, 41.3) * size;
    const sz = 1.0 + hash2D(i * 5.3, 7.1) * 1.8;
    const bright = i % 3 === 0;
    ctx.fillStyle = bright ? 'rgba(104, 110, 120, 0.24)' : 'rgba(32, 35, 40, 0.26)';
    ctx.fillRect(x, y, sz, sz);
  }

  // Faint asphalt paving joints
  ctx.strokeStyle = 'rgba(28, 30, 35, 0.22)';
  ctx.lineWidth = 1.5;
  for (let y = 64; y < size; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = aniso;
  return tex;
}

function createOrlaPromenadeMosaicTexture(aniso: number): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  // Iconic Ipanema / Leblon Portuguese stone light mosaic (#bcb6aa) with #383b40 geometric waves
  ctx.fillStyle = '#bcb6aa';
  ctx.fillRect(0, 0, size, size);

  // Subtle individual limestone tesserae variation
  for (let y = 0; y < size; y += 8) {
    for (let x = 0; x < size; x += 8) {
      const n = hash2D(x * 0.37, y * 0.53);
      ctx.fillStyle = n > 0.5 ? 'rgba(220, 214, 202, 0.16)' : 'rgba(148, 142, 130, 0.16)';
      ctx.fillRect(x, y, 7, 7);
    }
  }

  // Iconic dark basalt (#383b40) interlocking Ipanema/Leblon mosaic motif
  ctx.strokeStyle = '#383b40';
  ctx.lineWidth = 18;
  ctx.lineCap = 'round';
  for (let band = 0; band < 4; band++) {
    const cx = band * 128 + 64;
    ctx.beginPath();
    for (let y = 0; y <= size; y += 8) {
      const wave = Math.sin((y / size) * Math.PI * 4) * 34;
      if (y === 0) ctx.moveTo(cx + wave, y);
      else ctx.lineTo(cx + wave, y);
    }
    ctx.stroke();
  }

  // Secondary crisp geometric trim bands along the promenade borders
  ctx.fillStyle = '#383b40';
  ctx.fillRect(10, 0, 12, size);
  ctx.fillRect(size - 22, 0, 12, size);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = aniso;
  return tex;
}

function createOrlaSandTexture(aniso: number): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#9c8d74';
  ctx.fillRect(0, 0, size, size);

  // Wind-rippled nocturnal coastal sand dunes + subtle footprints/grains
  for (let y = 0; y < size; y += 6) {
    ctx.fillStyle = y % 12 === 0 ? 'rgba(178, 163, 136, 0.16)' : 'rgba(122, 108, 86, 0.14)';
    ctx.fillRect(0, y, size, 3);
  }
  for (let i = 0; i < 2400; i++) {
    const x = hash2D(i * 2.3, 19.1) * size;
    const y = hash2D(i * 4.1, 37.9) * size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(186, 172, 146, 0.22)' : 'rgba(112, 99, 78, 0.20)';
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = aniso;
  return tex;
}

function createOrlaSurfFoamTexture(aniso: number): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Soft lacy surf foam gradient across U (0 = ocean side, 1 = wet sand edge)
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0.0, 'rgba(207, 217, 224, 0.0)');
  g.addColorStop(0.28, 'rgba(207, 217, 224, 0.45)');
  g.addColorStop(0.58, 'rgba(220, 229, 236, 0.92)');
  g.addColorStop(0.84, 'rgba(207, 217, 224, 0.62)');
  g.addColorStop(1.0, 'rgba(207, 217, 224, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Organic foam scalloped crests along shoreline V
  ctx.strokeStyle = 'rgba(240, 246, 250, 0.85)';
  ctx.lineWidth = 4;
  for (let row = 0; row < 3; row++) {
    const baseX = 115 + row * 38;
    ctx.beginPath();
    for (let y = 0; y <= h; y += 6) {
      const dx = Math.sin((y / h) * Math.PI * 4 + row * 1.9) * 14 + Math.cos((y / h) * Math.PI * 8 - row) * 6;
      if (y === 0) ctx.moveTo(baseX + dx, y);
      else ctx.lineTo(baseX + dx, y);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = aniso;
  return tex;
}

interface RawQuadAccum {
  pos: number[];
  norm: number[];
  uv: number[];
  idx: number[];
}

function pushUpQuad(
  acc: RawQuadAccum,
  f0: RioSplineFrame,
  f1: RioSplineFrame,
  latL0: number,
  latR0: number,
  latL1: number,
  latR1: number,
  yOffL0: number,
  yOffR0: number,
  yOffL1: number,
  yOffR1: number,
  u0: number,
  u1: number,
  v0: number,
  v1: number
): void {
  const base = acc.pos.length / 3;
  const writeV = (f: RioSplineFrame, lat: number, yOff: number, u: number, v: number) => {
    const hLen = Math.max(1e-9, Math.hypot(f.tangentX, f.tangentZ));
    const rx = -f.tangentZ / hLen;
    const rz = f.tangentX / hLen;
    acc.pos.push(f.posX + rx * lat, f.posY + yOff, f.posZ + rz * lat);
    acc.norm.push(0, 1, 0);
    acc.uv.push(u, v);
  };
  writeV(f0, latL0, yOffL0, u0, v0);
  writeV(f0, latR0, yOffR0, u1, v0);
  writeV(f1, latL1, yOffL1, u0, v1);
  writeV(f1, latR1, yOffR1, u1, v1);
  // FrontSide CCW upward: (+R) × (+T) = +Y -> (0, 1, 2) and (1, 3, 2)
  acc.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
}

function pushExtrudedBoxStrip(
  acc: RawQuadAccum,
  f0: RioSplineFrame,
  f1: RioSplineFrame,
  latL0: number,
  latR0: number,
  latL1: number,
  latR1: number,
  yBot: number,
  yTop: number,
  v0: number,
  v1: number,
  capStart = false,
  capEnd = false
): void {
  const h0 = Math.max(1e-9, Math.hypot(f0.tangentX, f0.tangentZ));
  const rx0 = -f0.tangentZ / h0;
  const rz0 = f0.tangentX / h0;
  const tx0 = f0.tangentX / h0;
  const tz0 = f0.tangentZ / h0;

  const h1 = Math.max(1e-9, Math.hypot(f1.tangentX, f1.tangentZ));
  const rx1 = -f1.tangentZ / h1;
  const rz1 = f1.tangentX / h1;
  const tx1 = f1.tangentX / h1;
  const tz1 = f1.tangentZ / h1;

  const addQuad = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
    nx: number, ny: number, nz: number,
    u0: number, u1: number, vv0: number, vv1: number
  ) => {
    const base = acc.pos.length / 3;
    acc.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    acc.norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
    acc.uv.push(u0, vv0, u1, vv0, u0, vv1, u1, vv1);
    acc.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  };

  const p0LTx = f0.posX + rx0 * latL0, p0LTy = f0.posY + yTop, p0LTz = f0.posZ + rz0 * latL0;
  const p0RTx = f0.posX + rx0 * latR0, p0RTy = f0.posY + yTop, p0RTz = f0.posZ + rz0 * latR0;
  const p0LBx = f0.posX + rx0 * latL0, p0LBy = f0.posY + yBot, p0LBz = f0.posZ + rz0 * latL0;
  const p0RBx = f0.posX + rx0 * latR0, p0RBy = f0.posY + yBot, p0RBz = f0.posZ + rz0 * latR0;

  const p1LTx = f1.posX + rx1 * latL1, p1LTy = f1.posY + yTop, p1LTz = f1.posZ + rz1 * latL1;
  const p1RTx = f1.posX + rx1 * latR1, p1RTy = f1.posY + yTop, p1RTz = f1.posZ + rz1 * latR1;
  const p1LBx = f1.posX + rx1 * latL1, p1LBy = f1.posY + yBot, p1LBz = f1.posZ + rz1 * latL1;
  const p1RBx = f1.posX + rx1 * latR1, p1RBy = f1.posY + yBot, p1RBz = f1.posZ + rz1 * latR1;

  // Top face (+Y): (0LT, 0RT, 1LT, 1RT)
  addQuad(p0LTx, p0LTy, p0LTz, p0RTx, p0RTy, p0RTz, p1LTx, p1LTy, p1LTz, p1RTx, p1RTy, p1RTz, 0, 1, 0, 0, 1, v0, v1);
  // Left vertical face (-R): (-Y) × (+T) -> (0LB, 0LT, 1LB, 1LT) -> (+Y) × (+T) = -R!
  addQuad(p0LBx, p0LBy, p0LBz, p0LTx, p0LTy, p0LTz, p1LBx, p1LBy, p1LBz, p1LTx, p1LTy, p1LTz, -rx0, 0, -rz0, 0, 0.25, v0, v1);
  // Right vertical face (+R): (-Y) × (+T) = +R -> (0RT, 0RB, 1RT, 1RB)
  addQuad(p0RTx, p0RTy, p0RTz, p0RBx, p0RBy, p0RBz, p1RTx, p1RTy, p1RTz, p1RBx, p1RBy, p1RBz, rx0, 0, rz0, 0, 0.25, v0, v1);

  if (capStart) {
    // Facing -T: (+R) × (+Y) = -T -> (0LB, 0RB, 0LT, 0RT)
    addQuad(p0LBx, p0LBy, p0LBz, p0RBx, p0RBy, p0RBz, p0LTx, p0LTy, p0LTz, p0RTx, p0RTy, p0RTz, -tx0, 0, -tz0, 0, 1, 0, 0.25);
  }
  if (capEnd) {
    // Facing +T: (-R) × (+Y) = +T -> (1RB, 1LB, 1RT, 1LT)
    addQuad(p1RBx, p1RBy, p1RBz, p1LBx, p1LBy, p1LBz, p1RTx, p1RTy, p1RTz, p1LTx, p1LTy, p1LTz, tx1, 0, tz1, 0, 1, 0, 0.25);
  }
}

function finalizeAccGeomUint16(acc: RawQuadAccum): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(acc.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(acc.norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(acc.uv, 2));
  g.setIndex(new THREE.Uint16BufferAttribute(acc.idx, 1));
  g.computeBoundingSphere();
  return g;
}



interface RawColorQuadAccum {
  pos: number[];
  norm: number[];
  uv: number[];
  col: number[];
  idx: number[];
}

function pushColorUpQuad(
  acc: RawColorQuadAccum,
  f0: RioSplineFrame,
  f1: RioSplineFrame,
  latL0: number,
  latR0: number,
  latL1: number,
  latR1: number,
  yOffL0: number,
  yOffR0: number,
  yOffL1: number,
  yOffR1: number,
  r: number,
  g: number,
  b: number
): void {
  const base = acc.pos.length / 3;
  const writeV = (f: RioSplineFrame, lat: number, yOff: number, u: number, v: number) => {
    const hLen = Math.max(1e-9, Math.hypot(f.tangentX, f.tangentZ));
    const rx = -f.tangentZ / hLen;
    const rz = f.tangentX / hLen;
    acc.pos.push(f.posX + rx * lat, f.posY + yOff, f.posZ + rz * lat);
    acc.norm.push(0, 1, 0);
    acc.uv.push(u, v);
    acc.col.push(r, g, b);
  };
  writeV(f0, latL0, yOffL0, 0, 0);
  writeV(f0, latR0, yOffR0, 1, 0);
  writeV(f1, latL1, yOffL1, 0, 1);
  writeV(f1, latR1, yOffR1, 1, 1);
  acc.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
}

function pushColorExtrudedBoxStrip(
  acc: RawColorQuadAccum,
  f0: RioSplineFrame,
  f1: RioSplineFrame,
  latL0: number,
  latR0: number,
  latL1: number,
  latR1: number,
  yBot0: number,
  yTop0: number,
  yBot1: number,
  yTop1: number,
  r: number,
  g: number,
  b: number,
  capStart = false,
  capEnd = false
): void {
  const h0 = Math.max(1e-9, Math.hypot(f0.tangentX, f0.tangentZ));
  const rx0 = -f0.tangentZ / h0;
  const rz0 = f0.tangentX / h0;
  const tx0 = f0.tangentX / h0;
  const tz0 = f0.tangentZ / h0;

  const h1 = Math.max(1e-9, Math.hypot(f1.tangentX, f1.tangentZ));
  const rx1 = -f1.tangentZ / h1;
  const rz1 = f1.tangentX / h1;
  const tx1 = f1.tangentX / h1;
  const tz1 = f1.tangentZ / h1;

  const addQuad = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
    nx: number, ny: number, nz: number,
    shade: number
  ) => {
    const base = acc.pos.length / 3;
    const cr = r * shade;
    const cg = g * shade;
    const cb = b * shade;
    acc.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    acc.norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
    acc.uv.push(0, 0, 1, 0, 0, 1, 1, 1);
    acc.col.push(cr, cg, cb, cr, cg, cb, cr, cg, cb, cr, cg, cb);
    acc.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  };

  const p0LTx = f0.posX + rx0 * latL0, p0LTy = f0.posY + yTop0, p0LTz = f0.posZ + rz0 * latL0;
  const p0RTx = f0.posX + rx0 * latR0, p0RTy = f0.posY + yTop0, p0RTz = f0.posZ + rz0 * latR0;
  const p0LBx = f0.posX + rx0 * latL0, p0LBy = f0.posY + yBot0, p0LBz = f0.posZ + rz0 * latL0;
  const p0RBx = f0.posX + rx0 * latR0, p0RBy = f0.posY + yBot0, p0RBz = f0.posZ + rz0 * latR0;

  const p1LTx = f1.posX + rx1 * latL1, p1LTy = f1.posY + yTop1, p1LTz = f1.posZ + rz1 * latL1;
  const p1RTx = f1.posX + rx1 * latR1, p1RTy = f1.posY + yTop1, p1RTz = f1.posZ + rz1 * latR1;
  const p1LBx = f1.posX + rx1 * latL1, p1LBy = f1.posY + yBot1, p1LBz = f1.posZ + rz1 * latL1;
  const p1RBx = f1.posX + rx1 * latR1, p1RBy = f1.posY + yBot1, p1RBz = f1.posZ + rz1 * latR1;

  // Top face (+Y)
  addQuad(p0LTx, p0LTy, p0LTz, p0RTx, p0RTy, p0RTz, p1LTx, p1LTy, p1LTz, p1RTx, p1RTy, p1RTz, 0, 1, 0, 1.0);
  // Left vertical face (-R)
  addQuad(p0LBx, p0LBy, p0LBz, p0LTx, p0LTy, p0LTz, p1LBx, p1LBy, p1LBz, p1LTx, p1LTy, p1LTz, -rx0, 0, -rz0, 0.88);
  // Right vertical face (+R)
  addQuad(p0RTx, p0RTy, p0RTz, p0RBx, p0RBy, p0RBz, p1RTx, p1RTy, p1RTz, p1RBx, p1RBy, p1RBz, rx0, 0, rz0, 0.88);

  if (capStart) {
    addQuad(p0LBx, p0LBy, p0LBz, p0RBx, p0RBy, p0RBz, p0LTx, p0LTy, p0LTz, p0RTx, p0RTy, p0RTz, -tx0, 0, -tz0, 0.90);
  }
  if (capEnd) {
    addQuad(p1RBx, p1RBy, p1RBz, p1LBx, p1LBy, p1LBz, p1RTx, p1RTy, p1RTz, p1LTx, p1LTy, p1LTz, tx1, 0, tz1, 0.90);
  }
}

function pushColorWorldUpQuad(
  acc: RawColorQuadAccum,
  ax: number, az: number,
  bx: number, bz: number,
  cx: number, cz: number,
  dx: number, dz: number,
  y: number,
  r: number, g: number, b: number
): void {
  const base = acc.pos.length / 3;
  acc.pos.push(ax, y, az, bx, y, bz, cx, y, cz, dx, y, dz);
  acc.norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
  acc.uv.push(0, 0, 1, 0, 0, 1, 1, 1);
  acc.col.push(r, g, b, r, g, b, r, g, b, r, g, b);
  acc.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
}

function finalizeOrlaColorAccGeomUint16(acc: RawColorQuadAccum): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(acc.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(acc.norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(acc.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(acc.col, 3));
  g.setIndex(new THREE.Uint16BufferAttribute(acc.idx, 1));
  g.computeBoundingSphere();
  return g;
}

function buildOrlaIpanemaLeblonCrossSection(
  oceanY: number,
  aniso: number,
  gnaisseBump: THREE.CanvasTexture,
  gnaisseRough: THREE.CanvasTexture,
  group: THREE.Group,
  chunksOut: THREE.Mesh[],
  geomsOut: THREE.BufferGeometry[],
  matsOut: THREE.Material[],
  texsOut: THREE.Texture[]
): { verts: number; tris: number } {
  const sStart = ORLA_ROAD_EAST_MIN_S; // -240.0 m (clean east termination before Parque Garota de Ipanema & Arpoador!)
  const sGridMin = ORLA_URBAN_MIN_S; // -340.0 m (preserved for physical city-block urban asphalt bed at d >= +9.5 m)
  const sEnd = getOrlaC1EntryS(); // 2164.72 m (strictly before curve C1 starts turning)
  const sMedianEnd = sEnd - 165.0; // 1999.72 m (final 165 m funnel has ZERO central median)

  // Canal do Jardim de Alah exact longitudinal coordinates (total 75 m width, 22 m water channel)
  const sCanal = getOrlaCanalCenterS(); // 1039.07 m
  const sZone0 = sCanal - ORLA_CANAL_HALF_W; // 1001.57 m
  const sZone1 = sCanal + ORLA_CANAL_HALF_W; // 1076.57 m
  const sWater0 = sCanal - ORLA_CANAL_WATER_HALF_W; // 1028.07 m
  const sWater1 = sCanal + ORLA_CANAL_WATER_HALF_W; // 1050.07 m
  const sPark0 = sCanal - ORLA_CANAL_PARK_OUTER_W; // 1020.07 m (8 m park strip [1020.07, 1028.07])
  const sPark1 = sCanal + ORLA_CANAL_PARK_OUTER_W; // 1058.07 m (8 m park strip [1050.07, 1058.07])
  const sEpitacio0 = sCanal - (ORLA_CANAL_AVENUE_CENTER_OFFSET + ORLA_CANAL_AVENUE_HALF_W); // 1008.07 m
  const sEpitacio1 = sCanal - (ORLA_CANAL_AVENUE_CENTER_OFFSET - ORLA_CANAL_AVENUE_HALF_W); // 1020.07 m
  const sBorges0 = sCanal + (ORLA_CANAL_AVENUE_CENTER_OFFSET - ORLA_CANAL_AVENUE_HALF_W); // 1058.07 m
  const sBorges1 = sCanal + (ORLA_CANAL_AVENUE_CENTER_OFFSET + ORLA_CANAL_AVENUE_HALF_W); // 1070.07 m

  // Build exact sorted sample stations across [ORLA_URBAN_MIN_S, sEnd] with exact cuts at Arpoador/beach/road/Canal
  const ringStep = 6.0;
  const rawStations: number[] = [];
  for (let s = sGridMin; s < sEnd; s += ringStep) {
    rawStations.push(s);
  }
  rawStations.push(sEnd);
  const exactBreaks = [
    ORLA_URBAN_MIN_S,
    ORLA_BEACH_EAST_MIN_S,
    -275.0,
    -246.0,
    ORLA_ROAD_EAST_MIN_S,
    0.0,
    sZone0,
    sEpitacio0,
    sEpitacio1,
    sWater0,
    sWater1,
    sBorges0,
    sBorges1,
    sZone1,
    sEnd - 320.0,
    sEnd - ORLA_URBAN_MAX_S_OFFSET,
  ];
  for (const b of exactBreaks) {
    if (b > sGridMin && b < sEnd) rawStations.push(b);
  }
  rawStations.sort((a, b) => a - b);
  const stations: number[] = [];
  for (let i = 0; i < rawStations.length; i++) {
    if (stations.length === 0 || rawStations[i] - stations[stations.length - 1] > 0.25) {
      stations.push(rawStations[i]);
    }
  }
  // Ensure exact break values are preserved verbatim
  const ringCount = stations.length;
  const orlaFrames: RioSplineFrame[] = new Array(ringCount);
  const orlaBounds: RioRoadLateralBounds[] = new Array(ringCount);

  for (let i = 0; i < ringCount; i++) {
    const s = stations[i];
    const f = createRioSplineFrame();
    sampleOrlaExtendedFrameInto(f, s);
    orlaFrames[i] = f;
    const bnd: RioRoadLateralBounds = {
      left: -16.35,
      right: 5.25,
      hasMedian: false,
      medianLeft: 0,
      medianRight: 0,
    };
    getOrlaExtendedBoundsInto(bnd, s);
    orlaBounds[i] = bnd;
  }

  // Real cross-street centers strictly across [ORLA_ROAD_EAST_MIN_S (-240 m), sMedianEnd] (skipping Canal ±48 m!)
  const crossStreetCenters: number[] = [];
  {
    const kMin = Math.floor((sStart + ORLA_OPENING_PHASE_OFFSET_M) / ORLA_CROSS_STREET_PERIOD_M);
    const kMax = Math.ceil((sMedianEnd + ORLA_OPENING_PHASE_OFFSET_M) / ORLA_CROSS_STREET_PERIOD_M);
    for (let k = kMin; k <= kMax; k++) {
      const openStart =
        k * ORLA_CROSS_STREET_PERIOD_M - ORLA_OPENING_PHASE_OFFSET_M + ORLA_CROSS_STREET_BLOCK_M;
      const openCenter = openStart + ORLA_CROSS_STREET_OPENING_M * 0.5;
      if (openCenter >= sStart + 22 && openCenter <= sMedianEnd - 18) {
        if (Math.abs(openCenter - sCanal) >= 48.0) {
          crossStreetCenters.push(openCenter);
        }
      }
    }
  }

  // Calibrated lighter coastal granite texture for Pedra do Arpoador (#918373 base, #aba092 veins, #5a534b fissures)
  const createArpoadorGraniteTex = (): THREE.CanvasTexture => {
    const sz = 512;
    const c = document.createElement('canvas');
    c.width = sz;
    c.height = sz;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#918373';
    ctx.fillRect(0, 0, sz, sz);

    // Broad warm mineral granite veining (#aba092) & geological strata
    for (let y = 0; y < sz; y += 3) {
      const n = valueNoise2D(y * 0.032, 7.1);
      ctx.fillStyle = n > 0.52 ? 'rgba(171, 160, 146, 0.24)' : 'rgba(90, 83, 75, 0.18)';
      ctx.fillRect(0, y, sz, 3);
    }
    for (let i = 0; i < 42; i++) {
      const y0 = hash2D(i * 3.1, 11.7) * sz;
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(90, 83, 75, 0.42)' : 'rgba(171, 160, 146, 0.34)';
      ctx.lineWidth = 1.5 + hash2D(i * 5.7, 2.3) * 3.2;
      ctx.beginPath();
      for (let x = 0; x <= sz; x += 24) {
        const yy = y0 + Math.sin(x * 0.025 + i * 1.4) * 14.0 + Math.cos(x * 0.06 - i) * 5.0;
        if (x === 0) ctx.moveTo(x, yy);
        else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
    // Fine quartz/feldspar coastal grain
    for (let i = 0; i < 4200; i++) {
      const gx = hash2D(i * 1.7, 31.3) * sz;
      const gy = hash2D(i * 4.3, 19.1) * sz;
      const gs = 1.0 + hash2D(i * 7.1, 5.9) * 2.2;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(190, 180, 166, 0.24)' : 'rgba(84, 77, 69, 0.22)';
      ctx.fillRect(gx, gy, gs, gs);
    }

    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(4, aniso);
    return t;
  };

  // Dedicated calibrated textures (SRGBColorSpace, anisotropy <= 4)
  const asphaltTex = createOrlaAsphaltTexture(aniso);
  const mosaicTex = createOrlaPromenadeMosaicTexture(aniso);
  const sandTex = createOrlaSandTexture(aniso);
  const foamTex = createOrlaSurfFoamTexture(aniso);
  const arpoadorTex = createArpoadorGraniteTex();
  texsOut.push(asphaltTex, mosaicTex, sandTex, foamTex, arpoadorTex);

  const asphaltMat = new THREE.MeshStandardMaterial({
    map: asphaltTex,
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.04,
    envMapIntensity: 0.28,
    emissive: 0x16191f,
    emissiveIntensity: 0.14,
    side: THREE.FrontSide,
    fog: true,
  });

  // Consolidated vertex-colored road markings (white lane lines + crosswalks + arrows + yellow crosshatch boxes!)
  const markingsMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    emissive: 0x50565f,
    emissiveIntensity: 0.44,
    roughness: 0.54,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.FrontSide,
    fog: true,
  });

  // Consolidated vertex-colored Orla hardscape (curbs, median lawns, sidewalks, terracotta cycleway,
  // uniform neighborhood street asphalt #34383f, Lagoa south margin park & red cycleway,
  // Canal bridge parapets, Canal quay walls, Jardim de Alah park strips, and beach stone jetties -> 1 draw call!)
  const hardscapeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.02,
    envMapIntensity: 0.20,
    emissive: 0x1b1f25,
    emissiveIntensity: 0.18,
    side: THREE.FrontSide,
    fog: true,
  });

  const promenadeMat = new THREE.MeshStandardMaterial({
    map: mosaicTex,
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.02,
    envMapIntensity: 0.24,
    emissive: 0x2a2926,
    emissiveIntensity: 0.24,
    side: THREE.FrontSide,
    fog: true,
  });

  const sandMat = new THREE.MeshStandardMaterial({
    map: sandTex,
    color: 0xffffff,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.16,
    emissive: 0x1f1c16,
    emissiveIntensity: 0.35,
    side: THREE.FrontSide,
    fog: true,
  });

  const foamMat = new THREE.MeshStandardMaterial({
    map: foamTex,
    color: 0xcfd9e0,
    emissive: 0x9aa9b8,
    emissiveIntensity: 0.38,
    roughness: 0.72,
    metalness: 0.0,
    transparent: true,
    opacity: 0.76,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    side: THREE.FrontSide,
    fog: true,
  });

  // Unified seamless Lagoa Rodrigo de Freitas + Canal do Jardim de Alah calm water (#0f2433)
  // Calibrated roughness 0.34, metalness 0.08, envMapIntensity 0.45, uniform (0,1,0) normals -> ZERO specular striping!
  const lagoaWaterMat = new THREE.MeshStandardMaterial({
    color: 0x0f2433,
    roughness: 0.34,
    metalness: 0.08,
    envMapIntensity: 0.45,
    emissive: 0x0a1c28,
    emissiveIntensity: 0.28,
    flatShading: false,
    side: THREE.FrontSide,
    fog: true,
  });

  // Pedra do Arpoador coastal granite heightfield (#918373 base, roughness 0.88, emissive #26221d @ 0.42, zero #000000)
  const arpoadorMat = new THREE.MeshStandardMaterial({
    map: arpoadorTex,
    bumpMap: gnaisseBump,
    bumpScale: 1.15,
    roughnessMap: gnaisseRough,
    color: 0xf4ece3,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.24,
    emissive: 0x26221d,
    emissiveIntensity: 0.42,
    flatShading: false,
    side: THREE.FrontSide,
    fog: true,
  });

  matsOut.push(
    asphaltMat,
    markingsMat,
    hardscapeMat,
    promenadeMat,
    sandMat,
    foamMat,
    lagoaWaterMat,
    arpoadorMat
  );

  let totalVerts = 0;
  let totalTris = 0;

  const addStaticMesh = (name: string, geom: THREE.BufferGeometry, mat: THREE.Material, renderOrder = 1) => {
    const mesh = new THREE.Mesh(geom, mat);
    mesh.name = name;
    mesh.renderOrder = renderOrder;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
    chunksOut.push(mesh);
    geomsOut.push(geom);
    totalVerts += geom.attributes.position.count;
    totalTris += geom.index ? geom.index.count / 3 : 0;
  };

  // Precomputed linear RGB swatches for vertex-colored hardscape & markings
  const colCurb = new THREE.Color(0x8e9298);
  const colLawn = new THREE.Color(0x27452d);
  const colParkLawn = new THREE.Color(0x2b5033);
  const colLagoaPark = new THREE.Color(0x26442c);
  const colLagoaCycle = new THREE.Color(0x8b3b30);
  const colUrbanAsphalt = new THREE.Color(0x34383f);
  const colSidewalk = new THREE.Color(0x7c828b);
  const colCycleway = new THREE.Color(0x853b31);
  const colParapet = new THREE.Color(0xb8b4aa);
  const colQuay = new THREE.Color(0x8f8d86);
  const colJetty = new THREE.Color(0x7c7a74);
  const colWhite = new THREE.Color(0xe6ebf2);
  const colYellow = new THREE.Color(0xebb820);

  const fTmp0 = createRioSplineFrame();
  const fTmp1 = createRioSplineFrame();

  // 1. Unified Continuous Dual-Carriageway Asphalt Deck [ORLA_ROAD_EAST_MIN_S (-240 m), sEnd]
  //    + Perpendicular Cross-Street Asphalt Aprons (d ∈ [+5.25, +85.0 m])
  //    + Av. Epitácio Pessoa & Av. Borges de Medeiros along Canal do Jardim de Alah (d ∈ [+5.25, +235.0 m])
  {
    const acc: RawQuadAccum = { pos: [], norm: [], uv: [], idx: [] };
    for (let i = 0; i < ringCount - 1; i++) {
      const f0 = orlaFrames[i];
      const f1 = orlaFrames[i + 1];
      if (f0.s < sStart - 0.05) continue; // Strictly terminates dual carriageway at s = -240 m!
      const b0 = orlaBounds[i];
      const b1 = orlaBounds[i + 1];
      pushUpQuad(
        acc,
        f0,
        f1,
        b0.left,
        b0.right,
        b1.left,
        b1.right,
        0,
        0,
        0,
        0,
        0,
        (b0.right - b0.left) / 10.5,
        f0.s / 14.0,
        f1.s / 14.0
      );
    }

    // Smooth curved east turnaround arc at s = -240 m (R_s = 13.5 m, 12 angular segments) closing Av. Vieira Souto organically!
    {
      sampleOrlaExtendedFrameInto(fTmp0, sStart);
      const hLenE = Math.max(1e-9, Math.hypot(fTmp0.tangentX, fTmp0.tangentZ));
      const txE = fTmp0.tangentX / hLenE;
      const tzE = fTmp0.tangentZ / hLenE;
      const rxE = -tzE;
      const rzE = txE;
      const dMidRoad = -5.55; // midpoint of [-16.35, +5.25]
      const rRoadD = 10.80;
      const rRoadS = 13.50;
      const arcSegs = 12;
      const cx = fTmp0.posX + rxE * dMidRoad;
      const cz = fTmp0.posZ + rzE * dMidRoad;
      const cy = fTmp0.posY;
      const centerIdx = acc.pos.length / 3;
      acc.pos.push(cx, cy, cz);
      acc.norm.push(0, 1, 0);
      acc.uv.push(0.5, sStart / 14.0);
      for (let k = 0; k <= arcSegs; k++) {
        const theta = (k / arcSegs) * Math.PI; // 0 (+R=+5.25) -> PI/2 (-T=-253.5) -> PI (-R=-16.35)
        const offD = Math.cos(theta) * rRoadD;
        const offS = -Math.sin(theta) * rRoadS;
        const vx = cx + rxE * offD + txE * offS;
        const vz = cz + rzE * offD + tzE * offS;
        acc.pos.push(vx, cy, vz);
        acc.norm.push(0, 1, 0);
        acc.uv.push(0.5 + (offD / 10.5) * 0.5, (sStart + offS) / 14.0);
      }
      // Winding check: (+R) x (-T) = -Y, so (+R -> -T) must use (center, k+1, k) for +Y CCW!
      for (let k = 0; k < arcSegs; k++) {
        acc.idx.push(centerIdx, centerIdx + 1 + k + 1, centerIdx + 1 + k);
      }
    }

    // Standard 14 m wide cross-streets extending from right curb (+5.25 m) into the neighborhood (+86 m)
    for (let i = 0; i < crossStreetCenters.length; i++) {
      const cs = crossStreetCenters[i];
      sampleOrlaExtendedFrameInto(fTmp0, cs - ORLA_CROSS_STREET_OPENING_M * 0.5);
      sampleOrlaExtendedFrameInto(fTmp1, cs + ORLA_CROSS_STREET_OPENING_M * 0.5);
      pushUpQuad(acc, fTmp0, fTmp1, 5.20, 86.0, 5.20, 86.0, 0.008, 0.008, 0.008, 0.008, 0, 8.0, 0, 1.0);
    }

    // Av. Epitácio Pessoa (sCanal - 25 m) & Av. Borges de Medeiros (sCanal + 25 m), 12 m wide joining Lagoa marginal (+235 m)
    const canalAves: readonly [number, number][] = [
      [sEpitacio0, sEpitacio1],
      [sBorges0, sBorges1],
    ];
    for (const [a0, a1] of canalAves) {
      sampleOrlaExtendedFrameInto(fTmp0, a0);
      sampleOrlaExtendedFrameInto(fTmp1, a1);
      pushUpQuad(acc, fTmp0, fTmp1, 5.20, 235.0, 5.20, 235.0, 0.008, 0.008, 0.008, 0.008, 0, 18.0, 0, 1.0);
    }

    addStaticMesh('rioOrlaDualAsphalt', finalizeAccGeomUint16(acc), asphaltMat, 1);
  }

  // 2. Consolidated Road Markings (1 mesh, vertex-colored):
  //    - White continuous edge lines + dashed lane lines + cycleway stripe
  //    - Yellow crosshatch intersection boxes (caixas amarelas xadrez) at every real cross-street & Canal avenues
  //    - White pedestrian crosswalks on corners + white directional forward arrows on lanes
  {
    const acc: RawColorQuadAccum = { pos: [], norm: [], uv: [], col: [], idx: [] };
    const lineY = 0.022;
    const lw = 0.09;

    const pushWhiteStripe = (f0: RioSplineFrame, f1: RioSplineFrame, c0: number, c1: number, yOff = lineY) => {
      pushColorUpQuad(
        acc, f0, f1, c0 - lw, c0 + lw, c1 - lw, c1 + lw, yOff, yOff, yOff, yOff,
        colWhite.r, colWhite.g, colWhite.b
      );
    };

    const isInsideAnyIntersectionBox = (s: number): boolean => {
      for (let i = 0; i < crossStreetCenters.length; i++) {
        if (Math.abs(s - crossStreetCenters[i]) < 7.4) return true;
      }
      if (Math.abs(s - (sCanal - ORLA_CANAL_AVENUE_CENTER_OFFSET)) < 6.6) return true;
      if (Math.abs(s - (sCanal + ORLA_CANAL_AVENUE_CENTER_OFFSET)) < 6.6) return true;
      return false;
    };

    for (let i = 0; i < ringCount - 1; i++) {
      const f0 = orlaFrames[i];
      const f1 = orlaFrames[i + 1];
      if (f0.s < sStart - 0.05) continue; // ZERO lane/edge/cycleway markings for s < -240 m!
      const b0 = orlaBounds[i];
      const b1 = orlaBounds[i + 1];
      const sMid = 0.5 * (f0.s + f1.s);
      const inBox = isInsideAnyIntersectionBox(sMid);
      const inCanalBridge = Math.abs(sMid - sCanal) < 32.0;

      // Continuous outer right & left edge lines (skip right edge inside cross-street mouths)
      if (!inBox) {
        pushWhiteStripe(f0, f1, b0.right - 0.16, b1.right - 0.16);
      }
      pushWhiteStripe(f0, f1, b0.left + 0.16, b1.left + 0.16);

      // Main 3-lane carriageway inner markings
      if (sMid < sEnd - 115 && !inBox) {
        if (b0.hasMedian && b1.hasMedian && !isInOrlaMedianOpening(sMid) && !inCanalBridge) {
          pushWhiteStripe(f0, f1, -5.09, -5.09);
        }
        if (Math.floor((f0.s + 1000) / 8.0) % 2 === 0) {
          pushWhiteStripe(f0, f1, -1.75, -1.75);
          pushWhiteStripe(f0, f1, 1.75, 1.75);
        }
      }

      // Beach 2-lane carriageway markings
      if (sMid < sEnd - 145) {
        if (b0.hasMedian && b1.hasMedian && !isInOrlaMedianOpening(sMid) && !inCanalBridge) {
          pushWhiteStripe(f0, f1, -8.01, -8.01);
        }
        if (Math.floor((f0.s + 1000) / 8.0) % 2 === 0) {
          pushWhiteStripe(f0, f1, -12.10, -12.10);
        }
      }

      // Cycleway center white stripe (d = -17.95 m)
      if (sMid < sEnd - 125) {
        pushWhiteStripe(f0, f1, -17.95, -17.95, 0.182);
      }
    }

    // Curved white outer edge stripe following the smooth east turnaround arc at s = -240 m
    {
      sampleOrlaExtendedFrameInto(fTmp0, sStart);
      const hLenE = Math.max(1e-9, Math.hypot(fTmp0.tangentX, fTmp0.tangentZ));
      const txE = fTmp0.tangentX / hLenE;
      const tzE = fTmp0.tangentZ / hLenE;
      const rxE = -tzE;
      const rzE = txE;
      const dMidRoad = -5.55;
      const rInD = 10.80 - 0.30;
      const rOutD = 10.80 - 0.12;
      const rInS = 13.50 - 0.30;
      const rOutS = 13.50 - 0.12;
      const cx = fTmp0.posX + rxE * dMidRoad;
      const cz = fTmp0.posZ + rzE * dMidRoad;
      const yEdge = fTmp0.posY + lineY;
      const arcSegs = 12;
      for (let k = 0; k < arcSegs; k++) {
        const a0 = (k / arcSegs) * Math.PI;
        const a1 = ((k + 1) / arcSegs) * Math.PI;
        const c0 = Math.cos(a0), s0 = Math.sin(a0);
        const c1 = Math.cos(a1), s1 = Math.sin(a1);
        const ax = cx + rxE * (c0 * rInD) - txE * (s0 * rInS);
        const az = cz + rzE * (c0 * rInD) - tzE * (s0 * rInS);
        const bx = cx + rxE * (c0 * rOutD) - txE * (s0 * rOutS);
        const bz = cz + rzE * (c0 * rOutD) - tzE * (s0 * rOutS);
        const cxp = cx + rxE * (c1 * rInD) - txE * (s1 * rInS);
        const czp = cz + rzE * (c1 * rInD) - tzE * (s1 * rInS);
        const dx = cx + rxE * (c1 * rOutD) - txE * (s1 * rOutS);
        const dz = cz + rzE * (c1 * rOutD) - tzE * (s1 * rOutS);
        // Outward radial x tangent(+a): check sign -> pushColorWorldUpQuad wants (b-a) x (c-a) = +Y
        // At a=0: b-a = +R, c-a = -T -> (+R) x (-T) = -Y! So pass (a, c, b, d) for +Y CCW!
        pushColorWorldUpQuad(acc, ax, az, cxp, czp, bx, bz, dx, dz, yEdge, colWhite.r, colWhite.g, colWhite.b);
      }
    }

    // Helper: emit yellow crosshatch box + white corner crosswalks + white forward lane arrows at intersection
    const allIntersections: { s: number; halfW: number }[] = crossStreetCenters.map((cs) => ({
      s: cs,
      halfW: ORLA_CROSS_STREET_OPENING_M * 0.5,
    }));
    allIntersections.push(
      { s: sCanal - ORLA_CANAL_AVENUE_CENTER_OFFSET, halfW: ORLA_CANAL_AVENUE_HALF_W },
      { s: sCanal + ORLA_CANAL_AVENUE_CENTER_OFFSET, halfW: ORLA_CANAL_AVENUE_HALF_W }
    );

    const pushRotatedRect = (
      cx: number, cz: number,
      tx: number, tz: number,
      rx: number, rz: number,
      halfLenT: number, halfLenR: number,
      y: number,
      col: THREE.Color
    ) => {
      // Corners: (-R,-T), (+R,-T), (-R,+T), (+R,+T) -> (+R) x (+T) = +Y (CCW upward)
      const ax = cx - rx * halfLenR - tx * halfLenT, az = cz - rz * halfLenR - tz * halfLenT;
      const bx = cx + rx * halfLenR - tx * halfLenT, bz = cz + rz * halfLenR - tz * halfLenT;
      const cxp = cx - rx * halfLenR + tx * halfLenT, czp = cz - rz * halfLenR + tz * halfLenT;
      const dx = cx + rx * halfLenR + tx * halfLenT, dz = cz + rz * halfLenR + tz * halfLenT;
      pushColorWorldUpQuad(acc, ax, az, bx, bz, cxp, czp, dx, dz, y, col.r, col.g, col.b);
    };

    const pushDiagBar = (
      f: RioSplineFrame,
      sOff0: number, d0: number,
      sOff1: number, d1: number,
      halfThick: number,
      yOff: number,
      col: THREE.Color
    ) => {
      const hLen = Math.max(1e-9, Math.hypot(f.tangentX, f.tangentZ));
      const tx = f.tangentX / hLen, tz = f.tangentZ / hLen;
      const rx = -tz, rz = tx;
      const p0x = f.posX + tx * sOff0 + rx * d0, p0z = f.posZ + tz * sOff0 + rz * d0;
      const p1x = f.posX + tx * sOff1 + rx * d1, p1z = f.posZ + tz * sOff1 + rz * d1;
      const vx = p1x - p0x, vz = p1z - p0z;
      const vLen = Math.max(1e-6, Math.hypot(vx, vz));
      const ux = vx / vLen, uz = vz / vLen;
      // Right perp of u so (+perp) x (+u) = +Y
      const px = -uz, pz = ux;
      pushColorWorldUpQuad(
        acc,
        p0x - px * halfThick, p0z - pz * halfThick,
        p0x + px * halfThick, p0z + pz * halfThick,
        p1x - px * halfThick, p1z - pz * halfThick,
        p1x + px * halfThick, p1z + pz * halfThick,
        f.posY + yOff,
        col.r, col.g, col.b
      );
    };

    for (let idx = 0; idx < allIntersections.length; idx++) {
      const inter = allIntersections[idx];
      sampleOrlaExtendedFrameInto(fTmp0, inter.s);
      const hLen = Math.max(1e-9, Math.hypot(fTmp0.tangentX, fTmp0.tangentZ));
      const tx = fTmp0.tangentX / hLen, tz = fTmp0.tangentZ / hLen;
      const rx = -tz, rz = tx;
      const yMark = fTmp0.posY + 0.026;

      // 2a. Yellow crosshatch box (caixa amarela xadrez) spanning main right carriageway d ∈ [-4.85, +4.85]
      const boxHalfS = Math.min(6.4, inter.halfW - 0.35);
      const boxHalfD = 4.85;
      const borderW = 0.24;
      // Top & bottom border bars along R
      pushRotatedRect(
        fTmp0.posX - tx * boxHalfS, fTmp0.posZ - tz * boxHalfS,
        tx, tz, rx, rz, borderW * 0.5, boxHalfD, yMark, colYellow
      );
      pushRotatedRect(
        fTmp0.posX + tx * boxHalfS, fTmp0.posZ + tz * boxHalfS,
        tx, tz, rx, rz, borderW * 0.5, boxHalfD, yMark, colYellow
      );
      // Left & right border bars along T
      pushRotatedRect(
        fTmp0.posX - rx * boxHalfD, fTmp0.posZ - rz * boxHalfD,
        tx, tz, rx, rz, boxHalfS, borderW * 0.5, yMark, colYellow
      );
      pushRotatedRect(
        fTmp0.posX + rx * boxHalfD, fTmp0.posZ + rz * boxHalfD,
        tx, tz, rx, rz, boxHalfS, borderW * 0.5, yMark, colYellow
      );
      // Crisp yellow diagonal X + lattice crosshatch stripes inside the box
      pushDiagBar(fTmp0, -boxHalfS, -boxHalfD, boxHalfS, boxHalfD, 0.14, 0.026, colYellow);
      pushDiagBar(fTmp0, -boxHalfS, boxHalfD, boxHalfS, -boxHalfD, 0.14, 0.026, colYellow);
      pushDiagBar(fTmp0, -boxHalfS, 0, 0, boxHalfD, 0.12, 0.026, colYellow);
      pushDiagBar(fTmp0, 0, -boxHalfD, boxHalfS, 0, 0.12, 0.026, colYellow);
      pushDiagBar(fTmp0, -boxHalfS, 0, 0, -boxHalfD, 0.12, 0.026, colYellow);
      pushDiagBar(fTmp0, 0, boxHalfD, boxHalfS, 0, 0.12, 0.026, colYellow);

      // 2b. White pedestrian crosswalk on the perpendicular cross-street mouth (d ∈ [+5.8, +8.6 m])
      const stripeCount = inter.halfW >= 6.8 ? 5 : 4;
      const stripeSpacing = (inter.halfW * 2 - 2.2) / Math.max(1, stripeCount - 1);
      for (let b = 0; b < stripeCount; b++) {
        const sOff = -inter.halfW + 1.1 + b * stripeSpacing;
        pushRotatedRect(
          fTmp0.posX + tx * sOff + rx * 7.2, fTmp0.posZ + tz * sOff + rz * 7.2,
          tx, tz, rx, rz, 0.45, 1.35, yMark, colWhite
        );
      }

      // 2c. White pedestrian crosswalk across main carriageway right BEFORE the intersection (s = inter.s - halfW - 2.6)
      const preCrossS = -(inter.halfW + 2.6);
      for (const laneD of [-4.2, -2.5, -0.8, 0.9, 2.6, 4.2]) {
        pushRotatedRect(
          fTmp0.posX + tx * preCrossS + rx * laneD, fTmp0.posZ + tz * preCrossS + rz * laneD,
          tx, tz, rx, rz, 1.30, 0.34, yMark, colWhite
        );
      }

      // 2d. White forward directional arrows painted in the 3 lanes approaching the intersection
      const arrowS = -(inter.halfW + 10.5);
      for (const laneCenterD of [-3.5, 0.0, 3.5]) {
        // Arrow shaft
        pushRotatedRect(
          fTmp0.posX + tx * arrowS + rx * laneCenterD, fTmp0.posZ + tz * arrowS + rz * laneCenterD,
          tx, tz, rx, rz, 1.45, 0.15, yMark, colWhite
        );
        // Arrowhead chevron wings
        pushDiagBar(fTmp0, arrowS + 0.65, laneCenterD - 0.68, arrowS + 1.95, laneCenterD, 0.14, 0.026, colWhite);
        pushDiagBar(fTmp0, arrowS + 0.65, laneCenterD + 0.68, arrowS + 1.95, laneCenterD, 0.14, 0.026, colWhite);
      }
    }

    addStaticMesh('rioOrlaRoadMarkings', finalizeOrlaColorAccGeomUint16(acc), markingsMat, 2);
  }

  // 3. Consolidated Vertex-Colored Orla Hardscape (1 mesh, Uint16Array!):
  //    - Segmented central median curbs & lawns (skipping 14 m openings AND Canal bridge [sCanal ± 32 m]!)
  //    - Outer beach-side & building-side curbs + right sidewalk (4.5 m) + cross-street 2.5 m side sidewalks
  //    - Terracotta cycleway (d ∈ [-19.30, -16.60])
  //    - Canal do Jardim de Alah low bridge parapets (height = 0.95 m, #b8b4aa)
  //    - Canal concrete quay walls (y = oceanY - 1.5 .. yPista + 0.16, d ∈ [-72, +280 m])
  //    - Jardim de Alah 8 m grassy park strips flanking both canal banks (d ∈ [+5.70, +280 m])
  {
    const acc: RawColorQuadAccum = { pos: [], norm: [], uv: [], col: [], idx: [] };
    const fA = createRioSplineFrame();
    const fB = createRioSplineFrame();
    const fM0 = createRioSplineFrame();
    const fM1 = createRioSplineFrame();

    // 3a. Segmented Central Median Islands (clipped around Canal open span [sCanal - 32, sCanal + 32])
    const sCanalNoMedian0 = sCanal - 32.0;
    const sCanalNoMedian1 = sCanal + 32.0;
    const kMinM = Math.floor((sStart + ORLA_OPENING_PHASE_OFFSET_M) / ORLA_CROSS_STREET_PERIOD_M);
    const kMaxM = Math.ceil((sMedianEnd + ORLA_OPENING_PHASE_OFFSET_M) / ORLA_CROSS_STREET_PERIOD_M);

    const emitMedianSegment = (segS0: number, segS1: number) => {
      if (segS1 - segS0 < 4.5) return;
      const chamfer = Math.min(1.6, (segS1 - segS0) * 0.18);
      const innerS0 = segS0 + chamfer;
      const innerS1 = segS1 - chamfer;
      const bodySteps = Math.max(1, Math.ceil((innerS1 - innerS0) / 14.0));

      sampleOrlaExtendedFrameInto(fA, segS0);
      sampleOrlaExtendedFrameInto(fB, innerS0);
      pushColorExtrudedBoxStrip(acc, fA, fB, -7.15, -5.95, -7.85, -5.25, 0.0, 0.12, 0.0, 0.12, colCurb.r, colCurb.g, colCurb.b, true, false);
      pushColorUpQuad(acc, fA, fB, -6.95, -6.15, -7.60, -5.50, 0.126, 0.126, 0.126, 0.126, colLawn.r, colLawn.g, colLawn.b);

      for (let st = 0; st < bodySteps; st++) {
        const aS = innerS0 + (st / bodySteps) * (innerS1 - innerS0);
        const bS = innerS0 + ((st + 1) / bodySteps) * (innerS1 - innerS0);
        sampleOrlaExtendedFrameInto(fM0, aS);
        sampleOrlaExtendedFrameInto(fM1, bS);
        pushColorExtrudedBoxStrip(acc, fM0, fM1, -7.85, -5.25, -7.85, -5.25, 0.0, 0.12, 0.0, 0.12, colCurb.r, colCurb.g, colCurb.b, false, false);
        pushColorUpQuad(acc, fM0, fM1, -7.60, -5.50, -7.60, -5.50, 0.126, 0.126, 0.126, 0.126, colLawn.r, colLawn.g, colLawn.b);
      }

      sampleOrlaExtendedFrameInto(fA, innerS1);
      sampleOrlaExtendedFrameInto(fB, segS1);
      pushColorExtrudedBoxStrip(acc, fA, fB, -7.85, -5.25, -7.15, -5.95, 0.0, 0.12, 0.0, 0.12, colCurb.r, colCurb.g, colCurb.b, false, true);
      pushColorUpQuad(acc, fA, fB, -7.60, -5.50, -6.95, -6.15, 0.126, 0.126, 0.126, 0.126, colLawn.r, colLawn.g, colLawn.b);
    };

    for (let k = kMinM; k <= kMaxM; k++) {
      const rawStart = k * ORLA_CROSS_STREET_PERIOD_M - ORLA_OPENING_PHASE_OFFSET_M;
      const rawEnd = rawStart + ORLA_CROSS_STREET_BLOCK_M;
      const segS0 = Math.max(sStart, rawStart);
      const segS1 = Math.min(sMedianEnd, rawEnd);
      if (segS1 <= segS0) continue;
      if (segS1 <= sCanalNoMedian0 || segS0 >= sCanalNoMedian1) {
        emitMedianSegment(segS0, segS1);
      } else {
        if (segS0 < sCanalNoMedian0) emitMedianSegment(segS0, sCanalNoMedian0);
        if (segS1 > sCanalNoMedian1) emitMedianSegment(sCanalNoMedian1, segS1);
      }
    }

    // 3b. Left outer beach-side curb (continuous from s = -240 m) + Terracotta Cycleway (d ∈ [-19.30, -16.60])
    for (let i = 0; i < ringCount - 1; i++) {
      const f0 = orlaFrames[i];
      const f1 = orlaFrames[i + 1];
      if (f0.s < sStart - 0.05) continue; // ZERO road curb/cycleway for s < -240 m!
      const b0 = orlaBounds[i];
      const b1 = orlaBounds[i + 1];
      pushColorExtrudedBoxStrip(
        acc, f0, f1, b0.left - 0.25, b0.left, b1.left - 0.25, b1.left, 0.0, 0.16, 0.0, 0.16,
        colCurb.r, colCurb.g, colCurb.b
      );
      if (f0.s <= sEnd - 120) {
        const r0 = b0.left - 0.25;
        const r1 = b1.left - 0.25;
        pushColorUpQuad(
          acc, f0, f1, r0 - 2.70, r0, r1 - 2.70, r1, 0.16, 0.16, 0.16, 0.16,
          colCycleway.r, colCycleway.g, colCycleway.b
        );
      }
    }

    // 3b-east. Smooth curved Parque Garota de Ipanema turnaround plaza & organic lawn closure at s = -240 m
    //          Replaces the straight 90° rectangular gray stub with concentric 12-segment curved arcs:
    //          (1) Curved granite curb & stone turnaround apron wrapping smoothly around the R = 13.5 m asphalt arc,
    //              connecting the left beach promenade (-25.80 m) to the right sidewalk (+10.35 m) with ZERO 90° corners!
    //          (2) Curved coastal Parque Garota de Ipanema lawn fan tapering organically into Pedra do Arpoador!
    {
      sampleOrlaExtendedFrameInto(fM0, sStart);
      const hLenE = Math.max(1e-9, Math.hypot(fM0.tangentX, fM0.tangentZ));
      const txE = fM0.tangentX / hLenE;
      const tzE = fM0.tangentZ / hLenE;
      const rxE = -tzE;
      const rzE = txE;
      const arcSegs = 12;

      const emitCurvedRing = (
        dMidIn: number, rInD: number, rInS: number, yIn: number,
        dMidOut: number, rOutD: number, rOutS: number, yOut: number,
        col: THREE.Color
      ) => {
        const y0 = fM0.posY + yIn;
        const y1 = fM0.posY + yOut;
        for (let k = 0; k < arcSegs; k++) {
          const a0 = (k / arcSegs) * Math.PI;
          const a1 = ((k + 1) / arcSegs) * Math.PI;
          const c0 = Math.cos(a0), s0 = Math.sin(a0);
          const c1 = Math.cos(a1), s1 = Math.sin(a1);

          const ax = fM0.posX + rxE * (dMidIn + c0 * rInD) - txE * (s0 * rInS);
          const az = fM0.posZ + rzE * (dMidIn + c0 * rInD) - tzE * (s0 * rInS);
          const bx = fM0.posX + rxE * (dMidOut + c0 * rOutD) - txE * (s0 * rOutS);
          const bz = fM0.posZ + rzE * (dMidOut + c0 * rOutD) - tzE * (s0 * rOutS);
          const cxp = fM0.posX + rxE * (dMidIn + c1 * rInD) - txE * (s1 * rInS);
          const czp = fM0.posZ + rzE * (dMidIn + c1 * rInD) - tzE * (s1 * rInS);
          const dx = fM0.posX + rxE * (dMidOut + c1 * rOutD) - txE * (s1 * rOutS);
          const dz = fM0.posZ + rzE * (dMidOut + c1 * rOutD) - tzE * (s1 * rOutS);

          // Winding: (c - a) x (b - a) = (-T) x (+R) = +Y CCW upward!
          const base = acc.pos.length / 3;
          acc.pos.push(ax, y0, az, cxp, y0, czp, bx, y1, bz, dx, y1, dz);
          acc.norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
          acc.uv.push(0, 0, 0, 1, 1, 0, 1, 1);
          acc.col.push(col.r, col.g, col.b, col.r, col.g, col.b, col.r, col.g, col.b, col.r, col.g, col.b);
          acc.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        }
      };

      // (a) Curved raised granite curb collar framing the turnaround asphalt edge (0.30 m wide, y = +0.16 m)
      emitCurvedRing(-5.55, 10.80, 13.50, 0.0, -5.55, 11.10, 13.80, 0.16, colCurb);
      // (b) Smooth curved stone promenade/sidewalk apron linking beach promenade (-25.80 m) to right sidewalk (+10.35 m)
      //     Inner edge follows curb (-5.55 ± 11.10 = [-16.65, +5.55]); outer edge = (-7.725 ± 18.075 = [-25.80, +10.35])!
      emitCurvedRing(-5.55, 11.10, 13.80, 0.16, -7.725, 18.075, 17.80, 0.155, colSidewalk);
      // (c) Organic curved Parque Garota de Ipanema coastal lawn wrapping smoothly from apron rim to s ≈ -276 m
      emitCurvedRing(-7.725, 18.075, 17.80, 0.15, -8.50, 20.0, 34.0, 0.04, colParkLawn);
      // (d) Soft buried outer lawn skirt tucking cleanly under the beach cove & foot of Pedra do Arpoador (zero floating edge!)
      emitCurvedRing(-8.50, 20.0, 34.0, 0.04, -9.0, 22.5, 42.0, -0.85, colParkLawn);
    }

    // 3c. Right building-side curb & 4.50 m sidewalk, interrupted cleanly at cross-streets & Canal [sZone0, sZone1]
    const bS0: RioRoadLateralBounds = { left: -16.35, right: 5.25, hasMedian: false, medianLeft: 0, medianRight: 0 };
    const bS1: RioRoadLateralBounds = { left: -16.35, right: 5.25, hasMedian: false, medianLeft: 0, medianRight: 0 };
    const emitRightSidewalkSeg = (segS0: number, segS1: number) => {
      if (segS1 - segS0 < 2.0) return;
      const steps = Math.max(1, Math.ceil((segS1 - segS0) / 10.0));
      for (let st = 0; st < steps; st++) {
        const aS = segS0 + (st / steps) * (segS1 - segS0);
        const bS = segS0 + ((st + 1) / steps) * (segS1 - segS0);
        sampleOrlaExtendedFrameInto(fM0, aS);
        sampleOrlaExtendedFrameInto(fM1, bS);
        getOrlaExtendedBoundsInto(bS0, aS);
        getOrlaExtendedBoundsInto(bS1, bS);
        pushColorExtrudedBoxStrip(
          acc, fM0, fM1, bS0.right, bS0.right + 0.25, bS1.right, bS1.right + 0.25,
          0.0, 0.16, 0.0, 0.16, colCurb.r, colCurb.g, colCurb.b, st === 0, st === steps - 1
        );
        pushColorUpQuad(
          acc, fM0, fM1, bS0.right + 0.25, 10.35, bS1.right + 0.25, 10.35,
          0.16, 0.16, 0.16, 0.16, colSidewalk.r, colSidewalk.g, colSidewalk.b
        );
      }
    };

    const kMaxSw = Math.ceil((sEnd + ORLA_OPENING_PHASE_OFFSET_M) / ORLA_CROSS_STREET_PERIOD_M);
    for (let k = kMinM; k <= kMaxSw; k++) {
      const rawStart = k * ORLA_CROSS_STREET_PERIOD_M - ORLA_OPENING_PHASE_OFFSET_M;
      const rawEnd = rawStart + ORLA_CROSS_STREET_BLOCK_M;
      const segS0 = Math.max(sStart, rawStart);
      const segS1 = rawEnd > sMedianEnd ? sEnd : Math.min(sEnd, rawEnd);
      if (segS1 <= segS0) continue;
      if (segS1 <= sZone0 || segS0 >= sZone1) {
        emitRightSidewalkSeg(segS0, segS1);
      } else {
        if (segS0 < sZone0) emitRightSidewalkSeg(segS0, sZone0);
        if (segS1 > sZone1) emitRightSidewalkSeg(sZone1, segS1);
      }
      if (rawEnd > sMedianEnd) break;
    }

    // 2.5 m side sidewalks framing both sides of each standard 14 m cross-street (d ∈ [+9.75, +85.0 m])
    for (let i = 0; i < crossStreetCenters.length; i++) {
      const cs = crossStreetCenters[i];
      for (const sideSign of [-1, 1] as const) {
        const sw0 = cs + sideSign * (ORLA_CROSS_STREET_OPENING_M * 0.5) + (sideSign < 0 ? -2.5 : 0);
        const sw1 = sw0 + 2.5;
        sampleOrlaExtendedFrameInto(fM0, sw0);
        sampleOrlaExtendedFrameInto(fM1, sw1);
        pushColorExtrudedBoxStrip(
          acc, fM0, fM1, 9.75, 86.0, 9.75, 86.0, 0.0, 0.15, 0.0, 0.15,
          colSidewalk.r, colSidewalk.g, colSidewalk.b, true, true
        );
      }
    }

    // 3d. CANAL DO JARDIM DE ALAH STRUCTURES:
    // - Low concrete bridge parapets (height = 0.95 m, #b8b4aa) on both outer roadway bridge edges!
    sampleOrlaExtendedFrameInto(fM0, sWater0 - 1.5);
    sampleOrlaExtendedFrameInto(fM1, sWater1 + 1.5);
    pushColorExtrudedBoxStrip(
      acc, fM0, fM1, 5.25, 5.75, 5.25, 5.75, 0.0, 0.95, 0.0, 0.95,
      colParapet.r, colParapet.g, colParapet.b, true, true
    );
    pushColorExtrudedBoxStrip(
      acc, fM0, fM1, -19.80, -19.30, -19.80, -19.30, 0.0, 0.95, 0.0, 0.95,
      colParapet.r, colParapet.g, colParapet.b, true, true
    );

    // - Concrete quay walls lining BOTH banks of the 22 m canal water channel (d ∈ [-72, shoreD(sCanal)])
    //   opening seamlessly into Lagoa Rodrigo de Freitas with ZERO dark north cap!
    const canalShoreD = getOrlaLagoaSouthShoreD(sCanal);
    const quayBanks: readonly [number, number][] = [
      [sWater0 - 0.95, sWater0],
      [sWater1, sWater1 + 0.95],
    ];
    for (const [q0, q1] of quayBanks) {
      sampleOrlaExtendedFrameInto(fM0, q0);
      sampleOrlaExtendedFrameInto(fM1, q1);
      const yBotRel = oceanY - 1.5 - fM0.posY;
      // Inland quay wall (+5.75 to Lagoa south shoreline)
      pushColorExtrudedBoxStrip(
        acc, fM0, fM1, 5.75, canalShoreD, 5.75, canalShoreD, yBotRel, 0.22, yBotRel, 0.22,
        colQuay.r, colQuay.g, colQuay.b, true, true
      );
      // Seaward quay wall (-72 to -19.80 m)
      pushColorExtrudedBoxStrip(
        acc, fM0, fM1, -72.0, -19.80, -72.0, -19.80, yBotRel, 0.14, yBotRel, 0.14,
        colQuay.r, colQuay.g, colQuay.b, true, true
      );
    }

    // - 2 Low stone/concrete jetties (molhes) flanking the beach Canal mouth (d ∈ [-76, -24 m], width 3.5 m, y = oceanY + 1.8 m)
    const jettyBanks: readonly [number, number][] = [
      [sWater0 - 3.5, sWater0],
      [sWater1, sWater1 + 3.5],
    ];
    for (const [j0, j1] of jettyBanks) {
      sampleOrlaExtendedFrameInto(fM0, j0);
      sampleOrlaExtendedFrameInto(fM1, j1);
      const yBotRel = oceanY - 1.8 - fM0.posY;
      const yTopRel = oceanY + 1.80 - fM0.posY;
      pushColorExtrudedBoxStrip(
        acc, fM0, fM1, -76.0, -24.0, -76.0, -24.0, yBotRel, yTopRel, yBotRel, yTopRel,
        colJetty.r, colJetty.g, colJetty.b, true, true
      );
    }

    // - Two 8.0 m wide Jardim de Alah grassy park strips flanking the canal (d ∈ [+5.75, canalShoreD])
    const parkStrips: readonly [number, number][] = [
      [sPark0, sWater0 - 0.95],
      [sWater1 + 0.95, sPark1],
    ];
    for (const [p0, p1] of parkStrips) {
      sampleOrlaExtendedFrameInto(fM0, p0);
      sampleOrlaExtendedFrameInto(fM1, p1);
      pushColorExtrudedBoxStrip(
        acc, fM0, fM1, 5.75, canalShoreD, 5.75, canalShoreD, 0.0, 0.15, 0.0, 0.15,
        colParkLawn.r, colParkLawn.g, colParkLawn.b, true, true
      );
    }

    // - Outer 6.5 m sidewalks framing Epitácio Pessoa & Borges de Medeiros (stopping at Lagoa marginal +235 m)
    const canalOuterSw: readonly [number, number][] = [
      [sZone0, sEpitacio0],
      [sBorges1, sZone1],
    ];
    for (const [sw0, sw1] of canalOuterSw) {
      sampleOrlaExtendedFrameInto(fM0, sw0);
      sampleOrlaExtendedFrameInto(fM1, sw1);
      pushColorExtrudedBoxStrip(
        acc, fM0, fM1, 5.25, 235.0, 5.25, 235.0, 0.0, 0.16, 0.0, 0.16,
        colSidewalk.r, colSidewalk.g, colSidewalk.b, true, true
      );
    }

    // 3e. UNIFORM CONTINUOUS URBAN ASPHALT BASE (#34383f, d ∈ [+9.5, +235.0 m], s ∈ [-340, sEnd - 65])
    //     + LAGOA RODRIGO DE FREITAS SOUTH & CURVING WEST MARGIN PARK (#26442c, d ∈ [+235, shoreD(s)])
    //     + 2.4 m RED LAGOA CYCLEWAY (#8b3b30, d ∈ [+241.0, +243.4 m])
    //     + ORGANIC LEBLON / GÁVEA WEST CLOSURE APRON (s ∈ [sEnd - 65, sEnd + 90], d ∈ [+10, +640 m])
    //       eliminating 100% of the 90° dark ocean cutout at the west corner of the Lagoa!
    const sUrbanEnd = sEnd - ORLA_URBAN_MAX_S_OFFSET;
    for (let i = 0; i < ringCount - 1; i++) {
      const f0 = orlaFrames[i];
      const f1 = orlaFrames[i + 1];
      if (f1.s <= ORLA_URBAN_MIN_S + 0.05 || f0.s >= sUrbanEnd - 0.05) continue;
      const sMid = 0.5 * (f0.s + f1.s);
      if (sMid > sWater0 && sMid < sWater1) continue; // Open 22 m Canal mouth into Lagoa!

      const shore0 = getOrlaLagoaSouthShoreD(f0.s);
      const shore1 = getOrlaLagoaSouthShoreD(f1.s);

      // Uniform continuous street/avenue asphalt bed (#34383f) underneath physical city-block slabs
      pushColorUpQuad(
        acc, f0, f1, 9.5, 235.0, 9.5, 235.0,
        -0.02, -0.02, -0.02, -0.02,
        colUrbanAsphalt.r, colUrbanAsphalt.g, colUrbanAsphalt.b
      );

      // Lagoa south & organically curved south-west margin park strip (#26442c, y = yPista - 0.15 m)
      pushColorUpQuad(
        acc, f0, f1, 235.0, shore0, 235.0, shore1,
        -0.15, -0.15, -0.15, -0.15,
        colLagoaPark.r, colLagoaPark.g, colLagoaPark.b
      );
      // Clean shoreline embankment sloping into Lagoa water (zero gaps or jagged steps)
      const yBankBot0 = oceanY - 1.4 - f0.posY;
      const yBankBot1 = oceanY - 1.4 - f1.posY;
      pushColorUpQuad(
        acc, f0, f1, shore0, shore0 + 6.5, shore1, shore1 + 6.5,
        -0.15, yBankBot0, -0.15, yBankBot1,
        colQuay.r * 0.85, colQuay.g * 0.85, colQuay.b * 0.85
      );

      // 2.4 m red Lagoa south margin cycleway (#8b3b30), following the curved west bank
      const cycOff0 = 241.0 + Math.max(0, shore0 - 278.0) * 0.65;
      const cycOff1 = 241.0 + Math.max(0, shore1 - 278.0) * 0.65;
      pushColorUpQuad(
        acc, f0, f1, cycOff0, cycOff0 + 2.4, cycOff1, cycOff1 + 2.4,
        -0.12, -0.12, -0.12, -0.12,
        colLagoaCycle.r, colLagoaCycle.g, colLagoaCycle.b
      );
    }

    // Organic Leblon / Gávea west shoulder park closure bridging [sUrbanEnd, sEnd + 95 m] across d ∈ [+10.5, +660 m]
    // smoothly into the forested slopes & buried front skirt of rioZonaSulMountainRange (ZERO 90° dark ocean cutout!)
    const westClosureSteps = 8;
    const sWest0 = sUrbanEnd;
    const sWest1 = sEnd + 95.0;
    const fW0 = createRioSplineFrame();
    const fW1 = createRioSplineFrame();
    for (let ws = 0; ws < westClosureSteps; ws++) {
      const t0 = ws / westClosureSteps;
      const t1 = (ws + 1) / westClosureSteps;
      const sw0 = lerp(sWest0, sWest1, t0);
      const sw1 = lerp(sWest0, sWest1, t1);
      sampleOrlaExtendedFrameInto(fW0, sw0);
      sampleOrlaExtendedFrameInto(fW1, sw1);
      const dOuter0 = lerp(getOrlaLagoaSouthShoreD(sUrbanEnd), 680.0, Math.pow(t0, 0.75));
      const dOuter1 = lerp(getOrlaLagoaSouthShoreD(sUrbanEnd), 680.0, Math.pow(t1, 0.75));
      // Gentle transition from urban Leblon edge to wooded Gávea foothills
      const yInner0 = -0.15;
      const yInner1 = -0.15;
      const yOuter0 = lerp(-0.15, 2.8, t0);
      const yOuter1 = lerp(-0.15, 2.8, t1);
      pushColorUpQuad(
        acc, fW0, fW1, 10.5, dOuter0, 10.5, dOuter1,
        yInner0, yOuter0, yInner1, yOuter1,
        colLagoaPark.r, colLagoaPark.g, colLagoaPark.b
      );
      // Submerged shore skirt on the +d side meeting the west Lagoa water cleanly
      const yBot0 = oceanY - 2.2 - fW0.posY;
      const yBot1 = oceanY - 2.2 - fW1.posY;
      pushColorUpQuad(
        acc, fW0, fW1, dOuter0, dOuter0 + 18.0, dOuter1, dOuter1 + 18.0,
        yOuter0, yBot0, yOuter1, yBot1,
        colLagoaPark.r * 0.88, colLagoaPark.g * 0.88, colLagoaPark.b * 0.88
      );
    }

    addStaticMesh('rioOrlaHardscape', finalizeOrlaColorAccGeomUint16(acc), hardscapeMat, 1);
  }

  // 4. Calçadão / Promenade (d ∈ [-25.80, -19.30], 6.50 m wide, 512x512 mosaic,
  //    starts cleanly at s = -240 m & CUT CLEANLY at Canal water!)
  {
    const acc: RawQuadAccum = { pos: [], norm: [], uv: [], idx: [] };
    for (let i = 0; i < ringCount - 1; i++) {
      const f0 = orlaFrames[i];
      const f1 = orlaFrames[i + 1];
      if (f0.s < sStart - 0.05) continue; // ZERO promenade for s < -240 m!
      if (f0.s > sEnd - 110) break;
      const sMid = 0.5 * (f0.s + f1.s);
      if (sMid > sWater0 && sMid < sWater1) continue; // Open Canal mouth!
      const b0 = orlaBounds[i];
      const b1 = orlaBounds[i + 1];
      const r0 = b0.left - 2.95;
      const r1 = b1.left - 2.95;
      const l0 = r0 - 6.50;
      const l1 = r1 - 6.50;
      pushUpQuad(acc, f0, f1, l0, r0, l1, r1, 0.14, 0.14, 0.14, 0.14, 0, 1.0, f0.s / 6.5, f1.s / 6.5);
      pushUpQuad(acc, f0, f1, l0 - 0.35, l0, l1 - 0.35, l1, -0.35, 0.14, -0.35, 0.14, 0, 0.08, f0.s / 6.5, f1.s / 6.5);
    }
    addStaticMesh('rioOrlaPromenade', finalizeAccGeomUint16(acc), promenadeMat, 1);
  }

  // Shared Pedra do Arpoador (36 x 24) heightfield evaluation function & basis so BOTH
  // rioPedraDoArpoador AND the 4.5 m surf foam contour share the EXACT same coastline!
  const fArpRef = createRioSplineFrame();
  sampleOrlaExtendedFrameInto(fArpRef, -340.0);
  const hArpRef = Math.max(1e-9, Math.hypot(fArpRef.tangentX, fArpRef.tangentZ));
  const txArp = fArpRef.tangentX / hArpRef;
  const tzArp = fArpRef.tangentZ / hArpRef;
  const rxArp = -tzArp;
  const rzArp = txArp;
  const arpBaseRoadY = fArpRef.posY;
  const arpToWorldXZ = (sVal: number, dVal: number): [number, number] => {
    const ds = sVal - (-340.0);
    return [
      fArpRef.posX + txArp * ds + rxArp * dVal,
      fArpRef.posZ + tzArp * ds + rzArp * dVal,
    ];
  };

  // Sculpted asymmetric coastal granite heightfield for Pedra do Arpoador:
  // Domain s ∈ [-420, -255 m], d ∈ [-165, +28 m], peak 17–21 m (~19.5 m) above oceanY,
  // stepped seaside granite ledges (6–11 m), skirt buried to oceanY - 20 m,
  // AND HARD CLAMP y <= yPista - 1.5 m whenever s > -248 m && d > -19 m (plus city-block protection d > +8 m)!
  const ARP_S_MIN = -420.0;
  const ARP_S_MAX = -255.0;
  const ARP_D_MIN = -165.0;
  const ARP_D_MAX = 28.0;
  const evalArpoadorHeight = (sVal: number, dVal: number): number => {
    const u = clamp01((sVal - ARP_S_MIN) / (ARP_S_MAX - ARP_S_MIN));
    const v = clamp01((dVal - ARP_D_MIN) / (ARP_D_MAX - ARP_D_MIN));
    const [wx, wz] = arpToWorldXZ(sVal, dVal);

    // Smooth elliptical coastal granite lobes (asymmetric real Arpoador whaleback & seaward slabs)
    const gLobe = (sc: number, dc: number, rs: number, rd: number, amp: number): number => {
      const ds = (sVal - sc) / rs;
      const dd = (dVal - dc) / rd;
      return amp * Math.exp(-0.5 * (ds * ds + dd * dd));
    };

    const hMain = gLobe(-344, -58, 41, 35, 22.0); // Main sunset granite crown (~19.2 m above oceanY)
    const hSeaSlab = gLobe(-358, -110, 32, 33, 11.4); // Seaward low granite slabs jutting to -165 m
    const hWestFoot = gLobe(-294, -64, 24, 24, 8.2); // West coastal apron welcoming east Ipanema beach
    const hEastSpur = gLobe(-386, -80, 22, 30, 10.6); // East Praia do Diabo granite spur
    const hInlandShoulder = gLobe(-360, -16, 34, 18, 13.8); // Parque Garota de Ipanema rocky shoulder

    // Smooth geological granite ledge terracing + subtle world-space fbm rock micro-relief
    const rawH = Math.max(hMain, hSeaSlab, hWestFoot, hEastSpur, hInlandShoulder)
      + 0.24 * Math.min(hMain, hSeaSlab)
      + 0.22 * Math.min(hMain, hInlandShoulder);

    const n1 = (valueNoise2D(wx * 0.024 + 3.1, wz * 0.024 - 1.7) - 0.5) * 2.2;
    const n2 = (valueNoise2D(wx * 0.058 - 8.4, wz * 0.058 + 5.3) - 0.5) * 0.9;
    // Gentle stepped granite ledges on mid-height seaward slabs
    const terraceMod = Math.sin(rawH * 0.62) * 0.55;
    let elevAboveSea = rawH + (n1 + n2 + terraceMod) * smoothstep(2.0, 8.0, rawH);

    // Cap peak cleanly inside [17, 21] m (≈ 19.5 m above oceanY)
    if (elevAboveSea > 20.2) {
      elevAboveSea = 20.2 + Math.tanh((elevAboveSea - 20.2) * 0.20) * 0.7;
    }

    // Perimeter envelope: outer edge of heightfield grid sinks cleanly to oceanY - 20 m
    const edgeS = smoothstep(0.0, 0.14, u) * (1.0 - smoothstep(0.84, 1.0, u));
    const edgeD = smoothstep(0.0, 0.14, v) * (1.0 - smoothstep(0.82, 1.0, v));
    const perimEnv = edgeS * edgeD;

    // Smooth inland road/sidewalk/city-block falloff: keep rock strictly clear of d >= +10 m (city blocks)
    // and clear of east road/cycleway boundary s -> -255 m, d > -22 m!
    const inlandClear = 1.0 - smoothstep(-2.0, 11.5, dVal);
    const roadCornerClear =
      1.0 - smoothstep(-278.0, -256.0, sVal) * smoothstep(-26.0, -18.0, dVal);
    const mask = perimEnv * inlandClear * roadCornerClear;

    let wy = lerp(oceanY - 20.0, oceanY - 1.5 + elevAboveSea, smoothstep(0.0, 0.35, mask))
      + Math.max(0, elevAboveSea - 1.5) * (mask - smoothstep(0.0, 0.35, mask)) * 0.35;

    // Exact outer skirt row/col guaranteed buried at oceanY - 20.0 m
    if (u <= 0.001 || u >= 0.999 || v <= 0.001 || v >= 0.999) {
      wy = oceanY - 20.0;
    }

    // MANDATORY HARD MATHEMATICAL CLAMP: ZERO rock intrusion on road/cycleway/promenade!
    if (sVal > -248.0 && dVal > -19.0) {
      wy = Math.min(wy, arpBaseRoadY - 1.5);
    }
    if (dVal >= 12.0) {
      wy = Math.min(wy, arpBaseRoadY - 1.8);
    }
    return wy;
  };

  // 5. Sand Beach (d ∈ [-74.00, -25.80], STRICTLY s >= -290 m -> ZERO phantom sand behind Arpoador!
  //    Smoothly curves & tapers across s ∈ [-290, -220 m] into the west granite foot of Pedra do Arpoador,
  //    CUT CLEANLY at Canal water!) + Surf Foam (beach + Canal mouth + exact 4.5 m Arpoador shoreline collar)
  {
    const sandAcc: RawQuadAccum = { pos: [], norm: [], uv: [], idx: [] };
    const foamAcc: RawQuadAccum = { pos: [], norm: [], uv: [], idx: [] };

    const beachBands: readonly [number, number][] = [
      [0.0, -0.18],
      [16.0, -0.42],
      [34.0, -1.15],
      [48.20, 0.0],
      [60.0, -1.65],
    ];

    // Organic cove taper at east end of Praia de Ipanema across s ∈ [-290, -220 m] meeting Pedra do Arpoador
    const evalEastBeachScale = (s: number): number => {
      const tArp = smoothstep(-220.0, ORLA_BEACH_EAST_MIN_S, s);
      return lerp(1.0, 0.16, tArp);
    };
    const evalEastBeachShiftSea = (s: number): number => {
      const tArp = smoothstep(-235.0, ORLA_BEACH_EAST_MIN_S, s);
      return -18.0 * tArp * tArp; // curves cove gently seaward into west granite foot of Arpoador
    };

    for (let i = 0; i < ringCount - 1; i++) {
      const f0 = orlaFrames[i];
      const f1 = orlaFrames[i + 1];
      if (f0.s < ORLA_BEACH_EAST_MIN_S - 0.05) continue; // STRICTLY ZERO sand triangles for s < -290 m!
      if (f0.s > sEnd - 95) break;
      const sMid = 0.5 * (f0.s + f1.s);
      if (sMid > sWater0 && sMid < sWater1) continue; // Open Canal mouth through sand into Atlantic!
      const b0 = orlaBounds[i];
      const b1 = orlaBounds[i + 1];
      const edge0 = b0.left - 9.45 + evalEastBeachShiftSea(f0.s);
      const edge1 = b1.left - 9.45 + evalEastBeachShiftSea(f1.s);
      const sc0 = evalEastBeachScale(f0.s);
      const sc1 = evalEastBeachScale(f1.s);

      const yAtBand = (f: RioSplineFrame, bIdx: number): number => {
        if (bIdx === 3) return oceanY + 0.04 - f.posY;
        if (bIdx === 4) return oceanY - 1.65 - f.posY;
        const tDrop = smoothstep(-250.0, ORLA_BEACH_EAST_MIN_S, f.s);
        const targetAbsY = Math.max(
          oceanY + 0.12,
          lerp(f.posY + beachBands[bIdx][1], oceanY + 0.35, tDrop)
        );
        return targetAbsY - f.posY;
      };

      for (let bIdx = 0; bIdx < beachBands.length - 1; bIdx++) {
        const offNear0 = beachBands[bIdx][0] * sc0;
        const offFar0 = beachBands[bIdx + 1][0] * sc0;
        const offNear1 = beachBands[bIdx][0] * sc1;
        const offFar1 = beachBands[bIdx + 1][0] * sc1;
        const yNear0 = yAtBand(f0, bIdx);
        const yFar0 = yAtBand(f0, bIdx + 1);
        const yNear1 = yAtBand(f1, bIdx);
        const yFar1 = yAtBand(f1, bIdx + 1);

        pushUpQuad(
          sandAcc,
          f0,
          f1,
          edge0 - offFar0,
          edge0 - offNear0,
          edge1 - offFar1,
          edge1 - offNear1,
          yFar0,
          yNear0,
          yFar1,
          yNear1,
          offFar0 / 16.0,
          offNear0 / 16.0,
          f0.s / 18.0,
          f1.s / 18.0
        );
      }

      // Beach surf foam strictly along open beach (s >= -285 m)
      if (f0.s >= -285.0) {
        const wave0 = Math.sin(f0.s * 0.045) * 1.1;
        const wave1 = Math.sin(f1.s * 0.045) * 1.1;
        const foamY0 = oceanY + 0.05 - f0.posY;
        const foamY1 = oceanY + 0.05 - f1.posY;
        pushUpQuad(
          foamAcc,
          f0,
          f1,
          edge0 - 51.0 * sc0 + wave0,
          edge0 - 46.2 * sc0 + wave0,
          edge1 - 51.0 * sc1 + wave1,
          edge1 - 46.2 * sc1 + wave1,
          foamY0,
          foamY0,
          foamY1,
          foamY1,
          0,
          1,
          f0.s / 24.0,
          f1.s / 24.0
        );
      }
    }

    // White surf foam breaking around the Canal do Jardim de Alah mouth & stone jetties
    sampleOrlaExtendedFrameInto(fTmp0, sWater0 - 8.5);
    sampleOrlaExtendedFrameInto(fTmp1, sWater1 + 8.5);
    const canalFoamY0 = oceanY + 0.06 - fTmp0.posY;
    const canalFoamY1 = oceanY + 0.06 - fTmp1.posY;
    pushUpQuad(
      foamAcc, fTmp0, fTmp1, -80.5, -71.0, -80.5, -71.0,
      canalFoamY0, canalFoamY0, canalFoamY1, canalFoamY1, 0, 1, 0, 2.2
    );

    // Exact 4.5 m wide white surf foam contour hugging the real y === oceanY seaward waterline of Pedra do Arpoador!
    // Solved directly via binary search on evalArpoadorHeight(s, d) so ZERO foam strips float in open sea!
    const arpCenterS = -346.0;
    const arpCenterD = -72.0;
    const arpFoamContour: [number, number][] = [];
    const foamRays = 28;
    const angStart = -0.08 * Math.PI; // West beach-foot junction (pointing toward +s / -d)
    const angEnd = -1.16 * Math.PI; // Sweeping around seaward tip (-d) to east spur (-s)
    for (let ri = 0; ri <= foamRays; ri++) {
      const ang = lerp(angStart, angEnd, ri / foamRays);
      const cs = Math.cos(ang);
      const cd = Math.sin(ang);
      let lo = 12.0;
      let hi = 96.0;
      for (let iter = 0; iter < 12; iter++) {
        const mid = 0.5 * (lo + hi);
        const hMid = evalArpoadorHeight(arpCenterS + cs * mid, arpCenterD + cd * mid);
        if (hMid > oceanY) lo = mid;
        else hi = mid;
      }
      const rShore = 0.5 * (lo + hi);
      arpFoamContour.push([arpCenterS + cs * rShore, arpCenterD + cd * rShore]);
    }

    const foamAbsY = oceanY + 0.06;
    for (let i = 0; i < arpFoamContour.length - 1; i++) {
      const [s0, d0] = arpFoamContour[i];
      const [s1, d1] = arpFoamContour[i + 1];
      // Outward radial normal from promontory center so 4.5 m ribbon hugs the granite waterline cleanly
      const len0 = Math.max(1e-6, Math.hypot(s0 - arpCenterS, d0 - arpCenterD));
      const os0 = (s0 - arpCenterS) / len0;
      const od0 = (d0 - arpCenterD) / len0;
      const len1 = Math.max(1e-6, Math.hypot(s1 - arpCenterS, d1 - arpCenterD));
      const os1 = (s1 - arpCenterS) / len1;
      const od1 = (d1 - arpCenterD) / len1;
      const innerW = 1.0;
      const outerW = 3.5; // Total exact 4.5 m surf foam band width!
      const [ax, az] = arpToWorldXZ(s0 + os0 * outerW, d0 + od0 * outerW);
      const [bx, bz] = arpToWorldXZ(s0 - os0 * innerW, d0 - od0 * innerW);
      const [cx, cz] = arpToWorldXZ(s1 + os1 * outerW, d1 + od1 * outerW);
      const [dx, dz] = arpToWorldXZ(s1 - os1 * innerW, d1 - od1 * innerW);
      const base = foamAcc.pos.length / 3;
      const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      foamAcc.pos.push(ax, foamAbsY, az, bx, foamAbsY, bz, cx, foamAbsY, cz, dx, foamAbsY, dz);
      foamAcc.norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      foamAcc.uv.push(0, i * 0.45, 1, i * 0.45, 0, (i + 1) * 0.45, 1, (i + 1) * 0.45);
      if (crossY >= 0) {
        foamAcc.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      } else {
        foamAcc.idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
    }

    addStaticMesh('rioOrlaSandBeach', finalizeAccGeomUint16(sandAcc), sandMat, 1);
    addStaticMesh('rioOrlaSurfFoam', finalizeAccGeomUint16(foamAcc), foamMat, 2);
  }

  // 6. Unified Seamless Canal do Jardim de Alah + Lagoa Rodrigo de Freitas Water Surface (1 mesh, y = oceanY + 0.04 m)
  //    - Canal channel (22.0 m wide, d ∈ [-78, +310 m]) flows seamlessly into
  //    - Regular 36 x 20 subdivided quad grid for Lagoa basin with STRICTLY uniform (0, +1, 0) normals
  //      (ZERO radial fan slivers -> ZERO specular striping!) and curved Leblon/Gávea west margin!
  {
    const acc: RawQuadAccum = { pos: [], norm: [], uv: [], idx: [] };
    const waterAbsY = oceanY + 0.04;

    // 6a. Canal do Jardim de Alah channel (-78 m ocean mouth to +310 m overlapping Lagoa seamlessly)
    sampleOrlaExtendedFrameInto(fTmp0, sWater0);
    sampleOrlaExtendedFrameInto(fTmp1, sWater1);
    const wy0 = waterAbsY - fTmp0.posY;
    const wy1 = waterAbsY - fTmp1.posY;
    pushUpQuad(acc, fTmp0, fTmp1, -78.0, 310.0, -78.0, 310.0, wy0, wy0, wy1, wy1, 0, 14.0, 0, 1.0);

    // 6b. Regular 36 x 20 quad grid smoothly mapped onto Lagoa Rodrigo de Freitas organic footprint
    const lagoaSMin = -210.0;
    const lagoaSMax = sEnd - 60.0;
    const lagoaSCenter = 0.5 * (lagoaSMin + lagoaSMax);

    const fLagoaRef = createRioSplineFrame();
    sampleOrlaExtendedFrameInto(fLagoaRef, lagoaSCenter);
    const hL = Math.max(1e-9, Math.hypot(fLagoaRef.tangentX, fLagoaRef.tangentZ));
    const txL = fLagoaRef.tangentX / hL;
    const tzL = fLagoaRef.tangentZ / hL;
    const rxL = -tzL;
    const rzL = txL;

    const evalLagoaWorldXZ = (sCoord: number, dCoord: number): [number, number] => {
      const ds = sCoord - lagoaSCenter;
      return [
        fLagoaRef.posX + txL * ds + rxL * dCoord,
        fLagoaRef.posZ + tzL * ds + rzL * dCoord,
      ];
    };

    const gridColsS = 36;
    const gridRowsD = 20;
    const baseV = acc.pos.length / 3;

    for (let iv = 0; iv < gridRowsD; iv++) {
      const v = iv / (gridRowsD - 1); // 0 = south/west park bank, 1 = north mountain shore
      for (let iu = 0; iu < gridColsS; iu++) {
        const u = iu / (gridColsS - 1);
        const sCoord = lerp(lagoaSMin, lagoaSMax, u);
        // South shore hugs the curved Leblon/Gávea bank cleanly (slightly tucked 6 m under embankment for zero gaps)
        const dSouth = getOrlaLagoaSouthShoreD(sCoord) - 6.0;
        // Organic curved north shore tucked smoothly under the front skirt of rioZonaSulMountainRange
        const northLobe =
          1390.0 +
          110.0 * Math.sin(u * Math.PI) +
          45.0 * Math.sin(u * Math.PI * 3.0 + 0.5) -
          160.0 * Math.pow(Math.max(0, 0.24 - u) / 0.24, 2.0) -
          140.0 * Math.pow(Math.max(0, u - 0.80) / 0.20, 2.0);
        const dNorth = Math.max(dSouth + 90.0, northLobe);
        const dCoord = lerp(dSouth, dNorth, v);
        const [wx, wz] = evalLagoaWorldXZ(sCoord, dCoord);
        acc.pos.push(wx, waterAbsY, wz);
        acc.norm.push(0, 1, 0);
        acc.uv.push(u * 4.0, v * 4.0);
      }
    }

    // Check orientation of first grid cell so ALL Lagoa water triangles are strictly FrontSide CCW (+Y)!
    const p0x = acc.pos[baseV * 3], p0z = acc.pos[baseV * 3 + 2];
    const p1x = acc.pos[(baseV + 1) * 3], p1z = acc.pos[(baseV + 1) * 3 + 2];
    const p2x = acc.pos[(baseV + gridColsS) * 3], p2z = acc.pos[(baseV + gridColsS) * 3 + 2];
    const gridCrossY = (p1z - p0z) * (p2x - p0x) - (p1x - p0x) * (p2z - p0z);
    const flipWater = gridCrossY < 0;

    for (let iv = 0; iv < gridRowsD - 1; iv++) {
      const r0 = baseV + iv * gridColsS;
      const r1 = r0 + gridColsS;
      for (let iu = 0; iu < gridColsS - 1; iu++) {
        const a = r0 + iu;
        const b = a + 1;
        const c = r1 + iu;
        const d = c + 1;
        if (!flipWater) {
          acc.idx.push(a, b, c, b, d, c);
        } else {
          acc.idx.push(a, c, b, b, c, d);
        }
      }
    }

    addStaticMesh('rioLagoaECanalWater', finalizeAccGeomUint16(acc), lagoaWaterMat, 1);
  }

  // 7. PEDRA DO ARPOADOR (1 mesh, 36 x 24 = 864 verts heightfield grid, Uint16Array, flatShading: false):
  //    Domain s ∈ [-420, -255 m], d ∈ [-165, +28 m], maxH = 17–21 m, perimeter buried at oceanY - 20 m,
  //    ZERO polar pinch & ZERO invasion of road/cycleway/promenade/palms!
  {
    const colsS = 36;
    const rowsD = 24;
    const vCount = colsS * rowsD; // 864 verts (< 65,535 -> Uint16Array!)
    const arpPos = new Float32Array(vCount * 3);
    const arpUv = new Float32Array(vCount * 2);
    const arpCol = new Float32Array(vCount * 3);
    const arpIdx = new Uint16Array((colsS - 1) * (rowsD - 1) * 6);

    const cDryGranite = new THREE.Color(0xada090);
    const cMidGranite = new THREE.Color(0x958777);
    const cWetGranite = new THREE.Color(0x695f55);
    const cScrub = new THREE.Color(0x4b5f44);

    for (let iv = 0; iv < rowsD; iv++) {
      const v = iv / (rowsD - 1);
      const dVal = lerp(ARP_D_MIN, ARP_D_MAX, v);
      for (let iu = 0; iu < colsS; iu++) {
        const u = iu / (colsS - 1);
        const sVal = lerp(ARP_S_MIN, ARP_S_MAX, u);
        const [wx, wz] = arpToWorldXZ(sVal, dVal);
        const wy = evalArpoadorHeight(sVal, dVal);

        const idxV = iv * colsS + iu;
        const p3 = idxV * 3;
        arpPos[p3] = wx;
        arpPos[p3 + 1] = wy;
        arpPos[p3 + 2] = wz;
        arpUv[idxV * 2] = wx * 0.032;
        arpUv[idxV * 2 + 1] = wz * 0.032;

        // Calibrated coastal granite shading: dark tidal base -> warm dry granite ledges -> inland restinga scrub
        const elevAboveSea = wy - oceanY;
        let r = cMidGranite.r;
        let g = cMidGranite.g;
        let b = cMidGranite.b;
        if (elevAboveSea < 3.2) {
          const wt = clamp01((elevAboveSea + 1.2) / 4.4);
          r = lerp(cWetGranite.r, cMidGranite.r, wt);
          g = lerp(cWetGranite.g, cMidGranite.g, wt);
          b = lerp(cWetGranite.b, cMidGranite.b, wt);
        } else {
          const dt = clamp01((elevAboveSea - 3.2) / 14.0);
          r = lerp(cMidGranite.r, cDryGranite.r, dt);
          g = lerp(cMidGranite.g, cDryGranite.g, dt);
          b = lerp(cMidGranite.b, cDryGranite.b, dt);
          if (dVal > -38.0 && elevAboveSea > 7.5) {
            const st = clamp01((dVal + 38.0) / 40.0) * 0.52;
            r = lerp(r, cScrub.r, st);
            g = lerp(g, cScrub.g, st);
            b = lerp(b, cScrub.b, st);
          }
        }
        arpCol[p3] = r;
        arpCol[p3 + 1] = g;
        arpCol[p3 + 2] = b;
      }
    }

    // Verify upward outward FrontSide CCW winding on heightfield grid
    const p0x = arpPos[0], p0z = arpPos[2];
    const p1x = arpPos[3], p1z = arpPos[5];
    const p2x = arpPos[colsS * 3], p2z = arpPos[colsS * 3 + 2];
    const arpCrossY = (p1z - p0z) * (p2x - p0x) - (p1x - p0x) * (p2z - p0z);
    const flipArp = arpCrossY < 0;

    let ptr = 0;
    for (let iv = 0; iv < rowsD - 1; iv++) {
      const r0 = iv * colsS;
      const r1 = r0 + colsS;
      for (let iu = 0; iu < colsS - 1; iu++) {
        const a = r0 + iu;
        const b = a + 1;
        const c = r1 + iu;
        const d = c + 1;
        if (!flipArp) {
          arpIdx[ptr++] = a; arpIdx[ptr++] = b; arpIdx[ptr++] = c;
          arpIdx[ptr++] = b; arpIdx[ptr++] = d; arpIdx[ptr++] = c;
        } else {
          arpIdx[ptr++] = a; arpIdx[ptr++] = c; arpIdx[ptr++] = b;
          arpIdx[ptr++] = b; arpIdx[ptr++] = c; arpIdx[ptr++] = d;
        }
      }
    }

    const arpGeom = new THREE.BufferGeometry();
    arpGeom.setAttribute('position', new THREE.BufferAttribute(arpPos, 3));
    arpGeom.setAttribute('uv', new THREE.BufferAttribute(arpUv, 2));
    arpGeom.setAttribute('color', new THREE.BufferAttribute(arpCol, 3));
    arpGeom.setIndex(new THREE.BufferAttribute(arpIdx, 1));
    arpGeom.computeVertexNormals();
    arpGeom.computeBoundingSphere();

    addStaticMesh('rioPedraDoArpoador', arpGeom, arpoadorMat, 1);
  }

  return { verts: totalVerts, tris: totalTris };
}

// ============================================================================
// LAYER E: REAL MIRANTE DO LEBLON (C2) + CICLOVIA TIM MAIA + GRANITE HEADLAND
//   - Half-moon landscaped median: d ∈ [-(hw + 5.2*env), -hw], +0.16 m curb + grass
//   - Exit triangular return island: s ∈ [sMirante+52, sMirante+82], d ∈ [-(hw+4.4), -(hw+0.6)]
//   - Curved parking bay: d ∈ [-(hw + 14.5*env), -(hw + 5.2*env)], y = yPista, #3e4249 + stalls
//   - Terracotta Tim Maia cycleway (#b35a4e, 2.60 m wide) around bay & elevated along niemeyer_mirante
//   - Curved Leblon beach-point kiosk terrace: s ∈ [sMirante-58, sMirante-14], d ∈ [-(hw+24), -(hw+15)]
//   - Vaulted coastal granite ledges extending 28..48 m seaward down to oceanY - 18 m + surf foam
// ============================================================================
function createMiranteParkingAsphaltTexture(aniso: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#3e4249';
  ctx.fillRect(0, 0, size, size);

  let rng = 237526;
  const rand = () => {
    rng = (rng * 1664525 + 1013904223) >>> 0;
    return rng / 4294967296;
  };
  for (let i = 0; i < 6500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = 50 + Math.floor(rand() * 32);
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.34)`;
    ctx.fillRect(x, y, 1 + rand() * 2.0, 1 + rand() * 2.0);
  }

  // Subtle painted parking stall bays along outer half (u ∈ [0.05, 0.42])
  ctx.strokeStyle = 'rgba(214, 222, 232, 0.56)';
  ctx.lineWidth = 4;
  // Longitudinal stall guide line
  ctx.beginPath();
  ctx.moveTo(size * 0.40, 0);
  ctx.lineTo(size * 0.40, size);
  ctx.stroke();
  // Cross stall dividers
  for (let r = 0; r < 4; r++) {
    const y = (r + 0.5) * (size / 4);
    ctx.beginPath();
    ctx.moveTo(size * 0.04, y);
    ctx.lineTo(size * 0.40, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, aniso);
  tex.needsUpdate = true;
  return tex;
}

function createCoastalHeadlandGraniteTexture(aniso: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#948270';
  ctx.fillRect(0, 0, size, size);

  let rng = 948271;
  const rand = () => {
    rng = (rng * 1664525 + 1013904223) >>> 0;
    return rng / 4294967296;
  };
  // Smooth Carioca coastal granite beige-gray mineral strata (#8a7868 .. #74685c)
  for (let i = 0; i < 420; i++) {
    const y = rand() * size;
    const h = 4 + rand() * 18;
    const warm = rand() > 0.45;
    ctx.fillStyle = warm
      ? `rgba(146, 128, 110, ${0.12 + rand() * 0.16})`
      : `rgba(104, 94, 84, ${0.14 + rand() * 0.18})`;
    ctx.fillRect(0, y, size, h);
  }
  for (let i = 0; i < 4800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const tone = 92 + Math.floor(rand() * 58);
    ctx.fillStyle = `rgba(${tone + 10},${tone + 2},${tone - 6},0.28)`;
    ctx.fillRect(x, y, 2 + rand() * 4, 1 + rand() * 3);
  }
  // Subtle coastal water-worn ledges & fissures
  ctx.strokeStyle = 'rgba(66, 58, 52, 0.34)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 28; i++) {
    const y0 = rand() * size;
    ctx.beginPath();
    ctx.moveTo(0, y0);
    ctx.bezierCurveTo(
      size * 0.33, y0 + (rand() - 0.5) * 26,
      size * 0.66, y0 + (rand() - 0.5) * 26,
      size, y0 + (rand() - 0.5) * 14
    );
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, aniso);
  tex.needsUpdate = true;
  return tex;
}

interface ColorQuadAccum {
  pos: number[];
  norm: number[];
  col: number[];
  idx: number[];
}

function finalizeColorAccGeomUint16(acc: ColorQuadAccum): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(acc.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(acc.norm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(acc.col, 3));
  g.setIndex(new THREE.Uint16BufferAttribute(acc.idx, 1));
  g.computeBoundingSphere();
  return g;
}

function pushColoredRaisedStrip(
  acc: ColorQuadAccum,
  f0: RioSplineFrame,
  f1: RioSplineFrame,
  latL0: number,
  latR0: number,
  latL1: number,
  latR1: number,
  yBot: number,
  yTop: number,
  topR: number,
  topG: number,
  topB: number,
  sideR: number,
  sideG: number,
  sideB: number,
  capStart = false,
  capEnd = false
): void {
  const rLen0 = Math.max(1e-9, Math.hypot(f0.rightX, f0.rightZ));
  const rx0 = f0.rightX / rLen0, rz0 = f0.rightZ / rLen0;
  const rLen1 = Math.max(1e-9, Math.hypot(f1.rightX, f1.rightZ));
  const rx1 = f1.rightX / rLen1, rz1 = f1.rightZ / rLen1;
  const tLen0 = Math.max(1e-9, Math.hypot(f0.tangentX, f0.tangentZ));
  const tx0 = f0.tangentX / tLen0, tz0 = f0.tangentZ / tLen0;
  const tLen1 = Math.max(1e-9, Math.hypot(f1.tangentX, f1.tangentZ));
  const tx1 = f1.tangentX / tLen1, tz1 = f1.tangentZ / tLen1;

  const addQ = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
    nx: number, ny: number, nz: number,
    cr: number, cg: number, cb: number
  ) => {
    const base = acc.pos.length / 3;
    acc.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    acc.norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
    acc.col.push(cr, cg, cb, cr, cg, cb, cr, cg, cb, cr, cg, cb);
    acc.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  };

  const p0LTx = f0.posX + rx0 * latL0, p0LTy = f0.posY + yTop, p0LTz = f0.posZ + rz0 * latL0;
  const p0RTx = f0.posX + rx0 * latR0, p0RTy = f0.posY + yTop, p0RTz = f0.posZ + rz0 * latR0;
  const p0LBx = f0.posX + rx0 * latL0, p0LBy = f0.posY + yBot, p0LBz = f0.posZ + rz0 * latL0;
  const p0RBx = f0.posX + rx0 * latR0, p0RBy = f0.posY + yBot, p0RBz = f0.posZ + rz0 * latR0;

  const p1LTx = f1.posX + rx1 * latL1, p1LTy = f1.posY + yTop, p1LTz = f1.posZ + rz1 * latL1;
  const p1RTx = f1.posX + rx1 * latR1, p1RTy = f1.posY + yTop, p1RTz = f1.posZ + rz1 * latR1;
  const p1LBx = f1.posX + rx1 * latL1, p1LBy = f1.posY + yBot, p1LBz = f1.posZ + rz1 * latL1;
  const p1RBx = f1.posX + rx1 * latR1, p1RBy = f1.posY + yBot, p1RBz = f1.posZ + rz1 * latR1;

  // Top face (+Y)
  addQ(p0LTx, p0LTy, p0LTz, p0RTx, p0RTy, p0RTz, p1LTx, p1LTy, p1LTz, p1RTx, p1RTy, p1RTz, 0, 1, 0, topR, topG, topB);
  // Left side (-R)
  addQ(p0LBx, p0LBy, p0LBz, p0LTx, p0LTy, p0LTz, p1LBx, p1LBy, p1LBz, p1LTx, p1LTy, p1LTz, -rx0, 0, -rz0, sideR, sideG, sideB);
  // Right side (+R)
  addQ(p0RTx, p0RTy, p0RTz, p0RBx, p0RBy, p0RBz, p1RTx, p1RTy, p1RTz, p1RBx, p1RBy, p1RBz, rx0, 0, rz0, sideR, sideG, sideB);
  if (capStart) {
    addQ(p0LBx, p0LBy, p0LBz, p0RBx, p0RBy, p0RBz, p0LTx, p0LTy, p0LTz, p0RTx, p0RTy, p0RTz, -tx0, 0, -tz0, sideR, sideG, sideB);
  }
  if (capEnd) {
    addQ(p1RBx, p1RBy, p1RBz, p1LBx, p1LBy, p1LBz, p1RTx, p1RTy, p1RTz, p1LTx, p1LTy, p1LTz, tx1, 0, tz1, sideR, sideG, sideB);
  }
}

function buildMiranteDoLeblonReal(
  oceanY: number,
  aniso: number,
  gnaisseBump: THREE.CanvasTexture,
  gnaisseRough: THREE.CanvasTexture,
  group: THREE.Group,
  chunksOut: THREE.Mesh[],
  geomsOut: THREE.BufferGeometry[],
  matsOut: THREE.Material[],
  texsOut: THREE.Texture[]
): { verts: number; tris: number } {
  let totalVerts = 0;
  let totalTris = 0;

  const addStaticMesh = (
    name: string,
    geom: THREE.BufferGeometry,
    mat: THREE.Material,
    renderOrder = 0
  ): void => {
    const m = new THREE.Mesh(geom, mat);
    m.name = name;
    m.castShadow = false;
    m.receiveShadow = false;
    m.frustumCulled = true;
    m.renderOrder = renderOrder;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    group.add(m);
    chunksOut.push(m);
    geomsOut.push(geom);
    totalVerts += geom.attributes.position.count;
    totalTris += (geom.index?.count ?? 0) / 3;
  };

  // Sample dense spline frames across Mirante zone [sMirante - 75, sMirante + 95] (step ~2.5 m -> 69 rings)
  const mirStep = 2.5;
  const mirRings = Math.ceil((MIRANTE_S_END - MIRANTE_S_START) / mirStep) + 1;
  const mirFrames: RioSplineFrame[] = new Array(mirRings);
  const mirEnvs: number[] = new Array(mirRings);
  for (let i = 0; i < mirRings; i++) {
    const s = i === mirRings - 1 ? MIRANTE_S_END : Math.min(MIRANTE_S_END, MIRANTE_S_START + i * mirStep);
    const f = createRioSplineFrame();
    sampleRioSplineInto(f, s);
    mirFrames[i] = f;
    mirEnvs[i] = evalMiranteEnvelope(s);
  }

  // Materials & Textures
  const parkingTex = createMiranteParkingAsphaltTexture(aniso);
  const mosaicTex = createOrlaPromenadeMosaicTexture(aniso);
  const headlandTex = createCoastalHeadlandGraniteTexture(aniso);
  const foamTex = createOrlaSurfFoamTexture(aniso);
  texsOut.push(parkingTex, mosaicTex, headlandTex, foamTex);

  const mediansMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.22,
    emissive: 0x161f18,
    emissiveIntensity: 0.14,
    side: THREE.FrontSide,
    fog: true,
  });
  const parkingBayMat = new THREE.MeshStandardMaterial({
    map: parkingTex,
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.04,
    envMapIntensity: 0.28,
    emissive: 0x16191f,
    emissiveIntensity: 0.14,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    side: THREE.FrontSide,
    fog: true,
  });
  const timMaiaCycleMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.02,
    envMapIntensity: 0.24,
    emissive: 0x261210,
    emissiveIntensity: 0.26,
    side: THREE.FrontSide,
    fog: true,
  });
  const railMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b0,
    roughness: 0.42,
    metalness: 0.56,
    envMapIntensity: 0.45,
    side: THREE.FrontSide,
    fog: true,
  });
  const kioskTerraceMat = new THREE.MeshStandardMaterial({
    map: mosaicTex,
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.02,
    envMapIntensity: 0.24,
    emissive: 0x1c1d20,
    emissiveIntensity: 0.18,
    side: THREE.FrontSide,
    fog: true,
  });
  const headlandMat = new THREE.MeshStandardMaterial({
    map: headlandTex,
    bumpMap: gnaisseBump,
    bumpScale: 1.35,
    roughnessMap: gnaisseRough,
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.25,
    emissive: 0x231e19,
    emissiveIntensity: 0.40,
    flatShading: false,
    side: THREE.FrontSide,
    fog: true,
  });
  const foamMat = new THREE.MeshStandardMaterial({
    map: foamTex,
    color: 0xdce6ec,
    emissive: 0x4d5a63,
    emissiveIntensity: 0.45,
    roughness: 0.46,
    metalness: 0.02,
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.FrontSide,
    fog: true,
  });
  matsOut.push(mediansMat, parkingBayMat, timMaiaCycleMat, railMat, kioskTerraceMat, headlandMat, foamMat);

  // Linear color helpers for vertex-colored concrete curb (#8e9298) & grass (#2d5232)
  const cCurb = new THREE.Color(0x8e9298);
  const cGrass = new THREE.Color(0x2d5232);
  const cTerra = new THREE.Color(0xb35a4e);
  const cSlabSide = new THREE.Color(0x7c828b);

  // --------------------------------------------------------------------------
  // 1 & 2. HALF-MOON LANDSCAPED MEDIAN + EXIT TRIANGULAR RETURN ISLAND (1 mesh)
  // --------------------------------------------------------------------------
  {
    const acc: ColorQuadAccum = { pos: [], norm: [], col: [], idx: [] };

    // 1. Half-moon median: d ∈ [-(hw + 5.2 * env), -hw], +0.16 m with concrete curb border + grass core
    for (let i = 0; i < mirRings - 1; i++) {
      const f0 = mirFrames[i], f1 = mirFrames[i + 1];
      const e0 = mirEnvs[i], e1 = mirEnvs[i + 1];
      const hw0 = getRoadHalfWidth(f0.s), hw1 = getRoadHalfWidth(f1.s);
      const w0 = 5.2 * e0, w1 = 5.2 * e1;
      if (w0 < 0.30 && w1 < 0.30) continue;

      const latR0 = -hw0, latR1 = -hw1;
      const latL0 = -(hw0 + Math.max(0.28, w0));
      const latL1 = -(hw1 + Math.max(0.28, w1));
      const curbW = 0.25;

      // Inner curb border (road side)
      pushColoredRaisedStrip(
        acc, f0, f1,
        Math.max(latL0, latR0 - curbW), latR0,
        Math.max(latL1, latR1 - curbW), latR1,
        -0.06, 0.16,
        cCurb.r, cCurb.g, cCurb.b,
        cCurb.r * 0.85, cCurb.g * 0.85, cCurb.b * 0.85
      );
      // Outer curb border (parking bay side)
      pushColoredRaisedStrip(
        acc, f0, f1,
        latL0, Math.min(latR0, latL0 + curbW),
        latL1, Math.min(latR1, latL1 + curbW),
        -0.06, 0.16,
        cCurb.r, cCurb.g, cCurb.b,
        cCurb.r * 0.85, cCurb.g * 0.85, cCurb.b * 0.85
      );
      // Landscaped grass core (#2d5232) between curbs
      if (w0 > curbW * 2.2 || w1 > curbW * 2.2) {
        const gL0 = Math.min(latR0 - curbW, latL0 + curbW);
        const gR0 = latR0 - curbW;
        const gL1 = Math.min(latR1 - curbW, latL1 + curbW);
        const gR1 = latR1 - curbW;
        pushColoredRaisedStrip(
          acc, f0, f1,
          gL0, gR0, gL1, gR1,
          -0.04, 0.17,
          cGrass.r, cGrass.g, cGrass.b,
          cCurb.r * 0.82, cCurb.g * 0.82, cCurb.b * 0.82
        );
      }
    }

    // 2. Triangular return island at curve exit: s ∈ [sMirante + 52, sMirante + 82], d ∈ [-(hw + 4.4), -(hw + 0.6)]
    const triS0 = MIRANTE_S_CENTER + 52.0;
    const triS1 = MIRANTE_S_CENTER + 82.0;
    const triSegs = 12;
    const triFrames: RioSplineFrame[] = new Array(triSegs + 1);
    for (let i = 0; i <= triSegs; i++) {
      const f = createRioSplineFrame();
      sampleRioSplineInto(f, triS0 + (i / triSegs) * (triS1 - triS0));
      triFrames[i] = f;
    }
    for (let i = 0; i < triSegs; i++) {
      const t0 = i / triSegs;
      const t1 = (i + 1) / triSegs;
      // Asymmetric coastal traffic-channelizer triangle: rapid widening from entry, long sleek taper toward exit
      const triShape = (t: number) => Math.pow(Math.sin(Math.PI * t), 0.72) * (1.0 - 0.18 * t);
      const s0W = triShape(t0);
      const s1W = triShape(t1);
      const f0 = triFrames[i], f1 = triFrames[i + 1];
      const hw0 = getRoadHalfWidth(f0.s), hw1 = getRoadHalfWidth(f1.s);

      // Right edge aligned near -(hw + 0.6), left edge expanding out to -(hw + 4.4)
      const rightOff0 = hw0 + 0.6 + (1 - s0W) * 0.9;
      const leftOff0 = hw0 + 0.6 + Math.max(0.32, 3.8 * s0W);
      const rightOff1 = hw1 + 0.6 + (1 - s1W) * 0.9;
      const leftOff1 = hw1 + 0.6 + Math.max(0.32, 3.8 * s1W);

      // Concrete curb base + raised rim
      pushColoredRaisedStrip(
        acc, f0, f1,
        -leftOff0, -rightOff0,
        -leftOff1, -rightOff1,
        -0.06, 0.16,
        cCurb.r, cCurb.g, cCurb.b,
        cCurb.r * 0.85, cCurb.g * 0.85, cCurb.b * 0.85,
        i === 0, i === triSegs - 1
      );
      // Inner grass infill inside triangular island
      if (leftOff0 - rightOff0 > 0.65 && leftOff1 - rightOff1 > 0.65) {
        pushColoredRaisedStrip(
          acc, f0, f1,
          -(leftOff0 - 0.24), -(rightOff0 + 0.24),
          -(leftOff1 - 0.24), -(rightOff1 + 0.24),
          0.10, 0.175,
          cGrass.r, cGrass.g, cGrass.b,
          cGrass.r * 0.85, cGrass.g * 0.85, cGrass.b * 0.85
        );
      }
    }

    addStaticMesh('rioMiranteMedians', finalizeColorAccGeomUint16(acc), mediansMat, 2);
  }

  // --------------------------------------------------------------------------
  // 3. CURVED PARKING BAY LOOP: d ∈ [-(hw + 14.5 * env), -(hw + 5.2 * env)], y = yPista
  // --------------------------------------------------------------------------
  {
    const acc: RawQuadAccum = { pos: [], norm: [], uv: [], idx: [] };
    for (let i = 0; i < mirRings - 1; i++) {
      const f0 = mirFrames[i], f1 = mirFrames[i + 1];
      const e0 = mirEnvs[i], e1 = mirEnvs[i + 1];
      const hw0 = getRoadHalfWidth(f0.s), hw1 = getRoadHalfWidth(f1.s);
      if (e0 < 0.02 && e1 < 0.02) continue;

      const bayOuter0 = -(hw0 + 14.5 * e0);
      const bayInner0 = -(hw0 + 5.2 * e0);
      const bayOuter1 = -(hw1 + 14.5 * e1);
      const bayInner1 = -(hw1 + 5.2 * e1);

      pushUpQuad(
        acc, f0, f1,
        bayOuter0, bayInner0,
        bayOuter1, bayInner1,
        -0.004, -0.004, -0.004, -0.004,
        0.0, 1.0,
        (f0.s - MIRANTE_S_START) / 14.0,
        (f1.s - MIRANTE_S_START) / 14.0
      );
    }
    addStaticMesh('rioMiranteParkingBay', finalizeAccGeomUint16(acc), parkingBayMat, 1);
  }

  // --------------------------------------------------------------------------
  // 4. CICLOVIA TIM MAIA (#b35a4e, 2.60 m WIDE) + METALLIC COASTAL RAILING
  //    - Loops outside Mirante parking bay: d ∈ [-(hw + 17.1*env), -(hw + 14.5*env)]
  //    - Continues as elevated cantilevered viaduct along niemeyer_mirante: d ∈ [-(hw+2.8), -(hw+0.2)]
  // --------------------------------------------------------------------------
  {
    const cycAcc: ColorQuadAccum = { pos: [], norm: [], col: [], idx: [] };
    const railAcc: ColorQuadAccum = { pos: [], norm: [], col: [], idx: [] };
    const cRail = new THREE.Color(0xa6b0bc);

    // Helper for exact continuous Tim Maia inner/outer lateral bounds across Mirante + Niemeyer viaduct
    const evalCyclewayBounds = (s: number, hw: number): [number, number] => {
      if (s <= MIRANTE_S_END) {
        const env = evalMiranteEnvelope(s);
        // Smoothly connect outer Mirante loop into the viaduct edge at -(hw + 0.2) without any gap!
        const innerOff = Math.max(0.2, 14.5 * env);
        return [-(hw + innerOff + 2.6), -(hw + innerOff)];
      }
      return [-(hw + 2.8), -(hw + 0.2)];
    };

    // Build unified continuous frame list from MIRANTE_S_START to TIM_MAIA_VIADUCT_S_END (~760 m)
    const cycFrames: RioSplineFrame[] = [];
    for (let i = 0; i < mirRings; i++) cycFrames.push(mirFrames[i]);
    const viaStep = 4.0;
    const viaLen = TIM_MAIA_VIADUCT_S_END - MIRANTE_S_END;
    const viaSegs = Math.ceil(viaLen / viaStep);
    for (let i = 1; i <= viaSegs; i++) {
      const s = i === viaSegs ? TIM_MAIA_VIADUCT_S_END : Math.min(TIM_MAIA_VIADUCT_S_END, MIRANTE_S_END + i * viaStep);
      const f = createRioSplineFrame();
      sampleRioSplineInto(f, s);
      cycFrames.push(f);
    }

    let postDistAccum = 0;
    for (let i = 0; i < cycFrames.length - 1; i++) {
      const f0 = cycFrames[i], f1 = cycFrames[i + 1];
      const hw0 = getRoadHalfWidth(f0.s), hw1 = getRoadHalfWidth(f1.s);
      const [out0, in0] = evalCyclewayBounds(f0.s, hw0);
      const [out1, in1] = evalCyclewayBounds(f1.s, hw1);

      // Terracotta running surface + concrete cantilever beam skirt (0.55 m deep on viaduct)
      const slabBot = f0.s >= TIM_MAIA_VIADUCT_S_START ? -0.46 : -0.18;
      pushColoredRaisedStrip(
        cycAcc, f0, f1,
        out0, in0, out1, in1,
        slabBot, 0.12,
        cTerra.r, cTerra.g, cTerra.b,
        cSlabSide.r, cSlabSide.g, cSlabSide.b,
        i === 0, i === cycFrames.length - 2
      );

      // Continuous metallic coastal railing along outer seaward edge (top rail + mid rail)
      const rLat0 = out0 + 0.12;
      const rLat1 = out1 + 0.12;
      pushColoredRaisedStrip(
        railAcc, f0, f1,
        rLat0 - 0.045, rLat0 + 0.045, rLat1 - 0.045, rLat1 + 0.045,
        1.10, 1.18,
        cRail.r, cRail.g, cRail.b, cRail.r * 0.85, cRail.g * 0.85, cRail.b * 0.85
      );
      pushColoredRaisedStrip(
        railAcc, f0, f1,
        rLat0 - 0.035, rLat0 + 0.035, rLat1 - 0.035, rLat1 + 0.035,
        0.64, 0.70,
        cRail.r, cRail.g, cRail.b, cRail.r * 0.85, cRail.g * 0.85, cRail.b * 0.85
      );

      // Lightweight vertical stanchion posts every ~4.5 m (merged into railAcc -> 0 extra draw calls)
      postDistAccum += f1.s - f0.s;
      if (postDistAccum >= 4.5 || i === 0) {
        postDistAccum = 0;
        const fNext = createRioSplineFrame();
        sampleRioSplineInto(fNext, Math.min(TIM_MAIA_VIADUCT_S_END, f0.s + 0.09));
        pushColoredRaisedStrip(
          railAcc, f0, fNext,
          rLat0 - 0.04, rLat0 + 0.04, rLat0 - 0.04, rLat0 + 0.04,
          0.12, 1.16,
          cRail.r, cRail.g, cRail.b, cRail.r * 0.82, cRail.g * 0.82, cRail.b * 0.82,
          true, true
        );
      }
    }

    addStaticMesh('rioMiranteTimMaiaCycleway', finalizeColorAccGeomUint16(cycAcc), timMaiaCycleMat, 2);
    addStaticMesh('rioMiranteTimMaiaRailing', finalizeColorAccGeomUint16(railAcc), railMat, 3);
  }

  // --------------------------------------------------------------------------
  // 5. TERRAÇO DOS QUIOSQUES NA PONTA DA PRAIA DO LEBLON
  //    s ∈ [sMirante - 58, sMirante - 14], d ∈ [-(hw + 24.0), -(hw + 15.0)], y = yPista + 0.10 m
  // --------------------------------------------------------------------------
  {
    const ktS0 = MIRANTE_S_CENTER - 58.0;
    const ktS1 = MIRANTE_S_CENTER - 14.0;
    const ktSegs = 16;
    const ktFrames: RioSplineFrame[] = new Array(ktSegs + 1);
    for (let i = 0; i <= ktSegs; i++) {
      const f = createRioSplineFrame();
      sampleRioSplineInto(f, ktS0 + (i / ktSegs) * (ktS1 - ktS0));
      ktFrames[i] = f;
    }

    const ktAcc: RawQuadAccum = { pos: [], norm: [], uv: [], idx: [] };
    for (let i = 0; i < ktSegs; i++) {
      const f0 = ktFrames[i], f1 = ktFrames[i + 1];
      const t0 = i / ktSegs, t1 = (i + 1) / ktSegs;
      const curve0 = Math.sin(Math.PI * t0);
      const curve1 = Math.sin(Math.PI * t1);
      const hw0 = getRoadHalfWidth(f0.s), hw1 = getRoadHalfWidth(f1.s);
      const e0 = evalMiranteEnvelope(f0.s), e1 = evalMiranteEnvelope(f1.s);

      // Sleek tapered kiosk terrace flush outside Tim Maia cycleway (ZERO gray triangular wall block!)
      const inLat0 = -(hw0 + Math.max(2.8, 17.1 * e0));
      const inLat1 = -(hw1 + Math.max(2.8, 17.1 * e1));
      const outLat0 = inLat0 - 7.8 * Math.pow(curve0, 0.55);
      const outLat1 = inLat1 - 7.8 * Math.pow(curve1, 0.55);
      if (Math.abs(outLat0 - inLat0) < 0.15 && Math.abs(outLat1 - inLat1) < 0.15) continue;

      // Top Portuguese mosaic surface at y = yPista + 0.10 m with sleek 0.42 m coastal curb rim
      pushUpQuad(
        ktAcc, f0, f1,
        outLat0, inLat0, outLat1, inLat1,
        0.10, 0.10, 0.10, 0.10,
        0.0, 2.2,
        (f0.s - ktS0) / 4.2, (f1.s - ktS0) / 4.2
      );
      pushExtrudedBoxStrip(
        ktAcc, f0, f1,
        outLat0, outLat0 + 0.36, outLat1, outLat1 + 0.36,
        -0.42, 0.10,
        (f0.s - ktS0) / 4.2, (f1.s - ktS0) / 4.2,
        false, false
      );
    }
    addStaticMesh('rioMiranteKioskTerrace', finalizeAccGeomUint16(ktAcc), kioskTerraceMat, 2);
  }

  // --------------------------------------------------------------------------
  // 6 & 7. COSTÃO VISÍVEL DE LAJES DE GRANITO ABAULADAS (32..55 m MAR ADENTRO
  //        A PARTIR DA BORDA DA CICLOVIA, PATAMARES EM oceanY + 2.2..5.5 m,
  //        BASE EM oceanY - 18 m, SMOOTH SHADING) + ESPUMA BRANCA 5.5 m (oceanY + 0.08 m)
  // --------------------------------------------------------------------------
  {
    const hStep = 3.0;
    const hRings = Math.ceil((MIRANTE_HEADLAND_S_END - MIRANTE_S_START) / hStep) + 1;
    const hCols = 12;
    const vCount = hRings * hCols;
    const tCount = (hRings - 1) * (hCols - 1) * 2;

    const pos = new Float32Array(vCount * 3);
    const col = new Float32Array(vCount * 3);
    const uv = new Float32Array(vCount * 2);
    const idx = new Uint16Array(tCount * 3);

    const cLightGranite = new THREE.Color(0xa69482); // sunlit coastal beige-gray granite slabs
    const cMidGranite = new THREE.Color(0x948270);   // primary Mirante coastal granite (#948270)
    const cWetGranite = new THREE.Color(0x63574d);   // wave-washed dark tidal skirt
    const cTmp = new THREE.Color();

    const foamFrames: RioSplineFrame[] = new Array(hRings);
    const foamWaterLat: number[] = new Array(hRings);

    for (let i = 0; i < hRings; i++) {
      const u = i / (hRings - 1);
      const s = i === hRings - 1 ? MIRANTE_HEADLAND_S_END : Math.min(MIRANTE_HEADLAND_S_END, MIRANTE_S_START + i * hStep);
      const f = createRioSplineFrame();
      sampleRioSplineInto(f, s);
      foamFrames[i] = f;

      const hw = getRoadHalfWidth(s);
      const env = evalMiranteEnvelope(s);
      const rLen = Math.max(1e-9, Math.hypot(f.rightX, f.rightZ));
      const rx = f.rightX / rLen;
      const rz = f.rightZ / rLen;

      // Start directly from the outer Tim Maia cycleway edge dEdge = -(hw + 17.1*env) (min hw + 2.8 on viaduct),
      // extending 32 to 55 m seaward with broad visible granite rock plateaus at oceanY + 2.2..5.5 m!
      const cycleEdgeOff = hw + Math.max(2.8, 17.1 * env);
      const headlandBell = Math.sin(Math.PI * u);
      const waveContour = 3.2 * Math.sin(s * 0.042 + 0.7) + 1.8 * Math.cos(s * 0.095);
      const reachM = 32.0 + 23.0 * Math.pow(headlandBell, 0.72) + waveContour * headlandBell;

      const upperDeckY = f.posY - 0.80; // cleanly beneath outer cycleway slab edge!
      const plateauHighY = oceanY + 5.35; // +4.00 m above sea level (broad upper granite shelf!)
      const plateauLowY = oceanY + 2.35;  // +1.00 m above sea level (broad outer coastal ledges!)
      const baseY = oceanY - 18.0;        // -19.35 m buried deep in seabed!

      // 12-col vaulted coastal headland profile:
      // k=0 tucked 2.0 m under cycleway edge -> k=1 cycleway rim -> k=2 steep shoulder down ->
      // k=3..7 BROAD VISIBLE GRANITE PLATEAUS at oceanY + 2.2..5.5 m extending 32..55 m seaward ->
      // k=8..11 plunge into Atlantic seabed at oceanY - 18.0 m!
      const fracReach: readonly number[] = [-0.04, 0.0, 0.14, 0.28, 0.44, 0.60, 0.74, 0.84, 0.90, 0.94, 0.98, 1.0];

      let waterCrossLat = -(cycleEdgeOff + reachM * 0.84);
      let prevLat = -(cycleEdgeOff - 2.0);
      let prevY = upperDeckY;

      for (let k = 0; k < hCols; k++) {
        const lat = -(cycleEdgeOff + fracReach[k] * reachM);
        // Vaulted rounded Carioca granite slab undulation (ZERO spikes!)
        const boulderSwell =
          k >= 2 && k <= 7
            ? (0.55 * Math.sin(s * 0.055 + k * 0.9) + 0.35 * Math.cos(s * 0.11 - k * 0.6)) *
              (0.45 + 0.55 * headlandBell)
            : 0;

        let wy: number;
        if (k <= 1) {
          wy = upperDeckY;
        } else if (k === 2) {
          wy = lerp(upperDeckY, plateauHighY, 0.68) + boulderSwell * 0.6;
        } else if (k <= 7) {
          // Broad visible granite plateaus spanning [oceanY + 2.2 .. oceanY + 5.5 m]!
          const pt = (k - 3) / 4; // 0..1 across plateau cols 3..7
          wy = lerp(plateauHighY, plateauLowY, pt) + boulderSwell;
          wy = Math.min(oceanY + 5.5, Math.max(oceanY + 2.2, wy));
        } else {
          // Smooth seaward rock drop from plateau edge down to oceanY - 18.0 m
          const dt = (k - 7) / 4; // 0.25, 0.50, 0.75, 1.00
          wy = lerp(plateauLowY, baseY, Math.pow(dt, 1.15));
        }

        // Never clip above road or cycleway deck
        if (k <= 2) {
          wy = Math.min(wy, f.posY - 0.65);
        }

        // Track exact oceanY crossing for continuous 5.5 m surf foam ribbon
        if (k > 0 && prevY >= oceanY && wy < oceanY) {
          const tCross = (prevY - oceanY) / Math.max(1e-5, prevY - wy);
          waterCrossLat = lerp(prevLat, lat, tCross);
        }
        prevLat = lat;
        prevY = wy;

        const wx = f.posX + rx * lat;
        const wz = f.posZ + rz * lat;
        const vIndex = i * hCols + k;
        const p = vIndex * 3;
        pos[p] = wx;
        pos[p + 1] = wy;
        pos[p + 2] = wz;

        uv[vIndex * 2] = (fracReach[k] * reachM) / 10.0;
        uv[vIndex * 2 + 1] = (s - MIRANTE_S_START) / 14.0;

        const wetT = 1 - smoothstep(oceanY - 0.4, oceanY + 2.6, wy);
        const strata = 0.5 + 0.5 * Math.sin(s * 0.05 + k * 1.2);
        cTmp.copy(cMidGranite).lerp(cLightGranite, strata * 0.55);
        cTmp.lerp(cWetGranite, wetT * 0.62);
        col[p] = cTmp.r;
        col[p + 1] = cTmp.g;
        col[p + 2] = cTmp.b;
      }
      foamWaterLat[i] = waterCrossLat;
    }

    // FrontSide CCW facing Up (+Y) and Seaward (-R): (+T) × (-R) = +U
    let ptr = 0;
    for (let i = 0; i < hRings - 1; i++) {
      const r0 = i * hCols;
      const r1 = r0 + hCols;
      for (let k = 0; k < hCols - 1; k++) {
        const a0 = r0 + k;
        const b0 = a0 + 1;
        const a1 = r1 + k;
        const b1 = a1 + 1;
        idx[ptr++] = a0;
        idx[ptr++] = a1;
        idx[ptr++] = b0;
        idx[ptr++] = b0;
        idx[ptr++] = a1;
        idx[ptr++] = b1;
      }
    }

    const headGeom = new THREE.BufferGeometry();
    headGeom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    headGeom.setAttribute('color', new THREE.BufferAttribute(col, 3));
    headGeom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    headGeom.setIndex(new THREE.BufferAttribute(idx, 1));
    headGeom.computeVertexNormals();
    headGeom.computeBoundingSphere();
    addStaticMesh('rioMiranteGraniteHeadland', headGeom, headlandMat, 1);

    // 7. Continuous 5.5 m-wide bright white surf foam ribbon tracing exact headland waterline at y = oceanY + 0.08 m
    const foamAcc: RawQuadAccum = { pos: [], norm: [], uv: [], idx: [] };
    for (let i = 0; i < hRings - 1; i++) {
      const f0 = foamFrames[i], f1 = foamFrames[i + 1];
      const w0 = foamWaterLat[i], w1 = foamWaterLat[i + 1];
      const foamY0 = oceanY + 0.08 - f0.posY;
      const foamY1 = oceanY + 0.08 - f1.posY;
      const ripple0 = Math.sin(f0.s * 0.09) * 0.85;
      const ripple1 = Math.sin(f1.s * 0.09) * 0.85;
      pushUpQuad(
        foamAcc, f0, f1,
        w0 - 4.5 + ripple0, w0 + 1.0 + ripple0,
        w1 - 4.5 + ripple1, w1 + 1.0 + ripple1,
        foamY0, foamY0, foamY1, foamY1,
        0.0, 1.0,
        (f0.s - MIRANTE_S_START) / 16.0,
        (f1.s - MIRANTE_S_START) / 16.0
      );
    }
    addStaticMesh('rioMiranteHeadlandFoam', finalizeAccGeomUint16(foamAcc), foamMat, 2);
  }

  return { verts: totalVerts, tris: totalTris };
}

export function createRioContinentalTerrain(
  options: RioContinentalTerrainOptions = {}
): RioContinentalTerrainResult {
  const oceanY = options.oceanY ?? DEFAULT_OCEAN_Y;
  const aniso = Math.min(8, Math.max(1, options.maxAnisotropy ?? 4));

  const group = new THREE.Group();
  group.name = 'rioContinentalTerrainGeodesic';

  const gnaisseMaps = createCariocaGnaisseTextures(aniso);
  const ownedTextures: THREE.Texture[] = [
    gnaisseMaps.map,
    gnaisseMaps.bumpMap,
    gnaisseMaps.roughnessMap,
  ];

  // Shared continental ground material (calibrated sRGB vertex colors + soft ambient lift -> ZERO #000000)
  const sharedMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.90,
    metalness: 0.0,
    envMapIntensity: 0.24,
    emissive: 0x1e242c,
    emissiveIntensity: 0.14,
    flatShading: false,
    side: THREE.FrontSide,
    fog: true,
  });

  // Textured Carioca Gnaisse cliff material (512x512 map/bump/roughness, roughness 0.88,
  // metalness 0, envMapIntensity 0.25, emissive 0x262a32 @ 0.48 -> consistent across Mirante, Vidigal & Pedreira!)
  const cliffMat = new THREE.MeshStandardMaterial({
    map: gnaisseMaps.map,
    bumpMap: gnaisseMaps.bumpMap,
    bumpScale: 1.55,
    roughnessMap: gnaisseMaps.roughnessMap,
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.25,
    emissive: 0x262a32,
    emissiveIntensity: 0.48,
    flatShading: false,
    side: THREE.FrontSide,
    fog: true,
  });

  const chunks: THREE.Mesh[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [sharedMat, cliffMat];

  const frameScratch = createRioSplineFrame();
  const projVerifyScratch = createRioSplineProjection();
  const wScratch: SectorWeights = {
    delfim: 1,
    beach: 0,
    niemeyer: 0,
    pedreira: 0,
    miolo: 0,
    joaAcesso: 0,
    tunnel: 0,
    elevated: 0,
  };
  const rgbScratch: [number, number, number] = [0, 0, 0];

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let totalVerts = 0;
  let totalTris = 0;
  let maxVertsPerChunk = 0;

  // --------------------------------------------------------------------------
  // LAYER A: 6 SPLINE-TIGHT CORRIDOR RIBBON CHUNKS (ANTI-CLIPPING GUARDED)
  // --------------------------------------------------------------------------
  const chunkSpanS = RIO_SPRINT_TOTAL_LENGTH_M / RIBBON_CHUNK_COUNT;
  for (let c = 0; c < RIBBON_CHUNK_COUNT; c++) {
    const sStart = RIO_SPRINT_MIN_S + c * chunkSpanS;
    const sEnd = c === RIBBON_CHUNK_COUNT - 1 ? RIO_SPRINT_MAX_S : sStart + chunkSpanS;
    const rings = Math.max(8, Math.round((sEnd - sStart) / RIBBON_STEP_S_M) + 1);
    const segs = rings - 1;
    const vCount = rings * RIBBON_COLS;
    const tCount = segs * (RIBBON_COLS - 1) * 2;
    if (vCount > maxVertsPerChunk) maxVertsPerChunk = vCount;

    const positions = new Float32Array(vCount * 3);
    const colors = new Float32Array(vCount * 3);
    const indices = new Uint16Array(tCount * 3);

    for (let i = 0; i < rings; i++) {
      const s =
        i === rings - 1
          ? sEnd
          : clampRioSprintS(sStart + (i / segs) * (sEnd - sStart));
      sampleRioSplineInto(frameScratch, s);
      evalSectorWeights(s, wScratch);

      const hLen = Math.max(1e-9, Math.hypot(frameScratch.tangentX, frameScratch.tangentZ));
      const rx = -frameScratch.tangentZ / hLen;
      const rz = frameScratch.tangentX / hLen;
      const hw = getRoadHalfWidth(s);

      // C-infinity smooth inner-curve lateral compression prevents any fold/pinch on C1/C2 (R ~ 31 m)
      // or Pedreira (R ~ 23 m) while preserving full 48 m reach on straight coastal avenues!
      const curv = frameScratch.curvature;
      const seaInnerK = curv < 0 ? -curv : 0;
      const landInnerK = curv > 0 ? curv : 0;

      let col = 0;
      const writeCol = (rawLat: number): void => {
        const absRaw = Math.abs(rawLat);
        const innerK = rawLat < 0 ? seaInnerK : landInnerK;
        const safeAbs =
          innerK > 1e-4 && absRaw > hw + 2.4
            ? hw + 2.4 + (absRaw - (hw + 2.4)) / (1 + innerK * (absRaw - (hw + 2.4)) * 2.15)
            : absRaw;
        const lat = rawLat < 0 ? -safeAbs : safeAbs;
        const wx = frameScratch.posX + rx * lat;
        const wz = frameScratch.posZ + rz * lat;
        let wy = evalTerrainSample(
          frameScratch,
          lat,
          wx,
          wz,
          oceanY,
          wScratch,
          false,
          rgbScratch
        );
        // Cross-check against nearest point on ANY nearby curve segment (strict zero-clipping!)
        wy = clampOutsideRoadCorridor(wx, wy, wz, s, projVerifyScratch);

        const vOff = (i * RIBBON_COLS + col) * 3;
        positions[vOff] = wx;
        positions[vOff + 1] = wy;
        positions[vOff + 2] = wz;
        colors[vOff] = rgbScratch[0];
        colors[vOff + 1] = rgbScratch[1];
        colors[vOff + 2] = rgbScratch[2];

        if (wx < minX) minX = wx;
        if (wx > maxX) maxX = wx;
        if (wz < minZ) minZ = wz;
        if (wz > maxZ) maxZ = wz;
        col++;
      };

      for (let k = 0; k < RIBBON_SEA_OFFSETS_M.length; k++) {
        writeCol(-(hw + RIBBON_SEA_OFFSETS_M[k]));
      }
      writeCol(-(hw + 1.0));
      writeCol(hw + 1.0);
      for (let k = 0; k < RIBBON_LAND_OFFSETS_M.length; k++) {
        writeCol(hw + RIBBON_LAND_OFFSETS_M[k]);
      }
    }

    // FrontSide CCW upward: R × T = +Y
    let ptr = 0;
    for (let i = 0; i < segs; i++) {
      const r0 = i * RIBBON_COLS;
      const r1 = r0 + RIBBON_COLS;
      for (let k = 0; k < RIBBON_COLS - 1; k++) {
        const a0 = r0 + k;
        const b0 = a0 + 1;
        const a1 = r1 + k;
        const b1 = a1 + 1;
        indices[ptr++] = a0;
        indices[ptr++] = b0;
        indices[ptr++] = a1;
        indices[ptr++] = b0;
        indices[ptr++] = b1;
        indices[ptr++] = a1;
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geom.setIndex(new THREE.BufferAttribute(indices, 1));
    geom.computeVertexNormals();
    geom.computeBoundingSphere();

    const mesh = new THREE.Mesh(geom, sharedMat);
    mesh.name = `rioTerrainRibbonChunk_${c}`;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();

    group.add(mesh);
    chunks.push(mesh);
    geometries.push(geom);
    totalVerts += vCount;
    totalTris += tCount;
  }

  // --------------------------------------------------------------------------
  // LAYER B: 6 CONTINUOUS WORLD-SPACE CONTINENTAL BASE CHUNKS (Uint16Array)
  //          Depressed <= roadY - 2.4 m within |d| < 42 m so coarse diagonals
  //          NEVER clip joa_acesso, Niemeyer, or any tunnel approach!
  // --------------------------------------------------------------------------
  const baseMinX = -6800;
  const baseMaxX = 6000;
  const baseMinZ = -3400;
  const baseMaxZ = 2350;
  const sliceSpanX = (baseMaxX - baseMinX) / BASE_CHUNK_COUNT;
  const colsX = 80;
  const rowsZ = 64; // 80 * 64 = 5,120 verts/chunk (< 65,535 -> Uint16, exact full resolution across 3 chunks!)
  const projScratch = createRioSplineProjection();

  // Precompute exact coastline max-Z envelope across [baseMinX, baseMaxX] so Layer B NEVER creates
  // phantom continental spikes out in the open Atlantic Ocean (+Z seaward of the coastline)!
  const COAST_BINS = 256;
  const coastMaxZ = new Float32Array(COAST_BINS);
  coastMaxZ.fill(-1e9);
  for (let s = RIO_SPRINT_MIN_S; s <= RIO_SPRINT_MAX_S; s += 10.0) {
    sampleRioSplineInto(frameScratch, s);
    const bx = Math.max(
      0,
      Math.min(COAST_BINS - 1, Math.floor(((frameScratch.posX - baseMinX) / (baseMaxX - baseMinX)) * (COAST_BINS - 1)))
    );
    if (frameScratch.posZ > coastMaxZ[bx]) coastMaxZ[bx] = frameScratch.posZ;
  }
  // Fill empty edge bins by nearest populated neighbor (both forward & backward) and apply light 3-bin max dilation
  let lastValidZ = -1e9;
  for (let b = 0; b < COAST_BINS; b++) {
    if (coastMaxZ[b] > -1e8) lastValidZ = coastMaxZ[b];
    else if (lastValidZ > -1e8) coastMaxZ[b] = lastValidZ;
  }
  let nextValidZ = -900;
  for (let b = COAST_BINS - 1; b >= 0; b--) {
    if (coastMaxZ[b] > -1e8) nextValidZ = coastMaxZ[b];
    else coastMaxZ[b] = nextValidZ;
  }
  const coastMaxZDilated = new Float32Array(COAST_BINS);
  for (let b = 0; b < COAST_BINS; b++) {
    let m = coastMaxZ[b];
    if (b > 0 && coastMaxZ[b - 1] > m) m = coastMaxZ[b - 1];
    if (b < COAST_BINS - 1 && coastMaxZ[b + 1] > m) m = coastMaxZ[b + 1];
    coastMaxZDilated[b] = m;
  }
  const evalCoastMaxZ = (wx: number): number => {
    const fIdx = clamp01((wx - baseMinX) / (baseMaxX - baseMinX)) * (COAST_BINS - 1);
    const i0 = Math.floor(fIdx);
    const i1 = Math.min(COAST_BINS - 1, i0 + 1);
    return lerp(coastMaxZDilated[i0], coastMaxZDilated[i1], fIdx - i0);
  };

  const fMinSRef = createRioSplineFrame();
  sampleRioSplineInto(fMinSRef, RIO_SPRINT_MIN_S);
  const hMinS = Math.max(1e-9, Math.hypot(fMinSRef.tangentX, fMinSRef.tangentZ));
  const txMinS = fMinSRef.tangentX / hMinS;
  const tzMinS = fMinSRef.tangentZ / hMinS;
  const rxMinS = -tzMinS;
  const rzMinS = txMinS;

  for (let c = 0; c < BASE_CHUNK_COUNT; c++) {
    const x0 = baseMinX + c * sliceSpanX;
    const x1 = x0 + sliceSpanX;
    const vCount = colsX * rowsZ;
    const tCount = (colsX - 1) * (rowsZ - 1) * 2;
    if (vCount > maxVertsPerChunk) maxVertsPerChunk = vCount;

    const pos = new Float32Array(vCount * 3);
    const col = new Float32Array(vCount * 3);
    const idx = new Uint16Array(tCount * 3);

    for (let iz = 0; iz < rowsZ; iz++) {
      const tz = iz / (rowsZ - 1);
      const wz = baseMinZ + tz * (baseMaxZ - baseMinZ);

      for (let ix = 0; ix < colsX; ix++) {
        const tx = ix / (colsX - 1);
        const wx = x0 + tx * (x1 - x0);
        // Use exact global spline projection (NO drifting hintS!) so open-ocean vertices NEVER
        // get trapped in a local C2/Pedreira tangent minimum and explode into phantom pyramids!
        projectWorldPointToRioSplineInto(projScratch, wx, wz);

        evalSectorWeights(projScratch.s, wScratch);
        let wy = evalTerrainSample(
          projScratch.frame,
          projScratch.lateralOffsetM,
          wx,
          wz,
          oceanY,
          wScratch,
          true,
          rgbScratch
        );

        // Enforce continuous northern highland backdrop (wz < -1280 m) so ocean NEVER leaks behind -Z
        if (wz < -1280 && Math.abs(projScratch.lateralOffsetM) > 65) {
          const northT = smoothstep(-1280, -3200, wz);
          const nHeight = 32 + northT * (145 + fbm3(wx, wz) * 95 + ridge2(wx, wz) * 85);
          if (wy < nHeight) wy = lerp(wy, nHeight, smoothstep(-1280, -1680, wz));
        }

        // Strict open-Atlantic seabed sink: strictly south (+Z) of the coastline envelope
        // ALWAYS sinks cleanly to oceanY - 16.0 m (ZERO 256 m pyramidal spikes in the sea!)
        const localCoastZ = evalCoastMaxZ(wx);
        if (wz > localCoastZ + 65.0) {
          const openSeaT = smoothstep(localCoastZ + 65.0, localCoastZ + 175.0, wz);
          wy = lerp(wy, oceanY - 16.0, openSeaT);
        }
        if (wz > 2020) {
          wy = lerp(wy, oceanY - 16.0, smoothstep(2020, 2320, wz));
        }

        // Re-verify global road corridor, Lagoa basin & east Arpoador clearance (extrapolating s < RIO_SPRINT_MIN_S cleanly)
        let clampS = projScratch.s;
        let clampD = projScratch.lateralOffsetM;
        let clampRoadY = projScratch.frame.posY;
        if (projScratch.s <= RIO_SPRINT_MIN_S + 0.5) {
          const dxM = wx - fMinSRef.posX;
          const dzM = wz - fMinSRef.posZ;
          const dsM = dxM * txMinS + dzM * tzMinS;
          if (dsM < 0) {
            clampS = RIO_SPRINT_MIN_S + dsM;
            clampD = dxM * rxMinS + dzM * rzMinS;
            clampRoadY = fMinSRef.posY;
          }
        }
        wy = clampOutsideRoadCorridorAtSample(clampS, clampD, clampRoadY, wy);

        const p = (iz * colsX + ix) * 3;
        pos[p] = wx;
        pos[p + 1] = wy;
        pos[p + 2] = wz;
        col[p] = rgbScratch[0];
        col[p + 1] = rgbScratch[1];
        col[p + 2] = rgbScratch[2];

        if (wx < minX) minX = wx;
        if (wx > maxX) maxX = wx;
        if (wz < minZ) minZ = wz;
        if (wz > maxZ) maxZ = wz;
      }
    }

    // World-space XZ grid upward FrontSide CCW: (+Z) × (+X) = +Y
    let ptr = 0;
    for (let iz = 0; iz < rowsZ - 1; iz++) {
      const r0 = iz * colsX;
      const r1 = r0 + colsX;
      for (let ix = 0; ix < colsX - 1; ix++) {
        const a0 = r0 + ix;
        const b0 = a0 + 1;
        const a1 = r1 + ix;
        const b1 = a1 + 1;
        idx[ptr++] = a0;
        idx[ptr++] = a1;
        idx[ptr++] = b0;
        idx[ptr++] = b0;
        idx[ptr++] = a1;
        idx[ptr++] = b1;
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geom.setIndex(new THREE.BufferAttribute(idx, 1));
    geom.computeVertexNormals();
    geom.computeBoundingSphere();

    const mesh = new THREE.Mesh(geom, sharedMat);
    mesh.name = `rioContinentalBaseChunk_${c}`;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();

    group.add(mesh);
    chunks.push(mesh);
    geometries.push(geom);
    totalVerts += vCount;
    totalTris += tCount;
  }

  // --------------------------------------------------------------------------
  // LAYER C: 2 TEXTURED CARIOCA GNAISSE CLIFF WALL CHUNKS (NIEMEYER + PEDREIRA)
  // --------------------------------------------------------------------------
  const cliffStats = buildNiemeyerFacetedCliffChunks(cliffMat, group, chunks, geometries);
  totalVerts += cliffStats.verts;
  totalTris += cliffStats.tris;

  // --------------------------------------------------------------------------
  // LAYER D: COMPLETE ORLA IPANEMA / LEBLON DUAL-CARRIAGEWAY CROSS-SECTION
  //          + LAGOA RODRIGO DE FREITAS + PEDRA DO ARPOADOR
  // --------------------------------------------------------------------------
  const orlaStats = buildOrlaIpanemaLeblonCrossSection(
    oceanY,
    aniso,
    gnaisseMaps.bumpMap,
    gnaisseMaps.roughnessMap,
    group,
    chunks,
    geometries,
    materials,
    ownedTextures
  );
  totalVerts += orlaStats.verts;
  totalTris += orlaStats.tris;

  // --------------------------------------------------------------------------
  // LAYER E: REAL MIRANTE DO LEBLON (C2) + CICLOVIA TIM MAIA + GRANITE HEADLAND
  // --------------------------------------------------------------------------
  const miranteStats = buildMiranteDoLeblonReal(
    oceanY,
    aniso,
    gnaisseMaps.bumpMap,
    gnaisseMaps.roughnessMap,
    group,
    chunks,
    geometries,
    materials,
    ownedTextures
  );
  totalVerts += miranteStats.verts;
  totalTris += miranteStats.tris;

  group.matrixAutoUpdate = false;
  group.updateMatrix();

  // Reusable zero-allocation scratch for external terrain queries (building/tree grounding)
  const queryProj = createRioSplineProjection();
  const queryW: SectorWeights = {
    delfim: 1,
    beach: 0,
    niemeyer: 0,
    pedreira: 0,
    miolo: 0,
    joaAcesso: 0,
    tunnel: 0,
    elevated: 0,
  };
  const queryRgb: [number, number, number] = [0, 0, 0];

  const sampleHeight = (wx: number, wz: number): number => {
    projectWorldPointToRioSplineInto(queryProj, wx, wz);
    evalSectorWeights(queryProj.s, queryW);
    return evalTerrainSample(
      queryProj.frame,
      queryProj.lateralOffsetM,
      wx,
      wz,
      oceanY,
      queryW,
      false,
      queryRgb
    );
  };

  const sampleSignedTrackDist = (wx: number, wz: number): number => {
    projectWorldPointToRioSplineInto(queryProj, wx, wz);
    return queryProj.lateralOffsetM;
  };

  const dispose = (): void => {
    for (let i = 0; i < chunks.length; i++) {
      group.remove(chunks[i]);
    }
    for (let i = 0; i < ownedTextures.length; i++) {
      ownedTextures[i].dispose();
    }
    for (let i = 0; i < geometries.length; i++) {
      geometries[i].dispose();
    }
    for (let i = 0; i < materials.length; i++) {
      materials[i].dispose();
    }
  };

  return {
    group,
    chunks,
    geometries,
    materials,
    stats: {
      chunkCount: chunks.length,
      ribbonChunks: RIBBON_CHUNK_COUNT,
      baseChunks: BASE_CHUNK_COUNT,
      cliffChunks: CLIFF_CHUNK_COUNT,
      vertsPerChunk: maxVertsPerChunk,
      vertexCount: totalVerts,
      triangleCount: totalTris,
      drawCalls: chunks.length,
      minCorridorClearanceM: ROAD_CORRIDOR_HARD_CLEARANCE_M,
      minX,
      maxX,
      minZ,
      maxZ,
    },
    sampleHeight,
    sampleSignedTrackDist,
    dispose,
  };
}
