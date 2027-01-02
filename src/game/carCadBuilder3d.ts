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

export type CarPaintPresetId =
  | 'vermelho_colorado'
  | 'azul_monaco'
  | 'amarelo_sunny'
  | 'prata_lunar'
  | 'branco_star'
  | 'preto_universal';

export interface CarPaintPresetSpec {
  readonly id: CarPaintPresetId;
  readonly label: string;
  readonly swatchHex: string;
  readonly lowerSwatchHex?: string;
  readonly body: {
    readonly color: number;
    readonly metalness: number;
    readonly roughness: number;
    readonly clearcoat: number;
    readonly clearcoatRoughness: number;
    readonly envMapIntensity: number;
  };
  readonly lowerTrim: {
    readonly color: number;
    readonly metalness: number;
    readonly roughness: number;
    readonly clearcoat: number;
    readonly envMapIntensity: number;
  };
  readonly pinstripe: number;
}

export const CAR_PAINT_PRESETS_1993: readonly CarPaintPresetSpec[] = [
  {
    id: 'vermelho_colorado',
    label: 'Vermelho Colorado',
    swatchHex: '#9b0d14',
    body: { color: 0x9b0d14, metalness: 0.12, roughness: 0.27, clearcoat: 1.0, clearcoatRoughness: 0.095, envMapIntensity: 1.12 },
    lowerTrim: { color: 0x43474d, metalness: 0.09, roughness: 0.58, clearcoat: 0.05, envMapIntensity: 0.6075 },
    pinstripe: 0xd9181e,
  },
  {
    id: 'azul_monaco',
    label: 'Azul Mônaco',
    swatchHex: '#163b6b',
    lowerSwatchHex: '#8e97a4',
    body: { color: 0x163b6b, metalness: 0.58, roughness: 0.26, clearcoat: 1.0, clearcoatRoughness: 0.095, envMapIntensity: 1.18 },
    lowerTrim: { color: 0x8e97a4, metalness: 0.35, roughness: 0.42, clearcoat: 0.25, envMapIntensity: 0.85 },
    pinstripe: 0xd9181e,
  },
  {
    id: 'amarelo_sunny',
    label: 'Amarelo Sunny',
    swatchHex: '#d69f0e',
    body: { color: 0xd69f0e, metalness: 0.10, roughness: 0.28, clearcoat: 1.0, clearcoatRoughness: 0.095, envMapIntensity: 1.12 },
    lowerTrim: { color: 0x43474d, metalness: 0.09, roughness: 0.58, clearcoat: 0.05, envMapIntensity: 0.6075 },
    pinstripe: 0xd9181e,
  },
  {
    id: 'prata_lunar',
    label: 'Prata Lunar',
    swatchHex: '#b2bac4',
    body: { color: 0xb2bac4, metalness: 0.72, roughness: 0.26, clearcoat: 1.0, clearcoatRoughness: 0.095, envMapIntensity: 1.18 },
    lowerTrim: { color: 0x43474d, metalness: 0.09, roughness: 0.58, clearcoat: 0.05, envMapIntensity: 0.6075 },
    pinstripe: 0xd9181e,
  },
  {
    id: 'branco_star',
    label: 'Branco Star',
    swatchHex: '#dce1e7',
    body: { color: 0xdce1e7, metalness: 0.06, roughness: 0.29, clearcoat: 1.0, clearcoatRoughness: 0.095, envMapIntensity: 1.10 },
    lowerTrim: { color: 0x43474d, metalness: 0.09, roughness: 0.58, clearcoat: 0.05, envMapIntensity: 0.6075 },
    pinstripe: 0xd9181e,
  },
  {
    id: 'preto_universal',
    label: 'Preto Universal',
    swatchHex: '#0c0e12',
    body: { color: 0x0c0e12, metalness: 0.16, roughness: 0.27, clearcoat: 1.0, clearcoatRoughness: 0.095, envMapIntensity: 1.12 },
    lowerTrim: { color: 0x52575e, metalness: 0.10, roughness: 0.56, clearcoat: 0.05, envMapIntensity: 0.6075 },
    pinstripe: 0xd9181e,
  },
] as const;

const CAR_PAINT_PRESET_MAP: Readonly<Record<CarPaintPresetId, CarPaintPresetSpec>> = {
  vermelho_colorado: CAR_PAINT_PRESETS_1993[0],
  azul_monaco: CAR_PAINT_PRESETS_1993[1],
  amarelo_sunny: CAR_PAINT_PRESETS_1993[2],
  prata_lunar: CAR_PAINT_PRESETS_1993[3],
  branco_star: CAR_PAINT_PRESETS_1993[4],
  preto_universal: CAR_PAINT_PRESETS_1993[5],
};

let activeCarPaintPresetId: CarPaintPresetId = 'vermelho_colorado';
let activeCadCarRig: CadCarRig3D | null = null;

export function getActiveCarPaintPreset(): CarPaintPresetId {
  return activeCarPaintPresetId;
}

export function setCarPaintPreset(presetId: CarPaintPresetId): boolean {
  if (!CAR_PAINT_PRESET_MAP[presetId]) return false;
  activeCarPaintPresetId = presetId;
  activeCadCarRig?.setCarPaintPreset(presetId);
  return true;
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
  readonly bodyPaintMat: THREE.MeshPhysicalMaterial;
  readonly lowerTrimMat: THREE.MeshPhysicalMaterial;
  readonly groundLightMesh: THREE.Mesh;
  readonly headlightConesMesh: THREE.Mesh;
  readonly damageRig: CadDamageRig;
  readonly metrics: CadCarBuildMetrics;
  getActivePaintPresetId(): CarPaintPresetId;
  setCarPaintPreset(presetId: CarPaintPresetId): void;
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
  band:
    | 'silver'
    | 'caliper'
    | 'pinstripe'
    | 'satin'
    | 'blackMask'
    | 'grilleSlat'
    | 'taillightFrame'
    | 'exhaustSteel'
    | 'matte'
    | 'interior'
    | 'deadMatte'
): THREE.BufferGeometry {
  const colored = paintGeometryColor(geom, hex);
  // S2-C.31B: Normaliza UVs oriundos de buildSweptStrip (em metros > 1.0) para [0..1] antes do atlas retangular,
  // impedindo vazamento das saias ('silver' u >= 0.28) para branco/vermelho em "T"/"L" invertido nos dois lados!
  const uvAttr = colored.getAttribute('uv');
  if (uvAttr && uvAttr.count > 0) {
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (let i = 0; i < uvAttr.count; i++) {
      const u = uvAttr.getX(i);
      const v = uvAttr.getY(i);
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    if (minU < -1e-5 || maxU > 1.00001 || minV < -1e-5 || maxV > 1.00001) {
      const invU = maxU - minU > 1e-6 ? 1 / (maxU - minU) : 0;
      const invV = maxV - minV > 1e-6 ? 1 / (maxV - minV) : 0;
      for (let i = 0; i < uvAttr.count; i++) {
        const nu = invU > 0 ? THREE.MathUtils.clamp((uvAttr.getX(i) - minU) * invU, 0, 1) : 0.5;
        const nv = invV > 0 ? THREE.MathUtils.clamp((uvAttr.getY(i) - minV) * invV, 0, 1) : 0.5;
        uvAttr.setXY(i, nu, nv);
      }
      uvAttr.needsUpdate = true;
    }
  }
  if (band === 'silver') return setGeometryUvRect(colored, 0.04, 0.1, 0.26, 0.9);
  if (band === 'caliper') return setGeometryUvRect(colored, 0.295, 0.1, 0.320, 0.9);
  if (band === 'blackMask') return setGeometryUvRect(colored, 0.340, 0.1, 0.378, 0.9);
  if (band === 'pinstripe') return setGeometryUvRect(colored, 0.398, 0.1, 0.430, 0.9);
  if (band === 'satin') return setGeometryUvRect(colored, 0.450, 0.1, 0.580, 0.9);
  if (band === 'grilleSlat') return setGeometryUvRect(colored, 0.605, 0.1, 0.642, 0.9);
  if (band === 'taillightFrame') return setGeometryUvRect(colored, 0.664, 0.1, 0.703, 0.9);
  if (band === 'exhaustSteel') return setGeometryUvRect(colored, 0.715, 0.1, 0.738, 0.9);
  if (band === 'deadMatte') return setGeometryUvRect(colored, 0.955, 0.1, 0.990, 0.9);
  if (band === 'interior') return setGeometryUvRect(colored, 0.855, 0.1, 0.925, 0.9);
  return setGeometryUvRect(colored, 0.748, 0.1, 0.830, 0.9);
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
 * Normais Ponderadas por Área × Ângulo Interno com Split em Vincos Vivos (creaseAngleDeg = 36°):
 *  - Agrupa vértices por posição (tolerância 1e-4 m) e divide arestas acima de creaseAngleDeg (cos < 0.809).
 *  - Pondera cada face por (área * ângulo interno) para reflexo plano e uniforme em painéis estampados.
 *  - Preserva aBevelMask, UV, VertexColors e garante Float32Array normals + Uint16Array index (<= 65535 vértices).
 */
export function computeWeightedCreaseNormals(
  srcGeom: THREE.BufferGeometry,
  creaseAngleDeg = 36
): THREE.BufferGeometry {
  const g = ensureIndexedUint16(srcGeom);
  const posAttr = g.getAttribute('position');
  const uvAttr = g.getAttribute('uv');
  const colAttr = g.getAttribute('color');
  const bevelAttr = g.getAttribute('aBevelMask');
  const idxAttr = g.index!;
  const triCount = Math.floor(idxAttr.count / 3);
  const cosCrease = Math.cos(THREE.MathUtils.degToRad(creaseAngleDeg));

  const faceNx = new Float32Array(triCount);
  const faceNy = new Float32Array(triCount);
  const faceNz = new Float32Array(triCount);
  const faceArea = new Float32Array(triCount);
  const cornerAngles = new Float32Array(triCount * 3);
  const spatialGroups = new Map<string, number[]>();

  // S2-C.34: Tolerância espacial de 1e-3 m (1.0 mm) por eixo para soldar costuras internas entre painéis vizinhos
  const qPosKey = (x: number, y: number, z: number): string =>
    `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;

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
      faceArea[t] = Math.max(crossLen * 0.5, 1e-8);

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
  const outBevel: number[] | null = bevelAttr ? [] : null;
  const outIdx: number[] = [];
  const dedupMap = new Map<string, number>();

  for (let t = 0; t < triCount; t++) {
    if (faceArea[t] <= 0) continue;
    const fnx = faceNx[t];
    const fny = faceNy[t];
    const fnz = faceNz[t];

    const triOut: [number, number, number] = [0, 0, 0];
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
        if (faceArea[ot] <= 0) continue;
        const dot = fnx * faceNx[ot] + fny * faceNy[ot] + fnz * faceNz[ot];
        if (dot >= cosCrease) {
          const w = faceArea[ot] * Math.max(0.05, cornerAngles[cid]);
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
      const bm = bevelAttr ? bevelAttr.getX(vi) : 0;

      // S2-C.40: Deduplicação em grade de 0.2 mm (preserva micro-chanfros finos de 0.8 mm sem colapsar triângulos em arestas não-manifold!)
      const dPosKey = `${Math.round(px * 5000)},${Math.round(py * 5000)},${Math.round(pz * 5000)}`;
      const vKey =
        `${dPosKey}|${Math.round(anx * 240)},${Math.round(any * 240)},${Math.round(anz * 240)}|${Math.round(u * 200)},${Math.round(v * 200)}` +
        (colAttr ? `|${Math.round(cr * 100)},${Math.round(cg * 100)},${Math.round(cb * 100)}` : '') +
        (bevelAttr ? `|${Math.round(bm * 20)}` : '');

      let outVi = dedupMap.get(vKey);
      if (outVi === undefined) {
        outVi = outPos.length / 3;
        dedupMap.set(vKey, outVi);
        outPos.push(px, py, pz);
        outNorm.push(anx, any, anz);
        outUv.push(u, v);
        if (outCol) outCol.push(cr, cg, cb);
        if (outBevel) outBevel.push(bm);
      }
      triOut[c] = outVi;
    }
    if (triOut[0] !== triOut[1] && triOut[1] !== triOut[2] && triOut[2] !== triOut[0]) {
      outIdx.push(triOut[0], triOut[1], triOut[2]);
    }
  }

  const finalVertCount = outPos.length / 3;
  if (finalVertCount > 65535) {
    throw new Error(`[carCadBuilder3d] Weighted crease output ${finalVertCount} exceeds Uint16 limit`);
  }

  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.BufferAttribute(new Float32Array(outPos), 3));
  result.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(outNorm), 3));
  result.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(outUv), 2));
  if (outCol) {
    result.setAttribute('color', new THREE.BufferAttribute(new Float32Array(outCol), 3));
  }
  if (outBevel) {
    result.setAttribute('aBevelMask', new THREE.BufferAttribute(new Float32Array(outBevel), 1));
  }
  result.setIndex(new THREE.BufferAttribute(new Uint16Array(outIdx), 1));
  result.computeBoundingBox();
  result.computeBoundingSphere();
  if (g !== srcGeom) g.dispose();
  srcGeom.dispose();
  return result;
}

export function computeFaceWeightedNormals(
  srcGeom: THREE.BufferGeometry,
  creaseAngleDeg = 38
): THREE.BufferGeometry {
  return computeWeightedCreaseNormals(srcGeom, creaseAngleDeg);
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
  const aniso = Math.max(1, Math.min(8, maxAnisotropy));

  // --- 0A. S2-C.37B: Lataria cad_paintBody 100% uniforme via BRDF puro (paintMaterial.map = null, normalMap = null -> ZERO CanvasTexture ociosa na GPU!) ---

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

    // S2-C.29: Subfaixas calibradas dentro de [42..84): máscara negra (0.55/0.15), acetinado (0.50/0.05) e frisos grade (0.65/0.10)
    stRCtx.fillStyle = 'rgb(140,140,140)'; // 0.549 ≈ 0.55 — máscara negra interna faróis (#090b0f)
    stRCtx.fillRect(42, 0, 8, 16);
    stMCtx.fillStyle = 'rgb(38,38,38)'; // 0.149 ≈ 0.15
    stMCtx.fillRect(42, 0, 8, 16);

    // S2-C.31: Filete GTI dedicado [50..56) (u ∈ [0.391..0.437]) com cor via uniforme in-place + borrachas/acetinado [56..76)
    stRCtx.fillStyle = 'rgb(122,122,122)'; // 0.478 — filete esportivo GTI
    stRCtx.fillRect(50, 0, 6, 16);
    stMCtx.fillStyle = 'rgb(20,20,20)'; // 0.078
    stMCtx.fillRect(50, 0, 6, 16);

    // S2-C.21: Preto acetinado unificado Coluna B + borrachas (#101318, roughness 0.50, metalness 0.05!)
    stRCtx.fillStyle = 'rgb(128,128,128)'; // 0.502 ≈ 0.50
    stRCtx.fillRect(56, 0, 20, 16);
    stMCtx.fillStyle = 'rgb(13,13,13)'; // 0.051 ≈ 0.05
    stMCtx.fillRect(56, 0, 20, 16);

    // S2-C.29: Frisos horizontais da grade dianteira (#121419, roughness 0.65, metalness 0.10)
    stRCtx.fillStyle = 'rgb(166,166,166)'; // 0.651 ≈ 0.65
    stRCtx.fillRect(76, 0, 8, 16);
    stMCtx.fillStyle = 'rgb(26,26,26)'; // 0.102 ≈ 0.10
    stMCtx.fillRect(76, 0, 8, 16);

    // S2-C.30: Moldura fina das lanternas traseiras (#07080a, roughness 0.78, metalness 0.05) em [84..91)
    stRCtx.fillStyle = 'rgb(199,199,199)'; // 0.7804 ≈ 0.78
    stRCtx.fillRect(84, 0, 7, 16);
    stMCtx.fillStyle = 'rgb(13,13,13)'; // 0.0510 ≈ 0.05
    stMCtx.fillRect(84, 0, 7, 16);

    // S2-C.33B: Aço escovado escuro das ponteiras do escapamento (0x555d68, roughness 0.30, metalness 0.85) em [91..95) (u ∈ [0.711..0.742])
    stRCtx.fillStyle = 'rgb(77,77,77)'; // 0.302 ≈ 0.30
    stRCtx.fillRect(91, 0, 4, 16);
    stMCtx.fillStyle = 'rgb(217,217,217)'; // 0.851 ≈ 0.85
    stMCtx.fillRect(91, 0, 4, 16);

    stRCtx.fillStyle = 'rgb(219,219,219)'; // 0.859 — Núcleo estrutural escuro / caixas de roda
    stRCtx.fillRect(95, 0, 12, 16);
    stMCtx.fillStyle = 'rgb(0,0,0)';
    stMCtx.fillRect(95, 0, 12, 16);

    stRCtx.fillStyle = 'rgb(235,235,235)'; // 0.922 (~0.92) — Interior cabine grafite fosco (#101318, metalness 0.00)!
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

    // 2. Tala polida diamantada BBS (cromo frio #dce4ee->#ffffff em v=0.04 + AO escuro no fundo do dish junto a dishX)
    const lipGrad = wMapCtx.createLinearGradient(226, 0, 226, 256);
    lipGrad.addColorStop(0.00, '#363d49'); // fundo do dish (AO profundo junto aos raios)
    lipGrad.addColorStop(0.16, '#8490a0');
    lipGrad.addColorStop(0.42, '#e2e9f2');
    lipGrad.addColorStop(0.74, '#fafcff');
    lipGrad.addColorStop(0.92, '#ffffff');
    lipGrad.addColorStop(1.00, '#dce4ee');
    wMapCtx.fillStyle = lipGrad;
    wMapCtx.fillRect(226, 0, 102, 256);
    const lipRoughG = wRoughCtx.createLinearGradient(226, 0, 226, 256);
    lipRoughG.addColorStop(0.00, 'rgb(72,72,72)'); // ~0.28 no fundo AO da tala
    lipRoughG.addColorStop(0.24, 'rgb(46,46,46)'); // 0.180 — aro diamantado nítido sem FP16 aliasing
    lipRoughG.addColorStop(1.00, 'rgb(46,46,46)');
    wRoughCtx.fillStyle = lipRoughG;
    wRoughCtx.fillRect(226, 0, 102, 256);
    wMetalCtx.fillStyle = 'rgb(235,235,235)'; // 0.922
    wMetalCtx.fillRect(226, 0, 102, 256);

    // 3. Malha raiada prata BBS alto contraste (#bcc5d1 -> #edf3fa, rough 0.20, metal 0.86) + cavidade negra profunda (#040507, rough 0.94, metal 0.02)
    const meshGrad = wMapCtx.createLinearGradient(328, 0, 430, 174);
    meshGrad.addColorStop(0.0, '#b6c0cc');
    meshGrad.addColorStop(0.48, '#edf3fa');
    meshGrad.addColorStop(1.0, '#c2ccd8');
    wMapCtx.fillStyle = meshGrad;
    wMapCtx.fillRect(328, 0, 102, 174);
    wMapCtx.fillStyle = '#040507';
    wMapCtx.fillRect(328, 174, 102, 82);
    wRoughCtx.fillStyle = 'rgb(51,51,51)'; // 0.200
    wRoughCtx.fillRect(328, 0, 102, 174);
    wRoughCtx.fillStyle = 'rgb(240,240,240)'; // 0.941 (cavidade negra fosca)
    wRoughCtx.fillRect(328, 174, 102, 82);
    wMetalCtx.fillStyle = 'rgb(219,219,219)'; // 0.859 ≈ 0.86
    wMetalCtx.fillRect(328, 0, 102, 174);
    wMetalCtx.fillStyle = 'rgb(5,5,5)'; // 0.020 (cavidade escura sem reflexo parasita)
    wMetalCtx.fillRect(328, 174, 102, 82);

    // 4. Disco de freio aço usinado contido S2-C.50 (#5e6672 c/ sulcos concêntricos #3a404a, rough 0.32..0.52, metal 0.78 -> contrasta c/ pinça vermelha e raios prata!)
    wMapCtx.fillStyle = '#5e6672';
    wMapCtx.fillRect(430, 0, 82, 256);
    wMetalCtx.fillStyle = 'rgb(199,199,199)'; // 0.780 ≈ 0.78
    wMetalCtx.fillRect(430, 0, 82, 256);
    for (let y = 0; y < 256; y++) {
      const ringWave = 0.5 + 0.5 * Math.sin(y * 0.92) * 0.65 + 0.5 * Math.sin(y * 2.35) * 0.35;
      const wClamp = Math.min(1, Math.max(0, ringWave));
      const rVal = Math.round(82 + wClamp * 51); // 0.322..0.522 (0.32..0.52!)
      const bVal = Math.round(108 + wClamp * 52);
      const aR = Math.round(58 + wClamp * 36); // #3a404a -> #5e6672
      const aG = Math.round(64 + wClamp * 38);
      const aB = Math.round(74 + wClamp * 40);
      wRoughCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
      wRoughCtx.fillRect(430, y, 82, 1);
      wBumpCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      wBumpCtx.fillRect(430, y, 82, 1);
      wMapCtx.fillStyle = `rgb(${aR},${aG},${aB})`;
      wMapCtx.fillRect(430, y, 82, 1);
    }
    // Ranhuras e furos sutis de ventilação no rotor
    wMapCtx.fillStyle = '#262b32';
    wBumpCtx.fillStyle = 'rgb(36,36,36)';
    wRoughCtx.fillStyle = 'rgb(184,184,184)';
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

    // 1. Farol principal retangular Cibié/Arteb S2-C.45 (512×256 em px 0..512, py 0..256):
    //    Alto contraste parabólico (#283240 topo/base -> #e6ecf2 faixa central), vinheta retangular de profundidade, moldura interna 11 px e feixe halógeno horizontal difuso!
    const [hlC, hlCtx] = makeCanvas(512, 256);
    const [hlEmC, hlEmCtx] = makeCanvas(512, 256);
    if (hlCtx && hlEmCtx) {
      hlCtx.fillStyle = '#283240';
      hlCtx.fillRect(0, 0, 512, 256);
      const hlGradV = hlCtx.createLinearGradient(0, 10, 0, 246);
      hlGradV.addColorStop(0.00, '#283240');
      hlGradV.addColorStop(0.18, '#475466');
      hlGradV.addColorStop(0.42, '#cfd8e2');
      hlGradV.addColorStop(0.50, '#e6ecf2');
      hlGradV.addColorStop(0.58, '#d2dbe5');
      hlGradV.addColorStop(0.82, '#475466');
      hlGradV.addColorStop(1.00, '#283240');
      hlCtx.fillStyle = hlGradV;
      hlCtx.fillRect(11, 11, 490, 234);

      // Vinheta retangular lateral escurecendo cantos (profundidade real de caixa 25 mm!)
      const hlGradH = hlCtx.createLinearGradient(11, 0, 501, 0);
      hlGradH.addColorStop(0.00, 'rgba(18,24,32,0.72)');
      hlGradH.addColorStop(0.14, 'rgba(30,38,48,0.28)');
      hlGradH.addColorStop(0.50, 'rgba(255,250,238,0.14)');
      hlGradH.addColorStop(0.86, 'rgba(30,38,48,0.28)');
      hlGradH.addColorStop(1.00, 'rgba(18,24,32,0.72)');
      hlCtx.fillStyle = hlGradH;
      hlCtx.fillRect(11, 11, 490, 234);

      // Faixa horizontal quente central difusa (sem disco branco duro!)
      hlCtx.save();
      hlCtx.translate(256, 134);
      hlCtx.scale(2.6, 1.0);
      const warmBand = hlCtx.createRadialGradient(0, 0, 6, 0, 0, 74);
      warmBand.addColorStop(0.00, 'rgba(255,244,218,0.78)');
      warmBand.addColorStop(0.42, 'rgba(255,232,188,0.36)');
      warmBand.addColorStop(0.78, 'rgba(220,228,238,0.10)');
      warmBand.addColorStop(1.00, 'rgba(40,50,64,0.0)');
      hlCtx.fillStyle = warmBand;
      hlCtx.beginPath(); hlCtx.arc(0, 0, 74, 0, Math.PI * 2); hlCtx.fill();
      hlCtx.restore();

      // Facetas parabólicas nítidas Cibié/Arteb com degraus prateados de refletor e zona central H4
      hlCtx.strokeStyle = 'rgba(255,255,255,0.34)';
      hlCtx.lineWidth = 1.8;
      hlCtx.strokeRect(28, 22, 456, 212);
      hlCtx.strokeStyle = 'rgba(225,236,248,0.22)';
      hlCtx.lineWidth = 1.2;
      hlCtx.strokeRect(56, 40, 400, 176);
      hlCtx.strokeStyle = 'rgba(20,26,36,0.56)';
      hlCtx.lineWidth = 1.6;
      hlCtx.beginPath();
      hlCtx.moveTo(11, 11); hlCtx.lineTo(186, 98);
      hlCtx.moveTo(501, 11); hlCtx.lineTo(326, 98);
      hlCtx.moveTo(11, 245); hlCtx.lineTo(186, 158);
      hlCtx.moveTo(501, 245); hlCtx.lineTo(326, 158);
      hlCtx.stroke();
      // Escudo discreto da cápsula H4 central
      hlCtx.fillStyle = 'rgba(32,38,48,0.65)';
      hlCtx.beginPath();
      hlCtx.arc(256, 128, 26, 0, Math.PI * 2);
      hlCtx.fill();
      hlCtx.strokeStyle = 'rgba(255,248,230,0.45)';
      hlCtx.lineWidth = 1.8;
      hlCtx.beginPath();
      hlCtx.arc(256, 128, 27, 0, Math.PI * 2);
      hlCtx.stroke();

      // Moldura perimetral preta interna de 11 px simulando selo da carcaça
      hlCtx.fillStyle = '#080a0e';
      hlCtx.fillRect(0, 0, 512, 11);
      hlCtx.fillRect(0, 245, 512, 11);
      hlCtx.fillRect(0, 0, 11, 256);
      hlCtx.fillRect(501, 0, 11, 256);

      // emissiveMap S2-C.45: feixe halógeno horizontal difuso (~72% largura × ~46% altura, corte suave de farol baixo no topo, ZERO disco recortado!)
      hlEmCtx.fillStyle = '#050608';
      hlEmCtx.fillRect(0, 0, 512, 256);
      hlEmCtx.save();
      hlEmCtx.translate(256, 138);
      hlEmCtx.scale(184 / 59, 1.0); // rx = 184 px (~72% de 512), ry = 59 px (~46% de 256)
      const emEllip = hlEmCtx.createRadialGradient(0, -4, 4, 0, 0, 59);
      emEllip.addColorStop(0.00, '#fff3d4');
      emEllip.addColorStop(0.32, '#ffe1a8');
      emEllip.addColorStop(0.62, '#ffcf8c');
      emEllip.addColorStop(0.84, '#4e3b20');
      emEllip.addColorStop(1.00, '#050608');
      hlEmCtx.fillStyle = emEllip;
      hlEmCtx.beginPath(); hlEmCtx.arc(0, 0, 59, 0, Math.PI * 2); hlEmCtx.fill();
      hlEmCtx.restore();

      // Corte suave de farol baixo no topo da parábola (y < 108) + leve textura horizontal de difusão nas estrias
      const cutoffGrad = hlEmCtx.createLinearGradient(0, 58, 0, 120);
      cutoffGrad.addColorStop(0.00, 'rgba(5,6,8,0.92)');
      cutoffGrad.addColorStop(0.55, 'rgba(5,6,8,0.48)');
      cutoffGrad.addColorStop(1.00, 'rgba(5,6,8,0.0)');
      hlEmCtx.fillStyle = cutoffGrad;
      hlEmCtx.fillRect(0, 0, 512, 122);
      for (let x = 20; x < 492; x += 6) {
        hlEmCtx.fillStyle = 'rgba(10,12,16,0.14)';
        hlEmCtx.fillRect(x, 68, 1.5, 134);
      }

      fobCtx.drawImage(hlC, 0, 0);
      fobEmCtx.drawImage(hlEmC, 0, 0);
    }
    fobRCtx.fillStyle = 'rgb(36,36,36)'; // roughness 0.141 ≈ 0.14 no refletor cromado parabólico
    fobRCtx.fillRect(0, 0, 512, 256);
    fobMCtx.fillStyle = 'rgb(230,230,230)'; // metalness 0.902 ≈ 0.90!
    fobMCtx.fillRect(0, 0, 512, 256);

    // 2. Pisca de Canto Âmbar OEM 1993 S3-V11C (256×256 em px 512..768, py 0..256):
    //    ~70% da célula em refletor âmbar quente (#f6a228 -> #e87810 -> #b84a06) com estrias verticais + moldura fina cromada + emissivo âmbar suave!
    fobCtx.fillStyle = '#0e1116';
    fobCtx.fillRect(512, 0, 256, 256);
    const ccG = fobCtx.createRadialGradient(640, 128, 16, 640, 128, 142);
    ccG.addColorStop(0.00, '#ffcb68');
    ccG.addColorStop(0.28, '#f49018');
    ccG.addColorStop(0.68, '#d66008');
    ccG.addColorStop(0.86, '#9e3e04');
    ccG.addColorStop(0.95, '#7c8592');
    ccG.addColorStop(1.00, '#383e48');
    fobCtx.fillStyle = ccG;
    fobCtx.fillRect(518, 6, 244, 244);
    fobCtx.strokeStyle = 'rgba(18,22,28,0.78)';
    fobCtx.lineWidth = 6;
    fobCtx.strokeRect(518, 6, 244, 244);
    // Refletor âmbar principal cobrindo ~70% da célula (206×206 px) com estrias ópticas verticais nítidas
    const amberCellG = fobCtx.createRadialGradient(640, 128, 14, 640, 128, 114);
    amberCellG.addColorStop(0.00, '#ffd478');
    amberCellG.addColorStop(0.32, '#f59216');
    amberCellG.addColorStop(0.72, '#cc5a06');
    amberCellG.addColorStop(1.00, '#782e03');
    fobCtx.fillStyle = amberCellG;
    fobCtx.fillRect(536, 24, 208, 208);
    for (let x = 540; x < 742; x += 6) {
      fobCtx.fillStyle = 'rgba(255, 224, 152, 0.24)';
      fobCtx.fillRect(x, 26, 1.5, 204);
      fobCtx.fillStyle = 'rgba(92, 32, 2, 0.26)';
      fobCtx.fillRect(x + 3.0, 26, 1.4, 204);
    }
    for (const rRing of [52, 78, 102]) {
      fobCtx.strokeStyle = 'rgba(255, 214, 130, 0.22)';
      fobCtx.lineWidth = 1.4;
      fobCtx.beginPath(); fobCtx.arc(640, 128, rRing, 0, Math.PI * 2); fobCtx.stroke();
    }
    // Bulbo central incandescente âmbar (r = 38 px)
    const amberCoreR = 38;
    const acG = fobCtx.createRadialGradient(640, 128, 4, 640, 128, amberCoreR);
    acG.addColorStop(0.00, '#fff0b8');
    acG.addColorStop(0.42, '#ffab28');
    acG.addColorStop(0.82, '#d86606');
    acG.addColorStop(1.00, 'rgba(210,96,8,0.0)');
    fobCtx.fillStyle = acG;
    fobCtx.beginPath(); fobCtx.arc(640, 128, amberCoreR, 0, Math.PI * 2); fobCtx.fill();

    fobRCtx.fillStyle = 'rgb(38,38,38)'; // borda fina cromada
    fobRCtx.fillRect(512, 0, 256, 256);
    fobMCtx.fillStyle = 'rgb(212,212,212)';
    fobMCtx.fillRect(512, 0, 256, 256);
    // Área refletora âmbar (~70% da célula): dielétrico-acrílico âmbar polido
    fobRCtx.fillStyle = 'rgb(44,44,44)';
    fobRCtx.fillRect(536, 24, 208, 208);
    fobMCtx.fillStyle = 'rgb(52,52,52)';
    fobMCtx.fillRect(536, 24, 208, 208);
    // Emissivo âmbar suave cobrindo o miolo óptico sem estourar o Bloom Rec.709
    fobEmCtx.fillStyle = '#000000';
    fobEmCtx.fillRect(512, 0, 256, 256);
    const aEm = fobEmCtx.createRadialGradient(640, 128, 6, 640, 128, 98);
    aEm.addColorStop(0.00, '#783806');
    aEm.addColorStop(0.45, '#522203');
    aEm.addColorStop(0.82, '#240d01');
    aEm.addColorStop(1.00, '#000000');
    fobEmCtx.fillStyle = aEm;
    fobEmCtx.fillRect(532, 20, 216, 216);

    // 3. Milha redondo dianteiro parabólico Cibié/Oscar S2-C.50 (px 768..1024, py 0..256 — u ∈ [0.75..1.00], v ∈ [0.75..1.00])
    //    Vinheta parabólica real (topo/base #343a44 -> centro cromado #d8dee6) + feixe quente suave #6e6858 (~45% menos saturado que neblinas inferiores!)
    fobCtx.fillStyle = '#12151b';
    fobCtx.fillRect(768, 0, 256, 256);
    const auxVertG = fobCtx.createLinearGradient(768, 8, 768, 248);
    auxVertG.addColorStop(0.00, '#343a44');
    auxVertG.addColorStop(0.26, '#6e7784');
    auxVertG.addColorStop(0.50, '#d8dee6');
    auxVertG.addColorStop(0.74, '#6e7784');
    auxVertG.addColorStop(1.00, '#343a44');
    fobCtx.fillStyle = auxVertG;
    fobCtx.beginPath();
    fobCtx.arc(896, 128, 122, 0, Math.PI * 2);
    fobCtx.fill();
    const auxRadG = fobCtx.createRadialGradient(896, 128, 10, 896, 128, 122);
    auxRadG.addColorStop(0.00, 'rgba(232,238,245,0.68)');
    auxRadG.addColorStop(0.45, 'rgba(182,192,204,0.22)');
    auxRadG.addColorStop(0.80, 'rgba(48,54,64,0.52)');
    auxRadG.addColorStop(1.00, 'rgba(14,17,22,0.92)');
    fobCtx.fillStyle = auxRadG;
    fobCtx.beginPath();
    fobCtx.arc(896, 128, 122, 0, Math.PI * 2);
    fobCtx.fill();
    // Estrias verticais nítidas + anéis parabólicos + calotinha da lâmpada H3 Cibié
    for (let x = 782; x < 1012; x += 6) {
      fobCtx.fillStyle = 'rgba(20,24,32,0.22)';
      fobCtx.fillRect(x, 12, 1.4, 232);
      fobCtx.fillStyle = 'rgba(242,248,255,0.26)';
      fobCtx.fillRect(x + 2.8, 12, 1.2, 232);
    }
    fobCtx.strokeStyle = 'rgba(255,255,255,0.34)';
    fobCtx.lineWidth = 2.0;
    fobCtx.beginPath();
    fobCtx.arc(896, 128, 96, 0, Math.PI * 2);
    fobCtx.stroke();
    fobCtx.strokeStyle = 'rgba(24,28,36,0.62)';
    fobCtx.lineWidth = 3;
    fobCtx.beginPath();
    fobCtx.arc(896, 128, 72, 0, Math.PI * 2);
    fobCtx.stroke();
    fobCtx.fillStyle = '#505866';
    fobCtx.beginPath();
    fobCtx.arc(896, 128, 18, 0, Math.PI * 2);
    fobCtx.fill();
    fobCtx.strokeStyle = '#d4dce6';
    fobCtx.lineWidth = 2.2;
    fobCtx.beginPath();
    fobCtx.arc(896, 128, 19, 0, Math.PI * 2);
    fobCtx.stroke();
    fobCtx.strokeStyle = '#0c0e13';
    fobCtx.lineWidth = 10;
    fobCtx.beginPath();
    fobCtx.arc(896, 128, 120, 0, Math.PI * 2);
    fobCtx.stroke();
    fobRCtx.fillStyle = 'rgb(34,34,34)'; // ~0.133 refletor parabólico polido
    fobRCtx.fillRect(768, 0, 256, 256);
    fobMCtx.fillStyle = 'rgb(220,220,220)'; // ~0.863 cromo refletor (zero aspecto leitoso!)
    fobMCtx.fillRect(768, 0, 256, 256);
    fobEmCtx.fillStyle = '#000000';
    fobEmCtx.fillRect(768, 0, 256, 256);
    const auxEmG = fobEmCtx.createRadialGradient(896, 128, 6, 896, 128, 110);
    auxEmG.addColorStop(0.00, '#6e6858'); // S2-C.50: filamento/feixe quente suave (~45% menos intenso que neblinas inferiores #c8bc9c!)
    auxEmG.addColorStop(0.42, '#4d483c');
    auxEmG.addColorStop(0.76, '#1c1a16');
    auxEmG.addColorStop(1.00, '#000000');
    fobEmCtx.fillStyle = auxEmG;
    fobEmCtx.beginPath();
    fobEmCtx.arc(896, 128, 110, 0, Math.PI * 2);
    fobEmCtx.fill();

    // 4. Farol de neblina retangular HALÓGENO CRISTAL SELETIVO 4200K S2-C.47 (px 0..512, py 256..512):
    //    Refletor limpo (#b8b2a2 -> #fff1c8) com estrias verticais e emissivo suave (#c8bc9c) sem laranja barrento!
    fobCtx.fillStyle = '#121418';
    fobCtx.fillRect(0, 256, 512, 256);
    const fgG = fobCtx.createLinearGradient(0, 264, 0, 504);
    fgG.addColorStop(0.00, '#b8b2a2');
    fgG.addColorStop(0.24, '#e4dcc6');
    fgG.addColorStop(0.50, '#fff1c8');
    fgG.addColorStop(0.76, '#e4dcc6');
    fgG.addColorStop(1.00, '#b8b2a2');
    fobCtx.fillStyle = fgG;
    fobCtx.fillRect(8, 264, 496, 240);
    const fgRad = fobCtx.createRadialGradient(256, 384, 24, 256, 384, 260);
    fgRad.addColorStop(0.00, 'rgba(255,246,216,0.72)');
    fgRad.addColorStop(0.45, 'rgba(255,241,200,0.28)');
    fgRad.addColorStop(0.82, 'rgba(176,170,154,0.36)');
    fgRad.addColorStop(1.00, 'rgba(54,52,48,0.72)');
    fobCtx.fillStyle = fgRad;
    fobCtx.fillRect(8, 264, 496, 240);
    for (let x = 14; x < 498; x += 8) {
      fobCtx.fillStyle = 'rgba(92,88,78,0.24)';
      fobCtx.fillRect(x, 268, 1.8, 232);
      fobCtx.fillStyle = 'rgba(255,250,232,0.34)';
      fobCtx.fillRect(x + 3.2, 268, 1.4, 232);
    }
    fobCtx.strokeStyle = '#0e1015';
    fobCtx.lineWidth = 8;
    fobCtx.strokeRect(4, 260, 504, 248);
    fobRCtx.fillStyle = 'rgb(38,38,38)'; // rough ~0.149
    fobRCtx.fillRect(8, 264, 496, 240);
    fobMCtx.fillStyle = 'rgb(148,148,148)'; // refletor halógeno cristal 4200K limpo!
    fobMCtx.fillRect(8, 264, 496, 240);
    fobEmCtx.fillStyle = '#000000';
    fobEmCtx.fillRect(0, 256, 512, 256);
    const fgEm = fobEmCtx.createRadialGradient(256, 384, 16, 256, 384, 235);
    fgEm.addColorStop(0.00, '#c8bc9c'); // S2-C.47: halógeno 4200K limpo sem estourar nem virar laranja barrento!
    fgEm.addColorStop(0.45, '#a69c80');
    fgEm.addColorStop(0.82, '#524d3f');
    fgEm.addColorStop(1.00, '#0c0b09');
    fobEmCtx.fillStyle = fgEm;
    fobEmCtx.fillRect(14, 270, 484, 228);
    fobEmCtx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let x = 14; x < 498; x += 8) fobEmCtx.fillRect(x, 270, 1.8, 228);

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
    fobEmCtx.fillStyle = '#08090c';
    fobEmCtx.fillRect(512, 256, 512, 192);
    // Gradiente vertical suave simulando os 2 focos OEM de iluminação da placa traseira (#3b352a topo -> #2a251d centro -> #181510 base)
    const plEmGrad = fobEmCtx.createLinearGradient(524, 270, 524, 434);
    plEmGrad.addColorStop(0.00, '#3b352a');
    plEmGrad.addColorStop(0.50, '#2a251d');
    plEmGrad.addColorStop(1.00, '#181510');
    fobEmCtx.fillStyle = plEmGrad;
    fobEmCtx.fillRect(524, 270, 488, 164);
    fobEmCtx.fillStyle = '#000000';
    fobEmCtx.fillRect(524, 268, 488, 44);
    fobEmCtx.font = '900 94px monospace';
    fobEmCtx.textAlign = 'center';
    fobEmCtx.textBaseline = 'middle';
    fobEmCtx.fillText(plateText, 512 + 256, 256 + 124);

    // 5b. S2-C.33: Face traseira do espelho retrovisor refletivo (color: #b8c4d0, metalness: 0.90, roughness: 0.10) em py 456..504 (u ∈ [0.51..0.99], v ∈ [0.508..0.550])
    fobCtx.fillStyle = '#b8c4d0';
    fobCtx.fillRect(512, 452, 512, 56);
    fobRCtx.fillStyle = 'rgb(26,26,26)'; // 0.102 ≈ 0.10
    fobRCtx.fillRect(512, 452, 512, 56);
    fobMCtx.fillStyle = 'rgb(230,230,230)'; // 0.902 ≈ 0.90
    fobMCtx.fillRect(512, 452, 512, 56);
    fobEmCtx.fillStyle = '#000000';
    fobEmCtx.fillRect(512, 452, 512, 56);

    // 6. S2-C.33E: Badges em tipografia bold espessa (~72% da altura do canvas) sobre placa grafite justa (#14171e, 5 px padding) — zero erosão com alphaTest: 0.22 e sem mipmaps!
    fobCtx.clearRect(0, 512, 256, 192);
    const drawRoundedBadgePlaque = (
      ctx: CanvasRenderingContext2D,
      x: number,
      y: number,
      w: number,
      h: number,
      r = 6
    ) => {
      ctx.fillStyle = '#14171e';
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
      ctx.fill();
    };

    // S3-V11C: Rear-right "GT-2000" (identidade própria: placa grafite opaca #14171e + borda metálica + "GT" alumínio, traço vermelho, "2000" alumínio)
    const [bRearC, bRearCtx] = makeCanvas(256, 64);
    if (bRearCtx) {
      bRearCtx.fillStyle = '#14171e';
      bRearCtx.fillRect(0, 0, 256, 64);
      bRearCtx.strokeStyle = '#626b7a';
      bRearCtx.lineWidth = 2;
      bRearCtx.strokeRect(4, 4, 248, 56);

      bRearCtx.textBaseline = 'middle';
      bRearCtx.textAlign = 'left';
      bRearCtx.lineJoin = 'round';
      bRearCtx.miterLimit = 2;

      bRearCtx.font = '900 44px sans-serif';
      const wGT = bRearCtx.measureText('GT').width;
      bRearCtx.font = '900 40px sans-serif';
      const w2000 = bRearCtx.measureText('2000').width;
      const dashGap = 7;
      const dashW = 16;
      const contentW = wGT + dashGap + dashW + dashGap + w2000;
      let cx = Math.max(8, Math.round((256 - contentW) * 0.5));

      bRearCtx.font = '900 44px sans-serif';
      bRearCtx.lineWidth = 1.8;
      bRearCtx.strokeStyle = '#edf2f7';
      bRearCtx.fillStyle = '#edf2f7';
      bRearCtx.strokeText('GT', cx, 33);
      bRearCtx.fillText('GT', cx, 33);
      cx += wGT + dashGap;

      bRearCtx.fillStyle = '#e62229';
      bRearCtx.fillRect(Math.round(cx), 27, dashW, 10);
      cx += dashW + dashGap;

      bRearCtx.font = '900 40px sans-serif';
      bRearCtx.lineWidth = 1.6;
      bRearCtx.strokeStyle = '#edf2f7';
      bRearCtx.fillStyle = '#edf2f7';
      bRearCtx.strokeText('2000', cx, 33);
      bRearCtx.fillText('2000', cx, 33);
      fobCtx.drawImage(bRearC, 0, 512);
    }

    // S3-V11C: Rear-left "RIO" (identidade própria: placa grafite 100% opaca + borda metálica + tipografia reta esportiva)
    const [bGlC, bGlCtx] = makeCanvas(256, 64);
    if (bGlCtx) {
      bGlCtx.fillStyle = '#14171e';
      bGlCtx.fillRect(0, 0, 256, 64);
      bGlCtx.strokeStyle = '#626b7a';
      bGlCtx.lineWidth = 2;
      bGlCtx.strokeRect(4, 4, 248, 56);

      bGlCtx.textBaseline = 'middle';
      bGlCtx.textAlign = 'center';
      bGlCtx.lineJoin = 'round';
      bGlCtx.miterLimit = 2;
      bGlCtx.font = '900 48px sans-serif';
      bGlCtx.lineWidth = 2.0;
      bGlCtx.strokeStyle = '#eef2f8';
      bGlCtx.fillStyle = '#eef2f8';
      bGlCtx.strokeText('RIO', 128, 34);
      bGlCtx.fillText('RIO', 128, 34);
      fobCtx.drawImage(bGlC, 0, 576);
    }
    // S2-C.33C: Badge lateral "GT 2.0" bold espesso e legível (preservado intacto!)
    const [bSideC, bSideCtx] = makeCanvas(256, 64);
    if (bSideCtx) {
      bSideCtx.clearRect(0, 0, 256, 64);
      bSideCtx.lineJoin = 'round';
      bSideCtx.miterLimit = 2;

      // Barra inclinada vermelha espessa à esquerda com borda grafite 4 px
      bSideCtx.fillStyle = '#101216';
      bSideCtx.beginPath();
      bSideCtx.moveTo(6, 56);
      bSideCtx.lineTo(24, 8);
      bSideCtx.lineTo(48, 8);
      bSideCtx.lineTo(30, 56);
      bSideCtx.closePath();
      bSideCtx.fill();
      bSideCtx.fillStyle = '#e61c24';
      bSideCtx.beginPath();
      bSideCtx.moveTo(12, 51);
      bSideCtx.lineTo(26, 13);
      bSideCtx.lineTo(42, 13);
      bSideCtx.lineTo(28, 51);
      bSideCtx.closePath();
      bSideCtx.fill();

      // Tipografia bold espessa sem linhas finas/sub-pixel
      bSideCtx.textBaseline = 'middle';
      bSideCtx.textAlign = 'left';
      bSideCtx.font = '900 italic 48px sans-serif';
      bSideCtx.strokeStyle = '#101216';
      bSideCtx.lineWidth = 8;
      bSideCtx.strokeText('GT', 48, 34);
      bSideCtx.fillStyle = '#edf2f7';
      bSideCtx.fillText('GT', 48, 34);

      bSideCtx.font = '900 italic 42px sans-serif';
      bSideCtx.strokeStyle = '#101216';
      bSideCtx.lineWidth = 8;
      bSideCtx.strokeText('2.0', 142, 34);
      bSideCtx.fillStyle = '#e61c24';
      bSideCtx.fillText('2.0', 142, 34);

      fobCtx.drawImage(bSideC, 0, 640);
    }
    // Badges esmaltados nítidos e legíveis em qualquer cor de lataria (placa grafite acetinada + letras prata vivas)
    fobRCtx.fillStyle = 'rgb(88,88,88)';
    fobRCtx.fillRect(0, 512, 256, 128);
    fobRCtx.fillStyle = 'rgb(62,62,62)';
    fobRCtx.fillRect(0, 640, 256, 64);
    fobMCtx.fillStyle = 'rgb(112,112,112)';
    fobMCtx.fillRect(0, 512, 256, 128);
    fobMCtx.fillStyle = 'rgb(28,28,28)';
    fobMCtx.fillRect(88, 512, 34, 64);
    // Badge lateral: dielétrico-prata equilibrado (sem estouro rosa/cinza de céu) + vermelho sólido
    fobMCtx.fillStyle = 'rgb(56,56,56)';
    fobMCtx.fillRect(0, 640, 256, 64);
    fobMCtx.fillStyle = 'rgb(20,20,20)';
    fobMCtx.fillRect(0, 640, 52, 64);
    fobMCtx.fillRect(136, 640, 120, 64);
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

    // 9. S3-V11C: Emblema circular geométrico original na grade dianteira (hexágono cromado + 2 barras diagonais prata, zero marca registrada!)
    fobCtx.clearRect(768, 512, 256, 256);
    const embCx = 896;
    const embCy = 640;
    const embOuterR = 114;
    // Base circular preto fosco automotivo (alpha 1 dentro do círculo, alpha 0 nos cantos para recorte limpo)
    fobCtx.fillStyle = '#0c0e13';
    fobCtx.beginPath();
    fobCtx.arc(embCx, embCy, embOuterR, 0, Math.PI * 2);
    fobCtx.fill();

    // Gradiente cromado automotivo realista para anel externo, escudo hexagonal e barras diagonais
    const embChrome = fobCtx.createLinearGradient(784, 528, 1008, 752);
    embChrome.addColorStop(0.00, '#ffffff');
    embChrome.addColorStop(0.35, '#dce4ee');
    embChrome.addColorStop(0.68, '#f4f8fc');
    embChrome.addColorStop(1.00, '#9eaab8');

    const traceHexPath = (ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) => {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI) / 3 - Math.PI / 6;
        const hx = cx + Math.cos(ang) * r;
        const hy = cy + Math.sin(ang) * r;
        if (i === 0) ctx.moveTo(hx, hy);
        else ctx.lineTo(hx, hy);
      }
      ctx.closePath();
    };
    const traceSlash1 = (ctx: CanvasRenderingContext2D) => {
      ctx.beginPath();
      ctx.moveTo(embCx - 42, embCy + 42);
      ctx.lineTo(embCx + 12, embCy - 48);
      ctx.lineTo(embCx + 30, embCy - 48);
      ctx.lineTo(embCx - 24, embCy + 42);
      ctx.closePath();
    };
    const traceSlash2 = (ctx: CanvasRenderingContext2D) => {
      ctx.beginPath();
      ctx.moveTo(embCx - 10, embCy + 42);
      ctx.lineTo(embCx + 44, embCy - 48);
      ctx.lineTo(embCx + 58, embCy - 48);
      ctx.lineTo(embCx + 4, embCy + 42);
      ctx.closePath();
    };

    fobCtx.save();
    fobCtx.beginPath();
    fobCtx.arc(embCx, embCy, embOuterR - 12, 0, Math.PI * 2);
    fobCtx.clip();

    // Escudo hexagonal geométrico em cromo polido
    fobCtx.strokeStyle = '#1b2028';
    fobCtx.lineWidth = 17;
    fobCtx.lineJoin = 'miter';
    traceHexPath(fobCtx, embCx, embCy, 74);
    fobCtx.stroke();
    fobCtx.strokeStyle = embChrome;
    fobCtx.lineWidth = 11;
    traceHexPath(fobCtx, embCx, embCy, 74);
    fobCtx.stroke();

    // 2 barras diagonais esportivas paralelas em prata/cromo no núcleo do hexágono
    fobCtx.fillStyle = embChrome;
    traceSlash1(fobCtx);
    fobCtx.fill();
    traceSlash2(fobCtx);
    fobCtx.fill();
    fobCtx.restore();

    // Anel externo cromado com bisel sutil
    fobCtx.strokeStyle = '#202630';
    fobCtx.lineWidth = 20;
    fobCtx.beginPath();
    fobCtx.arc(embCx, embCy, embOuterR - 10, 0, Math.PI * 2);
    fobCtx.stroke();
    fobCtx.strokeStyle = embChrome;
    fobCtx.lineWidth = 14;
    fobCtx.beginPath();
    fobCtx.arc(embCx, embCy, embOuterR - 10, 0, Math.PI * 2);
    fobCtx.stroke();

    // PBR do emblema geométrico (fundo preto fosco vs cromo polido no anel, hexágono e barras)
    fobRCtx.fillStyle = 'rgb(150,150,150)';
    fobRCtx.fillRect(768, 512, 256, 256);
    fobRCtx.strokeStyle = 'rgb(36,36,36)';
    fobRCtx.lineWidth = 18;
    fobRCtx.beginPath();
    fobRCtx.arc(embCx, embCy, embOuterR - 10, 0, Math.PI * 2);
    fobRCtx.stroke();
    fobRCtx.lineWidth = 12;
    traceHexPath(fobRCtx, embCx, embCy, 74);
    fobRCtx.stroke();
    fobRCtx.fillStyle = 'rgb(36,36,36)';
    traceSlash1(fobRCtx); fobRCtx.fill();
    traceSlash2(fobRCtx); fobRCtx.fill();

    fobMCtx.fillStyle = 'rgb(16,16,16)';
    fobMCtx.fillRect(768, 512, 256, 256);
    fobMCtx.strokeStyle = 'rgb(232,232,232)';
    fobMCtx.lineWidth = 18;
    fobMCtx.beginPath();
    fobMCtx.arc(embCx, embCy, embOuterR - 10, 0, Math.PI * 2);
    fobMCtx.stroke();
    fobMCtx.lineWidth = 12;
    traceHexPath(fobMCtx, embCx, embCy, 74);
    fobMCtx.stroke();
    fobMCtx.fillStyle = 'rgb(232,232,232)';
    traceSlash1(fobMCtx); fobMCtx.fill();
    traceSlash2(fobMCtx); fobMCtx.fill();
  }
  const frontOpticsBadgesMap = new THREE.CanvasTexture(fobC);
  frontOpticsBadgesMap.colorSpace = THREE.SRGBColorSpace;
  frontOpticsBadgesMap.anisotropy = aniso;
  frontOpticsBadgesMap.generateMipmaps = true;
  frontOpticsBadgesMap.minFilter = THREE.LinearMipmapLinearFilter;
  frontOpticsBadgesMap.magFilter = THREE.LinearFilter;
  const frontOpticsBadgesEmissiveMap = new THREE.CanvasTexture(fobEmC);
  frontOpticsBadgesEmissiveMap.colorSpace = THREE.SRGBColorSpace;
  frontOpticsBadgesEmissiveMap.anisotropy = aniso;
  frontOpticsBadgesEmissiveMap.generateMipmaps = true;
  frontOpticsBadgesEmissiveMap.minFilter = THREE.LinearMipmapLinearFilter;
  frontOpticsBadgesEmissiveMap.magFilter = THREE.LinearFilter;
  const frontOpticsBadgesRoughMap = new THREE.CanvasTexture(fobRghC);
  frontOpticsBadgesRoughMap.colorSpace = THREE.NoColorSpace;
  frontOpticsBadgesRoughMap.anisotropy = aniso;
  frontOpticsBadgesRoughMap.generateMipmaps = true;
  frontOpticsBadgesRoughMap.minFilter = THREE.LinearMipmapLinearFilter;
  frontOpticsBadgesRoughMap.magFilter = THREE.LinearFilter;
  const frontOpticsBadgesMetalMap = new THREE.CanvasTexture(fobMetC);
  frontOpticsBadgesMetalMap.colorSpace = THREE.NoColorSpace;
  frontOpticsBadgesMetalMap.anisotropy = aniso;
  frontOpticsBadgesMetalMap.generateMipmaps = true;
  frontOpticsBadgesMetalMap.minFilter = THREE.LinearMipmapLinearFilter;
  frontOpticsBadgesMetalMap.magFilter = THREE.LinearFilter;

  // --- C. S2-C.30: Lanternas Traseiras "Arteb Fumê" Gol GTI 1993 (512×256 — células reais!)
  //     Convenção UV simétrica: u = 0 (px = 0) = borda INTERNA perto da placa | u = 1 (px = 512) = quina EXTERNA / asa lateral!
  //     Faixa superior (46% = 118 px, py 0..118):
  //       - Célula interna (48% = 246 px, px 0..244): ré cristal-fumê (#2e343d + refletor prateado suave #5b6472 + estrias verticais)
  //       - Septo vertical escuro (4 px, px 244..248): #08090c
  //       - Célula externa (52% = 264 px, px 248..512): pisca fumê Arteb (#1b1614 + nuance âmbar escura #3c2610 + micro-estrias verticais)
  //     Filete divisor horizontal (5 px, py 118..123): #08090c contínuo
  //     Faixa inferior (54% = 133 px, py 123..256):
  //       - Câmara interna (45%, px 0..228): posição + olho-de-gato (#7a0b0e padrão prismático mais fechado)
  //       - Septo vertical escuro (4 px, px 228..232): #08090c
  //       - Câmara externa (55%, px 232..512): posição + freio (#7a0b0e com miolo central luminoso vívido!)
  //     emissiveMap dedicado (512×256): 0x000000 em 100% da faixa superior + septos/divisor; acende APENAS a faixa rubi inferior (~0.95 miolo externo / ~0.58 câmara interna)!
  const [rOptC, rCtx] = makeCanvas(1024, 512);
  const [rEmC, rEmCtx] = makeCanvas(512, 256);
  if (rCtx && rEmCtx) {
    // S3-V10: Textura principal Arteb Fumê elevada para 1024×512 (mantendo coordenadas normalizadas 0..1 idênticas!)
    rCtx.save();
    rCtx.scale(2, 2);

    // Base total limpa escura (#08090c)
    rCtx.fillStyle = '#08090c';
    rCtx.fillRect(0, 0, 512, 256);

    // 1. FAIXA SUPERIOR (46% = py 0..118) — contraste acrílico/refletor elevado (emissivo padrão 0; ré ativa via shader uReverseActive!)
    // 1a. Ré fumê-prata interna (48% largura = px 0..244)
    const revBg = rCtx.createLinearGradient(0, 2, 0, 116);
    revBg.addColorStop(0.0, '#4e5561');
    revBg.addColorStop(0.5, '#68707d');
    revBg.addColorStop(1.0, '#444b56');
    rCtx.fillStyle = revBg;
    rCtx.fillRect(2, 2, 242, 114);
    const revRefl = rCtx.createRadialGradient(122, 60, 10, 122, 60, 128);
    revRefl.addColorStop(0.0, 'rgba(176, 186, 200, 0.94)'); // miolo parabólico ré
    revRefl.addColorStop(0.45, 'rgba(128, 136, 148, 0.80)');
    revRefl.addColorStop(1.0, 'rgba(70, 76, 86, 0.0)');
    rCtx.fillStyle = revRefl;
    rCtx.fillRect(2, 2, 242, 114);
    for (let y = 5; y < 114; y += 4.5) {
      rCtx.fillStyle = 'rgba(232, 240, 250, 0.18)';
      rCtx.fillRect(2, y, 242, 1.0);
      rCtx.fillStyle = 'rgba(12, 16, 22, 0.24)';
      rCtx.fillRect(2, y + 2.1, 242, 1.1);
    }
    for (let x = 4; x < 243; x += 5) {
      rCtx.fillStyle = 'rgba(230, 238, 248, 0.12)';
      rCtx.fillRect(x, 2, 1.0, 114);
    }

    // 1b. Pisca fumê-âmbar externo (px 250..510)
    const sigBg = rCtx.createLinearGradient(250, 2, 510, 116);
    sigBg.addColorStop(0.0, '#623912');
    sigBg.addColorStop(0.45, '#7c4b19');
    sigBg.addColorStop(1.0, '#502e0e');
    rCtx.fillStyle = sigBg;
    rCtx.fillRect(250, 2, 260, 114);
    const sigAmber = rCtx.createRadialGradient(360, 60, 10, 360, 60, 128);
    sigAmber.addColorStop(0.0, 'rgba(168, 102, 34, 0.96)');
    sigAmber.addColorStop(0.58, 'rgba(122, 72, 24, 0.68)');
    sigAmber.addColorStop(1.0, 'rgba(74, 43, 14, 0.0)');
    rCtx.fillStyle = sigAmber;
    rCtx.fillRect(250, 2, 260, 114);
    for (let y = 5; y < 114; y += 4.5) {
      rCtx.fillStyle = 'rgba(238, 174, 92, 0.16)';
      rCtx.fillRect(250, y, 260, 1.0);
      rCtx.fillStyle = 'rgba(18, 10, 4, 0.25)';
      rCtx.fillRect(250, y + 2.1, 260, 1.1);
    }
    for (let x = 252; x < 510; x += 5) {
      rCtx.fillStyle = 'rgba(224, 158, 78, 0.12)';
      rCtx.fillRect(x, 2, 1.0, 114);
      rCtx.fillStyle = 'rgba(14, 8, 4, 0.22)';
      rCtx.fillRect(x + 2.5, 2, 1.1, 114);
    }

    // 3. FAIXA INFERIOR RUBI PRISMÁTICA EM 2 CÂMARAS (54% = py 123..256)
    // 3a. Câmara interna (px 2..244): posição + olho-de-gato refletor
    const catBg = rCtx.createLinearGradient(0, 123, 0, 254);
    catBg.addColorStop(0.0, '#62070a');
    catBg.addColorStop(0.5, '#780a0d');
    catBg.addColorStop(1.0, '#4f0507');
    rCtx.fillStyle = catBg;
    rCtx.fillRect(2, 123, 242, 131);
    const catCore = rCtx.createRadialGradient(123, 189, 8, 123, 189, 104);
    catCore.addColorStop(0.0, 'rgba(176, 26, 30, 0.50)');
    catCore.addColorStop(1.0, 'rgba(122, 11, 14, 0.0)');
    rCtx.fillStyle = catCore;
    rCtx.fillRect(2, 123, 242, 131);
    for (let y = 125; y < 254; y += 5) {
      for (let x = 4 + ((y % 10 === 0) ? 0 : 2.5); x < 242; x += 5) {
        rCtx.fillStyle = 'rgba(255, 132, 132, 0.13)';
        rCtx.fillRect(x, y, 2.0, 2.0);
        rCtx.fillStyle = 'rgba(22, 2, 3, 0.36)';
        rCtx.fillRect(x + 2.2, y + 2.2, 2.0, 2.0);
      }
    }

    // 3b. Câmara externa (px 250..512): posição + freio
    const brkBg = rCtx.createLinearGradient(0, 123, 0, 256);
    brkBg.addColorStop(0.0, '#72090d');
    brkBg.addColorStop(0.5, '#860c10');
    brkBg.addColorStop(1.0, '#5a0709');
    rCtx.fillStyle = brkBg;
    rCtx.fillRect(250, 123, 262, 133);
    const brkCore = rCtx.createRadialGradient(358, 189, 10, 358, 189, 126);
    brkCore.addColorStop(0.0, 'rgba(224, 34, 36, 0.72)');
    brkCore.addColorStop(0.52, 'rgba(164, 18, 22, 0.36)');
    brkCore.addColorStop(1.0, 'rgba(122, 11, 14, 0.0)');
    rCtx.fillStyle = brkCore;
    rCtx.fillRect(250, 123, 262, 133);

    // Anéis Fresnel refletor na câmara externa de freio
    for (const rFr of [32, 54, 78]) {
      rCtx.strokeStyle = 'rgba(255, 168, 168, 0.14)';
      rCtx.lineWidth = 1.4;
      rCtx.beginPath();
      rCtx.arc(358, 189, rFr, 0, Math.PI * 2);
      rCtx.stroke();
    }

    // Estrias prismáticas horizontais + micro-grade interna em toda a faixa inferior rubi
    for (let y = 125; y < 256; y += 3.5) {
      rCtx.fillStyle = 'rgba(255, 152, 152, 0.12)';
      rCtx.fillRect(2, y, 510, 0.9);
      rCtx.fillStyle = 'rgba(20, 2, 3, 0.42)';
      rCtx.fillRect(2, y + 1.9, 510, 1.1);
    }
    for (let x = 252; x < 512; x += 5) {
      rCtx.fillStyle = 'rgba(20, 2, 3, 0.16)';
      rCtx.fillRect(x, 123, 0.9, 133);
    }

    // 2 nervuras verticais secundárias (px 122..126 e px 374..378)
    rCtx.fillStyle = '#0e1117';
    rCtx.fillRect(122, 0, 4, 256);
    rCtx.fillRect(374, 0, 4, 256);

    // Septo vertical central contínuo (px 244..250)
    rCtx.fillStyle = '#090b0f';
    rCtx.fillRect(244, 0, 6, 256);

    // Filete horizontal divisor (py 118..123)
    rCtx.fillStyle = '#0b0d11';
    rCtx.fillRect(0, 118, 512, 5);

    // Micro-gasket perimetral apenas no topo/esquerda
    rCtx.fillStyle = '#07080a';
    rCtx.fillRect(0, 0, 512, 3);
    rCtx.fillRect(0, 0, 3, 256);
    rCtx.restore();

    // 4. EMISSIVE MAP DEDICADO (512×256):
    //    100% apagado (#000000) em TODA a faixa superior fumê (py 0..124; ré acende via shader uReverseActive!), divisor e septo central (px 244..250)!
    rEmCtx.fillStyle = '#000000';
    rEmCtx.fillRect(0, 0, 512, 256);

    // Câmara interna (px 4..243, py 126..256): luminância ~0.58 no centro com decaimento suave até bordas e septo central
    rEmCtx.fillStyle = 'rgb(76, 76, 76)';
    rEmCtx.fillRect(4, 126, 239, 130);
    const emInnerCore = rEmCtx.createRadialGradient(123, 189, 8, 123, 189, 108);
    emInnerCore.addColorStop(0.0, 'rgb(148, 148, 148)');
    emInnerCore.addColorStop(0.55, 'rgb(112, 112, 112)');
    emInnerCore.addColorStop(1.0, 'rgb(66, 66, 66)');
    rEmCtx.fillStyle = emInnerCore;
    rEmCtx.fillRect(4, 126, 239, 130);

    // Câmara externa posição+freio (px 251..512, py 126..256)
    rEmCtx.fillStyle = 'rgb(148, 148, 148)';
    rEmCtx.fillRect(251, 126, 261, 130);
    const emHaloH = rEmCtx.createLinearGradient(251, 189, 512, 189);
    emHaloH.addColorStop(0.0, 'rgb(138, 138, 138)');
    emHaloH.addColorStop(0.40, 'rgb(192, 192, 192)');
    emHaloH.addColorStop(0.85, 'rgb(168, 168, 168)');
    emHaloH.addColorStop(1.0, 'rgb(148, 148, 148)');
    rEmCtx.fillStyle = emHaloH;
    rEmCtx.fillRect(251, 146, 261, 86);
    const emOuterCore = rEmCtx.createRadialGradient(358, 189, 12, 358, 189, 118);
    emOuterCore.addColorStop(0.0, 'rgb(242, 242, 242)');
    emOuterCore.addColorStop(0.38, 'rgb(210, 210, 210)');
    emOuterCore.addColorStop(0.75, 'rgb(164, 164, 164)');
    emOuterCore.addColorStop(1.0, 'rgba(148, 148, 148, 0.0)');
    rEmCtx.fillStyle = emOuterCore;
    rEmCtx.fillRect(251, 126, 261, 130);

    // Modulação das estrias prismáticas horizontais + rebaixo da micro-grade no emissivo
    for (let y = 126; y < 256; y += 4) {
      rEmCtx.fillStyle = 'rgba(0, 0, 0, 0.24)';
      rEmCtx.fillRect(4, y + 2.2, 508, 1.3);
    }
    for (let y = 126; y < 256; y += 6) {
      for (let x = 4 + ((y % 12 === 0) ? 0 : 3); x < 242; x += 6) {
        rEmCtx.fillStyle = 'rgba(0, 0, 0, 0.22)';
        rEmCtx.fillRect(x + 2.5, y + 2.5, 2.0, 2.0);
      }
    }

    rEmCtx.fillStyle = 'rgba(0, 0, 0, 0.65)';
    rEmCtx.fillRect(122, 124, 4, 132);
    rEmCtx.fillRect(374, 124, 4, 132);

    rEmCtx.fillStyle = '#000000';
    rEmCtx.fillRect(0, 0, 512, 124);
    rEmCtx.fillRect(244, 0, 6, 256);
    rEmCtx.fillRect(0, 123, 3, 133);
  }
  const rearOpticsMap = new THREE.CanvasTexture(rOptC);
  rearOpticsMap.colorSpace = THREE.SRGBColorSpace;
  rearOpticsMap.anisotropy = aniso;
  rearOpticsMap.generateMipmaps = true;
  rearOpticsMap.minFilter = THREE.LinearMipmapLinearFilter;
  rearOpticsMap.magFilter = THREE.LinearFilter;
  rearOpticsMap.wrapS = THREE.ClampToEdgeWrapping;
  rearOpticsMap.wrapT = THREE.ClampToEdgeWrapping;
  const rearOpticsEmissiveMap = new THREE.CanvasTexture(rEmC);
  rearOpticsEmissiveMap.colorSpace = THREE.SRGBColorSpace;
  rearOpticsEmissiveMap.anisotropy = aniso;
  rearOpticsEmissiveMap.generateMipmaps = true;
  rearOpticsEmissiveMap.minFilter = THREE.LinearMipmapLinearFilter;
  rearOpticsEmissiveMap.magFilter = THREE.LinearFilter;
  rearOpticsEmissiveMap.wrapS = THREE.ClampToEdgeWrapping;
  rearOpticsEmissiveMap.wrapT = THREE.ClampToEdgeWrapping;

  // --- D. Atlas Único 1024×512: Vidros Fumê-Esverdeados (topo py 0..256) + Lente Cristal 512×256 & Neblina 3000K (base py 256..512)!
  //     Topo [v: 0.50..1.00]: Laterais (0..0.16), Para-brisa (0.16..0.32), Vigia 512×256 (0.32..0.82), Acrílico Traseiro (0.82..1.00)
  //     Base [v: 0.00..0.50]:
  //       - [u: 0.00..0.50] (512×256 EXATO): Lente Cristal Principal nítida (bordas azul-frias, estrias periféricas finas, centro cristalino!)
  //       - [u: 0.50..0.75] (256×256): Lente Cristal Pisca de Canto (limpa, bordas azul-frias, lê o miolo âmbar 35%!)
  //       - [u: 0.75..1.00] (256×256): Lente Amarelo Seletivo 3000K (#ffbe18) estriada dos neblinas!
  const [glC, glCtx] = makeCanvas(1024, 512);
  if (glCtx) {
    glCtx.clearRect(0, 0, 1024, 512);
    // Faixa 1 (topo): Laterais fumê-esverdeado sólido S2-C.45 (#081114)
    glCtx.fillStyle = 'rgba(8, 17, 20, 1.0)';
    glCtx.fillRect(0, 0, 164, 256);
    // Faixa 2 (topo): Para-brisa fumê-esverdeado S2-C.45 (#081114, alpha 0.92)
    glCtx.fillStyle = 'rgba(8, 17, 20, 0.92)';
    glCtx.fillRect(164, 0, 164, 256);
    // Faixa 3 (topo): Vigia traseiro 512×256 S2-C.47 (#050a0d sem névoa cinza) c/ serpentina térmica 11 filetes #a86832
    glCtx.fillStyle = 'rgba(5, 10, 13, 1.0)';
    glCtx.fillRect(328, 0, 512, 256);
    glCtx.strokeStyle = 'rgba(4, 6, 10, 0.96)';
    glCtx.lineWidth = 10;
    glCtx.strokeRect(333, 5, 502, 246);
    const busL = 328 + Math.round(512 * 0.06);
    const busR = 328 + Math.round(512 * 0.94);
    const defY0 = Math.round(256 * 0.14);
    const defY1 = Math.round(256 * 0.86);
    glCtx.fillStyle = 'rgba(168, 104, 50, 0.36)';
    glCtx.fillRect(busL, defY0, 1, defY1 - defY0 + 1);
    glCtx.fillRect(busR, defY0, 1, defY1 - defY0 + 1);
    for (let i = 0; i < 11; i++) {
      const ly = defY0 + (i / 10) * (defY1 - defY0);
      glCtx.fillStyle = 'rgba(168, 104, 50, 0.56)';
      glCtx.fillRect(busL, ly, busR - busL, 1.2);
    }
    // Faixa 4A (topo-dir px 840..1024, py 0..124, v ∈ [0.758..1.000]): S2-C.50/C.51 Lente Cristal Milha Redondo (alpha 0.28..0.34 c/ estrias verticais finas!)
    const auxLensG = glCtx.createRadialGradient(932, 62, 10, 932, 62, 78);
    auxLensG.addColorStop(0.00, 'rgba(226, 238, 248, 0.28)');
    auxLensG.addColorStop(0.72, 'rgba(218, 232, 244, 0.31)');
    auxLensG.addColorStop(1.00, 'rgba(204, 222, 238, 0.34)');
    glCtx.fillStyle = auxLensG;
    glCtx.fillRect(840, 0, 184, 124);
    for (let x = 843; x < 1022; x += 5) {
      glCtx.fillStyle = 'rgba(242, 248, 255, 0.24)';
      glCtx.fillRect(x, 2, 1.0, 120);
      glCtx.fillStyle = 'rgba(116, 140, 168, 0.14)';
      glCtx.fillRect(x + 2.5, 2, 1.0, 120);
    }

    // Faixa 4B (meio-dir px 840..1024, py 132..256, v ∈ [0.500..0.742]): S2-C.51 Lente Acrílica Prismática das Lanternas Traseiras (2 camadas reais, 0 draw calls extras!)
    //   Metade superior (py 132..192): fumê translúcido rgba(28, 32, 38, 0.24)
    glCtx.fillStyle = 'rgba(28, 32, 38, 0.24)';
    glCtx.fillRect(840, 132, 184, 60);
    //   Friso divisório horizontal central (py 192..196)
    glCtx.fillStyle = 'rgba(14, 16, 20, 0.42)';
    glCtx.fillRect(840, 192, 184, 4);
    //   Metade inferior (py 196..256): rubi cristal translúcido rgba(130, 12, 18, 0.22)
    glCtx.fillStyle = 'rgba(130, 12, 18, 0.22)';
    glCtx.fillRect(840, 196, 184, 60);
    //   Micro-estrias horizontais prismáticas (~20 linhas na altura, variação sutil alpha ±0.05 -> brilho cristalino sem névoa leitosa!)
    for (let y = 134; y < 254; y += 6) {
      glCtx.fillStyle = 'rgba(255, 255, 255, 0.055)';
      glCtx.fillRect(841, y, 182, 1.3);
      glCtx.fillStyle = 'rgba(10, 6, 8, 0.048)';
      glCtx.fillRect(841, y + 3.0, 182, 1.3);
    }
    //   3 divisórias verticais sutis correspondentes às 4 células (25%, 50%, 75%)
    for (const dxCell of [46, 92, 138]) {
      glCtx.fillStyle = dxCell === 92 ? 'rgba(14, 16, 20, 0.42)' : 'rgba(14, 16, 20, 0.28)';
      glCtx.fillRect(840 + dxCell - 1, 132, 2, 124);
    }

    // Faixa 5 (base-esq 512×256 EXATO, py 256..512, px 0..512): LENTE CRISTAL CIBIÉ/ARTEB S2-C.45 (estrias verticais na lente inteira + borda limpa alpha 0.52!)
    const crMainG = glCtx.createRadialGradient(256, 384, 48, 256, 384, 260);
    crMainG.addColorStop(0.00, 'rgba(232, 242, 252, 0.10)');
    crMainG.addColorStop(0.66, 'rgba(208, 224, 240, 0.20)');
    crMainG.addColorStop(0.92, 'rgba(196, 214, 234, 0.40)');
    crMainG.addColorStop(1.00, 'rgba(190, 210, 230, 0.52)');
    glCtx.fillStyle = crMainG;
    glCtx.fillRect(0, 256, 512, 256);
    // Estrias verticais na lente INTEIRA (suaves no centro, mais marcadas nas bordas!)
    for (let x = 4; x < 508; x += 5) {
      const isCenter = x > 88 && x < 424;
      glCtx.fillStyle = isCenter ? 'rgba(235, 244, 255, 0.18)' : 'rgba(235, 246, 255, 0.34)';
      glCtx.fillRect(x, 260, 1.0, 248);
      glCtx.fillStyle = isCenter ? 'rgba(128, 154, 184, 0.11)' : 'rgba(128, 162, 198, 0.20)';
      glCtx.fillRect(x + 2.5, 260, 1.0, 248);
    }
    glCtx.strokeStyle = 'rgba(182, 206, 228, 0.48)';
    glCtx.lineWidth = 3.5;
    glCtx.strokeRect(2, 258, 508, 252);

    // Faixa 6 (base-centro 256×256, px 512..768, py 256..512): LENTE ÂMBAR TRANSLÚCIDA PISCA DE CANTO S3-V11C
    const crCornerG = glCtx.createRadialGradient(640, 384, 24, 640, 384, 152);
    crCornerG.addColorStop(0.00, 'rgba(255, 162, 36, 0.42)');
    crCornerG.addColorStop(0.55, 'rgba(242, 130, 18, 0.56)');
    crCornerG.addColorStop(1.00, 'rgba(196, 86, 6, 0.74)');
    glCtx.fillStyle = crCornerG;
    glCtx.fillRect(512, 256, 256, 256);
    for (let x = 516; x < 764; x += 6) {
      glCtx.fillStyle = 'rgba(255, 224, 150, 0.34)';
      glCtx.fillRect(x, 260, 1.3, 248);
      glCtx.fillStyle = 'rgba(148, 58, 4, 0.24)';
      glCtx.fillRect(x + 2.8, 260, 1.2, 248);
    }
    glCtx.strokeStyle = 'rgba(218, 108, 14, 0.76)';
    glCtx.lineWidth = 3;
    glCtx.strokeRect(514, 258, 252, 252);

    // Faixa 7 (base-dir 256×256, px 768..1024, py 256..512): LENTE HALÓGENO CRISTAL 4200K S2-C.47 (translúcida rgba(248,240,210,0.46) c/ estrias verticais limpas!)
    const fogLensG = glCtx.createRadialGradient(896, 384, 20, 896, 384, 150);
    fogLensG.addColorStop(0.00, 'rgba(248, 240, 210, 0.36)');
    fogLensG.addColorStop(0.65, 'rgba(248, 240, 210, 0.46)');
    fogLensG.addColorStop(1.00, 'rgba(232, 222, 188, 0.58)');
    glCtx.fillStyle = fogLensG;
    glCtx.fillRect(768, 256, 256, 256);
    for (let x = 772; x < 1020; x += 5) {
      glCtx.fillStyle = 'rgba(255, 252, 236, 0.34)';
      glCtx.fillRect(x, 260, 1.2, 248);
      glCtx.fillStyle = 'rgba(156, 150, 132, 0.20)';
      glCtx.fillRect(x + 2.6, 260, 1.1, 248);
    }
  }
  const glassLensTex = new THREE.CanvasTexture(glC);
  glassLensTex.colorSpace = THREE.SRGBColorSpace;
  glassLensTex.anisotropy = aniso;

  // --- D2. opticsFlutedNormalTex (1024×512, THREE.NoColorSpace):
  //     Topo [py 0..256]: neutro p/ vidros cabine + milhas redondos verticais [840..1024, 0..124] + estrias HORIZONTAIS lanternas traseiras [840..1024, 132..256]
  //     Base [py 256..512]:
  //       - [px 0..512]: estrias finas periféricas na lente cristal 512×256 (centro 100% liso p/ leitura limpa do cromo!)
  //       - [px 512..768]: cristal canto liso no centro + micro-estria borda
  //       - [px 768..1024]: estrias prismáticas verticais nítidas no neblina 3000K
  const [flC, flCtx] = makeCanvas(1024, 512);
  if (flCtx) {
    flCtx.fillStyle = 'rgb(128,128,255)';
    flCtx.fillRect(0, 0, 1024, 512);
    const writeFlutes = (x0: number, y0: number, wBand: number, hBand: number, stepPx: number, amp: number, peripheralOnly = false, centerAmpFrac = 0.0) => {
      const img = flCtx.getImageData(x0, y0, wBand, hBand);
      const pxData = img.data;
      for (let y = 0; y < hBand; y++) {
        for (let x = 0; x < wBand; x++) {
          let edgeWeight = 1.0;
          if (peripheralOnly) {
            const dx = Math.abs((x / wBand) - 0.5) * 2.0;
            const dy = Math.abs((y / hBand) - 0.5) * 2.0;
            const rim = Math.max(dx, dy);
            edgeWeight = THREE.MathUtils.lerp(centerAmpFrac, 1.0, smoothstep(0.45, 0.85, rim));
          }
          const pPhase = (x / stepPx) % 1;
          const prismX = (pPhase < 0.5 ? pPhase * 4 - 1 : 3 - pPhase * 4) * amp * edgeWeight;
          const nx = THREE.MathUtils.clamp(prismX, -0.78, 0.78);
          const ny = THREE.MathUtils.clamp(Math.sin(y * (Math.PI * 2) / 36.0) * 0.012 * edgeWeight, -0.05, 0.05);
          const nz = Math.sqrt(Math.max(0.05, 1.0 - nx * nx - ny * ny));
          const idx = (y * wBand + x) * 4;
          pxData[idx] = Math.round(128 + nx * 127);
          pxData[idx + 1] = Math.round(128 + ny * 127);
          pxData[idx + 2] = Math.round(128 + nz * 127);
          pxData[idx + 3] = 255;
        }
      }
      flCtx.putImageData(img, x0, y0);
    };
    writeFlutes(840, 0, 184, 124, 6.0, 0.65, false); // Milhas redondos (estrias verticais)
    // S2-C.51: Estrias HORIZONTAIS prismáticas (~20 linhas na altura) + leve relevo vertical nas 3 divisórias das 4 células (py 132..256)!
    {
      const wBand = 184;
      const hBand = 124;
      const img = flCtx.getImageData(840, 132, wBand, hBand);
      const pxData = img.data;
      const stepPy = 6.0;
      for (let y = 0; y < hBand; y++) {
        const pPhaseY = (y / stepPy) % 1;
        const prismY = (pPhaseY < 0.5 ? pPhaseY * 4 - 1 : 3 - pPhaseY * 4) * 0.68;
        const midSeam = Math.abs(y - 62) <= 2 ? (y < 62 ? -0.45 : 0.45) : 0.0;
        for (let x = 0; x < wBand; x++) {
          let seamX = 0.0;
          for (const cx of [46, 92, 138]) {
            const dx = x - cx;
            if (Math.abs(dx) <= 2) {
              seamX = (dx < 0 ? -1 : 1) * (cx === 92 ? 0.42 : 0.28);
            }
          }
          const nx = THREE.MathUtils.clamp(seamX + Math.sin(x * (Math.PI * 2) / 14.0) * 0.06, -0.75, 0.75);
          const ny = THREE.MathUtils.clamp(midSeam !== 0 ? midSeam : prismY, -0.78, 0.78);
          const nz = Math.sqrt(Math.max(0.05, 1.0 - nx * nx - ny * ny));
          const idx = (y * wBand + x) * 4;
          pxData[idx] = Math.round(128 + nx * 127);
          pxData[idx + 1] = Math.round(128 + ny * 127);
          pxData[idx + 2] = Math.round(128 + nz * 127);
          pxData[idx + 3] = 255;
        }
      }
      flCtx.putImageData(img, 840, 132);
    }
    writeFlutes(0, 256, 512, 256, 5.0, 0.60, true, 0.34 / 0.60); // S2-C.45: estrias verticais na lente INTEIRA (amp 0.34 centro -> 0.60 bordas, step 5 px!)
    writeFlutes(512, 256, 256, 256, 5.0, 0.44, true, 0.0);
    writeFlutes(768, 256, 256, 256, 5.0, 0.68, false);
  }
  const opticsFlutedNormalMap = new THREE.CanvasTexture(flC);
  opticsFlutedNormalMap.colorSpace = THREE.NoColorSpace;
  opticsFlutedNormalMap.wrapS = THREE.ClampToEdgeWrapping;
  opticsFlutedNormalMap.wrapT = THREE.ClampToEdgeWrapping;
  opticsFlutedNormalMap.anisotropy = aniso;

  // --- E. Sombra AO de Contato no Chão (256x512 RGBA):
  //     Núcleo escuro sob o assoalho + 4 manchas mais densas exatamente sob os 4 pneus!
  const [aoC, aoCtx] = makeCanvas(256, 512);
  if (aoCtx) {
    aoCtx.clearRect(0, 0, 256, 512);
    // Sombra radial alongada sob a carroceria/assoalho com borda macia até alpha 0.0
    aoCtx.save();
    aoCtx.translate(128, 256);
    aoCtx.scale(0.84, 1.82);
    const bellyG = aoCtx.createRadialGradient(0, 0, 18, 0, 0, 144);
    bellyG.addColorStop(0.0, 'rgba(0, 1, 3, 0.90)');
    bellyG.addColorStop(0.54, 'rgba(1, 2, 4, 0.78)');
    bellyG.addColorStop(0.82, 'rgba(2, 4, 8, 0.34)');
    bellyG.addColorStop(1.0, 'rgba(4, 7, 14, 0.0)');
    aoCtx.fillStyle = bellyG;
    aoCtx.beginPath();
    aoCtx.arc(0, 0, 144, 0, Math.PI * 2);
    aoCtx.fill();
    aoCtx.restore();

    // 4 manchas extra-densas de contato exatamente sob os 4 pneus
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
      aoCtx.scale(0.66, 1.18);
      const wg = aoCtx.createRadialGradient(0, 0, 4, 0, 0, 30);
      wg.addColorStop(0.0, 'rgba(0, 0, 2, 0.92)');
      wg.addColorStop(0.52, 'rgba(1, 2, 4, 0.62)');
      wg.addColorStop(1.0, 'rgba(2, 4, 8, 0.0)');
      aoCtx.fillStyle = wg;
      aoCtx.beginPath();
      aoCtx.arc(0, 0, 30, 0, Math.PI * 2);
      aoCtx.fill();
      aoCtx.restore();
    }
  }
  const aoGroundShadowTex = new THREE.CanvasTexture(aoC);
  aoGroundShadowTex.colorSpace = THREE.SRGBColorSpace;
  aoGroundShadowTex.anisotropy = aniso;

  // --- F. Projeção de Feixe Farol + Neblina no Asfalto Noturno S3-V11C (256×256 RGBA, 1 malha plana, 0 PointLight!):
  //     v = 0 (base py=255): 0.36 m à frente do para-choque (zNear ≈ -2.28 m, largura 1.55 m)
  //     v = 1 (topo py=0):   13.5 m à frente do para-choque (largura 5.40 m)
  //     Halógeno suave #ffdfa8 (alpha max <= 0.19) sem "tapete" amarelo agressivo!
  const [glpC, glpCtx] = makeCanvas(256, 256);
  if (glpCtx) {
    const img = glpCtx.createImageData(256, 256);
    const dArr = img.data;
    const dMin = 0.36;
    const dMax = 13.5;
    const wNear = 1.55;
    const wFar = 5.40;
    for (let py = 0; py < 256; py++) {
      const tDist = 1.0 - (py + 0.5) / 256.0; // 0 = 0.36m, 1 = 13.5m
      const distM = THREE.MathUtils.lerp(dMin, dMax, tDist);
      const halfSpan = THREE.MathUtils.lerp(wNear * 0.5, wFar * 0.5, tDist);
      const nearFade = smoothstep(0.0, 0.11, tDist);
      const farFade = Math.exp(-tDist * 2.25) * smoothstep(1.0, 0.76, tDist);
      const distEnvHL = nearFade * farFade;

      const tFog = THREE.MathUtils.clamp((distM - dMin) / (4.2 - dMin), 0, 1);
      const fogEnv = distM < 4.2
        ? nearFade * Math.exp(-tFog * 2.15) * smoothstep(1.0, 0.65, tFog)
        : 0.0;

      const xHL = 0.508 + tDist * 0.64;
      const sigmaHL = 0.36 + tDist * 1.15;
      const inv2SigHL = 1.0 / (2.0 * sigmaHL * sigmaHL);

      const xFog = 0.508 + tFog * 0.34;
      const sigmaFog = 0.44 + tFog * 0.56;
      const inv2SigFog = 1.0 / (2.0 * sigmaFog * sigmaFog);

      for (let px = 0; px < 256; px++) {
        const u = (px + 0.5) / 256.0;
        const sLat = u * 2.0 - 1.0; // -1..+1
        const worldX = sLat * halfSpan;
        const uFade = smoothstep(0.0, 0.18, u) * smoothstep(1.0, 0.82, u) * Math.exp(-Math.pow(Math.abs(sLat) / 0.80, 3.0));

        const dxL = worldX + xHL;
        const dxR = worldX - xHL;
        const hlRaw = (Math.exp(-dxL * dxL * inv2SigHL) + 1.04 * Math.exp(-dxR * dxR * inv2SigHL)) * 0.78;
        const aHL = Math.min(0.14, 0.14 * hlRaw * distEnvHL * uFade);

        const fxL = worldX + xFog;
        const fxR = worldX - xFog;
        const fogRaw = (Math.exp(-fxL * fxL * inv2SigFog) + Math.exp(-fxR * fxR * inv2SigFog)) * 0.85;
        const aFog = Math.min(0.09, 0.09 * fogRaw * fogEnv * uFade);

        const aTotal = Math.min(0.19, aHL + aFog);
        const idx = (py * 256 + px) * 4;
        if (aTotal <= 0.001 || py === 0 || py === 255 || px === 0 || px === 255) {
          dArr[idx] = 0;
          dArr[idx + 1] = 0;
          dArr[idx + 2] = 0;
          dArr[idx + 3] = 0;
        } else {
          const wSum = Math.max(1e-5, aHL + aFog);
          const r = (255 * aHL + 255 * aFog) / wSum;
          const g = (223 * aHL + 210 * aFog) / wSum;
          const b = (168 * aHL + 136 * aFog) / wSum;
          dArr[idx] = Math.round(r);
          dArr[idx + 1] = Math.round(g);
          dArr[idx + 2] = Math.round(b);
          dArr[idx + 3] = Math.round(aTotal * 255);
        }
      }
    }
    glpCtx.putImageData(img, 0, 0);
  }
  const groundLightProjTex = new THREE.CanvasTexture(glpC);
  groundLightProjTex.colorSpace = THREE.SRGBColorSpace;
  groundLightProjTex.wrapS = THREE.ClampToEdgeWrapping;
  groundLightProjTex.wrapT = THREE.ClampToEdgeWrapping;
  groundLightProjTex.anisotropy = aniso;

  return {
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
          // Specular AA (Tokuyoshi/Kaplanyan, GLSL ES 3.00 dFdx/dFdy) — evita aliasing nos vincos com piso FP16 >= 0.089
          vec3 dndu = dFdx(normal);
          vec3 dndv = dFdy(normal);
          float normVar = dot(dndu, dndu) + dot(dndv, dndv);
          float aaRough = min(0.28 * normVar, 0.16);
          roughnessFactor = clamp(sqrt(roughnessFactor * roughnessFactor + aaRough), 0.089, 1.0);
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
        float glassIsFrontCrystalPbr = step(vGlassUv.y, 0.50);
        float glassIsBand4Pbr = step(0.50, vGlassUv.y) * step(0.82, vGlassUv.x);
        float glassIsLensPbr = max(glassIsFrontCrystalPbr, glassIsBand4Pbr);
        float glassIsFogLensPbr = glassIsFrontCrystalPbr * step(0.75, vGlassUv.x);
        float targetLensRough = mix(0.092, 0.095, max(glassIsBand4Pbr, glassIsFogLensPbr));
        roughnessFactor = mix(roughnessFactor, targetLensRough, glassIsLensPbr);
        metalnessFactor = mix(metalnessFactor, 0.12, glassIsLensPbr);
        #include <lights_physical_fragment>`
      )
      .replace(
        '#include <opaque_fragment>',
        `float glassIsFrontCrystal = step(vGlassUv.y, 0.50);
        float glassIsBand4 = step(0.50, vGlassUv.y) * step(0.82, vGlassUv.x);
        float glassIsAuxRound = glassIsBand4 * step(0.75, vGlassUv.y);
        float glassIsRearAcrylic = glassIsBand4 * (1.0 - step(0.75, vGlassUv.y));
        float glassIsLens = max(glassIsFrontCrystal, glassIsBand4);
        float glassIsCornerBlinker = glassIsFrontCrystal * step(0.50, vGlassUv.x) * (1.0 - step(0.75, vGlassUv.x));
        float glassIsYellowFog = glassIsFrontCrystal * step(0.75, vGlassUv.x);
        float glassNdv = clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);
        float glassFresnel = pow(1.0 - glassNdv, 3.0);
        float crystalFresnel = pow(1.0 - glassNdv, 2.4);
        // S3-V11C: Cabine fumê (0.76..0.95 Fresnel elevado); cristal frontal (0.11..0.24); pisca âmbar (0.36..0.56); neblina (0.24..0.38); milha redondo (0.28..0.34); acrílico traseiro prismático (0.18..0.36)
        float cabinAlpha = clamp(mix(0.76, 0.95, glassFresnel), 0.76, 0.95);
        float crystalAlpha = clamp(mix(0.11, 0.24, crystalFresnel), 0.11, 0.26);
        float cornerAmberAlpha = clamp(mix(0.36, 0.56, crystalFresnel), 0.36, 0.58);
        float fogAlpha = clamp(mix(0.24, 0.38, crystalFresnel), 0.24, 0.40);
        float auxRoundAlpha = clamp(mix(0.28, 0.34, crystalFresnel), 0.28, 0.34);
        float rearAcrylicAlpha = clamp(mix(0.18, 0.36, crystalFresnel), 0.18, 0.38);
        float band4Alpha = mix(rearAcrylicAlpha, auxRoundAlpha, glassIsAuxRound);
        float frontLensAlpha = mix(mix(crystalAlpha, cornerAmberAlpha, glassIsCornerBlinker), fogAlpha, glassIsYellowFog);
        float lensAlpha = mix(frontLensAlpha, band4Alpha, glassIsBand4);
        diffuseColor.a = mix(cabinAlpha, lensAlpha, glassIsLens);
        // S2-C.47: 11 filamentos cobre-âmbar discretos (0.12 — sem lavar o vigia de cinza quente!)
        vec3 defrosterTint = max(diffuseColor.rgb - vec3(0.015, 0.018, 0.022), vec3(0.0));
        float defrosterMask = clamp(max(defrosterTint.r, defrosterTint.g) * 4.0, 0.0, 1.0) * (1.0 - glassIsLens);
        outgoingLight += defrosterTint * 0.12 * (1.0 - glassIsLens);
        diffuseColor.a = mix(diffuseColor.a, max(diffuseColor.a, 0.86), defrosterMask * 0.12);
        // S3-V11C: Reflexo neutro reduzindo tom azulado no vidro fumê + brilho cristalino/âmbar nas lentes e acrílico traseiro estriado
        outgoingLight += vec3(0.24, 0.32, 0.40) * glassFresnel * (1.0 - glassIsLens) * 0.10;
        outgoingLight += vec3(0.58, 0.78, 0.98) * crystalFresnel * max(glassIsFrontCrystal * (1.0 - glassIsYellowFog) * (1.0 - glassIsCornerBlinker), glassIsAuxRound) * 0.10;
        outgoingLight += vec3(0.96, 0.60, 0.20) * crystalFresnel * glassIsCornerBlinker * 0.12;
        outgoingLight += vec3(0.76, 0.84, 0.92) * crystalFresnel * glassIsRearAcrylic * 0.14;
        outgoingLight *= mix(1.0, 1.06, glassIsLens);
        #include <opaque_fragment>`
      );
  };
  return mat;
}

interface CarTrimUniforms {
  readonly uLowerTrimColor: { value: THREE.Color };
  readonly uLowerTrimRoughness: { value: number };
  readonly uLowerTrimMetalness: { value: number };
  readonly uLowerTrimClearcoat: { value: number };
  readonly uLowerTrimEnvScale: { value: number };
  readonly uPinstripeColor: { value: THREE.Color };
}

interface CarShutLineUniforms {
  readonly uShutLinesEnabled: { value: number };
  readonly uZMidWB: { value: number };
  readonly uHoodFrontS: { value: number };
  readonly uHoodRearS: { value: number };
  readonly uHoodHalfW: { value: number };
  readonly uDoorFrontS: { value: number };
  readonly uDoorRearS: { value: number };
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
  dampTireRubber = false,
  trimUniforms?: CarTrimUniforms,
  shutLineUniforms?: CarShutLineUniforms
): T {
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWorldLightMap = rioGlobalLightUniforms.uWorldLightMap;
    shader.uniforms.uWorldLightMin = rioGlobalLightUniforms.uWorldLightMin;
    shader.uniforms.uWorldLightInvSize = rioGlobalLightUniforms.uWorldLightInvSize;
    shader.uniforms.uMoonDir = rioGlobalLightUniforms.uMoonDir;
    if (trimUniforms) {
      shader.uniforms.uLowerTrimColor = trimUniforms.uLowerTrimColor;
      shader.uniforms.uLowerTrimRoughness = trimUniforms.uLowerTrimRoughness;
      shader.uniforms.uLowerTrimMetalness = trimUniforms.uLowerTrimMetalness;
      shader.uniforms.uLowerTrimClearcoat = trimUniforms.uLowerTrimClearcoat;
      shader.uniforms.uLowerTrimEnvScale = trimUniforms.uLowerTrimEnvScale;
      shader.uniforms.uPinstripeColor = trimUniforms.uPinstripeColor;
    }
    if (shutLineUniforms) {
      shader.uniforms.uShutLinesEnabled = shutLineUniforms.uShutLinesEnabled;
      shader.uniforms.uZMidWB = shutLineUniforms.uZMidWB;
      shader.uniforms.uHoodFrontS = shutLineUniforms.uHoodFrontS;
      shader.uniforms.uHoodRearS = shutLineUniforms.uHoodRearS;
      shader.uniforms.uHoodHalfW = shutLineUniforms.uHoodHalfW;
      shader.uniforms.uDoorFrontS = shutLineUniforms.uDoorFrontS;
      shader.uniforms.uDoorRearS = shutLineUniforms.uDoorRearS;
    }

    const trimUniformDecls = trimUniforms
      ? `
        uniform mediump vec3 uLowerTrimColor;
        uniform mediump float uLowerTrimRoughness;
        uniform mediump float uLowerTrimMetalness;
        uniform mediump float uLowerTrimClearcoat;
        uniform mediump float uLowerTrimEnvScale;
        uniform mediump vec3 uPinstripeColor;`
      : '';

    const shutLineVertDecls = shutLineUniforms
      ? `
        varying highp vec3 vCarPos;
        varying mediump vec3 vCarNrm;`
      : '';

    const shutLineVertAssign = shutLineUniforms
      ? `
        vCarPos = transformed;
        vCarNrm = normalize(objectNormal);`
      : '';

    const shutLineFragDecls = shutLineUniforms
      ? `
        uniform mediump float uShutLinesEnabled;
        uniform highp float uZMidWB;
        uniform highp float uHoodFrontS;
        uniform highp float uHoodRearS;
        uniform highp float uHoodHalfW;
        uniform highp float uDoorFrontS;
        uniform highp float uDoorRearS;
        varying highp vec3 vCarPos;
        varying mediump vec3 vCarNrm;
        mediump float cadEvalSeamAA(highp float coord, highp float target, highp float halfW) {
          highp float fw = fwidth(coord);
          highp float aa = max(fw * 1.15, 0.00045);
          highp float d = abs(coord - target);
          highp float cov = clamp((halfW * 2.0) / max(fw, halfW * 2.0), 0.28, 1.0);
          return (1.0 - smoothstep(max(0.0, halfW - aa * 0.5), halfW + aa * 0.5, d)) * cov;
        }`
      : '';

    const shutLinePrePhysical = shutLineUniforms
      ? `
        mediump float cadSeamMask = 0.0;
        mediump float cadContactAO = 1.0;
        if (uShutLinesEnabled > 0.5) {
          highp float sCar = uZMidWB - vCarPos.z;
          highp float absX = abs(vCarPos.x);
          mediump vec3 nCar = normalize(vCarNrm);
          highp float yBeltDoor = 0.785 + (0.775 - sCar) * 0.0098;

          // Portas (sDoorFront / sDoorRear)
          mediump float doorRegion = smoothstep(0.58, 0.66, abs(nCar.x))
            * smoothstep(0.433, 0.437, vCarPos.y)
            * (1.0 - smoothstep(yBeltDoor - 0.002, yBeltDoor + 0.002, vCarPos.y));
          mediump float doorMask = max(
            cadEvalSeamAA(sCar, uDoorFrontS, 0.0018),
            cadEvalSeamAA(sCar, uDoorRearS, 0.0018)
          ) * doorRegion;

          // Capô (laterais ±HOOD_HALF_W + frontal/traseira acompanhando bow de evalHoodSurface)
          mediump float hoodRegion = smoothstep(0.50, 0.60, nCar.y);
          highp float uBowX = min(1.0, absX / uHoodHalfW);
          highp float bowFactor = max(0.0, 1.0 - uBowX * uBowX);
          highp float sShifted = sCar - bowFactor * 0.017;
          highp float sShiftedRear = sCar - bowFactor * 0.018;
          mediump float inHoodX = 1.0 - smoothstep(uHoodHalfW - 0.001, uHoodHalfW + 0.002, absX);
          mediump float inHoodSideS = smoothstep(uHoodRearS - 0.002, uHoodRearS + 0.002, sCar)
            * (1.0 - smoothstep(uHoodFrontS - 0.002, uHoodFrontS + 0.002, sCar));
          mediump float hoodSideSeam = cadEvalSeamAA(absX, uHoodHalfW, 0.0018) * inHoodSideS;
          mediump float hoodFrontSeam = cadEvalSeamAA(sShifted, uHoodFrontS - 0.008, 0.0018) * inHoodX;
          mediump float hoodRearSeam = cadEvalSeamAA(sShiftedRear, uHoodRearS, 0.0018) * inHoodX;
          mediump float hoodMask = max(hoodSideSeam, max(hoodFrontSeam, hoodRearSeam)) * hoodRegion;

          // Portinhola do tanque (lado direito, s = -1.339, y = 0.725, r = 0.0412 m)
          mediump float fuelRegion = step(0.0, vCarPos.x) * smoothstep(0.58, 0.66, nCar.x);
          highp float rFuel = length(vec2(sCar - (-1.339), vCarPos.y - 0.725));
          mediump float fuelMask = cadEvalSeamAA(rFuel, 0.0412, 0.0018) * fuelRegion;

          // S2-C.51: Shut-lines completas da tampa do porta-malas (horizontal inferior + laterais + Coluna C + topo teto)
          mediump float hatchRearGate = smoothstep(0.42, 0.52, nCar.z) * (1.0 - smoothstep(-1.786, -1.774, sCar));
          mediump float hatchHorizSeam = cadEvalSeamAA(vCarPos.y, 0.6830, 0.0020)
            * (1.0 - smoothstep(0.600, 0.606, absX)) * hatchRearGate;
          mediump float hatchLowerSideBand = smoothstep(0.681, 0.685, vCarPos.y)
            * (1.0 - smoothstep(0.801, 0.805, vCarPos.y));
          mediump float hatchLowerSideSeam = cadEvalSeamAA(absX, 0.596, 0.0018)
            * hatchLowerSideBand * hatchRearGate;
          highp float tHatchC = clamp((vCarPos.y - 0.803) / (1.158 - 0.803), 0.0, 1.0);
          highp float xHatchCSeam = mix(0.616, 0.506, tHatchC);
          mediump float hatchCGate = max(smoothstep(0.35, 0.45, nCar.z), smoothstep(0.35, 0.45, nCar.y))
            * (1.0 - smoothstep(-1.085, -1.075, sCar))
            * smoothstep(0.801, 0.806, vCarPos.y) * (1.0 - smoothstep(1.156, 1.161, vCarPos.y));
          mediump float hatchCSeam = cadEvalSeamAA(absX, xHatchCSeam, 0.0018) * hatchCGate;
          mediump float hatchRoofGate = smoothstep(0.55, 0.65, nCar.y)
            * (1.0 - smoothstep(0.504, 0.510, absX));
          mediump float hatchRoofSeam = cadEvalSeamAA(sCar, -1.117, 0.0018) * hatchRoofGate;
          mediump float hatchMask = max(max(hatchHorizSeam, hatchLowerSideSeam), max(hatchCSeam, hatchRoofSeam));

          mediump float seamCamDist = length(cameraPosition - vCadWorldPos);
          mediump float seamDistFade = 1.0 - smoothstep(18.0, 34.0, seamCamDist);
          cadSeamMask = clamp(max(max(doorMask, hoodMask), max(fuelMask, hatchMask)) * seamDistFade, 0.0, 1.0);
          diffuseColor.rgb *= mix(1.0, 0.07, cadSeamMask);
          roughnessFactor = mix(roughnessFactor, 0.90, cadSeamMask);

          // S2-C.50 / S2-C.51: AO Analítico de Contato (6 termos suaves em coordenadas locais, isolado em uShutLinesEnabled > 0.5, fade 28..45 m!)
          // 1) Costura kit inferior <-> lata vermelha (|nCar.x| > 0.45, y ∈ [0.435, 0.478] -> 0.62 junto a Y_KIT_TOP)
          mediump float aoKitGate = smoothstep(0.45, 0.55, abs(nCar.x)) * smoothstep(0.428, 0.436, vCarPos.y);
          mediump float aoKit = mix(1.0, 0.62, aoKitGate * (1.0 - smoothstep(0.435, 0.478, vCarPos.y)));
          // 2) Sombra sob o aerofólio na tampa traseira (nCar.y > 0.35 || nCar.z > 0.45, s ∈ [-1.83, -1.66], |x| <= 0.61, y ∈ [0.755, 0.825] -> 0.58)
          mediump float aoWingGate = max(smoothstep(0.35, 0.45, nCar.y), smoothstep(0.45, 0.55, nCar.z));
          mediump float aoWingBand = smoothstep(-1.835, -1.805, sCar) * (1.0 - smoothstep(-1.690, -1.655, sCar))
            * (1.0 - smoothstep(0.575, 0.615, absX))
            * smoothstep(0.752, 0.772, vCarPos.y) * (1.0 - smoothstep(0.812, 0.828, vCarPos.y));
          mediump float aoWing = mix(1.0, 0.58, aoWingGate * aoWingBand);
          // 3) Sombra na cavidade da placa traseira (nCar.z > 0.55, |x| <= 0.235, y ∈ [0.515, 0.680], sCar < -1.78 -> 0.56)
          mediump float aoPlateGate = smoothstep(0.55, 0.65, nCar.z) * (1.0 - smoothstep(-1.786, -1.776, sCar));
          mediump float aoPlateBand = (1.0 - smoothstep(0.215, 0.238, absX))
            * smoothstep(0.512, 0.530, vCarPos.y) * (1.0 - smoothstep(0.664, 0.682, vCarPos.y));
          mediump float aoPlate = mix(1.0, 0.56, aoPlateGate * aoPlateBand);
          // 4) Sombra de contato ao redor dos flares nos arcos diant./tras. (sAxle = ±1.179, |nCar.x| > 0.50, rArchDist ∈ [0.000, 0.036] -> 0.66)
          mediump float aoFlareGate = smoothstep(0.50, 0.60, abs(nCar.x));
          highp float rArchDistF = length(vec2(sCar - 1.179, vCarPos.y - 0.288)) - 0.340;
          highp float rArchDistR = length(vec2(sCar - (-1.179), vCarPos.y - 0.288)) - 0.340;
          highp float rArchDist = min(rArchDistF, rArchDistR);
          mediump float aoFlareBand = smoothstep(-0.008, 0.002, rArchDist) * (1.0 - smoothstep(0.000, 0.036, rArchDist));
          mediump float aoFlare = mix(1.0, 0.66, aoFlareGate * aoFlareBand);
          // 5) Sombra sob o recuo da base do retrovisor (|nCar.x| > 0.50, s ∈ [0.52, 0.72], y ∈ [0.755, 0.805] -> 0.68)
          mediump float aoMirGate = smoothstep(0.50, 0.60, abs(nCar.x));
          mediump float aoMirBand = smoothstep(0.515, 0.545, sCar) * (1.0 - smoothstep(0.695, 0.725, sCar))
            * smoothstep(0.752, 0.768, vCarPos.y) * (1.0 - smoothstep(0.796, 0.808, vCarPos.y));
          mediump float aoMir = mix(1.0, 0.68, aoMirGate * aoMirBand);
          // 6) S2-C.51: Sombra física sob o degrau inferior da tampa do porta-malas (y ∈ [0.665, 0.685], |x| <= 0.602, nCar.z > 0.50 -> 0.54)
          mediump float aoLidGate = smoothstep(0.50, 0.60, nCar.z) * (1.0 - smoothstep(-1.786, -1.774, sCar));
          mediump float aoLidBand = (1.0 - smoothstep(0.594, 0.606, absX))
            * smoothstep(0.665, 0.683, vCarPos.y) * (1.0 - smoothstep(0.683, 0.688, vCarPos.y));
          mediump float aoLid = mix(1.0, 0.54, aoLidGate * aoLidBand);

          mediump float aoDistFade = 1.0 - smoothstep(28.0, 45.0, seamCamDist);
          mediump float rawContactAO = clamp(aoKit * aoWing * aoPlate * aoFlare * aoMir * aoLid, 0.42, 1.0);
          cadContactAO = mix(1.0, rawContactAO, aoDistFade);
          diffuseColor.rgb *= mix(1.0, cadContactAO, 0.85);
        }`
      : '';

    const shutLinePostPhysical = shutLineUniforms
      ? `
#ifdef USE_CLEARCOAT
        material.clearcoat *= mix(1.0, 0.12, cadSeamMask);
#endif`
      : '';

    const shutLineSpecAtten = shutLineUniforms
      ? `
          reflectedLight.indirectSpecular *= mix(1.0, 0.12, cadSeamMask);
          reflectedLight.indirectSpecular *= mix(1.0, cadContactAO, 0.55);
          cadBathSpecScale *= mix(1.0, 0.14, cadSeamMask);
          cadBathRimScale *= mix(1.0, 0.14, cadSeamMask);`
      : '';

    const bevelVaryDecl = enableMetallicFlake ? 'varying mediump float vCadBevelMask;' : '';
    const bevelAttrDecl = enableMetallicFlake ? 'attribute float aBevelMask;\nvarying mediump float vCadBevelMask;' : '';
    const bevelVertAssign = enableMetallicFlake ? 'vCadBevelMask = aBevelMask;' : '';
    const bevelRoughClamp = enableMetallicFlake
      ? `\n#ifdef USE_CLEARCOAT\n        {\n          vec3 cadCcDnx = dFdx(normal);\n          vec3 cadCcDny = dFdy(normal);\n          float cadCcAa = min(0.28 * (dot(cadCcDnx, cadCcDnx) + dot(cadCcDny, cadCcDny)), 0.16);\n          material.clearcoatRoughness = clamp(max(sqrt(material.clearcoatRoughness * material.clearcoatRoughness + cadCcAa), vCadBevelMask * 0.26), 0.089, 1.0);\n        }\n#endif`
      : '';

    const trimPrePhysical = trimUniforms
      ? `
        mediump float cadIsLowerTrim = 1.0 - step(0.28, vCadFlakeUv.x);
        mediump float cadIsPinstripe = step(0.39, vCadFlakeUv.x) * (1.0 - step(0.44, vCadFlakeUv.x));
        diffuseColor.rgb = mix(diffuseColor.rgb, uLowerTrimColor, cadIsLowerTrim);
        diffuseColor.rgb = mix(diffuseColor.rgb, uPinstripeColor, cadIsPinstripe);
        roughnessFactor = mix(roughnessFactor, uLowerTrimRoughness, cadIsLowerTrim);
        metalnessFactor = mix(metalnessFactor, uLowerTrimMetalness, cadIsLowerTrim);`
      : '';

    const trimPostPhysical = trimUniforms
      ? `
#ifdef USE_CLEARCOAT
        material.clearcoat = cadIsLowerTrim > 0.5 ? uLowerTrimClearcoat : (cadIsPinstripe > 0.5 ? 0.12 : 0.0);
        material.clearcoatRoughness = cadIsLowerTrim > 0.5 ? 0.26 : (cadIsPinstripe > 0.5 ? 0.32 : 1.0);
#endif`
      : '';

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying highp vec3 vCadWorldPos;
        varying mediump vec3 vCadWorldNormal;
        varying mediump vec2 vCadFlakeUv;
        ${bevelAttrDecl}${shutLineVertDecls}`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vCadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vCadWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
        vCadFlakeUv = uv;
        ${bevelVertAssign}${shutLineVertAssign}`
      );

    const flakeRoughBlock = enableMetallicFlake
      ? `
        mediump float cadCamDist = length(cameraPosition - vCadWorldPos);
        mediump float cadFlakeFade = 1.0 - smoothstep(4.5, 9.0, cadCamDist);
        mediump vec2 cadFlakeCell = floor(vCadFlakeUv * 420.0);
        mediump float cadFlakeHash = fract(sin(dot(cadFlakeCell, vec2(127.1, 311.7))) * 43758.5453);
        mediump float cadFlakeScale = smoothstep(0.18, 0.55, metalnessFactor);
        roughnessFactor = clamp(roughnessFactor + (cadFlakeHash - 0.5) * 0.04 * cadFlakeFade * cadFlakeScale, 0.092, 1.0);`
      : '';

    const flakeGlintBlock = enableMetallicFlake
      ? `
          mediump float glintCamDist = length(cameraPosition - vCadWorldPos);
          mediump float glintFade = 1.0 - smoothstep(4.5, 9.0, glintCamDist);
          mediump vec2 glintCell = floor(vCadWorldUv * 420.0);`
      : '';
    void flakeGlintBlock;

    const flakeGlintBlockFixed = enableMetallicFlake
      ? `
          mediump float glintCamDist = length(cameraPosition - vCadWorldPos);
          mediump float glintFade = 1.0 - smoothstep(4.5, 9.0, glintCamDist);
          mediump vec2 glintCell = floor(vCadFlakeUv * 420.0);
          mediump float glintRand = fract(sin(dot(glintCell, vec2(269.5, 183.3))) * 43758.5453);
          mediump float glintSpark = smoothstep(0.90, 0.995, glintRand);
          mediump float glintLobe = pow(max(dot(cadN, H), 0.0), 18.0);
          mediump float glintMetalMask = smoothstep(0.18, 0.55, metalnessFactor);
          reflectedLight.indirectSpecular += vec3(1.0, 0.90, 0.76) * (glintSpark * glintFade * glintLobe * glintMetalMask * mix(0.020, 0.042, trackActivity));`
      : '';

    const tirePreBathDamp = dampTireRubber
      ? `
          // S2-C.15C / S2-C.50: Pneu (u < 0.44) calibrado para envMapIntensity = 0.22 (0.22 / 1.22 = 0.180) e ZERO halo especular esbranquiçado!
          mediump float cadIsTire = 1.0 - step(0.44, vCadFlakeUv.x);
          reflectedLight.indirectSpecular *= mix(1.0, 0.180, cadIsTire);
          reflectedLight.indirectDiffuse *= mix(1.0, 0.35, cadIsTire);
          mediump float cadBathSpecScale = 1.0 - cadIsTire;
          mediump float cadBathRimScale = 1.0 - cadIsTire;`
      : trimUniforms
        ? `
          mediump float cadTrimSpecScale = mix(1.0, uLowerTrimEnvScale, 1.0 - step(0.28, vCadFlakeUv.x));
          reflectedLight.indirectSpecular *= cadTrimSpecScale;
          mediump float cadBathSpecScale = cadTrimSpecScale;
          mediump float cadBathRimScale = cadTrimSpecScale;`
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
        ${trimUniformDecls}${shutLineFragDecls}
        ${bevelVaryDecl}
        ${getWorldLightSampleGLSL()}`
      )
      .replace(
        '#include <lights_physical_fragment>',
        `${SPECULAR_AA_GLSL}${flakeRoughBlock}${trimPrePhysical}${shutLinePrePhysical}\n#include <lights_physical_fragment>${bevelRoughClamp}${trimPostPhysical}${shutLinePostPhysical}`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          ${tirePreBathDamp}${shutLineSpecAtten}
          mediump vec3 cadN = normalize(vCadWorldNormal);
          mediump vec3 cadV = normalize(cameraPosition - vCadWorldPos);
          mediump vec3 lampDirWS;
          mediump vec3 wLight = rioSampleWorldLightColorAndDirWS(vCadWorldPos.xz, lampDirWS);
          mediump float warmSignal = max(wLight.r, 0.0);
          mediump float trackActivity = clamp(warmSignal * 1.4, 0.0, 1.0);

          // 1. Difuso controlado de uWorldLightMap (calibração fiel p/ todas as 6 cores 1993)
          mediump float upWrap = clamp(cadN.y * 0.45 + 0.58, 0.24, 1.0);
          mediump float ndl = clamp(dot(cadN, lampDirWS) * 0.52 + 0.48, 0.24, 1.0);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * wLight * (upWrap * ndl * ${diffuseGain.toFixed(3)});

          // 2. Preenchimento noturno sutil apenas na pista (Showroom puro via HDR Softbox PMREM)
          mediump float skyHem = clamp(cadN.y * 0.42 + 0.52, 0.20, 1.0);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.08, 0.13, 0.23) * (skyHem * trackActivity * ${shadowAmbientLift.toFixed(3)});

          // 3. Canal quente uWorldLightMap.r direcionado para brilho especular clearcoat
          mediump vec3 H = normalize(lampDirWS + cadV);
          mediump float coatSpec = pow(max(dot(cadN, H), 0.0), 38.0);
          mediump vec3 Hmoon = normalize(normalize(uMoonDir) + cadV);
          mediump float moonSpec = pow(max(dot(cadN, Hmoon), 0.0), 46.0);
          mediump float ndv = clamp(dot(cadN, cadV), 0.0, 1.0);
          mediump float fresSoft = pow(1.0 - ndv, 4.0);
          reflectedLight.indirectSpecular += vec3(1.0, 0.80, 0.52) * (warmSignal * (coatSpec * ${specSheenGain.toFixed(3)} + fresSoft * ${(specSheenGain * 0.20).toFixed(3)})) * cadBathSpecScale;
          reflectedLight.indirectSpecular += vec3(0.42, 0.58, 0.86) * (moonSpec * trackActivity * ${(specSheenGain * 0.30).toFixed(3)}) * cadBathSpecScale;${flakeGlintBlockFixed}

          // 4. Rim Fresnel sutil neutro/quente preservando 100% da saturação e profundidade do verniz
          reflectedLight.indirectSpecular += mix(vec3(0.22, 0.24, 0.28), vec3(0.16, 0.26, 0.44), trackActivity) * (fresSoft * ${skyRimGain.toFixed(3)}) * cadBathRimScale;
          ${
            dampUltraMatteInterior
              ? `{
            float cadIsDeadMatte = step(0.94, vCadFlakeUv.x);
            float cadIsInterior = step(0.84, vCadFlakeUv.x) * (1.0 - cadIsDeadMatte);
            float cadIsExhaustSteel = step(0.708, vCadFlakeUv.x) * (1.0 - step(0.742, vCadFlakeUv.x));
            // S2-C.21: Calibra preto acetinado escuro (Coluna B + borrachas #101318 em u ∈ [0.33..0.66]) para envMapIntensity efetivo ≈ 0.45, sem alterar filete nem saia!
            float cadInSatinBand = step(0.33, vCadFlakeUv.x) * (1.0 - step(0.66, vCadFlakeUv.x));
            float cadNotPinstripe = 1.0 - (step(0.39, vCadFlakeUv.x) * (1.0 - step(0.44, vCadFlakeUv.x)));
            float cadDarkLum = dot(diffuseColor.rgb, vec3(0.3333));
            float cadIsDarkSatin = cadInSatinBand * cadNotPinstripe * (1.0 - smoothstep(0.03, 0.07, cadDarkLum));
            reflectedLight.indirectSpecular *= mix(1.0, 0.6296, cadIsExhaustSteel);
            reflectedLight.indirectSpecular *= mix(1.0, 0.333, cadIsDarkSatin);
            reflectedLight.indirectDiffuse *= mix(1.0, 0.78, cadIsDarkSatin);
            reflectedLight.indirectDiffuse *= mix(1.0, 0.22, cadIsInterior);
            reflectedLight.indirectSpecular *= mix(1.0, 0.089, cadIsInterior);
            reflectedLight.directDiffuse *= mix(1.0, 0.34, cadIsInterior);
            reflectedLight.directSpecular *= mix(1.0, 0.08, cadIsInterior);
            // S2-C.22B: Fendas de abertura 100% preto fosco puro (#050608, roughness 1.0, metalness 0.0, envMapIntensity 0.0, clearcoat 0.0)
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
  const Rw = VISUAL_RW_M; // 0.2880 m (Ø 576 mm OEM 185/60 R14 -> tireMinYM === 0.00000 m!)
  const halfW = VISUAL_TIRE_WIDTH_M * 0.5; // 0.100 m
  const rRim = VISUAL_RIM_R_M;             // 0.190 m
  const rBead = rRim * 0.945;
  const sideBulgeW = halfW + 0.006;        // S3-V11C: +6 mm de bojo lateral real + ombros arredondados!

  // 1. Pneu LatheGeometry 16 pontos × 48 segs (múltiplo de 4 -> vértice exato em y = -Rw => tireMinYM === 0.00000 m!)
  const tireProfile: THREE.Vector2[] = [
    new THREE.Vector2(rBead, -halfW * 0.86),
    new THREE.Vector2(rRim * 1.005, -halfW * 0.94),
    new THREE.Vector2(rRim * 1.032, -halfW * 0.995), // protetor de borda do aro
    new THREE.Vector2(rRim + (Rw - rRim) * 0.26, -halfW * 1.035),
    new THREE.Vector2(rRim + (Rw - rRim) * 0.48, -sideBulgeW), // bojo lateral +6 mm
    new THREE.Vector2(Rw - 0.024, -halfW * 0.985),
    new THREE.Vector2(Rw - 0.011, -halfW * 0.855),
    new THREE.Vector2(Rw - 0.003, -halfW * 0.680),
    new THREE.Vector2(Rw, -halfW * 0.460),
    new THREE.Vector2(Rw, halfW * 0.460),
    new THREE.Vector2(Rw - 0.003, halfW * 0.680),
    new THREE.Vector2(Rw - 0.011, halfW * 0.855),
    new THREE.Vector2(Rw - 0.024, halfW * 0.985),
    new THREE.Vector2(rRim + (Rw - rRim) * 0.48, sideBulgeW),
    new THREE.Vector2(rRim + (Rw - rRim) * 0.26, halfW * 1.035),
    new THREE.Vector2(rRim * 1.032, halfW * 0.995),
    new THREE.Vector2(rRim * 1.005, halfW * 0.94),
    new THREE.Vector2(rBead, halfW * 0.86),
  ];
  const tireGeo = new THREE.LatheGeometry(tireProfile, 48);
  tireGeo.rotateZ(-Math.PI * 0.5); // eixo de rotação = X
  parts.push(setGeometryUvRect(tireGeo, 0.02, 0.02, 0.42, 0.98));

  // 2. S3-V11C: Tala externa BBS 2-stepped lip polida entrando 32 mm (outerRimX = +0.094 -> meshPlaneX = +0.062 m, 48 segs!)
  const outerRimX = halfW * 0.94;          // +0.094 m
  const lipDepthM = 0.032;                 // 32 mm reais de tala escalonada!
  const meshPlaneX = outerRimX - lipDepthM; // +0.062 m
  const lipProfile: THREE.Vector2[] = [
    new THREE.Vector2(rRim * 1.010, outerRimX - 0.002),
    new THREE.Vector2(rRim * 0.992, outerRimX + 0.005), // lábio externo dobrado
    new THREE.Vector2(rRim * 0.968, outerRimX + 0.004),
    new THREE.Vector2(rRim * 0.954, outerRimX - 0.009), // degrau 1 (prateleira externa polida)
    new THREE.Vector2(rRim * 0.922, outerRimX - 0.012),
    new THREE.Vector2(rRim * 0.910, outerRimX - 0.022), // degrau 2 (prateleira intermediária escalonada)
    new THREE.Vector2(rRim * 0.874, outerRimX - 0.025),
    new THREE.Vector2(rRim * 0.848, meshPlaneX),        // assento da malha cruzada (-32 mm!)
    new THREE.Vector2(rRim * 0.836, meshPlaneX - 0.034), // tambor interno limpo livre da pinça (> +0.021 m)
  ];
  const lipGeo = new THREE.LatheGeometry(lipProfile, 48);
  lipGeo.rotateZ(sideSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  parts.push(setGeometryUvRect(lipGeo, 0.46, 0.04, 0.62, 0.96));

  // 3. Cavidade escura profunda atrás da malha BBS (x = -0.004 m)
  const pocketDisk = new THREE.CircleGeometry(rRim * 0.84, 24);
  pocketDisk.rotateY(sideSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
  pocketDisk.translate(sideSign * -0.004, 0, 0);
  parts.push(setGeometryUvRect(pocketDisk, 0.66, 0.02, 0.82, 0.26));

  // 4. Anel interno de assento da malha + miolo côncavo 3D + calota hexagonal 3D em relevo BBS
  const meshOuterRing = new THREE.TorusGeometry(rRim * 0.842, 0.0068, 6, 24);
  meshOuterRing.rotateY(Math.PI * 0.5);
  meshOuterRing.translate(sideSign * (meshPlaneX - 0.002), 0, 0);
  parts.push(setGeometryUvRect(meshOuterRing, 0.66, 0.40, 0.82, 0.94));

  // Cubo central côncavo (recesso -14 mm para dentro da tala -> meshPlaneX - 0.014 = +0.048 m, 27 mm livre à frente da pinça!)
  const hubPlaneX = meshPlaneX - 0.014;
  const hubBowlProfile: THREE.Vector2[] = [
    new THREE.Vector2(rRim * 0.355, meshPlaneX - 0.006),
    new THREE.Vector2(rRim * 0.320, meshPlaneX - 0.010),
    new THREE.Vector2(rRim * 0.265, hubPlaneX),
    new THREE.Vector2(rRim * 0.210, hubPlaneX + 0.002),
    new THREE.Vector2(0.001, hubPlaneX + 0.002),
  ];
  const centerHub = new THREE.LatheGeometry(hubBowlProfile, 16);
  centerHub.rotateZ(sideSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  parts.push(setGeometryUvRect(centerHub, 0.66, 0.42, 0.82, 0.94));

  // Porca/calota hexagonal 3D chanfrada BBS polida em relevo sobre o miolo côncavo
  const hexBase = new THREE.CylinderGeometry(rRim * 0.205, rRim * 0.228, 0.010, 6);
  hexBase.rotateZ(sideSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  hexBase.translate(sideSign * (hubPlaneX + 0.006), 0, 0);
  parts.push(setGeometryUvRect(hexBase, 0.48, 0.10, 0.60, 0.90));

  const hexCap = new THREE.CylinderGeometry(rRim * 0.145, rRim * 0.185, 0.009, 6);
  hexCap.rotateZ(sideSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  hexCap.translate(sideSign * (hubPlaneX + 0.015), 0, 0);
  parts.push(setGeometryUvRect(hexCap, 0.48, 0.12, 0.60, 0.88));

  // 5. Malha cruzada 3D BBS em Y (8 hastes internas + 16 braços em Y inclinados em concavidade 3D do cubo até a tala!)
  const pairCount = 8;
  const stemR0 = rRim * 0.27;
  const stemR1 = rRim * 0.46;
  const spokeR0 = rRim * 0.34;
  const spokeR1 = rRim * 0.845;
  const stemLen = stemR1 - stemR0;
  const spokeLen = spokeR1 - spokeR0;
  const spokeTiltX = (meshPlaneX - 0.003) - (hubPlaneX + 0.001); // +0.010 m de concavidade 3D real!
  const spokeSlopeAng = Math.atan2(spokeTiltX, spokeLen);
  const spokeActualLen = Math.hypot(spokeLen, spokeTiltX);
  const xSpokeMid = sideSign * ((hubPlaneX + 0.001 + (meshPlaneX - 0.003)) * 0.5);
  const xStemMid = sideSign * (hubPlaneX + 0.002);

  for (let p = 0; p < pairCount; p++) {
    const baseAng = (p / pairCount) * Math.PI * 2;
    // Haste raiz do "Y" ligando o miolo côncavo ao cruzamento
    const stem = new THREE.CylinderGeometry(0.0058, 0.0072, stemLen, 5, 1, true);
    stem.translate(0, stemR0 + stemLen * 0.5, 0);
    stem.rotateX(baseAng);
    stem.translate(xStemMid, 0, 0);
    parts.push(setGeometryUvRect(stem, 0.66, 0.42, 0.82, 0.94));

    // Par de braços cruzados em Y/V subindo da base côncava até o assento da tala escalonada
    for (const sgn of [-1, 1] as const) {
      const bar = new THREE.CylinderGeometry(0.0046, 0.0062, spokeActualLen, 5, 1, true);
      bar.rotateZ(-sideSign * spokeSlopeAng);
      bar.translate(0, spokeR0 + spokeLen * 0.5, sgn * 0.019);
      bar.rotateX(baseAng + sgn * 0.22);
      bar.translate(xSpokeMid, 0, 0);
      parts.push(setGeometryUvRect(bar, 0.66, 0.42, 0.82, 0.94));
    }
  }

  // 6. Disco de freio escovado radial (24 segs redondos! Centralizado na pinça fixa vermelha atrás da malha 3D!)
  const rRotor = isFront ? rRim * 0.77 : rRim * 0.68;
  const rotorThick = isFront ? 0.018 : 0.020;
  const rotorX = sideSign * (isFront ? 0.004 : 0.002);
  const rotor = new THREE.CylinderGeometry(rRotor, rRotor, rotorThick, 24);
  rotor.rotateZ(Math.PI * 0.5);
  rotor.translate(rotorX, 0, 0);
  parts.push(setGeometryUvRect(rotor, 0.86, 0.06, 0.98, 0.94));

  const hubBell = new THREE.CylinderGeometry(rRim * 0.34, rRim * 0.37, halfW * 0.62, 12, 1, true);
  hubBell.rotateZ(Math.PI * 0.5);
  hubBell.translate(-sideSign * (halfW * 0.20), 0, 0);
  parts.push(setGeometryUvRect(hubBell, 0.86, 0.08, 0.98, 0.92));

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

const VISUAL_RW_M = 0.288;      // S2-C.46: Ø 576 mm (OEM 185/60 R14, yHub = 0.288 m -> tireMinYM = 0.00000 m!)
const VISUAL_RIM_R_M = 0.190;   // S2-C.46: Aro BBS 14/15" proporcional (perfil ~98 mm, meshOuterRing = 0.1596 m!)
const VISUAL_TIRE_WIDTH_M = 0.200;
const VISUAL_TRACK_FRONT_M = 1.431; // S2-C.47: +10 mm/lado OEM+ Flush (|xCenter| = 0.7155, banda 0.8155, bojo 0.8185 -> -5.5 mm dentro de HALF_W_KIT 0.824 m!)
const VISUAL_TRACK_REAR_M = 1.429;  // S2-C.47: +10 mm/lado OEM+ Flush (|xCenter| = 0.7145, banda 0.8145, bojo 0.8175 -> -6.5 mm dentro de HALF_W_KIT 0.824 m!)

function computeArchEnvelope(spec: CarBlueprintSpec): ArchEnvelope {
  const zFrontTip = -spec.L * 0.5;
  const zFrontAxle = zFrontTip + spec.FO;
  const zRearAxle = zFrontAxle + spec.WB;
  const zMidWB = (zFrontAxle + zRearAxle) * 0.5;
  const yHub = VISUAL_RW_M;
  // S2-C.46: Arco OEM justo R_arch = Rw + 0.024 m = 0.312 m, concêntrico ao cubo y = 0.288 m (coroa 0.600 m!)
  const archRadiusM = VISUAL_RW_M + 0.024;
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
  readonly capStart?: boolean;
  readonly capEnd?: boolean;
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

  // Tampas finais orientadas para fora (com controle independente capStart/capEnd p/ cortes de porta S2-C.47)
  const doCapStart = options.capStart ?? capEnds;
  const doCapEnd = options.capEnd ?? capEnds;
  if (doCapStart || doCapEnd) {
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
    if (doCapStart) addCap(0, -1);
    if (doCapEnd) addCap(nPts - 1, 1);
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
  const initialPresetId: CarPaintPresetId =
    spec.id === 'gol_gti_1993' && options.colorIndex === undefined
      ? activeCarPaintPresetId
      : 'vermelho_colorado';
  const initialPresetSpec = CAR_PAINT_PRESET_MAP[initialPresetId];
  const colorIdx = THREE.MathUtils.clamp(options.colorIndex ?? 0, 0, spec.colors.length - 1);
  const paintHex =
    spec.id === 'gol_gti_1993' && options.colorIndex === undefined
      ? initialPresetSpec.body.color
      : spec.id === 'gol_gti_1993' && colorIdx === 0
        ? initialPresetSpec.body.color
        : new THREE.Color(spec.colors[colorIdx].hex).getHex();

  // Paleta S2-C.31: Pintura clearcoat automotiva + Grafite/Prata Saia e Blusa via uniforme in-place + Núcleo #07090d
  const coreDarkHex = 0x07090d;     // Núcleo estrutural recuado -16 mm atrás das fendas de 7 mm
  const skirtTitanHex = 0xffffff;   // Cor da saia/para-choques dirigida pelo uniforme uLowerTrimColor (sem double-multiply)
  const beltMoldingHex = 0x14171c;  // Borrachão/friso preto acetinado contínuo
  const gtiPinstripeHex = 0xffffff; // Filete vermelho GTI dirigido pelo uniforme uPinstripeColor
  const windowTrimHex = 0x111419;   // Molduras pretas das janelas em buildSweptStrip
  const wingHex = 0x15181e;         // Aerofólio com perfil de asa real
  const wheelWellHex = 0x06080b;    // Caixas de roda internas 100% fechadas

  const arch = computeArchEnvelope(spec);
  // S2-C.40: Stance concêntrico (BODY_STANCE_LIFT_M = 0.000 -> vão livre kit 165 mm, archCenterY = yHub = 0.305 m, arch gap = 30 mm!)
  const BODY_STANCE_LIFT_M = 0.000;
  const L = spec.L; // 3.849 m
  const halfWDoor = 0.802;   // S2-C.44: W_body = 1.604 m (-38 mm/lado -> largura real de Gol GTI BX!)
  const halfWFlares = 0.832; // S2-C.44: W_flares = 1.664 m (+3.0 cm de musculatura real acima do friso!)
  const W_FLARES = halfWFlares * 2;
  const yRoofEdge = 1.195;       // S2-C.43: teto rebaixado -35 mm (1.230 -> 1.195 m, meio ~1.197 m; estufa 410 mm)
  const yRoofRearOuter = 1.190;  // S2-C.43: teto traseiro rebaixado -35 mm (1.225 -> 1.190 m)
  const yRoofCenter = 1.220;     // S2-C.43: coroamento transversal +2.5 cm (meio ~1.222 m, traseira 1.215 m)
  const H_ROOF = yRoofCenter;
  const halfWRoof = 0.602;       // S2-C.49: estufa esportiva blueprint (-40 mm/lado -> 1.204 m = 75.0% de 1.604 m, tumblehome ~24.5°!)
  const halfWRoofRear = 0.594;   // S2-C.49: traseira do teto esportiva (-40 mm/lado -> xGlassTopHalf = 0.494 m!)
  const zFront = -L * 0.5;
  const zRear = L * 0.5;
  const sillY = 0.135;
  const sToZ = (s: number): number => arch.zMidWB - s;

  // Referencial longitudinal s centrado no entre-eixos (concêntrico aos cubos reais ±1.179 m)
  const sFrontAxle = arch.zMidWB - arch.zFrontAxle; // +1.179 m
  const sRearAxle = arch.zMidWB - arch.zRearAxle;   // -1.179 m
  const sNose = 1.960;                // S2-C.46: +80 mm (FO = 0.815 m)
  const sFrontBumper = sNose + 0.014; // S3-V11B: -18 mm redução de prateleira superior dianteira (zFrontBmpTip = -1.9045 m)
  const FASCIA_TILT_RAD = THREE.MathUtils.degToRad(7.0); // S2-C.13: faceamento contínuo 7.0° para trás!
  const FASCIA_TILT_TAN = Math.tan(FASCIA_TILT_RAD);
  const Y_FASCIA_BASE = 0.435; // S2-C.14: topo do para-choque (Y_KIT_TOP = 0.435 m!)
  const Y_FASCIA_OPTIC_BOT = 0.482; // S2-C.42: frente "Farol Chinês" 91–94 mais baixa e fina (0.482..0.624 m, H = 142 mm!)
  const Y_FASCIA_OPTIC_TOP = 0.624;
  const H_FASCIA_OPTIC = Y_FASCIA_OPTIC_TOP - Y_FASCIA_OPTIC_BOT; // 0.142 m
  const sHoodFront = sNose - (Y_FASCIA_OPTIC_TOP - Y_FASCIA_BASE) * FASCIA_TILT_TAN; // 1.9368 m alinhado ao topo 0.624 m dos faróis!
  const sCowl = 0.775;                // S2-C.43: avançado +20 mm (0.755 -> 0.775 m) para empeçar o para-brisa BX
  const sHoodRear = sCowl;            // S2-C.43: sincronizado 0.000 m com sCowl (0.775 m)
  const sFenderRear = 0.750;          // S2-C.43: avançado +20 mm (0.730 -> 0.750 m, 52 mm livre atrás do flare dianteiro)
  const sDoorFront = 0.750;
  const sDoorRear = -0.620;           // S2-C.43: porta longa 2 portas (-0.450 -> -0.620 m, 224 mm livre antes do arco traseiro)
  const sQuarterStart = sDoorRear;    // S2-C.43: vinculado explicitamente a sDoorRear (-0.620 m -> 0 T-junctions!)
  const sRearPanel = -1.828;          // S2-C.49: balanço traseiro real (-1.828 m)
  const sQuarterEnd = sRearPanel;     // S2-C.49: vinculado dinamicamente a sRearPanel (zero fenda traseira aberta!)
  const sRoofFront = 0.390;           // S2-C.43: avançado +130 mm (0.260 -> 0.390 m, para-brisa BX em pé 45.5°–48.0°!)
  const sRoofRear = -1.105;           // S2-C.49: avançado +85 mm (-1.190 -> -1.105 m -> canto do teto 74 mm à frente de sRearAxle = -1.179 m!)
  const sRoofMid = (sRoofFront + sRoofRear) * 0.5; // -0.3575 m (comprimento do teto = 1.495 m!)
  const sHatchGlassEnd = sRearPanel;  // S2-C.13: deckLip = 0.000 m — ZERO prateleira vermelha abaixo do aerofólio!
  const sRearBumper = sRearPanel - 0.010; // S3-V11B: -18 mm redução de prateleira superior traseira (zRearBmpTip = +1.9075 m)

  const yMoldingBot = 0.425; // S2-C.14: rebaixado acompanhando o body kit
  const yMoldingTop = Y_FASCIA_BASE - 0.004; // S2-C.36: 0.431 m (=== Y_KIT_TOP - 0.004) igual ao para-lama dianteiro (elimina vão y=0.435..0.452!)
  const yNoseTop = 0.652;    // S2-C.42: frente baixa "Farol Chinês" (0.708 -> 0.652 m, capô ~6.9°!)
  const yHoodDropStart = 0.654; // S2-C.42: início do micro-chanfro frontal do capô (ponta em 0.654 - 0.018 = 0.636 m!)
  const zNose = sToZ(sNose);
  const evalFrontFasciaZ = (y: number): number => zNose + (y - Y_FASCIA_BASE) * FASCIA_TILT_TAN;
  const zCowl = sToZ(sCowl);
  const zRearPanel = sToZ(sRearPanel);

  // S2-C.42: Linha de cintura baixa Gol GTI 93/94 (-55 mm): 0.785 m cowl -> 0.810 m traseira (nariz 0.652 m)
  const evalBeltY = (s: number): number => {
    if (s >= sCowl) {
      const t = THREE.MathUtils.clamp((s - sCowl) / (sNose - sCowl), 0, 1);
      return THREE.MathUtils.lerp(0.785, yNoseTop, t);
    }
    const t = THREE.MathUtils.clamp((sCowl - s) / (sCowl - sRearPanel), 0, 1);
    return THREE.MathUtils.lerp(0.785, 0.810, t);
  };

  // Constantes globais do Body Kit S2-C.33C / S2-C.44 (DATUM ÚNICO: HALF_W_KIT = 0.824 m, Y_KIT_BOTTOM = 0.165 m, Y_KIT_TOP = 0.435 m, Y_PINSTRIPE = 0.420 m!)
  const HALF_W_KIT = 0.824;
  const Y_KIT_TOP = 0.435;
  const Y_PINSTRIPE = 0.420;
  const Y_KIT_BOTTOM = 0.165;
  const Y_SKIRT_BOTTOM = Y_KIT_BOTTOM;
  const Y_SKIRT_DIV = Y_KIT_BOTTOM + 0.088; // 0.253 m — encontro limpo borrachão superior / saia inferior (-3.5 mm)

  // S3-V11A: Chapa lateral BX tensa com barriga convexa +10 mm + vinco horizontal BX contínuo (~5.5 mm em y ≈ evalBeltY(s) - 0.085 m)
  const evalSideX = (s: number, y: number): number => {
    const yBelt = evalBeltY(s);
    const dySpan = Math.max(0.20, yBelt - Y_KIT_TOP);
    const tRaw = (y - Y_KIT_TOP) / dySpan;
    // Afunilamento horizontal real nas pontas dianteira e traseira (S2-C.46: rampa dianteira paramétrica 400 mm sFrontTaperStart = sNose - 0.400!)
    let baseW = halfWDoor;
    const sFrontTaperStart = sNose - 0.400; // 1.560 m (+41 mm à frente da borda externa do flare em s = 1.519 m!)
    const sRearTaperStart = sRearPanel + 0.340; // S2-C.49: -1.488 m (rampa traseira paramétrica 340 mm)
    if (s > sFrontTaperStart) baseW -= smoothstep(sFrontTaperStart, sNose, s) * 0.052;
    else if (s < sRearTaperStart) baseW -= (1.0 - smoothstep(sRearPanel, sRearTaperStart, s)) * 0.044;

    const tCurv = THREE.MathUtils.clamp(tRaw, 0, 1);
    const xTop = baseW - 0.0175;
    const tumblehome = (1 - tRaw) * 0.014;
    // S3-V11A: Barriga convexa lateral +10.0 mm no meio entre Y_KIT_TOP e evalBeltY(s), zerando em tCurv=0/1 e antes dos cortes óticos/Coluna C
    const sideBarrelFade =
      smoothstep(sRearPanel + 0.10, sRearPanel + 0.28, s) *
      (1.0 - smoothstep(sNose - 0.28, sNose - 0.10, s));
    const microCrown = Math.sin(tCurv * Math.PI) * 0.0100 * sideBarrelFade;

    // S3-V11A: Vinco horizontal contínuo família Gol BX (+5.5 mm chanfrado centrado em ySwage = evalBeltY(s) - 0.085 m)
    const ySwage = yBelt - 0.085;
    const ySwageBot = ySwage - 0.036;
    const ySwageTop = ySwage + 0.026;
    let swageProfile = 0;
    if (y > ySwageBot && y < ySwageTop) {
      swageProfile = y <= ySwage
        ? smoothstep(ySwageBot, ySwage - 0.005, y)
        : 1.0 - smoothstep(ySwage + 0.005, ySwageTop, y);
    }
    const fadeRearSwage = smoothstep(sRearPanel + 0.100, sRearPanel + 0.260, s); // zera antes de sRearOpticCut (-1.738 m)
    const fadeFrontSwage = 1.0 - smoothstep(sNose - 0.260, sNose - 0.100, s); // zera antes de sFenderOpticCut (1.885 m)
    const swageTopSafety = 1.0 - smoothstep(yBelt - 0.036, yBelt - 0.014, y);
    const swageBotSafety = smoothstep(Y_KIT_TOP + 0.015, Y_KIT_TOP + 0.045, y);
    const swageBX = 0.0055 * swageProfile * fadeRearSwage * fadeFrontSwage * swageTopSafety * swageBotSafety;

    return xTop + tumblehome + microCrown + swageBX;
  };

  // Função ÚNICA analítica de normal lateral C1 (S3-V11A: derivada finita h = 0.002 m para capturar o corte especular do vinco BX!)
  const evalBodySideNormal = (s: number, y: number, side: -1 | 1): THREE.Vector3 => {
    const epsS = 0.004, epsY = 0.002;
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

  // S2-C.22 / S2-C.44: Perfil longitudinal compartilhado entre capô (x = ±0.644 m) e para-lamas (0.000 mm de vão!)
  const HOOD_HALF_W = 0.644;
  const FENDER_INNER_X = HOOD_HALF_W; // S2-C.38: 0.000 mm de vão entre capô e para-lama
  const R_CHAMFER_HOOD_FENDER = 0.018; // S2-C.22: micro-chanfro estampado r = 1.8 cm (2 faixas)
  const R_FENDER_EDGE_BEVEL = 0.008;   // S2-C.33C: chanfro suave r = 8.0 mm na aresta superior do para-lama dianteiro
  const R_CHAMFER_ROOF = 0.020;        // S2-C.22: micro-chanfro estampado r = 2.0 cm (2 faixas)
  const R_CHAMFER_REAR = 0.018;        // S2-C.22: micro-chanfro estampado r = 1.8 cm (2 faixas)
  const R_CHAMFER_BUMPER = 0.022;      // S2-C.22: micro-chanfro estampado r = 2.2 cm (2 faixas)
  const yHoodTip = yHoodDropStart - R_CHAMFER_HOOD_FENDER; // 0.636 m (+12.0 mm sobre faróis 0.624 m)
  // S3-V11A: Capô "Chinesinha" com caída cúbica frontal -14 mm nos últimos 0.14 m antes da grade
  const evalHoodTopY = (s: number): number => {
    const sDropStart = sHoodFront - R_CHAMFER_HOOD_FENDER;
    const sChinesinhaStart = sHoodFront - 0.140;
    const yWedgeEnd = yHoodDropStart + 0.014; // 0.668 m antes da caída cúbica de -14 mm
    if (s <= sDropStart) {
      const t = THREE.MathUtils.clamp((s - sCowl) / Math.max(0.05, sDropStart - sCowl), 0, 1);
      const yLinear = THREE.MathUtils.lerp(0.785, yWedgeEnd, t);
      const uNose = THREE.MathUtils.clamp((s - sChinesinhaStart) / Math.max(1e-4, sDropStart - sChinesinhaStart), 0, 1);
      const cubicDrop = uNose * uNose * (3.0 - 2.0 * uNose) * 0.014;
      return yLinear - cubicDrop;
    }
    const u = THREE.MathUtils.clamp((s - sDropStart) / R_CHAMFER_HOOD_FENDER, 0, 1);
    const drop = 1.0 - Math.sqrt(Math.max(0, 1.0 - u * u));
    return yHoodDropStart - drop * R_CHAMFER_HOOD_FENDER;
  };
  // S3-V11A: Capô "Chinesinha" com coroamento parabólico transversal (+13 mm) + 2 vincos longitudinais (+4.5 mm em |x| ≈ 0.43..0.51 m)
  // ESTRITAMENTE 0.0 em |x| >= HOOD_HALF_W e fade suave para 0.0 em vFull ∈ [0.88, 1.0] (0.000 mm fresta com para-lamas e chanfro frontal!)
  const sHoodRearExt = sHoodRear - 0.010;
  const sHoodNoseStart = sHoodFront - R_CHAMFER_HOOD_FENDER;
  const evalHoodCrownAt = (x: number, vFull: number): number => {
    const absX = Math.abs(x);
    if (absX >= HOOD_HALF_W) return 0;
    const vClamped = THREE.MathUtils.clamp(vFull, 0, 1);
    const uLat = absX / HOOD_HALF_W;
    const noseCrownFade = 1.0 - smoothstep(0.84, 1.0, vClamped);
    const baseCrown = (1.0 - uLat * uLat) * 0.013 * noseCrownFade;

    const creaseFade = smoothstep(0.03, 0.14, vClamped) * (1.0 - smoothstep(0.85, 0.99, vClamped));
    const xCrease = THREE.MathUtils.lerp(0.500, 0.435, vClamped);
    const dCrease = Math.abs(absX - xCrease);
    const creaseProfile = 1.0 - smoothstep(0.0, 0.056, dCrease);
    const edgeZero = 1.0 - smoothstep(HOOD_HALF_W - 0.035, HOOD_HALF_W, absX);
    const twinCreases = 0.0045 * creaseProfile * creaseFade * edgeZero;

    return baseCrown + twinCreases;
  };
  // S3-V11A: Campo vetorial analítico unificado Capô <-> Para-lamas com derivada real ∂y/∂x e ∂y/∂s
  const evalHoodFenderTopNormal = (x: number, s: number): THREE.Vector3 => {
    const eps = 0.004;
    const sClamped = THREE.MathUtils.clamp(s, sCowl, sHoodFront);
    const sA = Math.max(sCowl, sClamped - eps);
    const sB = Math.min(sHoodFront, sClamped + eps);
    const dyds = (evalHoodTopY(sB) - evalHoodTopY(sA)) / Math.max(1e-4, sB - sA);
    const pitchHood = Math.atan2(-dyds, 1.0);
    const nxBase = 0.10 * (x / halfWDoor);
    const nyBase = Math.cos(pitchHood);
    const nzBase = -Math.sin(pitchHood);

    const absX = Math.abs(x);
    if (absX < HOOD_HALF_W) {
      const spanS = Math.max(1e-4, sHoodFront - sHoodRearExt);
      const vFull = THREE.MathUtils.clamp((s - sHoodRearExt) / spanS, 0, 1);
      const epsX = 0.004;
      const dCrownDx = (evalHoodCrownAt(x + epsX, vFull) - evalHoodCrownAt(x - epsX, vFull)) / (2 * epsX);
      const epsS = 0.006;
      const vA = THREE.MathUtils.clamp((s - epsS - sHoodRearExt) / spanS, 0, 1);
      const vB = THREE.MathUtils.clamp((s + epsS - sHoodRearExt) / spanS, 0, 1);
      const dCrownDs = (evalHoodCrownAt(x, vB) - evalHoodCrownAt(x, vA)) / Math.max(1e-4, (vB - vA) * spanS);
      const seamBlend = 1.0 - smoothstep(HOOD_HALF_W - 0.032, HOOD_HALF_W, absX);
      return new THREE.Vector3(
        nxBase - dCrownDx * seamBlend,
        nyBase,
        nzBase + dCrownDs * seamBlend
      ).normalize();
    }
    return new THREE.Vector3(nxBase, nyBase, nzBase).normalize();
  };
  const evalHoodPlaneNormal = evalHoodFenderTopNormal;
  // S3-V11A: Teto afunilado BX com coroamento composto (+11 mm transversal + +6 mm longitudinal zerando nas arestas de costura u=0,1 / v=0,1)
  const L_ROOF = sRoofFront - sRoofRear; // 1.495 m
  const evalRoofHalfWAtV = (v: number): number =>
    THREE.MathUtils.lerp(halfWRoof, halfWRoofRear, v) + Math.sin(v * Math.PI) * 0.001;
  const evalRoofCompoundY = (x: number, v: number): number => {
    const halfW = evalRoofHalfWAtV(v);
    const tX = THREE.MathUtils.clamp(x / Math.max(1e-4, halfW), -1, 1);
    const tXSeam = THREE.MathUtils.clamp(Math.abs(x) / Math.max(1e-4, halfW - R_CHAMFER_ROOF), 0, 1);
    const crownXBase = (1.0 - tX * tX) * 0.025;
    const crownZBase = Math.sin(v * Math.PI) * 0.014;
    const crownXCompound = (1.0 - tXSeam * tXSeam) * 0.011;
    const crownZCompound = Math.sin(v * Math.PI) * (1.0 - tXSeam * tXSeam) * 0.006;
    return THREE.MathUtils.lerp(yRoofEdge, yRoofRearOuter, v) + crownXBase + crownZBase + crownXCompound + crownZCompound;
  };
  const evalRoofAnalyticNormal = (x: number, s: number): THREE.Vector3 => {
    const vv = THREE.MathUtils.clamp((sRoofFront - s) / Math.max(1e-4, L_ROOF), 0, 1);
    const epsX = 0.004;
    const epsS = 0.006;
    const dydx = (evalRoofCompoundY(x + epsX, vv) - evalRoofCompoundY(x - epsX, vv)) / (2 * epsX);
    const vvA = THREE.MathUtils.clamp((sRoofFront - (s - epsS)) / Math.max(1e-4, L_ROOF), 0, 1);
    const vvB = THREE.MathUtils.clamp((sRoofFront - (s + epsS)) / Math.max(1e-4, L_ROOF), 0, 1);
    const dsSpan = Math.max(1e-4, (vvA - vvB) * L_ROOF);
    const dyds = (evalRoofCompoundY(x, vvB) - evalRoofCompoundY(x, vvA)) / dsSpan;
    return new THREE.Vector3(-dydx, 1.0, dyds).normalize();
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

  // S2-C.45: Bow horizontal analítico frontal (zerado estritamente em |x| >= HOOD_HALF_W e em |x| >= xOpticCorner = 0.630 m -> 0 degrau nos para-lamas e piscas!)
  const X_OPTIC_CORNER = 0.630;
  const evalHoodBowFactor = (x: number): number => {
    const u = Math.min(1.0, Math.abs(x) / HOOD_HALF_W);
    return Math.max(0.0, 1.0 - u * u);
  };
  const evalOpticBowZ = (x: number): number => {
    const u = Math.min(1.0, Math.abs(x) / X_OPTIC_CORNER);
    return -0.011 * Math.max(0.0, 1.0 - u * u);
  };

  // Capô em cunha S2-C.22 / S2-C.41 / S2-C.45: power bulge Gol BX + bow frontal em planta (-18 mm cowl -> -17 mm nariz, 0.0 mm em |x| = HOOD_HALF_W!)
  const evalHoodSurface = (u: number, v: number): BeveledPatchEval => {
    const s = THREE.MathUtils.lerp(sHoodRearExt, sHoodNoseStart, v);
    const vFull = (s - sHoodRearExt) / (sHoodFront - sHoodRearExt);
    const x = THREE.MathUtils.lerp(-HOOD_HALF_W, HOOD_HALF_W, u);
    const y = evalHoodTopY(Math.max(sCowl, s)) + evalHoodCrownAt(x, vFull);
    const zBowHood = evalHoodBowFactor(x) * THREE.MathUtils.lerp(0.018, 0.017, vFull);
    const p = new THREE.Vector3(x, y, sToZ(s) - zBowHood);
    return { pos: p, normal: evalHoodPlaneNormal(x, s) };
  };

  // S3-V11A: Teto afunilado BX compartilhando evalRoofCompoundY (coroamento composto zerado nas bordas u=0,1 / v=0,1!)
  const evalRoofSurface = (u: number, v: number): BeveledPatchEval => {
    const s = THREE.MathUtils.lerp(sRoofFront, sRoofRear, v);
    const tX = u * 2 - 1;
    const halfW = evalRoofHalfWAtV(v);
    const x = tX * halfW;
    const y = evalRoofCompoundY(x, v);
    const tXRoofInner = THREE.MathUtils.clamp(Math.abs(x) / Math.max(1e-4, halfW - R_CHAMFER_ROOF), 0, 1);
    const roofBowZ = (1.0 - tXRoofInner * tXRoofInner) * THREE.MathUtils.lerp(-0.010, 0.006, v);
    return { pos: new THREE.Vector3(x, y, sToZ(s) + roofBowZ), normal: evalRoofAnalyticNormal(x, s) };
  };

  // Estufa: posição das bordas da cabine sincronizada 0.0 mm ao camber +14.0 mm de evalRoofSurface
  const evalRoofEdgeAtS = (s: number): { yEdge: number; halfW: number } => {
    const vv = THREE.MathUtils.clamp((sRoofFront - s) / (sRoofFront - sRoofRear), 0, 1);
    return {
      yEdge: THREE.MathUtils.lerp(yRoofEdge, yRoofRearOuter, vv) + Math.sin(vv * Math.PI) * 0.014,
      halfW: evalRoofHalfWAtV(vv),
    };
  };

  // ---- Shadow bounds & texturas procedurais ----
  const shadowW = W_FLARES + 0.48;
  const shadowL = L + 0.55;
  const texBundle = createProceduralCarTextures(
    'GLG-1993',
    options.maxAnisotropy ?? 8,
    spec,
    shadowW,
    shadowL,
    arch.zFrontAxle,
    arch.zRearAxle
  );

  // ---- MATERIAIS MOBILE WEBGL2 (BRDF Verniz Automotivo S2-C.31 + Shut-Lines Analíticas S2-C.47 isoladas por spec.id) ----
  const shutLineUniforms: CarShutLineUniforms = {
    uShutLinesEnabled: { value: spec.id === 'gol_gti_1993' ? 1.0 : 0.0 },
    uZMidWB: { value: arch.zMidWB },
    uHoodFrontS: { value: sHoodFront },
    uHoodRearS: { value: sHoodRear },
    uHoodHalfW: { value: HOOD_HALF_W },
    uDoorFrontS: { value: sDoorFront },
    uDoorRearS: { value: sDoorRear },
  };

  const paintMaterial = applyCarWorldLightmapBath(
    new THREE.MeshPhysicalMaterial({
      color: paintHex,
      emissive: 0x000000,
      emissiveIntensity: 0,
      map: null,
      normalMap: null,
      roughness: initialPresetSpec.body.roughness,
      metalness: initialPresetSpec.body.metalness,
      clearcoat: initialPresetSpec.body.clearcoat,
      clearcoatRoughness: initialPresetSpec.body.clearcoatRoughness,
      envMapIntensity: initialPresetSpec.body.envMapIntensity,
      side: THREE.FrontSide,
    }),
    'cad_car_paint_gti93_s2c50',
    0.12,
    0.36,
    0.22,
    0.16,
    true,
    false,
    false,
    undefined,
    shutLineUniforms
  );

  const trimUniforms: CarTrimUniforms = {
    uLowerTrimColor: { value: new THREE.Color(initialPresetSpec.lowerTrim.color) },
    uLowerTrimRoughness: { value: initialPresetSpec.lowerTrim.roughness },
    uLowerTrimMetalness: { value: initialPresetSpec.lowerTrim.metalness },
    uLowerTrimClearcoat: { value: initialPresetSpec.lowerTrim.clearcoat },
    uLowerTrimEnvScale: { value: initialPresetSpec.lowerTrim.envMapIntensity / 1.35 },
    uPinstripeColor: { value: new THREE.Color(initialPresetSpec.pinstripe) },
  };

  const saiaAndTrimMaterial = applyCarWorldLightmapBath(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      emissive: 0x000000,
      emissiveIntensity: 0,
      vertexColors: true,
      roughnessMap: texBundle.saiaTrimRoughMap,
      metalnessMap: texBundle.saiaTrimMetalMap,
      roughness: 1.0,
      metalness: 1.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.26,
      envMapIntensity: 1.35,
      side: THREE.FrontSide,
      polygonOffset: false,
      polygonOffsetFactor: 0,
      polygonOffsetUnits: 0,
    }),
    'cad_car_saia_trim_gti93_s2c31',
    0.12,
    0.20,
    0.08,
    0.04,
    false,
    true,
    false,
    trimUniforms
  );

  // S2-C.18 / S2-C.45: Vidro automotivo fumê-esverdeado sólido (#081114 no atlas glassLensTex)
  //          opacity: 0.84, roughness: 0.065, clearcoatRoughness: 0.065, metalness: 0.15, envMapIntensity: 1.65, transmission: 0, depthWrite: false!
  const glassMaterial = applyGlassSpecularAA(
    new THREE.MeshPhysicalMaterial({
      map: texBundle.glassLensTex,
      normalMap: texBundle.opticsFlutedNormalMap,
      normalScale: new THREE.Vector2(0.85, 0.78),
      color: 0xffffff,
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
      roughness: 0.065,
      metalness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.065,
      envMapIntensity: 1.65,
      transmission: 0,
      side: THREE.FrontSide,
    }),
    'car-glass-crystal-v12-s2c51'
  );

  const frontLightMat = new THREE.MeshStandardMaterial({
    map: texBundle.frontOpticsBadgesMap,
    emissiveMap: texBundle.frontOpticsBadgesEmissiveMap,
    roughnessMap: texBundle.frontOpticsBadgesRoughMap,
    metalnessMap: texBundle.frontOpticsBadgesMetalMap,
    color: 0xffffff,
    emissive: 0xfff4d8,
    emissiveIntensity: 0.95, // S3-V10: 0.95 feixe Cibié/Arteb showroom / 2.65 pista noturna HDR!
    roughness: 1.0, // [0.11..0.92] >= 0.092
    metalness: 1.0,
    envMapIntensity: 1.95,
    alphaTest: 0.22,
    transparent: false,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  // S3-V10: Lanternas traseiras HDR Rec.709 (idle 4.2 / freio 8.4 / showroom 1.6) + luz de ré dinâmica (uReverseActive)
  const cadReverseLightUniform = { value: 0.0 };
  const rearLightMat = new THREE.MeshStandardMaterial({
    map: texBundle.rearOpticsMap,
    emissiveMap: texBundle.rearOpticsEmissiveMap,
    color: 0xffffff,
    emissive: 0xd81814,
    emissiveIntensity: 1.6,
    roughness: 0.24,
    metalness: 0.04,
    envMapIntensity: 0.35,
    side: THREE.FrontSide,
    polygonOffset: false,
    polygonOffsetFactor: 0,
    polygonOffsetUnits: 0,
  });
  rearLightMat.customProgramCacheKey = () => 'cad_rear_optics_hdr_rev_s3v10';
  rearLightMat.onBeforeCompile = (shader) => {
    shader.uniforms.uReverseActive = cadReverseLightUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vRearOpticUv;`
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vRearOpticUv = uv;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uReverseActive;
        varying vec2 vRearOpticUv;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (uReverseActive > 0.001) {
          float cadRevU = smoothstep(0.008, 0.024, vRearOpticUv.x) * (1.0 - smoothstep(0.456, 0.474, vRearOpticUv.x));
          float cadRevV = smoothstep(0.542, 0.558, vRearOpticUv.y) * (1.0 - smoothstep(0.978, 0.994, vRearOpticUv.y));
          float cadRevMask = cadRevU * cadRevV;
          vec2 cadRevDelta = (vRearOpticUv - vec2(0.240, 0.768)) * vec2(2.2, 2.8);
          float cadRevBulb = 0.78 + 0.34 * exp(-dot(cadRevDelta, cadRevDelta) * 3.2);
          totalEmissiveRadiance += vec3(3.4, 3.15, 2.75) * (cadRevMask * cadRevBulb * uReverseActive);
        }`
      );
  };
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
      envMapIntensity: 1.22, // S2-C.50: 1.52 -> 1.22 (fim do prata chapado à noite; pneu mantido em EXATO 0.22 via shader!)
      side: THREE.FrontSide,
    }),
    'cad_car_wheel_bbs14_s2c50',
    0.22,
    0.34,
    0.20,
    0.09,
    false,
    false,
    true
  );

  // Acumuladores por material -> consolidação em EXATAMENTE 12 DRAW CALLS!
  const paintParts: THREE.BufferGeometry[] = [];
  const paintSealParts: THREE.BufferGeometry[] = [];
  const saiaTrimParts: THREE.BufferGeometry[] = [];
  const glassParts: THREE.BufferGeometry[] = [];
  const frontOpticsParts: THREE.BufferGeometry[] = [];
  const rearOpticsParts: THREE.BufferGeometry[] = [];
  let interiorTriangles = 0;

  const addInterior = (
    g: THREE.BufferGeometry,
    hex: number,
    band: 'satin' | 'matte' | 'interior' | 'deadMatte' | 'grilleSlat' | 'pinstripe' = 'interior'
  ) => {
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
  // Assoalho preto fechado estritamente >= +2.0 cm acima de Y_KIT_BOTTOM = 0.165 m (nunca vaza abaixo das saias/para-choques!)
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.66, 0.66, Y_KIT_BOTTOM + 0.020, 0.230, arch.zFrontAxle + 0.08, arch.zRearAxle - 0.08, 0.012),
      seamCoreHex,
      'interior'
    ),
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.62, 0.62, Y_KIT_BOTTOM + 0.020, 0.240, zNose + 0.09, arch.zFrontAxle + 0.12, 0.010),
      seamCoreHex,
      'interior'
    ),
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.62, 0.62, 0.204, 0.245, arch.zRearAxle - 0.12, zRearPanel - 0.06, 0.010),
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
    const xC = side * (halfWDoor - 0.072);
    const xMin = Math.min(xC - side * 0.04, xC + side * 0.012);
    const xMax = Math.max(xC - side * 0.04, xC + side * 0.012);
    // S2-C.33B / S2-C.44: Batentes recuados >= 2.4 cm e sincronizados a halfWDoor = 0.802 m -> ZERO vazamento escuro!
    const xRearMin = Math.min(side * 0.645, side * 0.687);
    const xRearMax = Math.max(side * 0.645, side * 0.687);
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(xMin, xMax, Math.max(sillY, Y_KIT_BOTTOM + 0.020), 0.740, sToZ(sFenderRear + 0.04), zBackRearArchFront, 0.008),
        seamCoreHex,
        'interior'
      ),
      tagSaiaTrimPart(
        buildChamferedPrismBounds(xRearMin, xRearMax, yAboveRearArch, 0.735, zBackRearArchFront, zBackQuarterEnd, 0.008),
        seamCoreHex,
        'interior'
      ),
      tagSaiaTrimPart(
        buildChamferedPrismBounds(xRearMin, xRearMax, 0.43, yAboveRearArch + 0.01, zBackRearArchRear, zBackQuarterEnd, 0.008),
        seamCoreHex,
        'interior'
      )
    );
    // S2-C.39: Folhas escuras internas recuadas >= 3.6 cm (3.6..4.8 cm >= 2.8 cm!) e confinadas a y <= belt - 4.5 cm (zero bleed na lataria/diagonais/filete!)
    const pushSideSeamBacker = (sA: number, sB: number, yLo: number, uSegs: number, vSegs: number, insetM = 0.036, yTopMargin = 0.045) => {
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
            { bevelRadius: 0.002, returnDepth: 0.010, bevelEdges: { u0: true, u1: true, v0: true, v1: true }, outwardRef: [side, 0, 0] }
          ),
          seamCoreHex,
          'interior'
        )
      );
    };
    pushSideSeamBacker(sFenderRear + 0.032, sDoorFront - 0.032, Y_KIT_TOP + 0.010, 2, 6, 0.036, 0.045);
    pushSideSeamBacker(sDoorRear + 0.032, sQuarterStart - 0.032, Y_KIT_TOP + 0.010, 2, 6, 0.036, 0.045);
    pushSideSeamBacker(sQuarterEnd + 0.038, sRearPanel + 0.018, Y_KIT_TOP + 0.010, 2, 5, 0.048, 0.048);
    // Faixas contínuas internas selando a base abaixo de Y_KIT_TOP (recuadas >= 3.8 cm >= 2.5 cm e estritamente <= Y_KIT_TOP - 0.002 -> ZERO pontos pretos acima do filete vermelho!)
    for (const [sA, sB, xInset] of [
      [sFrontArchRearClear, sRearArchFrontClear, 0.038],
      [sNose - 0.107, sFrontArchFrontClear, 0.042],
      [sRearArchRearClear, sRearPanel + 0.018, 0.038],
    ] as const) {
      if (sA <= sB + 0.01) continue;
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildBeveledPatch(
            4,
            1,
            (u, v) => {
              const s = THREE.MathUtils.lerp(sA, sB, u);
              const y = THREE.MathUtils.lerp(Y_KIT_TOP - 0.018, Y_KIT_TOP - 0.002, v);
              const surf = evalSideSurface(s, y, side);
              return {
                pos: new THREE.Vector3(side * (Math.abs(surf.pos.x) - xInset), y, surf.pos.z),
                normal: surf.normal,
              };
            },
            { bevelRadius: 0.002, returnDepth: 0.008, bevelEdges: { u0: false, u1: false, v0: true, v1: true }, outwardRef: [side, 0, 0] }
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
      buildChamferedPrismBounds(-0.63, 0.63, 0.43, 0.585, zNose + 0.072, zCowl + 0.03, 0.016),
      seamCoreHex,
      'interior'
    ),
    tagSaiaTrimPart(
      buildBeveledPatch(
        10,
        8,
        (u, v) => {
          // S2-C.33D: Casca escura do cofre recuada >= 3.6 cm abaixo do capô e >= 4.8 cm dentro dos para-lamas (zero tracejado na quina capô/para-lama!)
          const s = THREE.MathUtils.lerp(sCowl - 0.035, sHoodFront - 0.045, v);
          const yBase = evalHoodTopY(s) - 0.036;
          const xLim = evalSideX(s, evalHoodTopY(s)) - 0.048;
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
    // S2-C.33E / S2-C.44: Antepara frontal contínua recuada -2.2 cm em s (+0.056 em z) e reduzida -40 mm/lado
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.624, 0.624, 0.420, Y_FASCIA_OPTIC_TOP - 0.018, evalFrontFasciaZ((Y_FASCIA_OPTIC_BOT + Y_FASCIA_OPTIC_TOP) * 0.5) + 0.056, evalFrontFasciaZ((Y_FASCIA_OPTIC_BOT + Y_FASCIA_OPTIC_TOP) * 0.5) + 0.080, 0.006),
      seamCoreHex,
      'interior'
    )
  );
  // S2-C.33D: Fundo estrutural escuro contínuo atrás da tampa traseira recuado >= -3.5 cm (zero vazamento pela curvatura da Coluna C ou lanternas!)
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
              pos: new THREE.Vector3(x, y, zRearPanel + hatchBowCore(x) - 0.035),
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
      buildChamferedPrismBounds(-0.635, 0.635, 0.43, 0.750, zRearPanel - 0.165, zRearPanel - 0.075, 0.012),
      seamCoreHex,
      'interior'
    )
  );
  // S2-C.42: Faixas internas traseiras sincronizadas à cintura baixa (-55 mm -> y <= 0.750 m, lanternas 0.515..0.675 m)
  pushRearSeamBacker(-(xRearCornerCore - 0.052), -0.236, Y_KIT_TOP - 0.008, 0.750, 3, 4);
  pushRearSeamBacker(0.236, xRearCornerCore - 0.052, Y_KIT_TOP - 0.008, 0.750, 3, 4);
  pushRearSeamBacker(-(xRearCornerCore - 0.052), xRearCornerCore - 0.052, 0.675, 0.750, 6, 2);
  pushRearSeamBacker(-(xRearCornerCore - 0.052), xRearCornerCore - 0.052, Y_KIT_TOP - 0.010, 0.520, 6, 2);
  // S2-C.33D / S2-C.48: Núcleo escuro e forro do teto (headliner) recuados -30 mm em Y e expandidos (u ∈ [0.038, 0.962], v ∈ [0.015, 0.982]) para vedação total contra splitRail e travessas!
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildBeveledPatch(
        10,
        6,
        (u, v) => {
          const rs = evalRoofSurface(THREE.MathUtils.lerp(0.038, 0.962, u), THREE.MathUtils.lerp(0.015, 0.982, v));
          return {
            pos: new THREE.Vector3(rs.pos.x, rs.pos.y - 0.030, rs.pos.z),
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
        5,
        (u, v) => {
          const rs = evalRoofSurface(THREE.MathUtils.lerp(0.038, 0.962, u), THREE.MathUtils.lerp(0.015, 0.982, v));
          return {
            pos: new THREE.Vector3(rs.pos.x, rs.pos.y - 0.030, rs.pos.z),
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
    const rTub = arch.archRadiusM + 0.004;
    const yMinWell = Y_KIT_BOTTOM + 0.015;
    const yMinWellInner = sillY; // S2-C.40: avental interno recuado fixado em 0.135 m no mundo (kit externo em Y_KIT_BOTTOM = 0.165 m!)
    const xOutWell = halfWDoor - 0.036; // S2-C.44: paramétrico (= 0.766 m, >= 2.7 cm dentro da chapa pintada -> ZERO vazamento preto nos arcos!)
    const xInWell = Math.min(arch.xWellInner, xOutWell - 0.26); // profundidade real ~34.5 cm >= 26 cm, com folga livre para ±28°!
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
  // 1. CAPÔ INDEPENDENTE (S3-V11A: 40×24 segs p/ curvatura Chinesinha + vincos longitudinais + micro-chanfro 40×2!)
  {
    const HOOD_U_SEGS = 40;
    const hoodGeo = buildBeveledPatch(HOOD_U_SEGS, 24, evalHoodSurface, {
      bevelRadius: 0.0018,
      returnDepth: 0.008,
      bevelEdges: { u0: false, u1: false, v0: false, v1: false },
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

    // S2-C.40/C.41/C.45: Micro-chanfro frontal do capô r = 1.8 cm (32×2 segs -> 0 T-junctions com hoodGeo + bow -17.0 mm sincronizado!)
    const nFrontFascia = new THREE.Vector3(0, Math.sin(FASCIA_TILT_RAD), -Math.cos(FASCIA_TILT_RAD)).normalize();
    const vFullNoseStart = (sHoodNoseStart - sHoodRearExt) / (sHoodFront - sHoodRearExt);
    paintParts.push(
      buildAnalyticMicroChamferStrip(
        HOOD_U_SEGS,
        2,
        (u, v) => {
          const x = THREE.MathUtils.lerp(-HOOD_HALF_W, HOOD_HALF_W, u);
          const yStart = yHoodDropStart + evalHoodCrownAt(x, vFullNoseStart);
          const yEnd = yHoodTip;
          const ang = v * (Math.PI * 0.5); // 0° (topo capô) -> 45° -> 90° (testa frontal)
          const s = sHoodNoseStart + Math.sin(ang) * R_CHAMFER_HOOD_FENDER;
          const y = yEnd + Math.cos(ang) * (yStart - yEnd);
          const vFullHere = THREE.MathUtils.lerp(vFullNoseStart, 1.0, Math.sin(ang));
          const zBowHere = evalHoodBowFactor(x) * THREE.MathUtils.lerp(0.018, 0.017, vFullHere);
          const nTop = evalHoodFenderTopNormal(x, sHoodNoseStart);
          const normal = nTop.clone().lerp(nFrontFascia, v).normalize();
          return { pos: new THREE.Vector3(x, y, sToZ(s) - zBowHere), normal };
        },
        [0, 0.70, -0.71]
      )
    );
  }

  // S2-C.33B: Fitas flutuantes pontilhadas do capô e base do para-brisa removidas integralmente (mantida emenda limpa da chapa/churrasqueira!)

  // S2-C.42 / S2-C.45: Churrasqueira preta fosca (#0d1015) estendida +20 mm sob o bow -18 mm da borda traseira do capô (yCowl = 0.781 m < 0.785 m -> vedação 100% estanque!)
  const yCowl = 0.781;
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.640, 0.640, yCowl - 0.018, yCowl, sToZ(sHoodRearExt + 0.020), sToZ(sCowl - 0.044), 0.003),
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

  // 2. TETO INDEPENDENTE (S3-V11A: 18×14 segs p/ coroamento composto suave + normais analíticas travadas)
  paintParts.push(
    lockAnalyticNormals(
      buildBeveledPatch(
        18,
        14,
        (u, v) => {
          const halfWAtV = evalRoofHalfWAtV(v);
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

  // Frisos de calha de teto S2-C.39: estritamente externos à longarina (+3.2..+8.4 mm fora de re.halfW -> 0 face oculta dentro do teto e 0 z-fighting sem polygonOffset!)
  const gutterProf: Pt2[] = [
    [0.000, -0.0042],
    [0.0044, -0.0042],
    [0.0052, -0.0012],
    [0.0038, 0.0024],
    [0.000, 0.0024],
  ];
  for (const side of [-1, 1] as const) {
    const gPts: THREE.Vector3[] = [];
    for (let k = 0; k <= 12; k++) {
      const s = THREE.MathUtils.lerp(sRoofFront - 0.024, sRoofRear + 0.008, k / 12);
      const re = evalRoofEdgeAtS(s);
      gPts.push(new THREE.Vector3(side * (re.halfW + 0.0040), re.yEdge - R_CHAMFER_ROOF - 0.0035, sToZ(s)));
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

  const antenna = new THREE.CylinderGeometry(0.0019, 0.0038, 0.31, 6);
  antenna.translate(0, 0.155, 0); // S2-C.47: haste 0.31 m ancorada dentro do cone sem fresta!
  antenna.rotateX(0.92);        // S2-C.47: inclinação traseira ~52.7° (0.92 rad) esportiva!
  antenna.translate(antRoofEval.pos.x, antRoofEval.pos.y + 0.007, antRoofEval.pos.z);
  saiaTrimParts.push(tagSaiaTrimPart(antenna, 0x101318, 'satin'));

  // S3-V11A: Moldura de arco de roda GTI (>= 28 segs: 32 segs circulares, alargada/chanfrada +14.5 mm proud sobre lataria, 0 degrau no kit lateral!)
  const addSweptWheelFlare = (zAxle: number, side: -1 | 1) => {
    const rArch = arch.archRadiusM; // 0.312 m (coroa 0.617 m)
    const trimWidth = 0.032;        // 3.2 cm radial (moldura larga GTI com chanfro de acabamento)
    const yBotFront = Y_KIT_BOTTOM;
    const yBotRear = Y_KIT_BOTTOM;
    const yMidFront = (yBotFront + 0.225) * 0.5;
    const yMidRear = (yBotRear + 0.225) * 0.5;
    const samples: Array<{ y: number; z: number; rY: number; rZ: number }> = [
      { y: yBotFront, z: zAxle - rArch, rY: 0, rZ: -1 },
      { y: yMidFront, z: zAxle - rArch, rY: 0, rZ: -1 },
      { y: 0.220, z: zAxle - rArch, rY: 0, rZ: -1 },
    ];
    const segs = 32;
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
      const moldBlend = smoothstep(Y_KIT_TOP - 0.015, Y_KIT_TOP + 0.065, st.y);
      const xPaintInner = evalSideX(sP, st.y);
      const xPaintOuter = evalSideX(arch.zMidWB - (st.z + st.rZ * trimWidth), Math.max(0.165, st.y + st.rY * trimWidth));
      const xPaint = Math.max(xPaintInner, xPaintOuter);
      // Alinhado em y <= Y_KIT_TOP a HALF_W_KIT (0 degrau nos para-choques/borrachão!) e +14.5 mm proud sobre a lataria acima de Y_KIT_TOP
      const xLowOut = HALF_W_KIT - (st.y < 0.253 ? 0.0045 : 0) - (st.y < 0.192 ? 0.018 * THREE.MathUtils.clamp((0.192 - st.y) / 0.027, 0, 1) : 0);
      const xHighOut = Math.min(HALF_W_KIT + 0.0035, xPaint + 0.0145);
      const xTargetOut = THREE.MathUtils.lerp(xLowOut, xHighOut, moldBlend);
      const xCenter = xTargetOut - 0.022;
      const relief = Math.max(0.08, smoothstep(0.165, 0.250, st.y));
      const lowerTuck = (1 - smoothstep(0.165, 0.210, st.y)) * 0.006;
      const rSpan = THREE.MathUtils.lerp(0.014, trimWidth, relief);
      const outPeakLow = 0.0220 - lowerTuck;
      const outPeakHigh = (xPaint + 0.0145) - xCenter;
      const outPeak = THREE.MathUtils.lerp(outPeakLow, outPeakHigh, moldBlend);
      const xShoulderLow = Math.max(0.0195 - lowerTuck, (xPaint + 0.0095) - xCenter);
      const xShoulderHigh = Math.max(0.0165, (xPaint + 0.0105) - xCenter);
      const xShoulderClear = THREE.MathUtils.lerp(xShoulderLow, xShoulderHigh, moldBlend);
      const outReturnEdgeLow = st.y > 0.230 ? Math.max(0.0155 - lowerTuck, (xPaint + 0.0042) - xCenter) : 0.0155 - lowerTuck;
      const outReturnEdgeHigh = Math.max(0.012, (xPaint + 0.0042) - xCenter);
      const outReturnEdge = THREE.MathUtils.lerp(outReturnEdgeLow, outReturnEdgeHigh, moldBlend);
      const outBackLow = THREE.MathUtils.lerp(0.010, -0.006, relief);
      const outBackHigh = (xPaint + 0.0030) - xCenter;
      const outBack = THREE.MathUtils.lerp(outBackLow, outBackHigh, moldBlend);
      const outInLow = THREE.MathUtils.lerp(0.002, -0.016, relief);
      const outInHigh = (xPaint + 0.0030) - xCenter;
      const outIn = THREE.MathUtils.lerp(outInLow, outInHigh, moldBlend);
      const profAtY: Pt2[] = [
        [-0.018, -0.004 * relief],
        [0.010 - lowerTuck, -0.002 * relief],
        [THREE.MathUtils.lerp(0.0220 - lowerTuck, 0.0220, relief), 0.008 * relief],
        [outPeak, rSpan * 0.42],
        [xShoulderClear, rSpan * 0.72],
        [outReturnEdge, rSpan * 0.94],
        [outBack, rSpan * 0.99],
        [outIn, THREE.MathUtils.lerp(rSpan * 0.88, 0.006 * relief, moldBlend)],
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
      const calX = side * (VISUAL_TRACK_FRONT_M * 0.5 + 0.004); // face externa +0.021 < +0.022 (1 mm atrás do dish BBS p/ pneu 0.200 m, sem vazar os raios!)
      const rCalMid = VISUAL_RIM_R_M * 0.685;       // S2-C.46: 0.13015 m (abraça rRotor = 0.1463 m com >= 7.6 mm livre dentro de meshOuterRing = 0.1596 m!)
      const calRadialHalf = VISUAL_RIM_R_M * 0.115; // S2-C.46: 0.02185 m (r = 0.1083..0.1520 m < 0.1596 m!)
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
          (VISUAL_RW_M - BODY_STANCE_LIFT_M) + sinA * r, // mantém pinça concêntrica ao disco fixo da roda (y_world = 0.305 m)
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
    topChamferDrop = 0,
    sKnots?: readonly number[]
  ) => {
    const uEff = sKnots ? sKnots.length - 1 : Math.max(uSegs, 36);
    const vEff = Math.max(vSegs, 18);
    const vSplit = 0.44;
    const basePanelY = zAxle === arch.zFrontAxle ? Y_KIT_TOP - 0.004 : yMoldingTop;
    const patch = buildBeveledPatch(
      uEff,
      vEff,
      (u, v) => {
        const s = sKnots
          ? sKnots[Math.min(uEff, Math.max(0, Math.round(u * uEff)))]
          : THREE.MathUtils.lerp(sStart, sEnd, u);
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
        bevelEdges: { u0: false, u1: false, v0: false, v1: topChamferDrop <= 0 },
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

  // S3-V11A: Vetores longitudinais exatos compartilhados com >= 28 segmentos angulares dedicados sobre os arcos de roda (32 segs no arco!)
  const archSpanZ = Math.sqrt(Math.max(0.04, arch.archRadiusM * arch.archRadiusM - Math.pow(Y_KIT_TOP - arch.archCenterY, 2)));
  const angArchMin = Math.acos(THREE.MathUtils.clamp((archSpanZ + 0.015) / arch.archRadiusM, 0, 0.98));
  const angArchMax = Math.PI - angArchMin;
  const fenderSKnots: number[] = [];
  const fPreSegs = 10, fArchSegs = 32, fPostSegs = 4;
  const sFArchFront = sFrontAxle + Math.cos(angArchMin) * arch.archRadiusM;
  const sFArchRear = sFrontAxle + Math.cos(angArchMax) * arch.archRadiusM;
  for (let i = 0; i <= fPreSegs; i++) {
    fenderSKnots.push(THREE.MathUtils.lerp(sFenderOpticCut, sFArchFront, i / fPreSegs));
  }
  for (let i = 1; i <= fArchSegs; i++) {
    const ang = THREE.MathUtils.lerp(angArchMin, angArchMax, i / fArchSegs);
    fenderSKnots.push(sFrontAxle + Math.cos(ang) * arch.archRadiusM);
  }
  for (let i = 1; i <= fPostSegs; i++) {
    fenderSKnots.push(THREE.MathUtils.lerp(sFArchRear, sFenderRear, i / fPostSegs));
  }
  const FENDER_U_SEGS = fenderSKnots.length - 1; // 46 segs (32 >= 28 no arco dianteiro!)
  const fenderTopSKnots: number[] = [...fenderSKnots]; // S2-C.38: termina exatamente em sFenderRear

  const QUARTER_C_START_S = sRearPanel + 0.310; // S2-C.49: -1.518 m (Coluna C 100% preservada!)
  const QUARTER_C_SMOOTH_LO = QUARTER_C_START_S - 0.040; // -1.558 m
  const QUARTER_C_SMOOTH_HI = QUARTER_C_START_S + 0.010; // -1.508 m
  const qPreSegs = 8, qArchSegs = 32, qPostSegs = 2;
  const QUARTER_WIN_SEGS = qPreSegs + qArchSegs + qPostSegs; // 42 segs (32 >= 28 no arco traseiro!)
  const QUARTER_C_MAIN_SEGS = 8;
  const QUARTER_C_OPTIC_SEGS = 4;
  const QUARTER_C_START_IDX = QUARTER_WIN_SEGS;
  const QUARTER_OPTIC_IDX = QUARTER_WIN_SEGS + QUARTER_C_MAIN_SEGS; // 50
  const quarterSKnots: number[] = [];
  const sRArchFront = sRearAxle + Math.cos(angArchMin) * arch.archRadiusM;
  const sRArchRear = sRearAxle + Math.cos(angArchMax) * arch.archRadiusM;
  for (let i = 0; i <= qPreSegs; i++) {
    quarterSKnots.push(THREE.MathUtils.lerp(sQuarterStart, sRArchFront, i / qPreSegs));
  }
  for (let i = 1; i <= qArchSegs; i++) {
    const ang = THREE.MathUtils.lerp(angArchMin, angArchMax, i / qArchSegs);
    quarterSKnots.push(sRearAxle + Math.cos(ang) * arch.archRadiusM);
  }
  for (let i = 1; i <= qPostSegs; i++) {
    quarterSKnots.push(THREE.MathUtils.lerp(sRArchRear, QUARTER_C_START_S, i / qPostSegs));
  }
  for (let i = 1; i <= QUARTER_C_MAIN_SEGS; i++) {
    quarterSKnots.push(THREE.MathUtils.lerp(QUARTER_C_START_S, sRearOpticCut, i / QUARTER_C_MAIN_SEGS));
  }
  for (let i = 1; i <= QUARTER_C_OPTIC_SEGS; i++) {
    quarterSKnots.push(THREE.MathUtils.lerp(sRearOpticCut, sRearPanel + R_CHAMFER_REAR, i / QUARTER_C_OPTIC_SEGS));
  }
  const quarterMainSKnots = quarterSKnots.slice(0, QUARTER_OPTIC_IDX + 1);
  const quarterOpticSKnots = quarterSKnots.slice(QUARTER_OPTIC_IDX);

  // S2-C.39: Interpolação esférica uniforme de normais + 10 passos no micro-chanfro do ombro (<= 13° mesmo após recomputação de normais na borda aberta -> zero aliasing especular sub-pixel sem AA!)
  const SHOULDER_V_SEGS = 10;
  const slerpNormal = (n0: THREE.Vector3, n1: THREE.Vector3, t: number): THREE.Vector3 => {
    const dot = THREE.MathUtils.clamp(n0.dot(n1), -1, 1);
    const omega = Math.acos(dot);
    if (omega < 1e-4) return n0.clone().lerp(n1, t).normalize();
    const sinO = Math.sin(omega);
    const w0 = Math.sin((1 - t) * omega) / sinO;
    const w1 = Math.sin(t * omega) / sinO;
    return new THREE.Vector3(
      n0.x * w0 + n1.x * w1,
      n0.y * w0 + n1.y * w1,
      n0.z * w0 + n1.z * w1
    ).normalize();
  };
  // S2-C.41/C.42: vSegs = 18 idêntico em para-lama, porta e lateral traseira (mesmo vSplit=0.44, ySplit=0.652) + nós exatos j = 9..18 acima da lanterna (9 segs -> 0 T-junctions e recobrimento limpo sob yTailTop=0.675!)
  const SIDE_PANEL_V_SEGS = 18;
  const UPPER_ARCH_V_START = 9;
  const UPPER_ARCH_V_SEGS = SIDE_PANEL_V_SEGS - UPPER_ARCH_V_START; // 9 segs
  const evalUpperArchPatchY = (yTop: number, stepIdx: number): number => {
    const vOrig = (UPPER_ARCH_V_START + stepIdx) / SIDE_PANEL_V_SEGS;
    return THREE.MathUtils.lerp(0.652, yTop, (vOrig - 0.44) / 0.56);
  };

  // 3. LATERAIS: PARA-LAMAS, PORTAS, MAÇANETAS, RETROVISORES, TAMPA DE COMBUSTÍVEL, SAIA "SAIA E BLUSA"
  for (const side of [-1, 1] as const) {
    // Para-lama dianteiro principal (S2-C.41: fenderSKnots 36 segs × vSegs=18 -> solda 0.000 mm com chanfro e porta!)
    addFenderPatchOverArch(sFenderOpticCut, sFenderRear, arch.zFrontAxle, side, FENDER_U_SEGS, SIDE_PANEL_V_SEGS, R_FENDER_EDGE_BEVEL, fenderSKnots);
    // S2-C.39: Sobrancelha curva compacta (4.5 mm) acima do pisca âmbar com vSegs = 2 (evita colapso sub-0.1mm em u=0 -> 0 arestas não-manifold!)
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
          const yTop = Math.max(yHoodTip, evalHoodTopY(sCurve));
          const yBot = Y_FASCIA_OPTIC_TOP - 0.001;
          const rDropU = yTop - yBot;
          const xEndBot = evalSideX(Math.min(sFenderOpticCut, sCurve), yBot);
          const xEndTop = evalSideX(Math.min(sFenderOpticCut, sCurve), yTop) - R_FENDER_EDGE_BEVEL * sinA;
          const xStart = HOOD_HALF_W;
          const xBot = xStart + (xEndBot - xStart) * sinA;
          const xTop = xStart + (Math.max(FENDER_INNER_X + 0.002, xEndTop) - xStart) * sinA;
          const arcA = v * (Math.PI * 0.5); // 0 = base (topo do pisca), 1 = topo (encontro com fenderTopCorner)
          const y = yBot + Math.sin(arcA) * Math.max(0.002, rDropU);
          const x = side * (xTop + Math.cos(arcA) * (xBot - xTop));
          const nSide = evalBodySideNormal(Math.min(sFenderOpticCut, sCurve), yBot, side);
          const nLow = new THREE.Vector3(
            side * sinA * Math.abs(nSide.x),
            THREE.MathUtils.lerp(nFrontEyebrow.y, nSide.y, sinA),
            -cosA * Math.abs(nFrontEyebrow.z) + sinA * nSide.z
          ).normalize();
          const nTop = evalHoodFenderTopNormal(x, sCurve);
          const normal = slerpNormal(nLow, nTop, v);
          return { pos: new THREE.Vector3(x, y, zCurve), normal };
        },
        [side * 0.68, 0.42, -0.60]
      )
    );
    // S2-C.33E / S2-C.40: Batente escuro atrás do pisca recuado -2.0 cm extra em s e -1.6 cm extra em |x|
    const xCutF = evalSideX(sFenderOpticCut, (Y_FASCIA_OPTIC_BOT + Y_FASCIA_OPTIC_TOP) * 0.5);
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xCutF - 0.072), side * (xCutF - 0.052)),
          Math.max(side * (xCutF - 0.072), side * (xCutF - 0.052)),
          Y_FASCIA_OPTIC_BOT + 0.021,
          Y_FASCIA_OPTIC_TOP - 0.023,
          sToZ(sFenderOpticCut) + 0.044,
          sToZ(sFenderOpticCut) + 0.056,
          0.001
        ),
        coreDarkHex,
        'interior'
      )
    );
    // S2-C.37B: Faixa superior do para-lama usando fenderTopSKnots (37 segs compartilhando 100% dos 37 vértices de fenderSKnots com o chanfro!)
    const fenderTopMain = lockAnalyticNormals(
      buildBeveledPatch(
        fenderTopSKnots.length - 1,
        2,
        (u, v) => {
          const idxU = Math.min(fenderTopSKnots.length - 1, Math.max(0, Math.round(u * (fenderTopSKnots.length - 1))));
          const s = fenderTopSKnots[idxU];
          const yHoodEdge = s > sHoodRear ? evalHoodTopY(s) : evalBeltY(s);
          const xOuter = evalSideX(s, yHoodEdge) - R_FENDER_EDGE_BEVEL;
          const xInner = FENDER_INNER_X; // S2-C.38: alinhado 0.000 mm a HOOD_HALF_W (zero sobreposição de 10 mm sobre o capô!)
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

    // S2-C.39: Chanfro suave r = 8.0 mm com SHOULDER_V_SEGS = 7 + slerpNormal (<= 12.2°/passo, solda 0.000 mm com lateral do para-lama, porta e fenderTopMain!)
    paintParts.push(
      buildAnalyticMicroChamferStrip(
        FENDER_U_SEGS,
        SHOULDER_V_SEGS,
        (u, v) => {
          const idxU = Math.min(FENDER_U_SEGS, Math.max(0, Math.round(u * FENDER_U_SEGS)));
          const s = fenderSKnots[idxU];
          const yTop = s > sHoodRear ? evalHoodTopY(s) : evalBeltY(s);
          const yBot = yTop - R_FENDER_EDGE_BEVEL;
          const xTop = evalSideX(s, yTop) - R_FENDER_EDGE_BEVEL;
          const xBot = evalSideX(s, yBot);
          const ang = v * (Math.PI * 0.5); // 0° = topo (fenderTopMain) -> 90° = lateral tensa
          const x = side * (xTop + Math.sin(ang) * (xBot - xTop));
          const y = yBot + Math.cos(ang) * R_FENDER_EDGE_BEVEL;
          const nTop = evalHoodFenderTopNormal(side * xTop, Math.max(sCowl, s));
          const nSide = evalBodySideNormal(s, yBot, side);
          const normal = slerpNormal(nTop, nSide, v);
          return { pos: new THREE.Vector3(x, y, sToZ(s)), normal };
        },
        [side * 0.72, 0.69, 0]
      )
    );

    // S2-C.33C: Quina frontal externa do para-lama alinhada ao bordo interno do chanfro r = 8.0 mm (0.0 mm degrau!)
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
          const yHoodEdge = Math.max(yHoodTip, evalHoodTopY(sCurve));
          const xInner = FENDER_INNER_X;
          const xOuterFull = evalSideX(Math.min(sFenderOpticCut, sCurve), yHoodEdge) - R_FENDER_EDGE_BEVEL * sinA;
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

    // S2-C.37B / S2-C.41: Porta 100% soldada (0.000 mm!) em sDoorFront (para-lama) e sDoorRear (lateral traseira):
    // mesma distribuição vertical SIDE_PANEL_V_SEGS = 18 / vSplit = 0.44 / ySplit = 0.652 + micro-chanfro superior contínuo!
    const doorVSplit = 0.44;
    const DOOR_U_SEGS = 22;
    paintParts.push(
      lockAnalyticNormals(
        buildBeveledPatch(
          DOOR_U_SEGS,
          SIDE_PANEL_V_SEGS,
          (u, v) => {
            const s = THREE.MathUtils.lerp(sDoorFront, sDoorRear, u);
            const rTop = THREE.MathUtils.lerp(R_FENDER_EDGE_BEVEL, R_CHAMFER_REAR, u);
            const yTop = evalBeltY(s) - rTop;
            const yBot = yMoldingTop;
            const ySplit = Math.min(yTop - 0.032, Math.max(yBot + 0.008, 0.652));
            const y = v <= doorVSplit
              ? THREE.MathUtils.lerp(yBot, ySplit, v / doorVSplit)
              : THREE.MathUtils.lerp(ySplit, yTop, (v - doorVSplit) / (1 - doorVSplit));
            return evalBodySideSurface(s, y, side);
          },
          {
            bevelRadius: 0.0015,
            returnDepth: 0.007,
            bevelEdges: { u0: false, u1: false, v0: false, v1: false },
            outwardRef: [side, 0, 0],
          }
        ),
        (_px, py, pz) => evalBodySideNormal(arch.zMidWB - pz, py, side),
        0.45
      )
    );
    paintParts.push(
      buildAnalyticMicroChamferStrip(
        DOOR_U_SEGS,
        SHOULDER_V_SEGS,
        (u, v) => {
          const s = THREE.MathUtils.lerp(sDoorFront, sDoorRear, u);
          const yBelt = evalBeltY(s);
          const rTop = THREE.MathUtils.lerp(R_FENDER_EDGE_BEVEL, R_CHAMFER_REAR, u);
          const yBot = yBelt - rTop;
          const xBot = evalSideX(s, yBot);
          const xInsetTop = THREE.MathUtils.lerp(R_FENDER_EDGE_BEVEL, R_CHAMFER_REAR, u);
          const xTop = evalSideX(s, yBelt) - xInsetTop;
          const ang = v * (Math.PI * 0.5);
          const x = side * (xTop + Math.cos(ang) * (xBot - xTop));
          const y = yBot + Math.sin(ang) * rTop;
          const nSide = evalBodySideNormal(s, yBot, side);
          const nTop = new THREE.Vector3(side * 0.36, 0.933, 0).normalize();
          const normal = slerpNormal(nSide, nTop, v);
          return { pos: new THREE.Vector3(x, y, sToZ(s)), normal };
        },
        [side * 0.72, 0.69, 0]
      )
    );

    // S3-V11C: Maçaneta 3D destacada (+3.5 mm proud adicional + cavidade recuada 'deadMatte' 0x050608 + pedestais dianteiro/traseiro + cilindro da fechadura sincronizado!)
    const sDoorHandle = sDoorRear + 0.130; // borda traseira da maçaneta = -0.320 - 0.075 = -0.395 m -> -0.395 - (-0.450) = 0.055 m exatos!
    const xDoorS = Math.max(
      evalSideX(sDoorHandle, 0.682),
      evalSideX(sDoorHandle, 0.705),
      evalSideX(sDoorHandle, 0.724)
    );
    // Cavidade de sombra escura ('deadMatte') atrás da alça de puxar para leitura de profundidade 3D real
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xDoorS + 0.0020), side * (xDoorS + 0.0072)),
          Math.max(side * (xDoorS + 0.0020), side * (xDoorS + 0.0072)),
          0.685,
          0.721,
          sToZ(sDoorHandle + 0.052),
          sToZ(sDoorHandle - 0.044),
          0.0018
        ),
        0x050608,
        'deadMatte'
      )
    );
    // Placa-base perimetral da maçaneta + pedestais de ancoragem dianteiro e traseiro
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xDoorS + 0.0040), side * (xDoorS + 0.0110)),
          Math.max(side * (xDoorS + 0.0040), side * (xDoorS + 0.0110)),
          0.681,
          0.725,
          sToZ(sDoorHandle + 0.072),
          sToZ(sDoorHandle - 0.072),
          0.0025
        ),
        coreDarkHex,
        'matte'
      ),
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xDoorS + 0.0095), side * (xDoorS + 0.0185)),
          Math.max(side * (xDoorS + 0.0095), side * (xDoorS + 0.0185)),
          0.689,
          0.717,
          sToZ(sDoorHandle + 0.074),
          sToZ(sDoorHandle + 0.048),
          0.0022
        ),
        beltMoldingHex,
        'satin'
      ),
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xDoorS + 0.0095), side * (xDoorS + 0.0185)),
          Math.max(side * (xDoorS + 0.0095), side * (xDoorS + 0.0185)),
          0.689,
          0.717,
          sToZ(sDoorHandle - 0.040),
          sToZ(sDoorHandle - 0.074),
          0.0022
        ),
        beltMoldingHex,
        'satin'
      )
    );
    // Barra puxadora externa destacada (+3.5 mm vs baseline: xDoorS + 0.0145..0.0245 m)
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xDoorS + 0.0145), side * (xDoorS + 0.0245)),
          Math.max(side * (xDoorS + 0.0145), side * (xDoorS + 0.0245)),
          0.689,
          0.717,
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
    doorLockCyl.translate(side * (xDoorS + 0.0245), 0.703, zLockD);
    frontOpticsParts.push(setGeometryUvRect(doorLockCyl, 0.26, 0.26, 0.49, 0.49));
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xDoorS + 0.0255), side * (xDoorS + 0.0285)),
          Math.max(side * (xDoorS + 0.0255), side * (xDoorS + 0.0285)),
          0.697,
          0.709,
          zLockD - 0.0014,
          zLockD + 0.0014,
          0.0004
        ),
        coreDarkHex,
        'matte'
      )
    );

    // S2-C.34: Removidas as 2 fitas verticais pretas flutuantes sobre a chapa pintada das portas (evita flicker/sub-pixel ao girar).
    // O corte vertical da porta permanece apenas dentro da face plana do borrachão (3.8 mm em preto fosco deadMatte).

    // S2-C.33: RETROVISOR GTI 1993 — Base triangular preta fosca (0x0e1014) + haste curta (0.022 m) + carcaça chanfrada (0.085 x 0.135 x 0.072 m, r=8 mm, 0x14171d) + espelho refletivo (0xb8c4d0, metal 0.90, rough 0.10)
    const yMirBelt = evalBeltY(sCowl - 0.090) + 0.005;
    const yMirApex = yMirBelt + 0.102;
    const evalMirFrontS = (y: number): number => {
      const uA = THREE.MathUtils.clamp((y - evalHoodTopY(sCowl)) / ((yRoofEdge - 0.040) - evalHoodTopY(sCowl)), 0, 1);
      return THREE.MathUtils.lerp(sCowl - 0.030, sRoofFront - 0.028, uA);
    };
    const sMirFrontBase = evalMirFrontS(yMirBelt);
    const sMirRear = sMirFrontBase - 0.112;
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
      { bevelRadius: 0.002, returnDepth: 0.024, bevelEdges: { u0: true, u1: false, v0: false, v1: true }, outwardRef: [side, 0.25, 0] }
    );
    saiaTrimParts.push(tagSaiaTrimPart(triOutPatch, 0x0e1014, 'taillightFrame'));

    // Haste preta acetinada estendida 0.037 m para fora em |x| subindo suave p/ encontrar o centro da carcaça elevada (+15 mm)
    const mirNeckOrigin = evalMirTriPt(0.54, 0.42, -0.002);
    const mirNeckEnd = new THREE.Vector3(
      mirNeckOrigin.x + side * 0.037,
      mirNeckOrigin.y + 0.015,
      mirNeckOrigin.z + 0.008
    );
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildSweptStrip(
          [mirNeckOrigin, mirNeckEnd],
          [[-0.015, -0.014], [0.015, -0.014], [0.013, 0.014], [-0.013, 0.014]],
          { upHint: [0, 1, 0], capEnds: true }
        ),
        0x14171d,
        'blackMask'
      )
    );

    // S2-C.47: Carcaça Gol Quadrado legível de frente e de trás: largura = 0.115 m (|x|_tip ~0.920 m, W_total ~1.840 m), comprimento = 0.095 m, altura = 0.100 -> 0.088 m, r = 10 mm, 0x262d38 ('satin')!
    const mirRows: Pt3[][] = [];
    const mirSegs = 6;
    const mirSpan = 0.115;
    const mirLength = 0.095;
    const sweepTotal = mirSpan * Math.tan(THREE.MathUtils.degToRad(14));
    const xHousingStart = Math.abs(mirNeckEnd.x); // livre da Coluna A e da porta!
    const yHousingCenter = mirNeckEnd.y + 0.006;  // ~0.855 m (+15 mm vs S2-C.46)
    const zHousingCenter = mirNeckEnd.z + 0.005;
    for (let k = 0; k <= mirSegs; k++) {
      const t = k / mirSegs;
      const mx = side * (xHousingStart + t * mirSpan);
      const hHalf = THREE.MathUtils.lerp(0.050, 0.044, t); // 100 mm na raiz -> 88 mm na ponta!
      const ch = 0.010 * THREE.MathUtils.lerp(1.0, 0.85, t); // chanfro r = 10 mm p/ highlight nas bordas!
      const yMid = yHousingCenter + t * 0.003;
      const zSweep = t * sweepTotal;
      const zLead = zHousingCenter - mirLength * 0.54 + zSweep;
      const zTrail = zHousingCenter + mirLength * 0.46 + zSweep * 0.78;
      mirRows.push([
        [mx, yMid - hHalf, zTrail],
        [mx, yMid - hHalf, zLead + ch * 1.4],
        [mx, yMid - hHalf + ch, zLead + ch * 0.4],
        [mx, yMid - hHalf * 0.35, zLead],
        [mx, yMid + hHalf * 0.35, zLead],
        [mx, yMid + hHalf - ch, zLead + ch * 0.4],
        [mx, yMid + hHalf, zLead + ch * 1.4],
        [mx, yMid + hHalf, zTrail],
      ]);
    }
    saiaTrimParts.push(tagSaiaTrimPart(buildClosedTubeFromRings(mirRows, true), 0x262d38, 'satin'));

    // Face traseira recuada em espelho refletivo (color: #b8c4d0, metalness: 0.90, roughness: 0.10 -> frontOpticsParts slot 5b!)
    // Acompanha exatamente o enflechamento traseiro zTrail(t) da carcaça S2-C.47 (recuo 7 mm da borda, +1.8 mm proud de zTrail)
    const evalMirGlassEnd = (tEnd: number) => {
      const mx = side * (xHousingStart + tEnd * mirSpan);
      const yMid = yHousingCenter + tEnd * 0.003 + 0.001;
      const hHalfGlass = THREE.MathUtils.lerp(0.050, 0.044, tEnd) - 0.007;
      const zGlass = zHousingCenter + mirLength * 0.46 + tEnd * sweepTotal * 0.78 + 0.0018;
      return { x: mx, y: yMid, h: hHalfGlass, z: zGlass };
    };
    const mIn = evalMirGlassEnd(0.07);
    const mOut = evalMirGlassEnd(0.93);
    const mLeft = mIn.x <= mOut.x ? mIn : mOut;
    const mRight = mIn.x <= mOut.x ? mOut : mIn;
    const mirrorGlassGeo = new THREE.BufferGeometry();
    mirrorGlassGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([
          mLeft.x, mLeft.y - mLeft.h, mLeft.z,
          mRight.x, mRight.y - mRight.h, mRight.z,
          mRight.x, mRight.y + mRight.h, mRight.z,
          mLeft.x, mLeft.y + mLeft.h, mLeft.z,
        ]),
        3
      )
    );
    const mNormal = new THREE.Vector3(
      mLeft.z - mRight.z,
      0,
      mRight.x - mLeft.x
    ).normalize();
    mirrorGlassGeo.setAttribute(
      'normal',
      new THREE.BufferAttribute(
        new Float32Array([
          mNormal.x, mNormal.y, mNormal.z,
          mNormal.x, mNormal.y, mNormal.z,
          mNormal.x, mNormal.y, mNormal.z,
          mNormal.x, mNormal.y, mNormal.z,
        ]),
        3
      )
    );
    mirrorGlassGeo.setAttribute(
      'uv',
      new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2)
    );
    mirrorGlassGeo.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1));
    mirrorGlassGeo.computeBoundingBox();
    mirrorGlassGeo.computeBoundingSphere();
    frontOpticsParts.push(setGeometryUvRect(mirrorGlassGeo, 0.52, 0.508, 0.98, 0.550));

    // Lateral traseira principal (S2-C.41: quarterMainSKnots 34 segs × SIDE_PANEL_V_SEGS=18 -> solda 0.000 mm com porta, ombro e Coluna C!)
    addFenderPatchOverArch(sQuarterStart, sRearOpticCut, arch.zRearAxle, side, QUARTER_OPTIC_IDX, SIDE_PANEL_V_SEGS, R_CHAMFER_REAR, quarterMainSKnots);
    // Aba inferior traseira sob a lanterna envolvente (S2-C.42: 3 segs alinhados exatamente aos nós j = 0..3 de SIDE_PANEL_V_SEGS=18 -> 0 T-junctions e 0 frestas em z=1.7595!)
    paintParts.push(
      lockAnalyticNormals(
        buildBeveledPatch(
          4,
          3,
          (u, v) => {
            const s = THREE.MathUtils.lerp(sRearOpticCut, sRearPanel + R_CHAMFER_REAR, u);
            const jStep = Math.min(3, Math.max(0, Math.round(v * 3)));
            const y = THREE.MathUtils.lerp(yMoldingTop, 0.652, (jStep / SIDE_PANEL_V_SEGS) / 0.44);
            return evalSideSurface(s, y, side);
          },
          {
            bevelRadius: 0.002,
            returnDepth: 0.010,
            bevelEdges: { u0: false, u1: false, v0: false, v1: false },
            outwardRef: [side, 0, 0],
          }
        ),
        (_px, py, pz) => evalBodySideNormal(arch.zMidWB - pz, py, side),
        0.45
      )
    );
    // Aba superior traseira acima da lanterna envolvente (S2-C.41: UPPER_ARCH_V_SEGS=8 com os mesmos nós j=10..18 -> 0 T-junctions em z=1.7595!)
    paintParts.push(
      lockAnalyticNormals(
        buildBeveledPatch(
          QUARTER_C_OPTIC_SEGS,
          UPPER_ARCH_V_SEGS,
          (u, v) => {
            const idxU = Math.min(QUARTER_C_OPTIC_SEGS, Math.max(0, Math.round(u * QUARTER_C_OPTIC_SEGS)));
            const s = quarterOpticSKnots[idxU];
            const stepV = Math.min(UPPER_ARCH_V_SEGS, Math.max(0, Math.round(v * UPPER_ARCH_V_SEGS)));
            const y = evalUpperArchPatchY(evalBeltY(s) - R_CHAMFER_REAR, stepV);
            return evalSideSurface(s, y, side);
          },
          {
            bevelRadius: 0.002,
            returnDepth: 0.010,
            bevelEdges: { u0: false, u1: false, v0: false, v1: false },
            outwardRef: [side, 0, 0],
          }
        ),
        (_px, py, pz) => evalBodySideNormal(arch.zMidWB - pz, py, side),
        0.45
      )
    );
    // S2-C.39: Micro-chanfro estampado r = 1.8 cm com SHOULDER_V_SEGS = 7 + slerpNormal (<= 10.5°/passo, solda 0.000 mm à porta, aba da lanterna, Coluna C e octante!)
    const quarterTotalSegs = quarterSKnots.length - 1;
    paintParts.push(
      buildAnalyticMicroChamferStrip(
        quarterTotalSegs,
        SHOULDER_V_SEGS,
        (u, v) => {
          const idxU = Math.min(quarterTotalSegs, Math.max(0, Math.round(u * quarterTotalSegs)));
          const s = quarterSKnots[idxU];
          const yBelt = evalBeltY(s);
          const yBot = yBelt - R_CHAMFER_REAR;
          const xBot = evalSideX(s, yBot);
          // Sob o vidro lateral traseiro (s > QUARTER_C_START_S): degrau total 1.8 cm; sob Coluna C (s <= QUARTER_C_SMOOTH_LO): 1.0 cm soldado 0.000 mm à base da Coluna C!
          const tC = 1.0 - smoothstep(QUARTER_C_SMOOTH_LO, QUARTER_C_SMOOTH_HI, s);
          const xInsetTop = THREE.MathUtils.lerp(R_CHAMFER_REAR, 0.010, tC);
          const xTop = evalSideX(s, yBelt) - xInsetTop;
          const ang = v * (Math.PI * 0.5); // 0° = lateral vertical (yBelt - 1.8cm) -> 90° = crista superior (yBelt)
          const x = side * (xTop + Math.cos(ang) * (xBot - xTop));
          const y = yBot + Math.sin(ang) * R_CHAMFER_REAR;
          const nSide = evalBodySideNormal(s, yBot, side);
          const nTopWin = new THREE.Vector3(side * 0.36, 0.933, 0).normalize();
          const nTopColC = new THREE.Vector3(side * 0.56, 0.83, 0).normalize();
          const nTop = nTopWin.lerp(nTopColC, tC).normalize();
          const normal = slerpNormal(nSide, nTop, v);
          return { pos: new THREE.Vector3(x, y, sToZ(s)), normal };
        },
        [side * 0.72, 0.69, 0]
      )
    );
    // S2-C.39: Batente escuro atrás da lanterna recuado >= 36 mm (-0.036..-0.052 m) em relação à lateral traseira (zero vazamento < 28 mm atrás de cad_paintBody!)
    const xCutR = evalSideX(sRearOpticCut, 0.612);
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xCutR - 0.052), side * (xCutR - 0.036)),
          Math.max(side * (xCutR - 0.052), side * (xCutR - 0.036)),
          0.516,
          0.668,
          sToZ(sRearOpticCut) + 0.008,
          sToZ(sRearOpticCut) + 0.016,
          0.001
        ),
        coreDarkHex,
        'matte'
      )
    );

    // S2-C.34: Tampa de combustível estritamente na cor da carroceria (paintParts) — removido o anel preto flutuante 2.5 mm!
    if (side === rightSign) {
      const sFuel = sRearAxle - 0.16;
      const yFuel = 0.725;
      const fuelSurf = evalSideSurface(sFuel, yFuel, rightSign);
      const nFuel = fuelSurf.normal.clone();
      const pFuel0 = fuelSurf.pos.clone();
      const qFuel = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), nFuel);

      // Portinhola circular 100% na cor da carroceria (paintParts)
      const fuelFlapGeo = new THREE.CylinderGeometry(0.0405, 0.0405, 0.0022, 28);
      fuelFlapGeo.applyQuaternion(qFuel);
      fuelFlapGeo.translate(pFuel0.x + nFuel.x * 0.0019, pFuel0.y + nFuel.y * 0.0019, pFuel0.z + nFuel.z * 0.0019);
      paintParts.push(fuelFlapGeo);
    }

    // S2-C.33C: Saia lateral limpa e coesa com os para-choques em Y_KIT_BOTTOM = 0.165 m e Y_KIT_TOP = 0.435 m (100% simétrica):
    //   1) Borrachão superior (0.435 -> 0.253 m): face externa vertical lisa (|x| = 0.862 m, |ny| <= 0.04), SEM canaleta recuada!
    //   2) Transição suave em 0.253 m (-3.5 mm sobre chanfro de 5 mm) + saia inferior vertical (|x| = 0.8585 m) com under-tuck APENAS nos últimos 15 mm (0.180 -> 0.165 m)
    //   3) Filete vermelho maciço contínuo (11 mm × +4.5 mm proud, zero canaleta serrilhada) + badge GT 2.0 bold (0.115 × 0.026 m)
    const sSkirtF = sFrontAxle - arch.archRadiusM;
    const sSkirtR = sRearAxle + arch.archRadiusM;
    const orientSide = (arr: THREE.Vector3[]) => (side > 0 ? arr.reverse() : arr);

    // S3-V11C: Kit lateral GTI 3D com CANELADO HORIZONTAL REAL (4 frisos salientes + 3 sulcos chanfrados -3.0 mm, ângulo 39.8° < 42° sem aliasing!)
    const yUpperChannelTopRel = (Y_PINSTRIPE + 0.0052) - Y_KIT_TOP; // -0.0098 m (y = 0.4252 m)
    const yLowerTopRel = (Y_PINSTRIPE - 0.0052) - Y_KIT_TOP;        // -0.0202 m (y = 0.4148 m, base do canal do filete vermelho!)
    const yLowerBotRel = Y_SKIRT_DIV - Y_KIT_TOP;                   // -0.1820 m (y = 0.2530 m)
    const canDepth = -0.0030; // -3.0 mm profundidade real dos 3 sulcos do borrachão canelado
    const canChamfer = 0.0036; // 3.6 mm chanfro (atan2(3.0, 3.6) = 39.8° < 42° -> zero faiscamento especular!)
    const canFlat = 0.0050;    // 5.0 mm fundo plano de cada sulco (altura total sulco = 12.2 mm)
    const g1Top = 0.3600 - Y_KIT_TOP; // Friso 1 (0.4113..0.3600) acomoda badge GT 2.0 (0.362..0.388) 100% plano!
    const g2Top = 0.3260 - Y_KIT_TOP; // Friso 2 (0.3478..0.3260, H = 21.8 mm)
    const g3Top = 0.2920 - Y_KIT_TOP; // Friso 3 (0.3138..0.2920, H = 21.8 mm) + Friso 4 (0.2798..0.2575, H = 22.3 mm)
    const borrachaoLowerProf: Pt2[] = [
      [-0.0320, yLowerTopRel],                             // y = 0.4148 (fundo do canal contínuo do filete)
      [-0.0035, yLowerTopRel],                             // y = 0.4148 (degrau inferior do canal)
      [0.0000, yLowerTopRel - 0.0035],                     // y = 0.4113 (topo Friso 1 em |x| = HALF_W_KIT)
      [0.0000, g1Top],                                     // y = 0.3600 (base Friso 1)
      [canDepth, g1Top - canChamfer],                      // Sulco 1 (-3.0 mm)
      [canDepth, g1Top - canChamfer - canFlat],
      [0.0000, g1Top - canChamfer * 2 - canFlat],          // y = 0.3478 (topo Friso 2)
      [0.0000, g2Top],                                     // y = 0.3260 (base Friso 2)
      [canDepth, g2Top - canChamfer],                      // Sulco 2 (-3.0 mm)
      [canDepth, g2Top - canChamfer - canFlat],
      [0.0000, g2Top - canChamfer * 2 - canFlat],          // y = 0.3138 (topo Friso 3)
      [0.0000, g3Top],                                     // y = 0.2920 (base Friso 3)
      [canDepth, g3Top - canChamfer],                      // Sulco 3 (-3.0 mm)
      [canDepth, g3Top - canChamfer - canFlat],
      [0.0000, g3Top - canChamfer * 2 - canFlat],          // y = 0.2798 (topo Friso 4)
      [0.0000, yLowerBotRel + 0.0045],                     // y = 0.2575 (base Friso 4)
      [-0.0045, yLowerBotRel],                             // y = 0.2530 (chanfro 45° 4.5 mm soldado 0.0 mm à saia inferior!)
      [-0.0320, yLowerBotRel],                             // y = 0.2530
    ];
    const borrachaoUpperTrimProf: Pt2[] = [
      [-0.0320, 0.0000],                   // y = 0.4350 (embutido sob a porta)
      [-0.0102, 0.0000],                   // y = 0.4350 (ombro interno +14.5 mm proud sobre lataria)
      [-0.0004, yUpperChannelTopRel],      // y = 0.4252 (chanfro REAL 45° em Y_KIT_TOP = 0.435 m!)
      [-0.0035, yUpperChannelTopRel],      // y = 0.4252 (degrau superior do canal contínuo do filete!)
      [-0.0035, yLowerTopRel],             // y = 0.4148 (fundo recuado -3.5 mm do canal do filete vermelho)
      [-0.0320, yLowerTopRel],             // y = 0.4148
    ];
    // Vedação escura 'deadMatte' (0x06070a) no vão de 3.8 mm recuada sob os 3 sulcos do canelado (zero clipping!)
    const doorCutFillerProf: Pt2[] = [
      [-0.0320, -0.0005],
      [-0.0108, -0.0005],
      [-0.0028, yUpperChannelTopRel],
      [-0.0042, yLowerTopRel],
      [-0.0034, yLowerTopRel - 0.0035],
      [-0.0034, yLowerBotRel + 0.0045],
      [-0.0055, yLowerBotRel],
      [-0.0055, Y_KIT_BOTTOM + 0.019 - Y_KIT_TOP],
      [-0.0085, Y_KIT_BOTTOM + 0.015 - Y_KIT_TOP],
      [-0.0230, Y_KIT_BOTTOM + 0.001 - Y_KIT_TOP],
      [-0.0320, Y_KIT_BOTTOM + 0.001 - Y_KIT_TOP],
    ];
    // Filete vermelho contínuo alojado dentro do canal entre 0.4148 e 0.4252 m (chanfrado, +3.2 mm proud de HALF_W_KIT)
    const stripeProf: Pt2[] = [
      [-0.0030, -0.0050],
      [0.0032, -0.0040],
      [0.0032, 0.0040],
      [-0.0030, 0.0050],
    ];
    const sideSegments: Array<{ segA: number; segB: number; capA: boolean; capB: boolean }> = [
      { segA: sSkirtF, segB: sDoorFront + 0.0019, capA: true, capB: false },
      { segA: sDoorFront - 0.0019, segB: sDoorRear + 0.0019, capA: false, capB: false },
      { segA: sDoorRear - 0.0019, segB: sSkirtR, capA: false, capB: true },
    ];
    for (const sGap of [sDoorFront, sDoorRear]) {
      const fillerPts = orientSide([
        new THREE.Vector3(side * HALF_W_KIT, Y_KIT_TOP, sToZ(sGap + 0.0020)),
        new THREE.Vector3(side * HALF_W_KIT, Y_KIT_TOP, sToZ(sGap - 0.0020)),
      ]);
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildSweptStrip(fillerPts, doorCutFillerProf, { upHint: [0, 1, 0], capEnds: true }),
          0x06070a,
          'deadMatte'
        )
      );
      for (const sEndOff of [0.0019, -0.0019] as const) {
        const sCapA = sGap + sEndOff + (sEndOff > 0 ? 0.0004 : 0.0);
        const sCapB = sGap + sEndOff + (sEndOff > 0 ? 0.0 : -0.0004);
        const capPts = orientSide([
          new THREE.Vector3(side * HALF_W_KIT, Y_KIT_TOP, sToZ(sCapA)),
          new THREE.Vector3(side * HALF_W_KIT, Y_KIT_TOP, sToZ(sCapB)),
        ]);
        saiaTrimParts.push(
          tagSaiaTrimPart(
            buildSweptStrip(
              capPts,
              [
                [-0.0104, -0.0005],
                [-0.0006, yUpperChannelTopRel],
                [-0.0036, yUpperChannelTopRel],
                [-0.0036, yLowerTopRel],
                [-0.0003, yLowerTopRel - 0.0035],
                [-0.0003, g1Top],
                [canDepth - 0.0002, g1Top - canChamfer],
                [canDepth - 0.0002, g1Top - canChamfer - canFlat],
                [-0.0003, g1Top - canChamfer * 2 - canFlat],
                [-0.0003, g2Top],
                [canDepth - 0.0002, g2Top - canChamfer],
                [canDepth - 0.0002, g2Top - canChamfer - canFlat],
                [-0.0003, g2Top - canChamfer * 2 - canFlat],
                [-0.0003, g3Top],
                [canDepth - 0.0002, g3Top - canChamfer],
                [canDepth - 0.0002, g3Top - canChamfer - canFlat],
                [-0.0003, g3Top - canChamfer * 2 - canFlat],
                [-0.0003, yLowerBotRel + 0.0045],
                [-0.0046, yLowerBotRel + 0.0002],
                [-0.0104, yLowerBotRel + 0.0002],
              ],
              { upHint: [0, 1, 0], capEnds: true }
            ),
            0x08090c,
            'deadMatte'
          )
        );
      }
    }
    for (const { segA, segB, capA, capB } of sideSegments) {
      if (segA <= segB + 0.004) continue;
      const borPts = orientSide([
        new THREE.Vector3(side * HALF_W_KIT, Y_KIT_TOP, sToZ(segA)),
        new THREE.Vector3(side * HALF_W_KIT, Y_KIT_TOP, sToZ(segB)),
      ]);
      const capStart = side > 0 ? capB : capA;
      const capEnd = side > 0 ? capA : capB;
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildSweptStrip(borPts, borrachaoLowerProf, { upHint: [0, 1, 0], capStart, capEnd }),
          skirtTitanHex,
          'silver'
        ),
        tagSaiaTrimPart(
          buildSweptStrip(borPts, borrachaoUpperTrimProf, { upHint: [0, 1, 0], capStart, capEnd }),
          0x181c22,
          'satin'
        )
      );
    }
    // Fita única contínua dentro do canal de arco a arco
    const stripePts = orientSide([
      new THREE.Vector3(side * HALF_W_KIT, Y_PINSTRIPE, sToZ(sSkirtF)),
      new THREE.Vector3(side * HALF_W_KIT, Y_PINSTRIPE, sToZ(sSkirtR)),
    ]);
    saiaTrimParts.push(tagSaiaTrimPart(buildSweptStrip(stripePts, stripeProf, { upHint: [0, 1, 0], capEnds: true }), gtiPinstripeHex, 'pinstripe'));

    // Saia inferior da caixa de ar contínua (0.253 -> Y_KIT_BOTTOM = 0.165 m, soldada 0.0 mm em -0.0045, chanfro em y = 0.184 -> 0.180 m!)
    const yDivRel = Y_SKIRT_DIV - Y_KIT_TOP;                    // -0.182 (y = 0.253 m)
    const yTuckChamferRel = Y_KIT_BOTTOM + 0.019 - Y_KIT_TOP;   // -0.251 (y = 0.184 m)
    const yTuckTopRel = Y_KIT_BOTTOM + 0.015 - Y_KIT_TOP;       // -0.255 (y = 0.180 m)
    const yBotRel = Y_KIT_BOTTOM - Y_KIT_TOP;                   // -0.270 (y = 0.165 m exatos!)
    const rockerSkirtBaseProf: Pt2[] = [
      [-0.0680, yBotRel],
      [-0.0220, yBotRel],
      [-0.0080, yTuckTopRel],
      [-0.0045, yTuckChamferRel],
      [-0.0045, yDivRel],
      [-0.0320, yDivRel],
    ];
    const rockerSegPts = orientSide([
      new THREE.Vector3(side * HALF_W_KIT, Y_KIT_TOP, sToZ(sSkirtF)),
      new THREE.Vector3(side * HALF_W_KIT, Y_KIT_TOP, sToZ(sSkirtR)),
    ]);
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildSweptStrip(rockerSegPts, rockerSkirtBaseProf, { upHint: [0, 1, 0], capEnds: true }),
        skirtTitanHex,
        'silver'
      )
    );

    // S2-C.43: Badge lateral "GT 2.0" simétrico (0.115 × 0.026 m em s = -0.710 m: livre atrás da porta -0.620 m e à frente do flare -0.802 m)
    const zSideBadge = sToZ(-0.710);
    const sideBadge = new THREE.PlaneGeometry(0.115, 0.026);
    sideBadge.rotateY(side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
    sideBadge.translate(side * (HALF_W_KIT + 0.0050), 0.375, zSideBadge);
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
  // S3-V11C: Contorno Z exato da ponta da asa dianteira acompanhando a curvatura do flare em função de y (0 gap superior + 0 interpenetração inferior!)
  const evalFrontWingEndZ = (y: number): number => {
    const rArch = arch.archRadiusM;
    const dy = Math.max(0, y - arch.archCenterY);
    const sinA = THREE.MathUtils.clamp(dy / rArch, 0, 0.98);
    const cosA = Math.sqrt(Math.max(0.04, 1 - sinA * sinA));
    const zArch = arch.zFrontAxle - cosA * rArch;
    const relief = Math.max(0.08, smoothstep(0.165, 0.250, y));
    const rSpan = THREE.MathUtils.lerp(0.014, 0.042, relief);
    return zArch - cosA * rSpan * 0.48;
  };

  const R_BUMPER_CORNER = 0.072; // S3-V11B: cantos envolventes suaves r = 7.2 cm (10 segs/canto >= 6)
  const R_BUMPER_TOP = 0.012;    // S3-V11B: chanfro superior esbelto 12 mm na borda externa do para-choque
  const BUMPER_CROWN = 0.016;    // S3-V11B: arqueamento central +16 mm (-2 mm vs S2-C -> total -20 mm de prateleira!)
  const evalBumperCrown = (x: number): number => {
    const xr = THREE.MathUtils.clamp(x / HALF_W_KIT, -1, 1);
    return BUMPER_CROWN * (1 - xr * xr);
  };
  const evalBumperCrownSlopeX = (x: number): number => {
    const xr = THREE.MathUtils.clamp(x / HALF_W_KIT, -1, 1);
    return (2 * BUMPER_CROWN * xr) / HALF_W_KIT;
  };
  // S3-V11B: Spoiler dianteiro envolvente (y = 0.272 -> 0.165 m; extensão inferior desce a GC = 0.130 m c/ tuck-under -28 mm!)
  const evalFrontChinTuck = (y: number): { inset: number; ny: number } => {
    const y0 = Y_KIT_BOTTOM;          // 0.1650 m -> inset 0.020
    const y1 = Y_KIT_BOTTOM + 0.023;  // 0.1880 m -> inset 0.012 (base da tomada de ar recortada)
    const y2 = 0.2720;                // 0.2720 m -> inset 0.000 (topo da tomada de ar / face frontal)
    if (y >= y2) return { inset: 0, ny: 0 };
    if (y >= y1) {
      const t = THREE.MathUtils.clamp((y2 - y) / (y2 - y1), 0, 1);
      const slope = 0.012 / (y2 - y1);
      return { inset: THREE.MathUtils.lerp(0.000, 0.012, t), ny: -slope / Math.sqrt(1 + slope * slope) };
    }
    const t = THREE.MathUtils.clamp((y1 - y) / (y1 - y0), 0, 1);
    const slope = (0.020 - 0.012) / (y1 - y0);
    return { inset: THREE.MathUtils.lerp(0.012, 0.020, t), ny: -slope / Math.sqrt(1 + slope * slope) };
  };
  // Face frontal exata (x, y) sobre o para-choque esculpido dianteiro (neblinas recuadas e placa GLG-1993)
  const evalFrontBumperFace = (x: number, y: number): { pos: THREE.Vector3; normal: THREE.Vector3 } => {
    const zBase = zFrontBmpTip - evalBumperCrown(x);
    let inset = 0;
    let ny = 0;
    const yTopF = Y_KIT_TOP + 0.001; // 0.436 m
    const yArcStartF = yTopF - R_BUMPER_TOP; // 0.424 m (chanfro superior 12 mm!)
    const yTuckStartF = 0.2720;
    if (y > yArcStartF) {
      const dy = THREE.MathUtils.clamp(y - yArcStartF, 0, R_BUMPER_TOP);
      const cosT = Math.sqrt(Math.max(0, 1 - Math.pow(dy / R_BUMPER_TOP, 2)));
      inset = R_BUMPER_TOP * (1 - cosT);
      ny = dy / R_BUMPER_TOP;
    } else if (y < yTuckStartF) {
      const tk = evalFrontChinTuck(y);
      inset = tk.inset;
      ny = tk.ny;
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
    wingBlend: number; // 0 = face frontal/traseira e cantos, 1 = ponta junto ao arco de roda
  }

  interface BumperPocketDef {
    xMin: number;
    xMax: number;
    yMin: number;
    yMax: number;
    depthM: number;
    omitBottomWall?: boolean;
  }

  // Planta horizontal envolvente (x, z) com cantos circulares r = 7.2 cm (10 segs/canto >= 6) e estações X exatas
  const buildSculptedBumperPlanXZ = (
    zWingEnd: number,
    zTip: number,
    isFront: boolean,
    customFaceXs?: readonly number[]
  ): BumperPlanStation[] => {
    const zSign = isFront ? -1 : 1;
    const xC = HALF_W_KIT - R_BUMPER_CORNER; // 0.752 m
    const crownAtCorner = evalBumperCrown(xC);
    const zTipCorner = zTip + zSign * crownAtCorner;
    const zCornerC = zTipCorner - zSign * R_BUMPER_CORNER;
    const cornerSegs = 10; // S2-C.31B/C.32: 10 segs (9°/step, flecha 0.18 mm) -> curva r = 6.0 cm lisa!
    const stations: BumperPlanStation[] = [];

    // 1. Asa esquerda (-HALF_W_KIT) do arco de roda até o início do canto r = 7.2 cm (5 estações intermediárias suaves, C1!)
    const wingSteps = 6;
    for (let k = 0; k < wingSteps; k++) {
      const f = k / wingSteps; // 0 = arco de roda -> 5/6 antes do canto
      const wb = smoothstep(0, 1, 1 - f);
      stations.push({ x: -HALF_W_KIT, z: THREE.MathUtils.lerp(zWingEnd, zCornerC, f), nx: -1, nz: 0, wingBlend: wb });
    }

    // 2. Canto esquerdo arredondado r = 7.2 cm (wingBlend === 0.0 em todo o canto — zero salto 0.15!)
    for (let k = 0; k <= cornerSegs; k++) {
      const f = k / cornerSegs;
      const ang = f * (Math.PI * 0.5);
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      const px = -xC - cosA * R_BUMPER_CORNER;
      const pz = zCornerC + zSign * sinA * R_BUMPER_CORNER;
      const nFaceSlope = evalBumperCrownSlopeX(-xC);
      const nxRaw = -cosA + (f === 1 ? nFaceSlope : 0);
      const nzRaw = zSign * sinA;
      const invLen = 1 / Math.hypot(nxRaw, nzRaw);
      stations.push({
        x: px,
        z: pz,
        nx: nxRaw * invLen,
        nz: nzRaw * invLen,
        wingBlend: 0.0,
      });
    }

    // 3. Face frontal/traseira com arqueamento parabólico central +1.6 cm (estações exatas dos nichos/boca/escape!)
    const faceXs: number[] = [];
    if (customFaceXs && customFaceXs.length > 0) {
      for (const fx of customFaceXs) {
        if (fx > -xC + 1e-4 && fx < xC - 1e-4) faceXs.push(fx);
      }
    } else {
      const faceSegs = 10;
      for (let k = 1; k < faceSegs; k++) faceXs.push(THREE.MathUtils.lerp(-xC, xC, k / faceSegs));
    }
    for (const px of faceXs) {
      const pz = zTip + zSign * evalBumperCrown(px);
      const nxRaw = evalBumperCrownSlopeX(px);
      const nzRaw = zSign;
      const invLen = 1 / Math.hypot(nxRaw, nzRaw);
      stations.push({ x: px, z: pz, nx: nxRaw * invLen, nz: nzRaw * invLen, wingBlend: 0.0 });
    }

    // 4. Canto direito arredondado r = 7.2 cm (wingBlend === 0.0 em todo o canto — zero salto 0.15!)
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
        wingBlend: 0.0,
      });
    }

    // 5. Asa direita (+HALF_W_KIT) de volta até o arco de roda (5 estações intermediárias suaves, C1!)
    for (let k = wingSteps - 1; k >= 0; k--) {
      const f = k / wingSteps;
      const wb = smoothstep(0, 1, 1 - f);
      stations.push({ x: HALF_W_KIT, z: THREE.MathUtils.lerp(zWingEnd, zCornerC, f), nx: 1, nz: 0, wingBlend: wb });
    }
    return stations;
  };

  interface BumperRingDef {
    y: number;
    insetFace: number;
    insetWing: number;
    ny: number;
  }

  // Loft paramétrico contínuo com recorte real de cavidades (boca central, nichos dos neblinas e recorte do escapamento -> ZERO face coplanar!)
  const buildSculptedBumperLoft = (
    plan: readonly BumperPlanStation[],
    rings: readonly BumperRingDef[],
    isFront: boolean,
    outOffset = 0,
    closeWingCaps = true,
    carvePockets?: readonly BumperPocketDef[],
    evalWingZ?: (y: number) => number
  ): THREE.BufferGeometry => {
    const nP = plan.length;
    const nR = rings.length;
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const zWingRef = plan[0]?.z ?? 0;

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
        const zWingShift = evalWingZ && st.wingBlend > 0 ? (evalWingZ(rg.y) - zWingRef) * st.wingBlend : 0;
        const px = st.x - st.nx * inset + nnx * outOffset;
        const py = rg.y + nny * outOffset;
        const pz = st.z + zWingShift - st.nz * inset + nnz * outOffset;
        positions.push(px, py, pz);
        normals.push(nnx, nny, nnz);
        uvs.push(u, v);
      }
    }

    const pA = new THREE.Vector3(), pB = new THREE.Vector3(), pC = new THREE.Vector3(), triN = new THREE.Vector3(), avgN = new THREE.Vector3();
    for (let i = 0; i < nP - 1; i++) {
      const stA = plan[i];
      const stB = plan[i + 1];
      const xMid = (stA.x + stB.x) * 0.5;
      const isFlatFace = stA.wingBlend === 0 && stB.wingBlend === 0;
      for (let j = 0; j < nR - 1; j++) {
        const rgA = rings[j];
        const rgB = rings[j + 1];
        if (carvePockets && isFlatFace && Math.abs(rgB.y - rgA.y) > 1e-5) {
          const yMid = (rgA.y + rgB.y) * 0.5;
          let insidePocket = false;
          for (let pk = 0; pk < carvePockets.length; pk++) {
            const p = carvePockets[pk];
            if (xMid > p.xMin && xMid < p.xMax && yMid > p.yMin && yMid < p.yMax) {
              insidePocket = true;
              break;
            }
          }
          if (insidePocket) continue;
        }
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
          const capZ = evalWingZ && st.wingBlend > 0 ? st.z + (evalWingZ(rg.y) - zWingRef) * st.wingBlend : st.z;
          positions.push(ox, rg.y, capZ, innerX, rg.y, capZ);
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

  // Constrói a cavidade física real (fundo + 4 paredes internas de retorno) perfeitamente soldada às bordas recortadas em buildSculptedBumperLoft
  const buildCarvedPocketLiner = (
    plan: readonly BumperPlanStation[],
    rings: readonly BumperRingDef[],
    pocket: BumperPocketDef
  ): THREE.BufferGeometry => {
    let i0 = -1, i1 = -1, j0 = -1, j1 = -1;
    for (let i = 0; i < plan.length; i++) {
      if (plan[i].wingBlend !== 0) continue;
      if (Math.abs(plan[i].x - pocket.xMin) < 1e-4) i0 = i;
      if (Math.abs(plan[i].x - pocket.xMax) < 1e-4) i1 = i;
    }
    for (let j = 0; j < rings.length; j++) {
      if (j0 < 0 && Math.abs(rings[j].y - pocket.yMin) < 1e-4) j0 = j;
      if (Math.abs(rings[j].y - pocket.yMax) < 1e-4) j1 = j;
    }
    if (i0 < 0 || i1 <= i0 || j0 < 0 || j1 <= j0) {
      return new THREE.BufferGeometry();
    }

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const pA = new THREE.Vector3(), pB = new THREE.Vector3(), pC = new THREE.Vector3(), triN = new THREE.Vector3();

    const getOuterPt = (i: number, j: number): THREE.Vector3 => {
      const st = plan[i];
      const rg = rings[j];
      const inset = THREE.MathUtils.lerp(rg.insetFace, rg.insetWing, st.wingBlend);
      return new THREE.Vector3(st.x - st.nx * inset, rg.y, st.z - st.nz * inset);
    };
    const getBackPt = (i: number, j: number): THREE.Vector3 => {
      const st = plan[i];
      const rg = rings[j];
      const inset = THREE.MathUtils.lerp(rg.insetFace, rg.insetWing, st.wingBlend) + pocket.depthM;
      return new THREE.Vector3(st.x - st.nx * inset, rg.y, st.z - st.nz * inset);
    };

    const emitStripGrid = (grid: THREE.Vector3[][], targetDir: THREE.Vector3) => {
      const cols = grid.length;
      const rows = grid[0].length;
      const baseV = positions.length / 3;
      const nDir = targetDir.clone().normalize();
      for (let c = 0; c < cols; c++) {
        const u = c / Math.max(1, cols - 1);
        for (let r = 0; r < rows; r++) {
          const v = r / Math.max(1, rows - 1);
          const p = grid[c][r];
          positions.push(p.x, p.y, p.z);
          normals.push(nDir.x, nDir.y, nDir.z);
          uvs.push(u, v);
        }
      }
      for (let c = 0; c < cols - 1; c++) {
        for (let r = 0; r < rows - 1; r++) {
          const a = baseV + c * rows + r;
          const b = baseV + (c + 1) * rows + r;
          const d = baseV + c * rows + (r + 1);
          const e = baseV + (c + 1) * rows + (r + 1);
          pA.copy(grid[c][r]);
          pB.copy(grid[c + 1][r]);
          pC.copy(grid[c][r + 1]);
          triN.subVectors(pB, pA).cross(new THREE.Vector3().subVectors(pC, pA));
          if (triN.dot(nDir) >= 0) indices.push(a, b, e, a, e, d);
          else indices.push(a, d, e, a, e, b);
        }
      }
    };

    const outMid = new THREE.Vector3(plan[Math.floor((i0 + i1) * 0.5)].nx, 0, plan[Math.floor((i0 + i1) * 0.5)].nz).normalize();
    // 1. Fundo recuado (-pocket.depthM)
    const backGrid: THREE.Vector3[][] = [];
    for (let i = i0; i <= i1; i++) {
      const col: THREE.Vector3[] = [];
      for (let j = j0; j <= j1; j++) col.push(getBackPt(i, j));
      backGrid.push(col);
    }
    emitStripGrid(backGrid, outMid);

    // 2. Parede esquerda (+X para dentro do nicho) e direita (-X para dentro do nicho)
    const leftGrid: THREE.Vector3[][] = [[], []];
    const rightGrid: THREE.Vector3[][] = [[], []];
    for (let j = j0; j <= j1; j++) {
      leftGrid[0].push(getOuterPt(i0, j));
      leftGrid[1].push(getBackPt(i0, j));
      rightGrid[0].push(getOuterPt(i1, j));
      rightGrid[1].push(getBackPt(i1, j));
    }
    emitStripGrid(leftGrid, new THREE.Vector3(1, 0, 0));
    emitStripGrid(rightGrid, new THREE.Vector3(-1, 0, 0));

    // 3. Parede superior (-Y) e parede inferior (+Y, se não for recorte aberto inferior como o escape)
    const topGrid: THREE.Vector3[][] = [];
    const botGrid: THREE.Vector3[][] = [];
    for (let i = i0; i <= i1; i++) {
      topGrid.push([getOuterPt(i, j1), getBackPt(i, j1)]);
      if (!pocket.omitBottomWall) botGrid.push([getOuterPt(i, j0), getBackPt(i, j0)]);
    }
    emitStripGrid(topGrid, new THREE.Vector3(0, -1, 0));
    if (!pocket.omitBottomWall) emitStripGrid(botGrid, new THREE.Vector3(0, 1, 0));

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(indices), 1));
    return g;
  };

  // S3-V11B/C: Deck superior esbelto (-20 mm prateleira) com caimento externo de -7° soldado ao chanfro de 12 mm e contorno do flare
  const buildSculptedTopDeck = (
    plan: readonly BumperPlanStation[],
    topRing: BumperRingDef,
    yTop: number,
    zWingEnd: number,
    zTip: number,
    isFront: boolean,
    evalWingZ?: (y: number) => number
  ): THREE.BufferGeometry => {
    const nP = plan.length;
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const xInnerLim = HALF_W_KIT - 0.118;
    const zWingEff = evalWingZ ? evalWingZ(yTop) : zWingEnd;
    const zWingRef = plan[0]?.z ?? zWingEnd;
    const zInnerTarget = isFront ? Math.min(zWingEff, zTip + 0.056) : Math.max(zWingEff, zTip - 0.056);
    const deckSlopeTan = Math.tan(THREE.MathUtils.degToRad(7.0));
    for (let i = 0; i < nP; i++) {
      const st = plan[i];
      const inset = THREE.MathUtils.lerp(topRing.insetFace, topRing.insetWing, st.wingBlend);
      const ox = st.x - st.nx * inset;
      const zShift = evalWingZ && st.wingBlend > 0 ? (zWingEff - zWingRef) * st.wingBlend : 0;
      const oz = st.z + zShift - st.nz * inset;
      const ix = THREE.MathUtils.clamp(ox, -xInnerLim, xInnerLim);
      const iz = isFront ? Math.min(zWingEff, Math.max(oz + 0.022, zInnerTarget)) : Math.max(zWingEff, Math.min(oz - 0.022, zInnerTarget));
      const runHoriz = Math.hypot(ox - ix, oz - iz);
      const yInner = yTop + Math.min(0.0065, runHoriz * deckSlopeTan);
      const slopeN = new THREE.Vector3(st.nx * 0.12, 0.992, st.nz * 0.12).normalize();
      const u = i / Math.max(1, nP - 1);
      positions.push(ox, yTop, oz, ix, yInner, iz);
      normals.push(slopeN.x, slopeN.y, slopeN.z, 0, 1, 0);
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

  // S2-C.33C: Filete vermelho maciço contínuo (altura = 11.0 mm) projetado +4.5 mm à frente da pele lisa do para-choque (SEM canaleta e SEM face traseira coplanar!)
  const buildSculptedChannelPinstripe = (
    plan: readonly BumperPlanStation[],
    yCenter: number,
    halfH: number,
    channelBotY: number,
    channelTopY: number,
    channelBotInset: number,
    channelTopInset: number,
    isFront: boolean,
    proudOverChannelFloorM = 0.0045,
    evalWingZ?: (y: number) => number
  ): THREE.BufferGeometry => {
    const evalChannelBackInset = (yVal: number): number => {
      const t = THREE.MathUtils.clamp((yVal - channelBotY) / Math.max(1e-5, channelTopY - channelBotY), 0, 1);
      return THREE.MathUtils.lerp(channelBotInset, channelTopInset, t);
    };
    const backBot = evalChannelBackInset(yCenter - halfH);
    const backTop = evalChannelBackInset(yCenter + halfH);
    const returnBot = backBot + 0.0010;
    const returnTop = backTop + 0.0010;
    const stripeRings: BumperRingDef[] = [
      { y: yCenter - halfH, insetFace: returnBot, insetWing: returnBot, ny: -1 },
      { y: yCenter - halfH, insetFace: backBot - proudOverChannelFloorM, insetWing: backBot - proudOverChannelFloorM, ny: 0 },
      { y: yCenter + halfH, insetFace: backTop - proudOverChannelFloorM, insetWing: backTop - proudOverChannelFloorM, ny: 0 },
      { y: yCenter + halfH, insetFace: returnTop, insetWing: returnTop, ny: 1 },
    ];
    return buildSculptedBumperLoft(plan, stripeRings, isFront, 0, false, undefined, evalWingZ);
  };

  // ---- 1. PARA-CHOQUE DIANTEIRO ENVOLVENTE GTI S3-V11B/C (cantos 72 mm, 5 estações na asa, contorno alinhado ao flare, spoiler envolvente sem degrau 35 mm!) ----
  const yTopBmpF = Y_KIT_TOP + 0.001; // 0.436 m (soldado sem degrau a Y_KIT_TOP = 0.435 m)
  const chFBotY = Y_PINSTRIPE - 0.0052; // 0.4148 m (canal sincronizado 1:1 ao kit lateral!)
  const chFTopY = Y_PINSTRIPE + 0.0052; // 0.4252 m

  const frontFaceStationsX = [
    -0.750, -0.660, -0.556, -0.478, -0.400, -0.340, -0.255,
    -0.170, -0.085, 0.000, 0.085, 0.170,
    0.255, 0.340, 0.400, 0.478, 0.556, 0.660, 0.750,
  ];
  const bmpFrontPlan = buildSculptedBumperPlanXZ(zBmpFrontWingEnd, zFrontBmpTip, true, frontFaceStationsX);
  const bmpFrontRings: BumperRingDef[] = [
    { y: Y_KIT_BOTTOM, insetFace: 0.020, insetWing: 0.018, ny: -0.42 },         // 0.1650 m (alinhado ao arco/kit e transição ao spoiler GC = 0.130)
    { y: Y_KIT_BOTTOM + 0.023, insetFace: 0.012, insetWing: 0.010, ny: -0.22 }, // 0.1880 m (base da tomada de ar recortada!)
    { y: 0.2720, insetFace: 0.000, insetWing: 0.000, ny: 0.00 },                // 0.2720 m (topo da tomada de ar / abaixo da placa GLG-1993)
    { y: 0.2975, insetFace: 0.000, insetWing: 0.000, ny: 0.00 },                // 0.2975 m (base dos nichos de neblina)
    { y: 0.3785, insetFace: 0.000, insetWing: 0.000, ny: 0.00 },                // 0.3785 m (topo dos nichos de neblina)
    { y: chFBotY, insetFace: 0.000, insetWing: 0.000, ny: 0.00 },               // 0.4148 m (ombro inferior do canal do filete)
    { y: chFBotY, insetFace: 0.0035, insetWing: 0.0035, ny: 0.00 },             // 0.4148 m (fundo do canal -3.5 mm)
    { y: chFTopY, insetFace: 0.0035, insetWing: 0.0035, ny: 0.00 },             // 0.4252 m (topo do canal -3.5 mm)
    { y: chFTopY, insetFace: 0.0008, insetWing: 0.0008, ny: 0.18 },             // 0.4252 m (ombro superior / início chanfro 12 mm)
    { y: yTopBmpF - 0.0050, insetFace: 0.0048, insetWing: 0.0048, ny: 0.65 },   // 0.4310 m (meio do chanfro 12 mm)
    { y: yTopBmpF, insetFace: R_BUMPER_TOP, insetWing: R_BUMPER_TOP, ny: 1.00 }, // 0.4360 m (bordo soldado ao deck -7°)
  ];
  const frontPockets: BumperPocketDef[] = [
    { xMin: -0.340, xMax: 0.340, yMin: Y_KIT_BOTTOM + 0.023, yMax: 0.2720, depthM: 0.035 }, // Tomada de ar central |x|<=0.34 m, prof. 35 mm!
    { xMin: -0.556, xMax: -0.400, yMin: 0.2975, yMax: 0.3785, depthM: 0.018 },              // Nicho neblina esq. (-18 mm)
    { xMin: 0.400, xMax: 0.556, yMin: 0.2975, yMax: 0.3785, depthM: 0.018 },                // Nicho neblina dir. (-18 mm)
  ];
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSculptedBumperLoft(bmpFrontPlan, bmpFrontRings, true, 0, true, frontPockets, evalFrontWingEndZ), skirtTitanHex, 'silver'),
    tagSaiaTrimPart(
      buildSculptedTopDeck(bmpFrontPlan, bmpFrontRings[bmpFrontRings.length - 1], yTopBmpF, zBmpFrontWingEnd, zFrontBmpTip, true, evalFrontWingEndZ),
      skirtTitanHex,
      'silver'
    ),
    // Fundo recolhido (chin tray) atrás do tuck-under -28 mm até o arco
    tagSaiaTrimPart(
      buildChamferedPrismBounds(
        -(HALF_W_KIT - 0.072),
        HALF_W_KIT - 0.072,
        Y_KIT_BOTTOM - 0.030,
        Y_KIT_BOTTOM + 0.016,
        zFrontBmpTip + 0.036,
        evalFrontWingEndZ(Y_KIT_BOTTOM),
        0.002
      ),
      0x101318,
      'satin'
    )
  );
  // S3-V11C: Spoiler inferior dianteiro envolvente descendo a GC = 0.130 m e morrendo suavemente em Y_KIT_BOTTOM = 0.165 m ao contornar os cantos 72 mm (ZERO degrau de 35 mm!)
  {
    const frontSpoilerPlan = bmpFrontPlan.filter((st) => st.wingBlend <= 0.32);
    const GC_FRONT_LIP = 0.130;
    const spoilerRings: BumperRingDef[] = [
      { y: GC_FRONT_LIP, insetFace: 0.056, insetWing: 0.044, ny: -1.00 },          // face inferior fechada sob o spoiler
      { y: GC_FRONT_LIP, insetFace: 0.028, insetWing: 0.022, ny: -0.72 },          // GC = 0.130 m c/ recuo tuck-under -28 mm!
      { y: GC_FRONT_LIP + 0.007, insetFace: 0.018, insetWing: 0.018, ny: -0.35 },  // chanfro aerodinâmico do lábio inferior
      { y: GC_FRONT_LIP + 0.015, insetFace: 0.021, insetWing: 0.019, ny: 0.12 },   // degrau suave do spoiler
      { y: Y_KIT_BOTTOM, insetFace: 0.020, insetWing: 0.018, ny: 0.35 },           // soldado 0.0 mm em Y_KIT_BOTTOM = 0.165 m!
    ];
    const nSP = frontSpoilerPlan.length;
    const nSR = spoilerRings.length;
    const sPos: number[] = [];
    const sNrm: number[] = [];
    const sUvs: number[] = [];
    const sIdx: number[] = [];
    const zWingRefS = bmpFrontPlan[0]?.z ?? zBmpFrontWingEnd;
    const xFlatMax = HALF_W_KIT - R_BUMPER_CORNER; // ~0.752 m (início da curva 72 mm)

    for (let i = 0; i < nSP; i++) {
      const st = frontSpoilerPlan[i];
      // dropScale = 1.0 em toda a face frontal (|x| <= 0.72 m), caindo suave 1 -> 0 ao longo do canto 72 mm e início da asa (wingBlend -> 0.32)!
      const cornerWrap = st.wingBlend > 0
        ? 0.55 + 0.45 * THREE.MathUtils.clamp(st.wingBlend / 0.28, 0, 1)
        : 0.55 * THREE.MathUtils.clamp((Math.abs(st.x) - (xFlatMax - 0.030)) / (R_BUMPER_CORNER + 0.030), 0, 1);
      const dropScale = 1.0 - smoothstep(0.0, 1.0, cornerWrap);
      const u = i / Math.max(1, nSP - 1);
      for (let j = 0; j < nSR; j++) {
        const rg = spoilerRings[j];
        const v = j / Math.max(1, nSR - 1);
        const yEff = Y_KIT_BOTTOM - (Y_KIT_BOTTOM - rg.y) * dropScale;
        const insetRaw = THREE.MathUtils.lerp(rg.insetFace, rg.insetWing, st.wingBlend);
        const insetEff = THREE.MathUtils.lerp(0.018, insetRaw, dropScale);
        const ny = THREE.MathUtils.lerp(-0.42, rg.ny, dropScale);
        const nHScale = Math.sqrt(Math.max(0, 1 - ny * ny));
        const nnx = st.nx * nHScale;
        const nnz = st.nz * nHScale;
        const zShift = st.wingBlend > 0 ? (evalFrontWingEndZ(yEff) - zWingRefS) * st.wingBlend : 0;
        sPos.push(st.x - st.nx * insetEff, yEff, st.z + zShift - st.nz * insetEff);
        sNrm.push(nnx, ny, nnz);
        sUvs.push(u, v);
      }
    }
    const spA = new THREE.Vector3(), spB = new THREE.Vector3(), spC = new THREE.Vector3(), sTriN = new THREE.Vector3(), sAvgN = new THREE.Vector3();
    for (let i = 0; i < nSP - 1; i++) {
      for (let j = 0; j < nSR - 1; j++) {
        const a = i * nSR + j;
        const b = (i + 1) * nSR + j;
        const c = i * nSR + (j + 1);
        const d = (i + 1) * nSR + (j + 1);
        spA.set(sPos[a * 3], sPos[a * 3 + 1], sPos[a * 3 + 2]);
        spB.set(sPos[b * 3], sPos[b * 3 + 1], sPos[b * 3 + 2]);
        spC.set(sPos[c * 3], sPos[c * 3 + 1], sPos[c * 3 + 2]);
        sAvgN.set(
          sNrm[a * 3] + sNrm[b * 3] + sNrm[c * 3] + sNrm[d * 3],
          sNrm[a * 3 + 1] + sNrm[b * 3 + 1] + sNrm[c * 3 + 1] + sNrm[d * 3 + 1],
          sNrm[a * 3 + 2] + sNrm[b * 3 + 2] + sNrm[c * 3 + 2] + sNrm[d * 3 + 2]
        );
        sTriN.subVectors(spB, spA).cross(new THREE.Vector3().subVectors(spC, spA));
        if (sTriN.dot(sAvgN) >= 0) sIdx.push(a, b, d, a, d, c);
        else sIdx.push(a, c, d, a, d, b);
      }
    }
    const frontSpoilerGeo = new THREE.BufferGeometry();
    frontSpoilerGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(sPos), 3));
    frontSpoilerGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(sNrm), 3));
    frontSpoilerGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(sUvs), 2));
    frontSpoilerGeo.setIndex(new THREE.BufferAttribute(new Uint16Array(sIdx), 1));
    saiaTrimParts.push(tagSaiaTrimPart(frontSpoilerGeo, 0x12151b, 'satin'));
  }

  // Cavidades reais preto fosco (0x07080b, 'deadMatte') da tomada de ar (35 mm) e dos 2 nichos dos neblinas (-18 mm)
  for (const fp of frontPockets) {
    saiaTrimParts.push(tagSaiaTrimPart(buildCarvedPocketLiner(bmpFrontPlan, bmpFrontRings, fp), 0x07080b, 'deadMatte'));
  }
  // 2 aletas horizontais pretas foscas dentro da tomada de ar central (y = 0.216, 0.244 m, recuadas no canal 35 mm!)
  const mouthSubPlan = bmpFrontPlan.filter((st) => st.wingBlend === 0 && st.x >= -0.3401 && st.x <= 0.3401);
  for (const yFin of [0.216, 0.244]) {
    const finTuckBot = evalFrontChinTuck(yFin - 0.0025).inset;
    const finTuckTop = evalFrontChinTuck(yFin + 0.0025).inset;
    const finRings: BumperRingDef[] = [
      { y: yFin - 0.0025, insetFace: finTuckBot + 0.033, insetWing: finTuckBot + 0.033, ny: -1 },
      { y: yFin - 0.0025, insetFace: finTuckBot + 0.011, insetWing: finTuckBot + 0.011, ny: -0.25 },
      { y: yFin, insetFace: finTuckBot + 0.008, insetWing: finTuckBot + 0.008, ny: 0 },
      { y: yFin + 0.0025, insetFace: finTuckTop + 0.011, insetWing: finTuckTop + 0.011, ny: 0.25 },
      { y: yFin + 0.0025, insetFace: finTuckTop + 0.033, insetWing: finTuckTop + 0.033, ny: 1 },
    ];
    saiaTrimParts.push(tagSaiaTrimPart(buildSculptedBumperLoft(mouthSubPlan, finRings, true, 0, false), 0x0c0e12, 'matte'));
  }

  // S2-C.33B / S2-C.44 / S2-C.45: Faixa frontal contínua abaixo dos faróis e grade (Y_KIT_TOP + 0.002 .. Y_FASCIA_OPTIC_BOT, ±0.636 m) c/ opticBowZ (-11 mm centro -> 0.0 mm em ±0.630 m)
  paintParts.push(
    buildBeveledPatch(
      12,
      2,
      (u, v) => {
        const x = THREE.MathUtils.lerp(-0.636, 0.636, u);
        const y = THREE.MathUtils.lerp(Y_KIT_TOP + 0.002, Y_FASCIA_OPTIC_BOT, v);
        return {
          pos: new THREE.Vector3(x, y, evalFrontFasciaZ(y) + evalOpticBowZ(x)),
          normal: new THREE.Vector3(0, Math.sin(FASCIA_TILT_RAD), -Math.cos(FASCIA_TILT_RAD)).normalize(),
        };
      },
      { bevelRadius: 0.002, returnDepth: 0.008, bevelEdges: { u0: false, u1: false, v0: false, v1: false }, outwardRef: [0, 0.12, -0.99] }
    )
  );
  // S2-C.33B / S2-C.44: Faixa frontal curva dobrando limpo de xStart = 0.630 m até evalSideX(sFenderOpticCut, y)
  for (const side of [-1, 1] as const) {
    paintParts.push(
      buildBeveledPatch(
        8,
        3,
        (u, v) => {
          const ang = u * (Math.PI * 0.5);
          const sinA = Math.sin(ang);
          const cosA = Math.cos(ang);
          const y = THREE.MathUtils.lerp(Y_KIT_TOP + 0.002, Y_FASCIA_OPTIC_BOT, v);
          const xStart = 0.630;
          const xEnd = evalSideX(sFenderOpticCut, y);
          const zStart = evalFrontFasciaZ(y);
          const zEnd = sToZ(sFenderOpticCut);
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
    const xWingSealF = evalSideX(sFenderOpticCut, Y_KIT_TOP) - 0.036;
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xWingSealF - 0.016), side * xWingSealF),
          Math.max(side * (xWingSealF - 0.016), side * xWingSealF),
          Y_KIT_TOP - 0.014,
          Y_KIT_TOP - 0.003,
          sToZ(sFenderOpticCut) + 0.018,
          evalFrontWingEndZ(Y_KIT_TOP),
          0.001
        ),
        seamCoreHex,
        'interior'
      )
    );
  }
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.630, 0.630, Y_KIT_TOP - 0.014, Y_KIT_TOP - 0.003, zNose + 0.032, zNose + 0.056, 0.001),
      seamCoreHex,
      'interior'
    )
  );
  // Filete vermelho dianteiro S3-V11C alojado no canal (-3.5 mm) entre 0.4148 e 0.4252 m, acompanhando contorno do flare
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildSculptedChannelPinstripe(bmpFrontPlan, Y_PINSTRIPE, 0.0048, chFBotY, chFTopY, 0.0032, 0.0032, true, 0.0064, evalFrontWingEndZ),
      gtiPinstripeHex,
      'pinstripe'
    )
  );

  // ---- 2. PARA-CHOQUE TRASEIRO ENVOLVENTE "C" S3-V11B (-45 mm tuck-under em y = 0.165..0.300 + chanfro 12 mm + recorte escapamento) ----
  const yTopBmpR = Y_KIT_TOP + 0.003; // 0.438 m
  const chRBotY = Y_PINSTRIPE - 0.0052; // 0.4148 m
  const chRTopY = Y_PINSTRIPE + 0.0052; // 0.4252 m
  const rearFaceStationsX = [
    -0.750, -0.650, -0.536, -0.456, -0.376, -0.250, -0.125, 0.000, 0.125, 0.250, 0.376, 0.510, 0.650, 0.750,
  ];
  const bmpRearPlan = buildSculptedBumperPlanXZ(zBmpRearWingEnd, zRearBmpTip, false, rearFaceStationsX);
  const bmpRearRings: BumperRingDef[] = [
    { y: Y_KIT_BOTTOM, insetFace: 0.045, insetWing: 0.018, ny: -0.72 },          // S3-V11B: tuck-under -45 mm curvando p/ baixo da carroceria!
    { y: 0.2140, insetFace: 0.032, insetWing: 0.012, ny: -0.46 },                // 0.2140 m (topo do recorte de escapamento; abaulado em C)
    { y: 0.2550, insetFace: 0.015, insetWing: 0.006, ny: -0.28 },                // 0.2550 m (meio da curva inferior em C)
    { y: 0.3000, insetFace: 0.003, insetWing: 0.002, ny: -0.10 },                // 0.3000 m (transição suave para o bojo central)
    { y: 0.3650, insetFace: -0.004, insetWing: 0.000, ny: 0.00 },                // 0.3650 m (pico suave do abaulamento em C +4 mm)
    { y: chRBotY, insetFace: 0.000, insetWing: 0.000, ny: 0.06 },                // 0.4148 m (ombro inferior do canal)
    { y: chRBotY, insetFace: 0.0035, insetWing: 0.0035, ny: 0.00 },              // 0.4148 m (fundo do canal)
    { y: chRTopY, insetFace: 0.0035, insetWing: 0.0035, ny: 0.00 },              // 0.4252 m (topo do canal)
    { y: chRTopY, insetFace: 0.0008, insetWing: 0.0008, ny: 0.18 },              // 0.4252 m (início chanfro superior 12 mm)
    { y: yTopBmpR - 0.0055, insetFace: 0.0052, insetWing: 0.0052, ny: 0.65 },    // 0.4325 m (chanfro 12 mm)
    { y: yTopBmpR, insetFace: R_BUMPER_TOP, insetWing: R_BUMPER_TOP, ny: 1.00 }, // 0.4380 m (bordo soldado ao deck -7°)
  ];
  const rearExhaustPocket: BumperPocketDef = {
    xMin: -0.536,
    xMax: -0.376,
    yMin: Y_KIT_BOTTOM,
    yMax: 0.2140, // emoldura ex = -0.486, -0.422 com folga limpa e sem interpenetração
    depthM: 0.040,
    omitBottomWall: true,
  };
  const bmpRearTopTrimRings: BumperRingDef[] = [
    { y: yTopBmpR - 0.0055, insetFace: 0.0052, insetWing: 0.0052, ny: 0.65 },
    { y: yTopBmpR, insetFace: R_BUMPER_TOP, insetWing: R_BUMPER_TOP, ny: 1.00 },
  ];
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSculptedBumperLoft(bmpRearPlan, bmpRearRings, false, 0, true, [rearExhaustPocket]), skirtTitanHex, 'silver'),
    tagSaiaTrimPart(buildCarvedPocketLiner(bmpRearPlan, bmpRearRings, rearExhaustPocket), 0x07080b, 'deadMatte'),
    tagSaiaTrimPart(buildSculptedBumperLoft(bmpRearPlan, bmpRearTopTrimRings, false, 0.0010, false), beltMoldingHex, 'satin'),
    // Deck superior traseiro esbelto com caimento externo -7°
    tagSaiaTrimPart(
      buildSculptedTopDeck(bmpRearPlan, bmpRearRings[bmpRearRings.length - 1], yTopBmpR + 0.0010, zBmpRearWingEnd, zRearBmpTip, false),
      beltMoldingHex,
      'satin'
    ),
    // Fundo recolhido atrás do tuck-under -45 mm
    tagSaiaTrimPart(
      buildChamferedPrismBounds(
        -(HALF_W_KIT - 0.072),
        HALF_W_KIT - 0.072,
        Y_KIT_BOTTOM,
        Y_KIT_BOTTOM + 0.020,
        zBmpRearWingEnd,
        zRearBmpTip - 0.056,
        0.002
      ),
      skirtTitanHex,
      'silver'
    )
  );
  // 2 frisos horizontais moldados na mesma cor do para-choque ('silver') acompanhando a curva C traseira
  {
    const wingTaperLen = 0.022;
    const ribPlan: Array<{ st: BumperPlanStation; scale: number }> = [];
    const nBmpR = bmpRearPlan.length;
    ribPlan.push({ st: bmpRearPlan[0], scale: 0.0 });
    ribPlan.push({
      st: {
        x: bmpRearPlan[0].x,
        z: bmpRearPlan[0].z + wingTaperLen,
        nx: bmpRearPlan[0].nx,
        nz: bmpRearPlan[0].nz,
        wingBlend: bmpRearPlan[0].wingBlend,
      },
      scale: 1.0,
    });
    for (let i = 1; i < nBmpR - 1; i++) {
      ribPlan.push({ st: bmpRearPlan[i], scale: 1.0 });
    }
    ribPlan.push({
      st: {
        x: bmpRearPlan[nBmpR - 1].x,
        z: bmpRearPlan[nBmpR - 1].z + wingTaperLen,
        nx: bmpRearPlan[nBmpR - 1].nx,
        nz: bmpRearPlan[nBmpR - 1].nz,
        wingBlend: bmpRearPlan[nBmpR - 1].wingBlend,
      },
      scale: 1.0,
    });
    ribPlan.push({ st: bmpRearPlan[nBmpR - 1], scale: 0.0 });

    const buildRearBumperRib = (yBot: number, yTop: number, baseInsetFace: number, baseInsetWing: number): THREE.BufferGeometry => {
      const ribProfile: Array<{ y: number; proud: number; ny: number }> = [
        { y: yBot, proud: 0.0005, ny: -0.78 },
        { y: yBot + 0.0024, proud: 0.0032, ny: 0.0 },
        { y: yTop - 0.0024, proud: 0.0032, ny: 0.0 },
        { y: yTop, proud: 0.0005, ny: 0.78 },
      ];
      const nP = ribPlan.length;
      const nR = ribProfile.length;
      const positions: number[] = [];
      const normals: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      for (let i = 0; i < nP; i++) {
        const { st, scale } = ribPlan[i];
        const baseIn = THREE.MathUtils.lerp(baseInsetFace, baseInsetWing, st.wingBlend);
        const u = i / Math.max(1, nP - 1);
        for (let j = 0; j < nR; j++) {
          const rf = ribProfile[j];
          const v = j / Math.max(1, nR - 1);
          const offset = rf.proud * scale - baseIn;
          const ny = rf.ny;
          const nH = Math.sqrt(Math.max(0, 1 - ny * ny));
          const nnx = st.nx * nH;
          const nnz = st.nz * nH;
          positions.push(st.x + st.nx * offset, rf.y, st.z + st.nz * offset);
          normals.push(nnx, ny, nnz);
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
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(indices), 1));
      return g;
    };
    saiaTrimParts.push(
      tagSaiaTrimPart(buildRearBumperRib(0.266, 0.276, 0.011, 0.004), skirtTitanHex, 'silver'),
      tagSaiaTrimPart(buildRearBumperRib(0.336, 0.346, -0.002, 0.001), skirtTitanHex, 'silver')
    );
  }
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildBeveledPatch(
        8,
        1,
        (u, v) => {
          const xLim = evalSideX(sRearPanel, Y_KIT_TOP) - 0.032;
          const x = THREE.MathUtils.lerp(-xLim, xLim, u);
          const y = THREE.MathUtils.lerp(Y_KIT_TOP - 0.014, Y_KIT_TOP - 0.002, v);
          return {
            pos: new THREE.Vector3(x, y, zRearPanel + hatchBowCore(x) - 0.028),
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
    const xWingSealR = evalSideX(sRearPanel, Y_KIT_TOP) - 0.032;
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          Math.min(side * (xWingSealR - 0.018), side * xWingSealR),
          Math.max(side * (xWingSealR - 0.018), side * xWingSealR),
          Y_KIT_TOP - 0.014,
          Y_KIT_TOP - 0.002,
          zBmpRearWingEnd,
          zRearPanel - 0.028,
          0.001
        ),
        seamCoreHex,
        'interior'
      )
    );
  }
  // Filete vermelho traseiro S3-V11B alojado no canal (-3.5 mm) entre 0.4148 e 0.4252 m, projetado +3.2 mm sobre a pele
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildSculptedChannelPinstripe(bmpRearPlan, Y_PINSTRIPE, 0.0048, chRBotY, chRTopY, 0.0032, 0.0032, false, 0.0064),
      gtiPinstripeHex,
      'pinstripe'
    )
  );
  // Antepara interna escura recuada atrás do under-tuck e recorte do escapamento (S2-C.44: atrás de zRearBmpTip - 0.074!)
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.46, 0.46, Y_KIT_BOTTOM + 0.015, Y_KIT_BOTTOM + 0.055, zRearBmpTip - 0.112, zRearBmpTip - 0.074, 0.004),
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

  // Função única compartilhada de vértices do VIGIA TRASEIRO (S2-C.42: base baixada -55 mm para 0.803 m, teto sRoofRear=-1.210, yRoofRearOuter=1.225, halfWRoofRear=0.712!)
  const yRearGlassBot = 0.803;
  const xGlassTopHalf = halfWRoofRear - 0.100; // S2-C.49: Coluna C no topo = 10.0 cm (0.594 - 0.100 = 0.494 m)!
  const xGlassBotHalf = 0.604; // S2-C.49: equilibrado ao teto mais estreito (afunilamento 110 mm/lado vs xGlassTopHalf = 0.494 m!)
  const yRearGlassTop = yRoofRearOuter - 0.032; // 1.193 m
  const evalRearGlassPt = (xFrac: number, t: number): THREE.Vector3 => {
    const halfW = THREE.MathUtils.lerp(xGlassBotHalf, xGlassTopHalf, t);
    const x = xFrac * halfW;
    const bowTop = (1 - xFrac * xFrac) * 0.014; // S2-C.45: +6.0 mm sincronizado ao bowRear do teto (0.008 -> 0.014 m no centro, 0.0 mm nas bordas!)
    const bowBot = (1 - xFrac * xFrac) * 0.016;
    const y = THREE.MathUtils.lerp(yRearGlassBot, yRearGlassTop, t);
    const z = THREE.MathUtils.lerp(sToZ(sHatchGlassEnd) - 0.012 + bowBot, p2Z - 0.008 + bowTop, t);
    return new THREE.Vector3(x, y, z);
  };
  // Normal externa exata do plano do vigia traseiro
  const nRearGlass = new THREE.Vector3(0, yRearGlassTop - yRearGlassBot, (p2Z - 0.008) - (sToZ(sHatchGlassEnd) - 0.012))
    .cross(new THREE.Vector3(-1, 0, 0))
    .normalize();
  if (nRearGlass.y < 0) nRearGlass.negate();

  // S2-C.27 / S2-C.40 / S2-C.45: Travessa dianteira interna + header roll frontal suave em 4 passos (vSegs = 4, coroa 9.0 mm, solda 0.0 mm ao teto bow -10 mm e selo 9.9 mm!)
  const yWSTop = yRoofEdge - 0.030;       // 1.165 m
  const yWSHeaderBot = yRoofEdge - 0.026; // 1.169 m
  const xFrontHeaderIn = halfWRoof - 0.065;
  saiaTrimParts.push(
    tagSaiaTrimPart(buildChamferedPrismBounds(-xFrontHeaderIn, xFrontHeaderIn, yRoofEdge - 0.057, yRoofEdge - 0.040, p1Z + 0.037, p1Z + 0.068, 0.004), 0x090b0f, 'interior')
  );
  paintParts.push(
    buildAnalyticMicroChamferStrip(
      14,
      4,
      (u, v) => {
        const uMarg = 0.5 * (R_CHAMFER_ROOF / halfWRoof);
        const uTrim = THREE.MathUtils.lerp(uMarg, 1.0 - uMarg, u);
        const roofEval = evalRoofSurface(uTrim, 0);
        const roofPt = roofEval.pos;
        const tX = uTrim * 2 - 1;
        const curveWS = (1 - tX * tX) * 0.022 * 0.45;
        const yBot = yWSHeaderBot;
        const zBot = p1Z + 0.014 - curveWS;
        const ang = v * (Math.PI * 0.5); // 0° (teto) -> 22.5° -> 45° -> 67.5° -> 90° (selo para-brisa)
        const y = THREE.MathUtils.lerp(yBot, roofPt.y, Math.cos(ang));
        const z = THREE.MathUtils.lerp(roofPt.z, zBot, v * v) - Math.sin(v * Math.PI) * 0.009;
        const nBot = new THREE.Vector3(tX * 0.06, 0.35, -0.93).normalize();
        const normal = roofEval.normal.clone().lerp(nBot, v).normalize();
        return { pos: new THREE.Vector3(roofPt.x, y, z), normal };
      },
      [0, 0.72, -0.69]
    )
  );

  // S2-C.22C / S2-C.40 / S2-C.45: Constantes compartilhadas exatas (delta = 0.000 m!) entre borda traseira do teto (vSegs = 4), longarinas e topo das Colunas C
  const xRoofRearOuter = halfWRoofRear;
  const sRoofRearOuter = sRoofRear;
  const zRoofRearOuter = p2Z;
  const xRoofRearChamferIn = xRoofRearOuter - R_CHAMFER_ROOF;
  const cEdgeRoofRear = (1 - Math.pow(1 - R_CHAMFER_ROOF / xRoofRearOuter, 2)) * 0.025;
  const sRoof45Shared = R_CHAMFER_ROOF * Math.SQRT1_2; // 0.014142 m
  const evalRearHeaderEdge = (side: -1 | 1, v: number): Pt3 => {
    const ang = v * (Math.PI * 0.5);
    const halfWHere = THREE.MathUtils.lerp(xRoofRearChamferIn, xGlassTopHalf, v);
    const y = THREE.MathUtils.lerp(yRearGlassTop, yRoofRearOuter + cEdgeRoofRear, Math.cos(ang));
    const z = THREE.MathUtils.lerp(zRoofRearOuter, zRoofRearOuter - 0.008, Math.sin(ang)) + Math.sin(v * Math.PI) * 0.006;
    return [side * halfWHere, y, z];
  };

  // S2-C.22C: Constantes compartilhadas exatas (delta = 0.000 m!) da crista do ombro traseiro na base da Coluna C
  const sQuarterTopOuter = sRearPanel + R_CHAMFER_REAR; // -1.762 m (exato fim do ombro horizontal traseiro!)
  const yQuarterTopOuter = evalBeltY(sQuarterTopOuter);
  const xQuarterTopOuter = evalSideX(sQuarterTopOuter, yQuarterTopOuter) - 0.010;
  const zQuarterTopOuter = sToZ(sQuarterTopOuter);
  const yHatchCornerTop = yQuarterTopOuter + 0.0040; // transição suave (+4.0 mm -> yRearGlassBot no vigia) sem degrau negativo na quina da Coluna C!
  const evalHatchTopYAtX = (absX: number, xEdgeTop: number): number => {
    if (absX <= xGlassBotHalf) return yRearGlassBot;
    const tOut = THREE.MathUtils.clamp((absX - xGlassBotHalf) / Math.max(1e-4, xEdgeTop - xGlassBotHalf), 0, 1);
    return THREE.MathUtils.lerp(yRearGlassBot, yHatchCornerTop, tOut);
  };

  // S2-C.22C / S2-C.40 / S2-C.45: Núcleo escuro da travessa traseira + header roll traseiro suave em 4 passos (vSegs = 4, bowRear +6 mm sincronizado ao vigia!)
  saiaTrimParts.push(
    tagSaiaTrimPart(buildChamferedPrismBounds(-xGlassTopHalf, xGlassTopHalf, yRoofRearOuter - 0.049, yRoofRearOuter - 0.027, zRoofRearOuter - 0.064, zRoofRearOuter - 0.032, 0.004), 0x090b0f, 'interior')
  );
  paintParts.push(
    buildAnalyticMicroChamferStrip(
      14,
      4,
      (u, v) => {
        const uMarg = 0.5 * (R_CHAMFER_ROOF / xRoofRearOuter);
        const uTrim = THREE.MathUtils.lerp(uMarg, 1.0 - uMarg, u);
        const roofEval = evalRoofSurface(uTrim, 1);
        const roofPt = roofEval.pos;
        const tX = uTrim * 2 - 1;
        const halfWHere = THREE.MathUtils.lerp(xRoofRearChamferIn, xGlassTopHalf, v);
        const pxHeader = (u * 2 - 1) * halfWHere;
        const xFracGlass = THREE.MathUtils.clamp(pxHeader / xGlassTopHalf, -1, 1);
        const bowTop = (1 - xFracGlass * xFracGlass) * 0.014;
        const yBot = yRearGlassTop;
        const zBot = zRoofRearOuter - 0.008 + bowTop;
        const ang = v * (Math.PI * 0.5); // 0° (teto) -> 22.5° -> 45° -> 67.5° -> 90° (selo vigia)
        const y = THREE.MathUtils.lerp(yBot, roofPt.y, Math.cos(ang));
        const z = THREE.MathUtils.lerp(roofPt.z, zBot, Math.sin(ang)) + Math.sin(v * Math.PI) * 0.006;
        const nBot = new THREE.Vector3(tX * 0.06, 0.32, 0.94).normalize();
        const normal = roofEval.normal.clone().lerp(nBot, v).normalize();
        return { pos: new THREE.Vector3(pxHeader, y, z), normal };
      },
      [0, 0.68, 0.73]
    )
  );

  for (const side of [-1, 1] as const) {
    // S2-C.39 / S2-C.40: Arco 3D (Coluna A + longarina do teto) com chanfro suave em 3 passos (0° / 30° / 60° / 90°)
    const xCowlAnchor = evalSideX(sCowl, evalHoodTopY(sCowl)) - R_FENDER_EDGE_BEVEL;
    const P0: Pt3 = [side * xCowlAnchor, evalHoodTopY(sCowl) + 0.0012, sToZ(sCowl)];
    const P1: Pt3 = [side * halfWRoof, yRoofEdge, p1Z];

    const wA = 0.044, dA = 0.042, hRail = 0.040, tRail = 0.045;
    const c30 = Math.cos(Math.PI / 6) * R_CHAMFER_ROOF;
    const s30 = Math.sin(Math.PI / 6) * R_CHAMFER_ROOF;
    const c60 = Math.cos(Math.PI / 3) * R_CHAMFER_ROOF;
    const s60 = Math.sin(Math.PI / 3) * R_CHAMFER_ROOF;
    const crownAtEdge = (halfWVal: number): number => (1 - Math.pow(1 - R_CHAMFER_ROOF / halfWVal, 2)) * 0.025;
    const cEdgeP1 = crownAtEdge(halfWRoof);
    // Anel de 7 vértices: [0=0° lateral, 1=30° chanfro, 2=60° chanfro, 3=90° solda teto, 4=interno topo, 5=interno base, 6=externo base]
    const ringP0: Pt3[] = [
      [P0[0], P0[1], P0[2] + 0.004],
      [P0[0] - side * 0.003, P0[1], P0[2] - 0.003],
      [P0[0] - side * 0.008, P0[1], P0[2] - 0.008],
      [P0[0] - side * 0.014, P0[1], P0[2] - 0.012],
      [P0[0] - side * wA, P0[1], P0[2] - 0.012],
      [P0[0] - side * wA, P0[1], P0[2] + dA],
      [P0[0], P0[1], P0[2] + dA],
    ];
    const ringP1: Pt3[] = [
      [side * halfWRoof, yRoofEdge - R_CHAMFER_ROOF, p1Z - 0.006],
      [side * (halfWRoof - R_CHAMFER_ROOF + c30), yRoofEdge - R_CHAMFER_ROOF + s30 + cEdgeP1 * (1 / 3), p1Z - 0.0067],
      [side * (halfWRoof - R_CHAMFER_ROOF + c60), yRoofEdge - R_CHAMFER_ROOF + s60 + cEdgeP1 * (2 / 3), p1Z - 0.0074],
      [side * (halfWRoof - R_CHAMFER_ROOF), yRoofEdge + cEdgeP1, p1Z - 0.008],
      [side * (halfWRoof - tRail), yRoofEdge + cEdgeP1, p1Z - 0.008],
      [side * (halfWRoof - tRail), yRoofEdge - hRail, p1Z + dA * 0.92],
      [side * halfWRoof, yRoofEdge - hRail, p1Z + dA * 0.92],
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
        [side * (halfWR - R_CHAMFER_ROOF + c30), yEdgeR - R_CHAMFER_ROOF + s30 + cEdge * (1 / 3), zR],
        [side * (halfWR - R_CHAMFER_ROOF + c60), yEdgeR - R_CHAMFER_ROOF + s60 + cEdge * (2 / 3), zR],
        [side * (halfWR - R_CHAMFER_ROOF), yEdgeR + cEdge, zR],
        [side * (halfWR - tRail), yEdgeR + cEdge, zR],
        [side * (halfWR - tRail), yEdgeR - hRail, zR],
        [side * halfWR, yEdgeR - hRail, zR],
      ]);
    }
    const splitRail = buildSplitTubeFromRings(railRings, new Set([6, 0, 1, 2, 3]), false, false);
    // S2-C.39: Normais analíticas Float32Array interpoladas 0° / 30° / 60° / 90° ao longo de 100% da borda lateral do teto!
    {
      const rPos = splitRail.exteriorGeo.getAttribute('position');
      const rNrm = splitRail.exteriorGeo.getAttribute('normal');
      const rNArr = new Float32Array(rPos.count * 3);
      const nSideRail = new THREE.Vector3(side * 0.96, 0.28, 0).normalize();
      const nColsRail = 7;
      for (let i = 0; i < rPos.count; i++) {
        const ringIdx = Math.floor(i / nColsRail);
        const colIdx = i % nColsRail;
        const px = rPos.getX(i), pz = rPos.getZ(i);
        if (ringIdx >= 1) {
          const nR = evalRoofAnalyticNormal(px, arch.zMidWB - pz);
          let nOut: THREE.Vector3;
          if (colIdx === 3 || colIdx === 4) {
            nOut = nR; // 90°: soldado à normal do teto
          } else if (colIdx === 2) {
            nOut = slerpNormal(nR, nSideRail, 1 / 3); // 60°
          } else if (colIdx === 1) {
            nOut = slerpNormal(nR, nSideRail, 2 / 3); // 30°
          } else {
            nOut = nSideRail; // 0° e parede vertical da longarina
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
    // S2-C.27: Recua o núcleo interno escuro da longarina tanto na frente (para-brisa rIdx <= 1: -2.5 cm Y / -1.5 cm s) quanto atrás (Coluna C) -> 0.0 mm competição!
    {
      const riPos = splitRail.interiorGeo.getAttribute('position');
      const nRingsRail = railRings.length;
      for (let rIdx = 0; rIdx < nRingsRail; rIdx++) {
        if (rIdx <= 1) {
          const wFront = rIdx === 1 ? 1.0 : 0.65;
          for (let j = 0; j < 7; j++) {
            const idx = rIdx * 7 + j;
            riPos.setX(idx, riPos.getX(idx) - side * 0.022 * wFront);
            riPos.setY(idx, riPos.getY(idx) - 0.026 * wFront);
            riPos.setZ(idx, riPos.getZ(idx) + 0.018 * wFront);
          }
        } else if (rIdx >= nRingsRail - 2) {
          const wEnd = rIdx === nRingsRail - 1 ? 1.0 : 0.55;
          for (let j = 0; j < 7; j++) {
            const idx = rIdx * 7 + j;
            riPos.setX(idx, riPos.getX(idx) - side * 0.025 * wEnd);
            riPos.setY(idx, Math.min(riPos.getY(idx) - 0.024 * wEnd, yRoofRearOuter - 0.026));
            riPos.setZ(idx, riPos.getZ(idx) - 0.030 * wEnd);
          }
        } else {
          for (let j = 0; j < 7; j++) {
            const idx = rIdx * 7 + j;
            riPos.setX(idx, riPos.getX(idx) - side * 0.012);
            riPos.setY(idx, riPos.getY(idx) - 0.020);
          }
        }
      }
      riPos.needsUpdate = true;
      splitRail.interiorGeo.computeVertexNormals();
    }
    // S2-C.39: Subdivide a última face lateral (col 6 -> col 0) de splitRail.exteriorGeo em z = 1.150 com exatamente os mesmos vértices de topo de cPillarGeo -> 12 -> 0 T-junctions!
    const railLast = railRings[railRings.length - 1];
    const cStations = 12;
    const cSideCols = quarterSKnots.length - 1 - QUARTER_C_START_IDX; // 16 segs (17 vértices EXATOS compartilhados com o ombro traseiro!)
    const sCFrontBase = QUARTER_C_START_S;
    const yCFrontBase = evalBeltY(sCFrontBase);
    const xCFrontBase = evalSideX(sCFrontBase, yCFrontBase) - 0.010;
    const zCFrontBase = sToZ(sCFrontBase);
    const lerpPt3 = (a: Pt3, b: Pt3, w: number): Pt3 => [
      THREE.MathUtils.lerp(a[0], b[0], w),
      THREE.MathUtils.lerp(a[1], b[1], w),
      THREE.MathUtils.lerp(a[2], b[2], w),
    ];
    {
      const rPosA = splitRail.exteriorGeo.getAttribute('position');
      const rNrmA = splitRail.exteriorGeo.getAttribute('normal');
      const rUvA = splitRail.exteriorGeo.getAttribute('uv');
      const rIdxA = splitRail.exteriorGeo.getIndex()!;
      const nR = railRings.length;
      const nC = 7;
      const aVert = (nR - 2) * nC + 6;
      const bVert = (nR - 2) * nC + 0;
      const cVert = (nR - 1) * nC + 6;
      const dVert = (nR - 1) * nC + 0;
      const posArr = Array.from(rPosA.array as Float32Array);
      const nrmArr = Array.from(rNrmA.array as Float32Array);
      const uvArr = Array.from(rUvA.array as Float32Array);
      const nSideRailWeld = new THREE.Vector3(side * 0.96, 0.28, 0).normalize();
      // Remove os 2 triângulos antigos do quad (aVert, bVert, cVert, dVert)
      const quadVerts = new Set([aVert, bVert, cVert, dVert]);
      const newIdx: number[] = [];
      let fanForward = true;
      for (let t = 0; t < rIdxA.count; t += 3) {
        const i0 = rIdxA.getX(t), i1 = rIdxA.getX(t + 1), i2 = rIdxA.getX(t + 2);
        if (quadVerts.has(i0) && quadVerts.has(i1) && quadVerts.has(i2)) {
          const pA = new THREE.Vector3(posArr[aVert * 3], posArr[aVert * 3 + 1], posArr[aVert * 3 + 2]);
          const pB = new THREE.Vector3(posArr[bVert * 3], posArr[bVert * 3 + 1], posArr[bVert * 3 + 2]);
          const pC = new THREE.Vector3(posArr[cVert * 3], posArr[cVert * 3 + 1], posArr[cVert * 3 + 2]);
          const triN = new THREE.Vector3().subVectors(pB, pA).cross(new THREE.Vector3().subVectors(pC, pA));
          fanForward = triN.x * side >= 0;
          continue;
        }
        newIdx.push(i0, i1, i2);
      }
      // Cria lista de 17 índices ao longo de railLast[6] -> railLast[0] exatamente idêntica a cPillarGeo (k=0, c=0..cSideCols)
      const weldIds: number[] = [cVert];
      for (let c = 1; c < cSideCols; c++) {
        const sShoulder = quarterSKnots[QUARTER_C_START_IDX + c];
        const w = THREE.MathUtils.clamp((sCFrontBase - sShoulder) / (sCFrontBase - sQuarterTopOuter), 0, 1);
        const pt = lerpPt3(railLast[6], railLast[0], w);
        const id = posArr.length / 3;
        posArr.push(pt[0], pt[1], pt[2]);
        nrmArr.push(nSideRailWeld.x, nSideRailWeld.y, nSideRailWeld.z);
        uvArr.push(1.0, 1.0 - w);
        weldIds.push(id);
      }
      weldIds.push(dVert);
      for (let k = 0; k < cSideCols; k++) {
        const w0 = weldIds[k], w1 = weldIds[k + 1];
        if (fanForward) newIdx.push(aVert, w1, w0);
        else newIdx.push(aVert, w0, w1);
      }
      if (fanForward) newIdx.push(aVert, bVert, dVert);
      else newIdx.push(aVert, dVert, bVert);
      splitRail.exteriorGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(posArr), 3));
      splitRail.exteriorGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nrmArr), 3));
      splitRail.exteriorGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvArr), 2));
      splitRail.exteriorGeo.setIndex(new THREE.BufferAttribute(new Uint16Array(newIdx), 1));
    }
    paintParts.push(splitRail.exteriorGeo);
    saiaTrimParts.push(tagSaiaTrimPart(splitRail.interiorGeo, 0x090b0f, 'interior'));

    // S2-C.39: COLUNA C CONTÍNUA EM MALHA ÚNICA COMPARTILHADA (TETO TRASEIRO <-> COLUNA C <-> OMBRO CURVO TRASEIRO <-> TAMPA, delta = 0.000 m, ZERO aresta invertida e diedro interno <= 33°!)
    const evalShoulderCrest = (s: number): Pt3 => {
      const yBelt = evalBeltY(s);
      const tC = 1.0 - smoothstep(QUARTER_C_SMOOTH_LO, QUARTER_C_SMOOTH_HI, s);
      const xInsetTop = THREE.MathUtils.lerp(R_CHAMFER_REAR, 0.010, tC);
      return [side * (evalSideX(s, yBelt) - xInsetTop), yBelt, sToZ(s)];
    };

    const xHatchCornerTop = evalSideX(sRearPanel, yHatchCornerTop) - R_CHAMFER_REAR;
    const zHatchCornerTop = zRearPanel + hatchBow(xHatchCornerTop) - R_CHAMFER_REAR;
    const xHatchCornerQ1 = THREE.MathUtils.lerp(xHatchCornerTop, xGlassBotHalf, 0.25);
    const zHatchCornerQ1 = zRearPanel + hatchBow(xHatchCornerQ1) - R_CHAMFER_REAR;
    const xHatchCornerMid = THREE.MathUtils.lerp(xHatchCornerTop, xGlassBotHalf, 0.50);
    const zHatchCornerMid = zRearPanel + hatchBow(xHatchCornerMid) - R_CHAMFER_REAR;
    const xHatchCornerQ3 = THREE.MathUtils.lerp(xHatchCornerTop, xGlassBotHalf, 0.75);
    const zHatchCornerQ3 = zRearPanel + hatchBow(xHatchCornerQ3) - R_CHAMFER_REAR;
    const zGlassBotExact = zRearPanel + hatchBow(side * xGlassBotHalf) - R_CHAMFER_REAR;
    const topChamferPts: Pt3[] = [
      [railLast[0][0], railLast[0][1], railLast[0][2]],
      [railLast[1][0], railLast[1][1], railLast[1][2]],
      [railLast[2][0], railLast[2][1], railLast[2][2]],
      [railLast[3][0], railLast[3][1], railLast[3][2]],
      evalRearHeaderEdge(side, 0.25),
      evalRearHeaderEdge(side, 0.50),
      evalRearHeaderEdge(side, 0.75),
      [side * xGlassTopHalf, yRearGlassTop, zRoofRearOuter - 0.008],
    ];
    const bot0C: Pt3 = [side * xQuarterTopOuter, yQuarterTopOuter, zQuarterTopOuter];
    const bot3C: Pt3 = [side * xHatchCornerTop, yHatchCornerTop, zHatchCornerTop];
    const botChamferPts: Pt3[] = [
      bot0C,
      [
        THREE.MathUtils.lerp(bot0C[0], bot3C[0], 1 / 3),
        yQuarterTopOuter + 0.0022,
        THREE.MathUtils.lerp(bot0C[2], bot3C[2], 1 / 3),
      ],
      [
        THREE.MathUtils.lerp(bot0C[0], bot3C[0], 2 / 3),
        yQuarterTopOuter + 0.0036,
        THREE.MathUtils.lerp(bot0C[2], bot3C[2], 2 / 3),
      ],
      bot3C,
      [side * xHatchCornerQ1, THREE.MathUtils.lerp(yHatchCornerTop, yRearGlassBot, 0.25), zHatchCornerQ1],
      [side * xHatchCornerMid, THREE.MathUtils.lerp(yHatchCornerTop, yRearGlassBot, 0.50), zHatchCornerMid],
      [side * xHatchCornerQ3, THREE.MathUtils.lerp(yHatchCornerTop, yRearGlassBot, 0.75), zHatchCornerQ3],
      [side * xGlassBotHalf, yRearGlassBot, zGlassBotExact],
    ];

    const cGridCols = cSideCols + 8; // cols 0..cSideCols = face lateral sobre o ombro curvo; +7 = chanfro suave 3-passos + travessa traseira 4-passos até o vigia!
    const cGridRows: Pt3[][] = [];
    const cRingsInner: Pt3[][] = [];
    for (let k = 0; k <= cStations; k++) {
      const t = 1 - k / cStations; // 1 = topo (teto), 0 = base (ombro curvo)
      const innerEdge = evalRearGlassPt(side * 1.0, t);
      const rearBackPt = lerpPt3(botChamferPts[0], topChamferPts[0], t);
      // Coluna 0 (borda frontal contra janela traseira): desliza suavemente sem sobressair além da linha lateral Teto <-> Ombro!
      const pFrontLinear = lerpPt3([side * xCFrontBase, yCFrontBase, zCFrontBase], [railLast[6][0], railLast[6][1], railLast[6][2]], t);
      const sFrontMid = THREE.MathUtils.lerp(sCFrontBase, sRoofRearOuter, t);
      const ghFront = evalGreenhouseSide(sFrontMid, pFrontLinear[1], side);
      const xMaxEnv = THREE.MathUtils.lerp(xCFrontBase, xRoofRearOuter, t);
      const xFrontC = side * Math.min(xMaxEnv, THREE.MathUtils.lerp(Math.abs(pFrontLinear[0]), Math.abs(ghFront.x) - (1 - t) * 0.008, Math.sin(t * Math.PI) * 0.35));
      const pFrontPt: Pt3 = [xFrontC, pFrontLinear[1], pFrontLinear[2]];

      const row: Pt3[] = [];
      for (let c = 0; c <= cSideCols; c++) {
        const sShoulder = quarterSKnots[QUARTER_C_START_IDX + c];
        const w = THREE.MathUtils.clamp((sCFrontBase - sShoulder) / (sCFrontBase - sQuarterTopOuter), 0, 1);
        const pBotCrest = evalShoulderCrest(sShoulder);
        const pTopRail = lerpPt3([railLast[6][0], railLast[6][1], railLast[6][2]], topChamferPts[0], w);
        const pLin = lerpPt3(pBotCrest, pTopRail, t);
        const xChord = THREE.MathUtils.lerp(pFrontPt[0], rearBackPt[0], w);
        const xBlendW = Math.sin(t * Math.PI) * Math.sin(w * Math.PI) * 0.004 * side;
        row.push([THREE.MathUtils.lerp(pLin[0], xChord, t * 0.5) + xBlendW, pLin[1], pLin[2]]);
      }
      // S2-C.39 / S2-C.45: Interpolação monotônica contínua entre botChamferPts[1..7] e topChamferPts[1..7] (solda 0.000 mm à travessa traseira 4-passos!)
      for (let c = 1; c <= 7; c++) {
        if (c === 7) {
          const pGlass = lerpPt3(botChamferPts[7], topChamferPts[7], t);
          const bowW = Math.sin(t * Math.PI) * 0.25;
          row.push([
            THREE.MathUtils.lerp(pGlass[0], innerEdge.x, bowW),
            THREE.MathUtils.lerp(pGlass[1], innerEdge.y, bowW),
            THREE.MathUtils.lerp(pGlass[2], innerEdge.z, bowW),
          ]);
        } else {
          row.push(lerpPt3(botChamferPts[c], topChamferPts[c], t));
        }
      }
      cGridRows.push(row);

      // S2-C.39: Núcleo interno escuro da Coluna C recuado >= -4.4 cm em |x|, -4.2 cm em z e -3.8 cm em y -> >= 26.0 mm reais mesmo a ±35° yaw!
      if (t >= 0.12 && t <= 0.92) {
        const xInOut = Math.abs(rearBackPt[0]) - 0.046;
        const xInFront = Math.abs(pFrontPt[0]) - 0.044;
        const xInGlass = Math.abs(innerEdge.x) - 0.042;
        const yInTop = Math.min(rearBackPt[1] - 0.038, yRoofRearOuter - 0.040);
        const yInGlass = Math.min(innerEdge.y - 0.036, yRoofRearOuter - 0.040);
        const yMinSafe = evalBeltY(sQuarterTopOuter) + 0.022;
        cRingsInner.push([
          [side * xInOut, Math.max(yMinSafe, yInTop), rearBackPt[2] - 0.044],
          [side * xInGlass, Math.max(yMinSafe, yInGlass), innerEdge.z - 0.044],
          [side * xInGlass, Math.max(yMinSafe - 0.006, yInGlass - 0.016), innerEdge.z - 0.060],
          [side * xInFront, Math.max(yMinSafe, Math.min(pFrontPt[1] - 0.036, yRoofRearOuter - 0.042)), pFrontPt[2] + 0.038],
        ]);
      }
    }

    // S2-C.39: Malha indexada com orientação CCW UNIFORME dependente apenas de `side` (removido o flip por-quad que criava arestas dobradas de 130.2° e 177.5°!)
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
    for (let r = 0; r < cStations; r++) {
      for (let c = 0; c < cStride - 1; c++) {
        const a = r * cStride + c;
        const b = a + 1;
        const d = (r + 1) * cStride + c;
        const e = d + 1;
        if (side > 0) cIdx.push(a, b, e, a, e, d);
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
        if (py <= yBeltLocal + 0.140 && Math.abs(px) > halfWRoofRear - 0.094) {
          const tBlend = THREE.MathUtils.clamp((py - yBeltLocal) / 0.140, 0, 1);
          const blendW = 1.0 - smoothstep(0.0, 1.0, tBlend);
          const nSide = evalBodySideSurface(sEst, yBeltLocal, side).normal;
          if (blended.x * side > 0.16) {
            blended.lerp(nSide, blendW * 0.96).normalize();
          }
        }
        const topWeldMask = smoothstep(yRoofRearOuter - 0.043, yRoofRearOuter - 0.005, py);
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
    // S2-C.48: Colar interno da base da Coluna C (fecha o vão de ~97 mm em Y ∈ [0.785, 0.865], sobrepondo quarter trim e splitCInner, recuo >= 38 mm lateral / >= 40 mm traseiro!)
    {
      const yCollarLo = 0.785;
      const yCollarHi = 0.865;
      const evalCCollarPt = (u: number, v: number): BeveledPatchEval => {
        const y = THREE.MathUtils.lerp(yCollarLo, yCollarHi, v);
        const tY = THREE.MathUtils.clamp((y - yCFrontBase) / Math.max(0.05, yRoofRearOuter - hRail - yCFrontBase), 0, 1);
        const tRG = THREE.MathUtils.clamp((y - yRearGlassBot) / Math.max(0.05, yRearGlassTop - yRearGlassBot), 0, 1);
        const sFront = THREE.MathUtils.lerp(QUARTER_C_START_S, sRoofRearOuter, tY) + 0.024;
        const pRGEdge = evalRearGlassPt(side * 0.96, tRG).addScaledVector(nRearGlass, -0.036);
        const zRearMax = Math.min(zRearPanel - 0.042, pRGEdge.z);
        const sRear = arch.zMidWB - zRearMax;
        if (u <= 0.65) {
          // Face lateral interna da Coluna C (sFront -> sRear)
          const uu = u / 0.65;
          const s = THREE.MathUtils.lerp(sFront, sRear, uu);
          const yBeltHere = evalBeltY(s);
          const xEnv = y <= yBeltHere ? evalSideX(s, y) : Math.abs(evalGreenhouseSide(s, y, side).x);
          const xClamped = Math.min(evalSideX(s, Math.min(y, yBeltHere)), xEnv) - 0.042;
          return {
            pos: new THREE.Vector3(side * xClamped, y, sToZ(s)),
            normal: new THREE.Vector3(-side, -0.08, -0.10).normalize(),
          };
        }
        // Dobra de canto traseiro ligando a lateral até atrás da borracha do vigia
        const uu = (u - 0.65) / 0.35;
        const yBeltRear = evalBeltY(sRear);
        const xEnvRear = y <= yBeltRear ? evalSideX(sRear, y) : Math.abs(evalGreenhouseSide(sRear, y, side).x);
        const xLatRear = Math.min(evalSideX(sRear, Math.min(y, yBeltRear)), xEnvRear) - 0.042;
        const xTarget = Math.min(xLatRear - 0.015, Math.abs(pRGEdge.x) - 0.012);
        const px = side * THREE.MathUtils.lerp(xLatRear, xTarget, uu);
        const pz = THREE.MathUtils.lerp(zRearMax, Math.min(zRearPanel - 0.042, pRGEdge.z), uu);
        return {
          pos: new THREE.Vector3(px, y, pz),
          normal: new THREE.Vector3(-side * (1 - uu * 0.55), -0.05, -(0.25 + uu * 0.72)).normalize(),
        };
      };
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildAnalyticMicroChamferStrip(8, 5, evalCCollarPt, [-side * 0.85, -0.05, -0.45]),
          0x101318,
          'interior'
        )
      );
    }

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

    // S2-C.42: Coluna B fina preta acetinada (5.6 cm, #0e1015 em cad_saiaAndTrim -> 0 frestas nos vidros da porta e traseiro!)
    const wPillarB = 0.056;
    const sBFront = sDoorRear + wPillarB * 0.5; // -0.422 m
    const sBRear = sDoorRear - wPillarB * 0.5;  // -0.478 m
    const bPillarPatch = buildBeveledPatch(
      3,
      6,
      (u, v) => {
        const s = THREE.MathUtils.lerp(sBFront + 0.002, sBRear - 0.002, u);
        const yBot = evalBeltY(s) + 0.004;
        const yTop = evalRoofEdgeAtS(s).yEdge - hRail + 0.003; // encontra limpo sob a borda inferior da longarina vermelha!
        const y = THREE.MathUtils.lerp(yBot, yTop, v);
        const nn = evalGreenhouseNormal(s, y, side);
        // Recuo limpo de -2 mm na borda superior oculta sob o friso/longarina vermelha -> zero pontilhado de Z-buffer!
        const nOff = THREE.MathUtils.lerp(0.002, -0.002, smoothstep(0.84, 1.0, v));
        return { pos: evalGreenhouseSide(s, y, side).addScaledVector(nn, nOff), normal: nn };
      },
      { bevelRadius: 0.002, returnDepth: 0.024, bevelEdges: { u0: true, u1: true, v0: false, v1: false }, outwardRef: [side, 0.25, 0] }
    );
    saiaTrimParts.push(tagSaiaTrimPart(bPillarPatch, 0x0e1015, 'satin'));
    // S2-C.48: Forro interno da Coluna B (face virada PARA DENTRO da cabine, recuo -30 mm -> -38 mm em -evalGreenhouseNormal, >= 12 mm atrás do vidro lateral!)
    {
      const bPillarInner = buildAnalyticMicroChamferStrip(
        4,
        6,
        (u, v) => {
          const s = THREE.MathUtils.lerp(sDoorRear + wPillarB * 0.52, sDoorRear - wPillarB * 0.52, u);
          const yBot = evalBeltY(s) - 0.010;
          const yTop = evalRoofEdgeAtS(s).yEdge - 0.030; // encontra splitRail.interiorGeo / headliner sem cruzar o teto!
          const y = THREE.MathUtils.lerp(yBot, yTop, v);
          const nn = evalGreenhouseNormal(s, y, side);
          // Perfil C suave voltado para dentro: bordas em -30 mm e centro em -37 mm (100% >= 30 mm da face externa!)
          const centerProfile = Math.sin(u * Math.PI);
          const nOff = -0.030 - centerProfile * 0.007;
          const nIn = nn.clone().negate();
          return {
            pos: evalGreenhouseSide(s, y, side).addScaledVector(nn, nOff),
            normal: nIn,
          };
        },
        [-side, -0.15, 0]
      );
      saiaTrimParts.push(tagSaiaTrimPart(bPillarInner, 0x141820, 'interior'));
    }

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

    // S2-C.42: Limites inclinados do quarter glass paralelos à Coluna C (reta sEdge(y) para máscara uniforme!)
    const sRearWinBayBot = QUARTER_C_START_S + 0.004; // -1.546 m
    const sRearWinDloBot = QUARTER_C_START_S + 0.068; // -1.482 m
    const sRearWinBayTop = sRoofRear + 0.030;         // -1.180 m
    const sRearWinDloTop = sRoofRear + 0.075;         // -1.135 m
    const yRearWinBayBot = evalBeltY(sRearWinBayBot) + 0.006;
    const yRearWinBayTop = evalRoofEdgeAtS(sRearWinBayTop).yEdge - 0.030;
    const evalRearWinSlopedEdgeS = (yVal: number): number => {
      const tY = THREE.MathUtils.clamp((yVal - yRearWinBayBot) / Math.max(0.05, yRearWinBayTop - yRearWinBayBot), 0, 1);
      return THREE.MathUtils.lerp(sRearWinBayBot, sRearWinBayTop, tY);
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
      const bezelW = 0.0215; // S3-V11C: +1.5 mm mais espessa (21.5 mm) para moldura marcante dos vidros laterais!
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
        // S2-C.38: Borda inferior da borracha estritamente >= evalBeltY(s) + 5 mm (nunca mergulha -6 mm na chapa pintada da cintura!)
        const yBeltSafe = evalBeltY(sOut) + 0.005;
        const yOut = Math.max(yBeltSafe, y0 + ny * bezelW);
        const sIn = s0 - ns * 0.005;
        const yIn = y0 - ny * 0.005;
        const nGH = evalGreenhouseNormal(s0, y0, side);
        // S2-C.42: Recuo da borracha paralelo à reta inclinada sEdge(y) da borda traseira do quarter glass contra a Coluna C!
        const cPillarMask = insetRearCPillarEdge ? 1.0 - smoothstep(0.015, 0.115, sOut - evalRearWinSlopedEdgeS(yOut)) : 0.0;
        const outerFaceOff = THREE.MathUtils.lerp(0.0035, -0.0010, cPillarMask);
        const pOuterBack = ghSideAnchor(sOut, yOut, -recessM);
        pOuterBack.y = Math.max(yBeltSafe, pOuterBack.y);
        const pOuterFace = ghSideAnchor(sOut, yOut, outerFaceOff);
        pOuterFace.y = Math.max(yBeltSafe, pOuterFace.y);
        rOuterBack.push(pOuterBack);
        rOuterFace.push(pOuterFace);
        rInnerCrest.push(ghSideAnchor(s0, y0, 0.0035));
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
        const rearEdgeInset = insetRearCPillarEdge ? (1.0 - smoothstep(0.015, 0.115, sBay - evalRearWinSlopedEdgeS(yBay))) * 0.0025 : 0.0;
        const spandrelOff = -0.003 - rearEdgeInset;
        const pBay = ghSideAnchor(sBay, Math.max(evalBeltY(sBay) + 0.005, yBay), spandrelOff);
        pBay.y = Math.max(evalBeltY(sBay) + 0.005, pBay.y);
        const sSpanIn = s0 + ns * (bezelW * 0.65);
        const pSpanIn = ghSideAnchor(sSpanIn, Math.max(evalBeltY(sSpanIn) + 0.005, y0 + ny * (bezelW * 0.65)), spandrelOff);
        pSpanIn.y = Math.max(evalBeltY(sSpanIn) + 0.005, pSpanIn.y);
        bayRing.push(pBay);
        spandrelInner.push(pSpanIn);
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
      glassPart(glassGeo, 0.01, 0.54, 0.15, 0.96);
    };

    // 1) JANELA DA PORTA INTEIRIÇA GTI 93 (S2-C.43 / S2-C.45: topo acompanha exatamente o camber +14.0 mm de evalRoofEdgeAtS -> 0 vão sob a longarina!)
    const yTopDloAt = (s: number) => evalRoofEdgeAtS(s).yEdge - 0.056;
    const yTopBayAt = (s: number) => evalRoofEdgeAtS(s).yEdge - 0.028;
    const doorDloCCW: Array<[number, number]> = [
      [sBFront + 0.020, evalBeltY(sBFront + 0.020) + 0.022], // Traseira-Base (soldada à Coluna B!)
      [0.695, evalBeltY(0.695) + 0.022],                      // Frente-Base (+20 mm c/ sCowl, integrada ao retrovisor/Coluna A!)
      [sRoofFront - 0.042, yTopDloAt(sRoofFront - 0.042)],    // Frente-Topo (alinhada ao topo da Coluna A/teto!)
      [sBFront + 0.020, yTopDloAt(sBFront + 0.020)],          // Traseira-Topo (soldada à Coluna B!)
    ];
    const doorBayCCW: Array<[number, number]> = [
      [sBFront - 0.004, evalBeltY(sBFront) + 0.006],
      [0.742, evalBeltY(0.742) + 0.006],
      [sRoofFront - 0.024, yTopBayAt(sRoofFront - 0.024)],
      [sBFront - 0.004, yTopBayAt(sBFront - 0.004)],
    ];
    buildRecessedSideWindow(doorDloCCW, doorBayCCW, 0.045, 5);

    // 2) JANELA LATERAL TRASEIRA COM BORDA TRASEIRA INCLINADA PARALELA À COLUNA C (S2-C.42/C.43/C.45: DLO acompanha camber +14.0 mm!)
    const rearDloCCW: Array<[number, number]> = [
      [sRearWinDloBot, evalBeltY(sRearWinDloBot) + 0.022],    // Traseira-Base (-1.432 m)
      [sBRear - 0.020, evalBeltY(sBRear - 0.020) + 0.022],    // Frente-Base (soldada à Coluna B fina 56 mm!)
      [sBRear - 0.020, yTopDloAt(sBRear - 0.020)],            // Frente-Topo (soldada à Coluna B fina 56 mm!)
      [sRearWinDloTop, yTopDloAt(sRearWinDloTop)],            // Traseira-Topo (-1.115 m, borda paralela à Coluna C!)
    ];
    const rearBayCCW: Array<[number, number]> = [
      [sRearWinBayBot, yRearWinBayBot],
      [sBRear + 0.004, evalBeltY(sBRear) + 0.006],
      [sBRear + 0.004, yTopBayAt(sBRear + 0.004)],
      [sRearWinBayTop, yRearWinBayTop],
    ];
    buildRecessedSideWindow(rearDloCCW, rearBayCCW, 0.045, 5, true);

    // S2-C.35 / S2-C.43: Pestana horizontal inferior sincronizada de 0.738 m até sRearWinBayBot
    const beltSealPts = [
      ghSideAnchor(0.738, evalBeltY(0.738) + 0.015, -0.012),
      ghSideAnchor(0.0, evalBeltY(0.0) + 0.015, -0.012),
      ghSideAnchor(sDoorRear, evalBeltY(sDoorRear) + 0.015, -0.012),
      ghSideAnchor(sRearWinBayBot, evalBeltY(sRearWinBayBot) + 0.015, -0.012),
    ];
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildSweptStrip(
          beltSealPts,
          [[-0.0095, -0.0085], [0.0095, -0.0085], [0.0095, 0.0085], [-0.0095, 0.0085]],
          { upHint: [0, 1, 0], capEnds: true }
        ),
        0x101318,
        'satin'
      )
    );
  }

  // Para-brisa fumê S2-C.14 / S2-C.40: travado nos âncoras internos das Colunas A/teto (halfWRoof / yWSTop)
  const wsPts: Pt3[][] = [];
  const xCowlWS = evalSideX(sCowl, evalHoodTopY(sCowl)) - 0.048; // face interna da Coluna A na base
  const xTopWS = halfWRoof - 0.045; // face interna da Coluna A no topo (0.690 m)
  const yWSSealTop = yWSTop + 0.002; // 1.232 m
  const yWSTopSeal = yRoofEdge - 0.036; // 1.224 m
  const nWS = new THREE.Vector3(0, yWSTop - 0.789, (p1Z + 0.024) - sToZ(sCowl - 0.014)).cross(new THREE.Vector3(1, 0, 0)).normalize();
  if (nWS.y < 0) nWS.negate();
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const xBot = THREE.MathUtils.lerp(-(xCowlWS + 0.012), xCowlWS + 0.012, t);
    const xTop = THREE.MathUtils.lerp(-(xTopWS + 0.012), xTopWS + 0.012, t);
    const curve = (1 - Math.pow(t * 2 - 1, 2)) * 0.022;
    const pB = new THREE.Vector3(xBot, 0.787, sToZ(sCowl - 0.020 + curve)).addScaledVector(nWS, -0.003);
    const pT = new THREE.Vector3(xTop, yWSTop, p1Z + 0.024 - curve * 0.45).addScaledVector(nWS, -0.003);
    wsPts.push([
      [pB.x, pB.y, pB.z],
      [pT.x, pT.y, pT.z],
    ]);
  }
  glassPart(orientOutward(buildOrientedQuadStrip(wsPts, false), [0, 0.65, -0.75]), 0.17, 0.54, 0.31, 0.96);
  const wsSealSides = [
    new THREE.Vector3(-xCowlWS, 0.789, sToZ(sCowl - 0.014)),
    new THREE.Vector3(-xTopWS, yWSSealTop, p1Z + 0.020),
  ];
  const wsSealRight = [
    new THREE.Vector3(xTopWS, yWSSealTop, p1Z + 0.020),
    new THREE.Vector3(xCowlWS, 0.789, sToZ(sCowl - 0.014)),
  ];
  const wsSealBot = [
    new THREE.Vector3(xCowlWS, 0.789, sToZ(sCowl - 0.014)),
    new THREE.Vector3(-xCowlWS, 0.789, sToZ(sCowl - 0.014)),
  ];
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(wsSealSides, [[-0.010, -0.006], [0.010, -0.006], [0.010, 0.006], [-0.010, 0.006]], { capEnds: true }), 0x0d1015, 'matte'),
    tagSaiaTrimPart(buildSweptStrip(wsSealRight, [[-0.010, -0.006], [0.010, -0.006], [0.010, 0.006], [-0.010, 0.006]], { capEnds: true }), 0x0d1015, 'matte'),
    tagSaiaTrimPart(buildSweptStrip(wsSealBot, [[-0.010, -0.006], [0.010, -0.006], [0.010, 0.006], [-0.010, 0.006]], { capEnds: true }), 0x0d1015, 'matte')
  );
  // S2-C.27 / S2-C.40: Borracha superior do para-brisa encaixada limpa sob a testa
  const wsTopSealPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const xT = THREE.MathUtils.lerp(-(xTopWS + 0.008), xTopWS + 0.008, t);
    const curve = (1 - Math.pow(t * 2 - 1, 2)) * 0.022;
    wsTopSealPts.push(new THREE.Vector3(xT, yWSTopSeal, p1Z + 0.024 - curve * 0.45).addScaledVector(nWS, 0.0020));
  }
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildSweptStrip(wsTopSealPts, [[-0.0055, -0.0045], [0.0055, -0.0045], [0.0055, 0.0025], [-0.0055, 0.0025]], {
        upHint: [nWS.x, nWS.y, nWS.z],
        capEnds: true,
      }),
      0x101318,
      'satin'
    )
  );
  // S2-C.16B / S2-C.42 / S2-C.51: 2 pivôs cilíndricos + braços grafite acetinado (0x222832 'satin') + palhetas nítidas (folga livre >= +4.5 mm sobre o para-brisa!)
  const evalWSPt = (x: number, tUp: number): THREE.Vector3 => {
    const xHalfAtT = THREE.MathUtils.lerp(xCowlWS, xTopWS, tUp);
    const xf = THREE.MathUtils.clamp(x / Math.max(0.1, xHalfAtT), -1, 1);
    const curve = (1 - xf * xf) * 0.022;
    const zBot = sToZ(sCowl - 0.014 + curve);
    const zTop = p1Z + 0.024 - curve * 0.45;
    return new THREE.Vector3(x, THREE.MathUtils.lerp(0.787, yWSTop, tUp), THREE.MathUtils.lerp(zBot, zTop, tUp));
  };
  for (const wx of [-0.44, 0.08]) {
    const pivZ = sToZ(sCowl - 0.006);
    const pivPos = new THREE.Vector3(wx, yCowl + 0.008, pivZ);
    const fwPiv = new THREE.CylinderGeometry(0.011, 0.012, 0.014, 12);
    fwPiv.translate(pivPos.x, pivPos.y, pivPos.z);
    saiaTrimParts.push(tagSaiaTrimPart(fwPiv, 0x1b2028, 'satin'));
    const fwCap = new THREE.CylinderGeometry(0.0065, 0.0075, 0.005, 10);
    fwCap.translate(pivPos.x, pivPos.y + 0.008, pivPos.z);
    saiaTrimParts.push(tagSaiaTrimPart(fwCap, 0x2e3540, 'grilleSlat'));
    // Braço articulado saindo do pivô na churrasqueira e subindo rente (+7.5 mm em nWS -> folga livre >= +6.5 mm acima do vidro em -3 mm!)
    const armPts: THREE.Vector3[] = [
      new THREE.Vector3(wx, yCowl + 0.011, pivZ),
      evalWSPt(wx + 0.10, 0.048).addScaledVector(nWS, 0.0075),
      evalWSPt(wx + 0.23, 0.100).addScaledVector(nWS, 0.0075),
    ];
    // Palheta dupla (haste grafite +7.0 mm + borracha +4.8 mm, 36 cm acompanhando curva do para-brisa -> folga livre >= +5.0 mm!)
    const bladeSpinePts: THREE.Vector3[] = [];
    const bladeRubberPts: THREE.Vector3[] = [];
    for (let k = 0; k <= 5; k++) {
      const f = k / 5;
      const basePt = evalWSPt(wx + 0.05 + f * 0.36, 0.068 + f * 0.064);
      bladeSpinePts.push(basePt.clone().addScaledVector(nWS, 0.0070));
      bladeRubberPts.push(basePt.clone().addScaledVector(nWS, 0.0046));
    }
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildSweptStrip(armPts, [[-0.005, -0.0038], [0.005, -0.0038], [0.005, 0.0038], [-0.005, 0.0038]], {
          upHint: [nWS.x, nWS.y, nWS.z],
          capEnds: true,
        }),
        0x222832,
        'satin'
      ),
      tagSaiaTrimPart(
        buildSweptStrip(bladeSpinePts, [[-0.0045, -0.0030], [0.0045, -0.0030], [0.0045, 0.0030], [-0.0045, 0.0030]], {
          upHint: [nWS.x, nWS.y, nWS.z],
          capEnds: true,
        }),
        0x202630,
        'satin'
      ),
      tagSaiaTrimPart(
        buildSweptStrip(bladeRubberPts, [[-0.0028, -0.0024], [0.0028, -0.0024], [0.0028, 0.0024], [-0.0028, 0.0024]], {
          upHint: [nWS.x, nWS.y, nWS.z],
          capEnds: true,
        }),
        0x12151b,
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
      uv.setXY(i, 0.32 + along * 0.50, 0.99 - across * 0.48);
    }
    uv.needsUpdate = true;
  }
  glassParts.push(rgGeo);

  // S2-C.33E: Borracha preta do vigia estritamente confinada ao plano interno do vidro (xFrac <= 0.968, t in [0.025..0.975], offset -0.003 em nRearGlass -> ZERO vazamento na Coluna C esquerda/direita!)
  const rgSealProf: Pt2[] = [
    [-0.0095, -0.006],
    [0.0095, -0.006],
    [0.0095, 0.0020],
    [-0.0095, 0.0020],
  ];
  const rgSealOpts = { upHint: [nRearGlass.x, nRearGlass.y, nRearGlass.z] as Pt3, capEnds: true };
  for (const side of [-1, 1] as const) {
    const sideSealPts: THREE.Vector3[] = [];
    for (let k = 0; k <= 8; k++) {
      const t = THREE.MathUtils.lerp(0.028, 0.972, k / 8);
      const halfWAtT = THREE.MathUtils.lerp(xGlassBotHalf, xGlassTopHalf, THREE.MathUtils.clamp(t, 0, 1));
      const xFracIn = (halfWAtT - 0.020) / halfWAtT; // 2.0 cm para dentro da borda vermelha da Coluna C!
      sideSealPts.push(evalRearGlassPt(side * Math.min(0.968, xFracIn), t).addScaledVector(nRearGlass, -0.003));
    }
    saiaTrimParts.push(tagSaiaTrimPart(buildSweptStrip(sideSealPts, rgSealProf, rgSealOpts), 0x0e1116, 'matte'));
  }
  const rgTopSealPts: THREE.Vector3[] = [];
  const rgBotSealPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 14; i++) {
    const xf = -1.0 + (i / 14) * 2.0;
    rgTopSealPts.push(evalRearGlassPt(xf * 0.968, 0.974).addScaledVector(nRearGlass, -0.003));
    rgBotSealPts.push(evalRearGlassPt(xf * 0.968, 0.028).addScaledVector(nRearGlass, -0.003));
  }
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(rgTopSealPts, rgSealProf, rgSealOpts), 0x0e1116, 'matte'),
    tagSaiaTrimPart(buildSweptStrip(rgBotSealPts, rgSealProf, rgSealOpts), 0x0e1116, 'matte')
  );

  // S2-C.42 / S2-C.44 / S2-C.49: Núcleo escuro interno sob a transição vigia -> tampa (proporcional a xGlassBotHalf: ±0.557 m, zero vazamento!)
  const xRearGlassCoreHalf = xGlassBotHalf - 0.047;
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-xRearGlassCoreHalf, xRearGlassCoreHalf, 0.733, 0.757, zRearPanel - 0.102, zRearPanel - 0.042, 0.004),
      0x080a0e,
      'interior'
    )
  );

  // S2-C.39 / S2-C.42 / S2-C.45 / S2-C.51: Micro-chanfro superior da tampa traseira com SHOULDER_V_SEGS + 24 nós X compartilhados 0.000 mm c/ base 4-passos da Coluna C e degrau da tampa!
  const yHatchTopFold = yRearGlassBot - R_CHAMFER_REAR; // 0.785 m (no centro sob o vigia)
  const xLanternInnerShared = 0.320;
  const xHatchTopEdgeRef = evalSideX(sRearPanel, yHatchCornerTop) - R_CHAMFER_REAR;
  const REAR_HATCH_U_SEGS = 24;
  const evalRearHatchKnotX = (xEdgeY: number, idxU: number): number => {
    if (idxU <= 0) return -xEdgeY;
    if (idxU === 1) return -THREE.MathUtils.lerp(xEdgeY, xGlassBotHalf, 0.25);
    if (idxU === 2) return -THREE.MathUtils.lerp(xEdgeY, xGlassBotHalf, 0.50);
    if (idxU === 3) return -THREE.MathUtils.lerp(xEdgeY, xGlassBotHalf, 0.75);
    if (idxU === 4) return -xGlassBotHalf;
    if (idxU === 5) return -0.598;
    if (idxU === 6) return -0.588;
    if (idxU === 7) return -0.578;
    if (idxU === 8) return -0.449;
    if (idxU <= 15) return THREE.MathUtils.lerp(-xLanternInnerShared, xLanternInnerShared, (idxU - 9) / 6);
    if (idxU === 16) return 0.449;
    if (idxU === 17) return 0.578;
    if (idxU === 18) return 0.588;
    if (idxU === 19) return 0.598;
    if (idxU === 20) return xGlassBotHalf;
    if (idxU === 21) return THREE.MathUtils.lerp(xEdgeY, xGlassBotHalf, 0.75);
    if (idxU === 22) return THREE.MathUtils.lerp(xEdgeY, xGlassBotHalf, 0.50);
    if (idxU === 23) return THREE.MathUtils.lerp(xEdgeY, xGlassBotHalf, 0.25);
    return xEdgeY;
  };
  paintParts.push(
    buildAnalyticMicroChamferStrip(
      REAR_HATCH_U_SEGS,
      SHOULDER_V_SEGS,
      (u, v) => {
        const ang = v * (Math.PI * 0.5); // 0° = base do vigia/Coluna C -> 90° = face vertical da tampa
        const idxU = Math.min(REAR_HATCH_U_SEGS, Math.max(0, Math.round(u * REAR_HATCH_U_SEGS)));
        const xRef = evalRearHatchKnotX(xHatchTopEdgeRef, idxU);
        const yTopHere = evalHatchTopYAtX(Math.abs(xRef), xHatchTopEdgeRef);
        const yFoldHere = yTopHere - R_CHAMFER_REAR;
        const y = yFoldHere + Math.cos(ang) * R_CHAMFER_REAR;
        const xEdgeY = evalSideX(sRearPanel, y) - R_CHAMFER_REAR;
        const x = evalRearHatchKnotX(xEdgeY, idxU);
        const bow = hatchBow(x);
        const z = sToZ(sRearPanel) + bow - R_CHAMFER_REAR + Math.sin(ang) * R_CHAMFER_REAR;
        const nTop = new THREE.Vector3(x * 0.06, 0.94, 0.34).normalize();
        const nRear = new THREE.Vector3(x * 0.08, 0.05, 1.0).normalize();
        const normal = slerpNormal(nTop, nRear, v);
        return { pos: new THREE.Vector3(x, y, z), normal };
      },
      [0, 0.68, 0.73]
    )
  );

  // S3-V10: LIMPADOR DO VIDRO TRASEIRO PADRÃO ESTÚDIO (~200 tris, folga real >= +6.0 mm em nRearGlass!)
  const dyRearGlassSpan = yRearGlassTop - yRearGlassBot;
  const tRearWiperPiv = -0.002 / dyRearGlassSpan; // ancorado na base da tampa logo abaixo do vigia
  const rwOffsetM = 0.0064; // >= +6.0 mm à frente do plano do vigia
  const rwPivX = -0.020; // levemente deslocado p/ o eixo clássico do Gol GTi
  const rwPivBase = evalRearGlassPt(rwPivX / xGlassBotHalf, tRearWiperPiv);
  const rwPivPos = rwPivBase.clone().addScaledVector(nRearGlass, rwOffsetM);
  const rwPivotQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), nRearGlass);

  // Calota base / bucha emborrachada na tampa + porca hexagonal do pivô
  const rwGrommet = new THREE.CylinderGeometry(0.0145, 0.0165, 0.006, 12);
  rwGrommet.applyQuaternion(rwPivotQuat);
  rwGrommet.translate(
    rwPivBase.x + nRearGlass.x * 0.0028,
    rwPivBase.y + nRearGlass.y * 0.0028,
    rwPivBase.z + nRearGlass.z * 0.0028
  );
  saiaTrimParts.push(tagSaiaTrimPart(rwGrommet, 0x0e1116, 'deadMatte'));

  const rwPivot = new THREE.CylinderGeometry(0.010, 0.0125, 0.009, 10);
  rwPivot.applyQuaternion(rwPivotQuat);
  rwPivot.translate(rwPivPos.x, rwPivPos.y, rwPivPos.z);
  saiaTrimParts.push(tagSaiaTrimPart(rwPivot, 0x1e242e, 'satin'));

  // Braço articulado 28 cm partindo do pivô e subindo +17° à esquerda paralelo ao vigia
  const rwGlassUp = new THREE.Vector3().subVectors(evalRearGlassPt(0.0, 1.0), evalRearGlassPt(0.0, 0.0)).normalize();
  const rwArmAng = THREE.MathUtils.degToRad(17);
  const rwArmLen = 0.28;
  const rwArmPts: THREE.Vector3[] = [];
  for (let k = 0; k <= 5; k++) {
    const f = k / 5;
    const ax = rwPivX - rwArmLen * Math.cos(rwArmAng) * f;
    const at = tRearWiperPiv + ((rwArmLen * Math.sin(rwArmAng) * f) * rwGlassUp.y) / dyRearGlassSpan;
    const halfWAtT = THREE.MathUtils.lerp(xGlassBotHalf, xGlassTopHalf, at);
    rwArmPts.push(evalRearGlassPt(ax / halfWAtT, at).addScaledVector(nRearGlass, rwOffsetM + 0.0012 * (1 - f)));
  }
  const rwBladeT = tRearWiperPiv + ((rwArmLen * Math.sin(rwArmAng)) * rwGlassUp.y) / dyRearGlassSpan;
  const rwBladeHalfW = THREE.MathUtils.lerp(xGlassBotHalf, xGlassTopHalf, rwBladeT);
  const rwBladeCx = rwPivX - rwArmLen * Math.cos(rwArmAng);
  const rwBladePts: THREE.Vector3[] = [];
  for (let k = 0; k <= 6; k++) {
    const bx = rwBladeCx + THREE.MathUtils.lerp(-0.165, 0.165, k / 6);
    rwBladePts.push(evalRearGlassPt(bx / rwBladeHalfW, rwBladeT).addScaledVector(nRearGlass, rwOffsetM));
  }
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildSweptStrip(rwArmPts, [[-0.0052, -0.0012], [0.0052, -0.0012], [0.0044, 0.0028], [-0.0044, 0.0028]], {
        upHint: [nRearGlass.x, nRearGlass.y, nRearGlass.z],
        capEnds: true,
      }),
      0x1c222c,
      'satin'
    ),
    // Palheta de borracha fosca curva 33 cm (+6.4 mm livre do vigia)
    tagSaiaTrimPart(
      buildSweptStrip(rwBladePts, [[-0.0042, -0.0012], [0.0042, -0.0012], [0.0036, 0.0024], [-0.0036, 0.0024]], {
        upHint: [nRearGlass.x, nRearGlass.y, nRearGlass.z],
        capEnds: true,
      }),
      0x0c0e13,
      'deadMatte'
    )
  );
  // 2 garfos articulados metálicos sobre a palheta (estética pantográfica real, +16 tris totais)
  for (const yokeOffset of [-0.075, 0.075]) {
    const yokePts: THREE.Vector3[] = [];
    for (const dxYoke of [-0.042, 0.0, 0.042]) {
      const bx = rwBladeCx + yokeOffset + dxYoke;
      const archH = dxYoke === 0 ? 0.0046 : 0.0022;
      yokePts.push(evalRearGlassPt(bx / rwBladeHalfW, rwBladeT).addScaledVector(nRearGlass, rwOffsetM + archH));
    }
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildSweptStrip(yokePts, [[-0.0032, -0.0010], [0.0032, -0.0010], [0.0028, 0.0016], [-0.0028, 0.0016]], {
          upHint: [nRearGlass.x, nRearGlass.y, nRearGlass.z],
          capEnds: true,
        }),
        0x1e242e,
        'satin'
      )
    );
  }

  // S2-C.26B: RECORTE REAL DA TAMPA DO PORTA-MALAS DO GOL G1 (1 ÚNICA LINHA HORIZONTAL CONTÍNUA ACIMA DAS LANTERNAS):
  //   - Painel traseiro inferior entre lanternas (|x| >= 0.3435 m) e placa GLG-1993 (|x| <= 0.228 m) 100% liso e inteiriço (0 fendas verticais, 0 fenda inferior!)
  //   - 1 única fenda horizontal contínua de ponta a ponta em y = yTailTop + 0.008 m = 0.7080 m (espessura 3.2 mm = 0.0032 m)
  //   - Material preto fosco absoluto (#050608, 'deadMatte': rough 1.0, metal 0.0, envMap 0.0, clearcoat 0.0), offset +1.5 mm e polygonOffset(-2, -2)
  const evalHatchPt = (x: number, y: number): BeveledPatchEval => {
    const bow = hatchBow(x);
    return {
      pos: new THREE.Vector3(x, y, zRearPanel + bow),
      normal: new THREE.Vector3(x * 0.08, 0.05, 1).normalize(),
    };
  };
  const xLanternInner = 0.320;
  const yTailBot = 0.5142; // S3-V11C: -0.5 mm sob o avental inferior (0.51471 m) fechando fresta inferior da lanterna!
  const yTailTop = 0.6665; // S3-V11C: nivelado a ySideUpperStart (0.6669 m) sem degrau nem vazamento no canto lateral!
  const yHatchSeamCenter = 0.6830;                    // Mantido fixo em 0.6830 m sincronizado c/ shut-line e AO da tampa!
  const hatchSeamHalfH = 0.0000;                      // S2-C.35: 0.0 mm gap — tampa e painel inferior se unem sem fresta!
  const yHatchSeamBot = yHatchSeamCenter - hatchSeamHalfH; // 0.6830 m
  const yHatchSeamTop = yHatchSeamCenter + hatchSeamHalfH; // 0.6830 m
  const hHoleHalfW = 0.228, hHoleBot = 0.518, hHoleTop = 0.676; // S2-C.42: recesso placa baixado -18 mm (cy = 0.597 m)

  // S2-C.51: Degrau físico +11.0 mm (+Z) da tampa do porta-malas zerando rigorosamente nas 4 bordas soldadas (0.000 mm frestas, nonManifold = 0!)
  const HATCH_LID_RELIEF_MAX = 0.011;
  const hatchLidReliefZ = (x: number, y: number, yTop: number): number => {
    const absX = Math.abs(x);
    if (absX >= 0.598 || y <= yHatchSeamTop || y >= yTop) return 0;
    const vx = 1.0 - smoothstep(0.578, 0.598, absX);
    const vyBot = smoothstep(yHatchSeamTop, yHatchSeamTop + 0.009, y);
    const vyTop = 1.0 - smoothstep(yTop - 0.014, yTop, y);
    return HATCH_LID_RELIEF_MAX * vx * vyBot * vyTop;
  };
  const hatchLidVTable = [0.000, 0.028, 0.062, 0.095, 0.175, 0.340, 0.550, 0.760, 0.885, 1.000];

  // 1. Tampa superior inteiriça acima de y = 0.6830 m (S2-C.41 / S2-C.45 / S2-C.51: uSegs = 24 + vSegs = UPPER_ARCH_V_SEGS -> solda 0.000 mm nas 4 bordas!)
  paintParts.push(
    buildBeveledPatch(
      REAR_HATCH_U_SEGS,
      UPPER_ARCH_V_SEGS,
      (u, v) => {
        const idxU = Math.min(REAR_HATCH_U_SEGS, Math.max(0, Math.round(u * REAR_HATCH_U_SEGS)));
        const idxV = Math.min(UPPER_ARCH_V_SEGS, Math.max(0, Math.round(v * UPPER_ARCH_V_SEGS)));
        const xRef = evalRearHatchKnotX(xHatchTopEdgeRef, idxU);
        const yFoldHere = evalHatchTopYAtX(Math.abs(xRef), xHatchTopEdgeRef) - R_CHAMFER_REAR;
        // Nas bordas externas (idxU=0/24) preserva v linear 100% idêntico aos chanfros verticais laterais (0 T-junctions)!
        const warpBlend = idxU <= 0 || idxU >= REAR_HATCH_U_SEGS
          ? 0
          : idxU <= 3
            ? idxU / 4
            : idxU >= REAR_HATCH_U_SEGS - 3
              ? (REAR_HATCH_U_SEGS - idxU) / 4
              : 1;
        const vWarped = hatchLidVTable[idxV] ?? v;
        const vEff = THREE.MathUtils.lerp(v, vWarped, warpBlend);
        const y = THREE.MathUtils.lerp(yHatchSeamTop, yFoldHere, vEff);
        const xEdgeY = evalSideX(sRearPanel, y) - R_CHAMFER_REAR;
        const px = evalRearHatchKnotX(xEdgeY, idxU);
        const zRelief = hatchLidReliefZ(px, y, yFoldHere);
        const eps = 0.0005;
        const dzdx = (hatchLidReliefZ(px + eps, y, yFoldHere) - hatchLidReliefZ(px - eps, y, yFoldHere)) / (2 * eps);
        const yHi = Math.min(yFoldHere, y + eps);
        const yLo = Math.max(yHatchSeamTop, y - eps);
        const dzdy = (hatchLidReliefZ(px, yHi, yFoldHere) - hatchLidReliefZ(px, yLo, yFoldHere)) / Math.max(1e-5, yHi - yLo);
        return {
          pos: new THREE.Vector3(px, y, zRearPanel + hatchBow(px) + zRelief),
          normal: new THREE.Vector3(px * 0.08 - dzdx, 0.05 - dzdy, 1.0).normalize(),
        };
      },
      { bevelRadius: 0.002, returnDepth: 0.006, bevelEdges: { u0: false, u1: false, v0: false, v1: false }, outwardRef: [0, 0, 1] }
    )
  );

  // 2. Painel traseiro inferior 100% LISO e INTEIRIÇO (zero junções chanfradas extras abaixo da linha 0.708 m!)
  const evalRearNormal = (px: number) => new THREE.Vector3(px * 0.08, 0.05, 1).normalize();
  // 2a. Faixa inferior contínua abaixo das lanternas (sem quebra horizontal chanfrada em 0.525 m!)
  paintParts.push(
    lockAnalyticNormals(
      buildBeveledPatch(
        8,
        3,
        (u, v) => {
          const jStep = Math.min(3, Math.max(0, Math.round(v * 3)));
          const y = THREE.MathUtils.lerp(yMoldingTop, 0.652, (jStep / SIDE_PANEL_V_SEGS) / 0.44);
          const xEdgeY = evalSideX(sRearPanel, y) - R_CHAMFER_REAR;
          return evalHatchPt(THREE.MathUtils.lerp(-xEdgeY, xEdgeY, u), y);
        },
        { bevelRadius: 0.001, returnDepth: 0.006, bevelEdges: { u0: false, u1: false, v0: false, v1: false }, outwardRef: [0, 0, 1] }
      ),
      (px) => evalRearNormal(px),
      1.1
    )
  );
  // 2b. Painel central contínuo abaixo do recesso da placa entre lanternas (y = yTailBot .. hHoleBot)
  paintParts.push(
    lockAnalyticNormals(
      buildBeveledPatch(
        6,
        1,
        (u, v) => evalHatchPt(THREE.MathUtils.lerp(-xLanternInner, xLanternInner, u), THREE.MathUtils.lerp(yTailBot, hHoleBot, v)),
        { bevelRadius: 0.0015, returnDepth: 0.006, bevelEdges: { u0: false, u1: false, v0: false, v1: false }, outwardRef: [0, 0, 1] }
      ),
      (px) => evalRearNormal(px),
      0.45
    )
  );
  // 2c. Painéis laterais lisos e inteiriços ligando o recesso da placa (±0.228 m) direto às lanternas (±0.3435 m)
  for (const [xa, xb] of [
    [-xLanternInner, -hHoleHalfW],
    [hHoleHalfW, xLanternInner],
  ] as const) {
    paintParts.push(
      lockAnalyticNormals(
        buildBeveledPatch(2, 2, (u, v) => evalHatchPt(THREE.MathUtils.lerp(xa, xb, u), THREE.MathUtils.lerp(hHoleBot, hHoleTop, v)), {
          bevelRadius: 0.0015, returnDepth: 0.006, bevelEdges: { u0: false, u1: false, v0: false, v1: false }, outwardRef: [0, 0, 1],
        }),
        (px) => evalRearNormal(px),
        0.45
      )
    );
  }
  // 2d. Faixa lisa logo acima do recesso da placa (hHoleTop..yHatchSeamBot) e sobre as 2 lanternas (yTailTop..yHatchSeamBot)
  paintParts.push(
    lockAnalyticNormals(
      buildBeveledPatch(
        6,
        1,
        (u, v) => evalHatchPt(THREE.MathUtils.lerp(-xLanternInner, xLanternInner, u), THREE.MathUtils.lerp(hHoleTop, yHatchSeamBot, v)),
        { bevelRadius: 0.0015, returnDepth: 0.006, bevelEdges: { u0: false, u1: false, v0: false, v1: false }, outwardRef: [0, 0, 1] }
      ),
      (px) => evalRearNormal(px),
      0.45
    )
  );
  for (const side of [-1, 1] as const) {
    paintParts.push(
      lockAnalyticNormals(
        buildBeveledPatch(
          9,
          1,
          (u, v) => {
            const y = THREE.MathUtils.lerp(yTailTop, yHatchSeamBot, v);
            const xEdgeY = evalSideX(sRearPanel, y) - R_CHAMFER_REAR;
            const idxLocal = Math.min(9, Math.max(0, Math.round(u * 9)));
            const idxGlobal = side < 0 ? idxLocal : 15 + idxLocal;
            return evalHatchPt(evalRearHatchKnotX(xEdgeY, idxGlobal), y);
          },
          { bevelRadius: 0.0015, returnDepth: 0.006, bevelEdges: { u0: false, u1: false, v0: false, v1: false }, outwardRef: [0, 0, 1] }
        ),
        (px) => evalRearNormal(px),
        0.45
      )
    );
    // S2-C.39: Micro-chanfros verticais de canto traseiro r = 1.8 cm (uSegs = 3, vSegs = 6 acima) + Octante 3×SHOULDER_V_SEGS soldado 0.000 mm às 4 bordas!
    const yCornerSideBot = yQuarterTopOuter - R_CHAMFER_REAR; // 0.8468 m (exato fim inferior do chanfro do ombro!)
    const yCornerHatchFold = yHatchCornerTop - R_CHAMFER_REAR; // exato fim inferior de hatchTopFold na quina!
    const ySideUpperStart = evalUpperArchPatchY(yCornerSideBot, 0);
    // Chanfro vertical superior (S2-C.41: vSegs = UPPER_ARCH_V_SEGS -> nós idênticos à aba da lanterna em u=0 e à tampa superior em u=1!)
    paintParts.push(
      buildAnalyticMicroChamferStrip(
        3,
        UPPER_ARCH_V_SEGS,
        (u, v) => {
          const stepV = Math.min(UPPER_ARCH_V_SEGS, Math.max(0, Math.round(v * UPPER_ARCH_V_SEGS)));
          const ySideV = evalUpperArchPatchY(yCornerSideBot, stepV);
          const yRearV = THREE.MathUtils.lerp(yHatchSeamTop, yCornerHatchFold, stepV / UPPER_ARCH_V_SEGS);
          const y = THREE.MathUtils.lerp(ySideV, yRearV, u);
          const ang = u * (Math.PI * 0.5); // 0° = lateral traseira (sQuarterTopOuter), 90° = face traseira (sRearPanel)
          const xSideHere = evalSideX(sQuarterTopOuter, y);
          const xRearHere = evalSideX(sRearPanel, y) - R_CHAMFER_REAR;
          const zRearHere = zRearPanel + hatchBow(xRearHere);
          const x = side * (xRearHere + Math.cos(ang) * (xSideHere - xRearHere));
          const z = zQuarterTopOuter + Math.sin(ang) * (zRearHere - zQuarterTopOuter);
          const nSide = evalBodySideNormal(sQuarterTopOuter, y, side);
          const nRear = new THREE.Vector3(side * xRearHere * 0.08, 0.05, 1.0).normalize();
          const normal = slerpNormal(nSide, nRear, u);
          return { pos: new THREE.Vector3(x, y, z), normal };
        },
        [side * 0.70, 0.06, 0.71]
      )
    );
    // S3-V11C: Leque triangular NÃO-DEGENERADO de fechamento do canto (substitui micro-faixa colapsada u=0 com área 0!)
    // Solda 0.000 mm o vértice lateral (u=0, ySideUpperStart=0.6669) à faixa traseira (u=1, yTailTop=0.6665..yHatchSeamBot=0.6830)
    {
      const evalCornerPt = (u: number, y: number): { pos: THREE.Vector3; normal: THREE.Vector3 } => {
        const ang = u * (Math.PI * 0.5);
        const xSideHere = evalSideX(sQuarterTopOuter, y);
        const xRearHere = evalSideX(sRearPanel, y) - R_CHAMFER_REAR;
        const zRearHere = zRearPanel + hatchBow(xRearHere);
        const x = side * (xRearHere + Math.cos(ang) * (xSideHere - xRearHere));
        const z = zQuarterTopOuter + Math.sin(ang) * (zRearHere - zQuarterTopOuter);
        const nSide = evalBodySideNormal(sQuarterTopOuter, y, side);
        const nRear = new THREE.Vector3(side * xRearHere * 0.08, 0.05, 1.0).normalize();
        return { pos: new THREE.Vector3(x, y, z), normal: slerpNormal(nSide, nRear, u) };
      };
      const cPos: number[] = [];
      const cNrm: number[] = [];
      const cUvs: number[] = [];
      const cIdx: number[] = [];
      const pushV = (p: THREE.Vector3, n: THREE.Vector3, u: number, v: number): number => {
        const id = cPos.length / 3;
        cPos.push(p.x, p.y, p.z);
        cNrm.push(n.x, n.y, n.z);
        cUvs.push(u, v);
        return id;
      };
      const pushTri = (a: number, b: number, c: number) => {
        const pA = new THREE.Vector3(cPos[a * 3], cPos[a * 3 + 1], cPos[a * 3 + 2]);
        const pB = new THREE.Vector3(cPos[b * 3], cPos[b * 3 + 1], cPos[b * 3 + 2]);
        const pC = new THREE.Vector3(cPos[c * 3], cPos[c * 3 + 1], cPos[c * 3 + 2]);
        const avgN = new THREE.Vector3(
          cNrm[a * 3] + cNrm[b * 3] + cNrm[c * 3],
          cNrm[a * 3 + 1] + cNrm[b * 3 + 1] + cNrm[c * 3 + 1],
          cNrm[a * 3 + 2] + cNrm[b * 3 + 2] + cNrm[c * 3 + 2]
        );
        const triN = pB.sub(pA).cross(pC.sub(pA));
        if (triN.dot(avgN) >= 0) cIdx.push(a, b, c);
        else cIdx.push(a, c, b);
      };
      const apex = evalCornerPt(0, ySideUpperStart);
      const vApex = pushV(apex.pos, apex.normal, 0, 0.5);
      const botIds: number[] = [];
      const topIds: number[] = [];
      for (let k = 1; k <= 3; k++) {
        const u = k / 3;
        const bPt = evalCornerPt(u, THREE.MathUtils.lerp(ySideUpperStart, yTailTop, u));
        const tPt = evalCornerPt(u, THREE.MathUtils.lerp(ySideUpperStart, yHatchSeamBot, u));
        botIds.push(pushV(bPt.pos, bPt.normal, u, 0));
        topIds.push(pushV(tPt.pos, tPt.normal, u, 1));
      }
      pushTri(vApex, botIds[0], topIds[0]);
      for (let k = 0; k < 2; k++) {
        pushTri(botIds[k], botIds[k + 1], topIds[k + 1]);
        pushTri(botIds[k], topIds[k + 1], topIds[k]);
      }
      const cornerCapGeo = new THREE.BufferGeometry();
      cornerCapGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cPos), 3));
      cornerCapGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(cNrm), 3));
      cornerCapGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cUvs), 2));
      cornerCapGeo.setIndex(new THREE.BufferAttribute(new Uint16Array(cIdx), 1));
      paintParts.push(cornerCapGeo);
    }
    // Chanfro vertical inferior abaixo da lanterna
    paintParts.push(
      buildAnalyticMicroChamferStrip(
        3,
        3,
        (u, v) => {
          const jStep = Math.min(3, Math.max(0, Math.round(v * 3)));
          const y = THREE.MathUtils.lerp(yMoldingTop, 0.652, (jStep / SIDE_PANEL_V_SEGS) / 0.44);
          const ang = u * (Math.PI * 0.5);
          const xSideHere = evalSideX(sQuarterTopOuter, y);
          const xRearHere = evalSideX(sRearPanel, y) - R_CHAMFER_REAR;
          const zRearHere = zRearPanel + hatchBow(xRearHere);
          const x = side * (xRearHere + Math.cos(ang) * (xSideHere - xRearHere));
          const z = zQuarterTopOuter + Math.sin(ang) * (zRearHere - zQuarterTopOuter);
          const nSide = evalBodySideNormal(sQuarterTopOuter, y, side);
          const nRear = new THREE.Vector3(side * xRearHere * 0.08, 0.05, 1.0).normalize();
          const normal = slerpNormal(nSide, nRear, u);
          return { pos: new THREE.Vector3(x, y, z), normal };
        },
        [side * 0.70, 0.06, 0.71]
      )
    );
    // Octante esférico 3×SHOULDER_V_SEGS soldado 0.000 mm às 4 bordas: Coluna C (v=0), ombro traseiro (u=0), chanfro vertical (v=1) e chanfro da tampa (u=1)!
    const xCornerHatchTop = evalSideX(sRearPanel, yHatchCornerTop) - R_CHAMFER_REAR;
    const zCornerHatchTop = zRearPanel + hatchBow(xCornerHatchTop) - R_CHAMFER_REAR;
    const xCornerHatchBot = evalSideX(sRearPanel, yCornerHatchFold) - R_CHAMFER_REAR;
    const zCornerHatchBot = zRearPanel + hatchBow(xCornerHatchBot);
    const xCornerSideBot = evalSideX(sQuarterTopOuter, yCornerSideBot);
    const octantTopYs = [yQuarterTopOuter, yQuarterTopOuter + 0.0022, yQuarterTopOuter + 0.0036, yHatchCornerTop];
    paintParts.push(
      buildAnalyticMicroChamferStrip(
        3,
        SHOULDER_V_SEGS,
        (u, v) => {
          const el = v * (Math.PI * 0.5);
          const angTop = u * (Math.PI * 0.5);
          const idxU = Math.min(3, Math.max(0, Math.round(u * 3)));
          // Borda superior (v=0): coincide 0.000 mm com botChamferPts[0..3] (u=0 -> ombro, u=1 -> tampa)!
          const pTopX = side * THREE.MathUtils.lerp(xQuarterTopOuter, xCornerHatchTop, u);
          const pTopY = octantTopYs[idxU];
          const pTopZ = THREE.MathUtils.lerp(zQuarterTopOuter, zCornerHatchTop, u);
          // Borda inferior (v=1): coincide 0.000 mm com topo do chanfro vertical (u=0 -> xCornerSideBot/yCornerSideBot/zQuarterTopOuter, u=1 -> xCornerHatchBot/yCornerHatchFold/zCornerHatchBot)!
          const pBotX = side * (xCornerHatchBot + Math.cos(angTop) * (xCornerSideBot - xCornerHatchBot));
          const pBotY = THREE.MathUtils.lerp(yCornerSideBot, yCornerHatchFold, u);
          const pBotZ = zQuarterTopOuter + Math.sin(angTop) * (zCornerHatchBot - zQuarterTopOuter);
          const sEl = Math.sin(el);
          const cEl = Math.cos(el);
          const y = pBotY + cEl * (pTopY - pBotY);
          const xBlend = pTopX + sEl * (pBotX - pTopX);
          const zBlend = pTopZ + sEl * (pBotZ - pTopZ);
          const xHatchExact = side * (evalSideX(sRearPanel, y) - R_CHAMFER_REAR);
          const zHatchExact = zRearPanel + hatchBow(xHatchExact) - R_CHAMFER_REAR + sEl * R_CHAMFER_REAR;
          const x = u > 0.999 ? xHatchExact : xBlend;
          const z = u > 0.999 ? zHatchExact : zBlend;
          const normal = new THREE.Vector3(side * sEl * Math.cos(angTop), cEl * 0.92 + 0.08, sEl * Math.sin(angTop)).normalize();
          return { pos: new THREE.Vector3(x, y, z), normal };
        },
        [side * 0.57, 0.58, 0.58]
      )
    );
  }
  // S2-C.38: 100% das faixas internas planas a -3 mm (paintSealParts) removidas — todas as costuras externas soldadas sem auto-sobreposição!
  // Cavidade profunda (-3.3 cm) para placa traseira GLG-1993 — lipThickness: 0 + cz estritamente recuado -> 0.0 mm de sobra nos cantos!
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildRecessedCavity({
        cx: 0,
        cy: 0.597,
        cz: zRearPanel + 0.0115,
        width: hHoleHalfW * 2,
        height: hHoleTop - hHoleBot,
        depth: 0.033,
        wallBevel: 0.005,
        facing: '+z',
        lipThickness: 0,
      }),
      coreDarkHex,
      'matte'
    )
  );

  // S2-C.42 / S2-C.51: Fechadura real do porta-malas acompanhando degrau físico +11.0 mm (+Z) da tampa (x = 0.000 m, y = 0.712 m)
  const tLockBtn = new THREE.CylinderGeometry(0.019, 0.020, 0.012, 18);
  tLockBtn.rotateX(Math.PI * 0.5);
  tLockBtn.translate(0, 0.712, zRearPanel + 0.020 + HATCH_LID_RELIEF_MAX);
  saiaTrimParts.push(tagSaiaTrimPart(tLockBtn, 0x14171d, 'satin'));
  const tLockCyl = new THREE.CylinderGeometry(0.009, 0.009, 0.006, 14);
  tLockCyl.rotateX(Math.PI * 0.5);
  tLockCyl.translate(0, 0.712, zRearPanel + 0.027 + HATCH_LID_RELIEF_MAX);
  frontOpticsParts.push(setGeometryUvRect(tLockCyl, 0.26, 0.26, 0.49, 0.49));
  saiaTrimParts.push(
    tagSaiaTrimPart(
      buildChamferedPrismBounds(-0.0014, 0.0014, 0.706, 0.718, zRearPanel + 0.028 + HATCH_LID_RELIEF_MAX, zRearPanel + 0.031 + HATCH_LID_RELIEF_MAX, 0.0004),
      coreDarkHex,
      'matte'
    )
  );

  // S2-C.43 / S2-C.50: AEROFÓLIO GTI SUAVIZADO (12 pontos: nariz arredondado r≈5 mm + borda de fuga chanfrada 3 mm + chanfro 2.5 mm nas pontas ±xSpoilerHalf, 4 pedestais intactos!)
  const xSpoilerHalf = xGlassBotHalf - 0.008;
  const xSpoilerTipChamfer = 0.0025;
  const xSpoilerMainHalf = xSpoilerHalf - xSpoilerTipChamfer;
  const airfoilProf: Pt2[] = [
    [-0.022, -0.006],  // 0: base frontal pós-raio
    [0.026, -0.001],   // 1: barriga inferior sólida preservada
    [0.081, 0.004],    // 2: início chanfro inferior borda de fuga (3 mm)
    [0.084, 0.007],    // 3: base traseira chanfrada
    [0.084, 0.039],    // 4: topo traseiro chanfrado (3 mm)
    [0.081, 0.042],    // 5: crista borda de fuga (altura 38 mm preservada!)
    [0.052, 0.038],    // 6: dorso traseiro suave
    [0.018, 0.031],    // 7: dorso central
    [-0.022, 0.021],   // 8: início nariz arredondado topo (r ≈ 5 mm)
    [-0.0268, 0.0165], // 9: arco superior nariz
    [-0.028, 0.0065],  // 10: ponta frontal arredondada
    [-0.0268, -0.0028], // 11: arco inferior nariz
  ];
  const wingPts: THREE.Vector3[] = [];
  for (let k = 0; k <= 12; k++) {
    const t = (k / 12) * 2 - 1;
    const xW = t * xSpoilerMainHalf;
    wingPts.push(new THREE.Vector3(xW, 0.855 + (1 - t * t) * 0.004, sToZ(sRearPanel) + hatchBow(xW) + 0.018));
  }
  saiaTrimParts.push(
    tagSaiaTrimPart(buildSweptStrip(wingPts, airfoilProf, { upHint: [0, 1, 0], capEnds: false }), 0x111318, 'grilleSlat')
  );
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
    const nProf = airfoilProf.length;
    const pos: number[] = [];
    const nrm: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];
    const outerPts: THREE.Vector3[] = [];
    const innerPts: THREE.Vector3[] = [];
    const radNormals: THREE.Vector3[] = [];
    for (let j = 0; j < nProf; j++) {
      const [px, py] = airfoilProf[j];
      const vOut = new THREE.Vector3(
        P.x + R.x * px + U.x * py,
        P.y + R.y * px + U.y * py,
        P.z + R.z * px + U.z * py
      );
      const dx = px - cx;
      const dy = py - cy;
      const dLen = Math.hypot(dx, dy) || 1;
      const pxIn = px - (dx / dLen) * xSpoilerTipChamfer;
      const pyIn = py - (dy / dLen) * xSpoilerTipChamfer;
      const vIn = new THREE.Vector3(
        P.x + side * xSpoilerTipChamfer + R.x * pxIn + U.x * pyIn,
        P.y + R.y * pxIn + U.y * pyIn,
        P.z + R.z * pxIn + U.z * pyIn
      );
      const rOut = new THREE.Vector3(
        R.x * (dx / dLen) + U.x * (dy / dLen),
        R.y * (dx / dLen) + U.y * (dy / dLen),
        R.z * (dx / dLen) + U.z * (dy / dLen)
      ).normalize();
      outerPts.push(vOut);
      innerPts.push(vIn);
      radNormals.push(rOut);
    }
    // Anel chanfrado 2.5 mm (0..nProf-1 = borda externa da asa, nProf..2*nProf-1 = borda recuada na ponta)
    for (let j = 0; j < nProf; j++) {
      const nCh = radNormals[j].clone().multiplyScalar(0.7071).addScaledVector(outDir, 0.7071).normalize();
      const [px, py] = airfoilProf[j];
      pos.push(outerPts[j].x, outerPts[j].y, outerPts[j].z);
      nrm.push(nCh.x, nCh.y, nCh.z);
      uvs.push(0.5 + px * 5, 0.5 + py * 10);
    }
    for (let j = 0; j < nProf; j++) {
      const nCh = radNormals[j].clone().multiplyScalar(0.45).addScaledVector(outDir, 0.89).normalize();
      const [px, py] = airfoilProf[j];
      pos.push(innerPts[j].x, innerPts[j].y, innerPts[j].z);
      nrm.push(nCh.x, nCh.y, nCh.z);
      uvs.push(0.5 + px * 5, 0.5 + py * 10);
    }
    for (let j = 0; j < nProf; j++) {
      const jN = (j + 1) % nProf;
      const a = j, b = jN, c = nProf + j, d = nProf + jN;
      const e1 = new THREE.Vector3().subVectors(outerPts[jN], outerPts[j]);
      const e2 = new THREE.Vector3().subVectors(innerPts[j], outerPts[j]);
      const expected = radNormals[j].clone().add(outDir);
      if (e1.cross(e2).dot(expected) >= 0) idx.push(a, b, d, a, d, c);
      else idx.push(a, c, d, a, d, b);
    }
    // Tampa plana fechando a face recuada da ponta (CCW em outDir)
    const cBase = 2 * nProf;
    const cWorld = new THREE.Vector3(
      P.x + side * xSpoilerTipChamfer + R.x * cx + U.x * cy,
      P.y + R.y * cx + U.y * cy,
      P.z + R.z * cx + U.z * cy
    );
    pos.push(cWorld.x, cWorld.y, cWorld.z);
    nrm.push(outDir.x, outDir.y, outDir.z);
    uvs.push(0.5, 0.5);
    for (let j = 0; j < nProf; j++) {
      const [px, py] = airfoilProf[j];
      pos.push(innerPts[j].x, innerPts[j].y, innerPts[j].z);
      nrm.push(outDir.x, outDir.y, outDir.z);
      uvs.push(0.5 + px * 5, 0.5 + py * 10);
    }
    for (let j = 0; j < nProf; j++) {
      const i0 = cBase + 1 + j;
      const i1 = cBase + 1 + ((j + 1) % nProf);
      const e0 = new THREE.Vector3().subVectors(innerPts[j], cWorld);
      const e1 = new THREE.Vector3().subVectors(innerPts[(j + 1) % nProf], cWorld);
      if (e0.cross(e1).dot(outDir) >= 0) idx.push(cBase, i0, i1);
      else idx.push(cBase, i1, i0);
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
    saiaTrimParts.push(tagSaiaTrimPart(buildSpoilerEndCap(side), 0x111318, 'grilleSlat'));
  }
  // 4 pedestais pretos finos (espessura 16 mm, prof. 48 mm, y = 0.794..0.859 m): 2 externos em ±(xSpoilerHalf - 0.028) e 2 internos em ±0.235 m (S2-C.49!)
  const spoilerPedestalXs = [-(xSpoilerHalf - 0.028), -0.235, 0.235, xSpoilerHalf - 0.028];
  for (const xPed of spoilerPedestalXs) {
    const bowPed = hatchBow(xPed);
    saiaTrimParts.push(
      tagSaiaTrimPart(
        buildChamferedPrismBounds(
          xPed - 0.008,
          xPed + 0.008,
          0.794,
          0.859,
          sToZ(sRearPanel) + bowPed - 0.018,
          sToZ(sRearPanel) + bowPed + 0.030,
          0.003
        ),
        0x111318,
        'grilleSlat'
      )
    );
  }

  // ==========================================================================
  // S2-C.48 — VEDAÇÃO HERMÉTICA DA CABINE (6 VÃOS FECHADOS, FRONTSIDE PARA DENTRO, RECUO >= 25 MM)
  //           + COCKPIT ESPORTIVO RECARO GTI 1993 (0 DRAW CALLS EXTRAS EM cad_saiaAndTrim!)
  // ==========================================================================
  {
    const rTubCabin = arch.archRadiusM + 0.004; // 0.316 m
    const rDomeCabin = rTubCabin + 0.008;       // 0.324 m (+8 mm livre fora da caixa de roda traseira!)
    const xOutWellCabin = halfWDoor - 0.036;    // 0.766 m
    const xInWellCabin = Math.min(arch.xWellInner, xOutWellCabin - 0.26); // 0.447 m
    const xWheelDomeInner = xInWellCabin - 0.010; // 0.437 m (10 mm interno à parede de fundo da caixa!)
    const sealDarkHex = 0x080a0e;
    const trimInteriorHex = 0x161a21;
    const sShelfFront = -0.940;
    const sShelfRear = sRearPanel + 0.040; // S2-C.49: -1.788 m (paramétrico >= 40 mm à frente de sRearPanel!)
    const zShelfRear = sToZ(sShelfRear);   // === zRearPanel - 0.040 m

    // 1A) Tampão Traseiro (Parcel Shelf) esculpido fechado de ponta a ponta (10 estações em s, |x| = evalSideX - 36 mm, Y ∈ [0.764, 0.788])
    {
      const shelfSegs = 10;
      const yShelfBot = 0.764;
      const yShelfTop = 0.788;
      const shelfW = (s: number): number => evalSideX(s, yShelfTop) - 0.036;
      // Topo (+Y) e fundo (-Y)
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildAnalyticMicroChamferStrip(
            2,
            shelfSegs,
            (u, v) => {
              const s = THREE.MathUtils.lerp(sShelfFront, sShelfRear, v);
              const hw = shelfW(s);
              return { pos: new THREE.Vector3(THREE.MathUtils.lerp(-hw, hw, u), yShelfTop, sToZ(s)), normal: new THREE.Vector3(0, 1, 0) };
            },
            [0, 1, 0]
          ),
          trimInteriorHex,
          'interior'
        ),
        tagSaiaTrimPart(
          buildAnalyticMicroChamferStrip(
            2,
            shelfSegs,
            (u, v) => {
              const s = THREE.MathUtils.lerp(sShelfFront, sShelfRear, v);
              const hw = shelfW(s);
              return { pos: new THREE.Vector3(THREE.MathUtils.lerp(-hw, hw, u), yShelfBot, sToZ(s)), normal: new THREE.Vector3(0, -1, 0) };
            },
            [0, -1, 0]
          ),
          sealDarkHex,
          'deadMatte'
        ),
        // Borda frontal (s = -0.940, normal -Z) e traseira (s = -1.740, normal +Z)
        tagSaiaTrimPart(
          buildAnalyticMicroChamferStrip(
            2,
            1,
            (u, v) => {
              const hw = shelfW(sShelfFront);
              return {
                pos: new THREE.Vector3(THREE.MathUtils.lerp(-hw, hw, u), THREE.MathUtils.lerp(yShelfBot, yShelfTop, v), sToZ(sShelfFront)),
                normal: new THREE.Vector3(0, 0, -1),
              };
            },
            [0, 0, -1]
          ),
          trimInteriorHex,
          'interior'
        ),
        tagSaiaTrimPart(
          buildAnalyticMicroChamferStrip(
            2,
            1,
            (u, v) => {
              const hw = shelfW(sShelfRear);
              return {
                pos: new THREE.Vector3(THREE.MathUtils.lerp(-hw, hw, u), THREE.MathUtils.lerp(yShelfBot, yShelfTop, v), zShelfRear),
                normal: new THREE.Vector3(0, 0, 1),
              };
            },
            [0, 0, 1]
          ),
          sealDarkHex,
          'deadMatte'
        )
      );
      // Bordas laterais do tampão fechando o volume sólido
      for (const side of [-1, 1] as const) {
        saiaTrimParts.push(
          tagSaiaTrimPart(
            buildAnalyticMicroChamferStrip(
              shelfSegs,
              1,
              (u, v) => {
                const s = THREE.MathUtils.lerp(sShelfFront, sShelfRear, u);
                return {
                  pos: new THREE.Vector3(side * shelfW(s), THREE.MathUtils.lerp(yShelfBot, yShelfTop, v), sToZ(s)),
                  normal: new THREE.Vector3(side, 0, 0),
                };
              },
              [side, 0, 0]
            ),
            sealDarkHex,
            'deadMatte'
          )
        );
      }
      // 2 relevos sutis de alto-falantes 6×9" recuados/grelhados (x = ±0.34, s = -1.32, +6 mm acima do tampão)
      for (const sxSpk of [-0.34, 0.34]) {
        saiaTrimParts.push(
          tagSaiaTrimPart(
            buildChamferedPrismBounds(sxSpk - 0.105, sxSpk + 0.105, yShelfTop - 0.001, yShelfTop + 0.006, sToZ(-1.25), sToZ(-1.39), 0.003),
            0x101318,
            'satin'
          ),
          tagSaiaTrimPart(
            buildChamferedPrismBounds(sxSpk - 0.088, sxSpk + 0.088, yShelfTop + 0.004, yShelfTop + 0.007, sToZ(-1.27), sToZ(-1.37), 0.0015),
            0x1c212a,
            'satin'
          )
        );
      }
    }

    // 1B) Saia/lábio inclinado de vedação sob a borracha inferior do vigia ('deadMatte', normal -Z/+Y, recuo >= 26 mm em -nRearGlass e >= 40 mm de zRearPanel!)
    {
      const lipU = 14;
      const lipV = 2;
      const evalRearLipPt = (u: number, v: number): BeveledPatchEval => {
        const xFrac = THREE.MathUtils.lerp(-0.98, 0.98, u);
        const hwRear = evalSideX(sShelfRear, 0.788) - 0.036;
        const p0 = new THREE.Vector3(xFrac * hwRear, 0.784, zShelfRear);
        const pMid = evalRearGlassPt(xFrac, 0.055).addScaledVector(nRearGlass, -0.026);
        pMid.z = Math.min(pMid.z, zRearPanel - 0.040);
        const pTop = evalRearGlassPt(xFrac, 0.085).addScaledVector(nRearGlass, -0.026);
        pTop.z = Math.min(pTop.z, zRearPanel - 0.040);
        const pos = v <= 0.5
          ? p0.clone().lerp(pMid, v * 2)
          : pMid.clone().lerp(pTop, (v - 0.5) * 2);
        return {
          pos,
          normal: new THREE.Vector3(0, 0.36, -0.93).normalize(),
        };
      };
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildAnalyticMicroChamferStrip(lipU, lipV, evalRearLipPt, [0, 0.36, -0.93]),
          sealDarkHex,
          'deadMatte'
        )
      );
    }

    // 1C) Parede traseira interna da mala (bulkhead traseiro: Y ∈ [0.215, 0.788], z = zRearPanel - 0.042, normal -Z) + ponte do assoalho traseiro
    {
      const zBulk = zRearPanel - 0.042;
      const sBulk = arch.zMidWB - zBulk;
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildAnalyticMicroChamferStrip(
            6,
            6,
            (u, v) => {
              const y = THREE.MathUtils.lerp(0.215, 0.788, v);
              const hw = evalSideX(sBulk, Math.max(Y_KIT_TOP, y)) - 0.040;
              return {
                pos: new THREE.Vector3(THREE.MathUtils.lerp(-hw, hw, u), y, zBulk),
                normal: new THREE.Vector3(0, 0, -1),
              };
            },
            [0, 0, -1]
          ),
          sealDarkHex,
          'deadMatte'
        ),
        // Ponte contínua do assoalho traseiro (L4056 para em zRearPanel - 0.060) até o bulkhead (zRearPanel - 0.042)
        tagSaiaTrimPart(
          buildChamferedPrismBounds(
            -(evalSideX(sBulk, Y_KIT_TOP) - 0.044),
            evalSideX(sBulk, Y_KIT_TOP) - 0.044,
            0.215,
            0.242,
            zRearPanel - 0.090,
            zBulk,
            0.004
          ),
          sealDarkHex,
          'deadMatte'
        )
      );
    }

    // 2) Forros Laterais Completos (Door Cards + Quarter Trim Panels + Ombreira + Soleira + Caixas de Roda Internas + Relevo Door Card)
    const evalTrimEnvX = (s: number, y: number, side: -1 | 1): number => {
      const yBelt = evalBeltY(s);
      if (y <= yBelt) return evalSideX(s, Math.max(Y_KIT_TOP, y));
      return Math.min(evalSideX(s, yBelt), Math.abs(evalGreenhouseSide(s, y, side).x));
    };
    const sTrimFront = 0.760;
    const sTrimRear = sShelfRear; // ≈ -1.740
    const sDoorLoEnd = -0.800;
    const sRearLoStart = -1.540;
    for (const side of [-1, 1] as const) {
      // 2A) Faixa superior contínua (s ∈ [+0.760, -1.740], y ∈ [0.625, evalBeltY(s) + 0.012], recuo >= 38 mm da chapa externa!)
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildAnalyticMicroChamferStrip(
            20,
            4,
            (u, v) => {
              const s = THREE.MathUtils.lerp(sTrimFront, sTrimRear, u);
              const y = THREE.MathUtils.lerp(0.625, evalBeltY(s) + 0.012, v);
              const xAbs = evalTrimEnvX(s, y, side) - 0.038;
              return { pos: new THREE.Vector3(side * xAbs, y, sToZ(s)), normal: new THREE.Vector3(-side, 0, 0) };
            },
            [-side, 0, 0]
          ),
          trimInteriorHex,
          'interior'
        ),
        // 2B) Ombreira horizontal superior (window sill ledge, y = evalBeltY(s) + 0.010, recuo -38 mm -> -28 mm, >= 8 mm atrás da canaleta do vidro!)
        tagSaiaTrimPart(
          buildAnalyticMicroChamferStrip(
            20,
            1,
            (u, v) => {
              const s = THREE.MathUtils.lerp(sTrimFront, sTrimRear, u);
              const y = evalBeltY(s) + 0.010;
              const xBase = evalTrimEnvX(s, y, side);
              const xAbs = THREE.MathUtils.lerp(xBase - 0.038, xBase - 0.028, v);
              return {
                pos: new THREE.Vector3(side * xAbs, y, sToZ(s)),
                normal: new THREE.Vector3(-side * 0.25, 0.97, 0).normalize(),
              };
            },
            [-side * 0.25, 0.97, 0]
          ),
          0x101318,
          'satin'
        ),
        // 2C) Faixa inferior da porta (s ∈ [+0.760, -0.800], y ∈ [0.210, 0.630], 100% livre das caixas de roda, recuo >= 42 mm!)
        tagSaiaTrimPart(
          buildAnalyticMicroChamferStrip(
            12,
            4,
            (u, v) => {
              const s = THREE.MathUtils.lerp(sTrimFront, sDoorLoEnd, u);
              const y = THREE.MathUtils.lerp(0.210, 0.630, v);
              const xAbs = evalSideX(s, Math.max(Y_KIT_TOP, y)) - 0.042;
              return { pos: new THREE.Vector3(side * xAbs, y, sToZ(s)), normal: new THREE.Vector3(-side, 0, 0) };
            },
            [-side, 0, 0]
          ),
          trimInteriorHex,
          'interior'
        ),
        // Saia de soleira interna inclinada fechando o vão de 30 mm entre assoalho central (0.66) e forro inferior (~0.74)
        tagSaiaTrimPart(
          buildAnalyticMicroChamferStrip(
            12,
            1,
            (u, v) => {
              const s = THREE.MathUtils.lerp(sTrimFront, sDoorLoEnd, u);
              const xOut = evalSideX(s, Y_KIT_TOP) - 0.042;
              const xAbs = THREE.MathUtils.lerp(0.630, xOut, v);
              const y = THREE.MathUtils.lerp(0.215, 0.280, v);
              return {
                pos: new THREE.Vector3(side * xAbs, y, sToZ(s)),
                normal: new THREE.Vector3(-side * 0.52, 0.85, 0).normalize(),
              };
            },
            [-side * 0.52, 0.85, 0]
          ),
          sealDarkHex,
          'deadMatte'
        ),
        // 2D) Faixa inferior traseira atrás do arco (s ∈ [-1.540, -1.740], y ∈ [0.215, 0.630]) + soleira da mala
        tagSaiaTrimPart(
          buildAnalyticMicroChamferStrip(
            4,
            4,
            (u, v) => {
              const s = THREE.MathUtils.lerp(sRearLoStart, sTrimRear, u);
              const y = THREE.MathUtils.lerp(0.215, 0.630, v);
              const xAbs = evalSideX(s, Math.max(Y_KIT_TOP, y)) - 0.042;
              return { pos: new THREE.Vector3(side * xAbs, y, sToZ(s)), normal: new THREE.Vector3(-side, 0, 0) };
            },
            [-side, 0, 0]
          ),
          sealDarkHex,
          'deadMatte'
        ),
        tagSaiaTrimPart(
          buildAnalyticMicroChamferStrip(
            4,
            1,
            (u, v) => {
              const s = THREE.MathUtils.lerp(sRearLoStart, sTrimRear, u);
              const xOut = evalSideX(s, Y_KIT_TOP) - 0.042;
              const xAbs = THREE.MathUtils.lerp(0.595, xOut, v);
              const y = THREE.MathUtils.lerp(0.215, 0.255, v);
              return {
                pos: new THREE.Vector3(side * xAbs, y, sToZ(s)),
                normal: new THREE.Vector3(-side * 0.35, 0.94, 0).normalize(),
              };
            },
            [-side * 0.35, 0.94, 0]
          ),
          sealDarkHex,
          'deadMatte'
        )
      );

      // 2E) Fechamento estanque ao redor da caixa de roda traseira (s ∈ [-0.800, -1.540]):
      //     Parede lateral acima do domo + domo cilíndrico em rDomeCabin = rTub + 8 mm + fechamento interno em xWheelDomeInner = xInWell - 10 mm!
      const evalRearArchRoofY = (s: number): number => {
        const ds = Math.abs(s - sRearAxle);
        if (ds >= rDomeCabin) return 0.215;
        return arch.archCenterY + Math.sqrt(Math.max(0, rDomeCabin * rDomeCabin - ds * ds));
      };
      saiaTrimParts.push(
        // Parede lateral acima da curva da caixa de roda traseira (yArchRoof(s) .. 0.630)
        tagSaiaTrimPart(
          buildAnalyticMicroChamferStrip(
            16,
            2,
            (u, v) => {
              const s = THREE.MathUtils.lerp(sDoorLoEnd, sRearLoStart, u);
              const yLo = evalRearArchRoofY(s);
              const y = THREE.MathUtils.lerp(yLo, 0.630, v);
              const xAbs = evalSideX(s, Math.max(Y_KIT_TOP, y)) - 0.042;
              return { pos: new THREE.Vector3(side * xAbs, y, sToZ(s)), normal: new THREE.Vector3(-side, 0, 0) };
            },
            [-side, 0, 0]
          ),
          sealDarkHex,
          'deadMatte'
        ),
        // Casca superior cilíndrica da caixa de roda interna (xWheelDomeInner -> parede lateral, normal apontando para fora do cubo / dentro da mala!)
        tagSaiaTrimPart(
          buildAnalyticMicroChamferStrip(
            18,
            2,
            (u, v) => {
              const ang = u * Math.PI; // 0 = frente da caixa, PI = trás da caixa
              const s = sRearAxle + Math.cos(ang) * rDomeCabin;
              const y = Math.max(0.215, arch.archCenterY + Math.sin(ang) * rDomeCabin);
              const xOut = evalSideX(s, Math.max(Y_KIT_TOP, y)) - 0.042;
              const xAbs = THREE.MathUtils.lerp(xWheelDomeInner, xOut, v);
              return {
                pos: new THREE.Vector3(side * xAbs, y, sToZ(s)),
                normal: new THREE.Vector3(0, Math.sin(ang), -Math.cos(ang)).normalize(),
              };
            },
            [0, 1, 0]
          ),
          sealDarkHex,
          'deadMatte'
        ),
        // Tampas verticais frontal/traseira da saia do domo abaixo de archCenterY (y = 0.215..archCenterY)
        tagSaiaTrimPart(
          buildAnalyticMicroChamferStrip(
            1,
            1,
            (u, v) => {
              const sF = sRearAxle + rDomeCabin;
              const xOut = evalSideX(sF, Y_KIT_TOP) - 0.042;
              return {
                pos: new THREE.Vector3(side * THREE.MathUtils.lerp(xWheelDomeInner, xOut, u), THREE.MathUtils.lerp(0.215, arch.archCenterY, v), sToZ(sF)),
                normal: new THREE.Vector3(0, 0, -1),
              };
            },
            [0, 0, -1]
          ),
          sealDarkHex,
          'deadMatte'
        ),
        tagSaiaTrimPart(
          buildAnalyticMicroChamferStrip(
            1,
            1,
            (u, v) => {
              const sR = sRearAxle - rDomeCabin;
              const xOut = evalSideX(sR, Y_KIT_TOP) - 0.042;
              return {
                pos: new THREE.Vector3(side * THREE.MathUtils.lerp(xWheelDomeInner, xOut, u), THREE.MathUtils.lerp(0.215, arch.archCenterY, v), sToZ(sR)),
                normal: new THREE.Vector3(0, 0, 1),
              };
            },
            [0, 0, 1]
          ),
          sealDarkHex,
          'deadMatte'
        ),
        // Parede interna lateral do domo em |x| = xWheelDomeInner (437 mm, 10 mm livre de xInWell, voltada para dentro da mala!)
        tagSaiaTrimPart(
          buildAnalyticMicroChamferStrip(
            16,
            2,
            (u, v) => {
              const s = THREE.MathUtils.lerp(sRearAxle + rDomeCabin, sRearAxle - rDomeCabin, u);
              const yTop = evalRearArchRoofY(s);
              const y = THREE.MathUtils.lerp(0.215, yTop, v);
              return { pos: new THREE.Vector3(side * xWheelDomeInner, y, sToZ(s)), normal: new THREE.Vector3(-side, 0, 0) };
            },
            [-side, 0, 0]
          ),
          sealDarkHex,
          'deadMatte'
        )
      );

      // 2F) Relevo esportivo nos Door Cards (apoio de braço esculpido +38 mm, puxador oblíquo, bolsão inferior e painel estofado!)
      const xCardFace = evalSideX(0.0, 0.58) - 0.038; // ≈ 0.748 m
      const xArmIn = xCardFace - 0.038;               // +38 mm para dentro da cabine (≈ 0.710 m)
      const xArmMin = Math.min(side * xArmIn, side * (xCardFace + 0.002));
      const xArmMax = Math.max(side * xArmIn, side * (xCardFace + 0.002));
      addInterior(
        buildChamferedPrismBounds(xArmMin, xArmMax, 0.540, 0.600, sToZ(0.40), sToZ(-0.38), 0.012),
        0x20252e,
        'satin'
      );
      // Puxador oblíquo esportivo na frente do apoio de braço
      const grabBar = buildChamferedPrismBounds(-0.014, 0.014, -0.016, 0.016, -0.095, 0.095, 0.006);
      grabBar.rotateX(THREE.MathUtils.degToRad(19));
      grabBar.translate(side * (xCardFace - 0.034), 0.598, sToZ(0.25));
      addInterior(grabBar, 0x181c24, 'satin');
      // Bolsão inferior discreto da porta
      const xPktIn = xCardFace - 0.024;
      addInterior(
        buildChamferedPrismBounds(
          Math.min(side * xPktIn, side * (xCardFace + 0.002)),
          Math.max(side * xPktIn, side * (xCardFace + 0.002)),
          0.320,
          0.440,
          sToZ(0.54),
          sToZ(-0.18),
          0.008
        ),
        trimInteriorHex,
        'interior'
      );
      // Painel superior estofado do door card (s ∈ [+0.60, -0.52], y ∈ [0.608, 0.742])
      const xInsIn = xCardFace - 0.009;
      addInterior(
        buildChamferedPrismBounds(
          Math.min(side * xInsIn, side * (xCardFace + 0.002)),
          Math.max(side * xInsIn, side * (xCardFace + 0.002)),
          0.608,
          0.742,
          sToZ(0.60),
          sToZ(-0.52),
          0.005
        ),
        0x242a34,
        'interior'
      );
    }

    // 6) Firewall / Antepara Dianteira Completa (s = +0.735, Z = -0.6655, >= 40 mm atrás de zCowl e >= 27 mm atrás de wsPts, normal +Z!)
    {
      const sFire = 0.735;
      const zFire = sToZ(sFire);
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildAnalyticMicroChamferStrip(
            8,
            6,
            (u, v) => {
              const uSigned = u * 2 - 1;
              const yMaxAtU = THREE.MathUtils.lerp(0.775, 0.762, uSigned * uSigned);
              const y = THREE.MathUtils.lerp(0.215, yMaxAtU, v);
              const hw = evalSideX(sFire, Math.max(Y_KIT_TOP, y)) - 0.044;
              return { pos: new THREE.Vector3(uSigned * hw, y, zFire), normal: new THREE.Vector3(0, 0, 1) };
            },
            [0, 0, 1]
          ),
          0x090b0f,
          'deadMatte'
        )
      );
    }
  }

  // ---- B) COCKPIT ESPORTIVO RECARO GTI 1993 EM addInterior (0 DRAW CALLS EXTRAS, SEM BAND 'silver'!) ----
  {
    const dashBodyHex = 0x141820;
    const dashTopHex = 0x1c212a;
    const bolsterHex = 0x181c24;
    const clothCenterHex = 0x262c37;
    const trimMetalHex = 0x525c6b;

    // 1. Painel Satélite Gol Quadrado de ponta a ponta (x ∈ [-0.695, +0.695], encostando nos door cards/batentes com 0 vão!)
    addInterior(buildChamferedPrismBounds(-0.695, 0.695, 0.555, 0.720, sToZ(0.735), sToZ(0.435), 0.016), dashBodyHex, 'interior');
    // Topo esculpido levemente inclinado acompanhando a base do para-brisa (y = 0.752 na frente -> 0.768 atrás, >= 27 mm atrás de wsPts!)
    const dashTopPad = buildAnalyticMicroChamferStrip(
      8,
      2,
      (u, v) => {
        const x = THREE.MathUtils.lerp(-0.695, 0.695, u);
        const s = THREE.MathUtils.lerp(0.735, 0.435, v);
        const y = THREE.MathUtils.lerp(0.752, 0.768, v);
        return { pos: new THREE.Vector3(x, y, sToZ(s)), normal: new THREE.Vector3(0, 0.99, 0.05).normalize() };
      },
      [0, 1, 0]
    );
    addInterior(dashTopPad, dashTopHex, 'interior');
    addInterior(buildChamferedPrismBounds(-0.695, 0.695, 0.715, 0.766, sToZ(0.620), sToZ(0.435), 0.012), dashTopHex, 'interior');
    // Prateleira / porta-luvas lado passageiro e difusor central
    addInterior(buildChamferedPrismBounds(0.160, 0.630, 0.595, 0.695, sToZ(0.450), sToZ(0.428), 0.008), 0x101318, 'satin');
    addInterior(buildChamferedPrismBounds(-0.105, 0.105, 0.655, 0.725, sToZ(0.448), sToZ(0.430), 0.005), 0x07090d, 'deadMatte');

    // Capela Satélite (lado motorista: x ∈ [-0.495, -0.165], y ∈ [0.745, 0.832], s ∈ [+0.665, +0.435]) + abas laterais + 2 aros mostradores
    addInterior(buildChamferedPrismBounds(-0.495, -0.165, 0.745, 0.832, sToZ(0.665), sToZ(0.435), 0.014), dashTopHex, 'interior');
    // Abas laterais inclinadas (estilo botões Satélite Gol Quadrado)
    for (const satX of [-0.512, -0.148]) {
      const wing = buildChamferedPrismBounds(-0.022, 0.022, -0.036, 0.036, -0.052, 0.052, 0.007);
      wing.rotateY(satX < -0.33 ? 0.24 : -0.24);
      wing.translate(satX, 0.782, sToZ(0.470));
      addInterior(wing, bolsterHex, 'satin');
    }
    // Nicho frontal recuado da instrumentação + 2 aros de velocímetro / conta-giros
    addInterior(buildChamferedPrismBounds(-0.465, -0.195, 0.752, 0.816, sToZ(0.472), sToZ(0.448), 0.004), 0x07090d, 'deadMatte');
    for (const gx of [-0.375, -0.285]) {
      const gaugeRing = new THREE.TorusGeometry(0.036, 0.0045, 6, 18);
      gaugeRing.translate(gx, 0.784, sToZ(0.444));
      addInterior(gaugeRing, trimMetalHex, 'grilleSlat');
    }

    // Console central completo (x ∈ [-0.125, +0.125], descendo do painel central até entre os bancos)
    addInterior(buildChamferedPrismBounds(-0.125, 0.125, 0.240, 0.560, sToZ(0.480), sToZ(0.280), 0.014), dashBodyHex, 'interior');
    addInterior(buildChamferedPrismBounds(-0.125, 0.125, 0.240, 0.410, sToZ(0.300), sToZ(-0.340), 0.014), dashBodyHex, 'interior');
    // Alavanca de câmbio esportiva (s = +0.20, x = 0): coifa cônica + haste metálica + manopla esférica
    const shiftBoot = new THREE.CylinderGeometry(0.022, 0.056, 0.080, 12);
    shiftBoot.translate(0, 0.440, sToZ(0.200));
    addInterior(shiftBoot, bolsterHex, 'satin');
    const shiftStalk = new THREE.CylinderGeometry(0.007, 0.008, 0.135, 8);
    shiftStalk.rotateX(0.12);
    shiftStalk.translate(0, 0.535, sToZ(0.196));
    addInterior(shiftStalk, 0x6e7887, 'grilleSlat');
    const shiftKnob = new THREE.SphereGeometry(0.024, 12, 10);
    shiftKnob.translate(0, 0.615, sToZ(0.190));
    addInterior(shiftKnob, 0x1a1f28, 'satin');
    // Alavanca de freio de mão inclinada (s = -0.12, x = +0.02, y = 0.41..0.48)
    const handbrake = buildChamferedPrismBounds(-0.014, 0.014, -0.014, 0.014, -0.095, 0.095, 0.005);
    handbrake.rotateX(THREE.MathUtils.degToRad(-20));
    handbrake.translate(0.020, 0.442, sToZ(-0.120));
    addInterior(handbrake, bolsterHex, 'satin');

    // 2. Volante Esportivo 3 Raios + Coluna de Direção (centro x = -0.330, y = 0.745, s = +0.340, rotX = 0.36 rad)
    const swX = -0.330;
    const swY = 0.745;
    const swZ = sToZ(0.340);
    const swRotX = 0.36;
    const placeWheelPart = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
      g.rotateX(swRotX);
      g.translate(swX, swY, swZ);
      return g;
    };
    const wheelRim = placeWheelPart(new THREE.TorusGeometry(0.155, 0.017, 10, 24));
    addInterior(wheelRim, 0x1c2129, 'satin');
    const wheelHub = new THREE.CylinderGeometry(0.044, 0.044, 0.042, 16);
    wheelHub.rotateX(Math.PI * 0.5);
    addInterior(placeWheelPart(wheelHub), 0x181d25, 'satin');
    const wheelCap = new THREE.CylinderGeometry(0.026, 0.026, 0.010, 14);
    wheelCap.rotateX(Math.PI * 0.5);
    wheelCap.translate(0, 0, 0.020);
    addInterior(placeWheelPart(wheelCap), 0x4b5463, 'grilleSlat');
    // 3 raios esportivos (esquerdo, direito e inferior em Y)
    for (const spokeSide of [-1, 1] as const) {
      const spoke = buildChamferedPrismBounds(
        Math.min(spokeSide * 0.036, spokeSide * 0.148),
        Math.max(spokeSide * 0.036, spokeSide * 0.148),
        -0.015,
        0.015,
        -0.010,
        0.008,
        0.004
      );
      addInterior(placeWheelPart(spoke), 0x3b4350, 'grilleSlat');
    }
    const bottomSpoke = buildChamferedPrismBounds(-0.017, 0.017, -0.148, -0.036, -0.010, 0.008, 0.004);
    addInterior(placeWheelPart(bottomSpoke), 0x3b4350, 'grilleSlat');
    // Coluna de direção ligando o cubo ao painel (s = +0.34 -> +0.52)
    const steerCol = new THREE.CylinderGeometry(0.034, 0.040, 0.195, 12);
    steerCol.rotateX(Math.PI * 0.5 + 0.24);
    steerCol.translate(swX, swY - 0.024, sToZ(0.430));
    addInterior(steerCol, dashBodyHex, 'interior');

    // 3. Bancos Concha Recaro GTI (×2, sx = ±0.315 m) com abas pronunciadas, filete GTI e encosto de cabeça VAZADO!
    const seatReclineRad = THREE.MathUtils.degToRad(17); // reclinado para trás (+Z)
    const hrReclineRad = THREE.MathUtils.degToRad(13);
    for (const sx of [-0.315, 0.315]) {
      // Assento: almofada central + 2 abas laterais elevadas de coxa (+52 mm até y = 0.437)
      addInterior(buildChamferedPrismBounds(sx - 0.140, sx + 0.140, 0.270, 0.385, sToZ(0.160), sToZ(-0.180), 0.020), clothCenterHex, 'interior');
      for (const bSide of [-1, 1] as const) {
        const thighBolster = buildChamferedPrismBounds(-0.0425, 0.0425, -0.076, 0.076, -0.175, 0.175, 0.016);
        thighBolster.rotateZ(-bSide * 0.14);
        thighBolster.translate(sx + bSide * 0.175, 0.361, sToZ(-0.015));
        addInterior(thighBolster, bolsterHex, 'satin');
      }
      // Encosto esportivo reclinado (centro s = -0.205, y = 0.36..0.815)
      const backCy = 0.585;
      const backCz = sToZ(-0.205);
      const placeBack = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
        g.rotateX(seatReclineRad);
        g.translate(sx, backCy, backCz);
        return g;
      };
      addInterior(placeBack(buildChamferedPrismBounds(-0.135, 0.135, -0.225, 0.225, -0.048, 0.048, 0.020)), clothCenterHex, 'interior');
      for (const bSide of [-1, 1] as const) {
        const torsoBolster = buildChamferedPrismBounds(-0.042, 0.042, -0.215, 0.210, -0.108, 0.044, 0.018);
        torsoBolster.rotateY(-bSide * 0.16);
        torsoBolster.translate(bSide * 0.172, 0, 0);
        addInterior(placeBack(torsoBolster), bolsterHex, 'satin');
      }
      // Filete fino horizontal GTI na altura dos ombros (y_world ≈ 0.74, altura 12 mm, band 'pinstripe')
      addInterior(placeBack(buildChamferedPrismBounds(-0.132, 0.132, 0.148, 0.160, -0.052, -0.044, 0.002)), 0xc81e1e, 'pinstripe');

      // 2 hastes paralelas metálicas conectando o topo do encosto ao encosto de cabeça vazado Recaro
      for (const pxOff of [-0.055, 0.055]) {
        const post = new THREE.CylinderGeometry(0.007, 0.007, 0.082, 8);
        post.rotateX(THREE.MathUtils.degToRad(15));
        post.translate(sx + pxOff, 0.822, sToZ(-0.258));
        addInterior(post, 0x6e7887, 'grilleSlat');
      }

      // Encosto de cabeça Recaro VAZADO (196 × 116 × 56 mm com vão aberto real de 96 × 48 mm no centro, y = 0.845..0.960!)
      const hrCy = 0.9025;
      const hrCz = sToZ(-0.265);
      const placeHR = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
        g.rotateX(hrReclineRad);
        g.translate(sx, hrCy, hrCz);
        return g;
      };
      addInterior(placeHR(buildChamferedPrismBounds(-0.096, 0.096, 0.024, 0.058, -0.028, 0.028, 0.009)), dashTopHex, 'satin');
      addInterior(placeHR(buildChamferedPrismBounds(-0.098, 0.098, -0.058, -0.024, -0.028, 0.028, 0.009)), dashTopHex, 'satin');
      addInterior(placeHR(buildChamferedPrismBounds(-0.098, -0.048, -0.030, 0.030, -0.028, 0.028, 0.009)), dashTopHex, 'satin');
      addInterior(placeHR(buildChamferedPrismBounds(0.048, 0.098, -0.030, 0.030, -0.028, 0.028, 0.009)), dashTopHex, 'satin');
    }

    // 4. Banco Traseiro Completo (±0.655 m encaixando nos quarter trim panels com 0 vão, divisão 2+1 + 2 encostos de cabeça baixos!)
    // Assento (y = 0.27..0.39, s = -0.46..-0.80, 100% à frente da caixa de roda traseira!)
    addInterior(buildChamferedPrismBounds(-0.440, 0.440, 0.270, 0.390, sToZ(-0.460), sToZ(-0.800), 0.020), 0x242a34, 'interior');
    for (const rSide of [-1, 1] as const) {
      addInterior(
        buildChamferedPrismBounds(
          Math.min(rSide * 0.430, rSide * 0.655),
          Math.max(rSide * 0.430, rSide * 0.655),
          0.270,
          0.402,
          sToZ(-0.460),
          sToZ(-0.800),
          0.020
        ),
        bolsterHex,
        'interior'
      );
    }
    // Encosto traseiro inclinado (y = 0.36..0.788, s = -0.785 na base -> -0.955 no topo, encontrando o tampão em s = -0.940 e >= 48 mm livre de rTub!)
    const rearBackRecline = Math.atan2(0.170, 0.428); // +21.66° (+Z para trás)
    const placeRearBack = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
      g.rotateX(rearBackRecline);
      g.translate(0, 0.574, sToZ(-0.870));
      return g;
    };
    addInterior(placeRearBack(buildChamferedPrismBounds(-0.440, 0.440, -0.228, 0.228, -0.036, 0.036, 0.020)), 0x242a34, 'interior');
    for (const rSide of [-1, 1] as const) {
      addInterior(
        placeRearBack(
          buildChamferedPrismBounds(
            Math.min(rSide * 0.430, rSide * 0.655),
            Math.max(rSide * 0.430, rSide * 0.655),
            -0.228,
            0.228,
            -0.048,
            0.036,
            0.020
          )
        ),
        bolsterHex,
        'interior'
      );
    }
    // 2 encostos de cabeça traseiros baixos (x = ±0.35, y = 0.775..0.855, s = -0.94, 175 × 80 × 55 mm)
    for (const rx of [-0.35, 0.35]) {
      const rHR = buildChamferedPrismBounds(-0.0875, 0.0875, -0.040, 0.040, -0.0275, 0.0275, 0.014);
      rHR.rotateX(THREE.MathUtils.degToRad(12));
      rHR.translate(rx, 0.815, sToZ(-0.940));
      addInterior(rHR, dashTopHex, 'satin');
    }

    // 5. Retrovisor Interno ancorado na travessa frontal (folga >= 34 mm atrás de wsPts!)
    const mirStalk = new THREE.CylinderGeometry(0.006, 0.007, 0.038, 8);
    mirStalk.rotateX(THREE.MathUtils.degToRad(-12));
    mirStalk.translate(0, 1.132, sToZ(0.340));
    addInterior(mirStalk, 0x181d25, 'satin');
    addInterior(buildChamferedPrismBounds(-0.090, 0.090, 1.080, 1.130, sToZ(0.360), sToZ(0.336), 0.007), 0x181d25, 'satin');
    addInterior(buildChamferedPrismBounds(-0.082, 0.082, 1.086, 1.124, sToZ(0.340), sToZ(0.334), 0.002), 0x2b3340, 'grilleSlat');
  }

  // ==========================================================================
  // 7E. CONJUNTO ÓPTICO DIANTEIRO "STREET RJ" S2-C.29 — FARÓIS 2 CAMADAS + PISCAS CRISTAL + GRADE 3 FRISOS + NEBLINAS 3000K!
  // ==========================================================================
  const cyFascia = (Y_FASCIA_OPTIC_BOT + Y_FASCIA_OPTIC_TOP) * 0.5; // S2-C.40: 0.591 m (faixa 0.496..0.686 m, altura 19.0 cm!)
  const halfHFascia = H_FASCIA_OPTIC * 0.5; // 0.095 m
  const tiltFrontGeo = (g: THREE.BufferGeometry, cy = cyFascia, zOffset = 0): THREE.BufferGeometry => {
    g.rotateX(FASCIA_TILT_RAD);
    g.translate(0, cy, evalFrontFasciaZ(cy) + zOffset);
    return g;
  };
  const bendOpticBow = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      p.setZ(i, p.getZ(i) + evalOpticBowZ(p.getX(i)));
    }
    p.needsUpdate = true;
    return g;
  };
  const makeCurvedFrontBox = (
    xMin: number,
    xMax: number,
    yMin: number,
    yMax: number,
    zMin: number,
    zMax: number,
    segsX: number,
    cy = cyFascia
  ): THREE.BufferGeometry => {
    const g = new THREE.BoxGeometry(xMax - xMin, yMax - yMin, zMax - zMin, segsX, 1, 1);
    g.translate((xMin + xMax) * 0.5, (yMin + yMax) * 0.5, (zMin + zMax) * 0.5);
    return bendOpticBow(tiltFrontGeo(g, cy, 0));
  };
  // Fundo estrutural profundo atrás dos faróis (recesso >= 30 mm atrás do alinhamento frontal c/ opticBowZ, S2-C.44/C.45: 0.305..0.630 m)
  for (const side of [-1, 1] as const) {
    saiaTrimParts.push(
      tagSaiaTrimPart(
        makeCurvedFrontBox(
          Math.min(side * 0.305, side * 0.630),
          Math.max(side * 0.305, side * 0.630),
          -(halfHFascia + 0.002),
          halfHFascia + 0.002,
          0.030,
          0.056,
          4,
          cyFascia
        ),
        0x060709,
        'interior'
      )
    );
  }
  // S3-V11B: Grade dianteira 3D profunda ("Farol Chinês" 93): fundo deadMatte recuado 22 mm + 4 aletas horizontais 4.5 mm chanfradas
  saiaTrimParts.push(
    tagSaiaTrimPart(
      makeCurvedFrontBox(-0.307, 0.307, -(halfHFascia - 0.001), halfHFascia - 0.001, 0.022, 0.044, 8, cyFascia),
      0x060709,
      'deadMatte'
    )
  );
  // Aletas verticais sutis de colmeia/radiador atrás das 4 aletas horizontais
  for (let k = -5; k <= 5; k++) {
    const xFin = k * 0.055;
    saiaTrimParts.push(
      tagSaiaTrimPart(
        makeCurvedFrontBox(xFin - 0.0016, xFin + 0.0016, 0.488 - cyFascia, 0.618 - cyFascia, 0.017, 0.022, 1, cyFascia),
        0x141820,
        'interior'
      )
    );
  }
  // 4 aletas horizontais finas 3D (espessura 4.5 mm, face frontal chanfrada, acompanhando evalOpticBowZ)
  for (const dySlat of [-0.039, -0.013, 0.013, 0.039]) {
    const yC = cyFascia + dySlat;
    const xSegsSlat = 8;
    const pos: number[] = [];
    const nrm: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];
    const halfT = 0.00225; // espessura 4.5 mm
    // Perfil chanfrado: [fundoSup, chanfroSupFront, topoFront, baseFront, chanfroInfFront, fundoInf]
    const prof: Array<{ dy: number; dz: number; ny: number; nz: number }> = [
      { dy: halfT, dz: 0.018, ny: 1.0, nz: 0.0 },
      { dy: halfT, dz: 0.0052, ny: 0.92, nz: -0.39 },
      { dy: halfT * 0.55, dz: 0.0024, ny: 0.35, nz: -0.94 },
      { dy: -halfT * 0.55, dz: 0.0024, ny: -0.35, nz: -0.94 },
      { dy: -halfT, dz: 0.0052, ny: -0.92, nz: -0.39 },
      { dy: -halfT, dz: 0.018, ny: -1.0, nz: 0.0 },
    ];
    const nS = prof.length;
    for (let i = 0; i <= xSegsSlat; i++) {
      const u = i / xSegsSlat;
      const px = THREE.MathUtils.lerp(-0.303, 0.303, u);
      const bow = evalOpticBowZ(px);
      for (let j = 0; j < nS; j++) {
        const pf = prof[j];
        const pyLocal = pf.dy;
        const pzLocal = pf.dz;
        const pyTilt = pyLocal * Math.cos(FASCIA_TILT_RAD) - pzLocal * Math.sin(FASCIA_TILT_RAD);
        const pzTilt = pyLocal * Math.sin(FASCIA_TILT_RAD) + pzLocal * Math.cos(FASCIA_TILT_RAD);
        const py = yC + pyTilt;
        const pz = evalFrontFasciaZ(yC) + pzTilt + bow;
        const nTiltY = pf.ny * Math.cos(FASCIA_TILT_RAD) - pf.nz * Math.sin(FASCIA_TILT_RAD);
        const nTiltZ = pf.ny * Math.sin(FASCIA_TILT_RAD) + pf.nz * Math.cos(FASCIA_TILT_RAD);
        pos.push(px, py, pz);
        nrm.push(0, nTiltY, nTiltZ);
        uvs.push(u, j / (nS - 1));
      }
    }
    const pA = new THREE.Vector3(), pB = new THREE.Vector3(), pC = new THREE.Vector3(), triN = new THREE.Vector3(), avgN = new THREE.Vector3();
    for (let i = 0; i < xSegsSlat; i++) {
      for (let j = 0; j < nS - 1; j++) {
        const a = i * nS + j;
        const b = (i + 1) * nS + j;
        const c = i * nS + (j + 1);
        const d = (i + 1) * nS + (j + 1);
        pA.set(pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2]);
        pB.set(pos[b * 3], pos[b * 3 + 1], pos[b * 3 + 2]);
        pC.set(pos[c * 3], pos[c * 3 + 1], pos[c * 3 + 2]);
        avgN.set(
          nrm[a * 3] + nrm[b * 3] + nrm[c * 3] + nrm[d * 3],
          nrm[a * 3 + 1] + nrm[b * 3 + 1] + nrm[c * 3 + 1] + nrm[d * 3 + 1],
          nrm[a * 3 + 2] + nrm[b * 3 + 2] + nrm[c * 3 + 2] + nrm[d * 3 + 2]
        );
        triN.subVectors(pB, pA).cross(new THREE.Vector3().subVectors(pC, pA));
        if (triN.dot(avgN) >= 0) idx.push(a, b, d, a, d, c);
        else idx.push(a, c, d, a, d, b);
      }
    }
    const gSlat = new THREE.BufferGeometry();
    gSlat.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    gSlat.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nrm), 3));
    gSlat.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
    gSlat.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
    saiaTrimParts.push(tagSaiaTrimPart(gSlat, 0x262d38, 'grilleSlat'));
  }
  // Moldura perimetral da grade (6 mm, 0x262d38 acetinada contínua curvada c/ evalOpticBowZ, ±0.305 m)
  saiaTrimParts.push(
    tagSaiaTrimPart(makeCurvedFrontBox(-0.305, 0.305, -(halfHFascia + 0.002), -(halfHFascia - 0.004), 0.002, 0.019, 8, cyFascia), 0x262d38, 'grilleSlat'),
    tagSaiaTrimPart(makeCurvedFrontBox(-0.305, 0.305, halfHFascia - 0.004, halfHFascia + 0.002, 0.002, 0.019, 8, cyFascia), 0x262d38, 'grilleSlat'),
    tagSaiaTrimPart(makeCurvedFrontBox(-0.307, -0.301, -(halfHFascia + 0.002), halfHFascia + 0.002, 0.002, 0.019, 1, cyFascia), 0x262d38, 'grilleSlat'),
    tagSaiaTrimPart(makeCurvedFrontBox(0.301, 0.307, -(halfHFascia + 0.002), halfHFascia + 0.002, 0.002, 0.019, 1, cyFascia), 0x262d38, 'grilleSlat')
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

  // S2-C.42: Moldura traseira baixada -18 mm acompanhando placa traseira (0.530..0.664 m)
  saiaTrimParts.push(
    tagSaiaTrimPart(buildChamferedPrismBounds(-0.187, 0.187, 0.530, 0.664, zRearPanel - 0.025, zRearPanel - 0.020, 0.002), 0x101318, 'satin')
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
    frontOpticsParts.push(makeCurvedFrontSurfaceQuad(0, 0.338, 0.340, 0.110, 0.0075, 0.505, 0.566, 0.995, 0.745));
  }
  frontOpticsParts.push(makeMappedQuad(0, 0.597, zRearPanel - 0.012, 0.360, 0.120, 'rear', 0.505, 0.566, 0.995, 0.745));

  // S3-V11C: Moldura circular recuada + emblema geométrico original (Ø 80 mm) na grade dianteira
  {
    const vwSegs = 24;
    const vwBezelProf: Array<{ r: number; z: number; nr: number; nz: number }> = [
      { r: 0.0485, z: 0.017, nr: 1.0, nz: 0.0 },
      { r: 0.0485, z: 0.0035, nr: 0.85, nz: -0.52 },
      { r: 0.0445, z: 0.0012, nr: 0.25, nz: -0.97 },
      { r: 0.0405, z: 0.0020, nr: -0.65, nz: -0.76 },
      { r: 0.0405, z: 0.0090, nr: -1.0, nz: 0.0 },
    ];
    const bPos: number[] = [];
    const bNrm: number[] = [];
    const bUvs: number[] = [];
    const bIdx: number[] = [];
    const nVB = vwBezelProf.length;
    for (let i = 0; i <= vwSegs; i++) {
      const ang = (i / vwSegs) * Math.PI * 2;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      for (let j = 0; j < nVB; j++) {
        const bp = vwBezelProf[j];
        bPos.push(ca * bp.r, sa * bp.r, bp.z);
        bNrm.push(ca * bp.nr, sa * bp.nr, bp.nz);
        bUvs.push(i / vwSegs, j / (nVB - 1));
      }
    }
    const pA = new THREE.Vector3(), pB = new THREE.Vector3(), pC = new THREE.Vector3(), triN = new THREE.Vector3(), avgN = new THREE.Vector3();
    for (let i = 0; i < vwSegs; i++) {
      for (let j = 0; j < nVB - 1; j++) {
        const a = i * nVB + j;
        const b = (i + 1) * nVB + j;
        const c = i * nVB + (j + 1);
        const d = (i + 1) * nVB + (j + 1);
        pA.set(bPos[a * 3], bPos[a * 3 + 1], bPos[a * 3 + 2]);
        pB.set(bPos[b * 3], bPos[b * 3 + 1], bPos[b * 3 + 2]);
        pC.set(bPos[c * 3], bPos[c * 3 + 1], bPos[c * 3 + 2]);
        avgN.set(
          bNrm[a * 3] + bNrm[b * 3] + bNrm[c * 3] + bNrm[d * 3],
          bNrm[a * 3 + 1] + bNrm[b * 3 + 1] + bNrm[c * 3 + 1] + bNrm[d * 3 + 1],
          bNrm[a * 3 + 2] + bNrm[b * 3 + 2] + bNrm[c * 3 + 2] + bNrm[d * 3 + 2]
        );
        triN.subVectors(pB, pA).cross(new THREE.Vector3().subVectors(pC, pA));
        if (triN.dot(avgN) >= 0) bIdx.push(a, b, d, a, d, c);
        else bIdx.push(a, c, d, a, d, b);
      }
    }
    const vwCollarGeo = new THREE.BufferGeometry();
    vwCollarGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bPos), 3));
    vwCollarGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(bNrm), 3));
    vwCollarGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(bUvs), 2));
    vwCollarGeo.setIndex(new THREE.BufferAttribute(new Uint16Array(bIdx), 1));
    saiaTrimParts.push(tagSaiaTrimPart(bendOpticBow(tiltFrontGeo(vwCollarGeo, cyFascia, 0)), 0x262d38, 'grilleSlat'));

    const vwBackBoss = new THREE.CylinderGeometry(0.0405, 0.0415, 0.011, 20);
    vwBackBoss.rotateX(Math.PI * 0.5);
    vwBackBoss.translate(0, 0, 0.0085);
    saiaTrimParts.push(
      tagSaiaTrimPart(bendOpticBow(tiltFrontGeo(vwBackBoss, cyFascia, 0)), 0x0b0d12, 'deadMatte')
    );
    const frontVwEmblem = new THREE.PlaneGeometry(0.080, 0.080, 4, 2);
    frontVwEmblem.rotateY(Math.PI);
    frontOpticsParts.push(
      setGeometryUvRect(bendOpticBow(tiltFrontGeo(frontVwEmblem, cyFascia, 0.0018)), 0.752, 0.252, 0.998, 0.498)
    );
  }

  // S3-V11C: Badges traseiros próprios "RIO" (tampa esq.) e "GT-2000" (tampa dir.) em y_local = 0.730 m
  frontOpticsParts.push(makeMappedQuad(-0.445, 0.730, zRearPanel + hatchBow(-0.445) + HATCH_LID_RELIEF_MAX + 0.0055, 0.128, 0.036, 'rear', 0.002, 0.376, 0.248, 0.436));
  frontOpticsParts.push(makeMappedQuad(0.435, 0.730, zRearPanel + hatchBow(0.435) + HATCH_LID_RELIEF_MAX + 0.0055, 0.215, 0.038, 'rear', 0.002, 0.438, 0.248, 0.498));

  // S2-C.33B / S2-C.44 / S2-C.50: Ponteira dupla dentro do recorte -0.536..-0.376 m (ex = -0.486, -0.422 m, aço mais claro 0x7a8492 + aro frontal chanfrado r=0.0161/tubo 0.0020!)
  for (const ex of [-0.486, -0.422]) {
    const tipOuter = new THREE.CylinderGeometry(0.0180, 0.0180, 0.140, 16, 1, true);
    tipOuter.rotateX(Math.PI * 0.5 - 0.02);
    tipOuter.translate(ex, 0.187, zBumpFaceR - 0.056);
    saiaTrimParts.push(tagSaiaTrimPart(tipOuter, 0x7a8492, 'exhaustSteel'));
    const tipLip = new THREE.RingGeometry(0.0142, 0.0180, 16);
    tipLip.translate(ex, 0.1884, zBumpFaceR + 0.014);
    saiaTrimParts.push(tagSaiaTrimPart(tipLip, 0x7a8492, 'exhaustSteel'));
    const tipBevelRim = new THREE.TorusGeometry(0.0161, 0.0020, 8, 16);
    tipBevelRim.translate(ex, 0.1884, zBumpFaceR + 0.014);
    saiaTrimParts.push(tagSaiaTrimPart(tipBevelRim, 0x7a8492, 'exhaustSteel'));
    const bore = new THREE.CircleGeometry(0.0142, 16);
    bore.translate(ex, 0.1884, zBumpFaceR + 0.011);
    saiaTrimParts.push(tagSaiaTrimPart(bore, 0x06070a, 'deadMatte'));
  }

  // S2-C.29: Pisca de canto cristal envolvente alinhado EXATAMENTE a yMin = 0.485, yMax = 0.643 m (mesma altura dos faróis!)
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
    const xStart = 0.630;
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
  const sinFascia = Math.sin(FASCIA_TILT_RAD);
  const cosFascia = Math.cos(FASCIA_TILT_RAD);
  const evalHeadlightPt = (side: -1 | 1, tX: number, tY: number, depthM: number): Pt3 => {
    const hx = side * THREE.MathUtils.lerp(0.305, 0.629, tX);
    const hy = THREE.MathUtils.lerp(Y_FASCIA_OPTIC_BOT, Y_FASCIA_OPTIC_TOP, tY);
    const hz = evalFrontFasciaZ(hy) + evalOpticBowZ(hx);
    return [hx, hy - depthM * sinFascia, hz + depthM * cosFascia];
  };

  for (const side of [-1, 1] as const) {
    // 1) FAROL PRINCIPAL CIBIÉ/ARTEB S2-C.29 / S2-C.44 / S2-C.45 (W = 324 mm: 0.305..0.629 m, opticBowZ zerando em xStart = 0.630 m -> 0.0 mm degrau no pisca!)
    const txIn0 = 0.008 / 0.324; // borda interna máscara 8 mm
    const txIn1 = 1 - txIn0;
    const tyIn0 = 0.008 / H_FASCIA_OPTIC; // borda vertical máscara 8 mm
    const tyIn1 = 1 - tyIn0;

    // Camada 1A: Máscara negra interna fina (8 mm de borda, #090b0f, subdividida em X p/ acompanhar evalOpticBowZ sem flecha!)
    const maskStrips: Array<[number, number, number, number, number, number, number]> = [
      [0.0, txIn0, 0.0, 1.0, 0.0018, 0.0018, 1],   // borda interna junto à grade
      [txIn1, 1.0, 0.0, 1.0, 0.0018, 0.0018, 1],   // borda externa junto ao pisca
      [txIn0, txIn1, tyIn1, 1.0, 0.0018, 0.0018, 4], // borda superior curva
      [txIn0, txIn1, 0.0, tyIn0, 0.0018, 0.0018, 4], // borda inferior curva
    ];
    for (const [xa, xb, ya, yb, dA, dB, segsX] of maskStrips) {
      const mRows: Pt3[][] = [];
      for (let k = 0; k <= segsX; k++) {
        const tx = THREE.MathUtils.lerp(xa, xb, k / segsX);
        mRows.push([evalHeadlightPt(side, tx, ya, dA), evalHeadlightPt(side, tx, yb, dB)]);
      }
      saiaTrimParts.push(
        tagSaiaTrimPart(
          orientOutward(buildOrientedQuadStrip(mRows, side > 0), [nFrontFascia[0], nFrontFascia[1], nFrontFascia[2]]),
          0x090b0f,
          'blackMask'
        )
      );
    }
    // Retorno interno da máscara negra (0.0018 m -> 0.010 m para dentro da cavidade)
    const pushCavWall = (
      pA0: Pt3, pA1: Pt3, pB0: Pt3, pB1: Pt3,
      outDir: Pt3, toOptics: boolean, u0 = 0.02, v0 = 0.77, u1 = 0.48, v1 = 0.98
    ) => {
      const g = orientOutward(buildOrientedQuadStrip([[pA0, pB0], [pA1, pB1]], false), outDir);
      if (toOptics) {
        frontOpticsParts.push(assignStripAlongUV(g, u0, v0, u1, v1));
      } else {
        saiaTrimParts.push(tagSaiaTrimPart(g, 0x090b0f, 'blackMask'));
      }
    };
    const pushCurvedHorizCavWall = (
      txA0: number, txA1: number, tyA: number, dA: number,
      txB0: number, txB1: number, tyB: number, dB: number,
      outDir: Pt3, toOptics: boolean, u0 = 0.02, v0 = 0.77, u1 = 0.48, v1 = 0.98
    ) => {
      const rows: Pt3[][] = [];
      for (let k = 0; k <= 4; k++) {
        const f = k / 4;
        rows.push([
          evalHeadlightPt(side, THREE.MathUtils.lerp(txA0, txA1, f), tyA, dA),
          evalHeadlightPt(side, THREE.MathUtils.lerp(txB0, txB1, f), tyB, dB),
        ]);
      }
      const g = orientOutward(buildOrientedQuadStrip(rows, false), outDir);
      if (toOptics) {
        frontOpticsParts.push(assignStripAlongUV(g, u0, v0, u1, v1));
      } else {
        saiaTrimParts.push(tagSaiaTrimPart(g, 0x090b0f, 'blackMask'));
      }
    };
    pushCavWall(evalHeadlightPt(side, txIn0, tyIn0, 0.0018), evalHeadlightPt(side, txIn0, tyIn1, 0.0018), evalHeadlightPt(side, txIn0, tyIn0, 0.0095), evalHeadlightPt(side, txIn0, tyIn1, 0.0095), [side, 0, -0.3], false);
    pushCavWall(evalHeadlightPt(side, txIn1, tyIn0, 0.0018), evalHeadlightPt(side, txIn1, tyIn1, 0.0018), evalHeadlightPt(side, txIn1, tyIn0, 0.0095), evalHeadlightPt(side, txIn1, tyIn1, 0.0095), [-side, 0, -0.3], false);
    pushCurvedHorizCavWall(txIn0, txIn1, tyIn1, 0.0018, txIn0, txIn1, tyIn1, 0.0095, [0, -1, -0.3], false);
    pushCurvedHorizCavWall(txIn0, txIn1, tyIn0, 0.0018, txIn0, txIn1, tyIn0, 0.0095, [0, 1, -0.3], false);

    // Camada 1B: Parábola cromada chanfrada recuada até 25 mm (0.025 m) + cúpula halógena central H4 3500K (#fff1d6)
    const txDish0 = 0.140;
    const txDish1 = 0.860;
    const tyDish0 = 0.185;
    const tyDish1 = 0.815;
    // 4 paredes parabólicas cromadas inclinando de depth = 0.009 m -> 0.025 m (25 mm!)
    pushCavWall(evalHeadlightPt(side, txIn0, tyIn0, 0.009), evalHeadlightPt(side, txIn0, tyIn1, 0.009), evalHeadlightPt(side, txDish0, tyDish0, 0.025), evalHeadlightPt(side, txDish0, tyDish1, 0.025), [side * 0.7, 0, -0.7], true, 0.02, 0.78, 0.18, 0.97);
    pushCavWall(evalHeadlightPt(side, txIn1, tyIn0, 0.009), evalHeadlightPt(side, txIn1, tyIn1, 0.009), evalHeadlightPt(side, txDish1, tyDish0, 0.025), evalHeadlightPt(side, txDish1, tyDish1, 0.025), [-side * 0.7, 0, -0.7], true, 0.32, 0.78, 0.48, 0.97);
    pushCurvedHorizCavWall(txIn0, txIn1, tyIn1, 0.009, txDish0, txDish1, tyDish1, 0.025, [0, -0.7, -0.7], true, 0.06, 0.90, 0.44, 0.99);
    pushCurvedHorizCavWall(txIn0, txIn1, tyIn0, 0.009, txDish0, txDish1, tyDish0, 0.025, [0, 0.7, -0.7], true, 0.06, 0.76, 0.44, 0.85);
    // Fundo parabólico côncavo recuado a 25 mm (0.025 m)
    const dishRows: Pt3[][] = [];
    const dishSegs = 4;
    for (let k = 0; k <= dishSegs; k++) {
      const uD = k / dishSegs;
      const tx = THREE.MathUtils.lerp(txDish0, txDish1, uD);
      const col: Pt3[] = [];
      for (let j = 0; j <= dishSegs; j++) {
        const vD = j / dishSegs;
        const ty = THREE.MathUtils.lerp(tyDish0, tyDish1, vD);
        col.push(evalHeadlightPt(side, tx, ty, 0.025));
      }
      dishRows.push(col);
    }
    frontOpticsParts.push(
      assignStripAlongUV(
        orientOutward(buildOrientedQuadStrip(dishRows, side > 0), [nFrontFascia[0], nFrontFascia[1], nFrontFascia[2]]),
        0.04,
        0.77,
        0.46,
        0.98
      )
    );
    // Cúpula central da lâmpada H4 halógena (3500K #fff1d6) destacando o foco real dentro da parábola 25 mm
    const h4Dome = new THREE.SphereGeometry(0.016, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
    h4Dome.rotateX(-Math.PI * 0.5);
    h4Dome.scale(1.0, 0.95, 0.68);
    const h4Pos = evalHeadlightPt(side, 0.5, 0.5, 0.024);
    h4Dome.rotateX(FASCIA_TILT_RAD);
    h4Dome.translate(h4Pos[0], h4Pos[1], h4Pos[2]);
    frontOpticsParts.push(setGeometryUvRect(h4Dome, 0.21, 0.84, 0.29, 0.91));

    // Camada 2: Lente cristal externa (512×256 atlas cristal u: 0.01..0.49, v: 0.02..0.48)
    const hLensRows: Pt3[][] = [];
    const hSegs = 8;
    for (let k = 0; k <= hSegs; k++) {
      const t = k / hSegs;
      hLensRows.push([
        evalHeadlightPt(side, t, 0, 0),
        evalHeadlightPt(side, t, 1, 0),
      ]);
    }
    glassParts.push(
      assignStripAlongUV(orientOutward(buildOrientedQuadStrip(hLensRows, side > 0), [nFrontFascia[0], nFrontFascia[1], nFrontFascia[2]]), 0.01, 0.02, 0.49, 0.48)
    );
    outerOpticsLensesCount++;

    // 2) PISCA DE CANTO CRISTAL "STREET RJ" S3-V11B (refletor recuado 8.5 mm atrás da lente externa, abraçando suavemente a quina do para-lama)
    saiaTrimParts.push(tagSaiaTrimPart(makeCurvedAmberCorner(side, Y_FASCIA_OPTIC_BOT + 0.006, Y_FASCIA_OPTIC_TOP - 0.006, 0.34, 0.1, 0.38, 0.9, -0.0095, 0.0120), 0x090b0f, 'deadMatte'));
    frontOpticsParts.push(makeCurvedAmberCorner(side, Y_FASCIA_OPTIC_BOT + 0.004, Y_FASCIA_OPTIC_TOP - 0.004, 0.505, 0.755, 0.745, 0.995, -0.0065, 0.0090));
    glassParts.push(makeCurvedAmberCorner(side, Y_FASCIA_OPTIC_BOT + 0.003, Y_FASCIA_OPTIC_TOP - 0.003, 0.51, 0.02, 0.74, 0.48, 0.0018, 0.0010));
    outerOpticsLensesCount++;

    // 3) 2 NEBLINAS RETANGULARES AMARELOS SELETIVOS 3000K (#ffbe18) CENTRADOS NA MEIA ALTURA DO PARA-CHOQUE (yCenterFog = 0.338 m!)
    const makeFlushCurvedFog = (outOffset: number, w: number, h: number, u0: number, v0: number, u1: number, v1: number): THREE.BufferGeometry => {
      const cols = 4;
      const rows = 2;
      const cx = side * 0.478;
      const cy = 0.338;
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
    // S3-V11B: Refletor de neblina recuado 8.0 mm atrás da lente cristal externa dentro do nicho -18 mm
    frontOpticsParts.push(makeFlushCurvedFog(-0.0110, 0.145, 0.065, 0.005, 0.505, 0.495, 0.745));
    glassPart(makeFlushCurvedFog(-0.0030, 0.145, 0.065, 0.76, 0.02, 0.99, 0.48), 0.76, 0.02, 0.99, 0.48);

    // S3-V11C: 2 FARÓIS DE MILHA REDONDOS RECUADOS +22 mm (zFront = -1.900, cy = 0.512 m, Ø externo real 114 mm, ancorados limpos à grade!)
    {
      const auxCx = side * 0.205;
      const auxROuter = 0.057; // Ø 114 mm exatos!
      const auxRInner = 0.051;
      const auxCy = yTopBmpF + 0.076; // 0.512 m (centralizados limpos à frente da grade sem encostar na mesa do para-choque!)
      const auxZFront = -1.900;       // recuado +22 mm vs -1.922!
      const auxZRimBack = -1.895;     // aro frontal esp. 5 mm
      const auxZBack = -1.874;        // carcaça traseira fina preta ancorada rente à grade!
      const auxSegs = 22;

      // Camada 1A: Carcaça traseira fina preta acetinada ('satin' 0x161b22)
      const auxCup = new THREE.SphereGeometry(auxROuter, auxSegs, 6, 0, Math.PI * 2, 0, Math.PI * 0.5);
      auxCup.rotateX(Math.PI * 0.5);
      auxCup.scale(1.0, 1.0, (auxZBack - auxZRimBack) / auxROuter);
      auxCup.translate(auxCx, auxCy, auxZRimBack);
      saiaTrimParts.push(tagSaiaTrimPart(auxCup, 0x161b22, 'satin'));

      // Camada 1B: Aro frontal limpo chanfrado ('grilleSlat' 0x353d4a)
      {
        const bezelProf: Array<{ r: number; z: number; nr: number; nz: number }> = [
          { r: auxROuter, z: auxZRimBack, nr: 1.0, nz: 0.0 },
          { r: auxROuter, z: auxZFront + 0.0018, nr: 0.92, nz: -0.39 },
          { r: auxROuter - 0.0020, z: auxZFront, nr: 0.39, nz: -0.92 },
          { r: auxRInner, z: auxZFront, nr: -0.15, nz: -0.99 },
          { r: auxRInner, z: auxZRimBack, nr: -1.0, nz: 0.0 },
        ];
        const bPos: number[] = [];
        const bNrm: number[] = [];
        const bUvs: number[] = [];
        const bIdx: number[] = [];
        const nB = bezelProf.length;
        for (let i = 0; i <= auxSegs; i++) {
          const ang = (i / auxSegs) * Math.PI * 2;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          for (let j = 0; j < nB; j++) {
            const bp = bezelProf[j];
            bPos.push(auxCx + ca * bp.r, auxCy + sa * bp.r, bp.z);
            bNrm.push(ca * bp.nr, sa * bp.nr, bp.nz);
            bUvs.push(i / auxSegs, j / (nB - 1));
          }
        }
        const pA = new THREE.Vector3(), pB = new THREE.Vector3(), pC = new THREE.Vector3(), triN = new THREE.Vector3(), avgN = new THREE.Vector3();
        for (let i = 0; i < auxSegs; i++) {
          for (let j = 0; j < nB - 1; j++) {
            const a = i * nB + j;
            const b = (i + 1) * nB + j;
            const c = i * nB + (j + 1);
            const d = (i + 1) * nB + (j + 1);
            pA.set(bPos[a * 3], bPos[a * 3 + 1], bPos[a * 3 + 2]);
            pB.set(bPos[b * 3], bPos[b * 3 + 1], bPos[b * 3 + 2]);
            pC.set(bPos[c * 3], bPos[c * 3 + 1], bPos[c * 3 + 2]);
            avgN.set(
              bNrm[a * 3] + bNrm[b * 3] + bNrm[c * 3] + bNrm[d * 3],
              bNrm[a * 3 + 1] + bNrm[b * 3 + 1] + bNrm[c * 3 + 1] + bNrm[d * 3 + 1],
              bNrm[a * 3 + 2] + bNrm[b * 3 + 2] + bNrm[c * 3 + 2] + bNrm[d * 3 + 2]
            );
            triN.subVectors(pB, pA).cross(new THREE.Vector3().subVectors(pC, pA));
            if (triN.dot(avgN) >= 0) bIdx.push(a, b, d, a, d, c);
            else bIdx.push(a, c, d, a, d, b);
          }
        }
        const bezelGeo = new THREE.BufferGeometry();
        bezelGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bPos), 3));
        bezelGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(bNrm), 3));
        bezelGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(bUvs), 2));
        bezelGeo.setIndex(new THREE.BufferAttribute(new Uint16Array(bIdx), 1));
        saiaTrimParts.push(tagSaiaTrimPart(bezelGeo, 0x353d4a, 'grilleSlat'));

        // Micro-aro interno escuro (r = 0.049..0.052, 'deadMatte') entre refletor e lente
        const darkRing = new THREE.RingGeometry(0.049, 0.052, auxSegs);
        darkRing.rotateY(Math.PI);
        darkRing.translate(auxCx, auxCy, auxZRimBack - 0.0020);
        saiaTrimParts.push(tagSaiaTrimPart(darkRing, 0x0b0d11, 'deadMatte'));
      }

      // Camada 1C: Suporte discreto ancorado na base da grade / mesa superior do para-choque (14 × 24 mm, y ∈ [0.436, 0.460], z ∈ [-1.892, -1.872])
      saiaTrimParts.push(
        tagSaiaTrimPart(
          buildChamferedPrismBounds(auxCx - 0.007, auxCx + 0.007, 0.436, 0.460, -1.892, -1.872, 0.002),
          0x161b22,
          'satin'
        )
      );

      // Helper polar CCW apontando para -Z (refletor parabólico recuado + lente cristal abaulada)
      const buildAuxPolarDisc = (
        radius: number,
        zRim: number,
        zCenterDelta: number,
        uCenter: number,
        vCenter: number,
        uRad: number,
        vRad: number
      ): THREE.BufferGeometry => {
        const radRings = 4;
        const pos: number[] = [auxCx, auxCy, zRim + zCenterDelta];
        const nrm: number[] = [0, 0, -1];
        const uvs: number[] = [uCenter, vCenter];
        const idx: number[] = [];
        for (let r = 1; r <= radRings; r++) {
          const rho = r / radRings;
          const rad = rho * radius;
          const zVal = zRim + (1 - rho * rho) * zCenterDelta;
          const dzdr = (-2 * rho * zCenterDelta) / radius;
          for (let i = 0; i < auxSegs; i++) {
            const ang = (i / auxSegs) * Math.PI * 2;
            const ca = Math.cos(ang);
            const sa = Math.sin(ang);
            pos.push(auxCx + ca * rad, auxCy + sa * rad, zVal);
            const nn = new THREE.Vector3(dzdr * ca, dzdr * sa, -1).normalize();
            nrm.push(nn.x, nn.y, nn.z);
            uvs.push(uCenter - ca * rho * uRad, vCenter + sa * rho * vRad);
          }
        }
        for (let i = 0; i < auxSegs; i++) {
          const iNext = (i + 1) % auxSegs;
          idx.push(0, 1 + iNext, 1 + i);
        }
        for (let r = 1; r < radRings; r++) {
          const ringA = 1 + (r - 1) * auxSegs;
          const ringB = 1 + r * auxSegs;
          for (let i = 0; i < auxSegs; i++) {
            const iNext = (i + 1) % auxSegs;
            const a0 = ringA + i;
            const a1 = ringA + iNext;
            const b0 = ringB + i;
            const b1 = ringB + iNext;
            idx.push(a0, a1, b1, a0, b1, b0);
          }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
        g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nrm), 3));
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
        g.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
        return g;
      };

      // Camada 2: Disco refletor parabólico recuado 8.0 mm atrás da lente externa (-1.915 -> -1.909)
      frontOpticsParts.push(buildAuxPolarDisc(0.0495, auxZRimBack + 0.002, +0.006, 0.875, 0.875, 0.115, 0.115));

      // Camada 3: Lente cristal circular abaulada externa (z = -1.920 -> -1.923, r = 0.0515 m)
      glassParts.push(buildAuxPolarDisc(0.0515, auxZFront + 0.002, -0.003, 0.910, 0.8785, 0.082, 0.113));
      outerOpticsLensesCount++;
    }

    // S2-C.30: LANTERNAS TRASEIRAS "ARTEB FUMÊ" 512×256 + MOLDURA PERIMETRAL 4mm (#07080a) + RECUO LIMPO + UV SIMÉTRICO
    // Preserva 100% da quina lateral nivelada do C.28 (<= 1.0 mm de delta sobre evalSideX(s, y)) e 0 draw calls extras!
    const xTailStraightIn = 0.320;
    const sCornerEnd = sRearPanel + R_CHAMFER_REAR; // -1.762 m (início do chanfro vertical r = 1.8 cm da lataria acima/abaixo!)
    const zCornerEnd = sToZ(sCornerEnd);            // 1.8315 m

    const evalTailRows = (
      yB: number,
      yT: number,
      radialOutRear: number,
      radialOutSide: number,
      xIn = xTailStraightIn,
      sEnd = sRearOpticCut,
      includeWrap = true
    ): { rows: Pt3[][]; arcFracs: number[] } => {
      const vSegs = 4;
      const rows: Pt3[][] = [];
      const xCornerRefRear = evalSideX(sRearPanel, 0.612) - R_CHAMFER_REAR;
      if (includeWrap) {
        // 1. Face traseira reta/arqueada até xCornerRefRear
        for (let k = 0; k < 4; k++) {
          const tx = side * THREE.MathUtils.lerp(xIn, xCornerRefRear, k / 4);
          const pz = zRearPanel + hatchBow(Math.abs(tx)) + radialOutRear;
          const col: Pt3[] = [];
          for (let j = 0; j <= vSegs; j++) {
            col.push([tx, THREE.MathUtils.lerp(yB, yT, j / vSegs), pz]);
          }
          rows.push(col);
        }
        // 2. Quina traseira nivelada ao chanfro vertical r = 1.8 cm (6 segs -> <= 0.8 mm do ombro acima/abaixo!)
        for (let k = 0; k <= 6; k++) {
          const f = k / 6;
          const ang = f * (Math.PI * 0.5);
          const sinA = Math.sin(ang);
          const cosA = Math.cos(ang);
          const rOff = THREE.MathUtils.lerp(radialOutRear, radialOutSide, f * 0.65);
          const col: Pt3[] = [];
          for (let j = 0; j <= vSegs; j++) {
            const yVal = THREE.MathUtils.lerp(yB, yT, j / vSegs);
            const xRearEdge = evalSideX(sRearPanel, yVal) - R_CHAMFER_REAR;
            const xSideEdge = evalSideX(sCornerEnd, yVal);
            const zRearEdge = zRearPanel + hatchBow(xRearEdge);
            const px = side * (xRearEdge + (xSideEdge - xRearEdge) * sinA + sinA * rOff);
            const pz = zCornerEnd + cosA * (zRearEdge - zCornerEnd) + cosA * radialOutRear;
            col.push([px, yVal, pz]);
          }
          rows.push(col);
        }
        // 3. Asa lateral contínua nivelada a evalSideX(s, y) até sEnd
        for (let k = 1; k <= 5; k++) {
          const f = k / 5;
          const s = THREE.MathUtils.lerp(sCornerEnd, sEnd, f);
          const pz = sToZ(s);
          const rOff = THREE.MathUtils.lerp(radialOutRear * 0.35 + radialOutSide * 0.65, radialOutSide, f);
          const col: Pt3[] = [];
          for (let j = 0; j <= vSegs; j++) {
            const yVal = THREE.MathUtils.lerp(yB, yT, j / vSegs);
            const px = side * (evalSideX(s, yVal) + rOff);
            col.push([px, yVal, pz]);
          }
          rows.push(col);
        }
      } else {
        // Borda vertical interna (perto da placa)
        for (let k = 0; k <= 2; k++) {
          const tx = side * THREE.MathUtils.lerp(xIn, xIn + 0.0040, k / 2);
          const pz = zRearPanel + hatchBow(Math.abs(tx)) + radialOutRear;
          const col: Pt3[] = [];
          for (let j = 0; j <= vSegs; j++) {
            col.push([tx, THREE.MathUtils.lerp(yB, yT, j / vSegs), pz]);
          }
          rows.push(col);
        }
      }
      // Normaliza u por comprimento de arco real (linha média j = 2) -> proporção fiel das células sem esticar quina!
      const midJ = 2;
      const cumArc: number[] = [0];
      for (let r = 1; r < rows.length; r++) {
        const a = rows[r - 1][midJ];
        const b = rows[r][midJ];
        const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        cumArc.push(cumArc[r - 1] + d);
      }
      const totalArc = Math.max(1e-5, cumArc[cumArc.length - 1]);
      const arcFracs = cumArc.map((v) => v / totalArc);
      return { rows, arcFracs };
    };

    const makeWrapRearStrip = (
      yB: number,
      yT: number,
      radialOutRear: number,
      radialOutSide: number,
      u0: number,
      v0: number,
      u1: number,
      v1: number,
      xIn = xTailStraightIn,
      sEnd = sRearOpticCut
    ): THREE.BufferGeometry => {
      const { rows, arcFracs } = evalTailRows(yB, yT, radialOutRear, radialOutSide, xIn, sEnd, true);
      const g = orientOutward(buildOrientedQuadStrip(rows, side < 0), [side * 0.35, 0, 0.94]);
      const cols = rows[0].length;
      const uvAttr = g.getAttribute('uv');
      for (let r = 0; r < rows.length; r++) {
        const uCoord = THREE.MathUtils.lerp(u0, u1, arcFracs[r]);
        for (let c = 0; c < cols; c++) {
          const vi = r * cols + c;
          const vCoord = THREE.MathUtils.lerp(v0, v1, cols > 1 ? c / (cols - 1) : 0);
          uvAttr.setXY(vi, uCoord, vCoord);
        }
      }
      uvAttr.needsUpdate = true;
      return g;
    };

    // Parede chanfrada / retorno interno de recuo entre moldura externa e lente recuada (zero fenda clara!)
    const makeRearEdgeStepStrip = (yLevel: number, normalYDir: number, radialFrontRear: number, radialBackRear: number, radialFrontSide: number, radialBackSide: number): THREE.BufferGeometry => {
      const front = evalTailRows(yLevel, yLevel, radialFrontRear, radialFrontSide, xTailStraightIn + 0.0040, sRearOpticCut - 0.0040, true).rows;
      const back = evalTailRows(yLevel, yLevel, radialBackRear, radialBackSide, xTailStraightIn + 0.0040, sRearOpticCut - 0.0040, true).rows;
      const stepRows: Pt3[][] = [];
      for (let r = 0; r < front.length; r++) {
        stepRows.push([front[r][0], back[r][0]]);
      }
      return orientOutward(buildOrientedQuadStrip(stepRows, side < 0), [0, normalYDir, 0]);
    };

    const tailFrameHex = 0x07080a;
    // S3-V11C: Lanternas em 0.5142..0.6665 m com radialOutSide = +1.4 mm (>= +1.2 mm) e folgas físicas reais (>= 1.5 mm lente / >= 1.0 mm fundo, polygonOffset = false!)
    // 1. Fundo interno da carcaça recuado (-10.2 mm traseira / -8.2 mm lateral -> >= 2.1 mm atrás do prato mais fundo dos refletores!)
    saiaTrimParts.push(tagSaiaTrimPart(makeWrapRearStrip(0.5142, 0.6665, -0.0102, -0.0082, 0.72, 0.1, 0.82, 0.9), coreDarkHex, 'matte'));

    // 2. Moldura perimetral fina 4.0 mm preta (#07080a) com radialOutSide = +0.0014 m (+1.4 mm proud sobre lateral, zero sangramento no canto!)
    saiaTrimParts.push(tagSaiaTrimPart(makeWrapRearStrip(0.6625, 0.6665, 0.0014, 0.0014, 0.664, 0.1, 0.703, 0.9), tailFrameHex, 'taillightFrame'));
    saiaTrimParts.push(tagSaiaTrimPart(makeWrapRearStrip(0.5142, 0.5182, 0.0014, 0.0014, 0.664, 0.1, 0.703, 0.9), tailFrameHex, 'taillightFrame'));
    saiaTrimParts.push(tagSaiaTrimPart(makeRearEdgeStepStrip(0.6625, -1, 0.0014, -0.0056, 0.0014, -0.0042), tailFrameHex, 'taillightFrame'));
    saiaTrimParts.push(tagSaiaTrimPart(makeRearEdgeStepStrip(0.5182, 1, 0.0014, -0.0056, 0.0014, -0.0042), tailFrameHex, 'taillightFrame'));

    // Borda vertical interna 4.0 mm (próxima à placa) + retorno de recuo
    {
      const innerRows = evalTailRows(0.5182, 0.6625, 0.0014, 0.0014, xTailStraightIn, xTailStraightIn, false).rows;
      saiaTrimParts.push(tagSaiaTrimPart(orientOutward(buildOrientedQuadStrip(innerRows, side < 0), [0, 0, 1]), tailFrameHex, 'taillightFrame'));
      const xStepIn = side * (xTailStraightIn + 0.0040);
      const zInF = zRearPanel + hatchBow(xTailStraightIn + 0.0040) + 0.0014;
      const zInB = zRearPanel + hatchBow(xTailStraightIn + 0.0040) - 0.0056;
      const inStepRows: Pt3[][] = [
        [[xStepIn, 0.5182, zInF], [xStepIn, 0.6625, zInF]],
        [[xStepIn, 0.5182, zInB], [xStepIn, 0.6625, zInB]],
      ];
      saiaTrimParts.push(tagSaiaTrimPart(orientOutward(buildOrientedQuadStrip(inStepRows, side < 0), [-side, 0, 0]), tailFrameHex, 'taillightFrame'));
    }

    // Borda vertical externa 4.0 mm na asa lateral (+1.4 mm proud sobre evalSideX -> fechamento limpo do canto lateral!)
    {
      const vSegs = 4;
      const outerRows: Pt3[][] = [];
      for (const sEdge of [sRearOpticCut - 0.0040, sRearOpticCut]) {
        const pz = sToZ(sEdge);
        const col: Pt3[] = [];
        for (let j = 0; j <= vSegs; j++) {
          const yVal = THREE.MathUtils.lerp(0.5182, 0.6625, j / vSegs);
          col.push([side * (evalSideX(sEdge, yVal) + 0.0014), yVal, pz]);
        }
        outerRows.push(col);
      }
      saiaTrimParts.push(tagSaiaTrimPart(orientOutward(buildOrientedQuadStrip(outerRows, side < 0), [side, 0, 0]), tailFrameHex, 'taillightFrame'));

      const sStepOut = sRearOpticCut - 0.0040;
      const zOutStep = sToZ(sStepOut);
      const outStepRows: Pt3[][] = [[], []];
      for (let j = 0; j <= vSegs; j++) {
        const yVal = THREE.MathUtils.lerp(0.5182, 0.6625, j / vSegs);
        const xBase = evalSideX(sStepOut, yVal);
        outStepRows[0].push([side * (xBase + 0.0014), yVal, zOutStep]);
        outStepRows[1].push([side * (xBase - 0.0042), yVal, zOutStep]);
      }
      saiaTrimParts.push(tagSaiaTrimPart(orientOutward(buildOrientedQuadStrip(outStepRows, side < 0), [0, 0, 1]), tailFrameHex, 'taillightFrame'));
    }

    // 3. Camada 1 (S3-V10/V11C): Módulos ópticos 3D recuados em 4 câmaras com folgas reais >= 2.2 mm atrás do acrílico e >= 2.1 mm à frente do fundo!
    {
      const yBotTail = 0.5178;
      const yTopTail = 0.6630;
      const uTail0 = 0.02;
      const uTail1 = 0.96;
      const vTail0 = 0.03;
      const vTail1 = 0.97;
      const xStartTail = xTailStraightIn + 0.0035;
      const sEndTail = sRearOpticCut - 0.0035;

      const surfBase = evalTailRows(yBotTail, yTopTail, -0.0030, -0.0022, xStartTail, sEndTail, true);
      const surfDeep = evalTailRows(yBotTail, yTopTail, -0.0072, -0.0062, xStartTail, sEndTail, true);

      const arcGridStops = [0.00, 0.06, 0.14, 0.236, 0.33, 0.43, 0.480, 0.492, 0.504, 0.55, 0.64, 0.72, 0.79, 0.86, 0.93, 1.00];
      const yGridStops = [0.00, 0.10, 0.26, 0.42, 0.512, 0.531, 0.550, 0.66, 0.80, 0.92, 1.00];

      const sampleSurfacePt = (surf: { rows: Pt3[][]; arcFracs: number[] }, fArc: number, fy: number): Pt3 => {
        const fracs = surf.arcFracs;
        let rIdx = 0;
        while (rIdx < fracs.length - 2 && fracs[rIdx + 1] < fArc) {
          rIdx++;
        }
        const fA = fracs[rIdx];
        const fB = fracs[rIdx + 1];
        const alphaR = fB - fA > 1e-6 ? THREE.MathUtils.clamp((fArc - fA) / (fB - fA), 0, 1) : 0;

        const maxCol = surf.rows[rIdx].length - 1;
        const yScaled = THREE.MathUtils.clamp(fy, 0, 1) * maxCol;
        const c0 = Math.min(maxCol - 1, Math.floor(yScaled));
        const c1 = c0 + 1;
        const alphaC = yScaled - c0;

        const p00 = surf.rows[rIdx][c0];
        const p01 = surf.rows[rIdx][c1];
        const p10 = surf.rows[rIdx + 1][c0];
        const p11 = surf.rows[rIdx + 1][c1];

        const bx = THREE.MathUtils.lerp(THREE.MathUtils.lerp(p00[0], p01[0], alphaC), THREE.MathUtils.lerp(p10[0], p11[0], alphaC), alphaR);
        const by = THREE.MathUtils.lerp(THREE.MathUtils.lerp(p00[1], p01[1], alphaC), THREE.MathUtils.lerp(p10[1], p11[1], alphaC), alphaR);
        const bz = THREE.MathUtils.lerp(THREE.MathUtils.lerp(p00[2], p01[2], alphaC), THREE.MathUtils.lerp(p10[2], p11[2], alphaC), alphaR);
        return [bx, by, bz];
      };

      const chamberRows: Pt3[][] = [];
      const uvList: Array<[number, number]> = [];
      for (let r = 0; r < arcGridStops.length; r++) {
        const fArc = arcGridStops[r];
        const uCoord = THREE.MathUtils.lerp(uTail0, uTail1, fArc);
        const colPts: Pt3[] = [];
        for (let c = 0; c < yGridStops.length; c++) {
          const fy = yGridStops[c];
          const vCoord = THREE.MathUtils.lerp(vTail0, vTail1, fy);
          const pFront = sampleSurfacePt(surfBase, fArc, fy);
          const pDeep = sampleSurfacePt(surfDeep, fArc, fy);

          // Relevo óptico: 4 câmaras parabólicas côncavas + nervuras físicas divisórias alinhadas exatamente aos septos
          let recessWeight = 0.0;
          const inUpper = vCoord >= 0.542;
          const inLower = vCoord <= 0.516;
          const inLeft = uCoord <= 0.474;
          const inRight = uCoord >= 0.491;
          if ((inUpper || inLower) && (inLeft || inRight)) {
            const tu = inLeft
              ? THREE.MathUtils.clamp((uCoord - uTail0) / (0.474 - uTail0), 0, 1)
              : THREE.MathUtils.clamp((uCoord - 0.491) / (uTail1 - 0.491), 0, 1);
            const tv = inLower
              ? THREE.MathUtils.clamp((vCoord - vTail0) / (0.516 - vTail0), 0, 1)
              : THREE.MathUtils.clamp((vCoord - 0.542) / (vTail1 - 0.542), 0, 1);
            const dish = Math.pow(Math.sin(Math.PI * tu), 0.85) * Math.pow(Math.sin(Math.PI * tv), 0.85);
            recessWeight = inLower && inRight ? dish * 0.96 : dish * 0.86;
          } else {
            // Septo vertical central + divisor horizontal (+1.4 mm à frente da base, >= 2.2 mm atrás do acrílico!)
            recessWeight = -0.35;
          }

          colPts.push([
            pFront[0] + (pDeep[0] - pFront[0]) * recessWeight,
            pFront[1] + (pDeep[1] - pFront[1]) * recessWeight,
            pFront[2] + (pDeep[2] - pFront[2]) * recessWeight,
          ]);
          uvList.push([uCoord, vCoord]);
        }
        chamberRows.push(colPts);
      }

      const chamberGeo = orientOutward(buildOrientedQuadStrip(chamberRows, side < 0), [side * 0.35, 0, 0.94]);
      const uvAttr = chamberGeo.getAttribute('uv');
      for (let i = 0; i < uvList.length; i++) {
        uvAttr.setXY(i, uvList[i][0], uvList[i][1]);
      }
      uvAttr.needsUpdate = true;
      chamberGeo.computeVertexNormals();
      rearOpticsParts.push(chamberGeo);
    }
    // 4. Camada 2 (S3-V11C): Lente acrílica externa estriada 3D em cad_glassAndLenses (+0.8 mm traseira / +1.4 mm lateral -> folga >= 2.2 mm sobre os septos!)
    glassParts.push(
      makeWrapRearStrip(0.5178, 0.6630, +0.0008, +0.0014, 0.828, 0.508, 0.992, 0.734, xTailStraightIn + 0.0035, sRearOpticCut - 0.0035)
    );
    outerOpticsLensesCount++;
  }

  // ==========================================================================
  // 8. CONSOLIDAÇÃO POR MATERIAL (EXATAMENTE 12 DRAW CALLS, Float32Array, Uint16Array)
  // ==========================================================================
  // S2-C.37: Projeção UV global contínua por altura real y e coordenada z em 100% de cad_paintBody
  //          (ZERO saltos de uv.y em capô/teto/Coluna C/portas; AO inferior de 12.5% estritamente nos 10 cm acima de Y_KIT_TOP!)
  let zMinBody = Infinity;
  let zMaxBody = -Infinity;
  let yRoofMax = -Infinity;
  for (let i = 0; i < paintParts.length; i++) {
    const p = paintParts[i].getAttribute('position');
    for (let v = 0; v < p.count; v++) {
      const py = p.getY(v);
      const pz = p.getZ(v);
      if (pz < zMinBody) zMinBody = pz;
      if (pz > zMaxBody) zMaxBody = pz;
      if (py > yRoofMax) yRoofMax = py;
    }
  }
  const zSpanBody = Math.max(1e-4, zMaxBody - zMinBody);
  const ySpanBody = Math.max(1e-4, yRoofMax - Y_KIT_TOP);

  const projectPanelUVs = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry[] => {
    const out: THREE.BufferGeometry[] = [];
    for (let i = 0; i < parts.length; i++) {
      const g = ensureIndexedUint16(parts[i]);
      const pos = g.getAttribute('position');
      const uv = new Float32Array(pos.count * 2);
      for (let v = 0; v < pos.count; v++) {
        const py = pos.getY(v);
        const pz = pos.getZ(v);
        uv[v * 2] = THREE.MathUtils.clamp((pz - zMinBody) / zSpanBody, 0, 1);
        uv[v * 2 + 1] = THREE.MathUtils.clamp((py - Y_KIT_TOP) / ySpanBody, 0, 1);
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

  // S2-C.25 + S2-C.33 + S2-C.37: Soldagem das quinas + normais ponderadas (55°) EXCLUSIVAMENTE na casca externa (paintParts);
  // faixas internas de vedação (paintSealParts) são mescladas DEPOIS (0 draw calls extras e ZERO interferência nas normais da casca!).
  const paintPartsProjected = projectPanelUVs(paintParts);
  const paintGeomRaw = mergeGeometriesUint16(paintPartsProjected, false);
  {
    const pAttr = paintGeomRaw.getAttribute('position');
    const nAttr = paintGeomRaw.getAttribute('normal');
    const tolSq = 0.0015 * 0.0015;
    const cornerIndices: number[] = [];
    for (let i = 0; i < pAttr.count; i++) {
      const ax = Math.abs(pAttr.getX(i));
      const py = pAttr.getY(i);
      const pz = pAttr.getZ(i);
      const inRearQuarterCorner = ax >= 0.68 && py >= 0.76 && py <= 0.91 && pz >= sToZ(QUARTER_C_START_S) - 0.02;
      const inRoofRearJoin = ax >= 0.58 && py >= yRoofRearOuter - 0.057 && pz >= zRoofRearOuter - 0.04;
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
  const paintOuterSmooth = computeWeightedCreaseNormals(paintGeomRaw, 55);
  const paintSealProjected = projectPanelUVs(paintSealParts);
  const paintGeom = paintSealProjected.length > 0
    ? mergeGeometriesUint16([paintOuterSmooth, ...paintSealProjected], false)
    : paintOuterSmooth;
  archLockedVertexCount += attachDamageZoneAttributes(
    paintGeom, spec, arch, yBeltRef, zCowl, 'cad_paintBody', restPositionsByMesh, zoneVertexCounts
  );
  const paintMesh = new THREE.Mesh(paintGeom, paintMaterial);
  paintMesh.name = 'cad_paintBody';
  paintMesh.castShadow = true;
  paintMesh.receiveShadow = false;

  const saiaTrimGeom = computeWeightedCreaseNormals(mergeGeometriesUint16(saiaTrimParts, true), 42);
  archLockedVertexCount += attachDamageZoneAttributes(
    saiaTrimGeom, spec, arch, yBeltRef, zCowl, 'cad_saiaAndTrim', restPositionsByMesh, zoneVertexCounts
  );
  const saiaTrimMesh = new THREE.Mesh(saiaTrimGeom, saiaAndTrimMaterial);
  saiaTrimMesh.name = 'cad_saiaAndTrim';
  saiaTrimMesh.castShadow = true;
  saiaTrimMesh.receiveShadow = false;

  const frontOpticsGeom = mergeGeometriesUint16(frontOpticsParts, false);
  const frontOpticsMesh = new THREE.Mesh(frontOpticsGeom, frontLightMat);
  frontOpticsMesh.name = 'cad_frontOpticsAndBadges';
  frontOpticsMesh.castShadow = false;
  frontOpticsMesh.receiveShadow = false;

  const rearOpticsGeom = mergeGeometriesUint16(rearOpticsParts, false);
  const rearOpticsMesh = new THREE.Mesh(rearOpticsGeom, rearLightMat);
  rearOpticsMesh.name = 'cad_rearOptics';
  rearOpticsMesh.castShadow = false;
  rearOpticsMesh.receiveShadow = false;

  const glassGeom = computeFaceWeightedNormals(mergeGeometriesUint16(glassParts, false), 42);
  const glassMesh = new THREE.Mesh(glassGeom, glassMaterial);
  glassMesh.name = 'cad_glassAndLenses';
  glassMesh.castShadow = false;
  glassMesh.receiveShadow = false;
  glassMesh.renderOrder = 4;

  // 5 meshes de carroceria (interior fundido em cad_saiaAndTrim!)
  // S2-C.26C: Elevação única e rígida "em pezinho" no grupo pai bodyGroup (+0.045 m, ZERO rake diferencial!)
  bodyGroup.position.y = BODY_STANCE_LIFT_M;
  bodyGroup.rotation.x = 0;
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
    opacity: 0.94,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const groundShadowMesh = new THREE.Mesh(groundShadowGeo, groundShadowMat);
  groundShadowMesh.name = 'cad_aoGroundShadow';
  groundShadowMesh.castShadow = false;
  groundShadowMesh.receiveShadow = false;
  groundShadowMesh.position.y = 0.008;
  groundShadowMesh.renderOrder = 1;
  wheelsGroup.add(groundShadowMesh);

  // S3-V11C: 1 única malha plana trapezoidal estendendo de 0.36 m (zNear ≈ -2.28 m) a 13.5 m à frente do para-choque (halógeno suave, opacity 0.56 pista / 0.28 showroom!)
  const groundLightGeo = (() => {
    const cols = 6;
    const rows = 8;
    const zNearBeam = zFrontBmpTip - 0.36;
    const zFarBeam = zFrontBmpTip - 13.5;
    const halfWNear = 1.55 * 0.5;
    const halfWFar = 5.40 * 0.5;
    const pos: number[] = [];
    const nrm: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];
    for (let r = 0; r <= rows; r++) {
      const fv = r / rows; // 0 = perto (0.36m), 1 = longe (13.5m)
      const z = THREE.MathUtils.lerp(zNearBeam, zFarBeam, fv);
      const hw = THREE.MathUtils.lerp(halfWNear, halfWFar, fv);
      for (let c = 0; c <= cols; c++) {
        const fu = c / cols;
        const x = THREE.MathUtils.lerp(-hw, hw, fu);
        pos.push(x, 0.025, z);
        nrm.push(0, 1, 0);
        uvs.push(fu, fv);
      }
    }
    const stride = cols + 1;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = r * stride + c;
        const d = a + 1;
        const b = a + stride;
        const e = b + 1;
        // (+X) x (-Z) = (+Y) outward FrontSide CCW
        idx.push(a, d, e, a, e, b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nrm), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  })();
  const groundLightMat = new THREE.MeshBasicMaterial({
    map: texBundle.groundLightProjTex,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    side: THREE.FrontSide,
    toneMapped: false,
  });
  const groundLightMesh = new THREE.Mesh(groundLightGeo, groundLightMat);
  groundLightMesh.name = 'cad_groundLightProjection';
  groundLightMesh.castShadow = false;
  groundLightMesh.receiveShadow = false;
  groundLightMesh.renderOrder = 2;
  wheelsGroup.add(groundLightMesh);

  const coneParts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1] as const) {
    const cGeo = new THREE.CylinderGeometry(0.14, 0.68, 4.4, 14, 1, true);
    cGeo.rotateX(Math.PI * 0.5);
    cGeo.translate(side * 0.467, 0.50 + BODY_STANCE_LIFT_M, zFrontBmpTip - 2.26);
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
  headlightConesMesh.castShadow = false;
  headlightConesMesh.receiveShadow = false;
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
    wheelMesh.castShadow = true;
    wheelMesh.receiveShadow = false;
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
    archCenterYM: Number((arch.archCenterY + BODY_STANCE_LIFT_M).toFixed(4)),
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
    rearQuarterTipS: QUARTER_C_START_S,
    quarterMullionS: 0.470,
    interiorTriangles,
    outerOpticsLensesCount,
    hasPanelGapNormalMap: false,
    hasFlutedOpticsNormalMap: true,
    hasWheelBumpMap: true,
  };

  // S2-C.37: Âncoras dos halos traseiros centralizadas na câmara rubi inferior (|x| = 0.62 m, yLocal = 0.56 m, recuo 18 mm)
  //          e escapamento alinhado exatamente ao centro do bocal duplo (yLocal = 0.188 m)!
  const zTailAnchor = zRearPanel + 0.018;
  const zExhaustAnchor = sToZ(sRearBumper) + 0.062;
  const taillightAnchors: [THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(-0.575, 0.55 + BODY_STANCE_LIFT_M, zTailAnchor),
    new THREE.Vector3(0.575, 0.55 + BODY_STANCE_LIFT_M, zTailAnchor),
  ];

  const exhaustAnchors: THREE.Vector3[] = [
    new THREE.Vector3(-0.486, 0.188 + BODY_STANCE_LIFT_M, zExhaustAnchor),
    new THREE.Vector3(-0.422, 0.188 + BODY_STANCE_LIFT_M, zExhaustAnchor),
  ];

  let reverseWasActive = false;
  const CAD_REAR_EMISSIVE_SHOWROOM = new THREE.Color(0xd81814);
  const CAD_REAR_EMISSIVE_IDLE = new THREE.Color(0xe81612);
  const CAD_REAR_EMISSIVE_BRAKE = new THREE.Color(0xff2214);
  let lastRearEmissiveMode: -1 | 0 | 1 | 2 = -1;
  let currentPaintPresetId: CarPaintPresetId = initialPresetId;

  const applyCarPaintPresetInPlace = (presetId: CarPaintPresetId) => {
    const preset = CAR_PAINT_PRESET_MAP[presetId];
    if (!preset) return;
    currentPaintPresetId = presetId;
    activeCarPaintPresetId = presetId;

    paintMaterial.color.setHex(preset.body.color);
    paintMaterial.emissive.setHex(0x000000);
    paintMaterial.emissiveIntensity = 0;
    paintMaterial.metalness = preset.body.metalness;
    paintMaterial.roughness = preset.body.roughness;
    paintMaterial.clearcoat = preset.body.clearcoat;
    paintMaterial.clearcoatRoughness = preset.body.clearcoatRoughness;
    paintMaterial.envMapIntensity = preset.body.envMapIntensity;

    trimUniforms.uLowerTrimColor.value.setHex(preset.lowerTrim.color);
    trimUniforms.uLowerTrimMetalness.value = preset.lowerTrim.metalness;
    trimUniforms.uLowerTrimRoughness.value = preset.lowerTrim.roughness;
    trimUniforms.uLowerTrimClearcoat.value = preset.lowerTrim.clearcoat;
    trimUniforms.uLowerTrimEnvScale.value = preset.lowerTrim.envMapIntensity / 1.35;
    trimUniforms.uPinstripeColor.value.setHex(preset.pinstripe);
    saiaAndTrimMaterial.emissive.setHex(0x000000);
    saiaAndTrimMaterial.emissiveIntensity = 0;
  };

  const rig: CadCarRig3D = {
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
    bodyPaintMat: paintMaterial,
    lowerTrimMat: saiaAndTrimMaterial,
    groundLightMesh,
    headlightConesMesh,
    damageRig,
    metrics,
    getActivePaintPresetId() {
      return currentPaintPresetId;
    },
    setCarPaintPreset(presetId: CarPaintPresetId) {
      applyCarPaintPresetInPlace(presetId);
    },
    setReverseLightActive(active: boolean) {
      if (active === reverseWasActive) return;
      reverseWasActive = active;
      cadReverseLightUniform.value = active ? 1.0 : 0.0;
    },
    setLightingState(brakeIntensity: number, isShowroom: boolean) {
      const b = THREE.MathUtils.clamp(brakeIntensity, 0, 1);
      groundLightMat.opacity = isShowroom ? 0.28 : 0.56;
      headlightConesMat.uniforms.uBeamOpacity.value = isShowroom ? 0.045 : 0.11;
      frontLightMat.emissiveIntensity = isShowroom ? 0.95 : 2.65;
      const rearMode: 0 | 1 | 2 = isShowroom ? 0 : (b >= 0.5 ? 2 : 1);
      if (rearMode !== lastRearEmissiveMode) {
        lastRearEmissiveMode = rearMode;
        rearLightMat.emissive.copy(
          rearMode === 0
            ? CAD_REAR_EMISSIVE_SHOWROOM
            : rearMode === 2
              ? CAD_REAR_EMISSIVE_BRAKE
              : CAD_REAR_EMISSIVE_IDLE
        );
      }
      rearLightMat.emissiveIntensity = rearMode === 0 ? 1.6 : (rearMode === 2 ? 8.4 : 4.2);
    },
    dispose() {
      if (activeCadCarRig === rig) {
        activeCadCarRig = null;
      }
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

  if (spec.id === 'gol_gti_1993') {
    activeCadCarRig = rig;
  }

  return rig;
}
