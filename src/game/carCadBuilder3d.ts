import * as THREE from 'three';
import { CAR_BLUEPRINTS_BR, type CarBlueprintSpec } from './carBlueprintsBR';
import { getWorldLightSampleGLSL, rioGlobalLightUniforms } from './rioLightingSystem';

/**
 * Motor Paramétrico Hard-Surface CAD "Chapa Estampada & Pneu-Primeiro" (S2-C.01b)
 *
 * Convenção de eixos do jogo:
 *  - -Z: frente do carro (zFront = -L/2, zFrontAxle = -L/2 + FO)
 *  - +Z: traseira do carro (zRearAxle = zFrontAxle + WB, zRear = +L/2)
 *  - +Y: vertical para cima (asfalto em y = 0.000 m, cubo da roda em yHub = spec.Rw)
 *  - -X: esquerda (motorista), +X: direita (passageiro)
 *
 * Engenharia Hard-Surface Mobile WebGL2:
 *  - ZERO BoxGeometry crua em carroceria, para-choques, estufa, retrovisores, aerofólio ou óptica
 *  - Seções transversais curvas multi-segmento + chanfros (r_shoulder = 0.045 m, r_roof = 0.055 m, r_bumper = 0.14 m)
 *  - Face-Weighted Normals em Float32Array (creaseAngle = 38°) com zero flatShading
 *  - 12 draw calls totais (6 carroceria + 4 rodas/discos giratórios + 2 pinças dianteiras fixas)
 *  - 100% Uint16Array (uint32Count = 0), FrontSide CCW, roughness >= 0.092, clearcoatRoughness >= 0.095
 *  - Vidros mobile escuros reflexivos sem transmission, 0 PointLight, 7 zonas damage-ready (damageWeight = 0 nos arcos)
 */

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
  readonly damageRig: CadDamageRig;
  readonly metrics: CadCarBuildMetrics;
  setReverseLightActive(active: boolean): void;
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
 *  - Solda logicamente posições compartilhadas (tolerância 0.5 mm) entre painéis adjacentes.
 *  - Pondera cada face por (área^1.35 * ângulo interno), fazendo painéis largos (capô, teto, portas)
 *    dominarem os chanfros estreitos sem deformação de reflexo clearcoat.
 *  - Preserva vincos nítidos onde o ângulo diedro excede creaseAngleDeg (padrão 38°) e suaviza
 *    100% dos chanfros arredondados (r_shoulder, r_roof, r_bumper) sem flatShading.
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

  // Passo 1: calcular normais de face, áreas ponderadas e agrupar cantos por posição espacial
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

  // Passo 2: acumular normais face-weighted respeitando creaseAngleDeg e deduplicar vértices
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
 * Constroi um quad-strip lofted orientado garantindo normal externa CCW (FrontSide).
 * Regra da mão direita: dR = row(r+1) - row(r), dC = col(c+1) - col(c).
 *   flipWinding = false -> normal = dR x dC
 *   flipWinding = true  -> normal = dC x dR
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
 * Constroi um prisma chanfrado compacto (ZERO BoxGeometry crua! 28 tris por peça com chanfro real).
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

  // Anel octogonal chanfrado (CCW visto de +Z) em 2 estações longitudinais (28 tris totais com tampas!)
  const w = Math.max(1e-4, hw);
  const h = Math.max(1e-4, hh);
  const c = Math.min(b, w * 0.42, h * 0.42);
  const ring: Pt2[] = [
    [cx - w + c, cy - h],
    [cx + w - c, cy - h],
    [cx + w, cy - h + c],
    [cx + w, cy + h - c],
    [cx + w - c, cy + h],
    [cx - w + c, cy + h],
    [cx - w, cy + h - c],
    [cx - w, cy - h + c],
    [cx - w + c, cy - h],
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
 * Usado para para-choques envolventes em "U" arredondado (r = 0.14 m, 5 segs por canto),
 * friso vermelho GTI contínuo e spoilers com seção vertical boleada.
 *
 * `profile`: pontos [outOffset, y] percorrendo o contorno fechado no sentido:
 *   base-interna -> base-externa -> face-externa (subindo) -> topo-externo -> topo-interno -> base-interna.
 */
function buildPlanarSweepRibbon(
  pathXZ: ReadonlyArray<Pt2>,
  profileOutY: ReadonlyArray<Pt2>,
  capEnds = true
): THREE.BufferGeometry {
  const nPath = pathXZ.length;
  const nProf = profileOutY.length;
  const rows: Pt3[][] = [];

  // Para caminho horário visto de +Y: tangente T = (tx, tz) -> normal externa horizontal N_out = (tz, -tx)!
  // Verificação no centro frontal (indo de -X para +X): T = (+1, 0) -> N_out = (0, -1) (-Z, frente!).
  // Verificação no centro traseiro (indo de +X para -X): T = (-1, 0) -> N_out = (0, +1) (+Z, trás!).
  // Verificação no lado esquerdo (indo de +Z para -Z): T = (0, -1) -> N_out = (-1, 0) (-X, esquerda!).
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
 * Gera curva em "U" arredondada em planta XZ (sentido horário visto de +Y)
 * com 5 segmentos suaves por canto (rCorner = 0.14 m) e leve abaulamento frontal/traseiro!
 */
function buildRoundedUPathXZ(
  halfW: number,
  zEnd: number,
  zTip: number,
  rCorner: number,
  isFront: boolean,
  crownBulge = 0.022
): Pt2[] {
  const pts: Pt2[] = [];
  const cornerSegs = 5;
  const r = Math.min(rCorner, halfW * 0.4, Math.abs(zEnd - zTip) * 0.85);

  if (isFront) {
    // Sentido horário visto de +Y: lado esquerdo (+zEnd -> canto frente-esq) -> frente (-X -> +X) -> lado direito (canto frente-dir -> +zEnd)
    const zCornerC = zTip + r;
    const xCornerL = -(halfW - r);
    const xCornerR = halfW - r;

    // Braço esquerdo (trás para frente)
    pts.push([-halfW, zEnd]);
    pts.push([-halfW, (zEnd + zCornerC) * 0.5]);
    // Canto dianteiro esquerdo (5 segs: ângulo PI -> 1.5*PI no plano XZ)
    for (let k = 0; k <= cornerSegs; k++) {
      const a = Math.PI + (k / cornerSegs) * (Math.PI * 0.5);
      pts.push([xCornerL + Math.cos(a) * r, zCornerC + Math.sin(a) * r]);
    }
    // Face frontal com leve curvatura convexa (-crownBulge em x = 0)
    const frontSegs = 4;
    for (let k = 1; k < frontSegs; k++) {
      const u = k / frontSegs;
      const x = THREE.MathUtils.lerp(xCornerL, xCornerR, u);
      const bulge = Math.sin(u * Math.PI) * crownBulge;
      pts.push([x, zTip - bulge]);
    }
    // Canto dianteiro direito (5 segs: ângulo 1.5*PI -> 2.0*PI)
    for (let k = 0; k <= cornerSegs; k++) {
      const a = Math.PI * 1.5 + (k / cornerSegs) * (Math.PI * 0.5);
      pts.push([xCornerR + Math.cos(a) * r, zCornerC + Math.sin(a) * r]);
    }
    // Braço direito (frente para trás)
    pts.push([halfW, zEnd]);
  } else {
    // Traseira (sentido horário visto de +Y: braço direito -> canto trás-dir -> traseira (+X -> -X) -> canto trás-esq -> braço esquerdo)
    const zCornerC = zTip - r;
    const xCornerR = halfW - r;
    const xCornerL = -(halfW - r);

    pts.push([halfW, zEnd]);
    // Canto traseiro direito (ângulo 0 -> 0.5*PI)
    for (let k = 0; k <= cornerSegs; k++) {
      const a = (k / cornerSegs) * (Math.PI * 0.5);
      pts.push([xCornerR + Math.cos(a) * r, zCornerC + Math.sin(a) * r]);
    }
    // Face traseira com leve curvatura convexa (+crownBulge em x = 0)
    const rearSegs = 4;
    for (let k = 1; k < rearSegs; k++) {
      const u = k / rearSegs;
      const x = THREE.MathUtils.lerp(xCornerR, xCornerL, u);
      const bulge = Math.sin(u * Math.PI) * crownBulge;
      pts.push([x, zTip + bulge]);
    }
    // Canto traseiro esquerdo (ângulo 0.5*PI -> PI)
    for (let k = 0; k <= cornerSegs; k++) {
      const a = Math.PI * 0.5 + (k / cornerSegs) * (Math.PI * 0.5);
      pts.push([xCornerL + Math.cos(a) * r, zCornerC + Math.sin(a) * r]);
    }
    pts.push([-halfW, zEnd]);
  }

  return pts;
}

/**
 * Perfil vertical boleado (6 pontos arredondados, r = 0.024 m) para para-choques envolventes.
 */
function buildRoundedBumperProfile(yBot: number, yTop: number, depth: number, rVert = 0.024): Pt2[] {
  const r = Math.min(rVert, (yTop - yBot) * 0.32, depth * 0.45);
  return [
    [-depth, yBot + r * 0.25],
    [-r * 0.6, yBot],
    [r * 0.85, yBot + r * 0.95],
    [r * 0.95, yTop - r * 0.95],
    [-r * 0.6, yTop],
    [-depth, yTop - r * 0.25],
  ];
}

// ============================================================================
// 2. TEXTURAS PROCEDURAIS ZERO-404 (PBR RODA ORBITAL, ÓPTICA 3D, PLACA ILUMINADA)
// ============================================================================

interface ProceduralTextureBundle {
  wheelMap: THREE.CanvasTexture;
  wheelRoughMap: THREE.CanvasTexture;
  wheelMetalMap: THREE.CanvasTexture;
  badgesAtlas: THREE.CanvasTexture;
  badgesEmissiveAtlas: THREE.CanvasTexture;
  frontOpticsMap: THREE.CanvasTexture;
  frontOpticsEmissiveMap: THREE.CanvasTexture;
  rearOpticsMap: THREE.CanvasTexture;
  rearOpticsEmissiveMap: THREE.CanvasTexture;
  dispose(): void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D | null] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function createProceduralCarTextures(
  plateText: string,
  maxAnisotropy: number
): ProceduralTextureBundle {
  const aniso = Math.max(1, Math.min(4, maxAnisotropy));

  // --- A. Wheel PBR Atlas (512x256):
  //     [u: 0.00..0.50] = Matte rubber tire tread & bulged sidewall (#191b1f, rough 0.78, metal 0.0)
  //     [u: 0.50..0.82] = Machined silver Orbital 14" alloy (#b8bec7, rough 0.24, metal 0.82)
  //     [u: 0.82..1.00] = Ventilated brushed steel brake rotor (rough 0.32, metal 0.84)
  const [wMapC, wMapCtx] = makeCanvas(512, 256);
  const [wRoughC, wRoughCtx] = makeCanvas(512, 256);
  const [wMetalC, wMetalCtx] = makeCanvas(512, 256);

  if (wMapCtx && wRoughCtx && wMetalCtx) {
    // 1. Pneu borracha fosca com sulcos circunferenciais e parede lateral moldada
    wMapCtx.fillStyle = '#191b1f';
    wMapCtx.fillRect(0, 0, 256, 256);
    wMapCtx.fillStyle = '#111317';
    for (let x = 22; x < 176; x += 26) {
      wMapCtx.fillRect(x, 0, 7, 256);
    }
    wMapCtx.strokeStyle = '#272b32';
    wMapCtx.lineWidth = 3;
    wMapCtx.strokeRect(186, 10, 60, 236);

    wRoughCtx.fillStyle = 'rgb(200,200,200)'; // roughness ~0.78
    wRoughCtx.fillRect(0, 0, 256, 256);
    wMetalCtx.fillStyle = 'rgb(0,0,0)';
    wMetalCtx.fillRect(0, 0, 256, 256);

    // 2. Orbital / Acapulco 14" Liga Leve Diamantada (#b8bec7)
    const alloyGrad = wMapCtx.createLinearGradient(256, 0, 420, 256);
    alloyGrad.addColorStop(0, '#aeb6c0');
    alloyGrad.addColorStop(0.5, '#d2d8e0');
    alloyGrad.addColorStop(1, '#9ca4af');
    wMapCtx.fillStyle = alloyGrad;
    wMapCtx.fillRect(256, 0, 164, 184);
    // Cavidade escura atrás dos raios Orbital
    wMapCtx.fillStyle = '#1d2128';
    wMapCtx.fillRect(256, 184, 164, 72);

    wRoughCtx.fillStyle = 'rgb(62,62,62)'; // roughness ~0.24 (>= 0.092!)
    wRoughCtx.fillRect(256, 0, 164, 184);
    wRoughCtx.fillStyle = 'rgb(150,150,150)';
    wRoughCtx.fillRect(256, 184, 164, 72);

    wMetalCtx.fillStyle = 'rgb(210,210,210)'; // metalness ~0.82
    wMetalCtx.fillRect(256, 0, 164, 184);
    wMetalCtx.fillStyle = 'rgb(84,84,84)';
    wMetalCtx.fillRect(256, 184, 164, 72);

    // 3. Disco de freio aço escovado
    wMapCtx.fillStyle = '#8b939e';
    wMapCtx.fillRect(420, 0, 92, 256);
    wMapCtx.strokeStyle = '#68707a';
    wMapCtx.lineWidth = 2;
    for (let y = 8; y < 256; y += 9) {
      wMapCtx.beginPath();
      wMapCtx.moveTo(420, y);
      wMapCtx.lineTo(512, y);
      wMapCtx.stroke();
    }
    wRoughCtx.fillStyle = 'rgb(82,82,82)'; // roughness ~0.32
    wRoughCtx.fillRect(420, 0, 92, 256);
    wMetalCtx.fillStyle = 'rgb(214,214,214)'; // metalness ~0.84
    wMetalCtx.fillRect(420, 0, 92, 256);
  }

  const wheelMap = new THREE.CanvasTexture(wMapC);
  wheelMap.colorSpace = THREE.SRGBColorSpace;
  wheelMap.anisotropy = aniso;
  const wheelRoughMap = new THREE.CanvasTexture(wRoughC);
  wheelRoughMap.colorSpace = THREE.NoColorSpace;
  const wheelMetalMap = new THREE.CanvasTexture(wMetalC);
  wheelMetalMap.colorSpace = THREE.NoColorSpace;

  // --- B. Badges, Classic Illuminated Brazilian Plate & Brushed Steel Exhaust Atlas (512x256):
  //     Top left    [v: 0.5..1.0, u: 0.00..0.72] = Classic gray Brazilian plate "GTI-1993" (with subtle warm night plate-light gradient in emissive!)
  //     Top right   [v: 0.5..1.0, u: 0.72..1.00] = Chrome circular VW grille emblem
  //     Bottom left [v: 0.0..0.5, u: 0.00..0.44] = Red/chrome "GTI" grille/tail badge
  //     Bottom mid  [v: 0.0..0.5, u: 0.44..0.78] = Brushed steel exhaust / parabolic reflector chrome
  //     Bottom right[v: 0.0..0.5, u: 0.78..1.00] = Hollow dark exhaust inner bore
  const [badgeC, bCtx] = makeCanvas(512, 256);
  const [badgeEmC, bEmCtx] = makeCanvas(512, 256);
  if (bCtx && bEmCtx) {
    // 1. Placa brasileira cinza alumínio anos 90
    bCtx.fillStyle = '#d3d8de';
    bCtx.fillRect(0, 0, 368, 128);
    bCtx.strokeStyle = '#1a1e24';
    bCtx.lineWidth = 7;
    bCtx.strokeRect(6, 6, 356, 116);
    bCtx.fillStyle = '#252a32';
    bCtx.font = 'bold 18px monospace';
    bCtx.textAlign = 'center';
    bCtx.textBaseline = 'middle';
    bCtx.fillText('RJ · RIO DE JANEIRO', 184, 28);
    bCtx.fillStyle = '#111418';
    bCtx.font = '900 58px monospace';
    bCtx.fillText(plateText, 184, 80);

    // Emissive map: somente a placa recebe iluminação suave de cima para baixo (luz de placa noturna real!)
    bEmCtx.fillStyle = '#000000';
    bEmCtx.fillRect(0, 0, 512, 256);
    const pGlow = bEmCtx.createLinearGradient(0, 0, 0, 128);
    pGlow.addColorStop(0.0, '#fff4dc');
    pGlow.addColorStop(0.45, '#d8cba8');
    pGlow.addColorStop(1.0, '#6a624f');
    bEmCtx.fillStyle = pGlow;
    bEmCtx.fillRect(10, 10, 348, 108);
    // Letras escuras mantêm contraste nítido mesmo iluminadas!
    bEmCtx.fillStyle = '#0a0c10';
    bEmCtx.font = 'bold 18px monospace';
    bEmCtx.textAlign = 'center';
    bEmCtx.textBaseline = 'middle';
    bEmCtx.fillText('RJ · RIO DE JANEIRO', 184, 28);
    bEmCtx.font = '900 58px monospace';
    bEmCtx.fillText(plateText, 184, 80);

    // 2. Emblema circular VW cromado
    bCtx.fillStyle = '#15181e';
    bCtx.fillRect(368, 0, 144, 128);
    bCtx.strokeStyle = '#eef2f6';
    bCtx.lineWidth = 8;
    bCtx.beginPath();
    bCtx.arc(440, 64, 48, 0, Math.PI * 2);
    bCtx.stroke();
    bCtx.beginPath();
    bCtx.moveTo(416, 28);
    bCtx.lineTo(440, 62);
    bCtx.lineTo(464, 28);
    bCtx.moveTo(410, 46);
    bCtx.lineTo(428, 96);
    bCtx.lineTo(440, 72);
    bCtx.lineTo(452, 96);
    bCtx.lineTo(470, 46);
    bCtx.stroke();

    // 3. Badge vermelho/prata GTI
    bCtx.fillStyle = '#171a20';
    bCtx.fillRect(0, 128, 226, 128);
    bCtx.fillStyle = '#d91e26';
    bCtx.font = '900 italic 64px sans-serif';
    bCtx.fillText('GTI', 113, 194);
    bCtx.strokeStyle = '#eef2f6';
    bCtx.lineWidth = 3;
    bCtx.strokeText('GTI', 113, 194);

    // 4. Aço escovado / cromo parabólico (escape & refletores)
    const chGrad = bCtx.createLinearGradient(226, 128, 400, 256);
    chGrad.addColorStop(0, '#c0c8d2');
    chGrad.addColorStop(0.5, '#f2f6fa');
    chGrad.addColorStop(1, '#8e97a3');
    bCtx.fillStyle = chGrad;
    bCtx.fillRect(226, 128, 174, 128);

    // 5. Interior preto oco da ponteira de escape
    bCtx.fillStyle = '#090a0d';
    bCtx.fillRect(400, 128, 112, 128);
  }
  const badgesAtlas = new THREE.CanvasTexture(badgeC);
  badgesAtlas.colorSpace = THREE.SRGBColorSpace;
  badgesAtlas.anisotropy = aniso;

  const badgesEmissiveAtlas = new THREE.CanvasTexture(badgeEmC);
  badgesEmissiveAtlas.colorSpace = THREE.SRGBColorSpace;
  badgesEmissiveAtlas.anisotropy = aniso;

  // --- C. Front 3D Optics Atlas (256x128):
  //     [u: 0.00..0.48] = Fluted glass main headlamp (dark bezel + bright parabolic hot-spot + glass flutes)
  //     [u: 0.48..0.68] = Auxiliary driving lamp ("milha")
  //     [u: 0.68..0.85] = Wrap-around crystal-amber corner turn signal (#f0a030)
  //     [u: 0.85..1.00] = Lower rectangular fog light + overhead plate lamp strip
  const [fOptC, fCtx] = makeCanvas(256, 128);
  const [fEmC, fEmCtx] = makeCanvas(256, 128);
  if (fCtx && fEmCtx) {
    // 1. Farol principal chinesinha com refletor parabólico profundo + ranhuras verticais de vidro
    fCtx.fillStyle = '#181c22';
    fCtx.fillRect(0, 0, 123, 128);
    const hGrad = fCtx.createRadialGradient(62, 64, 6, 62, 64, 58);
    hGrad.addColorStop(0.0, '#ffffff');
    hGrad.addColorStop(0.38, '#f8efd8');
    hGrad.addColorStop(0.75, '#a4b0be');
    hGrad.addColorStop(1.0, '#363e4a');
    fCtx.fillStyle = hGrad;
    fCtx.fillRect(5, 6, 113, 116);
    fCtx.strokeStyle = 'rgba(42, 52, 66, 0.34)';
    fCtx.lineWidth = 2;
    for (let x = 12; x < 116; x += 8) {
      fCtx.beginPath();
      fCtx.moveTo(x, 6);
      fCtx.lineTo(x, 122);
      fCtx.stroke();
    }

    // Emissivo equilibrado (foco central parabólico quente, bordas em vidro frio -> ZERO bloco bege sólido!)
    fEmCtx.fillStyle = '#08090c';
    fEmCtx.fillRect(0, 0, 256, 128);
    const hEm = fEmCtx.createRadialGradient(62, 64, 4, 62, 64, 54);
    hEm.addColorStop(0.0, '#fff6e0');
    hEm.addColorStop(0.42, '#f2d9a8');
    hEm.addColorStop(0.82, '#5a4e3a');
    hEm.addColorStop(1.0, '#101216');
    fEmCtx.fillStyle = hEm;
    fEmCtx.fillRect(5, 6, 113, 116);

    // 2. Farol de milha junto à grade
    const mGrad = fCtx.createRadialGradient(148, 64, 5, 148, 64, 30);
    mGrad.addColorStop(0.0, '#fffdf6');
    mGrad.addColorStop(0.65, '#c6cdd6');
    mGrad.addColorStop(1.0, '#303742');
    fCtx.fillStyle = mGrad;
    fCtx.fillRect(123, 0, 51, 128);
    const mEm = fEmCtx.createRadialGradient(148, 64, 4, 148, 64, 28);
    mEm.addColorStop(0.0, '#fff4d8');
    mEm.addColorStop(0.6, '#b8a074');
    mEm.addColorStop(1.0, '#16181c');
    fEmCtx.fillStyle = mEm;
    fEmCtx.fillRect(125, 6, 47, 116);

    // 3. Pisca de canto envolvente âmbar/cristal (#f0a030)
    const aGrad = fCtx.createLinearGradient(174, 0, 218, 128);
    aGrad.addColorStop(0.0, '#ffd068');
    aGrad.addColorStop(0.5, '#f0a030');
    aGrad.addColorStop(1.0, '#b86814');
    fCtx.fillStyle = aGrad;
    fCtx.fillRect(174, 0, 44, 128);
    fCtx.strokeStyle = 'rgba(80, 40, 5, 0.35)';
    fCtx.lineWidth = 2;
    for (let y = 14; y < 120; y += 16) {
      fCtx.beginPath();
      fCtx.moveTo(174, y);
      fCtx.lineTo(218, y);
      fCtx.stroke();
    }
    fEmCtx.fillStyle = '#c87216';
    fEmCtx.fillRect(178, 10, 36, 108);

    // 4. Neblina inferior retangular + faixa de luz de placa
    const fogGrad = fCtx.createRadialGradient(237, 64, 4, 237, 64, 24);
    fogGrad.addColorStop(0.0, '#fff6dc');
    fogGrad.addColorStop(0.7, '#d8c494');
    fogGrad.addColorStop(1.0, '#3a352c');
    fCtx.fillStyle = fogGrad;
    fCtx.fillRect(218, 0, 38, 128);
    fEmCtx.fillStyle = '#ecd29e';
    fEmCtx.fillRect(221, 10, 32, 108);
  }
  const frontOpticsMap = new THREE.CanvasTexture(fOptC);
  frontOpticsMap.colorSpace = THREE.SRGBColorSpace;
  frontOpticsMap.anisotropy = aniso;

  const frontOpticsEmissiveMap = new THREE.CanvasTexture(fEmC);
  frontOpticsEmissiveMap.colorSpace = THREE.SRGBColorSpace;
  frontOpticsEmissiveMap.anisotropy = aniso;

  // --- D. Rear 3-Zone Smoked Gol GTI Taillight Atlas (256x128):
  //     Top zone    (y: 0..56)  = Dark smoked upper band (inner crystal reverse + outer smoked amber turn)
  //     Divider rib (y: 56..66) = Crisp black horizontal housing partition
  //     Bottom zone (y: 66..128)= Rich translucent ruby-red running/brake chambers with internal dividers
  const [rOptC, rCtx] = makeCanvas(256, 128);
  const [rEmC, rEmCtx] = makeCanvas(256, 128);
  if (rCtx && rEmCtx) {
    // Fundo fumê escuro na metade superior
    rCtx.fillStyle = '#202026';
    rCtx.fillRect(0, 0, 256, 56);
    // Ré cristal fumê (lado interno) + seta âmbar fumê (canto externo)
    rCtx.fillStyle = '#585f6a';
    rCtx.fillRect(8, 7, 134, 42);
    rCtx.fillStyle = '#624826';
    rCtx.fillRect(150, 7, 98, 42);
    // Friso divisor horizontal preto
    rCtx.fillStyle = '#0c0e12';
    rCtx.fillRect(0, 56, 256, 10);
    // Faixa inferior rubi translúcida com textura prismática horizontal
    const rubGrad = rCtx.createLinearGradient(0, 66, 0, 128);
    rubGrad.addColorStop(0.0, '#d81626');
    rubGrad.addColorStop(0.5, '#ff2234');
    rubGrad.addColorStop(1.0, '#960a16');
    rCtx.fillStyle = rubGrad;
    rCtx.fillRect(0, 66, 256, 62);
    rCtx.strokeStyle = 'rgba(32, 4, 8, 0.34)';
    rCtx.lineWidth = 3;
    for (let y = 76; y < 124; y += 11) {
      rCtx.beginPath();
      rCtx.moveTo(0, y);
      rCtx.lineTo(256, y);
      rCtx.stroke();
    }
    // Divisórias internas e moldura fina perimetral
    rCtx.strokeStyle = '#0f1116';
    rCtx.lineWidth = 5;
    rCtx.strokeRect(3, 3, 250, 122);
    rCtx.beginPath();
    rCtx.moveTo(146, 4);
    rCtx.lineTo(146, 56);
    rCtx.moveTo(86, 66);
    rCtx.lineTo(86, 128);
    rCtx.moveTo(172, 66);
    rCtx.lineTo(172, 128);
    rCtx.stroke();

    // Emissive map: topo fumê bem discreto, base rubi saturada com divisórias escuras reais!
    rEmCtx.fillStyle = '#0e0b0d';
    rEmCtx.fillRect(0, 0, 256, 66);
    rEmCtx.fillStyle = '#ff1c2e';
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

  return {
    wheelMap,
    wheelRoughMap,
    wheelMetalMap,
    badgesAtlas,
    badgesEmissiveAtlas,
    frontOpticsMap,
    frontOpticsEmissiveMap,
    rearOpticsMap,
    rearOpticsEmissiveMap,
    dispose() {
      wheelMap.dispose();
      wheelRoughMap.dispose();
      wheelMetalMap.dispose();
      badgesAtlas.dispose();
      badgesEmissiveAtlas.dispose();
      frontOpticsMap.dispose();
      frontOpticsEmissiveMap.dispose();
      rearOpticsMap.dispose();
      rearOpticsEmissiveMap.dispose();
    },
  };
}

// ============================================================================
// 3. SHADER NOTURNO NA LATARIA (uWorldLightMap + RIM-LIGHT FRESNEL DO CÉU/MAR)
// ============================================================================

function applyCarWorldLightmapBath<T extends THREE.MeshStandardMaterial>(
  mat: T,
  cacheKey: string,
  diffuseGain: number,
  specSheenGain: number,
  skyRimGain: number,
  shadowAmbientLift: number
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
        varying mediump vec3 vCadWorldNormal;`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vCadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vCadWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform mediump vec3 uMoonDir;
        varying highp vec3 vCadWorldPos;
        varying mediump vec3 vCadWorldNormal;
        ${getWorldLightSampleGLSL()}`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          mediump vec3 cadN = normalize(vCadWorldNormal);
          mediump vec3 cadV = normalize(cameraPosition - vCadWorldPos);
          mediump vec3 lampDirWS;
          mediump vec3 wLight = rioSampleWorldLightColorAndDirWS(vCadWorldPos.xz, lampDirWS);

          // 1. Banho dinâmico de uWorldLightMap (luz âmbar dos postes da Orla correndo pelo capô, teto e portas)
          mediump float upWrap = clamp(cadN.y * 0.48 + 0.62, 0.28, 1.0);
          mediump float ndl = clamp(dot(cadN, lampDirWS) * 0.55 + 0.45, 0.28, 1.0);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * wLight * (upWrap * ndl * ${diffuseGain.toFixed(3)});

          // 2. Preenchimento noturno suave do céu/horizonte na face sombreada (fim do bloco #000000 voltado pro mar!)
          mediump float skyHem = clamp(cadN.y * 0.45 + 0.55, 0.25, 1.0);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.11, 0.16, 0.26) * (skyHem * ${shadowAmbientLift.toFixed(3)});

          // 3. Reflexo especular líquido dos postes e do luar nos chanfros arredondados (r_shoulder / r_roof)
          mediump vec3 H = normalize(lampDirWS + cadV);
          mediump float coatSpec = pow(max(dot(cadN, H), 0.0), 28.0);
          mediump vec3 Hmoon = normalize(normalize(uMoonDir) + cadV);
          mediump float moonSpec = pow(max(dot(cadN, Hmoon), 0.0), 38.0);
          mediump float ndv = clamp(dot(cadN, cadV), 0.0, 1.0);
          mediump float fresSoft = pow(1.0 - ndv, 3.2);
          reflectedLight.indirectSpecular += wLight * (coatSpec * ${specSheenGain.toFixed(3)} + fresSoft * ${(specSheenGain * 0.28).toFixed(3)});
          reflectedLight.indirectSpecular += vec3(0.45, 0.62, 0.88) * (moonSpec * ${(specSheenGain * 0.45).toFixed(3)});

          // 4. Rim-light Fresnel noturno suave do céu/horizonte desenhando os chanfros na sombra
          reflectedLight.indirectSpecular += vec3(0.20, 0.30, 0.48) * (fresSoft * ${skyRimGain.toFixed(3)});
        }`
      );
  };
  return mat;
}

// ============================================================================
// 4. GERADOR PNEU-PRIMEIRO: PNEU BOLEADO (12 PTS) + RODA ORBITAL 14" CÔNCAVA
// ============================================================================

/**
 * Constrói uma roda 3D giratória (1 único draw call por roda):
 *  - Pneu LatheGeometry de 12 pontos com banda levemente convexa, ombros arredondados e flancos abaulados
 *    (yMin local = -Rw -> yMin mundo = 0.000 m exato!)
 *  - Roda 14" Orbital / Acapulco com tala côncava real (0.045 m), 5 raios chanfrados, 4 parafusos e calota VW
 *  - Disco de freio ventilado giratório (dianteira) ou tambor metálico (traseira)
 */
function buildOrbitalWheelAssemblyGeom(
  spec: CarBlueprintSpec,
  sideSign: -1 | 1,
  isFront: boolean
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const Rw = spec.Rw; // 0.2888 m no Gol GTI
  const halfW = spec.Wt * 0.5; // 0.0925 m
  const rRim = 0.1778; // Aro 14" exato (355.6 mm dia -> r = 0.1778 m)
  const rBead = rRim * 0.935;
  const sideBulgeW = halfW * 1.03;

  // 1. Perfil realista de 12 pontos exatos do pneu (banda convexa + ombros boleados + flancos abaulados)
  //    16 segmentos radiais (múltiplo de 4!) -> vértice crava EXATO em y = -Rw => yTireMin === 0.00000 m!
  const tireProfile: THREE.Vector2[] = [
    new THREE.Vector2(rBead, -halfW * 0.86),
    new THREE.Vector2(rRim * 1.02, -halfW * 0.95),
    new THREE.Vector2(rRim + (Rw - rRim) * 0.46, -sideBulgeW),
    new THREE.Vector2(Rw - 0.022, -halfW * 0.96),
    new THREE.Vector2(Rw - 0.006, -halfW * 0.76),
    new THREE.Vector2(Rw, -halfW * 0.24), // coroa convexa exata em Rw -> yMin = 0.00000 m!
    new THREE.Vector2(Rw, halfW * 0.24),
    new THREE.Vector2(Rw - 0.006, halfW * 0.76),
    new THREE.Vector2(Rw - 0.022, halfW * 0.96),
    new THREE.Vector2(rRim + (Rw - rRim) * 0.46, sideBulgeW),
    new THREE.Vector2(rRim * 1.02, halfW * 0.95),
    new THREE.Vector2(rBead, halfW * 0.86),
  ];
  const tireGeo = new THREE.LatheGeometry(tireProfile, 16);
  tireGeo.rotateZ(-Math.PI * 0.5); // eixo de rotação = X
  parts.push(setGeometryUvRect(tireGeo, 0.02, 0.02, 0.48, 0.98));

  // 2. Aro metálico externo 14" com tala côncava real de 0.045 m (stepped lip + concave barrel)
  const outerRimX = halfW * 0.90;
  const dishX = outerRimX - 0.045; // profundidade real de tala côncava = 45 mm!
  const rimProfile: THREE.Vector2[] = [
    new THREE.Vector2(rRim * 1.01, outerRimX),
    new THREE.Vector2(rRim * 0.95, outerRimX + 0.004),
    new THREE.Vector2(rRim * 0.88, dishX + 0.010),
    new THREE.Vector2(rRim * 0.825, dishX),
  ];
  const rimGeo = new THREE.LatheGeometry(rimProfile, 16);
  rimGeo.rotateZ(sideSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  parts.push(setGeometryUvRect(rimGeo, 0.52, 0.34, 0.80, 0.96));

  // 3. Fundo escuro interno da cavidade (contraste real atrás das 5 aberturas Orbital)
  const pocketDisk = new THREE.CircleGeometry(rRim * 0.84, 10);
  pocketDisk.rotateY(sideSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
  pocketDisk.translate(sideSign * (dishX - 0.010), 0, 0);
  parts.push(setGeometryUvRect(pocketDisk, 0.54, 0.02, 0.78, 0.24));

  // 4. Prato central côncavo + calota central VW da Orbital 14"
  const centerDish = new THREE.CylinderGeometry(rRim * 0.41, rRim * 0.49, 0.024, 8);
  centerDish.rotateZ(sideSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  centerDish.translate(sideSign * (dishX + 0.014), 0, 0);
  parts.push(setGeometryUvRect(centerDish, 0.54, 0.40, 0.78, 0.94));

  const hubCap = new THREE.CylinderGeometry(rRim * 0.18, rRim * 0.21, 0.014, 8);
  hubCap.rotateZ(sideSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  hubCap.translate(sideSign * (dishX + 0.027), 0, 0);
  parts.push(setGeometryUvRect(hubCap, 0.58, 0.48, 0.74, 0.88));

  // 4 parafusos visíveis ao redor da calota central (padrão 4x100 VW!)
  for (let b = 0; b < 4; b++) {
    const ba = (b / 4) * Math.PI * 2 + Math.PI * 0.25;
    const bolt = new THREE.CylinderGeometry(0.0085, 0.0085, 0.012, 4, 1, false);
    bolt.rotateZ(Math.PI * 0.5);
    bolt.translate(sideSign * (dishX + 0.026), Math.sin(ba) * 0.052, Math.cos(ba) * 0.052);
    parts.push(setGeometryUvRect(bolt, 0.56, 0.44, 0.76, 0.90));
  }

  // 5. Os 5 blocos/raios chanfrados icônicos da Orbital 14" (prisma chanfrado — ZERO BoxGeometry!)
  const spokeCount = 5;
  for (let s = 0; s < spokeCount; s++) {
    const ang = (s / spokeCount) * Math.PI * 2;
    const spoke = buildChamferedPrismBounds(
      sideSign > 0 ? dishX - 0.004 : -(dishX + 0.022),
      sideSign > 0 ? dishX + 0.022 : -(dishX - 0.004),
      rRim * 0.40,
      rRim * 0.88,
      -rRim * 0.145,
      rRim * 0.145,
      0.007
    );
    spoke.rotateX(ang);
    parts.push(setGeometryUvRect(spoke, 0.54, 0.42, 0.78, 0.94));
  }

  // 6. Disco de freio ventilado giratório (dianteira) ou tambor metálico (traseira)
  const rRotor = isFront ? rRim * 0.77 : rRim * 0.68;
  const rotorThick = isFront ? 0.022 : 0.040;
  const rotorX = sideSign * (isFront ? halfW * 0.10 : halfW * 0.06);
  const rotor = new THREE.CylinderGeometry(rRotor, rRotor, rotorThick, 8);
  rotor.rotateZ(Math.PI * 0.5);
  rotor.translate(rotorX, 0, 0);
  parts.push(setGeometryUvRect(rotor, 0.84, 0.06, 0.98, 0.94));

  const hubBell = new THREE.CylinderGeometry(rRim * 0.34, rRim * 0.37, halfW * 0.64, 6, 1, true);
  hubBell.rotateZ(Math.PI * 0.5);
  hubBell.translate(-sideSign * (halfW * 0.20), 0, 0);
  parts.push(setGeometryUvRect(hubBell, 0.84, 0.08, 0.98, 0.92));

  return mergeGeometriesUint16(parts, false);
}

/**
 * Pinça de freio metálica fixa chanfrada (montada no steerPivot, FORA do spinPivot -> esterça ±28°, NUNCA gira!).
 */
function buildFixedBrakeCaliperGeom(spec: CarBlueprintSpec, sideSign: -1 | 1): THREE.BufferGeometry {
  const rRim = 0.1778;
  const halfW = spec.Wt * 0.5;
  const calX = sideSign * (halfW * 0.14);
  const parts: THREE.BufferGeometry[] = [
    buildChamferedPrismBounds(calX - 0.028, calX + 0.028, -0.062, 0.062, rRim * 0.45, rRim * 0.82, 0.008),
    buildChamferedPrismBounds(calX - 0.032, calX + 0.032, -0.032, 0.032, rRim * 0.60, rRim * 0.84, 0.006),
  ];
  return mergeGeometriesUint16(parts, false);
}

// ============================================================================
// 5. ENVELOPE DE ARCO VARRIDO A ±28° + ZONAS ESTRUTURAIS DAMAGE-READY
// ============================================================================

interface ArchEnvelope {
  readonly zFrontAxle: number;
  readonly zRearAxle: number;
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
  const yHub = spec.Rw;
  // R_arch = Rw + 0.044 m (0.3328 m no Gol GTI); centro elevado +0.025 m garante folga positiva > 22 mm a ±28° + 35 mm compressão!
  const archRadiusM = spec.Rw + 0.044;
  const archCenterY = yHub + 0.025;
  const steerRad = THREE.MathUtils.degToRad(spec.telemetry.maxSteerDeg);
  const minInnerTireX =
    spec.TrF * 0.5 - (spec.Wt * 0.5) * Math.cos(steerRad) - spec.Rw * Math.sin(steerRad);
  const xWellInner = Math.max(0.34, minInnerTireX - 0.034);

  // Verificação geométrica analítica da folga mínima pneu-arco em esterçamento máximo ±28° (radial e lateral)
  const tireTopZSteered = spec.Rw * Math.cos(steerRad) + (spec.Wt * 0.5) * Math.sin(steerRad);
  const radialClearance = archRadiusM - Math.max(spec.Rw, tireTopZSteered);
  const lateralInnerClearance = minInnerTireX - xWellInner;
  const minArchClearanceSteer28M = Math.min(radialClearance, lateralInnerClearance);

  return {
    zFrontAxle,
    zRearAxle,
    yHub,
    archCenterY,
    archRadiusM,
    xWellInner,
    minArchClearanceSteer28M,
  };
}

function evalArchCutoutY(z: number, arch: ArchEnvelope, sillY: number): number {
  let yOut = sillY;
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

/**
 * Classifica cada vértice nas 7 zonas estruturais damage-ready e crava damageWeight = 0
 * em todos os vértices das bordas dos arcos de roda e suportes de suspensão.
 */
function attachDamageZoneAttributes(
  geom: THREE.BufferGeometry,
  spec: CarBlueprintSpec,
  arch: ArchEnvelope,
  yBelt: number,
  meshKey: string,
  restMap: Map<string, Float32Array>,
  zoneCounts: Record<CarDamageZoneName, number>
): number {
  const pos = geom.getAttribute('position');
  const count = pos.count;
  const zoneIds = new Float32Array(count);
  const weights = new Float32Array(count);
  restMap.set(meshKey, new Float32Array(pos.array));

  const zWindshieldBase = -spec.L * 0.5 + spec.L * spec.antiClone.hoodLengthRatio;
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
    } else if (z <= zWindshieldBase && y >= yBelt - 0.12) {
      zoneName = 'hood';
      w = 0.72;
    } else if (y >= yBelt + 0.22) {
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
// 6. CONSTRUTOR COMPLETO HARD-SURFACE DO #1 VW GOL GTI QUADRADO 1993
// ============================================================================

export function buildCadCar3D(
  spec: CarBlueprintSpec = CAR_BLUEPRINTS_BR.gol_gti_1993,
  options: CadCarBuildOptions = {}
): CadCarRig3D {
  const colorIdx = THREE.MathUtils.clamp(options.colorIndex ?? 0, 0, spec.colors.length - 1);
  const paintHex = new THREE.Color(spec.colors[colorIdx].hex).getHex();
  const accentHex = 0xd41c24; // Friso vermelho GTI clássico
  const claddingHex = 0x262930; // Cinza-grafite acetinado (NUNCA #000000!)
  const rubberHex = 0x15171b; // Guarnição de borracha fosca dos vidros
  const spoilerHex = 0x1f2228; // Poliuretano cinza-grafite escuro do aerofólio

  const arch = computeArchEnvelope(spec);
  const L = spec.L; // 3.849 m
  const W = spec.W; // 1.601 m
  const H = spec.H; // 1.350 m
  const halfW = W * 0.5; // 0.8005 m
  const zFront = -L * 0.5; // -1.9245 m
  const zRear = L * 0.5; // +1.9245 m
  const sillY = spec.GC; // 0.130 m (caixa de ar recolhida embaixo)

  // ---- PROPORÇÕES REAIS DE ESTUFA & CHAPA ESTAMPADA (GOL GTI 1993 "CHINESINHA") ----
  const yBelt = 0.795; // ~58.9% de H -> fim da estufa alta de van!
  const yRoofEdge = 1.318;
  const yRoofCenter = H; // 1.350 m exato (+0.032 m coroamento transversal!)
  const xGlassBase = 0.745; // base dos vidros acompanha ombro interno
  const xRoofEdge = 0.640; // W_roof / W = 1.280 / 1.601 = 0.800 (tumblehome esportivo real!)
  const rShoulder = 0.045; // chanfro arredondado de 3 segmentos lateral -> ombro/capô
  const rRoof = 0.055; // chanfro arredondado de 3 segmentos colunas -> teto
  const rBumper = 0.140; // quinas arredondadas em planta nos para-choques em "U" (5 segs)

  // Estações longitudinais principais da carroceria BX:
  const zNose = zFront + 0.068; // -1.8565 m (testa dianteira chinesinha)
  const zHoodLip = zFront + 0.106; // -1.8185 m (fim do raio frontal r = 0.038 m do capô)
  const zCowl = zFront + L * spec.antiClone.hoodLengthRatio; // -0.8083 m (base do para-brisa)
  const aPillarAngleRad = THREE.MathUtils.degToRad(49); // Coluna A ~49°
  const aPillarRun = (yRoofEdge - yBelt) / Math.tan(aPillarAngleRad); // ~0.455 m
  const zRoofFront = zCowl + aPillarRun; // ~ -0.353 m
  const zTailTop = zRear - 0.118; // +1.8065 m (base do vidro traseiro / topo da tampa)
  const cPillarAngleRad = THREE.MathUtils.degToRad(56); // Vidro traseiro ~56°
  const cPillarRun = (yRoofEdge - yBelt) / Math.tan(cPillarAngleRad); // ~0.353 m
  const zRoofRear = zTailTop - cPillarRun; // ~ +1.454 m
  const zTailBelt = zRear - 0.068; // +1.8565 m

  const texBundle = createProceduralCarTextures(spec.defaultPlateText, options.maxAnisotropy ?? 4);

  // ---- MATERIAIS MOBILE WEBGL2 (roughness >= 0.092, clearcoatRoughness >= 0.095, 0 transmission) ----
  const paintMaterial = applyCarWorldLightmapBath(
    new THREE.MeshPhysicalMaterial({
      color: paintHex,
      roughness: 0.22,
      metalness: 0.28,
      clearcoat: 1.0,
      clearcoatRoughness: 0.098,
      envMapIntensity: 1.25,
      side: THREE.FrontSide,
    }),
    'cad_car_paint_studio_v3',
    0.66,
    0.38,
    0.48,
    0.55
  );

  const glassMaterial = applyCarWorldLightmapBath(
    new THREE.MeshStandardMaterial({
      color: 0x0b1420,
      roughness: 0.10,
      metalness: 0.18,
      envMapIntensity: 1.15,
      side: THREE.FrontSide,
    }),
    'cad_car_glass_mobile_v3',
    0.10,
    0.46,
    0.42,
    0.18
  );

  const trimMatteMaterial = applyCarWorldLightmapBath(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.56,
      metalness: 0.06,
      envMapIntensity: 0.48,
      side: THREE.FrontSide,
    }),
    'cad_car_trim_satin_v3',
    0.42,
    0.10,
    0.26,
    0.42
  );

  const badgesAndPlateMaterial = applyCarWorldLightmapBath(
    new THREE.MeshStandardMaterial({
      map: texBundle.badgesAtlas,
      emissiveMap: texBundle.badgesEmissiveAtlas,
      emissive: 0xfff2d8,
      emissiveIntensity: 0.65, // ilumina suavemente a placa GTI-1993 à noite!
      color: 0xffffff,
      roughness: 0.25,
      metalness: 0.72,
      envMapIntensity: 0.95,
      side: THREE.FrontSide,
    }),
    'cad_car_badges_lit_v3',
    0.36,
    0.22,
    0.24,
    0.35
  );

  const frontLightMat = new THREE.MeshStandardMaterial({
    map: texBundle.frontOpticsMap,
    emissiveMap: texBundle.frontOpticsEmissiveMap,
    color: 0xffffff,
    emissive: 0xfff2d6,
    emissiveIntensity: 1.85,
    roughness: 0.12,
    metalness: 0.22,
    envMapIntensity: 1.05,
    side: THREE.FrontSide,
  });

  const rearLightMat = new THREE.MeshStandardMaterial({
    map: texBundle.rearOpticsMap,
    emissiveMap: texBundle.rearOpticsEmissiveMap,
    color: 0xffffff,
    emissive: 0xff2030,
    emissiveIntensity: 2.15,
    roughness: 0.12,
    metalness: 0.16,
    envMapIntensity: 0.95,
    side: THREE.FrontSide,
  });

  const reverseLightMat = rearLightMat;

  const wheelAssemblyMat = applyCarWorldLightmapBath(
    new THREE.MeshStandardMaterial({
      map: texBundle.wheelMap,
      roughnessMap: texBundle.wheelRoughMap,
      metalnessMap: texBundle.wheelMetalMap,
      color: 0xffffff,
      roughness: 1.0, // multiplicado por roughnessMap [0.24..0.78] -> sempre >= 0.24 >= 0.092!
      metalness: 1.0, // multiplicado por metalnessMap [0.00..0.84]
      envMapIntensity: 1.05,
      side: THREE.FrontSide,
    }),
    'cad_car_wheel_orbital_v3',
    0.55,
    0.32,
    0.28,
    0.45
  );

  const caliperMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    roughness: 0.30,
    metalness: 0.76,
    envMapIntensity: 0.85,
    side: THREE.FrontSide,
  });

  // ==========================================================================
  // 6A. CARROCERIA EM CHAPA ESTAMPADA (10 PTS CURVOS/LADO, ZERO QUINAS DE 90°)
  // ==========================================================================
  const paintParts: THREE.BufferGeometry[] = [];
  const glassParts: THREE.BufferGeometry[] = [];
  const trimParts: THREE.BufferGeometry[] = [];
  const badgeParts: THREE.BufferGeometry[] = [];
  const frontOpticsParts: THREE.BufferGeometry[] = [];
  const rearOpticsParts: THREE.BufferGeometry[] = [];

  // 1. Estações longitudinais densas (recorte curvo nos arcos + afunilamento frontal/traseiro suave)
  const stationSet = new Set<number>([
    zNose,
    zHoodLip,
    zHoodLip + 0.16,
    zCowl - 0.18,
    zCowl,
    zRoofFront,
    -0.05,
    0.34,
    0.72,
    zRoofRear,
    zTailTop - 0.14,
    zTailTop,
    zTailBelt,
  ]);
  const addArchStations = (zAxle: number) => {
    const segs = 8;
    stationSet.add(Number((zAxle - arch.archRadiusM - 0.018).toFixed(5)));
    stationSet.add(Number((zAxle + arch.archRadiusM + 0.018).toFixed(5)));
    for (let k = 0; k <= segs; k++) {
      const ang = (k / segs) * Math.PI;
      const zS = zAxle - Math.cos(ang) * arch.archRadiusM;
      stationSet.add(Number(zS.toFixed(5)));
    }
  };
  addArchStations(arch.zFrontAxle);
  addArchStations(arch.zRearAxle);
  const zStations = Array.from(stationSet).sort((a, b) => a - b);

  // Afusão em planta (Plan-View Taper — ZERO bloco retangular visto de cima!)
  //   Frente últimos 0.45 m: -0.065 m por lado nas quinas frontais
  //   Traseira últimos 0.38 m: -0.050 m por lado nas quinas traseiras
  const evalHalfWAtZ = (z: number): number => {
    const frontStart = zNose + 0.45;
    if (z < frontStart) {
      const t = smoothstep(frontStart, zNose, z);
      return halfW - 0.065 * t * Math.pow(t, 0.35);
    }
    const rearStart = zTailBelt - 0.38;
    if (z > rearStart) {
      const t = smoothstep(rearStart, zTailBelt, z);
      return halfW - 0.050 * t * Math.pow(t, 0.35);
    }
    return halfW;
  };

  // Perfil longitudinal da linha de ombro/cintura (cunha chinesinha 0.670 -> 0.825 no para-brisa, 0.795 lateral)
  const evalShoulderYAtZ = (z: number): number => {
    if (z < zCowl) {
      const t = THREE.MathUtils.clamp((z - zNose) / (zCowl - zNose), 0, 1);
      // Curva convexa suave do capô chinesinha (0.670 m na testa -> 0.802 m no para-brisa na lateral)
      const curve = Math.pow(t, 0.86);
      return 0.670 + (0.802 - 0.670) * curve;
    }
    if (z > zTailTop) {
      const t = THREE.MathUtils.clamp((z - zTailTop) / (zTailBelt - zTailTop), 0, 1);
      return yBelt - 0.018 * t * t;
    }
    // Linha de cintura real em yBelt = 0.795 m (leve descida sutil 0.802 -> 0.795 ao longo da porta)
    const tSide = THREE.MathUtils.clamp((z - zCowl) / (zTailTop - zCowl), 0, 1);
    return THREE.MathUtils.lerp(0.802, yBelt, smoothstep(0, 0.25, tSide));
  };

  // 2. Painéis laterais lofted com 10 PONTOS CURVOS POR LADO (simétrico em X):
  //    [0] dobra interna inferior (caixa de ar recolhida hw - 0.055 em y = GC = 0.130 m)
  //    [1..2] 2 segmentos curvos suaves abrindo até a barriga lateral
  //    [3..5] lateral com curvatura convexa real (+0.022 m) atingindo largura máxima em y ~ 0.50 m
  //    [6] vinco de estilo horizontal sutil abaixo da linha de cintura
  //    [7..9] ombro com chanfro arredondado de 3 segmentos (r_shoulder = 0.045 m) entrando no capô/cintura!
  const BODY_SECTION_POINTS_PER_SIDE = 10;
  for (const side of [-1, 1] as const) {
    const sideRows: Pt3[][] = [];
    for (let i = 0; i < zStations.length; i++) {
      const z = zStations[i];
      const hw = evalHalfWAtZ(z);
      const yTop = evalShoulderYAtZ(z);
      const overhangSillY =
        z > arch.zRearAxle + arch.archRadiusM - 0.01
          ? 0.278
          : z < arch.zFrontAxle - arch.archRadiusM + 0.01
            ? 0.275
            : sillY;
      const yBot = evalArchCutoutY(z, arch, overhangSillY);
      const span = Math.max(0.06, yTop - yBot);

      // Posições verticais suavemente comprimidas sobre os arcos de roda (sem jamais cruzar os pontos!)
      const p0y = yBot;
      const p1y = yBot + Math.min(0.042, span * 0.10);
      const p2y = yBot + Math.min(0.125, span * 0.24);
      const p3y = yBot + span * 0.42;
      const p4y = yBot + span * 0.58; // pico convexo lateral (~y = 0.50 m entre eixos)
      const p5y = yBot + span * 0.74;
      const p6y = yTop - Math.min(rShoulder * 1.45, span * 0.19); // vinco horizontal sutil
      // Chanfro arredondado de 3 segmentos no ombro (r_shoulder = 0.045 m)
      const rSh = Math.min(rShoulder, span * 0.16);
      const p7y = yTop - rSh * 0.86;
      const p8y = yTop - rSh * 0.30;
      const p9y = yTop;

      // Curvatura convexa real da lateral (+0.022 m no meio da porta, suavizada sobre os arcos)
      const archLift = THREE.MathUtils.clamp((yBot - sillY) / 0.42, 0, 1);
      const bulge = 0.022 * (1 - 0.55 * archLift);
      const tuck = 0.055 * (1 - 0.65 * archLift);

      const x0 = hw - tuck;
      const x1 = hw - tuck * 0.42;
      const x2 = hw - 0.006 + bulge * 0.35;
      const x3 = hw + bulge * 0.82;
      const x4 = hw + bulge; // máxima curvatura convexa da chapa lateral
      const x5 = hw + bulge * 0.72;
      const x6 = hw + 0.006; // vinco horizontal característico VW BX
      const x7 = hw - rSh * 0.14;
      const x8 = hw - rSh * 0.52;
      const x9 = hw - rSh; // borda superior interna do ombro (conecta perfeitamente ao capô e à estufa!)

      sideRows.push([
        [side * x0, p0y, z],
        [side * x1, p1y, z],
        [side * x2, p2y, z],
        [side * x3, p3y, z],
        [side * x4, p4y, z],
        [side * x5, p5y, z],
        [side * x6, p6y, z],
        [side * x7, p7y, z],
        [side * x8, p8y, z],
        [side * x9, p9y, z],
      ]);
    }
    paintParts.push(buildOrientedQuadStrip(sideRows, side > 0));

    // Dobra interna metálica (sheet-metal return flange 0.042 m para dentro) nos 2 arcos de roda
    for (const zAxle of [arch.zFrontAxle, arch.zRearAxle]) {
      const lipRows: Pt3[][] = [];
      const lipSegs = 12;
      for (let k = 0; k <= lipSegs; k++) {
        const ang = (k / lipSegs) * Math.PI;
        const z = zAxle - Math.cos(ang) * arch.archRadiusM;
        const y = arch.archCenterY + Math.sin(ang) * arch.archRadiusM;
        const hw = evalHalfWAtZ(z);
        lipRows.push([
          [side * (hw - 0.018), y, z],
          [side * (hw - 0.058), y, z],
        ]);
      }
      paintParts.push(buildOrientedQuadStrip(lipRows, side < 0));
    }
  }

  // 3. Capô em cunha "chinesinha" 1991–1994 com coroamento (+0.026 m), 2 vincos longitudinais (x = ±0.46 m, +0.012 m)
  //    e borda dianteira boleada (r = 0.038 m, 4 segmentos) caindo suavemente sobre a grade estreita!
  {
    const hoodStations: Array<{ z: number; lipDrop: number }> = [
      { z: zNose - 0.008, lipDrop: 0.038 }, // ponta inferior boleada da borda do capô sobre a grade
      { z: zNose - 0.004, lipDrop: 0.024 },
      { z: zNose + 0.008, lipDrop: 0.010 },
      { z: zHoodLip, lipDrop: 0.0 },
      { z: zHoodLip + 0.20, lipDrop: 0.0 },
      { z: zHoodLip + 0.44, lipDrop: 0.0 },
      { z: zCowl - 0.26, lipDrop: 0.0 },
      { z: zCowl, lipDrop: 0.0 },
    ];
    const xFracs = [-1.0, -0.78, -0.61, -0.45, -0.22, 0.0, 0.22, 0.45, 0.61, 0.78, 1.0];
    const hoodRows: Pt3[][] = [];

    for (let i = 0; i < hoodStations.length; i++) {
      const { z, lipDrop } = hoodStations[i];
      const zClamped = Math.max(zNose, z);
      const t = THREE.MathUtils.clamp((zClamped - zNose) / (zCowl - zNose), 0, 1);
      const hw = evalHalfWAtZ(zClamped) - rShoulder;
      const yEdge = evalShoulderYAtZ(zClamped) - lipDrop;
      // Coroamento transversal suave (+0.026 m no centro, chegando a 0.825 m na base do para-brisa!)
      const crownMax = 0.026 * (0.72 + 0.28 * t) * (1 - lipDrop / 0.05);
      // 2 vincos longitudinais suaves em x = ±0.46 m (+0.012 m de relevo)
      const ribEnv = Math.sin(Math.pow(t, 0.8) * Math.PI) * (lipDrop > 0 ? 0.35 : 1.0);

      const row: Pt3[] = [];
      for (let c = 0; c < xFracs.length; c++) {
        const xf = xFracs[c];
        const x = xf * hw;
        const archCrown = crownMax * Math.cos(xf * Math.PI * 0.5);
        // Perfil gaussiano suave nos dois vincos longitudinais do Gol (x = ±0.46 m)
        const dRib = Math.min(Math.abs(Math.abs(x) - 0.46), 1.0);
        const powerRib = 0.012 * ribEnv * Math.exp(-(dRib * dRib) / 0.0085);
        // Leve curvatura frontal em planta na borda chinesinha
        const zCurved = z - (1 - xf * xf) * (0.016 * (1 - t));
        row.push([x, yEdge + archCrown + powerRib, zCurved]);
      }
      hoodRows.push(row);
    }
    paintParts.push(buildOrientedQuadStrip(hoodRows, false));
  }

  // 4. Saia dianteira e tampa traseira esculpida com REBAIXO CENTRAL REAL DA PLACA (GTI-1993)
  {
    const hwTailEdge = evalHalfWAtZ(zTailBelt) - rShoulder;
    const yTailTop = evalShoulderYAtZ(zTailBelt);
    const yTailBot = 0.445;

    // Tampa traseira curva acima das lanternas (faixa superior sob o vidro traseiro)
    const upperTailRows: Pt3[][] = [];
    for (const [yFrac, zOff] of [
      [0.0, 0.012],
      [0.45, 0.008],
      [1.0, -0.016],
    ] as const) {
      const y = THREE.MathUtils.lerp(0.692, yTailTop + 0.012, yFrac);
      const row: Pt3[] = [];
      for (const xf of [-1.0, -0.65, -0.32, 0.0, 0.32, 0.65, 1.0]) {
        const zBulge = (1 - xf * xf) * 0.022;
        row.push([xf * hwTailEdge, y, zTailBelt + zOff + zBulge]);
      }
      upperTailRows.push(row);
    }
    paintParts.push(buildOrientedQuadStrip(upperTailRows, true));

    // Faixa central da tampa traseira COM REBAIXO 3D REAL PARA A PLACA (x ∈ [-0.25, +0.25], recuado -0.026 m!)
    // Dividida em: pilar lateral esq, rampa chanfrada esq, fundo do rebaixo da placa, rampa chanfrada dir, pilar dir
    const plateCols: Array<[number, number]> = [
      [-hwTailEdge, 0.0],
      [-0.31, 0.014],
      [-0.255, 0.014],
      [-0.228, -0.022], // rebaixo 3D da placa!
      [0.0, -0.020],
      [0.228, -0.022],
      [0.255, 0.014],
      [0.31, 0.014],
      [hwTailEdge, 0.0],
    ];
    const plateBandRows: Pt3[][] = [];
    for (const [y, zTilt] of [
      [yTailBot, 0.004],
      [0.505, 0.010],
      [0.688, 0.012],
      [0.698, 0.012],
    ] as const) {
      const inPocketY = y >= 0.500 && y <= 0.690;
      plateBandRows.push(
        plateCols.map(([px, zRecess]) => [
          px,
          y,
          zTailBelt + zTilt + (inPocketY ? zRecess : Math.max(0, zRecess)),
        ])
      );
    }
    paintParts.push(buildOrientedQuadStrip(plateBandRows, true));

    // Fechamento lateral curvo (quinas dianteira & traseira unindo ombros à máscara frontal/traseira)
    for (const side of [-1, 1] as const) {
      const hwFrontEdge = evalHalfWAtZ(zNose) - rShoulder;
      // Fechamento sutil da ponta do para-lama dianteiro (ao lado dos faróis/piscas)
      paintParts.push(
        buildChamferedPrismBounds(
          side > 0 ? hwFrontEdge - 0.04 : -(hwFrontEdge + 0.02),
          side > 0 ? hwFrontEdge + 0.02 : -(hwFrontEdge - 0.04),
          0.46,
          0.655,
          zNose - 0.005,
          zHoodLip + 0.02,
          0.012
        )
      );
      // Fechamento lateral discreto da saia traseira recolhida sob o para-choque (apenas 1x, centralizado e recuado)
    }
    paintParts.push(
      buildChamferedPrismBounds(
        -hwTailEdge * 0.84,
        hwTailEdge * 0.84,
        sillY + 0.045,
        0.275,
        zTailBelt - 0.14,
        zTailBelt - 0.045,
        0.012
      )
    );
  }

  // ==========================================================================
  // 6B. ESTUFA PROPORCIONAL + CHANFRO DE TETO (r_roof = 0.055 m) + COLUNA C LARGA
  //     + VIDROS RECUADOS 0.018 m COM GUARNIÇÕES DE BORRACHA FOSCA
  // ==========================================================================
  {
    const glassRecess = 0.018; // vidros recuados 1,8 cm dentro das molduras de chapa!

    // 1. Teto coroando suavemente até H = 1.350 m com chanfro arredondado de 3 segmentos (r_roof = 0.055 m)
    const roofZ = [
      zRoofFront - 0.018,
      zRoofFront + 0.045,
      zRoofFront + 0.36,
      0.28,
      0.86,
      zRoofRear - 0.24,
      zRoofRear - 0.04,
      zRoofRear + 0.018,
    ];
    // 11 colunas transversais: 3 segmentos de chanfro esquerdo (r_roof) + 5 pontos de coroamento + 3 segs chanfro direito!
    const roofRows: Pt3[][] = [];
    for (let i = 0; i < roofZ.length; i++) {
      const z = roofZ[i];
      const t = THREE.MathUtils.clamp((z - zRoofFront) / (zRoofRear - zRoofFront), 0, 1);
      // Leve afunilamento do teto nas extremidades + curvatura longitudinal sutil
      const edgeTaper = 0.014 * Math.pow(Math.abs(t - 0.5) * 2, 2.2);
      const xOut = xRoofEdge - edgeTaper;
      const longCurve = -0.010 * Math.pow((t - 0.45) * 1.9, 2);
      const isFrontLip = i === 0;
      const isRearLip = i === roofZ.length - 1;
      const lipDrop = isFrontLip || isRearLip ? 0.022 : 0.0;

      const yE = yRoofEdge + longCurve - lipDrop;
      const yC = yRoofCenter + longCurve - lipDrop * 0.7;
      const crown = yC - yE; // +0.032 m!

      const r = rRoof;
      const row: Pt3[] = [
        [-(xOut + 0.008), yE - r * 0.62, z],      // base do chanfro de calha esquerdo
        [-(xOut - r * 0.14), yE - r * 0.20, z],   // segmento 1 do chanfro r_roof
        [-(xOut - r * 0.55), yE + crown * 0.24, z], // segmento 2
        [-(xOut - r), yE + crown * 0.52, z],      // segmento 3 entrando no teto
        [-(xOut * 0.45), yE + crown * 0.88, z],
        [0.0, yC, z],                              // coroamento central exato H = 1.350 m!
        [xOut * 0.45, yE + crown * 0.88, z],
        [xOut - r, yE + crown * 0.52, z],
        [xOut - r * 0.55, yE + crown * 0.24, z],
        [xOut - r * 0.14, yE - r * 0.20, z],
        [xOut + 0.008, yE - r * 0.62, z],
      ];
      roofRows.push(row);
    }
    paintParts.push(buildOrientedQuadStrip(roofRows, false));

    // Helper de coluna esculpida curva (tumblehome suave de xGlassBase = 0.745 até xRoofEdge = 0.640, perfil chanfrado)
    const addSculptedPillar = (
      side: -1 | 1,
      zBotFront: number,
      zBotRear: number,
      zTopFront: number,
      zTopRear: number,
      yBot: number,
      yTop: number,
      xOutBot: number,
      xOutTop: number,
      depthIn: number,
      target: THREE.BufferGeometry[],
      colorHex?: number
    ) => {
      const steps = 4;
      const outerRows: Pt3[][] = [];
      const frontRows: Pt3[][] = [];
      const rearRows: Pt3[][] = [];
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        // Tumblehome convexo sutil (curvatura de janela real!)
        const xBow = Math.sin(u * Math.PI) * 0.012;
        const xO = THREE.MathUtils.lerp(xOutBot, xOutTop, u) + xBow;
        const xI = xO - depthIn;
        const y = THREE.MathUtils.lerp(yBot, yTop, u);
        const zF = THREE.MathUtils.lerp(zBotFront, zTopFront, u);
        const zR = THREE.MathUtils.lerp(zBotRear, zTopRear, u);
        const ch = 0.010;
        // Face externa com chanfros frontal e traseiro suaves
        outerRows.push([
          [side * (xO - ch), y, zF],
          [side * xO, y, zF + ch],
          [side * xO, y, zR - ch],
          [side * (xO - ch), y, zR],
        ]);
        // Retorno frontal e traseiro criando profundidade real de 1.8 cm+ ao redor dos vidros recuados!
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
      const gFront = buildOrientedQuadStrip(frontRows, side < 0);
      const gRear = buildOrientedQuadStrip(rearRows, side > 0);
      for (const g of [gOut, gFront, gRear]) {
        target.push(colorHex !== undefined ? paintGeometryColor(g, colorHex) : g);
      }
    };

    for (const side of [-1, 1] as const) {
      // Coluna A (~49°) pintada na cor da carroceria, fundindo perfeitamente no chanfro arredondado do teto (r_roof)
      addSculptedPillar(
        side,
        zCowl - 0.010,
        zCowl + 0.068,
        zRoofFront + 0.002,
        zRoofFront + 0.068,
        yBelt - 0.008,
        yRoofEdge - 0.032,
        xGlassBase + 0.008,
        xRoofEdge - 0.012,
        0.042,
        paintParts
      );

      // Coluna B estrutural estreita (0.085 m) em preto acetinado (#1a1d24), ligeiramente recuada
      addSculptedPillar(
        side,
        0.310,
        0.395, // 0.085 m exato!
        0.365,
        0.450,
        yBelt - 0.004,
        yRoofEdge - 0.036,
        xGlassBase + 0.002,
        xRoofEdge - 0.010,
        0.036,
        trimParts,
        0x1a1d24
      );

      // COLUNA C LARGA E SÓLIDA NA COR DA CARROCERIA (~0.34 m na base afinando para ~0.24 m no topo, 56°!)
      // Alinhada exatamente à borda afunilada do teto (ZERO degrau/entalhe nos cantos traseiros!)
      addSculptedPillar(
        side,
        zTailTop - 0.345, // largura longitudinal base = 0.345 m!
        zTailTop,
        zRoofRear - 0.245, // largura longitudinal topo = 0.245 m!
        zRoofRear - 0.006,
        yBelt - 0.012,
        yRoofEdge - 0.032,
        xGlassBase + 0.008,
        xRoofEdge - 0.012,
        0.052,
        paintParts
      );

      // Moldura superior lateral da porta / calha de chuva suave ligando Coluna A -> C
      addSculptedPillar(
        side,
        zRoofFront + 0.04,
        zRoofRear - 0.20,
        zRoofFront + 0.04,
        zRoofRear - 0.20,
        yRoofEdge - 0.054,
        yRoofEdge - 0.030,
        xRoofEdge - 0.004,
        xRoofEdge - 0.008,
        0.034,
        paintParts
      );
    }

    // Travessas pintadas emoldurando topo do para-brisa e topo da tampa traseira (rebaixo para o vidro!)
    paintParts.push(
      buildChamferedPrismBounds(-(xRoofEdge - 0.01), xRoofEdge - 0.01, yRoofEdge - 0.048, yRoofEdge - 0.016, zRoofFront - 0.014, zRoofFront + 0.048, 0.008),
      buildChamferedPrismBounds(-(xRoofEdge - 0.01), xRoofEdge - 0.01, yRoofEdge - 0.048, yRoofEdge - 0.016, zRoofRear - 0.048, zRoofRear + 0.014, 0.008)
    );

    // 2. VIDROS RECUADOS 0.018 m (para-brisa abaulado, laterais porta + traseiro, vigia traseiro 56°)
    //    + guarnições de borracha preta fosca (#15171b) ao redor de cada janela!
    const yGlassBot = yBelt + 0.006;
    const yGlassTop = yRoofEdge - 0.042;
    const xGFrontBot = xGlassBase - glassRecess;
    const xGFrontTop = xRoofEdge - glassRecess;

    // Para-brisa dianteiro levemente abaulado em planta (5 colunas curvas, recuado 1.8 cm!)
    const wsRows: Pt3[][] = [];
    for (let r = 0; r <= 2; r++) {
      const v = r / 2;
      const y = THREE.MathUtils.lerp(yGlassBot + 0.014, yGlassTop, v);
      const zBase = THREE.MathUtils.lerp(zCowl + glassRecess + 0.008, zRoofFront + glassRecess, v);
      const xSpan = THREE.MathUtils.lerp(xGFrontBot - 0.015, xGFrontTop - 0.012, v);
      const row: Pt3[] = [];
      for (const xf of [-1.0, -0.55, 0.0, 0.55, 1.0]) {
        const bow = (1 - xf * xf) * 0.036; // leve abaulamento real do para-brisa!
        row.push([xf * xSpan, y + bow * 0.16, zBase - bow]);
      }
      wsRows.push(row);
    }
    glassParts.push(buildOrientedQuadStrip(wsRows, false));

    // Vidro traseiro hatch (~56°, recuado 1.8 cm!)
    const rwRows: Pt3[][] = [];
    for (let r = 0; r <= 2; r++) {
      const v = r / 2;
      const y = THREE.MathUtils.lerp(yGlassTop, yGlassBot + 0.016, v);
      const zBase = THREE.MathUtils.lerp(zRoofRear - glassRecess, zTailTop - glassRecess - 0.006, v);
      const xSpan = THREE.MathUtils.lerp(xGFrontTop - 0.038, xGFrontBot - 0.044, v);
      const row: Pt3[] = [];
      for (const xf of [-1.0, -0.55, 0.0, 0.55, 1.0]) {
        const bow = (1 - xf * xf) * 0.022;
        row.push([xf * xSpan, y + bow * 0.12, zBase + bow]);
      }
      rwRows.push(row);
    }
    glassParts.push(buildOrientedQuadStrip(rwRows, false));

    // Vidros laterais (porta dianteira + vidro lateral traseiro recuados 0.018 m!) + guarnição de borracha fosca
    for (const side of [-1, 1] as const) {
      const sideGlassRows: Pt3[][] = [];
      for (let r = 0; r <= 3; r++) {
        const v = r / 3;
        const y = THREE.MathUtils.lerp(yGlassBot, yGlassTop, v);
        const xBow = Math.sin(v * Math.PI) * 0.010;
        const xG = THREE.MathUtils.lerp(xGlassBase, xRoofEdge, v) - glassRecess + xBow;
        const zFrontWin = THREE.MathUtils.lerp(zCowl + 0.055, zRoofFront + 0.048, v);
        const zMidWin = THREE.MathUtils.lerp(0.35, 0.40, v);
        const zRearWin = THREE.MathUtils.lerp(zTailTop - 0.335, zRoofRear - 0.232, v);
        sideGlassRows.push([
          [side * xG, y, zFrontWin],
          [side * xG, y, zMidWin],
          [side * xG, y, zRearWin],
        ]);
      }
      glassParts.push(buildOrientedQuadStrip(sideGlassRows, side < 0));

      // Guarnição de borracha preta fosca (#15171b) na base dos vidros laterais (pestana da porta!)
      trimParts.push(
        paintGeometryColor(
          buildChamferedPrismBounds(
            side > 0 ? xGlassBase - 0.022 : -(xGlassBase + 0.008),
            side > 0 ? xGlassBase + 0.008 : -(xGlassBase - 0.022),
            yBelt - 0.004,
            yBelt + 0.016,
            zCowl + 0.045,
            zTailTop - 0.32,
            0.005
          ),
          rubberHex
        )
      );
      // Guarnição superior de borracha sob a calha do teto
      trimParts.push(
        paintGeometryColor(
          buildChamferedPrismBounds(
            side > 0 ? xRoofEdge - 0.020 : -(xRoofEdge + 0.002),
            side > 0 ? xRoofEdge + 0.002 : -(xRoofEdge - 0.020),
            yGlassTop - 0.006,
            yGlassTop + 0.014,
            zRoofFront + 0.04,
            zRoofRear - 0.22,
            0.004
          ),
          rubberHex
        )
      );
    }

    // Guarnições de borracha preta fosca emoldurando para-brisa (base + topo) e vigia traseiro + grelha/churrasqueira
    trimParts.push(
      // Churrasqueira / grelha escura na base do para-brisa
      paintGeometryColor(
        buildChamferedPrismBounds(-(xGFrontBot - 0.02), xGFrontBot - 0.02, yBelt + 0.002, yBelt + 0.028, zCowl - 0.045, zCowl + 0.026, 0.007),
        rubberHex
      ),
      // Guarnição superior do para-brisa
      paintGeometryColor(
        buildChamferedPrismBounds(-(xGFrontTop - 0.015), xGFrontTop - 0.015, yGlassTop - 0.004, yGlassTop + 0.016, zRoofFront - 0.005, zRoofFront + 0.022, 0.004),
        rubberHex
      ),
      // Guarnição superior & inferior do vidro traseiro
      paintGeometryColor(
        buildChamferedPrismBounds(-(xGFrontTop - 0.032), xGFrontTop - 0.032, yGlassTop - 0.006, yGlassTop + 0.014, zRoofRear - 0.024, zRoofRear + 0.004, 0.004),
        rubberHex
      ),
      paintGeometryColor(
        buildChamferedPrismBounds(-(xGFrontBot - 0.040), xGFrontBot - 0.040, yGlassBot + 0.004, yGlassBot + 0.026, zTailTop - 0.028, zTailTop + 0.004, 0.005),
        rubberHex
      )
    );

    // Cabine interna escura selada atrás dos vidros (0 vazamento de luz)
    const cabXBot = xGFrontBot - 0.065;
    const cabXTop = xGFrontTop - 0.055;
    const cabYBot = yBelt - 0.04;
    const cabYTop = yRoofEdge - 0.08;
    const cabZFB = zCowl + 0.12;
    const cabZFT = zRoofFront + 0.09;
    const cabZRT = zRoofRear - 0.09;
    const cabZRB = zTailTop - 0.12;
    const cabParts: THREE.BufferGeometry[] = [
      buildOrientedQuadStrip(
        [
          [[-cabXTop, cabYTop, cabZFT], [cabXTop, cabYTop, cabZFT]],
          [[-cabXTop, cabYTop, cabZRT], [cabXTop, cabYTop, cabZRT]],
        ],
        false
      ),
      buildOrientedQuadStrip(
        [
          [[-cabXBot, cabYBot, cabZFB], [cabXBot, cabYBot, cabZFB]],
          [[-cabXTop, cabYTop, cabZFT], [cabXTop, cabYTop, cabZFT]],
        ],
        false
      ),
      buildOrientedQuadStrip(
        [
          [[-cabXTop, cabYTop, cabZRT], [cabXTop, cabYTop, cabZRT]],
          [[-cabXBot, cabYBot, cabZRB], [cabXBot, cabYBot, cabZRB]],
        ],
        false
      ),
      buildOrientedQuadStrip(
        [
          [[-cabXBot, cabYBot, cabZFB], [-cabXBot, cabYBot, cabZRB]],
          [[-cabXTop, cabYTop, cabZFT], [-cabXTop, cabYTop, cabZRT]],
        ],
        true
      ),
      buildOrientedQuadStrip(
        [
          [[cabXBot, cabYBot, cabZFB], [cabXBot, cabYBot, cabZRB]],
          [[cabXTop, cabYTop, cabZFT], [cabXTop, cabYTop, cabZRT]],
        ],
        false
      ),
    ];
    for (const cp of cabParts) trimParts.push(paintGeometryColor(cp, 0x0b0e14));

    // 3. Retrovisores externos esportivos aerodinâmicos em haste (arredondados em gota na cor da carroceria, Wm = 1.795 m!)
    const halfWm = spec.Wm * 0.5; // 0.8975 m
    for (const side of [-1, 1] as const) {
      // Haste inclinada em cinza-grafite escuro conectando ao canto da porta
      trimParts.push(
        paintGeometryColor(
          buildChamferedPrismBounds(
            side > 0 ? xGlassBase - 0.015 : -(halfW + 0.020),
            side > 0 ? halfW + 0.020 : -(xGlassBase - 0.015),
            yBelt + 0.008,
            yBelt + 0.048,
            zCowl + 0.14,
            zCowl + 0.23,
            0.009
          ),
          claddingHex
        )
      );
      // Carcaça aerodinâmica arredondada (esfera achatada/gota esculpida na cor da carroceria — ZERO BoxGeometry!)
      const mirrorShell = new THREE.SphereGeometry(0.056, 8, 6);
      mirrorShell.scale(1.38, 0.78, 0.92);
      const mxCenter = side * (halfWm - 0.068);
      mirrorShell.translate(mxCenter, yBelt + 0.062, zCowl + 0.185);
      paintParts.push(ensureIndexedUint16(mirrorShell));

      // Lente espelhada traseira embutida na face +Z do retrovisor
      const mirrorGlass = new THREE.PlaneGeometry(0.112, 0.064);
      mirrorGlass.translate(mxCenter, yBelt + 0.062, zCowl + 0.237);
      glassParts.push(ensureIndexedUint16(mirrorGlass));
    }

    // 4. Antena fina inclinada no teto (clássica esportiva anos 90)
    const ant = new THREE.CylinderGeometry(0.0025, 0.0045, 0.34, 6);
    ant.rotateX(-0.62); // inclinada para trás
    ant.translate(0.0, yRoofCenter + 0.12, zRoofFront + 0.16);
    trimParts.push(paintGeometryColor(ant, 0x161920));
  }

  // ==========================================================================
  // 6C. PARA-CHOQUES ENVOLVENTES EM "U" ARREDONDADO (r = 0.14 m), BORRACHÃO GTI,
  //     FRISO VERMELHO CONTÍNUO, MOLDURAS DE ARCO 3D, AEROFÓLIO CURVO & MAÇANETAS
  // ==========================================================================
  {
    const xBumper = halfW + 0.014;
    const zFrontBumpEnd = arch.zFrontAxle - arch.archRadiusM - 0.014;
    const zRearBumpEnd = arch.zRearAxle + arch.archRadiusM + 0.014;

    // 1. Para-choque dianteiro envolvente em "U" arredondado (r = 0.14 m, 5 segs por canto, seção vertical boleada r = 0.024 m!)
    const frontUPath = buildRoundedUPathXZ(xBumper, zFrontBumpEnd, zFront + 0.022, rBumper, true, 0.022);
    const frontBumpProf = buildRoundedBumperProfile(0.280, 0.468, 0.088, 0.024);
    trimParts.push(paintGeometryColor(buildPlanarSweepRibbon(frontUPath, frontBumpProf, true), claddingHex));

    // Friso Vermelho GTI contínuo 3D (h = 0.018 m, relevo = 0.008 m) seguindo a mesma curva em "U"!
    const frontStripeProf: Pt2[] = [
      [0.018, 0.422],
      [0.030, 0.425],
      [0.030, 0.437],
      [0.018, 0.440],
    ];
    trimParts.push(paintGeometryColor(buildPlanarSweepRibbon(frontUPath, frontStripeProf, false), accentHex));

    // Spoiler inferior dianteiro envolvente (integrado sob o para-choque, curva em "U" arredondada!)
    const spoilerPath = buildRoundedUPathXZ(halfW - 0.006, zFrontBumpEnd + 0.008, zFront + 0.056, rBumper * 0.85, true, 0.018);
    const spoilerProf = buildRoundedBumperProfile(spec.GC + 0.014, 0.286, 0.075, 0.018);
    trimParts.push(paintGeometryColor(buildPlanarSweepRibbon(spoilerPath, spoilerProf, true), claddingHex));
    // Tomada de ar central escura recuada no spoiler dianteiro
    trimParts.push(
      paintGeometryColor(
        buildChamferedPrismBounds(-0.34, 0.34, spec.GC + 0.042, 0.252, zFront + 0.036, zFront + 0.095, 0.008),
        0x101318
      )
    );

    // 2. Para-choque traseiro envolvente em "U" arredondado (r = 0.14 m, 5 segs por canto!)
    const rearUPath = buildRoundedUPathXZ(xBumper, zRearBumpEnd, zRear - 0.022, rBumper, false, 0.020);
    const rearBumpProf = buildRoundedBumperProfile(0.270, 0.458, 0.088, 0.024);
    trimParts.push(paintGeometryColor(buildPlanarSweepRibbon(rearUPath, rearBumpProf, true), claddingHex));

    // Friso Vermelho GTI contínuo 3D no para-choque traseiro
    const rearStripeProf: Pt2[] = [
      [0.018, 0.414],
      [0.030, 0.417],
      [0.030, 0.429],
      [0.018, 0.432],
    ];
    trimParts.push(paintGeometryColor(buildPlanarSweepRibbon(rearUPath, rearStripeProf, false), accentHex));

    // 3. Borrachões laterais largos chanfrados (#262930) + Friso Vermelho GTI contínuo + Maçanetas embutidas com concha
    const zSideClad0 = arch.zFrontAxle + arch.archRadiusM + 0.004;
    const zSideClad1 = arch.zRearAxle - arch.archRadiusM - 0.004;
    for (const side of [-1, 1] as const) {
      // Borrachão lateral chanfrado (perfil vertical boleado abraçando a curvatura convexa da porta!)
      const sidePath: Pt2[] = side > 0
        ? [[halfW + 0.008, zSideClad0], [halfW + 0.016, (zSideClad0 + zSideClad1) * 0.5], [halfW + 0.008, zSideClad1]]
        : [[-halfW - 0.008, zSideClad1], [-halfW - 0.016, (zSideClad0 + zSideClad1) * 0.5], [-halfW - 0.008, zSideClad0]];
      const cladProf = buildRoundedBumperProfile(sillY + 0.022, 0.464, 0.038, 0.018);
      trimParts.push(paintGeometryColor(buildPlanarSweepRibbon(sidePath, cladProf, true), claddingHex));

      // Filete vermelho GTI contínuo no topo do borrachão lateral (h = 0.018 m, relevo = 0.008 m)
      const sideStripeProf: Pt2[] = [
        [0.014, 0.422],
        [0.026, 0.425],
        [0.026, 0.437],
        [0.014, 0.440],
      ];
      trimParts.push(paintGeometryColor(buildPlanarSweepRibbon(sidePath, sideStripeProf, false), accentHex));

      // Maçaneta embutida com concha recuada escura + barra chanfrada ergonômica
      trimParts.push(
        paintGeometryColor(
          buildChamferedPrismBounds(
            side > 0 ? halfW - 0.002 : -(halfW + 0.012),
            side > 0 ? halfW + 0.012 : -(halfW - 0.002),
            yBelt - 0.132,
            yBelt - 0.088,
            0.12,
            0.27,
            0.008
          ),
          0x101318
        ),
        paintGeometryColor(
          buildChamferedPrismBounds(
            side > 0 ? halfW + 0.006 : -(halfW + 0.024),
            side > 0 ? halfW + 0.024 : -(halfW + 0.006),
            yBelt - 0.118,
            yBelt - 0.098,
            0.135,
            0.258,
            0.006
          ),
          0x1e222a
        )
      );

      // 4. Molduras arredondadas 3D de caixa de roda (fender flares 0.032 m de espessura!)
      //    Estritamente FORA de archRadiusM -> folga > 0.022 m mantida em ±28°!
      for (const zAxle of [arch.zFrontAxle, arch.zRearAxle]) {
        const fSegs = 8;
        const rIn = arch.archRadiusM + 0.002;
        const rOut = arch.archRadiusM + 0.044;
        const flareRows: Pt3[][] = [];
        for (let k = 0; k <= fSegs; k++) {
          const ang = (k / fSegs) * Math.PI;
          const ca = -Math.cos(ang);
          const sa = Math.sin(ang);
          const zIn = zAxle + ca * rIn;
          const yIn = arch.archCenterY + sa * rIn;
          const zMid = zAxle + ca * (rIn + 0.018);
          const yMid = arch.archCenterY + sa * (rIn + 0.018);
          const zOut = zAxle + ca * rOut;
          const yOut = arch.archCenterY + sa * rOut;
          const hw = evalHalfWAtZ(zMid);
          // Perfil 3D boleado de 0.032 m de projeção lateral
          flareRows.push([
            [side * (hw - 0.018), yIn, zIn],
            [side * (hw + 0.016), yIn, zIn],
            [side * (hw + 0.024), yMid, zMid],
            [side * (hw + 0.014), yOut, zOut],
            [side * (hw - 0.004), yOut, zOut],
          ]);
        }
        trimParts.push(paintGeometryColor(buildOrientedQuadStrip(flareRows, side > 0), claddingHex));
      }

      // 5. Caixas internas de roda foscas (#0b0d10) fechando 100% do vão contra vazamento do asfalto (seladas rente à aba!)
      for (const zAxle of [arch.zFrontAxle, arch.zRearAxle]) {
        const tubSegs = 8;
        const rTub = arch.archRadiusM + 0.004;
        const xIn = side * arch.xWellInner;
        const xOut = side * (halfW - 0.008);
        const tubRows: Pt3[][] = [];
        for (let k = 0; k <= tubSegs; k++) {
          const ang = (k / tubSegs) * Math.PI;
          const z = zAxle - Math.cos(ang) * rTub;
          const y = arch.archCenterY + Math.sin(ang) * rTub;
          tubRows.push([
            [xOut, y, z],
            [xIn, y, z],
          ]);
        }
        trimParts.push(paintGeometryColor(buildOrientedQuadStrip(tubRows, side > 0), 0x0b0d10));
        // Parede plana de fechamento interno voltada para fora (FrontSide CCW)
        const backPlate = new THREE.PlaneGeometry((rTub + 0.01) * 2, arch.archCenterY + rTub + 0.01 - sillY);
        backPlate.rotateY(side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
        backPlate.translate(xIn, (sillY + arch.archCenterY + rTub + 0.01) * 0.5, zAxle);
        trimParts.push(paintGeometryColor(backPlate, 0x0b0d10));
      }
    }

    // 6. Assoalho estrutural (chassisCore) estritamente entre xWellInner
    trimParts.push(
      paintGeometryColor(
        buildChamferedPrismBounds(-arch.xWellInner, arch.xWellInner, spec.GC + 0.008, spec.GC + 0.068, zNose + 0.14, zTailBelt - 0.08, 0.010),
        0x0d0f13
      )
    );

    // 7. Máscara frontal recuada + grade preta horizontal com 4 aletas 3D chanfradas (Chinesinha 1993!)
    const maskHalfW = evalHalfWAtZ(zNose) - 0.025;
    trimParts.push(
      paintGeometryColor(
        buildChamferedPrismBounds(-maskHalfW, maskHalfW, 0.472, 0.652, zNose + 0.018, zNose + 0.065, 0.008),
        0x11141a
      )
    );
    const grilleHalfW = 0.345;
    for (let s = 0; s < 4; s++) {
      const sy = 0.494 + s * 0.036;
      trimParts.push(
        paintGeometryColor(
          buildChamferedPrismBounds(-grilleHalfW, grilleHalfW, sy, sy + 0.011, zNose - 0.008, zNose + 0.022, 0.003),
          0x242932
        )
      );
    }

    // 8. Aerofólio traseiro envolvente aerodinâmico curvo (#1f2228) abraçando a base e subindo pelas laterais do vigia!
    if (spec.antiClone.hasRearSpoiler) {
      const spHalfW = xGlassBase - 0.045;
      // Lâmina principal aerodinâmica (perfil asa curva em corte Z-Y, leve arco em X)
      const wingRows: Pt3[][] = [];
      for (const xf of [-1.0, -0.72, -0.36, 0.0, 0.36, 0.72, 1.0]) {
        const x = xf * spHalfW;
        const archY = (1 - xf * xf) * 0.014;
        const zCurv = (1 - xf * xf) * 0.020;
        const y0 = yBelt + 0.024 + archY;
        const z0 = zTailTop - 0.032 + zCurv;
        // Perfil aerodinâmico fechado (7 pontos)
        wingRows.push([
          [x, y0, z0],
          [x, y0 + 0.010, z0 + 0.092],
          [x, y0 + 0.032, z0 + 0.118], // lábio traseiro aerodinâmico elevado
          [x, y0 + 0.056, z0 + 0.096],
          [x, y0 + 0.044, z0 + 0.026],
          [x, y0 + 0.024, z0 - 0.010],
          [x, y0, z0],
        ]);
      }
      trimParts.push(paintGeometryColor(buildOrientedQuadStrip(wingRows, true), spoilerHex));

      // Abas laterais envolventes subindo suavemente pelas bordas laterais do vidro traseiro (~56°)
      for (const side of [-1, 1] as const) {
        const wingletRows: Pt3[][] = [];
        for (let k = 0; k <= 4; k++) {
          const u = k / 4;
          const y = yBelt + 0.036 + u * 0.21;
          const zBack = zTailTop + 0.022 - u * 0.145;
          const xOut = THREE.MathUtils.lerp(spHalfW + 0.008, spHalfW - 0.032, u);
          const xIn = xOut - 0.036;
          const thickZ = THREE.MathUtils.lerp(0.072, 0.024, u);
          wingletRows.push([
            [side * xIn, y, zBack],
            [side * xOut, y, zBack],
            [side * xOut, y, zBack - thickZ],
            [side * xIn, y, zBack - thickZ],
            [side * xIn, y, zBack],
          ]);
        }
        trimParts.push(paintGeometryColor(buildOrientedQuadStrip(wingletRows, side < 0), spoilerHex));
      }
    }

    // 9. Limpadores (2 dianteiros articulados + 1 traseiro) & molduras 3D recuadas das lanternas traseiras
    trimParts.push(
      paintGeometryColor(buildChamferedPrismBounds(-0.48, -0.05, yBelt + 0.032, yBelt + 0.046, zCowl - 0.008, zCowl + 0.012, 0.003), 0x12151a),
      paintGeometryColor(buildChamferedPrismBounds(0.06, 0.49, yBelt + 0.032, yBelt + 0.046, zCowl - 0.008, zCowl + 0.012, 0.003), 0x12151a),
      paintGeometryColor(buildChamferedPrismBounds(-0.24, 0.14, yBelt + 0.088, yBelt + 0.102, zTailTop - 0.022, zTailTop - 0.002, 0.003), 0x12151a)
    );

    // Moldura preta 3D perimetral das lanternas traseiras + régua superior da luz de placa
    for (const side of [-1, 1] as const) {
      const lx0 = side > 0 ? 0.305 : -0.742;
      const lx1 = side > 0 ? 0.742 : -0.305;
      trimParts.push(
        paintGeometryColor(
          buildChamferedPrismBounds(lx0, lx1, 0.506, 0.684, zTailBelt - 0.004, zTailBelt + 0.022, 0.007),
          0x111419
        )
      );
    }
    // Capota discreta da luz de placa no topo do rebaixo traseiro
    trimParts.push(
      paintGeometryColor(
        buildChamferedPrismBounds(-0.18, 0.18, 0.662, 0.684, zTailBelt - 0.020, zTailBelt + 0.012, 0.005),
        0x161920
      )
    );
  }

  // ==========================================================================
  // 6D. PLACA ILUMINADA GTI-1993 NO REBAIXO, EMBLEMAS VW/GTI & ESCAPE OCO
  // ==========================================================================
  {
    // 1. Placa brasileira traseira GTI-1993 embutida no rebaixo central da tampa (4 mm à frente do fundo do rebaixo -> 100% visível e iluminada!)
    const rearPlate = new THREE.PlaneGeometry(0.41, 0.135);
    rearPlate.translate(0, 0.588, zTailBelt - 0.004);
    badgeParts.push(setGeometryUvRect(rearPlate, 0.0, 0.50, 0.718, 1.0));

    // Placa dianteira embutida no para-choque dianteiro
    const frontPlate = new THREE.PlaneGeometry(0.38, 0.122);
    frontPlate.rotateY(Math.PI);
    frontPlate.translate(0, 0.358, zFront - 0.022);
    badgeParts.push(setGeometryUvRect(frontPlate, 0.0, 0.50, 0.718, 1.0));

    // 2. Emblema circular VW cromado na grade dianteira
    const vwDisc = new THREE.CylinderGeometry(0.056, 0.056, 0.010, 12);
    vwDisc.rotateX(Math.PI * 0.5);
    vwDisc.translate(0, 0.562, zNose - 0.010);
    badgeParts.push(setGeometryUvRect(vwDisc, 0.725, 0.52, 0.995, 0.98));

    // 3. Badges vermelho/cromado "GTI" na grade dianteira e tampa traseira
    const gtiFront = new THREE.PlaneGeometry(0.105, 0.045);
    gtiFront.rotateY(Math.PI);
    gtiFront.translate(0.21, 0.532, zNose - 0.011);
    badgeParts.push(setGeometryUvRect(gtiFront, 0.02, 0.02, 0.42, 0.48));

    const gtiRear = new THREE.PlaneGeometry(0.125, 0.050);
    gtiRear.translate(0.54, 0.716, zTailBelt + 0.022);
    badgeParts.push(setGeometryUvRect(gtiRear, 0.02, 0.02, 0.42, 0.48));

    // 4. Ponteira redonda de escape em aço escovado com interior preto oco (nivelada à esquerda sob o para-choque!)
    const exX = -0.45;
    const exY = 0.215;
    const exZ0 = zRear - 0.22;
    const exZ1 = zRear + 0.015;
    // Tubo oco (parede externa em aço escovado + borda dobrada + interior preto oco!)
    const pipeOuter = new THREE.CylinderGeometry(0.032, 0.033, exZ1 - exZ0, 10, 1, true);
    pipeOuter.rotateX(Math.PI * 0.5);
    pipeOuter.translate(exX, exY, (exZ0 + exZ1) * 0.5);
    badgeParts.push(setGeometryUvRect(pipeOuter, 0.46, 0.06, 0.76, 0.44));

    // Anel metálico chanfrado da boca do escapamento
    const pipeLip = new THREE.TorusGeometry(0.030, 0.0045, 5, 10);
    pipeLip.translate(exX, exY, exZ1);
    badgeParts.push(setGeometryUvRect(pipeLip, 0.48, 0.08, 0.74, 0.42));

    // Fundo oco preto profundo dentro da ponteira
    const pipeBore = new THREE.CircleGeometry(0.028, 10);
    pipeBore.translate(exX, exY, exZ1 - 0.005);
    badgeParts.push(setGeometryUvRect(pipeBore, 0.80, 0.08, 0.98, 0.42));
  }

  // ==========================================================================
  // 6E. ÓPTICA DIANTEIRA 3D PROFUNDA ("CHINESINHA" + REFLETOR + MILHAS + PISCAS)
  // ==========================================================================
  {
    const hwFront = evalHalfWAtZ(zNose);
    for (const side of [-1, 1] as const) {
      // 1. Farol principal retangular estreito com refletor parabólico prateado interno + lente inclinada acompanhando a cunha!
      const hX0 = side > 0 ? 0.435 : -0.648;
      const hX1 = side > 0 ? 0.648 : -0.435;
      // Refletor parabólico cromado recuado no fundo do bloco
      const refl = buildChamferedPrismBounds(hX0 + 0.008, hX1 - 0.008, 0.494, 0.618, zNose + 0.008, zNose + 0.026, 0.006);
      badgeParts.push(setGeometryUvRect(refl, 0.48, 0.08, 0.74, 0.42));
      // Lente frontal vidrada levemente inclinada (acompanhando o nariz chinesinha!)
      const lensRows: Pt3[][] = [
        [
          [hX0, 0.488, zNose - 0.012],
          [(hX0 + hX1) * 0.5, 0.488, zNose - 0.018],
          [hX1, 0.488, zNose - 0.004],
        ],
        [
          [hX0, 0.624, zNose - 0.002],
          [(hX0 + hX1) * 0.5, 0.624, zNose - 0.008],
          [hX1, 0.624, zNose + 0.006],
        ],
      ];
      frontOpticsParts.push(setGeometryUvRect(buildOrientedQuadStrip(lensRows, false), 0.01, 0.02, 0.47, 0.98));

      // 2. Farol de milha retangular junto à grade
      const mX0 = side > 0 ? 0.348 : -0.432;
      const mX1 = side > 0 ? 0.432 : -0.348;
      const milha = buildChamferedPrismBounds(mX0, mX1, 0.492, 0.620, zNose - 0.012, zNose + 0.014, 0.006);
      frontOpticsParts.push(setGeometryUvRect(milha, 0.49, 0.04, 0.67, 0.96));

      // 3. Pisca de canto envolvente âmbar/cristal (#f0a030) acompanhando a curva do para-lama!
      const tXInner = side * 0.650;
      const tXCorner = side * (hwFront - 0.014);
      const tXSide = side * (evalHalfWAtZ(zNose + 0.10) - 0.004);
      const turnRows: Pt3[][] = [
        [
          [tXInner, 0.492, zNose - 0.004],
          [tXCorner, 0.492, zNose + 0.026],
          [tXSide, 0.492, zNose + 0.112],
        ],
        [
          [tXInner, 0.622, zNose + 0.006],
          [tXCorner, 0.622, zNose + 0.036],
          [tXSide, 0.622, zNose + 0.116],
        ],
      ];
      frontOpticsParts.push(setGeometryUvRect(buildOrientedQuadStrip(turnRows, side < 0), 0.69, 0.04, 0.84, 0.96));

      // 4. Farol de neblina retangular embutido no spoiler dianteiro inferior
      const fX0 = side > 0 ? 0.40 : -0.57;
      const fX1 = side > 0 ? 0.57 : -0.40;
      const fog = buildChamferedPrismBounds(fX0, fX1, 0.195, 0.264, zFront + 0.028, zFront + 0.068, 0.006);
      frontOpticsParts.push(setGeometryUvRect(fog, 0.86, 0.06, 0.99, 0.94));
    }

    // Faixa emissiva discreta no topo do rebaixo da placa traseira (luz de placa!)
    const plateLamp = buildChamferedPrismBounds(-0.14, 0.14, 0.654, 0.666, zTailBelt - 0.008, zTailBelt + 0.004, 0.003);
    frontOpticsParts.push(setGeometryUvRect(plateLamp, 0.88, 0.15, 0.97, 0.85));
  }

  // ==========================================================================
  // 6F. ÓPTICA TRASEIRA 3D (LANTERNAS FUMÊ EM 3 ZONAS COM PROFUNDIDADE REAL)
  // ==========================================================================
  {
    for (const side of [-1, 1] as const) {
      const lxIn = side * 0.318;
      const lxMid = side * 0.540;
      const lxOut = side * 0.728;
      // Lente traseira levemente abaulada 3D acompanhando a curva da traseira (ZERO PlaneGeometry seco!)
      const rearLensRows: Pt3[][] = [
        [
          [lxIn, 0.514, zTailBelt + 0.024],
          [lxMid, 0.514, zTailBelt + 0.026],
          [lxOut, 0.514, zTailBelt + 0.016],
        ],
        [
          [lxIn, 0.595, zTailBelt + 0.027],
          [lxMid, 0.595, zTailBelt + 0.029],
          [lxOut, 0.595, zTailBelt + 0.019],
        ],
        [
          [lxIn, 0.676, zTailBelt + 0.024],
          [lxMid, 0.676, zTailBelt + 0.026],
          [lxOut, 0.676, zTailBelt + 0.016],
        ],
      ];
      // Para side > 0 (direita): cols vão da esquerda para a direita (+X), dR = +Y -> flip = true dá +Z!
      // Para side < 0 (esquerda): cols vão da direita para a esquerda (-X), dR = +Y -> flip = false dá +Z (e já espelha a seta pro canto externo!)
      const lampGeo = buildOrientedQuadStrip(rearLensRows, side > 0);
      rearOpticsParts.push(ensureIndexedUint16(lampGeo));
    }
  }

  // ==========================================================================
  // 7. FACE-WEIGHTED NORMALS (Float32) + MONTAGEM DOS 6 MESHES + 7 ZONAS DAMAGE
  // ==========================================================================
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

  // Carroceria pintada processada integralmente com Face-Weighted Normals (Float32, crease = 38°)
  const paintGeom = computeFaceWeightedNormals(mergeGeometriesUint16(paintParts, false), 38);
  archLockedVertexCount += attachDamageZoneAttributes(
    paintGeom,
    spec,
    arch,
    yBelt,
    'cad_paintBody',
    restPositionsByMesh,
    zoneVertexCounts
  );
  const paintMesh = new THREE.Mesh(paintGeom, paintMaterial);
  paintMesh.name = 'cad_paintBody';

  const glassGeom = computeFaceWeightedNormals(mergeGeometriesUint16(glassParts, false), 42);
  const glassMesh = new THREE.Mesh(glassGeom, glassMaterial);
  glassMesh.name = 'cad_glass';

  // Para-choques envolventes, borrachões, flares e aerofólio também com Face-Weighted Normals suaves!
  const trimGeom = computeFaceWeightedNormals(mergeGeometriesUint16(trimParts, true), 40);
  archLockedVertexCount += attachDamageZoneAttributes(
    trimGeom,
    spec,
    arch,
    yBelt,
    'cad_trimMatte',
    restPositionsByMesh,
    zoneVertexCounts
  );
  const trimMesh = new THREE.Mesh(trimGeom, trimMatteMaterial);
  trimMesh.name = 'cad_trimMatte';

  const badgesGeom = mergeGeometriesUint16(badgeParts, false);
  const badgesMesh = new THREE.Mesh(badgesGeom, badgesAndPlateMaterial);
  badgesMesh.name = 'cad_badgesAndPlate';

  const frontOpticsGeom = mergeGeometriesUint16(frontOpticsParts, false);
  const frontOpticsMesh = new THREE.Mesh(frontOpticsGeom, frontLightMat);
  frontOpticsMesh.name = 'cad_frontOptics';

  const rearOpticsGeom = mergeGeometriesUint16(rearOpticsParts, false);
  const rearOpticsMesh = new THREE.Mesh(rearOpticsGeom, rearLightMat);
  rearOpticsMesh.name = 'cad_rearOptics';

  bodyGroup.add(paintMesh, glassMesh, trimMesh, badgesMesh, frontOpticsMesh, rearOpticsMesh);

  // ==========================================================================
  // 8. CONJUNTO PNEU-PRIMEIRO DAS 4 RODAS + 2 PINÇAS DIANTEIRAS FIXAS
  // ==========================================================================
  const wheelsGroup = new THREE.Group();
  wheelsGroup.name = `cadWheels_${spec.id}`;

  const frontSteerPivots: THREE.Group[] = [];
  const wheelSpinPivots: THREE.Group[] = [];
  const frontCalipers: THREE.Mesh[] = [];
  const wheelFootprints: CadWheelFootprintSpec[] = [];
  const disposableGeos: THREE.BufferGeometry[] = [
    paintGeom,
    glassGeom,
    trimGeom,
    badgesGeom,
    frontOpticsGeom,
    rearOpticsGeom,
  ];

  const wheelFrontLeftGeo = buildOrbitalWheelAssemblyGeom(spec, -1, true);
  const wheelFrontRightGeo = buildOrbitalWheelAssemblyGeom(spec, 1, true);
  const wheelRearLeftGeo = buildOrbitalWheelAssemblyGeom(spec, -1, false);
  const wheelRearRightGeo = buildOrbitalWheelAssemblyGeom(spec, 1, false);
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

  // Verificação real do ponto mais baixo do pneu no espaço do mundo (yMin === 0.000 m!)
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

  const disposableMats: THREE.Material[] = [
    paintMaterial,
    glassMaterial,
    trimMatteMaterial,
    badgesAndPlateMaterial,
    frontLightMat,
    rearLightMat,
    wheelAssemblyMat,
    caliperMat,
  ];

  const damageRig: CadDamageRig = {
    zones: ['chassisCore', 'frontBumper', 'rearBumper', 'hood', 'roof', 'leftSide', 'rightSide'],
    restPositionsByMesh,
    zoneVertexCounts,
    archLockedVertexCount,
  };

  const metrics: CadCarBuildMetrics = {
    roofWidthRatio: (xRoofEdge * 2) / W,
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
  };

  const taillightAnchors: [THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(-0.54, 0.58, zTailBelt + 0.045),
    new THREE.Vector3(0.54, 0.58, zTailBelt + 0.045),
  ];

  const exhaustAnchors: THREE.Vector3[] = [new THREE.Vector3(-0.45, 0.215, zRear + 0.025)];

  let reverseWasActive = false;

  return {
    spec,
    bodyGroup,
    wheelsGroup,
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
    damageRig,
    metrics,
    setReverseLightActive(active: boolean) {
      if (active === reverseWasActive) return;
      reverseWasActive = active;
      rearLightMat.emissive.setHex(active ? 0xffe4d6 : 0xff2030);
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
