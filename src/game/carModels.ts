import * as THREE from 'three';
import { PlayableVehicleId } from './playableCars';
import {
  getCarTextureSet,
  getSharedCarbonTextures,
  OpticalDecalId,
} from './carTextures';
import {
  buildCarMicroDetails,
  createAirfoilShape,
  createBeveledBox,
  createBeveledPart,
  createBrakeCaliperGeometry,
  createDiffuserFinShape,
  createSculptedWheelArch,
  createTeardropMirrorShape,
  createWingEndplateShape,
  createWingPylonShape,
  getBrakeRotorTextures,
  getExhaustTipTexture,
  getMuscleTireSidewallTexture,
  getOpticalTextureSetForDecalId,
} from './carComponents';
import {
  applyOpticalDecal,
  BodyControlStation,
  BodyWheelArchSpec,
  buildCabinGreenhouse,
  buildDecalTargetMesh,
  buildDoorHandles,
  buildLoftedChassis,
  buildSculptedBody,
  buildSideMirrors,
  buildSolidExhaustPipe,
  computeRakeCompensatedArchCenterY,
  computeRakeCompensatedArchCenterZ,
  computeWheelFitment,
  createDecalOrientation,
  createGlassMaterial,
  createLensCoverMaterial,
  finalizeCreasedGeometry,
  HullSurfaceSampler,
  LoftedChassisSection,
  mergeStaticByMaterial,
  OpticalDecalOptions,
  safeMergeGeometries,
  SideIntakeSpec,
  StaticMeshEntry,
} from './carModularBuilder';

// ==================== PUBLIC CONTRACTS (100% COMPATIBLE WITH renderer3d.ts) ====================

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

export interface WheelFootprintSpec {
  x: number;
  z: number;
  width: number;
  radius: number;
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
  wheelFootprints: [WheelFootprintSpec, WheelFootprintSpec, WheelFootprintSpec, WheelFootprintSpec];
  bounds: BuiltCarBounds;
  taillightAnchors: [BuiltCarAnchor, BuiltCarAnchor];
  exhaustAnchors: BuiltCarAnchor[];
  taillightMats: THREE.MeshBasicMaterial[];
  frontLightMat: THREE.MeshStandardMaterial;
  rearLightMat: THREE.MeshStandardMaterial;
  taillightEmissiveMats: THREE.MeshStandardMaterial[];
  contactShadowMesh: THREE.Mesh;
  contactShadowMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

export interface HullStation {
  z: number;
  yBottom: number;
  xBottom: number;
  yWaist: number;
  xWaist: number;
  yBelt: number;
  xBelt: number;
  yRoof: number;
  xRoof: number;
  yCenter: number;
  isGlassFront?: boolean;
  isGlassSide?: boolean;
  isGlassRear?: boolean;
  lowerTrim?: boolean;
  topAccent?: boolean;
}

export interface WheelArchSpec {
  frontAxleZ: number;
  rearAxleZ: number;
  frontRadius: number;
  rearRadius: number;
  archClearance?: number;
  wellInsetX?: number;
  frontCenterY?: number;
  rearCenterY?: number;
  frontCenterZ?: number;
  rearCenterZ?: number;
  flareStyle?: 'box' | 'smooth';
  frontFlareOut?: number;
  rearFlareOut?: number;
}

export interface CarStanceSpec {
  forwardRakeDeg: number;
  frontCamberDeg: number;
  rearCamberDeg: number;
  flareStyle: 'box' | 'smooth';
  frontFlareOut: number;
  rearFlareOut: number;
}

export interface DloProfileSpec {
  style: PlayableVehicleId;
  insetDepth?: number;
  cokeBottleTaper?: number;
  rockerTuck?: number;
  doorCrown?: number;
  hasChromeBead?: boolean;
}

export interface SculptedHullMaterials {
  paint: THREE.Material;
  glass: THREE.Material;
  trim: THREE.Material;
  accent?: THREE.Material;
  side?: THREE.Material;
  front?: THREE.Material;
  rear?: THREE.Material;
  weatherseal?: THREE.Material;
  chromeTrim?: THREE.Material;
}

export interface SculptedHullOptions {
  creaseAngleDeg?: number;
  edgeThresholdDeg?: number;
  frontCapMatIdx?: number;
  rearCapMatIdx?: number;
  roundness?: number;
  splineSubdivide?: boolean;
  wheelArches?: WheelArchSpec;
  dlo?: DloProfileSpec;
}

export interface SculptedHullResult {
  geometry: THREE.BufferGeometry;
  glassGeometry?: THREE.BufferGeometry;
  edgesGeometry: THREE.EdgesGeometry;
  materials: THREE.Material[];
}

export type NpcHullKind = 'hatch' | 'sedan' | 'coupe' | 'nemesis';

export const CAR_STANCES: Record<PlayableVehicleId, CarStanceSpec> = {
  torino: {
    forwardRakeDeg: 1.7,
    frontCamberDeg: -2.2,
    rearCamberDeg: -2.6,
    flareStyle: 'box',
    frontFlareOut: 0.118,
    rearFlareOut: 0.138,
  },
  vulcan: {
    forwardRakeDeg: 2.2,
    frontCamberDeg: -2.5,
    rearCamberDeg: -2.7,
    flareStyle: 'smooth',
    frontFlareOut: 0.095,
    rearFlareOut: 0.125,
  },
  blackbird: {
    forwardRakeDeg: 2.4,
    frontCamberDeg: -1.6,
    rearCamberDeg: -1.8,
    flareStyle: 'smooth',
    frontFlareOut: 0.085,
    rearFlareOut: 0.130,
  },
  champs: {
    forwardRakeDeg: 1.3,
    frontCamberDeg: -1.8,
    rearCamberDeg: -2.6,
    flareStyle: 'smooth',
    frontFlareOut: 0.088,
    rearFlareOut: 0.155,
  },
  chrono: {
    forwardRakeDeg: 2.0,
    frontCamberDeg: -2.2,
    rearCamberDeg: -2.6,
    flareStyle: 'box',
    frontFlareOut: 0.080,
    rearFlareOut: 0.095,
  },
  shadow: {
    forwardRakeDeg: 3.1,
    frontCamberDeg: -2.8,
    rearCamberDeg: -3.4,
    flareStyle: 'smooth',
    frontFlareOut: 0.108,
    rearFlareOut: 0.165,
  },
};

// ==================== SHARED TEXTURE & MATERIAL INFRASTRUCTURE ====================

export function createCarToonGradientTexture(): THREE.DataTexture {
  // Calibrated 3-band crisp cel-shading gradient map ([85, 165, 228], NearestFilter, no mipmaps) — prevents #ffffff blowout
  const data = new Uint8Array([85, 85, 85, 255, 165, 165, 165, 255, 228, 228, 228, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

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
    ctx.fillRect(0, size * 0.3, size, size * 0.42);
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

// ==================== BAKED CONTACT SHADOW + TIRE PATCH AO & SHARED OPTICAL BLOOM SPRITES ====================

export interface ContactShadowWheelInput {
  x: number;
  z: number;
  width?: number;
  radius?: number;
}

export interface CarContactShadowResult {
  mesh: THREE.Mesh;
  texture: THREE.CanvasTexture;
  geometry: THREE.PlaneGeometry;
  material: THREE.MeshBasicMaterial;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Generates a procedural 256x256 baked contact shadow + 4 concentrated elliptical tire AO patches
 * mounted at y = 0.004 so every car sits physically grounded on the showroom turntable (zero real-time ShadowMap cost).
 */
export function createCarContactShadow(
  wheelPositions: ReadonlyArray<ContactShadowWheelInput>,
  width: number,
  length: number
): CarContactShadowResult {
  const size = 256;
  const planeW = Math.max(2.2, width * 1.58);
  const planeL = Math.max(4.4, length * 1.44);

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const cx = size * 0.5;
    const cy = size * 0.5;

    // 1. Soft diffuse rounded-rectangle chassis shadow (max ~0.78 center alpha fading smoothly to 0 at borders)
    const carPxW = (width / planeW) * size;
    const carPxL = (length / planeL) * size;
    const layers = 14;
    for (let i = 0; i < layers; i++) {
      const t = i / (layers - 1); // 0 = widest soft outer penumbra, 1 = inner core
      const scaleW = 1.24 - t * 0.44;
      const scaleL = 1.22 - t * 0.40;
      const rw = carPxW * scaleW;
      const rl = carPxL * scaleL;
      const cornerR = Math.min(rw, rl) * (0.34 - t * 0.14);
      // Cumulative alpha approaches ~0.76 cleanly across the chassis core with zero harsh step
      const layerAlpha = 0.025 + t * t * 0.145;
      ctx.fillStyle = `rgba(0, 0, 0, ${layerAlpha.toFixed(4)})`;
      drawRoundedRectPath(ctx, cx - rw * 0.5, cy - rl * 0.5, rw, rl, cornerR);
      ctx.fill();
    }

    // Subtle deep central underbody core AO
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(carPxW * 0.48, carPxL * 0.46);
    const coreGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    coreGrad.addColorStop(0.0, 'rgba(0, 0, 0, 0.24)');
    coreGrad.addColorStop(0.65, 'rgba(0, 0, 0, 0.10)');
    coreGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2. Four concentrated dark elliptical tire contact patches (alpha ~0.95) at exact tire footprints
    for (let i = 0; i < wheelPositions.length; i++) {
      const w = wheelPositions[i];
      const wx = (0.5 + w.x / planeW) * size;
      const wy = (0.5 + w.z / planeL) * size;
      const rx = Math.max(10, (((w.width ?? 0.28) * 1.16) / planeW) * size);
      const ry = Math.max(14, (((w.radius ?? 0.35) * 1.06) / planeL) * size);

      ctx.save();
      ctx.translate(wx, wy);
      ctx.scale(rx, ry);
      const tireGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      tireGrad.addColorStop(0.0, 'rgba(0, 0, 0, 0.95)');
      tireGrad.addColorStop(0.38, 'rgba(0, 0, 0, 0.80)');
      tireGrad.addColorStop(0.72, 'rgba(0, 0, 0, 0.30)');
      tireGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
      ctx.fillStyle = tireGrad;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;

  const geometry = new THREE.PlaneGeometry(planeW, planeL);
  geometry.rotateX(-Math.PI / 2);

  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    fog: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(0, 0.004, 0);
  mesh.renderOrder = 1;

  return { mesh, texture, geometry, material };
}

let sharedOpticalGlowTexture: THREE.CanvasTexture | null = null;

function getSharedOpticalGlowTexture(): THREE.CanvasTexture {
  if (sharedOpticalGlowTexture) return sharedOpticalGlowTexture;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const c = size * 0.5;
    const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    grad.addColorStop(0.16, 'rgba(255, 255, 255, 0.78)');
    grad.addColorStop(0.40, 'rgba(255, 255, 255, 0.30)');
    grad.addColorStop(0.70, 'rgba(255, 255, 255, 0.08)');
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  sharedOpticalGlowTexture = tex;
  return tex;
}

interface OpticalBloomSpriteSpec {
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleY: number;
  color: number;
  opacity?: number;
}

function addOpticalBloomSprites(
  res: BuildResources,
  pitchGroup: THREE.Group,
  specs: ReadonlyArray<OpticalBloomSpriteSpec>
): void {
  const glowTex = getSharedOpticalGlowTexture();
  const matCache = new Map<string, THREE.SpriteMaterial>();

  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    const opacity = s.opacity ?? 0.36;
    const key = `${s.color}_${opacity.toFixed(2)}`;
    let mat = matCache.get(key);
    if (!mat) {
      mat = trackMat(
        res,
        new THREE.SpriteMaterial({
          map: glowTex,
          color: s.color,
          blending: THREE.AdditiveBlending,
          transparent: true,
          opacity,
          depthWrite: false,
          fog: false,
        })
      );
      matCache.set(key, mat);
    }
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(s.x, s.y, s.z);
    sprite.scale.set(s.scaleX, s.scaleY, 1);
    sprite.renderOrder = 4;
    pitchGroup.add(sprite);
  }
}

interface BuildResources {
  geos: THREE.BufferGeometry[];
  mats: THREE.Material[];
  texs: THREE.Texture[];
}

function trackGeo<T extends THREE.BufferGeometry>(res: BuildResources, g: T): T {
  res.geos.push(g);
  return g;
}

function trackMat<T extends THREE.Material>(res: BuildResources, m: T): T {
  res.mats.push(m);
  return m;
}

interface CarMaterialPalette {
  topMat: THREE.MeshStandardMaterial;
  sideMat: THREE.MeshStandardMaterial;
  frontLightMat: THREE.MeshStandardMaterial;
  rearLightMat: THREE.MeshStandardMaterial;
  solidPaintMat: THREE.MeshStandardMaterial;
  glassMat: THREE.MeshPhysicalMaterial;
  lensCoverMat: THREE.MeshPhysicalMaterial;
  weathersealMat: THREE.MeshStandardMaterial;
  wheelWellMat: THREE.MeshStandardMaterial;
  opticalHousingMat: THREE.MeshStandardMaterial;
  interiorTubMat: THREE.MeshStandardMaterial;
  interiorDashMat: THREE.MeshStandardMaterial;
  interiorSeatMat: THREE.MeshStandardMaterial;
  carbonMat: THREE.MeshStandardMaterial;
  chromeMat: THREE.MeshStandardMaterial;
  mirrorChromeMat: THREE.MeshStandardMaterial;
  silverBlowerMat: THREE.MeshStandardMaterial;
  glossBlackMat: THREE.MeshStandardMaterial;
  intercoolerMat: THREE.MeshStandardMaterial;
  exhaustMetalMat: THREE.MeshStandardMaterial;
  exhaustBurntMat: THREE.MeshStandardMaterial;
  exhaustBoreMat: THREE.MeshBasicMaterial;
  headlightEmitMat: THREE.MeshStandardMaterial;
  rallyYellowEmitMat: THREE.MeshStandardMaterial;
  rallyWhiteEmitMat: THREE.MeshStandardMaterial;
  amberEmitMat: THREE.MeshStandardMaterial;
  taillightEmitMat: THREE.MeshStandardMaterial;
  cyanEmitMat: THREE.MeshStandardMaterial;
  gaugeCyanMat: THREE.MeshBasicMaterial;
  gaugeAmberMat: THREE.MeshBasicMaterial;
  graphitePillarMat: THREE.MeshStandardMaterial;
  crimsonMat: THREE.MeshStandardMaterial;
  brightButterflyRedMat: THREE.MeshStandardMaterial;
  wheelFaceTex: THREE.CanvasTexture;
  tireTreadTex: THREE.CanvasTexture;
}

function createCarMaterialPalette(
  res: BuildResources,
  carId: PlayableVehicleId,
  opts: {
    solidColor: number;
    roughness?: number;
    metalness?: number;
    clearcoat?: number;
    clearcoatRoughness?: number;
    envMapIntensity?: number;
    headlightColor?: number;
  }
): CarMaterialPalette {
  const texSet = getCarTextureSet(carId);
  const carbonTex = getSharedCarbonTextures();

  // Locked automotive PBR presets calibrated for dark nocturnal studio PMREM (zero white wash / chrome blowout):
  const isChrono = carId === 'chrono';
  const isDarkCar = carId === 'shadow' || carId === 'blackbird';
  const bodyRoughness = opts.roughness ?? (isChrono ? 0.34 : isDarkCar ? 0.44 : 0.38);
  const bodyMetalness = opts.metalness ?? (isChrono ? 0.55 : isDarkCar ? 0.10 : 0.12);
  const bodyClearcoat = opts.clearcoat ?? (isChrono ? 0.18 : isDarkCar ? 0.22 : 0.32);
  const bodyClearcoatRoughness = opts.clearcoatRoughness ?? (isChrono ? 0.26 : isDarkCar ? 0.28 : 0.22);
  const bodyEnv = opts.envMapIntensity ?? (isChrono ? 0.35 : isDarkCar ? 0.22 : 0.28);
  const subtleNormalScale = new THREE.Vector2(0.30, 0.30);

  const mkPhys = (p: THREE.MeshPhysicalMaterialParameters) =>
    trackMat(
      res,
      new THREE.MeshPhysicalMaterial({
        fog: false,
        ...p,
      })
    );

  const mkStd = (p: THREE.MeshStandardMaterialParameters) =>
    trackMat(
      res,
      new THREE.MeshStandardMaterial({
        fog: false,
        ...p,
      })
    );

  const mkBasic = (p: THREE.MeshBasicMaterialParameters) =>
    trackMat(res, new THREE.MeshBasicMaterial({ fog: false, ...p }));

  const topMat = mkPhys({
    color: 0xffffff,
    map: texSet.top,
    bumpMap: texSet.topBump,
    bumpScale: 0.004,
    roughnessMap: texSet.topRoughness,
    roughness: 1.0,
    metalness: bodyMetalness,
    clearcoat: bodyClearcoat,
    clearcoatRoughness: bodyClearcoatRoughness,
    envMapIntensity: bodyEnv,
  });

  const sideMat = mkPhys({
    color: 0xffffff,
    map: texSet.side,
    bumpMap: texSet.sideBump,
    bumpScale: 0.004,
    roughnessMap: texSet.sideRoughness,
    roughness: 1.0,
    metalness: bodyMetalness,
    clearcoat: bodyClearcoat,
    clearcoatRoughness: bodyClearcoatRoughness,
    envMapIntensity: bodyEnv,
  });

  const frontLightMat = mkPhys({
    color: 0xffffff,
    map: texSet.front,
    normalMap: texSet.frontNormal,
    normalScale: subtleNormalScale,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: texSet.frontEmissive,
    emissiveIntensity: 1.4,
    roughness: bodyRoughness,
    metalness: bodyMetalness,
    clearcoat: bodyClearcoat,
    clearcoatRoughness: bodyClearcoatRoughness,
    envMapIntensity: bodyEnv,
  });

  const rearLightMat = mkPhys({
    color: 0xffffff,
    map: texSet.rear,
    normalMap: texSet.rearNormal,
    normalScale: subtleNormalScale,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: texSet.rearEmissive,
    emissiveIntensity: 1.4,
    roughness: bodyRoughness,
    metalness: bodyMetalness,
    clearcoat: bodyClearcoat,
    clearcoatRoughness: bodyClearcoatRoughness,
    envMapIntensity: bodyEnv,
  });

  const solidPaintMat = mkPhys({
    color: opts.solidColor,
    roughness: bodyRoughness,
    metalness: bodyMetalness,
    clearcoat: bodyClearcoat,
    clearcoatRoughness: bodyClearcoatRoughness,
    envMapIntensity: bodyEnv,
  });

  // Clean polished dark solid automotive glass & flush clear polycarbonate lens cover
  const glassMat = createGlassMaterial((m) => trackMat(res, m), texSet.glass);
  const lensCoverMat = createLensCoverMaterial((m) => trackMat(res, m));

  // Sharp matte-black rubber weatherseal trim (#07090e), deep matte #05070b wheel wells & optical housing
  const weathersealMat = mkStd({ color: 0x07090e, roughness: 0.90, metalness: 0.04, envMapIntensity: 0.15 });
  const wheelWellMat = mkStd({ color: 0x05070b, roughness: 0.96, metalness: 0.02, envMapIntensity: 0.06 });
  const opticalHousingMat = mkStd({
    color: 0x06090f,
    roughness: 0.88,
    metalness: 0.05,
    envMapIntensity: 0.14,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const interiorTubMat = mkStd({ color: 0x080b12, roughness: 0.92, metalness: 0.05, envMapIntensity: 0.12 });
  const interiorDashMat = mkStd({ color: 0x161d28, roughness: 0.82, metalness: 0.08, envMapIntensity: 0.14 });
  const interiorSeatMat = mkStd({ color: 0x1f2837, roughness: 0.84, metalness: 0.06, envMapIntensity: 0.14 });

  // Authentic dark satin woven carbon fiber (#12161e appearance — NEVER pale gray!)
  const carbonMat = mkStd({
    color: 0x86909e,
    map: carbonTex.map,
    roughnessMap: carbonTex.roughnessMap,
    roughness: 0.46,
    metalness: 0.16,
    envMapIntensity: 0.22,
  });

  // Controlled metallic chrome, brushed aluminum & darker billet blower steel (#7b8796 — zero white glare!)
  const chromeMat = mkStd({ color: 0xaab4c2, roughness: 0.22, metalness: 0.85, envMapIntensity: 0.48 });
  const mirrorChromeMat = mkStd({ color: 0xb6c0ce, roughness: 0.20, metalness: 0.88, envMapIntensity: 0.50 });
  const silverBlowerMat = mkStd({ color: 0x7b8796, roughness: 0.34, metalness: 0.72, envMapIntensity: 0.35 });

  // Deep satin-black trim for Blackbird bumpers, flush optical bezels & wing pylons
  const glossBlackMat = mkStd({
    color: 0x0d111a,
    roughness: 0.34,
    metalness: 0.16,
    envMapIntensity: 0.24,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  // Discreet brushed steel-gray intercooler core
  const intercoolerMat = mkStd({ color: 0x677486, roughness: 0.42, metalness: 0.68, envMapIntensity: 0.34 });

  // Solid brushed metallic exhaust & burnt titanium rolled-lip textures (globally cached in carComponents.ts) + matte #050507 bore
  const exhaustMetalMat = mkStd({
    color: 0xffffff,
    map: getExhaustTipTexture('chrome'),
    roughness: 0.20,
    metalness: 0.88,
    envMapIntensity: 0.56,
  });
  const exhaustBurntMat = mkStd({
    color: 0xffffff,
    map: getExhaustTipTexture('titanium'),
    roughness: 0.22,
    metalness: 0.88,
    envMapIntensity: 0.58,
  });
  const exhaustBoreMat = mkBasic({ color: 0x050507 });

  // Vivid high-clarity emissive optics (emissiveIntensity: 2.6 headlights/taillights, 2.8 Torino rally spotlights)
  const hlHex = opts.headlightColor ?? 0xf8fbff;
  const headlightEmitMat = mkStd({
    color: hlHex,
    emissive: new THREE.Color(hlHex),
    emissiveIntensity: 2.6,
    roughness: 0.14,
    metalness: 0.04,
  });
  const rallyYellowEmitMat = mkStd({
    color: 0xffe44d,
    emissive: new THREE.Color(0xffd224),
    emissiveIntensity: 2.8,
    roughness: 0.16,
    metalness: 0.04,
  });
  const rallyWhiteEmitMat = mkStd({
    color: 0xfff7d6,
    emissive: new THREE.Color(0xffeaa0),
    emissiveIntensity: 2.8,
    roughness: 0.14,
    metalness: 0.04,
  });
  const amberEmitMat = mkStd({
    color: 0xffb800,
    emissive: new THREE.Color(0xff9d00),
    emissiveIntensity: 2.4,
    roughness: 0.18,
    metalness: 0.04,
  });
  const taillightEmitMat = mkStd({
    color: 0xe61919,
    emissive: new THREE.Color(0xff1424),
    emissiveIntensity: 2.6,
    roughness: 0.16,
    metalness: 0.04,
  });
  const cyanEmitMat = mkStd({
    color: 0x38e8ff,
    emissive: new THREE.Color(0x18dcff),
    emissiveIntensity: 2.4,
    roughness: 0.16,
    metalness: 0.04,
  });

  const gaugeCyanMat = mkBasic({ color: 0x164e63 });
  const gaugeAmberMat = mkBasic({ color: 0x5a340e });

  // Contrasting dark-graphite canopy frame for Shadow-2000 & vivid racing crimson (#e61919) aero accents
  const graphitePillarMat = mkStd({ color: 0x263042, roughness: 0.38, metalness: 0.24, envMapIntensity: 0.28 });
  const crimsonMat = mkStd({ color: 0xe61919, roughness: 0.36, metalness: 0.14, envMapIntensity: 0.26 });

  // Vivid racing red (#e61919) circular throttle butterflies inside Blackbird's V8 blower mouth
  const brightButterflyRedMat = mkStd({
    color: 0xe61919,
    emissive: new THREE.Color(0x6e0606),
    emissiveIntensity: 0.65,
    roughness: 0.30,
    metalness: 0.18,
  });

  return {
    topMat,
    sideMat,
    frontLightMat,
    rearLightMat,
    solidPaintMat,
    glassMat,
    lensCoverMat,
    weathersealMat,
    wheelWellMat,
    opticalHousingMat,
    interiorTubMat,
    interiorDashMat,
    interiorSeatMat,
    carbonMat,
    chromeMat,
    mirrorChromeMat,
    silverBlowerMat,
    glossBlackMat,
    intercoolerMat,
    exhaustMetalMat,
    exhaustBurntMat,
    exhaustBoreMat,
    headlightEmitMat,
    rallyYellowEmitMat,
    rallyWhiteEmitMat,
    amberEmitMat,
    taillightEmitMat,
    cyanEmitMat,
    gaugeCyanMat,
    gaugeAmberMat,
    graphitePillarMat,
    crimsonMat,
    brightButterflyRedMat,
    wheelFaceTex: texSet.wheelFace,
    tireTreadTex: texSet.tireTread,
  };
}

// ==================== TRUE OPEN HOLLOW 3D WHEELS + DEEP-DISH BARRELS + ROUNDED-SHOULDER TIRES ====================

type RimSpokeStyle =
  | 'jdm6'
  | 'rally10'
  | 'classic5'
  | 'muscle5'
  | 'nascarSteel'
  | 'halibrand'
  | 'turbofan'
  | 'centerlock'
  | 'turbine12'
  | 'twinY5'
  | 'f40Star';

interface WheelSetupSpec {
  frontAxleZ: number;
  rearAxleZ: number;
  frontHalfTrack: number;
  rearHalfTrack: number;
  frontRadius: number;
  rearRadius: number;
  frontWidth: number;
  rearWidth: number;
  frontCamberDeg: number;
  rearCamberDeg: number;
  caliperColor: number;
  lipColor: number;
  spokeColor: number;
  spokeStyle: RimSpokeStyle;
  /** Rim-to-tire radius ratio (default 0.67; lower e.g. 0.61 gives meatier Group B rally sidewall profile) */
  rimRatio?: number;
  /** Extra deep-dish recess depth (m) for wide outer metallic barrel lip */
  extraDish?: number;
  /** Painted enamel rally wheel finish (crisp white OZ wheels on Torino) instead of bare chrome */
  spokePaintedFinish?: boolean;
  /** Optional dark matte-charcoal inner web (authentic Porsche Fuchs 5-spoke center for Champs-53) */
  hubCenterColor?: number;
  /** Prominent motorsport center-lock hex nut color (e.g. racing red on Shadow-2000) */
  centerLockColor?: number;
  /** Thin accent pinstripe around outer rim lip (cyan on Chrono, racing red on Shadow & Blackbird) */
  lipStripeColor?: number;
  /** Optional explicit spoke/lip PBR overrides for metallic alloy tuning */
  spokeMetalness?: number;
  spokeRoughness?: number;
  lipMetalness?: number;
  lipRoughness?: number;
  /** Render the 5 wheel lug nuts in contrasting chrome (lipMat) for dark NASCAR steelies */
  chromeLugNuts?: boolean;
  /** Vintage Le Mans 3-ear silver knock-off spinner hub (Halibrand GT40 wheels on SHADOW-2000) */
  knockOffSpinner?: boolean;
  /** Subtle white motorsport radial sidewall lettering (Blackbird V8) */
  whiteSidewallLetters?: boolean;
  /** Optional explicit tire PBR overrides */
  tireRoughness?: number;
  tireMetalness?: number;
}

/**
 * Builds a realistic rounded-shoulder radial pneumatic tire via 18-point LatheGeometry (32 segments)
 * with curved sidewall bulge, smooth multi-step rounded shoulders, gentle tread crown, and open center bore.
 */
function buildHollowTireGeometry(r: number, w: number, rimR: number): THREE.BufferGeometry {
  const hw = w * 0.5;
  const shoulder = Math.min(0.044, w * 0.165);
  const shMid = shoulder * 0.45;
  const wallH = Math.max(0.04, r - rimR);
  const bulgeW = hw + 0.015;

  const pts: THREE.Vector2[] = [
    new THREE.Vector2(rimR, -hw + 0.013),
    new THREE.Vector2(rimR + wallH * 0.12, -hw - 0.002),
    new THREE.Vector2(rimR + wallH * 0.38, -bulgeW + 0.002),
    new THREE.Vector2(rimR + wallH * 0.58, -bulgeW),
    new THREE.Vector2(rimR + wallH * 0.78, -hw - 0.004),
    new THREE.Vector2(r - 0.022, -hw + shMid),
    new THREE.Vector2(r - 0.007, -hw + shoulder * 0.82),
    new THREE.Vector2(r + 0.001, -hw + shoulder * 1.18),
    new THREE.Vector2(r + 0.006, 0),
    new THREE.Vector2(r + 0.001, hw - shoulder * 1.18),
    new THREE.Vector2(r - 0.007, hw - shoulder * 0.82),
    new THREE.Vector2(r - 0.022, hw - shMid),
    new THREE.Vector2(rimR + wallH * 0.78, hw + 0.004),
    new THREE.Vector2(rimR + wallH * 0.58, bulgeW),
    new THREE.Vector2(rimR + wallH * 0.38, bulgeW - 0.002),
    new THREE.Vector2(rimR + wallH * 0.12, hw + 0.002),
    new THREE.Vector2(rimR, hw - 0.013),
    new THREE.Vector2(rimR - 0.010, hw - 0.017),
    new THREE.Vector2(rimR - 0.010, -hw + 0.017),
    new THREE.Vector2(rimR, -hw + 0.013),
  ];

  const geo = new THREE.LatheGeometry(pts, 32);
  geo.rotateZ(Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a solid stepped metallic deep-dish outer rim barrel via LatheGeometry (32 segments)
 * receding deeply from the rolled outer lip down to the recessed spoke plane so studio lights
 * trace a crisp metallic reflection band all around the dish.
 */
function buildDeepDishBarrelGeometry(
  rimR: number,
  w: number,
  dishDepth: number,
  side: -1 | 1
): THREE.BufferGeometry {
  const hw = w * 0.5;
  const yOuter = hw - 0.005;
  const yDish = Math.max(-hw * 0.25, hw - dishDepth);
  const yStep = THREE.MathUtils.lerp(yOuter, yDish, 0.46);

  // Canonical +Y = outward side; contour ordered for mathematically outward-facing normals
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(rimR + 0.003, yDish),
    new THREE.Vector2(rimR + 0.006, yOuter - 0.007),
    new THREE.Vector2(rimR + 0.012, yOuter + 0.001),
    new THREE.Vector2(rimR + 0.004, yOuter + 0.007),
    new THREE.Vector2(rimR - 0.008, yOuter + 0.005),
    new THREE.Vector2(rimR - 0.016, yOuter - 0.003),
    new THREE.Vector2(rimR - 0.020, yStep + 0.005),
    new THREE.Vector2(rimR - 0.028, yStep - 0.005),
    new THREE.Vector2(rimR - 0.032, yDish),
    new THREE.Vector2(rimR + 0.003, yDish),
  ];

  const geo = new THREE.LatheGeometry(pts, 32);
  // Proper rigid rotation (+1 det): maps +Y -> +X when side = +1, +Y -> -X when side = -1
  geo.rotateZ(-side * Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a single merged 3D recessed rim spider (deeply set inside the metallic deep-dish barrel)
 * supporting all 6 automotive wheel archetypes while keeping ventilated brake rotors & calipers clearly visible.
 */
function buildRimSpokesGeometry(
  rimR: number,
  w: number,
  dishDepth: number,
  side: -1 | 1,
  style: RimSpokeStyle
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const xOuter = side * (w * 0.5 - dishDepth * 0.82);
  const xHub = side * (w * 0.5 - dishDepth * 1.32);
  const hubR = rimR * (style === 'classic5' || style === 'muscle5' ? 0.28 : 0.25);

  // Center hub barrel
  const hub = new THREE.CylinderGeometry(hubR, hubR * 1.08, 0.044, 18);
  hub.rotateZ(Math.PI * 0.5);
  hub.translate(xHub, 0, 0);
  parts.push(hub);

  // Inner concentric hub ring
  const hubRing = new THREE.TorusGeometry(hubR * 0.90, 0.0095, 6, 18);
  hubRing.rotateY(Math.PI * 0.5);
  hubRing.translate(xHub + side * 0.016, 0, 0);
  parts.push(hubRing);

  // 5 genuine 3D hexagonal lug nuts (omitted on center-lock, turbofan, halibrand knock-off, f40Star & NASCAR steelies with chrome lugs)
  if (
    style !== 'centerlock' &&
    style !== 'turbofan' &&
    style !== 'nascarSteel' &&
    style !== 'halibrand' &&
    style !== 'f40Star'
  ) {
    const lugR = hubR * 0.64;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const lug = new THREE.CylinderGeometry(0.010, 0.011, 0.022, 6);
      lug.rotateZ(Math.PI * 0.5);
      lug.translate(xHub + side * 0.022, Math.cos(a) * lugR, Math.sin(a) * lugR);
      parts.push(lug);
    }
  }

  // Helper to place a 3D concave spoke beam from rStart -> rEnd at angle a
  const addSpoke = (
    angleRad: number,
    rStart: number,
    rEnd: number,
    width: number,
    depthX: number,
    tangentialTilt = 0,
    xInner = xHub,
    xTip = xOuter
  ) => {
    const len = Math.max(0.02, rEnd - rStart);
    const beam = new THREE.BoxGeometry(depthX, len, width);
    const dx = xTip - xInner;
    const dishAngle = Math.atan2(dx, len);
    beam.rotateZ(-dishAngle);
    if (tangentialTilt !== 0) {
      beam.rotateX(tangentialTilt);
    }
    const rMid = (rStart + rEnd) * 0.5;
    const xMid = (xInner + xTip) * 0.5;
    beam.translate(xMid, rMid, 0);
    beam.rotateX(angleRad);
    parts.push(beam);
  };

  if (style === 'jdm6') {
    // Vulcan V6: 6 bold tapered concave TE37-style JDM spokes set deep inside polished barrel
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      addSpoke(a, hubR * 0.85, rimR * 0.90, 0.038, 0.025, 0, xHub, xOuter);
    }
  } else if (style === 'rally10') {
    // Torino Turbo: 10 crisp white Group B OZ multi-spokes + reinforcing inner rally ring
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      addSpoke(a, hubR * 0.86, rimR * 0.90, 0.023, 0.022, 0, xHub, xOuter);
    }
    const rallyRing = new THREE.TorusGeometry(rimR * 0.58, 0.008, 6, 24);
    rallyRing.rotateY(Math.PI * 0.5);
    rallyRing.translate((xHub + xOuter) * 0.5, 0, 0);
    parts.push(rallyRing);
  } else if (style === 'classic5') {
    // Champs-53: 5 sculpted Porsche Fuchs deep-dish petals rising cleanly from satin-black center web
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      addSpoke(a, hubR * 0.84, rimR * 0.88, 0.052, 0.024, 0, xHub, xOuter);
    }
  } else if (style === 'f40Star') {
    // Ferrari F40 Speedline 5-spoke star wheel with outer split-rim ring & crisp tapered star arms
    const outerBoltRing = new THREE.TorusGeometry(rimR * 0.88, 0.011, 6, 28);
    outerBoltRing.rotateY(Math.PI * 0.5);
    outerBoltRing.translate(xOuter - side * 0.004, 0, 0);
    parts.push(outerBoltRing);

    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      addSpoke(a, hubR * 0.78, rimR * 0.89, 0.044, 0.024, 0, xHub + side * 0.004, xOuter - side * 0.003);
    }
  } else if (style === 'muscle5') {
    // Blackbird / classic muscle: 5 chunky Torq-Thrust deep-dish spokes
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      addSpoke(a, hubR * 0.82, rimR * 0.89, 0.048, 0.028, 0, xHub, xOuter);
    }
  } else if (style === 'nascarSteel') {
    // Blackbird V8 NASCAR deep-dish stamped steel wheel (#1e293b) with 8 D-window radial webs & outer bead ring
    const steelOuterRing = new THREE.TorusGeometry(rimR * 0.84, 0.016, 8, 28);
    steelOuterRing.rotateY(Math.PI * 0.5);
    steelOuterRing.translate(xOuter - side * 0.004, 0, 0);
    parts.push(steelOuterRing);

    const steelCenterPlate = new THREE.CylinderGeometry(rimR * 0.44, rimR * 0.48, 0.022, 24);
    steelCenterPlate.rotateZ(-side * Math.PI * 0.5);
    steelCenterPlate.translate(xHub + side * 0.006, 0, 0);
    parts.push(steelCenterPlate);

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      addSpoke(a, rimR * 0.40, rimR * 0.86, 0.040, 0.022, 0, xHub + side * 0.004, xOuter - side * 0.004);
    }
  } else if (style === 'halibrand') {
    // LEMANS 64 (GT40 Le Mans): genuine 6-hole Halibrand magnesium dish with 6 circular cutouts & outer bead ring
    const haliOuterRing = new THREE.TorusGeometry(rimR * 0.85, 0.017, 8, 28);
    haliOuterRing.rotateY(Math.PI * 0.5);
    haliOuterRing.translate(xOuter - side * 0.003, 0, 0);
    parts.push(haliOuterRing);

    const haliHubDisc = new THREE.CylinderGeometry(rimR * 0.34, rimR * 0.38, 0.026, 24);
    haliHubDisc.rotateZ(-side * Math.PI * 0.5);
    haliHubDisc.translate(xHub + side * 0.006, 0, 0);
    parts.push(haliHubDisc);

    const dishShape = new THREE.Shape();
    dishShape.absarc(0, 0, rimR * 0.85, 0, Math.PI * 2, false);
    const holeDist = rimR * 0.58;
    const holeR = rimR * 0.145;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const holePath = new THREE.Path();
      holePath.absarc(Math.cos(a) * holeDist, Math.sin(a) * holeDist, holeR, 0, Math.PI * 2, true);
      dishShape.holes.push(holePath);
    }
    const haliDish = new THREE.ExtrudeGeometry(dishShape, {
      depth: 0.018,
      bevelEnabled: true,
      bevelThickness: 0.0035,
      bevelSize: 0.0035,
      bevelSegments: 1,
      curveSegments: 24,
    });
    haliDish.translate(0, 0, -0.009);
    haliDish.rotateY(Math.PI * 0.5);
    haliDish.translate((xHub + xOuter) * 0.5, 0, 0);
    parts.push(haliDish);
  } else if (style === 'turbofan' || style === 'turbine12') {
    // Chrono-85: 80s aerodynamic Turbofan slotted disc face with 16 radial cooling fins + turbine vent rings
    const outerAeroRing = new THREE.TorusGeometry(rimR * 0.84, 0.015, 8, 28);
    outerAeroRing.rotateY(Math.PI * 0.5);
    outerAeroRing.translate(xOuter, 0, 0);
    parts.push(outerAeroRing);

    const midAeroRing = new THREE.TorusGeometry(rimR * 0.48, 0.014, 8, 24);
    midAeroRing.rotateY(Math.PI * 0.5);
    midAeroRing.translate(xOuter - side * 0.006, 0, 0);
    parts.push(midAeroRing);

    // Conical aero center cap covering lug zone cleanly
    const capCone = new THREE.CylinderGeometry(hubR * 0.88, hubR * 1.48, 0.030, 20);
    capCone.rotateZ(-side * Math.PI * 0.5);
    capCone.translate(xOuter - side * 0.010, 0, 0);
    parts.push(capCone);

    // 16 pitched radial turbofan cooling fins extracting heat around the outer annulus
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      addSpoke(a, rimR * 0.44, rimR * 0.87, 0.015, 0.018, 0.34, xOuter - side * 0.010, xOuter);
    }
  } else {
    // Shadow-2000 ('centerlock' / 'twinY5'): 5 forged motorsport twin Y-spokes with wide brake windows
    for (let i = 0; i < 5; i++) {
      const baseA = (i / 5) * Math.PI * 2;
      addSpoke(baseA, hubR * 0.86, rimR * 0.44, 0.030, 0.022, 0, xHub, (xHub + xOuter) * 0.5);
      for (const sgn of [-1, 1]) {
        const branchLen = rimR * 0.52;
        const branch = new THREE.BoxGeometry(0.020, branchLen, 0.019);
        const dx = xOuter - (xHub + xOuter) * 0.5;
        branch.rotateZ(-Math.atan2(dx, branchLen));
        branch.rotateX(sgn * 0.27);
        branch.translate((xHub + xOuter * 3) * 0.25, rimR * 0.65, sgn * 0.026);
        branch.rotateX(baseA);
        parts.push(branch);
      }
    }
  }

  return safeMergeGeometries(parts) ?? new THREE.BufferGeometry();
}

function buildFlushWheelSet(
  res: BuildResources,
  pal: CarMaterialPalette,
  spec: WheelSetupSpec,
  wheelsGroup: THREE.Group,
  frontSteerPivots: THREE.Group[],
  wheelSpinPivots: THREE.Group[]
): [WheelFootprintSpec, WheelFootprintSpec, WheelFootprintSpec, WheelFootprintSpec] {
  const mkWheelStd = (p: THREE.MeshStandardMaterialParameters) =>
    trackMat(
      res,
      new THREE.MeshStandardMaterial({
        fog: false,
        ...p,
      })
    );

  // Realistic dark rubber (#15181e, roughness 0.82 default) for rounded-shoulder tires
  const tireMat = mkWheelStd({
    color: 0x15181e,
    map: pal.tireTreadTex,
    roughness: spec.tireRoughness ?? 0.82,
    metalness: spec.tireMetalness ?? 0.04,
    envMapIntensity: 0.24,
  });
  // Deep 3D metallic inner drum behind spokes (ZERO hollow black void)
  const innerBarrelMat = mkWheelStd({
    color: 0x222833,
    roughness: 0.42,
    metalness: 0.68,
    envMapIntensity: 0.68,
    side: THREE.DoubleSide,
  });
  const lipMat = mkWheelStd({
    color: spec.lipColor,
    roughness: spec.lipRoughness ?? spec.spokeRoughness ?? (spec.spokePaintedFinish ? 0.26 : 0.14),
    metalness: spec.lipMetalness ?? spec.spokeMetalness ?? (spec.spokePaintedFinish ? 0.26 : 0.92),
    envMapIntensity: spec.spokePaintedFinish ? 0.52 : 0.98,
  });
  const spokeMat = mkWheelStd({
    color: spec.spokeColor,
    roughness: spec.spokeRoughness ?? (spec.spokePaintedFinish ? 0.28 : 0.22),
    metalness: spec.spokeMetalness ?? (spec.spokePaintedFinish ? 0.22 : 0.86),
    envMapIntensity: spec.spokePaintedFinish ? 0.48 : 0.88,
  });
  const fuchsCenterMat =
    spec.hubCenterColor !== undefined
      ? mkWheelStd({
          color: spec.hubCenterColor,
          roughness: 0.52,
          metalness: 0.30,
          envMapIntensity: 0.42,
        })
      : null;
  const centerLockMat =
    spec.centerLockColor !== undefined
      ? mkWheelStd({
          color: spec.centerLockColor,
          roughness: 0.26,
          metalness: 0.55,
          envMapIntensity: 0.72,
        })
      : null;
  const f40HubMat =
    spec.spokeStyle === 'f40Star'
      ? mkWheelStd({
          color: 0x0f172a,
          roughness: 0.46,
          metalness: 0.24,
          envMapIntensity: 0.35,
        })
      : null;
  const sidewallLetterMat = spec.whiteSidewallLetters
    ? trackMat(
        res,
        new THREE.MeshBasicMaterial({
          map: getMuscleTireSidewallTexture(),
          transparent: true,
          depthWrite: false,
          fog: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        })
      )
    : null;
  const rotorTex = getBrakeRotorTextures();
  const rotorMat = mkWheelStd({
    color: 0xffffff,
    map: rotorTex.map,
    bumpMap: rotorTex.bumpMap,
    bumpScale: 0.012,
    roughnessMap: rotorTex.roughnessMap,
    roughness: 1.0,
    metalness: 0.86,
    envMapIntensity: 0.72,
  });
  const rotorHatMat = mkWheelStd({
    color: 0x202736,
    roughness: 0.48,
    metalness: 0.62,
    envMapIntensity: 0.50,
  });
  const caliperMat = mkWheelStd({
    color: spec.caliperColor,
    roughness: 0.28,
    metalness: 0.36,
    envMapIntensity: 0.64,
  });
  const lipStripeMat =
    spec.lipStripeColor !== undefined
      ? trackMat(
          res,
          new THREE.MeshBasicMaterial({
            color: spec.lipStripeColor,
            fog: false,
          })
        )
      : null;

  const rimRatio = spec.rimRatio ?? 0.67;
  const extraDish = spec.extraDish ?? 0;

  const makeWheel = (
    side: -1 | 1,
    isFront: boolean
  ): WheelFootprintSpec => {
    const r = isFront ? spec.frontRadius : spec.rearRadius;
    const w = isFront ? spec.frontWidth : spec.rearWidth;
    const halfTrack = isFront ? spec.frontHalfTrack : spec.rearHalfTrack;
    const axleZ = isFront ? spec.frontAxleZ : spec.rearAxleZ;
    const camberRad = THREE.MathUtils.degToRad(isFront ? spec.frontCamberDeg : spec.rearCamberDeg);
    const rimR = r * rimRatio;
    const dishDepth = Math.min(w * 0.40, (isFront ? 0.068 : 0.094) + extraDish);

    const steerPivot = new THREE.Group();
    steerPivot.position.set(side * halfTrack, r, axleZ);
    wheelsGroup.add(steerPivot);
    if (isFront) frontSteerPivots.push(steerPivot);

    // Non-spinning camberPivot holds brake caliper stationary while spinPivot rolls!
    const camberPivot = new THREE.Group();
    camberPivot.rotation.z = side * camberRad;
    steerPivot.add(camberPivot);

    // Fixed sculpted beveled brake caliper straddling the outer rotor edge (stationary on camberPivot!)
    const calR = rimR * 0.64;
    const calGeo = trackGeo(res, createBrakeCaliperGeometry(rimR));
    const calMesh = new THREE.Mesh(calGeo, caliperMat);
    const calZDir = isFront ? 1 : -1;
    calMesh.position.set(side * (w * 0.08), calR * 0.32, calZDir * calR * 0.88);
    calMesh.rotation.y = calZDir === 1 ? Math.PI : 0;
    calMesh.rotation.x = calZDir * -0.34;
    camberPivot.add(calMesh);

    // Spinning wheel assembly
    const spinPivot = new THREE.Group();
    camberPivot.add(spinPivot);
    wheelSpinPivots.push(spinPivot);

    // 1. Rounded-shoulder hollow radial pneumatic tire (18-pt LatheGeometry, #15181e rubber)
    const tireGeo = trackGeo(res, buildHollowTireGeometry(r, w, rimR));
    spinPivot.add(new THREE.Mesh(tireGeo, tireMat));

    // Optional subtle white motorsport radial sidewall lettering ring (Blackbird V8)
    if (sidewallLetterMat) {
      const ringGeo = trackGeo(res, new THREE.RingGeometry(rimR + 0.012, r - 0.018, 36));
      ringGeo.rotateY(side * Math.PI * 0.5);
      const ringMesh = new THREE.Mesh(ringGeo, sidewallLetterMat);
      ringMesh.position.x = side * (w * 0.5 + 0.016);
      spinPivot.add(ringMesh);
    }

    // 2. Deep 3D metallic inner rim barrel + recessed inner drum backplate behind rotor
    const barrelGeo = trackGeo(
      res,
      new THREE.CylinderGeometry(rimR * 1.002, rimR * 0.96, w * 0.86, 26, 1, true)
    );
    barrelGeo.rotateZ(Math.PI * 0.5);
    spinPivot.add(new THREE.Mesh(barrelGeo, innerBarrelMat));

    const drumBackGeo = trackGeo(res, new THREE.CylinderGeometry(rimR * 0.95, rimR * 0.95, 0.022, 24));
    drumBackGeo.rotateZ(Math.PI * 0.5);
    const drumBackMesh = new THREE.Mesh(drumBackGeo, innerBarrelMat);
    drumBackMesh.position.x = -side * (w * 0.25);
    spinPivot.add(drumBackMesh);

    // 3. Stepped metallic deep-dish outer barrel lip (LatheGeometry catching circular studio highlights!)
    const deepDishGeo = trackGeo(res, buildDeepDishBarrelGeometry(rimR, w, dishDepth, side));
    spinPivot.add(new THREE.Mesh(deepDishGeo, lipMat));

    // Optional authentic Porsche Fuchs matte-black recessed center web behind polished chrome petals
    if (fuchsCenterMat) {
      const webGeo = trackGeo(res, new THREE.CylinderGeometry(rimR * 0.85, rimR * 0.82, 0.018, 26));
      webGeo.rotateZ(Math.PI * 0.5);
      const webMesh = new THREE.Mesh(webGeo, fuchsCenterMat);
      webMesh.position.x = side * (w * 0.5 - dishDepth * 1.26);
      spinPivot.add(webMesh);
    }

    // Optional vivid thin pinstripe around outer rim lip (cyan on Chrono-85, red on Shadow-2000)
    if (lipStripeMat) {
      const stripeGeo = trackGeo(res, new THREE.TorusGeometry(rimR * 0.992, 0.0072, 8, 32));
      stripeGeo.rotateY(Math.PI * 0.5);
      const stripeMesh = new THREE.Mesh(stripeGeo, lipStripeMat);
      stripeMesh.position.x = side * (w * 0.5 + 0.002);
      spinPivot.add(stripeMesh);
    }

    // 4. Recessed sculpted 3D spokes / turbofan vanes set deeply inside the deep-dish barrel
    const spokeGeo = trackGeo(res, buildRimSpokesGeometry(rimR, w, dishDepth, side, spec.spokeStyle));
    spinPivot.add(new THREE.Mesh(spokeGeo, spokeMat));

    // Optional 5 contrasting gleaming chrome lug nuts (NASCAR deep-dish steelies on BLUEBIRD V8)
    if (spec.chromeLugNuts) {
      const xHub = side * (w * 0.5 - dishDepth * 1.32);
      const lugR = 0.075;
      const lugParts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const lug = new THREE.CylinderGeometry(0.018, 0.018, 0.028, 6);
        lug.rotateZ(Math.PI * 0.5);
        lug.translate(xHub + side * 0.026, Math.cos(a) * lugR, Math.sin(a) * lugR);
        lugParts.push(lug);
      }
      const centerCap = new THREE.CylinderGeometry(rimR * 0.10, rimR * 0.115, 0.032, 16);
      centerCap.rotateZ(-side * Math.PI * 0.5);
      centerCap.translate(xHub + side * 0.024, 0, 0);
      lugParts.push(centerCap);
      const mergedLugs = safeMergeGeometries(lugParts);
      if (mergedLugs) {
        spinPivot.add(new THREE.Mesh(trackGeo(res, mergedLugs), lipMat));
      }
    }

    // Optional prominent motorsport center-lock hex nut (racing red on Shadow-2000; black hub + lock nut on F40)
    if (centerLockMat) {
      const xNut = side * (w * 0.5 - dishDepth * 1.24);
      const nutR = rimR * 0.145;
      if (spec.spokeStyle === 'f40Star') {
        const blackHubGeo = trackGeo(
          res,
          new THREE.CylinderGeometry(rimR * 0.245, rimR * 0.255, 0.048, 20)
        );
        blackHubGeo.rotateZ(-side * Math.PI * 0.5);
        const blackHubMesh = new THREE.Mesh(blackHubGeo, f40HubMat ?? centerLockMat);
        blackHubMesh.position.x = side * (w * 0.5 - dishDepth * 1.32) + side * 0.002;
        spinPivot.add(blackHubMesh);
      }
      const nutGeo = trackGeo(res, new THREE.CylinderGeometry(nutR * 0.86, nutR, 0.044, 6));
      nutGeo.rotateZ(-side * Math.PI * 0.5);
      const nutMesh = new THREE.Mesh(nutGeo, centerLockMat);
      nutMesh.position.x = xNut + side * 0.018;
      spinPivot.add(nutMesh);

      const collarGeo = trackGeo(res, new THREE.TorusGeometry(nutR * 1.06, 0.006, 6, 18));
      collarGeo.rotateY(Math.PI * 0.5);
      const collarMesh = new THREE.Mesh(collarGeo, lipMat);
      collarMesh.position.x = xNut + side * 0.008;
      spinPivot.add(collarMesh);
    }

    // Optional vintage Le Mans centered silver hex nut + 3-ear knock-off spinner (strictly centered at y = 0, z = 0)
    if (spec.knockOffSpinner) {
      const xSpin = side * (w * 0.5 - dishDepth * 1.18);
      const spinParts: THREE.BufferGeometry[] = [];
      const hexNut = new THREE.CylinderGeometry(rimR * 0.145, rimR * 0.16, 0.032, 6);
      hexNut.rotateZ(-side * Math.PI * 0.5);
      hexNut.translate(xSpin + side * 0.012, 0, 0);
      spinParts.push(hexNut);

      const coneHub = new THREE.CylinderGeometry(rimR * 0.09, rimR * 0.135, 0.044, 16);
      coneHub.rotateZ(-side * Math.PI * 0.5);
      coneHub.translate(xSpin + side * 0.022, 0, 0);
      spinParts.push(coneHub);

      const spinCollar = new THREE.TorusGeometry(rimR * 0.168, 0.007, 6, 20);
      spinCollar.rotateY(Math.PI * 0.5);
      spinCollar.translate(xSpin + side * 0.004, 0, 0);
      spinParts.push(spinCollar);

      // 3 sculpted radial knock-off ears spaced 120 degrees apart, centered on (0, 0)
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const ear = new THREE.BoxGeometry(0.020, rimR * 0.22, 0.020);
        ear.rotateZ(-side * 0.18);
        ear.translate(xSpin + side * 0.032, rimR * 0.14, 0);
        ear.rotateX(a);
        spinParts.push(ear);
      }
      const mergedSpinner = safeMergeGeometries(spinParts);
      if (mergedSpinner) {
        spinPivot.add(new THREE.Mesh(trackGeo(res, mergedSpinner), lipMat));
      }
    }

    // 5. Machined ventilated metallic brake rotor disc + center hat clearly visible behind open spokes
    const rotorGeo = trackGeo(res, new THREE.CylinderGeometry(rimR * 0.78, rimR * 0.78, 0.020, 24));
    rotorGeo.rotateZ(Math.PI * 0.5);
    const rotorMesh = new THREE.Mesh(rotorGeo, rotorMat);
    rotorMesh.position.x = side * (w * 0.01);
    spinPivot.add(rotorMesh);

    const hatGeo = trackGeo(res, new THREE.CylinderGeometry(rimR * 0.36, rimR * 0.40, 0.048, 16));
    hatGeo.rotateZ(Math.PI * 0.5);
    const hatMesh = new THREE.Mesh(hatGeo, rotorHatMat);
    hatMesh.position.x = side * (w * 0.03);
    spinPivot.add(hatMesh);

    return { x: side * halfTrack, z: axleZ, width: w, radius: r };
  };

  const fl = makeWheel(-1, true);
  const fr = makeWheel(1, true);
  const rl = makeWheel(-1, false);
  const rr = makeWheel(1, false);
  return [fl, fr, rl, rr];
}

// ==================== SHARED SCULPTED AERO & DETAIL HELPERS ====================

export function createSculptedSpoilerGeometry(
  width: number,
  chord = 0.28,
  thicknessScale = 1.0
): THREE.BufferGeometry {
  const shape = createAirfoilShape(chord, thicknessScale);
  const geo = createBeveledPart(shape, Math.max(0.08, width), 0.007, 2, 12);
  geo.rotateY(-Math.PI * 0.5);
  return geo;
}

function addCleanGtWing(
  entries: StaticMeshEntry[],
  opts: {
    width: number;
    chord: number;
    yBlade: number;
    zBlade: number;
    deckY: number;
    pylonX: number;
    wingMat: THREE.Material;
    pylonMat: THREE.Material;
    endplateH?: number;
    thicknessScale?: number;
    pylonDepth?: number;
    pylonTiltX?: number;
    pylonZShift?: number;
  }
): void {
  const blade = createSculptedSpoilerGeometry(opts.width, opts.chord, opts.thicknessScale ?? 1.0);
  blade.translate(0, opts.yBlade, opts.zBlade);
  entries.push({ geometry: blade, material: opts.wingMat });

  const pylonH = Math.max(0.06, opts.yBlade - opts.deckY + 0.03);
  const pDepth = opts.pylonDepth ?? 0.11;
  const pTiltX = opts.pylonTiltX ?? -0.18;
  const pZShift = opts.pylonZShift ?? -0.02;
  const epH = opts.endplateH ?? 0.125;

  for (const side of [-1, 1] as const) {
    // Sculpted beveled swept wing pylon anchored physically into deck/roof bodywork
    const pylonShape = createWingPylonShape(pDepth, pylonH);
    const pylon = createBeveledPart(pylonShape, 0.036, 0.005, 2, 8);
    pylon.rotateY(-Math.PI * 0.5);
    pylon.rotateX(pTiltX);
    pylon.translate(side * opts.pylonX, opts.deckY + pylonH * 0.46, opts.zBlade + pZShift);
    entries.push({ geometry: pylon, material: opts.pylonMat });

    // Stylized beveled motorsport endplate capturing crisp studio edge highlights
    const epShape = createWingEndplateShape(opts.chord, epH);
    const ep = createBeveledPart(epShape, 0.022, 0.004, 2, 8);
    ep.rotateY(-Math.PI * 0.5);
    ep.translate(side * (opts.width * 0.5 + 0.005), opts.yBlade - 0.01, opts.zBlade + 0.01);
    entries.push({ geometry: ep, material: opts.wingMat });
  }
}

function addRearDiffuserFins(
  entries: StaticMeshEntry[],
  sampler: HullSurfaceSampler,
  yBottom: number,
  height: number,
  width: number,
  finCount: number,
  mat: THREE.Material
): void {
  const rearC = sampler.sampleRearSurface(0, yBottom + height * 0.5);
  const back = createBeveledBox(width, height, 0.14, 0.006, 2);
  back.translate(0, yBottom + height * 0.5, rearC.z - 0.06);
  entries.push({ geometry: back, material: mat });

  const finShape = createDiffuserFinShape(0.12, height * 0.92);
  for (let i = 0; i < finCount; i++) {
    const fx = -width * 0.42 + (width * 0.84 * i) / Math.max(1, finCount - 1);
    const fin = createBeveledPart(finShape, 0.020, 0.004, 2, 6);
    fin.rotateY(-Math.PI * 0.5);
    fin.translate(fx, yBottom + height * 0.48, rearC.z - 0.01);
    entries.push({ geometry: fin, material: mat });
  }
}

function addIntegratedSideSkirts(
  entries: StaticMeshEntry[],
  sampler: HullSurfaceSampler,
  zStart: number,
  zEnd: number,
  mat: THREE.Material,
  height = 0.052,
  outBias = 0.014
): void {
  const len = Math.max(0.2, zEnd - zStart);
  const midZ = (zStart + zEnd) * 0.5;
  for (const side of [-1, 1] as const) {
    const s = sampler.sampleSideSurface(midZ, sampler.yBottomMin + 0.03, side);
    const skirt = createBeveledBox(0.068, height, len, 0.006, 2);
    skirt.translate(s.x - side * (0.024 - outBias), sampler.yBottomMin + height * 0.44, midZ);
    entries.push({ geometry: skirt, material: mat });
  }
}

function addCurvedChromeBumper(
  entries: StaticMeshEntry[],
  sampler: HullSurfaceSampler,
  end: 'front' | 'rear',
  y: number,
  halfW: number,
  mat: THREE.Material,
  overriders = true,
  opts?: { projection?: number; radius?: number }
): void {
  const segs = 10;
  const dirZ = end === 'front' ? -1 : 1;
  const proj = opts?.projection ?? 0.048;
  const rad = opts?.radius ?? 0.038;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = -1 + (2 * i) / segs;
    const x = t * halfW;
    const s = end === 'front' ? sampler.sampleFrontSurface(x, y) : sampler.sampleRearSurface(x, y);
    pts.push(new THREE.Vector3(x, y, s.z + dirZ * proj));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const tube = new THREE.TubeGeometry(curve, 18, rad, 12, false);
  tube.scale(1, 0.86, 1);
  entries.push({ geometry: tube, material: mat });

  if (overriders) {
    for (const side of [-1, 1] as const) {
      const ox = side * halfW * 0.44;
      const s = end === 'front' ? sampler.sampleFrontSurface(ox, y) : sampler.sampleRearSurface(ox, y);
      const ov = createBeveledBox(0.050, 0.138, 0.066, 0.006, 2);
      ov.translate(ox, y + 0.018, s.z + dirZ * (proj + 0.016));
      entries.push({ geometry: ov, material: mat });
    }
  }
}

/**
 * Builds a sleek flush curved dark-carbon front chin splitter hugging the exact bumper contour
 * so ZERO rectangular corners ever protrude past the front nose corners.
 */
function addCurvedFrontSplitter(
  entries: StaticMeshEntry[],
  sampler: HullSurfaceSampler,
  y: number,
  halfW: number,
  mat: THREE.Material,
  opts?: { recessZ?: number; depthRadius?: number; thicknessScale?: number }
): void {
  const segs = 10;
  const recessZ = opts?.recessZ ?? 0.042;
  const depthRad = opts?.depthRadius ?? 0.052;
  const thickScale = opts?.thicknessScale ?? 0.30;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = -1 + (2 * i) / segs;
    const x = t * halfW;
    const s = sampler.sampleFrontSurface(x, y + 0.01);
    pts.push(new THREE.Vector3(x, 0, s.z + recessZ));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const blade = new THREE.TubeGeometry(curve, 18, depthRad, 8, false);
  blade.scale(1, thickScale, 1);
  blade.translate(0, y, 0);
  entries.push({ geometry: blade, material: mat });
}

// ==================== SHARED BODY ASSEMBLY ORCHESTRATOR ====================

interface BuiltCarSubResult {
  wheelRadius: number;
  rearHalfTrack: number;
  rearAxleZ: number;
  wheelFootprints: [WheelFootprintSpec, WheelFootprintSpec, WheelFootprintSpec, WheelFootprintSpec];
  bounds: BuiltCarBounds;
  taillightAnchors: [BuiltCarAnchor, BuiltCarAnchor];
  exhaustAnchors: BuiltCarAnchor[];
  frontLightMat: THREE.MeshStandardMaterial;
  rearLightMat: THREE.MeshStandardMaterial;
}

function projectCarDecal(
  res: BuildResources,
  decalTargetMesh: THREE.Mesh | null,
  pitchGroup: THREE.Group,
  id: OpticalDecalId,
  pos: THREE.Vector3,
  normal: THREE.Vector3,
  size: THREE.Vector3,
  opts?: {
    rollRad?: number;
    isTaillight?: boolean;
    taillightEmissiveMats?: THREE.MeshStandardMaterial[];
    decalOpts?: OpticalDecalOptions;
  }
): void {
  if (!decalTargetMesh) return;
  const texSet = getOpticalTextureSetForDecalId(id);
  const rot = createDecalOrientation(normal, opts?.rollRad ?? 0);
  const applied = applyOpticalDecal(
    decalTargetMesh,
    pos,
    rot,
    size,
    texSet,
    null,
    {
      ...opts?.decalOpts,
      trackGeo: (g) => trackGeo(res, g),
      trackMat: (m) => trackMat(res, m),
    }
  );
  if (!applied) return;
  pitchGroup.add(applied.mesh);
  if (opts?.isTaillight && texSet.emissiveMap && opts.taillightEmissiveMats) {
    opts.taillightEmissiveMats.push(applied.material);
  }
}

function mountBodyAndBatch(
  res: BuildResources,
  pal: CarMaterialPalette,
  bodySpec: {
    stations: readonly BodyControlStation[];
    cabinZFront: number;
    cabinZRear: number;
    tubFloorY: number;
    wheelArches: BodyWheelArchSpec;
    cokeBottleTaper?: number;
    rockerTuck?: number;
    doorCrown?: number;
    roundness?: number;
    frontCrownDepth?: number;
    rearCrownDepth?: number;
    sideIntake?: SideIntakeSpec;
    hoodPowerDome?: number;
    ducktailLift?: number;
    porscheFrontFenderLift?: number;
    creaseDeg?: number;
  },
  bodyGroup: THREE.Group,
  rakeDeg: number
): {
  sampler: HullSurfaceSampler;
  entries: StaticMeshEntry[];
  pitchGroup: THREE.Group;
  decalTargetMesh: THREE.Mesh | null;
} {
  const pitchGroup = new THREE.Group();
  pitchGroup.rotation.x = THREE.MathUtils.degToRad(-rakeDeg);
  bodyGroup.add(pitchGroup);

  const sculpted = buildSculptedBody(bodySpec);
  const entries: StaticMeshEntry[] = [];

  // Build single seamless welded hull mesh for native Three.js DecalGeometry projection across panel boundaries
  const decalTargetMesh = buildDecalTargetMesh([
    sculpted.topGeo,
    sculpted.sideGeo,
    sculpted.frontGeo,
    sculpted.rearGeo,
  ]);

  if (sculpted.topGeo.getAttribute('position')) {
    entries.push({ geometry: sculpted.topGeo, material: pal.topMat });
  }
  if (sculpted.sideGeo.getAttribute('position')) {
    entries.push({ geometry: sculpted.sideGeo, material: pal.sideMat });
  }
  if (sculpted.frontGeo.getAttribute('position')) {
    entries.push({ geometry: sculpted.frontGeo, material: pal.frontLightMat });
  }
  if (sculpted.rearGeo.getAttribute('position')) {
    entries.push({ geometry: sculpted.rearGeo, material: pal.rearLightMat });
  }
  if (sculpted.wellGeo.getAttribute('position')) {
    entries.push({ geometry: sculpted.wellGeo, material: pal.wheelWellMat });
  }
  if (sculpted.tubGeo.getAttribute('position')) {
    entries.push({ geometry: sculpted.tubGeo, material: pal.interiorTubMat });
  }

  return { sampler: sculpted.sampler, entries, pitchGroup, decalTargetMesh };
}

function finalizeBatch(
  res: BuildResources,
  pal: CarMaterialPalette,
  entries: StaticMeshEntry[],
  pitchGroup: THREE.Group,
  decalTargetMesh?: THREE.Mesh | null
): void {
  if (decalTargetMesh) {
    decalTargetMesh.geometry.dispose();
  }
  const roMap = new Map<THREE.Material, number>();
  roMap.set(pal.lensCoverMat, 3);

  // Clean Horizon Chase Turbo / Rush PBR batching — ZERO inverted-hull ink outlines, ZERO EdgesGeometry lines!
  mergeStaticByMaterial(entries, pitchGroup, (g) => trackGeo(res, g), roMap);
}

// ==================== 1. TORINO TURBO (PURE MATHEMATICAL LOFTED GROUP B RALLY) ====================

let cachedTorinoPlateTex: THREE.CanvasTexture | null = null;

function getTorinoPlateTexture(): THREE.CanvasTexture {
  if (cachedTorinoPlateTex) return cachedTorinoPlateTex;
  const w = 256;
  const h = 84;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#eceff4';
    ctx.fillRect(0, 0, w, h);

    // Rally / Euro blue left stripe
    ctx.fillStyle = '#1547b8';
    ctx.fillRect(4, 4, 28, h - 8);
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(18, 22, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 13px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('IT', 18, 60);

    // Crisp outer border
    ctx.strokeStyle = '#111622';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w - 4, h - 4);

    // Bold TRN-86 plate typography
    ctx.fillStyle = '#0c1018';
    ctx.font = '900 46px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TRN-86', 146, h * 0.54);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedTorinoPlateTex = tex;
  return tex;
}

/**
 * Builds a smooth parabolic crowned panel (windshield or rear hatch glass) conforming
 * 1:1 to the transverse `crownY` of two adjacent loft slices, displaced smoothly along
 * the analytical outward surface normal with zero z-fighting.
 */
function buildCrownedPanelQuad(
  sA: LoftedChassisSection,
  sB: LoftedChassisSection,
  bevelInset: number,
  insetU: number,
  insetV: number,
  normalOffset: number,
  cols = 8
): THREE.BufferGeometry {
  const deckXA = sA.roof[0] - bevelInset;
  const deckXB = sB.roof[0] - bevelInset;
  const crownA = sA.crownY ?? 0;
  const crownB = sB.crownY ?? 0;
  const dz = sB.z - sA.z;
  const dDeckX = deckXB - deckXA;
  const dDeckY = sB.roof[1] - sA.roof[1];
  const dCrown = crownB - crownA;

  const rows = 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const _n = new THREE.Vector3();

  for (let r = 0; r <= rows; r++) {
    const tv = r / rows;
    const vNorm = insetV + (1 - 2 * insetV) * tv;
    const deckX = deckXA + dDeckX * vNorm;
    const deckY = sA.roof[1] + dDeckY * vNorm;
    const cY = crownA + dCrown * vNorm;
    const z = sA.z + dz * vNorm;

    for (let c = 0; c <= cols; c++) {
      const tu = c / cols;
      const uNorm = insetU + (1 - 2 * insetU) * tu;
      const u = -1 + 2 * uNorm;

      const px = u * deckX;
      const py = deckY + cY * (1 - u * u);

      // Analytical outward normal: dP/dv × dP/du (always +Y; -Z on windshield, +Z on rear hatch)
      const dvx = u * dDeckX;
      const dvy = dDeckY + dCrown * (1 - u * u);
      const dvz = dz;
      const dux = deckX;
      const duy = -2 * cY * u;

      _n.set(
        -dvz * duy,
        dvz * dux,
        dvx * duy - dvy * dux
      ).normalize();

      positions.push(
        px + _n.x * normalOffset,
        py + _n.y * normalOffset,
        z + _n.z * normalOffset
      );
      uvs.push(tu, tv);
    }
  }

  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i00 = r * stride + c;
      const i01 = (r + 1) * stride + c;
      const i11 = (r + 1) * stride + (c + 1);
      const i10 = r * stride + (c + 1);
      indices.push(i00, i01, i11, i00, i11, i10);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Cached Torino Group B Rally Livery Textures (high-res crisp procedural CanvasTextures)
let cachedTorinoHoodLiveryTex: THREE.CanvasTexture | null = null;
let cachedTorinoRoofLiveryTex: THREE.CanvasTexture | null = null;
let cachedTorinoScoopLiveryTex: THREE.CanvasTexture | null = null;
let cachedTorinoSunstripTex: THREE.CanvasTexture | null = null;
const cachedTorinoSillTex: Partial<Record<-1 | 1, THREE.CanvasTexture>> = {};
const cachedTorinoDoorTex: Partial<Record<-1 | 1, THREE.CanvasTexture>> = {};
const cachedTorinoQuarterTex: Partial<Record<-1 | 1, THREE.CanvasTexture>> = {};
const cachedTorinoEndplateTex: Partial<Record<-1 | 1, THREE.CanvasTexture>> = {};

// Group B Torino palette & shared 32° diagonal stripe geometry in world (z, y) coordinates (-Z = front, +Z = rear)
const TORINO_STRIPE_COT32 = 1 / Math.tan((32 * Math.PI) / 180); // ~1.6003345
const TORINO_SIDE_STRIPES: ReadonlyArray<{ z0: number; z1: number; color: string }> = [
  { z0: -0.36, z1: -0.18, color: '#f8fafc' }, // Crisp racing white
  { z0: -0.18, z1: 0.04, color: '#dc2626' },  // Vivid rally red
  { z0: 0.04, z1: 0.24, color: '#1d4ed8' },   // Deep motorsport blue
];

function drawTorinoRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rw: number,
  rh: number,
  rad: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + rw - rad, y);
  ctx.quadraticCurveTo(x + rw, y, x + rw, y + rad);
  ctx.lineTo(x + rw, y + rh - rad);
  ctx.quadraticCurveTo(x + rw, y + rh, x + rw - rad, y + rh);
  ctx.lineTo(x + rad, y + rh);
  ctx.quadraticCurveTo(x, y + rh, x, y + rh - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Draws the centered Group B tri-color spine (#1d4ed8 / #f8fafc / #dc2626) in world X so
 * hood, roof, roof scoop, and rear wing stripes connect seamlessly along the centerline.
 */
function drawTorinoCenterRallyStripe(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  halfW: number,
  widthScale = 1.0
): void {
  const xToPx = (wx: number) => ((halfW - wx) / (2 * halfW)) * w;
  const fillBand = (wx0: number, wx1: number, color: string) => {
    const px0 = Math.min(xToPx(wx0 * widthScale), xToPx(wx1 * widthScale));
    const px1 = Math.max(xToPx(wx0 * widthScale), xToPx(wx1 * widthScale));
    ctx.fillStyle = color;
    ctx.fillRect(px0, 0, px1 - px0, h);
  };

  // Symmetrical blue / white / rally-red / white / blue center spine
  fillBand(-0.155, -0.105, '#1d4ed8');
  fillBand(-0.105, -0.068, '#f8fafc');
  fillBand(-0.068, 0.068, '#dc2626');
  fillBand(0.068, 0.105, '#f8fafc');
  fillBand(0.105, 0.155, '#1d4ed8');
}

/**
 * Draws the 3 parallel ~32° ascending Group B side stripes in exact world (z, y) coordinates
 * mapped to side-specific canvas space so both flanks align across sill, door, rear box-flare,
 * and C-pillar with zero seam mismatch.
 */
function drawTorinoDiagonalStripesWorld(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  zMin: number,
  zMax: number,
  yMin: number,
  yMax: number,
  side: -1 | 1
): void {
  const zToPx = (z: number) =>
    side === -1 ? ((z - zMin) / (zMax - zMin)) * w : ((zMax - z) / (zMax - zMin)) * w;
  const yToPy = (y: number) => ((yMax - y) / (yMax - yMin)) * h;

  const yLow = yMin - 0.15;
  const yHigh = yMax + 0.15;
  const dZLow = (yLow - 0.16) * TORINO_STRIPE_COT32;
  const dZHigh = (yHigh - 0.16) * TORINO_STRIPE_COT32;

  for (const band of TORINO_SIDE_STRIPES) {
    ctx.beginPath();
    ctx.moveTo(zToPx(band.z0 + dZLow), yToPy(yLow));
    ctx.lineTo(zToPx(band.z1 + dZLow), yToPy(yLow));
    ctx.lineTo(zToPx(band.z1 + dZHigh), yToPy(yHigh));
    ctx.lineTo(zToPx(band.z0 + dZHigh), yToPy(yHigh));
    ctx.closePath();
    ctx.fillStyle = band.color;
    ctx.fill();
  }
}

/**
 * Draws the crisp Group B white competition number plate with top red "TORINO" banner
 * and bold italic black "86" (shared visual identity across hood & both doors).
 */
function drawTorinoCompetitionPlate(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  pw: number,
  ph: number,
  borderPx: number
): void {
  const rad = Math.max(6, Math.round(Math.min(pw, ph) * 0.045));
  drawTorinoRoundedRectPath(ctx, x, y, pw, ph, rad);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.lineWidth = borderPx;
  ctx.strokeStyle = '#0f141e';
  ctx.stroke();

  // Top red motorsport banner with crisp white "TORINO"
  const inset = Math.ceil(borderPx * 0.65);
  const bannerH = Math.round(ph * 0.21);
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(x + inset, y + inset, pw - inset * 2, bannerH);

  ctx.fillStyle = '#f8fafc';
  ctx.font = `900 ${Math.round(bannerH * 0.68)}px "Arial Black", Impact, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TORINO', x + pw * 0.5, y + inset + bannerH * 0.53);

  // Subtle dark blue motorsport accent rule beneath banner
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(x + inset, y + inset + bannerH, pw - inset * 2, Math.max(3, Math.round(ph * 0.022)));

  // Bold italic black competition number "86"
  const numCenterY = y + inset + bannerH + (ph - inset * 2 - bannerH) * 0.54;
  const numSize = Math.round(Math.min(pw * 0.68, (ph - bannerH) * 0.74));
  ctx.save();
  ctx.translate(x + pw * 0.5, numCenterY);
  ctx.transform(1, 0, -0.16, 1, 0, 0); // Crisp racing italic slant
  ctx.fillStyle = '#0b0e14';
  ctx.font = `900 ${numSize}px "Arial Black", Impact, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('86', 0, 0);
  ctx.restore();
}

function getTorinoHoodLiveryTexture(): THREE.CanvasTexture {
  if (cachedTorinoHoodLiveryTex) return cachedTorinoHoodLiveryTex;
  const w = 1024;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    drawTorinoCenterRallyStripe(ctx, w, h, 0.80, 1.0);

    // Centered Group B white race plate matching door identity ("TORINO" + italic "86")
    const sqW = 304;
    const sqH = 440;
    const sx = (w - sqW) * 0.5;
    const sy = (h - sqH) * 0.52;
    drawTorinoCompetitionPlate(ctx, sx, sy, sqW, sqH, 10);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedTorinoHoodLiveryTex = tex;
  return tex;
}

function getTorinoRoofLiveryTexture(): THREE.CanvasTexture {
  if (cachedTorinoRoofLiveryTex) return cachedTorinoRoofLiveryTex;
  const w = 1024;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    // Discreet connected center spine continuing from hood across roof to rear wing
    drawTorinoCenterRallyStripe(ctx, w, h, 0.68, 0.68);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedTorinoRoofLiveryTex = tex;
  return tex;
}

function getTorinoScoopLiveryTexture(): THREE.CanvasTexture {
  if (cachedTorinoScoopLiveryTex) return cachedTorinoScoopLiveryTex;
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    // Exact same world width as roof spine (0.155 * 0.68 = 0.1054m) mapped onto halfW = 0.106m
    drawTorinoCenterRallyStripe(ctx, w, h, 0.106, 0.68);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedTorinoScoopLiveryTex = tex;
  return tex;
}

function getTorinoSillLiveryTexture(side: -1 | 1): THREE.CanvasTexture {
  const existing = cachedTorinoSillTex[side];
  if (existing) return existing;

  const w = 1024;
  const h = 256;
  const zMin = -0.54;
  const zMax = 0.69;
  const yMin = 0.168;
  const yMax = 0.452;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);

    // 1. Diagonal 32° stripe roots rising cleanly out of the lower rocker sill
    drawTorinoDiagonalStripesWorld(ctx, w, h, zMin, zMax, yMin, yMax, side);

    // 2. Matte-black lower rocker band (y ∈ [0.172, 0.320]) with crisp red top accent line
    const yToPy = (y: number) => ((yMax - y) / (yMax - yMin)) * h;
    const bandTop = yToPy(0.320);
    const bandBot = yToPy(0.172);
    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(0, bandTop, w, bandBot - bandTop);

    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, bandTop - 7, w, 7);

    // 3. Stylized upright white "TURBO 4WD" lettering (reads left-to-right on BOTH sides)
    const textY = (bandTop + bandBot) * 0.54;
    ctx.save();
    ctx.translate(w * 0.50, textY);
    ctx.transform(1, 0, -0.18, 1, 0, 0);
    ctx.textBaseline = 'middle';
    ctx.font = '900 72px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('TURBO', -22, 0);

    // Crisp rally-red separator slash between TURBO & 4WD
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-10, -28, 14, 56);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('4WD', 18, 0);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedTorinoSillTex[side] = tex;
  return tex;
}

function getTorinoDoorLiveryTexture(side: -1 | 1): THREE.CanvasTexture {
  const existing = cachedTorinoDoorTex[side];
  if (existing) return existing;

  const w = 1024;
  const h = 512;
  const zMin = -0.54;
  const zMax = 0.69;
  const yMin = 0.502;
  const yMax = 0.778;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);

    // 1. 32° ascending Group B tri-color stripes crossing the upper door
    drawTorinoDiagonalStripesWorld(ctx, w, h, zMin, zMax, yMin, yMax, side);

    // 2. White competition door number plate centered between front arch & B-pillar (z ∈ [-0.30, +0.16])
    const zToPx = (z: number) =>
      side === -1 ? ((z - zMin) / (zMax - zMin)) * w : ((zMax - z) / (zMax - zMin)) * w;
    const yToPy = (y: number) => ((yMax - y) / (yMax - yMin)) * h;

    const px0 = Math.min(zToPx(-0.30), zToPx(0.16));
    const px1 = Math.max(zToPx(-0.30), zToPx(0.16));
    const py0 = yToPy(0.764);
    const py1 = yToPy(0.514);
    drawTorinoCompetitionPlate(ctx, px0, py0, px1 - px0, py1 - py0, 9);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedTorinoDoorTex[side] = tex;
  return tex;
}

function getTorinoRearQuarterLiveryTexture(side: -1 | 1): THREE.CanvasTexture {
  const existing = cachedTorinoQuarterTex[side];
  if (existing) return existing;

  const w = 1024;
  const h = 512;
  const zMin = 0.70;
  const zMax = 1.85;
  const yMin = 0.45;
  const yMax = 1.24;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    // Exact world-space continuation of the 32° stripes across rear box-flare & C-pillar
    drawTorinoDiagonalStripesWorld(ctx, w, h, zMin, zMax, yMin, yMax, side);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedTorinoQuarterTex[side] = tex;
  return tex;
}

function getTorinoSunstripTexture(): THREE.CanvasTexture {
  if (cachedTorinoSunstripTex) return cachedTorinoSunstripTex;
  const w = 1024;
  const h = 192;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Matte-black Group B windshield sunstrip (#0b0e14)
    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(0, 0, w, h);

    // Subtle rally-red bottom trim stripe along sunstrip lower edge
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, h - 14, w, 14);

    // Subtle motorsport diagonal red/blue corner ticks
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(64, 34);
    ctx.lineTo(106, 34);
    ctx.lineTo(84, h - 34);
    ctx.lineTo(42, h - 34);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#1d4ed8';
    ctx.beginPath();
    ctx.moveTo(w - 84, 34);
    ctx.lineTo(w - 42, 34);
    ctx.lineTo(w - 64, h - 34);
    ctx.lineTo(w - 106, h - 34);
    ctx.closePath();
    ctx.fill();

    // Bold white "TORINO" + red separator + "TURBO"
    ctx.save();
    ctx.translate(w * 0.50, h * 0.48);
    ctx.transform(1, 0, -0.14, 1, 0, 0);
    ctx.textBaseline = 'middle';
    ctx.font = '900 84px "Arial Black", Impact, sans-serif';

    ctx.textAlign = 'right';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('TORINO', -26, 0);

    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-12, -36, 18, 72);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('TURBO', 22, 0);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedTorinoSunstripTex = tex;
  return tex;
}

function getTorinoEndplateDecalTexture(side: -1 | 1): THREE.CanvasTexture {
  const existing = cachedTorinoEndplateTex[side];
  if (existing) return existing;

  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Matte-black base
    ctx.fillStyle = '#0d111a';
    ctx.fillRect(0, 0, w, h);

    // Bold rally-red contrast diagonal band sweeping rearward-up symmetrically on both sides
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    if (side === -1) {
      // Left side: front = left (0), rear = right (w) -> red rises bottom-center to top-right
      ctx.moveTo(w * 0.36, h);
      ctx.lineTo(w, h);
      ctx.lineTo(w, 0);
      ctx.lineTo(w * 0.68, 0);
    } else {
      // Right side: rear = left (0), front = right (w) -> red rises bottom-center to top-left
      ctx.moveTo(0, h);
      ctx.lineTo(w * 0.64, h);
      ctx.lineTo(w * 0.32, 0);
      ctx.lineTo(0, 0);
    }
    ctx.closePath();
    ctx.fill();

    // Crisp thin white pinstripe separating black & red zones
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 8;
    ctx.beginPath();
    if (side === -1) {
      ctx.moveTo(w * 0.36, h);
      ctx.lineTo(w * 0.68, 0);
    } else {
      ctx.moveTo(w * 0.64, h);
      ctx.lineTo(w * 0.32, 0);
    }
    ctx.stroke();

    // Small crisp white italic "86" readable upright on both left & right wing endplates
    ctx.save();
    ctx.translate(w * 0.50, h * 0.56);
    ctx.transform(1, 0, -0.15, 1, 0, 0);
    ctx.font = '900 104px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#0b0e14';
    ctx.strokeText('86', 0, 0);
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('86', 0, 0);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedTorinoEndplateTex[side] = tex;
  return tex;
}

/**
 * Builds a flush windshield sunstrip conforming strictly to the upper band [v0, v1]
 * of the Torino windshield, with UVs flipped horizontally so text reads left-to-right from the front.
 */
function buildTorinoSunstripQuad(
  sA: LoftedChassisSection,
  sB: LoftedChassisSection,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  normalOffset: number
): THREE.BufferGeometry {
  const dz = sB.z - sA.z;
  const dDeckX = sB.roof[0] - sA.roof[0];
  const dDeckY = sB.roof[1] - sA.roof[1];
  const _n = new THREE.Vector3();

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= 1; r++) {
    const tv = r;
    const vNorm = v0 + (v1 - v0) * tv;
    const deckX = sA.roof[0] + dDeckX * vNorm;
    const deckY = sA.roof[1] + dDeckY * vNorm;
    const z = sA.z + dz * vNorm;

    for (let c = 0; c <= 1; c++) {
      const tu = c;
      const uNorm = u0 + (u1 - u0) * tu;
      const u = -1 + 2 * uNorm;
      const px = u * deckX;
      const py = deckY;

      _n.set(0, dz * deckX, -dDeckY * deckX).normalize();
      positions.push(
        px + _n.x * normalOffset,
        py + _n.y * normalOffset,
        z + _n.z * normalOffset
      );
      // Viewing from -Z: +X (c=1) is screen left -> u=0; -X (c=0) is screen right -> u=1
      uvs.push(1 - tu, tv);
    }
  }

  indices.push(0, 2, 3, 0, 3, 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a planar flush side decal strip (lower sill or upper door) conforming 1:1 to the
 * Torino door flank between zMin..zMax and yMin..yMax with side-aware upright UVs.
 */
function buildTorinoSideBandDecal(
  side: -1 | 1,
  zMin: number,
  zMax: number,
  yMin: number,
  yMax: number,
  xAtY: (y: number) => number,
  normalOffset: number
): THREE.BufferGeometry {
  const xBot = xAtY(yMin);
  const xTop = xAtY(yMax);
  const p00 = new THREE.Vector3(side * xBot, yMin, zMin);
  const p01 = new THREE.Vector3(side * xTop, yMax, zMin);
  const p11 = new THREE.Vector3(side * xTop, yMax, zMax);
  const p10 = new THREE.Vector3(side * xBot, yMin, zMax);

  const e1 = new THREE.Vector3().subVectors(p01, p00);
  const e2 = new THREE.Vector3().subVectors(p10, p00);
  const n = new THREE.Vector3();
  if (side === 1) {
    n.crossVectors(e1, e2).normalize();
  } else {
    n.crossVectors(e2, e1).normalize();
  }

  p00.addScaledVector(n, normalOffset);
  p01.addScaledVector(n, normalOffset);
  p11.addScaledVector(n, normalOffset);
  p10.addScaledVector(n, normalOffset);

  const uZ = (z: number) => (side === -1 ? (z - zMin) / (zMax - zMin) : (zMax - z) / (zMax - zMin));
  const u0 = uZ(zMin);
  const u1 = uZ(zMax);

  const positions: number[] = [];
  const uvs: number[] = [];
  const pushTri = (
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    ua: [number, number],
    ub: [number, number],
    uc: [number, number]
  ) => {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    uvs.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
  };

  if (side === 1) {
    pushTri(p00, p01, p11, [u0, 0], [u0, 1], [u1, 1]);
    pushTri(p00, p11, p10, [u0, 0], [u1, 1], [u1, 0]);
  } else {
    pushTri(p00, p10, p11, [u0, 0], [u1, 0], [u1, 1]);
    pushTri(p00, p11, p01, [u0, 0], [u1, 1], [u0, 1]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a flush decal mesh conforming 1:1 to Torino's exact 16-segment rear box-flare cheek,
 * upper fender shoulder, rear quarter, and sloped C-pillar so the 32° Group B stripes close
 * cleanly across the rear fender and pillar with zero clipping or z-fighting.
 */
function buildTorinoRearQuarterDecal(
  sections: readonly LoftedChassisSection[],
  side: -1 | 1,
  normalOffset: number
): THREE.BufferGeometry {
  const sA = sections[5]; // z = 0.70
  const sMid = sections[6]; // z = 1.12
  const sB = sections[7]; // z = 1.85
  const rAxleZ = 1.12;
  const wheelY = 0.33;
  const archR = 0.365;
  const peakFlareX = 0.985;
  const archSegs = 16;
  const z0 = rAxleZ - archR;
  const z1 = rAxleZ + archR;

  const zMin = 0.70;
  const zMax = 1.85;
  const yMin = 0.45;
  const yMax = 1.24;

  const evalBay = (z: number) => {
    const a = z <= sMid.z ? sA : sMid;
    const b = z <= sMid.z ? sMid : sB;
    const t = THREE.MathUtils.clamp((z - a.z) / Math.max(1e-5, b.z - a.z), 0, 1);
    const flrY = a.flare[1] + (b.flare[1] - a.flare[1]) * t;
    const blt: [number, number] = [
      a.belt[0] + (b.belt[0] - a.belt[0]) * t,
      a.belt[1] + (b.belt[1] - a.belt[1]) * t,
    ];
    return { flrY, blt };
  };

  const eZ0 = evalBay(z0);
  const eZ1 = evalBay(z1);
  const archApexY = wheelY + archR;
  const fTop0 = Math.min(eZ0.blt[1] - 0.010, Math.max(eZ0.flrY + 0.08, archApexY + 0.012));
  const fTop1 = Math.min(eZ1.blt[1] - 0.010, Math.max(eZ1.flrY + 0.08, archApexY + 0.012));

  const samples: Array<{
    z: number;
    crease: [number, number, number];
    fTop: [number, number, number];
    blt: [number, number, number];
  }> = [];

  for (let k = 0; k <= archSegs; k++) {
    const theta = Math.PI - (k / archSegs) * Math.PI;
    const dz = archR * Math.cos(theta);
    const z = rAxleZ + dz;
    const yArch = wheelY + Math.sqrt(Math.max(0, archR * archR - dz * dz));
    const s = evalBay(z);
    const uZ = THREE.MathUtils.clamp((z - z0) / Math.max(1e-5, z1 - z0), 0, 1);
    const flareTopY = fTop0 + (fTop1 - fTop0) * uZ;
    const creaseY = Math.max(s.flrY, yArch);
    const clampedFTopY = Math.max(creaseY + 0.004, flareTopY);
    samples.push({
      z,
      crease: [side * peakFlareX, creaseY, z],
      fTop: [side * peakFlareX, clampedFTopY, z],
      blt: [side * s.blt[0], s.blt[1], z],
    });
  }

  const positions: number[] = [];
  const uvs: number[] = [];
  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _c = new THREE.Vector3();
  const _e1 = new THREE.Vector3();
  const _e2 = new THREE.Vector3();
  const _n = new THREE.Vector3();

  const uvOf = (p: readonly [number, number, number]): [number, number] => [
    side === -1 ? (p[2] - zMin) / (zMax - zMin) : (zMax - p[2]) / (zMax - zMin),
    (p[1] - yMin) / (yMax - yMin),
  ];

  const pushRawTri = (
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number]
  ) => {
    _a.set(p0[0], p0[1], p0[2]);
    _b.set(p1[0], p1[1], p1[2]);
    _c.set(p2[0], p2[1], p2[2]);
    _e1.subVectors(_b, _a);
    _e2.subVectors(_c, _a);
    _n.crossVectors(_e1, _e2);
    if (_n.lengthSq() < 1e-11) return;
    _n.normalize();
    const u0 = uvOf(p0);
    const u1 = uvOf(p1);
    const u2 = uvOf(p2);
    positions.push(
      _a.x + _n.x * normalOffset, _a.y + _n.y * normalOffset, _a.z + _n.z * normalOffset,
      _b.x + _n.x * normalOffset, _b.y + _n.y * normalOffset, _b.z + _n.z * normalOffset,
      _c.x + _n.x * normalOffset, _c.y + _n.y * normalOffset, _c.z + _n.z * normalOffset
    );
    uvs.push(u0[0], u0[1], u1[0], u1[1], u2[0], u2[1]);
  };

  const pushSideTri = (
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number]
  ) => {
    if (side === 1) pushRawTri(a, b, c);
    else pushRawTri(a, c, b);
  };

  const pushSideQuad = (
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    d: readonly [number, number, number]
  ) => {
    pushSideTri(a, b, c);
    pushSideTri(a, c, d);
  };

  const pt = (xy: readonly [number, number], z: number): [number, number, number] => [side * xy[0], xy[1], z];

  // 1. Before-arch shoulder transition (z = 0.70 -> 0.755)
  const pAFlr = pt(sA.flare, sA.z);
  const pABlt = pt(sA.belt, sA.z);
  const s0 = samples[0];
  pushSideTri(pAFlr, s0.fTop, s0.crease);
  pushSideTri(pAFlr, pABlt, s0.blt);
  pushSideTri(pAFlr, s0.blt, s0.fTop);

  // 2. 16-segment rear box-flare vertical cheek & upper shoulder (z = 0.755 -> 1.485)
  for (let k = 0; k < archSegs; k++) {
    const cur = samples[k];
    const nxt = samples[k + 1];
    pushSideQuad(cur.crease, cur.fTop, nxt.fTop, nxt.crease);
    pushSideQuad(cur.fTop, cur.blt, nxt.blt, nxt.fTop);
  }

  // 3. After-arch rear quarter shoulder (z = 1.485 -> 1.85)
  const sLast = samples[archSegs];
  const pBFlr = pt(sB.flare, sB.z);
  const pBBlt = pt(sB.belt, sB.z);
  pushSideTri(sLast.crease, sLast.fTop, pBFlr);
  pushSideTri(sLast.fTop, sLast.blt, pBBlt);
  pushSideTri(sLast.fTop, pBBlt, pBFlr);

  // 4. Rear greenhouse & sloped C-pillar bays (z = 0.70 -> 1.12 -> 1.85; masked cleanly behind rear quarter window)
  pushSideQuad(pt(sA.belt, sA.z), pt(sA.roof, sA.z), pt(sMid.roof, sMid.z), pt(sMid.belt, sMid.z));
  pushSideQuad(pt(sMid.belt, sMid.z), pt(sMid.roof, sMid.z), pt(sB.roof, sB.z), pt(sB.belt, sB.z));

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a contoured flush decal matching the outer trapezoid face of Torino's rear wing endplate.
 */
function buildTorinoEndplateDecal(side: -1 | 1): THREE.BufferGeometry {
  const x = side * 0.7535;
  const pBL: [number, number, number] = [x, 1.225 - 0.036, 1.15 - 0.114]; // front-bottom
  const pBR: [number, number, number] = [x, 1.225 - 0.017, 1.15 + 0.134]; // rear-bottom
  const pTR: [number, number, number] = [x, 1.225 + 0.135, 1.15 + 0.163]; // rear-top
  const pTL: [number, number, number] = [x, 1.225 + 0.135, 1.15 - 0.036]; // front-top

  const zMin = 1.15 - 0.114;
  const zMax = 1.15 + 0.163;
  const yMin = 1.225 - 0.036;
  const yMax = 1.225 + 0.135;

  const uvOf = (p: readonly [number, number, number]): [number, number] => [
    side === -1 ? (p[2] - zMin) / (zMax - zMin) : (zMax - p[2]) / (zMax - zMin),
    (p[1] - yMin) / (yMax - yMin),
  ];

  const positions: number[] = [];
  const uvs: number[] = [];
  const pushTri = (
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number]
  ) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    const ua = uvOf(a);
    const ub = uvOf(b);
    const uc = uvOf(c);
    uvs.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
  };

  if (side === 1) {
    pushTri(pBL, pTL, pTR);
    pushTri(pBL, pTR, pBR);
  } else {
    pushTri(pBL, pBR, pTR);
    pushTri(pBL, pTR, pTL);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a 4-strip hollow parabolic crowned rubber weatherseal frame around an open
 * lofted window aperture (e.g. Torino rear hatch) so the internal roll cage stays visible.
 */
function buildCrownedPanelFrame(
  sA: LoftedChassisSection,
  sB: LoftedChassisSection,
  bevelInset: number,
  outU: number,
  outV: number,
  inU: number,
  inV: number,
  normalOffset: number
): THREE.BufferGeometry {
  const deckXA = sA.roof[0] - bevelInset;
  const deckXB = sB.roof[0] - bevelInset;
  const crownA = sA.crownY ?? 0;
  const crownB = sB.crownY ?? 0;
  const dz = sB.z - sA.z;
  const dDeckX = deckXB - deckXA;
  const dDeckY = sB.roof[1] - sA.roof[1];
  const dCrown = crownB - crownA;
  const _n = new THREE.Vector3();

  const sample = (uNorm: number, vNorm: number): [number, number, number] => {
    const u = -1 + 2 * uNorm;
    const deckX = deckXA + dDeckX * vNorm;
    const deckY = sA.roof[1] + dDeckY * vNorm;
    const cY = crownA + dCrown * vNorm;
    const z = sA.z + dz * vNorm;
    const dvx = u * dDeckX;
    const dvy = dDeckY + dCrown * (1 - u * u);
    const dux = deckX;
    const duy = -2 * cY * u;
    _n.set(-dz * duy, dz * dux, dvx * duy - dvy * dux).normalize();
    return [
      u * deckX + _n.x * normalOffset,
      deckY + cY * (1 - u * u) + _n.y * normalOffset,
      z + _n.z * normalOffset,
    ];
  };

  const positions: number[] = [];
  const uvs: number[] = [];
  const pushStrip = (uA: number, uB: number, vA: number, vB: number) => {
    const a = sample(uA, vA);
    const b = sample(uA, vB);
    const c = sample(uB, vB);
    const d = sample(uB, vA);
    positions.push(
      a[0], a[1], a[2],
      b[0], b[1], b[2],
      c[0], c[1], c[2],
      a[0], a[1], a[2],
      c[0], c[1], c[2],
      d[0], d[1], d[2]
    );
    uvs.push(0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0);
  };

  // Left & right C-pillar perimeter weatherseal strips
  pushStrip(outU, inU, outV, 1 - outV);
  pushStrip(1 - inU, 1 - outU, outV, 1 - outV);

  // Top header & bottom sill strips subdivided across the parabolic crown
  const midU = [inU, 0.25, 0.5, 0.75, 1 - inU];
  for (let i = 0; i < midU.length - 1; i++) {
    pushStrip(midU[i], midU[i + 1], outV, inV);
    pushStrip(midU[i], midU[i + 1], 1 - inV, 1 - outV);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Extrudes a closed world-XZ polygon vertically with smooth beveled edges (`rotateX(-π/2)`),
 * centered vertically at `y = 0` (`[-height/2, +height/2]`) at exact world `(x, z)` coordinates.
 */
function createTaperedPlanExtrusion(
  pointsXZ: readonly [number, number][],
  height: number,
  bevelSize = 0.007,
  bevelSegments = 2
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pointsXZ[0][0], -pointsXZ[0][1]);
  for (let i = 1; i < pointsXZ.length; i++) {
    shape.lineTo(pointsXZ[i][0], -pointsXZ[i][1]);
  }
  shape.closePath();
  const geo = createBeveledPart(shape, height, bevelSize, bevelSegments, 6);
  geo.rotateX(-Math.PI * 0.5);
  return geo;
}

/**
 * Evaluates a straight cylindrical tube connecting arbitrary 3D endpoints `a -> b`.
 */
function createTubeSegment(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  radius: number,
  radialSegments = 10
): THREE.BufferGeometry {
  const va = new THREE.Vector3(a[0], a[1], a[2]);
  const vb = new THREE.Vector3(b[0], b[1], b[2]);
  const dir = new THREE.Vector3().subVectors(vb, va);
  const len = Math.max(1e-4, dir.length());
  const geo = new THREE.CylinderGeometry(radius, radius, len, radialSegments);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.normalize()
  );
  geo.applyQuaternion(quat);
  const mid = va.add(vb).multiplyScalar(0.5);
  geo.translate(mid.x, mid.y, mid.z);
  return geo;
}

/**
 * Evaluates Torino's centered trapezoidal hood power bulge height delta (+0.035m max)
 * over `z ∈ [-1.58, -0.62]` (prompt `+0.62..+1.58`), `x = ±0.28` base -> `±0.19` plateau.
 */
function evalTorinoPowerBulgeDelta(x: number, z: number): number {
  const ax = Math.abs(x);
  if (ax >= 0.28 || z <= -1.58 || z >= -0.62) return 0;
  const fx = ax <= 0.19 ? 1 : (0.28 - ax) / (0.28 - 0.19);
  let fz = 1;
  if (z < -1.48) {
    fz = (z - -1.58) / (-1.48 - -1.58);
  } else if (z > -0.70) {
    fz = (-0.62 - z) / (-0.62 - -0.70);
  }
  return 0.035 * fx * fz;
}

/**
 * Builds a clean multi-column conforming top surface mesh (used for both the trapezoidal
 * hood power bulge and the rally hood livery draping seamlessly over the bulge).
 */
function buildConformingHoodGrid(
  xKnots: readonly number[],
  zKnots: readonly number[],
  evalY: (x: number, z: number) => number,
  normalOffset: number,
  flipUVX: boolean
): THREE.BufferGeometry {
  const xMin = xKnots[0];
  const xMax = xKnots[xKnots.length - 1];
  const xSpan = Math.max(1e-5, xMax - xMin);
  const zMin = zKnots[0];
  const zMax = zKnots[zKnots.length - 1];
  const zSpan = Math.max(1e-5, zMax - zMin);

  const positions: number[] = [];
  const uvs: number[] = [];
  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _c = new THREE.Vector3();
  const _e1 = new THREE.Vector3();
  const _e2 = new THREE.Vector3();
  const _n = new THREE.Vector3();

  const pushTri = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    uv0: [number, number],
    uv1: [number, number],
    uv2: [number, number]
  ) => {
    _a.set(p0[0], p0[1], p0[2]);
    _b.set(p1[0], p1[1], p1[2]);
    _c.set(p2[0], p2[1], p2[2]);
    _e1.subVectors(_b, _a);
    _e2.subVectors(_c, _a);
    _n.crossVectors(_e1, _e2);
    if (_n.lengthSq() < 1e-11) return;
    _n.normalize();
    positions.push(
      _a.x + _n.x * normalOffset, _a.y + _n.y * normalOffset, _a.z + _n.z * normalOffset,
      _b.x + _n.x * normalOffset, _b.y + _n.y * normalOffset, _b.z + _n.z * normalOffset,
      _c.x + _n.x * normalOffset, _c.y + _n.y * normalOffset, _c.z + _n.z * normalOffset
    );
    uvs.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1]);
  };

  for (let iz = 0; iz < zKnots.length - 1; iz++) {
    const z0 = zKnots[iz];
    const z1 = zKnots[iz + 1];
    const v0 = (z0 - zMin) / zSpan;
    const v1 = (z1 - zMin) / zSpan;

    for (let ix = 0; ix < xKnots.length - 1; ix++) {
      const x0 = xKnots[ix];
      const x1 = xKnots[ix + 1];
      const rawU0 = (x0 - xMin) / xSpan;
      const rawU1 = (x1 - xMin) / xSpan;
      const u0 = flipUVX ? 1 - rawU0 : rawU0;
      const u1 = flipUVX ? 1 - rawU1 : rawU1;

      const p00: [number, number, number] = [x0, evalY(x0, z0), z0];
      const p01: [number, number, number] = [x0, evalY(x0, z1), z1];
      const p11: [number, number, number] = [x1, evalY(x1, z1), z1];
      const p10: [number, number, number] = [x1, evalY(x1, z0), z0];

      pushTri(p00, p01, p11, [u0, v0], [u0, v1], [u1, v1]);
      pushTri(p00, p11, p10, [u0, v0], [u1, v1], [u1, v0]);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Evaluates a point `(x, y, z)` lying strictly on the piecewise-linear lofted greenhouse
 * side surface for any `z` in `[-0.55, 1.81]` and height `y` between belt and roof.
 */
function sampleTorinoGreenhouseSide(
  sections: readonly LoftedChassisSection[],
  z: number,
  y: number,
  side: -1 | 1
): [number, number, number] {
  const findByZ = (targetZ: number): LoftedChassisSection => {
    let best = sections[0];
    let bestErr = Math.abs(best.z - targetZ);
    for (let i = 1; i < sections.length; i++) {
      const err = Math.abs(sections[i].z - targetZ);
      if (err < bestErr) {
        best = sections[i];
        bestErr = err;
      }
    }
    return best;
  };

  // For z <= 0.70, A-pillar/front door/cabin share the continuous greenhouse side slope
  if (z <= 0.70) {
    const sA = findByZ(-0.10);
    const sB = findByZ(0.70);
    const t = THREE.MathUtils.clamp((z - sA.z) / Math.max(1e-5, sB.z - sA.z), 0, 1);
    const beltY = sA.belt[1] + (sB.belt[1] - sA.belt[1]) * t;
    const beltX = sA.belt[0] + (sB.belt[0] - sA.belt[0]) * t;
    const roofY = sA.roof[1] + (sB.roof[1] - sA.roof[1]) * t;
    const roofX = sA.roof[0] + (sB.roof[0] - sA.roof[0]) * t;
    const v = THREE.MathUtils.clamp((y - beltY) / Math.max(1e-5, roofY - beltY), 0, 1);
    const x = beltX + (roofX - beltX) * v;
    return [side * x, y, z];
  }

  // Rear cabin & sloped C-pillar bays: [0.70 -> 1.12] and [1.12 -> 1.85]
  const sA = z <= 1.12 ? findByZ(0.70) : findByZ(1.12);
  const sB = z <= 1.12 ? findByZ(1.12) : findByZ(1.85);
  const t = THREE.MathUtils.clamp((z - sA.z) / Math.max(1e-5, sB.z - sA.z), 0, 1);
  const beltX = sA.belt[0] + (sB.belt[0] - sA.belt[0]) * t;
  const beltY = sA.belt[1] + (sB.belt[1] - sA.belt[1]) * t;
  const roofX = sA.roof[0] + (sB.roof[0] - sA.roof[0]) * t;
  const roofY = sA.roof[1] + (sB.roof[1] - sA.roof[1]) * t;
  const v = THREE.MathUtils.clamp((y - beltY) / Math.max(1e-5, roofY - beltY), 0, 1);
  const x = beltX + (roofX - beltX) * v;
  return [side * x, y, z];
}

/**
 * Builds a verified outward-facing side window quad/tri directly from `(z, y)` coordinates
 * sampled on the Torino greenhouse surface, displaced outward along the exact face normal.
 */
function buildSideSurfacePolygon(
  sections: readonly LoftedChassisSection[],
  side: -1 | 1,
  botZY: readonly [number, number][],
  topZY: readonly [number, number][],
  normalOffset: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const _v0 = new THREE.Vector3();
  const _v1 = new THREE.Vector3();
  const _v2 = new THREE.Vector3();
  const _v3 = new THREE.Vector3();
  const _n = new THREE.Vector3();
  const _e1 = new THREE.Vector3();
  const _e2 = new THREE.Vector3();

  const pushTriOutward = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    _e1.subVectors(b, a);
    _e2.subVectors(c, a);
    _n.crossVectors(_e1, _e2);
    if (_n.lengthSq() < 1e-11) return;
    _n.normalize();
    positions.push(
      a.x + _n.x * normalOffset, a.y + _n.y * normalOffset, a.z + _n.z * normalOffset,
      b.x + _n.x * normalOffset, b.y + _n.y * normalOffset, b.z + _n.z * normalOffset,
      c.x + _n.x * normalOffset, c.y + _n.y * normalOffset, c.z + _n.z * normalOffset
    );
    uvs.push(0, 0, 0, 1, 1, 1);
  };

  for (let i = 0; i < botZY.length - 1; i++) {
    const p0 = sampleTorinoGreenhouseSide(sections, botZY[i][0], botZY[i][1], side);
    const p1 = sampleTorinoGreenhouseSide(sections, topZY[i][0], topZY[i][1], side);
    const p2 = sampleTorinoGreenhouseSide(sections, topZY[i + 1][0], topZY[i + 1][1], side);
    const p3 = sampleTorinoGreenhouseSide(sections, botZY[i + 1][0], botZY[i + 1][1], side);

    _v0.set(p0[0], p0[1], p0[2]);
    _v1.set(p1[0], p1[1], p1[2]);
    _v2.set(p2[0], p2[1], p2[2]);
    _v3.set(p3[0], p3[1], p3[2]);

    if (side === 1) {
      pushTriOutward(_v0, _v1, _v2);
      pushTriOutward(_v0, _v2, _v3);
    } else {
      pushTriOutward(_v0, _v3, _v2);
      pushTriOutward(_v0, _v2, _v1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

// Smooth-shaded 8-slice Group B Torino cross-sections (-Z = front, +Z = rear -> prompt Z multiplied by -1):
// Contained 0.985m box-flare stance with softened fender/roof transitions & crisp Group B silhouette
const TORINO_LOFT_SECTIONS: readonly LoftedChassisSection[] = [
  { z: -1.85, bottom: [0.84, 0.22], flare: [0.90, 0.44], belt: [0.86, 0.66], roof: [0.86, 0.66] }, // Bico (+1.85)
  { z: -1.55, bottom: [0.91, 0.16], flare: [0.985, 0.48], belt: [0.93, 0.72], roof: [0.93, 0.72] }, // Início Box-Flare (+1.55)
  { z: -0.70, bottom: [0.91, 0.16], flare: [0.985, 0.48], belt: [0.94, 0.77], roof: [0.94, 0.77] }, // Fim Box-Flare Dt / Coluna A (+0.70)
  { z: -0.55, bottom: [0.90, 0.16], flare: [0.94, 0.46], belt: [0.94, 0.78], roof: [0.94, 0.78] }, // Base do Para-brisa (+0.55)
  { z: -0.10, bottom: [0.90, 0.16], flare: [0.94, 0.46], belt: [0.94, 0.78], roof: [0.74, 1.24] }, // Topo do Para-brisa (+0.10)
  { z:  0.70, bottom: [0.90, 0.16], flare: [0.94, 0.46], belt: [0.94, 0.79], roof: [0.74, 1.24] }, // Fim da Porta / Duto Traseiro (-0.70)
  { z:  1.12, bottom: [0.91, 0.16], flare: [0.985, 0.50], belt: [0.945, 0.80], roof: [0.76, 1.22] }, // Fim do Teto / Coluna C (-1.12)
  { z:  1.85, bottom: [0.86, 0.22], flare: [0.95, 0.52], belt: [0.90, 0.80], roof: [0.74, 0.96] }, // Traseira Kammback (-1.85)
];

function buildTorinoTurbo(
  res: BuildResources,
  bodyGroup: THREE.Group,
  wheelsGroup: THREE.Group,
  frontSteerPivots: THREE.Group[],
  wheelSpinPivots: THREE.Group[],
  _taillightMats: THREE.MeshBasicMaterial[],
  taillightEmissiveMats: THREE.MeshStandardMaterial[]
): BuiltCarSubResult {
  const pal = createCarMaterialPalette(res, 'torino', {
    solidColor: 0xf5b800,
    headlightColor: 0xe0f2fe,
  });
  // Smooth Group B automotive clearcoat on yellow base with continuous shared-vertex normals
  pal.solidPaintMat.flatShading = false;
  pal.solidPaintMat.roughness = 0.26;
  pal.solidPaintMat.metalness = 0.14;
  pal.solidPaintMat.clearcoat = 0.88;
  pal.solidPaintMat.clearcoatRoughness = 0.12;
  pal.solidPaintMat.needsUpdate = true;
  taillightEmissiveMats.push(pal.taillightEmitMat);

  // Exact wheel fitment constants (-Z = front, +Z = rear): 10mm flush inside 0.985 box-flare (0.835 + 0.14 = 0.975 < 0.985)
  const fAxleZ = -1.12;
  const rAxleZ = 1.12;
  const wheelY = 0.33;
  const wheelRadius = 0.33;
  const wheelWidth = 0.28;
  const wheelCenterX = 0.835;

  // Level pitchGroup (rotation.x = 0) so exact 8-slice lofted coordinates & concentric arches align 1:1 with wheelY = 0.33
  const pitchGroup = new THREE.Group();
  bodyGroup.add(pitchGroup);

  const entries: StaticMeshEntry[] = [];

  // Dedicated deep matte-black inner wheel-well & recessed rally light-pod cavity material (#06080e, roughness 0.95)
  const torinoWheelWellMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x06080e,
      roughness: 0.95,
      metalness: 0.02,
      envMapIntensity: 0.05,
      fog: false,
    })
  );

  // 1. Smooth-shaded indexed lofted chassis + contained 0.985m 16-segment box-flares + deep recessed wheel wells & front light-pod pocket
  const loft = buildLoftedChassis(TORINO_LOFT_SECTIONS, {
    axlesZ: [fAxleZ, rAxleZ],
    wheelY,
    archRadius: 0.365,
    segments: 16,
    archBevel: 0.012,
    returnFlangeDx: 0.08,
    tubInnerX: 0.38,
    boxFlareX: 0.985,
    cornerBevel: 0.018,
    faceted: false,
    smoothShell: true,
    frontMaskAperture: {
      halfW: 0.81,
      y0: 0.462,
      y1: 0.638,
      recessDepth: 0.06,
    },
    rearHatchAperture: {
      z0: 1.12,
      z1: 1.85,
      insetU: 0.082,
      insetV: 0.072,
    },
  });

  // Mount main body shell directly as an indexed BufferGeometry (bypassing safeMergeGeometries .toNonIndexed())
  const smoothBodyMesh = new THREE.Mesh(trackGeo(res, loft.bodyGeo), pal.solidPaintMat);
  pitchGroup.add(smoothBodyMesh);
  entries.push({ geometry: loft.wheelWellGeo, material: torinoWheelWellMat });

  // Dedicated Torino trim & Group B rally hardware materials (reused & batched cleanly)
  const bumperMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x141820,
      roughness: 0.75,
      metalness: 0.08,
      envMapIntensity: 0.22,
      fog: false,
    })
  );
  const darkRecessMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x06080e,
      roughness: 0.95,
      metalness: 0.03,
      envMapIntensity: 0.06,
      fog: false,
    })
  );
  const darkMetalRingMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.86,
      roughness: 0.24,
      envMapIntensity: 0.85,
      fog: false,
    })
  );
  const longRangeLensMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0xe0f2fe,
      emissiveIntensity: 0.6,
      roughness: 0.14,
      metalness: 0.10,
      envMapIntensity: 0.65,
      fog: false,
    })
  );
  const rallyFogLensMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.8,
      roughness: 0.14,
      metalness: 0.10,
      envMapIntensity: 0.65,
      fog: false,
    })
  );
  const mudflapMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      roughness: 0.86,
      metalness: 0.04,
      envMapIntensity: 0.14,
      fog: false,
    })
  );
  const fuelCapMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x384150,
      roughness: 0.32,
      metalness: 0.78,
      envMapIntensity: 0.65,
      fog: false,
    })
  );
  const towHookMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.28,
      metalness: 0.72,
      envMapIntensity: 0.72,
      fog: false,
    })
  );
  const rollCageMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.40,
      metalness: 0.48,
      envMapIntensity: 0.50,
      fog: false,
    })
  );

  // 2. Dark automotive glass (#111d2e, roughness 0.06, metalness 0.25, clearcoat 1.0) + matte-black rubber weatherseals
  const loftGlassMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0x111d2e,
      roughness: 0.06,
      metalness: 0.25,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.05,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  // Semi-transparent dark rear hatch glass so internal grey roll cage is clearly visible
  const rearHatchGlassMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0x111d2e,
      roughness: 0.06,
      metalness: 0.25,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.05,
      transparent: true,
      opacity: 0.50,
      depthWrite: false,
      fog: false,
    })
  );
  const rubberFrameMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x0b0e14,
      roughness: 0.90,
      metalness: 0.04,
      envMapIntensity: 0.12,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );

  // Named slice references for the exact 8-slice loft
  const sCowl = TORINO_LOFT_SECTIONS[3]; // z = -0.55 (windshield base / A-pillar base)
  const sWsTop = TORINO_LOFT_SECTIONS[4]; // z = -0.10 (windshield top / A-pillar top)
  const sCpilTop = TORINO_LOFT_SECTIONS[6]; // z =  1.12 (rear roof edge / C-pillar top)
  const sRearTail = TORINO_LOFT_SECTIONS[7]; // z =  1.85 (rear Kammback tail)
  const bevelInset = 0.018;

  // Flat faceted windshield strictly between z = -0.55 and z = -0.10 (cols = 1 -> zero central seam)
  entries.push({
    geometry: buildCrownedPanelQuad(sCowl, sWsTop, bevelInset, 0.042, 0.032, 0.0045, 1),
    material: rubberFrameMat,
  });
  entries.push({
    geometry: buildCrownedPanelQuad(sCowl, sWsTop, bevelInset, 0.064, 0.054, 0.0085, 1),
    material: loftGlassMat,
  });

  // Matte-black Group B windshield sunstrip across top 18% of glass ("TORINO TURBO" white + red detail)
  const sunstripMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      map: getTorinoSunstripTexture(),
      roughness: 0.86,
      metalness: 0.04,
      envMapIntensity: 0.14,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  entries.push({
    geometry: buildTorinoSunstripQuad(sCowl, sWsTop, 0.064, 0.936, 0.7854, 0.946, 0.0112),
    material: sunstripMat,
  });

  // Side windows following A-pillar (-0.55 -> -0.10), divided by 0.08m body-colored B-pillar at z = +0.52,
  // and following the ~40° C-pillar rake (+1.12 -> +1.85)
  for (const side of [-1, 1] as const) {
    // Front door window (A-pillar angle -> B-pillar front edge z = +0.48)
    entries.push({
      geometry: buildSideSurfacePolygon(
        TORINO_LOFT_SECTIONS,
        side,
        [[-0.45, 0.805], [0.48, 0.812]],
        [[-0.04, 1.198], [0.48, 1.198]],
        0.0055
      ),
      material: rubberFrameMat,
    });
    entries.push({
      geometry: buildSideSurfacePolygon(
        TORINO_LOFT_SECTIONS,
        side,
        [[-0.422, 0.824], [0.460, 0.830]],
        [[-0.022, 1.180], [0.460, 1.180]],
        0.009
      ),
      material: loftGlassMat,
    });

    // Rear quarter window (B-pillar rear edge z = +0.56 -> C-pillar rake z = +1.12 -> +1.85)
    entries.push({
      geometry: buildSideSurfacePolygon(
        TORINO_LOFT_SECTIONS,
        side,
        [[0.56, 0.814], [0.70, 0.816], [1.12, 0.820], [1.62, 0.822], [1.74, 0.822]],
        [[0.56, 1.198], [0.70, 1.198], [1.12, 1.178], [1.62, 0.996], [1.74, 0.822]],
        0.0055
      ),
      material: rubberFrameMat,
    });
    entries.push({
      geometry: buildSideSurfacePolygon(
        TORINO_LOFT_SECTIONS,
        side,
        [[0.580, 0.832], [0.70, 0.834], [1.12, 0.838], [1.60, 0.840], [1.70, 0.840]],
        [[0.580, 1.180], [0.70, 1.180], [1.12, 1.160], [1.60, 0.980], [1.70, 0.840]],
        0.009
      ),
      material: loftGlassMat,
    });
  }

  // Flat rear hatch window: hollow rubber perimeter frame + semi-transparent dark glass over real hatch aperture
  entries.push({
    geometry: buildCrownedPanelFrame(sCpilTop, sRearTail, bevelInset, 0.056, 0.048, 0.088, 0.078, 0.0045),
    material: rubberFrameMat,
  });
  entries.push({
    geometry: buildCrownedPanelQuad(sCpilTop, sRearTail, bevelInset, 0.080, 0.070, 0.0085, 1),
    material: rearHatchGlassMat,
  });

  // 2A. Sealed matte-black rear interior cavity + Grey Group B Roll Cage (#64748b) clearly visible through dark rear glass
  const rearCargoFloor = new THREE.BoxGeometry(1.38, 0.04, 1.08);
  rearCargoFloor.translate(0, 0.80, 1.26);
  entries.push({ geometry: rearCargoFloor, material: darkRecessMat });

  const rearFrontPartition = new THREE.BoxGeometry(1.40, 0.44, 0.04);
  rearFrontPartition.translate(0, 1.00, 0.74);
  entries.push({ geometry: rearFrontPartition, material: darkRecessMat });

  const rearTailPartition = new THREE.BoxGeometry(1.36, 0.22, 0.04);
  rearTailPartition.translate(0, 0.88, 1.80);
  entries.push({ geometry: rearTailPartition, material: darkRecessMat });

  for (const side of [-1, 1] as const) {
    const innerSideWall = new THREE.BoxGeometry(0.04, 0.42, 1.08);
    innerSideWall.translate(side * 0.69, 0.99, 1.26);
    entries.push({ geometry: innerSideWall, material: darkRecessMat });
  }

  // Tubular Grey Group B Roll Cage (radius 0.022) from z = +0.95 to z = +1.44 (prompt -0.95..-1.44)
  const cageR = 0.022;
  entries.push({ geometry: createTubeSegment([-0.55, 0.82, 0.95], [-0.50, 1.16, 0.95], cageR, 8), material: rollCageMat });
  entries.push({ geometry: createTubeSegment([0.55, 0.82, 0.95], [0.50, 1.16, 0.95], cageR, 8), material: rollCageMat });
  entries.push({ geometry: createTubeSegment([-0.51, 1.16, 0.95], [0.51, 1.16, 0.95], cageR, 8), material: rollCageMat });
  entries.push({ geometry: createTubeSegment([-0.53, 0.96, 0.96], [0.53, 0.96, 0.96], cageR * 0.85, 8), material: rollCageMat });
  entries.push({ geometry: createTubeSegment([-0.49, 1.15, 0.96], [-0.49, 0.85, 1.44], cageR, 8), material: rollCageMat });
  entries.push({ geometry: createTubeSegment([0.49, 1.15, 0.96], [0.49, 0.85, 1.44], cageR, 8), material: rollCageMat });
  entries.push({ geometry: createTubeSegment([-0.50, 0.86, 1.44], [0.50, 0.86, 1.44], cageR * 0.9, 8), material: rollCageMat });
  // Bold diagonal X-brace clearly legible through dark rear hatch glass
  entries.push({ geometry: createTubeSegment([-0.48, 1.14, 0.97], [0.48, 0.86, 1.43], cageR * 0.9, 8), material: rollCageMat });
  entries.push({ geometry: createTubeSegment([0.48, 1.14, 0.97], [-0.48, 0.86, 1.43], cageR * 0.9, 8), material: rollCageMat });

  // 2B. Strictly Flat Hood & Roof Evaluators (zero central crown crease) + Faceted Central Power Bulge + Rally Livery
  const evalHoodY = (z: number): number => {
    if (z <= -1.55) {
      const t = THREE.MathUtils.clamp((z - -1.85) / (-1.55 - -1.85), 0, 1);
      return 0.66 + (0.72 - 0.66) * t;
    }
    if (z <= -0.70) {
      const t = THREE.MathUtils.clamp((z - -1.55) / (-0.70 - -1.55), 0, 1);
      return 0.72 + (0.77 - 0.72) * t;
    }
    const t = THREE.MathUtils.clamp((z - -0.70) / (-0.55 - -0.70), 0, 1);
    return 0.77 + (0.78 - 0.77) * t;
  };
  const evalRoofY = (z: number): number => {
    if (z <= 0.70) return 1.24;
    const t = THREE.MathUtils.clamp((z - 0.70) / (1.12 - 0.70), 0, 1);
    return 1.24 + (1.22 - 1.24) * t;
  };

  // Faceted trapezoidal central hood power bulge (no x = 0 split line -> pure flat plateau)
  entries.push({
    geometry: buildConformingHoodGrid(
      [-0.28, -0.19, 0.19, 0.28],
      [-1.58, -1.48, -0.70, -0.62],
      (x, z) => evalHoodY(z) + evalTorinoPowerBulgeDelta(x, z),
      0.001,
      false
    ),
    material: pal.solidPaintMat,
  });

  const mkLiveryDecalMat = (
    map: THREE.CanvasTexture,
    matte = false,
    offsetFactor = -2
  ): THREE.Material =>
    trackMat(
      res,
      matte
        ? new THREE.MeshStandardMaterial({
            map,
            transparent: true,
            alphaTest: 0.08,
            depthWrite: false,
            roughness: 0.78,
            metalness: 0.05,
            envMapIntensity: 0.16,
            fog: false,
            polygonOffset: true,
            polygonOffsetFactor: offsetFactor,
            polygonOffsetUnits: offsetFactor,
          })
        : new THREE.MeshPhysicalMaterial({
            map,
            transparent: true,
            alphaTest: 0.08,
            depthWrite: false,
            roughness: 0.32,
            metalness: 0.12,
            clearcoat: 0.55,
            clearcoatRoughness: 0.18,
            envMapIntensity: 0.42,
            fog: false,
            polygonOffset: true,
            polygonOffsetFactor: offsetFactor,
            polygonOffsetUnits: offsetFactor,
          })
    );

  const hoodLiveryMat = mkLiveryDecalMat(getTorinoHoodLiveryTexture(), false, -2);
  const roofLiveryMat = mkLiveryDecalMat(getTorinoRoofLiveryTexture(), false, -2);

  // Hood & flat roof rally liveries draping cleanly across the power bulge with zero clipping
  entries.push({
    geometry: buildConformingHoodGrid(
      [-0.80, -0.28, -0.19, 0.19, 0.28, 0.80],
      [-1.50, -1.48, -0.70, -0.62, -0.60],
      (x, z) => evalHoodY(z) + evalTorinoPowerBulgeDelta(x, z),
      0.0045,
      true
    ),
    material: hoodLiveryMat,
  });
  entries.push({
    geometry: buildConformingHoodGrid(
      [-0.68, 0.68],
      [-0.09, 0.70, 1.11],
      (_x, z) => evalRoofY(z),
      0.0045,
      true
    ),
    material: roofLiveryMat,
  });

  // Group B 32° side diagonal stripes (white / rally red / dark blue), door "TORINO 86" plates,
  // matte-black "TURBO 4WD" lower rocker bands, and seamless rear box-flare + C-pillar wrap
  for (const side of [-1, 1] as const) {
    const sillLiveryMat = mkLiveryDecalMat(getTorinoSillLiveryTexture(side), true, -2);
    const doorLiveryMat = mkLiveryDecalMat(getTorinoDoorLiveryTexture(side), false, -2);
    const quarterLiveryMat = mkLiveryDecalMat(getTorinoRearQuarterLiveryTexture(side), false, -1);

    // Lower sill below rub strip (y ∈ [0.168, 0.452]) — diagonal stripe roots + matte-black "TURBO 4WD"
    entries.push({
      geometry: buildTorinoSideBandDecal(
        side,
        -0.54,
        0.69,
        0.168,
        0.452,
        (y) => 0.90 + 0.04 * ((y - 0.16) / 0.30),
        0.0038
      ),
      material: sillLiveryMat,
    });

    // Upper door above rub strip (y ∈ [0.502, 0.778]) — 32° diagonal stripes + white "TORINO / 86" plate
    entries.push({
      geometry: buildTorinoSideBandDecal(side, -0.54, 0.69, 0.502, 0.778, () => 0.94, 0.0038),
      material: doorLiveryMat,
    });

    // Rear box-flare cheek + upper shoulder + rear quarter + C-pillar (masked cleanly behind quarter window)
    entries.push({
      geometry: buildTorinoRearQuarterDecal(TORINO_LOFT_SECTIONS, side, 0.0025),
      material: quarterLiveryMat,
    });
  }

  // 2 dark faceted hood air vents at x = ±0.46, z = -1.15 on flat hood
  const hoodPitchX = -Math.atan2(0.77 - 0.72, -0.70 - -1.55);
  const ventY = evalHoodY(-1.15);
  for (const side of [-1, 1] as const) {
    const vx = side * 0.46;
    const ventBezel = createBeveledBox(0.19, 0.018, 0.26, 0.004, 1);
    ventBezel.rotateX(hoodPitchX);
    ventBezel.translate(vx, ventY + 0.006, -1.15);
    entries.push({ geometry: ventBezel, material: rubberFrameMat });

    const ventPocket = createBeveledBox(0.148, 0.012, 0.21, 0.003, 1);
    ventPocket.rotateX(hoodPitchX);
    ventPocket.translate(vx, ventY + 0.011, -1.15);
    entries.push({ geometry: ventPocket, material: darkRecessMat });

    for (const dz of [-0.062, 0.0, 0.062]) {
      const louver = createBeveledBox(0.142, 0.009, 0.030, 0.002, 1);
      louver.rotateX(hoodPitchX + 0.24);
      louver.translate(vx, ventY + 0.014 - dz * Math.sin(hoodPitchX), -1.15 + dz);
      entries.push({ geometry: louver, material: pal.glossBlackMat });
    }
  }

  // 2 metallic rally hood pins at x = ±0.56, z = -1.66 on flat nose hood
  const frontHoodPitchX = -Math.atan2(0.72 - 0.66, -1.55 - -1.85);
  const pinY = evalHoodY(-1.66);
  for (const side of [-1, 1] as const) {
    const px = side * 0.56;
    const scuffPlate = new THREE.CylinderGeometry(0.022, 0.024, 0.004, 10);
    scuffPlate.rotateX(frontHoodPitchX);
    scuffPlate.translate(px, pinY + 0.003, -1.66);
    entries.push({ geometry: scuffPlate, material: pal.chromeMat });

    const pinStud = new THREE.CylinderGeometry(0.005, 0.005, 0.014, 8);
    pinStud.rotateX(frontHoodPitchX);
    pinStud.translate(px, pinY + 0.009, -1.66);
    entries.push({ geometry: pinStud, material: pal.chromeMat });

    const pinClip = createBeveledBox(0.036, 0.004, 0.005, 0.001, 1);
    pinClip.rotateY(side * 0.35);
    pinClip.rotateX(frontHoodPitchX);
    pinClip.translate(px + side * 0.008, pinY + 0.013, -1.66);
    entries.push({ geometry: pinClip, material: pal.chromeMat });
  }

  // 3. Exclusive Group B Front Optical Unit — Recessed -0.06m inside the open black front mask (z ∈ [-1.85, -1.79])
  //    - Central recessed black grille with vertical center divider (x ∈ [-0.33, +0.33])
  //    - 4 independent headlamps in faceted geometric niches with dark metallic rings (#334155):
  //      * 2 Outer Long-Range Lamps (x = ±0.64): cool-white faceted lenses (#e0f2fe, emissiveIntensity 0.6)
  //      * 2 Inner Rally Fog Lamps (x = ±0.44): amber-yellow faceted lenses (#f59e0b, emissiveIntensity 0.8)
  const maskFrontZ = -1.848;
  const maskRecessZ = -1.795;

  // Perimeter matte-black bezel framing the recessed Group B mask opening
  const maskTopLip = createBeveledBox(1.64, 0.016, 0.056, 0.002, 1);
  maskTopLip.translate(0, 0.634, -1.824);
  entries.push({ geometry: maskTopLip, material: bumperMat });

  const maskBotLip = createBeveledBox(1.64, 0.016, 0.056, 0.002, 1);
  maskBotLip.translate(0, 0.466, -1.824);
  entries.push({ geometry: maskBotLip, material: bumperMat });

  // Central cut-out black grille (x ∈ [-0.33, +0.33]) with horizontal slats & bold vertical center divider
  const grilleCenterDivider = createBeveledBox(0.028, 0.168, 0.054, 0.003, 1);
  grilleCenterDivider.translate(0, 0.55, -1.824);
  entries.push({ geometry: grilleCenterDivider, material: bumperMat });

  for (const gy of [0.495, 0.523, 0.550, 0.577, 0.605]) {
    const grilleSlat = createBeveledBox(0.66, 0.008, 0.036, 0.002, 1);
    grilleSlat.translate(0, gy, -1.816);
    entries.push({ geometry: grilleSlat, material: pal.glossBlackMat });
  }

  // Faceted geometric vertical niche walls separating central grille, inner fog lamps, outer long-range lamps & corner indicators
  for (const side of [-1, 1] as const) {
    for (const wallX of [0.34, 0.54, 0.735] as const) {
      const nicheWall = createBeveledBox(0.016, 0.168, 0.056, 0.002, 1);
      nicheWall.translate(side * wallX, 0.55, -1.824);
      entries.push({ geometry: nicheWall, material: bumperMat });
    }

    // Compact faceted amber turn indicator tucked cleanly at outer mask edge (x = ±0.768)
    const cornerTurn = createBeveledBox(0.044, 0.122, 0.018, 0.002, 1);
    cornerTurn.translate(side * 0.768, 0.55, maskFrontZ + 0.012);
    entries.push({ geometry: cornerTurn, material: pal.amberEmitMat });
  }

  const torinoBloom: OpticalBloomSpriteSpec[] = [];

  for (const side of [-1, 1] as const) {
    // A) Outer Long-Range Headlamp (x = ±0.64, y = 0.55): faceted cool-white lens (#e0f2fe, emissiveIntensity 0.6)
    const outerX = side * 0.64;
    const outerPod = new THREE.CylinderGeometry(0.072, 0.056, 0.046, 12);
    outerPod.rotateX(Math.PI * 0.5);
    outerPod.translate(outerX, 0.55, maskRecessZ - 0.022);
    entries.push({ geometry: outerPod, material: bumperMat });

    const outerRing = new THREE.TorusGeometry(0.068, 0.009, 6, 12);
    outerRing.translate(outerX, 0.55, maskFrontZ + 0.008);
    entries.push({ geometry: outerRing, material: darkMetalRingMat });

    const outerLens = new THREE.CylinderGeometry(0.061, 0.061, 0.012, 12);
    outerLens.rotateX(Math.PI * 0.5);
    outerLens.translate(outerX, 0.55, maskFrontZ + 0.014);
    entries.push({ geometry: outerLens, material: longRangeLensMat });

    torinoBloom.push({
      x: outerX,
      y: 0.55,
      z: maskFrontZ - 0.026,
      scaleX: 0.34,
      scaleY: 0.34,
      color: 0xe0f2fe,
      opacity: 0.34,
    });

    // B) Inner Rally Fog Lamp (x = ±0.44, y = 0.55): faceted amber-yellow lens (#f59e0b, emissiveIntensity 0.8)
    const innerX = side * 0.44;
    const innerPod = new THREE.CylinderGeometry(0.066, 0.050, 0.046, 12);
    innerPod.rotateX(Math.PI * 0.5);
    innerPod.translate(innerX, 0.55, maskRecessZ - 0.022);
    entries.push({ geometry: innerPod, material: bumperMat });

    const innerRing = new THREE.TorusGeometry(0.062, 0.0085, 6, 12);
    innerRing.translate(innerX, 0.55, maskFrontZ + 0.008);
    entries.push({ geometry: innerRing, material: darkMetalRingMat });

    const innerLens = new THREE.CylinderGeometry(0.055, 0.055, 0.012, 12);
    innerLens.rotateX(Math.PI * 0.5);
    innerLens.translate(innerX, 0.55, maskFrontZ + 0.014);
    entries.push({ geometry: innerLens, material: rallyFogLensMat });

    torinoBloom.push({
      x: innerX,
      y: 0.55,
      z: maskFrontZ - 0.026,
      scaleX: 0.32,
      scaleY: 0.32,
      color: 0xf59e0b,
      opacity: 0.38,
    });
  }

  // 4. Tapered 45° Wrap-Around Matte-Black Front Bumper (#141820) + 2 Trapezoidal Brake Air Intakes + Intercooler + Tow Hook
  const fbTopBeam = createBeveledBox(0.94, 0.044, 0.075, 0.007, 2);
  fbTopBeam.translate(0, 0.397, -1.8925);
  entries.push({ geometry: fbTopBeam, material: bumperMat });

  const fbBotBeam = createBeveledBox(0.94, 0.032, 0.075, 0.006, 2);
  fbBotBeam.translate(0, 0.276, -1.8925);
  entries.push({ geometry: fbBotBeam, material: bumperMat });

  for (const side of [-1, 1] as const) {
    // Unified 45°-tapered wrap-around cheek + side wing (|x| ∈ [0.46, 0.94], z: -1.93 -> -1.87 taper -> -1.60 wing)
    const fbCheekPts: [number, number][] = side === 1
      ? [
          [0.467, -1.923],
          [0.760, -1.923],
          [0.933, -1.863],
          [0.933, -1.607],
          [0.887, -1.607],
          [0.887, -1.835],
          [0.740, -1.862],
          [0.467, -1.862],
        ]
      : [
          [-0.933, -1.607],
          [-0.933, -1.863],
          [-0.760, -1.923],
          [-0.467, -1.923],
          [-0.467, -1.862],
          [-0.740, -1.862],
          [-0.887, -1.835],
          [-0.887, -1.607],
        ];
    const fbCheekWrap = createTaperedPlanExtrusion(fbCheekPts, 0.16, 0.007, 2);
    fbCheekWrap.translate(0, 0.34, 0);
    entries.push({ geometry: fbCheekWrap, material: bumperMat });

    // 2 Trapezoidal Front Brake Cooling Air Intakes embedded in the outer bumper flanks (x = ±0.63, y = 0.34, z = -1.928)
    const ductFrameShape = new THREE.Shape();
    ductFrameShape.moveTo(-0.125, -0.046);
    ductFrameShape.lineTo(0.125, -0.046);
    ductFrameShape.lineTo(0.095, 0.046);
    ductFrameShape.lineTo(-0.095, 0.046);
    ductFrameShape.closePath();
    const ductFrame = createBeveledPart(ductFrameShape, 0.020, 0.004, 1, 4);
    ductFrame.translate(side * 0.63, 0.34, -1.926);
    entries.push({ geometry: ductFrame, material: pal.glossBlackMat });

    const ductPocketShape = new THREE.Shape();
    ductPocketShape.moveTo(-0.104, -0.032);
    ductPocketShape.lineTo(0.104, -0.032);
    ductPocketShape.lineTo(0.078, 0.032);
    ductPocketShape.lineTo(-0.078, 0.032);
    ductPocketShape.closePath();
    const ductPocket = createBeveledPart(ductPocketShape, 0.010, 0.002, 1, 4);
    ductPocket.translate(side * 0.63, 0.34, -1.933);
    entries.push({ geometry: ductPocket, material: darkRecessMat });

    const ductVane = createBeveledBox(0.175, 0.008, 0.014, 0.002, 1);
    ductVane.translate(side * 0.63, 0.34, -1.935);
    entries.push({ geometry: ductVane, material: bumperMat });

    // Subtle vertical chin-lip mounting strut
    const lipStrut = createBeveledBox(0.024, 0.11, 0.024, 0.003, 1);
    lipStrut.translate(side * 0.46, 0.21, -1.87);
    entries.push({ geometry: lipStrut, material: bumperMat });
  }

  // Front Chin Lip with matching 45° outer corner taper (|x| > 0.76: -1.90 -> -1.84 at |x| = 0.91)
  const chinLipPts: [number, number][] = [
    [-0.905, -1.665],
    [-0.905, -1.835],
    [-0.760, -1.895],
    [0.760, -1.895],
    [0.905, -1.835],
    [0.905, -1.665],
  ];
  const frontChinLip = createTaperedPlanExtrusion(chinLipPts, 0.024, 0.005, 2);
  frontChinLip.translate(0, 0.15, 0);
  entries.push({ geometry: frontChinLip, material: bumperMat });

  // Central Intercooler recessed cleanly inside the front bumper aperture (x: [-0.46, 0.46], y: [0.285, 0.375])
  const icPocket = createBeveledBox(0.92, 0.105, 0.030, 0.004, 1);
  icPocket.translate(0, 0.332, -1.862);
  entries.push({ geometry: icPocket, material: darkRecessMat });

  for (const side of [-1, 1] as const) {
    const endTank = createBeveledBox(0.058, 0.092, 0.018, 0.003, 1);
    endTank.translate(side * 0.41, 0.332, -1.882);
    entries.push({ geometry: endTank, material: pal.chromeMat });
  }
  for (let fi = 0; fi < 4; fi++) {
    const fy = 0.298 + fi * 0.022;
    const fin = createBeveledBox(0.76, 0.009, 0.016, 0.002, 1);
    fin.translate(0, fy, -1.884);
    entries.push({ geometry: fin, material: pal.intercoolerMat });
  }

  // Red metallic Group B front tow hook (#dc2626) at exact lower-right front position X = +0.50, Y = 0.22, Z = -1.92 (prompt +1.92)
  const towShank = createBeveledBox(0.022, 0.022, 0.070, 0.003, 1);
  towShank.translate(0.50, 0.22, -1.875);
  entries.push({ geometry: towShank, material: bumperMat });

  const towRing = new THREE.TorusGeometry(0.034, 0.0085, 8, 14);
  towRing.rotateX(Math.PI * 0.5);
  towRing.translate(0.50, 0.22, -1.92);
  entries.push({ geometry: towRing, material: towHookMat });

  // 5. Rear Fascia at z = +1.856 + Tapered 45° Wrap-Around Rear Bumper (#141820) + Exhaust Cutout + TRN-86 Plate
  const rearMaskZ = 1.856;
  const rearBand = createBeveledBox(1.72, 0.16, 0.020, 0.004, 1);
  rearBand.translate(0, 0.64, rearMaskZ - 0.006);
  entries.push({ geometry: rearBand, material: pal.weathersealMat });

  // Matte-black center slatted rally garnish between left & right taillights
  for (const rgy of [0.605, 0.640, 0.675]) {
    const rearSlat = createBeveledBox(0.54, 0.012, 0.012, 0.002, 1);
    rearSlat.translate(0, rgy, rearMaskZ + 0.003);
    entries.push({ geometry: rearSlat, material: pal.glossBlackMat });
  }

  // Segmented red/amber emissive taillights on both left (-X) and right (+X)
  for (const side of [-1, 1] as const) {
    const amberSeg = createBeveledBox(0.125, 0.116, 0.014, 0.003, 1);
    amberSeg.translate(side * 0.745, 0.64, rearMaskZ + 0.005);
    entries.push({ geometry: amberSeg, material: pal.amberEmitMat });

    const redSeg1 = createBeveledBox(0.135, 0.116, 0.014, 0.003, 1);
    redSeg1.translate(side * 0.595, 0.64, rearMaskZ + 0.005);
    entries.push({ geometry: redSeg1, material: pal.taillightEmitMat });

    const redSeg2 = createBeveledBox(0.135, 0.116, 0.014, 0.003, 1);
    redSeg2.translate(side * 0.440, 0.64, rearMaskZ + 0.005);
    entries.push({ geometry: redSeg2, material: pal.taillightEmitMat });

    const revSeg = createBeveledBox(0.056, 0.092, 0.012, 0.002, 1);
    revSeg.translate(side * 0.325, 0.64, rearMaskZ + 0.004);
    entries.push({ geometry: revSeg, material: pal.headlightEmitMat });

    torinoBloom.push({
      x: side * 0.55,
      y: 0.64,
      z: rearMaskZ + 0.040,
      scaleX: 0.50,
      scaleY: 0.32,
      color: 0xff2424,
      opacity: 0.34,
    });
  }

  // Tapered 45° Wrap-Around Rear Bumper (outer corners |x| > 0.76 chamfered inward by 0.06m along Z)
  const rearUpperPts: [number, number][] = [
    [-0.933, 1.607],
    [-0.933, 1.863],
    [-0.760, 1.923],
    [0.760, 1.923],
    [0.933, 1.863],
    [0.933, 1.607],
    [0.887, 1.607],
    [0.887, 1.835],
    [0.740, 1.862],
    [-0.740, 1.862],
    [-0.887, 1.835],
    [-0.887, 1.607],
  ];
  const rbTopBeam = createTaperedPlanExtrusion(rearUpperPts, 0.092, 0.007, 2);
  rbTopBeam.translate(0, 0.374, 0);
  entries.push({ geometry: rbTopBeam, material: bumperMat });

  for (const side of [-1, 1] as const) {
    // Tapered lower wrap-around rear bumper corners flanking central exhaust cutout (x ∈ [-0.42, +0.42])
    const rbLowerPts: [number, number][] = side === 1
      ? [
          [0.427, 1.862],
          [0.740, 1.862],
          [0.887, 1.835],
          [0.887, 1.607],
          [0.933, 1.607],
          [0.933, 1.863],
          [0.760, 1.923],
          [0.427, 1.923],
        ]
      : [
          [-0.933, 1.863],
          [-0.933, 1.607],
          [-0.887, 1.607],
          [-0.887, 1.835],
          [-0.740, 1.862],
          [-0.427, 1.862],
          [-0.427, 1.923],
          [-0.760, 1.923],
        ];
    const rbLowerWrap = createTaperedPlanExtrusion(rbLowerPts, 0.070, 0.007, 2);
    rbLowerWrap.translate(0, 0.295, 0);
    entries.push({ geometry: rbLowerWrap, material: bumperMat });
  }

  // Dark inner backing behind central lower exhaust cutout
  const exhaustCutoutBack = createBeveledBox(0.84, 0.082, 0.032, 0.004, 1);
  exhaustCutoutBack.translate(0, 0.285, 1.862);
  entries.push({ geometry: exhaustCutoutBack, material: darkRecessMat });

  // 2 solid chrome cylindrical exhaust tips cleanly framed inside the central lower rear bumper cutout
  for (const side of [-1, 1] as const) {
    buildSolidExhaustPipe({
      x: side * 0.26,
      y: 0.275,
      z: 1.938,
      radius: 0.048,
      length: 0.22,
      style: 'chrome',
      metalMat: pal.exhaustMetalMat,
      boreMat: pal.exhaustBoreMat,
      entries,
    });
  }

  // Centered TRN-86 license plate at z = +1.87, y = 0.46
  const plateFrame = createBeveledBox(0.44, 0.126, 0.016, 0.004, 1);
  plateFrame.translate(0, 0.46, 1.864);
  entries.push({ geometry: plateFrame, material: bumperMat });

  const plateMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      map: getTorinoPlateTexture(),
      roughness: 0.38,
      metalness: 0.12,
      envMapIntensity: 0.28,
      fog: false,
    })
  );
  const plateFace = new THREE.PlaneGeometry(0.40, 0.108);
  plateFace.translate(0, 0.46, 1.873);
  entries.push({ geometry: plateFace, material: plateMat });

  addOpticalBloomSprites(res, pitchGroup, torinoBloom);

  // 5B. Physical Body Details (Side Rub Strip, Recessed Door Handles, Flat Windshield Wipers, Right-Side Fuel Cap)
  for (const side of [-1, 1] as const) {
    // Side Rub Strip (Friso Lateral): matte black height = 0.04, depth = 0.015, z ∈ [-0.68, +0.68], y = 0.48
    const rubStrip = createBeveledBox(0.015, 0.04, 1.36, 0.003, 1);
    rubStrip.translate(side * 0.944, 0.48, 0);
    entries.push({ geometry: rubStrip, material: bumperMat });

    // Recessed Matte-Black Door Handle at z = +0.35, y = 0.71, x = ±0.945
    const handlePocket = createBeveledBox(0.008, 0.046, 0.140, 0.002, 1);
    handlePocket.translate(side * 0.942, 0.71, 0.35);
    entries.push({ geometry: handlePocket, material: darkRecessMat });

    const handleBar = createBeveledBox(0.016, 0.020, 0.122, 0.004, 2);
    handleBar.translate(side * 0.950, 0.71, 0.35);
    entries.push({ geometry: handleBar, material: bumperMat });

    for (const dz of [-0.046, 0.046]) {
      const handlePost = createBeveledBox(0.014, 0.018, 0.016, 0.002, 1);
      handlePost.translate(side * 0.945, 0.71, 0.35 + dz);
      entries.push({ geometry: handlePost, material: bumperMat });
    }
  }

  // Windshield Wipers: 2 thin matte-black arms & blades hugging the flat windshield plane
  for (const pivotX of [-0.44, 0.08] as const) {
    const pivotBoss = new THREE.CylinderGeometry(0.011, 0.013, 0.016, 8);
    pivotBoss.rotateX(-0.78);
    pivotBoss.translate(pivotX, 0.79, -0.53);
    entries.push({ geometry: pivotBoss, material: bumperMat });

    const pStart: [number, number, number] = [pivotX, 0.792, -0.532];
    const pElbow: [number, number, number] = [pivotX + 0.14, 0.858, -0.468];
    const pTip: [number, number, number] = [pivotX + 0.25, 0.888, -0.438];
    entries.push({ geometry: createTubeSegment(pStart, pElbow, 0.0045, 6), material: bumperMat });
    entries.push({ geometry: createTubeSegment(pElbow, pTip, 0.004, 6), material: bumperMat });

    const bladeA: [number, number, number] = [pivotX + 0.07, 0.840, -0.483];
    const bladeB: [number, number, number] = [pivotX + 0.43, 0.935, -0.390];
    entries.push({ geometry: createTubeSegment(bladeA, bladeB, 0.0055, 6), material: rubberFrameMat });
  }

  // Dark metallic Fuel Cap disk on right rear quarter (z = +1.28, y = 0.73)
  const fuelCapRecess = new THREE.CylinderGeometry(0.054, 0.056, 0.010, 14);
  fuelCapRecess.rotateZ(-(Math.PI * 0.5 - 0.68));
  fuelCapRecess.translate(0.968, 0.736, 1.28);
  entries.push({ geometry: fuelCapRecess, material: darkRecessMat });

  const fuelCapDisk = new THREE.CylinderGeometry(0.044, 0.046, 0.012, 14);
  fuelCapDisk.rotateZ(-(Math.PI * 0.5 - 0.68));
  fuelCapDisk.translate(0.972, 0.739, 1.28);
  entries.push({ geometry: fuelCapDisk, material: fuelCapMat });

  // 6. Signature Group B Rally Hardware anchored cleanly to the flat 8-slice loft
  // Twin-Deck (Biplane) Group B Rear Wing on C-pillar at z = +1.14 (prompt z = -1.14)
  const lowerWingDeck = createBeveledBox(1.48, 0.032, 0.22, 0.005, 1);
  lowerWingDeck.rotateX(0.08);
  lowerWingDeck.translate(0, 1.242, 1.14);
  entries.push({ geometry: lowerWingDeck, material: pal.solidPaintMat });

  const upperWingDeck = createBeveledBox(1.44, 0.026, 0.16, 0.004, 1);
  upperWingDeck.rotateX(0.16);
  upperWingDeck.translate(0, 1.332, 1.19);
  entries.push({ geometry: upperWingDeck, material: pal.solidPaintMat });

  // Center spine stripe continuation across top of upper rear wing deck & roof scoop
  const scoopStripeMat = mkLiveryDecalMat(getTorinoScoopLiveryTexture(), false, -2);
  const wingStripeQuad = new THREE.PlaneGeometry(0.212, 0.152);
  wingStripeQuad.rotateX(-Math.PI * 0.5 + 0.16);
  wingStripeQuad.translate(0, 1.332 + 0.0158 * Math.cos(0.16), 1.19 + 0.0158 * Math.sin(0.16));
  entries.push({ geometry: wingStripeQuad, material: scoopStripeMat });

  // Center anchor & twin matte-black inner stanchions linking C-pillar roof edge to both decks
  const roofWingAnchor = createBeveledBox(0.28, 0.042, 0.12, 0.004, 1);
  roofWingAnchor.translate(0, 1.224, 1.12);
  entries.push({ geometry: roofWingAnchor, material: pal.glossBlackMat });

  for (const side of [-1, 1] as const) {
    // Tall faceted side endplates painted in matte-black/red Group B contrast with crisp white "86" decal
    const endplateShape = new THREE.Shape();
    endplateShape.moveTo(-0.12, -0.04);
    endplateShape.lineTo(0.14, -0.02);
    endplateShape.lineTo(0.17, 0.14);
    endplateShape.lineTo(-0.04, 0.14);
    endplateShape.closePath();
    const endplate = createBeveledPart(endplateShape, 0.022, 0.003, 1, 4);
    endplate.rotateY(-Math.PI * 0.5);
    endplate.translate(side * 0.738, 1.225, 1.15);
    entries.push({ geometry: endplate, material: bumperMat });

    const endplateDecalMat = trackMat(
      res,
      new THREE.MeshPhysicalMaterial({
        map: getTorinoEndplateDecalTexture(side),
        roughness: 0.36,
        metalness: 0.10,
        clearcoat: 0.45,
        clearcoatRoughness: 0.22,
        envMapIntensity: 0.32,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );
    entries.push({ geometry: buildTorinoEndplateDecal(side), material: endplateDecalMat });

    // Lower deck mounting pylon to C-pillar roof edge
    const wingPylon = createBeveledBox(0.026, 0.065, 0.12, 0.003, 1);
    wingPylon.rotateX(0.22);
    wingPylon.translate(side * 0.48, 1.222, 1.115);
    entries.push({ geometry: wingPylon, material: pal.glossBlackMat });

    // Interplane vertical vane strut tying lower & upper decks cleanly
    const interStrut = createBeveledBox(0.018, 0.092, 0.095, 0.002, 1);
    interStrut.rotateX(0.24);
    interStrut.translate(side * 0.36, 1.286, 1.168);
    entries.push({ geometry: interStrut, material: pal.glossBlackMat });
  }

  // Faceted Group B Roof Scoop centered at z = +0.05 seated cleanly on flat roof (y = 1.24)
  const scoopProfile = new THREE.Shape();
  scoopProfile.moveTo(-0.145, 0.0);
  scoopProfile.lineTo(0.180, 0.0);
  scoopProfile.lineTo(0.080, 0.056);
  scoopProfile.lineTo(-0.070, 0.066);
  scoopProfile.lineTo(-0.145, 0.058);
  scoopProfile.closePath();
  const scoopShell = createBeveledPart(scoopProfile, 0.24, 0.005, 1, 4);
  scoopShell.rotateY(-Math.PI * 0.5);
  scoopShell.translate(0, 1.24, 0.05);
  entries.push({ geometry: scoopShell, material: pal.solidPaintMat });

  // Flush center rally stripe continuation draping cleanly over the roof scoop toward the rear wing
  const evalScoopTopY = (z: number): number => {
    if (z <= -0.020) {
      const t = THREE.MathUtils.clamp((z - -0.095) / (-0.020 - -0.095), 0, 1);
      return 1.298 + (1.306 - 1.298) * t;
    }
    if (z <= 0.130) {
      const t = THREE.MathUtils.clamp((z - -0.020) / (0.130 - -0.020), 0, 1);
      return 1.306 + (1.296 - 1.306) * t;
    }
    const t = THREE.MathUtils.clamp((z - 0.130) / (0.230 - 0.130), 0, 1);
    return 1.296 + (1.240 - 1.296) * t;
  };
  entries.push({
    geometry: buildConformingHoodGrid(
      [-0.106, 0.106],
      [-0.090, -0.020, 0.130, 0.226],
      (_x, z) => evalScoopTopY(z),
      0.0062,
      true
    ),
    material: scoopStripeMat,
  });

  const scoopMouth = createBeveledBox(0.196, 0.044, 0.024, 0.003, 1);
  scoopMouth.translate(0, 1.270, -0.092);
  entries.push({ geometry: scoopMouth, material: darkRecessMat });

  const scoopVane = createBeveledBox(0.012, 0.044, 0.030, 0.002, 1);
  scoopVane.translate(0, 1.270, -0.094);
  entries.push({ geometry: scoopVane, material: bumperMat });

  // Rear Box-Flare Brake Cooling Air Intakes on leading step face of rear flares (z = +0.71, y = 0.34..0.52)
  for (const side of [-1, 1] as const) {
    const intakeHousing = createBeveledBox(0.058, 0.185, 0.054, 0.004, 1);
    intakeHousing.rotateY(-side * 0.42);
    intakeHousing.translate(side * 0.955, 0.43, 0.722);
    entries.push({ geometry: intakeHousing, material: bumperMat });

    const intakeCutout = createBeveledBox(0.048, 0.156, 0.024, 0.003, 1);
    intakeCutout.rotateY(-side * 0.42);
    intakeCutout.translate(side * 0.957, 0.43, 0.706);
    entries.push({ geometry: intakeCutout, material: darkRecessMat });

    for (const vy of [0.395, 0.465]) {
      const vane = createBeveledBox(0.046, 0.010, 0.026, 0.002, 1);
      vane.rotateY(-side * 0.42);
      vane.translate(side * 0.958, vy, 0.704);
      entries.push({ geometry: vane, material: bumperMat });
    }
  }

  // Thin black rally whip antenna anchored on flat roof at x = 0, z = +1.02, inclined 35° backward (+Z)
  const antY = evalRoofY(1.02);
  const antBase = createBeveledBox(0.028, 0.018, 0.038, 0.003, 1);
  antBase.translate(0, antY + 0.006, 1.02);
  entries.push({ geometry: antBase, material: bumperMat });

  const antTiltRad = THREE.MathUtils.degToRad(35);
  const antLen = 0.34;
  const antRod = new THREE.CylinderGeometry(0.0028, 0.0048, antLen, 6);
  antRod.rotateX(antTiltRad);
  antRod.translate(
    0,
    antY + 0.012 + Math.cos(antTiltRad) * antLen * 0.5,
    1.02 + Math.sin(antTiltRad) * antLen * 0.5
  );
  entries.push({ geometry: antRod, material: bumperMat });

  // Matte-Red Group B Rally Mudflaps (#b91c1c) with Faceted Mounting Brackets behind BOTH front & rear wheel arches
  // + 2 aerodynamic yellow side mirrors at A-pillar base (z = -0.42, y = 0.80, x = ±0.96)
  for (const side of [-1, 1] as const) {
    const addFacetedMudflap = (zPos: number, width: number, height: number, centerY: number) => {
      // Trapezoidal faceted matte-red mudflap extending cleanly to box-flare outer width
      const flapShape = new THREE.Shape();
      const hwTop = width * 0.44;
      const hwBot = width * 0.52;
      const hh = height * 0.5;
      flapShape.moveTo(-hwBot, -hh);
      flapShape.lineTo(hwBot, -hh);
      flapShape.lineTo(hwTop, hh);
      flapShape.lineTo(-hwTop, hh);
      flapShape.closePath();
      const flapGeo = createBeveledPart(flapShape, 0.014, 0.0025, 1, 4);
      flapGeo.rotateX(0.06); // Slight rally rake trailing backward
      flapGeo.translate(side * 0.855, centerY, zPos);
      entries.push({ geometry: flapGeo, material: mudflapMat });

      // Faceted matte-black mounting bracket clamping mudflap to rear arch lip
      const bracketGeo = createBeveledBox(width * 0.90, 0.032, 0.028, 0.003, 1);
      bracketGeo.translate(side * 0.855, centerY + hh - 0.018, zPos - 0.008);
      entries.push({ geometry: bracketGeo, material: bumperMat });

      // 3 crisp metallic retaining bolts across the faceted bracket
      for (const bx of [-0.075, 0, 0.075] as const) {
        const bolt = new THREE.CylinderGeometry(0.006, 0.006, 0.008, 6);
        bolt.rotateX(Math.PI * 0.5);
        bolt.translate(side * 0.855 + bx, centerY + hh - 0.018, zPos + 0.008);
        entries.push({ geometry: bolt, material: darkMetalRingMat });
      }
    };

    addFacetedMudflap(fAxleZ + 0.382, 0.25, 0.19, 0.165);
    addFacetedMudflap(rAxleZ + 0.382, 0.27, 0.20, 0.170);

    // Small aerodynamic yellow side mirror anchored at exact A-pillar base (z = -0.42, y = 0.80, x = ±0.96)
    const mirrorBase = createBeveledBox(0.028, 0.036, 0.068, 0.004, 1);
    mirrorBase.translate(side * 0.935, 0.794, -0.42);
    entries.push({ geometry: mirrorBase, material: rubberFrameMat });

    const stalk = createBeveledBox(0.048, 0.020, 0.042, 0.003, 1);
    stalk.rotateZ(side * 0.18);
    stalk.translate(side * 0.96, 0.80, -0.42);
    entries.push({ geometry: stalk, material: rubberFrameMat });

    const mirrorShape = createTeardropMirrorShape(0.112, 0.066, side);
    const mirrorCap = createBeveledPart(mirrorShape, 0.090, 0.005, 1, 8);
    mirrorCap.translate(side * 1.005, 0.808, -0.415);
    entries.push({ geometry: mirrorCap, material: pal.solidPaintMat });

    const mirrorFaceShape = createTeardropMirrorShape(0.086, 0.048, side);
    const mirrorFace = new THREE.ShapeGeometry(mirrorFaceShape, 6);
    mirrorFace.translate(side * 1.005, 0.808, -0.415 + 0.047);
    entries.push({ geometry: mirrorFace, material: loftGlassMat });
  }

  finalizeBatch(res, pal, entries, pitchGroup, null);

  // 7. Exact mathematical wheel set: wheelZ = [-1.12, 1.12], wheelY = 0.33, R = 0.33, W = 0.28, X = ±0.835
  const wheelFootprints = buildFlushWheelSet(
    res,
    pal,
    {
      frontAxleZ: fAxleZ,
      rearAxleZ: rAxleZ,
      frontHalfTrack: wheelCenterX,
      rearHalfTrack: wheelCenterX,
      frontRadius: wheelRadius,
      rearRadius: wheelRadius,
      frontWidth: wheelWidth,
      rearWidth: wheelWidth,
      frontCamberDeg: -0.8,
      rearCamberDeg: -1.0,
      caliperColor: 0xdc2626,
      lipColor: 0xe8eef6,
      spokeColor: 0xe4ebf4,
      spokeStyle: 'rally10',
      rimRatio: 0.61,
      spokePaintedFinish: true,
    },
    wheelsGroup,
    frontSteerPivots,
    wheelSpinPivots
  );

  return {
    wheelRadius,
    rearHalfTrack: wheelCenterX,
    rearAxleZ: rAxleZ,
    wheelFootprints,
    bounds: {
      width: 1.97,
      height: 1.38,
      length: 3.86,
      minZ: -1.93,
      maxZ: 1.93,
    },
    taillightAnchors: [
      { x: -0.56, y: 0.64, z: 1.89 },
      { x: 0.56, y: 0.64, z: 1.89 },
    ],
    exhaustAnchors: [
      { x: -0.52, y: 0.24, z: 1.92 },
      { x: 0.52, y: 0.24, z: 1.92 },
    ],
    frontLightMat: pal.frontLightMat,
    rearLightMat: pal.rearLightMat,
  };
}

// ==================== 2. CHAMPS-53 (PURE MATHEMATICAL LOFTED PORSCHE 911 / 993 WIDEBODY) ====================

// Stocky, wide ("troncudinho"), smooth-shaded 11-slice Porsche 911 (993) Widebody cross-sections (-Z = front, +Z = rear -> prompt Z × -1):
// Shortened chassis z ∈ [-1.74, +1.70], narrow arched cabin (roof X = 0.64), rounded 993 shoulders & contained wheel arches (0.955m / 1.025m)
const CHAMPS_LOFT_SECTIONS: readonly LoftedChassisSection[] = [
  { z: -1.74, bottom: [0.74, 0.19], flare: [0.82, 0.36], belt: [0.76, 0.50], roof: [0.76, 0.50], hoodTroughY: -0.045, hoodTroughHalfW: 0.44, endTaper: { startX: 0.55, spanX: 0.27, dz: 0.07 } }, // 0: Smooth quadratic-taper 993 nose (+1.74)
  { z: -1.52, bottom: [0.87, 0.16], flare: [0.93, 0.42], belt: [0.87, 0.61], roof: [0.87, 0.61], hoodTroughY: -0.060, hoodTroughHalfW: 0.44 }, // 1: Clean seamless transition ahead of front wheel (+1.52)
  { z: -1.36, bottom: [0.88, 0.15], flare: [0.955, 0.45], belt: [0.90, 0.71], roof: [0.90, 0.71], hoodTroughY: -0.065, hoodTroughHalfW: 0.45 }, // 2: Contained front fender tunnel peak / arch start (+1.36)
  { z: -0.66, bottom: [0.88, 0.15], flare: [0.935, 0.45], belt: [0.91, 0.75], roof: [0.91, 0.75], hoodTroughY: -0.060, hoodTroughHalfW: 0.45 }, // 3: Front arch rear / hood base (+0.66)
  { z: -0.46, bottom: [0.86, 0.15], flare: [0.92, 0.45], belt: [0.91, 0.76], roof: [0.91, 0.76], hoodTroughY: -0.048, hoodTroughHalfW: 0.45 }, // 4: Cowl / windshield base (+0.46)
  { z: -0.12, bottom: [0.86, 0.15], flare: [0.93, 0.45], belt: [0.91, 0.76], roof: [0.64, 1.16], crownY: 0.032 },                              // 5: Windshield top / front roof arch (+0.12)
  { z:  0.28, bottom: [0.87, 0.15], flare: [0.945, 0.46], belt: [0.925, 0.77], roof: [0.64, 1.16], crownY: 0.032 },                           // 6: Fluid 911 roof arch plateau (-0.28)
  { z:  0.56, bottom: [0.89, 0.15], flare: [0.975, 0.48], belt: [0.95, 0.78], roof: [0.635, 1.12], crownY: 0.026 },                           // 7: Rear roof crest / fastback drop start (-0.56)
  { z:  1.06, bottom: [0.91, 0.16], flare: [1.025, 0.52], belt: [0.975, 0.79], roof: [0.64, 0.94], crownY: 0.018 },                           // 8: Rounded 993 rear hip X = 1.025 / rear axle (-1.06)
  { z:  1.48, bottom: [0.85, 0.19], flare: [0.955, 0.49], belt: [0.89, 0.74], roof: [0.65, 0.80], crownY: 0.010 },                            // 9: Fastback engine deck / rear corner transition (-1.48)
  { z:  1.70, bottom: [0.84, 0.20], flare: [0.94, 0.46], belt: [0.88, 0.70], roof: [0.60, 0.72], crownY: 0.006, endTaper: { startX: 0.62, spanX: 0.32, dz: -0.06 } }, // 10: Wrap-around quadratic-taper 993 tail (-1.70)
];

const CHAMPS_CORNER_BEVEL = 0.06;

// Cached CHAMPS-53 Heritage / Martini Racing Livery Procedural CanvasTextures
let cachedChampsPlateTex: THREE.CanvasTexture | null = null;
let cachedChampsHoodTex: THREE.CanvasTexture | null = null;
let cachedChampsRoofTex: THREE.CanvasTexture | null = null;
let cachedChampsSunstripTex: THREE.CanvasTexture | null = null;
const cachedChampsSillTex: Partial<Record<-1 | 1, THREE.CanvasTexture>> = {};
const cachedChampsDoorTex: Partial<Record<-1 | 1, THREE.CanvasTexture>> = {};
const cachedChampsHipTex: Partial<Record<-1 | 1, THREE.CanvasTexture>> = {};

function getChampsPlateTexture(): THREE.CanvasTexture {
  if (cachedChampsPlateTex) return cachedChampsPlateTex;
  const w = 256;
  const h = 84;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f2f4f8';
    ctx.fillRect(0, 0, w, h);

    // Classic German/Euro blue strip on left
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(4, 4, 28, h - 8);
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(18, 22, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 14px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('D', 18, 59);

    ctx.strokeStyle = '#0f141e';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w - 4, h - 4);

    ctx.fillStyle = '#0b0e14';
    ctx.font = '900 44px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CHP-53', 146, h * 0.54);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedChampsPlateTex = tex;
  return tex;
}

/**
 * Draws the classic Heritage / Martini parallel navy (#1d4ed8) & rally-red (#dc2626)
 * racing stripes along the centerline of hood & roof.
 */
function drawChampsCenterHeritageStripes(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  halfW: number,
  scale = 1.0
): void {
  const xToPx = (wx: number) => ((halfW - wx) / (2 * halfW)) * w;
  const fillBand = (wx0: number, wx1: number, color: string) => {
    const px0 = Math.min(xToPx(wx0 * scale), xToPx(wx1 * scale));
    const px1 = Math.max(xToPx(wx0 * scale), xToPx(wx1 * scale));
    ctx.fillStyle = color;
    ctx.fillRect(px0, 0, px1 - px0, h);
  };

  // Classic Porsche Motorsport / Martini balanced multi-stripe ribbon
  fillBand(-0.185, -0.155, '#1d4ed8'); // Outer navy pinstripe
  fillBand(-0.142, -0.072, '#1d4ed8'); // Broad navy band
  fillBand(-0.060, 0.060, '#dc2626');  // Bold rally-red core
  fillBand(0.072, 0.142, '#1d4ed8');   // Broad navy band
  fillBand(0.155, 0.185, '#1d4ed8');   // Outer navy pinstripe
}

/**
 * Draws a crisp circular motorsport roundel (white circle, thin black border, bold black "53").
 */
function drawChampsRoundel53(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number
): void {
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#000000';
  ctx.stroke();

  // Scale text cleanly if canvas aspect ratio is non-square so the bold black "53" stays geometrically crisp
  ctx.translate(cx, cy + ry * 0.04);
  ctx.scale(rx / Math.max(1, ry), 1);
  ctx.fillStyle = '#000000';
  ctx.font = `900 ${Math.round(ry * 1.24)}px "Arial Black", Impact, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('53', 0, 0);
  ctx.restore();
}

/**
 * Evaluates the sweeping Heritage / Martini hip curve center Y as a function of world Z,
 * rising gracefully from the lower trailing door across the 1.09m widebody rear haunch into the Whale-Tail.
 */
function evalChampsHipStripeCenterY(z: number): number {
  const t = THREE.MathUtils.clamp((z - 0.10) / (1.70 - 0.10), 0, 1);
  // Smooth S-curve arch hugging over the muscular 1.09m rear widebody fender into y = 0.77 at Whale-Tail
  const smooth = t * t * (3 - 2 * t);
  const archBump = Math.sin(t * Math.PI) * 0.068;
  return 0.42 + smooth * 0.35 + archBump;
}

function drawChampsSweepingHipRibbons(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  zMin: number,
  zMax: number,
  yMin: number,
  yMax: number,
  side: -1 | 1
): void {
  const zToPx = (z: number) =>
    side === -1 ? ((z - zMin) / (zMax - zMin)) * w : ((zMax - z) / (zMax - zMin)) * w;
  const yToPy = (y: number) => ((yMax - y) / (yMax - yMin)) * h;

  const ribbons: ReadonlyArray<{ dy0: number; dy1: number; color: string }> = [
    { dy0: 0.052, dy1: 0.088, color: '#1d4ed8' },   // Upper navy band
    { dy0: -0.008, dy1: 0.046, color: '#dc2626' },  // Core rally-red band
    { dy0: -0.054, dy1: -0.014, color: '#1d4ed8' }, // Lower navy band
    { dy0: -0.072, dy1: -0.060, color: '#1d4ed8' }, // Fine lower navy pinstripe
  ];

  const steps = 40;
  const zStart = Math.max(0.16, zMin - 0.04);
  const zEnd = zMax + 0.04;
  if (zEnd <= zStart) return;

  for (const r of ribbons) {
    ctx.beginPath();
    for (let s = 0; s <= steps; s++) {
      const z = zStart + ((zEnd - zStart) * s) / steps;
      const taper = THREE.MathUtils.clamp((z - 0.16) / 0.26, 0.25, 1.0);
      const y = evalChampsHipStripeCenterY(z) + r.dy1 * taper;
      const px = zToPx(z);
      const py = yToPy(y);
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    for (let s = steps; s >= 0; s--) {
      const z = zStart + ((zEnd - zStart) * s) / steps;
      const taper = THREE.MathUtils.clamp((z - 0.16) / 0.26, 0.25, 1.0);
      const y = evalChampsHipStripeCenterY(z) + r.dy0 * taper;
      ctx.lineTo(zToPx(z), yToPy(y));
    }
    ctx.closePath();
    ctx.fillStyle = r.color;
    ctx.fill();
  }
}

function getChampsHoodLiveryTexture(): THREE.CanvasTexture {
  if (cachedChampsHoodTex) return cachedChampsHoodTex;
  const w = 1024;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    // World grid spans x ∈ [-0.41, +0.41] (width 0.82m), z ∈ [-1.71, -0.48] (length 1.23m)
    drawChampsCenterHeritageStripes(ctx, w, h, 0.41, 0.88);

    // Enlarged 1.25× circular "53" roundel (physical radius 0.256m -> rx = 0.256/0.82 * w, ry = 0.256/1.23 * h)
    drawChampsRoundel53(ctx, w * 0.5, h * 0.48, (0.256 / 0.82) * w, (0.256 / 1.23) * h);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedChampsHoodTex = tex;
  return tex;
}

function getChampsSunstripTexture(): THREE.CanvasTexture {
  if (cachedChampsSunstripTex) return cachedChampsSunstripTex;
  const w = 1024;
  const h = 192;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);

    // Crisp rally-red fillet along the bottom edge of the 16% windshield sunstrip
    const filletH = 18;
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, h - filletH, w, filletH);

    // Bold white CHAMPS-53 lettering centered cleanly in the dark navy sunstrip
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 104px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CHAMPS-53', w * 0.5, (h - filletH) * 0.52);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedChampsSunstripTex = tex;
  return tex;
}

function getChampsRoofLiveryTexture(): THREE.CanvasTexture {
  if (cachedChampsRoofTex) return cachedChampsRoofTex;
  const w = 1024;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    // World grid spans x ∈ [-0.54, +0.54] across crowned narrow 993 roof
    drawChampsCenterHeritageStripes(ctx, w, h, 0.54, 0.78);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedChampsRoofTex = tex;
  return tex;
}

function getChampsSillLiveryTexture(side: -1 | 1): THREE.CanvasTexture {
  const existing = cachedChampsSillTex[side];
  if (existing) return existing;

  const w = 1024;
  const h = 256;
  const yMin = 0.156;
  const yMax = 0.436;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    const yToPy = (y: number) => ((yMax - y) / (yMax - yMin)) * h;

    // Matte-black lower door rocker band (y ∈ [0.160, 0.305]) with crisp red & navy motorsport accent rules
    const bandTop = yToPy(0.305);
    const bandBot = yToPy(0.160);
    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(0, bandTop, w, bandBot - bandTop);

    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, bandTop - 8, w, 8);
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(0, bandTop - 15, w, 6);

    // Crisp silver-white "CHAMPS" lettering reading left-to-right on BOTH sides
    const textY = (bandTop + bandBot) * 0.54;
    ctx.save();
    ctx.translate(w * 0.50, textY);
    ctx.transform(1, 0, -0.15, 1, 0, 0);
    ctx.fillStyle = '#e8eef6';
    ctx.font = '900 76px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('C H A M P S', 0, 0);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedChampsSillTex[side] = tex;
  return tex;
}

function getChampsDoorLiveryTexture(side: -1 | 1): THREE.CanvasTexture {
  const existing = cachedChampsDoorTex[side];
  if (existing) return existing;

  const w = 1024;
  const h = 512;
  const zMin = -0.64;
  const zMax = 0.56;
  const yMin = 0.440;
  const yMax = 0.745;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);

    // 1. Start of the sweeping Heritage rear-hip ribbons rising off the trailing door edge
    drawChampsSweepingHipRibbons(ctx, w, h, zMin, zMax, yMin, yMax, side);

    // 2. Raised 1.25× white circular "53" door roundel (dy = +0.045 -> y = 0.585, clear above flare crease)
    const zToPx = (z: number) =>
      side === -1 ? ((z - zMin) / (zMax - zMin)) * w : ((zMax - z) / (zMax - zMin)) * w;
    const yToPy = (y: number) => ((yMax - y) / (yMax - yMin)) * h;
    const rPhys = 0.142;
    drawChampsRoundel53(
      ctx,
      zToPx(-0.06),
      yToPy(0.585),
      (rPhys / (zMax - zMin)) * w,
      (rPhys / (yMax - yMin)) * h
    );
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedChampsDoorTex[side] = tex;
  return tex;
}

function getChampsRearHipLiveryTexture(side: -1 | 1): THREE.CanvasTexture {
  const existing = cachedChampsHipTex[side];
  if (existing) return existing;

  const w = 1024;
  const h = 512;
  const zMin = 0.56;
  const zMax = 1.70;
  const yMin = 0.44;
  const yMax = 1.13;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    // Sweeping Heritage/Martini red & navy ribbons hugging over the 1.09m widebody rear hip into the Whale-Tail
    drawChampsSweepingHipRibbons(ctx, w, h, zMin, zMax, yMin, yMax, side);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedChampsHipTex[side] = tex;
  return tex;
}

/**
 * Helper matching buildLoftedChassis derived beltOut / sideTop coordinates for cornerBevel = 0.06.
 */
function evalChampsDerivedEdge(s: LoftedChassisSection, bevel: number): {
  beltOut: [number, number];
  sideTop: [number, number];
  deckEdge: [number, number];
} {
  const isGreenhouse = s.roof[1] > s.belt[1] + 1e-4;
  if (!isGreenhouse) {
    const bX = Math.min(bevel, s.belt[0] * 0.2);
    const bY = Math.min(bevel * 0.72, Math.max(0.012, (s.belt[1] - s.flare[1]) * 0.24));
    const beltOut: [number, number] = [s.belt[0], s.belt[1] - bY];
    return {
      beltOut,
      sideTop: [beltOut[0], beltOut[1]],
      deckEdge: [s.belt[0] - bX, s.belt[1]],
    };
  }
  const ghH = s.roof[1] - s.belt[1];
  const bX = Math.min(bevel, s.roof[0] * 0.2);
  const bY = Math.min(bevel, ghH * 0.26);
  const tSide = THREE.MathUtils.clamp(1 - bY / Math.max(1e-5, ghH), 0, 1);
  return {
    beltOut: [s.belt[0], s.belt[1]],
    sideTop: [s.belt[0] + (s.roof[0] - s.belt[0]) * tSide, s.roof[1] - bY],
    deckEdge: [s.roof[0] - bX, s.roof[1]],
  };
}

/**
 * Evaluates a point (x, y, z) lying strictly on CHAMPS-53's 11-slice lofted greenhouse side
 * (including exact barycentric interpolation on the s4 -> s5 A-pillar triangle and s5..s10 arched roof).
 */
function sampleChampsGreenhouseSide(
  sections: readonly LoftedChassisSection[],
  z: number,
  y: number,
  side: -1 | 1
): [number, number, number] {
  const sCowl = sections[4]; // z = -0.46
  const sWsTop = sections[5]; // z = -0.02

  // Exact barycentric interpolation on the A-pillar side triangle (s4.beltOut -> s5.beltOut -> s5.sideTop)
  if (z <= sWsTop.z) {
    const eCowl = evalChampsDerivedEdge(sCowl, CHAMPS_CORNER_BEVEL);
    const eWs = evalChampsDerivedEdge(sWsTop, CHAMPS_CORNER_BEVEL);
    const tz = THREE.MathUtils.clamp((z - sCowl.z) / Math.max(1e-5, sWsTop.z - sCowl.z), 0, 1);
    const xBot = eCowl.beltOut[0] + (eWs.beltOut[0] - eCowl.beltOut[0]) * tz;
    const yBot = eCowl.beltOut[1] + (eWs.beltOut[1] - eCowl.beltOut[1]) * tz;
    const xTop = eCowl.beltOut[0] + (eWs.sideTop[0] - eCowl.beltOut[0]) * tz;
    const yTop = eCowl.beltOut[1] + (eWs.sideTop[1] - eCowl.beltOut[1]) * tz;
    const v = THREE.MathUtils.clamp((y - yBot) / Math.max(1e-5, yTop - yBot), 0, 1);
    return [side * (xBot + (xTop - xBot) * v), y, z];
  }

  let idx = 5;
  for (let i = 5; i < sections.length - 1; i++) {
    if (z >= sections[i].z - 1e-4 && z <= sections[i + 1].z + 1e-4) {
      idx = i;
      break;
    }
  }
  const sA = sections[idx];
  const sB = sections[idx + 1];
  const eA = evalChampsDerivedEdge(sA, CHAMPS_CORNER_BEVEL);
  const eB = evalChampsDerivedEdge(sB, CHAMPS_CORNER_BEVEL);
  const t = THREE.MathUtils.clamp((z - sA.z) / Math.max(1e-5, sB.z - sA.z), 0, 1);
  const beltX = eA.beltOut[0] + (eB.beltOut[0] - eA.beltOut[0]) * t;
  const beltY = eA.beltOut[1] + (eB.beltOut[1] - eA.beltOut[1]) * t;
  const topX = eA.sideTop[0] + (eB.sideTop[0] - eA.sideTop[0]) * t;
  const topY = eA.sideTop[1] + (eB.sideTop[1] - eA.sideTop[1]) * t;
  const v = THREE.MathUtils.clamp((y - beltY) / Math.max(1e-5, topY - beltY), 0, 1);
  const x = beltX + (topX - beltX) * v;
  return [side * x, y, z];
}

function buildChampsSideWindowPolygon(
  sections: readonly LoftedChassisSection[],
  side: -1 | 1,
  botZY: readonly [number, number][],
  topZY: readonly [number, number][],
  normalOffset: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const _v0 = new THREE.Vector3();
  const _v1 = new THREE.Vector3();
  const _v2 = new THREE.Vector3();
  const _v3 = new THREE.Vector3();
  const _e1 = new THREE.Vector3();
  const _e2 = new THREE.Vector3();
  const _n = new THREE.Vector3();

  const pushTriOutward = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    _e1.subVectors(b, a);
    _e2.subVectors(c, a);
    _n.crossVectors(_e1, _e2);
    if (_n.lengthSq() < 1e-11) return;
    _n.normalize();
    positions.push(
      a.x + _n.x * normalOffset, a.y + _n.y * normalOffset, a.z + _n.z * normalOffset,
      b.x + _n.x * normalOffset, b.y + _n.y * normalOffset, b.z + _n.z * normalOffset,
      c.x + _n.x * normalOffset, c.y + _n.y * normalOffset, c.z + _n.z * normalOffset
    );
    uvs.push(0, 0, 0, 1, 1, 1);
  };

  for (let i = 0; i < botZY.length - 1; i++) {
    const p0 = sampleChampsGreenhouseSide(sections, botZY[i][0], botZY[i][1], side);
    const p1 = sampleChampsGreenhouseSide(sections, topZY[i][0], topZY[i][1], side);
    const p2 = sampleChampsGreenhouseSide(sections, topZY[i + 1][0], topZY[i + 1][1], side);
    const p3 = sampleChampsGreenhouseSide(sections, botZY[i + 1][0], botZY[i + 1][1], side);

    _v0.set(p0[0], p0[1], p0[2]);
    _v1.set(p1[0], p1[1], p1[2]);
    _v2.set(p2[0], p2[1], p2[2]);
    _v3.set(p3[0], p3[1], p3[2]);

    if (side === 1) {
      pushTriOutward(_v0, _v1, _v2);
      pushTriOutward(_v0, _v2, _v3);
    } else {
      pushTriOutward(_v0, _v3, _v2);
      pushTriOutward(_v0, _v2, _v1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds CHAMPS-53's windshield panel conforming strictly to the recessed 911 cowl trough (s4)
 * transitioning smoothly up to the crowned beveled narrow roof header (s5) with zero clipping.
 */
function buildChampsWindshieldQuad(
  sA: LoftedChassisSection,
  sB: LoftedChassisSection,
  bevelInset: number,
  insetU: number,
  insetV: number,
  normalOffset: number,
  vFractionRange: readonly [number, number] = [0, 1],
  flipUForFrontText = false
): THREE.BufferGeometry {
  const deckXA = sA.roof[0] - Math.min(bevelInset, sA.roof[0] * 0.2);
  const deckXB = sB.roof[0] - Math.min(bevelInset, sB.roof[0] * 0.2);
  const hwA = Math.min(sA.hoodTroughHalfW ?? 0.45, deckXA - 0.10);
  const ridgeXA = Math.min(deckXA - 0.04, hwA + 0.11);
  const troughA = sA.hoodTroughY ?? 0;
  const crownB = sB.crownY ?? 0;

  const evalBotY = (x: number): number => {
    const ax = Math.abs(x);
    if (ax <= hwA) return sA.roof[1] + troughA;
    if (ax >= ridgeXA) return sA.roof[1];
    const t = (ax - hwA) / Math.max(1e-5, ridgeXA - hwA);
    return sA.roof[1] + troughA * (1 - t);
  };

  // Transverse normalized columns aligning with the 7-point trough + center crown so there is ZERO clipping
  const uList = [
    insetU,
    0.5 - (ridgeXA / (2 * deckXA)) * (1 - 2 * insetU),
    0.5 - (hwA / (2 * deckXA)) * (1 - 2 * insetU),
    0.5,
    0.5 + (hwA / (2 * deckXA)) * (1 - 2 * insetU),
    0.5 + (ridgeXA / (2 * deckXA)) * (1 - 2 * insetU),
    1 - insetU,
  ];
  const vSpan = 1 - 2 * insetV;
  const vList = [insetV + vFractionRange[0] * vSpan, insetV + vFractionRange[1] * vSpan];

  const samplePt = (uNorm: number, vNorm: number): [number, number, number] => {
    const u = -1 + 2 * uNorm;
    const xA = u * deckXA;
    const yA = evalBotY(xA);
    const xB = u * deckXB;
    const yB = sB.roof[1] + crownB * (1 - u * u);
    return [
      xA + (xB - xA) * vNorm,
      yA + (yB - yA) * vNorm,
      sA.z + (sB.z - sA.z) * vNorm,
    ];
  };

  const positions: number[] = [];
  const uvs: number[] = [];
  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _c = new THREE.Vector3();
  const _e1 = new THREE.Vector3();
  const _e2 = new THREE.Vector3();
  const _n = new THREE.Vector3();

  const pushTri = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    uv0: [number, number],
    uv1: [number, number],
    uv2: [number, number]
  ) => {
    _a.set(p0[0], p0[1], p0[2]);
    _b.set(p1[0], p1[1], p1[2]);
    _c.set(p2[0], p2[1], p2[2]);
    _e1.subVectors(_b, _a);
    _e2.subVectors(_c, _a);
    _n.crossVectors(_e1, _e2);
    if (_n.lengthSq() < 1e-11) return;
    _n.normalize();
    positions.push(
      _a.x + _n.x * normalOffset, _a.y + _n.y * normalOffset, _a.z + _n.z * normalOffset,
      _b.x + _n.x * normalOffset, _b.y + _n.y * normalOffset, _b.z + _n.z * normalOffset,
      _c.x + _n.x * normalOffset, _c.y + _n.y * normalOffset, _c.z + _n.z * normalOffset
    );
    uvs.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1]);
  };

  const uSpan = Math.max(1e-5, 1 - 2 * insetU);
  for (let c = 0; c < uList.length - 1; c++) {
    const u0 = uList[c];
    const u1 = uList[c + 1];
    const tU0 = flipUForFrontText ? 1 - (u0 - insetU) / uSpan : u0;
    const tU1 = flipUForFrontText ? 1 - (u1 - insetU) / uSpan : u1;
    const p00 = samplePt(u0, vList[0]);
    const p01 = samplePt(u0, vList[1]);
    const p11 = samplePt(u1, vList[1]);
    const p10 = samplePt(u1, vList[0]);
    pushTri(p00, p01, p11, [tU0, 0], [tU0, 1], [tU1, 1]);
    pushTri(p00, p11, p10, [tU0, 0], [tU1, 1], [tU1, 0]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a flush decal mesh conforming 1:1 to CHAMPS-53's 16-segment 1.09m widebody
 * rear fender cheek, upper shoulder, tapered rear quarter, and fastback haunch (s7..s10).
 */
function buildChampsRearHipDecal(
  sections: readonly LoftedChassisSection[],
  side: -1 | 1,
  normalOffset: number
): THREE.BufferGeometry {
  const sA = sections[7]; // z = 0.56 (bayStartIdx)
  const sMid = sections[8]; // z = 1.06 (rear axle / peak widebody 1.09)
  const sB = sections[9]; // z = 1.48 (bayEndIdx)
  const sTail = sections[10]; // z = 1.70 (rounded 993 tail)
  const eMid = evalChampsDerivedEdge(sMid, CHAMPS_CORNER_BEVEL);
  const eB = evalChampsDerivedEdge(sB, CHAMPS_CORNER_BEVEL);
  const eTail = evalChampsDerivedEdge(sTail, CHAMPS_CORNER_BEVEL);

  const rAxleZ = 1.06;
  const wheelY = 0.315;
  const archR = 0.340;
  const peakFlareX = 1.025;
  const archSegs = 16;
  const z0 = rAxleZ - archR; // 0.72
  const z1 = rAxleZ + archR; // 1.40

  const zMin = 0.56;
  const zMax = 1.70;
  const yMin = 0.44;
  const yMax = 1.13;

  const evalBay = (z: number) => {
    const a = z <= sMid.z ? sA : sMid;
    const b = z <= sMid.z ? sMid : sB;
    const t = THREE.MathUtils.clamp((z - a.z) / Math.max(1e-5, b.z - a.z), 0, 1);
    const flrY = a.flare[1] + (b.flare[1] - a.flare[1]) * t;
    const blt: [number, number] = [
      a.belt[0] + (b.belt[0] - a.belt[0]) * t,
      a.belt[1] + (b.belt[1] - a.belt[1]) * t,
    ];
    return { flrY, blt };
  };

  const eZ0 = evalBay(z0);
  const eZ1 = evalBay(z1);
  const archApexY = wheelY + archR;
  const fTop0 = Math.min(eZ0.blt[1] - 0.010, Math.max(eZ0.flrY + 0.08, archApexY + 0.012));
  const fTop1 = Math.min(eZ1.blt[1] - 0.010, Math.max(eZ1.flrY + 0.08, archApexY + 0.012));

  const samples: Array<{
    crease: [number, number, number];
    fTop: [number, number, number];
    blt: [number, number, number];
  }> = [];

  for (let k = 0; k <= archSegs; k++) {
    const theta = Math.PI - (k / archSegs) * Math.PI;
    const dz = archR * Math.cos(theta);
    const z = rAxleZ + dz;
    const yArch = wheelY + Math.sqrt(Math.max(0, archR * archR - dz * dz));
    const s = evalBay(z);
    const uZ = THREE.MathUtils.clamp((z - z0) / Math.max(1e-5, z1 - z0), 0, 1);
    const flareTopY = fTop0 + (fTop1 - fTop0) * uZ;
    const creaseY = Math.max(s.flrY, yArch);
    const clampedFTopY = Math.max(creaseY + 0.004, flareTopY);
    samples.push({
      crease: [side * peakFlareX, creaseY, z],
      fTop: [side * peakFlareX, clampedFTopY, z],
      blt: [side * s.blt[0], s.blt[1], z],
    });
  }

  const positions: number[] = [];
  const uvs: number[] = [];
  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _c = new THREE.Vector3();
  const _e1 = new THREE.Vector3();
  const _e2 = new THREE.Vector3();
  const _n = new THREE.Vector3();

  const uvOf = (p: readonly [number, number, number]): [number, number] => [
    side === -1 ? (p[2] - zMin) / (zMax - zMin) : (zMax - p[2]) / (zMax - zMin),
    (p[1] - yMin) / (yMax - yMin),
  ];

  const pushRawTri = (
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number]
  ) => {
    _a.set(p0[0], p0[1], p0[2]);
    _b.set(p1[0], p1[1], p1[2]);
    _c.set(p2[0], p2[1], p2[2]);
    _e1.subVectors(_b, _a);
    _e2.subVectors(_c, _a);
    _n.crossVectors(_e1, _e2);
    if (_n.lengthSq() < 1e-11) return;
    _n.normalize();
    const u0 = uvOf(p0);
    const u1 = uvOf(p1);
    const u2 = uvOf(p2);
    positions.push(
      _a.x + _n.x * normalOffset, _a.y + _n.y * normalOffset, _a.z + _n.z * normalOffset,
      _b.x + _n.x * normalOffset, _b.y + _n.y * normalOffset, _b.z + _n.z * normalOffset,
      _c.x + _n.x * normalOffset, _c.y + _n.y * normalOffset, _c.z + _n.z * normalOffset
    );
    uvs.push(u0[0], u0[1], u1[0], u1[1], u2[0], u2[1]);
  };

  const pushSideTri = (
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number]
  ) => {
    if (side === 1) pushRawTri(a, b, c);
    else pushRawTri(a, c, b);
  };

  const pushSideQuad = (
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    d: readonly [number, number, number]
  ) => {
    pushSideTri(a, b, c);
    pushSideTri(a, c, d);
  };

  const pt = (xy: readonly [number, number], z: number): [number, number, number] => [side * xy[0], xy[1], z];

  // 1. Leading widebody hip ramp (z = 0.56 -> z0 = 0.72)
  const pAFlr = pt(sA.flare, sA.z);
  const pABlt = pt(sA.belt, sA.z);
  const s0 = samples[0];
  pushSideTri(pAFlr, s0.fTop, s0.crease);
  pushSideTri(pAFlr, pABlt, s0.blt);
  pushSideTri(pAFlr, s0.blt, s0.fTop);

  // 2. 16-segment widebody rear flare cheek & upper haunch shoulder (z = 0.72 -> 1.40)
  for (let k = 0; k < archSegs; k++) {
    const cur = samples[k];
    const nxt = samples[k + 1];
    pushSideQuad(cur.crease, cur.fTop, nxt.fTop, nxt.crease);
    pushSideQuad(cur.fTop, cur.blt, nxt.blt, nxt.fTop);
  }

  // 3. Rear quarter transition (z = 1.40 -> 1.48)
  const sLast = samples[archSegs];
  const pBFlr = pt(sB.flare, sB.z);
  const pBBlt = pt(sB.belt, sB.z);
  pushSideTri(sLast.crease, sLast.fTop, pBFlr);
  pushSideTri(sLast.fTop, sLast.blt, pBBlt);
  pushSideTri(sLast.fTop, pBBlt, pBFlr);

  // 4. Wrap-around quadratic-taper rear tail flank (z = 1.48 -> 1.70) & fastback haunch upper bays (z = 1.06 -> 1.48 -> 1.70)
  const ptTail = (xy: readonly [number, number]): [number, number, number] => {
    let z = sTail.z;
    if (sTail.endTaper) {
      const dx = Math.abs(xy[0]) - sTail.endTaper.startX;
      if (dx > 0) {
        const u = dx / Math.max(1e-5, sTail.endTaper.spanX);
        z += sTail.endTaper.dz * u * u;
      }
    }
    return [side * xy[0], xy[1], z];
  };
  pushSideQuad(pBFlr, pBBlt, ptTail(sTail.belt), ptTail(sTail.flare));
  pushSideQuad(pt(eMid.beltOut, sMid.z), pt(eMid.sideTop, sMid.z), pt(eB.sideTop, sB.z), pt(eB.beltOut, sB.z));
  pushSideQuad(pt(eB.beltOut, sB.z), pt(eB.sideTop, sB.z), ptTail(eTail.sideTop), ptTail(eTail.beltOut));

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a piecewise-linear flush side band decal along CHAMPS-53's door flank (z ∈ [-0.64, +0.56])
 * conforming strictly to the curved coke-bottle waist, cornerBevel beltOut & lower rocker without clipping.
 */
function buildChampsDoorBandDecal(
  sections: readonly LoftedChassisSection[],
  side: -1 | 1,
  zKnots: readonly number[],
  yMin: number,
  yMax: number,
  normalOffset: number
): THREE.BufferGeometry {
  const evalFlankX = (z: number, y: number): number => {
    let idx = 3;
    for (let i = 0; i < sections.length - 1; i++) {
      if (z >= sections[i].z - 1e-4 && z <= sections[i + 1].z + 1e-4) {
        idx = i;
        break;
      }
    }
    const sA = sections[idx];
    const sB = sections[idx + 1];
    const eA = evalChampsDerivedEdge(sA, CHAMPS_CORNER_BEVEL);
    const eB = evalChampsDerivedEdge(sB, CHAMPS_CORNER_BEVEL);
    const tz = THREE.MathUtils.clamp((z - sA.z) / Math.max(1e-5, sB.z - sA.z), 0, 1);
    const botX = sA.bottom[0] + (sB.bottom[0] - sA.bottom[0]) * tz;
    const botY = sA.bottom[1] + (sB.bottom[1] - sA.bottom[1]) * tz;
    const flrX = sA.flare[0] + (sB.flare[0] - sA.flare[0]) * tz;
    const flrY = sA.flare[1] + (sB.flare[1] - sA.flare[1]) * tz;
    const bltX = eA.beltOut[0] + (eB.beltOut[0] - eA.beltOut[0]) * tz;
    const bltY = eA.beltOut[1] + (eB.beltOut[1] - eA.beltOut[1]) * tz;

    if (y <= flrY) {
      const ty = THREE.MathUtils.clamp((y - botY) / Math.max(1e-5, flrY - botY), 0, 1);
      return botX + (flrX - botX) * ty;
    }
    const ty = THREE.MathUtils.clamp((y - flrY) / Math.max(1e-5, bltY - flrY), 0, 1);
    return flrX + (bltX - flrX) * ty;
  };

  const zMin = zKnots[0];
  const zMax = zKnots[zKnots.length - 1];
  const uOfZ = (z: number) => (side === -1 ? (z - zMin) / (zMax - zMin) : (zMax - z) / (zMax - zMin));

  const positions: number[] = [];
  const uvs: number[] = [];
  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _c = new THREE.Vector3();
  const _e1 = new THREE.Vector3();
  const _e2 = new THREE.Vector3();
  const _n = new THREE.Vector3();

  const pushTri = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    uv0: [number, number],
    uv1: [number, number],
    uv2: [number, number]
  ) => {
    _a.set(p0[0], p0[1], p0[2]);
    _b.set(p1[0], p1[1], p1[2]);
    _c.set(p2[0], p2[1], p2[2]);
    _e1.subVectors(_b, _a);
    _e2.subVectors(_c, _a);
    _n.crossVectors(_e1, _e2);
    if (_n.lengthSq() < 1e-11) return;
    _n.normalize();
    positions.push(
      _a.x + _n.x * normalOffset, _a.y + _n.y * normalOffset, _a.z + _n.z * normalOffset,
      _b.x + _n.x * normalOffset, _b.y + _n.y * normalOffset, _b.z + _n.z * normalOffset,
      _c.x + _n.x * normalOffset, _c.y + _n.y * normalOffset, _c.z + _n.z * normalOffset
    );
    uvs.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1]);
  };

  // Subdivide vertically at the convex flare ridge (y = 0.465) whenever the band spans it so no chord clips the body fold
  const yKnots: number[] = [yMin];
  if (yMin < 0.460 && yMax > 0.470) {
    yKnots.push(0.465);
  }
  yKnots.push(yMax);
  const vOfY = (y: number) => (y - yMin) / Math.max(1e-5, yMax - yMin);

  for (let i = 0; i < zKnots.length - 1; i++) {
    const z0 = zKnots[i];
    const z1 = zKnots[i + 1];
    const u0 = uOfZ(z0);
    const u1 = uOfZ(z1);

    for (let r = 0; r < yKnots.length - 1; r++) {
      const y0 = yKnots[r];
      const y1 = yKnots[r + 1];
      const v0 = vOfY(y0);
      const v1 = vOfY(y1);

      const p00: [number, number, number] = [side * evalFlankX(z0, y0), y0, z0];
      const p01: [number, number, number] = [side * evalFlankX(z0, y1), y1, z0];
      const p11: [number, number, number] = [side * evalFlankX(z1, y1), y1, z1];
      const p10: [number, number, number] = [side * evalFlankX(z1, y0), y0, z1];

      if (side === 1) {
        pushTri(p00, p01, p11, [u0, v0], [u0, v1], [u1, v1]);
        pushTri(p00, p11, p10, [u0, v0], [u1, v1], [u1, v0]);
      } else {
        pushTri(p00, p10, p11, [u0, v0], [u1, v0], [u1, v1]);
        pushTri(p00, p11, p01, [u0, v0], [u1, v1], [u0, v1]);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the thick, voluptuous, rounded Porsche 911 (993) integrated Whale-Tail main body
 * born directly out of the fastback glass base & engine decklid (z ∈ [+1.08, +1.72], y = 0.90, x = ±0.82).
 */
function buildChampsWhaleTailBody(): THREE.BufferGeometry {
  interface WhaleSlice {
    z: number;
    botW: number;
    botY: number;
    midW: number;
    midY: number;
    topW: number;
    topY: number;
  }

  const slices: readonly WhaleSlice[] = [
    { z: 1.08, botW: 0.61, botY: 0.870, midW: 0.66, midY: 0.892, topW: 0.63, topY: 0.906 },
    { z: 1.24, botW: 0.70, botY: 0.812, midW: 0.80, midY: 0.862, topW: 0.785, topY: 0.896 },
    { z: 1.46, botW: 0.73, botY: 0.762, midW: 0.82, midY: 0.842, topW: 0.808, topY: 0.898 },
    { z: 1.62, botW: 0.66, botY: 0.740, midW: 0.77, midY: 0.838, topW: 0.755, topY: 0.904 },
    { z: 1.72, botW: 0.54, botY: 0.748, midW: 0.64, midY: 0.850, topW: 0.615, topY: 0.906 },
  ];

  const ringOf = (s: WhaleSlice): Array<[number, number, number]> => [
    [-s.botW, s.botY, s.z],
    [-s.midW, s.midY, s.z],
    [-s.topW, s.topY, s.z],
    [0, s.topY + 0.006, s.z],
    [s.topW, s.topY, s.z],
    [s.midW, s.midY, s.z],
    [s.botW, s.botY, s.z],
    [0, s.botY - 0.005, s.z],
  ];

  const rings = slices.map(ringOf);
  const ringLen = 8;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Smooth lofted outer shell vertices
  for (let i = 0; i < rings.length; i++) {
    const v = i / (rings.length - 1);
    for (let k = 0; k < ringLen; k++) {
      const p = rings[i][k];
      positions.push(p[0], p[1], p[2]);
      uvs.push(k / ringLen, v);
    }
  }

  for (let i = 0; i < rings.length - 1; i++) {
    const rowA = i * ringLen;
    const rowB = (i + 1) * ringLen;
    for (let k = 0; k < ringLen; k++) {
      const kn = (k + 1) % ringLen;
      const a0 = rowA + k;
      const a1 = rowA + kn;
      const b0 = rowB + k;
      const b1 = rowB + kn;
      // Verified outward normal for (A[k], B[k], B[k+1], A[k+1])
      indices.push(a0, b0, b1, a0, b1, a1);
    }
  }

  // Front cap (outward -Z)
  const frontStart = positions.length / 3;
  const fS = slices[0];
  positions.push(0, (fS.botY + fS.topY) * 0.5, fS.z);
  uvs.push(0.5, 0.5);
  for (let k = 0; k < ringLen; k++) {
    const p = rings[0][k];
    positions.push(p[0], p[1], p[2]);
    uvs.push(p[0] * 0.5 + 0.5, p[1] * 0.5);
  }
  for (let k = 0; k < ringLen; k++) {
    const kn = (k + 1) % ringLen;
    indices.push(frontStart, frontStart + 1 + k, frontStart + 1 + kn);
  }

  // Rear cap (outward +Z)
  const rearStart = positions.length / 3;
  const rS = slices[slices.length - 1];
  positions.push(0, (rS.botY + rS.topY) * 0.5, rS.z);
  uvs.push(0.5, 0.5);
  for (let k = 0; k < ringLen; k++) {
    const p = rings[rings.length - 1][k];
    positions.push(p[0], p[1], p[2]);
    uvs.push(p[0] * 0.5 + 0.5, p[1] * 0.5);
  }
  for (let k = 0; k < ringLen; k++) {
    const kn = (k + 1) % ringLen;
    indices.push(rearStart, rearStart + 1 + kn, rearStart + 1 + k);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a watertight, smoothly shaded multi-tier curved urethane bumper shell for CHAMPS-53
 * with per-vertex aerodynamic rake, chin undercut, and chamfered wheel-arch cheeks.
 */
function buildChampsSculptedBumper(
  outerTiers: readonly (readonly [number, number, number][])[],
  innerOffsetZ: number,
  innerScaleX: number
): THREE.BufferGeometry {
  const numTiers = outerTiers.length;
  const numCols = outerTiers[0].length;
  const innerTiers: Array<Array<[number, number, number]>> = outerTiers.map((tier) =>
    tier.map(([x, y, z]) => [x * innerScaleX, y, z + innerOffsetZ])
  );

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // 1. Smooth-shaded outer curved skin (shared vertices across tiers & columns, verified outward normals)
  for (let t = 0; t < numTiers; t++) {
    const v = t / Math.max(1, numTiers - 1);
    for (let k = 0; k < numCols; k++) {
      const p = outerTiers[t][k];
      positions.push(p[0], p[1], p[2]);
      uvs.push(k / Math.max(1, numCols - 1), v);
    }
  }
  for (let t = 0; t < numTiers - 1; t++) {
    const rowA = t * numCols;
    const rowB = (t + 1) * numCols;
    for (let k = 0; k < numCols - 1; k++) {
      const a0 = rowA + k;
      const a1 = rowA + k + 1;
      const b0 = rowB + k;
      const b1 = rowB + k + 1;
      indices.push(a0, b0, b1, a0, b1, a1);
    }
  }

  // Helper appending flat-capped quads with separate vertices so top/bottom/end caps don't blur outer normals
  const pushFlatQuad = (
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    p3: readonly [number, number, number]
  ) => {
    const base = positions.length / 3;
    positions.push(
      p0[0], p0[1], p0[2],
      p1[0], p1[1], p1[2],
      p2[0], p2[1], p2[2],
      p3[0], p3[1], p3[2]
    );
    uvs.push(0, 0, 0, 1, 1, 1, 1, 0);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  // 2. Top cap (+Y outward) & bottom cap (-Y outward)
  const topOut = outerTiers[numTiers - 1];
  const topIn = innerTiers[numTiers - 1];
  const botOut = outerTiers[0];
  const botIn = innerTiers[0];
  for (let k = 0; k < numCols - 1; k++) {
    pushFlatQuad(topOut[k], topIn[k], topIn[k + 1], topOut[k + 1]);
    pushFlatQuad(botOut[k], botOut[k + 1], botIn[k + 1], botIn[k]);
  }

  // 3. Wheel-arch side end walls (start k = 0 & end k = numCols - 1) + inner back closure
  for (let t = 0; t < numTiers - 1; t++) {
    pushFlatQuad(outerTiers[t][0], innerTiers[t][0], innerTiers[t + 1][0], outerTiers[t + 1][0]);
    const last = numCols - 1;
    pushFlatQuad(outerTiers[t][last], outerTiers[t + 1][last], innerTiers[t + 1][last], innerTiers[t][last]);
    for (let k = 0; k < numCols - 1; k++) {
      pushFlatQuad(innerTiers[t][k], innerTiers[t][k + 1], innerTiers[t + 1][k + 1], innerTiers[t + 1][k]);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildChamps53(
  res: BuildResources,
  bodyGroup: THREE.Group,
  wheelsGroup: THREE.Group,
  frontSteerPivots: THREE.Group[],
  wheelSpinPivots: THREE.Group[],
  _taillightMats: THREE.MeshBasicMaterial[],
  taillightEmissiveMats: THREE.MeshStandardMaterial[]
): BuiltCarSubResult {
  // Pearl classic racing white base (#f8f6f0) with crisp smooth-shaded clearcoat
  const pal = createCarMaterialPalette(res, 'champs', {
    solidColor: 0xf8f6f0,
    headlightColor: 0xe0f2fe,
  });
  pal.solidPaintMat.flatShading = false;
  pal.solidPaintMat.roughness = 0.22;
  pal.solidPaintMat.metalness = 0.12;
  pal.solidPaintMat.clearcoat = 0.88;
  pal.solidPaintMat.clearcoatRoughness = 0.12;
  pal.solidPaintMat.needsUpdate = true;
  taillightEmissiveMats.push(pal.taillightEmitMat);

  // Stocky Porsche 993 axle & staggered tire fitment (-Z = front, +Z = rear):
  // Compact 2.07m wheelbase on 3.44m chassis; Front flare X = 0.955 (0.820 + 0.12 = 0.940 -> 15mm flush),
  // Rear flare X = 1.025 (0.855 + 0.155 = 1.010 -> 15mm flush)
  const fAxleZ = -1.01;
  const rAxleZ = 1.06;
  const wheelY = 0.315;
  const wheelRadius = 0.315;
  const frontWidth = 0.24;
  const rearWidth = 0.31;
  const frontHalfTrack = 0.820;
  const rearHalfTrack = 0.855;

  const pitchGroup = new THREE.Group();
  bodyGroup.add(pitchGroup);
  const entries: StaticMeshEntry[] = [];

  // Deep matte-black wheel well material (#06080e, roughness 0.95)
  const champsWheelWellMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x06080e,
      roughness: 0.95,
      metalness: 0.02,
      envMapIntensity: 0.05,
      fog: false,
    })
  );

  // 1. Smooth-shaded indexed 11-slice Porsche 993 Widebody loft
  //    with 0.06m cornerBevel, parabolic roof crown, recessed twin-tunnel hood, and contained 16-segment arches
  const loft = buildLoftedChassis(CHAMPS_LOFT_SECTIONS, {
    axlesZ: [fAxleZ, rAxleZ],
    wheelY,
    archRadius: 0.340,
    segments: 16,
    archBevel: 0.014,
    returnFlangeDx: 0.075,
    tubInnerX: 0.42,
    boxFlareX: 0.955,
    axleBoxFlareXs: [0.955, 1.025],
    cornerBevel: CHAMPS_CORNER_BEVEL,
    faceted: false,
    smoothShell: true,
    rearHatchAperture: {
      z0: 0.56,
      z1: 1.06,
      insetU: 0.085,
      insetV: 0.075,
    },
  });

  // Mount main body shell directly as an indexed BufferGeometry (bypassing safeMergeGeometries .toNonIndexed())
  const smoothBodyMesh = new THREE.Mesh(trackGeo(res, loft.bodyGeo), pal.solidPaintMat);
  pitchGroup.add(smoothBodyMesh);
  entries.push({ geometry: loft.wheelWellGeo, material: champsWheelWellMat });

  // Dedicated 993 trim, vulcanized rubber, optics & Heritage livery materials
  const matteTrimMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x12161e,
      roughness: 0.82,
      metalness: 0.06,
      envMapIntensity: 0.18,
      fog: false,
    })
  );
  const rubberBolsterMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x141820,
      roughness: 0.88,
      metalness: 0.04,
      envMapIntensity: 0.15,
      fog: false,
    })
  );
  const darkRecessMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x07090e,
      roughness: 0.95,
      metalness: 0.02,
      envMapIntensity: 0.04,
      fog: false,
    })
  );
  const frontLipMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.85,
      metalness: 0.05,
      envMapIntensity: 0.16,
      fog: false,
    })
  );
  const rearValenceMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x0f141c,
      roughness: 0.88,
      metalness: 0.05,
      envMapIntensity: 0.14,
      fog: false,
    })
  );
  const champsExhaustChromeMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.92,
      roughness: 0.15,
      envMapIntensity: 0.95,
      fog: false,
    })
  );
  const headlightCupMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.25,
      metalness: 0.60,
      envMapIntensity: 0.55,
      fog: false,
    })
  );
  const headlightChromeRingMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.18,
      metalness: 0.90,
      envMapIntensity: 0.95,
      fog: false,
    })
  );
  const headlightProjectorRingMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.20,
      metalness: 0.88,
      envMapIntensity: 0.85,
      fog: false,
    })
  );
  const headlightProjectorCoreMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      emissive: 0xe0f2fe,
      emissiveIntensity: 0.95,
      roughness: 0.08,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 0.90,
      fog: false,
    })
  );
  const headlightGlassCoverMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      opacity: 0.35,
      transparent: true,
      depthWrite: false,
      roughness: 0.08,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 0.95,
      fog: false,
    })
  );
  const crestRedMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.28,
      metalness: 0.30,
      envMapIntensity: 0.55,
      fog: false,
    })
  );
  const crestGoldMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.22,
      metalness: 0.75,
      envMapIntensity: 0.85,
      fog: false,
    })
  );
  const hoodPinMetalMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.18,
      metalness: 0.90,
      envMapIntensity: 0.90,
      fog: false,
    })
  );
  const cowlGrilleMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x090c12,
      roughness: 0.92,
      metalness: 0.04,
      envMapIntensity: 0.12,
      fog: false,
    })
  );
  const wiperBladeMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.72,
      metalness: 0.12,
      envMapIntensity: 0.22,
      fog: false,
    })
  );
  const frontFogMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: 0xe2e8f0,
      emissiveIntensity: 0.35,
      roughness: 0.14,
      metalness: 0.10,
      envMapIntensity: 0.60,
      fog: false,
    })
  );
  const frontAmberSignalMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.65,
      roughness: 0.16,
      metalness: 0.08,
      envMapIntensity: 0.55,
      fog: false,
    })
  );
  const amberSignalMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.78,
      roughness: 0.16,
      metalness: 0.08,
      envMapIntensity: 0.55,
      fog: false,
    })
  );
  const hecksblendMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0xdc2626,
      emissive: 0xdc2626,
      emissiveIntensity: 0.95,
      roughness: 0.16,
      metalness: 0.10,
      clearcoat: 0.72,
      clearcoatRoughness: 0.12,
      envMapIntensity: 0.50,
      fog: false,
    })
  );
  const mudflapMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      roughness: 0.86,
      metalness: 0.04,
      envMapIntensity: 0.14,
      fog: false,
    })
  );
  const towHookMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.35,
      metalness: 0.28,
      envMapIntensity: 0.45,
      fog: false,
    })
  );
  const rollCageMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.42,
      metalness: 0.46,
      envMapIntensity: 0.48,
      fog: false,
    })
  );
  const teamRedMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0xdc2626,
      roughness: 0.30,
      metalness: 0.10,
      clearcoat: 0.55,
      clearcoatRoughness: 0.18,
      envMapIntensity: 0.45,
      fog: false,
    })
  );
  const teamNavyMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0x1d4ed8,
      roughness: 0.30,
      metalness: 0.10,
      clearcoat: 0.55,
      clearcoatRoughness: 0.18,
      envMapIntensity: 0.45,
      fog: false,
    })
  );

  // 2. Dark reflective automotive glass (#101a28, roughness 0.14, clearcoat 0.6) & rubber weatherseals
  const champsGlassMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0x101a28,
      roughness: 0.14,
      metalness: 0.22,
      clearcoat: 0.6,
      clearcoatRoughness: 0.08,
      envMapIntensity: 0.95,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const rearFastbackGlassMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0x101a28,
      roughness: 0.14,
      metalness: 0.22,
      clearcoat: 0.6,
      clearcoatRoughness: 0.08,
      envMapIntensity: 0.95,
      transparent: true,
      opacity: 0.54,
      depthWrite: false,
      fog: false,
    })
  );
  const rubberFrameMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x0b0e14,
      roughness: 0.90,
      metalness: 0.04,
      envMapIntensity: 0.12,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );

  const sCowl = CHAMPS_LOFT_SECTIONS[4]; // z = -0.46
  const sRoofTop = CHAMPS_LOFT_SECTIONS[5]; // z = -0.12 (smooth 2-slice 911 roof arch start)
  const sRoofEnd = CHAMPS_LOFT_SECTIONS[7]; // z =  0.56
  const sHip = CHAMPS_LOFT_SECTIONS[8]; // z =  1.06

  // Windshield conforming to recessed 911 cowl trough & crowned narrow roof header + top 16% CHAMPS-53 sunstrip
  entries.push({
    geometry: buildChampsWindshieldQuad(sCowl, sRoofTop, CHAMPS_CORNER_BEVEL, 0.046, 0.036, 0.0045),
    material: rubberFrameMat,
  });
  entries.push({
    geometry: buildChampsWindshieldQuad(sCowl, sRoofTop, CHAMPS_CORNER_BEVEL, 0.072, 0.060, 0.0085),
    material: champsGlassMat,
  });
  const sunstripMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      map: getChampsSunstripTexture(),
      roughness: 0.28,
      metalness: 0.08,
      envMapIntensity: 0.30,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  entries.push({
    geometry: buildChampsWindshieldQuad(sCowl, sRoofTop, CHAMPS_CORNER_BEVEL, 0.072, 0.060, 0.0115, [0.84, 1.0], true),
    material: sunstripMat,
  });

  // Iconic Porsche 911 fluid-arch fastback side windows (door glass + B-pillar + teardrop rear quarter glass)
  // Top edges follow the smooth 2-slice roof arch (z = -0.12 -> +0.28 at y = 1.16 -> sideTop = 1.10) with zero peak
  for (const side of [-1, 1] as const) {
    // Front door window (A-pillar -0.46 -> -0.12 -> smooth arch +0.28 -> B-pillar +0.30)
    entries.push({
      geometry: buildChampsSideWindowPolygon(
        CHAMPS_LOFT_SECTIONS,
        side,
        [[-0.38, 0.742], [-0.12, 0.774], [0.28, 0.784], [0.30, 0.785]],
        [[-0.12, 1.084], [-0.12, 1.084], [0.28, 1.086], [0.30, 1.084]],
        0.0055
      ),
      material: rubberFrameMat,
    });
    entries.push({
      geometry: buildChampsSideWindowPolygon(
        CHAMPS_LOFT_SECTIONS,
        side,
        [[-0.35, 0.758], [-0.12, 0.790], [0.28, 0.798], [0.285, 0.799]],
        [[-0.12, 1.066], [-0.12, 1.066], [0.28, 1.068], [0.285, 1.066]],
        0.009
      ),
      material: champsGlassMat,
    });

    // Classic 911 tapering rear quarter glass (B-pillar z = +0.36 -> roof crest +0.56 -> fastback point +1.01)
    entries.push({
      geometry: buildChampsSideWindowPolygon(
        CHAMPS_LOFT_SECTIONS,
        side,
        [[0.36, 0.787], [0.56, 0.793], [0.84, 0.800], [1.01, 0.804]],
        [[0.36, 1.074], [0.56, 1.044], [0.84, 0.942], [1.01, 0.804]],
        0.0055
      ),
      material: rubberFrameMat,
    });
    entries.push({
      geometry: buildChampsSideWindowPolygon(
        CHAMPS_LOFT_SECTIONS,
        side,
        [[0.38, 0.802], [0.56, 0.808], [0.82, 0.814], [0.97, 0.816]],
        [[0.38, 1.056], [0.56, 1.028], [0.82, 0.930], [0.97, 0.816]],
        0.009
      ),
      material: champsGlassMat,
    });
  }

  // Rear fastback window rubber weatherseal frame, interior cabin shelf, discreet grey roll cage & tinted glass
  const rearTubFloor = createBeveledBox(1.12, 0.04, 0.56, 0.004, 1);
  rearTubFloor.translate(0, 0.70, 0.80);
  entries.push({ geometry: rearTubFloor, material: darkRecessMat });

  const rearTubBulkhead = createBeveledBox(1.14, 0.42, 0.04, 0.004, 1);
  rearTubBulkhead.translate(0, 0.90, 0.48);
  entries.push({ geometry: rearTubBulkhead, material: darkRecessMat });

  const rearTubBack = createBeveledBox(1.06, 0.24, 0.04, 0.004, 1);
  rearTubBack.translate(0, 0.81, 1.06);
  entries.push({ geometry: rearTubBack, material: darkRecessMat });

  // Discreet grey tubular internal roll cage clearly visible through rear fastback glass
  const cgR = 0.017;
  const hoopLBot: [number, number, number] = [-0.48, 0.72, 0.54];
  const hoopLTop: [number, number, number] = [-0.42, 1.05, 0.54];
  const hoopRTop: [number, number, number] = [0.42, 1.05, 0.54];
  const hoopRBot: [number, number, number] = [0.48, 0.72, 0.54];
  const stayL: [number, number, number] = [-0.38, 0.76, 0.96];
  const stayR: [number, number, number] = [0.38, 0.76, 0.96];
  entries.push({ geometry: createTubeSegment(hoopLBot, hoopLTop, cgR, 8), material: rollCageMat });
  entries.push({ geometry: createTubeSegment(hoopRBot, hoopRTop, cgR, 8), material: rollCageMat });
  entries.push({ geometry: createTubeSegment(hoopLTop, hoopRTop, cgR, 8), material: rollCageMat });
  entries.push({ geometry: createTubeSegment(hoopLTop, hoopRBot, cgR * 0.88, 8), material: rollCageMat });
  entries.push({ geometry: createTubeSegment([-0.46, 0.86, 0.54], [0.46, 0.86, 0.54], cgR * 0.82, 8), material: rollCageMat });
  entries.push({ geometry: createTubeSegment(hoopLTop, stayL, cgR * 0.88, 8), material: rollCageMat });
  entries.push({ geometry: createTubeSegment(hoopRTop, stayR, cgR * 0.88, 8), material: rollCageMat });

  entries.push({
    geometry: buildCrownedPanelFrame(sRoofEnd, sHip, CHAMPS_CORNER_BEVEL, 0.046, 0.038, 0.085, 0.075, 0.0045),
    material: rubberFrameMat,
  });
  entries.push({
    geometry: buildCrownedPanelQuad(sRoofEnd, sHip, CHAMPS_CORNER_BEVEL, 0.082, 0.072, 0.004, 1),
    material: rearFastbackGlassMat,
  });

  // 3. Classic CHAMPS-53 Heritage / Martini Livery (visual identity preserved 100%, draped flush to 11-slice 993 body)
  const mkChampsDecalMat = (
    map: THREE.CanvasTexture,
    matte = false,
    offsetFactor = -2
  ): THREE.Material =>
    trackMat(
      res,
      matte
        ? new THREE.MeshStandardMaterial({
            map,
            transparent: true,
            alphaTest: 0.08,
            depthWrite: false,
            roughness: 0.80,
            metalness: 0.05,
            envMapIntensity: 0.16,
            fog: false,
            polygonOffset: true,
            polygonOffsetFactor: offsetFactor,
            polygonOffsetUnits: offsetFactor,
          })
        : new THREE.MeshPhysicalMaterial({
            map,
            transparent: true,
            alphaTest: 0.08,
            depthWrite: false,
            roughness: 0.24,
            metalness: 0.10,
            clearcoat: 0.75,
            clearcoatRoughness: 0.12,
            envMapIntensity: 0.46,
            fog: false,
            polygonOffset: true,
            polygonOffsetFactor: offsetFactor,
            polygonOffsetUnits: offsetFactor,
          })
    );

  // Recessed center hood floor height evaluator matching exact 11-slice hoodTroughY across s0..s4
  const evalChampsCenterHoodY = (z: number): number => {
    for (let i = 0; i < 4; i++) {
      const a = CHAMPS_LOFT_SECTIONS[i];
      const b = CHAMPS_LOFT_SECTIONS[i + 1];
      if (z <= b.z + 1e-4 || i === 3) {
        const t = THREE.MathUtils.clamp((z - a.z) / Math.max(1e-5, b.z - a.z), 0, 1);
        const yA = a.belt[1] + (a.hoodTroughY ?? 0);
        const yB = b.belt[1] + (b.hoodTroughY ?? 0);
        return yA + (yB - yA) * t;
      }
    }
    return 0.712;
  };

  // Crowned narrow 993 roof surface evaluator matching s5..s7 exact parabolic crownY & cornerBevel
  const evalChampsRoofY = (x: number, z: number): number => {
    const a = z <= CHAMPS_LOFT_SECTIONS[6].z ? CHAMPS_LOFT_SECTIONS[5] : CHAMPS_LOFT_SECTIONS[6];
    const b = z <= CHAMPS_LOFT_SECTIONS[6].z ? CHAMPS_LOFT_SECTIONS[6] : CHAMPS_LOFT_SECTIONS[7];
    const t = THREE.MathUtils.clamp((z - a.z) / Math.max(1e-5, b.z - a.z), 0, 1);
    const dXA = a.roof[0] - CHAMPS_CORNER_BEVEL;
    const dXB = b.roof[0] - CHAMPS_CORNER_BEVEL;
    const deckX = dXA + (dXB - dXA) * t;
    const deckY = a.roof[1] + (b.roof[1] - a.roof[1]) * t;
    const cY = (a.crownY ?? 0) + ((b.crownY ?? 0) - (a.crownY ?? 0)) * t;
    const u = THREE.MathUtils.clamp(x / Math.max(1e-4, deckX), -1, 1);
    return deckY + cY * (1 - u * u);
  };

  // Hood Heritage stripes + enlarged 1.25× circular "53" roundel conforming strictly to the recessed center hood
  entries.push({
    geometry: buildConformingHoodGrid(
      [-0.41, 0.41],
      [-1.71, -1.52, -1.36, -0.66, -0.48],
      (_x, z) => evalChampsCenterHoodY(z),
      0.0045,
      true
    ),
    material: mkChampsDecalMat(getChampsHoodLiveryTexture(), false, -2),
  });

  // Roof center Heritage stripes curving smoothly across the fluid 2-slice crowned narrow roof
  entries.push({
    geometry: buildConformingHoodGrid(
      [-0.54, -0.27, 0, 0.27, 0.54],
      [-0.11, 0.28, 0.55],
      (x, z) => evalChampsRoofY(x, z),
      0.0045,
      true
    ),
    material: mkChampsDecalMat(getChampsRoofLiveryTexture(), false, -2),
  });

  // Both sides: matte-black "CHAMPS" lower rocker, enlarged 1.25× "53" door roundel, and sweeping 1.09m rear hip ribbons
  for (const side of [-1, 1] as const) {
    entries.push({
      geometry: buildChampsDoorBandDecal(
        CHAMPS_LOFT_SECTIONS,
        side,
        [-0.64, -0.46, -0.12, 0.28, 0.56],
        0.156,
        0.436,
        0.0038
      ),
      material: mkChampsDecalMat(getChampsSillLiveryTexture(side), true, -2),
    });

    entries.push({
      geometry: buildChampsDoorBandDecal(
        CHAMPS_LOFT_SECTIONS,
        side,
        [-0.64, -0.46, -0.12, 0.28, 0.56],
        0.440,
        0.745,
        0.008
      ),
      material: mkChampsDecalMat(getChampsDoorLiveryTexture(side), false, -2),
    });

    entries.push({
      geometry: buildChampsRearHipDecal(CHAMPS_LOFT_SECTIONS, side, 0.0028),
      material: mkChampsDecalMat(getChampsRearHipLiveryTexture(side), false, -1),
    });
  }

  // 4. 993 Headlights with Deep Reflector, Internal Circular Projector Cannon & Clearcoat Glass Cover
  //    + Front Crest Shield, Dual Hood Pins, Seamless 3-Intake Front Bumper, Matte Front Lip & Flat Red Tow Ring
  const champsBloom: OpticalBloomSpriteSpec[] = [];
  const hlRx = 0.125;
  const hlAspect = 1.32;
  const hlCylPitch = -0.58; // Tilted forward along the front fender ramp
  const hlTorusAlpha = Math.PI * 0.5 + hlCylPitch; // Coplanar torus orientation matching cylinder cap normal
  const hlYawAbs = 0.12;
  for (const side of [-1, 1] as const) {
    const hlYaw = -side * hlYawAbs;
    // Exact unit outward normal N & major-axis ramp tangent T of the rotated headlight plane
    const sinP = Math.sin(-hlCylPitch);
    const cosP = Math.cos(hlCylPitch);
    const sinY = Math.sin(hlYawAbs);
    const cosY = Math.cos(hlYawAbs);

    const nX = side * sinY * sinP;
    const nY = cosP;
    const nZ = -cosY * sinP;

    const tX = -side * sinY * cosP;
    const tY = sinP;
    const tZ = cosY * cosP;

    // Flush anchor on front fender ramp at x = ±0.64, z = -1.56 (fender surface y = 0.598 -> zero clipping)
    const surfX = side * 0.64;
    const surfY = 0.598;
    const surfZ = -1.56;
    const atNT = (dN: number, dT = 0): [number, number, number] => [
      surfX + dN * nX + dT * tX,
      surfY + dN * nY + dT * tY,
      surfZ + dN * nZ + dT * tZ,
    ];

    // Dark metallic reflector interior (#0f172a, roughness 0.25, metalness 0.60), face at dN = +0.012
    const hlCup = new THREE.CylinderGeometry(hlRx - 0.003, hlRx + 0.002, 0.020, 26);
    hlCup.scale(1.0, 1.0, hlAspect);
    hlCup.rotateX(hlCylPitch);
    hlCup.rotateY(hlYaw);
    hlCup.translate(...atNT(0.002, 0));
    entries.push({ geometry: hlCup, material: headlightCupMat });

    // Internal circular projector cannon at local offset (0, -0.02, +0.006) ahead of reflector (+0.012 -> +0.018)
    const projSleeve = new THREE.CylinderGeometry(0.055, 0.058, 0.012, 24);
    projSleeve.rotateX(hlCylPitch);
    projSleeve.rotateY(hlYaw);
    projSleeve.translate(...atNT(0.016, -0.02));
    entries.push({ geometry: projSleeve, material: headlightProjectorRingMat });

    const projRing = new THREE.TorusGeometry(0.055, 0.0065, 8, 24);
    projRing.rotateX(hlTorusAlpha);
    projRing.rotateY(hlYaw);
    projRing.translate(...atNT(0.020, -0.02));
    entries.push({ geometry: projRing, material: headlightProjectorRingMat });

    const projCore = new THREE.CylinderGeometry(0.046, 0.048, 0.008, 24);
    projCore.rotateX(hlCylPitch);
    projCore.rotateY(hlYaw);
    projCore.translate(...atNT(0.0185, -0.02));
    entries.push({ geometry: projCore, material: headlightProjectorCoreMat });

    // Outer chrome oval bezel: TorusGeometry(0.125, 0.012, 8, 24) scaled (1.0, 1.32, 1.0), #cbd5e1, metalness 0.90
    const chromeRing = new THREE.TorusGeometry(hlRx, 0.012, 8, 24);
    chromeRing.scale(1.0, hlAspect, 1.0);
    chromeRing.rotateX(hlTorusAlpha);
    chromeRing.rotateY(hlYaw);
    chromeRing.translate(...atNT(0.014, 0));
    entries.push({ geometry: chromeRing, material: headlightChromeRingMat });

    // Transparent front glass lens cover (opacity 0.35, clearcoat 1.0) positioned +0.014 ahead of reflector (+0.026)
    const hlGlass = new THREE.CylinderGeometry(hlRx - 0.004, hlRx - 0.004, 0.003, 26);
    hlGlass.scale(1.0, 1.0, hlAspect);
    hlGlass.rotateX(hlCylPitch);
    hlGlass.rotateY(hlYaw);
    hlGlass.translate(...atNT(0.026, 0));
    entries.push({ geometry: hlGlass, material: headlightGlassCoverMat });

    const [bx, by, bz] = atNT(0.050, -0.02);
    champsBloom.push({
      x: bx,
      y: by,
      z: bz,
      scaleX: 0.36,
      scaleY: 0.36,
      color: 0xe0f2fe,
      opacity: 0.32,
    });
  }

  // Front Porsche-style Crest Emblem (shield shape at x = 0, y = 0.495, z = -1.675, pitch 0.42 rad)
  const buildShieldGeo = (w: number, h: number, depth: number): THREE.BufferGeometry => {
    const hw = w * 0.5;
    const hh = h * 0.5;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, hh);
    shape.lineTo(hw, hh);
    shape.lineTo(hw * 0.92, -hh * 0.08);
    shape.lineTo(0, -hh);
    shape.lineTo(-hw * 0.92, -hh * 0.08);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: false,
      curveSegments: 8,
    });
    geo.translate(0, 0, -depth * 0.5);
    // Pointed tip forward (-Z), flat top rearward (+Z), front face normal tilted forward-up along hood slope (0.42 rad)
    geo.rotateZ(Math.PI);
    geo.rotateX(-(Math.PI * 0.5 + 0.42));
    return geo;
  };
  const crestNx = 0;
  const crestNy = Math.cos(0.42);
  const crestNz = -Math.sin(0.42);
  const crestGold = buildShieldGeo(0.075, 0.085, 0.008);
  crestGold.translate(0, 0.495, -1.675);
  entries.push({ geometry: crestGold, material: crestGoldMat });

  const crestRed = buildShieldGeo(0.057, 0.067, 0.003);
  crestRed.translate(
    crestNx * 0.0035,
    0.495 + crestNy * 0.0035,
    -1.675 + crestNz * 0.0035
  );
  entries.push({ geometry: crestRed, material: crestRedMat });

  // Dual Motorsport Hood Pins (x = ±0.38, z = -1.50, seated flush on hood trough y = 0.576)
  for (const side of [-1, 1] as const) {
    const pinPitch = -0.46; // Matches hood trough slope between s1 (-1.52) and s2 (-1.36)
    const pinDisk = new THREE.CylinderGeometry(0.022, 0.022, 0.006, 12);
    pinDisk.rotateX(pinPitch);
    pinDisk.translate(side * 0.38, 0.576, -1.50);
    entries.push({ geometry: pinDisk, material: hoodPinMetalMat });

    const pinCenter = new THREE.CylinderGeometry(0.0055, 0.0055, 0.009, 10);
    pinCenter.rotateX(pinPitch);
    pinCenter.translate(side * 0.38, 0.578, -1.501);
    entries.push({ geometry: pinCenter, material: wiperBladeMat });
  }

  // 3 Lower Front Air Intakes (#07090e, roughness 0.95) mounted cleanly on the tapered lofted nose (z = -1.735, y = 0.24)
  const centerIntakePocket = createBeveledBox(0.72, 0.10, 0.04, 0.004, 1);
  centerIntakePocket.translate(0, 0.24, -1.735);
  entries.push({ geometry: centerIntakePocket, material: darkRecessMat });
  const centerSlat = createBeveledBox(0.70, 0.010, 0.016, 0.002, 1);
  centerSlat.translate(0, 0.24, -1.750);
  entries.push({ geometry: centerSlat, material: matteTrimMat });

  for (const side of [-1, 1] as const) {
    // Flanking lower brake-cooling intakes (width 0.28, height 0.09, depth 0.04 at x = ±0.56, y = 0.24, z = -1.735)
    const sideIntake = createBeveledBox(0.28, 0.09, 0.04, 0.004, 1);
    sideIntake.rotateY(-side * 0.12);
    sideIntake.translate(side * 0.56, 0.24, -1.735);
    entries.push({ geometry: sideIntake, material: darkRecessMat });

    const sideVane = createBeveledBox(0.26, 0.010, 0.014, 0.002, 1);
    sideVane.rotateY(-side * 0.12);
    sideVane.translate(side * 0.56, 0.24, -1.748);
    entries.push({ geometry: sideVane, material: matteTrimMat });

    // 993 Fog Lamp + Amber Turn Signal Cluster (y = 0.35, height = 0.045, depth = 0.025, flush proud on nose)
    // Inner white fog lens (#e2e8f0, emissiveIntensity 0.35, width 0.14 at x = ±0.48)
    const fogLens = createBeveledBox(0.14, 0.045, 0.025, 0.003, 1);
    fogLens.translate(side * 0.48, 0.35, -1.736);
    entries.push({ geometry: fogLens, material: frontFogMat });

    // Outer amber turn signal (#f59e0b, emissiveIntensity 0.65, width 0.12 at x = ±0.62)
    const sigLens = createBeveledBox(0.12, 0.045, 0.025, 0.003, 1);
    sigLens.rotateY(-side * 0.14);
    sigLens.translate(side * 0.62, 0.35, -1.732);
    entries.push({ geometry: sigLens, material: frontAmberSignalMat });

    champsBloom.push({
      x: side * 0.62,
      y: 0.35,
      z: -1.762,
      scaleX: 0.22,
      scaleY: 0.13,
      color: 0xf59e0b,
      opacity: 0.26,
    });
  }

  // Continuous matte-black beveled Front Lip (#111827, roughness 0.85): x = -0.78..+0.78, y = 0.165, z = -1.71, h = 0.035, d = 0.12
  const frontLip = createBeveledBox(1.56, 0.035, 0.12, 0.007, 2);
  frontLip.translate(0, 0.165, -1.71);
  entries.push({ geometry: frontLip, material: frontLipMat });

  // Flat Extruded Red Motorsport Tow Ring (#dc2626, roughness 0.35) exiting right air intake (x = 0.44, y = 0.24, z = -1.755)
  const towRingShape = new THREE.Shape();
  towRingShape.absarc(0, 0, 0.042, 0, Math.PI * 2, false);
  const towRingHole = new THREE.Path();
  towRingHole.absarc(0, 0, 0.024, 0, Math.PI * 2, true);
  towRingShape.holes.push(towRingHole);
  const flatTowRing = new THREE.ExtrudeGeometry(towRingShape, {
    depth: 0.012,
    bevelEnabled: false,
    curveSegments: 24,
  });
  flatTowRing.translate(0, 0, -0.006);
  flatTowRing.rotateX(Math.PI * 0.5);
  flatTowRing.translate(0.44, 0.24, -1.755);
  entries.push({ geometry: flatTowRing, material: towHookMat });

  const towMountBracket = createBeveledBox(0.024, 0.012, 0.034, 0.002, 1);
  towMountBracket.translate(0.44, 0.24, -1.718);
  entries.push({ geometry: towMountBracket, material: towHookMat });

  // 5. Full-Width 993 Rear Fascia on Wrap-Around Tapered Tail (z = +1.70):
  //    Red Hecksblend Light Bar, CHP-53 Plate, Bumperettes, Lower Valence (#0f141c) & Twin Chrome Exhausts
  const rearBarY = 0.548;
  const rearCenterZ = 1.708;

  // Center unbroken crimson hecksblend light bar spanning x ∈ [-0.52, +0.52]
  const hecksCenterFrame = createBeveledBox(1.06, 0.122, 0.024, 0.004, 1);
  hecksCenterFrame.translate(0, rearBarY, rearCenterZ - 0.006);
  entries.push({ geometry: hecksCenterFrame, material: matteTrimMat });

  const hecksCenterBar = createBeveledBox(1.04, 0.098, 0.018, 0.003, 1);
  hecksCenterBar.translate(0, rearBarY, rearCenterZ + 0.004);
  entries.push({ geometry: hecksCenterBar, material: hecksblendMat });

  for (const side of [-1, 1] as const) {
    // Seamless crimson continuation hugging the wrap-around widebody rear taper
    const innerRedFrame = createBeveledBox(0.165, 0.120, 0.024, 0.004, 1);
    innerRedFrame.rotateY(side * 0.05);
    innerRedFrame.translate(side * 0.590, rearBarY, 1.700);
    entries.push({ geometry: innerRedFrame, material: matteTrimMat });

    const innerRedBar = createBeveledBox(0.160, 0.098, 0.018, 0.003, 1);
    innerRedBar.rotateY(side * 0.05);
    innerRedBar.translate(side * 0.592, rearBarY, 1.709);
    entries.push({ geometry: innerRedBar, material: hecksblendMat });

    // Clearly defined outer amber turn-signal block (#f59e0b) flush on the smooth quadratic tail curve
    const outerAmberFrame = createBeveledBox(0.140, 0.118, 0.024, 0.004, 1);
    outerAmberFrame.rotateY(side * 0.14);
    outerAmberFrame.translate(side * 0.728, rearBarY, 1.694);
    entries.push({ geometry: outerAmberFrame, material: matteTrimMat });

    const outerAmber = createBeveledBox(0.122, 0.096, 0.019, 0.003, 1);
    outerAmber.rotateY(side * 0.14);
    outerAmber.translate(side * 0.730, rearBarY, 1.703);
    entries.push({ geometry: outerAmber, material: amberSignalMat });

    champsBloom.push({
      x: side * 0.54,
      y: rearBarY,
      z: rearCenterZ + 0.048,
      scaleX: 0.72,
      scaleY: 0.26,
      color: 0xff2424,
      opacity: 0.34,
    });
  }

  // Wrap-around Rear Lower Valence (#0f141c, roughness 0.88): width 1.56, height 0.11, depth 0.06 at x = 0, y = 0.22, z = +1.69
  const rearLowerValance = createBeveledBox(1.56, 0.11, 0.06, 0.006, 1);
  rearLowerValance.translate(0, 0.22, 1.69);
  entries.push({ geometry: rearLowerValance, material: rearValenceMat });

  // Recessed CHP-53 license plate cleanly flush on the wrap-around z = +1.70 tail beneath the hecksblend light bar
  const platePocket = createBeveledBox(0.455, 0.128, 0.018, 0.004, 1);
  platePocket.translate(0, 0.375, 1.704);
  entries.push({ geometry: platePocket, material: darkRecessMat });

  const plateMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      map: getChampsPlateTexture(),
      roughness: 0.36,
      metalness: 0.10,
      envMapIntensity: 0.28,
      fog: false,
    })
  );
  const plateFace = new THREE.PlaneGeometry(0.40, 0.106);
  plateFace.translate(0, 0.375, 1.714);
  entries.push({ geometry: plateFace, material: plateMat });

  // 2 iconic Porsche 911 matte-black rubberized rear bumperettes flanking the CHP-53 plate + twin chrome exhaust pipes
  for (const side of [-1, 1] as const) {
    const bumperette = createBeveledBox(0.088, 0.138, 0.056, 0.014, 2);
    bumperette.rotateY(side * 0.08);
    bumperette.translate(side * 0.285, 0.375, 1.722);
    entries.push({ geometry: bumperette, material: rubberBolsterMat });

    // Twin chrome exhaust tips (#e2e8f0, metalness 0.92, roughness 0.15): r = 0.048, len = 0.14 at x = ±0.46, y = 0.21, z = +1.72
    const exhaustPipe = new THREE.CylinderGeometry(0.048, 0.048, 0.14, 24);
    exhaustPipe.rotateX(Math.PI * 0.5);
    exhaustPipe.translate(side * 0.46, 0.21, 1.72);
    entries.push({ geometry: exhaustPipe, material: champsExhaustChromeMat });

    const exhaustBore = new THREE.CylinderGeometry(0.039, 0.039, 0.008, 20);
    exhaustBore.rotateX(Math.PI * 0.5);
    exhaustBore.translate(side * 0.46, 0.21, 1.787);
    entries.push({ geometry: exhaustBore, material: pal.exhaustBoreMat });
  }

  addOpticalBloomSprites(res, pitchGroup, champsBloom);

  // 6. Voluminous, Integrated Porsche 911 (993) "Whale-Tail" Spoiler (z ∈ [+1.08, +1.72], y = 0.90, x = ±0.82)
  //    Born seamlessly out of the rear fastback glass drop & engine decklid with sunken central intake grille
  //    and thick vulcanized matte-black rubber perimeter bolster (#141820).
  const whaleTailMesh = new THREE.Mesh(trackGeo(res, buildChampsWhaleTailBody()), pal.solidPaintMat);
  pitchGroup.add(whaleTailMesh);

  // Sunken central black air-cooled engine intake recess with 8 horizontal louver slats
  const intakeTrim = createBeveledBox(0.98, 0.016, 0.40, 0.005, 1);
  intakeTrim.translate(0, 0.900, 1.375);
  entries.push({ geometry: intakeTrim, material: matteTrimMat });

  const intakeWell = createBeveledBox(0.92, 0.018, 0.36, 0.003, 1);
  intakeWell.translate(0, 0.903, 1.375);
  entries.push({ geometry: intakeWell, material: darkRecessMat });

  for (const ribX of [-0.26, 0.26]) {
    const rib = createBeveledBox(0.014, 0.010, 0.35, 0.002, 1);
    rib.translate(ribX, 0.907, 1.375);
    entries.push({ geometry: rib, material: matteTrimMat });
  }

  for (let s = 0; s < 8; s++) {
    const sz = 1.225 + s * 0.042;
    const louver = createBeveledBox(0.89, 0.010, 0.015, 0.002, 1);
    louver.translate(0, 0.912, sz);
    entries.push({ geometry: louver, material: matteTrimMat });
  }

  // Thick continuous U-shaped vulcanized matte-black rubber bolster (#141820) hugging the full Whale-Tail perimeter
  const bolsterCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.695, 0.912, 1.14),
      new THREE.Vector3(-0.790, 0.918, 1.28),
      new THREE.Vector3(-0.822, 0.926, 1.46),
      new THREE.Vector3(-0.770, 0.938, 1.62),
      new THREE.Vector3(-0.630, 0.946, 1.715),
      new THREE.Vector3(-0.340, 0.950, 1.732),
      new THREE.Vector3(0.000, 0.952, 1.736),
      new THREE.Vector3(0.340, 0.950, 1.732),
      new THREE.Vector3(0.630, 0.946, 1.715),
      new THREE.Vector3(0.770, 0.938, 1.62),
      new THREE.Vector3(0.822, 0.926, 1.46),
      new THREE.Vector3(0.790, 0.918, 1.28),
      new THREE.Vector3(0.695, 0.912, 1.14),
    ],
    false,
    'centripetal',
    0.45
  );
  const bolsterTube = new THREE.TubeGeometry(bolsterCurve, 40, 0.028, 10, false);
  entries.push({ geometry: bolsterTube, material: rubberBolsterMat });

  for (const side of [-1, 1] as const) {
    // Rounded end caps sealing the front taper of the U-shaped rubber bolster into the Whale-Tail shoulders
    const bolsterCap = new THREE.SphereGeometry(0.028, 10, 8);
    bolsterCap.translate(side * 0.695, 0.912, 1.14);
    entries.push({ geometry: bolsterCap, material: rubberBolsterMat });

    // Subtle Heritage red & navy team accents hugging the thick pearl-white Whale-Tail side cheeks
    const redTab = createBeveledBox(0.012, 0.022, 0.30, 0.003, 1);
    redTab.rotateY(-side * 0.04);
    redTab.translate(side * 0.816, 0.874, 1.46);
    entries.push({ geometry: redTab, material: teamRedMat });

    const navyTab = createBeveledBox(0.012, 0.016, 0.28, 0.003, 1);
    navyTab.rotateY(-side * 0.04);
    navyTab.translate(side * 0.816, 0.852, 1.46);
    entries.push({ geometry: navyTab, material: teamNavyMat });
  }

  // 7. Physical Body Details: "Aero" 993 Door Mirrors, Matte-Black Door Handles, Windshield Wipers & Discreet Matte-Red Mudflaps
  for (const side of [-1, 1] as const) {
    // Aerodynamic 993 "Aero" teardrop door mirror mounted cleanly on door shoulder (z = -0.32, y = 0.76, x = ±0.925)
    const aeroPedestal = createBeveledBox(0.044, 0.030, 0.062, 0.004, 1);
    aeroPedestal.rotateZ(side * 0.24);
    aeroPedestal.translate(side * 0.925, 0.758, -0.32);
    entries.push({ geometry: aeroPedestal, material: pal.solidPaintMat });

    const aeroShape = createTeardropMirrorShape(0.116, 0.066, side);
    const aeroCap = createBeveledPart(aeroShape, 0.092, 0.006, 1, 8);
    aeroCap.translate(side * 0.990, 0.775, -0.315);
    entries.push({ geometry: aeroCap, material: pal.solidPaintMat });

    const aeroFaceShape = createTeardropMirrorShape(0.088, 0.048, side);
    const aeroFace = new THREE.ShapeGeometry(aeroFaceShape, 6);
    aeroFace.translate(side * 0.990, 0.775, -0.315 + 0.047);
    entries.push({ geometry: aeroFace, material: champsGlassMat });

    // Classic Porsche matte-black flush pull door handle (z = +0.22, y = 0.65, x = ±0.935)
    const handlePocket = createBeveledBox(0.008, 0.040, 0.132, 0.002, 1);
    handlePocket.translate(side * 0.936, 0.65, 0.22);
    entries.push({ geometry: handlePocket, material: darkRecessMat });

    const handleBar = createBeveledBox(0.016, 0.020, 0.115, 0.004, 2);
    handleBar.translate(side * 0.944, 0.65, 0.22);
    entries.push({ geometry: handleBar, material: matteTrimMat });

    // Discreet matte-red mudflaps (#b91c1c) tucked cleanly behind front & rear wheel arches
    const addDiscreetMudflap = (xCenter: number, zPos: number, width: number, height: number, centerY: number) => {
      const flapShape = new THREE.Shape();
      const hwTop = width * 0.44;
      const hwBot = width * 0.50;
      const hh = height * 0.5;
      flapShape.moveTo(-hwBot, -hh);
      flapShape.lineTo(hwBot, -hh);
      flapShape.lineTo(hwTop, hh);
      flapShape.lineTo(-hwTop, hh);
      flapShape.closePath();
      const flapGeo = createBeveledPart(flapShape, 0.012, 0.002, 1, 4);
      flapGeo.rotateX(0.05);
      flapGeo.translate(side * xCenter, centerY, zPos);
      entries.push({ geometry: flapGeo, material: mudflapMat });
    };

    addDiscreetMudflap(frontHalfTrack, fAxleZ + 0.354, 0.18, 0.145, 0.145);
    addDiscreetMudflap(rearHalfTrack, rAxleZ + 0.354, 0.15, 0.115, 0.165);
  }

  // Windshield base: lower cowl ventilation grille (#090c12) + 2 parked #0f172a windshield wipers
  const cowlGrille = createBeveledBox(1.32, 0.04, 0.08, 0.004, 1);
  cowlGrille.translate(0, 0.725, -0.56);
  entries.push({ geometry: cowlGrille, material: cowlGrilleMat });

  for (const wiperX of [-0.26, 0.24] as const) {
    const wiperBlade = createBeveledBox(0.42, 0.014, 0.014, 0.002, 1);
    wiperBlade.rotateZ(0.14);
    wiperBlade.rotateY(0.06);
    wiperBlade.translate(wiperX, 0.755, -0.53);
    entries.push({ geometry: wiperBlade, material: wiperBladeMat });

    const wiperPivot = new THREE.CylinderGeometry(0.009, 0.011, 0.024, 8);
    wiperPivot.translate(wiperX - 0.15, 0.738, -0.545);
    entries.push({ geometry: wiperPivot, material: wiperBladeMat });
  }

  finalizeBatch(res, pal, entries, pitchGroup, null);

  // 8. Silver 5-spoke Porsche alloy wheels (#e2e8f0, metalness 0.85, roughness 0.22) with visible red calipers (#dc2626)
  const wheelFootprints = buildFlushWheelSet(
    res,
    pal,
    {
      frontAxleZ: fAxleZ,
      rearAxleZ: rAxleZ,
      frontHalfTrack,
      rearHalfTrack,
      frontRadius: wheelRadius,
      rearRadius: wheelRadius,
      frontWidth,
      rearWidth,
      frontCamberDeg: -1.1,
      rearCamberDeg: -1.8,
      caliperColor: 0xdc2626,
      lipColor: 0xe2e8f0,
      spokeColor: 0xe2e8f0,
      spokeMetalness: 0.85,
      spokeRoughness: 0.22,
      rimRatio: 0.66,
      extraDish: 0.020,
      spokeStyle: 'classic5',
    },
    wheelsGroup,
    frontSteerPivots,
    wheelSpinPivots
  );

  return {
    wheelRadius,
    rearHalfTrack,
    rearAxleZ: rAxleZ,
    wheelFootprints,
    bounds: {
      width: 2.05,
      height: 1.23,
      length: 3.58,
      minZ: -1.81,
      maxZ: 1.77,
    },
    taillightAnchors: [
      { x: -0.48, y: 0.545, z: 1.74 },
      { x: 0.48, y: 0.545, z: 1.74 },
    ],
    exhaustAnchors: [
      { x: -0.46, y: 0.21, z: 1.79 },
      { x: 0.46, y: 0.21, z: 1.79 },
    ],
    frontLightMat: pal.frontLightMat,
    rearLightMat: pal.rearLightMat,
  };
}

interface ConformedFlushHoodVentOptions {
  centerX: number;
  zStart: number;
  zEnd: number;
  width: number;
  height: number;
  evalTopY: (z: number) => number;
  baseLift: number;
  rimWidthX: number;
  rimDepthF: number;
  rimDepthR: number;
  vaneCount: number;
  paintMat: THREE.Material;
  voidMat: THREE.Material;
  vaneMat: THREE.Material;
  zSteps?: number;
  frontWidthScale?: number;
}

/**
 * Reusable F40-style surface-conformed recessed hood vent ("saída de ar embutida"):
 * - Chamfered body-paint perimeter bezel hugging the exact sloped hood curve (evalTopY(z)),
 *   rising smoothly from the hood surface with zero protruding-box or flat-sticker look.
 * - Deep recessed matte-black cavity (#06080e) with inner pocket walls + rear throat depth.
 * - Recessed internal extractor vanes (#1e293b) anchored neatly inside the cavity walls.
 */
function addConformedFlushHoodVent(
  entries: StaticMeshEntry[],
  opts: ConformedFlushHoodVentOptions
): void {
  const {
    centerX,
    zStart,
    zEnd,
    width,
    height,
    evalTopY,
    baseLift,
    rimWidthX,
    rimDepthF,
    rimDepthR,
    vaneCount,
    paintMat,
    voidMat,
    vaneMat,
    zSteps = 8,
    frontWidthScale = 1.0,
  } = opts;

  const zIn0 = zStart + rimDepthF;
  const zIn1 = zEnd - rimDepthR;

  const widthScaleAt = (z: number) => {
    if (frontWidthScale >= 0.999) return 1.0;
    const t = THREE.MathUtils.clamp((z - zStart) / Math.max(1e-5, zEnd - zStart), 0, 1);
    return THREE.MathUtils.lerp(frontWidthScale, 1.0, Math.pow(t, 1.15));
  };
  const xOutL = (z: number) => centerX - width * 0.5 * widthScaleAt(z);
  const xOutR = (z: number) => centerX + width * 0.5 * widthScaleAt(z);
  const rimWAt = (z: number) => {
    const halfW = width * 0.5 * widthScaleAt(z);
    return Math.min(rimWidthX, halfW * 0.42);
  };
  const xInL = (z: number) => xOutL(z) + rimWAt(z);
  const xInR = (z: number) => xOutR(z) - rimWAt(z);

  const rimTopAt = (z: number) => {
    const t = THREE.MathUtils.clamp((z - zStart) / Math.max(1e-5, zEnd - zStart), 0, 1);
    const frontCrest = Math.min(height * 0.72, baseLift + Math.max(0.0055, height * 0.55));
    const crestLift = THREE.MathUtils.lerp(frontCrest, height, Math.pow(t, 0.85));
    return evalTopY(z) + Math.max(baseLift + 0.004, crestLift);
  };
  const outerBaseAt = (z: number) => evalTopY(z) + baseLift;
  const floorAt = (z: number) => evalTopY(z) + baseLift + 0.0012;

  const paintPos: number[] = [];
  const paintUv: number[] = [];
  const voidPos: number[] = [];
  const voidUv: number[] = [];

  const pushQuad = (
    pos: number[],
    uv: number[],
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    d: readonly [number, number, number]
  ) => {
    pos.push(
      a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2],
      a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]
    );
    uv.push(0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0);
  };

  const xInnerBandL = (z: number) => {
    if (z < zIn0) {
      const t = (z - zStart) / Math.max(1e-5, zIn0 - zStart);
      return THREE.MathUtils.lerp(xOutL(z), xInL(z), t);
    }
    if (z > zIn1) {
      const t = (z - zIn1) / Math.max(1e-5, zEnd - zIn1);
      return THREE.MathUtils.lerp(xInL(z), xOutL(z), t);
    }
    return xInL(z);
  };
  const xInnerBandR = (z: number) => {
    if (z < zIn0) {
      const t = (z - zStart) / Math.max(1e-5, zIn0 - zStart);
      return THREE.MathUtils.lerp(xOutR(z), xInR(z), t);
    }
    if (z > zIn1) {
      const t = (z - zIn1) / Math.max(1e-5, zEnd - zIn1);
      return THREE.MathUtils.lerp(xInR(z), xOutR(z), t);
    }
    return xInR(z);
  };

  const addConformedBand = (
    zA: number,
    zB: number,
    steps: number,
    getX0: (z: number) => number,
    getX1: (z: number) => number,
    getY0: (z: number) => number,
    getY1: (z: number) => number
  ) => {
    for (let i = 0; i < steps; i++) {
      const za = THREE.MathUtils.lerp(zA, zB, i / steps);
      const zb = THREE.MathUtils.lerp(zA, zB, (i + 1) / steps);
      const xa0 = getX0(za);
      const xa1 = getX1(za);
      const xb0 = getX0(zb);
      const xb1 = getX1(zb);
      const ya0 = getY0(za);
      const ya1 = getY1(za);
      const yb0 = getY0(zb);
      const yb1 = getY1(zb);
      pushQuad(paintPos, paintUv, [xa0, ya0, za], [xb0, yb0, zb], [xb1, yb1, zb], [xa1, ya1, za]);
    }
  };

  // 1. Chamfered body-paint perimeter bezel (outer base flush with hood -> inner rim crest)
  addConformedBand(zStart, zIn0, 2, xOutL, xInnerBandL, outerBaseAt, rimTopAt);
  addConformedBand(zIn0, zIn1, zSteps, xOutL, xInL, outerBaseAt, rimTopAt);
  addConformedBand(zIn1, zEnd, 2, xOutL, xInnerBandL, outerBaseAt, rimTopAt);

  addConformedBand(zStart, zIn0, 2, xInnerBandR, xOutR, rimTopAt, outerBaseAt);
  addConformedBand(zIn0, zIn1, zSteps, xInR, xOutR, rimTopAt, outerBaseAt);
  addConformedBand(zIn1, zEnd, 2, xInnerBandR, xOutR, rimTopAt, outerBaseAt);

  for (let i = 0; i < 2; i++) {
    const za = THREE.MathUtils.lerp(zStart, zIn0, i / 2);
    const zb = THREE.MathUtils.lerp(zStart, zIn0, (i + 1) / 2);
    const ya = THREE.MathUtils.lerp(outerBaseAt(za), rimTopAt(za), i / 2);
    const yb = THREE.MathUtils.lerp(outerBaseAt(zb), rimTopAt(zb), (i + 1) / 2);
    pushQuad(
      paintPos,
      paintUv,
      [xInnerBandL(za), ya, za],
      [xInnerBandL(zb), yb, zb],
      [xInnerBandR(zb), yb, zb],
      [xInnerBandR(za), ya, za]
    );
  }

  for (let i = 0; i < 2; i++) {
    const za = THREE.MathUtils.lerp(zIn1, zEnd, i / 2);
    const zb = THREE.MathUtils.lerp(zIn1, zEnd, (i + 1) / 2);
    const ya = THREE.MathUtils.lerp(rimTopAt(za), outerBaseAt(za), i / 2);
    const yb = THREE.MathUtils.lerp(rimTopAt(zb), outerBaseAt(zb), (i + 1) / 2);
    pushQuad(
      paintPos,
      paintUv,
      [xInnerBandL(za), ya, za],
      [xInnerBandL(zb), yb, zb],
      [xInnerBandR(zb), yb, zb],
      [xInnerBandR(za), ya, za]
    );
  }

  // Grounding perimeter skirts to seal against curved hood loft & decals
  const skirtDip = 0.0025;
  for (let i = 0; i < zSteps; i++) {
    const za = THREE.MathUtils.lerp(zStart, zEnd, i / zSteps);
    const zb = THREE.MathUtils.lerp(zStart, zEnd, (i + 1) / zSteps);
    const yta = outerBaseAt(za);
    const ytb = outerBaseAt(zb);
    const yba = yta - skirtDip;
    const ybb = ytb - skirtDip;
    pushQuad(paintPos, paintUv, [xOutL(za), yba, za], [xOutL(zb), ybb, zb], [xOutL(zb), ytb, zb], [xOutL(za), yta, za]);
    pushQuad(paintPos, paintUv, [xOutR(za), yba, za], [xOutR(za), yta, za], [xOutR(zb), ytb, zb], [xOutR(zb), ybb, zb]);
  }
  pushQuad(
    paintPos,
    paintUv,
    [xOutL(zStart), outerBaseAt(zStart) - skirtDip, zStart],
    [xOutL(zStart), outerBaseAt(zStart), zStart],
    [xOutR(zStart), outerBaseAt(zStart), zStart],
    [xOutR(zStart), outerBaseAt(zStart) - skirtDip, zStart]
  );
  pushQuad(
    paintPos,
    paintUv,
    [xOutL(zEnd), outerBaseAt(zEnd) - skirtDip, zEnd],
    [xOutR(zEnd), outerBaseAt(zEnd) - skirtDip, zEnd],
    [xOutR(zEnd), outerBaseAt(zEnd), zEnd],
    [xOutL(zEnd), outerBaseAt(zEnd), zEnd]
  );

  // 2. Deep recessed matte-black cavity (#06080e) floor & inner pocket walls
  for (let i = 0; i < zSteps; i++) {
    const za = THREE.MathUtils.lerp(zIn0, zIn1, i / zSteps);
    const zb = THREE.MathUtils.lerp(zIn0, zIn1, (i + 1) / zSteps);
    const yfa = floorAt(za);
    const yfb = floorAt(zb);
    const yra = rimTopAt(za);
    const yrb = rimTopAt(zb);
    const xa0 = xInL(za);
    const xa1 = xInR(za);
    const xb0 = xInL(zb);
    const xb1 = xInR(zb);
    pushQuad(voidPos, voidUv, [xa0, yfa, za], [xb0, yfb, zb], [xb1, yfb, zb], [xa1, yfa, za]);
    pushQuad(voidPos, voidUv, [xa0, yfa, za], [xa0, yra, za], [xb0, yrb, zb], [xb0, yfb, zb]);
    pushQuad(voidPos, voidUv, [xa1, yfa, za], [xb1, yfb, zb], [xb1, yrb, zb], [xa1, yra, za]);
  }
  pushQuad(
    voidPos,
    voidUv,
    [xInL(zIn0), floorAt(zIn0), zIn0],
    [xInR(zIn0), floorAt(zIn0), zIn0],
    [xInR(zIn0), rimTopAt(zIn0), zIn0],
    [xInL(zIn0), rimTopAt(zIn0), zIn0]
  );
  pushQuad(
    voidPos,
    voidUv,
    [xInL(zIn1), floorAt(zIn1), zIn1],
    [xInL(zIn1), rimTopAt(zIn1), zIn1],
    [xInR(zIn1), rimTopAt(zIn1), zIn1],
    [xInR(zIn1), floorAt(zIn1), zIn1]
  );

  const mkGeo = (pos: number[], uv: number[]): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return g;
  };

  entries.push({ geometry: mkGeo(paintPos, paintUv), material: paintMat });
  entries.push({ geometry: mkGeo(voidPos, voidUv), material: voidMat });

  // 3. Recessed internal #1e293b vanes anchored inside pocket walls
  if (vaneCount > 0) {
    const innerD = zIn1 - zIn0;
    const chord = Math.min(0.036, innerD * 0.14);
    const vaneThick = 0.0052;
    const dzSlope = Math.max(1e-4, zIn1 - zIn0);
    const hoodPitch = -Math.atan((evalTopY(zIn1) - evalTopY(zIn0)) / dzSlope);
    for (let v = 0; v < vaneCount; v++) {
      const tV = (v + 1) / (vaneCount + 1);
      const vz = THREE.MathUtils.lerp(zIn0 + 0.012, zIn1 - 0.012, tV);
      const innerW = Math.max(0.02, xInR(vz) - xInL(vz) + 0.004);
      const yBase = floorAt(vz);
      const yRim = rimTopAt(vz);
      const vaneY = THREE.MathUtils.lerp(yBase, yRim, 0.48);
      const vaneGeo = createBeveledBox(innerW, vaneThick, chord, 0.0012, 1);
      vaneGeo.rotateX(hoodPitch - 0.14);
      vaneGeo.translate(centerX, vaneY, vz);
      entries.push({ geometry: vaneGeo, material: vaneMat });
    }
  }
}

interface LoftConformedSideWindowSpec {
  sections: readonly LoftedChassisSection[];
  side: -1 | 1;
  zFront: number;
  zRear: number;
  zGlassFront: number;
  zGlassRear: number;
  zBPillar0: number;
  zBPillar1: number;
  lateralOffset?: number;
  outerBotM?: number;
  outerTopM?: number;
  glassBotM?: number;
  glassTopM?: number;
  gasketMat: THREE.Material;
  glassMat: THREE.Material;
}

/**
 * Generates watertight, loft-conformed side windows + continuous #0b0f17 perimeter gasket & B-pillar
 * directly from the interpolated `belt` and `roof` coordinates of the chassis loft sections.
 * Evaluates the exact two-triangle surface of `buildLoftedChassis` with a uniform ±0.004m lateral offset
 * so glass and gasket share exact boundary vertices with zero gaps, zero burrs, and zero z-fighting.
 */
function addLoftConformedSideWindowAssembly(
  entries: StaticMeshEntry[],
  spec: LoftConformedSideWindowSpec
): void {
  const {
    sections,
    side,
    zFront,
    zRear,
    zGlassFront,
    zGlassRear,
    zBPillar0,
    zBPillar1,
    gasketMat,
    glassMat,
  } = spec;
  const latOff = spec.lateralOffset ?? 0.003;
  const outerBotM = spec.outerBotM ?? 0.0;
  const outerTopM = spec.outerTopM ?? 0.0;
  const glassBotM = spec.glassBotM ?? 0.020;
  const glassTopM = spec.glassTopM ?? 0.024;

  const evalExactSurf = (z: number) => {
    let idx = 0;
    for (let i = 0; i < sections.length - 1; i++) {
      if (z >= sections[i].z - 1e-4 && z <= sections[i + 1].z + 1e-4) {
        idx = i;
        break;
      }
    }
    const sA = sections[idx];
    const sB = sections[idx + 1];
    const t = THREE.MathUtils.clamp((z - sA.z) / Math.max(1e-5, sB.z - sA.z), 0, 1);
    const bX = sA.belt[0] + (sB.belt[0] - sA.belt[0]) * t;
    const bY = sA.belt[1] + (sB.belt[1] - sA.belt[1]) * t;
    const rY = sA.roof[1] + (sB.roof[1] - sA.roof[1]) * t;
    const yDiag = sA.belt[1] + (sB.roof[1] - sA.belt[1]) * t;
    const aH = sA.roof[1] - sA.belt[1];
    const bH = sB.roof[1] - sB.belt[1];

    const samplePt = (y: number): [number, number, number] => {
      const yc = THREE.MathUtils.clamp(y, bY, rY);
      let surfX: number;
      if (aH > 1e-4 && yc > yDiag) {
        const u = THREE.MathUtils.clamp((yc - yDiag) / aH, 0, 1);
        surfX = sA.belt[0] + u * (sA.roof[0] - sA.belt[0]) + t * (sB.roof[0] - sA.belt[0]);
      } else if (bH > 1e-4) {
        const w = THREE.MathUtils.clamp((yc - bY) / bH, 0, 1);
        surfX = bX + w * (sB.roof[0] - sB.belt[0]);
      } else {
        surfX = bX;
      }
      return [side * (surfX + latOff), yc, z];
    };

    return { bY, rY, samplePt };
  };

  // Master sorted Z knots: exact window/pillar boundaries + every intermediate chassis loft slice
  const rawKnots: number[] = [zFront, zGlassFront, zBPillar0, zBPillar1, zGlassRear, zRear];
  for (let i = 0; i < sections.length; i++) {
    const sz = sections[i].z;
    if (sz > zFront + 1e-4 && sz < zRear - 1e-4) {
      rawKnots.push(sz);
    }
  }
  rawKnots.sort((a, b) => a - b);

  const baseKnots: number[] = [];
  for (let i = 0; i < rawKnots.length; i++) {
    if (baseKnots.length === 0 || rawKnots[i] - baseKnots[baseKnots.length - 1] > 1e-4) {
      baseKnots.push(rawKnots[i]);
    }
  }

  // Subdivide longer spans (<= 0.12m) so curved/twisted greenhouse bays hug the exact 2-triangle chassis face
  const zKnots: number[] = [baseKnots[0]];
  for (let i = 0; i < baseKnots.length - 1; i++) {
    const za = baseKnots[i];
    const zb = baseKnots[i + 1];
    const steps = Math.max(1, Math.ceil((zb - za) / 0.12));
    for (let s = 1; s <= steps; s++) {
      zKnots.push(za + ((zb - za) * s) / steps);
    }
  }

  // Evaluate 6 vertically ordered grid points per Z column: [outerBot, glassBot, glassMid1, glassMid2, glassTop, outerTop]
  // Slope-compensated top header ensures firm, uniform perpendicular A/C-pillar thickness with zero thin-line look.
  const cols: Array<Array<[number, number, number]>> = [];
  for (let c = 0; c < zKnots.length; c++) {
    const z = zKnots[c];
    const { bY, rY, samplePt } = evalExactSurf(z);
    const zLo = Math.max(zFront, z - 0.02);
    const zHi = Math.min(zRear, z + 0.02);
    const rYSlope = Math.abs(evalExactSurf(zHi).rY - evalExactSurf(zLo).rY) / Math.max(0.01, zHi - zLo);
    const slopeFactor = Math.min(1.85, Math.sqrt(1 + rYSlope * rYSlope));
    const h = Math.max(1e-4, rY - bY);
    const ob = Math.min(outerBotM, h * 0.10);
    const ot = Math.min(outerTopM, h * 0.10);
    const y0 = bY + ob;
    const y5 = rY - ot;
    const gb = Math.min(glassBotM, h * 0.36);
    const gt = Math.min(glassTopM * slopeFactor, h * 0.44);
    let y1 = Math.max(y0 + 0.0015, bY + gb);
    let y4 = Math.min(y5 - 0.0015, rY - gt);
    if (y4 <= y1 + 0.0015) {
      const ym = 0.5 * (y0 + y5);
      y1 = ym;
      y4 = ym;
    }
    const y2 = y1 + (y4 - y1) / 3;
    const y3 = y1 + ((y4 - y1) * 2) / 3;
    cols.push([
      samplePt(y0),
      samplePt(y1),
      samplePt(y2),
      samplePt(y3),
      samplePt(y4),
      samplePt(y5),
    ]);
  }

  interface IndexedCollector {
    pos: number[];
    uv: number[];
    idx: number[];
    vMap: Map<string, number>;
  }
  const makeCol = (): IndexedCollector => ({ pos: [], uv: [], idx: [], vMap: new Map() });
  const gasketCol = makeCol();
  const glassCol = makeCol();

  const zSpan = Math.max(1e-4, zRear - zFront);
  const getVert = (col: IndexedCollector, p: [number, number, number], u: number, v: number): number => {
    const key = `${Math.round(p[0] * 10000)}|${Math.round(p[1] * 10000)}|${Math.round(p[2] * 10000)}`;
    const existing = col.vMap.get(key);
    if (existing !== undefined) return existing;
    const id = col.pos.length / 3;
    col.vMap.set(key, id);
    col.pos.push(p[0], p[1], p[2]);
    col.uv.push(u, v);
    return id;
  };

  const pushBandQuad = (
    col: IndexedCollector,
    p00: [number, number, number],
    p01: [number, number, number],
    p11: [number, number, number],
    p10: [number, number, number],
    u0: number,
    u1: number,
    v0: number,
    v1: number
  ) => {
    const i00 = getVert(col, p00, u0, v0);
    const i01 = getVert(col, p01, u0, v1);
    const i11 = getVert(col, p11, u1, v1);
    const i10 = getVert(col, p10, u1, v0);
    if (side === 1) {
      if (i00 !== i01 && i01 !== i11 && i00 !== i11) col.idx.push(i00, i01, i11);
      if (i00 !== i11 && i11 !== i10 && i00 !== i10) col.idx.push(i00, i11, i10);
    } else {
      if (i00 !== i10 && i10 !== i11 && i00 !== i11) col.idx.push(i00, i10, i11);
      if (i00 !== i11 && i11 !== i01 && i00 !== i01) col.idx.push(i00, i11, i01);
    }
  };

  const rowVs = [0, 0.12, 0.37, 0.63, 0.88, 1] as const;
  for (let c = 0; c < zKnots.length - 1; c++) {
    const zMid = 0.5 * (zKnots[c] + zKnots[c + 1]);
    const isGlassZone =
      (zMid > zGlassFront && zMid < zBPillar0) || (zMid > zBPillar1 && zMid < zGlassRear);
    const u0 = (zKnots[c] - zFront) / zSpan;
    const u1 = (zKnots[c + 1] - zFront) / zSpan;

    for (let r = 0; r < 5; r++) {
      const targetCol = isGlassZone && r >= 1 && r <= 3 ? glassCol : gasketCol;
      pushBandQuad(
        targetCol,
        cols[c][r],
        cols[c][r + 1],
        cols[c + 1][r + 1],
        cols[c + 1][r],
        u0,
        u1,
        rowVs[r],
        rowVs[r + 1]
      );
    }
  }

  const finishCol = (col: IndexedCollector): THREE.BufferGeometry | null => {
    if (col.idx.length < 3) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(col.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(col.uv, 2));
    g.setIndex(col.idx);
    g.computeVertexNormals();
    return g;
  };

  const gasketGeo = finishCol(gasketCol);
  if (gasketGeo) entries.push({ geometry: gasketGeo, material: gasketMat });
  const glassGeo = finishCol(glassCol);
  if (glassGeo) entries.push({ geometry: glassGeo, material: glassMat });
}

// ==================== 3. VULCAN V6 (VERDE BRITÂNICO CLÁSSICO — JAGUAR XJ220 1992) ====================

// Exact 11-slice Jaguar XJ220 (1992) lofted cross-sections (-Z = front, +Z = rear -> prompt Z × -1, length 4.305m, flat roof y = 1.03m world):
// Low oval aerodynamic nose (z = -2.20), dead-flat level roof (yLocal = 0.962 -> 1.030m world across z_code = -0.35..+0.40, ZERO peak/bubble),
// smooth continuous fastback ramp into mid-engine bay, proportional haunches (0.975m), and clean longtail decklid (z = +2.105).
const VULCAN_LOFT_SECTIONS: readonly LoftedChassisSection[] = [
  { z: -2.20, bottom: [0.58, 0.115], flare: [0.72, 0.23], belt: [0.66, 0.30], roof: [0.66, 0.30], endTaper: { startX: 0.28, spanX: 0.44, dz: 0.14 } }, // 0: Lowered sleek oval nose (+2.20, -0.04m)
  { z: -1.92, bottom: [0.74, 0.12], flare: [0.85, 0.32], belt: [0.80, 0.44], roof: [0.80, 0.44] }, // 1: Lowered fluid headlight ramp (+1.92, -0.04m)
  { z: -1.50, bottom: [0.82, 0.135], flare: [0.91, 0.425], belt: [0.86, 0.614], roof: [0.86, 0.614] }, // 2: Over front wheel (+1.50, clears 0.610 arch apex)
  { z: -1.04, bottom: [0.83, 0.14], flare: [0.90, 0.43], belt: [0.86, 0.63], roof: [0.86, 0.63] }, // 3: Cab-forward windshield base (+1.04)
  { z: -0.35, bottom: [0.83, 0.14], flare: [0.90, 0.43], belt: [0.86, 0.64], roof: [0.58, 0.962] }, // 4: Flat roof front header (1.030m world, +0.35)
  { z:  0.025, bottom: [0.84, 0.14], flare: [0.90, 0.44], belt: [0.86, 0.65], roof: [0.58, 0.962] }, // 5: Level flat roof center (1.030m world)
  { z:  0.40, bottom: [0.84, 0.14], flare: [0.90, 0.45], belt: [0.86, 0.675], roof: [0.58, 0.962] }, // 6: Flat roof rear header (1.030m world, -0.40)
  { z:  1.04, bottom: [0.86, 0.14], flare: [0.94, 0.47], belt: [0.89, 0.72], roof: [0.72, 0.78] }, // 7: Smooth continuous fastback ramp to V6 bay (-1.04)
  { z:  1.56, bottom: [0.87, 0.15], flare: [0.975, 0.48], belt: [0.91, 0.73], roof: [0.76, 0.75] }, // 8: Over rear wheel (-1.56)
  { z:  1.96, bottom: [0.83, 0.18], flare: [0.90, 0.47], belt: [0.84, 0.72], roof: [0.77, 0.73] }, // 9: Longtail haunch (-1.96)
  { z:  2.105, bottom: [0.76, 0.22], flare: [0.84, 0.46], belt: [0.79, 0.71], roof: [0.75, 0.72], endTaper: { startX: 0.52, spanX: 0.32, dz: -0.06 } }, // 10: Rear tail edge (-2.105)
];

// Cached VULCAN V6 (XJ220) Procedural CanvasTextures
let cachedVulcanPlateTex: THREE.CanvasTexture | null = null;
let cachedVulcanSunstripTex: THREE.CanvasTexture | null = null;
const cachedVulcanSillTex: Partial<Record<-1 | 1, THREE.CanvasTexture>> = {};

function getVulcanPlateTexture(): THREE.CanvasTexture {
  if (cachedVulcanPlateTex) return cachedVulcanPlateTex;
  const w = 256;
  const h = 96;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0d5c3e';
    ctx.fillRect(0, 0, 28, h);
    ctx.fillStyle = '#d4af37';
    ctx.beginPath();
    ctx.arc(14, h * 0.38, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 46px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('VLC-92', w * 0.555, h * 0.54);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedVulcanPlateTex = tex;
  return tex;
}

function getVulcanSunstripTexture(): THREE.CanvasTexture {
  if (cachedVulcanSunstripTex) return cachedVulcanSunstripTex;
  const w = 1024;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d4af37';
    ctx.fillRect(0, h - 8, w, 8);
    ctx.fillStyle = '#d4af37';
    ctx.font = 'italic 900 72px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('VULCAN V6', w * 0.5, h * 0.45);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedVulcanSunstripTex = tex;
  return tex;
}

function getVulcanSillStripeTexture(side: -1 | 1): THREE.CanvasTexture {
  const existing = cachedVulcanSillTex[side];
  if (existing) return existing;
  const w = 1024;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    // Thin Champagne Gold sill fillet (#d4af37, 0.018m height centered around y = 0.21 inside 0.058m band)
    ctx.fillStyle = '#d4af37';
    ctx.fillRect(0, Math.round(h * 0.62), w, Math.round(h * 0.31));
    ctx.fillStyle = '#0b0f17';
    ctx.fillRect(0, Math.round(h * 0.57), w, Math.round(h * 0.05));

    // Crisp #f8fafc "VULCAN V6" lettering on lower sill
    ctx.save();
    ctx.translate(w * 0.5, h * 0.30);
    ctx.font = 'italic 900 44px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#042417';
    ctx.strokeText('VULCAN V6', 0, 0);
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('VULCAN V6', 0, 0);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedVulcanSillTex[side] = tex;
  return tex;
}

function evalVulcanEndTaperZ(s: LoftedChassisSection, x: number): number {
  if (!s.endTaper) return s.z;
  const ax = Math.abs(x);
  if (ax <= s.endTaper.startX) return s.z;
  const u = (ax - s.endTaper.startX) / Math.max(1e-4, s.endTaper.spanX);
  return s.z + s.endTaper.dz * u * u;
}

function evalVulcanTopY(z: number, x = 0): number {
  if (z <= VULCAN_LOFT_SECTIONS[0].z) return VULCAN_LOFT_SECTIONS[0].roof[1];
  const last = VULCAN_LOFT_SECTIONS[VULCAN_LOFT_SECTIONS.length - 1];
  if (z >= last.z) return last.roof[1];
  for (let i = 0; i < VULCAN_LOFT_SECTIONS.length - 1; i++) {
    const a = VULCAN_LOFT_SECTIONS[i];
    const b = VULCAN_LOFT_SECTIONS[i + 1];
    if (z >= a.z - 1e-4 && z <= b.z + 1e-4) {
      const t = THREE.MathUtils.clamp((z - a.z) / Math.max(1e-5, b.z - a.z), 0, 1);
      const baseY = a.roof[1] + (b.roof[1] - a.roof[1]) * t;
      const crownY = (a.crownY ?? 0) + ((b.crownY ?? 0) - (a.crownY ?? 0)) * t;
      if (crownY === 0) return baseY;
      const halfX = Math.max(1e-4, a.roof[0] + (b.roof[0] - a.roof[0]) * t);
      const u = THREE.MathUtils.clamp(x / halfX, -1, 1);
      return baseY + crownY * (1 - u * u);
    }
  }
  return 0.72;
}

function evalVulcanFlankX(z: number, y: number): number {
  let idx = 0;
  for (let i = 0; i < VULCAN_LOFT_SECTIONS.length - 1; i++) {
    if (z >= VULCAN_LOFT_SECTIONS[i].z - 1e-4 && z <= VULCAN_LOFT_SECTIONS[i + 1].z + 1e-4) {
      idx = i;
      break;
    }
  }
  const sA = VULCAN_LOFT_SECTIONS[idx];
  const sB = VULCAN_LOFT_SECTIONS[idx + 1];
  const tz = THREE.MathUtils.clamp((z - sA.z) / Math.max(1e-5, sB.z - sA.z), 0, 1);
  const botX = sA.bottom[0] + (sB.bottom[0] - sA.bottom[0]) * tz;
  const botY = sA.bottom[1] + (sB.bottom[1] - sA.bottom[1]) * tz;
  const flrX = sA.flare[0] + (sB.flare[0] - sA.flare[0]) * tz;
  const flrY = sA.flare[1] + (sB.flare[1] - sA.flare[1]) * tz;
  const bltX = sA.belt[0] + (sB.belt[0] - sA.belt[0]) * tz;
  const bltY = sA.belt[1] + (sB.belt[1] - sA.belt[1]) * tz;

  if (y <= flrY) {
    const ty = THREE.MathUtils.clamp((y - botY) / Math.max(1e-5, flrY - botY), 0, 1);
    return botX + (flrX - botX) * ty;
  }
  const ty = THREE.MathUtils.clamp((y - flrY) / Math.max(1e-5, bltY - flrY), 0, 1);
  return flrX + (bltX - flrX) * ty;
}

function buildVulcanSideBandGeo(
  side: -1 | 1,
  zKnots: readonly number[],
  yMin: number,
  yMax: number,
  normalOffset: number
): THREE.BufferGeometry {
  const zMin = zKnots[0];
  const zMax = zKnots[zKnots.length - 1];
  const uOfZ = (z: number) => (side === -1 ? (z - zMin) / (zMax - zMin) : (zMax - z) / (zMax - zMin));

  const positions: number[] = [];
  const uvs: number[] = [];
  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _c = new THREE.Vector3();
  const _e1 = new THREE.Vector3();
  const _e2 = new THREE.Vector3();
  const _n = new THREE.Vector3();

  const pushTri = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    uv0: [number, number],
    uv1: [number, number],
    uv2: [number, number]
  ) => {
    _a.set(p0[0], p0[1], p0[2]);
    _b.set(p1[0], p1[1], p1[2]);
    _c.set(p2[0], p2[1], p2[2]);
    _e1.subVectors(_b, _a);
    _e2.subVectors(_c, _a);
    _n.crossVectors(_e1, _e2);
    if (_n.lengthSq() < 1e-11) return;
    _n.normalize();
    positions.push(
      _a.x + _n.x * normalOffset, _a.y + _n.y * normalOffset, _a.z + _n.z * normalOffset,
      _b.x + _n.x * normalOffset, _b.y + _n.y * normalOffset, _b.z + _n.z * normalOffset,
      _c.x + _n.x * normalOffset, _c.y + _n.y * normalOffset, _c.z + _n.z * normalOffset
    );
    uvs.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1]);
  };

  for (let i = 0; i < zKnots.length - 1; i++) {
    const z0 = zKnots[i];
    const z1 = zKnots[i + 1];
    const u0 = uOfZ(z0);
    const u1 = uOfZ(z1);

    const p00: [number, number, number] = [side * evalVulcanFlankX(z0, yMin), yMin, z0];
    const p01: [number, number, number] = [side * evalVulcanFlankX(z0, yMax), yMax, z0];
    const p11: [number, number, number] = [side * evalVulcanFlankX(z1, yMax), yMax, z1];
    const p10: [number, number, number] = [side * evalVulcanFlankX(z1, yMin), yMin, z1];

    if (side === 1) {
      pushTri(p00, p01, p11, [u0, 0], [u0, 1], [u1, 1]);
      pushTri(p00, p11, p10, [u0, 0], [u1, 1], [u1, 0]);
    } else {
      pushTri(p00, p10, p11, [u0, 0], [u1, 0], [u1, 1]);
      pushTri(p00, p11, p01, [u0, 0], [u1, 1], [u0, 1]);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a surface-conformed thin solid slab hugging VULCAN_LOFT_SECTIONS's sloped hood/roof curve
 * so flush covered headlights and the panoramic teardrop roof glass NEVER float or clip.
 */
function buildVulcanConformedTopSlab(
  x0: number,
  x1: number,
  zKnots: readonly number[],
  liftBase: number,
  thickness: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];

  const pushQuad = (
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    d: readonly [number, number, number]
  ) => {
    positions.push(
      a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2],
      a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]
    );
    uvs.push(0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0);
  };

  const xCols = x0 < -0.05 && x1 > 0.05 ? [x0, 0, x1] : [x0, x1];
  const botGrid: [number, number, number][][] = [];
  const topGrid: [number, number, number][][] = [];

  for (let i = 0; i < zKnots.length; i++) {
    const z = zKnots[i];
    const bRow: [number, number, number][] = [];
    const tRow: [number, number, number][] = [];
    for (let c = 0; c < xCols.length; c++) {
      const cx = xCols[c];
      const y0 = evalVulcanTopY(z, cx) + liftBase;
      const y1 = y0 + thickness;
      bRow.push([cx, y0, z]);
      tRow.push([cx, y1, z]);
    }
    botGrid.push(bRow);
    topGrid.push(tRow);
  }

  const lastCol = xCols.length - 1;
  for (let i = 0; i < zKnots.length - 1; i++) {
    for (let c = 0; c < lastCol; c++) {
      pushQuad(topGrid[i][c], topGrid[i + 1][c], topGrid[i + 1][c + 1], topGrid[i][c + 1]);
    }
    pushQuad(botGrid[i][0], botGrid[i + 1][0], topGrid[i + 1][0], topGrid[i][0]);
    pushQuad(botGrid[i][lastCol], topGrid[i][lastCol], topGrid[i + 1][lastCol], botGrid[i + 1][lastCol]);
  }
  for (let c = 0; c < lastCol; c++) {
    pushQuad(botGrid[0][c], topGrid[0][c], topGrid[0][c + 1], botGrid[0][c + 1]);
    const last = zKnots.length - 1;
    pushQuad(botGrid[last][c], botGrid[last][c + 1], topGrid[last][c + 1], topGrid[last][c]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function buildVulcanV6(
  res: BuildResources,
  bodyGroup: THREE.Group,
  wheelsGroup: THREE.Group,
  frontSteerPivots: THREE.Group[],
  wheelSpinPivots: THREE.Group[],
  _taillightMats: THREE.MeshBasicMaterial[],
  taillightEmissiveMats: THREE.MeshStandardMaterial[]
): BuiltCarSubResult {
  // Luminous British Racing Green (#147a52, roughness 0.18, metalness 0.34, clearcoat 0.94, clearcoatRoughness 0.08, emissive #0a3d29 @ 0.22)
  const pal = createCarMaterialPalette(res, 'vulcan', {
    solidColor: 0x147a52,
    roughness: 0.18,
    metalness: 0.34,
    clearcoat: 0.94,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.02,
    headlightColor: 0xe0f2fe,
  });
  pal.solidPaintMat.emissive.setHex(0x0a3d29);
  pal.solidPaintMat.emissiveIntensity = 0.22;
  pal.solidPaintMat.flatShading = false;

  // Staggered Jaguar XJ220 wheelbase (2.70m: front z = -1.34, rear z = +1.36) & flush contained wheels:
  // Front: r = 0.335, w = 0.26, x = ±0.76 | Rear: r = 0.350, w = 0.32, x = ±0.80
  const chassisLiftY = 0.068;
  const fAxleZ = -1.34;
  const rAxleZ = 1.36;
  const frontRadius = 0.335;
  const rearRadius = 0.350;
  const frontWidth = 0.26;
  const rearWidth = 0.32;
  const frontWheelYLocal = frontRadius - chassisLiftY; // 0.267 local -> 0.335 world (apex 0.610 < belt 0.620)
  const rearWheelYLocal = rearRadius - chassisLiftY; // 0.282 local -> 0.350 world (apex 0.641 < belt 0.728)
  const frontArchR = 0.343;
  const rearArchR = 0.359;
  const frontHalfTrack = 0.76; // 0.76 + 0.13 = 0.89 flush inside 0.91 arch
  const rearHalfTrack = 0.80; // 0.80 + 0.16 = 0.96 flush inside 0.975 arch

  const pitchGroup = new THREE.Group();
  pitchGroup.position.y = chassisLiftY;
  bodyGroup.add(pitchGroup);
  const entries: StaticMeshEntry[] = [];

  const xjWheelWellMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x06080e,
      roughness: 0.95,
      metalness: 0.02,
      envMapIntensity: 0.05,
      fog: false,
    })
  );

  // 1. Smooth-shaded indexed 11-Slice Cab-Forward + Longtail Jaguar XJ220 Lofted Chassis
  //    Shared vertices + computeVertexNormals() (ZERO toNonIndexed faceting) + open mid-engine bay + staggered wheel arches
  const loft = buildLoftedChassis(VULCAN_LOFT_SECTIONS, {
    axlesZ: [fAxleZ, rAxleZ],
    wheelY: frontWheelYLocal,
    archRadius: frontArchR,
    axleWheelYs: [frontWheelYLocal, rearWheelYLocal],
    axleArchRadii: [frontArchR, rearArchR],
    segments: 16,
    archBevel: 0.005,
    returnFlangeDx: 0.072,
    tubInnerX: 0.42,
    boxFlareX: 0.905,
    axleBoxFlareXs: [0.915, 0.980],
    cornerBevel: 0,
    faceted: false,
    smoothShell: true,
    rearHatchAperture: {
      z0: 0.40,
      z1: 1.56,
      insetU: 0.20,
      insetV: 0.04,
    },
  });
  // Mount main body shell directly as an indexed BufferGeometry (preserving shared vertices & smooth normals)
  const smoothBodyMesh = new THREE.Mesh(trackGeo(res, loft.bodyGeo), pal.solidPaintMat);
  pitchGroup.add(smoothBodyMesh);
  entries.push({ geometry: loft.wheelWellGeo, material: xjWheelWellMat });

  // Dedicated Jaguar XJ220 PBR materials
  const xjMouthVoidMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x06080e,
      roughness: 0.94,
      metalness: 0.04,
      envMapIntensity: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      fog: false,
    })
  );
  const xjRearPanelMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x07090e,
      roughness: 0.92,
      metalness: 0.06,
      envMapIntensity: 0.08,
      fog: false,
    })
  );
  const xjLouvreGrilleMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x090c12,
      roughness: 0.86,
      metalness: 0.14,
      envMapIntensity: 0.18,
      fog: false,
    })
  );
  const xjBlackPillarMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x0b0f17,
      roughness: 0.25,
      metalness: 0.18,
      envMapIntensity: 0.45,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      fog: false,
    })
  );
  const xjSideGasketMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x0b0f17,
      roughness: 0.25,
      metalness: 0.18,
      envMapIntensity: 0.45,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      fog: false,
    })
  );
  const xjDiffuserMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x0b0f17,
      roughness: 0.78,
      metalness: 0.12,
      envMapIntensity: 0.18,
      fog: false,
    })
  );
  const xjTrimDarkMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.58,
      metalness: 0.20,
      envMapIntensity: 0.28,
      fog: false,
    })
  );
  const xjRearSlatMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.44,
      metalness: 0.28,
      envMapIntensity: 0.34,
      fog: false,
    })
  );
  const xjVentVaneMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.56,
      metalness: 0.28,
      envMapIntensity: 0.34,
      fog: false,
    })
  );
  const xjSilverTrimMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.20,
      metalness: 0.88,
      envMapIntensity: 0.92,
      fog: false,
    })
  );
  const xjChromeMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.14,
      metalness: 0.94,
      envMapIntensity: 0.98,
      fog: false,
    })
  );
  const xjEnginePlenumMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.24,
      metalness: 0.85,
      envMapIntensity: 0.90,
      fog: false,
    })
  );
  const xjValveRedMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.28,
      metalness: 0.28,
      envMapIntensity: 0.54,
      fog: false,
    })
  );
  const xjExhaustBoreMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x05070a,
      roughness: 0.96,
      metalness: 0.02,
      envMapIntensity: 0.03,
      fog: false,
    })
  );
  const xjHeadlightCoreMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0xe0f2fe,
      emissiveIntensity: 0.92,
      roughness: 0.10,
      metalness: 0.08,
      envMapIntensity: 0.80,
      fog: false,
    })
  );
  const xjHeadlightLensMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      roughness: 0.05,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      envMapIntensity: 1.0,
      fog: false,
    })
  );
  const xjFrontAmberMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.80,
      roughness: 0.16,
      metalness: 0.08,
      envMapIntensity: 0.56,
      fog: false,
    })
  );
  const xjRearRedMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.35,
      roughness: 0.14,
      metalness: 0.08,
      envMapIntensity: 0.62,
      fog: false,
    })
  );
  const xjRearAmberMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.05,
      roughness: 0.14,
      metalness: 0.08,
      envMapIntensity: 0.58,
      fog: false,
    })
  );
  taillightEmissiveMats.push(pal.taillightEmitMat, xjRearRedMat);

  const xjCanopyGlassMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0x0c1420,
      roughness: 0.10,
      metalness: 0.24,
      clearcoat: 0.90,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      fog: false,
    })
  );
  const xjEngineGlassMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      roughness: 0.08,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      envMapIntensity: 1.0,
      fog: false,
    })
  );
  const mkVulcanDecalMat = (map: THREE.CanvasTexture, offset = -2) =>
    trackMat(
      res,
      new THREE.MeshPhysicalMaterial({
        map,
        transparent: true,
        alphaTest: 0.04,
        depthWrite: false,
        roughness: 0.20,
        metalness: 0.12,
        clearcoat: 0.85,
        clearcoatRoughness: 0.10,
        envMapIntensity: 0.72,
        polygonOffset: true,
        polygonOffsetFactor: offset,
        polygonOffsetUnits: offset,
        fog: false,
      })
    );

  // 2. Flush Aerodynamic Front Nose (Zero Clipping) + Panoramic Canopy + Single Monoblade Wiper
  // (a) Oval Front Mouth (#06080e: 0.86 × 0.10 × 0.05 at x = 0, y = 0.22, z = -2.18) + thin silver #cbd5e1 surround
  const buildOvalExtrude = (w: number, h: number, depth: number, holeScale = 0): THREE.BufferGeometry => {
    const rx = w * 0.5;
    const ry = h * 0.5;
    const shape = new THREE.Shape();
    shape.absellipse(0, 0, rx, ry, 0, Math.PI * 2, false, 0);
    if (holeScale > 0) {
      const hole = new THREE.Path();
      hole.absellipse(0, 0, rx * holeScale, ry * holeScale, 0, Math.PI * 2, true, 0);
      shape.holes.push(hole);
    }
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness: 0.003,
      bevelSize: 0.003,
      bevelSegments: 1,
      curveSegments: 24,
    });
    geo.translate(0, 0, -depth * 0.5);
    return geo;
  };

  const frontMouth = buildOvalExtrude(0.86, 0.092, 0.05);
  frontMouth.translate(0, 0.185, -2.185);
  entries.push({ geometry: frontMouth, material: xjMouthVoidMat });

  const mouthSilverRim = buildOvalExtrude(0.89, 0.114, 0.022, 0.93);
  mouthSilverRim.translate(0, 0.185, -2.203);
  entries.push({ geometry: mouthSilverRim, material: xjSilverTrimMat });

  const mouthCenterBar = createBeveledBox(0.82, 0.010, 0.016, 0.002, 1);
  mouthCenterBar.translate(0, 0.185, -2.202);
  entries.push({ geometry: mouthCenterBar, material: xjTrimDarkMat });

  // Front Aero Lip (#0f172a: width 1.26, height 0.024, depth 0.10 at x = 0, y = 0.118, z = -2.15)
  const frontLip = createBeveledBox(1.26, 0.024, 0.10, 0.005, 2);
  frontLip.translate(0, 0.118, -2.15);
  entries.push({ geometry: frontLip, material: xjTrimDarkMat });

  // Metallic Oval Nose Emblem (0.085 × 0.048 × 0.008, #e2e8f0 rim + #dc2626 core at x = 0, z = -2.09, flush on lowered nose ramp)
  const emblemZ = -2.09;
  const emblemY = evalVulcanTopY(emblemZ) + 0.005;
  const emblemRim = new THREE.CylinderGeometry(0.0425, 0.044, 0.008, 22);
  emblemRim.scale(1.0, 1.0, 0.048 / 0.085);
  emblemRim.rotateX(-0.46);
  emblemRim.translate(0, emblemY, emblemZ);
  entries.push({ geometry: emblemRim, material: xjChromeMat });

  const emblemCore = new THREE.CylinderGeometry(0.034, 0.034, 0.009, 20);
  emblemCore.scale(1.0, 1.0, 0.048 / 0.085);
  emblemCore.rotateX(-0.46);
  emblemCore.translate(0, emblemY + 0.0012, emblemZ - 0.0008);
  entries.push({ geometry: emblemCore, material: xjValveRedMat });

  const xjBloom: OpticalBloomSpriteSpec[] = [];
  const hlZKnots = [-1.96, -1.90, -1.84, -1.78, -1.72] as const;

  for (const side of [-1, 1] as const) {
    // (b) Widened Flush Surface-Conformed XJ220 Covered Headlights (width = 0.34, 100% flush with lowered sleek nose ramp):
    //     x = ±0.51 (span ±[0.34..0.68]), z_code = -1.84 (z ∈ [-1.96, -1.72])
    const hlX0 = side === -1 ? -0.68 : 0.34;
    const hlX1 = side === -1 ? -0.34 : 0.68;

    // Ultra-thin dark recessed reflector floor hugging the curve
    entries.push({
      geometry: buildVulcanConformedTopSlab(hlX0 + 0.008, hlX1 - 0.008, hlZKnots, 0.0020, 0.005),
      material: xjMouthVoidMat,
    });

    // Chamfered 0.008m #0f172a perimeter bezel (front, rear, inner, outer)
    entries.push({
      geometry: buildVulcanConformedTopSlab(hlX0, hlX1, [-1.96, -1.952], 0.0018, 0.012),
      material: xjTrimDarkMat,
    });
    entries.push({
      geometry: buildVulcanConformedTopSlab(hlX0, hlX1, [-1.728, -1.72], 0.0018, 0.012),
      material: xjTrimDarkMat,
    });
    entries.push({
      geometry: buildVulcanConformedTopSlab(hlX0, hlX0 + 0.008, hlZKnots, 0.0018, 0.012),
      material: xjTrimDarkMat,
    });
    entries.push({
      geometry: buildVulcanConformedTopSlab(hlX1 - 0.008, hlX1, hlZKnots, 0.0018, 0.012),
      material: xjTrimDarkMat,
    });

    // 2 wider internal #e0f2fe emissive projectors (emissiveIntensity: 0.92)
    const blockOffsets = [-0.074, 0.074] as const;
    for (const bxOff of blockOffsets) {
      const bxC = side * 0.51 + bxOff;
      entries.push({
        geometry: buildVulcanConformedTopSlab(
          bxC - 0.056,
          bxC + 0.056,
          [-1.91, -1.84, -1.77],
          0.0040,
          0.008
        ),
        material: xjHeadlightCoreMat,
      });
    }

    // Flush transparent acrylic cover (opacity 0.28, clearcoat 1.0)
    entries.push({
      geometry: buildVulcanConformedTopSlab(hlX0 + 0.003, hlX1 - 0.003, hlZKnots, 0.0112, 0.0035),
      material: xjHeadlightLensMat,
    });

    xjBloom.push({
      x: side * 0.51,
      y: evalVulcanTopY(-1.84) + 0.032,
      z: -1.85,
      scaleX: 0.42,
      scaleY: 0.19,
      color: 0xe0f2fe,
      opacity: 0.40,
    });

    // (c) Front Amber Turn Signals aligned strictly to lowered nose quadratic taper:
    //     x = ±0.54, y = 0.195, z = -2.152, rotation.y = -side * 0.22 rad (0.15 × 0.036 × 0.018)
    const sigFrame = createBeveledBox(0.162, 0.044, 0.020, 0.003, 1);
    sigFrame.rotateY(-side * 0.22);
    sigFrame.translate(side * 0.54, 0.195, -2.148);
    entries.push({ geometry: sigFrame, material: xjTrimDarkMat });

    const sigLens = createBeveledBox(0.15, 0.036, 0.018, 0.003, 1);
    sigLens.rotateY(-side * 0.22);
    sigLens.translate(side * 0.54, 0.195, -2.154);
    entries.push({ geometry: sigLens, material: xjFrontAmberMat });

    // (c2) 2 Flush Recessed Hood Air Vents (x = ±0.24, z_prompt = +1.42 -> z_code = -1.42, width = 0.16, height = 0.014, depth = 0.30):
    //      Integrated body-paint #0d5c3e chamfered bezel, deep #06080e cavity & discrete internal #1e293b extractor vane
    addConformedFlushHoodVent(entries, {
      centerX: side * 0.24,
      zStart: -1.57,
      zEnd: -1.27,
      width: 0.16,
      height: 0.014,
      evalTopY: evalVulcanTopY,
      baseLift: 0.0002,
      rimWidthX: 0.012,
      rimDepthF: 0.022,
      rimDepthR: 0.016,
      vaneCount: 1,
      paintMat: pal.solidPaintMat,
      voidMat: xjMouthVoidMat,
      vaneMat: xjVentVaneMat,
      zSteps: 8,
    });

    // (d) Flank-Conformed 3D Side Air Intakes (hugging evalVulcanFlankX with 0.014m bezel, #06080e cavity & fitted #0d5c3e strakes)
    {
      const cy = 0.44;
      const cz = 0.58;
      const mouthH = 0.194;
      const depth = 0.72;
      const zFront = cz - depth * 0.5;
      const zRear = cz + depth * 0.5;
      const zFade = zRear + 0.048;
      const wallT = 0.013;
      const maxProt = 0.011;
      const innerEmbed = 0.012;
      const yInBot = cy - mouthH * 0.5;
      const yInTop = cy + mouthH * 0.5;
      const yOutBot = yInBot - wallT;
      const yOutTop = yInTop + wallT;
      const segs = 8;
      const flipSide = side === -1;

      const trimPos: number[] = [];
      const trimUv: number[] = [];
      const voidPos: number[] = [];
      const voidUv: number[] = [];
      const strakePos: number[] = [];
      const strakeUv: number[] = [];

      const pushT = (pos: number[], uv: number[], a: [number, number, number], b: [number, number, number], c: [number, number, number], flip: boolean) => {
        if (!flip) pos.push(...a, ...b, ...c);
        else pos.push(...a, ...c, ...b);
        uv.push(0, 0, 0, 1, 1, 1);
      };
      const pushQ = (pos: number[], uv: number[], a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number], flip: boolean) => {
        pushT(pos, uv, a, b, c, flip);
        pushT(pos, uv, a, c, d, flip);
      };
      const mkG = (pos: number[], uv: number[]): THREE.BufferGeometry => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.computeVertexNormals();
        return g;
      };
      const protAt = (t: number) => 0.002 + (maxProt - 0.002) * Math.pow(THREE.MathUtils.clamp(t, 0, 1), 0.85);

      const addBezelLip = (yLo: number, yHi: number) => {
        for (let i = 0; i < segs; i++) {
          const t0 = i / segs;
          const t1 = (i + 1) / segs;
          const za = THREE.MathUtils.lerp(zFront, zRear, t0);
          const zb = THREE.MathUtils.lerp(zFront, zRear, t1);
          const pa = protAt(t0);
          const pb = protAt(t1);
          const xInAL = side * (evalVulcanFlankX(za, yLo) - innerEmbed);
          const xInAH = side * (evalVulcanFlankX(za, yHi) - innerEmbed);
          const xOutAL = side * (evalVulcanFlankX(za, yLo) + pa);
          const xOutAH = side * (evalVulcanFlankX(za, yHi) + pa);
          const xInBL = side * (evalVulcanFlankX(zb, yLo) - innerEmbed);
          const xInBH = side * (evalVulcanFlankX(zb, yHi) - innerEmbed);
          const xOutBL = side * (evalVulcanFlankX(zb, yLo) + pb);
          const xOutBH = side * (evalVulcanFlankX(zb, yHi) + pb);

          pushQ(trimPos, trimUv, [xOutAL, yLo, za], [xOutAH, yHi, za], [xOutBH, yHi, zb], [xOutBL, yLo, zb], flipSide);
          pushQ(trimPos, trimUv, [xInAH, yHi, za], [xInBH, yHi, zb], [xOutBH, yHi, zb], [xOutAH, yHi, za], flipSide);
          pushQ(trimPos, trimUv, [xOutAL, yLo, za], [xOutBL, yLo, zb], [xInBL, yLo, zb], [xInAL, yLo, za], flipSide);
        }
        const xInFL = side * (evalVulcanFlankX(zFront, yLo) - innerEmbed);
        const xInFH = side * (evalVulcanFlankX(zFront, yHi) - innerEmbed);
        const xOutFL = side * (evalVulcanFlankX(zFront, yLo) + protAt(0));
        const xOutFH = side * (evalVulcanFlankX(zFront, yHi) + protAt(0));
        pushQ(trimPos, trimUv, [xOutFL, yLo, zFront], [xInFL, yLo, zFront], [xInFH, yHi, zFront], [xOutFH, yHi, zFront], flipSide);
      };
      addBezelLip(yInTop, yOutTop);
      addBezelLip(yOutBot, yInBot);

      const yKnots = [yOutBot, yInBot, cy, yInTop, yOutTop];
      for (let k = 0; k < yKnots.length - 1; k++) {
        const ya = yKnots[k];
        const yb = yKnots[k + 1];
        const xInRA = side * (evalVulcanFlankX(zRear, ya) - innerEmbed);
        const xInRB = side * (evalVulcanFlankX(zRear, yb) - innerEmbed);
        const xOutRA = side * (evalVulcanFlankX(zRear, ya) + maxProt);
        const xOutRB = side * (evalVulcanFlankX(zRear, yb) + maxProt);
        const xFadeA = side * (evalVulcanFlankX(zFade, ya) - 0.008);
        const xFadeB = side * (evalVulcanFlankX(zFade, yb) - 0.008);
        pushQ(trimPos, trimUv, [xOutRA, ya, zRear], [xOutRB, yb, zRear], [xFadeB, yb, zFade], [xFadeA, ya, zFade], flipSide);
        pushQ(trimPos, trimUv, [xInRA, ya, zRear], [xInRB, yb, zRear], [xOutRB, yb, zRear], [xOutRA, ya, zRear], flipSide);
      }

      const zVoidStart = zFront + 0.016;
      for (let i = 0; i < segs; i++) {
        const za = THREE.MathUtils.lerp(zVoidStart, zRear - 0.002, i / segs);
        const zb = THREE.MathUtils.lerp(zVoidStart, zRear - 0.002, (i + 1) / segs);
        const xAB = side * (evalVulcanFlankX(za, yInBot) + 0.002);
        const xAT = side * (evalVulcanFlankX(za, yInTop) + 0.002);
        const xBB = side * (evalVulcanFlankX(zb, yInBot) + 0.002);
        const xBT = side * (evalVulcanFlankX(zb, yInTop) + 0.002);
        pushQ(voidPos, voidUv, [xAB, yInBot, za], [xAT, yInTop, za], [xBT, yInTop, zb], [xBB, yInBot, zb], flipSide);
      }
      const xThInB = side * (evalVulcanFlankX(zRear - 0.003, yInBot) - 0.004);
      const xThInT = side * (evalVulcanFlankX(zRear - 0.003, yInTop) - 0.004);
      const xThOutB = side * (evalVulcanFlankX(zRear - 0.003, yInBot) + maxProt - 0.003);
      const xThOutT = side * (evalVulcanFlankX(zRear - 0.003, yInTop) + maxProt - 0.003);
      pushQ(voidPos, voidUv, [xThInB, yInBot, zRear - 0.003], [xThInT, yInTop, zRear - 0.003], [xThOutT, yInTop, zRear - 0.003], [xThOutB, yInBot, zRear - 0.003], flipSide);

      // 2 fitted horizontal British Racing Green (#0d5c3e) strakes anchored cleanly inside the cavity
      const strakeH = 0.009;
      for (const syOff of [-0.036, 0.036] as const) {
        const sy = cy + syOff;
        for (let i = 0; i < segs; i++) {
          const t0 = i / segs;
          const t1 = (i + 1) / segs;
          const za = THREE.MathUtils.lerp(zFront + 0.020, zRear + 0.002, t0);
          const zb = THREE.MathUtils.lerp(zFront + 0.020, zRear + 0.002, t1);
          const pa = Math.min(maxProt - 0.001, protAt(t0) * 0.88);
          const pb = Math.min(maxProt - 0.001, protAt(t1) * 0.88);
          const xInA = side * (evalVulcanFlankX(za, sy) - 0.006);
          const xOutA = side * (evalVulcanFlankX(za, sy) + pa);
          const xInB = side * (evalVulcanFlankX(zb, sy) - 0.006);
          const xOutB = side * (evalVulcanFlankX(zb, sy) + pb);
          pushQ(strakePos, strakeUv, [xOutA, sy - strakeH, za], [xOutA, sy + strakeH, za], [xOutB, sy + strakeH, zb], [xOutB, sy - strakeH, zb], flipSide);
          pushQ(strakePos, strakeUv, [xInA, sy + strakeH, za], [xInB, sy + strakeH, zb], [xOutB, sy + strakeH, zb], [xOutA, sy + strakeH, za], flipSide);
          pushQ(strakePos, strakeUv, [xOutA, sy - strakeH, za], [xOutB, sy - strakeH, zb], [xInB, sy - strakeH, zb], [xInA, sy - strakeH, za], flipSide);
        }
      }

      entries.push({ geometry: mkG(trimPos, trimUv), material: xjTrimDarkMat });
      entries.push({ geometry: mkG(voidPos, voidUv), material: xjMouthVoidMat });
      entries.push({ geometry: mkG(strakePos, strakeUv), material: pal.solidPaintMat });
    }

    // (e) Aerodynamic XJ220 Door Mirrors (#0d5c3e: 0.11 × 0.045 × 0.09 at x = ±0.88, y = 0.72, z_code = -0.60)
    const mirrorStalk = createBeveledBox(0.056, 0.018, 0.036, 0.003, 1);
    mirrorStalk.rotateZ(side * 0.44);
    mirrorStalk.translate(side * 0.842, 0.684, -0.60);
    entries.push({ geometry: mirrorStalk, material: xjBlackPillarMat });

    const mirrorBody = createBeveledBox(0.11, 0.045, 0.09, 0.014, 2);
    mirrorBody.rotateY(-side * 0.12);
    mirrorBody.translate(side * 0.88, 0.72, -0.60);
    entries.push({ geometry: mirrorBody, material: pal.solidPaintMat });

    const mirrorFace = createBeveledBox(0.088, 0.030, 0.006, 0.002, 1);
    mirrorFace.rotateY(-side * 0.12);
    mirrorFace.translate(side * 0.88, 0.72, -0.556);
    entries.push({ geometry: mirrorFace, material: xjSilverTrimMat });

    // (f) Thin Champagne Gold Lower Sill Fillet (#d4af37, h = 0.018 at y = 0.21) + crisp #f8fafc "VULCAN V6" (z = -1.06..+1.06)
    entries.push({
      geometry: buildVulcanSideBandGeo(
        side,
        [-1.06, -1.04, -0.35, 0.025, 0.40, 1.04, 1.06],
        0.196,
        0.254,
        0.0065
      ),
      material: mkVulcanDecalMat(getVulcanSillStripeTexture(side), -2),
    });
  }

  // (g) Continuous Teardrop Canopy: Structured #0b0f17 A/B/C Pillars, Flush Windshield + Top-14% Sunstrip,
  //     Flush Flat Panoramic Smoked Glass Roof (1.030m world) & Loft-Conformed Side Windows (±0.003m)
  const sCowl = VULCAN_LOFT_SECTIONS[3]; // z = -1.04
  const sWsTop = VULCAN_LOFT_SECTIONS[4]; // z = -0.35

  // Full black canopy backing frame (paints A-pillars cleanly in #0b0f17 right to outer edge)
  entries.push({
    geometry: buildBlackbirdTopGlassQuad(sCowl, sWsTop, 0.0, 0.0, 1.0, 0.003),
    material: xjBlackPillarMat,
  });
  // Flush swept cab-forward windshield glass
  entries.push({
    geometry: buildBlackbirdTopGlassQuad(sCowl, sWsTop, 0.055, 0.03, 0.97, 0.006),
    material: xjCanopyGlassMat,
  });
  // Top 14% Windshield Sunstrip (#0f172a + "VULCAN V6" in #d4af37)
  entries.push({
    geometry: buildShadowSunstripQuad(sCowl, sWsTop, 0.055, 0.834, 0.97, 0.0085),
    material: mkVulcanDecalMat(getVulcanSunstripTexture(), -3),
  });

  // Flush Flat Panoramic Smoked Roof Glass hugging level 1.03m roof + sealed #0b0f17 side rails
  entries.push({
    geometry: buildVulcanConformedTopSlab(-0.40, 0.40, [-0.34, -0.16, 0.025, 0.21, 0.39], 0.0005, 0.0035),
    material: xjCanopyGlassMat,
  });
  for (const side of [-1, 1] as const) {
    const rX0 = side === -1 ? -0.45 : 0.40;
    const rX1 = side === -1 ? -0.40 : 0.45;
    entries.push({
      geometry: buildVulcanConformedTopSlab(rX0, rX1, [-0.35, 0.025, 0.40], 0.0003, 0.0035),
      material: xjBlackPillarMat,
    });
  }

  // Loft-conformed continuous side windows & firm structural #0b0f17 (roughness 0.25) A/B/C pillars (uniform ±0.003m offset)
  for (const side of [-1, 1] as const) {
    addLoftConformedSideWindowAssembly(entries, {
      sections: VULCAN_LOFT_SECTIONS,
      side,
      zFront: -1.035,
      zGlassFront: -0.90,
      zBPillar0: 0.14,
      zBPillar1: 0.22,
      zGlassRear: 0.68,
      zRear: 0.80,
      lateralOffset: 0.003,
      outerBotM: 0.0,
      outerTopM: 0.0,
      glassBotM: 0.020,
      glassTopM: 0.024,
      gasketMat: xjSideGasketMat,
      glassMat: xjCanopyGlassMat,
    });
  }

  // Single Central Monoblade Windshield Wiper (#0f172a: 0.54 × 0.014 × 0.014 at x = 0.08, y = 0.674, z = -0.985, rotZ = 0.22)
  const wiperPivot = new THREE.CylinderGeometry(0.014, 0.018, 0.016, 10);
  wiperPivot.translate(-0.15, 0.642, -1.015);
  entries.push({ geometry: wiperPivot, material: xjTrimDarkMat });

  const wiperArm = createBeveledBox(0.54, 0.014, 0.014, 0.002, 1);
  wiperArm.rotateZ(0.22);
  wiperArm.rotateX(-0.48);
  wiperArm.translate(0.08, 0.684, -0.982);
  entries.push({ geometry: wiperArm, material: xjTrimDarkMat });

  // 3. Mid-Engine V6 Biturbo Bay, Side Cooling Louvers, Low Integrated XJ220 Wing & Anti-Z-Fighting Slatted Tail
  // (a) Recessed Matte-Black Engine Bay Tub (#06080e) beneath the open z = +0.40..+1.56 aperture
  const bayFloor = createBeveledBox(0.92, 0.03, 1.18, 0.003, 1);
  bayFloor.translate(0, 0.585, 1.04);
  entries.push({ geometry: bayFloor, material: xjMouthVoidMat });

  const bayBulkhead = createBeveledBox(0.90, 0.34, 0.04, 0.003, 1);
  bayBulkhead.translate(0, 0.74, 0.42);
  entries.push({ geometry: bayBulkhead, material: xjMouthVoidMat });

  const bayRearWall = createBeveledBox(0.92, 0.20, 0.04, 0.003, 1);
  bayRearWall.translate(0, 0.66, 1.62);
  entries.push({ geometry: bayRearWall, material: xjMouthVoidMat });

  for (const side of [-1, 1] as const) {
    const baySideWall = createBeveledBox(0.03, 0.22, 1.12, 0.002, 1);
    baySideWall.translate(side * 0.45, 0.675, 1.08);
    entries.push({ geometry: baySideWall, material: xjMouthVoidMat });
  }

  // (b) Internal V6 Biturbo Engine Block:
  //     Central silver intake plenum (#cbd5e1, 0.44 × 0.09 × 0.62, metalness 0.85 at x = 0, y = 0.68, z = +1.24)
  //     + 2 crimson valve covers (#dc2626, 0.12 × 0.065 × 0.56 at x = ±0.26)
  const v6Plenum = createBeveledBox(0.44, 0.09, 0.62, 0.012, 2);
  v6Plenum.translate(0, 0.68, 1.24);
  entries.push({ geometry: v6Plenum, material: xjEnginePlenumMat });

  // 6 machined intake plenum runner ribs + twin rear turbocharge snails
  for (let r = 0; r < 6; r++) {
    const rz = 0.99 + r * 0.098;
    const runner = createBeveledBox(0.41, 0.016, 0.032, 0.004, 1);
    runner.translate(0, 0.730, rz);
    entries.push({ geometry: runner, material: xjChromeMat });
  }
  for (const side of [-1, 1] as const) {
    const valveCover = createBeveledBox(0.12, 0.068, 0.56, 0.008, 2);
    valveCover.translate(side * 0.26, 0.682, 1.24);
    entries.push({ geometry: valveCover, material: xjValveRedMat });

    const turboHousing = new THREE.CylinderGeometry(0.048, 0.048, 0.064, 14);
    turboHousing.rotateZ(Math.PI * 0.5);
    turboHousing.translate(side * 0.23, 0.655, 1.54);
    entries.push({ geometry: turboHousing, material: xjEnginePlenumMat });
  }

  // (c) Transparent Rear Fastback Glass (s6 -> s7) with Flush Dark Perimeter Frame + Engine Bay Glass Cover
  const sRearWinTop = VULCAN_LOFT_SECTIONS[6]; // z = +0.50
  const sBayFront = VULCAN_LOFT_SECTIONS[7]; // z = +1.04
  entries.push({
    geometry: buildBlackbirdTopGlassQuad(sRearWinTop, sBayFront, 0.14, 0.01, 1.0, 0.002),
    material: xjBlackPillarMat,
  });
  entries.push({
    geometry: buildBlackbirdTopGlassQuad(sRearWinTop, sBayFront, 0.19, 0.03, 0.99, 0.0048),
    material: xjEngineGlassMat,
  });

  const engineGlass = createBeveledBox(0.88, 0.010, 0.92, 0.002, 1);
  engineGlass.rotateX(0.05);
  engineGlass.translate(0, 0.768, 1.24);
  entries.push({ geometry: engineGlass, material: xjEngineGlassMat });

  // Dark frame edging around engine cover glass + 2 side cooling louver grilles (#090c12: 0.18 × 0.015 × 0.72 at x = ±0.58, z = +1.26)
  for (const side of [-1, 1] as const) {
    const glassRail = createBeveledBox(0.020, 0.014, 0.94, 0.002, 1);
    glassRail.rotateX(0.05);
    glassRail.translate(side * 0.445, 0.768, 1.24);
    entries.push({ geometry: glassRail, material: xjBlackPillarMat });

    const coolingBase = createBeveledBox(0.18, 0.015, 0.72, 0.003, 1);
    coolingBase.rotateX(0.055);
    coolingBase.translate(side * 0.58, 0.768, 1.26);
    entries.push({ geometry: coolingBase, material: xjLouvreGrilleMat });

    for (let s = 0; s < 8; s++) {
      const sz = 0.96 + s * 0.085;
      const sy = evalVulcanTopY(sz) + 0.011;
      const slat = createBeveledBox(0.155, 0.008, 0.026, 0.0015, 1);
      slat.rotateX(-0.22);
      slat.translate(side * 0.58, sy, sz);
      entries.push({ geometry: slat, material: xjRearSlatMat });
    }
  }
  const glassRearFrame = createBeveledBox(0.90, 0.014, 0.022, 0.002, 1);
  glassRearFrame.translate(0, 0.746, 1.70);
  entries.push({ geometry: glassRearFrame, material: xjBlackPillarMat });

  // (d) Low Integrated XJ220 Rear Wing:
  //     Blade #0d5c3e (1.52 × 0.024 × 0.18, rotX = -0.04 rad at x = 0, y = 0.775, z_code = +2.04)
  //     + Integrated fender-tip supports (x = ±0.73, y = 0.74, z_code = +2.04, 0.042 × 0.068 × 0.20)
  const wingBlade = createAeroAirfoilGeometry(1.52, 0.024, 0.18);
  wingBlade.rotateX(-0.04);
  wingBlade.translate(0, 0.775, 2.04);
  entries.push({ geometry: wingBlade, material: pal.solidPaintMat });

  for (const side of [-1, 1] as const) {
    const wingSupport = createBeveledBox(0.042, 0.068, 0.20, 0.006, 2);
    wingSupport.translate(side * 0.73, 0.74, 2.04);
    entries.push({ geometry: wingSupport, material: pal.solidPaintMat });
  }

  // (e) Clean XJ220 Slatted Rear Grille + Hidden Taillights (Guaranteed Z-Clearance — ZERO Z-Fighting!):
  //     Rear tail cap sits at z_code = +2.105 -> dark panel sits proud at +2.115,
  //     wide #ef4444 taillights & outer amber signals sit cleanly at z = +2.132,
  //     5 thin #111827 horizontal slats (0.009m) pass cleanly ahead at z = +2.148!
  const rearPanelBack = createBeveledBox(1.54, 0.24, 0.026, 0.003, 1);
  rearPanelBack.translate(0, 0.54, 2.115);
  entries.push({ geometry: rearPanelBack, material: xjRearPanelMat });

  // Thin top/bottom/side frame sealing the slatted rear grille into the tapered tail corners
  const grilleTopRim = createBeveledBox(1.56, 0.014, 0.042, 0.002, 1);
  grilleTopRim.translate(0, 0.662, 2.132);
  entries.push({ geometry: grilleTopRim, material: xjTrimDarkMat });

  const grilleBotRim = createBeveledBox(1.56, 0.014, 0.042, 0.002, 1);
  grilleBotRim.translate(0, 0.418, 2.132);
  entries.push({ geometry: grilleBotRim, material: xjTrimDarkMat });

  for (const side of [-1, 1] as const) {
    const grilleEndCap = createBeveledBox(0.018, 0.256, 0.060, 0.003, 1);
    grilleEndCap.translate(side * 0.775, 0.54, 2.122);
    entries.push({ geometry: grilleEndCap, material: xjTrimDarkMat });

    // Wide crimson taillight (#ef4444, emissiveIntensity: 1.35, 0.48 × 0.14 × 0.014 at x = ±0.46, y = 0.54, z_code = +2.132)
    const tailRed = createBeveledBox(0.48, 0.14, 0.014, 0.002, 1);
    tailRed.translate(side * 0.46, 0.54, 2.132);
    entries.push({ geometry: tailRed, material: xjRearRedMat });

    // Outer amber turn signal (#f59e0b, emissiveIntensity: 1.05, width = 0.09 at x = ±0.70, z_code = +2.132)
    const tailAmber = createBeveledBox(0.09, 0.135, 0.014, 0.002, 1);
    tailAmber.translate(side * 0.70, 0.54, 2.132);
    entries.push({ geometry: tailAmber, material: xjRearAmberMat });

    xjBloom.push({
      x: side * 0.46,
      y: 0.54,
      z: 2.178,
      scaleX: 0.60,
      scaleY: 0.26,
      color: 0xef4444,
      opacity: 0.52,
    });
  }

  // 5 Thin Horizontal Grille Bars (#111827, 1.56 × 0.009 × 0.018) passing cleanly ahead at z_code = +2.148
  for (const barY of [0.46, 0.50, 0.54, 0.58, 0.62] as const) {
    const bar = createBeveledBox(1.56, 0.009, 0.018, 0.0015, 1);
    bar.translate(0, barY, 2.148);
    entries.push({ geometry: bar, material: xjRearSlatMat });
  }

  // (f) Rear Diffuser (#0b0f17, 1.40 × 0.14 × 0.10, 4 vertical fins) + 2 Oval Chrome Exhausts (x = ±0.58, y = 0.255, z_code = +2.125) + VLC-92 Plate
  const rearDiffuser = createBeveledBox(1.40, 0.14, 0.10, 0.006, 1);
  rearDiffuser.translate(0, 0.24, 2.095);
  entries.push({ geometry: rearDiffuser, material: xjDiffuserMat });

  for (const fx of [-0.46, -0.22, 0.22, 0.46] as const) {
    const fin = createBeveledBox(0.018, 0.132, 0.120, 0.003, 1);
    fin.translate(fx, 0.236, 2.114);
    entries.push({ geometry: fin, material: xjRearSlatMat });
  }

  for (const side of [-1, 1] as const) {
    // Embedded oval chrome exhaust tips: CylinderGeometry(0.060, 0.060, 0.14, 14), scale(1.35, 0.85, 1.0)
    const pipeOuter = new THREE.CylinderGeometry(0.060, 0.060, 0.14, 14);
    pipeOuter.rotateX(Math.PI * 0.5);
    pipeOuter.scale(1.35, 0.85, 1.0);
    pipeOuter.translate(side * 0.58, 0.255, 2.125);
    entries.push({ geometry: pipeOuter, material: xjChromeMat });

    const pipeBore = new THREE.CylinderGeometry(0.050, 0.050, 0.022, 14);
    pipeBore.rotateX(Math.PI * 0.5);
    pipeBore.scale(1.35, 0.85, 1.0);
    pipeBore.translate(side * 0.58, 0.255, 2.188);
    entries.push({ geometry: pipeBore, material: xjExhaustBoreMat });
  }

  // Rear License Plate "VLC-92" at x = 0, y = 0.34, z_code = +2.130
  const plateBack = createBeveledBox(0.32, 0.105, 0.012, 0.002, 1);
  plateBack.translate(0, 0.34, 2.128);
  entries.push({ geometry: plateBack, material: xjTrimDarkMat });

  const plateMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      map: getVulcanPlateTexture(),
      roughness: 0.32,
      metalness: 0.12,
      envMapIntensity: 0.30,
      fog: false,
    })
  );
  const platePlane = new THREE.PlaneGeometry(0.305, 0.094);
  platePlane.translate(0, 0.34, 2.136);
  entries.push({ geometry: platePlane, material: plateMat });

  addOpticalBloomSprites(res, pitchGroup, xjBloom);

  finalizeBatch(res, pal, entries, pitchGroup, null);

  // 4. Staggered 5-Spoke Satin Champagne Gold XJ220 Wheels (#d4af37) + Chrome Lip (#f1f5f9) + Red Calipers (#dc2626)
  const wheelFootprints = buildFlushWheelSet(
    res,
    pal,
    {
      frontAxleZ: fAxleZ,
      rearAxleZ: rAxleZ,
      frontHalfTrack,
      rearHalfTrack,
      frontRadius,
      rearRadius,
      frontWidth,
      rearWidth,
      frontCamberDeg: -1.1,
      rearCamberDeg: -1.6,
      caliperColor: 0xdc2626,
      lipColor: 0xf1f5f9,
      lipMetalness: 0.94,
      lipRoughness: 0.14,
      spokeColor: 0xd4af37,
      spokeMetalness: 0.78,
      spokeRoughness: 0.26,
      rimRatio: 0.68,
      extraDish: 0.026,
      spokeStyle: 'classic5',
    },
    wheelsGroup,
    frontSteerPivots,
    wheelSpinPivots
  );

  const minNoseZ = evalVulcanEndTaperZ(VULCAN_LOFT_SECTIONS[0], 0);
  const maxTailZ = evalVulcanEndTaperZ(VULCAN_LOFT_SECTIONS[10], 0);

  return {
    wheelRadius: frontRadius,
    rearHalfTrack,
    rearAxleZ: rAxleZ,
    wheelFootprints,
    bounds: {
      width: 1.96,
      height: 0.962 + chassisLiftY,
      length: maxTailZ - minNoseZ,
      minZ: minNoseZ,
      maxZ: maxTailZ,
    },
    taillightAnchors: [
      { x: -0.46, y: 0.54 + chassisLiftY, z: 2.16 },
      { x: 0.46, y: 0.54 + chassisLiftY, z: 2.16 },
    ],
    exhaustAnchors: [
      { x: -0.58, y: 0.255 + chassisLiftY, z: 2.20 },
      { x: 0.58, y: 0.255 + chassisLiftY, z: 2.20 },
    ],
    frontLightMat: pal.frontLightMat,
    rearLightMat: pal.rearLightMat,
  };
}

// ==================== 4. BLUEBIRD V8 (#43 PETTY BLUE — NASCAR AERO WARRIOR SUPERBIRD 1970) ====================

// Exact 10-slice BLUEBIRD V8 (Superbird) lofted cross-sections (-Z = front, +Z = rear -> prompt Z × -1, length 4.20m):
// Sculpted aerodynamic nosecone (z = -2.22), long flat muscle hood (s2..s3), low swept cabin (y = 1.13),
// Smooth-shaded 12-slice Superbird cross-sections: curved 5-slice aerodynamic nosecone, smooth roof-to-fastback deck,
// contained rear haunch (0.985m), and quadratic nose & tail corner tapers.
const BLACKBIRD_LOFT_SECTIONS: readonly LoftedChassisSection[] = [
  { z: -2.22, bottom: [0.54, 0.21], flare: [0.62, 0.32], belt: [0.56, 0.36], roof: [0.56, 0.36], endTaper: { startX: 0.28, spanX: 0.34, dz: 0.09 } }, // 0: Nosecone tip (+2.22)
  { z: -2.06, bottom: [0.69, 0.185], flare: [0.78, 0.36], belt: [0.72, 0.465], roof: [0.72, 0.465] }, // 1: Lower aerodynamic nose curve (+2.06)
  { z: -1.88, bottom: [0.79, 0.17], flare: [0.875, 0.405], belt: [0.82, 0.56], roof: [0.82, 0.56] }, // 2: Mid Nosecone / headlight doors (+1.88)
  { z: -1.72, bottom: [0.835, 0.165], flare: [0.915, 0.43], belt: [0.86, 0.63], roof: [0.86, 0.63] }, // 3: Upper nosecone ramp transition (+1.72)
  { z: -1.56, bottom: [0.86, 0.16], flare: [0.94, 0.45], belt: [0.89, 0.68], roof: [0.89, 0.68] }, // 4: Nosecone/Hood seam (+1.56)
  { z: -0.76, bottom: [0.86, 0.16], flare: [0.93, 0.45], belt: [0.90, 0.70], roof: [0.90, 0.70] }, // 5: Long flat hood (+0.76)
  { z: -0.46, bottom: [0.85, 0.16], flare: [0.92, 0.45], belt: [0.90, 0.72], roof: [0.90, 0.72] }, // 6: Windshield base (+0.46)
  { z: -0.04, bottom: [0.85, 0.16], flare: [0.93, 0.45], belt: [0.90, 0.72], roof: [0.68, 1.13] }, // 7: Front roof header (+0.04)
  { z:  0.60, bottom: [0.87, 0.16], flare: [0.95, 0.47], belt: [0.92, 0.74], roof: [0.67, 1.12] }, // 8: Elongated rear roof header (+0.12m rearward for balanced cabin)
  { z:  1.12, bottom: [0.89, 0.16], flare: [0.975, 0.49], belt: [0.94, 0.755], roof: [0.78, 0.79] }, // 9: Balanced fastback rear window base (-1.12)
  { z:  1.52, bottom: [0.89, 0.17], flare: [0.985, 0.50], belt: [0.94, 0.75], roof: [0.84, 0.76] }, // 10: Over rear wheel (-1.52)
  { z:  1.98, bottom: [0.85, 0.21], flare: [0.94, 0.48], belt: [0.88, 0.72], roof: [0.82, 0.73], endTaper: { startX: 0.66, spanX: 0.28, dz: -0.04 } }, // 11: Long Mopar tail (-1.98)
];

// Cached BLUEBIRD V8 (#43) NASCAR Procedural CanvasTextures
let cachedBlackbirdPlateTex: THREE.CanvasTexture | null = null;
let cachedBlackbirdSunstripTex: THREE.CanvasTexture | null = null;
let cachedBlackbirdRoofTex: THREE.CanvasTexture | null = null;
let cachedBlackbirdHoodTex: THREE.CanvasTexture | null = null;
let cachedBlackbirdHoodCrownEmissiveTex: THREE.CanvasTexture | null = null;
let cachedBlackbirdTowerTex: THREE.CanvasTexture | null = null;
let cachedBlackbirdWingRearTex: THREE.CanvasTexture | null = null;
let cachedBlackbirdTailBandDeckTex: THREE.CanvasTexture | null = null;
let cachedBlackbirdRockerStripeTex: THREE.CanvasTexture | null = null;
const cachedBlackbirdTailBandSideTex: Partial<Record<-1 | 1, THREE.CanvasTexture>> = {};
const cachedBlackbirdDoorTex: Partial<Record<-1 | 1, THREE.CanvasTexture>> = {};

function drawKingCrown3Point(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  width: number,
  height: number,
  emissiveOnly = false
): void {
  const hw = width * 0.5;
  const hh = height * 0.5;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.moveTo(-hw * 0.86, hh);
  ctx.lineTo(-hw, -hh * 0.64);
  ctx.lineTo(-hw * 0.42, hh * 0.10);
  ctx.lineTo(0, -hh);
  ctx.lineTo(hw * 0.42, hh * 0.10);
  ctx.lineTo(hw, -hh * 0.64);
  ctx.lineTo(hw * 0.86, hh);
  ctx.closePath();
  ctx.lineJoin = 'round';
  if (!emissiveOnly) {
    ctx.lineWidth = Math.max(5, height * 0.12);
    ctx.strokeStyle = '#0c4a6e';
    ctx.stroke();
  }
  ctx.fillStyle = '#facc15';
  ctx.fill();
  if (!emissiveOnly) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-hw * 0.76, hh * 0.68, width * 0.76, Math.max(3, height * 0.10));
  }
  ctx.restore();
}

function getBlackbirdPlateTexture(): THREE.CanvasTexture {
  if (cachedBlackbirdPlateTex) return cachedBlackbirdPlateTex;
  const w = 256;
  const h = 96;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#14b8f5';
    ctx.fillRect(0, 0, w, 15);
    ctx.fillRect(0, h - 11, w, 11);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 15, w, 3);
    ctx.fillRect(0, h - 14, w, 3);
    ctx.strokeStyle = '#0c4a6e';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.fillStyle = '#0c4a6e';
    ctx.font = '900 48px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('KNG-43', w * 0.5, h * 0.54);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedBlackbirdPlateTex = tex;
  return tex;
}

function getBlackbirdSunstripTexture(): THREE.CanvasTexture {
  if (cachedBlackbirdSunstripTex) return cachedBlackbirdSunstripTex;
  const w = 1024;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0c4a6e';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, h - 8, w, 8);
    ctx.fillStyle = '#facc15';
    ctx.font = 'italic 900 72px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('BLUEBIRD V8', w * 0.5, h * 0.47);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedBlackbirdSunstripTex = tex;
  return tex;
}

function getBlackbirdRoofNumberTexture(): THREE.CanvasTexture {
  if (cachedBlackbirdRoofTex) return cachedBlackbirdRoofTex;
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w * 0.5, h * 0.52);
    ctx.font = 'italic 900 325px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    // Vivid red drop shadow (#ef4444)
    ctx.fillStyle = '#ef4444';
    ctx.fillText('43', 16, 15);
    // Deep navy outline (#0c4a6e)
    ctx.lineWidth = 24;
    ctx.strokeStyle = '#0c4a6e';
    ctx.strokeText('43', 0, 0);
    // Pure white fill (#ffffff)
    ctx.fillStyle = '#ffffff';
    ctx.fillText('43', 0, 0);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedBlackbirdRoofTex = tex;
  return tex;
}

function getBlackbirdHoodTexture(): THREE.CanvasTexture {
  if (cachedBlackbirdHoodTex) return cachedBlackbirdHoodTex;
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    // Large iconic 3-point gold crown (#facc15) above REX-OIL
    drawKingCrown3Point(ctx, w * 0.5, h * 0.25, 310, 168, false);

    // Bold REX-OIL hood lettering (#ffffff with #0c4a6e outline)
    ctx.save();
    ctx.translate(w * 0.5, h * 0.65);
    ctx.font = 'italic 900 190px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 24;
    ctx.strokeStyle = '#0c4a6e';
    ctx.strokeText('REX-OIL', 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('REX-OIL', 0, 0);
    ctx.restore();

    // Vivid racing red base bar (#ef4444) with crisp navy frame
    ctx.fillStyle = '#0c4a6e';
    ctx.fillRect(w * 0.11, h * 0.855, w * 0.78, 44);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(w * 0.118, h * 0.865, w * 0.764, 30);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(w * 0.118, h * 0.865, w * 0.764, 6);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedBlackbirdHoodTex = tex;
  return tex;
}

function getBlackbirdHoodCrownEmissiveTexture(): THREE.CanvasTexture {
  if (cachedBlackbirdHoodCrownEmissiveTex) return cachedBlackbirdHoodCrownEmissiveTex;
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    drawKingCrown3Point(ctx, w * 0.5, h * 0.25, 155, 84, true);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedBlackbirdHoodCrownEmissiveTex = tex;
  return tex;
}

function getBlackbirdTowerTextTexture(): THREE.CanvasTexture {
  if (cachedBlackbirdTowerTex) return cachedBlackbirdTowerTex;
  const w = 256;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    drawKingCrown3Point(ctx, w * 0.5, 118, 138, 86, false);

    ctx.save();
    ctx.translate(w * 0.50, h * 0.59);
    ctx.rotate(-Math.PI * 0.5);
    ctx.font = 'italic 900 104px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 14;
    ctx.strokeStyle = '#0c4a6e';
    ctx.strokeText('BLUEBIRD', 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('BLUEBIRD', 0, 0);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedBlackbirdTowerTex = tex;
  return tex;
}

function getBlackbirdWingRearTextTexture(): THREE.CanvasTexture {
  if (cachedBlackbirdWingRearTex) return cachedBlackbirdWingRearTex;
  const w = 1024;
  const h = 96;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w * 0.5, h * 0.54);
    ctx.font = 'italic 900 72px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#0c4a6e';
    ctx.strokeText('REX-OIL', 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('REX-OIL', 0, 0);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedBlackbirdWingRearTex = tex;
  return tex;
}

function getBlackbirdTailBandDeckTexture(): THREE.CanvasTexture {
  if (cachedBlackbirdTailBandDeckTex) return cachedBlackbirdTailBandDeckTex;
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // 0.16m band: 0.02m crimson #ef4444 borders (12.5% each) + pure #ffffff center (75%)
    const borderPx = Math.round(w * 0.125);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(0, 0, borderPx, h);
    ctx.fillRect(w - borderPx, 0, borderPx, h);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedBlackbirdTailBandDeckTex = tex;
  return tex;
}

function getBlackbirdTailBandSideTexture(side: -1 | 1): THREE.CanvasTexture {
  const existing = cachedBlackbirdTailBandSideTex[side];
  if (existing) return existing;
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Vertical Mopar tail-band (0.16m Z × 0.51m Y): pure #ffffff center + 0.02m #ef4444 borders + crisp "V8" in #0c4a6e at y = 0.52
    const borderPx = Math.round(w * 0.125);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(0, 0, borderPx, h);
    ctx.fillRect(w - borderPx, 0, borderPx, h);

    // Physical y ∈ [0.24, 0.75] -> y = 0.52 sits at v = (0.52 - 0.24) / 0.51 = 0.549 -> py = (1 - 0.549) * h
    const cy = (1 - (0.52 - 0.24) / 0.51) * h;
    ctx.save();
    ctx.translate(w * 0.5, cy);
    // Correct physical aspect ratio (0.16m width vs 0.51m height) so "V8" renders undistorted
    const pxPerM_X = w / 0.16;
    const pxPerM_Y = h / 0.51;
    ctx.scale(1, pxPerM_Y / pxPerM_X);
    ctx.font = 'italic 900 112px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0c4a6e';
    ctx.fillText('V8', 0, 0);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedBlackbirdTailBandSideTex[side] = tex;
  return tex;
}

function getBlackbirdRockerStripeTexture(): THREE.CanvasTexture {
  if (cachedBlackbirdRockerStripeTex) return cachedBlackbirdRockerStripeTex;
  const w = 128;
  const h = 150;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Exact 0.075m triple rocker panel stripe (y = 0.220..0.295):
    // Top 0.035m (70px): #ffffff | Middle 0.025m (50px): #facc15 | Bottom 0.015m (30px): #ef4444
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, 70);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 70, w, 50);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(0, 120, w, 30);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedBlackbirdRockerStripeTex = tex;
  return tex;
}

function getBlackbirdDoorLiveryTexture(side: -1 | 1): THREE.CanvasTexture {
  const existing = cachedBlackbirdDoorTex[side];
  if (existing) return existing;
  const w = 1024;
  const h = 512;
  const zMin = -0.74;
  const zMax = 0.96;
  const yMin = 0.24;
  const yMax = 0.74;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    const zToPx = (z: number) =>
      side === -1 ? ((z - zMin) / (zMax - zMin)) * w : ((zMax - z) / (zMax - zMin)) * w;
    const yToPy = (y: number) => ((yMax - y) / (yMax - yMin)) * h;
    const pxPerM_X = w / (zMax - zMin);
    const pxPerM_Y = h / (yMax - yMin);

    // 1. Giant Door Number "43" (width ~0.78m, height ~0.50m at prompt z = +0.02 -> project z = -0.02, y = 0.49)
    //    NO horizontal mid-door stripe — pure Petty Blue clean flank behind huge bold italic #ffffff "43"
    const cx = zToPx(-0.02);
    const cy = yToPy(0.49);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(pxPerM_X / pxPerM_Y, 1);
    ctx.font = 'italic 900 500px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    // Vivid red drop shadow (#ef4444, proportional 4px visual depth)
    ctx.fillStyle = '#ef4444';
    ctx.fillText('43', 24, 22);
    // Deep navy outline (#0c4a6e, proportional 6px bold crisp border)
    ctx.lineWidth = 34;
    ctx.strokeStyle = '#0c4a6e';
    ctx.strokeText('43', 0, 0);
    // Pure white core (#ffffff)
    ctx.fillStyle = '#ffffff';
    ctx.fillText('43', 0, 0);
    ctx.restore();

    // 2. 4 NASCAR Contingency Decals behind front wheel arch (y = 0.44..0.58, prompt z = +0.56..+0.72 -> project z = -0.72..-0.56)
    const contingencyBadges: ReadonlyArray<{
      zCenter: number;
      yCenter: number;
      bg: string;
      fg: string;
      accent: string;
      label: string;
    }> = [
      { zCenter: -0.680, yCenter: 0.545, bg: '#ffffff', fg: '#0c4a6e', accent: '#ef4444', label: 'GOODYR' },
      { zCenter: -0.575, yCenter: 0.545, bg: '#facc15', fg: '#0f172a', accent: '#ef4444', label: 'CHAMP' },
      { zCenter: -0.680, yCenter: 0.472, bg: '#ef4444', fg: '#ffffff', accent: '#facc15', label: 'STP-43' },
      { zCenter: -0.575, yCenter: 0.472, bg: '#0f172a', fg: '#facc15', accent: '#ffffff', label: 'HEMI' },
    ];
    const badgeW = 0.098 * pxPerM_X;
    const badgeH = 0.056 * pxPerM_Y;
    for (const b of contingencyBadges) {
      const bx = zToPx(b.zCenter) - badgeW * 0.5;
      const by = yToPy(b.yCenter) - badgeH * 0.5;
      ctx.save();
      ctx.fillStyle = b.bg;
      ctx.fillRect(bx, by, badgeW, badgeH);
      ctx.fillStyle = b.accent;
      ctx.fillRect(bx, by, badgeW, Math.max(4, badgeH * 0.16));
      ctx.strokeStyle = '#0c4a6e';
      ctx.lineWidth = 3;
      ctx.strokeRect(bx, by, badgeW, badgeH);
      ctx.fillStyle = b.fg;
      ctx.font = 'italic 900 20px "Arial Black", Impact, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, bx + badgeW * 0.5, by + badgeH * 0.60, badgeW * 0.88);
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedBlackbirdDoorTex[side] = tex;
  return tex;
}

/**
 * Evaluates X on BLACKBIRD_LOFT_SECTIONS flank at any (z, y) along the non-arch body segments.
 */
function evalBlackbirdFlankX(z: number, y: number): number {
  let idx = 0;
  for (let i = 0; i < BLACKBIRD_LOFT_SECTIONS.length - 1; i++) {
    if (z >= BLACKBIRD_LOFT_SECTIONS[i].z - 1e-4 && z <= BLACKBIRD_LOFT_SECTIONS[i + 1].z + 1e-4) {
      idx = i;
      break;
    }
  }
  const sA = BLACKBIRD_LOFT_SECTIONS[idx];
  const sB = BLACKBIRD_LOFT_SECTIONS[idx + 1];
  const tz = THREE.MathUtils.clamp((z - sA.z) / Math.max(1e-5, sB.z - sA.z), 0, 1);
  const botX = sA.bottom[0] + (sB.bottom[0] - sA.bottom[0]) * tz;
  const botY = sA.bottom[1] + (sB.bottom[1] - sA.bottom[1]) * tz;
  const flrX = sA.flare[0] + (sB.flare[0] - sA.flare[0]) * tz;
  const flrY = sA.flare[1] + (sB.flare[1] - sA.flare[1]) * tz;
  const bltX = sA.belt[0] + (sB.belt[0] - sA.belt[0]) * tz;
  const bltY = sA.belt[1] + (sB.belt[1] - sA.belt[1]) * tz;

  if (y <= flrY) {
    const ty = THREE.MathUtils.clamp((y - botY) / Math.max(1e-5, flrY - botY), 0, 1);
    return botX + (flrX - botX) * ty;
  }
  const ty = THREE.MathUtils.clamp((y - flrY) / Math.max(1e-5, bltY - flrY), 0, 1);
  return flrX + (bltX - flrX) * ty;
}

/**
 * Evaluates longitudinal taper delta Z at nose (s0) or tail (s9) matching buildLoftedChassis.
 */
function evalBlackbirdEndTaperZ(s: LoftedChassisSection, x: number): number {
  if (!s.endTaper) return s.z;
  const ax = Math.abs(x);
  if (ax <= s.endTaper.startX) return s.z;
  const u = (ax - s.endTaper.startX) / Math.max(1e-4, s.endTaper.spanX);
  return s.z + s.endTaper.dz * u * u;
}

/**
 * Builds a contoured flush side strip decal along BLUEBIRD's flank with vertical crease subdivision
 * so rocker stripes, contingency badges, and door numbers hug the sheet metal with ZERO clipping.
 */
function buildBlackbirdSideBandGeo(
  side: -1 | 1,
  zKnots: readonly number[],
  y0AtZ: (z: number) => number,
  y1AtZ: (z: number) => number,
  normalOffset: number,
  midY?: number
): THREE.BufferGeometry {
  const zMin = zKnots[0];
  const zMax = zKnots[zKnots.length - 1];
  const uOfZ = (z: number) => (side === -1 ? (z - zMin) / (zMax - zMin) : (zMax - z) / (zMax - zMin));

  const positions: number[] = [];
  const uvs: number[] = [];
  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _c = new THREE.Vector3();
  const _e1 = new THREE.Vector3();
  const _e2 = new THREE.Vector3();
  const _n = new THREE.Vector3();

  const pushTri = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    uv0: [number, number],
    uv1: [number, number],
    uv2: [number, number]
  ) => {
    _a.set(p0[0], p0[1], p0[2]);
    _b.set(p1[0], p1[1], p1[2]);
    _c.set(p2[0], p2[1], p2[2]);
    _e1.subVectors(_b, _a);
    _e2.subVectors(_c, _a);
    _n.crossVectors(_e1, _e2);
    if (_n.lengthSq() < 1e-11) return;
    _n.normalize();
    positions.push(
      _a.x + _n.x * normalOffset, _a.y + _n.y * normalOffset, _a.z + _n.z * normalOffset,
      _b.x + _n.x * normalOffset, _b.y + _n.y * normalOffset, _b.z + _n.z * normalOffset,
      _c.x + _n.x * normalOffset, _c.y + _n.y * normalOffset, _c.z + _n.z * normalOffset
    );
    uvs.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1]);
  };

  for (let i = 0; i < zKnots.length - 1; i++) {
    const z0 = zKnots[i];
    const z1 = zKnots[i + 1];
    const u0 = uOfZ(z0);
    const u1 = uOfZ(z1);

    const ya0 = y0AtZ(z0);
    const yb0 = y1AtZ(z0);
    const ya1 = y0AtZ(z1);
    const yb1 = y1AtZ(z1);

    const rowsA = midY !== undefined && midY > ya0 + 0.005 && midY < yb0 - 0.005 ? [ya0, midY, yb0] : [ya0, yb0];
    const rowsB = midY !== undefined && midY > ya1 + 0.005 && midY < yb1 - 0.005 ? [ya1, midY, yb1] : [ya1, yb1];
    const nRows = Math.min(rowsA.length, rowsB.length) - 1;

    for (let r = 0; r < nRows; r++) {
      const yA0 = rowsA[r];
      const yA1 = rowsA[r + 1];
      const yB0 = rowsB[r];
      const yB1 = rowsB[r + 1];
      const vA0 = (yA0 - ya0) / Math.max(1e-5, yb0 - ya0);
      const vA1 = (yA1 - ya0) / Math.max(1e-5, yb0 - ya0);
      const vB0 = (yB0 - ya1) / Math.max(1e-5, yb1 - ya1);
      const vB1 = (yB1 - ya1) / Math.max(1e-5, yb1 - ya1);

      const p00: [number, number, number] = [side * evalBlackbirdFlankX(z0, yA0), yA0, z0];
      const p01: [number, number, number] = [side * evalBlackbirdFlankX(z0, yA1), yA1, z0];
      const p11: [number, number, number] = [side * evalBlackbirdFlankX(z1, yB1), yB1, z1];
      const p10: [number, number, number] = [side * evalBlackbirdFlankX(z1, yB0), yB0, z1];

      if (side === 1) {
        pushTri(p00, p01, p11, [u0, vA0], [u0, vA1], [u1, vB1]);
        pushTri(p00, p11, p10, [u0, vA0], [u1, vB1], [u1, vB0]);
      } else {
        pushTri(p00, p10, p11, [u0, vA0], [u1, vB0], [u1, vB1]);
        pushTri(p00, p11, p01, [u0, vA0], [u1, vB1], [u0, vA1]);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a clean flush quad on BLUEBIRD's sloped windshield or fastback rear window (exact sA -> sB surface).
 */
function buildBlackbirdTopGlassQuad(
  sA: LoftedChassisSection,
  sB: LoftedChassisSection,
  insetU: number,
  v0: number,
  v1: number,
  normalOffset: number,
  flipU = false
): THREE.BufferGeometry {
  const sample = (uNorm: number, v: number): [number, number, number] => {
    const xA = (-1 + 2 * uNorm) * sA.roof[0];
    const xB = (-1 + 2 * uNorm) * sB.roof[0];
    const x = xA + (xB - xA) * v;
    const y = sA.roof[1] + (sB.roof[1] - sA.roof[1]) * v;
    const z = sA.z + (sB.z - sA.z) * v;
    return [x, y, z];
  };

  const pBL = sample(insetU, v0);
  const pBR = sample(1 - insetU, v0);
  const pTR = sample(1 - insetU, v1);
  const pTL = sample(insetU, v1);

  const vA = new THREE.Vector3(...pBL);
  const vB = new THREE.Vector3(...pTL);
  const vC = new THREE.Vector3(...pTR);
  const e1 = new THREE.Vector3().subVectors(vB, vA);
  const e2 = new THREE.Vector3().subVectors(vC, vA);
  const n = new THREE.Vector3().crossVectors(e1, e2).normalize();
  if (n.y < 0) n.negate();

  const off = (p: [number, number, number]): [number, number, number] => [
    p[0] + n.x * normalOffset,
    p[1] + n.y * normalOffset,
    p[2] + n.z * normalOffset,
  ];

  const a = off(pBL);
  const b = off(pTL);
  const c = off(pTR);
  const d = off(pBR);

  const uL = flipU ? 1 : 0;
  const uR = flipU ? 0 : 1;

  const positions = new Float32Array([
    a[0], a[1], a[2],
    b[0], b[1], b[2],
    c[0], c[1], c[2],
    a[0], a[1], a[2],
    c[0], c[1], c[2],
    d[0], d[1], d[2],
  ]);
  const uvs = new Float32Array([
    uL, 0,
    uL, 1,
    uR, 1,
    uL, 0,
    uR, 1,
    uR, 0,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Evaluates a point strictly on BLUEBIRD's greenhouse side (s6..s9) for flush side windows, slim B-pillar & window net.
 */
function sampleBlackbirdGreenhouseSide(z: number, y: number, side: -1 | 1): [number, number, number] {
  const sCowl = BLACKBIRD_LOFT_SECTIONS[6]; // z = -0.46
  const sWsTop = BLACKBIRD_LOFT_SECTIONS[7]; // z = -0.04
  if (z <= sWsTop.z) {
    const tz = THREE.MathUtils.clamp((z - sCowl.z) / Math.max(1e-5, sWsTop.z - sCowl.z), 0, 1);
    const xBot = sCowl.belt[0] + (sWsTop.belt[0] - sCowl.belt[0]) * tz;
    const yBot = sCowl.belt[1] + (sWsTop.belt[1] - sCowl.belt[1]) * tz;
    const xTop = sCowl.belt[0] + (sWsTop.roof[0] - sCowl.belt[0]) * tz;
    const yTop = sCowl.belt[1] + (sWsTop.roof[1] - sCowl.belt[1]) * tz;
    const v = THREE.MathUtils.clamp((y - yBot) / Math.max(1e-5, yTop - yBot), 0, 1);
    return [side * (xBot + (xTop - xBot) * v), y, z];
  }
  let idx = 7;
  for (let i = 7; i < 9; i++) {
    if (z >= BLACKBIRD_LOFT_SECTIONS[i].z - 1e-4 && z <= BLACKBIRD_LOFT_SECTIONS[i + 1].z + 1e-4) {
      idx = i;
      break;
    }
  }
  const sA = BLACKBIRD_LOFT_SECTIONS[idx];
  const sB = BLACKBIRD_LOFT_SECTIONS[idx + 1];
  const tz = THREE.MathUtils.clamp((z - sA.z) / Math.max(1e-5, sB.z - sA.z), 0, 1);
  const bX = sA.belt[0] + (sB.belt[0] - sA.belt[0]) * tz;
  const bY = sA.belt[1] + (sB.belt[1] - sA.belt[1]) * tz;
  const rX = sA.roof[0] + (sB.roof[0] - sA.roof[0]) * tz;
  const rY = sA.roof[1] + (sB.roof[1] - sA.roof[1]) * tz;
  const v = THREE.MathUtils.clamp((y - bY) / Math.max(1e-5, rY - bY), 0, 1);
  return [side * (bX + (rX - bX) * v), y, z];
}

function buildBlackbirdSideWindowQuad(
  side: -1 | 1,
  botZY: readonly [number, number][],
  topZY: readonly [number, number][],
  normalOffset: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const _v0 = new THREE.Vector3();
  const _v1 = new THREE.Vector3();
  const _v2 = new THREE.Vector3();
  const _v3 = new THREE.Vector3();
  const _e1 = new THREE.Vector3();
  const _e2 = new THREE.Vector3();
  const _n = new THREE.Vector3();

  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    _e1.subVectors(b, a);
    _e2.subVectors(c, a);
    _n.crossVectors(_e1, _e2);
    if (_n.lengthSq() < 1e-11) return;
    _n.normalize();
    positions.push(
      a.x + _n.x * normalOffset, a.y + _n.y * normalOffset, a.z + _n.z * normalOffset,
      b.x + _n.x * normalOffset, b.y + _n.y * normalOffset, b.z + _n.z * normalOffset,
      c.x + _n.x * normalOffset, c.y + _n.y * normalOffset, c.z + _n.z * normalOffset
    );
    uvs.push(0, 0, 0, 1, 1, 1);
  };

  for (let i = 0; i < botZY.length - 1; i++) {
    const p0 = sampleBlackbirdGreenhouseSide(botZY[i][0], botZY[i][1], side);
    const p1 = sampleBlackbirdGreenhouseSide(topZY[i][0], topZY[i][1], side);
    const p2 = sampleBlackbirdGreenhouseSide(topZY[i + 1][0], topZY[i + 1][1], side);
    const p3 = sampleBlackbirdGreenhouseSide(botZY[i + 1][0], botZY[i + 1][1], side);
    _v0.set(...p0);
    _v1.set(...p1);
    _v2.set(...p2);
    _v3.set(...p3);
    if (side === 1) {
      pushTri(_v0, _v1, _v2);
      pushTri(_v0, _v2, _v3);
    } else {
      pushTri(_v0, _v3, _v2);
      pushTri(_v0, _v2, _v1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an extruded aerodynamic NACA-inspired wing profile centered at origin:
 * width along X, thickness (height) along Y, chord (depth) along Z (rounded nose at -Z, tapered tail at +Z).
 */
function createAeroAirfoilGeometry(width: number, height: number, depth: number): THREE.BufferGeometry {
  const hd = depth * 0.5;
  const hh = height * 0.5;
  const shape = new THREE.Shape();
  // Aerodynamic rounded nose (-hd) with crisp NASCAR flat-back rear face (+hd) supporting rear REX-OIL lettering
  shape.moveTo(-hd, 0);
  shape.bezierCurveTo(-hd, hh * 1.08, -hd * 0.20, hh * 1.04, hd, hh * 0.90);
  shape.lineTo(hd, -hh * 0.90);
  shape.bezierCurveTo(-hd * 0.20, -hh * 0.88, -hd, -hh * 0.88, -hd, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.0025,
    bevelSegments: 2,
    curveSegments: 16,
  });
  geo.translate(0, 0, -width * 0.5);
  geo.rotateY(-Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an aerodynamic teardrop/airfoil strut for the Superbird giant rear wing towers:
 * thickness along X, vertical span along Y, chord along Z (rounded nose at -Z, tapered tail at +Z).
 */
function createAeroTowerStrutGeometry(width: number, length: number, depth: number): THREE.BufferGeometry {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(0, hd);
  shape.bezierCurveTo(hw * 1.15, hd * 0.82, hw * 1.05, -hd * 0.10, hw * 0.32, -hd);
  shape.lineTo(-hw * 0.32, -hd);
  shape.bezierCurveTo(-hw * 1.05, -hd * 0.10, -hw * 1.15, hd * 0.82, 0, hd);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.0025,
    bevelSegments: 1,
    curveSegments: 12,
  });
  geo.translate(0, 0, -length * 0.5);
  geo.rotateX(-Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function buildBlackbirdV8(
  res: BuildResources,
  bodyGroup: THREE.Group,
  wheelsGroup: THREE.Group,
  frontSteerPivots: THREE.Group[],
  wheelSpinPivots: THREE.Group[],
  _taillightMats: THREE.MeshBasicMaterial[],
  taillightEmissiveMats: THREE.MeshStandardMaterial[]
): BuiltCarSubResult {
  // Vibrant Petty Blue (#14b8f5, roughness 0.20, metalness 0.05, clearcoat 0.88, clearcoatRoughness 0.10, emissive #0369a1 @ 0.12)
  const pal = createCarMaterialPalette(res, 'blackbird', {
    solidColor: 0x14b8f5,
    headlightColor: 0xf59e0b,
  });
  pal.solidPaintMat.flatShading = false;
  pal.solidPaintMat.roughness = 0.20;
  pal.solidPaintMat.metalness = 0.05;
  pal.solidPaintMat.clearcoat = 0.88;
  pal.solidPaintMat.clearcoatRoughness = 0.10;
  pal.solidPaintMat.emissive.setHex(0x0369a1);
  pal.solidPaintMat.emissiveIntensity = 0.12;
  pal.solidPaintMat.needsUpdate = true;

  // Exact BLUEBIRD V8 (#43) wheelbase & flush NASCAR wheel fitment (-Z = front, +Z = rear):
  // Front flare = 0.940 (0.785 + 0.145 = 0.930 -> 10mm flush); Rear flare = 0.985 (0.810 + 0.165 = 0.975 -> 10mm flush)
  const chassisLiftY = 0.035;
  const fAxleZ = -1.12;
  const rAxleZ = 1.24;
  const wheelRadius = 0.355;
  const wheelYLocal = wheelRadius - chassisLiftY; // 0.320 local -> 0.355 world (exact concentricity)
  const frontWidth = 0.29;
  const rearWidth = 0.33;
  const frontHalfTrack = 0.785;
  const rearHalfTrack = 0.810;
  const archRadius = 0.364;

  const pitchGroup = new THREE.Group();
  pitchGroup.position.y = chassisLiftY;
  bodyGroup.add(pitchGroup);
  const entries: StaticMeshEntry[] = [];

  // Deep matte-black wheel well material (#06080e, roughness 0.95)
  const bbWheelWellMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x06080e,
      roughness: 0.95,
      metalness: 0.02,
      envMapIntensity: 0.05,
      fog: false,
    })
  );

  // 1. Smooth-shaded indexed 12-slice BLUEBIRD V8 Superbird loft (shared vertices + computeVertexNormals, ZERO toNonIndexed)
  const loft = buildLoftedChassis(BLACKBIRD_LOFT_SECTIONS, {
    axlesZ: [fAxleZ, rAxleZ],
    wheelY: wheelYLocal,
    archRadius,
    segments: 16,
    archBevel: 0.006,
    returnFlangeDx: 0.075,
    tubInnerX: 0.40,
    boxFlareX: 0.940,
    axleBoxFlareXs: [0.940, 0.985],
    cornerBevel: 0.022,
    faceted: false,
    smoothShell: true,
  });
  // Mount main body shell directly as an indexed BufferGeometry (bypassing safeMergeGeometries .toNonIndexed())
  const smoothBodyMesh = new THREE.Mesh(trackGeo(res, loft.bodyGeo), pal.solidPaintMat);
  pitchGroup.add(smoothBodyMesh);
  entries.push({ geometry: loft.wheelWellGeo, material: bbWheelWellMat });

  // Dedicated BLUEBIRD V8 (#43) Vibrant Petty Blue PBR materials
  const wingBlueMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0x14b8f5,
      emissive: 0x0369a1,
      emissiveIntensity: 0.12,
      roughness: 0.20,
      metalness: 0.05,
      clearcoat: 0.88,
      clearcoatRoughness: 0.10,
      envMapIntensity: 0.88,
      fog: false,
    })
  );
  const wingWhiteTipMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.22,
      metalness: 0.05,
      clearcoat: 0.82,
      clearcoatRoughness: 0.12,
      envMapIntensity: 0.82,
      fog: false,
    })
  );
  const goldTrimMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0xfacc15,
      roughness: 0.24,
      metalness: 0.30,
      clearcoat: 0.78,
      clearcoatRoughness: 0.14,
      envMapIntensity: 0.84,
      fog: false,
    })
  );
  const noseIntakeMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x07090e,
      roughness: 0.95,
      metalness: 0.02,
      envMapIntensity: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      fog: false,
    })
  );
  const frontLipMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.85,
      metalness: 0.06,
      envMapIntensity: 0.16,
      fog: false,
    })
  );
  const popUpSeamNavyMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x0c4a6e,
      roughness: 0.48,
      metalness: 0.22,
      envMapIntensity: 0.30,
      fog: false,
    })
  );
  const auxAmberLampMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.85,
      roughness: 0.14,
      metalness: 0.08,
      envMapIntensity: 0.62,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      fog: false,
    })
  );
  const rearPanelMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x090c12,
      roughness: 0.88,
      metalness: 0.08,
      envMapIntensity: 0.15,
      fog: false,
    })
  );
  const rearTailRedMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.15,
      roughness: 0.14,
      metalness: 0.08,
      envMapIntensity: 0.60,
      fog: false,
    })
  );
  taillightEmissiveMats.push(pal.taillightEmitMat, rearTailRedMat);

  const rearTailAmberMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.95,
      roughness: 0.14,
      metalness: 0.08,
      envMapIntensity: 0.55,
      fog: false,
    })
  );
  const rearTailReverseMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xf8fafc,
      emissiveIntensity: 0.75,
      roughness: 0.12,
      metalness: 0.06,
      envMapIntensity: 0.65,
      fog: false,
    })
  );
  const nascarChromeMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.15,
      metalness: 0.92,
      envMapIntensity: 0.98,
      fog: false,
    })
  );
  const rearBumperChromeMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.14,
      metalness: 0.94,
      envMapIntensity: 1.0,
      fog: false,
    })
  );
  const bulletMirrorGlassMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.08,
      metalness: 0.95,
      envMapIntensity: 1.0,
      fog: false,
    })
  );
  const boomTubeChromeMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.12,
      metalness: 0.95,
      envMapIntensity: 1.0,
      fog: false,
    })
  );
  const bbGlassMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0x101a28,
      roughness: 0.14,
      metalness: 0.22,
      clearcoat: 0.60,
      clearcoatRoughness: 0.08,
      envMapIntensity: 0.95,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      fog: false,
    })
  );
  const bPillarMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.42,
      metalness: 0.18,
      envMapIntensity: 0.35,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      fog: false,
    })
  );
  const windowTrimMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x151b26,
      roughness: 0.76,
      metalness: 0.14,
      envMapIntensity: 0.24,
      fog: false,
    })
  );
  const windowNetMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x141923,
      roughness: 0.88,
      metalness: 0.05,
      envMapIntensity: 0.12,
      fog: false,
    })
  );

  const mkBlackbirdDecalMat = (
    tex: THREE.CanvasTexture,
    offset = -2,
    extra?: Partial<THREE.MeshPhysicalMaterialParameters>
  ) =>
    trackMat(
      res,
      new THREE.MeshPhysicalMaterial({
        map: tex,
        transparent: true,
        alphaTest: 0.03,
        depthWrite: false,
        roughness: 0.20,
        metalness: 0.06,
        clearcoat: 0.82,
        clearcoatRoughness: 0.12,
        envMapIntensity: 0.70,
        polygonOffset: true,
        polygonOffsetFactor: offset,
        polygonOffsetUnits: offset,
        fog: false,
        ...extra,
      })
    );

  // 2. Clean Symmetrical Daytona/Superbird Rear Tower Wing (support thickness = 0.035m, flush to rear trunk edges ±0.82m)
  const towerLen = Math.hypot(0.695, 0.34);
  const towerDecalMat = mkBlackbirdDecalMat(getBlackbirdTowerTextTexture(), -2);
  for (const side of [-1, 1] as const) {
    const towerGeo = createAeroTowerStrutGeometry(0.035, towerLen, 0.24);
    towerGeo.rotateX(0.42);
    towerGeo.rotateZ(side * 0.032);
    towerGeo.translate(side * 0.808, 1.09, 1.73);
    entries.push({ geometry: towerGeo, material: wingBlueMat });

    // Slim base mounting foot anchored flush along rear trunk lid shoulder (x = ±0.820, y = 0.748, z = +1.57)
    const towerBase = createBeveledBox(0.048, 0.018, 0.27, 0.003, 1);
    towerBase.translate(side * 0.820, 0.748, 1.57);
    entries.push({ geometry: towerBase, material: wingBlueMat });

    // Vertical white BLUEBIRD lettering + gold 3-point crown flush on outer face of each tower
    const towerDecal = new THREE.PlaneGeometry(0.18, 0.56);
    towerDecal.rotateY(side * Math.PI * 0.5);
    towerDecal.translate(side * 0.022, 0.01, 0);
    towerDecal.rotateX(0.42);
    towerDecal.rotateZ(side * 0.032);
    towerDecal.translate(side * 0.808, 1.09, 1.73);
    entries.push({ geometry: towerDecal, material: towerDecalMat });
  }

  // Straight, sleek Upper Airfoil Blade (y = 1.435, z = +1.89, chord 0.23, clean subtle -0.020 rad angle):
  // Vibrant Petty Blue #14b8f5 main span + 2 longitudinal center stripes + pure #ffffff endcaps aligned cleanly over towers
  const mainBlade = createAeroAirfoilGeometry(1.62, 0.034, 0.23);
  mainBlade.rotateX(-0.020);
  mainBlade.translate(0, 1.435, 1.89);
  entries.push({ geometry: mainBlade, material: wingBlueMat });

  // Twin longitudinal center racing stripes at x = ±0.08 (0.040m #ffffff + 0.020m #facc15 inner accent)
  for (const side of [-1, 1] as const) {
    const centerWhiteStripe = createAeroAirfoilGeometry(0.040, 0.0365, 0.231);
    centerWhiteStripe.rotateX(-0.020);
    centerWhiteStripe.translate(side * 0.090, 1.435, 1.89);
    entries.push({ geometry: centerWhiteStripe, material: wingWhiteTipMat });

    const centerGoldStripe = createAeroAirfoilGeometry(0.020, 0.0365, 0.231);
    centerGoldStripe.rotateX(-0.020);
    centerGoldStripe.translate(side * 0.060, 1.435, 1.89);
    entries.push({ geometry: centerGoldStripe, material: goldTrimMat });

    // Outer white endcaps (#ffffff at x = ±0.830) + crisp gold pinstripe collar
    const goldPin = createAeroAirfoilGeometry(0.008, 0.037, 0.233);
    goldPin.rotateX(-0.020);
    goldPin.translate(side * 0.810, 1.435, 1.89);
    entries.push({ geometry: goldPin, material: goldTrimMat });

    const endTip = createAeroAirfoilGeometry(0.036, 0.036, 0.232);
    endTip.rotateX(-0.020);
    endTip.translate(side * 0.830, 1.435, 1.89);
    entries.push({ geometry: endTip, material: wingWhiteTipMat });
  }

  // Rear face of upper airfoil blade (y = 1.438, z = +2.008): crisp white "REX-OIL" lettering facing rearward
  const wingRearTextMat = mkBlackbirdDecalMat(getBlackbirdWingRearTextTexture(), -3);
  const wingRearTextGeo = new THREE.PlaneGeometry(0.72, 0.032);
  wingRearTextGeo.rotateX(-0.020);
  wingRearTextGeo.translate(0, 1.438, 2.008);
  entries.push({ geometry: wingRearTextGeo, material: wingRearTextMat });

  // 3. Aero Nosecone (unchanged silhouette), Flush Contoured Lower Intake + Embedded Straight Fog Lamps,
  //    Visible Front Fender Extractors, Aerodynamic Bullet Mirrors, Boom Tubes & Vivid 3-Chamber Mopar Rear Fascia
  const bbBloom: OpticalBloomSpriteSpec[] = [];

  // Contoured nosecone-conforming solid builder: follows exact s0 quadratic endTaper so neither the lower intake
  // nor the straight amber fog lamps ever clip through the blue nosecone or protrude out at the curved corners.
  const sNose = BLACKBIRD_LOFT_SECTIONS[0];
  const buildContouredNoseBox = (
    xMin: number,
    xMax: number,
    yMin: number,
    yMax: number,
    frontProudOffset: number,
    depth: number,
    segs: number
  ): THREE.BufferGeometry => {
    const pos: number[] = [];
    const uv: number[] = [];
    const pushQuad = (
      a: [number, number, number],
      b: [number, number, number],
      c: [number, number, number],
      d: [number, number, number]
    ) => {
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      uv.push(0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0);
    };
    const zF = (x: number) => evalBlackbirdEndTaperZ(sNose, x) - frontProudOffset;
    for (let i = 0; i < segs; i++) {
      const x0 = THREE.MathUtils.lerp(xMin, xMax, i / segs);
      const x1 = THREE.MathUtils.lerp(xMin, xMax, (i + 1) / segs);
      const zf0 = zF(x0);
      const zf1 = zF(x1);
      const zb0 = zf0 + depth;
      const zb1 = zf1 + depth;
      // Front face (-Z outward)
      pushQuad([x0, yMin, zf0], [x0, yMax, zf0], [x1, yMax, zf1], [x1, yMin, zf1]);
      // Top face (+Y outward)
      pushQuad([x0, yMax, zf0], [x0, yMax, zb0], [x1, yMax, zb1], [x1, yMax, zf1]);
      // Bottom face (-Y outward)
      pushQuad([x0, yMin, zb0], [x0, yMin, zf0], [x1, yMin, zf1], [x1, yMin, zb1]);
      if (i === 0) {
        // Left cap (-X outward)
        pushQuad([x0, yMin, zb0], [x0, yMax, zb0], [x0, yMax, zf0], [x0, yMin, zf0]);
      }
      if (i === segs - 1) {
        // Right cap (+X outward)
        pushQuad([x1, yMin, zf1], [x1, yMax, zf1], [x1, yMax, zb1], [x1, yMin, zb1]);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    return geo;
  };

  // Lower Nosecone Air Intake (#07090e) + Slim Dark Front Grille Bars (#0f172a) flush to nosecone curve
  entries.push({
    geometry: buildContouredNoseBox(-0.54, 0.54, 0.178, 0.272, 0.005, 0.04, 14),
    material: noseIntakeMat,
  });
  entries.push({
    geometry: buildContouredNoseBox(-0.30, 0.30, 0.208, 0.216, 0.009, 0.022, 8),
    material: frontLipMat,
  });
  entries.push({
    geometry: buildContouredNoseBox(-0.30, 0.30, 0.236, 0.244, 0.009, 0.022, 8),
    material: frontLipMat,
  });
  entries.push({
    geometry: buildContouredNoseBox(-0.55, 0.55, 0.268, 0.278, 0.007, 0.022, 14),
    material: frontLipMat,
  });

  // Contoured dark chin front lip tucked cleanly underneath lower intake (y = 0.168, width = 1.04)
  entries.push({
    geometry: buildContouredNoseBox(-0.52, 0.52, 0.156, 0.176, -0.012, 0.088, 12),
    material: frontLipMat,
  });

  // Crisp nosecone-to-hood recessed shutline crease (z = -1.56) so nosecone reads sculpted rather than flat
  const noseHoodSeam = createBeveledBox(1.52, 0.005, 0.012, 0.001, 1);
  noseHoodSeam.rotateX(-0.08);
  noseHoodSeam.translate(0, 0.680, -1.56);
  entries.push({ geometry: noseHoodSeam, material: popUpSeamNavyMat });

  // Reusable aerodynamic Mopar bullet mirror profile (radius = 0.042, length = 0.11, rotated +PI/2 around X)
  const buildBulletMirrorHousingGeo = (): THREE.BufferGeometry => {
    const profile: THREE.Vector2[] = [
      new THREE.Vector2(0.0001, -0.055),
      new THREE.Vector2(0.014, -0.051),
      new THREE.Vector2(0.028, -0.036),
      new THREE.Vector2(0.037, -0.012),
      new THREE.Vector2(0.0415, 0.018),
      new THREE.Vector2(0.042, 0.048),
      new THREE.Vector2(0.0405, 0.055),
      new THREE.Vector2(0.036, 0.055),
      new THREE.Vector2(0.036, 0.046),
    ];
    const geo = new THREE.LatheGeometry(profile, 18);
    geo.rotateX(Math.PI * 0.5);
    geo.computeVertexNormals();
    return geo;
  };

  for (const side of [-1, 1] as const) {
    // Closed Pop-Up Headlight Doors with crisp flush dark navy #0c4a6e shutline creases aligned to exact nose ramp
    const lidPitch = -0.445;
    const lidSeamBorder = createBeveledBox(0.31, 0.009, 0.225, 0.002, 1);
    lidSeamBorder.rotateX(lidPitch);
    lidSeamBorder.translate(side * 0.47, 0.579, -1.84);
    entries.push({ geometry: lidSeamBorder, material: popUpSeamNavyMat });

    const lidCapBlue = createBeveledBox(0.284, 0.011, 0.198, 0.002, 1);
    lidCapBlue.rotateX(lidPitch);
    lidCapBlue.translate(side * 0.47, 0.5815, -1.84);
    entries.push({ geometry: lidCapBlue, material: pal.solidPaintMat });

    // 2 Straight Auxiliary Amber Race/Fog Lamps (#f59e0b, emissiveIntensity 0.85, 100% embedded inside lower air intake)
    // Exact x = ±0.38, y = 0.225, width = 0.14, height = 0.045, depth = 0.018, rotation.x = 0.0 (zero clipping!)
    const lampX0 = side === -1 ? -0.45 : 0.31;
    const lampX1 = side === -1 ? -0.31 : 0.45;
    entries.push({
      geometry: buildContouredNoseBox(lampX0 - 0.005, lampX1 + 0.005, 0.225 - 0.026, 0.225 + 0.026, 0.007, 0.018, 4),
      material: popUpSeamNavyMat,
    });
    entries.push({
      geometry: buildContouredNoseBox(lampX0, lampX1, 0.225 - 0.0225, 0.225 + 0.0225, 0.010, 0.018, 4),
      material: auxAmberLampMat,
    });

    bbBloom.push({
      x: side * 0.38,
      y: 0.225,
      z: evalBlackbirdEndTaperZ(sNose, side * 0.38) - 0.026,
      scaleX: 0.24,
      scaleY: 0.14,
      color: 0xf59e0b,
      opacity: 0.34,
    });

    // 2x Visible Beveled Front Fender Air Extractor Scoops (x = ±0.74, y = 0.715, z = -1.18, width 0.14, height 0.055, depth 0.28)
    // Vibrant Petty Blue #14b8f5 housing with deep recessed #06080e rear vent mouth (width 0.11, height 0.038)
    const scoopShape = new THREE.Shape();
    scoopShape.moveTo(-0.14, -0.0275); // Front (-Z) seated flush into fender
    scoopShape.lineTo(0.14, -0.0275);  // Rear (+Z) base
    scoopShape.lineTo(0.14, 0.0275);   // Rear (+Z) crest (total height 0.055)
    scoopShape.quadraticCurveTo(0.01, 0.025, -0.14, -0.014);
    scoopShape.closePath();
    const scoopGeo = new THREE.ExtrudeGeometry(scoopShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 2,
      curveSegments: 10,
    });
    scoopGeo.translate(0, 0, -0.07);
    scoopGeo.rotateY(-Math.PI * 0.5);
    scoopGeo.translate(side * 0.74, 0.715, -1.18);
    entries.push({ geometry: scoopGeo, material: wingBlueMat });

    const scoopVent = createBeveledBox(0.11, 0.038, 0.016, 0.002, 1);
    scoopVent.translate(side * 0.74, 0.714, -1.036);
    entries.push({ geometry: scoopVent, material: bbWheelWellMat });

    // Side-Exit NASCAR Boom Tubes (2x): #090c12 Thermal Shield Plate + Chrome Rectangular Tip seated tightly against flank
    const heatShield = createBeveledBox(0.02, 0.09, 0.34, 0.003, 1);
    heatShield.translate(side * 0.910, 0.21, 0.68);
    entries.push({ geometry: heatShield, material: rearPanelMat });

    const boomTube = createBeveledBox(0.055, 0.048, 0.26, 0.004, 1);
    boomTube.translate(side * 0.920, 0.205, 0.68);
    entries.push({ geometry: boomTube, material: boomTubeChromeMat });

    // Twin-port dark exhaust bore inset on outer chrome face (x = ±0.946)
    const boomBoreFront = createBeveledBox(0.010, 0.032, 0.105, 0.002, 1);
    boomBoreFront.translate(side * 0.946, 0.205, 0.618);
    entries.push({ geometry: boomBoreFront, material: pal.exhaustBoreMat });

    const boomBoreRear = createBeveledBox(0.010, 0.032, 0.105, 0.002, 1);
    boomBoreRear.translate(side * 0.946, 0.205, 0.742);
    entries.push({ geometry: boomBoreRear, material: pal.exhaustBoreMat });

    // Aerodynamic Bullet Door Mirrors (2x): conical/oval #14b8f5 body (radius = 0.042, length = 0.11, rotation.x = PI/2)
    // + #0f172a stalk (height = 0.05) at x = ±0.93, y = 0.78, z = -0.34 (prompt +0.34) + reflective #cbd5e1 rear mirror face
    const mirrorFoot = createBeveledBox(0.028, 0.012, 0.056, 0.002, 1);
    mirrorFoot.translate(side * 0.896, 0.724, -0.34);
    entries.push({ geometry: mirrorFoot, material: bPillarMat });

    const mirrorStalk = createBeveledBox(0.016, 0.052, 0.034, 0.003, 1);
    mirrorStalk.rotateZ(-side * 0.42);
    mirrorStalk.translate(side * 0.914, 0.748, -0.34);
    entries.push({ geometry: mirrorStalk, material: bPillarMat });

    const bulletBody = buildBulletMirrorHousingGeo();
    bulletBody.translate(side * 0.93, 0.78, -0.34);
    entries.push({ geometry: bulletBody, material: wingBlueMat });

    const mirrorGlass = new THREE.CircleGeometry(0.036, 16);
    mirrorGlass.translate(side * 0.93, 0.78, -0.34 + 0.051);
    entries.push({ geometry: mirrorGlass, material: bulletMirrorGlassMat });

    // Chrome classic Mopar flush door handle
    const doorHandle = createBeveledBox(0.016, 0.018, 0.115, 0.003, 1);
    doorHandle.translate(side * 0.928, 0.65, 0.28);
    entries.push({ geometry: doorHandle, material: nascarChromeMat });
  }

  // Vivid Classic Mopar Rear Fascia:
  // Recessed #090c12 Panel (1.64 × 0.21) framed by 4-sided Chrome Ring (thickness 0.018 at y = 0.52, z = +1.982)
  const rearPanel = createBeveledBox(1.64, 0.21, 0.024, 0.004, 1);
  rearPanel.translate(0, 0.52, 1.974);
  entries.push({ geometry: rearPanel, material: rearPanelMat });

  const rearFrameTop = createBeveledBox(1.676, 0.018, 0.022, 0.003, 1);
  rearFrameTop.translate(0, 0.52 + 0.105 + 0.009, 1.982);
  entries.push({ geometry: rearFrameTop, material: nascarChromeMat });

  const rearFrameBot = createBeveledBox(1.676, 0.018, 0.022, 0.003, 1);
  rearFrameBot.translate(0, 0.52 - 0.105 - 0.009, 1.982);
  entries.push({ geometry: rearFrameBot, material: nascarChromeMat });

  for (const side of [-1, 1] as const) {
    const rearFrameSide = createBeveledBox(0.018, 0.246, 0.022, 0.003, 1);
    rearFrameSide.translate(side * (0.82 + 0.009), 0.52, 1.982);
    entries.push({ geometry: rearFrameSide, material: nascarChromeMat });

    // 3-Segment Wide Mopar Taillights per side (y = 0.52, z = +1.988, height = 0.105, depth = 0.022):
    // 1) Main ruby red brake/tail block (#ef4444, emissiveIntensity 1.15, width = 0.42 at x = ±0.46)
    const redTail = createBeveledBox(0.42, 0.105, 0.022, 0.003, 1);
    redTail.translate(side * 0.46, 0.52, 1.988);
    entries.push({ geometry: redTail, material: rearTailRedMat });

    // 2) Outer amber turn signal (#f59e0b, emissiveIntensity 0.95, width = 0.10 at x = ±0.72)
    const amberTip = createBeveledBox(0.10, 0.105, 0.022, 0.003, 1);
    amberTip.translate(side * 0.72, 0.52, 1.988);
    entries.push({ geometry: amberTip, material: rearTailAmberMat });

    // 3) Inner white reverse lamp (#f8fafc, emissiveIntensity 0.75, width = 0.08 at x = ±0.21)
    const reverseLamp = createBeveledBox(0.08, 0.105, 0.022, 0.003, 1);
    reverseLamp.translate(side * 0.21, 0.52, 1.988);
    entries.push({ geometry: reverseLamp, material: rearTailReverseMat });

    // Crisp chrome chamber dividers separating reverse / ruby / amber lenses
    const innerDivider = createBeveledBox(0.007, 0.109, 0.025, 0.001, 1);
    innerDivider.translate(side * 0.25, 0.52, 1.988);
    entries.push({ geometry: innerDivider, material: nascarChromeMat });

    const outerDivider = createBeveledBox(0.007, 0.109, 0.025, 0.001, 1);
    outerDivider.translate(side * 0.67, 0.52, 1.988);
    entries.push({ geometry: outerDivider, material: nascarChromeMat });

    bbBloom.push({
      x: side * 0.46,
      y: 0.52,
      z: 2.016,
      scaleX: 0.58,
      scaleY: 0.24,
      color: 0xef4444,
      opacity: 0.44,
    });
  }

  // Centered KNG-43 License Plate (preserved at x = 0, y = 0.52, cleanly clearing ±0.17 inner reverse lamps)
  const plateBack = createBeveledBox(0.326, 0.112, 0.010, 0.002, 1);
  plateBack.translate(0, 0.52, 1.990);
  entries.push({ geometry: plateBack, material: windowTrimMat });

  const plateMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      map: getBlackbirdPlateTexture(),
      roughness: 0.34,
      metalness: 0.10,
      envMapIntensity: 0.28,
      fog: false,
    })
  );
  const platePlane = new THREE.PlaneGeometry(0.312, 0.100);
  platePlane.translate(0, 0.52, 1.996);
  entries.push({ geometry: platePlane, material: plateMat });

  // Bright Mirror-Chrome Mopar Rear Bumper (#e2e8f0, metalness 0.94, roughness 0.14: 1.72 × 0.075 × 0.085 at x = 0, y = 0.30, z = +1.995)
  const rearBumper = createBeveledBox(1.72, 0.075, 0.085, 0.012, 2);
  rearBumper.translate(0, 0.30, 1.995);
  entries.push({ geometry: rearBumper, material: rearBumperChromeMat });

  for (const side of [-1, 1] as const) {
    const bumperWing = createBeveledBox(0.068, 0.072, 0.17, 0.009, 2);
    bumperWing.rotateY(side * 0.18);
    bumperWing.translate(side * 0.865, 0.30, 1.930);
    entries.push({ geometry: bumperWing, material: rearBumperChromeMat });

    // Symmetrical Dual Chrome Rear Exhaust Tips tucked cleanly under the Mopar chrome bumper (x = ±0.46, y = 0.215)
    const rearTip = new THREE.CylinderGeometry(0.032, 0.032, 0.14, 14);
    rearTip.rotateX(Math.PI * 0.5);
    rearTip.translate(side * 0.46, 0.215, 1.955);
    entries.push({ geometry: rearTip, material: boomTubeChromeMat });

    const rearTipBore = new THREE.CylinderGeometry(0.025, 0.025, 0.018, 14);
    rearTipBore.rotateX(Math.PI * 0.5);
    rearTipBore.translate(side * 0.46, 0.215, 2.020);
    entries.push({ geometry: rearTipBore, material: pal.exhaustBoreMat });
  }

  addOpticalBloomSprites(res, pitchGroup, bbBloom);

  // 4. Reflective Hardtop Glass Greenhouse with Slim 0.045m #0f172a B-Pillar at z = +0.22 (prompt -0.22),
  //    Dark Navy (#0c4a6e) 16% "BLUEBIRD V8" Gold Sunstrip & Driver's Side NASCAR Safety Window Net
  const sCowl = BLACKBIRD_LOFT_SECTIONS[6];
  const sWsTop = BLACKBIRD_LOFT_SECTIONS[7];
  const sRoofRear = BLACKBIRD_LOFT_SECTIONS[8];
  const sBackBase = BLACKBIRD_LOFT_SECTIONS[9];

  entries.push({
    geometry: buildBlackbirdTopGlassQuad(sCowl, sWsTop, 0.045, 0.01, 0.99, 0.003),
    material: windowTrimMat,
  });
  entries.push({
    geometry: buildBlackbirdTopGlassQuad(sCowl, sWsTop, 0.070, 0.03, 0.97, 0.006),
    material: bbGlassMat,
  });
  const sunstripMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      map: getBlackbirdSunstripTexture(),
      roughness: 0.22,
      metalness: 0.08,
      clearcoat: 0.68,
      clearcoatRoughness: 0.10,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      fog: false,
    })
  );
  entries.push({
    geometry: buildBlackbirdTopGlassQuad(sCowl, sWsTop, 0.072, 0.81, 0.97, 0.0095, true),
    material: sunstripMat,
  });

  // Flush Superbird Aero Rear Window (s8 -> s9)
  entries.push({
    geometry: buildBlackbirdTopGlassQuad(sRoofRear, sBackBase, 0.065, 0.02, 0.98, 0.003),
    material: windowTrimMat,
  });
  entries.push({
    geometry: buildBlackbirdTopGlassQuad(sRoofRear, sBackBase, 0.095, 0.05, 0.95, 0.006),
    material: bbGlassMat,
  });

  // Long Fluid Hardtop Side Windows separated ONLY by a razor-slim 0.045m #0f172a B-pillar centered at z = +0.28 (elongated roof)
  for (const side of [-1, 1] as const) {
    const frontBot: [number, number][] = [
      [-0.40, 0.732],
      [-0.04, 0.732],
      [0.2575, 0.740],
    ];
    const frontTop: [number, number][] = [
      [-0.40, 0.758],
      [-0.04, 1.094],
      [0.2575, 1.090],
    ];
    entries.push({ geometry: buildBlackbirdSideWindowQuad(side, frontBot, frontTop, 0.004), material: bbGlassMat });

    // Slim 0.045m Hardtop B-pillar (#0f172a, z = +0.2575..+0.3025)
    const bPillarBot: [number, number][] = [
      [0.2575, 0.736],
      [0.3025, 0.738],
    ];
    const bPillarTop: [number, number][] = [
      [0.2575, 1.098],
      [0.3025, 1.097],
    ];
    entries.push({ geometry: buildBlackbirdSideWindowQuad(side, bPillarBot, bPillarTop, 0.0055), material: bPillarMat });

    // Long sweeping rear hardtop quarter glass (z = +0.3025..+0.96)
    const rearBot: [number, number][] = [
      [0.3025, 0.741],
      [0.60, 0.750],
      [0.96, 0.764],
    ];
    const rearTop: [number, number][] = [
      [0.3025, 1.089],
      [0.60, 1.084],
      [0.96, 0.868],
    ];
    entries.push({ geometry: buildBlackbirdSideWindowQuad(side, rearBot, rearTop, 0.004), material: bbGlassMat });
  }

  // Discreet NASCAR Woven Safety Window Net on driver's front window (left side = -1, ahead of z = +0.28 B-pillar)
  const netTopZ = [-0.10, 0.24];
  const netBotZ = [-0.26, 0.24];
  for (let h = 0; h < 5; h++) {
    const f = 0.14 + (h / 4) * 0.74;
    const zStart = THREE.MathUtils.lerp(netBotZ[0], netTopZ[0], f);
    const zEnd = THREE.MathUtils.lerp(netBotZ[1], netTopZ[1], f);
    const yStart = THREE.MathUtils.lerp(0.745, 1.076, f);
    const yEnd = THREE.MathUtils.lerp(0.748, 1.073, f);
    const pA = sampleBlackbirdGreenhouseSide(zStart, yStart, -1);
    const pB = sampleBlackbirdGreenhouseSide(zEnd, yEnd, -1);
    entries.push({
      geometry: createTubeSegment([pA[0] - 0.010, pA[1], pA[2]], [pB[0] - 0.010, pB[1], pB[2]], 0.0045, 6),
      material: windowNetMat,
    });
  }
  for (let v = 0; v < 6; v++) {
    const u = v / 5;
    const zB = THREE.MathUtils.lerp(netBotZ[0], netBotZ[1], u);
    const zT = THREE.MathUtils.lerp(netTopZ[0], netTopZ[1], u);
    const pA = sampleBlackbirdGreenhouseSide(zB, 0.752, -1);
    const pB = sampleBlackbirdGreenhouseSide(zT, 1.072, -1);
    entries.push({
      geometry: createTubeSegment([pA[0] - 0.010, pA[1], pA[2]], [pB[0] - 0.010, pB[1], pB[2]], 0.0045, 6),
      material: windowNetMat,
    });
  }

  // 5. High-Impact NASCAR #43 Livery:
  //    - Giant Door "43" + 4 Contingency Decals (NO mid-door stripe, NO nosecone side stripe!)
  //    - Triple Continuous Rocker Panel Stripe (y = 0.22..0.295: #ffffff 0.035m + #facc15 0.025m + #ef4444 0.015m)
  //    - White/#ef4444 Rear Mopar Tail-Band (z = +1.50..+1.66) with #0c4a6e "V8" emblem at y = 0.52
  //    - Large Hood "REX-OIL" + Emissive 3-Point Gold Crown + Giant Roof "43"
  const rockerStripeMat = mkBlackbirdDecalMat(getBlackbirdRockerStripeTexture(), -1);
  const tailBandDeckMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      map: getBlackbirdTailBandDeckTexture(),
      roughness: 0.22,
      metalness: 0.06,
      clearcoat: 0.80,
      clearcoatRoughness: 0.12,
      envMapIntensity: 0.74,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      fog: false,
    })
  );

  for (const side of [-1, 1] as const) {
    // A) Triple Continuous Rocker Panel Stripe along lower sill (y = 0.220..0.295, strictly between front & rear arches — ZERO nosecone stripe!)
    entries.push({
      geometry: buildBlackbirdSideBandGeo(
        side,
        [-0.75, -0.46, -0.04, 0.60, 0.87],
        () => 0.220,
        () => 0.295,
        0.006
      ),
      material: rockerStripeMat,
    });

    // B) Door flank band (z = -0.74 -> +0.96, y = 0.24..0.74) carrying GIANT "43" + 4 Contingency Decals behind front wheel arch
    entries.push({
      geometry: buildBlackbirdSideBandGeo(
        side,
        [-0.74, -0.46, -0.04, 0.60, 0.96],
        () => 0.24,
        () => 0.74,
        0.0085,
        0.46
      ),
      material: mkBlackbirdDecalMat(getBlackbirdDoorLiveryTexture(side), -3),
    });

    // C) Classic Mopar Vertical Tail-Band (white #ffffff with 0.02m #ef4444 borders + #0c4a6e "V8" at y = 0.52, z = +1.50..+1.66)
    const zArchEnd = rAxleZ + archRadius; // +1.604
    const cheekTopY = wheelYLocal + archRadius + 0.008; // 0.692
    const evalRearBandBottomY = (z: number): number => {
      const dz = z - rAxleZ;
      if (Math.abs(dz) < archRadius - 0.002) {
        return Math.max(0.24, wheelYLocal + Math.sqrt(Math.max(0, archRadius * archRadius - dz * dz)) + 0.010);
      }
      return 0.24;
    };
    const evalRearBandTopY = (z: number): number => {
      const t = THREE.MathUtils.clamp((z - 1.52) / (1.98 - 1.52), 0, 1);
      return 0.75 + (0.72 - 0.75) * t;
    };
    const evalRearBandX = (z: number, y: number): number => {
      const t = THREE.MathUtils.clamp((z - 1.52) / (1.98 - 1.52), 0, 1);
      const bltX = 0.94 + (0.88 - 0.94) * t;
      const bltY = 0.75 + (0.72 - 0.75) * t;
      if (z <= zArchEnd + 1e-4) {
        if (y <= cheekTopY) return 0.985;
        const u = THREE.MathUtils.clamp((y - cheekTopY) / Math.max(1e-4, bltY - cheekTopY), 0, 1);
        return 0.985 + (bltX - 0.985) * u;
      }
      const uAfter = THREE.MathUtils.clamp((z - zArchEnd) / Math.max(1e-4, 1.98 - zArchEnd), 0, 1);
      const flrX = 0.985 + (0.94 - 0.985) * uAfter;
      const botX = 0.89 + (0.85 - 0.89) * t;
      const botY = 0.17 + (0.21 - 0.17) * t;
      const flrY = 0.50 + (0.48 - 0.50) * t;
      if (y <= flrY) {
        const uy = THREE.MathUtils.clamp((y - botY) / Math.max(1e-4, flrY - botY), 0, 1);
        return botX + (flrX - botX) * uy;
      }
      const uy = THREE.MathUtils.clamp((y - flrY) / Math.max(1e-4, bltY - flrY), 0, 1);
      return flrX + (bltX - flrX) * uy;
    };
    const tailBandZKnots = [1.50, 1.54, 1.58, zArchEnd, 1.66] as const;
    const tbPos: number[] = [];
    const tbUv: number[] = [];
    const tbA = new THREE.Vector3();
    const tbB = new THREE.Vector3();
    const tbC = new THREE.Vector3();
    const tbE1 = new THREE.Vector3();
    const tbE2 = new THREE.Vector3();
    const tbN = new THREE.Vector3();
    const tbU = (z: number) => (side === -1 ? (z - 1.50) / 0.16 : (1.66 - z) / 0.16);
    const tbV = (y: number) => THREE.MathUtils.clamp((y - 0.24) / 0.51, 0, 1);
    const pushTbTri = (
      p0: [number, number, number],
      p1: [number, number, number],
      p2: [number, number, number]
    ) => {
      tbA.set(...p0);
      tbB.set(...p1);
      tbC.set(...p2);
      tbE1.subVectors(tbB, tbA);
      tbE2.subVectors(tbC, tbA);
      tbN.crossVectors(tbE1, tbE2);
      if (tbN.lengthSq() < 1e-11) return;
      tbN.normalize();
      const off = 0.008;
      tbPos.push(
        tbA.x + tbN.x * off, tbA.y + tbN.y * off, tbA.z + tbN.z * off,
        tbB.x + tbN.x * off, tbB.y + tbN.y * off, tbB.z + tbN.z * off,
        tbC.x + tbN.x * off, tbC.y + tbN.y * off, tbC.z + tbN.z * off
      );
      tbUv.push(tbU(p0[2]), tbV(p0[1]), tbU(p1[2]), tbV(p1[1]), tbU(p2[2]), tbV(p2[1]));
    };
    for (let k = 0; k < tailBandZKnots.length - 1; k++) {
      const z0 = tailBandZKnots[k];
      const z1 = tailBandZKnots[k + 1];
      const ya0 = evalRearBandBottomY(z0);
      const yb0 = evalRearBandTopY(z0);
      const ya1 = evalRearBandBottomY(z1);
      const yb1 = evalRearBandTopY(z1);
      const ym0 = THREE.MathUtils.clamp(cheekTopY, ya0 + 0.01, yb0 - 0.01);
      const ym1 = THREE.MathUtils.clamp(cheekTopY, ya1 + 0.01, yb1 - 0.01);
      const rA = [ya0, ym0, yb0];
      const rB = [ya1, ym1, yb1];
      for (let r = 0; r < 2; r++) {
        const p00: [number, number, number] = [side * evalRearBandX(z0, rA[r]), rA[r], z0];
        const p01: [number, number, number] = [side * evalRearBandX(z0, rA[r + 1]), rA[r + 1], z0];
        const p11: [number, number, number] = [side * evalRearBandX(z1, rB[r + 1]), rB[r + 1], z1];
        const p10: [number, number, number] = [side * evalRearBandX(z1, rB[r]), rB[r], z1];
        if (side === 1) {
          pushTbTri(p00, p01, p11);
          pushTbTri(p00, p11, p10);
        } else {
          pushTbTri(p00, p10, p11);
          pushTbTri(p00, p11, p01);
        }
      }
    }
    const tailBandGeo = new THREE.BufferGeometry();
    tailBandGeo.setAttribute('position', new THREE.Float32BufferAttribute(tbPos, 3));
    tailBandGeo.setAttribute('uv', new THREE.Float32BufferAttribute(tbUv, 2));
    tailBandGeo.computeVertexNormals();
    const tailBandSideMat = trackMat(
      res,
      new THREE.MeshPhysicalMaterial({
        map: getBlackbirdTailBandSideTexture(side),
        roughness: 0.22,
        metalness: 0.06,
        clearcoat: 0.80,
        clearcoatRoughness: 0.12,
        envMapIntensity: 0.74,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        fog: false,
      })
    );
    entries.push({ geometry: tailBandGeo, material: tailBandSideMat });
  }

  // Mopar Tail-Band top deck bridge wrapping straight across rear trunk under wing towers (z = +1.50..+1.66)
  const deckTailBand = new THREE.PlaneGeometry(0.16, 1.66);
  deckTailBand.rotateZ(Math.PI * 0.5);
  deckTailBand.rotateX(-Math.PI * 0.5 + 0.065);
  deckTailBand.translate(0, 0.764, 1.58);
  entries.push({ geometry: deckTailBand, material: tailBandDeckMat });

  // Large Hood Decal: 3-Point Gold Crown (#facc15, emissiveIntensity 0.15) + "REX-OIL" (#ffffff, #0c4a6e outline, #ef4444 base bar)
  // width = 1.24, height = 0.64 at x = 0, y = 0.708, z = -1.12 (flush with s2..s3 hood slope, clear of ±0.74 scoops)
  const hoodDecalMat = mkBlackbirdDecalMat(getBlackbirdHoodTexture(), -2, {
    emissive: new THREE.Color(0xfacc15),
    emissiveMap: getBlackbirdHoodCrownEmissiveTexture(),
    emissiveIntensity: 0.15,
  });
  const hoodDecalGeo = new THREE.PlaneGeometry(1.24, 0.64);
  hoodDecalGeo.rotateZ(Math.PI);
  hoodDecalGeo.rotateX(-Math.PI * 0.5 - 0.025);
  hoodDecalGeo.translate(0, 0.708, -1.12);
  entries.push({ geometry: hoodDecalGeo, material: hoodDecalMat });

  // Giant Roof "43" centered cleanly on the elongated roof (width = 0.68, height = 0.54 at x = 0, y = 1.137, z = +0.28)
  const roofNumMat = mkBlackbirdDecalMat(getBlackbirdRoofNumberTexture(), -2);
  const roofNumGeo = new THREE.PlaneGeometry(0.68, 0.54);
  roofNumGeo.rotateX(-Math.PI * 0.5 + 0.0156);
  roofNumGeo.translate(0, 1.137, 0.28);
  entries.push({ geometry: roofNumGeo, material: roofNumMat });

  finalizeBatch(res, pal, entries, pitchGroup, null);

  // 6. Beefier NASCAR Deep-Dish Steel Wheels (Vibrant Petty Blue #14b8f5 center, #f1f5f9 chrome lip, #facc15 pinstripe, 5x 0.018m chrome lugs @ r=0.075)
  const wheelFootprints = buildFlushWheelSet(
    res,
    pal,
    {
      frontAxleZ: fAxleZ,
      rearAxleZ: rAxleZ,
      frontHalfTrack,
      rearHalfTrack,
      frontRadius: wheelRadius,
      rearRadius: wheelRadius,
      frontWidth,
      rearWidth,
      frontCamberDeg: -0.9,
      rearCamberDeg: -1.2,
      caliperColor: 0xef4444,
      lipColor: 0xf1f5f9,
      lipMetalness: 0.92,
      lipRoughness: 0.14,
      spokeColor: 0x14b8f5,
      spokeMetalness: 0.35,
      spokeRoughness: 0.25,
      lipStripeColor: 0xfacc15,
      chromeLugNuts: true,
      rimRatio: 0.62,
      extraDish: 0.026,
      whiteSidewallLetters: true,
      spokeStyle: 'nascarSteel',
    },
    wheelsGroup,
    frontSteerPivots,
    wheelSpinPivots
  );

  const minNoseZ = evalBlackbirdEndTaperZ(BLACKBIRD_LOFT_SECTIONS[0], 0);
  const maxTailZ = evalBlackbirdEndTaperZ(BLACKBIRD_LOFT_SECTIONS[BLACKBIRD_LOFT_SECTIONS.length - 1], 0);

  return {
    wheelRadius,
    rearHalfTrack,
    rearAxleZ: rAxleZ,
    wheelFootprints,
    bounds: {
      width: 1.97,
      height: 1.50,
      length: maxTailZ - minNoseZ,
      minZ: minNoseZ,
      maxZ: maxTailZ,
    },
    taillightAnchors: [
      { x: -0.48, y: 0.52 + chassisLiftY, z: 2.005 },
      { x: 0.48, y: 0.52 + chassisLiftY, z: 2.005 },
    ],
    exhaustAnchors: [
      { x: -0.95, y: 0.19 + chassisLiftY, z: 0.68 },
      { x: 0.95, y: 0.19 + chassisLiftY, z: 0.68 },
    ],
    frontLightMat: pal.frontLightMat,
    rearLightMat: pal.rearLightMat,
  };
}

// ==================== 5. F40 COMPETIZIONE (ROSSO CORSA — FERRARI F40 COMPETIZIONE) ====================

// Exact 13-slice smooth & taut Ferrari F40 Competizione lofted cross-sections (-Z = front, +Z = rear -> prompt Z × -1):
// Crisp low planar wedge nose (z = -2.18..-1.42), dead-flat level roof (yLocal = 0.945 -> 1.040m world across z_code = -0.35..+0.35, ZERO peak/bubble),
// collinear ripple-free fastback ramp (z = +0.35..+1.58), and crisp rear deck (z = +2.18).
const F40_LOFT_SECTIONS: readonly LoftedChassisSection[] = [
  { z: -2.18, bottom: [0.66, 0.075], flare: [0.78, 0.172], belt: [0.74, 0.235], roof: [0.74, 0.235], endTaper: { startX: 0.52, spanX: 0.26, dz: 0.036 } }, // 0: Crisp low planar wedge nose (+2.18)
  { z: -1.90, bottom: [0.77, 0.075], flare: [0.87, 0.258], belt: [0.83, 0.362], roof: [0.83, 0.362] }, // 1: Flat wedge hood ramp (+1.90)
  { z: -1.42, bottom: [0.83, 0.075], flare: [0.92, 0.378], belt: [0.87, 0.586], roof: [0.87, 0.586] }, // 2: Over front wheel (+1.42)
  { z: -0.92, bottom: [0.84, 0.075], flare: [0.92, 0.400], belt: [0.85, 0.610], roof: [0.85, 0.610] }, // 3: Windshield base (+0.92)
  { z: -0.35, bottom: [0.83, 0.075], flare: [0.91, 0.415], belt: [0.85, 0.612], roof: [0.585, 0.945] }, // 4: Flat roof front header (1.040m world, +0.35)
  { z:  0.00, bottom: [0.84, 0.075], flare: [0.925, 0.422], belt: [0.858, 0.618], roof: [0.585, 0.945] }, // 5: Level flat roof center (1.040m world)
  { z:  0.35, bottom: [0.85, 0.075], flare: [0.94, 0.432], belt: [0.87, 0.630], roof: [0.585, 0.945] }, // 6: Flat roof rear header (1.040m world, -0.35)
  { z:  0.64, bottom: [0.86, 0.075], flare: [0.95, 0.440], belt: [0.88, 0.645], roof: [0.640, 0.884] }, // 7: Straight fastback buttress entry (-0.64)
  { z:  0.95, bottom: [0.87, 0.078], flare: [0.96, 0.452], belt: [0.896, 0.658], roof: [0.700, 0.820] }, // 8: Collinear upper V8 bay (-0.95)
  { z:  1.26, bottom: [0.88, 0.084], flare: [0.974, 0.462], belt: [0.912, 0.672], roof: [0.759, 0.755] }, // 9: Collinear lower V8 bay (-1.26)
  { z:  1.58, bottom: [0.88, 0.095], flare: [0.985, 0.470], belt: [0.92, 0.685], roof: [0.820, 0.688] }, // 10: Over rear wheel / deck join (-1.58)
  { z:  1.98, bottom: [0.84, 0.130], flare: [0.94, 0.465], belt: [0.88, 0.685], roof: [0.840, 0.685] }, // 11: Rear wing start (-1.98)
  { z:  2.18, bottom: [0.80, 0.170], flare: [0.90, 0.455], belt: [0.85, 0.675], roof: [0.840, 0.678], endTaper: { startX: 0.60, spanX: 0.30, dz: -0.04 } }, // 12: Crisp rear panel (-2.18)
];

// Cached F40 Competizione Procedural CanvasTextures
let cachedF40PlateTex: THREE.CanvasTexture | null = null;
let cachedF40RearMeshTex: THREE.CanvasTexture | null = null;
let cachedF40WingBadgeTex: THREE.CanvasTexture | null = null;
let cachedF40RoundelTex: THREE.CanvasTexture | null = null;

function getF40PlateTexture(): THREE.CanvasTexture {
  if (cachedF40PlateTex) return cachedF40PlateTex;
  const w = 256;
  const h = 96;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e61c24';
    ctx.fillRect(0, 0, 22, h);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 50px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('F-40', w * 0.55, h * 0.54);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedF40PlateTex = tex;
  return tex;
}

function getF40RearMeshTexture(): THREE.CanvasTexture {
  if (cachedF40RearMeshTex) return cachedF40RearMeshTex;
  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#070a0f';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#141b26';
    for (let y = 4; y < h; y += 8) {
      for (let x = (y % 16 === 4 ? 4 : 8); x < w; x += 8) {
        ctx.beginPath();
        ctx.arc(x, y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedF40RearMeshTex = tex;
  return tex;
}

function getF40WingBadgeTexture(): THREE.CanvasTexture {
  if (cachedF40WingBadgeTex) return cachedF40WingBadgeTex;
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    ctx.font = 'italic 900 84px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0f172a';
    ctx.fillText('F40', w * 0.5, h * 0.54);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedF40WingBadgeTex = tex;
  return tex;
}

// Pure White (#ffffff) Racing Roundel with Thin #0f172a Outline & Bold "40"
function getF40RoundelTexture(): THREE.CanvasTexture {
  if (cachedF40RoundelTex) return cachedF40RoundelTex;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const c = size * 0.5;
    const r = size * 0.474;
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#0f172a';
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = '900 280px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('40', c, c + 10);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedF40RoundelTex = tex;
  return tex;
}

function evalF40EndTaperZ(s: LoftedChassisSection, x: number): number {
  if (!s.endTaper) return s.z;
  const ax = Math.abs(x);
  if (ax <= s.endTaper.startX) return s.z;
  const u = (ax - s.endTaper.startX) / Math.max(1e-4, s.endTaper.spanX);
  return s.z + s.endTaper.dz * u * u;
}

function evalF40TopProfile(z: number): { halfX: number; baseY: number; crownY: number } {
  if (z <= F40_LOFT_SECTIONS[0].z) {
    const s = F40_LOFT_SECTIONS[0];
    return { halfX: s.roof[0], baseY: s.roof[1], crownY: s.crownY ?? 0 };
  }
  const last = F40_LOFT_SECTIONS[F40_LOFT_SECTIONS.length - 1];
  if (z >= last.z) {
    return { halfX: last.roof[0], baseY: last.roof[1], crownY: last.crownY ?? 0 };
  }
  for (let i = 0; i < F40_LOFT_SECTIONS.length - 1; i++) {
    const a = F40_LOFT_SECTIONS[i];
    const b = F40_LOFT_SECTIONS[i + 1];
    if (z >= a.z - 1e-4 && z <= b.z + 1e-4) {
      const t = THREE.MathUtils.clamp((z - a.z) / Math.max(1e-5, b.z - a.z), 0, 1);
      return {
        halfX: a.roof[0] + (b.roof[0] - a.roof[0]) * t,
        baseY: a.roof[1] + (b.roof[1] - a.roof[1]) * t,
        crownY: (a.crownY ?? 0) + ((b.crownY ?? 0) - (a.crownY ?? 0)) * t,
      };
    }
  }
  return { halfX: 0.74, baseY: 0.72, crownY: 0 };
}

function evalF40TopY(z: number, x = 0): number {
  const p = evalF40TopProfile(z);
  const u = THREE.MathUtils.clamp(x / Math.max(1e-4, p.halfX), -1, 1);
  return p.baseY + p.crownY * (1 - u * u);
}

function evalF40FlankX(z: number, y: number): number {
  let idx = 0;
  for (let i = 0; i < F40_LOFT_SECTIONS.length - 1; i++) {
    if (z >= F40_LOFT_SECTIONS[i].z - 1e-4 && z <= F40_LOFT_SECTIONS[i + 1].z + 1e-4) {
      idx = i;
      break;
    }
  }
  const sA = F40_LOFT_SECTIONS[idx];
  const sB = F40_LOFT_SECTIONS[idx + 1];
  const tz = THREE.MathUtils.clamp((z - sA.z) / Math.max(1e-5, sB.z - sA.z), 0, 1);
  const botX = sA.bottom[0] + (sB.bottom[0] - sA.bottom[0]) * tz;
  const botY = sA.bottom[1] + (sB.bottom[1] - sA.bottom[1]) * tz;
  const flrX = sA.flare[0] + (sB.flare[0] - sA.flare[0]) * tz;
  const flrY = sA.flare[1] + (sB.flare[1] - sA.flare[1]) * tz;
  const bltX = sA.belt[0] + (sB.belt[0] - sA.belt[0]) * tz;
  const bltY = sA.belt[1] + (sB.belt[1] - sA.belt[1]) * tz;

  if (y <= flrY) {
    const ty = THREE.MathUtils.clamp((y - botY) / Math.max(1e-5, flrY - botY), 0, 1);
    return botX + (flrX - botX) * ty;
  }
  const ty = THREE.MathUtils.clamp((y - flrY) / Math.max(1e-5, bltY - flrY), 0, 1);
  return flrX + (bltX - flrX) * ty;
}

function buildF40SideBandGeo(
  side: -1 | 1,
  zKnots: readonly number[],
  yMin: number,
  yMax: number,
  normalOffset: number,
  midY?: number
): THREE.BufferGeometry {
  const zMin = zKnots[0];
  const zMax = zKnots[zKnots.length - 1];
  const uOfZ = (z: number) => (side === -1 ? (z - zMin) / (zMax - zMin) : (zMax - z) / (zMax - zMin));

  const positions: number[] = [];
  const uvs: number[] = [];
  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _c = new THREE.Vector3();
  const _e1 = new THREE.Vector3();
  const _e2 = new THREE.Vector3();
  const _n = new THREE.Vector3();

  const pushTri = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    uv0: [number, number],
    uv1: [number, number],
    uv2: [number, number]
  ) => {
    _a.set(p0[0], p0[1], p0[2]);
    _b.set(p1[0], p1[1], p1[2]);
    _c.set(p2[0], p2[1], p2[2]);
    _e1.subVectors(_b, _a);
    _e2.subVectors(_c, _a);
    _n.crossVectors(_e1, _e2);
    if (_n.lengthSq() < 1e-11) return;
    _n.normalize();
    positions.push(
      _a.x + _n.x * normalOffset, _a.y + _n.y * normalOffset, _a.z + _n.z * normalOffset,
      _b.x + _n.x * normalOffset, _b.y + _n.y * normalOffset, _b.z + _n.z * normalOffset,
      _c.x + _n.x * normalOffset, _c.y + _n.y * normalOffset, _c.z + _n.z * normalOffset
    );
    uvs.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1]);
  };

  const rows = midY !== undefined && midY > yMin + 0.005 && midY < yMax - 0.005 ? [yMin, midY, yMax] : [yMin, yMax];
  for (let i = 0; i < zKnots.length - 1; i++) {
    const z0 = zKnots[i];
    const z1 = zKnots[i + 1];
    const u0 = uOfZ(z0);
    const u1 = uOfZ(z1);
    for (let r = 0; r < rows.length - 1; r++) {
      const y0 = rows[r];
      const y1 = rows[r + 1];
      const v0 = (y0 - yMin) / Math.max(1e-5, yMax - yMin);
      const v1 = (y1 - yMin) / Math.max(1e-5, yMax - yMin);
      const p00: [number, number, number] = [side * evalF40FlankX(z0, y0), y0, z0];
      const p01: [number, number, number] = [side * evalF40FlankX(z0, y1), y1, z0];
      const p11: [number, number, number] = [side * evalF40FlankX(z1, y1), y1, z1];
      const p10: [number, number, number] = [side * evalF40FlankX(z1, y0), y0, z1];
      if (side === 1) {
        pushTri(p00, p01, p11, [u0, v0], [u0, v1], [u1, v1]);
        pushTri(p00, p11, p10, [u0, v0], [u1, v1], [u1, v0]);
      } else {
        pushTri(p00, p10, p11, [u0, v0], [u1, v0], [u1, v1]);
        pushTri(p00, p11, p01, [u0, v0], [u1, v1], [u0, v1]);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function buildF40TopConformedQuadGeo(
  zKnots: readonly number[],
  xHalfW: number,
  normalOffset: number,
  flipU = false,
  flipV = false
): THREE.BufferGeometry {
  const zMin = zKnots[0];
  const zMax = zKnots[zKnots.length - 1];
  const uL = flipU ? 1 : 0;
  const uR = flipU ? 0 : 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _c = new THREE.Vector3();
  const _e1 = new THREE.Vector3();
  const _e2 = new THREE.Vector3();
  const _n = new THREE.Vector3();

  const pushTri = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    uv0: [number, number],
    uv1: [number, number],
    uv2: [number, number]
  ) => {
    _a.set(...p0);
    _b.set(...p1);
    _c.set(...p2);
    _e1.subVectors(_b, _a);
    _e2.subVectors(_c, _a);
    _n.crossVectors(_e1, _e2);
    if (_n.lengthSq() < 1e-11) return;
    _n.normalize();
    if (_n.y < 0) _n.negate();
    positions.push(
      _a.x + _n.x * normalOffset, _a.y + _n.y * normalOffset, _a.z + _n.z * normalOffset,
      _b.x + _n.x * normalOffset, _b.y + _n.y * normalOffset, _b.z + _n.z * normalOffset,
      _c.x + _n.x * normalOffset, _c.y + _n.y * normalOffset, _c.z + _n.z * normalOffset
    );
    uvs.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1]);
  };

  for (let i = 0; i < zKnots.length - 1; i++) {
    const z0 = zKnots[i];
    const z1 = zKnots[i + 1];
    const y0 = evalF40TopY(z0);
    const y1 = evalF40TopY(z1);
    const v0 = flipV ? 1 - (z0 - zMin) / Math.max(1e-5, zMax - zMin) : (z0 - zMin) / Math.max(1e-5, zMax - zMin);
    const v1 = flipV ? 1 - (z1 - zMin) / Math.max(1e-5, zMax - zMin) : (z1 - zMin) / Math.max(1e-5, zMax - zMin);

    const p0L: [number, number, number] = [-xHalfW, y0, z0];
    const p0R: [number, number, number] = [xHalfW, y0, z0];
    const p1L: [number, number, number] = [-xHalfW, y1, z1];
    const p1R: [number, number, number] = [xHalfW, y1, z1];

    pushTri(p0L, p1L, p1R, [uL, v0], [uL, v1], [uR, v1]);
    pushTri(p0L, p1R, p0R, [uL, v0], [uR, v1], [uR, v0]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function buildF40CrownedTopQuad(
  sA: LoftedChassisSection,
  sB: LoftedChassisSection,
  insetU: number,
  v0: number,
  v1: number,
  normalOffset: number
): THREE.BufferGeometry {
  const crownA = sA.crownY ?? 0;
  const crownB = sB.crownY ?? 0;
  const uMax = 1 - insetU;
  const uKnots = [-uMax, -uMax * 0.5, 0, uMax * 0.5, uMax];

  const sample = (uNorm: number, v: number): [number, number, number] => {
    const halfX = sA.roof[0] + (sB.roof[0] - sA.roof[0]) * v;
    const baseY = sA.roof[1] + (sB.roof[1] - sA.roof[1]) * v;
    const cY = crownA + (crownB - crownA) * v;
    const z = sA.z + (sB.z - sA.z) * v;
    return [uNorm * halfX, baseY + cY * (1 - uNorm * uNorm), z];
  };

  const pos: number[] = [];
  const uv: number[] = [];
  const _va = new THREE.Vector3();
  const _vb = new THREE.Vector3();
  const _vc = new THREE.Vector3();
  const _e1 = new THREE.Vector3();
  const _e2 = new THREE.Vector3();
  const _n = new THREE.Vector3();

  const pushTri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
    _va.set(...a);
    _vb.set(...b);
    _vc.set(...c);
    _e1.subVectors(_vb, _va);
    _e2.subVectors(_vc, _va);
    _n.crossVectors(_e1, _e2);
    if (_n.lengthSq() < 1e-11) return;
    _n.normalize();
    if (_n.y < 0) _n.negate();
    pos.push(
      a[0] + _n.x * normalOffset, a[1] + _n.y * normalOffset, a[2] + _n.z * normalOffset,
      b[0] + _n.x * normalOffset, b[1] + _n.y * normalOffset, b[2] + _n.z * normalOffset,
      c[0] + _n.x * normalOffset, c[1] + _n.y * normalOffset, c[2] + _n.z * normalOffset
    );
    uv.push(0, 0, 0, 1, 1, 1);
  };

  for (let k = 0; k < uKnots.length - 1; k++) {
    const u0 = uKnots[k];
    const u1 = uKnots[k + 1];
    const pBL = sample(u0, v0);
    const pTL = sample(u0, v1);
    const pTR = sample(u1, v1);
    const pBR = sample(u1, v0);
    pushTri(pBL, pTL, pTR);
    pushTri(pBL, pTR, pBR);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

function buildF40ConformedTopSlab(
  x0AtZ: (z: number) => number,
  x1AtZ: (z: number) => number,
  zKnots: readonly number[],
  liftBase: number,
  thickness: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const pushQuad = (
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    d: readonly [number, number, number]
  ) => {
    positions.push(
      a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2],
      a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]
    );
    uvs.push(0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0);
  };

  const botL: [number, number, number][] = [];
  const botR: [number, number, number][] = [];
  const topL: [number, number, number][] = [];
  const topR: [number, number, number][] = [];

  for (let i = 0; i < zKnots.length; i++) {
    const z = zKnots[i];
    const y0 = evalF40TopY(z) + liftBase;
    const y1 = y0 + thickness;
    const xl = x0AtZ(z);
    const xr = x1AtZ(z);
    botL.push([xl, y0, z]);
    botR.push([xr, y0, z]);
    topL.push([xl, y1, z]);
    topR.push([xr, y1, z]);
  }

  for (let i = 0; i < zKnots.length - 1; i++) {
    pushQuad(topL[i], topL[i + 1], topR[i + 1], topR[i]);
    pushQuad(botL[i], botL[i + 1], topL[i + 1], topL[i]);
    pushQuad(botR[i], topR[i], topR[i + 1], botR[i + 1]);
  }
  pushQuad(botL[0], topL[0], topR[0], botR[0]);
  const last = zKnots.length - 1;
  pushQuad(botL[last], botR[last], topR[last], topL[last]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function buildF40(
  res: BuildResources,
  bodyGroup: THREE.Group,
  wheelsGroup: THREE.Group,
  frontSteerPivots: THREE.Group[],
  wheelSpinPivots: THREE.Group[],
  _taillightMats: THREE.MeshBasicMaterial[],
  taillightEmissiveMats: THREE.MeshStandardMaterial[]
): BuiltCarSubResult {
  // Vibrant Rosso Corsa (#e61c24, roughness 0.19, metalness 0.24, clearcoat 0.90, clearcoatRoughness 0.08, emissive #450a0a @ 0.12)
  const pal = createCarMaterialPalette(res, 'chrono', {
    solidColor: 0xe61c24,
    roughness: 0.19,
    metalness: 0.24,
    clearcoat: 0.90,
    clearcoatRoughness: 0.08,
    envMapIntensity: 0.98,
    headlightColor: 0xf8fafc,
  });
  pal.solidPaintMat.flatShading = false;
  pal.solidPaintMat.emissive.setHex(0x450a0a);
  pal.solidPaintMat.emissiveIntensity = 0.12;

  // Authentic Ferrari F40 wheelbase (2.54m) & flush Competition 5-spoke fitment:
  // Front: r = 0.335, w = 0.28, x = ±0.78 | Rear: r = 0.355, w = 0.32, x = ±0.82
  const chassisLiftY = 0.095;
  const fAxleZ = -1.24;
  const rAxleZ = 1.30;
  const frontRadius = 0.335;
  const rearRadius = 0.355;
  const frontWidth = 0.28;
  const rearWidth = 0.32;
  const frontWheelYLocal = frontRadius - chassisLiftY; // 0.240 local -> 0.335 world (arch apex 0.581 < 0.599 front belt)
  const rearWheelYLocal = rearRadius - chassisLiftY; // 0.260 local -> 0.355 world (arch apex 0.623 < 0.673 rear belt)
  const frontArchR = 0.341;
  const rearArchR = 0.363;
  const frontHalfTrack = 0.78;
  const rearHalfTrack = 0.82;

  const pitchGroup = new THREE.Group();
  pitchGroup.position.y = chassisLiftY;
  bodyGroup.add(pitchGroup);
  const entries: StaticMeshEntry[] = [];

  const f40WheelWellMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x06080e,
      roughness: 0.95,
      metalness: 0.02,
      envMapIntensity: 0.05,
      fog: false,
    })
  );

  // 1. Smooth-shaded indexed 11-slice Ferrari F40 Competizione lofted chassis
  const loft = buildLoftedChassis(F40_LOFT_SECTIONS, {
    axlesZ: [fAxleZ, rAxleZ],
    wheelY: frontWheelYLocal,
    archRadius: frontArchR,
    axleWheelYs: [frontWheelYLocal, rearWheelYLocal],
    axleArchRadii: [frontArchR, rearArchR],
    segments: 16,
    archBevel: 0.005,
    returnFlangeDx: 0.072,
    tubInnerX: 0.42,
    boxFlareX: 0.935,
    axleBoxFlareXs: [0.935, 0.992],
    cornerBevel: 0,
    faceted: false,
    smoothShell: true,
    rearHatchAperture: {
      z0: 0.64,
      z1: 1.58,
      insetU: 0.18,
      insetV: 0.04,
    },
  });
  const smoothBodyMesh = new THREE.Mesh(trackGeo(res, loft.bodyGeo), pal.solidPaintMat);
  pitchGroup.add(smoothBodyMesh);
  entries.push({ geometry: loft.wheelWellGeo, material: f40WheelWellMat });

  // Dedicated Ferrari F40 Competizione PBR materials
  const f40VoidMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x06080e,
      roughness: 0.94,
      metalness: 0.04,
      envMapIntensity: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      fog: false,
    })
  );
  const f40VentVaneMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.56,
      metalness: 0.28,
      envMapIntensity: 0.34,
      fog: false,
    })
  );
  const f40TrimDarkMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.50,
      metalness: 0.22,
      envMapIntensity: 0.30,
      fog: false,
    })
  );
  const f40FrontTrackMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x090c12,
      roughness: 0.36,
      metalness: 0.24,
      envMapIntensity: 0.34,
      fog: false,
    })
  );
  const f40DiffuserMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x0b0f17,
      roughness: 0.54,
      metalness: 0.20,
      envMapIntensity: 0.26,
      fog: false,
    })
  );
  const f40PillarBlackMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x0b0f17,
      roughness: 0.25,
      metalness: 0.18,
      envMapIntensity: 0.45,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      fog: false,
    })
  );
  const f40SideGasketMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x0b0f17,
      roughness: 0.25,
      metalness: 0.18,
      envMapIntensity: 0.45,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      fog: false,
    })
  );
  const f40PopSeamMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      roughness: 0.42,
      metalness: 0.18,
      envMapIntensity: 0.28,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      fog: false,
    })
  );
  const f40RearMeshMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      map: getF40RearMeshTexture(),
      roughness: 0.86,
      metalness: 0.18,
      envMapIntensity: 0.22,
      fog: false,
    })
  );
  const f40ChromeMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.08,
      metalness: 0.96,
      envMapIntensity: 1.0,
      fog: false,
    })
  );
  const f40EnginePlenumMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.24,
      metalness: 0.86,
      envMapIntensity: 0.92,
      fog: false,
    })
  );
  const f40ValveRedMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xe61c24,
      emissive: 0x450a0a,
      emissiveIntensity: 0.10,
      roughness: 0.28,
      metalness: 0.24,
      envMapIntensity: 0.54,
      fog: false,
    })
  );
  const f40ExhaustBoreMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x05070a,
      roughness: 0.96,
      metalness: 0.02,
      envMapIntensity: 0.03,
      fog: false,
    })
  );
  const f40WhiteLightMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xf8fafc,
      emissiveIntensity: 1.10,
      roughness: 0.10,
      metalness: 0.08,
      envMapIntensity: 0.82,
      fog: false,
    })
  );
  const f40AmberMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.95,
      roughness: 0.14,
      metalness: 0.08,
      envMapIntensity: 0.60,
      fog: false,
    })
  );
  const f40TailRedMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.50,
      roughness: 0.12,
      metalness: 0.08,
      envMapIntensity: 0.72,
      fog: false,
    })
  );
  taillightEmissiveMats.push(pal.taillightEmitMat, f40TailRedMat);

  const f40AcrylicLensMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      roughness: 0.05,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      envMapIntensity: 1.0,
      fog: false,
    })
  );
  const f40CanopyGlassMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0x0c1420,
      roughness: 0.10,
      metalness: 0.24,
      clearcoat: 0.90,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      fog: false,
    })
  );
  const f40EngineGlassMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      roughness: 0.08,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
      envMapIntensity: 1.0,
      fog: false,
    })
  );
  const f40CrestGoldMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      roughness: 0.26,
      metalness: 0.42,
      envMapIntensity: 0.68,
      fog: false,
    })
  );
  const mkF40DecalMat = (tex: THREE.CanvasTexture, offset = -2) =>
    trackMat(
      res,
      new THREE.MeshPhysicalMaterial({
        map: tex,
        transparent: true,
        alphaTest: 0.03,
        depthWrite: false,
        roughness: 0.20,
        metalness: 0.14,
        clearcoat: 0.90,
        clearcoatRoughness: 0.08,
        envMapIntensity: 0.78,
        polygonOffset: true,
        polygonOffsetFactor: offset,
        polygonOffsetUnits: offset,
        fog: false,
      })
    );

  // Helper matching F40 front nose quadratic taper at s0 (z = -2.18)
  const sNose = F40_LOFT_SECTIONS[0];
  const buildF40ContouredNoseBox = (
    xMin: number,
    xMax: number,
    yMin: number,
    yMax: number,
    frontProudOffset: number,
    depth: number,
    segs: number
  ): THREE.BufferGeometry => {
    const pos: number[] = [];
    const uv: number[] = [];
    const pushQuad = (
      a: [number, number, number],
      b: [number, number, number],
      c: [number, number, number],
      d: [number, number, number]
    ) => {
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      uv.push(0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0);
    };
    const zF = (x: number) => evalF40EndTaperZ(sNose, x) - frontProudOffset;
    for (let i = 0; i < segs; i++) {
      const x0 = THREE.MathUtils.lerp(xMin, xMax, i / segs);
      const x1 = THREE.MathUtils.lerp(xMin, xMax, (i + 1) / segs);
      const zf0 = zF(x0);
      const zf1 = zF(x1);
      const zb0 = zf0 + depth;
      const zb1 = zf1 + depth;
      pushQuad([x0, yMin, zf0], [x0, yMax, zf0], [x1, yMax, zf1], [x1, yMin, zf1]);
      pushQuad([x0, yMax, zf0], [x0, yMax, zb0], [x1, yMax, zb1], [x1, yMax, zf1]);
      pushQuad([x0, yMin, zb0], [x0, yMin, zf0], [x1, yMin, zf1], [x1, yMin, zb1]);
      if (i === 0) pushQuad([x0, yMin, zb0], [x0, yMax, zb0], [x0, yMax, zf0], [x0, yMin, zf0]);
      if (i === segs - 1) pushQuad([x1, yMin, zf1], [x1, yMax, zf1], [x1, yMax, zb1], [x1, yMin, zb1]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    return geo;
  };

  // 2. Aggressive Competizione Front End: Carbon Splitter + Endplates, Canards, Wide Radiator, Recessed Optics, Hood NACA Ducts & Pop-Up Seams
  const f40Bloom: OpticalBloomSpriteSpec[] = [];

  // (a) Accentuated Track-Black Front Splitter (#090c12: width = 1.68, height = 0.034, depth = 0.19 along low wedge chin y = 0.052..0.086)
  entries.push({
    geometry: buildF40ContouredNoseBox(-0.84, 0.84, 0.052, 0.086, 0.032, 0.19, 16),
    material: f40FrontTrackMat,
  });
  for (const side of [-1, 1] as const) {
    // 2 Track-Black Splitter Endplates (#090c12: 0.024 × 0.098 × 0.168) anchored cleanly on outer nose corners
    const endplateZ = evalF40EndTaperZ(sNose, side * 0.824) + 0.054;
    const spEndplate = createBeveledBox(0.024, 0.098, 0.168, 0.003, 1);
    spEndplate.translate(side * 0.824, 0.104, endplateZ);
    entries.push({ geometry: spEndplate, material: f40FrontTrackMat });

    // 2 Front Corner Canards (#090c12: 0.14 × 0.014 × 0.18, rotation.z = side * 0.22 rad at x = ±0.83, y = 0.195, z_code = -1.98)
    const canard = createBeveledBox(0.14, 0.014, 0.18, 0.002, 1);
    canard.rotateZ(side * 0.22);
    canard.rotateY(-side * 0.10);
    canard.translate(side * 0.83, 0.195, -1.98);
    entries.push({ geometry: canard, material: f40FrontTrackMat });
  }

  // Accentuated Wide Central Radiator Mouth (#090c12 perimeter bezel + #06080e cavity: width = 1.22, height = 0.106) + horizontal vane
  entries.push({
    geometry: buildF40ContouredNoseBox(-0.625, 0.625, 0.085, 0.197, 0.007, 0.048, 14),
    material: f40FrontTrackMat,
  });
  entries.push({
    geometry: buildF40ContouredNoseBox(-0.605, 0.605, 0.091, 0.191, 0.009, 0.062, 14),
    material: f40VoidMat,
  });
  entries.push({
    geometry: buildF40ContouredNoseBox(-0.595, 0.595, 0.136, 0.148, 0.012, 0.040, 12),
    material: f40FrontTrackMat,
  });

  // Discreet geometric yellow/crimson nose badge flush on the sloped wedge nose (x = 0, z = -2.06)
  const crestZ = -2.06;
  const crestY = evalF40TopY(crestZ, 0) + 0.0035;
  const crestSlope = -Math.atan2(evalF40TopY(crestZ + 0.04, 0) - evalF40TopY(crestZ - 0.04, 0), 0.08);
  const crestBack = createBeveledBox(0.036, 0.006, 0.048, 0.002, 1);
  crestBack.rotateX(crestSlope);
  crestBack.translate(0, crestY, crestZ);
  entries.push({ geometry: crestBack, material: f40CrestGoldMat });

  const crestCenter = createBeveledBox(0.024, 0.007, 0.032, 0.001, 1);
  crestCenter.rotateX(crestSlope);
  crestCenter.translate(0, crestY + 0.001, crestZ);
  entries.push({ geometry: crestCenter, material: f40ValveRedMat });

  // (b) Flush Pop-Up Headlight Seams (x = ±0.54, z_code = -1.78, 0.22 × 0.004 × 0.16, #991b1b perimeter seam)
  // (c) Lower Recessed Optic Units (x = ±0.58, y = 0.168..0.232, z_code = -2.14, 0.28 × 0.064 × 0.04)
  // (d) Sculpted Hood NACA Ducts (x = ±0.26, z_code = -1.54, width = 0.16, depth = 0.34)
  for (const side of [-1, 1] as const) {
    const hlCx = side * 0.54;
    const popZKnots = [-1.86, -1.82, -1.78, -1.74, -1.70] as const;

    // Slim recessed #991b1b shutline perimeter frame + flush Rosso Corsa #e61c24 panel lid
    entries.push({
      geometry: buildF40ConformedTopSlab(() => hlCx - 0.114, () => hlCx + 0.114, [-1.864, -1.78, -1.696], 0.0005, 0.0045),
      material: f40PopSeamMat,
    });
    entries.push({
      geometry: buildF40ConformedTopSlab(() => hlCx - 0.106, () => hlCx + 0.106, popZKnots, 0.0015, 0.0055),
      material: pal.solidPaintMat,
    });

    // Lower Recessed Front Optic Housing (#0f172a, 0.28 × 0.064 × 0.04 at x = ±0.58, y = 0.200)
    const optCx = side * 0.58;
    const optX0 = optCx - 0.14;
    const optX1 = optCx + 0.14;
    entries.push({
      geometry: buildF40ContouredNoseBox(optX0, optX1, 0.168, 0.232, 0.009, 0.04, 5),
      material: f40TrimDarkMat,
    });
    entries.push({
      geometry: buildF40ContouredNoseBox(optX0 + 0.009, optX1 - 0.009, 0.174, 0.226, 0.010, 0.026, 4),
      material: f40VoidMat,
    });

    // Dual bright white projectors (#f8fafc, emissiveIntensity 1.10) + outer amber turn signal (#f59e0b)
    const innerDir = -side;
    const lamp1Cx = optCx + innerDir * 0.062;
    const lamp2Cx = optCx - innerDir * 0.012;
    const ambCx = optCx - innerDir * 0.092;

    entries.push({
      geometry: buildF40ContouredNoseBox(lamp1Cx - 0.032, lamp1Cx + 0.032, 0.179, 0.220, 0.012, 0.016, 2),
      material: f40WhiteLightMat,
    });
    entries.push({
      geometry: buildF40ContouredNoseBox(lamp2Cx - 0.030, lamp2Cx + 0.030, 0.179, 0.220, 0.012, 0.016, 2),
      material: f40WhiteLightMat,
    });
    entries.push({
      geometry: buildF40ContouredNoseBox(ambCx - 0.030, ambCx + 0.030, 0.179, 0.220, 0.012, 0.016, 2),
      material: f40AmberMat,
    });

    // Transparent flush acrylic lens over lower optic housing (opacity 0.28)
    entries.push({
      geometry: buildF40ContouredNoseBox(optX0 + 0.004, optX1 - 0.004, 0.172, 0.228, 0.016, 0.005, 5),
      material: f40AcrylicLensMat,
    });

    const optZ = evalF40EndTaperZ(sNose, optCx);
    f40Bloom.push({
      x: optCx - innerDir * 0.02,
      y: 0.200,
      z: optZ - 0.036,
      scaleX: 0.36,
      scaleY: 0.16,
      color: 0xf8fafc,
      opacity: 0.44,
    });

    // Flush Recessed Hood NACA Ducts (x = ±0.26, z_prompt = +1.54 -> z_code = -1.54, width = 0.16, depth = 0.34):
    // Chamfered Rosso Corsa #e61c24 bezel flush to wedge hood, deep #06080e cavity & recessed #1e293b internal vane
    addConformedFlushHoodVent(entries, {
      centerX: side * 0.26,
      zStart: -1.71,
      zEnd: -1.37,
      width: 0.16,
      height: 0.013,
      evalTopY: evalF40TopY,
      baseLift: 0.0005,
      rimWidthX: 0.012,
      rimDepthF: 0.022,
      rimDepthR: 0.016,
      vaneCount: 1,
      paintMat: pal.solidPaintMat,
      voidMat: f40VoidMat,
      vaneMat: f40VentVaneMat,
      zSteps: 8,
      frontWidthScale: 0.28,
    });
  }

  // 3. Sport Side Skirts, Lower Sill Scoops, Rear Fender NACA Ducts (with #e61c24 Horizontal Blade), Mirrors & Door Slots
  const addF40SideScoop = (
    side: -1 | 1,
    cy: number,
    cz: number,
    mouthHFront: number,
    mouthHRear: number,
    depth: number,
    protrusion: number,
    dividerMat?: THREE.Material
  ) => {
    const zF = cz - depth * 0.5;
    const zR = cz + depth * 0.5;
    const zFade = zR + 0.04;
    const segs = 6;
    const shellPos: number[] = [];
    const shellUv: number[] = [];
    const voidPos: number[] = [];
    const voidUv: number[] = [];
    const vanePos: number[] = [];
    const vaneUv: number[] = [];

    const pushTri = (pos: number[], uv: number[], a: [number, number, number], b: [number, number, number], c: [number, number, number], flip: boolean) => {
      if (!flip) pos.push(...a, ...b, ...c);
      else pos.push(...a, ...c, ...b);
      uv.push(0, 0, 0, 1, 1, 1);
    };
    const pushQ = (pos: number[], uv: number[], a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number], flip: boolean) => {
      pushTri(pos, uv, a, b, c, flip);
      pushTri(pos, uv, a, c, d, flip);
    };
    const mkG = (pos: number[], uv: number[]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      return g;
    };
    const flip = side === -1;
    const protAt = (t: number) => 0.002 + (protrusion - 0.002) * Math.pow(t, 0.9);
    const halfHAt = (t: number) => THREE.MathUtils.lerp(mouthHFront * 0.5, mouthHRear * 0.5, Math.pow(t, 0.85));
    const wallT = 0.013;

    // Top & bottom flaring fairing lips + deep #06080e NACA cavity
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      const za = THREE.MathUtils.lerp(zF, zR, t0);
      const zb = THREE.MathUtils.lerp(zF, zR, t1);
      const ha = halfHAt(t0);
      const hb = halfHAt(t1);
      const pa = protAt(t0);
      const pb = protAt(t1);

      for (const sgnY of [-1, 1] as const) {
        const yInA = cy + sgnY * ha;
        const yOutA = cy + sgnY * (ha + wallT);
        const yInB = cy + sgnY * hb;
        const yOutB = cy + sgnY * (hb + wallT);
        const yLoA = Math.min(yInA, yOutA);
        const yHiA = Math.max(yInA, yOutA);
        const yLoB = Math.min(yInB, yOutB);
        const yHiB = Math.max(yInB, yOutB);

        const xInAL = side * (evalF40FlankX(za, yLoA) - 0.010);
        const xInAH = side * (evalF40FlankX(za, yHiA) - 0.010);
        const xOutAL = side * (evalF40FlankX(za, yLoA) + pa);
        const xOutAH = side * (evalF40FlankX(za, yHiA) + pa);

        const xInBL = side * (evalF40FlankX(zb, yLoB) - 0.010);
        const xInBH = side * (evalF40FlankX(zb, yHiB) - 0.010);
        const xOutBL = side * (evalF40FlankX(zb, yLoB) + pb);
        const xOutBH = side * (evalF40FlankX(zb, yHiB) + pb);

        pushQ(shellPos, shellUv, [xOutAL, yLoA, za], [xOutAH, yHiA, za], [xOutBH, yHiB, zb], [xOutBL, yLoB, zb], flip);
        pushQ(shellPos, shellUv, [xInAH, yHiA, za], [xInBH, yHiB, zb], [xOutBH, yHiB, zb], [xOutAH, yHiA, za], flip);
        pushQ(shellPos, shellUv, [xOutAL, yLoA, za], [xOutBL, yLoB, zb], [xInBL, yLoB, zb], [xInAL, yLoA, za], flip);
      }

      // Recessed matte-black NACA cavity floor (#06080e)
      const xVAB = side * (evalF40FlankX(za, cy - ha) + 0.0025);
      const xVAT = side * (evalF40FlankX(za, cy + ha) + 0.0025);
      const xVBB = side * (evalF40FlankX(zb, cy - hb) + 0.0025);
      const xVBT = side * (evalF40FlankX(zb, cy + hb) + 0.0025);
      pushQ(voidPos, voidUv, [xVAB, cy - ha, za], [xVAT, cy + ha, za], [xVBT, cy + hb, zb], [xVBB, cy - hb, zb], flip);

      // Optional horizontal #e61c24 divider blade inside rear NACA cavity
      if (dividerMat && i >= 1) {
        const vaneH = 0.006;
        const xDVInA = side * (evalF40FlankX(za, cy) - 0.004);
        const xDVOutA = side * (evalF40FlankX(za, cy) + pa * 0.88);
        const xDVInB = side * (evalF40FlankX(zb, cy) - 0.004);
        const xDVOutB = side * (evalF40FlankX(zb, cy) + pb * 0.88);
        pushQ(vanePos, vaneUv, [xDVOutA, cy - vaneH, za], [xDVOutA, cy + vaneH, za], [xDVOutB, cy + vaneH, zb], [xDVOutB, cy - vaneH, zb], flip);
        pushQ(vanePos, vaneUv, [xDVInA, cy + vaneH, za], [xDVInB, cy + vaneH, zb], [xDVOutB, cy + vaneH, zb], [xDVOutA, cy + vaneH, za], flip);
        pushQ(vanePos, vaneUv, [xDVOutA, cy - vaneH, za], [xDVOutB, cy - vaneH, zb], [xDVInB, cy - vaneH, zb], [xDVInA, cy - vaneH, za], flip);
      }
    }

    // Rear throat & aerodynamic fade back into flank
    const hR = mouthHRear * 0.5;
    const yT = cy + hR + wallT;
    const yB = cy - hR - wallT;
    const xInB = side * (evalF40FlankX(zR, yB) - 0.008);
    const xInT = side * (evalF40FlankX(zR, yT) - 0.008);
    const xOutB = side * (evalF40FlankX(zR, yB) + protrusion);
    const xOutT = side * (evalF40FlankX(zR, yT) + protrusion);
    const xFadeB = side * (evalF40FlankX(zFade, yB) - 0.006);
    const xFadeT = side * (evalF40FlankX(zFade, yT) - 0.006);
    pushQ(shellPos, shellUv, [xOutB, yB, zR], [xOutT, yT, zR], [xFadeT, yT, zFade], [xFadeB, yB, zFade], flip);
    pushQ(shellPos, shellUv, [xInB, yB, zR], [xInT, yT, zR], [xOutT, yT, zR], [xOutB, yB, zR], flip);

    const xThB = side * (evalF40FlankX(zR - 0.003, cy - hR) - 0.002);
    const xThT = side * (evalF40FlankX(zR - 0.003, cy + hR) - 0.002);
    const xThOutB = side * (evalF40FlankX(zR - 0.003, cy - hR) + protrusion - 0.003);
    const xThOutT = side * (evalF40FlankX(zR - 0.003, cy + hR) + protrusion - 0.003);
    pushQ(voidPos, voidUv, [xThB, cy - hR, zR - 0.003], [xThT, cy + hR, zR - 0.003], [xThOutT, cy + hR, zR - 0.003], [xThOutB, cy - hR, zR - 0.003], flip);

    entries.push({ geometry: mkG(shellPos, shellUv), material: pal.solidPaintMat });
    entries.push({ geometry: mkG(voidPos, voidUv), material: f40VoidMat });
    if (dividerMat && vanePos.length > 0) {
      entries.push({ geometry: mkG(vanePos, vaneUv), material: dividerMat });
    }
  };

  const addF40OrientedStrut = (
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    width: number,
    thickness: number,
    mat: THREE.Material,
    outNormal?: readonly [number, number, number]
  ) => {
    const v0 = new THREE.Vector3(...p0);
    const v1 = new THREE.Vector3(...p1);
    const dir = new THREE.Vector3().subVectors(v1, v0);
    const len = dir.length();
    if (len < 1e-4) return;
    dir.normalize();
    const mid = new THREE.Vector3().addVectors(v0, v1).multiplyScalar(0.5);
    let quat: THREE.Quaternion;
    if (outNormal) {
      const yAxis = new THREE.Vector3(...outNormal).normalize();
      yAxis.addScaledVector(dir, -yAxis.dot(dir));
      if (yAxis.lengthSq() < 1e-6) yAxis.set(0, 1, 0);
      yAxis.normalize();
      const xAxis = new THREE.Vector3().crossVectors(yAxis, dir).normalize();
      const basis = new THREE.Matrix4().makeBasis(xAxis, yAxis, dir);
      quat = new THREE.Quaternion().setFromRotationMatrix(basis);
    } else {
      quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    }
    const g = createBeveledBox(width, thickness, len, Math.min(width, thickness) * 0.22, 1);
    g.applyQuaternion(quat);
    g.translate(mid.x, mid.y, mid.z);
    entries.push({ geometry: g, material: mat });
  };

  for (const side of [-1, 1] as const) {
    // Sport Side Skirts (#0f172a: 0.06 × 0.042 × 1.78 at x = ±0.855, y = 0.090, z = 0.0)
    const sideSkirt = createBeveledBox(0.06, 0.042, 1.78, 0.004, 1);
    sideSkirt.translate(side * 0.855, 0.090, 0.0);
    entries.push({ geometry: sideSkirt, material: f40TrimDarkMat });

    // Lower Side Sill Scoops (flush anchored to flank at y = 0.195, z_code = +0.32, height = 0.09, depth = 0.38, #06080e)
    addF40SideScoop(side, 0.195, 0.32, 0.032, 0.090, 0.38, 0.010);
    // 2 Flush Lateral Rear Fender NACA Ducts (x = ±0.92, y = 0.50, z_code = +0.82, height = 0.14, depth = 0.36, #06080e + #1e293b internal vane)
    addF40SideScoop(side, 0.50, 0.82, 0.042, 0.140, 0.36, 0.011, f40VentVaneMat);

    // Door opening recess slot (#06080e) at beltline behind door
    const slotX = evalF40FlankX(0.32, 0.56);
    const doorSlot = createBeveledBox(0.018, 0.036, 0.11, 0.002, 1);
    doorSlot.translate(side * (slotX - 0.002), 0.56, 0.32);
    entries.push({ geometry: doorSlot, material: f40VoidMat });

    // Aerodynamic F40 Door Mirrors (#e61c24 wedge shell + #0f172a stalk at x = ±0.88, y = 0.695, z_code = -0.64)
    const mStalk = createBeveledBox(0.056, 0.018, 0.036, 0.003, 1);
    mStalk.rotateZ(side * 0.44);
    mStalk.translate(side * 0.842, 0.662, -0.64);
    entries.push({ geometry: mStalk, material: f40PillarBlackMat });

    const mCap = createBeveledBox(0.115, 0.048, 0.095, 0.014, 2);
    mCap.rotateY(-side * 0.12);
    mCap.translate(side * 0.88, 0.695, -0.64);
    entries.push({ geometry: mCap, material: pal.solidPaintMat });

    const mGlass = createBeveledBox(0.092, 0.032, 0.006, 0.002, 1);
    mGlass.rotateY(-side * 0.12);
    mGlass.translate(side * 0.88, 0.695, -0.594);
    entries.push({ geometry: mGlass, material: f40ChromeMat });
  }

  // 4. Greenhouse Glass & Structured #0b0f17 (roughness 0.25) A / B / C Pillars
  const sCowl = F40_LOFT_SECTIONS[3]; // z = -0.92
  const sWsTop = F40_LOFT_SECTIONS[4]; // z = -0.35

  // Full-edge #0b0f17 windshield perimeter frame (insetU = 0 meets side A-pillars with zero gap) + inset glass + top sunshade header
  entries.push({
    geometry: buildF40CrownedTopQuad(sCowl, sWsTop, 0.0, 0.0, 1.0, 0.0025),
    material: f40PillarBlackMat,
  });
  entries.push({
    geometry: buildF40CrownedTopQuad(sCowl, sWsTop, 0.088, 0.045, 0.96, 0.0055),
    material: f40CanopyGlassMat,
  });
  entries.push({
    geometry: buildF40CrownedTopQuad(sCowl, sWsTop, 0.088, 0.84, 0.96, 0.0072),
    material: f40PillarBlackMat,
  });

  // Single racing windshield wiper (#0f172a) seated flush on cowl/glass
  const wiperArm = createBeveledBox(0.46, 0.012, 0.014, 0.002, 1);
  wiperArm.rotateX(-0.54);
  wiperArm.rotateY(-0.14);
  wiperArm.translate(0.04, 0.664, -0.845);
  entries.push({ geometry: wiperArm, material: f40TrimDarkMat });

  // Loft-conformed side windows leveled between flat 1.04m roof & beltline with firm #0b0f17 A/B/C pillars (uniform ±0.003m offset)
  for (const side of [-1, 1] as const) {
    addLoftConformedSideWindowAssembly(entries, {
      sections: F40_LOFT_SECTIONS,
      side,
      zFront: -0.915,
      zGlassFront: -0.78,
      zBPillar0: 0.11,
      zBPillar1: 0.19,
      zGlassRear: 0.47,
      zRear: 0.58,
      lateralOffset: 0.003,
      outerBotM: 0.0,
      outerTopM: 0.0,
      glassBotM: 0.020,
      glassTopM: 0.024,
      gasketMat: f40SideGasketMat,
      glassMat: f40CanopyGlassMat,
    });
  }

  // 5. Symmetrical Recessed Twin-Turbo V8 Engine Bay, Conformed Louvered Lexan Cover, Firm 0.94m Wing & Crisp Rear Fascia
  const evalF40ApertureHalfX = (z: number) => 0.64 * evalF40TopProfile(z).halfX;

  const bayFloor = createBeveledBox(0.84, 0.03, 0.94, 0.003, 1);
  bayFloor.translate(0, 0.50, 1.12);
  entries.push({ geometry: bayFloor, material: f40VoidMat });

  const bayFrontWall = createBeveledBox(0.76, 0.38, 0.04, 0.003, 1);
  bayFrontWall.translate(0, 0.69, 0.655);
  entries.push({ geometry: bayFrontWall, material: f40VoidMat });

  const bayRearWall = createBeveledBox(0.96, 0.16, 0.04, 0.003, 1);
  bayRearWall.translate(0, 0.57, 1.575);
  entries.push({ geometry: bayRearWall, material: f40VoidMat });

  for (const side of [-1, 1] as const) {
    addF40OrientedStrut(
      [side * evalF40ApertureHalfX(0.65), 0.68, 0.65],
      [side * evalF40ApertureHalfX(1.57), 0.55, 1.57],
      0.028,
      0.20,
      f40VoidMat
    );
  }

  // Visible 2.9L Twin-Turbo V8 Engine: silver intake plenums + Rosso Corsa #e61c24 valve covers + twin rear turbos
  const v8Plenum = createBeveledBox(0.32, 0.082, 0.54, 0.012, 2);
  v8Plenum.translate(0, 0.605, 1.14);
  entries.push({ geometry: v8Plenum, material: f40EnginePlenumMat });

  for (let r = 0; r < 4; r++) {
    const rz = 0.94 + r * 0.12;
    const rib = createBeveledBox(0.34, 0.014, 0.028, 0.004, 1);
    rib.translate(0, 0.652, rz);
    entries.push({ geometry: rib, material: f40ChromeMat });
  }

  for (const side of [-1, 1] as const) {
    const valveCover = createBeveledBox(0.125, 0.066, 0.54, 0.008, 2);
    valveCover.translate(side * 0.245, 0.610, 1.14);
    entries.push({ geometry: valveCover, material: f40ValveRedMat });

    const turboHousing = new THREE.CylinderGeometry(0.046, 0.046, 0.062, 14);
    turboHousing.rotateZ(Math.PI * 0.5);
    turboHousing.translate(side * 0.20, 0.585, 1.46);
    entries.push({ geometry: turboHousing, material: f40EnginePlenumMat });
  }

  // Sloped Louvered Rear Engine Glass Cover 100% collinear & symmetrical in x = 0 (aligned to rearHatchAperture z = 0.64..1.58)
  const sRearDrop = F40_LOFT_SECTIONS[7]; // z = +0.64
  const sFastbackUpper = F40_LOFT_SECTIONS[8]; // z = +0.95
  const sFastbackLower = F40_LOFT_SECTIONS[9]; // z = +1.26
  const sRearWheel = F40_LOFT_SECTIONS[10]; // z = +1.58

  entries.push({
    geometry: buildF40CrownedTopQuad(sRearDrop, sFastbackUpper, 0.36, 0.04, 1.0, 0.003),
    material: f40EngineGlassMat,
  });
  entries.push({
    geometry: buildF40CrownedTopQuad(sFastbackUpper, sFastbackLower, 0.36, 0.0, 1.0, 0.003),
    material: f40EngineGlassMat,
  });
  entries.push({
    geometry: buildF40CrownedTopQuad(sFastbackLower, sRearWheel, 0.36, 0.0, 0.96, 0.003),
    material: f40EngineGlassMat,
  });

  // Symmetrical conformed #0b0f17 side frame rails, front/rear aperture seals, and 6 level horizontal louvers centered at x = 0
  const hatchRailZKnots = [0.64, 0.79, 0.95, 1.10, 1.26, 1.42, 1.58] as const;
  for (const side of [-1, 1] as const) {
    entries.push({
      geometry: buildF40ConformedTopSlab(
        (z) => (side === -1 ? -(evalF40ApertureHalfX(z) + 0.018) : evalF40ApertureHalfX(z) - 0.014),
        (z) => (side === -1 ? -(evalF40ApertureHalfX(z) - 0.014) : evalF40ApertureHalfX(z) + 0.018),
        hatchRailZKnots,
        0.0005,
        0.008
      ),
      material: f40SideGasketMat,
    });
  }
  entries.push({
    geometry: buildF40ConformedTopSlab(
      (z) => -(evalF40ApertureHalfX(z) + 0.018),
      (z) => evalF40ApertureHalfX(z) + 0.018,
      [0.64, 0.66, 0.68],
      0.0008,
      0.008
    ),
    material: f40SideGasketMat,
  });
  entries.push({
    geometry: buildF40ConformedTopSlab(
      (z) => -(evalF40ApertureHalfX(z) + 0.018),
      (z) => evalF40ApertureHalfX(z) + 0.018,
      [1.545, 1.565, 1.585],
      0.0008,
      0.008
    ),
    material: f40SideGasketMat,
  });

  const fastbackRampPitch = Math.atan2(sRearDrop.roof[1] - sRearWheel.roof[1], sRearWheel.z - sRearDrop.z);
  const louverZs = [0.74, 0.87, 1.00, 1.13, 1.26, 1.39] as const;
  for (const lz of louverZs) {
    const ly = evalF40TopY(lz, 0) + 0.0055;
    const lw = 2 * (evalF40ApertureHalfX(lz) - 0.012);
    const louver = createBeveledBox(lw, 0.008, 0.028, 0.002, 1);
    louver.rotateX(fastbackRampPitch);
    louver.translate(0, ly, lz);
    entries.push({ geometry: louver, material: f40TrimDarkMat });
  }

  // F40 Competizione Rear Wing:
  // Upper #e61c24 blade (1.74 × 0.036 × 0.26 at x = 0, y_world = 0.94 [yLocal = 0.845], z_code = +2.08, downforce pitch -0.075 rad)
  // + Black #0f172a Gurney Flap on trailing edge + 2 fender-seated side-plates anchored deeply into rear deck (zero gap)
  const wingBlade = createAeroAirfoilGeometry(1.74, 0.036, 0.26);
  wingBlade.rotateX(-0.075);
  wingBlade.translate(0, 0.845, 2.08);
  entries.push({ geometry: wingBlade, material: pal.solidPaintMat });

  const gurneyFlap = createBeveledBox(1.74, 0.018, 0.024, 0.002, 1);
  gurneyFlap.translate(0, 0.869, 2.198);
  entries.push({ geometry: gurneyFlap, material: f40TrimDarkMat });

  // Slim 0.028m chamfered rear wing side endplates with swept trailing edge (clean aerodynamic profile, never blocky)
  const wingEndShape = new THREE.Shape();
  wingEndShape.moveTo(-0.142, -0.105);
  wingEndShape.lineTo(0.102, -0.105);
  wingEndShape.lineTo(0.130, 0.032);
  wingEndShape.lineTo(0.098, 0.120);
  wingEndShape.lineTo(-0.112, 0.120);
  wingEndShape.closePath();

  for (const side of [-1, 1] as const) {
    const endplateGeo = new THREE.ExtrudeGeometry(wingEndShape, {
      depth: 0.028,
      bevelEnabled: true,
      bevelThickness: 0.0025,
      bevelSize: 0.0025,
      bevelSegments: 2,
    });
    endplateGeo.translate(0, 0, -0.014);
    endplateGeo.rotateY(-Math.PI * 0.5);
    endplateGeo.translate(side * 0.85, 0.762, 2.08);
    entries.push({ geometry: endplateGeo, material: pal.solidPaintMat });
  }

  // Crisp #0f172a "F40" badge flush on outer face of slim 0.028m right wing side-plate (x = +0.8675)
  const wingBadgeMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      map: getF40WingBadgeTexture(),
      transparent: true,
      alphaTest: 0.04,
      depthWrite: false,
      roughness: 0.34,
      metalness: 0.16,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      fog: false,
    })
  );
  const wingBadgePlane = new THREE.PlaneGeometry(0.17, 0.085);
  wingBadgePlane.rotateY(Math.PI * 0.5);
  wingBadgePlane.translate(0.8675, 0.762, 2.075);
  entries.push({ geometry: wingBadgePlane, material: wingBadgeMat });

  // Crisp Contrast Rear Perforated Mesh Grille Panel (#070a0f + #0f172a/#1e293b perimeter bezel)
  const rearMeshPanel = createBeveledBox(1.64, 0.22, 0.05, 0.004, 1);
  rearMeshPanel.translate(0, 0.485, 2.155);
  entries.push({ geometry: rearMeshPanel, material: f40RearMeshMat });

  const rearTopRim = createBeveledBox(1.68, 0.016, 0.056, 0.002, 1);
  rearTopRim.translate(0, 0.600, 2.158);
  entries.push({ geometry: rearTopRim, material: f40TrimDarkMat });

  const rearBotRim = createBeveledBox(1.68, 0.016, 0.056, 0.002, 1);
  rearBotRim.translate(0, 0.370, 2.158);
  entries.push({ geometry: rearBotRim, material: f40TrimDarkMat });

  // 4 Round Taillights with Recessed Dark Sockets & Chrome Outer Rings (#ef4444, emissiveIntensity 1.50, r = 0.062)
  for (const side of [-1, 1] as const) {
    const rearSideCap = createBeveledBox(0.018, 0.246, 0.056, 0.002, 1);
    rearSideCap.translate(side * 0.832, 0.485, 2.158);
    entries.push({ geometry: rearSideCap, material: f40TrimDarkMat });

    for (const rx of [0.52, 0.69] as const) {
      const socket = new THREE.CylinderGeometry(0.072, 0.072, 0.014, 22);
      socket.rotateX(Math.PI * 0.5);
      socket.translate(side * rx, 0.485, 2.178);
      entries.push({ geometry: socket, material: f40VoidMat });

      const ring = new THREE.TorusGeometry(0.065, 0.0065, 8, 22);
      ring.translate(side * rx, 0.485, 2.186);
      entries.push({ geometry: ring, material: f40ChromeMat });

      const lens = new THREE.CylinderGeometry(0.062, 0.062, 0.018, 22);
      lens.rotateX(Math.PI * 0.5);
      lens.translate(side * rx, 0.485, 2.184);
      entries.push({ geometry: lens, material: f40TailRedMat });
    }

    f40Bloom.push({
      x: side * 0.605,
      y: 0.485,
      z: 2.225,
      scaleX: 0.40,
      scaleY: 0.24,
      color: 0xef4444,
      opacity: 0.56,
    });
  }

  // Aggressive Rear Diffuser (#0b0f17: width = 1.44, height = 0.13, depth = 0.14 at x = 0, y = 0.160, z_code = +2.12) + 4 Vertical Fins
  const rearDiffuser = createBeveledBox(1.44, 0.13, 0.14, 0.005, 1);
  rearDiffuser.translate(0, 0.160, 2.12);
  entries.push({ geometry: rearDiffuser, material: f40DiffuserMat });

  for (const fx of [-0.52, -0.26, 0.26, 0.52] as const) {
    const fin = createBeveledBox(0.020, 0.132, 0.155, 0.002, 1);
    fin.translate(fx, 0.160, 2.132);
    entries.push({ geometry: fin, material: f40VoidMat });
  }

  // 3 Iconic Centered Chrome Exhausts inside dark heatshield surround (#f1f5f9, x = 0, ±0.09, y = 0.255, z_code = +2.19)
  const exhaustSurround = createBeveledBox(0.31, 0.096, 0.036, 0.004, 1);
  exhaustSurround.translate(0, 0.255, 2.172);
  entries.push({ geometry: exhaustSurround, material: f40VoidMat });

  for (const ex of [-0.09, 0, 0.09] as const) {
    const pipe = new THREE.CylinderGeometry(0.038, 0.038, 0.18, 12);
    pipe.rotateX(Math.PI * 0.5);
    pipe.translate(ex, 0.255, 2.19);
    entries.push({ geometry: pipe, material: f40ChromeMat });

    const bore = new THREE.CylinderGeometry(0.030, 0.030, 0.016, 12);
    bore.rotateX(Math.PI * 0.5);
    bore.translate(ex, 0.255, 2.275);
    entries.push({ geometry: bore, material: f40ExhaustBoreMat });
  }

  // Rear License Plate "F-40" at x = 0, y = 0.350, z_code = +2.184
  const plateBack = createBeveledBox(0.28, 0.092, 0.012, 0.002, 1);
  plateBack.translate(0, 0.350, 2.182);
  entries.push({ geometry: plateBack, material: f40TrimDarkMat });

  const plateMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      map: getF40PlateTexture(),
      roughness: 0.32,
      metalness: 0.12,
      envMapIntensity: 0.30,
      fog: false,
    })
  );
  const platePlane = new THREE.PlaneGeometry(0.268, 0.082);
  platePlane.translate(0, 0.350, 2.190);
  entries.push({ geometry: platePlane, material: plateMat });

  // 6. Racing Roundels "40" on Front Hood (z_prompt = 1.48 -> z_code = -1.48) and Doors (z_prompt = 0.10 -> z_code = -0.10)
  const roundelMat = mkF40DecalMat(getF40RoundelTexture(), -4);
  entries.push({
    geometry: buildF40TopConformedQuadGeo([-1.64, -1.56, -1.48, -1.42, -1.32], 0.160, 0.0065, true, false),
    material: roundelMat,
  });
  for (const side of [-1, 1] as const) {
    entries.push({
      geometry: buildF40SideBandGeo(
        side,
        [-0.32, -0.21, -0.10, 0.01, 0.12],
        0.19,
        0.59,
        0.006,
        0.42
      ),
      material: roundelMat,
    });
  }

  addOpticalBloomSprites(res, pitchGroup, f40Bloom);

  finalizeBatch(res, pal, entries, pitchGroup, null);

  // 7. Competition 5-Spoke Wheels (#94a3b8 spokes, #f1f5f9 outer lip, #0f172a hub, #dc2626 center-lock nut & #facc15 yellow calipers)
  const wheelFootprints = buildFlushWheelSet(
    res,
    pal,
    {
      frontAxleZ: fAxleZ,
      rearAxleZ: rAxleZ,
      frontHalfTrack,
      rearHalfTrack,
      frontRadius,
      rearRadius,
      frontWidth,
      rearWidth,
      frontCamberDeg: -1.1,
      rearCamberDeg: -1.5,
      caliperColor: 0xfacc15,
      lipColor: 0xf1f5f9,
      lipMetalness: 0.92,
      lipRoughness: 0.14,
      spokeColor: 0x94a3b8,
      spokeMetalness: 0.88,
      spokeRoughness: 0.22,
      centerLockColor: 0xdc2626,
      rimRatio: 0.68,
      extraDish: 0.026,
      spokeStyle: 'f40Star',
    },
    wheelsGroup,
    frontSteerPivots,
    wheelSpinPivots
  );

  const minNoseZ = evalF40EndTaperZ(F40_LOFT_SECTIONS[0], 0);
  const maxTailZ = evalF40EndTaperZ(F40_LOFT_SECTIONS[F40_LOFT_SECTIONS.length - 1], 0);

  return {
    wheelRadius: frontRadius,
    rearHalfTrack,
    rearAxleZ: rAxleZ,
    wheelFootprints,
    bounds: {
      width: 1.984,
      height: 0.945 + chassisLiftY,
      length: maxTailZ - minNoseZ,
      minZ: minNoseZ,
      maxZ: maxTailZ,
    },
    taillightAnchors: [
      { x: -0.605, y: 0.485 + chassisLiftY, z: 2.21 },
      { x: 0.605, y: 0.485 + chassisLiftY, z: 2.21 },
    ],
    exhaustAnchors: [
      { x: -0.09, y: 0.255 + chassisLiftY, z: 2.285 },
      { x: 0, y: 0.255 + chassisLiftY, z: 2.285 },
      { x: 0.09, y: 0.255 + chassisLiftY, z: 2.285 },
    ],
    frontLightMat: pal.frontLightMat,
    rearLightMat: pal.rearLightMat,
  };
}

// ==================== 6. SHADOW-2000 (#64 METALLIC SILVER LE MANS — FORD GT40 1964) ====================

// Exact 12-slice low & sleek Ford GT40 (1964 Le Mans) lofted cross-sections (-Z = front, +Z = rear -> prompt Z × -1, flat roof y = 0.97m world):
// Smooth rounded nosecone, deeply raked GT40 windshield (s4=-0.68 -> s5=-0.22), ultra-low flat roof (yLocal = 0.908 -> 0.970m world),
// fluid fastback slope tapering down behind the rear wheel into a slim, athletic Kammback tail with sporty ducktail lip (z = +2.08..+2.11).
const SHADOW_LOFT_SECTIONS: readonly LoftedChassisSection[] = [
  { z: -2.02, bottom: [0.60, 0.16], flare: [0.74, 0.29], belt: [0.68, 0.36], roof: [0.68, 0.36], endTaper: { startX: 0.30, spanX: 0.44, dz: 0.12 } }, // 0: Nose tip (+2.02)
  { z: -1.86, bottom: [0.72, 0.15], flare: [0.84, 0.35], belt: [0.79, 0.47], roof: [0.79, 0.47] }, // 1: Smooth nose curve (+1.86)
  { z: -1.44, bottom: [0.84, 0.14], flare: [0.91, 0.43], belt: [0.87, 0.62], roof: [0.87, 0.62] }, // 2: Front arch crown (+1.44)
  { z: -1.00, bottom: [0.85, 0.14], flare: [0.91, 0.43], belt: [0.87, 0.64], roof: [0.87, 0.64] }, // 3: Mid hood (+1.00)
  { z: -0.68, bottom: [0.84, 0.14], flare: [0.90, 0.43], belt: [0.86, 0.63], roof: [0.86, 0.63] }, // 4: Forward cowl for raked windshield (+0.68)
  { z: -0.22, bottom: [0.84, 0.14], flare: [0.90, 0.43], belt: [0.86, 0.635], roof: [0.57, 0.908] }, // 5: Low GT40 flat roof front header (0.970m world, +0.22)
  { z:  0.06, bottom: [0.85, 0.14], flare: [0.91, 0.44], belt: [0.87, 0.645], roof: [0.57, 0.908] }, // 6: Low GT40 flat roof center (0.970m world)
  { z:  0.34, bottom: [0.86, 0.14], flare: [0.92, 0.45], belt: [0.88, 0.660], roof: [0.57, 0.908] }, // 7: Low GT40 flat roof rear header (0.970m world, -0.34)
  { z:  0.88, bottom: [0.87, 0.14], flare: [0.94, 0.46], belt: [0.89, 0.675], roof: [0.70, 0.735] }, // 8: Fluid fastback transition to mid-engine bay (-0.88)
  { z:  1.36, bottom: [0.88, 0.15], flare: [0.95, 0.46], belt: [0.90, 0.662], roof: [0.78, 0.692] }, // 9: Low sleek haunch over rear wheel (-1.36, clears 0.634 arch)
  { z:  1.74, bottom: [0.86, 0.17], flare: [0.93, 0.45], belt: [0.87, 0.635], roof: [0.79, 0.652] }, // 10: Fluid tapered post-wheel drop (-1.74)
  { z:  2.08, bottom: [0.81, 0.22], flare: [0.90, 0.44], belt: [0.85, 0.625], roof: [0.80, 0.645], endTaper: { startX: 0.60, spanX: 0.34, dz: -0.04 } }, // 11: Slim tapered GT40 tail (-2.08)
];

// Cached LEMANS 64 (shadow / #64 Metallic Silver GT40) Procedural CanvasTextures
let cachedShadowPlateTex: THREE.CanvasTexture | null = null;
let cachedShadowKammMeshTex: THREE.CanvasTexture | null = null;
let cachedShadowLeMansStripeTex: THREE.CanvasTexture | null = null;
let cachedShadowRoundelTex: THREE.CanvasTexture | null = null;
let cachedShadowSunstripTex: THREE.CanvasTexture | null = null;
const cachedShadowSillTex: Partial<Record<-1 | 1, THREE.CanvasTexture>> = {};

function getShadowPlateTexture(): THREE.CanvasTexture {
  if (cachedShadowPlateTex) return cachedShadowPlateTex;
  const w = 256;
  const h = 96;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 5;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(8, 8, 22, h - 16);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 52px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LM-64', w * 0.54, h * 0.54);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedShadowPlateTex = tex;
  return tex;
}

function getShadowKammMeshTexture(): THREE.CanvasTexture {
  if (cachedShadowKammMeshTex) return cachedShadowKammMeshTex;
  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#07090e';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#182030';
    ctx.lineWidth = 2;
    const step = 10;
    for (let x = -h; x < w + h; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + h, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + h, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedShadowKammMeshTex = tex;
  return tex;
}

// High-Contrast Twin Graphite Black (#11151d, width 0.16 at x = ±0.11) + Crimson (#dc2626, width 0.025) Le Mans Stripes
function getShadowLeMansStripeTexture(): THREE.CanvasTexture {
  if (cachedShadowLeMansStripeTex) return cachedShadowLeMansStripeTex;
  const w = 512;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    const xToPx = (x: number) => ((x + 0.24) / 0.48) * w;
    ctx.fillStyle = '#11151d';
    ctx.fillRect(xToPx(-0.19), 0, xToPx(-0.03) - xToPx(-0.19), h);
    ctx.fillRect(xToPx(0.03), 0, xToPx(0.19) - xToPx(0.03), h);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(xToPx(-0.232), 0, xToPx(-0.207) - xToPx(-0.232), h);
    ctx.fillRect(xToPx(0.207), 0, xToPx(0.232) - xToPx(0.207), h);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedShadowLeMansStripeTex = tex;
  return tex;
}

// Pure White (#ffffff) Racing Roundel with Crisp #0f172a Outline & Bold "64"
function getShadowRoundelTexture(): THREE.CanvasTexture {
  if (cachedShadowRoundelTex) return cachedShadowRoundelTex;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const c = size * 0.5;
    const r = size * 0.472;
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#0f172a';
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = '900 285px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('64', c, c + 10);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedShadowRoundelTex = tex;
  return tex;
}

// Lower Side Sill Band: Graphite Black (#11151d) + Crimson (#dc2626) + Bold White (#ffffff) "LEMANS 64"
// Text sized to width = 0.84m, height = 0.048m centered at z_prompt = +0.02 (z_code = -0.02)
function getShadowSillStripeTexture(side: -1 | 1): THREE.CanvasTexture {
  const existing = cachedShadowSillTex[side];
  if (existing) return existing;
  const w = 1024;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#11151d';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, 0, w, 14);
    ctx.fillRect(0, h - 14, w, 14);

    ctx.save();
    ctx.translate(w * (side === -1 ? 0.478 : 0.522), h * 0.51);
    ctx.font = 'italic 900 76px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('LEMANS 64', 0, 0);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedShadowSillTex[side] = tex;
  return tex;
}

// Windshield Sunstrip (#11151d top 16% + bold #ffffff "LEMANS 64" + bottom #dc2626 crimson stripe, height 0.012m)
function getShadowSunstripTexture(): THREE.CanvasTexture {
  if (cachedShadowSunstripTex) return cachedShadowSunstripTex;
  const w = 1024;
  const h = 160;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#11151d';
    ctx.fillRect(0, 0, w, h);
    const crimsonH = 24; // ~15% of sunstrip (~0.012m)
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, h - crimsonH, w, crimsonH);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'italic 900 90px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LEMANS 64', w * 0.5, (h - crimsonH) * 0.53);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedShadowSunstripTex = tex;
  return tex;
}

function buildShadowSunstripQuad(
  sBot: LoftedChassisSection,
  sTop: LoftedChassisSection,
  margin: number,
  tStart: number,
  tEnd: number,
  normalOffset: number
): THREE.BufferGeometry {
  const xStart = THREE.MathUtils.lerp(sBot.roof[0], sTop.roof[0], tStart) - margin;
  const yStart = THREE.MathUtils.lerp(sBot.roof[1], sTop.roof[1], tStart);
  const zStart = THREE.MathUtils.lerp(sBot.z, sTop.z, tStart);

  const xEnd = THREE.MathUtils.lerp(sBot.roof[0], sTop.roof[0], tEnd) - margin;
  const yEnd = THREE.MathUtils.lerp(sBot.roof[1], sTop.roof[1], tEnd);
  const zEnd = THREE.MathUtils.lerp(sBot.z, sTop.z, tEnd);

  // Looking from front (-Z) toward windshield (+Z): +X is viewer left (u=0), -X is viewer right (u=1)
  const tl = new THREE.Vector3(xEnd, yEnd, zEnd);
  const tr = new THREE.Vector3(-xEnd, yEnd, zEnd);
  const bl = new THREE.Vector3(xStart, yStart, zStart);
  const br = new THREE.Vector3(-xStart, yStart, zStart);

  const e1 = new THREE.Vector3().subVectors(bl, tl);
  const e2 = new THREE.Vector3().subVectors(br, tl);
  const n = new THREE.Vector3().crossVectors(e1, e2).normalize();
  if (n.y < 0) n.negate();

  tl.addScaledVector(n, normalOffset);
  tr.addScaledVector(n, normalOffset);
  bl.addScaledVector(n, normalOffset);
  br.addScaledVector(n, normalOffset);

  const positions = [
    tl.x, tl.y, tl.z, bl.x, bl.y, bl.z, br.x, br.y, br.z,
    tl.x, tl.y, tl.z, br.x, br.y, br.z, tr.x, tr.y, tr.z,
  ];
  const uvs = [
    0, 1, 0, 0, 1, 0,
    0, 1, 1, 0, 1, 1,
  ];

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function evalShadowEndTaperZ(s: LoftedChassisSection, x: number): number {
  if (!s.endTaper) return s.z;
  const ax = Math.abs(x);
  if (ax <= s.endTaper.startX) return s.z;
  const u = (ax - s.endTaper.startX) / Math.max(1e-4, s.endTaper.spanX);
  return s.z + s.endTaper.dz * u * u;
}

function evalShadowTopY(z: number, x = 0): number {
  let idx = 0;
  for (let i = 0; i < SHADOW_LOFT_SECTIONS.length - 1; i++) {
    if (z >= SHADOW_LOFT_SECTIONS[i].z - 1e-4 && z <= SHADOW_LOFT_SECTIONS[i + 1].z + 1e-4) {
      idx = i;
      break;
    }
  }
  const sA = SHADOW_LOFT_SECTIONS[idx];
  const sB = SHADOW_LOFT_SECTIONS[idx + 1];
  const tz = THREE.MathUtils.clamp((z - sA.z) / Math.max(1e-5, sB.z - sA.z), 0, 1);
  const baseY = sA.roof[1] + (sB.roof[1] - sA.roof[1]) * tz;
  const crownY = (sA.crownY ?? 0) + ((sB.crownY ?? 0) - (sA.crownY ?? 0)) * tz;
  if (crownY === 0) return baseY;
  const halfX = Math.max(1e-4, sA.roof[0] + (sB.roof[0] - sA.roof[0]) * tz);
  const u = THREE.MathUtils.clamp(x / halfX, -1, 1);
  return baseY + crownY * (1 - u * u);
}

function evalShadowFlankX(z: number, y: number): number {
  let idx = 0;
  for (let i = 0; i < SHADOW_LOFT_SECTIONS.length - 1; i++) {
    if (z >= SHADOW_LOFT_SECTIONS[i].z - 1e-4 && z <= SHADOW_LOFT_SECTIONS[i + 1].z + 1e-4) {
      idx = i;
      break;
    }
  }
  const sA = SHADOW_LOFT_SECTIONS[idx];
  const sB = SHADOW_LOFT_SECTIONS[idx + 1];
  const tz = THREE.MathUtils.clamp((z - sA.z) / Math.max(1e-5, sB.z - sA.z), 0, 1);
  const botX = sA.bottom[0] + (sB.bottom[0] - sA.bottom[0]) * tz;
  const botY = sA.bottom[1] + (sB.bottom[1] - sA.bottom[1]) * tz;
  const flrX = sA.flare[0] + (sB.flare[0] - sA.flare[0]) * tz;
  const flrY = sA.flare[1] + (sB.flare[1] - sA.flare[1]) * tz;
  const bltX = sA.belt[0] + (sB.belt[0] - sA.belt[0]) * tz;
  const bltY = sA.belt[1] + (sB.belt[1] - sA.belt[1]) * tz;
  if (y <= flrY) {
    const ty = THREE.MathUtils.clamp((y - botY) / Math.max(1e-5, flrY - botY), 0, 1);
    return botX + (flrX - botX) * ty;
  }
  const ty = THREE.MathUtils.clamp((y - flrY) / Math.max(1e-5, bltY - flrY), 0, 1);
  return flrX + (bltX - flrX) * ty;
}

function buildShadowSideBandGeo(
  side: -1 | 1,
  zKnots: readonly number[],
  yMin: number,
  yMax: number,
  normalOffset: number,
  midY?: number
): THREE.BufferGeometry {
  const zMin = zKnots[0];
  const zMax = zKnots[zKnots.length - 1];
  const uOfZ = (z: number) => (side === -1 ? (z - zMin) / (zMax - zMin) : (zMax - z) / (zMax - zMin));

  const positions: number[] = [];
  const uvs: number[] = [];
  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _c = new THREE.Vector3();
  const _e1 = new THREE.Vector3();
  const _e2 = new THREE.Vector3();
  const _n = new THREE.Vector3();

  const pushTri = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    uv0: [number, number],
    uv1: [number, number],
    uv2: [number, number]
  ) => {
    _a.set(p0[0], p0[1], p0[2]);
    _b.set(p1[0], p1[1], p1[2]);
    _c.set(p2[0], p2[1], p2[2]);
    _e1.subVectors(_b, _a);
    _e2.subVectors(_c, _a);
    _n.crossVectors(_e1, _e2);
    if (_n.lengthSq() < 1e-11) return;
    _n.normalize();
    positions.push(
      _a.x + _n.x * normalOffset, _a.y + _n.y * normalOffset, _a.z + _n.z * normalOffset,
      _b.x + _n.x * normalOffset, _b.y + _n.y * normalOffset, _b.z + _n.z * normalOffset,
      _c.x + _n.x * normalOffset, _c.y + _n.y * normalOffset, _c.z + _n.z * normalOffset
    );
    uvs.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1]);
  };

  const rows = midY !== undefined && midY > yMin + 0.005 && midY < yMax - 0.005 ? [yMin, midY, yMax] : [yMin, yMax];
  for (let i = 0; i < zKnots.length - 1; i++) {
    const z0 = zKnots[i];
    const z1 = zKnots[i + 1];
    const u0 = uOfZ(z0);
    const u1 = uOfZ(z1);
    for (let r = 0; r < rows.length - 1; r++) {
      const y0 = rows[r];
      const y1 = rows[r + 1];
      const v0 = (y0 - yMin) / Math.max(1e-5, yMax - yMin);
      const v1 = (y1 - yMin) / Math.max(1e-5, yMax - yMin);
      const p00: [number, number, number] = [side * evalShadowFlankX(z0, y0), y0, z0];
      const p01: [number, number, number] = [side * evalShadowFlankX(z0, y1), y1, z0];
      const p11: [number, number, number] = [side * evalShadowFlankX(z1, y1), y1, z1];
      const p10: [number, number, number] = [side * evalShadowFlankX(z1, y0), y0, z1];
      if (side === 1) {
        pushTri(p00, p01, p11, [u0, v0], [u0, v1], [u1, v1]);
        pushTri(p00, p11, p10, [u0, v0], [u1, v1], [u1, v0]);
      } else {
        pushTri(p00, p10, p11, [u0, v0], [u1, v0], [u1, v1]);
        pushTri(p00, p11, p01, [u0, v0], [u1, v1], [u0, v1]);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function buildShadowTopConformedQuadGeo(
  zKnots: readonly number[],
  xHalfW: number,
  normalOffset: number,
  flipU = false,
  flipV = false
): THREE.BufferGeometry {
  const zMin = zKnots[0];
  const zMax = zKnots[zKnots.length - 1];
  const uL = flipU ? 1 : 0;
  const uR = flipU ? 0 : 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _c = new THREE.Vector3();
  const _e1 = new THREE.Vector3();
  const _e2 = new THREE.Vector3();
  const _n = new THREE.Vector3();

  const pushTri = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    uv0: [number, number],
    uv1: [number, number],
    uv2: [number, number]
  ) => {
    _a.set(...p0);
    _b.set(...p1);
    _c.set(...p2);
    _e1.subVectors(_b, _a);
    _e2.subVectors(_c, _a);
    _n.crossVectors(_e1, _e2);
    if (_n.lengthSq() < 1e-11) return;
    _n.normalize();
    if (_n.y < 0) _n.negate();
    positions.push(
      _a.x + _n.x * normalOffset, _a.y + _n.y * normalOffset, _a.z + _n.z * normalOffset,
      _b.x + _n.x * normalOffset, _b.y + _n.y * normalOffset, _b.z + _n.z * normalOffset,
      _c.x + _n.x * normalOffset, _c.y + _n.y * normalOffset, _c.z + _n.z * normalOffset
    );
    uvs.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1]);
  };

  const xCols = [-xHalfW, 0, xHalfW] as const;
  for (let i = 0; i < zKnots.length - 1; i++) {
    const z0 = zKnots[i];
    const z1 = zKnots[i + 1];
    const v0 = flipV ? 1 - (z0 - zMin) / Math.max(1e-5, zMax - zMin) : (z0 - zMin) / Math.max(1e-5, zMax - zMin);
    const v1 = flipV ? 1 - (z1 - zMin) / Math.max(1e-5, zMax - zMin) : (z1 - zMin) / Math.max(1e-5, zMax - zMin);

    for (let c = 0; c < xCols.length - 1; c++) {
      const xl = xCols[c];
      const xr = xCols[c + 1];
      const t0 = c / (xCols.length - 1);
      const t1 = (c + 1) / (xCols.length - 1);
      const ua = uL + (uR - uL) * t0;
      const ub = uL + (uR - uL) * t1;
      const p0L: [number, number, number] = [xl, evalShadowTopY(z0, xl), z0];
      const p0R: [number, number, number] = [xr, evalShadowTopY(z0, xr), z0];
      const p1L: [number, number, number] = [xl, evalShadowTopY(z1, xl), z1];
      const p1R: [number, number, number] = [xr, evalShadowTopY(z1, xr), z1];

      pushTri(p0L, p1L, p1R, [ua, v0], [ua, v1], [ub, v1]);
      pushTri(p0L, p1R, p0R, [ua, v0], [ub, v1], [ub, v0]);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function buildShadow2000(
  res: BuildResources,
  bodyGroup: THREE.Group,
  wheelsGroup: THREE.Group,
  frontSteerPivots: THREE.Group[],
  wheelSpinPivots: THREE.Group[],
  _taillightMats: THREE.MeshBasicMaterial[],
  taillightEmissiveMats: THREE.MeshStandardMaterial[]
): BuiltCarSubResult {
  // Brilliant Metallic Silver Base (#d8e0ea, roughness 0.22, metalness 0.42, clearcoat 0.90, clearcoatRoughness 0.08, emissive #334155 @ 0.11)
  const pal = createCarMaterialPalette(res, 'shadow', {
    solidColor: 0xd8e0ea,
    roughness: 0.22,
    metalness: 0.42,
    clearcoat: 0.90,
    clearcoatRoughness: 0.08,
    envMapIntensity: 0.98,
    headlightColor: 0xe0f2fe,
  });
  pal.solidPaintMat.emissive.setHex(0x334155);
  pal.solidPaintMat.emissiveIntensity = 0.11;
  pal.solidPaintMat.flatShading = false;

  // Exact Ford GT40 (1964 Le Mans) wheelbase (2.48m) & flush proportional Halibrand stance (-Z = front, +Z = rear):
  const chassisLiftY = 0.062;
  const fAxleZ = -1.22;
  const rAxleZ = 1.26;
  const frontRadius = 0.335;
  const rearRadius = 0.345;
  const frontWheelYLocal = frontRadius - chassisLiftY; // 0.273 local -> 0.335 world (arch apex 0.614 < 0.620 front belt)
  const rearWheelYLocal = rearRadius - chassisLiftY; // 0.283 local -> 0.345 world (arch apex 0.634 < 0.710 rear belt)
  const frontWidth = 0.29;
  const rearWidth = 0.35;
  const frontHalfTrack = 0.80; // 0.80 + 0.145 = 0.945 flush inside 0.955 arch lip
  const rearHalfTrack = 0.83; // 0.83 + 0.175 = 1.005 flush inside 1.012 arch lip
  const frontArchR = 0.341;
  const rearArchR = 0.351;

  const pitchGroup = new THREE.Group();
  pitchGroup.position.y = chassisLiftY;
  bodyGroup.add(pitchGroup);
  const entries: StaticMeshEntry[] = [];

  const gtWheelWellMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x06080e,
      roughness: 0.95,
      metalness: 0.02,
      envMapIntensity: 0.05,
      fog: false,
    })
  );

  // 1. Smooth-shaded indexed 12-slice Ford GT40 (1964) lofted chassis (shared vertices + computeVertexNormals, ZERO toNonIndexed)
  const loft = buildLoftedChassis(SHADOW_LOFT_SECTIONS, {
    axlesZ: [fAxleZ, rAxleZ],
    wheelY: frontWheelYLocal,
    archRadius: frontArchR,
    axleWheelYs: [frontWheelYLocal, rearWheelYLocal],
    axleArchRadii: [frontArchR, rearArchR],
    segments: 16,
    archBevel: 0.005,
    returnFlangeDx: 0.070,
    tubInnerX: 0.44,
    boxFlareX: 0.91,
    axleBoxFlareXs: [0.955, 1.012],
    cornerBevel: 0,
    faceted: false,
    smoothShell: true,
  });
  // Mount main body shell directly as an indexed BufferGeometry (bypassing safeMergeGeometries .toNonIndexed())
  const smoothBodyMesh = new THREE.Mesh(trackGeo(res, loft.bodyGeo), pal.solidPaintMat);
  pitchGroup.add(smoothBodyMesh);
  entries.push({ geometry: loft.wheelWellGeo, material: gtWheelWellMat });

  // Dedicated SHADOW-2000 (GT40 Le Mans) PBR materials
  const gtRecessDarkMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x06080e,
      roughness: 0.94,
      metalness: 0.04,
      envMapIntensity: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      fog: false,
    })
  );
  const gtDeepPipeBoreMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x05070a,
      roughness: 0.96,
      metalness: 0.02,
      envMapIntensity: 0.03,
      fog: false,
    })
  );
  const gtHeadlightBoxMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x0b0f17,
      roughness: 0.42,
      metalness: 0.22,
      envMapIntensity: 0.30,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      fog: false,
    })
  );
  const gtHeadlightBaseMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x070a10,
      roughness: 0.20,
      metalness: 0.16,
      envMapIntensity: 0.35,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      fog: false,
    })
  );
  const gtScoopVoidMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x06080e,
      roughness: 0.95,
      metalness: 0.02,
      envMapIntensity: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      fog: false,
    })
  );
  const gtPillarBlackMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x0b0f17,
      roughness: 0.25,
      metalness: 0.18,
      envMapIntensity: 0.45,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      fog: false,
    })
  );
  const gtSideGasketMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x0b0f17,
      roughness: 0.25,
      metalness: 0.18,
      envMapIntensity: 0.45,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      fog: false,
    })
  );
  const gtFrameSlateMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.56,
      metalness: 0.28,
      envMapIntensity: 0.34,
      fog: false,
    })
  );
  const gtProjectorRingMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.20,
      metalness: 0.88,
      envMapIntensity: 0.92,
      fog: false,
    })
  );
  const gtProjectorMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0xe0f2fe,
      emissiveIntensity: 0.95,
      roughness: 0.10,
      metalness: 0.10,
      envMapIntensity: 0.78,
      fog: false,
    })
  );
  const gtAcrylicLensMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      roughness: 0.05,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      envMapIntensity: 1.0,
      fog: false,
    })
  );
  const gtEngineGlassMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      roughness: 0.09,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.40,
      depthWrite: false,
      envMapIntensity: 1.0,
      fog: false,
    })
  );
  const gtAmberMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.75,
      roughness: 0.15,
      metalness: 0.08,
      envMapIntensity: 0.58,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      fog: false,
    })
  );
  const gtRearAmberMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.95,
      roughness: 0.15,
      metalness: 0.08,
      envMapIntensity: 0.60,
      fog: false,
    })
  );
  const gtTailRedMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.25,
      roughness: 0.14,
      metalness: 0.08,
      envMapIntensity: 0.65,
      fog: false,
    })
  );
  taillightEmissiveMats.push(pal.taillightEmitMat, gtTailRedMat);

  const gtSplitterMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.84,
      metalness: 0.08,
      envMapIntensity: 0.20,
      fog: false,
    })
  );
  const gtChromeMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.14,
      metalness: 0.94,
      envMapIntensity: 1.0,
      fog: false,
    })
  );
  const gtExhaustChromeMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.12,
      metalness: 0.95,
      envMapIntensity: 1.0,
      fog: false,
    })
  );
  const gtFuelCapChromeMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.14,
      metalness: 0.95,
      envMapIntensity: 1.0,
      fog: false,
    })
  );
  const gtSlatSteelMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.30,
      metalness: 0.75,
      envMapIntensity: 0.75,
      fog: false,
    })
  );
  const gtTransaxleMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.30,
      metalness: 0.78,
      envMapIntensity: 0.85,
      fog: false,
    })
  );
  const gtCoolingDuctMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.76,
      metalness: 0.16,
      envMapIntensity: 0.24,
      fog: false,
    })
  );
  const gtBumperetteChromeMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.15,
      metalness: 0.92,
      envMapIntensity: 0.98,
      fog: false,
    })
  );
  const gtRingSilverMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.18,
      metalness: 0.90,
      envMapIntensity: 0.95,
      fog: false,
    })
  );
  const gtEngineBlockMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x1f2735,
      roughness: 0.55,
      metalness: 0.68,
      envMapIntensity: 0.55,
      fog: false,
    })
  );
  const gtValveRedMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.34,
      metalness: 0.28,
      envMapIntensity: 0.52,
      fog: false,
    })
  );
  const gtKammMeshMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      map: getShadowKammMeshTexture(),
      roughness: 0.85,
      metalness: 0.18,
      envMapIntensity: 0.22,
      fog: false,
    })
  );
  const gtGlassMat = trackMat(
    res,
    new THREE.MeshPhysicalMaterial({
      color: 0x0e1726,
      roughness: 0.12,
      metalness: 0.24,
      clearcoat: 0.82,
      clearcoatRoughness: 0.07,
      envMapIntensity: 0.98,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      fog: false,
    })
  );
  const gtTrimMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      color: 0x151b26,
      roughness: 0.74,
      metalness: 0.16,
      envMapIntensity: 0.26,
      fog: false,
    })
  );
  const mkShadowDecalMat = (tex: THREE.CanvasTexture, offset = -2) =>
    trackMat(
      res,
      new THREE.MeshPhysicalMaterial({
        map: tex,
        transparent: true,
        alphaTest: 0.03,
        depthWrite: false,
        roughness: 0.20,
        metalness: 0.16,
        clearcoat: 0.88,
        clearcoatRoughness: 0.10,
        envMapIntensity: 0.78,
        polygonOffset: true,
        polygonOffsetFactor: offset,
        polygonOffsetUnits: offset,
        fog: false,
      })
    );

  // Contoured nosecone solid helper matching s0 quadratic taper (ZERO clipping on radiator mouth, turn signals & splitter)
  const sNose = SHADOW_LOFT_SECTIONS[0];
  const buildShadowContouredNoseBox = (
    xMin: number,
    xMax: number,
    yMin: number,
    yMax: number,
    frontProudOffset: number,
    depth: number,
    segs: number
  ): THREE.BufferGeometry => {
    const pos: number[] = [];
    const uv: number[] = [];
    const pushQuad = (
      a: [number, number, number],
      b: [number, number, number],
      c: [number, number, number],
      d: [number, number, number]
    ) => {
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      uv.push(0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0);
    };
    const zF = (x: number) => evalShadowEndTaperZ(sNose, x) - frontProudOffset;
    for (let i = 0; i < segs; i++) {
      const x0 = THREE.MathUtils.lerp(xMin, xMax, i / segs);
      const x1 = THREE.MathUtils.lerp(xMin, xMax, (i + 1) / segs);
      const zf0 = zF(x0);
      const zf1 = zF(x1);
      const zb0 = zf0 + depth;
      const zb1 = zf1 + depth;
      pushQuad([x0, yMin, zf0], [x0, yMax, zf0], [x1, yMax, zf1], [x1, yMin, zf1]);
      pushQuad([x0, yMax, zf0], [x0, yMax, zb0], [x1, yMax, zb1], [x1, yMax, zf1]);
      pushQuad([x0, yMin, zb0], [x0, yMin, zf0], [x1, yMin, zf1], [x1, yMin, zb1]);
      if (i === 0) pushQuad([x0, yMin, zb0], [x0, yMax, zb0], [x0, yMax, zf0], [x0, yMin, zf0]);
      if (i === segs - 1) pushQuad([x1, yMin, zf1], [x1, yMax, zf1], [x1, yMax, zb1], [x1, yMin, zb1]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    return geo;
  };

  // 2. Covered Acrylic Dual-Projector Headlights, Twin Hood Nostrils, Front Radiator Mouth, Splitter & 4 Side Scoops
  const gtBloom: OpticalBloomSpriteSpec[] = [];

  // Front Radiator Mouth (#06080e: width 0.88, height 0.095, depth 0.05 at x = 0, y = 0.22, contoured to rounded nosecone)
  entries.push({
    geometry: buildShadowContouredNoseBox(-0.44, 0.44, 0.172, 0.268, 0.006, 0.05, 12),
    material: gtRecessDarkMat,
  });
  entries.push({
    geometry: buildShadowContouredNoseBox(-0.43, 0.43, 0.215, 0.225, 0.008, 0.03, 10),
    material: gtTrimMat,
  });

  // Black Front Chin Splitter (#111827: width 1.32, height 0.025, depth 0.10 at y = 0.155, contoured cleanly to nosecone)
  entries.push({
    geometry: buildShadowContouredNoseBox(-0.66, 0.66, 0.143, 0.168, 0.014, 0.10, 14),
    material: gtSplitterMat,
  });

  // Front Crimson Racing Tow Hook (#dc2626 ring: outerR = 0.040, innerR = 0.022, depth = 0.012 at x = 0.28, y = 0.21, z_code = -2.025)
  const towHookShape = new THREE.Shape();
  towHookShape.absarc(0, 0, 0.040, 0, Math.PI * 2, false);
  const towHookHole = new THREE.Path();
  towHookHole.absarc(0, 0, 0.022, 0, Math.PI * 2, true);
  towHookShape.holes.push(towHookHole);
  const towHookRing = new THREE.ExtrudeGeometry(towHookShape, {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.0018,
    bevelSize: 0.0018,
    bevelSegments: 2,
    curveSegments: 20,
  });
  towHookRing.translate(0, 0, -0.006);
  towHookRing.rotateX(Math.PI * 0.5);
  towHookRing.translate(0.28, 0.21, -2.042);
  entries.push({ geometry: towHookRing, material: gtValveRedMat });

  const towHookStem = createBeveledBox(0.024, 0.014, 0.048, 0.002, 1);
  towHookStem.translate(0.28, 0.21, -2.005);
  entries.push({ geometry: towHookStem, material: gtValveRedMat });

  // Exact front fender ramp evaluator accounting for s0 endTaper -> s1 (-1.86) -> s2 (-1.44)
  // Guarantees 100% flush embedded headlights with ZERO raised sidewalls or floating corners.
  const evalShadowNoseRamp = (wx: number, wz: number) => {
    const z0 = evalShadowEndTaperZ(SHADOW_LOFT_SECTIONS[0], wx);
    const z1 = SHADOW_LOFT_SECTIONS[1].z; // -1.86
    const z2 = SHADOW_LOFT_SECTIONS[2].z; // -1.44
    const y0 = SHADOW_LOFT_SECTIONS[0].roof[1]; // 0.36
    const y1 = SHADOW_LOFT_SECTIONS[1].roof[1]; // 0.47
    const y2 = SHADOW_LOFT_SECTIONS[2].roof[1]; // 0.63
    if (wz <= z1) {
      const span = Math.max(0.05, z1 - z0);
      const t = THREE.MathUtils.clamp((wz - z0) / span, 0, 1);
      const slope = (y1 - y0) / span;
      const pitch = -Math.atan(slope);
      return { y: y0 + (y1 - y0) * t, pitch, ny: Math.cos(-pitch), nz: -Math.sin(-pitch) };
    }
    const span = Math.max(0.05, z2 - z1);
    const t = THREE.MathUtils.clamp((wz - z1) / span, 0, 1);
    const slope = (y2 - y1) / span;
    const pitch = -Math.atan(slope);
    return { y: y1 + (y2 - y1) * t, pitch, ny: Math.cos(-pitch), nz: -Math.sin(-pitch) };
  };

  // Builds a surface-conformed ultra-thin curved plate/strip hugging the front fender ramp
  const buildConformedHeadlightStrip = (
    side: -1 | 1,
    lx0: number,
    lx1: number,
    lz0: number,
    lz1: number,
    topNormalOffset: number,
    thickness: number,
    zSteps = 6
  ): THREE.BufferGeometry => {
    const hlCx = side * 0.61;
    const hlCz = -1.75;
    const hlYaw = side * 0.06;
    const cosY = Math.cos(hlYaw);
    const sinY = Math.sin(hlYaw);
    const projZScale = Math.cos(0.46); // Convert ramp arc length to horizontal Z projection

    const samplePt = (lx: number, lz: number, nOff: number): [number, number, number] => {
      const hz = lz * projZScale;
      const wx = hlCx + lx * cosY + hz * sinY;
      const wz = hlCz - lx * sinY + hz * cosY;
      const surf = evalShadowNoseRamp(wx, wz);
      return [wx, surf.y + surf.ny * nOff, wz + surf.nz * nOff];
    };

    const pos: number[] = [];
    const uv: number[] = [];
    const pushQuad = (
      a: [number, number, number],
      b: [number, number, number],
      c: [number, number, number],
      d: [number, number, number]
    ) => {
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      uv.push(0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0);
    };

    const botOff = topNormalOffset - thickness;
    for (let i = 0; i < zSteps; i++) {
      const aZ = THREE.MathUtils.lerp(lz0, lz1, i / zSteps);
      const bZ = THREE.MathUtils.lerp(lz0, lz1, (i + 1) / zSteps);
      const t00 = samplePt(lx0, aZ, topNormalOffset);
      const t10 = samplePt(lx1, aZ, topNormalOffset);
      const t11 = samplePt(lx1, bZ, topNormalOffset);
      const t01 = samplePt(lx0, bZ, topNormalOffset);
      // Top outward face (+Y/-Z normal)
      pushQuad(t00, t01, t11, t10);

      if (thickness > 0.002) {
        const b00 = samplePt(lx0, aZ, botOff);
        const b10 = samplePt(lx1, aZ, botOff);
        const b11 = samplePt(lx1, bZ, botOff);
        const b01 = samplePt(lx0, bZ, botOff);
        // Subtle sealed perimeter walls (all embedded flush inside fender)
        pushQuad(b00, b01, t01, t00);
        pushQuad(t10, t11, b11, b10);
        if (i === 0) pushQuad(b00, t00, t10, b10);
        if (i === zSteps - 1) pushQuad(t01, b01, b11, t11);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    return geo;
  };

  // Builds a true sculpted 3D aerodynamic "C"-shaped side intake shell in body color (#d8e0ea)
  // anchored directly into the body flank (-innerEmbed), flaring smoothly to maxProtrusion (0.016m) at the rear mouth wall,
  // with recessed matte-black cavity (#04060a) + 1 center divider (#1e293b) anchored into the inner wall & rear throat.
  const addSculptedCSideScoop = (
    side: -1 | 1,
    cy: number,
    cz: number,
    mouthH: number,
    depth: number,
    maxProtrusion: number,
    wallT: number,
    innerEmbed = 0.010
  ) => {
    const zFront = cz - depth * 0.5;
    const zRear = cz + depth * 0.5;
    const zTailFade = zRear + 0.044;
    const yInBot = cy - mouthH * 0.5;
    const yInTop = cy + mouthH * 0.5;
    const yOutBot = yInBot - wallT;
    const yOutTop = yInTop + wallT;

    const pushOrientedTri = (
      pos: number[],
      uv: number[],
      a: [number, number, number],
      b: [number, number, number],
      c: [number, number, number],
      flip: boolean
    ) => {
      if (!flip) {
        pos.push(...a, ...b, ...c);
      } else {
        pos.push(...a, ...c, ...b);
      }
      uv.push(0, 0, 0, 1, 1, 1);
    };

    const pushOrientedQuad = (
      pos: number[],
      uv: number[],
      a: [number, number, number],
      b: [number, number, number],
      c: [number, number, number],
      d: [number, number, number],
      flip: boolean
    ) => {
      pushOrientedTri(pos, uv, a, b, c, flip);
      pushOrientedTri(pos, uv, a, c, d, flip);
    };

    const mkGeo = (pos: number[], uv: number[]): THREE.BufferGeometry => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      return g;
    };

    const shellPos: number[] = [];
    const shellUv: number[] = [];
    const voidPos: number[] = [];
    const voidUv: number[] = [];
    const vanePos: number[] = [];
    const vaneUv: number[] = [];

    const flipSide = side === -1;
    const segs = 8;
    const protAt = (t: number) =>
      0.001 + (maxProtrusion - 0.001) * Math.pow(THREE.MathUtils.clamp(t, 0, 1), 1.05);

    // 1) Top & Bottom sculpted flaring cowl lips of the "C" anchored cleanly inside body flank
    const addFlaredLip = (yLow: number, yHigh: number) => {
      for (let i = 0; i < segs; i++) {
        const t0 = i / segs;
        const t1 = (i + 1) / segs;
        const za = THREE.MathUtils.lerp(zFront, zRear, t0);
        const zb = THREE.MathUtils.lerp(zFront, zRear, t1);
        const pa = protAt(t0);
        const pb = protAt(t1);

        const xInAL = side * (evalShadowFlankX(za, yLow) - innerEmbed);
        const xInAH = side * (evalShadowFlankX(za, yHigh) - innerEmbed);
        const xOutAL = side * (evalShadowFlankX(za, yLow) + pa);
        const xOutAH = side * (evalShadowFlankX(za, yHigh) + pa);

        const xInBL = side * (evalShadowFlankX(zb, yLow) - innerEmbed);
        const xInBH = side * (evalShadowFlankX(zb, yHigh) - innerEmbed);
        const xOutBL = side * (evalShadowFlankX(zb, yLow) + pb);
        const xOutBH = side * (evalShadowFlankX(zb, yHigh) + pb);

        // Outer sculpted flank face
        pushOrientedQuad(
          shellPos,
          shellUv,
          [xOutAL, yLow, za],
          [xOutAH, yHigh, za],
          [xOutBH, yHigh, zb],
          [xOutBL, yLow, zb],
          flipSide
        );
        // Top bevel face (+Y)
        pushOrientedQuad(
          shellPos,
          shellUv,
          [xInAH, yHigh, za],
          [xInBH, yHigh, zb],
          [xOutBH, yHigh, zb],
          [xOutAH, yHigh, za],
          flipSide
        );
        // Bottom bevel face (-Y)
        pushOrientedQuad(
          shellPos,
          shellUv,
          [xOutAL, yLow, za],
          [xOutBL, yLow, zb],
          [xInBL, yLow, zb],
          [xInAL, yLow, za],
          flipSide
        );
      }
      // Sealed front edge cap at zFront anchored into flank
      const xInFL = side * (evalShadowFlankX(zFront, yLow) - innerEmbed);
      const xInFH = side * (evalShadowFlankX(zFront, yHigh) - innerEmbed);
      const xOutFL = side * (evalShadowFlankX(zFront, yLow) + protAt(0));
      const xOutFH = side * (evalShadowFlankX(zFront, yHigh) + protAt(0));
      pushOrientedQuad(
        shellPos,
        shellUv,
        [xOutFL, yLow, zFront],
        [xInFL, yLow, zFront],
        [xInFH, yHigh, zFront],
        [xOutFH, yHigh, zFront],
        flipSide
      );
    };

    addFlaredLip(yInTop, yOutTop);
    addFlaredLip(yOutBot, yInBot);

    // 2) Rear sculpted shroud wall closing the back of the "C" (at zRear, tapering cleanly back into haunch at zTailFade)
    const yKnots = [yOutBot, yInBot, cy, yInTop, yOutTop];
    for (let k = 0; k < yKnots.length - 1; k++) {
      const ya = yKnots[k];
      const yb = yKnots[k + 1];
      const xInRA = side * (evalShadowFlankX(zRear, ya) - innerEmbed);
      const xInRB = side * (evalShadowFlankX(zRear, yb) - innerEmbed);
      const xOutRA = side * (evalShadowFlankX(zRear, ya) + maxProtrusion);
      const xOutRB = side * (evalShadowFlankX(zRear, yb) + maxProtrusion);
      const xFadeA = side * (evalShadowFlankX(zTailFade, ya) - 0.008);
      const xFadeB = side * (evalShadowFlankX(zTailFade, yb) - 0.008);

      // Sloped outer aerodynamic tail ramp back into rear fender haunch
      pushOrientedQuad(
        shellPos,
        shellUv,
        [xOutRA, ya, zRear],
        [xOutRB, yb, zRear],
        [xFadeB, yb, zTailFade],
        [xFadeA, ya, zTailFade],
        flipSide
      );
      // Forward-facing inner lip rim at zRear
      pushOrientedQuad(
        shellPos,
        shellUv,
        [xInRA, ya, zRear],
        [xInRB, yb, zRear],
        [xOutRB, yb, zRear],
        [xOutRA, ya, zRear],
        flipSide
      );
    }
    // Seal top & bottom triangular end caps of the rear shroud fade
    const xOutRT = side * (evalShadowFlankX(zRear, yOutTop) + maxProtrusion);
    const xInRT = side * (evalShadowFlankX(zRear, yOutTop) - 0.010);
    const xFadeT = side * (evalShadowFlankX(zTailFade, yOutTop) - 0.008);
    pushOrientedTri(
      shellPos,
      shellUv,
      [xInRT, yOutTop, zRear],
      [xFadeT, yOutTop, zTailFade],
      [xOutRT, yOutTop, zRear],
      flipSide
    );
    const xOutRB = side * (evalShadowFlankX(zRear, yOutBot) + maxProtrusion);
    const xInRB = side * (evalShadowFlankX(zRear, yOutBot) - 0.010);
    const xFadeB = side * (evalShadowFlankX(zTailFade, yOutBot) - 0.008);
    pushOrientedTri(
      shellPos,
      shellUv,
      [xOutRB, yOutBot, zRear],
      [xFadeB, yOutBot, zTailFade],
      [xInRB, yOutBot, zRear],
      flipSide
    );

    // 3) Deep matte-black void (#04060a, roughness 0.95) rigorously recessed inside the "C" cavity
    const zVoidStart = zFront + 0.016;
    for (let i = 0; i < segs; i++) {
      const za = THREE.MathUtils.lerp(zVoidStart, zRear - 0.002, i / segs);
      const zb = THREE.MathUtils.lerp(zVoidStart, zRear - 0.002, (i + 1) / segs);
      const xAB = side * (evalShadowFlankX(za, yInBot) + 0.0015);
      const xAT = side * (evalShadowFlankX(za, yInTop) + 0.0015);
      const xBB = side * (evalShadowFlankX(zb, yInBot) + 0.0015);
      const xBT = side * (evalShadowFlankX(zb, yInTop) + 0.0015);
      pushOrientedQuad(
        voidPos,
        voidUv,
        [xAB, yInBot, za],
        [xAT, yInTop, za],
        [xBT, yInTop, zb],
        [xBB, yInBot, zb],
        flipSide
      );
    }
    // Deep black intake throat facing forward (-Z) strictly recessed behind rear cowl lip
    const xThroatInB = side * (evalShadowFlankX(zRear - 0.003, yInBot) - 0.002);
    const xThroatInT = side * (evalShadowFlankX(zRear - 0.003, yInTop) - 0.002);
    const xThroatOutB = side * (evalShadowFlankX(zRear - 0.003, yInBot) + maxProtrusion - 0.004);
    const xThroatOutT = side * (evalShadowFlankX(zRear - 0.003, yInTop) + maxProtrusion - 0.004);
    pushOrientedQuad(
      voidPos,
      voidUv,
      [xThroatInB, yInBot, zRear - 0.003],
      [xThroatInT, yInTop, zRear - 0.003],
      [xThroatOutT, yInTop, zRear - 0.003],
      [xThroatOutB, yInBot, zRear - 0.003],
      flipSide
    );

    // 4) Single thin horizontal center divider vane (#1e293b) anchored into inner cavity wall (-0.006m) and rear throat
    const vaneH = 0.0055;
    const zVaneStart = zFront + 0.024;
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      const za = THREE.MathUtils.lerp(zVaneStart, zRear + 0.002, t0);
      const zb = THREE.MathUtils.lerp(zVaneStart, zRear + 0.002, t1);
      const pa = Math.min(maxProtrusion - 0.002, protAt(t0) * 0.88);
      const pb = Math.min(maxProtrusion - 0.002, protAt(t1) * 0.88);
      const xInA = side * (evalShadowFlankX(za, cy) - 0.006);
      const xOutA = side * (evalShadowFlankX(za, cy) + pa);
      const xInB = side * (evalShadowFlankX(zb, cy) - 0.006);
      const xOutB = side * (evalShadowFlankX(zb, cy) + pb);

      pushOrientedQuad(
        vanePos,
        vaneUv,
        [xOutA, cy - vaneH, za],
        [xOutA, cy + vaneH, za],
        [xOutB, cy + vaneH, zb],
        [xOutB, cy - vaneH, zb],
        flipSide
      );
      pushOrientedQuad(
        vanePos,
        vaneUv,
        [xInA, cy + vaneH, za],
        [xInB, cy + vaneH, zb],
        [xOutB, cy + vaneH, zb],
        [xOutA, cy + vaneH, za],
        flipSide
      );
      pushOrientedQuad(
        vanePos,
        vaneUv,
        [xOutA, cy - vaneH, za],
        [xOutB, cy - vaneH, zb],
        [xInB, cy - vaneH, zb],
        [xInA, cy - vaneH, za],
        flipSide
      );
    }

    entries.push({ geometry: mkGeo(shellPos, shellUv), material: pal.solidPaintMat });
    entries.push({ geometry: mkGeo(voidPos, voidUv), material: gtScoopVoidMat });
    entries.push({ geometry: mkGeo(vanePos, vaneUv), material: gtFrameSlateMat });
  };

  for (const side of [-1, 1] as const) {
    // 2 Flush Recessed Hood Air Vents (x = ±0.25, y ≈ 0.625, z_prompt = +1.22 -> z_code = -1.22, width = 0.24, height = 0.014, depth = 0.40):
    // Integrated #d8e0ea silver chamfered bezel, deep #06080e cavity & 2 recessed #1e293b internal vanes
    addConformedFlushHoodVent(entries, {
      centerX: side * 0.25,
      zStart: -1.42,
      zEnd: -1.02,
      width: 0.24,
      height: 0.014,
      evalTopY: evalShadowTopY,
      baseLift: 0.0052,
      rimWidthX: 0.015,
      rimDepthF: 0.026,
      rimDepthR: 0.018,
      vaneCount: 2,
      paintMat: pal.solidPaintMat,
      voidMat: gtRecessDarkMat,
      vaneMat: gtFrameSlateMat,
      zSteps: 8,
    });

    // 100% Embedded Flush Headlights (ZERO raised boxy sidewalls!):
    // Surface-conformed thin dark base (#070a10, roughness 0.20, 0.25 × 0.014 × 0.36),
    // 2 ultra-low circular projectors (r = 0.042, #94a3b8 ring, #e0f2fe emissive 0.95),
    // thin #0f172a 0.008m perimeter trim, and flush transparent acrylic cover (0.26 × 0.006 × 0.37, opacity 0.28, clearcoat 1.0)
    entries.push({
      geometry: buildConformedHeadlightStrip(side, -0.125, 0.125, -0.180, 0.180, 0.0035, 0.014, 7),
      material: gtHeadlightBaseMat,
    });

    // Dual low-profile circular projectors at local offsets (-0.052, 0.004, -0.04) and (+0.052, 0.004, +0.04)
    const hlCx = side * 0.61;
    const hlCz = -1.75;
    const hlYaw = side * 0.06;
    const cosY = Math.cos(hlYaw);
    const sinY = Math.sin(hlYaw);
    const projZScale = Math.cos(0.46);
    const projOffsets: readonly [number, number][] = [
      [-0.052, -0.04 * side],
      [0.052, 0.04 * side],
    ];
    for (const [pLx, pLz] of projOffsets) {
      const hz = pLz * projZScale;
      const wx = hlCx + pLx * cosY + hz * sinY;
      const wz = hlCz - pLx * sinY + hz * cosY;
      const surf = evalShadowNoseRamp(wx, wz);

      const core = new THREE.CylinderGeometry(0.039, 0.042, 0.009, 16);
      core.rotateX(surf.pitch);
      core.rotateY(hlYaw);
      core.translate(wx, surf.y + surf.ny * 0.0075, wz + surf.nz * 0.0075);
      entries.push({ geometry: core, material: gtProjectorMat });

      const ring = new THREE.TorusGeometry(0.042, 0.0046, 8, 16);
      ring.rotateX(Math.PI * 0.5 + surf.pitch);
      ring.rotateY(hlYaw);
      ring.translate(wx, surf.y + surf.ny * 0.0085, wz + surf.nz * 0.0085);
      entries.push({ geometry: ring, material: gtProjectorRingMat });
    }

    // 0.008m #0f172a perimeter bezel anchored cleanly into the fender wrapping the base (0.25 × 0.36) with zero gap
    entries.push({
      geometry: buildConformedHeadlightStrip(side, -0.133, 0.133, -0.188, -0.180, 0.0128, 0.022, 2),
      material: gtCoolingDuctMat,
    });
    entries.push({
      geometry: buildConformedHeadlightStrip(side, -0.133, 0.133, 0.180, 0.188, 0.0128, 0.022, 2),
      material: gtCoolingDuctMat,
    });
    entries.push({
      geometry: buildConformedHeadlightStrip(side, -0.133, -0.125, -0.188, 0.188, 0.0128, 0.022, 7),
      material: gtCoolingDuctMat,
    });
    entries.push({
      geometry: buildConformedHeadlightStrip(side, 0.125, 0.133, -0.188, 0.188, 0.0128, 0.022, 7),
      material: gtCoolingDuctMat,
    });

    // Flush transparent acrylic cover (opacity 0.28, clearcoat 1.0) resting directly on the +0.0035 base and closed by the 0.008m frame
    entries.push({
      geometry: buildConformedHeadlightStrip(side, -0.126, 0.126, -0.181, 0.181, 0.0126, 0.0091, 7),
      material: gtAcrylicLensMat,
    });

    const bloomSurf = evalShadowNoseRamp(hlCx, hlCz);
    gtBloom.push({
      x: hlCx,
      y: bloomSurf.y + bloomSurf.ny * 0.036,
      z: hlCz + bloomSurf.nz * 0.036,
      scaleX: 0.36,
      scaleY: 0.22,
      color: 0xe0f2fe,
      opacity: 0.42,
    });

    // Embedded Front Auxiliary Amber Turn Signals (x = ±0.58, y = 0.24, width 0.14, height 0.045, #f59e0b, contoured to rounded nose)
    const sigX0 = side === -1 ? -0.65 : 0.51;
    const sigX1 = side === -1 ? -0.51 : 0.65;
    entries.push({
      geometry: buildShadowContouredNoseBox(sigX0 - 0.005, sigX1 + 0.005, 0.24 - 0.026, 0.24 + 0.026, 0.005, 0.020, 4),
      material: gtHeadlightBoxMat,
    });
    entries.push({
      geometry: buildShadowContouredNoseBox(sigX0, sigX1, 0.24 - 0.0225, 0.24 + 0.0225, 0.008, 0.018, 4),
      material: gtAmberMat,
    });

    // Signature Twin Chrome GT40 Quick-Fill Fuel Caps (2x): CylinderGeometry(0.042, 0.042, 0.018, 12) #f1f5f9 + #0f172a center latch
    // Mounted on both front fender shoulders at x = ±0.78, y = 0.642, z_prompt = +0.78 -> z_code = -0.78
    const fuelCapBase = new THREE.CylinderGeometry(0.042, 0.044, 0.018, 12);
    fuelCapBase.translate(side * 0.78, 0.642, -0.78);
    entries.push({ geometry: fuelCapBase, material: gtFuelCapChromeMat });

    const fuelCapLatch = createBeveledBox(0.018, 0.008, 0.054, 0.002, 1);
    fuelCapLatch.translate(side * 0.78, 0.653, -0.78);
    entries.push({ geometry: fuelCapLatch, material: gtCoolingDuctMat });

    // Classic GT40 Conical Bullet Mirrors (2x): #d8e0ea cone (r = 0.038, length = 0.10, rotX = PI/2) + #0f172a stalk (h = 0.045)
    // Mounted at x = ±0.92, y = 0.71, z_prompt = +0.46 -> z_code = -0.46
    const mStalk = createBeveledBox(0.014, 0.045, 0.028, 0.002, 1);
    mStalk.rotateZ(-side * 0.42);
    mStalk.translate(side * 0.898, 0.672, -0.46);
    entries.push({ geometry: mStalk, material: gtCoolingDuctMat });

    const mBullet = new THREE.CylinderGeometry(0.016, 0.038, 0.10, 14);
    mBullet.rotateX(Math.PI * 0.5);
    mBullet.translate(side * 0.92, 0.71, -0.46);
    entries.push({ geometry: mBullet, material: pal.solidPaintMat });

    const mGlass = new THREE.CylinderGeometry(0.032, 0.032, 0.006, 14);
    mGlass.rotateX(Math.PI * 0.5);
    mGlass.translate(side * 0.92, 0.71, -0.410);
    entries.push({ geometry: mGlass, material: gtRingSilverMat });

    // Integrated elongated GT40 rear-fender side intake scoop hugging the flank curvature cleanly
    // (#d8e0ea body-colored 0.015m tapered surround, 0.010m subtle flare, #06080e recessed cavity, #1e293b flow divider)
    // Spans z = +0.42..+0.92 (clears door roundel ahead and rear wheel arch behind, keeps sill stripe clean)
    addSculptedCSideScoop(side, 0.495, 0.67, 0.145, 0.50, 0.010, 0.015, 0.026);
  }

  // 3. Mid-Engine V8 Transparent Glass Bay (8 Gleaming Chrome Velocity Stacks), Sporty GT40 Ducktail & Sleek Kammback Rear Fascia
  const baySlope = 0.095;
  const bayFloor = createBeveledBox(0.84, 0.022, 0.76, 0.003, 1);
  bayFloor.rotateX(baySlope);
  bayFloor.translate(0, 0.695, 1.20);
  entries.push({ geometry: bayFloor, material: gtRecessDarkMat });

  const intakePlenum = createBeveledBox(0.42, 0.028, 0.62, 0.004, 1);
  intakePlenum.rotateX(baySlope);
  intakePlenum.translate(0, 0.707, 1.18);
  entries.push({ geometry: intakePlenum, material: gtEngineBlockMat });

  for (const side of [-1, 1] as const) {
    const valveCover = createBeveledBox(0.11, 0.024, 0.58, 0.004, 1);
    valveCover.rotateX(baySlope);
    valveCover.translate(side * 0.27, 0.705, 1.18);
    entries.push({ geometry: valveCover, material: gtValveRedMat });
  }

  // 8 Gleaming Chrome V8 Velocity Stacks (Cornetas): 2 rows × 4 cylinders
  const stackZs = [0.96, 1.10, 1.24, 1.38] as const;
  for (const side of [-1, 1] as const) {
    for (const sz of stackZs) {
      const deckAtZ = evalShadowTopY(sz);
      const baseY = deckAtZ + 0.028;
      const stack = new THREE.CylinderGeometry(0.0285, 0.022, 0.064, 16);
      stack.translate(side * 0.14, baseY, sz);
      entries.push({ geometry: stack, material: gtExhaustChromeMat });

      const bore = new THREE.CylinderGeometry(0.021, 0.021, 0.008, 14);
      bore.translate(side * 0.14, baseY + 0.030, sz);
      entries.push({ geometry: bore, material: gtRecessDarkMat });
    }
  }

  // Perimeter frame + transparent glass mid-engine cover conformed to the lower fluid GT40 rear deck
  const coverY = 0.746;
  const coverFrameF = createBeveledBox(0.88, 0.050, 0.024, 0.003, 1);
  coverFrameF.translate(0, 0.740, 0.82);
  entries.push({ geometry: coverFrameF, material: gtTrimMat });

  const coverFrameR = createBeveledBox(0.88, 0.042, 0.024, 0.003, 1);
  coverFrameR.translate(0, 0.690, 1.58);
  entries.push({ geometry: coverFrameR, material: gtTrimMat });

  for (const side of [-1, 1] as const) {
    const coverSideRail = createBeveledBox(0.024, 0.048, 0.78, 0.003, 1);
    coverSideRail.rotateX(baySlope);
    coverSideRail.translate(side * 0.43, 0.720, 1.20);
    entries.push({ geometry: coverSideRail, material: gtTrimMat });
  }

  const engineGlassCover = createBeveledBox(0.86, 0.010, 0.78, 0.002, 1);
  engineGlassCover.rotateX(baySlope);
  engineGlassCover.translate(0, coverY, 1.20);
  entries.push({ geometry: engineGlassCover, material: gtEngineGlassMat });

  // Sculpted Body-Color (#d8e0ea) GT40 Sporty Ducktail Lip on trailing edge (z_code = +1.96..+2.11 -> z_prompt ≈ -2.10)
  const ducktailShape = new THREE.Shape();
  ducktailShape.moveTo(-0.11, -0.006); // Front edge seated seamlessly inside rear deck
  ducktailShape.lineTo(0.035, -0.016); // Rear underside tucked onto tail edge
  ducktailShape.lineTo(0.042, 0.032);  // Sporty upward ducktail kick (+3.2cm)
  ducktailShape.lineTo(0.022, 0.034);  // Crisp trailing lip crest
  ducktailShape.quadraticCurveTo(-0.04, 0.006, -0.11, 0.002);
  ducktailShape.closePath();
  const ducktailGeo = new THREE.ExtrudeGeometry(ducktailShape, {
    depth: 1.58,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 10,
  });
  ducktailGeo.translate(0, 0, -0.79);
  ducktailGeo.rotateY(-Math.PI * 0.5);
  ducktailGeo.translate(0, 0.646, 2.072);
  entries.push({ geometry: ducktailGeo, material: pal.solidPaintMat });

  // ICONIC GT40 REAR FASCIA (slimmed and aligned to z = +2.065..+2.100 under the sculpted ducktail):
  // (a) Dark Kammback Recessed Panel (#07090e: width 1.62, height 0.29, depth 0.04 at x = 0, y = 0.455, z = +2.065)
  const kammGrille = createBeveledBox(1.62, 0.29, 0.04, 0.003, 1);
  kammGrille.translate(0, 0.455, 2.065);
  entries.push({ geometry: kammGrille, material: gtKammMeshMat });

  // (b) 4 Horizontal Metallic Grille Slats (#475569, metalness 0.75 at z_code = +2.075)
  for (const slatY of [0.37, 0.425, 0.48, 0.535] as const) {
    const slat = createBeveledBox(1.54, 0.011, 0.025, 0.002, 1);
    slat.translate(0, slatY, 2.075);
    entries.push({ geometry: slat, material: gtSlatSteelMat });
  }

  // (c) Chrome Perimeter Frame (#e2e8f0, thickness 0.018, depth 0.064) deeply anchored into the Kammback tail
  const kammChromeTop = createBeveledBox(1.656, 0.018, 0.064, 0.002, 1);
  kammChromeTop.translate(0, 0.609, 2.062);
  entries.push({ geometry: kammChromeTop, material: gtChromeMat });

  const kammChromeBot = createBeveledBox(1.656, 0.018, 0.064, 0.002, 1);
  kammChromeBot.translate(0, 0.301, 2.062);
  entries.push({ geometry: kammChromeBot, material: gtChromeMat });

  for (const side of [-1, 1] as const) {
    const kammChromeSide = createBeveledBox(0.018, 0.326, 0.064, 0.002, 1);
    kammChromeSide.translate(side * 0.819, 0.455, 2.062);
    entries.push({ geometry: kammChromeSide, material: gtChromeMat });

    // (d) Classic Round GT40 Taillights with Thick Chrome Ring (2x) at x = ±0.64, y = 0.485, z = +2.096
    const tailRing = new THREE.TorusGeometry(0.090, 0.014, 8, 20);
    tailRing.translate(side * 0.64, 0.485, 2.096);
    entries.push({ geometry: tailRing, material: gtChromeMat });

    const tailLens = new THREE.CylinderGeometry(0.080, 0.080, 0.022, 24);
    tailLens.rotateX(Math.PI * 0.5);
    tailLens.translate(side * 0.64, 0.485, 2.094);
    entries.push({ geometry: tailLens, material: gtTailRedMat });

    // Round Amber Turn Signal (2x): radius = 0.034 #f59e0b + chrome bezel at x = ±0.46, y = 0.485
    const auxRing = new THREE.TorusGeometry(0.038, 0.006, 8, 18);
    auxRing.translate(side * 0.46, 0.485, 2.096);
    entries.push({ geometry: auxRing, material: gtChromeMat });

    const auxLens = new THREE.CylinderGeometry(0.034, 0.034, 0.020, 18);
    auxLens.rotateX(Math.PI * 0.5);
    auxLens.translate(side * 0.46, 0.485, 2.094);
    entries.push({ geometry: auxLens, material: gtRearAmberMat });

    // (e) Prominent Central Twin Chrome Exhaust Pipes (2x) at x = ±0.105, y = 0.43, z_code = +2.10
    const pipeCollar = new THREE.CylinderGeometry(0.076, 0.080, 0.028, 16);
    pipeCollar.rotateX(Math.PI * 0.5);
    pipeCollar.translate(side * 0.105, 0.43, 2.080);
    entries.push({ geometry: pipeCollar, material: gtCoolingDuctMat });

    const pipeOuter = new THREE.CylinderGeometry(0.066, 0.066, 0.18, 16);
    pipeOuter.rotateX(Math.PI * 0.5);
    pipeOuter.translate(side * 0.105, 0.43, 2.100);
    entries.push({ geometry: pipeOuter, material: gtExhaustChromeMat });

    const pipeBore = new THREE.CylinderGeometry(0.054, 0.054, 0.024, 16);
    pipeBore.rotateX(Math.PI * 0.5);
    pipeBore.translate(side * 0.105, 0.43, 2.180);
    entries.push({ geometry: pipeBore, material: gtDeepPipeBoreMat });

    // (f) 2 Rear Chrome Bumperettes (#e2e8f0: width 0.075, height 0.11, depth 0.068 at x = ±0.34, y = 0.325, z = +2.090)
    const bumperette = createBeveledBox(0.075, 0.11, 0.068, 0.006, 2);
    bumperette.translate(side * 0.34, 0.325, 2.090);
    entries.push({ geometry: bumperette, material: gtBumperetteChromeMat });

    // (g) Lower Rear Cooling Ducts (#0f172a: width 0.38, height 0.095 at x = ±0.48, y = 0.23, z = +2.040)
    const rearDuct = createBeveledBox(0.38, 0.095, 0.12, 0.005, 1);
    rearDuct.translate(side * 0.48, 0.23, 2.040);
    entries.push({ geometry: rearDuct, material: gtCoolingDuctMat });

    const rearDuctBore = createBeveledBox(0.34, 0.068, 0.020, 0.002, 1);
    rearDuctBore.translate(side * 0.48, 0.23, 2.094);
    entries.push({ geometry: rearDuctBore, material: gtDeepPipeBoreMat });

    gtBloom.push({
      x: side * 0.64,
      y: 0.485,
      z: 2.132,
      scaleX: 0.35,
      scaleY: 0.35,
      color: 0xef4444,
      opacity: 0.50,
    });
  }

  // (h) Exposed Cast-Aluminum Le Mans Transaxle Housing (#94a3b8 at x = 0, y = 0.235, z = +2.040)
  const transaxleMount = createBeveledBox(0.50, 0.032, 0.09, 0.003, 1);
  transaxleMount.translate(0, 0.298, 2.045);
  entries.push({ geometry: transaxleMount, material: gtCoolingDuctMat });

  const transaxleBox = createBeveledBox(0.46, 0.135, 0.16, 0.008, 2);
  transaxleBox.translate(0, 0.235, 2.040);
  entries.push({ geometry: transaxleBox, material: gtTransaxleMat });

  const transaxleCap = new THREE.CylinderGeometry(0.046, 0.052, 0.032, 12);
  transaxleCap.rotateX(Math.PI * 0.5);
  transaxleCap.translate(0, 0.235, 2.122);
  entries.push({ geometry: transaxleCap, material: gtTransaxleMat });

  for (const finY of [0.195, 0.235, 0.275] as const) {
    const fin = createBeveledBox(0.42, 0.012, 0.026, 0.002, 1);
    fin.translate(0, finY, 2.116);
    entries.push({ geometry: fin, material: gtSlatSteelMat });
  }

  // (i) Rear License Plate "LM-64" at x = 0, y = 0.325, z = +2.085 (flanked symmetrically by the 2 chrome bumperettes)
  const plateBack = createBeveledBox(0.32, 0.100, 0.012, 0.002, 1);
  plateBack.translate(0, 0.325, 2.085);
  entries.push({ geometry: plateBack, material: gtTrimMat });

  const plateMat = trackMat(
    res,
    new THREE.MeshStandardMaterial({
      map: getShadowPlateTexture(),
      roughness: 0.32,
      metalness: 0.12,
      envMapIntensity: 0.30,
      fog: false,
    })
  );
  const platePlane = new THREE.PlaneGeometry(0.305, 0.090);
  platePlane.translate(0, 0.325, 2.093);
  entries.push({ geometry: platePlane, material: plateMat });

  addOpticalBloomSprites(res, pitchGroup, gtBloom);

  // 4. Low, Raked Le Mans GT40 Greenhouse Glass & Firm Flush A / B / C Pillars (#0b0f17)
  const sCowl = SHADOW_LOFT_SECTIONS[4];
  const sWsTop = SHADOW_LOFT_SECTIONS[5];
  const sRoofRear = SHADOW_LOFT_SECTIONS[7];
  const sBayStart = SHADOW_LOFT_SECTIONS[8];

  entries.push({
    geometry: buildBlackbirdTopGlassQuad(sCowl, sWsTop, 0.0, 0.0, 1.0, 0.0025),
    material: gtPillarBlackMat,
  });
  entries.push({
    geometry: buildBlackbirdTopGlassQuad(sCowl, sWsTop, 0.072, 0.04, 0.96, 0.0055),
    material: gtGlassMat,
  });
  // Windshield Sunstrip: top 16% of glass (t = 0.8128..0.96), #11151d + white "LEMANS 64" + #dc2626 bottom stripe (0.012m)
  entries.push({
    geometry: buildShadowSunstripQuad(sCowl, sWsTop, 0.070, 0.8128, 0.96, 0.0080),
    material: mkShadowDecalMat(getShadowSunstripTexture(), -3),
  });

  // Rear engine-bay glass with flush #0b0f17 perimeter frame
  entries.push({
    geometry: buildBlackbirdTopGlassQuad(sRoofRear, sBayStart, 0.06, 0.02, 0.98, 0.0025),
    material: gtPillarBlackMat,
  });
  entries.push({
    geometry: buildBlackbirdTopGlassQuad(sRoofRear, sBayStart, 0.12, 0.06, 0.94, 0.0055),
    material: gtGlassMat,
  });

  // Loft-conformed side windows hugging the low 0.97m GT40 roof & raked windshield with firm #0b0f17 A/B/C pillars (uniform ±0.003m offset)
  for (const side of [-1, 1] as const) {
    addLoftConformedSideWindowAssembly(entries, {
      sections: SHADOW_LOFT_SECTIONS,
      side,
      zFront: -0.675,
      zGlassFront: -0.54,
      zBPillar0: 0.14,
      zBPillar1: 0.21,
      zGlassRear: 0.41,
      zRear: 0.49,
      lateralOffset: 0.003,
      outerBotM: 0.004,
      outerTopM: 0.0,
      glassBotM: 0.020,
      glassTopM: 0.024,
      gasketMat: gtSideGasketMat,
      glassMat: gtGlassMat,
    });
  }

  // 5. LEMANS 64 (#64) High-Contrast Metallic Silver Le Mans Livery:
  //    - Continuous Twin Graphite Black (#11151d, width 0.16 at x = ±0.11) + Crimson (#dc2626, width 0.025) Center Stripes
  //    - Lower Side Sill Band (#11151d + #dc2626 + white "LEMANS 64", y = 0.22..0.28)
  //    - Crisp White Roundels "64" (#ffffff + #0f172a outline & bold digits) on Doors (z = -0.04) and Hood (z = -1.58)
  const leMansStripeMat = mkShadowDecalMat(getShadowLeMansStripeTexture(), -2);
  const roundelMat = mkShadowDecalMat(getShadowRoundelTexture(), -4);

  entries.push({
    geometry: buildShadowTopConformedQuadGeo([-2.02, -1.86, -1.44, -1.00, -0.68], 0.24, 0.0045),
    material: leMansStripeMat,
  });
  entries.push({
    geometry: buildShadowTopConformedQuadGeo([-0.22, 0.06, 0.34], 0.24, 0.0045),
    material: leMansStripeMat,
  });
  entries.push({
    geometry: buildShadowTopConformedQuadGeo([1.59, 1.74, 2.04], 0.24, 0.0045),
    material: leMansStripeMat,
  });
  const noseFrontStripe = new THREE.PlaneGeometry(0.48, 0.095);
  noseFrontStripe.rotateY(Math.PI);
  noseFrontStripe.translate(0, 0.315, -2.025);
  entries.push({ geometry: noseFrontStripe, material: leMansStripeMat });

  // Front Hood Roundel "64" (radius = 0.20 centered ahead of twin nostrils at z_code = -1.58, flipU = true so "64" reads upright from front)
  entries.push({
    geometry: buildShadowTopConformedQuadGeo([-1.78, -1.58, -1.44, -1.38], 0.20, 0.0075, true, false),
    material: roundelMat,
  });

  // Lower Side Sill Band ("LEMANS 64", y = 0.22..0.28) + Door Roundels "64" (centered at z_prompt = +0.04 -> z_code = -0.04)
  for (const side of [-1, 1] as const) {
    entries.push({
      geometry: buildShadowSideBandGeo(
        side,
        [-0.87, -0.68, -0.22, 0.06, 0.34, 0.88, 0.91],
        0.22,
        0.28,
        0.0065
      ),
      material: mkShadowDecalMat(getShadowSillStripeTexture(side), -2),
    });

    entries.push({
      geometry: buildShadowSideBandGeo(
        side,
        [-0.24, -0.04, 0.10, 0.16],
        0.465 - 0.20,
        0.465 + 0.20,
        0.0085,
        0.44
      ),
      material: roundelMat,
    });
  }

  finalizeBatch(res, pal, entries, pitchGroup, null);

  // 6. Vintage Halibrand 6-Hole Le Mans Deep-Dish Wheels:
  //    Matte Gold (#d4af37, metalness 0.80, roughness 0.28), Chrome Barrel Lip (#f1f5f9), Centered Silver Center Nut & Tires (0.78 / 0.05)
  const wheelFootprints = buildFlushWheelSet(
    res,
    pal,
    {
      frontAxleZ: fAxleZ,
      rearAxleZ: rAxleZ,
      frontHalfTrack,
      rearHalfTrack,
      frontRadius,
      rearRadius,
      frontWidth,
      rearWidth,
      frontCamberDeg: -1.1,
      rearCamberDeg: -1.4,
      caliperColor: 0xdc2626,
      lipColor: 0xf1f5f9,
      lipMetalness: 0.94,
      lipRoughness: 0.14,
      spokeColor: 0xd4af37,
      spokeMetalness: 0.80,
      spokeRoughness: 0.28,
      tireRoughness: 0.78,
      tireMetalness: 0.05,
      knockOffSpinner: true,
      rimRatio: 0.62,
      extraDish: 0.028,
      spokeStyle: 'halibrand',
    },
    wheelsGroup,
    frontSteerPivots,
    wheelSpinPivots
  );

  const minNoseZ = evalShadowEndTaperZ(SHADOW_LOFT_SECTIONS[0], 0);
  const maxTailZ = evalShadowEndTaperZ(SHADOW_LOFT_SECTIONS[11], 0);

  return {
    wheelRadius: frontRadius,
    rearHalfTrack,
    rearAxleZ: rAxleZ,
    wheelFootprints,
    bounds: {
      width: 2.02,
      height: 0.908 + chassisLiftY,
      length: maxTailZ - minNoseZ,
      minZ: minNoseZ,
      maxZ: maxTailZ,
    },
    taillightAnchors: [
      { x: -0.64, y: 0.485 + chassisLiftY, z: 2.125 },
      { x: 0.64, y: 0.485 + chassisLiftY, z: 2.125 },
    ],
    exhaustAnchors: [
      { x: -0.105, y: 0.43 + chassisLiftY, z: 2.20 },
      { x: 0.105, y: 0.43 + chassisLiftY, z: 2.20 },
    ],
    frontLightMat: pal.frontLightMat,
    rearLightMat: pal.rearLightMat,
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
      built = buildF40(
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

  // Procedural Baked Contact Shadow + 4 Tire Patch AO anchored inside wheelsGroup at y = 0.004
  const zCenter = (built.bounds.minZ + built.bounds.maxZ) * 0.5;
  const relWheels = built.wheelFootprints.map((w) => ({
    x: w.x,
    z: w.z - zCenter,
    width: w.width,
    radius: w.radius,
  }));
  const contactShadow = createCarContactShadow(
    relWheels,
    built.bounds.width,
    built.bounds.length
  );
  contactShadow.mesh.position.set(0, 0.004, zCenter);
  wheelsGroup.add(contactShadow.mesh);
  res.geos.push(contactShadow.geometry);
  res.mats.push(contactShadow.material);
  res.texs.push(contactShadow.texture);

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
    contactShadowMesh: contactShadow.mesh,
    contactShadowMat: contactShadow.material,
    ...built,
    dispose,
  };
}

// ==================== LIGHTWEIGHT SCULPTED NPC HULL BUILDER (TRAFFIC & POLICE) ====================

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

function buildNpcLoftedHull(
  stations: readonly HullStation[],
  creaseDeg: number,
  edgeThresholdDeg: number
): { geometry: THREE.BufferGeometry; edgesGeometry: THREE.EdgesGeometry } {
  // 3 material groups: 0 = paint, 1 = glass, 2 = trim (matches renderer3d.ts NPC material array [paint, glass, trim])
  const groupPos: [number[], number[], number[]] = [[], [], []];
  const groupUv: [number[], number[], number[]] = [[], [], []];

  const minZ = stations[0].z;
  const maxZ = stations[stations.length - 1].z;
  const lenZ = Math.max(0.5, maxZ - minZ);

  const ringOf = (s: HullStation): Array<[number, number, number]> => [
    [-s.xBottom, s.yBottom, s.z], // 0: bottom left
    [-s.xWaist, s.yWaist, s.z],   // 1: waist left
    [-s.xBelt, s.yBelt, s.z],     // 2: belt left
    [-s.xRoof, s.yRoof, s.z],     // 3: roof left
    [0, s.yCenter, s.z],          // 4: top center
    [s.xRoof, s.yRoof, s.z],      // 5: roof right
    [s.xBelt, s.yBelt, s.z],      // 6: belt right
    [s.xWaist, s.yWaist, s.z],    // 7: waist right
    [s.xBottom, s.yBottom, s.z],  // 8: bottom right
  ];

  const emitQuad = (
    matIdx: 0 | 1 | 2,
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number]
  ) => {
    const p = groupPos[matIdx];
    const u = groupUv[matIdx];
    const uvOf = (v: [number, number, number]): [number, number] => [
      THREE.MathUtils.clamp((v[0] + 1.1) / 2.2, 0, 1),
      THREE.MathUtils.clamp((v[2] - minZ) / lenZ, 0, 1),
    ];
    const ua = uvOf(a);
    const ub = uvOf(b);
    const uc = uvOf(c);
    const ud = uvOf(d);
    p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    p.push(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]);
    u.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
    u.push(ua[0], ua[1], uc[0], uc[1], ud[0], ud[1]);
  };

  for (let i = 0; i < stations.length - 1; i++) {
    const s0 = stations[i];
    const s1 = stations[i + 1];
    const r0 = ringOf(s0);
    const r1 = ringOf(s1);

    for (let k = 0; k < 8; k++) {
      let matIdx: 0 | 1 | 2 = 0;
      if ((k === 0 || k === 7) && (s0.lowerTrim || s1.lowerTrim)) matIdx = 2;
      if ((k === 2 || k === 5) && (s1.isGlassSide || s1.isGlassFront || s1.isGlassRear)) matIdx = 1;
      if ((k === 3 || k === 4) && (s1.isGlassFront || s1.isGlassRear)) matIdx = 1;
      emitQuad(matIdx, r0[k], r1[k], r1[k + 1], r0[k + 1]);
    }
    // Underbody tray (faces -Y outward)
    emitQuad(2, r0[8], r1[8], r1[0], r0[0]);
  }

  // Front & rear end caps (trim = 2, strictly outward-facing)
  const fR = ringOf(stations[0]);
  const bR = ringOf(stations[stations.length - 1]);
  const fCenter: [number, number, number] = [0, (stations[0].yBottom + stations[0].yCenter) * 0.5, stations[0].z];
  const bCenter: [number, number, number] = [0, (stations[stations.length - 1].yBottom + stations[stations.length - 1].yCenter) * 0.5, stations[stations.length - 1].z];
  for (let k = 0; k < 8; k++) {
    groupPos[2].push(
      fCenter[0], fCenter[1], fCenter[2],
      fR[k][0], fR[k][1], fR[k][2],
      fR[k + 1][0], fR[k + 1][1], fR[k + 1][2]
    );
    groupUv[2].push(0.5, 0.5, 0, 0, 1, 0);

    groupPos[2].push(
      bCenter[0], bCenter[1], bCenter[2],
      bR[k + 1][0], bR[k + 1][1], bR[k + 1][2],
      bR[k][0], bR[k][1], bR[k][2]
    );
    groupUv[2].push(0.5, 0.5, 0, 0, 1, 0);
  }

  // Assemble single multi-group BufferGeometry with creased normals
  const parts: THREE.BufferGeometry[] = [];
  const counts: number[] = [];
  for (let m = 0; m < 3; m++) {
    if (groupPos[m].length < 9) {
      counts.push(0);
      continue;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(groupPos[m], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(groupUv[m], 2));
    const creased = finalizeCreasedGeometry(g, creaseDeg);
    g.dispose();
    parts.push(creased);
    counts.push(creased.getAttribute('position').count);
  }

  const merged = safeMergeGeometries(parts) ?? new THREE.BufferGeometry();
  for (let m = 0; m < parts.length; m++) parts[m].dispose();
  merged.clearGroups();
  let start = 0;
  for (let m = 0; m < 3; m++) {
    if (counts[m] > 0) {
      merged.addGroup(start, counts[m], m);
      start += counts[m];
    }
  }
  const edgesGeometry = new THREE.EdgesGeometry(merged, edgeThresholdDeg);
  return { geometry: merged, edgesGeometry };
}

export function createNpcSculptedHullGeometry(
  kind: NpcHullKind,
  _dummyMaterials: SculptedHullMaterials
): { geometry: THREE.BufferGeometry; edgesGeometry: THREE.EdgesGeometry } {
  const stations =
    kind === 'hatch'
      ? NPC_HATCH_STATIONS
      : kind === 'sedan'
        ? NPC_SEDAN_STATIONS
        : kind === 'nemesis'
          ? NPC_NEMESIS_STATIONS
          : NPC_COUPE_STATIONS;
  return buildNpcLoftedHull(stations, kind === 'nemesis' || kind === 'coupe' ? 36 : 32, 32);
}
