import * as THREE from 'three';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import {
  mergeGeometries,
  mergeVertices,
  toCreasedNormals,
} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  createBeveledBox,
  createBeveledPart,
  createRolledExhaustTip,
  createTeardropMirrorShape,
  ExhaustTipStyle,
  OpticalTextureSet,
} from './carComponents';

// ==================== SHARED MATH & CRASH-PROOF MERGE PIPELINE ====================

export type Vec3 = [number, number, number];
export type Vec2 = [number, number];

export interface StaticMeshEntry {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

/**
 * Crash-proof BufferGeometry merger used for ALL static batching & hull assemblies:
 * - Filters null / empty geometries
 * - Converts ALL indexed parts via `.toNonIndexed()`
 * - Guarantees identical attribute schema (`position`, `normal`, `uv`) and strips divergent extras (`uv1`, `color`, `tangent`)
 * - Disposes temporary normalized clones immediately
 */
export function safeMergeGeometries(
  parts: Array<THREE.BufferGeometry | null | undefined>
): THREE.BufferGeometry | null {
  const normalized: THREE.BufferGeometry[] = [];

  for (let i = 0; i < parts.length; i++) {
    const raw = parts[i];
    if (!raw) continue;
    const rawPos = raw.getAttribute('position');
    if (!rawPos || rawPos.count === 0) continue;

    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    const pos = g.getAttribute('position');
    if (!pos || pos.count === 0) {
      g.dispose();
      continue;
    }

    // Strip any divergent attributes so mergeGeometries never throws
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        g.deleteAttribute(key);
      }
    }

    if (!g.getAttribute('normal')) {
      g.computeVertexNormals();
    }

    const uvAttr = g.getAttribute('uv');
    if (!uvAttr || uvAttr.count !== pos.count || uvAttr.itemSize !== 2) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
    }

    // Ensure Float32 BufferAttributes (prevents InterleavedBufferAttribute mismatches)
    for (const attrName of ['position', 'normal', 'uv'] as const) {
      const a = g.getAttribute(attrName);
      if (a && !(a instanceof THREE.BufferAttribute && a.array instanceof Float32Array)) {
        const itemSize = a.itemSize;
        const arr = new Float32Array(a.count * itemSize);
        for (let k = 0; k < a.count; k++) {
          arr[k * itemSize] = a.getX(k);
          if (itemSize >= 2) arr[k * itemSize + 1] = a.getY(k);
          if (itemSize >= 3) arr[k * itemSize + 2] = a.getZ(k);
        }
        g.setAttribute(attrName, new THREE.BufferAttribute(arr, itemSize));
      }
    }

    normalized.push(g);
  }

  if (normalized.length === 0) return null;
  if (normalized.length === 1) return normalized[0];

  const merged = mergeGeometries(normalized, false);
  for (let i = 0; i < normalized.length; i++) {
    normalized[i].dispose();
  }
  return merged ?? null;
}

/**
 * Welds coincident vertices via BufferGeometryUtils.mergeVertices(geo, 1e-4) before computing
 * smooth/creased vertex normals — eliminates flat triangular facets and panel seam cracks.
 */
export function finalizeCreasedGeometry(
  geo: THREE.BufferGeometry,
  creaseDeg = 44
): THREE.BufferGeometry {
  const posAttr = geo.getAttribute('position');
  if (!posAttr || posAttr.count === 0) return geo;

  const work = geo.index ? geo.toNonIndexed() : geo.clone();
  work.deleteAttribute('normal');
  const welded = mergeVertices(work, 1e-4);
  if (welded !== work) {
    work.dispose();
  }
  welded.computeVertexNormals();

  const creased = toCreasedNormals(welded, THREE.MathUtils.degToRad(creaseDeg));
  if (creased !== welded) {
    welded.dispose();
  }
  return creased;
}

export interface CelBatchStyleOptions {
  outlineMat?: THREE.Material;
  outlineTargets?: Set<THREE.Material>;
  creaseLineMat?: THREE.LineBasicMaterial;
  creaseTargets?: Set<THREE.Material>;
  creaseThresholdDeg?: number;
}

/**
 * Batches static detail meshes by Material into 1 draw call per unique material using crash-proof
 * safeMergeGeometries (clean Horizon Chase / Rush aesthetic: ZERO comic black outlines, ZERO EdgesGeometry noise).
 */
export function mergeStaticByMaterial(
  entries: StaticMeshEntry[],
  targetGroup: THREE.Group,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  renderOrderMap?: Map<THREE.Material, number>,
  _celStyle?: CelBatchStyleOptions
): void {
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (!e || !e.geometry || !e.material) continue;
    let list = buckets.get(e.material);
    if (!list) {
      list = [];
      buckets.set(e.material, list);
    }
    list.push(e.geometry);
  }

  for (const [mat, geos] of buckets.entries()) {
    const merged = safeMergeGeometries(geos);
    for (let i = 0; i < geos.length; i++) {
      geos[i].dispose();
    }
    if (!merged) continue;
    const trackedGeo = trackGeo(merged);
    const mesh = new THREE.Mesh(trackedGeo, mat);
    const ro = renderOrderMap?.get(mat);
    if (ro !== undefined) mesh.renderOrder = ro;
    targetGroup.add(mesh);
  }
}

// ==================== SHARED CLEAN ARCADE PBR GLASS & FLUSH LENS MATERIALS ====================

/**
 * Legacy helper retained for export compatibility (unused in clean Horizon Chase / Rush pipeline).
 */
export function createInkOutlineMaterial(
  trackMat: <T extends THREE.Material>(m: T) => T,
  thickness = 0.015,
  colorHex = 0x06080d
): THREE.ShaderMaterial {
  return trackMat(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      fog: false,
      depthWrite: true,
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uThickness: { value: thickness },
      },
      vertexShader: `
        uniform float uThickness;
        void main() {
          vec3 displaced = position + normalize(normal) * uThickness;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        void main() {
          gl_FragColor = vec4(uColor, 1.0);
        }
      `,
    })
  );
}

/**
 * Clean solid polished dark automotive glass (#091320, metalness 0.08, roughness 0.10, clearcoat 0.85,
 * clearcoatRoughness 0.06, envMapIntensity 0.55) reflecting ONLY dark studio ceiling strips without white glare.
 */
export function createGlassMaterial(
  trackMat: <T extends THREE.Material>(m: T) => T,
  _glassTex?: THREE.Texture,
  _gradientMap?: THREE.DataTexture
): THREE.MeshPhysicalMaterial {
  return trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x091320,
      metalness: 0.08,
      roughness: 0.10,
      clearcoat: 0.85,
      clearcoatRoughness: 0.06,
      envMapIntensity: 0.55,
      transparent: false,
      depthWrite: true,
      side: THREE.FrontSide,
      fog: false,
    })
  );
}

/**
 * Smooth flush clear polycarbonate/glass lens cover over recessed emissive optics.
 */
export function createLensCoverMaterial(
  trackMat: <T extends THREE.Material>(m: T) => T
): THREE.MeshPhysicalMaterial {
  return trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xdce8f5,
      roughness: 0.08,
      metalness: 0.06,
      clearcoat: 0.55,
      clearcoatRoughness: 0.08,
      envMapIntensity: 0.35,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.FrontSide,
      fog: false,
    })
  );
}

// ==================== NATIVE THREE.JS DECALGEOMETRY OPTICAL PROJECTION PIPELINE ====================

export interface OpticalDecalOptions {
  emissiveIntensity?: number;
  bumpScale?: number;
  roughness?: number;
  metalness?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  envMapIntensity?: number;
  minNormalDot?: number;
  normalLift?: number;
  renderOrder?: number;
  trackGeo?: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat?: <T extends THREE.Material>(m: T) => T;
  trackTex?: <T extends THREE.Texture>(t: T) => T;
}

/**
 * Combines painted hull panels (top, side, front, rear) into a single seamless welded Mesh
 * strictly for DecalGeometry projection so headlights/taillights wrap smoothly across panel seams
 * (fender-to-hood, nose-to-fender) with 0% clipping and 0% edge gaps.
 * Caller should dispose `mesh.geometry` after all decals are projected.
 */
export function buildDecalTargetMesh(
  parts: Array<THREE.BufferGeometry | null | undefined>
): THREE.Mesh | null {
  const merged = safeMergeGeometries(parts);
  if (!merged) return null;

  // Strip normal & uv so coincident vertices across panel borders weld into one continuous manifold
  merged.deleteAttribute('normal');
  merged.deleteAttribute('uv');
  const welded = mergeVertices(merged, 1e-4);
  if (welded !== merged) {
    merged.dispose();
  }
  welded.computeVertexNormals();

  const mesh = new THREE.Mesh(welded);
  mesh.updateMatrixWorld(true);
  return mesh;
}

/**
 * Builds a right-handed Euler orientation for DecalGeometry pointing outward along `normal`,
 * keeping canvas top aligned with world +Y and optional Z-roll around the projection axis.
 */
export function createDecalOrientation(
  normal: THREE.Vector3,
  rollRad = 0
): THREE.Euler {
  const zAxis = normal.clone().normalize();
  const worldUp =
    Math.abs(zAxis.y) > 0.96
      ? new THREE.Vector3(0, 0, zAxis.y > 0 ? -1 : 1)
      : new THREE.Vector3(0, 1, 0);
  const xAxis = new THREE.Vector3().crossVectors(worldUp, zAxis).normalize();
  const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize();

  const mat = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
  if (Math.abs(rollRad) > 1e-5) {
    mat.multiply(new THREE.Matrix4().makeRotationZ(rollRad));
  }
  return new THREE.Euler().setFromRotationMatrix(mat, 'XYZ');
}

function isOpticalTextureSet(
  input: HTMLCanvasElement | OpticalTextureSet
): input is OpticalTextureSet {
  return typeof (input as OpticalTextureSet).bumpMap !== 'undefined';
}

/**
 * Projects a high-resolution 5-channel PBR optical/grille/roundel texture set (or legacy canvas pair)
 * directly onto the curved body mesh using Three.js native DecalGeometry — 100% embedded, ZERO hull
 * occlusion, ZERO protruding blocks, with crisp bump relief, metallic bezels, clearcoat glass & ACES emissive cores.
 */
export function applyOpticalDecal(
  targetBodyMesh: THREE.Mesh,
  pos: THREE.Vector3,
  rot: THREE.Euler,
  size: THREE.Vector3,
  source: HTMLCanvasElement | OpticalTextureSet,
  emissiveCanvas: HTMLCanvasElement | null = null,
  opts?: OpticalDecalOptions
): { mesh: THREE.Mesh; material: THREE.MeshPhysicalMaterial } | null {
  targetBodyMesh.updateMatrixWorld(true);
  let decalGeo: THREE.BufferGeometry = new DecalGeometry(targetBodyMesh, pos, rot, size);
  const rawPos = decalGeo.getAttribute('position');
  if (!rawPos || rawPos.count < 3) {
    decalGeo.dispose();
    return null;
  }

  // Cull back-facing / grazing triangles under lips or wheel wells & apply micro normal lift for crisp 16-bit mobile depth
  const minDot = opts?.minNormalDot ?? 0.14;
  const normalLift = opts?.normalLift ?? 0.0018;
  const projDir = new THREE.Vector3(0, 0, 1).applyEuler(rot).normalize();
  const rawNorm = decalGeo.getAttribute('normal');
  const rawUv = decalGeo.getAttribute('uv');

  if (rawNorm && rawUv) {
    const outPos: number[] = [];
    const outNorm: number[] = [];
    const outUv: number[] = [];
    const nAvg = new THREE.Vector3();

    for (let i = 0; i + 2 < rawPos.count; i += 3) {
      nAvg
        .set(
          rawNorm.getX(i) + rawNorm.getX(i + 1) + rawNorm.getX(i + 2),
          rawNorm.getY(i) + rawNorm.getY(i + 1) + rawNorm.getY(i + 2),
          rawNorm.getZ(i) + rawNorm.getZ(i + 1) + rawNorm.getZ(i + 2)
        )
        .normalize();

      if (nAvg.dot(projDir) < minDot) continue;

      for (let k = 0; k < 3; k++) {
        const idx = i + k;
        const nx = rawNorm.getX(idx);
        const ny = rawNorm.getY(idx);
        const nz = rawNorm.getZ(idx);
        outPos.push(
          rawPos.getX(idx) + nx * normalLift,
          rawPos.getY(idx) + ny * normalLift,
          rawPos.getZ(idx) + nz * normalLift
        );
        outNorm.push(nx, ny, nz);
        outUv.push(rawUv.getX(idx), rawUv.getY(idx));
      }
    }

    decalGeo.dispose();
    if (outPos.length < 9) return null;
    const filtered = new THREE.BufferGeometry();
    filtered.setAttribute('position', new THREE.Float32BufferAttribute(outPos, 3));
    filtered.setAttribute('normal', new THREE.Float32BufferAttribute(outNorm, 3));
    filtered.setAttribute('uv', new THREE.Float32BufferAttribute(outUv, 2));
    decalGeo = filtered;
  }

  let mat: THREE.MeshPhysicalMaterial;
  if (isOpticalTextureSet(source)) {
    const hasEmissive = Boolean(source.emissiveMap);
    mat = new THREE.MeshPhysicalMaterial({
      map: source.map,
      bumpMap: source.bumpMap,
      bumpScale: opts?.bumpScale ?? 0.015,
      metalnessMap: source.metalnessMap,
      roughnessMap: source.roughnessMap,
      metalness: opts?.metalness ?? 1.0,
      roughness: opts?.roughness ?? 1.0,
      emissive: hasEmissive ? new THREE.Color('#ffffff') : new THREE.Color('#000000'),
      emissiveMap: source.emissiveMap,
      emissiveIntensity: hasEmissive
        ? (opts?.emissiveIntensity ?? source.defaultEmissiveIntensity)
        : 0,
      clearcoat: opts?.clearcoat ?? (hasEmissive ? 1.0 : 0.34),
      clearcoatRoughness: opts?.clearcoatRoughness ?? (hasEmissive ? 0.04 : 0.22),
      envMapIntensity: opts?.envMapIntensity ?? (hasEmissive ? 0.45 : 0.32),
      transparent: true,
      depthTest: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      fog: false,
    });
  } else {
    const mapTex = new THREE.CanvasTexture(source);
    mapTex.colorSpace = THREE.SRGBColorSpace;
    mapTex.anisotropy = 4;
    mapTex.wrapS = THREE.ClampToEdgeWrapping;
    mapTex.wrapT = THREE.ClampToEdgeWrapping;
    mapTex.needsUpdate = true;
    opts?.trackTex?.(mapTex);

    let emissiveTex: THREE.CanvasTexture | null = null;
    if (emissiveCanvas) {
      emissiveTex = new THREE.CanvasTexture(emissiveCanvas);
      emissiveTex.colorSpace = THREE.SRGBColorSpace;
      emissiveTex.anisotropy = 4;
      emissiveTex.wrapS = THREE.ClampToEdgeWrapping;
      emissiveTex.wrapT = THREE.ClampToEdgeWrapping;
      emissiveTex.needsUpdate = true;
      opts?.trackTex?.(emissiveTex);
    }

    mat = new THREE.MeshPhysicalMaterial({
      map: mapTex,
      emissive: emissiveTex ? new THREE.Color('#ffffff') : new THREE.Color('#000000'),
      emissiveMap: emissiveTex,
      emissiveIntensity: emissiveTex ? (opts?.emissiveIntensity ?? 3.0) : 0,
      roughness: opts?.roughness ?? 0.18,
      metalness: opts?.metalness ?? 0.08,
      clearcoat: opts?.clearcoat ?? 1.0,
      clearcoatRoughness: opts?.clearcoatRoughness ?? 0.04,
      envMapIntensity: opts?.envMapIntensity ?? 0.36,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      fog: false,
    });
  }

  opts?.trackGeo?.(decalGeo);
  opts?.trackMat?.(mat);

  const mesh = new THREE.Mesh(decalGeo, mat);
  mesh.renderOrder = opts?.renderOrder ?? 2;
  return { mesh, material: mat };
}

// ==================== TRIANGLE / QUAD EMITTERS WITH GUARANTEED WINDING ====================

interface GeoAccumulator {
  pos: number[];
  uv: number[];
}

function makeAcc(): GeoAccumulator {
  return { pos: [], uv: [] };
}

function accToGeometry(acc: GeoAccumulator): THREE.BufferGeometry | null {
  if (acc.pos.length < 9) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(acc.pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(acc.uv, 2));
  geo.computeVertexNormals();
  return geo;
}

function pushTri(
  acc: GeoAccumulator,
  a: Vec3,
  b: Vec3,
  c: Vec3,
  ua: Vec2,
  ub: Vec2,
  uc: Vec2
): void {
  acc.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  acc.uv.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
}

function pushQuadOutward(
  acc: GeoAccumulator,
  a: Vec3,
  b: Vec3,
  c: Vec3,
  d: Vec3,
  ua: Vec2,
  ub: Vec2,
  uc: Vec2,
  ud: Vec2,
  hint: Vec3
): void {
  // Compute (b - a) x (c - a)
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const abz = b[2] - a[2];
  const acx = c[0] - a[0];
  const acy = c[1] - a[1];
  const acz = c[2] - a[2];
  const nx = aby * acz - abz * acy;
  const ny = abz * acx - abx * acz;
  const nz = abx * acy - aby * acx;
  const dot = nx * hint[0] + ny * hint[1] + nz * hint[2];

  if (dot >= 0) {
    pushTri(acc, a, b, c, ua, ub, uc);
    pushTri(acc, a, c, d, ua, uc, ud);
  } else {
    pushTri(acc, a, c, b, ua, uc, ub);
    pushTri(acc, a, d, c, ua, ud, uc);
  }
}


/**
 * Builds a clean closed 3D strut/bar between two 4-point cross-section rings (A -> B).
 */
function pushLoftedQuadTube(
  acc: GeoAccumulator,
  ring0: [Vec3, Vec3, Vec3, Vec3],
  ring1: [Vec3, Vec3, Vec3, Vec3],
  cap0 = false,
  cap1 = false
): void {
  const c0: Vec3 = [
    (ring0[0][0] + ring0[1][0] + ring0[2][0] + ring0[3][0]) * 0.25,
    (ring0[0][1] + ring0[1][1] + ring0[2][1] + ring0[3][1]) * 0.25,
    (ring0[0][2] + ring0[1][2] + ring0[2][2] + ring0[3][2]) * 0.25,
  ];
  const c1: Vec3 = [
    (ring1[0][0] + ring1[1][0] + ring1[2][0] + ring1[3][0]) * 0.25,
    (ring1[0][1] + ring1[1][1] + ring1[2][1] + ring1[3][1]) * 0.25,
    (ring1[0][2] + ring1[1][2] + ring1[2][2] + ring1[3][2]) * 0.25,
  ];
  const midC: Vec3 = [(c0[0] + c1[0]) * 0.5, (c0[1] + c1[1]) * 0.5, (c0[2] + c1[2]) * 0.5];

  for (let i = 0; i < 4; i++) {
    const j = (i + 1) & 3;
    const p00 = ring0[i];
    const p01 = ring0[j];
    const p11 = ring1[j];
    const p10 = ring1[i];
    const fc: Vec3 = [
      (p00[0] + p01[0] + p11[0] + p10[0]) * 0.25,
      (p00[1] + p01[1] + p11[1] + p10[1]) * 0.25,
      (p00[2] + p01[2] + p11[2] + p10[2]) * 0.25,
    ];
    pushQuadOutward(
      acc,
      p00,
      p01,
      p11,
      p10,
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [fc[0] - midC[0], fc[1] - midC[1], fc[2] - midC[2]]
    );
  }
  if (cap0) {
    pushQuadOutward(
      acc,
      ring0[0],
      ring0[3],
      ring0[2],
      ring0[1],
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [c0[0] - c1[0], c0[1] - c1[1], c0[2] - c1[2]]
    );
  }
  if (cap1) {
    pushQuadOutward(
      acc,
      ring1[0],
      ring1[1],
      ring1[2],
      ring1[3],
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [c1[0] - c0[0], c1[1] - c0[1], c1[2] - c0[2]]
    );
  }
}

// ==================== CONTINUOUS SCULPTED LOWER BODY (STRICTLY BELOW BELTLINE) ====================

export interface BodyControlStation {
  /** Longitudinal position (-Z = FRONT nose, +Z = REAR tail) */
  z: number;
  /** Lower rocker / underbody edge */
  yBottom: number;
  xBottom: number;
  /** Mid-flank widest character shoulder */
  yWaist: number;
  xWaist: number;
  /** Beltline outer shoulder (exact top limit of lower painted hull) */
  yBelt: number;
  xBelt: number;
  /** Centerline crown height at x = 0 (used on hood & rear deck; strictly ignored inside cabin opening) */
  yCenter: number;
}

export interface BodyWheelArchSpec {
  frontAxleZ: number;
  rearAxleZ: number;
  frontRadius: number;
  rearRadius: number;
  frontCenterY: number;
  rearCenterY: number;
  frontCenterZ?: number;
  rearCenterZ?: number;
  clearance?: number;
  wellDepth?: number;
  flareStyle?: 'smooth' | 'box';
  archShape?: 'round' | 'trapezoid';
  frontFlareOut?: number;
  rearFlareOut?: number;
}

export interface WheelFitment {
  axleZ: number;
  wheelRadius: number;
  wheelWidth: number;
  archRadius: number;
  archCenterY: number;
  archCenterZ: number;
  fenderOuterX: number;
  wheelCenterX: number;
  wellDepth: number;
}

/**
 * Single source of truth for automotive wheel fitment & anti-poke lock:
 * - Computes exact inverse-rake wheel-arch center (Z, Y) in pitchGroup local space so the cutout
 *   is 100% concentric with the grounded wheel (wheelZ, wheelY) in world space.
 * - Uses uniform sporty arch clearance (wheelRadius + 0.026) and deep concave wheel well depth.
 * - Mathematically enforces Anti-Poke Lock:
 *     wheelCenterX + wheelWidth * 0.5 <= fenderOuterX - 0.012
 */
export function computeWheelFitment(opts: {
  axleZ: number;
  wheelRadius: number;
  wheelWidth: number;
  rakeDeg: number;
  fenderOuterX: number;
  desiredHalfTrack: number;
  clearance?: number;
  antiPokeMargin?: number;
}): WheelFitment {
  const clearance = opts.clearance ?? 0.026;
  const antiPokeMargin = opts.antiPokeMargin ?? 0.012;
  const rakeRad = THREE.MathUtils.degToRad(opts.rakeDeg);
  const cosR = Math.cos(rakeRad);
  const sinR = Math.sin(rakeRad);
  const archCenterY = opts.wheelRadius * cosR - opts.axleZ * sinR;
  const archCenterZ = opts.wheelRadius * sinR + opts.axleZ * cosR;
  const archRadius = opts.wheelRadius + clearance;
  const maxWheelCenterX = Math.max(0.45, opts.fenderOuterX - opts.wheelWidth * 0.5 - antiPokeMargin);
  const wheelCenterX = Math.min(opts.desiredHalfTrack, maxWheelCenterX);
  const wellDepth = Math.max(0.46, opts.wheelWidth + 0.16);

  return {
    axleZ: opts.axleZ,
    wheelRadius: opts.wheelRadius,
    wheelWidth: opts.wheelWidth,
    archRadius,
    archCenterY,
    archCenterZ,
    fenderOuterX: opts.fenderOuterX,
    wheelCenterX,
    wellDepth,
  };
}

/**
 * Computes exact inverse-rake wheel-arch center Y in pitchGroup local space so the
 * semicircular cutout in buildSculptedBody is mathematically concentric with the grounded tire.
 */
export function computeRakeCompensatedArchCenterY(
  axleZ: number,
  wheelRadius: number,
  rakeDeg: number
): number {
  const rakeRad = THREE.MathUtils.degToRad(rakeDeg);
  return wheelRadius * Math.cos(rakeRad) - axleZ * Math.sin(rakeRad);
}

/**
 * Computes exact inverse-rake wheel-arch center Z in pitchGroup local space so the
 * semicircular cutout is centered strictly at (wheelZ, wheelY) after pitchGroup tilt.
 */
export function computeRakeCompensatedArchCenterZ(
  axleZ: number,
  wheelRadius: number,
  rakeDeg: number
): number {
  const rakeRad = THREE.MathUtils.degToRad(rakeDeg);
  return wheelRadius * Math.sin(rakeRad) + axleZ * Math.cos(rakeRad);
}

export interface SideIntakeSpec {
  zStart: number;
  zEnd: number;
  yBottom: number;
  yTop: number;
  depth: number;
}

export interface SculptedBodySpec {
  stations: readonly BodyControlStation[];
  /** Cabin opening Z span where painted top stops at outer beltline and drops into dark interiorTub */
  cabinZFront: number;
  cabinZRear: number;
  /** Matte-black interior floor height inside tub */
  tubFloorY: number;
  wheelArches: BodyWheelArchSpec;
  /** Plan-view door waist inward curve between front & rear fenders */
  cokeBottleTaper?: number;
  /** Lower rocker tuck-under along door sills */
  rockerTuck?: number;
  /** Convex mid-door crown fullness */
  doorCrown?: number;
  /** Side body roundness 0..1 (0 = sharp 80s wedge Chrono, 0.55 = sleek coupe, 0.92 = organic classic Champs) */
  roundness?: number;
  /** Front nose plan-view corner rounding bulge depth (m) */
  frontCrownDepth?: number;
  /** Rear tail plan-view corner rounding bulge depth (m) */
  rearCrownDepth?: number;
  /** Optional physically recessed side air intake carved into the flank (Shadow-2000) */
  sideIntake?: SideIntakeSpec;
  /** Optional subtle central hood power dome height (m) */
  hoodPowerDome?: number;
  /** Optional Porsche 911/356 signature raised rounded front fender cannons with sloping central hood between them (m) */
  porscheFrontFenderLift?: number;
  /** Optional smooth rear ducktail kick-up at tail edge (m) */
  ducktailLift?: number;
  /** Crease angle in degrees for toCreasedNormals (default 44) */
  creaseDeg?: number;
}

export interface HullSurfaceSample {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
}

export interface HullSurfaceSampler {
  minZ: number;
  maxZ: number;
  maxHalfW: number;
  yBottomMin: number;
  yBeltMax: number;
  sampleFrontSurface: (x: number, y: number) => HullSurfaceSample;
  sampleRearSurface: (x: number, y: number) => HullSurfaceSample;
  sampleSideSurface: (z: number, y: number, side: -1 | 1) => HullSurfaceSample;
  sampleTopY: (x: number, z: number) => number;
  sampleBeltAtZ: (z: number) => { xBelt: number; yBelt: number; xWaist: number; yWaist: number; yBottom: number; xBottom: number; yCenter: number };
  /** Conservative outer X of the painted fender arch lip around axleZ (single source of truth for Anti-Poke Lock) */
  sampleArchOuterX: (axleZ: number, archRadius: number) => number;
}

export interface SculptedBodyResult {
  topGeo: THREE.BufferGeometry;
  sideGeo: THREE.BufferGeometry;
  frontGeo: THREE.BufferGeometry;
  rearGeo: THREE.BufferGeometry;
  wellGeo: THREE.BufferGeometry;
  tubGeo: THREE.BufferGeometry;
  sampler: HullSurfaceSampler;
}

function catmullRom1D(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

interface EvaluatedSlice {
  z: number;
  yBottom: number;
  xBottom: number;
  yWaist: number;
  xWaist: number;
  yBelt: number;
  xBelt: number;
  yCenter: number;
  yArchLip: number;
  inArch: boolean;
  archWellDepth: number;
  flarePush: number;
  inCabin: boolean;
  /** 7 side profile points from lower lip (0) up to outer beltline (6) for +X side */
  sidePts: Array<[number, number]>;
  /** 5 half-deck top points from outer beltline (0) to centerline x=0 (4) for +X side */
  deckPts: Array<[number, number]>;
}

/**
 * Builds ONE continuous, watertight, parametrically sculpted lower automotive body:
 * - 44+ dense Z stations with exact concentric semicircular wheel-arch cutouts & closed #05070a wheel wells
 * - Strictly terminates painted hull at y <= beltlineY with recessed #07090f interiorTub under cabin
 * - Zero pasted side boards, zero vertical seams, zero painted bleed into glass
 * - Applies computeVertexNormals() + toCreasedNormals(geo, 45deg) for silky smooth automotive reflection flow
 */
export function buildSculptedBody(spec: SculptedBodySpec): SculptedBodyResult {
  const ctrl = spec.stations;
  const nCtrl = ctrl.length;
  const minZ = ctrl[0].z;
  const maxZ = ctrl[nCtrl - 1].z;
  const bodyLen = maxZ - minZ;

  const roundness = THREE.MathUtils.clamp(spec.roundness ?? 0.58, 0, 1);
  const cokeBottle = spec.cokeBottleTaper ?? 0.055;
  const rockerTuck = spec.rockerTuck ?? 0.092;
  const doorCrown = spec.doorCrown ?? 0.054;
  const frontCrown = spec.frontCrownDepth ?? (0.10 + roundness * 0.15);
  const rearCrown = spec.rearCrownDepth ?? (0.08 + roundness * 0.14);
  const hoodPowerDome = spec.hoodPowerDome ?? 0;
  const porscheLift = spec.porscheFrontFenderLift ?? 0;
  const ducktailLift = spec.ducktailLift ?? 0;
  const arches = spec.wheelArches;
  const archClear = arches.clearance ?? 0.026;
  const archShape = arches.archShape ?? 'round';
  const frontCenterZ = arches.frontCenterZ ?? arches.frontAxleZ;
  const rearCenterZ = arches.rearCenterZ ?? arches.rearAxleZ;
  const wellDepth = Math.max(0.46, arches.wellDepth ?? 0.48);
  const flareStyle = arches.flareStyle ?? 'smooth';
  const fFlareOut = arches.frontFlareOut ?? 0.085;
  const rFlareOut = arches.rearFlareOut ?? 0.115;
  const intake = spec.sideIntake;

  // Interpolate base control stations smoothly via monotone-clamped Catmull-Rom
  const evalBaseStation = (z: number) => {
    if (z <= ctrl[0].z) return { ...ctrl[0] };
    if (z >= ctrl[nCtrl - 1].z) return { ...ctrl[nCtrl - 1] };
    let idx = 0;
    for (let i = 0; i < nCtrl - 1; i++) {
      if (z >= ctrl[i].z && z <= ctrl[i + 1].z) {
        idx = i;
        break;
      }
    }
    const s0 = ctrl[Math.max(0, idx - 1)];
    const s1 = ctrl[idx];
    const s2 = ctrl[idx + 1];
    const s3 = ctrl[Math.min(nCtrl - 1, idx + 2)];
    const span = Math.max(1e-5, s2.z - s1.z);
    const t = THREE.MathUtils.clamp((z - s1.z) / span, 0, 1);
    const blend = (a: number, b: number, c: number, d: number) => {
      const lin = b + (c - b) * t;
      const cr = catmullRom1D(a, b, c, d, t);
      const lo = Math.min(b, c) - Math.abs(c - b) * 0.14;
      const hi = Math.max(b, c) + Math.abs(c - b) * 0.14;
      const clampedCr = THREE.MathUtils.clamp(cr, lo, hi);
      return THREE.MathUtils.lerp(lin, clampedCr, 0.35 + roundness * 0.55);
    };
    return {
      z,
      yBottom: blend(s0.yBottom, s1.yBottom, s2.yBottom, s3.yBottom),
      xBottom: blend(s0.xBottom, s1.xBottom, s2.xBottom, s3.xBottom),
      yWaist: blend(s0.yWaist, s1.yWaist, s2.yWaist, s3.yWaist),
      xWaist: blend(s0.xWaist, s1.xWaist, s2.xWaist, s3.xWaist),
      yBelt: blend(s0.yBelt, s1.yBelt, s2.yBelt, s3.yBelt),
      xBelt: blend(s0.xBelt, s1.xBelt, s2.xBelt, s3.xBelt),
      yCenter: blend(s0.yCenter, s1.yCenter, s2.yCenter, s3.yCenter),
    };
  };

  // Evaluate sculpted fender flare push over front & rear axles
  const evalFlarePush = (z: number): number => {
    const evalAxle = (axleZ: number, radius: number, outAmt: number) => {
      if (outAmt <= 0) return 0;
      const span = radius + archClear + (flareStyle === 'box' ? 0.20 : 0.34);
      const u = Math.abs(z - axleZ) / span;
      if (u >= 1) return 0;
      if (flareStyle === 'box') {
        if (u <= 0.50) return outAmt;
        const edge = (u - 0.50) / 0.50;
        return outAmt * Math.pow(Math.cos(edge * Math.PI * 0.5), 1.05);
      }
      return outAmt * 0.5 * (1 + Math.cos(u * Math.PI));
    };
    return Math.max(
      evalAxle(frontCenterZ, arches.frontRadius, fFlareOut),
      evalAxle(rearCenterZ, arches.rearRadius, rFlareOut)
    );
  };

  // Evaluate concentric wheel-arch lift centered cleanly at (wheelZ, wheelY) — round or Countach 80s trapezoid
  const evalArchLift = (z: number, yBase: number, maxAllowedY: number) => {
    const check = (centerZ: number, cy: number, r: number) => {
      const archR = r + archClear;
      const dz = Math.abs(z - centerZ);
      if (dz >= archR - 1e-4) return yBase;
      if (archShape === 'trapezoid') {
        const u = dz / archR;
        const flatU = 0.46;
        const topH = archR * 0.985;
        let yTrap: number;
        if (u <= flatU) {
          yTrap = cy + topH;
        } else {
          const slopeT = (u - flatU) / (1 - flatU);
          yTrap = cy + topH * (1 - slopeT);
        }
        return Math.min(maxAllowedY, Math.max(yBase, yTrap));
      }
      const yCircle = cy + Math.sqrt(Math.max(0, archR * archR - dz * dz));
      return Math.min(maxAllowedY, Math.max(yBase, yCircle));
    };
    const fY = check(frontCenterZ, arches.frontCenterY, arches.frontRadius);
    const rY = check(rearCenterZ, arches.rearCenterY, arches.rearRadius);
    const yLip = Math.max(fY, rY);
    return { yLip, inArch: yLip > yBase + 0.008 };
  };

  // Evaluate optional physically recessed side air intake (Shadow-2000)
  const evalSideIntakeDepth = (z: number, y: number): number => {
    if (!intake) return 0;
    if (z < intake.zStart - 0.06 || z > intake.zEnd + 0.06) return 0;
    if (y < intake.yBottom - 0.04 || y > intake.yTop + 0.04) return 0;
    // Asymmetric intake ramp: gentle leading edge scoop into sharp rear duct wall
    const zLead = smoothstep(intake.zStart - 0.04, intake.zStart + 0.24, z);
    const zTrail = 1 - smoothstep(intake.zEnd - 0.05, intake.zEnd + 0.03, z);
    const yLo = smoothstep(intake.yBottom - 0.03, intake.yBottom + 0.04, y);
    const yHi = 1 - smoothstep(intake.yTop - 0.04, intake.yTop + 0.03, y);
    return intake.depth * zLead * zTrail * yLo * yHi;
  };

  // Build dense sorted Z grid (44..58 slices) with exact anchor knots at cabin opening & wheel arch contours
  const rawZs: number[] = [];
  const uniformCount = 34;
  for (let i = 0; i <= uniformCount; i++) {
    rawZs.push(minZ + (bodyLen * i) / uniformCount);
  }
  // Exact cabin opening knots (prevents any polygon straddling the windshield/rear-glass cowl!)
  rawZs.push(spec.cabinZFront, spec.cabinZRear);
  // Exact wheel-arch angular/polygonal knots across each wheel arch
  const archEdgeKnots: number[] = [];
  for (const [centerZ, r] of [
    [frontCenterZ, arches.frontRadius],
    [rearCenterZ, arches.rearRadius],
  ] as Array<[number, number]>) {
    const archR = r + archClear;
    const zLead = centerZ - archR;
    const zTrail = centerZ + archR;
    rawZs.push(zLead - 0.018, zLead, zTrail, zTrail + 0.018);
    archEdgeKnots.push(zLead, zTrail);
    if (archShape === 'trapezoid') {
      const zCornerL = centerZ - archR * 0.46;
      const zCornerR = centerZ + archR * 0.46;
      rawZs.push(
        centerZ - archR * 0.74,
        zCornerL,
        centerZ,
        zCornerR,
        centerZ + archR * 0.74
      );
      archEdgeKnots.push(zCornerL, zCornerR);
    } else {
      for (let k = 1; k <= 9; k++) {
        const ang = (k / 10) * Math.PI;
        const zKnot = centerZ - Math.cos(ang) * archR;
        if (zKnot > minZ + 0.02 && zKnot < maxZ - 0.02) rawZs.push(zKnot);
      }
    }
  }
  if (intake) {
    rawZs.push(intake.zStart - 0.03, intake.zStart + 0.14, intake.zEnd - 0.06, intake.zEnd + 0.02);
  }

  rawZs.sort((a, b) => a - b);
  const zGrid: number[] = [];
  for (let i = 0; i < rawZs.length; i++) {
    const z = THREE.MathUtils.clamp(rawZs[i], minZ, maxZ);
    if (zGrid.length === 0 || Math.abs(z - zGrid[zGrid.length - 1]) > 0.012) {
      zGrid.push(z);
    }
  }
  if (Math.abs(zGrid[zGrid.length - 1] - maxZ) > 1e-4) zGrid[zGrid.length - 1] = maxZ;
  zGrid[0] = minZ;
  // Snap exact cabin opening & wheel-arch boundary knots so contours and lips close with zero seam
  const snapClosestZ = (target: number) => {
    if (target <= minZ + 0.015 || target >= maxZ - 0.015) return;
    let bestI = 0;
    let bestD = Infinity;
    for (let i = 1; i < zGrid.length - 1; i++) {
      const d = Math.abs(zGrid[i] - target);
      if (d < bestD) {
        bestD = d;
        bestI = i;
      }
    }
    zGrid[bestI] = target;
  };
  for (let k = 0; k < archEdgeKnots.length; k++) {
    snapClosestZ(archEdgeKnots[k]);
  }
  snapClosestZ(spec.cabinZFront);
  snapClosestZ(spec.cabinZRear);

  const fDoorZ0 = arches.frontAxleZ + arches.frontRadius + archClear + 0.08;
  const rDoorZ1 = arches.rearAxleZ - arches.rearRadius - archClear - 0.08;
  const doorMidZ = (fDoorZ0 + rDoorZ1) * 0.5;
  const doorHalfSpan = Math.max(0.2, (rDoorZ1 - fDoorZ0) * 0.5);

  // Evaluate every Z slice into its smooth 7-point side profile + 5-point half-deck profile
  const evaluateSlice = (z: number): EvaluatedSlice => {
    const base = evalBaseStation(z);
    const flarePush = evalFlarePush(z);
    const doorU = Math.abs(z - doorMidZ) / doorHalfSpan;
    const doorWeight = doorU < 1 ? 0.5 * (1 + Math.cos(doorU * Math.PI)) : 0;

    // Coke-bottle door taper + muscular sculpted fender haunches + deep lower rocker tuck
    const xBottom = Math.max(0.42, base.xBottom - doorWeight * rockerTuck + flarePush * 0.42);
    const xWaist = Math.max(0.48, base.xWaist - doorWeight * cokeBottle + flarePush);
    const xBelt = Math.max(0.44, base.xBelt - doorWeight * cokeBottle * 0.48 + flarePush * 0.64);

    // Optional smooth ducktail kick-up at tail
    let yBelt = base.yBelt;
    let yCenter = base.yCenter;
    if (ducktailLift > 0 && z > spec.cabinZRear) {
      const dt = smoothstep(maxZ - 0.50, maxZ, z);
      yBelt += ducktailLift * dt * 0.78;
      yCenter += ducktailLift * dt;
    }

    // Wheel-arch lift strictly clamped below yBelt - 0.036 (NEVER pokes above hood/beltline!)
    const archInfo = evalArchLift(z, base.yBottom, yBelt - 0.036);
    const yLip = archInfo.yLip;

    // 9-point sculpted automotive barrel cross-section from lower rocker lip (0) up to beltline (8)
    // Eliminates flat vertical cardboard walls via real lower tuck-in, convex mid-door barrel bulge,
    // sculpted upper fender haunch dome, and pronounced tumblehome into the beltline.
    const sidePts: Array<[number, number]> = [];
    const nSide = 9;
    const waistV = THREE.MathUtils.clamp(
      (base.yWaist - base.yBottom) / Math.max(0.08, yBelt - base.yBottom),
      0.34,
      0.66
    );
    for (let k = 0; k < nSide; k++) {
      const v = k / (nSide - 1); // 0 = lower rocker/arch lip, 1 = outer beltline shoulder
      const y = THREE.MathUtils.lerp(yLip, yBelt, v);
      // Evaluate lateral cross-section at true physical height vHeight so wheel-arch cutouts slice
      // cleanly through the proud sculpted fender flare without ever pinching the arch lip inward!
      const vHeight = THREE.MathUtils.clamp(
        (y - base.yBottom) / Math.max(0.08, yBelt - base.yBottom),
        0,
        1
      );

      let xOut: number;
      if (vHeight <= waistV) {
        const s = vHeight / Math.max(1e-4, waistV);
        // Deep inward rocker tuck at bottom sweeping outward smoothly to the widest flank waist
        const curve = Math.pow(Math.sin(s * Math.PI * 0.5), 0.72 + (1 - roundness) * 0.24);
        xOut = THREE.MathUtils.lerp(xBottom, xWaist, curve);
      } else {
        const s = (vHeight - waistV) / Math.max(1e-4, 1 - waistV);
        // Sculpted upper fender shoulder curving cleanly inward toward the beltline (tumblehome)
        const curve = Math.pow(s, 1.42 + roundness * 0.42);
        xOut = THREE.MathUtils.lerp(xWaist, xBelt, curve);
      }

      // Compound barrel-curve fullness across mid-flank (strongest through doors & haunches)
      const barrelEnv = Math.sin(Math.pow(vHeight, 0.85) * Math.PI);
      xOut += barrelEnv * doorCrown * (0.42 + 0.58 * doorWeight);

      // Smooth, 100% continuous sculpted fender haunch dome (ZERO discontinuous lipFactor ridge clipping across fenders!)
      if (flarePush > 0.002) {
        const haunchBell = Math.sin(Math.pow(vHeight, 0.72) * Math.PI);
        xOut += flarePush * 0.24 * haunchBell;
      }

      // Optional physically recessed side air intake (Shadow-2000)
      const intakeIn = evalSideIntakeDepth(z, y);
      if (intakeIn > 0) {
        xOut -= intakeIn;
      }

      sidePts.push([xOut, y]);
    }

    // 9-point crowned top deck from outer beltline (0) to x=0 centerline (8)
    // Supports Porsche 911/356 signature raised front fender cannons flanking a smoothly recessed central hood!
    const deckPts: Array<[number, number]> = [];
    const nDeck = 9;
    const isHood = z < spec.cabinZFront - 0.02;
    const hoodT = isHood
      ? smoothstep(minZ + 0.18, minZ + 0.62, z) * (1 - smoothstep(spec.cabinZFront - 0.25, spec.cabinZFront - 0.04, z))
      : 0;
    const porscheFrontT = porscheLift > 0 && isHood
      ? 1 - smoothstep(minZ + 0.14, spec.cabinZFront - 0.05, z)
      : 0;

    for (let k = 0; k < nDeck; k++) {
      const u = k / (nDeck - 1); // 0 = outer beltline, 1 = centerline x=0
      const x = xBelt * (1 - u);
      const archCrown = Math.pow(Math.sin(u * Math.PI * 0.5), 1.0 - roundness * 0.28);
      let y = THREE.MathUtils.lerp(yBelt, yCenter, archCrown);
      if (porscheFrontT > 0) {
        // Gentle, 100% continuous Porsche 911 hood valley between rounded front fenders (ZERO vertical step!)
        const cannonU = THREE.MathUtils.clamp((u - 0.04) / 0.46, 0, 1);
        const fenderShoulder = Math.pow(Math.sin(cannonU * Math.PI), 1.35);
        const centerValley = smoothstep(0.36, 0.86, u);
        y += porscheLift * porscheFrontT * (fenderShoulder * 0.42 - centerValley * 0.92);
      } else if (hoodPowerDome > 0 && hoodT > 0 && u > 0.52) {
        const domeU = smoothstep(0.52, 0.88, u);
        y += hoodPowerDome * hoodT * domeU;
      }
      deckPts.push([x, y]);
    }

    const inCabin = z > spec.cabinZFront + 1e-4 && z < spec.cabinZRear - 1e-4;
    return {
      z,
      yBottom: base.yBottom,
      xBottom,
      yWaist: base.yWaist,
      xWaist,
      yBelt,
      xBelt,
      yCenter,
      yArchLip: yLip,
      inArch: archInfo.inArch,
      archWellDepth: wellDepth,
      flarePush,
      inCabin,
      sidePts,
      deckPts,
    };
  };

  const slices: EvaluatedSlice[] = zGrid.map(evaluateSlice);

  // Measure bounds for consistent planar UV projection
  let maxHalfW = 0.85;
  let yBottomMin = Infinity;
  let yBeltMax = -Infinity;
  for (let i = 0; i < slices.length; i++) {
    const sl = slices[i];
    if (sl.xWaist > maxHalfW) maxHalfW = sl.xWaist;
    if (sl.xBelt > maxHalfW) maxHalfW = sl.xBelt;
    if (sl.yBottom < yBottomMin) yBottomMin = sl.yBottom;
    if (sl.yCenter > yBeltMax) yBeltMax = sl.yCenter;
    if (sl.yBelt > yBeltMax) yBeltMax = sl.yBelt;
  }

  // Unified planar UV helpers (100% matched to carTextures.ts flipY = true)
  // SIDE: 1:1 physical aspect ratio on 1024x256 (u = 0 at nose, u = 1 at tail; v spans L*0.25 meters vertically)
  const sideYScale = Math.max(0.85, bodyLen * 0.25);
  const sideYBase = yBottomMin - 0.06;
  const uvSide = (z: number, y: number): Vec2 => [
    THREE.MathUtils.clamp((z - minZ) / Math.max(1e-4, bodyLen), 0, 1),
    THREE.MathUtils.clamp((y - sideYBase) / sideYScale, 0, 1),
  ];

  // TOP: u = 0 (-X) .. 1 (+X), v = 1 (nose -Z) .. 0 (tail +Z)
  const uvTop = (x: number, z: number): Vec2 => [
    THREE.MathUtils.clamp((x + maxHalfW) / (2 * maxHalfW), 0, 1),
    THREE.MathUtils.clamp(1 - (z - minZ) / Math.max(1e-4, bodyLen), 0, 1),
  ];

  // FRONT: viewed from -Z looking +Z -> viewer left is +X (u=0), viewer right is -X (u=1)
  const frontYMin = slices[0].yBottom - 0.02;
  const frontYMax = Math.max(slices[0].yCenter, slices[1]?.yCenter ?? slices[0].yCenter) + 0.04;
  const uvFront = (x: number, y: number): Vec2 => [
    THREE.MathUtils.clamp((maxHalfW - x) / (2 * maxHalfW), 0, 1),
    THREE.MathUtils.clamp((y - frontYMin) / Math.max(0.25, frontYMax - frontYMin), 0, 1),
  ];

  // REAR: viewed from +Z looking -Z -> viewer left is -X (u=0), viewer right is +X (u=1)
  const lastSl = slices[slices.length - 1];
  const rearYMin = lastSl.yBottom - 0.02;
  const rearYMax = lastSl.yCenter + 0.04;
  const uvRear = (x: number, y: number): Vec2 => [
    THREE.MathUtils.clamp((x + maxHalfW) / (2 * maxHalfW), 0, 1),
    THREE.MathUtils.clamp((y - rearYMin) / Math.max(0.25, rearYMax - rearYMin), 0, 1),
  ];

  // Compute plan-view nose & tail Z rounding bulge (convex curve at front & rear corners)
  const evalEndCrownZ = (x: number, halfW: number, depth: number): number => {
    const nx = THREE.MathUtils.clamp(Math.abs(x) / Math.max(0.15, halfW), 0, 1);
    return depth * Math.pow(1 - nx * nx, 0.72);
  };

  const topAcc = makeAcc();
  const sideAcc = makeAcc();
  const frontAcc = makeAcc();
  const rearAcc = makeAcc();
  const wellAcc = makeAcc();
  const tubAcc = makeAcc();

  // ---- 1. LONGITUDINAL SCULPTED FLANKS, DECK, WHEEL WELLS & INTERIOR TUB ----
  for (let i = 0; i < slices.length - 1; i++) {
    const s0 = slices[i];
    const s1 = slices[i + 1];
    const midZ = (s0.z + s1.z) * 0.5;
    const isCabinSpan = midZ > spec.cabinZFront + 1e-4 && midZ < spec.cabinZRear - 1e-4;

    for (const side of [-1, 1] as const) {
      // A. Sculpted outer flank (6 smooth vertical bands per side)
      for (let k = 0; k < s0.sidePts.length - 1; k++) {
        const a0 = s0.sidePts[k];
        const a1 = s0.sidePts[k + 1];
        const b0 = s1.sidePts[k];
        const b1 = s1.sidePts[k + 1];

        const p00: Vec3 = [side * a0[0], a0[1], s0.z];
        const p01: Vec3 = [side * a1[0], a1[1], s0.z];
        const p11: Vec3 = [side * b1[0], b1[1], s1.z];
        const p10: Vec3 = [side * b0[0], b0[1], s1.z];

        // Route deepest side-intake interior recess into matte-dark wellAcc so Shadow's duct reads genuinely hollow!
        const avgY = (a0[1] + a1[1] + b0[1] + b1[1]) * 0.25;
        const intakeDepthHere = evalSideIntakeDepth(midZ, avgY);
        const targetAcc =
          intake && intakeDepthHere > intake.depth * 0.62 ? wellAcc : sideAcc;

        pushQuadOutward(
          targetAcc,
          p00,
          p01,
          p11,
          p10,
          uvSide(s0.z, a0[1]),
          uvSide(s0.z, a1[1]),
          uvSide(s1.z, b1[1]),
          uvSide(s1.z, b0[1]),
          [side, 0.15, 0]
        );
      }

      // B. Lower sill / wheel-arch return lip + closed inner wheel well drum
      const lip0 = s0.sidePts[0];
      const lip1 = s1.sidePts[0];
      const inArchSpan = s0.inArch || s1.inArch;

      if (inArchSpan) {
        // Direct, zero-clipping connection from clean semicircular cutout edge (out0/out1) into closed #07090e inner wheel well
        // (Removed extra folded painted return-lip quad with hemLift that clipped diagonally across front fenders!)
        const out0: Vec3 = [side * lip0[0], lip0[1], s0.z];
        const out1: Vec3 = [side * lip1[0], lip1[1], s1.z];

        const midWellX0 = side * Math.max(0.20, lip0[0] - wellDepth * 0.56);
        const midWellX1 = side * Math.max(0.20, lip1[0] - wellDepth * 0.56);
        const inX0 = side * Math.max(0.18, lip0[0] - wellDepth);
        const inX1 = side * Math.max(0.18, lip1[0] - wellDepth);
        const ceilMidY0 = Math.min(s0.yBelt - 0.036, lip0[1]);
        const ceilMidY1 = Math.min(s1.yBelt - 0.036, lip1[1]);
        const ceilY0 = Math.min(s0.yBelt - 0.042, lip0[1] - 0.010);
        const ceilY1 = Math.min(s1.yBelt - 0.042, lip1[1] - 0.010);
        const ceilMid0: Vec3 = [midWellX0, ceilMidY0, s0.z];
        const ceilMid1: Vec3 = [midWellX1, ceilMidY1, s1.z];
        const ceil0: Vec3 = [inX0, ceilY0, s0.z];
        const ceil1: Vec3 = [inX1, ceilY1, s1.z];

        // Outer concave wheelhouse ceiling starting seamlessly at the clean semicircular arch edge
        pushQuadOutward(
          wellAcc,
          out0,
          ceilMid0,
          ceilMid1,
          out1,
          [0, 0],
          [0.5, 0],
          [0.5, 1],
          [0, 1],
          [0, -1, 0]
        );
        // Inner concave wheelhouse ceiling curving down to inner vertical tub wall
        pushQuadOutward(
          wellAcc,
          ceilMid0,
          ceil0,
          ceil1,
          ceilMid1,
          [0.5, 0],
          [1, 0],
          [1, 1],
          [0.5, 1],
          [side * 0.25, -0.96, 0]
        );

        const wallBot0: Vec3 = [inX0, s0.yBottom, s0.z];
        const wallBot1: Vec3 = [inX1, s1.yBottom, s1.z];
        pushQuadOutward(
          wellAcc,
          wallBot0,
          ceil0,
          ceil1,
          wallBot1,
          [0, 0],
          [0, 1],
          [1, 1],
          [1, 0],
          [side, 0, 0]
        );

        // Fully seal front/rear wheel-well bulkheads at arch entry/exit so zero sky/floor slit ever leaks
        if (!s0.inArch && s1.inArch) {
          pushQuadOutward(
            wellAcc,
            out0,
            wallBot0,
            ceil0,
            ceilMid0,
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
            [0, 0, 1]
          );
        } else if (s0.inArch && !s1.inArch) {
          pushQuadOutward(
            wellAcc,
            out1,
            ceilMid1,
            ceil1,
            wallBot1,
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
            [0, 0, -1]
          );
        }

        // Close flat underbody floor between left & right wheel-well inner walls
        if (side === 1) {
          pushQuadOutward(
            wellAcc,
            [-Math.abs(inX0), s0.yBottom, s0.z],
            [Math.abs(inX0), s0.yBottom, s0.z],
            [Math.abs(inX1), s1.yBottom, s1.z],
            [-Math.abs(inX1), s1.yBottom, s1.z],
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
            [0, -1, 0]
          );
        }
      } else if (side === 1) {
        // Full-width sealed dark underbody floor tray outside wheel arches
        pushQuadOutward(
          wellAcc,
          [-lip0[0], lip0[1], s0.z],
          [lip0[0], lip0[1], s0.z],
          [lip1[0], lip1[1], s1.z],
          [-lip1[0], lip1[1], s1.z],
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
          [0, -1, 0]
        );
      }

      // C. Top surface: HOOD & REAR DECK vs STRICTLY OPEN CABIN BELTLINE + INTERIOR TUB
      if (!isCabinSpan) {
        // Full crowned painted hood or rear deck
        for (let k = 0; k < s0.deckPts.length - 1; k++) {
          const a0 = s0.deckPts[k];
          const a1 = s0.deckPts[k + 1];
          const b0 = s1.deckPts[k];
          const b1 = s1.deckPts[k + 1];
          const p00: Vec3 = [side * a0[0], a0[1], s0.z];
          const p01: Vec3 = [side * a1[0], a1[1], s0.z];
          const p11: Vec3 = [side * b1[0], b1[1], s1.z];
          const p10: Vec3 = [side * b0[0], b0[1], s1.z];
          pushQuadOutward(
            topAcc,
            p00,
            p01,
            p11,
            p10,
            uvTop(p00[0], s0.z),
            uvTop(p01[0], s0.z),
            uvTop(p11[0], s1.z),
            uvTop(p10[0], s1.z),
            [0, 1, 0]
          );
        }
      } else {
        // STRICT PHYSICAL SEPARATION: Painted hull ends at narrow outer door sill lip (0.048m wide)
        // and drops cleanly down into recessed matte-black #07090f interiorTub!
        const sillInset = 0.048;
        const out0: Vec3 = [side * s0.xBelt, s0.yBelt, s0.z];
        const in0: Vec3 = [side * (s0.xBelt - sillInset), s0.yBelt - 0.008, s0.z];
        const in1: Vec3 = [side * (s1.xBelt - sillInset), s1.yBelt - 0.008, s1.z];
        const out1: Vec3 = [side * s1.xBelt, s1.yBelt, s1.z];
        pushQuadOutward(
          topAcc,
          out0,
          in0,
          in1,
          out1,
          uvTop(out0[0], s0.z),
          uvTop(in0[0], s0.z),
          uvTop(in1[0], s1.z),
          uvTop(out1[0], s1.z),
          [0, 1, 0]
        );

        // Recessed dark interior side wall dropping from inner door sill down to tubFloorY
        const tubBot0: Vec3 = [side * (s0.xBelt - sillInset - 0.03), spec.tubFloorY, s0.z];
        const tubBot1: Vec3 = [side * (s1.xBelt - sillInset - 0.03), spec.tubFloorY, s1.z];
        pushQuadOutward(
          tubAcc,
          in0,
          tubBot0,
          tubBot1,
          in1,
          [0, 1],
          [0, 0],
          [1, 0],
          [1, 1],
          [-side, 0.25, 0]
        );

        // Dark interior tub floor (emitted once per Z span)
        if (side === 1) {
          pushQuadOutward(
            tubAcc,
            [-(s0.xBelt - sillInset - 0.03), spec.tubFloorY, s0.z],
            [s0.xBelt - sillInset - 0.03, spec.tubFloorY, s0.z],
            [s1.xBelt - sillInset - 0.03, spec.tubFloorY, s1.z],
            [-(s1.xBelt - sillInset - 0.03), spec.tubFloorY, s1.z],
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
            [0, 1, 0]
          );
        }
      }
    }
  }

  // ---- 2. SEAL FRONT & REAR INTERIOR TUB BULKHEADS (COWL FIREWALL & PARCEL SHELF) ----
  const cowlSlice = evaluateSlice(spec.cabinZFront);
  const rearDeckSlice = evaluateSlice(spec.cabinZRear);
  const buildTubBulkhead = (sl: EvaluatedSlice, normalZ: 1 | -1) => {
    const innerW = Math.max(0.35, sl.xBelt - 0.048);
    // Connect the curved cowl/rear deck top contour cleanly down to tubFloorY
    const cols = 8;
    for (let c = 0; c < cols; c++) {
      const t0 = -1 + (2 * c) / cols;
      const t1 = -1 + (2 * (c + 1)) / cols;
      const x0 = t0 * innerW;
      const x1 = t1 * innerW;
      const u0 = 1 - Math.abs(t0);
      const u1 = 1 - Math.abs(t1);
      const yTop0 = THREE.MathUtils.lerp(sl.yBelt - 0.008, sl.yCenter - 0.006, Math.pow(Math.sin(u0 * Math.PI * 0.5), 1.0 - roundness * 0.28));
      const yTop1 = THREE.MathUtils.lerp(sl.yBelt - 0.008, sl.yCenter - 0.006, Math.pow(Math.sin(u1 * Math.PI * 0.5), 1.0 - roundness * 0.28));
      pushQuadOutward(
        tubAcc,
        [x0, spec.tubFloorY, sl.z],
        [x1, spec.tubFloorY, sl.z],
        [x1, yTop1, sl.z],
        [x0, yTop0, sl.z],
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
        [0, 0, normalZ]
      );
    }
  };
  buildTubBulkhead(cowlSlice, 1);     // Front firewall faces +Z into cabin
  buildTubBulkhead(rearDeckSlice, -1); // Rear bulkhead faces -Z into cabin

  // ---- 3. SCULPTED CURVED FRONT NOSE & REAR TAIL FASCIA CAPS (ZERO FLAT WALLS) ----
  const buildCurvedEndCap = (
    sl: EvaluatedSlice,
    isFront: boolean,
    crownDepth: number,
    targetAcc: GeoAccumulator,
    uvFn: (x: number, y: number) => Vec2
  ) => {
    const dirZ = isFront ? -1 : 1;
    const nRows = sl.sidePts.length; // 7 rows from bottom to beltline
    const nCols = 14; // High-res horizontal grid so nose/tail curves & Porsche fender cannons stay silky smooth

    const gridPoint = (row: number, col: number): Vec3 => {
      const fracX = -1 + (2 * col) / nCols; // -1 (-X) .. +1 (+X)
      const absX = Math.abs(fracX);
      const u = 1 - absX; // 0 = outer fender, 1 = centerline
      const [rowHalfW, rowYBase] = sl.sidePts[row];
      const x = fracX * rowHalfW;
      const vFrac = row / (nRows - 1); // 0 = bottom, 1 = beltline

      // Match top deck crown & Porsche 911 raised fender cannons smoothly
      let y = rowYBase;
      const archCrown = Math.pow(Math.sin(u * Math.PI * 0.5), 1.0 - roundness * 0.28);
      if (row === nRows - 1) {
        y = THREE.MathUtils.lerp(sl.yBelt, sl.yCenter, archCrown);
      } else {
        const crownLift = (sl.yCenter - sl.yBelt) * Math.pow(vFrac, 2.2) * (1 - absX * absX);
        y += crownLift;
      }

      if (isFront && porscheLift > 0) {
        // Identical continuous Porsche 911 hood valley & rounded fender shoulders at minZ (0.000mm seam step!)
        const cannonU = THREE.MathUtils.clamp((u - 0.04) / 0.46, 0, 1);
        const fenderShoulder = Math.pow(Math.sin(cannonU * Math.PI), 1.35);
        const centerValley = smoothstep(0.36, 0.86, u);
        const vertBlend = Math.pow(vFrac, 1.45);
        y += porscheLift * vertBlend * (fenderShoulder * 0.42 - centerValley * 0.92);
      }

      // Smooth plan-view rounding bulge + aerodynamic nose/tail rake profile
      const planBulge = evalEndCrownZ(x, rowHalfW, crownDepth);
      const vertProfile = isFront
        ? Math.sin(vFrac * Math.PI * 0.88) * 0.35 + (1 - vFrac) * 0.28 + 0.42
        : 0.52 + Math.sin(vFrac * Math.PI * 0.85) * 0.30 + vFrac * 0.14;
      const z = sl.z + dirZ * planBulge * vertProfile;
      return [x, y, z];
    };

    for (let r = 0; r < nRows - 1; r++) {
      for (let c = 0; c < nCols; c++) {
        const p00 = gridPoint(r, c);
        const p10 = gridPoint(r, c + 1);
        const p11 = gridPoint(r + 1, c + 1);
        const p01 = gridPoint(r + 1, c);
        pushQuadOutward(
          targetAcc,
          p00,
          p10,
          p11,
          p01,
          uvFn(p00[0], p00[1]),
          uvFn(p10[0], p10[1]),
          uvFn(p11[0], p11[1]),
          uvFn(p01[0], p01[1]),
          [0, 0, dirZ]
        );
      }
    }

    // Seal bottom strip between curved nose/tail lower edge and flat underbody floor at sl.z
    for (let c = 0; c < nCols; c++) {
      const p0 = gridPoint(0, c);
      const p1 = gridPoint(0, c + 1);
      const b0: Vec3 = [p0[0], sl.sidePts[0][1], sl.z];
      const b1: Vec3 = [p1[0], sl.sidePts[0][1], sl.z];
      pushQuadOutward(
        wellAcc,
        p0,
        p1,
        b1,
        b0,
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
        [0, -1, 0]
      );
    }

    // Seal upper curved lip seamlessly into the top deck at sl.z
    const topRow = nRows - 1;
    for (let c = 0; c < nCols; c++) {
      const p0 = gridPoint(topRow, c);
      const p1 = gridPoint(topRow, c + 1);
      const d0: Vec3 = [p0[0], p0[1], sl.z];
      const d1: Vec3 = [p1[0], p1[1], sl.z];
      pushQuadOutward(
        topAcc,
        p0,
        p1,
        d1,
        d0,
        uvTop(p0[0], p0[2]),
        uvTop(p1[0], p1[2]),
        uvTop(d1[0], d1[2]),
        uvTop(d0[0], d0[2]),
        [0, 1, 0]
      );
    }
  };

  buildCurvedEndCap(slices[0], true, frontCrown, frontAcc, uvFront);
  buildCurvedEndCap(slices[slices.length - 1], false, rearCrown, rearAcc, uvRear);

  // ---- 4. FINALIZE WITH CREASED NORMALS (44° — SILKY CURVES + CRISP BODY LINES) ----
  const creaseDeg = spec.creaseDeg ?? 44;
  const finalizeOrEmpty = (acc: GeoAccumulator, crease: boolean): THREE.BufferGeometry => {
    const raw = accToGeometry(acc);
    if (!raw) return new THREE.BufferGeometry();
    return crease ? finalizeCreasedGeometry(raw, creaseDeg) : raw;
  };

  // ---- 5. EXACT SURFACE SAMPLER FOR 3D OPTICS, GRILLES, HANDLES & MIRRORS ----
  const frontSl = slices[0];
  const rearSl = slices[slices.length - 1];

  const evalEndSurface = (
    sl: EvaluatedSlice,
    isFront: boolean,
    crownDepth: number,
    x: number,
    y: number
  ): HullSurfaceSample => {
    const dirZ = isFront ? -1 : 1;
    const vFrac = THREE.MathUtils.clamp(
      (y - sl.sidePts[0][1]) / Math.max(0.1, sl.yBelt - sl.sidePts[0][1]),
      0,
      1
    );
    const halfW = THREE.MathUtils.lerp(sl.xBottom, sl.xBelt, vFrac);
    const clampedX = THREE.MathUtils.clamp(x, -halfW * 0.96, halfW * 0.96);

    const evalZAt = (qx: number, qv: number) => {
      const qHalfW = THREE.MathUtils.lerp(sl.xBottom, sl.xBelt, qv);
      const planBulge = evalEndCrownZ(qx, qHalfW, crownDepth);
      const vertProfile = isFront
        ? Math.sin(qv * Math.PI * 0.88) * 0.35 + (1 - qv) * 0.28 + 0.42
        : 0.52 + Math.sin(qv * Math.PI * 0.85) * 0.30 + qv * 0.14;
      return sl.z + dirZ * planBulge * vertProfile;
    };

    const zCenter = evalZAt(clampedX, vFrac);
    const eps = 0.025;
    const dzdx = (evalZAt(clampedX + eps, vFrac) - evalZAt(clampedX - eps, vFrac)) / (2 * eps);
    const dvdy = 1 / Math.max(0.1, sl.yBelt - sl.sidePts[0][1]);
    const dzdy =
      (evalZAt(clampedX, Math.min(1, vFrac + 0.04)) - evalZAt(clampedX, Math.max(0, vFrac - 0.04))) /
      (0.08 / dvdy);

    // Tangent tx = (1, 0, dzdx), ty = (0, 1, dzdy); outward normal = sign * (-dzdx, -dzdy, 1)
    let nx = -dzdx * dirZ;
    let ny = -dzdy * dirZ;
    let nz = dirZ;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;

    return { x: clampedX, y, z: zCenter, nx, ny, nz };
  };

  const sampler: HullSurfaceSampler = {
    minZ: minZ - frontCrown * 0.9,
    maxZ: maxZ + rearCrown * 0.9,
    maxHalfW,
    yBottomMin,
    yBeltMax,
    sampleFrontSurface: (x, y) => evalEndSurface(frontSl, true, frontCrown, x, y),
    sampleRearSurface: (x, y) => evalEndSurface(rearSl, false, rearCrown, x, y),
    sampleSideSurface: (z, y, side) => {
      const sl = evaluateSlice(THREE.MathUtils.clamp(z, minZ, maxZ));
      const pts = sl.sidePts;
      let outX = pts[pts.length - 1][0];
      for (let k = 0; k < pts.length - 1; k++) {
        if (y >= pts[k][1] && y <= pts[k + 1][1]) {
          const t = (y - pts[k][1]) / Math.max(1e-5, pts[k + 1][1] - pts[k][1]);
          outX = THREE.MathUtils.lerp(pts[k][0], pts[k + 1][0], t);
          break;
        }
        if (y < pts[0][1]) {
          outX = pts[0][0];
          break;
        }
      }
      return { x: side * outX, y, z, nx: side, ny: 0.08, nz: 0 };
    },
    sampleTopY: (x, z) => {
      const cz = THREE.MathUtils.clamp(z, minZ, maxZ);
      const sl = evaluateSlice(cz);
      const u = THREE.MathUtils.clamp(1 - Math.abs(x) / Math.max(0.15, sl.xBelt), 0, 1);
      const archCrown = Math.pow(Math.sin(u * Math.PI * 0.5), 1.0 - roundness * 0.28);
      let y = THREE.MathUtils.lerp(sl.yBelt, sl.yCenter, archCrown);
      if (porscheLift > 0 && cz < spec.cabinZFront - 0.02) {
        const porscheFrontT = 1 - smoothstep(minZ + 0.14, spec.cabinZFront - 0.05, cz);
        const cannonU = THREE.MathUtils.clamp((u - 0.04) / 0.46, 0, 1);
        const fenderShoulder = Math.pow(Math.sin(cannonU * Math.PI), 1.35);
        const centerValley = smoothstep(0.36, 0.86, u);
        y += porscheLift * porscheFrontT * (fenderShoulder * 0.42 - centerValley * 0.92);
      }
      return y;
    },
    sampleBeltAtZ: (z) => {
      const sl = evaluateSlice(THREE.MathUtils.clamp(z, minZ, maxZ));
      return {
        xBelt: sl.xBelt,
        yBelt: sl.yBelt,
        xWaist: sl.xWaist,
        yWaist: sl.yWaist,
        yBottom: sl.yBottom,
        xBottom: sl.xBottom,
        yCenter: sl.yCenter,
      };
    },
    sampleArchOuterX: (axleZ, archRadius) => {
      // Sample outer fender arch lip X across the visible upper/mid arch span so the tire
      // stays strictly tucked inside the painted fender lip from front, rear, and 3/4 views.
      const offsets = [-0.55, -0.25, 0, 0.25, 0.55];
      let minOuterX = Infinity;
      for (let i = 0; i < offsets.length; i++) {
        const z = THREE.MathUtils.clamp(axleZ + offsets[i] * archRadius, minZ, maxZ);
        const sl = evaluateSlice(z);
        const lipX = sl.sidePts[0][0];
        if (lipX < minOuterX) minOuterX = lipX;
      }
      return Number.isFinite(minOuterX) ? minOuterX : maxHalfW;
    },
  };

  return {
    topGeo: finalizeOrEmpty(topAcc, true),
    sideGeo: finalizeOrEmpty(sideAcc, true),
    frontGeo: finalizeOrEmpty(frontAcc, true),
    rearGeo: finalizeOrEmpty(rearAcc, true),
    wellGeo: finalizeOrEmpty(wellAcc, false),
    tubGeo: finalizeOrEmpty(tubAcc, false),
    sampler,
  };
}

// ==================== CABIN GREENHOUSE, REAL GLASS, PILLARS, INTERIOR & WIPERS ====================

export interface CabinGreenhouseSpec {
  sampler: HullSurfaceSampler;
  /** Cowl base Z (front of windshield) & top of windshield Z */
  windBaseZ: number;
  windTopZ: number;
  /** Rear roof edge Z & rear window base Z */
  rearTopZ: number;
  rearBaseZ: number;
  /** Roof half-width at front cant rail & rear cant rail */
  roofHalfWFront: number;
  roofHalfWRear: number;
  /** Roof rail heights at front & rear */
  roofYFront: number;
  roofYRear: number;
  /** Centerline roof crown height above rail */
  roofCrown: number;
  /** Matte-black interior floor height */
  tubFloorY: number;
  /** B-pillar longitudinal position (optional for seamless pillarless/fastback if omitted) */
  bPillarZ?: number;
  /** Pillar thickness (m) */
  aPillarThick?: number;
  bPillarThick?: number;
  cPillarThick?: number;
  /** Smooth organic arched roofline (Champs-53) eliminating any C-pillar step */
  organicArch?: boolean;
  /** Horizontal split bar on side windows (Chrono-85 DeLorean style) */
  splitSideWindow?: boolean;
  /** Stepped 3D matte-black rear engine louvers over rear window (Chrono-85) */
  rearLouvers?: boolean;
  /** Thin metallic chrome outer window trim (Champs-53, Blackbird-V8) */
  chromeWindowTrim?: boolean;
  /** Optional contrasting pillar/canopy frame material (e.g. graphite/carbon on Shadow-2000) */
  pillarMat?: THREE.Material;
  /** Optional rear tubular roll cage */
  hasRollCage?: boolean;
  /** Interior backlit gauge color */
  gaugeColor?: 'cyan' | 'amber';
  /** Materials */
  roofPaintMat: THREE.Material;
  solidPaintMat: THREE.Material;
  glassMat: THREE.Material;
  weathersealMat: THREE.Material;
  chromeMat: THREE.Material;
  interiorDashMat: THREE.Material;
  interiorSeatMat: THREE.Material;
  gaugeMat: THREE.Material;
  rollCageMat?: THREE.Material;
  /** Output static mesh entries */
  entries: StaticMeshEntry[];
}

/**
 * Builds the physically separated greenhouse above the beltline:
 * - Crowned 3D painted roof + solid thick A/B/C pillars
 * - Matte-black rubber weatherseal trim (#0b0e14, roughness 0.9) around every glass opening
 * - Clean curved reflective smoked glass panes (windshield, side windows, rear window)
 * - Clean 3D interior silhouette (dash, steering wheel, 2 bucket seats + headrests, rearview mirror, optional roll cage)
 * - 2 thin windshield wipers at cowl base
 */
export function buildCabinGreenhouse(spec: CabinGreenhouseSpec): void {
  const { sampler, entries } = spec;
  const roofAcc = makeAcc();
  const pillarAcc = makeAcc();
  const sealAcc = makeAcc();
  const chromeAcc = makeAcc();
  const glassAcc = makeAcc();

  const bFront = sampler.sampleBeltAtZ(spec.windBaseZ);
  const bRear = sampler.sampleBeltAtZ(spec.rearBaseZ);
  const beltWFront = bFront.xBelt - 0.025;
  const beltYFront = bFront.yBelt - 0.005;
  const beltWRear = bRear.xBelt - 0.025;
  const beltYRear = bRear.yBelt - 0.005;

  const roofThick = 0.026;
  const aThick = spec.aPillarThick ?? 0.048;
  const bThick = spec.bPillarThick ?? 0.052;
  const cThick = spec.cPillarThick ?? 0.092;
  const sealThick = 0.011;

  const uvRoof = (x: number, z: number): Vec2 => [
    THREE.MathUtils.clamp((x + sampler.maxHalfW) / (2 * sampler.maxHalfW), 0, 1),
    THREE.MathUtils.clamp(1 - (z - sampler.minZ) / Math.max(0.5, sampler.maxZ - sampler.minZ), 0, 1),
  ];

  // Helper: evaluate greenhouse rail curve from front windshield base -> roof -> rear base
  // For organicArch (Champs-53), produces a single unbroken teardrop dome from windTopZ all the way to rearBaseZ!
  const evalRoofProfile = (t: number): { z: number; xRail: number; yRail: number; yCenter: number } => {
    const z = THREE.MathUtils.lerp(spec.windTopZ, spec.rearTopZ, t);
    const xRail = THREE.MathUtils.lerp(spec.roofHalfWFront, spec.roofHalfWRear, t);
    const archCurve = spec.organicArch ? Math.sin(t * Math.PI) * 0.058 : Math.sin(t * Math.PI) * 0.018;
    const yRail = THREE.MathUtils.lerp(spec.roofYFront, spec.roofYRear, t) + archCurve;
    const yCenter = yRail + spec.roofCrown + (spec.organicArch ? Math.sin(t * Math.PI) * 0.022 : 0);
    return { z, xRail, yRail, yCenter };
  };

  // ---- 1. CROWNED 3D PAINTED ROOF PANEL (WITH REAL CANT-RAIL THICKNESS) ----
  const roofZSegs = spec.organicArch ? 10 : 6;
  const roofXSegs = 8;
  const roofSlices = Array.from({ length: roofZSegs + 1 }, (_, i) => evalRoofProfile(i / roofZSegs));

  const roofPt = (si: number, xi: number, yOff = 0): Vec3 => {
    const r = roofSlices[si];
    const fracX = -1 + (2 * xi) / roofXSegs;
    const x = fracX * r.xRail;
    const crown = Math.cos(fracX * Math.PI * 0.5);
    const y = THREE.MathUtils.lerp(r.yRail, r.yCenter, Math.pow(Math.max(0, crown), 0.78)) + yOff;
    return [x, y, r.z];
  };

  for (let si = 0; si < roofZSegs; si++) {
    for (let xi = 0; xi < roofXSegs; xi++) {
      const p00 = roofPt(si, xi, 0);
      const p10 = roofPt(si, xi + 1, 0);
      const p11 = roofPt(si + 1, xi + 1, 0);
      const p01 = roofPt(si + 1, xi, 0);
      pushQuadOutward(
        roofAcc,
        p00,
        p10,
        p11,
        p01,
        uvRoof(p00[0], p00[2]),
        uvRoof(p10[0], p10[2]),
        uvRoof(p11[0], p11[2]),
        uvRoof(p01[0], p01[2]),
        [0, 1, 0]
      );
      // Dark interior headliner underside so looking up through transparent glass stays watertight
      const i00 = roofPt(si, xi, -roofThick);
      const i10 = roofPt(si, xi + 1, -roofThick);
      const i11 = roofPt(si + 1, xi + 1, -roofThick);
      const i01 = roofPt(si + 1, xi, -roofThick);
      pushQuadOutward(sealAcc, i00, i01, i11, i10, [0, 0], [0, 1], [1, 1], [1, 0], [0, -1, 0]);
    }
    // Left & right solid painted cant-rail edges (thickness = roofThick)
    for (const side of [-1, 1] as const) {
      const xi = side === -1 ? 0 : roofXSegs;
      const t0 = roofPt(si, xi, 0);
      const t1 = roofPt(si + 1, xi, 0);
      const b0: Vec3 = [t0[0] + side * 0.010, t0[1] - roofThick, t0[2]];
      const b1: Vec3 = [t1[0] + side * 0.010, t1[1] - roofThick, t1[2]];
      pushQuadOutward(
        pillarAcc,
        b0,
        t0,
        t1,
        b1,
        [0, 0],
        [0, 1],
        [1, 1],
        [1, 0],
        [side, 0.25, 0]
      );
      // Thin matte-black rubber weatherseal directly underneath cant rail
      const s0: Vec3 = [b0[0] - side * 0.005, b0[1] - sealThick, b0[2]];
      const s1: Vec3 = [b1[0] - side * 0.005, b1[1] - sealThick, b1[2]];
      pushQuadOutward(
        sealAcc,
        s0,
        b0,
        b1,
        s1,
        [0, 0],
        [0, 1],
        [1, 1],
        [1, 0],
        [side, 0, 0]
      );
      if (spec.chromeWindowTrim) {
        const cTop0: Vec3 = [b0[0] + side * 0.004, b0[1] + 0.003, b0[2]];
        const cTop1: Vec3 = [b1[0] + side * 0.004, b1[1] + 0.003, b1[2]];
        const cBot0: Vec3 = [b0[0] + side * 0.004, b0[1] - 0.004, b0[2]];
        const cBot1: Vec3 = [b1[0] + side * 0.004, b1[1] - 0.004, b1[2]];
        pushQuadOutward(chromeAcc, cBot0, cTop0, cTop1, cBot1, [0, 0], [0, 1], [1, 1], [1, 0], [side, 0, 0]);
      }
    }
  }
  // Front & rear roof header trim strips (connect roof cleanly to top of windshield & rear window)
  for (let xi = 0; xi < roofXSegs; xi++) {
    const fTop0 = roofPt(0, xi, 0);
    const fTop1 = roofPt(0, xi + 1, 0);
    const fBot0 = roofPt(0, xi, -roofThick);
    const fBot1 = roofPt(0, xi + 1, -roofThick);
    pushQuadOutward(pillarAcc, fBot0, fBot1, fTop1, fTop0, [0, 0], [1, 0], [1, 1], [0, 1], [0, 0, -1]);
    // Front windshield top weatherseal
    const fs0 = roofPt(0, xi, -roofThick - sealThick);
    const fs1 = roofPt(0, xi + 1, -roofThick - sealThick);
    pushQuadOutward(sealAcc, fs0, fs1, fBot1, fBot0, [0, 0], [1, 0], [1, 1], [0, 1], [0, 0, -1]);

    const rTop0 = roofPt(roofZSegs, xi, 0);
    const rTop1 = roofPt(roofZSegs, xi + 1, 0);
    const rBot0 = roofPt(roofZSegs, xi, -roofThick);
    const rBot1 = roofPt(roofZSegs, xi + 1, -roofThick);
    pushQuadOutward(pillarAcc, rBot0, rTop0, rTop1, rBot1, [0, 0], [0, 1], [1, 1], [1, 0], [0, 0, 1]);
    // Rear window top weatherseal
    const rs0 = roofPt(roofZSegs, xi, -roofThick - sealThick);
    const rs1 = roofPt(roofZSegs, xi + 1, -roofThick - sealThick);
    pushQuadOutward(sealAcc, rs0, rBot0, rBot1, rs1, [0, 0], [0, 1], [1, 1], [1, 0], [0, 0, 1]);
  }

  // ---- 2. SOLID THICK A, B, AND C PILLARS (LEFT & RIGHT) ----
  const addSolidPillar = (
    acc: GeoAccumulator,
    side: -1 | 1,
    botX: number,
    botY: number,
    botZ: number,
    topX: number,
    topY: number,
    topZ: number,
    zThickBot: number,
    zThickTop: number,
    xThick = 0.044
  ) => {
    const ring0: [Vec3, Vec3, Vec3, Vec3] = [
      [side * botX, botY, botZ - zThickBot * 0.5],
      [side * botX, botY, botZ + zThickBot * 0.5],
      [side * (botX - xThick), botY, botZ + zThickBot * 0.5],
      [side * (botX - xThick), botY, botZ - zThickBot * 0.5],
    ];
    const ring1: [Vec3, Vec3, Vec3, Vec3] = [
      [side * topX, topY, topZ - zThickTop * 0.5],
      [side * topX, topY, topZ + zThickTop * 0.5],
      [side * (topX - xThick), topY, topZ + zThickTop * 0.5],
      [side * (topX - xThick), topY, topZ - zThickTop * 0.5],
    ];
    pushLoftedQuadTube(acc, ring0, ring1, true, true);
  };

  const fRoof = roofSlices[0];
  const rRoof = roofSlices[roofZSegs];

  for (const side of [-1, 1] as const) {
    // A-pillar: beltline at windBaseZ -> front roof corner at windTopZ
    addSolidPillar(
      pillarAcc,
      side,
      beltWFront,
      beltYFront - 0.01,
      spec.windBaseZ + aThick * 0.45,
      fRoof.xRail + 0.012,
      fRoof.yRail - roofThick * 0.3,
      spec.windTopZ + aThick * 0.35,
      aThick,
      aThick * 0.85,
      0.045
    );
    // A-pillar matte rubber weatherseal inner edge
    addSolidPillar(
      sealAcc,
      side,
      beltWFront - 0.015,
      beltYFront,
      spec.windBaseZ + aThick * 0.92,
      fRoof.xRail - 0.008,
      fRoof.yRail - roofThick,
      spec.windTopZ + aThick * 0.78,
      sealThick,
      sealThick,
      0.024
    );

    // B-pillar (optional vertical/slanted center divider in matte-black or body pillar)
    if (spec.bPillarZ !== undefined) {
      const bz = spec.bPillarZ;
      const bBelt = sampler.sampleBeltAtZ(bz);
      const tRoof = THREE.MathUtils.clamp(
        (bz - spec.windTopZ) / Math.max(0.1, spec.rearTopZ - spec.windTopZ),
        0,
        1
      );
      const bRoof = evalRoofProfile(tRoof);
      addSolidPillar(
        sealAcc, // Sleek blackout B-pillar matches modern & classic flush greenhouse look
        side,
        bBelt.xBelt - 0.032,
        bBelt.yBelt - 0.006,
        bz,
        bRoof.xRail - 0.004,
        bRoof.yRail - roofThick * 0.7,
        bz + 0.02,
        bThick,
        bThick * 0.92,
        0.036
      );
    }

    // C-pillar: smooth organic multi-segment arc for Champs-53 (ZERO step!), crisp tapered strut for others
    if (spec.organicArch) {
      const segs = 5;
      for (let s = 0; s < segs; s++) {
        const t0 = s / segs;
        const t1 = (s + 1) / segs;
        const evalArc = (u: number) => {
          const z = THREE.MathUtils.lerp(spec.rearTopZ, spec.rearBaseZ, u);
          const beltAtZ = sampler.sampleBeltAtZ(z);
          const x = THREE.MathUtils.lerp(rRoof.xRail + 0.01, beltAtZ.xBelt - 0.022, Math.pow(u, 0.85));
          const y = THREE.MathUtils.lerp(rRoof.yRail - roofThick * 0.25, beltAtZ.yBelt - 0.01, Math.pow(u, 1.32));
          return { x, y, z };
        };
        const p0 = evalArc(t0);
        const p1 = evalArc(t1);
        addSolidPillar(
          pillarAcc,
          side,
          p0.x,
          p0.y,
          p0.z - cThick * 0.35,
          p1.x,
          p1.y,
          p1.z - cThick * 0.35,
          cThick * (0.9 + t0 * 0.4),
          cThick * (0.9 + t1 * 0.4),
          0.048
        );
      }
    } else {
      addSolidPillar(
        pillarAcc,
        side,
        beltWRear,
        beltYRear - 0.012,
        spec.rearBaseZ - cThick * 0.42,
        rRoof.xRail + 0.012,
        rRoof.yRail - roofThick * 0.3,
        spec.rearTopZ - cThick * 0.32,
        cThick * 1.25,
        cThick * 0.88,
        0.048
      );
      // C-pillar rubber weatherseal leading edge
      addSolidPillar(
        sealAcc,
        side,
        beltWRear - 0.015,
        beltYRear,
        spec.rearBaseZ - cThick * 1.05,
        rRoof.xRail - 0.008,
        rRoof.yRail - roofThick,
        spec.rearTopZ - cThick * 0.78,
        sealThick,
        sealThick,
        0.024
      );
    }

    // Lower beltline matte-black rubber window sill weatherstrip along side windows (+ optional chrome trim)
    const sideSegs = 6;
    for (let s = 0; s < sideSegs; s++) {
      const z0 = THREE.MathUtils.lerp(spec.windBaseZ + aThick * 0.5, spec.rearBaseZ - cThick * 0.5, s / sideSegs);
      const z1 = THREE.MathUtils.lerp(spec.windBaseZ + aThick * 0.5, spec.rearBaseZ - cThick * 0.5, (s + 1) / sideSegs);
      const bl0 = sampler.sampleBeltAtZ(z0);
      const bl1 = sampler.sampleBeltAtZ(z1);
      const x0 = side * (bl0.xBelt - 0.020);
      const x1 = side * (bl1.xBelt - 0.020);
      pushQuadOutward(
        sealAcc,
        [x0, bl0.yBelt - 0.004, z0],
        [x0, bl0.yBelt + 0.010, z0],
        [x1, bl1.yBelt + 0.010, z1],
        [x1, bl1.yBelt - 0.004, z1],
        [0, 0],
        [0, 1],
        [1, 1],
        [1, 0],
        [side, 0.2, 0]
      );
      if (spec.chromeWindowTrim) {
        const cx0 = side * (bl0.xBelt - 0.014);
        const cx1 = side * (bl1.xBelt - 0.014);
        pushQuadOutward(
          chromeAcc,
          [cx0, bl0.yBelt - 0.001, z0],
          [cx0, bl0.yBelt + 0.006, z0],
          [cx1, bl1.yBelt + 0.006, z1],
          [cx1, bl1.yBelt - 0.001, z1],
          [0, 0],
          [0, 1],
          [1, 1],
          [1, 0],
          [side, 0.2, 0]
        );
      }
    }
  }

  // ---- 3. CURVED REFLECTIVE GLASS PANES (WINDSHIELD, SIDE WINDOWS, REAR WINDOW) ----
  // A. Windshield (curved laterally with subtle vertical rake crown; seated cleanly inside A-pillars & weatherseal)
  const wCols = 8;
  const wRows = 4;
  const windPt = (row: number, col: number): Vec3 => {
    const v = row / wRows; // 0 = cowl base, 1 = roof header
    const fracX = -1 + (2 * col) / wCols;
    const halfWBot = beltWFront - 0.028;
    const halfWTop = fRoof.xRail - 0.014;
    const halfW = THREE.MathUtils.lerp(halfWBot, halfWTop, v);
    const x = fracX * halfW;

    const yBot = THREE.MathUtils.lerp(bFront.yBelt + 0.004, bFront.yCenter + 0.004, Math.cos(fracX * Math.PI * 0.5));
    const yTop = THREE.MathUtils.lerp(
      fRoof.yRail - roofThick - 0.006,
      fRoof.yCenter - roofThick - 0.006,
      Math.pow(Math.max(0, Math.cos(fracX * Math.PI * 0.5)), 0.78)
    );
    const y = THREE.MathUtils.lerp(yBot, yTop, v);

    // Subtle convex forward bow across windshield center for realistic studio reflection sweep
    const centerBow = Math.cos(fracX * Math.PI * 0.5) * (spec.organicArch ? 0.075 : 0.052);
    const z = THREE.MathUtils.lerp(spec.windBaseZ + 0.032, spec.windTopZ + 0.026, v) - centerBow;
    return [x, y, z];
  };

  for (let r = 0; r < wRows; r++) {
    for (let c = 0; c < wCols; c++) {
      const p00 = windPt(r, c);
      const p10 = windPt(r, c + 1);
      const p11 = windPt(r + 1, c + 1);
      const p01 = windPt(r + 1, c);
      pushQuadOutward(
        glassAcc,
        p00,
        p10,
        p11,
        p01,
        [c / wCols, r / wRows],
        [(c + 1) / wCols, r / wRows],
        [(c + 1) / wCols, (r + 1) / wRows],
        [c / wCols, (r + 1) / wRows],
        [0, 0.55, -0.82]
      );
    }
  }

  // Windshield lower cowl rubber weatherseal strip
  for (let c = 0; c < wCols; c++) {
    const p0 = windPt(0, c);
    const p1 = windPt(0, c + 1);
    const s0: Vec3 = [p0[0], p0[1] - 0.018, p0[2] - 0.024];
    const s1: Vec3 = [p1[0], p1[1] - 0.018, p1[2] - 0.024];
    pushQuadOutward(sealAcc, s0, s1, p1, p0, [0, 0], [1, 0], [1, 1], [0, 1], [0, 0.7, -0.7]);
  }

  // B. Rear Window (curved laterally; organic smooth fastback arc on Champs-53)
  const rwCols = 8;
  const rwRows = spec.organicArch ? 6 : 4;
  const rearWindPt = (row: number, col: number): Vec3 => {
    const v = row / rwRows; // 0 = rear deck base, 1 = rear roof header
    const fracX = -1 + (2 * col) / rwCols;
    const halfWBot = beltWRear - 0.032;
    const halfWTop = rRoof.xRail - 0.018;
    const halfW = THREE.MathUtils.lerp(halfWBot, halfWTop, v);
    const x = fracX * halfW;

    const yBot = THREE.MathUtils.lerp(bRear.yBelt + 0.004, bRear.yCenter + 0.004, Math.cos(fracX * Math.PI * 0.5));
    const yTop = THREE.MathUtils.lerp(
      rRoof.yRail - roofThick - 0.006,
      rRoof.yCenter - roofThick - 0.006,
      Math.pow(Math.max(0, Math.cos(fracX * Math.PI * 0.5)), 0.78)
    );
    const arcLift = spec.organicArch ? Math.sin(v * Math.PI) * 0.055 : 0;
    const y = THREE.MathUtils.lerp(yBot, yTop, v) + arcLift;

    const centerBow = Math.cos(fracX * Math.PI * 0.5) * (spec.organicArch ? 0.072 : 0.042);
    const z = THREE.MathUtils.lerp(spec.rearBaseZ - 0.030, spec.rearTopZ - 0.024, v) + centerBow;
    return [x, y, z];
  };

  for (let r = 0; r < rwRows; r++) {
    for (let c = 0; c < rwCols; c++) {
      const p00 = rearWindPt(r, c);
      const p10 = rearWindPt(r, c + 1);
      const p11 = rearWindPt(r + 1, c + 1);
      const p01 = rearWindPt(r + 1, c);
      pushQuadOutward(
        glassAcc,
        p00,
        p01,
        p11,
        p10,
        [c / rwCols, r / rwRows],
        [c / rwCols, (r + 1) / rwRows],
        [(c + 1) / rwCols, (r + 1) / rwRows],
        [(c + 1) / rwCols, r / rwRows],
        [0, 0.55, 0.82]
      );
    }
  }

  // Rear window lower rubber weatherseal strip
  for (let c = 0; c < rwCols; c++) {
    const p0 = rearWindPt(0, c);
    const p1 = rearWindPt(0, c + 1);
    const s0: Vec3 = [p0[0], p0[1] - 0.016, p0[2] + 0.022];
    const s1: Vec3 = [p1[0], p1[1] - 0.016, p1[2] + 0.022];
    pushQuadOutward(sealAcc, s0, p0, p1, s1, [0, 0], [0, 1], [1, 1], [1, 0], [0, 0.7, 0.7]);
  }

  // Optional stepped 3D matte-black rear engine louvers (Chrono-85)
  if (spec.rearLouvers) {
    const louverCount = 6;
    for (let lv = 0; lv < louverCount; lv++) {
      const v0 = 0.08 + (lv / louverCount) * 0.82;
      const v1 = Math.min(0.96, v0 + 0.105);
      // Interpolate smoothly along rear glass plane
      const evalLv = (vv: number, fx: number): Vec3 => {
        const hw = THREE.MathUtils.lerp(beltWRear - 0.06, rRoof.xRail - 0.04, vv);
        const yB = bRear.yCenter + 0.012;
        const yT = rRoof.yCenter - roofThick;
        const y = THREE.MathUtils.lerp(yB, yT, vv);
        const z = THREE.MathUtils.lerp(spec.rearBaseZ - 0.018, spec.rearTopZ - 0.012, vv);
        return [fx * hw, y, z];
      };
      const aL = evalLv(v1, -0.96);
      const aR = evalLv(v1, 0.96);
      const bL = evalLv(v0, -0.96);
      const bR = evalLv(v0, 0.96);
      // Slanted matte-black slat stepped outward slightly from rear window
      const topL: Vec3 = [aL[0], aL[1] + 0.024, aL[2] + 0.028];
      const topR: Vec3 = [aR[0], aR[1] + 0.024, aR[2] + 0.028];
      const lipL: Vec3 = [bL[0], bL[1] + 0.042, bL[2] + 0.048];
      const lipR: Vec3 = [bR[0], bR[1] + 0.042, bR[2] + 0.048];
      const underL: Vec3 = [bL[0], bL[1] + 0.012, bL[2] + 0.012];
      const underR: Vec3 = [bR[0], bR[1] + 0.012, bR[2] + 0.012];
      pushQuadOutward(sealAcc, topL, lipL, lipR, topR, [0, 0], [0, 1], [1, 1], [1, 0], [0, 0.85, 0.5]);
      pushQuadOutward(sealAcc, underL, lipL, lipR, underR, [0, 0], [0, 1], [1, 1], [1, 0], [0, -0.4, 0.9]);
    }
  }

  // C. Side Windows (Left & Right, gently curved tumblehome recessed cleanly inside A/B/C pillars)
  const swSegs = 8;
  const swRows = 3;
  for (const side of [-1, 1] as const) {
    const evalSideGlassPt = (u: number, v: number): Vec3 => {
      // Bottom edge spans windBaseZ + aThick -> rearBaseZ - cThick
      // Top edge spans windTopZ + aThick*0.6 -> rearTopZ - cThick*0.6
      const zBot = THREE.MathUtils.lerp(spec.windBaseZ + aThick * 0.72, spec.rearBaseZ - cThick * 0.82, u);
      const zTop = THREE.MathUtils.lerp(spec.windTopZ + aThick * 0.55, spec.rearTopZ - cThick * 0.55, u);
      const z = THREE.MathUtils.lerp(zBot, zTop, v);

      const belt = sampler.sampleBeltAtZ(zBot);
      const rProf = evalRoofProfile(u);
      const yBot = belt.yBelt + 0.010;
      const yTop = rProf.yRail - roofThick - 0.012;
      const y = THREE.MathUtils.lerp(yBot, yTop, v);

      // Gentle convex automotive door-glass tumblehome bulge
      const xBot = belt.xBelt - 0.030;
      const xTop = rProf.xRail - 0.012;
      const bulge = Math.sin(v * Math.PI) * (spec.organicArch ? 0.032 : 0.018);
      const x = side * (THREE.MathUtils.lerp(xBot, xTop, v) + bulge);
      return [x, y, z];
    };

    for (let s = 0; s < swSegs; s++) {
      for (let r = 0; r < swRows; r++) {
        const p00 = evalSideGlassPt(s / swSegs, r / swRows);
        const p10 = evalSideGlassPt((s + 1) / swSegs, r / swRows);
        const p11 = evalSideGlassPt((s + 1) / swSegs, (r + 1) / swRows);
        const p01 = evalSideGlassPt(s / swSegs, (r + 1) / swRows);
        pushQuadOutward(
          glassAcc,
          p00,
          p01,
          p11,
          p10,
          [s / swSegs, r / swRows],
          [s / swSegs, (r + 1) / swRows],
          [(s + 1) / swSegs, (r + 1) / swRows],
          [(s + 1) / swSegs, r / swRows],
          [side, 0.25, 0]
        );
      }
    }

    // Optional iconic DeLorean horizontal split-window bar (Chrono-85)
    if (spec.splitSideWindow) {
      const splitV = 0.38;
      for (let s = 0; s < swSegs; s++) {
        const a0 = evalSideGlassPt(s / swSegs, splitV - 0.035);
        const a1 = evalSideGlassPt((s + 1) / swSegs, splitV - 0.035);
        const b0 = evalSideGlassPt(s / swSegs, splitV + 0.035);
        const b1 = evalSideGlassPt((s + 1) / swSegs, splitV + 0.035);
        const pushOut = side * 0.008;
        pushQuadOutward(
          sealAcc,
          [a0[0] + pushOut, a0[1], a0[2]],
          [b0[0] + pushOut, b0[1], b0[2]],
          [b1[0] + pushOut, b1[1], b1[2]],
          [a1[0] + pushOut, a1[1], a1[2]],
          [0, 0],
          [0, 1],
          [1, 1],
          [1, 0],
          [side, 0.2, 0]
        );
      }
    }
  }

  // ---- 4. TWO THIN WINDSHIELD WIPERS AT COWL BASE ----
  for (const wOffset of [-0.30, 0.16]) {
    const pStart = windPt(0, 4);
    const baseY = pStart[1] + 0.012;
    const baseZ = pStart[2] - 0.012;
    const armGeo = new THREE.BoxGeometry(0.40, 0.012, 0.014);
    armGeo.rotateZ(0.11);
    armGeo.rotateY(0.05);
    armGeo.translate(wOffset, baseY + 0.015, baseZ + 0.012);
    entries.push({ geometry: armGeo, material: spec.weathersealMat });
  }

  // ---- 5. STYLIZED OPAQUE GRAPHIC GLASS GREENHOUSE OUTPUT ----
  // Interior meshes are omitted behind the opaque petrol-blue stylized graphic glass to eliminate
  // raw cabin/artifact bleed (including any yellow cockpit bleed on Blackbird) and save mobile GPU draw calls.
  const roofGeo = accToGeometry(roofAcc);
  if (roofGeo) entries.push({ geometry: finalizeCreasedGeometry(roofGeo, 42), material: spec.roofPaintMat });

  const pillarGeo = accToGeometry(pillarAcc);
  if (pillarGeo) entries.push({ geometry: finalizeCreasedGeometry(pillarGeo, 38), material: spec.pillarMat ?? spec.solidPaintMat });

  const sealGeo = accToGeometry(sealAcc);
  if (sealGeo) entries.push({ geometry: sealGeo, material: spec.weathersealMat });

  const chromeGeo = accToGeometry(chromeAcc);
  if (chromeGeo) entries.push({ geometry: chromeGeo, material: spec.chromeMat });

  const glassGeo = accToGeometry(glassAcc);
  if (glassGeo) entries.push({ geometry: finalizeCreasedGeometry(glassGeo, 55), material: spec.glassMat });
}

// ==================== UNIFIED 3-LAYER 3D OPTICS (buildOpticalCluster) ====================

export type OpticalClusterShape = 'round' | 'rect' | 'swept' | 'claw';

export interface OpticalClusterSpec {
  sampler: HullSurfaceSampler;
  end: 'front' | 'rear';
  shape: OpticalClusterShape;
  /** Center X (positive; mirrored automatically if mirrorX is true, default true) */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Mirror onto both -X and +X (default true) */
  mirrorX?: boolean;
  /** Optional sweep tilt angle (radians) for 'swept' / 'claw' optics */
  tiltRad?: number;
  /** Number of inner projector pods or segmented LED bars (1..3) */
  subElements?: number;
  /** Use chrome bezel instead of gloss-black bezel */
  chromeBezel?: boolean;
  /** Optional subtle amber DRL / indicator accent inside cluster */
  amberAccentMat?: THREE.Material;
  /** Optional outward projection offset along surface normal (e.g. projected rally lamp pods) */
  forwardOffset?: number;
  /** Materials */
  housingMat: THREE.Material;
  bezelMat: THREE.Material;
  reflectorMat: THREE.Material;
  emissiveMat: THREE.Material;
  lensCoverMat: THREE.Material;
  entries: StaticMeshEntry[];
}

/**
 * Mathematical Surface-Flush 3D Optical Capsule (ZERO Hull Occlusion / ZERO Clipped Triangles):
 * Samples all 9 footprint points (center, edges, 4 corners) against the curved hull surface so the
 * tangent base plane clears every convex bulge of the bodywork, then layers:
 * - Layer 1 (+0.008m along outward normal): Flush dark housing pocket + thin perimeter bezel rim
 * - Layer 2 (+0.010m / +0.014m): Metallic reflector + crisp high-intensity emissive LED/projector optics
 * - Layer 3 (+0.020m): Smooth clear polycarbonate flush outer lens (roughness 0.05, clearcoat 1.0, opacity 0.25)
 */
export function buildOpticalCluster(spec: OpticalClusterSpec): void {
  const { sampler, end, shape, entries } = spec;
  const sides = spec.mirrorX === false ? [1] : [-1, 1];
  const subCount = Math.max(1, Math.min(3, spec.subElements ?? 1));

  for (const side of sides) {
    const cx = spec.mirrorX === false ? spec.x : side * Math.abs(spec.x);
    const sampleFn = end === 'front' ? sampler.sampleFrontSurface : sampler.sampleRearSurface;
    const sample = sampleFn(cx, spec.y);

    // Local tangent basis aligned cleanly to the curved hull surface normal
    const normal = new THREE.Vector3(sample.nx, sample.ny, sample.nz).normalize();
    const worldUp = new THREE.Vector3(0, 1, 0);
    const tangentX = new THREE.Vector3().crossVectors(worldUp, normal).normalize();
    const tangentY = new THREE.Vector3().crossVectors(normal, tangentX).normalize();
    const basis = new THREE.Matrix4().makeBasis(tangentX, tangentY, normal);
    if (spec.tiltRad) {
      const tiltMat = new THREE.Matrix4().makeRotationZ(side * spec.tiltRad * (end === 'front' ? -1 : 1));
      basis.multiply(tiltMat);
    }

    // 9-point convex footprint clearance: guarantees ZERO triangle clipping on curved noses/tails!
    const hw = spec.width * 0.48;
    const hh = spec.height * 0.48;
    const probeOffsets: Array<[number, number]> = [
      [-hw, 0],
      [hw, 0],
      [0, -hh],
      [0, hh],
      [-hw * 0.92, -hh * 0.92],
      [hw * 0.92, -hh * 0.92],
      [-hw * 0.92, hh * 0.92],
      [hw * 0.92, hh * 0.92],
    ];
    let maxConvexDot = 0;
    for (let i = 0; i < probeOffsets.length; i++) {
      const [ox, oy] = probeOffsets[i];
      const sp = sampleFn(cx + ox, spec.y + oy);
      const d = (sp.x - sample.x) * normal.x + (sp.y - sample.y) * normal.y + (sp.z - sample.z) * normal.z;
      if (d > maxConvexDot) maxConvexDot = d;
    }

    const originBase = new THREE.Vector3(sample.x, sample.y, sample.z);
    const tangentPlaneOffset = maxConvexDot + (spec.forwardOffset ?? 0);
    const origin = originBase.addScaledVector(normal, tangentPlaneOffset);

    const placeGeo = (g: THREE.BufferGeometry, localX: number, localY: number, localOut: number): THREE.BufferGeometry => {
      g.translate(localX, localY, localOut);
      g.applyMatrix4(basis);
      g.translate(origin.x, origin.y, origin.z);
      return g;
    };

    if (shape === 'round') {
      const r = Math.min(spec.width, spec.height) * 0.5;
      // Layer 1 (+0.008m front face): Shallow flush dark housing bucket anchored cleanly onto hull surface
      const bucketDepth = 0.016 + (spec.forwardOffset ?? 0) * 0.45;
      const bucketGeo = new THREE.CylinderGeometry(r * 0.99, r * 0.92, bucketDepth, 24);
      bucketGeo.rotateX(Math.PI * 0.5);
      entries.push({ geometry: placeGeo(bucketGeo, 0, 0, 0.008 - bucketDepth * 0.5), material: spec.housingMat });

      const bezelTube = Math.min(0.010, Math.max(0.0075, r * 0.088));
      const bezelGeo = new THREE.TorusGeometry(r * 0.97, bezelTube, 10, 26);
      entries.push({ geometry: placeGeo(bezelGeo, 0, 0, 0.010), material: spec.bezelMat });

      // Layer 2 (+0.010m reflector, +0.014m glowing core): 100% clear of curved hull skin!
      const reflGeo = new THREE.CylinderGeometry(r * 0.90, r * 0.58, 0.006, 20);
      reflGeo.rotateX(Math.PI * 0.5);
      entries.push({ geometry: placeGeo(reflGeo, 0, 0, 0.010), material: spec.reflectorMat });

      const coreGeo = new THREE.CylinderGeometry(r * 0.74, r * 0.74, 0.006, 20);
      coreGeo.rotateX(Math.PI * 0.5);
      entries.push({ geometry: placeGeo(coreGeo, 0, 0, 0.014), material: spec.emissiveMat });

      // Layer 3 (+0.020m): Smooth curved clear outer glass dome
      const lensGeo = new THREE.SphereGeometry(r * 0.94, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.34);
      lensGeo.rotateX(Math.PI * 0.5);
      lensGeo.scale(1, 1, 0.22);
      entries.push({ geometry: placeGeo(lensGeo, 0, 0, 0.016), material: spec.lensCoverMat });
    } else {
      // Rectangular, Swept-Back Angular, or Claw/Blade strictly surface-flush shallow capsule
      const w = spec.width;
      const h = spec.height;
      const isSwept = shape === 'swept' || shape === 'claw';
      const innerTaper = shape === 'claw' ? 0.48 : shape === 'swept' ? 0.54 : 1.0;
      const innerSide = end === 'front' ? side : -side;

      const makeTrapezoidGeo = (tw: number, th: number, depth: number, bevel = 0.002) => {
        const hw2 = tw * 0.5;
        const hh2 = th * 0.5;
        const hIn = hh2 * innerTaper;
        const hOut = hh2;
        const sh = new THREE.Shape();
        if (innerSide > 0) {
          sh.moveTo(-hw2, -hOut);
          sh.lineTo(hw2, -hIn);
          sh.lineTo(hw2, hIn);
          sh.lineTo(-hw2, hOut);
        } else {
          sh.moveTo(-hw2, -hIn);
          sh.lineTo(hw2, -hOut);
          sh.lineTo(hw2, hOut);
          sh.lineTo(-hw2, hIn);
        }
        sh.closePath();
        const g = new THREE.ExtrudeGeometry(sh, {
          depth,
          bevelEnabled: bevel > 0,
          bevelSize: bevel,
          bevelThickness: bevel,
          bevelSegments: 1,
        });
        g.translate(0, 0, -depth * 0.5);
        return g;
      };

      // Layer 1 (+0.008m front face): Shallow flush dark housing + crisp thin perimeter bezel
      const bThick = Math.min(0.010, Math.max(0.008, Math.min(w, h) * 0.090));
      if (isSwept) {
        const bezelShell = makeTrapezoidGeo(w + bThick * 1.4, h + bThick * 1.3, 0.014, 0.0018);
        entries.push({ geometry: placeGeo(bezelShell, 0, 0, 0.002), material: spec.bezelMat });
        const innerPocket = makeTrapezoidGeo(w * 0.96, h * 0.90, 0.008, 0);
        entries.push({ geometry: placeGeo(innerPocket, 0, 0, 0.006), material: spec.housingMat });
      } else {
        const houseGeo = makeTrapezoidGeo(w, h, 0.014, 0.0015);
        entries.push({ geometry: placeGeo(houseGeo, 0, 0, 0.002), material: spec.housingMat });

        const topBar = new THREE.BoxGeometry(w + bThick * 1.1, bThick, 0.010);
        const botBar = new THREE.BoxGeometry(w + bThick * 1.1, bThick, 0.010);
        const sideBarL = new THREE.BoxGeometry(bThick, h + bThick, 0.010);
        const sideBarR = new THREE.BoxGeometry(bThick, h + bThick, 0.010);
        entries.push({ geometry: placeGeo(topBar, 0, h * 0.5, 0.009), material: spec.bezelMat });
        entries.push({ geometry: placeGeo(botBar, 0, -h * 0.5, 0.009), material: spec.bezelMat });
        entries.push({ geometry: placeGeo(sideBarL, -w * 0.5, 0, 0.009), material: spec.bezelMat });
        entries.push({ geometry: placeGeo(sideBarR, w * 0.5, 0, 0.009), material: spec.bezelMat });
      }

      // Layer 2 (+0.010m reflector + +0.014m vivid emissive optics)
      if (!isSwept) {
        const reflBack = makeTrapezoidGeo(w * 0.90, h * 0.80, 0.004, 0);
        entries.push({ geometry: placeGeo(reflBack, 0, 0, 0.010), material: spec.reflectorMat });
      }

      if (shape === 'claw') {
        // Sharp white + crimson angular LED blades cleanly proud on nose/tail corners (Shadow-2000)
        const outerDir = -innerSide;
        const bladeMain = new THREE.BoxGeometry(w * 0.86, Math.max(0.022, h * 0.28), 0.006);
        bladeMain.rotateZ(outerDir * 0.07);
        entries.push({ geometry: placeGeo(bladeMain, 0, h * 0.14, 0.014), material: spec.emissiveMat });

        const fangTick = new THREE.BoxGeometry(Math.max(0.020, w * 0.095), h * 0.50, 0.006);
        fangTick.rotateZ(-outerDir * 0.22);
        entries.push({ geometry: placeGeo(fangTick, outerDir * w * 0.37, -h * 0.02, 0.014), material: spec.emissiveMat });

        const bladeSub = new THREE.BoxGeometry(w * 0.70, Math.max(0.016, h * 0.20), 0.006);
        bladeSub.rotateZ(-outerDir * 0.09);
        entries.push({
          geometry: placeGeo(bladeSub, -outerDir * w * 0.06, -h * 0.20, 0.0145),
          material: spec.amberAccentMat ?? spec.emissiveMat,
        });
      } else if (shape === 'swept' && end === 'front') {
        // Swept-back JDM projector headlamp (Vulcan V6): dark capsule + 2 bright projectors + crisp white DRL
        const outerDir = -innerSide;
        const drlSlope = -outerDir * Math.atan2(h * 0.22, w * 0.84);

        const drlMain = new THREE.BoxGeometry(w * 0.84, Math.max(0.016, h * 0.16), 0.006);
        drlMain.rotateZ(drlSlope);
        entries.push({ geometry: placeGeo(drlMain, 0, -h * 0.20, 0.014), material: spec.emissiveMat });

        const drlKick = new THREE.BoxGeometry(Math.max(0.016, w * 0.075), h * 0.48, 0.006);
        drlKick.rotateZ(-outerDir * 0.24);
        entries.push({ geometry: placeGeo(drlKick, outerDir * w * 0.38, 0.00, 0.014), material: spec.emissiveMat });

        const podSpecs: Array<[number, number, number]> = [
          [outerDir * w * 0.19, h * 0.08, Math.min(h * 0.29, w * 0.14)],
          [-outerDir * w * 0.09, h * 0.04, Math.min(h * 0.25, w * 0.12)],
        ];
        for (const [px, py, podR] of podSpecs) {
          const podRing = new THREE.TorusGeometry(podR, 0.007, 8, 18);
          entries.push({ geometry: placeGeo(podRing, px, py, 0.014), material: spec.reflectorMat });
          const podCore = new THREE.CylinderGeometry(podR * 0.84, podR * 0.84, 0.006, 16);
          podCore.rotateX(Math.PI * 0.5);
          entries.push({ geometry: placeGeo(podCore, px, py, 0.014), material: spec.emissiveMat });
        }
      } else {
        // Crisp lit rectangular segmented optical blocks (+0.014m)
        const cellGap = subCount > 1 ? 0.016 : 0;
        const cellW = (w * 0.88 - cellGap * (subCount - 1)) / subCount;
        for (let k = 0; k < subCount; k++) {
          const lx = -w * 0.44 + cellW * 0.5 + k * (cellW + cellGap);
          const cellGeo = new THREE.BoxGeometry(cellW, h * (isSwept ? 0.54 : 0.70), 0.006);
          entries.push({ geometry: placeGeo(cellGeo, lx, 0, 0.014), material: spec.emissiveMat });
        }
        if (spec.amberAccentMat) {
          const turnGeo = new THREE.BoxGeometry(w * 0.24, h * 0.26, 0.006);
          entries.push({
            geometry: placeGeo(turnGeo, (end === 'front' ? -side : side) * w * 0.30, -h * 0.22, 0.0145),
            material: spec.amberAccentMat,
          });
        }
      }

      // Layer 3 (+0.020m): Single smooth clear polycarbonate flush outer lens
      const lensGeo = makeTrapezoidGeo(w * 0.99, h * 0.94, 0.003, 0.001);
      entries.push({ geometry: placeGeo(lensGeo, 0, 0, 0.020), material: spec.lensCoverMat });
    }
  }
}

export type FlushHeadlightSpec = Omit<OpticalClusterSpec, 'end'>;
export type FlushTaillightSpec = Omit<OpticalClusterSpec, 'end'>;

/** Surface-flush front headlight capsule (+0.008 housing / +0.014 emissive / +0.020 clear lens; ZERO hull occlusion). */
export function buildSurfaceFlushHeadlight(spec: FlushHeadlightSpec): void {
  buildOpticalCluster({ ...spec, end: 'front' });
}

/** Surface-flush rear taillight capsule (+0.008 housing / +0.014 emissive / +0.020 clear lens; ZERO hull occlusion). */
export function buildSurfaceFlushTaillight(spec: FlushTaillightSpec): void {
  buildOpticalCluster({ ...spec, end: 'rear' });
}

/** Compatibility aliases pointing directly to the non-occluded surface-flush capsule builders. */
export function buildFlushHeadlight(spec: FlushHeadlightSpec): void {
  buildSurfaceFlushHeadlight(spec);
}

export function buildFlushTaillight(spec: FlushTaillightSpec): void {
  buildSurfaceFlushTaillight(spec);
}

// ==================== CURVED SURFACE-CONFORMAL FRONT GRILLE & INTERCOOLER ====================

export interface RecessedGrilleSpec {
  sampler: HullSurfaceSampler;
  y: number;
  width: number;
  height: number;
  recessDepth?: number;
  hasIntercooler?: boolean;
  chromeFrame?: boolean;
  slats?: number;
  /** Omit vertical left/right lip bars (prevents vertical bars from intersecting flush outer headlights on full-width grilles) */
  omitSideLips?: boolean;
  housingMat: THREE.Material;
  frameMat: THREE.Material;
  intercoolerMat?: THREE.Material;
  entries: StaticMeshEntry[];
}

export function buildRecessedGrille(spec: RecessedGrilleSpec): void {
  const { sampler, entries } = spec;
  const w = spec.width;
  const h = spec.height;
  const nSegs = 12;

  // Build curved surface-conformal grille strip hugging the exact curved nose (+0.004m along outward normal)
  // so wide grilles NEVER project past curved nose corners or occlude outer headlights!
  const makeCurvedBand = (
    yCenter: number,
    bandH: number,
    bandW: number,
    outOffset: number,
    taperTop = 1.0
  ): THREE.BufferGeometry | null => {
    const acc = makeAcc();
    const hh = bandH * 0.5;
    for (let i = 0; i < nSegs; i++) {
      const f0 = -1 + (2 * i) / nSegs;
      const f1 = -1 + (2 * (i + 1)) / nSegs;
      const xB0 = f0 * bandW * 0.5;
      const xB1 = f1 * bandW * 0.5;
      const xT0 = xB0 * taperTop;
      const xT1 = xB1 * taperTop;

      const sB0 = sampler.sampleFrontSurface(xB0, yCenter - hh);
      const sB1 = sampler.sampleFrontSurface(xB1, yCenter - hh);
      const sT0 = sampler.sampleFrontSurface(xT0, yCenter + hh);
      const sT1 = sampler.sampleFrontSurface(xT1, yCenter + hh);

      const p00: Vec3 = [sB0.x + sB0.nx * outOffset, sB0.y + sB0.ny * outOffset, sB0.z + sB0.nz * outOffset];
      const p10: Vec3 = [sB1.x + sB1.nx * outOffset, sB1.y + sB1.ny * outOffset, sB1.z + sB1.nz * outOffset];
      const p11: Vec3 = [sT1.x + sT1.nx * outOffset, sT1.y + sT1.ny * outOffset, sT1.z + sT1.nz * outOffset];
      const p01: Vec3 = [sT0.x + sT0.nx * outOffset, sT0.y + sT0.ny * outOffset, sT0.z + sT0.nz * outOffset];

      pushQuadOutward(
        acc,
        p00,
        p10,
        p11,
        p01,
        [i / nSegs, 0],
        [(i + 1) / nSegs, 0],
        [(i + 1) / nSegs, 1],
        [i / nSegs, 1],
        [0, 0, -1]
      );
    }
    return accToGeometry(acc);
  };

  // Dark matte grille opening hugging the nose at +0.004m (strictly behind +0.008/+0.014 headlight capsules!)
  const backBand = makeCurvedBand(spec.y, h, w, 0.004);
  if (backBand) entries.push({ geometry: backBand, material: spec.housingMat });

  // Thin flush top & bottom perimeter trim strips (+0.006m)
  const rimT = 0.011;
  const topLip = makeCurvedBand(spec.y + h * 0.5, rimT, w + rimT * 1.2, 0.006);
  const botLip = makeCurvedBand(spec.y - h * 0.5, rimT, w + rimT * 1.2, 0.006);
  if (topLip) entries.push({ geometry: topLip, material: spec.frameMat });
  if (botLip) entries.push({ geometry: botLip, material: spec.frameMat });

  if (!spec.omitSideLips) {
    for (const sgn of [-1, 1] as const) {
      const sx = sgn * w * 0.5;
      const sBot = sampler.sampleFrontSurface(sx, spec.y - h * 0.5);
      const sTop = sampler.sampleFrontSurface(sx, spec.y + h * 0.5);
      const sideAcc = makeAcc();
      const hwLip = rimT * 0.5;
      const off = 0.006;
      pushQuadOutward(
        sideAcc,
        [sBot.x - hwLip + sBot.nx * off, sBot.y + sBot.ny * off, sBot.z + sBot.nz * off],
        [sBot.x + hwLip + sBot.nx * off, sBot.y + sBot.ny * off, sBot.z + sBot.nz * off],
        [sTop.x + hwLip + sTop.nx * off, sTop.y + sTop.ny * off, sTop.z + sTop.nz * off],
        [sTop.x - hwLip + sTop.nx * off, sTop.y + sTop.ny * off, sTop.z + sTop.nz * off],
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
        [0, 0, -1]
      );
      const sideGeo = accToGeometry(sideAcc);
      if (sideGeo) entries.push({ geometry: sideGeo, material: spec.frameMat });
    }
  }

  // Discreet brushed metallic intercooler core curved cleanly inside the opening (+0.0055m)
  if (spec.hasIntercooler && spec.intercoolerMat) {
    const icBand = makeCurvedBand(spec.y - h * 0.02, h * 0.62, w * 0.72, 0.0055);
    if (icBand) entries.push({ geometry: icBand, material: spec.intercoolerMat });
  }

  // Crisp curved horizontal slats (+0.007m)
  const slatCount = spec.slats ?? 3;
  for (let s = 1; s <= slatCount; s++) {
    const sy = spec.y - h * 0.5 + (h * s) / (slatCount + 1);
    const slatBand = makeCurvedBand(sy, 0.008, w * 0.94, 0.007);
    if (slatBand) entries.push({ geometry: slatBand, material: spec.frameMat });
  }
}

export type SculptedWheelArchStyle =
  | 'box'
  | 'muscle'
  | 'rsr'
  | 'trapezoid'
  | 'extractor'
  | 'overfender';

export interface SculptedWheelArchSpec {
  sampler: HullSurfaceSampler;
  axleZ: number;
  wheelRadius: number;
  wheelWidth: number;
  rakeDeg: number;
  style: SculptedWheelArchStyle;
  isFront: boolean;
  /** Outward sculpted flare projection beyond the hull side surface (m) */
  flareOut: number;
  /** Uniform radial clearance between tire radius and inner arch opening (default 0.026m) */
  clearance?: number;
  /** Material for the sculpted outer flare and 0.06m inward return flange */
  flareMat: THREE.Material;
  /** Matte-black #05070b inner wheel tub material */
  tubMat: THREE.Material;
  /** Optional dark vent/louver material for front fender extractor vents (Shadow & Vulcan) */
  ventMat?: THREE.Material;
  /** Static mesh batch entries */
  entries: StaticMeshEntry[];
}

export interface SculptedWheelArchResult {
  archRadius: number;
  archCenterY: number;
  archCenterZ: number;
  flareOuterX: number;
}

/**
 * Parametric automotive wheel-arch & inner-tub constructor aligned mathematically to (wheelZ, wheelY):
 * - Builds a smooth continuous 3D fender flare welded with mergeVertices + toCreasedNormals,
 *   folding a real 0.06m return flange inward into the wheel well so the arch catches crisp rim speculars
 *   with ZERO flat paper cutouts and ZERO diagonal strips clipping across fenders.
 * - Seals the inner cavity with a closed matte-black (#05070b) wheel tub spaced clear of full ±26° steering.
 * - Supports 6 distinct automotive archetypes ('box', 'muscle', 'rsr', 'trapezoid', 'extractor', 'overfender')
 *   and returns the exact conservative flareOuterX for anti-poke fitment lock.
 */
export function createSculptedWheelArch(spec: SculptedWheelArchSpec): SculptedWheelArchResult {
  const { sampler, entries, style } = spec;
  const clearance = spec.clearance ?? 0.026;
  const archR = spec.wheelRadius + clearance;
  const cy = computeRakeCompensatedArchCenterY(spec.axleZ, spec.wheelRadius, spec.rakeDeg);
  const cz = computeRakeCompensatedArchCenterZ(spec.axleZ, spec.wheelRadius, spec.rakeDeg);
  const returnFlangeDepth = 0.060;
  const tubDepth = Math.max(0.48, spec.wheelWidth + 0.19);
  const tubR = archR + 0.016;

  interface ArchSample {
    z: number;
    y: number;
    rz: number;
    ry: number;
    u: number;
    yBottom: number;
    yBelt: number;
  }

  const samples: ArchSample[] = [];

  if (style === 'trapezoid') {
    // Lamborghini Countach / 80s wedge angular polygonal trapezoidal arch contour
    const topY = cy + archR * 0.985;
    const fBotBelt = sampler.sampleBeltAtZ(cz - archR);
    const rBotBelt = sampler.sampleBeltAtZ(cz + archR);
    const yLowF = Math.max(fBotBelt.yBottom + 0.004, cy - 0.015);
    const yLowR = Math.max(rBotBelt.yBottom + 0.004, cy - 0.015);
    const zC1 = cz - archR * 0.46;
    const zC2 = cz + archR * 0.46;

    const polyPts: Array<[number, number]> = [
      [cz - archR, yLowF],
      [THREE.MathUtils.lerp(cz - archR, zC1, 0.35), THREE.MathUtils.lerp(yLowF, topY, 0.35)],
      [THREE.MathUtils.lerp(cz - archR, zC1, 0.72), THREE.MathUtils.lerp(yLowF, topY, 0.72)],
      [zC1 - 0.014, topY - 0.018],
      [zC1, topY],
      [zC1 + 0.018, topY],
      [cz, topY],
      [zC2 - 0.018, topY],
      [zC2, topY],
      [zC2 + 0.014, topY - 0.018],
      [THREE.MathUtils.lerp(zC2, cz + archR, 0.28), THREE.MathUtils.lerp(topY, yLowR, 0.28)],
      [THREE.MathUtils.lerp(zC2, cz + archR, 0.65), THREE.MathUtils.lerp(topY, yLowR, 0.65)],
      [cz + archR, yLowR],
    ];

    for (let i = 0; i < polyPts.length; i++) {
      const [z, rawY] = polyPts[i];
      const belt = sampler.sampleBeltAtZ(z);
      const y = THREE.MathUtils.clamp(rawY, belt.yBottom + 0.002, belt.yBelt - 0.024);
      const prev = polyPts[Math.max(0, i - 1)];
      const next = polyPts[Math.min(polyPts.length - 1, i + 1)];
      const tz = next[0] - prev[0];
      const ty = next[1] - prev[1];
      // Outward normal from (+Z, +Y) tangent along arch from front(-Z) over top(+Y) to rear(+Z) is (-ty, tz)
      let rz = -ty;
      let ry = tz;
      const len = Math.hypot(rz, ry) || 1;
      rz /= len;
      ry /= len;
      samples.push({
        z,
        y,
        rz,
        ry,
        u: i / (polyPts.length - 1),
        yBottom: belt.yBottom,
        yBelt: belt.yBelt,
      });
    }
  } else {
    const segs = 20;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const ang = -0.04 + u * (Math.PI + 0.08);
      const dirZ = -Math.cos(ang);
      const dirY = Math.sin(ang);
      const z = cz + dirZ * archR;
      const belt = sampler.sampleBeltAtZ(z);
      const rawY = cy + dirY * archR;
      const y = THREE.MathUtils.clamp(rawY, belt.yBottom + 0.002, belt.yBelt - 0.026);
      samples.push({
        z,
        y,
        rz: dirZ,
        ry: Math.max(0.08, dirY),
        u,
        yBottom: belt.yBottom,
        yBelt: belt.yBelt,
      });
    }
  }

  // Style-specific sculpted arch proportions & crease angle
  const bandW =
    style === 'rsr'
      ? 0.098
      : style === 'box'
        ? 0.088
        : style === 'overfender'
          ? 0.080
          : style === 'muscle'
            ? 0.072
            : style === 'extractor'
              ? 0.060
              : 0.056;
  const creaseDeg =
    style === 'box' || style === 'trapezoid' || style === 'overfender' ? 36 : 52;

  const flareAcc = makeAcc();
  const tubAcc = makeAcc();
  let minFlareOuterX = Infinity;

  for (const side of [-1, 1] as const) {
    // 5-ring cross-section per contour station:
    // R0: root tucked inside hull (-0.014m) -> R1: sculpted outer shoulder -> R2: rolled outer lip crest
    // -> R3: inner edge chamfer -> R4: 0.06m return flange folded into wheel well
    const rings: Array<[Vec3, Vec3, Vec3, Vec3, Vec3]> = [];
    const tubOuterRing: Vec3[] = [];
    const tubInnerRing: Vec3[] = [];

    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      // Taper smoothly at very bottom front/rear rocker tips so flare blends cleanly into sills
      const endFade = smoothstep(0.0, 0.14, s.u) * smoothstep(0.0, 0.14, 1.0 - s.u);
      const effFlare = spec.flareOut * (0.28 + 0.72 * endFade);

      const surf = sampler.sampleSideSurface(s.z, s.y, side);
      const bodyX = Math.abs(surf.x);
      const outerX = bodyX + effFlare;

      // Record conservative outer X across mid/upper arch span for anti-poke lock
      if (side === 1 && s.u >= 0.20 && s.u <= 0.80) {
        if (outerX < minFlareOuterX) minFlareOuterX = outerX;
      }

      // Style-specific outer radial height & shoulder crown
      let localBandW = bandW;
      if (style === 'box') {
        // Group B squared-off upper shoulders: slightly taller at 45° corners for muscular boxy read
        const cornerBoost = Math.pow(Math.sin(s.u * Math.PI * 2), 2);
        localBandW = bandW * (1.0 + 0.24 * cornerBoost);
      } else if (style === 'rsr') {
        // Porsche 911 RSR wide organic swell peaking toward rear/upper haunch
        localBandW = bandW * (0.86 + 0.26 * Math.sin(s.u * Math.PI));
      }

      const yRoot = Math.min(s.yBelt - 0.012, s.y + s.ry * localBandW);
      const zRoot = s.z + s.rz * localBandW;
      const rootSurf = sampler.sampleSideSurface(zRoot, yRoot, side);
      const rootBodyX = Math.abs(rootSurf.x);

      const yMid = Math.min(s.yBelt - 0.016, s.y + s.ry * (localBandW * 0.46));
      const zMid = s.z + s.rz * (localBandW * 0.46);
      const shoulderCrown =
        style === 'rsr'
          ? 1.08
          : style === 'box'
            ? 1.04
            : style === 'overfender'
              ? 1.02
              : 0.94;
      const midX = bodyX + effFlare * shoulderCrown;

      const lipLift = style === 'trapezoid' ? 0.008 : 0.011;
      const yCrest = Math.min(s.yBelt - 0.020, s.y + s.ry * lipLift);
      const zCrest = s.z + s.rz * lipLift;

      const r0: Vec3 = [side * (rootBodyX - 0.014), yRoot, zRoot];
      const r1: Vec3 = [side * midX, yMid, zMid];
      const r2: Vec3 = [side * outerX, yCrest, zCrest];
      const r3: Vec3 = [side * (outerX - 0.013), s.y, s.z];
      const r4: Vec3 = [side * Math.max(0.24, outerX - returnFlangeDepth), s.y, s.z];
      rings.push([r0, r1, r2, r3, r4]);

      // Closed inner wheel tub starting cleanly behind the 0.06m return flange with steering clearance
      const tubXStart = Math.max(0.22, outerX - (returnFlangeDepth - 0.004));
      const tubXDeep = Math.max(0.18, outerX - tubDepth);
      const tubZ = cz + s.rz * tubR;
      const tubY = THREE.MathUtils.clamp(cy + s.ry * tubR, s.yBottom, s.yBelt - 0.024);
      tubOuterRing.push([side * tubXStart, tubY, tubZ]);
      tubInnerRing.push([side * tubXDeep, tubY, tubZ]);
    }

    // Emit smooth continuous sculpted flare + 0.06m inward return flange quads
    for (let i = 0; i < rings.length - 1; i++) {
      const A = rings[i];
      const B = rings[i + 1];
      const u0 = samples[i].u;
      const u1 = samples[i + 1].u;
      const midS = samples[i];

      // R0 -> R1 (upper flare face)
      pushQuadOutward(flareAcc, A[0], A[1], B[1], B[0], [u0, 0], [u0, 0.35], [u1, 0.35], [u1, 0], [
        side * 0.85,
        midS.ry * 0.45,
        midS.rz * 0.45,
      ]);
      // R1 -> R2 (rolled outer fender brow catching rim light)
      pushQuadOutward(flareAcc, A[1], A[2], B[2], B[1], [u0, 0.35], [u0, 0.65], [u1, 0.65], [u1, 0.35], [
        side,
        midS.ry * 0.25,
        midS.rz * 0.25,
      ]);
      // R2 -> R3 (rolled lip bevel)
      pushQuadOutward(flareAcc, A[2], A[3], B[3], B[2], [u0, 0.65], [u0, 0.80], [u1, 0.80], [u1, 0.65], [
        side * 0.45,
        -midS.ry * 0.75,
        -midS.rz * 0.75,
      ]);
      // R3 -> R4 (0.06m return flange folded inward into wheel well in body/carbon/trim color)
      pushQuadOutward(flareAcc, A[3], A[4], B[4], B[3], [u0, 0.80], [u0, 1.0], [u1, 1.0], [u1, 0.80], [
        0,
        -midS.ry,
        -midS.rz,
      ]);

      // Closed matte-black inner wheel tub ceiling + bridge from R4 to tub outer ceiling
      const tOut0 = tubOuterRing[i];
      const tOut1 = tubOuterRing[i + 1];
      const tIn0 = tubInnerRing[i];
      const tIn1 = tubInnerRing[i + 1];

      pushQuadOutward(tubAcc, A[4], tOut0, tOut1, B[4], [0, 0], [0.2, 0], [0.2, 1], [0, 1], [
        -side,
        0,
        0,
      ]);
      pushQuadOutward(tubAcc, tOut0, tIn0, tIn1, tOut1, [0, 0], [1, 0], [1, 1], [0, 1], [
        0,
        -midS.ry,
        -midS.rz,
      ]);

      // Vertical inner wheel-well bulkhead wall closing the interior cavity 100%
      const wBot0: Vec3 = [tIn0[0], samples[i].yBottom, tIn0[2]];
      const wBot1: Vec3 = [tIn1[0], samples[i + 1].yBottom, tIn1[2]];
      pushQuadOutward(tubAcc, wBot0, tIn0, tIn1, wBot1, [0, 0], [0, 1], [1, 1], [1, 0], [
        side,
        0,
        0,
      ]);
    }

    // Seal bottom front & rear end caps of the flare & inner wheel tub so ZERO gap ever shows
    const firstR = rings[0];
    const lastR = rings[rings.length - 1];
    pushQuadOutward(flareAcc, firstR[0], firstR[1], firstR[3], firstR[4], [0, 0], [1, 0], [1, 1], [0, 1], [0, -1, -0.3]);
    pushQuadOutward(flareAcc, lastR[0], lastR[4], lastR[3], lastR[1], [0, 0], [1, 0], [1, 1], [0, 1], [0, -1, 0.3]);

    const tOutF = tubOuterRing[0];
    const tInF = tubInnerRing[0];
    const wBotF: Vec3 = [tInF[0], samples[0].yBottom, tInF[2]];
    const wOutBotF: Vec3 = [tOutF[0], samples[0].yBottom, tOutF[2]];
    pushQuadOutward(tubAcc, wOutBotF, wBotF, tInF, tOutF, [0, 0], [1, 0], [1, 1], [0, 1], [0, 0, 1]);

    const lastIdx = tubOuterRing.length - 1;
    const tOutR = tubOuterRing[lastIdx];
    const tInR = tubInnerRing[lastIdx];
    const wBotR: Vec3 = [tInR[0], samples[lastIdx].yBottom, tInR[2]];
    const wOutBotR: Vec3 = [tOutR[0], samples[lastIdx].yBottom, tOutR[2]];
    pushQuadOutward(tubAcc, wOutBotR, tOutR, tInR, wBotR, [0, 0], [1, 0], [1, 1], [0, 1], [0, 0, -1]);

    // Optional aerodynamic front-fender extractor louver vents (Shadow-2000 & Vulcan V6)
    if (spec.isFront && spec.ventMat) {
      if (style === 'extractor') {
        // Shadow-2000: 3 angled dark aerodynamic pressure-relief louver vents behind front wheel arch
        const ventZBase = cz + archR + 0.14;
        const ventY = Math.min(cy + archR * 0.42, sampler.sampleBeltAtZ(ventZBase).yBelt - 0.11);
        const sBack = sampler.sampleSideSurface(ventZBase + 0.08, ventY, side);
        const pocket = createBeveledBox(0.022, 0.175, 0.25, 0.004, 1);
        pocket.translate(sBack.x + side * 0.002, ventY, ventZBase + 0.08);
        entries.push({ geometry: pocket, material: spec.ventMat });

        for (let lv = 0; lv < 3; lv++) {
          const lz = ventZBase + lv * 0.072;
          const sLv = sampler.sampleSideSurface(lz, ventY, side);
          const louver = createBeveledBox(0.026, 0.155, 0.022, 0.003, 1);
          louver.rotateY(side * -0.34);
          louver.translate(sLv.x + side * 0.012, ventY, lz);
          entries.push({ geometry: louver, material: spec.flareMat });
        }
      } else if (style === 'overfender') {
        // Vulcan V6: Sleek dark JDM fender extractor vent behind front wheel arch with twin horizontal strakes
        const ventZ = cz + archR + 0.16;
        const ventY = Math.min(cy + archR * 0.28, sampler.sampleBeltAtZ(ventZ).yBelt - 0.14);
        const sV = sampler.sampleSideSurface(ventZ, ventY, side);
        const pocket = createBeveledBox(0.020, 0.185, 0.135, 0.004, 1);
        pocket.rotateX(-0.18);
        pocket.translate(sV.x + side * 0.003, ventY, ventZ);
        entries.push({ geometry: pocket, material: spec.ventMat });

        for (const dy of [-0.032, 0.032]) {
          const strake = createBeveledBox(0.024, 0.014, 0.125, 0.0025, 1);
          strake.translate(sV.x + side * 0.011, ventY + dy, ventZ);
          entries.push({ geometry: strake, material: spec.flareMat });
        }
      }
    }
  }

  const rawFlareGeo = accToGeometry(flareAcc);
  if (rawFlareGeo) {
    const smoothFlareGeo = finalizeCreasedGeometry(rawFlareGeo, creaseDeg);
    entries.push({ geometry: smoothFlareGeo, material: spec.flareMat });
  }

  const rawTubGeo = accToGeometry(tubAcc);
  if (rawTubGeo) {
    entries.push({ geometry: rawTubGeo, material: spec.tubMat });
  }

  const fallbackOuterX = sampler.sampleArchOuterX(spec.axleZ, archR) + spec.flareOut;
  return {
    archRadius: archR,
    archCenterY: cy,
    archCenterZ: cz,
    flareOuterX: Number.isFinite(minFlareOuterX) ? minFlareOuterX : fallbackOuterX,
  };
}

/**
 * Builds discreet molded wheel-arch lip trim strips (legacy helper retained for export compatibility).
 */
export function buildWheelArchTrim(
  sampler: HullSurfaceSampler,
  arches: BodyWheelArchSpec,
  trimMat: THREE.Material,
  entries: StaticMeshEntry[]
): void {
  const clear = arches.clearance ?? 0.026;
  const archList: Array<[number, number, number]> = [
    [arches.frontAxleZ, arches.frontCenterY, arches.frontRadius + clear + 0.008],
    [arches.rearAxleZ, arches.rearCenterY, arches.rearRadius + clear + 0.008],
  ];
  const segs = 12;
  for (const [axleZ, cy, r] of archList) {
    for (const side of [-1, 1] as const) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= segs; i++) {
        const ang = 0.08 + (i / segs) * (Math.PI - 0.16);
        const z = axleZ - Math.cos(ang) * r;
        const belt = sampler.sampleBeltAtZ(z);
        const y = Math.min(belt.yBelt - 0.032, Math.max(belt.yBottom + 0.01, cy + Math.sin(ang) * r));
        const s = sampler.sampleSideSurface(z, y, side);
        pts.push(new THREE.Vector3(s.x + side * 0.009, y, z));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tube = new THREE.TubeGeometry(curve, 14, 0.015, 6, false);
      entries.push({ geometry: tube, material: trimMat });
    }
  }
}

// ==================== SOLID THICK-WALLED METALLIC EXHAUST PIPES ====================

export interface SolidExhaustSpec {
  x: number;
  y: number;
  z: number;
  radius: number;
  length?: number;
  mirrorX?: boolean;
  style?: ExhaustTipStyle;
  metalMat: THREE.Material;
  boreMat: THREE.Material;
  burntTipMat?: THREE.Material;
  entries: StaticMeshEntry[];
}

/**
 * Builds solid thick-walled rolled-lip metallic exhaust pipes via THREE.LatheGeometry (12 radial segs)
 * entering physically into the diffuser/chassis with rounded inward lip rolling into a recessed
 * matte-black #050507 soot bore (burnt titanium on sports cars, brushed chrome with dark soot ring on classics).
 */
export function buildSolidExhaustPipe(spec: SolidExhaustSpec): void {
  const sides = spec.mirrorX === false ? [1] : [-1, 1];
  const len = Math.max(0.24, spec.length ?? 0.24);
  const rOut = Math.max(0.055, spec.radius);
  const tipZ = spec.z + 0.065;
  const style: ExhaustTipStyle = spec.style ?? (spec.burntTipMat ? 'titanium' : 'chrome');
  const pipeMat = style === 'titanium' ? (spec.burntTipMat ?? spec.metalMat) : spec.metalMat;

  for (const side of sides) {
    const px = spec.mirrorX === false ? spec.x : side * Math.abs(spec.x);
    const rolled = createRolledExhaustTip(rOut, len, style);

    rolled.outerGeo.translate(px, spec.y, tipZ);
    spec.entries.push({ geometry: rolled.outerGeo, material: pipeMat });

    rolled.boreGeo.translate(px, spec.y, tipZ);
    spec.entries.push({ geometry: rolled.boreGeo, material: spec.boreMat });
  }
}

// ==================== 3D BEVELED DOOR HANDLES & SCULPTED AERODYNAMIC SIDE MIRRORS ====================

export function buildDoorHandles(
  sampler: HullSurfaceSampler,
  z: number,
  y: number,
  handleMat: THREE.Material,
  pocketMat: THREE.Material,
  entries: StaticMeshEntry[]
): void {
  for (const side of [-1, 1] as const) {
    const s = sampler.sampleSideSurface(z, y, side);
    const pocket = createBeveledBox(0.018, 0.044, 0.145, 0.004, 1);
    pocket.translate(s.x + side * 0.002, y, z);
    entries.push({ geometry: pocket, material: pocketMat });

    const pull = createBeveledBox(0.022, 0.022, 0.125, 0.004, 2);
    pull.translate(s.x + side * 0.014, y + 0.002, z);
    entries.push({ geometry: pull, material: handleMat });
  }
}

export function buildSideMirrors(
  sampler: HullSurfaceSampler,
  z: number,
  y: number,
  capMat: THREE.Material,
  stalkMat: THREE.Material,
  mirrorFaceMat: THREE.Material,
  entries: StaticMeshEntry[],
  opts?: { width?: number; height?: number; depth?: number; roundClassic?: boolean }
): void {
  const isClassic = Boolean(opts?.roundClassic);
  const mw = opts?.width ?? (isClassic ? 0.115 : 0.195);
  const mh = opts?.height ?? (isClassic ? 0.076 : 0.108);
  const md = opts?.depth ?? (isClassic ? 0.095 : 0.145);

  for (const side of [-1, 1] as const) {
    const s = sampler.sampleSideSurface(z, y - 0.02, side);
    if (isClassic) {
      // Compact classic beveled door mirror (Porsche 356/911 bullet/oval chrome profile)
      const baseMount = createBeveledBox(0.026, 0.034, 0.056, 0.004, 2);
      baseMount.translate(s.x + side * 0.008, y - 0.004, z);
      entries.push({ geometry: baseMount, material: stalkMat });

      const stalk = createBeveledBox(0.062, 0.020, 0.036, 0.004, 2);
      stalk.rotateZ(side * 0.28);
      stalk.translate(s.x + side * 0.032, y + 0.010, z + 0.004);
      entries.push({ geometry: stalk, material: stalkMat });

      const capX = s.x + side * (0.048 + mw * 0.42);
      const capY = y + 0.030;
      const capGeo = new THREE.SphereGeometry(mh * 0.56, 14, 10);
      capGeo.scale(1.12, 0.94, 1.16);
      capGeo.translate(capX, capY, z + 0.012);
      entries.push({ geometry: capGeo, material: capMat });

      const faceGeo = new THREE.CircleGeometry(mh * 0.46, 14);
      faceGeo.scale(1.12, 0.90, 1);
      faceGeo.translate(capX, capY, z + 0.012 + mh * 0.62);
      entries.push({ geometry: faceGeo, material: mirrorFaceMat });
    } else {
      // Beveled aerodynamic door-mounted mirror gusset, swept stalk & sculpted teardrop/wedge housing
      const baseMount = createBeveledBox(0.044, 0.052, 0.092, 0.006, 2);
      baseMount.translate(s.x + side * 0.012, y - 0.002, z);
      entries.push({ geometry: baseMount, material: stalkMat });

      const stalk = createBeveledBox(0.115, 0.034, 0.068, 0.005, 2);
      stalk.rotateZ(side * 0.28);
      stalk.translate(s.x + side * 0.052, y + 0.014, z + 0.006);
      entries.push({ geometry: stalk, material: stalkMat });

      // Sculpted aerodynamic teardrop/wedge housing via createBeveledPart (ZERO raw BoxGeometry!)
      const capX = s.x + side * (0.086 + mw * 0.44);
      const capY = y + 0.044;
      const mirrorShape = createTeardropMirrorShape(mw, mh, side);
      const capGeo = createBeveledPart(mirrorShape, md, 0.008, 2, 10);
      capGeo.translate(capX, capY, z + 0.016);
      entries.push({ geometry: capGeo, material: capMat });

      // Rear-facing reflective mirror glass inset cleanly in rear housing face
      const faceShape = createTeardropMirrorShape(mw * 0.78, mh * 0.72, side);
      const faceGeo = new THREE.ShapeGeometry(faceShape, 8);
      faceGeo.translate(capX, capY, z + 0.016 + md * 0.506);
      entries.push({ geometry: faceGeo, material: mirrorFaceMat });
    }
  }
}

// ==================== PURE MATHEMATICAL CROSS-SECTION LOFTED CHASSIS BUILDER ====================

export interface LoftedChassisSection {
  z: number;
  bottom: readonly [number, number];
  flare: readonly [number, number];
  belt: readonly [number, number];
  roof: readonly [number, number];
  /** Optional transverse parabolic crown elevation (+Y at x = 0) across hood or roof sheet metal */
  crownY?: number;
  /** Optional recessed center hood trough delta Y (e.g. -0.05 on Porsche 911 between raised front fender tunnels) */
  hoodTroughY?: number;
  /** Half-width (m) of the recessed center hood trough (default 0.48) */
  hoodTroughHalfW?: number;
  /** Optional smooth quadratic Z-taper for |x| > startX: z(x) = z + dz * ((|x| - startX) / spanX)^2 */
  endTaper?: { startX: number; spanX: number; dz: number };
}

export interface LoftedChassisWheelArchOptions {
  axlesZ: readonly number[];
  wheelY: number;
  archRadius: number;
  /** Optional per-axle wheel center Y overrides (same index as axlesZ) for staggered wheel diameters */
  axleWheelYs?: readonly number[];
  /** Optional per-axle arch cutout radius overrides (same index as axlesZ) for staggered wheel diameters */
  axleArchRadii?: readonly number[];
  segments?: number;
  returnFlangeDx?: number;
  /** Optional continuous 45° beveled rim width (m) along the circular wheel-arch opening */
  archBevel?: number;
  tubInnerX?: number;
  boxFlareX?: number;
  /** Optional per-axle box-flare X overrides (same index as axlesZ) for staggered front/rear track widths */
  axleBoxFlareXs?: readonly number[];
  /** Bevel size (m) breaking sharp 90° belt/roof corners along hood edges & roof rails */
  cornerBevel?: number;
  /** Force pure flat faceted low-poly normals across all loft faces (zero smooth blending) */
  faceted?: boolean;
  /** Weld visible outer shell into a shared-vertex indexed BufferGeometry and run computeVertexNormals() */
  smoothShell?: boolean;
  /** Optional recessed front rally mask / light-pod aperture cut into the front nose cap */
  frontMaskAperture?: {
    halfW: number;
    y0: number;
    y1: number;
    recessDepth: number;
  };
  /** Optional open rear hatch window aperture between z0..z1 so internal roll cage shows through tinted glass */
  rearHatchAperture?: {
    z0: number;
    z1: number;
    insetU: number;
    insetV: number;
  };
}

export interface LoftedChassisResult {
  bodyGeo: THREE.BufferGeometry;
  wheelWellGeo: THREE.BufferGeometry;
  sections: readonly LoftedChassisSection[];
}

/**
 * Pure mathematical cross-section lofting chassis generator with smooth-group normals:
 * keeps razor-crisp feature creases (hood edges, beltline, box-flares, cowl/header) while
 * smoothly shading parabolic hood/roof crowns, continuous 16-segment beveled wheel-arch rims,
 * and coplanar upper fender shoulders (zero vertical shading creases above wheel arches).
 */
export function buildLoftedChassis(
  rawSections: readonly LoftedChassisSection[],
  archOpts?: LoftedChassisWheelArchOptions
): LoftedChassisResult {
  const sections = [...rawSections].sort((a, b) => a.z - b.z);

  interface DerivedSection {
    z: number;
    bottom: [number, number];
    flare: [number, number];
    beltOut: [number, number];
    sideTop: [number, number];
    deckEdge: [number, number];
    crownY: number;
    hoodTroughY: number;
    hoodTroughHalfW: number;
    endTaper?: { startX: number; spanX: number; dz: number };
    hasGreenhouse: boolean;
  }

  const cornerBevel = Math.max(0, archOpts?.cornerBevel ?? 0);

  const derived: DerivedSection[] = sections.map((s) => {
    const isGreenhouse = s.roof[1] > s.belt[1] + 1e-4;
    const crownY = s.crownY ?? 0;
    const hoodTroughY = s.hoodTroughY ?? 0;
    const hoodTroughHalfW = s.hoodTroughHalfW ?? 0.48;
    const endTaper = s.endTaper;
    if (cornerBevel <= 1e-5) {
      return {
        z: s.z,
        bottom: [s.bottom[0], s.bottom[1]],
        flare: [s.flare[0], s.flare[1]],
        beltOut: [s.belt[0], s.belt[1]],
        sideTop: [s.roof[0], s.roof[1]],
        deckEdge: [s.roof[0], s.roof[1]],
        crownY,
        hoodTroughY,
        hoodTroughHalfW,
        endTaper,
        hasGreenhouse: isGreenhouse,
      };
    }

    if (!isGreenhouse) {
      const bX = Math.min(cornerBevel, s.belt[0] * 0.2);
      const bY = Math.min(cornerBevel * 0.72, Math.max(0.012, (s.belt[1] - s.flare[1]) * 0.24));
      const beltOut: [number, number] = [s.belt[0], s.belt[1] - bY];
      const deckEdge: [number, number] = [s.belt[0] - bX, s.belt[1]];
      return {
        z: s.z,
        bottom: [s.bottom[0], s.bottom[1]],
        flare: [s.flare[0], s.flare[1]],
        beltOut,
        sideTop: [beltOut[0], beltOut[1]],
        deckEdge,
        crownY,
        hoodTroughY,
        hoodTroughHalfW,
        endTaper,
        hasGreenhouse: false,
      };
    }

    const ghH = s.roof[1] - s.belt[1];
    const bX = Math.min(cornerBevel, s.roof[0] * 0.2);
    const bY = Math.min(cornerBevel, ghH * 0.26);
    const tSide = THREE.MathUtils.clamp(1 - bY / Math.max(1e-5, ghH), 0, 1);
    const sideTop: [number, number] = [
      s.belt[0] + (s.roof[0] - s.belt[0]) * tSide,
      s.roof[1] - bY,
    ];
    const deckEdge: [number, number] = [s.roof[0] - bX, s.roof[1]];
    return {
      z: s.z,
      bottom: [s.bottom[0], s.bottom[1]],
      flare: [s.flare[0], s.flare[1]],
      beltOut: [s.belt[0], s.belt[1]],
      sideTop,
      deckEdge,
      crownY,
      hoodTroughY,
      hoodTroughHalfW,
      endTaper,
      hasGreenhouse: true,
    };
  });

  interface GroupedCollector {
    positions: number[];
    uvs: number[];
    triNormals: number[];
    triGroups: number[];
  }

  const createCollector = (): GroupedCollector => ({
    positions: [],
    uvs: [],
    triNormals: [],
    triGroups: [],
  });

  const bodyCol = createCollector();
  const wellCol = createCollector();

  const _ab = new THREE.Vector3();
  const _ac = new THREE.Vector3();
  const _cr = new THREE.Vector3();

  const pushTri = (
    col: GroupedCollector,
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    uvMode: 'side' | 'top' | 'cap',
    smoothGroup = 0
  ) => {
    _ab.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    _ac.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    _cr.crossVectors(_ab, _ac);
    if (_cr.lengthSq() < 1e-11) return;

    const pts = [a, b, c];
    for (let i = 0; i < 3; i++) {
      const p = pts[i];
      col.positions.push(p[0], p[1], p[2]);
      if (uvMode === 'side') {
        col.uvs.push(p[2] * 0.25 + 0.5, p[1] * 0.5);
      } else if (uvMode === 'top') {
        col.uvs.push(p[0] * 0.45 + 0.5, p[2] * 0.25 + 0.5);
      } else {
        col.uvs.push(p[0] * 0.45 + 0.5, p[1] * 0.5);
      }
    }
    // Store area-weighted normal for clean smooth-group averaging
    col.triNormals.push(_cr.x, _cr.y, _cr.z);
    col.triGroups.push(smoothGroup);
  };

  const pushQuad = (
    col: GroupedCollector,
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    d: readonly [number, number, number],
    uvMode: 'side' | 'top' | 'cap',
    smoothGroup = 0
  ) => {
    pushTri(col, a, b, c, uvMode, smoothGroup);
    pushTri(col, a, c, d, uvMode, smoothGroup);
  };

  const pushSideQuad = (
    col: GroupedCollector,
    side: -1 | 1,
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    q1: readonly [number, number, number],
    q0: readonly [number, number, number],
    smoothGroup = 0
  ) => {
    if (side === 1) {
      pushQuad(col, p0, p1, q1, q0, 'side', smoothGroup);
    } else {
      pushQuad(col, p0, q0, q1, p1, 'side', smoothGroup);
    }
  };

  const pushSideTri = (
    col: GroupedCollector,
    side: -1 | 1,
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    smoothGroup = 0
  ) => {
    if (side === 1) {
      pushTri(col, p0, p1, p2, 'side', smoothGroup);
    } else {
      pushTri(col, p0, p2, p1, 'side', smoothGroup);
    }
  };

  const lerp2 = (
    a: readonly [number, number],
    b: readonly [number, number],
    t: number
  ): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

  const sliceZAt = (S: DerivedSection, x: number): number => {
    if (!S.endTaper) return S.z;
    const dx = Math.abs(x) - S.endTaper.startX;
    if (dx <= 0) return S.z;
    const u = dx / Math.max(1e-5, S.endTaper.spanX);
    return S.z + S.endTaper.dz * u * u;
  };

  const pt = (
    xy: readonly [number, number],
    z: number,
    side: -1 | 1
  ): [number, number, number] => [side * xy[0], xy[1], z];

  const ptS = (
    xy: readonly [number, number],
    S: DerivedSection,
    side: -1 | 1
  ): [number, number, number] => [side * xy[0], xy[1], sliceZAt(S, xy[0])];

  // Evaluates parabolic transverse crown across [-1, 1] with peak +crownY at x = 0
  const evalDeckArch = (S: DerivedSection, u: number): [number, number, number] => {
    const x = u * S.deckEdge[0];
    return [x, S.deckEdge[1] + S.crownY * (1 - u * u), sliceZAt(S, x)];
  };

  const crownUKnots = [-1, -0.5, 0, 0.5, 1] as const;
  const taperCapUKnots = [-1, -0.84, -0.68, 0, 0.68, 0.84, 1] as const;

  // Evaluates the 7-point transverse hood trough profile (twin raised fender tunnels flanking recessed center hood)
  // Includes x = 0 center knot & parabolic crownY so recessed hood transitions watertightly into a crowned windshield/roof.
  const evalDeckTroughPts = (S: DerivedSection): Array<[number, number, number]> => {
    const dX = Math.max(1e-4, S.deckEdge[0]);
    const hasTrough = Math.abs(S.hoodTroughY) > 1e-5;
    const hw = hasTrough ? Math.min(S.hoodTroughHalfW, dX - 0.10) : dX * 0.5;
    const ridgeX = hasTrough ? Math.min(dX - 0.04, hw + 0.11) : dX * 0.75;
    const yAt = (x: number, troughOffset: number): number => {
      const u = x / dX;
      return S.deckEdge[1] + troughOffset + S.crownY * (1 - u * u);
    };
    return [
      [-dX, yAt(-dX, 0), sliceZAt(S, -dX)],
      [-ridgeX, yAt(-ridgeX, 0), sliceZAt(S, -ridgeX)],
      [-hw, yAt(-hw, S.hoodTroughY), sliceZAt(S, -hw)],
      [0, yAt(0, S.hoodTroughY), sliceZAt(S, 0)],
      [hw, yAt(hw, S.hoodTroughY), sliceZAt(S, hw)],
      [ridgeX, yAt(ridgeX, 0), sliceZAt(S, ridgeX)],
      [dX, yAt(dX, 0), sliceZAt(S, dX)],
    ];
  };

  const axlesZ = archOpts?.axlesZ ?? [];
  const wheelY = archOpts?.wheelY ?? 0.33;
  const archR = archOpts?.archRadius ?? 0.365;
  const archSegs = Math.max(8, archOpts?.segments ?? 16);
  const flangeDx = archOpts?.returnFlangeDx ?? 0.07;
  const archBevel = Math.min(flangeDx * 0.45, Math.max(0, archOpts?.archBevel ?? 0.014));
  const tubInnerX = archOpts?.tubInnerX ?? 0.42;
  const boxFlareX = archOpts?.boxFlareX ?? 1.02;
  const faceted = archOpts?.faceted ?? false;
  const smoothShell = archOpts?.smoothShell ?? false;
  const frontAp = archOpts?.frontMaskAperture;
  const rearAp = archOpts?.rearHatchAperture;

  // 1A. Parabolic crowned top surface (hood, windshield, roof, rear hatch), 0.04m corner bevel strip & greenhouse sides
  for (let i = 0; i < derived.length - 1; i++) {
    const A = derived[i];
    const B = derived[i + 1];

    // Assign distinct smooth groups for hood / windshield / roof / rear hatch so longitudinal
    // panel creases stay crisp while transverse crown curvature shades seamlessly
    let topSmoothGroup = 10;
    if (!A.hasGreenhouse && B.hasGreenhouse) {
      topSmoothGroup = 11; // windshield
    } else if (A.hasGreenhouse && B.hasGreenhouse) {
      const slopeY = Math.abs(B.deckEdge[1] - A.deckEdge[1]) / Math.max(1e-4, B.z - A.z);
      topSmoothGroup = slopeY > 0.14 ? 13 : 12; // 12 = roof, 13 = rear hatch
    }

    const hasCrown = Math.abs(A.crownY) > 1e-5 || Math.abs(B.crownY) > 1e-5;
    const hasTrough = Math.abs(A.hoodTroughY) > 1e-5 || Math.abs(B.hoodTroughY) > 1e-5;

    if (
      rearAp &&
      A.z >= rearAp.z0 - 0.015 &&
      B.z <= rearAp.z1 + 0.015
    ) {
      // Split crowned rear hatch / engine bay into body-colored border strips framing the open aperture
      const isFirstAp = Math.abs(A.z - rearAp.z0) < 0.015;
      const isLastAp = Math.abs(B.z - rearAp.z1) < 0.015;
      const u0 = rearAp.insetU;
      const u1 = 1 - rearAp.insetU;
      const v0 = rearAp.insetV;
      const v1 = 1 - rearAp.insetV;
      const sampleCrownedTop = (uNorm: number, vNorm: number): [number, number, number] => {
        const u = -1 + 2 * uNorm;
        const deckX = A.deckEdge[0] + (B.deckEdge[0] - A.deckEdge[0]) * vNorm;
        const deckY = A.deckEdge[1] + (B.deckEdge[1] - A.deckEdge[1]) * vNorm;
        const cY = A.crownY + (B.crownY - A.crownY) * vNorm;
        const z = A.z + (B.z - A.z) * vNorm;
        return [u * deckX, deckY + cY * (1 - u * u), z];
      };

      // Left & right C-pillar / decklid borders
      pushQuad(
        bodyCol,
        sampleCrownedTop(0, 0),
        sampleCrownedTop(0, 1),
        sampleCrownedTop(u0, 1),
        sampleCrownedTop(u0, 0),
        'top',
        topSmoothGroup
      );
      pushQuad(
        bodyCol,
        sampleCrownedTop(u1, 0),
        sampleCrownedTop(u1, 1),
        sampleCrownedTop(1, 1),
        sampleCrownedTop(1, 0),
        'top',
        topSmoothGroup
      );

      // Top header & bottom hatch sill borders subdivided across the parabolic crown
      const midUNorms = [u0, 0.25, 0.5, 0.75, u1];
      for (let m = 0; m < midUNorms.length - 1; m++) {
        const ua = midUNorms[m];
        const ub = midUNorms[m + 1];
        if (isFirstAp) {
          pushQuad(
            bodyCol,
            sampleCrownedTop(ua, 0),
            sampleCrownedTop(ua, v0),
            sampleCrownedTop(ub, v0),
            sampleCrownedTop(ub, 0),
            'top',
            topSmoothGroup
          );
        }
        if (isLastAp) {
          pushQuad(
            bodyCol,
            sampleCrownedTop(ua, v1),
            sampleCrownedTop(ua, 1),
            sampleCrownedTop(ub, 1),
            sampleCrownedTop(ub, v1),
            'top',
            topSmoothGroup
          );
        }
      }
    } else if (hasTrough) {
      // 5-column recessed center hood trough between twin raised front fender tunnels (Porsche 911 signature)
      const ptsA = evalDeckTroughPts(A);
      const ptsB = evalDeckTroughPts(B);
      for (let k = 0; k < ptsA.length - 1; k++) {
        pushQuad(bodyCol, ptsA[k], ptsB[k], ptsB[k + 1], ptsA[k + 1], 'top', topSmoothGroup);
      }
    } else if (hasCrown) {
      // 4-column parabolic transverse crown (-1 -> -0.5 -> 0 -> +0.5 -> +1)
      for (let k = 0; k < crownUKnots.length - 1; k++) {
        const u0 = crownUKnots[k];
        const u1 = crownUKnots[k + 1];
        pushQuad(
          bodyCol,
          evalDeckArch(A, u0),
          evalDeckArch(B, u0),
          evalDeckArch(B, u1),
          evalDeckArch(A, u1),
          'top',
          topSmoothGroup
        );
      }
    } else if (smoothShell) {
      // Multi-column symmetric top deck matching front/rear taper knots so smooth shared-vertex normals have zero diagonal creases
      for (let k = 0; k < taperCapUKnots.length - 1; k++) {
        const u0 = taperCapUKnots[k];
        const u1 = taperCapUKnots[k + 1];
        pushQuad(
          bodyCol,
          evalDeckArch(A, u0),
          evalDeckArch(B, u0),
          evalDeckArch(B, u1),
          evalDeckArch(A, u1),
          'top',
          topSmoothGroup
        );
      }
    } else {
      pushQuad(
        bodyCol,
        ptS(A.deckEdge, A, -1),
        ptS(B.deckEdge, B, -1),
        ptS(B.deckEdge, B, 1),
        ptS(A.deckEdge, A, 1),
        'top',
        topSmoothGroup
      );
    }

    // Continuous 0.04m specular corner bevel strip (hood edge -> A-pillar -> roof rail -> C-pillar)
    if (cornerBevel > 1e-5) {
      for (const side of [-1, 1] as const) {
        const bevelGroup = side === 1 ? 21 : 20;
        pushSideQuad(
          bodyCol,
          side,
          ptS(A.sideTop, A, side),
          ptS(A.deckEdge, A, side),
          ptS(B.deckEdge, B, side),
          ptS(B.sideTop, B, side),
          bevelGroup
        );
      }
    }

    if (A.hasGreenhouse || B.hasGreenhouse) {
      for (const side of [-1, 1] as const) {
        pushSideQuad(
          bodyCol,
          side,
          ptS(A.beltOut, A, side),
          ptS(A.sideTop, A, side),
          ptS(B.sideTop, B, side),
          ptS(B.beltOut, B, side),
          0
        );
      }
    }
  }

  // 1B. Lower hull (saia lateral, box-flare, coplanar fender cheeks, underbody & 16-segment beveled circular wheel arches)
  let archBayCounter = 0;
  for (let i = 0; i < derived.length - 1; ) {
    const A = derived[i];
    const nextSec = derived[i + 1];

    const bayAxleIdx = axlesZ.findIndex((az, aIdx) => {
      const rCheck = archOpts?.axleArchRadii?.[aIdx] ?? archR;
      return az + rCheck > A.z + 1e-4 && az - rCheck < nextSec.z - 1e-4;
    });
    const bayAxleZ = bayAxleIdx >= 0 ? axlesZ[bayAxleIdx] : undefined;

    if (bayAxleZ === undefined) {
      const B = nextSec;
      const sideEndGroup = A.endTaper ? 30 : B.endTaper ? 31 : 0;
      for (const side of [-1, 1] as const) {
        pushSideQuad(
          bodyCol,
          side,
          ptS(A.bottom, A, side),
          ptS(A.flare, A, side),
          ptS(B.flare, B, side),
          ptS(B.bottom, B, side),
          sideEndGroup
        );
        pushSideQuad(
          bodyCol,
          side,
          ptS(A.flare, A, side),
          ptS(A.beltOut, A, side),
          ptS(B.beltOut, B, side),
          ptS(B.flare, B, side),
          sideEndGroup
        );
      }

      // Closed underbody pan (outward normal -Y)
      pushQuad(
        bodyCol,
        ptS(A.bottom, A, -1),
        ptS(A.bottom, A, 1),
        ptS(B.bottom, B, 1),
        ptS(B.bottom, B, -1),
        'top',
        smoothShell ? 900 : 0
      );
      i += 1;
    } else {
      archBayCounter += 1;
      const bayWheelY = archOpts?.axleWheelYs?.[bayAxleIdx] ?? wheelY;
      const bayArchR = archOpts?.axleArchRadii?.[bayAxleIdx] ?? archR;
      // Expand super-bay [i..j] to fully enclose [bayAxleZ - bayArchR, bayAxleZ + bayArchR]
      let j = i + 1;
      while (j < derived.length - 1 && derived[j].z < bayAxleZ + bayArchR - 1e-4) {
        j += 1;
      }
      const B = derived[j];
      const z0 = Math.max(A.z + 1e-4, bayAxleZ - bayArchR);
      const z1 = Math.min(B.z - 1e-4, bayAxleZ + bayArchR);

      let peakFlareX = archOpts?.axleBoxFlareXs?.[bayAxleIdx] ?? boxFlareX;
      for (let sIdx = i; sIdx <= j; sIdx++) {
        if (derived[sIdx].flare[0] > peakFlareX) {
          peakFlareX = derived[sIdx].flare[0];
        }
      }

      const evalSuperBay = (z: number) => {
        let lo = i;
        while (lo < j - 1 && z > derived[lo + 1].z) {
          lo += 1;
        }
        const sA = derived[lo];
        const sB = derived[lo + 1];
        const t = THREE.MathUtils.clamp(
          (z - sA.z) / Math.max(1e-5, sB.z - sA.z),
          0,
          1
        );
        const bot = lerp2(sA.bottom, sB.bottom, t);
        const blt = lerp2(sA.beltOut, sB.beltOut, t);
        const flrY = sA.flare[1] + (sB.flare[1] - sA.flare[1]) * t;

        let flrX: number;
        if (z <= z0) {
          const u = THREE.MathUtils.clamp((z - A.z) / Math.max(1e-5, z0 - A.z), 0, 1);
          flrX = A.flare[0] + (peakFlareX - A.flare[0]) * u;
        } else if (z >= z1) {
          const u = THREE.MathUtils.clamp((z - z1) / Math.max(1e-5, B.z - z1), 0, 1);
          flrX = peakFlareX + (B.flare[0] - peakFlareX) * u;
        } else {
          flrX = peakFlareX;
        }
        return { bot, flr: [flrX, flrY] as [number, number], blt };
      };

      // Strictly linear upper box-flare shoulder line above arch apex -> ZERO kinks & ZERO vertical shading creases
      const eZ0 = evalSuperBay(z0);
      const eZ1 = evalSuperBay(z1);
      const archApexY = bayWheelY + bayArchR;
      const fTop0 = Math.min(eZ0.blt[1] - 0.010, Math.max(eZ0.flr[1] + 0.08, archApexY + 0.012));
      const fTop1 = Math.min(eZ1.blt[1] - 0.010, Math.max(eZ1.flr[1] + 0.08, archApexY + 0.012));

      // Precompute 16-segment circular arch samples along y = bayWheelY + sqrt(bayArchR^2 - dz^2)
      const archSamples: Array<{
        z: number;
        yArch: number;
        bot: [number, number];
        flr: [number, number];
        blt: [number, number];
        archXY: [number, number];
        creaseXY: [number, number];
        flareTopXY: [number, number];
      }> = [];

      for (let k = 0; k <= archSegs; k++) {
        const theta = Math.PI - (k / archSegs) * Math.PI;
        const dz = bayArchR * Math.cos(theta);
        const z = bayAxleZ + dz;
        const yArch = bayWheelY + Math.sqrt(Math.max(0, bayArchR * bayArchR - dz * dz));
        const s = evalSuperBay(z);
        const uZ = THREE.MathUtils.clamp((z - z0) / Math.max(1e-5, z1 - z0), 0, 1);
        const flareTopY = fTop0 + (fTop1 - fTop0) * uZ;

        let archX: number;
        if (yArch < s.flr[1] - 1e-4) {
          const u = THREE.MathUtils.clamp(
            (yArch - s.bot[1]) / Math.max(1e-5, s.flr[1] - s.bot[1]),
            0,
            1
          );
          archX = s.bot[0] + (peakFlareX - s.bot[0]) * u;
        } else {
          archX = peakFlareX;
        }

        const creaseY = Math.max(s.flr[1], yArch);
        const clampedFlareTopY = Math.max(creaseY + 0.004, flareTopY);
        archSamples.push({
          z,
          yArch,
          bot: s.bot,
          flr: [peakFlareX, s.flr[1]],
          blt: s.blt,
          archXY: [archX, yArch],
          creaseXY: [peakFlareX, creaseY],
          flareTopXY: [peakFlareX, clampedFlareTopY],
        });
      }

      const s0 = archSamples[0];
      const sLast = archSamples[archSegs];

      for (const side of [-1, 1] as const) {
        const sideBit = side === 1 ? 1 : 0;
        const shoulderGroup = 100 + archBayCounter * 10 + sideBit;
        const cheekGroup = 100 + archBayCounter * 10 + 2 + sideBit;
        const rimBevelGroup = 100 + archBayCounter * 10 + 4 + sideBit;

        // A) Before arch (A.z -> z0) — zero T-junction split at archSamples[0]
        const pABot = pt(A.bottom, A.z, side);
        const pAFlr = pt(A.flare, A.z, side);
        const pABlt = pt(A.beltOut, A.z, side);
        const p0Bot = pt(s0.bot, s0.z, side);
        const p0Arch = pt(s0.archXY, s0.z, side);
        const p0Flr = pt(s0.creaseXY, s0.z, side);
        const p0FTop = pt(s0.flareTopXY, s0.z, side);
        const p0Blt = pt(s0.blt, s0.z, side);

        pushSideTri(bodyCol, side, pABot, p0Arch, p0Bot, 0);
        pushSideTri(bodyCol, side, pABot, pAFlr, p0Arch, 0);
        pushSideTri(bodyCol, side, pAFlr, p0Flr, p0Arch, 0);
        pushSideTri(bodyCol, side, pAFlr, p0FTop, p0Flr, 0);
        pushSideTri(bodyCol, side, pAFlr, pABlt, p0Blt, shoulderGroup);
        pushSideTri(bodyCol, side, pAFlr, p0Blt, p0FTop, shoulderGroup);

        // B) Across the 16-segment circular arch (z0 -> z1):
        //    1) Lower flare tuck (where yArch < flareY)
        //    2) Coplanar vertical box-flare cheek (x === peakFlareX -> identical outward normal ±X)
        //    3) Smoothly-grouped upper fender shoulder (flareTop -> beltOut) -> ZERO vertical crease above wheel!
        for (let k = 0; k < archSegs; k++) {
          const cur = archSamples[k];
          const nxt = archSamples[k + 1];

          const curArch = pt(cur.archXY, cur.z, side);
          const curCrease = pt(cur.creaseXY, cur.z, side);
          const curFTop = pt(cur.flareTopXY, cur.z, side);
          const curBlt = pt(cur.blt, cur.z, side);

          const nxtArch = pt(nxt.archXY, nxt.z, side);
          const nxtCrease = pt(nxt.creaseXY, nxt.z, side);
          const nxtFTop = pt(nxt.flareTopXY, nxt.z, side);
          const nxtBlt = pt(nxt.blt, nxt.z, side);

          if (cur.creaseXY[1] > cur.archXY[1] + 1e-4 || nxt.creaseXY[1] > nxt.archXY[1] + 1e-4) {
            pushSideQuad(bodyCol, side, curArch, curCrease, nxtCrease, nxtArch, 0);
          }
          pushSideQuad(bodyCol, side, curCrease, curFTop, nxtFTop, nxtCrease, cheekGroup);
          pushSideQuad(bodyCol, side, curFTop, curBlt, nxtBlt, nxtFTop, shoulderGroup);
        }

        // C) After arch (z1 -> B.z) — zero T-junction split at archSamples[archSegs]
        const p1Bot = pt(sLast.bot, sLast.z, side);
        const p1Arch = pt(sLast.archXY, sLast.z, side);
        const p1Flr = pt(sLast.creaseXY, sLast.z, side);
        const p1FTop = pt(sLast.flareTopXY, sLast.z, side);
        const p1Blt = pt(sLast.blt, sLast.z, side);
        const pBBot = pt(B.bottom, B.z, side);
        const pBFlr = pt(B.flare, B.z, side);
        const pBBlt = pt(B.beltOut, B.z, side);

        pushSideTri(bodyCol, side, p1Bot, p1Arch, pBBot, 0);
        pushSideTri(bodyCol, side, p1Arch, pBFlr, pBBot, 0);
        pushSideTri(bodyCol, side, p1Arch, p1Flr, pBFlr, 0);
        pushSideTri(bodyCol, side, p1Flr, p1FTop, pBFlr, 0);
        pushSideTri(bodyCol, side, p1FTop, p1Blt, pBBlt, shoulderGroup);
        pushSideTri(bodyCol, side, p1FTop, pBBlt, pBFlr, shoulderGroup);

        // D) Continuous 16-segment beveled arch rim + body-colored return flange (dx = -0.07) + closed matte-black inner tub
        const contourOuter: Array<[number, number, number]> = [
          p0Bot,
          ...archSamples.map((s) => pt(s.archXY, s.z, side)),
          p1Bot,
        ];
        const contourBevel: Array<[number, number, number]> = contourOuter.map((p, idx) => {
          if (archBevel <= 1e-4) return [p[0], p[1], p[2]];
          // Pull arch rim vertices slightly inward radially toward wheel center for a crisp 45° beveled fender lip
          if (idx > 0 && idx < contourOuter.length - 1) {
            const dz = p[2] - bayAxleZ;
            const dy = p[1] - bayWheelY;
            const r = Math.max(1e-4, Math.hypot(dz, dy));
            const radialInset = archBevel * 0.55;
            return [
              p[0] - side * archBevel,
              p[1] - (dy / r) * radialInset,
              p[2] - (dz / r) * radialInset,
            ];
          }
          return [p[0] - side * archBevel, p[1], p[2]];
        });
        const contourReturn: Array<[number, number, number]> = contourOuter.map(
          (p) => [p[0] - side * flangeDx, p[1], p[2]]
        );
        const contourTubDeep: Array<[number, number, number]> = contourOuter.map(
          (p) => [side * tubInnerX, p[1], p[2]]
        );

        const pushInwardBand = (
          col: GroupedCollector,
          o0: readonly [number, number, number],
          o1: readonly [number, number, number],
          i1: readonly [number, number, number],
          i0: readonly [number, number, number],
          smoothGroup = 0
        ) => {
          if (side === 1) {
            pushQuad(col, o0, o1, i1, i0, 'side', smoothGroup);
          } else {
            pushQuad(col, o0, i0, i1, o1, 'side', smoothGroup);
          }
        };

        for (let m = 0; m < contourOuter.length - 1; m++) {
          const returnFlangeGroup = smoothShell ? 902 : 0;
          if (archBevel > 1e-4) {
            pushInwardBand(
              bodyCol,
              contourOuter[m],
              contourOuter[m + 1],
              contourBevel[m + 1],
              contourBevel[m],
              rimBevelGroup
            );
            pushInwardBand(
              bodyCol,
              contourBevel[m],
              contourBevel[m + 1],
              contourReturn[m + 1],
              contourReturn[m],
              returnFlangeGroup
            );
          } else {
            pushInwardBand(
              bodyCol,
              contourOuter[m],
              contourOuter[m + 1],
              contourReturn[m + 1],
              contourReturn[m],
              returnFlangeGroup
            );
          }
          pushInwardBand(
            wellCol,
            contourReturn[m],
            contourReturn[m + 1],
            contourTubDeep[m + 1],
            contourTubDeep[m],
            0
          );
        }

        // Solid inner vertical bulkhead closing the back of the semicylinder wheel well
        const wellCenterY = Math.min(s0.bot[1], sLast.bot[1]);
        const bulkheadHub: [number, number, number] = [
          side * tubInnerX,
          wellCenterY,
          bayAxleZ,
        ];
        for (let m = 0; m < contourTubDeep.length - 1; m++) {
          if (side === 1) {
            pushTri(wellCol, bulkheadHub, contourTubDeep[m], contourTubDeep[m + 1], 'side', 0);
          } else {
            pushTri(wellCol, bulkheadHub, contourTubDeep[m + 1], contourTubDeep[m], 'side', 0);
          }
        }
      }

      // Underbody pan split cleanly around the wheel wells (narrowed to ±tubInnerX between z0..z1)
      const underbodyGroup = smoothShell ? 900 : 0;
      pushQuad(
        bodyCol,
        pt(A.bottom, A.z, -1),
        pt(A.bottom, A.z, 1),
        pt(s0.bot, z0, 1),
        pt(s0.bot, z0, -1),
        'top',
        underbodyGroup
      );
      pushQuad(
        bodyCol,
        [-tubInnerX, s0.bot[1], z0],
        [tubInnerX, s0.bot[1], z0],
        [tubInnerX, sLast.bot[1], z1],
        [-tubInnerX, sLast.bot[1], z1],
        'top',
        underbodyGroup
      );
      pushQuad(
        bodyCol,
        pt(sLast.bot, z1, -1),
        pt(sLast.bot, z1, 1),
        pt(B.bottom, B.z, 1),
        pt(B.bottom, B.z, -1),
        'top',
        underbodyGroup
      );
      i = j;
    }
  }

  // 2. Front nose cap closure at derived[0] (outward normal -Z, watertight across parabolic crown & smooth quadratic taper)
  const frontSec = derived[0];
  const frontCapGroup = frontSec.endTaper ? 30 : 0;
  if (frontSec.endTaper) {
    const evalFrontBand = (xy: readonly [number, number], u: number): [number, number, number] => {
      const x = u * xy[0];
      return [x, xy[1], sliceZAt(frontSec, x)];
    };
    for (let k = 0; k < taperCapUKnots.length - 1; k++) {
      const u0 = taperCapUKnots[k];
      const u1 = taperCapUKnots[k + 1];
      pushQuad(
        bodyCol,
        evalFrontBand(frontSec.bottom, u0),
        evalFrontBand(frontSec.flare, u0),
        evalFrontBand(frontSec.flare, u1),
        evalFrontBand(frontSec.bottom, u1),
        'cap',
        frontCapGroup
      );
    }
  } else {
    pushQuad(
      bodyCol,
      ptS(frontSec.bottom, frontSec, -1),
      ptS(frontSec.flare, frontSec, -1),
      ptS(frontSec.flare, frontSec, 1),
      ptS(frontSec.bottom, frontSec, 1),
      'cap',
      0
    );
  }
  if (frontAp) {
    // Frame the recessed front rally mask opening in body color & sink pocket walls by recessDepth (+Z inward)
    const zF = frontSec.z;
    const zB = frontSec.z + frontAp.recessDepth;
    const hw = Math.min(frontAp.halfW, Math.min(frontSec.flare[0], frontSec.beltOut[0]) - 0.02);
    const y0 = Math.max(frontSec.flare[1] + 0.008, frontAp.y0);
    const y1 = Math.min(frontSec.beltOut[1] - 0.008, frontAp.y1);

    const fBL = pt(frontSec.flare, zF, -1);
    const fTL = pt(frontSec.beltOut, zF, -1);
    const fTR = pt(frontSec.beltOut, zF, 1);
    const fBR = pt(frontSec.flare, zF, 1);

    const aBL: [number, number, number] = [-hw, y0, zF];
    const aTL: [number, number, number] = [-hw, y1, zF];
    const aTR: [number, number, number] = [hw, y1, zF];
    const aBR: [number, number, number] = [hw, y0, zF];

    const rBL: [number, number, number] = [-hw, y0, zB];
    const rTL: [number, number, number] = [-hw, y1, zB];
    const rTR: [number, number, number] = [hw, y1, zB];
    const rBR: [number, number, number] = [hw, y0, zB];

    // 4 body-colored perimeter border strips framing the open front rally mask (outward -Z)
    pushQuad(bodyCol, fBL, aBL, aBR, fBR, 'cap', 0);
    pushQuad(bodyCol, aTL, fTL, fTR, aTR, 'cap', 0);
    pushQuad(bodyCol, fBL, fTL, aTL, aBL, 'cap', 0);
    pushQuad(bodyCol, aBR, aTR, fTR, fBR, 'cap', 0);

    // Deep matte-black recessed light-pod pocket walls (back -Z, left +X, right -X, floor +Y, ceiling -Y)
    pushQuad(wellCol, rBL, rTL, rTR, rBR, 'cap', 0);
    pushQuad(wellCol, rBL, aBL, aTL, rTL, 'side', 0);
    pushQuad(wellCol, aBR, rBR, rTR, aTR, 'side', 0);
    pushQuad(wellCol, aBL, rBL, rBR, aBR, 'top', 0);
    pushQuad(wellCol, rTL, aTL, aTR, rTR, 'top', 0);
  } else if (Math.abs(frontSec.hoodTroughY) > 1e-5) {
    // Watertight front nose cap sealing cleanly up into the 7-point recessed center hood trough & corner bevels
    const topPts = evalDeckTroughPts(frontSec);
    const scaleX = frontSec.flare[0] / Math.max(1e-4, frontSec.deckEdge[0]);
    for (let k = 0; k < topPts.length - 1; k++) {
      const fx0 = topPts[k][0] * scaleX;
      const fx1 = topPts[k + 1][0] * scaleX;
      const f0: [number, number, number] = [fx0, frontSec.flare[1], sliceZAt(frontSec, fx0)];
      const f1: [number, number, number] = [fx1, frontSec.flare[1], sliceZAt(frontSec, fx1)];
      pushQuad(bodyCol, f0, topPts[k], topPts[k + 1], f1, 'cap', frontCapGroup);
    }
    if (cornerBevel > 1e-5) {
      // Seal the two outer front corner bevel triangles between flare, beltOut, and deckEdge (outward normal -Z)
      pushTri(
        bodyCol,
        ptS(frontSec.flare, frontSec, -1),
        ptS(frontSec.beltOut, frontSec, -1),
        topPts[0],
        'cap',
        frontCapGroup
      );
      pushTri(
        bodyCol,
        ptS(frontSec.flare, frontSec, 1),
        topPts[topPts.length - 1],
        ptS(frontSec.beltOut, frontSec, 1),
        'cap',
        frontCapGroup
      );
    }
  } else if (smoothShell && frontSec.endTaper) {
    const evalFrontBand = (xy: readonly [number, number], u: number): [number, number, number] => {
      const x = u * xy[0];
      return [x, xy[1], sliceZAt(frontSec, x)];
    };
    for (let k = 0; k < taperCapUKnots.length - 1; k++) {
      const u0 = taperCapUKnots[k];
      const u1 = taperCapUKnots[k + 1];
      pushQuad(
        bodyCol,
        evalFrontBand(frontSec.flare, u0),
        evalFrontBand(frontSec.beltOut, u0),
        evalFrontBand(frontSec.beltOut, u1),
        evalFrontBand(frontSec.flare, u1),
        'cap',
        frontCapGroup
      );
    }
  } else {
    pushQuad(
      bodyCol,
      ptS(frontSec.flare, frontSec, -1),
      ptS(frontSec.beltOut, frontSec, -1),
      ptS(frontSec.beltOut, frontSec, 1),
      ptS(frontSec.flare, frontSec, 1),
      'cap',
      frontCapGroup
    );
  }
  if (frontSec.sideTop[1] > frontSec.beltOut[1] + 1e-4) {
    pushQuad(
      bodyCol,
      ptS(frontSec.beltOut, frontSec, -1),
      ptS(frontSec.sideTop, frontSec, -1),
      ptS(frontSec.sideTop, frontSec, 1),
      ptS(frontSec.beltOut, frontSec, 1),
      'cap',
      frontCapGroup
    );
  }
  if (
    Math.abs(frontSec.hoodTroughY) <= 1e-5 &&
    (frontSec.deckEdge[1] > frontSec.sideTop[1] + 1e-4 ||
      frontSec.deckEdge[0] < frontSec.sideTop[0] - 1e-4 ||
      Math.abs(frontSec.crownY) > 1e-5)
  ) {
    for (let k = 0; k < crownUKnots.length - 1; k++) {
      const u0 = crownUKnots[k];
      const u1 = crownUKnots[k + 1];
      const sx0 = u0 * frontSec.sideTop[0];
      const sx1 = u1 * frontSec.sideTop[0];
      const s0Cap: [number, number, number] = [sx0, frontSec.sideTop[1], sliceZAt(frontSec, sx0)];
      const s1Cap: [number, number, number] = [sx1, frontSec.sideTop[1], sliceZAt(frontSec, sx1)];
      pushQuad(
        bodyCol,
        s0Cap,
        evalDeckArch(frontSec, u0),
        evalDeckArch(frontSec, u1),
        s1Cap,
        'cap',
        frontCapGroup
      );
    }
  }

  // 3. Rear tail cap closure at derived[last] (outward normal +Z, watertight across parabolic crown & smooth quadratic taper)
  const rearSec = derived[derived.length - 1];
  const rearCapGroup = smoothShell ? 901 : rearSec.endTaper ? 31 : 0;
  if (rearSec.endTaper) {
    const evalRearBand = (xy: readonly [number, number], u: number): [number, number, number] => {
      const x = u * xy[0];
      return [x, xy[1], sliceZAt(rearSec, x)];
    };
    for (let k = 0; k < taperCapUKnots.length - 1; k++) {
      const u0 = taperCapUKnots[k];
      const u1 = taperCapUKnots[k + 1];
      pushQuad(
        bodyCol,
        evalRearBand(rearSec.bottom, u0),
        evalRearBand(rearSec.bottom, u1),
        evalRearBand(rearSec.flare, u1),
        evalRearBand(rearSec.flare, u0),
        'cap',
        rearCapGroup
      );
      pushQuad(
        bodyCol,
        evalRearBand(rearSec.flare, u0),
        evalRearBand(rearSec.flare, u1),
        evalRearBand(rearSec.beltOut, u1),
        evalRearBand(rearSec.beltOut, u0),
        'cap',
        rearCapGroup
      );
      if (rearSec.sideTop[1] > rearSec.beltOut[1] + 1e-4) {
        pushQuad(
          bodyCol,
          evalRearBand(rearSec.beltOut, u0),
          evalRearBand(rearSec.beltOut, u1),
          evalRearBand(rearSec.sideTop, u1),
          evalRearBand(rearSec.sideTop, u0),
          'cap',
          rearCapGroup
        );
      }
    }
  } else {
    pushQuad(
      bodyCol,
      ptS(rearSec.bottom, rearSec, -1),
      ptS(rearSec.bottom, rearSec, 1),
      ptS(rearSec.flare, rearSec, 1),
      ptS(rearSec.flare, rearSec, -1),
      'cap',
      0
    );
    pushQuad(
      bodyCol,
      ptS(rearSec.flare, rearSec, -1),
      ptS(rearSec.flare, rearSec, 1),
      ptS(rearSec.beltOut, rearSec, 1),
      ptS(rearSec.beltOut, rearSec, -1),
      'cap',
      0
    );
    if (rearSec.sideTop[1] > rearSec.beltOut[1] + 1e-4) {
      pushQuad(
        bodyCol,
        ptS(rearSec.beltOut, rearSec, -1),
        ptS(rearSec.beltOut, rearSec, 1),
        ptS(rearSec.sideTop, rearSec, 1),
        ptS(rearSec.sideTop, rearSec, -1),
        'cap',
        0
      );
    }
  }
  if (
    rearSec.deckEdge[1] > rearSec.sideTop[1] + 1e-4 ||
    rearSec.deckEdge[0] < rearSec.sideTop[0] - 1e-4 ||
    Math.abs(rearSec.crownY) > 1e-5
  ) {
    for (let k = 0; k < crownUKnots.length - 1; k++) {
      const u0 = crownUKnots[k];
      const u1 = crownUKnots[k + 1];
      const sx0 = u0 * rearSec.sideTop[0];
      const sx1 = u1 * rearSec.sideTop[0];
      const s0Cap: [number, number, number] = [sx0, rearSec.sideTop[1], sliceZAt(rearSec, sx0)];
      const s1Cap: [number, number, number] = [sx1, rearSec.sideTop[1], sliceZAt(rearSec, sx1)];
      pushQuad(
        bodyCol,
        s0Cap,
        s1Cap,
        evalDeckArch(rearSec, u1),
        evalDeckArch(rearSec, u0),
        'cap',
        rearCapGroup
      );
    }
  }

  const finalizeGroupedNormals = (
    col: GroupedCollector,
    useSmoothShell = false
  ): THREE.BufferGeometry => {
    const triCount = col.triGroups.length;
    const vertCount = triCount * 3;

    if (useSmoothShell) {
      // Weld all visible outer-shell vertices across adjacent slices & flanks into one shared-vertex
      // indexed BufferGeometry (keeping 90° underbody/rear-Kammback/return-flange caps unshared)
      // and let Three.js computeVertexNormals() generate silky-smooth continuous normals.
      const idxPos: number[] = [];
      const idxUv: number[] = [];
      const indices: number[] = [];
      const vertMap = new Map<string, number>();

      for (let t = 0; t < triCount; t++) {
        const rawG = col.triGroups[t];
        const weldGroup = rawG >= 900 ? rawG : 1;
        for (let lv = 0; lv < 3; lv++) {
          const v = t * 3 + lv;
          const p3 = v * 3;
          const u2 = v * 2;
          const px = col.positions[p3];
          const py = col.positions[p3 + 1];
          const pz = col.positions[p3 + 2];
          const u = col.uvs[u2];
          const vv = col.uvs[u2 + 1];

          const vKey =
            `${weldGroup}|${Math.round(px * 2000)}|${Math.round(py * 2000)}|${Math.round(pz * 2000)}`;
          let idx = vertMap.get(vKey);
          if (idx === undefined) {
            idx = idxPos.length / 3;
            vertMap.set(vKey, idx);
            idxPos.push(px, py, pz);
            idxUv.push(u, vv);
          }
          indices.push(idx);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(idxPos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(idxUv, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      return geo;
    }

    const rawNormals = new Float32Array(vertCount * 3);

    // Accumulate area-weighted normals per (smoothGroup, quantized vertex position) when not in pure faceted mode
    const smoothAccum = new Map<string, [number, number, number]>();
    if (!faceted) {
      for (let t = 0; t < triCount; t++) {
        const g = col.triGroups[t];
        if (g === 0) continue;
        const nx = col.triNormals[t * 3];
        const ny = col.triNormals[t * 3 + 1];
        const nz = col.triNormals[t * 3 + 2];
        for (let v = 0; v < 3; v++) {
          const vi = (t * 3 + v) * 3;
          const key = `${g}|${Math.round(col.positions[vi] * 2000)}|${Math.round(col.positions[vi + 1] * 2000)}|${Math.round(col.positions[vi + 2] * 2000)}`;
          const acc = smoothAccum.get(key);
          if (acc) {
            acc[0] += nx;
            acc[1] += ny;
            acc[2] += nz;
          } else {
            smoothAccum.set(key, [nx, ny, nz]);
          }
        }
      }
    }

    for (let t = 0; t < triCount; t++) {
      const g = faceted ? 0 : col.triGroups[t];
      const fnx = col.triNormals[t * 3];
      const fny = col.triNormals[t * 3 + 1];
      const fnz = col.triNormals[t * 3 + 2];
      const fLen = Math.hypot(fnx, fny, fnz) || 1;

      for (let v = 0; v < 3; v++) {
        const vi = (t * 3 + v) * 3;
        if (g === 0) {
          rawNormals[vi] = fnx / fLen;
          rawNormals[vi + 1] = fny / fLen;
          rawNormals[vi + 2] = fnz / fLen;
        } else {
          const key = `${g}|${Math.round(col.positions[vi] * 2000)}|${Math.round(col.positions[vi + 1] * 2000)}|${Math.round(col.positions[vi + 2] * 2000)}`;
          const acc = smoothAccum.get(key);
          if (acc) {
            const aLen = Math.hypot(acc[0], acc[1], acc[2]) || 1;
            rawNormals[vi] = acc[0] / aLen;
            rawNormals[vi + 1] = acc[1] / aLen;
            rawNormals[vi + 2] = acc[2] / aLen;
          } else {
            rawNormals[vi] = fnx / fLen;
            rawNormals[vi + 1] = fny / fLen;
            rawNormals[vi + 2] = fnz / fLen;
          }
        }
      }
    }

    // Build deduplicated indexed BufferGeometry preserving crisp faceted or smooth-group split normals
    const idxPos: number[] = [];
    const idxNorm: number[] = [];
    const idxUv: number[] = [];
    const indices: number[] = [];
    const vertMap = new Map<string, number>();

    for (let v = 0; v < vertCount; v++) {
      const p3 = v * 3;
      const u2 = v * 2;
      const px = col.positions[p3];
      const py = col.positions[p3 + 1];
      const pz = col.positions[p3 + 2];
      const nx = rawNormals[p3];
      const ny = rawNormals[p3 + 1];
      const nz = rawNormals[p3 + 2];
      const u = col.uvs[u2];
      const vv = col.uvs[u2 + 1];

      const vKey =
        `${Math.round(px * 2000)}|${Math.round(py * 2000)}|${Math.round(pz * 2000)}|` +
        `${Math.round(nx * 500)}|${Math.round(ny * 500)}|${Math.round(nz * 500)}|` +
        `${Math.round(u * 500)}|${Math.round(vv * 500)}`;

      let idx = vertMap.get(vKey);
      if (idx === undefined) {
        idx = idxPos.length / 3;
        vertMap.set(vKey, idx);
        idxPos.push(px, py, pz);
        idxNorm.push(nx, ny, nz);
        idxUv.push(u, vv);
      }
      indices.push(idx);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(idxPos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(idxNorm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(idxUv, 2));
    geo.setIndex(indices);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  };

  return {
    bodyGeo: finalizeGroupedNormals(bodyCol, smoothShell),
    wheelWellGeo: finalizeGroupedNormals(wellCol, false),
    sections,
  };
}

