import * as THREE from 'three';
import { CAR_BLUEPRINTS_BR, type CarBlueprintSpec } from './carBlueprintsBR';
import { getWorldLightSampleGLSL, rioGlobalLightUniforms } from './rioLightingSystem';

/**
 * Motor Paramétrico Hard-Surface CAD "Chapa Estampada & Pneu-Primeiro" (S2-C.02 — Padrão Showroom Estúdio)
 * Reconstrução Integral do #1 VW Gol GTI Quadrado 1993 — Silhueta Piecewise Linear + Fillets Curtos (r = 0.032 m)
 *
 * Convenção de eixos do jogo (fwdSign = -1):
 *  - -Z: frente do carro (zFront = -L/2 = -1.9245 m, zFrontAxle = -1.1095 m)
 *  - +Z: traseira do carro (zRearAxle = +1.2485 m, zRear = +L/2 = +1.9245 m)
 *  - Referência longitudinal s centrada no entre-eixos (zMidWB = +0.0695 m): z(s) = zMidWB - s
 *  - +Y: vertical para cima (asfalto y = 0.000 m, cubo yHub = spec.Rw = 0.2888 m)
 *  - -X: esquerda (motorista), +X: direita (passageiro)
 *
 * Trava Mobile WebGL2:
 *  - 13 draw calls totais (6 carroceria + 1 sombra AO no chão + 4 rodas BBS 14" giratórias + 2 pinças dianteiras fixas)
 *  - Orçamento 9.000–14.000 triângulos, 100% Uint16Array (uint32Count = 0), FrontSide CCW
 *  - Face-Weighted Normals em Float32Array (zero Int8, zero flatShading na lataria)
 *  - roughness >= 0.092, clearcoatRoughness >= 0.095, 0 transmission, 0 uWorldLightMap no vidro
 *  - 0 PointLight, 7 zonas damage-ready (damageWeight = 0 nos arcos), caixas de roda 100% vedadas
 */

/** Coeficientes anteriores preservados sem instanciar para futuro modelo Escort XR3 */
export const ESCORT_XR3_PROFILE_DRAFT = {
  sNose: 1.915,
  sCowl: 0.760,
  sRoofFront: 0.295,
  sRoofRear: -0.960,
  sHatchGlassEnd: -1.735,
  sRearPanel: -1.785,
  yNoseTop: 0.700,
  yNoseCenter: 0.720,
  yBelt: 0.795,
  yCowlCenter: 0.818,
  yRoofEdge: 1.312,
  yRoofCenter: 1.348,
  halfWTop: 0.605,
  sQuarterMullion: 0.490,
  sRearQuarterTip: -1.320,
  rFillet: 0.035,
} as const;

export type CarDamageZoneName =
  | 'chassisCore'
  | 'frontBumper'
  | 'rearBumper'
  | 'hood'
  | 'roof'
  | 'leftSide'
  | 'rightSide';

export const CAR_DAMAGE_ZONE_IDS: Readonly<Record<CarDamageZoneName, number>> = {
  chassisCore: 0,
  frontBumper: 1,
  rearBumper: 2,
  hood: 3,
  roof: 4,
  leftSide: 5,
  rightSide: 6,
};

export interface CadDamageRig {
  readonly zones: readonly CarDamageZoneName[];
  readonly restPositionsByMesh: ReadonlyMap<string, Float32Array>;
  readonly zoneVertexCounts: Readonly<Record<CarDamageZoneName, number>>;
  readonly archLockedVertexCount: number;
}

export interface CadCarBuildMetrics {
  readonly roofWidthRatio: number;
  readonly archRadiusM: number;
  readonly archCenterYM: number;
  readonly frontAxleZ: number;
  readonly rearAxleZ: number;
  readonly drawCallCount: number;
  readonly totalTriangles: number;
  readonly bodyZStationCount: number;
  readonly bodyCrossSectionPointsPerSide: number;
  readonly minArchClearanceSteer28M: number;
  readonly tireMinYM: number;
  readonly roofRearS: number;
  readonly roofFrontS: number;
  readonly roofFlatDeltaYM: number;
  readonly yNoseTopM: number;
  readonly hoodAngleDeg: number;
  readonly windshieldAngleDeg: number;
  readonly rearGlassAngleDeg: number;
  readonly rearStepLenM: number;
  readonly rearQuarterTipS: number;
  readonly quarterMullionS: number;
  readonly interiorTriangles: number;
  readonly outerOpticsLensesCount: number;
  readonly hasPanelGapNormalMap: boolean;
  readonly hasFlutedOpticsNormalMap: boolean;
  readonly hasWheelBumpMap: boolean;
}

export interface CadCarBuildOptions {
  readonly colorIndex?: number;
  readonly maxAnisotropy?: number;
}

export interface CadWheelFootprintSpec {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly radius: number;
}

export interface CadCarRig3D {
  readonly spec: CarBlueprintSpec;
  readonly bodyGroup: THREE.Group;
  readonly wheelsGroup: THREE.Group;
  readonly groundShadowMesh: THREE.Mesh;
  readonly groundShadowMat: THREE.MeshBasicMaterial;
  readonly frontSteerPivots: THREE.Group[];
  readonly wheelSpinPivots: THREE.Group[];
  readonly frontCalipers: readonly THREE.Mesh[];
  readonly wheelRadius: number;
  readonly rearHalfTrack: number;
  readonly rearAxleZ: number;
  readonly wheelFootprints: [
    CadWheelFootprintSpec,
    CadWheelFootprintSpec,
    CadWheelFootprintSpec,
    CadWheelFootprintSpec,
  ];
  readonly bounds: {
    readonly width: number;
    readonly height: number;
    readonly length: number;
    readonly minZ: number;
    readonly maxZ: number;
  };
  readonly frontLightMat: THREE.MeshStandardMaterial;
  readonly rearLightMat: THREE.MeshStandardMaterial;
  readonly reverseLightMat: THREE.MeshStandardMaterial;
  readonly taillightEmissiveMats: THREE.MeshStandardMaterial[];
  readonly taillightMats: THREE.MeshBasicMaterial[];
  readonly taillightAnchors: [THREE.Vector3, THREE.Vector3];
  readonly exhaustAnchors: THREE.Vector3[];
  readonly paintMaterial: THREE.MeshPhysicalMaterial;
  readonly groundLightMesh: THREE.Mesh;
  readonly headlightConesMesh: THREE.Mesh;
  readonly damageRig: CadDamageRig;
  readonly metrics: CadCarBuildMetrics;
  setReverseLightActive(active: boolean): void;
  setLightingState(brakeIntensity: number, isShowroom: boolean): void;
  dispose(): void;
}

// ============================================================================
// 1. UTILITÁRIOS HARD-SURFACE: UINT16, FACE-WEIGHTED NORMALS (Float32), SWEEP
// ============================================================================

type Pt3 = readonly [number, number, number];
type Pt2 = readonly [number, number];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function ensureIndexedUint16(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = src.index ? src : src.clone();
  const posAttr = g.getAttribute('position');
  if (!posAttr) throw new Error('[carCadBuilder3d] Geometry missing position attribute');
  if (posAttr.count > 65535) {
    throw new Error(`[carCadBuilder3d] Vertex count ${posAttr.count} exceeds Uint16 limit 65535`);
  }
  if (!g.index) {
    const idx = new Uint16Array(posAttr.count);
    for (let i = 0; i < posAttr.count; i++) idx[i] = i;
    g.setIndex(new THREE.BufferAttribute(idx, 1));
  } else if (!(g.index.array instanceof Uint16Array)) {
    const oldArr = g.index.array;
    const u16 = new Uint16Array(oldArr.length);
    for (let i = 0; i < oldArr.length; i++) u16[i] = oldArr[i];
    g.setIndex(new THREE.BufferAttribute(u16, 1));
  }
  if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }
  const normAttr = g.getAttribute('normal');
  if (!(normAttr.array instanceof Float32Array)) {
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normAttr.array), 3));
  }
  if (!g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posAttr.count * 2), 2));
  }
  return g;
}

function paintGeometryColor(geom: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const g = ensureIndexedUint16(geom);
  const count = g.getAttribute('position').count;
  const c = new THREE.Color(hex);
  const cols = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

function setGeometryUvRect(
  geom: THREE.BufferGeometry,
  u0: number,
  v0: number,
  u1: number,
  v1: number
): THREE.BufferGeometry {
  const g = ensureIndexedUint16(geom);
  const uv = g.getAttribute('uv');
  const out = new Float32Array(uv.count * 2);
  const du = u1 - u0;
  const dv = v1 - v0;
  for (let i = 0; i < uv.count; i++) {
    out[i * 2] = u0 + uv.getX(i) * du;
    out[i * 2 + 1] = v0 + uv.getY(i) * dv;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(out, 2));
  return g;
}

/**
 * Classifica uma peça no atlas PBR "Saia & Trim" (1 draw call para prata metálico + preto acetinado + caixa de roda fosca):
 *  - band = 'silver'  -> u ∈ [0.04..0.28] (Prata Metálico Saia e Blusa #8e96a0, rough 0.32, metal 0.46)
 *  - band = 'satin'   -> u ∈ [0.38..0.62] (Preto/Grafite Acetinado #171a1f / #181b20, rough 0.58, metal 0.06)
 *  - band = 'matte'   -> u ∈ [0.72..0.96] (Caixa de roda/Assoalho fosco #080a0d, rough 0.95, metal 0.00)
 */
function tagSaiaTrimPart(
  geom: THREE.BufferGeometry,
  hex: number,
  band: 'silver' | 'satin' | 'matte'
): THREE.BufferGeometry {
  const colored = paintGeometryColor(geom, hex);
  if (band === 'silver') return setGeometryUvRect(colored, 0.04, 0.1, 0.28, 0.9);
  if (band === 'satin') return setGeometryUvRect(colored, 0.38, 0.1, 0.62, 0.9);
  return setGeometryUvRect(colored, 0.72, 0.1, 0.96, 0.9);
}

function mergeGeometriesUint16(
  parts: THREE.BufferGeometry[],
  withVertexColors = false
): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIdx = 0;
  const prepped: THREE.BufferGeometry[] = [];
  for (let p = 0; p < parts.length; p++) {
    const g = ensureIndexedUint16(parts[p]);
    prepped.push(g);
    totalVerts += g.getAttribute('position').count;
    totalIdx += g.index!.count;
  }
  if (totalVerts > 65535) {
    throw new Error(`[carCadBuilder3d] Merged vertex count ${totalVerts} exceeds Uint16 limit`);
  }

  const posOut = new Float32Array(totalVerts * 3);
  const normOut = new Float32Array(totalVerts * 3);
  const uvOut = new Float32Array(totalVerts * 2);
  const colOut = withVertexColors ? new Float32Array(totalVerts * 3) : null;
  const idxOut = new Uint16Array(totalIdx);

  let vCursor = 0;
  let iCursor = 0;
  for (let p = 0; p < prepped.length; p++) {
    const g = prepped[p];
    const pos = g.getAttribute('position');
    const norm = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const col = g.getAttribute('color');
    const count = pos.count;

    for (let i = 0; i < count; i++) {
      const dst3 = (vCursor + i) * 3;
      const dst2 = (vCursor + i) * 2;
      posOut[dst3] = pos.getX(i);
      posOut[dst3 + 1] = pos.getY(i);
      posOut[dst3 + 2] = pos.getZ(i);
      normOut[dst3] = norm.getX(i);
      normOut[dst3 + 1] = norm.getY(i);
      normOut[dst3 + 2] = norm.getZ(i);
      uvOut[dst2] = uv.getX(i);
      uvOut[dst2 + 1] = uv.getY(i);
      if (colOut) {
        if (col) {
          colOut[dst3] = col.getX(i);
          colOut[dst3 + 1] = col.getY(i);
          colOut[dst3 + 2] = col.getZ(i);
        } else {
          colOut[dst3] = 1;
          colOut[dst3 + 1] = 1;
          colOut[dst3 + 2] = 1;
        }
      }
    }

    const idx = g.index!;
    for (let k = 0; k < idx.count; k++) {
      idxOut[iCursor + k] = idx.getX(k) + vCursor;
    }
    vCursor += count;
    iCursor += idx.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(posOut, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normOut, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvOut, 2));
  if (colOut) {
    merged.setAttribute('color', new THREE.BufferAttribute(colOut, 3));
  }
  merged.setIndex(new THREE.BufferAttribute(idxOut, 1));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Face-Weighted Normals em Float32Array (padrão estúdio automotivo hard-surface):
 *  - Pondera cada face por (área^1.35 * ângulo interno), evitando ondulações em chapas largas.
 *  - Preserva vincos nítidos acima de creaseAngleDeg (38°) e suaviza chanfros sem flatShading.
 *  - Saída garantida em Uint16Array + Float32Array normals.
 */
export function computeFaceWeightedNormals(
  srcGeom: THREE.BufferGeometry,
  creaseAngleDeg = 38
): THREE.BufferGeometry {
  const g = ensureIndexedUint16(srcGeom);
  const posAttr = g.getAttribute('position');
  const uvAttr = g.getAttribute('uv');
  const colAttr = g.getAttribute('color');
  const idxAttr = g.index!;
  const triCount = Math.floor(idxAttr.count / 3);
  const cosCrease = Math.cos(THREE.MathUtils.degToRad(creaseAngleDeg));

  const faceNx = new Float32Array(triCount);
  const faceNy = new Float32Array(triCount);
  const faceNz = new Float32Array(triCount);
  const faceAreaPow = new Float32Array(triCount);
  const cornerAngles = new Float32Array(triCount * 3);
  const spatialGroups = new Map<string, number[]>();

  const qPosKey = (x: number, y: number, z: number): string =>
    `${Math.round(x * 2000)},${Math.round(y * 2000)},${Math.round(z * 2000)}`;

  for (let t = 0; t < triCount; t++) {
    const i0 = idxAttr.getX(t * 3);
    const i1 = idxAttr.getX(t * 3 + 1);
    const i2 = idxAttr.getX(t * 3 + 2);

    const x0 = posAttr.getX(i0), y0 = posAttr.getY(i0), z0 = posAttr.getZ(i0);
    const x1 = posAttr.getX(i1), y1 = posAttr.getY(i1), z1 = posAttr.getZ(i1);
    const x2 = posAttr.getX(i2), y2 = posAttr.getY(i2), z2 = posAttr.getZ(i2);

    const e1x = x1 - x0, e1y = y1 - y0, e1z = z1 - z0;
    const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0;
    const e3x = x2 - x1, e3y = y2 - y1, e3z = z2 - z1;

    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const crossLen = Math.hypot(nx, ny, nz);

    if (crossLen > 1e-10) {
      faceNx[t] = nx / crossLen;
      faceNy[t] = ny / crossLen;
      faceNz[t] = nz / crossLen;
      const area = crossLen * 0.5;
      faceAreaPow[t] = Math.pow(Math.max(area, 1e-7), 1.35);

      const l1 = Math.max(1e-8, Math.hypot(e1x, e1y, e1z));
      const l2 = Math.max(1e-8, Math.hypot(e2x, e2y, e2z));
      const l3 = Math.max(1e-8, Math.hypot(e3x, e3y, e3z));

      const d0 = THREE.MathUtils.clamp((e1x * e2x + e1y * e2y + e1z * e2z) / (l1 * l2), -1, 1);
      const d1 = THREE.MathUtils.clamp(((-e1x) * e3x + (-e1y) * e3y + (-e1z) * e3z) / (l1 * l3), -1, 1);
      const d2 = THREE.MathUtils.clamp(((-e2x) * (-e3x) + (-e2y) * (-e3y) + (-e2z) * (-e3z)) / (l2 * l3), -1, 1);

      cornerAngles[t * 3] = Math.acos(d0);
      cornerAngles[t * 3 + 1] = Math.acos(d1);
      cornerAngles[t * 3 + 2] = Math.acos(d2);
    }

    const keys = [qPosKey(x0, y0, z0), qPosKey(x1, y1, z1), qPosKey(x2, y2, z2)];
    for (let c = 0; c < 3; c++) {
      const cid = t * 3 + c;
      let list = spatialGroups.get(keys[c]);
      if (!list) {
        list = [];
        spatialGroups.set(keys[c], list);
      }
      list.push(cid);
    }
  }

  const outPos: number[] = [];
  const outNorm: number[] = [];
  const outUv: number[] = [];
  const outCol: number[] | null = colAttr ? [] : null;
  const outIdx: number[] = [];
  const dedupMap = new Map<string, number>();

  for (let t = 0; t < triCount; t++) {
    if (faceAreaPow[t] <= 0) continue;
    const fnx = faceNx[t];
    const fny = faceNy[t];
    const fnz = faceNz[t];

    for (let c = 0; c < 3; c++) {
      const vi = idxAttr.getX(t * 3 + c);
      const px = posAttr.getX(vi);
      const py = posAttr.getY(vi);
      const pz = posAttr.getZ(vi);
      const pKey = qPosKey(px, py, pz);
      const incident = spatialGroups.get(pKey)!;

      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (let k = 0; k < incident.length; k++) {
        const cid = incident[k];
        const ot = (cid / 3) | 0;
        if (faceAreaPow[ot] <= 0) continue;
        const dot = fnx * faceNx[ot] + fny * faceNy[ot] + fnz * faceNz[ot];
        if (dot >= cosCrease) {
          const w = faceAreaPow[ot] * Math.max(0.05, cornerAngles[cid]);
          sx += faceNx[ot] * w;
          sy += faceNy[ot] * w;
          sz += faceNz[ot] * w;
        }
      }

      const slen = Math.hypot(sx, sy, sz);
      const anx = slen > 1e-8 ? sx / slen : fnx;
      const any = slen > 1e-8 ? sy / slen : fny;
      const anz = slen > 1e-8 ? sz / slen : fnz;

      const u = uvAttr.getX(vi);
      const v = uvAttr.getY(vi);
      const cr = colAttr ? colAttr.getX(vi) : 1;
      const cg = colAttr ? colAttr.getY(vi) : 1;
      const cb = colAttr ? colAttr.getZ(vi) : 1;

      const vKey = colAttr
        ? `${pKey}|${Math.round(anx * 200)},${Math.round(any * 200)},${Math.round(anz * 200)}|${Math.round(u * 200)},${Math.round(v * 200)}|${Math.round(cr * 100)},${Math.round(cg * 100)},${Math.round(cb * 100)}`
        : `${pKey}|${Math.round(anx * 200)},${Math.round(any * 200)},${Math.round(anz * 200)}|${Math.round(u * 200)},${Math.round(v * 200)}`;

      let outVi = dedupMap.get(vKey);
      if (outVi === undefined) {
        outVi = outPos.length / 3;
        dedupMap.set(vKey, outVi);
        outPos.push(px, py, pz);
        outNorm.push(anx, any, anz);
        outUv.push(u, v);
        if (outCol) outCol.push(cr, cg, cb);
      }
      outIdx.push(outVi);
    }
  }

  const finalVertCount = outPos.length / 3;
  if (finalVertCount > 65535) {
    throw new Error(`[carCadBuilder3d] Face-Weighted output ${finalVertCount} exceeds Uint16 limit`);
  }

  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.BufferAttribute(new Float32Array(outPos), 3));
  result.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(outNorm), 3));
  result.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(outUv), 2));
  if (outCol) {
    result.setAttribute('color', new THREE.BufferAttribute(new Float32Array(outCol), 3));
  }
  result.setIndex(new THREE.BufferAttribute(new Uint16Array(outIdx), 1));
  result.computeBoundingBox();
  result.computeBoundingSphere();
  if (g !== srcGeom) g.dispose();
  srcGeom.dispose();
  return result;
}

/**
 * Quad-strip lofted orientado garantindo normal externa CCW (FrontSide).
 *  dR = row(r+1) - row(r), dC = col(c+1) - col(c)
 *  flipWinding = false -> normal = dR x dC
 *  flipWinding = true  -> normal = dC x dR
 */
function buildOrientedQuadStrip(
  rows: ReadonlyArray<ReadonlyArray<Pt3>>,
  flipWinding = false
): THREE.BufferGeometry {
  const numRows = rows.length;
  const cols = rows[0].length;
  const pos = new Float32Array(numRows * cols * 3);
  const uv = new Float32Array(numRows * cols * 2);
  const idx: number[] = [];

  for (let r = 0; r < numRows; r++) {
    const v = numRows > 1 ? r / (numRows - 1) : 0;
    for (let c = 0; c < cols; c++) {
      const u = cols > 1 ? c / (cols - 1) : 0;
      const vi = r * cols + c;
      const pt = rows[r][c];
      pos[vi * 3] = pt[0];
      pos[vi * 3 + 1] = pt[1];
      pos[vi * 3 + 2] = pt[2];
      uv[vi * 2] = u;
      uv[vi * 2 + 1] = v;
    }
  }

  for (let r = 0; r < numRows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      if (!flipWinding) {
        idx.push(a, d, b, b, d, e);
      } else {
        idx.push(a, b, d, b, e, d);
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geom.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
  geom.computeVertexNormals();
  return geom;
}

/**
 * Prisma chanfrado compacto (ZERO BoxGeometry crua! 28 tris com chanfro real).
 */
function buildChamferedPrismBounds(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  bevel = 0.008
): THREE.BufferGeometry {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const minZ = Math.min(z0, z1);
  const maxZ = Math.max(z0, z1);
  const sx = Math.max(1e-4, maxX - minX);
  const sy = Math.max(1e-4, maxY - minY);
  const sz = Math.max(1e-4, maxZ - minZ);
  const b = Math.min(bevel, sx * 0.25, sy * 0.25, sz * 0.25);

  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const hw = sx * 0.5;
  const hh = sy * 0.5;

  const c = Math.min(b, hw * 0.42, hh * 0.42);
  const ring: Pt2[] = [
    [cx - hw + c, cy - hh],
    [cx + hw - c, cy - hh],
    [cx + hw, cy - hh + c],
    [cx + hw, cy + hh - c],
    [cx + hw - c, cy + hh],
    [cx - hw + c, cy + hh],
    [cx - hw, cy + hh - c],
    [cx - hw, cy - hh + c],
    [cx - hw + c, cy - hh],
  ];

  const rows: Pt3[][] = [
    ring.map(([px, py]) => [px, py, minZ] as Pt3),
    ring.map(([px, py]) => [px, py, maxZ] as Pt3),
  ];

  const parts: THREE.BufferGeometry[] = [buildOrientedQuadStrip(rows, true)];

  const capPoly = (z: number, facingPosZ: boolean): THREE.BufferGeometry => {
    const n = ring.length - 1;
    const pArr = new Float32Array((n + 1) * 3);
    const uArr = new Float32Array((n + 1) * 2);
    pArr[0] = cx;
    pArr[1] = cy;
    pArr[2] = z;
    uArr[0] = 0.5;
    uArr[1] = 0.5;
    for (let i = 0; i < n; i++) {
      pArr[(i + 1) * 3] = ring[i][0];
      pArr[(i + 1) * 3 + 1] = ring[i][1];
      pArr[(i + 1) * 3 + 2] = z;
      uArr[(i + 1) * 2] = (ring[i][0] - minX) / sx;
      uArr[(i + 1) * 2 + 1] = (ring[i][1] - minY) / sy;
    }
    const idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = 1 + i;
      const bIdx = 1 + ((i + 1) % n);
      if (facingPosZ) idx.push(0, a, bIdx);
      else idx.push(0, bIdx, a);
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(pArr, 3));
    cg.setAttribute('uv', new THREE.BufferAttribute(uArr, 2));
    cg.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
    cg.computeVertexNormals();
    return cg;
  };

  parts.push(capPoly(minZ, false));
  parts.push(capPoly(maxZ, true));
  return mergeGeometriesUint16(parts, false);
}

/**
 * Extrusão chanfrada ao longo de uma curva em planta XZ (sentido horário visto de +Y!).
 * `profileOutY`: pares [outOffset, y] percorrendo a seção fechada (base interna -> face externa -> topo interno).
 */
function buildPlanarSweepRibbon(
  pathXZ: ReadonlyArray<Pt2>,
  profileOutY: ReadonlyArray<Pt2>,
  capEnds = true
): THREE.BufferGeometry {
  const nPath = pathXZ.length;
  const nProf = profileOutY.length;
  const rows: Pt3[][] = [];

  const normalsOut: Pt2[] = [];
  for (let i = 0; i < nPath; i++) {
    const pPrev = pathXZ[Math.max(0, i - 1)];
    const pNext = pathXZ[Math.min(nPath - 1, i + 1)];
    const tx = pNext[0] - pPrev[0];
    const tz = pNext[1] - pPrev[1];
    const tLen = Math.max(1e-8, Math.hypot(tx, tz));
    normalsOut.push([tz / tLen, -tx / tLen]);
  }

  for (let i = 0; i < nPath; i++) {
    const [px, pz] = pathXZ[i];
    const [nx, nz] = normalsOut[i];
    const row: Pt3[] = [];
    for (let j = 0; j < nProf; j++) {
      const [outOff, py] = profileOutY[j];
      row.push([px + nx * outOff, py, pz + nz * outOff]);
    }
    rows.push(row);
  }

  const parts: THREE.BufferGeometry[] = [buildOrientedQuadStrip(rows, true)];

  if (capEnds && nProf >= 4) {
    const makeCap = (row: Pt3[], atStart: boolean): THREE.BufferGeometry => {
      const m = row.length - 1;
      let cx = 0, cy = 0, cz = 0;
      for (let j = 0; j < m; j++) {
        cx += row[j][0];
        cy += row[j][1];
        cz += row[j][2];
      }
      cx /= m;
      cy /= m;
      cz /= m;
      const pArr = new Float32Array((m + 1) * 3);
      const uArr = new Float32Array((m + 1) * 2);
      pArr[0] = cx; pArr[1] = cy; pArr[2] = cz;
      uArr[0] = 0.5; uArr[1] = 0.5;
      for (let j = 0; j < m; j++) {
        pArr[(j + 1) * 3] = row[j][0];
        pArr[(j + 1) * 3 + 1] = row[j][1];
        pArr[(j + 1) * 3 + 2] = row[j][2];
        uArr[(j + 1) * 2] = j / m;
        uArr[(j + 1) * 2 + 1] = 0.5;
      }
      const idx: number[] = [];
      for (let j = 0; j < m; j++) {
        const a = 1 + j;
        const b = 1 + ((j + 1) % m);
        if (atStart) idx.push(0, a, b);
        else idx.push(0, b, a);
      }
      const cg = new THREE.BufferGeometry();
      cg.setAttribute('position', new THREE.BufferAttribute(pArr, 3));
      cg.setAttribute('uv', new THREE.BufferAttribute(uArr, 2));
      cg.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
      cg.computeVertexNormals();
      return cg;
    };
    parts.push(makeCap(rows[0], true));
    parts.push(makeCap(rows[rows.length - 1], false));
  }

  return mergeGeometriesUint16(parts, false);
}

/**
 * Curva em "U" arredondada em planta XZ (sentido horário visto de +Y) com 6 segmentos por canto (r = 0.15 m)!
 */
function buildRoundedUPathXZ(
  halfW: number,
  zEnd: number,
  zTip: number,
  rCorner: number,
  isFront: boolean,
  crownBulge = 0.020,
  cornerSegs = 6
): Pt2[] {
  const pts: Pt2[] = [];
  const r = Math.min(rCorner, halfW * 0.42, Math.abs(zEnd - zTip) * 0.86);

  if (isFront) {
    const zCornerC = zTip + r;
    const xCornerL = -(halfW - r);
    const xCornerR = halfW - r;

    pts.push([-halfW, zEnd]);
    pts.push([-halfW, (zEnd + zCornerC) * 0.5]);
    for (let k = 0; k <= cornerSegs; k++) {
      const a = Math.PI + (k / cornerSegs) * (Math.PI * 0.5);
      pts.push([xCornerL + Math.cos(a) * r, zCornerC + Math.sin(a) * r]);
    }
    const frontSegs = 4;
    for (let k = 1; k < frontSegs; k++) {
      const u = k / frontSegs;
      const x = THREE.MathUtils.lerp(xCornerL, xCornerR, u);
      const bulge = Math.sin(u * Math.PI) * crownBulge;
      pts.push([x, zTip - bulge]);
    }
    for (let k = 0; k <= cornerSegs; k++) {
      const a = Math.PI * 1.5 + (k / cornerSegs) * (Math.PI * 0.5);
      pts.push([xCornerR + Math.cos(a) * r, zCornerC + Math.sin(a) * r]);
    }
    pts.push([halfW, (zEnd + zCornerC) * 0.5]);
    pts.push([halfW, zEnd]);
  } else {
    const zCornerC = zTip - r;
    const xCornerR = halfW - r;
    const xCornerL = -(halfW - r);

    pts.push([halfW, zEnd]);
    pts.push([halfW, (zEnd + zCornerC) * 0.5]);
    for (let k = 0; k <= cornerSegs; k++) {
      const a = (k / cornerSegs) * (Math.PI * 0.5);
      pts.push([xCornerR + Math.cos(a) * r, zCornerC + Math.sin(a) * r]);
    }
    const rearSegs = 4;
    for (let k = 1; k < rearSegs; k++) {
      const u = k / rearSegs;
      const x = THREE.MathUtils.lerp(xCornerR, xCornerL, u);
      const bulge = Math.sin(u * Math.PI) * crownBulge;
      pts.push([x, zTip + bulge]);
    }
    for (let k = 0; k <= cornerSegs; k++) {
      const a = Math.PI * 0.5 + (k / cornerSegs) * (Math.PI * 0.5);
      pts.push([xCornerL + Math.cos(a) * r, zCornerC + Math.sin(a) * r]);
    }
    pts.push([-halfW, (zEnd + zCornerC) * 0.5]);
    pts.push([-halfW, zEnd]);
  }

  return pts;
}

/**
 * Perfil vertical com CHANFRO INFERIOR RECOLHIDO REAL (zero tijolo vertical nos para-choques!).
 *  - face dianteira/traseira em out = 0.000 entre yFaceBot..yTop
 *  - recolhe suavemente para trás (-tuckDepth) até yBottom!
 */
function buildTuckedBumperProfile(
  yBottom: number,
  yFaceBot: number,
  yTop: number,
  tuckDepth: number,
  backDepth: number
): Pt2[] {
  const yMidTuck = THREE.MathUtils.lerp(yBottom, yFaceBot, 0.52);
  const tuckMid = tuckDepth * 0.42;
  return [
    [-backDepth, yBottom + 0.008],
    [-tuckDepth, yBottom],
    [-tuckMid, yMidTuck],
    [0.0, yFaceBot],
    [0.006, THREE.MathUtils.lerp(yFaceBot, yTop, 0.52)],
    [0.0, yTop - 0.018],
    [-0.022, yTop],
    [-backDepth, yTop - 0.006],
    [-backDepth, yBottom + 0.008],
  ];
}

// ============================================================================
// 2. TEXTURAS PROCEDURAIS PBR ZERO-404 (PANEL GAPS 1024, SAIA, BBS 14", ÓPTICA & AO)
// ============================================================================

interface ProceduralTextureBundle {
  paintAlbedoMap: THREE.CanvasTexture;
  paintRoughMap: THREE.CanvasTexture;
  paintNormalMap: THREE.CanvasTexture;
  saiaTrimRoughMap: THREE.CanvasTexture;
  saiaTrimMetalMap: THREE.CanvasTexture;
  wheelMap: THREE.CanvasTexture;
  wheelRoughMap: THREE.CanvasTexture;
  wheelMetalMap: THREE.CanvasTexture;
  wheelBumpMap: THREE.CanvasTexture;
  frontOpticsBadgesMap: THREE.CanvasTexture;
  frontOpticsBadgesEmissiveMap: THREE.CanvasTexture;
  frontOpticsBadgesRoughMap: THREE.CanvasTexture;
  frontOpticsBadgesMetalMap: THREE.CanvasTexture;
  rearOpticsMap: THREE.CanvasTexture;
  rearOpticsEmissiveMap: THREE.CanvasTexture;
  glassLensTex: THREE.CanvasTexture;
  opticsFlutedNormalMap: THREE.CanvasTexture;
  aoGroundShadowTex: THREE.CanvasTexture;
  groundLightProjTex: THREE.CanvasTexture;
  dispose(): void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D | null] {
  if (typeof document === 'undefined') {
    return [{ width: w, height: h } as unknown as HTMLCanvasElement, null];
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function createProceduralCarTextures(
  plateText: string,
  maxAnisotropy: number,
  spec: CarBlueprintSpec,
  shadowW: number,
  shadowL: number,
  zFrontAxle: number,
  zRearAxle: number
): ProceduralTextureBundle {
  const aniso = Math.max(1, Math.min(4, maxAnisotropy));

  // --- 0A. 1024x1024 Panel Gaps (~4 mm) & Crevice AO Atlas para Lataria Pintada:
  //   Layout UV (flipY=true -> canvasY = (1 - v) * 1024):
  //     Left Side  (nx < 0): u [0.02..0.98] -> s [-1.770..+1.905], v [0.02..0.24] -> y [0.46..1.33]
  //     Right Side (nx > 0): u [0.02..0.98] -> s [-1.770..+1.905], v [0.26..0.48] -> y [0.46..1.33]
  //     Top        (ny > .55): u [0.02..0.72] -> s [-1.770..+1.905], v [0.52..0.98] -> x [-0.805..+0.805]
  //     Rear Panel (nz > .55): u [0.74..0.98] -> x [-0.805..+0.805], v [0.52..0.98] -> y [0.46..1.33]
  const [pAlbC, pAlbCtx] = makeCanvas(1024, 1024);
  const [pRghC, pRghCtx] = makeCanvas(1024, 1024);
  const [pNrmC, pNrmCtx] = makeCanvas(1024, 1024);
  if (pAlbCtx && pRghCtx && pNrmCtx) {
    pAlbCtx.fillStyle = '#ffffff';
    pAlbCtx.fillRect(0, 0, 1024, 1024);
    pRghCtx.fillStyle = 'rgb(49,49,49)'; // roughness 0.192 (>= 0.092!)
    pRghCtx.fillRect(0, 0, 1024, 1024);
    pNrmCtx.fillStyle = 'rgb(128,128,255)'; // tangent-space neutral (0, 0, +1)
    pNrmCtx.fillRect(0, 0, 1024, 1024);

    // Helper: desenha chanfro tangent-space 100% alinhado à fenda UV (borda esq/sup R,G=175; dir/inf R,G=80; centro=128)
    const strokeBeveledNormalGap = (x0: number, y0: number, x1: number, y1: number) => {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.max(1e-4, Math.hypot(dx, dy));
      // Normal 2D da fenda em espaço de tela (px->dir, py->baixo)
      const nx = -dy / len;
      const ny = dx / len;
      const absX = Math.abs(nx);
      const absY = Math.abs(ny);
      const off = 2.6;

      // Em canvas Y aponta para baixo, mas em Three.js flipY=true V aponta para cima -> inverter sinal Y no canal G
      const posR = absX >= absY ? 175 : Math.round(128 + nx * 47);
      const negR = absX >= absY ? 80 : Math.round(128 - nx * 47);
      const posG = absY > absX ? 175 : Math.round(128 - ny * 47);
      const negG = absY > absX ? 80 : Math.round(128 + ny * 47);

      if (absX >= absY) {
        // Fenda vertical: borda esquerda inclinada (R=175), borda direita inclinada (R=80)
        const sgnX = nx >= 0 ? 1 : -1;
        pNrmCtx.strokeStyle = 'rgb(175,128,242)';
        pNrmCtx.lineWidth = 2.6;
        pNrmCtx.beginPath();
        pNrmCtx.moveTo(x0 - sgnX * off, y0);
        pNrmCtx.lineTo(x1 - sgnX * off, y1);
        pNrmCtx.stroke();

        pNrmCtx.strokeStyle = 'rgb(80,128,242)';
        pNrmCtx.lineWidth = 2.6;
        pNrmCtx.beginPath();
        pNrmCtx.moveTo(x0 + sgnX * off, y0);
        pNrmCtx.lineTo(x1 + sgnX * off, y1);
        pNrmCtx.stroke();
      } else {
        // Fenda horizontal: borda superior inclinada (G=175), borda inferior inclinada (G=80)
        const sgnY = ny >= 0 ? 1 : -1;
        pNrmCtx.strokeStyle = 'rgb(128,175,242)';
        pNrmCtx.lineWidth = 2.6;
        pNrmCtx.beginPath();
        pNrmCtx.moveTo(x0, y0 - sgnY * off);
        pNrmCtx.lineTo(x1, y1 - sgnY * off);
        pNrmCtx.stroke();

        pNrmCtx.strokeStyle = 'rgb(128,80,242)';
        pNrmCtx.lineWidth = 2.6;
        pNrmCtx.beginPath();
        pNrmCtx.moveTo(x0, y0 + sgnY * off);
        pNrmCtx.lineTo(x1, y1 + sgnY * off);
        pNrmCtx.stroke();
      }
      // Manter centro neutro dentro da fenda
      pNrmCtx.strokeStyle = 'rgb(128,128,255)';
      pNrmCtx.lineWidth = 2.2;
      pNrmCtx.beginPath();
      pNrmCtx.moveTo(x0, y0);
      pNrmCtx.lineTo(x1, y1);
      pNrmCtx.stroke();
      void posR; void negR; void posG; void negG;
    };

    const sToU = (s: number, u0 = 0.02, u1 = 0.98) =>
      (u0 + THREE.MathUtils.clamp((s + 1.770) / 3.675, 0, 1) * (u1 - u0)) * 1024;
    const drawSideGaps = (vBot: number, vTop: number, hasFuelDoor: boolean) => {
      const yToPy = (y: number) => {
        const t = THREE.MathUtils.clamp((y - 0.460) / 0.870, 0, 1);
        const v = vBot + t * (vTop - vBot);
        return (1 - v) * 1024;
      };
      const pyBot = yToPy(0.466);
      const pyBelt = yToPy(0.795);
      const pyCrease = yToPy(0.695);
      const pyNose = yToPy(0.700);

      // Sombra sutil AO acima do friso lateral (0.466 m)
      const beltAo = pAlbCtx.createLinearGradient(0, pyBot - 16, 0, pyBot + 2);
      beltAo.addColorStop(0.0, 'rgba(255,255,255,0)');
      beltAo.addColorStop(1.0, 'rgba(35,8,10,0.34)');
      pAlbCtx.fillStyle = beltAo;
      pAlbCtx.fillRect(sToU(-1.770), pyBot - 16, sToU(1.905) - sToU(-1.770), 18);

      // Realce/AO fino no vinco lateral estampado reto (y = 0.695 m) + normal chanfrado
      pAlbCtx.strokeStyle = 'rgba(25,5,7,0.22)';
      pAlbCtx.lineWidth = 2.0;
      pAlbCtx.beginPath();
      pAlbCtx.moveTo(sToU(-1.750), pyCrease);
      pAlbCtx.lineTo(sToU(0.760), pyCrease);
      pAlbCtx.lineTo(sToU(1.900), yToPy(0.660));
      pAlbCtx.stroke();
      strokeBeveledNormalGap(sToU(-1.750), pyCrease, sToU(0.760), pyCrease);
      strokeBeveledNormalGap(sToU(0.760), pyCrease, sToU(1.900), yToPy(0.660));

      // Vãos reais (~4 mm) das portas: dianteiro (s = +0.74) e traseiro (s = -0.22), + capô + tampa traseira
      const strokeGap = (x0: number, y0: number, x1: number, y1: number) => {
        pAlbCtx.strokeStyle = 'rgba(42,10,12,0.35)';
        pAlbCtx.lineWidth = 6;
        pAlbCtx.beginPath();
        pAlbCtx.moveTo(x0, y0);
        pAlbCtx.lineTo(x1, y1);
        pAlbCtx.stroke();
        pAlbCtx.strokeStyle = '#260709';
        pAlbCtx.lineWidth = 2.4;
        pAlbCtx.beginPath();
        pAlbCtx.moveTo(x0, y0);
        pAlbCtx.lineTo(x1, y1);
        pAlbCtx.stroke();
        pRghCtx.strokeStyle = 'rgb(156,156,156)'; // rough 0.61 dentro do vinco
        pRghCtx.lineWidth = 3.2;
        pRghCtx.beginPath();
        pRghCtx.moveTo(x0, y0);
        pRghCtx.lineTo(x1, y1);
        pRghCtx.stroke();
        strokeBeveledNormalGap(x0, y0, x1, y1);
      };
      strokeGap(sToU(0.740), pyBot, sToU(0.740), pyBelt);
      strokeGap(sToU(-0.220), pyBot, sToU(-0.220), pyBelt);
      strokeGap(sToU(-1.700), pyBot, sToU(-1.700), yToPy(0.805));
      strokeGap(sToU(0.760), pyBelt - 2, sToU(1.900), pyNose - 2);

      // Portinhola de combustível EXCLUSIVAMENTE na lateral direita (s = -1.46..-1.32, y = 0.65..0.75)
      if (hasFuelDoor) {
        const fx0 = sToU(-1.46), fx1 = sToU(-1.32);
        const fy0 = yToPy(0.75), fy1 = yToPy(0.65);
        strokeGap(fx0, fy0, fx1, fy0);
        strokeGap(fx1, fy0, fx1, fy1);
        strokeGap(fx1, fy1, fx0, fy1);
        strokeGap(fx0, fy1, fx0, fy0);
      }
    };
    drawSideGaps(0.02, 0.24, false); // Esquerda
    drawSideGaps(0.26, 0.48, true); // Direita (portinhola de combustível!)

    // Topo: frestas laterais e frontal do capô + sombra da churrasqueira
    const topXToPy = (x: number) => {
      const v = 0.52 + THREE.MathUtils.clamp((x + 0.805) / 1.610, 0, 1) * 0.46;
      return (1 - v) * 1024;
    };
    const strokeTopGap = (s0: number, x0: number, s1: number, x1: number) => {
      const uA = sToU(s0, 0.02, 0.72), yA = topXToPy(x0);
      const uB = sToU(s1, 0.02, 0.72), yB = topXToPy(x1);
      pAlbCtx.strokeStyle = 'rgba(42,10,12,0.34)';
      pAlbCtx.lineWidth = 6;
      pAlbCtx.beginPath(); pAlbCtx.moveTo(uA, yA); pAlbCtx.lineTo(uB, yB); pAlbCtx.stroke();
      pAlbCtx.strokeStyle = '#260709';
      pAlbCtx.lineWidth = 2.4;
      pAlbCtx.beginPath(); pAlbCtx.moveTo(uA, yA); pAlbCtx.lineTo(uB, yB); pAlbCtx.stroke();
      pRghCtx.strokeStyle = 'rgb(156,156,156)';
      pRghCtx.lineWidth = 3.2;
      pRghCtx.beginPath(); pRghCtx.moveTo(uA, yA); pRghCtx.lineTo(uB, yB); pRghCtx.stroke();
      strokeBeveledNormalGap(uA, yA, uB, yB);
    };
    strokeTopGap(0.76, -0.64, 1.88, -0.64);
    strokeTopGap(0.76, 0.64, 1.88, 0.64);
    strokeTopGap(1.88, -0.64, 1.88, 0.64);
    strokeTopGap(0.765, -0.64, 0.765, 0.64);
    strokeTopGap(-1.70, -0.65, -1.70, 0.65);

    // Painel Traseiro: vão da tampa + AO do rebaixo da placa
    const rearXToPx = (x: number) => (0.74 + THREE.MathUtils.clamp((x + 0.805) / 1.610, 0, 1) * 0.24) * 1024;
    const rearYToPy = (y: number) => (1 - (0.52 + THREE.MathUtils.clamp((y - 0.460) / 0.870, 0, 1) * 0.46)) * 1024;
    const strokeRearGap = (x0: number, y0: number, x1: number, y1: number) => {
      const rx0 = rearXToPx(x0), ry0 = rearYToPy(y0), rx1 = rearXToPx(x1), ry1 = rearYToPy(y1);
      pAlbCtx.strokeStyle = '#260709';
      pAlbCtx.lineWidth = 2.4;
      pAlbCtx.beginPath(); pAlbCtx.moveTo(rx0, ry0); pAlbCtx.lineTo(rx1, ry1); pAlbCtx.stroke();
      pRghCtx.strokeStyle = 'rgb(156,156,156)';
      pRghCtx.lineWidth = 3.2;
      pRghCtx.beginPath(); pRghCtx.moveTo(rx0, ry0); pRghCtx.lineTo(rx1, ry1); pRghCtx.stroke();
      strokeBeveledNormalGap(rx0, ry0, rx1, ry1);
    };
    strokeRearGap(-0.66, 0.48, -0.66, 0.80);
    strokeRearGap(0.66, 0.48, 0.66, 0.80);
    strokeRearGap(-0.24, 0.52, -0.24, 0.685);
    strokeRearGap(0.24, 0.52, 0.24, 0.685);
    strokeRearGap(-0.24, 0.685, 0.24, 0.685);
  }
  const paintAlbedoMap = new THREE.CanvasTexture(pAlbC);
  paintAlbedoMap.colorSpace = THREE.SRGBColorSpace;
  paintAlbedoMap.anisotropy = aniso;
  const paintRoughMap = new THREE.CanvasTexture(pRghC);
  paintRoughMap.colorSpace = THREE.NoColorSpace;
  paintRoughMap.anisotropy = aniso;
  const paintNormalMap = new THREE.CanvasTexture(pNrmC);
  paintNormalMap.colorSpace = THREE.NoColorSpace;
  paintNormalMap.anisotropy = aniso;

  // --- 0B. Saia e Blusa + Trim + Wheel-Well PBR Maps (128x16, 3 faixas em U):
  //     [u: 0.00..0.33] = Prata Metálico Saia e Blusa (roughness 0.31, metalness 0.267)
  //     [u: 0.33..0.67] = Preto Acetinado frisos/filete/aerofólio (roughness 0.56, metalness 0.06)
  //     [u: 0.67..1.00] = Caixa de roda/assoalho ultra-fosco (roughness 0.95, metalness 0.00)
  const [stRoughC, stRCtx] = makeCanvas(128, 16);
  const [stMetalC, stMCtx] = makeCanvas(128, 16);
  if (stRCtx && stMCtx) {
    stRCtx.fillStyle = 'rgb(79,79,79)'; // 0.310
    stRCtx.fillRect(0, 0, 43, 16);
    stMCtx.fillStyle = 'rgb(68,68,68)'; // 0.267 — prata metálico limpo sem tingimento azulado noturno
    stMCtx.fillRect(0, 0, 43, 16);

    stRCtx.fillStyle = 'rgb(143,143,143)'; // 0.561
    stRCtx.fillRect(43, 0, 43, 16);
    stMCtx.fillStyle = 'rgb(15,15,15)'; // 0.059
    stMCtx.fillRect(43, 0, 43, 16);

    stRCtx.fillStyle = 'rgb(242,242,242)'; // 0.949
    stRCtx.fillRect(86, 0, 42, 16);
    stMCtx.fillStyle = 'rgb(0,0,0)';
    stMCtx.fillRect(86, 0, 42, 16);
  }
  const saiaTrimRoughMap = new THREE.CanvasTexture(stRoughC);
  saiaTrimRoughMap.colorSpace = THREE.NoColorSpace;
  saiaTrimRoughMap.minFilter = THREE.NearestFilter;
  saiaTrimRoughMap.magFilter = THREE.NearestFilter;
  const saiaTrimMetalMap = new THREE.CanvasTexture(stMetalC);
  saiaTrimMetalMap.colorSpace = THREE.NoColorSpace;
  saiaTrimMetalMap.minFilter = THREE.NearestFilter;
  saiaTrimMetalMap.magFilter = THREE.NearestFilter;

  // --- A. Wheel BBS 14" PBR Atlas (512x256):
  //     [u: 0.00..0.44] = Pneu borracha fosca (#15171b, rough 0.78, metal 0.00)
  //     [u: 0.44..0.64] = Tala polida cromada BBS (rough 0.14, metal 0.92)
  //     [u: 0.64..0.84] = Malha raiada prata BBS (v: 0.32..1.0) + fundo escuro cavidade (v: 0.0..0.32)
  //     [u: 0.84..1.00] = Disco de freio aço escovado (rough 0.30, metal 0.86)
  const [wMapC, wMapCtx] = makeCanvas(512, 256);
  const [wRoughC, wRoughCtx] = makeCanvas(512, 256);
  const [wMetalC, wMetalCtx] = makeCanvas(512, 256);
  const [wBumpC, wBumpCtx] = makeCanvas(512, 256);
  if (wMapCtx && wRoughCtx && wMetalCtx && wBumpCtx) {
    // Base bump neutro (128)
    wBumpCtx.fillStyle = 'rgb(128,128,128)';
    wBumpCtx.fillRect(0, 0, 512, 256);

    // 1. Pneu borracha fosca (#15171b, rough 0.78) com sulcos longitudinais/diagonais + relevo de ombro/flanco
    wMapCtx.fillStyle = '#15171b';
    wMapCtx.fillRect(0, 0, 226, 256);
    wBumpCtx.fillStyle = 'rgb(156,156,156)';
    wBumpCtx.fillRect(0, 0, 226, 256);
    // Sulcos longitudinais da banda de rodagem
    wMapCtx.fillStyle = '#0b0d10';
    wBumpCtx.fillStyle = 'rgb(42,42,42)';
    for (let x = 22; x < 164; x += 28) {
      wMapCtx.fillRect(x, 0, 8, 256);
      wBumpCtx.fillRect(x, 0, 8, 256);
    }
    // Sulcos diagonais de escoamento entre canais
    wMapCtx.strokeStyle = '#0c0e12';
    wMapCtx.lineWidth = 4;
    wBumpCtx.strokeStyle = 'rgb(52,52,52)';
    wBumpCtx.lineWidth = 4;
    for (let y = -32; y < 288; y += 22) {
      for (let x = 6; x < 162; x += 28) {
        wMapCtx.beginPath(); wMapCtx.moveTo(x, y); wMapCtx.lineTo(x + 16, y + 10); wMapCtx.stroke();
        wBumpCtx.beginPath(); wBumpCtx.moveTo(x, y); wBumpCtx.lineTo(x + 16, y + 10); wBumpCtx.stroke();
      }
    }
    // Nervura de ombro e marcação sutil de flanco (sem texto ilegível)
    wMapCtx.strokeStyle = '#242932';
    wMapCtx.lineWidth = 3;
    wMapCtx.strokeRect(172, 6, 46, 244);
    wBumpCtx.strokeStyle = 'rgb(206,206,206)';
    wBumpCtx.lineWidth = 3;
    wBumpCtx.strokeRect(174, 6, 42, 244);
    wBumpCtx.strokeStyle = 'rgb(184,184,184)';
    wBumpCtx.lineWidth = 2;
    for (let y = 16; y < 248; y += 26) {
      wBumpCtx.beginPath(); wBumpCtx.moveTo(180, y); wBumpCtx.lineTo(208, y); wBumpCtx.stroke();
    }
    wRoughCtx.fillStyle = 'rgb(199,199,199)'; // 0.780
    wRoughCtx.fillRect(0, 0, 226, 256);
    wMetalCtx.fillStyle = 'rgb(0,0,0)';
    wMetalCtx.fillRect(0, 0, 226, 256);

    // 2. Tala polida cromada BBS (rough 0.14, metal 0.92)
    const lipGrad = wMapCtx.createLinearGradient(226, 0, 328, 256);
    lipGrad.addColorStop(0.0, '#dae2ec');
    lipGrad.addColorStop(0.5, '#f8fbff');
    lipGrad.addColorStop(1.0, '#c2ccd8');
    wMapCtx.fillStyle = lipGrad;
    wMapCtx.fillRect(226, 0, 102, 256);
    wRoughCtx.fillStyle = 'rgb(36,36,36)'; // 0.141 (>= 0.092!)
    wRoughCtx.fillRect(226, 0, 102, 256);
    wMetalCtx.fillStyle = 'rgb(235,235,235)'; // 0.922
    wMetalCtx.fillRect(226, 0, 102, 256);

    // 3. Malha raiada prata BBS
    const meshGrad = wMapCtx.createLinearGradient(328, 0, 430, 174);
    meshGrad.addColorStop(0.0, '#b6bec8');
    meshGrad.addColorStop(0.5, '#e2e8f0');
    meshGrad.addColorStop(1.0, '#9ea7b2');
    wMapCtx.fillStyle = meshGrad;
    wMapCtx.fillRect(328, 0, 102, 174);
    wMapCtx.fillStyle = '#0b0d12';
    wMapCtx.fillRect(328, 174, 102, 82);
    wRoughCtx.fillStyle = 'rgb(56,56,56)'; // 0.220
    wRoughCtx.fillRect(328, 0, 102, 174);
    wRoughCtx.fillStyle = 'rgb(200,200,200)';
    wRoughCtx.fillRect(328, 174, 102, 82);
    wMetalCtx.fillStyle = 'rgb(210,210,210)';
    wMetalCtx.fillRect(328, 0, 102, 174);
    wMetalCtx.fillStyle = 'rgb(32,32,32)';
    wMetalCtx.fillRect(328, 174, 102, 82);

    // 4. Disco de freio escovado radial (anéis concêntricos roughness 0.18..0.42 + furos/ranhuras sutis de ventilação!)
    wMapCtx.fillStyle = '#9aa3af';
    wMapCtx.fillRect(430, 0, 82, 256);
    wMetalCtx.fillStyle = 'rgb(224,224,224)';
    wMetalCtx.fillRect(430, 0, 82, 256);
    for (let y = 0; y < 256; y++) {
      const ringWave = 0.5 + 0.5 * Math.sin(y * 0.92) * 0.65 + 0.5 * Math.sin(y * 2.35) * 0.35;
      const rVal = Math.round(46 + Math.min(1, ringWave) * 61); // 0.180..0.420!
      const bVal = Math.round(108 + Math.min(1, ringWave) * 52);
      const aVal = Math.round(126 + Math.min(1, ringWave) * 44);
      wRoughCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
      wRoughCtx.fillRect(430, y, 82, 1);
      wBumpCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      wBumpCtx.fillRect(430, y, 82, 1);
      wMapCtx.fillStyle = `rgb(${aVal},${aVal + 4},${aVal + 10})`;
      wMapCtx.fillRect(430, y, 82, 1);
    }
    // Ranhuras e furos sutis de ventilação no rotor
    wMapCtx.fillStyle = '#3a404a';
    wBumpCtx.fillStyle = 'rgb(36,36,36)';
    wRoughCtx.fillStyle = 'rgb(168,168,168)';
    for (let y = 16; y < 248; y += 32) {
      wMapCtx.beginPath(); wMapCtx.arc(454, y, 3.2, 0, Math.PI * 2); wMapCtx.fill();
      wMapCtx.beginPath(); wMapCtx.arc(482, y + 14, 3.2, 0, Math.PI * 2); wMapCtx.fill();
      wBumpCtx.beginPath(); wBumpCtx.arc(454, y, 3.4, 0, Math.PI * 2); wBumpCtx.fill();
      wBumpCtx.beginPath(); wBumpCtx.arc(482, y + 14, 3.4, 0, Math.PI * 2); wBumpCtx.fill();
      wRoughCtx.beginPath(); wRoughCtx.arc(454, y, 3.2, 0, Math.PI * 2); wRoughCtx.fill();
      wRoughCtx.beginPath(); wRoughCtx.arc(482, y + 14, 3.2, 0, Math.PI * 2); wRoughCtx.fill();
    }
  }
  const wheelMap = new THREE.CanvasTexture(wMapC);
  wheelMap.colorSpace = THREE.SRGBColorSpace;
  wheelMap.anisotropy = aniso;
  const wheelRoughMap = new THREE.CanvasTexture(wRoughC);
  wheelRoughMap.colorSpace = THREE.NoColorSpace;
  wheelRoughMap.anisotropy = aniso;
  const wheelMetalMap = new THREE.CanvasTexture(wMetalC);
  wheelMetalMap.colorSpace = THREE.NoColorSpace;
  wheelMetalMap.anisotropy = aniso;
  const wheelBumpMap = new THREE.CanvasTexture(wBumpC);
  wheelBumpMap.colorSpace = THREE.NoColorSpace;
  wheelBumpMap.anisotropy = aniso;

  // --- B. Atlas PBR Unificado Óptica Dianteira 3D + Emblemas VW/GTI + Placas + Escape (1024x512, 1 draw call!):
  //   Metade Superior (v: 0.50..1.00 -> canvasY: 0..256):
  //     [u: 0.00..0.38] Farol Chinesinha Máscara Negra + Refletor Parabólico Cromado + Núcleo Quente
  //     [u: 0.38..0.54] Milha Redondo dianteiro + Refletor Cromado
  //     [u: 0.54..0.70] Pisca Âmbar envolvente com aletas
  //     [u: 0.70..0.86] Emblema Circular VW cromado
  //     [u: 0.86..1.00] Aço escovado / cromo escuro (aros milha & ponteiras duplas)
  //   Metade Inferior (v: 0.00..0.50 -> canvasY: 256..512):
  //     [u: 0.00..0.38] Farol de neblina retangular com refletor
  //     [u: 0.38..0.70] Placa brasileira GTI-1993 iluminada
  //     [u: 0.70..0.86] Badge "GTi" (GT prata + i vermelho) & "GTI" grade
  //     [u: 0.86..1.00] Interior oco preto das ponteiras duplas
  const [fobC, fobCtx] = makeCanvas(1024, 512);
  const [fobEmC, fobEmCtx] = makeCanvas(1024, 512);
  const [fobRghC, fobRCtx] = makeCanvas(1024, 512);
  const [fobMetC, fobMCtx] = makeCanvas(1024, 512);
  if (fobCtx && fobEmCtx && fobRCtx && fobMCtx) {
    fobCtx.fillStyle = '#090b0f'; fobCtx.fillRect(0, 0, 1024, 512);
    fobEmCtx.fillStyle = '#000000'; fobEmCtx.fillRect(0, 0, 1024, 512);
    fobRCtx.fillStyle = 'rgb(115,115,115)'; fobRCtx.fillRect(0, 0, 1024, 512);
    fobMCtx.fillStyle = 'rgb(20,20,20)'; fobMCtx.fillRect(0, 0, 1024, 512);

    // 1. Farol principal Máscara Negra (#090b0f) + Refletor Parabólico Cromado (u: 0..0.38, cy: 0..256)
    const reflGrad = fobCtx.createRadialGradient(195, 128, 12, 195, 128, 145);
    reflGrad.addColorStop(0.0, '#fffcf2');
    reflGrad.addColorStop(0.28, '#f0e2c0');
    reflGrad.addColorStop(0.58, '#c6ced8');
    reflGrad.addColorStop(0.84, '#4e5662');
    reflGrad.addColorStop(1.0, '#090b0f');
    fobCtx.fillStyle = reflGrad;
    fobCtx.fillRect(38, 28, 314, 200);
    fobRCtx.fillStyle = 'rgb(36,36,36)'; // rough 0.141 no refletor cromado!
    fobRCtx.fillRect(38, 28, 314, 200);
    fobMCtx.fillStyle = 'rgb(235,235,235)'; // metal 0.922 no refletor cromado!
    fobMCtx.fillRect(38, 28, 314, 200);
    const bulbEm = fobEmCtx.createRadialGradient(195, 128, 8, 195, 128, 118);
    bulbEm.addColorStop(0.0, '#fff8e2');
    bulbEm.addColorStop(0.35, '#eed29e');
    bulbEm.addColorStop(0.78, '#362e22');
    bulbEm.addColorStop(1.0, '#040507');
    fobEmCtx.fillStyle = bulbEm;
    fobEmCtx.fillRect(48, 38, 294, 180);

    // 2. Milha Redondo (px 389..553, cy: 0..256)
    const mG = fobCtx.createRadialGradient(471, 128, 8, 471, 128, 72);
    mG.addColorStop(0.0, '#ffffff');
    mG.addColorStop(0.45, '#f6e6c4');
    mG.addColorStop(0.85, '#9ea8b6');
    mG.addColorStop(1.0, '#1c2028');
    fobCtx.fillStyle = mG;
    fobCtx.fillRect(392, 16, 158, 224);
    fobRCtx.fillStyle = 'rgb(36,36,36)';
    fobRCtx.fillRect(392, 16, 158, 224);
    fobMCtx.fillStyle = 'rgb(235,235,235)';
    fobMCtx.fillRect(392, 16, 158, 224);
    const mE = fobEmCtx.createRadialGradient(471, 128, 6, 471, 128, 64);
    mE.addColorStop(0.0, '#fff9e8');
    mE.addColorStop(0.55, '#dfc08c');
    mE.addColorStop(1.0, '#14161a');
    fobEmCtx.fillStyle = mE;
    fobEmCtx.fillRect(395, 20, 152, 216);

    // 3. Pisca Âmbar envolvente (px 553..717, cy: 0..256)
    const aG = fobCtx.createLinearGradient(553, 0, 717, 256);
    aG.addColorStop(0.0, '#ffca58');
    aG.addColorStop(0.5, '#f0941e');
    aG.addColorStop(1.0, '#aa560c');
    fobCtx.fillStyle = aG;
    fobCtx.fillRect(553, 0, 164, 256);
    fobCtx.strokeStyle = 'rgba(64,28,4,0.40)';
    fobCtx.lineWidth = 4;
    for (let y = 20; y < 245; y += 26) {
      fobCtx.beginPath(); fobCtx.moveTo(553, y); fobCtx.lineTo(717, y); fobCtx.stroke();
    }
    fobRCtx.fillStyle = 'rgb(44,44,44)';
    fobRCtx.fillRect(553, 0, 164, 256);
    fobMCtx.fillStyle = 'rgb(160,160,160)';
    fobMCtx.fillRect(553, 0, 164, 256);
    fobEmCtx.fillStyle = '#cf7416';
    fobEmCtx.fillRect(560, 16, 150, 224);

    // 4. Emblema circular VW cromado (px 717..881, cy: 0..256)
    fobCtx.fillStyle = '#12151b';
    fobCtx.fillRect(717, 0, 164, 256);
    fobCtx.strokeStyle = '#f2f6fb';
    fobCtx.lineWidth = 14;
    fobCtx.beginPath(); fobCtx.arc(799, 128, 86, 0, Math.PI * 2); fobCtx.stroke();
    fobCtx.beginPath();
    fobCtx.moveTo(756, 62); fobCtx.lineTo(799, 124); fobCtx.lineTo(842, 62);
    fobCtx.moveTo(744, 96); fobCtx.lineTo(776, 186); fobCtx.lineTo(799, 140); fobCtx.lineTo(822, 186); fobCtx.lineTo(854, 96);
    fobCtx.stroke();
    fobRCtx.fillStyle = 'rgb(36,36,36)';
    fobRCtx.fillRect(717, 0, 164, 256);
    fobMCtx.fillStyle = 'rgb(235,235,235)';
    fobMCtx.fillRect(717, 0, 164, 256);

    // 5. Aço escovado / cromo escuro (px 881..1024, cy: 0..256)
    const chG = fobCtx.createLinearGradient(881, 0, 1024, 256);
    chG.addColorStop(0.0, '#b2bac6');
    chG.addColorStop(0.5, '#f2f6fc');
    chG.addColorStop(1.0, '#788290');
    fobCtx.fillStyle = chG;
    fobCtx.fillRect(881, 0, 143, 256);
    fobRCtx.fillStyle = 'rgb(54,54,54)';
    fobRCtx.fillRect(881, 0, 143, 256);
    fobMCtx.fillStyle = 'rgb(225,225,225)';
    fobMCtx.fillRect(881, 0, 143, 256);

    // 6. Farol de neblina inferior retangular (px 0..389, cy: 256..512)
    const fgG = fobCtx.createRadialGradient(195, 384, 10, 195, 384, 130);
    fgG.addColorStop(0.0, '#fff7de');
    fgG.addColorStop(0.55, '#d6c090');
    fgG.addColorStop(0.88, '#666c76');
    fgG.addColorStop(1.0, '#101216');
    fobCtx.fillStyle = fgG;
    fobCtx.fillRect(20, 276, 349, 216);
    fobRCtx.fillStyle = 'rgb(38,38,38)';
    fobRCtx.fillRect(20, 276, 349, 216);
    fobMCtx.fillStyle = 'rgb(220,220,220)';
    fobMCtx.fillRect(20, 276, 349, 216);
    fobEmCtx.fillStyle = '#e0c28a';
    fobEmCtx.fillRect(36, 290, 316, 188);

    // 7. Placa clássica 1993 em alta definição (canvas 512x128 com caracteres em alto-relevo + tarja RJ)
    const [plHiC, plHiCtx] = makeCanvas(512, 128);
    if (plHiCtx) {
      const bg = plHiCtx.createLinearGradient(0, 0, 0, 128);
      bg.addColorStop(0.0, '#c8cfd6');
      bg.addColorStop(0.5, '#d9dfe6');
      bg.addColorStop(1.0, '#aeb6bf');
      plHiCtx.fillStyle = bg;
      plHiCtx.fillRect(0, 0, 512, 128);
      // Borda chanfrada metálica
      plHiCtx.strokeStyle = '#6f7780';
      plHiCtx.lineWidth = 8;
      plHiCtx.strokeRect(4, 4, 504, 120);
      plHiCtx.strokeStyle = '#181c22';
      plHiCtx.lineWidth = 4;
      plHiCtx.strokeRect(10, 10, 492, 108);
      // Tarja superior fina
      plHiCtx.fillStyle = '#aeb6bf';
      plHiCtx.fillRect(14, 14, 484, 28);
      plHiCtx.fillStyle = '#20262e';
      plHiCtx.font = 'bold 20px monospace';
      plHiCtx.textAlign = 'center';
      plHiCtx.textBaseline = 'middle';
      plHiCtx.fillText('RJ · RIO DE JANEIRO', 256, 29);
      // Caracteres escuros em alto-relevo (sombra de 2 px)
      plHiCtx.font = '900 72px monospace';
      plHiCtx.fillStyle = 'rgba(255,255,255,0.55)';
      plHiCtx.fillText(plateText, 258, 82);
      plHiCtx.fillStyle = '#111419';
      plHiCtx.fillText(plateText, 256, 80);
      fobCtx.drawImage(plHiC, 389, 256, 328, 256);
    }
    fobRCtx.fillStyle = 'rgb(88,88,88)';
    fobRCtx.fillRect(389, 256, 328, 256);
    fobMCtx.fillStyle = 'rgb(112,112,112)';
    fobMCtx.fillRect(389, 256, 328, 256);
    const plG = fobEmCtx.createLinearGradient(0, 256, 0, 512);
    plG.addColorStop(0.0, '#fff2d8');
    plG.addColorStop(0.5, '#cbbd9c');
    plG.addColorStop(1.0, '#625947');
    fobEmCtx.fillStyle = plG;
    fobEmCtx.fillRect(399, 276, 308, 216);
    fobEmCtx.fillStyle = '#0a0c10';
    fobEmCtx.font = 'bold 18px monospace';
    fobEmCtx.textAlign = 'center';
    fobEmCtx.textBaseline = 'middle';
    fobEmCtx.fillText('RJ · RIO DE JANEIRO', 553, 314);
    fobEmCtx.font = '900 50px monospace';
    fobEmCtx.fillText(plateText, 553, 416);

    // 8. Badge "GTi" / "GTI" nítido (GT prata + i vermelho vivo #e61920)
    fobCtx.fillStyle = '#14171d';
    fobCtx.fillRect(717, 256, 164, 256);
    fobCtx.textAlign = 'left';
    fobCtx.textBaseline = 'middle';
    fobCtx.font = '900 italic 68px sans-serif';
    fobCtx.fillStyle = '#f2f6fb';
    fobCtx.fillText('GT', 725, 384);
    fobCtx.fillStyle = '#e61920';
    fobCtx.fillText('i', 834, 384);
    fobRCtx.fillStyle = 'rgb(44,44,44)';
    fobRCtx.fillRect(717, 256, 164, 256);
    fobMCtx.fillStyle = 'rgb(218,218,218)';
    fobMCtx.fillRect(717, 256, 164, 256);

    // 9. Interior oco preto do escapamento duplo (px 881..1024, cy: 256..512)
    fobCtx.fillStyle = '#06070a';
    fobCtx.fillRect(881, 256, 143, 256);
    fobRCtx.fillStyle = 'rgb(235,235,235)';
    fobRCtx.fillRect(881, 256, 143, 256);
    fobMCtx.fillStyle = 'rgb(0,0,0)';
    fobMCtx.fillRect(881, 256, 143, 256);
  }
  const frontOpticsBadgesMap = new THREE.CanvasTexture(fobC);
  frontOpticsBadgesMap.colorSpace = THREE.SRGBColorSpace;
  frontOpticsBadgesMap.anisotropy = aniso;
  const frontOpticsBadgesEmissiveMap = new THREE.CanvasTexture(fobEmC);
  frontOpticsBadgesEmissiveMap.colorSpace = THREE.SRGBColorSpace;
  frontOpticsBadgesEmissiveMap.anisotropy = aniso;
  const frontOpticsBadgesRoughMap = new THREE.CanvasTexture(fobRghC);
  frontOpticsBadgesRoughMap.colorSpace = THREE.NoColorSpace;
  const frontOpticsBadgesMetalMap = new THREE.CanvasTexture(fobMetC);
  frontOpticsBadgesMetalMap.colorSpace = THREE.NoColorSpace;

  // --- C. Lanternas Traseiras Fumê/Rubi Gol GTI (256x128):
  const [rOptC, rCtx] = makeCanvas(256, 128);
  const [rEmC, rEmCtx] = makeCanvas(256, 128);
  if (rCtx && rEmCtx) {
    rCtx.fillStyle = '#18191f'; rCtx.fillRect(0, 0, 256, 56);
    rCtx.fillStyle = '#5a626e'; rCtx.fillRect(8, 7, 134, 42);
    rCtx.fillStyle = '#5a401e'; rCtx.fillRect(150, 7, 98, 42);
    rCtx.fillStyle = '#090b0e'; rCtx.fillRect(0, 56, 256, 10);
    const rubGrad = rCtx.createLinearGradient(0, 66, 0, 128);
    rubGrad.addColorStop(0.0, '#d61424');
    rubGrad.addColorStop(0.5, '#ff1e30');
    rubGrad.addColorStop(1.0, '#8f0a14');
    rCtx.fillStyle = rubGrad;
    rCtx.fillRect(0, 66, 256, 62);
    rCtx.strokeStyle = 'rgba(28,3,6,0.38)';
    rCtx.lineWidth = 3;
    for (let y = 76; y < 124; y += 11) {
      rCtx.beginPath(); rCtx.moveTo(0, y); rCtx.lineTo(256, y); rCtx.stroke();
    }
    rCtx.strokeStyle = '#0b0d12';
    rCtx.lineWidth = 5;
    rCtx.strokeRect(3, 3, 250, 122);
    rCtx.beginPath();
    rCtx.moveTo(146, 4); rCtx.lineTo(146, 56);
    rCtx.moveTo(86, 66); rCtx.lineTo(86, 128);
    rCtx.moveTo(172, 66); rCtx.lineTo(172, 128);
    rCtx.stroke();

    rEmCtx.fillStyle = '#0b090b'; rEmCtx.fillRect(0, 0, 256, 66);
    rEmCtx.fillStyle = '#ff1a2c';
    rEmCtx.fillRect(8, 70, 74, 50);
    rEmCtx.fillRect(90, 70, 78, 50);
    rEmCtx.fillRect(176, 70, 72, 50);
  }
  const rearOpticsMap = new THREE.CanvasTexture(rOptC);
  rearOpticsMap.colorSpace = THREE.SRGBColorSpace;
  rearOpticsMap.anisotropy = aniso;
  const rearOpticsEmissiveMap = new THREE.CanvasTexture(rEmC);
  rearOpticsEmissiveMap.colorSpace = THREE.SRGBColorSpace;
  rearOpticsEmissiveMap.anisotropy = aniso;

  // --- D. Vidros Fumê Translúcidos (alpha 0.44) + Lentes Externas Ópticas Cristalinas (alpha 0.28) em 128x32 RGBA (0 transmission!):
  const [glC, glCtx] = makeCanvas(128, 32);
  if (glCtx) {
    glCtx.clearRect(0, 0, 128, 32);
    glCtx.fillStyle = 'rgba(7, 13, 22, 0.44)'; // u: 0.00..0.50 -> Vidro automotivo fumê (#070d16, opacity 0.44)
    glCtx.fillRect(0, 0, 64, 32);
    glCtx.fillStyle = 'rgba(232, 242, 255, 0.28)'; // u: 0.50..1.00 -> Lente externa transparente da óptica (opacity 0.28)
    glCtx.fillRect(64, 0, 64, 32);
  }
  const glassLensTex = new THREE.CanvasTexture(glC);
  glassLensTex.colorSpace = THREE.SRGBColorSpace;
  glassLensTex.minFilter = THREE.NearestFilter;
  glassLensTex.magFilter = THREE.NearestFilter;

  // --- D2. Normal Map de Vidro Óptico Estriado 1993 (256x128, THREE.NoColorSpace):
  //     [u: 0.00..0.50] = Neutro liso (128,128,255) para vidros da cabine
  //     [u: 0.50..1.00] = Estrias prismáticas verticais (espaçamento ~7 px, R in [92..164]) + faixas horizontais de foco
  const [flC, flCtx] = makeCanvas(256, 128);
  if (flCtx) {
    flCtx.fillStyle = 'rgb(128,128,255)';
    flCtx.fillRect(0, 0, 256, 128);
    const img = flCtx.getImageData(128, 0, 128, 128);
    const pxData = img.data;
    for (let y = 0; y < 128; y++) {
      const yNorm = y / 127;
      const focusEnv = Math.sin(yNorm * Math.PI);
      const horizRipple = Math.sin(y * (Math.PI * 2) / 22.0) * 14.0 * focusEnv;
      for (let x = 0; x < 128; x++) {
        const flute = Math.sin(x * (Math.PI * 2) / 7.0);
        const r = Math.round(128 + flute * 36); // [92..164]
        const g = Math.round(128 + horizRipple);
        const nx = (r - 128) / 127;
        const ny = (g - 128) / 127;
        const nz = Math.sqrt(Math.max(0.01, 1.0 - nx * nx - ny * ny));
        const b = Math.round(128 + nz * 127);
        const idx = (y * 128 + x) * 4;
        pxData[idx] = r;
        pxData[idx + 1] = g;
        pxData[idx + 2] = b;
        pxData[idx + 3] = 255;
      }
    }
    flCtx.putImageData(img, 128, 0);
  }
  const opticsFlutedNormalMap = new THREE.CanvasTexture(flC);
  opticsFlutedNormalMap.colorSpace = THREE.NoColorSpace;
  opticsFlutedNormalMap.wrapS = THREE.ClampToEdgeWrapping;
  opticsFlutedNormalMap.wrapT = THREE.ClampToEdgeWrapping;
  opticsFlutedNormalMap.anisotropy = aniso;

  // --- E. Sombra AO de Contato no Chão (256x512 RGBA):
  //     Núcleo escuro sob o assoalho (alpha 0.78) + 4 manchas mais densas exatamente sob os 4 pneus (alpha 0.92)!
  const [aoC, aoCtx] = makeCanvas(256, 512);
  if (aoCtx) {
    aoCtx.clearRect(0, 0, 256, 512);
    // Sombra radial alongada sob a carroceria/assoalho (alpha max 0.78)
    aoCtx.save();
    aoCtx.translate(128, 256);
    aoCtx.scale(0.84, 1.82);
    const bellyG = aoCtx.createRadialGradient(0, 0, 22, 0, 0, 146);
    bellyG.addColorStop(0.0, 'rgba(2, 4, 8, 0.78)');
    bellyG.addColorStop(0.54, 'rgba(2, 4, 8, 0.64)');
    bellyG.addColorStop(0.82, 'rgba(3, 5, 10, 0.24)');
    bellyG.addColorStop(1.0, 'rgba(4, 7, 14, 0.0)');
    aoCtx.fillStyle = bellyG;
    aoCtx.beginPath();
    aoCtx.arc(0, 0, 146, 0, Math.PI * 2);
    aoCtx.fill();
    aoCtx.restore();

    // 4 manchas mais densas exatamente sob os 4 pneus (alpha 0.92)
    const wheelPoints: Array<[number, number]> = [
      [-spec.TrF * 0.5, zFrontAxle],
      [spec.TrF * 0.5, zFrontAxle],
      [-spec.TrR * 0.5, zRearAxle],
      [spec.TrR * 0.5, zRearAxle],
    ];
    for (let i = 0; i < wheelPoints.length; i++) {
      const [wx, wz] = wheelPoints[i];
      const cx = (0.5 + wx / shadowW) * 256;
      const cy = (0.5 + wz / shadowL) * 512;
      aoCtx.save();
      aoCtx.translate(cx, cy);
      aoCtx.scale(0.66, 1.28);
      const wg = aoCtx.createRadialGradient(0, 0, 4, 0, 0, 32);
      wg.addColorStop(0.0, 'rgba(1, 2, 5, 0.92)');
      wg.addColorStop(0.55, 'rgba(1, 2, 5, 0.62)');
      wg.addColorStop(1.0, 'rgba(2, 4, 8, 0.0)');
      aoCtx.fillStyle = wg;
      aoCtx.beginPath();
      aoCtx.arc(0, 0, 32, 0, Math.PI * 2);
      aoCtx.fill();
      aoCtx.restore();
    }
  }
  const aoGroundShadowTex = new THREE.CanvasTexture(aoC);
  aoGroundShadowTex.colorSpace = THREE.SRGBColorSpace;
  aoGroundShadowTex.anisotropy = aniso;

  // --- F. Projeção de Luz no Asfalto (256x512 RGBA, 1 draw call compartilhado!):
  //     Metade Superior (v: 0.50..1.00, cy: 0..256): 2 fachos halógenos assimétricos (#ffe8c4) desvanecendo até 0 nas bordas!
  //     Metade Inferior (v: 0.00..0.50, cy: 256..512): reflexo vermelho-rubi das lanternas traseiras (#ff242c)!
  const [glpC, glpCtx] = makeCanvas(256, 512);
  if (glpCtx) {
    glpCtx.clearRect(0, 0, 256, 512);
    // Metade Superior (cy: 0..250 -> v: 0.51..1.00): 2 fachos halógenos assimétricos isolados por clip!
    glpCtx.save();
    glpCtx.beginPath();
    glpCtx.rect(0, 0, 256, 250);
    glpCtx.clip();
    for (const beam of [
      { x0: 96, x1: 72, w: 62, gain: 0.78 }, // farol esquerdo (leve corte assimétrico)
      { x0: 160, x1: 184, w: 70, gain: 0.86 }, // farol direito (alcance sutilmente mais longo)
    ]) {
      glpCtx.save();
      glpCtx.translate((beam.x0 + beam.x1) * 0.5, 248);
      glpCtx.scale(beam.w / 110, 1.0);
      const fg = glpCtx.createRadialGradient(0, -10, 8, 0, -118, 178);
      fg.addColorStop(0.0, `rgba(255, 232, 196, ${beam.gain})`);
      fg.addColorStop(0.32, `rgba(255, 224, 172, ${(beam.gain * 0.56).toFixed(2)})`);
      fg.addColorStop(0.66, `rgba(255, 212, 148, ${(beam.gain * 0.16).toFixed(2)})`);
      fg.addColorStop(1.0, 'rgba(255, 200, 130, 0.0)');
      glpCtx.fillStyle = fg;
      glpCtx.fillRect(-160, -248, 320, 248);
      glpCtx.restore();
    }
    glpCtx.globalCompositeOperation = 'destination-in';
    const maskFront = glpCtx.createLinearGradient(0, 250, 0, 8);
    maskFront.addColorStop(0.0, 'rgba(255,255,255,0.0)');
    maskFront.addColorStop(0.07, 'rgba(255,255,255,1.0)');
    maskFront.addColorStop(0.62, 'rgba(255,255,255,0.34)');
    maskFront.addColorStop(1.0, 'rgba(255,255,255,0.0)');
    glpCtx.fillStyle = maskFront;
    glpCtx.fillRect(0, 0, 256, 250);
    glpCtx.restore();

    // Metade Inferior (cy: 262..512 -> v: 0.00..0.49): reflexo traseiro vermelho-rubi isolado (ZERO bleed para a frente!)
    glpCtx.save();
    glpCtx.beginPath();
    glpCtx.rect(0, 262, 256, 250);
    glpCtx.clip();
    for (const cx of [78, 178]) {
      glpCtx.save();
      glpCtx.translate(cx, 266);
      glpCtx.scale(0.84, 1.38);
      const rg = glpCtx.createRadialGradient(0, 42, 6, 0, 74, 112);
      rg.addColorStop(0.0, 'rgba(255, 36, 44, 0.94)');
      rg.addColorStop(0.36, 'rgba(255, 26, 36, 0.48)');
      rg.addColorStop(0.74, 'rgba(210, 12, 24, 0.12)');
      rg.addColorStop(1.0, 'rgba(180, 0, 16, 0.0)');
      glpCtx.fillStyle = rg;
      glpCtx.beginPath();
      glpCtx.arc(0, 74, 112, 0, Math.PI * 2);
      glpCtx.fill();
      glpCtx.restore();
    }
    glpCtx.globalCompositeOperation = 'destination-in';
    const maskRear = glpCtx.createLinearGradient(0, 262, 0, 506);
    maskRear.addColorStop(0.0, 'rgba(255,255,255,0.0)');
    maskRear.addColorStop(0.08, 'rgba(255,255,255,1.0)');
    maskRear.addColorStop(0.68, 'rgba(255,255,255,0.28)');
    maskRear.addColorStop(1.0, 'rgba(255,255,255,0.0)');
    glpCtx.fillStyle = maskRear;
    glpCtx.fillRect(0, 262, 256, 250);
    glpCtx.restore();

    glpCtx.globalCompositeOperation = 'destination-in';
    const maskAll = glpCtx.createLinearGradient(0, 0, 256, 0);
    maskAll.addColorStop(0.0, 'rgba(255,255,255,0.0)');
    maskAll.addColorStop(0.16, 'rgba(255,255,255,1.0)');
    maskAll.addColorStop(0.84, 'rgba(255,255,255,1.0)');
    maskAll.addColorStop(1.0, 'rgba(255,255,255,0.0)');
    glpCtx.fillStyle = maskAll;
    glpCtx.fillRect(0, 0, 256, 512);
    glpCtx.globalCompositeOperation = 'source-over';
  }
  const groundLightProjTex = new THREE.CanvasTexture(glpC);
  groundLightProjTex.colorSpace = THREE.SRGBColorSpace;
  groundLightProjTex.wrapS = THREE.ClampToEdgeWrapping;
  groundLightProjTex.wrapT = THREE.ClampToEdgeWrapping;
  groundLightProjTex.anisotropy = aniso;

  return {
    paintAlbedoMap,
    paintRoughMap,
    paintNormalMap,
    saiaTrimRoughMap,
    saiaTrimMetalMap,
    wheelMap,
    wheelRoughMap,
    wheelMetalMap,
    wheelBumpMap,
    frontOpticsBadgesMap,
    frontOpticsBadgesEmissiveMap,
    frontOpticsBadgesRoughMap,
    frontOpticsBadgesMetalMap,
    rearOpticsMap,
    rearOpticsEmissiveMap,
    glassLensTex,
    opticsFlutedNormalMap,
    aoGroundShadowTex,
    groundLightProjTex,
    dispose() {
      paintAlbedoMap.dispose();
      paintRoughMap.dispose();
      paintNormalMap.dispose();
      saiaTrimRoughMap.dispose();
      saiaTrimMetalMap.dispose();
      wheelMap.dispose();
      wheelRoughMap.dispose();
      wheelMetalMap.dispose();
      wheelBumpMap.dispose();
      frontOpticsBadgesMap.dispose();
      frontOpticsBadgesEmissiveMap.dispose();
      frontOpticsBadgesRoughMap.dispose();
      frontOpticsBadgesMetalMap.dispose();
      rearOpticsMap.dispose();
      rearOpticsEmissiveMap.dispose();
      glassLensTex.dispose();
      opticsFlutedNormalMap.dispose();
      aoGroundShadowTex.dispose();
      groundLightProjTex.dispose();
    },
  };
}

// ============================================================================
// 3. SHADER NOTURNO NA LATARIA (DIFUSO CONTROLADO <= 0.22 + SPEC CLEARCOAT + RIM)
//    PROIBIDO aplicar este banho em vidros! Zero banho azul frio no Showroom!
// ============================================================================

const SPECULAR_AA_GLSL = `
        {
          // Specular AA (Kaplanyan/Hill, GLSL ES 3.00 dFdx/dFdy) — elimina serrilhado nos vincos/clearcoat
          vec3 dndu = dFdx(normal);
          vec3 dndv = dFdy(normal);
          float normVar = 0.25 * (dot(dndu, dndu) + dot(dndv, dndv));
          float aaRough = min(2.0 * normVar, 0.16);
          roughnessFactor = clamp(sqrt(roughnessFactor * roughnessFactor + aaRough), 0.092, 1.0);
        }`;

function applyGlassSpecularAA<T extends THREE.MeshStandardMaterial>(mat: T, cacheKey: string): T {
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_physical_fragment>',
      `${SPECULAR_AA_GLSL}\n#include <lights_physical_fragment>`
    );
  };
  return mat;
}

function applyCarWorldLightmapBath<T extends THREE.MeshStandardMaterial>(
  mat: T,
  cacheKey: string,
  diffuseGain: number,
  specSheenGain: number,
  skyRimGain: number,
  shadowAmbientLift: number,
  enableMetallicFlake = false
): T {
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWorldLightMap = rioGlobalLightUniforms.uWorldLightMap;
    shader.uniforms.uWorldLightMin = rioGlobalLightUniforms.uWorldLightMin;
    shader.uniforms.uWorldLightInvSize = rioGlobalLightUniforms.uWorldLightInvSize;
    shader.uniforms.uMoonDir = rioGlobalLightUniforms.uMoonDir;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying highp vec3 vCadWorldPos;
        varying mediump vec3 vCadWorldNormal;
        varying mediump vec2 vCadFlakeUv;`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vCadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vCadWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
        vCadFlakeUv = uv;`
      );

    const flakeRoughBlock = enableMetallicFlake
      ? `
        mediump float cadCamDist = length(cameraPosition - vCadWorldPos);
        mediump float cadFlakeFade = 1.0 - smoothstep(4.5, 9.0, cadCamDist);
        mediump vec2 cadFlakeCell = floor(vCadFlakeUv * 420.0);
        mediump float cadFlakeHash = fract(sin(dot(cadFlakeCell, vec2(127.1, 311.7))) * 43758.5453);
        roughnessFactor = clamp(roughnessFactor + (cadFlakeHash - 0.5) * 0.05 * cadFlakeFade, 0.092, 1.0);`
      : '';

    const flakeGlintBlock = enableMetallicFlake
      ? `
          mediump float glintCamDist = length(cameraPosition - vCadWorldPos);
          mediump float glintFade = 1.0 - smoothstep(4.5, 9.0, glintCamDist);
          mediump vec2 glintCell = floor(vCadFlakeUv * 420.0);
          mediump float glintRand = fract(sin(dot(glintCell, vec2(269.5, 183.3))) * 43758.5453);
          mediump float glintSpark = smoothstep(0.90, 0.995, glintRand);
          mediump float glintLobe = pow(max(dot(cadN, H), 0.0), 18.0);
          reflectedLight.indirectSpecular += vec3(1.0, 0.86, 0.68) * (glintSpark * glintFade * glintLobe * mix(0.032, 0.060, trackActivity));`
      : '';

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform mediump vec3 uMoonDir;
        varying highp vec3 vCadWorldPos;
        varying mediump vec3 vCadWorldNormal;
        varying mediump vec2 vCadFlakeUv;
        ${getWorldLightSampleGLSL()}`
      )
      .replace(
        '#include <lights_physical_fragment>',
        `${SPECULAR_AA_GLSL}${flakeRoughBlock}\n#include <lights_physical_fragment>`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          mediump vec3 cadN = normalize(vCadWorldNormal);
          mediump vec3 cadV = normalize(cameraPosition - vCadWorldPos);
          mediump vec3 lampDirWS;
          mediump vec3 wLight = rioSampleWorldLightColorAndDirWS(vCadWorldPos.xz, lampDirWS);
          mediump float warmSignal = max(wLight.r, 0.0);
          mediump float trackActivity = clamp(warmSignal * 1.4, 0.0, 1.0);

          // 1. Difuso controlado de uWorldLightMap (<= 0.22 na pintura -> ZERO rosa estourado!)
          mediump float upWrap = clamp(cadN.y * 0.45 + 0.58, 0.24, 1.0);
          mediump float ndl = clamp(dot(cadN, lampDirWS) * 0.52 + 0.48, 0.24, 1.0);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * wLight * (upWrap * ndl * ${diffuseGain.toFixed(3)});

          // 2. Preenchimento noturno sutil apenas na pista (Showroom puro via HDR Softbox PMREM -> zero tingimento cinza/azulado!)
          mediump float skyHem = clamp(cadN.y * 0.42 + 0.52, 0.20, 1.0);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.08, 0.13, 0.23) * (skyHem * trackActivity * ${shadowAmbientLift.toFixed(3)});

          // 3. Canal quente uWorldLightMap.r direcionado para brilho especular clearcoat
          mediump vec3 H = normalize(lampDirWS + cadV);
          mediump float coatSpec = pow(max(dot(cadN, H), 0.0), 34.0);
          mediump vec3 Hmoon = normalize(normalize(uMoonDir) + cadV);
          mediump float moonSpec = pow(max(dot(cadN, Hmoon), 0.0), 42.0);
          mediump float ndv = clamp(dot(cadN, cadV), 0.0, 1.0);
          mediump float fresSoft = pow(1.0 - ndv, 3.6);
          reflectedLight.indirectSpecular += vec3(1.0, 0.78, 0.48) * (warmSignal * (coatSpec * ${specSheenGain.toFixed(3)} + fresSoft * ${(specSheenGain * 0.24).toFixed(3)}));
          reflectedLight.indirectSpecular += vec3(0.42, 0.58, 0.86) * (moonSpec * trackActivity * ${(specSheenGain * 0.34).toFixed(3)});${flakeGlintBlock}

          // 4. Rim Fresnel sutil neutro/quente preservando 100% da cor da carroceria no Showroom
          reflectedLight.indirectSpecular += mix(vec3(0.22, 0.24, 0.28), vec3(0.16, 0.26, 0.44), trackActivity) * (fresSoft * ${skyRimGain.toFixed(3)});
        }`
      );
  };
  return mat;
}

// ============================================================================
// 4. GERADOR PNEU-PRIMEIRO: PNEU BOLEADO + RODA BBS 14" RAIADA COM TALA POLIDA
// ============================================================================

/**
 * Constrói uma roda 14" BBS raiada giratória (1 único draw call por roda):
 *  - Pneu LatheGeometry de 12 pontos com ombro boleado (#14161a, rough 0.78, yTireMin = 0.00000 m!)
 *  - Tala externa polida cromada profunda (depth = 0.052 m, metal 0.90, rough 0.16)
 *  - Malha raiada cruzada BBS prata (8 pares em V = 16 raios cruzados) sobre cavidade escura + calota hexagonal
 *  - Disco de freio ventilado giratório (dianteira) ou tambor metálico (traseira)
 */
function buildBbs14WheelAssemblyGeom(
  spec: CarBlueprintSpec,
  sideSign: -1 | 1,
  isFront: boolean
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const Rw = spec.Rw; // 0.2888 m no Gol GTI
  const halfW = spec.Wt * 0.5; // 0.0925 m
  const rRim = 0.1778; // Aro 14" exato (355.6 mm -> r = 0.1778 m)
  const rBead = rRim * 0.94;
  const sideBulgeW = halfW * 1.035;

  // 1. Pneu LatheGeometry 20 segs (múltiplo de 4 -> vértice crava EXATO em y = -Rw => yTireMin === 0.00000 m!)
  const tireProfile: THREE.Vector2[] = [
    new THREE.Vector2(rBead, -halfW * 0.86),
    new THREE.Vector2(rRim * 1.015, -halfW * 0.95),
    new THREE.Vector2(rRim + (Rw - rRim) * 0.45, -sideBulgeW),
    new THREE.Vector2(Rw - 0.024, -halfW * 0.96),
    new THREE.Vector2(Rw - 0.007, -halfW * 0.76),
    new THREE.Vector2(Rw, -halfW * 0.24),
    new THREE.Vector2(Rw, halfW * 0.24),
    new THREE.Vector2(Rw - 0.007, halfW * 0.76),
    new THREE.Vector2(Rw - 0.024, halfW * 0.96),
    new THREE.Vector2(rRim + (Rw - rRim) * 0.45, sideBulgeW),
    new THREE.Vector2(rRim * 1.015, halfW * 0.95),
    new THREE.Vector2(rBead, halfW * 0.86),
  ];
  const tireGeo = new THREE.LatheGeometry(tireProfile, 20);
  tireGeo.rotateZ(-Math.PI * 0.5); // eixo de rotação = X
  parts.push(setGeometryUvRect(tireGeo, 0.02, 0.02, 0.42, 0.98));

  // 2. Tala externa polida cromada BBS com profundidade real = 0.055 m (stepped lip + deep dish barrel!)
  const outerRimX = halfW * 0.92;
  const dishX = outerRimX - 0.055; // 55 mm de tala polida profunda!
  const lipProfile: THREE.Vector2[] = [
    new THREE.Vector2(rRim * 1.008, outerRimX),
    new THREE.Vector2(rRim * 0.965, outerRimX + 0.005),
    new THREE.Vector2(rRim * 0.935, outerRimX - 0.012),
    new THREE.Vector2(rRim * 0.895, dishX + 0.018),
    new THREE.Vector2(rRim * 0.855, dishX),
  ];
  const lipGeo = new THREE.LatheGeometry(lipProfile, 20);
  lipGeo.rotateZ(sideSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  parts.push(setGeometryUvRect(lipGeo, 0.46, 0.04, 0.62, 0.96));

  // 3. Cavidade escura profunda atrás da malha BBS (dá contraste real de profundidade aos raios!)
  const pocketDisk = new THREE.CircleGeometry(rRim * 0.86, 12);
  pocketDisk.rotateY(sideSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
  pocketDisk.translate(sideSign * (dishX - 0.014), 0, 0);
  parts.push(setGeometryUvRect(pocketDisk, 0.66, 0.02, 0.82, 0.26));

  // 4. Anel interno de suporte da malha + calota central hexagonal BBS
  const meshOuterRing = new THREE.TorusGeometry(rRim * 0.84, 0.007, 4, 14);
  meshOuterRing.rotateY(Math.PI * 0.5);
  meshOuterRing.translate(sideSign * (dishX + 0.004), 0, 0);
  parts.push(setGeometryUvRect(meshOuterRing, 0.66, 0.40, 0.82, 0.94));

  const centerHub = new THREE.CylinderGeometry(rRim * 0.30, rRim * 0.34, 0.020, 8);
  centerHub.rotateZ(sideSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  centerHub.translate(sideSign * (dishX + 0.010), 0, 0);
  parts.push(setGeometryUvRect(centerHub, 0.66, 0.42, 0.82, 0.94));

  // Porca/calota hexagonal icônica BBS no miolo
  const hexCap = new THREE.CylinderGeometry(rRim * 0.165, rRim * 0.195, 0.016, 6);
  hexCap.rotateZ(sideSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  hexCap.translate(sideSign * (dishX + 0.022), 0, 0);
  parts.push(setGeometryUvRect(hexCap, 0.48, 0.12, 0.60, 0.88));

  // 5. Malha cruzada BBS 14" (8 pares em "Y/V" = 16 raios finos cruzados em 3D!)
  const pairCount = 8;
  const spokeR0 = rRim * 0.26;
  const spokeR1 = rRim * 0.845;
  const spokeLen = spokeR1 - spokeR0;
  const xMesh = sideSign * (dishX + 0.006);
  for (let p = 0; p < pairCount; p++) {
    const baseAng = (p / pairCount) * Math.PI * 2;
    for (const sgn of [-1, 1] as const) {
      // Barra fina chanfrada aberta nas extremidades (embutidas no cubo/aro -> 8 tris por raio!)
      const bar = new THREE.CylinderGeometry(0.0052, 0.0062, spokeLen, 4, 1, true);
      bar.translate(0, spokeR0 + spokeLen * 0.5, sgn * 0.017);
      bar.rotateX(baseAng + sgn * 0.21);
      bar.translate(xMesh, 0, 0);
      parts.push(setGeometryUvRect(bar, 0.66, 0.42, 0.82, 0.94));
    }
  }

  // 6. Disco de freio ventilado giratório (dianteira) ou tambor metálico (traseira)
  const rRotor = isFront ? rRim * 0.77 : rRim * 0.68;
  const rotorThick = isFront ? 0.022 : 0.040;
  const rotorX = sideSign * (isFront ? halfW * 0.08 : halfW * 0.04);
  const rotor = new THREE.CylinderGeometry(rRotor, rRotor, rotorThick, 10);
  rotor.rotateZ(Math.PI * 0.5);
  rotor.translate(rotorX, 0, 0);
  parts.push(setGeometryUvRect(rotor, 0.86, 0.06, 0.98, 0.94));

  const hubBell = new THREE.CylinderGeometry(rRim * 0.34, rRim * 0.37, halfW * 0.62, 6, 1, true);
  hubBell.rotateZ(Math.PI * 0.5);
  hubBell.translate(-sideSign * (halfW * 0.20), 0, 0);
  parts.push(setGeometryUvRect(hubBell, 0.86, 0.08, 0.98, 0.92));

  return mergeGeometriesUint16(parts, false);
}

/**
 * Pinça de freio metálica fixa chanfrada (montada no steerPivot, FORA do spinPivot -> esterça ±28°, NUNCA gira!).
 */
function buildFixedBrakeCaliperGeom(spec: CarBlueprintSpec, sideSign: -1 | 1): THREE.BufferGeometry {
  const rRim = 0.1778;
  const halfW = spec.Wt * 0.5;
  const calX = sideSign * (halfW * 0.12);
  const parts: THREE.BufferGeometry[] = [
    buildChamferedPrismBounds(calX - 0.026, calX + 0.026, -0.058, 0.058, rRim * 0.45, rRim * 0.80, 0.008),
    buildChamferedPrismBounds(calX - 0.030, calX + 0.030, -0.030, 0.030, rRim * 0.60, rRim * 0.82, 0.006),
  ];
  return mergeGeometriesUint16(parts, false);
}

// ============================================================================
// 5. ENVELOPE DE ARCO VARRIDO A ±28° + ZONAS ESTRUTURAIS DAMAGE-READY
// ============================================================================

interface ArchEnvelope {
  readonly zFrontAxle: number;
  readonly zRearAxle: number;
  readonly zMidWB: number;
  readonly yHub: number;
  readonly archCenterY: number;
  readonly archRadiusM: number;
  readonly xWellInner: number;
  readonly minArchClearanceSteer28M: number;
}

function computeArchEnvelope(spec: CarBlueprintSpec): ArchEnvelope {
  const zFrontTip = -spec.L * 0.5;
  const zFrontAxle = zFrontTip + spec.FO;
  const zRearAxle = zFrontAxle + spec.WB;
  const zMidWB = (zFrontAxle + zRearAxle) * 0.5;
  const yHub = spec.Rw;
  // R_arch = Rw + 0.044 m (0.3328 m no Gol GTI); centro elevado +0.025 m garante folga positiva > 22 mm a ±28°!
  const archRadiusM = spec.Rw + 0.044;
  const archCenterY = yHub + 0.025;
  const steerRad = THREE.MathUtils.degToRad(spec.telemetry.maxSteerDeg);
  const minInnerTireX =
    spec.TrF * 0.5 - (spec.Wt * 0.5) * Math.cos(steerRad) - spec.Rw * Math.sin(steerRad);
  const xWellInner = Math.max(0.34, minInnerTireX - 0.036);

  const tireTopZSteered = spec.Rw * Math.cos(steerRad) + (spec.Wt * 0.5) * Math.sin(steerRad);
  const radialClearance = archRadiusM - Math.max(spec.Rw, tireTopZSteered);
  const lateralInnerClearance = minInnerTireX - xWellInner;
  const minArchClearanceSteer28M = Math.min(radialClearance, lateralInnerClearance);

  return {
    zFrontAxle,
    zRearAxle,
    zMidWB,
    yHub,
    archCenterY,
    archRadiusM,
    xWellInner,
    minArchClearanceSteer28M,
  };
}

function evalArchCutoutY(z: number, arch: ArchEnvelope, baseY: number): number {
  let yOut = baseY;
  for (const zAxle of [arch.zFrontAxle, arch.zRearAxle]) {
    const dz = Math.abs(z - zAxle);
    if (dz < arch.archRadiusM - 1e-4) {
      const u = dz / arch.archRadiusM;
      const yArc = arch.archCenterY + arch.archRadiusM * Math.sqrt(Math.max(0, 1 - u * u));
      if (yArc > yOut) yOut = yArc;
    }
  }
  return yOut;
}

function attachDamageZoneAttributes(
  geom: THREE.BufferGeometry,
  spec: CarBlueprintSpec,
  arch: ArchEnvelope,
  yBelt: number,
  zCowl: number,
  meshKey: string,
  restMap: Map<string, Float32Array>,
  zoneCounts: Record<CarDamageZoneName, number>
): number {
  const pos = geom.getAttribute('position');
  const count = pos.count;
  const zoneIds = new Float32Array(count);
  const weights = new Float32Array(count);
  restMap.set(meshKey, new Float32Array(pos.array));

  const archLockOuterR = arch.archRadiusM + 0.078;
  let archLockedCount = 0;

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    const dyArch = y - arch.archCenterY;
    const dFrontR = Math.hypot(z - arch.zFrontAxle, Math.max(0, dyArch));
    const dRearR = Math.hypot(z - arch.zRearAxle, Math.max(0, dyArch));
    const nearArchRim =
      ((dFrontR <= archLockOuterR && Math.abs(z - arch.zFrontAxle) <= archLockOuterR) ||
        (dRearR <= archLockOuterR && Math.abs(z - arch.zRearAxle) <= archLockOuterR)) &&
      y <= arch.archCenterY + archLockOuterR;
    const isUnderChassis =
      y <= spec.GC + 0.055 ||
      (Math.abs(x) <= arch.xWellInner + 0.025 && y <= arch.archCenterY + arch.archRadiusM + 0.02);

    let zoneName: CarDamageZoneName;
    let w = 0.0;

    if (nearArchRim || isUnderChassis) {
      zoneName = 'chassisCore';
      w = 0.0;
      archLockedCount++;
    } else if (z < arch.zFrontAxle - arch.archRadiusM - 0.02 && y < yBelt - 0.06) {
      zoneName = 'frontBumper';
      w = 0.85;
    } else if (z > arch.zRearAxle + arch.archRadiusM + 0.02 && y < yBelt - 0.08) {
      zoneName = 'rearBumper';
      w = 0.85;
    } else if (z <= zCowl && y >= yBelt - 0.14) {
      zoneName = 'hood';
      w = 0.72;
    } else if (y >= yBelt + 0.20) {
      zoneName = 'roof';
      w = 0.45;
    } else if (x < -0.45) {
      zoneName = 'leftSide';
      w = 0.65;
    } else if (x > 0.45) {
      zoneName = 'rightSide';
      w = 0.65;
    } else {
      zoneName = 'chassisCore';
      w = 0.0;
    }

    zoneIds[i] = CAR_DAMAGE_ZONE_IDS[zoneName];
    weights[i] = w;
    zoneCounts[zoneName]++;
  }

  geom.setAttribute('aDamageZone', new THREE.BufferAttribute(zoneIds, 1));
  geom.setAttribute('aDamageWeight', new THREE.BufferAttribute(weights, 1));
  geom.userData.restPositions = restMap.get(meshKey);
  return archLockedCount;
}

// ============================================================================
// 6. CONSTRUTOR COMPLETO FIEL AO #1 VW GOL GTI QUADRADO 1993 ("SAIA E BLUSA")
// ============================================================================

export function buildCadCar3D(
  spec: CarBlueprintSpec = CAR_BLUEPRINTS_BR.gol_gti_1993,
  options: CadCarBuildOptions = {}
): CadCarRig3D {
  const colorIdx = THREE.MathUtils.clamp(options.colorIndex ?? 0, 0, spec.colors.length - 1);
  // #1 VW Gol GTI 1993: slot 0 = Vermelho Colorado autêntico (#a8141a) "Saia e Blusa",
  // slot 1 = Amarelo Sunny (#e5c100), slot 2 = Cinza Spectrus (#5f666d).
  const golHeroPalette = [0xa8141a, 0xe5c100, 0x5f666d] as const;
  const paintHex =
    spec.id === 'gol_gti_1993'
      ? golHeroPalette[colorIdx]
      : new THREE.Color(spec.colors[colorIdx].hex).getHex();

  // Paleta autêntica "Saia e Blusa" Gol GTI 1993 (S2-C.02):
  const silverSaiaHex = 0xa2a6ac; // Prata Metálico Neutro GTI (saia, para-choques e pernas inferiores dos arcos)
  const beltMoldingHex = 0x15181d; // Friso preto acetinado contínuo (y = 0.438..0.466 m)
  const gtiPinstripeHex = 0xa8141a; // Filete fino 0.010 m vermelho GTI no friso e para-choques
  const windowTrimHex = 0x13161b; // Guarnição de borracha/moldura preta das janelas
  const mullionHex = 0x15181d; // Coluna vertical do quebra-vento (0.022 m)
  const wingHex = 0x16191f; // Aerofólio traseiro elevado de 4 pilares
  const wheelWellHex = 0x07090c; // Caixa de roda interna 100% vedada fosca (roughness 0.95)

  const arch = computeArchEnvelope(spec);
  const L = spec.L; // 3.849 m
  const W = spec.W; // 1.601 m
  const H = spec.H; // 1.350 m
  const zFront = -L * 0.5; // -1.9245 m (s = +1.994)
  const zRear = L * 0.5; // +1.9245 m (s = -1.855)
  const sillY = spec.GC; // 0.130 m
  const sToZ = (s: number): number => arch.zMidWB - s;

  // ---- GABARITO ORTOGRÁFICO PIECEWISE-LINEAR S2-C.02 DO VW GOL GTI QUADRADO 1993 ----
  // ZERO spline global / ZERO Catmull-Rom! Apenas retas puras + fillets explícitos (r = 0.032 m) nas dobras!
  const sFrontBumper = 1.994; // ponta frontal do para-choque esculpido (+0.075 m degrau superior)
  const sFrontTuck = 1.910; // spoiler inferior recolhido em y = 0.140
  const sNose = 1.905; // frente orgulhosa (yTopEdge = 0.700, yTopCenter = 0.718, halfW = 0.748)
  const sFrontAxle = 1.179; // eixo dianteiro
  const sCowl = 0.760; // base do para-brisa (yBelt = 0.795, yCowlCenter = 0.815, halfW = 0.8005 -> capô reto 4.74°!)
  const sRoofFront = 0.280; // topo do para-brisa 47.5° (yRoofEdge = 1.318, yRoofCenter = 1.346, halfWTop = 0.665)
  const sRoofMid = -0.380; // meio do teto plano (yRoofEdge = 1.322, yRoofCenter = 1.350, halfWTop = 0.668 -> delta <= 4 mm!)
  const sRoofRear = -1.040; // fim do teto plano (yRoofEdge = 1.318, yRoofCenter = 1.344, halfWTop = 0.658)
  const sHatchGlassEnd = -1.700; // base do vidro traseiro reto (37.9°, y = 0.805)
  const sRearPanel = -1.770; // degrau traseiro curto EXATO de 0.070 m antes do painel vertical (y = 0.805 -> 0.460)
  const sRearBumper = -1.855; // ponta traseira do para-choque (z = +1.9245)
  const sRearTuck = -1.760; // chanfro inferior recolhido do para-choque traseiro em y = 0.215

  const yNoseTop = 0.700;
  const yNoseCenter = 0.718;
  const yBelt = 0.795;
  const yCowlCenter = 0.815;
  const yRoofEdge = 1.318;
  const yRoofCenter = 1.346;
  const halfWTop = 0.668; // W_roof / W = 1.336 / 1.601 = 0.834!

  // Coordenadas exatas das 3 janelas laterais autênticas:
  const sQuarterFront = 0.720;
  const sQuarterMullion = 0.460; // coluna vertical preta metálica 0.022 m do quebra-vento
  const sDoorWinFront = 0.440;
  const sBPillarFront = -0.220;
  const sBPillarRear = -0.290;
  const sRearWinTopRear = -0.980; // y = 1.275 m, depois desce em diagonal ~39° até ponta (-1.420, 0.820)
  const sRearQuarterTip = -1.420;
  const yRearQuarterTip = 0.820;

  const zNose = sToZ(sNose);
  const zCowl = sToZ(sCowl);
  const zRoofFront = sToZ(sRoofFront);
  const zRoofMid = sToZ(sRoofMid);
  const zRoofRear = sToZ(sRoofRear);
  const zHatchGlassEnd = sToZ(sHatchGlassEnd);
  const zRearPanel = sToZ(sRearPanel);

  const yMoldingBot = 0.438;
  const yMoldingTop = 0.466;
  const yUpperBodyBot = 0.456; // encaixada atrás do friso preto -> zero vazamento abaixo do friso!
  const rShoulder = 0.032; // fillet curto e nítido de 3.2 cm no ombro/capô
  const rRoof = 0.034; // fillet curto no trilho lateral do teto
  const rBumper = 0.130; // quinas arredondadas r = 13 cm em planta

  const evalRoofAtS = (s: number): { yEdge: number; yCenter: number; halfW: number } => {
    if (s >= sRoofMid) {
      const u = THREE.MathUtils.clamp((sRoofFront - s) / (sRoofFront - sRoofMid), 0, 1);
      return {
        yEdge: THREE.MathUtils.lerp(1.318, 1.322, u),
        yCenter: THREE.MathUtils.lerp(1.346, 1.350, u),
        halfW: THREE.MathUtils.lerp(0.665, 0.668, u),
      };
    }
    const u = THREE.MathUtils.clamp((sRoofMid - s) / (sRoofMid - sRoofRear), 0, 1);
    return {
      yEdge: THREE.MathUtils.lerp(1.322, 1.318, u),
      yCenter: THREE.MathUtils.lerp(1.350, 1.344, u),
      halfW: THREE.MathUtils.lerp(0.668, 0.658, u),
    };
  };

  const evalHalfWBeltAtS = (s: number): number => {
    if (s >= sFrontAxle) {
      const u = THREE.MathUtils.clamp((s - sFrontAxle) / (sNose - sFrontAxle), 0, 1);
      return THREE.MathUtils.lerp(0.8005, 0.748, u);
    }
    if (s <= -1.179) {
      const u = THREE.MathUtils.clamp((-1.179 - s) / (-sRearPanel - 1.179), 0, 1);
      return THREE.MathUtils.lerp(0.8005, 0.754, u);
    }
    return 0.8005;
  };

  const evalShoulderYAtS = (s: number): number => {
    if (s >= sCowl) {
      const u = THREE.MathUtils.clamp((s - sCowl) / (sNose - sCowl), 0, 1);
      return THREE.MathUtils.lerp(yBelt, yNoseTop, u);
    }
    if (s >= sHatchGlassEnd) {
      const u = THREE.MathUtils.clamp((sCowl - s) / (sCowl - sHatchGlassEnd), 0, 1);
      return THREE.MathUtils.lerp(yBelt, 0.805, u);
    }
    const u = THREE.MathUtils.clamp((sHatchGlassEnd - s) / (sHatchGlassEnd - sRearPanel), 0, 1);
    return THREE.MathUtils.lerp(0.805, 0.790, u);
  };

  const evalHoodCenterYAtS = (s: number): number => {
    const u = THREE.MathUtils.clamp((s - sCowl) / (sNose - sCowl), 0, 1);
    return THREE.MathUtils.lerp(yCowlCenter, yNoseCenter, u);
  };

  const shadowW = W + 0.50;
  const shadowL = L + 0.55;
  const texBundle = createProceduralCarTextures(
    spec.defaultPlateText,
    options.maxAnisotropy ?? 4,
    spec,
    shadowW,
    shadowL,
    arch.zFrontAxle,
    arch.zRearAxle
  );

  // ---- MATERIAIS MOBILE WEBGL2 (roughness >= 0.092, clearcoatRoughness >= 0.095, 0 transmission) ----
  // 1. Pintura líquida Vermelho Colorado (#A8141A) + Atlas 1024x1024 Panel Gaps / AO + Normal Map chanfrado + Specular AA + Micro-Floco
  const paintMaterial = applyCarWorldLightmapBath(
    new THREE.MeshPhysicalMaterial({
      color: paintHex,
      map: texBundle.paintAlbedoMap,
      roughnessMap: texBundle.paintRoughMap,
      normalMap: texBundle.paintNormalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 1.0, // multiplicado por 0.192 (lataria) .. 0.61 (panel gaps) >= 0.092!
      metalness: 0.34,
      clearcoat: 1.0,
      clearcoatRoughness: 0.095,
      envMapIntensity: 1.65,
      side: THREE.FrontSide,
    }),
    'cad_car_paint_gti93_s2c02_extra',
    0.22,
    0.46,
    0.24,
    0.26,
    true
  );

  // 2. Saia e Blusa Prata Metálico (#A2A6AC, metal 0.267, rough 0.31) + Friso Preto (#15181d, rough 0.56) + Filete GTI (#A8141A)
  const saiaAndTrimMaterial = applyCarWorldLightmapBath(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughnessMap: texBundle.saiaTrimRoughMap,
      metalnessMap: texBundle.saiaTrimMetalMap,
      roughness: 1.0, // [0.31..0.95] >= 0.092!
      metalness: 1.0, // [0.00..0.267]
      envMapIntensity: 1.15,
      side: THREE.FrontSide,
    }),
    'cad_car_saia_trim_gti93_s2c02_extra',
    0.26,
    0.22,
    0.09,
    0.03
  );

  // 3. Cabine Interna Enxuta (fosca #12151a, roughness 0.82, ~400 tris visíveis através do vidro fumê)
  const interiorMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.05,
    envMapIntensity: 0.45,
    side: THREE.FrontSide,
  });

  // 4. Vidros Fumê Translúcidos (u:0..0.50, normal liso) + Lentes Ópticas Estriadas 1993 (u:0.50..1.00, normal prismático!)
  //    Specular AA (dFdx/dFdy), PROIBIDO transmission > 0 e PROIBIDO uWorldLightMap!
  const glassMaterial = applyGlassSpecularAA(
    new THREE.MeshStandardMaterial({
      map: texBundle.glassLensTex,
      normalMap: texBundle.opticsFlutedNormalMap,
      normalScale: new THREE.Vector2(0.45, 0.30),
      color: 0xffffff,
      transparent: true,
      opacity: 1.0,
      depthWrite: false,
      roughness: 0.095,
      metalness: 0.18,
      envMapIntensity: 1.95,
      side: THREE.FrontSide,
    }),
    'cad_glass_fluted_spec_aa_s2c02_extra'
  );

  // 5. Óptica Dianteira 3D (Máscara Negra + Refletor Parabólico Cromado + Milhas + Piscas + Neblinas + Placas + Badges + Escape)
  const frontLightMat = new THREE.MeshStandardMaterial({
    map: texBundle.frontOpticsBadgesMap,
    emissiveMap: texBundle.frontOpticsBadgesEmissiveMap,
    roughnessMap: texBundle.frontOpticsBadgesRoughMap,
    metalnessMap: texBundle.frontOpticsBadgesMetalMap,
    color: 0xffffff,
    emissive: 0xfff2d6,
    emissiveIntensity: 1.55,
    roughness: 1.0, // [0.14..0.92] >= 0.092!
    metalness: 1.0, // [0.00..0.92]
    envMapIntensity: 1.45,
    side: THREE.FrontSide,
  });

  // 6. Lanternas Traseiras Fumê/Rubi 3D (reativas a FREIO e Ré atrás das lentes externas cristalinas!)
  const rearLightMat = new THREE.MeshStandardMaterial({
    map: texBundle.rearOpticsMap,
    emissiveMap: texBundle.rearOpticsEmissiveMap,
    color: 0xffffff,
    emissive: 0xff2030,
    emissiveIntensity: 2.15,
    roughness: 0.14,
    metalness: 0.18,
    envMapIntensity: 1.15,
    side: THREE.FrontSide,
  });
  const reverseLightMat = rearLightMat;

  // 7. Rodas 14" BBS Raiadas Tala Funda (metal 0.92, rough 0.14) + Disco Escovado Radial + Pneu Relevo (bumpScale 0.008)
  const wheelAssemblyMat = applyCarWorldLightmapBath(
    new THREE.MeshStandardMaterial({
      map: texBundle.wheelMap,
      roughnessMap: texBundle.wheelRoughMap,
      metalnessMap: texBundle.wheelMetalMap,
      bumpMap: texBundle.wheelBumpMap,
      bumpScale: 0.008,
      color: 0xffffff,
      roughness: 1.0, // [0.14..0.78] >= 0.092!
      metalness: 1.0, // [0.00..0.92]
      envMapIntensity: 1.40,
      side: THREE.FrontSide,
    }),
    'cad_car_wheel_bbs14_s2c02_extra',
    0.22,
    0.32,
    0.20,
    0.22
  );

  // 8. Pinça de freio fixa esportiva fosca (#8f1a1e, roughness 0.42) contrastando com o rotor escovado
  const caliperMat = new THREE.MeshStandardMaterial({
    color: 0x8f1a1e,
    roughness: 0.42,
    metalness: 0.58,
    envMapIntensity: 0.95,
    side: THREE.FrontSide,
  });

  // ==========================================================================
  // 6A. CARROCERIA SUPERIOR PINTADA (y >= 0.456 m, ZERO CHAPA VERMELHA ABAIXO DO FRISO!)
  // ==========================================================================
  const paintParts: THREE.BufferGeometry[] = [];
  const saiaTrimParts: THREE.BufferGeometry[] = [];
  const interiorParts: THREE.BufferGeometry[] = [];
  const glassParts: THREE.BufferGeometry[] = [];
  const frontOpticsParts: THREE.BufferGeometry[] = [];
  const rearOpticsParts: THREE.BufferGeometry[] = [];

  const zStationSet = new Set<number>([
    sToZ(sNose),
    sToZ(sNose - 0.032),
    sToZ(1.54),
    sToZ(sFrontAxle),
    sToZ(sCowl),
    sToZ(sQuarterMullion),
    sToZ(sRoofFront),
    sToZ(sBPillarFront),
    sToZ(sRoofMid),
    sToZ(sRoofRear),
    sToZ(sRearQuarterTip),
    sToZ(sHatchGlassEnd),
    sToZ(sRearPanel),
  ]);
  const addArchStations = (zAxle: number) => {
    const segs = 8;
    zStationSet.add(Number((zAxle - arch.archRadiusM - 0.016).toFixed(5)));
    zStationSet.add(Number((zAxle + arch.archRadiusM + 0.016).toFixed(5)));
    for (let k = 0; k <= segs; k++) {
      const ang = (k / segs) * Math.PI;
      const zS = zAxle - Math.cos(ang) * arch.archRadiusM;
      zStationSet.add(Number(zS.toFixed(5)));
    }
  };
  addArchStations(arch.zFrontAxle);
  addArchStations(arch.zRearAxle);
  const zStations = Array.from(zStationSet).sort((a, b) => a - b);

  // 1. Painéis laterais superiores pintados (y >= 0.456 m) com vinco horizontal estampado em y = 0.695 m
  //    e chanfro curto arredondado de 3 segmentos no ombro (rShoulder = 0.032 m)
  const BODY_SECTION_POINTS_PER_SIDE = 8;
  for (const side of [-1, 1] as const) {
    const sideRows: Pt3[][] = [];
    for (let i = 0; i < zStations.length; i++) {
      const z = zStations[i];
      const s = arch.zMidWB - z;
      const hw = evalHalfWBeltAtS(s);
      const yTop = evalShoulderYAtS(s);
      const yBot = evalArchCutoutY(z, arch, yUpperBodyBot);
      const span = Math.max(0.055, yTop - yBot);
      const rSh = Math.min(rShoulder, span * 0.24);

      const uHood = s > sCowl ? THREE.MathUtils.clamp((s - sCowl) / (sNose - sCowl), 0, 1) : 0;
      const yCreaseTarget = s > sCowl ? THREE.MathUtils.lerp(0.695, yNoseTop - rSh * 1.35, uHood) : 0.695;
      const yCrease = THREE.MathUtils.clamp(yCreaseTarget, yBot + span * 0.30, yTop - rSh * 1.15);

      const p0y = yBot;
      const p1y = yBot + (yCrease - yBot) * 0.36;
      const p2y = yBot + (yCrease - yBot) * 0.74;
      const p3y = yCrease - Math.min(0.013, span * 0.06);
      const p4y = yCrease; // crista do vinco estampado
      const p5y = yTop - rSh * 0.85;
      const p6y = yTop - rSh * 0.28;
      const p7y = yTop;

      const archLift = THREE.MathUtils.clamp((yBot - yUpperBodyBot) / 0.22, 0, 1);
      const bulge = 0.012 * (1 - 0.48 * archLift);

      sideRows.push([
        [side * (hw + 0.002), p0y, z],
        [side * (hw + bulge * 0.82), p1y, z],
        [side * (hw + bulge), p2y, z],
        [side * (hw + 0.004), p3y, z],
        [side * (hw + 0.011), p4y, z],
        [side * (hw - rSh * 0.14), p5y, z],
        [side * (hw - rSh * 0.54), p6y, z],
        [side * (hw - rSh), p7y, z],
      ]);
    }
    paintParts.push(buildOrientedQuadStrip(sideRows, side > 0));
  }

  // 2. Capô quase horizontal RETO (4.74°: s=+1.905 y=0.700 -> s=+0.760 y=0.795) com 2 vincos longitudinais
  //    em x = ±0.43 m (+0.014 m relevo) e fillet frontal de 3 sub-estações (r = 0.032 m)
  {
    const hoodSList: Array<{ s: number; lipDrop: number }> = [
      { s: sNose + 0.008, lipDrop: 0.026 }, // fillet frontal r=3.2 cm (sub 1)
      { s: sNose + 0.003, lipDrop: 0.011 }, // fillet frontal r=3.2 cm (sub 2)
      { s: sNose - 0.012, lipDrop: 0.003 }, // fillet frontal r=3.2 cm (sub 3)
      { s: sNose - 0.032, lipDrop: 0.0 },   // início do plano reto 4.74°
      { s: 1.54, lipDrop: 0.0 },
      { s: sFrontAxle, lipDrop: 0.0 },
      { s: 0.96, lipDrop: 0.0 },
      { s: sCowl, lipDrop: 0.0 },
    ];
    const xFracs = [-1.0, -0.78, -0.60, -0.43, -0.22, 0.0, 0.22, 0.43, 0.60, 0.78, 1.0];
    const hoodRows: Pt3[][] = [];

    for (let i = 0; i < hoodSList.length; i++) {
      const { s, lipDrop } = hoodSList[i];
      const sClamped = Math.min(sNose, s);
      const t = THREE.MathUtils.clamp((sNose - sClamped) / (sNose - sCowl), 0, 1);
      const hw = evalHalfWBeltAtS(sClamped) - rShoulder;
      const yEdge = evalShoulderYAtS(sClamped) - lipDrop;
      const yCenter = evalHoodCenterYAtS(sClamped) - lipDrop * 0.90;
      const crownMax = Math.max(0.006, yCenter - yEdge);
      const ribEnv = Math.sin(t * Math.PI) * (lipDrop > 0 ? 0.25 : 1.0);
      const zBase = sToZ(s);

      const row: Pt3[] = [];
      for (let c = 0; c < xFracs.length; c++) {
        const xf = xFracs[c];
        const x = xf * hw;
        const archCrown = crownMax * Math.cos(xf * Math.PI * 0.5);
        const dRib = Math.min(Math.abs(Math.abs(x) - 0.43), 1.0);
        const powerRib = 0.014 * ribEnv * Math.exp(-(dRib * dRib) / 0.0075);
        const zCurv = zBase - (1 - xf * xf) * (0.007 * (1 - t));
        row.push([x, yEdge + archCrown + powerRib, zCurv]);
      }
      hoodRows.push(row);
    }
    paintParts.push(buildOrientedQuadStrip(hoodRows, false));
  }

  // 3. Hatch traseiro autêntico: degrau traseiro curto EXATO de 0.070 m (s = -1.700 -> -1.770)
  //    com dobra r = 0.032 m (3 sub-estações) antes do painel vertical (y = 0.805 -> 0.460 m) + rebaixo da placa!
  {
    const hwTail = evalHalfWBeltAtS(sRearPanel) - rShoulder;
    const zTail = zRearPanel;

    const foldRows: Pt3[][] = [];
    for (const [sFold, yFold] of [
      [sHatchGlassEnd, 0.805],
      [-1.725, 0.801],
      [-1.750, 0.795],
      [sRearPanel, 0.778],
    ] as const) {
      const hwD = evalHalfWBeltAtS(sFold) - rShoulder;
      const zD = sToZ(sFold);
      const row: Pt3[] = [];
      for (const xf of [-1.0, -0.66, -0.32, 0.0, 0.32, 0.66, 1.0]) {
        const bulge = (1 - xf * xf) * 0.010;
        row.push([xf * hwD, yFold + bulge * 0.25, zD + bulge]);
      }
      foldRows.push(row);
    }
    paintParts.push(buildOrientedQuadStrip(foldRows, false));

    // Faixa superior do painel traseiro vertical (y = 0.688..0.778)
    const upperRearRows: Pt3[][] = [];
    for (const [yU, zOff] of [
      [0.688, 0.008],
      [0.735, 0.008],
      [0.778, 0.002],
    ] as const) {
      const row: Pt3[] = [];
      for (const xf of [-1.0, -0.66, -0.32, 0.0, 0.32, 0.66, 1.0]) {
        const bulge = (1 - xf * xf) * 0.010;
        row.push([xf * hwTail, yU, zTail + zOff + bulge]);
      }
      upperRearRows.push(row);
    }
    paintParts.push(buildOrientedQuadStrip(upperRearRows, true));

    // Faixa central da tampa traseira COM REBAIXO ESCURO 3D DA PLACA (y = 0.456..0.690)
    const plateCols: Array<[number, number]> = [
      [-hwTail, 0.0],
      [-0.33, 0.010],
      [-0.255, 0.010],
      [-0.228, -0.024],
      [0.0, -0.022],
      [0.228, -0.024],
      [0.255, 0.010],
      [0.33, 0.010],
      [hwTail, 0.0],
    ];
    const rearBandRows: Pt3[][] = [];
    for (const [yB, zTilt] of [
      [yUpperBodyBot, 0.004],
      [0.525, 0.008],
      [0.682, 0.008],
      [0.692, 0.008],
    ] as const) {
      const inPocket = yB >= 0.520 && yB <= 0.685;
      rearBandRows.push(
        plateCols.map(([px, zRec]) => [px, yB, zTail + zTilt + (inPocket ? zRec : Math.max(0, zRec))])
      );
    }
    paintParts.push(buildOrientedQuadStrip(rearBandRows, true));

    // Fechamento lateral da testa orgulhosa do para-lama dianteiro até o contorno do farol/pisca
    for (const side of [-1, 1] as const) {
      const hwFront = evalHalfWBeltAtS(sNose) - rShoulder;
      paintParts.push(
        buildChamferedPrismBounds(
          side > 0 ? hwFront - 0.030 : -(hwFront + 0.016),
          side > 0 ? hwFront + 0.016 : -(hwFront - 0.030),
          yUpperBodyBot,
          0.692,
          zNose - 0.004,
          zNose + 0.048,
          0.010
        )
      );
    }
  }

  // ==========================================================================
  // 6B. ESTUFA 100% PLANO-LINEAR + VIDROS FUMÊ TRANSLÚCIDOS + CABINE INTERNA VISÍVEL
  //     (0 transmission! 0 uWorldLightMap no vidro! Volante, Bancos Recaro e Espelho legíveis!)
  // ==========================================================================
  {
    const glassRecess = 0.016; // vidros recuados 1.6 cm dentro das guarnições pretas
    const xGlassBase = 0.742;

    // 1. TETO 100% PLANO NA LONGITUDINAL (delta <= 4 mm entre s=+0.280, -0.380, -1.040; W_roof/W = 0.834)
    //    com fillets curtos explícitos de 3 sub-estações (r = 0.032 m) APENAS nas travessas frontal e traseira
    const roofSpecStations: ReadonlyArray<{ s: number; lipDrop: number }> = [
      { s: sRoofFront + 0.024, lipDrop: 0.022 }, // fillet frontal r=3.2 cm (sub 1 -> tangente a 47.5°)
      { s: sRoofFront + 0.011, lipDrop: 0.007 }, // fillet frontal r=3.2 cm (sub 2)
      { s: sRoofFront, lipDrop: 0.0 },           // +0.280 (yEdge 1.318, yCenter 1.346, hw 0.665)
      { s: sRoofMid, lipDrop: 0.0 },             // -0.380 (yEdge 1.322, yCenter 1.350, hw 0.668)
      { s: sRoofRear, lipDrop: 0.0 },            // -1.040 (yEdge 1.318, yCenter 1.344, hw 0.658)
      { s: sRoofRear - 0.014, lipDrop: 0.006 },  // fillet traseiro r=3.2 cm (sub 1)
      { s: sRoofRear - 0.028, lipDrop: 0.018 },  // fillet traseiro r=3.2 cm (sub 2 -> tangente a 37.9°)
    ];
    const roofRows: Pt3[][] = [];
    for (let i = 0; i < roofSpecStations.length; i++) {
      const { s, lipDrop } = roofSpecStations[i];
      const z = sToZ(s);
      const rf = evalRoofAtS(s);
      const yE = rf.yEdge - lipDrop;
      const yC = rf.yCenter - lipDrop;
      const crown = yC - yE;
      const xO = rf.halfW;
      const r = rRoof;

      roofRows.push([
        [-(xO + 0.005), yE - r * 0.56, z],
        [-(xO - r * 0.14), yE - r * 0.16, z],
        [-(xO - r * 0.56), yE + crown * 0.28, z],
        [-(xO - r), yE + crown * 0.58, z],
        [-(xO * 0.46), yE + crown * 0.90, z],
        [0.0, yC, z],
        [xO * 0.46, yE + crown * 0.90, z],
        [xO - r, yE + crown * 0.58, z],
        [xO - r * 0.56, yE + crown * 0.28, z],
        [xO - r * 0.14, yE - r * 0.16, z],
        [xO + 0.005, yE - r * 0.56, z],
      ]);
    }
    paintParts.push(buildOrientedQuadStrip(roofRows, false));

    const evalSideSkinX = (uY: number, s: number): number => {
      const xBot = xGlassBase + 0.016; // 0.758 m na linha de cintura
      const xTop = evalRoofAtS(s).halfW; // 0.658..0.668 m no trilho do teto
      const bow = Math.sin(uY * Math.PI) * 0.007;
      return THREE.MathUtils.lerp(xBot, xTop, uY) + bow;
    };

    const addTumblehomePanel = (
      side: -1 | 1,
      sBotFront: number,
      sBotRear: number,
      sTopFront: number,
      sTopRear: number,
      yBot: number,
      yTop: number,
      xInset: number,
      depthIn: number,
      target: THREE.BufferGeometry[],
      saiaTag?: { hex: number; band: 'silver' | 'satin' | 'matte' }
    ) => {
      const steps = 4;
      const outerRows: Pt3[][] = [];
      const frontRows: Pt3[][] = [];
      const rearRows: Pt3[][] = [];
      for (let k = 0; k <= steps; k++) {
        const u = k / steps;
        const y = THREE.MathUtils.lerp(yBot, yTop, u);
        const uH = THREE.MathUtils.clamp((y - yBelt) / (yRoofEdge - yBelt), 0, 1);
        const sF = THREE.MathUtils.lerp(sBotFront, sTopFront, u);
        const sR = THREE.MathUtils.lerp(sBotRear, sTopRear, u);
        const zF = sToZ(sF);
        const zR = sToZ(sR);
        const xO = evalSideSkinX(uH, (sF + sR) * 0.5) - xInset;
        const xI = xO - depthIn;
        const ch = 0.007;
        outerRows.push([
          [side * (xO - ch), y, zF],
          [side * xO, y, zF + ch],
          [side * xO, y, zR - ch],
          [side * (xO - ch), y, zR],
        ]);
        frontRows.push([
          [side * xI, y, zF],
          [side * (xO - ch), y, zF],
        ]);
        rearRows.push([
          [side * xI, y, zR],
          [side * (xO - ch), y, zR],
        ]);
      }
      const gOut = buildOrientedQuadStrip(outerRows, side < 0);
      const gF = buildOrientedQuadStrip(frontRows, side < 0);
      const gR = buildOrientedQuadStrip(rearRows, side > 0);
      for (const g of [gOut, gF, gR]) {
        target.push(saiaTag ? tagSaiaTrimPart(g, saiaTag.hex, saiaTag.band) : g);
      }
    };

    for (const side of [-1, 1] as const) {
      // Coluna A RETA (47.5°) na cor da carroceria
      addTumblehomePanel(
        side,
        sCowl + 0.012,
        sCowl - 0.044,
        sRoofFront + 0.012,
        sRoofFront - 0.044,
        yBelt - 0.008,
        yRoofEdge - 0.016,
        0.0,
        0.042,
        paintParts
      );

      // Coluna B preta acetinada vertical (s = -0.22 -> -0.29 m)
      addTumblehomePanel(
        side,
        sBPillarFront,
        sBPillarRear,
        sBPillarFront - 0.006,
        sBPillarRear - 0.006,
        yBelt - 0.004,
        yRoofEdge - 0.016,
        0.004,
        0.036,
        saiaTrimParts,
        { hex: beltMoldingHex, band: 'satin' }
      );

      // Coluna vertical preta-metálica do quebra-vento (0.022 m em s = +0.46 m)
      const uMullionTop = (sCowl - sQuarterMullion) / (sCowl - sRoofFront);
      const yMullionTop = THREE.MathUtils.lerp(yBelt, yRoofEdge - 0.012, uMullionTop) + 0.006;
      addTumblehomePanel(
        side,
        sQuarterMullion + 0.011,
        sQuarterMullion - 0.011,
        sQuarterMullion + 0.011,
        sQuarterMullion - 0.011,
        yBelt - 0.002,
        yMullionTop,
        0.001,
        0.026,
        saiaTrimParts,
        { hex: mullionHex, band: 'satin' }
      );

      // Coluna C sólida na cor da carroceria (entre borda diagonal ~39° da janela traseira e o vigia a 37.9°!)
      const cSteps = 6;
      const cOuterRows: Pt3[][] = [];
      const cFrontReturn: Pt3[][] = [];
      const cRearReturn: Pt3[][] = [];
      for (let k = 0; k <= cSteps; k++) {
        const u = k / cSteps;
        const y = THREE.MathUtils.lerp(yBelt - 0.006, 1.295, u);
        const uH = THREE.MathUtils.clamp((y - yBelt) / (yRoofEdge - yBelt), 0, 1);
        const tipRound = u < 0.14 ? Math.pow(1 - u / 0.14, 2) * 0.028 : 0.0;
        const sFrontEdge = THREE.MathUtils.lerp(sRearQuarterTip, sRearWinTopRear, u) + tipRound;
        const sRearEdge = THREE.MathUtils.lerp(sHatchGlassEnd, sRoofRear, u);
        const zF = sToZ(sFrontEdge);
        const zR = sToZ(sRearEdge);
        const xO = evalSideSkinX(uH, (sFrontEdge + sRearEdge) * 0.5);
        const xI = xO - 0.048;
        const ch = 0.009;
        cOuterRows.push([
          [side * (xO - ch), y, zF],
          [side * xO, y, zF + ch],
          [side * xO, y, zR - ch],
          [side * (xO - ch), y, zR],
        ]);
        cFrontReturn.push([
          [side * xI, y, zF],
          [side * (xO - ch), y, zF],
        ]);
        cRearReturn.push([
          [side * xI, y, zR],
          [side * (xO - ch), y, zR],
        ]);
      }
      paintParts.push(
        buildOrientedQuadStrip(cOuterRows, side < 0),
        buildOrientedQuadStrip(cFrontReturn, side < 0),
        buildOrientedQuadStrip(cRearReturn, side > 0)
      );

      // Calha superior reta pintada da porta sob o trilho do teto
      addTumblehomePanel(
        side,
        sRoofFront - 0.015,
        sRearWinTopRear + 0.01,
        sRoofFront - 0.015,
        sRearWinTopRear + 0.01,
        yRoofEdge - 0.042,
        yRoofEdge - 0.010,
        0.002,
        0.032,
        paintParts
      );

      // Pestana / guarnição horizontal inferior reta das janelas laterais (s = +0.72 -> -1.43)
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildChamferedPrismBounds(
            side > 0 ? xGlassBase - 0.018 : -(xGlassBase + 0.010),
            side > 0 ? xGlassBase + 0.010 : -(xGlassBase - 0.018),
            yBelt - 0.004,
            yBelt + 0.018,
            sToZ(sQuarterFront),
            sToZ(sRearQuarterTip - 0.02),
            0.005
          ),
          windowTrimHex,
          'satin'
        )
      );

      // Guarnição preta superior reta sob o trilho do teto
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildChamferedPrismBounds(
            side > 0 ? halfWTop - 0.024 : -(halfWTop + 0.002),
            side > 0 ? halfWTop + 0.002 : -(halfWTop - 0.024),
            1.268,
            1.288,
            sToZ(sRoofFront - 0.02),
            sToZ(sRearWinTopRear),
            0.004
          ),
          windowTrimHex,
          'satin'
        )
      );
    }

    // Travessas pintadas retas no topo do para-brisa (s = +0.280) e fim do teto plano (s = -1.040)
    paintParts.push(
      buildChamferedPrismBounds(-(halfWTop - 0.012), halfWTop - 0.012, yRoofEdge - 0.042, yRoofEdge - 0.010, zRoofFront - 0.012, zRoofFront + 0.040, 0.008),
      buildChamferedPrismBounds(-(halfWTop - 0.012), halfWTop - 0.012, yRoofEdge - 0.042, yRoofEdge - 0.010, zRoofRear - 0.040, zRoofRear + 0.014, 0.008)
    );

    // 2. VIDROS FUMÊ TRANSLÚCIDOS (#070d16, opacity 0.44, u: 0.04..0.46, curvatura +0.042 m!)
    //    Recuados 1.6 cm dentro das guarnições; ZERO transmission e ZERO difuso uWorldLightMap!
    const yGlassBot = yBelt + 0.012;
    const yGlassTop = yRoofEdge - 0.024;

    // A) Para-brisa dianteiro 47.5° (curvo +0.032 m na base -> +0.014 m no topo, perfeitamente embutido sob a travessa do teto!)
    const wsRows: Pt3[][] = [];
    for (let r = 0; r <= 3; r++) {
      const v = r / 3;
      const y = THREE.MathUtils.lerp(yGlassBot + 0.002, yGlassTop + 0.004, v);
      const sBase = THREE.MathUtils.lerp(sCowl - 0.022, sRoofFront - 0.018, v);
      const zBase = sToZ(sBase);
      const xSpan = THREE.MathUtils.lerp(xGlassBase - glassRecess - 0.008, halfWTop - glassRecess - 0.008, v);
      const row: Pt3[] = [];
      for (const xf of [-1.0, -0.58, 0.0, 0.58, 1.0]) {
        const bow = (1 - xf * xf) * THREE.MathUtils.lerp(0.032, 0.014, v);
        row.push([xf * xSpan, y + bow * 0.14, zBase - bow]);
      }
      wsRows.push(row);
    }
    glassParts.push(setGeometryUvRect(buildOrientedQuadStrip(wsRows, false), 0.04, 0.1, 0.46, 0.9));

    // B) Vidro traseiro reto a 37.9° (curvo +0.042 m)
    const rwRows: Pt3[][] = [];
    for (let r = 0; r <= 3; r++) {
      const v = r / 3;
      const y = THREE.MathUtils.lerp(1.298, 0.805, v);
      const sBase = THREE.MathUtils.lerp(sRoofRear - 0.015, sHatchGlassEnd, v);
      const zBase = sToZ(sBase);
      const xSpan = THREE.MathUtils.lerp(halfWTop - glassRecess - 0.022, xGlassBase - glassRecess - 0.038, v);
      const row: Pt3[] = [];
      for (const xf of [-1.0, -0.58, 0.0, 0.58, 1.0]) {
        const bow = (1 - xf * xf) * 0.042;
        row.push([xf * xSpan, y + bow * 0.16, zBase + bow]);
      }
      rwRows.push(row);
    }
    glassParts.push(setGeometryUvRect(buildOrientedQuadStrip(rwRows, false), 0.04, 0.1, 0.46, 0.9));

    // C) Vidros laterais (quebra-vento +0.72..+0.46, porta +0.44..-0.22, lateral traseira até -0.98/-1.42)
    for (const side of [-1, 1] as const) {
      const sideGlassRows: Pt3[][] = [];
      for (let r = 0; r <= 4; r++) {
        const v = r / 4;
        const y = THREE.MathUtils.lerp(yGlassBot, 1.275, v);
        const uH = THREE.MathUtils.clamp((y - yBelt) / (yRoofEdge - yBelt), 0, 1);
        const sFrontEdge = THREE.MathUtils.lerp(sQuarterFront - 0.010, sRoofFront - 0.032, v);
        const sMidEdge = sDoorWinFront;
        const sRearEdge = THREE.MathUtils.lerp(sRearQuarterTip + 0.010, sRearWinTopRear + 0.010, v);
        const xFront = evalSideSkinX(uH, sFrontEdge) - glassRecess;
        const xMid = evalSideSkinX(uH, sMidEdge) - glassRecess;
        const xRear = evalSideSkinX(uH, sRearEdge) - glassRecess;
        sideGlassRows.push([
          [side * xFront, y, sToZ(sFrontEdge)],
          [side * xMid, y, sToZ(sMidEdge)],
          [side * xRear, y, sToZ(sRearEdge)],
        ]);
      }
      glassParts.push(setGeometryUvRect(buildOrientedQuadStrip(sideGlassRows, side < 0), 0.04, 0.1, 0.46, 0.9));
    }

    // Guarnições pretas de borracha (#13161b) + churrasqueira dianteira
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(-(xGlassBase - 0.02), xGlassBase - 0.02, yBelt + 0.002, yBelt + 0.024, zCowl - 0.040, zCowl + 0.026, 0.006),
        windowTrimHex,
        'satin'
      ),
      tagSaiaTrimPart(
        buildChamferedPrismBounds(-(halfWTop - 0.018), halfWTop - 0.018, yGlassTop - 0.004, yGlassTop + 0.016, zRoofFront - 0.006, zRoofFront + 0.020, 0.004),
        windowTrimHex,
        'satin'
      ),
      tagSaiaTrimPart(
        buildChamferedPrismBounds(-(halfWTop - 0.022), halfWTop - 0.022, yRoofEdge - 0.032, yRoofEdge - 0.012, zRoofRear - 0.014, zRoofRear + 0.016, 0.004),
        windowTrimHex,
        'satin'
      ),
      tagSaiaTrimPart(
        buildChamferedPrismBounds(-(xGlassBase - 0.038), xGlassBase - 0.038, 0.798, 0.816, zHatchGlassEnd - 0.018, zHatchGlassEnd + 0.010, 0.005),
        windowTrimHex,
        'satin'
      )
    );

    // 3. CABINE INTERNA ENXUTA E VISÍVEL (~380–460 tris, fosca #12151a, roughness 0.82):
    //    Forro/assoalho/colunas/anteparo traseiro opacos (impossível ver o chão através dos vidros!),
    //    tabelier + capela elevada em x=-0.34, volante esportivo 3 raios (r=0.175, 22°, x=-0.34, y=0.89, s=+0.22),
    //    retrovisor interno (x=0, y=1.21, s=+0.34) e 2 bancos Recaro com apoios vazados (x=±0.34, s=-0.22).
    {
      const intShell = 0x101318;
      const intDash = 0x151920;
      const intDial = 0x2a3444;
      const intSeat = 0x171b22;
      const intBolster = 0x222732;
      const intWheel = 0x12151a;

      const cabXBot = 0.695;
      const cabXTop = 0.612;
      const cabYFloor = 0.28;
      const cabYHead = yRoofEdge - 0.042;
      const cabZFront = sToZ(0.72);
      const cabZRoofF = sToZ(sRoofFront);
      const cabZRoofR = sToZ(sRoofRear);
      const cabZRear = sToZ(sHatchGlassEnd + 0.05);

      // A) Casco interno opaco voltado PARA DENTRO da cabine (teto + assoalho + anteparo traseiro + portas internas)
      interiorParts.push(
        // Forro do teto (normal -Y)
        paintGeometryColor(buildOrientedQuadStrip([
          [[-cabXTop, cabYHead, cabZRoofF], [cabXTop, cabYHead, cabZRoofF]],
          [[-cabXTop, cabYHead, cabZRoofR], [cabXTop, cabYHead, cabZRoofR]],
        ], true), intShell),
        // Assoalho opaco da cabine (normal +Y)
        paintGeometryColor(buildOrientedQuadStrip([
          [[-cabXBot, cabYFloor, cabZFront], [cabXBot, cabYFloor, cabZFront]],
          [[-cabXBot, cabYFloor, cabZRear], [cabXBot, cabYFloor, cabZRear]],
        ], false), intShell),
        // Parede corta-fogo dianteira (normal +Z)
        paintGeometryColor(buildOrientedQuadStrip([
          [[-cabXBot, cabYFloor, cabZFront], [cabXBot, cabYFloor, cabZFront]],
          [[-cabXBot, yBelt - 0.02, cabZFront], [cabXBot, yBelt - 0.02, cabZFront]],
        ], true), intShell),
        // Tampão/anteparo traseiro (normal -Z)
        paintGeometryColor(buildOrientedQuadStrip([
          [[-cabXBot, cabYFloor, cabZRear], [cabXBot, cabYFloor, cabZRear]],
          [[-cabXBot, 0.78, cabZRear], [cabXBot, 0.78, cabZRear]],
        ], false), intShell),
        // Tampão horizontal traseiro (s = -0.95 -> -1.65, y = 0.77, normal +Y)
        paintGeometryColor(buildOrientedQuadStrip([
          [[-cabXBot, 0.77, sToZ(-0.95)], [cabXBot, 0.77, sToZ(-0.95)]],
          [[-cabXBot, 0.77, cabZRear], [cabXBot, 0.77, cabZRear]],
        ], false), intShell),
        // Laterais internas opacas abaixo da linha de cintura (normais para dentro)
        paintGeometryColor(buildOrientedQuadStrip([
          [[-cabXBot, cabYFloor, cabZFront], [-cabXBot, cabYFloor, cabZRear]],
          [[-cabXBot, yBelt - 0.01, cabZFront], [-cabXBot, yBelt - 0.01, cabZRear]],
        ], true), intShell),
        paintGeometryColor(buildOrientedQuadStrip([
          [[cabXBot, cabYFloor, cabZFront], [cabXBot, cabYFloor, cabZRear]],
          [[cabXBot, yBelt - 0.01, cabZFront], [cabXBot, yBelt - 0.01, cabZRear]],
        ], false), intShell)
      );

      // B) Tabelier + console central + capela de instrumentos elevada (s = +0.58 -> +0.26, y = 0.72..0.88)
      interiorParts.push(
        paintGeometryColor(
          buildChamferedPrismBounds(-0.67, 0.67, 0.68, 0.84, sToZ(0.58), sToZ(0.28), 0.012),
          intDash
        ),
        // Capela elevada lado motorista (x = -0.34)
        paintGeometryColor(
          buildChamferedPrismBounds(-0.52, -0.16, 0.82, 0.905, sToZ(0.52), sToZ(0.26), 0.012),
          intDash
        ),
        // Mostrador sutil dos relógios na capela
        paintGeometryColor(
          buildChamferedPrismBounds(-0.49, -0.19, 0.83, 0.885, sToZ(0.32), sToZ(0.27), 0.004),
          intDial
        ),
        // Console central e túnel
        paintGeometryColor(
          buildChamferedPrismBounds(-0.10, 0.10, 0.30, 0.72, sToZ(0.50), sToZ(-0.25), 0.010),
          intShell
        )
      );

      // C) Volante esportivo de 3 raios (r = 0.175 m, inclinado 22°, centrado em x = -0.34, y = 0.89, s = +0.22)
      const swTilt = THREE.MathUtils.degToRad(22);
      const wheelParts: THREE.BufferGeometry[] = [];
      const swTorus = new THREE.TorusGeometry(0.175, 0.017, 6, 16);
      wheelParts.push(swTorus);
      const swHub = new THREE.CylinderGeometry(0.044, 0.048, 0.036, 8);
      swHub.rotateX(Math.PI * 0.5);
      wheelParts.push(swHub);
      // 3 raios: esquerda, direita e vertical inferior
      for (const ang of [Math.PI, 0, -Math.PI * 0.5]) {
        const sp = new THREE.CylinderGeometry(0.010, 0.013, 0.155, 4);
        sp.translate(0, 0.078, 0);
        sp.rotateZ(ang - Math.PI * 0.5);
        wheelParts.push(sp);
      }
      const swMerged = mergeGeometriesUint16(wheelParts, false);
      swMerged.rotateX(swTilt);
      swMerged.translate(-0.34, 0.89, sToZ(0.22));
      interiorParts.push(paintGeometryColor(swMerged, intWheel));
      // Coluna de direção ligando o volante ao painel
      const swCol = new THREE.CylinderGeometry(0.024, 0.028, 0.20, 6);
      swCol.rotateX(Math.PI * 0.5 + swTilt);
      swCol.translate(-0.34, 0.86, sToZ(0.30));
      interiorParts.push(paintGeometryColor(swCol, intShell));

      // D) Retrovisor interno (x = 0, y = 1.21, s = +0.34)
      const intMirrorStem = new THREE.CylinderGeometry(0.008, 0.008, 0.06, 5);
      intMirrorStem.translate(0, 1.245, sToZ(0.34));
      interiorParts.push(
        paintGeometryColor(intMirrorStem, intShell),
        paintGeometryColor(
          buildChamferedPrismBounds(-0.085, 0.085, 1.19, 1.235, sToZ(0.35), sToZ(0.325), 0.006),
          intDash
        )
      );

      // E) 2 Bancos esportivos Recaro dianteiros (x = ±0.34, s = -0.22) com abas e apoios vazados (y = 1.08..1.21)
      for (const sx of [-0.34, 0.34] as const) {
        // Assento
        interiorParts.push(
          paintGeometryColor(
            buildChamferedPrismBounds(sx - 0.22, sx + 0.22, 0.42, 0.54, sToZ(0.05), sToZ(-0.28), 0.015),
            intSeat
          )
        );
        // Encosto levemente reclinado
        const backGeo = buildChamferedPrismBounds(-0.19, 0.19, 0.0, 0.56, -0.05, 0.05, 0.016);
        backGeo.rotateX(0.20);
        backGeo.translate(sx, 0.52, sToZ(-0.25));
        interiorParts.push(paintGeometryColor(backGeo, intSeat));
        // Abas laterais Recaro do encosto
        for (const bx of [-0.18, 0.18]) {
          const bol = buildChamferedPrismBounds(-0.036, 0.036, 0.0, 0.50, -0.085, 0.04, 0.010);
          bol.rotateX(0.20);
          bol.translate(sx + bx, 0.54, sToZ(-0.24));
          interiorParts.push(paintGeometryColor(bol, intBolster));
        }
        // Apoio de cabeça vazado Recaro (y = 1.08..1.21): aro externo em volta da abertura central
        interiorParts.push(
          paintGeometryColor(buildChamferedPrismBounds(sx - 0.10, sx - 0.055, 1.08, 1.21, sToZ(-0.31), sToZ(-0.38), 0.008), intBolster),
          paintGeometryColor(buildChamferedPrismBounds(sx + 0.055, sx + 0.10, 1.08, 1.21, sToZ(-0.31), sToZ(-0.38), 0.008), intBolster),
          paintGeometryColor(buildChamferedPrismBounds(sx - 0.10, sx + 0.10, 1.165, 1.21, sToZ(-0.31), sToZ(-0.38), 0.008), intBolster),
          paintGeometryColor(buildChamferedPrismBounds(sx - 0.10, sx + 0.10, 1.08, 1.108, sToZ(-0.31), sToZ(-0.38), 0.008), intBolster)
        );
      }

      // Encosto discreto do banco traseiro (s = -0.92)
      interiorParts.push(
        paintGeometryColor(
          buildChamferedPrismBounds(-0.62, 0.62, 0.48, 0.86, sToZ(-0.84), sToZ(-0.96), 0.018),
          intShell
        )
      );
    }

    // 4. Retrovisores externos aerodinâmicos na cor da carroceria na base do quebra-vento (s = +0.52 m, y = 0.81 m)
    const halfWm = spec.Wm * 0.5; // 0.8975 m
    const zMirror = sToZ(0.520);
    for (const side of [-1, 1] as const) {
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildChamferedPrismBounds(
            side > 0 ? xGlassBase - 0.014 : -0.816,
            side > 0 ? 0.816 : -(xGlassBase - 0.014),
            0.802,
            0.838,
            zMirror - 0.032,
            zMirror + 0.032,
            0.008
          ),
          windowTrimHex,
          'satin'
        )
      );
      const mInner = 0.785;
      const mOuter = halfWm;
      paintParts.push(
        buildChamferedPrismBounds(
          side > 0 ? mInner : -mOuter,
          side > 0 ? mOuter : -mInner,
          0.812,
          0.902,
          zMirror - 0.044,
          zMirror + 0.040,
          0.020
        )
      );
      // Espelho refletor metálico opaco no rosto voltado para trás
      const mirrorFace = new THREE.PlaneGeometry(0.095, 0.068);
      mirrorFace.translate(side * ((mInner + mOuter) * 0.5), 0.857, zMirror + 0.041);
      frontOpticsParts.push(setGeometryUvRect(mirrorFace, 0.87, 0.54, 0.99, 0.96));
    }

    // 5. Antena traseira inclinada no teto plano em s = -0.86 m
    const ant = new THREE.CylinderGeometry(0.0024, 0.0042, 0.28, 6);
    ant.rotateX(-0.56);
    ant.translate(0.0, yRoofCenter + 0.10, sToZ(-0.86) + 0.06);
    saiaTrimParts.push(tagSaiaTrimPart(ant, windowTrimHex, 'satin'));
  }

  // ==========================================================================
  // 6C. PARA-CHOQUES GTI ESCULPIDOS + "SAIA E BLUSA" (#8F97A2) + FRISO PRETO
  //     + FILETE VERMELHO GTI (0.010 m) + TOMADA DE AR RECUADA + ARCOS VERMELHOS
  // ==========================================================================
  {
    const zFrontArchFront = arch.zFrontAxle - arch.archRadiusM + 0.004;
    const zFrontArchRear = arch.zFrontAxle + arch.archRadiusM - 0.004;
    const zRearArchFront = arch.zRearAxle - arch.archRadiusM + 0.004;
    const zRearArchRear = arch.zRearAxle + arch.archRadiusM - 0.004;

    // 1. PARA-CHOQUE DIANTEIRO GTI ESCULPIDO EM PRATA METÁLICO (#9AA2AE):
    //    Degrau +0.075 m à frente da frente orgulhosa (s=+1.994 vs +1.905), laterais rentes aos paralamas (halfW=0.786 m),
    //    travessa superior firme (y = 0.285..0.438 m) e TOMADA DE AR CENTRAL GENUINAMENTE RECUADA (x=±0.36, y=0.17..0.285)!
    const frontBeamUPath = buildRoundedUPathXZ(0.786, zFrontArchFront, sToZ(sFrontBumper), rBumper, true, 0.008, 6);
    const frontBeamProf: Pt2[] = [
      [-0.145, 0.286],
      [-0.006, 0.286],
      [0.0, 0.296],
      [0.006, 0.362],
      [0.0, 0.422],
      [-0.022, yMoldingBot],
      [-0.145, yMoldingBot - 0.004],
      [-0.145, 0.286],
    ];
    saiaTrimParts.push(
      tagSaiaTrimPart(buildPlanarSweepRibbon(frontBeamUPath, frontBeamProf, true), silverSaiaHex, 'silver')
    );

    // Lábio inferior contínuo do spoiler dianteiro recolhido (y = 0.140..0.172 m, s = +1.910..+1.946)
    const frontLipUPath = buildRoundedUPathXZ(0.768, zFrontArchFront, sToZ(sFrontTuck + 0.036), rBumper, true, 0.006, 5);
    const frontLipProf: Pt2[] = [
      [-0.115, 0.145],
      [-0.024, 0.140],
      [0.0, 0.156],
      [0.0, 0.172],
      [-0.115, 0.172],
      [-0.115, 0.145],
    ];
    saiaTrimParts.push(
      tagSaiaTrimPart(buildPlanarSweepRibbon(frontLipUPath, frontLipProf, true), silverSaiaHex, 'silver')
    );

    // Ombreiras laterais inferiores curvas do para-choque (seguindo EXATAMENTE o raio rBumper=0.130 de frontBeamUPath!)
    {
      const fullWingU = buildRoundedUPathXZ(0.785, zFrontArchFront, sToZ(1.976), rBumper, true, 0.004, 6);
      const wingProf: Pt2[] = [
        [-0.085, 0.168],
        [0.0, 0.168],
        [0.0, 0.289],
        [-0.085, 0.289],
        [-0.085, 0.168],
      ];
      // Lado esquerdo: do arco até x=-0.575; Lado direito: de x=+0.575 até o arco
      const leftCornerPath: Pt2[] = [...fullWingU.filter(([px]) => px <= -0.575), [-0.575, sToZ(1.976)]];
      const rightCornerPath: Pt2[] = [[0.575, sToZ(1.976)], ...fullWingU.filter(([px]) => px >= 0.575)];
      saiaTrimParts.push(
        tagSaiaTrimPart(buildPlanarSweepRibbon(leftCornerPath, wingProf, true), silverSaiaHex, 'silver'),
        tagSaiaTrimPart(buildPlanarSweepRibbon(rightCornerPath, wingProf, true), silverSaiaHex, 'silver')
      );
    }
    for (const side of [-1, 1] as const) {
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildChamferedPrismBounds(
            side > 0 ? 0.356 : -0.406,
            side > 0 ? 0.406 : -0.356,
            0.168,
            0.290,
            sToZ(1.978),
            sToZ(1.902),
            0.006
          ),
          silverSaiaHex,
          'silver'
        )
      );
    }

    // Cavidade escura GENUINAMENTE RECUADA da tomada de ar central (x = ±0.358, y = 0.172..0.285, s = +1.938..+1.872)
    // com aletas internas de radiador (2 horizontais + 3 verticais)
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(-0.358, 0.358, 0.172, 0.286, sToZ(1.918), sToZ(1.868), 0.004),
        wheelWellHex,
        'matte'
      ),
      tagSaiaTrimPart(
        buildChamferedPrismBounds(-0.578, -0.402, 0.174, 0.286, sToZ(1.922), sToZ(1.878), 0.004),
        wheelWellHex,
        'matte'
      ),
      tagSaiaTrimPart(
        buildChamferedPrismBounds(0.402, 0.578, 0.174, 0.286, sToZ(1.922), sToZ(1.878), 0.004),
        wheelWellHex,
        'matte'
      )
    );
    for (const fy of [0.208, 0.246]) {
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildChamferedPrismBounds(-0.354, 0.354, fy - 0.004, fy + 0.004, sToZ(1.936), sToZ(1.906), 0.0015),
          beltMoldingHex,
          'satin'
        )
      );
    }
    for (const fx of [-0.18, 0.0, 0.18]) {
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildChamferedPrismBounds(fx - 0.005, fx + 0.005, 0.174, 0.282, sToZ(1.934), sToZ(1.906), 0.0015),
          beltMoldingHex,
          'satin'
        )
      );
    }

    // Friso preto acetinado contínuo no topo do para-choque dianteiro (y = 0.438..0.466 m) + FILETE FINO VERMELHO GTI (0.010 m!)
    const beltMoldingProf: Pt2[] = [
      [-0.034, yMoldingBot],
      [0.009, yMoldingBot + 0.004],
      [0.009, yMoldingTop - 0.004],
      [-0.034, yMoldingTop],
      [-0.034, yMoldingBot],
    ];
    const redPinstripeProf: Pt2[] = [
      [0.004, yMoldingBot + 0.009],
      [0.012, yMoldingBot + 0.010],
      [0.012, yMoldingBot + 0.019],
      [0.004, yMoldingBot + 0.020],
      [0.004, yMoldingBot + 0.009],
    ];
    saiaTrimParts.push(
      tagSaiaTrimPart(buildPlanarSweepRibbon(frontBeamUPath, beltMoldingProf, true), beltMoldingHex, 'satin'),
      tagSaiaTrimPart(buildPlanarSweepRibbon(frontBeamUPath, redPinstripeProf, true), gtiPinstripeHex, 'satin')
    );

    // 2 batentes verticais discretos (overriders, 0.044 m) ladeando a placa dianteira GTI-1993
    for (const side of [-1, 1] as const) {
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildChamferedPrismBounds(
            side > 0 ? 0.214 : -0.258,
            side > 0 ? 0.258 : -0.214,
            0.296,
            0.464,
            zFront - 0.022,
            zFront + 0.018,
            0.007
          ),
          beltMoldingHex,
          'satin'
        )
      );
    }

    // 2. PARA-CHOQUE TRASEIRO PRATA METÁLICO (#9AA2AE) COM CHANFRO INFERIOR RECOLHIDO + FRISO + FILETE VERMELHO GTI
    const rearUPath = buildRoundedUPathXZ(0.785, zRearArchRear, sToZ(sRearBumper), rBumper, false, 0.010, 6);
    const rearSilverProf = buildTuckedBumperProfile(0.215, 0.338, yMoldingBot, sRearTuck - sRearBumper, 0.145);
    saiaTrimParts.push(
      tagSaiaTrimPart(buildPlanarSweepRibbon(rearUPath, rearSilverProf, true), silverSaiaHex, 'silver'),
      tagSaiaTrimPart(buildPlanarSweepRibbon(rearUPath, beltMoldingProf, true), beltMoldingHex, 'satin'),
      tagSaiaTrimPart(buildPlanarSweepRibbon(rearUPath, redPinstripeProf, true), gtiPinstripeHex, 'satin')
    );

    // 3. SAIA LATERAL LARGA PRATA METÁLICO (#8F97A2, y = 0.130..0.438 m) + RECOLHIMENTO INFERIOR (0.805 -> 0.730 m)
    //    + FRISO PRETO CONTÍNUO (y = 0.438..0.466 m) + FILETE VERMELHO GTI (0.010 m)
    //    + ARCOS DE RODA BIFURCADOS NO FRISO: PERNAS INFERIORES EM PRATA, FRISO EM PRETO, ARCO SUPERIOR 100% EM VERMELHO!
    for (const side of [-1, 1] as const) {
      const sideZ = [zFrontArchRear, (zFrontArchRear + zRearArchFront) * 0.5, zRearArchFront];
      const saiaRows: Pt3[][] = [];
      for (let i = 0; i < sideZ.length; i++) {
        const z = sideZ[i];
        const midBulge = i === 1 ? 0.008 : 0.0;
        saiaRows.push([
          [side * 0.715, sillY + 0.008, z],
          [side * 0.730, sillY + 0.004, z],
          [side * (0.768 + midBulge * 0.5), 0.215, z],
          [side * (0.806 + midBulge), 0.335, z],
          [side * (0.812 + midBulge), yMoldingBot - 0.006, z],
          [side * (0.805 + midBulge), yMoldingBot, z],
          [side * 0.785, yMoldingBot + 0.005, z],
        ]);
      }
      saiaTrimParts.push(tagSaiaTrimPart(buildOrientedQuadStrip(saiaRows, side > 0), silverSaiaHex, 'silver'));

      const sidePath: Pt2[] =
        side > 0
          ? [[0.806, zFrontArchRear], [0.814, (zFrontArchRear + zRearArchFront) * 0.5], [0.806, zRearArchFront]]
          : [[-0.806, zRearArchFront], [-0.814, (zFrontArchRear + zRearArchFront) * 0.5], [-0.806, zFrontArchRear]];
      saiaTrimParts.push(
        tagSaiaTrimPart(buildPlanarSweepRibbon(sidePath, beltMoldingProf, true), beltMoldingHex, 'satin'),
        tagSaiaTrimPart(buildPlanarSweepRibbon(sidePath, redPinstripeProf, true), gtiPinstripeHex, 'satin')
      );

      for (const zAxle of [arch.zFrontAxle, arch.zRearAxle]) {
        const rIn = arch.archRadiusM + 0.002;
        const rMid = rIn + 0.018;
        const rOut = arch.archRadiusM + 0.038;
        const angBot = Math.asin(THREE.MathUtils.clamp((yMoldingBot - arch.archCenterY) / rMid, 0.08, 0.85));
        const angTop = Math.asin(THREE.MathUtils.clamp((yMoldingTop - arch.archCenterY) / rMid, angBot + 0.04, 0.92));

        const evalFlareRow = (ang: number, protrudeScale = 1.0): Pt3[] => {
          const ca = -Math.cos(ang);
          const sa = Math.sin(ang);
          const zIn = zAxle + ca * rIn;
          const yIn = Math.max(sillY + 0.012, arch.archCenterY + sa * rIn);
          const zMid = zAxle + ca * rMid;
          const yMid = Math.max(sillY + 0.012, arch.archCenterY + sa * rMid);
          const zOut = zAxle + ca * rOut;
          const yOut = Math.max(sillY + 0.012, arch.archCenterY + sa * rOut);
          const hw = evalHalfWBeltAtS(arch.zMidWB - zMid);
          return [
            [side * (hw - 0.014), yIn, zIn],
            [side * (hw + 0.014 * protrudeScale), yIn, zIn],
            [side * (hw + 0.020 * protrudeScale), yMid, zMid],
            [side * (hw + 0.010 * protrudeScale), yOut, zOut],
            [side * (hw - 0.004), yOut, zOut],
          ];
        };

        const buildArchSegment = (a0: number, a1: number, segs: number, protrudeScale = 1.0): THREE.BufferGeometry => {
          const rows: Pt3[][] = [];
          for (let k = 0; k <= segs; k++) {
            rows.push(evalFlareRow(THREE.MathUtils.lerp(a0, a1, k / segs), protrudeScale));
          }
          return buildOrientedQuadStrip(rows, side > 0);
        };

        saiaTrimParts.push(tagSaiaTrimPart(buildArchSegment(0, angBot, 2, 1.05), silverSaiaHex, 'silver'));
        saiaTrimParts.push(tagSaiaTrimPart(buildArchSegment(angBot, angTop, 1, 1.05), beltMoldingHex, 'satin'));
        paintParts.push(buildArchSegment(angTop, Math.PI - angTop, 8, 0.92)); // Arco superior ESTRITAMENTE em paintParts (vermelho!)
        saiaTrimParts.push(tagSaiaTrimPart(buildArchSegment(Math.PI - angTop, Math.PI - angBot, 1, 1.05), beltMoldingHex, 'satin'));
        saiaTrimParts.push(tagSaiaTrimPart(buildArchSegment(Math.PI - angBot, Math.PI, 2, 1.05), silverSaiaHex, 'silver'));
      }

      // 4. CAIXAS DE RODA INTERNAS 100% VEDADAS (#07090c, roughness 0.95, profundidade >= 0.30 m)
      for (const zAxle of [arch.zFrontAxle, arch.zRearAxle]) {
        const isRearAxle = zAxle === arch.zRearAxle;
        const yTubFrontWallBot = 0.145;
        const yTubRearWallBot = isRearAxle ? 0.228 : 0.145;
        const tubSegs = 10;
        const rTub = arch.archRadiusM + 0.002;
        const xIn = side * Math.min(arch.xWellInner, 0.46);
        const xOut = side * (evalHalfWBeltAtS(arch.zMidWB - zAxle) - 0.006);
        const tubRows: Pt3[][] = [
          [[xOut, yTubFrontWallBot, zAxle - rTub], [xIn, yTubFrontWallBot, zAxle - rTub]],
        ];
        for (let k = 0; k <= tubSegs; k++) {
          const ang = (k / tubSegs) * Math.PI;
          tubRows.push([
            [xOut, arch.archCenterY + Math.sin(ang) * rTub, zAxle - Math.cos(ang) * rTub],
            [xIn, arch.archCenterY + Math.sin(ang) * rTub, zAxle - Math.cos(ang) * rTub],
          ]);
        }
        tubRows.push([[xOut, yTubRearWallBot, zAxle + rTub], [xIn, yTubRearWallBot, zAxle + rTub]]);
        saiaTrimParts.push(tagSaiaTrimPart(buildOrientedQuadStrip(tubRows, side < 0), wheelWellHex, 'matte'));

        const backBotY = isRearAxle ? 0.220 : 0.140;
        const backH = arch.archCenterY + rTub + 0.02 - backBotY;
        const backPlate = new THREE.PlaneGeometry((rTub + 0.015) * 2, backH);
        backPlate.rotateY(side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
        backPlate.translate(xIn, backBotY + backH * 0.5, zAxle);
        saiaTrimParts.push(tagSaiaTrimPart(backPlate, wheelWellHex, 'matte'));
      }

      // 5. Maçaneta preta embutida na altura do vinco lateral (s = -0.10 m, y = 0.695 m)
      const zHandle = sToZ(-0.10);
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildChamferedPrismBounds(
            side > 0 ? 0.804 : -0.822,
            side > 0 ? 0.822 : -0.804,
            0.680,
            0.714,
            zHandle - 0.072,
            zHandle + 0.072,
            0.007
          ),
          beltMoldingHex,
          'satin'
        )
      );
    }

    // 6. Assoalho estrutural fechado (chassisCore)
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(-arch.xWellInner, arch.xWellInner, sillY + 0.008, sillY + 0.068, zNose + 0.14, zRearPanel - 0.06, 0.010),
        wheelWellHex,
        'matte'
      )
    );

    // 7. Frente Orgulhosa "Chinesinha" Máscara Negra + Grade Preta com 4 Aletas 3D (y = 0.486..0.678 m)
    const maskHalfW = evalHalfWBeltAtS(sNose) - 0.018;
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(-maskHalfW, maskHalfW, 0.486, 0.678, zNose + 0.014, zNose + 0.064, 0.007),
        0x090b0f,
        'matte'
      )
    );
    const grilleHalfW = 0.378;
    for (let k = 0; k < 4; k++) {
      const sy = 0.504 + k * 0.042;
      const rakeZ = k * 0.0030;
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildChamferedPrismBounds(-grilleHalfW, grilleHalfW, sy, sy + 0.012, zNose - 0.014 + rakeZ, zNose + 0.014 + rakeZ, 0.003),
          0x1c2028,
          'satin'
        )
      );
    }

    // 8. AEROFÓLIO TRASEIRO ELEVADO EM PONTE COM 4 PILARES (s = -1.710, y = 0.915, vão aberto sobre o vigia)
    if (spec.antiClone.hasRearSpoiler) {
      const spHalfW = 0.665;
      const zWing = sToZ(-1.710);
      const yWing = 0.915;
      const wingRows: Pt3[][] = [];
      for (const xf of [-1.0, -0.70, -0.35, 0.0, 0.35, 0.70, 1.0]) {
        const x = xf * spHalfW;
        const archY = (1 - xf * xf) * 0.010;
        const zCurv = (1 - xf * xf) * 0.014;
        const y0 = yWing + archY;
        const z0 = zWing + zCurv;
        wingRows.push([
          [x, y0 - 0.012, z0 - 0.052],
          [x, y0 - 0.006, z0 + 0.044],
          [x, y0 + 0.008, z0 + 0.066],
          [x, y0 + 0.024, z0 + 0.052],
          [x, y0 + 0.020, z0 - 0.016],
          [x, y0 + 0.006, z0 - 0.055],
          [x, y0 - 0.012, z0 - 0.052],
        ]);
      }
      saiaTrimParts.push(tagSaiaTrimPart(buildOrientedQuadStrip(wingRows, true), wingHex, 'satin'));

      for (const side of [-1, 1] as const) {
        const bracketRows: Pt3[][] = [];
        for (let k = 0; k <= 3; k++) {
          const u = k / 3;
          const y = THREE.MathUtils.lerp(0.815, yWing + 0.018, u);
          const zBack = THREE.MathUtils.lerp(sToZ(-1.745), zWing + 0.038, u);
          const xOut = THREE.MathUtils.lerp(spHalfW + 0.016, spHalfW, u);
          const xIn = xOut - 0.032;
          const chord = THREE.MathUtils.lerp(0.105, 0.090, u);
          bracketRows.push([
            [side * xIn, y, zBack],
            [side * xOut, y, zBack],
            [side * xOut, y, zBack - chord],
            [side * xIn, y, zBack - chord],
            [side * xIn, y, zBack],
          ]);
        }
        saiaTrimParts.push(
          tagSaiaTrimPart(buildOrientedQuadStrip(bracketRows, side < 0), wingHex, 'satin'),
          tagSaiaTrimPart(
            buildChamferedPrismBounds(
              side > 0 ? 0.242 : -0.278,
              side > 0 ? 0.278 : -0.242,
              0.815,
              yWing + 0.004,
              zWing - 0.024,
              zWing + 0.024,
              0.006
            ),
            wingHex,
            'satin'
          )
        );
      }
    }

    // 9. Limpadores dianteiros + limpador traseiro + moldura das lanternas traseiras + luz de placa
    saiaTrimParts.push(
      tagSaiaTrimPart(buildChamferedPrismBounds(-0.46, -0.04, yBelt + 0.022, yBelt + 0.036, zCowl - 0.010, zCowl + 0.008, 0.003), 0x101318, 'satin'),
      tagSaiaTrimPart(buildChamferedPrismBounds(0.06, 0.48, yBelt + 0.022, yBelt + 0.036, zCowl - 0.010, zCowl + 0.008, 0.003), 0x101318, 'satin'),
      tagSaiaTrimPart(buildChamferedPrismBounds(-0.22, 0.12, 0.848, 0.862, zHatchGlassEnd - 0.056, zHatchGlassEnd - 0.034, 0.003), 0x101318, 'satin'),
      tagSaiaTrimPart(buildChamferedPrismBounds(-0.18, 0.18, 0.668, 0.688, zRearPanel - 0.022, zRearPanel + 0.010, 0.005), 0x14171d, 'satin')
    );
    for (const side of [-1, 1] as const) {
      const lx0 = side > 0 ? 0.328 : -0.734;
      const lx1 = side > 0 ? 0.734 : -0.328;
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildChamferedPrismBounds(lx0, lx1, 0.532, 0.688, zRearPanel - 0.004, zRearPanel + 0.014, 0.007),
          0x0e1015,
          'satin'
        )
      );
    }
  }

  // ==========================================================================
  // 6D + 6E. ÓPTICA DIANTEIRA 3D (MÁSCARA NEGRA + REFLETOR PARABÓLICO RECUADO + MILHAS
  //          + PISCAS + NEBLINAS) + PLACAS GTI-1993 + BADGES VW/GTi + ESCAPE DUPLO
  //          + LENTES EXTERNAS CRISTALINAS SEPARADAS (+0.012 m em glassParts!)
  // ==========================================================================
  let outerOpticsLensesCount = 0;
  {
    // 1. Placa traseira & dianteira GTI-1993 (u: 0.38..0.70, v: 0.00..0.50)
    const rearPlate = new THREE.PlaneGeometry(0.41, 0.132);
    rearPlate.translate(0, 0.602, zRearPanel - 0.005);
    frontOpticsParts.push(setGeometryUvRect(rearPlate, 0.39, 0.02, 0.69, 0.48));

    const frontPlate = new THREE.PlaneGeometry(0.38, 0.120);
    frontPlate.rotateY(Math.PI);
    frontPlate.translate(0, 0.366, zFront - 0.016);
    frontOpticsParts.push(setGeometryUvRect(frontPlate, 0.39, 0.02, 0.69, 0.48));

    // 2. Emblema VW grade dianteira (u: 0.70..0.86, v: 0.50..1.00) + offset badge "GTI" + VW/GTi tampa traseira
    const vwFront = new THREE.CylinderGeometry(0.052, 0.052, 0.010, 12);
    vwFront.rotateX(Math.PI * 0.5);
    vwFront.translate(0, 0.580, zNose - 0.014);
    frontOpticsParts.push(setGeometryUvRect(vwFront, 0.71, 0.52, 0.85, 0.98));

    const gtiFront = new THREE.PlaneGeometry(0.11, 0.040);
    gtiFront.rotateY(Math.PI);
    gtiFront.translate(0.28, 0.532, zNose - 0.014);
    frontOpticsParts.push(setGeometryUvRect(gtiFront, 0.71, 0.04, 0.85, 0.46));

    const vwRear = new THREE.CylinderGeometry(0.036, 0.036, 0.008, 12);
    vwRear.rotateX(Math.PI * 0.5);
    vwRear.translate(-0.54, 0.728, zRearPanel + 0.020);
    frontOpticsParts.push(setGeometryUvRect(vwRear, 0.71, 0.52, 0.85, 0.98));

    const gtiRear = new THREE.PlaneGeometry(0.125, 0.048);
    gtiRear.translate(0.54, 0.728, zRearPanel + 0.022);
    frontOpticsParts.push(setGeometryUvRect(gtiRear, 0.71, 0.04, 0.85, 0.46));

    // 3. ESCAPE DUPLO OCO (u: 0.86..1.00, v: 0.50..1.00 aço; v: 0.00..0.50 furo preto)
    const exY = 0.195;
    const exZ0 = zRear - 0.24;
    const exZ1 = sToZ(-1.848);
    for (const exX of [-0.500, -0.418]) {
      const pipeOuter = new THREE.CylinderGeometry(0.030, 0.031, exZ1 - exZ0, 10, 1, true);
      pipeOuter.rotateX(Math.PI * 0.5);
      pipeOuter.translate(exX, exY, (exZ0 + exZ1) * 0.5);
      frontOpticsParts.push(setGeometryUvRect(pipeOuter, 0.87, 0.54, 0.99, 0.96));

      const pipeLip = new THREE.TorusGeometry(0.028, 0.0045, 5, 10);
      pipeLip.translate(exX, exY, exZ1);
      frontOpticsParts.push(setGeometryUvRect(pipeLip, 0.87, 0.54, 0.99, 0.96));

      const pipeBore = new THREE.CircleGeometry(0.026, 10);
      pipeBore.translate(exX, exY, exZ1 - 0.005);
      frontOpticsParts.push(setGeometryUvRect(pipeBore, 0.87, 0.04, 0.99, 0.46));
    }

    // 4. Óptica Dianteira 3D Realista (Refletores côncavos recuados + Lentes externas cristalinas +0.012 m!)
    const hwFront = evalHalfWBeltAtS(sNose);
    for (const side of [-1, 1] as const) {
      // A) Farol principal "Chinesinha" Máscara Negra com refletor parabólico recuado 2.2 cm
      const hX0 = side > 0 ? 0.395 : -0.665;
      const hX1 = side > 0 ? 0.665 : -0.395;
      const hMidX = (hX0 + hX1) * 0.5;
      const bowlRows: Pt3[][] = [
        [
          [hX0, 0.496, zNose - 0.004],
          [hMidX, 0.496, zNose + 0.012],
          [hX1, 0.496, zNose + 0.002],
        ],
        [
          [hX0, 0.580, zNose + 0.003],
          [hMidX, 0.580, zNose + 0.024], // centro côncavo recuado para dentro (-s / +z)!
          [hX1, 0.580, zNose + 0.009],
        ],
        [
          [hX0, 0.664, zNose + 0.010],
          [hMidX, 0.664, zNose + 0.018],
          [hX1, 0.664, zNose + 0.016],
        ],
      ];
      frontOpticsParts.push(setGeometryUvRect(buildOrientedQuadStrip(bowlRows, false), 0.01, 0.52, 0.37, 0.98));

      // Lente externa transparente de vidro do farol (+0.012 m à frente, alpha 0.28!)
      const mainLensRows: Pt3[][] = [
        [
          [hX0, 0.496, zNose - 0.016],
          [hMidX, 0.496, zNose - 0.019],
          [hX1, 0.496, zNose - 0.010],
        ],
        [
          [hX0, 0.664, zNose - 0.002],
          [hMidX, 0.664, zNose - 0.005],
          [hX1, 0.664, zNose + 0.004],
        ],
      ];
      glassParts.push(setGeometryUvRect(buildOrientedQuadStrip(mainLensRows, false), 0.54, 0.1, 0.96, 0.9));
      outerOpticsLensesCount++;

      // B) Milha Redondo dianteiro (aro cromo + refletor côncavo + lente de vidro externa +0.012 m)
      const mx = side * 0.225;
      const my = 0.580;
      const mz = zNose - 0.013;
      const bezel = new THREE.TorusGeometry(0.062, 0.006, 5, 14);
      bezel.translate(mx, my, mz);
      frontOpticsParts.push(setGeometryUvRect(bezel, 0.87, 0.54, 0.99, 0.96));

      const milhaHousing = new THREE.CylinderGeometry(0.064, 0.058, 0.030, 12, 1, true);
      milhaHousing.rotateX(Math.PI * 0.5);
      milhaHousing.translate(mx, my, mz + 0.015);
      frontOpticsParts.push(setGeometryUvRect(milhaHousing, 0.87, 0.54, 0.99, 0.96));

      const milhaBowl = new THREE.CircleGeometry(0.058, 12);
      milhaBowl.rotateY(Math.PI);
      milhaBowl.translate(mx, my, mz + 0.008);
      frontOpticsParts.push(setGeometryUvRect(milhaBowl, 0.39, 0.52, 0.53, 0.98));

      const milhaOuterLens = new THREE.CircleGeometry(0.059, 12);
      milhaOuterLens.rotateY(Math.PI);
      milhaOuterLens.translate(mx, my, mz - 0.006);
      glassParts.push(setGeometryUvRect(milhaOuterLens, 0.54, 0.1, 0.96, 0.9));
      outerOpticsLensesCount++;

      // C) Pisca envolvente âmbar + lente externa cristalina (+0.012 m)
      const tXInner = side * 0.665;
      const tXCorner = side * (hwFront - 0.004);
      const tXSide = side * (evalHalfWBeltAtS(1.790) - 0.002);
      const zTurnBack = sToZ(1.790);
      const turnRows: Pt3[][] = [
        [
          [tXInner, 0.502, zNose - 0.006],
          [tXCorner, 0.502, zNose + 0.024],
          [tXSide, 0.502, zTurnBack + 0.002],
        ],
        [
          [tXInner, 0.662, zNose + 0.008],
          [tXCorner, 0.662, zNose + 0.038],
          [tXSide, 0.662, zTurnBack + 0.010],
        ],
      ];
      frontOpticsParts.push(setGeometryUvRect(buildOrientedQuadStrip(turnRows, side < 0), 0.55, 0.52, 0.69, 0.98));

      const turnOuterRows: Pt3[][] = [
        [
          [tXInner, 0.502, zNose - 0.014],
          [tXCorner + side * 0.008, 0.502, zNose + 0.016],
          [tXSide + side * 0.008, 0.502, zTurnBack],
        ],
        [
          [tXInner, 0.662, zNose],
          [tXCorner + side * 0.008, 0.662, zNose + 0.030],
          [tXSide + side * 0.008, 0.662, zTurnBack + 0.008],
        ],
      ];
      glassParts.push(setGeometryUvRect(buildOrientedQuadStrip(turnOuterRows, side < 0), 0.54, 0.1, 0.96, 0.9));
      outerOpticsLensesCount++;

      // D) Farol de neblina inferior recuado na tomada prata + lente externa (+0.012 m)
      const fX0 = side > 0 ? 0.408 : -0.572;
      const fX1 = side > 0 ? 0.572 : -0.408;
      const fog = buildChamferedPrismBounds(fX0, fX1, 0.194, 0.276, sToZ(1.946), sToZ(1.896), 0.006);
      frontOpticsParts.push(setGeometryUvRect(fog, 0.02, 0.04, 0.36, 0.46));

      const fogLens = new THREE.PlaneGeometry(0.164, 0.082);
      fogLens.rotateY(Math.PI);
      fogLens.translate((fX0 + fX1) * 0.5, 0.235, sToZ(1.958));
      glassParts.push(setGeometryUvRect(fogLens, 0.54, 0.1, 0.96, 0.9));
      outerOpticsLensesCount++;
    }

    // Luz de placa traseira no topo do rebaixo
    const plateLamp = buildChamferedPrismBounds(-0.14, 0.14, 0.660, 0.672, zRearPanel - 0.010, zRearPanel + 0.002, 0.003);
    frontOpticsParts.push(setGeometryUvRect(plateLamp, 0.87, 0.54, 0.99, 0.96));
  }

  // ==========================================================================
  // 6F. ÓPTICA TRASEIRA 3D (LANTERNAS FUMÊ/RUBI + LENTES EXTERNAS CRISTALINAS +0.012 m)
  // ==========================================================================
  {
    for (const side of [-1, 1] as const) {
      const lxIn = side * 0.340;
      const lxMid = side * 0.530;
      const lxOut = side * 0.720;
      const rearLensRows: Pt3[][] = [
        [
          [lxIn, 0.540, zRearPanel + 0.014],
          [lxMid, 0.540, zRearPanel + 0.016],
          [lxOut, 0.540, zRearPanel + 0.006],
        ],
        [
          [lxIn, 0.610, zRearPanel + 0.017],
          [lxMid, 0.610, zRearPanel + 0.019],
          [lxOut, 0.610, zRearPanel + 0.009],
        ],
        [
          [lxIn, 0.680, zRearPanel + 0.014],
          [lxMid, 0.680, zRearPanel + 0.016],
          [lxOut, 0.680, zRearPanel + 0.006],
        ],
      ];
      rearOpticsParts.push(ensureIndexedUint16(buildOrientedQuadStrip(rearLensRows, side > 0)));

      // Lente externa transparente de vidro sobre a lanterna traseira (+0.012 m!)
      const tailOuterRows: Pt3[][] = [
        [
          [lxIn, 0.540, zRearPanel + 0.026],
          [lxMid, 0.540, zRearPanel + 0.028],
          [lxOut, 0.540, zRearPanel + 0.018],
        ],
        [
          [lxIn, 0.680, zRearPanel + 0.026],
          [lxMid, 0.680, zRearPanel + 0.028],
          [lxOut, 0.680, zRearPanel + 0.018],
        ],
      ];
      glassParts.push(setGeometryUvRect(buildOrientedQuadStrip(tailOuterRows, side > 0), 0.54, 0.1, 0.96, 0.9));
      outerOpticsLensesCount++;
    }
  }

  // ==========================================================================
  // 7. PROJEÇÃO UV DO ATLAS PANEL GAPS (1024x1024) + FACE-WEIGHTED NORMALS (Float32)
  //    + MONTAGEM DOS 6 MESHES DE CARROCERIA + 1 SOMBRA AO NO CHÃO (13 DRAW CALLS!)
  // ==========================================================================
  const projectPaintAtlasUVsPerPart = (parts: THREE.BufferGeometry[], zMidWB: number): THREE.BufferGeometry[] => {
    const outParts: THREE.BufferGeometry[] = [];
    for (let p = 0; p < parts.length; p++) {
      const g = ensureIndexedUint16(parts[p]);
      const posAttr = g.getAttribute('position');
      const idxAttr = g.index!;
      const triCount = Math.floor(idxAttr.count / 3);
      const outPos = new Float32Array(triCount * 9);
      const outNorm = new Float32Array(triCount * 9);
      const outUv = new Float32Array(triCount * 6);
      const outIdx = new Uint16Array(triCount * 3);

      const mapUV = (vx: number, vy: number, vz: number, region: 'left' | 'right' | 'top' | 'rear' | 'solid'): [number, number] => {
        if (region === 'solid') return [0.10, 0.90];
        const s = zMidWB - vz;
        const uS = THREE.MathUtils.clamp((s + 1.770) / 3.675, 0, 1);
        const uX = THREE.MathUtils.clamp((vx + 0.805) / 1.610, 0, 1);
        const uY = THREE.MathUtils.clamp((vy - 0.460) / 0.870, 0, 1);
        if (region === 'top') return [0.02 + uS * 0.70, 0.52 + uX * 0.46];
        if (region === 'rear') return [0.74 + uX * 0.24, 0.52 + uY * 0.46];
        if (region === 'left') return [0.02 + uS * 0.96, 0.02 + uY * 0.22];
        return [0.02 + uS * 0.96, 0.26 + uY * 0.22];
      };

      for (let t = 0; t < triCount; t++) {
        const i0 = idxAttr.getX(t * 3);
        const i1 = idxAttr.getX(t * 3 + 1);
        const i2 = idxAttr.getX(t * 3 + 2);
        const x0 = posAttr.getX(i0), y0 = posAttr.getY(i0), z0 = posAttr.getZ(i0);
        const x1 = posAttr.getX(i1), y1 = posAttr.getY(i1), z1 = posAttr.getZ(i1);
        const x2 = posAttr.getX(i2), y2 = posAttr.getY(i2), z2 = posAttr.getZ(i2);
        const e1x = x1 - x0, e1y = y1 - y0, e1z = z1 - z0;
        const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0;
        const nx = e1y * e2z - e1z * e2y;
        const ny = e1z * e2x - e1x * e2z;
        const nz = e1x * e2y - e1y * e2x;
        const len = Math.max(1e-8, Math.hypot(nx, ny, nz));
        const fnx = nx / len, fny = ny / len, fnz = nz / len;
        const cz = (z0 + z1 + z2) / 3;

        let region: 'left' | 'right' | 'top' | 'rear' | 'solid' = 'solid';
        if (fnz > 0.56 && zMidWB - cz < -1.55) {
          region = 'rear';
        } else if (fny > 0.50) {
          region = 'top';
        } else if (fnx < -0.40) {
          region = 'left';
        } else if (fnx > 0.40) {
          region = 'right';
        }

        const coords: Pt3[] = [[x0, y0, z0], [x1, y1, z1], [x2, y2, z2]];
        for (let c = 0; c < 3; c++) {
          const vi = t * 3 + c;
          const [px, py, pz] = coords[c];
          const [u, v] = mapUV(px, py, pz, region);
          outPos[vi * 3] = px;
          outPos[vi * 3 + 1] = py;
          outPos[vi * 3 + 2] = pz;
          outNorm[vi * 3] = fnx;
          outNorm[vi * 3 + 1] = fny;
          outNorm[vi * 3 + 2] = fnz;
          outUv[vi * 2] = u;
          outUv[vi * 2 + 1] = v;
          outIdx[vi] = vi;
        }
      }
      const projected = new THREE.BufferGeometry();
      projected.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
      projected.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
      projected.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
      projected.setIndex(new THREE.BufferAttribute(outIdx, 1));
      g.dispose();
      outParts.push(projected);
    }
    return outParts;
  };

  const bodyGroup = new THREE.Group();
  bodyGroup.name = `cadBody_${spec.id}`;

  const restPositionsByMesh = new Map<string, Float32Array>();
  const zoneVertexCounts: Record<CarDamageZoneName, number> = {
    chassisCore: 0,
    frontBumper: 0,
    rearBumper: 0,
    hood: 0,
    roof: 0,
    leftSide: 0,
    rightSide: 0,
  };
  let archLockedVertexCount = 0;

  const paintGeom = computeFaceWeightedNormals(
    mergeGeometriesUint16(projectPaintAtlasUVsPerPart(paintParts, arch.zMidWB), false),
    38
  );
  archLockedVertexCount += attachDamageZoneAttributes(
    paintGeom,
    spec,
    arch,
    yBelt,
    zCowl,
    'cad_paintBody',
    restPositionsByMesh,
    zoneVertexCounts
  );
  const paintMesh = new THREE.Mesh(paintGeom, paintMaterial);
  paintMesh.name = 'cad_paintBody';

  const saiaTrimGeom = computeFaceWeightedNormals(mergeGeometriesUint16(saiaTrimParts, true), 40);
  archLockedVertexCount += attachDamageZoneAttributes(
    saiaTrimGeom,
    spec,
    arch,
    yBelt,
    zCowl,
    'cad_saiaAndTrim',
    restPositionsByMesh,
    zoneVertexCounts
  );
  const saiaTrimMesh = new THREE.Mesh(saiaTrimGeom, saiaAndTrimMaterial);
  saiaTrimMesh.name = 'cad_saiaAndTrim';

  const interiorGeom = mergeGeometriesUint16(interiorParts, true);
  const interiorTriangles = interiorGeom.index
    ? Math.round(interiorGeom.index.count / 3)
    : Math.round(interiorGeom.getAttribute('position').count / 3);
  const interiorMesh = new THREE.Mesh(interiorGeom, interiorMaterial);
  interiorMesh.name = 'cad_interiorCabin';

  const frontOpticsGeom = mergeGeometriesUint16(frontOpticsParts, false);
  const frontOpticsMesh = new THREE.Mesh(frontOpticsGeom, frontLightMat);
  frontOpticsMesh.name = 'cad_frontOpticsAndBadges';

  const rearOpticsGeom = mergeGeometriesUint16(rearOpticsParts, false);
  const rearOpticsMesh = new THREE.Mesh(rearOpticsGeom, rearLightMat);
  rearOpticsMesh.name = 'cad_rearOptics';

  const glassGeom = computeFaceWeightedNormals(mergeGeometriesUint16(glassParts, false), 42);
  const glassMesh = new THREE.Mesh(glassGeom, glassMaterial);
  glassMesh.name = 'cad_glassAndLenses';
  glassMesh.renderOrder = 4;

  bodyGroup.add(paintMesh, saiaTrimMesh, interiorMesh, frontOpticsMesh, rearOpticsMesh, glassMesh);

  // ==========================================================================
  // 8. CONJUNTO PNEU-PRIMEIRO: SOMBRA AO CHÃO + 4 RODAS BBS 14" + 2 PINÇAS FIXAS
  // ==========================================================================
  const wheelsGroup = new THREE.Group();
  wheelsGroup.name = `cadWheels_${spec.id}`;

  // Decal AO de sombra de contato no chão (y = 0.008 m, 4 manchas sob os pneus + núcleo sob assoalho)
  const groundShadowGeo = new THREE.PlaneGeometry(shadowW, shadowL);
  groundShadowGeo.rotateX(-Math.PI * 0.5);
  const groundShadowMat = new THREE.MeshBasicMaterial({
    map: texBundle.aoGroundShadowTex,
    transparent: true,
    opacity: 1.0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    fog: false,
    side: THREE.FrontSide,
  });
  const groundShadowMesh = new THREE.Mesh(groundShadowGeo, groundShadowMat);
  groundShadowMesh.name = 'cad_aoGroundShadow';
  groundShadowMesh.position.set(0, 0.008, 0);
  groundShadowMesh.renderOrder = 1;
  wheelsGroup.add(groundShadowMesh);

  // --- S2-C.02-EXTRA (+1 draw call): Projeção de Luz no Asfalto (y = 0.012 m, farol 14 m + freio dinâmico 3.2 m)
  const groundLightFrontGeo = new THREE.PlaneGeometry(4.8, 14.0);
  groundLightFrontGeo.rotateX(-Math.PI * 0.5);
  // UV v: 0.52..1.00 (topo do canvas = frente distante; base = perto do para-choque, acima da faixa de segurança)
  setGeometryUvRect(groundLightFrontGeo, 0.0, 0.52, 1.0, 1.0);
  groundLightFrontGeo.translate(0, 0, zFront - 7.0 + 0.15);
  const fCount = groundLightFrontGeo.getAttribute('position').count;
  groundLightFrontGeo.setAttribute('aIsRear', new THREE.BufferAttribute(new Float32Array(fCount), 1));

  const groundLightRearGeo = new THREE.PlaneGeometry(2.6, 3.2);
  groundLightRearGeo.rotateX(-Math.PI * 0.5);
  // UV v: 0.00..0.48 (topo da metade inferior = perto do para-choque; base = 3.2 m atrás)
  setGeometryUvRect(groundLightRearGeo, 0.0, 0.0, 1.0, 0.48);
  groundLightRearGeo.translate(0, 0, zRear + 1.6 - 0.10);
  const rCount = groundLightRearGeo.getAttribute('position').count;
  const rArr = new Float32Array(rCount);
  rArr.fill(1.0);
  groundLightRearGeo.setAttribute('aIsRear', new THREE.BufferAttribute(rArr, 1));

  const groundLightGeo = mergeGeometriesUint16([groundLightFrontGeo, groundLightRearGeo], false);
  const groundLightMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: texBundle.groundLightProjTex },
      uFrontGain: { value: 0.85 },
      uBrakeGlow: { value: 0.22 },
    },
    vertexShader: `
      attribute float aIsRear;
      varying vec2 vUv;
      varying float vIsRear;
      void main() {
        vUv = uv;
        vIsRear = aIsRear;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uFrontGain;
      uniform float uBrakeGlow;
      varying vec2 vUv;
      varying float vIsRear;
      void main() {
        vec4 tex = texture2D(uMap, vUv);
        float gain = mix(uFrontGain, uBrakeGlow, vIsRear);
        gl_FragColor = vec4(tex.rgb, tex.a * gain);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.FrontSide,
  });
  const groundLightMesh = new THREE.Mesh(groundLightGeo, groundLightMat);
  groundLightMesh.name = 'cad_groundLightProjection';
  groundLightMesh.position.set(0, 0.012, 0);
  groundLightMesh.renderOrder = 2;
  wheelsGroup.add(groundLightMesh);

  // --- S2-C.02-EXTRA (+1 draw call): Cones Volumétricos Suaves nos Faróis com duplo fade Fresnel
  const coneParts: THREE.BufferGeometry[] = [];
  const coneLen = 3.8;
  for (const side of [-1, 1] as const) {
    const cGeo = new THREE.CylinderGeometry(0.11, 0.62, coneLen, 16, 1, true);
    // Colocar base estreita (y=+coneLen/2 -> vUv.y=1 -> inverter para vUv.y=0 no farol!) em z=0 e abrir para -Z
    const cUv = cGeo.getAttribute('uv');
    for (let i = 0; i < cUv.count; i++) {
      cUv.setY(i, 1.0 - cUv.getY(i));
    }
    cGeo.translate(0, -coneLen * 0.5, 0);
    cGeo.rotateX(Math.PI * 0.5 + 0.045); // aponta para -Z com leve inclinação para o asfalto
    cGeo.translate(side * 0.53, 0.58, zNose - 0.018);
    coneParts.push(cGeo);
  }
  const headlightConesGeo = mergeGeometriesUint16(coneParts, false);
  const headlightConesMat = new THREE.ShaderMaterial({
    uniforms: {
      uBeamOpacity: { value: 0.11 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalVS;
      varying vec3 vViewDirVS;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalVS = normalize(normalMatrix * normal);
        vViewDirVS = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uBeamOpacity;
      varying vec2 vUv;
      varying vec3 vNormalVS;
      varying vec3 vViewDirVS;
      void main() {
        float edgeFade = pow(clamp(abs(dot(normalize(vNormalVS), normalize(vViewDirVS))), 0.0, 1.0), 2.4);
        float distFade = pow(1.0 - vUv.y, 1.9) * smoothstep(0.0, 0.10, vUv.y);
        float alpha = edgeFade * distFade * uBeamOpacity;
        gl_FragColor = vec4(vec3(1.0, 0.90588, 0.74118) * alpha, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
  const headlightConesMesh = new THREE.Mesh(headlightConesGeo, headlightConesMat);
  headlightConesMesh.name = 'cad_headlightCones';
  headlightConesMesh.renderOrder = 5;
  bodyGroup.add(headlightConesMesh);

  const frontSteerPivots: THREE.Group[] = [];
  const wheelSpinPivots: THREE.Group[] = [];
  const frontCalipers: THREE.Mesh[] = [];
  const wheelFootprints: CadWheelFootprintSpec[] = [];
  const disposableGeos: THREE.BufferGeometry[] = [
    paintGeom,
    saiaTrimGeom,
    interiorGeom,
    frontOpticsGeom,
    rearOpticsGeom,
    glassGeom,
    groundShadowGeo,
    groundLightGeo,
    headlightConesGeo,
  ];

  const wheelFrontLeftGeo = buildBbs14WheelAssemblyGeom(spec, -1, true);
  const wheelFrontRightGeo = buildBbs14WheelAssemblyGeom(spec, 1, true);
  const wheelRearLeftGeo = buildBbs14WheelAssemblyGeom(spec, -1, false);
  const wheelRearRightGeo = buildBbs14WheelAssemblyGeom(spec, 1, false);
  const caliperLeftGeo = buildFixedBrakeCaliperGeom(spec, -1);
  const caliperRightGeo = buildFixedBrakeCaliperGeom(spec, 1);
  disposableGeos.push(
    wheelFrontLeftGeo,
    wheelFrontRightGeo,
    wheelRearLeftGeo,
    wheelRearRightGeo,
    caliperLeftGeo,
    caliperRightGeo
  );

  wheelFrontLeftGeo.computeBoundingBox();
  const tireMinYM = Number((spec.yHub + (wheelFrontLeftGeo.boundingBox?.min.y ?? -spec.Rw)).toFixed(5));

  const wheelDefs: ReadonlyArray<{
    name: string;
    x: number;
    z: number;
    isFront: boolean;
    wheelGeo: THREE.BufferGeometry;
    caliperGeo: THREE.BufferGeometry | null;
  }> = [
    { name: 'FL', x: -spec.TrF * 0.5, z: arch.zFrontAxle, isFront: true, wheelGeo: wheelFrontLeftGeo, caliperGeo: caliperLeftGeo },
    { name: 'FR', x: spec.TrF * 0.5, z: arch.zFrontAxle, isFront: true, wheelGeo: wheelFrontRightGeo, caliperGeo: caliperRightGeo },
    { name: 'RL', x: -spec.TrR * 0.5, z: arch.zRearAxle, isFront: false, wheelGeo: wheelRearLeftGeo, caliperGeo: null },
    { name: 'RR', x: spec.TrR * 0.5, z: arch.zRearAxle, isFront: false, wheelGeo: wheelRearRightGeo, caliperGeo: null },
  ];

  for (let i = 0; i < wheelDefs.length; i++) {
    const wd = wheelDefs[i];
    const hubGroup = new THREE.Group();
    hubGroup.name = `cadWheelHub_${wd.name}`;
    hubGroup.position.set(wd.x, spec.yHub, wd.z);

    const spinPivot = new THREE.Group();
    spinPivot.name = `cadWheelSpin_${wd.name}`;
    const wheelMesh = new THREE.Mesh(wd.wheelGeo, wheelAssemblyMat);
    wheelMesh.name = `cadWheelMesh_${wd.name}`;
    spinPivot.add(wheelMesh);

    if (wd.isFront) {
      const steerPivot = new THREE.Group();
      steerPivot.name = `cadWheelSteer_${wd.name}`;
      if (wd.caliperGeo) {
        const caliperMesh = new THREE.Mesh(wd.caliperGeo, caliperMat);
        caliperMesh.name = `cadBrakeCaliper_${wd.name}`;
        steerPivot.add(caliperMesh);
        frontCalipers.push(caliperMesh);
      }
      steerPivot.add(spinPivot);
      hubGroup.add(steerPivot);
      frontSteerPivots.push(steerPivot);
    } else {
      hubGroup.add(spinPivot);
    }

    wheelSpinPivots.push(spinPivot);
    wheelsGroup.add(hubGroup);
    wheelFootprints.push({ x: wd.x, z: wd.z, width: spec.Wt, radius: spec.Rw });
  }

  let drawCallCount = 0;
  let totalTriangles = 0;
  const countSubtree = (root: THREE.Object3D) => {
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        drawCallCount++;
        const g = obj.geometry;
        totalTriangles += g.index ? g.index.count / 3 : g.getAttribute('position').count / 3;
      }
    });
  };
  countSubtree(bodyGroup);
  countSubtree(wheelsGroup);

  const hoodAngleDeg = Number(
    THREE.MathUtils.radToDeg(Math.atan2(yBelt - yNoseTop, sNose - sCowl)).toFixed(2)
  );
  const windshieldAngleDeg = Number(
    THREE.MathUtils.radToDeg(Math.atan2(yRoofEdge - yBelt, sCowl - sRoofFront)).toFixed(2)
  );
  const rearGlassAngleDeg = Number(
    THREE.MathUtils.radToDeg(
      Math.atan2(1.298 - 0.805, Math.abs(sHatchGlassEnd - (sRoofRear - 0.015)))
    ).toFixed(2)
  );
  const roofFlatDeltaYM = Number(
    Math.abs(evalRoofAtS(sRoofFront).yCenter - evalRoofAtS(sRoofMid).yCenter).toFixed(4)
  );
  const rearStepLenM = Number(Math.abs(sRearPanel - sHatchGlassEnd).toFixed(3));

  const disposableMats: THREE.Material[] = [
    paintMaterial,
    saiaAndTrimMaterial,
    interiorMaterial,
    glassMaterial,
    frontLightMat,
    rearLightMat,
    wheelAssemblyMat,
    caliperMat,
    groundShadowMat,
    groundLightMat,
    headlightConesMat,
  ];

  const damageRig: CadDamageRig = {
    zones: ['chassisCore', 'frontBumper', 'rearBumper', 'hood', 'roof', 'leftSide', 'rightSide'],
    restPositionsByMesh,
    zoneVertexCounts,
    archLockedVertexCount,
  };

  const metrics: CadCarBuildMetrics = {
    roofWidthRatio: Number(((halfWTop * 2) / W).toFixed(4)),
    archRadiusM: arch.archRadiusM,
    archCenterYM: arch.archCenterY,
    frontAxleZ: arch.zFrontAxle,
    rearAxleZ: arch.zRearAxle,
    drawCallCount,
    totalTriangles: Math.round(totalTriangles),
    bodyZStationCount: zStations.length,
    bodyCrossSectionPointsPerSide: BODY_SECTION_POINTS_PER_SIDE,
    minArchClearanceSteer28M: Number(arch.minArchClearanceSteer28M.toFixed(4)),
    tireMinYM,
    roofRearS: sRoofRear,
    roofFrontS: sRoofFront,
    roofFlatDeltaYM,
    yNoseTopM: yNoseTop,
    hoodAngleDeg,
    windshieldAngleDeg,
    rearGlassAngleDeg,
    rearStepLenM,
    rearQuarterTipS: sRearQuarterTip,
    quarterMullionS: sQuarterMullion,
    interiorTriangles,
    outerOpticsLensesCount,
    hasPanelGapNormalMap: true,
    hasFlutedOpticsNormalMap: true,
    hasWheelBumpMap: true,
  };

  const taillightAnchors: [THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(-0.53, 0.61, zRearPanel + 0.042),
    new THREE.Vector3(0.53, 0.61, zRearPanel + 0.042),
  ];

  const exhaustAnchors: THREE.Vector3[] = [
    new THREE.Vector3(-0.500, 0.195, zRear + 0.020),
    new THREE.Vector3(-0.418, 0.195, zRear + 0.020),
  ];

  let reverseWasActive = false;

  return {
    spec,
    bodyGroup,
    wheelsGroup,
    groundShadowMesh,
    groundShadowMat,
    frontSteerPivots,
    wheelSpinPivots,
    frontCalipers,
    wheelRadius: spec.Rw,
    rearHalfTrack: spec.TrR * 0.5,
    rearAxleZ: arch.zRearAxle,
    wheelFootprints: [
      wheelFootprints[0],
      wheelFootprints[1],
      wheelFootprints[2],
      wheelFootprints[3],
    ],
    bounds: {
      width: W,
      height: H,
      length: L,
      minZ: zFront,
      maxZ: zRear,
    },
    frontLightMat,
    rearLightMat,
    reverseLightMat,
    taillightEmissiveMats: [rearLightMat],
    taillightMats: [],
    taillightAnchors,
    exhaustAnchors,
    paintMaterial,
    groundLightMesh,
    headlightConesMesh,
    damageRig,
    metrics,
    setReverseLightActive(active: boolean) {
      if (active === reverseWasActive) return;
      reverseWasActive = active;
      rearLightMat.emissive.setHex(active ? 0xffe4d6 : 0xff2030);
    },
    setLightingState(brakeIntensity: number, isShowroom: boolean) {
      const b = THREE.MathUtils.clamp(brakeIntensity, 0, 1);
      groundLightMat.uniforms.uBrakeGlow.value = 0.22 + b * 0.43; // [0.22..0.65]
      groundLightMat.uniforms.uFrontGain.value = isShowroom ? 0.30 : 0.85;
      headlightConesMat.uniforms.uBeamOpacity.value = isShowroom ? 0.045 : 0.11;
    },
    dispose() {
      if (bodyGroup.parent) bodyGroup.parent.remove(bodyGroup);
      if (wheelsGroup.parent) wheelsGroup.parent.remove(wheelsGroup);
      bodyGroup.clear();
      wheelsGroup.clear();
      for (let i = 0; i < disposableGeos.length; i++) {
        disposableGeos[i].dispose();
      }
      for (let i = 0; i < disposableMats.length; i++) {
        disposableMats[i].dispose();
      }
      texBundle.dispose();
    },
  };
}

