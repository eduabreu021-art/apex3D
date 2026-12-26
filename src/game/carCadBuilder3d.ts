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
  band: 'silver' | 'satin' | 'matte' | 'interior'
): THREE.BufferGeometry {
  const colored = paintGeometryColor(geom, hex);
  if (band === 'silver') return setGeometryUvRect(colored, 0.04, 0.1, 0.28, 0.9);
  if (band === 'satin') return setGeometryUvRect(colored, 0.38, 0.1, 0.62, 0.9);
  if (band === 'interior') return setGeometryUvRect(colored, 0.86, 0.1, 0.98, 0.9);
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
    const frontSegs = 8;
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
  //     [u: 0.00..0.33] = Prata-Cinza Metálico Acetinado S2-C.15 (roughness 0.36, metalness 0.28, #9aa2ad)
  //     [u: 0.33..0.66] = Preto Acetinado frisos/filete/aerofólio (roughness 0.42–0.54, metalness 0.06)
  //     [u: 0.66..0.84] = Núcleo estrutural & caixas de roda (roughness 0.86, metalness 0.00)
  //     [u: 0.84..1.00] = Interior carvão ultra-fosco S2-C.09 (#090b0f, roughness 0.94, metalness 0.00, envMap ≈ 0.15)
  const [stRoughC, stRCtx] = makeCanvas(128, 16);
  const [stMetalC, stMCtx] = makeCanvas(128, 16);
  if (stRCtx && stMCtx) {
    stRCtx.fillStyle = 'rgb(92,92,92)'; // 0.360 — Prata-Cinza Metálico Acetinado autêntico GTI 93!
    stRCtx.fillRect(0, 0, 42, 16);
    stMCtx.fillStyle = 'rgb(71,71,71)'; // 0.280 — metalness 0.28 acetinado!
    stMCtx.fillRect(0, 0, 42, 16);

    stRCtx.fillStyle = 'rgb(122,122,122)'; // 0.478
    stRCtx.fillRect(42, 0, 42, 16);
    stMCtx.fillStyle = 'rgb(16,16,16)'; // 0.063
    stMCtx.fillRect(42, 0, 42, 16);

    stRCtx.fillStyle = 'rgb(219,219,219)'; // 0.859 — Núcleo estrutural escuro / caixas de roda
    stRCtx.fillRect(84, 0, 23, 16);
    stMCtx.fillStyle = 'rgb(0,0,0)';
    stMCtx.fillRect(84, 0, 23, 16);

    stRCtx.fillStyle = 'rgb(240,240,240)'; // 0.941 — Interior carvão ultra-fosco!
    stRCtx.fillRect(107, 0, 21, 16);
    stMCtx.fillStyle = 'rgb(0,0,0)';
    stMCtx.fillRect(107, 0, 21, 16);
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
  //     [u: 0.00..0.44] = Pneu borracha fosca autêntica S2-C.15 (#0d0f13, rough 0.88, metal 0.00)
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

    // 1. Pneu borracha fosca autêntica S2-C.15 (#0d0f13, rough 0.88, metal 0.0) com sulcos longitudinais/diagonais + relevo de ombro/flanco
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
    wMapCtx.strokeStyle = '#06070a';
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
    wMapCtx.strokeStyle = '#181c22';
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
    wRoughCtx.fillStyle = 'rgb(224,224,224)'; // 0.880 — pneu preto fosco profundo sem brilho!
    wRoughCtx.fillRect(0, 0, 226, 256);
    wMetalCtx.fillStyle = 'rgb(0,0,0)'; // metalness 0.0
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

    // 1. Farol principal retangular "Chinesinha" CRISTAL NEUTRO ALTO CONTRASTE HD (512×256 — S2-C.13: ZERO tom azulado/borrado!)
    const [hlC, hlCtx] = makeCanvas(512, 256);
    const [hlEmC, hlEmCtx] = makeCanvas(512, 256);
    if (hlCtx && hlEmCtx) {
      // Base refletora prata-cromo neutra de alto contraste (#525963 cantos -> #e6ebf2 centro!)
      const hlGradV = hlCtx.createLinearGradient(0, 0, 0, 256);
      hlGradV.addColorStop(0.00, '#525963');
      hlGradV.addColorStop(0.18, '#8a929c');
      hlGradV.addColorStop(0.42, '#d8dde4');
      hlGradV.addColorStop(0.50, '#e6ebf2');
      hlGradV.addColorStop(0.58, '#d8dde4');
      hlGradV.addColorStop(0.82, '#7d8590');
      hlGradV.addColorStop(1.00, '#525963');
      hlCtx.fillStyle = hlGradV;
      hlCtx.fillRect(0, 0, 512, 256);

      // Vinheta radial neutra suave nos cantos (evita escurecer as pontas no showroom!)
      const hlRad = hlCtx.createRadialGradient(256, 128, 42, 256, 128, 295);
      hlRad.addColorStop(0.00, 'rgba(255,255,255,0.42)');
      hlRad.addColorStop(0.55, 'rgba(230,235,242,0.14)');
      hlRad.addColorStop(0.84, 'rgba(72,78,86,0.22)');
      hlRad.addColorStop(1.00, 'rgba(42,46,52,0.44)');
      hlCtx.fillStyle = hlRad;
      hlCtx.fillRect(0, 0, 512, 256);

      // Estrias ópticas verticais nítidas alternadas (passo exato 6 px, alto contraste limpo!)
      for (let x = 8; x < 504; x += 6) {
        hlCtx.fillStyle = 'rgba(255,255,255,0.48)';
        hlCtx.fillRect(x, 8, 2, 240);
        hlCtx.fillStyle = 'rgba(46,50,56,0.28)';
        hlCtx.fillRect(x + 3, 8, 1.5, 240);
      }

      // Halo quente sutil + cúpula/lâmpada H4 central nítida (#fff4dc halo -> #ffffff núcleo!)
      const warmHalo = hlCtx.createRadialGradient(256, 128, 12, 256, 128, 86);
      warmHalo.addColorStop(0.00, 'rgba(255,244,220,0.72)');
      warmHalo.addColorStop(0.48, 'rgba(255,244,220,0.24)');
      warmHalo.addColorStop(1.00, 'rgba(255,244,220,0.0)');
      hlCtx.fillStyle = warmHalo;
      hlCtx.beginPath(); hlCtx.arc(256, 128, 86, 0, Math.PI * 2); hlCtx.fill();

      const domeG = hlCtx.createRadialGradient(254, 126, 3, 256, 128, 26);
      domeG.addColorStop(0.00, '#ffffff');
      domeG.addColorStop(0.50, '#f5f2eb');
      domeG.addColorStop(0.78, '#7a8088');
      domeG.addColorStop(0.94, '#383e46');
      domeG.addColorStop(1.00, 'rgba(82,89,99,0.0)');
      hlCtx.fillStyle = domeG;
      hlCtx.beginPath(); hlCtx.arc(256, 128, 26, 0, Math.PI * 2); hlCtx.fill();

      // Friso interno metálico nítido + borda externa preta precisa de 8 px (#101318)
      hlCtx.strokeStyle = 'rgba(245,247,250,0.58)';
      hlCtx.lineWidth = 1.5;
      hlCtx.strokeRect(12, 12, 488, 232);
      hlCtx.strokeStyle = '#101318';
      hlCtx.lineWidth = 8;
      hlCtx.strokeRect(4, 4, 504, 248);

      // emissiveMap branco-quente puro (#fff2d6, ZERO azul!) amplo o bastante p/ acender todo o cristal no showroom + estrias 6 px
      hlEmCtx.fillStyle = '#000000';
      hlEmCtx.fillRect(0, 0, 512, 256);
      hlEmCtx.save();
      hlEmCtx.translate(256, 128);
      hlEmCtx.scale(2.05, 1.0);
      const emCore = hlEmCtx.createRadialGradient(0, 0, 12, 0, 0, 124);
      emCore.addColorStop(0.00, '#fff6e2');
      emCore.addColorStop(0.38, '#f0dfc0');
      emCore.addColorStop(0.74, '#9a8b70');
      emCore.addColorStop(0.92, '#4a4337');
      emCore.addColorStop(1.00, '#000000');
      hlEmCtx.fillStyle = emCore;
      hlEmCtx.beginPath(); hlEmCtx.arc(0, 0, 124, 0, Math.PI * 2); hlEmCtx.fill();
      hlEmCtx.restore();
      for (let x = 8; x < 504; x += 6) {
        hlEmCtx.fillStyle = 'rgba(255,246,226,0.28)';
        hlEmCtx.fillRect(x, 10, 2, 236);
        hlEmCtx.fillStyle = 'rgba(0,0,0,0.20)';
        hlEmCtx.fillRect(x + 3, 10, 1.5, 236);
      }
      hlEmCtx.strokeStyle = '#000000';
      hlEmCtx.lineWidth = 14;
      hlEmCtx.strokeRect(0, 0, 512, 256);

      fobCtx.drawImage(hlC, 0, 0);
      fobEmCtx.drawImage(hlEmC, 0, 0);
    }
    fobRCtx.fillStyle = 'rgb(28,28,28)'; // rough ~0.11 no refletor cristalino
    fobRCtx.fillRect(4, 4, 504, 248);
    fobMCtx.fillStyle = 'rgb(108,108,108)'; // metal ~0.42: brilho cromado sem escurecer no teto escuro do showroom!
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

    // 3. Milha Redondo HD (256×256 em px 768..1024, py 0..256)
    fobCtx.fillStyle = '#0b0e12';
    fobCtx.fillRect(768, 0, 256, 256);
    const mG = fobCtx.createRadialGradient(896, 128, 8, 896, 128, 114);
    mG.addColorStop(0.0, '#f4f8fc');
    mG.addColorStop(0.45, '#d4e0ec');
    mG.addColorStop(0.80, '#6a7888');
    mG.addColorStop(1.0, '#181e28');
    fobCtx.fillStyle = mG;
    fobCtx.beginPath(); fobCtx.arc(896, 128, 114, 0, Math.PI * 2); fobCtx.fill();
    for (let x = 796; x <= 996; x += 8) {
      fobCtx.fillStyle = 'rgba(20,24,32,0.28)';
      fobCtx.fillRect(x, 26, 2, 204);
    }
    fobCtx.fillStyle = '#48525e';
    fobCtx.beginPath(); fobCtx.arc(896, 128, 16, 0, Math.PI * 2); fobCtx.fill();
    fobRCtx.fillStyle = 'rgb(32,32,32)';
    fobRCtx.fillRect(768, 0, 256, 256);
    fobMCtx.fillStyle = 'rgb(225,225,225)';
    fobMCtx.fillRect(768, 0, 256, 256);
    fobEmCtx.fillStyle = '#080a0e';
    fobEmCtx.fillRect(768, 0, 256, 256);
    const mE = fobEmCtx.createRadialGradient(896, 128, 6, 896, 128, 92);
    mE.addColorStop(0.0, '#fff0d2');
    mE.addColorStop(0.50, '#8d7955');
    mE.addColorStop(1.0, '#10141c');
    fobEmCtx.fillStyle = mE;
    fobEmCtx.beginPath(); fobEmCtx.arc(896, 128, 96, 0, Math.PI * 2); fobEmCtx.fill();

    // 4. Farol de neblina inferior retangular HD (px 0..512, py 256..512) — cristalino & brilhante!
    fobCtx.fillStyle = '#12151a';
    fobCtx.fillRect(0, 256, 512, 256);
    const fgG = fobCtx.createLinearGradient(0, 264, 0, 504);
    fgG.addColorStop(0.0, '#9aa8b8');
    fgG.addColorStop(0.5, '#f2f7fc');
    fgG.addColorStop(1.0, '#8a98a8');
    fobCtx.fillStyle = fgG;
    fobCtx.fillRect(8, 264, 496, 240);
    for (let x = 16; x < 498; x += 10) {
      fobCtx.fillStyle = 'rgba(20,26,34,0.20)';
      fobCtx.fillRect(x, 268, 2, 232);
      fobCtx.fillStyle = 'rgba(255,255,255,0.32)';
      fobCtx.fillRect(x + 4, 268, 2, 232);
    }
    fobCtx.strokeStyle = '#101318';
    fobCtx.lineWidth = 8;
    fobCtx.strokeRect(4, 260, 504, 248);
    fobRCtx.fillStyle = 'rgb(28,28,28)';
    fobRCtx.fillRect(8, 264, 496, 240);
    fobMCtx.fillStyle = 'rgb(232,232,232)';
    fobMCtx.fillRect(8, 264, 496, 240);
    fobEmCtx.fillStyle = '#0c0f14';
    fobEmCtx.fillRect(0, 256, 512, 256);
    const fgEm = fobEmCtx.createRadialGradient(256, 384, 18, 256, 384, 240);
    fgEm.addColorStop(0.0, '#fff7e0');
    fgEm.addColorStop(0.55, '#ffdca0');
    fgEm.addColorStop(1.0, '#4d3e24');
    fobEmCtx.fillStyle = fgEm;
    fobEmCtx.fillRect(16, 272, 480, 224);
    fobEmCtx.fillStyle = 'rgba(20,16,10,0.18)';
    for (let x = 16; x < 496; x += 10) fobEmCtx.fillRect(x, 272, 2, 224);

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

    // 6. Badges nítidos 256×64 (px 0..256, py 512..704, emissivo ZERO!)
    const [bRearC, bRearCtx] = makeCanvas(256, 64);
    if (bRearCtx) {
      bRearCtx.fillStyle = '#0e1116';
      bRearCtx.fillRect(0, 0, 256, 64);
      bRearCtx.strokeStyle = '#303642';
      bRearCtx.lineWidth = 3;
      bRearCtx.strokeRect(2, 2, 252, 60);
      bRearCtx.textBaseline = 'middle';
      bRearCtx.textAlign = 'left';
      bRearCtx.font = '900 italic 44px sans-serif';
      bRearCtx.fillStyle = '#edf2f7';
      bRearCtx.fillText('GT', 14, 34);
      bRearCtx.fillStyle = '#e61920';
      bRearCtx.fillText('1', 80, 34);
      bRearCtx.fillStyle = '#e61920';
      bRearCtx.fillRect(114, 14, 5, 36);
      bRearCtx.font = '800 42px monospace';
      bRearCtx.fillStyle = '#e2e8f0';
      bRearCtx.fillText('2.0', 128, 34);
      fobCtx.drawImage(bRearC, 0, 512);
    }
    const [bGlC, bGlCtx] = makeCanvas(256, 64);
    if (bGlCtx) {
      bGlCtx.fillStyle = '#0e1116';
      bGlCtx.fillRect(0, 0, 256, 64);
      bGlCtx.strokeStyle = '#303642';
      bGlCtx.lineWidth = 3;
      bGlCtx.strokeRect(2, 2, 252, 60);
      bGlCtx.textBaseline = 'middle';
      bGlCtx.textAlign = 'center';
      bGlCtx.font = '900 48px sans-serif';
      bGlCtx.fillStyle = '#f2f6fb';
      bGlCtx.fillText('GL', 128, 34);
      fobCtx.drawImage(bGlC, 0, 576);
    }
    const [bSideC, bSideCtx] = makeCanvas(256, 64);
    if (bSideCtx) {
      bSideCtx.fillStyle = '#0e1116';
      bSideCtx.fillRect(0, 0, 256, 64);
      bSideCtx.strokeStyle = '#2d333d';
      bSideCtx.lineWidth = 3;
      bSideCtx.strokeRect(2, 2, 252, 60);
      bSideCtx.textBaseline = 'middle';
      bSideCtx.textAlign = 'center';
      bSideCtx.font = '900 italic 48px sans-serif';
      bSideCtx.fillStyle = '#edf2f7';
      bSideCtx.fillText('GT', 96, 34);
      bSideCtx.fillStyle = '#e61920';
      bSideCtx.fillText('1', 168, 34);
      fobCtx.drawImage(bSideC, 0, 640);
    }
    fobRCtx.fillStyle = 'rgb(120,120,120)';
    fobRCtx.fillRect(0, 512, 256, 192);
    fobMCtx.fillStyle = 'rgb(205,205,205)';
    fobMCtx.fillRect(0, 512, 256, 192);
    fobEmCtx.fillStyle = '#000000';
    fobEmCtx.fillRect(0, 512, 256, 192);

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
    // Borda perimetral limpa fina (4 px)
    rCtx.strokeStyle = '#0b0d11';
    rCtx.lineWidth = 6;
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
    rEmCtx.lineWidth = 10;
    rEmCtx.strokeRect(5, 93, 502, 94);
  }
  const rearOpticsMap = new THREE.CanvasTexture(rOptC);
  rearOpticsMap.colorSpace = THREE.SRGBColorSpace;
  rearOpticsMap.anisotropy = aniso;
  const rearOpticsEmissiveMap = new THREE.CanvasTexture(rEmC);
  rearOpticsEmissiveMap.colorSpace = THREE.SRGBColorSpace;
  rearOpticsEmissiveMap.anisotropy = aniso;

  // --- D. Atlas Único 1024×256: Vidros Fumê + Vigia Traseiro HD 512×256 c/ Serpentina Térmica + Lente Cristal!
  //     [u: 0.00..0.16] (px 0..164)   Laterais fumê (#03060c, alpha 1.0 -> opacity 0.66)
  //     [u: 0.16..0.32] (px 164..328) Para-brisa fumê (#03060c, alpha 0.818 -> opacity 0.54)
  //     [u: 0.32..0.82] (px 328..840) Vigia traseiro 512×256 c/ 11 filetes cobre-âmbar + 2 barras coletoras + black frit!
  //     [u: 0.82..1.00] (px 840..1024) Vidro óptico cristal estriado (emissive 0, opacity 0.28 via shader)
  const [glC, glCtx] = makeCanvas(1024, 256);
  if (glCtx) {
    glCtx.clearRect(0, 0, 1024, 256);
    // Faixa 1: Laterais fumê escuro
    glCtx.fillStyle = 'rgba(3, 6, 12, 1.0)';
    glCtx.fillRect(0, 0, 164, 256);
    // Faixa 2: Para-brisa fumê
    glCtx.fillStyle = 'rgba(3, 6, 12, 0.818)';
    glCtx.fillRect(164, 0, 164, 256);
    // Faixa 3: Vigia traseiro dedicado 512×256 com SERPENTINA DO DESEMBAÇADOR TÉRMICO!
    glCtx.fillStyle = 'rgba(3, 6, 12, 1.0)';
    glCtx.fillRect(328, 0, 512, 256);
    // Borda preta serigrafada discreta (black frit)
    glCtx.strokeStyle = 'rgba(4, 6, 10, 0.96)';
    glCtx.lineWidth = 10;
    glCtx.strokeRect(333, 5, 502, 246);
    // 2 barrinhas coletoras verticais finas (2 px em u = 0.07 e u = 0.93)
    const busL = 328 + Math.round(512 * 0.07);
    const busR = 328 + Math.round(512 * 0.93);
    const defY0 = Math.round(256 * 0.16);
    const defY1 = Math.round(256 * 0.86);
    glCtx.fillStyle = 'rgba(170, 96, 48, 0.48)';
    glCtx.fillRect(busL - 1, defY0, 2, defY1 - defY0 + 1);
    glCtx.fillRect(busR - 1, defY0, 2, defY1 - defY0 + 1);
    // 11 filetes horizontais ultrafinos paralelos (1 px, 16% -> 86%) cobre-âmbar autêntico!
    for (let i = 0; i < 11; i++) {
      const ly = Math.round(defY0 + (i / 10) * (defY1 - defY0));
      glCtx.fillStyle = 'rgba(176, 100, 50, 0.48)';
      glCtx.fillRect(busL, ly, busR - busL, 1);
    }
    // Faixa 4: Vidro Óptico Cristal Estriado (#eef5ff -> opacity 0.28 via shader!)
    const crG = glCtx.createLinearGradient(840, 0, 1024, 256);
    crG.addColorStop(0.0, 'rgba(238, 245, 255, 1.0)');
    crG.addColorStop(0.5, 'rgba(248, 252, 255, 1.0)');
    crG.addColorStop(1.0, 'rgba(220, 236, 252, 1.0)');
    glCtx.fillStyle = crG;
    glCtx.fillRect(840, 0, 184, 256);
    glCtx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    glCtx.lineWidth = 1;
    for (let x = 842; x < 1024; x += 5) {
      glCtx.beginPath(); glCtx.moveTo(x, 0); glCtx.lineTo(x, 256); glCtx.stroke();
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
      aoCtx.scale(0.70, 1.32);
      const wg = aoCtx.createRadialGradient(0, 0, 4, 0, 0, 34);
      wg.addColorStop(0.0, 'rgba(0, 1, 3, 0.96)');
      wg.addColorStop(0.58, 'rgba(1, 2, 4, 0.72)');
      wg.addColorStop(1.0, 'rgba(2, 4, 8, 0.0)');
      aoCtx.fillStyle = wg;
      aoCtx.beginPath();
      aoCtx.arc(0, 0, 34, 0, Math.PI * 2);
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
        `${SPECULAR_AA_GLSL}\n#include <lights_physical_fragment>`
      )
      .replace(
        '#include <opaque_fragment>',
        `float glassIsLens = step(0.82, vGlassUv.x);
        float glassNdv = clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);
        float glassFresnel = pow(1.0 - glassNdv, 3.0);
        float crystalFresnel = pow(1.0 - glassNdv, 2.2);
        // Cabine fumê escura limpa (#03060c) vs. lente de cristal nítido S2-C.15 (opacity 0.16, zero leitoso!)
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.98, 0.98, 0.99), glassIsLens * 0.90);
        float cabinAlpha = clamp(mix(diffuseColor.a, 0.84, glassFresnel), 0.54, 0.86);
        float lensAlpha = clamp(mix(0.16, 0.44, crystalFresnel), 0.14, 0.48);
        diffuseColor.a = mix(cabinAlpha, lensAlpha, glassIsLens);
        // Realce nítido nos 11 filetes cobre-âmbar da serpentina térmica + vigia escuro espelhado (Fresnel 0.09!)
        vec3 defrosterTint = max(diffuseColor.rgb - vec3(0.015, 0.020, 0.028), vec3(0.0));
        outgoingLight += defrosterTint * 0.34 * (1.0 - glassIsLens);
        outgoingLight += vec3(0.50, 0.65, 0.85) * glassFresnel * (1.0 - glassIsLens) * 0.09;
        // Brilho Fresnel neutro limpo nas bordas do vidro cristal (sem véu azulado!)
        outgoingLight += vec3(0.96, 0.96, 0.98) * crystalFresnel * glassIsLens * 0.20;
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
  dampUltraMatteInterior = false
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
          ${
            dampUltraMatteInterior
              ? `{
            float cadIsInterior = step(0.84, vCadFlakeUv.x);
            reflectedLight.indirectDiffuse *= mix(1.0, 0.15, cadIsInterior);
            reflectedLight.indirectSpecular *= mix(1.0, 0.08, cadIsInterior);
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

  // 1. Pneu LatheGeometry 32 segs (múltiplo de 4 -> vértice crava EXATO em y = -Rw => yTireMin === 0.00000 m!)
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
  const tireGeo = new THREE.LatheGeometry(tireProfile, 32);
  tireGeo.rotateZ(-Math.PI * 0.5); // eixo de rotação = X
  parts.push(setGeometryUvRect(tireGeo, 0.02, 0.02, 0.42, 0.98));

  // 2. Tala externa polida cromada BBS SUPER FUNDA (depth = 0.072 m — 32 segs perfeitamente redonda!)
  const outerRimX = halfW * 0.94;
  const dishX = outerRimX - 0.072; // 72 mm de tala polida profunda esportiva!
  const lipProfile: THREE.Vector2[] = [
    new THREE.Vector2(rRim * 1.012, outerRimX),
    new THREE.Vector2(rRim * 0.968, outerRimX + 0.006),
    new THREE.Vector2(rRim * 0.936, outerRimX - 0.015),
    new THREE.Vector2(rRim * 0.892, dishX + 0.022),
    new THREE.Vector2(rRim * 0.852, dishX),
  ];
  const lipGeo = new THREE.LatheGeometry(lipProfile, 32);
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

  // Paleta S2-C.15: Vermelho Colorado dielétrico clearcoat + Prata Metálico GTI 93 (#9aa2ad) + Núcleo #07090d
  const coreDarkHex = 0x07090d;     // Núcleo estrutural recuado -16 mm atrás das fendas de 7 mm
  const skirtTitanHex = 0x9aa2ad;   // S2-C.15: Prata-Cinza Metálico Acetinado autêntico GTI 93 (roughness 0.36, metalness 0.28)
  const beltMoldingHex = 0x14171c;  // Borrachão/friso preto fosco contínuo
  const gtiPinstripeHex = 0xc82026; // Filete vermelho GTI em relevo (0.010 m)
  const windowTrimHex = 0x111419;   // Molduras pretas das janelas em buildSweptStrip
  const wingHex = 0x15181e;         // Aerofólio com perfil de asa real
  const wheelWellHex = 0x06080b;    // Caixas de roda internas 100% fechadas

  const arch = computeArchEnvelope(spec);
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
  const sFrontBumper = sNose + 0.018; // S2-C.15: prateleira enxuta de +1.8 cm à frente da faixa vermelha (sem queixo!)
  const FASCIA_TILT_RAD = THREE.MathUtils.degToRad(8.0); // S2-C.15: faceamento contínuo 8.0° para trás!
  const FASCIA_TILT_TAN = Math.tan(FASCIA_TILT_RAD);
  const Y_FASCIA_BASE = 0.395; // S2-C.15: topo do para-choque baixado para devolver +6.0 cm de lataria (Y_KIT_TOP = 0.395 m!)
  const sHoodFront = sNose - (0.643 - Y_FASCIA_BASE) * FASCIA_TILT_TAN; // centro x = 0 (1.8451 m)
  const sHoodRear = 0.7585;           // S2-C.12: fenda física fina de 3.5 mm antes da churrasqueira (0.755)!
  const sCowl = 0.755;
  const sFenderRear = 0.734;          // S2-C.12: fenda física fina de 4.0 mm antes da porta (0.730)!
  const sDoorFront = 0.730;
  const sDoorRear = -0.450;           // S2-C.08: Coluna B -0.20 m -> porta 1.180 m (59.2% do vidro lateral!)
  const sQuarterStart = -0.454;       // S2-C.12: fenda física fina de 4.0 mm atrás da porta (-0.450)!
  const sQuarterEnd = -1.7765;        // S2-C.12: fenda física fina de 3.5 mm antes da tampa (-1.780)!
  const sRoofFront = 0.320;
  const sRoofMid = -0.310;            // S2-C.15: ponto médio do teto encurtado (-14 cm)!
  const sRoofRear = -0.940;           // S2-C.15: teto encurtado -14 cm para a frente (1.260 m total, vigia ~53°)!
  const sRearPanel = -1.780;
  const sHatchGlassEnd = sRearPanel;  // S2-C.13: deckLip = 0.000 m — ZERO prateleira vermelha abaixo do aerofólio!
  const sRearBumper = sRearPanel - 0.026; // S2-C.12: +2.6 cm exatos atrás de sRearPanel!

  const yMoldingBot = 0.378; // S2-C.15: rebaixado acompanhando o body kit
  const yMoldingTop = 0.408; // S2-C.15: rebaixado acompanhando o body kit
  const yNoseTop = 0.662;    // S2-C.14: capô em cunha reta casando com topo dos faróis (0.643 m + 3.5 mm folga)!
  const zNose = sToZ(sNose);

  // S2-C.15: Curvatura contínua frontal em planta evalFrontArcS(x) — ds(x) = -0.052 * (x/halfW)^2
  const evalFrontArcS = (x: number): number => {
    const u = THREE.MathUtils.clamp(Math.abs(x) / halfWDoor, 0, 1);
    return sNose - 0.052 * (u * u);
  };
  const evalFrontFasciaZ = (x: number, y: number): number => {
    const sArc = evalFrontArcS(x);
    return sToZ(sArc) + (y - Y_FASCIA_BASE) * FASCIA_TILT_TAN;
  };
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

  // Constantes globais do Body Kit S2-C.15 (Y_KIT_TOP = 0.395 m, Y_PINSTRIPE = 0.382 m — 0.0 mm de degrau em 360°!)
  const HALF_W_KIT = 0.862;
  const Y_KIT_TOP = 0.395;
  const Y_PINSTRIPE = 0.382;

  // Função ÚNICA analítica de superfície lateral C1 (para-lama, porta, lateral traseira e base da Coluna C!)
  const evalBodySideSurface = (s: number, y: number, side: -1 | 1): BeveledPatchEval => {
    const epsS = 0.012, epsY = 0.012;
    const x0 = evalSideX(s, y);
    const dxds = (evalSideX(s + epsS, y) - evalSideX(s - epsS, y)) / (2 * epsS);
    const dxdy = (evalSideX(s, y + epsY) - evalSideX(s, y - epsY)) / (2 * epsY);
    const z0 = sToZ(s);
    // Outward normal para AMBOS os lados (side = ±1): dP/ds=(side*dxds,0,-1), dP/dy=(side*dxdy,1,0) => (side, -dxdy, dxds)
    const n = new THREE.Vector3(side, -dxdy, dxds).normalize();
    return { pos: new THREE.Vector3(side * x0, y, z0), normal: n };
  };
  const evalSideSurface = evalBodySideSurface;

  // S2-C.15: Perfil longitudinal em arco ÚNICO compartilhado entre capô (x = ±0.686 m) e para-lamas (x = ±0.690 m)!
  //          Cunha linear firme de 0.840 m (sCowl) até 0.665 m (sFront - 0.060 m), encerrando em
  //          chanfro circular r = 2.2 cm (3 segs) -> y = 0.643 m (alinhamento EXATO com topo dos faróis, zero pontinha vermelha!).
  const HOOD_HALF_W = 0.686;
  const FENDER_INNER_X = 0.690; // 4.0 mm de fenda limpa até HOOD_HALF_W (0.0 mm de degrau vertical!)
  const evalHoodFrontS = (x: number): number => {
    return evalFrontArcS(x) - (0.643 - Y_FASCIA_BASE) * FASCIA_TILT_TAN;
  };
  const evalHoodTopY = (s: number, sFrontAtX = sHoodFront): number => {
    const sDropStart = sFrontAtX - 0.060;
    if (s <= sDropStart) {
      const t = THREE.MathUtils.clamp((s - sCowl) / Math.max(0.05, sDropStart - sCowl), 0, 1);
      return THREE.MathUtils.lerp(0.840, 0.665, t);
    }
    const u = THREE.MathUtils.clamp((s - sDropStart) / 0.060, 0, 1);
    const drop = 1.0 - Math.sqrt(Math.max(0, 1.0 - u * u)); // arco suave 3 segs r = 2.2 cm!
    return 0.665 - drop * 0.022; // y at front = 0.643 m!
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

  // Capô em cunha com arco frontal contínuo S2-C.15: bordas ±0.686 m travadas em evalHoodFrontS(x) e evalHoodTopY(s)!
  const evalHoodSurface = (u: number, v: number): BeveledPatchEval => {
    const calc = (uu: number, vv: number): THREE.Vector3 => {
      const x = THREE.MathUtils.lerp(-HOOD_HALF_W, HOOD_HALF_W, uu);
      const sFrontAtX = evalHoodFrontS(x);
      const s = THREE.MathUtils.lerp(sHoodRear, sFrontAtX, vv);
      const ax = Math.abs(x);
      let y = evalHoodTopY(s, sFrontAtX);
      // Coroamento transversal suave (+1.2 cm no centro x = 0, zerando nas bordas e na testa dianteira!)
      const noseCrownFade = 1.0 - smoothstep(0.80, 1.0, vv);
      y += (1 - Math.pow(ax / HOOD_HALF_W, 2)) * 0.012 * noseCrownFade;
      // 2 vincos longitudinais limpos em x = ±0.42 m (+1.6 cm, aresta chanfrada 3.2 cm, morrendo a 5 cm da frente!)
      const ridgeDist = Math.abs(ax - 0.42);
      const ridgeProf = 1.0 - smoothstep(0.016, 0.036, ridgeDist);
      const fadeEnd = 1.0 - 0.050 / Math.max(0.1, sFrontAtX - sHoodRear);
      const ridgeMask = ridgeProf * smoothstep(0.03, 0.11, vv) * smoothstep(1.0, fadeEnd - 0.07, vv);
      y += ridgeMask * 0.016;
      return new THREE.Vector3(x, y, sToZ(s));
    };
    const p = calc(u, v);
    const e = 0.004;
    const pu = calc(Math.min(1, u + e), v).sub(calc(Math.max(0, u - e), v));
    const pv = calc(u, Math.min(1, v + e)).sub(calc(u, Math.max(0, v - e)));
    const n = new THREE.Vector3().crossVectors(pv, pu).normalize();
    if (n.y < 0) n.negate();
    return { pos: p, normal: n };
  };

  // Teto com dupla curvatura sutil (+2.5 cm transversal, +0.3 cm longitudinal <= 4 mm!)
  // Âncoras compartilhadas exatas com P1 (±0.705, 1.210, sRoofFront) e P2 (±0.700, 1.207, sRoofRear)
  const evalRoofSurface = (u: number, v: number): BeveledPatchEval => {
    const calc = (uu: number, vv: number): THREE.Vector3 => {
      const s = THREE.MathUtils.lerp(sRoofFront, sRoofRear, vv);
      const tX = uu * 2 - 1;
      const halfW = THREE.MathUtils.lerp(0.705, 0.700, vv);
      const x = tX * halfW;
      const crownX = (1 - tX * tX) * 0.025;
      const crownZ = Math.sin(vv * Math.PI) * 0.003;
      const yBase = THREE.MathUtils.lerp(1.210, 1.207, vv);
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
      roughness: 1.0, // [0.36..0.86] >= 0.092
      metalness: 1.0, // [0.00..0.28] Prata-Cinza Metálico Acetinado S2-C.15!
      envMapIntensity: 1.25,
      side: THREE.FrontSide,
    }),
    'cad_car_saia_trim_gti93_s2c15',
    0.24,
    0.28,
    0.12,
    0.04,
    false,
    true
  );

  // Vidros fumê espelhados (0x020408, opacity 0.68, Fresnel 0.09) + Lentes cristal neutro (normalScale 0.85/0.15, envMap 2.8)!
  const glassMaterial = applyGlassSpecularAA(
    new THREE.MeshPhysicalMaterial({
      map: texBundle.glassLensTex,
      normalMap: texBundle.opticsFlutedNormalMap,
      normalScale: new THREE.Vector2(0.85, 0.15),
      color: 0x020408,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      roughness: 0.092,
      metalness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.095,
      envMapIntensity: 2.8,
      side: THREE.FrontSide,
    }),
    'car-glass-crystal-v7'
  );

  const frontLightMat = new THREE.MeshStandardMaterial({
    map: texBundle.frontOpticsBadgesMap,
    emissiveMap: texBundle.frontOpticsBadgesEmissiveMap,
    roughnessMap: texBundle.frontOpticsBadgesRoughMap,
    metalnessMap: texBundle.frontOpticsBadgesMetalMap,
    color: 0xffffff,
    emissive: 0xfff2d6,
    emissiveIntensity: 1.20, // S2-C.13: 0.55 showroom / 1.20 pista via setLightingState!
    roughness: 1.0, // [0.12..0.92] >= 0.092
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
      bumpScale: 0.006,
      color: 0xffffff,
      roughness: 1.0, // [0.14..0.88] >= 0.092
      metalness: 1.0,
      envMapIntensity: 0.22, // S2-C.15: pneu preto fosco profundo sem halo esbranquiçado!
      side: THREE.FrontSide,
    }),
    'cad_car_wheel_bbs14_s2c15',
    0.10,
    0.12,
    0.08,
    0.10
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
  // Batentes internos escuros atrás das fendas das portas / saia inferior (-16 mm) até sillY = 0.135 m,
  // interrompidos antes da caixa de roda traseira para jamais cobrir os raios BBS das rodas traseiras!
  const zBackRearArchFront = sToZ(sRearAxle + arch.archRadiusM + 0.02);
  const zBackRearArchRear = sToZ(sRearAxle - arch.archRadiusM - 0.02);
  const zBackQuarterEnd = sToZ(sQuarterEnd + 0.05);
  const yAboveRearArch = arch.archCenterY + arch.archRadiusM + 0.03;
  for (const side of [-1, 1] as const) {
    const xC = side * (halfWDoor - 0.045);
    const xMin = Math.min(xC - side * 0.04, xC + side * 0.014);
    const xMax = Math.max(xC - side * 0.04, xC + side * 0.014);
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(xMin, xMax, sillY, 0.835, sToZ(sFenderRear + 0.06), zBackRearArchFront, 0.008),
        coreDarkHex,
        'matte'
      ),
      tagSaiaTrimPart(
        buildChamferedPrismBounds(xMin, xMax, yAboveRearArch, 0.835, zBackRearArchFront, zBackQuarterEnd, 0.008),
        coreDarkHex,
        'matte'
      ),
      tagSaiaTrimPart(
        buildChamferedPrismBounds(xMin, xMax, 0.44, yAboveRearArch + 0.02, zBackRearArchRear, zBackQuarterEnd, 0.008),
        coreDarkHex,
        'matte'
      )
    );
  }
  // Cofre escuro atrás das fendas do capô + churrasqueira dianteira (rebaixado para y <= 0.620 m sob o capô em cunha!)
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.70, 0.70, 0.45, 0.620, zNose + 0.075, zCowl + 0.03, 0.016),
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
      const segs = 24;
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
      const capGeo = new THREE.CircleGeometry(rTub, 24, 0, Math.PI);
      capGeo.rotateY(side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
      capGeo.translate(side * arch.xWellInner, arch.archCenterY, zAxle);
      saiaTrimParts.push(tagSaiaTrimPart(capGeo, wheelWellHex, 'matte'));
    }
  }

  // ==========================================================================
  // 7B. PAINÉIS INDEPENDENTES DE CHAPA (buildBeveledPatch + buildSweptStrip + buildRecessedCavity)
  // ==========================================================================
  // 1. CAPÔ INDEPENDENTE (S2-C.11: 16×12 segs + chanfro suave 2 segmentos, fenda física 3.5 mm!)
  paintParts.push(
    buildBeveledPatch(16, 12, evalHoodSurface, {
      bevelRadius: 0.004,
      returnDepth: 0.008,
      bevelEdges: { u0: true, u1: true, v0: true, v1: true },
      outwardRef: [0, 1, 0],
    })
  );

  // Churrasqueira / grelha de ventilação do para-brisa com aletas finas (S2-C.09)
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.72, 0.72, 0.822, 0.842, sToZ(sHoodRear + 0.005), sToZ(sCowl - 0.06), 0.005),
      coreDarkHex,
      'matte'
    )
  );
  for (const cx of [-0.42, -0.14, 0.14, 0.42]) {
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(cx - 0.10, cx + 0.10, 0.840, 0.845, sToZ(sHoodRear + 0.002), sToZ(sCowl - 0.014), 0.001),
        0x181c22,
        'satin'
      )
    );
  }

  // 2. TETO INDEPENDENTE (S2-C.11: 14×10 segs + chanfro suave 2 segmentos!)
  paintParts.push(
    buildBeveledPatch(14, 10, evalRoofSurface, {
      bevelRadius: 0.005,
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

  // S2-C.15: Moldura de arco de roda 24 SEGMENTOS ultra-suaves (arcos superiores em Vermelho Colorado!)
  const addSweptWheelFlare = (zAxle: number, side: -1 | 1) => {
    const rArch = arch.archRadiusM; // 0.335 m
    const trimWidth = 0.026;        // S2-C.15: moldura limpa de 2.6 cm na cor da carroceria!
    // Perfil transversal chanfrado suave (3 segmentos na coroa externa!)
    const profTrimRed: Pt2[] = [
      [-0.016, -0.002],
      [0.006, -0.001],
      [0.012, 0.004],
      [0.015, trimWidth * 0.42],
      [0.012, trimWidth * 0.72],
      [0.006, trimWidth * 0.94],
      [-0.002, trimWidth + 0.002],
      [-0.016, trimWidth + 0.003],
    ];
    const profTrimSilver: Pt2[] = [
      [-0.018, -0.004],
      [0.010, -0.002],
      [0.020, 0.008],
      [0.022, 0.038 * 0.42],
      [0.019, 0.038 * 0.72],
      [0.010, 0.038 * 0.94],
      [-0.002, 0.038 + 0.002],
      [-0.018, 0.038 + 0.003],
    ];
    const archPts: THREE.Vector3[] = [];
    const segs = 24;
    for (let k = 0; k <= segs; k++) {
      const ang = THREE.MathUtils.lerp(-0.22, Math.PI + 0.22, k / segs);
      const zP = zAxle - Math.cos(ang) * rArch;
      const yMinArch = zAxle === arch.zFrontAxle ? 0.145 : 0.175;
      const yP = Math.max(yMinArch + 0.012, arch.archCenterY + Math.sin(ang) * rArch);
      const sP = arch.zMidWB - zP;
      const xBase = yP > yMoldingTop ? evalSideX(sP, yP) - 0.002 : HALF_W_KIT - 0.022;
      const xTargetOut = Math.min(HALF_W_KIT, xBase + 0.022);
      archPts.push(new THREE.Vector3(side * (xTargetOut - 0.022), yP, zP));
    }

    // Separa arco superior (y >= Y_KIT_TOP = 0.395 m) em Vermelho Colorado vs. extensões inferiores na saia prata (#9aa2ad)
    const upperPts: THREE.Vector3[] = [];
    const lowerFrontPts: THREE.Vector3[] = [];
    const lowerRearPts: THREE.Vector3[] = [];
    for (let k = 0; k <= segs; k++) {
      const pt = archPts[k];
      if (pt.y >= Y_KIT_TOP - 0.006) {
        upperPts.push(pt);
      } else if (pt.z < zAxle) {
        lowerFrontPts.push(pt);
      } else {
        lowerRearPts.push(pt);
      }
    }
    if (upperPts.length >= 2) {
      if (lowerFrontPts.length > 0) lowerFrontPts.push(upperPts[0]);
      if (lowerRearPts.length > 0) lowerRearPts.unshift(upperPts[upperPts.length - 1]);
      paintParts.push(
        buildSweptStrip(side > 0 ? [...upperPts].reverse() : upperPts, profTrimRed, {
          upHint: [0, 1, 0],
          capEnds: true,
        })
      );
    }
    if (lowerFrontPts.length >= 2) {
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildSweptStrip(side > 0 ? [...lowerFrontPts].reverse() : lowerFrontPts, profTrimSilver, {
            upHint: [0, 1, 0],
            capEnds: true,
          }),
          skirtTitanHex,
          'silver'
        )
      );
    }
    if (lowerRearPts.length >= 2) {
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildSweptStrip(side > 0 ? [...lowerRearPts].reverse() : lowerRearPts, profTrimSilver, {
            upHint: [0, 1, 0],
            capEnds: true,
          }),
          skirtTitanHex,
          'silver'
        )
      );
    }

    // Pinça de freio esportiva vermelha fixa atrás dos raios dianteiros (0 draw call extra!)
    if (zAxle === arch.zFrontAxle) {
      const calX = side * (VISUAL_TRACK_FRONT_M * 0.5 + 0.018);
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildChamferedPrismBounds(
            Math.min(calX - side * 0.020, calX + side * 0.020),
            Math.max(calX - side * 0.020, calX + side * 0.020),
            VISUAL_RW_M - 0.056,
            VISUAL_RW_M + 0.056,
            zAxle + 0.105,
            zAxle + 0.162,
            0.007
          ),
          gtiPinstripeHex,
          'satin'
        )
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
        const belt = evalBeltY(s);
        const yTop = zAxle === arch.zFrontAxle && s > sHoodRear
          ? evalHoodTopY(s)
          : belt;
        const yBot = evalArchCutoutY(z, arch, yMoldingTop);
        const y = THREE.MathUtils.lerp(Math.min(yBot, yTop - 0.055), yTop, v);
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

  // S2-C.08: Cortes físicos reais nos 4 cantos (pisca âmbar 9.5 cm, lanterna traseira 9.0 cm!)
  const sFenderOpticCut = sNose - 0.075; // 1.805 m — S2-C.09: pisca âmbar enxugado dobrando 7.5 cm pela lateral!
  // Referencial dextrogiro validado: F = (0,0,-1) [sToZ(s)=zMidWB-s], U = (0,1,0) => R = normalize(F × U) = (+1,0,0)!
  const rightSign: -1 | 1 = 1;
  const sRearOpticCut = sRearPanel + 0.090; // -1.690 m — lateral traseira abre vão real para a lanterna curva!

  // 3. LATERAIS: PARA-LAMAS, PORTAS, MAÇANETAS, RETROVISORES, TAMPA DE COMBUSTÍVEL, SAIA "SAIA E BLUSA"
  for (const side of [-1, 1] as const) {
    // Para-lama dianteiro principal (S2-C.11: 18×8 segs sobre recorte circular 24-seg!)
    const xCutF = evalSideX(sFenderOpticCut, 0.564);
    addFenderPatchOverArch(sFenderOpticCut, sFenderRear, arch.zFrontAxle, side, 18, 8);
    // Aba inferior sob o pisca âmbar (y ∈ [Y_KIT_TOP = 0.395 m, 0.460 m])
    paintParts.push(
      buildBeveledPatch(
        4,
        2,
        (u, v) => {
          const sFrontCut = evalFrontArcS(side * xCutF) - 0.006;
          const s = THREE.MathUtils.lerp(sFrontCut, sFenderOpticCut, u);
          const y = THREE.MathUtils.lerp(Y_KIT_TOP, 0.460, v);
          return evalSideSurface(s, y, side);
        },
        {
          bevelRadius: 0.003,
          returnDepth: 0.010,
          bevelEdges: { u0: true, u1: true, v0: false, v1: true },
          outwardRef: [side, 0, 0],
        }
      )
    );
    // Aba superior ("sobrancelha") fina acima do pisca âmbar travada em evalHoodTopY(s) (0.0 mm de degrau!)
    paintParts.push(
      buildBeveledPatch(
        4,
        2,
        (u, v) => {
          const sFrontInner = evalHoodFrontS(side * xCutF);
          const s = THREE.MathUtils.lerp(sFrontInner, sFenderOpticCut, u);
          const yTop = evalHoodTopY(s, sFrontInner);
          const y = THREE.MathUtils.lerp(0.643, Math.max(0.643, yTop), v);
          return evalSideSurface(s, y, side);
        },
        {
          bevelRadius: 0.002,
          returnDepth: 0.006,
          bevelEdges: { u0: true, u1: true, v0: false, v1: true },
          outwardRef: [side, 0.2, 0],
        }
      )
    );
    // Batente escuro recuado (-10 mm) na parede de corte do para-lama dianteiro em s = sFenderOpticCut
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xCutF - 0.028), side * (xCutF - 0.008)),
          Math.max(side * (xCutF - 0.028), side * (xCutF - 0.008)),
          0.460,
          0.645,
          sToZ(sFenderOpticCut) - 0.004,
          sToZ(sFenderOpticCut) + 0.004,
          0.001
        ),
        coreDarkHex,
        'matte'
      )
    );
    // Faixa superior do para-lama dianteiro travada EXATAMENTE em evalHoodFrontS(x) e evalHoodTopY(s) (zero pontinha vermelha!)
    paintParts.push(
      buildBeveledPatch(
        14,
        2,
        (u, v) => {
          const xInner = FENDER_INNER_X; // 0.690 m (4.0 mm exatos da borda do capô 0.686 m!)
          const sFrontX = evalHoodFrontS(side * xInner);
          const s = THREE.MathUtils.lerp(sFrontX, sCowl, u);
          const yHoodEdge = evalHoodTopY(s, sFrontX);
          const xOuter = evalSideX(s, yHoodEdge);
          const x = THREE.MathUtils.lerp(xInner, xOuter, v);
          return {
            pos: new THREE.Vector3(side * x, yHoodEdge, sToZ(s)),
            normal: new THREE.Vector3(side * 0.16, 0.987, 0).normalize(),
          };
        },
        {
          bevelRadius: 0.002,
          returnDepth: 0.006,
          bevelEdges: { u0: true, u1: true, v0: true, v1: false },
          outwardRef: [0, 1, 0],
        }
      )
    );

    // Porta independente (S2-C.11: 14×8 segs, normais C1 de evalBodySideSurface, fenda física REAL de 4.0 mm!)
    paintParts.push(
      buildBeveledPatch(
        14,
        8,
        (u, v) => {
          const s = THREE.MathUtils.lerp(sDoorFront, sDoorRear, u);
          const y = THREE.MathUtils.lerp(yMoldingTop, evalBeltY(s), v);
          return evalBodySideSurface(s, y, side);
        },
        {
          bevelRadius: 0.003,
          returnDepth: 0.007,
          bevelEdges: { u0: true, u1: true, v0: true, v1: true },
          outwardRef: [side, 0, 0],
        }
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

    // Retrovisor aerodinâmico em cunha S2-C.12: base triangular estritamente DENTRO do triângulo inferior do quebra-vento!
    const xMirBase = evalSideX(0.67, 0.848);
    const triBaseShape = new THREE.Shape();
    triBaseShape.moveTo(-sToZ(0.708), 0.844);
    triBaseShape.lineTo(-sToZ(0.618), 0.844);
    triBaseShape.lineTo(-sToZ(0.692), 0.934);
    triBaseShape.closePath();
    const triBaseGeo = new THREE.ExtrudeGeometry(triBaseShape, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.002, bevelSegments: 1 });
    triBaseGeo.rotateY(Math.PI * 0.5);
    triBaseGeo.translate(side > 0 ? xMirBase - 0.024 : -xMirBase + 0.002, 0, 0);
    saiaTrimParts.push(tagSaiaTrimPart(triBaseGeo, windowTrimHex, 'satin'));

    const zMir = sToZ(0.655);
    const mirRows: Pt3[][] = [];
    const mirSegs = 6;
    const mirSpan = 0.140;
    const sweepTotal = mirSpan * Math.tan(THREE.MathUtils.degToRad(24)); // 24° exatos em planta!
    for (let k = 0; k <= mirSegs; k++) {
      const t = k / mirSegs;
      const mx = side * (xMirBase - 0.006 + t * mirSpan);
      const hHalf = THREE.MathUtils.lerp(0.039, 0.029, t); // 7.8 cm base -> 5.8 cm ponta!
      const yMid = 0.896 + t * 0.006;
      const zSweep = t * sweepTotal;
      const zLead = zMir - 0.052 + zSweep;
      const zTrail = zMir + 0.034 + zSweep * 0.76;
      // Borda dianteira arredondada (r = 1.6 cm)
      mirRows.push([
        [mx, yMid - hHalf, zTrail],
        [mx, yMid - hHalf * 0.84, zLead + 0.016],
        [mx, yMid - hHalf * 0.25, zLead],
        [mx, yMid + hHalf * 0.25, zLead],
        [mx, yMid + hHalf * 0.84, zLead + 0.016],
        [mx, yMid + hHalf, zTrail],
        [mx, yMid - hHalf, zTrail],
      ]);
    }
    paintParts.push(buildClosedTubeFromRings(mirRows, true));
    // Face traseira espelhada escura embutida na carcaça
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xMirBase + 0.028), side * (xMirBase + 0.128)),
          Math.max(side * (xMirBase + 0.028), side * (xMirBase + 0.128)),
          0.869,
          0.921,
          zMir + 0.049 + sweepTotal * 0.42,
          zMir + 0.055 + sweepTotal * 0.42,
          0.002
        ),
        0x222933,
        'silver'
      )
    );
    // S2-C.08: REMOVIDAS tiras pretas coplanares das juntas verticais das portas (fim do "zíper" pontilhado!).
    // A leitura das fendas vem 100% da separação física de 7 mm entre os chanfros sobre o núcleo recuado (-16 mm)!

    // Lateral traseira principal (S2-C.11: 18×8 segs sobre recorte circular + vão físico real para a lanterna curva!)
    addFenderPatchOverArch(sQuarterStart, sRearOpticCut, arch.zRearAxle, side, 18, 8);
    // Aba inferior traseira sob a lanterna envolvente (y ∈ [yMoldingTop, 0.525 m])
    paintParts.push(
      buildBeveledPatch(
        4,
        2,
        (u, v) => {
          const s = THREE.MathUtils.lerp(sRearOpticCut, sQuarterEnd, u);
          const y = THREE.MathUtils.lerp(yMoldingTop, 0.525, v);
          return evalSideSurface(s, y, side);
        },
        {
          bevelRadius: 0.003,
          returnDepth: 0.010,
          bevelEdges: { u0: true, u1: true, v0: false, v1: true },
          outwardRef: [side, 0, 0],
        }
      )
    );
    // Aba superior traseira acima da lanterna envolvente (y ∈ [0.700, beltY])
    paintParts.push(
      buildBeveledPatch(
        4,
        2,
        (u, v) => {
          const s = THREE.MathUtils.lerp(sRearOpticCut, sQuarterEnd, u);
          const y = THREE.MathUtils.lerp(0.700, evalBeltY(s), v);
          return evalSideSurface(s, y, side);
        },
        {
          bevelRadius: 0.003,
          returnDepth: 0.010,
          bevelEdges: { u0: true, u1: true, v0: true, v1: true },
          outwardRef: [side, 0, 0],
        }
      )
    );
    // Batente escuro recuado (-10 mm) na parede de corte da lateral traseira em s = sRearOpticCut
    const xCutR = evalSideX(sRearOpticCut, 0.612);
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xCutR - 0.028), side * (xCutR - 0.008)),
          Math.max(side * (xCutR - 0.028), side * (xCutR - 0.008)),
          0.523,
          0.702,
          sToZ(sRearOpticCut) - 0.004,
          sToZ(sRearOpticCut) + 0.004,
          0.001
        ),
        coreDarkHex,
        'matte'
      )
    );

    // Tampa redonda externa preta de combustível na lateral DIREITA REAL (rightSign = +1 via R = normalize(F × U)!)
    if (side === rightSign) {
      const sFuel = sRearAxle - 0.16;
      const zFuel = sToZ(sFuel);
      const yFuel = 0.725;
      const fuelSurf = evalSideSurface(sFuel, yFuel, rightSign);
      const nFuel = fuelSurf.normal.clone();
      const xFuel = rightSign * (Math.abs(fuelSurf.pos.x) + 0.002); // face externa real (+2 mm)!
      const qFuel = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), nFuel);

      // Bocal circular escuro (r = 0.050 m, #090b0f)
      const wellGeo = new THREE.CylinderGeometry(0.050, 0.050, 0.008, 22);
      wellGeo.applyQuaternion(qFuel);
      wellGeo.translate(xFuel - nFuel.x * 0.003, yFuel - nFuel.y * 0.003, zFuel - nFuel.z * 0.003);
      saiaTrimParts.push(tagSaiaTrimPart(wellGeo, 0x090b0f, 'matte'));

      // Tampa redonda externa preto fosco bem saliente (+1.2 cm proud, r = 0.045 m, #14171d)
      const capGeo = new THREE.CylinderGeometry(0.044, 0.045, 0.016, 24);
      capGeo.applyQuaternion(qFuel);
      capGeo.translate(xFuel + nFuel.x * 0.004, yFuel + nFuel.y * 0.004, zFuel + nFuel.z * 0.004);
      saiaTrimParts.push(tagSaiaTrimPart(capGeo, 0x14171d, 'satin'));

      // Pega central horizontal chanfrada (6.6 × 1.6 cm, +5 mm extra)
      const gripGeo = buildChamferedPrismBounds(-0.033, 0.033, -0.004, 0.005, -0.008, 0.008, 0.002);
      gripGeo.rotateY(Math.PI * 0.5);
      gripGeo.applyQuaternion(qFuel);
      gripGeo.translate(xFuel + nFuel.x * 0.013, yFuel + nFuel.y * 0.013, zFuel + nFuel.z * 0.013);
      saiaTrimParts.push(tagSaiaTrimPart(gripGeo, 0x1c2028, 'satin'));

      // Miolo metálico cromado (r = 0.008 m) + fenda preta da chave
      const lockGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.005, 14);
      lockGeo.applyQuaternion(qFuel);
      lockGeo.translate(xFuel + nFuel.x * 0.018, yFuel + nFuel.y * 0.018, zFuel + nFuel.z * 0.018);
      frontOpticsParts.push(setGeometryUvRect(lockGeo, 0.26, 0.26, 0.49, 0.49));
      const slotGeo = buildChamferedPrismBounds(-0.0045, 0.0045, -0.001, 0.002, -0.0012, 0.0012, 0.0002);
      slotGeo.applyQuaternion(qFuel);
      slotGeo.translate(xFuel + nFuel.x * 0.0205, yFuel + nFuel.y * 0.0205, zFuel + nFuel.z * 0.0205);
      saiaTrimParts.push(tagSaiaTrimPart(slotGeo, coreDarkHex, 'matte'));
    }

    // S2-C.11: Body Kit 100% nivelado em 360°!
    //          Plano externo travado em HALF_W_KIT = 0.862 m, topo Y_KIT_TOP = 0.455 m (chanfro 1.2 cm),
    //          filete vermelho GTI 1.0 cm centrado em Y_PINSTRIPE = 0.440 m (+3 mm = 0.865 m), fenda da porta 3.5 mm!
    const sSkirtF = sFrontAxle - arch.archRadiusM + 0.01;
    const sSkirtR = sRearAxle + arch.archRadiusM - 0.01;
    const orientSide = (arr: THREE.Vector3[]) => (side > 0 ? arr.reverse() : arr);
    const moldProf: Pt2[] = [
      [-0.032, -0.020],
      [0.000, -0.020],
      [0.000, -0.008],
      [-0.006, 0.000], // chanfro superior contínuo de 1.2 cm até Y_KIT_TOP = 0.455 m!
      [-0.032, 0.000],
    ];
    const stripeProf: Pt2[] = [[-0.004, -0.005], [0.003, -0.005], [0.003, 0.005], [-0.004, 0.005]];
    const skirtProf: Pt2[] = [
      [-0.080, 0.140 - Y_KIT_TOP], // recolhimento inferior até y = 0.140 m!
      [-0.020, 0.140 - Y_KIT_TOP],
      [-0.002, 0.140 + 0.08 - Y_KIT_TOP],
      [0.000, -0.020],             // encerra exatamente em y = 0.435 m sob o friso moldProf (ZERO z-fighting coplanar!)
      [-0.044, -0.020],
      [-0.080, 0.140 - Y_KIT_TOP + 0.02],
    ];
    const sideSegments: Array<[number, number]> = [
      [sSkirtF, sDoorFront + 0.00175],
      [sDoorFront - 0.00175, sDoorRear + 0.00175],
      [sDoorRear - 0.00175, sSkirtR],
    ];
    // Fundo preto recuado (-12 mm) atrás de cada fenda fina (3.5 mm) da saia até y = 0.140 m!
    for (const sGap of [sDoorFront, sDoorRear]) {
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildChamferedPrismBounds(
            Math.min(side * (HALF_W_KIT - 0.026), side * (HALF_W_KIT - 0.004)),
            Math.max(side * (HALF_W_KIT - 0.026), side * (HALF_W_KIT - 0.004)),
            0.140,
            Y_KIT_TOP + 0.016,
            sToZ(sGap) - 0.004,
            sToZ(sGap) + 0.004,
            0.001
          ),
          coreDarkHex,
          'matte'
        )
      );
    }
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
    // Badge lateral "GT1" (10 × 2.4 cm) logo atrás do corte traseiro da porta (s = -0.56 m, alinhado em HALF_W_KIT!)
    const sideBadge = new THREE.PlaneGeometry(0.100, 0.024);
    sideBadge.rotateY(side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
    sideBadge.translate(side * (HALF_W_KIT + 0.004), Y_PINSTRIPE, sToZ(-0.56));
    frontOpticsParts.push(setGeometryUvRect(sideBadge, 0.005, 0.314, 0.245, 0.372));

    // Prolongamentos da saia antes do arco dianteiro e depois do arco traseiro travados em HALF_W_KIT / Y_KIT_TOP (sem sobrepor os para-choques!)
    const addCornerSkirt = (sA: number, sB: number) => {
      if (sA <= sB + 0.004) return;
      const pts = orientSide([
        new THREE.Vector3(side * HALF_W_KIT, Y_KIT_TOP, sToZ(sA)),
        new THREE.Vector3(side * HALF_W_KIT, Y_KIT_TOP, sToZ(sB)),
      ]);
      saiaTrimParts.push(tagSaiaTrimPart(buildSweptStrip(pts, skirtProf, { upHint: [0, 1, 0] }), skirtTitanHex, 'silver'));
      const moldPts = orientSide([
        new THREE.Vector3(side * HALF_W_KIT, Y_KIT_TOP, sToZ(sA)),
        new THREE.Vector3(side * HALF_W_KIT, Y_KIT_TOP, sToZ(sB)),
      ]);
      saiaTrimParts.push(tagSaiaTrimPart(buildSweptStrip(moldPts, moldProf, { upHint: [0, 1, 0] }), beltMoldingHex, 'satin'));
      const cStripe = orientSide([
        new THREE.Vector3(side * HALF_W_KIT, Y_PINSTRIPE, sToZ(sA)),
        new THREE.Vector3(side * HALF_W_KIT, Y_PINSTRIPE, sToZ(sB)),
      ]);
      saiaTrimParts.push(tagSaiaTrimPart(buildSweptStrip(cStripe, stripeProf, { upHint: [0, 1, 0] }), gtiPinstripeHex, 'satin'));
    };
    addCornerSkirt(sFrontAxle + arch.archRadiusM - 0.025, sFrontAxle + arch.archRadiusM - 0.010);
    addCornerSkirt(sRearAxle - arch.archRadiusM + 0.010, sRearAxle - arch.archRadiusM + 0.025);
  }

  // ==========================================================================
  // 7C. FAIXA VERMELHA FRONTAL ("BIGODE" VW) + PARA-CHOQUES ENXUTOS S2-C.15
  // ==========================================================================
  // Faixa vermelha frontal contínua de 6.5 cm ("Bigode" Frontal VW, y = 0.395..0.460 m)
  paintParts.push(
    buildBeveledPatch(
      12,
      3,
      (u, v) => {
        const x = THREE.MathUtils.lerp(-0.686, 0.686, u);
        const y = THREE.MathUtils.lerp(0.395, 0.460, v);
        const z = evalFrontFasciaZ(x, y);
        const ny = -Math.sin(FASCIA_TILT_RAD);
        const nz = -Math.cos(FASCIA_TILT_RAD);
        return {
          pos: new THREE.Vector3(x, y, z),
          normal: new THREE.Vector3(0, ny, nz).normalize(),
        };
      },
      {
        bevelEdges: { u0: true, u1: true, v0: false, v1: false },
        bevelRadius: 0.003,
        returnDepth: 0.010,
        outwardRef: [0, 0, -1],
      }
    )
  );

  const zFrontBmpCenter = evalFrontFasciaZ(0, Y_KIT_TOP) - 0.018; // prateleira +1.8 cm à frente da faixa vermelha (sem queixo!)
  const zFrontBmpTip = zFrontBmpCenter;
  const zRearBmpTip = sToZ(sRearBumper);
  const zBumpFaceF = zFrontBmpTip - 0.004;
  const zBumpFaceR = zRearBmpTip + 0.010;
  const zBmpFrontWingEnd = sToZ(sFrontAxle + arch.archRadiusM - 0.028); // soldado +1.0 cm dentro do arco dianteiro!
  const zBmpRearWingEnd = sToZ(sRearAxle - arch.archRadiusM + 0.028);   // soldado +1.0 cm dentro do arco traseiro!

  // Para-choque dianteiro envolvente S2-C.15 (prateleira +1.8 cm, cantos r=0.12 m 10 segs, CHIN TUCK -9.5 cm!)
  const bmpFrontProf: Pt2[] = [
    [-0.120, 0.140 - Y_KIT_TOP],
    [-0.095, 0.140 - Y_KIT_TOP], // chin tuck exato -9.5 cm a partir de y = 0.30 m até 0.140 m (zero queixo!)
    [-0.045, 0.220 - Y_KIT_TOP],
    [0.000, 0.300 - Y_KIT_TOP],  // início do chin tuck em y = 0.300 m
    [0.000, -0.016],             // face vertical dianteira
    [-0.006, -0.004],            // chanfro superior suave r = 1.6 cm
    [-0.014, 0.000],             // prateleira
    [-0.084, 0.000],             // selagem sob a faixa vermelha
  ];
  const bmpFrontPath = buildRoundedUPathXZ(HALF_W_KIT, zBmpFrontWingEnd, zFrontBmpTip + 0.052, 0.120, true, 0.052, 10);
  const bmpFrontPts = bmpFrontPath.map((p) => new THREE.Vector3(p[0], Y_KIT_TOP, p[1])).reverse();
  const bmpFrontStripePts = bmpFrontPath.map((p) => new THREE.Vector3(p[0], Y_PINSTRIPE, p[1])).reverse();
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(bmpFrontPts, bmpFrontProf, { upHint: [0, 1, 0], capEnds: true }), skirtTitanHex, 'silver')
  );
  // Friso preto superior contínuo + filete vermelho GTI travado em Y_PINSTRIPE = 0.382 m (0 mm de degrau!)
  const bTrimProf: Pt2[] = [[-0.026, -0.016], [0.001, -0.016], [0.001, -0.004], [-0.006, 0.004], [-0.026, 0.004]];
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(bmpFrontPts, bTrimProf, { upHint: [0, 1, 0], capEnds: true }), beltMoldingHex, 'satin')
  );
  const bRedProf: Pt2[] = [[-0.004, -0.005], [0.003, -0.005], [0.003, 0.005], [-0.004, 0.005]];
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(bmpFrontStripePts, bRedProf, { upHint: [0, 1, 0], capEnds: true }), gtiPinstripeHex, 'satin')
  );
  // Lip inferior preto discreto sob o chin tuck (-9.5 cm)
  const fLipProf: Pt2[] = [
    [-0.120, 0.130 - Y_KIT_TOP],
    [-0.085, 0.130 - Y_KIT_TOP],
    [-0.085, 0.142 - Y_KIT_TOP],
    [-0.120, 0.142 - Y_KIT_TOP],
  ];
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(bmpFrontPts, fLipProf, { upHint: [0, 1, 0], capEnds: true }), beltMoldingHex, 'matte')
  );

  // Entrada de ar central ampla (0.70 × 0.088 m, recuo -4.5 cm dentro do chin tuck, 2 aletas pretas!)
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildRecessedCavity({
        cx: 0,
        cy: 0.230,
        cz: zFrontBmpTip + 0.080,
        width: 0.70,
        height: 0.088,
        depth: 0.045,
        wallBevel: 0.005,
        facing: '-z',
        lipThickness: 0.006,
      }),
      coreDarkHex,
      'matte'
    )
  );
  for (const slatY of [0.212, 0.248]) {
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(-0.335, 0.335, slatY - 0.005, slatY + 0.005, zFrontBmpTip + 0.055, zFrontBmpTip + 0.081, 0.002),
        beltMoldingHex,
        'satin'
      )
    );
  }
  for (const side of [-1, 1] as const) {
    // Batentes verticais enxutos S2-C.15 (largura 2.6 cm)
    const zPadF = evalFrontFasciaZ(side * 0.215, 0.360) - 0.016;
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          side * 0.215 - 0.013,
          side * 0.215 + 0.013,
          0.300,
          0.405,
          zPadF - 0.006,
          zPadF + 0.014,
          0.003
        ),
        beltMoldingHex,
        'satin'
      )
    );
    // Moldura fina preta (6 mm) + cavidade dos faróis de neblina inferiores (x = ±0.56 m, y = 0.235 m, 14 × 5.2 cm)
    const zFogF = evalFrontFasciaZ(side * 0.560, 0.235) + 0.038;
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildRecessedCavity({
          cx: side * 0.560,
          cy: 0.235,
          cz: zFogF + 0.024,
          width: 0.146,
          height: 0.058,
          depth: 0.032,
          wallBevel: 0.003,
          facing: '-z',
          lipThickness: 0.006,
        }),
        0x0c0f14,
        'matte'
      )
    );
  }

  // Para-choque traseiro envolvente S2-C.12 (prateleira +2.6 cm, chanfro r=1.6 cm, REAR TUCK -7.0 cm, soldado ao arco traseiro!)
  const bmpRearProf: Pt2[] = [
    [-0.100, 0.175 - Y_KIT_TOP],
    [-0.070, 0.175 - Y_KIT_TOP], // rear tuck exato -7.0 cm!
    [-0.036, 0.235 - Y_KIT_TOP],
    [0.000, 0.340 - Y_KIT_TOP],  // início exato do tuck em y = 0.34 m!
    [0.000, -0.016],
    [-0.006, -0.004],            // chanfro superior suave r = 1.6 cm!
    [-0.014, 0.000],
    [-0.084, 0.000],
  ];
  const bmpRearPath = buildRoundedUPathXZ(HALF_W_KIT, zBmpRearWingEnd, zRearBmpTip, 0.068, false, 0.014, 8);
  const bmpRearPts = bmpRearPath.map((p) => new THREE.Vector3(p[0], Y_KIT_TOP, p[1])).reverse();
  const bmpRearStripePts = bmpRearPath.map((p) => new THREE.Vector3(p[0], Y_PINSTRIPE, p[1])).reverse();
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(bmpRearPts, bmpRearProf, { upHint: [0, 1, 0], capEnds: true }), skirtTitanHex, 'silver')
  );
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(bmpRearPts, bTrimProf, { upHint: [0, 1, 0], capEnds: true }), beltMoldingHex, 'satin')
  );
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(bmpRearStripePts, bRedProf, { upHint: [0, 1, 0], capEnds: true }), gtiPinstripeHex, 'satin')
  );
  // Extrator / recorte esquerdo traseiro discreto expondo a ponteira dupla cromada
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.34, 0.46, 0.178, 0.238, zBumpFaceR - 0.056, zBumpFaceR - 0.028, 0.006),
      beltMoldingHex,
      'satin'
    )
  );

  // ==========================================================================
  // 7D. ARCO 3D FECHADO (COLUNA A + LONGARINA) + COLUNA C SÓLIDA (10->17 cm) + VIGIA 100% ESTANQUE!
  // ==========================================================================
  const p1Z = sToZ(sRoofFront);
  const p2Z = sToZ(sRoofRear);
  const xRearCornerFull = evalSideX(sRearPanel, 0.680);
  const hatchBow = (x: number): number => (1 - Math.pow(x / xRearCornerFull, 2)) * 0.016;

  // Travessa dianteira chanfrada suave (r = 1.6 cm) + travessa traseira sólida (W_roof = 1.410 m)
  paintParts.push(buildChamferedPrismBounds(-0.705, 0.705, 1.183, 1.211, p1Z - 0.008, p1Z + 0.044, 0.008));
  paintParts.push(buildChamferedPrismBounds(-0.700, 0.700, 1.175, 1.208, p2Z - 0.042, p2Z + 0.012, 0.007));

  // Testa dianteira arredondada (r = 1.6 cm) do teto sobre a borracha do para-brisa — zero serrilhado!
  paintParts.push(
    buildBeveledPatch(
      8,
      3,
      (u, v) => {
        const x = THREE.MathUtils.lerp(-0.701, 0.701, u);
        const tX = x / 0.705;
        const crown = (1 - tX * tX) * 0.025;
        const ang = v * (Math.PI * 0.5);
        const y = 1.194 + crown * 0.5 + Math.cos(ang) * 0.016;
        const z = p1Z + 0.004 - Math.sin(ang) * 0.016;
        return {
          pos: new THREE.Vector3(x, y, z),
          normal: new THREE.Vector3(0, Math.cos(ang), -Math.sin(ang)).normalize(),
        };
      },
      { bevelRadius: 0.002, returnDepth: 0.006, bevelEdges: { u0: false, u1: false, v0: false, v1: false }, outwardRef: [0, 0.7, -0.7] }
    )
  );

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

  for (const side of [-1, 1] as const) {
    // Âncoras compartilhadas (Coluna A + longarina do teto até P2)
    // Âncora P0 compartilhada diretamente com topo traseiro do para-lama / churrasqueira (fim do entalhe ao lado do retrovisor!)
    const xCowlAnchor = evalSideX(sCowl, evalHoodTopY(sCowl)) - 0.004;
    const P0: Pt3 = [side * xCowlAnchor, evalHoodTopY(sCowl), sToZ(sCowl)];
    const P1: Pt3 = [side * 0.705, 1.210, p1Z];
    const P2: Pt3 = [side * 0.700, 1.207, p2Z];

    const wA = 0.044, dA = 0.042, hRail = 0.040, tRail = 0.045;
    const ringP0: Pt3[] = [
      [P0[0], P0[1], P0[2] - 0.012],
      [P0[0] - side * wA, P0[1], P0[2] - 0.012],
      [P0[0] - side * wA, P0[1], P0[2] + dA],
      [P0[0], P0[1], P0[2] + dA],
    ];
    const ringP1: Pt3[] = [
      [P1[0], P1[1], P1[2] - 0.008],
      [P1[0] - side * tRail, P1[1], P1[2] - 0.008],
      [P1[0] - side * tRail, P1[1] - hRail, P1[2] + dA * 0.92],
      [P1[0], P1[1] - hRail, P1[2] + dA * 0.92],
    ];
    const ringP2: Pt3[] = [
      [P2[0], P2[1], P2[2] - dA * 0.55],
      [P2[0] - side * tRail, P2[1], P2[2] - dA * 0.55],
      [P2[0] - side * tRail, P2[1] - hRail, P2[2] - dA * 0.55],
      [P2[0], P2[1] - hRail, P2[2] - dA * 0.55],
    ];
    paintParts.push(buildClosedTubeFromRings([ringP0, ringP1, ringP2], true));

    // S2-C.14: COLUNA C COPLANAR A evalGreenhouseSide(s, y, side) + dobra r=3.5 cm (4 segs) + smoothstep 14 cm + clamp N.y!
    const xCBase = evalSideX(-1.25, evalBeltY(-1.25));
    const cRings: Pt3[][] = [];
    const cStations = 8;
    for (let k = 0; k <= cStations; k++) {
      const t = 1 - k / cStations; // 1 = topo (P2), 0 = base (ombro traseiro)
      const innerEdge = evalRearGlassPt(side * 1.0, t);
      const sFront = THREE.MathUtils.lerp(-1.250, sRoofRear, t);
      const yBeltFront = evalBeltY(sFront);
      const yOut = THREE.MathUtils.lerp(yBeltFront, 1.207, t);
      // Face lateral frontal nasce 100% coplanar em evalGreenhouseSide(sFront, yOut, side) — ZERO degrau com janela!
      const pFrontGH = evalGreenhouseSide(sFront, yOut, side);
      const xOutBase = Math.abs(pFrontGH.x);
      const sRearEdge = THREE.MathUtils.lerp(sHatchGlassEnd, sRoofRear, t);
      const pRearShoulder = evalBodySideSurface(sRearEdge, evalBeltY(sRearEdge), side).pos;
      const xOutRear = THREE.MathUtils.lerp(Math.abs(pRearShoulder.x), 0.700, Math.pow(t, 0.95));
      const zOutRear = THREE.MathUtils.lerp(sToZ(sHatchGlassEnd) + hatchBow(xRearCornerFull), p2Z - 0.008, t);
      const zInRear = innerEdge.z;
      const zInFront = THREE.MathUtils.lerp(zInRear - 0.056, p2Z - dA * 0.55, t);
      // Dobra contínua r = 0.035 m (4 segmentos!) do canto lateral até a borracha do vigia traseiro
      const rB = 0.035 * (1 - 0.32 * t);
      const yOuterTop = Math.min(yOut, innerEdge.y + 0.016 * t);
      const yBaseWeld = Math.max(yBeltFront - 0.004, yOuterTop);
      cRings.push([
        [side * xOutRear, yBaseWeld - rB * 0.42, zOutRear - rB * 0.86],
        [side * (xOutRear - rB * 0.14), yBaseWeld - rB * 0.18, zOutRear - rB * 0.56],
        [side * (xOutRear - rB * 0.42), yBaseWeld - rB * 0.05, zOutRear - rB * 0.28],
        [side * (xOutRear - rB * 0.72), yOuterTop, zOutRear - rB * 0.06],
        [innerEdge.x - side * 0.004, innerEdge.y, zInRear],
        [innerEdge.x - side * 0.004, Math.max(yBeltFront - 0.004, innerEdge.y - 0.016 * t), zInFront],
        [side * xOutBase, Math.max(yBeltFront - 0.004, yOut - 0.010 * t), pFrontGH.z],
      ]);
    }
    const cPillarGeo = computeFaceWeightedNormals(buildClosedTubeFromRings(cRings, true), 52);
    // Mistura smoothstep nos últimos 14 cm até evalBodySideSurface + clamp N.y <= 0.24 na face traseira (ZERO tom salmão!)
    {
      const cPos = cPillarGeo.getAttribute('position');
      const cNrm = cPillarGeo.getAttribute('normal');
      const blended = new THREE.Vector3();
      for (let i = 0; i < cPos.count; i++) {
        const px = cPos.getX(i), py = cPos.getY(i), pz = cPos.getZ(i);
        const sEst = arch.zMidWB - pz;
        const yBeltLocal = evalBeltY(sEst);
        blended.set(cNrm.getX(i), cNrm.getY(i), cNrm.getZ(i));
        if (py <= yBeltLocal + 0.140 && Math.abs(px) > 0.54) {
          const tBlend = THREE.MathUtils.clamp((py - yBeltLocal) / 0.140, 0, 1);
          const blendW = 1.0 - smoothstep(0.0, 1.0, tBlend);
          const nSide = evalBodySideSurface(sEst, yBeltLocal, side).normal;
          if (blended.x * side > 0.16) {
            blended.lerp(nSide, blendW * 0.96).normalize();
          }
        }
        // Limita N.y excessivo na face traseira/externa para manter Vermelho Colorado profundo (sem tom salmão!)
        if (blended.y > 0.24 && (blended.z > 0.20 || blended.x * side > 0.25)) {
          blended.y = 0.24;
          blended.normalize();
        }
        cNrm.setXYZ(i, blended.x, blended.y, blended.z);
      }
      cNrm.needsUpdate = true;
    }
    paintParts.push(cPillarGeo);

    // Quebra-vento basculante S2-C.13: haste divisória travada no plano exato de evalGreenhouseSide!
    const sVentDiv = sDoorFront - 0.24;
    const tMul = THREE.MathUtils.clamp((sCowl - sVentDiv) / (sCowl - sRoofFront), 0, 1);
    const mulYTop = THREE.MathUtils.lerp(P0[1], P1[1] - hRail, tMul);
    const mulBotN = evalGreenhouseNormal(sVentDiv, evalBeltY(sVentDiv) + 0.002, side);
    const mulTopN = evalGreenhouseNormal(sVentDiv, mulYTop, side);
    const mulBot = evalGreenhouseSide(sVentDiv, evalBeltY(sVentDiv) + 0.002, side).addScaledVector(mulBotN, -0.002);
    const mulTop = evalGreenhouseSide(sVentDiv, mulYTop, side).addScaledVector(mulTopN, -0.002);
    saiaTrimParts.push(
      tagSaiaTrimPart(buildSweptStrip([mulBot, mulTop], [[-0.010, -0.009], [0.010, -0.009], [0.010, 0.009], [-0.010, 0.009]]), 0x0e1116, 'matte')
    );
    const xLatch = Math.abs(evalGreenhouseSide(sVentDiv + 0.02, 0.878, side).x) - 0.012;
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xLatch - 0.010), side * (xLatch + 0.012)),
          Math.max(side * (xLatch - 0.010), side * (xLatch + 0.012)),
          0.868,
          0.892,
          sToZ(sVentDiv + 0.032),
          sToZ(sVentDiv + 0.006),
          0.003
        ),
        0x0e1116,
        'satin'
      )
    );

    // Coluna B preta S2-C.13 (travada flush em evalGreenhouseSide(sDoorRear, y, side) — -2 mm na normal!)
    const bBotY = evalBeltY(sDoorRear) + 0.002;
    const bTopY = evalRoofEdgeAtS(sDoorRear).yEdge - hRail + 0.004;
    const bBot = evalGreenhouseSide(sDoorRear, bBotY, side).addScaledVector(evalGreenhouseNormal(sDoorRear, bBotY, side), -0.002);
    const bTop = evalGreenhouseSide(sDoorRear, bTopY, side).addScaledVector(evalGreenhouseNormal(sDoorRear, bTopY, side), -0.002);
    saiaTrimParts.push(
      tagSaiaTrimPart(buildSweptStrip([bBot, bTop], [[-0.026, -0.010], [0.026, -0.010], [0.026, 0.010], [-0.026, 0.010]]), 0x0e1116, 'matte')
    );

    // Guarnições perimetrais uniformes S2-C.14 (#0e1116, 2.0 cm, travadas nos mesmos vértices-âncora de evalGreenhouseSide!)
    const sideWinTopY = (s: number): number => {
      if (s >= sRoofFront) {
        const u = THREE.MathUtils.clamp((sCowl - s) / (sCowl - sRoofFront), 0, 1);
        return THREE.MathUtils.lerp(evalBeltY(s) + 0.006, 1.172, u);
      }
      if (s >= sRoofRear) {
        const u = THREE.MathUtils.clamp((sRoofFront - s) / (sRoofFront - sRoofRear), 0, 1);
        return THREE.MathUtils.lerp(1.172, 1.169, u);
      }
      const u = THREE.MathUtils.clamp((sRoofRear - s) / (sRoofRear - (-1.250)), 0, 1);
      return THREE.MathUtils.lerp(1.169, evalBeltY(s) + 0.006, u);
    };
    const ghSideAnchor = (s: number, y: number, nOff: number): THREE.Vector3 =>
      evalGreenhouseSide(s, y, side).addScaledVector(evalGreenhouseNormal(s, y, side), nOff);
    const ghFrontBot = ghSideAnchor(0.725, evalBeltY(0.725) + 0.004, -0.002);
    const ghTopFront = ghSideAnchor(sRoofFront, sideWinTopY(sRoofFront), -0.002);
    const ghTopRear = ghSideAnchor(sRoofRear, sideWinTopY(sRoofRear), -0.002);
    const ghRearBot = ghSideAnchor(-1.250, evalBeltY(-1.250) + 0.004, -0.002);
    const winFramePts = [ghFrontBot, ghTopFront, ghTopRear, ghRearBot, ghFrontBot];
    saiaTrimParts.push(tagSaiaTrimPart(buildSweptStrip(winFramePts, [[-0.010, -0.006], [0.010, -0.006], [0.010, 0.006], [-0.010, 0.006]]), 0x0e1116, 'matte'));
    // Pestana horizontal contínua uniforme (2.0 cm) na base das janelas laterais cobrindo o tuck interno de +1.2 cm!
    const beltSealPts = [
      ghSideAnchor(0.725, evalBeltY(0.725) + 0.004, -0.002),
      ghSideAnchor(0.0, evalBeltY(0.0) + 0.004, -0.002),
      ghSideAnchor(-0.65, evalBeltY(-0.65) + 0.004, -0.002),
      ghSideAnchor(-1.250, evalBeltY(-1.250) + 0.004, -0.002),
    ];
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildSweptStrip(beltSealPts, [[-0.010, -0.009], [0.010, -0.009], [0.010, 0.009], [-0.010, 0.009]], { upHint: [0, 1, 0], capEnds: true }),
        0x0e1116,
        'matte'
      )
    );

    // Vidro lateral fumê S2-C.14: +1.2 cm tuck atrás das borrachas/colunas, recuo EXATO de -3 mm na normal de evalGreenhouseSide!
    const glassSideRows: Pt3[][] = [];
    const sList = [0.737, 0.490, sRoofFront, 0.0, sDoorRear, -0.78, sRoofRear, -1.262];
    for (let i = 0; i < sList.length; i++) {
      const s = sList[i];
      const yb = evalBeltY(s) - 0.008; // +1.2 cm tucked atrás da pestana 2.0 cm (base y = evalBeltY + 0.004)
      const ytBase = sideWinTopY(Math.min(0.725, Math.max(-1.250, s)));
      const yt = Math.min(evalRoofEdgeAtS(s).yEdge - 0.008, ytBase + 0.012); // +1.2 cm tucked atrás da longarina/borracha!
      const pB = ghSideAnchor(s, yb, -0.003);
      const pT = ghSideAnchor(s, Math.max(yb + 0.010, yt), -0.003);
      glassSideRows.push([
        [pB.x, pB.y, pB.z],
        [pT.x, pT.y, pT.z],
      ]);
    }
    glassPart(orientOutward(buildOrientedQuadStrip(glassSideRows, side > 0), [side, 0.35, 0]), 0.01, 0.06, 0.15, 0.94);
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
  // Borracha superior do para-brisa engrossada para 2.6 cm (+7 mm sobre o vidro, #0d1015) selando a testa do teto!
  const wsTopSealPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const xT = THREE.MathUtils.lerp(-(xTopWS + 0.014), xTopWS + 0.014, t);
    const curve = (1 - Math.pow(t * 2 - 1, 2)) * 0.022;
    wsTopSealPts.push(new THREE.Vector3(xT, 1.188, p1Z + 0.016 - curve * 0.45));
  }
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildSweptStrip(wsTopSealPts, [[-0.013, -0.008], [0.013, -0.008], [0.013, 0.007], [-0.013, 0.007]], { upHint: [0, 0.6, -0.8], capEnds: true }),
      0x0d1015,
      'matte'
    )
  );
  for (const wx of [-0.42, 0.10]) {
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildSweptStrip([
          new THREE.Vector3(wx, 0.858, sToZ(sCowl + 0.002)),
          new THREE.Vector3(wx + 0.42, 0.896, sToZ(sCowl - 0.044)),
        ], [[-0.006, -0.006], [0.006, -0.006], [0.006, 0.006], [-0.006, 0.006]], { capEnds: true }),
        0x101318,
        'matte'
      )
    );
  }

  // Vigia traseiro 100% ESTANQUE sobre vértices compartilhados com as Colunas C (+1.2 cm tuck interno, -3 mm na normal!)
  // + serpentina do desembaçador térmico 512×256 em u ∈ [0.32..0.82] (0 draw call extra!)
  const rgPts: Pt3[][] = [];
  for (let i = 0; i <= 8; i++) {
    const xFrac = (i / 8) * 2 - 1;
    const xFracTuck = xFrac * 1.022; // +1.2 cm tucked behind C-pillar/rubber!
    const pTop = evalRearGlassPt(xFracTuck, 1.022).addScaledVector(nRearGlass, -0.003);
    const pBot = evalRearGlassPt(xFracTuck, -0.022).addScaledVector(nRearGlass, -0.003);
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

  // Borracha perimetral 2.2 cm seguindo EXATAMENTE os vértices internos das Colunas C, teto e base da tampa!
  const rgBL = evalRearGlassPt(-1.0, 0.0);
  const rgTL = evalRearGlassPt(-1.0, 1.0);
  const rgTR = evalRearGlassPt(1.0, 1.0);
  const rgBR = evalRearGlassPt(1.0, 0.0);
  const rgSealPts = [rgBL, rgTL, rgTR, rgBR, rgBL];
  saiaTrimParts.push(tagSaiaTrimPart(buildSweptStrip(rgSealPts, [[-0.010, -0.008], [0.010, -0.008], [0.010, 0.006], [-0.010, 0.006]]), 0x0e1116, 'matte'));

  // Núcleo escuro interno estanque atrás da transição vigia -> tampa (impossível vazar fundo!)
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.74, 0.74, 0.815, 0.866, zRearPanel - 0.075, zRearPanel - 0.010, 0.004),
      0x080a0e,
      'matte'
    )
  );

  // S2-C.13: Chanfro curto único r = 1.2 cm (2 segs) encontrando direto a face vertical sRearPanel (ZERO rebarba/prateleira vermelha!)
  paintParts.push(
    buildBeveledPatch(
      12,
      2,
      (u, v) => {
        const x = THREE.MathUtils.lerp(-xRearCornerFull, xRearCornerFull, u);
        const bow = hatchBow(x);
        const ang = v * (Math.PI * 0.5); // 0 = base do vigia (y=0.858, z=sRearPanel-1.2cm), PI/2 = face vertical (y=0.846, z=sRearPanel)
        const y = 0.846 + Math.cos(ang) * 0.012;
        const z = sToZ(sRearPanel) + bow - 0.012 + Math.sin(ang) * 0.012;
        return {
          pos: new THREE.Vector3(x, y, z),
          normal: new THREE.Vector3(x * 0.06, Math.cos(ang), Math.sin(ang)).normalize(),
        };
      },
      { bevelRadius: 0.002, returnDepth: 0.006, bevelEdges: { u0: true, u1: true, v0: false, v1: false }, outwardRef: [0, 0.65, 0.75] }
    )
  );

  // S2-C.13: LIMPADOR TRASEIRO 100% VISÍVEL ACIMA DO AEROFÓLIO (y = 0.935 m > topo do aerofólio 0.906 m!)
  const rwPivBase = evalRearGlassPt(0.0, 0.22);
  const rwPivPos = rwPivBase.clone().addScaledVector(nRearGlass, 0.009);
  const rwPivot = new THREE.CylinderGeometry(0.014, 0.015, 0.018, 12);
  rwPivot.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), nRearGlass));
  rwPivot.translate(rwPivPos.x, rwPivPos.y, rwPivPos.z);
  saiaTrimParts.push(tagSaiaTrimPart(rwPivot, 0x101318, 'matte'));
  // Braço articulado 24 cm inclinado 14° à esquerda ao longo do plano do vigia
  const rwGlassUp = new THREE.Vector3().subVectors(evalRearGlassPt(0.0, 1.0), evalRearGlassPt(0.0, 0.0)).normalize();
  const rwArmStart = rwPivBase.clone().addScaledVector(nRearGlass, 0.011);
  const rwArmEnd = rwArmStart
    .clone()
    .add(new THREE.Vector3(-0.24 * Math.cos(THREE.MathUtils.degToRad(14)), 0, 0))
    .addScaledVector(rwGlassUp, 0.24 * Math.sin(THREE.MathUtils.degToRad(14)));
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildSweptStrip([rwArmStart, rwArmEnd], [[-0.006, -0.005], [0.006, -0.005], [0.006, 0.005], [-0.006, 0.005]], {
        upHint: [nRearGlass.x, nRearGlass.y, nRearGlass.z],
        capEnds: true,
      }),
      0x101318,
      'matte'
    ),
    // Palheta horizontal 34 cm × 1.3 cm rente ao vidro (+7 mm ao longo de nRearGlass)
    tagSaiaTrimPart(
      buildSweptStrip(
        [
          rwArmEnd.clone().addScaledVector(nRearGlass, -0.004).add(new THREE.Vector3(-0.17, 0, 0)),
          rwArmEnd.clone().addScaledVector(nRearGlass, -0.004).add(new THREE.Vector3(0.17, 0, 0)),
        ],
        [[-0.0065, -0.005], [0.0065, -0.005], [0.0065, 0.005], [-0.0065, 0.005]],
        { upHint: [nRearGlass.x, nRearGlass.y, nRearGlass.z], capEnds: true }
      ),
      0x101318,
      'matte'
    )
  );

  // S2-C.14: Tampa do porta-malas com junta fina de 3.5 mm (x = ±0.340 / ±0.3435) por dentro das lanternas encorpadas (y = 0.525..0.700 m)!
  const evalHatchPt = (x: number, y: number): BeveledPatchEval => {
    const bow = hatchBow(x);
    return {
      pos: new THREE.Vector3(x, y, zRearPanel + bow),
      normal: new THREE.Vector3(x * 0.08, 0.05, 1).normalize(),
    };
  };
  const hHoleHalfW = 0.228, hHoleBot = 0.536, hHoleTop = 0.694;
  // Topo da tampa (acima das lanternas, -0.340..+0.340)
  paintParts.push(
    buildBeveledPatch(4, 2, (u, v) => evalHatchPt(THREE.MathUtils.lerp(-0.340, 0.340, u), THREE.MathUtils.lerp(hHoleTop, 0.846, v)), {
      bevelRadius: 0.003, returnDepth: 0.007, bevelEdges: { u0: true, u1: true, v0: true, v1: false }, outwardRef: [0, 0, 1],
    })
  );
  // Base da tampa (abaixo da placa, -0.340..+0.340)
  paintParts.push(
    buildBeveledPatch(4, 1, (u, v) => evalHatchPt(THREE.MathUtils.lerp(-0.340, 0.340, u), THREE.MathUtils.lerp(0.475, hHoleBot, v)), {
      bevelRadius: 0.003, returnDepth: 0.007, bevelEdges: { u0: true, u1: true, v0: true, v1: true }, outwardRef: [0, 0, 1],
    })
  );
  // Laterais estreitas da tampa entre a placa (±0.228) e a junta interna das lanternas (±0.340)
  for (const [xa, xb] of [[-0.340, -hHoleHalfW], [hHoleHalfW, 0.340]] as const) {
    paintParts.push(
      buildBeveledPatch(2, 2, (u, v) => evalHatchPt(THREE.MathUtils.lerp(xa, xb, u), THREE.MathUtils.lerp(hHoleBot, hHoleTop, v)), {
        bevelRadius: 0.003, returnDepth: 0.007, bevelEdges: { u0: true, u1: true, v0: false, v1: false }, outwardRef: [0, 0, 1],
      })
    );
  }
  // Faixas superiores (y=0.700..0.846) e inferiores (y=0.475..0.525) da carroceria externa — junta fina 3.5 mm!
  for (const side of [-1, 1] as const) {
    const xa = Math.min(side * 0.3435, side * xRearCornerFull);
    const xb = Math.max(side * 0.3435, side * xRearCornerFull);
    paintParts.push(
      buildBeveledPatch(3, 2, (u, v) => evalHatchPt(THREE.MathUtils.lerp(xa, xb, u), THREE.MathUtils.lerp(0.700, 0.846, v)), {
        bevelRadius: 0.003, returnDepth: 0.007, bevelEdges: { u0: true, u1: true, v0: true, v1: false }, outwardRef: [0, 0, 1],
      }),
      buildBeveledPatch(3, 1, (u, v) => evalHatchPt(THREE.MathUtils.lerp(xa, xb, u), THREE.MathUtils.lerp(0.475, 0.525, v)), {
        bevelRadius: 0.003, returnDepth: 0.007, bevelEdges: { u0: true, u1: true, v0: true, v1: true }, outwardRef: [0, 0, 1],
      })
    );
    // Junta física fina (3.5 mm) do porta-malas recuada (-12 mm) para dentro das lanternas (zero marcas grossas!)
    const bowSeam = hatchBow(0.34175);
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * 0.3395, side * 0.3440),
          Math.max(side * 0.3395, side * 0.3440),
          0.470,
          0.848,
          zRearPanel + bowSeam - 0.015,
          zRearPanel + bowSeam - 0.010,
          0.001
        ),
        0x0c0f14,
        'matte'
      )
    );
  }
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

  // S2-C.14: Aerofólio traseiro preto fosco alargado para teto W=1.41m (largura 1.36m, ZERO rebarba vermelha visível!)
  const airfoilProf: Pt2[] = [
    [-0.056, -0.018],
    [0.056, -0.022],
    [0.056, 0.015],
    [0.010, 0.018],
    [-0.056, 0.014],
  ];
  const wingPts: THREE.Vector3[] = [];
  for (let k = 0; k <= 8; k++) {
    const t = (k / 8) * 2 - 1;
    const xW = t * 0.680;
    wingPts.push(new THREE.Vector3(xW, 0.884 + (1 - t * t) * 0.004, sToZ(sRearPanel) + hatchBow(xW) + 0.004));
  }
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(wingPts, airfoilProf, { upHint: [0, 1, 0], capEnds: true }), 0x14171d, 'matte')
  );
  // 2 abas laterais cobrindo a junção da base das Colunas C sem deixar aresta vermelha exposta
  for (const side of [-1, 1] as const) {
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * 0.665, side * 0.705),
          Math.max(side * 0.665, side * 0.705),
          0.844,
          0.904,
          sToZ(sRearPanel) - 0.044,
          sToZ(sRearPanel) + 0.056,
          0.004
        ),
        0x14171d,
        'matte'
      )
    );
  }
  for (const px of [-0.28, 0.28]) {
    const bow = hatchBow(px);
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(px - 0.022, px + 0.022, 0.848, 0.872, sToZ(sRearPanel) + bow - 0.026, sToZ(sRearPanel) + bow + 0.026, 0.003),
        0x14171d,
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
  // 7E. FRENTE "CHINESINHA" EM ARCO CONVEXO CONTÍNUO + MILHAS PROJETADOS (S2-C.15)!
  // ==========================================================================
  const cyFascia = 0.5515; // centro da faixa óptica frontal (0.460..0.643 m!)
  const tiltFrontGeo = (g: THREE.BufferGeometry, cx = 0, cy = cyFascia, zOffset = 0): THREE.BufferGeometry => {
    g.rotateX(FASCIA_TILT_RAD);
    g.translate(cx, cy, evalFrontFasciaZ(cx, cy) + zOffset);
    return g;
  };

  // Grade S2-C.15: Fundo estrutural escuro recuado + 3 aletas finas horizontais acompanhando evalFrontArcS(x)
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildBeveledPatch(
        6,
        2,
        (u, v) => {
          const x = THREE.MathUtils.lerp(-0.330, 0.330, u);
          const y = THREE.MathUtils.lerp(0.460, 0.643, v);
          const z = evalFrontFasciaZ(x, y) + 0.040;
          return {
            pos: new THREE.Vector3(x, y, z),
            normal: new THREE.Vector3(0, -Math.sin(FASCIA_TILT_RAD), -Math.cos(FASCIA_TILT_RAD)).normalize(),
          };
        },
        { bevelEdges: { u0: false, u1: false, v0: false, v1: false }, outwardRef: [0, 0, -1] }
      ),
      0x090b0f,
      'matte'
    )
  );

  for (const slatY of [0.505, 0.552, 0.598]) {
    const pts: THREE.Vector3[] = [];
    const nSlat = 8;
    for (let i = 0; i <= nSlat; i++) {
      const u = i / nSlat;
      const x = THREE.MathUtils.lerp(-0.328, 0.328, u);
      const z = evalFrontFasciaZ(x, slatY) + 0.008;
      pts.push(new THREE.Vector3(x, slatY, z));
    }
    const slatProf: Pt2[] = [
      [-0.006, -0.004],
      [0.006, -0.004],
      [0.006, 0.004],
      [-0.006, 0.004],
    ];
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildSweptStrip(pts, slatProf, { upHint: [0, 1, 0], capEnds: true }),
        0x181c22,
        'satin'
      )
    );
  }

  // Moldura perimetral escura fina acompanhando evalFrontFasciaZ(x, y)
  for (const borderY of [0.462, 0.641]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 6; i++) {
      const x = THREE.MathUtils.lerp(-0.330, 0.330, i / 6);
      pts.push(new THREE.Vector3(x, borderY, evalFrontFasciaZ(x, borderY) + 0.004));
    }
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildSweptStrip(pts, [[-0.004, -0.003], [0.004, -0.003], [0.004, 0.003], [-0.004, 0.003]], { upHint: [0, 1, 0], capEnds: true }),
        0x14181e,
        'satin'
      )
    );
  }
  for (const side of [-1, 1] as const) {
    const xEdge = side * 0.330;
    const pts = [
      new THREE.Vector3(xEdge, 0.462, evalFrontFasciaZ(xEdge, 0.462) + 0.004),
      new THREE.Vector3(xEdge, 0.641, evalFrontFasciaZ(xEdge, 0.641) + 0.004),
    ];
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildSweptStrip(pts, [[-0.004, -0.003], [0.004, -0.003], [0.004, 0.003], [-0.004, 0.003]], { upHint: [0, 0, -1], capEnds: true }),
        0x14181e,
        'satin'
      )
    );
  }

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

  // Molduras pretas 3D (+5 mm espessura, borda 7 mm) + placas cariocas GLG-1993 (34×11 cm dianteira, 36×12 cm traseira!)
  saiaTrimParts.push(
    tagSaiaTrimPart(buildChamferedPrismBounds(-0.177, 0.177, 0.270, 0.394, zBumpFaceF - 0.003, zBumpFaceF + 0.004, 0.002), 0x101318, 'satin'),
    tagSaiaTrimPart(buildChamferedPrismBounds(-0.187, 0.187, 0.548, 0.682, zRearPanel - 0.024, zRearPanel - 0.017, 0.002), 0x101318, 'satin')
  );
  // Placas cariocas GLG-1993 512×192 1:1 (u: 0.505..0.995, v: 0.566..0.745)
  frontOpticsParts.push(makeMappedQuad(0, 0.332, zBumpFaceF - 0.005, 0.340, 0.110, 'front', 0.505, 0.566, 0.995, 0.745));
  frontOpticsParts.push(makeMappedQuad(0, 0.615, zRearPanel - 0.016, 0.360, 0.120, 'rear', 0.505, 0.566, 0.995, 0.745));

  // Emblema central "GL" limpo (r = 0.038 m, x = 0.000 m, cy = 0.552 m, inclinado 8.0°, destacado das aletas!)
  const glDisc = new THREE.CylinderGeometry(0.038, 0.038, 0.009, 24);
  glDisc.rotateX(Math.PI * 0.5);
  saiaTrimParts.push(tagSaiaTrimPart(tiltFrontGeo(glDisc, 0, 0.552, 0.005), 0x090b0f, 'satin'));
  const glRing = new THREE.TorusGeometry(0.0355, 0.0032, 6, 24);
  frontOpticsParts.push(setGeometryUvRect(tiltFrontGeo(glRing, 0, 0.552, 0.000), 0.26, 0.26, 0.49, 0.49));
  const pushChromeBar3D = (x0: number, y0: number, x1: number, y1: number) => {
    const g = buildSweptStrip(
      [new THREE.Vector3(x0, y0 - 0.552, -0.002), new THREE.Vector3(x1, y1 - 0.552, -0.002)],
      [[-0.0026, -0.0022], [0.0026, -0.0022], [0.0026, 0.0022], [-0.0026, 0.0022]],
      { upHint: [0, 0, -1], capEnds: true }
    );
    frontOpticsParts.push(setGeometryUvRect(tiltFrontGeo(g, 0, 0.552, 0.000), 0.26, 0.26, 0.49, 0.49));
  };
  pushChromeBar3D(-0.004, 0.552 + 0.016, -0.019, 0.552 + 0.016);
  pushChromeBar3D(-0.019, 0.552 + 0.016, -0.019, 0.552 - 0.016);
  pushChromeBar3D(-0.019, 0.552 - 0.016, -0.004, 0.552 - 0.016);
  pushChromeBar3D(-0.004, 0.552 - 0.016, -0.004, 0.552 - 0.001);
  pushChromeBar3D(-0.011, 0.552 - 0.001, -0.004, 0.552 - 0.001);
  pushChromeBar3D(0.005, 0.552 + 0.016, 0.005, 0.552 - 0.016);
  pushChromeBar3D(0.005, 0.552 - 0.016, 0.020, 0.552 - 0.016);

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

  // Helper para pisca âmbar envolvente 100% FLUSH em arco convexo contínuo 8.0° (altura 18.3 cm!)
  const makeCurvedAmberCorner = (
    side: -1 | 1,
    yBot: number,
    yTop: number,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    outOffset: number
  ): THREE.BufferGeometry => {
    const segs = 10;
    const xStart = 0.685;
    const zStartBot = evalFrontFasciaZ(side * xStart, yBot);
    const zStartTop = evalFrontFasciaZ(side * xStart, yTop);
    const xEndBot = evalSideX(sFenderOpticCut, yBot);
    const xEndTop = evalSideX(sFenderOpticCut, yTop);
    const zEnd = sToZ(sFenderOpticCut);
    const rows: Pt3[][] = [];
    for (let k = 0; k <= segs; k++) {
      const ang = (k / segs) * (Math.PI * 0.5);
      const sinA = Math.sin(ang);
      const cosA = Math.cos(ang);
      const pxB = side * (xStart + (xEndBot - xStart) * sinA + sinA * outOffset);
      const pxT = side * (xStart + (xEndTop - xStart) * sinA + sinA * outOffset);
      const pzB = zStartBot + (zEnd - zStartBot) * (1 - cosA) - cosA * outOffset;
      const pzT = zStartTop + (zEnd - zStartTop) * (1 - cosA) - cosA * outOffset;
      rows.push([
        [pxB, yBot, pzB],
        [pxT, yTop, pzT],
      ]);
    }
    const g = orientOutward(buildOrientedQuadStrip(rows, side < 0), [side * 0.72, 0.12, -0.68]);
    return assignStripAlongUV(g, u0, v0, u1, v1);
  };

  const nFrontFascia = [0, Math.sin(FASCIA_TILT_RAD), -Math.cos(FASCIA_TILT_RAD)] as const;
  for (const side of [-1, 1] as const) {
    // FAROL PRINCIPAL "CHINESINHA" 100% FLUSH em arco convexo 8.0° (altura 18.3 cm em y = 0.460..0.643 m!)
    const hReflRows: Pt3[][] = [];
    const hLensRows: Pt3[][] = [];
    const hSegs = 8;
    for (let k = 0; k <= hSegs; k++) {
      const t = k / hSegs;
      const hx = side * THREE.MathUtils.lerp(0.330, 0.685, t);
      const zHLBot = evalFrontFasciaZ(hx, 0.460);
      const zHLTop = evalFrontFasciaZ(hx, 0.643);
      hLensRows.push([
        [hx, 0.460, zHLBot],
        [hx, 0.643, zHLTop],
      ]);
      hReflRows.push([
        [hx, 0.462, zHLBot + 0.003],
        [hx, 0.641, zHLTop + 0.003],
      ]);
    }
    frontOpticsParts.push(
      assignStripAlongUV(orientOutward(buildOrientedQuadStrip(hReflRows, side > 0), [nFrontFascia[0], nFrontFascia[1], nFrontFascia[2]]), 0.005, 0.755, 0.495, 0.995)
    );
    glassParts.push(
      assignStripAlongUV(orientOutward(buildOrientedQuadStrip(hLensRows, side > 0), [nFrontFascia[0], nFrontFascia[1], nFrontFascia[2]]), 0.825, 0.04, 0.995, 0.96)
    );
    outerOpticsLensesCount++;

    // S2-C.15: 2 Milhas Redondos projetando para fora à frente da grade (r = 0.046 m, profundidade 4.8 cm, s = evalFrontArcS(±0.205) + 0.032 m, y = 0.485 m)
    const mx = side * 0.205;
    const my = 0.485;
    const sMilha = evalFrontArcS(mx) + 0.032;
    const mz = sToZ(sMilha);
    const mzFront = mz - 0.024;

    // Bojo preto maciço
    const mBucket = new THREE.CylinderGeometry(0.046, 0.046, 0.048, 22, 1, false);
    mBucket.rotateX(Math.PI * 0.5);
    mBucket.translate(mx, my, mz);
    saiaTrimParts.push(tagSaiaTrimPart(mBucket, 0x101318, 'satin'));

    // Aro fino dianteiro
    const mBezel = new THREE.TorusGeometry(0.046, 0.0035, 6, 22);
    mBezel.translate(mx, my, mzFront);
    saiaTrimParts.push(tagSaiaTrimPart(mBezel, 0x14171c, 'satin'));

    // Refletor parabólico cromado
    const mRefl = new THREE.CircleGeometry(0.044, 22);
    mRefl.rotateY(Math.PI);
    mRefl.translate(mx, my, mzFront + 0.004);
    frontOpticsParts.push(setGeometryUvRect(mRefl, 0.755, 0.755, 0.995, 0.995));

    // Lente de cristal lapidado
    const mLens = new THREE.CircleGeometry(0.044, 22);
    mLens.rotateY(Math.PI);
    mLens.translate(mx, my, mzFront);
    glassPart(mLens, 0.825, 0.06, 0.995, 0.94);

    // Suporte vertical sobre a prateleira do para-choque
    const mBracket = buildChamferedPrismBounds(
      mx - 0.008,
      mx + 0.008,
      Y_KIT_TOP - 0.004,
      my - 0.040,
      mz - 0.014,
      mz + 0.014,
      0.002
    );
    saiaTrimParts.push(tagSaiaTrimPart(mBracket, 0x14171c, 'matte'));

    // Pisca Âmbar Envolvente HD 256×256 100% FLUSH (altura 18.3 cm em y = 0.460..0.643 m!)
    saiaTrimParts.push(tagSaiaTrimPart(makeCurvedAmberCorner(side, 0.462, 0.641, 0.72, 0.1, 0.96, 0.9, -0.020), coreDarkHex, 'matte'));
    frontOpticsParts.push(makeCurvedAmberCorner(side, 0.462, 0.641, 0.505, 0.755, 0.745, 0.995, -0.003));
    glassParts.push(makeCurvedAmberCorner(side, 0.460, 0.643, 0.825, 0.04, 0.995, 0.96, 0.000));
    outerOpticsLensesCount++;

    // Faróis de neblina inferiores retangulares HD mais nítidos e brilhantes (x = ±0.56 m, y = 0.225 m, 14.0 × 5.2 cm)
    const zFogF = evalFrontFasciaZ(side * 0.560, 0.235) + 0.038;
    frontOpticsParts.push(
      makeMappedQuad(side * 0.560, 0.225, zFogF + 0.024, 0.140, 0.052, 'front', 0.005, 0.505, 0.495, 0.745)
    );
    glassPart(
      makeMappedQuad(side * 0.560, 0.225, zFogF + 0.020, 0.142, 0.054, 'front', 0.825, 0.06, 0.995, 0.94),
      0.825, 0.06, 0.995, 0.94
    );

    // LANTERNAS TRASEIRAS ENVOLVENTES HD 512×192 ENCORPADAS (S2-C.14: 17.5 cm em y = 0.525..0.700 m!)
    const rTail = 0.072;
    const xTailStraightIn = 0.3435; // junta fina 3.5 mm!
    const xTailCornerEndBot = evalSideX(sRearOpticCut, 0.527);
    const xTailCornerEndTop = evalSideX(sRearOpticCut, 0.698);
    const xTailCornerC = xTailCornerEndTop - rTail;
    const zTailCornerStart = zRearPanel + 0.014;
    const zTailCornerEnd = sToZ(sRearOpticCut);

    const makeWrapRearStrip = (yB: number, yT: number, radialOut: number, u0: number, v0: number, u1: number, v1: number): THREE.BufferGeometry => {
      const rows: Pt3[][] = [];
      for (let k = 0; k < 3; k++) {
        const tx = side * THREE.MathUtils.lerp(xTailStraightIn, xTailCornerC, k / 3);
        const pz = zTailCornerStart + radialOut;
        rows.push([[tx, yB, pz], [tx, yT, pz]]);
      }
      for (let k = 0; k <= 8; k++) {
        const ang = (k / 8) * (Math.PI * 0.5);
        const sinA = Math.sin(ang);
        const cosA = Math.cos(ang);
        const pxB = side * (xTailCornerC + (xTailCornerEndBot - xTailCornerC) * sinA + sinA * radialOut);
        const pxT = side * (xTailCornerC + (xTailCornerEndTop - xTailCornerC) * sinA + sinA * radialOut);
        const pz = zTailCornerStart + (zTailCornerEnd - zTailCornerStart) * (1 - cosA) + cosA * radialOut;
        rows.push([[pxB, yB, pz], [pxT, yT, pz]]);
      }
      const g = orientOutward(buildOrientedQuadStrip(rows, side < 0), [side * 0.35, 0, 0.94]);
      return assignStripAlongUV(g, u0, v0, u1, v1);
    };
    saiaTrimParts.push(tagSaiaTrimPart(makeWrapRearStrip(0.525, 0.700, -0.008, 0.72, 0.1, 0.96, 0.9), coreDarkHex, 'matte'));
    rearOpticsParts.push(makeWrapRearStrip(0.527, 0.698, -0.003, 0.01, 0.01, 0.99, 0.99));
    glassParts.push(makeWrapRearStrip(0.525, 0.700, 0.000, 0.825, 0.04, 0.995, 0.96));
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

  // S2-C.11: PRESERVA as normais analíticas C1 de buildBeveledPatch e as normais slerp da Coluna C!
  // (NUNCA sobrescreve com computeVertexNormals() ou merge destrutivo!)
  const paintGeom = mergeGeometriesUint16(projectPanelUVs(paintParts), false);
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
    rearQuarterTipS: -1.250,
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
      frontLightMat.emissiveIntensity = isShowroom ? 0.55 : 1.10; // S2-C.14: cristal brilhante no showroom / 1.10 pista!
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
