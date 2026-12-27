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
  band: 'silver' | 'caliper' | 'satin' | 'matte' | 'interior' | 'deadMatte'
): THREE.BufferGeometry {
  const colored = paintGeometryColor(geom, hex);
  if (band === 'silver') return setGeometryUvRect(colored, 0.04, 0.1, 0.26, 0.9);
  if (band === 'caliper') return setGeometryUvRect(colored, 0.295, 0.1, 0.320, 0.9);
  if (band === 'satin') return setGeometryUvRect(colored, 0.38, 0.1, 0.62, 0.9);
  if (band === 'deadMatte') return setGeometryUvRect(colored, 0.955, 0.1, 0.990, 0.9);
  if (band === 'interior') return setGeometryUvRect(colored, 0.855, 0.1, 0.925, 0.9);
  return setGeometryUvRect(colored, 0.68, 0.1, 0.82, 0.9);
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

  const hasBevel = prepped.some((g) => !!g.getAttribute('aBevelMask'));
  const posOut = new Float32Array(totalVerts * 3);
  const normOut = new Float32Array(totalVerts * 3);
  const uvOut = new Float32Array(totalVerts * 2);
  const colOut = withVertexColors ? new Float32Array(totalVerts * 3) : null;
  const bevelOut = hasBevel ? new Float32Array(totalVerts) : null;
  const idxOut = new Uint16Array(totalIdx);

  let vCursor = 0;
  let iCursor = 0;
  for (let p = 0; p < prepped.length; p++) {
    const g = prepped[p];
    const pos = g.getAttribute('position');
    const norm = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const col = g.getAttribute('color');
    const bev = g.getAttribute('aBevelMask');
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
      if (bevelOut) {
        bevelOut[vCursor + i] = bev ? bev.getX(i) : 0;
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
  if (bevelOut) {
    merged.setAttribute('aBevelMask', new THREE.BufferAttribute(bevelOut, 1));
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

  // --- 0B. Saia e Blusa + Trim + Wheel-Well + Ultra-Matte Interior PBR Maps (128x16, 4 faixas em U):
  //     [u: 0.00..0.33] = Grafite Automotivo Escuro S2-C.07 (roughness 0.34, metalness 0.18)
  //     [u: 0.33..0.66] = Preto Acetinado frisos/filete/aerofólio (roughness 0.42–0.54, metalness 0.06)
  //     [u: 0.66..0.84] = Núcleo estrutural & caixas de roda (roughness 0.86, metalness 0.00)
  //     [u: 0.84..1.00] = Interior carvão ultra-fosco S2-C.09 (#090b0f, roughness 0.94, metalness 0.00, envMap ≈ 0.15)
  const [stRoughC, stRCtx] = makeCanvas(128, 16);
  const [stMetalC, stMCtx] = makeCanvas(128, 16);
  if (stRCtx && stMCtx) {
    stRCtx.fillStyle = 'rgb(87,87,87)'; // 0.341 — grafite automotivo escuro acetinado!
    stRCtx.fillRect(0, 0, 36, 16);
    stMCtx.fillStyle = 'rgb(46,46,46)'; // 0.180 — sem aspecto cromado/metálico excessivo
    stMCtx.fillRect(0, 0, 36, 16);

    // S2-C.21: Subfaixa dedicada pinça de freio esportiva (#b81d24, roughness 0.38, metalness 0.12)
    stRCtx.fillStyle = 'rgb(97,97,97)'; // 0.380!
    stRCtx.fillRect(36, 0, 6, 16);
    stMCtx.fillStyle = 'rgb(31,31,31)'; // 0.122
    stMCtx.fillRect(36, 0, 6, 16);

    // S2-C.21: Preto acetinado unificado Coluna B + borrachas (#101318, roughness 0.50, metalness 0.05!)
    stRCtx.fillStyle = 'rgb(128,128,128)'; // 0.502 ≈ 0.50
    stRCtx.fillRect(42, 0, 42, 16);
    stMCtx.fillStyle = 'rgb(13,13,13)'; // 0.051 ≈ 0.05
    stMCtx.fillRect(42, 0, 42, 16);

    stRCtx.fillStyle = 'rgb(219,219,219)'; // 0.859 — Núcleo estrutural escuro / caixas de roda
    stRCtx.fillRect(84, 0, 23, 16);
    stMCtx.fillStyle = 'rgb(0,0,0)';
    stMCtx.fillRect(84, 0, 23, 16);

    stRCtx.fillStyle = 'rgb(245,245,245)'; // 0.961 (~0.96) — Interior carvão ultra-fosco (metalness 0.00)!
    stRCtx.fillRect(107, 0, 13, 16);
    stMCtx.fillStyle = 'rgb(0,0,0)';
    stMCtx.fillRect(107, 0, 13, 16);

    // S2-C.22B: Subfaixa 'deadMatte' [120..128) (u ∈ [0.9375..1.00]) — Preto fosco puro das fendas da tampa (#050608, roughness 1.000, metalness 0.000, envMap 0.0)!
    stRCtx.fillStyle = 'rgb(255,255,255)'; // 1.000 exato
    stRCtx.fillRect(120, 0, 8, 16);
    stMCtx.fillStyle = 'rgb(0,0,0)'; // 0.000 exato
    stMCtx.fillRect(120, 0, 8, 16);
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

    // 1. S2-C.15C: Pneu borracha preto fosco profundo (#0d0f13, rough 0.88, metal 0.00, envMap 0.22 via shader — ZERO halo esbranquiçado!)
    wMapCtx.fillStyle = '#0d0f13';
    wMapCtx.fillRect(0, 0, 226, 256);
    wBumpCtx.fillStyle = 'rgb(156,156,156)';
    wBumpCtx.fillRect(0, 0, 226, 256);
    // Sulcos longitudinais da banda de rodagem
    wMapCtx.fillStyle = '#06070a';
    wBumpCtx.fillStyle = 'rgb(42,42,42)';
    for (let x = 22; x < 164; x += 28) {
      wMapCtx.fillRect(x, 0, 8, 256);
      wBumpCtx.fillRect(x, 0, 8, 256);
    }
    // Sulcos diagonais de escoamento entre canais
    wMapCtx.strokeStyle = '#07080b';
    wMapCtx.lineWidth = 4;
    wBumpCtx.strokeStyle = 'rgb(52,52,52)';
    wBumpCtx.lineWidth = 4;
    for (let y = -32; y < 288; y += 22) {
      for (let x = 6; x < 162; x += 28) {
        wMapCtx.beginPath(); wMapCtx.moveTo(x, y); wMapCtx.lineTo(x + 16, y + 10); wMapCtx.stroke();
        wBumpCtx.beginPath(); wBumpCtx.moveTo(x, y); wBumpCtx.lineTo(x + 16, y + 10); wBumpCtx.stroke();
      }
    }
    // Nervura sutil de ombro/flanco em borracha fosca profunda (sem halo cinza-azulado!)
    wMapCtx.strokeStyle = '#111419';
    wMapCtx.lineWidth = 3;
    wMapCtx.strokeRect(172, 6, 46, 244);
    wBumpCtx.strokeStyle = 'rgb(196,196,196)';
    wBumpCtx.lineWidth = 3;
    wBumpCtx.strokeRect(174, 6, 42, 244);
    wBumpCtx.strokeStyle = 'rgb(176,176,176)';
    wBumpCtx.lineWidth = 2;
    for (let y = 16; y < 248; y += 26) {
      wBumpCtx.beginPath(); wBumpCtx.moveTo(180, y); wBumpCtx.lineTo(208, y); wBumpCtx.stroke();
    }
    wRoughCtx.fillStyle = 'rgb(224,224,224)'; // 0.878 ≈ 0.88 (borracha fosca profunda!)
    wRoughCtx.fillRect(0, 0, 226, 256);
    wMetalCtx.fillStyle = 'rgb(0,0,0)'; // metalness = 0.00!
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

  // --- B. Atlas PBR Unificado Óptica Dianteira HD + Emblemas + Placa + Escape (1024x1024, 1 draw call!):
  //   Linha 1 (canvasY: 0..256 -> v: 0.75..1.00):
  //     [px 0..512]     (512x256 HD!) Farol retangular Chinesinha (parábola metálica + H4 + estrias verticais 6 px)
  //     [px 512..768]   (256x256 HD!) Pisca âmbar cristalino translúcido (micro-estrias verticais 5 px)
  //     [px 768..1024]  (256x256 HD!) Milha redondo dianteiro
  //   Linha 2 (canvasY: 256..512 -> v: 0.50..0.75):
  //     [px 0..512]     (512x256 HD!) Farol de neblina inferior retangular
  //     [px 512..1024, py 256..448] (512x192 HD!) Placa carioca RJ • RIO DE JANEIRO / GLG-1993
  //   Linha 3 (canvasY: 512..768 -> v: 0.25..0.50):
  //     [px 0..256, py 512..576] Badge "GT1 2.0" (v: 0.4375..0.5000)
  //     [px 0..256, py 576..640] Badge "GL"      (v: 0.3750..0.4375)
  //     [px 0..256, py 640..704] Badge "GT1"     (v: 0.3125..0.3750)
  //     [px 256..512]   Aço escovado / cromo (fechaduras, monograma GL 3D, ponteiras duplas)
  //     [px 512..768]   Interior oco preto das ponteiras duplas
  //     [px 768..1024]  Emblema circular GL (fallback 2D)
  const [fobC, fobCtx] = makeCanvas(1024, 1024);
  const [fobEmC, fobEmCtx] = makeCanvas(1024, 1024);
  const [fobRghC, fobRCtx] = makeCanvas(1024, 1024);
  const [fobMetC, fobMCtx] = makeCanvas(1024, 1024);
  if (fobCtx && fobEmCtx && fobRCtx && fobMCtx) {
    fobCtx.fillStyle = '#090b0f'; fobCtx.fillRect(0, 0, 1024, 1024);
    fobEmCtx.fillStyle = '#000000'; fobEmCtx.fillRect(0, 0, 1024, 1024);
    fobRCtx.fillStyle = 'rgb(115,115,115)'; fobRCtx.fillRect(0, 0, 1024, 1024);
    fobMCtx.fillStyle = 'rgb(20,20,20)'; fobMCtx.fillRect(0, 0, 1024, 1024);

    // 1. Farol principal retangular "Chinesinha" S2-C.20: REFLETOR PARABÓLICO CROMADO (#3a424d bordas -> #cfd8e3 centro) + anel H4 central (r = 18% altura, #fff4d8) SEM mancha oval leitosa!
    const [hlC, hlCtx] = makeCanvas(512, 256);
    const [hlEmC, hlEmCtx] = makeCanvas(512, 256);
    if (hlCtx && hlEmCtx) {
      // Base metálica prata-cromado escuro parabólico (#3a424d nas bordas até #cfd8e3 no centro)
      hlCtx.fillStyle = '#3a424d';
      hlCtx.fillRect(0, 0, 512, 256);
      const hlGradV = hlCtx.createLinearGradient(0, 0, 0, 256);
      hlGradV.addColorStop(0.00, '#3a424d');
      hlGradV.addColorStop(0.18, '#535e6c');
      hlGradV.addColorStop(0.38, '#9aa6b5');
      hlGradV.addColorStop(0.50, '#cfd8e3');
      hlGradV.addColorStop(0.62, '#9aa6b5');
      hlGradV.addColorStop(0.82, '#505b69');
      hlGradV.addColorStop(1.00, '#3a424d');
      hlCtx.fillStyle = hlGradV;
      hlCtx.fillRect(8, 8, 496, 240);

      // Vinheta parabólica radial marcando profundidade do refletor (#cfd8e3 centro -> #3a424d bordas!)
      const hlRad = hlCtx.createRadialGradient(256, 128, 22, 256, 128, 265);
      hlRad.addColorStop(0.00, 'rgba(207,216,227,0.42)');
      hlRad.addColorStop(0.34, 'rgba(148,160,174,0.12)');
      hlRad.addColorStop(0.72, 'rgba(58,66,77,0.58)');
      hlRad.addColorStop(1.00, 'rgba(30,36,44,0.88)');
      hlCtx.fillStyle = hlRad;
      hlCtx.fillRect(8, 8, 496, 240);

      // Facetas parabólicas internas Arteb/Cibié nítidas (profundidade geométrica do bloco ótico)
      hlCtx.strokeStyle = 'rgba(24,30,38,0.62)';
      hlCtx.lineWidth = 3;
      hlCtx.strokeRect(30, 24, 452, 208);
      hlCtx.strokeStyle = 'rgba(207,216,227,0.48)';
      hlCtx.lineWidth = 1.5;
      hlCtx.strokeRect(34, 28, 444, 200);
      // Diagonais sutis da parábola refletora convergindo para o foco central
      hlCtx.strokeStyle = 'rgba(32,38,48,0.34)';
      hlCtx.lineWidth = 1.6;
      hlCtx.beginPath();
      hlCtx.moveTo(30, 24); hlCtx.lineTo(210, 102);
      hlCtx.moveTo(482, 24); hlCtx.lineTo(302, 102);
      hlCtx.moveTo(30, 232); hlCtx.lineTo(210, 154);
      hlCtx.moveTo(482, 232); hlCtx.lineTo(302, 154);
      hlCtx.stroke();

      // Anel parabólico da lâmpada H4 central bem definido: r = 18% da altura (46 px) + ponto quente branco-quente #fff4d8!
      const bulbR = Math.round(256 * 0.18); // 46 px exatos!
      const ringGrad = hlCtx.createRadialGradient(256, 128, bulbR * 0.42, 256, 128, bulbR);
      ringGrad.addColorStop(0.00, '#fff4d8');
      ringGrad.addColorStop(0.38, '#cfd8e3');
      ringGrad.addColorStop(0.72, '#6c7786');
      ringGrad.addColorStop(0.88, '#262d36');
      ringGrad.addColorStop(0.95, '#b8c4d2');
      ringGrad.addColorStop(1.00, 'rgba(42,48,58,0.0)');
      hlCtx.fillStyle = ringGrad;
      hlCtx.beginPath(); hlCtx.arc(256, 128, bulbR, 0, Math.PI * 2); hlCtx.fill();

      // Anel metálico fino da cúpula H4 + ponto quente central preciso (#fff4d8, sem borrar o bloco inteiro!)
      hlCtx.strokeStyle = 'rgba(22,28,36,0.72)';
      hlCtx.lineWidth = 2.5;
      hlCtx.beginPath(); hlCtx.arc(256, 128, bulbR * 0.86, 0, Math.PI * 2); hlCtx.stroke();
      const hotG = hlCtx.createRadialGradient(256, 128, 2, 256, 128, bulbR * 0.46);
      hotG.addColorStop(0.00, '#fff4d8');
      hotG.addColorStop(0.60, 'rgba(255,244,216,0.78)');
      hotG.addColorStop(1.00, 'rgba(207,216,227,0.0)');
      hlCtx.fillStyle = hotG;
      hlCtx.beginPath(); hlCtx.arc(256, 128, bulbR * 0.46, 0, Math.PI * 2); hlCtx.fill();

      // Micro-estrias verticais finas de referência óptica no refletor (preservando o contraste metálico escuro das bordas!)
      for (let x = 10; x < 502; x += 5) {
        hlCtx.fillStyle = 'rgba(220,230,242,0.16)';
        hlCtx.fillRect(x, 10, 1.2, 236);
        hlCtx.fillStyle = 'rgba(18,22,30,0.30)';
        hlCtx.fillRect(x + 2.4, 10, 1.2, 236);
      }

      // Friso metálico interno fino + moldura externa preta limpa de 8 px (#101318)
      hlCtx.strokeStyle = 'rgba(207,216,227,0.44)';
      hlCtx.lineWidth = 1.5;
      hlCtx.strokeRect(12, 12, 488, 232);
      hlCtx.strokeStyle = '#101318';
      hlCtx.lineWidth = 8;
      hlCtx.strokeRect(4, 4, 504, 248);

      // emissiveMap S2-C.20: foco branco-quente (#fff4d8) estritamente confinado ao anel central da lâmpada H4 (ZERO oval leitoso no bloco inteiro!)
      hlEmCtx.fillStyle = '#000000';
      hlEmCtx.fillRect(0, 0, 512, 256);
      const emCore = hlEmCtx.createRadialGradient(256, 128, 4, 256, 128, bulbR * 1.95);
      emCore.addColorStop(0.00, '#fff4d8');
      emCore.addColorStop(0.28, '#ffe9be');
      emCore.addColorStop(0.52, '#8c7e64');
      emCore.addColorStop(0.78, '#28241d');
      emCore.addColorStop(1.00, '#000000');
      hlEmCtx.fillStyle = emCore;
      hlEmCtx.beginPath(); hlEmCtx.arc(256, 128, bulbR * 1.95, 0, Math.PI * 2); hlEmCtx.fill();
      for (let x = 10; x < 502; x += 5) {
        hlEmCtx.fillStyle = 'rgba(0,0,0,0.34)';
        hlEmCtx.fillRect(x + 2.4, 10, 1.2, 236);
      }
      hlEmCtx.strokeStyle = '#000000';
      hlEmCtx.lineWidth = 14;
      hlEmCtx.strokeRect(0, 0, 512, 256);

      fobCtx.drawImage(hlC, 0, 0);
      fobEmCtx.drawImage(hlEmC, 0, 0);
    }
    fobRCtx.fillStyle = 'rgb(28,28,28)'; // rough ~0.11 >= 0.092 no refletor cromado parabólico
    fobRCtx.fillRect(4, 4, 504, 248);
    fobMCtx.fillStyle = 'rgb(210,210,210)'; // metal ~0.82: parábola prata-cromada metálica autêntica!
    fobMCtx.fillRect(4, 4, 504, 248);

    // 2. Pisca Âmbar-Cristal Profundo HD (256×256 em px 512..768, py 0..256 — #6b2804 bordas -> #ff8c1a facetas!)
    fobCtx.fillStyle = '#180902';
    fobCtx.fillRect(512, 0, 256, 256);
    const aG = fobCtx.createRadialGradient(640, 128, 12, 640, 128, 148);
    aG.addColorStop(0.00, '#ffae42');
    aG.addColorStop(0.35, '#ff8c1a');
    aG.addColorStop(0.70, '#b54d08');
    aG.addColorStop(1.00, '#6b2804');
    fobCtx.fillStyle = aG;
    fobCtx.fillRect(516, 4, 248, 248);
    // Facetas prismáticas retangulares em âmbar cristal
    fobCtx.strokeStyle = 'rgba(60,18,2,0.52)';
    fobCtx.lineWidth = 2;
    fobCtx.strokeRect(546, 36, 188, 184);
    for (let x = 519; x < 762; x += 5) {
      fobCtx.fillStyle = 'rgba(42,12,2,0.56)';
      fobCtx.fillRect(x, 4, 1.5, 248);
      fobCtx.fillStyle = 'rgba(255,216,138,0.28)';
      fobCtx.fillRect(x + 2.5, 4, 1.2, 248);
    }
    fobCtx.strokeStyle = 'rgba(48,14,2,0.44)';
    fobCtx.lineWidth = 1.6;
    for (let y = 24; y < 248; y += 22) {
      fobCtx.beginPath(); fobCtx.moveTo(516, y); fobCtx.lineTo(764, y); fobCtx.stroke();
    }
    fobCtx.strokeStyle = '#140802';
    fobCtx.lineWidth = 8;
    fobCtx.strokeRect(515, 3, 250, 250);
    fobRCtx.fillStyle = 'rgb(24,24,24)';
    fobRCtx.fillRect(512, 0, 256, 256);
    fobMCtx.fillStyle = 'rgb(64,64,64)';
    fobMCtx.fillRect(512, 0, 256, 256);
    // Emissivo calibrado para ~0.30 showroom / ~0.60 pista quando frontLightMat = 0.78 / 1.25!
    fobEmCtx.fillStyle = '#000000';
    fobEmCtx.fillRect(512, 0, 256, 256);
    const aEm = fobEmCtx.createRadialGradient(640, 128, 10, 640, 128, 114);
    aEm.addColorStop(0.0, '#7e3a09');
    aEm.addColorStop(0.55, '#4c2105');
    aEm.addColorStop(1.0, '#100601');
    fobEmCtx.fillStyle = aEm;
    fobEmCtx.fillRect(522, 14, 236, 228);
    fobEmCtx.fillStyle = 'rgba(0,0,0,0.48)';
    for (let x = 520; x < 760; x += 5) fobEmCtx.fillRect(x, 12, 1.5, 232);

    // 3. Milha Redondo HD S2-C.21 (256×256 em px 768..1024, py 0..256): refletor metálico parabólico com bordas escuras #2a313a + núcleo quente #ffe8b8!
    fobCtx.fillStyle = '#12161c';
    fobCtx.fillRect(768, 0, 256, 256);
    const mG = fobCtx.createRadialGradient(896, 128, 10, 896, 128, 114);
    mG.addColorStop(0.00, '#ffe8b8');
    mG.addColorStop(0.24, '#cfd8e4');
    mG.addColorStop(0.56, '#6e7a8a');
    mG.addColorStop(0.84, '#2a313a');
    mG.addColorStop(1.00, '#14181f');
    fobCtx.fillStyle = mG;
    fobCtx.beginPath(); fobCtx.arc(896, 128, 114, 0, Math.PI * 2); fobCtx.fill();
    // Anel interno parabólico e micro-estrias ópticas verticais
    fobCtx.strokeStyle = 'rgba(20,24,32,0.58)';
    fobCtx.lineWidth = 3;
    fobCtx.beginPath(); fobCtx.arc(896, 128, 86, 0, Math.PI * 2); fobCtx.stroke();
    for (let x = 796; x <= 996; x += 6) {
      fobCtx.fillStyle = 'rgba(18,22,30,0.34)';
      fobCtx.fillRect(x, 22, 1.6, 212);
      fobCtx.fillStyle = 'rgba(225,235,248,0.18)';
      fobCtx.fillRect(x + 2.6, 22, 1.2, 212);
    }
    // Cúpula central metálica escura com ponto quente #ffe8b8
    fobCtx.strokeStyle = '#1e242d';
    fobCtx.lineWidth = 3;
    fobCtx.beginPath(); fobCtx.arc(896, 128, 28, 0, Math.PI * 2); fobCtx.stroke();
    const mBulb = fobCtx.createRadialGradient(896, 128, 2, 896, 128, 24);
    mBulb.addColorStop(0.0, '#ffe8b8');
    mBulb.addColorStop(0.65, '#9aa6b4');
    mBulb.addColorStop(1.0, '#2a313a');
    fobCtx.fillStyle = mBulb;
    fobCtx.beginPath(); fobCtx.arc(896, 128, 24, 0, Math.PI * 2); fobCtx.fill();
    fobRCtx.fillStyle = 'rgb(28,28,28)'; // rough ~0.11 >= 0.092
    fobRCtx.fillRect(768, 0, 256, 256);
    fobMCtx.fillStyle = 'rgb(218,218,218)'; // refletor cromado metálico
    fobMCtx.fillRect(768, 0, 256, 256);
    fobEmCtx.fillStyle = '#000000';
    fobEmCtx.fillRect(768, 0, 256, 256);
    const mE = fobEmCtx.createRadialGradient(896, 128, 4, 896, 128, 72);
    mE.addColorStop(0.00, '#ffe8b8');
    mE.addColorStop(0.35, '#a88c58');
    mE.addColorStop(0.72, '#2a2316');
    mE.addColorStop(1.00, '#000000');
    fobEmCtx.fillStyle = mE;
    fobEmCtx.beginPath(); fobEmCtx.arc(896, 128, 76, 0, Math.PI * 2); fobEmCtx.fill();

    // 4. Farol de neblina inferior retangular HD S2-C.21 (px 0..512, py 256..512): bordas escuras #2a313a -> parábola metálica -> núcleo #fff3d6!
    fobCtx.fillStyle = '#14181f';
    fobCtx.fillRect(0, 256, 512, 256);
    const fgG = fobCtx.createLinearGradient(0, 264, 0, 504);
    fgG.addColorStop(0.00, '#2a313a');
    fgG.addColorStop(0.24, '#667383');
    fgG.addColorStop(0.50, '#d8e2ee');
    fgG.addColorStop(0.76, '#626e7e');
    fgG.addColorStop(1.00, '#2a313a');
    fobCtx.fillStyle = fgG;
    fobCtx.fillRect(8, 264, 496, 240);
    // Vinheta parabólica lateral + facetas internas para profundidade óptica real (fim do cinza plano!)
    const fgRad = fobCtx.createRadialGradient(256, 384, 24, 256, 384, 250);
    fgRad.addColorStop(0.00, 'rgba(255,243,214,0.52)');
    fgRad.addColorStop(0.36, 'rgba(180,192,206,0.16)');
    fgRad.addColorStop(0.74, 'rgba(42,49,58,0.68)');
    fgRad.addColorStop(1.00, 'rgba(18,22,28,0.92)');
    fobCtx.fillStyle = fgRad;
    fobCtx.fillRect(8, 264, 496, 240);
    fobCtx.strokeStyle = 'rgba(20,25,32,0.65)';
    fobCtx.lineWidth = 3;
    fobCtx.strokeRect(28, 282, 456, 204);
    // Foco central do refletor da neblina (#fff3d6)
    const fgCore = fobCtx.createRadialGradient(256, 384, 4, 256, 384, 52);
    fgCore.addColorStop(0.00, '#fff3d6');
    fgCore.addColorStop(0.48, '#c8d2de');
    fgCore.addColorStop(0.84, '#363f4a');
    fgCore.addColorStop(1.00, 'rgba(42,49,58,0.0)');
    fobCtx.fillStyle = fgCore;
    fobCtx.beginPath(); fobCtx.arc(256, 384, 52, 0, Math.PI * 2); fobCtx.fill();
    for (let x = 14; x < 498; x += 7) {
      fobCtx.fillStyle = 'rgba(18,22,30,0.34)';
      fobCtx.fillRect(x, 268, 1.6, 232);
      fobCtx.fillStyle = 'rgba(235,244,255,0.22)';
      fobCtx.fillRect(x + 3, 268, 1.2, 232);
    }
    fobCtx.strokeStyle = '#101318';
    fobCtx.lineWidth = 8;
    fobCtx.strokeRect(4, 260, 504, 248);
    fobRCtx.fillStyle = 'rgb(26,26,26)'; // rough ~0.102 >= 0.092
    fobRCtx.fillRect(8, 264, 496, 240);
    fobMCtx.fillStyle = 'rgb(220,220,220)'; // refletor cromado metálico
    fobMCtx.fillRect(8, 264, 496, 240);
    fobEmCtx.fillStyle = '#000000';
    fobEmCtx.fillRect(0, 256, 512, 256);
    const fgEm = fobEmCtx.createRadialGradient(256, 384, 10, 256, 384, 155);
    fgEm.addColorStop(0.00, '#fff3d6');
    fgEm.addColorStop(0.36, '#bfa678');
    fgEm.addColorStop(0.74, '#2a241a');
    fgEm.addColorStop(1.00, '#000000');
    fobEmCtx.fillStyle = fgEm;
    fobEmCtx.fillRect(16, 272, 480, 224);
    fobEmCtx.fillStyle = 'rgba(0,0,0,0.38)';
    for (let x = 14; x < 498; x += 7) fobEmCtx.fillRect(x, 272, 1.6, 224);

    // 5. Placa carioca autêntica "RJ • RIO DE JANEIRO / GLG-1993" (512×192 1:1 em px 512..1024, py 256..448!)
    const [plHiC, plHiCtx] = makeCanvas(512, 192);
    if (plHiCtx) {
      const aluG = plHiCtx.createLinearGradient(0, 0, 512, 192);
      aluG.addColorStop(0.0, '#e6ebf2');
      aluG.addColorStop(0.5, '#dce2ea');
      aluG.addColorStop(1.0, '#d2d9e2');
      plHiCtx.fillStyle = aluG;
      plHiCtx.fillRect(0, 0, 512, 192);
      plHiCtx.strokeStyle = '#111317';
      plHiCtx.lineWidth = 12;
      plHiCtx.strokeRect(6, 6, 500, 180);
      plHiCtx.fillStyle = '#2d333d';
      plHiCtx.fillRect(12, 12, 488, 44);
      plHiCtx.fillStyle = '#d4dde8';
      plHiCtx.beginPath(); plHiCtx.arc(46, 34, 13, 0, Math.PI * 2); plHiCtx.fill();
      plHiCtx.fillStyle = '#1e4b82';
      plHiCtx.fillRect(38, 28, 16, 12);
      plHiCtx.fillStyle = '#f2f5f9';
      plHiCtx.font = 'bold 26px sans-serif';
      plHiCtx.textAlign = 'center';
      plHiCtx.textBaseline = 'middle';
      plHiCtx.fillText('RJ • RIO DE JANEIRO', 268, 35);
      for (const sx of [32, 480]) {
        plHiCtx.fillStyle = '#7c8592';
        plHiCtx.beginPath(); plHiCtx.arc(sx, 74, 7, 0, Math.PI * 2); plHiCtx.fill();
        plHiCtx.strokeStyle = '#181c22';
        plHiCtx.lineWidth = 2;
        plHiCtx.beginPath(); plHiCtx.moveTo(sx - 4, 74); plHiCtx.lineTo(sx + 4, 74); plHiCtx.stroke();
      }
      plHiCtx.font = '900 94px monospace';
      plHiCtx.fillStyle = 'rgba(255,255,255,0.65)';
      plHiCtx.fillText(plateText, 258, 126);
      plHiCtx.fillStyle = '#111317';
      plHiCtx.fillText(plateText, 256, 124);
      fobCtx.drawImage(plHiC, 512, 256, 512, 192);
    }
    fobRCtx.fillStyle = 'rgb(112,112,112)';
    fobRCtx.fillRect(512, 256, 512, 192);
    fobMCtx.fillStyle = 'rgb(34,34,34)';
    fobMCtx.fillRect(512, 256, 512, 192);
    fobEmCtx.fillStyle = '#1c1f24';
    fobEmCtx.fillRect(512, 256, 512, 192);
    fobEmCtx.fillStyle = '#383d46';
    fobEmCtx.fillRect(524, 270, 488, 164);

    // 6. Badges nítidos 256×64 (px 0..256, py 512..704) — S2-C.15C: "1" vermelho vivo #ff2a2a de alto contraste sobre #0a0c10!
    const [bRearC, bRearCtx] = makeCanvas(256, 64);
    if (bRearCtx) {
      bRearCtx.fillStyle = '#0a0c10';
      bRearCtx.fillRect(0, 0, 256, 64);
      bRearCtx.strokeStyle = '#38404e';
      bRearCtx.lineWidth = 3;
      bRearCtx.strokeRect(2, 2, 252, 60);
      bRearCtx.textBaseline = 'middle';
      bRearCtx.textAlign = 'left';
      bRearCtx.font = '900 italic 44px sans-serif';
      bRearCtx.fillStyle = '#f2f6fb';
      bRearCtx.fillText('GT', 14, 34);
      // Dígito "1" vermelho vivo #ff2a2a com halo/contorno sutil de alto contraste sobre #0a0c10!
      bRearCtx.save();
      bRearCtx.shadowColor = 'rgba(255, 42, 42, 0.85)';
      bRearCtx.shadowBlur = 7;
      bRearCtx.fillStyle = '#ff2a2a';
      bRearCtx.fillText('1', 80, 34);
      bRearCtx.shadowBlur = 0;
      bRearCtx.strokeStyle = '#ff8585';
      bRearCtx.lineWidth = 1.2;
      bRearCtx.strokeText('1', 80, 34);
      bRearCtx.fillStyle = '#ff2a2a';
      bRearCtx.fillRect(114, 13, 5, 38);
      bRearCtx.restore();
      bRearCtx.font = '800 42px monospace';
      bRearCtx.fillStyle = '#edf2f7';
      bRearCtx.fillText('2.0', 128, 34);
      fobCtx.drawImage(bRearC, 0, 512);
    }
    const [bGlC, bGlCtx] = makeCanvas(256, 64);
    if (bGlCtx) {
      bGlCtx.fillStyle = '#0a0c10';
      bGlCtx.fillRect(0, 0, 256, 64);
      bGlCtx.strokeStyle = '#38404e';
      bGlCtx.lineWidth = 3;
      bGlCtx.strokeRect(2, 2, 252, 60);
      bGlCtx.textBaseline = 'middle';
      bGlCtx.textAlign = 'center';
      bGlCtx.font = '900 48px sans-serif';
      bGlCtx.fillStyle = '#f2f6fb';
      bGlCtx.fillText('GL', 128, 34);
      fobCtx.drawImage(bGlC, 0, 576);
    }
    // S2-C.21: Badge lateral "GT" nítido de alto contraste (#e2e8f0 prata-claro + faixa vermelha #ff2a2a sobre #0a0c10, dielétrico p/ leitura imediata em perfil!)
    const [bSideC, bSideCtx] = makeCanvas(256, 64);
    if (bSideCtx) {
      bSideCtx.fillStyle = '#0a0c10';
      bSideCtx.fillRect(0, 0, 256, 64);
      bSideCtx.strokeStyle = '#485466';
      bSideCtx.lineWidth = 3;
      bSideCtx.strokeRect(2, 2, 252, 60);
      // Faixa vermelha esportiva GTI à esquerda + filete inferior
      bSideCtx.fillStyle = '#ff2a2a';
      bSideCtx.beginPath();
      bSideCtx.moveTo(14, 52);
      bSideCtx.lineTo(30, 12);
      bSideCtx.lineTo(44, 12);
      bSideCtx.lineTo(28, 52);
      bSideCtx.closePath();
      bSideCtx.fill();
      bSideCtx.fillRect(14, 52, 228, 4);
      // Tipografia "GT" grande e nítida em prata-claro #e2e8f0 + acento vermelho "i" esportivo
      bSideCtx.textBaseline = 'middle';
      bSideCtx.textAlign = 'left';
      bSideCtx.font = '900 italic 48px sans-serif';
      bSideCtx.fillStyle = '#e2e8f0';
      bSideCtx.fillText('GT', 56, 32);
      bSideCtx.fillStyle = '#ff2a2a';
      bSideCtx.fillRect(162, 13, 10, 34);
      bSideCtx.fillStyle = '#ff6b6b';
      bSideCtx.fillRect(162, 13, 10, 6);
      // Filete lateral duplo prata-claro fechando o emblema
      bSideCtx.fillStyle = '#e2e8f0';
      bSideCtx.fillRect(184, 21, 52, 5);
      bSideCtx.fillStyle = '#ff2a2a';
      bSideCtx.fillRect(184, 33, 44, 5);
      fobCtx.drawImage(bSideC, 0, 640);
    }
    fobRCtx.fillStyle = 'rgb(120,120,120)';
    fobRCtx.fillRect(0, 512, 256, 192);
    // Badge traseiro GT1 2.0 e badge lateral GT esmaltados dielétricos (metalness baixa -> prata #e2e8f0 + vermelho #ff2a2a sempre legíveis em qualquer ângulo!)
    fobRCtx.fillStyle = 'rgb(88,88,88)';
    fobRCtx.fillRect(0, 512, 256, 64);
    fobRCtx.fillRect(0, 640, 256, 64);
    fobMCtx.fillStyle = 'rgb(205,205,205)';
    fobMCtx.fillRect(0, 512, 256, 192);
    fobMCtx.fillStyle = 'rgb(26,26,26)';
    fobMCtx.fillRect(0, 512, 256, 64);
    fobMCtx.fillRect(0, 640, 256, 64);
    fobEmCtx.fillStyle = '#000000';
    fobEmCtx.fillRect(0, 512, 256, 192);
    // Brilho sutil dedicado no badge lateral GT (leitura limpa mesmo à sombra lateral) e no "1" vermelho do GT1 2.0 traseiro!
    fobEmCtx.save();
    fobEmCtx.textBaseline = 'middle';
    fobEmCtx.textAlign = 'left';
    fobEmCtx.font = '900 italic 48px sans-serif';
    fobEmCtx.fillStyle = '#2d333c';
    fobEmCtx.fillText('GT', 56, 640 + 32);
    fobEmCtx.fillStyle = '#8a1414';
    fobEmCtx.fillRect(162, 640 + 13, 10, 34);
    fobEmCtx.fillRect(184, 640 + 33, 44, 5);
    fobEmCtx.font = '900 italic 44px sans-serif';
    fobEmCtx.fillStyle = '#a81414';
    fobEmCtx.fillText('1', 80, 512 + 34);
    fobEmCtx.fillStyle = '#781010';
    fobEmCtx.fillRect(114, 512 + 13, 5, 38);
    fobEmCtx.restore();

    // 7. Aço escovado / cromo (px 256..512, py 512..768)
    const chG = fobCtx.createLinearGradient(256, 512, 512, 768);
    chG.addColorStop(0.0, '#b8c0cc');
    chG.addColorStop(0.5, '#f4f8fd');
    chG.addColorStop(1.0, '#7c8694');
    fobCtx.fillStyle = chG;
    fobCtx.fillRect(256, 512, 256, 256);
    fobRCtx.fillStyle = 'rgb(38,38,38)';
    fobRCtx.fillRect(256, 512, 256, 256);
    fobMCtx.fillStyle = 'rgb(235,235,235)';
    fobMCtx.fillRect(256, 512, 256, 256);

    // 8. Interior oco preto do escapamento duplo (px 512..768, py 512..768)
    fobCtx.fillStyle = '#06070a';
    fobCtx.fillRect(512, 512, 256, 256);
    fobRCtx.fillStyle = 'rgb(235,235,235)';
    fobRCtx.fillRect(512, 512, 256, 256);
    fobMCtx.fillStyle = 'rgb(0,0,0)';
    fobMCtx.fillRect(512, 512, 256, 256);

    // 9. Emblema circular "GL" 2D fallback (px 768..1024, py 512..768)
    fobCtx.fillStyle = '#090b0f';
    fobCtx.fillRect(768, 512, 256, 256);
    fobCtx.strokeStyle = '#f4f8fc';
    fobCtx.lineWidth = 18;
    fobCtx.beginPath(); fobCtx.arc(896, 640, 98, 0, Math.PI * 2); fobCtx.fill(); fobCtx.stroke();
    fobCtx.font = '900 104px sans-serif';
    fobCtx.fillStyle = '#f4f8fc';
    fobCtx.textAlign = 'center';
    fobCtx.textBaseline = 'middle';
    fobCtx.fillText('GL', 896, 645);
    fobRCtx.fillStyle = 'rgb(30,30,30)';
    fobRCtx.fillRect(768, 512, 256, 256);
    fobMCtx.fillStyle = 'rgb(240,240,240)';
    fobMCtx.fillRect(768, 512, 256, 256);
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

  // --- C. Lanternas Traseiras Fumê Rubi GTI HD (512×192 — estilo Hella/Arteb anos 90 com micro-estrias HORIZONTAIS finas!)
  //     ZERO barras verticais grossas! ZERO aspect salmão!
  //     Metade superior (v ∈ [0.53..1.0], py 0..90): acrílico fumê grafite #1c2028 + ré #737d8a + âmbar fumê #66340f
  //     Friso divisor horizontal fino e limpo (3 px, #0b0d11, py 90..93)
  //     Metade inferior (v ∈ [0.0..0.47], py 93..192): acrílico rubi profundo #5c0409 -> #b80a14 + emissivo #e00c16!
  const [rOptC, rCtx] = makeCanvas(512, 192);
  const [rEmC, rEmCtx] = makeCanvas(512, 192);
  if (rCtx && rEmCtx) {
    // Base escura fumê grafite brilhante (#12151b)
    rCtx.fillStyle = '#12151b';
    rCtx.fillRect(0, 0, 512, 90);
    // Câmara interna de ré cristal-fumê (#5b6572 com micro-grade sutil, perto da placa u: 0.02..0.38)
    const revG = rCtx.createLinearGradient(0, 6, 0, 86);
    revG.addColorStop(0.0, '#6a7482');
    revG.addColorStop(0.5, '#5b6572');
    revG.addColorStop(1.0, '#3a424d');
    rCtx.fillStyle = revG;
    rCtx.fillRect(8, 6, 186, 80);
    // Micro-grade sutil da ré
    rCtx.fillStyle = 'rgba(18,22,28,0.22)';
    for (let x = 14; x < 192; x += 8) rCtx.fillRect(x, 6, 1.2, 80);
    // Câmara intermediária fumê escura (#12151b)
    const midSmoke = rCtx.createLinearGradient(194, 6, 194, 86);
    midSmoke.addColorStop(0.0, '#1a1f27');
    midSmoke.addColorStop(0.5, '#12151b');
    midSmoke.addColorStop(1.0, '#0c0e13');
    rCtx.fillStyle = midSmoke;
    rCtx.fillRect(194, 6, 122, 80);
    // Câmara externa de seta âmbar fumê rica (#7a3b0e) dobrando continuamente na curva lateral
    const sigG = rCtx.createLinearGradient(316, 6, 504, 86);
    sigG.addColorStop(0.0, '#6b330c');
    sigG.addColorStop(0.5, '#7a3b0e');
    sigG.addColorStop(1.0, '#441f07');
    rCtx.fillStyle = sigG;
    rCtx.fillRect(316, 6, 188, 80);

    // Friso divisor horizontal fino e limpo (3 px, #0b0d11)
    rCtx.fillStyle = '#0b0d11';
    rCtx.fillRect(0, 90, 512, 3);

    // Metade inferior: acrílico rubi profundo contínuo (#5c0409 bordas -> #b80a14 refletores)
    const rubGrad = rCtx.createLinearGradient(0, 93, 0, 188);
    rubGrad.addColorStop(0.00, '#78060b');
    rubGrad.addColorStop(0.32, '#b80a14');
    rubGrad.addColorStop(0.58, '#c40c16');
    rubGrad.addColorStop(0.84, '#92070e');
    rubGrad.addColorStop(1.00, '#5c0409');
    rCtx.fillStyle = rubGrad;
    rCtx.fillRect(4, 93, 504, 95);
    // Suave profundidade lateral nas bordas da lente rubi (sem barras pretas!)
    const rVigL = rCtx.createLinearGradient(4, 0, 62, 0);
    rVigL.addColorStop(0.0, 'rgba(38,2,5,0.52)');
    rVigL.addColorStop(1.0, 'rgba(38,2,5,0.0)');
    rCtx.fillStyle = rVigL; rCtx.fillRect(4, 93, 58, 95);
    const rVigR = rCtx.createLinearGradient(446, 0, 508, 0);
    rVigR.addColorStop(0.0, 'rgba(38,2,5,0.0)');
    rVigR.addColorStop(1.0, 'rgba(38,2,5,0.52)');
    rCtx.fillStyle = rVigR; rCtx.fillRect(446, 93, 62, 95);

    // Dois focos internos suaves de refletor rubi (simula lâmpadas internas atrás das estrias horizontais)
    for (const fx of [136, 344]) {
      const fG = rCtx.createRadialGradient(fx, 140, 8, fx, 140, 108);
      fG.addColorStop(0.0, 'rgba(235,34,42,0.34)');
      fG.addColorStop(1.0, 'rgba(120,6,12,0.0)');
      rCtx.fillStyle = fG;
      rCtx.fillRect(4, 93, 504, 95);
    }

    // Micro-estrias HORIZONTAIS finas contínuas a cada 4 px (clássico Hella/Arteb anos 90!)
    for (let y = 6; y < 88; y += 4) {
      rCtx.fillStyle = 'rgba(255,255,255,0.07)';
      rCtx.fillRect(4, y, 504, 1);
      rCtx.fillStyle = 'rgba(0,0,0,0.28)';
      rCtx.fillRect(4, y + 2, 504, 1.3);
    }
    for (let y = 95; y < 188; y += 4) {
      rCtx.fillStyle = 'rgba(255,140,140,0.10)';
      rCtx.fillRect(4, y, 504, 1);
      rCtx.fillStyle = 'rgba(24,2,4,0.38)';
      rCtx.fillRect(4, y + 2, 504, 1.3);
    }
    // Borda perimetral limpa fina (4 px) — recuada 4 px na borda externa lateral (u ≈ 1) p/ zero barra escura vertical na dobra da lanterna!
    rCtx.strokeStyle = '#0b0d11';
    rCtx.lineWidth = 5;
    rCtx.strokeRect(3, 3, 506, 186);

    // emissiveMap: rubi puro contínuo (#e00c16) na metade inferior modulado pelas micro-estrias horizontais!
    rEmCtx.fillStyle = '#000000';
    rEmCtx.fillRect(0, 0, 512, 192);
    const reG = rEmCtx.createLinearGradient(0, 96, 0, 184);
    reG.addColorStop(0.0, '#680408');
    reG.addColorStop(0.42, '#e00c16');
    reG.addColorStop(0.64, '#e00c16');
    reG.addColorStop(1.0, '#5a0307');
    rEmCtx.fillStyle = reG;
    rEmCtx.fillRect(10, 96, 492, 88);
    for (const fx of [136, 344]) {
      const fE = rEmCtx.createRadialGradient(fx, 140, 8, fx, 140, 96);
      fE.addColorStop(0.0, 'rgba(255,28,36,0.42)');
      fE.addColorStop(1.0, 'rgba(220,12,20,0.0)');
      rEmCtx.fillStyle = fE;
      rEmCtx.fillRect(10, 96, 492, 88);
    }
    rEmCtx.fillStyle = 'rgba(18,1,3,0.32)';
    for (let y = 96; y < 184; y += 4) {
      rEmCtx.fillRect(10, y + 2, 492, 1.3);
    }
    rEmCtx.strokeStyle = '#000000';
    rEmCtx.lineWidth = 8;
    rEmCtx.strokeRect(5, 93, 502, 94);
  }
  const rearOpticsMap = new THREE.CanvasTexture(rOptC);
  rearOpticsMap.colorSpace = THREE.SRGBColorSpace;
  rearOpticsMap.anisotropy = aniso;
  const rearOpticsEmissiveMap = new THREE.CanvasTexture(rEmC);
  rearOpticsEmissiveMap.colorSpace = THREE.SRGBColorSpace;
  rearOpticsEmissiveMap.anisotropy = aniso;

  // --- D. Atlas Único 1024×256: Vidros Automotivos Fumê-Esverdeados (#0b161a, S2-C.18) + Vigia Traseiro HD c/ Serpentina + Lente Cristal!
  //     [u: 0.00..0.16] (px 0..164)   Laterais fumê-esverdeadas (#0b161a, alpha 1.0 -> opacity 0.72)
  //     [u: 0.16..0.32] (px 164..328) Para-brisa fumê-esverdeado (#0b161a, alpha 0.86 -> opacity 0.62)
  //     [u: 0.32..0.82] (px 328..840) Vigia traseiro 512×256 (#0b161a) c/ 11 filetes cobre-âmbar + 2 barras coletoras + black frit!
  //     [u: 0.82..1.00] (px 840..1024) Vidro óptico cristal estriado (emissive 0, opacity 0.16 via shader)
  const [glC, glCtx] = makeCanvas(1024, 256);
  if (glCtx) {
    glCtx.clearRect(0, 0, 1024, 256);
    // Faixa 1: Laterais fumê-esverdeado autêntico anos 90 (#0b161a)
    glCtx.fillStyle = 'rgba(11, 22, 26, 1.0)';
    glCtx.fillRect(0, 0, 164, 256);
    // Faixa 2: Para-brisa fumê-esverdeado (#0b161a)
    glCtx.fillStyle = 'rgba(11, 22, 26, 0.86)';
    glCtx.fillRect(164, 0, 164, 256);
    // Faixa 3: S2-C.16A Vigia traseiro 512×256 c/ SERPENTINA TÉRMICA FINA REALISTA (11 filetes 0.9 mm / 1.2 px, #a86832, opacity 0.32!)
    glCtx.fillStyle = 'rgba(11, 22, 26, 1.0)';
    glCtx.fillRect(328, 0, 512, 256);
    // Borda preta serigrafada discreta (black frit)
    glCtx.strokeStyle = 'rgba(4, 6, 10, 0.96)';
    glCtx.lineWidth = 10;
    glCtx.strokeRect(333, 5, 502, 246);
    // 2 barrinhas coletoras verticais sutis (1.0 mm / 1.0 px recuadas 2.5 cm da borracha: u = 0.06 e u = 0.94)
    const busL = 328 + Math.round(512 * 0.06);
    const busR = 328 + Math.round(512 * 0.94);
    const defY0 = Math.round(256 * 0.14);
    const defY1 = Math.round(256 * 0.86);
    glCtx.fillStyle = 'rgba(168, 104, 50, 0.36)'; // #a86832 sutil
    glCtx.fillRect(busL, defY0, 1, defY1 - defY0 + 1);
    glCtx.fillRect(busR, defY0, 1, defY1 - defY0 + 1);
    // 11 filetes horizontais ultrafinos realistas (1.2 px ≈ 0.9 mm real, cobre-âmbar discreto #a86832, opacity efetiva 0.32!)
    for (let i = 0; i < 11; i++) {
      const ly = defY0 + (i / 10) * (defY1 - defY0);
      glCtx.fillStyle = 'rgba(168, 104, 50, 0.56)'; // #a86832
      glCtx.fillRect(busL, ly, busR - busL, 1.2);
    }
    // Faixa 4: Vidro Óptico Cristal Estriado S2-C.20 (estrias verticais prismáticas finas e nítidas, opacity 0.14 via shader, emissive 0.0!)
    const crG = glCtx.createLinearGradient(840, 0, 1024, 256);
    crG.addColorStop(0.0, 'rgba(182, 194, 208, 1.0)');
    crG.addColorStop(0.5, 'rgba(206, 218, 230, 1.0)');
    crG.addColorStop(1.0, 'rgba(176, 188, 204, 1.0)');
    glCtx.fillStyle = crG;
    glCtx.fillRect(840, 0, 184, 256);
    for (let x = 842; x < 1024; x += 5) {
      glCtx.fillStyle = 'rgba(255, 255, 255, 0.44)';
      glCtx.fillRect(x, 0, 1.0, 256);
      glCtx.fillStyle = 'rgba(16, 22, 32, 0.36)';
      glCtx.fillRect(x + 2.5, 0, 1.0, 256);
    }
  }
  const glassLensTex = new THREE.CanvasTexture(glC);
  glassLensTex.colorSpace = THREE.SRGBColorSpace;
  glassLensTex.anisotropy = aniso;

  // --- D2. crystalFacetNormalTex (1024×256, THREE.NoColorSpace):
  //     [u: 0.00..0.82] = Neutro liso (128,128,255) para vidros fumê e vigia traseiro
  //     [u: 0.82..1.00] = Estrias prismáticas verticais afiadas + padrão de facetas Fresnel retangulares no centro!
  const [flC, flCtx] = makeCanvas(1024, 256);
  if (flCtx) {
    flCtx.fillStyle = 'rgb(128,128,255)';
    flCtx.fillRect(0, 0, 1024, 256);
    const xStart = 840;
    const wBand = 1024 - xStart;
    const img = flCtx.getImageData(xStart, 0, wBand, 256);
    const pxData = img.data;
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < wBand; x++) {
        // S2-C.13: estrias prismáticas verticais nítidas (passo 6 px sincronizado com o refletor!)
        const pPhase = (x / 6.0) % 1;
        const prismX = (pPhase < 0.5 ? pPhase * 4 - 1 : 3 - pPhase * 4) * 0.68;
        const nx = THREE.MathUtils.clamp(prismX, -0.78, 0.78);
        const ny = THREE.MathUtils.clamp(Math.sin(y * (Math.PI * 2) / 36.0) * 0.05, -0.18, 0.18);
        const nz = Math.sqrt(Math.max(0.05, 1.0 - nx * nx - ny * ny));
        const idx = (y * wBand + x) * 4;
        pxData[idx] = Math.round(128 + nx * 127);
        pxData[idx + 1] = Math.round(128 + ny * 127);
        pxData[idx + 2] = Math.round(128 + nz * 127);
        pxData[idx + 3] = 255;
      }
    }
    flCtx.putImageData(img, xStart, 0);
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
    // Sombra radial alongada sob a carroceria/assoalho (alpha max 0.86)
    aoCtx.save();
    aoCtx.translate(128, 256);
    aoCtx.scale(0.84, 1.82);
    const bellyG = aoCtx.createRadialGradient(0, 0, 22, 0, 0, 146);
    bellyG.addColorStop(0.0, 'rgba(1, 2, 4, 0.86)');
    bellyG.addColorStop(0.56, 'rgba(1, 2, 5, 0.72)');
    bellyG.addColorStop(0.84, 'rgba(2, 4, 8, 0.28)');
    bellyG.addColorStop(1.0, 'rgba(4, 7, 14, 0.0)');
    aoCtx.fillStyle = bellyG;
    aoCtx.beginPath();
    aoCtx.arc(0, 0, 146, 0, Math.PI * 2);
    aoCtx.fill();
    aoCtx.restore();

    // 4 manchas extra-densas exatamente sob os 4 pneus largos FLUSH (alpha 0.96)
    const wheelPoints: Array<[number, number]> = [
      [-1.485 * 0.5, zFrontAxle],
      [1.485 * 0.5, zFrontAxle],
      [-1.485 * 0.5, zRearAxle],
      [1.485 * 0.5, zRearAxle],
    ];
    for (let i = 0; i < wheelPoints.length; i++) {
      const [wx, wz] = wheelPoints[i];
      const cx = (0.5 + wx / shadowW) * 256;
      const cy = (0.5 + wz / shadowL) * 512;
      aoCtx.save();
      aoCtx.translate(cx, cy);
      aoCtx.scale(0.62, 1.12);
      const wg = aoCtx.createRadialGradient(0, 0, 3, 0, 0, 28);
      wg.addColorStop(0.0, 'rgba(0, 1, 3, 0.78)');
      wg.addColorStop(0.55, 'rgba(1, 2, 4, 0.48)');
      wg.addColorStop(1.0, 'rgba(2, 4, 8, 0.0)');
      aoCtx.fillStyle = wg;
      aoCtx.beginPath();
      aoCtx.arc(0, 0, 28, 0, Math.PI * 2);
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
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vGlassUv;`
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vGlassUv = uv;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vGlassUv;`
      )
      .replace(
        '#include <lights_physical_fragment>',
        `${SPECULAR_AA_GLSL}
        float glassIsLensPbr = step(0.82, vGlassUv.x);
        float glassIsAuxLensPbr = step(0.91, vGlassUv.x);
        float targetLensRough = mix(0.092, 0.095, glassIsAuxLensPbr);
        roughnessFactor = mix(roughnessFactor, targetLensRough, glassIsLensPbr);
        metalnessFactor = mix(metalnessFactor, 0.10, glassIsLensPbr);
        #include <lights_physical_fragment>`
      )
      .replace(
        '#include <opaque_fragment>',
        `float glassIsLens = step(0.82, vGlassUv.x);
        float glassIsAuxLens = step(0.91, vGlassUv.x);
        float glassNdv = clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);
        float glassFresnel = pow(1.0 - glassNdv, 3.0);
        float crystalFresnel = pow(1.0 - glassNdv, 2.4);
        // S2-C.18 / S2-C.20 / S2-C.21: Cabine fumê (#0b161a, op 0.72) vs. faróis principais (op 0.14, r 0.092) vs. milhas/neblinas (op 0.18, r 0.095)!
        float cabinAlpha = clamp(mix(diffuseColor.a, 0.86, glassFresnel), 0.62, 0.88);
        float mainLensAlpha = clamp(mix(0.14, 0.24, crystalFresnel), 0.14, 0.26);
        float auxLensAlpha = clamp(mix(0.18, 0.28, crystalFresnel), 0.18, 0.30);
        float lensAlpha = mix(mainLensAlpha, auxLensAlpha, glassIsAuxLens);
        diffuseColor.a = mix(cabinAlpha, lensAlpha, glassIsLens);
        // S2-C.16A: 11 filamentos cobre-âmbar ultrafinos (#a86832, 0.9 mm, opacity 0.32 — preservados sobre #0b161a!)
        vec3 defrosterTint = max(diffuseColor.rgb - vec3(0.015, 0.018, 0.022), vec3(0.0));
        float defrosterMask = clamp(max(defrosterTint.r, defrosterTint.g) * 4.0, 0.0, 1.0) * (1.0 - glassIsLens);
        outgoingLight += defrosterTint * 0.32 * (1.0 - glassIsLens);
        diffuseColor.a = mix(diffuseColor.a, max(diffuseColor.a, 0.78), defrosterMask * 0.32);
        // Reflexo nítido de céu/postes no vidro fumê-esverdeado (cabine preservada 100%)
        outgoingLight += vec3(0.46, 0.66, 0.74) * glassFresnel * (1.0 - glassIsLens) * 0.14;
        // Lente externa estriada: emissiveIntensity = 0.0 (ZERO clarão leitoso artificial; 100% leitura da parábola cromada + reflexo IBL 1.80!)
        outgoingLight *= mix(1.0, 1.09, glassIsLens);
        #include <opaque_fragment>`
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
  enableMetallicFlake = false,
  dampUltraMatteInterior = false,
  dampTireRubber = false
): T {
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWorldLightMap = rioGlobalLightUniforms.uWorldLightMap;
    shader.uniforms.uWorldLightMin = rioGlobalLightUniforms.uWorldLightMin;
    shader.uniforms.uWorldLightInvSize = rioGlobalLightUniforms.uWorldLightInvSize;
    shader.uniforms.uMoonDir = rioGlobalLightUniforms.uMoonDir;

    const bevelVaryDecl = enableMetallicFlake ? 'varying mediump float vCadBevelMask;' : '';
    const bevelAttrDecl = enableMetallicFlake ? 'attribute float aBevelMask;\nvarying mediump float vCadBevelMask;' : '';
    const bevelVertAssign = enableMetallicFlake ? 'vCadBevelMask = aBevelMask;' : '';
    const bevelRoughClamp = enableMetallicFlake
      ? `\n#ifdef USE_CLEARCOAT\n        material.clearcoatRoughness = max(material.clearcoatRoughness, mix(0.095, 0.28, vCadBevelMask));\n#endif`
      : '';

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying highp vec3 vCadWorldPos;
        varying mediump vec3 vCadWorldNormal;
        varying mediump vec2 vCadFlakeUv;
        ${bevelAttrDecl}`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vCadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vCadWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
        vCadFlakeUv = uv;
        ${bevelVertAssign}`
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

    const tirePreBathDamp = dampTireRubber
      ? `
          // S2-C.15C: Pneu (u < 0.44) calibrado para envMapIntensity = 0.22 (0.22 / 1.52 = 0.145) e ZERO halo especular esbranquiçado!
          mediump float cadIsTire = 1.0 - step(0.44, vCadFlakeUv.x);
          reflectedLight.indirectSpecular *= mix(1.0, 0.145, cadIsTire);
          reflectedLight.indirectDiffuse *= mix(1.0, 0.35, cadIsTire);
          mediump float cadBathSpecScale = 1.0 - cadIsTire;
          mediump float cadBathRimScale = 1.0 - cadIsTire;`
      : `
          mediump float cadBathSpecScale = 1.0;
          mediump float cadBathRimScale = 1.0;`;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform mediump vec3 uMoonDir;
        varying highp vec3 vCadWorldPos;
        varying mediump vec3 vCadWorldNormal;
        varying mediump vec2 vCadFlakeUv;
        ${bevelVaryDecl}
        ${getWorldLightSampleGLSL()}`
      )
      .replace(
        '#include <lights_physical_fragment>',
        `${SPECULAR_AA_GLSL}${flakeRoughBlock}\n#include <lights_physical_fragment>${bevelRoughClamp}`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          ${tirePreBathDamp}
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
          reflectedLight.indirectSpecular += vec3(1.0, 0.78, 0.48) * (warmSignal * (coatSpec * ${specSheenGain.toFixed(3)} + fresSoft * ${(specSheenGain * 0.24).toFixed(3)})) * cadBathSpecScale;
          reflectedLight.indirectSpecular += vec3(0.42, 0.58, 0.86) * (moonSpec * trackActivity * ${(specSheenGain * 0.34).toFixed(3)}) * cadBathSpecScale;${flakeGlintBlock}

          // 4. Rim Fresnel sutil neutro/quente preservando 100% da cor da carroceria no Showroom
          reflectedLight.indirectSpecular += mix(vec3(0.22, 0.24, 0.28), vec3(0.16, 0.26, 0.44), trackActivity) * (fresSoft * ${skyRimGain.toFixed(3)}) * cadBathRimScale;
          ${
            dampUltraMatteInterior
              ? `{
            float cadIsDeadMatte = step(0.94, vCadFlakeUv.x);
            float cadIsInterior = step(0.84, vCadFlakeUv.x) * (1.0 - cadIsDeadMatte);
            // S2-C.21: Calibra preto acetinado escuro (Coluna B + borrachas #101318 em u ∈ [0.33..0.66]) para envMapIntensity efetivo ≈ 0.45 (0.45 / 1.35 = 0.333), sem apagar filete vermelho nem kit grafite!
            float cadInSatinBand = step(0.33, vCadFlakeUv.x) * (1.0 - step(0.66, vCadFlakeUv.x));
            float cadDarkLum = dot(diffuseColor.rgb, vec3(0.3333));
            float cadIsDarkSatin = cadInSatinBand * (1.0 - smoothstep(0.03, 0.07, cadDarkLum));
            reflectedLight.indirectSpecular *= mix(1.0, 0.333, cadIsDarkSatin);
            reflectedLight.indirectDiffuse *= mix(1.0, 0.78, cadIsDarkSatin);
            reflectedLight.indirectDiffuse *= mix(1.0, 0.14, cadIsInterior);
            reflectedLight.indirectSpecular *= mix(1.0, 0.06, cadIsInterior);
            // S2-C.22B: Fendas da tampa do porta-malas 100% preto fosco puro (#050608, roughness 1.0, metalness 0.0, envMapIntensity 0.0, clearcoat 0.0 -> ZERO brilho claro/rosa!)
            reflectedLight.directSpecular *= (1.0 - cadIsDeadMatte);
            reflectedLight.indirectSpecular *= (1.0 - cadIsDeadMatte);
            reflectedLight.directDiffuse *= mix(1.0, 0.18, cadIsDeadMatte);
            reflectedLight.indirectDiffuse *= mix(1.0, 0.06, cadIsDeadMatte);
          }`
              : ''
          }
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
  const Rw = VISUAL_RW_M; // S2-C.08: 0.305 m!
  // Pneu esportivo largo FLUSH (WtVis = 0.215 m -> halfW = 0.1075 m, borda externa ±0.850 m!)
  const halfW = VISUAL_TIRE_WIDTH_M * 0.5;
  const rRim = 0.205; // S2-C.08: Aro BBS 15" com tala funda polida!
  const rBead = rRim * 0.94;
  const sideBulgeW = halfW * 1.030;

  // 1. Pneu LatheGeometry 48 segs (múltiplo de 4 -> silhueta 100% redonda, vértice crava EXATO em y = -Rw => yTireMin === 0.00000 m!)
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
  const tireGeo = new THREE.LatheGeometry(tireProfile, 48);
  tireGeo.rotateZ(-Math.PI * 0.5); // eixo de rotação = X
  parts.push(setGeometryUvRect(tireGeo, 0.02, 0.02, 0.42, 0.98));

  // 2. Tala externa polida cromada BBS SUPER FUNDA (depth = 0.072 m — 48 segs perfeitamente redonda!)
  const outerRimX = halfW * 0.94;
  const dishX = outerRimX - 0.072; // 72 mm de tala polida profunda esportiva!
  const lipProfile: THREE.Vector2[] = [
    new THREE.Vector2(rRim * 1.012, outerRimX),
    new THREE.Vector2(rRim * 0.968, outerRimX + 0.006),
    new THREE.Vector2(rRim * 0.936, outerRimX - 0.015),
    new THREE.Vector2(rRim * 0.892, dishX + 0.022),
    new THREE.Vector2(rRim * 0.852, dishX),
  ];
  const lipGeo = new THREE.LatheGeometry(lipProfile, 48);
  lipGeo.rotateZ(sideSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  parts.push(setGeometryUvRect(lipGeo, 0.46, 0.04, 0.62, 0.96));

  // 3. Cavidade escura profunda atrás da malha BBS (dá contraste real de profundidade aos raios!)
  const pocketDisk = new THREE.CircleGeometry(rRim * 0.86, 24);
  pocketDisk.rotateY(sideSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
  pocketDisk.translate(sideSign * (dishX - 0.014), 0, 0);
  parts.push(setGeometryUvRect(pocketDisk, 0.66, 0.02, 0.82, 0.26));

  // 4. Anel interno de suporte da malha + calota central hexagonal BBS
  const meshOuterRing = new THREE.TorusGeometry(rRim * 0.84, 0.0075, 5, 24);
  meshOuterRing.rotateY(Math.PI * 0.5);
  meshOuterRing.translate(sideSign * (dishX + 0.004), 0, 0);
  parts.push(setGeometryUvRect(meshOuterRing, 0.66, 0.40, 0.82, 0.94));

  const centerHub = new THREE.CylinderGeometry(rRim * 0.30, rRim * 0.34, 0.022, 16);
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

const VISUAL_RW_M = 0.305;
const VISUAL_TIRE_WIDTH_M = 0.215;
const VISUAL_TRACK_FRONT_M = 1.485; // outer tire x = ±0.8500 m (flush sob moldura grafite ±0.864 m!)
const VISUAL_TRACK_REAR_M = 1.485;  // outer tire x = ±0.8500 m (flush sob moldura grafite ±0.864 m!)

function computeArchEnvelope(spec: CarBlueprintSpec): ArchEnvelope {
  const zFrontTip = -spec.L * 0.5;
  const zFrontAxle = zFrontTip + spec.FO;
  const zRearAxle = zFrontAxle + spec.WB;
  const zMidWB = (zFrontAxle + zRearAxle) * 0.5;
  const yHub = VISUAL_RW_M;
  // S2-C.08: Arco justo R_arch = Rw + 0.030 m = 0.335 m, concêntrico ao cubo y = 0.305 m!
  const archRadiusM = VISUAL_RW_M + 0.030;
  const archCenterY = yHub;
  const steerRad = THREE.MathUtils.degToRad(spec.telemetry.maxSteerDeg);
  const halfWt = VISUAL_TIRE_WIDTH_M * 0.5;
  const minInnerTireX =
    VISUAL_TRACK_FRONT_M * 0.5 - halfWt * Math.cos(steerRad) - VISUAL_RW_M * Math.sin(steerRad);
  const xWellInner = Math.max(0.38, minInnerTireX - 0.045);

  const tireTopZSteered = VISUAL_RW_M * Math.cos(steerRad) + halfWt * Math.sin(steerRad);
  const radialClearance = archRadiusM - Math.max(VISUAL_RW_M, tireTopZSteered);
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
  const bevelMasks: number[] = [];
  const indices: number[] = [];

  const pushVert = (p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, bevelMask = 0): number => {
    const id = positions.length / 3;
    positions.push(p.x, p.y, p.z);
    normals.push(n.x, n.y, n.z);
    uvs.push(
      uvRect[0] + u * (uvRect[2] - uvRect[0]),
      uvRect[1] + v * (uvRect[3] - uvRect[1])
    );
    bevelMasks.push(bevelMask);
    return id;
  };

  for (let iv = 0; iv <= vSegs; iv++) {
    const v = iv / vSegs;
    for (let iu = 0; iu <= uSegs; iu++) {
      const u = iu / uSegs;
      const k = iv * cols + iu;
      pushVert(evalPos[k], evalNrm[k], u, v, 0);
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

  // Adiciona chanfro curvo de 2 SEGMENTOS SUAVES (r=4mm) + retorno interno mergulhando na sombra da fenda!
  const addEdgeFlange = (edgeSamples: Array<{ k: number; innerK: number; u: number; v: number }>) => {
    if (edgeSamples.length < 2) return;
    const baseIds: number[] = [];
    const ringMidIds: number[] = [];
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
      const d = tmpOut.dot(n0);
      tmpOut.addScaledVector(n0, -d);
      if (tmpOut.lengthSq() < 1e-8) {
        tmpOut.set(1, 0, 0);
      } else {
        tmpOut.normalize();
      }
      outDirs.push(tmpOut.clone());

      // Anel 0: tangente contínua à face do painel
      const nEdge0 = n0.clone().multiplyScalar(0.96).addScaledVector(tmpOut, 0.28).normalize();
      baseIds.push(pushVert(p0, nEdge0, s.u, s.v, 0.35));

      // Anel intermediário (45° do arco de raio bevelR) -> 2 segmentos suaves sem faceta visível!
      const pMid = p0.clone().addScaledVector(tmpOut, bevelR * 0.34).addScaledVector(n0, -bevelR * 0.26);
      const nMid = n0.clone().multiplyScalar(0.707).addScaledVector(tmpOut, 0.707).normalize();
      ringMidIds.push(pushVert(pMid, nMid, s.u, s.v, 0.85));

      // Anel 1: término do arco suave (90° — clearcoatRoughness 0.28 elimina pontilhado especular na fenda!)
      const p1 = p0.clone().addScaledVector(tmpOut, bevelR * 0.62).addScaledVector(n0, -bevelR * 0.88);
      const n1 = n0.clone().multiplyScalar(0.24).addScaledVector(tmpOut, 0.97).normalize();
      ring1Ids.push(pushVert(p1, n1, s.u, s.v, 1.0));

      // Anel 2: retorno interno mergulhando na sombra preta do núcleo!
      const p2 = p0.clone().addScaledVector(tmpOut, bevelR * 0.70).addScaledVector(n0, -returnD);
      const n2 = tmpOut.clone().multiplyScalar(0.96).addScaledVector(n0, -0.28).normalize();
      ring2Ids.push(pushVert(p2, n2, s.u, s.v, 1.0));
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
      pushOrientedQuad(baseIds[i], baseIds[i + 1], ringMidIds[i], ringMidIds[i + 1], outAvg);
      pushOrientedQuad(ringMidIds[i], ringMidIds[i + 1], ring1Ids[i], ring1Ids[i + 1], outAvg);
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
  g.setAttribute('aBevelMask', new THREE.BufferAttribute(new Float32Array(bevelMasks), 1));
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

  // Paleta S2-C.07: Vermelho Colorado dielétrico clearcoat + Grafite Automotivo Escuro (#3f4652) + Núcleo #07090d
  const coreDarkHex = 0x07090d;     // Núcleo estrutural recuado -16 mm atrás das fendas de 7 mm
  const skirtTitanHex = 0x3f4652;   // Grafite Automotivo Escuro Acetinado (roughness 0.34, metalness 0.18)
  const beltMoldingHex = 0x14171c;  // Borrachão/friso preto fosco contínuo
  const gtiPinstripeHex = 0xc82026; // Filete vermelho GTI em relevo (0.010 m)
  const windowTrimHex = 0x111419;   // Molduras pretas das janelas em buildSweptStrip
  const wingHex = 0x15181e;         // Aerofólio com perfil de asa real
  const wheelWellHex = 0x06080b;    // Caixas de roda internas 100% fechadas

  const arch = computeArchEnvelope(spec);
  // S2-C.26: Altura realista de fábrica "em pezinho" do Gol GTI 93 (+1.8 cm frente / +2.5 cm traseira sobre os eixos; rake +7 mm!)
  // Rodas permanecem estritamente em yMin = 0.00000 m; vãos reais: saia ~0.160-0.163 m, arco ~4.8-5.5 cm!
  const STANCE_LIFT_FRONT_M = 0.018;
  const STANCE_LIFT_REAR_M = 0.025;
  const L = spec.L; // 3.849 m
  const halfWDoor = 0.840;   // S2-C.07: W_body = 1.680 m (postura esportiva plantada!)
  const halfWFlares = 0.870; // S2-C.07: W_flares = 1.740 m (+3.0 cm de musculatura real acima do friso!)
  const W_FLARES = halfWFlares * 2;
  const yRoofEdge = 1.210;   // S2-C.14: -3.5 cm para proporção esportiva real (fim da silhueta alta de Uno!)
  const yRoofCenter = 1.235; // S2-C.14: coroamento transversal +2.5 cm (W_roof = 1.410 m / H = 1.235 m!)
  const H_ROOF = yRoofCenter;
  const halfWRoof = 0.705;   // S2-C.14: W_roof = 1.410 m (W_roof/W_body = 0.8393 ≈ 0.84 — caixa larga do Gol!)
  const zFront = -L * 0.5;
  const zRear = L * 0.5;
  const sillY = 0.135;
  const sToZ = (s: number): number => arch.zMidWB - s;

  // Referencial longitudinal s centrado no entre-eixos (concêntrico aos cubos reais ±1.179 m)
  const sFrontAxle = arch.zMidWB - arch.zFrontAxle; // +1.179 m
  const sRearAxle = arch.zMidWB - arch.zRearAxle;   // -1.179 m
  const sNose = 1.880;
  const sFrontBumper = sNose + 0.024; // S2-C.12: +2.4 cm exatos à frente de sNose (fim do queixo!)
  const FASCIA_TILT_RAD = THREE.MathUtils.degToRad(7.0); // S2-C.13: faceamento contínuo 7.0° para trás!
  const FASCIA_TILT_TAN = Math.tan(FASCIA_TILT_RAD);
  const Y_FASCIA_BASE = 0.435; // S2-C.14: topo do para-choque baixado em -2.0 cm (Y_KIT_TOP = 0.435 m!)
  const sHoodFront = sNose - (0.643 - Y_FASCIA_BASE) * FASCIA_TILT_TAN; // 1.8545 m (alinhamento exato ao topo 0.643 m da faixa 15.8 cm!)
  const sHoodRear = 0.7585;           // S2-C.12: fenda física fina de 3.5 mm antes da churrasqueira (0.755)!
  const sCowl = 0.755;
  const sFenderRear = 0.734;          // S2-C.12: fenda física fina de 4.0 mm antes da porta (0.730)!
  const sDoorFront = 0.730;
  const sDoorRear = -0.450;           // S2-C.08: Coluna B -0.20 m -> porta 1.180 m (59.2% do vidro lateral!)
  const sQuarterStart = -0.454;       // S2-C.12: fenda física fina de 4.0 mm atrás da porta (-0.450)!
  const sQuarterEnd = -1.7765;        // S2-C.12: fenda física fina de 3.5 mm antes da tampa (-1.780)!
  const sRoofFront = 0.320;
  const sRoofMid = -0.380;
  const sRoofRear = -1.080;           // comprimento do teto = 1.400 m!
  const sRearPanel = -1.780;
  const sHatchGlassEnd = sRearPanel;  // S2-C.13: deckLip = 0.000 m — ZERO prateleira vermelha abaixo do aerofólio!
  const sRearBumper = sRearPanel - 0.026; // S2-C.12: +2.6 cm exatos atrás de sRearPanel!

  const yMoldingBot = 0.425; // S2-C.14: rebaixado acompanhando o body kit
  const yMoldingTop = 0.452; // S2-C.14: rebaixado acompanhando o body kit
  const yNoseTop = 0.662;    // S2-C.14: capô em cunha reta casando com topo dos faróis (0.643 m + 3.5 mm folga)!
  const zNose = sToZ(sNose);
  const evalFrontFasciaZ = (y: number): number => zNose + (y - Y_FASCIA_BASE) * FASCIA_TILT_TAN;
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
    // Vinco de ombro estampado (+1.5 cm) em y = 0.78 -> 0.84 m dobrando em chanfro luminoso contínuo
    const crease = Math.exp(-Math.pow((t - 0.82) / 0.115, 2)) * 0.015;
    // Leve recolhimento superior na linha de cintura (tumblehome inicia suave)
    const topTuck = smoothstep(0.82, 1.0, t) * 0.024;
    return baseW + belly + crease - topTuck;
  };

  // Constantes globais do Body Kit S2-C.24 (Y_KIT_TOP = 0.435 m, Y_PINSTRIPE = 0.420 m, Y_SKIRT_BOTTOM = 0.140 m — 0.0 mm de degrau em 360°!)
  const HALF_W_KIT = 0.862;
  const Y_KIT_TOP = 0.435;
  const Y_PINSTRIPE = 0.420;
  const Y_SKIRT_BOTTOM = 0.140;

  // Função ÚNICA analítica de normal e superfície lateral C1 (para-lama, porta, lateral traseira e base da Coluna C!)
  const evalBodySideNormal = (s: number, y: number, side: -1 | 1): THREE.Vector3 => {
    const epsS = 0.010, epsY = 0.010;
    const dxds = (evalSideX(s + epsS, y) - evalSideX(s - epsS, y)) / (2 * epsS);
    const dxdy = (evalSideX(s, y + epsY) - evalSideX(s, y - epsY)) / (2 * epsY);
    // Outward normal para AMBOS os lados (side = ±1): dP/ds=(side*dxds,0,-1), dP/dy=(side*dxdy,1,0) => (side, -dxdy, dxds)
    return new THREE.Vector3(side, -dxdy, dxds).normalize();
  };
  const evalBodySideSurface = (s: number, y: number, side: -1 | 1): BeveledPatchEval => {
    const x0 = evalSideX(s, y);
    const z0 = sToZ(s);
    return { pos: new THREE.Vector3(side * x0, y, z0), normal: evalBodySideNormal(s, y, side) };
  };
  const evalSideSurface = evalBodySideSurface;

  // S2-C.22: Perfil longitudinal compartilhado entre capô (x = ±0.686 m) e para-lamas (x = ±0.690 m):
  //          cunha linear firme de 0.840 m (sCowl) até 0.6645 m (sHoodFront - 0.018 m), encerrando em
  //          micro-chanfro estampado r = 1.8 cm (2 faixas: 0° / 45° / 90°) -> y = 0.6465 m (folga EXATA 3.5 mm sobre faróis 0.643 m!).
  const HOOD_HALF_W = 0.686;
  const FENDER_INNER_X = 0.690; // 4.0 mm de fenda limpa até HOOD_HALF_W (0.0 mm de degrau vertical!)
  const R_CHAMFER_HOOD_FENDER = 0.018; // S2-C.22: micro-chanfro estampado r = 1.8 cm (2 faixas)
  const R_CHAMFER_ROOF = 0.020;        // S2-C.22: micro-chanfro estampado r = 2.0 cm (2 faixas)
  const R_CHAMFER_REAR = 0.018;        // S2-C.22: micro-chanfro estampado r = 1.8 cm (2 faixas)
  const R_CHAMFER_BUMPER = 0.022;      // S2-C.22: micro-chanfro estampado r = 2.2 cm (2 faixas)
  const evalHoodTopY = (s: number): number => {
    const sDropStart = sHoodFront - R_CHAMFER_HOOD_FENDER;
    if (s <= sDropStart) {
      const t = THREE.MathUtils.clamp((s - sCowl) / Math.max(0.05, sDropStart - sCowl), 0, 1);
      return THREE.MathUtils.lerp(0.840, 0.6645, t);
    }
    const u = THREE.MathUtils.clamp((s - sDropStart) / R_CHAMFER_HOOD_FENDER, 0, 1);
    const drop = 1.0 - Math.sqrt(Math.max(0, 1.0 - u * u));
    return 0.6645 - drop * R_CHAMFER_HOOD_FENDER;
  };
  // S2-C.21: Campo vetorial analítico ÚNICO (Float32Array) unificado na dobra Capô <-> Topos dos 2 Para-lamas
  //          (nx = 0.10 * (x / halfWDoor), ny = cos(pitchHood), nz = -sin(pitchHood) -> iluminação contínua 0.0° na dobra!)
  const evalHoodFenderTopNormal = (x: number, s: number): THREE.Vector3 => {
    const eps = 0.004;
    const sClamped = THREE.MathUtils.clamp(s, sCowl, sHoodFront);
    const sA = Math.max(sCowl, sClamped - eps);
    const sB = Math.min(sHoodFront, sClamped + eps);
    const dyds = (evalHoodTopY(sB) - evalHoodTopY(sA)) / Math.max(1e-4, sB - sA);
    const pitchHood = Math.atan2(-dyds, 1.0);
    const nx = 0.10 * (x / halfWDoor);
    return new THREE.Vector3(nx, Math.cos(pitchHood), -Math.sin(pitchHood)).normalize();
  };
  const evalHoodPlaneNormal = evalHoodFenderTopNormal;
  // S2-C.19: Campo vetorial analítico ÚNICO do Teto e topo das Longarinas (sem quebra nas bordas!)
  const L_ROOF = sRoofFront - sRoofRear; // 1.400 m
  const evalRoofAnalyticNormal = (x: number, s: number): THREE.Vector3 => {
    const nx = 0.06 * (x / halfWRoof);
    const nz = -0.03 * ((s - sRoofMid) / L_ROOF);
    return new THREE.Vector3(nx, 1.0, nz).normalize();
  };
  // Helper S2-C.19: trava normais analíticas Float32Array em todos os vértices externos (incluindo borda de emenda aBevelMask < 0.45!)
  const lockAnalyticNormals = (
    g: THREE.BufferGeometry,
    evalN: (x: number, y: number, z: number) => THREE.Vector3,
    maxBevelMask = 0.45
  ): THREE.BufferGeometry => {
    const pAttr = g.getAttribute('position');
    const nAttr = g.getAttribute('normal');
    const mAttr = g.getAttribute('aBevelMask');
    const nArr = new Float32Array(pAttr.count * 3);
    for (let i = 0; i < pAttr.count; i++) {
      if (!mAttr || mAttr.getX(i) < maxBevelMask) {
        const nA = evalN(pAttr.getX(i), pAttr.getY(i), pAttr.getZ(i));
        nArr[i * 3] = nA.x;
        nArr[i * 3 + 1] = nA.y;
        nArr[i * 3 + 2] = nA.z;
      } else {
        nArr[i * 3] = nAttr.getX(i);
        nArr[i * 3 + 1] = nAttr.getY(i);
        nArr[i * 3 + 2] = nAttr.getZ(i);
      }
    }
    g.setAttribute('normal', new THREE.BufferAttribute(nArr, 3));
    return g;
  };

  // Helper S2-C.22: Construtor de micro-chanfro estampado de 2 faixas (3 anéis: 0° / 45° / 90°)
  // com normais analíticas interpoladas em Float32Array (NEVER calls computeVertexNormals!), FrontSide CCW e Uint16Array!
  const buildAnalyticMicroChamferStrip = (
    uSegs: number,
    vSegs: number,
    evalPt: (u: number, v: number) => BeveledPatchEval,
    outwardRef: Pt3
  ): THREE.BufferGeometry => {
    const cols = uSegs + 1;
    const rows = vSegs + 1;
    const vCount = cols * rows;
    const positions = new Float32Array(vCount * 3);
    const normals = new Float32Array(vCount * 3);
    const uvs = new Float32Array(vCount * 2);
    for (let j = 0; j < rows; j++) {
      const v = j / vSegs;
      for (let i = 0; i < cols; i++) {
        const u = i / uSegs;
        const idx = j * cols + i;
        const ev = evalPt(u, v);
        positions[idx * 3] = ev.pos.x;
        positions[idx * 3 + 1] = ev.pos.y;
        positions[idx * 3 + 2] = ev.pos.z;
        const nLen = Math.hypot(ev.normal.x, ev.normal.y, ev.normal.z) || 1;
        normals[idx * 3] = ev.normal.x / nLen;
        normals[idx * 3 + 1] = ev.normal.y / nLen;
        normals[idx * 3 + 2] = ev.normal.z / nLen;
        uvs[idx * 2] = u;
        uvs[idx * 2 + 1] = v;
      }
    }
    // Determina orientação global CCW contra outwardRef no quad central
    const ci = Math.floor(uSegs * 0.5);
    const cj = Math.floor(vSegs * 0.5);
    const qa = cj * cols + ci;
    const qb = qa + 1;
    const qc = (cj + 1) * cols + ci;
    const e1x = positions[qb * 3] - positions[qa * 3];
    const e1y = positions[qb * 3 + 1] - positions[qa * 3 + 1];
    const e1z = positions[qb * 3 + 2] - positions[qa * 3 + 2];
    const e2x = positions[qc * 3] - positions[qa * 3];
    const e2y = positions[qc * 3 + 1] - positions[qa * 3 + 1];
    const e2z = positions[qc * 3 + 2] - positions[qa * 3 + 2];
    const cnx = e1y * e2z - e1z * e2y;
    const cny = e1z * e2x - e1x * e2z;
    const cnz = e1x * e2y - e1y * e2x;
    const flip = cnx * outwardRef[0] + cny * outwardRef[1] + cnz * outwardRef[2] < 0;

    const indices = new Uint16Array(uSegs * vSegs * 6);
    let ptr = 0;
    for (let j = 0; j < vSegs; j++) {
      for (let i = 0; i < uSegs; i++) {
        const a = j * cols + i;
        const b = a + 1;
        const c = (j + 1) * cols + i;
        const d = c + 1;
        if (!flip) {
          indices[ptr++] = a; indices[ptr++] = b; indices[ptr++] = d;
          indices[ptr++] = a; indices[ptr++] = d; indices[ptr++] = c;
        } else {
          indices[ptr++] = a; indices[ptr++] = d; indices[ptr++] = b;
          indices[ptr++] = a; indices[ptr++] = c; indices[ptr++] = d;
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setIndex(new THREE.BufferAttribute(indices, 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  };

  // Superfície paramétrica ÚNICA de estufa lateral (compartilhada por vidro lateral, borracha, Coluna B e Coluna C!)
  const evalGreenhouseSide = (s: number, y: number, side: -1 | 1): THREE.Vector3 => {
    const yBelt = evalBeltY(s);
    const xBelt = evalSideX(s, yBelt);
    const roofEdge = evalRoofEdgeAtS(s);
    const tY = THREE.MathUtils.clamp((y - yBelt) / Math.max(0.05, roofEdge.yEdge - yBelt), 0, 1);
    const x = THREE.MathUtils.lerp(xBelt, roofEdge.halfW, tY);
    return new THREE.Vector3(side * x, y, sToZ(s));
  };
  const evalGreenhouseNormal = (s: number, y: number, side: -1 | 1): THREE.Vector3 => {
    const e = 0.010;
    const p0 = evalGreenhouseSide(s, y, side);
    const ps = evalGreenhouseSide(s + e, y, side).sub(p0);
    const py = evalGreenhouseSide(s, y + e, side).sub(p0);
    const n = new THREE.Vector3().crossVectors(py, ps).normalize();
    if (n.x * side < 0) n.negate();
    return n;
  };

  // Capô em cunha S2-C.22: superfície plana/coroada até sHoodFront - R_CHAMFER_HOOD_FENDER (1.8 cm antes da testa!)
  // seguida pelo micro-chanfro frontal estampado de 2 faixas (r = 1.8 cm, 0° / 45° / 90°)!
  const sHoodRearExt = sHoodRear - 0.010;
  const sHoodNoseStart = sHoodFront - R_CHAMFER_HOOD_FENDER;
  const evalHoodCrownAt = (x: number, vFull: number): number => {
    const ax = Math.abs(x);
    const noseCrownFade = 1.0 - smoothstep(0.80, 1.0, vFull);
    let dy = (1 - Math.pow(ax / HOOD_HALF_W, 2)) * 0.012 * noseCrownFade;
    const ridgeDist = Math.abs(ax - 0.42);
    const ridgeProf = 1.0 - smoothstep(0.016, 0.036, ridgeDist);
    const fadeEnd = 1.0 - 0.050 / (sHoodFront - sHoodRearExt);
    const ridgeMask = ridgeProf * smoothstep(0.03, 0.11, vFull) * smoothstep(1.0, fadeEnd - 0.07, vFull);
    dy += ridgeMask * 0.012;
    return dy;
  };
  const evalHoodSurface = (u: number, v: number): BeveledPatchEval => {
    const s = THREE.MathUtils.lerp(sHoodRearExt, sHoodNoseStart, v);
    const vFull = (s - sHoodRearExt) / (sHoodFront - sHoodRearExt);
    const x = THREE.MathUtils.lerp(-HOOD_HALF_W, HOOD_HALF_W, u);
    const y = evalHoodTopY(Math.max(sCowl, s)) + evalHoodCrownAt(x, vFull);
    const p = new THREE.Vector3(x, y, sToZ(s));
    return { pos: p, normal: evalHoodPlaneNormal(x, s) };
  };

  // Teto com dupla curvatura sutil (+2.5 cm transversal, +0.3 cm longitudinal) + normal analítica contínua S2-C.19!
  // Âncoras compartilhadas exatas com P1 (±0.705, 1.210, sRoofFront) e P2 (±0.700, 1.207, sRoofRear)
  const evalRoofSurface = (u: number, v: number): BeveledPatchEval => {
    const s = THREE.MathUtils.lerp(sRoofFront, sRoofRear, v);
    const tX = u * 2 - 1;
    const halfW = THREE.MathUtils.lerp(0.705, 0.700, v);
    const x = tX * halfW;
    const crownX = (1 - tX * tX) * 0.025;
    const crownZ = Math.sin(v * Math.PI) * 0.003;
    const yBase = THREE.MathUtils.lerp(1.210, 1.207, v);
    const y = yBase + crownX + crownZ;
    return { pos: new THREE.Vector3(x, y, sToZ(s)), normal: evalRoofAnalyticNormal(x, s) };
  };

  // Estufa: posição das bordas da cabine alinhada exatamente às âncoras P1/P2 (W_roof = 1.410 m, yRoofEdge = 1.210 m!)
  const evalRoofEdgeAtS = (s: number): { yEdge: number; halfW: number } => {
    const vv = THREE.MathUtils.clamp((sRoofFront - s) / (sRoofFront - sRoofRear), 0, 1);
    return {
      yEdge: THREE.MathUtils.lerp(1.210, 1.207, vv) + Math.sin(vv * Math.PI) * 0.003,
      halfW: THREE.MathUtils.lerp(0.705, 0.700, vv),
    };
  };

  // ---- Shadow bounds & texturas procedurais ----
  const shadowW = W_FLARES + 0.48;
  const shadowL = L + 0.55;
  const texBundle = createProceduralCarTextures(
    'GLG-1993',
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
      normalMap: texBundle.paintNormalMap,
      normalScale: new THREE.Vector2(0.16, 0.16),
      roughness: 0.24,      // S2-C.07: dielétrica clearcoat real (sem roughnessMap escura)
      metalness: 0.09,      // S2-C.07: fim da aparência plástica/metálica excessiva!
      clearcoat: 1.0,
      clearcoatRoughness: 0.095,
      envMapIntensity: 1.95,
      side: THREE.FrontSide,
    }),
    'cad_car_paint_gti93_s2c07',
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
      roughness: 1.0, // [0.34..0.86] >= 0.092
      metalness: 1.0, // [0.00..0.18] Grafite Automotivo Escuro Acetinado!
      envMapIntensity: 1.35,
      side: THREE.FrontSide,
    }),
    'cad_car_saia_trim_gti93_s2c22b',
    0.24,
    0.28,
    0.12,
    0.04,
    false,
    true
  );

  // S2-C.18: Vidro automotivo fumê-esverdeado (#0b161a no atlas glassLensTex p/ preservar serpentina #a86832 e lentes cristal 0.16!)
  //          opacity: 0.72, roughness: 0.095, metalness: 0.15, envMapIntensity: 1.65, transmission: 0, depthWrite: false!
  const glassMaterial = applyGlassSpecularAA(
    new THREE.MeshPhysicalMaterial({
      map: texBundle.glassLensTex,
      normalMap: texBundle.opticsFlutedNormalMap,
      normalScale: new THREE.Vector2(0.85, 0.15),
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      roughness: 0.095,
      metalness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.095,
      envMapIntensity: 1.65,
      transmission: 0,
      side: THREE.FrontSide,
    }),
    'car-glass-crystal-v10-s2c20'
  );

  const frontLightMat = new THREE.MeshStandardMaterial({
    map: texBundle.frontOpticsBadgesMap,
    emissiveMap: texBundle.frontOpticsBadgesEmissiveMap,
    roughnessMap: texBundle.frontOpticsBadgesRoughMap,
    metalnessMap: texBundle.frontOpticsBadgesMetalMap,
    color: 0xffffff,
    emissive: 0xfff4d8,
    emissiveIntensity: 0.45, // S2-C.20: 0.45 refletor parabólico showroom / 0.95 pista noturna via setLightingState!
    roughness: 1.0, // [0.11..0.92] >= 0.092
    metalness: 1.0,
    envMapIntensity: 1.95,
    side: THREE.FrontSide,
  });

  const rearLightMat = new THREE.MeshStandardMaterial({
    map: texBundle.rearOpticsMap,
    emissiveMap: texBundle.rearOpticsEmissiveMap,
    color: 0xffffff,
    emissive: 0xe00c16,
    emissiveIntensity: 1.05, // S2-C.10: 0.58 showroom / 1.05 pista / 2.45 freio!
    roughness: 0.13,
    metalness: 0.12,
    envMapIntensity: 1.45,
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
      roughness: 1.0, // S2-C.15C: pneu 0.88 / aro 0.14 (>= 0.092!)
      metalness: 1.0, // pneu 0.00 / aro 0.92
      envMapIntensity: 1.52, // pneu atenuado no shader para EXATO 0.22 (0 draw call extra!)
      side: THREE.FrontSide,
    }),
    'cad_car_wheel_bbs14_s2c15c',
    0.22,
    0.34,
    0.22,
    0.24,
    false,
    false,
    true
  );

  // Acumuladores por material -> consolidação em EXATAMENTE 12 DRAW CALLS!
  const paintParts: THREE.BufferGeometry[] = [];
  const saiaTrimParts: THREE.BufferGeometry[] = [];
  const glassParts: THREE.BufferGeometry[] = [];
  const frontOpticsParts: THREE.BufferGeometry[] = [];
  const rearOpticsParts: THREE.BufferGeometry[] = [];
  let interiorTriangles = 0;

  const addInterior = (g: THREE.BufferGeometry, hex: number, band: 'satin' | 'matte' | 'interior' = 'interior') => {
    const t = g.index ? Math.round(g.index.count / 3) : Math.round(g.getAttribute('position').count / 3);
    interiorTriangles += t;
    saiaTrimParts.push(tagSaiaTrimPart(g, hex, band));
  };
  const glassPart = (g: THREE.BufferGeometry, u0: number, v0: number, u1: number, v1: number) => {
    glassParts.push(setGeometryUvRect(g, u0, v0, u1, v1));
  };

  // ==========================================================================
  // 7A. NÚCLEO ESTRUTURAL ESCURO CONTÍNUO S2-C.15A (#080a0e, roughness 0.95, metalness 0.00, -1.2 cm atrás de 100% das juntas!)
  // ==========================================================================
  const seamCoreHex = 0x080a0e;
  // Assoalho preto fechado
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.72, 0.72, sillY, 0.23, zNose + 0.09, zRearPanel - 0.06, 0.016),
      seamCoreHex,
      'interior'
    )
  );
  // Batentes internos escuros contínuos (-1.2 cm atrás das juntas laterais, portas e saia inferior!),
  // interrompidos antes das caixas de roda para jamais cobrir os raios BBS!
  // S2-C.16A: região traseira (s < sRoofRear) recuada -1.5 cm+ para dentro -> ZERO vazamento preto na base da Coluna C!
  const zBackRearArchFront = sToZ(sRearAxle + arch.archRadiusM + 0.02);
  const zBackRearArchRear = sToZ(sRearAxle - arch.archRadiusM - 0.02);
  const zBackQuarterEnd = sToZ(sQuarterEnd + 0.14);
  const yAboveRearArch = arch.archCenterY + arch.archRadiusM + 0.03;
  const sFrontArchRearClear = sFrontAxle - arch.archRadiusM - 0.020;
  const sFrontArchFrontClear = sFrontAxle + arch.archRadiusM + 0.020;
  const sRearArchFrontClear = sRearAxle + arch.archRadiusM + 0.020;
  const sRearArchRearClear = sRearAxle - arch.archRadiusM - 0.020;
  for (const side of [-1, 1] as const) {
    const xC = side * (halfWDoor - 0.045);
    const xMin = Math.min(xC - side * 0.04, xC + side * 0.014);
    const xMax = Math.max(xC - side * 0.04, xC + side * 0.014);
    // S2-C.20: Batente traseiro recuado -1.5 cm extras (|x| <= 0.727 m, y <= 0.795 m) -> ZERO z-fighting na base da Coluna C / ombro traseiro!
    const xRearMin = Math.min(side * 0.685, side * 0.727);
    const xRearMax = Math.max(side * 0.685, side * 0.727);
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(xMin, xMax, sillY, 0.835, sToZ(sFenderRear + 0.06), zBackRearArchFront, 0.008),
        seamCoreHex,
        'interior'
      ),
      tagSaiaTrimPart(
        buildChamferedPrismBounds(xRearMin, xRearMax, yAboveRearArch, 0.795, zBackRearArchFront, zBackQuarterEnd, 0.008),
        seamCoreHex,
        'interior'
      ),
      tagSaiaTrimPart(
        buildChamferedPrismBounds(xRearMin, xRearMax, 0.43, yAboveRearArch + 0.01, zBackRearArchRear, zBackQuarterEnd, 0.008),
        seamCoreHex,
        'interior'
      )
    );
    // Folhas escuras contornadas a -1.2 cm exatos atrás das juntas de porta dianteira/traseira e canto traseiro!
    const pushSideSeamBacker = (sA: number, sB: number, yLo: number, uSegs: number, vSegs: number, insetM = 0.012, yTopMargin = 0.004) => {
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildBeveledPatch(
            uSegs,
            vSegs,
            (u, v) => {
              const s = THREE.MathUtils.lerp(sA, sB, u);
              const yHi = evalBeltY(s) - yTopMargin;
              const y = THREE.MathUtils.lerp(yLo, yHi, v);
              const surf = evalSideSurface(s, y, side);
              return {
                pos: new THREE.Vector3(side * (Math.abs(surf.pos.x) - insetM), y, surf.pos.z),
                normal: surf.normal,
              };
            },
            { bevelRadius: 0.002, returnDepth: 0.016, bevelEdges: { u0: true, u1: true, v0: true, v1: true }, outwardRef: [side, 0, 0] }
          ),
          seamCoreHex,
          'interior'
        )
      );
    };
    // S2-C.17A: yLo elevado para 0.165 m (+2.5 cm acima da borda inferior da saia) -> zero sobra preta abaixo da saia!
    pushSideSeamBacker(sFenderRear + 0.032, sDoorFront - 0.032, 0.165, 2, 6);
    pushSideSeamBacker(sDoorRear + 0.032, sQuarterStart - 0.032, 0.165, 2, 6);
    // S2-C.20: backer do canto traseiro recuado -4.2 cm (-1.5 cm extras) e 4.0 cm abaixo da base da Coluna C (ZERO coplanaridade na emenda!)
    pushSideSeamBacker(sQuarterEnd + 0.038, sRearPanel + 0.018, Y_KIT_TOP - 0.010, 2, 5, 0.042, 0.040);
    // Faixas contínuas selando a linha horizontal entre saia/para-choques (Y_KIT_TOP) e base da lataria (yMoldingTop)
    // S2-C.20: segmento dianteiro interrompido em sFenderOpticCut - 0.012 (-1.2 cm em s) e recuado -2.2 cm em |x| -> ZERO entalhe preto em "L" sob os piscas!
    for (const [sA, sB, xInset] of [
      [sFrontArchRearClear, sRearArchFrontClear, 0.012],
      [sNose - 0.087, sFrontArchFrontClear, 0.022],
      [sRearArchRearClear, sRearPanel + 0.006, 0.015],
    ] as const) {
      if (sA <= sB + 0.01) continue;
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildBeveledPatch(
            4,
            1,
            (u, v) => {
              const s = THREE.MathUtils.lerp(sA, sB, u);
              const y = THREE.MathUtils.lerp(Y_KIT_TOP - 0.012, yMoldingTop + 0.018, v);
              const surf = evalSideSurface(s, y, side);
              return {
                pos: new THREE.Vector3(side * (Math.abs(surf.pos.x) - xInset), y, surf.pos.z),
                normal: surf.normal,
              };
            },
            { bevelRadius: 0.002, returnDepth: 0.014, bevelEdges: { u0: false, u1: false, v0: true, v1: true }, outwardRef: [side, 0, 0] }
          ),
          seamCoreHex,
          'interior'
        )
      );
    }
  }
  // S2-C.19: Cofre escuro + casca contornada recuada -1.5 cm em s e -1.0 cm extra em |x| atrás dos piscas dianteiros (ZERO marca preta na quina dos piscas!)
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.67, 0.67, 0.43, 0.615, zNose + 0.072, zCowl + 0.03, 0.016),
      seamCoreHex,
      'interior'
    ),
    tagSaiaTrimPart(
      buildBeveledPatch(
        10,
        8,
        (u, v) => {
          // S2-C.22: Casca escura do cofre recuada >= 2.0 cm abaixo/dentro do chanfro r = 1.8 cm do capô e ombros dianteiros!
          const s = THREE.MathUtils.lerp(sCowl - 0.025, sHoodFront - 0.034, v);
          const yBase = evalHoodTopY(s) - 0.022;
          const xLim = Math.max(HOOD_HALF_W + 0.004, evalSideX(s, evalHoodTopY(s)) - 0.038);
          const x = THREE.MathUtils.lerp(-xLim, xLim, u);
          return {
            pos: new THREE.Vector3(x, yBase, sToZ(s)),
            normal: new THREE.Vector3(0, 1, 0),
          };
        },
        { bevelRadius: 0.003, returnDepth: 0.028, bevelEdges: { u0: true, u1: true, v0: true, v1: true }, outwardRef: [0, 1, 0] }
      ),
      seamCoreHex,
      'interior'
    ),
    // Antepara frontal contínua recuada -1.5 cm em s (+0.049 em z) e confinada a |x| <= 0.672 (estritamente fora dos 2 piscas dianteiros!)
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.672, 0.672, 0.420, 0.625, evalFrontFasciaZ(0.564) + 0.049, evalFrontFasciaZ(0.564) + 0.074, 0.006),
      seamCoreHex,
      'interior'
    )
  );
  // S2-C.16A: Fundo estrutural escuro contínuo atrás da tampa traseira recuado -1.5 cm extras (-2.7 cm atrás da chapa, y <= 0.838 m!)
  // -> ZERO vazamento preto pela curvatura da Coluna C ou chanfro superior da tampa!
  const xRearCornerCore = evalSideX(sRearPanel, 0.680);
  const hatchBowCore = (x: number): number => (1 - Math.pow(x / xRearCornerCore, 2)) * 0.016;
  const pushRearSeamBacker = (xA: number, xB: number, yA: number, yB: number, uSegs: number, vSegs: number) => {
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildBeveledPatch(
          uSegs,
          vSegs,
          (u, v) => {
            const x = THREE.MathUtils.lerp(xA, xB, u);
            const y = THREE.MathUtils.lerp(yA, yB, v);
            return {
              pos: new THREE.Vector3(x, y, zRearPanel + hatchBowCore(x) - 0.027),
              normal: new THREE.Vector3(x * 0.08, 0.04, 1).normalize(),
            };
          },
          { bevelRadius: 0.002, returnDepth: 0.016, bevelEdges: { u0: true, u1: true, v0: true, v1: true }, outwardRef: [0, 0, 1] }
        ),
        seamCoreHex,
        'interior'
      )
    );
  };
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.675, 0.675, 0.43, 0.815, zRearPanel - 0.165, zRearPanel - 0.075, 0.012),
      seamCoreHex,
      'interior'
    )
  );
  // S2-C.25: Faixas internas traseiras recuadas >= -3.2 cm e confinadas a y <= 0.812 m (impossível furar a Coluna C ou ombro!)
  pushRearSeamBacker(-(xRearCornerCore - 0.044), -0.236, Y_KIT_TOP - 0.008, 0.812, 3, 4);
  pushRearSeamBacker(0.236, xRearCornerCore - 0.044, Y_KIT_TOP - 0.008, 0.812, 3, 4);
  pushRearSeamBacker(-(xRearCornerCore - 0.044), xRearCornerCore - 0.044, 0.700, 0.812, 6, 2);
  pushRearSeamBacker(-(xRearCornerCore - 0.044), xRearCornerCore - 0.044, Y_KIT_TOP - 0.010, 0.530, 6, 2);
  // S2-C.17B: Núcleo escuro do teto recuado -1.0 cm extra em |x| e -1.2 cm+ sob a travessa traseira (v <= 0.970) -> ZERO escalonamento no topo do vigia!
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildBeveledPatch(
        10,
        6,
        (u, v) => {
          const rs = evalRoofSurface(THREE.MathUtils.lerp(0.034, 0.966, u), THREE.MathUtils.lerp(0.012, 0.970, v));
          return {
            pos: new THREE.Vector3(rs.pos.x, rs.pos.y - 0.018, rs.pos.z),
            normal: rs.normal,
          };
        },
        { bevelRadius: 0.003, returnDepth: 0.024, bevelEdges: { u0: true, u1: true, v0: true, v1: true }, outwardRef: [0, 1, 0] }
      ),
      seamCoreHex,
      'interior'
    ),
    tagSaiaTrimPart(
      buildBeveledPatch(
        8,
        4,
        (u, v) => {
          const rs = evalRoofSurface(THREE.MathUtils.lerp(0.038, 0.962, u), THREE.MathUtils.lerp(0.016, 0.966, v));
          return {
            pos: new THREE.Vector3(rs.pos.x, rs.pos.y - 0.024, rs.pos.z),
            normal: new THREE.Vector3(0, -1, 0),
          };
        },
        { bevelRadius: 0.002, returnDepth: 0.010, bevelEdges: { u0: false, u1: false, v0: false, v1: false }, outwardRef: [0, -1, 0] }
      ),
      seamCoreHex,
      'interior'
    )
  );
  // S2-C.15B: 4 Caixas de roda internas 100% fechadas em preto fosco (#080a0e, roughness 0.95, metalness 0.00 -> 0 draw call extra!)
  //           Túnel completo até a base da saia (yMinWell..archCenterY + arco 24 segs R_arch + 0.015 m) + parede de fundo fechada (prof. >= 26 cm, livre para esterço ±28°!)
  for (const zAxle of [arch.zFrontAxle, arch.zRearAxle]) {
    const rTub = arch.archRadiusM + 0.015;
    const yMinWell = zAxle === arch.zFrontAxle ? 0.145 : 0.175;
    const yMinWellInner = zAxle === arch.zFrontAxle ? 0.115 : 0.140; // S2-C.26: avental interno recuado garante 0 frestas atrás dos pneus com carroceria elevada
    const xOutWell = HALF_W_KIT - 0.018;
    const xInWell = Math.min(arch.xWellInner, xOutWell - 0.26); // profundidade real ~38.5 cm >= 26 cm, com folga livre para ±28°!
    for (const side of [-1, 1] as const) {
      const profileYZ: Array<[number, number]> = [
        [yMinWell, zAxle - rTub],
        [(yMinWell + arch.archCenterY) * 0.5, zAxle - rTub],
      ];
      const segs = 24;
      for (let k = 0; k <= segs; k++) {
        const ang = (k / segs) * Math.PI;
        profileYZ.push([arch.archCenterY + Math.sin(ang) * rTub, zAxle - Math.cos(ang) * rTub]);
      }
      profileYZ.push(
        [(yMinWell + arch.archCenterY) * 0.5, zAxle + rTub],
        [yMinWell, zAxle + rTub]
      );

      // Constrói túnel cilíndrico fechado orientado estritamente para o centro do cubo (FrontSide CCW visível por dentro do arco!)
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      const hubCenter = new THREE.Vector3(side * ((xInWell + xOutWell) * 0.5), arch.archCenterY * 0.72, zAxle);
      for (let i = 0; i < profileYZ.length; i++) {
        const [yP, zP] = profileYZ[i];
        const yInnerP = (i === 0 || i === profileYZ.length - 1) ? yMinWellInner : yP;
        const vCoord = i / (profileYZ.length - 1);
        positions.push(side * xInWell, yInnerP, zP, side * xOutWell, yP, zP);
        uvs.push(0, vCoord, 1, vCoord);
      }
      for (let i = 0; i < profileYZ.length - 1; i++) {
        const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
        const pA = new THREE.Vector3(positions[a * 3], positions[a * 3 + 1], positions[a * 3 + 2]);
        const pB = new THREE.Vector3(positions[b * 3], positions[b * 3 + 1], positions[b * 3 + 2]);
        const pC = new THREE.Vector3(positions[c * 3], positions[c * 3 + 1], positions[c * 3 + 2]);
        const qMid = pA.clone().add(pB).add(pC).multiplyScalar(1 / 3);
        const triN = new THREE.Vector3().subVectors(pB, pA).cross(new THREE.Vector3().subVectors(pC, pA));
        const toHub = new THREE.Vector3().subVectors(hubCenter, qMid);
        if (triN.dot(toHub) >= 0) indices.push(a, b, d, a, d, c);
        else indices.push(a, d, b, a, c, d);
      }
      const tunnelGeo = new THREE.BufferGeometry();
      tunnelGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
      tunnelGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
      tunnelGeo.setIndex(new THREE.BufferAttribute(new Uint16Array(indices), 1));
      tunnelGeo.computeVertexNormals();
      saiaTrimParts.push(tagSaiaTrimPart(tunnelGeo, seamCoreHex, 'interior'));

      // Parede de fundo 100% fechada (semicírculo superior + avental inferior yMinWellInner..archCenterY) voltada para fora (+side * X)!
      const capGeo = new THREE.CircleGeometry(rTub, 24, 0, Math.PI);
      capGeo.rotateY(side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
      capGeo.translate(side * xInWell, arch.archCenterY, zAxle);
      saiaTrimParts.push(tagSaiaTrimPart(capGeo, seamCoreHex, 'interior'));

      const lowerWallH = Math.max(0.02, arch.archCenterY - yMinWellInner);
      const lowerBackGeo = new THREE.PlaneGeometry(rTub * 2, lowerWallH);
      lowerBackGeo.rotateY(side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
      lowerBackGeo.translate(side * xInWell, yMinWellInner + lowerWallH * 0.5, zAxle);
      saiaTrimParts.push(tagSaiaTrimPart(lowerBackGeo, seamCoreHex, 'interior'));
    }
  }

  // ==========================================================================
  // 7B. PAINÉIS INDEPENDENTES DE CHAPA (buildBeveledPatch + buildSweptStrip + buildRecessedCavity)
  // ==========================================================================
  // 1. CAPÔ INDEPENDENTE (S2-C.22: 16×12 segs + micro-chanfro frontal estampado r = 1.8 cm / 2 faixas com normais analíticas Float32Array!)
  {
    const hoodGeo = buildBeveledPatch(16, 12, evalHoodSurface, {
      bevelRadius: 0.0018,
      returnDepth: 0.008,
      bevelEdges: { u0: true, u1: true, v0: true, v1: false },
      outwardRef: [0, 1, 0],
    });
    const hp = hoodGeo.getAttribute('position');
    const hn = hoodGeo.getAttribute('normal');
    const hm = hoodGeo.getAttribute('aBevelMask');
    const hnArr = new Float32Array(hp.count * 3);
    for (let i = 0; i < hp.count; i++) {
      const px = hp.getX(i), py = hp.getY(i), pz = hp.getZ(i);
      const sHere = arch.zMidWB - pz;
      const isTopOrFoldBevel = (!hm || hm.getX(i) < 0.45) || (hn.getY(i) > 0.32 && py >= evalHoodTopY(Math.max(sCowl, sHere)) - 0.003);
      if (isTopOrFoldBevel) {
        const nA = evalHoodFenderTopNormal(px, sHere);
        hnArr[i * 3] = nA.x;
        hnArr[i * 3 + 1] = nA.y;
        hnArr[i * 3 + 2] = nA.z;
      } else {
        hnArr[i * 3] = hn.getX(i);
        hnArr[i * 3 + 1] = hn.getY(i);
        hnArr[i * 3 + 2] = hn.getZ(i);
      }
    }
    hoodGeo.setAttribute('normal', new THREE.BufferAttribute(hnArr, 3));
    paintParts.push(hoodGeo);

    // S2-C.22 (B): Micro-chanfro frontal do capô r = 1.8 cm (2 faixas: 0° / 45° / 90°) sobre grade/faróis (folga EXATA 3.5 mm sobre faróis 0.643 m!)
    const nFrontFascia = new THREE.Vector3(0, Math.sin(FASCIA_TILT_RAD), -Math.cos(FASCIA_TILT_RAD)).normalize();
    const vFullNoseStart = (sHoodNoseStart - sHoodRearExt) / (sHoodFront - sHoodRearExt);
    paintParts.push(
      buildAnalyticMicroChamferStrip(
        16,
        2,
        (u, v) => {
          const x = THREE.MathUtils.lerp(-HOOD_HALF_W, HOOD_HALF_W, u);
          const yStart = 0.6645 + evalHoodCrownAt(x, vFullNoseStart);
          const yEnd = 0.6465;
          const ang = v * (Math.PI * 0.5); // 0° (topo capô) -> 45° -> 90° (testa frontal)
          const s = sHoodNoseStart + Math.sin(ang) * R_CHAMFER_HOOD_FENDER;
          const y = yEnd + Math.cos(ang) * (yStart - yEnd);
          const nTop = evalHoodFenderTopNormal(x, sHoodNoseStart);
          const normal = nTop.clone().lerp(nFrontFascia, v).normalize();
          return { pos: new THREE.Vector3(x, y, sToZ(s)), normal };
        },
        [0, 0.70, -0.71]
      )
    );
  }

  // S2-C.17A: Churrasqueira preta fosca (#0d1015) confinada em x ∈ [-0.680, +0.680], y = 0.836 m (abaixo dos 0.840 m do capô/para-lamas!)
  // -> ZERO entalhe preto nos cantos traseiros do capô/Coluna A na vista superior!
  const yCowl = 0.836;
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.680, 0.680, 0.818, yCowl, sToZ(sHoodRearExt - 0.001), sToZ(sCowl - 0.044), 0.003),
      0x0d1015,
      'matte'
    )
  );
  for (const cx of [-0.42, -0.14, 0.14, 0.42]) {
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(cx - 0.095, cx + 0.095, yCowl - 0.001, yCowl + 0.002, sToZ(sHoodRearExt - 0.003), sToZ(sCowl - 0.020), 0.001),
        0x161a20,
        'satin'
      )
    );
  }

  // 2. TETO INDEPENDENTE (S2-C.22 (A): recortado exatamente em halfW - R_CHAMFER_ROOF (2.0 cm) para soldar 0.0 mm ao micro-chanfro de 2 faixas das bordas do teto!)
  paintParts.push(
    lockAnalyticNormals(
      buildBeveledPatch(
        14,
        10,
        (u, v) => {
          const halfWAtV = THREE.MathUtils.lerp(0.705, 0.700, v);
          const uMarg = 0.5 * (R_CHAMFER_ROOF / halfWAtV);
          const uTrim = THREE.MathUtils.lerp(uMarg, 1.0 - uMarg, u);
          return evalRoofSurface(uTrim, v);
        },
        {
          bevelRadius: 0.002,
          returnDepth: 0.010,
          bevelEdges: { u0: false, u1: false, v0: false, v1: false },
          outwardRef: [0, 1, 0],
        }
      ),
      (px, _py, pz) => evalRoofAnalyticNormal(px, arch.zMidWB - pz),
      1.1
    )
  );

  // Frisos de calha de teto S2-C.22: encaixados limpos logo abaixo do micro-chanfro r = 2.0 cm do teto (yEdge - 0.0225) -> ZERO serrilhado preto no chanfro!
  const gutterProf: Pt2[] = [
    [-0.006, -0.005],
    [0.0015, -0.005],
    [0.002, -0.001],
    [0.0005, 0.002],
    [-0.004, 0.002],
    [-0.006, -0.001],
  ];
  for (const side of [-1, 1] as const) {
    const gPts: THREE.Vector3[] = [];
    for (let k = 0; k <= 12; k++) {
      const s = THREE.MathUtils.lerp(sRoofFront - 0.024, sRoofRear + 0.008, k / 12);
      const re = evalRoofEdgeAtS(s);
      gPts.push(new THREE.Vector3(side * (re.halfW - 0.002), re.yEdge - R_CHAMFER_ROOF - 0.0025, sToZ(s)));
    }
    const orientedGPts = side > 0 ? gPts.reverse() : gPts;
    saiaTrimParts.push(
      tagSaiaTrimPart(buildSweptStrip(orientedGPts, gutterProf, { upHint: [0, 1, 0], capEnds: true }), beltMoldingHex, 'satin')
    );
  }
  // S2-C.21: Antena de teto com base cônica preta fosca (r_base = 1.6 cm, h = 1.2 cm, #101318) colada 0.0 mm sobre a chapa do teto!
  const sAnt = sRoofRear + 0.18;
  const vAnt = THREE.MathUtils.clamp((sRoofFront - sAnt) / (sRoofFront - sRoofRear), 0, 1);
  const antRoofEval = evalRoofSurface(0.5, vAnt);
  const qAntBase = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), antRoofEval.normal);
  const antBase = new THREE.CylinderGeometry(0.006, 0.016, 0.012, 12);
  antBase.translate(0, 0.005, 0); // embute 1 mm na coroa do teto -> 0.0 mm de fresta!
  antBase.applyQuaternion(qAntBase);
  antBase.translate(antRoofEval.pos.x, antRoofEval.pos.y, antRoofEval.pos.z);
  saiaTrimParts.push(tagSaiaTrimPart(antBase, 0x101318, 'matte'));

  const antenna = new THREE.CylinderGeometry(0.0020, 0.0038, 0.24, 6);
  antenna.translate(0, 0.12, 0); // pivô na base da haste -> nasce ancorada dentro do cone!
  antenna.rotateX(0.45);
  antenna.translate(antRoofEval.pos.x, antRoofEval.pos.y + 0.007, antRoofEval.pos.z);
  saiaTrimParts.push(tagSaiaTrimPart(antenna, 0x101318, 'satin'));

  // S2-C.25: Moldura de arco de roda 24 segs com atenuação suave de relevo abaixo de y = 0.250 m -> junta 0.000 m com a reta contínua da saia em Y_SKIRT_BOTTOM = 0.140 m (zero dente!)
  const addSweptWheelFlare = (zAxle: number, side: -1 | 1) => {
    const rArch = arch.archRadiusM; // 0.335 m
    const trimWidth = 0.042;        // 4.2 cm de largura radial
    const isFrontAxle = zAxle === arch.zFrontAxle;
    const yBotFront = isFrontAxle ? 0.148 : Y_SKIRT_BOTTOM;
    const yBotRear = isFrontAxle ? Y_SKIRT_BOTTOM : 0.175;
    const yMidFront = (yBotFront + 0.220) * 0.5;
    const yMidRear = (yBotRear + 0.220) * 0.5;
    const samples: Array<{ y: number; z: number; rY: number; rZ: number }> = [
      { y: yBotFront, z: zAxle - rArch, rY: 0, rZ: -1 },
      { y: yMidFront, z: zAxle - rArch, rY: 0, rZ: -1 },
      { y: 0.220, z: zAxle - rArch, rY: 0, rZ: -1 },
    ];
    const segs = 24;
    for (let k = 0; k <= segs; k++) {
      const ang = THREE.MathUtils.lerp(0, Math.PI, k / segs);
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      samples.push({
        y: arch.archCenterY + sinA * rArch,
        z: zAxle - cosA * rArch,
        rY: sinA,
        rZ: -cosA,
      });
    }
    samples.push(
      { y: 0.220, z: zAxle + rArch, rY: 0, rZ: 1 },
      { y: yMidRear, z: zAxle + rArch, rY: 0, rZ: 1 },
      { y: yBotRear, z: zAxle + rArch, rY: 0, rZ: 1 }
    );
    const flareRings: Pt3[][] = [];
    for (const st of samples) {
      const sP = arch.zMidWB - st.z;
      const xBase = st.y > yMoldingTop ? evalSideX(sP, st.y) - 0.002 : HALF_W_KIT - 0.022;
      const tuck = st.y < 0.220 ? 0.020 * THREE.MathUtils.clamp((0.220 - st.y) / 0.080, 0, 1) : 0;
      const xTargetOut = Math.min(HALF_W_KIT, xBase + 0.022) - tuck;
      const xCenter = xTargetOut - 0.022;
      // Abaixo de y = 0.250 m, o ressalto externo (+1.5 mm) e a aba radial somem suavemente na face interna da saia/para-choque (zero dente inferior!)
      const relief = smoothstep(0.140, 0.250, st.y);
      const rSpan = THREE.MathUtils.lerp(0.012, trimWidth, relief);
      const outPeak = THREE.MathUtils.lerp(0.0218, 0.0235, relief);
      const outBack = THREE.MathUtils.lerp(0.0205, -0.002, relief);
      const outIn = THREE.MathUtils.lerp(0.008, -0.018, relief);
      const profAtY: Pt2[] = [
        [-0.018, -0.004 * relief],
        [0.010, -0.002 * relief],
        [THREE.MathUtils.lerp(0.0218, 0.021, relief), 0.008 * relief],
        [outPeak, rSpan * 0.42],
        [THREE.MathUtils.lerp(0.0215, 0.0205, relief), rSpan * 0.72],
        [THREE.MathUtils.lerp(0.0210, 0.010, relief), rSpan * 0.94],
        [outBack, rSpan + 0.002 * relief],
        [outIn, rSpan + 0.003 * relief],
      ];
      const ring: Pt3[] = profAtY.map(([pOut, pRad]) => [
        side * (xCenter + pOut),
        st.y + st.rY * pRad,
        st.z + st.rZ * pRad,
      ]);
      flareRings.push(side > 0 ? ring.reverse() : ring);
    }
    saiaTrimParts.push(tagSaiaTrimPart(buildClosedTubeFromRings(flareRings, true), skirtTitanHex, 'silver'));

    // S2-C.21: Pinça de freio esportiva curva esculpida (arco 52°, altura radial 4.8 cm, espessura axial 3.4 cm, #b81d24, rough 0.38) abraçando o disco atrás dos raios BBS!
    if (zAxle === arch.zFrontAxle) {
      const calX = side * (VISUAL_TRACK_FRONT_M * 0.5 + 0.011); // face externa +0.028 < +0.029 (1 mm atrás dos raios BBS, 100% visível sem vazar os raios!)
      const rCalMid = 0.140;      // abraça o disco ventilado (rRotor = 0.158 m) com folga limpa do aro interno (0.172 m)!
      const calRadialHalf = 0.024; // altura radial EXATA = 4.8 cm (r = 0.116..0.164 m)
      const calAxialHalf = 0.017;  // espessura axial EXATA = 3.4 cm!
      const calArcRad = THREE.MathUtils.degToRad(52); // arco EXATO = 52° (-26°..+26°)!
      const calSegs = 6;
      const calRings: Pt3[][] = [];
      for (let k = 0; k <= calSegs; k++) {
        const u = k / calSegs;
        const ang = THREE.MathUtils.lerp(-calArcRad * 0.5, calArcRad * 0.5, u);
        // Perfil esculpido: extremidades afinadas + corpo central mais robusto do pistão hidráulico
        const endTaper = 0.82 + 0.18 * Math.sin(u * Math.PI);
        const rIn = rCalMid - calRadialHalf * endTaper;
        const rOut = rCalMid + calRadialHalf * endTaper;
        const rInC = rIn + 0.005;
        const rOutC = rOut - 0.005;
        const axH = calAxialHalf * (0.88 + 0.12 * Math.sin(u * Math.PI));
        const axIn = axH - 0.0045;
        const cosA = Math.cos(ang);
        const sinA = Math.sin(ang);
        const pt = (r: number, xOff: number): Pt3 => [
          calX + side * xOff,
          (VISUAL_RW_M - STANCE_LIFT_FRONT_M) + sinA * r, // S2-C.26: compensa elevação frontal p/ pinça seguir concêntrica ao disco (y_world = 0.305 m)
          zAxle + cosA * r,
        ];
        // Anel octogonal chanfrado (CCW) ao longo do arco 52°
        const ring: Pt3[] = [
          pt(rIn, -axIn),
          pt(rIn, axIn),
          pt(rInC, axH),
          pt(rOutC, axH),
          pt(rOut, axIn),
          pt(rOut, -axIn),
          pt(rOutC, -axH),
          pt(rInC, -axH),
        ];
        calRings.push(side > 0 ? ring : ring.reverse());
      }
      saiaTrimParts.push(tagSaiaTrimPart(buildClosedTubeFromRings(calRings, true), 0xb81d24, 'caliper'));
    }
  };

  // Helper S2-C.15B para painel lateral recortado sobre arco circular:
  // malha iso-Y acima da coroa do arco (elimina ondulação diagonal no vinco de ombro!) + normais analíticas Float32Array evalBodySideNormal(s, y)!
  const addFenderPatchOverArch = (
    sStart: number,
    sEnd: number,
    zAxle: number,
    side: -1 | 1,
    uSegs: number,
    vSegs: number,
    topChamferDrop = 0
  ) => {
    const uEff = Math.max(uSegs, 26);
    const vEff = Math.max(vSegs, 12);
    const vSplit = 0.44;
    const basePanelY = zAxle === arch.zFrontAxle ? Y_KIT_TOP - 0.004 : yMoldingTop;
    const patch = buildBeveledPatch(
      uEff,
      vEff,
      (u, v) => {
        const s = THREE.MathUtils.lerp(sStart, sEnd, u);
        const z = sToZ(s);
        const belt = evalBeltY(s);
        const yTopRaw = zAxle === arch.zFrontAxle && s > sHoodRear
          ? evalHoodTopY(s)
          : belt;
        const yTop = yTopRaw - topChamferDrop;
        const yBotRaw = evalArchCutoutY(z, arch, basePanelY);
        const yBot = Math.min(yBotRaw, yTop - 0.045);
        // Faixa superior mantém linhas horizontais constantes acima da coroa do arco (0.652 m), eliminando "amassados" no vinco!
        const ySplit = Math.min(yTop - 0.032, Math.max(yBot + 0.008, 0.652));
        const y = v <= vSplit
          ? THREE.MathUtils.lerp(yBot, ySplit, v / vSplit)
          : THREE.MathUtils.lerp(ySplit, yTop, (v - vSplit) / (1 - vSplit));
        return evalBodySideSurface(s, y, side);
      },
      {
        bevelRadius: 0.0015,
        returnDepth: 0.010,
        bevelEdges: { u0: true, u1: true, v0: false, v1: topChamferDrop <= 0 },
        outwardRef: [side, 0, 0],
      }
    );
    // S2-C.19: Sobrescreve explicitamente em Float32Array a normal analítica contínua evalBodySideNormal(s, y) em 100% da face externa + borda da fenda (aBevelMask < 0.45)!
    lockAnalyticNormals(patch, (_px, py, pz) => evalBodySideNormal(arch.zMidWB - pz, py, side), 0.45);
    paintParts.push(patch);
    addSweptWheelFlare(zAxle, side);
  };

  // Helper estrito CCW: garante dot(triNormal, outwardRef) > 0 em tubos/retrovisores/arcos fechados!
  const buildClosedTubeFromRings = (rings: Pt3[][], closedRing = true): THREE.BufferGeometry => {
    const nR = rings.length;
    const nC = rings[0].length;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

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

  // S2-C.15B: Separa faces externas (lataria pintada) e internas (cabine carvão #090b0f) de um tubo fechado
  //           mantendo exatamente os mesmos vértices e centros de orientação CCW (zero peça vermelha fantasma dentro da cabine!)
  const buildSplitTubeFromRings = (
    rings: Pt3[][],
    exteriorFaceSet: ReadonlySet<number>,
    capsOnInterior = true,
    capEnds = true
  ): { exteriorGeo: THREE.BufferGeometry; interiorGeo: THREE.BufferGeometry } => {
    const nR = rings.length;
    const nC = rings[0].length;
    const centers: THREE.Vector3[] = rings.map((r) => {
      const c = new THREE.Vector3();
      for (const p of r) c.add(new THREE.Vector3(p[0], p[1], p[2]));
      return c.divideScalar(r.length);
    });

    const buildSubset = (wantExterior: boolean): THREE.BufferGeometry => {
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      for (let i = 0; i < nR; i++) {
        for (let j = 0; j < nC; j++) {
          const p = rings[i][j];
          positions.push(p[0], p[1], p[2]);
          uvs.push(i / Math.max(1, nR - 1), j / Math.max(1, nC - 1));
        }
      }
      for (let i = 0; i < nR - 1; i++) {
        const cMid = centers[i].clone().add(centers[i + 1]).multiplyScalar(0.5);
        for (let j = 0; j < nC; j++) {
          if (exteriorFaceSet.has(j) !== wantExterior) continue;
          const jNext = (j + 1) % nC;
          const a = i * nC + j;
          const b = i * nC + jNext;
          const c = (i + 1) * nC + j;
          const d = (i + 1) * nC + jNext;
          const pA = new THREE.Vector3(positions[a * 3], positions[a * 3 + 1], positions[a * 3 + 2]);
          const pB = new THREE.Vector3(positions[b * 3], positions[b * 3 + 1], positions[b * 3 + 2]);
          const pC = new THREE.Vector3(positions[c * 3], positions[c * 3 + 1], positions[c * 3 + 2]);
          const qMid = new THREE.Vector3(
            (positions[a * 3] + positions[b * 3] + positions[c * 3] + positions[d * 3]) * 0.25,
            (positions[a * 3 + 1] + positions[b * 3 + 1] + positions[c * 3 + 1] + positions[d * 3 + 1]) * 0.25,
            (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2] + positions[d * 3 + 2]) * 0.25
          );
          const triN = new THREE.Vector3().subVectors(pB, pA).cross(new THREE.Vector3().subVectors(pC, pA));
          if (triN.dot(qMid.sub(cMid)) >= 0) indices.push(a, b, d, a, d, c);
          else indices.push(a, d, b, a, c, d);
        }
      }
      if (capEnds && wantExterior !== capsOnInterior) {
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

    return { exteriorGeo: buildSubset(true), interiorGeo: buildSubset(false) };
  };

  // S2-C.08: Cortes físicos reais nos 4 cantos (pisca âmbar 9.5 cm, lanterna traseira 9.0 cm!)
  const sFenderOpticCut = sNose - 0.075; // 1.805 m — S2-C.09: pisca âmbar enxugado dobrando 7.5 cm pela lateral!
  // Referencial dextrogiro validado: F = (0,0,-1) [sToZ(s)=zMidWB-s], U = (0,1,0) => R = normalize(F × U) = (+1,0,0)!
  const rightSign: -1 | 1 = 1;
  const sRearOpticCut = sRearPanel + 0.090; // -1.690 m — lateral traseira abre vão real para a lanterna curva!

  // 3. LATERAIS: PARA-LAMAS, PORTAS, MAÇANETAS, RETROVISORES, TAMPA DE COMBUSTÍVEL, SAIA "SAIA E BLUSA"
  for (const side of [-1, 1] as const) {
    // Para-lama dianteiro principal (S2-C.22 (B): topo recuado em R_CHAMFER_HOOD_FENDER = 1.8 cm para soldar 0.0 mm ao micro-chanfro superior de 2 faixas!)
    addFenderPatchOverArch(sFenderOpticCut, sFenderRear, arch.zFrontAxle, side, 26, 12, R_CHAMFER_HOOD_FENDER);
    // S2-C.22 (B): Sobrancelha curva acima do pisca âmbar com rolamento suave de 2 faixas (0° / 45° / 90°) casando 0.0 mm com o chanfro r = 1.8 cm do ombro dianteiro e o nariz do capô!
    const zAmberTopFront = sToZ(sHoodFront);
    const zAmberTopSide = sToZ(sFenderOpticCut);
    const nFrontEyebrow = new THREE.Vector3(0, Math.sin(FASCIA_TILT_RAD), -Math.cos(FASCIA_TILT_RAD)).normalize();
    paintParts.push(
      buildAnalyticMicroChamferStrip(
        8,
        2,
        (u, v) => {
          const ang = u * (Math.PI * 0.5);
          const sinA = Math.sin(ang);
          const cosA = Math.cos(ang);
          const zCurve = zAmberTopFront + (zAmberTopSide - zAmberTopFront) * (1 - cosA);
          const sCurve = arch.zMidWB - zCurve;
          const yTop = Math.max(0.6465, evalHoodTopY(sCurve));
          const rDropU = Math.min(yTop - 0.642, R_CHAMFER_HOOD_FENDER * sinA + 0.0045 * (1 - sinA));
          const yBot = yTop - rDropU;
          const xEndBot = evalSideX(Math.min(sFenderOpticCut, sCurve), yBot);
          const xEndTop = evalSideX(Math.min(sFenderOpticCut, sCurve), yTop) - R_CHAMFER_HOOD_FENDER * sinA;
          const xStart = HOOD_HALF_W;
          const xBot = xStart + (xEndBot - xStart) * sinA;
          const xTop = xStart + (Math.max(FENDER_INNER_X + 0.002, xEndTop) - xStart) * sinA;
          const arcA = v * (Math.PI * 0.5); // 0 = base (em 0.642 / topo vertical), 1 = topo (encontro com fenderTopCorner)
          const y = yBot + Math.sin(arcA) * (yTop - yBot);
          const x = side * (xTop + Math.cos(arcA) * (xBot - xTop));
          const nSide = evalBodySideNormal(Math.min(sFenderOpticCut, sCurve), yBot, side);
          const nLow = new THREE.Vector3(
            side * sinA * Math.abs(nSide.x),
            THREE.MathUtils.lerp(nFrontEyebrow.y, nSide.y, sinA),
            -cosA * Math.abs(nFrontEyebrow.z) + sinA * nSide.z
          ).normalize();
          const nTop = evalHoodFenderTopNormal(x, sCurve);
          const normal = nLow.clone().lerp(nTop, v).normalize();
          return { pos: new THREE.Vector3(x, y, zCurve), normal };
        },
        [side * 0.68, 0.42, -0.60]
      )
    );
    // S2-C.20: Batente escuro atrás do pisca recuado -1.2 cm extra em s e -1.0 cm extra em |x| (yMin = 0.502, yMax = 0.624 m -> ZERO entalhe preto acima ou abaixo do pisca!)
    const xCutF = evalSideX(sFenderOpticCut, 0.564);
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xCutF - 0.062), side * (xCutF - 0.040)),
          Math.max(side * (xCutF - 0.062), side * (xCutF - 0.040)),
          0.502,
          0.624,
          sToZ(sFenderOpticCut) + 0.035,
          sToZ(sFenderOpticCut) + 0.045,
          0.001
        ),
        coreDarkHex,
        'interior'
      )
    );
    // S2-C.22 (B): Faixa superior do para-lama recortada em xOuter - R_CHAMFER_HOOD_FENDER (1.8 cm) + normal analítica ÚNICA evalHoodPlaneNormal!
    const fenderTopMain = lockAnalyticNormals(
      buildBeveledPatch(
        16,
        2,
        (u, v) => {
          const s = THREE.MathUtils.lerp(sFenderOpticCut, sCowl - 0.046, u);
          const yHoodEdge = evalHoodTopY(Math.max(sCowl, s));
          const xOuter = evalSideX(s, yHoodEdge) - R_CHAMFER_HOOD_FENDER;
          const tRearSeal = smoothstep(sHoodRear + 0.016, sHoodRearExt, s);
          const xInner = THREE.MathUtils.lerp(FENDER_INNER_X, 0.676, tRearSeal);
          const x = THREE.MathUtils.lerp(xInner, xOuter, v);
          return {
            pos: new THREE.Vector3(side * x, yHoodEdge, sToZ(s)),
            normal: evalHoodPlaneNormal(side * x, Math.max(sCowl, s)),
          };
        },
        {
          bevelRadius: 0.002,
          returnDepth: 0.008,
          bevelEdges: { u0: false, u1: false, v0: false, v1: false },
          outwardRef: [0, 1, 0],
        }
      ),
      (px, _py, pz) => evalHoodPlaneNormal(px, arch.zMidWB - pz),
      1.1
    );
    paintParts.push(fenderTopMain);

    // S2-C.22 (B): Micro-chanfro estampado r = 1.8 cm (2 faixas: 0° / 45° / 90°) ao longo de TODO o ombro superior do para-lama dianteiro!
    paintParts.push(
      buildAnalyticMicroChamferStrip(
        20,
        2,
        (u, v) => {
          const s = THREE.MathUtils.lerp(sFenderOpticCut, sFenderRear, u);
          const yTop = s > sHoodRear ? evalHoodTopY(s) : evalBeltY(s);
          const yBot = yTop - R_CHAMFER_HOOD_FENDER;
          const xTop = evalSideX(s, yTop) - R_CHAMFER_HOOD_FENDER;
          const xBot = evalSideX(s, yBot);
          const ang = v * (Math.PI * 0.5); // 0° = topo (fenderTopMain), 45° = meio do arco, 90° = lateral vertical (addFenderPatchOverArch)
          const x = side * (xTop + Math.sin(ang) * (xBot - xTop));
          const y = yBot + Math.cos(ang) * R_CHAMFER_HOOD_FENDER;
          const nTop = evalHoodFenderTopNormal(side * xTop, Math.max(sCowl, s));
          const nSide = evalBodySideNormal(s, yBot, side);
          const normal = nTop.clone().lerp(nSide, v).normalize();
          return { pos: new THREE.Vector3(x, y, sToZ(s)), normal };
        },
        [side * 0.72, 0.69, 0]
      )
    );

    // S2-C.22 (B): Quina frontal externa do capô/para-lama alinhada ao bordo interno do micro-chanfro r = 1.8 cm (0.0 mm degrau!)
    const fenderTopCorner = lockAnalyticNormals(
      buildBeveledPatch(
        8,
        2,
        (u, v) => {
          const ang = u * (Math.PI * 0.5);
          const sinA = Math.sin(ang);
          const cosA = Math.cos(ang);
          const zCurve = zAmberTopFront + (zAmberTopSide - zAmberTopFront) * (1 - cosA);
          const sCurve = arch.zMidWB - zCurve;
          const yHoodEdge = Math.max(0.6465, evalHoodTopY(sCurve));
          const xInner = FENDER_INNER_X;
          const xOuterFull = evalSideX(Math.min(sFenderOpticCut, sCurve), yHoodEdge) - R_CHAMFER_HOOD_FENDER * sinA;
          const xOuter = Math.max(xInner + 0.002, xInner + (xOuterFull - xInner) * sinA);
          const x = THREE.MathUtils.lerp(xInner, xOuter, v);
          return {
            pos: new THREE.Vector3(side * x, yHoodEdge, zCurve),
            normal: evalHoodPlaneNormal(side * x, sCurve),
          };
        },
        {
          bevelRadius: 0.001,
          returnDepth: 0.006,
          bevelEdges: { u0: false, u1: false, v0: false, v1: false },
          outwardRef: [0, 1, 0],
        }
      ),
      (px, _py, pz) => evalHoodPlaneNormal(px, arch.zMidWB - pz),
      1.1
    );
    paintParts.push(fenderTopCorner);

    // Porta independente (S2-C.19: 14×8 segs + normais analíticas Float32Array evalBodySideNormal contínuas sem entortar bordas, fenda física limpa de 4.0 mm!)
    paintParts.push(
      lockAnalyticNormals(
        buildBeveledPatch(
          14,
          8,
          (u, v) => {
            const s = THREE.MathUtils.lerp(sDoorFront, sDoorRear, u);
            const y = THREE.MathUtils.lerp(yMoldingTop, evalBeltY(s), v);
            return evalBodySideSurface(s, y, side);
          },
          {
            bevelRadius: 0.0015,
            returnDepth: 0.007,
            bevelEdges: { u0: true, u1: true, v0: true, v1: true },
            outwardRef: [side, 0, 0],
          }
        ),
        (_px, py, pz) => evalBodySideNormal(arch.zMidWB - pz, py, side),
        0.45
      )
    );

    // S2-C.09: Maçanetas 3D (15 × 2.8 cm, +2.0 cm proud) + nicho (-1.4 cm) + fechadura cromada real (r = 0.010 m + fenda!)
    const sDoorHandle = sDoorRear + 0.10;
    const xDoorS = evalSideX(sDoorHandle, 0.745);
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildRecessedCavity({
          cx: side * (xDoorS + 0.001),
          cy: 0.745,
          cz: sToZ(sDoorHandle),
          width: 0.140,
          height: 0.046,
          depth: 0.014,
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
          Math.min(side * (xDoorS - 0.002), side * (xDoorS + 0.020)),
          Math.max(side * (xDoorS - 0.002), side * (xDoorS + 0.020)),
          0.731,
          0.759,
          sToZ(sDoorHandle + 0.075),
          sToZ(sDoorHandle - 0.075),
          0.004
        ),
        beltMoldingHex,
        'satin'
      )
    );
    // Cilindro metálico cromado da fechadura (r = 0.010 m) na extremidade traseira da maçaneta + fenda preta vertical
    const zLockD = sToZ(sDoorHandle - 0.056);
    const doorLockCyl = new THREE.CylinderGeometry(0.010, 0.010, 0.005, 14);
    doorLockCyl.rotateZ(Math.PI * 0.5);
    doorLockCyl.translate(side * (xDoorS + 0.021), 0.745, zLockD);
    frontOpticsParts.push(setGeometryUvRect(doorLockCyl, 0.26, 0.26, 0.49, 0.49));
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xDoorS + 0.022), side * (xDoorS + 0.025)),
          Math.max(side * (xDoorS + 0.022), side * (xDoorS + 0.025)),
          0.739,
          0.751,
          zLockD - 0.0014,
          zLockD + 0.0014,
          0.0004
        ),
        coreDarkHex,
        'matte'
      )
    );

    // S2-C.18: BASE TRIANGULAR LIMPA DO RETROVISOR (11.5 cm na pestana × 10.5 cm altura, #12151b acetinado rough ~0.48)
    // Coplanar a evalGreenhouseSide(s, y), abraçando a Coluna A (0.0 mm fresta) com returnDepth 2.4 cm vedando até o vidro recuado (-1.8 cm)!
    const yMirBelt = evalBeltY(0.665) + 0.002;
    const yMirApex = yMirBelt + 0.105; // 10.5 cm de altura exata acompanhando a inclinação interna da Coluna A!
    const evalMirFrontS = (y: number): number => {
      const uA = THREE.MathUtils.clamp((y - evalHoodTopY(sCowl)) / (1.170 - evalHoodTopY(sCowl)), 0, 1);
      // Embutida +8 mm dentro da face interna da Coluna A -> 0.0 mm de fresta atrás da base!
      return THREE.MathUtils.lerp(sCowl - 0.030, sRoofFront - 0.028, uA);
    };
    const sMirFrontBase = evalMirFrontS(yMirBelt);
    const sMirRear = sMirFrontBase - 0.115; // 11.5 cm exatos na pestana!
    const sMirApex = evalMirFrontS(yMirApex);
    const evalMirTriPt = (u: number, v: number, nOff: number): THREE.Vector3 => {
      const y = THREE.MathUtils.lerp(yMirBelt, yMirApex, v);
      const sF = evalMirFrontS(y);
      const sR = THREE.MathUtils.lerp(sMirRear, sMirApex - 0.005, v);
      const s = THREE.MathUtils.lerp(sR, sF, u);
      const nn = evalGreenhouseNormal(s, y, side);
      return evalGreenhouseSide(s, y, side).addScaledVector(nn, nOff);
    };
    const triOutPatch = buildBeveledPatch(
      3,
      4,
      (u, v) => {
        const y = THREE.MathUtils.lerp(yMirBelt, yMirApex, v);
        const sF = evalMirFrontS(y);
        const sR = THREE.MathUtils.lerp(sMirRear, sMirApex - 0.005, v);
        const s = THREE.MathUtils.lerp(sR, sF, u);
        const nn = evalGreenhouseNormal(s, y, side);
        return { pos: evalGreenhouseSide(s, y, side).addScaledVector(nn, 0.003), normal: nn };
      },
      { bevelRadius: 0.002, returnDepth: 0.024, bevelEdges: { u0: true, u1: false, v0: true, v1: true }, outwardRef: [side, 0.25, 0] }
    );
    saiaTrimParts.push(tagSaiaTrimPart(triOutPatch, 0x101318, 'satin'));

    // Pescoço curto preto acetinado (#101318) conectado diretamente no centro do triângulo sem degrau nem clipping!
    const mirNeckOrigin = evalMirTriPt(0.54, 0.42, -0.002);
    const mirNeckEnd = new THREE.Vector3(
      mirNeckOrigin.x + side * 0.034,
      mirNeckOrigin.y + 0.003,
      mirNeckOrigin.z + 0.012
    );
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildSweptStrip(
          [mirNeckOrigin, mirNeckEnd],
          [[-0.017, -0.015], [0.017, -0.015], [0.015, 0.015], [-0.015, 0.015]],
          { upHint: [0, 1, 0], capEnds: true }
        ),
        0x101318,
        'satin'
      )
    );

    // Carcaça vermelha chanfrada do retrovisor: largura 14.5 cm × altura 8.8 cm × profundidade 7.5 cm (0.0 mm clipping na Coluna A!)
    const mirRows: Pt3[][] = [];
    const mirSegs = 6;
    const mirSpan = 0.145; // 14.5 cm de largura
    const mirDepth = 0.075; // 7.5 cm de profundidade
    const sweepTotal = mirSpan * Math.tan(THREE.MathUtils.degToRad(16));
    const xHousingStart = Math.abs(mirNeckEnd.x) - 0.004;
    const yHousingCenter = mirNeckEnd.y + 0.004;
    const zHousingCenter = mirNeckEnd.z + 0.006;
    for (let k = 0; k <= mirSegs; k++) {
      const t = k / mirSegs;
      const mx = side * (xHousingStart + t * mirSpan);
      const hHalf = THREE.MathUtils.lerp(0.044, 0.036, t); // 8.8 cm base -> 7.2 cm ponta aerodinâmica!
      const yMid = yHousingCenter + t * 0.004;
      const zSweep = t * sweepTotal;
      const zLead = zHousingCenter - mirDepth * 0.52 + zSweep;
      const zTrail = zHousingCenter + mirDepth * 0.48 + zSweep * 0.78;
      mirRows.push([
        [mx, yMid - hHalf, zTrail],
        [mx, yMid - hHalf * 0.85, zLead + 0.014],
        [mx, yMid - hHalf * 0.28, zLead],
        [mx, yMid + hHalf * 0.28, zLead],
        [mx, yMid + hHalf * 0.85, zLead + 0.014],
        [mx, yMid + hHalf, zTrail],
        [mx, yMid - hHalf, zTrail],
      ]);
    }
    paintParts.push(buildClosedTubeFromRings(mirRows, true));
    // Face interna do espelho levemente recuada em prata escuro (#5a6470)
    const zMirrorFace = zHousingCenter + mirDepth * 0.44 + sweepTotal * 0.42;
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xHousingStart + 0.012), side * (xHousingStart + mirSpan - 0.012)),
          Math.max(side * (xHousingStart + 0.012), side * (xHousingStart + mirSpan - 0.012)),
          yHousingCenter - 0.032,
          yHousingCenter + 0.034,
          zMirrorFace - 0.004,
          zMirrorFace + 0.002,
          0.002
        ),
        0x5a6470,
        'silver'
      )
    );
    // S2-C.08: REMOVIDAS tiras pretas coplanares das juntas verticais das portas (fim do "zíper" pontilhado!).
    // A leitura das fendas vem 100% da separação física de 7 mm entre os chanfros sobre o núcleo recuado (-16 mm)!

    // Lateral traseira principal (S2-C.22 (C): topo recuado em R_CHAMFER_REAR = 1.8 cm para soldar 0.0 mm ao micro-chanfro do ombro traseiro!)
    addFenderPatchOverArch(sQuarterStart, sRearOpticCut, arch.zRearAxle, side, 26, 12, R_CHAMFER_REAR);
    // Aba inferior traseira sob a lanterna envolvente (S2-C.22 (C): para em sRearPanel + R_CHAMFER_REAR p/ chanfro vertical de canto 1.8 cm!)
    paintParts.push(
      lockAnalyticNormals(
        buildBeveledPatch(
          4,
          2,
          (u, v) => {
            const s = THREE.MathUtils.lerp(sRearOpticCut, sRearPanel + R_CHAMFER_REAR, u);
            const y = THREE.MathUtils.lerp(Y_KIT_TOP - 0.008, 0.525, v);
            return evalSideSurface(s, y, side);
          },
          {
            bevelRadius: 0.002,
            returnDepth: 0.010,
            bevelEdges: { u0: true, u1: false, v0: false, v1: true },
            outwardRef: [side, 0, 0],
          }
        ),
        (_px, py, pz) => evalBodySideNormal(arch.zMidWB - pz, py, side),
        0.45
      )
    );
    // Aba superior traseira acima da lanterna envolvente (S2-C.22 (C): recuada em R_CHAMFER_REAR no topo e no canto traseiro p/ chanfro contínuo!)
    paintParts.push(
      lockAnalyticNormals(
        buildBeveledPatch(
          4,
          2,
          (u, v) => {
            const s = THREE.MathUtils.lerp(sRearOpticCut, sRearPanel + R_CHAMFER_REAR, u);
            const y = THREE.MathUtils.lerp(0.700, evalBeltY(s) - R_CHAMFER_REAR, v);
            return evalSideSurface(s, y, side);
          },
          {
            bevelRadius: 0.002,
            returnDepth: 0.010,
            bevelEdges: { u0: true, u1: false, v0: true, v1: false },
            outwardRef: [side, 0, 0],
          }
        ),
        (_px, py, pz) => evalBodySideNormal(arch.zMidWB - pz, py, side),
        0.45
      )
    );
    // S2-C.22 (C): Micro-chanfro estampado r = 1.8 cm (2 faixas: 0° / 45° / 90°) em TODO o ombro horizontal traseiro
    // (abaixo do vidro lateral traseiro recuado -1.8 cm -> encosta 0.0 mm na pestana e corre contínuo até a quina da lanterna/Coluna C!)
    paintParts.push(
      buildAnalyticMicroChamferStrip(
        22,
        2,
        (u, v) => {
          const s = THREE.MathUtils.lerp(sQuarterStart, sRearPanel + R_CHAMFER_REAR, u);
          const yBelt = evalBeltY(s);
          const yBot = yBelt - R_CHAMFER_REAR;
          const xBot = evalSideX(s, yBot);
          // Sob o vidro lateral traseiro (s > -1.250): degrau total 1.8 cm encostando no vidro recuado -1.8 cm; sob Coluna C: 1.0 cm soldado 0.0 mm à base da Coluna C!
          const tC = smoothstep(-1.240, -1.310, s);
          const xInsetTop = THREE.MathUtils.lerp(R_CHAMFER_REAR, 0.010, tC);
          const xTop = evalSideX(s, yBelt) - xInsetTop;
          const ang = v * (Math.PI * 0.5); // 0° = lateral vertical (yBelt - 1.8cm), 45° = meio do arco, 90° = crista superior (yBelt)
          const x = side * (xTop + Math.cos(ang) * (xBot - xTop));
          const y = yBot + Math.sin(ang) * R_CHAMFER_REAR;
          const nSide = evalBodySideNormal(s, yBot, side);
          const nTopWin = new THREE.Vector3(side * 0.24, 0.97, 0).normalize();
          const nTopColC = new THREE.Vector3(side * 0.56, 0.83, 0).normalize();
          const nTop = nTopWin.lerp(nTopColC, tC).normalize();
          const normal = nSide.clone().lerp(nTop, v).normalize();
          return { pos: new THREE.Vector3(x, y, sToZ(s)), normal };
        },
        [side * 0.72, 0.69, 0]
      )
    );
    // S2-C.17B: Batente escuro recuado (-14 mm) na parede de corte da lateral traseira em s = sRearOpticCut (zero degrau cinza/preto na dobra da lanterna!)
    const xCutR = evalSideX(sRearOpticCut, 0.612);
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xCutR - 0.032), side * (xCutR - 0.014)),
          Math.max(side * (xCutR - 0.032), side * (xCutR - 0.014)),
          0.526,
          0.699,
          sToZ(sRearOpticCut) + 0.001,
          sToZ(sRearOpticCut) + 0.008,
          0.001
        ),
        coreDarkHex,
        'matte'
      )
    );

    // S2-C.17B: Tampa redonda externa preta do tanque RENTE À CHAPA na lateral DIREITA REAL (projeção total EXATA +4.5 mm, chanfro 2 mm, anel de recesso 1.5 mm em #080a0e!)
    if (side === rightSign) {
      const sFuel = sRearAxle - 0.16;
      const zFuel = sToZ(sFuel);
      const yFuel = 0.725;
      const fuelSurf = evalSideSurface(sFuel, yFuel, rightSign);
      const nFuel = fuelSurf.normal.clone();
      const pFuel0 = fuelSurf.pos.clone(); // 0.0 mm = superfície real do para-lama!
      const qFuel = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), nFuel);

      // Anel de recesso discreto em #080a0e (altura +1.5 mm acima da chapa, r = 4.75 cm)
      const wellGeo = new THREE.CylinderGeometry(0.0475, 0.0480, 0.0045, 24);
      wellGeo.applyQuaternion(qFuel);
      wellGeo.translate(pFuel0.x - nFuel.x * 0.00075, pFuel0.y - nFuel.y * 0.00075, pFuel0.z - nFuel.z * 0.00075);
      saiaTrimParts.push(tagSaiaTrimPart(wellGeo, 0x080a0e, 'matte'));

      // Base da tampa preta (-1.5 mm .. +2.2 mm) + chanfro superior de 2.0 mm (+2.2 mm .. +4.2 mm, r = 4.45 -> 4.25 cm)
      const capBaseGeo = new THREE.CylinderGeometry(0.0445, 0.0448, 0.0037, 24);
      capBaseGeo.applyQuaternion(qFuel);
      capBaseGeo.translate(pFuel0.x + nFuel.x * 0.00035, pFuel0.y + nFuel.y * 0.00035, pFuel0.z + nFuel.z * 0.00035);
      saiaTrimParts.push(tagSaiaTrimPart(capBaseGeo, 0x14171d, 'satin'));

      const capBevelGeo = new THREE.CylinderGeometry(0.0425, 0.0445, 0.0020, 24);
      capBevelGeo.applyQuaternion(qFuel);
      capBevelGeo.translate(pFuel0.x + nFuel.x * 0.0032, pFuel0.y + nFuel.y * 0.0032, pFuel0.z + nFuel.z * 0.0032);
      saiaTrimParts.push(tagSaiaTrimPart(capBevelGeo, 0x14171d, 'satin'));

      // Pega central horizontal discreta integrada (face externa exata em +4.5 mm!)
      const gripGeo = buildChamferedPrismBounds(-0.028, 0.028, -0.0006, 0.0006, -0.0055, 0.0055, 0.0004);
      gripGeo.rotateY(Math.PI * 0.5);
      gripGeo.applyQuaternion(qFuel);
      gripGeo.translate(pFuel0.x + nFuel.x * 0.0039, pFuel0.y + nFuel.y * 0.0039, pFuel0.z + nFuel.z * 0.0039);
      saiaTrimParts.push(tagSaiaTrimPart(gripGeo, 0x1c2028, 'satin'));

      // Miolo metálico cromado rente (+4.5 mm exatos) + fenda preta da chave embutida
      const lockGeo = new THREE.CylinderGeometry(0.0065, 0.0068, 0.0012, 14);
      lockGeo.applyQuaternion(qFuel);
      lockGeo.translate(pFuel0.x + nFuel.x * 0.0039, pFuel0.y + nFuel.y * 0.0039, pFuel0.z + nFuel.z * 0.0039);
      frontOpticsParts.push(setGeometryUvRect(lockGeo, 0.26, 0.26, 0.49, 0.49));
      const slotGeo = buildChamferedPrismBounds(-0.0036, 0.0036, -0.0003, 0.0003, -0.0009, 0.0009, 0.0001);
      slotGeo.applyQuaternion(qFuel);
      slotGeo.translate(pFuel0.x + nFuel.x * 0.0044, pFuel0.y + nFuel.y * 0.0044, pFuel0.z + nFuel.z * 0.0044);
      saiaTrimParts.push(tagSaiaTrimPart(slotGeo, coreDarkHex, 'matte'));
    }

    // S2-C.24: Saia lateral alinhada com delta = 0.000 m aos arcos dianteiro/traseiro (sSkirtF = sFrontAxle - rArch, sSkirtR = sRearAxle + rArch)
    //          e borda inferior única horizontal contínua em Y_SKIRT_BOTTOM = 0.140 m de arco a arco!
    const sSkirtF = sFrontAxle - arch.archRadiusM;
    const sSkirtR = sRearAxle + arch.archRadiusM;
    const orientSide = (arr: THREE.Vector3[]) => (side > 0 ? arr.reverse() : arr);
    const moldProf: Pt2[] = [
      [-0.032, -0.020],
      [0.000, -0.020],
      [0.000, -0.008],
      [-0.006, 0.000], // chanfro superior contínuo de 1.2 cm até Y_KIT_TOP = 0.435 m!
      [-0.032, 0.000],
    ];
    const stripeProf: Pt2[] = [[-0.004, -0.005], [0.003, -0.005], [0.003, 0.005], [-0.004, 0.005]];
    const skirtProf: Pt2[] = [
      [-0.080, Y_SKIRT_BOTTOM - Y_KIT_TOP], // recolhimento inferior até y = 0.140 m!
      [-0.020, Y_SKIRT_BOTTOM - Y_KIT_TOP],
      [-0.002, Y_SKIRT_BOTTOM + 0.08 - Y_KIT_TOP],
      [0.000, -0.020],                      // encerra exatamente em y = 0.415 m sob o friso moldProf (ZERO z-fighting coplanar!)
      [-0.044, -0.020],
      [-0.080, Y_SKIRT_BOTTOM - Y_KIT_TOP + 0.02],
    ];
    const sideSegments: Array<[number, number]> = [
      [sSkirtF, sDoorFront + 0.00175],
      [sDoorFront - 0.00175, sDoorRear + 0.00175],
      [sDoorRear - 0.00175, sSkirtR],
    ];
    // S2-C.25: Fundo escuro da fenda da porta na saia encerrando estritamente acima da longarina contínua (ySkirtGapBot = 0.158 m)
    const ySkirtGapBot = Y_SKIRT_BOTTOM + 0.018; // 0.158 m — zero corte na borda inferior horizontal contínua!
    for (const sGap of [sDoorFront, sDoorRear]) {
      const zGap = sToZ(sGap);
      const gapPts = [
        new THREE.Vector3(side * (HALF_W_KIT - 0.018), ySkirtGapBot, zGap),
        new THREE.Vector3(side * (HALF_W_KIT - 0.006), 0.220, zGap),
        new THREE.Vector3(side * (HALF_W_KIT - 0.004), Y_KIT_TOP + 0.010, zGap),
      ];
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildSweptStrip(
            gapPts,
            [[-0.004, -0.010], [0.004, -0.010], [0.004, 0.002], [-0.004, 0.002]],
            { upHint: [side, 0, 0], capEnds: true }
          ),
          coreDarkHex,
          'matte'
        )
      );
    }
    // Borda inferior contínua de arco a arco (y = Y_SKIRT_BOTTOM = 0.140..0.155 m -> zero quebras verticais sob as fendas da porta!)
    const rockerBottomPts = orientSide([
      new THREE.Vector3(side * HALF_W_KIT, Y_KIT_TOP, sToZ(sSkirtF)),
      new THREE.Vector3(side * HALF_W_KIT, Y_KIT_TOP, sToZ(sSkirtR)),
    ]);
    const rockerBottomProf: Pt2[] = [
      [-0.080, Y_SKIRT_BOTTOM - Y_KIT_TOP],
      [-0.020, Y_SKIRT_BOTTOM - Y_KIT_TOP],
      [-0.0165, Y_SKIRT_BOTTOM + 0.015 - Y_KIT_TOP],
      [-0.046, Y_SKIRT_BOTTOM + 0.015 - Y_KIT_TOP],
      [-0.080, Y_SKIRT_BOTTOM + 0.020 - Y_KIT_TOP],
    ];
    saiaTrimParts.push(tagSaiaTrimPart(buildSweptStrip(rockerBottomPts, rockerBottomProf, { upHint: [0, 1, 0], capEnds: true }), skirtTitanHex, 'silver'));
    for (const [segA, segB] of sideSegments) {
      if (segA <= segB + 0.004) continue;
      const moldPts = orientSide([
        new THREE.Vector3(side * HALF_W_KIT, Y_KIT_TOP, sToZ(segA)),
        new THREE.Vector3(side * HALF_W_KIT, Y_KIT_TOP, sToZ(segB)),
      ]);
      saiaTrimParts.push(tagSaiaTrimPart(buildSweptStrip(moldPts, moldProf, { upHint: [0, 1, 0], capEnds: true }), beltMoldingHex, 'satin'));

      const stripePts = orientSide([
        new THREE.Vector3(side * HALF_W_KIT, Y_PINSTRIPE, sToZ(segA)),
        new THREE.Vector3(side * HALF_W_KIT, Y_PINSTRIPE, sToZ(segB)),
      ]);
      saiaTrimParts.push(tagSaiaTrimPart(buildSweptStrip(stripePts, stripeProf, { upHint: [0, 1, 0], capEnds: true }), gtiPinstripeHex, 'satin'));

      const skirtPts = orientSide([
        new THREE.Vector3(side * HALF_W_KIT, Y_KIT_TOP, sToZ(segA)),
        new THREE.Vector3(side * HALF_W_KIT, Y_KIT_TOP, sToZ(segB)),
      ]);
      saiaTrimParts.push(tagSaiaTrimPart(buildSweptStrip(skirtPts, skirtProf, { upHint: [0, 1, 0], capEnds: true }), skirtTitanHex, 'silver'));
    }
    // S2-C.21: Badge lateral "GT" (7.5 × 2.6 cm) nítido projetado +2.5 mm fora da face do filete (HALF_W_KIT + 0.0055 m, base física + face dielétrica -> ZERO z-fighting!)
    const zSideBadge = sToZ(-0.56);
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (HALF_W_KIT + 0.0020), side * (HALF_W_KIT + 0.0051)),
          Math.max(side * (HALF_W_KIT + 0.0020), side * (HALF_W_KIT + 0.0051)),
          Y_PINSTRIPE - 0.0135,
          Y_PINSTRIPE + 0.0135,
          zSideBadge - 0.0385,
          zSideBadge + 0.0385,
          0.0012
        ),
        0x101318,
        'satin'
      )
    );
    const sideBadge = new THREE.PlaneGeometry(0.075, 0.026);
    sideBadge.rotateY(side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
    sideBadge.translate(side * (HALF_W_KIT + 0.0055), Y_PINSTRIPE, zSideBadge);
    frontOpticsParts.push(setGeometryUvRect(sideBadge, 0.005, 0.314, 0.245, 0.372));
  }

  // ==========================================================================
  // 7C. PARA-CHOQUES ENVOLVENTES ESCULPIDOS S2-C.23 + INTEGRAÇÃO S2-C.24 AOS ARCOS:
  //     - Cantos horizontais arredondados r = 6.0 cm (4 segmentos/canto) + arqueamento parabólico central +1.8 cm
  //     - Dobra lateral dianteira travada em deltaS = 0.000 m / deltaX = 0.000 m no início do arco dianteiro
  //     - Normais analíticas contínuas em Float32Array, FrontSide CCW, Uint16Array 100%, 0 draw calls extras!
  // ==========================================================================
  const zFrontBmpTip = sToZ(sFrontBumper);
  const zRearBmpTip = sToZ(sRearBumper);
  const zBumpFaceF = zFrontBmpTip - 0.010;
  const zBumpFaceR = zRearBmpTip + 0.010;
  const zBmpFrontWingEnd = sToZ(sFrontAxle + arch.archRadiusM); // deltaS = 0.000 m exatos no início do arco de roda dianteiro!
  const zBmpRearWingEnd = sToZ(sRearAxle - arch.archRadiusM);   // deltaS = 0.000 m exatos no fim do arco de roda traseiro!

  const R_BUMPER_CORNER = 0.060; // S2-C.23: r = 6.0 cm (4 segmentos por canto)
  const R_BUMPER_TOP = 0.028;    // S2-C.23: borda superior arredondada r = 2.8 cm (2 faixas)
  const BUMPER_CROWN = 0.018;    // S2-C.23: arqueamento parabólico central +1.8 cm: 0.018 * (1 - (x / HALF_W_KIT)^2)
  const evalBumperCrown = (x: number): number => {
    const xr = THREE.MathUtils.clamp(x / HALF_W_KIT, -1, 1);
    return BUMPER_CROWN * (1 - xr * xr);
  };
  const evalBumperCrownSlopeX = (x: number): number => {
    const xr = THREE.MathUtils.clamp(x / HALF_W_KIT, -1, 1);
    return (2 * BUMPER_CROWN * xr) / HALF_W_KIT;
  };
  // Face frontal exata (x, y) sobre o para-choque esculpido dianteiro (usada p/ neblinas e placa GLG-1993 a +2.0 mm!)
  const evalFrontBumperFace = (x: number, y: number): { pos: THREE.Vector3; normal: THREE.Vector3 } => {
    const zBase = zFrontBmpTip - evalBumperCrown(x);
    let inset = 0;
    let ny = 0;
    const yTopF = Y_KIT_TOP + 0.002; // 0.437 m
    const yArcStartF = yTopF - R_BUMPER_TOP; // 0.409 m
    const yTuckStartF = 0.248; // 10.0 cm acima de yBottom = 0.148 m
    if (y > yArcStartF) {
      const dy = THREE.MathUtils.clamp(y - yArcStartF, 0, R_BUMPER_TOP);
      const cosT = Math.sqrt(Math.max(0, 1 - Math.pow(dy / R_BUMPER_TOP, 2)));
      inset = R_BUMPER_TOP * (1 - cosT);
      ny = dy / R_BUMPER_TOP;
    } else if (y < yTuckStartF) {
      const u = THREE.MathUtils.clamp((yTuckStartF - y) / 0.100, 0, 1);
      inset = 0.045 * Math.pow(u, 1.35);
      const slope = 0.045 * 1.35 * Math.pow(Math.max(u, 0.01), 0.35) / 0.100;
      ny = -slope / Math.sqrt(1 + slope * slope);
    }
    const nx = evalBumperCrownSlopeX(x);
    const nh = new THREE.Vector3(nx, 0, -1).normalize();
    const nHorizScale = Math.sqrt(Math.max(0.01, 1 - ny * ny));
    const normal = new THREE.Vector3(nh.x * nHorizScale, ny, nh.z * nHorizScale).normalize();
    return {
      pos: new THREE.Vector3(x - nh.x * inset, y, zBase - nh.z * inset),
      normal,
    };
  };

  interface BumperPlanStation {
    x: number;
    z: number;
    nx: number;
    nz: number;
    wingBlend: number; // 0 = face frontal/traseira e cantos (tuck completo -4.5/-5.5 cm), 1 = ponta junto ao arco de roda (soldada em -2.0 cm da saia!)
  }

  // Planta horizontal envolvente (x, z) com cantos circulares reais r = 6.0 cm (4 segmentos/canto) e arqueamento +1.8 cm
  const buildSculptedBumperPlanXZ = (
    zWingEnd: number,
    zTip: number,
    isFront: boolean
  ): BumperPlanStation[] => {
    const zSign = isFront ? -1 : 1;
    const xC = HALF_W_KIT - R_BUMPER_CORNER; // 0.802 m
    const crownAtCorner = evalBumperCrown(xC);
    const zTipCorner = zTip + zSign * crownAtCorner;
    const zCornerC = zTipCorner - zSign * R_BUMPER_CORNER;
    const cornerSegs = 4;
    const faceSegs = 10;
    const stations: BumperPlanStation[] = [];

    // 1. Asa esquerda (-HALF_W_KIT) do arco de roda até o início do canto r = 6.0 cm
    stations.push({ x: -HALF_W_KIT, z: zWingEnd, nx: -1, nz: 0, wingBlend: 1.0 });
    stations.push({ x: -HALF_W_KIT, z: THREE.MathUtils.lerp(zWingEnd, zCornerC, 0.55), nx: -1, nz: 0, wingBlend: 0.45 });

    // 2. Canto esquerdo arredondado r = 6.0 cm (4 segmentos: 0°, 22.5°, 45°, 67.5°, 90°)
    for (let k = 0; k <= cornerSegs; k++) {
      const f = k / cornerSegs;
      const ang = f * (Math.PI * 0.5);
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      const px = -xC - cosA * R_BUMPER_CORNER;
      const pz = zCornerC + zSign * sinA * R_BUMPER_CORNER;
      // Mistura suave da normal no fim do arco (f=1) com a inclinação parabólica da face
      const nFaceSlope = evalBumperCrownSlopeX(-xC);
      const nxRaw = -cosA + (f === 1 ? nFaceSlope : 0);
      const nzRaw = zSign * sinA;
      const invLen = 1 / Math.hypot(nxRaw, nzRaw);
      stations.push({
        x: px,
        z: pz,
        nx: nxRaw * invLen,
        nz: nzRaw * invLen,
        wingBlend: k === 0 ? 0.15 : 0.0,
      });
    }

    // 3. Face frontal/traseira com arqueamento parabólico central +1.8 cm (10 segmentos)
    for (let k = 1; k < faceSegs; k++) {
      const u = k / faceSegs;
      const px = THREE.MathUtils.lerp(-xC, xC, u);
      const pz = zTip + zSign * evalBumperCrown(px);
      const nxRaw = evalBumperCrownSlopeX(px);
      const nzRaw = zSign;
      const invLen = 1 / Math.hypot(nxRaw, nzRaw);
      stations.push({ x: px, z: pz, nx: nxRaw * invLen, nz: nzRaw * invLen, wingBlend: 0.0 });
    }

    // 4. Canto direito arredondado r = 6.0 cm (4 segmentos: 90°, 67.5°, 45°, 22.5°, 0°)
    for (let k = 0; k <= cornerSegs; k++) {
      const f = 1 - k / cornerSegs;
      const ang = f * (Math.PI * 0.5);
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      const px = xC + cosA * R_BUMPER_CORNER;
      const pz = zCornerC + zSign * sinA * R_BUMPER_CORNER;
      const nFaceSlope = evalBumperCrownSlopeX(xC);
      const nxRaw = cosA + (k === 0 ? nFaceSlope : 0);
      const nzRaw = zSign * sinA;
      const invLen = 1 / Math.hypot(nxRaw, nzRaw);
      stations.push({
        x: px,
        z: pz,
        nx: nxRaw * invLen,
        nz: nzRaw * invLen,
        wingBlend: k === cornerSegs ? 0.15 : 0.0,
      });
    }

    // 5. Asa direita (+HALF_W_KIT) de volta até o arco de roda
    stations.push({ x: HALF_W_KIT, z: THREE.MathUtils.lerp(zWingEnd, zCornerC, 0.55), nx: 1, nz: 0, wingBlend: 0.45 });
    stations.push({ x: HALF_W_KIT, z: zWingEnd, nx: 1, nz: 0, wingBlend: 1.0 });
    return stations;
  };

  interface BumperRingDef {
    y: number;
    insetFace: number; // recuo para dentro na face e cantos (m)
    insetWing: number; // recuo para dentro na ponta junto ao arco de roda (m, soldado à saia lateral -2.0 cm!)
    ny: number;        // componente vertical da normal analítica (-1..+1)
  }

  // Loft paramétrico contínuo de 5 faixas verticais com normais analíticas Float32Array e FrontSide CCW garantido
  const buildSculptedBumperLoft = (
    plan: readonly BumperPlanStation[],
    rings: readonly BumperRingDef[],
    isFront: boolean,
    outOffset = 0,
    closeWingCaps = true
  ): THREE.BufferGeometry => {
    const nP = plan.length;
    const nR = rings.length;
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i < nP; i++) {
      const st = plan[i];
      const u = i / Math.max(1, nP - 1);
      for (let j = 0; j < nR; j++) {
        const rg = rings[j];
        const v = j / Math.max(1, nR - 1);
        const inset = THREE.MathUtils.lerp(rg.insetFace, rg.insetWing, st.wingBlend);
        const ny = rg.ny;
        const nHScale = Math.sqrt(Math.max(0, 1 - ny * ny));
        const nnx = st.nx * nHScale;
        const nny = ny;
        const nnz = st.nz * nHScale;
        const px = st.x - st.nx * inset + nnx * outOffset;
        const py = rg.y + nny * outOffset;
        const pz = st.z - st.nz * inset + nnz * outOffset;
        positions.push(px, py, pz);
        normals.push(nnx, nny, nnz);
        uvs.push(u, v);
      }
    }

    const pA = new THREE.Vector3(), pB = new THREE.Vector3(), pC = new THREE.Vector3(), triN = new THREE.Vector3(), avgN = new THREE.Vector3();
    for (let i = 0; i < nP - 1; i++) {
      for (let j = 0; j < nR - 1; j++) {
        const a = i * nR + j;
        const b = (i + 1) * nR + j;
        const c = i * nR + (j + 1);
        const d = (i + 1) * nR + (j + 1);
        pA.set(positions[a * 3], positions[a * 3 + 1], positions[a * 3 + 2]);
        pB.set(positions[b * 3], positions[b * 3 + 1], positions[b * 3 + 2]);
        pC.set(positions[c * 3], positions[c * 3 + 1], positions[c * 3 + 2]);
        avgN.set(
          normals[a * 3] + normals[b * 3] + normals[c * 3] + normals[d * 3],
          normals[a * 3 + 1] + normals[b * 3 + 1] + normals[c * 3 + 1] + normals[d * 3 + 1],
          normals[a * 3 + 2] + normals[b * 3 + 2] + normals[c * 3 + 2] + normals[d * 3 + 2]
        );
        triN.subVectors(pB, pA).cross(new THREE.Vector3().subVectors(pC, pA));
        if (triN.dot(avgN) >= 0) indices.push(a, b, d, a, d, c);
        else indices.push(a, c, d, a, d, b);
      }
    }

    // Fechamento limpo das 2 pontas nos arcos de roda (sem vão oco olhando pela caixa de roda)
    if (closeWingCaps) {
      for (const [endIdx, sideSign] of [[0, -1], [nP - 1, 1]] as const) {
        const st = plan[endIdx];
        const capN = new THREE.Vector3(0, 0, isFront ? 1 : -1);
        const innerX = sideSign * (HALF_W_KIT - 0.085);
        const baseV = positions.length / 3;
        for (let j = 0; j < nR; j++) {
          const rg = rings[j];
          const inset = THREE.MathUtils.lerp(rg.insetFace, rg.insetWing, st.wingBlend);
          const ox = st.x - st.nx * inset;
          positions.push(ox, rg.y, st.z, innerX, rg.y, st.z);
          normals.push(capN.x, capN.y, capN.z, capN.x, capN.y, capN.z);
          uvs.push(0, j / (nR - 1), 1, j / (nR - 1));
        }
        for (let j = 0; j < nR - 1; j++) {
          const a = baseV + j * 2;
          const b = a + 1;
          const c = a + 2;
          const d = a + 3;
          pA.set(positions[a * 3], positions[a * 3 + 1], positions[a * 3 + 2]);
          pB.set(positions[b * 3], positions[b * 3 + 1], positions[b * 3 + 2]);
          pC.set(positions[c * 3], positions[c * 3 + 1], positions[c * 3 + 2]);
          triN.subVectors(pB, pA).cross(new THREE.Vector3().subVectors(pC, pA));
          if (triN.dot(capN) >= 0) indices.push(a, b, d, a, d, c);
          else indices.push(a, c, d, a, d, b);
        }
      }
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(indices), 1));
    return g;
  };

  // Prateleira horizontal superior soldada 0.0 mm ao último anel (90°) do loft curvo (r = 6.0 cm + arqueamento +1.8 cm!)
  const buildSculptedTopDeck = (
    plan: readonly BumperPlanStation[],
    topRing: BumperRingDef,
    yTop: number,
    zWingEnd: number,
    zTip: number,
    isFront: boolean
  ): THREE.BufferGeometry => {
    const nP = plan.length;
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const xInnerLim = HALF_W_KIT - 0.118;
    const zInnerTarget = isFront ? Math.min(zWingEnd, zTip + 0.095) : Math.max(zWingEnd, zTip - 0.095);
    for (let i = 0; i < nP; i++) {
      const st = plan[i];
      const inset = THREE.MathUtils.lerp(topRing.insetFace, topRing.insetWing, st.wingBlend);
      const ox = st.x - st.nx * inset;
      const oz = st.z - st.nz * inset;
      const ix = THREE.MathUtils.clamp(ox, -xInnerLim, xInnerLim);
      const iz = isFront ? Math.min(zWingEnd, Math.max(oz + 0.025, zInnerTarget)) : Math.max(zWingEnd, Math.min(oz - 0.025, zInnerTarget));
      const u = i / Math.max(1, nP - 1);
      positions.push(ox, yTop, oz, ix, yTop, iz);
      normals.push(0, 1, 0, 0, 1, 0);
      uvs.push(u, 0, u, 1);
    }
    const vUp = new THREE.Vector3(0, 1, 0);
    const pA = new THREE.Vector3(), pB = new THREE.Vector3(), pC = new THREE.Vector3(), triN = new THREE.Vector3();
    for (let i = 0; i < nP - 1; i++) {
      const a = i * 2;
      const b = (i + 1) * 2;
      const c = i * 2 + 1;
      const d = (i + 1) * 2 + 1;
      pA.set(positions[a * 3], positions[a * 3 + 1], positions[a * 3 + 2]);
      pB.set(positions[b * 3], positions[b * 3 + 1], positions[b * 3 + 2]);
      pC.set(positions[c * 3], positions[c * 3 + 1], positions[c * 3 + 2]);
      triN.subVectors(pB, pA).cross(new THREE.Vector3().subVectors(pC, pA));
      if (triN.dot(vUp) >= 0) indices.push(a, b, d, a, d, c);
      else indices.push(a, c, d, a, d, b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(indices), 1));
    return g;
  };

  // Filete vermelho contínuo seguindo exatamente a planta curva r = 6.0 cm + arqueamento +1.8 cm (+2.5 mm orgânico, 0.0 mm quebra!)
  const buildSculptedPinstripe = (
    plan: readonly BumperPlanStation[],
    yCenter: number,
    halfH: number,
    yArcStart: number,
    isFront: boolean
  ): THREE.BufferGeometry => {
    const evalArcInset = (yVal: number): number => {
      if (yVal <= yArcStart) return 0;
      const dy = THREE.MathUtils.clamp(yVal - yArcStart, 0, R_BUMPER_TOP);
      return R_BUMPER_TOP * (1 - Math.sqrt(Math.max(0, 1 - Math.pow(dy / R_BUMPER_TOP, 2))));
    };
    const insetBot = evalArcInset(yCenter - halfH);
    const insetTop = evalArcInset(yCenter + halfH);
    // Anéis da fita do filete: fundo ancorado -10 mm dentro -> face externa +2.5 mm limpa -> topo ancorado -10 mm dentro
    const stripeRings: BumperRingDef[] = [
      { y: yCenter - halfH, insetFace: 0.012, insetWing: 0.012, ny: -1 },
      { y: yCenter - halfH, insetFace: insetBot - 0.0025, insetWing: -0.0025, ny: 0 },
      { y: yCenter + halfH, insetFace: insetTop - 0.0025, insetWing: -0.0025, ny: 0 },
      { y: yCenter + halfH, insetFace: 0.012, insetWing: 0.012, ny: 1 },
    ];
    return buildSculptedBumperLoft(plan, stripeRings, isFront, 0, false);
  };

  // ---- 1. PARA-CHOQUE DIANTEIRO ENVOLVENTE S2-C.23 ----
  // Cantos r = 6.0 cm (4 seg), arqueamento +1.8 cm, borda superior r = 2.8 cm (2 faixas), under-tuck -4.5 cm nos 10 cm inferiores!
  const bTopD45 = R_BUMPER_TOP * (1 - Math.SQRT1_2); // 0.008201 m
  const yTopBmpF = Y_KIT_TOP + 0.002; // 0.437 m
  const bmpFrontPlan = buildSculptedBumperPlanXZ(zBmpFrontWingEnd, zFrontBmpTip, true);
  const bmpFrontRings: BumperRingDef[] = [
    { y: 0.148, insetFace: 0.045, insetWing: 0.018, ny: -0.46 },                   // Base: recuo inferior -4.5 cm (ponta soldada 0.0 mm ao tuck do arco em y=0.148!)
    { y: 0.198, insetFace: 0.019, insetWing: 0.0055, ny: -0.34 },                  // Meio do under-tuck (curva suave nos 10 cm inferiores)
    { y: 0.248, insetFace: 0.000, insetWing: 0.000, ny: 0.00 },                    // Base da faixa principal vertical (neblinas + placa)
    { y: yTopBmpF - R_BUMPER_TOP, insetFace: 0.000, insetWing: 0.000, ny: 0.00 },  // 0°: início da borda superior arredondada r = 2.8 cm
    { y: yTopBmpF - bTopD45, insetFace: bTopD45, insetWing: bTopD45, ny: Math.SQRT1_2 }, // 45°: centro da borda superior r = 2.8 cm
    { y: yTopBmpF, insetFace: R_BUMPER_TOP, insetWing: R_BUMPER_TOP, ny: 1.00 },   // 90°: crista superior soldada 0.0 mm à mesa!
  ];
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSculptedBumperLoft(bmpFrontPlan, bmpFrontRings, true, 0, true), skirtTitanHex, 'silver'),
    // Mesa horizontal superior curva soldada 0.0 mm ao bordo 90° (r = 6.0 cm + arqueamento +1.8 cm)
    tagSaiaTrimPart(
      buildSculptedTopDeck(bmpFrontPlan, bmpFrontRings[bmpFrontRings.length - 1], yTopBmpF, zBmpFrontWingEnd, zFrontBmpTip, true),
      skirtTitanHex,
      'silver'
    ),
    // Fundo inferior recolhido (chin tray) estritamente dentro do recuo -4.5 cm (ZERO vazamento nos cantos!)
    tagSaiaTrimPart(
      buildChamferedPrismBounds(
        -(HALF_W_KIT - 0.068),
        HALF_W_KIT - 0.068,
        0.148,
        0.168,
        zFrontBmpTip + 0.048,
        zBmpFrontWingEnd,
        0.002
      ),
      skirtTitanHex,
      'silver'
    )
  );
  // S2-C.20 (preservado): Faixa vermelha frontal contínua abaixo dos faróis e grade (y ∈ [Y_KIT_TOP - 0.008, 0.487 m], x ∈ [-0.688, +0.688])
  paintParts.push(
    buildBeveledPatch(
      8,
      2,
      (u, v) => {
        const x = THREE.MathUtils.lerp(-0.688, 0.688, u);
        const y = THREE.MathUtils.lerp(Y_KIT_TOP - 0.008, 0.487, v);
        return {
          pos: new THREE.Vector3(x, y, evalFrontFasciaZ(y)),
          normal: new THREE.Vector3(0, Math.sin(FASCIA_TILT_RAD), -Math.cos(FASCIA_TILT_RAD)).normalize(),
        };
      },
      { bevelRadius: 0.002, returnDepth: 0.008, bevelEdges: { u0: false, u1: false, v0: false, v1: true }, outwardRef: [0, 0.12, -0.99] }
    )
  );
  // S2-C.20 (preservado): Faixa vermelha frontal estendida até |x| = HALF_W_BODY abaixo da lente âmbar
  for (const side of [-1, 1] as const) {
    paintParts.push(
      buildBeveledPatch(
        8,
        3,
        (u, v) => {
          const ang = u * (Math.PI * 0.5);
          const sinA = Math.sin(ang);
          const cosA = Math.cos(ang);
          const y = THREE.MathUtils.lerp(Y_KIT_TOP - 0.008, 0.488, v);
          const xStart = 0.682;
          const xEnd = Math.max(halfWDoor, evalSideX(sFenderOpticCut, y));
          const zStart = evalFrontFasciaZ(y);
          const zEnd = sToZ(sFenderOpticCut - 0.006);
          const px = side * (xStart + (xEnd - xStart) * sinA);
          const pz = zStart + (zEnd - zStart) * (1 - cosA);
          return {
            pos: new THREE.Vector3(px, y, pz),
            normal: new THREE.Vector3(side * sinA, 0.08, -cosA).normalize(),
          };
        },
        { bevelRadius: 0.001, returnDepth: 0.008, bevelEdges: { u0: false, u1: false, v0: false, v1: false }, outwardRef: [side * 0.72, 0.12, -0.68] }
      )
    );
    const xWingSealF = evalSideX(sFenderOpticCut, Y_KIT_TOP) - 0.024;
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xWingSealF - 0.016), side * xWingSealF),
          Math.max(side * (xWingSealF - 0.016), side * xWingSealF),
          Y_KIT_TOP - 0.006,
          Y_KIT_TOP + 0.005,
          sToZ(sFenderOpticCut) + 0.015,
          zBmpFrontWingEnd,
          0.001
        ),
        seamCoreHex,
        'interior'
      )
    );
  }
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.670, 0.670, Y_KIT_TOP - 0.006, Y_KIT_TOP + 0.005, zNose + 0.028, zNose + 0.052, 0.001),
      seamCoreHex,
      'interior'
    )
  );
  // Filete vermelho dianteiro S2-C.23 acompanhando exatamente a curva r = 6.0 cm + arqueamento +1.8 cm (+2.5 mm, 0.0 mm quebra!)
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSculptedPinstripe(bmpFrontPlan, Y_PINSTRIPE, 0.0055, yTopBmpF - R_BUMPER_TOP, true), gtiPinstripeHex, 'satin')
  );

  // ---- 2. PARA-CHOQUE TRASEIRO ENVOLVENTE S2-C.23 ----
  // Cantos r = 6.0 cm (4 seg), arqueamento +1.8 cm, borda superior r = 2.8 cm (2 faixas), under-tuck -5.5 cm nos 10 cm inferiores!
  const yTopBmpR = Y_KIT_TOP + 0.004; // 0.439 m
  const bmpRearPlan = buildSculptedBumperPlanXZ(zBmpRearWingEnd, zRearBmpTip, false);
  const bmpRearRings: BumperRingDef[] = [
    { y: 0.175, insetFace: 0.055, insetWing: 0.01125, ny: -0.52 },                 // Base: recuo inferior -5.5 cm (ponta traseira soldada 0.0 mm ao tuck do arco em y=0.175!)
    { y: 0.225, insetFace: 0.023, insetWing: 0.000, ny: -0.38 },                   // Meio do under-tuck (transição curva nos 10 cm inferiores)
    { y: 0.275, insetFace: 0.000, insetWing: 0.000, ny: 0.00 },                    // Base da faixa principal vertical
    { y: yTopBmpR - R_BUMPER_TOP, insetFace: 0.000, insetWing: 0.000, ny: 0.00 },  // 0°: início da borda superior arredondada r = 2.8 cm
    { y: yTopBmpR - bTopD45, insetFace: bTopD45, insetWing: bTopD45, ny: Math.SQRT1_2 }, // 45°: centro da borda superior r = 2.8 cm
    { y: yTopBmpR, insetFace: R_BUMPER_TOP, insetWing: R_BUMPER_TOP, ny: 1.00 },   // 90°: crista superior soldada 0.0 mm à mesa!
  ];
  // Friso superior preto acetinado do para-choque traseiro acompanhando 100% a curva r = 6.0 cm e borda superior r = 2.8 cm (+1.2 mm proud)
  const bmpRearTopTrimRings: BumperRingDef[] = [
    { y: yTopBmpR - R_BUMPER_TOP + 0.011, insetFace: 0.0022, insetWing: 0.0022, ny: 0.28 },
    { y: yTopBmpR - bTopD45, insetFace: bTopD45, insetWing: bTopD45, ny: Math.SQRT1_2 },
    { y: yTopBmpR, insetFace: R_BUMPER_TOP, insetWing: R_BUMPER_TOP, ny: 1.00 },
  ];
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSculptedBumperLoft(bmpRearPlan, bmpRearRings, false, 0, true), skirtTitanHex, 'silver'),
    tagSaiaTrimPart(buildSculptedBumperLoft(bmpRearPlan, bmpRearTopTrimRings, false, 0.0012, false), beltMoldingHex, 'satin'),
    // Mesa horizontal superior preta curva soldada 0.0 mm ao bordo 90° (r = 6.0 cm + arqueamento +1.8 cm)
    tagSaiaTrimPart(
      buildSculptedTopDeck(bmpRearPlan, bmpRearRings[bmpRearRings.length - 1], yTopBmpR + 0.0012, zBmpRearWingEnd, zRearBmpTip, false),
      beltMoldingHex,
      'satin'
    ),
    // Fundo recolhido traseiro fechado estritamente dentro do recuo -5.5 cm (ZERO caixa aparente nos cantos!)
    tagSaiaTrimPart(
      buildChamferedPrismBounds(
        -(HALF_W_KIT - 0.072),
        HALF_W_KIT - 0.072,
        0.175,
        0.196,
        zBmpRearWingEnd,
        zRearBmpTip - 0.056,
        0.002
      ),
      skirtTitanHex,
      'silver'
    )
  );
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildBeveledPatch(
        8,
        1,
        (u, v) => {
          const xLim = evalSideX(sRearPanel, Y_KIT_TOP) - 0.008;
          const x = THREE.MathUtils.lerp(-xLim, xLim, u);
          const y = THREE.MathUtils.lerp(Y_KIT_TOP - 0.005, Y_KIT_TOP + 0.006, v);
          return {
            pos: new THREE.Vector3(x, y, zRearPanel + hatchBowCore(x) - 0.008),
            normal: new THREE.Vector3(0, 0, 1),
          };
        },
        { bevelRadius: 0.001, returnDepth: 0.018, bevelEdges: { u0: true, u1: true, v0: true, v1: true }, outwardRef: [0, 0, 1] }
      ),
      seamCoreHex,
      'interior'
    )
  );
  for (const side of [-1, 1] as const) {
    const xWingSealR = evalSideX(sRearPanel, Y_KIT_TOP) - 0.010;
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xWingSealR - 0.018), side * xWingSealR),
          Math.max(side * (xWingSealR - 0.018), side * xWingSealR),
          Y_KIT_TOP - 0.006,
          Y_KIT_TOP + 0.006,
          zBmpRearWingEnd,
          zRearPanel - 0.008,
          0.001
        ),
        seamCoreHex,
        'interior'
      )
    );
  }
  // Filete vermelho traseiro S2-C.23 acompanhando exatamente a curva r = 6.0 cm + arqueamento +1.8 cm (+2.5 mm, 0.0 mm quebra!)
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSculptedPinstripe(bmpRearPlan, Y_PINSTRIPE, 0.005, yTopBmpR - R_BUMPER_TOP, false), gtiPinstripeHex, 'satin')
  );
  // Extrator / antepara interna escura recuada atrás do under-tuck -5.5 cm (espaço limpo p/ ponteira dupla cromada!)
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.46, 0.46, 0.178, 0.236, zRearBmpTip - 0.095, zRearBmpTip - 0.056, 0.004),
      beltMoldingHex,
      'satin'
    )
  );

  // ==========================================================================
  // 7D. ARCO 3D FECHADO (COLUNA A + LONGARINA SOLDADA AO TETO) + COLUNA C SÓLIDA + TRAVESSAS ARQUEADAS 100% ESTANQUES (S2-C.15A)!
  // ==========================================================================
  const p1Z = sToZ(sRoofFront);
  const p2Z = sToZ(sRoofRear);
  const xRearCornerFull = evalSideX(sRearPanel, 0.680);
  const hatchBow = (x: number): number => (1 - Math.pow(x / xRearCornerFull, 2)) * 0.016;

  // Função única compartilhada de vértices do VIGIA TRASEIRO (S2-C.14: teto W=1.41m, base y=0.858 em sRearPanel - 1.2 cm, zero prateleira!)
  const xGlassTopHalf = 0.600; // Coluna C no topo = 0.700 - 0.600 = 10.0 cm!
  const xGlassBotHalf = 0.675; // Coluna C na base = 0.800 - 0.675 = 12.5 cm!
  const evalRearGlassPt = (xFrac: number, t: number): THREE.Vector3 => {
    const halfW = THREE.MathUtils.lerp(xGlassBotHalf, xGlassTopHalf, t);
    const x = xFrac * halfW;
    const bowTop = (1 - xFrac * xFrac) * 0.008;
    const bowBot = (1 - xFrac * xFrac) * 0.016;
    const y = THREE.MathUtils.lerp(0.858, 1.175, t);
    const z = THREE.MathUtils.lerp(sToZ(sHatchGlassEnd) - 0.012 + bowBot, p2Z - 0.008 + bowTop, t);
    return new THREE.Vector3(x, y, z);
  };
  // Normal externa exata do plano do vigia traseiro
  const nRearGlass = new THREE.Vector3(0, 1.175 - 0.858, (p2Z - 0.008) - (sToZ(sHatchGlassEnd) - 0.012))
    .cross(new THREE.Vector3(-1, 0, 0))
    .normalize();
  if (nRearGlass.y < 0) nRearGlass.negate();

  // S2-C.22 (A): Travessa dianteira superior do teto com micro-chanfro estampado r = 2.0 cm (2 faixas: 0° / 45° / 90°) + normais analíticas Float32Array!
  saiaTrimParts.push(
    tagSaiaTrimPart(buildChamferedPrismBounds(-0.662, 0.662, 1.178, 1.196, p1Z + 0.022, p1Z + 0.054, 0.004), 0x090b0f, 'interior')
  );
  paintParts.push(
    buildAnalyticMicroChamferStrip(
      14,
      2,
      (u, v) => {
        const uMarg = 0.5 * (R_CHAMFER_ROOF / 0.705);
        const uTrim = THREE.MathUtils.lerp(uMarg, 1.0 - uMarg, u);
        const roofEval = evalRoofSurface(uTrim, 0);
        const roofPt = roofEval.pos;
        const tX = uTrim * 2 - 1;
        const curveWS = (1 - tX * tX) * 0.022 * 0.45;
        const yBot = 1.184;
        const zBot = p1Z + 0.014 - curveWS;
        const ang = v * (Math.PI * 0.5); // 0° (teto) -> 45° -> 90° (selo para-brisa)
        const y = THREE.MathUtils.lerp(yBot, roofPt.y, Math.cos(ang));
        const z = THREE.MathUtils.lerp(roofPt.z, zBot, Math.sin(ang)) - Math.sin(v * Math.PI) * 0.005;
        const nBot = new THREE.Vector3(tX * 0.06, 0.35, -0.93).normalize();
        const normal = roofEval.normal.clone().lerp(nBot, v).normalize();
        return { pos: new THREE.Vector3(roofPt.x, y, z), normal };
      },
      [0, 0.72, -0.69]
    )
  );

  // S2-C.22C: Constantes compartilhadas exatas (delta = 0.000 m!) entre borda traseira do teto, longarinas e topo das Colunas C
  const xRoofRearOuter = 0.700;
  const yRoofRearOuter = 1.207;
  const sRoofRearOuter = sRoofRear;
  const zRoofRearOuter = p2Z;
  const xRoofRearChamferIn = xRoofRearOuter - R_CHAMFER_ROOF; // 0.680 m
  const cEdgeRoofRear = (1 - Math.pow(1 - R_CHAMFER_ROOF / xRoofRearOuter, 2)) * 0.025; // 0.001408 m
  const sRoof45Shared = R_CHAMFER_ROOF * Math.SQRT1_2; // 0.014142 m
  const yHeaderMidEdge = THREE.MathUtils.lerp(1.175, yRoofRearOuter + cEdgeRoofRear, Math.SQRT1_2);
  const zHeaderMidEdge = THREE.MathUtils.lerp(zRoofRearOuter, zRoofRearOuter - 0.008, Math.SQRT1_2) + 0.004;

  // S2-C.22C: Constantes compartilhadas exatas (delta = 0.000 m!) da crista do ombro traseiro na base da Coluna C
  const sQuarterTopOuter = sRearPanel + R_CHAMFER_REAR; // -1.762 m (exato fim do ombro horizontal traseiro!)
  const yQuarterTopOuter = evalBeltY(sQuarterTopOuter);
  const xQuarterTopOuter = evalSideX(sQuarterTopOuter, yQuarterTopOuter) - 0.010;
  const zQuarterTopOuter = sToZ(sQuarterTopOuter);

  // S2-C.22C: Núcleo escuro da travessa traseira recuado >= -2.0 cm em |x| e >= -2.7 cm em y sob o teto (impossível vazar visto de cima!)
  saiaTrimParts.push(
    tagSaiaTrimPart(buildChamferedPrismBounds(-0.600, 0.600, 1.158, 1.180, zRoofRearOuter - 0.064, zRoofRearOuter - 0.032, 0.004), 0x090b0f, 'interior')
  );
  paintParts.push(
    buildAnalyticMicroChamferStrip(
      14,
      2,
      (u, v) => {
        const uMarg = 0.5 * (R_CHAMFER_ROOF / xRoofRearOuter);
        const uTrim = THREE.MathUtils.lerp(uMarg, 1.0 - uMarg, u);
        const roofEval = evalRoofSurface(uTrim, 1);
        const roofPt = roofEval.pos;
        const tX = uTrim * 2 - 1;
        const xFracGlass = THREE.MathUtils.clamp(roofPt.x / xGlassTopHalf, -1, 1);
        const bowTop = (1 - xFracGlass * xFracGlass) * 0.008;
        const yBot = 1.175;
        const zBot = zRoofRearOuter - 0.008 + bowTop;
        const ang = v * (Math.PI * 0.5); // 0° (teto) -> 45° -> 90° (selo vigia)
        const y = THREE.MathUtils.lerp(yBot, roofPt.y, Math.cos(ang));
        const z = THREE.MathUtils.lerp(roofPt.z, zBot, Math.sin(ang)) + Math.sin(v * Math.PI) * 0.004;
        const nBot = new THREE.Vector3(tX * 0.06, 0.32, 0.94).normalize();
        const normal = roofEval.normal.clone().lerp(nBot, v).normalize();
        return { pos: new THREE.Vector3(roofPt.x, y, z), normal };
      },
      [0, 0.68, 0.73]
    )
  );

  for (const side of [-1, 1] as const) {
    // S2-C.22 (A): Arco 3D (Coluna A + longarina do teto) com micro-chanfro estampado r = 2.0 cm (2 faixas: 0° / 45° / 90°) na borda lateral do teto!
    const xCowlAnchor = evalSideX(sCowl, evalHoodTopY(sCowl)) - 0.004;
    const P0: Pt3 = [side * xCowlAnchor, evalHoodTopY(sCowl), sToZ(sCowl)];
    const P1: Pt3 = [side * 0.705, 1.210, p1Z];

    const wA = 0.044, dA = 0.042, hRail = 0.040, tRail = 0.045;
    const sRoof45 = sRoof45Shared;
    const crownAtEdge = (halfWVal: number): number => (1 - Math.pow(1 - R_CHAMFER_ROOF / halfWVal, 2)) * 0.025;
    const cEdgeP1 = crownAtEdge(0.705);
    // Anel de 6 vértices: [0=90° lateral, 1=45° chanfro, 2=0° solda teto, 3=interno topo, 4=interno base, 5=externo base]
    const ringP0: Pt3[] = [
      [P0[0], P0[1], P0[2] + 0.004],
      [P0[0] - side * 0.005, P0[1], P0[2] - 0.006],
      [P0[0] - side * 0.014, P0[1], P0[2] - 0.012],
      [P0[0] - side * wA, P0[1], P0[2] - 0.012],
      [P0[0] - side * wA, P0[1], P0[2] + dA],
      [P0[0], P0[1], P0[2] + dA],
    ];
    const ringP1: Pt3[] = [
      [side * 0.705, 1.210 - R_CHAMFER_ROOF, p1Z - 0.006],
      [side * (0.705 - R_CHAMFER_ROOF + sRoof45), 1.210 - R_CHAMFER_ROOF + sRoof45 + cEdgeP1 * 0.5, p1Z - 0.007],
      [side * (0.705 - R_CHAMFER_ROOF), 1.210 + cEdgeP1, p1Z - 0.008],
      [side * (0.705 - tRail), 1.210 + cEdgeP1, p1Z - 0.008],
      [side * (0.705 - tRail), 1.210 - hRail, p1Z + dA * 0.92],
      [side * 0.705, 1.210 - hRail, p1Z + dA * 0.92],
    ];
    const railRings: Pt3[][] = [ringP0, ringP1];
    const railSegs = 6;
    for (let k = 1; k <= railSegs; k++) {
      const vv = k / railSegs;
      const sR = THREE.MathUtils.lerp(sRoofFront, sRoofRearOuter, vv);
      const re = evalRoofEdgeAtS(sR);
      const zR = k === railSegs ? zRoofRearOuter : sToZ(sR);
      const halfWR = k === railSegs ? xRoofRearOuter : re.halfW;
      const yEdgeR = k === railSegs ? yRoofRearOuter : re.yEdge;
      const cEdge = k === railSegs ? cEdgeRoofRear : crownAtEdge(halfWR);
      railRings.push([
        [side * halfWR, yEdgeR - R_CHAMFER_ROOF, zR],
        [side * (halfWR - R_CHAMFER_ROOF + sRoof45), yEdgeR - R_CHAMFER_ROOF + sRoof45 + cEdge * 0.5, zR],
        [side * (halfWR - R_CHAMFER_ROOF), yEdgeR + cEdge, zR],
        [side * (halfWR - tRail), yEdgeR + cEdge, zR],
        [side * (halfWR - tRail), yEdgeR - hRail, zR],
        [side * halfWR, yEdgeR - hRail, zR],
      ]);
    }
    const splitRail = buildSplitTubeFromRings(railRings, new Set([5, 0, 1, 2]), false, false);
    // S2-C.22 (A): Normais analíticas Float32Array interpoladas 0° / 45° / 90° ao longo de 100% da borda lateral do teto!
    {
      const rPos = splitRail.exteriorGeo.getAttribute('position');
      const rNrm = splitRail.exteriorGeo.getAttribute('normal');
      const rNArr = new Float32Array(rPos.count * 3);
      const nSideRail = new THREE.Vector3(side * 0.96, 0.28, 0).normalize();
      const nColsRail = 6;
      for (let i = 0; i < rPos.count; i++) {
        const ringIdx = Math.floor(i / nColsRail);
        const colIdx = i % nColsRail;
        const px = rPos.getX(i), pz = rPos.getZ(i);
        if (ringIdx >= 1) {
          const nR = evalRoofAnalyticNormal(px, arch.zMidWB - pz);
          let nOut: THREE.Vector3;
          if (colIdx === 2 || colIdx === 3) {
            nOut = nR; // 0°: soldado à normal do teto
          } else if (colIdx === 1) {
            nOut = nR.clone().lerp(nSideRail, 0.5).normalize(); // 45°: catch-light contínuo na dobra!
          } else {
            nOut = nSideRail; // 90° e parede vertical da longarina
          }
          rNArr[i * 3] = nOut.x;
          rNArr[i * 3 + 1] = nOut.y;
          rNArr[i * 3 + 2] = nOut.z;
        } else {
          rNArr[i * 3] = rNrm.getX(i);
          rNArr[i * 3 + 1] = rNrm.getY(i);
          rNArr[i * 3 + 2] = rNrm.getZ(i);
        }
      }
      splitRail.exteriorGeo.setAttribute('normal', new THREE.BufferAttribute(rNArr, 3));
    }
    // S2-C.25: Recua o núcleo interno escuro da longarina >= -2.5 cm em |x| / y / z -> impossível vazar!
    {
      const riPos = splitRail.interiorGeo.getAttribute('position');
      const nRingsRail = railRings.length;
      for (let rIdx = nRingsRail - 2; rIdx < nRingsRail; rIdx++) {
        const wEnd = rIdx === nRingsRail - 1 ? 1.0 : 0.55;
        for (let j = 0; j < 6; j++) {
          const idx = rIdx * 6 + j;
          riPos.setX(idx, riPos.getX(idx) - side * 0.025 * wEnd);
          riPos.setY(idx, Math.min(riPos.getY(idx) - 0.024 * wEnd, yRoofRearOuter - 0.026));
          riPos.setZ(idx, riPos.getZ(idx) - 0.030 * wEnd);
        }
      }
      riPos.needsUpdate = true;
      splitRail.interiorGeo.computeVertexNormals();
    }
    paintParts.push(splitRail.exteriorGeo);
    saiaTrimParts.push(tagSaiaTrimPart(splitRail.interiorGeo, 0x090b0f, 'interior'));

    // S2-C.25: COLUNA C CONTÍNUA EM MALHA ÚNICA COMPARTILHADA (TETO TRASEIRO <-> COLUNA C <-> OMBRO CURVO TRASEIRO, delta = 0.000 m!)
    // - Top edge (t = 1): nasce direto nos vértices exatos de railLast + travessa traseira (sem aba/ressalto lateral!)
    // - Base edge (t = 0): acompanha ponto-a-ponto a crista curva do ombro traseiro evalShoulderCrest(s) (ZERO fenda horizontal direita / rasgo esquerdo!)
    const railLast = railRings[railRings.length - 1];
    const cStations = 12;
    const cSideCols = 8; // 9 pontos ao longo da base curva sCFrontBase -> sQuarterTopOuter!
    const sCFrontBase = -1.250;
    const yCFrontBase = evalBeltY(sCFrontBase);
    const xCFrontBase = evalSideX(sCFrontBase, yCFrontBase) - 0.010;
    const zCFrontBase = sToZ(sCFrontBase);

    const evalShoulderCrest = (s: number): Pt3 => {
      const yBelt = evalBeltY(s);
      const tC = smoothstep(-1.240, -1.310, s);
      const xInsetTop = THREE.MathUtils.lerp(R_CHAMFER_REAR, 0.010, tC);
      return [side * (evalSideX(s, yBelt) - xInsetTop), yBelt, sToZ(s)];
    };

    const innerBotExact = evalRearGlassPt(side * 1.0, 0.0);
    const xHatchCornerTop = evalSideX(sRearPanel, 0.858) - R_CHAMFER_REAR;
    const zHatchCornerTop = zRearPanel + hatchBow(xHatchCornerTop) - R_CHAMFER_REAR;
    const rBotC = xQuarterTopOuter - xHatchCornerTop;
    const topChamferPts: Pt3[] = [
      [railLast[0][0], railLast[0][1], railLast[0][2]],
      [railLast[1][0], railLast[1][1], railLast[1][2]],
      [railLast[2][0], railLast[2][1], railLast[2][2]],
      [side * xRoofRearChamferIn, yHeaderMidEdge, zHeaderMidEdge],
      [side * xGlassTopHalf, 1.175, zRoofRearOuter - 0.008],
    ];
    const botChamferPts: Pt3[] = [
      [side * xQuarterTopOuter, yQuarterTopOuter, zQuarterTopOuter],
      [side * (xQuarterTopOuter - rBotC * 0.14), THREE.MathUtils.lerp(yQuarterTopOuter, 0.858, 0.25), THREE.MathUtils.lerp(zQuarterTopOuter, zHatchCornerTop, 0.35)],
      [side * (xQuarterTopOuter - rBotC * 0.50), THREE.MathUtils.lerp(yQuarterTopOuter, 0.858, 0.65), THREE.MathUtils.lerp(zQuarterTopOuter, zHatchCornerTop, 0.72)],
      [side * xHatchCornerTop, 0.858, zHatchCornerTop],
      [innerBotExact.x, innerBotExact.y, innerBotExact.z + 0.001],
    ];
    const lerpPt3 = (a: Pt3, b: Pt3, w: number): Pt3 => [
      THREE.MathUtils.lerp(a[0], b[0], w),
      THREE.MathUtils.lerp(a[1], b[1], w),
      THREE.MathUtils.lerp(a[2], b[2], w),
    ];

    const cGridCols = cSideCols + 5; // cols 0..8 = face lateral sobre o ombro curvo; cols 8..12 = chanfro traseiro até o vigia!
    const cGridRows: Pt3[][] = [];
    const cRingsInner: Pt3[][] = [];
    for (let k = 0; k <= cStations; k++) {
      const t = 1 - k / cStations; // 1 = topo (teto), 0 = base (ombro curvo)
      const innerEdge = evalRearGlassPt(side * 1.0, t);
      const rearBackPt = lerpPt3(botChamferPts[0], topChamferPts[0], t);
      // Coluna 0 (borda frontal contra janela traseira): desliza suavemente sem sobressair além da linha lateral Teto <-> Ombro!
      const pFrontLinear = lerpPt3([side * xCFrontBase, yCFrontBase, zCFrontBase], [railLast[5][0], railLast[5][1], railLast[5][2]], t);
      const sFrontMid = THREE.MathUtils.lerp(sCFrontBase, sRoofRearOuter, t);
      const ghFront = evalGreenhouseSide(sFrontMid, pFrontLinear[1], side);
      const xMaxEnv = THREE.MathUtils.lerp(xCFrontBase, xRoofRearOuter, t);
      const xFrontC = side * Math.min(xMaxEnv, THREE.MathUtils.lerp(Math.abs(pFrontLinear[0]), Math.abs(ghFront.x) - (1 - t) * 0.008, Math.sin(t * Math.PI) * 0.35));
      const pFrontPt: Pt3 = [xFrontC, pFrontLinear[1], pFrontLinear[2]];

      const row: Pt3[] = [];
      for (let c = 0; c <= cSideCols; c++) {
        const w = c / cSideCols; // 0 = borda dianteira, 1 = crista externa traseira [0]
        const sShoulder = THREE.MathUtils.lerp(sCFrontBase, sQuarterTopOuter, w);
        const pBotCrest = evalShoulderCrest(sShoulder);
        const pTopRail = lerpPt3([railLast[5][0], railLast[5][1], railLast[5][2]], topChamferPts[0], w);
        // No topo (t=1) e na base (t=0), obedece 0.000 m às curvas exatas compartilhadas; no meio (0<t<1) acompanha a convexidade lateral!
        const pLin = lerpPt3(pBotCrest, pTopRail, t);
        const xChord = THREE.MathUtils.lerp(pFrontPt[0], rearBackPt[0], w);
        const xBlendW = Math.sin(t * Math.PI) * Math.sin(w * Math.PI) * 0.004 * side;
        row.push([THREE.MathUtils.lerp(pLin[0], xChord, t * 0.5) + xBlendW, pLin[1], pLin[2]]);
      }
      for (let c = 1; c <= 4; c++) {
        if (c === 4) {
          row.push([innerEdge.x, innerEdge.y, innerEdge.z + 0.001]);
        } else {
          row.push(lerpPt3(botChamferPts[c], topChamferPts[c], t));
        }
      }
      cGridRows.push(row);

      // Núcleo interno escuro da Coluna C estritamente recuado >= -2.5 cm em |x|, y e z (e encerrando antes da quina base t = 0!)
      if (t >= 0.06) {
        const xInOut = Math.abs(rearBackPt[0]) - 0.030;
        const xInFront = Math.abs(pFrontPt[0]) - 0.030;
        const xInGlass = Math.abs(innerEdge.x) - 0.026;
        const yInTop = Math.min(rearBackPt[1] - 0.026, yRoofRearOuter - 0.028);
        const yInGlass = Math.min(innerEdge.y - 0.024, yRoofRearOuter - 0.028);
        const yMinSafe = evalBeltY(sQuarterTopOuter) + 0.014;
        cRingsInner.push([
          [side * xInOut, Math.max(yMinSafe, yInTop), rearBackPt[2] - 0.028],
          [side * xInGlass, Math.max(yMinSafe, yInGlass), innerEdge.z - 0.028],
          [side * xInGlass, Math.max(yMinSafe - 0.006, yInGlass - 0.014), innerEdge.z - 0.044],
          [side * xInFront, Math.max(yMinSafe, Math.min(pFrontPt[1] - 0.025, yRoofRearOuter - 0.030)), pFrontPt[2] + 0.025],
        ]);
      }
    }

    // Constrói malha única indexada FrontSide CCW (colunas 0..12 × linhas 0..12) sem bordas soltas
    const cPos: number[] = [];
    const cUvs: number[] = [];
    const cIdx: number[] = [];
    const cStride = cGridCols;
    for (let r = 0; r <= cStations; r++) {
      const vCoord = r / cStations;
      for (let c = 0; c < cStride; c++) {
        const pt = cGridRows[r][c];
        cPos.push(pt[0], pt[1], pt[2]);
        cUvs.push(c / (cStride - 1), vCoord);
      }
    }
    const pA = new THREE.Vector3(), pB = new THREE.Vector3(), pC = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), triN = new THREE.Vector3(), refN = new THREE.Vector3();
    for (let r = 0; r < cStations; r++) {
      for (let c = 0; c < cStride - 1; c++) {
        const a = r * cStride + c;
        const b = a + 1;
        const d = (r + 1) * cStride + c;
        const e = d + 1;
        pA.set(cPos[a * 3], cPos[a * 3 + 1], cPos[a * 3 + 2]);
        pB.set(cPos[b * 3], cPos[b * 3 + 1], cPos[b * 3 + 2]);
        pC.set(cPos[d * 3], cPos[d * 3 + 1], cPos[d * 3 + 2]);
        e1.subVectors(pB, pA);
        e2.subVectors(pC, pA);
        triN.crossVectors(e1, e2);
        if (c < cSideCols) refN.set(side, 0.22, 0.15);
        else refN.set(side * 0.55, 0.25, 0.80);
        if (triN.dot(refN) >= 0) cIdx.push(a, b, e, a, e, d);
        else cIdx.push(a, e, b, a, d, e);
      }
    }
    const cRawGeo = new THREE.BufferGeometry();
    cRawGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cPos), 3));
    cRawGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cUvs), 2));
    cRawGeo.setIndex(new THREE.BufferAttribute(new Uint16Array(cIdx), 1));
    cRawGeo.computeVertexNormals();
    const cPillarGeo = computeFaceWeightedNormals(cRawGeo, 55);
    // Solda contínua de normais analíticas na base (evalBodySideSurface) e no topo (evalRoofAnalyticNormal / nSideRail)!
    {
      const cPosAttr = cPillarGeo.getAttribute('position');
      const cNrmAttr = cPillarGeo.getAttribute('normal');
      const blended = new THREE.Vector3();
      const nSideRoofWeld = new THREE.Vector3(side * 0.96, 0.28, 0).normalize();
      for (let i = 0; i < cPosAttr.count; i++) {
        const px = cPosAttr.getX(i), py = cPosAttr.getY(i), pz = cPosAttr.getZ(i);
        const sEst = arch.zMidWB - pz;
        const yBeltLocal = evalBeltY(sEst);
        blended.set(cNrmAttr.getX(i), cNrmAttr.getY(i), cNrmAttr.getZ(i));
        if (py <= yBeltLocal + 0.140 && Math.abs(px) > 0.54) {
          const tBlend = THREE.MathUtils.clamp((py - yBeltLocal) / 0.140, 0, 1);
          const blendW = 1.0 - smoothstep(0.0, 1.0, tBlend);
          const nSide = evalBodySideSurface(sEst, yBeltLocal, side).normal;
          if (blended.x * side > 0.16) {
            blended.lerp(nSide, blendW * 0.96).normalize();
          }
        }
        const topWeldMask = smoothstep(1.164, 1.202, py);
        if (topWeldMask > 0.001) {
          const nRoofHere = evalRoofAnalyticNormal(px, sEst);
          const sideFactor = smoothstep(xRoofRearChamferIn, xRoofRearOuter, Math.abs(px));
          const nTarget = nRoofHere.clone().lerp(nSideRoofWeld, sideFactor * 0.85).normalize();
          blended.lerp(nTarget, topWeldMask * 0.90).normalize();
        }
        const maxNy = THREE.MathUtils.lerp(0.24, 0.96, topWeldMask);
        if (blended.y > maxNy && (blended.z > 0.20 || blended.x * side > 0.25)) {
          blended.y = maxNy;
          blended.normalize();
        }
        cNrmAttr.setXYZ(i, blended.x, blended.y, blended.z);
      }
      cNrmAttr.needsUpdate = true;
    }
    paintParts.push(cPillarGeo);
    const splitCInner = buildSplitTubeFromRings(cRingsInner, new Set([]), false, false);
    saiaTrimParts.push(tagSaiaTrimPart(splitCInner.interiorGeo, 0x090b0f, 'interior'));

    // ==========================================================================
    // S2-C.18: REDESENHO COMPLETO DAS JANELAS LATERAIS DO GTI 1993:
    //  1) Vidro da porta inteiriço (SEM haste de quebra-vento!)
    //  2) Cantos arredondados reais r = 0.045 m (5 segmentos por canto)
    //  3) Rebaixo físico real de -1.8 cm (-0.018 m) na normal de evalGreenhouseSide(s, y)
    //  4) Anel/batente 3D de borracha preta acetinada (2.0 cm × 1.8 cm, #11141a) + pestana contínua (1.8 cm)
    //  5) Coluna B larga preta acetinada contínua (9.5 cm, #12151b) + janela traseira compacta contra Coluna C!
    // ==========================================================================
    const ghSideAnchor = (s: number, y: number, nOff: number): THREE.Vector3 =>
      evalGreenhouseSide(s, y, side).addScaledVector(evalGreenhouseNormal(s, y, side), nOff);

    // Coluna B larga preta acetinada contínua (9.5 cm, #12151b) — S2-C.20: topo travado sob a longarina vermelha (yEdge - hRail + 0.003) com recuo limpo -2 mm na borda interna oculta (ZERO z-fighting no topo da Coluna B!)
    const wPillarB = 0.095;
    const sBFront = sDoorRear + wPillarB * 0.5; // -0.4025 m
    const sBRear = sDoorRear - wPillarB * 0.5;  // -0.4975 m
    const bPillarPatch = buildBeveledPatch(
      3,
      6,
      (u, v) => {
        const s = THREE.MathUtils.lerp(sBFront + 0.002, sBRear - 0.002, u);
        const yBot = evalBeltY(s) + 0.002;
        const yTop = evalRoofEdgeAtS(s).yEdge - hRail + 0.003; // encontra limpo sob a borda inferior da longarina vermelha!
        const y = THREE.MathUtils.lerp(yBot, yTop, v);
        const nn = evalGreenhouseNormal(s, y, side);
        // Recuo limpo de -2 mm na borda superior oculta sob o friso/longarina vermelha -> zero pontilhado de Z-buffer!
        const nOff = THREE.MathUtils.lerp(0.002, -0.002, smoothstep(0.84, 1.0, v));
        return { pos: evalGreenhouseSide(s, y, side).addScaledVector(nn, nOff), normal: nn };
      },
      { bevelRadius: 0.002, returnDepth: 0.024, bevelEdges: { u0: true, u1: true, v0: false, v1: false }, outwardRef: [side, 0.25, 0] }
    );
    saiaTrimParts.push(tagSaiaTrimPart(bPillarPatch, 0x101318, 'satin'));

    // Helper: gera polígono 2D (s, y) com cantos arredondados reais (r = 0.045 m, 5 segmentos por canto, CCW em (s, y)!)
    const buildRoundedPolygonSY = (
      corners: ReadonlyArray<readonly [number, number]>,
      rCorner = 0.045,
      segsPerCorner = 5
    ): Array<[number, number]> => {
      const n = corners.length;
      const out: Array<[number, number]> = [];
      for (let i = 0; i < n; i++) {
        const prev = corners[(i + n - 1) % n];
        const curr = corners[i];
        const next = corners[(i + 1) % n];
        const dx1 = prev[0] - curr[0], dy1 = prev[1] - curr[1];
        const dx2 = next[0] - curr[0], dy2 = next[1] - curr[1];
        const len1 = Math.max(1e-5, Math.hypot(dx1, dy1));
        const len2 = Math.max(1e-5, Math.hypot(dx2, dy2));
        const u1x = dx1 / len1, u1y = dy1 / len1;
        const u2x = dx2 / len2, u2y = dy2 / len2;
        const dot = THREE.MathUtils.clamp(u1x * u2x + u1y * u2y, -0.995, 0.995);
        const halfAng = Math.acos(dot) * 0.5;
        const tanH = Math.max(0.22, Math.tan(halfAng));
        const sinH = Math.max(0.22, Math.sin(halfAng));
        const dMax = Math.min(len1 * 0.38, len2 * 0.38);
        const d = Math.min(rCorner / tanH, dMax);
        const rEff = d * tanH;
        const t1x = curr[0] + u1x * d, t1y = curr[1] + u1y * d;
        const t2x = curr[0] + u2x * d, t2y = curr[1] + u2y * d;
        const bx = u1x + u2x, by = u1y + u2y;
        const bLen = Math.max(1e-5, Math.hypot(bx, by));
        const cx = curr[0] + (bx / bLen) * (rEff / sinH);
        const cy = curr[1] + (by / bLen) * (rEff / sinH);
        const a1 = Math.atan2(t1y - cy, t1x - cx);
        let da = Math.atan2(t2y - cy, t2x - cx) - a1;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        for (let k = 0; k <= segsPerCorner; k++) {
          const a = a1 + da * (k / segsPerCorner);
          out.push([cx + Math.cos(a) * rEff, cy + Math.sin(a) * rEff]);
        }
      }
      return out;
    };

    // Helper: constrói abertura lateral completa (anel/batente 3D de borracha 2.0 cm × 1.8 cm + vedação de quina + vidro recuado -1.8 cm!)
    const buildRecessedSideWindow = (
      dloCornersCCW: ReadonlyArray<readonly [number, number]>,
      outerBayCornersCCW: ReadonlyArray<readonly [number, number]>,
      rCorner = 0.045,
      segsPerCorner = 5,
      insetRearCPillarEdge = false
    ) => {
      const recessM = 0.018; // rebaixo físico EXATO de -1.8 cm!
      const bezelW = 0.020;  // largura frontal EXATA da borracha = 2.0 cm!
      const loop = buildRoundedPolygonSY(dloCornersCCW, rCorner, segsPerCorner);
      const N = loop.length;

      // Calcula normal 2D externa (apontando p/ fora da abertura CCW em (s, y): (t.y, -t.s)!)
      const outN2: Array<[number, number]> = [];
      let sAvg = 0, yAvg = 0;
      for (let i = 0; i < N; i++) {
        sAvg += loop[i][0];
        yAvg += loop[i][1];
        const prev = loop[(i + N - 1) % N];
        const next = loop[(i + 1) % N];
        const ts = next[0] - prev[0];
        const ty = next[1] - prev[1];
        const tLen = Math.max(1e-6, Math.hypot(ts, ty));
        outN2.push([ty / tLen, -ts / tLen]);
      }
      sAvg /= N;
      yAvg /= N;

      // Helper para construir faixa de quadriláteros orientada explicitamente contra outwardRef (100% FrontSide CCW!)
      const buildOrientedBand = (
        ring0: THREE.Vector3[],
        ring1: THREE.Vector3[],
        refNormals: THREE.Vector3[],
        closed = true
      ): THREE.BufferGeometry => {
        const m = ring0.length;
        const pos = new Float32Array(m * 2 * 3);
        const uvs = new Float32Array(m * 2 * 2);
        const idx: number[] = [];
        for (let i = 0; i < m; i++) {
          const p0 = ring0[i], p1 = ring1[i];
          pos[i * 6] = p0.x; pos[i * 6 + 1] = p0.y; pos[i * 6 + 2] = p0.z;
          pos[i * 6 + 3] = p1.x; pos[i * 6 + 4] = p1.y; pos[i * 6 + 5] = p1.z;
          const u = i / Math.max(1, m - 1);
          uvs[i * 4] = u; uvs[i * 4 + 1] = 0;
          uvs[i * 4 + 2] = u; uvs[i * 4 + 3] = 1;
        }
        const segs = closed ? m : m - 1;
        const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), triN = new THREE.Vector3();
        for (let i = 0; i < segs; i++) {
          const iNext = (i + 1) % m;
          const a = i * 2, b = a + 1, c = iNext * 2, d = c + 1;
          e1.subVectors(ring1[i], ring0[i]);
          e2.subVectors(ring0[iNext], ring0[i]);
          triN.crossVectors(e1, e2);
          if (triN.dot(refNormals[i]) >= 0) idx.push(a, b, d, a, d, c);
          else idx.push(a, d, b, a, c, d);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
        g.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
        g.computeVertexNormals();
        return g;
      };

      // 5 anéis do perfil 3D da borracha arredondada + batente de profundidade 1.8 cm (#101318, acetinado unificado à Coluna B!)
      const rOuterBack: THREE.Vector3[] = [];
      const rOuterFace: THREE.Vector3[] = [];
      const rInnerCrest: THREE.Vector3[] = [];
      const rRevealBot: THREE.Vector3[] = [];
      const rChannelIn: THREE.Vector3[] = [];
      const nFrontRefs: THREE.Vector3[] = [];
      const nRevealRefs: THREE.Vector3[] = [];
      const nOuterEdgeRefs: THREE.Vector3[] = [];

      for (let i = 0; i < N; i++) {
        const [s0, y0] = loop[i];
        const [ns, ny] = outN2[i];
        const sOut = s0 + ns * bezelW;
        const yOut = y0 + ny * bezelW;
        const sIn = s0 - ns * 0.005;
        const yIn = y0 - ny * 0.005;
        const nGH = evalGreenhouseNormal(s0, y0, side);
        // S2-C.21: Na borda traseira oculta contra a Coluna C, recua suavemente a face externa da borracha para zero pontilhado de Z-buffer!
        const cPillarMask = insetRearCPillarEdge ? smoothstep(-0.92, -1.04, sOut) : 0.0;
        const outerFaceOff = THREE.MathUtils.lerp(0.002, -0.0025, cPillarMask);
        rOuterBack.push(ghSideAnchor(sOut, yOut, -recessM));
        rOuterFace.push(ghSideAnchor(sOut, yOut, outerFaceOff));
        rInnerCrest.push(ghSideAnchor(s0, y0, 0.002));
        rRevealBot.push(ghSideAnchor(s0, y0, -recessM));
        rChannelIn.push(ghSideAnchor(sIn, yIn, -recessM - 0.002));
        nFrontRefs.push(nGH);
        // Normal do batente rebaixado (-1.8 cm) aponta para o centro da janela (-ns em +s => +ns em +z, -ny em +y)!
        nRevealRefs.push(new THREE.Vector3(0, -ny, ns).normalize());
        nOuterEdgeRefs.push(new THREE.Vector3(0, ny, -ns).normalize());
      }

      // Vedação externa dos cantos (spandrel ligando o vão estrutural das colunas ao contorno arredondado!)
      // S2-C.21: Borda oculta encostada na Coluna C recuada -2.5 mm extras (nOff = -0.0035 m) -> ZERO z-fighting pontilhado na janela traseira!
      const bayRing: THREE.Vector3[] = [];
      const spandrelInner: THREE.Vector3[] = [];
      const spandrelRefs: THREE.Vector3[] = [];
      const ptsPerCorner = segsPerCorner + 1;
      for (let i = 0; i < N; i++) {
        const cornerIdx = Math.floor(i / ptsPerCorner) % outerBayCornersCCW.length;
        const nextIdx = (cornerIdx + 1) % outerBayCornersCCW.length;
        const prevIdx = (cornerIdx + outerBayCornersCCW.length - 1) % outerBayCornersCCW.length;
        const kLocal = i % ptsPerCorner;
        const cCurr = outerBayCornersCCW[cornerIdx];
        const cPrev = outerBayCornersCCW[prevIdx];
        const cNext = outerBayCornersCCW[nextIdx];
        // Mapeia suavemente o perímetro do vão estrutural ao redor de cada canto arredondado!
        let sBay: number, yBay: number;
        if (kLocal < ptsPerCorner * 0.5) {
          const frac = kLocal / (ptsPerCorner * 0.5);
          sBay = THREE.MathUtils.lerp((cPrev[0] + cCurr[0]) * 0.5, cCurr[0], frac);
          yBay = THREE.MathUtils.lerp((cPrev[1] + cCurr[1]) * 0.5, cCurr[1], frac);
        } else {
          const frac = (kLocal - ptsPerCorner * 0.5) / (ptsPerCorner * 0.5);
          sBay = THREE.MathUtils.lerp(cCurr[0], (cCurr[0] + cNext[0]) * 0.5, frac);
          yBay = THREE.MathUtils.lerp(cCurr[1], (cCurr[1] + cNext[1]) * 0.5, frac);
        }
        const [s0, y0] = loop[i];
        const [ns, ny] = outN2[i];
        const rearEdgeInset = insetRearCPillarEdge ? smoothstep(-0.92, -1.03, sBay) * 0.0025 : 0.0;
        const spandrelOff = -0.001 - rearEdgeInset;
        bayRing.push(ghSideAnchor(sBay, yBay, spandrelOff));
        spandrelInner.push(ghSideAnchor(s0 + ns * (bezelW * 0.65), y0 + ny * (bezelW * 0.65), spandrelOff));
        spandrelRefs.push(evalGreenhouseNormal(s0, y0, side));
      }

      const bezelParts = [
        buildOrientedBand(bayRing, spandrelInner, spandrelRefs, true),
        buildOrientedBand(rOuterBack, rOuterFace, nOuterEdgeRefs, true),
        buildOrientedBand(rOuterFace, rInnerCrest, nFrontRefs, true),
        buildOrientedBand(rInnerCrest, rRevealBot, nRevealRefs, true),
        buildOrientedBand(rRevealBot, rChannelIn, nFrontRefs, true),
      ];
      saiaTrimParts.push(tagSaiaTrimPart(mergeGeometriesUint16(bezelParts, false), 0x101318, 'satin'));

      // Vidro lateral recuado exatamente -1.8 cm (-0.018 m) na normal local de evalGreenhouseSide(s, y)!
      // Malha com anel intermediário acompanhando 100% da curvatura da estufa + normais analíticas Float32Array + FrontSide CCW!
      const gPos: number[] = [];
      const gNrm: number[] = [];
      const gUv: number[] = [];
      const gIdx: number[] = [];
      const pushGlassVert = (sV: number, yV: number, uCoord: number, vCoord: number) => {
        const nn = evalGreenhouseNormal(sV, yV, side);
        const pp = evalGreenhouseSide(sV, yV, side).addScaledVector(nn, -recessM);
        gPos.push(pp.x, pp.y, pp.z);
        gNrm.push(nn.x, nn.y, nn.z);
        gUv.push(uCoord, vCoord);
      };
      // 0..N-1: anel externo do vidro (+3 mm embutido dentro da canaleta da borracha -> 0.0 mm fresta!)
      for (let i = 0; i < N; i++) {
        const [s0, y0] = loop[i];
        const [ns, ny] = outN2[i];
        pushGlassVert(s0 + ns * 0.003, y0 + ny * 0.003, i / N, 1.0);
      }
      // N..2N-1: anel intermediário a 50% do centro
      for (let i = 0; i < N; i++) {
        const sM = THREE.MathUtils.lerp(sAvg, loop[i][0], 0.52);
        const yM = THREE.MathUtils.lerp(yAvg, loop[i][1], 0.52);
        pushGlassVert(sM, yM, i / N, 0.5);
      }
      // 2N: vértice central
      const cIdx = N * 2;
      pushGlassVert(sAvg, yAvg, 0.5, 0.5);

      const pushOrientedTri = (iA: number, iB: number, iC: number) => {
        const pA = new THREE.Vector3(gPos[iA * 3], gPos[iA * 3 + 1], gPos[iA * 3 + 2]);
        const pB = new THREE.Vector3(gPos[iB * 3], gPos[iB * 3 + 1], gPos[iB * 3 + 2]);
        const pC = new THREE.Vector3(gPos[iC * 3], gPos[iC * 3 + 1], gPos[iC * 3 + 2]);
        const nRef = new THREE.Vector3(gNrm[iA * 3], gNrm[iA * 3 + 1], gNrm[iA * 3 + 2]);
        const triN = pB.sub(pA).cross(pC.sub(pA));
        if (triN.dot(nRef) >= 0) gIdx.push(iA, iB, iC);
        else gIdx.push(iA, iC, iB);
      };
      for (let i = 0; i < N; i++) {
        const iNext = (i + 1) % N;
        pushOrientedTri(i, iNext, N + iNext);
        pushOrientedTri(i, N + iNext, N + i);
        pushOrientedTri(N + i, N + iNext, cIdx);
      }
      const glassGeo = new THREE.BufferGeometry();
      glassGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(gPos), 3));
      glassGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(gNrm), 3));
      glassGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(gUv), 2));
      glassGeo.setIndex(new THREE.BufferAttribute(new Uint16Array(gIdx), 1));
      glassPart(glassGeo, 0.01, 0.06, 0.15, 0.94);
    };

    // 1) JANELA DA PORTA INTEIRIÇA GTI 93 (sem quebra-vento, cantos r = 4.5 cm / 5 segs, rebaixo -1.8 cm!)
    //    Ordem CCW no plano (s, y): Traseira-Base -> Frente-Base -> Frente-Topo -> Traseira-Topo!
    const doorDloCCW: Array<[number, number]> = [
      [sBFront + 0.020, evalBeltY(sBFront + 0.020) + 0.022], // Traseira-Base (soldada à Coluna B!)
      [0.675, evalBeltY(0.675) + 0.022],                      // Frente-Base (integrada à base do retrovisor/Coluna A!)
      [0.278, 1.152],                                         // Frente-Topo (alinhada ao topo da Coluna A/teto!)
      [sBFront + 0.020, 1.152],                               // Traseira-Topo (soldada à Coluna B!)
    ];
    const doorBayCCW: Array<[number, number]> = [
      [sBFront - 0.004, evalBeltY(sBFront) + 0.004],
      [0.722, evalBeltY(0.722) + 0.004],
      [sRoofFront - 0.024, 1.178],
      [sBFront - 0.004, 1.178],
    ];
    buildRecessedSideWindow(doorDloCCW, doorBayCCW, 0.045, 5);

    // 2) JANELA LATERAL TRASEIRA COMPACTA CONTRA A COLUNA C (cantos r = 4.5 cm / 5 segs, rebaixo -1.8 cm!)
    const rearDloCCW: Array<[number, number]> = [
      [-1.182, evalBeltY(-1.182) + 0.022],                    // Traseira-Base (compacta contra Coluna C!)
      [sBRear - 0.020, evalBeltY(sBRear - 0.020) + 0.022],    // Frente-Base (soldada à Coluna B!)
      [sBRear - 0.020, 1.152],                                // Frente-Topo (soldada à Coluna B!)
      [-1.045, 1.150],                                        // Traseira-Topo (compacta contra Coluna C!)
    ];
    const rearBayCCW: Array<[number, number]> = [
      [-1.246, evalBeltY(-1.246) + 0.004],
      [sBRear + 0.004, evalBeltY(sBRear) + 0.004],
      [sBRear + 0.004, 1.178],
      [sRoofRear - 0.008, 1.176],
    ];
    buildRecessedSideWindow(rearDloCCW, rearBayCCW, 0.045, 5, true);

    // Pestana horizontal inferior contínua (altura 1.8 cm, profundidade 2.2 cm vedando até o vidro recuado -1.8 cm, #101318 acetinada unificada!)
    const beltSealPts = [
      ghSideAnchor(0.718, evalBeltY(0.718) + 0.009, -0.007),
      ghSideAnchor(0.0, evalBeltY(0.0) + 0.009, -0.007),
      ghSideAnchor(sDoorRear, evalBeltY(sDoorRear) + 0.009, -0.007),
      ghSideAnchor(-1.246, evalBeltY(-1.246) + 0.009, -0.007),
    ];
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildSweptStrip(
          beltSealPts,
          [[-0.012, -0.009], [0.011, -0.009], [0.011, 0.009], [-0.012, 0.009]],
          { upHint: [0, 1, 0], capEnds: true }
        ),
        0x101318,
        'satin'
      )
    );
  }

  // Para-brisa fumê S2-C.14: travado nos âncoras internos das Colunas A/teto (+1.2 cm tuck atrás das borrachas, -3 mm na normal!)
  const wsPts: Pt3[][] = [];
  const xCowlWS = evalSideX(sCowl, evalHoodTopY(sCowl)) - 0.048; // face interna da Coluna A na base
  const xTopWS = 0.705 - 0.045; // face interna da Coluna A no topo (0.660 m)
  const nWS = new THREE.Vector3(0, 1.180 - 0.844, (p1Z + 0.024) - sToZ(sCowl - 0.014)).cross(new THREE.Vector3(1, 0, 0)).normalize();
  if (nWS.y < 0) nWS.negate();
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const xBot = THREE.MathUtils.lerp(-(xCowlWS + 0.012), xCowlWS + 0.012, t);
    const xTop = THREE.MathUtils.lerp(-(xTopWS + 0.012), xTopWS + 0.012, t);
    const curve = (1 - Math.pow(t * 2 - 1, 2)) * 0.022;
    const pB = new THREE.Vector3(xBot, 0.832, sToZ(sCowl - 0.014 + curve)).addScaledVector(nWS, -0.003);
    const pT = new THREE.Vector3(xTop, 1.180, p1Z + 0.024 - curve * 0.45).addScaledVector(nWS, -0.003);
    wsPts.push([
      [pB.x, pB.y, pB.z],
      [pT.x, pT.y, pT.z],
    ]);
  }
  glassPart(orientOutward(buildOrientedQuadStrip(wsPts, false), [0, 0.65, -0.75]), 0.17, 0.06, 0.31, 0.94);
  const wsSealSides = [
    new THREE.Vector3(-xCowlWS, 0.844, sToZ(sCowl - 0.014)),
    new THREE.Vector3(-xTopWS, 1.182, p1Z + 0.020),
  ];
  const wsSealRight = [
    new THREE.Vector3(xTopWS, 1.182, p1Z + 0.020),
    new THREE.Vector3(xCowlWS, 0.844, sToZ(sCowl - 0.014)),
  ];
  const wsSealBot = [
    new THREE.Vector3(xCowlWS, 0.844, sToZ(sCowl - 0.014)),
    new THREE.Vector3(-xCowlWS, 0.844, sToZ(sCowl - 0.014)),
  ];
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(wsSealSides, [[-0.010, -0.006], [0.010, -0.006], [0.010, 0.006], [-0.010, 0.006]], { capEnds: true }), 0x0d1015, 'matte'),
    tagSaiaTrimPart(buildSweptStrip(wsSealRight, [[-0.010, -0.006], [0.010, -0.006], [0.010, 0.006], [-0.010, 0.006]], { capEnds: true }), 0x0d1015, 'matte'),
    tagSaiaTrimPart(buildSweptStrip(wsSealBot, [[-0.010, -0.006], [0.010, -0.006], [0.010, 0.006], [-0.010, 0.006]], { capEnds: true }), 0x0d1015, 'matte')
  );
  // S2-C.21: Borracha superior do para-brisa em #101318 offset +2.5 mm limpa sobre o plano do vidro (ZERO sobreposição coplanar com a testa vermelha do teto!)
  const wsTopSealPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const xT = THREE.MathUtils.lerp(-(xTopWS + 0.010), xTopWS + 0.010, t);
    const curve = (1 - Math.pow(t * 2 - 1, 2)) * 0.022;
    wsTopSealPts.push(new THREE.Vector3(xT, 1.178, p1Z + 0.023 - curve * 0.45).addScaledVector(nWS, 0.0025));
  }
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildSweptStrip(wsTopSealPts, [[-0.008, -0.0045], [0.008, -0.0045], [0.008, 0.0025], [-0.008, 0.0025]], {
        upHint: [nWS.x, nWS.y, nWS.z],
        capEnds: true,
      }),
      0x101318,
      'satin'
    )
  );
  // S2-C.16B: 2 pivôs cilíndricos pretos (r = 1.1 cm) ancorados diretamente sobre a churrasqueira (y = yCowl + 0.008 m = 0.846 m),
  // com braços articulados e palhetas acompanhando rente (+5 mm na normal nWS) a inclinação exata do para-brisa!
  const evalWSPt = (x: number, tUp: number): THREE.Vector3 => {
    const xHalfAtT = THREE.MathUtils.lerp(xCowlWS, xTopWS, tUp);
    const xf = THREE.MathUtils.clamp(x / Math.max(0.1, xHalfAtT), -1, 1);
    const curve = (1 - xf * xf) * 0.022;
    const zBot = sToZ(sCowl - 0.014 + curve);
    const zTop = p1Z + 0.024 - curve * 0.45;
    return new THREE.Vector3(x, THREE.MathUtils.lerp(0.842, 1.180, tUp), THREE.MathUtils.lerp(zBot, zTop, tUp));
  };
  for (const wx of [-0.44, 0.08]) {
    const pivZ = sToZ(sCowl - 0.006);
    const pivPos = new THREE.Vector3(wx, yCowl + 0.008, pivZ);
    const fwPiv = new THREE.CylinderGeometry(0.011, 0.012, 0.014, 12);
    fwPiv.translate(pivPos.x, pivPos.y, pivPos.z);
    saiaTrimParts.push(tagSaiaTrimPart(fwPiv, 0x0d1015, 'satin'));
    // Braço articulado saindo do pivô na churrasqueira e subindo rente (+5 mm em nWS) ao plano do para-brisa
    const armPts: THREE.Vector3[] = [
      new THREE.Vector3(wx, yCowl + 0.011, pivZ),
      evalWSPt(wx + 0.10, 0.045).addScaledVector(nWS, 0.006),
      evalWSPt(wx + 0.22, 0.095).addScaledVector(nWS, 0.006),
    ];
    // Palheta de borracha (34 cm) acompanhando a curva do para-brisa (+5 mm ao longo de nWS)
    const bladePts: THREE.Vector3[] = [];
    for (let k = 0; k <= 4; k++) {
      const f = k / 4;
      bladePts.push(evalWSPt(wx + 0.06 + f * 0.34, 0.070 + f * 0.060).addScaledVector(nWS, 0.005));
    }
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildSweptStrip(armPts, [[-0.005, -0.004], [0.005, -0.004], [0.005, 0.004], [-0.005, 0.004]], {
          upHint: [nWS.x, nWS.y, nWS.z],
          capEnds: true,
        }),
        0x101318,
        'satin'
      ),
      tagSaiaTrimPart(
        buildSweptStrip(bladePts, [[-0.0055, -0.004], [0.0055, -0.004], [0.0055, 0.004], [-0.0055, 0.004]], {
          upHint: [nWS.x, nWS.y, nWS.z],
          capEnds: true,
        }),
        0x101318,
        'matte'
      )
    );
  }

  // Vigia traseiro 100% ESTANQUE sobre vértices compartilhados com as Colunas C (+1.6 cm tuck interno atrás da borracha!)
  // + serpentina do desembaçador térmico 512×256 em u ∈ [0.32..0.82] (0 draw call extra!)
  const rgPts: Pt3[][] = [];
  for (let i = 0; i <= 8; i++) {
    const xFrac = (i / 8) * 2 - 1;
    const xFracTuck = xFrac * 1.032; // +1.6 cm tucked cleanly inside C-pillar / rubber channel!
    const pTop = evalRearGlassPt(xFracTuck, 1.032).addScaledVector(nRearGlass, -0.003);
    const pBot = evalRearGlassPt(xFracTuck, -0.026).addScaledVector(nRearGlass, -0.003);
    rgPts.push([[pTop.x, pTop.y, pTop.z], [pBot.x, pBot.y, pBot.z]]);
  }
  const rgGeo = orientOutward(buildOrientedQuadStrip(rgPts, false), [nRearGlass.x, nRearGlass.y, nRearGlass.z]);
  // Mapeia UV para as 11 linhas cobre-âmbar ficarem 100% HORIZONTAIS (u = esq->dir [0.32..0.82], v = base->topo [0.01..0.99])!
  {
    const uv = rgGeo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      const along = uv.getY(i);  // 0 = esquerda, 1 = direita
      const across = uv.getX(i); // 0 = topo, 1 = base
      uv.setXY(i, 0.32 + along * 0.50, 0.99 - across * 0.98);
    }
    uv.needsUpdate = true;
  }
  glassParts.push(rgGeo);

  // S2-C.25: Borracha preta do vigia estendida +8 mm para dentro sob a face interna da Coluna C e do teto -> ZERO filete cinza nos cantos superiores!
  const rgSealProf: Pt2[] = [
    [-0.011, -0.005],
    [0.011, -0.005],
    [0.011, 0.0025],
    [-0.011, 0.0025],
  ];
  const rgSealOpts = { upHint: [nRearGlass.x, nRearGlass.y, nRearGlass.z] as Pt3, capEnds: true };
  for (const side of [-1, 1] as const) {
    const sideSealPts: THREE.Vector3[] = [];
    for (let k = 0; k <= 8; k++) {
      const t = THREE.MathUtils.lerp(-0.006, 1.012, k / 8);
      const halfWAtT = THREE.MathUtils.lerp(xGlassBotHalf, xGlassTopHalf, THREE.MathUtils.clamp(t, 0, 1));
      const xFracIn = (halfWAtT - 0.002) / halfWAtT; // +8 mm para dentro sob a borda da Coluna C!
      sideSealPts.push(evalRearGlassPt(side * xFracIn, t).addScaledVector(nRearGlass, -0.001));
    }
    saiaTrimParts.push(tagSaiaTrimPart(buildSweptStrip(sideSealPts, rgSealProf, rgSealOpts), 0x0e1116, 'matte'));
  }
  const rgTopSealPts: THREE.Vector3[] = [];
  const rgBotSealPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 14; i++) {
    const xf = -1.0 + (i / 14) * 2.0;
    // Estende +8 mm para os cantos laterais e para cima sob a travessa do teto (0.0 mm de filete cinza nos cantos!)
    rgTopSealPts.push(evalRearGlassPt(xf * 1.016, 0.996).addScaledVector(nRearGlass, -0.001));
    rgBotSealPts.push(evalRearGlassPt(xf * 1.008, 0.0118));
  }
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(rgTopSealPts, rgSealProf, rgSealOpts), 0x0e1116, 'matte'),
    tagSaiaTrimPart(buildSweptStrip(rgBotSealPts, rgSealProf, rgSealOpts), 0x0e1116, 'matte')
  );

  // S2-C.25: Núcleo escuro interno sob a transição vigia -> tampa recuado >= 2.5 cm (|x| <= 0.630, y <= 0.812, z <= zRearPanel - 0.042 -> ZERO vazamento!)
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.630, 0.630, 0.788, 0.812, zRearPanel - 0.102, zRearPanel - 0.042, 0.004),
      0x080a0e,
      'interior'
    )
  );

  // S2-C.22 (C): Micro-chanfro estampado r = 1.8 cm (2 faixas: 0° / 45° / 90°) na dobra superior da tampa traseira (y = 0.840..0.858 m) + normais analíticas Float32Array!
  const yHatchTopFold = 0.858 - R_CHAMFER_REAR; // 0.840 m
  paintParts.push(
    buildAnalyticMicroChamferStrip(
      14,
      2,
      (u, v) => {
        const ang = v * (Math.PI * 0.5); // 0° = base do vigia (y=0.858, z=zRearPanel-1.8cm), 45° = meio do arco, 90° = face vertical (y=0.840, z=zRearPanel)
        const y = yHatchTopFold + Math.cos(ang) * R_CHAMFER_REAR;
        const xEdgeY = evalSideX(sRearPanel, y) - R_CHAMFER_REAR;
        const x = THREE.MathUtils.lerp(-xEdgeY, xEdgeY, u);
        const bow = hatchBow(x);
        const z = sToZ(sRearPanel) + bow - R_CHAMFER_REAR + Math.sin(ang) * R_CHAMFER_REAR;
        const nTop = new THREE.Vector3(x * 0.06, 0.94, 0.34).normalize();
        const nRear = new THREE.Vector3(x * 0.08, 0.05, 1.0).normalize();
        const normal = nTop.clone().lerp(nRear, v).normalize();
        return { pos: new THREE.Vector3(x, y, z), normal };
      },
      [0, 0.68, 0.73]
    )
  );

  // S2-C.21: LIMPADOR TRASEIRO COLADO PARALELO AO VIDRO (+3.5 mm exatos ao longo de nRearGlass do pivô à ponta da palheta -> ZERO espaço/T visto de cima!)
  const tRearWiperPiv = 0.004 / (1.175 - 0.858); // y = 0.858 + 0.004 = 0.862 m (ancorado na borda inferior do vigia!)
  const rwOffsetM = 0.0035; // +3.5 mm exatos paralelos ao plano do vigia!
  const rwPivBase = evalRearGlassPt(0.0, tRearWiperPiv);
  const rwPivPos = rwPivBase.clone().addScaledVector(nRearGlass, rwOffsetM);
  const rwPivot = new THREE.CylinderGeometry(0.010, 0.012, 0.008, 12);
  rwPivot.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), nRearGlass));
  rwPivot.translate(rwPivPos.x, rwPivPos.y, rwPivPos.z);
  saiaTrimParts.push(tagSaiaTrimPart(rwPivot, 0x101318, 'satin'));
  // Braço articulado 26 cm partindo do pivô na base e subindo +16° à esquerda rigorosamente colado em +3.5 mm na normal externa do vigia!
  const rwGlassUp = new THREE.Vector3().subVectors(evalRearGlassPt(0.0, 1.0), evalRearGlassPt(0.0, 0.0)).normalize();
  const rwArmAng = THREE.MathUtils.degToRad(16);
  const rwArmLen = 0.26;
  const rwArmPts: THREE.Vector3[] = [];
  for (let k = 0; k <= 5; k++) {
    const f = k / 5;
    const ax = -rwArmLen * Math.cos(rwArmAng) * f;
    const at = tRearWiperPiv + ((rwArmLen * Math.sin(rwArmAng) * f) * rwGlassUp.y) / (1.175 - 0.858);
    const halfWAtT = THREE.MathUtils.lerp(xGlassBotHalf, xGlassTopHalf, at);
    rwArmPts.push(evalRearGlassPt(ax / halfWAtT, at).addScaledVector(nRearGlass, rwOffsetM));
  }
  const rwBladeT = tRearWiperPiv + ((rwArmLen * Math.sin(rwArmAng)) * rwGlassUp.y) / (1.175 - 0.858);
  const rwBladeHalfW = THREE.MathUtils.lerp(xGlassBotHalf, xGlassTopHalf, rwBladeT);
  const rwBladeCx = -rwArmLen * Math.cos(rwArmAng);
  const rwBladePts: THREE.Vector3[] = [];
  for (let k = 0; k <= 6; k++) {
    const bx = rwBladeCx + THREE.MathUtils.lerp(-0.16, 0.16, k / 6);
    rwBladePts.push(evalRearGlassPt(bx / rwBladeHalfW, rwBladeT).addScaledVector(nRearGlass, rwOffsetM));
  }
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildSweptStrip(rwArmPts, [[-0.0045, -0.0026], [0.0045, -0.0026], [0.0045, 0.0022], [-0.0045, 0.0022]], {
        upHint: [nRearGlass.x, nRearGlass.y, nRearGlass.z],
        capEnds: true,
      }),
      0x101318,
      'satin'
    ),
    // Palheta curva 32 cm abraçando 100% o plano do vigia em +3.5 mm (base inferior encosta a +0.7 mm do vidro!)
    tagSaiaTrimPart(
      buildSweptStrip(rwBladePts, [[-0.0048, -0.0028], [0.0048, -0.0028], [0.0048, 0.0022], [-0.0048, 0.0022]], {
        upHint: [nRearGlass.x, nRearGlass.y, nRearGlass.z],
        capEnds: true,
      }),
      0x101318,
      'matte'
    )
  );

  // S2-C.16A: CORTE REAL DA TAMPA DO PORTA-MALAS (PADRÃO GOL G1):
  // S2-C.26: Recorte real de abertura da tampa do porta-malas Gol G1 rente às lanternas + ZERO brilho claro/rosa nas fendas:
  //   - xLanternInner = 0.3435 m -> fendas verticais simétricas rente às lanternas em |x| = xLanternInner - 0.002 m = 0.3415 m (largura 3.5 mm!)
  //   - Removida 100% a divisória vertical solta entre fenda e lanterna (tuck direto 0.25 mm sob moldura da lanterna)
  //   - fenda horizontal inferior em y = yTopBmpR + 0.012 m = 0.451 m (largura 3.5 mm!) com chanfro 6 mm nos 2 cantos inferiores
  //   - canaleta física preta fosca (#050608, 'deadMatte') +1.5 mm proud com corpo recuado -6 mm atrás da chapa
  const evalHatchPt = (x: number, y: number): BeveledPatchEval => {
    const bow = hatchBow(x);
    return {
      pos: new THREE.Vector3(x, y, zRearPanel + bow),
      normal: new THREE.Vector3(x * 0.08, 0.05, 1).normalize(),
    };
  };
  const xLanternInner = 0.3435;
  const xTrunkGapCenter = xLanternInner - 0.002; // 0.3415 m (rente à borda interna das lanternas — fim da divisória solta!)
  const trunkGapHalf = 0.00175;                  // S2-C.26: largura exata = 3.5 mm (zero bisel vermelho nas bordas da fenda!)
  const xTrunkLidEdge = xTrunkGapCenter - trunkGapHalf;   // 0.33975 m
  const xTrunkOuterEdge = xTrunkGapCenter + trunkGapHalf; // 0.34325 m (encaixe 0.25 mm sob lanterna 0.3435 m)
  const yTrunkBotCenter = yTopBmpR + 0.012;               // 0.4510 m (1.2 cm acima do para-choque traseiro!)
  const yTrunkLidBot = yTrunkBotCenter + trunkGapHalf;    // 0.45275 m
  const yTrunkValanceTop = yTrunkBotCenter - trunkGapHalf;// 0.44925 m
  const trunkCornerChamfer = 0.006;                       // S2-C.26: chanfro 6 mm nos 2 cantos inferiores da tampa
  const chamferPerpShift = trunkGapHalf * (Math.SQRT2 - 1);
  const xLidChamferIn = xTrunkGapCenter - trunkCornerChamfer - chamferPerpShift;
  const yLidChamferTop = yTrunkBotCenter + trunkCornerChamfer + chamferPerpShift;
  const xValChamferIn = xTrunkGapCenter - trunkCornerChamfer + chamferPerpShift;
  const yValChamferTop = yTrunkBotCenter + trunkCornerChamfer - chamferPerpShift;
  const hHoleHalfW = 0.228, hHoleBot = 0.536, hHoleTop = 0.694;
  // Topo da tampa do porta-malas (-xTrunkLidEdge..+xTrunkLidEdge, y = hHoleTop..yHatchTopFold = 0.840 m; u0/u1 SEM bisel vermelho -> zero brilho rosa!)
  paintParts.push(
    buildBeveledPatch(4, 2, (u, v) => evalHatchPt(THREE.MathUtils.lerp(-xTrunkLidEdge, xTrunkLidEdge, u), THREE.MathUtils.lerp(hHoleTop, yHatchTopFold, v)), {
      bevelRadius: 0.002, returnDepth: 0.006, bevelEdges: { u0: false, u1: false, v0: true, v1: false }, outwardRef: [0, 0, 1],
    })
  );
  // Base central da tampa do porta-malas (-xLidChamferIn..+xLidChamferIn, y = yTrunkLidBot..hHoleBot; u0/u1/v0 SEM bisel vermelho!)
  paintParts.push(
    buildBeveledPatch(4, 1, (u, v) => evalHatchPt(THREE.MathUtils.lerp(-xLidChamferIn, xLidChamferIn, u), THREE.MathUtils.lerp(yTrunkLidBot, hHoleBot, v)), {
      bevelRadius: 0.002, returnDepth: 0.006, bevelEdges: { u0: false, u1: false, v0: false, v1: true }, outwardRef: [0, 0, 1],
    })
  );
  // 2 cantos inferiores chanfrados em 45° (6 mm) da tampa do porta-malas + 2 triângulos inferiores externos
  for (const side of [-1, 1] as const) {
    paintParts.push(
      buildBeveledPatch(
        2,
        2,
        (u, v) => {
          const x = side * THREE.MathUtils.lerp(xLidChamferIn, xTrunkLidEdge, u);
          const yBotAtU = THREE.MathUtils.lerp(yTrunkLidBot, yLidChamferTop, u);
          const y = THREE.MathUtils.lerp(yBotAtU, hHoleBot, v);
          return evalHatchPt(x, y);
        },
        { bevelRadius: 0.002, returnDepth: 0.006, bevelEdges: { u0: false, u1: false, v0: false, v1: true }, outwardRef: [0, 0, 1] }
      )
    );
    const evC0 = evalHatchPt(side * xValChamferIn, yTrunkValanceTop);
    const evC1 = evalHatchPt(side * xTrunkOuterEdge, yTrunkValanceTop);
    const evC2 = evalHatchPt(side * xTrunkOuterEdge, yValChamferTop);
    const triPos = side > 0
      ? new Float32Array([evC0.pos.x, evC0.pos.y, evC0.pos.z, evC1.pos.x, evC1.pos.y, evC1.pos.z, evC2.pos.x, evC2.pos.y, evC2.pos.z])
      : new Float32Array([evC0.pos.x, evC0.pos.y, evC0.pos.z, evC2.pos.x, evC2.pos.y, evC2.pos.z, evC1.pos.x, evC1.pos.y, evC1.pos.z]);
    const triNrm = side > 0
      ? new Float32Array([evC0.normal.x, evC0.normal.y, evC0.normal.z, evC1.normal.x, evC1.normal.y, evC1.normal.z, evC2.normal.x, evC2.normal.y, evC2.normal.z])
      : new Float32Array([evC0.normal.x, evC0.normal.y, evC0.normal.z, evC2.normal.x, evC2.normal.y, evC2.normal.z, evC1.normal.x, evC1.normal.y, evC1.normal.z]);
    const triGeo = new THREE.BufferGeometry();
    triGeo.setAttribute('position', new THREE.BufferAttribute(triPos, 3));
    triGeo.setAttribute('normal', new THREE.BufferAttribute(triNrm, 3));
    triGeo.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2]), 1));
    paintParts.push(triGeo);
  }
  // Saia metálica inferior da carroceria abaixo do corte da tampa (v1 SEM bisel vermelho -> zero reflexo rosa na fenda horizontal!)
  paintParts.push(
    buildBeveledPatch(4, 1, (u, v) => evalHatchPt(THREE.MathUtils.lerp(-xTrunkOuterEdge, xTrunkOuterEdge, u), THREE.MathUtils.lerp(Y_KIT_TOP - 0.008, yTrunkValanceTop, v)), {
      bevelRadius: 0.0015, returnDepth: 0.005, bevelEdges: { u0: false, u1: false, v0: false, v1: false }, outwardRef: [0, 0, 1],
    })
  );
  // Laterais estreitas da tampa entre a placa (±0.228) e a fenda vertical (±xTrunkLidEdge) — bisel APENAS no lado da cavidade da placa!
  for (const [xa, xb, bevelU0, bevelU1] of [
    [-xTrunkLidEdge, -hHoleHalfW, false, true],
    [hHoleHalfW, xTrunkLidEdge, true, false],
  ] as const) {
    paintParts.push(
      buildBeveledPatch(2, 2, (u, v) => evalHatchPt(THREE.MathUtils.lerp(xa, xb, u), THREE.MathUtils.lerp(hHoleBot, hHoleTop, v)), {
        bevelRadius: 0.002, returnDepth: 0.006, bevelEdges: { u0: bevelU0, u1: bevelU1, v0: false, v1: false }, outwardRef: [0, 0, 1],
      })
    );
  }
  // S2-C.26: Painéis laterais fixos fora do corte da tampa acima e abaixo das lanternas (sem divisória solta na lateral das lanternas!)
  for (const side of [-1, 1] as const) {
    paintParts.push(
      buildBeveledPatch(3, 4, (u, v) => {
        const y = THREE.MathUtils.lerp(0.700, yHatchTopFold, v);
        const xEdgeY = evalSideX(sRearPanel, y) - R_CHAMFER_REAR;
        const xa = Math.min(side * xTrunkOuterEdge, side * xEdgeY);
        const xb = Math.max(side * xTrunkOuterEdge, side * xEdgeY);
        return evalHatchPt(THREE.MathUtils.lerp(xa, xb, u), y);
      }, {
        bevelRadius: 0.002, returnDepth: 0.006, bevelEdges: { u0: false, u1: false, v0: true, v1: false }, outwardRef: [0, 0, 1],
      }),
      buildBeveledPatch(3, 2, (u, v) => {
        const y = THREE.MathUtils.lerp(Y_KIT_TOP - 0.008, 0.525, v);
        const xEdgeY = evalSideX(sRearPanel, y) - R_CHAMFER_REAR;
        const xa = Math.min(side * xTrunkOuterEdge, side * xEdgeY);
        const xb = Math.max(side * xTrunkOuterEdge, side * xEdgeY);
        return evalHatchPt(THREE.MathUtils.lerp(xa, xb, u), y);
      }, {
        bevelRadius: 0.002, returnDepth: 0.006, bevelEdges: { u0: false, u1: false, v0: false, v1: true }, outwardRef: [0, 0, 1],
      })
    );
    // S2-C.24: Micro-chanfros verticais de canto traseiro r = 1.8 cm + Octante esférico soldado 0.000 m à Coluna C, ombro e tampa!
    const yCornerSideBot = yQuarterTopOuter - R_CHAMFER_REAR; // 0.8468 m (exato fim inferior do chanfro do ombro!)
    for (const [yC0, yC1, vSegsC, topMatchSlope] of [
      [0.700, yHatchTopFold, 4, true],
      [Y_KIT_TOP - 0.008, 0.525, 2, false],
    ] as const) {
      paintParts.push(
        buildAnalyticMicroChamferStrip(
          4,
          vSegsC,
          (u, v) => {
            const yTopU = topMatchSlope ? THREE.MathUtils.lerp(yCornerSideBot, yC1, u) : yC1;
            const y = THREE.MathUtils.lerp(yC0, yTopU, v);
            const ang = u * (Math.PI * 0.5); // 0° = lateral traseira (sQuarterTopOuter), 90° = face traseira (sRearPanel)
            const xSideHere = evalSideX(sQuarterTopOuter, y);
            const xRearHere = evalSideX(sRearPanel, y) - R_CHAMFER_REAR;
            const zRearHere = zRearPanel + hatchBow(xRearHere);
            const x = side * (xRearHere + Math.cos(ang) * (xSideHere - xRearHere));
            const z = zQuarterTopOuter + Math.sin(ang) * (zRearHere - zQuarterTopOuter);
            const nSide = evalBodySideNormal(sQuarterTopOuter, y, side);
            const nRear = new THREE.Vector3(side * xRearHere * 0.08, 0.05, 1.0).normalize();
            const normal = nSide.clone().lerp(nRear, u).normalize();
            return { pos: new THREE.Vector3(x, y, z), normal };
          },
          [side * 0.70, 0.06, 0.71]
        )
      );
    }
    // Octante esférico 3×3 estanque soldado 0.000 m às 4 bordas: Coluna C (v=0), ombro traseiro (u=0), chanfro vertical (v=1) e chanfro da tampa (u=1)!
    const xCornerHatchTop = evalSideX(sRearPanel, 0.858) - R_CHAMFER_REAR;
    const zCornerHatchTop = zRearPanel + hatchBow(xCornerHatchTop) - R_CHAMFER_REAR;
    const xCornerHatchBot = evalSideX(sRearPanel, yHatchTopFold) - R_CHAMFER_REAR;
    const zCornerHatchBot = zRearPanel + hatchBow(xCornerHatchBot);
    const xCornerSideBot = evalSideX(sQuarterTopOuter, yCornerSideBot);
    paintParts.push(
      buildAnalyticMicroChamferStrip(
        3,
        3,
        (u, v) => {
          const el = v * (Math.PI * 0.5);
          const angTop = u * (Math.PI * 0.5);
          // Borda superior (v=0): coincide 0.000 m com botRingExact[0..3] (u=0 -> ombro, u=1 -> tampa)!
          const pTopX = side * THREE.MathUtils.lerp(xQuarterTopOuter, xCornerHatchTop, u);
          const pTopY = THREE.MathUtils.lerp(yQuarterTopOuter, 0.858, u);
          const pTopZ = THREE.MathUtils.lerp(zQuarterTopOuter, zCornerHatchTop, u);
          // Borda inferior (v=1): coincide 0.000 m com topo do chanfro vertical (u=0 -> xCornerSideBot/yCornerSideBot/zQuarterTopOuter, u=1 -> xCornerHatchBot/yHatchTopFold/zCornerHatchBot)!
          const pBotX = side * (xCornerHatchBot + Math.cos(angTop) * (xCornerSideBot - xCornerHatchBot));
          const pBotY = THREE.MathUtils.lerp(yCornerSideBot, yHatchTopFold, u);
          const pBotZ = zQuarterTopOuter + Math.sin(angTop) * (zCornerHatchBot - zQuarterTopOuter);
          const sEl = Math.sin(el);
          const cEl = Math.cos(el);
          const x = pTopX + sEl * (pBotX - pTopX);
          const y = pBotY + cEl * (pTopY - pBotY);
          const z = pTopZ + sEl * (pBotZ - pTopZ);
          const normal = new THREE.Vector3(side * sEl * Math.cos(angTop), cEl * 0.92 + 0.08, sEl * Math.sin(angTop)).normalize();
          return { pos: new THREE.Vector3(x, y, z), normal };
        },
        [side * 0.57, 0.58, 0.58]
      )
    );
    // S2-C.26: Fenda vertical (3.5 mm) rente à borda interna da lanterna em preto fosco puro (#050608, 'deadMatte') + chanfro 6 mm no canto inferior
    const bowSeam = hatchBow(xTrunkGapCenter);
    const seamHalfW = 0.0018; // 3.6 mm (vedação limpa 0.05 mm sobre as bordas de 3.5 mm!)
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xTrunkGapCenter - seamHalfW), side * (xTrunkGapCenter + seamHalfW)),
          Math.max(side * (xTrunkGapCenter - seamHalfW), side * (xTrunkGapCenter + seamHalfW)),
          yTrunkBotCenter + trunkCornerChamfer - 0.0004,
          yHatchTopFold + 0.0005,
          zRearPanel + bowSeam - 0.006,
          zRearPanel + bowSeam + 0.0015,
          0.0002
        ),
        0x050608,
        'deadMatte'
      ),
      // Chanfro inferior de 6 mm ligando fenda vertical e fenda horizontal em preto fosco puro (#050608, 'deadMatte')
      tagSaiaTrimPart(
        buildBeveledPatch(
          2,
          1,
          (u, v) => {
            const xAxis = THREE.MathUtils.lerp(xTrunkGapCenter - trunkCornerChamfer, xTrunkGapCenter, u);
            const yAxis = THREE.MathUtils.lerp(yTrunkBotCenter, yTrunkBotCenter + trunkCornerChamfer, u);
            const offPerp = THREE.MathUtils.lerp(-seamHalfW, seamHalfW, v);
            const dx = (-offPerp * Math.SQRT1_2);
            const dy = (offPerp * Math.SQRT1_2);
            const x = side * (xAxis + dx);
            const y = yAxis + dy;
            return {
              pos: new THREE.Vector3(x, y, zRearPanel + hatchBow(Math.abs(x)) + 0.0015),
              normal: new THREE.Vector3(x * 0.08, 0.05, 1).normalize(),
            };
          },
          { bevelRadius: 0.0001, returnDepth: 0.0075, bevelEdges: { u0: false, u1: false, v0: false, v1: false }, outwardRef: [0, 0, 1] }
        ),
        0x050608,
        'deadMatte'
      ),
      // Continuação limpa da fenda vertical acompanhando o micro-chanfro superior r = 1.8 cm até a borracha inferior do vigia
      tagSaiaTrimPart(
        buildBeveledPatch(
          1,
          3,
          (u, v) => {
            const x = THREE.MathUtils.lerp(side * xTrunkGapCenter - seamHalfW, side * xTrunkGapCenter + seamHalfW, u);
            const ang = (1 - v) * (Math.PI * 0.5); // 90° (yHatchTopFold) -> 0° (base do vigia y=0.858)
            const y = yHatchTopFold + Math.cos(ang) * R_CHAMFER_REAR;
            const z = sToZ(sRearPanel) + bowSeam - R_CHAMFER_REAR + Math.sin(ang) * R_CHAMFER_REAR;
            const nOut = new THREE.Vector3(0, Math.cos(ang), Math.sin(ang)).normalize();
            return {
              pos: new THREE.Vector3(x, y + nOut.y * 0.0015, z + nOut.z * 0.0015),
              normal: nOut,
            };
          },
          { bevelRadius: 0.0001, returnDepth: 0.004, bevelEdges: { u0: false, u1: false, v0: false, v1: false }, outwardRef: [0, 0.7, 0.7] }
        ),
        0x050608,
        'deadMatte'
      )
    );
  }
  // S2-C.26: Fenda horizontal inferior (3.5 mm) contínua entre os 2 chanfros de canto em preto fosco puro (#050608, 'deadMatte')
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildBeveledPatch(
        10,
        1,
        (u, v) => {
          const xHorizHalf = xTrunkGapCenter - trunkCornerChamfer + 0.0005;
          const x = THREE.MathUtils.lerp(-xHorizHalf, xHorizHalf, u);
          const y = THREE.MathUtils.lerp(yTrunkBotCenter - 0.0018, yTrunkBotCenter + 0.0018, v);
          return {
            pos: new THREE.Vector3(x, y, zRearPanel + hatchBow(x) + 0.0015),
            normal: new THREE.Vector3(x * 0.08, 0.05, 1).normalize(),
          };
        },
        { bevelRadius: 0.0001, returnDepth: 0.0075, bevelEdges: { u0: false, u1: false, v0: false, v1: false }, outwardRef: [0, 0, 1] }
      ),
      0x050608,
      'deadMatte'
    )
  );
  // Cavidade profunda (-3.8 cm) para a placa traseira GLG-1993
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildRecessedCavity({
        cx: 0,
        cy: 0.615,
        cz: zRearPanel + 0.014,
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

  // S2-C.09: Fechadura real do porta-malas (x = 0.000 m, y = 0.754 m — 4 cm acima do rebaixo da placa!)
  const tLockBtn = new THREE.CylinderGeometry(0.019, 0.020, 0.012, 18);
  tLockBtn.rotateX(Math.PI * 0.5);
  tLockBtn.translate(0, 0.754, zRearPanel + 0.020);
  saiaTrimParts.push(tagSaiaTrimPart(tLockBtn, 0x14171d, 'satin'));
  const tLockCyl = new THREE.CylinderGeometry(0.009, 0.009, 0.006, 14);
  tLockCyl.rotateX(Math.PI * 0.5);
  tLockCyl.translate(0, 0.754, zRearPanel + 0.027);
  frontOpticsParts.push(setGeometryUvRect(tLockCyl, 0.26, 0.26, 0.49, 0.49));
  saiaTrimParts.push(
    tagSaiaTrimPart(buildChamferedPrismBounds(-0.0014, 0.0014, 0.748, 0.760, zRearPanel + 0.028, zRearPanel + 0.031, 0.0004), coreDarkHex, 'matte')
  );

  // S2-C.25: Aerofólio traseiro preto fosco (#101318) apoiado rente (offsetY = 0.000 m na base) e recuado EXATO -1.5 cm da borda interna das Colunas C!
  // (xSpoilerHalf = xGlassBotHalf - 0.015 = 0.660 m -> 0.0 mm de vão cinza nem degrau lateral + tampas sólidas CCW!)
  const xSpoilerHalf = xGlassBotHalf - 0.015; // 0.660 m (exatos -1.5 cm recuado da borda interna da Coluna C!)
  // Perfil aerodinâmico apoiado rente à borda superior da tampa (yBase = 0.858 m -> 0.000 m de vão!)
  const airfoilProf: Pt2[] = [
    [-0.024, -0.012], // base frontal sentada rente sobre o chanfro da tampa (0.858 m)
    [0.018, -0.010],  // base média apoiada na borda da tampa
    [0.054, 0.004],   // borda de fuga traseira limpa
    [0.054, 0.018],   // topo borda de fuga (y ≈ 0.884 m -> deixa pivô/braço do limpador 100% livres!)
    [0.006, 0.015],   // topo médio
    [-0.024, 0.007],  // topo frontal encaixado atrás da borracha inferior do vigia
  ];
  const wingPts: THREE.Vector3[] = [];
  for (let k = 0; k <= 10; k++) {
    const t = (k / 10) * 2 - 1;
    const xW = t * xSpoilerHalf;
    wingPts.push(new THREE.Vector3(xW, 0.866 + (1 - t * t) * 0.003, sToZ(sRearPanel) + hatchBow(xW) + 0.026));
  }
  // Corpo do aerofólio sem tampas compartilhadas (evita normal média cinzenta nas pontas!)
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(wingPts, airfoilProf, { upHint: [0, 1, 0], capEnds: false }), 0x101318, 'matte')
  );
  // 2 tampas laterais sólidas dedicadas (±x) em #101318 preto fosco com vértices não-compartilhados e normais exatas (side, 0, 0) FrontSide CCW!
  const buildSpoilerEndCap = (side: -1 | 1): THREE.BufferGeometry => {
    const endIdx = side < 0 ? 0 : wingPts.length - 1;
    const P = wingPts[endIdx];
    const tVec = side < 0
      ? new THREE.Vector3().subVectors(wingPts[1], wingPts[0]).normalize()
      : new THREE.Vector3().subVectors(wingPts[endIdx], wingPts[endIdx - 1]).normalize();
    const R = new THREE.Vector3().crossVectors(tVec, new THREE.Vector3(0, 1, 0)).normalize();
    const U = new THREE.Vector3().crossVectors(R, tVec).normalize();
    const outDir = new THREE.Vector3(side, 0, 0);
    let cx = 0, cy = 0;
    for (const [px, py] of airfoilProf) {
      cx += px;
      cy += py;
    }
    cx /= airfoilProf.length;
    cy /= airfoilProf.length;
    const pos: number[] = [];
    const nrm: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];
    const cWorld = new THREE.Vector3(
      P.x + R.x * cx + U.x * cy,
      P.y + R.y * cx + U.y * cy,
      P.z + R.z * cx + U.z * cy
    );
    pos.push(cWorld.x, cWorld.y, cWorld.z);
    nrm.push(outDir.x, outDir.y, outDir.z);
    uvs.push(0.5, 0.5);
    const ringPts: THREE.Vector3[] = [];
    for (let j = 0; j < airfoilProf.length; j++) {
      const [px, py] = airfoilProf[j];
      const v = new THREE.Vector3(
        P.x + R.x * px + U.x * py,
        P.y + R.y * px + U.y * py,
        P.z + R.z * px + U.z * py
      );
      ringPts.push(v);
      pos.push(v.x, v.y, v.z);
      nrm.push(outDir.x, outDir.y, outDir.z);
      uvs.push(0.5 + px * 5, 0.5 + py * 10);
    }
    for (let j = 0; j < airfoilProf.length; j++) {
      const i0 = 1 + j;
      const i1 = 1 + ((j + 1) % airfoilProf.length);
      const e0 = new THREE.Vector3().subVectors(ringPts[j], cWorld);
      const e1 = new THREE.Vector3().subVectors(ringPts[(j + 1) % airfoilProf.length], cWorld);
      if (e0.cross(e1).dot(outDir) >= 0) idx.push(0, i0, i1);
      else idx.push(0, i1, i0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nrm), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  };
  for (const side of [-1, 1] as const) {
    saiaTrimParts.push(tagSaiaTrimPart(buildSpoilerEndCap(side), 0x101318, 'matte'));
    // S2-C.22C: Apoios laterais recolhidos sob a tampa (-4.4 cm livres das Colunas C, sem braço avançando sobre a quina/borracha lateral!)
    const xSup = side * (xSpoilerHalf - 0.024);
    const bowSup = hatchBow(xSup);
    const legPts: THREE.Vector3[] = [
      new THREE.Vector3(xSup, 0.858, sToZ(sRearPanel) + bowSup + 0.020),
      new THREE.Vector3(xSup, 0.860, sToZ(sRearPanel) + bowSup - 0.004),
    ];
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildSweptStrip(
          legPts,
          [[-0.008, -0.010], [0.008, -0.010], [0.007, 0.006], [-0.007, 0.006]],
          { upHint: [0, 1, 0], capEnds: true }
        ),
        0x101318,
        'matte'
      )
    );
  }

  // Interior 100% carvão ultra-escuro (#090b0f, band 'interior' -> rough 0.94, metal 0.0, envMap ≈ 0.15!)
  addInterior(buildChamferedPrismBounds(-0.62, 0.62, 0.59, 0.775, sToZ(0.68), sToZ(0.42), 0.022), 0x090b0f, 'interior');
  addInterior(buildChamferedPrismBounds(-0.14, 0.14, 0.25, 0.59, sToZ(0.48), sToZ(-0.28), 0.018), 0x07090d, 'interior');
  addInterior(buildChamferedPrismBounds(-0.62, 0.62, 0.76, 0.815, sToZ(-1.02), sToZ(-1.62), 0.012), 0x090b0f, 'interior');
  const wheelRim = new THREE.TorusGeometry(0.150, 0.016, 6, 16);
  wheelRim.rotateX(0.32);
  wheelRim.translate(-0.34, 0.785, sToZ(0.34));
  addInterior(wheelRim, 0x090b0f, 'interior');
  for (const sx of [-0.34, 0.34]) {
    addInterior(buildChamferedPrismBounds(sx - 0.20, sx + 0.20, 0.28, 0.41, sToZ(0.12), sToZ(-0.22), 0.025), 0x090b0f, 'interior');
    addInterior(buildChamferedPrismBounds(sx - 0.19, sx + 0.19, 0.40, 0.875, sToZ(-0.15), sToZ(-0.28), 0.022), 0x090b0f, 'interior');
    addInterior(buildChamferedPrismBounds(sx - 0.10, sx + 0.10, 0.875, 1.000, sToZ(-0.19), sToZ(-0.27), 0.018), 0x090b0f, 'interior');
  }
  addInterior(buildChamferedPrismBounds(-0.56, 0.56, 0.30, 0.785, sToZ(-0.78), sToZ(-1.02), 0.028), 0x090b0f, 'interior');

  // ==========================================================================
  // 7E. FRENTE "CHINESINHA" FACEADA EM 7.0° CONTÍNUO (15.8 cm ALTURA) + GRADE LIMPA (S2-C.14)!
  // ==========================================================================
  const cyFascia = 0.564; // centro exato da faixa óptica 15.8 cm (0.485..0.643 m!)
  const tiltFrontGeo = (g: THREE.BufferGeometry, cy = cyFascia, zOffset = 0): THREE.BufferGeometry => {
    g.rotateX(FASCIA_TILT_RAD);
    g.translate(0, cy, evalFrontFasciaZ(cy) + zOffset);
    return g;
  };
  // Fundo estrutural preto fosco (#090b0f) recuado e inclinado em 7.0° atrás da grade/faróis (altura 16.2 cm)
  saiaTrimParts.push(
    tagSaiaTrimPart(
      tiltFrontGeo(buildChamferedPrismBounds(-0.685, 0.685, -0.081, 0.081, 0.032, 0.056, 0.003), cyFascia, 0),
      0x090b0f,
      'matte'
    )
  );
  // S2-C.14: Grade limpa — SOMENTE 2 aletas horizontais nítidas (1.2 cm, #181c22) ladeando milhas e emblema GL
  for (const sy of [0.534, 0.594]) {
    saiaTrimParts.push(
      tagSaiaTrimPart(
        tiltFrontGeo(buildChamferedPrismBounds(-0.328, 0.328, -0.006, 0.006, 0.004, 0.028, 0.002), sy, 0),
        0x181c22,
        'satin'
      )
    );
  }
  // Moldura perimetral escura fina e limpa (6 mm, inclinada 7.0°, contorno 15.8 cm, zero ruído visual!)
  saiaTrimParts.push(
    tagSaiaTrimPart(tiltFrontGeo(buildChamferedPrismBounds(-0.332, 0.332, -0.081, -0.075, 0.001, 0.018, 0.001), cyFascia, 0), 0x14181e, 'satin'),
    tagSaiaTrimPart(tiltFrontGeo(buildChamferedPrismBounds(-0.332, 0.332, 0.075, 0.081, 0.001, 0.018, 0.001), cyFascia, 0), 0x14181e, 'satin'),
    tagSaiaTrimPart(tiltFrontGeo(buildChamferedPrismBounds(-0.334, -0.328, -0.081, 0.081, 0.001, 0.018, 0.001), cyFascia, 0), 0x14181e, 'satin'),
    tagSaiaTrimPart(tiltFrontGeo(buildChamferedPrismBounds(0.328, 0.334, -0.081, 0.081, 0.001, 0.018, 0.001), cyFascia, 0), 0x14181e, 'satin')
  );

  let outerOpticsLensesCount = 0;
  // Mapeia UV de buildOrientedQuadStrip (uv.y = ao longo da faixa, uv.x = base->topo) para orientação real horizontal/vertical!
  const assignStripAlongUV = (
    g: THREE.BufferGeometry,
    u0: number,
    v0: number,
    u1: number,
    v1: number
  ): THREE.BufferGeometry => {
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      const along = uv.getY(i);
      const across = uv.getX(i);
      uv.setXY(i, u0 + along * (u1 - u0), v0 + across * (v1 - v0));
    }
    uv.needsUpdate = true;
    return g;
  };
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

  // S2-C.19: Placa dianteira GLG-1993 limpa direto no centro do para-choque (sem moldura dupla extra!) + moldura traseira preservada (C17B)
  saiaTrimParts.push(
    tagSaiaTrimPart(buildChamferedPrismBounds(-0.187, 0.187, 0.548, 0.682, zRearPanel - 0.024, zRearPanel - 0.017, 0.002), 0x101318, 'satin')
  );
  // Placas cariocas GLG-1993 512×192 1:1 (u: 0.505..0.995, v: 0.566..0.745)
  // S2-C.23: Placa dianteira curvada acompanhando exatamente evalFrontBumperFace(x, y) a +2.0 mm (ZERO flutuar / ZERO afundar no arqueamento +1.8 cm!)
  {
    const makeCurvedFrontSurfaceQuad = (
      cx: number,
      cy: number,
      w: number,
      h: number,
      outOffset: number,
      u0: number,
      v0: number,
      u1: number,
      v1: number
    ): THREE.BufferGeometry => {
      const cols = 4;
      const rows = 2;
      const pos: number[] = [];
      const nrm: number[] = [];
      const uvs: number[] = [];
      const idx: number[] = [];
      for (let r = 0; r <= rows; r++) {
        const fv = r / rows;
        const y = cy + (fv - 0.5) * h;
        for (let c = 0; c <= cols; c++) {
          const fu = c / cols;
          // Olhando de frente (-Z para +Z): +X fica à esquerda do observador (fu=0 -> +w/2, fu=1 -> -w/2 para leitura normal "GLG-1993"!)
          const x = cx + (0.5 - fu) * w;
          const ev = evalFrontBumperFace(x, y);
          pos.push(ev.pos.x + ev.normal.x * outOffset, ev.pos.y + ev.normal.y * outOffset, ev.pos.z + ev.normal.z * outOffset);
          nrm.push(ev.normal.x, ev.normal.y, ev.normal.z);
          uvs.push(THREE.MathUtils.lerp(u0, u1, fu), THREE.MathUtils.lerp(v0, v1, fv));
        }
      }
      const stride = cols + 1;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const a = r * stride + c;
          const b = a + 1;
          const d = a + stride;
          const e = d + 1;
          // a=(fu0,fv0), b=(fu1,fv0): (b-a)=(-X), (d-a)=(+Y) => (-X)x(+Y) = (-Z) = outward FrontSide CCW!
          idx.push(a, b, e, a, e, d);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nrm), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
      return g;
    };
    frontOpticsParts.push(makeCurvedFrontSurfaceQuad(0, 0.332, 0.340, 0.110, 0.0020, 0.505, 0.566, 0.995, 0.745));
  }
  frontOpticsParts.push(makeMappedQuad(0, 0.615, zRearPanel - 0.016, 0.360, 0.120, 'rear', 0.505, 0.566, 0.995, 0.745));

  // S2-C.14: Emblema central "GL" limpo (r = 0.038 m, x = 0.000 m, cy = 0.564 m, inclinado 7.0°, destacado das 2 aletas!)
  const glDisc = new THREE.CylinderGeometry(0.038, 0.038, 0.009, 24);
  glDisc.rotateX(Math.PI * 0.5);
  saiaTrimParts.push(tagSaiaTrimPart(tiltFrontGeo(glDisc, cyFascia, 0.005), 0x090b0f, 'satin'));
  const glRing = new THREE.TorusGeometry(0.0355, 0.0032, 6, 24);
  frontOpticsParts.push(setGeometryUvRect(tiltFrontGeo(glRing, cyFascia, 0.000), 0.26, 0.26, 0.49, 0.49));
  const pushChromeBar3D = (x0: number, y0: number, x1: number, y1: number) => {
    const g = buildSweptStrip(
      [new THREE.Vector3(x0, y0 - cyFascia, -0.002), new THREE.Vector3(x1, y1 - cyFascia, -0.002)],
      [[-0.0026, -0.0022], [0.0026, -0.0022], [0.0026, 0.0022], [-0.0026, 0.0022]],
      { upHint: [0, 0, -1], capEnds: true }
    );
    frontOpticsParts.push(setGeometryUvRect(tiltFrontGeo(g, cyFascia, 0.000), 0.26, 0.26, 0.49, 0.49));
  };
  // S2-C.15C: Emblema frontal "GL" desespelhado (+X = esquerda do observador olhando de frente p/ +Z -> lê-se "GL" esquerda->direita!)
  pushChromeBar3D(0.019, cyFascia + 0.016, 0.004, cyFascia + 0.016);
  pushChromeBar3D(0.019, cyFascia + 0.016, 0.019, cyFascia - 0.016);
  pushChromeBar3D(0.019, cyFascia - 0.016, 0.004, cyFascia - 0.016);
  pushChromeBar3D(0.004, cyFascia - 0.016, 0.004, cyFascia - 0.001);
  pushChromeBar3D(0.011, cyFascia - 0.001, 0.004, cyFascia - 0.001);
  pushChromeBar3D(-0.005, cyFascia + 0.016, -0.005, cyFascia - 0.016);
  pushChromeBar3D(-0.005, cyFascia - 0.016, -0.020, cyFascia - 0.016);

  // Badges traseiros preservados S2-C.13 (atlas 1024×1024, emissivo ZERO!): traseira esq. "GL", traseira dir. "GT1 2.0" (grade limpa sem ruído!)
  frontOpticsParts.push(makeMappedQuad(-0.50, 0.772, zRearPanel + 0.022, 0.108, 0.028, 'rear', 0.005, 0.376, 0.245, 0.434));
  frontOpticsParts.push(makeMappedQuad(0.47, 0.772, zRearPanel + 0.022, 0.156, 0.038, 'rear', 0.005, 0.438, 0.245, 0.496));

  // S2-C.07: Ponteira dupla cromada robusta (raio 0.036 m, espaçamento 8.2 cm, projetando +4.2 cm limpa à esquerda!)
  for (const ex of [-0.532, -0.450]) {
    const tipOuter = new THREE.CylinderGeometry(0.036, 0.036, 0.175, 16, 1, true);
    tipOuter.rotateX(Math.PI * 0.5 - 0.03);
    tipOuter.translate(ex, 0.205, zBumpFaceR - 0.030);
    frontOpticsParts.push(setGeometryUvRect(tipOuter, 0.26, 0.26, 0.49, 0.49));
    const tipLip = new THREE.RingGeometry(0.030, 0.036, 16);
    tipLip.translate(ex, 0.207, zBumpFaceR + 0.058);
    frontOpticsParts.push(setGeometryUvRect(tipLip, 0.26, 0.26, 0.49, 0.49));
    const bore = new THREE.CircleGeometry(0.030, 16);
    bore.translate(ex, 0.207, zBumpFaceR + 0.055);
    frontOpticsParts.push(setGeometryUvRect(bore, 0.51, 0.26, 0.74, 0.49));
  }

  // S2-C.19: Pisca âmbar envolvente 100% FLUSH subdividido em 4 faixas verticais (evalSideX exato) + topo travado 0.0 mm sob a aba vermelha (ZERO marca preta na quina!)
  const makeCurvedAmberCorner = (
    side: -1 | 1,
    yBot: number,
    yTop: number,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    outOffset: number,
    zBackShift = 0
  ): THREE.BufferGeometry => {
    const segs = 10;
    const vSegs = 4;
    const xStart = 0.682;
    const zEnd = sToZ(sFenderOpticCut) + zBackShift;
    const rows: Pt3[][] = [];
    for (let k = 0; k <= segs; k++) {
      const ang = (k / segs) * (Math.PI * 0.5);
      const sinA = Math.sin(ang);
      const cosA = Math.cos(ang);
      const col: Pt3[] = [];
      for (let j = 0; j <= vSegs; j++) {
        const yVal = THREE.MathUtils.lerp(yBot, yTop, j / vSegs);
        const zStartY = evalFrontFasciaZ(yVal) + zBackShift;
        const xEndY = evalSideX(sFenderOpticCut, yVal);
        const px = side * (xStart + (xEndY - xStart) * sinA + sinA * outOffset);
        const pz = zStartY + (zEnd - zStartY) * (1 - cosA) - cosA * outOffset;
        col.push([px, yVal, pz]);
      }
      rows.push(col);
    }
    const g = orientOutward(buildOrientedQuadStrip(rows, side < 0), [side * 0.72, 0.12, -0.68]);
    return assignStripAlongUV(g, u0, v0, u1, v1);
  };

  const nFrontFascia = [0, Math.sin(FASCIA_TILT_RAD), -Math.cos(FASCIA_TILT_RAD)] as const;
  for (const side of [-1, 1] as const) {
    // FAROL PRINCIPAL "CHINESINHA" 100% FLUSH em 7.0° contínuo (S2-C.14: altura 15.8 cm em y = 0.485..0.643 m!)
    const hReflRows: Pt3[][] = [];
    const hLensRows: Pt3[][] = [];
    const hSegs = 8;
    const zHLBot = evalFrontFasciaZ(0.485);
    const zHLTop = evalFrontFasciaZ(0.643);
    for (let k = 0; k <= hSegs; k++) {
      const t = k / hSegs;
      const hx = side * THREE.MathUtils.lerp(0.330, 0.685, t);
      const curveZ = Math.sin(t * Math.PI * 0.5) * 0.004;
      hLensRows.push([
        [hx, 0.485, zHLBot + curveZ],
        [hx, 0.643, zHLTop + curveZ],
      ]);
      hReflRows.push([
        [hx, 0.487, zHLBot + 0.003 + curveZ],
        [hx, 0.641, zHLTop + 0.003 + curveZ],
      ]);
    }
    frontOpticsParts.push(
      assignStripAlongUV(orientOutward(buildOrientedQuadStrip(hReflRows, side > 0), [nFrontFascia[0], nFrontFascia[1], nFrontFascia[2]]), 0.005, 0.755, 0.495, 0.995)
    );
    glassParts.push(
      assignStripAlongUV(orientOutward(buildOrientedQuadStrip(hLensRows, side > 0), [nFrontFascia[0], nFrontFascia[1], nFrontFascia[2]]), 0.825, 0.04, 0.905, 0.96)
    );
    outerOpticsLensesCount++;

    // S2-C.21: 2 Milhas Redondos nítidos (raio = 0.044 m em x = ±0.205 m, cy = 0.564 m, refletor metálico parabólico + lente cristal opacity 0.18, rough 0.095!)
    const mBezel = new THREE.TorusGeometry(0.0465, 0.0030, 6, 22);
    mBezel.translate(side * 0.205, 0, 0);
    saiaTrimParts.push(tagSaiaTrimPart(tiltFrontGeo(mBezel, cyFascia, 0.003), 0x101318, 'satin'));
    const milha = new THREE.CircleGeometry(0.044, 22);
    milha.rotateY(Math.PI);
    milha.translate(side * 0.205, 0, 0);
    frontOpticsParts.push(setGeometryUvRect(tiltFrontGeo(milha, cyFascia, 0.005), 0.755, 0.755, 0.995, 0.995));
    const milhaLens = new THREE.CircleGeometry(0.044, 22);
    milhaLens.rotateY(Math.PI);
    milhaLens.translate(side * 0.205, 0, 0);
    glassPart(tiltFrontGeo(milhaLens, cyFascia, 0.0018), 0.915, 0.06, 0.995, 0.94);

    // S2-C.20: Pisca Âmbar Envolvente HD — carcaça traseira recuada -1.2 cm extra em s e -1.0 cm em |x| (yBot = 0.502, yMax = 0.628) + lente/ótica coladas 0.0 mm à aba vermelha!
    saiaTrimParts.push(tagSaiaTrimPart(makeCurvedAmberCorner(side, 0.502, 0.628, 0.72, 0.1, 0.96, 0.9, -0.032, 0.022), coreDarkHex, 'matte'));
    frontOpticsParts.push(makeCurvedAmberCorner(side, 0.486, 0.6455, 0.505, 0.755, 0.745, 0.995, -0.0005, 0));
    glassParts.push(makeCurvedAmberCorner(side, 0.485, 0.6465, 0.825, 0.04, 0.905, 0.96, 0.0010, 0));
    outerOpticsLensesCount++;

    // S2-C.23: 2 Faróis de neblina retangulares rentes (+2.0 mm refletor / +3.2 mm lente cristalina) acompanhando EXATAMENTE a nova curvatura frontal!
    const makeFlushCurvedFog = (outOffset: number, w: number, h: number, u0: number, v0: number, u1: number, v1: number): THREE.BufferGeometry => {
      const cols = 4;
      const rows = 2;
      const cx = side * 0.560;
      const cy = 0.274; // assentado rente acima da linha do recuo inferior (y = 0.248..0.300 m) acompanhando 100% o arqueamento +1.8 cm!
      const pos: number[] = [];
      const nrm: number[] = [];
      const uvs: number[] = [];
      const idx: number[] = [];
      for (let r = 0; r <= rows; r++) {
        const fv = r / rows;
        const y = cy + (fv - 0.5) * h;
        for (let c = 0; c <= cols; c++) {
          const fu = c / cols;
          const x = cx + (0.5 - fu) * w;
          const ev = evalFrontBumperFace(x, y);
          pos.push(ev.pos.x + ev.normal.x * outOffset, ev.pos.y + ev.normal.y * outOffset, ev.pos.z + ev.normal.z * outOffset);
          nrm.push(ev.normal.x, ev.normal.y, ev.normal.z);
          uvs.push(THREE.MathUtils.lerp(u0, u1, fu), THREE.MathUtils.lerp(v0, v1, fv));
        }
      }
      const stride = cols + 1;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const a = r * stride + c;
          const b = a + 1;
          const d = a + stride;
          const e = d + 1;
          idx.push(a, b, e, a, e, d);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nrm), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
      return g;
    };
    frontOpticsParts.push(makeFlushCurvedFog(0.0020, 0.140, 0.052, 0.005, 0.505, 0.495, 0.745));
    glassPart(makeFlushCurvedFog(0.0032, 0.142, 0.054, 0.915, 0.06, 0.995, 0.94), 0.915, 0.06, 0.995, 0.94);

    // LANTERNAS TRASEIRAS ENVOLVENTES HD 512×192 NIVELADAS À CURVATURA DO PARA-LAMA (S2-C.24: delta = 0.000 m na borda lateral sRearOpticCut!)
    const rTail = 0.072;
    const xTailStraightIn = 0.3435; // junta fina 3.5 mm!
    const xTailCornerEndMid = evalSideX(sRearOpticCut, 0.612);
    const xTailCornerC = xTailCornerEndMid - rTail;
    const zTailCornerStart = zRearPanel + 0.0045;
    const zTailCornerEnd = sToZ(sRearOpticCut); // 0.000 m exatos até o corte sRearOpticCut da lateral traseira!

    const makeWrapRearStrip = (yB: number, yT: number, radialOutRear: number, radialOutSide: number, u0: number, v0: number, u1: number, v1: number): THREE.BufferGeometry => {
      const vSegs = 4;
      const rows: Pt3[][] = [];
      for (let k = 0; k < 3; k++) {
        const tx = side * THREE.MathUtils.lerp(xTailStraightIn, xTailCornerC, k / 3);
        const pz = zTailCornerStart + hatchBow(Math.abs(tx)) + radialOutRear;
        const col: Pt3[] = [];
        for (let j = 0; j <= vSegs; j++) {
          col.push([tx, THREE.MathUtils.lerp(yB, yT, j / vSegs), pz]);
        }
        rows.push(col);
      }
      for (let k = 0; k <= 8; k++) {
        const ang = (k / 8) * (Math.PI * 0.5);
        const sinA = Math.sin(ang);
        const cosA = Math.cos(ang);
        const bowAtC = hatchBow(xTailCornerC);
        const zStartAtAng = zTailCornerStart + bowAtC * cosA;
        const pz = zStartAtAng + (zTailCornerEnd - zStartAtAng) * (1 - cosA) + cosA * radialOutRear;
        const rSide = THREE.MathUtils.lerp(radialOutRear, radialOutSide, k / 8);
        const col: Pt3[] = [];
        for (let j = 0; j <= vSegs; j++) {
          const yVal = THREE.MathUtils.lerp(yB, yT, j / vSegs);
          const xSideAtY = evalSideX(sRearOpticCut, yVal);
          const px = side * (xTailCornerC + (xSideAtY - xTailCornerC) * sinA + sinA * rSide);
          col.push([px, yVal, pz]);
        }
        rows.push(col);
      }
      const g = orientOutward(buildOrientedQuadStrip(rows, side < 0), [side * 0.35, 0, 0.94]);
      return assignStripAlongUV(g, u0, v0, u1, v1);
    };
    saiaTrimParts.push(tagSaiaTrimPart(makeWrapRearStrip(0.525, 0.700, -0.005, -0.003, 0.72, 0.1, 0.96, 0.9), coreDarkHex, 'matte'));
    rearOpticsParts.push(makeWrapRearStrip(0.526, 0.699, 0.0005, -0.0005, 0.015, 0.02, 0.975, 0.98));
    glassParts.push(makeWrapRearStrip(0.525, 0.700, 0.0018, 0.0005, 0.825, 0.04, 0.995, 0.96));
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
      if (!g.getAttribute('aBevelMask')) {
        g.setAttribute('aBevelMask', new THREE.BufferAttribute(new Float32Array(pos.count), 1));
      }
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

  // S2-C.25: Soldagem global por coordenada compartilhada (tolerância 1.5 mm) e suavização de normais alinhadas em TODA a junção Teto <-> Longarina <-> Coluna C <-> Ombro <-> Quina Traseira!
  const paintPartsProjected = projectPanelUVs(paintParts);
  const paintGeom = mergeGeometriesUint16(paintPartsProjected, false);
  {
    const pAttr = paintGeom.getAttribute('position');
    const nAttr = paintGeom.getAttribute('normal');
    const tolSq = 0.0015 * 0.0015;
    const cornerIndices: number[] = [];
    for (let i = 0; i < pAttr.count; i++) {
      const ax = Math.abs(pAttr.getX(i));
      const py = pAttr.getY(i);
      const pz = pAttr.getZ(i);
      const inRearQuarterCorner = ax >= 0.68 && py >= 0.76 && py <= 0.91 && pz >= sToZ(-1.250) - 0.02;
      const inRoofRearJoin = ax >= 0.58 && py >= 1.15 && pz >= zRoofRearOuter - 0.04;
      if (inRearQuarterCorner || inRoofRearJoin) {
        cornerIndices.push(i);
      }
    }
    const visited = new Uint8Array(cornerIndices.length);
    for (let a = 0; a < cornerIndices.length; a++) {
      if (visited[a]) continue;
      const i0 = cornerIndices[a];
      const x0 = pAttr.getX(i0), y0 = pAttr.getY(i0), z0 = pAttr.getZ(i0);
      const nx0 = nAttr.getX(i0), ny0 = nAttr.getY(i0), nz0 = nAttr.getZ(i0);
      const cluster = [i0];
      visited[a] = 1;
      let sx = x0, sy = y0, sz = z0;
      let nx = nx0, ny = ny0, nz = nz0;
      for (let b = a + 1; b < cornerIndices.length; b++) {
        if (visited[b]) continue;
        const j0 = cornerIndices[b];
        const dx = pAttr.getX(j0) - x0;
        const dy = pAttr.getY(j0) - y0;
        const dz = pAttr.getZ(j0) - z0;
        if (dx * dx + dy * dy + dz * dz <= tolSq) {
          const dotN = nx0 * nAttr.getX(j0) + ny0 * nAttr.getY(j0) + nz0 * nAttr.getZ(j0);
          if (dotN >= 0.35) {
            visited[b] = 1;
            cluster.push(j0);
            sx += pAttr.getX(j0);
            sy += pAttr.getY(j0);
            sz += pAttr.getZ(j0);
            nx += nAttr.getX(j0);
            ny += nAttr.getY(j0);
            nz += nAttr.getZ(j0);
          }
        }
      }
      if (cluster.length > 1) {
        const inv = 1 / cluster.length;
        const wx = sx * inv, wy = sy * inv, wz = sz * inv;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        const wnx = nx / nLen, wny = ny / nLen, wnz = nz / nLen;
        for (const k of cluster) {
          pAttr.setXYZ(k, wx, wy, wz);
          nAttr.setXYZ(k, wnx, wny, wnz);
        }
      }
    }
    pAttr.needsUpdate = true;
    nAttr.needsUpdate = true;
  }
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
  // S2-C.26: Elevação de fábrica "em pezinho" (+0.018 m eixo dianteiro / +0.025 m eixo traseiro, rake sutil +0.007 m)
  const stanceRakeRad = Math.atan2(STANCE_LIFT_REAR_M - STANCE_LIFT_FRONT_M, arch.zRearAxle - arch.zFrontAxle);
  const bodyLiftOriginY = STANCE_LIFT_FRONT_M - arch.zFrontAxle * Math.sin(stanceRakeRad);
  bodyGroup.position.y = bodyLiftOriginY;
  bodyGroup.rotation.x = -stanceRakeRad;
  const liftBodyAtZ = (z: number): number => bodyLiftOriginY + z * Math.sin(stanceRakeRad);
  bodyGroup.add(paintMesh, saiaTrimMesh, frontOpticsMesh, rearOpticsMesh, glassMesh);

  // ==========================================================================
  // 9. SOMBRA AO + LUZ NO ASFALTO + CONES FRESNEL + 4 RODAS LATHE FLUSH (= 12 DRAW CALLS!)
  // ==========================================================================
  const wheelsGroup = new THREE.Group();
  wheelsGroup.name = `cadWheels_${spec.id}`;

  const groundShadowGeo = new THREE.PlaneGeometry(shadowW, shadowL);
  groundShadowGeo.rotateX(-Math.PI * 0.5);
  // S2-C.25: Assenta a malha de sombra em y_world = 0.0002 m no showroom (zero corte plano na base dos pneus!)
  groundShadowGeo.translate(0, -0.0078, 0);
  const groundShadowMat = new THREE.MeshBasicMaterial({
    map: texBundle.aoGroundShadowTex,
    color: 0x000000,
    blending: THREE.NormalBlending,
    transparent: true,
    opacity: 0.88,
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

  // S2-C.06: Projeção de farol estritamente à frente do para-choque (folga >= +0.055 m -> ZERO clarão sob assoalho!)
  const groundLightFrontGeo = new THREE.PlaneGeometry(3.0, 6.0);
  groundLightFrontGeo.rotateX(-Math.PI * 0.5);
  groundLightFrontGeo.translate(0, 0.011, zFrontBmpTip - 3.105);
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
    cGeo.translate(side * 0.48, 0.50 + STANCE_LIFT_FRONT_M, zFront - 2.26);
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
  const tireMinYM = Number((arch.yHub + (wheelFrontLeftGeo.boundingBox?.min.y ?? -VISUAL_RW_M)).toFixed(5));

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
    hubGroup.position.set(wd.x, arch.yHub, wd.z);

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
    wheelFootprints.push({ x: wd.x, z: wd.z, width: VISUAL_TIRE_WIDTH_M, radius: VISUAL_RW_M });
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
    archCenterYM: Number((arch.archCenterY + (STANCE_LIFT_FRONT_M + STANCE_LIFT_REAR_M) * 0.5).toFixed(4)),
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
    rearQuarterTipS: -1.250,
    quarterMullionS: 0.470,
    interiorTriangles,
    outerOpticsLensesCount,
    hasPanelGapNormalMap: true,
    hasFlutedOpticsNormalMap: true,
    hasWheelBumpMap: true,
  };

  const zTailAnchor = zRearPanel + 0.045;
  const zExhaustAnchor = sToZ(sRearBumper) + 0.062;
  const taillightAnchors: [THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(-0.52, 0.636 + liftBodyAtZ(zTailAnchor), zTailAnchor),
    new THREE.Vector3(0.52, 0.636 + liftBodyAtZ(zTailAnchor), zTailAnchor),
  ];

  const exhaustAnchors: THREE.Vector3[] = [
    new THREE.Vector3(-0.515, 0.198 + liftBodyAtZ(zExhaustAnchor), zExhaustAnchor),
    new THREE.Vector3(-0.435, 0.198 + liftBodyAtZ(zExhaustAnchor), zExhaustAnchor),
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
    wheelRadius: VISUAL_RW_M,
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
      rearLightMat.emissive.setHex(active ? 0xffe4d6 : 0xd90b14);
    },
    setLightingState(brakeIntensity: number, isShowroom: boolean) {
      const b = THREE.MathUtils.clamp(brakeIntensity, 0, 1);
      groundLightMat.uniforms.uBrakeGlow.value = 0.22 + b * 0.43;
      groundLightMat.uniforms.uFrontGain.value = isShowroom ? 0.30 : 0.85;
      headlightConesMat.uniforms.uBeamOpacity.value = isShowroom ? 0.045 : 0.11;
      frontLightMat.emissiveIntensity = isShowroom ? 0.45 : 0.95; // S2-C.20: 0.45 refletor parabólico cromado no showroom / 0.95 pista noturna!
      rearLightMat.emissiveIntensity = isShowroom ? 0.50 : 1.05 + b * 1.40; // S2-C.11: rubi fumê profundo / 2.45 freio!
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
