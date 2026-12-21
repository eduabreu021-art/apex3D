import * as THREE from 'three';
import {
  RIO_SPLINE_LENGTH_METERS,
  createRioSplineFrame,
  getRioSplineGeometrySummary,
  sampleRioSplineInto,
} from './rioSpline3d';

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
}

export interface RioContinentalTerrainStats {
  readonly gridSegsX: number;
  readonly gridSegsZ: number;
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly drawCalls: 1;
  readonly minY: number;
  readonly maxY: number;
  readonly minTunnelClearanceM: number;
  readonly omittedPortalQuads: number;
  readonly bounds: {
    readonly minX: number;
    readonly maxX: number;
    readonly minZ: number;
    readonly maxZ: number;
  };
}

export interface RioContinentalTerrainResult {
  readonly mesh: THREE.Mesh;
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshStandardMaterial;
  readonly texture: THREE.CanvasTexture;
  readonly stats: RioContinentalTerrainStats;
  readonly sampleHeight: (wx: number, wz: number) => number;
  readonly sampleSignedTrackDist: (wx: number, wz: number) => number;
}

export interface SumareSiteInfo {
  readonly id: string;
  readonly type: 'telecom' | 'energy';
  readonly x: number;
  readonly z: number;
  readonly yTerrain: number;
  readonly yBase: number;
  readonly towerHeightM: number;
  readonly distFromCorcovadoM: number;
}

export interface MorroDoSumareOptions {
  readonly sampleTerrainHeight: (wx: number, wz: number) => number;
  readonly sampleSignedTrackDist: (wx: number, wz: number) => number;
  readonly corcovadoX: number;
  readonly corcovadoZ: number;
}

export interface MorroDoSumareResult {
  readonly group: THREE.Group;
  readonly geometries: readonly THREE.BufferGeometry[];
  readonly materials: readonly THREE.Material[];
  readonly textures: readonly THREE.Texture[];
  readonly sites: readonly SumareSiteInfo[];
  readonly drawCalls: number;
}

const DEFAULT_OCEAN_Y = -1.35;
const DEFAULT_TUNNELS: readonly RioTerrainTunnelDef[] = [
  { startS: 2440, endS: 2740, vaultHeightM: 9.55 },
  { startS: 6930, endS: 7210, vaultHeightM: 9.55 },
];
const DEFAULT_BRIDGE_START_S = 5100;
const DEFAULT_BRIDGE_END_S = 5500;

const MARGIN_M = 450.0;
const GRID_SEGS_X = 180;
const GRID_SEGS_Z = 180;
const LUT_STEP_M = 5.0;
const LUT_COUNT = Math.round(RIO_SPLINE_LENGTH_METERS / LUT_STEP_M); // 1,500 samples
const COARSE_STRIDE = 5; // 300 coarse samples (25 m spacing)

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const denom = edge1 - edge0;
  if (Math.abs(denom) < 1e-6) return x < edge0 ? 0 : 1;
  const t = clamp01((x - edge0) / denom);
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// Deterministic 2D integer-lattice hash in [-1, 1] (fixed seed, zero allocations)
function latticeHash(ix: number, iz: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + 1442695041;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return ((h >>> 0) / 4294967295) * 2.0 - 1.0;
}

function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * fx * (fx * (fx * 6.0 - 15.0) + 10.0);
  const uz = fz * fz * fz * (fz * (fz * 6.0 - 15.0) + 10.0);

  const v00 = latticeHash(ix, iz);
  const v10 = latticeHash(ix + 1, iz);
  const v01 = latticeHash(ix, iz + 1);
  const v11 = latticeHash(ix + 1, iz + 1);

  const nx0 = v00 + (v10 - v00) * ux;
  const nx1 = v01 + (v11 - v01) * ux;
  return nx0 + (nx1 - nx0) * uz;
}

// 3-octave deterministic FBM in [-1, 1]
function fbm3(x: number, z: number): number {
  const n1 = valueNoise2D(x * 0.00145 + 11.3, z * 0.00145 - 7.1);
  const n2 = valueNoise2D(x * 0.00315 - 23.7, z * 0.00315 + 19.4);
  const n3 = valueNoise2D(x * 0.0068 + 41.2, z * 0.0068 + 31.8);
  return n1 * 0.55 + n2 * 0.30 + n3 * 0.15;
}

// 3-octave deterministic ridged multifractal in [0, 1] for carioca granite massifs
function ridge3(x: number, z: number): number {
  const r1 = 1.0 - Math.abs(valueNoise2D(x * 0.00125 - 4.7, z * 0.00125 + 13.9));
  const r2 = 1.0 - Math.abs(valueNoise2D(x * 0.00275 + 17.1, z * 0.00275 - 29.3));
  const r3 = 1.0 - Math.abs(valueNoise2D(x * 0.0059 - 33.4, z * 0.0059 - 8.6));
  const raw = r1 * r1 * 0.56 + r2 * r2 * 0.30 + r3 * r3 * 0.14;
  return clamp01(raw);
}

// Periodic seamless value noise in [-1, 1] for tileable 512x512 procedural terrain micro-relief
function tileableNoise2D(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const ix0 = ((Math.floor(x) % period) + period) % period;
  const iy0 = ((Math.floor(y) % period) + period) % period;
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;
  const fx = x - Math.floor(x);
  const fy = y - Math.floor(y);
  const ux = fx * fx * fx * (fx * (fx * 6.0 - 15.0) + 10.0);
  const uy = fy * fy * fy * (fy * (fy * 6.0 - 15.0) + 10.0);

  const v00 = latticeHash(ix0 + seed * 131, iy0 + seed * 257);
  const v10 = latticeHash(ix1 + seed * 131, iy0 + seed * 257);
  const v01 = latticeHash(ix0 + seed * 131, iy1 + seed * 257);
  const v11 = latticeHash(ix1 + seed * 131, iy1 + seed * 257);

  const nx0 = v00 + (v10 - v00) * ux;
  const nx1 = v01 + (v11 - v01) * ux;
  return nx0 + (nx1 - nx0) * uy;
}

// Seamless 512x512 neutral grayscale micro-relief texture (luminance strictly in [0.68 .. 1.00], mean ~0.88)
// Combines multi-scale Atlantic Forest canopy granulation + subtle granite fissure striations
function createTerrainMicroReliefTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let py = 0; py < size; py++) {
      const v = py / size;
      for (let px = 0; px < size; px++) {
        const u = px / size;

        // Multi-scale organic canopy dapple (periods 6, 14, 28, 56)
        const cMacro = tileableNoise2D(u, v, 6, 1) * 0.5 + 0.5;
        const cMed = tileableNoise2D(u, v, 14, 2) * 0.5 + 0.5;
        const cFine = tileableNoise2D(u, v, 28, 3) * 0.5 + 0.5;
        const cMicro = tileableNoise2D(u, v, 56, 4) * 0.5 + 0.5;
        const canopyClump = cMacro * 0.34 + cMed * 0.32 + cFine * 0.22 + cMicro * 0.12;

        // Subtle carioca granite fissure striations (anisotropic warped ridged lines)
        const warp = tileableNoise2D(u, v, 8, 5) * 0.04;
        const fissureRaw = Math.abs(tileableNoise2D(u + warp, v * 0.5 + u * 0.5 - warp, 16, 6));
        const fissureGroove = Math.pow(1.0 - clamp01(fissureRaw), 3.0);

        // Calibrate neutral grayscale strictly within [0.68 .. 1.00] with mean ~0.88
        const combined = 0.72 + canopyClump * 0.28 - fissureGroove * 0.09;
        const lum = Math.max(0.68, Math.min(1.0, combined));
        const byte = Math.round(lum * 255);
        const idx = (py * size + px) * 4;
        data[idx] = byte;
        data[idx + 1] = byte;
        data[idx + 2] = byte;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createRioContinentalTerrain(
  options: RioContinentalTerrainOptions = {}
): RioContinentalTerrainResult {
  const oceanY = options.oceanY ?? DEFAULT_OCEAN_Y;
  const seaFloorY = oceanY - 18.0; // -19.35 m (strictly yAgua - 18 m)
  const tunnels = options.tunnels ?? DEFAULT_TUNNELS;
  const bridgeStartS = options.bridgeStartS ?? DEFAULT_BRIDGE_START_S;
  const bridgeEndS = options.bridgeEndS ?? DEFAULT_BRIDGE_END_S;

  const summary = getRioSplineGeometrySummary();
  const minX = summary.minX - MARGIN_M;
  const maxX = summary.maxX + MARGIN_M;
  const minZ = summary.minZ - MARGIN_M;
  const maxZ = summary.maxZ + MARGIN_M;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;

  // 1. Precompute dense flat spline LUT (build-time only)
  const lutX = new Float32Array(LUT_COUNT);
  const lutY = new Float32Array(LUT_COUNT);
  const lutZ = new Float32Array(LUT_COUNT);
  const lutRX = new Float32Array(LUT_COUNT);
  const lutRZ = new Float32Array(LUT_COUNT);
  const lutHalfRoad = new Float32Array(LUT_COUNT);
  const lutWallHalf = new Float32Array(LUT_COUNT);
  const lutS = new Float32Array(LUT_COUNT);

  const frameScratch = createRioSplineFrame();
  for (let i = 0; i < LUT_COUNT; i++) {
    const s = i * LUT_STEP_M;
    sampleRioSplineInto(frameScratch, s);
    lutX[i] = frameScratch.posX;
    lutY[i] = frameScratch.posY;
    lutZ[i] = frameScratch.posZ;
    lutRX[i] = frameScratch.rightX;
    lutRZ[i] = frameScratch.rightZ;
    lutHalfRoad[i] = frameScratch.halfRoadW;
    lutWallHalf[i] = frameScratch.wallHalfW;
    lutS[i] = s;
  }

  // Coarse 2D closed polygon for glitch-free interior/exterior sign deep inside/outside the loop
  const polyCount = Math.floor(LUT_COUNT / COARSE_STRIDE);
  const polyX = new Float32Array(polyCount);
  const polyZ = new Float32Array(polyCount);
  for (let i = 0; i < polyCount; i++) {
    const idx = i * COARSE_STRIDE;
    polyX[i] = lutX[idx];
    polyZ[i] = lutZ[idx];
  }

  const isInsideClosedSpline = (wx: number, wz: number): boolean => {
    let inside = false;
    for (let i = 0, j = polyCount - 1; i < polyCount; j = i++) {
      const xi = polyX[i];
      const zi = polyZ[i];
      const xj = polyX[j];
      const zj = polyZ[j];
      if ((zi > wz) !== (zj > wz)) {
        const xIntersect = ((xj - xi) * (wz - zi)) / (zj - zi) + xi;
        if (wx < xIntersect) {
          inside = !inside;
        }
      }
    }
    return inside;
  };

  // Precompute tunnel portal world coordinates for exact portal-aperture quad culling
  const portalCenters: Array<{
    readonly x: number;
    readonly z: number;
    readonly s: number;
    readonly yRoad: number;
    readonly wallHalfW: number;
  }> = [];
  for (let ti = 0; ti < tunnels.length; ti++) {
    const t = tunnels[ti];
    sampleRioSplineInto(frameScratch, t.startS);
    portalCenters.push({
      x: frameScratch.posX,
      z: frameScratch.posZ,
      s: t.startS,
      yRoad: frameScratch.posY,
      wallHalfW: frameScratch.wallHalfW,
    });
    sampleRioSplineInto(frameScratch, t.endS);
    portalCenters.push({
      x: frameScratch.posX,
      z: frameScratch.posZ,
      s: t.endS,
      yRoad: frameScratch.posY,
      wallHalfW: frameScratch.wallHalfW,
    });
  }

  // Reusable projection output struct (zero allocation during vertex loop)
  const proj = {
    s: 0,
    yRoad: 0,
    halfRoadW: 6.8,
    wallHalfW: 9.4,
    dLat: 0,
    absDist: 0,
  };

  const projectOntoSpline = (wx: number, wz: number): void => {
    let bestCoarse = 0;
    let bestD2 = Infinity;
    for (let i = 0; i < LUT_COUNT; i += COARSE_STRIDE) {
      const dx = wx - lutX[i];
      const dz = wz - lutZ[i];
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestCoarse = i;
      }
    }

    let bestIdx = bestCoarse;
    bestD2 = Infinity;
    for (let off = -COARSE_STRIDE * 2; off <= COARSE_STRIDE * 2; off++) {
      const idx = (bestCoarse + off + LUT_COUNT) % LUT_COUNT;
      const dx = wx - lutX[idx];
      const dz = wz - lutZ[idx];
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = idx;
      }
    }

    // Refine continuously onto the two adjacent 5 m segments
    let bestSegD2 = Infinity;
    let bestSegIdx = bestIdx;
    let bestSegT = 0;
    for (let dir = -1; dir <= 0; dir++) {
      const i0 = (bestIdx + dir + LUT_COUNT) % LUT_COUNT;
      const i1 = (i0 + 1) % LUT_COUNT;
      const ax = lutX[i0];
      const az = lutZ[i0];
      const vx = lutX[i1] - ax;
      const vz = lutZ[i1] - az;
      const vLen2 = vx * vx + vz * vz;
      const t = vLen2 > 1e-6 ? clamp01(((wx - ax) * vx + (wz - az) * vz) / vLen2) : 0;
      const px = ax + vx * t;
      const pz = az + vz * t;
      const dx = wx - px;
      const dz = wz - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestSegD2) {
        bestSegD2 = d2;
        bestSegIdx = i0;
        bestSegT = t;
      }
    }

    const i0 = bestSegIdx;
    const i1 = (i0 + 1) % LUT_COUNT;
    const px = lerp(lutX[i0], lutX[i1], bestSegT);
    const pz = lerp(lutZ[i0], lutZ[i1], bestSegT);
    const py = lerp(lutY[i0], lutY[i1], bestSegT);
    const rxRaw = lerp(lutRX[i0], lutRX[i1], bestSegT);
    const rzRaw = lerp(lutRZ[i0], lutRZ[i1], bestSegT);
    const rLen = Math.hypot(rxRaw, rzRaw);
    const rx = rLen > 1e-6 ? rxRaw / rLen : lutRX[i0];
    const rz = rLen > 1e-6 ? rzRaw / rLen : lutRZ[i0];

    const dx = wx - px;
    const dz = wz - pz;
    const absDist = Math.sqrt(bestSegD2);
    const localDot = dx * rx + dz * rz;

    let dLat = localDot;
    if (absDist > 34.0) {
      const polySign = isInsideClosedSpline(wx, wz) ? -1.0 : 1.0;
      const signedDist = polySign * absDist;
      const blend = smoothstep(34.0, 52.0, absDist);
      dLat = lerp(localDot, signedDist, blend);
    }

    const s0 = lutS[i0];
    let s1 = lutS[i1];
    if (s1 < s0) s1 += RIO_SPLINE_LENGTH_METERS;
    const sInterp = (s0 + (s1 - s0) * bestSegT) % RIO_SPLINE_LENGTH_METERS;

    proj.s = sInterp;
    proj.yRoad = py;
    proj.halfRoadW = lerp(lutHalfRoad[i0], lutHalfRoad[i1], bestSegT);
    proj.wallHalfW = lerp(lutWallHalf[i0], lutWallHalf[i1], bestSegT);
    proj.dLat = dLat;
    proj.absDist = absDist;
  };

  // 2. Allocate grid buffers
  const cols = GRID_SEGS_X + 1; // 181
  const rows = GRID_SEGS_Z + 1; // 181
  const vertexCount = cols * rows; // 32,761 (< 65,535 -> fits Uint16Array)
  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const colors = new Float32Array(vertexCount * 3);

  // Per-vertex cached metadata for accurate coloring & portal-aperture culling
  const vDLat = new Float32Array(vertexCount);
  const vHalfRoad = new Float32Array(vertexCount);
  const vInS2 = new Float32Array(vertexCount);
  const vInUrban = new Float32Array(vertexCount);
  const vOnTunnelRoof = new Uint8Array(vertexCount);
  const vHeightGrid = new Float32Array(vertexCount);

  let minY = Infinity;
  let maxY = -Infinity;
  let minTunnelClearanceM = Infinity;

  // 3. Evaluate continuous continental heightfield y(x, z)
  for (let iz = 0; iz < rows; iz++) {
    const vzFrac = iz / GRID_SEGS_Z;
    const wz = minZ + vzFrac * spanZ;
    const rowOff = iz * cols;

    for (let ix = 0; ix < cols; ix++) {
      const vxFrac = ix / GRID_SEGS_X;
      const wx = minX + vxFrac * spanX;
      const vi = rowOff + ix;

      projectOntoSpline(wx, wz);
      const s = proj.s;
      const yRoad = proj.yRoad;
      const halfRoadW = proj.halfRoadW;
      const wallHalfW = proj.wallHalfW;
      const dLat = proj.dLat;

      const nFbm = fbm3(wx, wz);
      const nRidge = ridge3(wx, wz);

      // Sector weights
      const inS2 =
        smoothstep(2705.0, 2825.0, s) * (1.0 - smoothstep(5015.0, 5115.0, s));
      const bridgeMask =
        smoothstep(bridgeStartS - 38.0, bridgeStartS + 14.0, s) *
        (1.0 - smoothstep(bridgeEndS - 14.0, bridgeEndS + 38.0, s));
      const inUrban = clamp01(1.0 - Math.max(inS2, bridgeMask));

      const corridorEdge = halfRoadW + 4.5;
      const beachEdge = halfRoadW + 2.0;
      let y = yRoad - 0.18;

      if (dLat > halfRoadW) {
        // SEA SIDE (+R):
        // - In beach/coastal zones (S1/S3): strictly <= yRoad - 0.65 m for all dLat >= halfRoadW + 2.0 m,
        //   descending smoothly to seaFloorY = yAgua - 18.0 m (ZERO green triangles poking through sand!)
        const tVerge = smoothstep(halfRoadW, beachEdge, dLat);
        const yBeachDropStart = lerp(yRoad - 0.18, yRoad - 0.65, tVerge);
        const tBeach = smoothstep(beachEdge, halfRoadW + 56.0, dLat);
        const yBeachSea =
          dLat <= beachEdge
            ? yBeachDropStart
            : lerp(yRoad - 0.65, seaFloorY, Math.pow(tBeach, 0.65));

        if (inS2 > 0.01) {
          // Serra da Tijuca steep rainforest slope plunging smoothly to seabed
          const tCliff = smoothstep(corridorEdge, corridorEdge + 142.0, dLat);
          const cliffMid = Math.sin(tCliff * Math.PI);
          const ySerraSea =
            dLat <= corridorEdge
              ? yRoad - 0.18
              : lerp(yRoad - 0.24, seaFloorY, tCliff) + nFbm * 3.8 * cliffMid;
          y = lerp(yBeachSea, ySerraSea, inS2);
        } else {
          y = yBeachSea;
        }
      } else if (dLat < -corridorEdge) {
        // CONTINENTAL / URBAN SIDE (-R)
        const inlandFromRoad = -dLat - corridorEdge; // > 0

        // (a) Urban belt (Copacabana / Barra): solid ground strictly below cross-streets (yRoad - 0.015) & gardens (-0.035)
        //     Flat yRoad - 0.24 out to dLat = -76 m, rising gently to +0.85..+1.15 m across [-76..-92 m]
        const urbanRiseT = smoothstep(76.0, 92.0, -dLat);
        const yUrbanFlat = lerp(yRoad - 0.24, yRoad + 0.90 + nFbm * 0.30, urbanRiseT);

        // (b) Serra da Tijuca (-R): immediate organic climb into forested mountain wall hugging the touge road
        const serraWallT = smoothstep(0.0, 58.0, inlandFromRoad);
        const ySerraSlope =
          yRoad - 0.20 + serraWallT * (20.0 + nRidge * 18.0 + (nFbm * 0.5 + 0.5) * 10.0);

        const yNearInland = lerp(yUrbanFlat, ySerraSlope, inS2);

        // (c) Central Maciço da Tijuca massif (dLat < -90 m): continuous 26..128 m peaks unifying the entire continent
        if (dLat < -90.0) {
          const deepInland = -dLat - 90.0;
          const massifBlend = smoothstep(0.0, 210.0, deepInland);
          const peakLift = 26.0 + (nRidge * 0.72 + (nFbm * 0.5 + 0.5) * 0.28) * 102.0;
          const massifBaseY = Math.max(yNearInland, 0.95);
          y = massifBaseY + peakLift * massifBlend;
        } else {
          y = yNearInland;
        }
      }

      // 3b. Lagoon Bridge Open-Water Channel (s = 5100..5500 m): preserve open lagoon under bridge & around Ilha dos Pescadores
      if (bridgeMask > 0.001) {
        const channelWeight = smoothstep(-195.0, -112.0, dLat) * bridgeMask;
        y = lerp(y, seaFloorY, channelWeight);
      }

      // 3c. Organic Continental Mountain Massifs over Tunnel 1 (2440..2740) & Tunnel 2 (6930..7210)
      //     - Wide lateral mountain skirt out to |dLat| >= halfRoadW + 38 m on BOTH sides (including ±25 m portal margins)
      //       descending smoothly in rocky/forested cliff to yAgua - 18 m (eliminates ALL blue ocean leaks beside portals!)
      //     - Inner track corridor (|dLat| <= halfRoadW + 3.5 m) stays 100% unobstructed at entrances & exits
      let onTunnelRoof = 0;
      for (let ti = 0; ti < tunnels.length; ti++) {
        const tun = tunnels[ti];
        const vaultH = tun.vaultHeightM ?? 9.55;
        const isJoatinga = ti === 1;

        // Full-strength longitudinal skirt covering [startS - 25 m .. endS + 25 m], tapering organically to ±52 m
        const flankLongMask =
          smoothstep(tun.startS - 52.0, tun.startS - 25.0, s) *
          (1.0 - smoothstep(tun.endS + 25.0, tun.endS + 52.0, s));

        if (flankLongMask > 0.001) {
          const insideTubeStrict = s >= tun.startS + 3.0 && s <= tun.endS - 3.0;
          const absDLat = Math.abs(dLat);
          const portalCorridorW = halfRoadW + 3.5; // 10.3 m exact clear corridor at portal mouths
          const inRoadCorridor = absDLat <= portalCorridorW;

          // Organic mountain ridge height: guaranteed >= yRoad + vaultH + 8.5 m (>= 18.05 m above yRoad)
          const ridgeVar =
            fbm3(wx * 1.35 + ti * 77.0, wz * 1.35 - ti * 53.0) * 4.5 +
            ridge3(wx * 1.2 - ti * 31.0, wz * 1.2 + ti * 61.0) * 11.5;
          const crestBaseH = (isJoatinga ? 25.5 : 22.5) + Math.max(0.0, ridgeVar + 3.5);
          const minSafeCrestH = vaultH + 8.5;
          const crestY = yRoad + Math.max(minSafeCrestH, crestBaseH);

          // Wide lateral rocky/green mountain shoulder staying well above sea level out to |dLat| = halfRoadW + 38 m,
          // then descending smoothly to seaFloorY = -19.35 m across [halfRoadW + 38 .. halfRoadW + 118 m]
          const shoulderOuterLat = halfRoadW + 38.0;
          const toeOuterLat = halfRoadW + 118.0;
          const shoulderY = yRoad + (isJoatinga ? 12.5 : 10.5) + Math.max(0.0, ridgeVar * 0.45);
          const innerSlopeT = smoothstep(portalCorridorW + 4.0, shoulderOuterLat, absDLat);
          const outerDropT = smoothstep(shoulderOuterLat, toeOuterLat, absDLat);
          const flankTargetY =
            absDLat <= shoulderOuterLat
              ? lerp(crestY, shoulderY, innerSlopeT)
              : lerp(shoulderY, seaFloorY, outerDropT);

          if (insideTubeStrict && inRoadCorridor) {
            // Directly above tunnel interior vault -> full mountain crest with >= 8.5 m clearance above vault
            const tubeY = Math.max(y, crestY);
            const clearance = tubeY - (yRoad + vaultH);
            if (clearance < minTunnelClearanceM) {
              minTunnelClearanceM = clearance;
            }
            y = tubeY;
            onTunnelRoof = 1;
          } else if (!inRoadCorridor) {
            // Mountain flanks outside the open portal corridor (|dLat| > halfRoadW + 3.5 m)
            const throatExit = smoothstep(portalCorridorW, portalCorridorW + 5.5, absDLat);
            const flankEnv = insideTubeStrict ? 1.0 : flankLongMask * throatExit;
            if (flankEnv > 0.001 && flankTargetY > y) {
              y = lerp(y, flankTargetY, flankEnv);
              if (insideTubeStrict && absDLat <= shoulderOuterLat) {
                onTunnelRoof = 1;
              }
            }
          }
        }
      }

      const pOff = vi * 3;
      positions[pOff] = wx;
      positions[pOff + 1] = y;
      positions[pOff + 2] = wz;

      // World-space UVs: 1 seamless micro-relief repeat every 45.0 m
      const uvOff = vi * 2;
      uvs[uvOff] = wx / 45.0;
      uvs[uvOff + 1] = wz / 45.0;

      vHeightGrid[vi] = y;
      vDLat[vi] = dLat;
      vHalfRoad[vi] = halfRoadW;
      vInS2[vi] = inS2;
      vInUrban[vi] = inUrban;
      vOnTunnelRoof[vi] = onTunnelRoof;

      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  // 4. Build index buffer, omitting ONLY the tiny handful of quads straddling the 4 tunnel portal mouths
  //    so 100% of tunnel entrances/exits remain completely unobstructed while preserving 1 single draw call.
  const maxIndices = GRID_SEGS_X * GRID_SEGS_Z * 6;
  const rawIndices = new Uint16Array(maxIndices);
  let idxPtr = 0;
  let omittedPortalQuads = 0;

  for (let iz = 0; iz < GRID_SEGS_Z; iz++) {
    const r0 = iz * cols;
    const r1 = r0 + cols;
    for (let ix = 0; ix < GRID_SEGS_X; ix++) {
      const a0 = r0 + ix;
      const b0 = a0 + 1;
      const a1 = r1 + ix;
      const b1 = a1 + 1;

      const y00 = vHeightGrid[a0];
      const y10 = vHeightGrid[b0];
      const y01 = vHeightGrid[a1];
      const y11 = vHeightGrid[b1];

      const qMinY = Math.min(y00, y10, y01, y11);
      const qMaxY = Math.max(y00, y10, y01, y11);

      let skipPortalQuad = false;
      if (qMaxY - qMinY > 8.0) {
        const cx =
          (positions[a0 * 3] + positions[b0 * 3] + positions[a1 * 3] + positions[b1 * 3]) * 0.25;
        const cz =
          (positions[a0 * 3 + 2] +
            positions[b0 * 3 + 2] +
            positions[a1 * 3 + 2] +
            positions[b1 * 3 + 2]) *
          0.25;

        for (let pi = 0; pi < portalCenters.length; pi++) {
          const pc = portalCenters[pi];
          const dx = cx - pc.x;
          const dz = cz - pc.z;
          if (dx * dx + dz * dz < 34.0 * 34.0) {
            const hasThroat =
              (y00 < pc.yRoad + 5.0 && Math.abs(vDLat[a0]) <= pc.wallHalfW + 2.5) ||
              (y10 < pc.yRoad + 5.0 && Math.abs(vDLat[b0]) <= pc.wallHalfW + 2.5) ||
              (y01 < pc.yRoad + 5.0 && Math.abs(vDLat[a1]) <= pc.wallHalfW + 2.5) ||
              (y11 < pc.yRoad + 5.0 && Math.abs(vDLat[b1]) <= pc.wallHalfW + 2.5);
            const hasRoof =
              vOnTunnelRoof[a0] === 1 ||
              vOnTunnelRoof[b0] === 1 ||
              vOnTunnelRoof[a1] === 1 ||
              vOnTunnelRoof[b1] === 1 ||
              qMaxY > pc.yRoad + 12.0;
            if (hasThroat && hasRoof) {
              skipPortalQuad = true;
              break;
            }
          }
        }
      }

      if (skipPortalQuad) {
        omittedPortalQuads++;
        continue;
      }

      // Upward-facing (+Y) winding: (a0, a1, b0), (b0, a1, b1)
      rawIndices[idxPtr++] = a0;
      rawIndices[idxPtr++] = a1;
      rawIndices[idxPtr++] = b0;
      rawIndices[idxPtr++] = b0;
      rawIndices[idxPtr++] = a1;
      rawIndices[idxPtr++] = b1;
    }
  }

  const indices = rawIndices.subarray(0, idxPtr);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();

  // 5. Slope & Altitude Vertex Colors (Three.js sRGB -> Linear via THREE.Color.setHex)
  const normAttr = geometry.attributes.normal as THREE.BufferAttribute;

  const cSand = new THREE.Color(0xd8c69c);
  const cUrbanGray = new THREE.Color(0x6d7278);
  const cUrbanGreen = new THREE.Color(0x4e6b48);
  const cForestDark = new THREE.Color(0x2c5726);
  const cForestMid = new THREE.Color(0x3e6d31);
  const cRockDark = new THREE.Color(0x4b4f54);
  const cRockLight = new THREE.Color(0x5e6166);
  const cSeaBed = new THREE.Color(0x274449);

  const cWork = new THREE.Color();
  const cSecondary = new THREE.Color();

  for (let vi = 0; vi < vertexCount; vi++) {
    const pOff = vi * 3;
    const wx = positions[pOff];
    const y = positions[pOff + 1];
    const wz = positions[pOff + 2];
    const ny = normAttr.getY(vi);

    const dLat = vDLat[vi];
    const halfRoadW = vHalfRoad[vi];
    const inS2 = vInS2[vi];
    const inUrban = vInUrban[vi];
    const onTunnelRoof = vOnTunnelRoof[vi];

    const nFbm = fbm3(wx * 1.15, wz * 1.15);
    const nMicro = valueNoise2D(wx * 0.015 + 3.1, wz * 0.015 - 5.7);
    const forestT = clamp01(0.48 + nFbm * 0.34 + nMicro * 0.14 + smoothstep(35.0, 120.0, y) * 0.12);

    // Base Atlantic Forest canopy palette (#2c5726 .. #3e6d31)
    cWork.copy(cForestDark).lerp(cForestMid, forestT);

    // Urban continental belt behind Copacabana & Barra: soft concrete gray (#6d7278) + green park pockets (#4e6b48)
    if (inUrban > 0.05 && dLat < 0.0 && dLat > -110.0 && onTunnelRoof === 0) {
      const urbanMask =
        inUrban *
        (1.0 - smoothstep(82.0, 108.0, -dLat)) *
        (1.0 - smoothstep(10.0, 22.0, y));
      const parkPocket = smoothstep(0.10, 0.55, nFbm + nMicro * 0.35);
      cSecondary.copy(cUrbanGray).lerp(cUrbanGreen, parkPocket * 0.72);
      cWork.lerp(cSecondary, clamp01(urbanMask));
    }

    // Track corridor floor directly under asphalt/curbs: neutral urban stone/concrete gray
    if (Math.abs(dLat) <= halfRoadW + 4.5 && onTunnelRoof === 0 && y > oceanY - 1.0) {
      const corridorMask = 1.0 - smoothstep(halfRoadW + 1.5, halfRoadW + 4.8, Math.abs(dLat));
      cWork.lerp(cUrbanGray, corridorMask * (0.75 * inUrban + 0.35 * inS2));
    }

    // Coastal beach sand band on +R (S1 & S3, low altitude, outside tunnel mountains)
    if (dLat > halfRoadW + 1.0 && inS2 < 0.75 && onTunnelRoof === 0 && y < 5.5) {
      const sandMask =
        (1.0 - inS2) *
        smoothstep(halfRoadW + 1.0, halfRoadW + 7.5, dLat) *
        (1.0 - smoothstep(1.8, 5.2, y)) *
        smoothstep(oceanY - 3.2, oceanY - 0.3, y);
      cWork.lerp(cSand, clamp01(sandMask));
    }

    // Submerged seabed tone below ocean surface
    if (y < oceanY - 1.5) {
      const subMask = 1.0 - smoothstep(oceanY - 7.5, oceanY - 1.5, y);
      cWork.lerp(cSeaBed, subMask);
    }

    // Steep exposed granite rock faces (normal.y < 0.74 -> #4b4f54 .. #5e6166)
    if (ny < 0.76 && y > oceanY - 3.0) {
      const rockMask = 1.0 - smoothstep(0.56, 0.76, ny);
      const rockShade = clamp01(0.45 + nFbm * 0.35 + nMicro * 0.2);
      cSecondary.copy(cRockDark).lerp(cRockLight, rockShade);
      cWork.lerp(cSecondary, rockMask);
    }

    colors[pOff] = cWork.r;
    colors[pOff + 1] = cWork.g;
    colors[pOff + 2] = cWork.b;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();

  const texture = createTerrainMicroReliefTexture();
  const material = new THREE.MeshStandardMaterial({
    map: texture,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.22,
    fog: true,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'rioContinentalTerrain';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false; // Single continent spanning entire horizon; always visible, 1 draw call
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = -2;
  mesh.updateMatrix();

  // Fast O(1) bilinear heightfield & signed-track-distance samplers
  const sampleHeight = (wx: number, wz: number): number => {
    const fx = clamp01((wx - minX) / spanX) * GRID_SEGS_X;
    const fz = clamp01((wz - minZ) / spanZ) * GRID_SEGS_Z;
    const ix0 = Math.min(GRID_SEGS_X - 1, Math.floor(fx));
    const iz0 = Math.min(GRID_SEGS_Z - 1, Math.floor(fz));
    const tx = fx - ix0;
    const tz = fz - iz0;
    const r0 = iz0 * cols;
    const r1 = r0 + cols;
    const h00 = vHeightGrid[r0 + ix0];
    const h10 = vHeightGrid[r0 + ix0 + 1];
    const h01 = vHeightGrid[r1 + ix0];
    const h11 = vHeightGrid[r1 + ix0 + 1];
    return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz);
  };

  const sampleSignedTrackDist = (wx: number, wz: number): number => {
    const fx = clamp01((wx - minX) / spanX) * GRID_SEGS_X;
    const fz = clamp01((wz - minZ) / spanZ) * GRID_SEGS_Z;
    const ix0 = Math.min(GRID_SEGS_X - 1, Math.floor(fx));
    const iz0 = Math.min(GRID_SEGS_Z - 1, Math.floor(fz));
    const tx = fx - ix0;
    const tz = fz - iz0;
    const r0 = iz0 * cols;
    const r1 = r0 + cols;
    const d00 = vDLat[r0 + ix0];
    const d10 = vDLat[r0 + ix0 + 1];
    const d01 = vDLat[r1 + ix0];
    const d11 = vDLat[r1 + ix0 + 1];
    return lerp(lerp(d00, d10, tx), lerp(d01, d11, tx), tz);
  };

  return {
    mesh,
    geometry,
    material,
    texture,
    sampleHeight,
    sampleSignedTrackDist,
    stats: {
      gridSegsX: GRID_SEGS_X,
      gridSegsZ: GRID_SEGS_Z,
      vertexCount,
      triangleCount: Math.floor(indices.length / 3),
      drawCalls: 1,
      minY,
      maxY,
      minTunnelClearanceM: Number.isFinite(minTunnelClearanceM) ? minTunnelClearanceM : 8.5,
      omittedPortalQuads,
      bounds: { minX, maxX, minZ, maxZ },
    },
  };
}

// ============================================================================
// MORRO DO SUMARÉ — COMPLEXO DE TORRES DE TELECOMUNICAÇÃO, ENERGIA & TRANSMISSORES
// - 5 Torres de Telecom/TV (36..62 m) + Sites Técnicos com Base Enterrada + Parabólicas
// - 2 Torres de Energia em Aço Galvanizado (28..34 m) com 2 Travessas (>= 0.65 m)
// - 7 Balizadores Aéreos Emissivos (ZERO PointLights / SpotLights)
// - Total: 4 Draw Calls estáticos com frustumCulled = true e dispose() completo
// ============================================================================

function mergePartGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  for (let i = 0; i < parts.length; i++) {
    const g = parts[i];
    const posAttr = g.attributes.position;
    totalVerts += posAttr.count;
    totalIndices += g.index ? g.index.count : posAttr.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (let i = 0; i < parts.length; i++) {
    const g = parts[i];
    const posAttr = g.attributes.position as THREE.BufferAttribute;
    const normAttr = g.attributes.normal as THREE.BufferAttribute | undefined;
    const uvAttr = g.attributes.uv as THREE.BufferAttribute | undefined;
    const count = posAttr.count;

    positions.set(posAttr.array as Float32Array, vOffset * 3);
    if (normAttr) {
      normals.set(normAttr.array as Float32Array, vOffset * 3);
    } else {
      for (let k = 0; k < count; k++) {
        normals[(vOffset + k) * 3 + 1] = 1.0;
      }
    }
    if (uvAttr) {
      uvs.set(uvAttr.array as Float32Array, vOffset * 2);
    }

    if (g.index) {
      const idxArr = g.index.array;
      for (let k = 0; k < idxArr.length; k++) {
        indices[iOffset++] = idxArr[k] + vOffset;
      }
    } else {
      for (let k = 0; k < count; k++) {
        indices[iOffset++] = vOffset + k;
      }
    }

    vOffset += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  return merged;
}

// Procedural mipmapped aviation red/white lattice texture for Morro do Sumaré TV/Telecom towers
function createSumareTelecomLatticeTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // 8 alternating horizontal aviation red (#c92a2a) and white (#eef1f4) bands
    const bands = 8;
    const bandH = h / bands;
    for (let b = 0; b < bands; b++) {
      ctx.fillStyle = b % 2 === 0 ? '#c92a2a' : '#eef1f4';
      ctx.fillRect(0, b * bandH, w, bandH + 1);
    }

    // Crisp dark steel interior depth & X-bracing diagonals (thick strokes prevent sub-pixel shimmer without AA)
    ctx.strokeStyle = 'rgba(28, 34, 42, 0.34)';
    ctx.lineWidth = 10;
    for (let b = 0; b < bands; b++) {
      const y0 = b * bandH;
      const y1 = y0 + bandH;
      ctx.beginPath();
      ctx.moveTo(14, y0 + 4);
      ctx.lineTo(w - 14, y1 - 4);
      ctx.moveTo(w - 14, y0 + 4);
      ctx.lineTo(14, y1 - 4);
      ctx.stroke();

      // Horizontal truss rings
      ctx.fillStyle = b % 2 === 0 ? '#9e2020' : '#cfd6de';
      ctx.fillRect(0, y0, w, 7);
    }

    // Heavy vertical corner legs
    ctx.fillStyle = 'rgba(20, 26, 34, 0.28)';
    ctx.fillRect(0, 0, 18, h);
    ctx.fillRect(w - 18, 0, 18, h);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// Procedural concrete transmitter shelter texture (#cfd4da with ventilation louvers & service door)
function createSumareShelterTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Technical light gray concrete base (#cfd4da)
    ctx.fillStyle = '#cfd4da';
    ctx.fillRect(0, 0, size, size);

    // Concrete panel joints & subtle weathering
    ctx.fillStyle = '#b9c0c8';
    ctx.fillRect(0, 0, size, 16);
    ctx.fillRect(0, size - 24, size, 24);
    ctx.strokeStyle = 'rgba(72, 80, 90, 0.26)';
    ctx.lineWidth = 3;
    for (let x = 64; x < size; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 16);
      ctx.lineTo(x, size - 24);
      ctx.stroke();
    }

    // Technical steel service door (left-center)
    ctx.fillStyle = '#5a636e';
    ctx.fillRect(26, 86, 54, 146);
    ctx.fillStyle = '#434b54';
    ctx.fillRect(32, 92, 42, 134);
    ctx.fillStyle = '#d4dbe2';
    ctx.fillRect(66, 158, 5, 14);

    // Industrial HVAC ventilation louver grilles (right side)
    ctx.fillStyle = '#384049';
    ctx.fillRect(112, 74, 114, 72);
    ctx.fillStyle = '#6c7580';
    for (let ly = 82; ly < 142; ly += 10) {
      ctx.fillRect(118, ly, 102, 5);
    }

    // Equipment junction box & warning stripe
    ctx.fillStyle = '#8b949e';
    ctx.fillRect(120, 166, 44, 38);
    ctx.fillStyle = '#c92a2a';
    ctx.fillRect(178, 174, 36, 10);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createMorroDoSumareComplex(options: MorroDoSumareOptions): MorroDoSumareResult {
  const { sampleTerrainHeight, sampleSignedTrackDist, corcovadoX, corcovadoZ } = options;

  // 1. Discover real ridge-crest sites around Corcovado (120..380 m distance, yTerrain >= 45 m, deep inland dLat <= -115 m)
  interface RidgeCandidate {
    x: number;
    z: number;
    y: number;
    distCorc: number;
  }
  const candidates: RidgeCandidate[] = [];
  const azSteps = 36;
  const radii = [155, 180, 205, 230, 255, 280, 305, 330, 355];

  for (let ri = 0; ri < radii.length; ri++) {
    const r = radii[ri];
    for (let ai = 0; ai < azSteps; ai++) {
      const ang = (ai / azSteps) * Math.PI * 2.0;
      const wx = corcovadoX + Math.cos(ang) * r;
      const wz = corcovadoZ + Math.sin(ang) * r;
      const dLat = sampleSignedTrackDist(wx, wz);
      if (dLat > -115.0) continue; // Keep strictly deep inside continental ridge, far from track
      const yT = sampleTerrainHeight(wx, wz);
      if (yT < 45.0) continue; // Strictly yTerrain >= 45 m
      candidates.push({ x: wx, z: wz, y: yT, distCorc: r });
    }
  }

  // Sort by highest ridge elevation first (authentic Morro do Sumaré ridge-crest siting)
  candidates.sort((a, b) => b.y - a.y);

  const selectedTelecom: RidgeCandidate[] = [];
  const selectedEnergy: RidgeCandidate[] = [];
  const minSiteSpacingSq = 56.0 * 56.0;

  const isSpacedFromAll = (c: RidgeCandidate): boolean => {
    for (let i = 0; i < selectedTelecom.length; i++) {
      const dx = c.x - selectedTelecom[i].x;
      const dz = c.z - selectedTelecom[i].z;
      if (dx * dx + dz * dz < minSiteSpacingSq) return false;
    }
    for (let i = 0; i < selectedEnergy.length; i++) {
      const dx = c.x - selectedEnergy[i].x;
      const dz = c.z - selectedEnergy[i].z;
      if (dx * dx + dz * dz < minSiteSpacingSq) return false;
    }
    return true;
  };

  // Pick 5 highest spaced ridge crests for Telecom / TV Towers (155..355 m from Corcovado)
  for (let i = 0; i < candidates.length && selectedTelecom.length < 5; i++) {
    const c = candidates[i];
    if (c.distCorc >= 155 && c.distCorc <= 355 && isSpacedFromAll(c)) {
      selectedTelecom.push(c);
    }
  }

  // Pick 2 adjacent ridge-flank sites for High-Voltage Galvanized Energy Towers (preferring slightly lower flank >= 45 m)
  for (let i = Math.floor(candidates.length * 0.25); i < candidates.length && selectedEnergy.length < 2; i++) {
    const c = candidates[i];
    if (c.distCorc >= 170 && c.distCorc <= 365 && isSpacedFromAll(c)) {
      selectedEnergy.push(c);
    }
  }
  // Fallback sweep from top if ridge band is compact
  for (let i = 0; i < candidates.length && selectedEnergy.length < 2; i++) {
    const c = candidates[i];
    if (isSpacedFromAll(c)) {
      selectedEnergy.push(c);
    }
  }

  const telecomHeights = [62.0, 54.0, 48.0, 42.0, 36.0];
  const energyHeights = [34.0, 28.0];
  const foundationDepthM = 4.5; // Buried strictly down to yTerrain - 4.5 m (ZERO floating on slopes)

  const sites: SumareSiteInfo[] = [];
  const buildingParts: THREE.BufferGeometry[] = [];
  const telecomParts: THREE.BufferGeometry[] = [];
  const steelParts: THREE.BufferGeometry[] = [];
  const beaconCoords: Array<{ x: number; y: number; z: number }> = [];

  // 2. Build 5 Telecom / TV Transmitter Sites (Concrete Shelter + Buried Foundation + Tapered Red/White Tower + Dish)
  for (let i = 0; i < selectedTelecom.length; i++) {
    const s = selectedTelecom[i];
    const towerH = telecomHeights[i % telecomHeights.length];
    const yBase = s.y - foundationDepthM;
    const siteYaw = Math.atan2(corcovadoX - s.x, corcovadoZ - s.z) + (i - 2) * 0.35;
    const cosY = Math.cos(siteYaw);
    const sinY = Math.sin(siteYaw);

    sites.push({
      id: `SUMARE-TV-${i + 1}`,
      type: 'telecom',
      x: s.x,
      z: s.z,
      yTerrain: s.y,
      yBase,
      towerHeightM: towerH,
      distFromCorcovadoM: s.distCorc,
    });

    // (a) Concrete Base + Technical Transmitter/Server Building (7.0 x 5.0 m, 4.2 m above terrain, buried to yTerrain - 4.5 m)
    const shelterTotalH = 4.2 + foundationDepthM; // 8.7 m solid block
    const shelterOffX = 4.8 * cosY;
    const shelterOffZ = -4.8 * sinY;
    const shelterX = s.x + shelterOffX;
    const shelterZ = s.z + shelterOffZ;
    const shelterG = new THREE.BoxGeometry(7.0, shelterTotalH, 5.0);
    shelterG.rotateY(siteYaw);
    shelterG.translate(shelterX, yBase + shelterTotalH * 0.5, shelterZ);
    buildingParts.push(shelterG);

    // Concrete tower foundation pad (5.2 x 5.2 m, buried to yTerrain - 4.5 m, top at yTerrain + 0.8 m)
    const padH = 0.8 + foundationDepthM;
    const padG = new THREE.BoxGeometry(5.2, padH, 5.2);
    padG.rotateY(siteYaw);
    padG.translate(s.x, yBase + padH * 0.5, s.z);
    buildingParts.push(padG);

    // (b) Tapered Square Aviation Red/White Telecom/TV Tower (base 2.8 m -> top 0.85 m, heights 36..62 m)
    //     4-sided CylinderGeometry rotated 45 deg forms an exact square prism with radius = width / sqrt(2)
    const rBot = (2.8 * Math.SQRT2) * 0.5;
    const rTop = (0.85 * Math.SQRT2) * 0.5;
    const shaftTotalH = towerH + 1.5; // anchored into concrete pad
    const shaftG = new THREE.CylinderGeometry(rTop, rBot, shaftTotalH, 4, 1);
    shaftG.rotateY(Math.PI * 0.25 + siteYaw);
    shaftG.translate(s.x, s.y - 1.5 + shaftTotalH * 0.5, s.z);
    telecomParts.push(shaftG);

    // Sturdy anti-aliasing steel transmitter platforms at 56% and 82% height (thickness 0.70 m >= 0.55 m)
    const platFracs = [0.56, 0.82];
    for (let pi = 0; pi < platFracs.length; pi++) {
      const fH = platFracs[pi];
      const platW = lerp(3.8, 2.2, fH);
      const platG = new THREE.BoxGeometry(platW, 0.70, platW);
      platG.rotateY(siteYaw);
      platG.translate(s.x, s.y + towerH * fH, s.z);
      steelParts.push(platG);
    }

    // (c) Microwave Parabolic Dish Antenna (radius 1.2 m, thick pedestal mast >= 0.62 m) mounted atop technical shelter
    const dishX = shelterX - 1.6 * cosY;
    const dishZ = shelterZ + 1.6 * sinY;
    const dishBaseY = s.y + 4.2;
    const mastG = new THREE.CylinderGeometry(0.32, 0.36, 2.2, 6);
    mastG.translate(dishX, dishBaseY + 1.1, dishZ);
    steelParts.push(mastG);

    const dishG = new THREE.CylinderGeometry(1.2, 0.28, 0.65, 12);
    dishG.rotateX(Math.PI * 0.42);
    dishG.rotateY(siteYaw + Math.PI * 0.5);
    dishG.translate(dishX, dishBaseY + 2.35, dishZ);
    steelParts.push(dishG);

    // (d) Top red aviation beacon coordinate (radius 0.65 m)
    beaconCoords.push({ x: s.x, y: s.y + towerH + 0.55, z: s.z });
  }

  // 3. Build 2 Galvanized Steel Energy Towers on Adjacent Ridge Flank (28..34 m, 2 crossarms 7.5 m x 0.72 m >= 0.65 m)
  for (let i = 0; i < selectedEnergy.length; i++) {
    const s = selectedEnergy[i];
    const towerH = energyHeights[i % energyHeights.length];
    const yBase = s.y - foundationDepthM;
    const yaw = Math.atan2(corcovadoX - s.x, corcovadoZ - s.z) + Math.PI * 0.5;

    sites.push({
      id: `SUMARE-PWR-${i + 1}`,
      type: 'energy',
      x: s.x,
      z: s.z,
      yTerrain: s.y,
      yBase,
      towerHeightM: towerH,
      distFromCorcovadoM: s.distCorc,
    });

    // Buried concrete footing plinth (4.2 x 4.2 m, down to yTerrain - 4.5 m)
    const footH = 0.6 + foundationDepthM;
    const footG = new THREE.BoxGeometry(4.2, footH, 4.2);
    footG.rotateY(yaw);
    footG.translate(s.x, yBase + footH * 0.5, s.z);
    buildingParts.push(footG);

    // Tapered galvanized steel body (base 2.6 m -> top 0.9 m)
    const rBot = (2.6 * Math.SQRT2) * 0.5;
    const rTop = (0.9 * Math.SQRT2) * 0.5;
    const bodyTotalH = towerH + 1.5;
    const bodyG = new THREE.CylinderGeometry(rTop, rBot, bodyTotalH, 4, 1);
    bodyG.rotateY(Math.PI * 0.25 + yaw);
    bodyG.translate(s.x, s.y - 1.5 + bodyTotalH * 0.5, s.z);
    steelParts.push(bodyG);

    // 2 Horizontal Crossarms (width 7.5 m, thickness 0.72 m >= 0.65 m) + thick insulator pods (>= 0.65 m)
    const armFracs = [0.64, 0.86];
    for (let ai = 0; ai < armFracs.length; ai++) {
      const armY = s.y + towerH * armFracs[ai];
      const armG = new THREE.BoxGeometry(7.5, 0.72, 0.72);
      armG.rotateY(yaw);
      armG.translate(s.x, armY, s.z);
      steelParts.push(armG);

      // Chunky end insulator pods (0.68 m x 1.2 m x 0.68 m, zero thin wires)
      const cosA = Math.cos(yaw);
      const sinA = Math.sin(yaw);
      for (const side of [-1, 1] as const) {
        const px = s.x + side * 3.45 * cosA;
        const pz = s.z - side * 3.45 * sinA;
        const insG = new THREE.BoxGeometry(0.68, 1.2, 0.68);
        insG.rotateY(yaw);
        insG.translate(px, armY - 0.85, pz);
        steelParts.push(insG);
      }
    }

    // Top red aviation beacon coordinate
    beaconCoords.push({ x: s.x, y: s.y + towerH + 0.55, z: s.z });
  }

  // 4. Create exactly 4 static GPU draw calls (merged shelters, merged telecom towers, merged steel, instanced beacons)
  const group = new THREE.Group();
  group.name = 'morroDoSumareComplex';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  let drawCalls = 0;

  if (buildingParts.length > 0) {
    const shelterTex = createSumareShelterTexture();
    const shelterMat = new THREE.MeshStandardMaterial({
      map: shelterTex,
      color: 0xffffff,
      roughness: 0.85,
      metalness: 0.05,
      envMapIntensity: 0.25,
      fog: true,
    });
    const buildingGeom = mergePartGeometries(buildingParts);
    const buildingMesh = new THREE.Mesh(buildingGeom, shelterMat);
    buildingMesh.name = 'sumareTransmitterShelters';
    buildingMesh.frustumCulled = true;
    buildingMesh.castShadow = false;
    buildingMesh.receiveShadow = false;
    buildingMesh.matrixAutoUpdate = false;
    buildingMesh.updateMatrix();
    group.add(buildingMesh);
    geometries.push(buildingGeom);
    materials.push(shelterMat);
    textures.push(shelterTex);
    drawCalls++;
  }

  if (telecomParts.length > 0) {
    const telecomTex = createSumareTelecomLatticeTexture();
    const telecomMat = new THREE.MeshStandardMaterial({
      map: telecomTex,
      color: 0xffffff,
      roughness: 0.58,
      metalness: 0.30,
      envMapIntensity: 0.35,
      fog: true,
    });
    const telecomGeom = mergePartGeometries(telecomParts);
    const telecomMesh = new THREE.Mesh(telecomGeom, telecomMat);
    telecomMesh.name = 'sumareTelecomTowers';
    telecomMesh.frustumCulled = true;
    telecomMesh.castShadow = false;
    telecomMesh.receiveShadow = false;
    telecomMesh.matrixAutoUpdate = false;
    telecomMesh.updateMatrix();
    group.add(telecomMesh);
    geometries.push(telecomGeom);
    materials.push(telecomMat);
    textures.push(telecomTex);
    drawCalls++;
  }

  if (steelParts.length > 0) {
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x8d96a0,
      roughness: 0.55,
      metalness: 0.45,
      envMapIntensity: 0.40,
      fog: true,
    });
    const steelGeom = mergePartGeometries(steelParts);
    const steelMesh = new THREE.Mesh(steelGeom, steelMat);
    steelMesh.name = 'sumareEnergySteelAndDishes';
    steelMesh.frustumCulled = true;
    steelMesh.castShadow = false;
    steelMesh.receiveShadow = false;
    steelMesh.matrixAutoUpdate = false;
    steelMesh.updateMatrix();
    group.add(steelMesh);
    geometries.push(steelGeom);
    materials.push(steelMat);
    drawCalls++;
  }

  if (beaconCoords.length > 0) {
    const beaconGeom = new THREE.SphereGeometry(0.65, 8, 6);
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xff2222,
      emissive: 0xff2222,
      emissiveIntensity: 0.85,
      roughness: 0.35,
      metalness: 0.0,
      fog: true,
    });
    const beaconInst = new THREE.InstancedMesh(beaconGeom, beaconMat, beaconCoords.length);
    beaconInst.name = 'sumareAviationBeacons';
    const dummy = new THREE.Object3D();
    for (let i = 0; i < beaconCoords.length; i++) {
      const b = beaconCoords[i];
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      beaconInst.setMatrixAt(i, dummy.matrix);
    }
    beaconInst.instanceMatrix.needsUpdate = true;
    beaconInst.computeBoundingSphere();
    beaconInst.frustumCulled = true;
    beaconInst.castShadow = false;
    beaconInst.receiveShadow = false;
    beaconInst.matrixAutoUpdate = false;
    beaconInst.updateMatrix();
    group.add(beaconInst);
    geometries.push(beaconGeom);
    materials.push(beaconMat);
    drawCalls++;
  }

  group.matrixAutoUpdate = false;
  group.updateMatrix();

  return {
    group,
    geometries,
    materials,
    textures,
    sites,
    drawCalls,
  };
}
