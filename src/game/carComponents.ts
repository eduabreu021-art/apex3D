import * as THREE from 'three';
import type { OpticalDecalId } from './carTextures';
import type { HullSurfaceSampler, StaticMeshEntry } from './carModularBuilder';

// ==================== 1. BEVELED PART GEOMETRY BUILDER (ZERO RAW BOXES) ====================

/**
 * Extrudes any 2D THREE.Shape with smooth beveled edges so every external automotive part
 * catches realistic studio rim highlights instead of looking like a sharp cut block.
 * Centered along Z around 0.
 */
export function createBeveledPart(
  shape: THREE.Shape,
  depth: number,
  bevelSize = 0.008,
  bevelSegments = 2,
  curveSegments = 10
): THREE.BufferGeometry {
  const safeDepth = Math.max(0.004, depth);
  const effBevel = Math.min(Math.max(0.001, bevelSize), safeDepth * 0.38);
  const innerDepth = Math.max(0.001, safeDepth - effBevel * 2);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness: effBevel,
    bevelSize: effBevel,
    bevelSegments: Math.max(1, bevelSegments),
    curveSegments: Math.max(4, curveSegments),
    steps: 1,
  });
  geo.translate(0, 0, -innerDepth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a rounded-rectangle 2D THREE.Shape centered at (0, 0) with exact dimensions w x h.
 */
export function createRoundedRectShape(w: number, h: number, radius?: number): THREE.Shape {
  const hw = Math.max(0.002, w * 0.5);
  const hh = Math.max(0.002, h * 0.5);
  const r = Math.min(radius ?? Math.min(hw, hh) * 0.28, hw * 0.9, hh * 0.9);
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return s;
}

/**
 * Drop-in beveled replacement for raw BoxGeometry on visible automotive hardware.
 * Exact outer dimensions w (X) x h (Y) x d (Z), centered at (0, 0, 0).
 */
export function createBeveledBox(
  w: number,
  h: number,
  d: number,
  bevelSize = 0.006,
  bevelSegments = 2
): THREE.BufferGeometry {
  const effBevel = Math.min(bevelSize, w * 0.24, h * 0.24, d * 0.24);
  const shapeW = Math.max(0.002, w - effBevel * 2);
  const shapeH = Math.max(0.002, h - effBevel * 2);
  const shape = createRoundedRectShape(shapeW, shapeH, Math.min(shapeW, shapeH) * 0.16);
  return createBeveledPart(shape, d, effBevel, bevelSegments, 6);
}

/**
 * Sculpted aerodynamic teardrop/wedge side mirror housing profile (X-Y silhouette, extruded along Z).
 */
export function createTeardropMirrorShape(w: number, h: number, side: -1 | 1): THREE.Shape {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const s = new THREE.Shape();
  if (side === 1) {
    // Inner stalk edge on -X (taller, rounded), tapering aerodynamically toward outer tip +X
    s.moveTo(-hw * 0.85, -hh * 0.72);
    s.quadraticCurveTo(-hw * 1.02, 0, -hw * 0.76, hh * 0.82);
    s.quadraticCurveTo(0, hh * 1.05, hw * 0.86, hh * 0.42);
    s.quadraticCurveTo(hw * 1.04, -hh * 0.06, hw * 0.78, -hh * 0.62);
    s.quadraticCurveTo(0, -hh * 0.94, -hw * 0.85, -hh * 0.72);
  } else {
    // Mirror image for left side (-X outer tip)
    s.moveTo(hw * 0.85, -hh * 0.72);
    s.quadraticCurveTo(hw * 1.02, 0, hw * 0.76, hh * 0.82);
    s.quadraticCurveTo(0, hh * 1.05, -hw * 0.86, hh * 0.42);
    s.quadraticCurveTo(-hw * 1.04, -hh * 0.06, -hw * 0.78, -hh * 0.62);
    s.quadraticCurveTo(0, -hh * 0.94, hw * 0.85, -hh * 0.72);
  }
  return s;
}

/**
 * Cambered aerodynamic airfoil cross-section for rear wings (leading edge -X -> trailing edge +X).
 */
export function createAirfoilShape(chord: number, thicknessScale = 1.0): THREE.Shape {
  const c = Math.max(0.10, chord);
  const t = thicknessScale;
  const s = new THREE.Shape();
  // Smooth cambered motorsport airfoil with rounded leading edge and kicked-up trailing Gurney edge
  s.moveTo(-c * 0.52, -0.008 * t);
  s.bezierCurveTo(-c * 0.54, 0.016 * t, -c * 0.24, 0.026 * t, c * 0.08, 0.020 * t);
  s.bezierCurveTo(c * 0.30, 0.014 * t, c * 0.44, 0.016 * t, c * 0.52, 0.022 * t);
  s.lineTo(c * 0.52, 0.004 * t);
  s.bezierCurveTo(c * 0.32, -0.014 * t, -c * 0.04, -0.020 * t, -c * 0.34, -0.018 * t);
  s.quadraticCurveTo(-c * 0.50, -0.016 * t, -c * 0.52, -0.008 * t);
  return s;
}

/**
 * Stylized swept motorsport wing endplate profile (Z-Y plane, extruded thinly along X).
 */
export function createWingEndplateShape(chord: number, height: number): THREE.Shape {
  const hc = chord * 0.54;
  const hh = height * 0.5;
  const s = new THREE.Shape();
  s.moveTo(-hc, -hh * 0.68);
  s.lineTo(-hc * 0.82, hh * 0.78);
  s.quadraticCurveTo(-hc * 0.32, hh * 1.0, hc * 0.92, hh * 0.96);
  s.lineTo(hc, -hh * 0.48);
  s.lineTo(hc * 0.55, -hh);
  s.lineTo(-hc * 0.72, -hh * 0.92);
  s.closePath();
  return s;
}

/**
 * Sculpted swept GT wing upright pylon (Z-Y plane, extruded along X).
 */
export function createWingPylonShape(depth: number, height: number): THREE.Shape {
  const hd = depth * 0.5;
  const hh = height * 0.5;
  const s = new THREE.Shape();
  s.moveTo(-hd * 1.05, -hh);
  s.lineTo(hd * 0.88, -hh);
  s.quadraticCurveTo(hd * 0.62, 0, hd * 1.05, hh);
  s.lineTo(-hd * 0.62, hh);
  s.quadraticCurveTo(-hd * 0.92, 0, -hd * 1.05, -hh);
  return s;
}

/**
 * Aerodynamic swept rear diffuser vertical strake (Z-Y plane, extruded thinly along X).
 */
export function createDiffuserFinShape(depth: number, height: number): THREE.Shape {
  const hd = depth * 0.5;
  const hh = height * 0.5;
  const s = new THREE.Shape();
  s.moveTo(-hd, -hh);
  s.lineTo(hd * 0.92, -hh * 0.72);
  s.lineTo(hd, hh * 0.82);
  s.lineTo(-hd * 0.75, hh);
  s.closePath();
  return s;
}

/**
 * Curved multi-piston Brembo-style sport brake caliper silhouette (Z-Y plane, extruded along X).
 */
export function createBrakeCaliperGeometry(rimR: number): THREE.BufferGeometry {
  const h = rimR * 0.46;
  const d = rimR * 0.28;
  const hh = h * 0.5;
  const hd = d * 0.5;

  const s = new THREE.Shape();
  s.moveTo(-hd * 0.72, -hh * 0.92);
  s.quadraticCurveTo(hd * 0.95, -hh * 0.68, hd, 0);
  s.quadraticCurveTo(hd * 0.95, hh * 0.68, -hd * 0.72, hh * 0.92);
  s.quadraticCurveTo(-hd * 1.0, hh * 0.42, -hd * 0.58, 0);
  s.quadraticCurveTo(-hd * 1.0, -hh * 0.42, -hd * 0.72, -hh * 0.92);

  // Extrude along Z, then rotate so thickness is along wheel axle X and curved arc faces Y-Z
  const geo = createBeveledPart(s, 0.066, 0.006, 2, 10);
  geo.rotateY(Math.PI * 0.5);
  return geo;
}

// ==================== 2. ROLLED-LIP EXHAUST TIPS (LatheGeometry + BURNT TITANIUM) ====================

export type ExhaustTipStyle = 'chrome' | 'titanium';

const exhaustTipTexCache = new Map<ExhaustTipStyle, THREE.CanvasTexture>();
const exhaustTipMatCache = new Map<ExhaustTipStyle, THREE.MeshStandardMaterial>();

function make2dCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeColorTex(canvas: HTMLCanvasElement, repeat = false): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function finalizeLinearTex(canvas: HTMLCanvasElement, repeat = false): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates and caches procedural brushed-chrome or heat-treated burnt-titanium exhaust textures.
 * Lathe V=0 (canvas bottom) -> inner chassis barrel; V=0.68..0.82 -> rolled tip; V=1 (canvas top) -> inner soot wall.
 */
export function getExhaustTipTexture(style: ExhaustTipStyle): THREE.CanvasTexture {
  const cached = exhaustTipTexCache.get(style);
  if (cached) return cached;

  const w = 128;
  const h = 128;
  const [canvas, ctx] = make2dCanvas(w, h);

  // Canvas y=0 corresponds to v=1 (inner rolled bore), y=h corresponds to v=0 (pipe root inside diffuser)
  const grad = ctx.createLinearGradient(0, h, 0, 0);
  if (style === 'titanium') {
    grad.addColorStop(0.0, '#788494'); // brushed titanium root
    grad.addColorStop(0.42, '#929eae'); // raw brushed steel
    grad.addColorStop(0.54, '#c89b4e'); // heat-straw gold band
    grad.addColorStop(0.64, '#7246a6'); // iridescent violet transition
    grad.addColorStop(0.75, '#2b6de0'); // electric burnt-titanium blue rim
    grad.addColorStop(0.84, '#1b3f82'); // rolled inner lip heat blue
    grad.addColorStop(0.92, '#12161e'); // inner exhaust soot ring
    grad.addColorStop(1.0, '#050507');  // deep carbon bore
  } else {
    grad.addColorStop(0.0, '#808b99');
    grad.addColorStop(0.55, '#aeb8c6'); // brushed stainless chrome barrel
    grad.addColorStop(0.76, '#c2ccd9'); // bright rolled front lip
    grad.addColorStop(0.85, '#46505e'); // rolled inner chamfer shadow
    grad.addColorStop(0.93, '#151922'); // inner exhaust soot ring
    grad.addColorStop(1.0, '#050507');  // deep matte bore
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Fine circumferential brushed metal micro-lines
  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  for (let y = 16; y < h; y += 5) {
    ctx.fillRect(0, y, w, 1.5);
  }
  ctx.fillStyle = 'rgba(6, 9, 14, 0.08)';
  for (let y = 18; y < h; y += 7) {
    ctx.fillRect(0, y, w, 1.2);
  }

  const tex = finalizeColorTex(canvas, false);
  exhaustTipTexCache.set(style, tex);
  return tex;
}

/**
 * Returns a cached high-finish metallic material for rolled exhaust tips ('chrome' or 'titanium').
 */
export function getExhaustTipMaterial(style: ExhaustTipStyle): THREE.MeshStandardMaterial {
  const cached = exhaustTipMatCache.get(style);
  if (cached) return cached;

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: getExhaustTipTexture(style),
    roughness: style === 'titanium' ? 0.22 : 0.20,
    metalness: 0.88,
    envMapIntensity: 0.56,
    fog: false,
  });
  exhaustTipMatCache.set(style, mat);
  return mat;
}

export interface RolledExhaustTipResult {
  outerGeo: THREE.BufferGeometry;
  boreGeo: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
}

/**
 * Builds a thick-walled rolled-lip metallic exhaust pipe using THREE.LatheGeometry (12 radial segments)
 * with a front rounded lip rolling inward into a recessed matte-black #050507 soot bore.
 * Oriented along +Z with the rolled exit lip at z = 0 and the solid barrel extending back to z = -length.
 */
export function createRolledExhaustTip(
  radius: number,
  length: number,
  style: ExhaustTipStyle
): RolledExhaustTipResult {
  const r = Math.max(0.052, radius);
  const len = Math.max(0.22, length);

  // Beefy thick-walled motorsport rolled exhaust lip:
  // Profile traced bottom (-len) -> thick rolled outer apex (r*1.08) -> broad rounded front face -> inner bore (r*0.62)
  // Rotating +90 deg around X maps Lathe +Y directly to world +Z with exact outward normals!
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(r * 0.96, -len),
    new THREE.Vector2(r * 1.03, -0.070),
    new THREE.Vector2(r * 1.08, -0.022),
    new THREE.Vector2(r * 1.07, -0.005),
    new THREE.Vector2(r * 0.98, 0.006),
    new THREE.Vector2(r * 0.80, 0.005),
    new THREE.Vector2(r * 0.68, -0.006),
    new THREE.Vector2(r * 0.62, -0.050),
  ];

  const outerGeo = new THREE.LatheGeometry(pts, 14);
  outerGeo.rotateX(Math.PI * 0.5);
  outerGeo.computeVertexNormals();

  // Solid matte-black #050507 inner bore cap recessed inside the thick rolled lip
  const boreGeo = new THREE.CylinderGeometry(r * 0.635, r * 0.635, 0.060, 14);
  boreGeo.rotateX(Math.PI * 0.5);
  boreGeo.translate(0, 0, -0.056);

  return {
    outerGeo,
    boreGeo,
    material: getExhaustTipMaterial(style),
  };
}

// ==================== 3. CROSS-DRILLED BRAKE ROTOR TEXTURE SET (128x128 CACHED) ====================

export interface BrakeRotorTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

let sharedBrakeRotorTextures: BrakeRotorTextureSet | null = null;

/**
 * Generates and caches a 128x128 radial brushed-steel cross-drilled sport brake rotor texture trio
 * (map + bumpMap + roughnessMap) mapped directly onto the circular rotor disc face.
 */
export function getBrakeRotorTextures(): BrakeRotorTextureSet {
  if (sharedBrakeRotorTextures) return sharedBrakeRotorTextures;

  const s = 128;
  const cx = s * 0.5;
  const cy = s * 0.5;
  const [mCan, mCtx] = make2dCanvas(s, s);
  const [bCan, bCtx] = make2dCanvas(s, s);
  const [rCan, rCtx] = make2dCanvas(s, s);

  // Base brushed steel disc
  mCtx.fillStyle = '#8b96a6';
  mCtx.fillRect(0, 0, s, s);
  bCtx.fillStyle = '#909090';
  bCtx.fillRect(0, 0, s, s);
  rCtx.fillStyle = 'rgb(74,74,74)';
  rCtx.fillRect(0, 0, s, s);

  // Radial concentric brushed-steel wear grooves
  for (let rad = 22; rad <= 61; rad += 2.4) {
    const bright = Math.sin(rad * 1.9) * 14;
    const v = Math.max(105, Math.min(182, Math.round(145 + bright)));
    mCtx.strokeStyle = `rgb(${v},${v + 6},${v + 14})`;
    mCtx.lineWidth = 1.4;
    mCtx.beginPath();
    mCtx.arc(cx, cy, rad, 0, Math.PI * 2);
    mCtx.stroke();

    const bv = Math.max(108, Math.min(170, Math.round(142 + bright * 0.9)));
    bCtx.strokeStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.lineWidth = 1.2;
    bCtx.beginPath();
    bCtx.arc(cx, cy, rad, 0, Math.PI * 2);
    bCtx.stroke();
  }

  // Dark anodized inner rotor hat ring
  mCtx.beginPath();
  mCtx.arc(cx, cy, 25, 0, Math.PI * 2);
  mCtx.fillStyle = '#1f2633';
  mCtx.fill();
  rCtx.beginPath();
  rCtx.arc(cx, cy, 25, 0, Math.PI * 2);
  rCtx.fillStyle = 'rgb(148,148,148)';
  rCtx.fill();

  // Outer chamfered disc edge
  mCtx.strokeStyle = '#475569';
  mCtx.lineWidth = 3;
  mCtx.beginPath();
  mCtx.arc(cx, cy, 62, 0, Math.PI * 2);
  mCtx.stroke();

  // 8 Swept ventilation slots + curved cross-drilled cooling hole arcs
  const groups = 8;
  for (let g = 0; g < groups; g++) {
    const baseAng = (g / groups) * Math.PI * 2;

    // Cross-drilled holes (3 holes curving outward)
    for (let h = 0; h < 3; h++) {
      const hr = 32 + h * 10.5;
      const hang = baseAng + h * 0.14;
      const hx = cx + Math.cos(hang) * hr;
      const hy = cy + Math.sin(hang) * hr;

      mCtx.beginPath();
      mCtx.arc(hx, hy, 2.2, 0, Math.PI * 2);
      mCtx.fillStyle = '#141821';
      mCtx.fill();

      bCtx.beginPath();
      bCtx.arc(hx, hy, 2.5, 0, Math.PI * 2);
      bCtx.fillStyle = '#121212';
      bCtx.fill();

      rCtx.beginPath();
      rCtx.arc(hx, hy, 2.4, 0, Math.PI * 2);
      rCtx.fillStyle = 'rgb(220,220,220)';
      rCtx.fill();
    }

    // Fine swept cooling slot between hole arcs
    const slotA0 = baseAng + 0.34;
    const slotA1 = baseAng + 0.56;
    const x0 = cx + Math.cos(slotA0) * 31;
    const y0 = cy + Math.sin(slotA0) * 31;
    const x1 = cx + Math.cos(slotA1) * 57;
    const y1 = cy + Math.sin(slotA1) * 57;

    mCtx.strokeStyle = '#242c3a';
    mCtx.lineWidth = 1.6;
    mCtx.beginPath();
    mCtx.moveTo(x0, y0);
    mCtx.lineTo(x1, y1);
    mCtx.stroke();

    bCtx.strokeStyle = '#262626';
    bCtx.lineWidth = 1.8;
    bCtx.beginPath();
    bCtx.moveTo(x0, y0);
    bCtx.lineTo(x1, y1);
    bCtx.stroke();
  }

  sharedBrakeRotorTextures = {
    map: finalizeColorTex(mCan, false),
    bumpMap: finalizeLinearTex(bCan, false),
    roughnessMap: finalizeLinearTex(rCan, false),
  };
  return sharedBrakeRotorTextures;
}

// ==================== 4. 5-CHANNEL SYNCHRONIZED PBR OPTICAL & GRILLE TEXTURE SYSTEM ====================

export type OpticalKind = 'headlight' | 'taillight' | 'turn' | 'grille' | 'roundel';

export interface OpticalTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  metalnessMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture | null;
  defaultEmissiveIntensity: number;
}

interface FiveChannelCtx {
  w: number;
  h: number;
  map: CanvasRenderingContext2D;
  bump: CanvasRenderingContext2D;
  metal: CanvasRenderingContext2D;
  rough: CanvasRenderingContext2D;
  emit: CanvasRenderingContext2D | null;
}

const opticalTextureSetCache = new Map<string, OpticalTextureSet>();

function drawRoundRectPath(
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

function buildFiveChannelSet(
  w: number,
  h: number,
  hasEmissive: boolean,
  defaultEmissiveIntensity: number,
  draw: (c: FiveChannelCtx) => void
): OpticalTextureSet {
  const [mCan, mCtx] = make2dCanvas(w, h);
  const [bCan, bCtx] = make2dCanvas(w, h);
  const [meCan, meCtx] = make2dCanvas(w, h);
  const [rCan, rCtx] = make2dCanvas(w, h);
  let eCan: HTMLCanvasElement | null = null;
  let eCtx: CanvasRenderingContext2D | null = null;

  mCtx.clearRect(0, 0, w, h);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, w, h);
  // Default dark housing: metalness 0.08 (~20), roughness 0.78 (~199)
  meCtx.fillStyle = 'rgb(20,20,20)';
  meCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = 'rgb(199,199,199)';
  rCtx.fillRect(0, 0, w, h);

  if (hasEmissive) {
    [eCan, eCtx] = make2dCanvas(w, h);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, w, h);
  }

  draw({ w, h, map: mCtx, bump: bCtx, metal: meCtx, rough: rCtx, emit: eCtx });

  return {
    map: finalizeColorTex(mCan, false),
    bumpMap: finalizeLinearTex(bCan, false),
    metalnessMap: finalizeLinearTex(meCan, false),
    roughnessMap: finalizeLinearTex(rCan, false),
    emissiveMap: eCan ? finalizeColorTex(eCan, false) : null,
    defaultEmissiveIntensity,
  };
}

/**
 * Paints a physical 5-channel architectural seating transition around any optical cluster or grille:
 *  - Soft 5..6px outer AO occlusion halo fading smoothly into surrounding body paint
 *  - Crisp dark recessed seating bezel seam (#05080f) + negative bump groove + matte gap roughness
 * Eliminates the "stuck-on / floating sticker" look across all 6 cars.
 */
function paintBezelInsetAO(
  c: FiveChannelCtx,
  tracePath: (ctx: CanvasRenderingContext2D) => void,
  opts?: { aoWidth?: number; seamWidth?: number }
): void {
  const aoW = opts?.aoWidth ?? 11;
  const seamW = opts?.seamWidth ?? 4.5;
  const { map, bump, rough } = c;

  map.save();
  map.lineJoin = 'round';
  map.lineCap = 'round';
  // Multi-step soft outer inset AO feathering (4..6px outside the bezel)
  tracePath(map);
  map.strokeStyle = 'rgba(4, 7, 14, 0.22)';
  map.lineWidth = aoW + 4;
  map.stroke();

  tracePath(map);
  map.strokeStyle = 'rgba(4, 7, 14, 0.44)';
  map.lineWidth = aoW * 0.72;
  map.stroke();

  // Crisp dark recessed physical mounting gap
  tracePath(map);
  map.strokeStyle = 'rgba(5, 8, 15, 0.94)';
  map.lineWidth = seamW;
  map.stroke();
  map.restore();

  bump.save();
  bump.lineJoin = 'round';
  bump.lineCap = 'round';
  tracePath(bump);
  bump.strokeStyle = '#323232';
  bump.lineWidth = seamW + 2;
  bump.stroke();
  bump.restore();

  rough.save();
  rough.lineJoin = 'round';
  rough.lineCap = 'round';
  tracePath(rough);
  rough.strokeStyle = 'rgb(220,220,220)';
  rough.lineWidth = seamW + 3;
  rough.stroke();
  rough.restore();
}

/**
 * Draws a synchronized 5-channel round headlamp (rubber seal + chrome bezel + deep parabolic dish +
 * fluted vertical glass ribs in bumpMap + ACES-calibrated white-hot emissive core).
 */
function paintRoundOptic5Ch(
  c: FiveChannelCtx,
  cx: number,
  cy: number,
  r: number,
  opts: {
    chromeBezel: boolean;
    bezelW: number;
    warmCore?: string;
    ringTone?: string;
    fluted?: boolean;
    amberLens?: boolean;
    thinGasket?: boolean;
  }
): void {
  const { map, bump, metal, rough, emit } = c;
  const sealR = opts.thinGasket ? r + 2.0 : r + opts.bezelW * 0.48;

  // 1. Dark rubber seating gasket
  map.beginPath();
  map.arc(cx, cy, sealR, 0, Math.PI * 2);
  map.fillStyle = '#070a10';
  map.fill();
  metal.beginPath();
  metal.arc(cx, cy, sealR, 0, Math.PI * 2);
  metal.fillStyle = 'rgb(16,16,16)';
  metal.fill();
  rough.beginPath();
  rough.arc(cx, cy, sealR, 0, Math.PI * 2);
  rough.fillStyle = 'rgb(210,210,210)';
  rough.fill();
  bump.beginPath();
  bump.arc(cx, cy, sealR, 0, Math.PI * 2);
  bump.fillStyle = '#5a5a5a';
  bump.fill();

  // 2. Machined metallic chrome (metalness 1.0, roughness 0.10) or dark bezel ring
  const bezGrad = map.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  if (opts.chromeBezel) {
    bezGrad.addColorStop(0.0, '#e2e8f0');
    bezGrad.addColorStop(0.32, '#8b99ab');
    bezGrad.addColorStop(0.62, '#d8e1ec');
    bezGrad.addColorStop(1.0, '#3e4a5b');
  } else {
    bezGrad.addColorStop(0.0, '#2e3848');
    bezGrad.addColorStop(1.0, '#0b0f17');
  }
  map.beginPath();
  map.arc(cx, cy, r, 0, Math.PI * 2);
  map.fillStyle = bezGrad;
  map.fill();

  metal.beginPath();
  metal.arc(cx, cy, r, 0, Math.PI * 2);
  metal.fillStyle = opts.chromeBezel ? '#ffffff' : 'rgb(38,38,38)';
  metal.fill();

  rough.beginPath();
  rough.arc(cx, cy, r, 0, Math.PI * 2);
  rough.fillStyle = opts.chromeBezel ? 'rgb(26,26,26)' : 'rgb(168,168,168)';
  rough.fill();

  bump.beginPath();
  bump.arc(cx, cy, r, 0, Math.PI * 2);
  bump.fillStyle = '#ebebeb';
  bump.fill();

  // 3. Deep parabolic reflector dish (metalness 1.0, roughness 0.10)
  const rIn = Math.max(4, r - opts.bezelW);
  const dishGrad = map.createRadialGradient(cx, cy - rIn * 0.12, rIn * 0.06, cx, cy, rIn);
  if (opts.amberLens) {
    dishGrad.addColorStop(0.0, '#fff7cf');
    dishGrad.addColorStop(0.45, '#ffae1a');
    dishGrad.addColorStop(0.84, '#cc5500');
    dishGrad.addColorStop(1.0, '#3a1604');
  } else {
    dishGrad.addColorStop(0.0, '#ffffff');
    dishGrad.addColorStop(0.42, opts.warmCore ?? '#fff2cc');
    dishGrad.addColorStop(0.78, '#7a8a9e');
    dishGrad.addColorStop(1.0, '#141c29');
  }
  map.beginPath();
  map.arc(cx, cy, rIn, 0, Math.PI * 2);
  map.fillStyle = dishGrad;
  map.fill();

  metal.beginPath();
  metal.arc(cx, cy, rIn, 0, Math.PI * 2);
  metal.fillStyle = '#ffffff';
  metal.fill();

  rough.beginPath();
  rough.arc(cx, cy, rIn, 0, Math.PI * 2);
  rough.fillStyle = 'rgb(26,26,26)';
  rough.fill();

  // Concave bump dish + crisp classic fluted vertical glass ridges
  const bDish = bump.createRadialGradient(cx, cy, rIn * 0.08, cx, cy, rIn);
  bDish.addColorStop(0.0, '#505050');
  bDish.addColorStop(0.78, '#989898');
  bDish.addColorStop(1.0, '#d2d2d2');
  bump.beginPath();
  bump.arc(cx, cy, rIn, 0, Math.PI * 2);
  bump.fillStyle = bDish;
  bump.fill();

  if (opts.fluted !== false) {
    const step = Math.max(5, rIn * 0.17);
    for (const target of [map, bump]) {
      target.save();
      target.beginPath();
      target.arc(cx, cy, rIn * 0.94, 0, Math.PI * 2);
      target.clip();
      for (let vx = cx - rIn; vx <= cx + rIn; vx += step) {
        if (target === bump) {
          target.strokeStyle = '#dcdcdc';
          target.lineWidth = Math.max(1.6, step * 0.28);
          target.beginPath();
          target.moveTo(vx, cy - rIn);
          target.lineTo(vx, cy + rIn);
          target.stroke();
          target.strokeStyle = '#404040';
          target.lineWidth = Math.max(1.2, step * 0.20);
          target.beginPath();
          target.moveTo(vx + step * 0.45, cy - rIn);
          target.lineTo(vx + step * 0.45, cy + rIn);
          target.stroke();
        } else {
          target.strokeStyle = 'rgba(12, 18, 28, 0.20)';
          target.lineWidth = Math.max(1.2, rIn * 0.032);
          target.beginPath();
          target.moveTo(vx, cy - rIn);
          target.lineTo(vx, cy + rIn);
          target.stroke();
        }
      }
      // Subtle horizontal optical Fresnel band
      if (target === bump) {
        target.strokeStyle = '#c8c8c8';
        target.lineWidth = Math.max(1.5, rIn * 0.04);
        target.beginPath();
        target.moveTo(cx - rIn, cy);
        target.lineTo(cx + rIn, cy);
        target.stroke();
      }
      target.restore();
    }
  }

  // 4. ACESFilmic white-hot emissive core
  if (emit) {
    const eGrad = emit.createRadialGradient(cx, cy, rIn * 0.05, cx, cy, rIn * 0.94);
    if (opts.amberLens) {
      eGrad.addColorStop(0.0, '#fff0b3');
      eGrad.addColorStop(0.50, '#ff9810');
      eGrad.addColorStop(0.84, '#ff7b00');
      eGrad.addColorStop(1.0, '#000000');
    } else {
      eGrad.addColorStop(0.0, '#ffffff');
      eGrad.addColorStop(0.38, opts.warmCore ?? '#fff2cc');
      eGrad.addColorStop(0.76, opts.ringTone ?? '#e6d6a6');
      eGrad.addColorStop(1.0, '#000000');
    }
    emit.beginPath();
    emit.arc(cx, cy, rIn * 0.94, 0, Math.PI * 2);
    emit.fillStyle = eGrad;
    emit.fill();
  }
}

/**
 * Paints a vivid ACES-calibrated taillight cell (hot center #ffaa88 -> saturated red #ff0b1e,
 * or amber #fff0b3 -> #ff7b00, or clear reverse) with Fresnel rib bumpMap + glossy lens roughness.
 */
function paintTailCell5Ch(
  c: FiveChannelCtx,
  x: number,
  y: number,
  w: number,
  h: number,
  kind: 'red' | 'amber' | 'reverse',
  opts?: { radius?: number; ribOrientation?: 'horizontal' | 'vertical' | 'grid' }
): void {
  const { map, bump, metal, rough, emit } = c;
  const rad = opts?.radius ?? 5;

  drawRoundRectPath(map, x, y, w, h, rad);
  if (kind === 'red') {
    const g = map.createRadialGradient(x + w * 0.5, y + h * 0.5, Math.min(w, h) * 0.08, x + w * 0.5, y + h * 0.5, Math.max(w, h) * 0.65);
    g.addColorStop(0.0, '#ff4d3b');
    g.addColorStop(0.45, '#e6101c');
    g.addColorStop(1.0, '#6e050d');
    map.fillStyle = g;
  } else if (kind === 'amber') {
    const g = map.createRadialGradient(x + w * 0.5, y + h * 0.5, Math.min(w, h) * 0.08, x + w * 0.5, y + h * 0.5, Math.max(w, h) * 0.65);
    g.addColorStop(0.0, '#ffd466');
    g.addColorStop(0.5, '#ff7b00');
    g.addColorStop(1.0, '#7c3400');
    map.fillStyle = g;
  } else {
    map.fillStyle = '#d4dde8';
  }
  map.fill();

  // Glossy polycarbonate lens (roughness 0.10, subtle internal reflector metalness 0.45)
  drawRoundRectPath(rough, x, y, w, h, rad);
  rough.fillStyle = 'rgb(26,26,26)';
  rough.fill();

  drawRoundRectPath(metal, x, y, w, h, rad);
  metal.fillStyle = kind === 'reverse' ? 'rgb(185,185,185)' : 'rgb(96,96,96)';
  metal.fill();

  // Raised molded lens bevel + optical Fresnel ribs in bumpMap
  drawRoundRectPath(bump, x, y, w, h, rad);
  bump.fillStyle = '#c4c4c4';
  bump.fill();
  bump.save();
  drawRoundRectPath(bump, x + 2, y + 2, w - 4, h - 4, Math.max(2, rad - 2));
  bump.clip();
  const orient = opts?.ribOrientation ?? 'horizontal';
  if (orient === 'horizontal' || orient === 'grid') {
    for (let ly = y + 6; ly < y + h - 4; ly += 8) {
      bump.fillStyle = '#f2f2f2';
      bump.fillRect(x, ly, w, 2.2);
      bump.fillStyle = '#484848';
      bump.fillRect(x, ly + 3, w, 2.0);
    }
  }
  if (orient === 'vertical' || orient === 'grid') {
    for (let lx = x + 6; lx < x + w - 4; lx += 8) {
      bump.fillStyle = '#f2f2f2';
      bump.fillRect(lx, y, 2.2, h);
      bump.fillStyle = '#484848';
      bump.fillRect(lx + 3, y, 2.0, h);
    }
  }
  bump.restore();

  // ACESFilmic-calibrated white-hot / warm-hot emissive core
  if (emit) {
    drawRoundRectPath(emit, x + 2, y + 2, w - 4, h - 4, Math.max(2, rad - 1));
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const eg = emit.createRadialGradient(cx, cy, Math.min(w, h) * 0.06, cx, cy, Math.max(w, h) * 0.62);
    if (kind === 'red') {
      eg.addColorStop(0.0, '#ffaa88');
      eg.addColorStop(0.32, '#ff1826');
      eg.addColorStop(0.86, '#ff0b1e');
      eg.addColorStop(1.0, '#8a040e');
    } else if (kind === 'amber') {
      eg.addColorStop(0.0, '#fff0b3');
      eg.addColorStop(0.42, '#ff9810');
      eg.addColorStop(0.88, '#ff7b00');
      eg.addColorStop(1.0, '#783400');
    } else {
      eg.addColorStop(0.0, '#ffffff');
      eg.addColorStop(0.75, '#c8d8e8');
      eg.addColorStop(1.0, '#607080');
    }
    emit.fillStyle = eg;
    emit.fill();
  }
}

/**
 * Generates and caches a detailed 5-channel PBR grille / intercooler texture set
 * (honeycomb or horizontal slats + bumpMap depth + dark edge AO + metallic intercooler fins behind).
 */
export function createDetailedGrille(
  style: 'honeycomb' | 'slats',
  hasIntercooler: boolean,
  opts?: {
    accentHex?: string;
    badgeText?: string;
    trapezoid?: boolean;
    width?: number;
    height?: number;
  }
): OpticalTextureSet {
  const w = opts?.width ?? 512;
  const h = opts?.height ?? 128;
  const key = `grille_${style}_${hasIntercooler}_${opts?.accentHex ?? ''}_${opts?.badgeText ?? ''}_${Boolean(opts?.trapezoid)}_${w}x${h}`;
  const cached = opticalTextureSetCache.get(key);
  if (cached) return cached;

  const set = buildFiveChannelSet(w, h, false, 0, (c) => {
    const { map, bump, metal, rough } = c;

    const clipShape = (ctx: CanvasRenderingContext2D) => {
      if (opts?.trapezoid) {
        ctx.beginPath();
        ctx.moveTo(w * 0.09, 10);
        ctx.lineTo(w * 0.91, 10);
        ctx.lineTo(w * 0.97, h - 10);
        ctx.lineTo(w * 0.03, h - 10);
        ctx.closePath();
      } else {
        drawRoundRectPath(ctx, 12, 12, w - 24, h - 24, 16);
      }
    };

    // Architectural recessed seating seam + 5px perimeter inset AO around grille bay
    paintBezelInsetAO(c, clipShape, { aoWidth: 12, seamWidth: 5 });

    // Deep dark intake surround
    clipShape(map);
    map.fillStyle = '#05080f';
    map.fill();
    map.strokeStyle = '#202a3b';
    map.lineWidth = 4;
    map.stroke();

    clipShape(bump);
    bump.fillStyle = '#363636';
    bump.fill();
    bump.strokeStyle = '#c8c8c8';
    bump.lineWidth = 4;
    bump.stroke();

    // Metallic intercooler / radiator fins visible directly behind the mesh
    if (hasIntercooler) {
      const ix = Math.round(w * 0.21);
      const iy = Math.round(h * 0.22);
      const iw = Math.round(w * 0.58);
      const ih = Math.round(h * 0.58);

      map.save();
      clipShape(map);
      map.clip();
      bump.save();
      clipShape(bump);
      bump.clip();
      metal.save();
      clipShape(metal);
      metal.clip();
      rough.save();
      clipShape(rough);
      rough.clip();

      // Brushed aluminum end tanks with bright metallic sheen
      map.fillStyle = '#8596ad';
      map.fillRect(ix - 15, iy, 15, ih);
      map.fillRect(ix + iw, iy, 15, ih);
      metal.fillStyle = 'rgb(240,240,240)';
      metal.fillRect(ix - 15, iy, iw + 30, ih);
      rough.fillStyle = 'rgb(52,52,52)';
      rough.fillRect(ix - 15, iy, iw + 30, ih);

      // Core dark backing + crisp bright horizontal brushed aluminum cooling fins
      map.fillStyle = '#334156';
      map.fillRect(ix, iy, iw, ih);
      for (let fy = iy + 3; fy < iy + ih - 3; fy += 6.5) {
        map.fillStyle = '#b4c3d6';
        map.fillRect(ix + 2, fy, iw - 4, 3.0);
        bump.fillStyle = '#d4d4d4';
        bump.fillRect(ix + 2, fy, iw - 4, 2.6);
      }

      if (opts?.badgeText) {
        map.fillStyle = '#e61919';
        map.font = `900 ${Math.round(ih * 0.48)}px sans-serif`;
        map.textAlign = 'center';
        map.textBaseline = 'middle';
        map.fillText(opts.badgeText, w * 0.5, iy + ih * 0.54);
      }

      map.restore();
      bump.restore();
      metal.restore();
      rough.restore();
    }

    // Foreground honeycomb or horizontal slat mesh with crisp bumpMap relief
    map.save();
    clipShape(map);
    map.clip();
    bump.save();
    clipShape(bump);
    bump.clip();

    if (style === 'honeycomb') {
      const step = 12;
      map.strokeStyle = 'rgba(18, 24, 34, 0.86)';
      map.lineWidth = 2.6;
      bump.strokeStyle = '#e0e0e0';
      bump.lineWidth = 2.6;
      for (let gx = -h; gx < w + h; gx += step) {
        for (const t of [map, bump]) {
          t.beginPath();
          t.moveTo(gx, 0);
          t.lineTo(gx + h * 0.68, h);
          t.stroke();
          t.beginPath();
          t.moveTo(gx + h * 0.68, 0);
          t.lineTo(gx, h);
          t.stroke();
        }
      }
      // Subtle specular edge on honeycomb front face
      map.strokeStyle = 'rgba(120, 138, 162, 0.16)';
      map.lineWidth = 1.0;
      for (let gx = -h; gx < w + h; gx += step) {
        map.beginPath();
        map.moveTo(gx + 1, 0);
        map.lineTo(gx + h * 0.68 + 1, h);
        map.stroke();
      }
    } else {
      for (let sy = 22; sy < h - 18; sy += 14) {
        map.fillStyle = '#151c29';
        map.fillRect(0, sy, w, 5.5);
        map.fillStyle = '#334155';
        map.fillRect(0, sy, w, 1.5);
        bump.fillStyle = '#dcdcdc';
        bump.fillRect(0, sy, w, 5);
      }
    }

    // Dark recessed edge Ambient Occlusion (AO) vignette for real cavity depth
    const topAo = map.createLinearGradient(0, 10, 0, 38);
    topAo.addColorStop(0, 'rgba(3, 5, 10, 0.92)');
    topAo.addColorStop(1, 'rgba(3, 5, 10, 0)');
    map.fillStyle = topAo;
    map.fillRect(0, 0, w, 40);

    const botAo = map.createLinearGradient(0, h - 34, 0, h - 8);
    botAo.addColorStop(0, 'rgba(3, 5, 10, 0)');
    botAo.addColorStop(1, 'rgba(3, 5, 10, 0.90)');
    map.fillStyle = botAo;
    map.fillRect(0, h - 36, w, 36);

    const leftAo = map.createLinearGradient(10, 0, 56, 0);
    leftAo.addColorStop(0, 'rgba(3, 5, 10, 0.85)');
    leftAo.addColorStop(1, 'rgba(3, 5, 10, 0)');
    map.fillStyle = leftAo;
    map.fillRect(0, 0, 60, h);

    const rightAo = map.createLinearGradient(w - 56, 0, w - 10, 0);
    rightAo.addColorStop(0, 'rgba(3, 5, 10, 0)');
    rightAo.addColorStop(1, 'rgba(3, 5, 10, 0.85)');
    map.fillStyle = rightAo;
    map.fillRect(w - 60, 0, 60, h);

    if (opts?.accentHex) {
      map.fillStyle = opts.accentHex;
      map.fillRect(28, h - 20, w - 56, 6);
    }

    map.restore();
    bump.restore();
  });

  opticalTextureSetCache.set(key, set);
  return set;
}

/**
 * Generates and caches a 5-channel synchronized PBR OpticalTextureSet (map, bumpMap, metalnessMap,
 * roughnessMap, emissiveMap) keyed by `(kind, variant)` for all headlights, taillights, turns, and grilles.
 */
export function createOpticalTextureSet(kind: OpticalKind, variant: string): OpticalTextureSet {
  const key = `${kind}:${variant}`;
  const cached = opticalTextureSetCache.get(key);
  if (cached) return cached;

  let set: OpticalTextureSet;

  // ---------- GRILLES ----------
  if (kind === 'grille') {
    if (variant === 'torino_front_intercooler') {
      return createDetailedGrille('honeycomb', true, { badgeText: 'TURBO', width: 512, height: 128 });
    }
    if (variant === 'vulcan_front_grille') {
      return createDetailedGrille('honeycomb', true, { trapezoid: true, width: 512, height: 128 });
    }
    if (variant === 'shadow_front_duct') {
      return createDetailedGrille('honeycomb', true, { trapezoid: true, accentHex: '#e61919', width: 512, height: 128 });
    }
    return createDetailedGrille('slats', false, { width: 256, height: 128 });
  }

  // ---------- ROUNDEL ----------
  if (kind === 'roundel') {
    set = buildFiveChannelSet(256, 256, false, 0, (c) => {
      const { map, rough, metal } = c;
      const cx = 128;
      const cy = 128;
      const r = 112;
      map.beginPath();
      map.arc(cx, cy, r, 0, Math.PI * 2);
      map.fillStyle = '#e8edf5';
      map.fill();
      map.lineWidth = 12;
      map.strokeStyle = '#1d4ed8';
      map.stroke();
      map.fillStyle = '#0f172a';
      map.font = '900 122px sans-serif';
      map.textAlign = 'center';
      map.textBaseline = 'middle';
      map.fillText('53', cx, cy + 5);

      metal.beginPath();
      metal.arc(cx, cy, r, 0, Math.PI * 2);
      metal.fillStyle = 'rgb(24,24,24)';
      metal.fill();
      rough.beginPath();
      rough.arc(cx, cy, r, 0, Math.PI * 2);
      rough.fillStyle = 'rgb(96,96,96)';
      rough.fill();
    });
    opticalTextureSetCache.set(key, set);
    return set;
  }

  // ---------- 1. CHAMPS-53 (PORSCHE 911 / 356 OUTLAW) ----------
  if (variant === 'champs_front_headlight') {
    set = buildFiveChannelSet(256, 256, true, 2.8, (c) => {
      // Clean thin chrome bezel directly on smooth white paint (ZERO dark gray outer AO smudge halo!)
      paintRoundOptic5Ch(c, 128, 128, 108, {
        chromeBezel: true,
        bezelW: 11,
        warmCore: '#fff3cf',
        ringTone: '#ebd490',
        fluted: true,
        thinGasket: true,
      });
    });
  } else if (variant === 'champs_front_turn') {
    set = buildFiveChannelSet(256, 128, true, 2.9, (c) => {
      // Narrow Porsche amber front turn signal embedded flush in bumper with inset AO + thin bezel
      paintBezelInsetAO(c, (t) => drawRoundRectPath(t, 14, 28, 228, 72, 14), { aoWidth: 11, seamWidth: 4.5 });
      drawRoundRectPath(c.map, 14, 28, 228, 72, 14);
      c.map.fillStyle = '#0c111a';
      c.map.fill();
      c.map.strokeStyle = '#9aa8ba';
      c.map.lineWidth = 3.5;
      c.map.stroke();
      drawRoundRectPath(c.metal, 14, 28, 228, 72, 14);
      c.metal.fillStyle = '#ffffff';
      c.metal.fill();
      paintTailCell5Ch(c, 22, 35, 212, 58, 'amber', { radius: 9, ribOrientation: 'vertical' });
    });
  } else if (variant === 'champs_rear_L' || variant === 'champs_rear_R') {
    const isLeft = variant === 'champs_rear_L';
    set = buildFiveChannelSet(256, 128, true, 3.2, (c) => {
      paintBezelInsetAO(c, (t) => drawRoundRectPath(t, 12, 18, 232, 92, 12), { aoWidth: 11, seamWidth: 4.5 });
      drawRoundRectPath(c.map, 12, 18, 232, 92, 12);
      c.map.fillStyle = '#07090e';
      c.map.fill();
      c.map.strokeStyle = '#1f293a';
      c.map.lineWidth = 3.5;
      c.map.stroke();
      drawRoundRectPath(c.bump, 12, 18, 232, 92, 12);
      c.bump.fillStyle = '#606060';
      c.bump.fill();

      const outerX = isLeft ? 20 : 176;
      const mainX = isLeft ? 82 : 20;
      const revX = isLeft ? 194 : 114;

      paintTailCell5Ch(c, outerX, 26, 58, 76, 'amber', { radius: 6, ribOrientation: 'horizontal' });
      paintTailCell5Ch(c, mainX, 26, 154, 76, 'red', { radius: 6, ribOrientation: 'horizontal' });
      paintTailCell5Ch(c, revX, 45, 36, 38, 'reverse', { radius: 4, ribOrientation: 'horizontal' });
    });

  // ---------- 2. TORINO TURBO (GROUP B RALLY) ----------
  } else if (variant === 'torino_front_bar') {
    set = buildFiveChannelSet(512, 128, true, 3.0, (c) => {
      const { map, bump, metal, rough, emit } = c;
      // Continuous edge-to-edge recessed rally mask anchored cleanly to hood shutline + inset AO
      paintBezelInsetAO(c, (t) => drawRoundRectPath(t, 10, 18, 492, 92, 8), { aoWidth: 12, seamWidth: 5 });

      drawRoundRectPath(map, 10, 18, 492, 92, 8);
      map.fillStyle = '#070a12';
      map.fill();
      map.strokeStyle = '#1f2937';
      map.lineWidth = 3;
      map.stroke();

      // Subtle top hood-lip cast shadow inside mask for genuine physical depth
      const topCast = map.createLinearGradient(0, 18, 0, 34);
      topCast.addColorStop(0, 'rgba(3, 5, 10, 0.85)');
      topCast.addColorStop(1, 'rgba(3, 5, 10, 0)');
      map.fillStyle = topCast;
      map.fillRect(12, 18, 488, 16);

      for (let sy = 30; sy <= 98; sy += 11) {
        map.fillStyle = '#161f2e';
        map.fillRect(16, sy, 480, 4);
        bump.fillStyle = '#c8c8c8';
        bump.fillRect(16, sy, 480, 4);
      }

      // 2 Rectangular fluted corner headlights seamlessly seated at outer mask edges
      const drawCorner = (x0: number, isLeft: boolean) => {
        drawRoundRectPath(map, x0, 26, 86, 76, 5);
        map.fillStyle = '#111827';
        map.fill();
        map.strokeStyle = '#9aa8ba';
        map.lineWidth = 3;
        map.stroke();
        drawRoundRectPath(metal, x0, 26, 86, 76, 5);
        metal.fillStyle = '#ffffff';
        metal.fill();
        drawRoundRectPath(rough, x0, 26, 86, 76, 5);
        rough.fillStyle = 'rgb(26,26,26)';
        rough.fill();

        const mainX = isLeft ? x0 + 23 : x0 + 6;
        const ambX = isLeft ? x0 + 5 : x0 + 66;
        const refl = map.createLinearGradient(mainX, 30, mainX, 98);
        refl.addColorStop(0, '#ffffff');
        refl.addColorStop(0.55, '#fff4d6');
        refl.addColorStop(1, '#8c99ad');
        drawRoundRectPath(map, mainX, 31, 57, 66, 4);
        map.fillStyle = refl;
        map.fill();

        // Vertical fluted glass ribs in bumpMap
        for (let vx = mainX + 5; vx < mainX + 54; vx += 8) {
          bump.fillStyle = '#eaeaea';
          bump.fillRect(vx, 32, 2.2, 64);
          bump.fillStyle = '#484848';
          bump.fillRect(vx + 3, 32, 2.0, 64);
        }

        if (emit) {
          const eg = emit.createRadialGradient(mainX + 28, 64, 4, mainX + 28, 64, 34);
          eg.addColorStop(0, '#ffffff');
          eg.addColorStop(0.55, '#fff2cc');
          eg.addColorStop(1, '#c8b070');
          drawRoundRectPath(emit, mainX + 2, 33, 53, 62, 3);
          emit.fillStyle = eg;
          emit.fill();
        }
        paintTailCell5Ch(c, ambX, 31, 15, 66, 'amber', { radius: 3, ribOrientation: 'vertical' });
      };
      drawCorner(16, true);
      drawCorner(512 - 102, false);

      // 4 Iconic Group B Round Fluted Rally Spotlights integrated inside the same continuous front mask
      const rallyPods = [
        { x: 148, amber: true },
        { x: 220, amber: false },
        { x: 292, amber: false },
        { x: 364, amber: true },
      ];
      for (const pod of rallyPods) {
        paintRoundOptic5Ch(c, pod.x, 64, 30, {
          chromeBezel: true,
          bezelW: 5,
          warmCore: '#fff2cc',
          ringTone: '#ffe599',
          fluted: true,
          amberLens: pod.amber,
        });
      }
    });
  } else if (variant === 'torino_rear_L' || variant === 'torino_rear_R') {
    const isLeft = variant === 'torino_rear_L';
    set = buildFiveChannelSet(256, 128, true, 3.2, (c) => {
      paintBezelInsetAO(c, (t) => drawRoundRectPath(t, 12, 14, 232, 100, 8), { aoWidth: 11, seamWidth: 4.5 });
      drawRoundRectPath(c.map, 12, 14, 232, 100, 8);
      c.map.fillStyle = '#090d14';
      c.map.fill();
      c.map.strokeStyle = '#1f2937';
      c.map.lineWidth = 3.5;
      c.map.stroke();

      const ambX = isLeft ? 20 : 176;
      const redX = isLeft ? 84 : 20;
      const revX = isLeft ? 186 : 24;

      paintTailCell5Ch(c, ambX, 22, 58, 40, 'amber', { radius: 4, ribOrientation: 'grid' });
      paintTailCell5Ch(c, redX, 22, 152, 40, 'red', { radius: 4, ribOrientation: 'grid' });
      paintTailCell5Ch(c, 20, 68, 216, 38, 'red', { radius: 4, ribOrientation: 'horizontal' });
      paintTailCell5Ch(c, revX, 72, 44, 30, 'reverse', { radius: 3, ribOrientation: 'grid' });
    });

  // ---------- 3. BLACKBIRD V8 (OUTLAW MUSCLE) ----------
  } else if (variant === 'blackbird_front_bar') {
    set = buildFiveChannelSet(512, 128, true, 3.0, (c) => {
      const { map, bump, metal, rough } = c;
      // Full-width recessed dark muscle bay with 5px perimeter inset AO & crisp seating bezel
      paintBezelInsetAO(c, (t) => drawRoundRectPath(t, 10, 18, 492, 92, 8), { aoWidth: 12, seamWidth: 5 });

      drawRoundRectPath(map, 10, 18, 492, 92, 8);
      map.fillStyle = '#05070c';
      map.fill();
      map.strokeStyle = '#5c6b80';
      map.lineWidth = 3.5;
      map.stroke();

      // Recessed upper hood overhang shadow inside bay
      const bayShadow = map.createLinearGradient(0, 18, 0, 36);
      bayShadow.addColorStop(0, 'rgba(2, 4, 8, 0.90)');
      bayShadow.addColorStop(1, 'rgba(2, 4, 8, 0)');
      map.fillStyle = bayShadow;
      map.fillRect(12, 18, 488, 18);

      // Subtle brushed radiator core visible inside the central bay
      map.fillStyle = '#1b2230';
      map.fillRect(160, 28, 192, 72);
      metal.fillStyle = 'rgb(160,160,160)';
      metal.fillRect(160, 28, 192, 72);
      rough.fillStyle = 'rgb(88,88,88)';
      rough.fillRect(160, 28, 192, 72);

      // Horizontal matte-charcoal slats STRICTLY inside center bay (ZERO bars crossing headlamps!)
      for (let sy = 30; sy <= 96; sy += 11) {
        map.fillStyle = '#0e131e';
        map.fillRect(158, sy, 196, 4.5);
        bump.fillStyle = '#d8d8d8';
        bump.fillRect(158, sy, 196, 4.5);
      }

      // Vivid crimson V8 center grille emblem
      drawRoundRectPath(map, 240, 52, 32, 24, 3);
      map.fillStyle = '#e61919';
      map.fill();
      map.fillStyle = '#ffffff';
      map.font = '900 14px sans-serif';
      map.textAlign = 'center';
      map.textBaseline = 'middle';
      map.fillText('V8', 256, 65);

      // 4 Classic Quad Round Headlamps seated level inside outer bay pockets
      for (const hx of [54, 122, 390, 458]) {
        paintRoundOptic5Ch(c, hx, 64, 29, {
          chromeBezel: true,
          bezelW: 5.5,
          warmCore: '#fff2cc',
          ringTone: '#e8d49c',
          fluted: true,
        });
      }
    });
  } else if (variant === 'blackbird_rear_bar') {
    set = buildFiveChannelSet(512, 128, true, 3.2, (c) => {
      const { map, bump } = c;
      paintBezelInsetAO(c, (t) => drawRoundRectPath(t, 10, 18, 492, 92, 7), { aoWidth: 12, seamWidth: 5 });
      drawRoundRectPath(map, 10, 18, 492, 92, 7);
      map.fillStyle = '#06080d';
      map.fill();
      map.strokeStyle = '#2a3342';
      map.lineWidth = 3.5;
      map.stroke();
      drawRoundRectPath(bump, 10, 18, 492, 92, 7);
      bump.fillStyle = '#585858';
      bump.fill();

      // 6 Bold High-Intensity Segmented Crimson Muscle Taillight Bars (3 per side)
      const xs = [26, 84, 142, 322, 380, 438];
      for (const bx of xs) {
        paintTailCell5Ch(c, bx, 28, 48, 72, 'red', { radius: 4, ribOrientation: 'vertical' });
      }

      // Dark center V8 medallion
      drawRoundRectPath(map, 230, 52, 52, 24, 4);
      map.fillStyle = '#111622';
      map.fill();
      map.strokeStyle = '#3b475c';
      map.lineWidth = 2;
      map.stroke();
      map.fillStyle = '#e61919';
      map.font = '900 13px sans-serif';
      map.textAlign = 'center';
      map.textBaseline = 'middle';
      map.fillText('V8', 256, 65);
    });

  // ---------- 4. CHRONO-85 (80s BRUSHED STAINLESS WEDGE) ----------
  } else if (variant === 'chrono_front_bar') {
    set = buildFiveChannelSet(512, 128, true, 3.0, (c) => {
      const { map, bump, metal, rough, emit } = c;
      // Full-width recessed 80s light bay with 5px inset AO & crisp hood-line bezel lip
      paintBezelInsetAO(c, (t) => drawRoundRectPath(t, 10, 14, 492, 88, 6), { aoWidth: 12, seamWidth: 5 });

      drawRoundRectPath(map, 10, 14, 492, 88, 6);
      map.fillStyle = '#080c14';
      map.fill();
      map.strokeStyle = '#2c384a';
      map.lineWidth = 3;
      map.stroke();

      // Recessed upper overhang shadow for genuine cavity depth
      const topShade = map.createLinearGradient(0, 14, 0, 30);
      topShade.addColorStop(0, 'rgba(3, 5, 10, 0.88)');
      topShade.addColorStop(1, 'rgba(3, 5, 10, 0)');
      map.fillStyle = topShade;
      map.fillRect(12, 14, 488, 16);

      // Center 80s horizontal brushed grille slats (strictly between inner headlights)
      for (let sy = 26; sy <= 88; sy += 12) {
        map.fillStyle = '#1d2736';
        map.fillRect(178, sy, 156, 4.5);
        bump.fillStyle = '#d4d4d4';
        bump.fillRect(178, sy, 156, 4.5);
      }

      // 4 Crisp 80s Rectangular Sealed-Beam Headlights seated flush inside bay
      const rectXs = [18, 98, 340, 420];
      for (const rx of rectXs) {
        drawRoundRectPath(map, rx, 24, 74, 68, 4);
        map.fillStyle = '#9aa8ba';
        map.fill();
        drawRoundRectPath(metal, rx, 24, 74, 68, 4);
        metal.fillStyle = '#ffffff';
        metal.fill();
        drawRoundRectPath(rough, rx, 24, 74, 68, 4);
        rough.fillStyle = 'rgb(26,26,26)';
        rough.fill();

        const grad = map.createLinearGradient(rx, 28, rx, 88);
        grad.addColorStop(0.0, '#ffffff');
        grad.addColorStop(0.5, '#d8f0ff');
        grad.addColorStop(1.0, '#8db2cc');
        drawRoundRectPath(map, rx + 4, 28, 66, 60, 3);
        map.fillStyle = grad;
        map.fill();

        // Horizontal 80s fluted glass ribs in bumpMap
        drawRoundRectPath(bump, rx + 4, 28, 66, 60, 3);
        bump.fillStyle = '#888888';
        bump.fill();
        for (let hy = 33; hy < 86; hy += 7) {
          bump.fillStyle = '#f0f0f0';
          bump.fillRect(rx + 5, hy, 64, 2.2);
          bump.fillStyle = '#424242';
          bump.fillRect(rx + 5, hy + 3, 64, 2.0);
          map.fillStyle = 'rgba(15, 23, 42, 0.14)';
          map.fillRect(rx + 5, hy + 2.5, 64, 1.2);
        }

        if (emit) {
          const eg = emit.createRadialGradient(rx + 37, 58, 4, rx + 37, 58, 36);
          eg.addColorStop(0.0, '#ffffff');
          eg.addColorStop(0.55, '#d8f0ff');
          eg.addColorStop(1.0, '#8cc8ee');
          drawRoundRectPath(emit, rx + 5, 29, 64, 58, 3);
          emit.fillStyle = eg;
          emit.fill();
        }
      }

      // Crisp cyan 80s cyber pinstripe beneath light bay
      map.fillStyle = '#22d3ee';
      map.fillRect(14, 108, 484, 7);
      if (emit) {
        emit.fillStyle = '#22e4ff';
        emit.fillRect(16, 109, 480, 5);
      }
    });
  } else if (variant === 'chrono_rear_bar') {
    set = buildFiveChannelSet(512, 128, true, 3.2, (c) => {
      const { map, bump } = c;
      paintBezelInsetAO(c, (t) => drawRoundRectPath(t, 10, 16, 492, 94, 6), { aoWidth: 12, seamWidth: 5 });
      drawRoundRectPath(map, 10, 16, 492, 94, 6);
      map.fillStyle = '#070a12';
      map.fill();
      map.strokeStyle = '#2e3a4e';
      map.lineWidth = 3.5;
      map.stroke();
      drawRoundRectPath(bump, 10, 16, 492, 94, 6);
      bump.fillStyle = '#525252';
      bump.fill();

      const drawGrid = (startX: number, isLeft: boolean) => {
        const cellW = 42;
        const gap = 5;
        for (let col = 0; col < 4; col++) {
          const cx = startX + col * (cellW + gap);
          const isOuter = isLeft ? col === 0 : col === 3;
          const isInner = isLeft ? col === 3 : col === 0;
          paintTailCell5Ch(c, cx, 24, cellW, 35, isOuter ? 'amber' : 'red', {
            radius: 3,
            ribOrientation: 'grid',
          });
          paintTailCell5Ch(c, cx, 65, cellW, 35, isInner ? 'reverse' : 'red', {
            radius: 3,
            ribOrientation: 'grid',
          });
        }
      };
      drawGrid(18, true);
      drawGrid(512 - 18 - (4 * 42 + 3 * 5), false);

      map.fillStyle = '#8b99ad';
      map.font = '900 15px sans-serif';
      map.textAlign = 'center';
      map.textBaseline = 'middle';
      map.fillText('CHRONO', 256, 63);
    });

  // ---------- 5. VULCAN V6 (SLEEK NARROW SWEPT-BACK JDM CORNER HEADLIGHTS — ZERO ROUND "oo" DOTS!) ----------
  } else if (variant === 'vulcan_front_L' || variant === 'vulcan_front_R') {
    const isViewerLeft = variant === 'vulcan_front_L';
    set = buildFiveChannelSet(256, 128, true, 3.0, (c) => {
      const drawSwept = (
        ctx: CanvasRenderingContext2D,
        fn: (t: CanvasRenderingContext2D) => void
      ) => {
        ctx.save();
        if (!isViewerLeft) {
          ctx.translate(256, 0);
          ctx.scale(-1, 1);
        }
        fn(ctx);
        ctx.restore();
      };

      // Narrow, horizontal, swept-back JDM headlamp silhouette hugging the top nose curve (ZERO double dots/pods!)
      const traceSleekHousing = (t: CanvasRenderingContext2D) => {
        t.beginPath();
        t.moveTo(12, 46);
        t.quadraticCurveTo(96, 30, 198, 46);
        t.lineTo(244, 66);
        t.lineTo(234, 84);
        t.quadraticCurveTo(128, 90, 20, 78);
        t.closePath();
      };

      // Crisp narrow dark JDM bezel framing the swept-back LED blade cleanly on Vulcan's blue nose
      drawSwept(c.map, (t) => {
        t.lineJoin = 'round';
        traceSleekHousing(t);
        t.strokeStyle = 'rgba(3, 6, 12, 0.88)';
        t.lineWidth = 6.5;
        t.stroke();

        // Deep smoked metallic JDM reflector interior
        traceSleekHousing(t);
        const hGrad = t.createLinearGradient(0, 32, 0, 88);
        hGrad.addColorStop(0.0, '#03060c');
        hGrad.addColorStop(0.50, '#0a1222');
        hGrad.addColorStop(1.0, '#131f33');
        t.fillStyle = hGrad;
        t.fill();
        t.strokeStyle = '#334766';
        t.lineWidth = 2.2;
        t.stroke();

        // Subtle smoked upper glass reflection streak
        t.beginPath();
        t.moveTo(34, 48);
        t.quadraticCurveTo(118, 39, 194, 52);
        t.strokeStyle = 'rgba(186, 214, 245, 0.22)';
        t.lineWidth = 2.4;
        t.stroke();
      });

      drawSwept(c.bump, (t) => {
        traceSleekHousing(t);
        t.strokeStyle = '#383838';
        t.lineWidth = 4.5;
        t.stroke();
        t.fillStyle = '#5c5c5c';
        t.fill();
      });

      drawSwept(c.rough, (t) => {
        traceSleekHousing(t);
        t.strokeStyle = 'rgb(190,190,190)';
        t.lineWidth = 5;
        t.stroke();
        t.fillStyle = 'rgb(22,22,22)';
        t.fill();
      });

      // Single razor-sharp horizontal white LED DRL line sweeping cleanly across the smoked housing (ZERO twin dots/pods!)
      const drawDrl = (t: CanvasRenderingContext2D, isEmit: boolean) => {
        t.lineCap = 'round';
        t.lineJoin = 'round';
        t.beginPath();
        t.moveTo(26, 61);
        t.quadraticCurveTo(126, 72, 232, 70);
        t.strokeStyle = isEmit ? '#e4f6ff' : '#f4fbff';
        t.lineWidth = isEmit ? 10.5 : 9.0;
        t.stroke();
        if (isEmit) {
          t.strokeStyle = '#ffffff';
          t.lineWidth = 5.0;
          t.stroke();
        }
      };
      drawSwept(c.map, (t) => drawDrl(t, false));
      drawSwept(c.bump, (t) => {
        t.lineCap = 'round';
        t.lineJoin = 'round';
        t.strokeStyle = '#ffffff';
        t.lineWidth = 9;
        t.beginPath();
        t.moveTo(26, 50);
        t.lineTo(32, 79);
        t.quadraticCurveTo(134, 86, 228, 76);
        t.stroke();
      });
      if (c.emit) drawSwept(c.emit, (t) => drawDrl(t, true));
    });
  } else if (variant === 'vulcan_rear_L' || variant === 'vulcan_rear_R') {
    const isViewerLeft = variant === 'vulcan_rear_L';
    set = buildFiveChannelSet(256, 128, true, 3.2, (c) => {
      const drawTail = (ctx: CanvasRenderingContext2D, fn: (t: CanvasRenderingContext2D) => void) => {
        ctx.save();
        if (!isViewerLeft) {
          ctx.translate(256, 0);
          ctx.scale(-1, 1);
        }
        fn(ctx);
        ctx.restore();
      };
      const traceHousing = (t: CanvasRenderingContext2D) => {
        t.beginPath();
        t.moveTo(14, 22);
        t.lineTo(240, 32);
        t.lineTo(232, 98);
        t.lineTo(22, 106);
        t.closePath();
      };

      drawTail(c.map, (t) => {
        t.lineJoin = 'round';
        traceHousing(t);
        t.strokeStyle = 'rgba(4, 7, 14, 0.25)';
        t.lineWidth = 14;
        t.stroke();
        t.strokeStyle = 'rgba(4, 7, 14, 0.50)';
        t.lineWidth = 8;
        t.stroke();
        t.fillStyle = '#070a12';
        t.fill();
        t.strokeStyle = '#1f2937';
        t.lineWidth = 3.5;
        t.stroke();
      });
      drawTail(c.rough, (t) => {
        traceHousing(t);
        t.strokeStyle = 'rgb(220,220,220)';
        t.lineWidth = 7;
        t.stroke();
        t.fillStyle = 'rgb(26,26,26)';
        t.fill();
      });
      drawTail(c.bump, (t) => {
        traceHousing(t);
        t.strokeStyle = '#323232';
        t.lineWidth = 6;
        t.stroke();
        t.fillStyle = '#606060';
        t.fill();
      });

      const strokeBlades = (t: CanvasRenderingContext2D, color: string, widthMul: number) => {
        t.strokeStyle = color;
        t.lineCap = 'round';
        t.lineJoin = 'round';
        t.lineWidth = 15 * widthMul;
        t.beginPath();
        t.moveTo(30, 42);
        t.lineTo(224, 48);
        t.stroke();

        t.lineWidth = 13 * widthMul;
        t.beginPath();
        t.moveTo(30, 42);
        t.lineTo(35, 84);
        t.lineTo(192, 84);
        t.stroke();
      };

      drawTail(c.map, (t) => {
        strokeBlades(t, '#e6101c', 1.0);
        strokeBlades(t, '#ff6854', 0.42);
        t.fillStyle = '#d4dde8';
        t.fillRect(198, 72, 28, 18);
      });
      drawTail(c.bump, (t) => strokeBlades(t, '#f2f2f2', 1.0));
      if (c.emit) {
        drawTail(c.emit, (t) => {
          strokeBlades(t, '#ff0b1e', 1.08);
          strokeBlades(t, '#ffaa88', 0.42);
          t.fillStyle = '#d8e6f4';
          t.fillRect(200, 74, 24, 14);
        });
      }
    });

  // ---------- 6. SHADOW-2000 (OBSIDIAN HYPERCAR — CONTINUOUS ANGULAR CORNER CAVITIES + TAPERED LED BLADES) ----------
  } else if (variant === 'shadow_front_L' || variant === 'shadow_front_R') {
    const isViewerLeft = variant === 'shadow_front_L';
    set = buildFiveChannelSet(256, 128, true, 3.0, (c) => {
      const drawClaw = (ctx: CanvasRenderingContext2D, fn: (t: CanvasRenderingContext2D) => void) => {
        ctx.save();
        if (!isViewerLeft) {
          ctx.translate(256, 0);
          ctx.scale(-1, 1);
        }
        fn(ctx);
        ctx.restore();
      };

      // Continuous angular recessed corner cavity connecting seamlessly to hood & fender crease
      const traceCavity = (t: CanvasRenderingContext2D) => {
        t.beginPath();
        t.moveTo(14, 30);
        t.lineTo(138, 36);
        t.lineTo(242, 68);
        t.lineTo(228, 102);
        t.lineTo(38, 104);
        t.lineTo(16, 86);
        t.closePath();
      };

      drawClaw(c.map, (t) => {
        t.lineJoin = 'round';
        // 5px inset AO + dark recessed cavity lip
        traceCavity(t);
        t.strokeStyle = 'rgba(2, 4, 9, 0.34)';
        t.lineWidth = 14;
        t.stroke();
        t.strokeStyle = 'rgba(2, 4, 9, 0.72)';
        t.lineWidth = 7;
        t.stroke();

        // Deep dark recessed optical cavity
        traceCavity(t);
        const cavGrad = t.createLinearGradient(0, 28, 0, 104);
        cavGrad.addColorStop(0.0, '#03050a');
        cavGrad.addColorStop(0.65, '#090e18');
        cavGrad.addColorStop(1.0, '#121928');
        t.fillStyle = cavGrad;
        t.fill();

        // Subtle satin-graphite recessed upper bevel edge catching rim light
        t.strokeStyle = '#283447';
        t.lineWidth = 2.4;
        t.stroke();

        // Tapered primary razor-sharp white LED blade seated inside the angular cavity
        t.fillStyle = '#f2fbff';
        t.beginPath();
        t.moveTo(24, 86);
        t.lineTo(20, 38);
        t.lineTo(134, 45);
        t.lineTo(232, 74);
        t.lineTo(224, 80);
        t.lineTo(126, 58);
        t.lineTo(36, 54);
        t.lineTo(36, 88);
        t.closePath();
        t.fill();

        // Tapered lower crimson motorsport LED blade
        t.fillStyle = '#e61919';
        t.beginPath();
        t.moveTo(46, 84);
        t.lineTo(214, 90);
        t.lineTo(208, 97);
        t.lineTo(44, 94);
        t.closePath();
        t.fill();
      });

      drawClaw(c.bump, (t) => {
        traceCavity(t);
        t.strokeStyle = '#2a2a2a';
        t.lineWidth = 6;
        t.stroke();
        t.fillStyle = '#505050';
        t.fill();

        t.fillStyle = '#f4f4f4';
        t.beginPath();
        t.moveTo(24, 86);
        t.lineTo(20, 38);
        t.lineTo(134, 45);
        t.lineTo(232, 74);
        t.lineTo(224, 80);
        t.lineTo(126, 58);
        t.lineTo(36, 54);
        t.lineTo(36, 88);
        t.closePath();
        t.fill();
      });

      drawClaw(c.rough, (t) => {
        traceCavity(t);
        t.strokeStyle = 'rgb(220,220,220)';
        t.lineWidth = 7;
        t.stroke();
        t.fillStyle = 'rgb(22,22,22)';
        t.fill();
      });

      if (c.emit) {
        drawClaw(c.emit, (t) => {
          // Tapered white-hot primary LED blade
          t.fillStyle = '#d8f0ff';
          t.beginPath();
          t.moveTo(23, 87);
          t.lineTo(19, 37);
          t.lineTo(135, 44);
          t.lineTo(233, 74);
          t.lineTo(223, 81);
          t.lineTo(125, 59);
          t.lineTo(37, 55);
          t.lineTo(37, 89);
          t.closePath();
          t.fill();

          t.fillStyle = '#ffffff';
          t.beginPath();
          t.moveTo(26, 84);
          t.lineTo(23, 41);
          t.lineTo(132, 47);
          t.lineTo(224, 75);
          t.lineTo(218, 78);
          t.lineTo(126, 56);
          t.lineTo(33, 52);
          t.lineTo(33, 85);
          t.closePath();
          t.fill();

          // Saturated red secondary blade (#ff0b1e -> #ffaa88 hot core)
          t.fillStyle = '#ff0b1e';
          t.beginPath();
          t.moveTo(45, 83);
          t.lineTo(215, 89);
          t.lineTo(208, 98);
          t.lineTo(43, 95);
          t.closePath();
          t.fill();

          t.fillStyle = '#ffaa88';
          t.beginPath();
          t.moveTo(50, 86);
          t.lineTo(206, 92);
          t.lineTo(203, 95);
          t.lineTo(49, 92);
          t.closePath();
          t.fill();
        });
      }
    });
  } else {
    // shadow_rear_bar: Continuous twin high-intensity red LED blade spanning full width
    set = buildFiveChannelSet(512, 128, true, 3.2, (c) => {
      const { map, bump, rough, emit } = c;
      paintBezelInsetAO(c, (t) => drawRoundRectPath(t, 10, 22, 492, 84, 8), { aoWidth: 12, seamWidth: 5 });

      drawRoundRectPath(map, 10, 22, 492, 84, 8);
      map.fillStyle = '#05070c';
      map.fill();
      map.strokeStyle = '#1f2937';
      map.lineWidth = 3.5;
      map.stroke();

      drawRoundRectPath(rough, 10, 22, 492, 84, 8);
      rough.fillStyle = 'rgb(26,26,26)';
      rough.fill();

      const strokeShadowBar = (t: CanvasRenderingContext2D, color: string, widthMul: number) => {
        t.strokeStyle = color;
        t.lineCap = 'round';
        t.lineJoin = 'round';
        t.lineWidth = 11 * widthMul;
        t.beginPath();
        t.moveTo(18, 46);
        t.lineTo(494, 46);
        t.stroke();

        t.lineWidth = 9 * widthMul;
        t.beginPath();
        t.moveTo(18, 46);
        t.lineTo(24, 82);
        t.lineTo(198, 82);
        t.stroke();

        t.beginPath();
        t.moveTo(494, 46);
        t.lineTo(488, 82);
        t.lineTo(314, 82);
        t.stroke();

        t.lineWidth = 6 * widthMul;
        t.beginPath();
        t.moveTo(206, 82);
        t.lineTo(306, 82);
        t.stroke();
      };

      strokeShadowBar(map, '#e6101c', 1.0);
      strokeShadowBar(map, '#ff6854', 0.42);
      strokeShadowBar(bump, '#f2f2f2', 1.0);

      if (emit) {
        strokeShadowBar(emit, '#ff0b1e', 1.12);
        strokeShadowBar(emit, '#ffaa88', 0.42);
      }
    });
  }

  opticalTextureSetCache.set(key, set);
  return set;
}

/**
 * Convenience mapper routing every existing OpticalDecalId directly to its cached 5-channel PBR OpticalTextureSet.
 */
export function getOpticalTextureSetForDecalId(id: OpticalDecalId): OpticalTextureSet {
  if (id === 'champs_door_53') {
    return createOpticalTextureSet('roundel', id);
  }
  if (
    id === 'torino_front_intercooler' ||
    id === 'vulcan_front_grille' ||
    id === 'shadow_front_duct' ||
    id === 'champs_front_intake'
  ) {
    return createOpticalTextureSet('grille', id);
  }
  if (id === 'champs_front_turn') {
    return createOpticalTextureSet('turn', id);
  }
  if (
    id === 'torino_rear_L' ||
    id === 'torino_rear_R' ||
    id === 'champs_rear_L' ||
    id === 'champs_rear_R' ||
    id === 'vulcan_rear_L' ||
    id === 'vulcan_rear_R' ||
    id === 'blackbird_rear_bar' ||
    id === 'chrono_rear_bar' ||
    id === 'shadow_rear_bar'
  ) {
    return createOpticalTextureSet('taillight', id);
  }
  return createOpticalTextureSet('headlight', id);
}

// ==================== 5. MICRO-DETAILS (FUEL FILLER CAP & BEVELED LICENSE PLATE FRAME) ====================

export interface CarMicroDetailsSpec {
  sampler: HullSurfaceSampler;
  fuelCapSide: -1 | 1;
  fuelCapZ: number;
  fuelCapY: number;
  plateY: number;
  plateW?: number;
  plateH?: number;
  metalMat: THREE.Material;
  frameMat: THREE.Material;
  recessMat: THREE.Material;
  entries: StaticMeshEntry[];
}

/**
 * Adds discreet high-craft exterior micro-hardware cleanly flush to the body surface (ZERO rebarba):
 *  - Clean thin beveled rear license plate perimeter frame hugging the rear fascia
 *  (Circular fuel filler cap intentionally omitted so rear quarter panels remain 100% clean.)
 */
export function buildCarMicroDetails(spec: CarMicroDetailsSpec): void {
  const { sampler, entries } = spec;

  // Thin beveled rear license plate perimeter frame (4 slender beveled rails framing the rear plate)
  const pw = spec.plateW ?? 0.36;
  const ph = spec.plateH ?? 0.135;
  const railT = 0.013;
  const rs = sampler.sampleRearSurface(0, spec.plateY);
  const pz = rs.z + 0.005;

  const topRail = createBeveledBox(pw + railT * 1.4, railT, 0.016, 0.003, 1);
  topRail.translate(0, spec.plateY + ph * 0.5, pz);
  entries.push({ geometry: topRail, material: spec.frameMat });

  const botRail = createBeveledBox(pw + railT * 1.4, railT, 0.016, 0.003, 1);
  botRail.translate(0, spec.plateY - ph * 0.5, pz);
  entries.push({ geometry: botRail, material: spec.frameMat });

  for (const side of [-1, 1] as const) {
    const sideRail = createBeveledBox(railT, ph, 0.016, 0.003, 1);
    sideRail.translate(side * (pw * 0.5 + railT * 0.2), spec.plateY, pz);
    entries.push({ geometry: sideRail, material: spec.frameMat });
  }
}

// ==================== 6. MUSCLE TIRE WHITE SIDEWALL LETTERING TEXTURE & ARCH RE-EXPORTS ====================

let cachedMuscleSidewallTex: THREE.CanvasTexture | null = null;

/**
 * Generates and caches a crisp transparent 512x512 motorsport white-lettered tire sidewall ring texture
 * (subtle off-white radial typography + classic twin sidewall accent arcs for Blackbird V8).
 */
export function getMuscleTireSidewallTexture(): THREE.CanvasTexture {
  if (cachedMuscleSidewallTex) return cachedMuscleSidewallTex;

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const cx = size * 0.5;
    const cy = size * 0.5;
    const textR = size * 0.415;

    // Subtle crisp thin motorsport white sidewall arcs flanking the raised lettering
    ctx.strokeStyle = 'rgba(220, 228, 240, 0.78)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    for (const [a0, a1] of [
      [-0.36, 0.36],
      [Math.PI - 0.36, Math.PI + 0.36],
    ] as Array<[number, number]>) {
      ctx.beginPath();
      ctx.arc(cx, cy, textR, a0, a1);
      ctx.stroke();
    }

    // Crisp curved motorsport radial lettering at top and bottom of sidewall
    const drawCurvedText = (label: string, centerAngle: number, flipBottom: boolean) => {
      ctx.save();
      ctx.fillStyle = 'rgba(232, 238, 248, 0.88)';
      ctx.font = '900 26px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const step = 0.095;
      const startAngle = centerAngle - ((label.length - 1) * step) * 0.5;
      for (let i = 0; i < label.length; i++) {
        const ch = label[i];
        const a = flipBottom
          ? centerAngle + ((label.length - 1) * step) * 0.5 - i * step
          : startAngle + i * step;
        ctx.save();
        ctx.translate(cx + Math.cos(a) * textR, cy + Math.sin(a) * textR);
        ctx.rotate(a + (flipBottom ? -Math.PI * 0.5 : Math.PI * 0.5));
        ctx.fillText(ch, 0, 0);
        ctx.restore();
      }
      ctx.restore();
    };

    drawCurvedText('RADIAL  GT', -Math.PI * 0.5, false);
    drawCurvedText('BLACKBIRD', Math.PI * 0.5, true);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedMuscleSidewallTex = tex;
  return tex;
}

export {
  createSculptedWheelArch,
  type SculptedWheelArchResult,
  type SculptedWheelArchSpec,
  type SculptedWheelArchStyle,
} from './carModularBuilder';

