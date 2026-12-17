import * as THREE from 'three';
import { PlayableVehicleId } from './playableCars';

export interface CarTextureSet {
  front: THREE.CanvasTexture;
  frontEmissive: THREE.CanvasTexture;
  frontRoughness: THREE.CanvasTexture;
  frontNormal: THREE.CanvasTexture;
  rear: THREE.CanvasTexture;
  rearEmissive: THREE.CanvasTexture;
  rearRoughness: THREE.CanvasTexture;
  rearNormal: THREE.CanvasTexture;
  side: THREE.CanvasTexture;
  sideNormal: THREE.CanvasTexture;
  sideBump: THREE.CanvasTexture;
  sideRoughness: THREE.CanvasTexture;
  top: THREE.CanvasTexture;
  topNormal: THREE.CanvasTexture;
  topBump: THREE.CanvasTexture;
  topRoughness: THREE.CanvasTexture;
  glass: THREE.CanvasTexture;
  glassAlpha: THREE.CanvasTexture;
  wheelFace: THREE.CanvasTexture;
  tireTread: THREE.CanvasTexture;
}

export interface CarbonTexturePair {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

interface CarPaletteSpec {
  baseHex: string;
  lightHex: string;
  midDarkHex: string;
  deepHex: string;
  rockerHex: string;
  accentHex: string;
  bodyRoughnessByte: number;
  paintRoughnessByte: number;
  windBaseU: number;
  plateText: string;
  plateBg: string;
  plateFg: string;
  plateBorder: string;
  frontAxleU: number;
  rearAxleU: number;
  caliperHex: string;
}

const CAR_SPECS: Record<PlayableVehicleId, CarPaletteSpec> = {
  torino: {
    baseHex: '#f5b800',
    lightHex: '#ffd026',
    midDarkHex: '#d49b00',
    deepHex: '#946800',
    rockerHex: '#10141c',
    accentHex: '#e61919',
    bodyRoughnessByte: 68,
    paintRoughnessByte: 97,
    windBaseU: 0.317,
    plateText: 'TRN-86',
    plateBg: '#f5b800',
    plateFg: '#0f172a',
    plateBorder: '#1e293b',
    frontAxleU: 0.195,
    rearAxleU: 0.795,
    caliperHex: '#e61919',
  },
  vulcan: {
    baseHex: '#1155dd',
    lightHex: '#2569ef',
    midDarkHex: '#0c3ea8',
    deepHex: '#072466',
    rockerHex: '#0e131c',
    accentHex: '#00e5ff',
    bodyRoughnessByte: 62,
    paintRoughnessByte: 97,
    windBaseU: 0.317,
    plateText: 'VLC-06',
    plateBg: '#dce4ef',
    plateFg: '#0f2942',
    plateBorder: '#1e3a8a',
    frontAxleU: 0.196,
    rearAxleU: 0.796,
    caliperHex: '#f59e0b',
  },
  blackbird: {
    baseHex: '#0d1017',
    lightHex: '#181e2b',
    midDarkHex: '#090c12',
    deepHex: '#05070b',
    rockerHex: '#06080d',
    accentHex: '#e61919',
    bodyRoughnessByte: 82,
    paintRoughnessByte: 112,
    windBaseU: 0.372,
    plateText: 'BLK-V8',
    plateBg: '#12151e',
    plateFg: '#fbbf24',
    plateBorder: '#ca8a04',
    frontAxleU: 0.195,
    rearAxleU: 0.798,
    caliperHex: '#e61919',
  },
  champs: {
    baseHex: '#d8dde6',
    lightHex: '#e4e8f0',
    midDarkHex: '#c2c9d4',
    deepHex: '#9aa4b4',
    rockerHex: '#141923',
    accentHex: '#1d4ed8',
    bodyRoughnessByte: 66,
    paintRoughnessByte: 97,
    windBaseU: 0.299,
    plateText: 'CHP-53',
    plateBg: '#d8dde6',
    plateFg: '#0f172a',
    plateBorder: '#1d4ed8',
    frontAxleU: 0.198,
    rearAxleU: 0.795,
    caliperHex: '#e61919',
  },
  chrono: {
    baseHex: '#7f8c9b',
    lightHex: '#94a1b0',
    midDarkHex: '#667382',
    deepHex: '#465260',
    rockerHex: '#11161f',
    accentHex: '#00e5ff',
    bodyRoughnessByte: 80,
    paintRoughnessByte: 87,
    windBaseU: 0.284,
    plateText: 'CHR-85',
    plateBg: '#b8c4d2',
    plateFg: '#0c4a6e',
    plateBorder: '#0284c7',
    frontAxleU: 0.200,
    rearAxleU: 0.802,
    caliperHex: '#06b6d4',
  },
  shadow: {
    baseHex: '#1c222e',
    lightHex: '#283142',
    midDarkHex: '#151a24',
    deepHex: '#0d1119',
    rockerHex: '#0a0d14',
    accentHex: '#e61919',
    bodyRoughnessByte: 107,
    paintRoughnessByte: 107,
    windBaseU: 0.280,
    plateText: 'SHD-2K',
    plateBg: '#10131b',
    plateFg: '#f8fafc',
    plateBorder: '#e61919',
    frontAxleU: 0.200,
    rearAxleU: 0.806,
    caliperHex: '#e61919',
  },
};

const textureCache = new Map<PlayableVehicleId, CarTextureSet>();
const roundelDecalCache = new Map<string, THREE.CanvasTexture>();
let sharedGlassTexture: THREE.CanvasTexture | null = null;
let sharedGlassAlphaTexture: THREE.CanvasTexture | null = null;
let sharedTireTreadTexture: THREE.CanvasTexture | null = null;
let sharedCarbonMap: THREE.CanvasTexture | null = null;
let sharedCarbonRoughness: THREE.CanvasTexture | null = null;

// ==================== CANVAS & SOBEL 3x3 NORMAL MAP HELPERS ====================

const ROUGH_LENS_GLASS = 'rgb(15,15,15)';
const ROUGH_MATTE_GRILLE = 'rgb(225,225,225)';

const H_BASE = 'rgb(128,128,128)';
const H_SHUTLINE = 'rgb(42,42,42)';
const H_RECESS = 'rgb(64,64,64)';
const H_RAISED = 'rgb(186,186,186)';
const H_PEAK = 'rgb(228,228,228)';

function grayByte(v: number): string {
  const c = Math.max(0, Math.min(255, Math.round(v)));
  return `rgb(${c},${c},${c})`;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeCanvasTexture(canvas: HTMLCanvasElement, repeat = false): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.flipY = true;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function finalizeLinearCanvasTexture(canvas: HTMLCanvasElement, repeat = false): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.flipY = true;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Converts a grayscale height canvas into a tangent-space normalMap CanvasTexture (THREE.NoColorSpace)
 * using a 3x3 Sobel gradient operator.
 */
function heightCanvasToNormalTexture(
  heightCanvas: HTMLCanvasElement,
  strength = 2.6
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext('2d')!;
  const src = hCtx.getImageData(0, 0, w, h).data;

  const [nCanvas, nCtx] = makeCanvas(w, h);
  const dstImg = nCtx.createImageData(w, h);
  const dst = dstImg.data;

  const sample = (x: number, y: number): number => {
    const cx = x < 0 ? 0 : x >= w ? w - 1 : x;
    const cy = y < 0 ? 0 : y >= h ? h - 1 : y;
    return src[(cy * w + cx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dX * strength;
      let ny = dY * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * w + x) * 4;
      dst[idx] = Math.max(0, Math.min(255, Math.round((nx * 0.5 + 0.5) * 255)));
      dst[idx + 1] = Math.max(0, Math.min(255, Math.round((ny * 0.5 + 0.5) * 255)));
      dst[idx + 2] = Math.max(0, Math.min(255, Math.round((nz * 0.5 + 0.5) * 255)));
      dst[idx + 3] = 255;
    }
  }

  nCtx.putImageData(dstImg, 0, 0);
  return finalizeLinearCanvasTexture(nCanvas, false);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function drawBrushedSteelGrain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  horizontal = true
): void {
  ctx.save();
  for (let i = 0; i < (horizontal ? h : w); i += 2) {
    const shade = ((i * 29) % 19) / 19;
    ctx.fillStyle = shade > 0.5 ? 'rgba(255,255,255,0.072)' : 'rgba(12,18,28,0.072)';
    if (horizontal) ctx.fillRect(0, i, w, 1);
    else ctx.fillRect(i, 0, 1, h);
  }
  ctx.restore();
}

function drawCarbonWeave(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  alpha = 0.28
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const step = 6;
  for (let py = y; py < y + h; py += step) {
    for (let px = x; px < x + w; px += step) {
      const diag = (((px - x) / step + (py - y) / step) | 0) % 2 === 0;
      ctx.fillStyle = diag
        ? `rgba(215, 228, 245, ${alpha * 0.34})`
        : `rgba(4, 6, 10, ${alpha * 0.72})`;
      ctx.fillRect(px, py, step * 0.52, step * 0.52);
    }
  }
  ctx.restore();
}

function drawLicensePlate(
  ctx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D | null,
  cx: number,
  cy: number,
  spec: CarPaletteSpec,
  pw = 112,
  ph = 42
): void {
  const x = cx - pw * 0.5;
  const y = cy - ph * 0.5;
  drawRoundedRect(ctx, x - 3, y - 3, pw + 6, ph + 6, 5);
  ctx.fillStyle = '#090c12';
  ctx.fill();

  drawRoundedRect(ctx, x, y, pw, ph, 4);
  ctx.fillStyle = spec.plateBg;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = spec.plateBorder;
  ctx.stroke();

  ctx.fillStyle = spec.plateFg;
  ctx.font = '900 22px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(spec.plateText, cx, cy + 1);

  if (rCtx) {
    drawRoundedRect(rCtx, x, y, pw, ph, 4);
    rCtx.fillStyle = 'rgb(75,75,75)';
    rCtx.fill();
  }
}

// ==================== 1. FRONT FASCIA TEXTURE BUNDLE (512x256) ====================

function buildFrontTextureBundle(carId: PlayableVehicleId): {
  front: THREE.CanvasTexture;
  frontEmissive: THREE.CanvasTexture;
  frontRoughness: THREE.CanvasTexture;
  frontNormal: THREE.CanvasTexture;
} {
  const spec = CAR_SPECS[carId];
  const w = 512;
  const h = 256;
  const [canvas, ctx] = makeCanvas(w, h);
  const [eCanvas, eCtx] = makeCanvas(w, h);
  const [rCanvas, rCtx] = makeCanvas(w, h);
  const [hCanvas, hCtx] = makeCanvas(w, h);

  // Base automotive body paint gradient across front nose
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0.0, spec.lightHex);
  bg.addColorStop(0.32, spec.baseHex);
  bg.addColorStop(0.74, spec.midDarkHex);
  bg.addColorStop(1.0, spec.rockerHex);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  rCtx.fillStyle = grayByte(spec.bodyRoughnessByte);
  rCtx.fillRect(0, 0, w, h);

  hCtx.fillStyle = H_BASE;
  hCtx.fillRect(0, 0, w, h);

  if (carId === 'chrono') {
    drawBrushedSteelGrain(ctx, w, h, true);
  }

  // Subtle hood-to-bumper upper shutline (extra soft on pearl-white Champs nose)
  ctx.strokeStyle = carId === 'champs' ? 'rgba(15, 23, 42, 0.20)' : 'rgba(7, 10, 16, 0.34)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(28, 30);
  ctx.lineTo(w - 28, 30);
  ctx.stroke();

  hCtx.strokeStyle = 'rgb(104,104,104)';
  hCtx.lineWidth = 2;
  hCtx.beginPath();
  hCtx.moveTo(28, 30);
  hCtx.lineTo(w - 28, 30);
  hCtx.stroke();

  // Model-specific clean front fascia base paint (optics & grilles projected razor-sharp via DecalGeometry!)
  if (carId === 'torino') {
    // Centered dark lower rally air intake + subtle metallic aluminum intercooler core (ends empty yellow chin!)
    drawRoundedRect(ctx, 92, 152, w - 184, 72, 9);
    ctx.fillStyle = '#070a10';
    ctx.fill();
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Subtle metallic intercooler core rows recessed inside the dark lower intake
    drawRoundedRect(ctx, 114, 164, w - 228, 48, 5);
    ctx.fillStyle = '#334155';
    ctx.fill();
    ctx.fillStyle = '#7b8a9e';
    for (let fy = 169; fy <= 204; fy += 7) {
      ctx.fillRect(120, fy, w - 240, 3);
    }
    ctx.fillStyle = 'rgba(7, 10, 16, 0.38)';
    for (let fx = 138; fx < w - 138; fx += 24) {
      ctx.fillRect(fx, 164, 2, 48);
    }

    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fillRect(92, 152, w - 184, 72);
    rCtx.fillStyle = 'rgb(92,92,92)';
    rCtx.fillRect(114, 164, w - 228, 48);
    hCtx.fillStyle = H_RECESS;
    hCtx.fillRect(92, 152, w - 184, 72);

    // Lower matte chin lip
    ctx.fillStyle = '#0d1118';
    ctx.fillRect(28, 228, w - 56, 28);
  } else if (carId === 'vulcan') {
    // Clean continuous cobalt JDM nose + subtle cyan chin pinstripe (swept headlights & trapezoidal intercooler via DecalGeometry)
    ctx.fillStyle = '#00e5ff';
    ctx.fillRect(54, 232, w - 108, 4);
  } else if (carId === 'blackbird') {
    // Twin crimson center stripes carried onto nose tip + clean dark full-width grille pocket (zero white strokes crossing lamps!)
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(w * 0.5 - 46, 0, 34, 54);
    ctx.fillRect(w * 0.5 + 12, 0, 34, 54);

    drawRoundedRect(ctx, 22, 54, w - 44, 84, 5);
    ctx.fillStyle = '#07090e';
    ctx.fill();

    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fillRect(22, 54, w - 44, 84);
    hCtx.fillStyle = H_RECESS;
    hCtx.fillRect(22, 54, w - 44, 84);

    // Subtle crimson chin spoiler accent
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(54, 228, w - 108, 4);
  } else if (carId === 'champs') {
    // Continuous cobalt & crimson twin racing stripes down the sloped Porsche center hood + discreet low intake
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(w * 0.5 - 38, 0, 28, h);
    ctx.fillRect(w * 0.5 + 10, 0, 28, h);
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(w * 0.5 - 45, 0, 5, h);
    ctx.fillRect(w * 0.5 + 40, 0, 5, h);

    // Discreet recessed lower cooling intake under smooth Porsche bumper
    drawRoundedRect(ctx, 146, 178, w - 292, 40, 10);
    ctx.fillStyle = '#090c12';
    ctx.fill();
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fillRect(146, 178, w - 292, 40);
    hCtx.fillStyle = H_RECESS;
    hCtx.fillRect(146, 178, w - 292, 40);
  } else if (carId === 'chrono') {
    // Iconic 80s brushed-steel front fascia + full-width dark recessed light bay + cyan accent
    drawRoundedRect(ctx, 24, 62, w - 48, 72, 4);
    ctx.fillStyle = '#0b0f17';
    ctx.fill();
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fillRect(24, 62, w - 48, 72);
    hCtx.fillStyle = H_RECESS;
    hCtx.fillRect(24, 62, w - 48, 72);

    // Crisp cyan cyber pinstripe
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(24, 146, w - 48, 5);
    eCtx.fillStyle = '#22d3ee';
    eCtx.fillRect(28, 147, w - 56, 3);
  } else {
    // SHADOW-2000: Clean obsidian prototype nose with low carbon splitter strip & vivid crimson #e61919 line (zero dark blocks wrapping onto fenders)
    drawCarbonWeave(ctx, 20, 198, w - 40, 58, 0.30);
    ctx.fillStyle = '#e61919';
    ctx.fillRect(36, 228, w - 72, 5);
  }

  // Subtle lower bumper AO grounding gradient (lighter & lower on pearl-white Champs so no dark gray smudge wraps the nose)
  const botH = carId === 'champs' ? 24 : 44;
  const botShadow = ctx.createLinearGradient(0, h - botH, 0, h);
  botShadow.addColorStop(0, 'rgba(0,0,0,0)');
  botShadow.addColorStop(1, carId === 'champs' ? 'rgba(12,18,28,0.34)' : 'rgba(4,6,10,0.82)');
  ctx.fillStyle = botShadow;
  ctx.fillRect(0, h - botH, w, botH);

  return {
    front: finalizeCanvasTexture(canvas, false),
    frontEmissive: finalizeCanvasTexture(eCanvas, false),
    frontRoughness: finalizeLinearCanvasTexture(rCanvas, false),
    frontNormal: heightCanvasToNormalTexture(hCanvas, 2.4),
  };
}

// ==================== 2. REAR FASCIA TEXTURE BUNDLE (512x256) ====================

function buildRearTextureBundle(carId: PlayableVehicleId): {
  rear: THREE.CanvasTexture;
  rearEmissive: THREE.CanvasTexture;
  rearRoughness: THREE.CanvasTexture;
  rearNormal: THREE.CanvasTexture;
} {
  const spec = CAR_SPECS[carId];
  const w = 512;
  const h = 256;
  const [canvas, ctx] = makeCanvas(w, h);
  const [eCanvas, eCtx] = makeCanvas(w, h);
  const [rCanvas, rCtx] = makeCanvas(w, h);
  const [hCanvas, hCtx] = makeCanvas(w, h);

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0.0, spec.lightHex);
  bg.addColorStop(0.32, spec.baseHex);
  bg.addColorStop(0.72, spec.midDarkHex);
  bg.addColorStop(1.0, spec.rockerHex);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  rCtx.fillStyle = grayByte(spec.bodyRoughnessByte);
  rCtx.fillRect(0, 0, w, h);

  hCtx.fillStyle = H_BASE;
  hCtx.fillRect(0, 0, w, h);

  if (carId === 'chrono') {
    drawBrushedSteelGrain(ctx, w, h, true);
  }

  // Trunk / hatch panel shutline
  ctx.strokeStyle = 'rgba(7, 10, 16, 0.58)';
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 22, w - 96, 128);
  hCtx.strokeStyle = H_SHUTLINE;
  hCtx.lineWidth = 3;
  hCtx.strokeRect(48, 22, w - 96, 128);

  if (carId === 'torino') {
    // Dark full-width Group B rear garnish pocket + plate
    drawRoundedRect(ctx, 26, 60, w - 52, 76, 5);
    ctx.fillStyle = '#0b0e14';
    ctx.fill();
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fillRect(26, 60, w - 52, 76);
    hCtx.fillStyle = H_RECESS;
    hCtx.fillRect(26, 60, w - 52, 76);
    drawLicensePlate(ctx, rCtx, w * 0.5, 98, spec);
  } else if (carId === 'vulcan') {
    // Clean sculpted JDM rear with crisp "VULCAN V6" center badge, "VLC-06" plate & carbon diffuser
    drawRoundedRect(ctx, 24, 64, w - 48, 66, 6);
    ctx.fillStyle = '#0b1326';
    ctx.fill();
    hCtx.fillStyle = H_RECESS;
    hCtx.fillRect(24, 64, w - 48, 66);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '900 15px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('VULCAN V6', w * 0.5, 97);

    drawLicensePlate(ctx, rCtx, w * 0.5, 168, spec);

    drawCarbonWeave(ctx, 24, 200, w - 48, 56, 0.34);
  } else if (carId === 'blackbird') {
    // Deep matte-black muscle rear taillight panel + subtle dark-steel border + plate
    drawRoundedRect(ctx, 24, 58, w - 48, 76, 5);
    ctx.fillStyle = '#06080d';
    ctx.fill();
    ctx.strokeStyle = '#2a3342';
    ctx.lineWidth = 3;
    ctx.stroke();
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fillRect(24, 58, w - 48, 76);
    hCtx.fillStyle = H_RECESS;
    hCtx.fillRect(24, 58, w - 48, 76);
    drawLicensePlate(ctx, rCtx, w * 0.5, 192, spec);
  } else if (carId === 'champs') {
    // Continuous cobalt & crimson twin racing stripes + air-cooled engine vents + plate
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(w * 0.5 - 38, 0, 28, h);
    ctx.fillRect(w * 0.5 + 10, 0, 28, h);
    ctx.fillStyle = '#e61919';
    ctx.fillRect(w * 0.5 - 45, 0, 5, h);
    ctx.fillRect(w * 0.5 + 40, 0, 5, h);

    // Classic horizontal rear engine deck cooling louvers
    ctx.fillStyle = '#090c12';
    hCtx.fillStyle = H_RECESS;
    for (let sy = 24; sy <= 60; sy += 9) {
      drawRoundedRect(ctx, w * 0.5 - 78, sy, 156, 5, 2);
      ctx.fill();
      hCtx.fillRect(w * 0.5 - 78, sy, 156, 5);
    }
    // Solid recessed license plate pocket + opaque CHP-53 plate painted strictly ABOVE/OVER the twin racing stripes
    drawRoundedRect(ctx, w * 0.5 - 64, 148 - 27, 128, 54, 6);
    ctx.fillStyle = '#070a10';
    ctx.fill();
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fillRect(w * 0.5 - 64, 148 - 27, 128, 54);
    hCtx.fillStyle = H_RECESS;
    hCtx.fillRect(w * 0.5 - 64, 148 - 27, 128, 54);
    drawLicensePlate(ctx, rCtx, w * 0.5, 148, spec, 114, 42);
  } else if (carId === 'chrono') {
    // Clean brushed-stainless rear fascia with cyan accent & plate (retro matrix taillight grid projected via DecalGeometry)
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(24, 144, w - 48, 4);
    drawLicensePlate(ctx, rCtx, w * 0.5, 186, spec);
  } else {
    // SHADOW-2000: Recessed obsidian rear optical pocket + carbon diffuser + crimson accent + plate
    drawRoundedRect(ctx, 22, 58, w - 44, 74, 6);
    ctx.fillStyle = '#06080d';
    ctx.fill();
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fillRect(22, 58, w - 44, 74);
    hCtx.fillStyle = H_RECESS;
    hCtx.fillRect(22, 58, w - 44, 74);

    drawLicensePlate(ctx, rCtx, w * 0.5, 114, spec, 96, 34);
    drawCarbonWeave(ctx, 20, 166, w - 40, 90, 0.34);
    ctx.fillStyle = '#e61919';
    ctx.fillRect(24, 166, w - 48, 4);
  }

  const botShadow = ctx.createLinearGradient(0, h - 48, 0, h);
  botShadow.addColorStop(0, 'rgba(0,0,0,0)');
  botShadow.addColorStop(1, 'rgba(4,6,10,0.88)');
  ctx.fillStyle = botShadow;
  ctx.fillRect(0, h - 48, w, 48);

  return {
    rear: finalizeCanvasTexture(canvas, false),
    rearEmissive: finalizeCanvasTexture(eCanvas, false),
    rearRoughness: finalizeLinearCanvasTexture(rCanvas, false),
    rearNormal: heightCanvasToNormalTexture(hCanvas, 2.6),
  };
}

// ==================== 3. UNIFIED 1:1 ASPECT SIDE TEXTURE (1024x256) + SYNCHRONIZED BUMP & ROUGHNESS ====================

function buildSideTextureAndNormal(carId: PlayableVehicleId): {
  side: THREE.CanvasTexture;
  sideNormal: THREE.CanvasTexture;
  sideBump: THREE.CanvasTexture;
  sideRoughness: THREE.CanvasTexture;
} {
  const spec = CAR_SPECS[carId];
  const w = 1024;
  const h = 256;
  const [canvas, ctx] = makeCanvas(w, h);
  const [hCanvas, hCtx] = makeCanvas(w, h);
  const [bCanvas, bCtx] = makeCanvas(w, h);
  const [rCanvas, rCtx] = makeCanvas(w, h);

  // Unified 1:1 aspect vertical mapping: painted lower body lives cleanly in y ∈ [68, 244]
  const grad = ctx.createLinearGradient(0, 68, 0, 246);
  grad.addColorStop(0.0, spec.baseHex);
  grad.addColorStop(0.22, spec.lightHex);
  grad.addColorStop(0.42, spec.baseHex);
  grad.addColorStop(0.54, spec.midDarkHex);
  grad.addColorStop(0.80, spec.deepHex);
  grad.addColorStop(0.92, spec.rockerHex);
  grad.addColorStop(1.0, '#070a10');

  ctx.fillStyle = spec.baseHex;
  ctx.fillRect(0, 0, w, 72);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 68, w, 188);

  hCtx.fillStyle = H_BASE;
  hCtx.fillRect(0, 0, w, h);

  bCtx.fillStyle = H_BASE;
  bCtx.fillRect(0, 0, w, h);

  // Calibrated base roughness matching the exact frozen paint roughness per car; matte rocker skirt below y = 230
  rCtx.fillStyle = grayByte(spec.paintRoughnessByte);
  rCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = 'rgb(218,218,218)';
  rCtx.fillRect(0, 232, w, 24);

  // Subtle sculpted character line linking front fender to rear fender (diffuse + bumpMap synchronized, zero comic ink)
  const charLineY0 = carId === 'shadow' ? 124 : carId === 'chrono' ? 132 : 128;
  const charLineY1 = carId === 'shadow' ? 114 : carId === 'chrono' ? 124 : 120;

  ctx.save();
  const charGrad = ctx.createLinearGradient(0, charLineY0 - 10, 0, charLineY0 + 18);
  charGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  charGrad.addColorStop(0.32, 'rgba(255, 255, 255, 0.065)');
  charGrad.addColorStop(0.54, 'rgba(6, 10, 18, 0.14)');
  charGrad.addColorStop(1.0, 'rgba(6, 10, 18, 0.0)');
  ctx.fillStyle = charGrad;
  ctx.fillRect(46, charLineY1 - 12, w - 92, 36);
  ctx.restore();

  // Gentle stamped character ridge in bumpMap & normal heightmap
  bCtx.save();
  bCtx.lineCap = 'round';
  bCtx.strokeStyle = 'rgba(166, 166, 166, 0.55)';
  bCtx.lineWidth = 4.5;
  bCtx.beginPath();
  bCtx.moveTo(58, charLineY0);
  bCtx.bezierCurveTo(w * 0.36, charLineY0 - 2, w * 0.66, charLineY1 + 2, w - 58, charLineY1);
  bCtx.stroke();
  bCtx.strokeStyle = 'rgba(98, 98, 98, 0.45)';
  bCtx.lineWidth = 3.2;
  bCtx.beginPath();
  bCtx.moveTo(58, charLineY0 + 3.5);
  bCtx.bezierCurveTo(w * 0.36, charLineY0 + 1.5, w * 0.66, charLineY1 + 5.5, w - 58, charLineY1 + 3.5);
  bCtx.stroke();
  bCtx.restore();

  hCtx.fillStyle = H_RAISED;
  hCtx.fillRect(58, charLineY0 - 2, w - 116, 4);

  const endAoL = ctx.createLinearGradient(0, 0, 72, 0);
  endAoL.addColorStop(0, 'rgba(6, 10, 18, 0.28)');
  endAoL.addColorStop(1, 'rgba(6, 10, 18, 0)');
  ctx.fillStyle = endAoL;
  ctx.fillRect(0, 0, 72, h);

  const endAoR = ctx.createLinearGradient(w - 72, 0, w, 0);
  endAoR.addColorStop(0, 'rgba(6, 10, 18, 0)');
  endAoR.addColorStop(1, 'rgba(6, 10, 18, 0.30)');
  ctx.fillStyle = endAoR;
  ctx.fillRect(w - 72, 0, 72, h);

  if (carId === 'chrono') {
    drawBrushedSteelGrain(ctx, w, h, true);
  } else if (carId === 'shadow') {
    drawCarbonWeave(ctx, 0, 196, w, 60, 0.30);
  }

  // ---- MODEL-SPECIFIC CLEAN SIDE LIVERIES (ZERO FAKE DOOR BOXES, ZERO MIRRORED TEXT) ----
  if (carId === 'torino') {
    ctx.fillStyle = '#11151d';
    ctx.beginPath();
    ctx.moveTo(270, 232);
    ctx.lineTo(445, 86);
    ctx.lineTo(548, 86);
    ctx.lineTo(373, 232);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(382, 232);
    ctx.lineTo(557, 86);
    ctx.lineTo(604, 86);
    ctx.lineTo(429, 232);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(436, 232);
    ctx.lineTo(611, 86);
    ctx.lineTo(632, 86);
    ctx.lineTo(457, 232);
    ctx.closePath();
    ctx.fill();

    // Matte black side rub strip + crimson motorsport lower stripe
    ctx.fillStyle = '#141821';
    ctx.fillRect(42, 166, w - 84, 14);
    rCtx.fillStyle = 'rgb(208,208,208)';
    rCtx.fillRect(42, 166, w - 84, 14);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(42, 182, w - 84, 5);
  } else if (carId === 'vulcan') {
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(310, 188);
    ctx.lineTo(650, 162);
    ctx.lineTo(790, 118);
    ctx.lineTo(790, 134);
    ctx.lineTo(646, 178);
    ctx.lineTo(310, 200);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#00e5ff';
    ctx.beginPath();
    ctx.moveTo(310, 202);
    ctx.lineTo(650, 180);
    ctx.lineTo(796, 138);
    ctx.lineTo(796, 146);
    ctx.lineTo(646, 188);
    ctx.lineTo(310, 210);
    ctx.closePath();
    ctx.fill();

    // Subtle front fender brake-cooling vent behind front wheel
    drawRoundedRect(ctx, 276, 132, 26, 46, 4);
    ctx.fillStyle = '#070b12';
    ctx.fill();
    hCtx.fillStyle = H_RECESS;
    hCtx.fillRect(276, 132, 26, 46);
    bCtx.fillStyle = H_RECESS;
    bCtx.fillRect(276, 132, 26, 46);
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fillRect(276, 132, 26, 46);
    ctx.fillStyle = '#00e5ff';
    for (let vy = 140; vy <= 166; vy += 9) {
      ctx.fillRect(280, vy, 18, 3);
    }
  } else if (carId === 'blackbird') {
    ctx.fillStyle = '#e61919';
    for (const hx of [246, 276]) {
      ctx.beginPath();
      ctx.moveTo(hx, 94);
      ctx.lineTo(hx + 18, 94);
      ctx.lineTo(hx - 6, 162);
      ctx.lineTo(hx - 24, 162);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#e61919';
    ctx.fillRect(290, 212, 430, 5);
    ctx.fillStyle = '#64748b';
    ctx.fillRect(290, 219, 430, 4);
  } else if (carId === 'champs') {
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(36, 108, w - 72, 7);
    ctx.fillStyle = '#e61919';
    ctx.fillRect(36, 117, w - 72, 5);
  } else if (carId === 'chrono') {
    ctx.fillStyle = '#111827';
    ctx.fillRect(28, 152, w - 56, 24);
    hCtx.fillStyle = H_RAISED;
    hCtx.fillRect(28, 152, w - 56, 24);
    bCtx.fillStyle = H_RAISED;
    bCtx.fillRect(28, 152, w - 56, 24);
    rCtx.fillStyle = 'rgb(212,212,212)';
    rCtx.fillRect(28, 152, w - 56, 24);
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(28, 178, w - 56, 6);
  } else {
    ctx.fillStyle = '#e61919';
    ctx.fillRect(52, 224, w - 104, 6);
    ctx.fillRect(256, 114, 290, 3.5);
  }

  // ---- ULTRA-THIN, SUBTLE AUTOMOTIVE DOOR SHUTLINES STRICTLY BETWEEN THE TWO WHEEL ARCHES ----
  const fArchX = spec.frontAxleU * w;
  const rArchX = spec.rearAxleU * w;
  // Front door seam anchored at A-pillar base, strictly clear of front wheel arch
  const doorF = Math.max(Math.round(fArchX + 106), Math.round(spec.windBaseU * w));
  // Rear door seam strictly clamped BEFORE the rear wheel arch (ZERO overlap on rear fender!)
  const maxRearDoorX = Math.round(rArchX - 126);
  const rawDoorR =
    carId === 'torino'
      ? Math.round(w * 0.565)
      : carId === 'blackbird'
        ? Math.round(w * 0.640)
        : carId === 'shadow'
          ? Math.round(w * 0.590)
          : Math.round(w * 0.610);
  const doorR = Math.min(maxRearDoorX, Math.max(doorF + 140, rawDoorR));

  const strokePanelGap = (fn: (c: CanvasRenderingContext2D, ox: number, oy: number) => void) => {
    // 1. Diffuse: ultra-thin discreet shutline (lineWidth 1.5, rgba(0,0,0,0.28) — NEVER solid #000!)
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    fn(ctx, 0, 0);
    ctx.stroke();
    ctx.restore();

    // 2. Very subtle synchronized bump groove (paired with bumpScale: 0.004)
    bCtx.save();
    bCtx.lineCap = 'round';
    bCtx.lineJoin = 'round';
    bCtx.strokeStyle = 'rgb(96, 96, 96)';
    bCtx.lineWidth = 1.8;
    bCtx.beginPath();
    fn(bCtx, 0, 0);
    bCtx.stroke();
    bCtx.restore();

    // 3. Gentle roughness break inside panel gap
    rCtx.save();
    rCtx.lineCap = 'round';
    rCtx.lineJoin = 'round';
    rCtx.strokeStyle = 'rgb(146, 146, 146)';
    rCtx.lineWidth = 1.8;
    rCtx.beginPath();
    fn(rCtx, 0, 0);
    rCtx.stroke();
    rCtx.restore();

    // 4. Synchronized subtle heightmap for sideNormal
    hCtx.save();
    hCtx.strokeStyle = 'rgb(106, 106, 106)';
    hCtx.lineWidth = 1.8;
    hCtx.lineCap = 'round';
    hCtx.beginPath();
    fn(hCtx, 0, 0);
    hCtx.stroke();
    hCtx.restore();
  };

  // Front door shutline descending cleanly from A-pillar base to lower sill
  strokePanelGap((c, ox, oy) => {
    c.moveTo(doorF + ox, 74 + oy);
    c.bezierCurveTo(doorF - 5 + ox, 126 + oy, doorF - 5 + ox, 178 + oy, doorF + 2 + ox, 222 + oy);
  });

  // Rear door shutline strictly ending well BEFORE the rear wheel arch
  strokePanelGap((c, ox, oy) => {
    c.moveTo(doorR + ox, 74 + oy);
    c.bezierCurveTo(doorR + 4 + ox, 124 + oy, doorR - 4 + ox, 178 + oy, doorR - 8 + ox, 222 + oy);
  });

  // Clean lower rocker sill connector strictly between doorF and doorR
  strokePanelGap((c, ox, oy) => {
    c.moveTo(doorF + 2 + ox, 222 + oy);
    c.lineTo(doorR - 8 + ox, 222 + oy);
  });

  // Subtle amber front & red rear side marker reflectors
  ctx.fillStyle = '#f59e0b';
  drawRoundedRect(ctx, 44, 158, 22, 9, 3);
  ctx.fill();
  ctx.fillStyle = '#ef4444';
  drawRoundedRect(ctx, w - 66, 154, 22, 9, 3);
  ctx.fill();

  return {
    side: finalizeCanvasTexture(canvas, false),
    sideNormal: heightCanvasToNormalTexture(hCanvas, 2.4),
    sideBump: finalizeLinearCanvasTexture(bCanvas, false),
    sideRoughness: finalizeLinearCanvasTexture(rCanvas, false),
  };
}

// ==================== 4. TOP / HOOD / ROOF / REAR DECK TEXTURE (512x512) + SYNCHRONIZED BUMP & ROUGHNESS ====================

function buildTopTextureAndNormal(carId: PlayableVehicleId): {
  top: THREE.CanvasTexture;
  topNormal: THREE.CanvasTexture;
  topBump: THREE.CanvasTexture;
  topRoughness: THREE.CanvasTexture;
} {
  const spec = CAR_SPECS[carId];
  const s = 512;
  const [canvas, ctx] = makeCanvas(s, s);
  const [hCanvas, hCtx] = makeCanvas(s, s);
  const [bCanvas, bCtx] = makeCanvas(s, s);
  const [rCanvas, rCtx] = makeCanvas(s, s);

  const latGrad = ctx.createLinearGradient(0, 0, s, 0);
  latGrad.addColorStop(0.0, spec.baseHex);
  latGrad.addColorStop(0.22, spec.baseHex);
  latGrad.addColorStop(0.5, spec.lightHex);
  latGrad.addColorStop(0.78, spec.baseHex);
  latGrad.addColorStop(1.0, spec.baseHex);
  ctx.fillStyle = latGrad;
  ctx.fillRect(0, 0, s, s);

  // Subtle nose & tail AO depth
  const longGrad = ctx.createLinearGradient(0, 0, 0, s);
  longGrad.addColorStop(0.0, 'rgba(8, 12, 22, 0.26)');
  longGrad.addColorStop(0.14, 'rgba(0, 0, 0, 0)');
  longGrad.addColorStop(0.86, 'rgba(0, 0, 0, 0)');
  longGrad.addColorStop(1.0, 'rgba(8, 12, 22, 0.28)');
  ctx.fillStyle = longGrad;
  ctx.fillRect(0, 0, s, s);

  hCtx.fillStyle = H_BASE;
  hCtx.fillRect(0, 0, s, s);
  bCtx.fillStyle = H_BASE;
  bCtx.fillRect(0, 0, s, s);
  rCtx.fillStyle = grayByte(spec.paintRoughnessByte);
  rCtx.fillRect(0, 0, s, s);

  if (carId === 'chrono') {
    drawBrushedSteelGrain(ctx, s, s, false);
  } else if (carId === 'shadow') {
    drawCarbonWeave(ctx, s * 0.28, 18, s * 0.44, s - 36, 0.28);
  }

  // ---- MODEL-SPECIFIC TOP LIVERIES DRAWN FIRST SO SHUTLINES CUT AUTHENTICALLY ACROSS PAINT & STRIPES ----
  const cx = s * 0.5;
  // Top UV stretches width by ~2.05x vs length -> scale X by 2.05 when drawing circular/square badges!
  const aspectCompX = 2.05;

  if (carId === 'torino') {
    ctx.fillStyle = '#11151d';
    ctx.fillRect(cx - 102, 0, 52, s);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(cx - 46, 0, 22, s);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(cx - 21, 0, 9, s);

    const drawRally86 = (ry: number, boxW: number, boxH: number) => {
      ctx.save();
      ctx.translate(cx, ry);
      ctx.scale(aspectCompX, 1);
      drawRoundedRect(ctx, -boxW * 0.5, -boxH * 0.5, boxW, boxH, 5);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#11151d';
      ctx.stroke();

      ctx.rotate(Math.PI);
      ctx.fillStyle = '#11151d';
      ctx.font = `900 ${Math.round(boxH * 0.76)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('86', 0, 2);
      ctx.restore();
    };
    drawRally86(88, 52, 48);
    drawRally86(292, 48, 44);

    // Louvered rally hood heat extractors
    for (const side of [-1, 1]) {
      const vx = cx + side * 126 - 24;
      drawRoundedRect(ctx, vx, 74, 48, 54, 4);
      ctx.fillStyle = '#11151d';
      ctx.fill();
      hCtx.fillStyle = H_RECESS;
      hCtx.fillRect(vx, 74, 48, 54);
      bCtx.fillStyle = H_RECESS;
      bCtx.fillRect(vx, 74, 48, 54);
      rCtx.fillStyle = ROUGH_MATTE_GRILLE;
      rCtx.fillRect(vx, 74, 48, 54);
      ctx.fillStyle = '#475569';
      for (let ly = 82; ly <= 118; ly += 10) {
        ctx.fillRect(vx + 5, ly, 38, 4);
      }
    }
  } else if (carId === 'vulcan') {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(cx - 108, 0, 30, s);
    ctx.fillStyle = '#00e5ff';
    ctx.fillRect(cx - 74, 0, 12, s);

    for (const side of [-1, 1]) {
      const vx = cx + side * 98 - 18;
      drawRoundedRect(ctx, vx, 88, 36, 38, 6);
      ctx.fillStyle = 'rgba(10, 16, 28, 0.72)';
      ctx.fill();
      hCtx.fillStyle = H_RECESS;
      hCtx.fillRect(vx, 88, 36, 38);
      bCtx.fillStyle = H_RECESS;
      bCtx.fillRect(vx, 88, 36, 38);
      rCtx.fillStyle = ROUGH_MATTE_GRILLE;
      rCtx.fillRect(vx, 88, 36, 38);
      ctx.fillStyle = 'rgba(30, 44, 68, 0.85)';
      for (let ly = 96; ly <= 116; ly += 8) {
        ctx.fillRect(vx + 5, ly, 26, 3);
      }
    }
  } else if (carId === 'blackbird') {
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(cx - 52, 0, 40, s);
    ctx.fillRect(cx + 12, 0, 40, s);
    ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
    ctx.fillRect(cx - 57, 0, 3, s);
    ctx.fillRect(cx + 54, 0, 3, s);
  } else if (carId === 'champs') {
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(cx - 38, 0, 28, s);
    ctx.fillRect(cx + 10, 0, 28, s);
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(cx - 45, 0, 5, s);
    ctx.fillRect(cx + 40, 0, 5, s);

    ctx.save();
    ctx.translate(cx, 82);
    ctx.scale(aspectCompX, 1);
    ctx.beginPath();
    ctx.arc(0, 0, 28, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = '#1d4ed8';
    ctx.stroke();

    ctx.rotate(Math.PI);
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 32px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('53', 0, 2);
    ctx.restore();
  } else if (carId === 'chrono') {
    ctx.fillStyle = '#0a1420';
    ctx.fillRect(cx - 137, 0, 14, s);
    ctx.fillRect(cx + 123, 0, 14, s);
    ctx.fillStyle = '#00e5ff';
    ctx.fillRect(cx - 135, 0, 10, s);
    ctx.fillRect(cx + 125, 0, 10, s);
    hCtx.fillStyle = H_PEAK;
    hCtx.fillRect(cx - 72, 24, 6, 136);
    hCtx.fillRect(cx + 66, 24, 6, 136);
    bCtx.fillStyle = 'rgb(168,168,168)';
    bCtx.fillRect(cx - 72, 24, 5, 136);
    bCtx.fillRect(cx + 67, 24, 5, 136);
  } else {
    ctx.fillStyle = '#e61919';
    ctx.fillRect(cx - 86, 0, 6, s);
    ctx.fillRect(cx + 80, 0, 6, s);
  }

  // ---- ULTRA-THIN SUBTLE HOOD, ROOF GUTTER & TRUNK SHUTLINES (DIFFUSE + BUMP + ROUGHNESS) ----
  const strokeTopGap = (fn: (c: CanvasRenderingContext2D, ox: number, oy: number) => void) => {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    fn(ctx, 0, 0);
    ctx.stroke();
    ctx.restore();

    bCtx.save();
    bCtx.lineCap = 'round';
    bCtx.lineJoin = 'round';
    bCtx.strokeStyle = 'rgb(96, 96, 96)';
    bCtx.lineWidth = 1.8;
    bCtx.beginPath();
    fn(bCtx, 0, 0);
    bCtx.stroke();
    bCtx.restore();

    rCtx.save();
    rCtx.lineCap = 'round';
    rCtx.lineJoin = 'round';
    rCtx.strokeStyle = 'rgb(146, 146, 146)';
    rCtx.lineWidth = 1.8;
    rCtx.beginPath();
    fn(rCtx, 0, 0);
    rCtx.stroke();
    rCtx.restore();

    hCtx.save();
    hCtx.strokeStyle = 'rgb(106, 106, 106)';
    hCtx.lineWidth = 1.8;
    hCtx.beginPath();
    fn(hCtx, 0, 0);
    hCtx.stroke();
    hCtx.restore();
  };

  // Exact per-car hood shutline aligned directly to windshield cowl, front headlights, grille, and fenders
  const hoodEndY = Math.round(spec.windBaseU * s);
  const hoodLeadY = carId === 'champs' ? 28 : carId === 'shadow' ? 26 : 16;
  const hoodSideIn = carId === 'champs' ? 0.22 : 0.16;
  strokeTopGap((c, ox, oy) => {
    c.moveTo(s * hoodSideIn + ox, hoodLeadY + oy);
    c.lineTo(s * (hoodSideIn - 0.025) + ox, hoodEndY + oy);
    c.lineTo(s * (1 - hoodSideIn + 0.025) + ox, hoodEndY + oy);
    c.lineTo(s * (1 - hoodSideIn) + ox, hoodLeadY + oy);
    // Front hood leading-edge shutline aligning smoothly above headlights & grille
    c.moveTo(s * hoodSideIn + ox, hoodLeadY + oy);
    c.quadraticCurveTo(s * 0.5 + ox, hoodLeadY - 5 + oy, s * (1 - hoodSideIn) + ox, hoodLeadY + oy);
  });

  // Roof rain channels
  strokeTopGap((c, ox, oy) => {
    c.moveTo(s * 0.22 + ox, Math.max(hoodEndY + 46, s * 0.42) + oy);
    c.lineTo(s * 0.22 + ox, s * 0.74 + oy);
    c.moveTo(s * 0.78 + ox, Math.max(hoodEndY + 46, s * 0.42) + oy);
    c.lineTo(s * 0.78 + ox, s * 0.74 + oy);
  });

  // Rear trunk / engine-deck shutline aligned to rear fenders & taillights
  const trunkStartY = carId === 'champs' ? s * 0.77 : s * 0.80;
  strokeTopGap((c, ox, oy) => {
    c.moveTo(s * 0.17 + ox, trunkStartY + oy);
    c.lineTo(s * 0.19 + ox, s - 16 + oy);
    c.moveTo(s * 0.83 + ox, trunkStartY + oy);
    c.lineTo(s * 0.81 + ox, s - 16 + oy);
    c.moveTo(s * 0.17 + ox, trunkStartY + oy);
    c.lineTo(s * 0.83 + ox, trunkStartY + oy);
  });

  return {
    top: finalizeCanvasTexture(canvas, false),
    topNormal: heightCanvasToNormalTexture(hCanvas, 2.4),
    topBump: finalizeLinearCanvasTexture(bCanvas, false),
    topRoughness: finalizeLinearCanvasTexture(rCanvas, false),
  };
}

// ==================== 5. DEDICATED UPRIGHT DOOR ROUNDEL DECAL (CHAMPS "53") ====================

export function createRoundelDecalTexture(
  numText: string,
  ringColorHex = '#1d4ed8'
): THREE.CanvasTexture {
  const key = `${numText}_${ringColorHex}`;
  const cached = roundelDecalCache.get(key);
  if (cached) return cached;

  const s = 256;
  const [canvas, ctx] = makeCanvas(s, s);
  ctx.clearRect(0, 0, s, s);

  const cx = s * 0.5;
  const cy = s * 0.5;
  const r = s * 0.44;

  // Subtle drop ring shadow
  ctx.beginPath();
  ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(8, 12, 20, 0.25)';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 12;
  ctx.strokeStyle = ringColorHex;
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  ctx.font = '900 124px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(numText, cx, cy + 5);

  const tex = finalizeCanvasTexture(canvas, false);
  roundelDecalCache.set(key, tex);
  return tex;
}

// ==================== 5B. HIGH-RES PROCEDURAL OPTICAL & GRILLE DECAL CANVASES (DecalGeometry) ====================

export interface OpticalDecalCanvasPair {
  diffuse: HTMLCanvasElement;
  emissive: HTMLCanvasElement | null;
}

export type OpticalDecalId =
  | 'torino_front_bar'
  | 'torino_front_intercooler'
  | 'torino_rear_L'
  | 'torino_rear_R'
  | 'champs_front_headlight'
  | 'champs_front_turn'
  | 'champs_front_intake'
  | 'champs_rear_L'
  | 'champs_rear_R'
  | 'champs_door_53'
  | 'vulcan_front_L'
  | 'vulcan_front_R'
  | 'vulcan_front_grille'
  | 'vulcan_rear_L'
  | 'vulcan_rear_R'
  | 'blackbird_front_bar'
  | 'blackbird_rear_bar'
  | 'chrono_front_bar'
  | 'chrono_rear_bar'
  | 'shadow_front_L'
  | 'shadow_front_R'
  | 'shadow_front_duct'
  | 'shadow_rear_bar';

const opticalDecalCanvasCache = new Map<OpticalDecalId, OpticalDecalCanvasPair>();

function drawRoundLampCanvas(
  ctx: CanvasRenderingContext2D,
  eCtx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  opts: {
    bezelColor: string;
    bezelWidth: number;
    coreColor: string;
    emitColor: string;
    outerRingColor?: string;
    fluted?: boolean;
  }
): void {
  // Subtle dark seating recess ring
  ctx.beginPath();
  ctx.arc(cx, cy, r + opts.bezelWidth * 0.55, 0, Math.PI * 2);
  ctx.fillStyle = '#070a10';
  ctx.fill();

  // Metallic chrome or matte-dark bezel
  const bezelGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  if (opts.bezelColor === 'chrome') {
    bezelGrad.addColorStop(0.0, '#f1f5f9');
    bezelGrad.addColorStop(0.35, '#94a3b8');
    bezelGrad.addColorStop(0.65, '#e2e8f0');
    bezelGrad.addColorStop(1.0, '#475569');
  } else {
    bezelGrad.addColorStop(0.0, '#2a3344');
    bezelGrad.addColorStop(1.0, '#0a0d14');
  }
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = bezelGrad;
  ctx.fill();

  // Parabolic silver reflector dish
  const rIn = r - opts.bezelWidth;
  const refl = ctx.createRadialGradient(cx, cy - rIn * 0.14, rIn * 0.08, cx, cy, rIn);
  refl.addColorStop(0.0, '#ffffff');
  refl.addColorStop(0.45, opts.coreColor);
  refl.addColorStop(0.82, '#8b99ad');
  refl.addColorStop(1.0, '#1e2736');
  ctx.beginPath();
  ctx.arc(cx, cy, rIn, 0, Math.PI * 2);
  ctx.fillStyle = refl;
  ctx.fill();

  // Optional classic fluted glass refraction lines
  if (opts.fluted) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, rIn * 0.94, 0, Math.PI * 2);
    ctx.clip();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.lineWidth = Math.max(1.5, r * 0.025);
    for (let vx = cx - rIn; vx <= cx + rIn; vx += Math.max(6, rIn * 0.19)) {
      ctx.beginPath();
      ctx.moveTo(vx, cy - rIn);
      ctx.lineTo(vx, cy + rIn);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Upper glass specular crescent
  ctx.beginPath();
  ctx.ellipse(cx, cy - rIn * 0.36, rIn * 0.56, rIn * 0.22, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.fill();

  // Emissive lamp glow map
  const emitGrad = eCtx.createRadialGradient(cx, cy, rIn * 0.06, cx, cy, rIn * 0.94);
  emitGrad.addColorStop(0.0, '#ffffff');
  emitGrad.addColorStop(0.55, opts.emitColor);
  emitGrad.addColorStop(0.88, opts.outerRingColor ?? opts.emitColor);
  emitGrad.addColorStop(1.0, '#000000');
  eCtx.beginPath();
  eCtx.arc(cx, cy, rIn * 0.94, 0, Math.PI * 2);
  eCtx.fillStyle = emitGrad;
  eCtx.fill();
}

function drawHoneycombMesh(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  step = 10
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.lineWidth = 1.4;
  for (let gx = x - h; gx < x + w + h; gx += step) {
    ctx.beginPath();
    ctx.moveTo(gx, y);
    ctx.lineTo(gx + h * 0.7, y + h);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(gx + h * 0.7, y);
    ctx.lineTo(gx, y + h);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Generates and caches razor-sharp procedural CanvasTexture sources (diffuse + emissive)
 * for 100% flush DecalGeometry headlights, taillights, and grilles across all 6 cars.
 */
export function getOpticalDecalCanvases(id: OpticalDecalId): OpticalDecalCanvasPair {
  const cached = opticalDecalCanvasCache.get(id);
  if (cached) return cached;

  let pair: OpticalDecalCanvasPair;

  // ---------- 1. TORINO TURBO (GROUP B RALLY) ----------
  if (id === 'torino_front_bar') {
    const w = 1024;
    const h = 256;
    const [c, ctx] = makeCanvas(w, h);
    const [ec, eCtx] = makeCanvas(w, h);
    ctx.clearRect(0, 0, w, h);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, w, h);

    // Full-width dark rally fascia grille band
    drawRoundedRect(ctx, 18, 42, w - 36, 172, 14);
    ctx.fillStyle = '#090d14';
    ctx.fill();
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 6;
    ctx.stroke();

    // Horizontal dark rally slats across center grille
    ctx.fillStyle = '#161e2b';
    for (let sy = 64; sy <= 192; sy += 22) {
      ctx.fillRect(34, sy, w - 68, 7);
    }

    // 2 Crisp rectangular corner headlights (far left & far right)
    const drawCornerHeadlamp = (x0: number, isLeft: boolean) => {
      drawRoundedRect(ctx, x0, 56, 166, 144, 10);
      ctx.fillStyle = '#111827';
      ctx.fill();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 5;
      ctx.stroke();

      // Main white rectangular sealed beam
      const mainX = isLeft ? x0 + 44 : x0 + 10;
      const ambX = isLeft ? x0 + 10 : x0 + 126;
      const refl = ctx.createLinearGradient(mainX, 66, mainX, 190);
      refl.addColorStop(0, '#ffffff');
      refl.addColorStop(0.5, '#fffbeb');
      refl.addColorStop(1, '#cbd5e1');
      drawRoundedRect(ctx, mainX, 66, 112, 124, 6);
      ctx.fillStyle = refl;
      ctx.fill();

      // Vertical fluted lines
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
      ctx.lineWidth = 2;
      for (let fx = mainX + 14; fx < mainX + 106; fx += 14) {
        ctx.beginPath();
        ctx.moveTo(fx, 68);
        ctx.lineTo(fx, 188);
        ctx.stroke();
      }

      drawRoundedRect(eCtx, mainX + 4, 70, 104, 116, 5);
      eCtx.fillStyle = '#fff9e6';
      eCtx.fill();

      // Outer amber rally indicator
      drawRoundedRect(ctx, ambX, 66, 30, 124, 5);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();
      drawRoundedRect(eCtx, ambX + 3, 70, 24, 116, 4);
      eCtx.fillStyle = '#ffb703';
      eCtx.fill();
    };
    drawCornerHeadlamp(28, true);
    drawCornerHeadlamp(w - 194, false);

    // 4 Bright LIT Round Auxiliary Rally Spotlights cleanly aligned between corner headlamps!
    const podCenters = [
      { cx: 286, yellow: false },
      { cx: 432, yellow: true },
      { cx: 592, yellow: true },
      { cx: 738, yellow: false },
    ];
    for (const pod of podCenters) {
      drawRoundLampCanvas(ctx, eCtx, pod.cx, 128, 66, {
        bezelColor: 'dark',
        bezelWidth: 10,
        coreColor: pod.yellow ? '#fde047' : '#fff7d6',
        emitColor: pod.yellow ? '#ffd60a' : '#fff3c4',
        outerRingColor: pod.yellow ? '#f59e0b' : '#fde68a',
        fluted: true,
      });
    }

    pair = { diffuse: c, emissive: ec };
  } else if (id === 'torino_front_intercooler') {
    const w = 512;
    const h = 128;
    const [c, ctx] = makeCanvas(w, h);
    ctx.clearRect(0, 0, w, h);

    drawRoundedRect(ctx, 18, 12, w - 36, h - 24, 10);
    ctx.fillStyle = '#070a10';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 5;
    ctx.stroke();

    // Brushed aluminum intercooler core
    drawRoundedRect(ctx, 42, 22, w - 84, h - 44, 6);
    ctx.fillStyle = '#64748b';
    ctx.fill();
    ctx.fillStyle = '#94a3b8';
    for (let fy = 26; fy <= h - 30; fy += 9) {
      ctx.fillRect(46, fy, w - 92, 4);
    }
    ctx.fillStyle = '#dc2626';
    ctx.font = '900 44px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TURBO', w * 0.5, h * 0.5 + 2);

    pair = { diffuse: c, emissive: null };
  } else if (id === 'torino_rear_L' || id === 'torino_rear_R') {
    const isLeft = id === 'torino_rear_L';
    const w = 256;
    const h = 128;
    const [c, ctx] = makeCanvas(w, h);
    const [ec, eCtx] = makeCanvas(w, h);
    ctx.clearRect(0, 0, w, h);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, w, h);

    drawRoundedRect(ctx, 8, 10, w - 16, h - 20, 8);
    ctx.fillStyle = '#0a0d14';
    ctx.fill();
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 5;
    ctx.stroke();

    const drawChambers = (target: CanvasRenderingContext2D, isEmit: boolean) => {
      const outerX = isLeft ? 16 : 182;
      const midX = isLeft ? 80 : 88;
      const innerX = isLeft ? 174 : 16;

      // Outer amber turn signal
      drawRoundedRect(target, outerX, 18, 58, 92, 4);
      target.fillStyle = isEmit ? '#ffaa00' : '#f59e0b';
      target.fill();

      // Main vivid red brake/tail block
      drawRoundedRect(target, midX, 18, 88, 92, 4);
      target.fillStyle = isEmit ? '#ff1e38' : '#ef233c';
      target.fill();

      // Inner red upper + white reverse lower
      drawRoundedRect(target, innerX, 18, 66, 50, 4);
      target.fillStyle = isEmit ? '#ff1e38' : '#dc2626';
      target.fill();
      drawRoundedRect(target, innerX, 74, 66, 36, 4);
      target.fillStyle = isEmit ? '#cbd5e1' : '#e2e8f0';
      target.fill();
    };
    drawChambers(ctx, false);
    drawChambers(eCtx, true);

    // Dark divider ribs over diffuse
    ctx.strokeStyle = '#0b0f17';
    ctx.lineWidth = 4;
    ctx.strokeRect(14, 16, w - 28, h - 32);

    pair = { diffuse: c, emissive: ec };

  // ---------- 2. CHAMPS-53 (PORSCHE 911 / 356 OUTLAW) ----------
  } else if (id === 'champs_front_headlight') {
    const s = 256;
    const [c, ctx] = makeCanvas(s, s);
    const [ec, eCtx] = makeCanvas(s, s);
    ctx.clearRect(0, 0, s, s);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, s, s);

    // High-contrast dark rubber gasket + dark machined ring so round headlamps pop cleanly on pearl-white paint!
    const cx = s * 0.5;
    const cy = s * 0.5;
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.46, 0, Math.PI * 2);
    ctx.fillStyle = '#070a10';
    ctx.fill();

    const ringGrad = ctx.createLinearGradient(cx - 90, cy - 90, cx + 90, cy + 90);
    ringGrad.addColorStop(0.0, '#64748b');
    ringGrad.addColorStop(0.35, '#cbd5e1');
    ringGrad.addColorStop(0.7, '#334155');
    ringGrad.addColorStop(1.0, '#0f172a');
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.425, 0, Math.PI * 2);
    ctx.fillStyle = ringGrad;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.375, 0, Math.PI * 2);
    ctx.fillStyle = '#0d1320';
    ctx.fill();

    drawRoundLampCanvas(ctx, eCtx, cx, cy, s * 0.355, {
      bezelColor: 'dark',
      bezelWidth: 10,
      coreColor: '#fff5d6',
      emitColor: '#ffe7a3',
      outerRingColor: '#f5b800',
      fluted: true,
    });
    pair = { diffuse: c, emissive: ec };
  } else if (id === 'champs_front_turn') {
    const w = 256;
    const h = 128;
    const [c, ctx] = makeCanvas(w, h);
    const [ec, eCtx] = makeCanvas(w, h);
    ctx.clearRect(0, 0, w, h);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, w, h);

    drawRoundedRect(ctx, 14, 24, w - 28, h - 48, 16);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    drawRoundedRect(ctx, 22, 32, w - 44, h - 64, 10);
    ctx.fillStyle = '#f59e0b';
    ctx.fill();
    drawRoundedRect(eCtx, 26, 36, w - 52, h - 72, 8);
    eCtx.fillStyle = '#ff9d00';
    eCtx.fill();

    pair = { diffuse: c, emissive: ec };
  } else if (id === 'champs_front_intake') {
    const w = 256;
    const h = 128;
    const [c, ctx] = makeCanvas(w, h);
    ctx.clearRect(0, 0, w, h);
    drawRoundedRect(ctx, 16, 22, w - 32, h - 44, 24);
    ctx.fillStyle = '#070a10';
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(28, 52, w - 56, 8);
    ctx.fillRect(28, 72, w - 56, 8);
    pair = { diffuse: c, emissive: null };
  } else if (id === 'champs_rear_L' || id === 'champs_rear_R') {
    const isLeft = id === 'champs_rear_L';
    const w = 256;
    const h = 128;
    const [c, ctx] = makeCanvas(w, h);
    const [ec, eCtx] = makeCanvas(w, h);
    ctx.clearRect(0, 0, w, h);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, w, h);

    // Classic Porsche 911 matte-black #07090e framed red (#e61919) & amber (#ff8c00) rear cluster
    drawRoundedRect(ctx, 10, 16, w - 20, h - 32, 12);
    ctx.fillStyle = '#07090e';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 4;
    ctx.stroke();

    const outerX = isLeft ? 20 : 176;
    const mainX = isLeft ? 84 : 20;
    const revX = isLeft ? 194 : 114;

    drawRoundedRect(ctx, outerX, 26, 60, 76, 6);
    ctx.fillStyle = '#ff8c00';
    ctx.fill();
    drawRoundedRect(eCtx, outerX + 3, 29, 54, 70, 5);
    eCtx.fillStyle = '#ff9500';
    eCtx.fill();

    drawRoundedRect(ctx, mainX, 26, 152, 76, 6);
    ctx.fillStyle = '#e61919';
    ctx.fill();
    drawRoundedRect(eCtx, mainX + 3, 29, 146, 70, 5);
    eCtx.fillStyle = '#ff1919';
    eCtx.fill();

    // Small crisp reverse square on inner edge
    drawRoundedRect(ctx, revX, 46, 38, 36, 4);
    ctx.fillStyle = '#cbd5e1';
    ctx.fill();
    drawRoundedRect(eCtx, revX + 2, 48, 34, 32, 3);
    eCtx.fillStyle = '#d8e4f0';
    eCtx.fill();

    // Horizontal ribbed classic tail lines
    ctx.strokeStyle = 'rgba(7, 9, 14, 0.38)';
    ctx.lineWidth = 2.5;
    for (let ly = 40; ly <= 88; ly += 12) {
      ctx.beginPath();
      ctx.moveTo(20, ly);
      ctx.lineTo(w - 20, ly);
      ctx.stroke();
    }

    pair = { diffuse: c, emissive: ec };
  } else if (id === 'champs_door_53') {
    const s = 256;
    const [c, ctx] = makeCanvas(s, s);
    ctx.clearRect(0, 0, s, s);
    const cx = s * 0.5;
    const cy = s * 0.5;
    const r = s * 0.44;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#1d4ed8';
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 124px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('53', cx, cy + 5);
    pair = { diffuse: c, emissive: null };

  // ---------- 3. VULCAN V6 (SLEEK JDM COUPE — NARROW HORIZONTAL SWEPT-BACK DARK SMOKED HEADLIGHT + 1 SHARP WHITE LED DRL) ----------
  } else if (id === 'vulcan_front_L' || id === 'vulcan_front_R') {
    const isViewerLeft = id === 'vulcan_front_L';
    const w = 256;
    const h = 128;
    const [c, ctx] = makeCanvas(w, h);
    const [ec, eCtx] = makeCanvas(w, h);
    ctx.clearRect(0, 0, w, h);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, w, h);

    const drawSwept = (tCtx: CanvasRenderingContext2D, isEmit: boolean) => {
      tCtx.save();
      if (!isViewerLeft) {
        tCtx.translate(w, 0);
        tCtx.scale(-1, 1);
      }

      // Narrow horizontal swept-back JDM dark smoked housing aligned to upper nose curve (ZERO round oo dots!)
      tCtx.beginPath();
      tCtx.moveTo(12, 42);
      tCtx.quadraticCurveTo(96, 26, 206, 48);
      tCtx.lineTo(246, 66);
      tCtx.lineTo(234, 84);
      tCtx.quadraticCurveTo(126, 90, 20, 78);
      tCtx.closePath();
      if (!isEmit) {
        tCtx.fillStyle = '#060a12';
        tCtx.fill();
        tCtx.strokeStyle = '#1e293b';
        tCtx.lineWidth = 3.5;
        tCtx.stroke();
      }

      // Single razor-sharp horizontal white LED DRL blade
      tCtx.beginPath();
      tCtx.moveTo(26, 58);
      tCtx.quadraticCurveTo(122, 69, 232, 70);
      tCtx.lineCap = 'round';
      tCtx.lineJoin = 'round';
      tCtx.strokeStyle = isEmit ? '#ffffff' : '#f4fbff';
      tCtx.lineWidth = isEmit ? 11 : 10;
      tCtx.stroke();

      tCtx.restore();
    };
    drawSwept(ctx, false);
    drawSwept(eCtx, true);

    pair = { diffuse: c, emissive: ec };
  } else if (id === 'vulcan_front_grille') {
    const w = 512;
    const h = 128;
    const [c, ctx] = makeCanvas(w, h);
    ctx.clearRect(0, 0, w, h);

    // Wide trapezoidal lower JDM aero intake
    ctx.beginPath();
    ctx.moveTo(56, 12);
    ctx.lineTo(w - 56, 12);
    ctx.lineTo(w - 18, h - 12);
    ctx.lineTo(18, h - 12);
    ctx.closePath();
    ctx.fillStyle = '#060910';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 5;
    ctx.stroke();

    drawHoneycombMesh(ctx, 32, 16, w - 64, h - 32, 12);

    // Discreet brushed metallic intercooler core centered inside the intake
    drawRoundedRect(ctx, 118, 28, w - 236, h - 50, 5);
    ctx.fillStyle = '#475569';
    ctx.fill();
    ctx.fillStyle = '#8b9ab0';
    for (let fy = 33; fy <= h - 28; fy += 9) {
      ctx.fillRect(124, fy, w - 248, 3.5);
    }
    // End tanks
    ctx.fillStyle = '#64748b';
    ctx.fillRect(112, 28, 12, h - 50);
    ctx.fillRect(w - 124, 28, 12, h - 50);

    pair = { diffuse: c, emissive: null };
  } else if (id === 'vulcan_rear_L' || id === 'vulcan_rear_R') {
    const isViewerLeft = id === 'vulcan_rear_L';
    const w = 256;
    const h = 128;
    const [c, ctx] = makeCanvas(w, h);
    const [ec, eCtx] = makeCanvas(w, h);
    ctx.clearRect(0, 0, w, h);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, w, h);

    const drawTail = (tCtx: CanvasRenderingContext2D, isEmit: boolean) => {
      tCtx.save();
      if (!isViewerLeft) {
        tCtx.translate(w, 0);
        tCtx.scale(-1, 1);
      }
      // Smoked angular housing
      tCtx.beginPath();
      tCtx.moveTo(14, 22);
      tCtx.lineTo(240, 34);
      tCtx.lineTo(232, 98);
      tCtx.lineTo(24, 108);
      tCtx.closePath();
      if (!isEmit) {
        tCtx.fillStyle = '#090c14';
        tCtx.fill();
        tCtx.strokeStyle = '#1e293b';
        tCtx.lineWidth = 4;
        tCtx.stroke();
      }

      // Twin razor-sharp crimson LED blades
      tCtx.strokeStyle = isEmit ? '#ff1430' : '#ff223c';
      tCtx.lineWidth = 14;
      tCtx.lineCap = 'round';
      tCtx.beginPath();
      tCtx.moveTo(30, 44);
      tCtx.lineTo(222, 50);
      tCtx.stroke();

      tCtx.lineWidth = 12;
      tCtx.beginPath();
      tCtx.moveTo(34, 82);
      tCtx.lineTo(192, 82);
      tCtx.stroke();

      // Outer vertical LED signature bar
      tCtx.beginPath();
      tCtx.moveTo(32, 44);
      tCtx.lineTo(36, 84);
      tCtx.stroke();

      // Inner reverse bar
      tCtx.fillStyle = isEmit ? '#cbd5e1' : '#e2e8f0';
      tCtx.fillRect(198, 72, 26, 18);

      tCtx.restore();
    };
    drawTail(ctx, false);
    drawTail(eCtx, true);

    pair = { diffuse: c, emissive: ec };

  // ---------- 4. BLACKBIRD V8 (OUTLAW MUSCLE) ----------
  } else if (id === 'blackbird_front_bar') {
    const w = 1024;
    const h = 256;
    const [c, ctx] = makeCanvas(w, h);
    const [ec, eCtx] = makeCanvas(w, h);
    ctx.clearRect(0, 0, w, h);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, w, h);

    // Chrome perimeter surround framing the full-width horizontal muscle grille
    drawRoundedRect(ctx, 16, 36, w - 32, 184, 14);
    ctx.fillStyle = '#06080d';
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 8;
    ctx.stroke();

    // Horizontal matte-charcoal muscle slats STRICTLY in the center bay (ZERO bars crossing headlights!)
    ctx.fillStyle = '#1b2230';
    for (let sy = 60; sy <= 194; sy += 22) {
      ctx.fillRect(310, sy, w - 620, 8);
    }
    // Subtle crimson V8 badge accent in center grille
    drawRoundedRect(ctx, w * 0.5 - 32, 108, 64, 40, 5);
    ctx.fillStyle = '#dc2626';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('V8', w * 0.5, 129);

    // 4 Clean LIT Round Chrome-Bezel Muscle Headlights (ZERO vertical bars crossing lamps!)
    const lampXs = [94, 224, w - 224, w - 94];
    for (const lx of lampXs) {
      drawRoundLampCanvas(ctx, eCtx, lx, 128, 56, {
        bezelColor: 'chrome',
        bezelWidth: 10,
        coreColor: '#fff7de',
        emitColor: '#ffedb8',
        outerRingColor: '#fde68a',
        fluted: true,
      });
    }

    pair = { diffuse: c, emissive: ec };
  } else if (id === 'blackbird_rear_bar') {
    const w = 1024;
    const h = 256;
    const [c, ctx] = makeCanvas(w, h);
    const [ec, eCtx] = makeCanvas(w, h);
    ctx.clearRect(0, 0, w, h);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, w, h);

    // Full-width deep matte-black muscle tail panel with subtle dark-steel border (NEVER blown-out white!)
    drawRoundedRect(ctx, 18, 38, w - 36, 180, 10);
    ctx.fillStyle = '#06080d';
    ctx.fill();
    ctx.strokeStyle = '#2a3342';
    ctx.lineWidth = 6;
    ctx.stroke();

    // 6 Bold Vivid Crimson (#e61919) Muscle Taillight Bars (3 per side)
    const groups = [
      [54, 168, 282],
      [w - 376, w - 262, w - 148],
    ];
    for (const xs of groups) {
      for (const bx of xs) {
        drawRoundedRect(ctx, bx, 56, 94, 144, 6);
        ctx.fillStyle = '#e61919';
        ctx.fill();
        ctx.strokeStyle = '#06080d';
        ctx.lineWidth = 4;
        ctx.stroke();

        drawRoundedRect(eCtx, bx + 4, 60, 86, 136, 4);
        eCtx.fillStyle = '#ff1919';
        eCtx.fill();
      }
    }

    // Dark gunmetal center emblem
    drawRoundedRect(ctx, w * 0.5 - 52, 108, 104, 40, 6);
    ctx.fillStyle = '#0f131c';
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#e61919';
    ctx.font = '900 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('V8', w * 0.5, 129);

    pair = { diffuse: c, emissive: ec };

  // ---------- 5. CHRONO-85 (80s BRUSHED STAINLESS WEDGE) ----------
  } else if (id === 'chrono_front_bar') {
    const w = 1024;
    const h = 256;
    const [c, ctx] = makeCanvas(w, h);
    const [ec, eCtx] = makeCanvas(w, h);
    ctx.clearRect(0, 0, w, h);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, w, h);

    // Full-width matte-black 80s recessed light bay
    drawRoundedRect(ctx, 16, 30, w - 32, 172, 10);
    ctx.fillStyle = '#090d14';
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 6;
    ctx.stroke();

    // Clean horizontal brushed center grille slats
    ctx.fillStyle = '#1e293b';
    for (let sy = 56; sy <= 176; sy += 24) {
      ctx.fillRect(354, sy, w - 708, 8);
    }

    // 4 Crisp Bright Rectangular 80s Sealed-Beam Headlights (ZERO triangular clipping!)
    const rectXs = [36, 196, w - 344, w - 184];
    for (const rx of rectXs) {
      drawRoundedRect(ctx, rx, 50, 148, 132, 6);
      ctx.fillStyle = '#94a3b8';
      ctx.fill();

      const grad = ctx.createLinearGradient(rx, 56, rx, 176);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.55, '#e8fbff');
      grad.addColorStop(1, '#bae6fd');
      drawRoundedRect(ctx, rx + 7, 57, 134, 118, 4);
      ctx.fillStyle = grad;
      ctx.fill();

      // Subtle fluted glass grid
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.14)';
      ctx.lineWidth = 2;
      for (let vx = rx + 24; vx < rx + 132; vx += 18) {
        ctx.beginPath();
        ctx.moveTo(vx, 58);
        ctx.lineTo(vx, 174);
        ctx.stroke();
      }

      drawRoundedRect(eCtx, rx + 9, 59, 130, 114, 4);
      eCtx.fillStyle = '#e8fbff';
      eCtx.fill();
    }

    // Crisp glowing cyan cyber pinstripe below light bay
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(28, 214, w - 56, 14);
    eCtx.fillStyle = '#18dcff';
    eCtx.fillRect(30, 215, w - 60, 12);

    pair = { diffuse: c, emissive: ec };
  } else if (id === 'chrono_rear_bar') {
    const w = 1024;
    const h = 256;
    const [c, ctx] = makeCanvas(w, h);
    const [ec, eCtx] = makeCanvas(w, h);
    ctx.clearRect(0, 0, w, h);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, w, h);

    // Full-width matte-black 80s retro-matrix taillight housing
    drawRoundedRect(ctx, 18, 34, w - 36, 184, 10);
    ctx.fillStyle = '#080b12';
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 6;
    ctx.stroke();

    // Left & Right 80s Retro-Matrix Glowing Grid Clusters (4 columns x 2 rows each side)
    const drawCluster = (startX: number, isLeft: boolean) => {
      const cols = 4;
      const cellW = 84;
      const gap = 10;
      for (let col = 0; col < cols; col++) {
        const cx = startX + col * (cellW + gap);
        const isOuter = isLeft ? col === 0 : col === cols - 1;
        const isInner = isLeft ? col === cols - 1 : col === 0;

        // Top row: outer amber turn, inner red brake
        drawRoundedRect(ctx, cx, 50, cellW, 68, 4);
        ctx.fillStyle = isOuter ? '#f59e0b' : '#ef233c';
        ctx.fill();
        drawRoundedRect(eCtx, cx + 4, 54, cellW - 8, 60, 3);
        eCtx.fillStyle = isOuter ? '#ffb703' : '#ff1636';
        eCtx.fill();

        // Bottom row: red tail, inner clear reverse
        drawRoundedRect(ctx, cx, 128, cellW, 68, 4);
        ctx.fillStyle = isInner ? '#e2e8f0' : '#dc2626';
        ctx.fill();
        drawRoundedRect(eCtx, cx + 4, 132, cellW - 8, 60, 3);
        eCtx.fillStyle = isInner ? '#dbeafe' : '#ff1636';
        eCtx.fill();
      }
    };
    drawCluster(36, true);
    drawCluster(w - 36 - (4 * 84 + 3 * 10), false);

    // Center brushed badge strip
    ctx.fillStyle = '#94a3b8';
    ctx.font = '900 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CHRONO', w * 0.5, 126);

    pair = { diffuse: c, emissive: ec };

  // ---------- 6. SHADOW-2000 (OBSIDIAN HYPERCAR) ----------
  } else if (id === 'shadow_front_L' || id === 'shadow_front_R') {
    const isViewerLeft = id === 'shadow_front_L';
    const w = 256;
    const h = 128;
    const [c, ctx] = makeCanvas(w, h);
    const [ec, eCtx] = makeCanvas(w, h);
    ctx.clearRect(0, 0, w, h);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, w, h);

    const drawClaw = (tCtx: CanvasRenderingContext2D, isEmit: boolean) => {
      tCtx.save();
      if (!isViewerLeft) {
        tCtx.translate(w, 0);
        tCtx.scale(-1, 1);
      }
      // Clean transparent margins around razor-sharp blades (ZERO huge black background polygon bleeding onto front fenders!)
      tCtx.lineCap = 'round';
      tCtx.lineJoin = 'round';

      if (!isEmit) {
        // Tight contoured obsidian shadow strictly beneath the LED blades for clean contrast
        tCtx.strokeStyle = '#05070c';
        tCtx.lineWidth = 28;
        tCtx.beginPath();
        tCtx.moveTo(30, 96);
        tCtx.lineTo(22, 34);
        tCtx.lineTo(234, 70);
        tCtx.stroke();

        tCtx.lineWidth = 20;
        tCtx.beginPath();
        tCtx.moveTo(52, 92);
        tCtx.lineTo(216, 98);
        tCtx.stroke();
      }

      // Bold razor-sharp WHITE primary LED blade + aggressive outer vertical fang
      tCtx.strokeStyle = isEmit ? '#ffffff' : '#f4fbff';
      tCtx.lineWidth = isEmit ? 18 : 17;
      tCtx.beginPath();
      tCtx.moveTo(30, 96);
      tCtx.lineTo(22, 34);
      tCtx.lineTo(234, 70);
      tCtx.stroke();

      // Parallel VIVID CRIMSON RED (#e61919) secondary LED accent blade underneath
      tCtx.strokeStyle = isEmit ? '#ff1919' : '#e61919';
      tCtx.lineWidth = isEmit ? 12 : 11;
      tCtx.beginPath();
      tCtx.moveTo(52, 92);
      tCtx.lineTo(216, 98);
      tCtx.stroke();

      tCtx.restore();
    };
    drawClaw(ctx, false);
    drawClaw(eCtx, true);

    pair = { diffuse: c, emissive: ec };
  } else if (id === 'shadow_front_duct') {
    const w = 512;
    const h = 128;
    const [c, ctx] = makeCanvas(w, h);
    ctx.clearRect(0, 0, w, h);

    ctx.beginPath();
    ctx.moveTo(40, 14);
    ctx.lineTo(w - 40, 14);
    ctx.lineTo(w - 16, h - 14);
    ctx.lineTo(16, h - 14);
    ctx.closePath();
    ctx.fillStyle = '#05070c';
    ctx.fill();
    ctx.strokeStyle = '#273244';
    ctx.lineWidth = 5;
    ctx.stroke();

    drawHoneycombMesh(ctx, 28, 18, w - 56, h - 36, 12);
    // Crisp vivid crimson #e61919 hypercar intake lip accent
    ctx.fillStyle = '#e61919';
    ctx.fillRect(36, h - 22, w - 72, 6);

    pair = { diffuse: c, emissive: null };
  } else {
    // shadow_rear_bar: Continuous twin red LED hypercar blade spanning fender to fender
    const w = 1024;
    const h = 256;
    const [c, ctx] = makeCanvas(w, h);
    const [ec, eCtx] = makeCanvas(w, h);
    ctx.clearRect(0, 0, w, h);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, w, h);

    // Full-width stealth obsidian rear light channel
    drawRoundedRect(ctx, 16, 48, w - 32, 160, 14);
    ctx.fillStyle = '#05070c';
    ctx.fill();
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 6;
    ctx.stroke();

    const drawTwinBlades = (tCtx: CanvasRenderingContext2D, isEmit: boolean) => {
      tCtx.strokeStyle = isEmit ? '#ff1434' : '#ff223c';
      tCtx.lineCap = 'round';
      tCtx.lineJoin = 'round';

      // Upper continuous crimson LED blade spanning edge-to-edge
      tCtx.lineWidth = isEmit ? 20 : 18;
      tCtx.beginPath();
      tCtx.moveTo(36, 94);
      tCtx.lineTo(w - 36, 94);
      tCtx.stroke();

      // Lower twin aggressive crimson LED blades + outer vertical fangs
      tCtx.lineWidth = isEmit ? 16 : 15;
      tCtx.beginPath();
      tCtx.moveTo(36, 94);
      tCtx.lineTo(48, 164);
      tCtx.lineTo(396, 164);
      tCtx.stroke();

      tCtx.beginPath();
      tCtx.moveTo(w - 36, 94);
      tCtx.lineTo(w - 48, 164);
      tCtx.lineTo(w - 396, 164);
      tCtx.stroke();

      // Thin central connecting lower crimson bridge
      tCtx.lineWidth = isEmit ? 10 : 9;
      tCtx.beginPath();
      tCtx.moveTo(410, 164);
      tCtx.lineTo(w - 410, 164);
      tCtx.stroke();
    };
    drawTwinBlades(ctx, false);
    drawTwinBlades(eCtx, true);

    pair = { diffuse: c, emissive: ec };
  }

  opticalDecalCanvasCache.set(id, pair);
  return pair;
}

// ==================== 6. SHARED GLASS, CARBON, WHEEL FACE & TIRE TREAD ====================

function getSharedGlassTexturePair(): {
  glass: THREE.CanvasTexture;
  glassAlpha: THREE.CanvasTexture;
} {
  if (sharedGlassTexture && sharedGlassAlphaTexture) {
    return { glass: sharedGlassTexture, glassAlpha: sharedGlassAlphaTexture };
  }
  const s = 256;
  const [gCanvas, gCtx] = makeCanvas(s, s);

  // Clean solid polished dark automotive glass gradient (ZERO cartoon gray reflection tape or heavy comic borders)
  const grad = gCtx.createLinearGradient(0, 0, 0, s);
  grad.addColorStop(0, '#13243b');
  grad.addColorStop(0.5, '#0d192a');
  grad.addColorStop(1, '#09111e');
  gCtx.fillStyle = grad;
  gCtx.fillRect(0, 0, s, s);

  const [aCanvas, aCtx] = makeCanvas(s, s);
  aCtx.fillStyle = '#ffffff';
  aCtx.fillRect(0, 0, s, s);

  sharedGlassTexture = finalizeCanvasTexture(gCanvas, false);
  sharedGlassAlphaTexture = finalizeLinearCanvasTexture(aCanvas, false);
  return { glass: sharedGlassTexture, glassAlpha: sharedGlassAlphaTexture };
}

function buildWheelFaceTexture(carId: PlayableVehicleId): THREE.CanvasTexture {
  const s = 256;
  const [canvas, ctx] = makeCanvas(s, s);
  const cx = s * 0.5;
  const cy = s * 0.5;

  ctx.fillStyle = '#0a0d13';
  ctx.fillRect(0, 0, s, s);

  // Outer polished lip ring
  const lipColor =
    carId === 'torino'
      ? '#f8fafc'
      : carId === 'champs'
        ? '#e2e8f0'
        : carId === 'blackbird'
          ? '#cbd5e1'
          : carId === 'vulcan'
            ? '#eab308'
            : carId === 'chrono'
              ? '#94a3b8'
              : '#334155';

  ctx.beginPath();
  ctx.arc(cx, cy, 122, 0, Math.PI * 2);
  ctx.fillStyle = lipColor;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, 108, 0, Math.PI * 2);
  ctx.fillStyle = '#0c1018';
  ctx.fill();

  // Model-specific alloy spoke pattern
  const spokeCount =
    carId === 'torino' ? 10 : carId === 'vulcan' ? 6 : carId === 'champs' ? 5 : carId === 'chrono' ? 12 : carId === 'blackbird' ? 5 : 8;
  const spokeColor =
    carId === 'torino'
      ? '#f1f5f9'
      : carId === 'vulcan'
        ? '#d97706'
        : carId === 'champs'
          ? '#e2e8f0'
          : carId === 'chrono'
            ? '#cbd5e1'
            : carId === 'blackbird'
              ? '#94a3b8'
              : '#1e293b';

  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < spokeCount; i++) {
    ctx.rotate((Math.PI * 2) / spokeCount);
    ctx.fillStyle = spokeColor;
    const sw = carId === 'chrono' ? 10 : carId === 'torino' ? 12 : 18;
    ctx.fillRect(-sw * 0.5, 16, sw, 94);
    if (carId === 'shadow') {
      ctx.fillStyle = '#e61919';
      ctx.fillRect(-2, 22, 4, 82);
    }
  }
  ctx.restore();

  // Center hub & lug bolts
  ctx.beginPath();
  ctx.arc(cx, cy, 26, 0, Math.PI * 2);
  ctx.fillStyle = spokeColor;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, 12, 0, Math.PI * 2);
  ctx.fillStyle = CAR_SPECS[carId].accentHex;
  ctx.fill();

  return finalizeCanvasTexture(canvas, false);
}

function getSharedTireTreadTexture(): THREE.CanvasTexture {
  if (sharedTireTreadTexture) return sharedTireTreadTexture;
  const w = 128;
  const h = 256;
  const [canvas, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#11141a';
  ctx.fillRect(0, 0, w, h);

  // Circumferential rain grooves + V-pattern sport tread blocks
  ctx.fillStyle = '#07090d';
  ctx.fillRect(28, 0, 8, h);
  ctx.fillRect(w - 36, 0, 8, h);
  ctx.fillRect(w * 0.5 - 3, 0, 6, h);

  ctx.strokeStyle = '#080a0f';
  ctx.lineWidth = 4;
  for (let y = -16; y < h + 16; y += 20) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w * 0.5, y + 12);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  sharedTireTreadTexture = finalizeCanvasTexture(canvas, true);
  return sharedTireTreadTexture;
}

export function getSharedCarbonTextures(): CarbonTexturePair {
  if (sharedCarbonMap && sharedCarbonRoughness) {
    return { map: sharedCarbonMap, roughnessMap: sharedCarbonRoughness };
  }
  const s = 128;
  const [cCanvas, cCtx] = makeCanvas(s, s);
  const [rCanvas, rCtx] = makeCanvas(s, s);
  cCtx.fillStyle = '#0d1118';
  cCtx.fillRect(0, 0, s, s);
  rCtx.fillStyle = 'rgb(156,156,156)';
  rCtx.fillRect(0, 0, s, s);

  const step = 8;
  for (let y = 0; y < s; y += step) {
    for (let x = 0; x < s; x += step) {
      const alt = (((x / step) | 0) + ((y / step) | 0)) % 2 === 0;
      cCtx.fillStyle = alt ? '#1a212e' : '#0a0d13';
      cCtx.fillRect(x, y, step * 0.5, step * 0.5);
      cCtx.fillRect(x + step * 0.5, y + step * 0.5, step * 0.5, step * 0.5);
      rCtx.fillStyle = alt ? 'rgb(112,112,112)' : 'rgb(176,176,176)';
      rCtx.fillRect(x, y, step * 0.5, step * 0.5);
    }
  }

  sharedCarbonMap = finalizeCanvasTexture(cCanvas, true);
  sharedCarbonMap.repeat.set(4, 4);
  sharedCarbonRoughness = finalizeLinearCanvasTexture(rCanvas, true);
  sharedCarbonRoughness.repeat.set(4, 4);
  return { map: sharedCarbonMap, roughnessMap: sharedCarbonRoughness };
}

// ==================== PUBLIC CACHED API ====================

export function getCarTextureSet(carId: PlayableVehicleId): CarTextureSet {
  const existing = textureCache.get(carId);
  if (existing) return existing;

  const frontBundle = buildFrontTextureBundle(carId);
  const rearBundle = buildRearTextureBundle(carId);
  const sideBundle = buildSideTextureAndNormal(carId);
  const topBundle = buildTopTextureAndNormal(carId);
  const glassPair = getSharedGlassTexturePair();

  const set: CarTextureSet = {
    front: frontBundle.front,
    frontEmissive: frontBundle.frontEmissive,
    frontRoughness: frontBundle.frontRoughness,
    frontNormal: frontBundle.frontNormal,
    rear: rearBundle.rear,
    rearEmissive: rearBundle.rearEmissive,
    rearRoughness: rearBundle.rearRoughness,
    rearNormal: rearBundle.rearNormal,
    side: sideBundle.side,
    sideNormal: sideBundle.sideNormal,
    sideBump: sideBundle.sideBump,
    sideRoughness: sideBundle.sideRoughness,
    top: topBundle.top,
    topNormal: topBundle.topNormal,
    topBump: topBundle.topBump,
    topRoughness: topBundle.topRoughness,
    glass: glassPair.glass,
    glassAlpha: glassPair.glassAlpha,
    wheelFace: buildWheelFaceTexture(carId),
    tireTread: getSharedTireTreadTexture(),
  };
  textureCache.set(carId, set);
  return set;
}

export function disposeCarTextureCache(): void {
  for (const set of textureCache.values()) {
    set.front.dispose();
    set.frontEmissive.dispose();
    set.frontRoughness.dispose();
    set.frontNormal.dispose();
    set.rear.dispose();
    set.rearEmissive.dispose();
    set.rearRoughness.dispose();
    set.rearNormal.dispose();
    set.side.dispose();
    set.sideNormal.dispose();
    set.sideBump.dispose();
    set.sideRoughness.dispose();
    set.top.dispose();
    set.topNormal.dispose();
    set.topBump.dispose();
    set.topRoughness.dispose();
    set.wheelFace.dispose();
  }
  textureCache.clear();
  for (const tex of roundelDecalCache.values()) {
    tex.dispose();
  }
  roundelDecalCache.clear();
  if (sharedGlassTexture) {
    sharedGlassTexture.dispose();
    sharedGlassTexture = null;
  }
  if (sharedGlassAlphaTexture) {
    sharedGlassAlphaTexture.dispose();
    sharedGlassAlphaTexture = null;
  }
  if (sharedTireTreadTexture) {
    sharedTireTreadTexture.dispose();
    sharedTireTreadTexture = null;
  }
  if (sharedCarbonMap) {
    sharedCarbonMap.dispose();
    sharedCarbonMap = null;
  }
  if (sharedCarbonRoughness) {
    sharedCarbonRoughness.dispose();
    sharedCarbonRoughness = null;
  }
}

export {
  createDetailedGrille,
  createOpticalTextureSet,
  getOpticalTextureSetForDecalId,
} from './carComponents';

