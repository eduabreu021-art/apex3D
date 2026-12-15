import * as THREE from 'three';
import { PlayableVehicleId } from './playableCars';
import { getCarTextureSet } from './carTextures';

// ==================== PUBLIC CONTRACTS ====================

export interface BuiltCarAnchor {
  x: number;
  y: number;
  z: number;
}

export interface BuiltCarBounds {
  width: number;
  height: number;
  length: number;
  minZ: number;
  maxZ: number;
}

export interface BuiltCarModel {
  vehicleId: PlayableVehicleId;
  bodyGroup: THREE.Group;
  wheelsGroup: THREE.Group;
  frontSteerPivots: THREE.Group[];
  wheelSpinPivots: THREE.Group[];
  wheelRadius: number;
  rearHalfTrack: number;
  rearAxleZ: number;
  bounds: BuiltCarBounds;
  taillightAnchors: [BuiltCarAnchor, BuiltCarAnchor];
  exhaustAnchors: BuiltCarAnchor[];
  taillightMats: THREE.MeshBasicMaterial[];
  frontLightMat: THREE.MeshPhysicalMaterial;
  rearLightMat: THREE.MeshPhysicalMaterial;
  taillightEmissiveMats: THREE.MeshStandardMaterial[];
  dispose: () => void;
}

export interface HullStation {
  /** Longitudinal position along Z axis: -Z = FRONT (nose), +Z = REAR (tail) */
  z: number;
  /** Lower rocker / underbody edge */
  yBottom: number;
  xBottom: number;
  /** Widest lateral crease / fender shoulder */
  yWaist: number;
  xWaist: number;
  /** Beltline / base of windows / hood-deck shoulder */
  yBelt: number;
  xBelt: number;
  /** Upper roof rail / greenhouse edge (real tumblehome narrower than waist) */
  yRoof: number;
  xRoof: number;
  /** Crowned centerline height at x = 0 */
  yCenter: number;
  /** Marks the sloped windshield segment entering this station from the previous station */
  isGlassFront?: boolean;
  /** Marks cabin side window strip on the segment entering this station */
  isGlassSide?: boolean;
  /** Marks sloped rear window segment entering this station */
  isGlassRear?: boolean;
  /** Optional dark matte trim on lower rocker/skirt strip (legacy NPC mode) */
  lowerTrim?: boolean;
  /** Optional accent material on the upper hood/roof/deck strip */
  topAccent?: boolean;
}

export interface WheelArchSpec {
  frontAxleZ: number;
  rearAxleZ: number;
  frontRadius: number;
  rearRadius: number;
  archClearance?: number;
  wellInsetX?: number;
}

export interface SculptedHullMaterials {
  paint: THREE.Material;
  glass: THREE.Material;
  trim: THREE.Material;
  accent?: THREE.Material;
  /** Optional region-mapped arcade automotive materials (enables spline subdivision, wheel cutouts & per-region UVs) */
  side?: THREE.Material;
  front?: THREE.Material;
  rear?: THREE.Material;
}

export interface SculptedHullOptions {
  creaseAngleDeg?: number;
  edgeThresholdDeg?: number;
  frontCapMatIdx?: number;
  rearCapMatIdx?: number;
  /** 0 = razor-sharp 80s wedge (Chrono-85), 0.5 = sculpted sport, 0.9 = lush rounded dome (Champs-53) */
  roundness?: number;
  /** Enables 24-28 slice longitudinal cubic spline subdivision + 13-point chamfered cross-section */
  splineSubdivide?: boolean;
  /** Real semicircular wheel-arch cutouts + recessed dark inner wheel wells */
  wheelArches?: WheelArchSpec;
}

export interface SculptedHullResult {
  geometry: THREE.BufferGeometry;
  glassGeometry?: THREE.BufferGeometry;
  edgesGeometry: THREE.EdgesGeometry;
  materials: THREE.Material[];
}

export type NpcHullKind = 'hatch' | 'sedan' | 'coupe' | 'nemesis';

// ==================== SHARED TEXTURE & SHADING HELPERS ====================

export function createCarToonGradientTexture(): THREE.DataTexture {
  const data = new Uint8Array([
    115, 115, 115, 255,
    178, 178, 178, 255,
    228, 228, 228, 255,
  ]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

interface BuildResources {
  geos: THREE.BufferGeometry[];
  mats: THREE.Material[];
  texs: THREE.Texture[];
}

function trackGeo<T extends THREE.BufferGeometry>(res: BuildResources, geo: T): T {
  res.geos.push(geo);
  return geo;
}

function trackMat<T extends THREE.Material>(res: BuildResources, mat: T): T {
  res.mats.push(mat);
  return mat;
}

function makeStandardMat(
  res: BuildResources,
  params: THREE.MeshStandardMaterialParameters
): THREE.MeshStandardMaterial {
  return trackMat(
    res,
    new THREE.MeshStandardMaterial({
      fog: false,
      ...params,
    })
  );
}

function makeBasicMat(res: BuildResources, color: number): THREE.MeshBasicMaterial {
  return trackMat(
    res,
    new THREE.MeshBasicMaterial({
      color,
      fog: false,
    })
  );
}

function makeCreaseLineMat(res: BuildResources, fog = false, opacity = 0.28): THREE.LineBasicMaterial {
  return trackMat(
    res,
    new THREE.LineBasicMaterial({
      color: 0x0b0f19,
      transparent: true,
      opacity,
      fog,
    })
  );
}

// ==================== SHARED NPC POLICE LIVERY TEXTURE ====================

export function createPoliceLiveryTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#111622';
    ctx.fillRect(0, 0, size, size);

    ctx.fillStyle = '#e5ebf2';
    ctx.fillRect(0, size * 0.30, size, size * 0.42);

    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(0, size * 0.292, size, size * 0.012);
    ctx.fillRect(0, size * 0.714, size, size * 0.012);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.anisotropy = 4;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

// ==================== STUDIO HDR CLEARCOAT + FRESNEL AUTOMOTIVE MATERIALS ====================

interface ArcadeCarMaterialBundle {
  hullMaterials: SculptedHullMaterials;
  frontLightMat: THREE.MeshPhysicalMaterial;
  rearLightMat: THREE.MeshPhysicalMaterial;
  solidPaintMat: THREE.MeshPhysicalMaterial;
  trimMat: THREE.MeshStandardMaterial;
  wheelWellMat: THREE.MeshStandardMaterial;
  chromeMat: THREE.MeshStandardMaterial;
  stainlessMat: THREE.MeshStandardMaterial;
  wheelFaceTex: THREE.CanvasTexture;
  tireTreadTex: THREE.CanvasTexture;
}

const CAR_FRESNEL_CACHE_KEY = 'car_clearcoat_fresnel_rim_v1';

/**
 * Creates a clearcoat MeshPhysicalMaterial enhanced with a clean grazing Fresnel rim light
 * injected before `#include <opaque_fragment>` with a shared customProgramCacheKey.
 */
function makeAutomotivePaintMat(
  res: BuildResources,
  params: THREE.MeshPhysicalMaterialParameters,
  rimColorHex = 0x8be9ff,
  rimStrength = 0.24
): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    fog: false,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.35,
    ...params,
  });

  const rimColor = new THREE.Color(rimColorHex);
  mat.customProgramCacheKey = () => CAR_FRESNEL_CACHE_KEY;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCarRimColor = { value: rimColor };
    shader.uniforms.uCarRimStrength = { value: rimStrength };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uCarRimColor;
        uniform float uCarRimStrength;`
      )
      .replace(
        '#include <opaque_fragment>',
        `float carFresnelRim = pow(1.0 - max(dot(normalize(normal), normalize(vViewPosition)), 0.0), 3.0);
        outgoingLight += uCarRimColor * (carFresnelRim * uCarRimStrength);
        #include <opaque_fragment>`
      );
  };
  return trackMat(res, mat);
}

/**
 * Creates calibrated HDR PBR automotive materials driven by the procedural HDR PMREM studio envMap:
 * - Clearcoat MeshPhysicalMaterial + Fresnel rim on bodywork (`top`, `side`, `front`, `rear`, `solidPaint`)
 * - Segmented `emissiveMap` + `roughnessMap` on `frontLightMat` & `rearLightMat` (lenses ~0.06 vs grilles ~0.88)
 * - Separated optical smoked glass (`MeshPhysicalMaterial` + ceramic frit `alphaMap`, `FrontSide`, `depthWrite: false`)
 * Cached textures from carTextures.ts are NOT added to res.texs so switching cars never disposes them.
 */
function createArcadeCarMaterials(
  res: BuildResources,
  carId: PlayableVehicleId,
  opts: {
    solidColor: number;
    roughness?: number;
    metalness?: number;
    clearcoat?: number;
    clearcoatRoughness?: number;
    envMapIntensity?: number;
    rimColor?: number;
    rimStrength?: number;
  }
): ArcadeCarMaterialBundle {
  const texSet = getCarTextureSet(carId);
  const roughness = opts.roughness ?? 0.26;
  const metalness = opts.metalness ?? 0.36;
  const clearcoat = opts.clearcoat ?? 1.0;
  const clearcoatRoughness = opts.clearcoatRoughness ?? 0.08;
  const envMapIntensity = opts.envMapIntensity ?? 1.35;
  const rimColor = opts.rimColor ?? 0x8be9ff;
  const rimStrength = opts.rimStrength ?? 0.24;

  const topMat = makeAutomotivePaintMat(
    res,
    {
      color: 0xffffff,
      map: texSet.top,
      roughness,
      metalness,
      clearcoat,
      clearcoatRoughness,
      envMapIntensity,
    },
    rimColor,
    rimStrength
  );

  const sideMat = makeAutomotivePaintMat(
    res,
    {
      color: 0xffffff,
      map: texSet.side,
      roughness: Math.min(0.42, roughness + 0.02),
      metalness,
      clearcoat,
      clearcoatRoughness,
      envMapIntensity: Math.max(1.05, envMapIntensity - 0.06),
    },
    rimColor,
    rimStrength
  );

  // Front fascia: roughnessMap drives optical lens (~0.06) vs matte grille (~0.88); emissiveMap isolates filaments/DRLs
  const frontLightMat = makeAutomotivePaintMat(
    res,
    {
      color: 0xffffff,
      map: texSet.front,
      roughness: 1.0,
      roughnessMap: texSet.frontRoughness,
      metalness: Math.max(0.16, metalness * 0.65),
      clearcoat: Math.min(0.60, clearcoat),
      clearcoatRoughness: 0.10,
      envMapIntensity: Math.max(1.0, envMapIntensity * 0.88),
      emissive: new THREE.Color(0xffffff),
      emissiveMap: texSet.frontEmissive,
      emissiveIntensity: 1.8,
    },
    rimColor,
    rimStrength * 0.65
  );

  // Rear fascia: roughnessMap drives glossy tail acrylic (~0.06) vs matte garnish/diffuser (~0.88); emissiveMap isolates tails
  const rearLightMat = makeAutomotivePaintMat(
    res,
    {
      color: 0xffffff,
      map: texSet.rear,
      roughness: 1.0,
      roughnessMap: texSet.rearRoughness,
      metalness: Math.max(0.16, metalness * 0.65),
      clearcoat: Math.min(0.60, clearcoat),
      clearcoatRoughness: 0.10,
      envMapIntensity: Math.max(1.0, envMapIntensity * 0.88),
      emissive: new THREE.Color(0xffffff),
      emissiveMap: texSet.rearEmissive,
      emissiveIntensity: 1.5,
    },
    rimColor,
    rimStrength * 0.65
  );

  // Dedicated optical smoked automotive glass with opaque ceramic frit border (rendered on separate glassMesh, renderOrder = 2)
  const glassMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0x0b1a2e,
      map: texSet.glass,
      alphaMap: texSet.glassAlpha,
      transparent: true,
      opacity: 1.0,
      roughness: 0.04,
      metalness: 0.1,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 2.4,
      side: THREE.FrontSide,
      depthWrite: false,
      fog: false,
    })
  );

  // Deep dark matte inner wheel-well & underbody trim (#07090e)
  const wheelWellMat = makeStandardMat(res, {
    color: 0x07090e,
    roughness: 0.92,
    metalness: 0.04,
    envMapIntensity: 0.12,
  });

  const trimMat = makeStandardMat(res, {
    color: 0x141923,
    roughness: 0.78,
    metalness: 0.14,
    envMapIntensity: 0.35,
  });

  const solidPaintMat = makeAutomotivePaintMat(
    res,
    {
      color: opts.solidColor,
      roughness,
      metalness,
      clearcoat,
      clearcoatRoughness,
      envMapIntensity,
    },
    rimColor,
    rimStrength
  );

  const chromeMat = makeStandardMat(res, {
    color: 0xe6edf6,
    roughness: 0.15,
    metalness: 0.90,
    envMapIntensity: 1.45,
  });

  const stainlessMat = makeStandardMat(res, {
    color: 0xe2eaf4,
    roughness: 0.14,
    metalness: 0.92,
    envMapIntensity: 1.45,
  });

  return {
    hullMaterials: {
      paint: topMat,
      glass: glassMat,
      trim: wheelWellMat,
      side: sideMat,
      front: frontLightMat,
      rear: rearLightMat,
    },
    frontLightMat,
    rearLightMat,
    solidPaintMat,
    trimMat,
    wheelWellMat,
    chromeMat,
    stainlessMat,
    wheelFaceTex: texSet.wheelFace,
    tireTreadTex: texSet.tireTread,
  };
}

// ==================== SPLINE SUBDIVISION & HYBRID AUTOMOTIVE NORMALS ====================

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

interface SubdividedStation extends HullStation {
  /** Base floor rocker Y before semicircular wheel-arch lift */
  yFloor: number;
  /** Outer lifted wheel-arch lip Y (equals yFloor outside arches) */
  yArchLip: number;
  /** True when this slice is strictly inside a front or rear wheel arch */
  inArch: boolean;
}

function evalWheelArchLift(
  z: number,
  baseY: number,
  maxAllowedY: number,
  arches?: WheelArchSpec
): { yLip: number; inArch: boolean } {
  if (!arches) return { yLip: baseY, inArch: false };
  const clearance = arches.archClearance ?? 0.068;

  const checkOne = (axleZ: number, radius: number): number => {
    const archR = radius + clearance;
    const dz = Math.abs(z - axleZ);
    if (dz >= archR - 1e-4) return baseY;
    const circleY = radius * 0.96 + Math.sqrt(Math.max(0, archR * archR - dz * dz)) * 0.94;
    return Math.min(maxAllowedY, Math.max(baseY, circleY));
  };

  const fY = checkOne(arches.frontAxleZ, arches.frontRadius);
  const rY = checkOne(arches.rearAxleZ, arches.rearRadius);
  const yLip = Math.max(fY, rY);
  return { yLip, inArch: yLip > baseY + 0.008 };
}

/**
 * Generates 24–28 smooth longitudinal stations using cubic Catmull-Rom spline interpolation
 * blended by per-car `roundness` (0..1), while preserving exact control breakpoints at
 * windshield/rear-glass borders and injecting semicircular arch sampling points around both axles.
 */
function subdivideStationsWithSpline(
  control: readonly HullStation[],
  roundness: number,
  arches?: WheelArchSpec
): SubdividedStation[] {
  const n = control.length;
  const rClamped = THREE.MathUtils.clamp(roundness, 0, 1);

  const sampleProp = (
    idx: number,
    t: number,
    getter: (s: HullStation) => number,
    blend: number
  ): number => {
    const s0 = control[idx];
    const s1 = control[idx + 1];
    const sm1 = control[Math.max(0, idx - 1)];
    const sp2 = control[Math.min(n - 1, idx + 2)];
    const v0 = getter(s0);
    const v1 = getter(s1);
    const lin = v0 + (v1 - v0) * t;
    if (blend <= 0.01) return lin;
    const cr = catmullRom1D(getter(sm1), v0, v1, getter(sp2), t);
    // Clamp subtle cubic overshoot to keep panels tight and artifact-free
    const lo = Math.min(v0, v1) - Math.abs(v1 - v0) * 0.18 - 0.04;
    const hi = Math.max(v0, v1) + Math.abs(v1 - v0) * 0.18 + 0.04;
    const crSafe = THREE.MathUtils.clamp(cr, lo, hi);
    return lin + (crSafe - lin) * blend;
  };

  const archZPoints: number[] = [];
  if (arches) {
    const clearance = arches.archClearance ?? 0.068;
    const addArchPts = (axleZ: number, radius: number) => {
      const ar = radius + clearance;
      // 7-point smooth semicircle around axle center
      const fracs = [-1.0, -0.82, -0.48, 0.0, 0.48, 0.82, 1.0];
      for (let f = 0; f < fracs.length; f++) {
        archZPoints.push(axleZ + fracs[f] * ar);
      }
    };
    addArchPts(arches.frontAxleZ, arches.frontRadius);
    addArchPts(arches.rearAxleZ, arches.rearRadius);
  }

  const out: SubdividedStation[] = [];

  const pushSample = (segIdx: number, t: number, inheritSegFlags: boolean) => {
    const s0 = control[segIdx];
    const s1 = control[segIdx + 1];
    const isSlopedGlass = Boolean(s1.isGlassFront || s1.isGlassRear);
    const z = s0.z + (s1.z - s0.z) * t;

    // Keep windshield / rear-glass slopes crisp on angular cars, smoothly curved on dome cars (Champs-53)
    const bodyBlend = rClamped * 0.92;
    const greenhouseBlend = isSlopedGlass ? Math.max(0.08, (rClamped - 0.35) * 0.75) : bodyBlend;

    const yFloor = sampleProp(segIdx, t, (s) => s.yBottom, bodyBlend * 0.6);
    const xBottom = sampleProp(segIdx, t, (s) => s.xBottom, bodyBlend);
    const yWaist = sampleProp(segIdx, t, (s) => s.yWaist, bodyBlend);
    const xWaist = sampleProp(segIdx, t, (s) => s.xWaist, bodyBlend);
    const yBelt = sampleProp(segIdx, t, (s) => s.yBelt, bodyBlend);
    const xBelt = sampleProp(segIdx, t, (s) => s.xBelt, bodyBlend);
    const yRoof = sampleProp(segIdx, t, (s) => s.yRoof, greenhouseBlend);
    const xRoof = sampleProp(segIdx, t, (s) => s.xRoof, greenhouseBlend);
    const yCenter = Math.max(
      yRoof + 0.014,
      sampleProp(segIdx, t, (s) => s.yCenter, greenhouseBlend)
    );

    const arch = evalWheelArchLift(z, yFloor, yBelt - 0.045, arches);

    out.push({
      z,
      yBottom: yFloor,
      yFloor,
      yArchLip: arch.yLip,
      inArch: arch.inArch,
      xBottom,
      yWaist: Math.max(yWaist, arch.yLip + 0.03),
      xWaist,
      yBelt,
      xBelt,
      yRoof,
      xRoof,
      yCenter,
      isGlassFront: inheritSegFlags ? s1.isGlassFront : undefined,
      isGlassSide: inheritSegFlags ? s1.isGlassSide : undefined,
      isGlassRear: inheritSegFlags ? s1.isGlassRear : undefined,
      lowerTrim: inheritSegFlags ? Boolean(s0.lowerTrim || s1.lowerTrim) : s0.lowerTrim,
      topAccent: inheritSegFlags ? Boolean(s0.topAccent && s1.topAccent) : s0.topAccent,
    });
  };

  for (let i = 0; i < n - 1; i++) {
    const s0 = control[i];
    const s1 = control[i + 1];
    const span = Math.max(0.001, s1.z - s0.z);

    // Base spline steps per segment (yields ~24-28 total smooth slices across the car length)
    const baseSteps = span > 0.85 ? 4 : span > 0.42 ? 3 : 2;
    const tList: number[] = [];
    if (i === 0) tList.push(0);
    for (let k = 1; k < baseSteps; k++) {
      tList.push(k / baseSteps);
    }

    // Inject exact wheel-arch semicircle sample points inside this segment
    for (let a = 0; a < archZPoints.length; a++) {
      const az = archZPoints[a];
      if (az > s0.z + 0.015 && az < s1.z - 0.015) {
        tList.push((az - s0.z) / span);
      }
    }
    tList.push(1);

    tList.sort((a, b) => a - b);
    // Deduplicate very close t values (< 0.035m apart) so triangles stay well-proportioned
    const minDt = 0.035 / span;
    const cleanT: number[] = [];
    for (let k = 0; k < tList.length; k++) {
      const tv = tList[k];
      if (cleanT.length === 0 || tv === 1 || tv - cleanT[cleanT.length - 1] >= minDt) {
        if (tv === 1 && cleanT.length > 0 && 1 - cleanT[cleanT.length - 1] < minDt * 0.7 && cleanT[cleanT.length - 1] > 0) {
          cleanT[cleanT.length - 1] = 1;
        } else {
          cleanT.push(tv);
        }
      }
    }

    for (let k = 0; k < cleanT.length; k++) {
      const tv = cleanT[k];
      if (i > 0 && tv === 0) continue;
      pushSample(i, tv, tv > 0);
    }
  }

  return out;
}

/**
 * Computes hybrid automotive vertex normals per material group:
 * - Smooth shading across continuous curved panels (hood, roof, fenders, flanks) up to creaseAngleDeg
 * - Razor-sharp hard creases automatically preserved at panel/material boundaries (glass, bumpers, trim)
 */
function computeAutomotiveCreaseNormals(
  geo: THREE.BufferGeometry,
  triMatIds: Uint8Array,
  creaseAngleDeg = 38
): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const vertCount = pos.count;
  const triCount = Math.floor(vertCount / 3);
  const cosThresh = Math.cos(THREE.MathUtils.degToRad(creaseAngleDeg));

  const faceNormals = new Float32Array(triCount * 3);
  const keyToTris = new Map<string, number[]>();

  const ax = new THREE.Vector3();
  const bx = new THREE.Vector3();
  const cx = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const fn = new THREE.Vector3();

  const quantKey = (x: number, y: number, z: number, matId: number): string =>
    `${matId}_${Math.round(x * 800)}_${Math.round(y * 800)}_${Math.round(z * 800)}`;

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    ax.fromBufferAttribute(pos, i0);
    bx.fromBufferAttribute(pos, i0 + 1);
    cx.fromBufferAttribute(pos, i0 + 2);

    ab.subVectors(bx, ax);
    ac.subVectors(cx, ax);
    fn.crossVectors(ab, ac);
    const len = fn.length();
    if (len > 1e-8) {
      fn.divideScalar(len);
    } else {
      fn.set(0, 1, 0);
    }
    faceNormals[i0] = fn.x;
    faceNormals[i0 + 1] = fn.y;
    faceNormals[i0 + 2] = fn.z;

    const matId = triMatIds[t];
    for (let c = 0; c < 3; c++) {
      const vi = i0 + c;
      const k = quantKey(pos.getX(vi), pos.getY(vi), pos.getZ(vi), matId);
      let list = keyToTris.get(k);
      if (!list) {
        list = [];
        keyToTris.set(k, list);
      }
      list.push(t);
    }
  }

  const normals = new Float32Array(vertCount * 3);
  for (let t = 0; t < triCount; t++) {
    const tBase = t * 3;
    const fnx = faceNormals[tBase];
    const fny = faceNormals[tBase + 1];
    const fnz = faceNormals[tBase + 2];
    const matId = triMatIds[t];

    for (let c = 0; c < 3; c++) {
      const vi = tBase + c;
      const k = quantKey(pos.getX(vi), pos.getY(vi), pos.getZ(vi), matId);
      const neighbors = keyToTris.get(k);
      let sx = fnx;
      let sy = fny;
      let sz = fnz;

      if (neighbors && neighbors.length > 1) {
        for (let n = 0; n < neighbors.length; n++) {
          const nt = neighbors[n];
          if (nt === t) continue;
          const nBase = nt * 3;
          const nx = faceNormals[nBase];
          const ny = faceNormals[nBase + 1];
          const nz = faceNormals[nBase + 2];
          if (fnx * nx + fny * ny + fnz * nz >= cosThresh) {
            sx += nx;
            sy += ny;
            sz += nz;
          }
        }
      }

      const slen = Math.hypot(sx, sy, sz);
      if (slen > 1e-8) {
        normals[vi * 3] = sx / slen;
        normals[vi * 3 + 1] = sy / slen;
        normals[vi * 3 + 2] = sz / slen;
      } else {
        normals[vi * 3] = fnx;
        normals[vi * 3 + 1] = fny;
        normals[vi * 3 + 2] = fnz;
      }
    }
  }

  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
}

type Vec3Tuple = readonly [number, number, number];
type Vec2Tuple = readonly [number, number];

function getLegacyStationRing(s: HullStation): Vec3Tuple[] {
  return [
    [-s.xBottom, s.yBottom, s.z], // 0: Left Bottom
    [-s.xWaist, s.yWaist, s.z],   // 1: Left Waist
    [-s.xBelt, s.yBelt, s.z],     // 2: Left Belt
    [-s.xRoof, s.yRoof, s.z],     // 3: Left Roof
    [0, s.yCenter, s.z],          // 4: Center Spine
    [s.xRoof, s.yRoof, s.z],      // 5: Right Roof
    [s.xBelt, s.yBelt, s.z],      // 6: Right Belt
    [s.xWaist, s.yWaist, s.z],    // 7: Right Waist
    [s.xBottom, s.yBottom, s.z],  // 8: Right Bottom
  ];
}

/**
 * 13-vertex chamfered automotive cross-section ring with smooth curved shoulder transitions
 * controlled by `roundness` (0..1) and real semicircular wheel-arch bottom lift (`yArchLip`).
 */
function getChamferedStationRing(s: SubdividedStation, roundness: number): Vec3Tuple[] {
  const r = THREE.MathUtils.clamp(roundness, 0, 1);
  const yBot = s.yArchLip;
  const yWaist = Math.max(s.yWaist, yBot + 0.028);
  const yBelt = Math.max(s.yBelt, yWaist + 0.025);

  // Curved lower rocker-to-waist bulge (smooth tumblehome near road)
  const yLow = yBot + (yWaist - yBot) * 0.52;
  const xLow = s.xBottom + (s.xWaist - s.xBottom) * (0.58 + r * 0.24) + r * 0.018;

  // Curved upper fender shoulder rolling smoothly from waist into beltline
  const yShoulder = yWaist + (yBelt - yWaist) * 0.62;
  const xShoulder = s.xWaist + (s.xBelt - s.xWaist) * (0.42 - r * 0.14) + r * 0.024;

  return [
    [-s.xBottom, yBot, s.z],        // 0: Left Bottom / Wheel Arch Lip
    [-xLow, yLow, s.z],             // 1: Left Lower Curve
    [-s.xWaist, yWaist, s.z],       // 2: Left Waist
    [-xShoulder, yShoulder, s.z],   // 3: Left Upper Shoulder
    [-s.xBelt, yBelt, s.z],         // 4: Left Belt
    [-s.xRoof, s.yRoof, s.z],       // 5: Left Roof Rail
    [0, s.yCenter, s.z],            // 6: Center Spine
    [s.xRoof, s.yRoof, s.z],        // 7: Right Roof Rail
    [s.xBelt, yBelt, s.z],          // 8: Right Belt
    [xShoulder, yShoulder, s.z],    // 9: Right Upper Shoulder
    [s.xWaist, yWaist, s.z],        // 10: Right Waist
    [xLow, yLow, s.z],              // 11: Right Lower Curve
    [s.xBottom, yBot, s.z],         // 12: Right Bottom / Wheel Arch Lip
  ];
}

/**
 * Spline-Subdivided Lofted Automotive Hull Builder (ZERO BoxGeometry):
 * - Player cars (`useRegionUvs = true`): 24–28 cubic-spline longitudinal slices, 13-vertex chamfered
 *   cross-sections, real semicircular wheel-arch cutouts with recessed dark inner wheel wells,
 *   hybrid smooth/hard normals, and crisp region-mapped UVs (`top`, `glass`, `trim`, `side`, `front`, `rear`).
 * - NPC cars (`useRegionUvs = false`): preserves exact legacy 4-material indices (`0..3`) cleanly.
 */
export function buildSculptedHull(
  stations: readonly HullStation[],
  materials: SculptedHullMaterials,
  options?: SculptedHullOptions
): SculptedHullResult {
  const useRegionUvs = Boolean(materials.side || materials.front || materials.rear);
  const useSpline = useRegionUvs && (options?.splineSubdivide ?? true);
  const roundness = options?.roundness ?? 0.55;

  const matArray: THREE.Material[] = useRegionUvs
    ? [
        materials.paint,
        materials.glass,
        materials.trim,
        materials.accent ?? materials.paint,
        materials.side ?? materials.paint,
        materials.front ?? materials.paint,
        materials.rear ?? materials.paint,
      ]
    : [
        materials.paint,
        materials.glass,
        materials.trim,
        materials.accent ?? materials.paint,
      ];

  const bucketCount = matArray.length;
  const posBuckets: number[][] = Array.from({ length: bucketCount }, () => []);
  const uvBuckets: number[][] = Array.from({ length: bucketCount }, () => []);

  const zMin = stations[0].z;
  const zMax = stations[stations.length - 1].z;
  const zSpan = Math.max(0.001, zMax - zMin);

  let maxHalfW = 0.5;
  let sideMinY = Infinity;
  let sideMaxY = -Infinity;
  let sideGlassZMin = Infinity;
  let sideGlassZMax = -Infinity;

  for (let i = 0; i < stations.length; i++) {
    const s = stations[i];
    maxHalfW = Math.max(maxHalfW, s.xWaist, s.xBelt, s.xBottom);
    sideMinY = Math.min(sideMinY, s.yBottom);
    sideMaxY = Math.max(sideMaxY, s.yBelt);
    if (i > 0 && s.isGlassSide) {
      sideGlassZMin = Math.min(sideGlassZMin, stations[i - 1].z);
      sideGlassZMax = Math.max(sideGlassZMax, s.z);
    }
  }
  const fullW = maxHalfW * 2;
  const sideSpanY = Math.max(0.001, sideMaxY - sideMinY);
  const sideGlassZSpan = Math.max(0.001, sideGlassZMax - sideGlassZMin);

  const frontSt = stations[0];
  const frontMaxX = Math.max(0.2, frontSt.xWaist, frontSt.xBelt, frontSt.xBottom);
  const frontMinY = frontSt.yBottom;
  const frontSpanY = Math.max(0.001, frontSt.yCenter - frontSt.yBottom);

  const rearSt = stations[stations.length - 1];
  const rearMaxX = Math.max(0.2, rearSt.xWaist, rearSt.xBelt, rearSt.xBottom);
  const rearMinY = rearSt.yBottom;
  const rearSpanY = Math.max(0.001, rearSt.yCenter - rearSt.yBottom);

  const clamp01 = (val: number): number => (val < 0 ? 0 : val > 1 ? 1 : val);

  const topUV = (p: Vec3Tuple): Vec2Tuple =>
    useRegionUvs
      ? [clamp01(p[0] / fullW + 0.5), clamp01(1 - (p[2] - zMin) / zSpan)]
      : [p[0] / fullW + 0.5, (p[2] - zMin) / zSpan];

  const sideUV = (p: Vec3Tuple): Vec2Tuple => [
    clamp01((p[2] - zMin) / zSpan),
    clamp01((p[1] - sideMinY) / sideSpanY),
  ];

  const frontUV = (p: Vec3Tuple): Vec2Tuple => [
    clamp01(0.5 - p[0] / (frontMaxX * 2)),
    clamp01((p[1] - frontMinY) / frontSpanY),
  ];

  const rearUV = (p: Vec3Tuple): Vec2Tuple => [
    clamp01(0.5 + p[0] / (rearMaxX * 2)),
    clamp01((p[1] - rearMinY) / rearSpanY),
  ];

  const pushTriUv = (
    matIdx: number,
    a: Vec3Tuple,
    b: Vec3Tuple,
    c: Vec3Tuple,
    ua: Vec2Tuple,
    ub: Vec2Tuple,
    uc: Vec2Tuple
  ) => {
    const abx = b[0] - a[0];
    const aby = b[1] - a[1];
    const abz = b[2] - a[2];
    const acx = c[0] - a[0];
    const acy = c[1] - a[1];
    const acz = c[2] - a[2];
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    if (nx * nx + ny * ny + nz * nz < 1e-10) return;

    const pBuf = posBuckets[matIdx];
    const uBuf = uvBuckets[matIdx];
    pBuf.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    uBuf.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
  };

  const pushQuadUv = (
    matIdx: number,
    p00: Vec3Tuple,
    p10: Vec3Tuple,
    p11: Vec3Tuple,
    p01: Vec3Tuple,
    u00: Vec2Tuple,
    u10: Vec2Tuple,
    u11: Vec2Tuple,
    u01: Vec2Tuple
  ) => {
    pushTriUv(matIdx, p00, p10, p11, u00, u10, u11);
    pushTriUv(matIdx, p00, p11, p01, u00, u11, u01);
  };

  const pushQuadAuto = (
    matIdx: number,
    p00: Vec3Tuple,
    p10: Vec3Tuple,
    p11: Vec3Tuple,
    p01: Vec3Tuple,
    uvFn: (p: Vec3Tuple) => Vec2Tuple
  ) => {
    pushQuadUv(matIdx, p00, p10, p11, p01, uvFn(p00), uvFn(p10), uvFn(p11), uvFn(p01));
  };

  if (useSpline) {
    // ===== PREMIUM 24-28 SLICE SPLINE HULL + REAL WHEEL-ARCH CUTOUTS =====
    const subStations = subdivideStationsWithSpline(stations, roundness, options?.wheelArches);
    const rings = subStations.map((s) => getChamferedStationRing(s, roundness));
    const wellInsetX = options?.wheelArches?.wellInsetX ?? 0.34;

    // Precompute windshield & rear glass continuous Z spans for seamless window UVs
    let windZ0 = Infinity;
    let windZ1 = -Infinity;
    let rearGlassZ0 = Infinity;
    let rearGlassZ1 = -Infinity;
    for (let i = 1; i < subStations.length; i++) {
      if (subStations[i].isGlassFront) {
        windZ0 = Math.min(windZ0, subStations[i - 1].z);
        windZ1 = Math.max(windZ1, subStations[i].z);
      }
      if (subStations[i].isGlassRear) {
        rearGlassZ0 = Math.min(rearGlassZ0, subStations[i - 1].z);
        rearGlassZ1 = Math.max(rearGlassZ1, subStations[i].z);
      }
    }
    const windSpan = Math.max(0.001, windZ1 - windZ0);
    const rearGlassSpan = Math.max(0.001, rearGlassZ1 - rearGlassZ0);

    for (let i = 0; i < subStations.length - 1; i++) {
      const s0 = subStations[i];
      const s1 = subStations[i + 1];
      const r0 = rings[i];
      const r1 = rings[i + 1];

      const segGlassFront = Boolean(s1.isGlassFront);
      const segGlassSide = Boolean(s1.isGlassSide);
      const segGlassRear = Boolean(s1.isGlassRear);
      const segTopAccent = Boolean(s0.topAccent && s1.topAccent);

      // 12 outer loft strips around the 13-vertex chamfered cross-section
      for (let k = 0; k < 12; k++) {
        const p00 = r0[k];
        const p10 = r1[k];
        const p11 = r1[k + 1];
        const p01 = r0[k + 1];

        if (k <= 3 || k >= 8) {
          // Left flank (0..3: bottom -> lower -> waist -> shoulder -> belt) & Right flank (8..11)
          pushQuadAuto(4, p00, p10, p11, p01, sideUV);
        } else if (k === 4 || k === 7) {
          // Belt -> Roof rail (side cabin windows OR painted A/C pillars & curved fender tops)
          if (segGlassSide) {
            const u0 = clamp01((s0.z - sideGlassZMin) / sideGlassZSpan);
            const u1 = clamp01((s1.z - sideGlassZMin) / sideGlassZSpan);
            if (k === 4) {
              pushQuadUv(1, p00, p10, p11, p01, [u0, 0], [u1, 0], [u1, 1], [u0, 1]);
            } else {
              pushQuadUv(1, p00, p10, p11, p01, [u0, 1], [u1, 1], [u1, 0], [u0, 0]);
            }
          } else {
            pushQuadAuto(0, p00, p10, p11, p01, topUV);
          }
        } else {
          // k === 5 (Left Roof -> Center) or k === 6 (Center -> Right Roof)
          if (segGlassFront) {
            const v0 = clamp01((s0.z - windZ0) / windSpan);
            const v1 = clamp01((s1.z - windZ0) / windSpan);
            const uL = k === 5 ? 0 : 0.5;
            const uR = k === 5 ? 0.5 : 1;
            pushQuadUv(1, p00, p10, p11, p01, [uL, v0], [uL, v1], [uR, v1], [uR, v0]);
          } else if (segGlassRear) {
            const v0 = clamp01(1 - (s0.z - rearGlassZ0) / rearGlassSpan);
            const v1 = clamp01(1 - (s1.z - rearGlassZ0) / rearGlassSpan);
            const uL = k === 5 ? 0 : 0.5;
            const uR = k === 5 ? 0.5 : 1;
            pushQuadUv(1, p00, p10, p11, p01, [uL, v0], [uL, v1], [uR, v1], [uR, v0]);
          } else {
            const matIdx = segTopAccent ? 3 : 0;
            pushQuadAuto(matIdx, p00, p10, p11, p01, topUV);
          }
        }
      }

      // Close real recessed dark inner wheel wells (#07090e) wherever arch cutout lifts above floor
      const hasArchCut = s0.inArch || s1.inArch;
      const inX0 = Math.max(0.28, s0.xBottom - wellInsetX);
      const inX1 = Math.max(0.28, s1.xBottom - wellInsetX);

      if (hasArchCut) {
        const lOut0 = r0[0];
        const lOut1 = r1[0];
        const lInTop0: Vec3Tuple = [-inX0, s0.yArchLip, s0.z];
        const lInTop1: Vec3Tuple = [-inX1, s1.yArchLip, s1.z];
        const lInBot0: Vec3Tuple = [-inX0, s0.yFloor, s0.z];
        const lInBot1: Vec3Tuple = [-inX1, s1.yFloor, s1.z];

        // Left wheel-well arch ceiling (normal pointing DOWN -Y)
        pushQuadAuto(2, lOut0, lInTop0, lInTop1, lOut1, topUV);
        // Left wheel-well dark inner vertical backing wall (normal pointing LEFT -X toward tire)
        pushQuadAuto(2, lInBot0, lInBot1, lInTop1, lInTop0, topUV);

        const rOut0 = r0[12];
        const rOut1 = r1[12];
        const rInTop0: Vec3Tuple = [inX0, s0.yArchLip, s0.z];
        const rInTop1: Vec3Tuple = [inX1, s1.yArchLip, s1.z];
        const rInBot0: Vec3Tuple = [inX0, s0.yFloor, s0.z];
        const rInBot1: Vec3Tuple = [inX1, s1.yFloor, s1.z];

        // Right wheel-well arch ceiling (normal pointing DOWN -Y)
        pushQuadAuto(2, rOut0, rOut1, rInTop1, rInTop0, topUV);
        // Right wheel-well dark inner vertical backing wall (normal pointing RIGHT +X toward tire)
        pushQuadAuto(2, rInBot0, rInTop0, rInTop1, rInBot1, topUV);

        // Underbody center floor pan between recessed inner wheel-well walls (normal DOWN -Y)
        pushQuadAuto(2, rInBot0, rInBot1, lInBot1, lInBot0, topUV);
      } else {
        // Solid flat underbody floor pan between rockers (normal DOWN -Y)
        pushQuadAuto(2, r0[12], r1[12], r1[0], r0[0], topUV);
      }
    }

    // Close FRONT cap (13-vertex chamfered nose, outward normal = -Z) using front Texture
    const fR = rings[0];
    pushQuadAuto(5, fR[0], fR[1], fR[11], fR[12], frontUV);
    pushQuadAuto(5, fR[1], fR[2], fR[10], fR[11], frontUV);
    pushQuadAuto(5, fR[2], fR[3], fR[9], fR[10], frontUV);
    pushQuadAuto(5, fR[3], fR[4], fR[8], fR[9], frontUV);
    pushQuadAuto(5, fR[4], fR[5], fR[7], fR[8], frontUV);
    pushTriUv(5, fR[5], fR[6], fR[7], frontUV(fR[5]), frontUV(fR[6]), frontUV(fR[7]));

    // Close REAR cap (13-vertex chamfered tail, outward normal = +Z) using rear Texture
    const bR = rings[rings.length - 1];
    pushQuadAuto(6, bR[0], bR[12], bR[11], bR[1], rearUV);
    pushQuadAuto(6, bR[1], bR[11], bR[10], bR[2], rearUV);
    pushQuadAuto(6, bR[2], bR[10], bR[9], bR[3], rearUV);
    pushQuadAuto(6, bR[3], bR[9], bR[8], bR[4], rearUV);
    pushQuadAuto(6, bR[4], bR[8], bR[7], bR[5], rearUV);
    pushTriUv(6, bR[5], bR[7], bR[6], rearUV(bR[5]), rearUV(bR[7]), rearUV(bR[6]));
  } else {
    // ===== LEGACY 4-MATERIAL MODE (NPC FLEET COMPATIBILITY) =====
    const rings = stations.map(getLegacyStationRing);
    for (let i = 0; i < stations.length - 1; i++) {
      const s0 = stations[i];
      const s1 = stations[i + 1];
      const r0 = rings[i];
      const r1 = rings[i + 1];

      const segGlassFront = Boolean(s1.isGlassFront);
      const segGlassSide = Boolean(s1.isGlassSide);
      const segGlassRear = Boolean(s1.isGlassRear);
      const segLowerTrim = Boolean(s0.lowerTrim || s1.lowerTrim);
      const segTopAccent = Boolean(s0.topAccent && s1.topAccent);

      for (let k = 0; k < 8; k++) {
        let matIdx = 0;
        if (k === 0 || k === 7) {
          matIdx = segLowerTrim ? 2 : 0;
        } else if (k === 1 || k === 6) {
          matIdx = 0;
        } else if (k === 2 || k === 5) {
          matIdx = segGlassSide ? 1 : 0;
        } else if (k === 3 || k === 4) {
          if (segGlassFront || segGlassRear) {
            matIdx = 1;
          } else if (segTopAccent) {
            matIdx = 3;
          } else {
            matIdx = 0;
          }
        }
        pushQuadAuto(matIdx, r0[k], r1[k], r1[k + 1], r0[k + 1], topUV);
      }
      pushQuadAuto(2, r0[8], r1[8], r1[0], r0[0], topUV);
    }

    const frontRing = rings[0];
    const frontUpperMat = options?.frontCapMatIdx ?? 0;
    pushQuadAuto(2, frontRing[0], frontRing[1], frontRing[7], frontRing[8], topUV);
    pushQuadAuto(frontUpperMat, frontRing[1], frontRing[2], frontRing[6], frontRing[7], topUV);
    pushQuadAuto(0, frontRing[2], frontRing[3], frontRing[5], frontRing[6], topUV);
    pushTriUv(
      0,
      frontRing[3],
      frontRing[4],
      frontRing[5],
      topUV(frontRing[3]),
      topUV(frontRing[4]),
      topUV(frontRing[5])
    );

    const rearRing = rings[rings.length - 1];
    const rearUpperMat = options?.rearCapMatIdx ?? 0;
    pushQuadAuto(2, rearRing[0], rearRing[8], rearRing[7], rearRing[1], topUV);
    pushQuadAuto(rearUpperMat, rearRing[1], rearRing[7], rearRing[6], rearRing[2], topUV);
    pushQuadAuto(0, rearRing[2], rearRing[6], rearRing[5], rearRing[3], topUV);
    pushTriUv(
      0,
      rearRing[3],
      rearRing[5],
      rearRing[4],
      topUV(rearRing[3]),
      topUV(rearRing[5]),
      topUV(rearRing[4])
    );
  }

  // Assemble contiguous typed buffers, material groups & per-triangle material IDs for hybrid normals.
  // When useRegionUvs is enabled (player cars), extract glass bucket (1) into a dedicated child glassGeometry
  // so opaque hull (renderOrder 0) -> interior cockpit (renderOrder 1) -> optical glass (renderOrder 2) sort cleanly!
  const separateGlass = useRegionUvs && posBuckets[1].length > 0;
  let totalVerts = 0;
  for (let m = 0; m < bucketCount; m++) {
    if (separateGlass && m === 1) continue;
    totalVerts += posBuckets[m].length / 3;
  }

  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const triMatIds = new Uint8Array(Math.floor(totalVerts / 3));
  const geometry = new THREE.BufferGeometry();

  let vertCursor = 0;
  let triCursor = 0;
  for (let m = 0; m < bucketCount; m++) {
    if (separateGlass && m === 1) continue;
    const pBucket = posBuckets[m];
    const uBucket = uvBuckets[m];
    const count = pBucket.length / 3;
    if (count === 0) continue;

    positions.set(pBucket, vertCursor * 3);
    uvs.set(uBucket, vertCursor * 2);
    geometry.addGroup(vertCursor, count, m);

    const trisInGroup = Math.floor(count / 3);
    triMatIds.fill(m, triCursor, triCursor + trisInGroup);
    triCursor += trisInGroup;
    vertCursor += count;
  }

  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  computeAutomotiveCreaseNormals(geometry, triMatIds, options?.creaseAngleDeg ?? 36);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  let glassGeometry: THREE.BufferGeometry | undefined;
  if (separateGlass) {
    const gPos = new Float32Array(posBuckets[1]);
    const gUv = new Float32Array(uvBuckets[1]);
    const gTris = Math.floor(gPos.length / 9);
    const gMatIds = new Uint8Array(gTris);
    gMatIds.fill(1);
    glassGeometry = new THREE.BufferGeometry();
    glassGeometry.setAttribute('position', new THREE.BufferAttribute(gPos, 3));
    glassGeometry.setAttribute('uv', new THREE.BufferAttribute(gUv, 2));
    computeAutomotiveCreaseNormals(glassGeometry, gMatIds, 42);
    glassGeometry.computeBoundingBox();
    glassGeometry.computeBoundingSphere();
  }

  const edgesGeometry = new THREE.EdgesGeometry(geometry, options?.edgeThresholdDeg ?? 38);
  return { geometry, glassGeometry, edgesGeometry, materials: matArray };
}

// ==================== SCULPTED AERODYNAMIC SUB-PARTS (ZERO BoxGeometry) ====================

function createExtrudedProfileYZ(
  res: BuildResources,
  pointsZY: ReadonlyArray<readonly [number, number]>,
  width: number,
  bevelSize = 0.015,
  bevelThickness = 0.015
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pointsZY[0][0], pointsZY[0][1]);
  for (let i = 1; i < pointsZY.length; i++) {
    shape.lineTo(pointsZY[i][0], pointsZY[i][1]);
  }
  shape.closePath();

  const depth = Math.max(0.01, width - bevelThickness * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevelSize > 0.001,
    bevelSize,
    bevelThickness,
    bevelSegments: 1,
    curveSegments: 4,
  });
  geo.rotateY(-Math.PI * 0.5);
  geo.translate(depth * 0.5, 0, 0);
  geo.computeVertexNormals();
  return trackGeo(res, geo);
}

function createExtrudedPanelXY(
  res: BuildResources,
  pointsXY: ReadonlyArray<readonly [number, number]>,
  thickness: number,
  bevel = 0.008
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pointsXY[0][0], pointsXY[0][1]);
  for (let i = 1; i < pointsXY.length; i++) {
    shape.lineTo(pointsXY[i][0], pointsXY[i][1]);
  }
  shape.closePath();

  const depth = Math.max(0.008, thickness - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0.001,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return trackGeo(res, geo);
}

function addChamferedPlateXY(
  res: BuildResources,
  parent: THREE.Object3D,
  wTop: number,
  wBot: number,
  h: number,
  thickness: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  rotX = 0,
  rotY = 0
): THREE.Mesh {
  const ht = wTop * 0.5;
  const hb = wBot * 0.5;
  const hh = h * 0.5;
  const geo = createExtrudedPanelXY(
    res,
    [
      [-hb, -hh],
      [hb, -hh],
      [ht, hh],
      [-ht, hh],
    ],
    thickness,
    Math.min(0.008, h * 0.12, thickness * 0.25)
  );
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  if (rotX !== 0) mesh.rotation.x = rotX;
  if (rotY !== 0) mesh.rotation.y = rotY;
  parent.add(mesh);
  return mesh;
}

/**
 * Slim 3D dark recessed bezel frame outlining a front grille or rear taillight housing
 * WITHOUT covering the painted center texture or license plate!
 */
function addRecessedFrameXY(
  res: BuildResources,
  parent: THREE.Object3D,
  outerW: number,
  outerH: number,
  border: number,
  depth: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number
): void {
  const hw = outerW * 0.5;
  const hh = outerH * 0.5;
  const iw = Math.max(0.02, hw - border);
  const ih = Math.max(0.02, hh - border);

  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  const hole = new THREE.Path();
  hole.moveTo(-iw, -ih);
  hole.lineTo(-iw, ih);
  hole.lineTo(iw, ih);
  hole.lineTo(iw, -ih);
  hole.closePath();
  shape.holes.push(hole);

  const geo = trackGeo(
    res,
    new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelSize: 0.005,
      bevelThickness: 0.005,
      bevelSegments: 1,
    })
  );
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
}

function addSculptedGtWing(
  res: BuildResources,
  parent: THREE.Object3D,
  opts: {
    width: number;
    y: number;
    z: number;
    chord: number;
    deckY: number;
    pylonX: number;
    wingMat: THREE.Material;
    strutMat: THREE.Material;
    accentMat?: THREE.Material;
    edgeMat?: THREE.LineBasicMaterial;
    tiltRad?: number;
  }
): void {
  const c = opts.chord;
  const bladeGeo = createExtrudedProfileYZ(
    res,
    [
      [-c * 0.52, -0.014],
      [-c * 0.22, 0.024],
      [c * 0.35, 0.018],
      [c * 0.52, -0.008],
      [c * 0.1, -0.022],
    ],
    opts.width,
    0.006,
    0.008
  );
  const blade = new THREE.Mesh(bladeGeo, opts.wingMat);
  blade.position.set(0, opts.y, opts.z);
  if (opts.tiltRad) blade.rotation.x = opts.tiltRad;
  parent.add(blade);
  if (opts.edgeMat) {
    const eGeo = trackGeo(res, new THREE.EdgesGeometry(bladeGeo, 34));
    const lines = new THREE.LineSegments(eGeo, opts.edgeMat);
    lines.position.copy(blade.position);
    lines.rotation.copy(blade.rotation);
    parent.add(lines);
  }

  const epGeo = createExtrudedProfileYZ(
    res,
    [
      [-c * 0.58, -0.08],
      [-c * 0.35, 0.065],
      [c * 0.58, 0.085],
      [c * 0.50, -0.09],
    ],
    0.036,
    0.004,
    0.005
  );
  for (const side of [-1, 1]) {
    const ep = new THREE.Mesh(epGeo, opts.accentMat ?? opts.wingMat);
    ep.position.set(side * (opts.width * 0.5 + 0.01), opts.y, opts.z);
    parent.add(ep);
  }

  const pylonH = Math.max(0.08, opts.y - opts.deckY);
  const pylonGeo = createExtrudedProfileYZ(
    res,
    [
      [-0.08, 0],
      [-0.02, pylonH],
      [0.08, pylonH],
      [0.05, 0],
    ],
    0.042,
    0.004,
    0.004
  );
  for (const side of [-1, 1]) {
    const p = new THREE.Mesh(pylonGeo, opts.strutMat);
    p.position.set(side * opts.pylonX, opts.deckY - 0.02, opts.z - 0.02);
    parent.add(p);
  }
}

/**
 * 3D Molded Fender Arch Trim / Widebody Flares hugging each semicircular wheel-arch cutout cleanly.
 */
function addSculptedFenderFlares(
  res: BuildResources,
  parent: THREE.Object3D,
  mat: THREE.Material,
  edgeMat: THREE.LineBasicMaterial | null,
  specs: {
    frontZ: number;
    rearZ: number;
    frontX: number;
    rearX: number;
    frontRadius: number;
    rearRadius: number;
    flareThickness: number;
    archBand?: number;
  }
): void {
  const band = specs.archBand ?? 0.075;
  const buildArch = (r: number, thick: number): THREE.BufferGeometry => {
    const innerR = r + 0.052;
    const outerR = innerR + band;
    const pts: Array<[number, number]> = [];
    const segs = 10;
    for (let i = 0; i <= segs; i++) {
      const a = Math.PI - (i / segs) * Math.PI;
      pts.push([Math.cos(a) * outerR, Math.sin(a) * outerR]);
    }
    for (let i = segs; i >= 0; i--) {
      const a = Math.PI - (i / segs) * Math.PI;
      pts.push([Math.cos(a) * innerR, Math.sin(a) * innerR]);
    }
    return createExtrudedProfileYZ(res, pts, thick, 0.008, 0.009);
  };

  const frontGeo = buildArch(specs.frontRadius, specs.flareThickness);
  const rearGeo = buildArch(specs.rearRadius, specs.flareThickness + 0.014);
  const frontEdge = edgeMat ? trackGeo(res, new THREE.EdgesGeometry(frontGeo, 36)) : null;
  const rearEdge = edgeMat ? trackGeo(res, new THREE.EdgesGeometry(rearGeo, 36)) : null;

  const placements: Array<[THREE.BufferGeometry, THREE.EdgesGeometry | null, number, number, number]> = [
    [frontGeo, frontEdge, -specs.frontX, specs.frontRadius * 0.94, specs.frontZ],
    [frontGeo, frontEdge, specs.frontX, specs.frontRadius * 0.94, specs.frontZ],
    [rearGeo, rearEdge, -specs.rearX, specs.rearRadius * 0.94, specs.rearZ],
    [rearGeo, rearEdge, specs.rearX, specs.rearRadius * 0.94, specs.rearZ],
  ];

  for (let i = 0; i < placements.length; i++) {
    const [g, eg, x, y, z] = placements[i];
    const m = new THREE.Mesh(g, mat);
    m.position.set(x, y, z);
    parent.add(m);
    if (eg && edgeMat) {
      const ls = new THREE.LineSegments(eg, edgeMat);
      ls.position.set(x, y, z);
      parent.add(ls);
    }
  }
}

function addSculptedMirrors(
  res: BuildResources,
  parent: THREE.Object3D,
  housingMat: THREE.Material,
  stalkMat: THREE.Material,
  x: number,
  y: number,
  z: number
): void {
  const podGeo = createExtrudedProfileYZ(
    res,
    [
      [-0.08, -0.02],
      [-0.03, 0.045],
      [0.075, 0.04],
      [0.065, -0.035],
    ],
    0.14,
    0.01,
    0.01
  );
  const stalkGeo = trackGeo(res, new THREE.CylinderGeometry(0.018, 0.022, 0.11, 6));
  for (const side of [-1, 1]) {
    const stalk = new THREE.Mesh(stalkGeo, stalkMat);
    stalk.position.set(side * (x - 0.04), y - 0.02, z);
    stalk.rotation.z = side * -0.58;
    parent.add(stalk);

    const pod = new THREE.Mesh(podGeo, housingMat);
    pod.position.set(side * (x + 0.05), y + 0.015, z + 0.015);
    parent.add(pod);
  }
}

/**
 * Real 3D chamfered cylindrical stainless steel exhaust tips with recessed dark inner bore (ZERO floating torus rings).
 */
function addSculptedExhausts(
  res: BuildResources,
  parent: THREE.Object3D,
  anchors: readonly BuiltCarAnchor[],
  stainlessMat: THREE.Material,
  darkMat: THREE.Material,
  radius = 0.056,
  pipeLen = 0.16
): void {
  // Lathe profile around Y (then rotated so +Z points cleanly rearward out of diffuser cutout)
  const rOut = radius;
  const rIn = radius * 0.78;
  const pts = [
    new THREE.Vector2(rOut * 1.03, -pipeLen),
    new THREE.Vector2(rOut, -0.014),
    new THREE.Vector2(rOut * 0.94, 0.0), // Crisp chamfered outer lip
    new THREE.Vector2(rIn, -0.004),      // Chamfered inner lip
    new THREE.Vector2(rIn, -pipeLen * 0.55), // Deep internal exhaust throat
  ];
  const tipGeo = trackGeo(res, new THREE.LatheGeometry(pts, 14));
  tipGeo.rotateX(Math.PI * 0.5);
  tipGeo.computeVertexNormals();

  const boreCapGeo = trackGeo(res, new THREE.CircleGeometry(rIn * 0.98, 12));

  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    const tip = new THREE.Mesh(tipGeo, stainlessMat);
    tip.position.set(a.x, a.y, a.z);
    const bore = new THREE.Mesh(boreCapGeo, darkMat);
    bore.position.set(a.x, a.y, a.z - pipeLen * 0.48);
    parent.add(tip, bore);
  }
}

/**
 * Integrated 3D matte rear diffuser / lower valence cutout firmly coupled to the lower rear bumper
 * so exhaust tips nest cleanly inside a recessed mechanical housing on every vehicle.
 */
function addRearDiffuserCutout(
  res: BuildResources,
  parent: THREE.Object3D,
  opts: {
    width: number;
    height: number;
    y: number;
    z: number;
    finXs: readonly number[];
    housingMat: THREE.Material;
    finMat: THREE.Material;
    accentMat?: THREE.Material;
  }
): void {
  const h = opts.height;
  const housingGeo = createExtrudedProfileYZ(
    res,
    [
      [-0.22, -0.01],
      [0.10, 0.0],
      [0.12, h],
      [-0.22, h],
    ],
    opts.width,
    0.006,
    0.006
  );
  const housing = new THREE.Mesh(housingGeo, opts.housingMat);
  housing.position.set(0, opts.y, opts.z - 0.11);
  parent.add(housing);

  if (opts.accentMat) {
    addChamferedPlateXY(
      res,
      parent,
      opts.width - 0.02,
      opts.width - 0.04,
      0.015,
      0.022,
      opts.accentMat,
      0,
      opts.y + h + 0.004,
      opts.z + 0.008
    );
  }

  if (opts.finXs.length > 0) {
    const finGeo = createExtrudedProfileYZ(
      res,
      [
        [-0.14, -0.012],
        [0.12, 0.0],
        [0.12, h * 0.94],
        [-0.14, h * 0.88],
      ],
      0.024,
      0.003,
      0.003
    );
    for (let i = 0; i < opts.finXs.length; i++) {
      const fin = new THREE.Mesh(finGeo, opts.finMat);
      fin.position.set(opts.finXs[i], opts.y + 0.004, opts.z - 0.095);
      parent.add(fin);
    }
  }
}

/**
 * Continuous curved wrap-around chrome blade bumper + 2 integrated chassis mounting brackets (Champs-53).
 */
function addCurvedChromeBumper(
  res: BuildResources,
  parent: THREE.Object3D,
  chromeMat: THREE.Material,
  bracketMat: THREE.Material,
  opts: {
    zCenter: number;
    y: number;
    halfWidth: number;
    wrapDepth: number;
    isFront: boolean;
    bracketXs: readonly [number, number];
    chassisZ: number;
  }
): void {
  const dir = opts.isFront ? -1 : 1; // Outward apex direction (-Z front, +Z rear)
  const segs = 14;
  const hHalf = 0.044;
  const thick = 0.036;

  // Cross-section profile points around the curved blade (4-point rounded vertical bevel)
  const prof: Array<[number, number]> = [
    [0, -hHalf],
    [thick, -hHalf * 0.72],
    [thick, hHalf * 0.72],
    [0, hHalf],
    [-thick * 0.45, hHalf * 0.78],
    [-thick * 0.45, -hHalf * 0.78],
  ];
  const pLen = prof.length;
  const positions: number[] = [];

  const evalArc = (u: number): { x: number; z: number; nx: number; nz: number } => {
    const s = u * 2 - 1; // -1..+1
    const x = s * opts.halfWidth;
    // Smooth wrap-around curve tucking neatly toward the fenders at |s| -> 1
    const curveBack = Math.pow(Math.abs(s), 2.3) * opts.wrapDepth;
    const z = opts.zCenter - dir * curveBack;
    // Outward normal in XZ plane
    const dzds = -dir * 2.3 * Math.sign(s) * Math.pow(Math.abs(s), 1.3) * opts.wrapDepth;
    const dxds = opts.halfWidth;
    let nx = -dir * dzds;
    let nz = dir * dxds;
    const len = Math.hypot(nx, nz) || 1;
    nx /= len;
    nz /= len;
    return { x, z, nx, nz };
  };

  const rings: Array<Array<[number, number, number]>> = [];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const a = evalArc(u);
    const ring: Array<[number, number, number]> = [];
    for (let p = 0; p < pLen; p++) {
      const [outD, dy] = prof[p];
      ring.push([a.x + a.nx * outD, opts.y + dy, a.z + a.nz * outD]);
    }
    rings.push(ring);
  }

  const pushTri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };

  for (let i = 0; i < segs; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    for (let p = 0; p < pLen; p++) {
      const pn = (p + 1) % pLen;
      if (opts.isFront) {
        pushTri(r0[p], r1[p], r1[pn]);
        pushTri(r0[p], r1[pn], r0[pn]);
      } else {
        pushTri(r0[p], r1[pn], r1[p]);
        pushTri(r0[p], r0[pn], r1[pn]);
      }
    }
  }

  // Cap both curved ends cleanly
  for (const endIdx of [0, segs]) {
    const r = rings[endIdx];
    const flip = (endIdx === 0) !== opts.isFront;
    for (let p = 1; p < pLen - 1; p++) {
      if (flip) {
        pushTri(r[0], r[p + 1], r[p]);
      } else {
        pushTri(r[0], r[p], r[p + 1]);
      }
    }
  }

  const bladeGeo = trackGeo(res, new THREE.BufferGeometry());
  bladeGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  bladeGeo.computeVertexNormals();
  parent.add(new THREE.Mesh(bladeGeo, chromeMat));

  // 2 integrated chassis mounting brackets connecting curved bumper firmly into lower nose/tail
  const spanZ = Math.abs(opts.zCenter - opts.chassisZ) + 0.06;
  const brGeo = createExtrudedProfileYZ(
    res,
    [
      [-spanZ * 0.5, -0.02],
      [spanZ * 0.5, -0.02],
      [spanZ * 0.5, 0.02],
      [-spanZ * 0.5, 0.02],
    ],
    0.044,
    0.004,
    0.004
  );
  const midZ = (opts.zCenter + opts.chassisZ) * 0.5;
  for (let i = 0; i < opts.bracketXs.length; i++) {
    const br = new THREE.Mesh(brGeo, bracketMat);
    br.position.set(opts.bracketXs[i], opts.y, midZ);
    parent.add(br);
  }
}

// ==================== LOW-POLY PARALLAX COCKPIT (< 90 TRIANGLES, SHARED MATERIALS) ====================

interface SharedInteriorMaterialSet {
  tubMat: THREE.MeshStandardMaterial;
  seatMat: THREE.MeshStandardMaterial;
  dashMat: THREE.MeshStandardMaterial;
  gaugeCyanMat: THREE.MeshStandardMaterial;
  gaugeAmberMat: THREE.MeshStandardMaterial;
  cageMat: THREE.MeshStandardMaterial;
}

let sharedInteriorMats: SharedInteriorMaterialSet | null = null;

function getSharedInteriorMaterials(): SharedInteriorMaterialSet {
  if (sharedInteriorMats) return sharedInteriorMats;
  sharedInteriorMats = {
    tubMat: new THREE.MeshStandardMaterial({
      color: 0x0c0f14,
      roughness: 0.95,
      metalness: 0.04,
      envMapIntensity: 0.1,
      side: THREE.DoubleSide,
      depthWrite: true,
      fog: false,
    }),
    seatMat: new THREE.MeshStandardMaterial({
      color: 0x181e28,
      roughness: 0.88,
      metalness: 0.06,
      envMapIntensity: 0.18,
      side: THREE.DoubleSide,
      depthWrite: true,
      fog: false,
    }),
    dashMat: new THREE.MeshStandardMaterial({
      color: 0x11151e,
      roughness: 0.90,
      metalness: 0.08,
      envMapIntensity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: true,
      fog: false,
    }),
    gaugeCyanMat: new THREE.MeshStandardMaterial({
      color: 0x00e5ff,
      emissive: 0x00e5ff,
      emissiveIntensity: 1.4,
      roughness: 0.25,
      metalness: 0.1,
      side: THREE.DoubleSide,
      depthWrite: true,
      fog: false,
    }),
    gaugeAmberMat: new THREE.MeshStandardMaterial({
      color: 0xff8800,
      emissive: 0xff8800,
      emissiveIntensity: 1.4,
      roughness: 0.25,
      metalness: 0.1,
      side: THREE.DoubleSide,
      depthWrite: true,
      fog: false,
    }),
    cageMat: new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.34,
      metalness: 0.72,
      envMapIntensity: 0.8,
      side: THREE.DoubleSide,
      depthWrite: true,
      fog: false,
    }),
  };
  return sharedInteriorMats;
}

/**
 * Builds an ultra-lightweight (< 90 triangles total!) parallax 3D cabin interior rendered at `renderOrder = 1`
 * strictly behind the separated optical glass (`renderOrder = 2`):
 * - Opaque matte black interior tub (#0c0f14, roughness 0.95) sealing 100% of floor/asphalt leaks (10 tris)
 * - Center console tunnel (6 tris) + sculpted dashboard (8 tris) + glowing gauge strip (2 tris)
 * - 2 stylized sport bucket seats with headrests (24 tris) + tilted steering wheel (14 tris) + rearview mirror (4 tris)
 * - Selective rear roll cage tubes visible through rear window on torino, champs & shadow (+18 tris = 86 tris max!)
 */
function buildCabinInterior(
  res: BuildResources,
  parent: THREE.Object3D,
  stations: readonly HullStation[],
  opts: {
    gaugeColor: 'cyan' | 'amber';
    hasRollCage?: boolean;
  }
): void {
  // Derive snug interior envelope straight from this car's greenhouse stations
  let windBaseZ = -0.8;
  let windTopZ = -0.2;
  let rearTopZ = 0.7;
  let rearBaseZ = 1.4;
  let yFloor = 0.28;
  let yBelt = 0.78;
  let yRoof = 1.18;
  let halfW = 0.74;

  for (let i = 1; i < stations.length; i++) {
    const prev = stations[i - 1];
    const curr = stations[i];
    if (curr.isGlassFront) {
      windBaseZ = prev.z;
      windTopZ = curr.z;
      yFloor = Math.max(prev.yBottom, curr.yBottom) + 0.06;
      yBelt = curr.yBelt;
      yRoof = curr.yRoof;
      halfW = Math.min(prev.xBelt, curr.xBelt) * 0.80;
    }
    if (curr.isGlassSide) {
      rearTopZ = Math.max(rearTopZ, curr.z);
      yRoof = Math.max(yRoof, curr.yRoof);
    }
    if (curr.isGlassRear) {
      rearTopZ = prev.z;
      rearBaseZ = curr.z;
    }
  }

  const mats = getSharedInteriorMaterials();
  const group = new THREE.Group();
  group.renderOrder = 1;

  const pushQuad = (
    buf: number[],
    a: Vec3Tuple,
    b: Vec3Tuple,
    c: Vec3Tuple,
    d: Vec3Tuple
  ) => {
    buf.push(
      a[0], a[1], a[2],
      b[0], b[1], b[2],
      c[0], c[1], c[2],
      a[0], a[1], a[2],
      c[0], c[1], c[2],
      d[0], d[1], d[2]
    );
  };

  const makeMeshFromPos = (posArr: number[], mat: THREE.Material) => {
    const geo = trackGeo(res, new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 1;
    group.add(mesh);
  };

  // 1. Opaque Matte Black Interior Tub (10 tris — seals floor, front firewall, rear bulkhead & side sills)
  const tubPos: number[] = [];
  const zF = windBaseZ + 0.04;
  const zB = rearBaseZ - 0.06;
  const ySill = yBelt - 0.03;
  // Floor pan (2 tris)
  pushQuad(tubPos, [-halfW, yFloor, zF], [halfW, yFloor, zF], [halfW, yFloor, zB], [-halfW, yFloor, zB]);
  // Front firewall (2 tris)
  pushQuad(tubPos, [-halfW, yFloor, zF], [-halfW, ySill, zF], [halfW, ySill, zF], [halfW, yFloor, zF]);
  // Rear bulkhead (2 tris)
  pushQuad(tubPos, [halfW, yFloor, zB], [halfW, ySill, zB], [-halfW, ySill, zB], [-halfW, yFloor, zB]);
  // Left & right inner door sills (4 tris)
  pushQuad(tubPos, [-halfW, yFloor, zB], [-halfW, ySill, zB], [-halfW, ySill, zF], [-halfW, yFloor, zF]);
  pushQuad(tubPos, [halfW, yFloor, zF], [halfW, ySill, zF], [halfW, ySill, zB], [halfW, yFloor, zB]);
  makeMeshFromPos(tubPos, mats.tubMat);

  // 2. Sculpted Dashboard + Center Console + Steering Wheel + Mirror (32 tris)
  const dashPos: number[] = [];
  const dashZ0 = zF + 0.02;
  const dashZ1 = windTopZ + 0.10;
  const dashYTop = yBelt - 0.015;
  const dashYBot = yFloor + 0.24;
  const dw = halfW * 0.94;
  // Dash top deck (2 tris)
  pushQuad(dashPos, [-dw, dashYTop, dashZ0], [dw, dashYTop, dashZ0], [dw, dashYTop - 0.02, dashZ1], [-dw, dashYTop - 0.02, dashZ1]);
  // Dash driver-facing fascia (2 tris)
  pushQuad(dashPos, [-dw, dashYTop - 0.02, dashZ1], [dw, dashYTop - 0.02, dashZ1], [dw, dashYBot, dashZ1 - 0.05], [-dw, dashYBot, dashZ1 - 0.05]);
  // Driver gauge binnacle hood (4 tris: top + left + right -> wait, 2 faces = 4 tris)
  const gx0 = -halfW * 0.68;
  const gx1 = -halfW * 0.14;
  pushQuad(dashPos, [gx0, dashYTop + 0.055, dashZ0 + 0.06], [gx1, dashYTop + 0.055, dashZ0 + 0.06], [gx1, dashYTop + 0.05, dashZ1 + 0.01], [gx0, dashYTop + 0.05, dashZ1 + 0.01]);
  pushQuad(dashPos, [gx0, dashYTop, dashZ1], [gx0, dashYTop + 0.05, dashZ1 + 0.01], [gx1, dashYTop + 0.05, dashZ1 + 0.01], [gx1, dashYTop, dashZ1]);

  // Center console tunnel (6 tris: top + left + right)
  const cw = 0.11;
  const cTopY = yFloor + 0.23;
  const cZ0 = dashZ1 - 0.02;
  const cZ1 = rearTopZ + 0.06;
  pushQuad(dashPos, [-cw, cTopY, cZ0], [cw, cTopY, cZ0], [cw, cTopY - 0.02, cZ1], [-cw, cTopY - 0.02, cZ1]);
  pushQuad(dashPos, [-cw, yFloor, cZ0], [-cw, cTopY, cZ0], [-cw, cTopY - 0.02, cZ1], [-cw, yFloor, cZ1]);
  pushQuad(dashPos, [cw, yFloor, cZ1], [cw, cTopY - 0.02, cZ1], [cw, cTopY, cZ0], [cw, yFloor, cZ0]);

  // Tilted 6-sided hexagonal sport steering wheel rim + center spoke (14 tris)
  const swX = -halfW * 0.42;
  const swY = dashYTop - 0.015;
  const swZ = dashZ1 + 0.14;
  const swTilt = 0.42; // Tilted toward driver
  const cosT = Math.cos(swTilt);
  const sinT = Math.sin(swTilt);
  const rOut = 0.135;
  const rIn = 0.102;
  const swPt = (ang: number, r: number): Vec3Tuple => {
    const lx = Math.cos(ang) * r;
    const ly = Math.sin(ang) * r;
    return [swX + lx, swY + ly * cosT, swZ - ly * sinT];
  };
  for (let s = 0; s < 6; s++) {
    const a0 = (s / 6) * Math.PI * 2;
    const a1 = ((s + 1) / 6) * Math.PI * 2;
    pushQuad(dashPos, swPt(a0, rOut), swPt(a1, rOut), swPt(a1, rIn), swPt(a0, rIn));
  }
  // Horizontal steering spoke bar (2 tris)
  pushQuad(dashPos, swPt(Math.PI, rIn), swPt(0, rIn), swPt(0.18, rIn * 0.35), swPt(Math.PI - 0.18, rIn * 0.35));

  // Interior rearview mirror mounted near top center of windshield (4 tris)
  const mirY = yRoof - 0.085;
  const mirZ = windTopZ + 0.05;
  pushQuad(dashPos, [-0.10, mirY - 0.022, mirZ], [0.10, mirY - 0.022, mirZ], [0.10, mirY + 0.022, mirZ], [-0.10, mirY + 0.022, mirZ]);
  pushQuad(dashPos, [-0.10, mirY + 0.022, mirZ], [0.10, mirY + 0.022, mirZ], [0.09, mirY + 0.022, mirZ - 0.03], [-0.09, mirY + 0.022, mirZ - 0.03]);
  makeMeshFromPos(dashPos, mats.dashMat);

  // 3. Minimal Backlit Instrument Gauge Strip (2 tris)
  const gaugePos: number[] = [];
  const gy0 = dashYTop - 0.008;
  const gy1 = dashYTop + 0.038;
  const gz = dashZ1 + 0.004;
  pushQuad(gaugePos, [gx0 + 0.03, gy0, gz], [gx1 - 0.03, gy0, gz], [gx1 - 0.03, gy1, gz - 0.015], [gx0 + 0.03, gy1, gz - 0.015]);
  makeMeshFromPos(gaugePos, opts.gaugeColor === 'cyan' ? mats.gaugeCyanMat : mats.gaugeAmberMat);

  // 4. Two Stylized Sport Bucket Seats with Angled Backrests & Headrests (24 tris total: 12 per seat)
  const seatPos: number[] = [];
  const seatZBase = windTopZ + (rearTopZ - windTopZ) * 0.56;
  const seatBackTopY = Math.min(yRoof - 0.11, yBelt + (yRoof - yBelt) * 0.72);
  const headTopY = Math.min(yRoof - 0.055, seatBackTopY + 0.11);
  const seatW = Math.min(0.22, halfW * 0.34);
  for (const side of [-1, 1]) {
    const sx = side * halfW * 0.45;
    const xL = sx - seatW;
    const xR = sx + seatW;
    const hL = sx - seatW * 0.54;
    const hR = sx + seatW * 0.54;
    const zCushF = seatZBase - 0.28;
    const zBackB = seatZBase + 0.06;
    const zBackT = seatZBase + 0.19;
    const yCush = yFloor + 0.14;

    // Seat cushion top (2 tris)
    pushQuad(seatPos, [xL, yCush, zCushF], [xR, yCush, zCushF], [xR, yCush - 0.02, zBackB], [xL, yCush - 0.02, zBackB]);
    // Backrest front face (2 tris)
    pushQuad(seatPos, [xL, yCush, zBackB], [xR, yCush, zBackB], [xR * 0.96 + sx * 0.04, seatBackTopY, zBackT], [xL * 0.96 + sx * 0.04, seatBackTopY, zBackT]);
    // Backrest rear face (2 tris — visible through rear window!)
    pushQuad(seatPos, [xR, yCush, zBackB + 0.06], [xL, yCush, zBackB + 0.06], [xL * 0.96 + sx * 0.04, seatBackTopY, zBackT + 0.05], [xR * 0.96 + sx * 0.04, seatBackTopY, zBackT + 0.05]);
    // Side bolsters (left + right = 4 tris)
    pushQuad(seatPos, [xL, yCush, zBackB + 0.06], [xL, yCush, zBackB], [xL * 0.96 + sx * 0.04, seatBackTopY, zBackT], [xL * 0.96 + sx * 0.04, seatBackTopY, zBackT + 0.05]);
    pushQuad(seatPos, [xR, yCush, zBackB], [xR, yCush, zBackB + 0.06], [xR * 0.96 + sx * 0.04, seatBackTopY, zBackT + 0.05], [xR * 0.96 + sx * 0.04, seatBackTopY, zBackT]);
    // Headrest front+back wedge (2 tris front/top silhouette — crisp through glass)
    pushQuad(seatPos, [hL, seatBackTopY, zBackT + 0.01], [hR, seatBackTopY, zBackT + 0.01], [hR, headTopY, zBackT + 0.04], [hL, headTopY, zBackT + 0.04]);
  }
  makeMeshFromPos(seatPos, mats.seatMat);

  // 5. Selective Rear Roll Cage visible through rear window (torino, champs, shadow: 18 tris = 3 triangular-prism bars)
  if (opts.hasRollCage) {
    const cagePos: number[] = [];
    const addTriTube = (p0: Vec3Tuple, p1: Vec3Tuple, r = 0.022) => {
      const dx = p1[0] - p0[0];
      const dy = p1[1] - p0[1];
      const dz = p1[2] - p0[2];
      const len = Math.hypot(dx, dy, dz) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const uz = dz / len;
      // Pick non-parallel up axis
      const refX = Math.abs(uy) > 0.9 ? 1 : 0;
      const refY = Math.abs(uy) > 0.9 ? 0 : 1;
      let bx = uy * 0 - uz * refY;
      let by = uz * refX - ux * 0;
      let bz = ux * refY - uy * refX;
      const bl = Math.hypot(bx, by, bz) || 1;
      bx /= bl; by /= bl; bz /= bl;
      const cx = uy * bz - uz * by;
      const cy = uz * bx - ux * bz;
      const cz = ux * by - uy * bx;

      const ring0: Vec3Tuple[] = [];
      const ring1: Vec3Tuple[] = [];
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2;
        const ca = Math.cos(a) * r;
        const sa = Math.sin(a) * r;
        const ox = bx * ca + cx * sa;
        const oy = by * ca + cy * sa;
        const oz = bz * ca + cz * sa;
        ring0.push([p0[0] + ox, p0[1] + oy, p0[2] + oz]);
        ring1.push([p1[0] + ox, p1[1] + oy, p1[2] + oz]);
      }
      for (let k = 0; k < 3; k++) {
        const kn = (k + 1) % 3;
        pushQuad(cagePos, ring0[k], ring1[k], ring1[kn], ring0[kn]);
      }
    };

    const hoopW = halfW * 0.66;
    const hoopY = yRoof - 0.095;
    const hoopZ = rearTopZ - 0.06;
    const rearFootZ = Math.min(zB - 0.04, rearTopZ + (rearBaseZ - rearTopZ) * 0.68);
    // Top horizontal hoop bar (6 tris)
    addTriTube([-hoopW, hoopY, hoopZ], [hoopW, hoopY, hoopZ], 0.022);
    // Diagonal X-brace + left/right rear kicker bars (2 bars = 12 tris -> 18 tris total!)
    addTriTube([-hoopW * 0.88, hoopY, hoopZ], [hoopW * 0.72, yFloor + 0.16, rearFootZ], 0.020);
    addTriTube([hoopW * 0.88, hoopY, hoopZ], [-hoopW * 0.72, yFloor + 0.16, rearFootZ], 0.020);
    makeMeshFromPos(cagePos, mats.cageMat);
  }

  parent.add(group);
}

// ==================== 3D DEEP-DISH CONCAVE WHEELS WITH ROTORS & CALIPERS ====================

interface WheelBuildSpec {
  frontHalfTrack: number;
  rearHalfTrack: number;
  frontAxleZ: number;
  rearAxleZ: number;
  frontRadius: number;
  rearRadius: number;
  frontWidth: number;
  rearWidth: number;
  rimColor: number;
  spokeColor?: number;
  spokeCount: number; // 0 = vintage chrome moon hubcap dome, 5 or 6 = 3D concave spokes
  dishDepth: number;  // 3D concavity recess depth in meters (0.035..0.075)
  caliperColor: number;
  wheelFaceTex: THREE.CanvasTexture;
  tireTreadTex: THREE.CanvasTexture;
  hasVintageDome?: boolean;
}

function createSculptedTireGeometry(
  res: BuildResources,
  radius: number,
  width: number
): THREE.BufferGeometry {
  const hw = width * 0.5;
  const shoulderW = hw * 0.84;
  const innerR = radius * 0.64;
  const midR = radius * 0.94;
  const pts = [
    new THREE.Vector2(innerR, -hw),
    new THREE.Vector2(midR, -hw),
    new THREE.Vector2(radius, -shoulderW),
    new THREE.Vector2(radius, shoulderW),
    new THREE.Vector2(midR, hw),
    new THREE.Vector2(innerR, hw),
  ];
  const geo = new THREE.LatheGeometry(pts, 18);
  geo.rotateZ(Math.PI * 0.5);
  geo.computeVertexNormals();
  return trackGeo(res, geo);
}

function buildFourSculptedWheels(
  res: BuildResources,
  wheelsGroup: THREE.Group,
  spec: WheelBuildSpec,
  frontSteerPivots: THREE.Group[],
  wheelSpinPivots: THREE.Group[]
): void {
  // Vulcanized charcoal matte rubber tires contrasted strongly against crisp metallic alloy rims
  const tireMat = makeStandardMat(res, {
    color: 0x1a1e24,
    map: spec.tireTreadTex,
    roughness: 0.82,
    metalness: 0.04,
    envMapIntensity: 0.24,
  });
  const rimLipMat = makeStandardMat(res, {
    color: spec.rimColor,
    roughness: 0.18,
    metalness: 0.85,
    envMapIntensity: 1.35,
  });
  const spokeMat = makeStandardMat(res, {
    color: spec.spokeColor ?? spec.rimColor,
    roughness: 0.18,
    metalness: 0.85,
    envMapIntensity: 1.25,
  });
  const wheelFaceMat = makeStandardMat(res, {
    color: 0xffffff,
    map: spec.wheelFaceTex,
    roughness: 0.34,
    metalness: 0.42,
    envMapIntensity: 0.75,
  });
  const hubDarkMat = makeStandardMat(res, {
    color: 0x090c12,
    roughness: 0.78,
    metalness: 0.16,
    envMapIntensity: 0.22,
  });
  const rotorMat = makeStandardMat(res, {
    color: 0x8b99ab,
    roughness: 0.36,
    metalness: 0.78,
    envMapIntensity: 0.85,
  });
  const caliperMat = makeStandardMat(res, {
    color: spec.caliperColor,
    roughness: 0.32,
    metalness: 0.35,
    envMapIntensity: 0.75,
  });

  const frontTireGeo = createSculptedTireGeometry(res, spec.frontRadius, spec.frontWidth);
  const rearTireGeo = createSculptedTireGeometry(res, spec.rearRadius, spec.rearWidth);

  const buildWheelGeoSet = (r: number, w: number) => {
    const barrel = trackGeo(res, new THREE.CylinderGeometry(r * 0.65, r * 0.65, w * 0.86, 16, 1, true));
    barrel.rotateZ(Math.PI * 0.5);

    // Outer stepped metallic lip (deep-dish rim flange)
    const lip = trackGeo(res, new THREE.TorusGeometry(r * 0.645, r * 0.056, 8, 20));
    lip.rotateY(Math.PI * 0.5);

    const innerLip = trackGeo(res, new THREE.TorusGeometry(r * 0.59, r * 0.032, 6, 18));
    innerLip.rotateY(Math.PI * 0.5);

    // Recessed backing face disc with detailed painted texture
    const faceDisc = trackGeo(res, new THREE.CircleGeometry(r * 0.63, 20));

    // Recessed center hub boss
    const centerHub = trackGeo(res, new THREE.CylinderGeometry(r * 0.16, r * 0.19, 0.045, 10));
    centerHub.rotateZ(Math.PI * 0.5);

    // 3D sculpted spoke bar (angled inward toward recessed hub for true concavity!)
    const spokeLen = r * 0.48;
    const spokeGeo =
      spec.spokeCount > 0
        ? trackGeo(res, new THREE.CylinderGeometry(r * 0.052, r * 0.068, spokeLen, 6))
        : null;

    // 3D ventilated steel brake rotor + curved brake caliper behind spokes
    const rotorGeo = trackGeo(res, new THREE.CylinderGeometry(r * 0.46, r * 0.46, 0.024, 16));
    rotorGeo.rotateZ(Math.PI * 0.5);

    const caliperGeo = trackGeo(
      res,
      new THREE.CylinderGeometry(r * 0.50, r * 0.50, 0.064, 10, 1, false, -0.45, 0.9)
    );
    caliperGeo.rotateZ(Math.PI * 0.5);

    const dishCapGeo = spec.hasVintageDome
      ? trackGeo(res, new THREE.SphereGeometry(r * 0.31, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.48))
      : null;
    if (dishCapGeo) {
      dishCapGeo.rotateZ(-Math.PI * 0.5);
    }

    return { barrel, lip, innerLip, faceDisc, centerHub, spokeGeo, rotorGeo, caliperGeo, dishCapGeo };
  };

  const frontSet = buildWheelGeoSet(spec.frontRadius, spec.frontWidth);
  const rearSet = buildWheelGeoSet(spec.rearRadius, spec.rearWidth);

  const wheelDefs = [
    {
      isFront: true,
      side: -1 as const,
      x: -spec.frontHalfTrack,
      y: spec.frontRadius,
      z: spec.frontAxleZ,
      r: spec.frontRadius,
      w: spec.frontWidth,
      tireGeo: frontTireGeo,
      set: frontSet,
    },
    {
      isFront: true,
      side: 1 as const,
      x: spec.frontHalfTrack,
      y: spec.frontRadius,
      z: spec.frontAxleZ,
      r: spec.frontRadius,
      w: spec.frontWidth,
      tireGeo: frontTireGeo,
      set: frontSet,
    },
    {
      isFront: false,
      side: -1 as const,
      x: -spec.rearHalfTrack,
      y: spec.rearRadius,
      z: spec.rearAxleZ,
      r: spec.rearRadius,
      w: spec.rearWidth,
      tireGeo: rearTireGeo,
      set: rearSet,
    },
    {
      isFront: false,
      side: 1 as const,
      x: spec.rearHalfTrack,
      y: spec.rearRadius,
      z: spec.rearAxleZ,
      r: spec.rearRadius,
      w: spec.rearWidth,
      tireGeo: rearTireGeo,
      set: rearSet,
    },
  ];

  for (let i = 0; i < wheelDefs.length; i++) {
    const wd = wheelDefs[i];
    const steerPivot = new THREE.Group();
    steerPivot.position.set(wd.x, wd.y, wd.z);
    wheelsGroup.add(steerPivot);
    if (wd.isFront) {
      frontSteerPivots.push(steerPivot);
    }

    const outerLipX = wd.side * (wd.w * 0.455);
    const dishX = outerLipX - wd.side * spec.dishDepth;

    // Non-spinning 3D brake caliper mounted to steerPivot behind the spinning 3D spokes!
    if (!spec.hasVintageDome) {
      const caliper = new THREE.Mesh(wd.set.caliperGeo, caliperMat);
      caliper.position.set(dishX - wd.side * 0.045, 0, 0);
      caliper.rotation.x = wd.isFront ? 0.55 : -0.55;
      steerPivot.add(caliper);
    }

    const spinPivot = new THREE.Group();
    steerPivot.add(spinPivot);
    wheelSpinPivots.push(spinPivot);

    const tire = new THREE.Mesh(wd.tireGeo, tireMat);
    const barrel = new THREE.Mesh(wd.set.barrel, hubDarkMat);
    const lip = new THREE.Mesh(wd.set.lip, rimLipMat);
    lip.position.x = outerLipX;

    const innerLip = new THREE.Mesh(wd.set.innerLip, rimLipMat);
    innerLip.position.x = outerLipX - wd.side * (spec.dishDepth * 0.48);

    // Textured backing disc deeply recessed behind spokes/rotor for crisp hub detail
    const face = new THREE.Mesh(wd.set.faceDisc, wheelFaceMat);
    face.position.x = dishX - wd.side * 0.068;
    face.rotation.y = wd.side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;

    const hub = new THREE.Mesh(wd.set.centerHub, spokeMat);
    hub.position.x = dishX;

    spinPivot.add(tire, barrel, lip, innerLip, face, hub);

    // Spinning 3D ventilated steel brake rotor behind the spokes
    if (!spec.hasVintageDome) {
      const rotor = new THREE.Mesh(wd.set.rotorGeo, rotorMat);
      rotor.position.x = dishX - wd.side * 0.048;
      spinPivot.add(rotor);
    }

    // 3D Concave spokes sloping cleanly from outer lip inward to recessed center hub
    if (wd.set.spokeGeo && spec.spokeCount > 0) {
      const spokeMidX = (outerLipX + dishX) * 0.5 - wd.side * 0.008;
      const dishTilt = Math.atan2(spec.dishDepth * 0.72, wd.r * 0.48);
      for (let s = 0; s < spec.spokeCount; s++) {
        const ang = (s / spec.spokeCount) * Math.PI * 2;
        const sp = new THREE.Mesh(wd.set.spokeGeo, spokeMat);
        const rad = wd.r * 0.36;
        sp.position.set(spokeMidX, Math.cos(ang) * rad, Math.sin(ang) * rad);
        sp.rotation.order = 'XZY';
        sp.rotation.x = ang;
        sp.rotation.z = wd.side * -dishTilt;
        spinPivot.add(sp);
      }
    }

    // Classic 3D chrome dome hubcap for Champs-53
    if (wd.set.dishCapGeo) {
      const dish = new THREE.Mesh(wd.set.dishCapGeo, rimLipMat);
      dish.position.x = dishX + wd.side * 0.01;
      if (wd.side < 0) dish.scale.x = -1;
      spinPivot.add(dish);
    }
  }
}

// ==================== HELPER TO MOUNT HULL + CLEAN CREASE LINES ====================

function mountSculptedHull(
  res: BuildResources,
  parent: THREE.Object3D,
  stations: readonly HullStation[],
  materials: SculptedHullMaterials,
  edgeMat: THREE.LineBasicMaterial,
  opts?: SculptedHullOptions
): THREE.Mesh {
  const built = buildSculptedHull(stations, materials, opts);
  trackGeo(res, built.geometry);
  trackGeo(res, built.edgesGeometry);

  const hullMesh = new THREE.Mesh(built.geometry, built.materials);
  hullMesh.renderOrder = 0;
  parent.add(hullMesh);

  // Mount separated optical glass mesh with renderOrder = 2 strictly in front of cockpit interior (renderOrder = 1)
  if (built.glassGeometry) {
    trackGeo(res, built.glassGeometry);
    const glassMesh = new THREE.Mesh(built.glassGeometry, materials.glass);
    glassMesh.renderOrder = 2;
    parent.add(glassMesh);
  }

  const creaseLines = new THREE.LineSegments(built.edgesGeometry, edgeMat);
  parent.add(creaseLines);
  return hullMesh;
}

// ==================== 1. TORINO TURBO (Hot Hatch de Rally — Lancia Delta / Golf GTI) ====================

type BuiltCarSubResult = Omit<
  BuiltCarModel,
  | 'vehicleId'
  | 'bodyGroup'
  | 'wheelsGroup'
  | 'frontSteerPivots'
  | 'wheelSpinPivots'
  | 'taillightMats'
  | 'taillightEmissiveMats'
  | 'dispose'
>;

function buildTorinoTurbo(
  res: BuildResources,
  bodyGroup: THREE.Group,
  wheelsGroup: THREE.Group,
  frontSteerPivots: THREE.Group[],
  wheelSpinPivots: THREE.Group[],
  _taillightMats: THREE.MeshBasicMaterial[],
  _taillightEmissiveMats: THREE.MeshStandardMaterial[]
): BuiltCarSubResult {
  const mats = createArcadeCarMaterials(res, 'torino', {
    solidColor: 0xf2b705,
    roughness: 0.25,
    metalness: 0.32,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.35,
  });
  const edgeMat = makeCreaseLineMat(res, false, 0.24);

  const stations: HullStation[] = [
    { z: -2.05, yBottom: 0.19, xBottom: 0.78, yWaist: 0.42, xWaist: 0.88, yBelt: 0.60, xBelt: 0.85, yRoof: 0.60, xRoof: 0.68, yCenter: 0.625, lowerTrim: true },
    { z: -1.84, yBottom: 0.20, xBottom: 0.88, yWaist: 0.51, xWaist: 0.99, yBelt: 0.71, xBelt: 0.96, yRoof: 0.71, xRoof: 0.78, yCenter: 0.74, lowerTrim: true },
    { z: -0.95, yBottom: 0.20, xBottom: 0.90, yWaist: 0.53, xWaist: 1.01, yBelt: 0.79, xBelt: 0.98, yRoof: 0.80, xRoof: 0.80, yCenter: 0.83, lowerTrim: true },
    { z: -0.45, yBottom: 0.20, xBottom: 0.90, yWaist: 0.54, xWaist: 1.01, yBelt: 0.81, xBelt: 0.97, yRoof: 1.27, xRoof: 0.69, yCenter: 1.305, isGlassFront: true, lowerTrim: true },
    { z: 0.95,  yBottom: 0.20, xBottom: 0.90, yWaist: 0.55, xWaist: 1.02, yBelt: 0.83, xBelt: 0.97, yRoof: 1.26, xRoof: 0.67, yCenter: 1.295, isGlassSide: true, lowerTrim: true },
    { z: 1.72,  yBottom: 0.21, xBottom: 0.88, yWaist: 0.55, xWaist: 0.99, yBelt: 0.85, xBelt: 0.94, yRoof: 0.86, xRoof: 0.75, yCenter: 0.885, isGlassRear: true, lowerTrim: true },
    { z: 2.02,  yBottom: 0.22, xBottom: 0.82, yWaist: 0.51, xWaist: 0.92, yBelt: 0.75, xBelt: 0.90, yRoof: 0.75, xRoof: 0.73, yCenter: 0.775, lowerTrim: true },
    { z: 2.08,  yBottom: 0.24, xBottom: 0.76, yWaist: 0.46, xWaist: 0.86, yBelt: 0.70, xBelt: 0.84, yRoof: 0.70, xRoof: 0.68, yCenter: 0.72, lowerTrim: true },
  ];

  mountSculptedHull(res, bodyGroup, stations, mats.hullMaterials, edgeMat, {
    roundness: 0.52,
    splineSubdivide: true,
    creaseAngleDeg: 38,
    edgeThresholdDeg: 40,
    wheelArches: {
      frontAxleZ: -1.32,
      rearAxleZ: 1.24,
      frontRadius: 0.35,
      rearRadius: 0.35,
      archClearance: 0.068,
      wellInsetX: 0.34,
    },
  });

  // Low-poly parallax rally cockpit with amber gauges & rear roll cage (< 90 tris)
  buildCabinInterior(res, bodyGroup, stations, { gaugeColor: 'amber', hasRollCage: true });

  // Sculpted 3D widebody rally fender flares embracing the semicircular arch cutouts
  addSculptedFenderFlares(res, bodyGroup, mats.solidPaintMat, edgeMat, {
    frontZ: -1.32,
    rearZ: 1.24,
    frontX: 0.955,
    rearX: 0.965,
    frontRadius: 0.35,
    rearRadius: 0.35,
    flareThickness: 0.145,
    archBand: 0.088,
  });

  // Recessed dark 3D bezel frames around front rally grille & rear taillight cluster (keeps emissive optics unobstructed)
  addRecessedFrameXY(res, bodyGroup, 1.50, 0.19, 0.022, 0.028, mats.trimMat, 0, 0.45, -2.055);
  addRecessedFrameXY(res, bodyGroup, 1.54, 0.20, 0.022, 0.026, mats.trimMat, 0, 0.52, 2.086);

  // Angled rally roof spoiler
  const spoilerGeo = createExtrudedProfileYZ(
    res,
    [
      [-0.12, -0.02],
      [0.24, 0.08],
      [0.28, 0.03],
      [-0.08, -0.06],
    ],
    1.36,
    0.008,
    0.008
  );
  const spoiler = new THREE.Mesh(spoilerGeo, mats.trimMat);
  spoiler.position.set(0, 1.28, 1.06);
  bodyGroup.add(spoiler);

  // Rally hood intake scoop
  const scoopGeo = createExtrudedProfileYZ(
    res,
    [
      [-0.24, 0],
      [0.24, 0],
      [0.18, 0.056],
      [-0.16, 0.018],
    ],
    0.50,
    0.008,
    0.008
  );
  const scoop = new THREE.Mesh(scoopGeo, mats.trimMat);
  scoop.position.set(0, 0.755, -1.36);
  bodyGroup.add(scoop);

  addSculptedMirrors(res, bodyGroup, mats.solidPaintMat, mats.trimMat, 0.90, 0.86, -0.64);

  buildFourSculptedWheels(
    res,
    wheelsGroup,
    {
      frontHalfTrack: 0.96,
      rearHalfTrack: 0.97,
      frontAxleZ: -1.32,
      rearAxleZ: 1.24,
      frontRadius: 0.35,
      rearRadius: 0.35,
      frontWidth: 0.32,
      rearWidth: 0.33,
      rimColor: 0xf1f5f9,
      spokeColor: 0xe2e8f0,
      spokeCount: 5,
      dishDepth: 0.048,
      caliperColor: 0xdc2626,
      wheelFaceTex: mats.wheelFaceTex,
      tireTreadTex: mats.tireTreadTex,
    },
    frontSteerPivots,
    wheelSpinPivots
  );

  // Integrated 3D rear rally diffuser cutout + chamfered twin stainless exhaust tips
  addRearDiffuserCutout(res, bodyGroup, {
    width: 1.38,
    height: 0.145,
    y: 0.175,
    z: 2.085,
    finXs: [-0.60, -0.14, 0.14, 0.60],
    housingMat: mats.wheelWellMat,
    finMat: mats.trimMat,
  });

  const exhaustAnchors: BuiltCarAnchor[] = [
    { x: -0.45, y: 0.23, z: 2.11 },
    { x: -0.31, y: 0.23, z: 2.11 },
  ];
  addSculptedExhausts(res, bodyGroup, exhaustAnchors, mats.stainlessMat, mats.wheelWellMat, 0.048, 0.15);

  return {
    frontLightMat: mats.frontLightMat,
    rearLightMat: mats.rearLightMat,
    wheelRadius: 0.35,
    rearHalfTrack: 0.97,
    rearAxleZ: 1.24,
    bounds: { width: 2.10, height: 1.32, length: 4.16, minZ: -2.08, maxZ: 2.08 },
    taillightAnchors: [
      { x: -0.52, y: 0.52, z: 2.14 },
      { x: 0.52, y: 0.52, z: 2.14 },
    ],
    exhaustAnchors,
  };
}

// ==================== 2. VULCAN V6 (Cupê/Sedã Esportivo JDM — Skyline R32 / BMW E36) ====================

function buildVulcanV6(
  res: BuildResources,
  bodyGroup: THREE.Group,
  wheelsGroup: THREE.Group,
  frontSteerPivots: THREE.Group[],
  wheelSpinPivots: THREE.Group[],
  _taillightMats: THREE.MeshBasicMaterial[],
  _taillightEmissiveMats: THREE.MeshStandardMaterial[]
): BuiltCarSubResult {
  const mats = createArcadeCarMaterials(res, 'vulcan', {
    solidColor: 0x1d448f,
    roughness: 0.24,
    metalness: 0.42,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.35,
  });
  const edgeMat = makeCreaseLineMat(res, false, 0.22);

  const stations: HullStation[] = [
    { z: -2.20, yBottom: 0.17, xBottom: 0.80, yWaist: 0.40, xWaist: 0.90, yBelt: 0.58, xBelt: 0.86, yRoof: 0.58, xRoof: 0.68, yCenter: 0.605, lowerTrim: true },
    { z: -1.94, yBottom: 0.18, xBottom: 0.88, yWaist: 0.49, xWaist: 0.99, yBelt: 0.69, xBelt: 0.94, yRoof: 0.69, xRoof: 0.76, yCenter: 0.72, lowerTrim: true },
    { z: -0.65, yBottom: 0.18, xBottom: 0.90, yWaist: 0.53, xWaist: 1.00, yBelt: 0.78, xBelt: 0.95, yRoof: 0.79, xRoof: 0.78, yCenter: 0.82, lowerTrim: true },
    { z: -0.10, yBottom: 0.18, xBottom: 0.90, yWaist: 0.54, xWaist: 1.00, yBelt: 0.80, xBelt: 0.95, yRoof: 1.21, xRoof: 0.66, yCenter: 1.245, isGlassFront: true, lowerTrim: true },
    { z: 0.72,  yBottom: 0.18, xBottom: 0.90, yWaist: 0.55, xWaist: 1.01, yBelt: 0.81, xBelt: 0.95, yRoof: 1.21, xRoof: 0.66, yCenter: 1.245, isGlassSide: true, lowerTrim: true },
    { z: 1.18,  yBottom: 0.19, xBottom: 0.90, yWaist: 0.55, xWaist: 1.01, yBelt: 0.82, xBelt: 0.95, yRoof: 0.83, xRoof: 0.78, yCenter: 0.855, isGlassRear: true, lowerTrim: true },
    { z: 1.98,  yBottom: 0.20, xBottom: 0.86, yWaist: 0.53, xWaist: 0.97, yBelt: 0.81, xBelt: 0.92, yRoof: 0.81, xRoof: 0.76, yCenter: 0.835, lowerTrim: true },
    { z: 2.15,  yBottom: 0.22, xBottom: 0.80, yWaist: 0.48, xWaist: 0.90, yBelt: 0.75, xBelt: 0.87, yRoof: 0.75, xRoof: 0.72, yCenter: 0.77, lowerTrim: true },
  ];

  mountSculptedHull(res, bodyGroup, stations, mats.hullMaterials, edgeMat, {
    roundness: 0.58,
    splineSubdivide: true,
    creaseAngleDeg: 40,
    edgeThresholdDeg: 42,
    wheelArches: {
      frontAxleZ: -1.38,
      rearAxleZ: 1.32,
      frontRadius: 0.355,
      rearRadius: 0.355,
      archClearance: 0.068,
      wellInsetX: 0.34,
    },
  });

  // Low-poly parallax JDM GT cockpit with cyan backlit gauges
  buildCabinInterior(res, bodyGroup, stations, { gaugeColor: 'cyan', hasRollCage: false });

  // Subtle JDM molded fender arch lips hugging the wheels
  addSculptedFenderFlares(res, bodyGroup, mats.solidPaintMat, null, {
    frontZ: -1.38,
    rearZ: 1.32,
    frontX: 0.96,
    rearX: 0.97,
    frontRadius: 0.355,
    rearRadius: 0.355,
    flareThickness: 0.085,
    archBand: 0.062,
  });

  // Recessed dark 3D bezel frames around front grille/lamps & rear JDM afterburner cluster (unobstructed emissive rings)
  addRecessedFrameXY(res, bodyGroup, 1.54, 0.17, 0.02, 0.026, mats.trimMat, 0, 0.43, -2.205);
  addRecessedFrameXY(res, bodyGroup, 1.58, 0.21, 0.022, 0.026, mats.trimMat, 0, 0.56, 2.156);

  // Black front aero chin splitter
  const splitterGeo = createExtrudedProfileYZ(
    res,
    [
      [-0.18, -0.022],
      [0.24, -0.022],
      [0.22, 0.022],
      [-0.12, 0.018],
    ],
    1.98,
    0.006,
    0.008
  );
  const splitter = new THREE.Mesh(splitterGeo, mats.trimMat);
  splitter.position.set(0, 0.165, -2.08);
  bodyGroup.add(splitter);

  // Low GT trunk spoiler
  addSculptedGtWing(res, bodyGroup, {
    width: 1.78,
    y: 0.97,
    z: 1.92,
    chord: 0.26,
    deckY: 0.81,
    pylonX: 0.64,
    wingMat: mats.solidPaintMat,
    strutMat: mats.trimMat,
    edgeMat,
    tiltRad: 0.04,
  });

  addSculptedMirrors(res, bodyGroup, mats.solidPaintMat, mats.trimMat, 0.89, 0.85, -0.34);

  buildFourSculptedWheels(
    res,
    wheelsGroup,
    {
      frontHalfTrack: 0.96,
      rearHalfTrack: 0.97,
      frontAxleZ: -1.38,
      rearAxleZ: 1.32,
      frontRadius: 0.355,
      rearRadius: 0.355,
      frontWidth: 0.33,
      rearWidth: 0.35,
      rimColor: 0xe6edf6,
      spokeColor: 0xc2cedd,
      spokeCount: 6,
      dishDepth: 0.056,
      caliperColor: 0xf59e0b,
      wheelFaceTex: mats.wheelFaceTex,
      tireTreadTex: mats.tireTreadTex,
    },
    frontSteerPivots,
    wheelSpinPivots
  );

  // Integrated 3D JDM rear aero diffuser firmly coupled to lower bumper + chamfered twin stainless steel exhaust tips (ZERO floating rings)
  addRearDiffuserCutout(res, bodyGroup, {
    width: 1.54,
    height: 0.155,
    y: 0.175,
    z: 2.155,
    finXs: [-0.68, -0.36, 0.0, 0.36, 0.68],
    housingMat: mats.wheelWellMat,
    finMat: mats.trimMat,
  });

  const exhaustAnchors: BuiltCarAnchor[] = [
    { x: -0.52, y: 0.24, z: 2.185 },
    { x: 0.52, y: 0.24, z: 2.185 },
  ];
  addSculptedExhausts(res, bodyGroup, exhaustAnchors, mats.stainlessMat, mats.wheelWellMat, 0.056, 0.16);

  return {
    frontLightMat: mats.frontLightMat,
    rearLightMat: mats.rearLightMat,
    wheelRadius: 0.355,
    rearHalfTrack: 0.97,
    rearAxleZ: 1.32,
    bounds: { width: 2.02, height: 1.25, length: 4.38, minZ: -2.22, maxZ: 2.16 },
    taillightAnchors: [
      { x: -0.52, y: 0.56, z: 2.21 },
      { x: 0.52, y: 0.56, z: 2.21 },
    ],
    exhaustAnchors,
  };
}

// ==================== 3. BLACKBIRD V8 (Muscle Car — Dodge Charger / Interceptor) ====================

function buildBlackbirdV8(
  res: BuildResources,
  bodyGroup: THREE.Group,
  wheelsGroup: THREE.Group,
  frontSteerPivots: THREE.Group[],
  wheelSpinPivots: THREE.Group[],
  _taillightMats: THREE.MeshBasicMaterial[],
  _taillightEmissiveMats: THREE.MeshStandardMaterial[]
): BuiltCarSubResult {
  // Calibrated satin graphite (#232833) — zero crushed black, crisp grazing Fresnel silhouette
  const mats = createArcadeCarMaterials(res, 'blackbird', {
    solidColor: 0x232833,
    roughness: 0.38,
    metalness: 0.45,
    clearcoat: 0.45,
    clearcoatRoughness: 0.22,
    envMapIntensity: 1.35,
    rimColor: 0x99d6ff,
    rimStrength: 0.38,
  });
  const brushedAluminumMat = makeStandardMat(res, {
    color: 0xd0d9e4,
    roughness: 0.22,
    metalness: 0.85,
    envMapIntensity: 1.35,
  });
  const beltRubberMat = makeStandardMat(res, {
    color: 0x151921,
    roughness: 0.88,
    metalness: 0.06,
    envMapIntensity: 0.18,
  });
  const butterflyRedMat = makeStandardMat(res, {
    color: 0xe11d48,
    roughness: 0.24,
    metalness: 0.22,
    envMapIntensity: 0.95,
  });
  const edgeMat = makeCreaseLineMat(res, false, 0.26);

  const stations: HullStation[] = [
    { z: -2.30, yBottom: 0.19, xBottom: 0.86, yWaist: 0.45, xWaist: 0.97, yBelt: 0.65, xBelt: 0.94, yRoof: 0.65, xRoof: 0.74, yCenter: 0.675, lowerTrim: true },
    { z: -2.02, yBottom: 0.20, xBottom: 0.92, yWaist: 0.53, xWaist: 1.01, yBelt: 0.75, xBelt: 0.98, yRoof: 0.75, xRoof: 0.78, yCenter: 0.78, lowerTrim: true },
    { z: -0.52, yBottom: 0.20, xBottom: 0.90, yWaist: 0.54, xWaist: 0.98, yBelt: 0.79, xBelt: 0.96, yRoof: 0.80, xRoof: 0.78, yCenter: 0.83, lowerTrim: true },
    { z: 0.04,  yBottom: 0.20, xBottom: 0.90, yWaist: 0.55, xWaist: 0.99, yBelt: 0.81, xBelt: 0.96, yRoof: 1.21, xRoof: 0.69, yCenter: 1.245, isGlassFront: true, lowerTrim: true },
    { z: 0.86,  yBottom: 0.21, xBottom: 0.92, yWaist: 0.59, xWaist: 1.04, yBelt: 0.85, xBelt: 0.99, yRoof: 1.20, xRoof: 0.67, yCenter: 1.235, isGlassSide: true, lowerTrim: true },
    { z: 1.54,  yBottom: 0.22, xBottom: 0.92, yWaist: 0.61, xWaist: 1.05, yBelt: 0.87, xBelt: 0.98, yRoof: 0.89, xRoof: 0.78, yCenter: 0.915, isGlassRear: true, lowerTrim: true },
    { z: 2.02,  yBottom: 0.24, xBottom: 0.88, yWaist: 0.57, xWaist: 1.01, yBelt: 0.83, xBelt: 0.95, yRoof: 0.83, xRoof: 0.76, yCenter: 0.855, lowerTrim: true },
    { z: 2.20,  yBottom: 0.26, xBottom: 0.82, yWaist: 0.51, xWaist: 0.95, yBelt: 0.77, xBelt: 0.90, yRoof: 0.77, xRoof: 0.72, yCenter: 0.79, lowerTrim: true },
  ];

  mountSculptedHull(res, bodyGroup, stations, mats.hullMaterials, edgeMat, {
    roundness: 0.50,
    splineSubdivide: true,
    creaseAngleDeg: 36,
    edgeThresholdDeg: 38,
    wheelArches: {
      frontAxleZ: -1.44,
      rearAxleZ: 1.32,
      frontRadius: 0.35,
      rearRadius: 0.40,
      archClearance: 0.072,
      wellInsetX: 0.36,
    },
  });

  // Low-poly parallax muscle cockpit with classic amber backlit gauges
  buildCabinInterior(res, bodyGroup, stations, { gaugeColor: 'amber', hasRollCage: false });

  // Sculpted muscle fender arch lips framing staggered drag tires
  addSculptedFenderFlares(res, bodyGroup, mats.solidPaintMat, null, {
    frontZ: -1.44,
    rearZ: 1.32,
    frontX: 0.97,
    rearX: 1.02,
    frontRadius: 0.35,
    rearRadius: 0.40,
    flareThickness: 0.095,
    archBand: 0.068,
  });

  // Recessed chrome-accented dark muscle grille & taillight frames (unobstructed segmented emissive bars)
  addRecessedFrameXY(res, bodyGroup, 1.66, 0.20, 0.022, 0.03, mats.chromeMat, 0, 0.49, -2.305);
  addRecessedFrameXY(res, bodyGroup, 1.64, 0.20, 0.022, 0.028, mats.chromeMat, 0, 0.59, 2.206);

  // ===== REBUILT V8 SUPERCHARGER: RIBBED BRUSHED-ALUMINUM CASE, PULLEYS & BELT, CHROME SCOOP & 3 CRIMSON BUTTERFLIES =====
  // 1. Dark recessed hood cutout collar & manifold base flange
  const flangeGeo = createExtrudedProfileYZ(
    res,
    [
      [-0.40, -0.02],
      [0.36, -0.02],
      [0.34, 0.04],
      [-0.38, 0.04],
    ],
    0.58,
    0.008,
    0.008
  );
  const flange = new THREE.Mesh(flangeGeo, mats.wheelWellMat);
  flange.position.set(0, 0.77, -1.32);
  bodyGroup.add(flange);

  // 2. Ribbed brushed-aluminum Roots supercharger case (metalness 0.85, roughness 0.22)
  const blowerCaseGeo = createExtrudedProfileYZ(
    res,
    [
      [-0.32, 0.0],
      [0.32, 0.0],
      [0.29, 0.165],
      [-0.29, 0.165],
    ],
    0.48,
    0.014,
    0.014
  );
  const blowerCase = new THREE.Mesh(blowerCaseGeo, brushedAluminumMat);
  blowerCase.position.set(0, 0.785, -1.31);
  bodyGroup.add(blowerCase);

  // 4 horizontal sculpted aluminum cooling ribs flanking both sides of the blower case
  const ribGeo = createExtrudedProfileYZ(
    res,
    [
      [-0.28, -0.008],
      [0.28, -0.008],
      [0.27, 0.008],
      [-0.27, 0.008],
    ],
    0.53,
    0.003,
    0.003
  );
  for (let r = 0; r < 4; r++) {
    const rib = new THREE.Mesh(ribGeo, brushedAluminumMat);
    rib.position.set(0, 0.82 + r * 0.034, -1.31);
    bodyGroup.add(rib);
  }

  // 3. Front drive snout + visible upper & lower cogged pulleys + wide ribbed Gilmer drive belt
  const snoutGeo = trackGeo(res, new THREE.CylinderGeometry(0.056, 0.068, 0.16, 12));
  snoutGeo.rotateX(Math.PI * 0.5);
  const snout = new THREE.Mesh(snoutGeo, brushedAluminumMat);
  snout.position.set(0, 0.895, -1.66);
  bodyGroup.add(snout);

  const upperPulleyGeo = trackGeo(res, new THREE.CylinderGeometry(0.068, 0.068, 0.062, 14));
  upperPulleyGeo.rotateX(Math.PI * 0.5);
  const upperPulley = new THREE.Mesh(upperPulleyGeo, brushedAluminumMat);
  upperPulley.position.set(0, 0.895, -1.755);
  bodyGroup.add(upperPulley);

  const lowerPulleyGeo = trackGeo(res, new THREE.CylinderGeometry(0.058, 0.058, 0.062, 14));
  lowerPulleyGeo.rotateX(Math.PI * 0.5);
  const lowerPulley = new THREE.Mesh(lowerPulleyGeo, brushedAluminumMat);
  lowerPulley.position.set(0, 0.775, -1.755);
  bodyGroup.add(lowerPulley);

  // Ribbed dark rubber belt wrapping upper & lower pulleys cleanly
  const beltShape = new THREE.Shape();
  beltShape.absarc(0, 0.895, 0.075, 0, Math.PI, false);
  beltShape.absarc(0, 0.775, 0.065, Math.PI, Math.PI * 2, false);
  beltShape.closePath();
  const beltHole = new THREE.Path();
  beltHole.absarc(0, 0.895, 0.060, 0, Math.PI, false);
  beltHole.absarc(0, 0.775, 0.050, Math.PI, Math.PI * 2, false);
  beltHole.closePath();
  beltShape.holes.push(beltHole);
  const beltGeo = trackGeo(
    res,
    new THREE.ExtrudeGeometry(beltShape, {
      depth: 0.048,
      bevelEnabled: false,
      curveSegments: 10,
    })
  );
  beltGeo.translate(0, 0, -0.024);
  beltGeo.computeVertexNormals();
  const beltMesh = new THREE.Mesh(beltGeo, beltRubberMat);
  beltMesh.position.set(0, 0, -1.755);
  bodyGroup.add(beltMesh);

  // 4. Mirror-chrome bug-catcher scoop mounted atop blower + dark recessed throat
  const bugCatcherGeo = createExtrudedProfileYZ(
    res,
    [
      [-0.44, 0.0],
      [0.24, 0.0],
      [0.20, 0.105],
      [-0.46, 0.148],
    ],
    0.45,
    0.012,
    0.012
  );
  const bugCatcher = new THREE.Mesh(bugCatcherGeo, mats.chromeMat);
  bugCatcher.position.set(0, 0.945, -1.35);
  bodyGroup.add(bugCatcher);

  // Matte-black recessed scoop intake throat + horizontal chrome throttle shaft
  addChamferedPlateXY(res, bodyGroup, 0.39, 0.39, 0.108, 0.026, mats.wheelWellMat, 0, 1.015, -1.798);
  const shaftGeo = trackGeo(res, new THREE.CylinderGeometry(0.008, 0.008, 0.43, 8));
  shaftGeo.rotateZ(Math.PI * 0.5);
  const throttleShaft = new THREE.Mesh(shaftGeo, mats.chromeMat);
  throttleShaft.position.set(0, 1.018, -1.812);
  bodyGroup.add(throttleShaft);

  // 3 raised crimson (#e11d48) butterfly throttle valves facing forward inside the scoop!
  const butterflyGeo = trackGeo(res, new THREE.CylinderGeometry(0.047, 0.047, 0.012, 14));
  butterflyGeo.rotateX(Math.PI * 0.5);
  for (const vx of [-0.125, 0, 0.125]) {
    const valve = new THREE.Mesh(butterflyGeo, butterflyRedMat);
    valve.position.set(vx, 1.018, -1.816);
    valve.rotation.x = 0.28; // Slightly cracked open to catch specular reflections
    bodyGroup.add(valve);
  }

  // Sculpted chrome front/rear muscle blade bumpers
  addChamferedPlateXY(res, bodyGroup, 1.94, 1.90, 0.09, 0.10, mats.chromeMat, 0, 0.34, -2.33);
  addChamferedPlateXY(res, bodyGroup, 1.90, 1.86, 0.09, 0.10, mats.chromeMat, 0, 0.43, 2.23);

  addSculptedMirrors(res, bodyGroup, mats.chromeMat, mats.trimMat, 0.90, 0.86, -0.24);

  buildFourSculptedWheels(
    res,
    wheelsGroup,
    {
      frontHalfTrack: 0.97,
      rearHalfTrack: 1.03,
      frontAxleZ: -1.44,
      rearAxleZ: 1.32,
      frontRadius: 0.35,
      rearRadius: 0.40,
      frontWidth: 0.32,
      rearWidth: 0.44,
      rimColor: 0xe6edf6,
      spokeColor: 0x6b7a90,
      spokeCount: 5,
      dishDepth: 0.072,
      caliperColor: 0xef4444,
      wheelFaceTex: mats.wheelFaceTex,
      tireTreadTex: mats.tireTreadTex,
    },
    frontSteerPivots,
    wheelSpinPivots
  );

  // Integrated 3D rear muscle valence diffuser cutout + chamfered dual stainless drag pipes
  addRearDiffuserCutout(res, bodyGroup, {
    width: 1.56,
    height: 0.145,
    y: 0.19,
    z: 2.205,
    finXs: [-0.70, -0.38, 0.38, 0.70],
    housingMat: mats.wheelWellMat,
    finMat: mats.trimMat,
  });

  const exhaustAnchors: BuiltCarAnchor[] = [
    { x: -0.54, y: 0.255, z: 2.24 },
    { x: 0.54, y: 0.255, z: 2.24 },
  ];
  addSculptedExhausts(res, bodyGroup, exhaustAnchors, mats.stainlessMat, mats.wheelWellMat, 0.062, 0.16);

  return {
    frontLightMat: mats.frontLightMat,
    rearLightMat: mats.rearLightMat,
    wheelRadius: 0.38,
    rearHalfTrack: 1.03,
    rearAxleZ: 1.32,
    bounds: { width: 2.12, height: 1.27, length: 4.54, minZ: -2.33, maxZ: 2.22 },
    taillightAnchors: [
      { x: -0.56, y: 0.59, z: 2.26 },
      { x: 0.56, y: 0.59, z: 2.26 },
    ],
    exhaustAnchors,
  };
}

// ==================== 4. CHAMPS-53 (Clássico Arredondado — Fusca Cup / Porsche 356) ====================

function buildChamps53(
  res: BuildResources,
  bodyGroup: THREE.Group,
  wheelsGroup: THREE.Group,
  frontSteerPivots: THREE.Group[],
  wheelSpinPivots: THREE.Group[],
  _taillightMats: THREE.MeshBasicMaterial[],
  taillightEmissiveMats: THREE.MeshStandardMaterial[]
): BuiltCarSubResult {
  // Off-white #dce3ec calibrated with glossy clearcoat so HDR softboxes glide smoothly without clipping pure white
  const mats = createArcadeCarMaterials(res, 'champs', {
    solidColor: 0xdce3ec,
    roughness: 0.28,
    metalness: 0.24,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.18,
    rimStrength: 0.16,
  });
  // Glossy retro fluted warm headlight dome & brake-responsive crimson 3D oval tail domes
  const headGlassMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0xfff6dc,
      emissive: 0xfff2cc,
      emissiveIntensity: 1.7,
      roughness: 0.06,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.5,
      fog: false,
    })
  );
  const tailDomeMat = makeStandardMat(res, {
    color: 0xdc2626,
    emissive: 0xff223a,
    emissiveIntensity: 1.5,
    roughness: 0.08,
    metalness: 0.08,
    envMapIntensity: 1.2,
  });
  const amberMat = makeStandardMat(res, {
    color: 0xf59e0b,
    emissive: 0xff9900,
    emissiveIntensity: 0.9,
    roughness: 0.08,
    metalness: 0.05,
    envMapIntensity: 1.0,
  });
  taillightEmissiveMats.push(tailDomeMat);
  const edgeMat = makeCreaseLineMat(res, false, 0.16);

  // Smooth rounded Beetle Cup / Porsche 356 dome profile (high spline roundness = 0.92!)
  const stations: HullStation[] = [
    { z: -1.96, yBottom: 0.21, xBottom: 0.62, yWaist: 0.37, xWaist: 0.74, yBelt: 0.50, xBelt: 0.68, yRoof: 0.50, xRoof: 0.50, yCenter: 0.54, lowerTrim: true },
    { z: -1.70, yBottom: 0.21, xBottom: 0.79, yWaist: 0.47, xWaist: 0.93, yBelt: 0.64, xBelt: 0.87, yRoof: 0.64, xRoof: 0.67, yCenter: 0.69, lowerTrim: true },
    { z: -1.16, yBottom: 0.21, xBottom: 0.86, yWaist: 0.52, xWaist: 0.98, yBelt: 0.76, xBelt: 0.92, yRoof: 0.76, xRoof: 0.73, yCenter: 0.81, lowerTrim: true },
    { z: -0.76, yBottom: 0.21, xBottom: 0.86, yWaist: 0.54, xWaist: 0.97, yBelt: 0.82, xBelt: 0.91, yRoof: 0.84, xRoof: 0.73, yCenter: 0.88, lowerTrim: true },
    { z: -0.32, yBottom: 0.21, xBottom: 0.86, yWaist: 0.55, xWaist: 0.97, yBelt: 0.84, xBelt: 0.90, yRoof: 1.22, xRoof: 0.64, yCenter: 1.28, isGlassFront: true, lowerTrim: true },
    { z: 0.16,  yBottom: 0.21, xBottom: 0.86, yWaist: 0.56, xWaist: 0.98, yBelt: 0.85, xBelt: 0.90, yRoof: 1.30, xRoof: 0.61, yCenter: 1.355, isGlassSide: true, lowerTrim: true },
    { z: 0.70,  yBottom: 0.21, xBottom: 0.86, yWaist: 0.56, xWaist: 0.99, yBelt: 0.84, xBelt: 0.91, yRoof: 1.22, xRoof: 0.62, yCenter: 1.275, isGlassSide: true, lowerTrim: true },
    { z: 1.28,  yBottom: 0.22, xBottom: 0.84, yWaist: 0.54, xWaist: 0.96, yBelt: 0.81, xBelt: 0.88, yRoof: 0.90, xRoof: 0.69, yCenter: 0.95, isGlassRear: true, lowerTrim: true },
    { z: 1.72,  yBottom: 0.23, xBottom: 0.77, yWaist: 0.48, xWaist: 0.88, yBelt: 0.69, xBelt: 0.81, yRoof: 0.69, xRoof: 0.63, yCenter: 0.74, lowerTrim: true },
    { z: 1.96,  yBottom: 0.25, xBottom: 0.62, yWaist: 0.42, xWaist: 0.74, yBelt: 0.56, xBelt: 0.68, yRoof: 0.56, xRoof: 0.50, yCenter: 0.60, lowerTrim: true },
  ];

  mountSculptedHull(res, bodyGroup, stations, mats.hullMaterials, edgeMat, {
    roundness: 0.92,
    splineSubdivide: true,
    creaseAngleDeg: 54,
    edgeThresholdDeg: 46,
    wheelArches: {
      frontAxleZ: -1.24,
      rearAxleZ: 1.18,
      frontRadius: 0.34,
      rearRadius: 0.35,
      archClearance: 0.068,
      wellInsetX: 0.33,
    },
  });

  // Low-poly vintage cup cockpit with warm amber gauges & rear roll cage
  buildCabinInterior(res, bodyGroup, stations, { gaugeColor: 'amber', hasRollCage: true });

  // Pronounced curved classic fender arches hugging the rounded wheel cutouts
  addSculptedFenderFlares(res, bodyGroup, mats.solidPaintMat, null, {
    frontZ: -1.24,
    rearZ: 1.18,
    frontX: 0.92,
    rearX: 0.93,
    frontRadius: 0.34,
    rearRadius: 0.35,
    flareThickness: 0.165,
    archBand: 0.095,
  });

  // Iconic 3D round chrome-bezel vintage headlights with glossy warm dome lenses + bullet blinkers
  const headBezelGeo = trackGeo(res, new THREE.TorusGeometry(0.118, 0.025, 10, 18));
  const headBucketGeo = trackGeo(res, new THREE.CylinderGeometry(0.118, 0.128, 0.10, 16));
  headBucketGeo.rotateX(Math.PI * 0.5);
  const headLensGeo = trackGeo(res, new THREE.SphereGeometry(0.104, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5));
  headLensGeo.rotateX(-Math.PI * 0.5);
  const blinkerGeo = trackGeo(res, new THREE.SphereGeometry(0.036, 10, 8));
  for (const side of [-1, 1]) {
    const bucket = new THREE.Mesh(headBucketGeo, mats.solidPaintMat);
    bucket.position.set(side * 0.64, 0.59, -1.73);
    const bezel = new THREE.Mesh(headBezelGeo, mats.chromeMat);
    bezel.position.set(side * 0.64, 0.59, -1.785);
    const lens = new THREE.Mesh(headLensGeo, headGlassMat);
    lens.position.set(side * 0.64, 0.59, -1.79);
    const blinker = new THREE.Mesh(blinkerGeo, amberMat);
    blinker.position.set(side * 0.62, 0.44, -1.87);
    blinker.scale.set(1.25, 0.72, 0.85);
    bodyGroup.add(bucket, bezel, lens, blinker);
  }

  // Continuous curved wrap-around chrome blade bumpers + 2 integrated chassis brackets (ZERO loose overriders)
  addCurvedChromeBumper(res, bodyGroup, mats.chromeMat, mats.trimMat, {
    zCenter: -2.04,
    y: 0.30,
    halfWidth: 0.82,
    wrapDepth: 0.24,
    isFront: true,
    bracketXs: [-0.42, 0.42],
    chassisZ: -1.92,
  });
  addCurvedChromeBumper(res, bodyGroup, mats.chromeMat, mats.trimMat, {
    zCenter: 2.04,
    y: 0.33,
    halfWidth: 0.82,
    wrapDepth: 0.24,
    isFront: false,
    bracketXs: [-0.42, 0.42],
    chassisZ: 1.92,
  });

  // 3D Chrome-Bezel Oval Taillights with brake-modulated ruby dome lenses
  const tailBezelGeo = trackGeo(res, new THREE.TorusGeometry(0.068, 0.016, 8, 16));
  const tailDomeGeo = trackGeo(res, new THREE.SphereGeometry(0.062, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5));
  tailDomeGeo.rotateX(Math.PI * 0.5);
  for (const side of [-1, 1]) {
    const bezel = new THREE.Mesh(tailBezelGeo, mats.chromeMat);
    bezel.position.set(side * 0.55, 0.52, 1.945);
    bezel.scale.set(0.86, 1.24, 1);
    const dome = new THREE.Mesh(tailDomeGeo, tailDomeMat);
    dome.position.set(side * 0.55, 0.52, 1.94);
    dome.scale.set(0.82, 1.18, 0.72);
    bodyGroup.add(bezel, dome);
  }

  // 3D Raised Air-Cooled Rear Engine Deck Cooling Louver Grille
  const ventFrameGeo = createExtrudedProfileYZ(
    res,
    [
      [-0.24, -0.015],
      [0.24, -0.015],
      [0.22, 0.022],
      [-0.22, 0.022],
    ],
    0.66,
    0.005,
    0.005
  );
  const ventFrame = new THREE.Mesh(ventFrameGeo, mats.wheelWellMat);
  ventFrame.position.set(0, 0.79, 1.56);
  ventFrame.rotation.x = 0.44;
  bodyGroup.add(ventFrame);
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    addChamferedPlateXY(
      res,
      bodyGroup,
      0.60 - t * 0.06,
      0.58 - t * 0.06,
      0.024,
      0.024,
      mats.chromeMat,
      0,
      0.86 - t * 0.145,
      1.42 + t * 0.30,
      -0.44
    );
  }

  addSculptedMirrors(res, bodyGroup, mats.chromeMat, mats.chromeMat, 0.87, 0.88, -0.52);

  buildFourSculptedWheels(
    res,
    wheelsGroup,
    {
      frontHalfTrack: 0.93,
      rearHalfTrack: 0.94,
      frontAxleZ: -1.24,
      rearAxleZ: 1.18,
      frontRadius: 0.34,
      rearRadius: 0.35,
      frontWidth: 0.29,
      rearWidth: 0.32,
      rimColor: 0xe8eef6,
      spokeCount: 0,
      dishDepth: 0.036,
      caliperColor: 0x64748b,
      wheelFaceTex: mats.wheelFaceTex,
      tireTreadTex: mats.tireTreadTex,
      hasVintageDome: true,
    },
    frontSteerPivots,
    wheelSpinPivots
  );

  // Integrated lower rear valence exhaust cutout + cleanly tucked chamfered stainless pea-shooter exhaust
  addRearDiffuserCutout(res, bodyGroup, {
    width: 1.06,
    height: 0.11,
    y: 0.195,
    z: 1.96,
    finXs: [-0.42, 0.42],
    housingMat: mats.wheelWellMat,
    finMat: mats.trimMat,
  });

  const exhaustAnchors: BuiltCarAnchor[] = [{ x: -0.26, y: 0.24, z: 2.01 }];
  addSculptedExhausts(res, bodyGroup, exhaustAnchors, mats.stainlessMat, mats.wheelWellMat, 0.044, 0.14);

  return {
    frontLightMat: mats.frontLightMat,
    rearLightMat: mats.rearLightMat,
    wheelRadius: 0.345,
    rearHalfTrack: 0.94,
    rearAxleZ: 1.18,
    bounds: { width: 1.98, height: 1.355, length: 4.18, minZ: -2.09, maxZ: 2.09 },
    taillightAnchors: [
      { x: -0.55, y: 0.52, z: 2.01 },
      { x: 0.55, y: 0.52, z: 2.01 },
    ],
    exhaustAnchors,
  };
}

// ==================== 5. CHRONO-85 (Esportivo Cunha Anos 80 — DeLorean / Countach) ====================

function buildChrono85(
  res: BuildResources,
  bodyGroup: THREE.Group,
  wheelsGroup: THREE.Group,
  frontSteerPivots: THREE.Group[],
  wheelSpinPivots: THREE.Group[],
  _taillightMats: THREE.MeshBasicMaterial[],
  _taillightEmissiveMats: THREE.MeshStandardMaterial[]
): BuiltCarSubResult {
  // Brushed stainless steel calibrated with crisp clearcoat & HDR reflections without blowing out white
  const mats = createArcadeCarMaterials(res, 'chrono', {
    solidColor: 0x9ba7b6,
    roughness: 0.28,
    metalness: 0.62,
    clearcoat: 0.72,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.30,
  });
  const edgeMat = makeCreaseLineMat(res, false, 0.32);

  const stations: HullStation[] = [
    { z: -2.25, yBottom: 0.16, xBottom: 0.82, yWaist: 0.34, xWaist: 0.92, yBelt: 0.46, xBelt: 0.90, yRoof: 0.46, xRoof: 0.72, yCenter: 0.48, lowerTrim: true },
    { z: -1.88, yBottom: 0.17, xBottom: 0.90, yWaist: 0.45, xWaist: 1.00, yBelt: 0.61, xBelt: 0.96, yRoof: 0.61, xRoof: 0.78, yCenter: 0.63, lowerTrim: true },
    { z: -1.04, yBottom: 0.18, xBottom: 0.92, yWaist: 0.50, xWaist: 1.02, yBelt: 0.71, xBelt: 0.98, yRoof: 0.72, xRoof: 0.80, yCenter: 0.735, lowerTrim: true },
    { z: -0.22, yBottom: 0.18, xBottom: 0.92, yWaist: 0.52, xWaist: 1.02, yBelt: 0.74, xBelt: 0.97, yRoof: 1.09, xRoof: 0.65, yCenter: 1.11, isGlassFront: true, lowerTrim: true },
    { z: 0.66,  yBottom: 0.19, xBottom: 0.92, yWaist: 0.53, xWaist: 1.03, yBelt: 0.77, xBelt: 0.98, yRoof: 1.09, xRoof: 0.65, yCenter: 1.11, isGlassSide: true, lowerTrim: true },
    { z: 1.88,  yBottom: 0.21, xBottom: 0.90, yWaist: 0.55, xWaist: 1.01, yBelt: 0.79, xBelt: 0.96, yRoof: 0.80, xRoof: 0.78, yCenter: 0.81, isGlassRear: true, lowerTrim: true },
    { z: 2.16,  yBottom: 0.23, xBottom: 0.86, yWaist: 0.52, xWaist: 0.97, yBelt: 0.75, xBelt: 0.92, yRoof: 0.75, xRoof: 0.76, yCenter: 0.76, lowerTrim: true },
  ];

  mountSculptedHull(res, bodyGroup, stations, mats.hullMaterials, edgeMat, {
    roundness: 0.14,
    splineSubdivide: true,
    creaseAngleDeg: 22,
    edgeThresholdDeg: 28,
    wheelArches: {
      frontAxleZ: -1.36,
      rearAxleZ: 1.30,
      frontRadius: 0.34,
      rearRadius: 0.365,
      archClearance: 0.068,
      wellInsetX: 0.35,
    },
  });

  // Low-poly 80s cyberpunk wedge cockpit with cyan backlit digital dash
  buildCabinInterior(res, bodyGroup, stations, { gaugeColor: 'cyan', hasRollCage: false });

  // Crisp dark 80s arch trim lips around semicircular wheel cutouts
  addSculptedFenderFlares(res, bodyGroup, mats.trimMat, null, {
    frontZ: -1.36,
    rearZ: 1.30,
    frontX: 0.97,
    rearX: 0.99,
    frontRadius: 0.34,
    rearRadius: 0.365,
    flareThickness: 0.075,
    archBand: 0.056,
  });

  // Recessed dark 3D bezel frames around 80s front quad fascia & rear matrix taillight panel (unobstructed grid emissive)
  addRecessedFrameXY(res, bodyGroup, 1.62, 0.16, 0.02, 0.028, mats.trimMat, 0, 0.36, -2.256);
  addRecessedFrameXY(res, bodyGroup, 1.68, 0.21, 0.022, 0.028, mats.trimMat, 0, 0.56, 2.166);

  // 6 Iconic Black Parallel Rear Window Louvers (Venezianas)
  const louverGeo = createExtrudedProfileYZ(
    res,
    [
      [-0.085, 0.02],
      [0.085, -0.02],
      [0.075, -0.045],
      [-0.085, -0.005],
    ],
    1.20,
    0.004,
    0.004
  );
  for (let i = 0; i < 6; i++) {
    const t = (i + 0.5) / 6;
    const lz = 0.76 + t * 1.08;
    const ly = 1.09 - t * 0.27;
    const louver = new THREE.Mesh(louverGeo, mats.trimMat);
    louver.position.set(0, ly + 0.02, lz);
    louver.scale.x = 1 + t * 0.14;
    bodyGroup.add(louver);
  }

  addSculptedMirrors(res, bodyGroup, mats.trimMat, mats.trimMat, 0.91, 0.77, -0.44);

  buildFourSculptedWheels(
    res,
    wheelsGroup,
    {
      frontHalfTrack: 0.97,
      rearHalfTrack: 1.00,
      frontAxleZ: -1.36,
      rearAxleZ: 1.30,
      frontRadius: 0.34,
      rearRadius: 0.365,
      frontWidth: 0.31,
      rearWidth: 0.37,
      rimColor: 0xdbe4ee,
      spokeColor: 0xa2b1c4,
      spokeCount: 6,
      dishDepth: 0.052,
      caliperColor: 0x06b6d4,
      wheelFaceTex: mats.wheelFaceTex,
      tireTreadTex: mats.tireTreadTex,
    },
    frontSteerPivots,
    wheelSpinPivots
  );

  // Integrated 3D 80s lower diffuser cutout + dual chamfered stainless exhaust tips
  addRearDiffuserCutout(res, bodyGroup, {
    width: 1.56,
    height: 0.14,
    y: 0.185,
    z: 2.165,
    finXs: [-0.68, -0.34, 0.34, 0.68],
    housingMat: mats.wheelWellMat,
    finMat: mats.trimMat,
  });

  const exhaustAnchors: BuiltCarAnchor[] = [
    { x: -0.52, y: 0.24, z: 2.195 },
    { x: 0.52, y: 0.24, z: 2.195 },
  ];
  addSculptedExhausts(res, bodyGroup, exhaustAnchors, mats.stainlessMat, mats.wheelWellMat, 0.052, 0.15);

  return {
    frontLightMat: mats.frontLightMat,
    rearLightMat: mats.rearLightMat,
    wheelRadius: 0.355,
    rearHalfTrack: 1.00,
    rearAxleZ: 1.30,
    bounds: { width: 2.06, height: 1.12, length: 4.44, minZ: -2.26, maxZ: 2.18 },
    taillightAnchors: [
      { x: -0.56, y: 0.56, z: 2.22 },
      { x: 0.56, y: 0.56, z: 2.22 },
    ],
    exhaustAnchors,
  };
}

// ==================== 6. SHADOW-2000 (Superesportivo Baixo — NSX / RX-7 / Porsche GT) ====================

function buildShadow2000(
  res: BuildResources,
  bodyGroup: THREE.Group,
  wheelsGroup: THREE.Group,
  frontSteerPivots: THREE.Group[],
  wheelSpinPivots: THREE.Group[],
  _taillightMats: THREE.MeshBasicMaterial[],
  _taillightEmissiveMats: THREE.MeshStandardMaterial[]
): BuiltCarSubResult {
  // Calibrated metallic obsidian (#1d2433) with deep glossy clearcoat & cyan Fresnel rim silhouette
  const mats = createArcadeCarMaterials(res, 'shadow', {
    solidColor: 0x1d2433,
    roughness: 0.24,
    metalness: 0.65,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.42,
    rimColor: 0x8be9ff,
    rimStrength: 0.40,
  });
  const rubyAccentMat = makeAutomotivePaintMat(
    res,
    {
      color: 0xe11d48,
      roughness: 0.24,
      metalness: 0.38,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.2,
    },
    0xff6b81,
    0.18
  );
  const edgeMat = makeCreaseLineMat(res, false, 0.20);

  // Fluid sculpted supercar coupe (high spline roundness = 0.78!)
  const stations: HullStation[] = [
    { z: -2.24, yBottom: 0.15, xBottom: 0.82, yWaist: 0.32, xWaist: 0.93, yBelt: 0.48, xBelt: 0.86, yRoof: 0.48, xRoof: 0.64, yCenter: 0.505, lowerTrim: true },
    { z: -1.86, yBottom: 0.16, xBottom: 0.92, yWaist: 0.44, xWaist: 1.04, yBelt: 0.62, xBelt: 0.96, yRoof: 0.62, xRoof: 0.72, yCenter: 0.655, lowerTrim: true },
    { z: -1.02, yBottom: 0.17, xBottom: 0.94, yWaist: 0.48, xWaist: 1.03, yBelt: 0.70, xBelt: 0.95, yRoof: 0.71, xRoof: 0.74, yCenter: 0.745, lowerTrim: true },
    { z: -0.24, yBottom: 0.17, xBottom: 0.94, yWaist: 0.50, xWaist: 1.03, yBelt: 0.73, xBelt: 0.94, yRoof: 1.07, xRoof: 0.59, yCenter: 1.105, isGlassFront: true, lowerTrim: true },
    { z: 0.58,  yBottom: 0.18, xBottom: 0.96, yWaist: 0.52, xWaist: 1.07, yBelt: 0.77, xBelt: 0.98, yRoof: 1.06, xRoof: 0.57, yCenter: 1.095, isGlassSide: true, lowerTrim: true },
    { z: 1.50,  yBottom: 0.19, xBottom: 0.96, yWaist: 0.54, xWaist: 1.07, yBelt: 0.80, xBelt: 0.98, yRoof: 0.81, xRoof: 0.72, yCenter: 0.835, isGlassRear: true, lowerTrim: true },
    { z: 2.00,  yBottom: 0.21, xBottom: 0.92, yWaist: 0.52, xWaist: 1.04, yBelt: 0.78, xBelt: 0.95, yRoof: 0.78, xRoof: 0.72, yCenter: 0.805, lowerTrim: true },
    { z: 2.18,  yBottom: 0.23, xBottom: 0.86, yWaist: 0.48, xWaist: 0.97, yBelt: 0.72, xBelt: 0.90, yRoof: 0.72, xRoof: 0.68, yCenter: 0.74, lowerTrim: true },
  ];

  mountSculptedHull(res, bodyGroup, stations, mats.hullMaterials, edgeMat, {
    roundness: 0.78,
    splineSubdivide: true,
    creaseAngleDeg: 46,
    edgeThresholdDeg: 44,
    wheelArches: {
      frontAxleZ: -1.36,
      rearAxleZ: 1.34,
      frontRadius: 0.35,
      rearRadius: 0.375,
      archClearance: 0.068,
      wellInsetX: 0.36,
    },
  });

  // Low-poly parallax GT supercar cockpit with cyan backlit gauges & rear titanium roll cage
  buildCabinInterior(res, bodyGroup, stations, { gaugeColor: 'cyan', hasRollCage: true });

  // Sleek aerodynamic fender arch lips framing the wide motorsport tires
  addSculptedFenderFlares(res, bodyGroup, mats.solidPaintMat, null, {
    frontZ: -1.36,
    rearZ: 1.34,
    frontX: 1.00,
    rearX: 1.03,
    frontRadius: 0.35,
    rearRadius: 0.375,
    flareThickness: 0.09,
    archBand: 0.066,
  });

  // Front aero splitter with razor ruby-red accent edge
  const splitterGeo = createExtrudedProfileYZ(
    res,
    [
      [-0.20, -0.02],
      [0.24, -0.02],
      [0.20, 0.02],
      [-0.14, 0.014],
    ],
    2.06,
    0.005,
    0.006
  );
  const splitter = new THREE.Mesh(splitterGeo, mats.trimMat);
  splitter.position.set(0, 0.145, -2.12);
  bodyGroup.add(splitter);
  addChamferedPlateXY(res, bodyGroup, 1.98, 2.02, 0.022, 0.026, rubyAccentMat, 0, 0.145, -2.31);

  // Recessed 3D Side Air Intake Ducts (dark hollow intake pocket + aerodynamic outer cowl + ruby blade)
  const intakeOuterGeo = createExtrudedProfileYZ(
    res,
    [
      [-0.34, -0.10],
      [0.34, -0.12],
      [0.36, 0.12],
      [-0.16, 0.10],
    ],
    0.075,
    0.008,
    0.008
  );
  const intakeCavityGeo = createExtrudedProfileYZ(
    res,
    [
      [-0.24, -0.075],
      [0.26, -0.09],
      [0.28, 0.09],
      [-0.10, 0.075],
    ],
    0.04,
    0.004,
    0.004
  );
  const intakeBladeGeo = createExtrudedProfileYZ(
    res,
    [
      [-0.025, -0.095],
      [0.025, -0.095],
      [0.055, 0.095],
      [-0.005, 0.095],
    ],
    0.044,
    0.004,
    0.004
  );
  for (const side of [-1, 1]) {
    const cowl = new THREE.Mesh(intakeOuterGeo, mats.trimMat);
    cowl.position.set(side * 1.025, 0.52, 0.62);
    const cavity = new THREE.Mesh(intakeCavityGeo, mats.wheelWellMat);
    cavity.position.set(side * 1.055, 0.52, 0.60);
    const blade = new THREE.Mesh(intakeBladeGeo, rubyAccentMat);
    blade.position.set(side * 1.072, 0.52, 0.36);
    bodyGroup.add(cowl, cavity, blade);
  }

  // Elevated GT rear wing on twin slim pylons with ruby-red endplate accents
  addSculptedGtWing(res, bodyGroup, {
    width: 2.02,
    y: 1.03,
    z: 1.96,
    chord: 0.30,
    deckY: 0.78,
    pylonX: 0.56,
    wingMat: mats.solidPaintMat,
    strutMat: mats.trimMat,
    accentMat: rubyAccentMat,
    edgeMat,
    tiltRad: 0.06,
  });

  // Integrated 3D 6-fin rear aero diffuser + ruby trim lip + flush symmetrical chamfered stainless exhausts
  addRearDiffuserCutout(res, bodyGroup, {
    width: 1.62,
    height: 0.168,
    y: 0.18,
    z: 2.185,
    finXs: [-0.68, -0.44, -0.26, 0.26, 0.44, 0.68],
    housingMat: mats.wheelWellMat,
    finMat: mats.trimMat,
    accentMat: rubyAccentMat,
  });

  const exhaustAnchors: BuiltCarAnchor[] = [
    { x: -0.13, y: 0.255, z: 2.195 },
    { x: 0.13, y: 0.255, z: 2.195 },
  ];
  addSculptedExhausts(res, bodyGroup, exhaustAnchors, mats.stainlessMat, mats.wheelWellMat, 0.050, 0.14);

  // Recessed 3D dark bezel frames framing rear LED light-bar & front nose intake (keeps continuous LED bar unobstructed)
  addRecessedFrameXY(res, bodyGroup, 1.72, 0.125, 0.022, 0.03, mats.trimMat, 0, 0.575, 2.186);
  addRecessedFrameXY(res, bodyGroup, 1.52, 0.14, 0.018, 0.022, mats.trimMat, 0, 0.24, -2.244);

  addSculptedMirrors(res, bodyGroup, mats.solidPaintMat, mats.trimMat, 0.91, 0.78, -0.44);

  buildFourSculptedWheels(
    res,
    wheelsGroup,
    {
      frontHalfTrack: 1.01,
      rearHalfTrack: 1.04,
      frontAxleZ: -1.36,
      rearAxleZ: 1.34,
      frontRadius: 0.35,
      rearRadius: 0.375,
      frontWidth: 0.35,
      rearWidth: 0.41,
      rimColor: 0x6b7c93,
      spokeColor: 0x526278,
      spokeCount: 6,
      dishDepth: 0.064,
      caliperColor: 0xe11d48,
      wheelFaceTex: mats.wheelFaceTex,
      tireTreadTex: mats.tireTreadTex,
    },
    frontSteerPivots,
    wheelSpinPivots
  );

  return {
    frontLightMat: mats.frontLightMat,
    rearLightMat: mats.rearLightMat,
    wheelRadius: 0.365,
    rearHalfTrack: 1.04,
    rearAxleZ: 1.34,
    bounds: { width: 2.14, height: 1.11, length: 4.46, minZ: -2.26, maxZ: 2.20 },
    taillightAnchors: [
      { x: -0.64, y: 0.585, z: 2.24 },
      { x: 0.64, y: 0.585, z: 2.24 },
    ],
    exhaustAnchors,
  };
}

// ==================== PLAYER VEHICLE FACTORY ENTRYPOINT ====================

export function createStylizedCarModel(
  vehicleId: PlayableVehicleId,
  _toonGradient?: THREE.DataTexture,
  _outlineMat?: THREE.MeshBasicMaterial
): BuiltCarModel {
  const res: BuildResources = { geos: [], mats: [], texs: [] };
  const bodyGroup = new THREE.Group();
  const wheelsGroup = new THREE.Group();
  const frontSteerPivots: THREE.Group[] = [];
  const wheelSpinPivots: THREE.Group[] = [];
  const taillightMats: THREE.MeshBasicMaterial[] = [];
  const taillightEmissiveMats: THREE.MeshStandardMaterial[] = [];

  let built: BuiltCarSubResult;

  switch (vehicleId) {
    case 'vulcan':
      built = buildVulcanV6(
        res,
        bodyGroup,
        wheelsGroup,
        frontSteerPivots,
        wheelSpinPivots,
        taillightMats,
        taillightEmissiveMats
      );
      break;
    case 'blackbird':
      built = buildBlackbirdV8(
        res,
        bodyGroup,
        wheelsGroup,
        frontSteerPivots,
        wheelSpinPivots,
        taillightMats,
        taillightEmissiveMats
      );
      break;
    case 'champs':
      built = buildChamps53(
        res,
        bodyGroup,
        wheelsGroup,
        frontSteerPivots,
        wheelSpinPivots,
        taillightMats,
        taillightEmissiveMats
      );
      break;
    case 'chrono':
      built = buildChrono85(
        res,
        bodyGroup,
        wheelsGroup,
        frontSteerPivots,
        wheelSpinPivots,
        taillightMats,
        taillightEmissiveMats
      );
      break;
    case 'shadow':
      built = buildShadow2000(
        res,
        bodyGroup,
        wheelsGroup,
        frontSteerPivots,
        wheelSpinPivots,
        taillightMats,
        taillightEmissiveMats
      );
      break;
    case 'torino':
    default:
      built = buildTorinoTurbo(
        res,
        bodyGroup,
        wheelsGroup,
        frontSteerPivots,
        wheelSpinPivots,
        taillightMats,
        taillightEmissiveMats
      );
      break;
  }

  const dispose = () => {
    for (let i = 0; i < res.geos.length; i++) res.geos[i].dispose();
    for (let i = 0; i < res.mats.length; i++) res.mats[i].dispose();
    for (let i = 0; i < res.texs.length; i++) res.texs[i].dispose();
    res.geos.length = 0;
    res.mats.length = 0;
    res.texs.length = 0;
  };

  return {
    vehicleId,
    bodyGroup,
    wheelsGroup,
    frontSteerPivots,
    wheelSpinPivots,
    taillightMats,
    taillightEmissiveMats,
    ...built,
    dispose,
  };
}

// ==================== SHARED SCULPTED NPC HULL BUILDERS (ZERO BoxGeometry) ====================

const NPC_HATCH_STATIONS: readonly HullStation[] = [
  { z: -1.94, yBottom: 0.22, xBottom: 0.74, yWaist: 0.44, xWaist: 0.84, yBelt: 0.62, xBelt: 0.80, yRoof: 0.62, xRoof: 0.64, yCenter: 0.64, lowerTrim: true },
  { z: -1.70, yBottom: 0.23, xBottom: 0.84, yWaist: 0.54, xWaist: 0.94, yBelt: 0.74, xBelt: 0.90, yRoof: 0.74, xRoof: 0.72, yCenter: 0.77, lowerTrim: true },
  { z: -0.92, yBottom: 0.24, xBottom: 0.86, yWaist: 0.56, xWaist: 0.96, yBelt: 0.82, xBelt: 0.92, yRoof: 0.83, xRoof: 0.75, yCenter: 0.855, lowerTrim: true },
  { z: -0.44, yBottom: 0.24, xBottom: 0.86, yWaist: 0.57, xWaist: 0.96, yBelt: 0.84, xBelt: 0.92, yRoof: 1.28, xRoof: 0.66, yCenter: 1.31, isGlassFront: true, lowerTrim: true },
  { z: 0.94,  yBottom: 0.24, xBottom: 0.86, yWaist: 0.58, xWaist: 0.96, yBelt: 0.85, xBelt: 0.92, yRoof: 1.27, xRoof: 0.65, yCenter: 1.30, isGlassSide: true, lowerTrim: true },
  { z: 1.66,  yBottom: 0.25, xBottom: 0.84, yWaist: 0.56, xWaist: 0.94, yBelt: 0.86, xBelt: 0.89, yRoof: 0.87, xRoof: 0.72, yCenter: 0.89, isGlassRear: true, lowerTrim: true },
  { z: 1.94,  yBottom: 0.26, xBottom: 0.78, yWaist: 0.50, xWaist: 0.88, yBelt: 0.74, xBelt: 0.84, yRoof: 0.74, xRoof: 0.68, yCenter: 0.76, lowerTrim: true },
];

const NPC_SEDAN_STATIONS: readonly HullStation[] = [
  { z: -2.06, yBottom: 0.22, xBottom: 0.76, yWaist: 0.44, xWaist: 0.86, yBelt: 0.62, xBelt: 0.82, yRoof: 0.62, xRoof: 0.64, yCenter: 0.64, lowerTrim: true },
  { z: -1.80, yBottom: 0.23, xBottom: 0.86, yWaist: 0.54, xWaist: 0.96, yBelt: 0.74, xBelt: 0.92, yRoof: 0.74, xRoof: 0.74, yCenter: 0.77, lowerTrim: true },
  { z: -0.76, yBottom: 0.24, xBottom: 0.88, yWaist: 0.56, xWaist: 0.97, yBelt: 0.82, xBelt: 0.93, yRoof: 0.83, xRoof: 0.76, yCenter: 0.855, lowerTrim: true },
  { z: -0.26, yBottom: 0.24, xBottom: 0.88, yWaist: 0.57, xWaist: 0.97, yBelt: 0.84, xBelt: 0.93, yRoof: 1.26, xRoof: 0.66, yCenter: 1.29, isGlassFront: true, lowerTrim: true },
  { z: 0.68,  yBottom: 0.24, xBottom: 0.88, yWaist: 0.58, xWaist: 0.97, yBelt: 0.85, xBelt: 0.93, yRoof: 1.26, xRoof: 0.65, yCenter: 1.29, isGlassSide: true, lowerTrim: true },
  { z: 1.20,  yBottom: 0.24, xBottom: 0.88, yWaist: 0.58, xWaist: 0.97, yBelt: 0.85, xBelt: 0.92, yRoof: 0.86, xRoof: 0.75, yCenter: 0.88, isGlassRear: true, lowerTrim: true },
  { z: 1.92,  yBottom: 0.25, xBottom: 0.84, yWaist: 0.56, xWaist: 0.94, yBelt: 0.82, xBelt: 0.89, yRoof: 0.82, xRoof: 0.73, yCenter: 0.84, lowerTrim: true },
  { z: 2.06,  yBottom: 0.27, xBottom: 0.78, yWaist: 0.50, xWaist: 0.88, yBelt: 0.75, xBelt: 0.84, yRoof: 0.75, xRoof: 0.68, yCenter: 0.77, lowerTrim: true },
];

const NPC_COUPE_STATIONS: readonly HullStation[] = [
  { z: -2.22, yBottom: 0.19, xBottom: 0.82, yWaist: 0.40, xWaist: 0.92, yBelt: 0.56, xBelt: 0.88, yRoof: 0.56, xRoof: 0.68, yCenter: 0.58, lowerTrim: true },
  { z: -1.88, yBottom: 0.20, xBottom: 0.90, yWaist: 0.50, xWaist: 1.01, yBelt: 0.70, xBelt: 0.96, yRoof: 0.70, xRoof: 0.76, yCenter: 0.725, lowerTrim: true },
  { z: -0.82, yBottom: 0.21, xBottom: 0.92, yWaist: 0.54, xWaist: 1.02, yBelt: 0.78, xBelt: 0.97, yRoof: 0.79, xRoof: 0.78, yCenter: 0.815, lowerTrim: true },
  { z: -0.22, yBottom: 0.21, xBottom: 0.92, yWaist: 0.56, xWaist: 1.02, yBelt: 0.80, xBelt: 0.96, yRoof: 1.18, xRoof: 0.64, yCenter: 1.21, isGlassFront: true, lowerTrim: true },
  { z: 0.64,  yBottom: 0.22, xBottom: 0.93, yWaist: 0.58, xWaist: 1.04, yBelt: 0.83, xBelt: 0.98, yRoof: 1.17, xRoof: 0.62, yCenter: 1.20, isGlassSide: true, lowerTrim: true },
  { z: 1.54,  yBottom: 0.23, xBottom: 0.92, yWaist: 0.58, xWaist: 1.04, yBelt: 0.84, xBelt: 0.97, yRoof: 0.85, xRoof: 0.75, yCenter: 0.87, isGlassRear: true, lowerTrim: true },
  { z: 2.04,  yBottom: 0.25, xBottom: 0.88, yWaist: 0.55, xWaist: 1.00, yBelt: 0.80, xBelt: 0.93, yRoof: 0.80, xRoof: 0.72, yCenter: 0.82, lowerTrim: true },
  { z: 2.22,  yBottom: 0.28, xBottom: 0.82, yWaist: 0.50, xWaist: 0.94, yBelt: 0.74, xBelt: 0.88, yRoof: 0.74, xRoof: 0.68, yCenter: 0.76, lowerTrim: true },
];

const NPC_NEMESIS_STATIONS: readonly HullStation[] = [
  { z: -2.32, yBottom: 0.17, xBottom: 0.84, yWaist: 0.36, xWaist: 0.96, yBelt: 0.52, xBelt: 0.90, yRoof: 0.52, xRoof: 0.68, yCenter: 0.54, lowerTrim: true },
  { z: -1.94, yBottom: 0.18, xBottom: 0.94, yWaist: 0.48, xWaist: 1.08, yBelt: 0.66, xBelt: 1.02, yRoof: 0.66, xRoof: 0.78, yCenter: 0.69, lowerTrim: true },
  { z: -0.96, yBottom: 0.19, xBottom: 0.96, yWaist: 0.52, xWaist: 1.08, yBelt: 0.75, xBelt: 1.00, yRoof: 0.76, xRoof: 0.78, yCenter: 0.79, lowerTrim: true },
  { z: -0.26, yBottom: 0.19, xBottom: 0.96, yWaist: 0.54, xWaist: 1.08, yBelt: 0.78, xBelt: 0.99, yRoof: 1.15, xRoof: 0.62, yCenter: 1.18, isGlassFront: true, lowerTrim: true },
  { z: 0.62,  yBottom: 0.20, xBottom: 0.98, yWaist: 0.57, xWaist: 1.12, yBelt: 0.82, xBelt: 1.04, yRoof: 1.14, xRoof: 0.60, yCenter: 1.17, isGlassSide: true, lowerTrim: true },
  { z: 1.62,  yBottom: 0.22, xBottom: 0.98, yWaist: 0.59, xWaist: 1.12, yBelt: 0.84, xBelt: 1.04, yRoof: 0.85, xRoof: 0.76, yCenter: 0.87, isGlassRear: true, lowerTrim: true },
  { z: 2.12,  yBottom: 0.24, xBottom: 0.94, yWaist: 0.56, xWaist: 1.07, yBelt: 0.80, xBelt: 0.99, yRoof: 0.80, xRoof: 0.74, yCenter: 0.82, lowerTrim: true },
  { z: 2.32,  yBottom: 0.27, xBottom: 0.88, yWaist: 0.51, xWaist: 1.00, yBelt: 0.74, xBelt: 0.93, yRoof: 0.74, xRoof: 0.70, yCenter: 0.76, lowerTrim: true },
];

export function createNpcSculptedHullGeometry(
  kind: NpcHullKind,
  dummyMaterials: SculptedHullMaterials
): { geometry: THREE.BufferGeometry; edgesGeometry: THREE.EdgesGeometry } {
  const stations =
    kind === 'hatch'
      ? NPC_HATCH_STATIONS
      : kind === 'sedan'
        ? NPC_SEDAN_STATIONS
        : kind === 'nemesis'
          ? NPC_NEMESIS_STATIONS
          : NPC_COUPE_STATIONS;

  const built = buildSculptedHull(stations, dummyMaterials, {
    creaseAngleDeg: kind === 'nemesis' || kind === 'coupe' ? 30 : 28,
    edgeThresholdDeg: 32,
    frontCapMatIdx: 2,
    rearCapMatIdx: 2,
  });
  return {
    geometry: built.geometry,
    edgesGeometry: built.edgesGeometry,
  };
}

export function createSculptedSpoilerGeometry(width: number, chord = 0.28): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-chord * 0.52, -0.014);
  shape.lineTo(-chord * 0.2, 0.024);
  shape.lineTo(chord * 0.36, 0.018);
  shape.lineTo(chord * 0.52, -0.008);
  shape.lineTo(chord * 0.1, -0.022);
  shape.closePath();

  const depth = Math.max(0.05, width - 0.016);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSize: 0.006,
    bevelThickness: 0.008,
    bevelSegments: 1,
  });
  geo.rotateY(-Math.PI * 0.5);
  geo.translate(depth * 0.5, 0, 0);
  geo.computeVertexNormals();
  return geo;
}
