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

  // --- 0A. 1024x1024 Clean Metallic Clearcoat Atlas (S2-C.04):
  //     Fendas reais físicas de 8-10 mm sobre núcleo escuro (#080a0e) substituem linhas pretas pintadas!
  //     Apenas variação sutil de micro-casca de laranja / brilho estampado + AO suave de base e soleira.
  const [pAlbC, pAlbCtx] = makeCanvas(512, 512);
  const [pRghC, pRghCtx] = makeCanvas(512, 512);
  const [pNrmC, pNrmCtx] = makeCanvas(512, 512);
  if (pAlbCtx && pRghCtx && pNrmCtx) {
    pAlbCtx.fillStyle = '#ffffff';
    pAlbCtx.fillRect(0, 0, 512, 512);
    // Gradiente AO sutil apenas nas extremidades verticais de cada painel (v=0..1 -> sombra de soleira discreta)
    const aoLow = pAlbCtx.createLinearGradient(0, 512, 0, 448);
    aoLow.addColorStop(0.0, 'rgba(30,6,8,0.22)');
    aoLow.addColorStop(1.0, 'rgba(255,255,255,0)');
    pAlbCtx.fillStyle = aoLow;
    pAlbCtx.fillRect(0, 448, 512, 64);

    // Roughness base 0.165 (rgb 42) — >= 0.092 com margem! Leve micro-variação estampada
    pRghCtx.fillStyle = 'rgb(42,42,42)';
    pRghCtx.fillRect(0, 0, 512, 512);
    pNrmCtx.fillStyle = 'rgb(128,128,255)';
    pNrmCtx.fillRect(0, 0, 512, 512);
    // Micro-textura determinística ultra-sutil de chapa prensada / verniz automotivo
    for (let i = 0; i < 640; i++) {
      const px = (i * 73) % 512;
      const py = (i * 197 + Math.floor(i / 7) * 31) % 512;
      const rr = 38 + ((i * 13) % 10);
      pRghCtx.fillStyle = `rgb(${rr},${rr},${rr})`;
      pRghCtx.fillRect(px, py, 6, 6);
      const nx = 126 + ((i * 5) % 5);
      const ny = 126 + ((i * 11) % 5);
      pNrmCtx.fillStyle = `rgb(${nx},${ny},255)`;
      pNrmCtx.fillRect(px, py, 5, 5);
    }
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
  //     [u: 0.00..0.33] = Grafite Titânio Acetinado S2-C.05 (roughness 0.30, metalness 0.46)
  //     [u: 0.33..0.67] = Preto Acetinado frisos/filete/aerofólio (roughness 0.54, metalness 0.08)
  //     [u: 0.67..1.00] = Núcleo estrutural & caixas de roda (roughness 0.86, metalness 0.00)
  const [stRoughC, stRCtx] = makeCanvas(128, 16);
  const [stMetalC, stMCtx] = makeCanvas(128, 16);
  if (stRCtx && stMCtx) {
    stRCtx.fillStyle = 'rgb(77,77,77)'; // 0.302
    stRCtx.fillRect(0, 0, 43, 16);
    stMCtx.fillStyle = 'rgb(117,117,117)'; // 0.459 — Grafite Titânio Acetinado premium!
    stMCtx.fillRect(0, 0, 43, 16);

    stRCtx.fillStyle = 'rgb(138,138,138)'; // 0.541
    stRCtx.fillRect(43, 0, 43, 16);
    stMCtx.fillStyle = 'rgb(20,20,20)'; // 0.078
    stMCtx.fillRect(43, 0, 43, 16);

    stRCtx.fillStyle = 'rgb(219,219,219)'; // 0.859 — Núcleo estrutural escuro / caixas de roda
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

  // --- D. Vidros Fumê Translúcidos (glassMaterial.opacity=0.52 * canvas alpha 1.0 = 0.52) + Lentes Ópticas Cristalinas (0.52 * 0.44 = 0.23, 0 transmission!):
  const [glC, glCtx] = makeCanvas(128, 32);
  if (glCtx) {
    glCtx.clearRect(0, 0, 128, 32);
    glCtx.fillStyle = 'rgba(7, 13, 22, 1.0)'; // u: 0.00..0.50 -> Vidro fumê #070d16 (opacity final = 0.52!)
    glCtx.fillRect(0, 0, 64, 32);
    glCtx.fillStyle = 'rgba(238, 248, 255, 0.44)'; // u: 0.50..1.00 -> Lente cristalina ótica (opacity final = 0.23!)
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

    // 4 manchas mais densas exatamente sob os 4 pneus largos FLUSH (alpha 0.94)
    const wheelPoints: Array<[number, number]> = [
      [-1.490 * 0.5, zFrontAxle],
      [1.490 * 0.5, zFrontAxle],
      [-1.500 * 0.5, zRearAxle],
      [1.500 * 0.5, zRearAxle],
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
  // Pneu esportivo largo FLUSH nos Box Flares (+4.0 cm): WtVis = 0.215 m (halfW = 0.1075 m)
  const halfW = 0.1075;
  const rRim = 0.186; // Aro BBS esportivo 14.5" em LatheGeometry com perfil baixo justo!
  const rBead = rRim * 0.94;
  const sideBulgeW = halfW * 1.036;

  // 1. Pneu LatheGeometry 20 segs (múltiplo de 4 -> vértice crava EXATO em y = -Rw => yTireMin === 0.00000 m!)
  const tireProfile: THREE.Vector2[] = [
    new THREE.Vector2(rBead, -halfW * 0.86),
    new THREE.Vector2(rRim * 1.015, -halfW * 0.95),
    new THREE.Vector2(rRim + (Rw - rRim) * 0.45, -sideBulgeW),
    new THREE.Vector2(Rw - 0.022, -halfW * 0.96),
    new THREE.Vector2(Rw - 0.006, -halfW * 0.78),
    new THREE.Vector2(Rw, -halfW * 0.28),
    new THREE.Vector2(Rw, halfW * 0.28),
    new THREE.Vector2(Rw - 0.006, halfW * 0.78),
    new THREE.Vector2(Rw - 0.022, halfW * 0.96),
    new THREE.Vector2(rRim + (Rw - rRim) * 0.45, sideBulgeW),
    new THREE.Vector2(rRim * 1.015, halfW * 0.95),
    new THREE.Vector2(rBead, halfW * 0.86),
  ];
  const tireGeo = new THREE.LatheGeometry(tireProfile, 20);
  tireGeo.rotateZ(-Math.PI * 0.5); // eixo de rotação = X
  parts.push(setGeometryUvRect(tireGeo, 0.02, 0.02, 0.42, 0.98));

  // 2. Tala externa polida cromada BBS SUPER FUNDA (depth = 0.072 m — stepped lip & deep dish barrel!)
  const outerRimX = halfW * 0.94;
  const dishX = outerRimX - 0.072; // 72 mm de tala polida profunda esportiva!
  const lipProfile: THREE.Vector2[] = [
    new THREE.Vector2(rRim * 1.012, outerRimX),
    new THREE.Vector2(rRim * 0.968, outerRimX + 0.006),
    new THREE.Vector2(rRim * 0.936, outerRimX - 0.015),
    new THREE.Vector2(rRim * 0.892, dishX + 0.022),
    new THREE.Vector2(rRim * 0.852, dishX),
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
  const meshOuterRing = new THREE.TorusGeometry(rRim * 0.84, 0.0075, 4, 14);
  meshOuterRing.rotateY(Math.PI * 0.5);
  meshOuterRing.translate(sideSign * (dishX + 0.004), 0, 0);
  parts.push(setGeometryUvRect(meshOuterRing, 0.66, 0.40, 0.82, 0.94));

  const centerHub = new THREE.CylinderGeometry(rRim * 0.30, rRim * 0.34, 0.022, 8);
  centerHub.rotateZ(sideSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  centerHub.translate(sideSign * (dishX + 0.011), 0, 0);
  parts.push(setGeometryUvRect(centerHub, 0.66, 0.42, 0.82, 0.94));

  // Porca/calota hexagonal icônica BBS cromada no miolo
  const hexCap = new THREE.CylinderGeometry(rRim * 0.17, rRim * 0.20, 0.018, 6);
  hexCap.rotateZ(sideSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  hexCap.translate(sideSign * (dishX + 0.025), 0, 0);
  parts.push(setGeometryUvRect(hexCap, 0.48, 0.12, 0.60, 0.88));

  // 5. Malha cruzada BBS (8 pares em "Y/V" = 16 raios finos cruzados em 3D!)
  const pairCount = 8;
  const spokeR0 = rRim * 0.26;
  const spokeR1 = rRim * 0.845;
  const spokeLen = spokeR1 - spokeR0;
  const xMesh = sideSign * (dishX + 0.006);
  for (let p = 0; p < pairCount; p++) {
    const baseAng = (p / pairCount) * Math.PI * 2;
    for (const sgn of [-1, 1] as const) {
      const bar = new THREE.CylinderGeometry(0.0056, 0.0066, spokeLen, 4, 1, true);
      bar.translate(0, spokeR0 + spokeLen * 0.5, sgn * 0.018);
      bar.rotateX(baseAng + sgn * 0.21);
      bar.translate(xMesh, 0, 0);
      parts.push(setGeometryUvRect(bar, 0.66, 0.42, 0.82, 0.94));
    }
  }

  // 6. Disco de freio escovado radial (dianteira) ou tambor metálico (traseira)
  const rRotor = isFront ? rRim * 0.77 : rRim * 0.68;
  const rotorThick = isFront ? 0.024 : 0.042;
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
 * Pinça de freio metálica fixa (helper preservado; consolidado fora do carro Hero para respeitar <= 12 draw calls).
 */
function buildFixedBrakeCaliperGeom(spec: CarBlueprintSpec, sideSign: -1 | 1): THREE.BufferGeometry {
  const rRim = 0.184;
  const halfW = spec.Wt * 0.5;
  const calX = sideSign * (halfW * 0.12);
  const parts: THREE.BufferGeometry[] = [
    buildChamferedPrismBounds(calX - 0.026, calX + 0.026, -0.058, 0.058, rRim * 0.45, rRim * 0.80, 0.008),
    buildChamferedPrismBounds(calX - 0.030, calX + 0.030, -0.030, 0.030, rRim * 0.60, rRim * 0.82, 0.006),
  ];
  return mergeGeometriesUint16(parts, false);
}
void buildFixedBrakeCaliperGeom;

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

const VISUAL_TIRE_WIDTH_M = 0.215;
const VISUAL_TRACK_FRONT_M = 1.490; // outer tire x = ±0.8525 m (flush inside ±0.860 m flare!)
const VISUAL_TRACK_REAR_M = 1.500;  // outer tire x = ±0.8575 m (flush inside ±0.860 m flare!)

function computeArchEnvelope(spec: CarBlueprintSpec): ArchEnvelope {
  const zFrontTip = -spec.L * 0.5;
  const zFrontAxle = zFrontTip + spec.FO;
  const zRearAxle = zFrontAxle + spec.WB;
  const zMidWB = (zFrontAxle + zRearAxle) * 0.5;
  const yHub = spec.Rw;
  // Folga esportiva justa de ~3.0–3.2 cm no plano do eixo (R = Rw + 0.032 m = 0.3208 m, centro +0.010 m)
  const archRadiusM = spec.Rw + 0.032;
  const archCenterY = yHub + 0.010;
  const steerRad = THREE.MathUtils.degToRad(spec.telemetry.maxSteerDeg);
  const halfWt = VISUAL_TIRE_WIDTH_M * 0.5;
  const minInnerTireX =
    VISUAL_TRACK_FRONT_M * 0.5 - halfWt * Math.cos(steerRad) - spec.Rw * Math.sin(steerRad);
  const xWellInner = Math.max(0.38, minInnerTireX - 0.045);

  const tireTopZSteered = spec.Rw * Math.cos(steerRad) + halfWt * Math.sin(steerRad);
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
// 6. MOTOR DE MODELAGEM PROCEDURAL S2-C.05 (PATCHES COM DOBRA + SWEEP + CAVITY)
// ============================================================================

export interface BeveledPatchEval {
  pos: THREE.Vector3;
  normal: THREE.Vector3;
}

export interface BeveledPatchOptions {
  readonly bevelRadius?: number; // Raio da dobra arredondada (default 0.004 m)
  readonly returnDepth?: number; // Profundidade do retorno interno (default 0.012 m)
  readonly bevelEdges?: {
    readonly u0?: boolean;
    readonly u1?: boolean;
    readonly v0?: boolean;
    readonly v1?: boolean;
  };
  readonly outwardRef?: readonly [number, number, number];
  readonly uvRect?: readonly [number, number, number, number];
}

export interface SweptStripOptions {
  readonly closed?: boolean;
  readonly closedProfile?: boolean;
  readonly capEnds?: boolean;
  readonly upHint?: readonly [number, number, number];
  readonly uvScaleU?: number;
  readonly uvScaleV?: number;
}

export interface RecessedCavityOptions {
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number; // 0.035..0.050 m
  readonly wallBevel?: number; // Chanfro interno das 4 paredes (default 0.006 m)
  readonly facing: '-z' | '+z' | '-x' | '+x';
  readonly includeBackplate?: boolean;
  readonly lipThickness?: number; // Moldura frontal opcional (0 = sem lip)
}

function orientOutward(geom: THREE.BufferGeometry, expectedDir: Pt3): THREE.BufferGeometry {
  const g = ensureIndexedUint16(geom);
  const pos = g.getAttribute('position');
  const idx = g.index!;
  const ax = expectedDir[0], ay = expectedDir[1], az = expectedDir[2];
  let dotSum = 0;
  const step = Math.max(1, Math.floor(idx.count / 120)) * 3;
  for (let k = 0; k + 2 < idx.count; k += step) {
    const i0 = idx.getX(k), i1 = idx.getX(k + 1), i2 = idx.getX(k + 2);
    const e1x = pos.getX(i1) - pos.getX(i0), e1y = pos.getY(i1) - pos.getY(i0), e1z = pos.getZ(i1) - pos.getZ(i0);
    const e2x = pos.getX(i2) - pos.getX(i0), e2y = pos.getY(i2) - pos.getY(i0), e2z = pos.getZ(i2) - pos.getZ(i0);
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    dotSum += nx * ax + ny * ay + nz * az;
  }
  if (dotSum < 0) {
    const arr = idx.array as Uint16Array;
    for (let k = 0; k + 2 < arr.length; k += 3) {
      const tmp = arr[k + 1];
      arr[k + 1] = arr[k + 2];
      arr[k + 2] = tmp;
    }
    idx.needsUpdate = true;
    g.computeVertexNormals();
  }
  return g;
}

/**
 * 1. buildBeveledPatch(uSegs, vSegs, evalSurface, options)
 * Avalia superfície paramétrica de dupla curvatura (u, v) ∈ [0,1]² e adiciona automaticamente
 * 2 anéis de dobra de estamparia (chanfro curvo raio 4 mm + retorno interno 12 mm ao longo de -normal)
 * nas bordas habilitadas, garantindo especular nítido nas fendas físicas de 7 mm!
 */
export function buildBeveledPatch(
  uSegs: number,
  vSegs: number,
  evalSurface: (u: number, v: number) => BeveledPatchEval,
  options: BeveledPatchOptions = {}
): THREE.BufferGeometry {
  const bevelR = options.bevelRadius ?? 0.004;
  const returnD = options.returnDepth ?? 0.012;
  const edges = options.bevelEdges ?? { u0: true, u1: true, v0: true, v1: true };
  const uvRect = options.uvRect ?? [0, 0, 1, 1];
  const cols = uSegs + 1;
  const rows = vSegs + 1;

  const evalPos: THREE.Vector3[] = new Array(rows * cols);
  const evalNrm: THREE.Vector3[] = new Array(rows * cols);
  const avgN = new THREE.Vector3();

  for (let iv = 0; iv <= vSegs; iv++) {
    const v = iv / vSegs;
    for (let iu = 0; iu <= uSegs; iu++) {
      const u = iu / uSegs;
      const res = evalSurface(u, v);
      const n = res.normal.clone().normalize();
      evalPos[iv * cols + iu] = res.pos.clone();
      evalNrm[iv * cols + iu] = n;
      avgN.add(n);
    }
  }
  if (avgN.lengthSq() < 1e-8) avgN.set(0, 1, 0);
  else avgN.normalize();

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushVert = (p: THREE.Vector3, n: THREE.Vector3, u: number, v: number): number => {
    const id = positions.length / 3;
    positions.push(p.x, p.y, p.z);
    normals.push(n.x, n.y, n.z);
    uvs.push(
      uvRect[0] + u * (uvRect[2] - uvRect[0]),
      uvRect[1] + v * (uvRect[3] - uvRect[1])
    );
    return id;
  };

  for (let iv = 0; iv <= vSegs; iv++) {
    const v = iv / vSegs;
    for (let iu = 0; iu <= uSegs; iu++) {
      const u = iu / uSegs;
      const k = iv * cols + iu;
      pushVert(evalPos[k], evalNrm[k], u, v);
    }
  }

  // Checa orientação CCW da grade principal
  const refDir = options.outwardRef
    ? new THREE.Vector3(options.outwardRef[0], options.outwardRef[1], options.outwardRef[2]).normalize()
    : avgN;
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), triN = new THREE.Vector3();
  let gridDot = 0;
  for (let iv = 0; iv < vSegs; iv++) {
    for (let iu = 0; iu < uSegs; iu++) {
      const a = iv * cols + iu;
      const b = a + 1;
      const c = a + cols;
      e1.subVectors(evalPos[b], evalPos[a]);
      e2.subVectors(evalPos[c], evalPos[a]);
      triN.crossVectors(e1, e2);
      gridDot += triN.dot(refDir);
    }
  }
  const flipGrid = gridDot < 0;

  for (let iv = 0; iv < vSegs; iv++) {
    for (let iu = 0; iu < uSegs; iu++) {
      const a = iv * cols + iu;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      if (!flipGrid) {
        indices.push(a, b, d, a, d, c);
      } else {
        indices.push(a, d, b, a, c, d);
      }
    }
  }

  // Adiciona 2 anéis de dobra de estamparia (chanfro curvo r=4mm + retorno interno 12mm ao longo de -normal)
  const addEdgeFlange = (edgeSamples: Array<{ k: number; innerK: number; u: number; v: number }>) => {
    if (edgeSamples.length < 2) return;
    const baseIds: number[] = [];
    const ring1Ids: number[] = [];
    const ring2Ids: number[] = [];
    const outDirs: THREE.Vector3[] = [];
    const tmpOut = new THREE.Vector3();

    for (let i = 0; i < edgeSamples.length; i++) {
      const s = edgeSamples[i];
      const p0 = evalPos[s.k];
      const pIn = evalPos[s.innerK];
      const n0 = evalNrm[s.k];

      tmpOut.subVectors(p0, pIn);
      // Projeta tangente externa para fora no plano tangente
      const d = tmpOut.dot(n0);
      tmpOut.addScaledVector(n0, -d);
      if (tmpOut.lengthSq() < 1e-8) {
        tmpOut.set(1, 0, 0);
      } else {
        tmpOut.normalize();
      }
      outDirs.push(tmpOut.clone());

      // Anel 0: aresta compartilhada em posição com normal inclinada para evitar vincos falsos
      const nEdge0 = n0.clone().multiplyScalar(0.86).addScaledVector(tmpOut, 0.51).normalize();
      baseIds.push(pushVert(p0, nEdge0, s.u, s.v));

      // Anel 1: chanfro curvo (raio 4 mm) — capta brilho especular agudo na borda do painel!
      const p1 = p0.clone().addScaledVector(tmpOut, bevelR * 0.45).addScaledVector(n0, -bevelR * 0.85);
      const n1 = n0.clone().multiplyScalar(0.38).addScaledVector(tmpOut, 0.925).normalize();
      ring1Ids.push(pushVert(p1, n1, s.u, s.v));

      // Anel 2: retorno interno de 12 mm mergulhando na sombra preta do núcleo!
      const p2 = p0.clone().addScaledVector(tmpOut, bevelR * 0.65).addScaledVector(n0, -returnD);
      const n2 = tmpOut.clone().multiplyScalar(0.96).addScaledVector(n0, -0.28).normalize();
      ring2Ids.push(pushVert(p2, n2, s.u, s.v));
    }

    const pushOrientedQuad = (iA: number, iB: number, iC: number, iD: number, outAvg: THREE.Vector3) => {
      const pA = new THREE.Vector3(positions[iA * 3], positions[iA * 3 + 1], positions[iA * 3 + 2]);
      const pB = new THREE.Vector3(positions[iB * 3], positions[iB * 3 + 1], positions[iB * 3 + 2]);
      const pC = new THREE.Vector3(positions[iC * 3], positions[iC * 3 + 1], positions[iC * 3 + 2]);
      e1.subVectors(pB, pA);
      e2.subVectors(pC, pA);
      triN.crossVectors(e1, e2);
      if (triN.dot(outAvg) >= 0) {
        indices.push(iA, iB, iD, iA, iD, iC);
      } else {
        indices.push(iA, iD, iB, iA, iC, iD);
      }
    };

    for (let i = 0; i < edgeSamples.length - 1; i++) {
      const outAvg = outDirs[i].clone().add(outDirs[i + 1]).normalize();
      pushOrientedQuad(baseIds[i], baseIds[i + 1], ring1Ids[i], ring1Ids[i + 1], outAvg);
      pushOrientedQuad(ring1Ids[i], ring1Ids[i + 1], ring2Ids[i], ring2Ids[i + 1], outAvg);
    }
  };

  if (edges.v0 && vSegs >= 1) {
    const arr = [];
    for (let iu = 0; iu <= uSegs; iu++) {
      arr.push({ k: iu, innerK: cols + iu, u: iu / uSegs, v: 0 });
    }
    addEdgeFlange(arr);
  }
  if (edges.v1 && vSegs >= 1) {
    const arr = [];
    for (let iu = 0; iu <= uSegs; iu++) {
      arr.push({ k: vSegs * cols + iu, innerK: (vSegs - 1) * cols + iu, u: iu / uSegs, v: 1 });
    }
    addEdgeFlange(arr);
  }
  if (edges.u0 && uSegs >= 1) {
    const arr = [];
    for (let iv = 0; iv <= vSegs; iv++) {
      arr.push({ k: iv * cols, innerK: iv * cols + 1, u: 0, v: iv / vSegs });
    }
    addEdgeFlange(arr);
  }
  if (edges.u1 && uSegs >= 1) {
    const arr = [];
    for (let iv = 0; iv <= vSegs; iv++) {
      arr.push({ k: iv * cols + uSegs, innerK: iv * cols + uSegs - 1, u: 1, v: iv / vSegs });
    }
    addEdgeFlange(arr);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(indices), 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * 2. buildSweptStrip(pathPoints, profile2D, options)
 * Varredura 3D com frame paralelo minimizando torção (RMF):
 * perfil 2D [out, up] arrastado ao longo de pathPoints para esculpir alargadores (flares),
 * borrachões esportivos, molduras das janelas, calhas de teto e aerofólio com perfil de asa real.
 */
export function buildSweptStrip(
  pathPoints: readonly THREE.Vector3[],
  profile2D: readonly Pt2[],
  options: SweptStripOptions = {}
): THREE.BufferGeometry {
  const closed = options.closed ?? false;
  const closedProf = options.closedProfile ?? true;
  const capEnds = options.capEnds ?? (!closed && closedProf);
  const nPts = pathPoints.length;
  const nProf = profile2D.length;
  if (nPts < 2 || nProf < 2) {
    throw new Error('[carCadBuilder3d] buildSweptStrip requires >= 2 path points and >= 2 profile points');
  }

  const upHint = options.upHint
    ? new THREE.Vector3(options.upHint[0], options.upHint[1], options.upHint[2]).normalize()
    : new THREE.Vector3(0, 1, 0);

  // Calcula tangentes contínuas
  const tangents: THREE.Vector3[] = new Array(nPts);
  for (let i = 0; i < nPts; i++) {
    const prev = i === 0 ? (closed ? pathPoints[nPts - 1] : pathPoints[0]) : pathPoints[i - 1];
    const next = i === nPts - 1 ? (closed ? pathPoints[0] : pathPoints[nPts - 1]) : pathPoints[i + 1];
    const t = new THREE.Vector3().subVectors(next, prev);
    if (t.lengthSq() < 1e-10) t.set(0, 0, 1);
    tangents[i] = t.normalize();
  }

  // Frame inicial estável (B = direito/externo, N = up)
  const rights: THREE.Vector3[] = new Array(nPts);
  const ups: THREE.Vector3[] = new Array(nPts);
  let r0 = new THREE.Vector3().crossVectors(tangents[0], upHint);
  if (r0.lengthSq() < 1e-6) {
    r0.crossVectors(tangents[0], new THREE.Vector3(1, 0, 0));
  }
  r0.normalize();
  let u0 = new THREE.Vector3().crossVectors(r0, tangents[0]).normalize();
  rights[0] = r0;
  ups[0] = u0;

  // Transporte paralelo sem torção
  for (let i = 1; i < nPts; i++) {
    const tPrev = tangents[i - 1];
    const tCur = tangents[i];
    const q = new THREE.Quaternion().setFromUnitVectors(tPrev, tCur);
    const ri = rights[i - 1].clone().applyQuaternion(q);
    // Re-ortogonaliza
    ri.addScaledVector(tCur, -ri.dot(tCur));
    if (ri.lengthSq() < 1e-8) ri.copy(rights[i - 1]);
    ri.normalize();
    const ui = new THREE.Vector3().crossVectors(ri, tCur).normalize();
    rights[i] = ri;
    ups[i] = ui;
  }

  // Centroide do perfil 2D para validar winding outward CCW
  let cxP = 0, cyP = 0;
  for (let j = 0; j < nProf; j++) {
    cxP += profile2D[j][0];
    cyP += profile2D[j][1];
  }
  cxP /= nProf;
  cyP /= nProf;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const uvSU = options.uvScaleU ?? 1;
  const uvSV = options.uvScaleV ?? 1;

  // Acumula comprimento de arco para UV contínuo
  const arcLen: number[] = [0];
  for (let i = 1; i < nPts; i++) {
    arcLen.push(arcLen[i - 1] + pathPoints[i].distanceTo(pathPoints[i - 1]));
  }

  const pCols = closedProf ? nProf + 1 : nProf;
  for (let i = 0; i < nPts; i++) {
    const P = pathPoints[i];
    const R = rights[i];
    const U = ups[i];
    const uCoord = arcLen[i] * uvSU;
    for (let j = 0; j < pCols; j++) {
      const pf = profile2D[j % nProf];
      const wx = P.x + R.x * pf[0] + U.x * pf[1];
      const wy = P.y + R.y * pf[0] + U.y * pf[1];
      const wz = P.z + R.z * pf[0] + U.z * pf[1];
      positions.push(wx, wy, wz);
      uvs.push(uCoord, (j / Math.max(1, nProf)) * uvSV);
    }
  }

  // Checa se a parametrização do perfil gera triângulos outward
  const segCount = closed ? nPts : nPts - 1;
  const profSegs = closedProf ? nProf : nProf - 1;
  let windDot = 0;
  if (closedProf && nProf >= 3) {
    const P0 = pathPoints[0], R0 = rights[0], U0 = ups[0];
    const cWorld = new THREE.Vector3(
      P0.x + R0.x * cxP + U0.x * cyP,
      P0.y + R0.y * cxP + U0.y * cyP,
      P0.z + R0.z * cxP + U0.z * cyP
    );
    const iA = 0, iB = 1, iC = pCols;
    const vA = new THREE.Vector3(positions[iA * 3], positions[iA * 3 + 1], positions[iA * 3 + 2]);
    const vB = new THREE.Vector3(positions[iB * 3], positions[iB * 3 + 1], positions[iB * 3 + 2]);
    const vC = new THREE.Vector3(positions[iC * 3], positions[iC * 3 + 1], positions[iC * 3 + 2]);
    const triN = new THREE.Vector3().subVectors(vB, vA).cross(new THREE.Vector3().subVectors(vC, vA));
    const out = vA.clone().sub(cWorld);
    windDot = triN.dot(out);
  }
  const flipW = windDot < 0;

  for (let i = 0; i < segCount; i++) {
    const iNext = (i + 1) % nPts;
    for (let j = 0; j < profSegs; j++) {
      const a = i * pCols + j;
      const b = i * pCols + j + 1;
      const c = iNext * pCols + j;
      const d = iNext * pCols + j + 1;
      if (!flipW) {
        indices.push(a, b, d, a, d, c);
      } else {
        indices.push(a, d, b, a, c, d);
      }
    }
  }

  // Tampas finais orientadas para fora
  if (capEnds) {
    const addCap = (ringIdx: number, outSign: -1 | 1) => {
      const P = pathPoints[ringIdx];
      const R = rights[ringIdx];
      const U = ups[ringIdx];
      const cId = positions.length / 3;
      positions.push(
        P.x + R.x * cxP + U.x * cyP,
        P.y + R.y * cxP + U.y * cyP,
        P.z + R.z * cxP + U.z * cyP
      );
      uvs.push(0.5, 0.5);
      const tOut = tangents[ringIdx].clone().multiplyScalar(outSign);
      for (let j = 0; j < nProf; j++) {
        const i0 = ringIdx * pCols + j;
        const i1 = ringIdx * pCols + ((j + 1) % nProf);
        const vC = new THREE.Vector3(positions[cId * 3], positions[cId * 3 + 1], positions[cId * 3 + 2]);
        const v0 = new THREE.Vector3(positions[i0 * 3], positions[i0 * 3 + 1], positions[i0 * 3 + 2]);
        const v1 = new THREE.Vector3(positions[i1 * 3], positions[i1 * 3 + 1], positions[i1 * 3 + 2]);
        const n = new THREE.Vector3().subVectors(v0, vC).cross(new THREE.Vector3().subVectors(v1, vC));
        if (n.dot(tOut) >= 0) indices.push(cId, i0, i1);
        else indices.push(cId, i1, i0);
      }
    };
    addCap(0, -1);
    addCap(nPts - 1, 1);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(indices), 1));
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * 3. buildRecessedCavity(opts)
 * Constrói cavidade recortada aberta para fora com 4 paredes chanfradas entrando -3.5 a -5.0 cm
 * + fundo sólido real + moldura opcional. Fim dos adesivos chapados!
 */
export function buildRecessedCavity(opts: RecessedCavityOptions): THREE.BufferGeometry {
  const hw = opts.width * 0.5;
  const hh = opts.height * 0.5;
  const d = opts.depth;
  const bev = Math.min(opts.wallBevel ?? 0.006, hw * 0.25, hh * 0.25);
  const lip = opts.lipThickness ?? 0;

  // Constrói no referencial local (+Z = saída/frente aberta da cavidade, -Z = fundo recuado)
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const addQuad = (a: Pt3, b: Pt3, c: Pt3, dd: Pt3, outRef: Pt3) => {
    const base = positions.length / 3;
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], dd[0], dd[1], dd[2]);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    if (nx * outRef[0] + ny * outRef[1] + nz * outRef[2] >= 0) {
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    } else {
      indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  };

  // Abertura frontal (z=0) -> anel chanfrado (z=-bev*0.8) -> fundo (z=-d)
  const o0: Pt3 = [-hw, -hh, 0], o1: Pt3 = [hw, -hh, 0], o2: Pt3 = [hw, hh, 0], o3: Pt3 = [-hw, hh, 0];
  const m0: Pt3 = [-hw + bev, -hh + bev, -d], m1: Pt3 = [hw - bev, -hh + bev, -d];
  const m2: Pt3 = [hw - bev, hh - bev, -d], m3: Pt3 = [-hw + bev, hh - bev, -d];

  // 4 paredes internas chanfradas apontando para o centro da cavidade
  addQuad(o0, o1, m1, m0, [0, 1, 0.2]);   // parede inferior olha para cima
  addQuad(o1, o2, m2, m1, [-1, 0, 0.2]);  // parede direita olha para esquerda
  addQuad(o2, o3, m3, m2, [0, -1, 0.2]);  // parede superior olha para baixo
  addQuad(o3, o0, m0, m3, [1, 0, 0.2]);   // parede esquerda olha para direita

  // Fundo sólido real
  if (opts.includeBackplate !== false) {
    addQuad(m0, m1, m2, m3, [0, 0, 1]);
  }

  // Moldura/lip frontal chanfrado opcional (em z=0..+lip*0.4)
  if (lip > 0) {
    const l0: Pt3 = [-hw - lip, -hh - lip, 0], l1: Pt3 = [hw + lip, -hh - lip, 0];
    const l2: Pt3 = [hw + lip, hh + lip, 0], l3: Pt3 = [-hw - lip, hh + lip, 0];
    addQuad(l0, l1, o1, o0, [0, 0, 1]);
    addQuad(l1, l2, o2, o1, [0, 0, 1]);
    addQuad(l2, l3, o3, o2, [0, 0, 1]);
    addQuad(l3, l0, o0, o3, [0, 0, 1]);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(indices), 1));
  g.computeVertexNormals();

  // Orienta para a face pedida e posiciona
  if (opts.facing === '-z') g.rotateY(Math.PI);
  else if (opts.facing === '+x') g.rotateY(Math.PI * 0.5);
  else if (opts.facing === '-x') g.rotateY(-Math.PI * 0.5);
  g.translate(opts.cx, opts.cy, opts.cz);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

// ============================================================================
// 7. CONSTRUTOR DEFINITIVO #1 VW GOL GTI 1993 — S2-C.05 (12 DRAW CALLS EXACT!)
// ============================================================================

export function buildCadCar3D(
  spec: CarBlueprintSpec = CAR_BLUEPRINTS_BR.gol_gti_1993,
  options: CadCarBuildOptions = {}
): CadCarRig3D {
  const colorIdx = THREE.MathUtils.clamp(options.colorIndex ?? 0, 0, spec.colors.length - 1);
  // Slot 0 = Vermelho Colorado autêntico (#B21E24)
  const golHeroPalette = [0xb21e24, 0xe5c100, 0x5f666d] as const;
  const paintHex =
    spec.id === 'gol_gti_1993'
      ? golHeroPalette[colorIdx]
      : new THREE.Color(spec.colors[colorIdx].hex).getHex();

  // Paleta S2-C.05: Vermelho Colorado + Grafite Titânio Acetinado (#646d7a) + Núcleo #07090d
  const coreDarkHex = 0x07090d;     // Núcleo estrutural recuado -16 mm atrás das fendas de 7 mm
  const skirtTitanHex = 0x646d7a;   // Grafite Titânio Acetinado (roughness 0.30, metalness 0.46)
  const beltMoldingHex = 0x14171c;  // Borrachão/friso preto fosco contínuo
  const gtiPinstripeHex = 0xc82026; // Filete vermelho GTI em relevo (0.010 m)
  const windowTrimHex = 0x111419;   // Molduras pretas das janelas em buildSweptStrip
  const wingHex = 0x15181e;         // Aerofólio com perfil de asa real
  const wheelWellHex = 0x06080b;    // Caixas de roda internas 100% fechadas

  const arch = computeArchEnvelope(spec);
  const L = spec.L; // 3.849 m
  const halfWDoor = 0.820;   // W_door = 1.640 m
  const halfWFlares = 0.860; // W_flares = 1.720 m (+4.0 cm de musculatura real!)
  const W_FLARES = halfWFlares * 2;
  const yRoofEdge = 1.245;   // S2-C.06: rebaixado -4.5 cm para proporção esportiva real!
  const yRoofCenter = 1.272; // +2.7 cm coroamento transversal convexo (<= 5 mm longitudinal!)
  const H_ROOF = yRoofCenter;
  const halfWRoof = 0.615;   // Tumblehome real = 0.615 / 0.820 = 0.750 (ancorado em P1/P2!)
  const zFront = -L * 0.5;
  const zRear = L * 0.5;
  const sillY = 0.135;
  const sToZ = (s: number): number => arch.zMidWB - s;

  // Referencial longitudinal s centrado no entre-eixos (concêntrico aos cubos reais ±1.179 m)
  const sFrontAxle = arch.zMidWB - arch.zFrontAxle; // +1.179 m
  const sRearAxle = arch.zMidWB - arch.zRearAxle;   // -1.179 m
  const sFrontBumper = 1.970;
  const sNose = 1.880;
  const sHoodFront = 1.870;
  const sHoodRear = 0.760;
  const sCowl = 0.755;
  const sFenderRear = 0.737;  // fenda física REAL de 7 mm antes da porta (0.730)!
  const sDoorFront = 0.730;
  const sDoorRear = -0.250;
  const sQuarterStart = -0.257; // fenda física REAL de 7 mm atrás da porta (-0.250)!
  const sQuarterEnd = -1.773;   // fenda física REAL de 7 mm antes da tampa (-1.780)!
  const sRoofFront = 0.320;
  const sRoofMid = -0.380;
  const sRoofRear = -1.080;     // comprimento do teto = 1.400 m!
  const sHatchGlassEnd = -1.680;
  const sRearPanel = -1.780;
  const sRearBumper = -1.860;

  const yMoldingBot = 0.445;
  const yMoldingTop = 0.472;
  const yNoseTop = 0.755;
  const zNose = sToZ(sNose);
  const zCowl = sToZ(sCowl);
  const zRearPanel = sToZ(sRearPanel);

  // Linha de cintura com rake esportivo sutil: 0.840 m frente -> 0.865 m traseira
  const evalBeltY = (s: number): number => {
    if (s >= sCowl) {
      const t = THREE.MathUtils.clamp((s - sCowl) / (sNose - sCowl), 0, 1);
      return THREE.MathUtils.lerp(0.840, yNoseTop, t);
    }
    const t = THREE.MathUtils.clamp((sCowl - s) / (sCowl - sRearPanel), 0, 1);
    return THREE.MathUtils.lerp(0.840, 0.865, t);
  };

  // Seção transversal curva da lateral (PROIBIDO parede vertical plana!)
  // t ∈ [0,1] de yMoldingTop (0.472) até yBelt(s)
  const evalSideX = (s: number, y: number): number => {
    const yBelt = evalBeltY(s);
    const t = THREE.MathUtils.clamp((y - yMoldingTop) / Math.max(0.05, yBelt - yMoldingTop), 0, 1);
    // Leve afinamento nas pontas dianteira/traseira para aspecto esculpido
    let baseW = halfWDoor;
    if (s > 1.55) baseW -= smoothstep(1.55, sNose, s) * 0.045;
    else if (s < -1.52) baseW -= smoothstep(-1.52, sRearPanel, s) * 0.038;

    // Barriga convexa suave (+1.6 cm) em y = 0.47 -> 0.77 m
    const belly = Math.sin(THREE.MathUtils.clamp(t / 0.78, 0, 1) * Math.PI) * 0.016;
    // Vinco de ombro estampado (+1.5 cm) em y = 0.78 -> 0.84 m dobrando em chanfro luminoso
    const crease = Math.exp(-Math.pow((t - 0.82) / 0.085, 2)) * 0.015;
    // Leve recolhimento superior na linha de cintura (tumblehome inicia suave)
    const topTuck = smoothstep(0.82, 1.0, t) * 0.024;
    return baseW + belly + crease - topTuck;
  };

  // Avalia normal analítica da lateral curva por diferenças finitas
  const evalSideSurface = (s: number, y: number, side: -1 | 1): BeveledPatchEval => {
    const epsS = 0.008, epsY = 0.008;
    const x0 = evalSideX(s, y);
    const dxds = (evalSideX(s + epsS, y) - evalSideX(s - epsS, y)) / (2 * epsS);
    const dxdy = (evalSideX(s, y + epsY) - evalSideX(s, y - epsY)) / (2 * epsY);
    const z0 = sToZ(s);
    // z = zMid - s => dz/ds = -1 => dP/ds = (side*dxds, 0, -1), dP/dy = (side*dxdy, 1, 0)
    const n = new THREE.Vector3(side, -side * dxdy, dxds).normalize();
    return { pos: new THREE.Vector3(side * x0, y, z0), normal: n };
  };

  // Capô independente: coroamento transversal +2.2 cm, 2 vincos longitudinais +1.4 cm em x=±0.39 m, borda boleada r=3.2 cm
  const evalHoodSurface = (u: number, v: number): BeveledPatchEval => {
    const calc = (uu: number, vv: number): THREE.Vector3 => {
      const s = THREE.MathUtils.lerp(sHoodRear, sHoodFront, vv);
      const x = THREE.MathUtils.lerp(-0.71, 0.71, uu);
      const ax = Math.abs(x);
      // Base inclinada limpa da churrasqueira (0.838) até a testa (0.755)
      let y = THREE.MathUtils.lerp(0.838, yNoseTop + 0.006, vv);
      // Coroamento transversal suave (+2.2 cm no centro)
      y += (1 - Math.pow(ax / 0.71, 2)) * 0.022;
      // 2 vincos longitudinais esculpidos em relevo (x = ±0.39 m, +1.4 cm com flancos suaves)
      const ridgeDist = Math.abs(ax - 0.39);
      const ridgeMask = Math.exp(-Math.pow(ridgeDist / 0.095, 2)) * smoothstep(0.02, 0.14, vv) * smoothstep(1.0, 0.86, vv);
      y += ridgeMask * 0.014;
      // Borda dianteira boleada (r = 3.2 cm)
      const frontDrop = smoothstep(0.90, 1.0, vv);
      y -= frontDrop * frontDrop * 0.032;
      return new THREE.Vector3(x, y, sToZ(s));
    };
    const p = calc(u, v);
    const e = 0.005;
    const pu = calc(Math.min(1, u + e), v).sub(calc(Math.max(0, u - e), v));
    const pv = calc(u, Math.min(1, v + e)).sub(calc(u, Math.max(0, v - e)));
    const n = new THREE.Vector3().crossVectors(pv, pu).normalize();
    if (n.y < 0) n.negate();
    return { pos: p, normal: n };
  };

  // Teto com dupla curvatura sutil (+2.7 cm transversal, +0.4 cm longitudinal <= 5 mm!)
  // Âncoras compartilhadas exatas com P1 (±0.615, 1.245, sRoofFront) e P2 (±0.610, 1.242, sRoofRear)
  const evalRoofSurface = (u: number, v: number): BeveledPatchEval => {
    const calc = (uu: number, vv: number): THREE.Vector3 => {
      const s = THREE.MathUtils.lerp(sRoofFront, sRoofRear, vv);
      const tX = uu * 2 - 1;
      const halfW = THREE.MathUtils.lerp(0.615, 0.610, vv);
      const x = tX * halfW;
      const crownX = (1 - tX * tX) * 0.027;
      const crownZ = Math.sin(vv * Math.PI) * 0.004;
      const yBase = THREE.MathUtils.lerp(1.245, 1.242, vv);
      const y = yBase + crownX + crownZ;
      return new THREE.Vector3(x, y, sToZ(s));
    };
    const p = calc(u, v);
    const e = 0.008;
    const pu = calc(Math.min(1, u + e), v).sub(calc(Math.max(0, u - e), v));
    const pv = calc(u, Math.min(1, v + e)).sub(calc(u, Math.max(0, v - e)));
    const n = new THREE.Vector3().crossVectors(pv, pu).normalize();
    if (n.y < 0) n.negate();
    return { pos: p, normal: n };
  };

  // Estufa: posição das bordas da cabine alinhada exatamente às âncoras P1/P2
  const evalRoofEdgeAtS = (s: number): { yEdge: number; halfW: number } => {
    const vv = THREE.MathUtils.clamp((sRoofFront - s) / (sRoofFront - sRoofRear), 0, 1);
    return {
      yEdge: THREE.MathUtils.lerp(1.245, 1.242, vv) + Math.sin(vv * Math.PI) * 0.004,
      halfW: THREE.MathUtils.lerp(0.615, 0.610, vv),
    };
  };

  // ---- Shadow bounds & texturas procedurais ----
  const shadowW = W_FLARES + 0.48;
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
  const paintMaterial = applyCarWorldLightmapBath(
    new THREE.MeshPhysicalMaterial({
      color: paintHex,
      map: texBundle.paintAlbedoMap,
      roughnessMap: texBundle.paintRoughMap,
      normalMap: texBundle.paintNormalMap,
      normalScale: new THREE.Vector2(0.16, 0.16),
      roughness: 1.0, // [0.15..0.19] >= 0.092
      metalness: 0.36,
      clearcoat: 1.0,
      clearcoatRoughness: 0.095,
      envMapIntensity: 1.78,
      side: THREE.FrontSide,
    }),
    'cad_car_paint_gti93_s2c05',
    0.20,
    0.52,
    0.28,
    0.28,
    true
  );

  const saiaAndTrimMaterial = applyCarWorldLightmapBath(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughnessMap: texBundle.saiaTrimRoughMap,
      metalnessMap: texBundle.saiaTrimMetalMap,
      roughness: 1.0, // [0.30..0.86] >= 0.092
      metalness: 1.0, // [0.00..0.46] Grafite Titânio Acetinado!
      envMapIntensity: 1.28,
      side: THREE.FrontSide,
    }),
    'cad_car_saia_trim_gti93_s2c05',
    0.24,
    0.28,
    0.12,
    0.04
  );

  // Vidros fumê translúcidos: opacity = 0.52 EXATO, depthWrite = false, ZERO transmission!
  const glassMaterial = applyGlassSpecularAA(
    new THREE.MeshStandardMaterial({
      map: texBundle.glassLensTex,
      normalMap: texBundle.opticsFlutedNormalMap,
      normalScale: new THREE.Vector2(0.42, 0.30),
      color: 0xffffff,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      roughness: 0.095,
      metalness: 0.22,
      envMapIntensity: 2.10,
      side: THREE.FrontSide,
    }),
    'cad_glass_fluted_spec_aa_s2c05'
  );

  const frontLightMat = new THREE.MeshStandardMaterial({
    map: texBundle.frontOpticsBadgesMap,
    emissiveMap: texBundle.frontOpticsBadgesEmissiveMap,
    roughnessMap: texBundle.frontOpticsBadgesRoughMap,
    metalnessMap: texBundle.frontOpticsBadgesMetalMap,
    color: 0xffffff,
    emissive: 0xffe6ba,
    emissiveIntensity: 1.45,
    roughness: 1.0, // [0.14..0.92] >= 0.092
    metalness: 1.0,
    envMapIntensity: 1.72,
    side: THREE.FrontSide,
  });

  const rearLightMat = new THREE.MeshStandardMaterial({
    map: texBundle.rearOpticsMap,
    emissiveMap: texBundle.rearOpticsEmissiveMap,
    color: 0xffffff,
    emissive: 0xff1e2c,
    emissiveIntensity: 2.35,
    roughness: 0.14,
    metalness: 0.18,
    envMapIntensity: 1.25,
    side: THREE.FrontSide,
  });
  const reverseLightMat = rearLightMat;

  const wheelAssemblyMat = applyCarWorldLightmapBath(
    new THREE.MeshStandardMaterial({
      map: texBundle.wheelMap,
      roughnessMap: texBundle.wheelRoughMap,
      metalnessMap: texBundle.wheelMetalMap,
      bumpMap: texBundle.wheelBumpMap,
      bumpScale: 0.008,
      color: 0xffffff,
      roughness: 1.0, // [0.14..0.78] >= 0.092
      metalness: 1.0,
      envMapIntensity: 1.52,
      side: THREE.FrontSide,
    }),
    'cad_car_wheel_bbs14_s2c05',
    0.22,
    0.34,
    0.22,
    0.24
  );

  // Acumuladores por material -> consolidação em EXATAMENTE 12 DRAW CALLS!
  const paintParts: THREE.BufferGeometry[] = [];
  const saiaTrimParts: THREE.BufferGeometry[] = [];
  const glassParts: THREE.BufferGeometry[] = [];
  const frontOpticsParts: THREE.BufferGeometry[] = [];
  const rearOpticsParts: THREE.BufferGeometry[] = [];
  let interiorTriangles = 0;

  const addInterior = (g: THREE.BufferGeometry, hex: number, band: 'satin' | 'matte' = 'matte') => {
    const t = g.index ? Math.round(g.index.count / 3) : Math.round(g.getAttribute('position').count / 3);
    interiorTriangles += t;
    saiaTrimParts.push(tagSaiaTrimPart(g, hex, band));
  };
  const glassPart = (g: THREE.BufferGeometry, u0: number, v0: number, u1: number, v1: number) => {
    glassParts.push(setGeometryUvRect(g, u0, v0, u1, v1));
  };

  // ==========================================================================
  // 7A. NÚCLEO ESTRUTURAL ESCURO (#07090d, -16 mm atrás das fendas físicas de 7 mm!)
  // ==========================================================================
  // Assoalho preto fechado
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.72, 0.72, sillY, 0.23, zNose + 0.09, zRearPanel - 0.06, 0.016),
      coreDarkHex,
      'matte'
    )
  );
  // Batentes internos escuros atrás das fendas das portas / para-lamas (-16 mm)
  for (const side of [-1, 1] as const) {
    const xC = side * (halfWDoor - 0.045);
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(xC - side * 0.04, xC + side * 0.012),
          Math.max(xC - side * 0.04, xC + side * 0.012),
          yMoldingBot - 0.01,
          0.835,
          sToZ(sFenderRear + 0.06),
          sToZ(sQuarterEnd + 0.05),
          0.008
        ),
        coreDarkHex,
        'matte'
      )
    );
  }
  // Cofre escuro atrás das fendas do capô + churrasqueira dianteira
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.70, 0.70, 0.45, 0.72, zNose + 0.055, zCowl + 0.03, 0.016),
      coreDarkHex,
      'matte'
    )
  );
  // Fundo estrutural escuro atrás da tampa traseira (recuado -60 mm para deixar a cavidade da placa 100% aberta!)
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.72, 0.72, 0.44, 0.85, zRearPanel - 0.14, zRearPanel - 0.060, 0.012),
      coreDarkHex,
      'matte'
    )
  );
  // Caixas de roda internas 100% fechadas
  for (const zAxle of [arch.zFrontAxle, arch.zRearAxle]) {
    const rTub = arch.archRadiusM + 0.016;
    for (const side of [-1, 1] as const) {
      const tubRows: Pt3[][] = [];
      const segs = 12;
      for (let k = 0; k <= segs; k++) {
        const ang = (k / segs) * Math.PI;
        const zP = zAxle - Math.cos(ang) * rTub;
        const yP = Math.max(sillY, arch.archCenterY + Math.sin(ang) * rTub);
        tubRows.push([
          [side * arch.xWellInner, yP, zP],
          [side * (halfWFlares - 0.025), yP, zP],
        ]);
      }
      saiaTrimParts.push(
        tagSaiaTrimPart(orientOutward(buildOrientedQuadStrip(tubRows, side > 0), [-side, -0.5, 0]), wheelWellHex, 'matte')
      );
      const capGeo = new THREE.CircleGeometry(rTub, 12, 0, Math.PI);
      capGeo.rotateY(side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
      capGeo.translate(side * arch.xWellInner, arch.archCenterY, zAxle);
      saiaTrimParts.push(tagSaiaTrimPart(capGeo, wheelWellHex, 'matte'));
    }
  }

  // ==========================================================================
  // 7B. PAINÉIS INDEPENDENTES DE CHAPA (buildBeveledPatch + buildSweptStrip + buildRecessedCavity)
  // ==========================================================================
  // 1. CAPÔ INDEPENDENTE (fenda física 7 mm em toda volta, vincos +1.4 cm, dobra 12 mm!)
  paintParts.push(
    buildBeveledPatch(14, 10, evalHoodSurface, {
      bevelRadius: 0.004,
      returnDepth: 0.012,
      bevelEdges: { u0: true, u1: true, v0: true, v1: true },
      outwardRef: [0, 1, 0],
    })
  );

  // Churrasqueira / grelha de ventilação do para-brisa entre capô e vidro dianteiro
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.72, 0.72, 0.822, 0.842, sToZ(sHoodRear + 0.005), sToZ(sCowl - 0.06), 0.005),
      coreDarkHex,
      'matte'
    )
  );

  // 2. TETO INDEPENDENTE (dupla curvatura +3.0 cm transversal, +0.6 cm longitudinal)
  paintParts.push(
    buildBeveledPatch(12, 8, evalRoofSurface, {
      bevelRadius: 0.004,
      returnDepth: 0.012,
      bevelEdges: { u0: true, u1: true, v0: true, v1: true },
      outwardRef: [0, 1, 0],
    })
  );

  // Frisos de calha de teto em buildSweptStrip fino + antena curta traseira
  const gutterProf: Pt2[] = [
    [-0.008, -0.004], [0.008, -0.004], [0.010, 0.006], [0.004, 0.011], [-0.006, 0.011], [-0.010, 0.004],
  ];
  for (const side of [-1, 1] as const) {
    const gPts: THREE.Vector3[] = [];
    for (let k = 0; k <= 6; k++) {
      const s = THREE.MathUtils.lerp(sRoofFront - 0.02, sRoofRear + 0.02, k / 6);
      const re = evalRoofEdgeAtS(s);
      gPts.push(new THREE.Vector3(side * (re.halfW - 0.004), re.yEdge + 0.003, sToZ(s)));
    }
    saiaTrimParts.push(tagSaiaTrimPart(buildSweptStrip(gPts, gutterProf), beltMoldingHex, 'satin'));
  }
  const antenna = new THREE.CylinderGeometry(0.0022, 0.0042, 0.24, 5);
  antenna.rotateX(0.45);
  antenna.translate(0, yRoofCenter + 0.10, sToZ(sRoofRear + 0.18));
  saiaTrimParts.push(tagSaiaTrimPart(antenna, windowTrimHex, 'satin'));

  // Helper para alargadores 3D (Box Flares +4.0 cm) via buildSweptStrip com patamar superior 28°!
  const addSweptWheelFlare = (zAxle: number, side: -1 | 1) => {
    const rArch = arch.archRadiusM;
    const flareOut = halfWFlares - halfWDoor; // +0.040 m de musculatura real!
    // Perfil 2D [out, up] com patamar superior inclinado em ~28° para captar luz direta!
    const profUpper: Pt2[] = [
      [-0.012, -0.004],
      [flareOut * 0.82, 0.004],
      [flareOut + 0.018, 0.018],
      [flareOut + 0.014, 0.046],
      [-0.008, 0.072],
      [-0.014, 0.040],
    ];
    const dyCut = Math.max(0, yMoldingTop - arch.archCenterY);
    const angCut = Math.asin(Math.min(0.95, dyCut / rArch));

    // Arco superior VERMELHO estritamente acima do friso (zero corte transversal na roda!)
    const upperPts: THREE.Vector3[] = [];
    const upperSegs = 12;
    for (let k = 0; k <= upperSegs; k++) {
      const ang = THREE.MathUtils.lerp(angCut, Math.PI - angCut, k / upperSegs);
      const zP = zAxle - Math.cos(ang) * rArch;
      const yP = arch.archCenterY + Math.sin(ang) * rArch;
      const sP = arch.zMidWB - zP;
      const xBase = evalSideX(sP, Math.max(yMoldingTop, yP)) - 0.004;
      upperPts.push(new THREE.Vector3(side * xBase, yP, zP));
    }
    if (side > 0) upperPts.reverse();
    paintParts.push(
      buildSweptStrip(upperPts, profUpper, {
        upHint: [0, 1, 0],
        capEnds: true,
      })
    );

    // 2 pernas inferiores em Grafite Titânio Acetinado estritamente abaixo do friso!
    const dyLeg = Math.max(0, yMoldingBot - arch.archCenterY);
    const angLeg = Math.asin(Math.min(0.94, dyLeg / rArch));
    const profLeg: Pt2[] = [
      [-0.010, -0.004],
      [flareOut + 0.008, 0.004],
      [flareOut + 0.008, 0.036],
      [-0.010, 0.040],
    ];
    for (const isFrontLeg of [true, false]) {
      const lPts: THREE.Vector3[] = [];
      for (let k = 0; k <= 3; k++) {
        const ang = isFrontLeg
          ? THREE.MathUtils.lerp(-0.18, angLeg, k / 3)
          : THREE.MathUtils.lerp(Math.PI - angLeg, Math.PI + 0.18, k / 3);
        const zP = zAxle - Math.cos(ang) * rArch;
        const yP = Math.max(sillY + 0.04, arch.archCenterY + Math.sin(ang) * rArch);
        lPts.push(new THREE.Vector3(side * (halfWDoor - 0.006), yP, zP));
      }
      if (side > 0) lPts.reverse();
      saiaTrimParts.push(
        tagSaiaTrimPart(buildSweptStrip(lPts, profLeg, { upHint: [0, 1, 0], capEnds: true }), skirtTitanHex, 'silver')
      );
    }
  };

  // Helper para gerar painel lateral recortado sobre arco circular usando buildBeveledPatch
  const addFenderPatchOverArch = (
    sStart: number,
    sEnd: number,
    zAxle: number,
    side: -1 | 1,
    uSegs: number,
    vSegs: number
  ) => {
    const patch = buildBeveledPatch(
      uSegs,
      vSegs,
      (u, v) => {
        const s = THREE.MathUtils.lerp(sStart, sEnd, u);
        const z = sToZ(s);
        const yTop = evalBeltY(s);
        const yBot = evalArchCutoutY(z, arch, yMoldingTop);
        const y = THREE.MathUtils.lerp(Math.min(yBot, yTop - 0.06), yTop, v);
        return evalSideSurface(s, y, side);
      },
      {
        bevelRadius: 0.004,
        returnDepth: 0.012,
        bevelEdges: { u0: true, u1: true, v0: false, v1: true },
        outwardRef: [side, 0, 0],
      }
    );
    paintParts.push(patch);
    addSweptWheelFlare(zAxle, side);
  };

  // 3. LATERAIS: PARA-LAMAS, PORTAS, MAÇANETAS, RETROVISORES, TAMPA DE COMBUSTÍVEL, SAIA "SAIA E BLUSA"
  for (const side of [-1, 1] as const) {
    // Para-lama dianteiro independente (s = +1.870 -> +0.737 m, recorte circular real!)
    addFenderPatchOverArch(sNose - 0.010, sFenderRear, arch.zFrontAxle, side, 14, 6);
    // Faixa superior do para-lama dianteiro até a fenda física de 7 mm do capô (x = ±0.717 m!)
    paintParts.push(
      buildBeveledPatch(
        10,
        2,
        (u, v) => {
          const s = THREE.MathUtils.lerp(sNose - 0.010, sHoodRear, u);
          const yOuter = evalBeltY(s);
          const xOuter = evalSideX(s, yOuter);
          const xInner = 0.717; // 7 mm exato da borda do capô (0.710)!
          const hoodV = THREE.MathUtils.clamp((s - sHoodRear) / (sHoodFront - sHoodRear), 0, 1);
          const yInner = evalHoodSurface(1, hoodV).pos.y - 0.003;
          const x = THREE.MathUtils.lerp(xInner, xOuter, v);
          const y = THREE.MathUtils.lerp(yInner, yOuter, v);
          return {
            pos: new THREE.Vector3(side * x, y, sToZ(s)),
            normal: new THREE.Vector3(side * 0.25, 0.968, 0).normalize(),
          };
        },
        {
          bevelRadius: 0.003,
          returnDepth: 0.010,
          bevelEdges: { u0: true, u1: true, v0: true, v1: false },
          outwardRef: [0, 1, 0],
        }
      )
    );

    // Porta independente (s = +0.730 -> -0.250 m, fenda física REAL de 7 mm frente/trás/base!)
    paintParts.push(
      buildBeveledPatch(
        8,
        6,
        (u, v) => {
          const s = THREE.MathUtils.lerp(sDoorFront, sDoorRear, u);
          const y = THREE.MathUtils.lerp(yMoldingTop, evalBeltY(s), v);
          return evalSideSurface(s, y, side);
        },
        {
          bevelRadius: 0.004,
          returnDepth: 0.012,
          bevelEdges: { u0: true, u1: true, v0: true, v1: true },
          outwardRef: [side, 0, 0],
        }
      )
    );

    // Nicho recuado (-1.8 cm) + maçaneta 3D preta em s = -0.12 m, y = 0.76 m
    const xDoorS = evalSideX(-0.12, 0.76);
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildRecessedCavity({
          cx: side * (xDoorS + 0.001),
          cy: 0.760,
          cz: sToZ(-0.12),
          width: 0.135,
          height: 0.042,
          depth: 0.018,
          wallBevel: 0.004,
          facing: side > 0 ? '+x' : '-x',
          lipThickness: 0.003,
        }),
        coreDarkHex,
        'matte'
      )
    );
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xDoorS - 0.004), side * (xDoorS + 0.012)),
          Math.max(side * (xDoorS - 0.004), side * (xDoorS + 0.012)),
          0.752,
          0.768,
          sToZ(-0.068),
          sToZ(-0.172),
          0.003
        ),
        beltMoldingHex,
        'satin'
      )
    );

    // Retrovisor esportivo aerodinâmico na cor da carroceria (haste curta na base do quebra-vento, s = +0.52 m, y = 0.855 m)
    const zMir = sToZ(0.52);
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * 0.79, side * 0.845),
          Math.max(side * 0.79, side * 0.845),
          0.835,
          0.880,
          zMir - 0.042,
          zMir + 0.035,
          0.005
        ),
        windowTrimHex,
        'satin'
      )
    );
    paintParts.push(
      buildChamferedPrismBounds(
        Math.min(side * 0.838, side * 0.962),
        Math.max(side * 0.838, side * 0.962),
        0.848,
        0.920,
        zMir - 0.052,
        zMir + 0.046,
        0.014
      )
    );

    // Lateral traseira independente (s = -0.257 -> -1.773 m, recorte circular real!)
    addFenderPatchOverArch(sQuarterStart, sQuarterEnd, arch.zRearAxle, side, 16, 6);

    // Tampa de combustível recortada em relevo real (lateral traseira direita, s = -1.36 m, y = 0.75 m)
    if (side === 1) {
      const zFuel = sToZ(-1.36);
      const xFuel = evalSideX(-1.36, 0.75);
      // Fenda escura de 4 mm ao redor
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildChamferedPrismBounds(xFuel - 0.004, xFuel + 0.004, 0.692, 0.808, zFuel - 0.068, zFuel + 0.068, 0.003),
          coreDarkHex,
          'matte'
        )
      );
      // Portinhola chanfrada em relevo
      paintParts.push(
        buildChamferedPrismBounds(xFuel - 0.002, xFuel + 0.007, 0.698, 0.802, zFuel - 0.062, zFuel + 0.062, 0.004)
      );
    }

    // Friso divisor preto fosco (y = 0.445..0.472 m) + filete vermelho GTI em relevo (0.010 m) de arco a arco!
    const sSkirtF = sFrontAxle - arch.archRadiusM + 0.01;
    const sSkirtR = sRearAxle + arch.archRadiusM - 0.01;
    const orientSide = (arr: THREE.Vector3[]) => (side > 0 ? arr.reverse() : arr);
    const moldPts = orientSide([
      new THREE.Vector3(side * (halfWDoor + 0.010), 0.458, sToZ(sSkirtF)),
      new THREE.Vector3(side * (halfWDoor + 0.010), 0.458, sToZ(sSkirtR)),
    ]);
    const moldProf: Pt2[] = [[-0.018, -0.014], [0.018, -0.014], [0.022, -0.006], [0.022, 0.012], [0.016, 0.015], [-0.018, 0.015]];
    saiaTrimParts.push(tagSaiaTrimPart(buildSweptStrip(moldPts, moldProf, { upHint: [0, 1, 0] }), beltMoldingHex, 'satin'));

    const stripeProf: Pt2[] = [[-0.004, -0.005], [0.008, -0.005], [0.008, 0.005], [-0.004, 0.005]];
    const stripePts = orientSide([
      new THREE.Vector3(side * (halfWDoor + 0.031), 0.460, sToZ(sSkirtF)),
      new THREE.Vector3(side * (halfWDoor + 0.031), 0.460, sToZ(sSkirtR)),
    ]);
    saiaTrimParts.push(tagSaiaTrimPart(buildSweptStrip(stripePts, stripeProf, { upHint: [0, 1, 0] }), gtiPinstripeHex, 'satin'));

    // Saia lateral esportiva em Grafite Titânio Acetinado (#646d7a) com recolhimento inferior de 7 cm!
    const skirtProf: Pt2[] = [
      [-0.070, sillY - 0.445],      // recolhimento inferior 7 cm sob caixa de ar!
      [-0.010, sillY - 0.445],
      [0.010, sillY + 0.08 - 0.445],
      [0.014, 0.0],
      [-0.032, 0.0],
      [-0.070, sillY - 0.445 + 0.02],
    ];
    const skirtPts = orientSide([
      new THREE.Vector3(side * (halfWDoor - 0.002), yMoldingBot, sToZ(sSkirtF)),
      new THREE.Vector3(side * (halfWDoor - 0.002), yMoldingBot, sToZ(sSkirtR)),
    ]);
    saiaTrimParts.push(
      tagSaiaTrimPart(buildSweptStrip(skirtPts, skirtProf, { upHint: [0, 1, 0] }), skirtTitanHex, 'silver')
    );

    // Prolongamentos da saia antes do arco dianteiro e depois do arco traseiro
    const addCornerSkirt = (sA: number, sB: number) => {
      const pts = orientSide([
        new THREE.Vector3(side * (halfWDoor - 0.010), yMoldingBot, sToZ(sA)),
        new THREE.Vector3(side * (halfWDoor - 0.010), yMoldingBot, sToZ(sB)),
      ]);
      saiaTrimParts.push(tagSaiaTrimPart(buildSweptStrip(pts, skirtProf, { upHint: [0, 1, 0] }), skirtTitanHex, 'silver'));
    };
    addCornerSkirt(sNose + 0.02, sFrontAxle + arch.archRadiusM - 0.01);
    addCornerSkirt(sRearAxle - arch.archRadiusM + 0.01, sRearPanel - 0.02);
  }

  // ==========================================================================
  // 7C. PARA-CHOQUES ESCULPIDOS (GRAFITE TITÂNIO ACETINADO) + CAVIDADES REAIS
  // ==========================================================================
  const zFrontBmpTip = sToZ(sFrontBumper);
  const zRearBmpTip = sToZ(sRearBumper);
  const zBumpFaceF = zFrontBmpTip - 0.024 - 0.044; // Face externa real após crownBulge + profile +0.044!
  const zBumpFaceR = zRearBmpTip + 0.020 + 0.044;  // Face externa real traseira!

  // Para-choque dianteiro envolvente (reverse() -> R = T×Y aponta 100% PARA FORA!)
  const bmpFrontProf: Pt2[] = [
    [-0.065, -0.295], // recolhimento aerodinâmico inferior
    [0.018, -0.295],
    [0.040, -0.220],
    [0.044, -0.040],
    [0.032, 0.010],
    [-0.065, 0.015],
  ];
  const bmpFrontPath = buildRoundedUPathXZ(halfWDoor + 0.008, zNose + 0.24, zFrontBmpTip, 0.115, true, 0.022, 6);
  const bmpFrontPts = bmpFrontPath.map((p) => new THREE.Vector3(p[0], 0.458, p[1])).reverse();
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(bmpFrontPts, bmpFrontProf, { upHint: [0, 1, 0], capEnds: true }), skirtTitanHex, 'silver')
  );
  // Friso preto superior + filete vermelho GTI no para-choque dianteiro
  const bTrimProf: Pt2[] = [[-0.012, -0.016], [0.052, -0.016], [0.056, 0.002], [0.048, 0.016], [-0.012, 0.016]];
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(bmpFrontPts, bTrimProf, { upHint: [0, 1, 0], capEnds: true }), beltMoldingHex, 'satin')
  );
  const bRedProf: Pt2[] = [[0.044, -0.006], [0.060, -0.006], [0.060, 0.005], [0.044, 0.005]];
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(bmpFrontPts, bRedProf, { upHint: [0, 1, 0], capEnds: true }), gtiPinstripeHex, 'satin')
  );

  // Entrada de ar inferior recortada REAL (-4.5 cm) no para-choque dianteiro + aleta + batentes pretos!
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildRecessedCavity({
        cx: 0,
        cy: 0.242,
        cz: zBumpFaceF + 0.002,
        width: 0.88,
        height: 0.095,
        depth: 0.045,
        wallBevel: 0.006,
        facing: '-z',
        lipThickness: 0.008,
      }),
      coreDarkHex,
      'matte'
    )
  );
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.42, 0.42, 0.236, 0.248, zBumpFaceF - 0.012, zBumpFaceF + 0.016, 0.003),
      beltMoldingHex,
      'satin'
    )
  );
  for (const side of [-1, 1] as const) {
    // Batentes verticais pretos clássicos do Gol GTI
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          side * 0.395 - 0.034,
          side * 0.395 + 0.034,
          0.310,
          0.492,
          zBumpFaceF - 0.022,
          zFrontBmpTip + 0.02,
          0.007
        ),
        beltMoldingHex,
        'satin'
      )
    );
    // Cavidades laterais dos faróis de neblina inferiores
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildRecessedCavity({
          cx: side * 0.560,
          cy: 0.242,
          cz: zBumpFaceF + 0.002,
          width: 0.162,
          height: 0.078,
          depth: 0.035,
          wallBevel: 0.005,
          facing: '-z',
        }),
        coreDarkHex,
        'matte'
      )
    );
  }

  // Para-choque traseiro envolvente (reverse() -> R = T×Y aponta 100% PARA FORA!)
  const bmpRearProf: Pt2[] = [
    [-0.060, -0.285],
    [0.018, -0.285],
    [0.040, -0.205],
    [0.044, -0.040],
    [0.032, 0.010],
    [-0.060, 0.015],
  ];
  const bmpRearPath = buildRoundedUPathXZ(halfWDoor + 0.008, zRearPanel - 0.24, zRearBmpTip, 0.14, false, 0.020, 6);
  const bmpRearPts = bmpRearPath.map((p) => new THREE.Vector3(p[0], 0.456, p[1])).reverse();
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(bmpRearPts, bmpRearProf, { upHint: [0, 1, 0], capEnds: true }), skirtTitanHex, 'silver')
  );
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(bmpRearPts, bTrimProf, { upHint: [0, 1, 0], capEnds: true }), beltMoldingHex, 'satin')
  );
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(bmpRearPts, bRedProf, { upHint: [0, 1, 0], capEnds: true }), gtiPinstripeHex, 'satin')
  );
  // Extrator / saia preta traseira inferior saliente
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.48, 0.48, 0.172, 0.258, zBumpFaceR - 0.028, zBumpFaceR + 0.014, 0.008),
      beltMoldingHex,
      'satin'
    )
  );

  // ==========================================================================
  // 7D. ARCO 3D FECHADO CONTÍNUO P0->P1->P2->P3 (COLUNA A + LONGARINA 4.0 cm + COLUNA C!)
  // ==========================================================================
  // Helper estrito CCW: garante dot(triNormal, outwardRef) > 0 em TODAS as faces do arco!
  const buildClosedTubeFromRings = (rings: Pt3[][], closedRing = true): THREE.BufferGeometry => {
    const nR = rings.length;
    const nC = rings[0].length;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    // Centro médio de cada anel para checar orientação radial externa CCW
    const centers: THREE.Vector3[] = rings.map((r) => {
      const c = new THREE.Vector3();
      for (const p of r) c.add(new THREE.Vector3(p[0], p[1], p[2]));
      return c.divideScalar(r.length);
    });

    for (let i = 0; i < nR; i++) {
      for (let j = 0; j < nC; j++) {
        const p = rings[i][j];
        positions.push(p[0], p[1], p[2]);
        uvs.push(i / Math.max(1, nR - 1), j / Math.max(1, nC - 1));
      }
    }

    const pushOrientedQuad = (iA: number, iB: number, iC: number, iD: number, outRef: THREE.Vector3) => {
      const pA = new THREE.Vector3(positions[iA * 3], positions[iA * 3 + 1], positions[iA * 3 + 2]);
      const pB = new THREE.Vector3(positions[iB * 3], positions[iB * 3 + 1], positions[iB * 3 + 2]);
      const pC = new THREE.Vector3(positions[iC * 3], positions[iC * 3 + 1], positions[iC * 3 + 2]);
      const triN = new THREE.Vector3().subVectors(pB, pA).cross(new THREE.Vector3().subVectors(pC, pA));
      if (triN.dot(outRef) >= 0) indices.push(iA, iB, iD, iA, iD, iC);
      else indices.push(iA, iD, iB, iA, iC, iD);
    };

    const segC = closedRing ? nC : nC - 1;
    for (let i = 0; i < nR - 1; i++) {
      const cMid = centers[i].clone().add(centers[i + 1]).multiplyScalar(0.5);
      for (let j = 0; j < segC; j++) {
        const jNext = (j + 1) % nC;
        const a = i * nC + j;
        const b = i * nC + jNext;
        const c = (i + 1) * nC + j;
        const d = (i + 1) * nC + jNext;
        const qMid = new THREE.Vector3(
          (positions[a * 3] + positions[b * 3] + positions[c * 3] + positions[d * 3]) * 0.25,
          (positions[a * 3 + 1] + positions[b * 3 + 1] + positions[c * 3 + 1] + positions[d * 3 + 1]) * 0.25,
          (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2] + positions[d * 3 + 2]) * 0.25
        );
        pushOrientedQuad(a, b, c, d, qMid.sub(cMid));
      }
    }

    // Tampas inicial e final orientadas para fora
    const addCap = (rIdx: number, dirSign: -1 | 1) => {
      const c = centers[rIdx];
      const tOut = new THREE.Vector3()
        .subVectors(centers[Math.min(nR - 1, rIdx + 1)], centers[Math.max(0, rIdx - 1)])
        .multiplyScalar(dirSign);
      const cId = positions.length / 3;
      positions.push(c.x, c.y, c.z);
      uvs.push(0.5, 0.5);
      for (let j = 0; j < nC; j++) {
        const i0 = rIdx * nC + j;
        const i1 = rIdx * nC + ((j + 1) % nC);
        const v0 = new THREE.Vector3(positions[i0 * 3], positions[i0 * 3 + 1], positions[i0 * 3 + 2]);
        const v1 = new THREE.Vector3(positions[i1 * 3], positions[i1 * 3 + 1], positions[i1 * 3 + 2]);
        const triN = new THREE.Vector3().subVectors(v0, c).cross(new THREE.Vector3().subVectors(v1, c));
        if (triN.dot(tOut) >= 0) indices.push(cId, i0, i1);
        else indices.push(cId, i1, i0);
      }
    };
    if (closedRing) {
      addCap(0, -1);
      addCap(nR - 1, 1);
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(indices), 1));
    g.computeVertexNormals();
    return g;
  };

  // Travessas sólidas superiores unindo os arcos esquerdo e direito em P1 e P2!
  const p1Z = sToZ(sRoofFront);
  const p2Z = sToZ(sRoofRear);
  paintParts.push(buildChamferedPrismBounds(-0.615, 0.615, 1.209, 1.246, p1Z - 0.008, p1Z + 0.044, 0.006));
  paintParts.push(buildChamferedPrismBounds(-0.610, 0.610, 1.206, 1.243, p2Z - 0.042, p2Z + 0.012, 0.006));

  const frameProf: Pt2[] = [[-0.012, -0.012], [0.012, -0.012], [0.014, 0.010], [-0.012, 0.012]];

  for (const side of [-1, 1] as const) {
    // 4 PONTOS-ÂNCORA EXATOS COMPARTILHADOS (teto, colunas, molduras e vidros!)
    const xCowl = evalSideX(sCowl, 0.840) - 0.016;
    const sTailTop = -1.730;
    const xRearShoulder = evalSideX(sTailTop, 0.862) - 0.016;
    const P0: Pt3 = [side * xCowl, 0.840, sToZ(sCowl)];
    const P1: Pt3 = [side * 0.615, 1.245, p1Z];
    const P2: Pt3 = [side * 0.610, 1.242, p2Z];
    const P3: Pt3 = [side * xRearShoulder, 0.862, sToZ(sTailTop)];

    // Seção retangular chanfrada/bisector 100% FECHADA (4 faces externas CCW) de P0 -> P1 -> P2 -> P3!
    const wA = 0.044;  // Largura externa da Coluna A
    const dA = 0.042;  // Profundidade Z da Coluna A
    const hRail = 0.040; // Altura vertical EXATA da longarina lateral do teto (1.205..1.245 m!)
    const tRail = 0.045; // Espessura X da longarina lateral

    const ringP0: Pt3[] = [
      [P0[0], P0[1], P0[2] - 0.008],
      [P0[0] - side * wA, P0[1], P0[2] - 0.008],
      [P0[0] - side * wA, P0[1], P0[2] + dA],
      [P0[0], P0[1], P0[2] + dA],
    ];
    // Junta em meia-esquadria (bisector) EXATA em P1 (zero torção, zero vão!)
    const ringP1: Pt3[] = [
      [P1[0], P1[1], P1[2] - 0.008],
      [P1[0] - side * tRail, P1[1], P1[2] - 0.008],
      [P1[0] - side * tRail, P1[1] - hRail, P1[2] + dA * 0.92],
      [P1[0], P1[1] - hRail, P1[2] + dA * 0.92],
    ];
    // Junta em meia-esquadria (bisector) EXATA em P2 alinhada à travessa traseira
    const ringP2: Pt3[] = [
      [P2[0], P2[1], P2[2] - dA * 0.55],
      [P2[0] - side * tRail, P2[1], P2[2] - dA * 0.55],
      [P2[0] - side * tRail, P2[1] - hRail, P2[2] - dA * 0.55],
      [P2[0], P2[1] - hRail, P2[2] - dA * 0.55],
    ];
    // Coluna C larga e maciça na cor da carroceria de P2 até P3 (janela traseira termina em s=-1.42)
    const xCBase = evalSideX(-1.42, 0.858) - 0.016;
    const ringP3: Pt3[] = [
      [side * xCBase, 0.856, sToZ(-1.42)],
      [side * (xCBase - 0.048), 0.856, sToZ(-1.42)],
      [side * (xRearShoulder - 0.048), P3[1], P3[2]],
      [P3[0], P3[1], P3[2]],
    ];

    paintParts.push(buildClosedTubeFromRings([ringP0, ringP1, ringP2, ringP3], true));

    // Montante vertical preto do quebra-vento (s = +0.47 m ancorado 100% na reta linear P0 -> P1!)
    const tMul = THREE.MathUtils.clamp((sCowl - 0.470) / (sCowl - sRoofFront), 0, 1);
    const mulXTop = THREE.MathUtils.lerp(P0[0], P1[0], tMul) - side * 0.018;
    const mulYTop = THREE.MathUtils.lerp(P0[1], P1[1] - hRail, tMul);
    const mulBot = new THREE.Vector3(side * (evalSideX(0.470, 0.842) - 0.026), 0.842, sToZ(0.470));
    const mulTop = new THREE.Vector3(mulXTop, mulYTop, sToZ(0.470));
    saiaTrimParts.push(
      tagSaiaTrimPart(buildSweptStrip([mulBot, mulTop], [[-0.009, -0.009], [0.009, -0.009], [0.009, 0.009], [-0.009, 0.009]]), windowTrimHex, 'satin')
    );

    // Coluna B preta (s = -0.24 m ancorada exatamente na borda inferior da longarina y=1.205!)
    const bBot = new THREE.Vector3(side * (evalSideX(-0.24, 0.848) - 0.022), 0.845, sToZ(-0.24));
    const tB = THREE.MathUtils.clamp((sRoofFront - -0.24) / (sRoofFront - sRoofRear), 0, 1);
    const bTop = new THREE.Vector3(
      side * (THREE.MathUtils.lerp(0.615, 0.610, tB) - 0.022),
      THREE.MathUtils.lerp(1.245, 1.242, tB) - hRail + 0.002,
      sToZ(-0.24)
    );
    saiaTrimParts.push(
      tagSaiaTrimPart(buildSweptStrip([bBot, bTop], [[-0.026, -0.012], [0.026, -0.012], [0.026, 0.012], [-0.026, 0.012]]), windowTrimHex, 'satin')
    );

    // Moldura preta fina das janelas encaixada ABAIXO da longarina pintada (sem tapar o teto!)
    const winFramePts = [
      new THREE.Vector3(P0[0] - side * 0.024, 0.846, P0[2] + 0.024),
      new THREE.Vector3(P1[0] - side * 0.022, 1.205, P1[2] + 0.024),
      new THREE.Vector3(P2[0] - side * 0.022, 1.202, P2[2] - 0.016),
      new THREE.Vector3(side * (xCBase - 0.020), 0.858, sToZ(-1.42)),
    ];
    saiaTrimParts.push(tagSaiaTrimPart(buildSweptStrip(winFramePts, frameProf), windowTrimHex, 'satin'));

    // Vidro lateral baixo esportivo (~0.35 m útil: y = 0.855..1.205 m) recuado -1.4 cm dentro do arco!
    const glassSideRows: Pt3[][] = [];
    const sList = [0.71, 0.47, 0.25, -0.24, -0.65, -1.04, -1.42];
    for (let i = 0; i < sList.length; i++) {
      const s = sList[i];
      const z = sToZ(s);
      const yb = evalBeltY(s) + 0.008;
      const xb = side * (evalSideX(s, yb) - 0.032);
      let xt = xb;
      let yt = yb + 0.02;
      if (s >= sRoofFront) {
        const u = THREE.MathUtils.clamp((sCowl - s) / (sCowl - sRoofFront), 0, 1);
        xt = THREE.MathUtils.lerp(P0[0] - side * 0.028, P1[0] - side * 0.028, u);
        yt = THREE.MathUtils.lerp(0.848, 1.205, u);
      } else if (s >= sRoofRear) {
        const u = THREE.MathUtils.clamp((sRoofFront - s) / (sRoofFront - sRoofRear), 0, 1);
        xt = THREE.MathUtils.lerp(P1[0] - side * 0.028, P2[0] - side * 0.028, u);
        yt = THREE.MathUtils.lerp(1.205, 1.202, u);
      } else {
        const u = THREE.MathUtils.clamp((sRoofRear - s) / (sRoofRear - -1.42), 0, 1);
        xt = THREE.MathUtils.lerp(P2[0] - side * 0.028, xb, u);
        yt = THREE.MathUtils.lerp(1.202, yb + 0.012, u);
      }
      glassSideRows.push([[xb, yb, z], [xt, yt, z]]);
    }
    glassPart(orientOutward(buildOrientedQuadStrip(glassSideRows, side > 0), [side, 0.35, 0]), 0.04, 0.1, 0.46, 0.9);
  }

  // Para-brisa dianteiro fumê translúcido recuado -1.4 cm exatamente dentro de P0..P1!
  const wsPts: Pt3[][] = [];
  const xCowlWS = evalSideX(sCowl, 0.840) - 0.036;
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const xBot = THREE.MathUtils.lerp(-xCowlWS, xCowlWS, t);
    const xTop = THREE.MathUtils.lerp(-0.578, 0.578, t);
    const curve = (1 - Math.pow(t * 2 - 1, 2)) * 0.022;
    wsPts.push([
      [xBot, 0.844, sToZ(sCowl - 0.014 + curve)],
      [xTop, 1.212, p1Z + 0.018 - curve * 0.5],
    ]);
  }
  glassPart(orientOutward(buildOrientedQuadStrip(wsPts, false), [0, 0.65, -0.75]), 0.04, 0.1, 0.46, 0.9);

  // Vigia traseiro fumê translúcido recuado -1.4 cm exatamente dentro de P2..P3!
  const rgPts: Pt3[][] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const xBot = THREE.MathUtils.lerp(-0.68, 0.68, t);
    const xTop = THREE.MathUtils.lerp(-0.574, 0.574, t);
    const curve = (1 - Math.pow(t * 2 - 1, 2)) * 0.018;
    rgPts.push([
      [xTop, 1.209, p2Z - 0.016 + curve * 0.5],
      [xBot, 0.865, sToZ(sHatchGlassEnd - curve)],
    ]);
  }
  glassPart(orientOutward(buildOrientedQuadStrip(rgPts, false), [0, 0.62, 0.78]), 0.04, 0.1, 0.46, 0.9);

  // Tampa do porta-malas independente em 4 patches chanfrados emoldurando a ABERTURA REAL da placa (-3.8 cm)!
  const evalHatchPt = (x: number, y: number): BeveledPatchEval => {
    const bow = (1 - Math.pow(x / 0.62, 2)) * 0.014;
    return {
      pos: new THREE.Vector3(x, y, zRearPanel + bow),
      normal: new THREE.Vector3(x * 0.08, 0.05, 1).normalize(),
    };
  };
  const hHoleHalfW = 0.228, hHoleBot = 0.556, hHoleTop = 0.714;
  // Topo (acima da placa)
  paintParts.push(
    buildBeveledPatch(6, 2, (u, v) => evalHatchPt(THREE.MathUtils.lerp(-0.62, 0.62, u), THREE.MathUtils.lerp(hHoleTop, 0.860, v)), {
      bevelRadius: 0.004, returnDepth: 0.012, bevelEdges: { u0: true, u1: true, v0: true, v1: true }, outwardRef: [0, 0, 1],
    })
  );
  // Base (abaixo da placa)
  paintParts.push(
    buildBeveledPatch(6, 1, (u, v) => evalHatchPt(THREE.MathUtils.lerp(-0.62, 0.62, u), THREE.MathUtils.lerp(0.495, hHoleBot, v)), {
      bevelRadius: 0.004, returnDepth: 0.012, bevelEdges: { u0: true, u1: true, v0: true, v1: true }, outwardRef: [0, 0, 1],
    })
  );
  // Laterais esquerda & direita da placa
  for (const [xa, xb] of [[-0.62, -hHoleHalfW], [hHoleHalfW, 0.62]] as const) {
    paintParts.push(
      buildBeveledPatch(2, 2, (u, v) => evalHatchPt(THREE.MathUtils.lerp(xa, xb, u), THREE.MathUtils.lerp(hHoleBot, hHoleTop, v)), {
        bevelRadius: 0.004, returnDepth: 0.012, bevelEdges: { u0: true, u1: true, v0: false, v1: false }, outwardRef: [0, 0, 1],
      })
    );
  }
  // Fechamentos pintados das quinas traseiras externas (x = ±0.626..±0.748 m, fecha core escuro atrás das lanternas!)
  for (const side of [-1, 1] as const) {
    paintParts.push(
      buildBeveledPatch(
        2,
        2,
        (u, v) => {
          const x = side * THREE.MathUtils.lerp(0.626, 0.748, u);
          const y = THREE.MathUtils.lerp(0.495, 0.858, v);
          const tOut = (Math.abs(x) - 0.626) / 0.122;
          const z = zRearPanel - tOut * 0.012;
          return {
            pos: new THREE.Vector3(x, y, z),
            normal: new THREE.Vector3(side * 0.12, 0.04, 0.99).normalize(),
          };
        },
        {
          bevelRadius: 0.004,
          returnDepth: 0.014,
          bevelEdges: { u0: true, u1: true, v0: true, v1: true },
          outwardRef: [0, 0, 1],
        }
      )
    );
  }
  // Cavidade profunda (-3.8 cm) para a placa traseira GTI-1993 dentro do recorte REAL!
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildRecessedCavity({
        cx: 0,
        cy: 0.635,
        cz: zRearPanel + 0.012,
        width: hHoleHalfW * 2,
        height: hHoleTop - hHoleBot,
        depth: 0.038,
        wallBevel: 0.006,
        facing: '+z',
        lipThickness: 0.006,
      }),
      coreDarkHex,
      'matte'
    )
  );

  // Aerofólio traseiro com perfil de asa real (buildSweptStrip) apoiado por 4 pilares sob o vigia!
  const airfoilProf: Pt2[] = [
    [-0.085, 0.000],
    [-0.045, 0.014],
    [0.025, 0.016],
    [0.082, 0.008],
    [0.085, 0.000],
    [0.020, -0.008],
    [-0.055, -0.006],
  ];
  const wingPts: THREE.Vector3[] = [];
  for (let k = 0; k <= 8; k++) {
    const t = (k / 8) * 2 - 1;
    wingPts.push(new THREE.Vector3(t * 0.63, 0.960 + (1 - t * t) * 0.008, sToZ(sHatchGlassEnd + 0.025 - (1 - t * t) * 0.025)));
  }
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(wingPts, airfoilProf, { upHint: [0, 1, 0], capEnds: true }), wingHex, 'satin')
  );
  for (const px of [-0.56, -0.20, 0.20, 0.56]) {
    const bow = (1 - Math.pow(px / 0.63, 2)) * 0.022;
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(px - 0.018, px + 0.018, 0.858, 0.958, sToZ(sHatchGlassEnd + 0.05 - bow), sToZ(sHatchGlassEnd - 0.015 - bow), 0.004),
        wingHex,
        'satin'
      )
    );
  }

  // Interior da cabine rebaixado -3.5 cm (folga limpa >= 20 cm abaixo do novo teto y=1.245!)
  addInterior(buildChamferedPrismBounds(-0.62, 0.62, 0.59, 0.775, sToZ(0.68), sToZ(0.42), 0.022), 0x161920, 'satin');
  addInterior(buildChamferedPrismBounds(-0.14, 0.14, 0.25, 0.59, sToZ(0.48), sToZ(-0.28), 0.018), 0x11141a, 'matte');
  const wheelRim = new THREE.TorusGeometry(0.150, 0.016, 6, 16);
  wheelRim.rotateX(0.32);
  wheelRim.translate(-0.34, 0.785, sToZ(0.34));
  addInterior(wheelRim, 0x1a1e26, 'satin');
  for (const sx of [-0.34, 0.34]) {
    addInterior(buildChamferedPrismBounds(sx - 0.20, sx + 0.20, 0.28, 0.41, sToZ(0.12), sToZ(-0.22), 0.025), 0x1c2028, 'matte');
    addInterior(buildChamferedPrismBounds(sx - 0.19, sx + 0.19, 0.40, 0.875, sToZ(-0.15), sToZ(-0.28), 0.022), 0x1c2028, 'matte');
    // Faixas esportivas vermelhas Recaro!
    addInterior(buildChamferedPrismBounds(sx - 0.12, sx + 0.12, 0.46, 0.785, sToZ(-0.14), sToZ(-0.16), 0.010), 0xa82026, 'satin');
    addInterior(buildChamferedPrismBounds(sx - 0.10, sx + 0.10, 0.875, 1.005, sToZ(-0.19), sToZ(-0.27), 0.018), 0x1a1e26, 'matte');
  }
  addInterior(buildChamferedPrismBounds(-0.56, 0.56, 0.30, 0.785, sToZ(-0.78), sToZ(-1.02), 0.028), 0x181c24, 'matte');

  // ==========================================================================
  // 7E. FRENTE "CHINESINHA" PROFUNDA (-4.2 cm) + ÓPTICA VIVA + LANTERNAS EM CAVIDADES
  // ==========================================================================
  // Cavidade Frontal Real (-4.2 cm) em toda a largura dos faróis/grade (y = 0.495..0.735 m)
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildRecessedCavity({
        cx: 0,
        cy: 0.615,
        cz: zNose + 0.004,
        width: 1.44,
        height: 0.240,
        depth: 0.042,
        wallBevel: 0.007,
        facing: '-z',
        lipThickness: 0.006,
      }),
      coreDarkHex,
      'matte'
    )
  );
  // 4 aletas horizontais 3D da grade preta + contorno fino vermelho GTI
  for (let i = 0; i < 4; i++) {
    const sy = 0.535 + i * 0.052;
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(-0.34, 0.34, sy - 0.006, sy + 0.006, zNose - 0.008, zNose + 0.028, 0.002),
        beltMoldingHex,
        'satin'
      )
    );
  }
  saiaTrimParts.push(
    tagSaiaTrimPart(buildChamferedPrismBounds(-0.35, 0.35, 0.496, 0.506, zNose - 0.006, zNose + 0.010, 0.002), gtiPinstripeHex, 'satin')
  );
  saiaTrimParts.push(
    tagSaiaTrimPart(buildChamferedPrismBounds(-0.35, 0.35, 0.722, 0.732, zNose - 0.006, zNose + 0.010, 0.002), gtiPinstripeHex, 'satin')
  );

  // Cavidades traseiras limpas (moldura preta externa <= 1.2 cm para fechar a quina traseira em vermelho!)
  for (const side of [-1, 1] as const) {
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildRecessedCavity({
          cx: side * 0.520,
          cy: 0.636,
          cz: zRearPanel + 0.004,
          width: 0.440,
          height: 0.154,
          depth: 0.020,
          wallBevel: 0.003,
          facing: '+z',
          lipThickness: 0.002,
        }),
        coreDarkHex,
        'matte'
      )
    );
  }

  let outerOpticsLensesCount = 0;
  const makeMappedQuad = (
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    normalDir: 'front' | 'rear',
    u0: number,
    v0: number,
    u1: number,
    v1: number
  ): THREE.BufferGeometry => {
    const g = new THREE.PlaneGeometry(w, h);
    if (normalDir === 'front') g.rotateY(Math.PI);
    g.translate(cx, cy, cz);
    return setGeometryUvRect(g, u0, v0, u1, v1);
  };

  // Placas dianteira e traseira GTI-1993 nítidas (100% visíveis dentro dos nichos reais!)
  frontOpticsParts.push(makeMappedQuad(0, 0.352, zBumpFaceF - 0.012, 0.405, 0.132, 'front', 0.38, 0.02, 0.70, 0.48));
  frontOpticsParts.push(makeMappedQuad(0, 0.635, zRearPanel - 0.018, 0.415, 0.134, 'rear', 0.38, 0.02, 0.70, 0.48));

  // Emblemas VW cromados e GTi
  frontOpticsParts.push(makeMappedQuad(0, 0.614, zNose - 0.014, 0.090, 0.090, 'front', 0.70, 0.50, 0.86, 1.00));
  frontOpticsParts.push(makeMappedQuad(0.245, 0.556, zNose - 0.014, 0.125, 0.044, 'front', 0.70, 0.02, 0.86, 0.48));
  frontOpticsParts.push(makeMappedQuad(-0.48, 0.782, zRearPanel + 0.018, 0.070, 0.070, 'rear', 0.70, 0.50, 0.86, 1.00));
  frontOpticsParts.push(makeMappedQuad(0.46, 0.782, zRearPanel + 0.018, 0.132, 0.044, 'rear', 0.70, 0.02, 0.86, 0.48));

  // Escape duplo cromado (saliente sob o para-choque traseiro!)
  for (const ex of [-0.515, -0.435]) {
    const tip = new THREE.CylinderGeometry(0.028, 0.028, 0.175, 12, 1, true);
    tip.rotateX(Math.PI * 0.5 - 0.06);
    tip.translate(ex, 0.195, zBumpFaceR - 0.032);
    frontOpticsParts.push(setGeometryUvRect(tip, 0.86, 0.52, 0.99, 0.98));
    const bore = new THREE.CircleGeometry(0.024, 10);
    bore.translate(ex, 0.199, zBumpFaceR + 0.056);
    frontOpticsParts.push(setGeometryUvRect(bore, 0.87, 0.02, 0.99, 0.46));
  }

  // Helper para superfície curva em arco r = 0.115 m (6 segs) dobrando 11.5 cm na lateral do para-lama!
  const makeCurvedAmberCorner = (side: -1 | 1, yBot: number, yTop: number, rArc: number, u0: number, v0: number, u1: number, v1: number, radialOut: number): THREE.BufferGeometry => {
    const segs = 6;
    const xArcC = side * 0.645; // Ancorado 100% rente à borda externa do farol (zero fresta preta!)
    const zArcC = zNose + rArc - 0.008;
    const rows: Pt3[][] = [];
    for (let k = 0; k <= segs; k++) {
      const ang = (k / segs) * (Math.PI * 0.5); // 0 = frente (-Z), PI/2 = lateral (±X)
      const px = xArcC + side * Math.sin(ang) * (rArc + radialOut);
      const pz = zArcC - Math.cos(ang) * (rArc + radialOut);
      rows.push([[px, yBot, pz], [px, yTop, pz + 0.014]]); // leve inclinação ~7° acompanhando capô!
    }
    const g = orientOutward(buildOrientedQuadStrip(rows, side < 0), [side * 0.72, 0.08, -0.70]);
    return setGeometryUvRect(g, u0, v0, u1, v1);
  };

  for (const side of [-1, 1] as const) {
    // Faróis Principais Retangulares Largos (proporção esportiva ~2.2:1, inclinação ~7° acompanhando capô!)
    const hRows: Pt3[][] = [];
    const hSegs = 4;
    for (let k = 0; k <= hSegs; k++) {
      const t = k / hSegs;
      const hx = side * THREE.MathUtils.lerp(0.350, 0.648, t);
      const curveZ = Math.sin(t * Math.PI * 0.5) * 0.010;
      hRows.push([
        [hx, 0.545, zNose - 0.002 + curveZ],
        [hx, 0.680, zNose + 0.014 + curveZ],
      ]);
    }
    frontOpticsParts.push(
      setGeometryUvRect(orientOutward(buildOrientedQuadStrip(hRows, side > 0), [0, 0.12, -0.99]), 0.02, 0.52, 0.37, 0.98)
    );
    const hLensRows: Pt3[][] = hRows.map((col) => [
      [col[0][0], col[0][1] - 0.002, col[0][2] - 0.014],
      [col[1][0], col[1][1] + 0.002, col[1][2] - 0.014],
    ]);
    glassPart(orientOutward(buildOrientedQuadStrip(hLensRows, side > 0), [0, 0.12, -0.99]), 0.54, 0.06, 0.96, 0.94);
    outerOpticsLensesCount++;

    // 2 Milhas Redondos salientes na grade com aro cromado 3D + lente brilhante
    const mRing = new THREE.TorusGeometry(0.062, 0.007, 5, 16);
    mRing.translate(side * 0.232, 0.614, zNose - 0.010);
    frontOpticsParts.push(setGeometryUvRect(mRing, 0.87, 0.52, 0.99, 0.98));
    const milha = new THREE.CircleGeometry(0.060, 16);
    milha.rotateY(Math.PI);
    milha.translate(side * 0.232, 0.614, zNose - 0.009);
    frontOpticsParts.push(setGeometryUvRect(milha, 0.39, 0.52, 0.53, 0.98));

    // Pisca Âmbar Envolvente em arco contínuo (r = 0.115 m, 6 segs dobrando 11 cm na lateral do para-lama!)
    frontOpticsParts.push(makeCurvedAmberCorner(side, 0.545, 0.680, 0.115, 0.55, 0.52, 0.69, 0.98, 0.000));
    glassPart(makeCurvedAmberCorner(side, 0.543, 0.682, 0.115, 0.54, 0.06, 0.96, 0.94, 0.014), 0.54, 0.06, 0.96, 0.94);
    outerOpticsLensesCount++;

    // Faróis de neblina inferiores retangulares brilhantes dentro das cavidades do para-choque!
    frontOpticsParts.push(
      makeMappedQuad(side * 0.560, 0.242, zBumpFaceF - 0.008, 0.148, 0.070, 'front', 0.02, 0.02, 0.37, 0.48)
    );

    // Lanternas traseiras largas em relevo dentro das cavidades (-3.2 cm)
    const tailX = side * 0.520;
    rearOpticsParts.push(
      buildChamferedPrismBounds(
        Math.min(side * 0.296, side * 0.744),
        Math.max(side * 0.296, side * 0.744),
        0.558,
        0.714,
        zRearPanel - 0.004,
        zRearPanel + 0.026,
        0.006
      )
    );
    rearOpticsParts.push(
      makeMappedQuad(tailX, 0.636, zRearPanel + 0.027, 0.440, 0.150, 'rear', 0.02, 0.02, 0.98, 0.98)
    );
    glassPart(
      makeMappedQuad(tailX, 0.636, zRearPanel + 0.036, 0.446, 0.154, 'rear', 0.54, 0.06, 0.96, 0.94),
      0.54, 0.06, 0.96, 0.94
    );
    outerOpticsLensesCount++;
  }

  // ==========================================================================
  // 8. CONSOLIDAÇÃO POR MATERIAL (EXATAMENTE 12 DRAW CALLS, Float32Array, Uint16Array)
  // ==========================================================================
  const projectPanelUVs = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry[] => {
    const out: THREE.BufferGeometry[] = [];
    for (let i = 0; i < parts.length; i++) {
      const g = ensureIndexedUint16(parts[i]);
      const pos = g.getAttribute('position');
      const norm = g.getAttribute('normal');
      const uv = new Float32Array(pos.count * 2);
      for (let v = 0; v < pos.count; v++) {
        const px = pos.getX(v), py = pos.getY(v), pz = pos.getZ(v);
        const nx = Math.abs(norm.getX(v)), ny = Math.abs(norm.getY(v));
        if (ny > 0.6) {
          uv[v * 2] = (pz + 2.0) * 0.25;
          uv[v * 2 + 1] = (px + 1.0) * 0.5;
        } else if (nx > 0.5) {
          uv[v * 2] = (pz + 2.0) * 0.25;
          uv[v * 2 + 1] = THREE.MathUtils.clamp((py - 0.44) / 0.88, 0, 1);
        } else {
          uv[v * 2] = (px + 1.0) * 0.5;
          uv[v * 2 + 1] = THREE.MathUtils.clamp((py - 0.44) / 0.88, 0, 1);
        }
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      out.push(g);
    }
    return out;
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
  const yBeltRef = 0.850;

  const paintGeom = computeFaceWeightedNormals(mergeGeometriesUint16(projectPanelUVs(paintParts), false), 38);
  archLockedVertexCount += attachDamageZoneAttributes(
    paintGeom, spec, arch, yBeltRef, zCowl, 'cad_paintBody', restPositionsByMesh, zoneVertexCounts
  );
  const paintMesh = new THREE.Mesh(paintGeom, paintMaterial);
  paintMesh.name = 'cad_paintBody';

  const saiaTrimGeom = computeFaceWeightedNormals(mergeGeometriesUint16(saiaTrimParts, true), 42);
  archLockedVertexCount += attachDamageZoneAttributes(
    saiaTrimGeom, spec, arch, yBeltRef, zCowl, 'cad_saiaAndTrim', restPositionsByMesh, zoneVertexCounts
  );
  const saiaTrimMesh = new THREE.Mesh(saiaTrimGeom, saiaAndTrimMaterial);
  saiaTrimMesh.name = 'cad_saiaAndTrim';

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

  // 5 meshes de carroceria (interior fundido em cad_saiaAndTrim!)
  bodyGroup.add(paintMesh, saiaTrimMesh, frontOpticsMesh, rearOpticsMesh, glassMesh);

  // ==========================================================================
  // 9. SOMBRA AO + LUZ NO ASFALTO + CONES FRESNEL + 4 RODAS LATHE FLUSH (= 12 DRAW CALLS!)
  // ==========================================================================
  const wheelsGroup = new THREE.Group();
  wheelsGroup.name = `cadWheels_${spec.id}`;

  const groundShadowGeo = new THREE.PlaneGeometry(shadowW, shadowL);
  groundShadowGeo.rotateX(-Math.PI * 0.5);
  const groundShadowMat = new THREE.MeshBasicMaterial({
    map: texBundle.aoGroundShadowTex,
    color: 0x000000,
    blending: THREE.NormalBlending,
    transparent: true,
    opacity: 1.0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const groundShadowMesh = new THREE.Mesh(groundShadowGeo, groundShadowMat);
  groundShadowMesh.name = 'cad_aoGroundShadow';
  groundShadowMesh.position.y = 0.008;
  groundShadowMesh.renderOrder = 1;
  wheelsGroup.add(groundShadowMesh);

  // S2-C.06: Projeção de farol estritamente à frente da face externa real do para-choque (zMax <= -2.0445 m, +5.4 cm folga!)
  const groundLightFrontGeo = new THREE.PlaneGeometry(3.0, 6.0);
  groundLightFrontGeo.rotateX(-Math.PI * 0.5);
  groundLightFrontGeo.translate(0, 0.011, zFront - 3.120);
  setGeometryUvRect(groundLightFrontGeo, 0.0, 0.5, 1.0, 1.0);
  const groundLightRearGeo = new THREE.PlaneGeometry(2.3, 2.2);
  groundLightRearGeo.rotateX(-Math.PI * 0.5);
  groundLightRearGeo.translate(0, 0.011, zRear + 1.15);
  setGeometryUvRect(groundLightRearGeo, 0.0, 0.0, 1.0, 0.5);
  const groundLightGeo = mergeGeometriesUint16([groundLightFrontGeo, groundLightRearGeo], false);
  const groundLightMat = new THREE.ShaderMaterial({
    uniforms: {
      uBrakeGlow: { value: 0.25 },
      uFrontGain: { value: 0.85 },
    },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform float uBrakeGlow; uniform float uFrontGain; varying vec2 vUv;
      void main() {
        if (vUv.y >= 0.5) {
          vec2 p = vec2((vUv.x - 0.5) * 2.0, (vUv.y - 0.5) * 2.0);
          float l = exp(-pow((p.x + 0.34) / (0.28 + p.y * 0.42), 2.0) * 2.2);
          float r = exp(-pow((p.x - 0.34) / (0.28 + p.y * 0.42), 2.0) * 2.2);
          float fade = smoothstep(0.06, 0.18, p.y) * (1.0 - smoothstep(0.22, 1.0, p.y));
          vec3 col = vec3(1.0, 0.90, 0.68) * (l + r) * fade * uFrontGain * 0.52;
          gl_FragColor = vec4(col, max(col.r, col.b));
        } else {
          vec2 p = vec2((vUv.x - 0.5) * 2.0, (0.5 - vUv.y) * 2.0);
          float l = exp(-pow((p.x + 0.46) / 0.34, 2.0) * 1.9);
          float r = exp(-pow((p.x - 0.46) / 0.34, 2.0) * 1.9);
          float fade = smoothstep(0.06, 0.20, p.y) * (1.0 - smoothstep(0.20, 1.0, p.y));
          vec3 col = vec3(1.0, 0.10, 0.10) * (l + r) * fade * uBrakeGlow;
          gl_FragColor = vec4(col, col.r);
        }
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const groundLightMesh = new THREE.Mesh(groundLightGeo, groundLightMat);
  groundLightMesh.name = 'cad_groundLightProjection';
  groundLightMesh.renderOrder = 2;
  wheelsGroup.add(groundLightMesh);

  const coneParts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1] as const) {
    const cGeo = new THREE.CylinderGeometry(0.14, 0.68, 4.4, 14, 1, true);
    cGeo.rotateX(Math.PI * 0.5);
    cGeo.translate(side * 0.48, 0.50, zFront - 2.26);
    coneParts.push(cGeo);
  }
  const headlightConesGeo = mergeGeometriesUint16(coneParts, false);
  const headlightConesMat = new THREE.ShaderMaterial({
    uniforms: { uBeamOpacity: { value: 0.11 } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz); gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `uniform float uBeamOpacity; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { float fres = pow(abs(dot(normalize(vN), normalize(vV))), 1.6); float fade = (1.0 - vUv.y) * smoothstep(0.0, 0.18, vUv.y); vec3 col = vec3(1.0, 0.92, 0.72) * fres * fade * uBeamOpacity; gl_FragColor = vec4(col, col.r); }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  const headlightConesMesh = new THREE.Mesh(headlightConesGeo, headlightConesMat);
  headlightConesMesh.name = 'cad_headlightCones';
  headlightConesMesh.renderOrder = 3;
  wheelsGroup.add(headlightConesMesh);

  const frontSteerPivots: THREE.Group[] = [];
  const wheelSpinPivots: THREE.Group[] = [];
  const frontCalipers: THREE.Mesh[] = [];
  const wheelFootprints: CadWheelFootprintSpec[] = [];

  const disposableGeos: THREE.BufferGeometry[] = [
    paintGeom,
    saiaTrimGeom,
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
  disposableGeos.push(wheelFrontLeftGeo, wheelFrontRightGeo, wheelRearLeftGeo, wheelRearRightGeo);

  wheelFrontLeftGeo.computeBoundingBox();
  const tireMinYM = Number((spec.yHub + (wheelFrontLeftGeo.boundingBox?.min.y ?? -spec.Rw)).toFixed(5));

  const wheelDefs: ReadonlyArray<{
    name: string;
    x: number;
    z: number;
    isFront: boolean;
    wheelGeo: THREE.BufferGeometry;
  }> = [
    { name: 'FL', x: -VISUAL_TRACK_FRONT_M * 0.5, z: arch.zFrontAxle, isFront: true, wheelGeo: wheelFrontLeftGeo },
    { name: 'FR', x: VISUAL_TRACK_FRONT_M * 0.5, z: arch.zFrontAxle, isFront: true, wheelGeo: wheelFrontRightGeo },
    { name: 'RL', x: -VISUAL_TRACK_REAR_M * 0.5, z: arch.zRearAxle, isFront: false, wheelGeo: wheelRearLeftGeo },
    { name: 'RR', x: VISUAL_TRACK_REAR_M * 0.5, z: arch.zRearAxle, isFront: false, wheelGeo: wheelRearRightGeo },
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
      steerPivot.add(spinPivot);
      hubGroup.add(steerPivot);
      frontSteerPivots.push(steerPivot);
    } else {
      hubGroup.add(spinPivot);
    }

    wheelSpinPivots.push(spinPivot);
    wheelsGroup.add(hubGroup);
    wheelFootprints.push({ x: wd.x, z: wd.z, width: VISUAL_TIRE_WIDTH_M, radius: spec.Rw });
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
    THREE.MathUtils.radToDeg(Math.atan2(evalBeltY(sHoodRear) - yNoseTop, sHoodFront - sHoodRear)).toFixed(2)
  );
  const windshieldAngleDeg = Number(
    THREE.MathUtils.radToDeg(Math.atan2(yRoofEdge - evalBeltY(sCowl), sCowl - sRoofFront)).toFixed(2)
  );
  const rearGlassAngleDeg = Number(
    THREE.MathUtils.radToDeg(
      Math.atan2(yRoofEdge - evalBeltY(sHatchGlassEnd), Math.abs(sHatchGlassEnd - sRoofRear))
    ).toFixed(2)
  );
  const roofFlatDeltaYM = Number(
    Math.abs(evalRoofEdgeAtS(sRoofFront).yEdge - evalRoofEdgeAtS(sRoofMid).yEdge).toFixed(4)
  );
  const rearStepLenM = Number(Math.abs(sRearPanel - sHatchGlassEnd).toFixed(3));

  const disposableMats: THREE.Material[] = [
    paintMaterial,
    saiaAndTrimMaterial,
    glassMaterial,
    frontLightMat,
    rearLightMat,
    wheelAssemblyMat,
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
    roofWidthRatio: Number((halfWRoof / halfWDoor).toFixed(4)),
    archRadiusM: arch.archRadiusM,
    archCenterYM: arch.archCenterY,
    frontAxleZ: arch.zFrontAxle,
    rearAxleZ: arch.zRearAxle,
    drawCallCount,
    totalTriangles: Math.round(totalTriangles),
    bodyZStationCount: 28,
    bodyCrossSectionPointsPerSide: 6,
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
    rearQuarterTipS: -1.420,
    quarterMullionS: 0.470,
    interiorTriangles,
    outerOpticsLensesCount,
    hasPanelGapNormalMap: true,
    hasFlutedOpticsNormalMap: true,
    hasWheelBumpMap: true,
  };

  const taillightAnchors: [THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(-0.52, 0.636, zRearPanel + 0.045),
    new THREE.Vector3(0.52, 0.636, zRearPanel + 0.045),
  ];

  const exhaustAnchors: THREE.Vector3[] = [
    new THREE.Vector3(-0.515, 0.198, sToZ(sRearBumper) + 0.062),
    new THREE.Vector3(-0.435, 0.198, sToZ(sRearBumper) + 0.062),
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
    rearHalfTrack: VISUAL_TRACK_REAR_M * 0.5,
    rearAxleZ: arch.zRearAxle,
    wheelFootprints: [
      wheelFootprints[0],
      wheelFootprints[1],
      wheelFootprints[2],
      wheelFootprints[3],
    ],
    bounds: {
      width: W_FLARES,
      height: H_ROOF,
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
      rearLightMat.emissive.setHex(active ? 0xffe4d6 : 0xff1e2c);
    },
    setLightingState(brakeIntensity: number, isShowroom: boolean) {
      const b = THREE.MathUtils.clamp(brakeIntensity, 0, 1);
      groundLightMat.uniforms.uBrakeGlow.value = 0.22 + b * 0.43;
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
