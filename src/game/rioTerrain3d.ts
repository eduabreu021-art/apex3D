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

export interface RioHorizonOptions {
  readonly centerX: number;
  readonly centerZ: number;
  readonly paoX: number;
  readonly paoZ: number;
  readonly oceanY?: number;
}

export interface RioHorizonBridgeInfo {
  readonly centerX: number;
  readonly centerZ: number;
  readonly startX: number;
  readonly startZ: number;
  readonly endX: number;
  readonly endZ: number;
  readonly lengthM: number;
  readonly widthM: number;
  readonly approachDeckY: number;
  readonly centralSpanY: number;
  readonly pierSpacingM: number;
  readonly pierPairCount: number;
  readonly pierBaseY: number;
}

export interface RioHorizonResult {
  readonly group: THREE.Group;
  readonly geometries: readonly THREE.BufferGeometry[];
  readonly materials: readonly THREE.Material[];
  readonly textures: readonly THREE.Texture[];
  readonly drawCalls: number;
  readonly mountainRadiusM: number;
  readonly mountainMinPeakM: number;
  readonly mountainMaxPeakM: number;
  readonly bridge: RioHorizonBridgeInfo;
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

      // Widened non-tunnel road protection corridor:
      // - Strictly locked at y = yRoad - 0.55 m across |dLat| <= halfRoadW + 9.0 m (and proj.absDist <= halfRoadW + 9.0 m)
      // - Smooth transition between +9.0 m and +18.0 m so ZERO green terrain triangles ever pierce asphalt, shoulders or curbs
      //   even across tight Serra da Tijuca hairpins (~19 m grid cells)
      const roadProtectHalfW = halfRoadW + 9.0;
      const roadProtectOuterW = halfRoadW + 18.0;
      const beachEdge = halfRoadW + 2.0;
      const roadUnderY = yRoad - 0.55;
      let y = roadUnderY;

      if (dLat > halfRoadW) {
        // SEA SIDE (+R):
        // - In beach/coastal zones (S1/S3): strictly <= yRoad - 0.65 m for all dLat >= halfRoadW + 2.0 m,
        //   descending smoothly to seaFloorY = yAgua - 18.0 m (ZERO green triangles poking through sand!)
        const tVerge = smoothstep(halfRoadW, beachEdge, dLat);
        const yBeachDropStart = lerp(roadUnderY, yRoad - 0.68, tVerge);
        const tBeach = smoothstep(beachEdge, halfRoadW + 56.0, dLat);
        const yBeachSea =
          dLat <= beachEdge
            ? yBeachDropStart
            : lerp(yRoad - 0.68, seaFloorY, Math.pow(tBeach, 0.65));

        if (inS2 > 0.01) {
          // Serra da Tijuca sea slope: locked at yRoad - 0.55 m out to halfRoadW + 9.0 m,
          // smooth transition across +9.0..+18.0 m, then steep rainforest plunge to seabed
          const releaseSea = smoothstep(roadProtectHalfW, roadProtectOuterW, dLat);
          const tCliff = smoothstep(roadProtectHalfW, roadProtectOuterW + 135.0, dLat);
          const cliffMid = Math.sin(tCliff * Math.PI);
          const ySerraSeaRaw =
            lerp(roadUnderY, seaFloorY, tCliff) + nFbm * 3.8 * cliffMid * releaseSea;
          const ySerraSea =
            dLat <= roadProtectHalfW
              ? roadUnderY
              : Math.min(roadUnderY, lerp(roadUnderY, ySerraSeaRaw, releaseSea));
          y = lerp(yBeachSea, ySerraSea, inS2);
        } else {
          y = yBeachSea;
        }
      } else if (dLat < -roadProtectHalfW && proj.absDist > roadProtectHalfW) {
        // CONTINENTAL / URBAN SIDE (-R): strictly beyond halfRoadW + 9.0 m protection corridor
        const absDLat = Math.max(-dLat, proj.absDist);
        const protectReleaseT = smoothstep(roadProtectHalfW, roadProtectOuterW, absDLat);

        // (a) Urban belt (Copacabana / Barra): solid ground strictly below cross-streets (yRoad - 0.015) & gardens (-0.035)
        //     Flat yRoad - 0.28 out to dLat = -76 m, rising gently to +0.90 m across [-76..-92 m]
        const urbanRiseT = smoothstep(76.0, 92.0, absDLat);
        const yUrbanTarget = lerp(yRoad - 0.28, yRoad + 0.90 + nFbm * 0.30, urbanRiseT);
        const yUrbanFlat = lerp(roadUnderY, yUrbanTarget, protectReleaseT);

        // (b) Serra da Tijuca (-R): smooth climb beginning only beyond +9.0..+18.0 m transition band
        //     so adjacent 19 m triangles bridging tight hairpins remain strictly below asphalt level
        const serraWallT = smoothstep(roadProtectOuterW - 2.0, roadProtectOuterW + 64.0, absDLat);
        const ySerraRaw =
          roadUnderY + serraWallT * (22.0 + nRidge * 18.0 + (nFbm * 0.5 + 0.5) * 10.0);
        const ySerraSlope = lerp(roadUnderY, ySerraRaw, protectReleaseT);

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

    // Track corridor floor directly under asphalt/curbs/protection shoulders: neutral urban stone/concrete gray
    if (Math.abs(dLat) <= halfRoadW + 9.0 && onTunnelRoof === 0 && y > oceanY - 1.0) {
      const corridorMask = 1.0 - smoothstep(halfRoadW + 2.0, halfRoadW + 9.2, Math.abs(dLat));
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
// - Escala real de complexo de transmissão no topo do maciço (fundação enterrada -6.0 m):
//   1. Central Principal (22 x 14 x 8.5 m) + Anexo (12 x 10 x 5.5 m) + Muro/Pátio (32 x 24 m)
//      + 3 Parabólicas Grandes (r = 2.4..3.2 m) + detalhes de venezianas/ar-condicionado
//   2. 5 Torres de Rádio/TV (75..115 m, base 5.2 m -> topo 1.4 m, 2 plataformas salientes, farol r = 1.1 m)
//   3. 3 Torres de Transmissão de Energia em linha descendo a encosta (48..58 m, base 4.6 -> 1.3 m,
//      3 pares de cruzetas largas 14.0 m x >= 0.85 m)
// - Total: 4 Draw Calls estáticos (<= 5), ZERO PointLights, frustumCulled = true e dispose() completo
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

// Procedural mipmapped high-contrast aviation red/white lattice texture for Morro do Sumaré TV/Telecom towers
function createSumareTelecomLatticeTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // 10 crisp alternating high-contrast aviation red (#d62828) and white (#f5f7fa) bands
    const bands = 10;
    const bandH = h / bands;
    for (let b = 0; b < bands; b++) {
      ctx.fillStyle = b % 2 === 0 ? '#d62828' : '#f5f7fa';
      ctx.fillRect(0, b * bandH, w, bandH + 1);
    }

    // Bold dark-steel lattice X-bracing & horizontal rings (readable at 600+ m without AA shimmer)
    ctx.strokeStyle = 'rgba(22, 28, 36, 0.42)';
    ctx.lineWidth = 11;
    for (let b = 0; b < bands; b++) {
      const y0 = b * bandH;
      const y1 = y0 + bandH;
      ctx.beginPath();
      ctx.moveTo(14, y0 + 4);
      ctx.lineTo(w - 14, y1 - 4);
      ctx.moveTo(w - 14, y0 + 4);
      ctx.lineTo(14, y1 - 4);
      ctx.stroke();

      ctx.fillStyle = b % 2 === 0 ? '#a61c1c' : '#cbd3dc';
      ctx.fillRect(0, y0, w, 7);
    }

    // Heavy vertical corner steel legs
    ctx.fillStyle = 'rgba(18, 24, 32, 0.34)';
    ctx.fillRect(0, 0, 20, h);
    ctx.fillRect(w - 20, 0, 20, h);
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

// Procedural 512x256 technical concrete transmitter-center texture (venezianas, ar-condicionado/chillers & portas)
function createSumareShelterTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Technical architectural light gray concrete (#cfd4da)
    ctx.fillStyle = '#cfd4da';
    ctx.fillRect(0, 0, w, h);

    // Concrete roof parapet cornice + heavy ground plinth band
    ctx.fillStyle = '#aeb6bf';
    ctx.fillRect(0, 0, w, 18);
    ctx.fillStyle = '#9aa3ad';
    ctx.fillRect(0, h - 28, w, 28);

    // Precast concrete panel seams
    ctx.strokeStyle = 'rgba(65, 74, 84, 0.28)';
    ctx.lineWidth = 3;
    for (let x = 64; x < w; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 18);
      ctx.lineTo(x, h - 28);
      ctx.stroke();
    }

    // 2 Wide Technical Steel Service Doors (left bay)
    ctx.fillStyle = '#4e5864';
    ctx.fillRect(24, 96, 74, 132);
    ctx.fillStyle = '#39414b';
    ctx.fillRect(30, 102, 29, 120);
    ctx.fillRect(63, 102, 29, 120);
    ctx.fillStyle = '#d4dbe2';
    ctx.fillRect(55, 160, 4, 14);
    ctx.fillRect(65, 160, 4, 14);

    // 3 Large Industrial Ventilation Louver Banks (venezianas metálicas)
    const louverXs = [122, 246, 370];
    for (let li = 0; li < louverXs.length; li++) {
      const lx = louverXs[li];
      ctx.fillStyle = '#2d353e';
      ctx.fillRect(lx, 56, 108, 72);
      ctx.fillStyle = '#6c7784';
      for (let ly = 63; ly < 124; ly += 9) {
        ctx.fillRect(lx + 5, ly, 98, 4);
      }
      ctx.strokeStyle = '#8b95a1';
      ctx.lineWidth = 3;
      ctx.strokeRect(lx, 56, 108, 72);
    }

    // 3 Exterior HVAC / Air-Conditioning Condenser Units with fan grilles below louvers
    const acXs = [128, 252, 376];
    for (let ai = 0; ai < acXs.length; ai++) {
      const ax = acXs[ai];
      ctx.fillStyle = '#e2e6eb';
      ctx.fillRect(ax, 148, 96, 60);
      ctx.strokeStyle = '#6e7782';
      ctx.lineWidth = 3;
      ctx.strokeRect(ax, 148, 96, 60);

      // Circular dark condenser fan grille
      ctx.fillStyle = '#2b323b';
      ctx.beginPath();
      ctx.arc(ax + 34, 178, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#7e8894';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ax + 34, 178, 13, 0, Math.PI * 2);
      ctx.stroke();

      // Side fin slits + safety red stripe
      ctx.fillStyle = '#7b8591';
      for (let fy = 156; fy <= 198; fy += 8) {
        ctx.fillRect(ax + 62, fy, 26, 4);
      }
    }

    // High-voltage / RF caution accent bar near service entry
    ctx.fillStyle = '#d62828';
    ctx.fillRect(24, 72, 74, 10);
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

  // 1. Discover real ridge-crest sites around Corcovado (155..365 m distance, yTerrain >= 45 m, deep inland dLat <= -115 m)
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
  const minSiteSpacingSq = 60.0 * 60.0;

  const isSpacedFromTelecom = (wx: number, wz: number, minDistSq = minSiteSpacingSq): boolean => {
    for (let i = 0; i < selectedTelecom.length; i++) {
      const dx = wx - selectedTelecom[i].x;
      const dz = wz - selectedTelecom[i].z;
      if (dx * dx + dz * dz < minDistSq) return false;
    }
    return true;
  };

  // Pick 5 highest spaced ridge crests for Telecom / TV Towers (155..355 m from Corcovado)
  for (let i = 0; i < candidates.length && selectedTelecom.length < 5; i++) {
    const c = candidates[i];
    if (c.distCorc >= 155 && c.distCorc <= 355 && isSpacedFromTelecom(c.x, c.z)) {
      selectedTelecom.push(c);
    }
  }

  // Pick 3 High-Voltage Energy Towers IN A LINE DESCENDING THE SLOPE from the upper flank
  const anchorSite = selectedTelecom[0] ?? candidates[0];
  if (anchorSite) {
    let bestLineScore = -Infinity;
    let bestLine: RidgeCandidate[] = [];
    const stepM = 68.0;
    const startOffsetM = 92.0;

    for (let dirIdx = 0; dirIdx < 24; dirIdx++) {
      const ang = (dirIdx / 24) * Math.PI * 2.0;
      const dx = Math.cos(ang);
      const dz = Math.sin(ang);
      const pts: RidgeCandidate[] = [];
      let valid = true;

      for (let ti = 0; ti < 3; ti++) {
        const distFromAnchor = startOffsetM + ti * stepM;
        const wx = anchorSite.x + dx * distFromAnchor;
        const wz = anchorSite.z + dz * distFromAnchor;
        const distCorc = Math.hypot(wx - corcovadoX, wz - corcovadoZ);
        const dLat = sampleSignedTrackDist(wx, wz);
        const yT = sampleTerrainHeight(wx, wz);
        if (
          distCorc < 140.0 ||
          distCorc > 480.0 ||
          dLat > -105.0 ||
          yT < 32.0 ||
          !isSpacedFromTelecom(wx, wz, 52.0 * 52.0)
        ) {
          valid = false;
          break;
        }
        pts.push({ x: wx, z: wz, y: yT, distCorc });
      }

      if (valid && pts.length === 3) {
        // Favor clear monotonic downhill progression (pts[0].y > pts[1].y > pts[2].y) with high visibility
        const drop1 = pts[0].y - pts[1].y;
        const drop2 = pts[1].y - pts[2].y;
        const monotonicBonus = (drop1 > 2.0 ? 45.0 : drop1 * 6.0) + (drop2 > 2.0 ? 45.0 : drop2 * 6.0);
        const avgElev = (pts[0].y + pts[1].y + pts[2].y) / 3.0;
        const score = monotonicBonus + avgElev * 0.45 - Math.abs(drop1 - drop2) * 0.6;
        if (score > bestLineScore) {
          bestLineScore = score;
          bestLine = pts;
        }
      }
    }

    if (bestLine.length === 3) {
      for (let i = 0; i < 3; i++) selectedEnergy.push(bestLine[i]);
    }
  }

  // Deterministic fallback if ridge contour is compact
  if (selectedEnergy.length < 3) {
    const isSpacedAll = (c: RidgeCandidate): boolean => {
      if (!isSpacedFromTelecom(c.x, c.z, 54.0 * 54.0)) return false;
      for (let i = 0; i < selectedEnergy.length; i++) {
        const dx = c.x - selectedEnergy[i].x;
        const dz = c.z - selectedEnergy[i].z;
        if (dx * dx + dz * dz < 56.0 * 56.0) return false;
      }
      return true;
    };
    for (let i = Math.floor(candidates.length * 0.25); i < candidates.length && selectedEnergy.length < 3; i++) {
      if (isSpacedAll(candidates[i])) selectedEnergy.push(candidates[i]);
    }
    for (let i = 0; i < candidates.length && selectedEnergy.length < 3; i++) {
      if (isSpacedAll(candidates[i])) selectedEnergy.push(candidates[i]);
    }
    selectedEnergy.sort((a, b) => b.y - a.y);
  }

  const telecomHeights = [115.0, 102.0, 92.0, 84.0, 75.0];
  const energyHeights = [58.0, 53.0, 48.0];
  const foundationDepthM = 6.0; // Buried strictly down to yTerrain - 6.0 m (ZERO floating on steep slopes)

  const sites: SumareSiteInfo[] = [];
  const buildingParts: THREE.BufferGeometry[] = [];
  const telecomParts: THREE.BufferGeometry[] = [];
  const steelParts: THREE.BufferGeometry[] = [];
  const beaconCoords: Array<{ x: number; y: number; z: number }> = [];

  const pushParabolicDish = (
    dx: number,
    baseY: number,
    dz: number,
    radiusM: number,
    aimYaw: number
  ): void => {
    const mastH = radiusM * 1.15 + 1.2;
    const mastG = new THREE.CylinderGeometry(0.45, 0.56, mastH, 6);
    mastG.translate(dx, baseY + mastH * 0.5, dz);
    steelParts.push(mastG);

    // Wide parabolic reflector cup + thick central feedhorn
    const dishDepth = radiusM * 0.42;
    const dishG = new THREE.CylinderGeometry(radiusM, radiusM * 0.24, dishDepth, 14);
    dishG.rotateX(Math.PI * 0.40);
    dishG.rotateY(aimYaw);
    dishG.translate(dx, baseY + mastH + radiusM * 0.35, dz);
    steelParts.push(dishG);

    const feedG = new THREE.CylinderGeometry(0.24, 0.32, radiusM * 0.65, 6);
    feedG.rotateX(Math.PI * 0.40);
    feedG.rotateY(aimYaw);
    feedG.translate(
      dx + Math.sin(aimYaw) * radiusM * 0.36,
      baseY + mastH + radiusM * 0.48,
      dz + Math.cos(aimYaw) * radiusM * 0.36
    );
    steelParts.push(feedG);
  };

  // 2. Build 5 Monumental Telecom / TV Sites (Main Central Complex at Site 1 + Auxiliary Sites 2..5)
  for (let i = 0; i < selectedTelecom.length; i++) {
    const s = selectedTelecom[i];
    const towerH = telecomHeights[i % telecomHeights.length];
    const yBase = s.y - foundationDepthM;
    const siteYaw = Math.atan2(corcovadoX - s.x, corcovadoZ - s.z) + (i - 2) * 0.32;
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

    const addLocalBox = (
      target: THREE.BufferGeometry[],
      w: number,
      h: number,
      d: number,
      lx: number,
      yBottom: number,
      lz: number,
      rotY = siteYaw
    ): void => {
      const g = new THREE.BoxGeometry(w, h, d);
      g.rotateY(rotY);
      const wx = s.x + lx * cosY + lz * sinY;
      const wz = s.z - lx * sinY + lz * cosY;
      g.translate(wx, yBottom + h * 0.5, wz);
      target.push(g);
    };

    if (i === 0) {
      // === CENTRAL PRINCIPAL DE TRANSMISSORES / SERVIDORES (SUMARE-TV-1) ===
      // (a1) Concrete Yard / Terrace Plinth (32 m x 24 m, buried to yTerrain - 6.0 m, top at yTerrain + 0.6 m)
      const yardCx = 14.5;
      const yardCz = 0.0;
      const yardH = 0.6 + foundationDepthM;
      addLocalBox(buildingParts, 32.0, yardH, 24.0, yardCx, yBase, yardCz);

      // Perimeter concrete security walls around 32 m x 24 m yard (height 2.4 m, thickness 0.70 m, front gate gap)
      const wallYBot = s.y + 0.4;
      const wallH = 2.4;
      addLocalBox(buildingParts, 32.0, wallH, 0.70, yardCx, wallYBot, yardCz - 11.65); // Back wall
      addLocalBox(buildingParts, 32.0, wallH, 0.70, yardCx, wallYBot, yardCz + 11.65); // Front wall
      addLocalBox(buildingParts, 0.70, wallH, 24.0, yardCx + 15.65, wallYBot, yardCz); // Far side wall
      addLocalBox(buildingParts, 0.70, wallH, 8.5, yardCx - 15.65, wallYBot, yardCz - 7.75); // Gate left wall
      addLocalBox(buildingParts, 0.70, wallH, 8.5, yardCx - 15.65, wallYBot, yardCz + 7.75); // Gate right wall

      // (a2) Main Technical Transmitter/Server Building: 22.0 m x 14.0 m, height 8.5 m above base (buried -6.0 m)
      const mainTotalH = 8.5 + foundationDepthM; // 14.5 m
      addLocalBox(buildingParts, 22.0, mainTotalH, 14.0, yardCx + 1.5, yBase, yardCz - 2.0);
      // Rooftop HVAC chiller housings atop main building (legible silhouette)
      addLocalBox(steelParts, 4.8, 1.8, 3.2, yardCx - 4.0, s.y + 8.4, yardCz - 2.2);
      addLocalBox(steelParts, 4.8, 1.8, 3.2, yardCx + 3.0, s.y + 8.4, yardCz - 2.2);

      // (a3) Second Technical Annex Volume: 12.0 m x 10.0 m, height 5.5 m above base (buried -6.0 m)
      const annexTotalH = 5.5 + foundationDepthM; // 11.5 m
      addLocalBox(buildingParts, 12.0, annexTotalH, 10.0, yardCx - 5.5, yBase, yardCz + 6.5);

      // (a4) 3 Large Parabolic Microwave / Satellite Dishes (radii 3.2 m, 2.8 m, 2.4 m)
      const dishSpecs: ReadonlyArray<readonly [number, number, number, number, number]> = [
        [yardCx + 9.0, s.y + 8.5, yardCz - 2.5, 3.2, siteYaw + Math.PI * 0.42],
        [yardCx - 6.0, s.y + 5.5, yardCz + 6.5, 2.8, siteYaw + Math.PI * 0.56],
        [yardCx + 8.5, s.y + 0.6, yardCz + 7.2, 2.4, siteYaw + Math.PI * 0.28],
      ];
      for (let di = 0; di < dishSpecs.length; di++) {
        const [dlx, dBaseY, dlz, dRad, dYaw] = dishSpecs[di];
        const dwx = s.x + dlx * cosY + dlz * sinY;
        const dwz = s.z - dlx * sinY + dlz * cosY;
        pushParabolicDish(dwx, dBaseY, dwz, dRad, dYaw);
      }
    } else {
      // Auxiliary Transmitter Shelter for Sites 2..5 (11.0 x 7.5 m, height 5.2 m, buried -6.0 m) + 1 dish (r = 2.4 m)
      const auxTotalH = 5.2 + foundationDepthM;
      addLocalBox(buildingParts, 11.0, auxTotalH, 7.5, 8.8, yBase, 0.0);
      const dwx = s.x + 8.8 * cosY;
      const dwz = s.z - 8.8 * sinY;
      pushParabolicDish(dwx, s.y + 5.2, dwz, 2.4, siteYaw + Math.PI * 0.45);
    }

    // Heavy Concrete Tower Foundation Pad (7.8 x 7.8 m, buried to yTerrain - 6.0 m, top at yTerrain + 1.2 m)
    const padH = 1.2 + foundationDepthM;
    addLocalBox(buildingParts, 7.8, padH, 7.8, 0.0, yBase, 0.0);

    // (b) Monumental Tapered Square Aviation Red/White Telecom/TV Tower (base 5.2 m -> top 1.4 m, heights 75..115 m)
    const rBot = (5.2 * Math.SQRT2) * 0.5;
    const rTop = (1.4 * Math.SQRT2) * 0.5;
    const shaftTotalH = towerH + 2.5; // anchored deeply into concrete pad
    const shaftG = new THREE.CylinderGeometry(rTop, rBot, shaftTotalH, 4, 1);
    shaftG.rotateY(Math.PI * 0.25 + siteYaw);
    shaftG.translate(s.x, s.y - 2.5 + shaftTotalH * 0.5, s.z);
    telecomParts.push(shaftG);

    // 2 Prominent Protruding Intermediate Steel Platforms per tower (at 52% and 78% height, thickness 0.95 m + railing)
    const platSpecs: ReadonlyArray<readonly [number, number]> = [
      [0.52, 7.4],
      [0.78, 5.2],
    ];
    for (let pi = 0; pi < platSpecs.length; pi++) {
      const [fH, platW] = platSpecs[pi];
      const py = s.y + towerH * fH;
      const deckG = new THREE.BoxGeometry(platW, 0.95, platW);
      deckG.rotateY(siteYaw);
      deckG.translate(s.x, py, s.z);
      steelParts.push(deckG);

      // Sturdy perimeter safety parapet rim (0.85 m high x 0.45 m thick) for crisp distant silhouette
      const halfP = platW * 0.5 - 0.22;
      for (const side of [-1, 1] as const) {
        addLocalBox(steelParts, platW, 0.85, 0.45, 0, py + 0.45, side * halfP);
        addLocalBox(steelParts, 0.45, 0.85, platW, side * halfP, py + 0.45, 0);
      }
    }

    // Top antenna mast spire (thick 0.95 m base -> 0.55 m top, 5.5 m above main tower deck)
    const spireG = new THREE.CylinderGeometry(0.28, 0.50, 5.5, 6);
    spireG.translate(s.x, s.y + towerH + 2.75, s.z);
    steelParts.push(spireG);

    // (d) Top red aviation beacon coordinate (radius 1.1 m)
    beaconCoords.push({ x: s.x, y: s.y + towerH + 6.1, z: s.z });
  }

  // 3. Build 3 High-Voltage Galvanized Steel Energy Towers in a Downhill Line (48..58 m, base 4.6 -> 1.3 m, 3 x 14.0 m crossarms)
  let energyLineYaw = 0;
  if (selectedEnergy.length >= 2) {
    energyLineYaw = Math.atan2(
      selectedEnergy[selectedEnergy.length - 1].x - selectedEnergy[0].x,
      selectedEnergy[selectedEnergy.length - 1].z - selectedEnergy[0].z
    );
  }

  for (let i = 0; i < selectedEnergy.length; i++) {
    const s = selectedEnergy[i];
    const towerH = energyHeights[i % energyHeights.length];
    const yBase = s.y - foundationDepthM;
    const yaw = energyLineYaw;
    const cosA = Math.cos(yaw);
    const sinA = Math.sin(yaw);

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

    // Buried concrete footing plinth (6.4 x 6.4 m, down to yTerrain - 6.0 m)
    const footH = 1.0 + foundationDepthM;
    const footG = new THREE.BoxGeometry(6.4, footH, 6.4);
    footG.rotateY(yaw);
    footG.translate(s.x, yBase + footH * 0.5, s.z);
    buildingParts.push(footG);

    // Tapered galvanized steel lattice body (base 4.6 m -> top 1.3 m)
    const rBot = (4.6 * Math.SQRT2) * 0.5;
    const rTop = (1.3 * Math.SQRT2) * 0.5;
    const bodyTotalH = towerH + 2.2;
    const bodyG = new THREE.CylinderGeometry(rTop, rBot, bodyTotalH, 4, 1);
    bodyG.rotateY(Math.PI * 0.25 + yaw);
    bodyG.translate(s.x, s.y - 2.2 + bodyTotalH * 0.5, s.z);
    steelParts.push(bodyG);

    // 3 Pairs of Wide High-Voltage Crossarms (width 14.0 m, thickness 0.90 m >= 0.85 m) + Chunky Insulators
    const armFracs = [0.54, 0.72, 0.89];
    for (let ai = 0; ai < armFracs.length; ai++) {
      const armY = s.y + towerH * armFracs[ai];
      const armW = 14.0;
      const armThick = 0.90;
      const armG = new THREE.BoxGeometry(armW, armThick, armThick);
      armG.rotateY(yaw);
      armG.translate(s.x, armY, s.z);
      steelParts.push(armG);

      // Upper diagonal truss struts forming classic double-circuit transmission tower silhouette (thickness 0.86 m)
      for (const side of [-1, 1] as const) {
        const strutG = new THREE.BoxGeometry(4.4, 0.86, 0.86);
        strutG.rotateZ(side * -0.44);
        strutG.rotateY(yaw);
        strutG.translate(s.x + side * 3.1 * cosA, armY + 1.15, s.z - side * 3.1 * sinA);
        steelParts.push(strutG);

        // Chunky end ceramic insulator pods (0.85 m x 1.65 m x 0.85 m, ZERO thin sub-pixel wires)
        const px = s.x + side * (armW * 0.5 - 0.55) * cosA;
        const pz = s.z - side * (armW * 0.5 - 0.55) * sinA;
        const insG = new THREE.BoxGeometry(0.85, 1.65, 0.85);
        insG.rotateY(yaw);
        insG.translate(px, armY - 1.15, pz);
        steelParts.push(insG);
      }
    }

    // Top red aviation beacon coordinate
    beaconCoords.push({ x: s.x, y: s.y + towerH + 0.9, z: s.z });
  }

  // 4. Create exactly 4 static GPU draw calls (<= 5: shelters/concrete, telecom towers, steel/energy/dishes, instanced beacons)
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
      roughness: 0.56,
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
    const beaconGeom = new THREE.SphereGeometry(1.1, 10, 8);
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xff2222,
      emissive: 0xff2222,
      emissiveIntensity: 0.9,
      roughness: 0.32,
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

// ============================================================================
// HORIZONTE DE CARTÃO-POSTAL: CADEIA DE MONTANHAS (NITERÓI / SERRA DOS ÓRGÃOS)
//                             + PONTE RIO-NITERÓI SOBRE A BAÍA DE GUANABARA
// - Total: EXATAMENTE 3 Draw Calls (<= 3):
//   1. distantHorizonMountains (malha triangular baixa, 65..240 m, base yAgua - 20 m, #5a6e82)
//   2. rioNiteroiBridgeDeck (tabuleiro contínuo 18 m, arco suave yAgua + 16 -> +52 -> +16 m + luzes emissivas)
//   3. rioNiteroiBridgePiers (InstancedMesh pilares duplos a cada 65 m, base yAgua - 15 m)
// - ZERO PointLights, castShadow = false, receiveShadow = false, matrixAutoUpdate = false, dispose() completo
// ============================================================================

function createRioBridgeDeckTextures(): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const w = 256;
  const h = 64;

  // Diffuse map: u in [0..0.38] concrete girder, [0.38..0.64] asphalt deck, [0.64..0.84] barrier, [0.84..1.0] light strip
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = w;
  diffCanvas.height = h;
  const dCtx = diffCanvas.getContext('2d');
  if (dCtx) {
    dCtx.fillStyle = '#bcc4cc';
    dCtx.fillRect(0, 0, Math.floor(w * 0.38), h);
    dCtx.fillStyle = '#9aa3ad';
    dCtx.fillRect(0, 0, 14, h);

    dCtx.fillStyle = '#4a525b';
    dCtx.fillRect(Math.floor(w * 0.38), 0, Math.floor(w * 0.26), h);
    dCtx.fillStyle = '#d8dee6';
    dCtx.fillRect(Math.floor(w * 0.505), 0, 4, h);

    dCtx.fillStyle = '#d0d7df';
    dCtx.fillRect(Math.floor(w * 0.64), 0, Math.floor(w * 0.20), h);

    // Subtle bridge lamp posts / lighting ribbon band
    dCtx.fillStyle = '#6c7682';
    dCtx.fillRect(Math.floor(w * 0.84), 0, w - Math.floor(w * 0.84), h);
    dCtx.fillStyle = '#fff0c8';
    dCtx.fillRect(Math.floor(w * 0.87), 18, Math.floor(w * 0.10), 28);
  }

  // Emissive map: black everywhere except subtle warm amber beacon dots on the lighting strip
  const emCanvas = document.createElement('canvas');
  emCanvas.width = w;
  emCanvas.height = h;
  const eCtx = emCanvas.getContext('2d');
  if (eCtx) {
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, w, h);
    eCtx.fillStyle = '#ffe2a6';
    eCtx.fillRect(Math.floor(w * 0.88), 20, Math.floor(w * 0.08), 24);
  }

  const configureTex = (canvas: HTMLCanvasElement): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: configureTex(diffCanvas),
    emissiveMap: configureTex(emCanvas),
  };
}

export function createRioHorizonLandmarkSystem(options: RioHorizonOptions): RioHorizonResult {
  const oceanY = options.oceanY ?? DEFAULT_OCEAN_Y;
  const { centerX, centerZ, paoX, paoZ } = options;

  const group = new THREE.Group();
  group.name = 'rioHorizonLandmarks';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  // Direction of Guanabara Bay (East-Northeast behind Pão de Açúcar)
  const bayAng = Math.atan2(paoZ - centerZ, paoX - centerX);

  // --------------------------------------------------------------------------
  // 1. DRAW CALL 1: DISTANT HORIZON MOUNTAIN RANGE (NITERÓI / SERRA DOS ÓRGÃOS)
  //    Single low-poly organic triangle mesh strictly inside rioVistaRing (R = 2050 m) & camera.far (2600 m)
  //    Peaks 65..240 m, base buried at yAgua - 20 m, atmospheric blue-gray #5a6e82 (roughness 0.98, metalness 0.0)
  // --------------------------------------------------------------------------
  const mtRadiusBase = 1915.0;
  const mtBaseY = oceanY - 20.0; // -21.35 m
  const mtSegs = 88;
  const mtArcStart = bayAng - 2.05; // North / Serra dos Órgãos
  const mtArcEnd = bayAng + 1.85;   // East Niterói -> Southeast coast
  const mtSpanAng = mtArcEnd - mtArcStart;

  // 3 radial rows per angular station: [0] inner water toe (yAgua - 20 m), [1] jagged ridge crest, [2] outer back toe
  const mtRows = 3;
  const mtVertCount = (mtSegs + 1) * mtRows;
  const mtPositions = new Float32Array(mtVertCount * 3);
  const mtIndices = new Uint16Array(mtSegs * (mtRows - 1) * 6);

  let mtMinPeak = Infinity;
  let mtMaxPeak = -Infinity;

  for (let i = 0; i <= mtSegs; i++) {
    const t = i / mtSegs;
    const ang = mtArcStart + t * mtSpanAng;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);

    // Organic radial meandering (±92 m) so mountain chain NEVER looks like a straight wall or circular cylinder
    const radialWave =
      Math.sin(t * Math.PI * 5.0 + 0.6) * 52.0 +
      Math.cos(t * Math.PI * 11.0 - 1.1) * 28.0 +
      Math.sin(t * Math.PI * 19.0 + 2.3) * 12.0;
    const rCrest = mtRadiusBase + radialWave;
    const rInner = rCrest - (135.0 + Math.sin(t * Math.PI * 9.0) * 28.0);
    const rOuter = rCrest + 95.0;

    // Smooth plunge to sea floor at arc tips so ends never clip abruptly
    const endEnv = smoothstep(0.0, 0.09, t) * (1.0 - smoothstep(0.91, 1.0, t));

    // Multi-frequency Serra dos Órgãos (tall jagged northern peaks up to 240 m) -> Niterói hills (65..155 m)
    const serraWeight = 1.0 - smoothstep(0.18, 0.62, t);
    const rNoise = ridge3(cosA * 1850.0 + 410.0, sinA * 1850.0 - 290.0);
    const fNoise = fbm3(cosA * 1450.0 - 170.0, sinA * 1450.0 + 340.0) * 0.5 + 0.5;
    const sharpSpire = Math.pow(clamp01(Math.abs(Math.sin(t * Math.PI * 13.5 + 0.4))), 2.2);
    const rawHeightM =
      65.0 +
      (rNoise * 0.55 + fNoise * 0.25 + sharpSpire * 0.20) * (95.0 + serraWeight * 80.0);
    const clampedPeakM = Math.max(65.0, Math.min(240.0, rawHeightM));
    const crestY = lerp(mtBaseY, oceanY + clampedPeakM, endEnv);

    if (endEnv > 0.95) {
      if (clampedPeakM < mtMinPeak) mtMinPeak = clampedPeakM;
      if (clampedPeakM > mtMaxPeak) mtMaxPeak = clampedPeakM;
    }

    const baseV = i * mtRows;
    // Row 0: inner shoreline toe (buried at yAgua - 20 m)
    mtPositions[baseV * 3] = centerX + cosA * rInner;
    mtPositions[baseV * 3 + 1] = mtBaseY;
    mtPositions[baseV * 3 + 2] = centerZ + sinA * rInner;
    // Row 1: mountain ridge crest
    mtPositions[(baseV + 1) * 3] = centerX + cosA * rCrest;
    mtPositions[(baseV + 1) * 3 + 1] = crestY;
    mtPositions[(baseV + 1) * 3 + 2] = centerZ + sinA * rCrest;
    // Row 2: rear toe (buried at yAgua - 20 m)
    mtPositions[(baseV + 2) * 3] = centerX + cosA * rOuter;
    mtPositions[(baseV + 2) * 3 + 1] = mtBaseY;
    mtPositions[(baseV + 2) * 3 + 2] = centerZ + sinA * rOuter;
  }

  let mPtr = 0;
  for (let i = 0; i < mtSegs; i++) {
    const r0 = i * mtRows;
    const r1 = r0 + mtRows;
    for (let k = 0; k < mtRows - 1; k++) {
      const a0 = r0 + k;
      const b0 = a0 + 1;
      const a1 = r1 + k;
      const b1 = a1 + 1;
      // Inward & upward front-facing winding toward Guanabara Bay / player
      mtIndices[mPtr++] = a0;
      mtIndices[mPtr++] = a1;
      mtIndices[mPtr++] = b0;
      mtIndices[mPtr++] = b0;
      mtIndices[mPtr++] = a1;
      mtIndices[mPtr++] = b1;
    }
  }

  const mtGeom = new THREE.BufferGeometry();
  mtGeom.setAttribute('position', new THREE.BufferAttribute(mtPositions, 3));
  mtGeom.setIndex(new THREE.BufferAttribute(mtIndices, 1));
  mtGeom.computeVertexNormals();
  mtGeom.computeBoundingSphere();

  const mtMat = new THREE.MeshStandardMaterial({
    color: 0x5a6e82,
    roughness: 0.98,
    metalness: 0.0,
    envMapIntensity: 0.12,
    flatShading: true,
    fog: true,
  });

  const mtMesh = new THREE.Mesh(mtGeom, mtMat);
  mtMesh.name = 'distantHorizonMountains';
  mtMesh.frustumCulled = true;
  mtMesh.castShadow = false;
  mtMesh.receiveShadow = false;
  mtMesh.matrixAutoUpdate = false;
  mtMesh.updateMatrix();
  group.add(mtMesh);
  geometries.push(mtGeom);
  materials.push(mtMat);

  // --------------------------------------------------------------------------
  // 2. DRAW CALLS 2 & 3: PONTE RIO-NITERÓI OVER GUANABARA BAY
  //    Span = 1600 m, width = 18 m, deck yAgua + 16 m rising smoothly to yAgua + 52 m central arch
  //    Double concrete piers every 65 m (InstancedMesh, buried to yAgua - 15 m), subtle emissive lighting strip
  // --------------------------------------------------------------------------
  const bridgeCenterDist = 1490.0;
  const bridgeCenterAng = bayAng - 0.24; // Behind Pão de Açúcar over open Guanabara Bay
  const brCenterX = centerX + Math.cos(bridgeCenterAng) * bridgeCenterDist;
  const brCenterZ = centerZ + Math.sin(bridgeCenterAng) * bridgeCenterDist;

  // Bridge axis crossing the bay in postcard perspective (North-Northwest Rio side -> South-Southeast Niterói side)
  const brDirAng = bridgeCenterAng + Math.PI * 0.5 + 0.14;
  const dirX = Math.cos(brDirAng);
  const dirZ = Math.sin(brDirAng);
  // Orthonormal side vector such that (side x dir) = +Y
  const sideX = dirZ;
  const sideZ = -dirX;
  const bridgeYaw = Math.atan2(dirX, dirZ);

  const bridgeLengthM = 1600.0;
  const bridgeHalfLen = bridgeLengthM * 0.5;
  const bridgeWidthM = 18.0;
  const bridgeHalfW = bridgeWidthM * 0.5;
  const approachDeckY = oceanY + 16.0;
  const centralSpanY = oceanY + 52.0;

  const evalBridgeArch = (u: number): number => 1.0 - smoothstep(70.0, 440.0, Math.abs(u));
  const evalBridgeDeckY = (u: number): number => approachDeckY + (centralSpanY - approachDeckY) * evalBridgeArch(u);

  // Build continuous box-girder deck + parapets + subtle edge lighting rails (Draw Call 2)
  const deckSegs = 48;
  // Closed cross-section profile (10 vertices per station, clockwise from bottom-left -> up -> top -> down -> bottom-left)
  const profPts = 10;
  const deckVerts = (deckSegs + 1) * profPts;
  const deckPos = new Float32Array(deckVerts * 3);
  const deckUv = new Float32Array(deckVerts * 2);
  const deckIdx = new Uint16Array(deckSegs * (profPts - 1) * 6);

  for (let i = 0; i <= deckSegs; i++) {
    const frac = i / deckSegs;
    const u = -bridgeHalfLen + frac * bridgeLengthM;
    const arch = evalBridgeArch(u);
    const yTop = evalBridgeDeckY(u);
    const girderDepth = 2.4 + 2.2 * arch; // Deeper box girder across the central navigation arch
    const yBot = yTop - girderDepth;
    const yRail = yTop + 1.15;
    const yLight = yTop + 2.55;
    const vCoord = (u + bridgeHalfLen) / 48.0; // Repeats lighting pulse every 48 m

    const cx = brCenterX + dirX * u;
    const cz = brCenterZ + dirZ * u;

    // Cross-section [lateral offset along side, worldY, textureU]
    const profile: ReadonlyArray<readonly [number, number, number]> = [
      [-bridgeHalfW * 0.84, yBot, 0.05],   // 0: bottom-left soffit
      [-bridgeHalfW, yTop - 0.4, 0.30],    // 1: left girder fascia
      [-bridgeHalfW, yLight, 0.92],        // 2: left luminous lamp-rail top
      [-bridgeHalfW + 0.55, yRail, 0.74],  // 3: left parapet inner edge
      [-bridgeHalfW + 0.80, yTop, 0.40],   // 4: left asphalt deck
      [bridgeHalfW - 0.80, yTop, 0.60],    // 5: right asphalt deck
      [bridgeHalfW - 0.55, yRail, 0.74],   // 6: right parapet inner edge
      [bridgeHalfW, yLight, 0.92],         // 7: right luminous lamp-rail top
      [bridgeHalfW, yTop - 0.4, 0.30],     // 8: right girder fascia
      [bridgeHalfW * 0.84, yBot, 0.05],    // 9: bottom-right soffit
    ];

    const rBase = i * profPts;
    for (let k = 0; k < profPts; k++) {
      const [lat, py, texU] = profile[k];
      const pOff = (rBase + k) * 3;
      deckPos[pOff] = cx + sideX * lat;
      deckPos[pOff + 1] = py;
      deckPos[pOff + 2] = cz + sideZ * lat;
      const uvOff = (rBase + k) * 2;
      deckUv[uvOff] = texU;
      deckUv[uvOff + 1] = vCoord;
    }
  }

  let dPtr = 0;
  for (let i = 0; i < deckSegs; i++) {
    const r0 = i * profPts;
    const r1 = r0 + profPts;
    for (let k = 0; k < profPts - 1; k++) {
      const a0 = r0 + k;
      const b0 = a0 + 1;
      const a1 = r1 + k;
      const b1 = a1 + 1;
      // Outward-facing winding (E_prof x E_dir = outward normal)
      deckIdx[dPtr++] = a0;
      deckIdx[dPtr++] = b0;
      deckIdx[dPtr++] = a1;
      deckIdx[dPtr++] = b0;
      deckIdx[dPtr++] = b1;
      deckIdx[dPtr++] = a1;
    }
  }

  const deckGeom = new THREE.BufferGeometry();
  deckGeom.setAttribute('position', new THREE.BufferAttribute(deckPos, 3));
  deckGeom.setAttribute('uv', new THREE.BufferAttribute(deckUv, 2));
  deckGeom.setIndex(new THREE.BufferAttribute(deckIdx, 1));
  deckGeom.computeVertexNormals();
  deckGeom.computeBoundingSphere();

  const bridgeTex = createRioBridgeDeckTextures();
  const deckMat = new THREE.MeshStandardMaterial({
    map: bridgeTex.map,
    emissiveMap: bridgeTex.emissiveMap,
    color: 0xffffff,
    emissive: 0xffe0a3,
    emissiveIntensity: 0.72,
    roughness: 0.78,
    metalness: 0.08,
    envMapIntensity: 0.25,
    fog: true,
  });

  const deckMesh = new THREE.Mesh(deckGeom, deckMat);
  deckMesh.name = 'rioNiteroiBridgeDeck';
  deckMesh.frustumCulled = true;
  deckMesh.castShadow = false;
  deckMesh.receiveShadow = false;
  deckMesh.matrixAutoUpdate = false;
  deckMesh.updateMatrix();
  group.add(deckMesh);
  geometries.push(deckGeom);
  materials.push(deckMat);
  textures.push(bridgeTex.map, bridgeTex.emissiveMap);

  // Build InstancedMesh of Double Concrete Piers every 65 m, buried to yAgua - 15 m (Draw Call 3)
  const pierSpacingM = 65.0;
  const pierBaseY = oceanY - 15.0; // -16.35 m
  const pierUs: number[] = [];
  for (let u = pierSpacingM; u <= bridgeHalfLen - 15.0; u += pierSpacingM) {
    pierUs.push(-u, u);
  }
  pierUs.sort((a, b) => a - b);

  // Unit-height [0..1] double concrete pier columns (spaced ±5.8 m laterally under the 18 m deck)
  const colL = new THREE.BoxGeometry(2.6, 1.0, 3.4);
  colL.translate(-5.8, 0.5, 0);
  const colR = new THREE.BoxGeometry(2.6, 1.0, 3.4);
  colR.translate(5.8, 0.5, 0);
  const pierPairGeom = mergePartGeometries([colL, colR]);

  const pierMat = new THREE.MeshStandardMaterial({
    color: 0xb5bec7,
    roughness: 0.86,
    metalness: 0.04,
    envMapIntensity: 0.20,
    fog: true,
  });

  const pierInst = new THREE.InstancedMesh(pierPairGeom, pierMat, pierUs.length);
  pierInst.name = 'rioNiteroiBridgePiers';
  const dummy = new THREE.Object3D();
  for (let i = 0; i < pierUs.length; i++) {
    const u = pierUs[i];
    const deckY = evalBridgeDeckY(u);
    const pierTopY = deckY - 1.4; // Embedded cleanly into underside of box girder
    const pierH = Math.max(4.0, pierTopY - pierBaseY);
    const px = brCenterX + dirX * u;
    const pz = brCenterZ + dirZ * u;
    dummy.position.set(px, pierBaseY, pz);
    dummy.rotation.set(0, bridgeYaw, 0);
    dummy.scale.set(1, pierH, 1);
    dummy.updateMatrix();
    pierInst.setMatrixAt(i, dummy.matrix);
  }
  pierInst.instanceMatrix.needsUpdate = true;
  pierInst.computeBoundingSphere();
  pierInst.frustumCulled = true;
  pierInst.castShadow = false;
  pierInst.receiveShadow = false;
  pierInst.matrixAutoUpdate = false;
  pierInst.updateMatrix();
  group.add(pierInst);
  geometries.push(pierPairGeom);
  materials.push(pierMat);

  group.matrixAutoUpdate = false;
  group.updateMatrix();

  return {
    group,
    geometries,
    materials,
    textures,
    drawCalls: 3,
    mountainRadiusM: mtRadiusBase,
    mountainMinPeakM: Number.isFinite(mtMinPeak) ? mtMinPeak : 65.0,
    mountainMaxPeakM: Number.isFinite(mtMaxPeak) ? mtMaxPeak : 240.0,
    bridge: {
      centerX: brCenterX,
      centerZ: brCenterZ,
      startX: brCenterX - dirX * bridgeHalfLen,
      startZ: brCenterZ - dirZ * bridgeHalfLen,
      endX: brCenterX + dirX * bridgeHalfLen,
      endZ: brCenterZ + dirZ * bridgeHalfLen,
      lengthM: bridgeLengthM,
      widthM: bridgeWidthM,
      approachDeckY,
      centralSpanY,
      pierSpacingM,
      pierPairCount: pierUs.length,
      pierBaseY,
    },
  };
}
