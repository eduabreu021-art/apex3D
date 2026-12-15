import * as THREE from 'three';
import { PlayableVehicleId } from './playableCars';

export interface CarTextureSet {
  front: THREE.CanvasTexture;
  frontEmissive: THREE.CanvasTexture;
  frontRoughness: THREE.CanvasTexture;
  rear: THREE.CanvasTexture;
  rearEmissive: THREE.CanvasTexture;
  rearRoughness: THREE.CanvasTexture;
  side: THREE.CanvasTexture;
  top: THREE.CanvasTexture;
  glass: THREE.CanvasTexture;
  glassAlpha: THREE.CanvasTexture;
  wheelFace: THREE.CanvasTexture;
  tireTread: THREE.CanvasTexture;
}

interface CarPaletteSpec {
  baseHex: string;
  lightHex: string;
  midDarkHex: string;
  deepHex: string;
  rockerHex: string;
  accentHex: string;
  bodyRoughnessByte: number;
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
    baseHex: '#f2b705',
    lightHex: '#ffd84d',
    midDarkHex: '#c98e00',
    deepHex: '#8a5d00',
    rockerHex: '#181c24',
    accentHex: '#dc2626',
    bodyRoughnessByte: 64,
    plateText: 'TRN-86',
    plateBg: '#facc15',
    plateFg: '#111827',
    plateBorder: '#1f2937',
    frontAxleU: 0.178,
    rearAxleU: 0.798,
    caliperHex: '#dc2626',
  },
  vulcan: {
    baseHex: '#1d448f',
    lightHex: '#3567c2',
    midDarkHex: '#142f66',
    deepHex: '#0b1b3d',
    rockerHex: '#131824',
    accentHex: '#38bdf8',
    bodyRoughnessByte: 58,
    plateText: 'VLC-06',
    plateBg: '#f1f5f9',
    plateFg: '#0f2942',
    plateBorder: '#1e3a8a',
    frontAxleU: 0.188,
    rearAxleU: 0.808,
    caliperHex: '#f59e0b',
  },
  blackbird: {
    baseHex: '#232833',
    lightHex: '#394154',
    midDarkHex: '#1c212b',
    deepHex: '#151923',
    rockerHex: '#131720',
    accentHex: '#ef4444',
    bodyRoughnessByte: 97, // Satin graphite (roughness ~0.38)
    plateText: 'BLK-V8',
    plateBg: '#141720',
    plateFg: '#fbbf24',
    plateBorder: '#ca8a04',
    frontAxleU: 0.191,
    rearAxleU: 0.804,
    caliperHex: '#ef4444',
  },
  champs: {
    baseHex: '#dce3ec',
    lightHex: '#e6ecf4',
    midDarkHex: '#adb9c8',
    deepHex: '#738296',
    rockerHex: '#18202c',
    accentHex: '#be123c',
    bodyRoughnessByte: 64,
    plateText: 'CHP-53',
    plateBg: '#e2e8f0',
    plateFg: '#0f172a',
    plateBorder: '#1d4ed8',
    frontAxleU: 0.184,
    rearAxleU: 0.801,
    caliperHex: '#64748b',
  },
  chrono: {
    baseHex: '#9ba7b6',
    lightHex: '#c0cbd8',
    midDarkHex: '#6e7b8c',
    deepHex: '#485465',
    rockerHex: '#141922',
    accentHex: '#38bdf8',
    bodyRoughnessByte: 76, // Brushed stainless (~0.30)
    plateText: 'CHR-85',
    plateBg: '#dbe4ee',
    plateFg: '#0c4a6e',
    plateBorder: '#0284c7',
    frontAxleU: 0.202,
    rearAxleU: 0.805,
    caliperHex: '#06b6d4',
  },
  shadow: {
    baseHex: '#1d2433',
    lightHex: '#313d56',
    midDarkHex: '#171d2a',
    deepHex: '#121722',
    rockerHex: '#111620',
    accentHex: '#e11d48',
    bodyRoughnessByte: 61, // Metallic obsidian (~0.24)
    plateText: 'SHD-2K',
    plateBg: '#12151d',
    plateFg: '#f8fafc',
    plateBorder: '#e11d48',
    frontAxleU: 0.199,
    rearAxleU: 0.810,
    caliperHex: '#e11d48',
  },
};

const textureCache = new Map<PlayableVehicleId, CarTextureSet>();
let sharedGlassTexture: THREE.CanvasTexture | null = null;
let sharedGlassAlphaTexture: THREE.CanvasTexture | null = null;
let sharedTireTreadTexture: THREE.CanvasTexture | null = null;

function finalizeCanvasTexture(
  canvas: HTMLCanvasElement,
  repeat = false
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.flipY = true;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function finalizeLinearCanvasTexture(
  canvas: HTMLCanvasElement,
  repeat = false
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.flipY = true;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function grayByte(v: number): string {
  const c = Math.max(0, Math.min(255, Math.round(v)));
  return `rgb(${c},${c},${c})`;
}

// Roughness byte constants for optical segmentation (0 = mirror, 255 = matte)
const ROUGH_LENS_GLASS = 'rgb(15,15,15)';     // ~0.06 glossy acrylic/glass lens
const ROUGH_CHROME_TRIM = 'rgb(38,38,38)';    // ~0.15 polished chrome trim
const ROUGH_MATTE_GRILLE = 'rgb(225,225,225)'; // ~0.88 matte grille, housing, rubber bumper

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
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

function drawHoneycombMesh(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cell = 10
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  ctx.fillStyle = '#090c12';
  ctx.fillRect(x, y, w, h);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
  ctx.lineWidth = 1.4;
  const stepY = cell * 0.75;
  for (let row = 0; row * stepY <= h + cell; row++) {
    const cy = y + row * stepY;
    const xOff = (row % 2) * (cell * 0.5);
    for (let col = -1; col * cell <= w + cell; col++) {
      const cx = x + col * cell + xOff;
      ctx.beginPath();
      ctx.moveTo(cx, cy - cell * 0.35);
      ctx.lineTo(cx + cell * 0.45, cy);
      ctx.lineTo(cx, cy + cell * 0.35);
      ctx.lineTo(cx - cell * 0.45, cy);
      ctx.closePath();
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawIntercooler(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, 4);
  ctx.fillStyle = '#070a10';
  ctx.fill();
  ctx.clip();

  const icX = x + 10;
  const icY = y + 6;
  const icW = w - 20;
  const icH = h - 10;
  const grad = ctx.createLinearGradient(icX, icY, icX, icY + icH);
  grad.addColorStop(0, '#5a687c');
  grad.addColorStop(0.5, '#8b9bb0');
  grad.addColorStop(1, '#3f4b5b');
  ctx.fillStyle = grad;
  ctx.fillRect(icX, icY, icW, icH);

  // Horizontal cooling tubes
  ctx.fillStyle = 'rgba(10, 14, 22, 0.72)';
  for (let py = icY + 3; py < icY + icH; py += 6) {
    ctx.fillRect(icX, py, icW, 2.4);
  }
  // Vertical fin sheen
  ctx.fillStyle = 'rgba(226, 232, 240, 0.16)';
  for (let px = icX + 4; px < icX + icW; px += 8) {
    ctx.fillRect(px, icY, 1.5, icH);
  }
  // End tanks
  ctx.fillStyle = '#475569';
  ctx.fillRect(icX, icY, 8, icH);
  ctx.fillRect(icX + icW - 8, icY, 8, icH);

  // Inner top drop shadow inside bumper opening
  const shadow = ctx.createLinearGradient(x, y, x, y + 14);
  shadow.addColorStop(0, 'rgba(0,0,0,0.82)');
  shadow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = shadow;
  ctx.fillRect(x, y, w, 14);
  ctx.restore();
}

function drawTowHook(ctx: CanvasRenderingContext2D, cx: number, cy: number, color: string): void {
  ctx.save();
  ctx.strokeStyle = '#0b0f17';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, 7.5, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 7.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawBrushedSteelGrain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  horizontal: boolean
): void {
  ctx.save();
  if (horizontal) {
    for (let y = 0; y < h; y += 2) {
      const n = ((y * 29) % 15) - 7;
      ctx.fillStyle = n > 0 ? `rgba(255,255,255,${n * 0.011})` : `rgba(15,23,42,${-n * 0.014})`;
      ctx.fillRect(0, y, w, 1.5);
    }
  } else {
    for (let x = 0; x < w; x += 2) {
      const n = ((x * 37) % 15) - 7;
      ctx.fillStyle = n > 0 ? `rgba(255,255,255,${n * 0.011})` : `rgba(15,23,42,${-n * 0.014})`;
      ctx.fillRect(x, 0, 1.5, h);
    }
  }
  ctx.restore();
}

function drawCarbonWeave(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  alpha = 0.24
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const s = 6;
  for (let py = y; py < y + h; py += s) {
    for (let px = x; px < x + w; px += s) {
      const alt = ((Math.floor(px / s) + Math.floor(py / s)) & 1) === 0;
      ctx.fillStyle = alt
        ? `rgba(255,255,255,${alpha * 0.35})`
        : `rgba(0,0,0,${alpha * 0.8})`;
      ctx.fillRect(px, py, s - 1, s - 1);
    }
  }
  ctx.restore();
}

function drawRoundLamp(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  chromeBezel: boolean,
  warm = true
): void {
  ctx.save();
  // Dark outer pocket
  ctx.beginPath();
  ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
  ctx.fillStyle = '#090c12';
  ctx.fill();

  // Bezel ring
  ctx.beginPath();
  ctx.arc(cx, cy, r + 2, 0, Math.PI * 2);
  const bezelGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  if (chromeBezel) {
    bezelGrad.addColorStop(0, '#f8fafc');
    bezelGrad.addColorStop(0.5, '#64748b');
    bezelGrad.addColorStop(1, '#e2e8f0');
  } else {
    bezelGrad.addColorStop(0, '#475569');
    bezelGrad.addColorStop(1, '#0f172a');
  }
  ctx.fillStyle = bezelGrad;
  ctx.fill();

  // Deep parabolic reflector lens
  const lensGrad = ctx.createRadialGradient(cx - r * 0.18, cy - r * 0.18, r * 0.08, cx, cy, r);
  if (warm) {
    lensGrad.addColorStop(0, '#fffef2');
    lensGrad.addColorStop(0.45, '#fdeea8');
    lensGrad.addColorStop(0.82, '#cbd5e1');
    lensGrad.addColorStop(1, '#334155');
  } else {
    lensGrad.addColorStop(0, '#f8fdff');
    lensGrad.addColorStop(0.45, '#bae6fd');
    lensGrad.addColorStop(0.85, '#94a3b8');
    lensGrad.addColorStop(1, '#1e293b');
  }
  ctx.beginPath();
  ctx.arc(cx, cy, r - 1.5, 0, Math.PI * 2);
  ctx.fillStyle = lensGrad;
  ctx.fill();

  // Fluted glass lines
  ctx.strokeStyle = 'rgba(255,255,255,0.34)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.58, 0, Math.PI * 2);
  ctx.stroke();

  // Crisp specular glint
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.ellipse(cx - r * 0.28, cy - r * 0.28, r * 0.22, r * 0.12, -0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawRectHeadlight(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  amberOnRight: boolean,
  coolTint = false
): void {
  ctx.save();
  // Housing frame
  drawRoundedRect(ctx, x - 3, y - 3, w + 6, h + 6, 5);
  ctx.fillStyle = '#090c12';
  ctx.fill();

  const amberW = Math.round(w * 0.24);
  const mainX = amberOnRight ? x : x + amberW + 2;
  const mainW = w - amberW - 2;
  const amberX = amberOnRight ? x + mainW + 2 : x;

  // Main reflector cavity
  const grad = ctx.createLinearGradient(mainX, y, mainX, y + h);
  if (coolTint) {
    grad.addColorStop(0, '#e0f2fe');
    grad.addColorStop(0.35, '#ffffff');
    grad.addColorStop(0.7, '#94a3b8');
    grad.addColorStop(1, '#334155');
  } else {
    grad.addColorStop(0, '#fff7d6');
    grad.addColorStop(0.35, '#ffffff');
    grad.addColorStop(0.7, '#cbd5e1');
    grad.addColorStop(1, '#475569');
  }
  drawRoundedRect(ctx, mainX, y, mainW, h, 3);
  ctx.fillStyle = grad;
  ctx.fill();

  // Inner twin projector circles
  const r = h * 0.34;
  for (const fx of [0.32, 0.72]) {
    const cx = mainX + mainW * fx;
    const cy = y + h * 0.52;
    const pg = ctx.createRadialGradient(cx, cy, 1, cx, cy, r);
    pg.addColorStop(0, '#ffffff');
    pg.addColorStop(0.55, coolTint ? '#bae6fd' : '#fef08a');
    pg.addColorStop(1, 'rgba(30,41,59,0.55)');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = pg;
    ctx.fill();
  }

  // Horizontal lens flutes
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.22)';
  ctx.lineWidth = 1;
  for (let ly = y + 6; ly < y + h - 4; ly += 6) {
    ctx.beginPath();
    ctx.moveTo(mainX + 2, ly);
    ctx.lineTo(mainX + mainW - 2, ly);
    ctx.stroke();
  }

  // Diagonal anime specular slash
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.moveTo(mainX + mainW * 0.14, y);
  ctx.lineTo(mainX + mainW * 0.32, y);
  ctx.lineTo(mainX + mainW * 0.18, y + h);
  ctx.lineTo(mainX + mainW * 0.04, y + h);
  ctx.closePath();
  ctx.fill();

  // Amber turn signal corner
  const ambGrad = ctx.createLinearGradient(amberX, y, amberX, y + h);
  ambGrad.addColorStop(0, '#fde047');
  ambGrad.addColorStop(0.45, '#f59e0b');
  ambGrad.addColorStop(1, '#92400e');
  drawRoundedRect(ctx, amberX, y, amberW, h, 3);
  ctx.fillStyle = ambGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(15,23,42,0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.restore();
}

// ==================== 1. FRONT TEXTURE BUNDLE (512x256: diffuse + emissive + roughness) ====================

interface FrontTextureBundle {
  front: THREE.CanvasTexture;
  frontEmissive: THREE.CanvasTexture;
  frontRoughness: THREE.CanvasTexture;
}

function drawRoundLampEmissiveAndRough(
  eCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  chromeBezel: boolean,
  warm = true
): void {
  // Roughness: dark outer pocket matte, bezel chrome/matte, inner glass lens ~0.06
  rCtx.save();
  rCtx.beginPath();
  rCtx.arc(cx, cy, r + 4, 0, Math.PI * 2);
  rCtx.fillStyle = ROUGH_MATTE_GRILLE;
  rCtx.fill();

  rCtx.beginPath();
  rCtx.arc(cx, cy, r + 2, 0, Math.PI * 2);
  rCtx.fillStyle = chromeBezel ? ROUGH_CHROME_TRIM : ROUGH_MATTE_GRILLE;
  rCtx.fill();

  rCtx.beginPath();
  rCtx.arc(cx, cy, r - 1.5, 0, Math.PI * 2);
  rCtx.fillStyle = ROUGH_LENS_GLASS;
  rCtx.fill();
  rCtx.restore();

  // Emissive: strictly isolated inner reflector + filament core; bezel stays #000000
  eCtx.save();
  eCtx.beginPath();
  eCtx.arc(cx, cy, r + 4, 0, Math.PI * 2);
  eCtx.fillStyle = '#000000';
  eCtx.fill();

  const innerR = Math.max(4, r - 2.2);
  const g = eCtx.createRadialGradient(cx, cy, innerR * 0.08, cx, cy, innerR);
  if (warm) {
    g.addColorStop(0.0, '#fffdf0');
    g.addColorStop(0.42, '#fff2cc');
    g.addColorStop(0.76, '#f5d27a');
    g.addColorStop(0.95, '#6b4d1a');
    g.addColorStop(1.0, '#000000');
  } else {
    g.addColorStop(0.0, '#ffffff');
    g.addColorStop(0.45, '#e6f4ff');
    g.addColorStop(0.78, '#8ec5f0');
    g.addColorStop(0.96, '#244564');
    g.addColorStop(1.0, '#000000');
  }
  eCtx.beginPath();
  eCtx.arc(cx, cy, innerR, 0, Math.PI * 2);
  eCtx.fillStyle = g;
  eCtx.fill();

  // Subtle retro fluted lens refraction lines (keep optical texture crisp)
  eCtx.strokeStyle = 'rgba(0, 0, 0, 0.24)';
  eCtx.lineWidth = 1;
  for (let gx = cx - innerR + 4; gx <= cx + innerR - 4; gx += 5) {
    eCtx.beginPath();
    eCtx.moveTo(gx, cy - innerR * 0.82);
    eCtx.lineTo(gx, cy + innerR * 0.82);
    eCtx.stroke();
  }
  eCtx.restore();
}

function buildFrontTextureBundle(carId: PlayableVehicleId): FrontTextureBundle {
  const spec = CAR_SPECS[carId];
  const w = 512;
  const h = 256;
  const [canvas, ctx] = makeCanvas(w, h);
  const [eCanvas, eCtx] = makeCanvas(w, h);
  const [rCanvas, rCtx] = makeCanvas(w, h);

  // Surgical optical isolation: emissive starts 100% absolute #000000
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  // Roughness starts at bodywork paint roughness
  rCtx.fillStyle = grayByte(spec.bodyRoughnessByte);
  rCtx.fillRect(0, 0, w, h);

  // Base vertical automotive paint gradient (top lit -> lower shaded)
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, spec.lightHex);
  bg.addColorStop(0.28, spec.baseHex);
  bg.addColorStop(0.68, spec.midDarkHex);
  bg.addColorStop(1, spec.deepHex);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  if (carId === 'chrono') {
    drawBrushedSteelGrain(ctx, w, h, true);
  } else if (carId === 'shadow') {
    drawCarbonWeave(ctx, 0, 0, w, h, 0.16);
  }

  // Carry racing stripes cleanly down upper nose for Torino & Champs-53
  if (carId === 'torino') {
    ctx.fillStyle = '#141821';
    ctx.fillRect(w * 0.5 - 32, 0, 22, h * 0.34);
    ctx.fillRect(w * 0.5 + 10, 0, 22, h * 0.34);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(w * 0.5 - 37, 0, 4, h * 0.34);
    ctx.fillRect(w * 0.5 + 33, 0, 4, h * 0.34);
  } else if (carId === 'champs') {
    ctx.fillStyle = '#131d33';
    ctx.fillRect(w * 0.5 - 34, 0, 24, h);
    ctx.fillRect(w * 0.5 + 10, 0, 24, h);
    ctx.fillStyle = '#be123c';
    ctx.fillRect(w * 0.5 - 40, 0, 4, h);
    ctx.fillRect(w * 0.5 + 36, 0, 4, h);
  }

  // Hood shut line across upper nose
  ctx.strokeStyle = 'rgba(8, 11, 18, 0.72)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(22, 42);
  ctx.quadraticCurveTo(w * 0.5, 50, w - 22, 42);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(24, 44);
  ctx.quadraticCurveTo(w * 0.5, 52, w - 24, 44);
  ctx.stroke();

  // ---- MODEL-SPECIFIC FRONT GRILLE + SEGMENTED OPTICAL HEADLIGHTS ----
  if (carId === 'torino') {
    // Wide matte black rally grille housing
    drawRoundedRect(ctx, 32, 66, w - 64, 72, 6);
    ctx.fillStyle = '#11151d';
    ctx.fill();
    drawHoneycombMesh(ctx, 168, 72, w - 336, 60, 10);

    drawRoundedRect(rCtx, 32, 66, w - 64, 72, 6);
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fill();

    // Classic red rally perimeter pinstripe around grille
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 3;
    drawRoundedRect(ctx, 34, 68, w - 68, 68, 5);
    ctx.stroke();

    // Quad retro fluted warm round rally lamps
    const lamps: Array<[number, number]> = [
      [84, 24],
      [136, 20],
      [w - 136, 20],
      [w - 84, 24],
    ];
    for (const [lx, lr] of lamps) {
      drawRoundLamp(ctx, lx, 102, lr, false, true);
      drawRoundLampEmissiveAndRough(eCtx, rCtx, lx, 102, lr, false, true);
    }

    // Outer amber corner turn indicators (isolated emissive + glossy acrylic lens)
    for (const ax of [38, w - 54]) {
      ctx.fillStyle = '#f59e0b';
      drawRoundedRect(ctx, ax, 86, 16, 32, 3);
      ctx.fill();

      drawRoundedRect(rCtx, ax, 86, 16, 32, 3);
      rCtx.fillStyle = ROUGH_LENS_GLASS;
      rCtx.fill();

      drawRoundedRect(eCtx, ax + 2, 88, 12, 28, 2);
      eCtx.fillStyle = '#ff9900';
      eCtx.fill();
    }

    // Rally badge
    ctx.fillStyle = '#facc15';
    ctx.font = '900 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('TURBO', w * 0.5, 107);

    // Lower bumper matte black rubber strip + intercooler + fog vents
    ctx.fillStyle = '#151a24';
    ctx.fillRect(0, 148, w, 16);
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fillRect(0, 148, w, 16);
    rCtx.fillRect(42, 174, w - 84, 54);

    drawIntercooler(ctx, 146, 174, 220, 52);
    drawHoneycombMesh(ctx, 42, 178, 84, 42, 8);
    drawHoneycombMesh(ctx, w - 126, 178, 84, 42, 8);
    drawTowHook(ctx, 114, 198, '#ef4444');
  } else if (carId === 'vulcan') {
    // Aggressive rectangular JDM twin-projector headlights + matte dark horizontal slatted grille
    drawHoneycombMesh(ctx, 166, 76, w - 332, 54, 10);
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fillRect(166, 76, w - 332, 54);

    ctx.fillStyle = '#1e293b';
    for (let gy = 84; gy <= 122; gy += 11) {
      ctx.fillRect(168, gy, w - 336, 3.5);
    }
    // Silver center GT emblem
    ctx.fillStyle = '#e2e8f0';
    drawRoundedRect(ctx, w * 0.5 - 24, 94, 48, 16, 3);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('V6 GT', w * 0.5, 106);

    const drawVulcanLampPair = (x: number, y: number, lw: number, lh: number, amberOnRight: boolean) => {
      drawRectHeadlight(ctx, x, y, lw, lh, amberOnRight, true);

      // Roughness: matte housing frame + ultra-glossy acrylic lens
      drawRoundedRect(rCtx, x - 3, y - 3, lw + 6, lh + 6, 5);
      rCtx.fillStyle = ROUGH_MATTE_GRILLE;
      rCtx.fill();
      drawRoundedRect(rCtx, x, y, lw, lh, 3);
      rCtx.fillStyle = ROUGH_LENS_GLASS;
      rCtx.fill();

      // Emissive: modern cool-white (#e6f4ff) twin projector optics + crisp DRL brow + amber corner
      const amberW = Math.round(lw * 0.24);
      const mainX = amberOnRight ? x : x + amberW + 2;
      const mainW = lw - amberW - 2;
      const amberX = amberOnRight ? x + mainW + 2 : x;

      // Subtle cool-white upper DRL brow bar
      eCtx.fillStyle = '#b8e0ff';
      drawRoundedRect(eCtx, mainX + 4, y + 4, mainW - 8, 5, 2);
      eCtx.fill();

      // Focused twin cool-white projector optics separated by dark divider
      const pr = lh * 0.31;
      for (const fx of [0.30, 0.72]) {
        const cx = mainX + mainW * fx;
        const cy = y + lh * 0.54;
        const pg = eCtx.createRadialGradient(cx, cy, 1.5, cx, cy, pr);
        pg.addColorStop(0.0, '#ffffff');
        pg.addColorStop(0.50, '#e6f4ff');
        pg.addColorStop(0.84, '#6eb7f0');
        pg.addColorStop(1.0, '#000000');
        eCtx.beginPath();
        eCtx.arc(cx, cy, pr, 0, Math.PI * 2);
        eCtx.fillStyle = pg;
        eCtx.fill();
      }

      // Clean dark divider between main projector & amber turn indicator
      eCtx.fillStyle = '#000000';
      eCtx.fillRect(amberOnRight ? mainX + mainW : amberX + amberW, y - 2, 3, lh + 4);

      // Amber turn indicator
      drawRoundedRect(eCtx, amberX + 2, y + 4, amberW - 4, lh - 8, 2);
      eCtx.fillStyle = '#ff9900';
      eCtx.fill();
    };

    drawVulcanLampPair(36, 74, 120, 56, false);
    drawVulcanLampPair(w - 156, 74, 120, 56, true);

    // Lower bumper aero cut + wide metallic intercooler + side brake ducts
    drawIntercooler(ctx, 132, 164, 248, 58);
    drawHoneycombMesh(ctx, 34, 172, 82, 46, 8);
    drawHoneycombMesh(ctx, w - 116, 172, 82, 46, 8);
    drawTowHook(ctx, w - 102, 196, '#f59e0b');
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fillRect(34, 164, w - 68, 58);
  } else if (carId === 'blackbird') {
    // Full-width ominous recessed matte-black muscle grille with chrome surround & hidden quad warm lamps
    drawRoundedRect(ctx, 24, 62, w - 48, 82, 6);
    ctx.fillStyle = '#07090e';
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 3;
    ctx.stroke();

    drawRoundedRect(rCtx, 24, 62, w - 48, 82, 6);
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fill();
    rCtx.strokeStyle = ROUGH_CHROME_TRIM;
    rCtx.lineWidth = 3;
    rCtx.stroke();

    // Quad retro fluted warm headlights peeking behind muscle grille
    const mLamps: Array<[number, number]> = [
      [74, 22],
      [128, 20],
      [w - 128, 20],
      [w - 74, 22],
    ];
    for (const [lx, lr] of mLamps) {
      drawRoundLamp(ctx, lx, 103, lr, true, true);
      drawRoundLampEmissiveAndRough(eCtx, rCtx, lx, 103, lr, true, true);
    }

    // Horizontal grille slats drawn OVER the recessed lamps in diffuse AND masked #000000 in emissive
    ctx.fillStyle = '#526074';
    eCtx.fillStyle = '#000000';
    for (let gy = 74; gy <= 132; gy += 11) {
      ctx.fillRect(32, gy, w - 64, 2.5);
      eCtx.fillRect(32, gy, w - 64, 2.5);
    }

    // Chrome center divider spear
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(w * 0.5 - 4, 64, 8, 78);
    rCtx.fillStyle = ROUGH_CHROME_TRIM;
    rCtx.fillRect(w * 0.5 - 4, 64, 8, 78);
    ctx.fillStyle = '#ef4444';
    ctx.font = '900 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('V8', w * 0.5, 108);

    // Heavy lower chrome blade + dark radiator chin intake
    const chr = ctx.createLinearGradient(0, 152, 0, 178);
    chr.addColorStop(0, '#f8fafc');
    chr.addColorStop(0.5, '#64748b');
    chr.addColorStop(1, '#1e293b');
    ctx.fillStyle = chr;
    ctx.fillRect(18, 154, w - 36, 20);
    rCtx.fillStyle = ROUGH_CHROME_TRIM;
    rCtx.fillRect(18, 154, w - 36, 20);

    drawIntercooler(ctx, 144, 184, 224, 44);
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fillRect(144, 184, 224, 44);
  } else if (carId === 'champs') {
    // Vintage rounded face with twin chrome-bezel fluted warm round headlights
    drawRoundLamp(ctx, 96, 98, 34, true, true);
    drawRoundLamp(ctx, w - 96, 98, 34, true, true);
    drawRoundLampEmissiveAndRough(eCtx, rCtx, 96, 98, 34, true, true);
    drawRoundLampEmissiveAndRough(eCtx, rCtx, w - 96, 98, 34, true, true);

    // Classic amber bullet turn lamps below headlights
    for (const ax of [96, w - 96]) {
      ctx.fillStyle = '#f59e0b';
      drawRoundedRect(ctx, ax - 18, 144, 36, 14, 7);
      ctx.fill();
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 2;
      ctx.stroke();

      drawRoundedRect(rCtx, ax - 18, 144, 36, 14, 7);
      rCtx.fillStyle = ROUGH_LENS_GLASS;
      rCtx.fill();

      drawRoundedRect(eCtx, ax - 14, 146, 28, 10, 5);
      eCtx.fillStyle = '#ff9900';
      eCtx.fill();
    }

    // Center vintage crest badge (non-emissive)
    ctx.fillStyle = '#be123c';
    ctx.beginPath();
    ctx.arc(w * 0.5, 92, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('53', w * 0.5, 97);

    // Lower painted chrome-trim intake pocket (actual 3D curved chrome bumper sits cleanly in front)
    drawHoneycombMesh(ctx, 168, 200, w - 336, 34, 8);
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fillRect(168, 200, w - 336, 34);
  } else if (carId === 'chrono') {
    // 80s cyberpunk wedge matte-black fascia with recessed quad rectangular sealed-beam headlamps
    drawRoundedRect(ctx, 24, 72, w - 48, 72, 4);
    ctx.fillStyle = '#0c1018';
    ctx.fill();
    drawRoundedRect(rCtx, 24, 72, w - 48, 72, 4);
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fill();

    // Horizontal brushed chrome accent lines across center grille
    ctx.fillStyle = '#64748b';
    for (let gy = 84; gy <= 132; gy += 10) {
      ctx.fillRect(172, gy, w - 344, 2.5);
    }

    // Crisp silver C-85 retro badge
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '900 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('C-85', w * 0.5, 114);

    // 4 sharp 80s rectangular sealed-beam warm headlamps with fluted vertical glass lines
    const draw80sLamp = (lx: number, lw: number) => {
      const g = ctx.createLinearGradient(lx, 82, lx, 132);
      g.addColorStop(0, '#fff7dc');
      g.addColorStop(0.42, '#fffef5');
      g.addColorStop(1, '#7a879a');
      drawRoundedRect(ctx, lx, 84, lw, 46, 2);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(15,23,42,0.24)';
      ctx.lineWidth = 1;
      for (let gx = lx + 8; gx < lx + lw - 4; gx += 8) {
        ctx.beginPath();
        ctx.moveTo(gx, 86);
        ctx.lineTo(gx, 128);
        ctx.stroke();
      }

      // Roughness: glossy fluted glass lens
      drawRoundedRect(rCtx, lx + 1, 85, lw - 2, 44, 2);
      rCtx.fillStyle = ROUGH_LENS_GLASS;
      rCtx.fill();

      // Emissive: warm #fff2cc sealed-beam parabolic glow with crisp fluted lines & black frame
      const eg = eCtx.createRadialGradient(
        lx + lw * 0.5,
        107,
        3,
        lx + lw * 0.5,
        107,
        lw * 0.54
      );
      eg.addColorStop(0.0, '#fffef2');
      eg.addColorStop(0.55, '#fff2cc');
      eg.addColorStop(0.88, '#d4aa52');
      eg.addColorStop(1.0, '#3a2c10');
      drawRoundedRect(eCtx, lx + 2, 86, lw - 4, 42, 2);
      eCtx.fillStyle = eg;
      eCtx.fill();

      eCtx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
      eCtx.lineWidth = 1;
      for (let gx = lx + 8; gx < lx + lw - 4; gx += 8) {
        eCtx.beginPath();
        eCtx.moveTo(gx, 86);
        eCtx.lineTo(gx, 128);
        eCtx.stroke();
      }
    };
    draw80sLamp(44, 54);
    draw80sLamp(106, 54);
    draw80sLamp(w - 160, 54);
    draw80sLamp(w - 98, 54);

    // Outer amber 80s side markers
    for (const ax of [28, w - 40]) {
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(ax, 92, 12, 30);
      rCtx.fillStyle = ROUGH_LENS_GLASS;
      rCtx.fillRect(ax, 92, 12, 30);
      eCtx.fillStyle = '#ff9900';
      eCtx.fillRect(ax + 1, 94, 10, 26);
    }

    // Lower matte black bumper + cyan pinstripe + intercooler intake
    ctx.fillStyle = '#141923';
    ctx.fillRect(0, 152, w, 104);
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fillRect(0, 152, w, 104);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(24, 158, w - 48, 3);
    drawIntercooler(ctx, 146, 174, 220, 52);
  } else {
    // SHADOW-2000: Razor-sharp angular LED supercar nose with DRL blades + twin cool-white projectors
    const drawAngularLed = (isRight: boolean) => {
      const traceHousing = (c: CanvasRenderingContext2D) => {
        c.beginPath();
        if (!isRight) {
          c.moveTo(32, 76);
          c.lineTo(156, 98);
          c.lineTo(148, 124);
          c.lineTo(42, 114);
        } else {
          c.moveTo(w - 32, 76);
          c.lineTo(w - 156, 98);
          c.lineTo(w - 148, 124);
          c.lineTo(w - 42, 114);
        }
        c.closePath();
      };

      ctx.save();
      traceHousing(ctx);
      ctx.fillStyle = '#090c14';
      ctx.fill();
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Glossy outer polycarbonate lens cover in roughnessMap
      rCtx.save();
      traceHousing(rCtx);
      rCtx.fillStyle = ROUGH_LENS_GLASS;
      rCtx.fill();
      rCtx.restore();

      // Sharp LED DRL blade signature (diffuse + isolated emissive)
      const drawDrlBlade = (c: CanvasRenderingContext2D, stroke: string, lw: number) => {
        c.strokeStyle = stroke;
        c.lineWidth = lw;
        c.lineCap = 'round';
        c.beginPath();
        if (!isRight) {
          c.moveTo(38, 108);
          c.lineTo(144, 118);
          c.lineTo(150, 102);
        } else {
          c.moveTo(w - 38, 108);
          c.lineTo(w - 144, 118);
          c.lineTo(w - 150, 102);
        }
        c.stroke();
      };
      drawDrlBlade(ctx, '#e6f4ff', 4);
      drawDrlBlade(eCtx, '#e6f4ff', 4.5);

      // Twin sharp cool-white projector optics inside dark cavity
      const xs = isRight ? [w - 84, w - 122] : [84, 122];
      for (const px of xs) {
        const g = ctx.createRadialGradient(px, 99, 2, px, 99, 12);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.55, '#bae6fd');
        g.addColorStop(1, 'rgba(15,23,42,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, 99, 12, 0, Math.PI * 2);
        ctx.fill();

        const eg = eCtx.createRadialGradient(px, 99, 1.5, px, 99, 11);
        eg.addColorStop(0.0, '#ffffff');
        eg.addColorStop(0.52, '#e6f4ff');
        eg.addColorStop(0.85, '#60a5fa');
        eg.addColorStop(1.0, '#000000');
        eCtx.fillStyle = eg;
        eCtx.beginPath();
        eCtx.arc(px, 99, 11, 0, Math.PI * 2);
        eCtx.fill();
      }
      ctx.restore();
    };
    drawAngularLed(false);
    drawAngularLed(true);

    // Center supercar nose intake + ruby crest (matte grille, #000000 emissive)
    drawHoneycombMesh(ctx, 174, 88, w - 348, 36, 8);
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fillRect(174, 88, w - 348, 36);

    ctx.fillStyle = '#e11d48';
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 62);
    ctx.lineTo(w * 0.5 + 14, 78);
    ctx.lineTo(w * 0.5, 84);
    ctx.lineTo(w * 0.5 - 14, 78);
    ctx.closePath();
    ctx.fill();

    // Huge race intercooler + carbon side dive ducts + ruby splitter trim
    drawIntercooler(ctx, 126, 152, 260, 66);
    drawHoneycombMesh(ctx, 28, 156, 84, 58, 8);
    drawHoneycombMesh(ctx, w - 112, 156, 84, 58, 8);
    drawTowHook(ctx, 104, 186, '#e11d48');
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fillRect(28, 152, w - 56, 70);

    ctx.fillStyle = '#e11d48';
    ctx.fillRect(16, 232, w - 32, 6);
  }

  // Lower dark splitter & bumper seam AO grounding
  const botShadow = ctx.createLinearGradient(0, h - 42, 0, h);
  botShadow.addColorStop(0, 'rgba(0,0,0,0)');
  botShadow.addColorStop(0.7, 'rgba(6,9,14,0.58)');
  botShadow.addColorStop(1, 'rgba(5,7,12,0.88)');
  ctx.fillStyle = botShadow;
  ctx.fillRect(0, h - 42, w, 42);

  // Subtle vertical bumper corner cut lines
  ctx.strokeStyle = 'rgba(8, 11, 18, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(18, 56);
  ctx.lineTo(14, 210);
  ctx.moveTo(w - 18, 56);
  ctx.lineTo(w - 14, 210);
  ctx.stroke();

  return {
    front: finalizeCanvasTexture(canvas, false),
    frontEmissive: finalizeCanvasTexture(eCanvas, false),
    frontRoughness: finalizeLinearCanvasTexture(rCanvas, false),
  };
}

// ==================== 2. REAR TEXTURE BUNDLE (512x256: diffuse + emissive + roughness) ====================

interface RearTextureBundle {
  rear: THREE.CanvasTexture;
  rearEmissive: THREE.CanvasTexture;
  rearRoughness: THREE.CanvasTexture;
}

function drawLicensePlate(
  ctx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  spec: CarPaletteSpec
): void {
  const pw = 104;
  const ph = 38;
  const px = cx - pw * 0.5;
  const py = cy - ph * 0.5;

  ctx.save();
  // Recessed dark bumper pocket behind plate
  drawRoundedRect(ctx, px - 10, py - 6, pw + 20, ph + 12, 5);
  ctx.fillStyle = '#090d14';
  ctx.fill();

  // Matte recess + satin stamped aluminum plate in roughnessMap
  drawRoundedRect(rCtx, px - 10, py - 6, pw + 20, ph + 12, 5);
  rCtx.fillStyle = ROUGH_MATTE_GRILLE;
  rCtx.fill();
  drawRoundedRect(rCtx, px, py, pw, ph, 4);
  rCtx.fillStyle = 'rgb(112,112,112)';
  rCtx.fill();

  // Plate face
  drawRoundedRect(ctx, px, py, pw, ph, 4);
  ctx.fillStyle = spec.plateBg;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = spec.plateBorder;
  ctx.stroke();

  // Top registration header band
  ctx.fillStyle = spec.plateBorder;
  ctx.fillRect(px + 2, py + 2, pw - 4, 7);

  // Crisp arcade license plate typography
  ctx.fillStyle = spec.plateFg;
  ctx.font = '900 20px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(spec.plateText, cx, cy + 4);
  ctx.restore();
}

function drawSegmentedTaillight(
  ctx: CanvasRenderingContext2D,
  eCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  isRight: boolean
): void {
  ctx.save();
  // Dark matte housing border
  drawRoundedRect(ctx, x - 3, y - 3, w + 6, h + 6, 5);
  ctx.fillStyle = '#080b12';
  ctx.fill();

  drawRoundedRect(rCtx, x - 3, y - 3, w + 6, h + 6, 5);
  rCtx.fillStyle = ROUGH_MATTE_GRILLE;
  rCtx.fill();

  // Outer amber turn signal (outer 22%), inner reverse (20%), main red brake/running block
  const ambW = Math.round(w * 0.22);
  const revW = Math.round(w * 0.20);
  const redW = w - ambW - revW - 4;

  const ambX = isRight ? x + w - ambW : x;
  const revX = isRight ? x : x + w - revW;
  const redX = isRight ? x + revW + 2 : x + ambW + 2;

  // Glossy acrylic lens roughness on all three optical chambers
  drawRoundedRect(rCtx, redX, y, redW, h, 3);
  rCtx.fillStyle = ROUGH_LENS_GLASS;
  rCtx.fill();
  drawRoundedRect(rCtx, ambX, y, ambW, h, 3);
  rCtx.fill();
  drawRoundedRect(rCtx, revX, y, revW, h, 3);
  rCtx.fill();

  // Diffuse: Red brake/running chamber
  const rg = ctx.createLinearGradient(redX, y, redX, y + h);
  rg.addColorStop(0, '#ff4d6d');
  rg.addColorStop(0.45, '#e11d48');
  rg.addColorStop(1, '#881337');
  drawRoundedRect(ctx, redX, y, redW, h, 3);
  ctx.fillStyle = rg;
  ctx.fill();

  // Inner bright bulb reflector bar
  ctx.fillStyle = 'rgba(255, 228, 230, 0.42)';
  ctx.fillRect(redX + 4, y + h * 0.34, redW - 8, h * 0.28);

  // Emissive: Segmented crimson brake/tail chamber with dark internal horizontal dividers
  const erg = eCtx.createLinearGradient(redX, y, redX, y + h);
  erg.addColorStop(0, '#ff2640');
  erg.addColorStop(0.5, '#ff556c');
  erg.addColorStop(1, '#cc142c');
  drawRoundedRect(eCtx, redX + 2, y + 2, redW - 4, h - 4, 2);
  eCtx.fillStyle = erg;
  eCtx.fill();

  // Crisp #000000 lens divider flutes inside emissive red chamber
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(redX + 1, y + h * 0.48, redW - 2, 2.5);
  eCtx.fillRect(redX + redW * 0.5 - 1.5, y + 1, 3, h - 2);

  // Diffuse + soft Emissive: Amber turn indicator (unlit reverse stays #000000 in emissive)
  const ag = ctx.createLinearGradient(ambX, y, ambX, y + h);
  ag.addColorStop(0, '#fde047');
  ag.addColorStop(0.5, '#f59e0b');
  ag.addColorStop(1, '#92400e');
  drawRoundedRect(ctx, ambX, y, ambW, h, 3);
  ctx.fillStyle = ag;
  ctx.fill();

  drawRoundedRect(eCtx, ambX + 3, y + 4, ambW - 6, h - 8, 2);
  eCtx.fillStyle = '#7a3f00';
  eCtx.fill();

  // Diffuse: White reverse lamp (strictly non-emissive while driving forward)
  const wg = ctx.createLinearGradient(revX, y, revX, y + h);
  wg.addColorStop(0, '#ffffff');
  wg.addColorStop(0.6, '#cbd5e1');
  wg.addColorStop(1, '#64748b');
  drawRoundedRect(ctx, revX, y, revW, h, 3);
  ctx.fillStyle = wg;
  ctx.fill();

  // Subtle plastic lens grid flutes in diffuse
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.34)';
  ctx.lineWidth = 1;
  for (let ly = y + 7; ly < y + h - 4; ly += 7) {
    ctx.beginPath();
    ctx.moveTo(x + 2, ly);
    ctx.lineTo(x + w - 2, ly);
    ctx.stroke();
  }
  ctx.restore();
}

function buildRearTextureBundle(carId: PlayableVehicleId): RearTextureBundle {
  const spec = CAR_SPECS[carId];
  const w = 512;
  const h = 256;
  const [canvas, ctx] = makeCanvas(w, h);
  const [eCanvas, eCtx] = makeCanvas(w, h);
  const [rCanvas, rCtx] = makeCanvas(w, h);

  // Surgical optical isolation: emissive starts 100% absolute #000000
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  // Roughness starts at bodywork paint roughness
  rCtx.fillStyle = grayByte(spec.bodyRoughnessByte);
  rCtx.fillRect(0, 0, w, h);

  // Vertical automotive paint gradient
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, spec.lightHex);
  bg.addColorStop(0.28, spec.baseHex);
  bg.addColorStop(0.68, spec.midDarkHex);
  bg.addColorStop(1, spec.deepHex);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  if (carId === 'chrono') {
    drawBrushedSteelGrain(ctx, w, h, true);
  } else if (carId === 'shadow') {
    drawCarbonWeave(ctx, 0, 0, w, h, 0.16);
  }

  // Racing stripes on upper rear deck (Torino & Champs-53)
  if (carId === 'torino') {
    ctx.fillStyle = '#141821';
    ctx.fillRect(w * 0.5 - 32, 0, 22, 60);
    ctx.fillRect(w * 0.5 + 10, 0, 22, 60);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(w * 0.5 - 37, 0, 4, 60);
    ctx.fillRect(w * 0.5 + 33, 0, 4, 60);
  } else if (carId === 'champs') {
    ctx.fillStyle = '#131d33';
    ctx.fillRect(w * 0.5 - 34, 0, 24, h);
    ctx.fillRect(w * 0.5 + 10, 0, 24, h);
    ctx.fillStyle = '#be123c';
    ctx.fillRect(w * 0.5 - 40, 0, 4, h);
    ctx.fillRect(w * 0.5 + 36, 0, 4, h);
  }

  // Trunk lid shut seam
  ctx.strokeStyle = 'rgba(8, 11, 18, 0.72)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(46, 16);
  ctx.lineTo(46, 152);
  ctx.lineTo(w - 46, 152);
  ctx.lineTo(w - 46, 16);
  ctx.stroke();

  // ---- MODEL-SPECIFIC REAR TAILLIGHTS + SEGMENTED EMISSIVE & ROUGHNESS ----
  if (carId === 'torino') {
    // Dark matte full-width hatch garnish connecting classic rally clusters
    drawRoundedRect(ctx, 26, 62, w - 52, 74, 5);
    ctx.fillStyle = '#131822';
    ctx.fill();
    drawRoundedRect(rCtx, 26, 62, w - 52, 74, 5);
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fill();

    drawSegmentedTaillight(ctx, eCtx, rCtx, 36, 72, 146, 52, false);
    drawSegmentedTaillight(ctx, eCtx, rCtx, w - 182, 72, 146, 52, true);
    drawLicensePlate(ctx, rCtx, w * 0.5, 102, spec);

    // Lower matte black rally bumper + twin diffuser vents
    ctx.fillStyle = '#151a24';
    ctx.fillRect(0, 160, w, 96);
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fillRect(0, 160, w, 96);
    drawHoneycombMesh(ctx, 48, 186, 118, 40, 8);
    drawHoneycombMesh(ctx, w - 166, 186, 118, 40, 8);
  } else if (carId === 'vulcan') {
    // Smoked matte center band + 4 sharp JDM AFTERBURNER rings (dark #000000 center + razor-sharp glowing red ring)
    drawRoundedRect(ctx, 26, 62, w - 52, 76, 6);
    ctx.fillStyle = '#0e1422';
    ctx.fill();
    drawRoundedRect(rCtx, 26, 62, w - 52, 76, 6);
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fill();

    const drawAfterburnerRing = (cx: number, cy: number, r: number) => {
      // Matte outer recessed pocket
      ctx.beginPath();
      ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
      ctx.fillStyle = '#070a10';
      ctx.fill();

      // Glossy acrylic lens surface in roughnessMap
      rCtx.beginPath();
      rCtx.arc(cx, cy, r + 1, 0, Math.PI * 2);
      rCtx.fillStyle = ROUGH_LENS_GLASS;
      rCtx.fill();

      // Diffuse: Deep ruby lens with dark inner center & bright crimson afterburner ring
      const g = ctx.createRadialGradient(cx, cy, r * 0.12, cx, cy, r);
      g.addColorStop(0.0, '#18050b');
      g.addColorStop(0.46, '#280710');
      g.addColorStop(0.66, '#e11d48');
      g.addColorStop(0.84, '#ff4d6d');
      g.addColorStop(0.96, '#881337');
      g.addColorStop(1.0, '#090c12');
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();

      // Emissive: STRICT dark #000000 center core + sharp glowing red afterburner ring!
      eCtx.save();
      eCtx.beginPath();
      eCtx.arc(cx, cy, r * 0.74, 0, Math.PI * 2);
      eCtx.strokeStyle = '#ff1c3c';
      eCtx.lineWidth = r * 0.34;
      eCtx.stroke();

      eCtx.beginPath();
      eCtx.arc(cx, cy, r * 0.74, 0, Math.PI * 2);
      eCtx.strokeStyle = '#ff7b8f';
      eCtx.lineWidth = r * 0.11;
      eCtx.stroke();

      // Guarantee sharp #000000 inner core
      eCtx.beginPath();
      eCtx.arc(cx, cy, r * 0.46, 0, Math.PI * 2);
      eCtx.fillStyle = '#000000';
      eCtx.fill();
      eCtx.restore();
    };
    drawAfterburnerRing(84, 100, 26);
    drawAfterburnerRing(148, 100, 23);
    drawAfterburnerRing(w - 148, 100, 23);
    drawAfterburnerRing(w - 84, 100, 26);

    // Amber outer corners + unlit white reverse squares
    for (const ax of [34, w - 50]) {
      ctx.fillStyle = '#f59e0b';
      drawRoundedRect(ctx, ax, 82, 16, 36, 3);
      ctx.fill();
      drawRoundedRect(rCtx, ax, 82, 16, 36, 3);
      rCtx.fillStyle = ROUGH_LENS_GLASS;
      rCtx.fill();
      drawRoundedRect(eCtx, ax + 3, 86, 10, 28, 2);
      eCtx.fillStyle = '#804400';
      eCtx.fill();
    }
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(182, 86, 16, 26);
    ctx.fillRect(w - 198, 86, 16, 26);
    rCtx.fillStyle = ROUGH_LENS_GLASS;
    rCtx.fillRect(182, 86, 16, 26);
    rCtx.fillRect(w - 198, 86, 16, 26);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '900 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('VULCAN V6', w * 0.5, 104);

    drawLicensePlate(ctx, rCtx, w * 0.5, 174, spec);
  } else if (carId === 'blackbird') {
    // Full-width recessed matte-black muscle taillight panel with chrome surround
    drawRoundedRect(ctx, 24, 62, w - 48, 74, 5);
    ctx.fillStyle = '#090b10';
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 3;
    ctx.stroke();

    drawRoundedRect(rCtx, 24, 62, w - 48, 74, 5);
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fill();
    rCtx.strokeStyle = ROUGH_CHROME_TRIM;
    rCtx.lineWidth = 3;
    rCtx.stroke();

    // 6 segmented glowing crimson muscle taillight bars with dark #000000 dividers
    const bars = [44, 102, 160, w - 208, w - 150, w - 92];
    for (const bx of bars) {
      const g = ctx.createLinearGradient(bx, 76, bx, 122);
      g.addColorStop(0, '#ff4d6d');
      g.addColorStop(0.5, '#dc2626');
      g.addColorStop(1, '#7f1d1d');
      drawRoundedRect(ctx, bx, 76, 48, 46, 3);
      ctx.fillStyle = g;
      ctx.fill();

      drawRoundedRect(rCtx, bx, 76, 48, 46, 3);
      rCtx.fillStyle = ROUGH_LENS_GLASS;
      rCtx.fill();

      const eg = eCtx.createLinearGradient(bx, 78, bx, 120);
      eg.addColorStop(0, '#ff2038');
      eg.addColorStop(0.5, '#ff5c72');
      eg.addColorStop(1, '#c81428');
      drawRoundedRect(eCtx, bx + 2, 78, 44, 42, 2);
      eCtx.fillStyle = eg;
      eCtx.fill();

      // Subtle retro horizontal lens divider flute inside bar
      eCtx.fillStyle = '#000000';
      eCtx.fillRect(bx + 2, 98, 44, 2.5);
    }

    // White reverse bars flanking center (non-emissive)
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(220, 86, 20, 26);
    ctx.fillRect(w - 240, 86, 20, 26);
    rCtx.fillStyle = ROUGH_LENS_GLASS;
    rCtx.fillRect(220, 86, 20, 26);
    rCtx.fillRect(w - 240, 86, 20, 26);

    // Chrome blade bumper + plate
    const chr = ctx.createLinearGradient(0, 152, 0, 174);
    chr.addColorStop(0, '#f8fafc');
    chr.addColorStop(0.5, '#64748b');
    chr.addColorStop(1, '#1e293b');
    ctx.fillStyle = chr;
    ctx.fillRect(20, 152, w - 40, 20);
    rCtx.fillStyle = ROUGH_CHROME_TRIM;
    rCtx.fillRect(20, 152, w - 40, 20);
    drawLicensePlate(ctx, rCtx, w * 0.5, 198, spec);
  } else if (carId === 'champs') {
    // Classic rounded chrome-bezel oval taillights + rear air-cooled engine grille
    for (const side of [-1, 1]) {
      const cx = w * 0.5 + side * 164;
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, 102, 24, 34, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#e2e8f0';
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx, 102, 19, 29, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#dc2626';
      ctx.fill();
      // Amber upper sector
      ctx.beginPath();
      ctx.ellipse(cx, 88, 15, 11, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();
      ctx.restore();

      // Roughness: chrome bezel + glossy glass oval lens
      rCtx.beginPath();
      rCtx.ellipse(cx, 102, 24, 34, 0, 0, Math.PI * 2);
      rCtx.fillStyle = ROUGH_CHROME_TRIM;
      rCtx.fill();
      rCtx.beginPath();
      rCtx.ellipse(cx, 102, 19, 29, 0, 0, Math.PI * 2);
      rCtx.fillStyle = ROUGH_LENS_GLASS;
      rCtx.fill();

      // Emissive: crimson lower lens + warm amber upper sector (chrome bezel strictly #000000)
      eCtx.beginPath();
      eCtx.ellipse(cx, 106, 17, 23, 0, 0, Math.PI * 2);
      eCtx.fillStyle = '#ff223a';
      eCtx.fill();
      eCtx.beginPath();
      eCtx.ellipse(cx, 88, 14, 9, 0, 0, Math.PI * 2);
      eCtx.fillStyle = '#b36200';
      eCtx.fill();
      // Dark horizontal optical divider between amber and red sectors
      eCtx.fillStyle = '#000000';
      eCtx.fillRect(cx - 19, 96, 38, 2.5);
    }

    // Air-cooled horizontal slats on rear deck (matte, non-emissive)
    ctx.fillStyle = '#111827';
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    for (let sy = 26; sy <= 62; sy += 9) {
      drawRoundedRect(ctx, w * 0.5 - 78, sy, 156, 5, 2);
      ctx.fill();
      drawRoundedRect(rCtx, w * 0.5 - 78, sy, 156, 5, 2);
      rCtx.fill();
    }
    drawLicensePlate(ctx, rCtx, w * 0.5, 118, spec);
  } else if (carId === 'chrono') {
    // Iconic 80s grid matrix full-width taillight cluster (DeLorean style)
    drawRoundedRect(ctx, 22, 62, w - 44, 78, 4);
    ctx.fillStyle = '#090d14';
    ctx.fill();
    drawRoundedRect(rCtx, 22, 62, w - 44, 78, 4);
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fill();

    // Grid blocks: outer amber, inner crimson blocks, lower white reverse — strict #000000 matrix grid dividers
    const cols = 10;
    const blockW = (w - 68) / cols;
    for (let c = 0; c < cols; c++) {
      const bx = 34 + c * blockW + 2;
      const bw = blockW - 4;
      const isOuter = c === 0 || c === cols - 1;
      const isCenter = c === 4 || c === 5;
      // Top row
      ctx.fillStyle = isOuter ? '#f59e0b' : isCenter ? '#1e293b' : '#f43f5e';
      ctx.fillRect(bx, 72, bw, 26);
      // Bottom row
      ctx.fillStyle = isOuter ? '#d97706' : isCenter ? '#e2e8f0' : '#be123c';
      ctx.fillRect(bx, 102, bw, 26);

      // Glossy acrylic lens blocks (except center matte badge)
      if (!isCenter) {
        rCtx.fillStyle = ROUGH_LENS_GLASS;
        rCtx.fillRect(bx, 72, bw, 26);
        rCtx.fillRect(bx, 102, bw, 26);

        // Emissive isolated strictly inside each block (inset 2px for crisp #000000 grid dividers)
        eCtx.fillStyle = isOuter ? '#cc7700' : '#ff2442';
        eCtx.fillRect(bx + 2, 74, bw - 4, 22);
        eCtx.fillStyle = isOuter ? '#995500' : '#df1634';
        eCtx.fillRect(bx + 2, 104, bw - 4, 22);
      } else {
        // Lower white reverse blocks stay glossy non-emissive
        rCtx.fillStyle = ROUGH_LENS_GLASS;
        rCtx.fillRect(bx, 102, bw, 26);
      }
    }

    // Retro silver typography in dark center
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '900 12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('CHRONO', w * 0.5, 89);

    ctx.fillStyle = '#151a24';
    ctx.fillRect(0, 148, w, 108);
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fillRect(0, 148, w, 108);
    drawLicensePlate(ctx, rCtx, w * 0.5, 184, spec);
  } else {
    // SHADOW-2000: Razor-thin continuous full-width LED ruby light-bar + matte heat extractor meshes
    drawRoundedRect(ctx, 22, 62, w - 44, 72, 6);
    ctx.fillStyle = '#07090e';
    ctx.fill();
    drawRoundedRect(rCtx, 22, 62, w - 44, 72, 6);
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fill();

    drawHoneycombMesh(ctx, 32, 92, 136, 36, 8);
    drawHoneycombMesh(ctx, w - 168, 92, 136, 36, 8);

    // Continuous razor-thin glowing crimson LED lightbar across full tail
    const ledGrad = ctx.createLinearGradient(0, 72, 0, 86);
    ledGrad.addColorStop(0, '#ff8fa3');
    ledGrad.addColorStop(0.5, '#ff1e42');
    ledGrad.addColorStop(1, '#9f1239');
    drawRoundedRect(ctx, 30, 73, w - 60, 12, 4);
    ctx.fillStyle = ledGrad;
    ctx.fill();

    drawRoundedRect(rCtx, 30, 73, w - 60, 12, 4);
    rCtx.fillStyle = ROUGH_LENS_GLASS;
    rCtx.fill();

    // Emissive: ultra-clean continuous LED light-bar with bright hot core
    drawRoundedRect(eCtx, 30, 74, w - 60, 10, 3);
    eCtx.fillStyle = '#ff1a3a';
    eCtx.fill();
    drawRoundedRect(eCtx, 34, 77, w - 68, 4, 2);
    eCtx.fillStyle = '#ff8598';
    eCtx.fill();

    // Subtle unlit white inner reverse LED ticks
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(184, 96, 22, 8);
    ctx.fillRect(w - 206, 96, 22, 8);

    drawLicensePlate(ctx, rCtx, w * 0.5, 114, spec);

    // Aggressive multi-channel rear matte carbon diffuser
    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(24, 166, w - 48, 86);
    rCtx.fillStyle = ROUGH_MATTE_GRILLE;
    rCtx.fillRect(24, 166, w - 48, 86);
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(24, 166, w - 48, 4);
    ctx.fillStyle = '#1e293b';
    for (const fx of [88, 162, 256, 350, 424]) {
      ctx.fillRect(fx - 4, 174, 8, 76);
    }
  }

  // Lower diffuser & AO grounding gradient
  const botShadow = ctx.createLinearGradient(0, h - 52, 0, h);
  botShadow.addColorStop(0, 'rgba(0,0,0,0)');
  botShadow.addColorStop(0.65, 'rgba(6,9,14,0.56)');
  botShadow.addColorStop(1, 'rgba(4,6,10,0.92)');
  ctx.fillStyle = botShadow;
  ctx.fillRect(0, h - 52, w, 52);

  return {
    rear: finalizeCanvasTexture(canvas, false),
    rearEmissive: finalizeCanvasTexture(eCanvas, false),
    rearRoughness: finalizeLinearCanvasTexture(rCanvas, false),
  };
}

// ==================== 3. SIDE TEXTURE (512x256) ====================

function buildSideTexture(carId: PlayableVehicleId): THREE.CanvasTexture {
  const spec = CAR_SPECS[carId];
  const w = 512;
  const h = 256;
  const [canvas, ctx] = makeCanvas(w, h);

  // Baked vertical Horizon Chase / Art of Rally shading gradient with rich lower-body AO
  // Top (y=0) = beltline shoulder, Middle (y=96) = stamped crease, Bottom (y=256) = deep grounded rocker
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, spec.lightHex);
  grad.addColorStop(0.28, spec.baseHex);
  grad.addColorStop(0.36, spec.lightHex); // Crisp upper shoulder sky-bounce band
  grad.addColorStop(0.42, spec.midDarkHex); // Sculpted waist shadow underneath
  grad.addColorStop(0.70, spec.deepHex);
  grad.addColorStop(0.82, spec.rockerHex);
  grad.addColorStop(1.0, carId === 'blackbird' || carId === 'shadow' ? '#10151f' : '#080b12');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle nose & tail wrap-around baked AO so curved corners read with deep volume
  const endAoLeft = ctx.createLinearGradient(0, 0, 48, 0);
  endAoLeft.addColorStop(0, 'rgba(6, 10, 18, 0.36)');
  endAoLeft.addColorStop(1, 'rgba(6, 10, 18, 0)');
  ctx.fillStyle = endAoLeft;
  ctx.fillRect(0, 0, 48, h);

  const endAoRight = ctx.createLinearGradient(w - 48, 0, w, 0);
  endAoRight.addColorStop(0, 'rgba(6, 10, 18, 0)');
  endAoRight.addColorStop(1, 'rgba(6, 10, 18, 0.38)');
  ctx.fillStyle = endAoRight;
  ctx.fillRect(w - 48, 0, 48, h);

  // Stronger beltline crease AO for light-colored cars (Champs-53 & Chrono-85)
  if (carId === 'champs' || carId === 'chrono') {
    const lowerCurveAo = ctx.createLinearGradient(0, h * 0.56, 0, h);
    lowerCurveAo.addColorStop(0, 'rgba(12, 18, 30, 0)');
    lowerCurveAo.addColorStop(0.65, 'rgba(12, 18, 30, 0.24)');
    lowerCurveAo.addColorStop(1, 'rgba(6, 9, 15, 0.52)');
    ctx.fillStyle = lowerCurveAo;
    ctx.fillRect(0, h * 0.56, w, h * 0.44);
  }

  if (carId === 'chrono') {
    drawBrushedSteelGrain(ctx, w, h, true);
  } else if (carId === 'shadow') {
    drawCarbonWeave(ctx, 0, 176, w, 80, 0.28);
  }

  // Model-specific side graphics / rub strips / vents (pure geometric arcade styling so both flanks stay symmetrical)
  if (carId === 'torino') {
    // Classic matte-black side rub strip + red rally pinstripe
    ctx.fillStyle = '#141821';
    ctx.fillRect(28, 128, w - 56, 16);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(28, 146, w - 56, 5);
    // Lower Sega Rally diagonal speed-stripe graphic block
    ctx.fillStyle = 'rgba(20, 24, 33, 0.88)';
    ctx.fillRect(156, 176, 190, 24);
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(166, 200);
    ctx.lineTo(182, 176);
    ctx.lineTo(206, 176);
    ctx.lineTo(190, 200);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(196, 200);
    ctx.lineTo(212, 176);
    ctx.lineTo(226, 176);
    ctx.lineTo(210, 200);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#facc15';
    ctx.fillRect(232, 185, 102, 6);
  } else if (carId === 'vulcan') {
    // JDM side trim bar + front fender cooling gill
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(36, 134, w - 72, 10);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(154, 196, 200, 3);
    // Front fender vent behind front wheel
    drawRoundedRect(ctx, 144, 96, 26, 36, 4);
    ctx.fillStyle = '#090d14';
    ctx.fill();
    ctx.fillStyle = '#3567c2';
    for (let vy = 104; vy <= 122; vy += 8) {
      ctx.fillRect(148, vy, 18, 2.5);
    }
  } else if (carId === 'blackbird') {
    // Subtle satin muscle side scallop + chrome rocker spear
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.moveTo(154, 94);
    ctx.lineTo(356, 108);
    ctx.lineTo(348, 146);
    ctx.lineTo(154, 136);
    ctx.closePath();
    ctx.fill();
    // Chrome rocker accent trim
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(146, 208, 212, 6);
    // Red & chrome twin muscle fender emblem bars
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(138, 68, 24, 6);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(138, 76, 18, 3);
  } else if (carId === 'champs') {
    // Classic chrome side spear + vintage racing door roundel
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(24, 102, w - 48, 6);
    ctx.fillStyle = '#131d33';
    ctx.fillRect(24, 110, w - 48, 3);
    ctx.fillStyle = '#be123c';
    ctx.fillRect(24, 114, w - 48, 2.5);

    // Classic circular motorsport door roundel (clean emblem without mirrored digits)
    ctx.save();
    ctx.beginPath();
    ctx.arc(248, 130, 38, 0, Math.PI * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#131d33';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(248, 130, 28, 0, Math.PI * 2);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#be123c';
    ctx.stroke();
    ctx.fillStyle = '#131d33';
    ctx.fillRect(228, 124, 40, 5);
    ctx.fillStyle = '#be123c';
    ctx.fillRect(234, 132, 28, 4);
    ctx.restore();
  } else if (carId === 'chrono') {
    // Iconic thick matte-black 80s DeLorean side rub molding + cyan micro-stripe
    ctx.fillStyle = '#11151e';
    ctx.fillRect(16, 124, w - 32, 22);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(16, 146, w - 32, 3);
    // Rear quarter engine air scoop
    drawRoundedRect(ctx, 332, 62, 56, 36, 4);
    ctx.fillStyle = '#0c1018';
    ctx.fill();
    ctx.fillStyle = '#64748b';
    for (let sy = 70; sy <= 90; sy += 8) {
      ctx.fillRect(338, sy, 44, 2.5);
    }
  } else {
    // SHADOW-2000: Aggressive side intake duct + ruby-red aero rocker edge
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(142, 212, 222, 6);
    // Deep mid-engine side intake cavity
    ctx.beginPath();
    ctx.moveTo(306, 78);
    ctx.lineTo(368, 66);
    ctx.lineTo(362, 168);
    ctx.lineTo(298, 156);
    ctx.closePath();
    ctx.fillStyle = '#07090e';
    ctx.fill();
    ctx.strokeStyle = '#e11d48';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  // Crisp thin door & fender panel gaps (dark cut line + subtle bright edge)
  const doorFrontX = Math.round(w * 0.34);
  const doorRearX = Math.round(w * 0.66);
  const drawPanelLine = (x1: number, y1: number, x2: number, y2: number) => {
    ctx.strokeStyle = 'rgba(7, 10, 16, 0.78)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x1 + 1.5, y1);
    ctx.lineTo(x2 + 1.5, y2);
    ctx.stroke();
  };

  // Front door vertical gap
  drawPanelLine(doorFrontX, 12, doorFrontX - 6, 198);
  // Rear door vertical gap
  drawPanelLine(doorRearX, 12, doorRearX - 10, 198);
  // Lower door bottom horizontal seam
  drawPanelLine(doorFrontX - 6, 196, doorRearX - 10, 196);
  // Front/rear bumper cut lines
  drawPanelLine(44, 48, 40, 190);
  drawPanelLine(w - 42, 42, w - 38, 190);

  // Fuel filler cap on rear quarter panel
  ctx.strokeStyle = 'rgba(7, 10, 16, 0.72)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(w * 0.75, 58, 10, 0, Math.PI * 2);
  ctx.stroke();

  // Flush door handle (recessed pocket + chrome/dark pull bar)
  const handleX = doorRearX - 36;
  const handleY = 58;
  drawRoundedRect(ctx, handleX, handleY, 26, 11, 3);
  ctx.fillStyle = '#090c12';
  ctx.fill();
  drawRoundedRect(ctx, handleX + 3, handleY + 3, 20, 5, 2);
  ctx.fillStyle = carId === 'champs' || carId === 'blackbird' ? '#e2e8f0' : '#475569';
  ctx.fill();

  // Amber front side repeater marker & red rear reflector
  ctx.fillStyle = '#f59e0b';
  drawRoundedRect(ctx, 22, 118, 14, 7, 2);
  ctx.fill();
  ctx.fillStyle = '#ef4444';
  drawRoundedRect(ctx, w - 34, 114, 14, 7, 2);
  ctx.fill();

  // Deep shaded wheel arch recesses aligned precisely to each car's front & rear axles!
  const drawWheelArchShadow = (uCenter: number, archR: number) => {
    const cx = uCenter * w;
    const cy = h + 8;
    ctx.save();
    // Soft ambient occlusion halo around fender lip
    const ao = ctx.createRadialGradient(cx, cy, archR * 0.78, cx, cy, archR * 1.24);
    ao.addColorStop(0, 'rgba(4, 6, 10, 0.96)');
    ao.addColorStop(0.72, 'rgba(6, 9, 14, 0.85)');
    ao.addColorStop(0.84, 'rgba(8, 11, 18, 0.35)');
    ao.addColorStop(1, 'rgba(8, 11, 18, 0)');
    ctx.fillStyle = ao;
    ctx.beginPath();
    ctx.arc(cx, cy, archR * 1.24, Math.PI, Math.PI * 2);
    ctx.fill();

    // Crisp fender lip highlight arc above the dark arch
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, archR * 1.05, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();

    // Deep pitch-black wheel well interior
    ctx.fillStyle = '#05070c';
    ctx.beginPath();
    ctx.arc(cx, cy, archR * 0.92, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  drawWheelArchShadow(spec.frontAxleU, 54);
  drawWheelArchShadow(spec.rearAxleU, carId === 'blackbird' ? 60 : 56);

  return finalizeCanvasTexture(canvas, false);
}

// ==================== 4. TOP / HOOD / ROOF TEXTURE (512x512) ====================

function buildTopTexture(carId: PlayableVehicleId): THREE.CanvasTexture {
  const spec = CAR_SPECS[carId];
  const s = 512;
  const [canvas, ctx] = makeCanvas(s, s);

  // Crowned lateral shading (brighter along centerline, deeper toward outer edges for volume)
  const latGrad = ctx.createLinearGradient(0, 0, s, 0);
  latGrad.addColorStop(0.0, spec.midDarkHex);
  latGrad.addColorStop(0.18, spec.baseHex);
  latGrad.addColorStop(0.5, spec.lightHex);
  latGrad.addColorStop(0.82, spec.baseHex);
  latGrad.addColorStop(1.0, spec.midDarkHex);
  ctx.fillStyle = latGrad;
  ctx.fillRect(0, 0, s, s);

  // Subtle nose-to-tail & curved-shoulder baked AO depth (prevents flat/blown-out light paint)
  const longGrad = ctx.createLinearGradient(0, 0, 0, s);
  longGrad.addColorStop(0.0, carId === 'champs' ? 'rgba(12, 18, 30, 0.34)' : 'rgba(6, 10, 18, 0.24)');
  longGrad.addColorStop(0.14, 'rgba(0, 0, 0, 0)');
  longGrad.addColorStop(0.86, 'rgba(0, 0, 0, 0)');
  longGrad.addColorStop(1.0, carId === 'champs' ? 'rgba(12, 18, 30, 0.38)' : 'rgba(6, 10, 18, 0.28)');
  ctx.fillStyle = longGrad;
  ctx.fillRect(0, 0, s, s);

  if (carId === 'champs') {
    // Extra subtle dome-curvature AO toward fender edges so off-white #dce3ec reads richly sculpted
    const edgeAoL = ctx.createLinearGradient(0, 0, s * 0.16, 0);
    edgeAoL.addColorStop(0, 'rgba(15, 23, 42, 0.28)');
    edgeAoL.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = edgeAoL;
    ctx.fillRect(0, 0, s * 0.16, s);

    const edgeAoR = ctx.createLinearGradient(s * 0.84, 0, s, 0);
    edgeAoR.addColorStop(0, 'rgba(15, 23, 42, 0)');
    edgeAoR.addColorStop(1, 'rgba(15, 23, 42, 0.28)');
    ctx.fillStyle = edgeAoR;
    ctx.fillRect(s * 0.84, 0, s * 0.16, s);
  }

  if (carId === 'chrono') {
    drawBrushedSteelGrain(ctx, s, s, false);
  } else if (carId === 'shadow') {
    drawCarbonWeave(ctx, s * 0.28, 22, s * 0.44, s - 44, 0.26);
  }

  // Crisp hood & trunk panel shut lines (canvas top = nose, canvas bottom = tail)
  ctx.strokeStyle = 'rgba(8, 11, 18, 0.65)';
  ctx.lineWidth = 2;
  // Hood perimeter
  ctx.beginPath();
  ctx.moveTo(s * 0.16, 18);
  ctx.lineTo(s * 0.14, s * 0.34);
  ctx.lineTo(s * 0.86, s * 0.34);
  ctx.lineTo(s * 0.84, 18);
  ctx.stroke();

  // Dark recessed windshield wiper cowl vent strip at base of windshield
  drawRoundedRect(ctx, s * 0.15, s * 0.335, s * 0.70, 18, 4);
  ctx.fillStyle = '#0d111a';
  ctx.fill();
  ctx.fillStyle = 'rgba(148, 163, 184, 0.24)';
  for (let wx = s * 0.18; wx < s * 0.82; wx += 14) {
    ctx.fillRect(wx, s * 0.343, 8, 5);
  }

  // Roof side rain-gutter seams
  ctx.strokeStyle = 'rgba(8, 11, 18, 0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(s * 0.22, s * 0.44);
  ctx.lineTo(s * 0.22, s * 0.76);
  ctx.moveTo(s * 0.78, s * 0.44);
  ctx.lineTo(s * 0.78, s * 0.76);
  ctx.stroke();

  // Rear deck / trunk seam
  ctx.strokeStyle = 'rgba(8, 11, 18, 0.62)';
  ctx.beginPath();
  ctx.moveTo(s * 0.16, s * 0.80);
  ctx.lineTo(s * 0.18, s - 16);
  ctx.moveTo(s * 0.84, s * 0.80);
  ctx.lineTo(s * 0.82, s - 16);
  ctx.stroke();

  // ---- MODEL-SPECIFIC STRIPES, VENTS & TOP GRAPHICS ----
  const cx = s * 0.5;
  if (carId === 'torino') {
    // Dual bold matte-black rally stripes with crimson pin-lines
    ctx.fillStyle = '#141821';
    ctx.fillRect(cx - 34, 0, 24, s);
    ctx.fillRect(cx + 10, 0, 24, s);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(cx - 40, 0, 4, s);
    ctx.fillRect(cx + 36, 0, 4, s);

    // Louvered rally hood heat extractors left & right
    for (const side of [-1, 1]) {
      const vx = cx + side * 98 - 28;
      drawRoundedRect(ctx, vx, 78, 56, 62, 4);
      ctx.fillStyle = '#11151d';
      ctx.fill();
      ctx.fillStyle = '#475569';
      for (let ly = 86; ly <= 130; ly += 10) {
        ctx.fillRect(vx + 6, ly, 44, 4);
      }
    }
  } else if (carId === 'vulcan') {
    // Subtle sporty hood power-bulge creases + twin NACA hood vents
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.20)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 56, 36);
    ctx.lineTo(cx - 66, 158);
    ctx.moveTo(cx + 56, 36);
    ctx.lineTo(cx + 66, 158);
    ctx.stroke();

    for (const side of [-1, 1]) {
      const vx = cx + side * 86 - 20;
      drawRoundedRect(ctx, vx, 86, 40, 46, 4);
      ctx.fillStyle = '#090d16';
      ctx.fill();
      ctx.fillStyle = '#1d448f';
      for (let ly = 94; ly <= 122; ly += 10) {
        ctx.fillRect(vx + 5, ly, 30, 3);
      }
    }
  } else if (carId === 'blackbird') {
    // Subtle satin-charcoal twin muscle center stripes + silver hood lock pins
    ctx.fillStyle = 'rgba(12, 14, 20, 0.55)';
    ctx.fillRect(cx - 58, 0, 46, s);
    ctx.fillRect(cx + 12, 0, 46, s);
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.42)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 62, 0);
    ctx.lineTo(cx - 62, s);
    ctx.moveTo(cx + 62, 0);
    ctx.lineTo(cx + 62, s);
    ctx.stroke();

    // Chrome hood pins near front edge
    for (const px of [cx - 98, cx + 98]) {
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.arc(px, 42, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  } else if (carId === 'champs') {
    // Classic dual navy-black racing stripes + crimson pinstripes
    ctx.fillStyle = '#131d33';
    ctx.fillRect(cx - 34, 0, 24, s);
    ctx.fillRect(cx + 10, 0, 24, s);
    ctx.fillStyle = '#be123c';
    ctx.fillRect(cx - 40, 0, 4, s);
    ctx.fillRect(cx + 36, 0, 4, s);

    // Crisp vintage "53" racing roundels on hood and roof (rotated 180 deg because topUV nose is at y=0, reading upright from front!)
    const drawTopRoundel = (ry: number, r: number) => {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, ry, r, 0, Math.PI * 2);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#131d33';
      ctx.stroke();

      ctx.translate(cx, ry);
      ctx.rotate(Math.PI);
      ctx.fillStyle = '#0f172a';
      ctx.font = `900 ${Math.round(r * 1.15)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('53', 0, 2);
      ctx.restore();
    };
    drawTopRoundel(104, 44);
    drawTopRoundel(296, 40);

    // Painted rear air-cooled engine deck vents
    ctx.fillStyle = '#111827';
    for (let vy = 424; vy <= 468; vy += 10) {
      drawRoundedRect(ctx, cx - 64, vy, 128, 5, 2);
      ctx.fill();
    }
  } else if (carId === 'chrono') {
    // Crisp Giugiaro stainless hood X-creases + gullwing roof center T-seam
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.36)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 96, 26);
    ctx.lineTo(cx - 72, 162);
    ctx.moveTo(cx + 96, 26);
    ctx.lineTo(cx + 72, 162);
    // Gullwing center roof seam
    ctx.moveTo(cx, s * 0.45);
    ctx.lineTo(cx, s * 0.72);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.40)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - 93, 26);
    ctx.lineTo(cx - 69, 162);
    ctx.moveTo(cx + 93, 26);
    ctx.lineTo(cx + 69, 162);
    ctx.stroke();
  } else {
    // SHADOW-2000: Twin aggressive hood heat vents + razor ruby-red crease pin-lines
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(cx - 76, 24, 3.5, 138);
    ctx.fillRect(cx + 72.5, 24, 3.5, 138);

    // Sculpted louvered carbon hood extractors
    for (const side of [-1, 1]) {
      const vx = cx + side * 46 - 20;
      drawRoundedRect(ctx, vx, 64, 40, 72, 4);
      ctx.fillStyle = '#07090e';
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#475569';
      for (let ly = 74; ly <= 124; ly += 10) {
        ctx.fillRect(vx + 5, ly, 30, 3.5);
      }
    }

    // Rear glass engine bay inspection vents
    ctx.fillStyle = '#07090e';
    for (let vy = 416; vy <= 456; vy += 11) {
      drawRoundedRect(ctx, cx - 58, vy, 116, 6, 2);
      ctx.fill();
    }
  }

  return finalizeCanvasTexture(canvas, false);
}

// ==================== 5. OPTICAL CERAMIC FRIT GLASS + ALPHA PAIR (512x512) ====================

function getSharedGlassTexturePair(): {
  glass: THREE.CanvasTexture;
  glassAlpha: THREE.CanvasTexture;
} {
  if (sharedGlassTexture && sharedGlassAlphaTexture) {
    return { glass: sharedGlassTexture, glassAlpha: sharedGlassAlphaTexture };
  }

  const s = 512;
  const [canvas, ctx] = makeCanvas(s, s);
  const [aCanvas, aCtx] = makeCanvas(s, s);

  // 1. Base optical smoked glass color (multiplied by MeshPhysicalMaterial color: 0x0b1a2e -> deep petroleum-blue smoked tint)
  const g = ctx.createLinearGradient(0, 0, 0, s);
  g.addColorStop(0.0, '#6a87a6');
  g.addColorStop(0.24, '#a8c2dc');
  g.addColorStop(0.76, '#bdd4ec');
  g.addColorStop(1.0, '#6e89a8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);

  // AlphaMap base: translucent smoked pane (~0.76 opacity => byte 194)
  aCtx.fillStyle = 'rgb(194,194,194)';
  aCtx.fillRect(0, 0, s, s);

  // Subtle A/B/C pillar shading bands near left/right edges & upper sun-strip gradient
  const topTint = ctx.createLinearGradient(0, 0, 0, 108);
  topTint.addColorStop(0, 'rgba(6, 12, 22, 0.55)');
  topTint.addColorStop(1, 'rgba(6, 12, 22, 0)');
  ctx.fillStyle = topTint;
  ctx.fillRect(0, 0, s, 108);

  const sideShadeL = ctx.createLinearGradient(0, 0, 62, 0);
  sideShadeL.addColorStop(0, 'rgba(6, 10, 18, 0.42)');
  sideShadeL.addColorStop(1, 'rgba(6, 10, 18, 0)');
  ctx.fillStyle = sideShadeL;
  ctx.fillRect(0, 0, 62, s);

  const sideShadeR = ctx.createLinearGradient(s - 62, 0, s, 0);
  sideShadeR.addColorStop(0, 'rgba(6, 10, 18, 0)');
  sideShadeR.addColorStop(1, 'rgba(6, 10, 18, 0.42)');
  ctx.fillStyle = sideShadeR;
  ctx.fillRect(s - 62, 0, 62, s);

  // Delicate diagonal specular sheen accent complementing real PMREM HDR softbox reflections
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.beginPath();
  ctx.moveTo(96, 0);
  ctx.lineTo(176, 0);
  ctx.lineTo(52, s);
  ctx.lineTo(-24, s);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.20)';
  ctx.beginPath();
  ctx.moveTo(212, 0);
  ctx.lineTo(240, 0);
  ctx.lineTo(116, s);
  ctx.lineTo(90, s);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 2. Opaque black ceramic frit border with rounded inner corners (100% opaque in alphaMap!)
  const borderW = 30;
  const botExtra = 18; // Slightly wider lower wiper-base ceramic frit band
  const innerX = borderW;
  const innerY = borderW;
  const innerW = s - borderW * 2;
  const innerH = s - borderW * 2 - botExtra;

  // Fill outer ceramic frit border via evenodd clipping (pure #05070b on diffuse, 255 white on alphaMap)
  const paintFritPerimeter = (targetCtx: CanvasRenderingContext2D, fill: string) => {
    targetCtx.save();
    targetCtx.beginPath();
    targetCtx.rect(0, 0, s, s);
    drawRoundedRect(targetCtx, innerX, innerY, innerW, innerH, 34);
    targetCtx.fillStyle = fill;
    targetCtx.fill('evenodd');
    targetCtx.restore();
  };
  paintFritPerimeter(ctx, '#05070b');
  paintFritPerimeter(aCtx, '#ffffff');

  // 3. Smooth ceramic halftone dot-matrix transition inside the frit perimeter (3 concentric dot rows)
  const step = 10;
  for (let y = innerY - 4; y <= innerY + innerH + 4; y += step) {
    for (let x = innerX - 4; x <= innerX + innerW + 4; x += step) {
      const distL = x - innerX;
      const distR = innerX + innerW - x;
      const distT = y - innerY;
      const distB = innerY + innerH - y;
      const minDist = Math.min(distL, distR, distT, distB);
      if (minDist >= 0 && minDist <= 28) {
        const t = 1 - minDist / 28; // 1 near frit edge -> 0 into clear glass
        const dotR = 1.0 + t * 2.9;
        ctx.fillStyle = `rgba(5, 7, 11, ${(0.28 + t * 0.68).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(x, y, dotR, 0, Math.PI * 2);
        ctx.fill();

        const alphaByte = Math.round(194 + t * 61);
        aCtx.fillStyle = grayByte(alphaByte);
        aCtx.beginPath();
        aCtx.arc(x, y, dotR, 0, Math.PI * 2);
        aCtx.fill();
      }
    }
  }

  // Subtle mirror-mount frit patch at top-center of windshield/glass
  drawRoundedRect(ctx, s * 0.5 - 32, 0, 64, 52, 12);
  ctx.fillStyle = '#05070b';
  ctx.fill();
  drawRoundedRect(aCtx, s * 0.5 - 32, 0, 64, 52, 12);
  aCtx.fillStyle = '#ffffff';
  aCtx.fill();

  // Thin exterior metallic-graphite weatherseal pinstripe
  ctx.strokeStyle = 'rgba(180, 198, 220, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(5, 5, s - 10, s - 10);

  sharedGlassTexture = finalizeCanvasTexture(canvas, false);
  sharedGlassAlphaTexture = finalizeLinearCanvasTexture(aCanvas, false);
  return { glass: sharedGlassTexture, glassAlpha: sharedGlassAlphaTexture };
}

// ==================== 6. WHEEL FACE TEXTURE (256x256) ====================

function buildWheelFaceTexture(carId: PlayableVehicleId): THREE.CanvasTexture {
  const spec = CAR_SPECS[carId];
  const s = 256;
  const cx = s * 0.5;
  const cy = s * 0.5;
  const R = 122;
  const [canvas, ctx] = makeCanvas(s, s);

  // Dark tire sidewall bead background
  ctx.fillStyle = '#11151d';
  ctx.fillRect(0, 0, s, s);

  // Outer rubber shoulder shading ring
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fillStyle = '#151a24';
  ctx.fill();

  // Deep dark recessed inner wheel barrel
  const barrelR = R * 0.88;
  ctx.beginPath();
  ctx.arc(cx, cy, barrelR, 0, Math.PI * 2);
  ctx.fillStyle = '#090c12';
  ctx.fill();

  // Ventilated cross-drilled steel brake rotor (visible behind spokes!)
  if (carId !== 'champs') {
    const rotorR = R * 0.72;
    const rotorGrad = ctx.createRadialGradient(cx, cy, rotorR * 0.25, cx, cy, rotorR);
    rotorGrad.addColorStop(0, '#334155');
    rotorGrad.addColorStop(0.55, '#64748b');
    rotorGrad.addColorStop(0.85, '#94a3b8');
    rotorGrad.addColorStop(1, '#334155');
    ctx.beginPath();
    ctx.arc(cx, cy, rotorR, 0, Math.PI * 2);
    ctx.fillStyle = rotorGrad;
    ctx.fill();

    // Concentric brake pad wear rings
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.lineWidth = 1.5;
    for (const rr of [0.46, 0.56, 0.65]) {
      ctx.beginPath();
      ctx.arc(cx, cy, R * rr, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Cross-drilled cooling holes
    ctx.fillStyle = '#0b0f17';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      for (const dr of [0.48, 0.60]) {
        const hx = cx + Math.cos(a + dr * 0.3) * R * dr;
        const hy = cy + Math.sin(a + dr * 0.3) * R * dr;
        ctx.beginPath();
        ctx.arc(hx, hy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Vivid colored performance brake caliper on rear-upper quadrant
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.75, -0.58, 0.58);
    ctx.arc(cx, cy, R * 0.48, 0.58, -0.58, true);
    ctx.closePath();
    ctx.fillStyle = spec.caliperHex;
    ctx.fill();
    ctx.strokeStyle = '#090c12';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }

  // ---- BESPOKE SPOKE ARCHITECTURE PER MODEL ----
  if (carId === 'torino') {
    // Classic White 5-Spoke Rally Wheel (OZ / Speedline)
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 - Math.PI * 0.5;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(-16, -24);
      ctx.lineTo(16, -24);
      ctx.lineTo(12, -barrelR + 4);
      ctx.lineTo(-12, -barrelR + 4);
      ctx.closePath();
      ctx.fillStyle = '#f1f5f9';
      ctx.fill();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
    // Outer white rally lip
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.91, 0, Math.PI * 2);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 11;
    ctx.stroke();
  } else if (carId === 'vulcan') {
    // JDM Gunmetal-Silver Split Y-Spoke / Mesh Sport Rim
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      ctx.fillStyle = '#cbd5e1';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.5;
      // Split V-twin spokes
      for (const sgn of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(sgn * 5, -20);
        ctx.lineTo(sgn * 13, -20);
        ctx.lineTo(sgn * 25, -barrelR + 5);
        ctx.lineTo(sgn * 14, -barrelR + 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
    // Machined polished lip
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.91, 0, Math.PI * 2);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 12;
    ctx.stroke();
  } else if (carId === 'blackbird') {
    // Deep-Dish 5-Slot Classic American Muscle Wheel (Torq Thrust)
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 - Math.PI * 0.5;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      const sg = ctx.createLinearGradient(-16, 0, 16, 0);
      sg.addColorStop(0, '#334155');
      sg.addColorStop(0.5, '#64748b');
      sg.addColorStop(1, '#1e293b');
      ctx.beginPath();
      ctx.moveTo(-18, -24);
      ctx.lineTo(18, -24);
      ctx.lineTo(14, -barrelR + 6);
      ctx.lineTo(-14, -barrelR + 6);
      ctx.closePath();
      ctx.fillStyle = sg;
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
    // Thick mirror-chrome deep-dish outer lip
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.90, 0, Math.PI * 2);
    ctx.strokeStyle = '#f1f5f9';
    ctx.lineWidth = 15;
    ctx.stroke();
  } else if (carId === 'champs') {
    // Classic Vintage Steel Wheel + Polished Chrome Moon Hubcap + Whitewall Pinstripe
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.96, 0, Math.PI * 2);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.86, 0, Math.PI * 2);
    ctx.fillStyle = '#d8e0ea';
    ctx.fill();

    // 10 radial dark vintage cooling slots
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      drawRoundedRect(ctx, -8, -R * 0.78, 16, 22, 6);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
      ctx.restore();
    }

    // Polished dome chrome center hubcap
    const dome = ctx.createRadialGradient(cx - 14, cy - 16, 6, cx, cy, R * 0.50);
    dome.addColorStop(0, '#ffffff');
    dome.addColorStop(0.45, '#cbd5e1');
    dome.addColorStop(0.85, '#64748b');
    dome.addColorStop(1, '#1e293b');
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.50, 0, Math.PI * 2);
    ctx.fillStyle = dome;
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.stroke();
  } else if (carId === 'chrono') {
    // Iconic 80s Multi-Fin Brushed Alloy Aero / Turbofan Wheel (DeLorean style)
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.86, 0, Math.PI * 2);
    ctx.fillStyle = '#94a3b8';
    ctx.fill();

    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      ctx.fillStyle = '#0c111a';
      ctx.beginPath();
      ctx.moveTo(-4, -36);
      ctx.lineTo(5, -36);
      ctx.lineTo(10, -barrelR + 8);
      ctx.lineTo(-2, -barrelR + 8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Brushed outer rim + dark inner ring
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.90, 0, Math.PI * 2);
    ctx.strokeStyle = '#dbe4ee';
    ctx.lineWidth = 11;
    ctx.stroke();
  } else {
    // SHADOW-2000: Matte-Anthracite 10-Spoke Motorsport Cross-Mesh + Ruby Rim Pinstripe
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(-6, -20);
      ctx.lineTo(6, -20);
      ctx.lineTo(4.5, -barrelR + 4);
      ctx.lineTo(-4.5, -barrelR + 4);
      ctx.closePath();
      ctx.fillStyle = '#475569';
      ctx.fill();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.90, 0, Math.PI * 2);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 12;
    ctx.stroke();
    // Signature ruby motorsport time-attack rim pinstripe
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.94, 0, Math.PI * 2);
    ctx.strokeStyle = '#e11d48';
    ctx.lineWidth = 3.5;
    ctx.stroke();
  }

  // Center hub + 5 dark recessed lug nuts (all sport wheels except dome hubcap)
  if (carId !== 'champs') {
    ctx.beginPath();
    ctx.arc(cx, cy, 26, 0, Math.PI * 2);
    ctx.fillStyle = carId === 'torino' ? '#e2e8f0' : carId === 'shadow' ? '#1e293b' : '#475569';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // 5 lug nuts
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 - Math.PI * 0.5;
      const lx = cx + Math.cos(a) * 16;
      const ly = cy + Math.sin(a) * 16;
      ctx.beginPath();
      ctx.arc(lx, ly, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = '#090c12';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(lx, ly, 2.0, 0, Math.PI * 2);
      ctx.fillStyle = '#cbd5e1';
      ctx.fill();
    }

    // Center cap emblem
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.fillStyle = spec.accentHex;
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  return finalizeCanvasTexture(canvas, false);
}

// ==================== 7. TIRE TREAD TEXTURE (256x256, repeating — neutral multiplier for 0x1a1e24 vulcanized rubber) ====================

function getSharedTireTreadTexture(): THREE.CanvasTexture {
  if (sharedTireTreadTexture) return sharedTireTreadTexture;

  const s = 256;
  const [canvas, ctx] = makeCanvas(s, s);

  // Bright neutral-grayscale multiplier so tireMat ({ color: 0x1a1e24, roughness: 0.82 }) never double-darkens
  const sideGrad = ctx.createLinearGradient(0, 0, 0, s);
  sideGrad.addColorStop(0.0, '#96a0b0');
  sideGrad.addColorStop(0.20, '#cfd6e2');
  sideGrad.addColorStop(0.50, '#e2e8f2');
  sideGrad.addColorStop(0.80, '#cfd6e2');
  sideGrad.addColorStop(1.0, '#96a0b0');
  ctx.fillStyle = sideGrad;
  ctx.fillRect(0, 0, s, s);

  // Twin circumferential rain channels
  ctx.fillStyle = '#3f4756';
  ctx.fillRect(0, s * 0.36, s, 8);
  ctx.fillRect(0, s * 0.61, s, 8);

  // Directional arcade sport tread blocks
  ctx.strokeStyle = '#4c5566';
  ctx.lineWidth = 5;
  for (let x = -32; x < s + 32; x += 24) {
    // Upper shoulder chevron
    ctx.beginPath();
    ctx.moveTo(x, s * 0.14);
    ctx.lineTo(x + 14, s * 0.36);
    ctx.stroke();
    // Lower shoulder chevron
    ctx.beginPath();
    ctx.moveTo(x, s * 0.86);
    ctx.lineTo(x + 14, s * 0.64);
    ctx.stroke();
    // Center rib siping
    ctx.beginPath();
    ctx.moveTo(x + 6, s * 0.42);
    ctx.lineTo(x + 16, s * 0.58);
    ctx.stroke();
  }

  sharedTireTreadTexture = finalizeCanvasTexture(canvas, true);
  sharedTireTreadTexture.repeat.set(3, 1);
  return sharedTireTreadTexture;
}

// ==================== PUBLIC CACHED API ====================

export function getCarTextureSet(carId: PlayableVehicleId): CarTextureSet {
  const existing = textureCache.get(carId);
  if (existing) return existing;

  const frontBundle = buildFrontTextureBundle(carId);
  const rearBundle = buildRearTextureBundle(carId);
  const glassPair = getSharedGlassTexturePair();

  const set: CarTextureSet = {
    front: frontBundle.front,
    frontEmissive: frontBundle.frontEmissive,
    frontRoughness: frontBundle.frontRoughness,
    rear: rearBundle.rear,
    rearEmissive: rearBundle.rearEmissive,
    rearRoughness: rearBundle.rearRoughness,
    side: buildSideTexture(carId),
    top: buildTopTexture(carId),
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
    set.rear.dispose();
    set.rearEmissive.dispose();
    set.rearRoughness.dispose();
    set.side.dispose();
    set.top.dispose();
    set.wheelFace.dispose();
  }
  textureCache.clear();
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
}
