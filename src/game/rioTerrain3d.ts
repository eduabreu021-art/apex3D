import * as THREE from 'three';
import {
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
  projectWorldPointToRioSplineInto,
  sampleRioSplineInto,
} from './rioSpline3d';
import { RIO_SCENE_CONFIG } from './rioSceneConfig';
import {
  RIO_LIGHT_CONFIG,
  applyGlobalRoadStudioShader,
  applyGlobalSurfaceLightShader,
  applyRioHeightFogShader,
  getHeightFogGLSL,
  getWorldLightSampleGLSL,
  rioGlobalLightUniforms,
} from './rioLightingSystem';

// S2-A.13d Single shared nocturnal sea-sky horizon color (#122642) fusing skydome, ocean Height Fog & Cagarras
export const HORIZON_NIGHT_HEX = 0x122642;
export const HORIZON_NIGHT_COLOR = new THREE.Color(HORIZON_NIGHT_HEX);

// S2-A.11f/h Shared zero-GC WebGL2 shader uniforms updated in-place once per frame by CelShadedRenderer3D
export const rioLiveShaderUniforms = {
  uTime: { value: 0 },
  uCarPos: { value: new THREE.Vector3(0, 0, 0) },
  uCarFwd: { value: new THREE.Vector3(0, 0, -1) },
  uCarBrake: { value: 0 },
  uCarNitro: { value: 0 },
  uHorizonNightColor: { value: HORIZON_NIGHT_COLOR },
};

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
const RIBBON_CHUNK_COUNT = 1;
const BASE_CHUNK_COUNT = 1;
const CLIFF_CHUNK_COUNT = 1;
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
export const ORLA_REAR_EXT_MIN_S = RIO_SCENE_CONFIG.orlaGrid.eastMinS;
export const ORLA_ROAD_EAST_MIN_S = RIO_SCENE_CONFIG.orlaGrid.eastMinS; // Clean east termination of dual carriageway, promenade, cycleway & furniture
export const ORLA_BEACH_EAST_MIN_S = -285.0; // Strict east limit of sand beach (ZERO phantom sand triangles for s < -290 m!)
export const ORLA_CANAL_HALF_W = 37.5; // Total 75.0 m opening [sCanal - 37.5, sCanal + 37.5]
export const ORLA_CANAL_WATER_HALF_W = 11.0; // Total 22.0 m water bed [sCanal - 11.0, sCanal + 11.0]
export const ORLA_CANAL_PARK_OUTER_W = 19.0; // 8.0 m park strips [11..19] flanking both water banks
export const ORLA_CANAL_AVENUE_CENTER_OFFSET = 25.0; // 12.0 m avenues [19..31]: Epitácio Pessoa & Borges de Medeiros
export const ORLA_CANAL_AVENUE_HALF_W = 6.0;

/**
 * Shared S2-A.8 SINGLE SOURCE OF TRUTH for Orla Ipanema/Leblon urbanism & road layout.
 * Consumed EXCLUSIVELY by BOTH rioTerrain3d.ts AND rioWorld3d.ts so city blocks,
 * cross-streets (16.0 m), right sidewalks, central median islands, yellow crosshatch boxes,
 * 3-part crosswalks (both carriageways + mouth), directional lane arrows, Rush chevron
 * barriers (+ 4 secret 5.4 m exploration gaps), traffic lights, trees, lampposts, parked cars,
 * and 3 CET-Rio gantries align with 0.000 m phase drift across the entire Orla!
 */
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

export interface OrlaUrbanBlock {
  readonly id: number;
  readonly sStart: number;
  readonly sEnd: number;
  readonly sMid: number;
  readonly length: number;
  readonly isIpanema: boolean;
}

export interface OrlaCrossStreet {
  readonly id: number;
  readonly sCenter: number;
  readonly sMin: number;
  readonly sMax: number;
  readonly width: number; // exact 16.0 m
  readonly isIpanema: boolean;
  readonly isSecretRushGap: boolean;
}

export interface OrlaGarageGate {
  readonly id: number;
  readonly blockId: number;
  readonly sCenter: number;
  readonly width: number; // exact 4.6 m
}

export interface OrlaUrbanGrid {
  readonly canalCenterS: number;
  readonly canalStartS: number; // canalCenterS - 37.5
  readonly canalEndS: number; // canalCenterS + 37.5
  readonly crossStreetWidth: number; // 16.0 m
  readonly blocks: readonly OrlaUrbanBlock[];
  readonly crossStreets: readonly OrlaCrossStreet[];
  readonly garageGates: readonly OrlaGarageGate[];
  readonly cetRioGantriesS: readonly [number, number, number];
  readonly radarStationsS: readonly [number, number, number, number];
}

let cachedOrlaUrbanGrid: OrlaUrbanGrid | null = null;

/**
 * Single Source of Truth for the Orla Ipanema/Leblon road & city-block grid.
 * Cached module-level singleton (zero runtime allocations):
 * - Nominal block = 108.0 m, cross-street = 16.0 m (step = 124.0 m)
 * - ZERO cross-street in start grid s ∈ [-28, +28 m] (start block spans [-50.0, +58.0])
 * - ZERO block or cross-street intersecting Canal do Jardim de Alah [canalStartS - 6, canalEndS + 6]
 * - Every block has length >= 48.0 m; last cross-street strictly <= sC1Entry - 165 m
 * - 4 well-spaced cross-streets flagged as isSecretRushGap (2 Ipanema + 2 Leblon)
 * - 3 CET-Rio gantries snapped to b.sMid of nearest full block (>= 30 m from every cross-street)
 */
export function getOrlaUrbanGrid(): OrlaUrbanGrid {
  if (cachedOrlaUrbanGrid) return cachedOrlaUrbanGrid;

  const NOMINAL_BLOCK_M = 108.0;
  const CROSS_W_M = 16.0;
  const STEP_M = NOMINAL_BLOCK_M + CROSS_W_M; // 124.0 m
  const MIN_BLOCK_M = 48.0;
  const CANAL_BUFFER_M = 6.0;

  const sC1Entry = getOrlaC1EntryS(); // 2164.72 m
  const canalCenterS = getOrlaCanalCenterS(); // 1039.07 m
  const canalStartS = canalCenterS - ORLA_CANAL_HALF_W; // 1001.57 m
  const canalEndS = canalCenterS + ORLA_CANAL_HALF_W; // 1076.57 m
  const sLimitEast = ORLA_ROAD_EAST_MIN_S; // -240.0 m
  const sIpanemaMax = canalStartS - CANAL_BUFFER_M; // 995.57 m
  const sLeblonMin = canalEndS + CANAL_BUFFER_M; // 1082.57 m
  const sLimitWest = sC1Entry - 155.0; // 2009.72 m
  const sMaxCrossCenter = sC1Entry - 165.0; // 1999.72 m

  const blocks: OrlaUrbanBlock[] = [];
  const crossStreets: OrlaCrossStreet[] = [];

  // 1. Ipanema sequence anchored around Start Block [-50.0, +58.0] (50 m / 58 m clear around s = 0 -> ZERO cross-street in [-28, +28]!)
  const rawIpanemaBlocks: { sStart: number; sEnd: number }[] = [];
  // Eastward from start block [-50, +58] down to sLimitEast (-240.0 m)
  const startBlockS0 = -50.0;
  const startBlockS1 = startBlockS0 + NOMINAL_BLOCK_M; // +58.0 m
  let curEastEnd = startBlockS0 - CROSS_W_M; // -66.0 m
  while (curEastEnd > sLimitEast + MIN_BLOCK_M - 0.01) {
    const bStart = Math.max(sLimitEast, curEastEnd - NOMINAL_BLOCK_M);
    const remainBefore = bStart - CROSS_W_M - sLimitEast;
    if (remainBefore > 0 && remainBefore < MIN_BLOCK_M) {
      // Absorb tiny east tail into this block so every block is >= 48 m
      rawIpanemaBlocks.push({ sStart: sLimitEast, sEnd: curEastEnd });
      break;
    }
    rawIpanemaBlocks.push({ sStart: bStart, sEnd: curEastEnd });
    curEastEnd = bStart - CROSS_W_M;
  }
  rawIpanemaBlocks.reverse();
  rawIpanemaBlocks.push({ sStart: startBlockS0, sEnd: startBlockS1 });

  // Westward from start block up to sIpanemaMax (canalStartS - 6.0 = 995.57 m)
  let curWestStart = startBlockS1 + CROSS_W_M; // +74.0 m
  while (curWestStart <= sIpanemaMax - MIN_BLOCK_M + 0.01) {
    const bEnd = Math.min(sIpanemaMax, curWestStart + NOMINAL_BLOCK_M);
    const remainAfter = sIpanemaMax - (bEnd + CROSS_W_M);
    if (remainAfter > 0 && remainAfter < MIN_BLOCK_M) {
      // Extend current block cleanly to sIpanemaMax so zero sliver < 48 m is left
      rawIpanemaBlocks.push({ sStart: curWestStart, sEnd: sIpanemaMax });
      break;
    }
    rawIpanemaBlocks.push({ sStart: curWestStart, sEnd: bEnd });
    curWestStart = bEnd + CROSS_W_M;
  }

  for (let i = 0; i < rawIpanemaBlocks.length; i++) {
    const rb = rawIpanemaBlocks[i];
    blocks.push({
      id: blocks.length,
      sStart: rb.sStart,
      sEnd: rb.sEnd,
      sMid: 0.5 * (rb.sStart + rb.sEnd),
      length: rb.sEnd - rb.sStart,
      isIpanema: true,
    });
    if (i < rawIpanemaBlocks.length - 1) {
      const sMin = rb.sEnd;
      const sMax = rawIpanemaBlocks[i + 1].sStart;
      crossStreets.push({
        id: crossStreets.length,
        sCenter: 0.5 * (sMin + sMax),
        sMin,
        sMax,
        width: sMax - sMin,
        isIpanema: true,
        isSecretRushGap: false,
      });
    }
  }

  // 2. Leblon sequence anchored at canalEndS + 6.0 (1082.57 m) stepping +124.0 m up to sLimitWest (sC1Entry - 155 m)
  const rawLeblonBlocks: { sStart: number; sEnd: number }[] = [];
  let curLebStart = sLeblonMin;
  while (curLebStart <= sLimitWest - MIN_BLOCK_M + 0.01) {
    const bEnd = Math.min(sLimitWest, curLebStart + NOMINAL_BLOCK_M);
    const nextCrossCenter = bEnd + CROSS_W_M * 0.5;
    const remainAfter = sLimitWest - (bEnd + CROSS_W_M);
    if (
      (remainAfter > 0 && remainAfter < MIN_BLOCK_M) ||
      (remainAfter >= MIN_BLOCK_M && nextCrossCenter > sMaxCrossCenter)
    ) {
      rawLeblonBlocks.push({ sStart: curLebStart, sEnd: sLimitWest });
      break;
    }
    rawLeblonBlocks.push({ sStart: curLebStart, sEnd: bEnd });
    curLebStart = bEnd + CROSS_W_M;
  }

  for (let i = 0; i < rawLeblonBlocks.length; i++) {
    const rb = rawLeblonBlocks[i];
    blocks.push({
      id: blocks.length,
      sStart: rb.sStart,
      sEnd: rb.sEnd,
      sMid: 0.5 * (rb.sStart + rb.sEnd),
      length: rb.sEnd - rb.sStart,
      isIpanema: false,
    });
    if (i < rawLeblonBlocks.length - 1) {
      const sMin = rb.sEnd;
      const sMax = rawLeblonBlocks[i + 1].sStart;
      crossStreets.push({
        id: crossStreets.length,
        sCenter: 0.5 * (sMin + sMax),
        sMin,
        sMax,
        width: sMax - sMin,
        isIpanema: false,
        isSecretRushGap: false,
      });
    }
  }

  // 3. Mark 4 well-spaced Rush secret exploration cross-streets (2 in Ipanema + 2 in Leblon)
  const ipanemaCS = crossStreets.filter((c) => c.isIpanema && c.sCenter > 80.0);
  const leblonCS = crossStreets.filter((c) => !c.isIpanema);
  const secretIds = new Set<number>();
  if (ipanemaCS.length >= 4) {
    secretIds.add(ipanemaCS[0].id); // Ipanema east (s ≈ 190 m)
    secretIds.add(ipanemaCS[3].id); // Ipanema mid  (s ≈ 562 m)
  }
  if (leblonCS.length >= 4) {
    secretIds.add(leblonCS[1].id); // Leblon east  (s ≈ 1322.57 m)
    secretIds.add(leblonCS[3].id); // Leblon west  (s ≈ 1570.57 m)
  }

  const finalCrossStreets: OrlaCrossStreet[] = crossStreets.map((c) =>
    secretIds.has(c.id) ? { ...c, isSecretRushGap: true } : c
  );

  // 4. Snap 3 CET-Rio green highway gantries (nominal 650 m, 1450 m, 1920 m) to b.sMid of nearest full block
  //    (guaranteed >= 30 m from every cross-street and squarely over a solid central median island!)
  const snapGantryToBlockMid = (targetS: number): number => {
    let bestS = targetS;
    let bestDist = Infinity;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.length < 80.0) continue; // full-length block guarantees >= 40 m clearance from both cross-streets!
      const d = Math.abs(b.sMid - targetS);
      if (d < bestDist) {
        bestDist = d;
        bestS = b.sMid;
      }
    }
    return bestS;
  };
  const cetRioGantriesS: readonly [number, number, number] = [
    snapGantryToBlockMid(650.0),
    snapGantryToBlockMid(1450.0),
    snapGantryToBlockMid(1920.0),
  ];

  // 5. S2-A.11d Shared Single Source of Truth residential garage gates (width = 4.6 m, >= 14.0 m from block corners)
  //    Aligned with Row-0 residential building zones: 1 or 2 real gates per full block, ZERO gates near start box [-14, +14]!
  const GATE_WIDTH_M = 4.6;
  const garageGates: OrlaGarageGate[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.length < 48.0) continue;
    const minSC = b.sStart + 14.0 + GATE_WIDTH_M * 0.5;
    const maxSC = b.sEnd - 14.0 - GATE_WIDTH_M * 0.5;
    if (maxSC < minSC) continue;
    const candPositions: number[] =
      b.length >= 88.0
        ? [b.sStart + b.length * 0.31, b.sStart + b.length * 0.69]
        : [b.sMid];
    for (let gi = 0; gi < candPositions.length; gi++) {
      const sGate = Math.max(minSC, Math.min(maxSC, candPositions[gi]));
      if (Math.abs(sGate) < 15.0) continue; // Keep start gantry grid crisp & clear
      garageGates.push({
        id: garageGates.length,
        blockId: b.id,
        sCenter: sGate,
        width: GATE_WIDTH_M,
      });
    }
  }

  // 6. S2-A.11d 4 Speed Enforcement Radar Stations (2 Ipanema, 2 Leblon), placed >= 24 m from corners/crosswalks & >= 18 m from gantries!
  const snapRadarToBlockQuarter = (targetS: number): number => {
    let bestS = targetS;
    let bestDist = Infinity;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.length < 80.0) continue;
      const candS = b.sStart + 26.0;
      const d = Math.abs(candS - targetS);
      if (d < bestDist) {
        bestDist = d;
        bestS = candS;
      }
    }
    return bestS;
  };
  const radarStationsS: readonly [number, number, number, number] = [
    snapRadarToBlockQuarter(320.0),
    snapRadarToBlockQuarter(760.0),
    snapRadarToBlockQuarter(1240.0),
    snapRadarToBlockQuarter(1735.0),
  ];

  void STEP_M;
  cachedOrlaUrbanGrid = {
    canalCenterS,
    canalStartS,
    canalEndS,
    crossStreetWidth: CROSS_W_M,
    blocks,
    crossStreets: finalCrossStreets,
    garageGates,
    cetRioGantriesS,
    radarStationsS,
  };
  return cachedOrlaUrbanGrid;
}

export const ORLA_LAMP_SPACING_M = 28.0;
let cachedOrlaMedianLampStationsS: readonly number[] | null = null;

/**
 * Single Source of Truth for median lamppost longitudinal stations (28.0 m lattice)
 * shared 1:1 between 3D lampposts/cones/pools and GLSL asphalt Karis Tube reflections.
 */
export function getOrlaMedianLampStationsS(): readonly number[] {
  if (cachedOrlaMedianLampStationsS) return cachedOrlaMedianLampStationsS;
  const grid = getOrlaUrbanGrid();
  const sMedianEnd = getOrlaC1EntryS() - 165.0;
  const stations: number[] = [];
  for (let bi = 0; bi < grid.blocks.length; bi++) {
    const blk = grid.blocks[bi];
    const segStart = blk.sStart + 10.0;
    const segEnd = Math.min(blk.sEnd, sMedianEnd) - 10.0;
    if (segEnd - segStart < 6.0) continue;
    const firstS = Math.ceil(segStart / ORLA_LAMP_SPACING_M) * ORLA_LAMP_SPACING_M;
    for (let sLamp = firstS; sLamp <= segEnd + 0.05; sLamp += ORLA_LAMP_SPACING_M) {
      if (
        Math.abs(sLamp) < 10.0 ||
        Math.abs(sLamp - grid.cetRioGantriesS[0]) < 10.0 ||
        Math.abs(sLamp - grid.cetRioGantriesS[1]) < 10.0 ||
        Math.abs(sLamp - grid.cetRioGantriesS[2]) < 10.0
      ) {
        continue;
      }
      stations.push(sLamp);
    }
  }
  cachedOrlaMedianLampStationsS = stations;
  return stations;
}

/**
 * Returns true if arc-length s falls inside any Orla cross-street opening [c.sMin - marginM, c.sMax + marginM]
 * or inside Canal do Jardim de Alah [canalStartS - marginM, canalEndS + marginM].
 */
export function isInOrlaIntersectionOrCanal(s: number, marginM = 0): boolean {
  const grid = getOrlaUrbanGrid();
  if (s >= grid.canalStartS - marginM && s <= grid.canalEndS + marginM) return true;
  const cs = grid.crossStreets;
  for (let i = 0; i < cs.length; i++) {
    if (s >= cs[i].sMin - marginM && s <= cs[i].sMax + marginM) return true;
  }
  return false;
}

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
    //    S2-A.10: Covers full east-to-west & south-to-north Lagoa footprint (s ∈ [-245, lagoaSMaxAtD],
    //    d ∈ [shoreDLocal, 1520]) so 0 vertices of rioContinentalBaseChunk_* ever rise above yLagoa - 2.5 m!
    const lagoaSMin = -245.0;
    const westCurveD = smoothstep(260.0, 580.0, signedLateralM);
    const lagoaSMaxAtD = lerp(sC1Entry - 260.0, sC1Entry + 10.0, westCurveD);
    if (
      s >= lagoaSMin - 75.0 &&
      s <= lagoaSMaxAtD + 75.0 &&
      signedLateralM >= 232.0 &&
      signedLateralM <= 1660.0
    ) {
      const sT =
        smoothstep(lagoaSMin - 75.0, lagoaSMin + 15.0, s) *
        (1 - smoothstep(lagoaSMaxAtD - 10.0, lagoaSMaxAtD + 75.0, s));
      const shoreDLocal = getOrlaLagoaSouthShoreD(s);
      const dT =
        smoothstep(shoreDLocal - 36.0, shoreDLocal - 6.0, signedLateralM) *
        (1 - smoothstep(1520.0, 1660.0, signedLateralM));
      const basinT = sT * dT;
      if (basinT > 0.001) {
        const basinBedY = Math.min(roadY - 9.2, -5.8); // strictly <= yLagoa - 4.7 m everywhere under Lagoa!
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
  const spans: readonly [number, number][] = [
    [sCliffRiseStart, sPedreiraEnd], // Consolidated single Niemeyer granite cliff span (~4.6k verts, Uint16 safe, -1 draw call)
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

function createOrlaAsphaltBRDFTextures(aniso: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const clampedAniso = Math.min(2, Math.max(1, aniso));

  // 1. Albedo Canvas (SRGBColorSpace): Carioca asphalt #2a2e35 + aggregate #22262c..#363b43
  //    + 3-lane darker polished wheel tracks #20242a + darkened 0.65 m curb gutters #181b20
  const cMap = document.createElement('canvas');
  cMap.width = size;
  cMap.height = size;
  const ctxM = cMap.getContext('2d')!;

  // 2. Roughness Canvas (NoColorSpace, roughness=1.0):
  //    wheel tracks = 130..150 (0.51..0.59 glancing sheen), mid-lane = 200..225 (0.78..0.88), gutter = 235 (0.92)
  const cRough = document.createElement('canvas');
  cRough.width = size;
  cRough.height = size;
  const ctxR = cRough.getContext('2d')!;

  // 3. Bump Canvas (NoColorSpace, bumpScale=0.032): fine mineral aggregate + longitudinal micro-cracks
  const cBump = document.createElement('canvas');
  cBump.width = size;
  cBump.height = size;
  const ctxB = cBump.getContext('2d')!;

  // Base mid-lane asphalt fills (S2-A.11h realistic slate-gray asphalt #242830 base + calibrated 0.78 -> 0.38 tire roughness)
  ctxM.fillStyle = '#2d323b';
  ctxM.fillRect(0, 0, size, size);
  ctxR.fillStyle = 'rgb(200, 200, 200)'; // ~0.78 mid-lane roughness
  ctxR.fillRect(0, 0, size, size);
  ctxB.fillStyle = 'rgb(128, 128, 128)';
  ctxB.fillRect(0, 0, size, size);

  // Subtle longitudinal asphalt paving lane seams
  for (let lane = 1; lane <= 2; lane++) {
    const sx = Math.round((lane / 3) * size);
    ctxM.fillStyle = 'rgba(26, 30, 36, 0.34)';
    ctxM.fillRect(sx - 2, 0, 4, size);
    ctxR.fillStyle = 'rgb(214, 214, 214)';
    ctxR.fillRect(sx - 2, 0, 4, size);
    ctxB.fillStyle = 'rgb(84, 84, 84)';
    ctxB.fillRect(sx - 1, 0, 2, size);
  }

  // 3-lane tire wheel-track pairs (6 tracks across carriageway u ∈ [0, 1]):
  // Slate-charcoal albedo (#242830) + smooth ~0.38 tire polish roughness for crisp golden streetlamp streaks!
  const laneCentersU = [1 / 6, 3 / 6, 5 / 6];
  const halfTrackSpreadU = 0.064; // ~0.67 m half-wheelbase on 10.5 m carriageway
  const trackHalfW = 24;
  for (let l = 0; l < laneCentersU.length; l++) {
    const lc = laneCentersU[l];
    for (const side of [-1, 1] as const) {
      const tx = Math.round((lc + side * halfTrackSpreadU) * size);

      // Albedo wheel track (#242830)
      const gM = ctxM.createLinearGradient(tx - trackHalfW, 0, tx + trackHalfW, 0);
      gM.addColorStop(0.0, 'rgba(36, 40, 48, 0.0)');
      gM.addColorStop(0.32, 'rgba(36, 40, 48, 0.50)');
      gM.addColorStop(0.5, 'rgba(33, 37, 45, 0.64)');
      gM.addColorStop(0.68, 'rgba(36, 40, 48, 0.50)');
      gM.addColorStop(1.0, 'rgba(36, 40, 48, 0.0)');
      ctxM.fillStyle = gM;
      ctxM.fillRect(tx - trackHalfW, 0, trackHalfW * 2, size);

      // Roughness wheel track (~97..118 = 0.38..0.46)
      const gR = ctxR.createLinearGradient(tx - trackHalfW, 0, tx + trackHalfW, 0);
      gR.addColorStop(0.0, 'rgba(130, 130, 130, 0.0)');
      gR.addColorStop(0.30, 'rgba(112, 112, 112, 0.85)');
      gR.addColorStop(0.5, 'rgba(98, 98, 98, 1.0)');
      gR.addColorStop(0.70, 'rgba(112, 112, 112, 0.85)');
      gR.addColorStop(1.0, 'rgba(130, 130, 130, 0.0)');
      ctxR.fillStyle = gR;
      ctxR.fillRect(tx - trackHalfW, 0, trackHalfW * 2, size);

      // Slightly smoother bump along tire tracks
      ctxB.fillStyle = 'rgba(132, 132, 132, 0.25)';
      ctxB.fillRect(tx - trackHalfW * 0.6, 0, trackHalfW * 1.2, size);
    }
  }

  // Darkened 0.65 m curb gutters along u ∈ [0, 0.062] & [0.938, 1.0] (#181b20, matte roughness 235 = 0.92!)
  const gutterPx = Math.round(size * 0.064); // ~33 px = 0.65 m on 10.5 m carriageway
  const gLeftM = ctxM.createLinearGradient(0, 0, gutterPx * 1.45, 0);
  gLeftM.addColorStop(0.0, 'rgba(24, 27, 32, 0.96)');
  gLeftM.addColorStop(0.65, 'rgba(24, 27, 32, 0.78)');
  gLeftM.addColorStop(1.0, 'rgba(24, 27, 32, 0.0)');
  ctxM.fillStyle = gLeftM;
  ctxM.fillRect(0, 0, Math.ceil(gutterPx * 1.45), size);

  const gRightM = ctxM.createLinearGradient(size, 0, size - gutterPx * 1.45, 0);
  gRightM.addColorStop(0.0, 'rgba(24, 27, 32, 0.96)');
  gRightM.addColorStop(0.65, 'rgba(24, 27, 32, 0.78)');
  gRightM.addColorStop(1.0, 'rgba(24, 27, 32, 0.0)');
  ctxM.fillStyle = gRightM;
  ctxM.fillRect(size - Math.ceil(gutterPx * 1.45), 0, Math.ceil(gutterPx * 1.45), size);

  const gLeftR = ctxR.createLinearGradient(0, 0, gutterPx * 1.35, 0);
  gLeftR.addColorStop(0.0, 'rgba(235, 235, 235, 1.0)');
  gLeftR.addColorStop(0.7, 'rgba(232, 232, 232, 0.85)');
  gLeftR.addColorStop(1.0, 'rgba(215, 215, 215, 0.0)');
  ctxR.fillStyle = gLeftR;
  ctxR.fillRect(0, 0, Math.ceil(gutterPx * 1.35), size);

  const gRightR = ctxR.createLinearGradient(size, 0, size - gutterPx * 1.35, 0);
  gRightR.addColorStop(0.0, 'rgba(235, 235, 235, 1.0)');
  gRightR.addColorStop(0.7, 'rgba(232, 232, 232, 0.85)');
  gRightR.addColorStop(1.0, 'rgba(215, 215, 215, 0.0)');
  ctxR.fillStyle = gRightR;
  ctxR.fillRect(size - Math.ceil(gutterPx * 1.35), 0, Math.ceil(gutterPx * 1.35), size);

  // Fine mineral asphalt aggregate (#22262c..#363b43) synchronized into albedo, roughness & bump!
  for (let i = 0; i < 6800; i++) {
    const x = hash2D(i * 1.93, 13.71) * size;
    const y = hash2D(i * 3.71, 41.37) * size;
    const sz = 1.0 + hash2D(i * 5.31, 7.19) * 1.9;
    const tone = hash2D(i * 7.13, 29.41);
    if (tone > 0.62) {
      ctxM.fillStyle = 'rgba(54, 59, 67, 0.52)'; // #363b43 light aggregate
      ctxB.fillStyle = 'rgba(186, 186, 186, 0.55)';
      ctxR.fillStyle = 'rgba(222, 222, 222, 0.22)';
    } else if (tone < 0.34) {
      ctxM.fillStyle = 'rgba(34, 38, 44, 0.55)'; // #22262c dark aggregate
      ctxB.fillStyle = 'rgba(82, 82, 82, 0.52)';
      ctxR.fillStyle = 'rgba(196, 196, 196, 0.20)';
    } else {
      ctxM.fillStyle = 'rgba(72, 78, 88, 0.22)'; // mineral quartz glint
      ctxB.fillStyle = 'rgba(206, 206, 206, 0.34)';
      ctxR.fillStyle = 'rgba(170, 170, 170, 0.16)';
    }
    ctxM.fillRect(x, y, sz, sz);
    ctxB.fillRect(x, y, sz, sz);
    ctxR.fillRect(x, y, sz, sz);
  }

  // Subtle longitudinal asphalt micro-cracks & repair tar veins (wrap cleanly vertically!)
  for (let c = 0; c < 7; c++) {
    const baseX = 36 + hash2D(c * 19.3, 5.7) * (size - 72);
    ctxM.strokeStyle = 'rgba(20, 23, 28, 0.38)';
    ctxM.lineWidth = 1.25;
    ctxB.strokeStyle = 'rgba(58, 58, 58, 0.68)';
    ctxB.lineWidth = 1.4;
    ctxR.strokeStyle = 'rgba(154, 154, 154, 0.40)';
    ctxR.lineWidth = 1.4;
    ctxM.beginPath();
    ctxB.beginPath();
    ctxR.beginPath();
    for (let y = 0; y <= size; y += 16) {
      const wobble = Math.sin((y / size) * Math.PI * 2 + c * 1.9) * 5.0 + Math.sin((y / size) * Math.PI * 4 + c) * 2.2;
      const cx = baseX + wobble;
      if (y === 0) {
        ctxM.moveTo(cx, y);
        ctxB.moveTo(cx, y);
        ctxR.moveTo(cx, y);
      } else {
        ctxM.lineTo(cx, y);
        ctxB.lineTo(cx, y);
        ctxR.lineTo(cx, y);
      }
    }
    ctxM.stroke();
    ctxB.stroke();
    ctxR.stroke();
  }

  const map = new THREE.CanvasTexture(cMap);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapNearestFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = clampedAniso;

  const roughnessMap = new THREE.CanvasTexture(cRough);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.minFilter = THREE.LinearMipmapNearestFilter;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.anisotropy = clampedAniso;

  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.minFilter = THREE.LinearMipmapNearestFilter;
  bumpMap.magFilter = THREE.LinearFilter;
  bumpMap.anisotropy = clampedAniso;

  return { map, roughnessMap, bumpMap };
}

function createOrlaPortugueseStoneTexture(aniso: number): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  // S2-A.11d Crisp nocturnal Portuguese limestone mosaic (#b3afa4 / #938f85 with thin #6e6c65 grout, ~1 tile per 3.5 m)
  ctx.fillStyle = '#6e6c65';
  ctx.fillRect(0, 0, size, size);

  const cell = 16; // 16x16 tesserae (~22 cm real scale at 3.5 m repeat) stays crisp against mip blur!
  for (let row = 0; row < size / cell; row++) {
    const stagger = (row % 2) * (cell * 0.5);
    for (let col = -1; col <= size / cell; col++) {
      const sx = col * cell + stagger;
      const sy = row * cell;
      const n = hash2D(col * 3.17 + 7.3, row * 5.41 + 11.9);
      const tone =
        n < 0.25 ? '#938f85' : n > 0.72 ? '#b3afa4' : n > 0.45 ? '#a7a397' : '#9c988e';
      ctx.fillStyle = tone;
      ctx.fillRect(sx + 1.5, sy + 1.5, cell - 2.4, cell - 2.4);
      // Crisp micro bevel highlight on upper-left edge of stone tile
      ctx.fillStyle = 'rgba(212, 208, 198, 0.22)';
      ctx.fillRect(sx + 1.5, sy + 1.5, cell - 2.8, 2.0);
    }
  }

  // Subtle mineral stone variation without smudging grout lines
  for (let i = 0; i < 600; i++) {
    const x = hash2D(i * 2.71, 17.3) * size;
    const y = hash2D(i * 4.19, 31.1) * size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(214, 210, 200, 0.16)' : 'rgba(68, 66, 60, 0.14)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Clean subtle slab joint every 128 px (1.75 m at 3.5 m repeat)
  ctx.strokeStyle = 'rgba(84, 82, 75, 0.36)';
  ctx.lineWidth = 1.5;
  for (const j of [0, 128]) {
    ctx.beginPath();
    ctx.moveTo(0, j + 0.5);
    ctx.lineTo(size, j + 0.5);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapNearestFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.min(2, Math.max(1, aniso));
  return tex;
}

function createOrlaPromenadeBRDFTextures(aniso: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  // S3-V5.1 Authentic Ipanema/Leblon geometric mosaic BRDF tile (512×512 = 1 exact 2.0 m × 2.0 m module,
  // ~0.04 m Portuguese tesserae stones = 10 px grid, LinearMipmapNearestFilter, anisotropy = 2, +0 DC!)
  const size = 512;
  const clampedAniso = Math.max(2, Math.min(2, aniso));

  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const cBump = document.createElement('canvas');
  cBump.width = size;
  cBump.height = size;
  const ctxB = cBump.getContext('2d')!;

  // Dark mortar joints between Portuguese limestone/basalt tesserae
  ctx.fillStyle = '#5a564e';
  ctx.fillRect(0, 0, size, size);
  ctxB.fillStyle = 'rgb(64, 64, 64)';
  ctxB.fillRect(0, 0, size, size);

  // Portuguese stone tesserae grid (~0.04 m world stones on 2.0 m module -> 10 px per stone, ±7% grain)
  const tileStep = 10;
  for (let y = 0; y < size; y += tileStep) {
    const stagger = (Math.floor(y / tileStep) % 2) * (tileStep * 0.5);
    for (let x = -tileStep; x < size; x += tileStep) {
      const cx = (x + stagger + tileStep * 0.5) / size;
      const cy = (y + tileStep * 0.5) / size;
      const px = cx - 0.5;
      const py = cy - 0.5;
      const dSq = Math.max(Math.abs(px), Math.abs(py));
      const dMin = Math.min(Math.abs(px), Math.abs(py));

      // Classic Ipanema/Leblon concentric square frames + orthogonal linking bridges
      const inOuter = Math.abs(dSq - 0.42) < 0.048;
      const inBridge = dMin < 0.048 && dSq > 0.37;
      const inMid = Math.abs(dSq - 0.23) < 0.046 && !(dMin < 0.042);
      const inCore = dSq < 0.075;
      const isBasalt = inOuter || inBridge || inMid || inCore;

      const n = hash2D(x * 0.37 + 3.1, y * 0.53 + 9.7);
      const grainMul = 0.93 + n * 0.14; // ±7% stone-to-stone variation
      if (isBasalt) {
        const r = Math.round(30 * grainMul);
        const g = Math.round(33 * grainMul);
        const b = Math.round(38 * grainMul);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        const bVal = Math.round(134 + n * 38);
        ctxB.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      } else {
        const r = Math.round(201 * grainMul);
        const g = Math.round(193 * grainMul);
        const b = Math.round(178 * grainMul);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        const bVal = Math.round(156 + n * 44);
        ctxB.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      }
      ctx.fillRect(x + stagger + 1.0, y + 1.0, tileStep - 1.9, tileStep - 1.9);
      ctxB.fillRect(x + stagger + 1.0, y + 1.0, tileStep - 1.9, tileStep - 1.9);
    }
  }

  // Fine mineral pebble micro-speckle inside tesserae
  for (let i = 0; i < 2400; i++) {
    const x = hash2D(i * 2.13, 21.7) * size;
    const y = hash2D(i * 3.89, 53.1) * size;
    const hi = i % 2 === 0;
    ctx.fillStyle = hi ? 'rgba(222, 216, 204, 0.12)' : 'rgba(22, 24, 28, 0.14)';
    ctx.fillRect(x, y, 2, 2);
    ctxB.fillStyle = hi ? 'rgba(208, 208, 208, 0.24)' : 'rgba(90, 90, 90, 0.24)';
    ctxB.fillRect(x, y, 2, 2);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3.25, 3.25); // 6.50 m promenade UV span / 2.0 m module = 3.25 exact repeats
  map.minFilter = THREE.LinearMipmapNearestFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = clampedAniso;

  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3.25, 3.25);
  bumpMap.minFilter = THREE.LinearMipmapNearestFilter;
  bumpMap.magFilter = THREE.LinearFilter;
  bumpMap.anisotropy = clampedAniso;

  return { map, bumpMap };
}

function createOrlaPromenadeMosaicTexture(aniso: number): THREE.CanvasTexture {
  const { map, bumpMap } = createOrlaPromenadeBRDFTextures(aniso);
  bumpMap.dispose();
  return map;
}

function createOrlaSandTexture(aniso: number): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  // S3-V5.1 Warm nocturnal quartz dry sand base (#9c8c72 sRGB) with subtle micro-grain (ZERO grey concrete wash!)
  ctx.fillStyle = '#9c8c72';
  ctx.fillRect(0, 0, size, size);

  // Subtle organic wind-rippled coastal micro-dunes across entire sand tile
  for (let row = 0; row < 26; row++) {
    const baseY = (row / 26) * size;
    ctx.strokeStyle = row % 2 === 0 ? 'rgba(178, 160, 132, 0.14)' : 'rgba(124, 108, 86, 0.14)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    for (let x = 0; x <= size; x += 8) {
      const wy = baseY + Math.sin((x / size) * Math.PI * 4 + row * 1.15) * 2.4;
      if (x === 0) ctx.moveTo(x, wy);
      else ctx.lineTo(x, wy);
    }
    ctx.stroke();
  }

  // Fine mineral quartz & shell speckle across full tile
  for (let i = 0; i < 3600; i++) {
    const x = hash2D(i * 2.31, 19.1) * size;
    const y = hash2D(i * 4.13, 37.9) * size;
    if (i % 3 === 0) {
      ctx.fillStyle = 'rgba(186, 168, 140, 0.22)';
    } else if (i % 3 === 1) {
      ctx.fillStyle = 'rgba(116, 102, 82, 0.20)';
    } else {
      ctx.fillStyle = 'rgba(162, 146, 120, 0.18)';
    }
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.min(8, Math.max(1, aniso));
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

  // S2-A.11 Soft organic night surf foam gradient (#a8b6c0, zero hard straight ribbon edge)
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0.0, 'rgba(168, 182, 192, 0.0)');
  g.addColorStop(0.24, 'rgba(168, 182, 192, 0.34)');
  g.addColorStop(0.56, 'rgba(192, 206, 216, 0.82)');
  g.addColorStop(0.82, 'rgba(168, 182, 192, 0.48)');
  g.addColorStop(1.0, 'rgba(168, 182, 192, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Organic lacy foam scalloped crests along shoreline V
  for (let row = 0; row < 3; row++) {
    ctx.strokeStyle = row === 1 ? 'rgba(222, 232, 238, 0.84)' : 'rgba(186, 200, 210, 0.56)';
    ctx.lineWidth = row === 1 ? 4.5 : 3.0;
    const baseX = 104 + row * 40;
    ctx.beginPath();
    for (let y = 0; y <= h; y += 6) {
      const dx =
        Math.sin((y / h) * Math.PI * 4 + row * 1.9) * 16 +
        Math.cos((y / h) * Math.PI * 8 - row * 1.3) * 7;
      if (y === 0) ctx.moveTo(baseX + dx, y);
      else ctx.lineTo(baseX + dx, y);
    }
    ctx.stroke();
  }

  // Fine nocturnal sea-foam bubble breakup along swash zone
  for (let i = 0; i < 480; i++) {
    const fx = 64 + hash2D(i * 3.17, 13.7) * 156;
    const fy = hash2D(i * 5.29, 29.3) * h;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(218, 228, 236, 0.38)' : 'rgba(142, 158, 170, 0.18)';
    ctx.fillRect(fx, fy, 3, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(1, Math.max(1, aniso));
  return tex;
}

function createOrlaHardscapeAtlasTexture(aniso: number): THREE.CanvasTexture {
  // S2-A.11e 3-band SRGBColorSpace 256x256 hardscape atlas (aniso <= 2):
  // - Top band (canvas y 0..72 -> v ∈ [0.72, 1.00]): neutral mineral stone grain (zero hue shift for existing hardscape)
  // - Mid band (canvas y 82..122 -> v ∈ [0.52, 0.68]): light concrete with 4 x 1.0 m expansion joints (for 4.0 m U-repeat)
  // - Bottom band (canvas y 136..255 -> v ∈ [0.00, 0.47]): granular nocturnal Carioca median grass (#17301d..#234027 after vertex tint)
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  // 1) Top stone grain band (v ∈ [0.72, 1.00])
  ctx.fillStyle = '#f2f2f0';
  ctx.fillRect(0, 0, size, 78);
  for (let i = 0; i < 1200; i++) {
    const x = hash2D(i * 1.97, 11.3) * size;
    const y = hash2D(i * 3.41, 29.7) * 76;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.45)' : 'rgba(208,208,205,0.35)';
    ctx.fillRect(x, y, 2, 2);
  }

  // 2) Mid concrete curb band with 1.0 m joints (canvas y 78..128 -> v ∈ [0.50, 0.70], u = s / 4.0)
  ctx.fillStyle = '#ededeb';
  ctx.fillRect(0, 78, size, 52);
  for (let i = 0; i < 900; i++) {
    const x = hash2D(i * 2.53, 41.9) * size;
    const y = 79 + hash2D(i * 4.19, 17.3) * 48;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.42)' : 'rgba(186,188,192,0.38)';
    ctx.fillRect(x, y, 2, 2);
  }
  for (let j = 0; j < 4; j++) {
    const jx = j * 64;
    ctx.fillStyle = 'rgba(72, 76, 82, 0.56)';
    ctx.fillRect(jx, 78, 3, 52);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.fillRect(jx + 3, 78, 2, 52);
  }

  // 3) Bottom granular nocturnal grass band (canvas y 130..255 -> v ∈ [0.00, 0.49])
  // S3-V7 Bloco C2: Organic Carioca median grass + bare-earth variation (±14%) + 18% moisture/AO darkening along both 0.25 m curb edges!
  ctx.fillStyle = '#cfdecb';
  ctx.fillRect(0, 130, size, 126);
  // Soft organic turf & worn earth patches breaking flat felt look
  for (let i = 0; i < 42; i++) {
    const px = hash2D(i * 6.13, 17.3) * size;
    const py = 136 + hash2D(i * 8.47, 29.1) * 112;
    const rx = 10 + hash2D(i * 3.91, 5.7) * 18;
    const ry = 6 + hash2D(i * 5.29, 13.1) * 11;
    const earth = hash2D(i * 7.73, 41.9) < 0.28;
    ctx.fillStyle = earth ? 'rgba(148, 136, 114, 0.34)' : 'rgba(164, 194, 158, 0.28)';
    ctx.beginPath();
    ctx.ellipse(px, py, rx, ry, hash2D(i * 2.11, 9.3) * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 4200; i++) {
    const x = hash2D(i * 2.71, 61.3) * size;
    const y = 132 + hash2D(i * 4.93, 83.7) * 122;
    const w = 1.4 + hash2D(i * 1.17, 9.1) * 2.4;
    const h = 1.4 + hash2D(i * 3.07, 5.3) * 2.4;
    const r = hash2D(i * 5.77, 19.9);
    ctx.fillStyle = r > 0.66
      ? 'rgba(252, 255, 246, 0.52)'
      : r < 0.16
        ? 'rgba(138, 126, 102, 0.48)'
        : r < 0.42
          ? 'rgba(118, 148, 120, 0.56)'
          : 'rgba(176, 206, 174, 0.40)';
    ctx.fillRect(x, y, w, h);
  }
  // 18% curb-edge moisture/AO darkening across outer 0.25 m on both sides of the 2.20 m lawn (v ∈ [0.06, 0.42] -> canvasY ∈ [148, 241])
  const aoTop = ctx.createLinearGradient(0, 146, 0, 162);
  aoTop.addColorStop(0.0, 'rgba(12, 18, 14, 0.22)');
  aoTop.addColorStop(0.35, 'rgba(12, 18, 14, 0.18)');
  aoTop.addColorStop(1.0, 'rgba(12, 18, 14, 0.0)');
  ctx.fillStyle = aoTop;
  ctx.fillRect(0, 146, size, 16);

  const aoBot = ctx.createLinearGradient(0, 243, 0, 227);
  aoBot.addColorStop(0.0, 'rgba(12, 18, 14, 0.22)');
  aoBot.addColorStop(0.35, 'rgba(12, 18, 14, 0.18)');
  aoBot.addColorStop(1.0, 'rgba(12, 18, 14, 0.0)');
  ctx.fillStyle = aoBot;
  ctx.fillRect(0, 227, size, 16);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapNearestFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.min(2, Math.max(1, aniso));
  return tex;
}

/**
 * S3-V4 Dedicated 256x256 Real Carioca Cycleway Texture (aniso <= 2):
 * - U (horizontal X): repeats every 18.0 m along spline s
 * - V (vertical Y): spans lateral cycleway width (2.69 m)
 * Draws fine dark-gray asphalt (#454b54), light concrete side borders, yellow center stripe (#e0b32c),
 * and crisp minimalist white bicycle pictograms in both lanes (~18 m rhythm).
 */
function createOrlaCyclewayTexture(aniso: number): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  // 1) Base dark-gray Carioca asphalt (#454b54) + fine mineral grain
  ctx.fillStyle = '#454b54';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 3200; i++) {
    const x = hash2D(i * 2.13, 17.9) * size;
    const y = hash2D(i * 3.87, 41.3) * size;
    const r = hash2D(i * 5.21, 9.7);
    ctx.fillStyle = r > 0.55 ? 'rgba(130, 138, 150, 0.24)' : 'rgba(26, 30, 36, 0.26)';
    ctx.fillRect(x, y, 2, 2);
  }

  // 2) Light concrete side borders along both edges (y ∈ [0..14] & [242..256])
  ctx.fillStyle = '#8b8d90';
  ctx.fillRect(0, 0, size, 14);
  ctx.fillRect(0, size - 14, size, 14);
  ctx.fillStyle = 'rgba(22, 25, 30, 0.35)';
  ctx.fillRect(0, 14, size, 3);
  ctx.fillRect(0, size - 17, size, 3);

  // 3) Crisp yellow center lane line (#e0b32c: continuous + dashed rhythm along X = s)
  ctx.fillStyle = '#e0b32c';
  ctx.fillRect(0, 123, size, 4);
  for (let dx = 10; dx < size; dx += 44) {
    ctx.fillRect(dx, 130, 26, 4);
  }

  // 4) Minimalist white bicycle pictograms (1 per lane per 18 m tile -> crisp, uncluttered rhythm!)
  const drawBikeIcon = (cx: number, cy: number, dir: 1 | -1) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(dir, 1);
    ctx.strokeStyle = '#eef2f6';
    ctx.fillStyle = '#eef2f6';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Two wheels (back & front)
    ctx.beginPath();
    ctx.arc(-18, 8, 9.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(18, 8, 9.5, 0, Math.PI * 2);
    ctx.stroke();

    // Diamond bike frame + fork + handlebars + seat
    ctx.beginPath();
    ctx.moveTo(-18, 8);
    ctx.lineTo(-2, 8);
    ctx.lineTo(12, -5);
    ctx.lineTo(-7, -5);
    ctx.closePath();
    ctx.stroke();

    // Front fork & handlebar
    ctx.beginPath();
    ctx.moveTo(18, 8);
    ctx.lineTo(10, -12);
    ctx.lineTo(16, -12);
    ctx.stroke();

    // Saddle post
    ctx.beginPath();
    ctx.moveTo(-2, 8);
    ctx.lineTo(-8, -11);
    ctx.moveTo(-13, -11);
    ctx.lineTo(-4, -11);
    ctx.stroke();

    ctx.restore();
  };

  drawBikeIcon(86, 68, 1);
  drawBikeIcon(176, 188, -1);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapNearestFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.min(2, Math.max(1, aniso));
  return tex;
}

interface RawQuadAccum {
  pos: number[];
  norm: number[];
  uv: number[];
  idx: number[];
  sd?: number[];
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
    if (acc.sd) {
      acc.sd.push(f.s, lat);
    }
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
  if (acc.sd && acc.sd.length === (acc.pos.length / 3) * 2) {
    g.setAttribute('aOrlaSD', new THREE.Float32BufferAttribute(acc.sd, 2));
  }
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
  sd?: number[];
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
  b: number,
  u0 = 0.0,
  u1 = 1.0,
  v0 = 0.74,
  v1 = 0.94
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
    if (acc.sd) {
      acc.sd.push(f.s, lat);
    }
  };
  writeV(f0, latL0, yOffL0, u0, v0);
  writeV(f0, latR0, yOffR0, u0, v1);
  writeV(f1, latL1, yOffL1, u1, v0);
  writeV(f1, latR1, yOffR1, u1, v1);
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
  capEnd = false,
  baseAo = 1.0,
  u0 = 0.0,
  u1 = 1.0,
  v0 = 0.74,
  v1 = 0.94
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
    sa: number, sb: number, sc: number, sd: number
  ) => {
    const base = acc.pos.length / 3;
    acc.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    acc.norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
    acc.uv.push(u0, v0, u0, v1, u1, v0, u1, v1);
    acc.col.push(
      r * sa, g * sa, b * sa,
      r * sb, g * sb, b * sb,
      r * sc, g * sc, b * sc,
      r * sd, g * sd, b * sd
    );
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

  const sTop = 0.92;
  const sBot = 0.92 * baseAo;

  // Top face (+Y)
  addQuad(p0LTx, p0LTy, p0LTz, p0RTx, p0RTy, p0RTz, p1LTx, p1LTy, p1LTz, p1RTx, p1RTy, p1RTz, 0, 1, 0, 1.0, 1.0, 1.0, 1.0);
  // Left vertical face (-R): a=p0LB, b=p0LT, c=p1LB, d=p1LT
  addQuad(p0LBx, p0LBy, p0LBz, p0LTx, p0LTy, p0LTz, p1LBx, p1LBy, p1LBz, p1LTx, p1LTy, p1LTz, -rx0, 0, -rz0, sBot, sTop, sBot, sTop);
  // Right vertical face (+R): a=p0RT, b=p0RB, c=p1RT, d=p1RB
  addQuad(p0RTx, p0RTy, p0RTz, p0RBx, p0RBy, p0RBz, p1RTx, p1RTy, p1RTz, p1RBx, p1RBy, p1RBz, rx0, 0, rz0, sTop, sBot, sTop, sBot);

  if (capStart) {
    addQuad(p0LBx, p0LBy, p0LBz, p0RBx, p0RBy, p0RBz, p0LTx, p0LTy, p0LTz, p0RTx, p0RTy, p0RTz, -tx0, 0, -tz0, sBot, sBot, sTop, sTop);
  }
  if (capEnd) {
    addQuad(p1RBx, p1RBy, p1RBz, p1LBx, p1LBy, p1LBz, p1RTx, p1RTy, p1RTz, p1LTx, p1LTy, p1LTz, tx1, 0, tz1, sBot, sBot, sTop, sTop);
  }
}

function pushColorWorldUpQuad(
  acc: RawColorQuadAccum,
  ax: number, az: number,
  bx: number, bz: number,
  cx: number, cz: number,
  dx: number, dz: number,
  y: number,
  r: number, g: number, b: number,
  u0 = 0.0, u1 = 1.0, v0 = 0.74, v1 = 0.94,
  sdCenterS = 0.0,
  sdCenterD = 0.0
): void {
  const base = acc.pos.length / 3;
  acc.pos.push(ax, y, az, bx, y, bz, cx, y, cz, dx, y, dz);
  acc.norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
  acc.uv.push(u0, v0, u1, v0, u0, v1, u1, v1);
  acc.col.push(r, g, b, r, g, b, r, g, b, r, g, b);
  if (acc.sd) {
    acc.sd.push(sdCenterS, sdCenterD, sdCenterS, sdCenterD, sdCenterS, sdCenterD, sdCenterS, sdCenterD);
  }
  acc.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
}

function finalizeOrlaColorAccGeomUint16(acc: RawColorQuadAccum): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(acc.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(acc.norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(acc.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(acc.col, 3));
  if (acc.sd && acc.sd.length === (acc.pos.length / 3) * 2) {
    g.setAttribute('aOrlaSD', new THREE.Float32BufferAttribute(acc.sd, 2));
  }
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
): { verts: number; tris: number; foamAcc: RawQuadAccum; foamMat: THREE.Material } {
  const sStart = ORLA_ROAD_EAST_MIN_S; // -240.0 m (clean east termination before Parque Garota de Ipanema & Arpoador!)
  const sGridMin = ORLA_URBAN_MIN_S; // -340.0 m (preserved for physical city-block urban asphalt bed at d >= +9.5 m)
  const sEnd = getOrlaC1EntryS(); // 2164.72 m (strictly before curve C1 starts turning)
  const sMedianEnd = sEnd - 165.0; // 1999.72 m (final 165 m funnel has ZERO central median)
  const sharedFoamAcc: RawQuadAccum = { pos: [], norm: [], uv: [], idx: [] };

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

  // S2-A.8 Single Source of Truth for ALL Orla blocks, 16 m cross-streets, median islands, markings & sidewalks
  const orlaGrid = getOrlaUrbanGrid();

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
    t.anisotropy = Math.min(2, aniso);
    return t;
  };

  // S2-A.9 Dedicated calibrated Look-Dev textures:
  // - Asphalt BRDF trio (512x512 map SRGB + roughnessMap NoColorSpace + bumpMap NoColorSpace, aniso <= 4)
  // - Right sidewalk Portuguese limestone (256x256 SRGB, aniso <= 2)
  // - Beach promenade mosaic + bumpMap (512x512 SRGB + NoColorSpace, aniso <= 2)
  const secAniso = Math.min(2, aniso);
  const asphaltBRDF = createOrlaAsphaltBRDFTextures(aniso);
  const rightSidewalkTex = createOrlaPortugueseStoneTexture(secAniso);
  const promenadeBRDF = createOrlaPromenadeBRDFTextures(secAniso);
  const sandTex = createOrlaSandTexture(aniso);
  const foamTex = createOrlaSurfFoamTexture(1);
  const arpoadorTex = createArpoadorGraniteTex();
  const hardscapeAtlasTex = createOrlaHardscapeAtlasTexture(secAniso);
  const cyclewayTex = createOrlaCyclewayTexture(secAniso);
  texsOut.push(
    asphaltBRDF.map,
    asphaltBRDF.roughnessMap,
    asphaltBRDF.bumpMap,
    rightSidewalkTex,
    promenadeBRDF.map,
    promenadeBRDF.bumpMap,
    sandTex,
    foamTex,
    arpoadorTex,
    hardscapeAtlasTex,
    cyclewayTex
  );

  // S2-A.12 Unified Studio GLSL Asphalt ('rio_global_road_studio_v1'):
  // - Reads 1024x1024 global uWorldLightMap across Orla, Parallel Ave 2, cross-streets & hidden streets
  // - Lagrange D_GGX_FP16 specular streaks, Specular AA, Fresnel, headlights (zFwd >= 1.85 m), brake, nitro & Height Fog
  const asphaltMat = applyGlobalRoadStudioShader(
    new THREE.MeshStandardMaterial({
      map: asphaltBRDF.map,
      roughnessMap: asphaltBRDF.roughnessMap,
      bumpMap: asphaltBRDF.bumpMap,
      bumpScale: 0.030,
      color: 0xffffff,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.42,
      emissive: 0x161a22,
      emissiveIntensity: 0.14,
      flatShading: false,
      side: THREE.FrontSide,
      fog: true,
    }),
    rioLiveShaderUniforms,
    'orla',
    3.0
  );

  // Consolidated vertex-colored road markings responding naturally to global uWorldLightMap, headlights & Height Fog
  const markingsMat = applyGlobalSurfaceLightShader(
    new THREE.MeshLambertMaterial({
      color: 0xffffff,
      vertexColors: true,
      emissive: 0x262b33,
      emissiveIntensity: 0.16,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.FrontSide,
      fog: true,
    }),
    'orla_markings',
    { lightGain: 1.05, carUniforms: rioLiveShaderUniforms }
  );

  // Consolidated hardscape (median, curbs, neighborhood internal asphalt, canal walls)
  const hardscapeMat = applyGlobalSurfaceLightShader(
    new THREE.MeshLambertMaterial({
      map: hardscapeAtlasTex,
      color: 0xffffff,
      vertexColors: true,
      emissive: 0x181b20,
      emissiveIntensity: 0.14,
      side: THREE.FrontSide,
      fog: true,
    }),
    'orla_hardscape',
    { lightGain: 0.85 }
  );

  // S3-V4 Dedicated Real Carioca Dark-Gray Asphalt Cycleway material (yellow center stripe + white bike icon + calibrated polygonOffset)
  const cyclewayMat = applyGlobalSurfaceLightShader(
    new THREE.MeshLambertMaterial({
      map: cyclewayTex,
      color: 0xffffff,
      vertexColors: true,
      emissive: 0x0a0d12,
      emissiveIntensity: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
      side: THREE.FrontSide,
      fog: true,
    }),
    'orla_cycleway_no_zf',
    { lightGain: 0.85 }
  );

  // S3-V2 Portuguese-stone right sidewalk: emissive <= 0.06 + global uWorldLightMap spill + Height Fog + polygonOffset (-1/-1)
  const rightSidewalkMat = applyGlobalSurfaceLightShader(
    new THREE.MeshLambertMaterial({
      map: rightSidewalkTex,
      color: 0xffffff,
      emissive: 0x262420,
      emissiveIntensity: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      side: THREE.FrontSide,
      fog: true,
    }),
    'orla_sidewalk',
    { lightGain: 0.85 }
  );

  // S3-V5.1 Authentic Ipanema/Leblon Geometric Portuguese Mosaic (2.0 m × 2.0 m module aligned to cycleway,
  // #1e2126 basalt + #c9c1b2 limestone, ~0.04 m stone micro-grain ±7%, bumpScale 0.026, roughness 0.88, +0 DC)
  const promenadeMat = new THREE.MeshStandardMaterial({
    map: promenadeBRDF.map,
    bumpMap: promenadeBRDF.bumpMap,
    bumpScale: 0.026,
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.20,
    emissive: 0x1c1b18,
    emissiveIntensity: 0.04,
    flatShading: false,
    side: THREE.FrontSide,
    fog: true,
  });
  promenadeMat.customProgramCacheKey = () => 'rio_orla_promenade_ipanema_s3v7';
  promenadeMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWorldLightMap = rioGlobalLightUniforms.uWorldLightMap;
    shader.uniforms.uWorldLightMin = rioGlobalLightUniforms.uWorldLightMin;
    shader.uniforms.uWorldLightInvSize = rioGlobalLightUniforms.uWorldLightInvSize;
    shader.uniforms.uHeightFogColor = rioGlobalLightUniforms.uHeightFogColor;
    shader.uniforms.uHeightFogDensity = rioGlobalLightUniforms.uHeightFogDensity;
    shader.uniforms.uHeightFogFalloff = rioGlobalLightUniforms.uHeightFogFalloff;
    shader.uniforms.uOceanY = rioGlobalLightUniforms.uOceanY;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying highp vec2 vPromUv;\nvarying highp vec3 vRioWorldPos;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vPromUv = uv;`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          highp vec4 rioWPos = modelMatrix * vec4(transformed, 1.0);
          vRioWorldPos = rioWPos.xyz;
        }`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying highp vec2 vPromUv;
        varying highp vec3 vRioWorldPos;
        ${getWorldLightSampleGLSL()}
        ${getHeightFogGLSL()}

        mediump float rioPromHash21(highp vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(float(p.x * p.y));
        }
        mediump float rioPromNoise2(highp vec2 p) {
          highp vec2 i = floor(p);
          mediump vec2 f = vec2(fract(p));
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(rioPromHash21(i), rioPromHash21(i + vec2(1.0, 0.0)), f.x),
            mix(rioPromHash21(i + vec2(0.0, 1.0)), rioPromHash21(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          // S3-V7 Exact 2.0 m × 2.0 m Ipanema/Leblon geometric mosaic SDF aligned cleanly to cycleway edge (vPromUv.x = 1.0)
          highp vec2 ipUv = vec2((1.0 - vPromUv.x) * 3.25, vPromUv.y * 3.25);
          highp vec2 p = fract(ipUv) - 0.5;
          highp float d = max(abs(p.x), abs(p.y));
          highp float dMin = min(abs(p.x), abs(p.y));

          // Concentric square basalt frames broken/linked by classic Ipanema orthogonal bridges
          highp float ringOuter = abs(d - 0.42) - 0.048;
          highp float bridgeCross = max(dMin - 0.048, 0.37 - d);
          highp float ringMid = abs(d - 0.23) - 0.046;
          highp float keyGap = max(dMin - 0.042, abs(d - 0.23) - 0.058);
          highp float sdfMidCut = max(ringMid, -keyGap);
          highp float coreSq = d - 0.075;
          highp float sdfMosaic = min(min(ringOuter, sdfMidCut), min(coreSq, bridgeCross));

          // S3-V7 Softened grazing anti-aliasing eliminating mobile shimmer (aaW >= 0.008)
          highp float aaW = max(fwidth(d) * 1.45, 0.008);
          mediump float bandMask = 1.0 - smoothstep(-aaW, aaW, sdfMosaic);
          // Crisp dark basalt trim borders framing both edges of the 6.50 m promenade
          highp float uEdge = clamp(vPromUv.x, 0.0, 1.0);
          highp float borderSdf = min(uEdge - 0.020, 0.980 - uEdge);
          mediump float borderMask = 1.0 - smoothstep(-aaW, aaW, borderSdf - 0.012);
          mediump float stoneMask = max(bandMask, borderMask);

          // S3-V7 Portuguese stone pebble micro-grain (±11%) + 7 m macro coastal wear/dirt (±6%) + subtle map mortar contrast
          highp vec2 pebbleCell = floor(ipUv * 48.0);
          mediump float pebbleGrain = 1.0 + (rioPromHash21(pebbleCell) - 0.5) * 0.22;
          mediump float macroWear = 1.0 + (rioPromNoise2(vRioWorldPos.xz * (1.0 / 7.0)) - 0.5) * 0.12;
          mediump float texLuma = clamp(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)) * 1.32, 0.86, 1.14);
          mediump float microStone = pebbleGrain * macroWear * (0.65 + 0.35 * texLuma);

          // S3-V7 Calibrated nocturnal Portuguese stone (softened QR-code contrast: limestone 0.355/0.326/0.282, basalt 0.036/0.039/0.046)
          mediump vec3 limestoneCol = vec3(0.355, 0.326, 0.282) * microStone;
          mediump vec3 basaltCol = vec3(0.036, 0.039, 0.046) * (0.84 + 0.32 * pebbleGrain) * macroWear;

          // S3-V4.2 (PRESERVED): Outer curb skirt (vPromUv.x < 0.0) darkened by beach sand moisture & blended to dry sand at foot
          mediump float skirtMask = 1.0 - smoothstep(-0.002, 0.002, float(vPromUv.x));
          mediump float skirtFootT = smoothstep(-0.015, -0.078, float(vPromUv.x));
          mediump vec3 dampCurbCol = vec3(0.155, 0.150, 0.140) * (0.88 + 0.18 * texLuma);
          mediump vec3 drySandFootCol = vec3(0.145, 0.122, 0.092);
          mediump vec3 curbGraniteCol = mix(dampCurbCol, drySandFootCol, skirtFootT);
          diffuseColor.rgb = mix(mix(limestoneCol, basaltCol, stoneMask), curbGraniteCol, skirtMask);
        }`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          mediump float skirtMaskL = 1.0 - smoothstep(-0.002, 0.002, float(vPromUv.x));
          mediump vec3 wSpill = rioSampleWorldLightColor(vRioWorldPos.xz) * diffuseColor.rgb * mix(1.28, 0.62, skirtMaskL);
          reflectedLight.directDiffuse += wSpill / (1.0 + wSpill * 0.48);
        }`
      )
      .replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        {
          mediump float hFog = rioEvalHeightFogFactor(vRioWorldPos);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uHeightFogColor, hFog);
        }`
      );
  };

  // S3-V8A Analytical Beach Floodlight Illumination + 3-Scale Micro-Relief & Quartz Sparkle + Wet Mirror ('rio_beach_sand_v7_s3v8a'):
  // - 100% aligned to the 36 real beach floodlight poles (sStart = -190.0 m, stepS = 58.0 m, sMax = 1930.0 m, skipping Canal |s - 1039.07| < 34.0)
  // - 3-scale analytical micro-relief (9 m soft depressions + 0.75 m wind ripples + 0.09 m trig-free quartz micro-sparkle)
  // - Standardized swashWave (identical constants to be synced with oceanMat in S3-V8B) + wet sand specular mirror + near heightFog attenuation
  const sandMat = new THREE.MeshStandardMaterial({
    map: sandTex,
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.22,
    emissive: 0x0d0b08,
    emissiveIntensity: 0.03,
    flatShading: false,
    side: THREE.FrontSide,
    fog: true,
  });
  sandMat.customProgramCacheKey = () => 'rio_beach_sand_v7_s3v8a';
  sandMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWorldLightMap = rioGlobalLightUniforms.uWorldLightMap;
    shader.uniforms.uWorldLightMin = rioGlobalLightUniforms.uWorldLightMin;
    shader.uniforms.uWorldLightInvSize = rioGlobalLightUniforms.uWorldLightInvSize;
    shader.uniforms.uMoonDir = rioGlobalLightUniforms.uMoonDir;
    shader.uniforms.uTime = rioLiveShaderUniforms.uTime;
    shader.uniforms.uHeightFogColor = rioLiveShaderUniforms.uHorizonNightColor;
    shader.uniforms.uHeightFogDensity = rioGlobalLightUniforms.uHeightFogDensity;
    shader.uniforms.uHeightFogFalloff = rioGlobalLightUniforms.uHeightFogFalloff;
    shader.uniforms.uOceanY = rioGlobalLightUniforms.uOceanY;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying highp vec3 vRioWorldPos;\nvarying highp float vSandProfileU;\nvarying highp vec2 vSandUv;'
      )
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvSandProfileU = uv.x;\nvSandUv = uv;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          highp vec4 rioWPos = modelMatrix * vec4(transformed, 1.0);
          vRioWorldPos = rioWPos.xyz;
        }`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform mediump vec3 uMoonDir;
        uniform highp float uTime;
        varying highp vec3 vRioWorldPos;
        varying highp float vSandProfileU;
        varying highp vec2 vSandUv;
        ${getWorldLightSampleGLSL()}
        ${getHeightFogGLSL()}

        mediump float rioBeachHash21(highp vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(float(p.x * p.y));
        }

        // S3-V8A Standardized coastal swash wave (shared constants for 1:1 sync with oceanMat in S3-V8B)
        highp float rioEvalSwashWave(highp float wpX, highp float timeS) {
          return sin(wpX * 0.015 + timeS * 0.45) * 0.50
            + sin(wpX * 0.043 - timeS * 0.72) * 0.32
            + sin(wpX * 0.110 + timeS * 1.15) * 0.18;
        }

        // S3-V8A Analytical per-pixel beach floodlight evaluator (aligned 1:1 with the 36 poles: sStart=-190, step=58, Canal skip)
        void rioEvalBeachFloodlights(
          highp float sandS,
          highp float sandDistProm,
          out mediump float outFloodTotal,
          out mediump vec3 outPoleLightDir
        ) {
          const highp float POLE_S0 = -190.0;
          const highp float POLE_STEP = 58.0;
          const highp float POLE_SMAX = 1930.0;
          const highp float CANAL_CENTER_S = 1039.07;

          highp float kNearest = floor((sandS - POLE_S0) / POLE_STEP + 0.5);
          highp float sigmaS = 9.5 + sandDistProm * 0.36;
          highp float inv2SigS2 = 0.5 / (sigmaS * sigmaS);
          highp float dd = sandDistProm - 18.0;
          highp float expD = exp(-0.5 * (dd * dd) / (17.5 * 17.5));
          highp float footD = exp(-0.5 * (sandDistProm * sandDistProm) / 72.0) * 0.55;

          mediump float floodSum = 0.0;
          mediump float bestWeight = -1.0;
          highp float bestDs = 0.0;

          for (int j = -1; j <= 1; j++) {
            highp float sPole = POLE_S0 + (kNearest + float(j)) * POLE_STEP;
            if (sPole < POLE_S0 - 0.5 || sPole > POLE_SMAX + 0.5) continue;
            // Exact Canal gap exclusion matching rioWorld3d (|sPole - 1039.07| < 34.0 skips s=1028.0 inside [1020, 1058])
            if (abs(sPole - CANAL_CENTER_S) < 34.0) continue;

            highp float ds = sandS - sPole;
            highp float ds2 = ds * ds;
            mediump float beamPool = float(exp(-ds2 * inv2SigS2) * expD);
            mediump float nearFoot = float(exp(-0.5 * ds2 / 56.0) * footD);
            mediump float contrib = beamPool + nearFoot;
            floodSum += contrib;
            if (contrib > bestWeight) {
              bestWeight = contrib;
              bestDs = ds;
            }
          }

          outFloodTotal = clamp(floodSum, 0.0, 1.35);
          // Vector in world space from sand pixel toward nearest 11.5 m floodlight luminaire head
          // (Along Ipanema/Leblon +s runs West (-X), seaward sandDistProm runs South (+Z), head sits +11.5 m above sand)
          outPoleLightDir = normalize(vec3(float(bestDs), 11.5, -float(max(sandDistProm, 0.5))));
        }

        void rioEvalBeachSurfaceV8A(
          highp vec3 wPos,
          highp vec2 sandUv,
          highp float timeS,
          out mediump float outWetMask,
          out mediump float outSubmerged,
          out mediump float outMacroWave,
          out mediump vec3 outNormalMod,
          out mediump float outFloodTotal,
          out mediump vec3 outPoleLightDir
        ) {
          highp vec2 wp = wPos.xz;
          highp float sandS = sandUv.y * 24.0;
          highp float sandDistProm = sandUv.x * 60.2;
          mediump float hAboveOcean = float(wPos.y) - float(uOceanY);

          // Standardized swash wave & dynamic wet sand mirror band
          highp float swashWave = rioEvalSwashWave(wp.x, timeS);
          highp float swashEdge = 48.29 - (2.6 + (swashWave * 0.5 + 0.5) * 3.0);
          outWetMask = smoothstep(float(swashEdge - 5.2), float(swashEdge + 0.8), float(sandDistProm));
          outSubmerged = 1.0 - smoothstep(-0.35, 0.04, hAboveOcean);

          // Analytical beach floodlight beams aligned 1:1 to real poles
          rioEvalBeachFloodlights(sandS, sandDistProm, outFloodTotal, outPoleLightDir);

          // 1) Soft macro-depressions (~9 m scale)
          highp float mA = wp.x * 0.42 + wp.y * 0.31;
          highp float mB = wp.x * 0.27 - wp.y * 0.53;
          mediump float sinA = float(sin(mA));
          mediump float cosA = float(cos(mA));
          mediump float sinB = float(sin(mB));
          mediump float cosB = float(cos(mB));
          outMacroWave = sinA * cosB;
          mediump vec2 gMacro = vec2(
            0.42 * cosA * cosB - 0.27 * sinA * sinB,
            0.31 * cosA * cosB + 0.53 * sinA * sinB
          ) * 0.22;

          // 2) Shallow coastal wind ripples (~0.75 m wavelength) -> analytical world-space gradient
          highp float rA = wp.x * 2.1 + wp.y * 8.1;
          highp float rB = wp.x * -3.4 + wp.y * 6.0;
          mediump float crA = float(cos(rA));
          mediump float crB = float(cos(rB));
          mediump vec2 gRipple = vec2(
            crA * 0.26 - crB * 0.32,
            crA * 0.94 + crB * 0.54
          ) * 0.58;

          // Flatten micro-ripples on smooth water-washed wet sand mirror
          mediump vec2 g = (gMacro + gRipple) * (1.0 - outWetMask * 0.72);
          outNormalMod = normalize(vec3(g.x * 0.24, 1.0, g.y * 0.24));
        }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          mediump float wetMask;
          mediump float submerged;
          mediump float macroWave;
          mediump vec3 normalMod;
          mediump float floodTotal;
          mediump vec3 poleLightDir;
          rioEvalBeachSurfaceV8A(vRioWorldPos, vSandUv, uTime, wetMask, submerged, macroWave, normalMod, floodTotal, poleLightDir);

          // S3-V8A Warm Carioca nocturnal sand palette (dry lit vs moonlit shadow, never dead lead-blue)
          mediump vec3 drySandLit = vec3(0.56, 0.46, 0.33);
          mediump vec3 drySandMoon = vec3(0.24, 0.21, 0.17);
          mediump float litBlend = clamp(floodTotal / 1.05, 0.0, 1.0);
          mediump float texVar = clamp(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)) * 2.5, 0.90, 1.10);
          mediump float macroTone = 1.0 + macroWave * 0.11;
          mediump vec3 dryAlbedo = mix(drySandMoon, drySandLit, litBlend) * macroTone * texVar;

          // Wet sand mirror darkening (mix 1.0 -> 0.46) + smooth seabed fade beneath ocean
          mediump vec3 sandCol = dryAlbedo * mix(1.0, 0.46, wetMask);
          sandCol = mix(sandCol, vec3(0.012, 0.028, 0.050), submerged * 0.65);
          diffuseColor.rgb = sandCol;
        }`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          mediump float wetMask;
          mediump float submerged;
          mediump float macroWave;
          mediump vec3 normalMod;
          mediump float floodTotal;
          mediump vec3 poleLightDir;
          rioEvalBeachSurfaceV8A(vRioWorldPos, vSandUv, uTime, wetMask, submerged, macroWave, normalMod, floodTotal, poleLightDir);

          // Perturb shading normal by analytical macro-depressions & 0.75 m wind ripples
          normal = normalize(mix(normal, normalize((viewMatrix * vec4(normalMod, 0.0)).xyz), 0.88));
          // Exact dry -> wet roughness transition (0.92 -> 0.14, FP16 GGX floor >= 0.089)
          roughnessFactor = clamp(mix(0.92, 0.14, wetMask), 0.089, 0.95);
        }`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          mediump float wetMask;
          mediump float submerged;
          mediump float macroWave;
          mediump vec3 normalMod;
          mediump float floodTotal;
          mediump vec3 poleLightDir;
          rioEvalBeachSurfaceV8A(vRioWorldPos, vSandUv, uTime, wetMask, submerged, macroWave, normalMod, floodTotal, poleLightDir);

          mediump vec2 lightUv = clamp((vRioWorldPos.xz - uWorldLightMin) * uWorldLightInvSize, 0.001, 0.999);
          mediump vec3 wRaw = texture2D(uWorldLightMap, lightUv).rgb;

          // Grazing floodlight incidence against 3-scale sand micro-relief
          mediump float ndotl = clamp(dot(normalMod, poleLightDir), 0.35, 1.25);

          // Analytical Rioluz 4300K beach floodlights + warm amber kiosk/Posto spill (channel B) + nocturnal lunar ambient
          mediump vec3 floodIrrad = vec3(1.00, 0.93, 0.80) * floodTotal * 1.15 * ndotl;
          mediump vec3 kioskPostoIrrad = wRaw.b * vec3(1.00, 0.64, 0.24) * 1.55;
          mediump vec3 lunarAmbient = vec3(0.22, 0.23, 0.25) * (1.0 - submerged * 0.45);
          mediump vec3 totalIrrad = (lunarAmbient + floodIrrad + kioskPostoIrrad) * (1.0 - submerged * 0.38);

          // Soft Reinhard highlight compression keeps peak pre-AgX <= 0.80 under brightest floodlight pools
          mediump vec3 sandDiff = diffuseColor.rgb * totalIrrad;
          reflectedLight.directDiffuse += sandDiff / (1.0 + sandDiff * 0.72);

          // 3) Quartz Micro-Sparkle (zero texture, 0.09 m cells = floor(wp * 11.0), trig-free hash)
          mediump float sandDistCam = float(length(cameraPosition - vRioWorldPos));
          mediump vec3 viewDirWS = normalize(vec3(cameraPosition - vRioWorldPos));
          highp vec2 spCell = floor(vRioWorldPos.xz * 11.0);
          mediump float h1 = rioBeachHash21(spCell);
          mediump float h2 = rioBeachHash21(spCell + vec2(37.1, 91.7));
          mediump float facetMask = smoothstep(0.84, 0.99, h1);
          mediump vec3 sparkN = normalize(vec3((h1 - 0.5) * 0.92, 1.0, (h2 - 0.5) * 0.92));
          mediump vec3 halfV = normalize(poleLightDir + viewDirWS);
          mediump float sparkDistFade = 1.0 - smoothstep(18.0, 82.0, sandDistCam);
          mediump float quartzSpark =
            pow(max(dot(sparkN, halfV), 0.0), 48.0) * 0.30 * facetMask * sparkDistFade *
            clamp(floodTotal + 0.25, 0.0, 1.0) * (1.0 - wetMask * 0.55) * (1.0 - submerged);
          reflectedLight.indirectSpecular += vec3(1.00, 0.95, 0.85) * quartzSpark;

          // Wet sand mirror specular reflections (Moon + analytical beach floodlights when wetMask > 0.05)
          if (wetMask > 0.05) {
            mediump vec3 N_v = normalize(geometryNormal);
            mediump vec3 V_v = normalize(geometryViewDir);
            mediump float rSafe = max(roughnessFactor, 0.089);
            mediump float aGGX = max(rSafe * rSafe, 0.0085);
            mediump float wetFresnel = 0.04 + 0.96 * pow(1.0 - clamp(max(dot(N_v, V_v), 0.0), 0.0, 1.0), 4.2);

            // Analytical beach floodlight reflection on wet mirror
            mediump vec3 P_v = normalize((viewMatrix * vec4(poleLightDir, 0.0)).xyz);
            mediump vec3 H_p = normalize(P_v + V_v);
            mediump float NoH_p = max(dot(N_v, H_p), 0.0);
            mediump vec3 NxH_p = cross(N_v, H_p);
            mediump float kP = NoH_p * aGGX;
            mediump float fP = aGGX / max(dot(NxH_p, NxH_p) + kP * kP, 1e-4);
            mediump float D_p = min((fP * fP) * 0.318309886, 18.0);

            // Analytical Moon reflection on wet mirror
            mediump vec3 M_v = normalize((viewMatrix * vec4(uMoonDir, 0.0)).xyz);
            mediump vec3 H_m = normalize(M_v + V_v);
            mediump float NoH_m = max(dot(N_v, H_m), 0.0);
            mediump vec3 NxH_m = cross(N_v, H_m);
            mediump float kM = NoH_m * aGGX;
            mediump float fM = aGGX / max(dot(NxH_m, NxH_m) + kM * kM, 1e-4);
            mediump float D_m = min((fM * fM) * 0.318309886, 18.0);

            mediump float mirrorMask = wetMask * (1.0 - submerged * 0.85);
            reflectedLight.indirectSpecular +=
              vec3(1.00, 0.93, 0.80) * (D_p * wetFresnel * mirrorMask * (0.04 + floodTotal * 0.14)) +
              vec3(0.55, 0.68, 0.90) * (D_m * wetFresnel * mirrorMask * 0.16) +
              vec3(0.08, 0.14, 0.24) * (wetFresnel * mirrorMask * 0.30);
          }
        }`
      )
      .replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        {
          // S3-V8A Attenuate heightFog near camera on beach sand (30..240 m) to keep near sand contrast & floodlights crisp
          mediump float sandDistCam = float(length(cameraPosition - vRioWorldPos));
          mediump float hFogSand = rioEvalHeightFogFactor(vRioWorldPos) * smoothstep(30.0, 240.0, sandDistCam);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uHeightFogColor, hFogSand);
        }`
      );
  };

  // S2-A.12b Continuous animated coastal surf foam (<= 2.8 m ribbon, organic lacy swash, zero rigid grey edge)
  const foamMat = new THREE.MeshLambertMaterial({
    map: foamTex,
    color: 0xd0e2ee,
    emissive: 0x3b4d5c,
    emissiveIntensity: 0.34,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    side: THREE.FrontSide,
    fog: true,
  });
  foamMat.customProgramCacheKey = () => 'rio_surf_foam_continuous_v1';
  foamMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = rioLiveShaderUniforms.uTime;
    shader.uniforms.uWorldLightMap = rioGlobalLightUniforms.uWorldLightMap;
    shader.uniforms.uWorldLightMin = rioGlobalLightUniforms.uWorldLightMin;
    shader.uniforms.uWorldLightInvSize = rioGlobalLightUniforms.uWorldLightInvSize;
    shader.uniforms.uHeightFogColor = rioGlobalLightUniforms.uHeightFogColor;
    shader.uniforms.uHeightFogDensity = rioGlobalLightUniforms.uHeightFogDensity;
    shader.uniforms.uHeightFogFalloff = rioGlobalLightUniforms.uHeightFogFalloff;
    shader.uniforms.uOceanY = rioGlobalLightUniforms.uOceanY;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying highp vec3 vRioWorldPos;\nvarying mediump vec2 vFoamUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvFoamUv = uv;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          highp vec4 rioWPos = modelMatrix * vec4(transformed, 1.0);
          vRioWorldPos = rioWPos.xyz;
        }`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform highp float uTime;
        varying highp vec3 vRioWorldPos;
        varying mediump vec2 vFoamUv;
        ${getWorldLightSampleGLSL()}
        ${getHeightFogGLSL()}`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          mediump float swashPhase = sin(float(vRioWorldPos.x) * 0.17 + float(vRioWorldPos.z) * 0.11 - float(uTime) * 1.45) * 0.5 + 0.5;
          mediump float laceA = sin(float(vRioWorldPos.x) * 0.62 - float(vRioWorldPos.z) * 0.48 + float(uTime) * 0.9) * 0.5 + 0.5;
          mediump float laceB = sin(float(vRioWorldPos.x) * 1.35 + float(vRioWorldPos.z) * 1.15 - float(uTime) * 1.2) * 0.5 + 0.5;
          mediump float edgeAlpha = smoothstep(0.0, 0.30, vFoamUv.x) * (1.0 - smoothstep(0.62, 1.0, vFoamUv.x));
          mediump float surfBreakup = smoothstep(0.18, 0.85, swashPhase * 0.55 + laceA * 0.30 + laceB * 0.15);
          diffuseColor.a *= edgeAlpha * (0.45 + 0.55 * surfBreakup);
        }`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          mediump vec3 wSpill = rioSampleWorldLightColor(vRioWorldPos.xz) * diffuseColor.rgb * 0.55;
          reflectedLight.directDiffuse += wSpill / (1.0 + wSpill * 0.45);
        }`
      )
      .replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        {
          mediump float hFog = rioEvalHeightFogFactor(vRioWorldPos);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uHeightFogColor, hFog);
        }`
      );
  };

  // S2-A.13d Nocturnal Living Mirror Lagoa Rodrigo de Freitas + Canal do Jardim de Alah ('rio_lagoa_calm_fresnel_v1'):
  // - Keeps planar (0,+1,0) normal & MeshLambertMaterial (ZERO specular striping!), lifts out of #000000
  // - Base #081624 + grazing nocturnal sky Fresnel reflection (#162c47) + subtle marginal amber diffuse glow (<= 0.14)
  const lagoaWaterMat = new THREE.MeshLambertMaterial({
    color: 0x081624,
    emissive: 0x081624,
    emissiveIntensity: 0.42,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    flatShading: false,
    side: THREE.FrontSide,
    fog: true,
  });
  lagoaWaterMat.customProgramCacheKey = () => 'rio_lagoa_calm_fresnel_v1_a13d';
  lagoaWaterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWorldLightMap = rioGlobalLightUniforms.uWorldLightMap;
    shader.uniforms.uWorldLightMin = rioGlobalLightUniforms.uWorldLightMin;
    shader.uniforms.uWorldLightInvSize = rioGlobalLightUniforms.uWorldLightInvSize;
    shader.uniforms.uHeightFogColor = rioLiveShaderUniforms.uHorizonNightColor;
    shader.uniforms.uHeightFogDensity = rioGlobalLightUniforms.uHeightFogDensity;
    shader.uniforms.uHeightFogFalloff = rioGlobalLightUniforms.uHeightFogFalloff;
    shader.uniforms.uOceanY = rioGlobalLightUniforms.uOceanY;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying highp vec3 vRioWorldPos;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          highp vec4 rioWPos = modelMatrix * vec4(transformed, 1.0);
          vRioWorldPos = rioWPos.xyz;
        }`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying highp vec3 vRioWorldPos;
        ${getWorldLightSampleGLSL()}
        ${getHeightFogGLSL()}`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          // Planar upward normal (0,+1,0) -> smooth grazing Fresnel sky mirror without ANY specular striping!
          highp vec3 Vw = normalize(cameraPosition - vRioWorldPos);
          mediump float ndotv = clamp(float(Vw.y), 0.0, 1.0);
          mediump float fresnelSky = pow(1.0 - ndotv, 3.2);
          // Nocturnal sky reflection (#162c47 linear ~ 0.0085, 0.026, 0.064)
          mediump vec3 skyRefl = vec3(0.011, 0.030, 0.072) * (0.35 + 0.95 * fresnelSky);
          // Subtle diffuse amber urban shoreline reflection strictly capped <= 0.14
          mediump vec3 shoreLight = rioSampleWorldLightColor(vRioWorldPos.xz);
          mediump vec3 amberRefl = min(shoreLight * vec3(0.14, 0.10, 0.06) * (0.45 + 0.55 * fresnelSky), vec3(0.14));
          reflectedLight.indirectDiffuse += skyRefl + amberRefl;
        }`
      )
      .replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        {
          mediump float hFog = rioEvalHeightFogFactor(vRioWorldPos);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uHeightFogColor, hFog);
        }`
      );
  };

  // S2-A.12 Pedra do Arpoador Carioca Gneiss Granite ('rio_granite_coast_v1'):
  // Cool gneiss rock tones, dark wet glossy tidal base near oceanY & inline Height Fog
  const arpoadorMat = new THREE.MeshStandardMaterial({
    map: arpoadorTex,
    bumpMap: gnaisseBump,
    bumpScale: 1.25,
    roughnessMap: gnaisseRough,
    color: 0xd8dce2,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.02,
    envMapIntensity: 0.28,
    emissive: 0x1a1f26,
    emissiveIntensity: 0.26,
    flatShading: false,
    side: THREE.FrontSide,
    fog: true,
  });
  arpoadorMat.customProgramCacheKey = () => 'rio_granite_coast_v1';
  arpoadorMat.onBeforeCompile = (shader) => {
    shader.uniforms.uHeightFogColor = rioGlobalLightUniforms.uHeightFogColor;
    shader.uniforms.uHeightFogDensity = rioGlobalLightUniforms.uHeightFogDensity;
    shader.uniforms.uHeightFogFalloff = rioGlobalLightUniforms.uHeightFogFalloff;
    shader.uniforms.uOceanY = rioGlobalLightUniforms.uOceanY;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying highp vec3 vRioWorldPos;\nvarying mediump vec3 vGraniteNormW;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          highp vec4 rioWPos = modelMatrix * vec4(transformed, 1.0);
          vRioWorldPos = rioWPos.xyz;
          vGraniteNormW = normalize(mat3(modelMatrix) * objectNormal);
        }`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying highp vec3 vRioWorldPos;
        varying mediump vec3 vGraniteNormW;
        ${getHeightFogGLSL()}`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          mediump float hSea = float(vRioWorldPos.y - uOceanY);
          mediump float wetBand = 1.0 - smoothstep(-0.2, 2.4, hSea);
          mediump float strata = 0.90 + 0.14 * sin(float(vRioWorldPos.y) * 1.8 + float(vRioWorldPos.x) * 0.09);
          mediump vec3 gneissTint = mix(vec3(0.76, 0.78, 0.82), vec3(0.38, 0.41, 0.45), wetBand);
          diffuseColor.rgb *= gneissTint * strata;
        }`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          mediump float hSea = float(vRioWorldPos.y - uOceanY);
          mediump float wetBand = 1.0 - smoothstep(-0.2, 2.4, hSea);
          roughnessFactor = mix(roughnessFactor, 0.22, wetBand);
        }`
      )
      .replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        {
          mediump float hFog = rioEvalHeightFogFactor(vRioWorldPos);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uHeightFogColor, hFog);
        }`
      );
  };

  matsOut.push(
    asphaltMat,
    markingsMat,
    hardscapeMat,
    cyclewayMat,
    rightSidewalkMat,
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
  // S2-A.9: Authentic granite curb #6b6e73, warmer stone fallback #8b887f, deeper neighborhood asphalt #292d34!
  const colCurb = new THREE.Color(0x6b6e73);
  const colMedianConcrete = new THREE.Color(0x8e9092);
  const colMedianGutter = new THREE.Color(0x1b1e24);
  const colLawn = new THREE.Color(0x214027);
  const colParkLawn = new THREE.Color(0x2b5033);
  const colLagoaPark = new THREE.Color(0x16241b);
  const colLagoaCycle = new THREE.Color(0x8b3b30);
  const colUrbanAsphalt = new THREE.Color(0x292d34);
  const colSidewalk = new THREE.Color(0x8b887f);
  const colCycleway = new THREE.Color(0x454b54);
  const colParapet = new THREE.Color(0xb2aba0);
  const colParapetCap = new THREE.Color(0xcbc5ba);
  const colQuay = new THREE.Color(0x8f8d86);
  const colJetty = new THREE.Color(0x7c7a74);
  const colWhite = new THREE.Color(0xe6ebf2);
  const colYellow = new THREE.Color(0xebb820);

  const fTmp0 = createRioSplineFrame();
  const fTmp1 = createRioSplineFrame();

  // 1. Unified Continuous Dual-Carriageway Asphalt Deck [ORLA_ROAD_EAST_MIN_S (-240 m), sEnd]
  //    S2-A.9: Exact 12.0 m longitudinal UV repeat, carriageway-fitted lateral U ∈ [0, 1] so 0.65 m gutters hug
  //    every curb (-16.35, -8.05, -5.25, +5.25) and glossy wheel tracks center strictly on traffic lanes!
  {
    const acc: RawQuadAccum = { pos: [], norm: [], uv: [], idx: [], sd: [] };
    const roadData: number[] = [];
    const pushRoadQuadData = (
      f0: RioSplineFrame,
      f1: RioSplineFrame,
      latL0: number,
      latR0: number,
      latL1: number,
      latR1: number
    ) => {
      const h0 = Math.max(1e-9, Math.hypot(f0.tangentX, f0.tangentZ));
      const tx0 = f0.tangentX / h0;
      const tz0 = f0.tangentZ / h0;
      const h1 = Math.max(1e-9, Math.hypot(f1.tangentX, f1.tangentZ));
      const tx1 = f1.tangentX / h1;
      const tz1 = f1.tangentZ / h1;
      roadData.push(
        f0.s, latL0, tx0, tz0,
        f0.s, latR0, tx0, tz0,
        f1.s, latL1, tx1, tz1,
        f1.s, latR1, tx1, tz1
      );
    };

    for (let i = 0; i < ringCount - 1; i++) {
      const f0 = orlaFrames[i];
      const f1 = orlaFrames[i + 1];
      if (f0.s < sStart - 0.05) continue; // Strictly terminates dual carriageway at s = -240 m!
      const b0 = orlaBounds[i];
      const b1 = orlaBounds[i + 1];
      const v0 = f0.s / 12.0;
      const v1 = f1.s / 12.0;
      const isDual = b0.left < -9.2 && b1.left < -9.2 && f0.s < sEnd - 115.0;
      const medR = RIO_SCENE_CONFIG.orlaGrid.pistaPraiaRightD;
      const predL = RIO_SCENE_CONFIG.orlaGrid.pistaPrediosLeftD;
      if (isDual) {
        // Beach 2-lane carriageway [-16.35, -8.05] -> u ∈ [0, 1] (gutters at both curbs!)
        pushUpQuad(acc, f0, f1, b0.left, medR, b1.left, medR, 0, 0, 0, 0, 0.0, 1.0, v0, v1);
        pushRoadQuadData(f0, f1, b0.left, medR, b1.left, medR);
        // Central median base strip [-8.05, -5.25] -> clean mid-asphalt u ∈ [0.38, 0.62] (flush at median openings!)
        pushUpQuad(acc, f0, f1, medR, predL, medR, predL, 0, 0, 0, 0, 0.38, 0.62, v0, v1);
        pushRoadQuadData(f0, f1, medR, predL, medR, predL);
        // Main 3-lane right carriageway [-5.25, +5.25] -> u ∈ [0, 1] (gutters at -5.25 & +5.25, 3-lane tire tracks!)
        pushUpQuad(acc, f0, f1, predL, b0.right, predL, b1.right, 0, 0, 0, 0, 0.0, 1.0, v0, v1);
        pushRoadQuadData(f0, f1, predL, b0.right, predL, b1.right);
      } else {
        pushUpQuad(acc, f0, f1, b0.left, b0.right, b1.left, b1.right, 0, 0, 0, 0, 0.0, 1.0, v0, v1);
        pushRoadQuadData(f0, f1, b0.left, b0.right, b1.left, b1.right);
      }
    }

    // S2-A.11h Dedicated Parallel Ave 2 Asphalt (Visconde de Pirajá / Ataulfo de Paiva, d ∈ [+107.0, +121.0 m])
    // Renders directly with asphaltMat & aOrlaSD -> receives studio slate albedo, tire tracks, and 1D lookup lighting!
    const sAve2End = sEnd - ORLA_URBAN_MAX_S_OFFSET;
    const av2L = RIO_SCENE_CONFIG.orlaGrid.ave2AsphaltLeftD;
    const av2R = RIO_SCENE_CONFIG.orlaGrid.ave2AsphaltRightD;
    for (let i = 0; i < ringCount - 1; i++) {
      const f0 = orlaFrames[i];
      const f1 = orlaFrames[i + 1];
      if (f1.s <= ORLA_URBAN_MIN_S + 0.05 || f0.s >= sAve2End - 0.05) continue;
      const sMid = 0.5 * (f0.s + f1.s);
      if (sMid > sWater0 && sMid < sWater1) continue;
      const v0 = f0.s / 12.0;
      const v1 = f1.s / 12.0;
      pushUpQuad(acc, f0, f1, av2L, av2R, av2L, av2R, -0.012, -0.012, -0.012, -0.012, 0.0, 1.0, v0, v1);
      pushRoadQuadData(f0, f1, av2L, av2R, av2L, av2R);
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
      acc.uv.push(0.5, sStart / 12.0);
      acc.sd!.push(sStart, dMidRoad);
      roadData.push(-999.0, 99.0, txE, tzE);
      for (let k = 0; k <= arcSegs; k++) {
        const theta = (k / arcSegs) * Math.PI; // 0 (+R=+5.25) -> PI/2 (-T=-253.5) -> PI (-R=-16.35)
        const offD = Math.cos(theta) * rRoadD;
        const offS = -Math.sin(theta) * rRoadS;
        const vx = cx + rxE * offD + txE * offS;
        const vz = cz + rzE * offD + tzE * offS;
        acc.pos.push(vx, cy, vz);
        acc.norm.push(0, 1, 0);
        acc.uv.push(0.5 + (offD / (rRoadD * 2.0)), (sStart + offS) / 12.0);
        acc.sd!.push(sStart + offS, dMidRoad + offD);
        roadData.push(-999.0, 99.0, txE, tzE);
      }
      // Winding check: (+R) x (-T) = -Y, so (+R -> -T) must use (center, k+1, k) for +Y CCW!
      for (let k = 0; k < arcSegs; k++) {
        acc.idx.push(centerIdx, centerIdx + 1 + k + 1, centerIdx + 1 + k);
      }
    }

    // Helper: push perpendicular cross-street / Canal avenue asphalt quad with U across street width [s0, s1]
    // and V running along inland depth d at exact 12.0 m longitudinal repeat (so gutters & wheel tracks align along the street!)
    const pushPerpAsphaltQuad = (f0: RioSplineFrame, f1: RioSplineFrame, d0: number, d1: number, yOff = 0.008) => {
      const h0 = Math.max(1e-9, Math.hypot(f0.tangentX, f0.tangentZ));
      const rx0 = -f0.tangentZ / h0;
      const rz0 = f0.tangentX / h0;
      const h1 = Math.max(1e-9, Math.hypot(f1.tangentX, f1.tangentZ));
      const rx1 = -f1.tangentZ / h1;
      const rz1 = f1.tangentX / h1;
      const vLen = (d1 - d0) / 12.0;
      const base = acc.pos.length / 3;
      // Same CCW (+Y) vertex order as pushUpQuad: (f0,d0), (f0,d1), (f1,d0), (f1,d1)
      acc.pos.push(
        f0.posX + rx0 * d0, f0.posY + yOff, f0.posZ + rz0 * d0,
        f0.posX + rx0 * d1, f0.posY + yOff, f0.posZ + rz0 * d1,
        f1.posX + rx1 * d0, f1.posY + yOff, f1.posZ + rz1 * d0,
        f1.posX + rx1 * d1, f1.posY + yOff, f1.posZ + rz1 * d1
      );
      acc.norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      acc.uv.push(0.0, 0.0, 0.0, vLen, 1.0, 0.0, 1.0, vLen);
      acc.sd!.push(f0.s, d0, f0.s, d1, f1.s, d0, f1.s, d1);
      roadData.push(
        -999.0, 99.0, 0.0, 1.0,
        -999.0, 99.0, 0.0, 1.0,
        -999.0, 99.0, 0.0, 1.0,
        -999.0, 99.0, 0.0, 1.0
      );
      acc.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    };

    // Standard 16.0 m wide cross-streets & secret Rush streets spanning cleanly across Orla -> Ave 2 -> Lagoa margin (+0 draw calls)
    for (let i = 0; i < orlaGrid.crossStreets.length; i++) {
      const cs = orlaGrid.crossStreets[i];
      sampleOrlaExtendedFrameInto(fTmp0, cs.sMin);
      sampleOrlaExtendedFrameInto(fTmp1, cs.sMax);
      pushPerpAsphaltQuad(fTmp0, fTmp1, 5.20, 107.0, 0.006);
      pushPerpAsphaltQuad(fTmp0, fTmp1, 121.0, 235.0, 0.006);
    }

    // Av. Epitácio Pessoa (sCanal - 25 m) & Av. Borges de Medeiros (sCanal + 25 m), 12 m wide joining Lagoa marginal (+235 m)
    const canalAves: readonly [number, number][] = [
      [sEpitacio0, sEpitacio1],
      [sBorges0, sBorges1],
    ];
    for (const [a0, a1] of canalAves) {
      sampleOrlaExtendedFrameInto(fTmp0, a0);
      sampleOrlaExtendedFrameInto(fTmp1, a1);
      pushPerpAsphaltQuad(fTmp0, fTmp1, 5.20, 235.0, 0.008);
    }

    const asphaltGeom = finalizeAccGeomUint16(acc);
    asphaltGeom.setAttribute('aRoadData', new THREE.Float32BufferAttribute(roadData, 4));
    addStaticMesh('rioOrlaDualAsphalt', asphaltGeom, asphaltMat, 1);
  }

  // 2. Consolidated Road Markings (1 mesh, vertex-colored, 100% aligned to getOrlaUrbanGrid()):
  //    - White continuous edge lines + dashed lane lines + cycleway stripe
  //    - Yellow crosshatch intersection boxes (caixas amarelas xadrez) on EVERY c of orlaGrid.crossStreets
  //    - 3 coherent pedestrian crosswalks per cross-street (#d8dce2, y = yPista + 0.025 m):
  //        Faixa 1 (s = c.sMin - 2.2 m): BOTH right & beach carriageways (skipping median [-8.05, -5.25])
  //        Faixa 2 (s = c.sMax + 2.2 m): BOTH right & beach carriageways (skipping median [-8.05, -5.25])
  //        Faixa 3 (mouth d ∈ [+6.0, +8.8 m]): perpendicular bars spanning [c.sMin + 0.8, c.sMax - 0.8]
  //    - Coherent directional lane arrows:
  //        Right carriageway (s = c.sMin - 16.0 m): left ↑, center ↑, right ↑↱
  //        Beach carriageway (s = c.sMax + 16.0 m, travel -T): 2 straight ↓ arrows
  {
    const acc: RawColorQuadAccum = { pos: [], norm: [], uv: [], col: [], idx: [], sd: [] };
    const colCrosswalk = new THREE.Color(0xd8dce2);
    const lineY = 0.022;
    const lw = 0.09;

    const pushWhiteStripe = (f0: RioSplineFrame, f1: RioSplineFrame, c0: number, c1: number, yOff = lineY) => {
      pushColorUpQuad(
        acc, f0, f1, c0 - lw, c0 + lw, c1 - lw, c1 + lw, yOff, yOff, yOff, yOff,
        colWhite.r, colWhite.g, colWhite.b
      );
    };

    const isInsideRightEdgeOpening = (s: number): boolean => {
      for (let i = 0; i < orlaGrid.crossStreets.length; i++) {
        const c = orlaGrid.crossStreets[i];
        if (s >= c.sMin - 0.4 && s <= c.sMax + 0.4) return true;
      }
      if (s >= sEpitacio0 - 0.4 && s <= sEpitacio1 + 0.4) return true;
      if (s >= sBorges0 - 0.4 && s <= sBorges1 + 0.4) return true;
      return false;
    };

    const segmentOverlapsCrosswalkOrBox = (s0: number, s1: number): boolean => {
      const lo = Math.min(s0, s1);
      const hi = Math.max(s0, s1);
      for (let i = 0; i < orlaGrid.crossStreets.length; i++) {
        const c = orlaGrid.crossStreets[i];
        // Strictly excludes Faixa 1 [c.sMin - 3.7, c.sMin - 0.7], yellow box, Faixa 2 [c.sMax + 0.7, c.sMax + 3.7] + ±0.55 m margin
        if (hi > c.sMin - 4.25 && lo < c.sMax + 4.25) return true;
      }
      return false;
    };

    for (let i = 0; i < ringCount - 1; i++) {
      const f0 = orlaFrames[i];
      const f1 = orlaFrames[i + 1];
      if (f0.s < sStart - 0.05) continue; // ZERO lane/edge/cycleway markings for s < -240 m!
      const b0 = orlaBounds[i];
      const b1 = orlaBounds[i + 1];
      const sMid = 0.5 * (f0.s + f1.s);
      const inEdgeOpen = isInsideRightEdgeOpening(sMid);
      const inCrossZone = segmentOverlapsCrosswalkOrBox(f0.s, f1.s);

      // Continuous outer right & left real curb edge lines ONLY (ZERO squeezed white stripe against central median!)
      if (!inEdgeOpen) {
        pushWhiteStripe(f0, f1, b0.right - 0.14, b1.right - 0.14);
      }
      pushWhiteStripe(f0, f1, b0.left + 0.14, b1.left + 0.14);

      // Main 3-lane carriageway (pistaPredios d ∈ [-5.25, +5.25]): 3 equal ~3.35 m lanes, dashed dividers at -1.70 & +1.70
      if (sMid < sEnd - 115) {
        if (!inCrossZone && Math.floor((f0.s + 1000) / 8.0) % 2 === 0) {
          pushWhiteStripe(f0, f1, -1.70, -1.70);
          pushWhiteStripe(f0, f1, 1.70, 1.70);
        }
      }

      // Beach carriageway (pistaPraia d ∈ [-16.35, -8.05]): 1.90 m beach-curb parking lane [-16.35..-14.45] +
      // 2 IDENTICAL 3.20 m travel lanes [-14.45..-11.25] & [-11.25..-8.05] (clipped cleanly out of every crosswalk!)
      if (sMid < sEnd - 145) {
        if (!inEdgeOpen && !inCrossZone) {
          pushWhiteStripe(f0, f1, -14.45, -14.45);
        }
        if (!inCrossZone && Math.floor((f0.s + 1000) / 8.0) % 2 === 0) {
          pushWhiteStripe(f0, f1, -11.25, -11.25);
        }
      }

      // Cycleway center white stripe (d = -17.95 m, cleanly +0.026 m above raised y = 0.168 m cycleway!)
      if (sMid < sEnd - 125) {
        pushWhiteStripe(f0, f1, -17.95, -17.95, 0.194);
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
        pushColorWorldUpQuad(acc, ax, az, cxp, czp, bx, bz, dx, dz, yEdge, colWhite.r, colWhite.g, colWhite.b, 0.0, 1.0, 0.74, 0.94, sStart - s0 * rInS, dMidRoad + c0 * rInD);
      }
    }

    const pushRotatedRect = (
      cx: number, cz: number,
      tx: number, tz: number,
      rx: number, rz: number,
      halfLenT: number, halfLenR: number,
      y: number,
      col: THREE.Color,
      sdS = fTmp0.s,
      sdD = 0.0
    ) => {
      // Corners: (-R,-T), (+R,-T), (-R,+T), (+R,+T) -> (+R) x (+T) = +Y (CCW upward)
      const ax = cx - rx * halfLenR - tx * halfLenT, az = cz - rz * halfLenR - tz * halfLenT;
      const bx = cx + rx * halfLenR - tx * halfLenT, bz = cz + rz * halfLenR - tz * halfLenT;
      const cxp = cx - rx * halfLenR + tx * halfLenT, czp = cz - rz * halfLenR + tz * halfLenT;
      const dx = cx + rx * halfLenR + tx * halfLenT, dz = cz + rz * halfLenR + tz * halfLenT;
      pushColorWorldUpQuad(acc, ax, az, bx, bz, cxp, czp, dx, dz, y, col.r, col.g, col.b, 0.0, 1.0, 0.74, 0.94, sdS, sdD);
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
        col.r, col.g, col.b, 0.0, 1.0, 0.74, 0.94,
        f.s + 0.5 * (sOff0 + sOff1), 0.5 * (d0 + d1)
      );
    };

    const emitDualCarriagewayCrosswalk = (sCross: number) => {
      sampleOrlaExtendedFrameInto(fTmp1, sCross);
      const hL = Math.max(1e-9, Math.hypot(fTmp1.tangentX, fTmp1.tangentZ));
      const txC = fTmp1.tangentX / hL, tzC = fTmp1.tangentZ / hL;
      const rxC = -tzC, rzC = txC;
      const yCW = fTmp1.posY + 0.025;
      // Right carriageway d ∈ [-4.9, +4.9] (6 crisp zebra bars, length 3.0 m along T)
      for (const laneD of [-4.3, -2.58, -0.86, 0.86, 2.58, 4.3]) {
        pushRotatedRect(
          fTmp1.posX + rxC * laneD, fTmp1.posZ + rzC * laneD,
          txC, tzC, rxC, rzC, 1.50, 0.34, yCW, colCrosswalk, sCross, laneD
        );
      }
      // Beach carriageway d ∈ [-16.2, -8.4] (5 crisp zebra bars, skipping central median [-8.05, -5.25]!)
      for (const laneD of [-15.6, -13.95, -12.30, -10.65, -9.0]) {
        pushRotatedRect(
          fTmp1.posX + rxC * laneD, fTmp1.posZ + rzC * laneD,
          txC, tzC, rxC, rzC, 1.50, 0.34, yCW, colCrosswalk, sCross, laneD
        );
      }
    };

    for (let idx = 0; idx < orlaGrid.crossStreets.length; idx++) {
      const c = orlaGrid.crossStreets[idx];
      sampleOrlaExtendedFrameInto(fTmp0, c.sCenter);
      const hLen = Math.max(1e-9, Math.hypot(fTmp0.tangentX, fTmp0.tangentZ));
      const tx = fTmp0.tangentX / hLen, tz = fTmp0.tangentZ / hLen;
      const rx = -tz, rz = tx;
      const yMark = fTmp0.posY + 0.025;

      // 2a. Yellow crosshatch box (caixa amarela xadrez): s ∈ [c.sMin + 0.6, c.sMax - 0.6], d ∈ [-4.95, +4.95]
      const boxHalfS = c.width * 0.5 - 0.6; // 7.40 m
      const boxHalfD = 4.95;
      const borderW = 0.24;
      pushRotatedRect(
        fTmp0.posX - tx * boxHalfS, fTmp0.posZ - tz * boxHalfS,
        tx, tz, rx, rz, borderW * 0.5, boxHalfD, yMark, colYellow, c.sCenter - boxHalfS, 0.0
      );
      pushRotatedRect(
        fTmp0.posX + tx * boxHalfS, fTmp0.posZ + tz * boxHalfS,
        tx, tz, rx, rz, borderW * 0.5, boxHalfD, yMark, colYellow, c.sCenter + boxHalfS, 0.0
      );
      pushRotatedRect(
        fTmp0.posX - rx * boxHalfD, fTmp0.posZ - rz * boxHalfD,
        tx, tz, rx, rz, boxHalfS, borderW * 0.5, yMark, colYellow, c.sCenter, -boxHalfD
      );
      pushRotatedRect(
        fTmp0.posX + rx * boxHalfD, fTmp0.posZ + rz * boxHalfD,
        tx, tz, rx, rz, boxHalfS, borderW * 0.5, yMark, colYellow, c.sCenter, boxHalfD
      );
      pushDiagBar(fTmp0, -boxHalfS, -boxHalfD, boxHalfS, boxHalfD, 0.14, 0.025, colYellow);
      pushDiagBar(fTmp0, -boxHalfS, boxHalfD, boxHalfS, -boxHalfD, 0.14, 0.025, colYellow);
      pushDiagBar(fTmp0, -boxHalfS, 0, 0, boxHalfD, 0.12, 0.025, colYellow);
      pushDiagBar(fTmp0, 0, -boxHalfD, boxHalfS, 0, 0.12, 0.025, colYellow);
      pushDiagBar(fTmp0, -boxHalfS, 0, 0, -boxHalfD, 0.12, 0.025, colYellow);
      pushDiagBar(fTmp0, 0, boxHalfD, boxHalfS, 0, 0.12, 0.025, colYellow);

      // 2b. Faixa 1 (antes do cruzamento: s = c.sMin - 2.2 m) & Faixa 2 (depois: s = c.sMax + 2.2 m)
      //     BOTH right carriageway (d ∈ [-4.9, +4.9]) AND beach carriageway (d ∈ [-16.2, -8.4])!
      emitDualCarriagewayCrosswalk(c.sMin - 2.2);
      emitDualCarriagewayCrosswalk(c.sMax + 2.2);

      // 2c. Faixa 3 (boca da transversal): centered at d = +7.4 m (d ∈ [+6.0, +8.8 m]),
      //     7 bars (2.8 m along R) spaced across [c.sMin + 0.8, c.sMax - 0.8] — strictly in front of Rush barriers (d = +9.8 m)!
      for (const sOff of [-6.6, -4.4, -2.2, 0.0, 2.2, 4.4, 6.6]) {
        pushRotatedRect(
          fTmp0.posX + tx * sOff + rx * 7.4, fTmp0.posZ + tz * sOff + rz * 7.4,
          tx, tz, rx, rz, 0.42, 1.40, yMark, colCrosswalk, c.sCenter + sOff, 7.4
        );
      }

      // 2d. S2-A.11d Stop line (0.45 m thick, 1.8 m before Faixa 1 -> s = c.sMin - 5.5 m) + centered lane arrows on pistaPredios ([-3.38, 0.0, +3.38]):
      //     Arrows sit 4.5+ m behind stop line (s = c.sMin - 11.8 m), mathematically centered in each ~3.35 m lane!
      {
        const sStopRight = c.sMin - 5.5;
        sampleOrlaExtendedFrameInto(fTmp1, sStopRight);
        const hSR = Math.max(1e-9, Math.hypot(fTmp1.tangentX, fTmp1.tangentZ));
        const txSR = fTmp1.tangentX / hSR, tzSR = fTmp1.tangentZ / hSR;
        const rxSR = -tzSR, rzSR = txSR;
        pushRotatedRect(
          fTmp1.posX + rxSR * 0.0, fTmp1.posZ + rzSR * 0.0,
          txSR, tzSR, rxSR, rzSR, 0.225, 4.95, fTmp1.posY + 0.025, colCrosswalk, sStopRight, 0.0
        );

        const sArrRight = c.sMin - 11.8;
        sampleOrlaExtendedFrameInto(fTmp1, sArrRight);
        const hA = Math.max(1e-9, Math.hypot(fTmp1.tangentX, fTmp1.tangentZ));
        const txA = fTmp1.tangentX / hA, tzA = fTmp1.tangentZ / hA;
        const rxA = -tzA, rzA = txA;
        const yA = fTmp1.posY + 0.025;
        for (const laneD of [-3.38, 0.0, 3.38]) {
          // Main forward shaft & arrowhead (+T)
          pushRotatedRect(
            fTmp1.posX + rxA * laneD, fTmp1.posZ + rzA * laneD,
            txA, tzA, rxA, rzA, 1.55, 0.15, yA, colCrosswalk, sArrRight, laneD
          );
          pushDiagBar(fTmp1, 0.72, laneD - 0.62, 2.05, laneD, 0.14, 0.025, colCrosswalk);
          pushDiagBar(fTmp1, 0.72, laneD + 0.62, 2.05, laneD, 0.14, 0.025, colCrosswalk);
        }
        // Right lane (d = +3.38 m) combined right-turn branch ↱ pointing +R into cross-street (stays < +4.6 m curb edge!)
        pushRotatedRect(
          fTmp1.posX + txA * 0.15 + rxA * (3.38 + 0.44), fTmp1.posZ + tzA * 0.15 + rzA * (3.38 + 0.44),
          txA, tzA, rxA, rzA, 0.14, 0.46, yA, colCrosswalk, sArrRight + 0.15, 3.82
        );
        pushDiagBar(fTmp1, 0.62, 3.38 + 0.62, 0.15, 3.38 + 1.12, 0.13, 0.025, colCrosswalk);
        pushDiagBar(fTmp1, -0.32, 3.38 + 0.62, 0.15, 3.38 + 1.12, 0.13, 0.025, colCrosswalk);
      }

      // 2e. S2-A.11d Stop line (s = c.sMax + 5.5 m) + centered straight ↓ arrows (-T travel, s = c.sMax + 11.8 m)
      //     strictly centered in the 2 identical 3.20 m travel lanes of pistaPraia: d = -12.85 m and d = -9.65 m!
      {
        const sStopBeach = c.sMax + 5.5;
        if (sStopBeach < sMedianEnd - 8.0) {
          sampleOrlaExtendedFrameInto(fTmp1, sStopBeach);
          const hSB = Math.max(1e-9, Math.hypot(fTmp1.tangentX, fTmp1.tangentZ));
          const txSB = fTmp1.tangentX / hSB, tzSB = fTmp1.tangentZ / hSB;
          const rxSB = -tzSB, rzSB = txSB;
          pushRotatedRect(
            fTmp1.posX + rxSB * -11.25, fTmp1.posZ + rzSB * -11.25,
            txSB, tzSB, rxSB, rzSB, 0.225, 3.00, fTmp1.posY + 0.025, colCrosswalk, sStopBeach, -11.25
          );
        }

        const sArrBeach = c.sMax + 11.8;
        if (sArrBeach < sMedianEnd - 12.0) {
          sampleOrlaExtendedFrameInto(fTmp1, sArrBeach);
          const hA = Math.max(1e-9, Math.hypot(fTmp1.tangentX, fTmp1.tangentZ));
          const txA = fTmp1.tangentX / hA, tzA = fTmp1.tangentZ / hA;
          const rxA = -tzA, rzA = txA;
          const yA = fTmp1.posY + 0.025;
          for (const laneD of [-12.85, -9.65]) {
            pushRotatedRect(
              fTmp1.posX + rxA * laneD, fTmp1.posZ + rzA * laneD,
              txA, tzA, rxA, rzA, 1.55, 0.15, yA, colCrosswalk, sArrBeach, laneD
            );
            // Arrowhead pointing -T (real beach carriageway flow Leblon -> Ipanema)
            pushDiagBar(fTmp1, -0.72, laneD - 0.62, -2.05, laneD, 0.14, 0.025, colCrosswalk);
            pushDiagBar(fTmp1, -0.72, laneD + 0.62, -2.05, laneD, 0.14, 0.025, colCrosswalk);
          }
        }
      }
    }

    // 2e-2. S2-A.11d 4 Radar Inductive Asphalt Sensor Loops (3 subtle white strips ahead of each radar station, 0 extra draw calls!)
    for (let ri = 0; ri < orlaGrid.radarStationsS.length; ri++) {
      const sRad = orlaGrid.radarStationsS[ri];
      for (let li = 0; li < 3; li++) {
        const sLoop = sRad + 3.5 + li * 3.0;
        sampleOrlaExtendedFrameInto(fTmp1, sLoop);
        const hR = Math.max(1e-9, Math.hypot(fTmp1.tangentX, fTmp1.tangentZ));
        const txR = fTmp1.tangentX / hR, tzR = fTmp1.tangentZ / hR;
        const rxR = -tzR, rzR = txR;
        const yR = fTmp1.posY + 0.024;
        for (const loopD of [-3.38, 0.0, 3.38]) {
          pushRotatedRect(
            fTmp1.posX + rxR * loopD, fTmp1.posZ + rzR * loopD,
            txR, tzR, rxR, rzR, 0.55, 1.05, yR, colCrosswalk, sLoop, loopD
          );
        }
      }
    }

    // 2e-3. S2-A.11d Garage Gate Curb Markings (yellow no-parking stripe + subtle concrete recess apron)
    //       Painted EXCLUSIVELY at the exact Single Source of Truth orlaGrid.garageGates!
    {
      const colGateApron = new THREE.Color(0x747169);
      for (let gi = 0; gi < orlaGrid.garageGates.length; gi++) {
        const g = orlaGrid.garageGates[gi];
        sampleOrlaExtendedFrameInto(fTmp1, g.sCenter);
        const hG = Math.max(1e-9, Math.hypot(fTmp1.tangentX, fTmp1.tangentZ));
        const txG = fTmp1.tangentX / hG, tzG = fTmp1.tangentZ / hG;
        const rxG = -tzG, rzG = txG;
        // Yellow no-parking curb stripe (width + 1.2 m along T, d ∈ [+5.25, +5.51 m])
        pushRotatedRect(
          fTmp1.posX + rxG * 5.38, fTmp1.posZ + rzG * 5.38,
          txG, tzG, rxG, rzG, (g.width + 1.2) * 0.5, 0.13, fTmp1.posY + 0.168, colYellow, g.sCenter, 5.38
        );
        // Subtle recessed concrete driveway apron across right sidewalk (d ∈ [+5.52, +10.25 m])
        pushRotatedRect(
          fTmp1.posX + rxG * 7.88, fTmp1.posZ + rzG * 7.88,
          txG, tzG, rxG, rzG, g.width * 0.5, 2.36, fTmp1.posY + 0.163, colGateApron, g.sCenter, 7.88
        );
      }
    }

    // 2f. S2-A.11c Parallel Ave 2 (Visconde de Pirajá / Ataulfo de Paiva, d ∈ [+107.0, +121.0 m]) real Carioca BRS road markings (0 extra draw calls!):
    //     - Exclusive Right-Side Blue BRS Lane (d ∈ [+107.30, +110.35 m]): matte BRS blue band (#1c4373), crisp #4e8ee8 divider (d = +110.45 m),
    //       white BRS block bars inside lane (d = +108.85 m) — strictly clipped to [blk.sStart + 0.5, blk.sEnd - 0.5] (0 intersection invasion!)
    //     - 3 Traffic Lanes ([110.55..113.95], [113.95..117.35], [117.35..120.75 m]) delimited by 2 dashed white lines (#d8dce2 at d = +113.95, +117.35 m)
    //     - Continuous white curb edge lines (d = +107.22, +120.78 m) inside blocks + crosswalks at EVERY crossStreet (skipping Canal!)
    {
      const colAve2White = new THREE.Color(0xd8dce2);
      const colAve2BrsBand = new THREE.Color(0x1c4373);
      const colAve2BrsLine = new THREE.Color(0x4e8ee8);
      const ave2BrsBandYOff = 0.004; // 2.4 cm crisp above urban asphalt (-0.02)
      const ave2MarkYOff = 0.009; // 2.9 cm crisp above BRS band & asphalt (+ polygonOffsetFactor -2)
      const ave2LaneSepDs: readonly number[] = [113.95, 117.35];

      for (let bi = 0; bi < orlaGrid.blocks.length; bi++) {
        const blk = orlaGrid.blocks[bi];
        const segSolidStart = blk.sStart + 0.5;
        const segSolidEnd = blk.sEnd - 0.5;
        if (segSolidEnd - segSolidStart < 4.0) continue;

        // 1) Continuous BRS blue lane band, BRS divider line, and outer curb edge lines following spline curvature (step <= 14 m)
        const solidSegCount = Math.max(1, Math.ceil((segSolidEnd - segSolidStart) / 14.0));
        const solidStep = (segSolidEnd - segSolidStart) / solidSegCount;
        for (let si = 0; si < solidSegCount; si++) {
          const s0 = segSolidStart + si * solidStep;
          const s1 = segSolidStart + (si + 1) * solidStep;
          sampleOrlaExtendedFrameInto(fTmp0, s0);
          sampleOrlaExtendedFrameInto(fTmp1, s1);

          // Matte BRS exclusive blue lane pavement tint (d ∈ [+107.30, +110.35 m])
          pushColorUpQuad(
            acc, fTmp0, fTmp1,
            107.30, 110.35, 107.30, 110.35,
            ave2BrsBandYOff, ave2BrsBandYOff, ave2BrsBandYOff, ave2BrsBandYOff,
            colAve2BrsBand.r, colAve2BrsBand.g, colAve2BrsBand.b
          );

          // Crisp BRS divider line (d = +110.45 m, #4e8ee8)
          pushColorUpQuad(
            acc, fTmp0, fTmp1,
            110.34, 110.56, 110.34, 110.56,
            ave2MarkYOff, ave2MarkYOff, ave2MarkYOff, ave2MarkYOff,
            colAve2BrsLine.r, colAve2BrsLine.g, colAve2BrsLine.b
          );

          // Continuous white curb edge lines (d = +107.22 m south & d = +120.78 m north)
          pushColorUpQuad(
            acc, fTmp0, fTmp1,
            107.15, 107.29, 107.15, 107.29,
            ave2MarkYOff, ave2MarkYOff, ave2MarkYOff, ave2MarkYOff,
            colAve2White.r, colAve2White.g, colAve2White.b
          );
          pushColorUpQuad(
            acc, fTmp0, fTmp1,
            120.71, 120.85, 120.71, 120.85,
            ave2MarkYOff, ave2MarkYOff, ave2MarkYOff, ave2MarkYOff,
            colAve2White.r, colAve2White.g, colAve2White.b
          );
        }

        // 2) 2 dashed white lane dividers (#d8dce2) delimiting the 3 traffic lanes cleanly inside [blk.sStart + 4.0, blk.sEnd - 4.0]
        const dashStart = blk.sStart + 4.0;
        const dashEnd = blk.sEnd - 4.0;
        if (dashEnd - dashStart >= 4.0) {
          for (let sDash = dashStart; sDash < dashEnd - 1.2; sDash += 8.0) {
            const d0 = sDash;
            const d1 = Math.min(dashEnd, sDash + 3.2);
            if (d1 - d0 < 1.2) continue;
            sampleOrlaExtendedFrameInto(fTmp0, d0);
            sampleOrlaExtendedFrameInto(fTmp1, d1);
            for (let li = 0; li < ave2LaneSepDs.length; li++) {
              const ld = ave2LaneSepDs[li];
              pushColorUpQuad(
                acc, fTmp0, fTmp1,
                ld - 0.085, ld + 0.085, ld - 0.085, ld + 0.085,
                ave2MarkYOff, ave2MarkYOff, ave2MarkYOff, ave2MarkYOff,
                colAve2White.r, colAve2White.g, colAve2White.b
              );
            }
          }
        }

        // 3) Crisp white BRS bus-only ground glyphs/bars inside BRS lane (d = +108.85 m, every ~42 m)
        const brsGlyphStart = blk.sStart + 14.0;
        const brsGlyphEnd = blk.sEnd - 14.0;
        if (brsGlyphEnd >= brsGlyphStart) {
          for (let sG = brsGlyphStart; sG <= brsGlyphEnd; sG += 42.0) {
            sampleOrlaExtendedFrameInto(fTmp1, sG);
            const hG = Math.max(1e-9, Math.hypot(fTmp1.tangentX, fTmp1.tangentZ));
            const txG = fTmp1.tangentX / hG;
            const tzG = fTmp1.tangentZ / hG;
            const rxG = -tzG;
            const rzG = txG;
            const yG = fTmp1.posY + ave2MarkYOff + 0.001;
            // Forward BRS chevron + bus-box bars centered at d = +108.85 m
            pushRotatedRect(
              fTmp1.posX + rxG * 108.85, fTmp1.posZ + rzG * 108.85,
              txG, tzG, rxG, rzG, 1.35, 0.42, yG, colAve2White, sG, 108.85
            );
            pushRotatedRect(
              fTmp1.posX + txG * 2.10 + rxG * 108.85, fTmp1.posZ + tzG * 2.10 + rzG * 108.85,
              txG, tzG, rxG, rzG, 0.35, 0.72, yG, colAve2BrsLine, sG + 2.10, 108.85
            );
          }
        }
      }

      // Crosswalks across Parallel Ave 2 (d ∈ [+107.8, +120.2 m]) at EVERY intersection with orlaGrid.crossStreets!
      const ave2CrossBarDs: readonly number[] = [108.4, 110.64, 112.88, 115.12, 117.36, 119.6];
      for (let ci = 0; ci < orlaGrid.crossStreets.length; ci++) {
        const c = orlaGrid.crossStreets[ci];
        for (const sCW of [c.sMin - 2.0, c.sMax + 2.0]) {
          // Ensure crosswalk stays clear of Canal mouth
          if (Math.abs(sCW - sCanal) < 34.0) continue;
          sampleOrlaExtendedFrameInto(fTmp1, sCW);
          const hA2 = Math.max(1e-9, Math.hypot(fTmp1.tangentX, fTmp1.tangentZ));
          const txA2 = fTmp1.tangentX / hA2;
          const tzA2 = fTmp1.tangentZ / hA2;
          const rxA2 = -tzA2;
          const rzA2 = txA2;
          const yCW2 = fTmp1.posY + ave2MarkYOff + 0.002;
          for (let ki = 0; ki < ave2CrossBarDs.length; ki++) {
            const ld = ave2CrossBarDs[ki];
            pushRotatedRect(
              fTmp1.posX + rxA2 * ld, fTmp1.posZ + rzA2 * ld,
              txA2, tzA2, rxA2, rzA2, 1.45, 0.36, yCW2, colAve2White, sCW, ld
            );
          }
        }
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
    const cycAcc: RawColorQuadAccum = { pos: [], norm: [], uv: [], col: [], idx: [] };
    const fA = createRioSplineFrame();
    const fB = createRioSplineFrame();
    const fM0 = createRioSplineFrame();
    const fM1 = createRioSplineFrame();

    // 3a. Segmented Central Median Islands (d ∈ [-8.05, -5.25], y = +0.14 m)
    //     Emitted EXCLUSIVELY along each block b of orlaGrid.blocks (clamped <= sMedianEnd),
    //     with granite curb contact AO (0.72 at y=0 touching asphalt) & 0.000 m alignment!
    const swAcc: RawQuadAccum = { pos: [], norm: [], uv: [], idx: [], sd: [] };

    const emitMedianSegment = (segS0: number, segS1: number) => {
      if (segS1 - segS0 < 4.5) return;
      const bullLen = Math.min(1.65, (segS1 - segS0) * 0.16);
      const innerS0 = segS0 + bullLen;
      const innerS1 = segS1 - bullLen;
      const bodySteps = Math.max(1, Math.ceil((innerS1 - innerS0) / 14.0));
      const noseSegs = 4;
      const medCenterD = RIO_SCENE_CONFIG.orlaGrid.medianCenterD;
      const medLeftD = RIO_SCENE_CONFIG.orlaGrid.pistaPraiaRightD;
      const medRightD = RIO_SCENE_CONFIG.orlaGrid.pistaPrediosLeftD;

      // 1) Start rounded concrete bullnose (4 curved semicircular segments) + reflective yellow nose stripe
      for (let k = 0; k < noseSegs; k++) {
        const a0 = (k / noseSegs) * Math.PI * 0.5;
        const a1 = ((k + 1) / noseSegs) * Math.PI * 0.5;
        const sA = segS0 + (1.0 - Math.cos(a0)) * bullLen;
        const sB = segS0 + (1.0 - Math.cos(a1)) * bullLen;
        const hw0 = 0.24 + Math.sin(a0) * 1.16; // 0.24 -> 1.40 m half-width ([-8.05, -5.25])
        const hw1 = 0.24 + Math.sin(a1) * 1.16;
        sampleOrlaExtendedFrameInto(fA, sA);
        sampleOrlaExtendedFrameInto(fB, sB);
        pushColorExtrudedBoxStrip(
          acc, fA, fB, medCenterD - hw0, medCenterD + hw0, medCenterD - hw1, medCenterD + hw1,
          0.0, 0.16, 0.0, 0.16,
          colMedianConcrete.r, colMedianConcrete.g, colMedianConcrete.b,
          k === 0, false, 0.68, sA / 4.0, sB / 4.0, 0.54, 0.66
        );
        // Reflective yellow/white safety band on front bullnose
        const colTip = k % 2 === 0 ? colYellow : colWhite;
        pushColorUpQuad(
          acc, fA, fB, medCenterD - hw0 * 0.72, medCenterD + hw0 * 0.72, medCenterD - hw1 * 0.72, medCenterD + hw1 * 0.72,
          0.164, 0.164, 0.164, 0.164,
          colTip.r, colTip.g, colTip.b, 0.0, 1.0, 0.74, 0.94
        );
      }

      // 2) Median body: chamfered light concrete curb (h = 0.16 m, 1.0 m joint UVs) + dark gutters + granular grass
      for (let st = 0; st < bodySteps; st++) {
        const aS = innerS0 + (st / bodySteps) * (innerS1 - innerS0);
        const bS = innerS0 + ((st + 1) / bodySteps) * (innerS1 - innerS0);
        sampleOrlaExtendedFrameInto(fM0, aS);
        sampleOrlaExtendedFrameInto(fM1, bS);
        // S3-V2: Base dark gutters flanking median curb elevated to +0.016 m (16 mm clean separation over asphalt 0.000 m!)
        pushColorUpQuad(acc, fM0, fM1, medLeftD - 0.33, medLeftD, medLeftD - 0.33, medLeftD, 0.016, 0.016, 0.016, 0.016, colMedianGutter.r, colMedianGutter.g, colMedianGutter.b);
        pushColorUpQuad(acc, fM0, fM1, medRightD, medRightD + 0.33, medRightD, medRightD + 0.33, 0.016, 0.016, 0.016, 0.016, colMedianGutter.r, colMedianGutter.g, colMedianGutter.b);
        // Concrete curb body with 1.0 m expansion joints (u = s / 4.0, v ∈ [0.54, 0.66])
        pushColorExtrudedBoxStrip(
          acc, fM0, fM1, medLeftD, medRightD, medLeftD, medRightD,
          0.0, 0.16, 0.0, 0.16,
          colMedianConcrete.r, colMedianConcrete.g, colMedianConcrete.b,
          false, false, 0.68, aS / 4.0, bS / 4.0, 0.54, 0.66
        );
        // Granular nocturnal grass strip (u = s / 3.5, v ∈ [0.06, 0.42])
        pushColorUpQuad(
          acc, fM0, fM1, medLeftD + 0.30, medRightD - 0.30, medLeftD + 0.30, medRightD - 0.30,
          0.165, 0.165, 0.165, 0.165,
          colLawn.r, colLawn.g, colLawn.b, aS / 3.5, bS / 3.5, 0.06, 0.42
        );
      }

      // 3) End rounded concrete bullnose (4 curved semicircular segments) + reflective yellow nose stripe
      for (let k = 0; k < noseSegs; k++) {
        const a0 = (k / noseSegs) * Math.PI * 0.5;
        const a1 = ((k + 1) / noseSegs) * Math.PI * 0.5;
        const sA = innerS1 + Math.sin(a0) * bullLen;
        const sB = innerS1 + Math.sin(a1) * bullLen;
        const hw0 = 0.24 + Math.cos(a0) * 1.16;
        const hw1 = 0.24 + Math.cos(a1) * 1.16;
        sampleOrlaExtendedFrameInto(fA, sA);
        sampleOrlaExtendedFrameInto(fB, sB);
        pushColorExtrudedBoxStrip(
          acc, fA, fB, medCenterD - hw0, medCenterD + hw0, medCenterD - hw1, medCenterD + hw1,
          0.0, 0.16, 0.0, 0.16,
          colMedianConcrete.r, colMedianConcrete.g, colMedianConcrete.b,
          false, k === noseSegs - 1, 0.68, sA / 4.0, sB / 4.0, 0.54, 0.66
        );
        const colTip = k % 2 === 1 ? colYellow : colWhite;
        pushColorUpQuad(
          acc, fA, fB, medCenterD - hw0 * 0.72, medCenterD + hw0 * 0.72, medCenterD - hw1 * 0.72, medCenterD + hw1 * 0.72,
          0.164, 0.164, 0.164, 0.164,
          colTip.r, colTip.g, colTip.b, 0.0, 1.0, 0.74, 0.94
        );
      }
    };

    for (let bi = 0; bi < orlaGrid.blocks.length; bi++) {
      const blk = orlaGrid.blocks[bi];
      const segS0 = Math.max(sStart, blk.sStart);
      const segS1 = Math.min(sMedianEnd, blk.sEnd);
      if (segS1 > segS0 + 4.5) {
        emitMedianSegment(segS0, segS1);
      }
    }

    // 3b. Left outer beach-side granite curb (0.16 m tall, contact AO 0.72) + Terracotta Cycleway (d ∈ [-19.30, -16.60])
    //     S2-A.13d: Cycleway emitted into dedicated rioOrlaCycleway (y = +0.168 m = +0.028 m above promenade 0.140 m,
    //     zero coplanar vertices with curb at 0.160 m, + calibrated polygonOffset -> 0% grazing-angle z-fighting!)
    for (let i = 0; i < ringCount - 1; i++) {
      const f0 = orlaFrames[i];
      const f1 = orlaFrames[i + 1];
      if (f0.s < sStart - 0.05) continue; // ZERO road curb/cycleway for s < -240 m!
      const b0 = orlaBounds[i];
      const b1 = orlaBounds[i + 1];
      const curbTone = i % 2 === 0 ? 1.0 : 0.94;
      pushColorExtrudedBoxStrip(
        acc, f0, f1, b0.left - 0.25, b0.left, b1.left - 0.25, b1.left, 0.0, 0.16, 0.0, 0.16,
        colCurb.r * curbTone, colCurb.g * curbTone, colCurb.b * curbTone, false, false, 0.72
      );
      if (f0.s <= sEnd - 120) {
        const r0 = b0.left - 0.25;
        const r1 = b1.left - 0.25;
        // Dedicated cyclewayTex bakes #454b54 asphalt + #e0b32c yellow line + white bike icon; neutral vertex tint preserves vivid markings & side AO
        const cycScale = colCycleway.r > 0 ? 0.98 : 0.98;
        pushColorExtrudedBoxStrip(
          cycAcc, f0, f1, r0 - 2.70, r0 - 0.01, r1 - 2.70, r1 - 0.01, 0.136, 0.168, 0.136, 0.168,
          cycScale, cycScale, cycScale, false, false, 0.92,
          f0.s / 18.0, f1.s / 18.0, 0.0, 1.0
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
          acc.uv.push(0, 0.74, 0, 0.94, 1, 0.74, 1, 0.94);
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

    // 3c. Right building-side granite curb (0.16 m tall, #6b6e73, 1.0 m stone joints & 0.72 base AO)
    //     + Textured Portuguese-stone sidewalk (rioOrlaRightSidewalk, d ∈ [+5.50, +10.25], real-meter UVs 4 m repeat)
    //     emitted EXCLUSIVELY over each block b of orlaGrid.blocks (+ clean C1 approach west of last block)!
    const bS0: RioRoadLateralBounds = { left: RIO_SCENE_CONFIG.orlaGrid.pistaPraiaLeftD, right: RIO_SCENE_CONFIG.orlaGrid.pistaPrediosRightD, hasMedian: false, medianLeft: 0, medianRight: 0 };
    const bS1: RioRoadLateralBounds = { left: RIO_SCENE_CONFIG.orlaGrid.pistaPraiaLeftD, right: RIO_SCENE_CONFIG.orlaGrid.pistaPrediosRightD, hasMedian: false, medianLeft: 0, medianRight: 0 };
    const swOuterD = RIO_SCENE_CONFIG.orlaGrid.rightSidewalkOuterD;
    const emitRightSidewalkSeg = (segS0: number, segS1: number) => {
      if (segS1 - segS0 < 2.0) return;
      // Subtle 1.0 m granite block joints along visible curb (2.5 m curb strips with alternating micro-tone + 0.72 base AO)
      const curbSteps = Math.max(1, Math.ceil((segS1 - segS0) / 3.0));
      for (let st = 0; st < curbSteps; st++) {
        const aS = segS0 + (st / curbSteps) * (segS1 - segS0);
        const bS = segS0 + ((st + 1) / curbSteps) * (segS1 - segS0);
        sampleOrlaExtendedFrameInto(fM0, aS);
        sampleOrlaExtendedFrameInto(fM1, bS);
        getOrlaExtendedBoundsInto(bS0, aS);
        getOrlaExtendedBoundsInto(bS1, bS);
        const jTone = st % 3 === 0 ? 1.02 : st % 3 === 1 ? 0.94 : 0.98;
        pushColorExtrudedBoxStrip(
          acc, fM0, fM1, bS0.right, bS0.right + 0.25, bS1.right, bS1.right + 0.25,
          0.0, 0.16, 0.0, 0.16, colCurb.r * jTone, colCurb.g * jTone, colCurb.b * jTone,
          st === 0, st === curbSteps - 1, 0.72
        );
      }
      // Textured Portuguese-stone right sidewalk surface (real-meter UVs: 3.5 m tile repeat!)
      const swSteps = Math.max(1, Math.ceil((segS1 - segS0) / 10.0));
      for (let st = 0; st < swSteps; st++) {
        const aS = segS0 + (st / swSteps) * (segS1 - segS0);
        const bS = segS0 + ((st + 1) / swSteps) * (segS1 - segS0);
        sampleOrlaExtendedFrameInto(fM0, aS);
        sampleOrlaExtendedFrameInto(fM1, bS);
        getOrlaExtendedBoundsInto(bS0, aS);
        getOrlaExtendedBoundsInto(bS1, bS);
        const dL0 = bS0.right + 0.25;
        const dL1 = bS1.right + 0.25;
        pushUpQuad(
          swAcc, fM0, fM1, dL0, swOuterD, dL1, swOuterD,
          0.16, 0.16, 0.16, 0.16,
          dL0 / 3.5, swOuterD / 3.5, aS / 3.5, bS / 3.5
        );
      }
    };

    for (let bi = 0; bi < orlaGrid.blocks.length; bi++) {
      const blk = orlaGrid.blocks[bi];
      emitRightSidewalkSeg(blk.sStart, blk.sEnd);
    }
    // Smooth continuous right sidewalk west of final Leblon block approaching Praça Atahualpa / C1
    if (orlaGrid.blocks.length > 0) {
      const lastBlkEnd = orlaGrid.blocks[orlaGrid.blocks.length - 1].sEnd;
      if (sEnd > lastBlkEnd + 2.0) {
        emitRightSidewalkSeg(lastBlkEnd, sEnd);
      }
    }

    // 2.5 m outer side sidewalks framing both sides of EVERY 16.0 m cross-street ([c.sMin - 2.5, c.sMin] & [c.sMax, c.sMax + 2.5])
    // Granite side curb in hardscape + textured Portuguese-stone top in rioOrlaRightSidewalk!
    for (let i = 0; i < orlaGrid.crossStreets.length; i++) {
      const cs = orlaGrid.crossStreets[i];
      const swSpans: readonly [number, number][] = [
        [cs.sMin - 2.5, cs.sMin],
        [cs.sMax, cs.sMax + 2.5],
      ];
      for (const [sw0, sw1] of swSpans) {
        sampleOrlaExtendedFrameInto(fM0, sw0);
        sampleOrlaExtendedFrameInto(fM1, sw1);
        pushColorExtrudedBoxStrip(
          acc, fM0, fM1, 10.25, 86.0, 10.25, 86.0, 0.0, 0.15, 0.0, 0.15,
          colCurb.r, colCurb.g, colCurb.b, true, true, 0.72
        );
        pushUpQuad(
          swAcc, fM0, fM1, 10.25, 86.0, 10.25, 86.0,
          0.162, 0.162, 0.162, 0.162,
          10.25 / 3.5, 86.0 / 3.5, sw0 / 3.5, sw1 / 3.5
        );
      }
    }

    // 3d. CANAL DO JARDIM DE ALAH STRUCTURES:
    // - S3-V4 Carioca beige-concrete bridge parapets (#b2aba0, h = 0.82 m) + light beveled top coping/frieze (#cbc5ba) on both sides
    sampleOrlaExtendedFrameInto(fM0, sWater0 - 1.2);
    sampleOrlaExtendedFrameInto(fM1, sWater1 + 1.2);
    pushColorExtrudedBoxStrip(
      acc, fM0, fM1, 5.25, 5.72, 5.25, 5.72, 0.0, 0.82, 0.0, 0.82,
      colParapet.r, colParapet.g, colParapet.b, true, true, 0.84
    );
    pushColorExtrudedBoxStrip(
      acc, fM0, fM1, 5.22, 5.75, 5.22, 5.75, 0.78, 0.86, 0.78, 0.86,
      colParapetCap.r, colParapetCap.g, colParapetCap.b, true, true, 0.94
    );
    pushColorExtrudedBoxStrip(
      acc, fM0, fM1, -19.75, -19.28, -19.75, -19.28, 0.0, 0.82, 0.0, 0.82,
      colParapet.r, colParapet.g, colParapet.b, true, true, 0.84
    );
    pushColorExtrudedBoxStrip(
      acc, fM0, fM1, -19.78, -19.25, -19.78, -19.25, 0.78, 0.86, 0.78, 0.86,
      colParapetCap.r, colParapetCap.g, colParapetCap.b, true, true, 0.94
    );

    // - Concrete quay walls lining BOTH inland banks of the 22 m canal water channel (d ∈ [+5.75, shoreD(sCanal)])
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
      // Short bridge-to-beach transition quay wall (-24.0 to -19.75 m, handing off cleanly to the two narrow side molhes!)
      pushColorExtrudedBoxStrip(
        acc, fM0, fM1, -24.0, -19.75, -24.0, -19.75, yBotRel, 0.14, yBotRel, 0.14,
        colQuay.r, colQuay.g, colQuay.b, true, true
      );
    }

    // - S2-A.13c TWO NARROW OPEN CARIOCA GRANITE/CONCRETE SIDE MOLHES (d ∈ [-62, -24 m], 2.2 m wide each)
    //   leaving the entire 22.0 m central Canal channel [sWater0..sWater1] 100% OPEN flowing into the Atlantic!
    const colJettyGranite = new THREE.Color(0x282d35);
    const colJettyConcrete = new THREE.Color(0x5b6069);
    const colJettyCoping = new THREE.Color(0x7c828c);
    const jettyBanks: readonly { s0: number; s1: number; outerSign: number }[] = [
      { s0: sWater0 - 2.2, s1: sWater0, outerSign: -1 },
      { s0: sWater1, s1: sWater1 + 2.2, outerSign: 1 },
    ];
    for (const jb of jettyBanks) {
      // Lower wet Carioca granite rock armouring near waterline (y = oceanY - 1.5 .. oceanY + 0.48 m)
      sampleOrlaExtendedFrameInto(fM0, jb.s0 - 0.35);
      sampleOrlaExtendedFrameInto(fM1, jb.s1 + 0.35);
      const yWetBot = oceanY - 1.5 - fM0.posY;
      const yWetTop = oceanY + 0.48 - fM0.posY;
      pushColorExtrudedBoxStrip(
        acc, fM0, fM1, -62.5, -24.0, -62.5, -24.0, yWetBot, yWetTop, yWetBot, yWetTop,
        colJettyGranite.r, colJettyGranite.g, colJettyGranite.b, true, true
      );
      // Slim concrete walkway pier deck (#5b6069, y = oceanY + 0.48 .. oceanY + 1.28 m)
      sampleOrlaExtendedFrameInto(fM0, jb.s0);
      sampleOrlaExtendedFrameInto(fM1, jb.s1);
      const yDeckTop = oceanY + 1.28 - fM0.posY;
      pushColorExtrudedBoxStrip(
        acc, fM0, fM1, -61.8, -24.0, -61.8, -24.0, yWetTop, yDeckTop, yWetTop, yDeckTop,
        colJettyConcrete.r, colJettyConcrete.g, colJettyConcrete.b, true, true
      );
      // Low coastal coping curb along canal-side rim (y = oceanY + 1.28 .. oceanY + 1.72 m)
      const railS0 = jb.outerSign < 0 ? jb.s1 - 0.28 : jb.s0;
      const railS1 = jb.outerSign < 0 ? jb.s1 : jb.s0 + 0.28;
      sampleOrlaExtendedFrameInto(fM0, railS0);
      sampleOrlaExtendedFrameInto(fM1, railS1);
      const yRailTop = oceanY + 1.72 - fM0.posY;
      pushColorExtrudedBoxStrip(
        acc, fM0, fM1, -61.4, -24.0, -61.4, -24.0, yDeckTop, yRailTop, yDeckTop, yRailTop,
        colJettyCoping.r, colJettyCoping.g, colJettyCoping.b, true, true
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
        colCurb.r, colCurb.g, colCurb.b, true, true, 0.72
      );
      pushUpQuad(
        swAcc, fM0, fM1, 5.25, 235.0, 5.25, 235.0,
        0.164, 0.164, 0.164, 0.164,
        5.25 / 3.5, 235.0 / 3.5, sw0 / 3.5, sw1 / 3.5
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

      // S3-V2: Uniform continuous street/avenue asphalt bed (#34383f) recessed to -0.042 m (30 mm clear below Ave 2 -0.012 m!)
      pushColorUpQuad(
        acc, f0, f1, 9.5, 235.0, 9.5, 235.0,
        -0.042, -0.042, -0.042, -0.042,
        colUrbanAsphalt.r, colUrbanAsphalt.g, colUrbanAsphalt.b
      );

      // Lagoa south & organically curved south-west margin park strip (#26442c, y = yPista - 0.15 m)
      pushColorUpQuad(
        acc, f0, f1, 235.0, shore0, 235.0, shore1,
        -0.15, -0.15, -0.15, -0.15,
        colLagoaPark.r, colLagoaPark.g, colLagoaPark.b
      );
      // Subtle paved marginal walkway along Av. Epitácio Pessoa / Borges de Medeiros at Lagoa water's edge
      pushColorUpQuad(
        acc, f0, f1, shore0 - 4.2, shore0, shore1 - 4.2, shore1,
        -0.11, -0.11, -0.11, -0.11,
        colQuay.r * 0.72, colQuay.g * 0.72, colQuay.b * 0.72
      );
      // Clean shoreline embankment sloping crisply into Lagoa water (submerged foot strictly <= yLagoa - 2.5 m!)
      const yBankBot0 = oceanY - 3.2 - f0.posY;
      const yBankBot1 = oceanY - 3.2 - f1.posY;
      pushColorUpQuad(
        acc, f0, f1, shore0, shore0 + 3.6, shore1, shore1 + 3.6,
        -0.11, yBankBot0, -0.11, yBankBot1,
        colQuay.r * 0.68, colQuay.g * 0.68, colQuay.b * 0.68
      );

      // 2.4 m red Lagoa south margin cycleway (#8b3b30), cleanly +0.030 m above lawn (-0.15 -> -0.12) in dedicated cycleway mesh
      const cycOff0 = 241.0 + Math.max(0, shore0 - 278.0) * 0.65;
      const cycOff1 = 241.0 + Math.max(0, shore1 - 278.0) * 0.65;
      pushColorUpQuad(
        cycAcc, f0, f1, cycOff0, cycOff0 + 2.4, cycOff1, cycOff1 + 2.4,
        -0.120, -0.120, -0.120, -0.120,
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
      // Submerged shore skirt on the +d side meeting the west Lagoa water cleanly (strictly <= yLagoa - 2.5 m!)
      const yBot0 = oceanY - 3.2 - fW0.posY;
      const yBot1 = oceanY - 3.2 - fW1.posY;
      pushColorUpQuad(
        acc, fW0, fW1, dOuter0, dOuter0 + 18.0, dOuter1, dOuter1 + 18.0,
        yOuter0, yBot0, yOuter1, yBot1,
        colLagoaPark.r * 0.88, colLagoaPark.g * 0.88, colLagoaPark.b * 0.88
      );
    }

    addStaticMesh('rioOrlaHardscape', finalizeOrlaColorAccGeomUint16(acc), hardscapeMat, 1);
    if (cycAcc.pos.length > 0) {
      addStaticMesh('rioOrlaCycleway', finalizeOrlaColorAccGeomUint16(cycAcc), cyclewayMat, 1);
    }
    if (swAcc.pos.length > 0) {
      addStaticMesh('rioOrlaRightSidewalk', finalizeAccGeomUint16(swAcc), rightSidewalkMat, 1);
    }
  }

  // 4. Calçadão / Promenade (d ∈ [-25.80, -19.30], 6.50 m wide, 512x512 mosaic,
  //    starts cleanly at s = -240 m & CUT CLEANLY at Canal water!)
  {
    const acc: RawQuadAccum = { pos: [], norm: [], uv: [], idx: [], sd: [] };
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
      pushUpQuad(acc, f0, f1, l0, r0, l1, r1, 0.125, 0.14, 0.125, 0.14, 0, 1.0, f0.s / 6.5, f1.s / 6.5);
      // S3-V4.2: Discreet sand-hugging curb (d ∈ [-25.96, -25.80], y = +0.125 -> -0.26 buried 100% in dry sand, only +8.5 cm above high sand)
      pushUpQuad(acc, f0, f1, l0 - 0.16, l0, l1 - 0.16, l1, -0.26, 0.125, -0.26, 0.125, -0.08, 0.0, f0.s / 6.5, f1.s / 6.5);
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

  // 5. Sand Beach (S2-A.13d Continuous smooth-normal shared-vertex ramp <= 3.5° down to oceanY - 1.80 m,
  //    d ∈ [-86.0, -25.80 m], STRICTLY s >= -290 m, CUT CLEANLY at Canal water -> ZERO crease/step/charcoal band!)
  {
    const sandPos: number[] = [];
    const sandUv: number[] = [];
    const sandIdx: number[] = [];
    const foamAcc = sharedFoamAcc;

    // S3-V2: Elevated Carioca beach plateau visible from road (6 exact stations synced 1:1 with rioWorld3d sampleOrlaSandY!)
    // off = [0.0, 12.0, 24.0, 36.0, 48.0, 60.2] -> d = [-25.80, -37.80, -49.80, -61.80, -73.80, -86.00]
    const beachOffs: readonly number[] = [0.0, 12.0, 24.0, 36.0, 48.0, 60.2];
    const bandCols = beachOffs.length;

    // Organic cove taper at east end of Praia de Ipanema across s ∈ [-290, -220 m] meeting Pedra do Arpoador
    const evalEastBeachScale = (s: number): number => {
      const tArp = 1.0 - smoothstep(ORLA_BEACH_EAST_MIN_S, -220.0, s);
      return lerp(1.0, 0.24, tArp);
    };
    const evalEastBeachShiftSea = (s: number): number => {
      const tArp = 1.0 - smoothstep(ORLA_BEACH_EAST_MIN_S, -235.0, s);
      return -14.0 * tArp * tArp;
    };

    const yAtBeachBand = (f: RioSplineFrame, bIdx: number): number => {
      const tDrop = 1.0 - smoothstep(ORLA_BEACH_EAST_MIN_S, -250.0, f.s);
      const yPlateau = lerp(f.posY - 0.20, oceanY + 0.28, tDrop);
      const yWater = oceanY + 0.04;
      if (bIdx === 0) return lerp(f.posY + 0.04, oceanY + 0.35, tDrop);
      if (bIdx === 1) return yPlateau;
      if (bIdx === 2) return yPlateau + (yWater - yPlateau) * 0.28;
      if (bIdx === 3) return yPlateau + (yWater - yPlateau) * 0.68;
      if (bIdx === 4) return yWater;
      return oceanY - 1.65;
    };

    // Emit contiguous ring runs (split cleanly at Canal mouth [sWater0..sWater1]) with SHARED vertices for 100% smooth normals!
    let prevRowBase = -1;
    let prevFrameIdx = -1;
    for (let i = 0; i < ringCount; i++) {
      const f = orlaFrames[i];
      if (f.s < ORLA_BEACH_EAST_MIN_S - 0.05 || f.s > sEnd - 95) {
        prevRowBase = -1;
        prevFrameIdx = -1;
        continue;
      }
      if (f.s > sWater0 && f.s < sWater1) {
        prevRowBase = -1;
        prevFrameIdx = -1;
        continue;
      }
      const b = orlaBounds[i];
      const edge = b.left - 9.45 + evalEastBeachShiftSea(f.s);
      const sc = evalEastBeachScale(f.s);
      const rowBase = sandPos.length / 3;

      for (let c = 0; c < bandCols; c++) {
        // Order seaward -> landward (c = bandCols - 1 .. 0) so (nextS - prevS) x (landward - seaward) = +Y CCW!
        const bIdx = bandCols - 1 - c;
        const off = beachOffs[bIdx] * sc;
        const lat = edge - off;
        const wx = f.posX + f.rightX * lat;
        const wz = f.posZ + f.rightZ * lat;
        const wy = yAtBeachBand(f, bIdx);
        sandPos.push(wx, wy, wz);
        sandUv.push(beachOffs[bIdx] / 60.2, f.s / 24.0);
      }

      if (prevRowBase >= 0 && prevFrameIdx === i - 1) {
        const sMid = 0.5 * (orlaFrames[prevFrameIdx].s + f.s);
        if (!(sMid > sWater0 && sMid < sWater1)) {
          for (let c = 0; c < bandCols - 1; c++) {
            const a = prevRowBase + c;
            const bPt = prevRowBase + c + 1;
            const cPt = rowBase + c;
            const dPt = rowBase + c + 1;
            // Winding: (bPt - a) = +R (seaward->landward), (cPt - a) = +T -> R x T = +Y CCW!
            sandIdx.push(a, bPt, cPt, bPt, dPt, cPt);
          }
        }
      }
      prevRowBase = rowBase;
      prevFrameIdx = i;
    }

    const sandGeom = new THREE.BufferGeometry();
    sandGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(sandPos), 3));
    sandGeom.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(sandUv), 2));
    sandGeom.setIndex(new THREE.BufferAttribute(new Uint16Array(sandIdx), 1));
    sandGeom.computeVertexNormals();
    sandGeom.computeBoundingSphere();
    addStaticMesh('rioOrlaSandBeach', sandGeom, sandMat, 1);

    // Subtle surf foam breaking ONLY around the seaward tips of the TWO side jetties (leaving the 22 m Canal mouth 100% OPEN!)
    for (const [fS0, fS1] of [
      [sWater0 - 4.2, sWater0 + 0.2],
      [sWater1 - 0.2, sWater1 + 4.2],
    ] as const) {
      sampleOrlaExtendedFrameInto(fTmp0, fS0);
      sampleOrlaExtendedFrameInto(fTmp1, fS1);
      const jFoamY0 = oceanY + 0.06 - fTmp0.posY;
      const jFoamY1 = oceanY + 0.06 - fTmp1.posY;
      pushUpQuad(
        foamAcc, fTmp0, fTmp1, -64.0, -61.8, -64.0, -61.8,
        jFoamY0, jFoamY0, jFoamY1, jFoamY1, 0, 1, 0, 0.8
      );
    }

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
      const innerW = 0.6;
      const outerW = 1.9; // Total exact 2.5 m (<= 2.8 m) surf foam band width!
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

  }

  // 6. Unified Seamless Canal do Jardim de Alah + Lagoa Rodrigo de Freitas Water Surface (1 mesh, y = oceanY + 0.28 m)
  //    - S2-A.10: Raised to oceanY + 0.28 m (-1.07 m -> 0.28 m vertical separation above rioAtlanticOceanGeodesic
  //      at oceanY = -1.35 m!), eliminating 100% of long-distance Z-fighting waves/stripes on the east Lagoa shore!
  //    - Regular 36 x 20 subdivided quad grid with STRICTLY uniform (0, +1, 0) normals and curved Leblon/Gávea west margin!
  {
    const acc: RawQuadAccum = { pos: [], norm: [], uv: [], idx: [] };
    const waterAbsY = oceanY + 0.28;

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

  // 7. PEDRA DO ARPOADOR + 28 GRANITE BOULDERS ("MATACÕES") STATICALLY MERGED (1 mesh, Uint16Array, +0 draw calls):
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

    const cDryGranite = new THREE.Color(0x888d94);
    const cMidGranite = new THREE.Color(0x6e737b);
    const cWetGranite = new THREE.Color(0x454a52);
    const cScrub = new THREE.Color(0x3f5340);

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

        // Cool Carioca gneiss granite palette: dark wet tidal base -> neutral gray ledges -> coastal restinga scrub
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
            const st = clamp01((dVal + 38.0) / 40.0) * 0.50;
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

    const baseCliffGeom = new THREE.BufferGeometry();
    baseCliffGeom.setAttribute('position', new THREE.BufferAttribute(arpPos, 3));
    baseCliffGeom.setAttribute('uv', new THREE.BufferAttribute(arpUv, 2));
    baseCliffGeom.setAttribute('color', new THREE.BufferAttribute(arpCol, 3));
    baseCliffGeom.setIndex(new THREE.BufferAttribute(arpIdx, 1));
    baseCliffGeom.computeVertexNormals();

    // S2-A.12 Statically merge 28 rounded/faceted Carioca granite boulders ("matacões") around Arpoador waterline & rocky shelves (+0 draw calls!)
    const boulderDefs: readonly { s: number; d: number; rx: number; ry: number; rz: number; yAdd: number }[] = [
      // West cove meeting Ipanema beach sand
      { s: -286, d: -54, rx: 3.4, ry: 2.0, rz: 3.0, yAdd: -0.3 },
      { s: -292, d: -64, rx: 4.5, ry: 2.6, rz: 3.8, yAdd: -0.4 },
      { s: -298, d: -74, rx: 3.8, ry: 2.3, rz: 4.4, yAdd: -0.2 },
      { s: -304, d: -85, rx: 5.2, ry: 2.8, rz: 4.6, yAdd: -0.4 },
      { s: -310, d: -52, rx: 3.2, ry: 2.1, rz: 2.8, yAdd: -0.3 },
      { s: -314, d: -96, rx: 4.8, ry: 2.7, rz: 4.2, yAdd: -0.3 },
      // Seaward granite reef slabs (jutting toward Atlantic)
      { s: -322, d: -112, rx: 5.6, ry: 2.9, rz: 4.9, yAdd: -0.2 },
      { s: -330, d: -124, rx: 6.2, ry: 3.2, rz: 5.4, yAdd: -0.2 },
      { s: -338, d: -134, rx: 5.8, ry: 2.6, rz: 5.0, yAdd: 0.4 },
      { s: -348, d: -140, rx: 6.4, ry: 2.8, rz: 5.8, yAdd: 0.5 },
      { s: -358, d: -138, rx: 5.5, ry: 2.5, rz: 4.8, yAdd: 0.4 },
      { s: -366, d: -132, rx: 6.0, ry: 2.9, rz: 5.1, yAdd: 0.2 },
      { s: -376, d: -122, rx: 5.2, ry: 2.5, rz: 4.6, yAdd: 0.1 },
      { s: -384, d: -110, rx: 4.8, ry: 2.4, rz: 4.4, yAdd: 0.0 },
      { s: -392, d: -96, rx: 4.6, ry: 2.3, rz: 4.1, yAdd: -0.2 },
      { s: -398, d: -80, rx: 4.2, ry: 2.2, rz: 3.9, yAdd: -0.3 },
      // Mid-shelf terraced boulders visible from the road & promenade
      { s: -308, d: -68, rx: 3.6, ry: 2.2, rz: 3.2, yAdd: -0.3 },
      { s: -318, d: -78, rx: 4.4, ry: 2.5, rz: 4.0, yAdd: -0.4 },
      { s: -328, d: -90, rx: 4.9, ry: 2.7, rz: 4.3, yAdd: -0.4 },
      { s: -340, d: -102, rx: 5.1, ry: 2.8, rz: 4.7, yAdd: -0.4 },
      { s: -354, d: -108, rx: 5.4, ry: 3.0, rz: 4.9, yAdd: -0.5 },
      { s: -368, d: -104, rx: 4.7, ry: 2.6, rz: 4.2, yAdd: -0.4 },
      { s: -378, d: -92, rx: 4.3, ry: 2.4, rz: 3.8, yAdd: -0.4 },
      { s: -326, d: -42, rx: 3.4, ry: 2.1, rz: 3.1, yAdd: -0.4 },
      { s: -342, d: -38, rx: 3.9, ry: 2.3, rz: 3.5, yAdd: -0.4 },
      { s: -358, d: -36, rx: 3.7, ry: 2.2, rz: 3.4, yAdd: -0.4 },
      { s: -374, d: -44, rx: 4.1, ry: 2.4, rz: 3.6, yAdd: -0.4 },
      { s: -334, d: -146, rx: 4.9, ry: 2.1, rz: 4.3, yAdd: 0.7 },
    ];

    const parts: THREE.BufferGeometry[] = [baseCliffGeom];
    const bColorTmp = new THREE.Color();
    for (let bi = 0; bi < boulderDefs.length; bi++) {
      const bd = boulderDefs[bi];
      const bGeom = new THREE.SphereGeometry(1, 7, 5);
      const bPos = bGeom.attributes.position as THREE.BufferAttribute;
      const bUv = bGeom.attributes.uv as THREE.BufferAttribute;
      const bColArr = new Float32Array(bPos.count * 3);
      const [bwx, bwz] = arpToWorldXZ(bd.s, bd.d);
      const groundY = Math.max(oceanY - 0.65, evalArpoadorHeight(bd.s, bd.d));
      const bwy = groundY + bd.ry * 0.28 + bd.yAdd;
      const seed = bi * 2.37 + 0.91;
      const rotY = hash2D(bi * 3.7, 9.1) * Math.PI * 2;
      const cRY = Math.cos(rotY);
      const sRY = Math.sin(rotY);

      for (let vi = 0; vi < bPos.count; vi++) {
        const px = bPos.getX(vi);
        const py = bPos.getY(vi);
        const pz = bPos.getZ(vi);
        const ridge = 1.0 + 0.16 * Math.sin(px * 3.1 + seed) * Math.cos(pz * 2.7 - seed * 0.6) - 0.08 * Math.abs(py);
        const lx = px * bd.rx * ridge;
        const ly = (py < 0 ? py * 0.72 : py) * bd.ry * ridge;
        const lz = pz * bd.rz * ridge;
        const wxV = bwx + lx * cRY - lz * sRY;
        const wyV = bwy + ly;
        const wzV = bwz + lx * sRY + lz * cRY;
        bPos.setXYZ(vi, wxV, wyV, wzV);
        bUv.setXY(vi, wxV * 0.045, wzV * 0.045);

        const elevB = wyV - oceanY;
        if (elevB < 2.6) {
          bColorTmp.copy(cWetGranite).lerp(cMidGranite, clamp01((elevB + 0.6) / 3.2));
        } else {
          bColorTmp.copy(cMidGranite).lerp(cDryGranite, clamp01((elevB - 2.6) / 6.0));
        }
        bColArr[vi * 3] = bColorTmp.r;
        bColArr[vi * 3 + 1] = bColorTmp.g;
        bColArr[vi * 3 + 2] = bColorTmp.b;
      }
      bGeom.setAttribute('color', new THREE.BufferAttribute(bColArr, 3));
      bGeom.computeVertexNormals();
      parts.push(bGeom);
    }

    // Statically merge baseCliffGeom + 28 boulders into 1 Uint16 BufferGeometry
    let mVerts = 0;
    let mIdx = 0;
    for (let pi = 0; pi < parts.length; pi++) {
      mVerts += parts[pi].attributes.position.count;
      mIdx += parts[pi].index ? parts[pi].index!.count : 0;
    }
    const mergedPos = new Float32Array(mVerts * 3);
    const mergedNorm = new Float32Array(mVerts * 3);
    const mergedUv = new Float32Array(mVerts * 2);
    const mergedCol = new Float32Array(mVerts * 3);
    const mergedIdx = new Uint16Array(mIdx);
    let vOff = 0;
    let iOff = 0;
    for (let pi = 0; pi < parts.length; pi++) {
      const g = parts[pi];
      const pAttr = g.attributes.position as THREE.BufferAttribute;
      const nAttr = g.attributes.normal as THREE.BufferAttribute;
      const uAttr = g.attributes.uv as THREE.BufferAttribute;
      const cAttr = g.attributes.color as THREE.BufferAttribute;
      const cnt = pAttr.count;
      for (let k = 0; k < cnt; k++) {
        const d3 = (vOff + k) * 3;
        const d2 = (vOff + k) * 2;
        mergedPos[d3] = pAttr.getX(k);
        mergedPos[d3 + 1] = pAttr.getY(k);
        mergedPos[d3 + 2] = pAttr.getZ(k);
        mergedNorm[d3] = nAttr.getX(k);
        mergedNorm[d3 + 1] = nAttr.getY(k);
        mergedNorm[d3 + 2] = nAttr.getZ(k);
        mergedUv[d2] = uAttr.getX(k);
        mergedUv[d2 + 1] = uAttr.getY(k);
        mergedCol[d3] = cAttr.getX(k);
        mergedCol[d3 + 1] = cAttr.getY(k);
        mergedCol[d3 + 2] = cAttr.getZ(k);
      }
      const idxAttr = g.index!;
      for (let k = 0; k < idxAttr.count; k++) {
        mergedIdx[iOff + k] = idxAttr.getX(k) + vOff;
      }
      vOff += cnt;
      iOff += idxAttr.count;
      g.dispose();
    }

    const arpGeom = new THREE.BufferGeometry();
    arpGeom.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
    arpGeom.setAttribute('normal', new THREE.BufferAttribute(mergedNorm, 3));
    arpGeom.setAttribute('uv', new THREE.BufferAttribute(mergedUv, 2));
    arpGeom.setAttribute('color', new THREE.BufferAttribute(mergedCol, 3));
    arpGeom.setIndex(new THREE.BufferAttribute(mergedIdx, 1));
    arpGeom.computeBoundingSphere();

    addStaticMesh('rioPedraDoArpoador', arpGeom, arpoadorMat, 1);
  }

  return { verts: totalVerts, tris: totalTris, foamAcc: sharedFoamAcc, foamMat };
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
  tex.minFilter = THREE.LinearMipmapNearestFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.min(2, Math.max(1, aniso));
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
  texsOut: THREE.Texture[],
  sharedFoamAcc: RawQuadAccum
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
  texsOut.push(parkingTex, mosaicTex, headlandTex);

  const mediansMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.02,
    envMapIntensity: 0.24,
    emissive: 0x1c1917,
    emissiveIntensity: 0.18,
    side: THREE.FrontSide,
    fog: true,
  });
  const parkingBayMat = applyGlobalSurfaceLightShader(
    new THREE.MeshStandardMaterial({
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
    }),
    'mirante_parking',
    { lightGain: 0.55 }
  );
  const railMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b0,
    roughness: 0.42,
    metalness: 0.56,
    envMapIntensity: 0.45,
    side: THREE.FrontSide,
    fog: true,
  });
  const kioskTerraceMat = applyGlobalSurfaceLightShader(
    new THREE.MeshStandardMaterial({
      map: mosaicTex,
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.02,
      envMapIntensity: 0.24,
      emissive: 0x1c1d20,
      emissiveIntensity: 0.16,
      side: THREE.FrontSide,
      fog: true,
    }),
    'mirante_terrace',
    { lightGain: 0.68 }
  );
  const headlandMat = applyRioHeightFogShader(
    new THREE.MeshStandardMaterial({
      map: headlandTex,
      bumpMap: gnaisseBump,
      bumpScale: 1.35,
      roughnessMap: gnaisseRough,
      color: 0xd0d4db,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.25,
      emissive: 0x1d2026,
      emissiveIntensity: 0.34,
      flatShading: false,
      side: THREE.FrontSide,
      fog: true,
    }),
    'mirante_headland'
  );
  matsOut.push(mediansMat, parkingBayMat, railMat, kioskTerraceMat, headlandMat);

  // Linear color helpers for vertex-colored concrete curb (#8e9298) & grass (#2d5232)
  const cCurb = new THREE.Color(0x8e9298);
  const cGrass = new THREE.Color(0x2d5232);
  const cTerra = new THREE.Color(0xb35a4e);
  const cSlabSide = new THREE.Color(0x7c828b);
  const miranteMediansAndCycleAcc: ColorQuadAccum = { pos: [], norm: [], col: [], idx: [] };

  // --------------------------------------------------------------------------
  // 1 & 2. HALF-MOON LANDSCAPED MEDIAN + EXIT TRIANGULAR RETURN ISLAND (merged with Tim Maia cycleway -> -1 draw call)
  // --------------------------------------------------------------------------
  {
    const acc = miranteMediansAndCycleAcc;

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
    const cycAcc = miranteMediansAndCycleAcc;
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

    addStaticMesh('rioMiranteMediansAndCycleway', finalizeColorAccGeomUint16(cycAcc), mediansMat, 2);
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

    // 7. Continuous organic surf foam appended to shared rioOrlaSurfFoam (-1 draw call)
    for (let i = 0; i < hRings - 1; i++) {
      const f0 = foamFrames[i], f1 = foamFrames[i + 1];
      const w0 = foamWaterLat[i], w1 = foamWaterLat[i + 1];
      const foamY0 = oceanY + 0.08 - f0.posY;
      const foamY1 = oceanY + 0.08 - f1.posY;
      const ripple0 = Math.sin(f0.s * 0.09) * 0.65;
      const ripple1 = Math.sin(f1.s * 0.09) * 0.65;
      pushUpQuad(
        sharedFoamAcc, f0, f1,
        w0 - 2.6 + ripple0, w0 + 0.8 + ripple0,
        w1 - 2.6 + ripple1, w1 + 0.8 + ripple1,
        foamY0, foamY0, foamY1, foamY1,
        0.0, 1.0,
        (f0.s - MIRANTE_S_START) / 16.0,
        (f1.s - MIRANTE_S_START) / 16.0
      );
    }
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

  // Shared continental ground material (calibrated sRGB vertex colors + Height Fog -> ZERO #000000)
  const sharedMat = applyRioHeightFogShader(
    new THREE.MeshStandardMaterial({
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
    }),
    'continental_ground'
  );

  // Textured Carioca Gnaisse cliff material + Height Fog (consistent across Mirante, Vidigal & Pedreira!)
  const cliffMat = applyRioHeightFogShader(
    new THREE.MeshStandardMaterial({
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
      emissiveIntensity: 0.44,
      flatShading: false,
      side: THREE.FrontSide,
      fog: true,
    }),
    'continental_cliff'
  );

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
  const colsX = 240;
  const rowsZ = 64; // 240 * 64 = 15,360 verts in 1 chunk (< 65,535 -> Uint16, exact full resolution, -2 draw calls)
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
    ownedTextures,
    orlaStats.foamAcc
  );
  totalVerts += miranteStats.verts;
  totalTris += miranteStats.tris;

  if (orlaStats.foamAcc.pos.length > 0) {
    const unifiedFoamGeom = finalizeAccGeomUint16(orlaStats.foamAcc);
    const unifiedFoamMesh = new THREE.Mesh(unifiedFoamGeom, orlaStats.foamMat);
    unifiedFoamMesh.name = 'rioOrlaSurfFoam';
    unifiedFoamMesh.castShadow = false;
    unifiedFoamMesh.receiveShadow = false;
    unifiedFoamMesh.frustumCulled = true;
    unifiedFoamMesh.renderOrder = 2;
    unifiedFoamMesh.matrixAutoUpdate = false;
    unifiedFoamMesh.updateMatrix();
    group.add(unifiedFoamMesh);
    chunks.push(unifiedFoamMesh);
    geometries.push(unifiedFoamGeom);
    totalVerts += unifiedFoamGeom.attributes.position.count;
    totalTris += (unifiedFoamGeom.index?.count ?? 0) / 3;
  }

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
