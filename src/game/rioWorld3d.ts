import * as THREE from 'three';
import {
  RIO_MIRANTE_END,
  RIO_MIRANTE_START,
  RIO_SECTOR_1_END,
  RIO_SECTOR_2_END,
  type RioAtmosphereSample,
} from './rioCircuit';
import {
  RIO_CURB_STEP_HEIGHT_M,
  RIO_CURB_WIDTH_M,
  RIO_SPLINE_LENGTH_METERS,
  createRioSplineFrame,
  getRioSplineGeometrySummary,
  sampleRioSplineInto,
  type RioSplineFrame,
} from './rioSpline3d';
import {
  createRioContinentalTerrain,
  createRioHorizonLandmarkSystem,
} from './rioTerrain3d';

export interface RioWorld3DOptions {
  asphaltMaterial: THREE.MeshStandardMaterial;
  maxAnisotropy?: number;
}

export interface RioTunnelRange {
  readonly id: 1 | 2;
  readonly startS: number;
  readonly endS: number;
}

export const RIO_TUNNEL_RANGES: readonly RioTunnelRange[] = [
  { id: 1, startS: 2440, endS: 2740 },
  { id: 2, startS: 6930, endS: 7210 },
];

export const RIO_BRIDGE_START_S = 5100;
export const RIO_BRIDGE_END_S = 5500;

interface FloatingPropEntry {
  mesh: THREE.Object3D;
  baseY: number;
  phase: number;
  ampY: number;
  rollAmp: number;
  pitchAmp: number;
  baseYaw: number;
}

const WORLD_STEP_M = 3.0;
const WORLD_SEGMENTS = Math.round(RIO_SPLINE_LENGTH_METERS / WORLD_STEP_M); // 2,500 exact
const WORLD_RING_COUNT = WORLD_SEGMENTS + 1; // 2,501 rings closing s=0 and s=7500

// Exact integer cycle lengths dividing 7,500 m cleanly (zero UV seam at s=0/7500)
const ASPHALT_UV_REPEAT_M = 30; // 250 exact cycles
const CURB_UV_REPEAT_M = 6; // 1,250 exact cycles
const SHOULDER_UV_REPEAT_M = 15; // 500 exact cycles
const BARRIER_UV_REPEAT_M = 15; // 500 exact cycles
const SKIRT_UV_REPEAT_M = 30; // 250 exact cycles

const OCEAN_Y = -1.35;
const OCEAN_SIZE_M = 48000; // 24,000 m half-extent radius (+50% vs 32,000 m; deep open bay & ocean horizon)

function hash01(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function getRioTunnelFactor(distanceMeters: number): number {
  const s =
    ((distanceMeters % RIO_SPLINE_LENGTH_METERS) + RIO_SPLINE_LENGTH_METERS) %
    RIO_SPLINE_LENGTH_METERS;
  for (let i = 0; i < RIO_TUNNEL_RANGES.length; i++) {
    const t = RIO_TUNNEL_RANGES[i];
    if (s >= t.startS && s <= t.endS) {
      const enter = smoothstep(t.startS, t.startS + 18, s);
      const exit = 1 - smoothstep(t.endS - 18, t.endS, s);
      return Math.min(enter, exit);
    }
  }
  return 0;
}

function isNearTunnel(s: number, padM = 22): boolean {
  for (let i = 0; i < RIO_TUNNEL_RANGES.length; i++) {
    const t = RIO_TUNNEL_RANGES[i];
    if (s >= t.startS - padM && s <= t.endS + padM) return true;
  }
  return false;
}

function isOnBridge(s: number, padM = 0): boolean {
  return s >= RIO_BRIDGE_START_S - padM && s <= RIO_BRIDGE_END_S + padM;
}

function getBridgeMask(s: number): number {
  const enter = smoothstep(RIO_BRIDGE_START_S - 18, RIO_BRIDGE_START_S + 8, s);
  const exit = 1 - smoothstep(RIO_BRIDGE_END_S - 8, RIO_BRIDGE_END_S + 18, s);
  return clamp01(enter * exit);
}

// ============================================================================
// PROCEDURAL SRGB TEXTURES (CURB ZEBRA, COPACABANA WAVES, BARRA BIKE LANE, STONE, SAND, OCEAN)
// ============================================================================

function createCurbZebraTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // 2 alternating red & off-white blocks per 6m cycle (3m per painted block)
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, 0, w, h * 0.5);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, h * 0.5, w, h * 0.5);

    // Crisp outer border accent & stone grain
    ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
    ctx.fillRect(0, 0, 8, h);
    ctx.fillRect(w - 8, 0, 8, h);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
    ctx.fillRect(0, h * 0.5 - 2, w, 4);
    ctx.fillRect(0, h - 2, w, 2);

    for (let i = 0; i < 360; i++) {
      const gx = Math.floor(hash01(i * 4.7) * w);
      const gy = Math.floor(hash01(i * 9.3) * h);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.08)';
      ctx.fillRect(gx, gy, 3, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createUrbanCurbTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Light granite concrete urban curb (#dbe2ea) with clean expansion joints
    ctx.fillStyle = '#dbe2ea';
    ctx.fillRect(0, 0, w, h);

    // Beveled outer edge highlights
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, 10, h);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.18)';
    ctx.fillRect(w - 8, 0, 8, h);

    // Expansion joint seams every 64px
    for (let y = 0; y < h; y += 64) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.32)';
      ctx.fillRect(0, y, w, 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.fillRect(0, y + 2, w, 1);
    }

    // Mineral granite grain
    for (let i = 0; i < 420; i++) {
      const gx = Math.floor(hash01(i * 3.7) * w);
      const gy = Math.floor(hash01(i * 8.9) * h);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(15, 23, 42, 0.07)' : 'rgba(255, 255, 255, 0.14)';
      ctx.fillRect(gx, gy, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createCopacabanaWaveTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Natural warm limestone cream base (#ebe6da)
    ctx.fillStyle = '#ebe6da';
    ctx.fillRect(0, 0, size, size);

    // Classic Av. Atlântica longitudinal Portuguese mosaic waves running along V (s)
    // 2 complete sinusoidal wave cycles per tile along V; combined with repeat.y = 3.75 on 15m UV = exact 2.0m/cycle
    ctx.fillStyle = '#27303c';
    const bands = 4;
    const bandW = size / bands;
    for (let b = 0; b < bands; b++) {
      const xCenter = b * bandW + bandW * 0.5;
      ctx.beginPath();
      for (let y = 0; y <= size; y += 4) {
        const x =
          xCenter + Math.sin((y / size) * Math.PI * 4) * (bandW * 0.28) - bandW * 0.21;
        if (y === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let y = size; y >= 0; y -= 4) {
        const x =
          xCenter + Math.sin((y / size) * Math.PI * 4) * (bandW * 0.28) + bandW * 0.21;
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    }

    // Subtle hand-laid Portuguese cobblestone mineral speckle
    for (let i = 0; i < 640; i++) {
      const gx = Math.floor(hash01(i * 3.1) * size);
      const gy = Math.floor(hash01(i * 7.7) * size);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 252, 245, 0.09)';
      ctx.fillRect(gx, gy, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  // 3.75 * 500 cycles = 1,875 exact integer cycles around 7,500 m (zero seam; 15m / (3.75 * 2) = 2.0m per wave cycle)
  tex.repeat.set(1.0, 3.75);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createBarraBikeLaneTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Concrete inner sidewalk + red Barra bike lane (#b91c1c) + dashed center stripe
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, size, size);

    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(18, 0, 178, size);

    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(14, 0, 6, size);
    ctx.fillRect(194, 0, 6, size);

    for (let y = 16; y < size; y += 64) {
      ctx.fillRect(104, y, 6, 34);
    }

    // Fine asphalt/paver speckle & crisp outer concrete sidewalk curb contrast
    for (let i = 0; i < 320; i++) {
      const gx = Math.floor(hash01(i * 5.3) * size);
      const gy = Math.floor(hash01(i * 2.9) * size);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
      ctx.fillRect(gx, gy, 2, 2);
    }
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0, 0, 10, size);
    ctx.fillRect(size - 10, 0, 10, size);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
    ctx.fillRect(10, 0, 3, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createStoneGuardrailTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#64748b';
    ctx.fillRect(0, 0, 256, 128);
    const rows = 4;
    const rowH = 128 / rows;
    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * 32;
      for (let x = -32; x < 288; x += 64) {
        const shade = 94 + Math.floor(hash01(r * 19 + x * 0.37) * 28);
        ctx.fillStyle = `rgb(${shade}, ${shade + 7}, ${shade + 16})`;
        ctx.fillRect(x + offset + 2, r * rowH + 2, 60, rowH - 4);
      }
    }
    ctx.fillStyle = 'rgba(20, 83, 45, 0.28)';
    ctx.fillRect(0, 96, 256, 32);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createDirtShoulderTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#4a3d31';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 1600; i++) {
      const gx = Math.floor(hash01(i * 6.1) * size);
      const gy = Math.floor(hash01(i * 11.9) * size);
      const p = hash01(i * 2.3);
      ctx.fillStyle =
        p < 0.38
          ? 'rgba(38, 30, 22, 0.55)'
          : p < 0.78
            ? 'rgba(92, 78, 63, 0.42)'
            : 'rgba(120, 113, 108, 0.35)';
      ctx.fillRect(gx, gy, p > 0.85 ? 4 : 2, p > 0.85 ? 4 : 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createSandTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f2dca0';
    ctx.fillRect(0, 0, size, size);
    // Seamless 3x3-wrapped soft tonal dune swells (zero blocky pixel rectangles)
    for (let i = 0; i < 36; i++) {
      const cx = hash01(i * 3.71 + 0.8) * size;
      const cy = hash01(i * 6.13 + 1.9) * size;
      const rad = 28 + hash01(i * 2.93) * 44;
      const col =
        i % 3 === 0
          ? 'rgba(220, 186, 114, 0.14)'
          : i % 3 === 1
            ? 'rgba(254, 245, 210, 0.16)'
            : 'rgba(232, 204, 140, 0.12)';
      for (let ox = -size; ox <= size; ox += size) {
        for (let oy = -size; oy <= size; oy += size) {
          const px = cx + ox;
          const py = cy + oy;
          if (px + rad < 0 || px - rad > size || py + rad < 0 || py - rad > size) continue;
          const grad = ctx.createRadialGradient(px, py, rad * 0.1, px, py, rad);
          grad.addColorStop(0.0, col);
          grad.addColorStop(1.0, 'rgba(242, 220, 160, 0.0)');
          ctx.fillStyle = grad;
          ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
        }
      }
    }
    // Delicate low-contrast wind-swept fine sand grain
    for (let i = 0; i < 900; i++) {
      const gx = hash01(i * 4.31) * size;
      const gy = hash01(i * 8.93) * size;
      ctx.fillStyle =
        i % 3 === 0 ? 'rgba(196, 158, 90, 0.11)' : 'rgba(255, 248, 220, 0.12)';
      ctx.beginPath();
      ctx.arc(gx, gy, 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createCoastalGrassTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#437c3d';
    ctx.fillRect(0, 0, size, size);
    // Smooth restinga sand transition on outer edge
    const grad = ctx.createLinearGradient(size * 0.62, 0, size, 0);
    grad.addColorStop(0, 'rgba(232, 212, 152, 0)');
    grad.addColorStop(1, 'rgba(232, 212, 152, 0.82)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Seamless soft organic foliage & sandy-soil dapples (no sharp rectangular speckles)
    for (let i = 0; i < 40; i++) {
      const cx = hash01(i * 5.71 + 0.5) * size;
      const cy = hash01(i * 9.37 + 1.4) * size;
      const rad = 18 + hash01(i * 3.19) * 34;
      const col =
        i % 3 === 0
          ? 'rgba(34, 96, 48, 0.16)'
          : i % 3 === 1
            ? 'rgba(116, 168, 92, 0.14)'
            : 'rgba(186, 174, 120, 0.11)';
      for (let ox = -size; ox <= size; ox += size) {
        for (let oy = -size; oy <= size; oy += size) {
          const px = cx + ox;
          const py = cy + oy;
          if (px + rad < 0 || px - rad > size || py + rad < 0 || py - rad > size) continue;
          const rg = ctx.createRadialGradient(px, py, rad * 0.08, px, py, rad);
          rg.addColorStop(0.0, col);
          rg.addColorStop(1.0, 'rgba(67, 124, 61, 0.0)');
          ctx.fillStyle = rg;
          ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
        }
      }
    }
    for (let i = 0; i < 650; i++) {
      const gx = hash01(i * 5.73) * size;
      const gy = hash01(i * 13.17) * size;
      ctx.fillStyle =
        i % 2 === 0 ? 'rgba(26, 86, 44, 0.11)' : 'rgba(148, 206, 134, 0.09)';
      ctx.beginPath();
      ctx.arc(gx, gy, 1.0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createOceanWaveTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Neutral luminance wave modulation so oceanMat.color (#050e1f) renders true nocturnal midnight-navy without losing wave detail
    ctx.fillStyle = '#c4d2e4';
    ctx.fillRect(0, 0, size, size);

    for (let r = 0; r < 16; r++) {
      const yBase = (r / 16) * size;
      ctx.strokeStyle =
        r % 3 === 0 ? 'rgba(235, 245, 255, 0.28)' : 'rgba(155, 185, 220, 0.20)';
      ctx.lineWidth = r % 3 === 0 ? 3.2 : 2.0;
      ctx.beginPath();
      for (let x = 0; x <= size; x += 8) {
        const y =
          yBase +
          Math.sin((x / size) * Math.PI * 2 + r * 0.9) * 5.5 +
          Math.cos((x / size) * Math.PI * 4 - r * 0.4) * 2.0;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    for (let i = 0; i < 420; i++) {
      const gx = Math.floor(hash01(i * 3.7) * size);
      const gy = Math.floor(hash01(i * 6.9) * size);
      ctx.fillStyle =
        i % 2 === 0 ? 'rgba(240, 248, 255, 0.18)' : 'rgba(72, 98, 134, 0.24)';
      ctx.fillRect(gx, gy, 5, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(615, 615);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createCoastalBuildingTexture(modern: boolean, variant = 0): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const w = modern ? 512 : 256;
  const h = 512;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = w;
  diffCanvas.height = h;
  const diffCtx = diffCanvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = w;
  emCanvas.height = h;
  const emCtx = emCanvas.getContext('2d');

  if (diffCtx && emCtx) {
    // Neutral-light base so InstancedMesh.setColorAt tints cleanly per building
    diffCtx.fillStyle = modern ? (variant === 0 ? '#eef2f6' : '#e6ebf0') : '#f4f1ea';
    diffCtx.fillRect(0, 0, w, h);
    emCtx.fillStyle = '#000000';
    emCtx.fillRect(0, 0, w, h);

    if (modern) {
      // Barra da Tijuca modern condo tower: two architectural variants with cool/neutral/unlit glazing (zero repetitive yellow grid)
      const cols = variant === 0 ? 12 : 10;
      const rows = variant === 0 ? 18 : 16;
      const padX = variant === 0 ? 14 : 18;
      const padY = 12;
      const cellW = (w - padX * 2) / cols;
      const cellH = (h - padY * 2) / rows;
      const seedOff = variant * 137;

      for (let r = 0; r < rows; r++) {
        const yFloor = padY + r * cellH;
        // Concrete balcony / spandrel slab + shadow under-lip
        diffCtx.fillStyle = variant === 0 ? '#f1f5f9' : '#dde3ea';
        diffCtx.fillRect(0, yFloor + cellH - 8, w, 6);
        diffCtx.fillStyle = 'rgba(15, 23, 42, 0.24)';
        diffCtx.fillRect(0, yFloor + cellH - 2, w, 3);

        for (let c = 0; c < cols; c++) {
          const wx = padX + c * cellW + 3;
          const wy = yFloor + 3;
          const ww = cellW - 6;
          const wh = cellH - 12;
          const rnd = hash01(r * 37 + c * 23 + 19 + seedOff);
          const sub = hash01(r * 13 + c * 41 + 7 + seedOff);
          let isLit = false;

          if (rnd > 0.56) {
            // ~44% warm residential / penthouse lit windows at night (organic intensity variation)
            diffCtx.fillStyle = sub > 0.5 ? '#e8dcc4' : '#d8ccb2';
            emCtx.fillStyle = sub > 0.65 ? '#ffffff' : sub > 0.30 ? '#dcd2be' : '#b8ad98';
            emCtx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
            isLit = true;
          } else if (rnd > 0.46) {
            // ~10% soft cool-white modern interior / TV room glow
            diffCtx.fillStyle = sub > 0.5 ? '#cbd5e1' : '#d8e1eb';
            emCtx.fillStyle = '#9db4cc';
            emCtx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
            isLit = true;
          } else if (rnd > 0.26) {
            // ~20% dark neutral smoked glass (unlit)
            diffCtx.fillStyle = sub > 0.5 ? '#263242' : '#2e3b4c';
          } else {
            // ~26% deep unlit midnight slate glass
            diffCtx.fillStyle = sub > 0.5 ? '#151f2e' : '#1c2838';
          }
          diffCtx.fillRect(wx, wy, ww, wh);
          // Subtle glass reflection streak on unlit bays
          if (!isLit) {
            diffCtx.fillStyle =
              rnd > 0.5 ? 'rgba(203, 213, 225, 0.15)' : 'rgba(186, 230, 253, 0.13)';
            diffCtx.fillRect(wx + 2, wy + 2, Math.max(2, ww * 0.26), wh - 4);
          }
        }
      }
      // Illuminated condominium lobby glass podium at base
      diffCtx.fillStyle = '#0f172a';
      diffCtx.fillRect(0, h - 26, w, 26);
      diffCtx.fillStyle = '#d8cbb4';
      diffCtx.fillRect(18, h - 20, w - 36, 12);
      emCtx.fillStyle = '#f2e6cf';
      emCtx.fillRect(22, h - 19, w - 44, 10);
    } else {
      // Copacabana classic residential apartment block: varandas, dark glass, commercial ground marquee
      const cols = 5;
      const rows = 13;
      const padX = 12;
      const padY = 14;
      const floorAreaH = h - 42;
      const cellW = (w - padX * 2) / cols;
      const cellH = (floorAreaH - padY) / rows;

      // Top parapet cornice accent
      diffCtx.fillStyle = 'rgba(15, 23, 42, 0.16)';
      diffCtx.fillRect(0, 0, w, 10);

      for (let r = 0; r < rows; r++) {
        const yFloor = padY + r * cellH;
        // Horizontal veranda ledge & shadow
        diffCtx.fillStyle = 'rgba(255, 255, 255, 0.65)';
        diffCtx.fillRect(6, yFloor + cellH - 8, w - 12, 4);
        diffCtx.fillStyle = 'rgba(15, 23, 42, 0.18)';
        diffCtx.fillRect(6, yFloor + cellH - 4, w - 12, 3);

        for (let c = 0; c < cols; c++) {
          const wx = padX + c * cellW + 4;
          const wy = yFloor + 3;
          const ww = cellW - 8;
          const wh = cellH - 12;
          // Daytime Copacabana: crisp dark blue-gray/graphite sky-reflecting glass (zero yellow daytime lights)
          diffCtx.fillStyle = '#1e293b';
          diffCtx.fillRect(wx, wy, ww, wh);
          // Diagonal sky reflection glint
          diffCtx.fillStyle = 'rgba(148, 163, 184, 0.28)';
          diffCtx.fillRect(wx + 2, wy + 2, Math.max(2, ww * 0.36), wh - 4);
          diffCtx.fillStyle = 'rgba(203, 213, 225, 0.18)';
          diffCtx.fillRect(wx + 2, wy + 2, ww - 4, 3);
        }
      }

      // Neutral shaded ground-floor commercial gallery (zero neon/toy-like colorful awning strips)
      diffCtx.fillStyle = '#252d38';
      diffCtx.fillRect(0, h - 38, w, 38);
      diffCtx.fillStyle = '#b8b4ab';
      diffCtx.fillRect(0, h - 41, w, 5);
      for (let s = 0; s < 4; s++) {
        const sx = 10 + s * 58;
        diffCtx.fillStyle = '#141c27';
        diffCtx.fillRect(sx + 2, h - 34, 46, 30);
        diffCtx.fillStyle = 'rgba(148, 163, 184, 0.16)';
        diffCtx.fillRect(sx + 4, h - 32, 16, 24);
        diffCtx.fillStyle = '#3b434f';
        diffCtx.fillRect(sx + 23, h - 34, 2, 30);
      }
    }
  }

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.needsUpdate = true;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.needsUpdate = true;

  return { map, emissiveMap };
}

function createCopacabanaFacadeTexture(type: 0 | 1 | 2 | 3): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = w;
  emCanvas.height = h;
  const emCtx = emCanvas.getContext('2d');

  if (ctx && emCtx) {
    emCtx.fillStyle = '#000000';
    emCtx.fillRect(0, 0, w, h);

    // Top 12 px (y = 0..12, v in [0.976..1.0]): pure matte concrete roof surface sampled by +Y roof face
    const roofColors = ['#b8b4ac', '#bfb9ad', '#9aa5ad', '#b7aa98'] as const;
    ctx.fillStyle = roofColors[type];
    ctx.fillRect(0, 0, w, 14);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
    ctx.fillRect(0, 12, w, 2);

    const stories = 10;
    const topY = 26;
    const baseY = 452;
    const floorH = (baseY - topY) / stories; // 42.6 px per story

    if (type === 0) {
      // Type 0: Modernista Brise/Concreto — light exposed concrete + continuous horizontal brise-soleil/veranda bands
      ctx.fillStyle = '#dad6cc';
      ctx.fillRect(0, 14, w, h - 14);
      // Top concrete parapet & shadow
      ctx.fillStyle = '#e4e0d7';
      ctx.fillRect(0, 14, w, 10);
      ctx.fillStyle = '#9c988e';
      ctx.fillRect(0, 24, w, 3);

      for (let f = 0; f < stories; f++) {
        const y0 = Math.round(topY + f * floorH);
        const fh = Math.round(floorH);
        // Horizontal concrete slab edge
        ctx.fillStyle = '#dfdbd1';
        ctx.fillRect(0, y0, w, 9);
        ctx.fillStyle = '#b4b0a6';
        ctx.fillRect(0, y0 + 9, w, 3);
        // Recessed shadowed veranda bay (continuous horizontal modernist opening)
        ctx.fillStyle = '#1c2633';
        ctx.fillRect(16, y0 + 12, w - 32, fh - 16);
        // Recessed apartment glazing + nocturnal lit window emissive mask (~52% lit)
        for (let b = 0; b < 4; b++) {
          const bx = 22 + b * 118;
          const litRnd = hash01(f * 29 + b * 17 + 11);
          ctx.fillStyle = '#253445';
          ctx.fillRect(bx, y0 + 14, 106, fh - 22);
          if (litRnd > 0.46) {
            const lum = litRnd > 0.80 ? '#ffffff' : litRnd > 0.62 ? '#dfd4be' : '#b2c0d2';
            emCtx.fillStyle = lum;
            emCtx.fillRect(bx + 3, y0 + 16, 100, fh - 28);
          } else {
            ctx.fillStyle = 'rgba(176, 196, 214, 0.16)';
            ctx.fillRect(bx + 3, y0 + 15, 36, fh - 26);
          }
          // Slim vertical structural mullion
          ctx.fillStyle = '#c9c5bb';
          ctx.fillRect(bx + 106, y0 + 11, 10, fh - 14);
        }
        // Horizontal concrete brise-soleil slats across upper veranda (occlude emissive cleanly)
        ctx.fillStyle = '#cfcbc1';
        ctx.fillRect(16, y0 + 15, w - 32, 3);
        ctx.fillRect(16, y0 + 21, w - 32, 2);
        emCtx.fillStyle = '#000000';
        emCtx.fillRect(16, y0 + 15, w - 32, 3);
        emCtx.fillRect(16, y0 + 21, w - 32, 2);
        // Subtle veranda guardrail parapet
        ctx.fillStyle = '#cbc7bd';
        ctx.fillRect(16, y0 + fh - 11, w - 32, 7);
        ctx.fillStyle = '#3b4450';
        ctx.fillRect(16, y0 + fh - 13, w - 32, 2);
        emCtx.fillStyle = '#000000';
        emCtx.fillRect(16, y0 + fh - 13, w - 32, 9);
      }
      // Subtle board-form concrete flank piers
      ctx.fillStyle = '#d2cec4';
      ctx.fillRect(0, topY, 16, baseY - topY);
      ctx.fillRect(w - 16, topY, 16, baseY - topY);
    } else if (type === 1) {
      // Type 1: Pastilha Clássica Copacabana — warm beige/cream mosaic tile + residential window grid
      ctx.fillStyle = '#e0d6c3';
      ctx.fillRect(0, 14, w, h - 14);
      // Subtle ceramic pastilha micro-grid texture (low contrast to avoid moiré)
      for (let ty = 16; ty < baseY; ty += 16) {
        ctx.fillStyle = (ty / 16) % 2 === 0 ? 'rgba(255,250,240,0.14)' : 'rgba(120,104,84,0.08)';
        ctx.fillRect(0, ty, w, 8);
      }
      // Classic cornice band
      ctx.fillStyle = '#ede5d6';
      ctx.fillRect(0, 14, w, 10);
      ctx.fillStyle = '#a89c88';
      ctx.fillRect(0, 24, w, 3);

      // Vertical residential pilasters dividing 4 bays
      const bayW = (w - 32) / 4;
      for (let f = 0; f < stories; f++) {
        const y0 = Math.round(topY + f * floorH);
        const fh = Math.round(floorH);
        // Thin stone stringcourse every floor
        ctx.fillStyle = '#cfc3ae';
        ctx.fillRect(0, y0 + fh - 4, w, 3);
        for (let b = 0; b < 4; b++) {
          const bx = Math.round(16 + b * bayW);
          const wx = bx + 12;
          const ww = Math.round(bayW - 24);
          const wy = y0 + 7;
          const wh = fh - 15;
          // Recessed window reveal shadow
          ctx.fillStyle = '#8b7f6c';
          ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
          // Dark slate glass + nocturnal warm residential window mask (~54% lit)
          ctx.fillStyle = '#1b2634';
          ctx.fillRect(wx, wy, ww, wh);
          const litRnd = hash01(f * 31 + b * 19 + 47);
          if (litRnd > 0.44) {
            emCtx.fillStyle = litRnd > 0.78 ? '#ffffff' : litRnd > 0.58 ? '#e2d6be' : '#b8c4d4';
            emCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
          }
          const blindSeed = ((f * 7 + b * 13) % 5) / 5;
          if (blindSeed > 0.55) {
            ctx.fillStyle = 'rgba(214, 206, 192, 0.24)';
            ctx.fillRect(wx + 2, wy + 2, ww - 4, Math.round(wh * 0.45));
          }
          ctx.fillStyle = 'rgba(165, 185, 204, 0.20)';
          ctx.fillRect(wx + 2, wy + 2, Math.round(ww * 0.34), wh - 4);
          // Crisp aluminum window mullions (3-pane carioca basculante/correr)
          ctx.fillStyle = '#c8c3b8';
          ctx.fillRect(wx + Math.round(ww * 0.33), wy, 2, wh);
          ctx.fillRect(wx + Math.round(ww * 0.66), wy, 2, wh);
          ctx.fillRect(wx, wy + Math.round(wh * 0.48), ww, 2);
          emCtx.fillStyle = '#000000';
          emCtx.fillRect(wx + Math.round(ww * 0.33), wy, 2, wh);
          emCtx.fillRect(wx + Math.round(ww * 0.66), wy, 2, wh);
          emCtx.fillRect(wx, wy + Math.round(wh * 0.48), ww, 2);
          // Cream window sill
          ctx.fillStyle = '#ece4d5';
          ctx.fillRect(wx - 3, wy + wh, ww + 6, 4);
        }
      }
      // Subtle vertical column reliefs
      ctx.fillStyle = 'rgba(244, 238, 226, 0.35)';
      for (let p = 0; p <= 4; p++) {
        ctx.fillRect(Math.round(12 + p * bayW), topY, 8, baseY - topY);
      }
    } else if (type === 2) {
      // Type 2: Torre Vidro/Alumínio — cool slate-blue spandrels + continuous greenish-dark curtain-wall glass bands
      ctx.fillStyle = '#8ca0aa';
      ctx.fillRect(0, 14, w, h - 14);
      // Brushed aluminum crown fascia
      ctx.fillStyle = '#b4c2ca';
      ctx.fillRect(0, 14, w, 10);
      ctx.fillStyle = '#536570';
      ctx.fillRect(0, 24, w, 3);

      for (let f = 0; f < stories; f++) {
        const y0 = Math.round(topY + f * floorH);
        const fh = Math.round(floorH);
        // Metallic spandrel band
        ctx.fillStyle = '#7d929d';
        ctx.fillRect(0, y0, w, 12);
        ctx.fillStyle = '#b9c6ce';
        ctx.fillRect(0, y0 + 11, w, 2);
        // Continuous greenish-dark curtain wall glass ribbon
        const gy = y0 + 13;
        const gh = fh - 15;
        ctx.fillStyle = '#18373d';
        ctx.fillRect(6, gy, w - 12, gh);
        // Nocturnal office/apartment curtain-wall illumination (~46% panes lit)
        for (let c = 0; c < 8; c++) {
          const cx = 6 + c * 62.5;
          const shade = (c + f) % 3 === 0 ? '#1f444b' : (c + f) % 3 === 1 ? '#163339' : '#234c53';
          ctx.fillStyle = shade;
          ctx.fillRect(Math.round(cx) + 2, gy + 1, 58, gh - 2);
          const litRnd = hash01(f * 37 + c * 23 + 89);
          if (litRnd > 0.52) {
            emCtx.fillStyle = litRnd > 0.80 ? '#f5ead6' : litRnd > 0.66 ? '#d4cbb8' : '#a8bfd4';
            emCtx.fillRect(Math.round(cx) + 4, gy + 3, 54, gh - 6);
          }
          ctx.fillStyle = 'rgba(176, 214, 220, 0.22)';
          ctx.fillRect(Math.round(cx) + 4, gy + 2, 22, gh - 6);
          ctx.fillStyle = 'rgba(218, 236, 240, 0.14)';
          ctx.fillRect(Math.round(cx) + 4, gy + 2, 54, 4);
        }
        // Brushed aluminum transoms
        ctx.fillStyle = '#a8b7c0';
        ctx.fillRect(0, gy + gh, w, 2);
      }
      // Crisp vertical aluminum curtain-wall mullions
      ctx.fillStyle = '#b2c0c8';
      for (let c = 0; c <= 8; c++) {
        ctx.fillRect(Math.round(5 + c * 62.5), topY, 3, baseY - topY);
      }
    } else {
      // Type 3: Art Déco / Ocre-Terracota — warm ochre/terracotta plaster + stepped horizontal friezes & rhythmic tall windows
      ctx.fillStyle = '#ccb496';
      ctx.fillRect(0, 14, w, h - 14);
      // Stepped Art Déco cornice & decorative frieze
      ctx.fillStyle = '#e0d1bb';
      ctx.fillRect(0, 14, w, 8);
      ctx.fillStyle = '#b49879';
      ctx.fillRect(0, 22, w, 4);
      ctx.fillStyle = '#e5d8c4';
      ctx.fillRect(24, 16, w - 48, 4);

      const pairW = (w - 40) / 4;
      for (let f = 0; f < stories; f++) {
        const y0 = Math.round(topY + f * floorH);
        const fh = Math.round(floorH);
        // Sculpted horizontal Art Déco molding every 2 floors
        if (f % 2 === 0) {
          ctx.fillStyle = '#dfd0ba';
          ctx.fillRect(0, y0, w, 5);
          ctx.fillStyle = '#9c8266';
          ctx.fillRect(0, y0 + 5, w, 2);
        }
        for (let b = 0; b < 4; b++) {
          const bx = Math.round(20 + b * pairW);
          // Paired tall rhythmic windows framed by warm stone surround
          ctx.fillStyle = '#e2d4bf';
          ctx.fillRect(bx + 8, y0 + 8, Math.round(pairW - 16), fh - 12);
          const subW = Math.round((pairW - 28) * 0.5);
          for (let sub = 0; sub < 2; sub++) {
            const wx = bx + 12 + sub * (subW + 4);
            const wy = y0 + 11;
            const wh = fh - 18;
            ctx.fillStyle = '#1b2430';
            ctx.fillRect(wx, wy, subW, wh);
            const litRnd = hash01(f * 41 + b * 17 + sub * 13 + 123);
            if (litRnd > 0.45) {
              emCtx.fillStyle = litRnd > 0.78 ? '#ffffff' : '#dfd2b8';
              emCtx.fillRect(wx + 2, wy + 6, subW - 4, wh - 8);
            }
            // Subtle venetian shutter upper band & slate glass reflection
            ctx.fillStyle = '#7e7567';
            ctx.fillRect(wx + 1, wy + 1, subW - 2, 5);
            ctx.fillStyle = 'rgba(170, 184, 198, 0.18)';
            ctx.fillRect(wx + 2, wy + 7, Math.max(4, Math.round(subW * 0.36)), wh - 9);
            ctx.fillStyle = '#dfd1bc';
            ctx.fillRect(wx, wy + Math.round(wh * 0.52), subW, 2);
            emCtx.fillStyle = '#000000';
            emCtx.fillRect(wx, wy + Math.round(wh * 0.52), subW, 2);
          }
        }
      }
      // Fluted Art Déco vertical edge piers
      ctx.fillStyle = '#dacab3';
      ctx.fillRect(0, topY, 16, baseY - topY);
      ctx.fillRect(w - 16, topY, 16, baseY - topY);
      ctx.fillStyle = '#a88d6e';
      ctx.fillRect(16, topY, 3, baseY - topY);
      ctx.fillRect(w - 19, topY, 3, baseY - topY);
    }

    // Ground-floor recessed commercial gallery (y = 452..512): warm nocturnal storefronts & lobbies
    ctx.fillStyle = '#b4afa6';
    ctx.fillRect(0, baseY, w, 7);
    ctx.fillStyle = '#242b34';
    ctx.fillRect(0, baseY + 7, w, h - baseY - 7);
    for (let g = 0; g < 4; g++) {
      const gx = 16 + g * 122;
      ctx.fillStyle = '#131a23';
      ctx.fillRect(gx, baseY + 12, 108, h - baseY - 16);
      if (hash01(type * 31 + g * 19 + 5) > 0.25) {
        emCtx.fillStyle = '#e8d8b8';
        emCtx.fillRect(gx + 4, baseY + 15, 100, h - baseY - 22);
      }
      ctx.fillStyle = 'rgba(156, 174, 192, 0.14)';
      ctx.fillRect(gx + 4, baseY + 15, 34, h - baseY - 22);
      ctx.fillStyle = '#3b434f';
      ctx.fillRect(gx + 53, baseY + 12, 2, h - baseY - 16);
      emCtx.fillStyle = '#000000';
      emCtx.fillRect(gx + 53, baseY + 12, 2, h - baseY - 16);
      // Neutral concrete shopfront column
      ctx.fillStyle = '#9e9a92';
      ctx.fillRect(gx + 108, baseY + 7, 14, h - baseY - 7);
    }
    ctx.fillStyle = '#9e9a92';
    ctx.fillRect(0, baseY + 7, 16, h - baseY - 7);
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 4;
  map.needsUpdate = true;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.ClampToEdgeWrapping;
  emissiveMap.anisotropy = 4;
  emissiveMap.needsUpdate = true;

  return { map, emissiveMap };
}

function createCrossStreetAsphaltTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Matte urban cross-street asphalt (X = 50..70 m entering L = -R; Y = street width 10.8..14.0 m)
    ctx.fillStyle = '#32373e';
    ctx.fillRect(0, 0, w, h);

    // Subtle aggregate mineral texture & wheel-track wear lanes
    ctx.fillStyle = 'rgba(20, 24, 29, 0.24)';
    ctx.fillRect(0, 48, w, 46);
    ctx.fillRect(0, 162, w, 46);
    for (let i = 0; i < 1100; i++) {
      const rx = ((i * 131) % 506) + 2;
      const ry = ((i * 137) % 248) + 4;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(210, 216, 224, 0.05)' : 'rgba(12, 16, 20, 0.08)';
      ctx.fillRect(rx, ry, 2, 2);
    }

    // Subtle concrete gutters flanking curbs (top & bottom edges along Y)
    ctx.fillStyle = '#5c636c';
    ctx.fillRect(0, 0, w, 12);
    ctx.fillRect(0, h - 12, w, 12);
    ctx.fillStyle = '#474d56';
    ctx.fillRect(0, 12, w, 3);
    ctx.fillRect(0, h - 15, w, 3);

    // Crisp dashed white centerline running deep into L = -R
    ctx.fillStyle = '#d3d9e0';
    for (let dx = 14; dx <= 426; dx += 44) {
      ctx.fillRect(dx, 125, 24, 6);
    }

    // Pedestrian crosswalk stripes near avenue mouth (u near 1.0 -> x = 466..498)
    ctx.fillStyle = '#cbd2da';
    for (let cy = 22; cy <= h - 34; cy += 22) {
      ctx.fillRect(466, cy, 30, 11);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createCavaleteZebraTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f97316';
    const stripeW = 28;
    for (let x = -h; x < w + h; x += stripeW * 2) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + stripeW, 0);
      ctx.lineTo(x + stripeW - h * 0.62, h);
      ctx.lineTo(x - h * 0.62, h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w - 4, h - 4);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createObrasSignTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 160;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // High-contrast Brazilian road-works orange/amber board
    ctx.fillStyle = '#f97316';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 10;
    ctx.strokeRect(7, 7, w - 14, h - 14);
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 3;
    ctx.strokeRect(14, 14, w - 28, h - 28);

    // Top hazard bar
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(20, 22, w - 40, 32);
    ctx.fillStyle = '#facc15';
    ctx.font = '900 22px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('OBRAS NA VIA', w * 0.5, 39);

    // Bold DESVIO headline
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 40px system-ui, -apple-system, sans-serif';
    ctx.fillText('DESVIO', w * 0.5, 92);

    // Directional arrow along avenue flow
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(62, 123, 98, 12);
    ctx.beginPath();
    ctx.moveTo(156, 113);
    ctx.lineTo(192, 129);
    ctx.lineTo(156, 145);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createDirectionalSignTexture(
  variant: 'copa_green' | 'barra_blue' | 'return_green'
): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const bg = variant === 'barra_blue' ? '#1d4ed8' : '#047857';
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Standard Brazilian road sign crisp white outer & inner frame
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 12;
    ctx.strokeRect(10, 10, w - 20, h - 20);

    // Subtle divider rule
    ctx.fillStyle = 'rgba(248, 250, 252, 0.35)';
    ctx.fillRect(32, 132, w - 64, 4);

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    if (variant === 'copa_green') {
      ctx.font = '900 44px system-ui, -apple-system, sans-serif';
      ctx.fillText('AV. ATLÂNTICA', 38, 76);
      ctx.font = '700 28px system-ui, -apple-system, sans-serif';
      ctx.fillText('LEME  ·  IPANEMA', 38, 186);
    } else if (variant === 'barra_blue') {
      ctx.font = '900 40px system-ui, -apple-system, sans-serif';
      ctx.fillText('AV. LÚCIO COSTA', 38, 76);
      ctx.font = '700 28px system-ui, -apple-system, sans-serif';
      ctx.fillText('BARRA  ·  RECREIO', 38, 186);
    } else {
      ctx.font = '900 42px system-ui, -apple-system, sans-serif';
      ctx.fillText('RETORNO / ACESSO', 38, 76);
      ctx.font = '700 28px system-ui, -apple-system, sans-serif';
      ctx.fillText('TRÂNSITO LOCAL', 38, 186);
    }

    // Crisp right-pointing directional arrow on the right side
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(374, 169, 60, 22);
    ctx.beginPath();
    ctx.moveTo(430, 150);
    ctx.lineTo(476, 180);
    ctx.lineTo(430, 210);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createCavaleteFrameGeometry(): THREE.BufferGeometry {
  // Standardized zebra sawhorse A-frame legs (base strictly at y = 0.00 m, top at y = 1.05 m)
  const mkLeg = (tiltX: number) => {
    const g = new THREE.BoxGeometry(0.075, 1.06, 0.065);
    g.rotateX(tiltX);
    return g;
  };
  return combineGeometries([
    { geom: mkLeg(0.24), x: -0.58, y: 0.51, z: -0.13 },
    { geom: mkLeg(-0.24), x: -0.58, y: 0.51, z: 0.13 },
    { geom: mkLeg(0.24), x: 0.58, y: 0.51, z: -0.13 },
    { geom: mkLeg(-0.24), x: 0.58, y: 0.51, z: 0.13 },
    // Lower horizontal cross brace
    { geom: new THREE.BoxGeometry(1.24, 0.07, 0.05), x: 0, y: 0.34, z: 0.18 },
    { geom: new THREE.BoxGeometry(1.24, 0.07, 0.05), x: 0, y: 0.34, z: -0.18 },
  ]);
}

function createCavaleteBoardGeometry(): THREE.BufferGeometry {
  // Horizontal zebra plank mounted near top of A-frame (1.46 m W x 0.34 m H x 0.07 m D, top = 1.05 m)
  const g = new THREE.BoxGeometry(1.46, 0.34, 0.07);
  g.translate(0, 0.88, 0);
  return g;
}

function createTrafficConeBodyGeometry(): THREE.BufferGeometry {
  // Heavy square base + tapered orange road cone (total height = 0.70 m, base strictly at y = 0.00 m)
  const base = new THREE.BoxGeometry(0.36, 0.045, 0.36);
  base.translate(0, 0.0225, 0);
  const cone = new THREE.CylinderGeometry(0.048, 0.145, 0.655, 8);
  cone.translate(0, 0.045 + 0.3275, 0);
  return combineGeometries([
    { geom: base, x: 0, y: 0, z: 0 },
    { geom: cone, x: 0, y: 0, z: 0 },
  ]);
}

function createTrafficConeCollarGeometry(): THREE.BufferGeometry {
  // Dual white reflective bands wrapped snugly around the 0.70 m traffic cone
  const lower = new THREE.CylinderGeometry(0.088, 0.104, 0.095, 8, 1, true);
  lower.translate(0, 0.34, 0);
  const upper = new THREE.CylinderGeometry(0.066, 0.079, 0.085, 8, 1, true);
  upper.translate(0, 0.505, 0);
  return combineGeometries([
    { geom: lower, x: 0, y: 0, z: 0 },
    { geom: upper, x: 0, y: 0, z: 0 },
  ]);
}

function createMedianStoneTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Clean anti-aliased light concrete median (no high-frequency dark mosaic squares or speckles that shimmer at speed)
    ctx.fillStyle = '#e5e7eb';
    ctx.fillRect(0, 0, w, h);

    // Crisp smooth light-granite beveled borders on left & right edges
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 22, h);
    ctx.fillRect(w - 22, 0, 22, h);

    // Subtle soft edge shadow line (low-frequency, smooth under mipmaps)
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(22, 0, 4, h);
    ctx.fillRect(w - 26, 0, 4, h);

    // Gentle wide concrete expansion joints every 64px
    ctx.fillStyle = 'rgba(148, 163, 184, 0.36)';
    for (let y = 0; y < h; y += 64) {
      ctx.fillRect(4, y, w - 8, 3);
    }

    // Soft central crown highlight band
    ctx.fillStyle = 'rgba(248, 250, 252, 0.35)';
    ctx.fillRect(36, 0, w - 72, h);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createCariocaMuralTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Rich geometric/abstract carioca street art mural (magenta, red, turquoise, yellow, white)
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, w, h);

    // Intersecting abstract polygonal color blocks
    const shapes = [
      { color: '#e11d48', pts: [[0, 0], [140, 0], [90, 180], [0, 140]] },
      { color: '#06b6d4', pts: [[80, 0], [240, 0], [210, 200], [70, 160]] },
      { color: '#facc15', pts: [[190, 30], [330, 0], [310, 190], [170, 150]] },
      { color: '#dc2626', pts: [[290, 0], [420, 0], [450, 210], [300, 180]] },
      { color: '#0284c7', pts: [[390, 0], [512, 0], [512, 160], [380, 220]] },
      { color: '#f59e0b', pts: [[0, 130], [130, 170], [100, 256], [0, 256]] },
      { color: '#10b981', pts: [[90, 160], [260, 170], [230, 256], [80, 256]] },
      { color: '#e11d48', pts: [[220, 170], [370, 180], [350, 256], [210, 256]] },
      { color: '#06b6d4', pts: [[340, 180], [512, 150], [512, 256], [330, 256]] },
    ];
    for (const sh of shapes) {
      ctx.fillStyle = sh.color;
      ctx.beginPath();
      ctx.moveTo(sh.pts[0][0], sh.pts[0][1]);
      for (let p = 1; p < sh.pts.length; p++) {
        ctx.lineTo(sh.pts[p][0], sh.pts[p][1]);
      }
      ctx.closePath();
      ctx.fill();
    }

    // Bold overlapping decorative circles & waves (Copacabana wave & solar discs)
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(120, 85, 42, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(260, 105, 48, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(395, 80, 36, 0, Math.PI * 2);
    ctx.fill();

    // Sharp charcoal graphic lines and geometric curves
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, 70);
    ctx.bezierCurveTo(130, 20, 240, 140, 360, 50);
    ctx.lineTo(512, 90);
    ctx.stroke();

    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 190);
    ctx.bezierCurveTo(160, 140, 300, 230, 512, 170);
    ctx.stroke();

    // White accent dots
    ctx.fillStyle = '#ffffff';
    for (let x = 30; x < 480; x += 32) {
      ctx.beginPath();
      ctx.arc(x, 135 + Math.sin(x * 0.05) * 20, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createCopacabanaPalaceTexture(): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = w;
  emCanvas.height = h;
  const emCtx = emCanvas.getContext('2d');

  if (ctx && emCtx) {
    emCtx.fillStyle = '#000000';
    emCtx.fillRect(0, 0, w, h);

    // Iconic warm white-cream neoclassical stucco (#ebe6dc)
    ctx.fillStyle = '#ebe6dc';
    ctx.fillRect(0, 0, w, h);

    // Subtle neoclassical ashlar plaster joint lines
    ctx.strokeStyle = 'rgba(176, 166, 152, 0.30)';
    ctx.lineWidth = 1;
    for (let y = 24; y < h; y += 22) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Top classical entablature & balustrade strip
    ctx.fillStyle = '#dfd8ca';
    ctx.fillRect(0, 0, w, 34);
    ctx.fillStyle = '#bfb5a4';
    ctx.fillRect(0, 34, w, 5);
    ctx.fillStyle = '#f5f1e8';
    for (let x = 8; x < w; x += 14) {
      ctx.fillRect(x, 6, 7, 22);
    }

    // 3 Grand Classical Upper Stories (tall framed windows + wrought-iron balconies + cornices)
    const upperTop = 44;
    const upperBot = 374;
    const floors = 3;
    const floorH = (upperBot - upperTop) / floors;
    const windowCols = 8;
    const colW = (w - 32) / windowCols;

    for (let f = 0; f < floors; f++) {
      const yF = upperTop + f * floorH;

      // Protruding classical string-course cornice at each floor
      ctx.fillStyle = '#f5f1e8';
      ctx.fillRect(0, yF + floorH - 10, w, 6);
      ctx.fillStyle = '#b4a998';
      ctx.fillRect(0, yF + floorH - 4, w, 4);

      // Vertical classical pilasters framing every window bay
      for (let c = 0; c <= windowCols; c++) {
        const px = 16 + c * colW - 4;
        ctx.fillStyle = '#f4efe6';
        ctx.fillRect(px, yF + 4, 8, floorH - 14);
        ctx.fillStyle = 'rgba(155, 145, 130, 0.38)';
        ctx.fillRect(px + 6, yF + 4, 2, floorH - 14);
      }

      for (let c = 0; c < windowCols; c++) {
        const wx = 16 + c * colW + 10;
        const ww = colW - 20;
        const wy = yF + 14;
        const wh = floorH - 30;

        // Classical molded surround & top lintel pediment
        ctx.fillStyle = '#f7f3eb';
        ctx.fillRect(wx - 4, wy - 5, ww + 8, 6);
        ctx.fillStyle = '#d6cebf';
        ctx.fillRect(wx - 3, wy, ww + 6, wh + 2);

        // Tall recessed dark slate-navy neoclassical glass/shutter aperture + warm suite glow (~70% lit)
        const suiteLit = hash01(f * 23 + c * 17 + 7) > 0.28;
        ctx.fillStyle = '#1b2636';
        if (f === 0) {
          ctx.beginPath();
          ctx.arc(wx + ww * 0.5, wy + ww * 0.45, ww * 0.5, Math.PI, 0);
          ctx.lineTo(wx + ww, wy + wh);
          ctx.lineTo(wx, wy + wh);
          ctx.closePath();
          ctx.fill();
          if (suiteLit) {
            emCtx.fillStyle = '#f5e7cc';
            emCtx.beginPath();
            emCtx.arc(wx + ww * 0.5, wy + ww * 0.45, ww * 0.46, Math.PI, 0);
            emCtx.lineTo(wx + ww - 2, wy + wh - 2);
            emCtx.lineTo(wx + 2, wy + wh - 2);
            emCtx.closePath();
            emCtx.fill();
          }
        } else {
          ctx.fillRect(wx, wy, ww, wh);
          if (suiteLit) {
            emCtx.fillStyle = '#f2e3c4';
            emCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
          }
        }

        // Subtle warm ivory interior drapery reflection
        ctx.fillStyle = 'rgba(226, 214, 192, 0.16)';
        ctx.fillRect(wx + 3, wy + 5, ww * 0.42, wh - 10);

        // Crisp cream French window mullions
        ctx.strokeStyle = 'rgba(235, 230, 220, 0.65)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(wx + ww * 0.5, wy);
        ctx.lineTo(wx + ww * 0.5, wy + wh);
        ctx.moveTo(wx, wy + wh * 0.36);
        ctx.lineTo(wx + ww, wy + wh * 0.36);
        ctx.moveTo(wx, wy + wh * 0.68);
        ctx.lineTo(wx + ww, wy + wh * 0.68);
        ctx.stroke();

        // Dark wrought-iron balcony railing across lower third of each French window
        const balY = wy + wh - 16;
        ctx.fillStyle = '#dfd8ca';
        ctx.fillRect(wx - 5, wy + wh - 2, ww + 10, 5);
        ctx.strokeStyle = '#232c38';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(wx - 3, balY, ww + 6, 14);
        ctx.beginPath();
        for (let bx = wx + 1; bx < wx + ww + 2; bx += 5) {
          ctx.moveTo(bx, balY);
          ctx.lineTo(bx, balY + 14);
        }
        ctx.stroke();
      }
    }

    // Grand Ground-Floor Rusticated Arcade (Warm Illuminated Grand Lobby Colonnade)
    const gfTop = upperBot;
    const gfH = h - gfTop;
    ctx.fillStyle = '#e5ded2';
    ctx.fillRect(0, gfTop, w, gfH);
    ctx.strokeStyle = 'rgba(162, 152, 138, 0.42)';
    ctx.lineWidth = 1.2;
    for (let y = gfTop + 12; y < h; y += 14) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const archCols = 8;
    const archSpan = (w - 32) / archCols;
    for (let c = 0; c < archCols; c++) {
      const ax = 16 + c * archSpan + 8;
      const aw = archSpan - 16;
      const ay = gfTop + 20;
      const ah = gfH - 22;

      // Stone arch voussoir frame
      ctx.fillStyle = '#f4efe6';
      ctx.beginPath();
      ctx.arc(ax + aw * 0.5, ay + aw * 0.5, aw * 0.5 + 4, Math.PI, 0);
      ctx.lineTo(ax + aw + 4, ay + ah);
      ctx.lineTo(ax - 4, ay + ah);
      ctx.closePath();
      ctx.fill();

      // Illuminated grand arcade opening
      ctx.fillStyle = '#182230';
      ctx.beginPath();
      ctx.arc(ax + aw * 0.5, ay + aw * 0.5, aw * 0.5, Math.PI, 0);
      ctx.lineTo(ax + aw, ay + ah);
      ctx.lineTo(ax, ay + ah);
      ctx.closePath();
      ctx.fill();

      emCtx.fillStyle = '#ffefd0';
      emCtx.beginPath();
      emCtx.arc(ax + aw * 0.5, ay + aw * 0.5, aw * 0.44, Math.PI, 0);
      emCtx.lineTo(ax + aw - 3, ay + ah - 2);
      emCtx.lineTo(ax + 3, ay + ah - 2);
      emCtx.closePath();
      emCtx.fill();

      // Discreet navy-blue & cream striped awning tucked neatly at arch springline
      const awnY = ay + aw * 0.44;
      const stripeW = aw / 5;
      for (let s = 0; s < 5; s++) {
        ctx.fillStyle = s % 2 === 0 ? '#1e3a5f' : '#ebe6dc';
        ctx.fillRect(ax + s * stripeW, awnY, stripeW + 0.5, 10);
      }
      ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
      ctx.fillRect(ax, awnY + 10, aw, 4);
      emCtx.fillStyle = '#000000';
      emCtx.fillRect(ax, awnY, aw, 14);
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 4;
  map.needsUpdate = true;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.ClampToEdgeWrapping;
  emissiveMap.anisotropy = 4;
  emissiveMap.needsUpdate = true;

  return { map, emissiveMap };
}

function createTijucaRockSlopeTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Smooth organic mineral & soil surface (zero hard-edged rectangles so Barra expanse & Tijuca slopes look natural)
    ctx.fillStyle = '#b9bcc0';
    ctx.fillRect(0, 0, size, size);

    // Macro soft radial tonal variation wrapped 3x3 for seamless tiling
    for (let i = 0; i < 38; i++) {
      const cx = hash01(i * 5.13 + 0.7) * size;
      const cy = hash01(i * 9.71 + 1.3) * size;
      const rad = 28 + hash01(i * 3.37) * 44;
      const col =
        i % 3 === 0
          ? 'rgba(128, 134, 140, 0.16)'
          : i % 3 === 1
            ? 'rgba(224, 226, 228, 0.15)'
            : 'rgba(148, 158, 132, 0.13)';
      for (let ox = -size; ox <= size; ox += size) {
        for (let oy = -size; oy <= size; oy += size) {
          const px = cx + ox;
          const py = cy + oy;
          if (px + rad < 0 || px - rad > size || py + rad < 0 || py - rad > size) continue;
          const grad = ctx.createRadialGradient(px, py, rad * 0.1, px, py, rad);
          grad.addColorStop(0.0, col);
          grad.addColorStop(1.0, 'rgba(185, 188, 192, 0.0)');
          ctx.fillStyle = grad;
          ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
        }
      }
    }

    // Mid-scale soft organic dapples
    for (let i = 0; i < 48; i++) {
      const cx = hash01(i * 4.19 + 2.1) * size;
      const cy = hash01(i * 7.83 + 3.7) * size;
      const rad = 10 + hash01(i * 2.57) * 16;
      const col = i % 2 === 0 ? 'rgba(112, 118, 124, 0.10)' : 'rgba(218, 220, 224, 0.10)';
      for (let ox = -size; ox <= size; ox += size) {
        for (let oy = -size; oy <= size; oy += size) {
          const px = cx + ox;
          const py = cy + oy;
          if (px + rad < 0 || px - rad > size || py + rad < 0 || py - rad > size) continue;
          const grad = ctx.createRadialGradient(px, py, 1, px, py, rad);
          grad.addColorStop(0.0, col);
          grad.addColorStop(1.0, 'rgba(185, 188, 192, 0.0)');
          ctx.fillStyle = grad;
          ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
        }
      }
    }

    // Very subtle low-alpha fine mineral grain
    for (let i = 0; i < 750; i++) {
      const gx = hash01(i * 6.73) * size;
      const gy = hash01(i * 11.37) * size;
      ctx.fillStyle =
        i % 2 === 0 ? 'rgba(64, 72, 82, 0.07)' : 'rgba(240, 242, 246, 0.07)';
      ctx.beginPath();
      ctx.arc(gx, gy, 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createStartFinishBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 512, 96);

    for (let x = 0; x < 512; x += 16) {
      const alt = (x / 16) % 2 === 0;
      ctx.fillStyle = alt ? '#f8fafc' : '#0f172a';
      ctx.fillRect(x, 0, 16, 14);
      ctx.fillStyle = alt ? '#0f172a' : '#f8fafc';
      ctx.fillRect(x, 82, 16, 14);
    }

    ctx.fillStyle = '#fb923c';
    ctx.fillRect(0, 14, 512, 4);
    ctx.fillStyle = '#16a34a';
    ctx.fillRect(0, 78, 512, 4);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 34px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('RIO DE JANEIRO · 7.500m', 256, 49);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createCheckeredStartLineTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cols = 16;
    const rows = 4;
    const cw = w / cols;
    const ch = h / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#0f172a';
        ctx.fillRect(c * cw, r * ch, cw, ch);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createTunnelConcreteTexture(): THREE.CanvasTexture {
  // Seamless 2-scale organic shotcrete & excavated granite surface (ZERO vertical stripes or side dado lines)
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Neutral matte shotcrete / excavated carioca rock base (lifted for mineral readability inside tunnels)
    ctx.fillStyle = '#697078';
    ctx.fillRect(0, 0, w, h);

    // Scale 1 (macro): tileable soft organic rock dampness & mineral blotches (wrapped 3x3 for seamless tiling)
    for (let i = 0; i < 42; i++) {
      const cx = hash01(i * 3.17 + 1.3) * w;
      const cy = hash01(i * 5.71 + 2.7) * h;
      const rad = 24 + hash01(i * 7.33 + 0.9) * 46;
      const tone = i % 4;
      const rgbaInner =
        tone === 0
          ? 'rgba(46, 52, 60, 0.22)'
          : tone === 1
            ? 'rgba(138, 145, 154, 0.20)'
            : tone === 2
              ? 'rgba(98, 92, 82, 0.17)'
              : 'rgba(60, 66, 74, 0.20)';
      const rgbaOuter = 'rgba(105, 112, 120, 0.0)';

      for (let ox = -w; ox <= w; ox += w) {
        for (let oy = -h; oy <= h; oy += h) {
          const px = cx + ox;
          const py = cy + oy;
          if (px + rad < 0 || px - rad > w || py + rad < 0 || py - rad > h) continue;
          const grad = ctx.createRadialGradient(px, py, rad * 0.1, px, py, rad);
          grad.addColorStop(0.0, rgbaInner);
          grad.addColorStop(1.0, rgbaOuter);
          ctx.fillStyle = grad;
          ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
        }
      }
    }

    // Soft low-contrast shotcrete trowel / rock grain patches (organic, non-directional)
    for (let i = 0; i < 64; i++) {
      const rx = hash01(i * 4.31 + 3.1) * w;
      const ry = hash01(i * 6.19 + 4.7) * h;
      const rad = 8 + hash01(i * 2.83) * 16;
      const light = i % 2 === 0;
      const col = light ? 'rgba(132, 138, 146, 0.13)' : 'rgba(28, 32, 38, 0.16)';
      for (let ox = -w; ox <= w; ox += w) {
        for (let oy = -h; oy <= h; oy += h) {
          const px = rx + ox;
          const py = ry + oy;
          if (px + rad < 0 || px - rad > w || py + rad < 0 || py - rad > h) continue;
          const grad = ctx.createRadialGradient(px, py, 1, px, py, rad);
          grad.addColorStop(0.0, col);
          grad.addColorStop(1.0, 'rgba(83, 88, 95, 0.0)');
          ctx.fillStyle = grad;
          ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
        }
      }
    }

    // Scale 2 (micro): subtle mineral aggregate & sprayed concrete grit
    for (let i = 0; i < 2200; i++) {
      const gx = Math.floor(hash01(i * 4.91 + 0.4) * w);
      const gy = Math.floor(hash01(i * 8.37 + 1.1) * h);
      const sz = i % 5 === 0 ? 2 : 1;
      ctx.fillStyle =
        i % 3 === 0
          ? 'rgba(24, 28, 34, 0.18)'
          : i % 3 === 1
            ? 'rgba(176, 182, 190, 0.13)'
            : 'rgba(116, 108, 98, 0.12)';
      ctx.fillRect(gx, gy, sz, sz);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createTunnelPortalSignTexture(label: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 512, 96);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 6;
    ctx.strokeRect(5, 5, 502, 86);
    ctx.fillStyle = '#fef3c7';
    ctx.font = '900 32px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 256, 49);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createChevronSignTexture(dir: 'left' | 'right'): THREE.CanvasTexture {
  const w = 256;
  const h = 192;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // High-contrast arcade bright yellow background with crisp black border
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, w - 14, h - 14);

    // Bold black directional chevron arrows (>> for right turn, << for left turn)
    ctx.fillStyle = '#0f172a';
    const flip = dir === 'left' ? -1 : 1;
    const drawChevron = (cx: number) => {
      const tipX = cx + flip * 34;
      const tailX = cx - flip * 34;
      const thick = 30;
      ctx.beginPath();
      ctx.moveTo(tailX, 28);
      ctx.lineTo(tailX + flip * thick, 28);
      ctx.lineTo(tipX + flip * thick * 0.35, h * 0.5);
      ctx.lineTo(tailX + flip * thick, h - 28);
      ctx.lineTo(tailX, h - 28);
      ctx.lineTo(tipX - flip * thick * 0.65, h * 0.5);
      ctx.closePath();
      ctx.fill();
    };
    drawChevron(w * 0.34);
    drawChevron(w * 0.68);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createBillboardRioTurboTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Synthwave neon sunset gradient: magenta to orange to amber
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#831843');
    grad.addColorStop(0.35, '#be185d');
    grad.addColorStop(0.7, '#ea580c');
    grad.addColorStop(1, '#facc15');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Golden solar disc
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(256, 120, 72, 0, Math.PI * 2);
    ctx.fill();

    // Dark mountain ridges & palm silhouettes at bottom
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, 180);
    ctx.lineTo(90, 130);
    ctx.lineTo(190, 175);
    ctx.lineTo(310, 120);
    ctx.lineTo(420, 165);
    ctx.lineTo(w, 140);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // Chrome/yellow border frame
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, w - 10, h - 10);

    // Arcade typography
    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('RIO DE JANEIRO SPEEDWAY', 256, 42);

    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetX = 3;
    ctx.shadowOffsetY = 4;
    ctx.font = 'italic 900 58px system-ui, sans-serif';
    ctx.fillText('RIO TURBO', 256, 115);
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;

    // Bottom banner
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(40, 202, w - 80, 32);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 16px system-ui, sans-serif';
    ctx.fillText('★ 100% ARCADE PERFORMANCE ★', 256, 223);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createBillboardBarraSunsetTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Ocean cyan to golden beach glow
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#0284c7');
    grad.addColorStop(0.5, '#06b6d4');
    grad.addColorStop(1, '#f59e0b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Graphic stylized beach wave curves
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(0, 160 + i * 22);
      ctx.bezierCurveTo(140, 120 + i * 22, 280, 200 + i * 22, w, 150 + i * 22);
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fill();
    }

    // Border
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, w - 10, h - 10);

    ctx.fillStyle = '#0f172a';
    ctx.font = '900 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('AV. LÚCIO COSTA · BARRA DA TIJUCA', 256, 45);

    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(15, 23, 42, 0.75)';
    ctx.shadowBlur = 10;
    ctx.font = 'italic 900 52px system-ui, sans-serif';
    ctx.fillText('BARRA SUNSET', 256, 116);
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(60, 195, w - 120, 36);
    ctx.fillStyle = '#fde047';
    ctx.font = '900 18px system-ui, sans-serif';
    ctx.fillText('COASTAL SPEEDWAY 2026', 256, 219);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createBillboardCopaGPTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Dark carbon background with racing red diagonal speed slashes
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(80, 0);
    ctx.lineTo(260, 0);
    ctx.lineTo(180, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.moveTo(320, 0);
    ctx.lineTo(460, 0);
    ctx.lineTo(380, h);
    ctx.lineTo(240, h);
    ctx.closePath();
    ctx.fill();

    // Checkered flag bands on top & bottom
    const checkSize = 16;
    for (let x = 0; x < w; x += checkSize) {
      const alt = (x / checkSize) % 2 === 0;
      ctx.fillStyle = alt ? '#f8fafc' : '#0f172a';
      ctx.fillRect(x, 6, checkSize, 14);
      ctx.fillRect(x, h - 20, checkSize, 14);
    }

    // Border
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, w - 8, h - 8);

    ctx.fillStyle = '#facc15';
    ctx.font = '900 20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('GRANDE PRÊMIO DO BRASIL', 256, 48);

    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
    ctx.shadowBlur = 10;
    ctx.font = 'italic 900 62px system-ui, sans-serif';
    ctx.fillText('COPA GP', 256, 122);
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 18px system-ui, sans-serif';
    ctx.fillText('CIRCUITO CARIOCA · 7.500m FASTEST LAP', 256, 185);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createNarrowingRoadSignTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 384;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Brazilian highway warning plate: vibrant yellow background + crisp black border
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 18;
    ctx.strokeRect(14, 14, w - 28, h - 28);

    // Lane-narrowing pictogram (center-top)
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Left narrowing line
    ctx.beginPath();
    ctx.moveTo(186, 206);
    ctx.lineTo(186, 134);
    ctx.lineTo(222, 92);
    ctx.lineTo(222, 50);
    ctx.stroke();
    // Right narrowing line
    ctx.beginPath();
    ctx.moveTo(326, 206);
    ctx.lineTo(326, 134);
    ctx.lineTo(290, 92);
    ctx.lineTo(290, 50);
    ctx.stroke();
    // Center dashed reference
    ctx.lineWidth = 6;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.moveTo(256, 202);
    ctx.lineTo(256, 54);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.font = '900 42px system-ui, sans-serif';
    ctx.fillText('FIM DE PISTA DUPLA', w * 0.5, 278);
    ctx.font = '900 36px system-ui, sans-serif';
    ctx.fillText('ESTREITAMENTO', w * 0.5, 330);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// CUSTOM GEOMETRIES FOR COCONUT PALMS & RIO LANDMARKS
// ============================================================================

function createPalmTrunkGeometry(): THREE.BufferGeometry {
  const geom = new THREE.CylinderGeometry(0.16, 0.28, 7.6, 5, 4, true);
  const pos = geom.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) + 3.8;
    const t = y / 7.6;
    const bend = Math.sin(t * Math.PI * 0.62) * 0.85;
    pos.setX(i, pos.getX(i) + bend);
    pos.setY(i, y);
  }
  geom.computeVertexNormals();
  return geom;
}

function createPalmFrondsGeometry(): THREE.BufferGeometry {
  const bladeCount = 6;
  const positions: number[] = [];
  const indices: number[] = [];
  let vBase = 0;

  for (let b = 0; b < bladeCount; b++) {
    const angle = (b / bladeCount) * Math.PI * 2;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const perpX = -sinA;
    const perpZ = cosA;

    const segs = 3;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const dist = t * 3.15;
      const droop = 0.65 * Math.sin(t * Math.PI * 0.7) - t * t * 1.15;
      const halfW = (1 - Math.abs(t - 0.35)) * 0.58 * (1 - t * 0.65);

      const cx = 0.78 + cosA * dist;
      const cy = 7.45 + droop;
      const cz = sinA * dist;

      positions.push(cx - perpX * halfW, cy, cz - perpZ * halfW);
      positions.push(cx + perpX * halfW, cy, cz + perpZ * halfW);
    }

    for (let s = 0; s < segs; s++) {
      const a = vBase + s * 2;
      const bIdx = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, bIdx, bIdx, c, d);
    }
    vBase += (segs + 1) * 2;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

// ============================================================================
// STATIC STRIP BUILDER HELPERS
// ============================================================================

interface StripBuildResult {
  geometry: THREE.BufferGeometry;
}

function buildStripFromSamples(
  sampleCount: number,
  closedNormals: boolean,
  hasVertexColors: boolean,
  fillRing: (
    ringIdx: number,
    outPos: Float32Array,
    outNorm: Float32Array,
    outUv: Float32Array,
    outColor: Float32Array | null,
    posOffset: number,
    uvOffset: number
  ) => void
): StripBuildResult {
  const segCount = sampleCount - 1;
  const vertCount = sampleCount * 2;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = hasVertexColors ? new Float32Array(vertCount * 3) : null;

  for (let i = 0; i < sampleCount; i++) {
    fillRing(i, positions, normals, uvs, colors, i * 6, i * 4);
  }

  const IndexArray = vertCount > 65535 ? Uint32Array : Uint16Array;
  const indices = new IndexArray(segCount * 6);
  let ptr = 0;
  for (let i = 0; i < segCount; i++) {
    const a0 = i * 2;
    const b0 = a0 + 1;
    const a1 = a0 + 2;
    const b1 = a0 + 3;
    indices[ptr++] = a0;
    indices[ptr++] = b0;
    indices[ptr++] = a1;
    indices[ptr++] = b0;
    indices[ptr++] = b1;
    indices[ptr++] = a1;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (colors) {
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));

  if (!closedNormals) {
    geometry.computeVertexNormals();
  }
  return { geometry };
}

function writeVertex(
  positions: Float32Array,
  normals: Float32Array,
  vIdx: number,
  frame: RioSplineFrame,
  lat: number,
  yOff: number,
  nx: number,
  ny: number,
  nz: number
): void {
  const p = vIdx * 3;
  positions[p] = frame.posX + frame.rightX * lat + frame.upX * yOff;
  positions[p + 1] = frame.posY + frame.rightY * lat + frame.upY * yOff;
  positions[p + 2] = frame.posZ + frame.rightZ * lat + frame.upZ * yOff;
  normals[p] = nx;
  normals[p + 1] = ny;
  normals[p + 2] = nz;
}

function combineGeometries(
  parts: Array<{
    geom: THREE.BufferGeometry;
    x: number;
    y: number;
    z: number;
    sx?: number;
    sy?: number;
    sz?: number;
  }>
): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  for (let p = 0; p < parts.length; p++) {
    const g = parts[p].geom;
    totalVerts += g.attributes.position.count;
    totalIndices += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const idx = new Uint32Array(totalIndices);
  let vOffset = 0;
  let iOffset = 0;

  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    const g = part.geom;
    const pPos = g.attributes.position;
    const pNorm = g.attributes.normal;
    const pIdx = g.index;
    const vCount = pPos.count;
    const sx = part.sx ?? 1;
    const sy = part.sy ?? 1;
    const sz = part.sz ?? 1;

    for (let i = 0; i < vCount; i++) {
      const vi = (vOffset + i) * 3;
      pos[vi] = pPos.getX(i) * sx + part.x;
      pos[vi + 1] = pPos.getY(i) * sy + part.y;
      pos[vi + 2] = pPos.getZ(i) * sz + part.z;
      norm[vi] = pNorm.getX(i);
      norm[vi + 1] = pNorm.getY(i);
      norm[vi + 2] = pNorm.getZ(i);
    }

    if (pIdx) {
      for (let i = 0; i < pIdx.count; i++) {
        idx[iOffset + i] = vOffset + pIdx.getX(i);
      }
      iOffset += pIdx.count;
    } else {
      for (let i = 0; i < vCount; i++) {
        idx[iOffset + i] = vOffset + i;
      }
      iOffset += vCount;
    }
    vOffset += vCount;
    g.dispose();
  }

  const combined = new THREE.BufferGeometry();
  combined.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  combined.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  combined.setIndex(new THREE.BufferAttribute(idx, 1));
  return combined;
}

// Parked car geometries: standardized local dims L = 4.30 m on +Z (front), W = 1.80 m on X, H = 1.42 m on Y (tire bottom y = 0.00)
// Rotation by yaw = atan2(tx, tz) aligns local +Z strictly parallel to horizontal spline tangent T_xz (|dot| = 1.000 > 0.999)
function extrudeCarProfile(pts: readonly [number, number][], widthX: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: widthX,
    bevelEnabled: false,
    curveSegments: 1,
  });
  geom.translate(0, 0, -widthX * 0.5);
  // rotateY(-PI/2): (x2d -> +Z longitudinal front, y2d -> +Y height, zExtrude -> -X width)
  geom.rotateY(-Math.PI * 0.5);
  geom.computeVertexNormals();
  return geom;
}

function createLowPolySedanGeometry(): THREE.BufferGeometry {
  // Lower sculpted sedan body (L = 4.30 m: z in [-2.15, +2.15], W = 1.80 m, y in [0.24, 0.86])
  const lower = extrudeCarProfile(
    [
      [-2.10, 0.24],
      [2.10, 0.24],
      [2.15, 0.36],
      [2.11, 0.66],
      [1.82, 0.77],
      [0.98, 0.85],
      [-1.34, 0.86],
      [-2.04, 0.81],
      [-2.15, 0.64],
    ],
    1.80
  );
  // Tapered upper cabin & sloped pillars (W = 1.46 m, peak H = 1.42 m)
  const cabin = extrudeCarProfile(
    [
      [-1.40, 0.80],
      [1.02, 0.80],
      [0.46, 1.38],
      [0.32, 1.42],
      [-0.72, 1.42],
      [-0.86, 1.38],
    ],
    1.46
  );
  return combineGeometries([
    { geom: lower, x: 0, y: 0, z: 0 },
    { geom: cabin, x: 0, y: 0, z: 0 },
  ]);
}

function createLowPolySedanGlassGeometry(): THREE.BufferGeometry {
  // Sloped windshield (+Z) & rear glass (-Z)
  const frontRearGlass = extrudeCarProfile(
    [
      [-1.38, 0.85],
      [1.01, 0.84],
      [0.48, 1.36],
      [0.32, 1.39],
      [-0.70, 1.39],
      [-0.86, 1.36],
    ],
    1.34
  );
  // Dark-tinted side greenhouse windows slightly proud of cabin sides
  const sideGlass = extrudeCarProfile(
    [
      [-1.16, 0.88],
      [0.78, 0.88],
      [0.38, 1.34],
      [-0.68, 1.34],
    ],
    1.50
  );
  return combineGeometries([
    { geom: frontRearGlass, x: 0, y: 0, z: 0 },
    { geom: sideGlass, x: 0, y: 0, z: 0 },
  ]);
}

function createLowPolySuvGeometry(): THREE.BufferGeometry {
  // Sculpted urban SUV body (L = 4.30 m: z in [-2.15, +2.15], W = 1.82 m, H = 1.56 m)
  const lower = extrudeCarProfile(
    [
      [-2.10, 0.28],
      [2.10, 0.28],
      [2.15, 0.42],
      [2.12, 0.78],
      [1.82, 0.90],
      [0.98, 0.96],
      [-2.06, 0.96],
      [-2.15, 0.76],
    ],
    1.82
  );
  const cabin = extrudeCarProfile(
    [
      [-1.92, 0.92],
      [0.98, 0.92],
      [0.48, 1.52],
      [0.34, 1.56],
      [-1.56, 1.56],
      [-1.72, 1.50],
    ],
    1.52
  );
  return combineGeometries([
    { geom: lower, x: 0, y: 0, z: 0 },
    { geom: cabin, x: 0, y: 0, z: 0 },
  ]);
}

function createLowPolySuvGlassGeometry(): THREE.BufferGeometry {
  const frontRearGlass = extrudeCarProfile(
    [
      [-1.90, 0.98],
      [0.97, 0.96],
      [0.49, 1.50],
      [0.32, 1.53],
      [-1.54, 1.53],
      [-1.70, 1.48],
    ],
    1.40
  );
  const sideGlass = extrudeCarProfile(
    [
      [-1.68, 1.00],
      [0.74, 1.00],
      [0.38, 1.48],
      [-1.52, 1.48],
    ],
    1.56
  );
  return combineGeometries([
    { geom: frontRearGlass, x: 0, y: 0, z: 0 },
    { geom: sideGlass, x: 0, y: 0, z: 0 },
  ]);
}

function createParkedCarWheelsGeometry(halfTrack = 0.82, halfBase = 1.32, radius = 0.32): THREE.BufferGeometry {
  const mkWheel = () => {
    const w = new THREE.CylinderGeometry(radius, radius, 0.22, 10);
    w.rotateZ(Math.PI * 0.5);
    return w;
  };
  return combineGeometries([
    { geom: mkWheel(), x: -halfTrack, y: radius, z: halfBase },
    { geom: mkWheel(), x: halfTrack, y: radius, z: halfBase },
    { geom: mkWheel(), x: -halfTrack, y: radius, z: -halfBase },
    { geom: mkWheel(), x: halfTrack, y: radius, z: -halfBase },
  ]);
}

function createParkedCarRimsGeometry(halfTrack = 0.82, halfBase = 1.32, radius = 0.32): THREE.BufferGeometry {
  const rimR = radius * 0.58;
  const mkRim = () => {
    const w = new THREE.CylinderGeometry(rimR, rimR, 0.236, 8);
    w.rotateZ(Math.PI * 0.5);
    return w;
  };
  return combineGeometries([
    { geom: mkRim(), x: -halfTrack, y: radius, z: halfBase },
    { geom: mkRim(), x: halfTrack, y: radius, z: halfBase },
    { geom: mkRim(), x: -halfTrack, y: radius, z: -halfBase },
    { geom: mkRim(), x: halfTrack, y: radius, z: -halfBase },
  ]);
}

function createParkedCarHeadlightsGeometry(halfZ = 2.13, halfX = 0.64, y = 0.58): THREE.BufferGeometry {
  return combineGeometries([
    { geom: new THREE.BoxGeometry(0.32, 0.13, 0.06), x: -halfX, y, z: halfZ },
    { geom: new THREE.BoxGeometry(0.32, 0.13, 0.06), x: halfX, y, z: halfZ },
  ]);
}

function createParkedCarTaillightsGeometry(halfZ = 2.13, halfX = 0.64, y = 0.66): THREE.BufferGeometry {
  return combineGeometries([
    { geom: new THREE.BoxGeometry(0.36, 0.13, 0.06), x: -halfX, y, z: -halfZ },
    { geom: new THREE.BoxGeometry(0.36, 0.13, 0.06), x: halfX, y, z: -halfZ },
  ]);
}

function createAlmondTrunkGeometry(): THREE.BufferGeometry {
  const geom = new THREE.CylinderGeometry(0.22, 0.38, 4.0, 7, 5);
  const pos = geom.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) + 2.0;
    const t = y / 4.0;
    const bend = Math.sin(t * Math.PI * 0.7) * 0.45;
    pos.setX(i, pos.getX(i) + bend);
    pos.setY(i, y);
  }
  geom.computeVertexNormals();
  return geom;
}

function createAlmondCanopyGeometry(): THREE.BufferGeometry {
  // Smooth 3-lobe organic coastal amendoeira canopy (Icosahedron detail=1, zero folded-paper facets)
  const lobeA = new THREE.IcosahedronGeometry(2.45, 1);
  lobeA.scale(1.26, 0.66, 1.16);
  lobeA.rotateX(0.06);
  lobeA.rotateY(0.32);

  const lobeB = new THREE.IcosahedronGeometry(1.98, 1);
  lobeB.scale(1.16, 0.60, 1.08);
  lobeB.rotateX(-0.05);
  lobeB.rotateY(-0.46);

  const lobeC = new THREE.IcosahedronGeometry(1.82, 1);
  lobeC.scale(1.12, 0.58, 1.14);
  lobeC.rotateY(1.15);

  const combined = combineGeometries([
    { geom: lobeA, x: -0.35, y: 4.30, z: 0.22 },
    { geom: lobeB, x: 1.25, y: 4.68, z: -0.48 },
    { geom: lobeC, x: -1.10, y: 4.55, z: -0.62 },
  ]);
  combined.computeVertexNormals();
  return combined;
}

function createImperialPalmTrunkGeometry(): THREE.BufferGeometry {
  const geom = new THREE.CylinderGeometry(0.24, 0.38, 16.2, 8);
  geom.translate(0, 8.1, 0);
  return geom;
}

function createImperialPalmFrondsGeometry(): THREE.BufferGeometry {
  const geom = new THREE.ConeGeometry(3.4, 4.2, 7);
  geom.translate(0, 16.8, 0);
  return geom;
}

function createUrbanBenchWoodGeometry(): THREE.BufferGeometry {
  // Local front axis = +Z (backrest at z = -0.24, seat slats at z = -0.16..+0.16)
  return combineGeometries([
    // 3 spaced wooden seat slats
    { geom: new THREE.BoxGeometry(2.12, 0.055, 0.14), x: 0, y: 0.48, z: -0.16 },
    { geom: new THREE.BoxGeometry(2.12, 0.055, 0.14), x: 0, y: 0.48, z: 0.0 },
    { geom: new THREE.BoxGeometry(2.12, 0.055, 0.14), x: 0, y: 0.48, z: 0.16 },
    // 2 spaced wooden backrest slats
    { geom: new THREE.BoxGeometry(2.12, 0.14, 0.05), x: 0, y: 0.69, z: -0.24 },
    { geom: new THREE.BoxGeometry(2.12, 0.14, 0.05), x: 0, y: 0.87, z: -0.24 },
  ]);
}

function createUrbanBenchConcreteGeometry(): THREE.BufferGeometry {
  return combineGeometries([
    // Light gray concrete legs (left & right)
    { geom: new THREE.BoxGeometry(0.14, 0.47, 0.56), x: -0.82, y: 0.235, z: 0 },
    { geom: new THREE.BoxGeometry(0.14, 0.47, 0.56), x: 0.82, y: 0.235, z: 0 },
    // Concrete backrest uprights
    { geom: new THREE.BoxGeometry(0.11, 0.46, 0.09), x: -0.82, y: 0.70, z: -0.26 },
    { geom: new THREE.BoxGeometry(0.11, 0.46, 0.09), x: 0.82, y: 0.70, z: -0.26 },
  ]);
}

function createBillboardFrameGeometry(): THREE.BufferGeometry {
  return combineGeometries([
    // Left steel support post
    { geom: new THREE.CylinderGeometry(0.13, 0.16, 9.2, 6), x: -3.4, y: 4.6, z: 0 },
    // Right steel support post
    { geom: new THREE.CylinderGeometry(0.13, 0.16, 9.2, 6), x: 3.4, y: 4.6, z: 0 },
    // Lower cross beam
    { geom: new THREE.BoxGeometry(8.6, 0.2, 0.2), x: 0, y: 6.2, z: 0 },
    // Back support box frame
    { geom: new THREE.BoxGeometry(9.6, 5.0, 0.25), x: 0, y: 8.8, z: 0 },
    // Top light bar
    { geom: new THREE.BoxGeometry(9.4, 0.1, 0.75), x: 0, y: 11.35, z: 0.38 },
  ]);
}

function createTreePitRimGeometry(): THREE.BufferGeometry {
  // Square concrete tree-pit curb (1.6 x 1.6 x 0.12 m, flush with sidewalk)
  return new THREE.BoxGeometry(1.6, 0.12, 1.6);
}

function createTreePitSoilGeometry(): THREE.BufferGeometry {
  // Recessed dark soil bed inside concrete tree pit
  return new THREE.BoxGeometry(1.34, 0.13, 1.34);
}

function createSkyCloudTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    // Seamless 3x3-wrapped soft billowy cumulus/cirrus cloud clusters (zero UV seam during drift)
    for (let c = 0; c < 18; c++) {
      const baseX = hash01(c * 4.71 + 1.1) * w;
      const baseY = hash01(c * 7.13 + 2.3) * h;
      const lobes = 4 + (c % 3);
      for (let l = 0; l < lobes; l++) {
        const lx = baseX + (hash01(c * 13.7 + l * 3.1) - 0.5) * 96;
        const ly = baseY + (hash01(c * 9.3 + l * 5.7) - 0.5) * 34;
        const rx = 28 + hash01(c * 6.1 + l * 11.3) * 44;
        const ry = rx * (0.48 + hash01(c * 2.9 + l * 4.3) * 0.28);
        const peakAlpha = 0.22 + hash01(c * 8.9 + l * 2.7) * 0.24;
        for (let ox = -w; ox <= w; ox += w) {
          for (let oy = -h; oy <= h; oy += h) {
            const px = lx + ox;
            const py = ly + oy;
            if (px + rx < 0 || px - rx > w || py + ry < 0 || py - ry > h) continue;
            ctx.save();
            ctx.translate(px, py);
            ctx.scale(1, ry / rx);
            const grad = ctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
            grad.addColorStop(0.0, `rgba(255, 255, 255, ${peakAlpha.toFixed(3)})`);
            grad.addColorStop(0.55, `rgba(255, 255, 255, ${(peakAlpha * 0.45).toFixed(3)})`);
            grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(0, 0, rx, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      }
    }
    // Subtle deterministic per-pixel dither (±1.5/255) eliminates 8-bit alpha banding against nocturnal sky
    const img = ctx.getImageData(0, 0, w, h);
    const data = img.data;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const a = data[idx + 3];
        if (a > 0 && a < 255) {
          const n = (hash01(x * 12.9898 + y * 78.233) - 0.5) * 3.0;
          const da = Math.round(a + n);
          data[idx + 3] = da < 0 ? 0 : da > 255 ? 255 : da;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3.2, 2.0);
  tex.needsUpdate = true;
  return tex;
}

function createSoftMistTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const puffs: ReadonlyArray<readonly [number, number, number, number, number]> = [
      [128, 128, 108, 58, 0.44],
      [82, 134, 72, 46, 0.36],
      [174, 132, 74, 44, 0.36],
      [116, 104, 68, 42, 0.32],
      [152, 110, 62, 38, 0.30],
    ];
    for (let i = 0; i < puffs.length; i++) {
      const [cx, cy, rx, ry, a] = puffs[i];
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      const grad = ctx.createRadialGradient(0, 0, rx * 0.06, 0, 0, rx);
      grad.addColorStop(0.0, `rgba(255, 255, 255, ${a})`);
      grad.addColorStop(0.55, `rgba(255, 255, 255, ${(a * 0.42).toFixed(3)})`);
      grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const half = size * 0.5;
    const grad = ctx.createRadialGradient(half, half, half * 0.08, half, half, half);
    grad.addColorStop(0.0, 'rgba(6, 10, 18, 0.98)');
    grad.addColorStop(0.48, 'rgba(8, 13, 22, 0.74)');
    grad.addColorStop(0.80, 'rgba(10, 16, 26, 0.28)');
    grad.addColorStop(1.0, 'rgba(10, 16, 26, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createRioGraniteForestTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Base weathered Carioca granite/gneiss vertical gradient (dark-gray peak rock -> warm mossy base rock)
    const rockGrad = ctx.createLinearGradient(0, 0, 0, size);
    rockGrad.addColorStop(0.0, '#6a6d72');
    rockGrad.addColorStop(0.32, '#5a5d62');
    rockGrad.addColorStop(0.66, '#4c5154');
    rockGrad.addColorStop(1.0, '#3a423e');
    ctx.fillStyle = rockGrad;
    ctx.fillRect(0, 0, size, size);

    // Subtle vertical granite striations & mineral fracture bands (seamless in U)
    for (let i = 0; i < 140; i++) {
      const x = hash01(i * 13.7 + 1.1) * size;
      const w = 1.5 + hash01(i * 7.3 + 2.9) * 6.5;
      const y0 = hash01(i * 19.1) * size * 0.45;
      const h = size * (0.35 + hash01(i * 5.9) * 0.65);
      const dark = hash01(i * 11.3) > 0.42;
      ctx.fillStyle = dark
        ? `rgba(28, 32, 36, ${(0.12 + hash01(i * 3.1) * 0.22).toFixed(3)})`
        : `rgba(156, 152, 146, ${(0.08 + hash01(i * 4.7) * 0.16).toFixed(3)})`;
      ctx.fillRect(x, y0, w, h);
      if (x + w > size) ctx.fillRect(x - size, y0, w, h);
    }

    // Horizontal mineral strata & weathered ledges
    for (let j = 0; j < 28; j++) {
      const y = hash01(j * 17.3 + 4.2) * size * 0.86;
      const h = 2 + hash01(j * 9.7) * 5;
      ctx.fillStyle = `rgba(34, 38, 42, ${(0.08 + hash01(j * 6.1) * 0.12).toFixed(3)})`;
      ctx.fillRect(0, y, size, h);
    }

    // Irregular dark Atlantic forest green patches climbing the lower & mid granite flanks (UV v=0 at canvas bottom)
    const forestColors = ['#1f3d21', '#274b26', '#31592d', '#19331c', '#396131'];
    // Continuous dense lower forest belt with organic undulating upper treeline (wrap-safe harmonics)
    ctx.beginPath();
    ctx.moveTo(0, size);
    for (let x = 0; x <= size; x += 4) {
      const a = (x / size) * Math.PI * 2;
      const ridgeY =
        size * 0.50 -
        Math.sin(a * 3 + 0.5) * 46 -
        Math.cos(a * 7 - 1.2) * 32 -
        Math.sin(a * 13 + 2.1) * 18 -
        Math.cos(a * 21 + 0.8) * 9;
      ctx.lineTo(x, ridgeY);
    }
    ctx.lineTo(size, size);
    ctx.closePath();
    const forestGrad = ctx.createLinearGradient(0, size * 0.28, 0, size);
    forestGrad.addColorStop(0.0, 'rgba(42, 78, 39, 0.90)');
    forestGrad.addColorStop(0.45, 'rgba(34, 67, 33, 0.95)');
    forestGrad.addColorStop(1.0, 'rgba(24, 50, 26, 0.98)');
    ctx.fillStyle = forestGrad;
    ctx.fillRect(0, size * 0.68, size, size * 0.32);
    ctx.fill();

    // Climbing organic vegetation tongues & canopy clumps on mid/upper rock gullies (wrap-safe across x=0/size)
    for (let p = 0; p < 165; p++) {
      const cx = hash01(p * 23.1 + 7.3) * size;
      const band = hash01(p * 11.7 + 3.1);
      // Higher density on lower/mid flanks, sparse crevices up to upper 20%
      const cy = size * (0.20 + Math.pow(band, 0.72) * 0.78);
      const rx = 8 + hash01(p * 17.9) * 26;
      const ry = 6 + hash01(p * 29.3) * 20;
      const col = forestColors[Math.floor(hash01(p * 41.7) * forestColors.length) % forestColors.length];
      ctx.globalAlpha = 0.55 + hash01(p * 13.3) * 0.38;
      ctx.fillStyle = col;
      for (const shift of [-size, 0, size]) {
        const px = cx + shift;
        if (px + rx < 0 || px - rx > size) continue;
        ctx.beginPath();
        ctx.ellipse(px, cy, rx, ry, (hash01(p * 7.1) - 0.5) * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1.0;

    // Fine canopy & rock grain speckles for close/mid-distance organic richness
    for (let d = 0; d < 260; d++) {
      const gx = hash01(d * 31.7 + 2.3) * size;
      const gy = hash01(d * 19.9 + 5.7) * size;
      const gr = 1.2 + hash01(d * 8.3) * 3.4;
      ctx.fillStyle = gy > size * 0.46 ? 'rgba(66, 108, 52, 0.24)' : 'rgba(130, 128, 124, 0.16)';
      ctx.beginPath();
      ctx.arc(gx, gy, gr, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(3, 1);
  tex.needsUpdate = true;
  return tex;
}

function createPostoSignTexture(postoNum: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Iconic Copacabana Posto 5 standard: matte white upper panel with bold oversized strong-blue numeral (#1446a0)
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, size - 8, size - 8);
    // Subtle Copacabana top/bottom blue architectural accent rules framing the large number
    ctx.fillStyle = '#1446a0';
    ctx.fillRect(22, 16, size - 44, 7);
    ctx.fillRect(22, size - 23, size - 44, 7);
    ctx.fillStyle = '#1446a0';
    ctx.font = '900 184px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${postoNum}`, size * 0.5, size * 0.53);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createVistaRingTexture(): THREE.CanvasTexture {
  const w = 2048;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);

    // Periodic height helper (exact integer harmonics -> 100% seamless wrap at x = 0 / 2048)
    const sampleRidge = (
      x: number,
      baseY: number,
      amp1: number,
      amp2: number,
      amp3: number,
      amp4: number,
      phase: number
    ): number => {
      const a = (x / w) * Math.PI * 2;
      return (
        baseY -
        Math.sin(a * 3 + phase) * amp1 -
        Math.sin(a * 7 + phase * 1.7) * amp2 -
        Math.cos(a * 13 - phase * 0.9) * amp3 -
        Math.sin(a * 23 + phase * 2.3) * amp4
      );
    };

    // Plane 1: Far distant Carioca mountain range (Serra dos Órgãos / Niterói / Maciço distante)
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 8) {
      const y = sampleRidge(x, 152, 26, 18, 11, 5, 0.6);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    const farGrad = ctx.createLinearGradient(0, 82, 0, h);
    farGrad.addColorStop(0.0, 'rgba(206, 218, 232, 0.08)');
    farGrad.addColorStop(0.28, 'rgba(186, 202, 220, 0.56)');
    farGrad.addColorStop(0.72, 'rgba(164, 182, 204, 0.78)');
    farGrad.addColorStop(1.0, 'rgba(154, 174, 198, 0.88)');
    ctx.fillStyle = farGrad;
    ctx.fill();

    // Plane 2: Mid-distance coastal headlands & foothills
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 8) {
      const y = sampleRidge(x, 186, 16, 12, 7, 3.5, 2.4);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    const midGrad = ctx.createLinearGradient(0, 144, 0, h);
    midGrad.addColorStop(0.0, 'rgba(148, 166, 188, 0.22)');
    midGrad.addColorStop(0.32, 'rgba(134, 152, 174, 0.74)');
    midGrad.addColorStop(1.0, 'rgba(122, 140, 162, 0.92)');
    ctx.fillStyle = midGrad;
    ctx.fill();

    // Plane 3: Varied distant urban skyline clusters along the coastal bays with natural open-bay gaps
    const skylineBaseY = h;
    const urbanGrad = ctx.createLinearGradient(0, 168, 0, h);
    urbanGrad.addColorStop(0.0, 'rgba(116, 132, 152, 0.80)');
    urbanGrad.addColorStop(0.45, 'rgba(104, 120, 140, 0.90)');
    urbanGrad.addColorStop(1.0, 'rgba(98, 114, 134, 0.95)');
    ctx.fillStyle = urbanGrad;

    // Continuous low shoreline band anchoring all distant clusters cleanly below sea level
    ctx.fillRect(0, 214, w, h - 214);

    let cursorX = 0;
    let bIdx = 0;
    while (cursorX < w) {
      const uNorm = cursorX / w;
      const a = uNorm * Math.PI * 2;
      // 4 organic urban density lobes around the bay (Niterói, Zona Sul, Centro, Barra skyline)
      const clusterEnv =
        0.5 +
        0.38 * Math.sin(a * 4 + 0.5) +
        0.22 * Math.cos(a * 2 - 0.8);
      const bw = 6 + Math.floor(hash01(bIdx * 3.17 + 1.3) * 14);
      const gap = 1 + Math.floor(hash01(bIdx * 5.41 + 2.7) * 5);

      if (clusterEnv > 0.34 && hash01(bIdx * 7.13 + 0.9) > 0.14) {
        const tierBoost = clusterEnv > 0.72 ? 1.35 : 0.95;
        const bh = Math.round(
          (9 + hash01(bIdx * 9.71 + 4.1) * 32) * tierBoost
        );
        const topY = Math.max(158, 218 - bh);
        const drawW = Math.min(bw, w - cursorX);
        ctx.fillStyle = urbanGrad;
        ctx.fillRect(cursorX, topY, drawW, skylineBaseY - topY);

        // Occasional stepped penthouse / rooftop core for realistic skyline silhouette
        if (bh > 22 && drawW >= 8 && hash01(bIdx * 11.3) > 0.48) {
          const capW = Math.max(3, Math.floor(drawW * 0.52));
          const capH = 3 + Math.floor(hash01(bIdx * 13.7) * 5);
          ctx.fillRect(cursorX + Math.floor((drawW - capW) * 0.5), topY - capH, capW, capH);
        }

        // Very subtle warm distant window light pinpoints on taller skyline blocks
        if (bh >= 15 && drawW >= 6) {
          for (let wy = topY + 4; wy < 212; wy += 5) {
            for (let wx = cursorX + 2; wx < cursorX + drawW - 2; wx += 4) {
              const rnd = hash01(wx * 1.91 + wy * 3.73 + bIdx * 0.47);
              if (rnd > 0.86) {
                const warmA = 0.16 + (rnd - 0.86) * 1.4;
                ctx.fillStyle = `rgba(255, 240, 210, ${Math.min(0.36, warmA).toFixed(3)})`;
                ctx.fillRect(wx, wy, 2, 1);
              }
            }
          }
        }
      }

      cursorX += bw + gap;
      bIdx++;
    }

    // Soft atmospheric waterline mist glaze merging skyline base gently into the distant ocean horizon
    const mistGrad = ctx.createLinearGradient(0, 198, 0, h);
    mistGrad.addColorStop(0.0, 'rgba(232, 240, 248, 0.0)');
    mistGrad.addColorStop(0.42, 'rgba(232, 240, 248, 0.24)');
    mistGrad.addColorStop(0.75, 'rgba(226, 236, 246, 0.36)');
    mistGrad.addColorStop(1.0, 'rgba(220, 232, 244, 0.42)');
    ctx.fillStyle = mistGrad;
    ctx.fillRect(0, 198, w, h - 198);

    // Guarantee completely soft transparent fade at the very top rim (y = 0..32)
    ctx.globalCompositeOperation = 'destination-in';
    const maskGrad = ctx.createLinearGradient(0, 0, 0, h);
    maskGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
    maskGrad.addColorStop(0.14, 'rgba(255, 255, 255, 1.0)');
    maskGrad.addColorStop(1.0, 'rgba(255, 255, 255, 1.0)');
    ctx.fillStyle = maskGrad;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 2;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// MAIN STATIC WORLD BUILDER: RIO DE JANEIRO 7,500m CLOSED CIRCUIT
// ============================================================================

export class RioWorld3D {
  public readonly group = new THREE.Group();

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private readonly oceanTex: THREE.CanvasTexture;
  private readonly oceanMat: THREE.MeshStandardMaterial;
  private readonly skyCloudTex: THREE.CanvasTexture;
  private readonly skyCloudMat: THREE.MeshBasicMaterial;
  private readonly skyCloudBankMat: THREE.MeshBasicMaterial;
  private readonly skyCloudRingGroup: THREE.Group;
  private readonly vistaRingMat: THREE.MeshBasicMaterial;
  private readonly lampGlowMat: THREE.MeshStandardMaterial;
  private readonly tunnelLampMat: THREE.MeshStandardMaterial;
  private readonly tunnel2LampMat: THREE.MeshStandardMaterial;
  private readonly kioskWarmMat: THREE.MeshStandardMaterial;
  private readonly zonaSulBldgMat: THREE.MeshStandardMaterial;
  private readonly barraBldgMat: THREE.MeshStandardMaterial;
  private readonly barraBldgAltMat: THREE.MeshStandardMaterial;
  private readonly floatingProps: FloatingPropEntry[] = [];
  private readonly canopyChunks: Array<{ mesh: THREE.InstancedMesh; midS: number; halfSpanS: number }> = [];

  private readonly dummy = new THREE.Object3D();
  private readonly tempColor = new THREE.Color();

  constructor(options: RioWorld3DOptions) {
    const frames: RioSplineFrame[] = new Array(WORLD_RING_COUNT);
    for (let i = 0; i < WORLD_SEGMENTS; i++) {
      const f = createRioSplineFrame();
      sampleRioSplineInto(f, i * WORLD_STEP_M);
      frames[i] = f;
    }
    // Exact closure ring at s = 7,500 m sharing identical coordinates & frame with s = 0
    const endFrame = createRioSplineFrame();
    sampleRioSplineInto(endFrame, 0);
    endFrame.s = RIO_SPLINE_LENGTH_METERS;
    endFrame.lapProgress = 1;
    frames[WORLD_SEGMENTS] = endFrame;

    // ------------------------------------------------------------------------
    // 1. PROCEDURAL TEXTURES & MATERIALS (INTERNAL ONLY; DISPOSED ON CLEANUP)
    // ------------------------------------------------------------------------
    const targetAniso = Math.max(1, Math.min(options.maxAnisotropy ?? 8, 8));
    const configureRoadSurfaceTex = (
      tex: THREE.Texture | null | undefined,
      isColorMap: boolean
    ): void => {
      if (!tex) return;
      tex.colorSpace = isColorMap ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.anisotropy = targetAniso;
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.needsUpdate = true;
    };

    const curbTex = this.trackTex(createCurbZebraTexture());
    const urbanCurbTex = this.trackTex(createUrbanCurbTexture());
    const copaTex = this.trackTex(createCopacabanaWaveTexture());
    const bikeTex = this.trackTex(createBarraBikeLaneTexture());
    const stoneTex = this.trackTex(createStoneGuardrailTexture());
    const dirtTex = this.trackTex(createDirtShoulderTexture());
    const sandTex = this.trackTex(createSandTexture());
    const grassTex = this.trackTex(createCoastalGrassTexture());
    const medianTex = this.trackTex(createMedianStoneTexture());
    this.oceanTex = this.trackTex(createOceanWaveTexture());
    const zonaSulTex = createCoastalBuildingTexture(false);
    const barraTex = createCoastalBuildingTexture(true, 0);
    const barraTexAlt = createCoastalBuildingTexture(true, 1);
    this.textures.push(
      zonaSulTex.map,
      zonaSulTex.emissiveMap,
      barraTex.map,
      barraTex.emissiveMap,
      barraTexAlt.map,
      barraTexAlt.emissiveMap
    );
    const gantryTex = this.trackTex(createStartFinishBannerTexture());
    const startLineTex = this.trackTex(createCheckeredStartLineTexture());

    // Grazing-angle anisotropic filtering (<= 8x), trilinear mipmaps & sRGB validation for track/promenade/curb textures
    configureRoadSurfaceTex(copaTex, true);
    configureRoadSurfaceTex(curbTex, true);
    configureRoadSurfaceTex(urbanCurbTex, true);
    configureRoadSurfaceTex(bikeTex, true);
    configureRoadSurfaceTex(startLineTex, true);
    configureRoadSurfaceTex(medianTex, true);

    const curbMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: curbTex,
        color: 0xffffff,
        roughness: 0.72,
        metalness: 0.04,
      })
    );
    const urbanCurbMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: urbanCurbTex,
        color: 0xdbe2ea,
        roughness: 0.78,
        metalness: 0.04,
      })
    );
    const dirtMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: dirtTex,
        color: 0xd6cfc7,
        roughness: 0.94,
        metalness: 0.02,
      })
    );
    const sandMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: sandTex,
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const grassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: grassTex,
        color: 0xf8fafc,
        roughness: 0.9,
        metalness: 0.02,
      })
    );
    const stoneWallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: stoneTex,
        color: 0x94a3b8,
        roughness: 0.88,
        metalness: 0.04,
      })
    );
    const coastalCurbWallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xdbe2ea,
        roughness: 0.78,
        metalness: 0.06,
      })
    );

    // ------------------------------------------------------------------------
    // 2. CLOSED 7,500m ASPHALT (PURE-ASPHALT MIRRORED UV) & DYNAMIC 3D LANE MARKINGS + CURBS
    // ------------------------------------------------------------------------
    // Sample pure mineral-asphalt UV slice [0.29..0.46] across 4 mirrored quads so baked 4-lane lines in asphaltPbr.map
    // never clash with 2-lane Serra da Tijuca or Copacabana's 2.60 m central median.
    const asphaltCols = 5;
    const aPos = new Float32Array(WORLD_RING_COUNT * asphaltCols * 3);
    const aNorm = new Float32Array(WORLD_RING_COUNT * asphaltCols * 3);
    const aUv = new Float32Array(WORLD_RING_COUNT * asphaltCols * 2);
    const aUCoords: readonly [number, number, number, number, number] = [0.29, 0.46, 0.29, 0.46, 0.29];
    const aLatFracs: readonly [number, number, number, number, number] = [-1.0, -0.5, 0.0, 0.5, 1.0];
    for (let i = 0; i < WORLD_RING_COUNT; i++) {
      const f = frames[i];
      const s = i === WORLD_SEGMENTS ? RIO_SPLINE_LENGTH_METERS : f.s;
      const v = s / ASPHALT_UV_REPEAT_M;
      const rBase = i * asphaltCols;
      for (let k = 0; k < asphaltCols; k++) {
        const vIdx = rBase + k;
        writeVertex(aPos, aNorm, vIdx, f, f.halfRoadW * aLatFracs[k], 0, f.upX, f.upY, f.upZ);
        aUv[vIdx * 2] = aUCoords[k];
        aUv[vIdx * 2 + 1] = v;
      }
    }
    const aIdx = new Uint32Array(WORLD_SEGMENTS * (asphaltCols - 1) * 6);
    let aPtr = 0;
    for (let i = 0; i < WORLD_SEGMENTS; i++) {
      const r0 = i * asphaltCols;
      const r1 = r0 + asphaltCols;
      for (let k = 0; k < asphaltCols - 1; k++) {
        const p0 = r0 + k;
        const p1 = p0 + 1;
        const q0 = r1 + k;
        const q1 = q0 + 1;
        aIdx[aPtr++] = p0;
        aIdx[aPtr++] = p1;
        aIdx[aPtr++] = q0;
        aIdx[aPtr++] = p1;
        aIdx[aPtr++] = q1;
        aIdx[aPtr++] = q0;
      }
    }
    const asphaltGeom = new THREE.BufferGeometry();
    asphaltGeom.setAttribute('position', new THREE.BufferAttribute(aPos, 3));
    asphaltGeom.setAttribute('normal', new THREE.BufferAttribute(aNorm, 3));
    asphaltGeom.setAttribute('uv', new THREE.BufferAttribute(aUv, 2));
    asphaltGeom.setIndex(new THREE.BufferAttribute(aIdx, 1));
    // Calibração BRDF noturna + filtragem anisotrópica (<= 8x) e auditoria de colorSpace no asfalto principal
    options.asphaltMaterial.roughness = 0.88;
    options.asphaltMaterial.metalness = 0.0;
    options.asphaltMaterial.envMapIntensity = 0.18;
    options.asphaltMaterial.roughnessMap = null;
    configureRoadSurfaceTex(options.asphaltMaterial.map, true);
    configureRoadSurfaceTex(options.asphaltMaterial.emissiveMap, true);
    configureRoadSurfaceTex(options.asphaltMaterial.bumpMap, false);
    configureRoadSurfaceTex(options.asphaltMaterial.normalMap, false);
    configureRoadSurfaceTex(options.asphaltMaterial.metalnessMap, false);
    configureRoadSurfaceTex(options.asphaltMaterial.aoMap, false);
    options.asphaltMaterial.needsUpdate = true;

    const asphaltMesh = new THREE.Mesh(this.trackGeo(asphaltGeom), options.asphaltMaterial);
    asphaltMesh.castShadow = false;
    asphaltMesh.receiveShadow = false;
    asphaltMesh.renderOrder = 0;
    this.group.add(asphaltMesh);

    // 2b. Synced Procedural 3D Road Markings (white edge/dashed lane dividers & yellow median/double-centerline)
    //     - Copacabana (medianHalfW > 0.15): white outer edges ±(halfRoadW - 0.24), yellow median borders ±(medianHalfW + 0.18),
    //       dashed white lane dividers ±((medianHalfW + halfRoadW) * 0.5)
    //     - Serra da Tijuca (2800..4950m, 2-lane mountain road): DOUBLE CONTINUOUS YELLOW centerline ±0.12 m, ZERO dashed lane dividers
    //     - Tunnels / Bridge / Barra: double continuous yellow centerline ±0.14 m + dashed white lane dividers ±(halfRoadW * 0.5)
    const whiteLinePos: number[] = [];
    const whiteLineNorm: number[] = [];
    const whiteLineIdx: number[] = [];
    const yellowLinePos: number[] = [];
    const yellowLineNorm: number[] = [];
    const yellowLineIdx: number[] = [];

    const pushRoadQuad = (
      posOut: number[],
      normOut: number[],
      idxOut: number[],
      f0: RioSplineFrame,
      f1: RioSplineFrame,
      lat0: number,
      lat1: number,
      halfWidthM: number
    ): void => {
      const base = posOut.length / 3;
      const yLift = 0.016;
      const l0a = lat0 - halfWidthM;
      const l0b = lat0 + halfWidthM;
      const l1a = lat1 - halfWidthM;
      const l1b = lat1 + halfWidthM;
      posOut.push(
        f0.posX + f0.rightX * l0a + f0.upX * yLift,
        f0.posY + f0.rightY * l0a + f0.upY * yLift,
        f0.posZ + f0.rightZ * l0a + f0.upZ * yLift,
        f0.posX + f0.rightX * l0b + f0.upX * yLift,
        f0.posY + f0.rightY * l0b + f0.upY * yLift,
        f0.posZ + f0.rightZ * l0b + f0.upZ * yLift,
        f1.posX + f1.rightX * l1a + f1.upX * yLift,
        f1.posY + f1.rightY * l1a + f1.upY * yLift,
        f1.posZ + f1.rightZ * l1a + f1.upZ * yLift,
        f1.posX + f1.rightX * l1b + f1.upX * yLift,
        f1.posY + f1.rightY * l1b + f1.upY * yLift,
        f1.posZ + f1.rightZ * l1b + f1.upZ * yLift
      );
      normOut.push(
        f0.upX, f0.upY, f0.upZ,
        f0.upX, f0.upY, f0.upZ,
        f1.upX, f1.upY, f1.upZ,
        f1.upX, f1.upY, f1.upZ
      );
      idxOut.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    };

    for (let i = 0; i < WORLD_SEGMENTS; i++) {
      const f0 = frames[i];
      const f1 = frames[i + 1];
      const sMid = i * WORLD_STEP_M + WORLD_STEP_M * 0.5;
      // Continuous white outer edge lines along full 7,500 m circuit
      pushRoadQuad(whiteLinePos, whiteLineNorm, whiteLineIdx, f0, f1, -(f0.halfRoadW - 0.24), -(f1.halfRoadW - 0.24), 0.065);
      pushRoadQuad(whiteLinePos, whiteLineNorm, whiteLineIdx, f0, f1, f0.halfRoadW - 0.24, f1.halfRoadW - 0.24, 0.065);

      const hasMedian0 = f0.medianHalfW > 0.15;
      const hasMedian1 = f1.medianHalfW > 0.15;
      const inDash = (sMid % 10.0) < 5.0; // 5 m dash / 5 m gap (750 exact cycles in 7,500 m)

      if (hasMedian0 && hasMedian1) {
        // Copacabana wide avenue with central median
        pushRoadQuad(yellowLinePos, yellowLineNorm, yellowLineIdx, f0, f1, -(f0.medianHalfW + 0.18), -(f1.medianHalfW + 0.18), 0.06);
        pushRoadQuad(yellowLinePos, yellowLineNorm, yellowLineIdx, f0, f1, f0.medianHalfW + 0.18, f1.medianHalfW + 0.18, 0.06);
        if (inDash) {
          const laneDiv0 = (f0.medianHalfW + f0.halfRoadW) * 0.5;
          const laneDiv1 = (f1.medianHalfW + f1.halfRoadW) * 0.5;
          pushRoadQuad(whiteLinePos, whiteLineNorm, whiteLineIdx, f0, f1, -laneDiv0, -laneDiv1, 0.06);
          pushRoadQuad(whiteLinePos, whiteLineNorm, whiteLineIdx, f0, f1, laneDiv0, laneDiv1, 0.06);
        }
      } else {
        // Single carriageway: double continuous yellow centerline (Tijuca ±0.12 m, Tunnels/Bridge/Barra ±0.14 m)
        const isTijucaTwoLane = sMid >= 2800 && sMid <= 4950;
        const yOff = isTijucaTwoLane ? 0.12 : 0.14;
        pushRoadQuad(yellowLinePos, yellowLineNorm, yellowLineIdx, f0, f1, -yOff, -yOff, 0.055);
        pushRoadQuad(yellowLinePos, yellowLineNorm, yellowLineIdx, f0, f1, yOff, yOff, 0.055);

        // Dashed white lane dividers only where carriageway fits 2 lanes per side (NOT in 2-lane Serra da Tijuca)
        if (!isTijucaTwoLane && inDash && f0.halfRoadW >= 5.8 && f1.halfRoadW >= 5.8) {
          pushRoadQuad(whiteLinePos, whiteLineNorm, whiteLineIdx, f0, f1, -f0.halfRoadW * 0.5, -f1.halfRoadW * 0.5, 0.06);
          pushRoadQuad(whiteLinePos, whiteLineNorm, whiteLineIdx, f0, f1, f0.halfRoadW * 0.5, f1.halfRoadW * 0.5, 0.06);
        }
      }
    }

    const whiteRoadLineMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf1f5f9,
        roughness: 0.78,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );
    const yellowRoadLineMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        roughness: 0.72,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );
    const buildLineMesh = (pArr: number[], nArr: number[], iArr: number[], mat: THREE.Material): THREE.Mesh => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pArr, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nArr, 3));
      g.setIndex(iArr);
      const m = new THREE.Mesh(this.trackGeo(g), mat);
      m.renderOrder = 1;
      m.castShadow = false;
      m.receiveShadow = false;
      return m;
    };
    this.group.add(
      buildLineMesh(whiteLinePos, whiteLineNorm, whiteLineIdx, whiteRoadLineMat),
      buildLineMesh(yellowLinePos, yellowLineNorm, yellowLineIdx, yellowRoadLineMat)
    );

    // Unified deterministic urban cross-street master plan (28 Copacabana + 5 Barra da Tijuca = 33 streets)
    // Shared by -R curb/shoulder/sidewalk mouth cutouts, 1st/2nd-row Copacabana blocks, Barra access roads & urban closures
    type CrossStreetClosureKind = 'obras' | 'sinalizacao' | 'deep';
    type CrossStreetSpec = {
      district: 'copa' | 'barra';
      midS: number;
      width: number;
      depth: number;
      closure: CrossStreetClosureKind;
    };

    const blocksPlan: Array<{ startS: number; len: number }> = [];
    const rawCopaStreets: Array<{ midS: number; width: number }> = [];

    // Zona 1A (s = 30..467.5 m): 5 blocks + 5 cross-streets (including north flank of Copacabana Palace)
    const zone1ALens = [76, 76, 78, 74, 77];
    const zone1AStreets = [11.5, 11.0, 11.5, 11.0, 11.5];
    let cursorPlanS = 30.0;
    for (let i = 0; i < zone1ALens.length; i++) {
      blocksPlan.push({ startS: cursorPlanS, len: zone1ALens[i] });
      cursorPlanS += zone1ALens[i];
      const sw = zone1AStreets[i];
      rawCopaStreets.push({ midS: cursorPlanS + sw * 0.5, width: sw });
      cursorPlanS += sw;
    }

    // Corte 3A: fechamento do vão de Copacabana ao redor do Copacabana Palace (s = 467.5..507.5 m e 592.5..632.5 m)
    // Preserva 100% o Copacabana Palace intacto (s = 512..588 m, recuo de 4.2 m nas alas laterais)
    blocksPlan.push({ startS: 467.5, len: 40 });
    blocksPlan.push({ startS: 592.5, len: 40 });

    // Zona 1B (s = 632.5..2382.6 m): south flank cross-street of Copacabana Palace + 20 blocks + 19 inter-block cross-streets
    rawCopaStreets.push({ midS: 632.5 + 11.5 * 0.5, width: 11.5 });
    const zone1BLens = [
      76, 78, 74, 80, 72, 82, 76,
      76, 78, 74, 80, 72, 82, 76,
      76, 78, 74, 80, 72, 68,
    ];
    const zone1BStreetCycle = [11.5, 11.0, 11.8, 10.8, 11.4];
    cursorPlanS = 644.0;
    for (let i = 0; i < zone1BLens.length; i++) {
      blocksPlan.push({ startS: cursorPlanS, len: zone1BLens[i] });
      cursorPlanS += zone1BLens[i];
      if (i < zone1BLens.length - 1) {
        const sw = zone1BStreetCycle[i % zone1BStreetCycle.length];
        rawCopaStreets.push({ midS: cursorPlanS + sw * 0.5, width: sw });
        cursorPlanS += sw;
      }
    }

    // Zona 1C (s = 7252..7454.5 m): 3 cross-streets + 2 glued 84 m blocks after Tunnel Joatinga exit
    rawCopaStreets.push({ midS: 7252.0 + 11.5 * 0.5, width: 11.5 });
    blocksPlan.push({ startS: 7263.5, len: 84 });
    rawCopaStreets.push({ midS: 7347.5 + 11.5 * 0.5, width: 11.5 });
    blocksPlan.push({ startS: 7359.0, len: 84 });
    rawCopaStreets.push({ midS: 7443.0 + 11.5 * 0.5, width: 11.5 });

    // Corte 3A: fechamento do vão na reta de largada/chegada de Copacabana (s = 7454.5..7500.0 m e 0.0..30.0 m)
    blocksPlan.push({ startS: 7454.5, len: 45.5 });
    blocksPlan.push({ startS: 0.0, len: 30 });

    // Deterministic closure pattern across all 28 Copacabana cross-streets: 15 Obras, 12 Placa Direcional, 1 Ligação Profunda
    const copaClosurePattern: readonly CrossStreetClosureKind[] = [
      'obras', 'sinalizacao', 'obras', 'sinalizacao', 'obras',
      'sinalizacao', 'obras', 'obras', 'sinalizacao', 'obras',
      'sinalizacao', 'deep', 'obras', 'sinalizacao', 'obras',
      'obras', 'sinalizacao', 'obras', 'sinalizacao', 'obras',
      'sinalizacao', 'obras', 'sinalizacao', 'obras', 'sinalizacao',
      'obras', 'sinalizacao', 'obras',
    ];
    const copaCrossStreetSpecs: CrossStreetSpec[] = rawCopaStreets.map((st, idx) => {
      const closure = copaClosurePattern[idx % copaClosurePattern.length];
      return {
        district: 'copa',
        midS: st.midS,
        width: st.width,
        depth: closure === 'deep' ? 68.0 : 50.0,
        closure,
      };
    });

    // 5 Barra da Tijuca condo-gap access roads (centered strictly inside the 24.0 m clean gaps between 48 m condo gardens)
    // Distribution: 2 Obras, 1 Placa Direcional, 2 Ligação Profunda
    const barraCrossStreetSpecs: CrossStreetSpec[] = [
      { district: 'barra', midS: 5591.0, width: 12.5, depth: 58.0, closure: 'obras' },
      { district: 'barra', midS: 5735.0, width: 13.0, depth: 60.0, closure: 'sinalizacao' },
      { district: 'barra', midS: 5879.0, width: 14.0, depth: 70.0, closure: 'deep' },
      { district: 'barra', midS: 6023.0, width: 12.5, depth: 56.0, closure: 'obras' },
      { district: 'barra', midS: 6743.0, width: 13.5, depth: 68.0, closure: 'deep' },
    ];

    const allCrossStreets: CrossStreetSpec[] = [...copaCrossStreetSpecs, ...barraCrossStreetSpecs];
    const findCrossStreetAt = (
      s: number,
      padM = 0,
      district?: 'copa' | 'barra'
    ): CrossStreetSpec | null => {
      const sWrap = ((s % RIO_SPLINE_LENGTH_METERS) + RIO_SPLINE_LENGTH_METERS) % RIO_SPLINE_LENGTH_METERS;
      for (let i = 0; i < allCrossStreets.length; i++) {
        const st = allCrossStreets[i];
        if (district && st.district !== district) continue;
        let ds = Math.abs(sWrap - st.midS);
        if (ds > RIO_SPLINE_LENGTH_METERS * 0.5) ds = RIO_SPLINE_LENGTH_METERS - ds;
        if (ds <= st.width * 0.5 + padM) return st;
      }
      return null;
    };
    const isInCrossStreetMouth = (s: number, padM = 0, district?: 'copa' | 'barra'): boolean =>
      findCrossStreetAt(s, padM, district) !== null;

    // Left & Right raised zebra curbs (+RIO_CURB_STEP_HEIGHT_M = +0.035m, 0.85m wide)
    // Left (-R) curb dips flush beneath yAsfalto - 0.015 strictly inside urban cross-street mouths
    const buildCurbMesh = (side: -1 | 1): THREE.Mesh => {
      const vertCount = WORLD_RING_COUNT * 3; // inner base, inner top lip, outer top
      const positions = new Float32Array(vertCount * 3);
      const normals = new Float32Array(vertCount * 3);
      const uvs = new Float32Array(vertCount * 2);

      for (let i = 0; i < WORLD_RING_COUNT; i++) {
        const f = frames[i];
        const s = i === WORLD_SEGMENTS ? RIO_SPLINE_LENGTH_METERS : f.s;
        const v = s / CURB_UV_REPEAT_M;
        const baseIdx = i * 3;
        const uBase = baseIdx * 2;

        if (side < 0) {
          const inMouth = isInCrossStreetMouth(s, 0.15);
          const curbLift = inMouth ? -0.045 : RIO_CURB_STEP_HEIGHT_M;
          const curbInnerBase = inMouth ? -0.045 : 0;
          // Outer top (-curbOuterW) -> inner top (-halfRoadW) -> inner asphalt base (-halfRoadW, 0)
          writeVertex(
            positions,
            normals,
            baseIdx,
            f,
            -f.curbOuterW,
            curbLift,
            f.upX,
            f.upY,
            f.upZ
          );
          writeVertex(
            positions,
            normals,
            baseIdx + 1,
            f,
            -f.halfRoadW,
            curbLift,
            f.upX,
            f.upY,
            f.upZ
          );
          writeVertex(
            positions,
            normals,
            baseIdx + 2,
            f,
            -f.halfRoadW,
            curbInnerBase,
            f.rightX,
            f.rightY,
            f.rightZ
          );
          uvs[uBase] = 0;
          uvs[uBase + 1] = v;
          uvs[uBase + 2] = 0.88;
          uvs[uBase + 3] = v;
          uvs[uBase + 4] = 1;
          uvs[uBase + 5] = v;
        } else {
          // Inner asphalt base (+halfRoadW, 0) -> inner top (+halfRoadW) -> outer top (+curbOuterW)
          writeVertex(
            positions,
            normals,
            baseIdx,
            f,
            f.halfRoadW,
            0,
            -f.rightX,
            -f.rightY,
            -f.rightZ
          );
          writeVertex(
            positions,
            normals,
            baseIdx + 1,
            f,
            f.halfRoadW,
            RIO_CURB_STEP_HEIGHT_M,
            f.upX,
            f.upY,
            f.upZ
          );
          writeVertex(
            positions,
            normals,
            baseIdx + 2,
            f,
            f.curbOuterW,
            RIO_CURB_STEP_HEIGHT_M,
            f.upX,
            f.upY,
            f.upZ
          );
          uvs[uBase] = 0;
          uvs[uBase + 1] = v;
          uvs[uBase + 2] = 0.12;
          uvs[uBase + 3] = v;
          uvs[uBase + 4] = 1;
          uvs[uBase + 5] = v;
        }
      }

      const indices = new Uint32Array(WORLD_SEGMENTS * 12);
      let ptr = 0;
      for (let i = 0; i < WORLD_SEGMENTS; i++) {
        const r0 = i * 3;
        const r1 = r0 + 3;
        // Quad 0..1
        indices[ptr++] = r0;
        indices[ptr++] = r0 + 1;
        indices[ptr++] = r1;
        indices[ptr++] = r0 + 1;
        indices[ptr++] = r1 + 1;
        indices[ptr++] = r1;
        // Quad 1..2
        indices[ptr++] = r0 + 1;
        indices[ptr++] = r0 + 2;
        indices[ptr++] = r1 + 1;
        indices[ptr++] = r0 + 2;
        indices[ptr++] = r1 + 2;
        indices[ptr++] = r1 + 1;
      }

      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geom.setIndex(new THREE.BufferAttribute(indices, 1));

      // Urban granite concrete curb on open avenues & all of Sector 2 Tijuca; racing zebra only on tight coastal hairpins
      let currentMat = -1;
      let runStart = 0;
      let runCount = 0;
      for (let i = 0; i < WORLD_SEGMENTS; i++) {
        const f = frames[i];
        const s = f.s;
        const inTunnel = (s >= 2435 && s <= 2745) || (s >= 6925 && s <= 7215);
        const inCopaPalace = s >= 460 && s <= 640;
        const inTijuca = s >= 2740 && s <= 5100;
        const isZebra = !inTunnel && !inCopaPalace && !inTijuca && Math.abs(f.curvature) >= 0.0085;
        const matIdx = isZebra ? 1 : 0;
        if (matIdx !== currentMat) {
          if (runCount > 0) {
            geom.addGroup(runStart, runCount, currentMat);
          }
          currentMat = matIdx;
          runStart = i * 12;
          runCount = 12;
        } else {
          runCount += 12;
        }
      }
      if (runCount > 0) {
        geom.addGroup(runStart, runCount, currentMat);
      }

      const mesh = new THREE.Mesh(this.trackGeo(geom), [urbanCurbMat, curbMat]);
      mesh.renderOrder = 1;
      return mesh;
    };

    this.group.add(buildCurbMesh(-1), buildCurbMesh(1));

    // ------------------------------------------------------------------------
    // 3. SECTOR-SPECIFIC DRIVABLE SHOULDERS (curbOuterW -> wallHalfW)
    //    Clean overlap ramps across sector boundaries (zero z-fighting)
    // ------------------------------------------------------------------------
    const buildShoulderRange = (
      startRing: number,
      endRing: number,
      side: -1 | 1,
      mat: THREE.Material,
      uScale: number,
      fadeInRings: number,
      fadeOutRings: number,
      yRest = 0.025,
      yTuck = -0.1
    ): THREE.Mesh => {
      const count = endRing - startRing + 1;
      const strip = buildStripFromSamples(
        count,
        true,
        false,
        (localIdx, pos, norm, uv, _col, _p0, u0) => {
          const globalIdx = startRing + localIdx;
          const wrappedIdx = ((globalIdx % WORLD_SEGMENTS) + WORLD_SEGMENTS) % WORLD_SEGMENTS;
          const f = frames[wrappedIdx];
          const sContinuum = globalIdx * WORLD_STEP_M;
          const v = sContinuum / SHOULDER_UV_REPEAT_M;

          let activeW = 1.0;
          if (fadeInRings > 0 && localIdx < fadeInRings) {
            activeW = Math.min(activeW, smoothstep(0, fadeInRings, localIdx));
          }
          if (fadeOutRings > 0 && localIdx > count - 1 - fadeOutRings) {
            activeW = Math.min(
              activeW,
              smoothstep(0, fadeOutRings, count - 1 - localIdx)
            );
          }
          if (side < 0 && isInCrossStreetMouth(f.s, 0.25)) {
            activeW = 0;
          }
          const yOff = yTuck + (yRest - yTuck) * activeW;

          if (side < 0) {
            writeVertex(pos, norm, localIdx * 2, f, -f.wallHalfW, yOff, f.upX, f.upY, f.upZ);
            writeVertex(
              pos,
              norm,
              localIdx * 2 + 1,
              f,
              -f.curbOuterW + 0.06,
              yOff,
              f.upX,
              f.upY,
              f.upZ
            );
          } else {
            writeVertex(
              pos,
              norm,
              localIdx * 2,
              f,
              f.curbOuterW - 0.06,
              yOff,
              f.upX,
              f.upY,
              f.upZ
            );
            writeVertex(pos, norm, localIdx * 2 + 1, f, f.wallHalfW, yOff, f.upX, f.upY, f.upZ);
          }
          uv[u0] = 0;
          uv[u0 + 1] = v;
          uv[u0 + 2] = uScale;
          uv[u0 + 3] = v;
        }
      );
      const mesh = new THREE.Mesh(this.trackGeo(strip.geometry), mat);
      mesh.renderOrder = 2;
      return mesh;
    };

    const s1StartIdx = Math.round((7212 - RIO_SPLINE_LENGTH_METERS) / WORLD_STEP_M); // -96 (~7212m, right outside Tunnel 2 exit)
    const s1StopIdx = Math.round(2415 / WORLD_STEP_M); // 805 (~2415m, 25m pre-Tunnel 1)
    const s2StartIdx = Math.round(2745 / WORLD_STEP_M); // 915 (~2745m, post-Tunnel 1)
    const s2StopIdx = Math.round(5115 / WORLD_STEP_M); // 1705 (~5115m, pre-Bridge)
    const s3StartIdx = Math.round(5485 / WORLD_STEP_M); // 1828 (~5485m, post-Bridge)
    const s3StopIdx = Math.round(6912 / WORLD_STEP_M); // 2304 (~6912m, 18m clear ahead of Tunnel 2 left pillar)

    // Sector 1 (Zona Sul: strictly open waterfront 7212..7500..2415m; zero Portuguese waves inside tunnels!)
    // Left inner shoulder = smooth urban gray curb gutter (keeps Portuguese waves exclusively on sidewalks)
    // Right inner shoulder = bright beach sand verge
    const copaParkingLaneMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x626b77,
        roughness: 0.88,
        metalness: 0.0,
      })
    );
    this.group.add(
      buildShoulderRange(s1StartIdx, s1StopIdx, -1, copaParkingLaneMat, 1.0, 10, 18, 0.022, -0.09),
      buildShoulderRange(s1StartIdx, s1StopIdx, 1, sandMat, 1.2, 10, 18, 0.024, -0.09)
    );

    // Discrete concrete technical walkways on BOTH sides inside both tunnels (zero red cycleway inside tunnels)
    const tunnelWalkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x5c6777,
        roughness: 0.88,
        metalness: 0.0,
        emissive: 0x1d2229,
        emissiveIntensity: 0.14,
      })
    );
    this.group.add(
      buildShoulderRange(810, 917, -1, tunnelWalkMat, 1.0, 10, 10, 0.038, -0.06),
      buildShoulderRange(810, 917, 1, tunnelWalkMat, 1.0, 10, 10, 0.038, -0.06),
      buildShoulderRange(2309, 2404, -1, tunnelWalkMat, 1.0, 6, 6, 0.038, -0.06),
      buildShoulderRange(2309, 2404, 1, tunnelWalkMat, 1.0, 6, 6, 0.038, -0.06)
    );

    // Sector 2 (Tijuca: 2745..5115m)
    // Both sides = dark earth/gravel mountain shoulder
    this.group.add(
      buildShoulderRange(s2StartIdx, s2StopIdx, -1, dirtMat, 1.0, 20, 20, 0.022, -0.09),
      buildShoulderRange(s2StartIdx, s2StopIdx, 1, dirtMat, 1.0, 20, 20, 0.022, -0.09)
    );

    // Sector 3 (Barra da Tijuca: 5485..6912m, tapering cleanly before Tunnel 2 entrance)
    // Left = clean coastal grass/verge (ZERO red bike lane on -R!) | Right = coastal grass/sand beneath +R red cycleway
    this.group.add(
      buildShoulderRange(s3StartIdx, s3StopIdx, -1, grassMat, 1.0, 24, 14, 0.024, -0.09),
      buildShoulderRange(s3StartIdx, s3StopIdx, 1, grassMat, 1.0, 24, 14, 0.024, -0.09)
    );

    // 3b. Dimensional 3D Sidewalk / Calçada, Parking Bay, Continuous +R Red Cycleway & 38m Copacabana Beach Sand
    const buildSidewalkApron = (
      startRing: number,
      endRing: number,
      side: -1 | 1,
      mat: THREE.Material,
      widthM: number,
      innerOffsetM = 0,
      topLiftM = 0.065,
      refHalfRoad = false
    ): THREE.Mesh => {
      const count = endRing - startRing + 1;
      const ptsPerRing = 4;
      const positions = new Float32Array(count * ptsPerRing * 3);
      const uvs = new Float32Array(count * ptsPerRing * 2);
      const sgn = side < 0 ? -1 : 1;

      for (let li = 0; li < count; li++) {
        const gi = startRing + li;
        const wi = ((gi % WORLD_SEGMENTS) + WORLD_SEGMENTS) % WORLD_SEGMENTS;
        const f = frames[wi];
        const sCont = gi * WORLD_STEP_M;
        const v = sCont / SHOULDER_UV_REPEAT_M;
        const fade =
          Math.min(1, li / 10) *
          Math.min(1, (count - 1 - li) / 14) *
          (1 - getBridgeMask(f.s));
        const tuck = -0.34 * (1 - fade);
        const topY = topLiftM * fade + tuck;
        const stepY = -0.02 * fade + tuck;
        const botY = -0.26 * fade + tuck;

        const anchorW = refHalfRoad ? f.halfRoadW : f.wallHalfW - 0.04;
        const baseLat = sgn * (anchorW + innerOffsetM);
        const lats = [
          baseLat,
          baseLat + sgn * widthM,
          baseLat + sgn * (widthM + 0.14),
          baseLat + sgn * (widthM + 0.34),
        ];
        const ys = [topY, topY, stepY, botY];
        const us = [0, 0.78, 0.90, 1.0];
        const rBase = li * ptsPerRing;
        for (let k = 0; k < ptsPerRing; k++) {
          const p = (rBase + k) * 3;
          positions[p] = f.posX + f.rightX * lats[k] + f.upX * ys[k];
          positions[p + 1] = f.posY + f.rightY * lats[k] + f.upY * ys[k];
          positions[p + 2] = f.posZ + f.rightZ * lats[k] + f.upZ * ys[k];
          const u = (rBase + k) * 2;
          uvs[u] = us[k];
          uvs[u + 1] = v;
        }
      }
      const segs = count - 1;
      const indices = new Uint32Array(segs * 3 * 6);
      let ptr = 0;
      for (let i = 0; i < segs; i++) {
        const r0 = i * ptsPerRing;
        const r1 = r0 + ptsPerRing;
        for (let k = 0; k < 3; k++) {
          const a0 = r0 + k;
          const b0 = a0 + 1;
          const a1 = r1 + k;
          const b1 = a1 + 1;
          // Upward-facing (+Y) winding: (+right) x (+tangent) = +up
          if (side > 0) {
            indices[ptr++] = a0;
            indices[ptr++] = b0;
            indices[ptr++] = a1;
            indices[ptr++] = b0;
            indices[ptr++] = b1;
            indices[ptr++] = a1;
          } else {
            indices[ptr++] = a0;
            indices[ptr++] = a1;
            indices[ptr++] = b0;
            indices[ptr++] = b0;
            indices[ptr++] = a1;
            indices[ptr++] = b1;
          }
        }
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geom.setIndex(new THREE.BufferAttribute(indices, 1));
      geom.computeVertexNormals();
      const mesh = new THREE.Mesh(this.trackGeo(geom), mat);
      mesh.renderOrder = 2;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      return mesh;
    };

    // Clean flat horizontal +R red cycleway ([halfRoadW + 0.23, halfRoadW + 2.43], 2.20m) & separator ([+0.05, +0.23])
    // Terminates with straight edges perpendicular to T strictly outside both tunnels ([tunnelStart - 2m, tunnelEnd + 2m])
    // and strictly AFTER the Lagoon Bridge exit mureta ends (s >= 5510 m).
    const exteriorCycleMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: bikeTex,
        color: 0xef4444,
        roughness: 0.74,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
    );
    const exteriorSepMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.78,
        metalness: 0.04,
      })
    );
    const cycleSampleScratch = createRioSplineFrame();
    const buildRightCyclewayRibbon = (startS: number, endS: number): void => {
      const spanM = endS >= startS ? endS - startS : RIO_SPLINE_LENGTH_METERS - startS + endS;
      const steps = Math.max(1, Math.ceil(spanM / WORLD_STEP_M));
      const count = steps + 1;
      const cPos = new Float32Array(count * 2 * 3);
      const cNorm = new Float32Array(count * 2 * 3);
      const cUv = new Float32Array(count * 2 * 2);
      const sPos = new Float32Array(count * 4 * 3);
      const sUv = new Float32Array(count * 4 * 2);
      for (let li = 0; li < count; li++) {
        const dist = li === steps ? spanM : Math.min(spanM, li * WORLD_STEP_M);
        const sSample = (startS + dist) % RIO_SPLINE_LENGTH_METERS;
        sampleRioSplineInto(cycleSampleScratch, sSample);
        const f = cycleSampleScratch;
        const v = dist / 6.0;
        // Strict horizontal orthonormal right vector R = normalize(T x (0, 1, 0)) so start/end edges are perpendicular to T
        const tHorizLen = Math.hypot(f.tangentX, f.tangentZ) || 1;
        const hrx = -f.tangentZ / tHorizLen;
        const hrz = f.tangentX / tHorizLen;
        const cLatL = f.halfRoadW + 0.23;
        const cLatR = f.halfRoadW + 2.43;
        const cY = f.posY + 0.06;
        const i0 = li * 2;
        const p0 = i0 * 3;
        cPos[p0] = f.posX + hrx * cLatL;
        cPos[p0 + 1] = cY;
        cPos[p0 + 2] = f.posZ + hrz * cLatL;
        cNorm[p0] = 0;
        cNorm[p0 + 1] = 1;
        cNorm[p0 + 2] = 0;

        const p1 = (i0 + 1) * 3;
        cPos[p1] = f.posX + hrx * cLatR;
        cPos[p1 + 1] = cY;
        cPos[p1 + 2] = f.posZ + hrz * cLatR;
        cNorm[p1] = 0;
        cNorm[p1 + 1] = 1;
        cNorm[p1 + 2] = 0;

        cUv[i0 * 2] = 0;
        cUv[i0 * 2 + 1] = v;
        cUv[(i0 + 1) * 2] = 1;
        cUv[(i0 + 1) * 2 + 1] = v;

        const sLatL = f.halfRoadW + 0.05;
        const sLatR = f.halfRoadW + 0.23;
        const sepProf: readonly [number, number][] = [
          [sLatL, f.posY],
          [sLatL, f.posY + 0.16],
          [sLatR, f.posY + 0.16],
          [sLatR, f.posY],
        ];
        const si0 = li * 4;
        for (let k = 0; k < 4; k++) {
          const sp = (si0 + k) * 3;
          sPos[sp] = f.posX + hrx * sepProf[k][0];
          sPos[sp + 1] = sepProf[k][1];
          sPos[sp + 2] = f.posZ + hrz * sepProf[k][0];
          sUv[(si0 + k) * 2] = k / 3;
          sUv[(si0 + k) * 2 + 1] = v;
        }
      }
      const segs = count - 1;
      const cIdx = new Uint32Array(segs * 6);
      let cp = 0;
      for (let i = 0; i < segs; i++) {
        const r0 = i * 2;
        const r1 = r0 + 2;
        cIdx[cp++] = r0;
        cIdx[cp++] = r0 + 1;
        cIdx[cp++] = r1;
        cIdx[cp++] = r0 + 1;
        cIdx[cp++] = r1 + 1;
        cIdx[cp++] = r1;
      }
      const cGeom = new THREE.BufferGeometry();
      cGeom.setAttribute('position', new THREE.BufferAttribute(cPos, 3));
      cGeom.setAttribute('normal', new THREE.BufferAttribute(cNorm, 3));
      cGeom.setAttribute('uv', new THREE.BufferAttribute(cUv, 2));
      cGeom.setIndex(new THREE.BufferAttribute(cIdx, 1));
      const cMesh = new THREE.Mesh(this.trackGeo(cGeom), exteriorCycleMat);
      cMesh.renderOrder = 3;
      cMesh.castShadow = false;
      cMesh.receiveShadow = false;

      const sIdx = new Uint32Array(segs * 18);
      let sp = 0;
      for (let i = 0; i < segs; i++) {
        const r0 = i * 4;
        const r1 = r0 + 4;
        for (let k = 0; k < 3; k++) {
          const a0 = r0 + k;
          const b0 = a0 + 1;
          const a1 = r1 + k;
          const b1 = a1 + 1;
          sIdx[sp++] = a0;
          sIdx[sp++] = b0;
          sIdx[sp++] = a1;
          sIdx[sp++] = b0;
          sIdx[sp++] = b1;
          sIdx[sp++] = a1;
        }
      }
      const sGeom = new THREE.BufferGeometry();
      sGeom.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
      sGeom.setAttribute('uv', new THREE.BufferAttribute(sUv, 2));
      sGeom.setIndex(new THREE.BufferAttribute(sIdx, 1));
      sGeom.computeVertexNormals();
      const sMesh = new THREE.Mesh(this.trackGeo(sGeom), exteriorSepMat);
      sMesh.renderOrder = 3;
      sMesh.castShadow = false;
      sMesh.receiveShadow = false;
      this.group.add(cMesh, sMesh);
    };

    // Copacabana: Tunnel 2 exit + 2.0 m (7212 m) -> Tunnel 1 entry - 2.0 m (2438 m)
    // Barra: strictly AFTER bridge mureta end (5508 m -> 5510 m) -> Tunnel 2 entry - 2.0 m (6928 m)
    buildRightCyclewayRibbon(7212.0, 2438.0);
    buildRightCyclewayRibbon(5510.0, 6928.0);

    const copaApronMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: copaTex,
        color: 0xf4f1ea,
        roughness: 0.84,
        metalness: 0.0,
      })
    );
    const barraApronMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        roughness: 0.82,
        metalness: 0.04,
      })
    );
    // Single-draw-call merged -R sidewalk/parking ribbon with crisp perpendicular cutouts at every cross-street mouth
    const buildSidewalkApronWithCutouts = (
      startS: number,
      endS: number,
      mat: THREE.Material,
      widthM: number,
      innerOffsetM: number,
      topLiftM: number,
      refHalfRoad: boolean,
      cutouts: readonly CrossStreetSpec[]
    ): THREE.Mesh => {
      const intervals: Array<{ a: number; b: number }> = [];
      const mappedCuts: Array<{ a: number; b: number }> = [];
      for (let i = 0; i < cutouts.length; i++) {
        const c = cutouts[i];
        let mid = c.midS;
        if (startS < 0 && mid > RIO_SPLINE_LENGTH_METERS * 0.5) {
          mid -= RIO_SPLINE_LENGTH_METERS;
        }
        const ca = mid - c.width * 0.5;
        const cb = mid + c.width * 0.5;
        if (cb <= startS || ca >= endS) continue;
        mappedCuts.push({ a: Math.max(startS, ca), b: Math.min(endS, cb) });
      }
      mappedCuts.sort((u, v) => u.a - v.a);

      let cur = startS;
      for (let i = 0; i < mappedCuts.length; i++) {
        const mc = mappedCuts[i];
        if (mc.a - cur >= 0.8) {
          intervals.push({ a: cur, b: mc.a });
        }
        cur = Math.max(cur, mc.b);
      }
      if (endS - cur >= 0.8) {
        intervals.push({ a: cur, b: endS });
      }

      const posArr: number[] = [];
      const uvArr: number[] = [];
      const idxArr: number[] = [];
      const ptsPerRing = 4;

      for (let ii = 0; ii < intervals.length; ii++) {
        const seg = intervals[ii];
        const span = seg.b - seg.a;
        const steps = Math.max(2, Math.ceil(span / WORLD_STEP_M));
        const baseVert = posArr.length / 3;

        for (let li = 0; li <= steps; li++) {
          const sCont = li === steps ? seg.b : Math.min(seg.b, seg.a + li * WORLD_STEP_M);
          const sWrapped =
            ((sCont % RIO_SPLINE_LENGTH_METERS) + RIO_SPLINE_LENGTH_METERS) % RIO_SPLINE_LENGTH_METERS;
          sampleRioSplineInto(cycleSampleScratch, sWrapped);
          const f = cycleSampleScratch;
          const v = sCont / SHOULDER_UV_REPEAT_M;
          const fade =
            smoothstep(startS, startS + 30.0, sCont) *
            (1 - smoothstep(endS - 42.0, endS, sCont)) *
            (1 - getBridgeMask(f.s));
          const tuck = -0.34 * (1 - fade);
          const topY = topLiftM * fade + tuck;
          const stepY = -0.02 * fade + tuck;
          const botY = -0.26 * fade + tuck;

          const anchorW = refHalfRoad ? f.halfRoadW : f.wallHalfW - 0.04;
          const baseLat = -(anchorW + innerOffsetM);
          const lats = [
            baseLat,
            baseLat - widthM,
            baseLat - (widthM + 0.14),
            baseLat - (widthM + 0.34),
          ];
          const ys = [topY, topY, stepY, botY];
          const us = [0, 0.78, 0.90, 1.0];
          for (let k = 0; k < ptsPerRing; k++) {
            posArr.push(
              f.posX + f.rightX * lats[k] + f.upX * ys[k],
              f.posY + f.rightY * lats[k] + f.upY * ys[k],
              f.posZ + f.rightZ * lats[k] + f.upZ * ys[k]
            );
            uvArr.push(us[k], v);
          }
        }

        for (let i = 0; i < steps; i++) {
          const r0 = baseVert + i * ptsPerRing;
          const r1 = r0 + ptsPerRing;
          for (let k = 0; k < 3; k++) {
            const a0 = r0 + k;
            const b0 = a0 + 1;
            const a1 = r1 + k;
            const b1 = a1 + 1;
            idxArr.push(a0, a1, b0, b0, a1, b1);
          }
        }
      }

      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
      geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
      geom.setIndex(idxArr);
      geom.computeVertexNormals();
      geom.computeBoundingSphere();
      const mesh = new THREE.Mesh(this.trackGeo(geom), mat);
      mesh.renderOrder = 2;
      mesh.frustumCulled = true;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      return mesh;
    };

    const s1StartS = s1StartIdx * WORLD_STEP_M;
    const s1StopS = s1StopIdx * WORLD_STEP_M;
    const s3StartS = s3StartIdx * WORLD_STEP_M;
    const s3StopS = s3StopIdx * WORLD_STEP_M;

    this.group.add(
      // Copacabana -R dedicated gray parallel-parking bay: [-(halfRoadW + 2.60), -halfRoadW] (2.60 m), cleanly opened at cross-streets
      buildSidewalkApronWithCutouts(s1StartS, s1StopS, copaParkingLaneMat, 2.60, 0.0, 0.038, true, copaCrossStreetSpecs),
      // Copacabana -R Portuguese-wave building sidewalk: [-(halfRoadW + 6.40), -(halfRoadW + 2.60)] (3.80 m), cleanly opened at cross-streets
      buildSidewalkApronWithCutouts(s1StartS, s1StopS, copaApronMat, 3.80, 2.60, 0.095, true, copaCrossStreetSpecs),
      // Copacabana +R beachfront Portuguese-wave promenade: [halfRoadW + 2.43, halfRoadW + 7.63] (5.20 m)
      buildSidewalkApron(s1StartIdx, s1StopIdx, 1, copaApronMat, 5.20, 2.43, 0.095, true),
      // Barra -R clean condo sidewalk (2.0 m), cleanly opened at the 5 Barra access roads & +R beachfront walkway outside +R cycleway
      buildSidewalkApronWithCutouts(s3StartS, s3StopS, barraApronMat, 2.0, 0.0, 0.065, false, barraCrossStreetSpecs),
      buildSidewalkApron(s3StartIdx, s3StopIdx, 1, barraApronMat, 1.8, 2.43, 0.075, true)
    );

    // 3b-bis. Pre-Tunnel 1 (-R, s = 2346..2438 m) Textured Urban Plaza Apron + Low Retaining Wall + Transition Vegetation
    //         Closes the flat gray terrain gap beneath the final Copacabana buildings up to the Tunnel 1 portal hillside.
    const preT1StartS = 2346.0;
    const preT1EndS = 2438.0;
    const preT1Steps = Math.ceil((preT1EndS - preT1StartS) / WORLD_STEP_M);
    const preT1Count = preT1Steps + 1;
    const preT1Pts = 3;
    const preT1Pos = new Float32Array(preT1Count * preT1Pts * 3);
    const preT1Uv = new Float32Array(preT1Count * preT1Pts * 2);
    const preT1WallPos = new Float32Array(preT1Count * 4 * 3);
    const preT1WallUv = new Float32Array(preT1Count * 4 * 2);
    const preT1Shrubs: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; hex: number }> = [];
    const preT1ShrubPalette = [0x2f5e2c, 0x3b6e34, 0x264c24, 0x47773c];

    for (let li = 0; li < preT1Count; li++) {
      const sVal = li === preT1Steps ? preT1EndS : Math.min(preT1EndS, preT1StartS + li * WORLD_STEP_M);
      sampleRioSplineInto(cycleSampleScratch, sVal);
      const f = cycleSampleScratch;
      const tLen = Math.hypot(f.tangentX, f.tangentZ) || 1;
      const hrx = -f.tangentZ / tLen;
      const hrz = f.tangentX / tLen;
      const v = (sVal - preT1StartS) / SHOULDER_UV_REPEAT_M;
      const fadeIn = Math.min(1, li / 3);
      const yApron = f.posY + 0.04 * fadeIn - 0.14 * (1 - fadeIn);

      // Wide matte stone urban plaza apron from -(halfRoadW + 58 m) to -(halfRoadW + 2.55 m)
      const plazaLats = [-(f.halfRoadW + 58.0), -(f.halfRoadW + 18.0), -(f.halfRoadW + 2.55)];
      const plazaYs = [yApron + 0.06, yApron + 0.04, yApron + 0.02];
      const plazaUs = [0.0, 2.4, 3.6];
      const rBase = li * preT1Pts;
      for (let k = 0; k < preT1Pts; k++) {
        const p = (rBase + k) * 3;
        preT1Pos[p] = f.posX + hrx * plazaLats[k];
        preT1Pos[p + 1] = plazaYs[k];
        preT1Pos[p + 2] = f.posZ + hrz * plazaLats[k];
        preT1Uv[(rBase + k) * 2] = plazaUs[k];
        preT1Uv[(rBase + k) * 2 + 1] = v;
      }

      // Low urban retaining curb/wall along the -R sidewalk-to-hillside transition (h = 0.72 m)
      const wallFade = Math.min(1, li / 4);
      const wallLatOuter = -(f.halfRoadW + 6.90 + 3.4 * smoothstep(2405, 2438, sVal));
      const wallLatInner = wallLatOuter + 0.48;
      const wallTopY = f.posY + 0.04 + 0.68 * wallFade;
      const wallBotY = f.posY - 0.24;
      const wProf: readonly [number, number][] = [
        [wallLatOuter, wallBotY],
        [wallLatOuter, wallTopY],
        [wallLatInner, wallTopY],
        [wallLatInner, wallBotY],
      ];
      const wb = li * 4;
      for (let k = 0; k < 4; k++) {
        const wp = (wb + k) * 3;
        preT1WallPos[wp] = f.posX + hrx * wProf[k][0];
        preT1WallPos[wp + 1] = wProf[k][1];
        preT1WallPos[wp + 2] = f.posZ + hrz * wProf[k][0];
        preT1WallUv[(wb + k) * 2] = k / 3;
        preT1WallUv[(wb + k) * 2 + 1] = v;
      }

      // Transition Atlantic shrubs embedded at groundY - 0.25 m behind the low retaining wall approaching the hillside
      if (sVal >= 2368 && sVal <= 2436 && li % 2 === 0) {
        const rows = sVal >= 2402 ? [10.8, 17.5, 26.0, 36.0] : [9.6, 15.2];
        for (let ri = 0; ri < rows.length; ri++) {
          const latS = -(f.halfRoadW + rows[ri] + (hash01(sVal * 0.73 + ri * 17) - 0.5) * 2.6);
          const sc = (sVal >= 2402 ? 1.55 : 1.05) + hash01(sVal * 1.19 + ri * 9) * 1.25;
          const sy = sc * 0.74;
          const groundY = yApron + 0.04;
          preT1Shrubs.push({
            x: f.posX + hrx * latS,
            y: groundY - 0.25 + sy * 0.82,
            z: f.posZ + hrz * latS,
            sx: sc * 1.28,
            sy,
            sz: sc * 1.16,
            ry: hash01(sVal * 2.31 + ri * 13) * Math.PI * 2,
            hex: preT1ShrubPalette[(li + ri) % preT1ShrubPalette.length],
          });
        }
      }
    }

    const preT1Idx = new Uint32Array(preT1Steps * (preT1Pts - 1) * 6);
    let ptPtr = 0;
    for (let i = 0; i < preT1Steps; i++) {
      const r0 = i * preT1Pts;
      const r1 = r0 + preT1Pts;
      for (let k = 0; k < preT1Pts - 1; k++) {
        const a0 = r0 + k;
        const b0 = a0 + 1;
        const a1 = r1 + k;
        const b1 = a1 + 1;
        preT1Idx[ptPtr++] = a0;
        preT1Idx[ptPtr++] = b0;
        preT1Idx[ptPtr++] = a1;
        preT1Idx[ptPtr++] = b0;
        preT1Idx[ptPtr++] = b1;
        preT1Idx[ptPtr++] = a1;
      }
    }
    const preT1Geom = new THREE.BufferGeometry();
    preT1Geom.setAttribute('position', new THREE.BufferAttribute(preT1Pos, 3));
    preT1Geom.setAttribute('uv', new THREE.BufferAttribute(preT1Uv, 2));
    preT1Geom.setIndex(new THREE.BufferAttribute(preT1Idx, 1));
    preT1Geom.computeVertexNormals();
    const preT1PlazaMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: copaTex,
        color: 0xd8d2c6,
        roughness: 0.90,
        metalness: 0.0,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const preT1PlazaMesh = new THREE.Mesh(this.trackGeo(preT1Geom), preT1PlazaMat);
    preT1PlazaMesh.renderOrder = 1;
    preT1PlazaMesh.castShadow = false;
    preT1PlazaMesh.receiveShadow = false;

    const preT1WallIdx = new Uint32Array(preT1Steps * 18);
    let pwPtr = 0;
    for (let i = 0; i < preT1Steps; i++) {
      const r0 = i * 4;
      const r1 = r0 + 4;
      for (let k = 0; k < 3; k++) {
        const a0 = r0 + k;
        const b0 = a0 + 1;
        const a1 = r1 + k;
        const b1 = a1 + 1;
        preT1WallIdx[pwPtr++] = a0;
        preT1WallIdx[pwPtr++] = b0;
        preT1WallIdx[pwPtr++] = a1;
        preT1WallIdx[pwPtr++] = b0;
        preT1WallIdx[pwPtr++] = b1;
        preT1WallIdx[pwPtr++] = a1;
      }
    }
    const preT1WallGeom = new THREE.BufferGeometry();
    preT1WallGeom.setAttribute('position', new THREE.BufferAttribute(preT1WallPos, 3));
    preT1WallGeom.setAttribute('uv', new THREE.BufferAttribute(preT1WallUv, 2));
    preT1WallGeom.setIndex(new THREE.BufferAttribute(preT1WallIdx, 1));
    preT1WallGeom.computeVertexNormals();
    const preT1WallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: stoneTex,
        color: 0xbcb6aa,
        roughness: 0.90,
        metalness: 0.0,
      })
    );
    const preT1WallMesh = new THREE.Mesh(this.trackGeo(preT1WallGeom), preT1WallMat);
    preT1WallMesh.renderOrder = 2;
    preT1WallMesh.castShadow = false;
    preT1WallMesh.receiveShadow = false;

    const preT1ShrubGeom = this.trackGeo(new THREE.IcosahedronGeometry(1.0, 0));
    const preT1ShrubMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.90,
        metalness: 0.0,
        flatShading: true,
      })
    );
    const preT1ShrubInst = new THREE.InstancedMesh(
      preT1ShrubGeom,
      preT1ShrubMat,
      Math.max(1, preT1Shrubs.length)
    );
    for (let i = 0; i < preT1Shrubs.length; i++) {
      const sh = preT1Shrubs[i];
      this.dummy.position.set(sh.x, sh.y, sh.z);
      this.dummy.rotation.set(0, sh.ry, 0);
      this.dummy.scale.set(sh.sx, sh.sy, sh.sz);
      this.dummy.updateMatrix();
      preT1ShrubInst.setMatrixAt(i, this.dummy.matrix);
      this.tempColor.setHex(sh.hex);
      preT1ShrubInst.setColorAt(i, this.tempColor);
    }
    preT1ShrubInst.visible = preT1Shrubs.length > 0;
    preT1ShrubInst.frustumCulled = true;
    preT1ShrubInst.castShadow = false;
    preT1ShrubInst.receiveShadow = false;
    preT1ShrubInst.instanceMatrix.needsUpdate = true;
    if (preT1ShrubInst.instanceColor) preT1ShrubInst.instanceColor.needsUpdate = true;
    preT1ShrubInst.computeBoundingSphere();
    this.group.add(preT1PlazaMesh, preT1WallMesh, preT1ShrubInst);

    // 3c. Wide 38.0 m Copacabana Golden Sand Beach ([halfRoadW + 7.63, halfRoadW + 45.63]) sloping gently to ocean shoreline
    const beachStartRing = s1StartIdx;
    const beachEndRing = s1StopIdx;
    const beachCount = beachEndRing - beachStartRing + 1;
    const beachPts = 4;
    const beachPos = new Float32Array(beachCount * beachPts * 3);
    const beachUv = new Float32Array(beachCount * beachPts * 2);
    for (let li = 0; li < beachCount; li++) {
      const gi = beachStartRing + li;
      const wi = ((gi % WORLD_SEGMENTS) + WORLD_SEGMENTS) % WORLD_SEGMENTS;
      const f = frames[wi];
      const v = (gi * WORLD_STEP_M) / 18.0;
      const fade = Math.min(1, li / 10) * Math.min(1, (beachCount - 1 - li) / 14);
      const lats = [
        f.halfRoadW + 7.55,
        f.halfRoadW + 20.5,
        f.halfRoadW + 39.0,
        f.halfRoadW + 45.63,
      ];
      const ys = [
        (f.posY - 0.06) * fade + (OCEAN_Y - 1.5) * (1 - fade),
        (f.posY * 0.55 - 0.16) * fade + (OCEAN_Y - 1.5) * (1 - fade),
        0.0 * fade + (OCEAN_Y - 1.5) * (1 - fade),
        OCEAN_Y - 0.45,
      ];
      const us = [0, 0.34, 0.82, 1.0];
      const rBase = li * beachPts;
      for (let k = 0; k < beachPts; k++) {
        const p = (rBase + k) * 3;
        beachPos[p] = f.posX + f.rightX * lats[k];
        beachPos[p + 1] = ys[k];
        beachPos[p + 2] = f.posZ + f.rightZ * lats[k];
        const u = (rBase + k) * 2;
        beachUv[u] = us[k] * 4.0;
        beachUv[u + 1] = v;
      }
    }
    const beachSegs = beachCount - 1;
    const beachIdx = new Uint32Array(beachSegs * (beachPts - 1) * 6);
    let bp = 0;
    for (let i = 0; i < beachSegs; i++) {
      const r0 = i * beachPts;
      const r1 = r0 + beachPts;
      for (let k = 0; k < beachPts - 1; k++) {
        const a0 = r0 + k;
        const b0 = a0 + 1;
        const a1 = r1 + k;
        const b1 = a1 + 1;
        beachIdx[bp++] = a0;
        beachIdx[bp++] = b0;
        beachIdx[bp++] = a1;
        beachIdx[bp++] = b0;
        beachIdx[bp++] = b1;
        beachIdx[bp++] = a1;
      }
    }
    const beachGeom = new THREE.BufferGeometry();
    beachGeom.setAttribute('position', new THREE.BufferAttribute(beachPos, 3));
    beachGeom.setAttribute('uv', new THREE.BufferAttribute(beachUv, 2));
    beachGeom.setIndex(new THREE.BufferAttribute(beachIdx, 1));
    beachGeom.computeVertexNormals();
    const beachMesh = new THREE.Mesh(this.trackGeo(beachGeom), sandMat);
    beachMesh.renderOrder = 1;
    beachMesh.castShadow = false;
    beachMesh.receiveShadow = false;
    this.group.add(beachMesh);

    // 3d. Solid Barra da Tijuca Golden Sand Beach Strip (s = 5625..6855 m, strictly clear of Lagoon Bridge headland & Tunnel 2 approach)
    const barraBeachStartRing = Math.round(5625 / WORLD_STEP_M);
    const barraBeachEndRing = Math.round(6855 / WORLD_STEP_M);
    const barraBeachCount = barraBeachEndRing - barraBeachStartRing + 1;
    const barraBeachPos = new Float32Array(barraBeachCount * beachPts * 3);
    const barraBeachUv = new Float32Array(barraBeachCount * beachPts * 2);
    for (let li = 0; li < barraBeachCount; li++) {
      const gi = barraBeachStartRing + li;
      const wi = ((gi % WORLD_SEGMENTS) + WORLD_SEGMENTS) % WORLD_SEGMENTS;
      const f = frames[wi];
      const v = (gi * WORLD_STEP_M) / 18.0;
      const fade = Math.min(1, li / 14) * Math.min(1, (barraBeachCount - 1 - li) / 14);
      const lats = [
        f.halfRoadW + 4.15,
        f.halfRoadW + 15.5,
        f.halfRoadW + 29.5,
        f.halfRoadW + 37.5,
      ];
      const ys = [
        (f.posY - 0.10) * fade + (OCEAN_Y - 1.5) * (1 - fade),
        (f.posY * 0.60 - 0.24) * fade + (OCEAN_Y - 1.5) * (1 - fade),
        -0.18 * fade + (OCEAN_Y - 1.5) * (1 - fade),
        OCEAN_Y - 0.50,
      ];
      const us = [0, 0.34, 0.78, 1.0];
      const rBase = li * beachPts;
      for (let k = 0; k < beachPts; k++) {
        const p = (rBase + k) * 3;
        barraBeachPos[p] = f.posX + f.rightX * lats[k];
        barraBeachPos[p + 1] = ys[k];
        barraBeachPos[p + 2] = f.posZ + f.rightZ * lats[k];
        const u = (rBase + k) * 2;
        barraBeachUv[u] = us[k] * 3.2;
        barraBeachUv[u + 1] = v;
      }
    }
    const barraBeachSegs = barraBeachCount - 1;
    const barraBeachIdx = new Uint32Array(barraBeachSegs * (beachPts - 1) * 6);
    let bbp = 0;
    for (let i = 0; i < barraBeachSegs; i++) {
      const r0 = i * beachPts;
      const r1 = r0 + beachPts;
      for (let k = 0; k < beachPts - 1; k++) {
        const a0 = r0 + k;
        const b0 = a0 + 1;
        const a1 = r1 + k;
        const b1 = a1 + 1;
        barraBeachIdx[bbp++] = a0;
        barraBeachIdx[bbp++] = b0;
        barraBeachIdx[bbp++] = a1;
        barraBeachIdx[bbp++] = b0;
        barraBeachIdx[bbp++] = b1;
        barraBeachIdx[bbp++] = a1;
      }
    }
    const barraBeachGeom = new THREE.BufferGeometry();
    barraBeachGeom.setAttribute('position', new THREE.BufferAttribute(barraBeachPos, 3));
    barraBeachGeom.setAttribute('uv', new THREE.BufferAttribute(barraBeachUv, 2));
    barraBeachGeom.setIndex(new THREE.BufferAttribute(barraBeachIdx, 1));
    barraBeachGeom.computeVertexNormals();
    const barraBeachMesh = new THREE.Mesh(this.trackGeo(barraBeachGeom), sandMat);
    barraBeachMesh.renderOrder = 1;
    barraBeachMesh.castShadow = false;
    barraBeachMesh.receiveShadow = false;
    this.group.add(barraBeachMesh);

    // ------------------------------------------------------------------------
    // 4. PHYSICAL CHAMFERED BARRIERS AT ±wallHalfW
    //    - Sector 2: stone wall (~0.95m), OPEN/LOWERED on RIGHT during Mirante (3820..4220m)
    //    - Sectors 1 & 3: discreet coastal curb/wall (~0.55m)
    // ------------------------------------------------------------------------
    const buildChamferedBarrierRange = (
      startRing: number,
      endRing: number,
      side: -1 | 1,
      mat: THREE.Material,
      heightFn: (f: RioSplineFrame, localIdx: number, count: number) => number,
      closedNormals: boolean
    ): THREE.Mesh => {
      const count = endRing - startRing + 1;
      const ptsPerRing = 6;
      const vertCount = count * ptsPerRing;
      const positions = new Float32Array(vertCount * 3);
      const uvs = new Float32Array(vertCount * 2);

      for (let localIdx = 0; localIdx < count; localIdx++) {
        const globalIdx = startRing + localIdx;
        const wrappedIdx = ((globalIdx % WORLD_SEGMENTS) + WORLD_SEGMENTS) % WORLD_SEGMENTS;
        const f = frames[wrappedIdx];
        const sContinuum = globalIdx * WORLD_STEP_M;
        const v = sContinuum / BARRIER_UV_REPEAT_M;
        const h = heightFn(f, localIdx, count);
        const chamferDrop = Math.max(0, Math.min(0.09, h * 0.25));

        const baseLat = side < 0 ? -f.wallHalfW : f.wallHalfW;
        const rBase = localIdx * ptsPerRing;

        // Cross-section strictly monotonic from -X to +X so (P_k(i), P_{k+1}(i), P_k(i+1)) points outward
        const offsetsLat: readonly [number, number, number, number, number, number] =
          side < 0
            ? [-0.52, -0.48, -0.36, -0.12, 0.0, 0.0]
            : [0.0, 0.0, 0.12, 0.36, 0.48, 0.52];
        const offsetsY: readonly [number, number, number, number, number, number] =
          side < 0
            ? [-0.26, h - chamferDrop, h, h, h - chamferDrop, -0.26]
            : [-0.26, h - chamferDrop, h, h, h - chamferDrop, -0.26];
        const uCoords: readonly [number, number, number, number, number, number] = [
          0, 0.25, 0.4, 0.6, 0.75, 1.0,
        ];

        for (let k = 0; k < ptsPerRing; k++) {
          const lat = baseLat + offsetsLat[k];
          const yOff = offsetsY[k];
          const p = (rBase + k) * 3;
          positions[p] = f.posX + f.rightX * lat + f.upX * yOff;
          positions[p + 1] = f.posY + f.rightY * lat + f.upY * yOff;
          positions[p + 2] = f.posZ + f.rightZ * lat + f.upZ * yOff;
          const u = (rBase + k) * 2;
          uvs[u] = uCoords[k];
          uvs[u + 1] = v;
        }
      }

      const segCount = count - 1;
      const quadsPerSeg = ptsPerRing - 1;
      const indices = new Uint32Array(segCount * quadsPerSeg * 6);
      let ptr = 0;
      for (let i = 0; i < segCount; i++) {
        const row0 = i * ptsPerRing;
        const row1 = row0 + ptsPerRing;
        for (let k = 0; k < quadsPerSeg; k++) {
          const a0 = row0 + k;
          const b0 = a0 + 1;
          const a1 = row1 + k;
          const b1 = a1 + 1;
          indices[ptr++] = a0;
          indices[ptr++] = b0;
          indices[ptr++] = a1;
          indices[ptr++] = b0;
          indices[ptr++] = b1;
          indices[ptr++] = a1;
        }
      }

      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geom.setIndex(new THREE.BufferAttribute(indices, 1));
      geom.computeVertexNormals();

      // Seamless normal stitching if closed loop
      if (closedNormals) {
        const normAttr = geom.attributes.normal as THREE.BufferAttribute;
        for (let k = 0; k < ptsPerRing; k++) {
          const iStart = k;
          const iEnd = segCount * ptsPerRing + k;
          const nx = (normAttr.getX(iStart) + normAttr.getX(iEnd)) * 0.5;
          const ny = (normAttr.getY(iStart) + normAttr.getY(iEnd)) * 0.5;
          const nz = (normAttr.getZ(iStart) + normAttr.getZ(iEnd)) * 0.5;
          const len = Math.max(1e-6, Math.hypot(nx, ny, nz));
          normAttr.setXYZ(iStart, nx / len, ny / len, nz / len);
          normAttr.setXYZ(iEnd, nx / len, ny / len, nz / len);
        }
      }

      const mesh = new THREE.Mesh(this.trackGeo(geom), mat);
      mesh.renderOrder = 3;
      return mesh;
    };

    // Calibrated coastal barrier (~0.52m) in Sectors 1 & 3:
    // Retained strictly on the outer side of curves requiring containment (e.g. pre-tunnel sweep,
    // technical outside edges), and COMPLETELY OPEN / REMOVED on straights and across the
    // Barra Grass Chicane (6150..6650 m) where the drivable corridor expands to ±23.0m.
    const coastalBarrierHeight = (side: -1 | 1) => (f: RioSplineFrame): number => {
      const s = f.s;
      // Barra Grass Chicane (6150..6650 m): 100% open, zero barrier on both sides!
      if (s >= 6120 && s <= 6680) return -0.32;
      // Lagoon Bridge (5100..5500 m): handled by bridge railings
      if (isOnBridge(s, 15)) return -0.32;
      // Tunnels (2440..2740 m & 6930..7210 m): handled by tunnel walls & portal frames
      if (isNearTunnel(s, 8)) return -0.32;

      // Tijuca (Sector 2): handled by tijuca stone parapet wall
      const inTijuca =
        smoothstep(RIO_SECTOR_1_END - 50, RIO_SECTOR_1_END + 50, s) *
        (1 - smoothstep(RIO_SECTOR_2_END - 50, RIO_SECTOR_2_END + 50, s));
      if (inTijuca > 0.75) return -0.32;

      // Sectors 1 & 3: keep barrier ONLY on outer side of curves requiring containment
      const isRightTurn = f.curvature > 0;
      const isOuter = (isRightTurn && side < 0) || (!isRightTurn && side > 0);
      const absK = Math.abs(f.curvature);

      // Pre-tunnel containment curves:
      const isPreTunnel1 = s >= 2200 && s <= 2440 && side < 0;
      const isPreTunnel2 = s >= 6750 && s <= 6930 && isOuter;

      const needsContainment = (isOuter && absK >= 0.007) || isPreTunnel1 || isPreTunnel2;
      if (!needsContainment) return -0.32;

      const strength = THREE.MathUtils.clamp((absK - 0.005) / 0.004, 0.45, 1.0);
      return 0.52 * strength;
    };

    this.group.add(
      buildChamferedBarrierRange(0, WORLD_SEGMENTS, -1, coastalCurbWallMat, coastalBarrierHeight(-1), true),
      buildChamferedBarrierRange(0, WORLD_SEGMENTS, 1, coastalCurbWallMat, coastalBarrierHeight(1), true)
    );

    // Tijuca stone parapet wall (~0.95m) on Sector 2, lowered/opened on RIGHT at Mirante (3820..4220m)
    // and dipped beneath Lagoon Bridge open guardrails (5100..5500m)
    const tijucaWallStart = s2StartIdx + 2;
    const tijucaWallEnd = s2StopIdx + 20;
    const tijucaLeftHeight = (f: RioSplineFrame, localIdx: number, count: number): number => {
      const fade =
        Math.min(1, localIdx / 20) * Math.min(1, (count - 1 - localIdx) / 20);
      const onBridge = getBridgeMask(f.s);
      return -0.25 + 1.2 * fade * (1 - onBridge); // peaks at +0.95m
    };
    const tijucaRightHeight = (f: RioSplineFrame, localIdx: number, count: number): number => {
      if (f.openRightCliff) return -0.32;
      const fade =
        Math.min(1, localIdx / 20) * Math.min(1, (count - 1 - localIdx) / 20);
      // Completely open right cliff across RIO_OPEN_RIGHT_CLIFF_RANGE (3820..4480 m) with smooth 20 m underground taper
      const openIn = smoothstep(3800, 3820, f.s);
      const openOut = 1 - smoothstep(4480, 4500, f.s);
      const openCliff = clamp01(openIn * openOut);
      const onBridge = getBridgeMask(f.s);
      const keepWall = (1 - openCliff) * (1 - onBridge);
      return -0.32 + (0.95 + 0.32) * fade * keepWall;
    };
    this.group.add(
      buildChamferedBarrierRange(
        tijucaWallStart,
        tijucaWallEnd,
        -1,
        stoneWallMat,
        tijucaLeftHeight,
        false
      ),
      buildChamferedBarrierRange(
        tijucaWallStart,
        tijucaWallEnd,
        1,
        stoneWallMat,
        tijucaRightHeight,
        false
      )
    );

    // ------------------------------------------------------------------------
    // 5. CONTINUOUS CONTINENTAL HEIGHTFIELD TERRAIN (SINGLE DRAW CALL, VERTEX COLORS)
    //    Replaces legacy left/right terrain skirts, Tijuca ridge strips & segmented tunnel shells
    // ------------------------------------------------------------------------
    const continentalTerrain = createRioContinentalTerrain({
      oceanY: OCEAN_Y,
      tunnels: RIO_TUNNEL_RANGES,
      bridgeStartS: RIO_BRIDGE_START_S,
      bridgeEndS: RIO_BRIDGE_END_S,
    });
    this.trackGeo(continentalTerrain.geometry);
    this.trackMat(continentalTerrain.material);
    this.trackTex(continentalTerrain.texture);
    this.group.add(continentalTerrain.mesh);

    // ------------------------------------------------------------------------
    // 6. STATIC WORLD OCEAN (48,000 x 48,000 m, RADIUS = 24,000 m AT y = -1.35 m CENTERED ON CIRCUIT)
    // ------------------------------------------------------------------------
    const summary = getRioSplineGeometrySummary();
    const centerX = (summary.minX + summary.maxX) * 0.5;
    const centerZ = (summary.minZ + summary.maxZ) * 0.5;

    // Shared horizon-fog attenuation so ocean, distant landmark bases & bondinho cables share identical atmospheric haze
    // (prevents fog:false mountains/cables from looking cut/floating over a fogged-out sea while keeping peaks readable)
    const applyHorizonFog = <T extends THREE.Material>(
      mat: T,
      fogScale: number,
      maxFog = 1.0
    ): T => {
      if ('fog' in mat) {
        (mat as THREE.Material & { fog: boolean }).fog = true;
      }
      mat.customProgramCacheKey = () => `rio_hfog_${mat.type}_${fogScale}_${maxFog}`;
      mat.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <fog_fragment>',
          `#ifdef USE_FOG
            #ifdef FOG_EXP2
              float rioFogD = fogDensity * ${fogScale.toFixed(3)};
              float fogFactor = 1.0 - exp( - rioFogD * rioFogD * vFogDepth * vFogDepth );
            #else
              float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
            #endif
            gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, clamp( fogFactor, 0.0, ${maxFog.toFixed(3)} ) );
          #endif`
        );
      };
      return mat;
    };

    const oceanGeom = this.trackGeo(new THREE.PlaneGeometry(OCEAN_SIZE_M, OCEAN_SIZE_M, 16, 16));
    oceanGeom.rotateX(-Math.PI / 2);
    this.oceanMat = this.trackMat(
      applyHorizonFog(
        new THREE.MeshStandardMaterial({
          map: this.oceanTex,
          color: 0x050e1f,
          roughness: 0.28,
          metalness: 0.15,
          envMapIntensity: 0.35,
          emissive: 0x07152e,
          emissiveIntensity: 0.10,
          fog: true,
        }),
        0.46,
        1.0
      )
    );
    const oceanMesh = new THREE.Mesh(oceanGeom, this.oceanMat);
    oceanMesh.position.set(centerX, OCEAN_Y, centerZ);
    oceanMesh.renderOrder = -5;
    oceanMesh.frustumCulled = false;
    oceanMesh.castShadow = false;
    oceanMesh.receiveShadow = false;
    this.group.add(oceanMesh);

    // 6b. Lightweight Procedural Nocturnal Sky Cloud Canopy + 18 Instanced Horizon Cloud Banks (smooth zenith & horizon fade, dithering: true)
    this.skyCloudTex = this.trackTex(createSkyCloudTexture());
    const softMistTex = this.trackTex(createSoftMistTexture());
    this.skyCloudMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.skyCloudTex,
        color: 0x2e4266,
        transparent: true,
        opacity: 0.13,
        depthWrite: false,
        fog: false,
        dithering: true,
        side: THREE.BackSide,
      })
    );
    this.skyCloudMat.customProgramCacheKey = () => 'rio_skycloud_zenith_fade_v3';
    this.skyCloudMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vCloudSphereDir;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vCloudSphereDir = vec3(position.x / 1.18, position.y / 0.42, position.z / 1.18);`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vCloudSphereDir;`
        )
        .replace(
          '#include <alphamap_fragment>',
          `#include <alphamap_fragment>
          float cloudElev = normalize(vCloudSphereDir).y;
          float zenithFade = 1.0 - smoothstep(0.62, 0.86, cloudElev);
          float horizonFade = smoothstep(0.18, 0.48, cloudElev);
          diffuseColor.a *= zenithFade * horizonFade;`
        );
    };
    const skyCloudDomeGeom = this.trackGeo(
      new THREE.SphereGeometry(1850, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.46)
    );
    skyCloudDomeGeom.scale(1.18, 0.42, 1.18);
    const skyCloudDome = new THREE.Mesh(skyCloudDomeGeom, this.skyCloudMat);
    skyCloudDome.position.set(centerX, -140, centerZ);
    skyCloudDome.renderOrder = -4;
    skyCloudDome.frustumCulled = false;
    skyCloudDome.castShadow = false;
    skyCloudDome.receiveShadow = false;
    skyCloudDome.matrixAutoUpdate = false;
    skyCloudDome.updateMatrix();
    this.group.add(skyCloudDome);

    this.skyCloudBankMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: softMistTex,
        color: 0x26395c,
        transparent: true,
        opacity: 0.10,
        depthWrite: false,
        fog: false,
        dithering: true,
        side: THREE.DoubleSide,
      })
    );
    const skyCloudBankGeom = this.trackGeo(new THREE.PlaneGeometry(1, 1));
    const skyCloudBankCount = 18;
    const skyCloudBankInst = new THREE.InstancedMesh(
      skyCloudBankGeom,
      this.skyCloudBankMat,
      skyCloudBankCount
    );
    this.skyCloudRingGroup = new THREE.Group();
    this.skyCloudRingGroup.position.set(centerX, 0, centerZ);
    for (let i = 0; i < skyCloudBankCount; i++) {
      const ang = (i / skyCloudBankCount) * Math.PI * 2 + (hash01(i * 4.3 + 1.7) - 0.5) * 0.16;
      const rad = 1120 + hash01(i * 7.9 + 3.1) * 480;
      const cy = 285 + hash01(i * 5.3 + 2.9) * 180;
      const cw = 290 + hash01(i * 6.7 + 1.3) * 210;
      const ch = 92 + hash01(i * 3.7 + 4.1) * 68;
      this.dummy.position.set(Math.cos(ang) * rad, cy, Math.sin(ang) * rad);
      this.dummy.rotation.set(
        -0.16 - hash01(i * 2.1) * 0.18,
        Math.atan2(-Math.cos(ang), -Math.sin(ang)),
        (hash01(i * 8.3) - 0.5) * 0.08
      );
      this.dummy.scale.set(cw, ch, 1);
      this.dummy.updateMatrix();
      skyCloudBankInst.setMatrixAt(i, this.dummy.matrix);
    }
    skyCloudBankInst.instanceMatrix.needsUpdate = true;
    skyCloudBankInst.frustumCulled = false;
    skyCloudBankInst.castShadow = false;
    skyCloudBankInst.receiveShadow = false;
    skyCloudBankInst.renderOrder = -4;
    skyCloudBankInst.matrixAutoUpdate = false;
    skyCloudBankInst.updateMatrix();
    this.skyCloudRingGroup.add(skyCloudBankInst);
    this.group.add(this.skyCloudRingGroup);

    // 6c. Rio Vista Ring: seamless 360° nocturnal horizon mountain & skyline cylinder (radius 2050 m, height 260 m, base y = -25 m < OCEAN_Y)
    const vistaRingTex = this.trackTex(createVistaRingTexture());
    this.vistaRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: vistaRingTex,
        color: 0x16243d,
        transparent: true,
        opacity: 0.56,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        dithering: true,
      })
    );
    const vistaRingGeom = this.trackGeo(
      new THREE.CylinderGeometry(2050, 2050, 260, 48, 1, true)
    );
    const rioVistaRing = new THREE.Mesh(vistaRingGeom, this.vistaRingMat);
    rioVistaRing.position.set(centerX, 105.0, centerZ); // base at y = 105 - 130 = -25.0 m (< OCEAN_Y = -1.35 m), top at +235.0 m
    rioVistaRing.renderOrder = -3;
    rioVistaRing.frustumCulled = false;
    rioVistaRing.castShadow = false;
    rioVistaRing.receiveShadow = false;
    rioVistaRing.matrixAutoUpdate = false;
    rioVistaRing.updateMatrix();
    this.group.add(rioVistaRing);

    // ------------------------------------------------------------------------
    // 7. TIJUCA MASSIF BASE & ICONIC RIO LOW-POLY LANDMARKS IN WORLD SPACE
    //    (Derived from new spline sightlines & checked for >= 185 m track clearance)
    // ------------------------------------------------------------------------
    const lmScratch = createRioSplineFrame();
    const enforceLandmarkClearance = (
      rawX: number,
      rawZ: number,
      minClearanceM = 190
    ): { x: number; z: number; minDist: number } => {
      let lx = rawX;
      let lz = rawZ;
      let minDist = Infinity;
      for (let pass = 0; pass < 3; pass++) {
        let nearX = 0;
        let nearZ = 0;
        let nearD2 = Infinity;
        for (let i = 0; i < WORLD_SEGMENTS; i += 4) {
          const f = frames[i];
          const dx = lx - f.posX;
          const dz = lz - f.posZ;
          const d2 = dx * dx + dz * dz;
          if (d2 < nearD2) {
            nearD2 = d2;
            nearX = f.posX;
            nearZ = f.posZ;
          }
        }
        const d = Math.sqrt(nearD2);
        minDist = d;
        if (d < minClearanceM && d > 1e-4) {
          const push = (minClearanceM + 8) / d;
          lx = nearX + (lx - nearX) * push;
          lz = nearZ + (lz - nearZ) * push;
          minDist = minClearanceM + 8;
        } else {
          break;
        }
      }
      return { x: lx, z: lz, minDist };
    };

    // Organic procedural granite + climbing Atlantic forest CanvasTexture shared by Corcovado & Pão de Açúcar
    const rioRockForestTex = this.trackTex(createRioGraniteForestTexture());
    const massifMat = this.trackMat(
      applyHorizonFog(
        new THREE.MeshStandardMaterial({
          map: rioRockForestTex,
          color: 0x6c9c68,
          roughness: 0.90,
          metalness: 0.0,
          emissive: 0x0e1a0e,
          emissiveIntensity: 0.12,
          flatShading: true,
          fog: true,
        }),
        0.34,
        0.78
      )
    );

    // Pre-compute Pão de Açúcar & Copacabana reference anchors so Cristo Redentor faces Copacabana / Pão de Açúcar
    // Pushed +220 m further offshore into Guanabara Bay (+775 m along +R vs +555 m) so massif sits monumentally across the bay
    sampleRioSplineInto(lmScratch, 820);
    const paoPos = enforceLandmarkClearance(
      lmScratch.posX + lmScratch.rightX * 775 + lmScratch.tangentX * 165,
      lmScratch.posZ + lmScratch.rightZ * 775 + lmScratch.tangentZ * 165,
      640
    );
    sampleRioSplineInto(lmScratch, 550);
    const copaRefX = lmScratch.posX;
    const copaRefZ = lmScratch.posZ;

    // Cristo Redentor atop Corcovado: derived along left-forward sightline of Tijuca climb (s ~ 2950..3620 m)
    sampleRioSplineInto(lmScratch, 3360);
    const corcovadoPos = enforceLandmarkClearance(
      lmScratch.posX - lmScratch.rightX * 360 + lmScratch.tangentX * 80,
      lmScratch.posZ - lmScratch.rightZ * 360 + lmScratch.tangentZ * 80,
      195
    );
    const massifPos = enforceLandmarkClearance(
      corcovadoPos.x + 55,
      corcovadoPos.z + 35,
      185
    );

    // Helper: deformed asymmetric LatheGeometry peak with crisp faceted granite crags & flat summit plateau
    const buildFacetedPeakLathe = (
      profile: ReadonlyArray<readonly [number, number]>,
      radialSegs: number,
      asymCos: number,
      asymSin2: number,
      leanXPerM: number,
      leanZPerM: number,
      yBase: number,
      seed: number,
      topColorHex?: number,
      midColorHex?: number,
      baseColorHex?: number
    ): THREE.BufferGeometry => {
      const pts = profile.map(([r, y]) => new THREE.Vector2(r, y));
      const lathe = new THREE.LatheGeometry(pts, radialSegs);
      const g = lathe.index ? lathe.toNonIndexed() : lathe;
      if (lathe !== g) lathe.dispose();
      const pos = g.attributes.position as THREE.BufferAttribute;
      const yMax = profile[profile.length - 1][1];
      const ySpan = Math.max(1, yMax - yBase);
      const colors =
        topColorHex !== undefined && midColorHex !== undefined && baseColorHex !== undefined
          ? new Float32Array(pos.count * 3)
          : null;
      const cBase = new THREE.Color(baseColorHex ?? 0x45494e);
      const cMid = new THREE.Color(midColorHex ?? 0x726d6a);
      const cTop = new THREE.Color(topColorHex ?? 0x5c5b56);
      const cTmp = new THREE.Color();

      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        const rad = Math.hypot(vx, vz);
        const hNorm = Math.max(0, Math.min(1, (vy - yBase) / ySpan));
        const ang = Math.atan2(vz, vx);
        // Keep top plateau crisp and flat while sculpting steep asymmetric cliff faces below
        const plateauLock = hNorm > 0.975 ? 0 : 1;
        const facetNoise =
          (hash01(Math.round(ang * 4.5 + 10) * 13.7 + Math.round(vy * 0.08) * 7.1 + seed) - 0.5) *
          0.14 *
          plateauLock;
        const scaleR =
          1.0 +
          (asymCos * Math.cos(ang) + asymSin2 * Math.sin(ang * 2 + seed * 0.4) + facetNoise) *
            (0.35 + 0.65 * (1 - hNorm * 0.45));
        const nx = vx * scaleR + (vy - yBase) * leanXPerM;
        const nz = vz * scaleR + (vy - yBase) * leanZPerM;
        pos.setXYZ(i, nx, vy, nz);

        if (colors) {
          const streak = (hash01(Math.round(ang * 7.0) * 5.3 + seed) - 0.5) * 0.14;
          if (hNorm < 0.34) {
            cTmp.copy(cBase).lerp(cMid, hNorm / 0.34);
          } else if (hNorm < 0.88) {
            cTmp.copy(cMid);
          } else {
            cTmp.copy(cMid).lerp(cTop, (hNorm - 0.88) / 0.12);
          }
          const shade = 0.92 + streak + (rad > 1 ? 0.04 * Math.cos(ang - 0.8) : 0);
          colors[i * 3] = clamp01(cTmp.r * shade);
          colors[i * 3 + 1] = clamp01(cTmp.g * shade);
          colors[i * 3 + 2] = clamp01(cTmp.b * shade);
        }
      }
      if (colors) {
        g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      }
      g.computeVertexNormals();
      return g;
    };

    // ------------------------------------------------------------------------
    // 7a. CORTE CIRÚRGICO 3A: MORRO DO CORCOVADO ASSIMÉTRICO (PAREDÃO + RAMPA VERDE)
    //     1 único BufferGeometry / 1 draw call (redução de 8 -> 1 draw call vs domo simétrico anterior):
    //     - Face frontal/orla (orientada para Copacabana/Pão de Açúcar): paredão de granito íngreme 72°..82° (#2d3138)
    //     - Face oposta/Tijuca: rampa verde contínua 28°..38° (#142419) fundida ao Maciço da Tijuca
    //     - Platô estreito do cume: raio 16.0 m rigorosamente nivelado em y = 232.0 m (pedestal Cristo em y = 231.80 m)
    //     - Base enterrada em yBase = -60.0 m (<= yAgua - 20 = -21.35 m), ZERO panqueca flutuante
    // ------------------------------------------------------------------------
    const corcovadoBaseY = -60.0; // strictly <= OCEAN_Y - 20 (-21.35 m)
    const corcovadoPlateauY = 232.0; // Cristo pedestal base seated cleanly at 231.80 m
    const corcPlateauRadiusM = 16.0; // narrow 14..18 m summit terrace supporting 16.4x16.4 m pedestal (half-diag 11.6 m)
    const corcFrontYaw = Math.atan2(
      copaRefX * 0.65 + paoPos.x * 0.35 - corcovadoPos.x,
      copaRefZ * 0.65 + paoPos.z * 0.35 - corcovadoPos.z
    );
    const corcFrontX = Math.sin(corcFrontYaw);
    const corcFrontZ = Math.cos(corcFrontYaw);
    const corcSideX = Math.cos(corcFrontYaw);
    const corcSideZ = -Math.sin(corcFrontYaw);

    const corcRingsY: readonly number[] = [
      corcovadoBaseY,
      -20.0,
      12.0,
      42.0,
      72.0,
      102.0,
      132.0,
      160.0,
      186.0,
      208.0,
      222.0,
      230.2,
      corcovadoPlateauY,
    ];
    const corcRadialSegs = 32;
    const corcRingCount = corcRingsY.length;
    const corcVertCount = corcRingCount * corcRadialSegs + 1;
    const corcApexIdx = corcRingCount * corcRadialSegs;
    const corcPositions = new Float32Array(corcVertCount * 3);
    const corcColors = new Float32Array(corcVertCount * 3);
    const corcMetaCosF = new Float32Array(corcVertCount);
    const corcMetaAng = new Float32Array(corcVertCount);

    for (let ri = 0; ri < corcRingCount; ri++) {
      const y = corcRingsY[ri];
      const hAboveRoot = Math.max(0.0, y - 42.0);
      const dFromTopVisible = Math.max(0.0, corcovadoPlateauY - Math.max(42.0, y));
      const dBelowRoot = Math.max(0.0, 42.0 - y);
      const hNorm = clamp01((y - corcovadoBaseY) / (corcovadoPlateauY - corcovadoBaseY));
      const plateauLock = ri >= corcRingCount - 1 ? 0.0 : smoothstep(corcovadoPlateauY, 214.0, y);

      for (let si = 0; si < corcRadialSegs; si++) {
        const ang = (si / corcRadialSegs) * Math.PI * 2.0;
        const cosF = Math.cos(ang); // +1 = sheer front granite wall toward Copacabana, -1 = Tijuca forest ramp
        const sinF = Math.sin(ang);

        // Asymmetric slope profile:
        // - Front cliff (cosF >= 0.35): cot(77.3°) ≈ 0.225 -> 72°..82° near-vertical granite headwall
        // - Back Tijuca ramp (cosF <= -0.55): cot(34.0°) ≈ 1.48 -> 28°..38° continuous green slope
        const rampWeight = smoothstep(0.35, -0.55, cosF);
        // Subtle organic lateral shoulder asymmetry (slightly steeper east flank, fuller west Tijuca ridge)
        const flankAsym = 1.0 + 0.14 * sinF * (1.0 - rampWeight * 0.45);
        const cotSlope = (0.225 + (1.48 - 0.225) * rampWeight) * flankAsym;

        // Deterministic multi-harmonic rock facets & granite buttress ribs (strictly 0 on flat summit plateau)
        const cragRib =
          0.075 * Math.sin(ang * 3.0 + 0.55 + hNorm * 1.4) +
          0.055 * Math.cos(ang * 5.0 - 0.90 - hNorm * 2.2) +
          0.032 * Math.sin(ang * 9.0 + hNorm * 4.5 + 1.3);
        const cragScale = 1.0 + cragRib * plateauLock * (0.45 + 0.55 * (1.0 - hAboveRoot / 200.0));

        // Subtle curved granite overhang/knuckle right below the summit on the front cliff
        const upperCliffTuck =
          ri === corcRingCount - 2 ? 0.85 : 1.0;

        // Above y = 42 m: exact target slope; below y = 42 m: rooted underground skirt down to y = -60 m
        const skirtCot = 0.34 - 0.10 * rampWeight;
        let rad =
          corcPlateauRadiusM +
          (dFromTopVisible * cotSlope * upperCliffTuck + dBelowRoot * skirtCot) * cragScale;
        if (ri === corcRingCount - 1) {
          rad = corcPlateauRadiusM; // exact narrow circular granite terrace at y = 232.0 m
        }

        const dirX = cosF * corcFrontX + sinF * corcSideX;
        const dirZ = cosF * corcFrontZ + sinF * corcSideZ;

        // Track-safety guard: never allow the sweeping back/flank skirt to encroach within 52 m of any road segment
        if (ri < corcRingCount - 2 && rad > corcPlateauRadiusM + 10.0) {
          const testWx = corcovadoPos.x + dirX * rad;
          const testWz = corcovadoPos.z + dirZ * rad;
          const dTrack = continentalTerrain.sampleSignedTrackDist(testWx, testWz);
          if (dTrack > -52.0) {
            const pull = Math.max(0.45, 1.0 - (dTrack + 52.0) / Math.max(40.0, rad));
            rad = Math.max(corcPlateauRadiusM + 12.0, rad * pull);
          }
        }

        const lx = dirX * rad;
        const lz = dirZ * rad;
        const vy =
          ri === 0 || ri === corcRingCount - 1
            ? y
            : y + Math.sin(ang * 4.0 + ri * 1.1) * 1.8 * plateauLock;

        const idx = ri * corcRadialSegs + si;
        corcPositions[idx * 3] = lx;
        corcPositions[idx * 3 + 1] = vy;
        corcPositions[idx * 3 + 2] = lz;
        corcMetaCosF[idx] = cosF;
        corcMetaAng[idx] = ang;
      }
    }

    // Flat summit plateau center vertex at exact corcovadoPlateauY = 232.0 m
    corcPositions[corcApexIdx * 3] = 0;
    corcPositions[corcApexIdx * 3 + 1] = corcovadoPlateauY;
    corcPositions[corcApexIdx * 3 + 2] = 0;
    corcMetaCosF[corcApexIdx] = 1.0;
    corcMetaAng[corcApexIdx] = 0.0;

    // Outward-facing CCW winding (verified: side x +Y = +front outward; apex x top[si] x top[next] = +Y upward)
    const corcIndices: number[] = [];
    for (let ri = 0; ri < corcRingCount - 1; ri++) {
      const row0 = ri * corcRadialSegs;
      const row1 = (ri + 1) * corcRadialSegs;
      for (let si = 0; si < corcRadialSegs; si++) {
        const next = (si + 1) % corcRadialSegs;
        const a = row0 + si;
        const b = row0 + next;
        const c = row1 + next;
        const d = row1 + si;
        corcIndices.push(a, b, d, b, c, d);
      }
    }
    const corcTopRow = (corcRingCount - 1) * corcRadialSegs;
    for (let si = 0; si < corcRadialSegs; si++) {
      const next = (si + 1) % corcRadialSegs;
      corcIndices.push(corcApexIdx, corcTopRow + si, corcTopRow + next);
    }

    const corcAsymGeom = new THREE.BufferGeometry();
    corcAsymGeom.setAttribute('position', new THREE.BufferAttribute(corcPositions, 3));
    corcAsymGeom.setIndex(corcIndices);
    corcAsymGeom.computeVertexNormals();

    // Nocturnal geological vertex colors: sheer granite (#2d3138) on steep/front cliff vs dark Tijuca forest (#142419) on gentle ramp
    const corcNormAttr = corcAsymGeom.attributes.normal as THREE.BufferAttribute;
    const cCorcGranite = new THREE.Color(0x2d3138);
    const cCorcGraniteDark = new THREE.Color(0x20242b);
    const cCorcGraniteLight = new THREE.Color(0x3a404a);
    const cCorcForest = new THREE.Color(0x142419);
    const cCorcForestDeep = new THREE.Color(0x0d1911);
    const cCorcWorkA = new THREE.Color();
    const cCorcWorkB = new THREE.Color();

    for (let i = 0; i < corcVertCount; i++) {
      const vy = corcPositions[i * 3 + 1];
      const ny = corcNormAttr.getY(i);
      const cosF = corcMetaCosF[i];
      const ang = corcMetaAng[i];
      const hNorm = clamp01((vy - corcovadoBaseY) / (corcovadoPlateauY - corcovadoBaseY));

      // Deterministic rock/canopy micro-variation
      const strataNoise =
        0.5 + 0.5 * Math.sin(ang * 7.0 + hNorm * 11.0 + 0.6) * Math.cos(ang * 3.0 - hNorm * 6.0);
      const streakNoise = 0.5 + 0.5 * Math.sin(ang * 13.0 + 0.8);

      // Granite palette centered on #2d3138 with subtle dark gneiss streaks & upper moonlit edge
      cCorcWorkA.copy(cCorcGranite).lerp(cCorcGraniteDark, streakNoise * 0.32);
      cCorcWorkA.lerp(cCorcGraniteLight, smoothstep(0.62, 0.96, hNorm) * 0.35);

      // Dark nocturnal Tijuca forest palette centered on #142419
      cCorcWorkB.copy(cCorcForest).lerp(cCorcForestDeep, strataNoise * 0.42);

      // Smooth transition driven by surface slope (normal.y) + front-cliff granite exposure + deterministic noise
      const slopeRock = smoothstep(0.68, 0.34, ny + (strataNoise - 0.5) * 0.14);
      const frontCliffBoost = smoothstep(-0.08, 0.48, cosF) * smoothstep(0.28, 0.52, hNorm);
      const summitCapLock = smoothstep(corcovadoPlateauY - 6.0, corcovadoPlateauY - 0.5, vy);
      const rockMask = clamp01(Math.max(slopeRock, frontCliffBoost * 0.92, summitCapLock));

      cCorcWorkB.lerp(cCorcWorkA, rockMask);
      // Subtle relief shading so faceted granite wall reads cleanly under nocturnal moonlight
      const relief = 0.90 + 0.14 * clamp01(ny) + 0.06 * cosF;
      corcColors[i * 3] = clamp01(cCorcWorkB.r * relief);
      corcColors[i * 3 + 1] = clamp01(cCorcWorkB.g * relief);
      corcColors[i * 3 + 2] = clamp01(cCorcWorkB.b * relief);
    }
    corcAsymGeom.setAttribute('color', new THREE.BufferAttribute(corcColors, 3));
    corcAsymGeom.computeBoundingSphere();
    this.trackGeo(corcAsymGeom);

    const corcovadoMat = this.trackMat(
      applyHorizonFog(
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          color: 0xffffff,
          roughness: 0.93, // granite 0.92 + nocturnal forest 0.95 unified in 1 draw call
          metalness: 0.0,
          envMapIntensity: 0.14,
          flatShading: true,
          fog: true,
        }),
        0.34,
        0.78
      )
    );

    const corcovadoMesh = new THREE.Mesh(corcAsymGeom, corcovadoMat);
    corcovadoMesh.name = 'corcovadoAsymmetricMassif';
    corcovadoMesh.position.set(corcovadoPos.x, 0, corcovadoPos.z);
    corcovadoMesh.castShadow = false;
    corcovadoMesh.receiveShadow = false;
    corcovadoMesh.frustumCulled = true;
    corcovadoMesh.matrixAutoUpdate = false;
    corcovadoMesh.updateMatrix();
    this.group.add(corcovadoMesh);

    // ------------------------------------------------------------------------
    // 7a-bis. CORTE CIRÚRGICO 3B: MORRO DO SUMARÉ — "PALITEIRO" DENSO DE ANTENAS FINAS
    //         Substitui as antigas torres grossas listradas (4 draw calls + 2 texturas) por
    //         EXATAMENTE 2 InstancedMeshes (2 draw calls, 0 texturas, ZERO PointLights):
    //         1. 16 mastros metálicos finos (raio base 0.9..1.6 m -> topo ~0.25 m, alturas 38..78 m,
    //            base enterrada -8.0 m no terreno, agrupados em raio 35..55 m na cumeada do Sumaré)
    //         2. 31 luzes de balizamento aéreo vermelho vivo (#ff1a1a, emissiveIntensity 3.5):
    //            1 no topo de cada uma das 16 antenas + anel intermediário (3 pontos) nas 5 mais altas
    // ------------------------------------------------------------------------
    interface SumareRidgeSample {
      x: number;
      z: number;
      y: number;
    }
    const sumareRidgeCandidates: SumareRidgeSample[] = [];
    const sumareScanRadii = [155, 180, 205, 230, 255, 280, 305, 330, 355];
    const sumareAzSteps = 36;
    for (let ri = 0; ri < sumareScanRadii.length; ri++) {
      const r = sumareScanRadii[ri];
      for (let ai = 0; ai < sumareAzSteps; ai++) {
        const ang = (ai / sumareAzSteps) * Math.PI * 2.0;
        const wx = corcovadoPos.x + Math.cos(ang) * r;
        const wz = corcovadoPos.z + Math.sin(ang) * r;
        if (continentalTerrain.sampleSignedTrackDist(wx, wz) > -115.0) continue;
        const yT = continentalTerrain.sampleHeight(wx, wz);
        if (yT < 45.0) continue;
        sumareRidgeCandidates.push({ x: wx, z: wz, y: yT });
      }
    }
    sumareRidgeCandidates.sort((a, b) => b.y - a.y);

    const sumareAnchor = sumareRidgeCandidates[0] ?? {
      x: massifPos.x + 150,
      z: massifPos.z - 120,
      y: continentalTerrain.sampleHeight(massifPos.x + 150, massifPos.z - 120),
    };

    // Derive natural ridge crest elongation axis from highest neighboring summit points
    let ridgeVecX = 0;
    let ridgeVecZ = 0;
    for (let i = 1; i < sumareRidgeCandidates.length && i < 14; i++) {
      const c = sumareRidgeCandidates[i];
      const dx = c.x - sumareAnchor.x;
      const dz = c.z - sumareAnchor.z;
      const d = Math.hypot(dx, dz);
      if (d >= 20.0 && d <= 120.0) {
        const sign = dx * ridgeVecX + dz * ridgeVecZ < 0 ? -1 : 1;
        ridgeVecX += (dx / d) * sign;
        ridgeVecZ += (dz / d) * sign;
      }
    }
    const sumareRidgeAng =
      Math.hypot(ridgeVecX, ridgeVecZ) > 0.01
        ? Math.atan2(ridgeVecZ, ridgeVecX)
        : corcFrontYaw + Math.PI * 0.5;
    const sumareAxisX = Math.cos(sumareRidgeAng);
    const sumareAxisZ = Math.sin(sumareRidgeAng);
    const sumarePerpX = -sumareAxisZ;
    const sumarePerpZ = sumareAxisX;

    // 16 deterministic slender antennas clustered densely within 35..55 m along the Sumaré ridge crest
    // Heights strictly in [38..78 m], base radii [0.90..1.60 m] tapering to ~0.25 m at top, buried -8.0 m
    const SUMARE_ANTENNA_COUNT = 16;
    const sumareTargetHeights: readonly number[] = [
      78.0, 74.5, 71.0, 68.0, 65.5, // Top 5 tallest masts (receive intermediate beacon ring + top beacon)
      61.0, 58.0, 55.5, 52.5, 50.0,
      48.0, 46.0, 44.0, 42.0, 40.0, 38.0,
    ];
    const sumareAntennas: Array<{
      x: number;
      z: number;
      yTerrain: number;
      heightM: number;
      radScale: number;
      isTallTop5: boolean;
    }> = [];
    const goldenAngle = 2.39996323;

    for (let ai = 0; ai < SUMARE_ANTENNA_COUNT; ai++) {
      const hM = sumareTargetHeights[ai];
      const isTallTop5 = ai < 5;
      let chosenX = sumareAnchor.x;
      let chosenZ = sumareAnchor.z;
      let chosenY = sumareAnchor.y;

      for (let attempt = 0; attempt < 24; attempt++) {
        const seed = ai * 31.7 + attempt * 13.3 + 17.0;
        // Tallest 5 occupy the central core (0..28 m); remaining 11 fan out densely across 14..52 m (elliptical 52 x 37 m)
        const u = (ai + 0.5) / SUMARE_ANTENNA_COUNT;
        const rNorm = ai === 0 && attempt === 0 ? 0.0 : Math.sqrt(u) * (0.72 + hash01(seed * 1.13) * 0.28);
        const theta = ai * goldenAngle + attempt * 0.55 + (hash01(seed * 1.71) - 0.5) * 0.42;
        const alongM = Math.cos(theta) * rNorm * 52.0; // within <= 55 m ridge crest envelope
        const acrossM = Math.sin(theta) * rNorm * 37.0; // within >= 35 m cross-ridge envelope
        const wx = sumareAnchor.x + sumareAxisX * alongM + sumarePerpX * acrossM;
        const wz = sumareAnchor.z + sumareAxisZ * alongM + sumarePerpZ * acrossM;

        if (continentalTerrain.sampleSignedTrackDist(wx, wz) > -98.0) continue;
        const yT = continentalTerrain.sampleHeight(wx, wz);
        if (yT < Math.max(38.0, sumareAnchor.y - 26.0)) continue;

        let tooClose = false;
        const minSepSq = 6.8 * 6.8;
        for (let prev = 0; prev < sumareAntennas.length; prev++) {
          const dx = wx - sumareAntennas[prev].x;
          const dz = wz - sumareAntennas[prev].z;
          if (dx * dx + dz * dz < minSepSq) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;

        chosenX = wx;
        chosenZ = wz;
        chosenY = yT;
        break;
      }

      // Base geometry has rBot = 1.25 m, rTop = 0.25 m -> radScale in [0.72..1.28] yields rBot = 0.90..1.60 m, rTop ≈ 0.25 m
      const hFrac = clamp01((hM - 38.0) / 40.0);
      const radScale = 0.72 + hFrac * 0.42 + hash01(ai * 23.1 + 5.7) * 0.14;
      sumareAntennas.push({
        x: chosenX,
        z: chosenZ,
        yTerrain: chosenY,
        heightM: hM,
        radScale: Math.min(1.28, Math.max(0.72, radScale)),
        isTallTop5,
      });
    }

    // Draw Call 1 (Sumaré): Single InstancedMesh for all 16 slender metallic masts (buried -8.0 m into hill)
    const sumareMastGeom = this.trackGeo(new THREE.CylinderGeometry(0.25, 1.25, 1.0, 8, 1));
    const sumareMastMat = this.trackMat(
      applyHorizonFog(
        new THREE.MeshStandardMaterial({
          color: 0x3a404a,
          roughness: 0.60,
          metalness: 0.40,
          envMapIntensity: 0.35,
          fog: true,
        }),
        0.34,
        0.78
      )
    );
    const sumareMastInst = new THREE.InstancedMesh(sumareMastGeom, sumareMastMat, sumareAntennas.length);
    sumareMastInst.name = 'sumarePaliteiroMasts';

    const sumareBeaconList: Array<{ x: number; y: number; z: number; scale: number }> = [];
    const sumareBuryM = 8.0; // strictly buried -8.0 m inside the mountain

    for (let i = 0; i < sumareAntennas.length; i++) {
      const ant = sumareAntennas[i];
      const totalH = ant.heightM + sumareBuryM;
      const yBase = ant.yTerrain - sumareBuryM;
      this.dummy.position.set(ant.x, yBase + totalH * 0.5, ant.z);
      this.dummy.rotation.set(0, hash01(i * 11.3) * Math.PI * 2.0, 0);
      this.dummy.scale.set(ant.radScale, totalH, ant.radScale);
      this.dummy.updateMatrix();
      sumareMastInst.setMatrixAt(i, this.dummy.matrix);

      // Top red aviation beacon on every mast
      sumareBeaconList.push({
        x: ant.x,
        y: ant.yTerrain + ant.heightM + 0.55,
        z: ant.z,
        scale: ant.isTallTop5 ? 1.05 : 0.88,
      });

      // Intermediate aviation beacon ring (3 points at 120° around 60% height) on the 5 tallest masts
      if (ant.isTallTop5) {
        const ringHFrac = 0.60;
        const ringY = ant.yTerrain + ant.heightM * ringHFrac;
        const mastRadAtRing = (1.25 * (1.0 - ringHFrac) + 0.25 * ringHFrac) * ant.radScale;
        const ringRad = mastRadAtRing + 0.72;
        const ringPhase = i * 0.7;
        for (let b = 0; b < 3; b++) {
          const bAng = ringPhase + (b / 3) * Math.PI * 2.0;
          sumareBeaconList.push({
            x: ant.x + Math.cos(bAng) * ringRad,
            y: ringY,
            z: ant.z + Math.sin(bAng) * ringRad,
            scale: 0.74,
          });
        }
      }
    }
    sumareMastInst.instanceMatrix.needsUpdate = true;
    sumareMastInst.computeBoundingSphere();
    sumareMastInst.frustumCulled = true;
    sumareMastInst.castShadow = false;
    sumareMastInst.receiveShadow = false;
    sumareMastInst.matrixAutoUpdate = false;
    sumareMastInst.updateMatrix();
    this.group.add(sumareMastInst);

    // Draw Call 2 (Sumaré): Single InstancedMesh for all 31 aviation red obstruction lights (#ff1a1a, emissiveIntensity 3.5)
    const sumareBeaconGeom = this.trackGeo(new THREE.SphereGeometry(0.95, 8, 6));
    const sumareBeaconMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x260202,
        emissive: 0xff1a1a,
        emissiveIntensity: 3.5,
        roughness: 0.25,
        metalness: 0.0,
        fog: false,
      })
    );
    const sumareBeaconInst = new THREE.InstancedMesh(
      sumareBeaconGeom,
      sumareBeaconMat,
      sumareBeaconList.length
    );
    sumareBeaconInst.name = 'sumarePaliteiroBeacons';
    for (let i = 0; i < sumareBeaconList.length; i++) {
      const b = sumareBeaconList[i];
      this.dummy.position.set(b.x, b.y, b.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(b.scale, b.scale, b.scale);
      this.dummy.updateMatrix();
      sumareBeaconInst.setMatrixAt(i, this.dummy.matrix);
    }
    sumareBeaconInst.instanceMatrix.needsUpdate = true;
    sumareBeaconInst.computeBoundingSphere();
    sumareBeaconInst.frustumCulled = true;
    sumareBeaconInst.castShadow = false;
    sumareBeaconInst.receiveShadow = false;
    sumareBeaconInst.matrixAutoUpdate = false;
    sumareBeaconInst.updateMatrix();
    this.group.add(sumareBeaconInst);

    // 7a-ter. Horizonte Distante da Baía de Guanabara: Cadeia de Montanhas (Niterói / Serra dos Órgãos)
    //         1 draw call estático (Ponte Rio-Niterói removida para limpeza da baía), ZERO PointLights, 100% rastreado para dispose()
    const horizonLandmarks = createRioHorizonLandmarkSystem({
      centerX,
      centerZ,
      paoX: paoPos.x,
      paoZ: paoPos.z,
      oceanY: OCEAN_Y,
    });
    for (let i = 0; i < horizonLandmarks.geometries.length; i++) {
      this.trackGeo(horizonLandmarks.geometries[i]);
    }
    for (let i = 0; i < horizonLandmarks.materials.length; i++) {
      this.trackMat(horizonLandmarks.materials[i]);
    }
    for (let i = 0; i < horizonLandmarks.textures.length; i++) {
      this.trackTex(horizonLandmarks.textures[i]);
    }
    this.group.add(horizonLandmarks.group);

    // Cristo Redentor: Monumental Sculpted Art Déco Statue (H_est = 62.0 m, wingspan = 57.6 m = 0.93 * H_est)
    // Seated cleanly at world y = plateauY - 0.20 m = 231.8 m, facing Copacabana / Pão de Açúcar (anel de nuvem cinza removido)
    const cristoBaseY = corcovadoPlateauY - 0.20;
    const copaSightX = copaRefX * 0.65 + paoPos.x * 0.35;
    const copaSightZ = copaRefZ * 0.65 + paoPos.z * 0.35;
    const cristoYaw = Math.atan2(copaSightX - corcovadoPos.x, copaSightZ - corcovadoPos.z);

    const cristoPedestalMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xcfc9be,
        roughness: 0.85,
        metalness: 0.0,
        emissive: 0xfff2d6,
        emissiveIntensity: 0.50,
        flatShading: true,
        fog: false,
      })
    );
    const cristoStatueMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe4dfd5,
        roughness: 0.85,
        metalness: 0.0,
        emissive: 0xfff2d6,
        emissiveIntensity: 0.50,
        flatShading: true,
        fog: false,
      })
    );

    const cristoGroup = new THREE.Group();
    cristoGroup.position.set(corcovadoPos.x, cristoBaseY, corcovadoPos.z);
    cristoGroup.rotation.y = cristoYaw;

    // 1. Stepped Art Déco soapstone pedestal (hPed = 16.0 m = 0.258 * H_est)
    const pedTerrace = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(16.4, 3.2, 16.4)), cristoPedestalMat);
    pedTerrace.position.set(0, 1.6, 0);
    const pedShaftGeom = this.trackGeo(new THREE.CylinderGeometry(6.6, 7.6, 9.6, 8));
    pedShaftGeom.rotateY(Math.PI / 8);
    const pedShaft = new THREE.Mesh(pedShaftGeom, cristoPedestalMat);
    pedShaft.position.set(0, 8.0, 0);
    const pedCornice = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(12.2, 2.0, 12.2)), cristoPedestalMat);
    pedCornice.position.set(0, 13.8, 0);
    const pedSocle = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(9.2, 1.4, 8.4)), cristoPedestalMat);
    pedSocle.position.set(0, 15.3, 0);

    // 2. Sculpted faceted Art Déco tunic (y = 16.0..54.4 m, tapered waist + broad draped shoulders + front/back pleats)
    const tunicLowerGeom = this.trackGeo(new THREE.CylinderGeometry(3.7, 5.1, 18.0, 8));
    tunicLowerGeom.scale(1.12, 1.0, 0.74);
    const tunicLower = new THREE.Mesh(tunicLowerGeom, cristoStatueMat);
    tunicLower.position.set(0, 25.0, 0);

    const tunicUpperGeom = this.trackGeo(new THREE.CylinderGeometry(5.6, 3.8, 20.6, 8));
    tunicUpperGeom.scale(1.08, 1.0, 0.64);
    const tunicUpper = new THREE.Mesh(tunicUpperGeom, cristoStatueMat);
    tunicUpper.position.set(0, 44.1, 0);

    // Art Déco vertical front/back sculptural drape folds along +Z/-Z
    const pleatCenterGeom = this.trackGeo(new THREE.CylinderGeometry(1.4, 2.2, 36.5, 6));
    pleatCenterGeom.scale(1.3, 1.0, 0.65);
    const pleatFront = new THREE.Mesh(pleatCenterGeom, cristoStatueMat);
    pleatFront.position.set(0, 34.4, 2.35);
    const pleatBack = new THREE.Mesh(pleatCenterGeom, cristoStatueMat);
    pleatBack.position.set(0, 34.4, -2.15);

    // 3. Tapered outstretched Art Déco arms & draped sleeves (wingspan = 57.6 m = 0.929 * H_est, ±28.8 m along ±X)
    const sleeveGeom = this.trackGeo(new THREE.CylinderGeometry(2.1, 3.65, 12.6, 7));
    sleeveGeom.rotateZ(Math.PI * 0.5);
    sleeveGeom.scale(1.0, 1.16, 0.78);
    const forearmGeom = this.trackGeo(new THREE.CylinderGeometry(1.15, 2.05, 10.6, 7));
    forearmGeom.rotateZ(Math.PI * 0.5);
    forearmGeom.scale(1.0, 1.02, 0.80);
    const handGeom = this.trackGeo(new THREE.BoxGeometry(2.6, 1.75, 1.15));

    for (const side of [-1, 1] as const) {
      const sleeve = new THREE.Mesh(sleeveGeom, cristoStatueMat);
      sleeve.scale.x = side;
      sleeve.position.set(side * 10.8, 49.6, 0.25);
      sleeve.rotation.z = side * -0.04;
      const forearm = new THREE.Mesh(forearmGeom, cristoStatueMat);
      forearm.scale.x = side;
      forearm.position.set(side * 22.0, 50.6, 0.55);
      const hand = new THREE.Mesh(handGeom, cristoStatueMat);
      hand.position.set(side * 27.5, 50.7, 0.72);
      hand.rotation.y = side * -0.14;
      cristoGroup.add(sleeve, forearm, hand);
    }

    // 4. Sculpted Art Déco neck, shoulder mantle & gently downward-tilted head facing +Z (top at y = 62.0 m)
    const neck = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(1.9, 2.5, 2.4, 8)), cristoStatueMat);
    neck.position.set(0, 55.2, 0.2);
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 56.2, 0.45);
    headPivot.rotation.x = 0.18; // Subtle benevolent downward tilt overlooking Copacabana & Guanabara Bay
    const headSculptGeom = this.trackGeo(new THREE.CylinderGeometry(2.05, 2.35, 5.2, 8));
    headSculptGeom.scale(0.92, 1.0, 1.08);
    const headSculpt = new THREE.Mesh(headSculptGeom, cristoStatueMat);
    headSculpt.position.set(0, 2.6, 0);
    const headCrown = new THREE.Mesh(this.trackGeo(new THREE.IcosahedronGeometry(2.2, 0)), cristoStatueMat);
    headCrown.scale.set(0.95, 0.82, 1.08);
    headCrown.position.set(0, 4.7, -0.15);
    headPivot.add(headSculpt, headCrown);

    cristoGroup.add(pedTerrace, pedShaft, pedCornice, pedSocle, tunicLower, tunicUpper, pleatFront, pleatBack, neck, headPivot);
    cristoGroup.traverse((obj) => {
      obj.castShadow = false;
      obj.receiveShadow = false;
      obj.frustumCulled = false;
    });
    this.group.add(cristoGroup);

    // Pão de Açúcar + Morro da Urca + Bondinho: Photo-Faithful Nocturnal Twin-Peak Complex
    // Strictly 3 static draw calls total (1 massif + 1 summit stations/cabins + 1 Ø0.52m cables), ZERO PointLights
    const paoBaseY = OCEAN_Y - 25.0; // -26.35 m (buried 25 m below yAgua)
    const paoSummitY = OCEAN_Y + 225.0; // H_pao = 225.0 m above yAgua -> world y = 223.65 m
    const urcaSummitY = OCEAN_Y + 125.0; // H_urca = 125.0 m above yAgua -> world y = 123.65 m
    const urcaX = -148.0;
    const urcaZ = 26.0;

    // Helper: merge indexed BufferGeometries with matching attribute layout and dispose sub-geometries immediately
    const mergeIndexedGeos = (
      geos: THREE.BufferGeometry[],
      includeColor: boolean,
      includeUv: boolean
    ): THREE.BufferGeometry => {
      let totalVerts = 0;
      let totalIndices = 0;
      for (let i = 0; i < geos.length; i++) {
        const g = geos[i];
        totalVerts += g.attributes.position.count;
        totalIndices += g.index ? g.index.count : g.attributes.position.count;
      }
      const posArr = new Float32Array(totalVerts * 3);
      const normArr = new Float32Array(totalVerts * 3);
      const colArr = includeColor ? new Float32Array(totalVerts * 3) : null;
      const uvArr = includeUv ? new Float32Array(totalVerts * 2) : null;
      const idxArr =
        totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

      let vOff = 0;
      let iOff = 0;
      for (let gIdx = 0; gIdx < geos.length; gIdx++) {
        const g = geos[gIdx];
        const pAttr = g.attributes.position as THREE.BufferAttribute;
        const nAttr = g.attributes.normal as THREE.BufferAttribute | undefined;
        const cAttr = includeColor
          ? (g.attributes.color as THREE.BufferAttribute | undefined)
          : undefined;
        const uAttr = includeUv
          ? (g.attributes.uv as THREE.BufferAttribute | undefined)
          : undefined;
        const vCount = pAttr.count;
        for (let v = 0; v < vCount; v++) {
          const v3 = (vOff + v) * 3;
          posArr[v3] = pAttr.getX(v);
          posArr[v3 + 1] = pAttr.getY(v);
          posArr[v3 + 2] = pAttr.getZ(v);
          if (nAttr) {
            normArr[v3] = nAttr.getX(v);
            normArr[v3 + 1] = nAttr.getY(v);
            normArr[v3 + 2] = nAttr.getZ(v);
          } else {
            normArr[v3 + 1] = 1;
          }
          if (colArr) {
            if (cAttr) {
              colArr[v3] = cAttr.getX(v);
              colArr[v3 + 1] = cAttr.getY(v);
              colArr[v3 + 2] = cAttr.getZ(v);
            } else {
              colArr[v3] = 1;
              colArr[v3 + 1] = 1;
              colArr[v3 + 2] = 1;
            }
          }
          if (uvArr && uAttr) {
            const v2 = (vOff + v) * 2;
            uvArr[v2] = uAttr.getX(v);
            uvArr[v2 + 1] = uAttr.getY(v);
          }
        }
        if (g.index) {
          const idx = g.index;
          for (let k = 0; k < idx.count; k++) {
            idxArr[iOff++] = idx.getX(k) + vOff;
          }
        } else {
          for (let k = 0; k < vCount; k++) {
            idxArr[iOff++] = vOff + k;
          }
        }
        vOff += vCount;
        g.dispose();
      }

      const merged = new THREE.BufferGeometry();
      merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
      if (colArr) merged.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
      if (uvArr) merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
      merged.setIndex(new THREE.BufferAttribute(idxArr, 1));
      merged.computeBoundingSphere();
      return merged;
    };

    // Deterministic organic radial contour multiplier for asymmetric Carioca granite/forest domes (seamless 2*PI harmonics)
    const evalContourScale = (
      ang: number,
      hNorm: number,
      asymCos: number,
      asymSin2: number,
      asymCos3: number,
      ridgeAmp: number,
      seed: number
    ): number => {
      const domeTaper = 1.0 - smoothstep(0.84, 1.0, hNorm) * 0.72;
      const lowHarm =
        asymCos * Math.cos(ang - 0.35) +
        asymSin2 * Math.sin(ang * 2.0 + seed * 0.37) +
        asymCos3 * Math.cos(ang * 3.0 - seed * 0.53);
      const ridgeHarm =
        ridgeAmp *
        (0.60 * Math.sin(ang * 4.0 + hNorm * 3.4 + seed) +
          0.40 * Math.cos(ang * 5.0 - hNorm * 4.2 + seed * 1.7));
      return Math.max(0.62, 1.0 + (lowHarm + ridgeHarm) * (0.38 + 0.62 * domeTaper));
    };

    // Build seamless welded indexed sculpted peak with deterministic organic deformation & geological vertex colors
    const buildOrganicCariocaPeak = (cfg: {
      profile: ReadonlyArray<readonly [number, number]>;
      rx: number;
      rz: number;
      radialSegs: number;
      asymCos: number;
      asymSin2: number;
      asymCos3: number;
      ridgeAmp: number;
      leanXPerM: number;
      leanZPerM: number;
      seed: number;
      offsetX: number;
      offsetZ: number;
      rotY: number;
      colorFn: (
        y: number,
        hAboveWater: number,
        ang: number,
        ny: number,
        outColor: THREE.Color
      ) => void;
    }): THREE.BufferGeometry => {
      const {
        profile,
        rx,
        rz,
        radialSegs,
        asymCos,
        asymSin2,
        asymCos3,
        ridgeAmp,
        leanXPerM,
        leanZPerM,
        seed,
        offsetX,
        offsetZ,
        rotY,
        colorFn,
      } = cfg;
      const ringCount = profile.length - 1; // last entry is apex
      const yMin = profile[0][1];
      const yMax = profile[profile.length - 1][1];
      const ySpan = Math.max(1.0, yMax - yMin);
      const vertCount = ringCount * radialSegs + 1;
      const apexIdx = ringCount * radialSegs;

      const positions = new Float32Array(vertCount * 3);
      const colors = new Float32Array(vertCount * 3);
      const metaAng = new Float32Array(vertCount);
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);

      for (let ri = 0; ri < ringCount; ri++) {
        const rFrac = profile[ri][0];
        const y = profile[ri][1];
        const hNorm = clamp01((y - yMin) / ySpan);
        const hLift = Math.max(0, y - OCEAN_Y);
        const leanX = hLift * leanXPerM * smoothstep(0.08, 0.92, hNorm);
        const leanZ = hLift * leanZPerM * smoothstep(0.08, 0.92, hNorm);

        for (let si = 0; si < radialSegs; si++) {
          const ang = (si / radialSegs) * Math.PI * 2;
          const sc = evalContourScale(ang, hNorm, asymCos, asymSin2, asymCos3, ridgeAmp, seed);
          const lx = Math.cos(ang) * rx * rFrac * sc + leanX;
          const lz = Math.sin(ang) * rz * rFrac * sc + leanZ;
          const wy =
            y +
            (ri > 0 && ri < ringCount - 1
              ? Math.sin(ang * 3.0 + seed) * 2.2 * (1.0 - hNorm * 0.5)
              : 0);
          const wx = lx * cosR + lz * sinR + offsetX;
          const wz = -lx * sinR + lz * cosR + offsetZ;
          const idx = ri * radialSegs + si;
          positions[idx * 3] = wx;
          positions[idx * 3 + 1] = wy;
          positions[idx * 3 + 2] = wz;
          metaAng[idx] = ang;
        }
      }

      // Rounded summit apex vertex
      const apexLift = Math.max(0, yMax - OCEAN_Y);
      const aLx = apexLift * leanXPerM;
      const aLz = apexLift * leanZPerM;
      positions[apexIdx * 3] = aLx * cosR + aLz * sinR + offsetX;
      positions[apexIdx * 3 + 1] = yMax;
      positions[apexIdx * 3 + 2] = -aLx * sinR + aLz * cosR + offsetZ;
      metaAng[apexIdx] = 0;

      const indices: number[] = [];
      for (let ri = 0; ri < ringCount - 1; ri++) {
        const row0 = ri * radialSegs;
        const row1 = (ri + 1) * radialSegs;
        for (let si = 0; si < radialSegs; si++) {
          const next = (si + 1) % radialSegs;
          const a = row0 + si;
          const b = row0 + next;
          const c = row1 + next;
          const d = row1 + si;
          indices.push(a, d, b, b, d, c);
        }
      }
      const topRow = (ringCount - 1) * radialSegs;
      for (let si = 0; si < radialSegs; si++) {
        const next = (si + 1) % radialSegs;
        indices.push(topRow + si, apexIdx, topRow + next);
      }

      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geom.setIndex(indices);
      geom.computeVertexNormals();

      const normAttr = geom.attributes.normal as THREE.BufferAttribute;
      const cTmp = new THREE.Color();
      for (let i = 0; i < vertCount; i++) {
        const y = positions[i * 3 + 1];
        const ny = normAttr.getY(i);
        colorFn(y, Math.max(0, y - OCEAN_Y), metaAng[i], ny, cTmp);
        colors[i * 3] = cTmp.r;
        colors[i * 3 + 1] = cTmp.g;
        colors[i * 3 + 2] = cTmp.b;
      }
      geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      return geom;
    };

    const paoGroup = new THREE.Group();
    paoGroup.position.set(paoPos.x, 0, paoPos.z);
    paoGroup.rotation.y = -0.22;

    // Color palette for Pão de Açúcar + Morro da Urca (nocturnal Carioca Atlantic forest + bare granite)
    const cForestDark = new THREE.Color(0x1d381e);
    const cForestDeep = new THREE.Color(0x142916);
    const cUrcaRock = new THREE.Color(0x3a3836);
    const cPaoGraniteLow = new THREE.Color(0x5a524a);
    const cPaoGraniteHigh = new THREE.Color(0x6e6358);
    const cPaoStreak = new THREE.Color(0x393430);
    const cScratchA = new THREE.Color();

    // 1. DRAW CALL 1: UNIFIED ORGANIC MASSIF (Pão de Açúcar + Morro da Urca + Connecting Saddle)
    //    (a) Pão de Açúcar: base 155 m x 125 m (rx=77.5, rz=62.5) at waterline, buried to yAgua - 25 m, H = 225 m
    //        Lower ~35% vegetation collar (#1d381e) + asymmetric bare granite dome (#5a524a..#6e6358, roughness 0.92)
    const paoPeakGeo = buildOrganicCariocaPeak({
      profile: [
        [1.12, paoBaseY],
        [1.00, OCEAN_Y],
        [0.91, OCEAN_Y + 30.0],
        [0.82, OCEAN_Y + 62.0],
        [0.73, OCEAN_Y + 96.0],
        [0.64, OCEAN_Y + 132.0],
        [0.53, OCEAN_Y + 166.0],
        [0.39, OCEAN_Y + 194.0],
        [0.23, OCEAN_Y + 213.0],
        [0.10, OCEAN_Y + 221.5],
        [0.0, paoSummitY],
      ],
      rx: 77.5,
      rz: 62.5,
      radialSegs: 28,
      asymCos: 0.14,
      asymSin2: -0.09,
      asymCos3: 0.05,
      ridgeAmp: 0.045,
      leanXPerM: 0.065,
      leanZPerM: -0.022,
      seed: 47.0,
      offsetX: 0,
      offsetZ: 0,
      rotY: 0.18,
      colorFn: (_y, hAbove, ang, ny, out) => {
        const hFrac = clamp01(hAbove / 225.0);
        // Organic undulating vegetation collar around lower ~35% of height (28%..42%)
        const collarLimit =
          0.35 +
          0.052 * Math.sin(ang * 2.0 + 0.45) +
          0.032 * Math.cos(ang * 3.0 - 1.05) +
          0.018 * Math.sin(ang * 5.0 + 0.8);
        const rockMix = smoothstep(collarLimit - 0.06, collarLimit + 0.07, hFrac);

        // Bare granite gradient #5a524a -> #6e6358 + vertical dark Carioca gneiss streaks
        const graniteT = clamp01((hFrac - 0.28) / 0.72);
        cScratchA.copy(cPaoGraniteLow).lerp(cPaoGraniteHigh, graniteT);
        const streakWave =
          0.5 +
          0.5 *
            Math.sin(ang * 9.0 + 0.7) *
            Math.cos(ang * 4.0 - hFrac * 1.4 + 1.2);
        const streakMask = smoothstep(0.62, 0.94, streakWave) * smoothstep(0.32, 0.55, hFrac);
        cScratchA.lerp(cPaoStreak, streakMask * 0.42);

        // Forest collar base (#1d381e with dark crag outcrops #3a3836 on sheer flanks)
        const forestTone = 0.5 + 0.5 * Math.sin(ang * 5.0 + hFrac * 8.0);
        out.copy(cForestDark).lerp(cForestDeep, forestTone * 0.45);
        const steepCrag = smoothstep(0.42, 0.18, ny) * smoothstep(0.10, 0.34, hFrac);
        out.lerp(cUrcaRock, steepCrag * 0.55);

        out.lerp(cScratchA, rockMix);
        // Subtle altitude/moonlit crown relief
        const shade = 0.90 + 0.14 * clamp01(ny) + 0.05 * Math.cos(ang - 0.7);
        out.multiplyScalar(shade);
      },
    });

    //    (b) Morro da Urca: broad bulging vegetated hill, base 230 m x 170 m (rx=115, rz=85) at waterline,
    //        buried to yAgua - 25 m, H = 125 m above water, dark Atlantic forest (#1d381e) + steep granite cliffs (#3a3836)
    const urcaRx = 115.0;
    const urcaRz = 85.0;
    const urcaAsymCos = -0.11;
    const urcaAsymSin2 = 0.09;
    const urcaAsymCos3 = -0.045;
    const urcaRidgeAmp = 0.04;
    const urcaSeed = 73.0;
    const urcaPeakGeo = buildOrganicCariocaPeak({
      profile: [
        [1.12, paoBaseY],
        [1.00, OCEAN_Y],
        [0.93, OCEAN_Y + 24.0],
        [0.83, OCEAN_Y + 52.0],
        [0.70, OCEAN_Y + 78.0],
        [0.54, OCEAN_Y + 100.0],
        [0.36, OCEAN_Y + 115.0],
        [0.18, OCEAN_Y + 122.5],
        [0.0, urcaSummitY],
      ],
      rx: urcaRx,
      rz: urcaRz,
      radialSegs: 28,
      asymCos: urcaAsymCos,
      asymSin2: urcaAsymSin2,
      asymCos3: urcaAsymCos3,
      ridgeAmp: urcaRidgeAmp,
      leanXPerM: -0.025,
      leanZPerM: 0.015,
      seed: urcaSeed,
      offsetX: urcaX,
      offsetZ: urcaZ,
      rotY: -0.18,
      colorFn: (_y, hAbove, ang, ny, out) => {
        const hFrac = clamp01(hAbove / 125.0);
        const foliageVar = 0.5 + 0.5 * Math.sin(ang * 6.0 + hFrac * 9.0 + 1.3);
        out.copy(cForestDark).lerp(cForestDeep, foliageVar * 0.42);
        // Steep exposed dark granite cliff faces (#3a3836) on bay-facing & steep mid-slopes
        const cliffExposure =
          smoothstep(0.54, 0.24, ny) * smoothstep(0.14, 0.35, hFrac) * (1.0 - smoothstep(0.78, 0.96, hFrac));
        const faceBias = smoothstep(-0.15, 0.55, Math.cos(ang - 0.45));
        const rockBlend = clamp01(cliffExposure * (0.45 + 0.55 * faceBias));
        out.lerp(cUrcaRock, rockBlend);
        const shade = 0.88 + 0.16 * clamp01(ny) + 0.05 * Math.cos(ang - 0.6);
        out.multiplyScalar(shade);
      },
    });

    //    (c) Connecting Saddle Ridge (Sela) organically fusing Morro da Urca & Pão de Açúcar down to yAgua - 25 m
    const saddleGeo = buildOrganicCariocaPeak({
      profile: [
        [1.10, paoBaseY],
        [1.00, OCEAN_Y],
        [0.86, OCEAN_Y + 20.0],
        [0.64, OCEAN_Y + 40.0],
        [0.36, OCEAN_Y + 52.0],
        [0.0, OCEAN_Y + 58.0],
      ],
      rx: 86.0,
      rz: 54.0,
      radialSegs: 20,
      asymCos: 0.08,
      asymSin2: -0.06,
      asymCos3: 0.03,
      ridgeAmp: 0.035,
      leanXPerM: 0.0,
      leanZPerM: 0.0,
      seed: 79.0,
      offsetX: urcaX * 0.51,
      offsetZ: urcaZ * 0.51,
      rotY: Math.atan2(-urcaZ, urcaX),
      colorFn: (_y, hAbove, ang, ny, out) => {
        const hFrac = clamp01(hAbove / 58.0);
        out.copy(cForestDark).lerp(cForestDeep, 0.32 * (0.5 + 0.5 * Math.sin(ang * 4.0 + hFrac * 5.0)));
        out.lerp(cUrcaRock, smoothstep(0.45, 0.22, ny) * 0.48);
        out.multiplyScalar(0.88 + 0.14 * clamp01(ny));
      },
    });

    const paoMassifGeom = this.trackGeo(
      mergeIndexedGeos([paoPeakGeo, urcaPeakGeo, saddleGeo], true, false)
    );
    const paoMassifMat = this.trackMat(
      applyHorizonFog(
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          color: 0xffffff,
          roughness: 0.92,
          metalness: 0.0,
          envMapIntensity: 0.14,
          fog: true,
        }),
        0.34,
        0.78
      )
    );
    const paoMassifMesh = new THREE.Mesh(paoMassifGeom, paoMassifMat);
    paoMassifMesh.name = 'paoDeAcucarMorroDaUrcaMassif';

    // 2. DRAW CALL 2: NOCTURNAL BONDINHO STATIONS (Morro da Urca + Pão de Açúcar) + 2 ILLUMINATED CABINS
    //    Procedural station window facade texture with warm emissive glazing (#ffd89b, emissiveIntensity 0.9)
    const createBondinhoStationTextures = (): {
      map: THREE.CanvasTexture;
      emissiveMap: THREE.CanvasTexture;
    } => {
      const sz = 128;
      const colCanvas = document.createElement('canvas');
      colCanvas.width = sz;
      colCanvas.height = sz;
      const emCanvas = document.createElement('canvas');
      emCanvas.width = sz;
      emCanvas.height = sz;
      const cCtx = colCanvas.getContext('2d');
      const eCtx = emCanvas.getContext('2d');
      if (cCtx && eCtx) {
        cCtx.fillStyle = '#343b46';
        cCtx.fillRect(0, 0, sz, sz);
        eCtx.fillStyle = '#000000';
        eCtx.fillRect(0, 0, sz, sz);

        // Horizontal panoramic Bondinho terminal glass galleries
        const bands = [
          { y: 22, h: 28 },
          { y: 68, h: 32 },
        ];
        for (let bi = 0; bi < bands.length; bi++) {
          const b = bands[bi];
          cCtx.fillStyle = '#474f5c';
          cCtx.fillRect(0, b.y - 4, sz, 4);
          for (let x = 6; x < sz - 8; x += 14) {
            cCtx.fillStyle = '#e7d0a3';
            cCtx.fillRect(x, b.y, 10, b.h);
            eCtx.fillStyle = '#ffdca0';
            eCtx.fillRect(x, b.y, 10, b.h);
          }
        }
        // Subtle upper roof cornice trim
        cCtx.fillStyle = '#4f5764';
        cCtx.fillRect(0, 0, sz, 10);
      }
      const map = this.trackTex(new THREE.CanvasTexture(colCanvas));
      map.colorSpace = THREE.SRGBColorSpace;
      map.wrapS = THREE.RepeatWrapping;
      map.wrapT = THREE.ClampToEdgeWrapping;
      map.needsUpdate = true;

      const emissiveMap = this.trackTex(new THREE.CanvasTexture(emCanvas));
      emissiveMap.colorSpace = THREE.SRGBColorSpace;
      emissiveMap.wrapS = THREE.RepeatWrapping;
      emissiveMap.wrapT = THREE.ClampToEdgeWrapping;
      emissiveMap.needsUpdate = true;
      return { map, emissiveMap };
    };

    const stationTexPair = createBondinhoStationTextures();
    const stationMat = this.trackMat(
      applyHorizonFog(
        new THREE.MeshStandardMaterial({
          map: stationTexPair.map,
          emissiveMap: stationTexPair.emissiveMap,
          color: 0xd0d4dc,
          emissive: 0xffd89b,
          emissiveIntensity: 0.9,
          roughness: 0.78,
          metalness: 0.08,
          envMapIntensity: 0.16,
          fog: true,
        }),
        0.34,
        0.78
      )
    );

    const cStartX = urcaX + 18.0;
    const cStartY = urcaSummitY + 0.6;
    const cStartZ = urcaZ - 3.6;
    const cEndX = -13.5;
    const cEndY = paoSummitY - 10.2;
    const cEndZ = 2.8;
    const cableYaw = Math.atan2(cStartZ - cEndZ, cEndX - cStartX);
    const cOffsets = [-2.8, 2.8];

    const stationSubGeos: THREE.BufferGeometry[] = [];
    const pushTransformedBox = (
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      ry: number
    ): void => {
      const bg = new THREE.BoxGeometry(w, h, d);
      bg.rotateY(ry);
      bg.translate(x, y, z);
      stationSubGeos.push(bg);
    };

    // Estação Morro da Urca (main terminal + panoramic annex seated on Urca summit plateau)
    pushTransformedBox(22.0, 7.6, 13.0, urcaX + 11.0, urcaSummitY - 1.4, urcaZ - 2.2, cableYaw);
    pushTransformedBox(13.5, 4.8, 9.6, urcaX - 4.0, urcaSummitY - 2.4, urcaZ + 1.4, cableYaw);
    // Estação Pão de Açúcar (upper arrival building + viewing deck on Pão de Açúcar west shoulder)
    pushTransformedBox(14.5, 6.0, 9.8, -14.5, paoSummitY - 12.2, 3.0, cableYaw);
    pushTransformedBox(8.8, 3.8, 7.2, -7.5, paoSummitY - 10.6, 1.4, cableYaw);
    // 2 illuminated Bondinho cabins suspended beneath the two cables
    const cabinSpecs = [
      { t: 0.34, offZ: cOffsets[0] },
      { t: 0.68, offZ: cOffsets[1] },
    ];
    for (let i = 0; i < cabinSpecs.length; i++) {
      const cf = cabinSpecs[i];
      const sag = -10.5 * cf.t * (1.0 - cf.t);
      pushTransformedBox(
        5.0,
        3.0,
        3.2,
        cStartX + (cEndX - cStartX) * cf.t,
        cStartY + (cEndY - cStartY) * cf.t + sag - 2.0,
        cStartZ + (cEndZ - cStartZ) * cf.t + cf.offZ,
        cableYaw
      );
    }

    const paoStationsCabinsGeom = this.trackGeo(mergeIndexedGeos(stationSubGeos, false, true));
    const paoStationsCabinsMesh = new THREE.Mesh(paoStationsCabinsGeom, stationMat);
    paoStationsCabinsMesh.name = 'paoBondinhoStationsAndCabins';

    // 3. DRAW CALL 3: BONDINHO CATENARY CABLES (2 TubeGeometry spans merged, diameter = 0.52 m >= 0.45 m for crisp mobile rendering)
    const cableSubGeos: THREE.BufferGeometry[] = [];
    for (let ci = 0; ci < 2; ci++) {
      const offZ = cOffsets[ci];
      const curvePts: THREE.Vector3[] = [];
      for (let si = 0; si <= 6; si++) {
        const t = si / 6;
        const sag = -10.5 * t * (1.0 - t);
        curvePts.push(
          new THREE.Vector3(
            cStartX + (cEndX - cStartX) * t,
            cStartY + (cEndY - cStartY) * t + sag,
            cStartZ + (cEndZ - cStartZ) * t + offZ
          )
        );
      }
      const cableCurve = new THREE.CatmullRomCurve3(curvePts);
      cableSubGeos.push(new THREE.TubeGeometry(cableCurve, 14, 0.26, 5, false)); // diameter = 0.52 m >= 0.45 m
    }
    const paoCableGeom = this.trackGeo(mergeIndexedGeos(cableSubGeos, false, false));
    const paoCableMat = this.trackMat(
      applyHorizonFog(
        new THREE.MeshStandardMaterial({
          color: 0x4b5563,
          roughness: 0.65,
          metalness: 0.35,
          emissive: 0x243044,
          emissiveIntensity: 0.28,
          fog: true,
        }),
        0.34,
        0.78
      )
    );
    const paoCableMesh = new THREE.Mesh(paoCableGeom, paoCableMat);
    paoCableMesh.name = 'paoBondinhoCables';

    paoGroup.add(paoMassifMesh, paoStationsCabinsMesh, paoCableMesh);
    paoGroup.traverse((obj) => {
      obj.castShadow = false;
      obj.receiveShadow = false;
      obj.frustumCulled = false;
      obj.matrixAutoUpdate = false;
      obj.updateMatrix();
    });
    this.group.add(paoGroup);

    // Helper for faceted crag blocks used by Morro Dois Irmãos & Pedra da Gávea foothill shoulders
    const makeRockCrag = (
      radius: number,
      sx: number,
      sy: number,
      sz: number,
      rx: number,
      ry: number,
      rz: number,
      mat: THREE.Material
    ): THREE.Mesh => {
      const m = new THREE.Mesh(this.trackGeo(new THREE.DodecahedronGeometry(radius, 0)), mat);
      m.scale.set(sx, sy, sz);
      m.rotation.set(rx, ry, rz);
      return m;
    };
    const doisGraniteMat = this.trackMat(
      applyHorizonFog(
        new THREE.MeshStandardMaterial({
          color: 0x6b6f75,
          roughness: 0.88,
          metalness: 0.0,
          emissive: 0x222933,
          emissiveIntensity: 0.22,
          flatShading: true,
          fog: true,
        }),
        0.34,
        0.78
      )
    );

    // Morro Dois Irmãos off the Leblon/Niemeyer coast (s ~ 1400..2400 m)
    // Compound asymmetric granite twin-peak massif anchored solidly below sea level (world base y = -60 m)
    sampleRioSplineInto(lmScratch, 1850);
    const doisPos = enforceLandmarkClearance(
      lmScratch.posX + lmScratch.rightX * 360 + lmScratch.tangentX * 260,
      lmScratch.posZ + lmScratch.rightZ * 360 + lmScratch.tangentZ * 260,
      210
    );
    const doisGroup = new THREE.Group();
    doisGroup.position.set(doisPos.x, -14, doisPos.z);
    doisGroup.rotation.y = 0.42;

    // 5 asymmetric tilted granite blocks deeply seated into the submerged coastal slopes (world y_base <= -21.9 m)
    const irmaoMaior = makeRockCrag(54, 1.05, 2.02, 0.78, 0.06, 0.25, -0.14, doisGraniteMat);
    irmaoMaior.position.set(-6, 74, 0);
    const irmaoWestButtress = makeRockCrag(46, 1.15, 1.38, 0.84, -0.1, 0.85, 0.2, doisGraniteMat);
    irmaoWestButtress.position.set(-48, 42, 8);
    const irmaoSaddle = makeRockCrag(42, 1.25, 1.14, 0.76, 0.08, -0.45, -0.06, doisGraniteMat);
    irmaoSaddle.position.set(38, 40, 10);
    const irmaoMenor = makeRockCrag(46, 0.98, 1.78, 0.76, -0.08, 1.15, 0.16, doisGraniteMat);
    irmaoMenor.position.set(82, 62, 16);
    const irmaoEastButtress = makeRockCrag(38, 1.18, 1.14, 0.82, 0.12, 0.4, -0.22, doisGraniteMat);
    irmaoEastButtress.position.set(116, 30, 22);

    // 3 continuous organic forested foothill slopes plunging straight into sea down to local y = -46 m (world y = -60 m; zero flat plinth shelf)
    const doisBaseLocalY = -46.0;
    const makeDoisFoothill = (
      rBot: number,
      topY: number,
      sx: number,
      sz: number,
      x: number,
      z: number,
      ry: number,
      seed: number
    ): THREE.Mesh => {
      const g = this.trackGeo(
        buildFacetedPeakLathe(
          [
            [rBot, doisBaseLocalY],
            [rBot * 0.78, 8],
            [rBot * 0.56, topY * 0.58],
            [rBot * 0.30, topY * 0.86],
            [0.01, topY],
          ],
          10,
          0.14,
          -0.09,
          0.0,
          0.0,
          doisBaseLocalY,
          seed
        )
      );
      g.scale(sx, 1, sz);
      const m = new THREE.Mesh(g, massifMat);
      m.position.set(x, 0, z);
      m.rotation.y = ry;
      return m;
    };
    const doisBaseW = makeDoisFoothill(164, 56, 1.28, 0.96, -24, 4, 0.3, 107);
    const doisBaseC = makeDoisFoothill(176, 52, 1.38, 0.92, 40, 10, -0.5, 113);
    const doisBaseE = makeDoisFoothill(152, 50, 1.22, 0.94, 98, 18, 0.9, 127);

    doisGroup.add(
      irmaoMaior,
      irmaoWestButtress,
      irmaoSaddle,
      irmaoMenor,
      irmaoEastButtress,
      doisBaseW,
      doisBaseC,
      doisBaseE
    );
    doisGroup.traverse((obj) => {
      obj.castShadow = false;
      obj.receiveShadow = false;
      obj.frustumCulled = false;
    });
    this.group.add(doisGroup);

    // Pedra da Gávea: authentic prismatic flat-topped horizontal tabletop plateau (mesa) + steep chamfered granite cliffs + 3 stepped buttresses (world base y = -60 m, horizon-fog blended)
    sampleRioSplineInto(lmScratch, 5480);
    const gaveaPos = enforceLandmarkClearance(
      lmScratch.posX + lmScratch.rightX * 380 + lmScratch.tangentX * 190,
      lmScratch.posZ + lmScratch.rightZ * 380 + lmScratch.tangentZ * 190,
      215
    );
    const gaveaMat = this.trackMat(
      applyHorizonFog(
        new THREE.MeshStandardMaterial({
          color: 0x6c7075,
          roughness: 0.88,
          metalness: 0.02,
          emissive: 0x222933,
          emissiveIntensity: 0.24,
          flatShading: true,
          fog: true,
        }),
        0.34,
        0.78
      )
    );
    const gaveaGroup = new THREE.Group();
    gaveaGroup.position.set(gaveaPos.x, -16, gaveaPos.z);
    gaveaGroup.rotation.y = 0.28;

    // Two broad continuous forested foothill slopes plunging directly into sea down to local y = -44 m (world y = -60 m; zero flat plinth shelf)
    const gaveaBaseLocalY = -44.0;
    const makeGaveaFoothill = (
      rBot: number,
      topY: number,
      sx: number,
      sz: number,
      x: number,
      z: number,
      ry: number,
      seed: number
    ): THREE.Mesh => {
      const g = this.trackGeo(
        buildFacetedPeakLathe(
          [
            [rBot, gaveaBaseLocalY],
            [rBot * 0.78, 10],
            [rBot * 0.56, topY * 0.54],
            [rBot * 0.30, topY * 0.84],
            [0.01, topY],
          ],
          10,
          0.13,
          -0.08,
          0.0,
          0.0,
          gaveaBaseLocalY,
          seed
        )
      );
      g.scale(sx, 1, sz);
      const m = new THREE.Mesh(g, massifMat);
      m.position.set(x, 0, z);
      m.rotation.y = ry;
      return m;
    };
    const gaveaFootW = makeGaveaFoothill(196, 94, 1.32, 0.98, -46, 8, 0.35, 131);
    const gaveaFootE = makeGaveaFoothill(184, 88, 1.26, 0.94, 58, -4, -0.45, 137);

    // Steep faceted vertical granite monolith shaft buried down to local y = -44 m (world y = -60 m) supporting the flat tabletop plateau
    const gaveaShaftH = 170 - gaveaBaseLocalY; // 214 m (-44..+170 local => -60..+154 world)
    const gaveaShaftGeom = this.trackGeo(new THREE.CylinderGeometry(68, 114, gaveaShaftH, 7, 1));
    gaveaShaftGeom.scale(1.28, 1.0, 0.90);
    const gaveaShaft = new THREE.Mesh(gaveaShaftGeom, gaveaMat);
    gaveaShaft.position.set(0, gaveaBaseLocalY + gaveaShaftH * 0.5, 0);
    gaveaShaft.rotation.y = 0.18;

    // Prismatic flat-topped horizontal tabletop mesa slab (unmistakable flat skyline profile)
    const gaveaMesaSlabGeom = this.trackGeo(new THREE.CylinderGeometry(74, 70, 26, 7, 1));
    gaveaMesaSlabGeom.scale(1.34, 1.0, 0.92);
    const gaveaMesaSlab = new THREE.Mesh(gaveaMesaSlabGeom, gaveaMat);
    gaveaMesaSlab.position.set(2, 174, -2);
    gaveaMesaSlab.rotation.y = 0.18;

    // Crisp beveled upper tabletop cornice cap (strictly horizontal flat top face at local y = 191 -> world y = 175 m)
    const gaveaMesaCapGeom = this.trackGeo(new THREE.CylinderGeometry(68, 74, 8, 7, 1));
    gaveaMesaCapGeom.scale(1.32, 1.0, 0.90);
    const gaveaMesaCap = new THREE.Mesh(gaveaMesaCapGeom, gaveaMat);
    gaveaMesaCap.position.set(2, 189, -2);
    gaveaMesaCap.rotation.y = 0.18;

    // 3 stepped asymmetric faceted rock buttresses below the mesa cliffs (anchored down to local y = -44 m -> world y = -60 m)
    const gaveaButWH = 123 - gaveaBaseLocalY;
    const gaveaButtressWGeom = this.trackGeo(new THREE.CylinderGeometry(40, 82, gaveaButWH, 6, 1));
    gaveaButtressWGeom.scale(1.12, 1.0, 0.88);
    const gaveaButtressW = new THREE.Mesh(gaveaButtressWGeom, gaveaMat);
    gaveaButtressW.position.set(-58, gaveaBaseLocalY + gaveaButWH * 0.5, 10);
    gaveaButtressW.rotation.set(0.03, 0.42, 0.06);

    const gaveaButEH = 136 - gaveaBaseLocalY;
    const gaveaButtressEGeom = this.trackGeo(new THREE.CylinderGeometry(38, 76, gaveaButEH, 6, 1));
    gaveaButtressEGeom.scale(1.08, 1.0, 0.90);
    const gaveaButtressE = new THREE.Mesh(gaveaButtressEGeom, gaveaMat);
    gaveaButtressE.position.set(56, gaveaBaseLocalY + gaveaButEH * 0.5, -8);
    gaveaButtressE.rotation.set(-0.02, -0.52, -0.05);

    const gaveaButSH = 100 - gaveaBaseLocalY;
    const gaveaButtressSGeom = this.trackGeo(new THREE.CylinderGeometry(34, 70, gaveaButSH, 6, 1));
    gaveaButtressSGeom.scale(1.16, 1.0, 0.84);
    const gaveaButtressS = new THREE.Mesh(gaveaButtressSGeom, gaveaMat);
    gaveaButtressS.position.set(6, gaveaBaseLocalY + gaveaButSH * 0.5, 44);
    gaveaButtressS.rotation.set(0.06, 0.14, -0.03);

    gaveaGroup.add(
      gaveaFootW,
      gaveaFootE,
      gaveaShaft,
      gaveaMesaSlab,
      gaveaMesaCap,
      gaveaButtressW,
      gaveaButtressE,
      gaveaButtressS
    );
    gaveaGroup.traverse((obj) => {
      obj.castShadow = false;
      obj.receiveShadow = false;
      obj.frustumCulled = false;
    });
    this.group.add(gaveaGroup);

    // 7b. Offshore Horizon Islands (Ilhas Cagarras off Zona Sul & Ilhas Tijucas off Barra; horizon-fog blended, buried <= -15 m)
    const horizonRockMat = this.trackMat(
      applyHorizonFog(
        new THREE.MeshStandardMaterial({
          color: 0x6a747d,
          roughness: 0.86,
          metalness: 0.03,
          emissive: 0x26323d,
          emissiveIntensity: 0.22,
          flatShading: true,
          fog: true,
        }),
        0.42,
        0.86
      )
    );
    const horizonGreenMat = this.trackMat(
      applyHorizonFog(
        new THREE.MeshStandardMaterial({
          color: 0x3a6640,
          roughness: 0.88,
          metalness: 0.02,
          emissive: 0x1b3020,
          emissiveIntensity: 0.18,
          flatShading: true,
          fog: true,
        }),
        0.42,
        0.86
      )
    );
    const horizonIslandSpecs = [
      // Ilhas Cagarras archipelago (3 low islands off Copacabana/Ipanema)
      { s: 540, offR: 610, offT: 120, scaleX: 1.35, scaleY: 1.0, yaw: 0.35 },
      { s: 1140, offR: 690, offT: 60, scaleX: 1.05, scaleY: 0.82, yaw: -0.62 },
      { s: 1680, offR: 560, offT: 140, scaleX: 0.92, scaleY: 0.75, yaw: 1.1 },
      // Ilhas Tijucas (2 low islands off Barra da Tijuca)
      { s: 5820, offR: 540, offT: 90, scaleX: 1.25, scaleY: 0.92, yaw: -0.25 },
      { s: 6460, offR: 640, offT: -40, scaleX: 1.08, scaleY: 0.78, yaw: 0.78 },
    ];
    for (let i = 0; i < horizonIslandSpecs.length; i++) {
      const sp = horizonIslandSpecs[i];
      sampleRioSplineInto(lmScratch, sp.s);
      const pos = enforceLandmarkClearance(
        lmScratch.posX + lmScratch.rightX * sp.offR + lmScratch.tangentX * sp.offT,
        lmScratch.posZ + lmScratch.rightZ * sp.offR + lmScratch.tangentZ * sp.offT,
        320
      );
      const islG = new THREE.Group();
      islG.position.set(pos.x, OCEAN_Y - 5.5, pos.z);
      islG.rotation.y = sp.yaw;

      // Continuous outward-flaring rock islands deeply buried to local y = -24.0 m (world y_base = -30.85 m = OCEAN_Y - 29.5 m)
      const islBaseLocalY = -24.0;
      const mainPeakY = 32.0 * sp.scaleY;
      const mainRockGeom = this.trackGeo(
        buildFacetedPeakLathe(
          [
            [72, islBaseLocalY],
            [58, 2.0],
            [42, mainPeakY * 0.56],
            [22, mainPeakY * 0.86],
            [0.01, mainPeakY],
          ],
          10,
          0.16,
          -0.10,
          0.0,
          0.0,
          islBaseLocalY,
          149 + i * 13
        )
      );
      mainRockGeom.scale(1.42 * sp.scaleX, 1.0, 0.92);
      const mainRock = new THREE.Mesh(mainRockGeom, horizonRockMat);
      mainRock.rotation.y = 0.3 * i;

      const sidePeakY = 21.5 * sp.scaleY;
      const sideRockGeom = this.trackGeo(
        buildFacetedPeakLathe(
          [
            [54, islBaseLocalY],
            [44, 1.0],
            [30, sidePeakY * 0.58],
            [14, sidePeakY * 0.86],
            [0.01, sidePeakY],
          ],
          9,
          -0.14,
          0.10,
          0.0,
          0.0,
          islBaseLocalY,
          173 + i * 17
        )
      );
      sideRockGeom.scale(1.24 * sp.scaleX, 1.0, 0.86);
      const sideRock = new THREE.Mesh(sideRockGeom, horizonRockMat);
      sideRock.position.set(42 * sp.scaleX, 0, 12);
      sideRock.rotation.y = 0.9 + i;

      const greenCap = makeRockCrag(
        38,
        1.32 * sp.scaleX,
        0.3 * sp.scaleY,
        0.78,
        0.03,
        -0.4 * i,
        0.04,
        horizonGreenMat
      );
      greenCap.position.set(-4, 15.5 * sp.scaleY, -2);
      islG.add(mainRock, sideRock, greenCap);
      islG.traverse((obj) => {
        obj.castShadow = false;
        obj.receiveShadow = false;
        obj.frustumCulled = false;
      });
      this.group.add(islG);
    }

    // ------------------------------------------------------------------------
    // 8. STATIC START/FINISH GANTRY ARCH & CHECKERED START LINE AT s = 0
    // ------------------------------------------------------------------------
    const f0 = frames[0];
    const gantryHalfSpan = f0.wallHalfW + 0.9;
    const gantryGroup = new THREE.Group();
    gantryGroup.position.set(f0.posX, f0.posY, f0.posZ);

    const pillarGeom = this.trackGeo(new THREE.BoxGeometry(0.68, 7.8, 0.68));
    const pillarMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.35,
        metalness: 0.65,
      })
    );
    const beamGeom = this.trackGeo(new THREE.BoxGeometry(gantryHalfSpan * 2 + 1.1, 1.6, 0.76));
    const beamMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: gantryTex,
        roughness: 0.4,
        metalness: 0.25,
        emissive: 0x334155,
        emissiveIntensity: 0.38,
      })
    );
    const leftPillar = new THREE.Mesh(pillarGeom, pillarMat);
    leftPillar.position.set(-gantryHalfSpan, 3.9, 0);
    const rightPillar = new THREE.Mesh(pillarGeom, pillarMat);
    rightPillar.position.set(gantryHalfSpan, 3.9, 0);
    const topBeam = new THREE.Mesh(beamGeom, beamMat);
    topBeam.position.set(0, 7.2, 0);
    gantryGroup.add(leftPillar, rightPillar, topBeam);
    this.group.add(gantryGroup);

    const startLineGeom = this.trackGeo(new THREE.PlaneGeometry(f0.halfRoadW * 2, 3.2));
    startLineGeom.rotateX(-Math.PI / 2);
    const startLineMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: startLineTex,
        roughness: 0.62,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );
    const startLineMesh = new THREE.Mesh(startLineGeom, startLineMat);
    startLineMesh.position.set(f0.posX, f0.posY + 0.015, f0.posZ);
    startLineMesh.renderOrder = 2;
    this.group.add(startLineMesh);

    // ------------------------------------------------------------------------
    // 9. STATIC INSTANCED PROPS AROUND THE CLOSED 7,500m CIRCUIT (BUILD ONCE)
    // ------------------------------------------------------------------------
    const copaModernTex = createCopacabanaFacadeTexture(0);
    this.trackTex(copaModernTex.map);
    this.trackTex(copaModernTex.emissiveMap);
    this.zonaSulBldgMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: copaModernTex.map,
        emissiveMap: copaModernTex.emissiveMap,
        emissive: 0xffd89b,
        emissiveIntensity: 0.90,
        color: 0xffffff,
        roughness: 0.88,
        metalness: 0.0,
      })
    );
    this.barraBldgMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: barraTex.map,
        emissiveMap: barraTex.emissiveMap,
        emissive: 0xffd89b,
        emissiveIntensity: 0.92,
        color: 0xffffff,
        roughness: 0.52,
        metalness: 0.22,
      })
    );
    this.barraBldgAltMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: barraTexAlt.map,
        emissiveMap: barraTexAlt.emissiveMap,
        emissive: 0xffd89b,
        emissiveIntensity: 0.85,
        color: 0xffffff,
        roughness: 0.6,
        metalness: 0.18,
      })
    );
    this.lampGlowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffdfb0,
        emissive: 0xffb347,
        emissiveIntensity: 1.2,
        roughness: 0.3,
        metalness: 0.1,
      })
    );
    this.tunnelLampMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffedd5,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.95,
        roughness: 0.28,
        metalness: 0.08,
      })
    );
    this.tunnel2LampMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfde6c4,
        emissive: 0xd97706,
        emissiveIntensity: 1.30,
        roughness: 0.34,
        metalness: 0.08,
      })
    );
    this.kioskWarmMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfef3c7,
        emissive: 0xffb347,
        emissiveIntensity: 1.05,
        roughness: 0.35,
        metalness: 0.08,
      })
    );

    const frameScratch = createRioSplineFrame();
    const sampleAt = (s: number): RioSplineFrame => {
      sampleRioSplineInto(frameScratch, s);
      return frameScratch;
    };

    const headingYawFromFrame = (f: RioSplineFrame): number => Math.atan2(-f.tangentX, -f.tangentZ);

    const orientMatrix = new THREE.Matrix4();
    const basisX = new THREE.Vector3();
    const basisY = new THREE.Vector3();
    const basisZ = new THREE.Vector3();
    const orientObjectToFrame = (obj: THREE.Object3D, f: RioSplineFrame): void => {
      basisX.set(f.rightX, f.rightY, f.rightZ).normalize();
      basisY.set(f.upX, f.upY, f.upZ).normalize();
      basisZ.set(-f.tangentX, -f.tangentY, -f.tangentZ).normalize();
      orientMatrix.makeBasis(basisX, basisY, basisZ);
      obj.quaternion.setFromRotationMatrix(orientMatrix);
      obj.position.set(f.posX, f.posY, f.posZ);
    };

    // Helper: partition dense InstancedMeshes into tight ~350 m spatial chunks along s for real mobile frustum culling
    const addSpatialInstancedChunks = <T extends { s: number }>(
      items: T[],
      chunkSpanM: number,
      geom: THREE.BufferGeometry,
      mat: THREE.Material,
      fillInstance: (item: T, inst: THREE.InstancedMesh, idx: number) => void,
      opts?: {
        hasColor?: boolean;
        renderOrder?: number;
        registerCanopyChunk?: boolean;
      }
    ): number => {
      if (items.length === 0) return 0;
      const buckets = new Map<number, T[]>();
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const key = Math.floor(Math.max(0, item.s) / chunkSpanM);
        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = [];
          buckets.set(key, bucket);
        }
        bucket.push(item);
      }
      let chunkCount = 0;
      buckets.forEach((bucket) => {
        const count = bucket.length;
        if (count <= 0) return;
        const inst = new THREE.InstancedMesh(geom, mat, count);
        let minS = Infinity;
        let maxS = -Infinity;
        for (let i = 0; i < count; i++) {
          const item = bucket[i];
          if (item.s < minS) minS = item.s;
          if (item.s > maxS) maxS = item.s;
          fillInstance(item, inst, i);
        }
        inst.instanceMatrix.needsUpdate = true;
        if (opts?.hasColor && inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.computeBoundingSphere();
        inst.frustumCulled = true;
        inst.castShadow = false;
        inst.receiveShadow = false;
        if (opts?.renderOrder !== undefined) inst.renderOrder = opts.renderOrder;
        inst.matrixAutoUpdate = false;
        inst.updateMatrix();
        if (opts?.registerCanopyChunk) {
          this.canopyChunks.push({
            mesh: inst,
            midS: (minS + maxS) * 0.5,
            halfSpanS: (maxS - minS) * 0.5,
          });
        }
        this.group.add(inst);
        chunkCount++;
      });
      return chunkCount;
    };

    // 9a-0. Authentic Urban Species: Amendoeiras Costeiras (2-lobe canopy + concrete/soil tree pits),
    //       Palmeiras Imperiais & Ocean-Facing (+R) Calçadão Benches
    const almondTrunkGeom = this.trackGeo(createAlmondTrunkGeometry());
    const almondCanopyGeom = this.trackGeo(createAlmondCanopyGeometry());
    const imperialTrunkGeom = this.trackGeo(createImperialPalmTrunkGeometry());
    const imperialFrondsGeom = this.trackGeo(createImperialPalmFrondsGeometry());
    const benchWoodGeom = this.trackGeo(createUrbanBenchWoodGeometry());
    const benchConcreteGeom = this.trackGeo(createUrbanBenchConcreteGeometry());
    const treePitRimGeom = this.trackGeo(createTreePitRimGeometry());
    const treePitSoilGeom = this.trackGeo(createTreePitSoilGeometry());

    const almondTrunkMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x4a3728, roughness: 0.9, metalness: 0.02 })
    );
    const almondCanopyMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0.0, flatShading: false })
    );
    const imperialTrunkMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.75, metalness: 0.05 })
    );
    const imperialFrondsMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.72, metalness: 0.04 })
    );
    const benchWoodMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x7c4a26, roughness: 0.84, metalness: 0.02 })
    );
    const benchConcreteMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.86, metalness: 0.04 })
    );
    const treePitRimMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.88, metalness: 0.02 })
    );
    const treePitSoilMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.96, metalness: 0.0 })
    );

    // Pure natural Rio coastal greens (eliminates autumn brown-orange 0x8c4a2b / 0x6e5c2e)
    const almondPalette = [0x23592a, 0x2d6a30, 0x3b7234, 0x1e4d26, 0x456b32];
    const almondPlacements: Array<{ s: number; x: number; y: number; z: number; rotY: number; scale: number; colorHex: number }> = [];
    const treePitPlacements: Array<{ s: number; x: number; y: number; z: number; yaw: number }> = [];

    // Sector 1: Amendoeiras seated cleanly on -R building sidewalk (lat = -(halfRoadW + 5.00 m), clear of parking bay, facades & cross-street mouths)
    for (let s = 65; s <= 2360; s += 75) {
      if (isNearTunnel(s, 28) || (s >= 470 && s <= 630) || isInCrossStreetMouth(s, 2.2, 'copa')) continue;
      const f = sampleAt(s);
      const latL = -(f.halfRoadW + 5.00);
      const col = almondPalette[Math.floor(hash01(s * 1.7) * almondPalette.length) % almondPalette.length];
      const wx = f.posX + f.rightX * latL;
      const wz = f.posZ + f.rightZ * latL;
      almondPlacements.push({
        s,
        x: wx,
        y: f.posY - 0.02,
        z: wz,
        rotY: hash01(s * 2.3) * Math.PI * 2,
        scale: 0.92 + hash01(s * 0.83) * 0.28,
        colorHex: col,
      });
      treePitPlacements.push({
        s,
        x: wx,
        y: f.posY + 0.06,
        z: wz,
        yaw: headingYawFromFrame(f),
      });
    }
    for (const s of [7265, 7345, 7425]) {
      if (isInCrossStreetMouth(s, 2.2, 'copa')) continue;
      const f = sampleAt(s);
      const latL = -(f.halfRoadW + 5.00);
      const col = almondPalette[Math.floor(hash01(s * 1.7) * almondPalette.length) % almondPalette.length];
      const wx = f.posX + f.rightX * latL;
      const wz = f.posZ + f.rightZ * latL;
      almondPlacements.push({
        s,
        x: wx,
        y: f.posY - 0.02,
        z: wz,
        rotY: hash01(s * 2.3) * Math.PI * 2,
        scale: 0.95,
        colorHex: col,
      });
      treePitPlacements.push({
        s,
        x: wx,
        y: f.posY + 0.06,
        z: wz,
        yaw: headingYawFromFrame(f),
      });
    }

    // Sector 3: Amendoeiras on Barra verge with square concrete+soil tree pits (clear of Barra -R access roads)
    for (let s = 5570; s <= 6870; s += 95) {
      if (isNearTunnel(s, 28) || isOnBridge(s, 25) || (s >= 6120 && s <= 6680)) continue;
      const f = sampleAt(s);
      const onRight = hash01(s * 1.2) > 0.45;
      if (!onRight && isInCrossStreetMouth(s, 3.6, 'barra')) continue;
      const lat = onRight ? f.wallHalfW + 5.0 : -(f.wallHalfW + 5.0);
      const col = almondPalette[Math.floor(hash01(s * 2.1) * almondPalette.length) % almondPalette.length];
      const wx = f.posX + f.rightX * lat;
      const wz = f.posZ + f.rightZ * lat;
      almondPlacements.push({
        s,
        x: wx,
        y: f.posY - 0.06,
        z: wz,
        rotY: hash01(s * 1.9) * Math.PI * 2,
        scale: 0.9 + hash01(s * 0.77) * 0.3,
        colorHex: col,
      });
      treePitPlacements.push({
        s,
        x: wx,
        y: f.posY + 0.04,
        z: wz,
        yaw: headingYawFromFrame(f),
      });
    }

    // Palmeiras imperiais: 6 at Copacabana Palace + 8 at Barra condo gates
    const imperialPlacements: Array<{ s: number; x: number; y: number; z: number; rotY: number; scale: number }> = [];
    for (const s of [530, 542, 554, 566, 578, 590]) {
      const f = sampleAt(s);
      const lat = -(f.wallHalfW + 19.5);
      const wx = f.posX + f.rightX * lat;
      const wz = f.posZ + f.rightZ * lat;
      imperialPlacements.push({
        s,
        x: wx,
        y: f.posY - 0.1,
        z: wz,
        rotY: hash01(s * 1.3) * Math.PI * 2,
        scale: 1.05 + hash01(s * 0.7) * 0.12,
      });
      treePitPlacements.push({
        s,
        x: wx,
        y: f.posY + 0.04,
        z: wz,
        yaw: headingYawFromFrame(f),
      });
    }
    for (const s of [5750, 5950, 6650, 6800]) {
      const f = sampleAt(s);
      for (const dLat of [12.0, 16.5]) {
        const lat = -(f.wallHalfW + dLat);
        const wx = f.posX + f.rightX * lat;
        const wz = f.posZ + f.rightZ * lat;
        imperialPlacements.push({
          s,
          x: wx,
          y: f.posY - 0.1,
          z: wz,
          rotY: hash01((s + dLat) * 1.5) * Math.PI * 2,
          scale: 1.0 + hash01((s + dLat) * 0.9) * 0.15,
        });
        treePitPlacements.push({
          s,
          x: wx,
          y: f.posY + 0.04,
          z: wz,
          yaw: headingYawFromFrame(f),
        });
      }
    }

    // Beachfront & Kiosk Benches ONLY (ZERO benches on left/building side of Copacabana or loose outside kiosks!)
    // Bench geometry local front = +Z -> rotation.y = atan2(f.rightX, f.rightZ) faces strictly +R (ocean/horizon!)
    const benchPlacements: Array<{ s: number; x: number; y: number; z: number; yaw: number }> = [];
    const addOceanFacingBenchPair = (sCenter: number, latRightOffset: number, yLift = 0.06): void => {
      for (const ds of [-1.7, 1.7]) {
        const s = sCenter + ds;
        if (isNearTunnel(s, 30) || isOnBridge(s, 25)) continue;
        const f = sampleAt(s);
        const yawFaceOcean = Math.atan2(f.rightX, f.rightZ);
        benchPlacements.push({
          s,
          x: f.posX + f.rightX * latRightOffset,
          y: f.posY + yLift,
          z: f.posZ + f.rightZ * latRightOffset,
          yaw: yawFaceOcean,
        });
      }
    };
    // (a) Copacabana right beachfront calçadão beside kiosks (lat = +(halfRoadW + 6.45 m), facing strictly +R ocean)
    for (let sK = 125; sK <= 2360; sK += 172) {
      if (isNearTunnel(sK, 34)) continue;
      const sB = sK - 8.5;
      const f = sampleAt(sB);
      addOceanFacingBenchPair(sB, f.halfRoadW + 6.45, 0.095);
    }
    if (!isNearTunnel(7335, 34)) {
      const fEndB = sampleAt(7326);
      addOceanFacingBenchPair(7326, fEndB.halfRoadW + 6.45, 0.095);
    }
    // (b) Barra beachfront beside the 7 Barra kiosks ONLY (facing strictly +R ocean)
    for (const sK of [5575, 5710, 5845, 5980, 6085, 6725, 6845]) {
      const sB = sK + 6.5;
      const f = sampleAt(sB);
      addOceanFacingBenchPair(sB, f.halfRoadW + 5.2, 0.02);
    }

    addSpatialInstancedChunks(almondPlacements, 400, almondTrunkGeom, almondTrunkMat, (a, inst, i) => {
      this.dummy.position.set(a.x, a.y, a.z);
      this.dummy.rotation.set(0, a.rotY, 0);
      this.dummy.scale.set(a.scale, a.scale, a.scale);
      this.dummy.updateMatrix();
      inst.setMatrixAt(i, this.dummy.matrix);
    });
    addSpatialInstancedChunks(
      almondPlacements,
      400,
      almondCanopyGeom,
      almondCanopyMat,
      (a, inst, i) => {
        this.dummy.position.set(a.x, a.y, a.z);
        this.dummy.rotation.set(0, a.rotY, 0);
        this.dummy.scale.set(a.scale, a.scale, a.scale);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(a.colorHex);
        inst.setColorAt(i, this.tempColor);
      },
      { hasColor: true }
    );

    const fillImperialPalm = (
      p: { x: number; y: number; z: number; rotY: number; scale: number },
      inst: THREE.InstancedMesh,
      i: number
    ) => {
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(0, p.rotY, 0);
      this.dummy.scale.set(p.scale, p.scale, p.scale);
      this.dummy.updateMatrix();
      inst.setMatrixAt(i, this.dummy.matrix);
    };
    addSpatialInstancedChunks(imperialPlacements, 400, imperialTrunkGeom, imperialTrunkMat, fillImperialPalm);
    addSpatialInstancedChunks(imperialPlacements, 400, imperialFrondsGeom, imperialFrondsMat, fillImperialPalm);

    const fillUnitYaw = (
      item: { x: number; y: number; z: number; yaw: number },
      inst: THREE.InstancedMesh,
      i: number
    ) => {
      this.dummy.position.set(item.x, item.y, item.z);
      this.dummy.rotation.set(0, item.yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      inst.setMatrixAt(i, this.dummy.matrix);
    };
    addSpatialInstancedChunks(benchPlacements, 400, benchWoodGeom, benchWoodMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(benchPlacements, 400, benchConcreteGeom, benchConcreteMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(treePitPlacements, 400, treePitRimGeom, treePitRimMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(treePitPlacements, 400, treePitSoilGeom, treePitSoilMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });

    // 9a. Coconut Palms (Zona Sul + organic Barra restinga + Condo gardens + Island, excluding tunnels & bridge)
    const palmPlacements: Array<{
      s: number;
      x: number;
      y: number;
      z: number;
      rotY: number;
      scale: number;
      leanX?: number;
      leanZ?: number;
      groundY?: number;
      sectorId?: 1 | 2 | 3;
      skipShadow?: boolean;
    }> = [];
    for (let s = 25; s < RIO_SPLINE_LENGTH_METERS; s += 25) {
      if (isNearTunnel(s, 24) || isOnBridge(s, 18)) continue;
      const fCheck = sampleAt(s);
      if (fCheck.sectorId === 2) continue;

      if (fCheck.sectorId === 3) {
        // Barra da Tijuca (Av. Lúcio Costa): organic non-military scatter across restinga & verge
        if (hash01(s * 1.91) < 0.28) continue;
        const sOrg = Math.min(RIO_SPLINE_LENGTH_METERS - 24, s + (hash01(s * 3.13) - 0.5) * 12);
        if (isNearTunnel(sOrg, 24) || isOnBridge(sOrg, 18)) continue;
        const f = sampleAt(sOrg);
        const inChicane = sOrg >= 6120 && sOrg <= 6680;
        const latR = inChicane
          ? Math.max(26.0, f.wallHalfW + 3.2 + hash01(sOrg * 0.43) * 5.0)
          : f.wallHalfW + 2.4 + hash01(sOrg * 0.43) * 8.2;
        const lean = (hash01(sOrg * 0.87) - 0.5) * 0.22;
        palmPlacements.push({
          s: sOrg,
          x: f.posX + f.rightX * latR,
          y: f.posY - 0.14,
          z: f.posZ + f.rightZ * latR,
          rotY: hash01(sOrg * 1.7) * Math.PI * 2,
          scale: 0.78 + hash01(sOrg * 0.73) * 0.48,
          leanX: lean,
          leanZ: (hash01(sOrg * 1.29) - 0.5) * 0.16,
          groundY: f.posY,
          sectorId: 3,
        });
      } else {
        // Zona Sul (Copacabana/Ipanema): coastal beach edge outside 5.20m beachfront calçadão & occasional left outer sidewalk palm
        const dLatBeach = 8.3 + hash01(s * 0.31) * 2.2;
        const latR = fCheck.halfRoadW + dLatBeach;
        const beachT = clamp01((dLatBeach - 7.55) / (20.5 - 7.55));
        const palmSandY =
          (fCheck.posY - 0.06) + ((fCheck.posY * 0.55 - 0.16) - (fCheck.posY - 0.06)) * beachT;
        palmPlacements.push({
          s,
          x: fCheck.posX + fCheck.rightX * latR,
          y: fCheck.posY - 0.14,
          z: fCheck.posZ + fCheck.rightZ * latR,
          rotY: hash01(s * 1.7) * Math.PI * 2,
          scale: 0.88 + hash01(s * 0.73) * 0.36,
          groundY: palmSandY,
          sectorId: 1,
        });
        if (Math.floor(s / 25) % 3 === 0 && !isInCrossStreetMouth(s, 2.2, 'copa')) {
          const latL = -(fCheck.halfRoadW + 5.55);
          palmPlacements.push({
            s,
            x: fCheck.posX + fCheck.rightX * latL,
            y: fCheck.posY - 0.08,
            z: fCheck.posZ + fCheck.rightZ * latL,
            rotY: hash01(s * 2.9) * Math.PI * 2,
            scale: 0.84 + hash01(s * 1.13) * 0.3,
            groundY: fCheck.posY + 0.095,
            sectorId: 1,
          });
        }
      }
    }

    // 9a-bis. Copacabana Drivable/Jumpable Central Median (Av. Atlântica, dynamic ±medianHalfW = ±1.30 m => 2.60 m wide, +0.11 m chamfered)
    const medianMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: medianTex,
        color: 0xffffff,
        roughness: 0.78,
        metalness: 0.03,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      })
    );
    const buildMedianSegment = (segStartS: number, segEndS: number): void => {
      const steps = Math.max(2, Math.round((segEndS - segStartS) / 3.0));
      const ptsPerRing = 4;
      const positions = new Float32Array((steps + 1) * ptsPerRing * 3);
      const uvs = new Float32Array((steps + 1) * ptsPerRing * 2);
      const ys = [0.035, 0.11, 0.11, 0.035];
      const us = [0, 0.14, 0.86, 1.0];

      for (let i = 0; i <= steps; i++) {
        const s = segStartS + (i / steps) * (segEndS - segStartS);
        const f = sampleAt(s);
        const mHalf = Math.max(0.24, f.medianHalfW);
        const mInner = Math.max(0.08, mHalf - 0.18);
        const lats = [-mHalf, -mInner, mInner, mHalf];
        const endFade = Math.min(1, Math.min(s - segStartS, segEndS - s) / 3.0);
        const vCoord = s / 9.0;
        const rBase = i * ptsPerRing;
        for (let k = 0; k < ptsPerRing; k++) {
          const p = (rBase + k) * 3;
          const yOff = ys[k] * (k === 1 || k === 2 ? 0.45 + 0.55 * endFade : 0.7 + 0.3 * endFade);
          positions[p] = f.posX + f.rightX * lats[k] + f.upX * yOff;
          positions[p + 1] = f.posY + f.rightY * lats[k] + f.upY * yOff;
          positions[p + 2] = f.posZ + f.rightZ * lats[k] + f.upZ * yOff;
          const u = (rBase + k) * 2;
          uvs[u] = us[k];
          uvs[u + 1] = vCoord;
        }
      }
      const indices = new Uint16Array(steps * 3 * 6);
      let ptr = 0;
      for (let i = 0; i < steps; i++) {
        const r0 = i * ptsPerRing;
        const r1 = r0 + ptsPerRing;
        for (let k = 0; k < 3; k++) {
          const a0 = r0 + k;
          const b0 = a0 + 1;
          const a1 = r1 + k;
          const b1 = a1 + 1;
          indices[ptr++] = a0;
          indices[ptr++] = b0;
          indices[ptr++] = a1;
          indices[ptr++] = b0;
          indices[ptr++] = b1;
          indices[ptr++] = a1;
        }
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geom.setIndex(new THREE.BufferAttribute(indices, 1));
      geom.computeVertexNormals();
      const mesh = new THREE.Mesh(this.trackGeo(geom), medianMat);
      mesh.renderOrder = 2;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.group.add(mesh);
    };

    const medianInterval = 130;
    const medianBodyLen = 112; // leaves 18 m crossing gap every 130 m
    for (let s = 38; s < 2368; s += medianInterval) {
      const segEnd = Math.min(2368, s + medianBodyLen);
      if (segEnd - s >= 12) buildMedianSegment(s, segEnd);
    }
    buildMedianSegment(7286, 7358);
    buildMedianSegment(7376, 7464);

    // 9a-bis2. Copacabana Central Median Double-Arm LED Lamp Posts & Low Landscaping (s = 120..1650 m, lat = 0)
    const medianPoles: Array<{ s: number; x: number; y: number; z: number; yaw: number }> = [];
    const medianLandscaping: Array<{
      s: number;
      x: number;
      y: number;
      z: number;
      yaw: number;
      sx: number;
      sy: number;
      sz: number;
      hex: number;
    }> = [];
    const medianPoleOffsets = [18, 56, 94];
    const medianPlantOffsets = [8, 28, 46, 66, 84, 104]; // Midpoints 37 & 75 reserved cleanly for Faixa A median trees (>= 9 m shrub & 19 m pole clearance)
    const medianShrubPalette = [0x2f6b36, 0x3b7a37, 0x4d7c2b, 0x2a5c34];

    for (let segS = 38; segS < 2368; segS += medianInterval) {
      const segEnd = Math.min(2368, segS + medianBodyLen);
      for (let pi = 0; pi < medianPoleOffsets.length; pi++) {
        const sP = segS + medianPoleOffsets[pi];
        if (sP < 120 || sP > 1650 || sP > segEnd - 6) continue;
        const fP = sampleAt(sP);
        const lenT = Math.hypot(fP.tangentX, fP.tangentZ) || 1;
        medianPoles.push({
          s: sP,
          x: fP.posX,
          y: fP.posY + 0.08,
          z: fP.posZ,
          yaw: Math.atan2(fP.tangentX / lenT, fP.tangentZ / lenT),
        });
      }
      for (let li = 0; li < medianPlantOffsets.length; li++) {
        const sL = segS + medianPlantOffsets[li];
        if (sL < 120 || sL > 1650 || sL > segEnd - 4) continue;
        const fL = sampleAt(sL);
        const lenT = Math.hypot(fL.tangentX, fL.tangentZ) || 1;
        medianLandscaping.push({
          s: sL,
          x: fL.posX,
          y: fL.posY + 0.1,
          z: fL.posZ,
          yaw: Math.atan2(fL.tangentX / lenT, fL.tangentZ / lenT),
          sx: 0.78 + hash01(sL * 0.53) * 0.24,
          sy: 0.44 + hash01(sL * 0.89) * 0.24,
          sz: 1.55 + hash01(sL * 1.17) * 0.65,
          hex: medianShrubPalette[Math.floor(hash01(sL * 1.63) * medianShrubPalette.length) % medianShrubPalette.length],
        });
      }
    }

    const medianPoleGeom = this.trackGeo(
      combineGeometries([
        // Tapered steel shaft + base plinth strictly inside ±1.30 m median
        { geom: new THREE.CylinderGeometry(0.18, 0.22, 0.42, 8), x: 0, y: 0.21, z: 0 },
        { geom: new THREE.CylinderGeometry(0.08, 0.12, 6.85, 8), x: 0, y: 3.45, z: 0 },
        // Dual opposing horizontal arms spanning ±X (both carriageways)
        { geom: new THREE.BoxGeometry(2.9, 0.09, 0.11), x: 0, y: 6.88, z: 0 },
        // Angled strut braces
        { geom: new THREE.BoxGeometry(0.95, 0.06, 0.08).rotateZ(0.42), x: -0.46, y: 6.62, z: 0 },
        { geom: new THREE.BoxGeometry(0.95, 0.06, 0.08).rotateZ(-0.42), x: 0.46, y: 6.62, z: 0 },
        // Dual slim LED housings
        { geom: new THREE.BoxGeometry(0.68, 0.1, 0.28), x: -1.32, y: 6.94, z: 0 },
        { geom: new THREE.BoxGeometry(0.68, 0.1, 0.28), x: 1.32, y: 6.94, z: 0 },
      ])
    );
    const medianLedGeom = this.trackGeo(
      combineGeometries([
        { geom: new THREE.BoxGeometry(0.56, 0.05, 0.22), x: -1.32, y: 6.87, z: 0 },
        { geom: new THREE.BoxGeometry(0.56, 0.05, 0.22), x: 1.32, y: 6.87, z: 0 },
      ])
    );
    const medianPoleMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.48, metalness: 0.62 })
    );
    const medianLedMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffe4b8,
        emissive: 0xffb347,
        emissiveIntensity: 1.2,
        roughness: 0.22,
        metalness: 0.08,
      })
    );
    const medianBedGeom = this.trackGeo(new THREE.BoxGeometry(0.96, 0.16, 4.1));
    const medianBedMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x4b4338, roughness: 0.94, metalness: 0.02 })
    );
    const medianShrubGeom = this.trackGeo(new THREE.IcosahedronGeometry(0.62, 1));
    const medianShrubMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.0, flatShading: false })
    );

    addSpatialInstancedChunks(medianPoles, 400, medianPoleGeom, medianPoleMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(medianPoles, 400, medianLedGeom, medianLedMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });

    addSpatialInstancedChunks(medianLandscaping, 350, medianBedGeom, medianBedMat, (ml, inst, i) => {
      this.dummy.position.set(ml.x, ml.y + 0.06, ml.z);
      this.dummy.rotation.set(0, ml.yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      inst.setMatrixAt(i, this.dummy.matrix);
    });
    addSpatialInstancedChunks(
      medianLandscaping,
      350,
      medianShrubGeom,
      medianShrubMat,
      (ml, inst, i) => {
        this.dummy.position.set(ml.x, ml.y + 0.14 + ml.sy * 0.34, ml.z);
        this.dummy.rotation.set(0, ml.yaw, 0);
        this.dummy.scale.set(ml.sx, ml.sy, ml.sz);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(ml.hex);
        inst.setColorAt(i, this.tempColor);
      },
      { hasColor: true }
    );

    // 9a-ter. Copacabana Beachfront Quiosques & Colorful Umbrellas (Right beach edge outside 5.20m calçadão: >= +halfRoadW + 8.6 m)
    const copaKiosks: Array<{ s: number; x: number; y: number; z: number; yaw: number }> = [];
    for (let s = 125; s <= 2360; s += 172) {
      if (isNearTunnel(s, 30)) continue;
      const f = sampleAt(s);
      const latR = f.halfRoadW + 8.6 + hash01(s * 0.47) * 1.4;
      copaKiosks.push({
        s,
        x: f.posX + f.rightX * latR,
        y: f.posY - 0.16,
        z: f.posZ + f.rightZ * latR,
        yaw: headingYawFromFrame(f),
      });
    }
    if (!isNearTunnel(7335, 30)) {
      const fEndK = sampleAt(7335);
      copaKiosks.push({
        s: 7335,
        x: fEndK.posX + fEndK.rightX * (fEndK.halfRoadW + 8.7),
        y: fEndK.posY - 0.16,
        z: fEndK.posZ + fEndK.rightZ * (fEndK.halfRoadW + 8.7),
        yaw: headingYawFromFrame(fEndK),
      });
    }

    const deckGeom = this.trackGeo(new THREE.BoxGeometry(4.4, 0.24, 7.6));
    const pergolaGeom = this.trackGeo(new THREE.BoxGeometry(4.6, 0.22, 7.8));
    const counterGeom = this.trackGeo(new THREE.BoxGeometry(1.5, 1.15, 4.4));
    const warmStripGeom = this.trackGeo(new THREE.BoxGeometry(1.58, 0.32, 4.1));
    const kPostGeom = this.trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 2.55, 6));
    const tableGeom = this.trackGeo(new THREE.CylinderGeometry(0.55, 0.55, 0.08, 8));
    const poleUmGeom = this.trackGeo(new THREE.CylinderGeometry(0.04, 0.05, 2.15, 6));
    const umbrellaGeom = this.trackGeo(new THREE.ConeGeometry(1.38, 0.48, 8));

    const deckMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xb08968, roughness: 0.88, metalness: 0.02 })
    );
    const pergolaMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65, metalness: 0.08 })
    );
    const counterMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.72, metalness: 0.12 })
    );
    const umbrellaMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.65,
        metalness: 0.04,
        side: THREE.DoubleSide,
      })
    );

    const umbrellaPalette = [0xef4444, 0x0ea5e9, 0xfacc15, 0x10b981, 0xf97316];
    const copaKioskPosts: Array<{ s: number; x: number; y: number; z: number; yaw: number }> = [];
    const copaKioskTables: Array<{
      s: number;
      x: number;
      y: number;
      z: number;
      yaw: number;
      poleY: number;
      topY: number;
      hex: number;
    }> = [];
    for (let i = 0; i < copaKiosks.length; i++) {
      const k = copaKiosks[i];
      const cosY = Math.cos(k.yaw);
      const sinY = Math.sin(k.yaw);
      for (const px of [-1.9, 1.9]) {
        for (const pz of [-3.4, 3.4]) {
          copaKioskPosts.push({
            s: k.s,
            x: k.x + px * cosY + pz * sinY,
            y: k.y + 1.4,
            z: k.z - px * sinY + pz * cosY,
            yaw: k.yaw,
          });
        }
      }
      for (let t = 0; t < 3; t++) {
        const tz = (t - 1) * 2.55;
        const tx = t === 1 ? 3.55 : 2.9;
        copaKioskTables.push({
          s: k.s,
          x: k.x + tx * cosY + tz * sinY,
          y: k.y + 0.74,
          z: k.z - tx * sinY + tz * cosY,
          yaw: k.yaw,
          poleY: k.y + 1.15,
          topY: k.y + 2.28,
          hex: umbrellaPalette[(i + t) % umbrellaPalette.length],
        });
      }
    }

    const fillKioskPart =
      (dy: number) =>
      (k: { x: number; y: number; z: number; yaw: number }, inst: THREE.InstancedMesh, i: number) => {
        this.dummy.position.set(k.x, k.y + dy, k.z);
        this.dummy.rotation.set(0, k.yaw, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      };
    addSpatialInstancedChunks(copaKiosks, 420, deckGeom, deckMat, fillKioskPart(0.12), {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(copaKiosks, 420, pergolaGeom, pergolaMat, fillKioskPart(2.72), {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(copaKiosks, 420, counterGeom, counterMat, fillKioskPart(0.78), {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(copaKiosks, 420, warmStripGeom, this.kioskWarmMat, fillKioskPart(1.02), {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(copaKioskPosts, 420, kPostGeom, pergolaMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(copaKioskTables, 420, tableGeom, pergolaMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(
      copaKioskTables,
      420,
      poleUmGeom,
      counterMat,
      (kt, inst, i) => {
        this.dummy.position.set(kt.x, kt.poleY, kt.z);
        this.dummy.rotation.set(0, kt.yaw, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      },
      { registerCanopyChunk: true }
    );
    addSpatialInstancedChunks(
      copaKioskTables,
      420,
      umbrellaGeom,
      umbrellaMat,
      (kt, inst, i) => {
        this.dummy.position.set(kt.x, kt.topY, kt.z);
        this.dummy.rotation.set(0, kt.yaw, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(kt.hex);
        inst.setColorAt(i, this.tempColor);
      },
      { hasColor: true, registerCanopyChunk: true }
    );

    // 9b. Authentic 2-Layer Copacabana Skyline (LEFT side of Sector 1, varied colors, balconies, awnings & rooftop penthouses)
    //     3D XZ footprint exclusion against BOTH tunnels ([startS - 15 m, endS + 15 m], clearance >= tunnelOuterHalfW + 6.0 m)
    const tunnelExclusionSamples: Array<{ x: number; z: number; minClearSq: number }> = [];
    for (let ti = 0; ti < RIO_TUNNEL_RANGES.length; ti++) {
      const tr = RIO_TUNNEL_RANGES[ti];
      for (let ts = tr.startS - 15; ts <= tr.endS + 15; ts += 3.0) {
        const tf = sampleAt(ts);
        const tunnelOuterHalfW = tf.wallHalfW + 2.2;
        const minClear = tunnelOuterHalfW + 6.0;
        tunnelExclusionSamples.push({
          x: tf.posX,
          z: tf.posZ,
          minClearSq: minClear * minClear,
        });
      }
    }
    const isBuildingFootprintClearOfTunnels = (
      wx: number,
      wz: number,
      yaw: number,
      w: number,
      d: number
    ): boolean => {
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const hw = w * 0.5 + 1.0;
      const hd = d * 0.5 + 1.0;
      const offsets: readonly (readonly [number, number])[] = [
        [0, 0],
        [-hw, -hd],
        [hw, -hd],
        [-hw, hd],
        [hw, hd],
        [-hw, 0],
        [hw, 0],
        [0, -hd],
        [0, hd],
      ];
      for (let oi = 0; oi < offsets.length; oi++) {
        const lx = offsets[oi][0];
        const lz = offsets[oi][1];
        const px = wx + lx * cosY + lz * sinY;
        const pz = wz - lx * sinY + lz * cosY;
        for (let ti = 0; ti < tunnelExclusionSamples.length; ti++) {
          const ts = tunnelExclusionSamples[ti];
          const dx = px - ts.x;
          const dz = pz - ts.z;
          if (dx * dx + dz * dz < ts.minClearSq) return false;
        }
      }
      return true;
    };

    const bldgGeom = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    // Dedicated Copacabana building BoxGeometry with roof (+Y/-Y) UVs mapped to top matte concrete band (zero roof windows!)
    const copaBldgGeom = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const copaUvAttr = copaBldgGeom.attributes.uv as THREE.BufferAttribute;
    for (let vi = 0; vi < copaUvAttr.count; vi++) {
      const origV = copaUvAttr.getY(vi);
      if (vi >= 8 && vi <= 15) {
        copaUvAttr.setY(vi, 0.982 + origV * 0.014);
      } else {
        copaUvAttr.setY(vi, origV * 0.972);
      }
    }
    copaUvAttr.needsUpdate = true;

    const copaTileTex = createCopacabanaFacadeTexture(1);
    const copaGlassTex = createCopacabanaFacadeTexture(2);
    const copaDecoTex = createCopacabanaFacadeTexture(3);
    this.textures.push(
      copaTileTex.map,
      copaTileTex.emissiveMap,
      copaGlassTex.map,
      copaGlassTex.emissiveMap,
      copaDecoTex.map,
      copaDecoTex.emissiveMap
    );
    const crossStreetTex = this.trackTex(createCrossStreetAsphaltTexture());
    configureRoadSurfaceTex(crossStreetTex, true);

    // 4 distinct architectural typologies — nocturnal warm window emissiveMaps (#ffd89b, 0.85..0.95), ZERO PointLights
    const copaFacadeMats: readonly THREE.MeshStandardMaterial[] = [
      this.zonaSulBldgMat,
      this.trackMat(
        new THREE.MeshStandardMaterial({
          map: copaTileTex.map,
          emissiveMap: copaTileTex.emissiveMap,
          emissive: 0xffd89b,
          emissiveIntensity: 0.95,
          color: 0xffffff,
          roughness: 0.86,
          metalness: 0.0,
        })
      ),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          map: copaGlassTex.map,
          emissiveMap: copaGlassTex.emissiveMap,
          emissive: 0xffd89b,
          emissiveIntensity: 0.85,
          color: 0xffffff,
          roughness: 0.28,
          metalness: 0.15,
        })
      ),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          map: copaDecoTex.map,
          emissiveMap: copaDecoTex.emissiveMap,
          emissive: 0xffd89b,
          emissiveIntensity: 0.92,
          color: 0xffffff,
          roughness: 0.90,
          metalness: 0.0,
        })
      ),
    ];
    const copaCrownMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xb7b3aa, roughness: 0.88, metalness: 0.0 })
    );
    const copaMarqueeMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xbdb9b0, roughness: 0.88, metalness: 0.0 })
    );
    const copaSoffitMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x222933, roughness: 0.90, metalness: 0.0 })
    );
    const crossStreetMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: crossStreetTex,
        color: 0xffffff,
        roughness: 0.90,
        metalness: 0.0,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const crossCurbMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xb6b2aa, roughness: 0.86, metalness: 0.0 })
    );

    const crossStreetGeom = this.trackGeo(new THREE.PlaneGeometry(1.0, 1.0));
    crossStreetGeom.rotateX(-Math.PI / 2);

    type CopaBuildingItem = {
      s: number;
      x: number;
      y: number;
      z: number;
      yaw: number;
      depthX: number;
      hGeom: number;
      facadeLenZ: number;
      colorHex: number;
    };
    type CopaBoxPropItem = {
      s: number;
      x: number;
      y: number;
      z: number;
      yaw: number;
      sx: number;
      sy: number;
      sz: number;
    };
    type CopaStreetItem = {
      s: number;
      x: number;
      y: number;
      z: number;
      yaw: number;
      depthLen: number;
      width: number;
    };

    const copaBldgsByType: [CopaBuildingItem[], CopaBuildingItem[], CopaBuildingItem[], CopaBuildingItem[]] = [
      [],
      [],
      [],
      [],
    ];
    const copaCrownItems: CopaBoxPropItem[] = [];
    const copaMarqueeItems: CopaBoxPropItem[] = [];
    const copaSoffitItems: CopaBoxPropItem[] = [];
    const copaCrossStreets: CopaStreetItem[] = [];
    const copaCrossSidewalks: CopaBoxPropItem[] = [];
    const copaCrossCurbs: CopaBoxPropItem[] = [];

    // Subtle per-type architectural tint variations (zero neon, realistic Copacabana masonry/plaster/glass tones)
    const typeTints: readonly (readonly number[])[] = [
      [0xf8f6f1, 0xeeeae2, 0xe6e3dc], // Type 0: Modernista concrete
      [0xfaf6ee, 0xf2eadc, 0xe8dfd0], // Type 1: Pastilha cream/beige
      [0xf4f8fa, 0xe8f0f4, 0xdce6ec], // Type 2: Glass/aluminum tower
      [0xf8f1e8, 0xeee2d3, 0xe5d6c3], // Type 3: Art Déco ochre/terracotta
    ];

    // Exact deterministic block-width -> glued 1st-row building widths (all 15..21 m, summing strictly to blockLen, gap = 0.0 m)
    const blockSubdivisions: Record<number, readonly number[]> = {
      30: [15, 15],
      40: [20, 20],
      45.5: [15.5, 15, 15],
      68: [17, 18, 16, 17],
      72: [18, 19, 17, 18],
      74: [18, 20, 17, 19],
      76: [19, 18, 20, 19],
      77: [20, 18, 20, 19],
      78: [19, 21, 18, 20],
      80: [16, 17, 15, 16, 16],
      82: [16, 18, 15, 17, 16],
      84: [17, 16, 18, 16, 17],
    };

    // Non-repeating 12-step typology & height cycles (zero identical consecutive neighbors)
    const typeCycle: readonly (0 | 1 | 2 | 3)[] = [0, 1, 2, 3, 1, 0, 3, 2, 0, 2, 1, 3];
    const heightCycle: readonly number[] = [32, 42, 26, 38, 45, 29, 41, 25, 36, 46, 28, 39];
    const microSetbackCycle: readonly number[] = [0.0, 0.72, 0.28, 1.12, 0.46];

    // Uses unified blocksPlan (27 blocks) & copaCrossStreetSpecs (28 cross-streets) defined above
    // Preserves Copacabana Palace [468..632 m] and stays strictly clear of Tunnel 1 [2440..2740 m] & Tunnel 2 [6930..7210 m]

    const pushRooftopVolumes = (
      s: number,
      wx: number,
      topY: number,
      wz: number,
      yaw: number,
      depthX: number,
      facadeLenZ: number,
      seed: number
    ): void => {
      // Recessed penthouse (45..65% footprint -> 0.68..0.79 linear scale, height 2.8..5.0 m)
      const scaleFrac = 0.68 + hash01(seed * 1.17) * 0.11;
      const phH = 2.8 + hash01(seed * 1.73) * 2.2;
      const phW = depthX * scaleFrac;
      const phD = facadeLenZ * scaleFrac;
      copaCrownItems.push({
        s,
        x: wx,
        y: topY + phH * 0.5 - 0.12,
        z: wz,
        yaw,
        sx: phW,
        sy: phH,
        sz: phD,
      });
      // Compact upper machine room / water-tank box atop the penthouse
      const wtH = 2.0 + hash01(seed * 2.41) * 1.0;
      const wtW = depthX * (0.34 + hash01(seed * 2.09) * 0.08);
      const wtD = facadeLenZ * (0.32 + hash01(seed * 2.83) * 0.08);
      const shiftRight = (hash01(seed * 3.11) - 0.5) * (phW - wtW) * 0.4;
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);
      copaCrownItems.push({
        s,
        x: wx + rightX * shiftRight,
        y: topY + phH + wtH * 0.5 - 0.18,
        z: wz + rightZ * shiftRight,
        yaw,
        sx: wtW,
        sy: wtH,
        sz: wtD,
      });
    };

    // Grounding & clearance evaluator for Copacabana buildings (center + 4 rotated footprint corners)
    // Guarantees yBase <= yTerreno - 2.0 m (zero floating) and discards any 2nd/3rd-row footprint that
    // invades the track corridor, exits continentalTerrain bounds, hits ocean, or climbs steep mountain cliffs.
    const copaTerrainBounds = continentalTerrain.stats.bounds;
    const sampleCopaTerrainFoundation = (
      wx: number,
      wz: number,
      yaw: number,
      depthX: number,
      facadeLenZ: number,
      refY: number,
      enforceInlandGuards: boolean
    ): { yBase: number; groundRefY: number } | null => {
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const hx = depthX * 0.5;
      const hz = facadeLenZ * 0.5;
      const corners: readonly (readonly [number, number])[] = [
        [0, 0],
        [-hx, -hz],
        [hx, -hz],
        [-hx, hz],
        [hx, hz],
      ];
      let minTy = Infinity;
      let maxTy = -Infinity;
      const bMargin = 24.0;
      for (let ci = 0; ci < corners.length; ci++) {
        const lx = corners[ci][0];
        const lz = corners[ci][1];
        const px = wx + lx * cosY + lz * sinY;
        const pz = wz - lx * sinY + lz * cosY;
        if (enforceInlandGuards) {
          if (
            px < copaTerrainBounds.minX + bMargin ||
            px > copaTerrainBounds.maxX - bMargin ||
            pz < copaTerrainBounds.minZ + bMargin ||
            pz > copaTerrainBounds.maxZ - bMargin
          ) {
            return null;
          }
          // Strictly on continental/inland side (-R) and well clear of every segment of the 7,500 m track
          if (continentalTerrain.sampleSignedTrackDist(px, pz) > -28.0) {
            return null;
          }
        }
        const ty = continentalTerrain.sampleHeight(px, pz);
        if (ty < minTy) minTy = ty;
        if (ty > maxTy) maxTy = ty;
      }
      if (enforceInlandGuards) {
        if (minTy < OCEAN_Y + 0.25) return null;
        if (maxTy > refY + 13.5) return null;
        if (maxTy - minTy > 9.0) return null;
      }
      const yBase = Math.min(refY, minTy) - 2.2; // strictly <= yTerreno - 2.0 m across all 4 corners
      const groundRefY = enforceInlandGuards ? Math.max(refY, (minTy + maxTy) * 0.5) : refY;
      return { yBase, groundRefY };
    };

    // 1st-row glued buildings (124 buildings across 31 blocks) + continuous concrete marquees & shaded soffits
    let row1Idx = 0;
    for (let bi = 0; bi < blocksPlan.length; bi++) {
      const blk = blocksPlan[bi];
      const subWidths = blockSubdivisions[blk.len] ?? [18, 19, 18, 19];
      let bStartS = blk.startS;

      for (let si = 0; si < subWidths.length; si++) {
        const bLen = subWidths[si];
        const sMid = bStartS + bLen * 0.5;
        bStartS += bLen;

        const f = sampleAt(sMid);
        const yaw = headingYawFromFrame(f);
        const typ = typeCycle[row1Idx % typeCycle.length];
        const baseH = heightCycle[row1Idx % heightCycle.length];
        const hVis = Math.max(24.0, Math.min(46.0, baseH + (hash01(sMid * 0.91 + row1Idx) - 0.5) * 1.6));
        const depthX = 16.0 + hash01(sMid * 0.67 + row1Idx) * 4.0; // 16..20 m depth
        const microSetback = microSetbackCycle[(row1Idx + bi) % microSetbackCycle.length];
        const latBlockFront = -(f.halfRoadW + 9.40);
        const latFront = latBlockFront - microSetback; // -(halfRoadW + 9.40..10.52 m)
        const latCenter = latFront - depthX * 0.5;
        const wx = f.posX + f.rightX * latCenter;
        const wz = f.posZ + f.rightZ * latCenter;
        // +0.38 m longitudinal curve seal (zero z-fighting because adjacent neighbors differ in microSetback & height)
        const facadeLenZ = bLen + 0.38;

        if (isBuildingFootprintClearOfTunnels(wx, wz, yaw, depthX, facadeLenZ)) {
          const found = sampleCopaTerrainFoundation(wx, wz, yaw, depthX, facadeLenZ, f.posY, false);
          const yBase = found ? found.yBase : f.posY - 2.2;
          const topY = f.posY + hVis;
          const hGeom = topY - yBase;
          const tints = typeTints[typ];
          const colorHex = tints[Math.floor(hash01(sMid * 1.37 + row1Idx) * tints.length) % tints.length];
          const centerY = yBase + hGeom * 0.5;
          copaBldgsByType[typ].push({
            s: sMid,
            x: wx,
            y: centerY,
            z: wz,
            yaw,
            depthX,
            hGeom,
            facadeLenZ,
            colorHex,
          });

          // Continuous ground-floor concrete marquee slab (y = +3.80 m, thickness 0.45 m, projecting +1.60 m over -R sidewalk)
          const mqOuterLat = latBlockFront + 1.60; // -(halfRoadW + 7.80 m), well clear of sidewalk trees & roadway
          const mqInnerLat = latFront - 0.40; // anchored 0.40 m into building facade
          const mqDepth = mqOuterLat - mqInnerLat;
          const mqCenterLat = (mqOuterLat + mqInnerLat) * 0.5;
          copaMarqueeItems.push({
            s: sMid,
            x: f.posX + f.rightX * mqCenterLat,
            y: f.posY + 3.80,
            z: f.posZ + f.rightZ * mqCenterLat,
            yaw,
            sx: mqDepth,
            sy: 0.45,
            sz: bLen + 0.34,
          });

          // Dark-neutral recessed under-marquee shadow lintel/soffit (zero colorful awning strips)
          const sfCenterLat = latFront + 0.28;
          copaSoffitItems.push({
            s: sMid,
            x: f.posX + f.rightX * sfCenterLat,
            y: f.posY + 3.34,
            z: f.posZ + f.rightZ * sfCenterLat,
            yaw,
            sx: 0.65,
            sy: 0.48,
            sz: bLen - 0.15,
          });

          // Rooftop penthouse + water tank on ~65% of 1st-row buildings
          if ((row1Idx * 13) % 20 < 13) {
            pushRooftopVolumes(sMid, wx, topY, wz, yaw, depthX, bLen, sMid + row1Idx * 19);
          }
        }
        row1Idx++;
      }
    }

    // Deep Copacabana cross-streets (28 streets, 10.8..11.8 m wide, real depth 50 m / 68 m into L = -R)
    // Asphalt at y = yAsfalto - 0.015 (normal 0,+1,0), continuous flanking sidewalks at yCalcada = f.posY + 0.095,
    // granite curbs & recessed lateral side-street facades closing both sides up to the backdrop facade
    for (let si = 0; si < copaCrossStreetSpecs.length; si++) {
      const st = copaCrossStreetSpecs[si];
      const f = sampleAt(st.midS);
      const yaw = headingYawFromFrame(f);
      const tLen = Math.hypot(f.tangentX, f.tangentZ) || 1;
      const htx = f.tangentX / tLen;
      const htz = f.tangentZ / tLen;

      // Cross-street asphalt tucked 0.18 m beneath main avenue edge, extending full depth + 2 m into L = -R
      const mouthStartLat = -(f.halfRoadW - 0.18);
      const mouthEndLat = -(f.halfRoadW + 2.60 + st.depth + 2.0);
      const depthLen = mouthStartLat - mouthEndLat;
      const latCenter = (mouthStartLat + mouthEndLat) * 0.5;
      copaCrossStreets.push({
        s: st.midS,
        x: f.posX + f.rightX * latCenter,
        y: f.posY - 0.015,
        z: f.posZ + f.rightZ * latCenter,
        yaw,
        depthLen,
        width: st.width,
      });

      // Continuous flanking sidewalks (2.20 m wide, top strictly at yCalcada = f.posY + 0.095) + granite curbs
      const swStartLat = -(f.halfRoadW + 6.38); // abuts avenue -R Portuguese-wave sidewalk edge-to-edge (zero overlap)
      const swEndLat = -(f.halfRoadW + 2.60 + st.depth + 2.0);
      const swLen = swStartLat - swEndLat;
      const swMidLat = (swStartLat + swEndLat) * 0.5;
      const swWidth = 2.20;

      const curbStartLat = -(f.halfRoadW + 2.60);
      const curbEndLat = -(f.halfRoadW + 2.60 + st.depth + 1.0);
      const curbLen = curbStartLat - curbEndLat;
      const curbMidLat = (curbStartLat + curbEndLat) * 0.5;

      for (const sideSign of [-1, 1] as const) {
        const swShift = sideSign * (st.width * 0.5 + swWidth * 0.5);
        copaCrossSidewalks.push({
          s: st.midS,
          x: f.posX + f.rightX * swMidLat + htx * swShift,
          y: f.posY + 0.095 - 0.12,
          z: f.posZ + f.rightZ * swMidLat + htz * swShift,
          yaw,
          sx: swLen,
          sy: 0.24,
          sz: swWidth,
        });

        const curbShift = sideSign * (st.width * 0.5 + 0.14);
        copaCrossCurbs.push({
          s: st.midS,
          x: f.posX + f.rightX * curbMidLat + htx * curbShift,
          y: f.posY + 0.095 - 0.09,
          z: f.posZ + f.rightZ * curbMidLat + htz * curbShift,
          yaw,
          sx: curbLen,
          sy: 0.20,
          sz: 0.28,
        });

        // Recessed lateral side-street facades beyond 1st-row building backs (latOff 29.8 m .. 2.60 + depth + 1.2 m)
        // Skip the Copacabana Palace flank on the 2 Palace-bordering streets so zero geometry touches Palace grounds
        if (Math.abs(st.midS - 461.75) < 1.0 && sideSign > 0) continue;
        if (Math.abs(st.midS - 638.25) < 1.0 && sideSign < 0) continue;

        const segCount = st.closure === 'deep' ? 3 : 2;
        const latOffStart = 29.8;
        const latOffEnd = 2.60 + st.depth + 1.2;
        const segSpan = (latOffEnd - latOffStart) / segCount;
        const latBldgW = 10.6;
        const bldgShift = sideSign * (st.width * 0.5 + swWidth + 0.15 + latBldgW * 0.5);

        for (let k = 0; k < segCount; k++) {
          const segMidOff = latOffStart + (k + 0.5) * segSpan;
          const bLat = -(f.halfRoadW + segMidOff);
          const wx = f.posX + f.rightX * bLat + htx * bldgShift;
          const wz = f.posZ + f.rightZ * bLat + htz * bldgShift;
          const segDepthX = segSpan + 0.35; // slight overlap avoids thin curve slits
          if (!isBuildingFootprintClearOfTunnels(wx, wz, yaw, segDepthX, latBldgW)) continue;

          const found = sampleCopaTerrainFoundation(wx, wz, yaw, segDepthX, latBldgW, f.posY, false);
          const seed = st.midS * 0.71 + si * 13 + (sideSign > 0 ? 7 : 3) + k * 19;
          const typ = ((si + k + (sideSign > 0 ? 1 : 0)) % 4) as 0 | 1 | 2 | 3;
          const hVis = 22.0 + hash01(seed * 1.19) * 18.0; // 22..40 m realistic side-street mid/high-rise
          const yBase = found ? found.yBase : f.posY - 2.2;
          const topY = f.posY + hVis;
          const hGeom = topY - yBase;
          const tints = typeTints[typ];
          const colorHex = tints[Math.floor(hash01(seed * 1.67) * tints.length) % tints.length];
          copaBldgsByType[typ].push({
            s: st.midS,
            x: wx,
            y: yBase + hGeom * 0.5,
            z: wz,
            yaw,
            depthX: segDepthX,
            hGeom,
            facadeLenZ: latBldgW,
            colorHex,
          });
          if ((si + k) % 2 === 0) {
            pushRooftopVolumes(st.midS, wx, topY, wz, yaw, segDepthX, latBldgW, seed + 53);
          }
        }
      }
    }

    // ------------------------------------------------------------------------
    // 9b-2. CORTE CIRÚRGICO 2 — 2ª E 3ª FILEIRAS NOTURNAS DE COPACABANA
    //       Reutiliza 100% copaBldgGeom + copaFacadeMats[0..3] via copaBldgsByType (+0 draw calls)
    //       Referência lateral: 1ª fileira em latBlockFront = -(f.halfRoadW + 9.40) ao longo de L = -R
    //       - 2ª fileira (miolo urbano imediato): recuo +32.0..+46.0 m atrás da 1ª fileira
    //         -> frente em -(halfRoadW + 41.4..55.4 m), alturas 22..46 m (pontos mais altos que a orla),
    //            larguras 14..26 m, profundidades 12..19.5 m, micro-recuos ±1.5 m
    //       - 3ª fileira (fundo profundo até a base do morro): recuo +64.0..+82.0 m atrás da 1ª fileira
    //         -> frente em -(halfRoadW + 73.4..91.4 m), alturas 22..46 m, larguras 14..26 m,
    //            profundidades 12..20 m, micro-recuos ±1.5 m, descarte automático em pista/morro/bordas
    // ------------------------------------------------------------------------
    const ROW1_FRONT_OFF_M = 9.40;
    const row2HeightCycle: readonly number[] = [36, 45, 29, 42, 46, 33, 44, 27, 40, 45, 31, 43];
    const row3HeightCycle: readonly number[] = [30, 43, 25, 39, 46, 27, 41, 34, 44, 23, 37, 42];
    const deepCopaStreetMidS: number[] = [];
    for (let si = 0; si < copaCrossStreetSpecs.length; si++) {
      if (copaCrossStreetSpecs[si].closure === 'deep') {
        deepCopaStreetMidS.push(copaCrossStreetSpecs[si].midS);
      }
    }
    const isNearDeepCopaStreet = (s: number, padM: number): boolean => {
      for (let i = 0; i < deepCopaStreetMidS.length; i++) {
        if (Math.abs(s - deepCopaStreetMidS[i]) <= padM) return true;
      }
      return false;
    };

    const pushInlandCopaBuilding = (
      sMid: number,
      recessBehindRow1: number,
      facadeLenZ: number,
      depthX: number,
      hVis: number,
      typ: 0 | 1 | 2 | 3,
      seed: number,
      addCrown: boolean
    ): boolean => {
      const f = sampleAt(sMid);
      const yaw = headingYawFromFrame(f);
      const frontOffFromRoad = ROW1_FRONT_OFF_M + recessBehindRow1;
      const latCenter = -(f.halfRoadW + frontOffFromRoad + depthX * 0.5);
      const wx = f.posX + f.rightX * latCenter;
      const wz = f.posZ + f.rightZ * latCenter;

      if (!isBuildingFootprintClearOfTunnels(wx, wz, yaw, depthX, facadeLenZ)) return false;
      const found = sampleCopaTerrainFoundation(wx, wz, yaw, depthX, facadeLenZ, f.posY, true);
      if (!found) return false;

      const topY = found.groundRefY + hVis;
      const hGeom = topY - found.yBase;
      const tints = typeTints[typ];
      const colorHex = tints[Math.floor(hash01(seed * 1.61) * tints.length) % tints.length];
      copaBldgsByType[typ].push({
        s: sMid,
        x: wx,
        y: found.yBase + hGeom * 0.5,
        z: wz,
        yaw,
        depthX,
        hGeom,
        facadeLenZ,
        colorHex,
      });
      if (addCrown) {
        pushRooftopVolumes(sMid, wx, topY, wz, yaw, depthX, facadeLenZ, seed + 101);
      }
      return true;
    };

    // (A) 2nd-row airtight cross-street closures (28 streets: 27 standard at +45.4..+46.0 m, 1 deep at +64.0 m)
    let row2Serial = 0;
    for (let si = 0; si < copaCrossStreetSpecs.length; si++) {
      const st = copaCrossStreetSpecs[si];
      const isDeep = st.closure === 'deep';
      const seed = st.midS * 0.53 + si * 17 + 11;
      // 16.4..18.0 m width seals the 10.8..11.8 m cross-street + flanking 2.2 m sidewalks (<= 16.2 m) with <= 3.2 m overhang
      const facadeW = isDeep ? 20.0 + hash01(seed * 1.13) * 4.0 : 16.4 + hash01(seed * 1.13) * 1.6;
      // Standard streets end at 54.6 m -> recess +45.4..+46.0 m puts front at 54.8..55.4 m (strictly inside +32..+46 m)
      // Deep street ends at 72.6 m -> recess +64.0 m puts front at 73.4 m (aligns seamlessly with 3rd row)
      const recess = isDeep ? 64.0 : 45.4 + hash01(seed * 1.37) * 0.6;
      const depthX = isDeep ? 14.0 + hash01(seed * 0.79) * 4.0 : 12.0 + hash01(seed * 0.79) * 3.8;
      const hVis = Math.max(
        24.0,
        Math.min(46.0, row2HeightCycle[row2Serial % row2HeightCycle.length] + (hash01(seed * 1.91) - 0.5) * 3.0)
      );
      const typ = typeCycle[(row2Serial + 2) % typeCycle.length];
      pushInlandCopaBuilding(st.midS, recess, facadeW, depthX, hVis, typ, seed, row2Serial % 2 === 0);
      row2Serial++;
    }

    // (B) 2nd-row multi-building urban core behind all 31 Copacabana blocks (+32.0..+46.0 m behind 1st row)
    for (let bi = 0; bi < blocksPlan.length; bi++) {
      const blk = blocksPlan[bi];
      const hasStartStreet = findCrossStreetAt(blk.startS - 5.5, 4.0, 'copa') !== null;
      const hasEndStreet = findCrossStreetAt(blk.startS + blk.len + 5.5, 4.0, 'copa') !== null;
      const startPad = isNearDeepCopaStreet(blk.startS, 8.0) ? 13.5 : hasStartStreet ? 4.2 : 1.0;
      const endPad = isNearDeepCopaStreet(blk.startS + blk.len, 8.0) ? 13.5 : hasEndStreet ? 4.2 : 1.0;
      const spanStart = blk.startS + startPad;
      const spanEnd = blk.startS + blk.len - endPad;

      let cursorS = spanStart;
      let lotIdx = 0;
      while (cursorS <= spanEnd - 14.0) {
        const seed = blk.startS * 0.43 + bi * 29 + lotIdx * 13 + 7;
        const remain = spanEnd - cursorS;
        const rawW = 14.0 + hash01(seed * 0.83) * 12.0; // 14..26 m
        const isLastLot = remain < 30.5;
        const bWidth = isLastLot
          ? Math.max(14.0, Math.min(26.0, remain))
          : Math.max(14.0, Math.min(rawW, remain - 16.5));
        const sMid = cursorS + bWidth * 0.5;
        const lotGap = 1.4 + hash01(seed * 1.29) * 1.6;
        cursorS = isLastLot ? spanEnd + 1.0 : cursorS + bWidth + lotGap;
        lotIdx++;

        // Behind flanking side-street facades (ending at 53.8 m), seat cleanly at +44.6..+46.0 m;
        // inside the open block core, stagger across +32.0..+44.0 m with ±1.5 m micro-setbacks
        const nearSideFacade = findCrossStreetAt(sMid, 12.8, 'copa') !== null;
        const microShift = (hash01(seed * 2.11) - 0.5) * 3.0; // ±1.5 m
        const recess = nearSideFacade
          ? Math.max(44.6, Math.min(46.0, 45.3 + microShift * 0.45))
          : Math.max(32.0, Math.min(44.0, 33.5 + hash01(seed * 0.97) * 9.0 + microShift));

        // Keep 2nd-row rear <= 71.4 m so there is ALWAYS a clean >= 2 m corridor before 3rd row (73.4+ m)
        const maxSafeDepth = Math.max(12.0, Math.min(20.0, 71.4 - (ROW1_FRONT_OFF_M + recess)));
        const depthX = 12.0 + hash01(seed * 0.61) * (maxSafeDepth - 12.0);
        const hVis = Math.max(
          22.0,
          Math.min(46.0, row2HeightCycle[row2Serial % row2HeightCycle.length] + (hash01(seed * 1.73) - 0.5) * 3.0)
        );
        const typ = typeCycle[(row2Serial + bi + 1) % typeCycle.length];
        pushInlandCopaBuilding(sMid, recess, bWidth, depthX, hVis, typ, seed, (row2Serial * 7) % 10 < 4);
        row2Serial++;
      }
    }

    // (C) 2nd-row urban skyline behind Copacabana Palace (s = 512..588 m, Palace rear wall at 41.6 m -> >12 m gap)
    const palaceBackLots: readonly { sMid: number; width: number }[] = [
      { sMid: 524.0, width: 21.0 },
      { sMid: 550.0, width: 24.0 },
      { sMid: 576.0, width: 21.0 },
    ];
    for (let pi = 0; pi < palaceBackLots.length; pi++) {
      const lot = palaceBackLots[pi];
      const seed = 5500 + pi * 37;
      const recess = 44.6 + hash01(seed * 0.71) * 1.4; // +44.6..+46.0 m -> front at 54.0..55.4 m
      const depthX = 12.5 + hash01(seed * 1.19) * 3.5; // rear <= 71.4 m
      const hVis = 32.0 + hash01(seed * 1.43) * 14.0; // 32..46 m
      const typ = typeCycle[(row2Serial + pi) % typeCycle.length];
      pushInlandCopaBuilding(lot.sMid, recess, lot.width, depthX, hVis, typ, seed, true);
      row2Serial++;
    }

    // (D) 3rd-row deep nocturnal backdrop up to the foothill (+64.0..+82.0 m behind 1st-row line)
    //     Automatic discard whenever footprint approaches any track segment, steep mountain slope, or terrain border
    const copaRow3Spans: readonly (readonly [number, number])[] = [
      [4.0, 2378.0],
      [7256.0, 7496.0],
    ];
    let row3Serial = 0;
    for (let spIdx = 0; spIdx < copaRow3Spans.length; spIdx++) {
      const spanStart = copaRow3Spans[spIdx][0];
      const spanEnd = copaRow3Spans[spIdx][1];
      let cursorS = spanStart;
      while (cursorS <= spanEnd - 14.0) {
        const seed = cursorS * 0.37 + spIdx * 97 + row3Serial * 19 + 313;
        const remain = spanEnd - cursorS;
        const rawW = 14.0 + hash01(seed * 0.77) * 12.0; // 14..26 m
        const isLastLot = remain < 32.0;
        const bWidth = isLastLot
          ? Math.max(14.0, Math.min(26.0, remain))
          : Math.max(14.0, Math.min(rawW, remain - 18.0));
        const sMid = cursorS + bWidth * 0.5;
        const lotGap = 2.6 + hash01(seed * 1.41) * 3.4; // 2.6..6.0 m urban depth alleys
        cursorS = isLastLot ? spanEnd + 1.0 : cursorS + bWidth + lotGap;

        // Avoid overlapping the single deep cross-street backdrop seated at +64.0 m
        if (isNearDeepCopaStreet(sMid, 16.0)) {
          row3Serial++;
          continue;
        }

        const microShift = (hash01(seed * 2.27) - 0.5) * 3.0; // ±1.5 m
        const recess = Math.max(64.0, Math.min(82.0, 65.5 + hash01(seed * 0.91) * 15.0 + microShift));
        const depthX = 12.0 + hash01(seed * 0.59) * 8.0; // 12..20 m
        const hVis = Math.max(
          22.0,
          Math.min(46.0, row3HeightCycle[row3Serial % row3HeightCycle.length] + (hash01(seed * 1.83) - 0.5) * 3.0)
        );
        const typ = typeCycle[(row3Serial * 5 + 3) % typeCycle.length];
        pushInlandCopaBuilding(sMid, recess, bWidth, depthX, hVis, typ, seed, false);
        row3Serial++;
      }
    }

    // Partition ALL Copacabana buildings, rooftop crowns, marquees, soffits, cross-streets, sidewalks & curbs into <= 420 m spatial chunks
    for (let typ = 0; typ < 4; typ++) {
      addSpatialInstancedChunks(
        copaBldgsByType[typ],
        420,
        copaBldgGeom,
        copaFacadeMats[typ],
        (b, inst, i) => {
          this.dummy.position.set(b.x, b.y, b.z);
          this.dummy.rotation.set(0, b.yaw, 0);
          this.dummy.scale.set(b.depthX, b.hGeom, b.facadeLenZ);
          this.dummy.updateMatrix();
          inst.setMatrixAt(i, this.dummy.matrix);
          this.tempColor.setHex(b.colorHex);
          inst.setColorAt(i, this.tempColor);
        },
        { hasColor: true }
      );
    }

    const fillCopaBoxProp = (p: CopaBoxPropItem, inst: THREE.InstancedMesh, i: number): void => {
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(0, p.yaw, 0);
      this.dummy.scale.set(p.sx, p.sy, p.sz);
      this.dummy.updateMatrix();
      inst.setMatrixAt(i, this.dummy.matrix);
    };
    addSpatialInstancedChunks(copaCrownItems, 420, bldgGeom, copaCrownMat, fillCopaBoxProp);
    addSpatialInstancedChunks(copaMarqueeItems, 420, bldgGeom, copaMarqueeMat, fillCopaBoxProp, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(copaSoffitItems, 420, bldgGeom, copaSoffitMat, fillCopaBoxProp, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(
      copaCrossStreets,
      420,
      crossStreetGeom,
      crossStreetMat,
      (st, inst, i) => {
        this.dummy.position.set(st.x, st.y, st.z);
        this.dummy.rotation.set(0, st.yaw, 0);
        this.dummy.scale.set(st.depthLen, 1, st.width);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      },
      { renderOrder: 1, registerCanopyChunk: true }
    );
    addSpatialInstancedChunks(copaCrossSidewalks, 420, bldgGeom, copaApronMat, fillCopaBoxProp, {
      renderOrder: 2,
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(copaCrossCurbs, 420, bldgGeom, crossCurbMat, fillCopaBoxProp, {
      renderOrder: 2,
      registerCanopyChunk: true,
    });

    // Shared sculpted low-poly parked car materials & geometries (reused across Copacabana Palace, Copacabana, Barra & Vista Chinesa)
    const parkedCarMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.35 })
    );
    const parkedGlassMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.14, metalness: 0.68 })
    );
    const parkedWheelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.88, metalness: 0.08 })
    );
    const parkedRimMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.32, metalness: 0.72 })
    );
    const parkedHeadlightMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfef9c3,
        emissive: 0xfef08a,
        emissiveIntensity: 0.45,
        roughness: 0.25,
        metalness: 0.15,
      })
    );
    const parkedTaillightMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x991b1b,
        emissive: 0xdc2626,
        emissiveIntensity: 0.38,
        roughness: 0.32,
        metalness: 0.15,
      })
    );
    const parkedSedanGeom = this.trackGeo(createLowPolySedanGeometry());
    const parkedSedanGlassGeom = this.trackGeo(createLowPolySedanGlassGeometry());
    const parkedSedanWheelsGeom = this.trackGeo(createParkedCarWheelsGeometry(0.82, 1.32, 0.32));
    const parkedSedanRimsGeom = this.trackGeo(createParkedCarRimsGeometry(0.82, 1.32, 0.32));
    const parkedSedanHeadGeom = this.trackGeo(createParkedCarHeadlightsGeometry(2.13, 0.62, 0.56));
    const parkedSedanTailGeom = this.trackGeo(createParkedCarTaillightsGeometry(2.13, 0.62, 0.66));
    const parkedSuvGeom = this.trackGeo(createLowPolySuvGeometry());
    const parkedSuvGlassGeom = this.trackGeo(createLowPolySuvGlassGeometry());
    const parkedSuvWheelsGeom = this.trackGeo(createParkedCarWheelsGeometry(0.84, 1.34, 0.34));
    const parkedSuvRimsGeom = this.trackGeo(createParkedCarRimsGeometry(0.84, 1.34, 0.34));
    const parkedSuvHeadGeom = this.trackGeo(createParkedCarHeadlightsGeometry(2.13, 0.64, 0.66));
    const parkedSuvTailGeom = this.trackGeo(createParkedCarTaillightsGeometry(2.13, 0.64, 0.78));

    // 9b-bis. Copacabana Palace Grand Neoclassical Hotel at s = 550 m (480..620 m opening)
    // Iconic white-cream (#ebe6dc, roughness 0.78, metalness 0.0) 76m W x 22m D neoclassical palace
    // Setback |lat| = 38.70 m (nearest facade wall at -27.70 m, marquee at -21.50 m, strictly >= halfRoadW + 6.80 m = 14.90 m)
    // Base embedded 0.15 m below sidewalkY (+0.095 m -> group y = posY - 0.055 m)
    const copaPalaceGroup = new THREE.Group();
    const fCP = sampleAt(550);
    const cpYaw = headingYawFromFrame(fCP);
    const cpSetbackLat = -(fCP.halfRoadW + 30.6);
    const cpPosX = fCP.posX + fCP.rightX * cpSetbackLat;
    const cpPosY = fCP.posY - 0.055;
    const cpPosZ = fCP.posZ + fCP.rightZ * cpSetbackLat;
    copaPalaceGroup.position.set(cpPosX, cpPosY, cpPosZ);
    copaPalaceGroup.rotation.y = cpYaw + Math.PI * 0.5;

    const cpTex = createCopacabanaPalaceTexture();
    this.trackTex(cpTex.map);
    this.trackTex(cpTex.emissiveMap);
    const cpFacadeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: cpTex.map,
        emissiveMap: cpTex.emissiveMap,
        emissive: 0xffd89b,
        emissiveIntensity: 0.95,
        color: 0xffffff,
        roughness: 0.78,
        metalness: 0.0,
      })
    );
    const cpCreamTrimMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xebe6dc, roughness: 0.78, metalness: 0.0 })
    );
    const cpStoneTrimMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xd8d0c2, roughness: 0.80, metalness: 0.0 })
    );
    const cpNavyAwningMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.82, metalness: 0.0 })
    );
    const cpCarpetMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x8b1e24, roughness: 0.88, metalness: 0.0 })
    );

    // Symmetrical 76 m neoclassical volume (32 m central block x 22 m D + two 22 m side wings x 19.6 m D)
    const cpCenter = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(32.0, 24.4, 22.0)), cpFacadeMat);
    cpCenter.position.set(0, 12.2, 0);
    const cpWingL = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(22.0, 21.0, 19.6)), cpFacadeMat);
    cpWingL.position.set(-27.0, 10.5, -1.2);
    const cpWingR = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(22.0, 21.0, 19.6)), cpFacadeMat);
    cpWingR.position.set(27.0, 10.5, -1.2);

    // Raised classical central attic + triangular neoclassical pediments (center & both symmetric wings)
    const cpAttic = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(19.0, 3.6, 15.0)), cpCreamTrimMat);
    cpAttic.position.set(0, 26.2, -0.6);
    const cpAtticCornice = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(19.8, 0.7, 15.8)), cpStoneTrimMat);
    cpAtticCornice.position.set(0, 28.15, -0.6);

    const makePedimentGeom = (width: number, height: number, depth: number): THREE.BufferGeometry => {
      const sh = new THREE.Shape();
      sh.moveTo(-width * 0.5, 0);
      sh.lineTo(width * 0.5, 0);
      sh.lineTo(0, height);
      sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 1 });
      g.translate(0, 0, -depth * 0.5);
      return this.trackGeo(g);
    };
    const cpPedimentC = new THREE.Mesh(makePedimentGeom(16.0, 3.1, 2.2), cpCreamTrimMat);
    cpPedimentC.position.set(0, 28.4, 6.2);
    const cpWingPedGeom = makePedimentGeom(11.6, 2.1, 1.8);
    const cpPedimentL = new THREE.Mesh(cpWingPedGeom, cpCreamTrimMat);
    cpPedimentL.position.set(-27.0, 22.1, 7.8);
    const cpPedimentR = new THREE.Mesh(cpWingPedGeom, cpCreamTrimMat);
    cpPedimentR.position.set(27.0, 22.1, 7.8);

    // Protruding horizontal classical cornices & rooftop balustrades
    for (const cy of [6.4, 12.6, 18.8, 24.5]) {
      const corniceC = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(32.8, cy > 24 ? 1.15 : 0.42, 22.8)),
        cy > 24 ? cpCreamTrimMat : cpStoneTrimMat
      );
      corniceC.position.set(0, cy, 0);
      copaPalaceGroup.add(corniceC);
    }
    const cpBalustradeC = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(32.2, 1.1, 22.2)), cpCreamTrimMat);
    cpBalustradeC.position.set(0, 25.55, 0);
    const cpCorniceWingGeom = this.trackGeo(new THREE.BoxGeometry(22.6, 1.0, 20.2));
    const cpCorniceL = new THREE.Mesh(cpCorniceWingGeom, cpCreamTrimMat);
    cpCorniceL.position.set(-27.0, 21.4, -1.2);
    const cpCorniceR = new THREE.Mesh(cpCorniceWingGeom, cpCreamTrimMat);
    cpCorniceR.position.set(27.0, 21.4, -1.2);
    const cpWingBeltGeom = this.trackGeo(new THREE.BoxGeometry(22.4, 0.38, 20.0));
    for (const wy of [6.4, 13.4]) {
      const bL = new THREE.Mesh(cpWingBeltGeom, cpStoneTrimMat);
      bL.position.set(-27.0, wy, -1.2);
      const bR = new THREE.Mesh(cpWingBeltGeom, cpStoneTrimMat);
      bR.position.set(27.0, wy, -1.2);
      copaPalaceGroup.add(bL, bR);
    }

    // Noble central Porte-Cochère marquee with discreet navy-blue (#1e3a5f) & cream (#ebe6dc) awning (ZERO yellow glow!)
    const cpMarquee = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(15.6, 0.95, 6.2)), cpCreamTrimMat);
    cpMarquee.position.set(0, 4.55, 14.1);
    const cpMarqueeTrim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(16.0, 0.34, 6.5)), cpStoneTrimMat);
    cpMarqueeTrim.position.set(0, 5.15, 14.1);

    // Striped navy-blue & cream valance awning along the marquee front edge
    const cpValanceNavy = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(15.2, 0.62, 0.24)), cpNavyAwningMat);
    cpValanceNavy.position.set(0, 4.18, 17.24);
    const cpValanceStripeGeom = this.trackGeo(new THREE.BoxGeometry(1.15, 0.64, 0.28));
    for (let sIdx = -3; sIdx <= 3; sIdx++) {
      const stripe = new THREE.Mesh(cpValanceStripeGeom, cpCreamTrimMat);
      stripe.position.set(sIdx * 2.15, 4.18, 17.25);
      copaPalaceGroup.add(stripe);
    }

    // Discreet angled navy-blue awnings over flanking wing arcades
    const cpWingAwningGeom = this.trackGeo(new THREE.BoxGeometry(16.8, 0.22, 1.85));
    const cpWingAwnL = new THREE.Mesh(cpWingAwningGeom, cpNavyAwningMat);
    cpWingAwnL.position.set(-27.0, 4.05, 9.5);
    cpWingAwnL.rotation.x = 0.28;
    const cpWingAwnR = new THREE.Mesh(cpWingAwningGeom, cpNavyAwningMat);
    cpWingAwnR.position.set(27.0, 4.05, 9.5);
    cpWingAwnR.rotation.x = 0.28;

    // Red carpet runner leading from main entrance doors to the forecourt driveway
    const cpCarpet = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.6, 0.05, 8.2)), cpCarpetMat);
    cpCarpet.position.set(0, 0.16, 14.8);

    // 4 classical cream support columns beneath porte-cochère
    const cpColGeom = this.trackGeo(new THREE.CylinderGeometry(0.34, 0.42, 4.2, 8));
    for (const [colX, colZ] of [[-6.4, 16.8], [6.4, 16.8], [-6.4, 11.4], [6.4, 11.4]]) {
      const col = new THREE.Mesh(cpColGeom, cpCreamTrimMat);
      col.position.set(colX, 2.1, colZ);
      copaPalaceGroup.add(col);
    }

    // 3 Flagpoles with flags atop the marquee
    const cpPoleGeom = this.trackGeo(new THREE.CylinderGeometry(0.05, 0.07, 5.4, 6));
    const cpFlagGeom = this.trackGeo(new THREE.BoxGeometry(1.35, 0.85, 0.04));
    const flagColors = [0x15803d, 0x0284c7, 0x1e3a5f]; // Brazil, Rio, Hotel
    for (let fIdx = 0; fIdx < 3; fIdx++) {
      const pX = (fIdx - 1) * 3.6;
      const pole = new THREE.Mesh(cpPoleGeom, cpStoneTrimMat);
      pole.position.set(pX, 7.9, 16.8);
      const flagMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: flagColors[fIdx], roughness: 0.72, metalness: 0.0 })
      );
      const flag = new THREE.Mesh(cpFlagGeom, flagMat);
      flag.position.set(pX + 0.72, 9.75, 16.8);
      copaPalaceGroup.add(pole, flag);
    }

    // 3 Sculpted Executive Black Sedans strictly parallel to Av. Atlântica in porte-cochère (|dot| = 1.000)
    const blackSedanMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.34, metalness: 0.48 })
    );
    for (let cIdx = 0; cIdx < 3; cIdx++) {
      const car = new THREE.Mesh(parkedSedanGeom, blackSedanMat);
      car.add(
        new THREE.Mesh(parkedSedanGlassGeom, parkedGlassMat),
        new THREE.Mesh(parkedSedanWheelsGeom, parkedWheelMat),
        new THREE.Mesh(parkedSedanRimsGeom, parkedRimMat),
        new THREE.Mesh(parkedSedanHeadGeom, parkedHeadlightMat),
        new THREE.Mesh(parkedSedanTailGeom, parkedTaillightMat)
      );
      car.position.set((cIdx - 1) * 7.8, 0.16, 19.6);
      car.rotation.y = Math.PI * 0.5;
      copaPalaceGroup.add(car);
    }

    copaPalaceGroup.add(
      cpCenter,
      cpWingL,
      cpWingR,
      cpAttic,
      cpAtticCornice,
      cpPedimentC,
      cpPedimentL,
      cpPedimentR,
      cpBalustradeC,
      cpCorniceL,
      cpCorniceR,
      cpMarquee,
      cpMarqueeTrim,
      cpValanceNavy,
      cpWingAwnL,
      cpWingAwnR,
      cpCarpet
    );
    copaPalaceGroup.traverse((obj) => {
      obj.castShadow = false;
      obj.receiveShadow = false;
    });
    this.group.add(copaPalaceGroup);

    // Pre-compute street & mountain lamp post placements (used both by 9e rendering & parked-car >= 4.5m clearance)
    // In Copacabana (Sector 1), poles sit cleanly at lat = -(halfRoadW + 2.75 m) on the parking-bay / sidewalk border
    const lampPlacements: Array<{ s: number; px: number; py: number; pz: number; gx: number; gy: number; gz: number }> = [];
    for (let s = 48; s < RIO_SPLINE_LENGTH_METERS - 24; s += 46) {
      if (isNearTunnel(s, 22)) continue;
      // Suppress lamp posts across Copacabana Palace facade (468..632m) so none crosses the entrance marquee
      if (s >= 468 && s <= 632) continue;
      // Keep Barra Grass Chicane completely open and free of poles
      if (s >= 6120 && s <= 6680) continue;
      const f = sampleAt(s);
      const isTijuca = f.sectorId === 2;
      const onBridge = isOnBridge(s, 6);
      const side =
        onBridge || f.openRightCliff || f.miranteFactor > 0.1 || !isTijuca
          ? -1
          : Math.floor(s / 46) % 2 === 0
            ? -1
            : 1;
      const lat =
        f.sectorId === 1
          ? -(f.halfRoadW + 2.75)
          : side * (f.wallHalfW + (onBridge ? 0.32 : 0.55));
      // Keep cross-street mouths in Copacabana & Barra 100% clear of -R lamp posts
      if (side < 0 && (f.sectorId === 1 || f.sectorId === 3) && isInCrossStreetMouth(s, 2.0)) continue;
      const inward = -side * (f.sectorId === 1 ? 1.85 : 1.05);
      const px = f.posX + f.rightX * lat;
      const pz = f.posZ + f.rightZ * lat;
      lampPlacements.push({
        s,
        px,
        py: f.posY - 0.1,
        pz,
        gx: px + f.rightX * inward,
        gy: f.posY + 7.1,
        gz: pz + f.rightZ * inward,
      });
    }

    const isClearOfPolesAndAlmonds = (wx: number, wz: number, minDistM = 4.5): boolean => {
      const minD2 = minDistM * minDistM;
      for (let i = 0; i < lampPlacements.length; i++) {
        const dx = wx - lampPlacements[i].px;
        const dz = wz - lampPlacements[i].pz;
        if (dx * dx + dz * dz < minD2) return false;
      }
      for (let i = 0; i < almondPlacements.length; i++) {
        const dx = wx - almondPlacements[i].x;
        const dz = wz - almondPlacements[i].z;
        if (dx * dx + dz * dz < minD2) return false;
      }
      return true;
    };

    const tangentYawXZ = (f: RioSplineFrame): number => {
      const len = Math.hypot(f.tangentX, f.tangentZ) || 1;
      return Math.atan2(f.tangentX / len, f.tangentZ / len);
    };

    // 9b-ter. Parallel-Lane Sculpted Parked Cars in Copacabana & Barra
    //         Standardized L=4.30m on +Z, W=1.80m on X, H=1.42m on Y, tire bottom y=0.00; |dot(carForwardXZ, T_xz)| = 1.000
    const parkedSedanList: Array<{ s: number; x: number; y: number; z: number; yaw: number; colorHex: number }> = [];
    const parkedSuvList: Array<{ s: number; x: number; y: number; z: number; yaw: number; colorHex: number }> = [];
    const carColorPalette = [0xf8fafc, 0xcbd5e1, 0x475569, 0x0f172a, 0x1e3a8a, 0x881337];

    // Sector 1: Parked cars centered strictly inside -R gray parallel-parking bay: lat = -(halfRoadW + 1.30 m), spacing >= 7.6 m
    for (let sBay = 85; sBay <= 2350; sBay += 86) {
      if (isNearTunnel(sBay, 30) || (sBay >= 468 && sBay <= 632)) continue;
      const numCars = 2 + Math.floor(hash01(sBay * 0.41) * 3); // 2..4 cars in cluster
      for (let ci = 0; ci < numCars; ci++) {
        const sCar = sBay + ci * 7.6;
        if (sCar > 2358 || (sCar >= 468 && sCar <= 632)) break;
        if (isInCrossStreetMouth(sCar, 2.8, 'copa')) continue;
        const fC = sampleAt(sCar);
        const latC = -(fC.halfRoadW + 1.30);
        const wx = fC.posX + fC.rightX * latC;
        const wz = fC.posZ + fC.rightZ * latC;
        if (!isClearOfPolesAndAlmonds(wx, wz, 4.5)) continue;
        const isSuv = hash01(sCar * 0.83) > 0.55;
        const colorHex = carColorPalette[Math.floor(hash01(sCar * 1.79) * carColorPalette.length) % carColorPalette.length];
        const entry = {
          s: sCar,
          x: wx,
          y: fC.posY + 0.038,
          z: wz,
          yaw: tangentYawXZ(fC),
          colorHex,
        };
        if (isSuv) parkedSuvList.push(entry);
        else parkedSedanList.push(entry);
      }
    }
    // Keep left Copacabana sidewalk immediately after Tunnel 2 exit (7210..7350 m) completely clear of parked cars
    for (let sBay = 7355; sBay <= 7448; sBay += 68) {
      if (isNearTunnel(sBay, 28)) continue;
      const numCars = 2 + Math.floor(hash01(sBay * 0.53) * 2);
      for (let ci = 0; ci < numCars; ci++) {
        const sCar = sBay + ci * 7.6;
        if (sCar > 7454) break;
        if (isInCrossStreetMouth(sCar, 2.8, 'copa')) continue;
        const fC = sampleAt(sCar);
        const latC = -(fC.halfRoadW + 1.30);
        const wx = fC.posX + fC.rightX * latC;
        const wz = fC.posZ + fC.rightZ * latC;
        if (!isClearOfPolesAndAlmonds(wx, wz, 4.5)) continue;
        const isSuv = hash01(sCar * 0.91) > 0.6;
        const colorHex = carColorPalette[Math.floor(hash01(sCar * 2.11) * carColorPalette.length) % carColorPalette.length];
        const entry = {
          s: sCar,
          x: wx,
          y: fC.posY + 0.038,
          z: wz,
          yaw: tangentYawXZ(fC),
          colorHex,
        };
        if (isSuv) parkedSuvList.push(entry);
        else parkedSedanList.push(entry);
      }
    }

    // Sector 3: Parked cars outside Barra condos along -R paved demarcated parking bay (lat = -(halfRoadW + 4.8 m), spacing = 7.8 m)
    const barraBayStalls: Array<{
      paveX: number;
      paveZ: number;
      markX: number;
      markZ: number;
      y: number;
      yaw: number;
    }> = [];
    for (let sBay = 5570; sBay <= 6850; sBay += 96) {
      if (isNearTunnel(sBay, 30) || isOnBridge(sBay, 25) || (sBay >= 6110 && sBay <= 6685)) continue;
      // 3 contiguous paved parallel stalls per bay (aligned to T, flush with -R sidewalk, clear of Barra access road mouths)
      for (let bi = 0; bi < 3; bi++) {
        const sStall = sBay + bi * 7.8;
        if (sStall > 6858 || (sStall >= 6110 && sStall <= 6685)) break;
        if (isInCrossStreetMouth(sStall, 4.5, 'barra')) continue;
        const fS = sampleAt(sStall);
        const latPave = -(fS.halfRoadW + 4.4);
        const latMark = -(fS.halfRoadW + 4.8);
        barraBayStalls.push({
          paveX: fS.posX + fS.rightX * latPave,
          paveZ: fS.posZ + fS.rightZ * latPave,
          markX: fS.posX + fS.rightX * latMark,
          markZ: fS.posZ + fS.rightZ * latMark,
          y: fS.posY,
          yaw: tangentYawXZ(fS),
        });
      }
      const numCars = 2 + Math.floor(hash01(sBay * 0.37) * 2);
      for (let ci = 0; ci < numCars; ci++) {
        const sCar = sBay + ci * 7.8;
        if (sCar > 6858 || (sCar >= 6110 && sCar <= 6685)) break;
        if (isInCrossStreetMouth(sCar, 4.5, 'barra')) continue;
        const fC = sampleAt(sCar);
        const latC = -(fC.halfRoadW + 4.8);
        const wx = fC.posX + fC.rightX * latC;
        const wz = fC.posZ + fC.rightZ * latC;
        if (!isClearOfPolesAndAlmonds(wx, wz, 4.5)) continue;
        const isSuv = hash01(sCar * 1.13) > 0.45;
        const colorHex = carColorPalette[Math.floor(hash01(sCar * 3.41) * carColorPalette.length) % carColorPalette.length];
        const entry = {
          s: sCar,
          x: wx,
          y: fC.posY + 0.072,
          z: wz,
          yaw: tangentYawXZ(fC),
          colorHex,
        };
        if (isSuv) parkedSuvList.push(entry);
        else parkedSedanList.push(entry);
      }
    }

    // Parked cars along inner curbs of the 3 "Ligação Visual Profunda" cross-streets (1 Copacabana + 2 Barra = 16 cars)
    // Oriented strictly along ±L = ∓R, tires grounded on yAsfalto = f.posY - 0.015, zero extra draw calls
    for (let si = 0; si < allCrossStreets.length; si++) {
      const st = allCrossStreets[si];
      if (st.closure !== 'deep') continue;
      const f = sampleAt(st.midS);
      const tLen = Math.hypot(f.tangentX, f.tangentZ) || 1;
      const htx = f.tangentX / tLen;
      const htz = f.tangentZ / tLen;
      const rLen = Math.hypot(f.rightX, f.rightZ) || 1;
      const hrx = f.rightX / rLen;
      const hrz = f.rightZ / rLen;
      const yawInto = Math.atan2(-hrx, -hrz);
      const yawOut = Math.atan2(hrx, hrz);
      const curbBase = st.district === 'copa' ? f.halfRoadW + 2.60 : f.wallHalfW + 0.20;
      const slots: ReadonlyArray<readonly [number, -1 | 1]> =
        st.district === 'copa'
          ? [
              [8.5, -1],
              [14.8, 1],
              [31.5, -1],
              [39.0, 1],
            ]
          : [
              [8.5, -1],
              [15.2, 1],
              [30.5, -1],
              [38.0, 1],
              [46.0, -1],
              [53.5, 1],
            ];
      for (let ci = 0; ci < slots.length; ci++) {
        const [dOff, sideSign] = slots[ci];
        const lat = -(curbBase + dOff);
        const edgeShift = sideSign * (st.width * 0.5 - 1.38);
        const wx = f.posX + hrx * lat + htx * edgeShift;
        const wz = f.posZ + hrz * lat + htz * edgeShift;
        const isSuv = (si + ci) % 3 === 1;
        const colorHex =
          carColorPalette[Math.floor(hash01(st.midS * 0.83 + ci * 7.1) * carColorPalette.length) % carColorPalette.length];
        const entry = {
          s: st.midS,
          x: wx,
          y: f.posY - 0.015,
          z: wz,
          yaw: sideSign < 0 ? yawInto : yawOut,
          colorHex,
        };
        if (isSuv) parkedSuvList.push(entry);
        else parkedSedanList.push(entry);
      }
    }

    // Solid dark-asphalt bay slab (4.80 m wide x 7.86 m long x 0.28 m thick): spans -(halfRoadW+2.00) to -(halfRoadW+6.80), base buried in terrain skirt at posY - 0.208 m, top at posY + 0.072 m
    const barraBayPaveGeom = this.trackGeo(new THREE.BoxGeometry(4.8, 0.28, 7.86));
    const barraBayPaveMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x333a44,
        roughness: 0.9,
        metalness: 0.0,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );
    const barraBayMarkGeom = this.trackGeo(
      combineGeometries([
        // Left & right longitudinal parallel bay edges (along Z = T, 2.60 m x 6.40 m stall centered under cars)
        { geom: new THREE.BoxGeometry(0.11, 0.014, 6.4), x: -1.3, y: 0, z: 0 },
        { geom: new THREE.BoxGeometry(0.11, 0.014, 6.4), x: 1.3, y: 0, z: 0 },
        // Front & rear transverse stall dividers (across X = R)
        { geom: new THREE.BoxGeometry(2.71, 0.014, 0.13), x: 0, y: 0, z: -3.2 },
        { geom: new THREE.BoxGeometry(2.71, 0.014, 0.13), x: 0, y: 0, z: 3.2 },
      ])
    );
    const barraBayMarkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf1f5f9,
        roughness: 0.78,
        metalness: 0.0,
        polygonOffset: true,
        polygonOffsetFactor: -5,
        polygonOffsetUnits: -5,
      })
    );
    const barraBayPaveInst = new THREE.InstancedMesh(
      barraBayPaveGeom,
      barraBayPaveMat,
      Math.max(1, barraBayStalls.length)
    );
    const barraBayMarkInst = new THREE.InstancedMesh(
      barraBayMarkGeom,
      barraBayMarkMat,
      Math.max(1, barraBayStalls.length)
    );
    for (let i = 0; i < barraBayStalls.length; i++) {
      const bs = barraBayStalls[i];
      this.dummy.position.set(bs.paveX, bs.y - 0.068, bs.paveZ);
      this.dummy.rotation.set(0, bs.yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      barraBayPaveInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(bs.markX, bs.y + 0.078, bs.markZ);
      this.dummy.updateMatrix();
      barraBayMarkInst.setMatrixAt(i, this.dummy.matrix);
    }
    barraBayPaveInst.visible = barraBayStalls.length > 0;
    barraBayMarkInst.visible = barraBayStalls.length > 0;
    barraBayPaveInst.frustumCulled = true;
    barraBayMarkInst.frustumCulled = true;
    barraBayPaveInst.instanceMatrix.needsUpdate = true;
    barraBayMarkInst.instanceMatrix.needsUpdate = true;
    barraBayPaveInst.computeBoundingSphere();
    barraBayMarkInst.computeBoundingSphere();
    barraBayPaveInst.castShadow = false;
    barraBayPaveInst.receiveShadow = false;
    barraBayMarkInst.castShadow = false;
    barraBayMarkInst.receiveShadow = false;
    this.group.add(barraBayPaveInst, barraBayMarkInst);

    const fillParkedCarBody = (
      c: { x: number; y: number; z: number; yaw: number; colorHex: number },
      inst: THREE.InstancedMesh,
      i: number
    ) => {
      this.dummy.position.set(c.x, c.y, c.z);
      this.dummy.rotation.set(0, c.yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      inst.setMatrixAt(i, this.dummy.matrix);
      this.tempColor.setHex(c.colorHex);
      inst.setColorAt(i, this.tempColor);
    };
    addSpatialInstancedChunks(parkedSedanList, 400, parkedSedanGeom, parkedCarMat, fillParkedCarBody, {
      hasColor: true,
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(parkedSedanList, 400, parkedSedanGlassGeom, parkedGlassMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(parkedSedanList, 400, parkedSedanWheelsGeom, parkedWheelMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(parkedSedanList, 400, parkedSedanRimsGeom, parkedRimMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(parkedSedanList, 400, parkedSedanHeadGeom, parkedHeadlightMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(parkedSedanList, 400, parkedSedanTailGeom, parkedTaillightMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });

    addSpatialInstancedChunks(parkedSuvList, 400, parkedSuvGeom, parkedCarMat, fillParkedCarBody, {
      hasColor: true,
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(parkedSuvList, 400, parkedSuvGlassGeom, parkedGlassMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(parkedSuvList, 400, parkedSuvWheelsGeom, parkedWheelMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(parkedSuvList, 400, parkedSuvRimsGeom, parkedRimMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(parkedSuvList, 400, parkedSuvHeadGeom, parkedHeadlightMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(parkedSuvList, 400, parkedSuvTailGeom, parkedTaillightMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });

    // 9c. Barra da Tijuca Spaced Modern Condo Complexes & Setback Gardens (Setor 3: 5525..6905 m)
    const barraPlacements: Array<{
      s: number;
      x: number;
      y: number;
      z: number;
      yaw: number;
      w: number;
      h: number;
      d: number;
      colorHex: number;
    }> = [];
    const barraGardens: Array<{ s: number; x: number; y: number; z: number; yaw: number; len: number }> = [];
    const barraWallSegments: Array<{ s: number; x: number; y: number; z: number; yaw: number; len: number }> = [];
    const barraShrubs: Array<{ s: number; x: number; y: number; z: number; scale: number; rotY: number }> = [];
    const barraPalette = [0xeff3f7, 0xdce4ee, 0xd3dde8, 0xe5e3dc, 0xc7d2df, 0xd8dfe6];

    for (let s = 5555; s <= 6875; s += 72) {
      if (isNearTunnel(s, 30) || isOnBridge(s, 28)) continue;
      // Keep Barra Grass Chicane (6120..6680 m) 100% open and clear of walls & gardens
      if (s >= 6120 && s <= 6680) continue;
      const f = sampleAt(s);
      const yaw = headingYawFromFrame(f);
      const towerFlip1 = (Math.floor(s / 72) % 2) * Math.PI;

      // Garden setback strip + low perimeter wall + guardhouse ("guarita")
      const gardenLat = -(f.wallHalfW + 14.5);
      barraGardens.push({
        s,
        x: f.posX + f.rightX * gardenLat,
        y: f.posY - 0.16,
        z: f.posZ + f.rightZ * gardenLat,
        yaw,
        len: 48,
      });
      const wallLat = -(f.wallHalfW + 8.5);
      barraWallSegments.push({
        s,
        x: f.posX + f.rightX * wallLat,
        y: f.posY + 0.55,
        z: f.posZ + f.rightZ * wallLat,
        yaw,
        len: 46,
      });

      // Garden shrubs & coconut palms inside the condo setback
      for (let g = -1; g <= 1; g++) {
        const sg = s + g * 14;
        if (isNearTunnel(sg, 24) || isOnBridge(sg, 20)) continue;
        const fg = sampleAt(sg);
        const sLat = -(fg.wallHalfW + 11.5 + ((g + 1) % 2) * 3.5);
        barraShrubs.push({
          s: sg,
          x: fg.posX + fg.rightX * sLat,
          y: fg.posY + 0.75,
          z: fg.posZ + fg.rightZ * sLat,
          scale: 1.2 + hash01(sg * 0.61) * 0.85,
          rotY: barraShrubs.length * 1.1,
        });
        if (g !== 0) {
          palmPlacements.push({
            s: sg,
            x: fg.posX + fg.rightX * (sLat - 2.2),
            y: fg.posY - 0.1,
            z: fg.posZ + fg.rightZ * (sLat - 2.2),
            rotY: hash01(sg * 2.1) * Math.PI * 2,
            scale: 0.95 + hash01(sg * 0.87) * 0.35,
            groundY: fg.posY - 0.04,
            sectorId: 3,
          });
        }
      }

      // Layer 1 slender modern residential tower (25..42 m setback)
      const t1W = 11 + hash01(s * 0.51) * 4.5;
      const t1D = 12 + hash01(s * 0.77) * 5.0;
      const t1H = 36 + hash01(s * 1.07) * 30;
      const t1Lat = -(f.wallHalfW + 26 + hash01(s * 0.39) * 16 + t1W * 0.5);
      const t1X = f.posX + f.rightX * t1Lat;
      const t1Z = f.posZ + f.rightZ * t1Lat;
      const t1Yaw = yaw + towerFlip1;
      if (isBuildingFootprintClearOfTunnels(t1X, t1Z, t1Yaw, t1W, t1D)) {
        barraPlacements.push({
          s,
          x: t1X,
          y: f.posY + t1H * 0.5 - 0.5,
          z: t1Z,
          yaw: t1Yaw,
          w: t1W,
          h: t1H,
          d: t1D,
          colorHex: barraPalette[Math.floor(hash01(s * 0.93) * barraPalette.length) % barraPalette.length],
        });
      }

      // Layer 2 tall background tower staggered behind (52..76 m setback)
      // When aligned behind one of the 5 Barra access roads, anchor cleanly at d + 4.5 m with wide closing facade (zero void leaks)
      const accessBehind = findCrossStreetAt(s + 32, 6.0, 'barra');
      const sBack = accessBehind ? accessBehind.midS : s + 32;
      const fBack = sampleAt(sBack);
      if (!isNearTunnel(sBack, 26) && !isOnBridge(sBack, 24)) {
        const t2W = 12.5 + hash01(s * 0.67 + 9) * 5.0;
        const t2D = accessBehind ? 28.0 + hash01(s * 0.89 + 3) * 4.0 : 13.5 + hash01(s * 0.89 + 3) * 5.5;
        const t2H = 48 + hash01(s * 1.29 + 7) * 34;
        const baseBackSetback = 52 + hash01(s * 0.41 + 5) * 22;
        const minAccessSetback = accessBehind ? 2.0 + accessBehind.depth + 4.5 : baseBackSetback;
        const t2Setback = Math.max(baseBackSetback, minAccessSetback);
        const t2Lat = -(fBack.wallHalfW + t2Setback + t2W * 0.5);
        const t2X = fBack.posX + fBack.rightX * t2Lat;
        const t2Z = fBack.posZ + fBack.rightZ * t2Lat;
        const t2Yaw = headingYawFromFrame(fBack) + ((Math.floor(s / 72) + 1) % 2) * Math.PI;
        if (isBuildingFootprintClearOfTunnels(t2X, t2Z, t2Yaw, t2W, t2D)) {
          barraPlacements.push({
            s: sBack,
            x: t2X,
            y: fBack.posY + t2H * 0.5 - 0.5,
            z: t2Z,
            yaw: t2Yaw,
            w: t2W,
            h: t2H,
            d: t2D,
            colorHex: barraPalette[Math.floor(hash01(s * 1.49 + 5) * barraPalette.length) % barraPalette.length],
          });
        }
      }
    }

    const barraGroupA = barraPlacements.filter((_, idx) => idx % 2 === 0);
    const barraGroupB = barraPlacements.filter((_, idx) => idx % 2 === 1);
    const fillBarraTower = (
      b: { x: number; y: number; z: number; yaw: number; w: number; h: number; d: number; colorHex: number },
      inst: THREE.InstancedMesh,
      i: number
    ) => {
      this.dummy.position.set(b.x, b.y, b.z);
      this.dummy.rotation.set(0, b.yaw, 0);
      this.dummy.scale.set(b.w, b.h, b.d);
      this.dummy.updateMatrix();
      inst.setMatrixAt(i, this.dummy.matrix);
      this.tempColor.setHex(b.colorHex);
      inst.setColorAt(i, this.tempColor);
    };
    addSpatialInstancedChunks(barraGroupA, 420, bldgGeom, this.barraBldgMat, fillBarraTower, {
      hasColor: true,
    });
    addSpatialInstancedChunks(barraGroupB, 420, bldgGeom, this.barraBldgAltMat, fillBarraTower, {
      hasColor: true,
    });
    addSpatialInstancedChunks(barraPlacements, 420, bldgGeom, copaCrownMat, (b, inst, i) => {
      // Sleek helipad / penthouse crown
      this.dummy.position.set(b.x, b.y + b.h * 0.5 + 1.1, b.z);
      this.dummy.rotation.set(0, b.yaw, 0);
      this.dummy.scale.set(b.w * 0.58, 2.2, b.d * 0.58);
      this.dummy.updateMatrix();
      inst.setMatrixAt(i, this.dummy.matrix);
    });

    // Barra Condo Gardens, Low Walls & Guardhouses
    const lawnMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2f6b36, roughness: 0.92, metalness: 0.02 })
    );
    const wallCondoMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.78, metalness: 0.06 })
    );
    const shrubGeom = this.trackGeo(new THREE.DodecahedronGeometry(1.15, 0));
    const shrubMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.88, flatShading: true })
    );
    addSpatialInstancedChunks(
      barraGardens,
      420,
      bldgGeom,
      lawnMat,
      (g, inst, i) => {
        this.dummy.position.set(g.x, g.y, g.z);
        this.dummy.rotation.set(0, g.yaw, 0);
        this.dummy.scale.set(12.5, 0.25, g.len);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      },
      { registerCanopyChunk: true }
    );
    addSpatialInstancedChunks(
      barraWallSegments,
      420,
      bldgGeom,
      wallCondoMat,
      (w, inst, i) => {
        this.dummy.position.set(w.x, w.y, w.z);
        this.dummy.rotation.set(0, w.yaw, 0);
        this.dummy.scale.set(0.45, 1.35, w.len);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      },
      { registerCanopyChunk: true }
    );
    addSpatialInstancedChunks(
      barraWallSegments,
      420,
      bldgGeom,
      pergolaMat,
      (w, inst, i) => {
        const fwdX = -Math.sin(w.yaw);
        const fwdZ = -Math.cos(w.yaw);
        this.dummy.position.set(w.x - fwdX * 4, w.y + 1.0, w.z - fwdZ * 4);
        this.dummy.rotation.set(0, w.yaw, 0);
        this.dummy.scale.set(3.2, 2.9, 3.8);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      },
      { registerCanopyChunk: true }
    );
    addSpatialInstancedChunks(
      barraShrubs,
      420,
      shrubGeom,
      shrubMat,
      (sh, inst, i) => {
        this.dummy.position.set(sh.x, sh.y, sh.z);
        this.dummy.rotation.set(0, sh.rotY, 0);
        this.dummy.scale.set(sh.scale * 1.2, sh.scale * 0.85, sh.scale * 1.2);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      },
      { registerCanopyChunk: true }
    );

    // 9c-access. Barra da Tijuca Condo-Gap Access Roads (5 roads: 12.5..14.0 m wide + 2.5 m sidewalks, depth 56..70 m)
    //            Strictly centered in the 24.0 m clean gaps between Barra condo gardens (zero clipping with walls/towers)
    const barraAccessAsphalt: CopaStreetItem[] = [];
    const barraAccessSidewalks: CopaBoxPropItem[] = [];
    const barraAccessCurbs: CopaBoxPropItem[] = [];
    const barraAccessLawns: CopaBoxPropItem[] = [];
    const barraAccessWalls: CopaBoxPropItem[] = [];
    const barraAccessShrubs: Array<{ s: number; x: number; y: number; z: number; scale: number; rotY: number }> = [];

    for (let bi = 0; bi < barraCrossStreetSpecs.length; bi++) {
      const st = barraCrossStreetSpecs[bi];
      const f = sampleAt(st.midS);
      const yaw = headingYawFromFrame(f);
      const tLen = Math.hypot(f.tangentX, f.tangentZ) || 1;
      const htx = f.tangentX / tLen;
      const htz = f.tangentZ / tLen;

      // Cross-street asphalt at y = yAsfalto - 0.015 (normal 0,+1,0), extending full depth + 2 m into L = -R
      const mouthStartLat = -(f.halfRoadW - 0.18);
      const mouthEndLat = -(f.wallHalfW + 2.0 + st.depth + 2.0);
      const depthLen = mouthStartLat - mouthEndLat;
      const latCenter = (mouthStartLat + mouthEndLat) * 0.5;
      barraAccessAsphalt.push({
        s: st.midS,
        x: f.posX + f.rightX * latCenter,
        y: f.posY - 0.015,
        z: f.posZ + f.rightZ * latCenter,
        yaw,
        depthLen,
        width: st.width,
      });

      // Flanking 2.50 m sidewalks leveled strictly at yCalcada = f.posY + 0.065 + granite curbs + condo perimeter walls & landscaping verges
      const swStartLat = -(f.wallHalfW + 1.94); // abuts avenue -R Barra sidewalk edge-to-edge
      const swEndLat = -(f.wallHalfW + 2.0 + st.depth + 2.0);
      const swLen = swStartLat - swEndLat;
      const swMidLat = (swStartLat + swEndLat) * 0.5;
      const swWidth = 2.50;

      const curbStartLat = -(f.wallHalfW);
      const curbEndLat = -(f.wallHalfW + 2.0 + st.depth + 1.0);
      const curbLen = curbStartLat - curbEndLat;
      const curbMidLat = (curbStartLat + curbEndLat) * 0.5;

      const flankStartLat = -(f.wallHalfW + 8.5);
      const flankEndLat = -(f.wallHalfW + 2.0 + st.depth + 3.5);
      const flankLen = flankStartLat - flankEndLat;
      const flankMidLat = (flankStartLat + flankEndLat) * 0.5;

      for (const sideSign of [-1, 1] as const) {
        const swShift = sideSign * (st.width * 0.5 + swWidth * 0.5);
        barraAccessSidewalks.push({
          s: st.midS,
          x: f.posX + f.rightX * swMidLat + htx * swShift,
          y: f.posY + 0.065 - 0.12,
          z: f.posZ + f.rightZ * swMidLat + htz * swShift,
          yaw,
          sx: swLen,
          sy: 0.24,
          sz: swWidth,
        });

        const curbShift = sideSign * (st.width * 0.5 + 0.14);
        barraAccessCurbs.push({
          s: st.midS,
          x: f.posX + f.rightX * curbMidLat + htx * curbShift,
          y: f.posY + 0.065 - 0.09,
          z: f.posZ + f.rightZ * curbMidLat + htz * curbShift,
          yaw,
          sx: curbLen,
          sy: 0.20,
          sz: 0.28,
        });

        // Lateral landscaped grass verge & white condo flank wall framing the access road along depth d
        const lawnShift = sideSign * (st.width * 0.5 + swWidth + 1.75);
        barraAccessLawns.push({
          s: st.midS,
          x: f.posX + f.rightX * flankMidLat + htx * lawnShift,
          y: f.posY - 0.14,
          z: f.posZ + f.rightZ * flankMidLat + htz * lawnShift,
          yaw,
          sx: flankLen,
          sy: 0.24,
          sz: 3.4,
        });

        const wallShift = sideSign * (st.width * 0.5 + swWidth + 0.35);
        barraAccessWalls.push({
          s: st.midS,
          x: f.posX + f.rightX * flankMidLat + htx * wallShift,
          y: f.posY + 0.55,
          z: f.posZ + f.rightZ * flankMidLat + htz * wallShift,
          yaw,
          sx: flankLen,
          sy: 1.35,
          sz: 0.45,
        });

        // Spaced lush coastal shrubs along the condo flank wall (5 per side)
        for (let k = 0; k < 5; k++) {
          const shLat = flankStartLat - ((k + 0.5) / 5) * flankLen;
          const shShift = sideSign * (st.width * 0.5 + swWidth + 1.65);
          barraAccessShrubs.push({
            s: st.midS,
            x: f.posX + f.rightX * shLat + htx * shShift,
            y: f.posY + 0.72,
            z: f.posZ + f.rightZ * shLat + htz * shShift,
            scale: 1.15 + hash01(st.midS * 0.73 + k * 9 + sideSign) * 0.75,
            rotY: hash01(st.midS * 1.41 + k * 5) * Math.PI * 2,
          });
        }
      }

      // End-of-street backdrop closure at d + 3.5 m (condo gate wall + dense tropical hedge below Layer 2 backdrop tower)
      const endWallLat = -(f.wallHalfW + 2.0 + st.depth + 3.5);
      barraAccessWalls.push({
        s: st.midS,
        x: f.posX + f.rightX * endWallLat,
        y: f.posY + 0.95,
        z: f.posZ + f.rightZ * endWallLat,
        yaw,
        sx: 0.55,
        sy: 2.20,
        sz: st.width + swWidth * 2 + 5.0,
      });
      for (let h = -2; h <= 2; h++) {
        const hShift = h * (st.width * 0.24);
        barraAccessShrubs.push({
          s: st.midS,
          x: f.posX + f.rightX * (endWallLat + 0.9) + htx * hShift,
          y: f.posY + 1.05,
          z: f.posZ + f.rightZ * (endWallLat + 0.9) + htz * hShift,
          scale: 1.65 + hash01(st.midS * 0.53 + h * 11) * 0.65,
          rotY: hash01(st.midS * 2.13 + h * 7) * Math.PI * 2,
        });
      }
    }

    addSpatialInstancedChunks(
      barraAccessAsphalt,
      420,
      crossStreetGeom,
      crossStreetMat,
      (st, inst, i) => {
        this.dummy.position.set(st.x, st.y, st.z);
        this.dummy.rotation.set(0, st.yaw, 0);
        this.dummy.scale.set(st.depthLen, 1, st.width);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      },
      { renderOrder: 1, registerCanopyChunk: true }
    );
    addSpatialInstancedChunks(barraAccessSidewalks, 420, bldgGeom, barraApronMat, fillCopaBoxProp, {
      renderOrder: 2,
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(barraAccessCurbs, 420, bldgGeom, crossCurbMat, fillCopaBoxProp, {
      renderOrder: 2,
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(barraAccessLawns, 420, bldgGeom, lawnMat, fillCopaBoxProp, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(barraAccessWalls, 420, bldgGeom, wallCondoMat, fillCopaBoxProp, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(
      barraAccessShrubs,
      420,
      shrubGeom,
      shrubMat,
      (sh, inst, i) => {
        this.dummy.position.set(sh.x, sh.y, sh.z);
        this.dummy.rotation.set(0, sh.rotY, 0);
        this.dummy.scale.set(sh.scale * 1.25, sh.scale * 0.95, sh.scale * 1.25);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      },
      { registerCanopyChunk: true }
    );

    // 9c-closures. Functional Urban Cross-Street Closures across ALL 33 Cross-Streets (28 Copacabana + 5 Barra)
    //              - Obras (17 mouth @ 3.2..3.4 m + 3 deep inner @ 20.5..22.0 m): zebra cavaletes + reflective cones + OBRAS/DESVIO sign
    //              - Placas Direcionais (13 @ 3.4 m): recessed urban guardrail barrier + green/blue Brazilian directional sign on yCalcada
    //              - Ligação Visual Profunda (3: 1 Copa + 2 Barra): open mouth w/ tall return/access sign + recessed works @ 20.5..22.0 m + parked cars
    //              ALL batched via addSpatialInstancedChunks (400 m chunks, frustumCulled=true, shadows=false, matrixAutoUpdate=false, ZERO lights)
    type ClosurePlacement = { s: number; x: number; y: number; z: number; yaw: number };
    const cavaleteItems: ClosurePlacement[] = [];
    const coneItems: ClosurePlacement[] = [];
    const obrasSignItems: ClosurePlacement[] = [];
    const obrasPostItems: ClosurePlacement[] = [];
    const barrierBeamItems: CopaBoxPropItem[] = [];
    const barrierPostItems: ClosurePlacement[] = [];
    const dirSignCopaItems: ClosurePlacement[] = [];
    const dirSignBarraItems: ClosurePlacement[] = [];
    const dirSignReturnItems: ClosurePlacement[] = [];
    const dirSignBackItems: ClosurePlacement[] = [];
    const dirSignPostItems: Array<{ s: number; x: number; y: number; z: number; yaw: number; height: number }> = [];

    for (let si = 0; si < allCrossStreets.length; si++) {
      const st = allCrossStreets[si];
      const f = sampleAt(st.midS);
      const tLen = Math.hypot(f.tangentX, f.tangentZ) || 1;
      const htx = f.tangentX / tLen;
      const htz = f.tangentZ / tLen;
      const rLen = Math.hypot(f.rightX, f.rightZ) || 1;
      const hrx = f.rightX / rLen;
      const hrz = f.rightZ / rLen;

      // Local +Z = +R (facing avenue), Local +X = +T (avenue travel direction)
      const yawFaceAve = Math.atan2(hrx, hrz);
      const yAsphalt = f.posY - 0.015;
      const ySidewalk = st.district === 'copa' ? f.posY + 0.095 : f.posY + 0.065;
      const curbBase = st.district === 'copa' ? f.halfRoadW + 2.60 : f.wallHalfW + 0.20;
      const swW = st.district === 'copa' ? 2.20 : 2.50;

      const placeObrasRow = (recessM: number): void => {
        const cavCount = st.district === 'barra' ? 5 : 4;
        const coneCount = st.district === 'barra' ? 6 : 5;
        const usableW = st.width - 2.1;
        const rowLat = -(curbBase + recessM);

        // Transverse row of zebra sawhorses (height = 1.05 m, base strictly at yAsphalt)
        for (let ci = 0; ci < cavCount; ci++) {
          const frac = cavCount > 1 ? ci / (cavCount - 1) - 0.5 : 0;
          const shiftT = frac * usableW;
          const staggerR = (ci % 2 === 0 ? 0.0 : -0.22);
          const lat = rowLat + staggerR;
          cavaleteItems.push({
            s: st.midS,
            x: f.posX + hrx * lat + htx * shiftT,
            y: yAsphalt,
            z: f.posZ + hrz * lat + htz * shiftT,
            yaw: yawFaceAve + (ci % 2 === 0 ? 0.04 : -0.04),
          });
        }

        // Flanking reflective traffic cones (height = 0.70 m, base strictly at yAsphalt)
        for (let ki = 0; ki < coneCount; ki++) {
          const frac = coneCount > 1 ? ki / (coneCount - 1) - 0.5 : 0;
          const shiftT = frac * (st.width - 1.3);
          const lat = rowLat + (ki % 2 === 0 ? 0.72 : -0.58);
          coneItems.push({
            s: st.midS,
            x: f.posX + hrx * lat + htx * shiftT,
            y: yAsphalt,
            z: f.posZ + hrz * lat + htz * shiftT,
            yaw: yawFaceAve,
          });
        }

        // Central rectangular "OBRAS / DESVIO" warning sign on twin galvanized posts (base strictly at yAsphalt)
        const signLat = rowLat - 0.68;
        const sx = f.posX + hrx * signLat;
        const sz = f.posZ + hrz * signLat;
        obrasSignItems.push({ s: st.midS, x: sx, y: yAsphalt + 1.56, z: sz, yaw: yawFaceAve });
        for (const pOff of [-0.52, 0.52]) {
          obrasPostItems.push({
            s: st.midS,
            x: sx + htx * pOff,
            y: yAsphalt,
            z: sz + htz * pOff,
            yaw: yawFaceAve,
          });
        }
      };

      const placeDirectionalSign = (
        kind: 'copa_green' | 'barra_blue' | 'return_green',
        recessM: number,
        panelCenterH: number
      ): void => {
        // Anchored strictly on the +T flanking cross-street sidewalk (y = ySidewalk, clear of avenue sidewalk & asphalt)
        const signLat = -(curbBase + recessM);
        const shiftT = st.width * 0.5 + swW * 0.52;
        const sx = f.posX + hrx * signLat + htx * shiftT;
        const sz = f.posZ + hrz * signLat + htz * shiftT;
        // Slight angle toward oncoming avenue traffic for crisp readability while driving & in Free Camera
        const yawSign = yawFaceAve - 0.28;
        const cosS = Math.cos(yawSign);
        const sinS = Math.sin(yawSign);
        const postH = panelCenterH + 0.35;

        for (const pOff of [-0.72, 0.72]) {
          dirSignPostItems.push({
            s: st.midS,
            x: sx + cosS * pOff,
            y: ySidewalk,
            z: sz - sinS * pOff,
            yaw: yawSign,
            height: postH,
          });
        }
        const entry: ClosurePlacement = { s: st.midS, x: sx, y: ySidewalk + panelCenterH, z: sz, yaw: yawSign };
        dirSignBackItems.push(entry);
        if (kind === 'copa_green') dirSignCopaItems.push(entry);
        else if (kind === 'barra_blue') dirSignBarraItems.push(entry);
        else dirSignReturnItems.push(entry);
      };

      if (st.closure === 'obras') {
        placeObrasRow(st.district === 'barra' ? 3.4 : 3.2);
      } else if (st.closure === 'sinalizacao') {
        // Recessed low urban steel guardrail barrier across asphalt (recess = 3.4..3.5 m, strictly inside 2.5..4.0 m)
        const barRecess = st.district === 'barra' ? 3.5 : 3.4;
        const barLat = -(curbBase + barRecess);
        const barLen = st.width - 1.6;
        barrierBeamItems.push({
          s: st.midS,
          x: f.posX + hrx * barLat,
          y: yAsphalt + 0.66,
          z: f.posZ + hrz * barLat,
          yaw: yawFaceAve,
          sx: barLen,
          sy: 0.32,
          sz: 0.14,
        });
        for (let pi = 0; pi < 4; pi++) {
          const frac = pi / 3 - 0.5;
          const shiftT = frac * (barLen - 0.7);
          barrierPostItems.push({
            s: st.midS,
            x: f.posX + hrx * barLat + htx * shiftT,
            y: yAsphalt,
            z: f.posZ + hrz * barLat + htz * shiftT,
            yaw: yawFaceAve,
          });
        }
        placeDirectionalSign(
          st.district === 'barra' ? 'barra_blue' : 'copa_green',
          2.8,
          st.district === 'barra' ? 2.95 : 2.85
        );
      } else {
        // Ligação Visual Profunda: open mouth w/ tall Return/Access sign + recessed Obras/Desvio further back @ 20.5..22.0 m
        placeDirectionalSign('return_green', 2.8, st.district === 'barra' ? 3.25 : 3.20);
        placeObrasRow(st.district === 'barra' ? 22.0 : 20.5);
      }
    }

    const cavFrameGeom = this.trackGeo(createCavaleteFrameGeometry());
    const cavBoardGeom = this.trackGeo(createCavaleteBoardGeometry());
    const coneBodyGeom = this.trackGeo(createTrafficConeBodyGeometry());
    const coneCollarGeom = this.trackGeo(createTrafficConeCollarGeometry());
    const obrasPostGeom = this.trackGeo(new THREE.CylinderGeometry(0.036, 0.044, 1.98, 6));
    obrasPostGeom.translate(0, 0.99, 0);
    const obrasBackGeom = this.trackGeo(new THREE.BoxGeometry(1.58, 0.98, 0.05));
    const obrasFaceGeom = this.trackGeo(new THREE.PlaneGeometry(1.54, 0.94));
    const barrierPostGeom = this.trackGeo(new THREE.BoxGeometry(0.11, 0.88, 0.11));
    barrierPostGeom.translate(0, 0.44, 0);
    const dirPostGeom = this.trackGeo(new THREE.CylinderGeometry(0.052, 0.064, 1.0, 6));
    dirPostGeom.translate(0, 0.5, 0);
    const dirBackGeom = this.trackGeo(new THREE.BoxGeometry(2.34, 1.18, 0.06));
    const dirFaceGeom = this.trackGeo(new THREE.PlaneGeometry(2.30, 1.14));

    const cavZebraTex = this.trackTex(createCavaleteZebraTexture());
    const obrasSignTex = this.trackTex(createObrasSignTexture());
    const dirCopaTex = this.trackTex(createDirectionalSignTexture('copa_green'));
    const dirBarraTex = this.trackTex(createDirectionalSignTexture('barra_blue'));
    const dirReturnTex = this.trackTex(createDirectionalSignTexture('return_green'));

    const closureSteelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.54, metalness: 0.55 })
    );
    const cavBoardMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: cavZebraTex,
        emissiveMap: cavZebraTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.16,
        roughness: 0.52,
        metalness: 0.04,
      })
    );
    const coneBodyMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf97316,
        emissive: 0xea580c,
        emissiveIntensity: 0.12,
        roughness: 0.48,
        metalness: 0.02,
      })
    );
    const coneCollarMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        emissive: 0xe2e8f0,
        emissiveIntensity: 0.24,
        roughness: 0.36,
        metalness: 0.06,
      })
    );
    const obrasSignMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: obrasSignTex,
        emissiveMap: obrasSignTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.16,
        roughness: 0.48,
        metalness: 0.04,
      })
    );
    const barrierBeamMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: cavZebraTex,
        color: 0xe2e8f0,
        emissiveMap: cavZebraTex,
        emissive: 0xf8fafc,
        emissiveIntensity: 0.12,
        roughness: 0.46,
        metalness: 0.28,
      })
    );
    const makeDirSignMat = (tex: THREE.CanvasTexture): THREE.MeshStandardMaterial =>
      this.trackMat(
        new THREE.MeshStandardMaterial({
          map: tex,
          emissiveMap: tex,
          emissive: 0xffffff,
          emissiveIntensity: 0.18,
          roughness: 0.44,
          metalness: 0.06,
        })
      );
    const dirCopaMat = makeDirSignMat(dirCopaTex);
    const dirBarraMat = makeDirSignMat(dirBarraTex);
    const dirReturnMat = makeDirSignMat(dirReturnTex);

    const fillClosureFaceFront = (item: ClosurePlacement, inst: THREE.InstancedMesh, i: number): void => {
      const sinY = Math.sin(item.yaw);
      const cosY = Math.cos(item.yaw);
      this.dummy.position.set(item.x + sinY * 0.036, item.y, item.z + cosY * 0.036);
      this.dummy.rotation.set(0, item.yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      inst.setMatrixAt(i, this.dummy.matrix);
    };

    addSpatialInstancedChunks(cavaleteItems, 400, cavFrameGeom, closureSteelMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(cavaleteItems, 400, cavBoardGeom, cavBoardMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(coneItems, 400, coneBodyGeom, coneBodyMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(coneItems, 400, coneCollarGeom, coneCollarMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(obrasPostItems, 400, obrasPostGeom, closureSteelMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(obrasSignItems, 400, obrasBackGeom, closureSteelMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(obrasSignItems, 400, obrasFaceGeom, obrasSignMat, fillClosureFaceFront, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(barrierBeamItems, 400, bldgGeom, barrierBeamMat, fillCopaBoxProp, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(barrierPostItems, 400, barrierPostGeom, closureSteelMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(
      dirSignPostItems,
      400,
      dirPostGeom,
      closureSteelMat,
      (p, inst, i) => {
        this.dummy.position.set(p.x, p.y, p.z);
        this.dummy.rotation.set(0, p.yaw, 0);
        this.dummy.scale.set(1, p.height, 1);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      },
      { registerCanopyChunk: true }
    );
    addSpatialInstancedChunks(dirSignBackItems, 400, dirBackGeom, closureSteelMat, fillUnitYaw, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(dirSignCopaItems, 400, dirFaceGeom, dirCopaMat, fillClosureFaceFront, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(dirSignBarraItems, 400, dirFaceGeom, dirBarraMat, fillClosureFaceFront, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(dirSignReturnItems, 400, dirFaceGeom, dirReturnMat, fillClosureFaceFront, {
      registerCanopyChunk: true,
    });

    // 9c-bis. Vibrant Barra Beachfront: 7 Rustic Thatch Kiosks (with sunset glow), 5 Lifeguard Towers,
    //         66 Colorful Umbrellas & 6 Beach Volleyball/Futevôlei Nets (RIO_GRASS_CHICANE_RANGE 6120..6680 m 100% clear)
    const barraRusticKiosks: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    const barraLifeguards: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    const barraUmbrellas: Array<{ x: number; y: number; z: number; hex: number }> = [];
    const barraNets: Array<{ x: number; y: number; z: number; yaw: number }> = [];

    for (const s of [5575, 5710, 5845, 5980, 6085, 6725, 6845]) {
      const f = sampleAt(s);
      const latR = f.wallHalfW + 8.6 + hash01(s * 0.37) * 1.8;
      barraRusticKiosks.push({
        x: f.posX + f.rightX * latR,
        y: f.posY - 0.24,
        z: f.posZ + f.rightZ * latR,
        yaw: headingYawFromFrame(f),
      });
    }
    const getBarraSandY = (f: RioSplineFrame, dLat: number): number => {
      const y0 = f.posY - 0.10;
      const y1 = f.posY * 0.60 - 0.24;
      if (dLat <= 15.5) {
        const t = clamp01((dLat - 4.15) / (15.5 - 4.15));
        return y0 + (y1 - y0) * t;
      }
      if (dLat <= 29.5) {
        const t = clamp01((dLat - 15.5) / (29.5 - 15.5));
        return y1 + (-0.18 - y1) * t;
      }
      const t = clamp01((dLat - 29.5) / (37.5 - 29.5));
      return -0.18 + (OCEAN_Y - 0.50 - -0.18) * t;
    };

    for (const s of [5665, 5790, 5935, 6055, 6785]) {
      const f = sampleAt(s);
      const dLat = 17.5 + hash01(s * 0.51) * 2.2;
      const latR = f.halfRoadW + dLat;
      barraLifeguards.push({
        x: f.posX + f.rightX * latR,
        y: getBarraSandY(f, dLat) - 0.15,
        z: f.posZ + f.rightZ * latR,
        yaw: headingYawFromFrame(f),
      });
    }
    for (const s of [5700, 5810, 5920, 6025, 6750, 6815]) {
      const f = sampleAt(s);
      const dLat = 18.8 + hash01(s * 0.63) * 2.4;
      const latR = f.halfRoadW + dLat;
      barraNets.push({
        x: f.posX + f.rightX * latR,
        y: getBarraSandY(f, dLat) - 0.10,
        z: f.posZ + f.rightZ * latR,
        yaw: headingYawFromFrame(f) + Math.PI * 0.5,
      });
    }

    // Wide open Barra beach umbrella clusters strictly on open dry golden sand [5760..6065] & [6735..6775]
    // Removed narrow channel/bridge-verge clusters (< 5740 m), fade-edge clusters (> 6790 m), and anything < 6 m from waterline (dLat <= 23.8 m vs waterline at 35.1 m)
    const barraUmbrellaCenters = [
      5760, 5835, 5885, 5965, 6010, 6065,
      6735, 6775,
    ];
    for (let ci = 0; ci < barraUmbrellaCenters.length; ci++) {
      const sc = barraUmbrellaCenters[ci];
      const baseDLat = 19.2 + hash01(sc * 0.43) * 3.2; // wide open dry sand [18.2..23.8 m] (>= 11.3 m inland of waterline, clear of verge trees)
      for (let u = 0; u < 3; u++) {
        const dS = (u - 1) * 3.2 + (hash01(sc + u * 11) - 0.5) * 1.2;
        const dLatOff = (u === 1 ? 1.8 : 0) + (hash01(sc + u * 23) - 0.5) * 1.2;
        const fu = sampleAt(sc + dS);
        const dLatU = Math.min(23.8, Math.max(18.2, baseDLat + dLatOff));
        const latU = fu.halfRoadW + dLatU;
        const ux = fu.posX + fu.rightX * latU;
        const uz = fu.posZ + fu.rightZ * latU;
        let clearOfBeachProps = true;
        for (let k = 0; k < barraRusticKiosks.length && clearOfBeachProps; k++) {
          const dx = ux - barraRusticKiosks[k].x;
          const dz = uz - barraRusticKiosks[k].z;
          if (dx * dx + dz * dz < 6.5 * 6.5) clearOfBeachProps = false;
        }
        for (let k = 0; k < barraLifeguards.length && clearOfBeachProps; k++) {
          const dx = ux - barraLifeguards[k].x;
          const dz = uz - barraLifeguards[k].z;
          if (dx * dx + dz * dz < 6.5 * 6.5) clearOfBeachProps = false;
        }
        for (let k = 0; k < barraNets.length && clearOfBeachProps; k++) {
          const dx = ux - barraNets[k].x;
          const dz = uz - barraNets[k].z;
          if (dx * dx + dz * dz < 6.5 * 6.5) clearOfBeachProps = false;
        }
        if (!clearOfBeachProps) continue;
        const sandY = getBarraSandY(fu, dLatU);
        barraUmbrellas.push({
          x: ux,
          y: sandY - 0.12,
          z: uz,
          hex: umbrellaPalette[(ci * 3 + u) % umbrellaPalette.length],
        });
      }
    }

    const strawMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xc29b59, roughness: 0.92, metalness: 0.02, flatShading: true })
    );
    const thatchRoofGeom = this.trackGeo(new THREE.ConeGeometry(4.0, 2.0, 6));
    const woodCounterGeom = this.trackGeo(new THREE.BoxGeometry(2.6, 1.15, 3.8));
    const bkWarmGeom = this.trackGeo(new THREE.BoxGeometry(2.7, 0.24, 3.4));
    const bkRoofInst = new THREE.InstancedMesh(thatchRoofGeom, strawMat, Math.max(1, barraRusticKiosks.length));
    const bkBodyInst = new THREE.InstancedMesh(woodCounterGeom, deckMat, Math.max(1, barraRusticKiosks.length));
    const bkWarmInst = new THREE.InstancedMesh(bkWarmGeom, this.kioskWarmMat, Math.max(1, barraRusticKiosks.length));
    const bkPostInst = new THREE.InstancedMesh(kPostGeom, deckMat, Math.max(1, barraRusticKiosks.length * 4));
    for (let i = 0; i < barraRusticKiosks.length; i++) {
      const bk = barraRusticKiosks[i];
      const cosY = Math.cos(bk.yaw);
      const sinY = Math.sin(bk.yaw);
      this.dummy.position.set(bk.x, bk.y + 0.6, bk.z);
      this.dummy.rotation.set(0, bk.yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      bkBodyInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(bk.x, bk.y + 2.38, bk.z);
      this.dummy.updateMatrix();
      bkWarmInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(bk.x, bk.y + 3.1, bk.z);
      this.dummy.updateMatrix();
      bkRoofInst.setMatrixAt(i, this.dummy.matrix);

      let pLocal = 0;
      for (const px of [-1.15, 1.15]) {
        for (const pz of [-1.55, 1.55]) {
          this.dummy.position.set(
            bk.x + px * cosY + pz * sinY,
            bk.y + 1.35,
            bk.z - px * sinY + pz * cosY
          );
          this.dummy.updateMatrix();
          bkPostInst.setMatrixAt(i * 4 + pLocal++, this.dummy.matrix);
        }
      }
    }
    bkBodyInst.visible = barraRusticKiosks.length > 0;
    bkRoofInst.visible = barraRusticKiosks.length > 0;
    bkWarmInst.visible = barraRusticKiosks.length > 0;
    bkPostInst.visible = barraRusticKiosks.length > 0;
    bkBodyInst.instanceMatrix.needsUpdate = true;
    bkRoofInst.instanceMatrix.needsUpdate = true;
    bkWarmInst.instanceMatrix.needsUpdate = true;
    bkPostInst.instanceMatrix.needsUpdate = true;

    // Lifeguard posts (white cabin atop wooden stilts + ocean-blue roof)
    const lgBlueMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.55, metalness: 0.1 })
    );
    const lgStiltGeom = this.trackGeo(new THREE.BoxGeometry(2.0, 2.4, 2.0));
    const lgCabinGeom = this.trackGeo(new THREE.BoxGeometry(2.4, 2.0, 2.4));
    const lgRoofGeom = this.trackGeo(new THREE.ConeGeometry(2.15, 0.95, 4));
    lgRoofGeom.rotateY(Math.PI / 4);
    const lgStiltInst = new THREE.InstancedMesh(lgStiltGeom, deckMat, Math.max(1, barraLifeguards.length));
    const lgCabinInst = new THREE.InstancedMesh(lgCabinGeom, pergolaMat, Math.max(1, barraLifeguards.length));
    const lgRoofInst = new THREE.InstancedMesh(lgRoofGeom, lgBlueMat, Math.max(1, barraLifeguards.length));
    for (let i = 0; i < barraLifeguards.length; i++) {
      const lg = barraLifeguards[i];
      this.dummy.position.set(lg.x, lg.y + 1.1, lg.z);
      this.dummy.rotation.set(0, lg.yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      lgStiltInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(lg.x, lg.y + 3.1, lg.z);
      this.dummy.updateMatrix();
      lgCabinInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(lg.x, lg.y + 4.55, lg.z);
      this.dummy.updateMatrix();
      lgRoofInst.setMatrixAt(i, this.dummy.matrix);
    }
    lgStiltInst.visible = barraLifeguards.length > 0;
    lgCabinInst.visible = barraLifeguards.length > 0;
    lgRoofInst.visible = barraLifeguards.length > 0;
    lgStiltInst.instanceMatrix.needsUpdate = true;
    lgCabinInst.instanceMatrix.needsUpdate = true;
    lgRoofInst.instanceMatrix.needsUpdate = true;

    // Barra beach umbrellas (InstancedMesh)
    const barraUmPoleInst = new THREE.InstancedMesh(poleUmGeom, counterMat, Math.max(1, barraUmbrellas.length));
    const barraUmTopInst = new THREE.InstancedMesh(umbrellaGeom, umbrellaMat, Math.max(1, barraUmbrellas.length));
    for (let i = 0; i < barraUmbrellas.length; i++) {
      const u = barraUmbrellas[i];
      this.dummy.position.set(u.x, u.y + 1.05, u.z);
      this.dummy.rotation.set(0, i * 0.9, 0);
      this.dummy.scale.set(1.08, 1.05, 1.08);
      this.dummy.updateMatrix();
      barraUmPoleInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(u.x, u.y + 2.25, u.z);
      this.dummy.updateMatrix();
      barraUmTopInst.setMatrixAt(i, this.dummy.matrix);
      this.tempColor.setHex(u.hex);
      barraUmTopInst.setColorAt(i, this.tempColor);
    }
    barraUmPoleInst.visible = barraUmbrellas.length > 0;
    barraUmTopInst.visible = barraUmbrellas.length > 0;
    barraUmPoleInst.instanceMatrix.needsUpdate = true;
    barraUmTopInst.instanceMatrix.needsUpdate = true;
    if (barraUmTopInst.instanceColor) barraUmTopInst.instanceColor.needsUpdate = true;

    // Beach volleyball / futevôlei nets (InstancedMesh)
    const netPostGeom = this.trackGeo(new THREE.CylinderGeometry(0.06, 0.07, 2.75, 6));
    const netMeshGeom = this.trackGeo(new THREE.BoxGeometry(8.2, 0.95, 0.05));
    const netTapeGeom = this.trackGeo(new THREE.BoxGeometry(8.24, 0.1, 0.08));
    const netMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        roughness: 0.78,
        metalness: 0.02,
        transparent: true,
        opacity: 0.62,
      })
    );
    const barraNetPostInst = new THREE.InstancedMesh(netPostGeom, deckMat, Math.max(1, barraNets.length * 2));
    const barraNetMeshInst = new THREE.InstancedMesh(netMeshGeom, netMat, Math.max(1, barraNets.length));
    const barraNetTapeInst = new THREE.InstancedMesh(netTapeGeom, pergolaMat, Math.max(1, barraNets.length));
    for (let i = 0; i < barraNets.length; i++) {
      const vn = barraNets[i];
      const cosY = Math.cos(vn.yaw);
      const sinY = Math.sin(vn.yaw);
      this.dummy.rotation.set(0, vn.yaw, 0);
      this.dummy.scale.set(1, 1, 1);

      this.dummy.position.set(vn.x, vn.y + 1.95, vn.z);
      this.dummy.updateMatrix();
      barraNetMeshInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(vn.x, vn.y + 2.42, vn.z);
      this.dummy.updateMatrix();
      barraNetTapeInst.setMatrixAt(i, this.dummy.matrix);

      for (let p = 0; p < 2; p++) {
        const px = p === 0 ? -4.15 : 4.15;
        this.dummy.position.set(vn.x + px * cosY, vn.y + 1.28, vn.z - px * sinY);
        this.dummy.updateMatrix();
        barraNetPostInst.setMatrixAt(i * 2 + p, this.dummy.matrix);
      }
    }
    barraNetPostInst.visible = barraNets.length > 0;
    barraNetMeshInst.visible = barraNets.length > 0;
    barraNetTapeInst.visible = barraNets.length > 0;
    barraNetPostInst.instanceMatrix.needsUpdate = true;
    barraNetMeshInst.instanceMatrix.needsUpdate = true;
    barraNetTapeInst.instanceMatrix.needsUpdate = true;

    this.group.add(
      bkBodyInst,
      bkRoofInst,
      bkWarmInst,
      bkPostInst,
      lgStiltInst,
      lgCabinInst,
      lgRoofInst,
      barraUmPoleInst,
      barraUmTopInst,
      barraNetPostInst,
      barraNetMeshInst,
      barraNetTapeInst
    );

    // 9c-bis2. Copacabana 38 m Sand Beach (s = 120..1650 m): Clustered Umbrellas (3-5 units), Lifeguard Posts (330 m) & Demarcated Sand Courts (exact sandY)
    const getCopaSandY = (f: RioSplineFrame, dLat: number): number => {
      const y0 = f.posY - 0.06;
      const y1 = f.posY * 0.55 - 0.16;
      if (dLat <= 20.5) {
        const t = clamp01((dLat - 7.55) / (20.5 - 7.55));
        return y0 + (y1 - y0) * t;
      }
      if (dLat <= 39.0) {
        const t = clamp01((dLat - 20.5) / (39.0 - 20.5));
        return y1 * (1 - t);
      }
      const t = clamp01((dLat - 39.0) / (45.63 - 39.0));
      return (OCEAN_Y - 0.45) * t;
    };

    const copaBeachUmPalette = [0x0ea5e9, 0xef4444, 0xfacc15, 0xf8fafc]; // azul, vermelho, amarelo, branco
    const copaLifeguardSs = [220, 550, 880, 1210, 1540]; // 5 postos espaçados de 330 m em s = 120..1650 m
    const copaCourtSs = [360, 740, 1100, 1460]; // 4 quadras demarcadas em s = 120..1650 m
    const copaBeachUmbrellas: Array<{ s: number; x: number; y: number; z: number; hex: number; rotY: number }> = [];

    const clusterOffsets: Array<[number, number]> = [
      [-2.3, -1.8],
      [2.2, -1.6],
      [-1.9, 1.9],
      [2.4, 1.8],
      [0.2, 0.1],
    ];
    for (let ci = 0; ci < 32; ci++) {
      const sc = 135 + ci * 48; // 32 clusters across s = 135..1623 m (3-5 umbrellas/cluster = 127 umbrellas)
      const clusterSize = 3 + (ci % 3); // 3, 4 ou 5 unidades por cluster
      let baseDLat = 17.6 + hash01(sc * 0.53) * 14.2;
      let minDLat = 15.5;
      let maxDLat = 34.8;
      // Keep clusters strictly clear of courts (dLat = 22.5 ± 4) and lifeguard posts (dLat = 27.0)
      for (let k = 0; k < copaCourtSs.length; k++) {
        if (Math.abs(sc - copaCourtSs[k]) < 18) {
          baseDLat = 31.8;
          minDLat = 29.2;
          maxDLat = 34.8;
        }
      }
      for (let k = 0; k < copaLifeguardSs.length; k++) {
        if (Math.abs(sc - copaLifeguardSs[k]) < 16) {
          baseDLat = 17.5;
          minDLat = 15.5;
          maxDLat = 20.5;
        }
      }
      for (let u = 0; u < clusterSize; u++) {
        const [offS, offLat] = clusterOffsets[u];
        const dS = offS + (hash01(sc * 0.71 + u * 13) - 0.5) * 1.1;
        const dLatOff = offLat + (hash01(sc * 0.97 + u * 29) - 0.5) * 0.9;
        const sU = Math.min(1646, Math.max(124, sc + dS));
        const fU = sampleAt(sU);
        const dLatU = Math.min(maxDLat, Math.max(minDLat, baseDLat + dLatOff));
        const latU = fU.halfRoadW + dLatU;
        const sandY = getCopaSandY(fU, dLatU);
        copaBeachUmbrellas.push({
          s: sU,
          x: fU.posX + fU.rightX * latU,
          y: sandY,
          z: fU.posZ + fU.rightZ * latU,
          hex: copaBeachUmPalette[(ci * 3 + u) % copaBeachUmPalette.length],
          rotY: hash01(sU * 1.43 + u) * Math.PI * 2,
        });
      }
    }

    addSpatialInstancedChunks(
      copaBeachUmbrellas,
      400,
      poleUmGeom,
      counterMat,
      (u, inst, i) => {
        // poleUmGeom height = 2.15 m * 1.05 => bottom cravado em sandY - 0.25 m
        this.dummy.position.set(u.x, u.y + 0.88, u.z);
        this.dummy.rotation.set(0, u.rotY, 0);
        this.dummy.scale.set(1.06, 1.05, 1.06);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      },
      { registerCanopyChunk: true }
    );
    addSpatialInstancedChunks(
      copaBeachUmbrellas,
      400,
      umbrellaGeom,
      umbrellaMat,
      (u, inst, i) => {
        this.dummy.position.set(u.x, u.y + 2.04, u.z);
        this.dummy.rotation.set(0, u.rotY, 0);
        this.dummy.scale.set(1.06, 1.05, 1.06);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(u.hex);
        inst.setColorAt(i, this.tempColor);
      },
      { hasColor: true, registerCanopyChunk: true }
    );

    // 5 Copacabana Lifeguard Posts (Postos Salva-Vidas a cada 330 m, base apoiada/cravada em sandY - 0.25 m) + Painéis Posto 2..6 (padrão Posto 5)
    const copaLgStiltInst = new THREE.InstancedMesh(lgStiltGeom, deckMat, copaLifeguardSs.length);
    const copaLgCabinInst = new THREE.InstancedMesh(lgCabinGeom, pergolaMat, copaLifeguardSs.length);
    const copaLgRoofInst = new THREE.InstancedMesh(lgRoofGeom, lgBlueMat, copaLifeguardSs.length);
    const postoSignGeom = this.trackGeo(new THREE.PlaneGeometry(1.70, 1.55));
    for (let i = 0; i < copaLifeguardSs.length; i++) {
      const f = sampleAt(copaLifeguardSs[i]);
      const dLat = 27.0;
      const lat = f.halfRoadW + dLat;
      const sandY = getCopaSandY(f, dLat);
      const wx = f.posX + f.rightX * lat;
      const wz = f.posZ + f.rightZ * lat;
      const postYaw = headingYawFromFrame(f);
      this.dummy.rotation.set(0, postYaw, 0);
      this.dummy.scale.set(1, 1, 1);

      this.dummy.position.set(wx, sandY + 0.95, wz);
      this.dummy.updateMatrix();
      copaLgStiltInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(wx, sandY + 2.95, wz);
      this.dummy.updateMatrix();
      copaLgCabinInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(wx, sandY + 4.4, wz);
      this.dummy.updateMatrix();
      copaLgRoofInst.setMatrixAt(i, this.dummy.matrix);

      // High matte-white upper tower panel with oversized strong-blue numeral (#1446a0: "2".."6") facing -R with +0.04 m wall offset (zero z-fighting)
      const signTex = this.trackTex(createPostoSignTexture(i + 2));
      const signMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          map: signTex,
          color: 0xffffff,
          roughness: 0.82,
          metalness: 0.0,
        })
      );
      const signMesh = new THREE.Mesh(postoSignGeom, signMat);
      signMesh.position.set(wx - f.rightX * 1.24, sandY + 3.16, wz - f.rightZ * 1.24);
      signMesh.rotation.y = postYaw - Math.PI * 0.5;
      signMesh.frustumCulled = true;
      signMesh.castShadow = false;
      signMesh.receiveShadow = false;
      this.group.add(signMesh);
    }
    copaLgStiltInst.frustumCulled = true;
    copaLgCabinInst.frustumCulled = true;
    copaLgRoofInst.frustumCulled = true;
    copaLgStiltInst.instanceMatrix.needsUpdate = true;
    copaLgCabinInst.instanceMatrix.needsUpdate = true;
    copaLgRoofInst.instanceMatrix.needsUpdate = true;
    copaLgStiltInst.computeBoundingSphere();
    copaLgCabinInst.computeBoundingSphere();
    copaLgRoofInst.computeBoundingSphere();
    copaLgStiltInst.castShadow = false;
    copaLgStiltInst.receiveShadow = false;
    copaLgCabinInst.castShadow = false;
    copaLgCabinInst.receiveShadow = false;
    copaLgRoofInst.castShadow = false;
    copaLgRoofInst.receiveShadow = false;

    // 4 Demarcated Sand Courts (linhas brancas/amarelas finas sobre sandY + 0.03 m, 16 m × 8 m inclinadas na areia, rede + 2 postes nas extremidades)
    const copaCourtLineGeom = this.trackGeo(
      combineGeometries([
        { geom: new THREE.BoxGeometry(0.14, 0.024, 16.0), x: -4.0, y: 0, z: 0 },
        { geom: new THREE.BoxGeometry(0.14, 0.024, 16.0), x: 4.0, y: 0, z: 0 },
        { geom: new THREE.BoxGeometry(8.14, 0.024, 0.14), x: 0, y: 0, z: -8.0 },
        { geom: new THREE.BoxGeometry(8.14, 0.024, 0.14), x: 0, y: 0, z: 8.0 },
        { geom: new THREE.BoxGeometry(8.0, 0.024, 0.12), x: 0, y: 0, z: 0 },
      ])
    );
    const copaCourtLineMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.78,
        metalness: 0.0,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
    );
    const copaCourtLineInst = new THREE.InstancedMesh(copaCourtLineGeom, copaCourtLineMat, copaCourtSs.length);
    const copaCourtNetInst = new THREE.InstancedMesh(netMeshGeom, netMat, copaCourtSs.length);
    const copaCourtTapeInst = new THREE.InstancedMesh(netTapeGeom, pergolaMat, copaCourtSs.length);
    const copaCourtPostInst = new THREE.InstancedMesh(netPostGeom, deckMat, copaCourtSs.length * 2);

    for (let i = 0; i < copaCourtSs.length; i++) {
      const f = sampleAt(copaCourtSs[i]);
      const dLatCenter = 22.5;
      const dLatInner = dLatCenter - 4.0;
      const dLatOuter = dLatCenter + 4.0;
      const yInner = getCopaSandY(f, dLatInner);
      const yOuter = getCopaSandY(f, dLatOuter);
      const yCenter = (yInner + yOuter) * 0.5;
      const latCenter = f.halfRoadW + dLatCenter;
      const latInner = f.halfRoadW + dLatInner;
      const latOuter = f.halfRoadW + dLatOuter;
      const yawT = tangentYawXZ(f);
      const localXdotR = Math.cos(yawT) * f.rightX - Math.sin(yawT) * f.rightZ;
      const yAtPosX = localXdotR >= 0 ? yOuter : yInner;
      const yAtNegX = localXdotR >= 0 ? yInner : yOuter;
      const rollZ = Math.atan2(yAtPosX - yAtNegX, 8.0);

      // Linhas brancas/amarelas finas sobre sandY + 0.03 m
      this.dummy.position.set(f.posX + f.rightX * latCenter, yCenter + 0.03, f.posZ + f.rightZ * latCenter);
      this.dummy.rotation.set(0, yawT, rollZ);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      copaCourtLineInst.setMatrixAt(i, this.dummy.matrix);
      this.tempColor.setHex(i % 2 === 0 ? 0xf8fafc : 0xfacc15);
      copaCourtLineInst.setColorAt(i, this.tempColor);

      // Net & top tape spanning 8.2 m across court width (local X)
      this.dummy.rotation.set(0, yawT, 0);
      this.dummy.position.set(f.posX + f.rightX * latCenter, yCenter + 1.85, f.posZ + f.rightZ * latCenter);
      this.dummy.updateMatrix();
      copaCourtNetInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(f.posX + f.rightX * latCenter, yCenter + 2.32, f.posZ + f.rightZ * latCenter);
      this.dummy.updateMatrix();
      copaCourtTapeInst.setMatrixAt(i, this.dummy.matrix);

      // 2 wooden posts buried ~0.22 m into inner & outer sand edges
      this.dummy.position.set(f.posX + f.rightX * latInner, yInner + 1.15, f.posZ + f.rightZ * latInner);
      this.dummy.updateMatrix();
      copaCourtPostInst.setMatrixAt(i * 2, this.dummy.matrix);

      this.dummy.position.set(f.posX + f.rightX * latOuter, yOuter + 1.15, f.posZ + f.rightZ * latOuter);
      this.dummy.updateMatrix();
      copaCourtPostInst.setMatrixAt(i * 2 + 1, this.dummy.matrix);
    }
    copaCourtLineInst.frustumCulled = true;
    copaCourtNetInst.frustumCulled = true;
    copaCourtTapeInst.frustumCulled = true;
    copaCourtPostInst.frustumCulled = true;
    copaCourtLineInst.instanceMatrix.needsUpdate = true;
    copaCourtNetInst.instanceMatrix.needsUpdate = true;
    copaCourtTapeInst.instanceMatrix.needsUpdate = true;
    copaCourtPostInst.instanceMatrix.needsUpdate = true;
    if (copaCourtLineInst.instanceColor) copaCourtLineInst.instanceColor.needsUpdate = true;
    copaCourtLineInst.computeBoundingSphere();
    copaCourtNetInst.computeBoundingSphere();
    copaCourtTapeInst.computeBoundingSphere();
    copaCourtPostInst.computeBoundingSphere();
    copaCourtLineInst.castShadow = false;
    copaCourtLineInst.receiveShadow = false;
    copaCourtNetInst.castShadow = false;
    copaCourtNetInst.receiveShadow = false;
    copaCourtTapeInst.castShadow = false;
    copaCourtTapeInst.receiveShadow = false;
    copaCourtPostInst.castShadow = false;
    copaCourtPostInst.receiveShadow = false;

    this.group.add(
      copaLgStiltInst,
      copaLgCabinInst,
      copaLgRoofInst,
      copaCourtLineInst,
      copaCourtNetInst,
      copaCourtTapeInst,
      copaCourtPostInst
    );

    // 9c-bis2. Real Copacabana Urban Arborization across 3 Functional Belts (Av. Atlântica scale, InstancedMesh, matte BRDF, embedded bases, contactShadowInst)
    //   Faixa A: Central median (lat ≈ 0, s = 120..1640 m): 12 large wide-canopy trees (6.0..8.0 m, canopyR 3.0..4.2 m, under-clearance >= 3.4 m) + 11 tall palms (7.5..10.5 m)
    //   Faixa B: Building-side Portuguese-wave sidewalk (-R, s = 135..1620 m, spacing 26..36 m, lat = -(halfRoadW + 3.15 m) 100% on sidewalk [-14.50..-10.70 m]): 32 full-canopy trees (5.8..7.8 m, canopyR 2.8..3.8 m) + 11 tall palms (7.5..10.5 m)
    //   Faixa C: Flanking the 5 lifeguard posts (+R, s = 220, 550, 880, 1210, 1540 m, dLat = 9.0..13.5 m): 15 lush amendoeiras (5.5..7.0 m, 3 per post)
    const copaRealTrees: Array<{
      s: number;
      x: number;
      baseY: number;
      groundY: number;
      z: number;
      rotY: number;
      trunkR: number;
      trunkH: number;
      canopyR: number;
      canopyScaleY: number;
      canopyCenterY: number;
      height: number;
      hex: number;
    }> = [];
    const copaTreePalette = [0x1f5328, 0x245e2d, 0x2c6b30, 0x347432, 0x1c4a24];

    // Faixa A — Canteiro Central (23 midpoints [37, 75] between medianPoles: 12 large wide-canopy trees alternating with 11 tall palms)
    let beltAIdx = 0;
    for (let segS = 38; segS < 2368; segS += medianInterval) {
      const segEnd = Math.min(2368, segS + medianBodyLen);
      for (const off of [37, 75]) {
        const sT = segS + off;
        if (sT < 120 || sT > 1640 || sT > segEnd - 6) continue;
        const f = sampleAt(sT);
        const latA = (hash01(sT * 1.31) - 0.5) * 0.24; // |lat| <= 0.12 m <= 0.30 m
        const wx = f.posX + f.rightX * latA;
        const wz = f.posZ + f.rightZ * latA;
        let clear = true;
        for (let pi = 0; pi < medianPoles.length && clear; pi++) {
          const dx = wx - medianPoles[pi].x;
          const dz = wz - medianPoles[pi].z;
          if (dx * dx + dz * dz < 4.5 * 4.5) clear = false;
        }
        for (let li = 0; li < medianLandscaping.length && clear; li++) {
          const dx = wx - medianLandscaping[li].x;
          const dz = wz - medianLandscaping[li].z;
          if (dx * dx + dz * dz < 4.5 * 4.5) clear = false;
        }
        if (!clear) continue;
        const medianY = f.posY + 0.11;
        const isTallPalm = beltAIdx % 2 === 1;
        beltAIdx++;
        if (isTallPalm) {
          // Tall Av. Atlântica median palm (7.5..10.5 m total height, base buried at medianY - 0.20 m)
          palmPlacements.push({
            s: sT,
            x: wx,
            y: medianY - 0.20,
            z: wz,
            rotY: hash01(sT * 2.17) * Math.PI * 2,
            scale: 0.98 + hash01(sT * 0.77) * 0.36,
            leanX: (hash01(sT * 1.43) - 0.5) * 0.08,
            leanZ: (hash01(sT * 1.89) - 0.5) * 0.08,
            groundY: medianY,
            sectorId: 1,
          });
        } else {
          // Large wide/dense-canopy amendoeira/ficus (total height 6.0..8.0 m, canopyR 3.0..4.2 m, under-clearance 3.50..4.10 m >= 3.4 m)
          const baseY = medianY - 0.20;
          const totalH = 6.0 + hash01(sT * 0.67) * 2.0; // 6.0..8.0 m
          const clearUnder = 3.50 + hash01(sT * 0.53) * 0.60; // >= 3.4 m clear under canopy
          const canopyScaleY = (totalH - clearUnder) / 1.26;
          const canopyCenterY = medianY + clearUnder + 0.51 * canopyScaleY;
          const trunkR = 0.22 + hash01(sT * 0.91) * 0.08; // 0.22..0.30 m sturdy trunk
          const trunkH = canopyCenterY - baseY - 0.12;
          const canopyR = 3.0 + hash01(sT * 1.13) * 1.2; // 3.0..4.2 m
          copaRealTrees.push({
            s: sT,
            x: wx,
            baseY,
            groundY: medianY,
            z: wz,
            rotY: hash01(sT * 2.17) * Math.PI * 2,
            trunkR,
            trunkH,
            canopyR,
            canopyScaleY,
            canopyCenterY,
            height: totalH,
            hex: copaTreePalette[Math.floor(hash01(sT * 1.73) * copaTreePalette.length) % copaTreePalette.length],
          });
        }
      }
    }

    // Faixa B — Calçada dos Prédios (-R, 43 continuous curtain slots spaced 26..36 m, lat = -(halfRoadW + 3.15 m) = -11.25 m: 32 full-canopy trees + 11 tall palms)
    const copaBeltBSs = [
      158, 193, 220, 252, 284, 314, 346, 382, 408, 434,
      654, 684, 716, 745, 774, 806, 838, 868, 895, 930, 956, 982, 1008, 1034, 1068, 1098, 1131, 1158, 1184, 1210, 1236, 1270, 1302, 1330, 1362, 1394, 1420, 1454, 1484, 1512, 1546, 1580, 1606,
    ];
    for (let bi = 0; bi < copaBeltBSs.length; bi++) {
      const sB = copaBeltBSs[bi];
      if (sB < 135 || sB > 1620 || (sB >= 468 && sB <= 632) || isInCrossStreetMouth(sB, 2.2, 'copa')) continue;
      const f = sampleAt(sB);
      const latB = -(f.halfRoadW + 3.15); // 100% on Portuguese-wave sidewalk [-14.50..-10.70 m], clear of parking bay [-10.70..-8.10 m] & facades [-17.50 m]
      const wx = f.posX + f.rightX * latB;
      const wz = f.posZ + f.rightZ * latB;
      let clear = true;
      for (let li = 0; li < lampPlacements.length && clear; li++) {
        const dx = wx - lampPlacements[li].px;
        const dz = wz - lampPlacements[li].pz;
        if (dx * dx + dz * dz < 5.0 * 5.0) clear = false;
      }
      for (let ai = 0; ai < almondPlacements.length && clear; ai++) {
        const dx = wx - almondPlacements[ai].x;
        const dz = wz - almondPlacements[ai].z;
        if (dx * dx + dz * dz < 5.0 * 5.0) clear = false;
      }
      for (let pi = 0; pi < palmPlacements.length && clear; pi++) {
        const dx = wx - palmPlacements[pi].x;
        const dz = wz - palmPlacements[pi].z;
        if (dx * dx + dz * dz < 5.0 * 5.0) clear = false;
      }
      if (!clear) continue;
      const sidewalkY = f.posY + 0.095;
      if (bi % 4 === 2) {
        // Tall sidewalk palm (7.5..10.5 m, base buried at sidewalkY - 0.20 m)
        palmPlacements.push({
          s: sB,
          x: wx,
          y: sidewalkY - 0.20,
          z: wz,
          rotY: hash01(sB * 2.63) * Math.PI * 2,
          scale: 0.98 + hash01(sB * 0.89) * 0.36,
          leanX: (hash01(sB * 1.51) - 0.5) * 0.08,
          leanZ: (hash01(sB * 1.77) - 0.5) * 0.08,
          groundY: sidewalkY,
          sectorId: 1,
        });
      } else {
        // Full-canopy shade tree (height 5.8..7.8 m, canopyR 2.8..3.8 m, base buried at sidewalkY - 0.20 m)
        const baseY = sidewalkY - 0.20;
        const totalH = 5.8 + hash01(sB * 0.71) * 2.0; // 5.8..7.8 m
        const clearUnder = 3.20 + hash01(sB * 0.61) * 0.60;
        const canopyScaleY = (totalH - clearUnder) / 1.26;
        const canopyCenterY = sidewalkY + clearUnder + 0.51 * canopyScaleY;
        const trunkR = 0.20 + hash01(sB * 1.07) * 0.08;
        const trunkH = canopyCenterY - baseY - 0.12;
        const canopyR = 2.8 + hash01(sB * 1.37) * 1.0; // 2.8..3.8 m
        copaRealTrees.push({
          s: sB,
          x: wx,
          baseY,
          groundY: sidewalkY,
          z: wz,
          rotY: hash01(sB * 2.63) * Math.PI * 2,
          trunkR,
          trunkH,
          canopyR,
          canopyScaleY,
          canopyCenterY,
          height: totalH,
          hex: copaTreePalette[Math.floor(hash01(sB * 1.97) * copaTreePalette.length) % copaTreePalette.length],
        });
      }
    }

    // Faixa C — Arredores dos 5 Postos de Salvamento (+R, 3 lush amendoeiras flanking each post = 15 trees, height 5.5..7.0 m)
    const postoTreeSpecs: ReadonlyArray<readonly [number, number]> = [
      [-15.5, 11.4],
      [14.0, 11.8],
      [17.5, 13.3],
    ];
    for (let pi = 0; pi < copaLifeguardSs.length; pi++) {
      const sPost = copaLifeguardSs[pi];
      for (let ti = 0; ti < postoTreeSpecs.length; ti++) {
        const [baseDs, baseDLat] = postoTreeSpecs[ti];
        let placed = false;
        for (const shiftS of [0, 3.5, -3.5, 6.5, -6.5]) {
          const sC = sPost + baseDs + shiftS;
          const dLat = Math.min(13.5, Math.max(9.0, baseDLat + (hash01(sC * 0.83) - 0.5) * 0.5));
          const f = sampleAt(sC);
          const latC = f.halfRoadW + dLat;
          const wx = f.posX + f.rightX * latC;
          const wz = f.posZ + f.rightZ * latC;
          let clear = true;
          for (let k = 0; k < palmPlacements.length && clear; k++) {
            const dx = wx - palmPlacements[k].x;
            const dz = wz - palmPlacements[k].z;
            if (dx * dx + dz * dz < 4.5 * 4.5) clear = false;
          }
          for (let k = 0; k < copaKiosks.length && clear; k++) {
            const dx = wx - copaKiosks[k].x;
            const dz = wz - copaKiosks[k].z;
            if (dx * dx + dz * dz < 4.5 * 4.5) clear = false;
          }
          for (let k = 0; k < benchPlacements.length && clear; k++) {
            const dx = wx - benchPlacements[k].x;
            const dz = wz - benchPlacements[k].z;
            if (dx * dx + dz * dz < 4.5 * 4.5) clear = false;
          }
          for (let k = 0; k < copaRealTrees.length && clear; k++) {
            const dx = wx - copaRealTrees[k].x;
            const dz = wz - copaRealTrees[k].z;
            if (dx * dx + dz * dz < 4.5 * 4.5) clear = false;
          }
          if (!clear) continue;
          const groundY = getCopaSandY(f, dLat);
          const baseY = groundY - 0.20;
          const totalH = 5.5 + hash01(sC * 0.79 + ti) * 1.5; // 5.5..7.0 m
          const clearUnder = 2.95 + hash01(sC * 0.67 + ti) * 0.45;
          const canopyScaleY = (totalH - clearUnder) / 1.26;
          const canopyCenterY = groundY + clearUnder + 0.51 * canopyScaleY;
          const trunkR = 0.20 + hash01(sC * 1.11 + ti) * 0.07;
          const trunkH = canopyCenterY - baseY - 0.12;
          const canopyR = 2.8 + hash01(sC * 1.49 + ti) * 0.8; // wide lush coastal amendoeira crown
          copaRealTrees.push({
            s: sC,
            x: wx,
            baseY,
            groundY,
            z: wz,
            rotY: hash01(sC * 2.91 + ti) * Math.PI * 2,
            trunkR,
            trunkH,
            canopyR,
            canopyScaleY,
            canopyCenterY,
            height: totalH,
            hex: copaTreePalette[Math.floor(hash01(sC * 2.23 + ti) * copaTreePalette.length) % copaTreePalette.length],
          });
          placed = true;
          break;
        }
        void placed;
      }
    }

    const copaRealTrunkGeom = this.trackGeo(new THREE.CylinderGeometry(0.18, 0.25, 1.0, 5, 1, true));
    copaRealTrunkGeom.translate(0, 0.5, 0);
    // Smooth 3-lobe organic amendoeira/ficus canopy (Icosahedron detail=1, zero folded-paper facets; preserves local Y bounds [-0.51, +0.75], span = 1.26)
    const copaRealCanopyGeom = this.trackGeo(
      combineGeometries([
        { geom: new THREE.IcosahedronGeometry(0.86, 1).scale(1.06, 0.71, 1.02), x: 0, y: 0.14, z: 0 },
        { geom: new THREE.IcosahedronGeometry(0.70, 1).scale(1.08, 0.65, 0.96), x: 0.44, y: -0.06, z: 0.28 },
        { geom: new THREE.IcosahedronGeometry(0.68, 1).scale(1.0, 0.65, 1.06), x: -0.42, y: -0.02, z: -0.26 },
      ])
    );
    copaRealCanopyGeom.computeVertexNormals();
    const copaRealTrunkMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x564234, roughness: 0.90, metalness: 0.0 })
    );
    const copaRealCanopyMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.0, flatShading: false })
    );
    // Partition Copacabana 3-belt arborization into ~350 m spatial chunks (5 chunks each across s = 120..1640 m)
    addSpatialInstancedChunks(copaRealTrees, 350, copaRealTrunkGeom, copaRealTrunkMat, (tr, inst, i) => {
      const rScale = tr.trunkR / 0.25;
      this.dummy.position.set(tr.x, tr.baseY, tr.z);
      this.dummy.rotation.set(0, tr.rotY, 0);
      this.dummy.scale.set(rScale, tr.trunkH, rScale);
      this.dummy.updateMatrix();
      inst.setMatrixAt(i, this.dummy.matrix);
    });
    addSpatialInstancedChunks(
      copaRealTrees,
      350,
      copaRealCanopyGeom,
      copaRealCanopyMat,
      (tr, inst, i) => {
        this.dummy.position.set(tr.x, tr.canopyCenterY, tr.z);
        this.dummy.rotation.set(0, tr.rotY, 0);
        this.dummy.scale.set(tr.canopyR, tr.canopyScaleY, tr.canopyR);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(tr.hex);
        inst.setColorAt(i, this.tempColor);
      },
      { hasColor: true }
    );

    // 9c-ter. Barra Orla Gramadinho, Restinga Vegetation & Organic Coastal Trees (5525..6905 m)
    const restTurfList: Array<{
      s: number;
      x: number;
      y: number;
      z: number;
      yaw: number;
      sx: number;
      sz: number;
      hex: number;
    }> = [];
    const restShrubList: Array<{
      s: number;
      x: number;
      y: number;
      z: number;
      ry: number;
      sx: number;
      sy: number;
      sz: number;
      hex: number;
    }> = [];
    const restTreeList: Array<{
      s: number;
      x: number;
      y: number;
      z: number;
      ry: number;
      sc: number;
      hex: number;
    }> = [];
    const turfPalette = [0x3b7a37, 0x4d7c2b, 0x2f6b36];
    const restShrubPalette = [0x3f7d3a, 0x65a30d, 0x15803d];
    const coastalTreePalette = [0x15803d, 0x166534, 0x3f6212];

    for (let s = 5535; s <= 6895; s += 28) {
      if (isNearTunnel(s, 26) || isOnBridge(s, 24)) continue;
      const inChicane = s >= 6120 && s <= 6680;
      const f = sampleAt(s);
      const yaw = headingYawFromFrame(f);

      // Right beach-verge grass/restinga turf mounds (strictly clear of chicane driving cut)
      const latTurfR = inChicane
        ? Math.max(26.0, f.wallHalfW + 3.6 + hash01(s * 0.43) * 4.4)
        : f.wallHalfW + 3.6 + hash01(s * 0.43) * 4.4;
      restTurfList.push({
        s,
        x: f.posX + f.rightX * latTurfR,
        y: f.posY - 0.12,
        z: f.posZ + f.rightZ * latTurfR,
        yaw: yaw + (hash01(s * 0.81) - 0.5) * 0.35,
        sx: 2.6 + hash01(s * 0.59) * 2.4,
        sz: 7.5 + hash01(s * 0.93) * 8.0,
        hex: turfPalette[Math.floor(hash01(s * 1.37) * turfPalette.length) % turfPalette.length],
      });

      // Left sidewalk verge green strip patches (strictly clear of chicane driving cut & Barra access roads)
      if (Math.floor(s / 28) % 2 === 0 && !isInCrossStreetMouth(s, 6.5, 'barra')) {
        const latTurfL = -(inChicane
          ? Math.max(26.0, f.wallHalfW + 3.4 + hash01(s * 0.67) * 2.0)
          : f.wallHalfW + 3.4 + hash01(s * 0.67) * 2.0);
        restTurfList.push({
          s,
          x: f.posX + f.rightX * latTurfL,
          y: f.posY - 0.08,
          z: f.posZ + f.rightZ * latTurfL,
          yaw,
          sx: 1.8 + hash01(s * 0.77) * 1.2,
          sz: 8.5 + hash01(s * 1.11) * 7.0,
          hex: turfPalette[Math.floor(hash01(s * 1.71) * turfPalette.length) % turfPalette.length],
        });
      }

      // Scattered organic restinga bushes on beach dune margin (zero props inside |lat| < 25.5m in chicane)
      for (let b = 0; b < 3; b++) {
        const sb = s + (b - 1) * 8 + (hash01(s + b * 17) - 0.5) * 5;
        if (isNearTunnel(sb, 24) || isOnBridge(sb, 22)) continue;
        const fb = sampleAt(sb);
        const latB = fb.wallHalfW + 2.4 + hash01(sb * 0.51 + b) * 9.5;
        if (sb >= 6120 && sb <= 6680 && Math.abs(latB) < 25.5) continue;
        restShrubList.push({
          s: sb,
          x: fb.posX + fb.rightX * latB,
          y: fb.posY + 0.16,
          z: fb.posZ + fb.rightZ * latB,
          ry: hash01(sb * 2.3) * Math.PI * 2,
          sx: 0.75 + hash01(sb * 0.79 + b) * 1.15,
          sy: 0.42 + hash01(sb * 0.97 + b) * 0.45,
          sz: 0.8 + hash01(sb * 1.19 + b) * 1.1,
          hex: restShrubPalette[Math.floor(hash01(sb * 1.53 + b) * restShrubPalette.length) % restShrubPalette.length],
        });
      }

      // Sparse organic coastal almond / restinga canopy trees (zero trees inside |lat| < 25.5m in chicane or crowding beach umbrellas)
      if (hash01(s * 2.41) > 0.36) {
        const sT = s + (hash01(s * 1.63) - 0.5) * 14;
        if (!isNearTunnel(sT, 26) && !isOnBridge(sT, 24)) {
          const ft = sampleAt(sT);
          const onLeft = hash01(sT * 0.91) > 0.58;
          if (onLeft && isInCrossStreetMouth(sT, 5.0, 'barra')) continue;
          const latT = onLeft
            ? -(ft.wallHalfW + 4.4 + hash01(sT * 0.39) * 2.8)
            : ft.wallHalfW + 5.2 + hash01(sT * 0.57) * 7.8;
          if (sT >= 6120 && sT <= 6680 && Math.abs(latT) < 25.5) continue;
          const tx = ft.posX + ft.rightX * latT;
          const tz = ft.posZ + ft.rightZ * latT;
          let clearOfUmbrellas = true;
          if (!onLeft) {
            for (let ui = 0; ui < barraUmbrellas.length; ui++) {
              const dx = tx - barraUmbrellas[ui].x;
              const dz = tz - barraUmbrellas[ui].z;
              if (dx * dx + dz * dz < 6.0 * 6.0) {
                clearOfUmbrellas = false;
                break;
              }
            }
          }
          if (!clearOfUmbrellas) continue;
          restTreeList.push({
            s: sT,
            x: tx,
            y: ft.posY - 0.15,
            z: tz,
            ry: hash01(sT * 3.1) * Math.PI * 2,
            sc: 0.74 + hash01(sT * 1.07) * 0.56,
            hex: coastalTreePalette[Math.floor(hash01(sT * 1.83) * coastalTreePalette.length) % coastalTreePalette.length],
          });
        }
      }
    }

    const turfGeom = this.trackGeo(new THREE.CylinderGeometry(1.0, 1.15, 0.24, 5));
    const turfMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, metalness: 0.02, flatShading: true })
    );
    const restShrubGeom = this.trackGeo(new THREE.IcosahedronGeometry(0.95, 0));
    const restShrubMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true })
    );
    const restTrunkGeom = this.trackGeo(new THREE.CylinderGeometry(0.18, 0.3, 3.6, 5, 1, true));
    restTrunkGeom.translate(0, 1.8, 0);
    const restCrownGeom = this.trackGeo(new THREE.DodecahedronGeometry(2.5, 0));
    restCrownGeom.scale(1.28, 0.72, 1.2);
    const restCrownMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, flatShading: true })
    );
    addSpatialInstancedChunks(
      restTurfList,
      350,
      turfGeom,
      turfMat,
      (tp, inst, i) => {
        this.dummy.position.set(tp.x, tp.y, tp.z);
        this.dummy.rotation.set(0, tp.yaw, 0);
        this.dummy.scale.set(tp.sx, 1, tp.sz);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(tp.hex);
        inst.setColorAt(i, this.tempColor);
      },
      { hasColor: true }
    );
    addSpatialInstancedChunks(
      restShrubList,
      350,
      restShrubGeom,
      restShrubMat,
      (sb, inst, i) => {
        this.dummy.position.set(sb.x, sb.y, sb.z);
        this.dummy.rotation.set(0, sb.ry, 0);
        this.dummy.scale.set(sb.sx, sb.sy, sb.sz);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(sb.hex);
        inst.setColorAt(i, this.tempColor);
      },
      { hasColor: true }
    );
    addSpatialInstancedChunks(restTreeList, 350, restTrunkGeom, deckMat, (tr, inst, i) => {
      this.dummy.position.set(tr.x, tr.y, tr.z);
      this.dummy.rotation.set(0, tr.ry, 0);
      this.dummy.scale.set(tr.sc, tr.sc, tr.sc);
      this.dummy.updateMatrix();
      inst.setMatrixAt(i, this.dummy.matrix);
    });
    addSpatialInstancedChunks(
      restTreeList,
      350,
      restCrownGeom,
      restCrownMat,
      (tr, inst, i) => {
        this.dummy.position.set(tr.x, tr.y + 3.8 * tr.sc, tr.z);
        this.dummy.rotation.set(0, tr.ry, 0);
        this.dummy.scale.set(tr.sc, tr.sc, tr.sc);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(tr.hex);
        inst.setColorAt(i, this.tempColor);
      },
      { hasColor: true }
    );

    // 9c-quater. Barra Left Expanse (-R): Low Coastal Dunes, Restinga Vegetation & Shrubs (s = 5532..6892 m, roughness = 0.90, metalness = 0.0, no emissive)
    const barraLeftDunes: Array<{
      s: number;
      x: number;
      y: number;
      z: number;
      yaw: number;
      sx: number;
      sy: number;
      sz: number;
      hex: number;
    }> = [];
    const barraLeftVeg: Array<{
      s: number;
      x: number;
      y: number;
      z: number;
      yaw: number;
      sx: number;
      sz: number;
      hex: number;
    }> = [];
    const barraLeftShrubs: Array<{
      s: number;
      x: number;
      y: number;
      z: number;
      ry: number;
      sx: number;
      sy: number;
      sz: number;
      hex: number;
    }> = [];
    const dunePalette = [0xd8c59e, 0xcfba8e, 0xc4ae82, 0xb8a67b];
    const leftVegPalette = [0x4a733b, 0x59793a, 0x3d6435, 0x67753e];
    const leftShrubPalette = [0x366430, 0x4b742d, 0x2d582e, 0x5a7339];

    for (let s = 5532; s <= 6896; s += 16) {
      if (isNearTunnel(s, 26) || isOnBridge(s, 24)) continue;
      const inChicane = s >= 6120 && s <= 6680;
      const f = sampleAt(s);
      const yaw = headingYawFromFrame(f);

      // Low undulating coastal dunes filling the beige expanse (strictly outside |lat| >= 28.0 m in chicane, clear of parking bay & Barra access roads)
      if (!isInCrossStreetMouth(s, 7.5, 'barra')) {
        const duneLat1 = -(inChicane
          ? Math.max(28.0, f.wallHalfW + 17.0 + hash01(s * 0.41) * 20.0)
          : f.wallHalfW + 11.5 + hash01(s * 0.41) * 26.0);
        barraLeftDunes.push({
          s,
          x: f.posX + f.rightX * duneLat1,
          y: f.posY - 0.38,
          z: f.posZ + f.rightZ * duneLat1,
          yaw: yaw + (hash01(s * 1.13) - 0.5) * 0.45,
          sx: 5.5 + hash01(s * 0.67) * 5.2,
          sy: 0.75 + hash01(s * 0.83) * 0.95,
          sz: 8.5 + hash01(s * 0.97) * 6.8,
          hex: dunePalette[Math.floor(hash01(s * 1.31) * dunePalette.length) % dunePalette.length],
        });
      }
      if (inChicane) {
        // Second deeper dune row across the wide open chicane expanse (6120..6680 m)
        const duneLat2 = -(f.wallHalfW + 39.0 + hash01(s * 0.59 + 3) * 32.0);
        barraLeftDunes.push({
          s,
          x: f.posX + f.rightX * duneLat2,
          y: f.posY - 0.4,
          z: f.posZ + f.rightZ * duneLat2,
          yaw: yaw + (hash01(s * 1.49) - 0.5) * 0.5,
          sx: 6.5 + hash01(s * 0.79 + 5) * 5.0,
          sy: 0.88 + hash01(s * 1.09 + 7) * 0.97,
          sz: 9.5 + hash01(s * 1.23 + 2) * 6.5,
          hex: dunePalette[Math.floor(hash01(s * 1.71 + 4) * dunePalette.length) % dunePalette.length],
        });
      }

      // Coastal restinga vegetation groundcover patches (2 per step + 1 deeper row in chicane)
      const vegCount = inChicane ? 3 : 2;
      for (let v = 0; v < vegCount; v++) {
        const sv = s + (v === 0 ? -5 : v === 1 ? 5 : 0);
        if (isInCrossStreetMouth(sv, 7.5, 'barra')) continue;
        const fv = sampleAt(sv);
        const vLat = -(inChicane
          ? Math.max(27.5, fv.wallHalfW + 15.0 + v * 17.5 + hash01(sv * 0.53 + v) * 14.0)
          : fv.wallHalfW + 9.5 + v * 16.0 + hash01(sv * 0.53 + v) * 14.0);
        barraLeftVeg.push({
          s: sv,
          x: fv.posX + fv.rightX * vLat,
          y: fv.posY - 0.16,
          z: fv.posZ + fv.rightZ * vLat,
          yaw: headingYawFromFrame(fv) + (hash01(sv * 0.91 + v) - 0.5) * 0.4,
          sx: 3.8 + hash01(sv * 0.73 + v) * 4.2,
          sz: 6.5 + hash01(sv * 1.17 + v) * 6.8,
          hex: leftVegPalette[Math.floor(hash01(sv * 1.47 + v) * leftVegPalette.length) % leftVegPalette.length],
        });
      }

      // Coastal restinga shrubs across dunes & open expanse (3 per step + 2 deeper in chicane)
      const shrubCount = inChicane ? 5 : 3;
      for (let b = 0; b < shrubCount; b++) {
        const sb = s + (b - 1.5) * 4.8 + (hash01(s * 0.61 + b * 19) - 0.5) * 2.8;
        if (isInCrossStreetMouth(sb, 4.5, 'barra')) continue;
        const fb = sampleAt(sb);
        const sLat = -(inChicane
          ? Math.max(27.5, fb.wallHalfW + 14.5 + b * 11.0 + hash01(sb * 0.47 + b) * 10.5)
          : fb.wallHalfW + 9.5 + b * 12.0 + hash01(sb * 0.47 + b) * 11.0);
        const sy = 0.55 + hash01(sb * 0.89 + b) * 0.85;
        barraLeftShrubs.push({
          s: sb,
          x: fb.posX + fb.rightX * sLat,
          y: fb.posY + sy * 0.24 - 0.14,
          z: fb.posZ + fb.rightZ * sLat,
          ry: hash01(sb * 2.13 + b) * Math.PI * 2,
          sx: 1.0 + hash01(sb * 0.71 + b) * 1.35,
          sy,
          sz: 1.0 + hash01(sb * 1.03 + b) * 1.35,
          hex: leftShrubPalette[Math.floor(hash01(sb * 1.63 + b) * leftShrubPalette.length) % leftShrubPalette.length],
        });
      }
    }

    const barraLeftDuneGeom = this.trackGeo(new THREE.IcosahedronGeometry(1.0, 0));
    const barraLeftDuneMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.0, flatShading: true })
    );
    const barraLeftVegMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.0, flatShading: true })
    );
    const barraLeftShrubMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.0, flatShading: true })
    );

    addSpatialInstancedChunks(
      barraLeftDunes,
      350,
      barraLeftDuneGeom,
      barraLeftDuneMat,
      (dn, inst, i) => {
        this.dummy.position.set(dn.x, dn.y, dn.z);
        this.dummy.rotation.set(0, dn.yaw, 0);
        this.dummy.scale.set(dn.sx, dn.sy, dn.sz);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(dn.hex);
        inst.setColorAt(i, this.tempColor);
      },
      { hasColor: true }
    );
    addSpatialInstancedChunks(
      barraLeftVeg,
      350,
      turfGeom,
      barraLeftVegMat,
      (vg, inst, i) => {
        this.dummy.position.set(vg.x, vg.y, vg.z);
        this.dummy.rotation.set(0, vg.yaw, 0);
        this.dummy.scale.set(vg.sx, 1, vg.sz);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(vg.hex);
        inst.setColorAt(i, this.tempColor);
      },
      { hasColor: true }
    );
    addSpatialInstancedChunks(
      barraLeftShrubs,
      350,
      restShrubGeom,
      barraLeftShrubMat,
      (sh, inst, i) => {
        this.dummy.position.set(sh.x, sh.y, sh.z);
        this.dummy.rotation.set(0, sh.ry, 0);
        this.dummy.scale.set(sh.sx, sh.sy, sh.sz);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(sh.hex);
        inst.setColorAt(i, this.tempColor);
      },
      { hasColor: true }
    );

    // 9c-quinquies. Real Barra / Praia da Reserva Restinga Landscaping (s = 5560..6880 m, chunked ~350 m InstancedMesh, roughness = 0.90, metalness = 0.0)
    //   +R Coastal Restinga (between cycleway & wide sand: lat = +(halfRoadW + 4.8..10.5 m), embedded at groundY - 0.18 m, natural beach-access gaps)
    //   -R Internal Expanse Restinga/Shrubs (s = 5580..6840 m, lat = -(halfRoadW + 4.5..26.0 m) + outer chicane backdrop, embedded at f.posY - 0.20 m)
    const barraCoastRestinga: Array<{
      s: number;
      x: number;
      y: number;
      z: number;
      ry: number;
      sx: number;
      sy: number;
      sz: number;
      hex: number;
    }> = [];
    const barraInnerRestinga: Array<{
      s: number;
      x: number;
      y: number;
      z: number;
      ry: number;
      sx: number;
      sy: number;
      sz: number;
      hex: number;
    }> = [];
    const coastRestingaPalette = [0x4a6b35, 0x567339, 0x3b5c31, 0x64783e, 0x2f542d];
    const innerRestingaPalette = [0x365f2e, 0x456e32, 0x2c522a, 0x587236, 0x3d6631];

    // +R Coastal Restinga patches (s = 5560..6880 m, step 18 m, 2 organic clumps/slot with periodic beach-access openings & >= 5.0 m clearance)
    let coastSlotIdx = 0;
    for (let s = 5560; s <= 6880; s += 18) {
      coastSlotIdx++;
      if (isNearTunnel(s, 24) || isOnBridge(s, 22)) continue;
      // Keep Barra Grass Chicane driving corridor (6120..6680 m) 100% open inside |lat| < 25.5 m
      if (s >= 6120 && s <= 6680) continue;
      // Leave natural periodic beach-access gaps (~20% of slots)
      if (coastSlotIdx % 5 === 3) continue;
      for (let t = 0; t < 2; t++) {
        const sR = s + (t === 0 ? -3.5 : 4.2) + (hash01(s * 0.71 + t * 13) - 0.5) * 2.2;
        if (sR < 5560 || sR > 6880 || (sR >= 6120 && sR <= 6680)) continue;
        const f = sampleAt(sR);
        const dLat = t === 0
          ? 5.3 + hash01(sR * 0.53) * 2.1 // inner band [5.3..7.4 m] strictly clear of cycleway outer edge (+2.43 m)
          : 7.4 + hash01(sR * 0.89 + 7) * 3.0; // sand-edge band [7.4..10.4 m]
        const latR = f.halfRoadW + dLat;
        const wx = f.posX + f.rightX * latR;
        const wz = f.posZ + f.rightZ * latR;
        let clear = true;
        for (let k = 0; k < barraUmbrellas.length && clear; k++) {
          const dx = wx - barraUmbrellas[k].x;
          const dz = wz - barraUmbrellas[k].z;
          if (dx * dx + dz * dz < 5.0 * 5.0) clear = false;
        }
        for (let k = 0; k < barraRusticKiosks.length && clear; k++) {
          const dx = wx - barraRusticKiosks[k].x;
          const dz = wz - barraRusticKiosks[k].z;
          if (dx * dx + dz * dz < 5.0 * 5.0) clear = false;
        }
        for (let k = 0; k < barraLifeguards.length && clear; k++) {
          const dx = wx - barraLifeguards[k].x;
          const dz = wz - barraLifeguards[k].z;
          if (dx * dx + dz * dz < 5.0 * 5.0) clear = false;
        }
        for (let k = 0; k < barraNets.length && clear; k++) {
          const dx = wx - barraNets[k].x;
          const dz = wz - barraNets[k].z;
          if (dx * dx + dz * dz < 5.0 * 5.0) clear = false;
        }
        if (!clear) continue;
        const groundY = sR >= 5625 ? getBarraSandY(f, dLat) : f.posY - 0.10;
        const width = t === 0
          ? 2.4 + hash01(sR * 1.13) * 1.4 // 2.4..3.8 m (inner edge >= halfRoadW + 3.4 m)
          : 3.1 + hash01(sR * 1.41 + 3) * 2.3; // 3.1..5.4 m
        const height = 0.55 + hash01(sR * 1.79 + t * 5) * 0.75; // 0.55..1.30 m
        barraCoastRestinga.push({
          s: sR,
          x: wx,
          y: groundY - 0.18,
          z: wz,
          ry: hash01(sR * 2.37 + t) * Math.PI * 2,
          sx: width,
          sy: height,
          sz: width * (0.85 + hash01(sR * 1.93 + t) * 0.35),
          hex: coastRestingaPalette[Math.floor(hash01(sR * 2.81 + t) * coastRestingaPalette.length) % coastRestingaPalette.length],
        });
      }
    }

    // -R Internal Expanse Restinga & Shrubs (s = 5580..6840 m, step 14 m, lat = -(halfRoadW + 4.5..26.0 m), clear of buildings, parking bays & chicane)
    for (let s = 5580; s <= 6840; s += 14) {
      if (isNearTunnel(s, 24) || isOnBridge(s, 22)) continue;
      const inChicane = s >= 6120 && s <= 6680;
      const bandCount = inChicane ? 2 : 3;
      for (let b = 0; b < bandCount; b++) {
        const sL = s + (b - 1) * 3.8 + (hash01(s * 0.67 + b * 17) - 0.5) * 2.6;
        if (sL < 5580 || sL > 6840) continue;
        const f = sampleAt(sL);
        const isChicL = sL >= 6120 && sL <= 6680;
        if (!isChicL && isInCrossStreetMouth(sL, 4.5, 'barra')) continue;
        let latL: number;
        if (isChicL) {
          // Outside |lat| >= 26.2 m so Barra Grass Chicane remains 100% open inside |lat| < 25.5 m
          latL = -(26.2 + b * 4.2 + hash01(sL * 0.91 + b) * 3.4);
        } else {
          const dLatBand = b === 0
            ? 5.2 + hash01(sL * 0.43) * 5.2 // 5.2..10.4 m
            : b === 1
              ? 11.0 + hash01(sL * 0.77 + 3) * 7.2 // 11.0..18.2 m
              : 18.6 + hash01(sL * 1.09 + 9) * 7.2; // 18.6..25.8 m (within 4.5..26.0 m)
          latL = -(f.halfRoadW + dLatBand);
        }
        const wx = f.posX + f.rightX * latL;
        const wz = f.posZ + f.rightZ * latL;
        let clear = true;
        // Skip Barra paved parking bays (barraBayStalls: 4.8 m x 7.86 m)
        for (let k = 0; k < barraBayStalls.length && clear; k++) {
          const dx = wx - barraBayStalls[k].paveX;
          const dz = wz - barraBayStalls[k].paveZ;
          if (dx * dx + dz * dz < 4.9 * 4.9) clear = false;
        }
        // Skip Barra condo building footprints with >= 4.0 m margin
        for (let k = 0; k < barraPlacements.length && clear; k++) {
          const bp = barraPlacements[k];
          const dx = wx - bp.x;
          const dz = wz - bp.z;
          const c = Math.cos(-bp.yaw);
          const sn = Math.sin(-bp.yaw);
          const lx = dx * c - dz * sn;
          const lz = dx * sn + dz * c;
          if (Math.abs(lx) < bp.w * 0.5 + 4.4 && Math.abs(lz) < bp.d * 0.5 + 4.4) clear = false;
        }
        if (!clear) continue;
        const width = 2.2 + hash01(sL * 1.27 + b) * 2.4;
        const height = 0.8 + hash01(sL * 1.61 + b * 7) * 1.4; // 0.8..2.2 m
        barraInnerRestinga.push({
          s: sL,
          x: wx,
          y: f.posY - 0.20,
          z: wz,
          ry: hash01(sL * 2.53 + b) * Math.PI * 2,
          sx: width,
          sy: height,
          sz: width * (0.82 + hash01(sL * 1.87 + b) * 0.36),
          hex: innerRestingaPalette[Math.floor(hash01(sL * 2.11 + b) * innerRestingaPalette.length) % innerRestingaPalette.length],
        });
      }
    }

    // Lightweight 2-lobe organic restinga clump geometry (40 tris vs 432 tris; bottom y = 0, top y = 1.0)
    const barraRestingaGeom = this.trackGeo(
      combineGeometries([
        { geom: new THREE.IcosahedronGeometry(0.52, 0).scale(1.06, 0.96, 1.0), x: -0.08, y: 0.48, z: -0.06 },
        { geom: new THREE.IcosahedronGeometry(0.42, 0).scale(1.08, 0.82, 0.98), x: 0.26, y: 0.35, z: 0.16 },
      ])
    );
    const barraCoastRestingaMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.90, metalness: 0.0, flatShading: true })
    );
    const barraInnerRestingaMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.90, metalness: 0.0, flatShading: true })
    );

    // Partition Barra coastal & internal restinga into ~350 m spatial chunks (4 chunks each across s = 5560..6880 m)
    addSpatialInstancedChunks(
      barraCoastRestinga,
      350,
      barraRestingaGeom,
      barraCoastRestingaMat,
      (cr, inst, i) => {
        this.dummy.position.set(cr.x, cr.y, cr.z);
        this.dummy.rotation.set(0, cr.ry, 0);
        this.dummy.scale.set(cr.sx, cr.sy, cr.sz);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(cr.hex);
        inst.setColorAt(i, this.tempColor);
      },
      { hasColor: true }
    );
    addSpatialInstancedChunks(
      barraInnerRestinga,
      350,
      barraRestingaGeom,
      barraInnerRestingaMat,
      (ir, inst, i) => {
        this.dummy.position.set(ir.x, ir.y, ir.z);
        this.dummy.rotation.set(0, ir.ry, 0);
        this.dummy.scale.set(ir.sx, ir.sy, ir.sz);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(ir.hex);
        inst.setColorAt(i, this.tempColor);
      },
      { hasColor: true }
    );

    // 9d. Tijuca Faceted Granite Rock Outcrops & Multi-Tone Layered Tropical Forest
    //     - Faceted low-poly rock blocks embedded on left slope & right talus (outside Mirante)
    //     - 3-tone natural canopy colors & varied heights
    //     - Selective left-upper canopy window (s ~ 2950..3650m) framing Cristo Redentor
    const rockPlacements: Array<{
      s: number;
      x: number;
      y: number;
      z: number;
      rx: number;
      ry: number;
      rz: number;
      sx: number;
      sy: number;
      sz: number;
      colorHex: number;
    }> = [];
    const rockPalette = [0x475569, 0x57534e, 0x4b5548];
    for (let s = 2780; s <= 5075; s += 13) {
      if (isNearTunnel(s, 38) || isOnBridge(s, 20)) continue;
      const f = sampleAt(s);
      const s2RidgeClimb = smoothstep(2785, 2920, s);
      const inS2 =
        smoothstep(RIO_SECTOR_1_END - 130, RIO_SECTOR_1_END + 130, s) *
        (1 - smoothstep(RIO_SECTOR_2_END - 140, RIO_SECTOR_2_END + 140, s));
      const sx = 1.6 + hash01(s * 0.43) * 1.9;
      const sy = 1.2 + hash01(s * 0.67) * 2.1;
      const sz = 1.8 + hash01(s * 0.89) * 2.2;
      // Strict bounding-radius clearance: every rock vertex stays strictly outside |lat| >= halfRoadW + 3.4 m!
      const rBound = 1.4 * Math.max(sx, sz);
      const rawDLatL = 3.0 + hash01(s * 0.31) * 3.8;
      const minAbsLatL = f.halfRoadW + 3.4 + rBound;
      const absLatL = Math.max(f.wallHalfW + rawDLatL, minAbsLatL);
      const dLatL = absLatL - f.wallHalfW;
      const latL = -absLatL;
      const slopeYLower = f.posY + 14.5 * inS2 * s2RidgeClimb * (dLatL / 48.0);
      rockPlacements.push({
        s,
        x: f.posX + f.rightX * latL,
        y: slopeYLower + sy * 0.32 - 0.55,
        z: f.posZ + f.rightZ * latL,
        rx: hash01(s * 1.1) * 0.5,
        ry: hash01(s * 1.7) * Math.PI * 2,
        rz: hash01(s * 2.3) * 0.4,
        sx,
        sy,
        sz,
        colorHex: rockPalette[Math.floor(hash01(s * 1.43) * rockPalette.length) % rockPalette.length],
      });

      // Embedded mid/upper granite outcrops breaking up the bare left slope on Tijuca climb (base buried in hill)
      if (s <= 4940 && Math.floor(s / 13) % 2 === 0) {
        const upSx = 2.6 + hash01(s * 1.23) * 2.8;
        const upSy = 2.0 + hash01(s * 1.67) * 2.2;
        const upSz = 2.8 + hash01(s * 1.91) * 2.6;
        const upRBound = 1.4 * Math.max(upSx, upSz);
        const rawDLatUp = 10.5 + hash01(s * 0.71) * 14.5;
        const absLatUp = Math.max(f.wallHalfW + rawDLatUp, f.halfRoadW + 3.8 + upRBound);
        const dLatUp = absLatUp - f.wallHalfW;
        const latUp = -absLatUp;
        const slopeYUp = f.posY + 14.5 * inS2 * s2RidgeClimb * (dLatUp / 48.0);
        rockPlacements.push({
          s,
          x: f.posX + f.rightX * latUp,
          y: slopeYUp - 0.65,
          z: f.posZ + f.rightZ * latUp,
          rx: hash01(s * 2.7) * 0.35,
          ry: hash01(s * 3.1) * Math.PI * 2,
          rz: hash01(s * 3.9) * 0.35,
          sx: upSx,
          sy: upSy,
          sz: upSz,
          colorHex: rockPalette[Math.floor(hash01(s * 2.89) * rockPalette.length) % rockPalette.length],
        });
      }

      // Strictly suppress right-side rocks across Open Right Cliff & Vista Chinesa (3810..4490 m) and enforce bounding clearance
      if (
        !f.openRightCliff &&
        f.miranteFactor < 0.08 &&
        (s < 3810 || s > 4490) &&
        Math.floor(s / 13) % 2 === 0
      ) {
        const rSx = sx * 0.9;
        const rSy = sy * 0.85;
        const rSz = sz * 0.9;
        const rRightBound = 1.4 * Math.max(rSx, rSz);
        const latR = Math.max(
          f.wallHalfW + 3.2 + hash01(s * 0.53) * 2.8,
          f.halfRoadW + 3.4 + rRightBound
        );
        rockPlacements.push({
          s,
          x: f.posX + f.rightX * latR,
          y: f.posY - 0.85,
          z: f.posZ + f.rightZ * latR,
          rx: hash01(s * 1.9) * 0.4,
          ry: hash01(s * 2.5) * Math.PI * 2,
          rz: hash01(s * 3.1) * 0.4,
          sx: rSx,
          sy: rSy,
          sz: rSz,
          colorHex: rockPalette[Math.floor(hash01(s * 2.17) * rockPalette.length) % rockPalette.length],
        });
      }
    }
    // Faceted low-poly granite outcrop (20 tris vs 36 tris), partitioned into ~350 m spatial chunks
    const slopeRockGeom = this.trackGeo(new THREE.IcosahedronGeometry(1.4, 0));
    const slopeRockMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0.04,
        flatShading: true,
      })
    );
    addSpatialInstancedChunks(
      rockPlacements,
      350,
      slopeRockGeom,
      slopeRockMat,
      (r, inst, i) => {
        this.dummy.position.set(r.x, r.y, r.z);
        this.dummy.rotation.set(r.rx, r.ry, r.rz);
        this.dummy.scale.set(r.sx, r.sy, r.sz);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(r.colorHex);
        inst.setColorAt(i, this.tempColor);
      },
      { hasColor: true, registerCanopyChunk: true }
    );

    // 9d-bis. Tijuca Multi-Silhouette Mata Atlântica Rainforest (3 silhouettes, 5 vibrant green tints)
    const tijucaPalette = [0x15803d, 0x22c55e, 0x65a30d, 0x10b981, 0x4d7c0f];
    const broadTrees: Array<{ s: number; x: number; y: number; z: number; rotY: number; sc: number; wAspect: number; hAspect: number; tint: number; upperTint: number; offX: number; offZ: number }> = [];
    const embaubaTrees: Array<{ s: number; x: number; y: number; z: number; rotY: number; sc: number; hAspect: number; tint: number; leanX: number; leanZ: number }> = [];
    const tijucaShrubs: Array<{ s: number; x: number; y: number; z: number; rotY: number; sc: number; tint: number }> = [];
    const tijucaSlopeCanopies: Array<{ s: number; x: number; y: number; z: number; rotY: number; sx: number; sy: number; sz: number; tint: number }> = [];

    // Vista Chinesa panoramic clearing window: [vcS - 65 m, vcS + 65 m] = [3915..4045 m] kept 100% unobstructed on +R
    const vcWindowStartS = 3980 - 65; // 3915 m
    const vcWindowEndS = 3980 + 65; // 4045 m

    for (let s = RIO_SECTOR_1_END - 60; s <= RIO_SECTOR_2_END + 60; s += 11) {
      if (isNearTunnel(s, 22) || isOnBridge(s, 18)) continue;
      const f = sampleAt(s);
      const edgeEnv =
        smoothstep(RIO_SECTOR_1_END - 60, RIO_SECTOR_1_END + 70, s) *
        (1 - smoothstep(RIO_SECTOR_2_END - 70, RIO_SECTOR_2_END + 60, s));
      if (edgeEnv < 0.15) continue;

      // Local orthonormal horizontal right vector R = normalize(T x U) with U = (0, 1, 0)
      const rHorizLen = Math.hypot(-f.tangentZ, f.tangentX) || 1;
      const rx = -f.tangentZ / rHorizLen;
      const rz = f.tangentX / rHorizLen;

      const s2RidgeClimb = smoothstep(2785, 2920, s);
      const inS2 =
        smoothstep(RIO_SECTOR_1_END - 130, RIO_SECTOR_1_END + 130, s) *
        (1 - smoothstep(RIO_SECTOR_2_END - 140, RIO_SECTOR_2_END + 140, s));

      // Selective upper-canopy sightline window on left during Tijuca climb (2950..3650m) for Cristo Redentor
      const cristoWindow =
        smoothstep(2930, 3030, s) * (1 - smoothstep(3550, 3660, s));

      // Strict touge clearance envelope: |lat| <= halfRoadW + 0.80 m must have vertical clearance >= 4.20 m above f.posY
      const clearRoadLat = f.halfRoadW + 0.85;
      const minClearCanopyY = f.posY + 4.45;

      for (let layer = 0; layer < 2; layer++) {
        if (layer === 1 && cristoWindow > 0.35) continue;
        const roll = hash01(s * 0.47 + layer * 13.7);
        const silType = roll < 0.48 ? 0 : roll < 0.78 ? 1 : 2; // 0: broad, 1: organic embaúba, 2: dense shrub
        const baseScale = 0.68 + hash01(s * 0.73 + layer * 19.1) * 0.94;
        const windowAtten = layer === 0 ? 1 - cristoWindow * 0.38 : 1;
        const sc = Math.max(0.58, baseScale * edgeEnv * windowAtten);
        const tint = tijucaPalette[Math.floor(hash01(s * 0.89 + layer) * tijucaPalette.length) % tijucaPalette.length];
        const upperTint = tijucaPalette[Math.floor(hash01(s * 1.31 + layer) * tijucaPalette.length) % tijucaPalette.length];

        if (silType === 0) {
          // Trunk strictly >= wallHalfW + 3.8 m (>= wallHalfW + 2.2 m); canopy bottom >= f.posY + 4.45 m if approaching road
          const dLatL = 3.8 + layer * 7.8 + hash01(s * 0.41 + layer) * 3.0;
          const latL = -(f.wallHalfW + dLatL);
          const yBase = f.posY - 0.35 + 14.5 * inS2 * s2RidgeClimb * (dLatL / 48.0);
          const wAspect = layer === 0 ? 0.84 + hash01(s * 0.59 + layer) * 0.28 : 0.90 + hash01(s * 0.59 + layer) * 0.38;
          const rawHAspect = 0.92 + hash01(s * 0.83 + layer) * 0.42;
          const canopyHorizR = 4.991 * sc * wAspect;
          const needsHighCrown = Math.abs(latL) - canopyHorizR < clearRoadLat;
          const hAspect = needsHighCrown
            ? Math.max(rawHAspect, (minClearCanopyY - yBase) / Math.max(0.35, 3.306 * sc))
            : rawHAspect;
          broadTrees.push({
            s,
            x: f.posX + rx * latL,
            y: yBase,
            z: f.posZ + rz * latL,
            rotY: hash01(s * 1.17 + layer) * Math.PI * 2,
            sc,
            wAspect,
            hAspect,
            tint,
            upperTint,
            // Lean upper canopy outward (-R) away from roadway corridor
            offX: -rx * (0.85 * sc),
            offZ: -rz * (0.85 * sc),
          });
        } else if (silType === 1) {
          const dLatL = 3.6 + layer * 7.8 + hash01(s * 0.41 + layer) * 3.0;
          const latL = -(f.wallHalfW + dLatL);
          const yBase = f.posY - 0.35 + 14.5 * inS2 * s2RidgeClimb * (dLatL / 48.0);
          const scEmb = sc * 1.05;
          const rawHAspect = 0.94 + hash01(s * 0.93 + layer) * 0.35;
          const embHorizR = 3.55 * scEmb;
          const needsHighCrown = Math.abs(latL) - embHorizR < clearRoadLat;
          const hAspect = needsHighCrown
            ? Math.max(rawHAspect, ((minClearCanopyY - yBase) / Math.max(0.35, scEmb) + 1.92) / 8.9)
            : rawHAspect;
          embaubaTrees.push({
            s,
            x: f.posX + rx * latL,
            y: yBase,
            z: f.posZ + rz * latL,
            rotY: hash01(s * 1.17 + layer) * Math.PI * 2,
            sc: scEmb,
            hAspect,
            tint,
            leanX: (hash01(s * 2.1 + layer) - 0.5) * 0.08,
            leanZ: (hash01(s * 3.7 + layer) - 0.5) * 0.08,
          });
        } else {
          // Low understory shrubs kept strictly clear of |lat| <= halfRoadW + 0.95 m (zero low foliage protruding over asphalt)
          const scShrub = Math.min(0.92, sc * 0.84);
          const shrubHorizR = 2.94 * scShrub;
          const minShrubDLat = Math.max(3.2, f.halfRoadW + 0.95 + shrubHorizR - f.wallHalfW);
          const dLatL = Math.max(minShrubDLat, 3.2 + layer * 7.8 + hash01(s * 0.41 + layer) * 3.0);
          const latL = -(f.wallHalfW + dLatL);
          const yBase = f.posY - 0.35 + 14.5 * inS2 * s2RidgeClimb * (dLatL / 48.0);
          tijucaShrubs.push({
            s,
            x: f.posX + rx * latL,
            y: yBase + 0.45,
            z: f.posZ + rz * latL,
            rotY: hash01(s * 1.63 + layer) * Math.PI * 2,
            sc: scShrub,
            tint,
          });
        }
      }

      // Layered tropical hillside foliage blanketing the rising left Tijuca slope (strictly clear of roadway corridor)
      if (!isNearTunnel(s, 45) && s >= 2795 && s <= 4960) {
        const tierCount = hash01(s * 0.41) > 0.48 ? 2 : 1;
        for (let tier = 0; tier < tierCount; tier++) {
          const hScale = (0.9 + hash01(s * 1.19 + tier * 11) * 0.72) * (1 - cristoWindow * 0.25);
          const wScale = 1.4 + hash01(s * 0.83 + tier * 29) * 1.15;
          const minDLatSlope = Math.max(9.5, f.halfRoadW + 1.0 + 4.45 * wScale - f.wallHalfW);
          const dLatSlope = Math.max(minDLatSlope, 9.5 + tier * 13.5 + hash01(s * 0.67 + tier * 17) * 7.5);
          const latSlope = -(f.wallHalfW + dLatSlope);
          const slopeY = f.posY + 14.5 * inS2 * s2RidgeClimb * (dLatSlope / 48.0);
          tijucaSlopeCanopies.push({
            s,
            x: f.posX + rx * latSlope,
            y: slopeY + 0.25 * hScale,
            z: f.posZ + rz * latSlope,
            rotY: hash01(s * 2.41 + tier * 13) * Math.PI * 2,
            sx: wScale,
            sy: hScale,
            sz: wScale * (0.85 + hash01(s * 1.51 + tier) * 0.35),
            tint: tijucaPalette[Math.floor(hash01(s * 1.77 + tier * 7) * tijucaPalette.length) % tijucaPalette.length],
          });
        }
      }

      if (f.miranteFactor < 0.16 && !(s >= vcWindowStartS && s <= vcWindowEndS) && s < 4820) {
        const rightFade = Math.min(1, (0.16 - f.miranteFactor) / 0.16) * edgeEnv;
        const rollR = hash01(s * 1.83);
        const silTypeR = rollR < 0.5 ? 0 : rollR < 0.75 ? 1 : 2;
        const sc = Math.max(0.62, (0.72 + hash01(s * 1.31) * 0.82) * rightFade);
        const tint = tijucaPalette[Math.floor(hash01(s * 2.11) * tijucaPalette.length) % tijucaPalette.length];
        const upperTint = tijucaPalette[Math.floor(hash01(s * 2.47) * tijucaPalette.length) % tijucaPalette.length];

        if (silTypeR === 0) {
          const latR = f.wallHalfW + 4.2 + hash01(s * 0.69) * 3.0;
          const wAspect = 0.86 + hash01(s * 0.97) * 0.30;
          const rawHAspect = 0.92 + hash01(s * 1.49) * 0.38;
          const yBaseR = f.posY - 1.35;
          const needsHighCrownR = latR - 4.991 * sc * wAspect < clearRoadLat;
          const hAspect = needsHighCrownR
            ? Math.max(rawHAspect, (minClearCanopyY - yBaseR) / Math.max(0.35, 3.306 * sc))
            : rawHAspect;
          broadTrees.push({
            s,
            x: f.posX + rx * latR,
            y: yBaseR,
            z: f.posZ + rz * latR,
            rotY: hash01(s * 1.73) * Math.PI * 2,
            sc,
            wAspect,
            hAspect,
            tint,
            upperTint,
            offX: rx * (0.85 * sc),
            offZ: rz * (0.85 * sc),
          });
        } else if (silTypeR === 1) {
          const latR = f.wallHalfW + 4.0 + hash01(s * 0.69) * 2.8;
          const scEmb = sc * 1.1;
          const yBaseR = f.posY - 1.35;
          const rawHAspect = 0.94 + hash01(s * 1.13) * 0.35;
          const needsHighCrownR = latR - 3.55 * scEmb < clearRoadLat;
          const hAspect = needsHighCrownR
            ? Math.max(rawHAspect, ((minClearCanopyY - yBaseR) / Math.max(0.35, scEmb) + 1.92) / 8.9)
            : rawHAspect;
          embaubaTrees.push({
            s,
            x: f.posX + rx * latR,
            y: yBaseR,
            z: f.posZ + rz * latR,
            rotY: hash01(s * 1.73) * Math.PI * 2,
            sc: scEmb,
            hAspect,
            tint,
            leanX: (hash01(s * 3.1) - 0.5) * 0.08,
            leanZ: (hash01(s * 4.7) - 0.5) * 0.08,
          });
        } else {
          const scShrub = Math.min(0.88, sc * 0.82);
          const minLatR = Math.max(f.wallHalfW + 3.0, f.halfRoadW + 0.95 + 2.94 * scShrub);
          const latR = Math.max(minLatR, f.wallHalfW + 3.0 + hash01(s * 0.69) * 2.8);
          tijucaShrubs.push({
            s,
            x: f.posX + rx * latR,
            y: f.posY - 0.7,
            z: f.posZ + rz * latR,
            rotY: hash01(s * 2.29) * Math.PI * 2,
            sc: scShrub,
            tint,
          });
        }
      }
    }

    // Mobile-budgeted low-poly forest trunks & canopies (10 tris trunk, 20 tris canopy lobes)
    const fTrunkGeom = this.trackGeo(new THREE.CylinderGeometry(0.3, 0.46, 6.4, 5, 1, true));
    fTrunkGeom.translate(0, 3.2, 0);
    const fTrunkMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x3b2718, roughness: 0.95, metalness: 0.02 })
    );
    const fCanopyGeom = this.trackGeo(new THREE.IcosahedronGeometry(3.5, 0));
    fCanopyGeom.scale(1.24, 0.85, 1.2);
    const distantSlopeCanopyGeom = this.trackGeo(new THREE.IcosahedronGeometry(3.5, 0));
    distantSlopeCanopyGeom.scale(1.26, 0.84, 1.22);
    const fCanopyMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.86,
        metalness: 0.02,
        emissive: 0x365314,
        emissiveIntensity: 0.12,
        flatShading: true,
      })
    );
    const fCanopyUpperGeom = this.trackGeo(new THREE.IcosahedronGeometry(2.6, 0));
    fCanopyUpperGeom.scale(1.15, 0.8, 1.1);
    const fCanopyUpperMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.82,
        metalness: 0.02,
        emissive: 0x365314,
        emissiveIntensity: 0.12,
        flatShading: true,
      })
    );

    // Helper: split large Sector 2 foliage instanced arrays into spatial chunks for tight frustum & bidirectional s-distance culling
    const addChunkedCanopyMeshes = (
      items: Array<{ s: number; x: number; y: number; z: number; rotY: number; sx: number; sy: number; sz: number; tint: number }>,
      chunkCount: number,
      geom: THREE.BufferGeometry,
      mat: THREE.Material
    ): void => {
      if (items.length === 0) return;
      const chunks = Math.max(1, Math.min(chunkCount, items.length));
      const chunkSize = Math.ceil(items.length / chunks);
      for (let c = 0; c < chunks; c++) {
        const start = c * chunkSize;
        const end = Math.min(items.length, start + chunkSize);
        const count = end - start;
        if (count <= 0) continue;
        const inst = new THREE.InstancedMesh(geom, mat, count);
        let minS = Infinity;
        let maxS = -Infinity;
        for (let i = 0; i < count; i++) {
          const item = items[start + i];
          if (item.s < minS) minS = item.s;
          if (item.s > maxS) maxS = item.s;
          this.dummy.position.set(item.x, item.y, item.z);
          this.dummy.rotation.set(0, item.rotY, 0);
          this.dummy.scale.set(item.sx, item.sy, item.sz);
          this.dummy.updateMatrix();
          inst.setMatrixAt(i, this.dummy.matrix);
          this.tempColor.setHex(item.tint);
          inst.setColorAt(i, this.tempColor);
        }
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.computeBoundingSphere();
        inst.frustumCulled = true;
        inst.castShadow = false;
        inst.receiveShadow = false;
        inst.matrixAutoUpdate = false;
        inst.updateMatrix();
        this.canopyChunks.push({
          mesh: inst,
          midS: (minS + maxS) * 0.5,
          halfSpanS: (maxS - minS) * 0.5,
        });
        this.group.add(inst);
      }
    };

    // Silhouette 1: Broad multi-tier canopy tree partitioned into ~350 m spatial chunks
    addSpatialInstancedChunks(
      broadTrees,
      350,
      fTrunkGeom,
      fTrunkMat,
      (t, inst, i) => {
        this.dummy.position.set(t.x, t.y, t.z);
        this.dummy.rotation.set(0, t.rotY, 0);
        this.dummy.scale.set(t.sc, t.sc * (1.05 * t.hAspect), t.sc);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      },
      { registerCanopyChunk: true }
    );
    addSpatialInstancedChunks(
      broadTrees,
      350,
      fCanopyGeom,
      fCanopyMat,
      (t, inst, i) => {
        this.dummy.position.set(t.x, t.y + 6.4 * t.sc * t.hAspect, t.z);
        this.dummy.rotation.set(0, t.rotY, 0);
        this.dummy.scale.set(t.sc * 1.15 * t.wAspect, t.sc * 1.04 * t.hAspect, t.sc * 1.15 * t.wAspect);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(t.tint);
        inst.setColorAt(i, this.tempColor);
      },
      { hasColor: true, registerCanopyChunk: true }
    );
    addSpatialInstancedChunks(
      broadTrees,
      350,
      fCanopyUpperGeom,
      fCanopyUpperMat,
      (t, inst, i) => {
        this.dummy.position.set(t.x + t.offX, t.y + 9.2 * t.sc * t.hAspect, t.z + t.offZ);
        this.dummy.rotation.set(0, t.rotY, 0);
        this.dummy.scale.set(t.sc * 1.04 * t.wAspect, t.sc * 0.92 * t.hAspect, t.sc * 1.04 * t.wAspect);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(t.upperTint);
        inst.setColorAt(i, this.tempColor);
      },
      { hasColor: true, registerCanopyChunk: true }
    );

    // Silhouette 2: Tall slender native Embaúba with low-poly 2-lobe asymmetric faceted organic canopy (40 tris vs 60 tris, 30 tris trunk vs 60 tris)
    const embTrunkGeom = this.trackGeo(new THREE.CylinderGeometry(0.16, 0.28, 9.2, 5, 3, true));
    const embTrunkPos = embTrunkGeom.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < embTrunkPos.count; i++) {
      const y = embTrunkPos.getY(i) + 4.6;
      const t = y / 9.2;
      embTrunkPos.setX(i, embTrunkPos.getX(i) + Math.sin(t * Math.PI * 0.85) * 0.42);
      embTrunkPos.setY(i, y);
    }
    embTrunkGeom.computeVertexNormals();

    const embLobeA = new THREE.IcosahedronGeometry(2.55, 0);
    embLobeA.scale(1.24, 0.84, 1.12);
    embLobeA.rotateY(0.4);
    const embLobeB = new THREE.IcosahedronGeometry(2.05, 0);
    embLobeB.scale(1.16, 0.86, 1.22);
    embLobeB.rotateZ(0.28);
    const embCanopyGeom = this.trackGeo(
      combineGeometries([
        { geom: embLobeA, x: 0.48, y: 0.0, z: -0.22 },
        { geom: embLobeB, x: -1.35, y: 0.68, z: 0.82 },
      ])
    );
    embCanopyGeom.computeVertexNormals();

    addSpatialInstancedChunks(
      embaubaTrees,
      350,
      embTrunkGeom,
      fTrunkMat,
      (e, inst, i) => {
        this.dummy.position.set(e.x, e.y, e.z);
        this.dummy.rotation.set(e.leanX, e.rotY, e.leanZ);
        this.dummy.scale.set(e.sc, e.sc * e.hAspect, e.sc);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      },
      { registerCanopyChunk: true }
    );
    addSpatialInstancedChunks(
      embaubaTrees,
      350,
      embCanopyGeom,
      fCanopyMat,
      (e, inst, i) => {
        this.dummy.position.set(e.x, e.y + 8.9 * e.sc * e.hAspect, e.z);
        this.dummy.rotation.set(e.leanX * 0.5, e.rotY, e.leanZ * 0.5);
        this.dummy.scale.set(e.sc * 1.05, e.sc * 0.96, e.sc * 1.05);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(e.tint);
        inst.setColorAt(i, this.tempColor);
      },
      { hasColor: true, registerCanopyChunk: true }
    );

    // Silhouette 3: Dense lower understory shrub & fern cluster hugging slopes, partitioned into ~350 m spatial chunks
    const tijucaShrubGeom = this.trackGeo(new THREE.IcosahedronGeometry(2.1, 0));
    tijucaShrubGeom.scale(1.4, 0.75, 1.35);
    addSpatialInstancedChunks(
      tijucaShrubs,
      350,
      tijucaShrubGeom,
      fCanopyMat,
      (sh, inst, i) => {
        this.dummy.position.set(sh.x, sh.y, sh.z);
        this.dummy.rotation.set(0, sh.rotY, 0);
        this.dummy.scale.set(sh.sc, sh.sc, sh.sc);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(sh.tint);
        inst.setColorAt(i, this.tempColor);
      },
      { hasColor: true, registerCanopyChunk: true }
    );

    // Layered hillside canopy clusters split into 6 spatial chunks (~360 m each) along s for tight frustum culling
    addChunkedCanopyMeshes(tijucaSlopeCanopies, 6, distantSlopeCanopyGeom, fCanopyMat);

    // 9d-bis2. Cortina Touge de Mata Atlântica (+R precipício / lado mar) contra "mar colado no guard-rail"
    //          Cobre toda a Serra fora da janela panorâmica da Vista Chinesa [3915..4045 m] e fora de túneis/ponte.
    //          Camada 1 (borda do precipício): lat = +(wallHalfW + 3.2..7.5 m), base = f.posY - 8.5..-4.5 m, topo copa = f.posY + 3.0..8.5 m
    //          Camada 2 (encosta profunda):    lat = +(wallHalfW + 8.0..18.0 m), y = f.posY - 14.0..-7.0 m, raio copa = 4.0..7.0 m
    const tougePalette = [0x1e4d26, 0x265e2d, 0x2d6a32, 0x356928, 0x1b4322, 0x3c6e2f];
    const tougeTrunkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3b2a1c,
        roughness: 0.92,
        metalness: 0.0,
      })
    );
    const tougeL1CanopyMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.88,
        metalness: 0.0,
        flatShading: true,
      })
    );
    const tougeL2CanopyMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.90,
        metalness: 0.0,
        flatShading: true,
      })
    );

    // Unit-height tapered trunk (10 tris vs 24 tris) + full 2-lobe unit-radius Mata Atlântica canopy (40 tris vs 60 tris, max X/Z ~ 1.0, Y ~ ±0.82)
    const tougeL1TrunkGeom = this.trackGeo(new THREE.CylinderGeometry(0.28, 0.52, 1.0, 5, 1, true));
    tougeL1TrunkGeom.translate(0, 0.5, 0);
    const tL1A = new THREE.IcosahedronGeometry(0.86, 0);
    tL1A.scale(1.02, 0.96, 1.02);
    const tL1B = new THREE.IcosahedronGeometry(0.62, 0);
    tL1B.scale(0.98, 0.90, 1.05);
    const tougeL1CanopyGeom = this.trackGeo(
      combineGeometries([
        { geom: tL1A, x: 0.14, y: 0.04, z: 0.12 },
        { geom: tL1B, x: -0.36, y: -0.22, z: -0.28 },
      ])
    );
    tougeL1CanopyGeom.computeVertexNormals();

    // Cascading deep-slope 2-lobe canopy mass normalized to ~1.0 unit radius (40 tris vs 60 tris)
    const tL2A = new THREE.IcosahedronGeometry(0.90, 0);
    tL2A.scale(1.06, 0.86, 1.04);
    const tL2B = new THREE.IcosahedronGeometry(0.66, 0);
    tL2B.scale(1.02, 0.82, 0.98);
    const tougeL2CanopyGeom = this.trackGeo(
      combineGeometries([
        { geom: tL2A, x: 0.12, y: 0.06, z: 0.10 },
        { geom: tL2B, x: -0.34, y: -0.14, z: -0.26 },
      ])
    );
    tougeL2CanopyGeom.computeVertexNormals();

    const tougeLayer1: Array<{
      s: number;
      x: number;
      baseY: number;
      trunkH: number;
      canopyY: number;
      z: number;
      yaw: number;
      trunkRad: number;
      canopyR: number;
      canopyHalfH: number;
      canopyLen: number;
      tint: number;
    }> = [];
    for (let s = 2772; s <= 5070; s += 10.5) {
      if (isNearTunnel(s, 28) || isOnBridge(s, 24)) continue;
      if (s >= vcWindowStartS && s <= vcWindowEndS) continue;

      // Progressive Barra dive opening on +R for s = 4780..5067 m (100% closed touge wall up to s = 4780 m)
      const tOpen = smoothstep(4780, 5040, s);
      if (s >= 4860) {
        const openIdx = Math.round((s - 4866.5) / 10.5);
        // Gradually thin density: skip 1/2 in first half, keep 1/3 in final descent toward Ponte da Barra
        if (openIdx < 10 ? openIdx % 2 === 1 : openIdx % 3 !== 0) continue;
      }

      const f = sampleAt(s);
      const rLen = Math.hypot(-f.tangentZ, f.tangentX) || 1;
      const rx = -f.tangentZ / rLen;
      const rz = f.tangentX / rLen;
      const yaw = headingYawFromFrame(f);

      const lat = f.wallHalfW + 3.2 + hash01(s * 0.61) * 4.3; // +(wallHalfW + 3.2..7.5 m)
      const baseY = f.posY - (4.5 + hash01(s * 0.83) * 4.0); // f.posY - 8.5..-4.5 m
      const rawPeakAbove = 3.0 + hash01(s * 1.27) * 5.5; // +3.0..+8.5 m (100% closed up to s = 4780 m)
      const tLow = smoothstep(4780, 4920, s); // reaches 1.000 at s = 4920 m
      const targetOpenPeak = 1.45 - 2.65 * smoothstep(4920, 5040, s) - hash01(s * 1.27) * 0.65; // <= +1.45 m for s >= 4920 m
      const peakAbove = rawPeakAbove * (1 - tLow) + targetOpenPeak * tLow;
      const peakY = f.posY + peakAbove;
      const rawCanopyR = (3.4 + hash01(s * 1.49) * 1.7) * (1 - tOpen * 0.28);
      // Lateral crown radius strictly outside guard-rail (+wallHalfW + 0.30 m); longitudinal length fills gaps seamlessly
      const canopyR = Math.max(2.15, Math.min(rawCanopyR, lat - f.wallHalfW - 0.30));
      const canopyLen = Math.max(canopyR * 1.22, (5.55 + hash01(s * 2.03) * 0.95) * (1 - tOpen * 0.25));
      const canopyHalfH = Math.max(1.65, Math.min(4.9, (peakY - (f.posY - 1.15 - 2.6 * tOpen)) * 0.58));
      const canopyY = peakY - canopyHalfH * 0.82;
      const trunkH = Math.max(2.2, canopyY + 0.55 - baseY);
      const trunkRad = (0.88 + hash01(s * 1.91) * 0.42) * (1 - tOpen * 0.25);
      const tint = tougePalette[Math.floor(hash01(s * 1.71) * tougePalette.length) % tougePalette.length];

      tougeLayer1.push({
        s,
        x: f.posX + rx * lat,
        baseY,
        trunkH,
        canopyY,
        z: f.posZ + rz * lat,
        yaw,
        trunkRad,
        canopyR,
        canopyHalfH,
        canopyLen,
        tint,
      });
    }

    // Partition Touge Layer 1 trunks & canopies into ~350 m spatial chunks with bidirectional s-distance culling
    addSpatialInstancedChunks(
      tougeLayer1,
      350,
      tougeL1TrunkGeom,
      tougeTrunkMat,
      (t, inst, i) => {
        this.dummy.position.set(t.x, t.baseY, t.z);
        this.dummy.rotation.set(0, t.yaw, 0);
        this.dummy.scale.set(t.trunkRad, t.trunkH, t.trunkRad);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      },
      { registerCanopyChunk: true }
    );
    addSpatialInstancedChunks(
      tougeLayer1,
      350,
      tougeL1CanopyGeom,
      tougeL1CanopyMat,
      (t, inst, i) => {
        this.dummy.position.set(t.x, t.canopyY, t.z);
        this.dummy.rotation.set(0, t.yaw, 0);
        this.dummy.scale.set(t.canopyR, t.canopyHalfH, t.canopyLen);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(t.tint);
        inst.setColorAt(i, this.tempColor);
      },
      { hasColor: true, registerCanopyChunk: true }
    );

    // Camada 2 (encosta profunda): massas densas descendo o talude em +(wallHalfW + 8.0..18.0 m), y = f.posY - 14.0..-7.0 m, raio = 4.4..7.4 m
    const tougeL2Canopies: Array<{
      s: number;
      x: number;
      y: number;
      z: number;
      rotY: number;
      sx: number;
      sy: number;
      sz: number;
      tint: number;
    }> = [];
    for (let s = 2774; s <= 5068; s += 14.5) {
      if (isNearTunnel(s, 28) || isOnBridge(s, 24)) continue;
      if (s >= vcWindowStartS && s <= vcWindowEndS) continue;
      const f = sampleAt(s);
      const rLen = Math.hypot(-f.tangentZ, f.tangentX) || 1;
      const rx = -f.tangentZ / rLen;
      const rz = f.tangentX / rLen;
      const tOpenL2 = smoothstep(4780, 5040, s);

      for (let row = 0; row < 2; row++) {
        const lat =
          row === 0
            ? f.wallHalfW + 8.0 + hash01(s * 0.73) * 4.8 // +(wallHalfW + 8.0..12.8 m)
            : f.wallHalfW + 12.8 + hash01(s * 0.91 + 7) * 5.2; // +(wallHalfW + 12.8..18.0 m)
        const dropY =
          row === 0
            ? 7.0 + hash01(s * 1.13) * 3.5 // f.posY - 10.5..-7.0 m
            : 10.5 + hash01(s * 1.43 + 11) * 3.5; // f.posY - 14.0..-10.5 m
        const rad =
          (row === 0
            ? 4.4 + hash01(s * 1.61) * 2.4 // 4.4..6.8 m
            : 5.0 + hash01(s * 1.87 + 5) * 2.4) * // 5.0..7.4 m
          (1 - tOpenL2 * 0.22);
        const syL2 = rad * (0.86 + hash01(s * 1.29 + row * 13) * 0.24) * (1 - tOpenL2 * 0.20);
        const rawCy = Math.max(OCEAN_Y + 0.6, f.posY - dropY);
        // Keep deep-slope greenery strictly below deck horizon during final Barra dive opening (s >= 4780 m)
        const cy = tOpenL2 > 0 ? Math.min(rawCy, f.posY - 1.1 - syL2 * 0.86) : rawCy;
        tougeL2Canopies.push({
          s,
          x: f.posX + rx * lat,
          y: cy,
          z: f.posZ + rz * lat,
          rotY: hash01(s * 2.33 + row * 17) * Math.PI * 2,
          sx: rad,
          sy: syL2,
          sz: rad * (0.98 + hash01(s * 1.57 + row * 19) * 0.16),
          tint: tougePalette[Math.floor(hash01(s * 2.11 + row * 9) * tougePalette.length) % tougePalette.length],
        });
      }
    }
    addChunkedCanopyMeshes(tougeL2Canopies, 7, tougeL2CanopyGeom, tougeL2CanopyMat);

    // 9d-ter. Vista Chinesa Oriental Belvedere & Live Paved Cliff Patio at Mirante (s = 3980 m, outer right cliff)
    // Offset lat = +(wallHalfW + 12.6) = +18.55 m (strictly >= halfRoadW + 4.0 m = 8.30 m); base embedded at patioY - 0.15 m
    const fVC = sampleAt(3980);
    const vcAnchorGroup = new THREE.Group();
    orientObjectToFrame(vcAnchorGroup, fVC);
    const vcOffsetX = fVC.wallHalfW + 12.6;

    const vcStoneMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x9ea4ab, roughness: 0.86, metalness: 0.0, flatShading: true })
    );
    const vcTerraceMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x8d949c, roughness: 0.86, metalness: 0.0 })
    );
    const vcRedColMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xa82420, roughness: 0.55, metalness: 0.05 })
    );
    const vcRailMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xd8d2c7, roughness: 0.82, metalness: 0.0 })
    );
    const vcRoofMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2f5c4a,
        roughness: 0.65,
        metalness: 0.06,
        flatShading: true,
        side: THREE.DoubleSide,
      })
    );
    const vcLanternDarkMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x272e38, roughness: 0.78, metalness: 0.05 })
    );
    const vcGoldMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xc7a24b, roughness: 0.38, metalness: 0.60 })
    );

    // Helper: curved 8-sided Oriental pagoda roof with concave sweep and upturned flying corners
    const createCurvedPagodaRoofGeometry = (
      rBottom: number,
      rTop: number,
      height: number,
      eaveCurl: number
    ): THREE.BufferGeometry => {
      const sides = 8;
      const rings = 5;
      const subPerSide = 2; // Corner + midpoint per octagon side so corners curl gracefully upward
      const ringPts = sides * subPerSide;
      const vertCount = (rings + 1) * ringPts;
      const pos = new Float32Array(vertCount * 3);
      for (let ri = 0; ri <= rings; ri++) {
        const t = ri / rings; // 0 = outer eave, 1 = upper ridge
        const rMid = rBottom + (rTop - rBottom) * Math.pow(t, 0.88);
        const yBase = height * Math.pow(t, 1.55);
        const curlWeight = Math.pow(1 - t, 2.2);
        for (let k = 0; k < ringPts; k++) {
          const isCorner = k % subPerSide === 0;
          const sideIdx = Math.floor(k / subPerSide);
          const a0 = (sideIdx / sides) * Math.PI * 2 + Math.PI / 8;
          const a1 = ((sideIdx + 1) / sides) * Math.PI * 2 + Math.PI / 8;
          const x0 = Math.cos(a0) * rMid;
          const z0 = Math.sin(a0) * rMid;
          const x1 = Math.cos(a1) * rMid;
          const z1 = Math.sin(a1) * rMid;
          const px = isCorner ? x0 * (1 + 0.06 * curlWeight) : (x0 + x1) * 0.5;
          const pz = isCorner ? z0 * (1 + 0.06 * curlWeight) : (z0 + z1) * 0.5;
          const py = yBase + (isCorner ? eaveCurl * curlWeight : -eaveCurl * 0.14 * curlWeight);
          const idx = (ri * ringPts + k) * 3;
          pos[idx] = px;
          pos[idx + 1] = py;
          pos[idx + 2] = pz;
        }
      }
      const indices = new Uint32Array(rings * ringPts * 6);
      let ptr = 0;
      for (let ri = 0; ri < rings; ri++) {
        const r0 = ri * ringPts;
        const r1 = r0 + ringPts;
        for (let k = 0; k < ringPts; k++) {
          const kNext = (k + 1) % ringPts;
          const a0 = r0 + k;
          const b0 = r0 + kNext;
          const a1 = r1 + k;
          const b1 = r1 + kNext;
          indices[ptr++] = a0;
          indices[ptr++] = a1;
          indices[ptr++] = b0;
          indices[ptr++] = b0;
          indices[ptr++] = a1;
          indices[ptr++] = b1;
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setIndex(new THREE.BufferAttribute(indices, 1));
      g.computeVertexNormals();
      return this.trackGeo(g);
    };

    const vcGroup = new THREE.Group();
    vcGroup.position.set(vcOffsetX, -0.06, 0);

    // Cliff retaining plinth (buried deep down to local y = -16.1 m) & paved stone terrace (top at patioY = +0.16 m)
    const vcPlinth = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(11.6, 14.8, 16.0, 8)), vcStoneMat);
    vcPlinth.position.set(0, -8.1, 0);
    const vcPatioFloor = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(11.4, 11.6, 0.36, 8)), vcTerraceMat);
    vcPatioFloor.position.set(0, -0.02, 0);
    // Flush stone apron top at local y = +0.16 m (matching vcPatioFloor top exactly; zero floating car tires)
    const vcApproachApron = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(12.2, 0.42, 18.6)), vcTerraceMat);
    vcApproachApron.position.set(-6.6, -0.05, 0);

    // Front ocean-facing (+R) octagonal stone balustrade integrated with the 3 benches
    const vcRailPostGeom = this.trackGeo(new THREE.BoxGeometry(0.32, 0.95, 0.32));
    const vcRailBeamGeom = this.trackGeo(new THREE.BoxGeometry(0.24, 0.16, 8.2));
    const vcRailSillGeom = this.trackGeo(new THREE.BoxGeometry(0.26, 0.24, 8.2));
    for (let seg = -2; seg <= 2; seg++) {
      const ang = (seg / 8) * Math.PI * 2;
      const rEdge = 10.6;
      const px = Math.cos(ang) * rEdge;
      const pz = Math.sin(ang) * rEdge;
      const post = new THREE.Mesh(vcRailPostGeom, vcStoneMat);
      post.position.set(px, 0.56, pz);
      vcGroup.add(post);

      if (seg < 2) {
        const angNext = ((seg + 1) / 8) * Math.PI * 2;
        const midX = (px + Math.cos(angNext) * rEdge) * 0.5;
        const midZ = (pz + Math.sin(angNext) * rEdge) * 0.5;
        const ry = -((ang + angNext) * 0.5);
        const rail = new THREE.Mesh(vcRailBeamGeom, vcStoneMat);
        rail.position.set(midX, 0.94, midZ);
        rail.rotation.y = ry;
        const sill = new THREE.Mesh(vcRailSillGeom, vcStoneMat);
        sill.position.set(midX, 0.26, midZ);
        sill.rotation.y = ry;
        vcGroup.add(rail, sill);
      }
    }

    // 2-stepped octagonal gray stone pavilion plinth embedded at patioY - 0.15 m = +0.01 m (radius ~4.4 m, visible h = 0.65 m)
    const vcBase1 = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(4.4, 4.75, 0.45, 8)), vcStoneMat);
    vcBase1.rotation.y = Math.PI / 8;
    vcBase1.position.set(0, 0.235, 0);
    const vcBase2 = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(3.95, 4.25, 0.35, 8)), vcStoneMat);
    vcBase2.rotation.y = Math.PI / 8;
    vcBase2.position.set(0, 0.635, 0);

    // 8 Red-lacquered columns (#a82420, ring radius = 3.50 m, height = 3.40 m) + openwork low pavilion railing
    const vcColGeom = this.trackGeo(new THREE.CylinderGeometry(0.17, 0.21, 3.40, 8));
    const vcColFootGeom = this.trackGeo(new THREE.BoxGeometry(0.42, 0.24, 0.42));
    const vcPavRailTopGeom = this.trackGeo(new THREE.BoxGeometry(2.68, 0.12, 0.14));
    const vcPavRailBarGeom = this.trackGeo(new THREE.BoxGeometry(2.68, 0.08, 0.10));
    const vcPavBalusterGeom = this.trackGeo(new THREE.BoxGeometry(0.08, 0.68, 0.08));
    const vcColRingR = 3.50;
    const vcFloorTopY = 0.81;

    for (let c = 0; c < 8; c++) {
      const a = (c / 8) * Math.PI * 2 + Math.PI / 8;
      const cx = Math.cos(a) * vcColRingR;
      const cz = Math.sin(a) * vcColRingR;
      const foot = new THREE.Mesh(vcColFootGeom, vcStoneMat);
      foot.position.set(cx, vcFloorTopY + 0.12, cz);
      foot.rotation.y = -a;
      const col = new THREE.Mesh(vcColGeom, vcRedColMat);
      col.position.set(cx, vcFloorTopY + 1.70, cz);
      vcGroup.add(foot, col);

      // Openwork low balustrade between columns (leave the 2 road-facing -X entrance bays c=3,4 open)
      const aNext = ((c + 1) / 8) * Math.PI * 2 + Math.PI / 8;
      const midAng = (a + aNext) * 0.5;
      if (Math.cos(midAng) > -0.78) {
        const mx = (cx + Math.cos(aNext) * vcColRingR) * 0.5;
        const mz = (cz + Math.sin(aNext) * vcColRingR) * 0.5;
        const bayRy = -(midAng + Math.PI * 0.5);
        const bayGroup = new THREE.Group();
        bayGroup.position.set(mx, vcFloorTopY, mz);
        bayGroup.rotation.y = bayRy;
        const topRail = new THREE.Mesh(vcPavRailTopGeom, vcRedColMat);
        topRail.position.set(0, 0.82, 0);
        const lowBar = new THREE.Mesh(vcPavRailBarGeom, vcRailMat);
        lowBar.position.set(0, 0.18, 0);
        bayGroup.add(topRail, lowBar);
        for (const bx of [-0.95, -0.32, 0.32, 0.95]) {
          const bal = new THREE.Mesh(vcPavBalusterGeom, vcRailMat);
          bal.position.set(bx, 0.48, 0);
          bayGroup.add(bal);
        }
        vcGroup.add(bayGroup);
      }
    }

    // Red-lacquered frieze ring & Double Curved Jade-Green Pagoda Roof (#2f5c4a) + Clerestory Lanternim + Gold Pinnacle
    const vcFriezeLower = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(3.78, 3.72, 0.34, 8)), vcRedColMat);
    vcFriezeLower.rotation.y = Math.PI / 8;
    vcFriezeLower.position.set(0, vcFloorTopY + 3.48, 0);

    const vcRoofLower = new THREE.Mesh(createCurvedPagodaRoofGeometry(5.45, 2.35, 1.65, 0.46), vcRoofMat);
    vcRoofLower.position.set(0, vcFloorTopY + 3.60, 0);

    const vcLanternFrame = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(2.30, 2.38, 1.05, 8)), vcRedColMat);
    vcLanternFrame.rotation.y = Math.PI / 8;
    vcLanternFrame.position.set(0, vcFloorTopY + 5.68, 0);
    const vcLanternPane = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(2.36, 2.40, 0.62, 8)), vcLanternDarkMat);
    vcLanternPane.rotation.y = Math.PI / 8;
    vcLanternPane.position.set(0, vcFloorTopY + 5.68, 0);

    const vcRoofUpper = new THREE.Mesh(createCurvedPagodaRoofGeometry(3.75, 0.28, 1.55, 0.36), vcRoofMat);
    vcRoofUpper.position.set(0, vcFloorTopY + 6.18, 0);

    const vcGoldCollar = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.32, 0.48, 0.24, 8)), vcGoldMat);
    vcGoldCollar.position.set(0, vcFloorTopY + 7.78, 0);
    const vcSpire = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.06, 0.22, 1.15, 8)), vcGoldMat);
    vcSpire.position.set(0, vcFloorTopY + 8.42, 0);
    const vcFinial = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.22, 8, 6)), vcGoldMat);
    vcFinial.position.set(0, vcFloorTopY + 9.05, 0);

    // Live tourist patio details: 2 parked cars on stone apron (with glass & wheels) + 3 benches parallel to ocean balustrade facing +R
    const vcCarWhiteMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.42, metalness: 0.35 })
    );
    const vcCarBlueMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.42, metalness: 0.38 })
    );
    const vcParkedSedan = new THREE.Mesh(parkedSedanGeom, vcCarWhiteMat);
    vcParkedSedan.add(
      new THREE.Mesh(parkedSedanGlassGeom, parkedGlassMat),
      new THREE.Mesh(parkedSedanWheelsGeom, parkedWheelMat),
      new THREE.Mesh(parkedSedanRimsGeom, parkedRimMat),
      new THREE.Mesh(parkedSedanHeadGeom, parkedHeadlightMat),
      new THREE.Mesh(parkedSedanTailGeom, parkedTaillightMat)
    );
    // Both tourist vehicles pulled deep inside the belvedere patio: lat = +(wallHalfW + 8.40) = +14.35 m (halfRoadW + 10.05 m >= halfRoadW + 1.6 m),
    // strictly parallel to local tangent T with tires seated flush at patioTopY = +0.16 m
    vcParkedSedan.position.set(-4.2, 0.16, -6.2);
    vcParkedSedan.rotation.y = Math.PI;
    const vcParkedSuv = new THREE.Mesh(parkedSuvGeom, vcCarBlueMat);
    vcParkedSuv.add(
      new THREE.Mesh(parkedSuvGlassGeom, parkedGlassMat),
      new THREE.Mesh(parkedSuvWheelsGeom, parkedWheelMat),
      new THREE.Mesh(parkedSuvRimsGeom, parkedRimMat),
      new THREE.Mesh(parkedSuvHeadGeom, parkedHeadlightMat),
      new THREE.Mesh(parkedSuvTailGeom, parkedTaillightMat)
    );
    vcParkedSuv.position.set(-4.2, 0.16, 6.2);
    vcParkedSuv.rotation.y = Math.PI;

    // Bench local front = +Z; in vcGroup local +X = +R (ocean) -> ry = Math.PI * 0.5 faces strictly +R
    const vcBenchCoords = [
      { x: 8.4, z: -4.2, ry: Math.PI * 0.5 },
      { x: 8.4, z: 0.0, ry: Math.PI * 0.5 },
      { x: 8.4, z: 4.2, ry: Math.PI * 0.5 },
    ];
    for (let bi = 0; bi < vcBenchCoords.length; bi++) {
      const bc = vcBenchCoords[bi];
      const benchWood = new THREE.Mesh(benchWoodGeom, benchWoodMat);
      benchWood.position.set(bc.x, 0.16, bc.z);
      benchWood.rotation.y = bc.ry;
      const benchLegs = new THREE.Mesh(benchConcreteGeom, benchConcreteMat);
      benchLegs.position.set(bc.x, 0.16, bc.z);
      benchLegs.rotation.y = bc.ry;
      vcGroup.add(benchWood, benchLegs);
    }

    vcGroup.add(
      vcPlinth,
      vcPatioFloor,
      vcApproachApron,
      vcBase1,
      vcBase2,
      vcFriezeLower,
      vcRoofLower,
      vcLanternFrame,
      vcLanternPane,
      vcRoofUpper,
      vcGoldCollar,
      vcSpire,
      vcFinial,
      vcParkedSedan,
      vcParkedSuv
    );
    vcAnchorGroup.add(vcGroup);
    vcAnchorGroup.traverse((obj) => {
      obj.castShadow = false;
      obj.receiveShadow = false;
    });
    this.group.add(vcAnchorGroup);

    // 9d-quater. Sector-2 Cascading Rainforest Canopies grounded directly on the Continental Heightfield
    //            (Legacy mirSkirtMesh & leftMtnMesh removed to eliminate z-fighting with rioContinentalTerrain)
    const mirSkirtStartRing = Math.round(2785 / WORLD_STEP_M);
    const mirSkirtEndRing = Math.round(5145 / WORLD_STEP_M);
    const mirSkirtRings = mirSkirtEndRing - mirSkirtStartRing + 1;

    // Helper: depress any distant lowland vertex cleanly below OCEAN_Y if it approaches another track sector
    const depressNearOtherTrack = (wx: number, wz: number, rawY: number, selfRing: number): number => {
      let minD2 = Infinity;
      for (let j = 0; j < WORLD_SEGMENTS; j += 8) {
        const ringDelta = Math.min(Math.abs(j - selfRing), WORLD_SEGMENTS - Math.abs(j - selfRing));
        if (ringDelta < 45) continue;
        const tf = frames[j];
        const dx = wx - tf.posX;
        const dz = wz - tf.posZ;
        const d2 = dx * dx + dz * dz;
        if (d2 < minD2) minD2 = d2;
      }
      if (minD2 < 52 * 52) {
        const d = Math.sqrt(minD2);
        const keep = smoothstep(24, 52, d);
        return rawY * keep + -18.0 * (1 - keep);
      }
      return rawY;
    };

    const mirForestClusters: Array<{
      s: number;
      x: number;
      y: number;
      z: number;
      rotY: number;
      sx: number;
      sy: number;
      sz: number;
      tint: number;
    }> = [];

    for (let li = 0; li < mirSkirtRings; li++) {
      const globalRing = mirSkirtStartRing + li;
      const f = frames[globalRing];
      const endFade = smoothstep(0, 18, li) * smoothstep(0, 26, mirSkirtRings - 1 - li);

      // Cascading forest canopy clusters embedded into the continental heightfield right slope
      if (li % 7 === 0 && endFade > 0.45 && f.s >= 3320 && f.s <= 4880) {
        const tierCount = 3;
        for (let t = 0; t < tierCount; t++) {
          const frac = (t + 0.3 + hash01(f.s * 0.53 + t * 19) * 0.42) / tierCount;
          const latC = f.wallHalfW + 19.0 + frac * 84.0;
          const cx = f.posX + f.rightX * latC;
          const cz = f.posZ + f.rightZ * latC;
          const slopeYAtLat = depressNearOtherTrack(
            cx,
            cz,
            continentalTerrain.sampleHeight(cx, cz),
            globalRing
          );
          const scW = 1.85 + hash01(f.s * 0.79 + t * 11) * 1.5;
          const scH = 0.96 + hash01(f.s * 1.13 + t * 7) * 0.72;
          // Embed base firmly into continental slope while keeping canopy tops strictly below Mirante sightline (f.posY - 2.0 m)
          const clampedY = Math.min(f.posY - 2.0 - scH * 2.6, slopeYAtLat + scH * 0.12);
          if (clampedY < -0.25) continue;
          mirForestClusters.push({
            s: f.s,
            x: cx,
            y: clampedY,
            z: cz,
            rotY: hash01(f.s * 1.91 + t * 23) * Math.PI * 2,
            sx: scW,
            sy: scH,
            sz: scW * (0.88 + hash01(f.s * 2.23 + t) * 0.28),
            tint: tijucaPalette[Math.floor(hash01(f.s * 1.47 + t * 17) * tijucaPalette.length) % tijucaPalette.length],
          });
        }
      }
    }

    // Split distant Mirante cascading forest canopies into 5 spatial frustum-culled chunks (20 tris/canopy)
    addChunkedCanopyMeshes(mirForestClusters, 5, distantSlopeCanopyGeom, fCanopyMat);

    // Distant Zona Sul / São Conrado continuous coastal terrain base + grounded architectural neighborhood below Tijuca ridge
    // 1. Solid continuous Serra-foothill-to-coastland base with organic undulating shoreline & altitude haze (zero straight cut over water)
    const evalDistantCoastWave = (sVal: number): number =>
      Math.sin(sVal * 0.0145 + 0.4) * 24.0 +
      Math.cos(sVal * 0.034 - 0.9) * 14.0 +
      Math.sin(sVal * 0.071 + 1.7) * 7.5;

    const dcStartRing = Math.round(3540 / WORLD_STEP_M);
    const dcEndRing = Math.round(4590 / WORLD_STEP_M);
    const dcStep = 2; // 6 m longitudinal step for smooth organic coves with minimal vertices
    const dcRingIndices: number[] = [];
    for (let r = dcStartRing; r <= dcEndRing; r += dcStep) {
      dcRingIndices.push(r);
    }
    if (dcRingIndices[dcRingIndices.length - 1] !== dcEndRing) {
      dcRingIndices.push(dcEndRing);
    }
    const dcRows = dcRingIndices.length;
    const dcCols = 6;
    const dcPos = new Float32Array(dcRows * dcCols * 3);
    const dcCol = new Float32Array(dcRows * dcCols * 3);
    const dcMinFloorY = OCEAN_Y - 17.0; // -18.35 m (<= OCEAN_Y - 15 m = -16.35 m)
    const dcEdgeDropY = OCEAN_Y - 16.5; // -17.85 m (<= OCEAN_Y - 15 m = -16.35 m)
    for (let ri = 0; ri < dcRows; ri++) {
      const globalRing = dcRingIndices[ri];
      const f = frames[globalRing];
      const endFade = smoothstep(0, 12, ri) * smoothstep(0, 12, dcRows - 1 - ri);
      const coastWave = evalDistantCoastWave(f.s) * endFade;
      const foothillJoinY = Math.min(4.2, Math.max(0.9, f.posY * 0.14));
      const lats = [
        f.wallHalfW + 96.0,
        f.wallHalfW + 132.0,
        f.wallHalfW + 190.0 + coastWave * 0.25,
        f.wallHalfW + 236.0 + coastWave * 0.85,
        f.wallHalfW + 266.0 + coastWave * 1.0,
        f.wallHalfW + 306.0 + coastWave * 1.12,
      ];
      const rawYs = [
        foothillJoinY * endFade + dcEdgeDropY * (1 - endFade),
        0.50 * endFade + dcEdgeDropY * (1 - endFade),
        0.55 * endFade + dcEdgeDropY * (1 - endFade),
        0.28 * endFade + dcEdgeDropY * (1 - endFade),
        (OCEAN_Y + 0.22) * endFade + dcEdgeDropY * (1 - endFade),
        dcEdgeDropY,
      ];
      const rBase = ri * dcCols;
      for (let k = 0; k < dcCols; k++) {
        const p = (rBase + k) * 3;
        const vx = f.posX + f.rightX * lats[k];
        const vz = f.posZ + f.rightZ * lats[k];
        const vy = Math.max(dcMinFloorY, depressNearOtherTrack(vx, vz, rawYs[k], globalRing));
        dcPos[p] = vx;
        dcPos[p + 1] = vy;
        dcPos[p + 2] = vz;
        const vShade = 0.88 + hash01(f.s * 0.29 + k * 17) * 0.18;
        if (k === 0) {
          // Rainforest foothill transition seamlessly meeting the Tijuca slope (city -> encosta)
          dcCol[p] = 0.15 * vShade;
          dcCol[p + 1] = 0.34 * vShade;
          dcCol[p + 2] = 0.16 * vShade;
        } else if (k === 1) {
          // Inner park & tree belt bordering the grounded lowland urban terrace
          dcCol[p] = 0.24 * vShade;
          dcCol[p + 1] = 0.42 * vShade;
          dcCol[p + 2] = 0.23 * vShade;
        } else if (k === 2) {
          // Grounded matte lowland urban earth/pavement terrace
          dcCol[p] = 0.42 * vShade;
          dcCol[p + 1] = 0.43 * vShade;
          dcCol[p + 2] = 0.40 * vShade;
        } else if (k === 3) {
          // Coastal restinga green-olive belt softening urban perimeter
          dcCol[p] = 0.26 * vShade;
          dcCol[p + 1] = 0.41 * vShade;
          dcCol[p + 2] = 0.25 * vShade;
        } else if (k === 4) {
          // Soft damp sand & shoreline cove blending naturally into waterline
          dcCol[p] = 0.54 * vShade;
          dcCol[p + 1] = 0.52 * vShade;
          dcCol[p + 2] = 0.41 * vShade;
        } else {
          // Shallow submerged seabed sloping gently into the bay
          dcCol[p] = 0.16 * vShade;
          dcCol[p + 1] = 0.36 * vShade;
          dcCol[p + 2] = 0.42 * vShade;
        }
      }
    }
    const dcIdx = new Uint32Array((dcRows - 1) * (dcCols - 1) * 6);
    let dcPtr = 0;
    for (let ri = 0; ri < dcRows - 1; ri++) {
      const r0 = ri * dcCols;
      const r1 = r0 + dcCols;
      for (let k = 0; k < dcCols - 1; k++) {
        const a0 = r0 + k;
        const b0 = a0 + 1;
        const a1 = r1 + k;
        const b1 = a1 + 1;
        dcIdx[dcPtr++] = a0;
        dcIdx[dcPtr++] = b0;
        dcIdx[dcPtr++] = a1;
        dcIdx[dcPtr++] = b0;
        dcIdx[dcPtr++] = b1;
        dcIdx[dcPtr++] = a1;
      }
    }
    const distantCityGroundGeom = new THREE.BufferGeometry();
    distantCityGroundGeom.setAttribute('position', new THREE.BufferAttribute(dcPos, 3));
    distantCityGroundGeom.setAttribute('color', new THREE.BufferAttribute(dcCol, 3));
    distantCityGroundGeom.setIndex(new THREE.BufferAttribute(dcIdx, 1));
    distantCityGroundGeom.computeVertexNormals();
    const distantCityGroundMat = this.trackMat(
      applyHorizonFog(
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.92,
          metalness: 0.0,
          flatShading: true,
          side: THREE.DoubleSide,
          fog: true,
        }),
        0.34,
        0.78
      )
    );
    const distantCityGroundMesh = new THREE.Mesh(
      this.trackGeo(distantCityGroundGeom),
      distantCityGroundMat
    );
    distantCityGroundMesh.castShadow = false;
    distantCityGroundMesh.receiveShadow = false;
    distantCityGroundMesh.matrixAutoUpdate = false;
    distantCityGroundMesh.updateMatrix();
    this.group.add(distantCityGroundMesh);

    // 1b. Organic coastal vegetation / restinga fringe hugging the undulating distant shoreline (fuses city -> green coast -> water)
    const dcCoastVegPalette = [0x2a542c, 0x356132, 0x3f6b36, 0x264b29, 0x4b6e3b];
    const dcCoastVegList: Array<{
      s: number;
      x: number;
      y: number;
      z: number;
      rotY: number;
      sx: number;
      sy: number;
      sz: number;
      tint: number;
    }> = [];
    for (let s = 3570; s <= 4560; s += 16) {
      const f = sampleAt(s);
      const endFade = smoothstep(3540, 3620, s) * (1 - smoothstep(4510, 4590, s));
      if (endFade < 0.25) continue;
      const coastWave = evalDistantCoastWave(f.s) * endFade;
      const rLen = Math.hypot(-f.tangentZ, f.tangentX) || 1;
      const rx = -f.tangentZ / rLen;
      const rz = f.tangentX / rLen;
      for (let c = 0; c < 2; c++) {
        const latVeg = f.wallHalfW + 224.0 + coastWave * 0.84 + c * 15.0 + (hash01(s * 0.67 + c * 19) - 0.5) * 11.0;
        const wx = f.posX + rx * latVeg;
        const wz = f.posZ + rz * latVeg;
        const wRad = (5.4 + hash01(s * 1.17 + c * 11) * 5.2) * endFade;
        const hRad = (2.6 + hash01(s * 1.63 + c * 7) * 3.1) * endFade;
        dcCoastVegList.push({
          s,
          x: wx,
          y: -0.35 + hRad * 0.35, // base buried below shoreline terrain (zero floating)
          z: wz,
          rotY: hash01(s * 2.41 + c * 13) * Math.PI * 2,
          sx: wRad,
          sy: hRad,
          sz: wRad * (0.85 + hash01(s * 1.91 + c * 5) * 0.35),
          tint: dcCoastVegPalette[Math.floor(hash01(s * 2.71 + c * 3) * dcCoastVegPalette.length) % dcCoastVegPalette.length],
        });
      }
    }
    const dcCoastVegMat = this.trackMat(
      applyHorizonFog(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.90,
          metalness: 0.0,
          flatShading: true,
          fog: true,
        }),
        0.34,
        0.78
      )
    );
    addSpatialInstancedChunks(
      dcCoastVegList,
      350,
      tougeL2CanopyGeom,
      dcCoastVegMat,
      (v, inst, i) => {
        this.dummy.position.set(v.x, v.y, v.z);
        this.dummy.rotation.set(0, v.rotY, 0);
        this.dummy.scale.set(v.sx, v.sy, v.sz);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(v.tint);
        inst.setColorAt(i, this.tempColor);
      },
      { hasColor: true, registerCanopyChunk: true }
    );

    // 2. Grounded low-to-mid-rise neighborhood strictly seated on the solid peninsula (inland of organic shoreline + altitude haze)
    const distantCityBlocks: Array<{
      x: number;
      y: number;
      z: number;
      yaw: number;
      w: number;
      h: number;
      d: number;
      hex: number;
    }> = [];
    const distantCityPalette = [0xd6d1c8, 0xcad3dc, 0xd8cab7, 0xbec7cf, 0xc9c0b4];
    const isClearOfAllTrack = (wx: number, wz: number, minDistM: number): boolean => {
      const minD2 = minDistM * minDistM;
      for (let i = 0; i < WORLD_SEGMENTS; i += 8) {
        const tf = frames[i];
        const dx = wx - tf.posX;
        const dz = wz - tf.posZ;
        if (dx * dx + dz * dz < minD2) return false;
      }
      return true;
    };
    for (let s = 3620; s <= 4510; s += 34) {
      const ringIdx = Math.round(s / WORLD_STEP_M);
      const f = sampleAt(s);
      const yaw = headingYawFromFrame(f);
      const endFade = smoothstep(3540, 3620, s) * (1 - smoothstep(4510, 4590, s));
      const maxInlandLat = f.wallHalfW + 216.0 + evalDistantCoastWave(f.s) * endFade * 0.72;
      for (let row = 0; row < 3; row++) {
        // Organic street/plaza breaks (~30% empty slots) strictly inland of the undulating shoreline
        if (hash01(s * 0.71 + row * 13) < 0.30) continue;
        const latCity = f.wallHalfW + 148.0 + row * 28.0 + hash01(s * 0.43 + row * 17) * 14.0;
        if (latCity > maxInlandLat) continue;
        const wx = f.posX + f.rightX * latCity;
        const wz = f.posZ + f.rightZ * latCity;
        if (!isClearOfAllTrack(wx, wz, 130)) continue;
        // Verify solid peninsula support at center + outer footprint margins (zero edge overhang over sea)
        const groundCenter = depressNearOtherTrack(wx, wz, 0.40, ringIdx);
        const groundOut = depressNearOtherTrack(wx + f.rightX * 14, wz + f.rightZ * 14, 0.40, ringIdx);
        const groundIn = depressNearOtherTrack(wx - f.rightX * 14, wz - f.rightZ * 14, 0.40, ringIdx);
        if (groundCenter < 0.20 || groundOut < 0.20 || groundIn < 0.20) continue;
        const bw = 9.0 + hash01(s * 0.67 + row * 11) * 9.5;
        const bd = 9.0 + hash01(s * 0.89 + row * 19) * 10.0;
        const bh = 8.0 + hash01(s * 1.23 + row * 29) * 14.5; // proportional 8..22.5 m coastal towers
        distantCityBlocks.push({
          x: wx,
          y: -1.8 + bh * 0.5, // buried ~2.25 m inside the y = +0.50..+0.55 m peninsula (zero floating!)
          z: wz,
          yaw: yaw + (hash01(s * 1.51 + row) - 0.5) * 0.28,
          w: bw,
          h: bh,
          d: bd,
          hex: distantCityPalette[Math.floor(hash01(s * 2.11 + row * 7) * distantCityPalette.length) % distantCityPalette.length],
        });
      }
    }
    const distantCityMat = this.trackMat(
      applyHorizonFog(
        new THREE.MeshStandardMaterial({
          map: zonaSulTex.map,
          color: 0xffffff,
          roughness: 0.90,
          metalness: 0.0,
          fog: true,
        }),
        0.34,
        0.78
      )
    );
    const distantCityInst = new THREE.InstancedMesh(
      bldgGeom,
      distantCityMat,
      Math.max(1, distantCityBlocks.length)
    );
    for (let i = 0; i < distantCityBlocks.length; i++) {
      const cb = distantCityBlocks[i];
      this.dummy.position.set(cb.x, cb.y, cb.z);
      this.dummy.rotation.set(0, cb.yaw, 0);
      this.dummy.scale.set(cb.w, cb.h, cb.d);
      this.dummy.updateMatrix();
      distantCityInst.setMatrixAt(i, this.dummy.matrix);
      this.tempColor.setHex(cb.hex);
      distantCityInst.setColorAt(i, this.tempColor);
    }
    distantCityInst.visible = distantCityBlocks.length > 0;
    distantCityInst.instanceMatrix.needsUpdate = true;
    if (distantCityInst.instanceColor) distantCityInst.instanceColor.needsUpdate = true;
    distantCityInst.computeBoundingSphere();
    distantCityInst.frustumCulled = true;
    distantCityInst.castShadow = false;
    distantCityInst.receiveShadow = false;
    distantCityInst.matrixAutoUpdate = false;
    distantCityInst.updateMatrix();
    this.group.add(distantCityInst);

    // 9e. Street & Mountain Lamp Posts around the full 7,500m loop (using pre-computed lampPlacements)
    const poleGeom = this.trackGeo(new THREE.CylinderGeometry(0.09, 0.14, 7.2, 6));
    poleGeom.translate(0, 3.6, 0);
    const poleMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.52 })
    );
    const glowGeom = this.trackGeo(new THREE.SphereGeometry(0.42, 8, 6));
    addSpatialInstancedChunks(
      lampPlacements,
      400,
      poleGeom,
      poleMat,
      (l, inst, i) => {
        this.dummy.position.set(l.px, l.py, l.pz);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      },
      { registerCanopyChunk: true }
    );
    addSpatialInstancedChunks(
      lampPlacements,
      400,
      glowGeom,
      this.lampGlowMat,
      (l, inst, i) => {
        this.dummy.position.set(l.gx, l.gy, l.gz);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      },
      { registerCanopyChunk: true }
    );

    // 9f. Arcade Yellow/Black Chevron Curve Warning Signs (outer edge of sharp & medium-tight curves)
    //     - Realistically scaled: ~1.35m W x 0.95m H, eye-level center height ~1.65m
    //     - Placed exclusively on OUTER edge of curves where |curvature| >= 0.0095 rad/m
    //     - Spacing: 15m in hairpins (|k| >= 0.017), 20m in standard curves
    //     - Strict exclusion zones: tunnels (±30m), bridge, Crest 1 (3520±95m), Crest 2 (4680±95m),
    //       Mirante right cliff, and inside cut of Barra grass chicane
    const chevRightPlacements: Array<{ s: number; x: number; y: number; z: number; yaw: number }> = [];
    const chevLeftPlacements: Array<{ s: number; x: number; y: number; z: number; yaw: number }> = [];
    const allChevronPlacements: Array<{ s: number; x: number; y: number; z: number; yaw: number }> = [];
    let lastChevronS = -100;
    for (let s = 120; s < RIO_SPLINE_LENGTH_METERS - 120; s += 2) {
      if (isNearTunnel(s, 30)) continue;
      if (isOnBridge(s, 24)) continue;
      // Jump crest exclusions (±95m around apex)
      if (s >= 3520 - 95 && s <= 3520 + 95) continue;
      if (s >= 4680 - 95 && s <= 4680 + 95) continue;

      const f = sampleAt(s);
      const absCurv = Math.abs(f.curvature);
      if (absCurv < 0.0095) continue;

      const isRightTurn = f.curvature > 0;
      const side = isRightTurn ? -1 : 1;

      // Open Right Cliff & Mirante scenic precipice (ZERO right-side chevrons in 3810..4490 m!)
      if (
        side > 0 &&
        (f.openRightCliff ||
          f.miranteFactor > 0.04 ||
          (s >= 3810 && s <= 4490) ||
          (s >= RIO_MIRANTE_START - 25 && s <= RIO_MIRANTE_END + 25))
      ) {
        continue;
      }

      // Barra Grass Chicane: exclude signs on the inside cut
      if (s >= 6150 && s <= 6650 && side < 0) continue;

      const minStep = absCurv >= 0.017 ? 15 : 20;
      if (s - lastChevronS < minStep) continue;
      lastChevronS = s;

      const lat = side * (f.wallHalfW + 0.65);
      const item = {
        s,
        x: f.posX + f.rightX * lat,
        y: f.posY,
        z: f.posZ + f.rightZ * lat,
        yaw: headingYawFromFrame(f) + side * 0.16,
      };
      allChevronPlacements.push(item);
      if (isRightTurn) {
        chevRightPlacements.push(item);
      } else {
        chevLeftPlacements.push(item);
      }
    }

    const chevRightTex = this.trackTex(createChevronSignTexture('right'));
    const chevLeftTex = this.trackTex(createChevronSignTexture('left'));
    const chevRightMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: chevRightTex,
        emissiveMap: chevRightTex,
        emissive: 0xfacc15,
        emissiveIntensity: 0.34,
        roughness: 0.45,
        metalness: 0.12,
      })
    );
    const chevLeftMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: chevLeftTex,
        emissiveMap: chevLeftTex,
        emissive: 0xfacc15,
        emissiveIntensity: 0.34,
        roughness: 0.45,
        metalness: 0.12,
      })
    );
    const chevBackGeom = this.trackGeo(new THREE.BoxGeometry(1.37, 0.97, 0.06));
    const chevFaceGeom = this.trackGeo(new THREE.PlaneGeometry(1.35, 0.95));
    const chevPostGeom = this.trackGeo(new THREE.CylinderGeometry(0.045, 0.06, 1.75, 6));
    chevPostGeom.translate(0, 0.875, 0);

    addSpatialInstancedChunks(
      allChevronPlacements,
      400,
      chevPostGeom,
      poleMat,
      (c, inst, i) => {
        this.dummy.position.set(c.x, c.y - 0.05, c.z);
        this.dummy.rotation.set(0, c.yaw, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      },
      { registerCanopyChunk: true }
    );
    addSpatialInstancedChunks(
      allChevronPlacements,
      400,
      chevBackGeom,
      poleMat,
      (c, inst, i) => {
        this.dummy.position.set(c.x, c.y + 1.65, c.z);
        this.dummy.rotation.set(0, c.yaw, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      },
      { registerCanopyChunk: true }
    );
    const fillChevronFace = (
      c: { x: number; y: number; z: number; yaw: number },
      inst: THREE.InstancedMesh,
      i: number
    ) => {
      const sinY = Math.sin(c.yaw);
      const cosY = Math.cos(c.yaw);
      // Front face (+Z in local frame -> points toward oncoming driver!)
      this.dummy.position.set(c.x + sinY * 0.04, c.y + 1.65, c.z + cosY * 0.04);
      this.dummy.rotation.set(0, c.yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      inst.setMatrixAt(i, this.dummy.matrix);
    };
    addSpatialInstancedChunks(chevRightPlacements, 400, chevFaceGeom, chevRightMat, fillChevronFace, {
      registerCanopyChunk: true,
    });
    addSpatialInstancedChunks(chevLeftPlacements, 400, chevFaceGeom, chevLeftMat, fillChevronFace, {
      registerCanopyChunk: true,
    });

    // 9f-bis. "FIM DE PISTA DUPLA / ESTREITAMENTO" Highway Warning Sign at s = 2760 m (ahead of Serra narrowing 2770..2850 m)
    const fNarrowSign = sampleAt(2760);
    const narrowSignGroup = new THREE.Group();
    const nsLat = fNarrowSign.wallHalfW + 1.65;
    narrowSignGroup.position.set(
      fNarrowSign.posX + fNarrowSign.rightX * nsLat,
      fNarrowSign.posY - 0.08,
      fNarrowSign.posZ + fNarrowSign.rightZ * nsLat
    );
    narrowSignGroup.rotation.y = headingYawFromFrame(fNarrowSign) - 0.14;
    const narrowSignTex = this.trackTex(createNarrowingRoadSignTexture());
    const narrowSignMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: narrowSignTex,
        emissiveMap: narrowSignTex,
        emissive: 0xfacc15,
        emissiveIntensity: 0.28,
        roughness: 0.46,
        metalness: 0.08,
      })
    );
    const nsPostGeom = this.trackGeo(new THREE.CylinderGeometry(0.06, 0.075, 2.75, 6));
    const nsPostL = new THREE.Mesh(nsPostGeom, poleMat);
    nsPostL.position.set(-0.72, 1.375, 0);
    const nsPostR = new THREE.Mesh(nsPostGeom, poleMat);
    nsPostR.position.set(0.72, 1.375, 0);
    const nsBack = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.38, 1.78, 0.08)), poleMat);
    nsBack.position.set(0, 2.45, 0);
    const nsFace = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(2.32, 1.72)), narrowSignMat);
    nsFace.position.set(0, 2.45, 0.05);
    narrowSignGroup.add(nsPostL, nsPostR, nsBack, nsFace);
    narrowSignGroup.traverse((obj) => {
      obj.castShadow = false;
      obj.receiveShadow = false;
    });
    this.group.add(narrowSignGroup);

    // 9g. 7 Illuminated Arcade Urban Billboards (Outdoors) along open avenues & tunnel approaches
    const bbRioTurboTex = this.trackTex(createBillboardRioTurboTexture());
    const bbBarraTex = this.trackTex(createBillboardBarraSunsetTexture());
    const bbCopaTex = this.trackTex(createBillboardCopaGPTexture());

    const bbConfigs: Array<{ s: number; side: -1 | 1; latPad: number; style: 'turbo' | 'barra' | 'copa' }> = [
      { s: 190, side: -1, latPad: 6.4, style: 'copa' },
      { s: 1020, side: -1, latPad: 6.4, style: 'turbo' },
      { s: 1860, side: -1, latPad: 6.4, style: 'copa' },
      { s: 2385, side: -1, latPad: 6.8, style: 'turbo' },
      { s: 5620, side: -1, latPad: 6.6, style: 'barra' },
      { s: 6020, side: 1, latPad: 7.2, style: 'turbo' },
      { s: 6860, side: -1, latPad: 6.8, style: 'barra' },
    ];

    const bbFrameGeom = this.trackGeo(createBillboardFrameGeometry());
    const bbLightBarGeom = this.trackGeo(new THREE.BoxGeometry(8.8, 0.09, 0.16));
    const bbPanelGeom = this.trackGeo(new THREE.PlaneGeometry(9.2, 4.6));
    const bbFrameMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.48, metalness: 0.65 })
    );
    const makeBillboardMat = (tex: THREE.CanvasTexture): THREE.MeshStandardMaterial =>
      this.trackMat(
        new THREE.MeshStandardMaterial({
          map: tex,
          emissiveMap: tex,
          emissive: 0xffffff,
          emissiveIntensity: 0.42,
          roughness: 0.42,
          metalness: 0.08,
        })
      );

    const bbFrameInst = new THREE.InstancedMesh(bbFrameGeom, bbFrameMat, bbConfigs.length);
    const bbLightInst = new THREE.InstancedMesh(bbLightBarGeom, this.lampGlowMat, bbConfigs.length);
    const turboBoards: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    const barraBoards: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    const copaBoards: Array<{ x: number; y: number; z: number; yaw: number }> = [];

    for (let i = 0; i < bbConfigs.length; i++) {
      const cfg = bbConfigs[i];
      const f = sampleAt(cfg.s);
      const lat = cfg.side * (f.wallHalfW + cfg.latPad);
      const x = f.posX + f.rightX * lat;
      const y = f.posY - 0.15;
      const z = f.posZ + f.rightZ * lat;
      const yaw = headingYawFromFrame(f) - cfg.side * 0.24;

      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(0, yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      bbFrameInst.setMatrixAt(i, this.dummy.matrix);

      const sinY = Math.sin(yaw);
      const cosY = Math.cos(yaw);
      this.dummy.position.set(x + sinY * 0.62, y + 11.29, z + cosY * 0.62);
      this.dummy.updateMatrix();
      bbLightInst.setMatrixAt(i, this.dummy.matrix);

      const panelPos = { x: x + sinY * 0.15, y: y + 8.8, z: z + cosY * 0.15, yaw };
      if (cfg.style === 'turbo') turboBoards.push(panelPos);
      else if (cfg.style === 'barra') barraBoards.push(panelPos);
      else copaBoards.push(panelPos);
    }
    bbFrameInst.instanceMatrix.needsUpdate = true;
    bbLightInst.instanceMatrix.needsUpdate = true;

    const buildBillboardPanelInst = (
      list: Array<{ x: number; y: number; z: number; yaw: number }>,
      tex: THREE.CanvasTexture
    ): THREE.InstancedMesh => {
      const inst = new THREE.InstancedMesh(bbPanelGeom, makeBillboardMat(tex), Math.max(1, list.length));
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        this.dummy.position.set(b.x, b.y, b.z);
        this.dummy.rotation.set(0, b.yaw, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      }
      inst.visible = list.length > 0;
      inst.instanceMatrix.needsUpdate = true;
      return inst;
    };

    this.group.add(
      bbFrameInst,
      bbLightInst,
      buildBillboardPanelInst(turboBoards, bbRioTurboTex),
      buildBillboardPanelInst(barraBoards, bbBarraTex),
      buildBillboardPanelInst(copaBoards, bbCopaTex)
    );

    // ------------------------------------------------------------------------
    // 10. TWO ARCHITECTURAL 3D TUNNELS WITH ROCKY MOUNTAIN SHELLS & AMBER LIGHTS
    //     - Tunnel 1: 2440..2740 m (300 m, Zona Sul -> Tijuca climb)
    //     - Tunnel 2: 6930..7210 m (280 m, Barra -> sunlit Copacabana finish)
    //     - Crown clearance >= 8.5 m; zero terrain/prop clipping
    // ------------------------------------------------------------------------
    const tunnelTex = this.trackTex(createTunnelConcreteTexture());
    const tunnelInnerMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: tunnelTex,
        color: 0xd0d6dd,
        roughness: 0.88,
        metalness: 0.0,
        emissive: 0x454d58,
        emissiveIntensity: 0.36,
      })
    );
    const tunnelSealMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2c333d,
        roughness: 0.90,
        metalness: 0.0,
        side: THREE.DoubleSide,
      })
    );
    const muralTex = this.trackTex(createCariocaMuralTexture());
    const muralMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: muralTex,
        roughness: 0.62,
        metalness: 0.08,
        emissive: 0x334155,
        emissiveIntensity: 0.22,
      })
    );
    const tunnelPortalMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd6cfc5,
        roughness: 0.72,
        metalness: 0.08,
      })
    );
    const markerMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xfacc15,
        emissiveIntensity: 1.8,
        roughness: 0.3,
      })
    );
    const tunnelRibMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x626b75,
        roughness: 0.88,
        metalness: 0.0,
        emissive: 0x262c34,
        emissiveIntensity: 0.18,
      })
    );
    const tunnelRockMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.0,
        emissive: 0x1f242a,
        emissiveIntensity: 0.14,
        flatShading: true,
      })
    );
    const portalOutcropMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.90,
        metalness: 0.0,
        emissive: 0x262a2f,
        emissiveIntensity: 0.18,
        flatShading: true,
      })
    );
    const portalOutcropGeom = this.trackGeo(new THREE.IcosahedronGeometry(1.0, 0));
    const portalOutcrops: Array<{
      x: number;
      y: number;
      z: number;
      sx: number;
      sy: number;
      sz: number;
      rx: number;
      ry: number;
      rz: number;
      hex: number;
    }> = [];
    const reflectorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfef3c7,
        emissive: 0xfbbf24,
        emissiveIntensity: 2.2,
        roughness: 0.25,
        metalness: 0.1,
      })
    );

    const tunnelSignLabels = ['TÚNEL SÃO CONRADO · 300m', 'TÚNEL DA JOATINGA · 280m'];
    const lampFixtureGeom = this.trackGeo(new THREE.BoxGeometry(1.15, 0.22, 2.2));
    const lampHousingGeom = this.trackGeo(new THREE.BoxGeometry(1.32, 0.18, 2.4));
    const lamp2FixtureGeom = this.trackGeo(new THREE.BoxGeometry(0.92, 0.18, 1.85));
    const lamp2HousingGeom = this.trackGeo(new THREE.BoxGeometry(1.08, 0.16, 2.02));
    const reflectorGeom = this.trackGeo(new THREE.BoxGeometry(0.12, 0.18, 0.55));
    const curbMarkerGeom = this.trackGeo(new THREE.BoxGeometry(0.08, 0.14, 0.24));

    const tunnel1Lamps: Array<{ x: number; y: number; z: number; q: THREE.Quaternion }> = [];
    const tunnel2Lamps: Array<{ x: number; y: number; z: number; q: THREE.Quaternion }> = [];
    const tunnelReflectors: Array<{ x: number; y: number; z: number; q: THREE.Quaternion }> = [];
    const tunnelCurbMarkers: Array<{ x: number; y: number; z: number; q: THREE.Quaternion }> = [];
    const ribFrameMat = new THREE.Matrix4();
    const ribScaleScratch = new THREE.Vector3();

    for (let tIdx = 0; tIdx < RIO_TUNNEL_RANGES.length; tIdx++) {
      const range = RIO_TUNNEL_RANGES[tIdx];
      const startRing = Math.round(range.startS / WORLD_STEP_M);
      const endRing = Math.round(range.endS / WORLD_STEP_M);
      const ringCount = endRing - startRing + 1;

      // 10a. Inner Vault Shell (7 points per ring; crown at +9.55 m >= 9.5 m; inward winding)
      //      First & last ring tuck 1.4 m inside the 4.0 m concrete portal frames (zero chord drift on curves)
      const ptsPerRing = 7;
      const inVerts = ringCount * ptsPerRing;
      const inPos = new Float32Array(inVerts * 3);
      const inUv = new Float32Array(inVerts * 2);
      // Proportional shotcrete UVs: ~5.1 m per tile across ~28 m arch vault & 14.0 m longitudinal repeat
      const uProfile = [0, 1.15, 2.20, 2.75, 3.30, 4.35, 5.50];

      for (let li = 0; li < ringCount; li++) {
        const f = frames[startRing + li];
        const hw = f.wallHalfW + 0.85;
        const vCoord = (f.s - range.startS) / 14.0;
        const tExt = li === 0 ? -1.4 : li === ringCount - 1 ? 1.4 : 0;
        const baseX = f.posX + f.tangentX * tExt;
        const baseY = f.posY + f.tangentY * tExt;
        const baseZ = f.posZ + f.tangentZ * tExt;
        const lats = [-hw, -hw + 0.12, -hw * 0.64, 0, hw * 0.64, hw - 0.12, hw];
        const ys = [-0.35, 5.2, 8.65, 9.55, 8.65, 5.2, -0.35];
        const rBase = li * ptsPerRing;
        for (let k = 0; k < ptsPerRing; k++) {
          const p = (rBase + k) * 3;
          inPos[p] = baseX + f.rightX * lats[k] + f.upX * ys[k];
          inPos[p + 1] = baseY + f.rightY * lats[k] + f.upY * ys[k];
          inPos[p + 2] = baseZ + f.rightZ * lats[k] + f.upZ * ys[k];
          const u = (rBase + k) * 2;
          inUv[u] = uProfile[k];
          inUv[u + 1] = vCoord;
        }
      }
      const inSegs = ringCount - 1;
      const inQuads = ptsPerRing - 1;
      const inIdx = new Uint32Array(inSegs * inQuads * 6);
      let inPtr = 0;
      for (let i = 0; i < inSegs; i++) {
        const r0 = i * ptsPerRing;
        const r1 = r0 + ptsPerRing;
        for (let k = 0; k < inQuads; k++) {
          const a0 = r0 + k;
          const b0 = a0 + 1;
          const a1 = r1 + k;
          const b1 = a1 + 1;
          // Inward-facing winding (a0, a1, b0), (b0, a1, b1)
          inIdx[inPtr++] = a0;
          inIdx[inPtr++] = a1;
          inIdx[inPtr++] = b0;
          inIdx[inPtr++] = b0;
          inIdx[inPtr++] = a1;
          inIdx[inPtr++] = b1;
        }
      }
      const innerGeom = new THREE.BufferGeometry();
      innerGeom.setAttribute('position', new THREE.BufferAttribute(inPos, 3));
      innerGeom.setAttribute('uv', new THREE.BufferAttribute(inUv, 2));
      innerGeom.setIndex(new THREE.BufferAttribute(inIdx, 1));
      innerGeom.computeVertexNormals();
      const innerMesh = new THREE.Mesh(this.trackGeo(innerGeom), tunnelInnerMat);
      innerMesh.renderOrder = 3;
      innerMesh.castShadow = false;
      innerMesh.receiveShadow = false;
      this.group.add(innerMesh);

      // 10b. Exterior segmented tunnel shell removed: replaced by the continuous organic continental massif
      //      in rioTerrain3d.ts (>= 18.0 m crest height above yRoad, >= 8.5 m clearance above the 9.55 m vault).
      const isJoatinga = tIdx === 1;

      // 10c. Architectural Concrete Portal Frames + Dark Spandrel Seal Collar + Grounded Short-Chord Hillside Flanks
      const signTex = this.trackTex(createTunnelPortalSignTexture(tunnelSignLabels[tIdx]));
      const signMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          map: signTex,
          roughness: 0.45,
          metalness: 0.2,
          emissive: 0x78350f,
          emissiveIntensity: 0.42,
        })
      );
      const portalEnds = [range.startS, range.endS];
      for (let pIdx = 0; pIdx < portalEnds.length; pIdx++) {
        const fPortal = sampleAt(portalEnds[pIdx]);
        const portalGroup = new THREE.Group();
        orientObjectToFrame(portalGroup, fPortal);

        const zDir = pIdx === 0 ? -1 : 1;
        const openHalfW = fPortal.wallHalfW + 0.85;
        // Symmetric portals on both tunnels: +R Barra & Copacabana red cycleway flows C1-continuously straight inside!
        const openHalfWL = openHalfW;
        const openHalfWR = openHalfW;
        const portalClearH = 9.55;
        const pillarW = 2.55;
        const pillarDepth = 4.0;
        const groundFloorY = -Math.max(10.5, fPortal.posY + 7.5);
        const pillarBotY = groundFloorY;
        const pillarTopY = portalClearH + 2.65;
        const pillarH = pillarTopY - pillarBotY;

        // Concrete portal pillars extend down to groundFloorY (<= -9.0 m world) so zero gap appears beneath
        const sidePillarGeom = this.trackGeo(new THREE.BoxGeometry(pillarW, pillarH, pillarDepth));
        const pLeft = new THREE.Mesh(sidePillarGeom, tunnelPortalMat);
        pLeft.position.set(-(openHalfWL + pillarW * 0.5), (pillarBotY + pillarTopY) * 0.5, 0);
        const pRight = new THREE.Mesh(sidePillarGeom, tunnelPortalMat);
        pRight.position.set(openHalfWR + pillarW * 0.5, (pillarBotY + pillarTopY) * 0.5, 0);

        const lintelH = 2.65;
        const lintelW = openHalfWL + openHalfWR + pillarW * 2;
        const lintelCenterX = (openHalfWR - openHalfWL) * 0.5;
        const lintelGeom = this.trackGeo(new THREE.BoxGeometry(lintelW, lintelH, pillarDepth));
        const lintel = new THREE.Mesh(lintelGeom, tunnelPortalMat);
        lintel.position.set(lintelCenterX, portalClearH + lintelH * 0.5, 0);

        // Dark opaque spandrel sealing bulkhead behind mural (eliminates ALL sky/sea leaks in upper arch corners & flanks)
        const sealOuterXL = openHalfWL + pillarW + 3.2;
        const sealOuterXR = openHalfWR + pillarW + 3.2;
        const sealTopY = portalClearH + lintelH + 1.4;
        const sealShape = new THREE.Shape();
        sealShape.moveTo(-sealOuterXL, groundFloorY);
        sealShape.lineTo(sealOuterXR, groundFloorY);
        sealShape.lineTo(sealOuterXR, sealTopY);
        sealShape.lineTo(-sealOuterXL, sealTopY);
        sealShape.closePath();

        // Exact octagonal vault cutout strictly outside |lat| <= openHalfW (10.25 m) so ZERO dark slab protrudes inside roadway
        const vaultHole = new THREE.Path();
        const hwCut = openHalfW + 0.12;
        vaultHole.moveTo(-hwCut, -0.4);
        vaultHole.lineTo(-hwCut, 5.25);
        vaultHole.lineTo(-(hwCut * 0.64 + 0.08), 8.72);
        vaultHole.lineTo(0, 9.62);
        vaultHole.lineTo(hwCut * 0.64 + 0.08, 8.72);
        vaultHole.lineTo(hwCut, 5.25);
        vaultHole.lineTo(hwCut, -0.4);
        vaultHole.closePath();
        sealShape.holes.push(vaultHole);

        const sealGeom = this.trackGeo(
          new THREE.ExtrudeGeometry(sealShape, {
            depth: 1.1,
            bevelEnabled: false,
            curveSegments: 1,
          })
        );
        const sealMesh = new THREE.Mesh(sealGeom, tunnelSealMat);
        // Centered strictly inside the 4.0 m portal frame without protruding into curved tunnel walls
        sealMesh.position.set(0, 0, zDir === -1 ? -0.95 : -0.15);
        portalGroup.add(sealMesh);

        // Carioca abstract street art mural applied on entrance portal face facing oncoming drivers
        if (pIdx === 0) {
          const muralLintelGeom = this.trackGeo(new THREE.PlaneGeometry(lintelW * 0.96, lintelH * 0.92));
          const muralLintel = new THREE.Mesh(muralLintelGeom, muralMat);
          muralLintel.position.set(lintelCenterX, portalClearH + lintelH * 0.5, pillarDepth * 0.5 + 0.05);
          portalGroup.add(muralLintel);

          const muralPillarH = portalClearH * 0.94;
          const muralPillarGeom = this.trackGeo(new THREE.PlaneGeometry(pillarW * 0.92, muralPillarH));
          const muralL = new THREE.Mesh(muralPillarGeom, muralMat);
          muralL.position.set(-(openHalfWL + pillarW * 0.5), muralPillarH * 0.5 + 0.1, pillarDepth * 0.5 + 0.05);
          const muralR = new THREE.Mesh(muralPillarGeom, muralMat);
          muralR.position.set(openHalfWR + pillarW * 0.5, muralPillarH * 0.5 + 0.1, pillarDepth * 0.5 + 0.05);
          portalGroup.add(muralL, muralR);
        }

        // Grounded hillside flanks & hill crown (continuous cos^2 massif out to wallHalfW + 46 m on both Joatinga portals!)
        const innerXL = openHalfWL + pillarW - 0.15;
        const innerXR = openHalfWR + pillarW - 0.15;
        const seedBase = tIdx * 313 + pIdx * 97;

        type MassifPt = { x: number; y: number; z: number; r: number; g: number; b: number };
        const buildLoftedMassif = (ringsIn: MassifPt[][]): THREE.Mesh => {
          const rings = ringsIn[0][0].z > ringsIn[ringsIn.length - 1][0].z ? [...ringsIn].reverse() : ringsIn;
          const rCount = rings.length;
          const pCount = rings[0].length;
          const vertCount = rCount * pCount + 2;
          const pos = new Float32Array(vertCount * 3);
          const col = new Float32Array(vertCount * 3);

          for (let ri = 0; ri < rCount; ri++) {
            const ring = rings[ri];
            for (let k = 0; k < pCount; k++) {
              const idx = (ri * pCount + k) * 3;
              const pt = ring[k];
              pos[idx] = pt.x;
              pos[idx + 1] = pt.y;
              pos[idx + 2] = pt.z;
              col[idx] = pt.r;
              col[idx + 1] = pt.g;
              col[idx + 2] = pt.b;
            }
          }

          const startCenterIdx = rCount * pCount;
          const endCenterIdx = startCenterIdx + 1;
          const writeCapCenter = (ring: MassifPt[], vIdx: number) => {
            let cx = 0;
            let cy = 0;
            let cz = 0;
            let cr = 0;
            let cg = 0;
            let cb = 0;
            for (let k = 0; k < pCount; k++) {
              cx += ring[k].x;
              cy += ring[k].y;
              cz += ring[k].z;
              cr += ring[k].r;
              cg += ring[k].g;
              cb += ring[k].b;
            }
            const inv = 1 / pCount;
            const o = vIdx * 3;
            pos[o] = cx * inv;
            pos[o + 1] = cy * inv;
            pos[o + 2] = cz * inv;
            col[o] = cr * inv;
            col[o + 1] = cg * inv;
            col[o + 2] = cb * inv;
          };
          writeCapCenter(rings[0], startCenterIdx);
          writeCapCenter(rings[rCount - 1], endCenterIdx);

          const sideTris = (rCount - 1) * pCount * 2;
          const capTris = pCount * 2;
          const indices = new Uint32Array((sideTris + capTris) * 3);
          let ptr = 0;

          for (let ri = 0; ri < rCount - 1; ri++) {
            const r0 = ri * pCount;
            const r1 = r0 + pCount;
            for (let k = 0; k < pCount; k++) {
              const kNext = (k + 1) % pCount;
              const a0 = r0 + k;
              const b0 = r0 + kNext;
              const a1 = r1 + k;
              const b1 = r1 + kNext;
              indices[ptr++] = a0;
              indices[ptr++] = b0;
              indices[ptr++] = a1;
              indices[ptr++] = b0;
              indices[ptr++] = b1;
              indices[ptr++] = a1;
            }
          }

          for (let k = 0; k < pCount; k++) {
            const kNext = (k + 1) % pCount;
            indices[ptr++] = startCenterIdx;
            indices[ptr++] = kNext;
            indices[ptr++] = k;
          }
          const lastBase = (rCount - 1) * pCount;
          for (let k = 0; k < pCount; k++) {
            const kNext = (k + 1) % pCount;
            indices[ptr++] = endCenterIdx;
            indices[ptr++] = lastBase + k;
            indices[ptr++] = lastBase + kNext;
          }

          const geom = new THREE.BufferGeometry();
          geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
          geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
          geom.setIndex(new THREE.BufferAttribute(indices, 1));
          geom.computeVertexNormals();
          return new THREE.Mesh(this.trackGeo(geom), tunnelRockMat);
        };

        const colorMassifPt = (greenMix: number, seed: number): { r: number; g: number; b: number } => {
          // Dark carioca granite (#4e5358 / #3f4348) transitioning to deep Atlantic forest canopy (#274226 / #34542f)
          const rockBase = 0.25 + hash01(seed * 1.37) * 0.08;
          const gVar = hash01(seed * 2.13) * 0.05;
          return {
            r: rockBase * (1 - greenMix) + (0.14 + gVar * 0.5) * greenMix,
            g: (rockBase + 0.012) * (1 - greenMix) + (0.27 + gVar) * greenMix,
            b: (rockBase + 0.024) * (1 - greenMix) + (0.14 + gVar * 0.4) * greenMix,
          };
        };

        // 1) Left & Right stepped granite flanks tucking cleanly (+24 m) into the continental mountain massif
        const flankSlices = isJoatinga
          ? [
              { dInto: -1.3, hMul: 0.92, wMul: 0.94, innerPad: 0.0 },
              { dInto: 1.5, hMul: 1.14, wMul: 1.04, innerPad: 0.0 },
              { dInto: 10.5, hMul: 1.24, wMul: 1.08, innerPad: 1.4 },
              { dInto: 24.0, hMul: 1.20, wMul: 1.10, innerPad: 2.2 },
            ]
          : [
              { dInto: -1.1, hMul: 0.88, wMul: 0.88, innerPad: 0.0 },
              { dInto: 1.5, hMul: 1.04, wMul: 1.02, innerPad: 0.0 },
              { dInto: 10.5, hMul: 1.12, wMul: 1.08, innerPad: 0.8 },
              { dInto: 24.0, hMul: 1.10, wMul: 1.08, innerPad: 1.6 },
            ];
        const buildFlankMesh = (side: -1 | 1): THREE.Mesh => {
          const rings: MassifPt[][] = [];
          const sideInnerX = side < 0 ? innerXL : innerXR;
          const targetOuterReach = Math.max(48.0, fPortal.halfRoadW + 54.0 - sideInnerX);
          const peakH = isJoatinga ? 21.2 : 18.6;
          // Smooth lateral falloff descending organically below OCEAN_Y - 16.0 m (world y_base <= -17.35 m)
          const flankToeY = Math.min(groundFloorY, OCEAN_Y - 16.0 - fPortal.posY);
          const smoothFalloffProfile = (u: number, hPeak: number): number => {
            const w = 1 - smoothstep(0, 1, clamp01(u));
            return flankToeY + (hPeak - flankToeY) * w;
          };
          for (let si = 0; si < flankSlices.length; si++) {
            const sl = flankSlices[si];
            const z = sl.dInto * zDir;
            const sBase = seedBase + (side > 0 ? 41 : 17) + si * 19;
            const hJitter = (k: number) => (hash01(sBase + k * 5.3) - 0.5) * 0.9;
            const wJitter = (k: number) => (hash01(sBase + k * 7.1) - 0.5) * 1.0;
            const spanW = targetOuterReach * sl.wMul;
            const hP = peakH * sl.hMul;

            // Organic smoothstep granite/Atlantic-forest flank tapering softly under sand/water to flankToeY <= OCEAN_Y - 5.5 m
            const ptsRaw: Array<{ dx: number; y: number; gMix: number }> = [
              { dx: sl.innerPad, y: flankToeY, gMix: 0.04 },
              { dx: spanW, y: flankToeY, gMix: 0.08 },
              { dx: spanW * 0.84 + wJitter(1), y: smoothFalloffProfile(0.84, hP) + hJitter(1) * 0.35, gMix: 0.16 },
              { dx: spanW * 0.66 + wJitter(2), y: smoothFalloffProfile(0.66, hP) + hJitter(2) * 0.6, gMix: 0.34 },
              { dx: spanW * 0.46 + wJitter(3), y: smoothFalloffProfile(0.46, hP) + hJitter(3), gMix: 0.62 },
              { dx: spanW * 0.24 + wJitter(4), y: smoothFalloffProfile(0.24, hP) + hJitter(4), gMix: 0.72 },
              { dx: Math.max(sl.innerPad, 3.2 * sl.wMul), y: hP * 0.86 + hJitter(5) * 0.5, gMix: 0.22 },
              { dx: sl.innerPad, y: 12.2 * sl.hMul, gMix: 0.08 },
            ];
            const ordered = side > 0 ? ptsRaw : [...ptsRaw].reverse();
            rings.push(
              ordered.map((pt, k) => {
                const c = colorMassifPt(pt.gMix, sBase + k * 11);
                return {
                  x: side * (sideInnerX + Math.max(0, pt.dx)),
                  y: pt.y,
                  z,
                  r: c.r,
                  g: c.g,
                  b: c.b,
                };
              })
            );
          }
          return buildLoftedMassif(rings);
        };

        // 2) Continuous over-portal granite & Atlantic-forest hill crown resting solidly on the lintel and tucking +24 m into the massif
        const crownSlices = isJoatinga
          ? [
              { dInto: -0.9, hMul: 0.96 },
              { dInto: 1.5, hMul: 1.16 },
              { dInto: 11.0, hMul: 1.28 },
              { dInto: 24.0, hMul: 1.24 },
            ]
          : [
              { dInto: -0.8, hMul: 0.92 },
              { dInto: 1.5, hMul: 1.06 },
              { dInto: 11.0, hMul: 1.14 },
              { dInto: 24.0, hMul: 1.12 },
            ];
        const crownRings: MassifPt[][] = [];
        for (let si = 0; si < crownSlices.length; si++) {
          const sl = crownSlices[si];
          const z = sl.dInto * zDir;
          const sBase = seedBase + 157 + si * 23;
          const hj = (k: number) => (hash01(sBase + k * 4.7) - 0.5) * 0.95;
          const spanOuterL = innerXL + (isJoatinga ? 14.0 : 10.0);
          const spanOuterR = innerXR + (isJoatinga ? 12.0 : 10.0);
          const spanShoulderL = innerXL + 2.4;
          const spanShoulderR = innerXR + 2.4;
          const spanMid = openHalfW * 0.56;
          const lintelTopY = portalClearH + lintelH - 0.15;
          const ringRaw: Array<{ x: number; y: number; gMix: number }> = [
            { x: -spanOuterL, y: lintelTopY - 1.1, gMix: 0.14 },
            { x: -innerXL, y: lintelTopY, gMix: 0.08 },
            { x: 0, y: lintelTopY, gMix: 0.08 },
            { x: innerXR, y: lintelTopY, gMix: 0.08 },
            { x: spanOuterR, y: lintelTopY - 1.1, gMix: 0.14 },
            { x: spanOuterR, y: (lintelTopY + 3.6) * sl.hMul, gMix: 0.62 },
            { x: spanShoulderR, y: (lintelTopY + 5.6) * sl.hMul + hj(1), gMix: 0.72 },
            { x: spanMid, y: (lintelTopY + 7.4) * sl.hMul + hj(2), gMix: 0.80 },
            { x: 0, y: (lintelTopY + 8.8) * sl.hMul + hj(3), gMix: 0.86 },
            { x: -spanMid, y: (lintelTopY + 7.6) * sl.hMul + hj(4), gMix: 0.80 },
            { x: -spanShoulderL, y: (lintelTopY + 5.8) * sl.hMul + hj(5), gMix: 0.72 },
            { x: -spanOuterL, y: (lintelTopY + 3.8) * sl.hMul, gMix: 0.62 },
          ];
          crownRings.push(
            ringRaw.map((pt, k) => {
              const c = colorMassifPt(pt.gMix, sBase + k * 9);
              return { x: pt.x, y: pt.y, z, r: c.r, g: c.g, b: c.b };
            })
          );
        }

        const flankLeft = buildFlankMesh(-1);
        const flankRight = buildFlankMesh(1);
        const hillCrown = buildLoftedMassif(crownRings);

        // 3) Deeply embedded granite buttress outcrops (35-45% fused inside flank massif, base <= portalFloorY - 2.0 m,
        //    strictly clear of roadway |lat| <= openHalfW = 10.25 m) & slope-seated Atlantic forest canopy tufts
        const toPortalWorld = (lx: number, ly: number, lz: number) => ({
          x: fPortal.posX + fPortal.rightX * lx + fPortal.upX * ly - fPortal.tangentX * lz,
          y: fPortal.posY + fPortal.rightY * lx + fPortal.upY * ly - fPortal.tangentY * lz,
          z: fPortal.posZ + fPortal.rightZ * lx + fPortal.upZ * ly - fPortal.tangentZ * lz,
        });
        const portalPeakH = isJoatinga ? 21.2 : 18.6;
        const dFront = isJoatinga ? -1.3 : -1.1;
        const frontHMul = isJoatinga ? 0.92 : 0.88;
        const frontWMul = isJoatinga ? 0.94 : 0.88;
        // Bury buttress base deep below roadway floor (-4.2 m) so zero rock bases ever detach
        const buttressFloorY = -4.2;
        const graniteTones = [0x7c8187, 0x868b91, 0x73787e];
        for (const side of [-1, 1] as const) {
          const baseX = side < 0 ? innerXL : innerXR;
          const reachX = Math.max(48.0, fPortal.halfRoadW + 54.0 - baseX);
          const frontToeY = Math.min(groundFloorY, OCEAN_Y - 5.5 - fPortal.posY);
          // Conservative front-slice flank elevation matching buildFlankMesh's smoothstep profile (zero hovering above slope)
          const flankSurfaceFrontY = (dx: number): number => {
            const u = clamp01(dx / (reachX * frontWMul));
            return frontToeY + (portalPeakH * frontHMul - frontToeY) * (1 - smoothstep(0, 1, u));
          };
          // 3 deeply embedded stepped granite buttresses per flank side:
          // - Recessed >= 1.15 m into flank massif & clamped strictly below front-face crest (zero floating rocks)
          const buttressDefs = [
            { dx: 2.9, yTop: 7.8, dz: dFront + 1.15, sx: 3.1, sz: 2.3 },
            { dx: 7.2, yTop: 8.8, dz: dFront + 1.55, sx: 4.0, sz: 2.7 },
            { dx: 12.2, yTop: 5.6, dz: dFront + 1.95, sx: 4.4, sz: 2.9 },
          ];
          for (let bi = 0; bi < buttressDefs.length; bi++) {
            const bd = buttressDefs[bi];
            const yTopClamped = Math.max(0.8, Math.min(bd.yTop, flankSurfaceFrontY(bd.dx) - 2.0));
            const sy = (yTopClamped - buttressFloorY) * 0.54;
            const yCenter = (yTopClamped + buttressFloorY) * 0.5;
            const wPos = toPortalWorld(side * (baseX + bd.dx), yCenter, bd.dz * zDir);
            portalOutcrops.push({
              x: wPos.x,
              y: wPos.y,
              z: wPos.z,
              sx: bd.sx,
              sy,
              sz: bd.sz,
              rx: (hash01(seedBase + bi * 3.1 + side) - 0.5) * 0.08,
              ry: hash01(seedBase + bi * 5.7 + side) * Math.PI,
              rz: (hash01(seedBase + bi * 2.3 + side) - 0.5) * 0.08,
              hex: graniteTones[(bi + tIdx + pIdx + (side > 0 ? 1 : 0)) % graniteTones.length],
            });
          }

        }

        portalGroup.add(pLeft, pRight, lintel, flankLeft, flankRight, hillCrown);

        // Entry portal amber warning plaque facing oncoming drivers
        if (pIdx === 0) {
          const plaqueGeom = this.trackGeo(new THREE.PlaneGeometry(8.8, 1.55));
          const plaque = new THREE.Mesh(plaqueGeom, signMat);
          plaque.position.set(0, portalClearH + lintelH + 0.12, pillarDepth * 0.5 + 0.08);
          portalGroup.add(plaque);
        }

        portalGroup.traverse((obj) => {
          obj.castShadow = false;
          obj.receiveShadow = false;
        });
        this.group.add(portalGroup);
      }

      // 10d. Clean Tunnel Interior Edge Markers (ZERO red cycleway inside tunnels; right side uses concrete tunnelWalkMat)
      for (let s = range.startS + 10; s <= range.endS - 8; s += 14) {
        const fM = sampleAt(s);
        const tHorizLen = Math.hypot(fM.tangentX, fM.tangentZ) || 1;
        const htx = fM.tangentX / tHorizLen;
        const htz = fM.tangentZ / tHorizLen;
        const hrx = -htz;
        const hrz = htx;
        basisX.set(hrx, 0, hrz);
        basisY.set(0, 1, 0);
        basisZ.set(-htx, 0, -htz);
        orientMatrix.makeBasis(basisX, basisY, basisZ);
        const q = new THREE.Quaternion().setFromRotationMatrix(orientMatrix);
        const mLat = fM.halfRoadW + 0.18;
        tunnelCurbMarkers.push({
          x: fM.posX + hrx * mLat,
          y: fM.posY + 0.10,
          z: fM.posZ + hrz * mLat,
          q,
        });
      }

      // 10e. Recessed Concrete Structural Arches seated strictly OUTSIDE |lat| <= openHalfW (10.25 m)
      //      Eliminates ALL dark/black vertical columns protruding into Tunnel 1 & Tunnel 2 clear opening!
      const archHw = frames[startRing + Math.floor(ringCount * 0.5)].wallHalfW + 0.85;
      const archShape = new THREE.Shape();
      // Outer contour embedded inside the vault shell (+0.34 m)
      archShape.moveTo(-(archHw + 0.34), -0.45);
      archShape.lineTo(-(archHw + 0.30), 5.28);
      archShape.lineTo(-(archHw * 0.64 + 0.24), 8.84);
      archShape.lineTo(0, 9.78);
      archShape.lineTo(archHw * 0.64 + 0.24, 8.84);
      archShape.lineTo(archHw + 0.30, 5.28);
      archShape.lineTo(archHw + 0.34, -0.45);
      // Inner soffit strictly >= archHw + 0.02 m (ZERO vertical rib intrusion inside |lat| <= openHalfW = 10.25 m!)
      archShape.lineTo(archHw + 0.04, -0.45);
      archShape.lineTo(archHw + 0.02, 5.20);
      archShape.lineTo(archHw * 0.64 + 0.02, 8.62);
      archShape.lineTo(0, 9.52);
      archShape.lineTo(-(archHw * 0.64 + 0.02), 8.62);
      archShape.lineTo(-(archHw + 0.02), 5.20);
      archShape.lineTo(-(archHw + 0.04), -0.45);
      archShape.closePath();

      const archGeom = this.trackGeo(
        new THREE.ExtrudeGeometry(archShape, {
          depth: 0.42,
          bevelEnabled: false,
          curveSegments: 1,
        })
      );
      archGeom.translate(0, 0, -0.21);
      archGeom.computeVertexNormals();

      const archMatrices: THREE.Matrix4[] = [];
      for (let s = range.startS + 18; s <= range.endS - 16; s += 18) {
        const fRib = sampleAt(s);
        basisX.set(fRib.rightX, fRib.rightY, fRib.rightZ).normalize();
        basisY.set(fRib.upX, fRib.upY, fRib.upZ).normalize();
        basisZ.set(-fRib.tangentX, -fRib.tangentY, -fRib.tangentZ).normalize();
        ribFrameMat.makeBasis(basisX, basisY, basisZ);
        ribFrameMat.setPosition(fRib.posX, fRib.posY, fRib.posZ);
        const hwScale = (fRib.wallHalfW + 0.85) / archHw;
        ribScaleScratch.set(hwScale, 1, 1);
        ribFrameMat.scale(ribScaleScratch);
        archMatrices.push(ribFrameMat.clone());
      }
      const tunnelArchInst = new THREE.InstancedMesh(
        archGeom,
        tunnelRibMat,
        Math.max(1, archMatrices.length)
      );
      for (let i = 0; i < archMatrices.length; i++) {
        tunnelArchInst.setMatrixAt(i, archMatrices[i]);
      }
      tunnelArchInst.visible = archMatrices.length > 0;
      tunnelArchInst.instanceMatrix.needsUpdate = true;
      tunnelArchInst.castShadow = false;
      tunnelArchInst.receiveShadow = false;
      this.group.add(tunnelArchInst);

      const lampStepM = isJoatinga ? 26 : 20;
      const targetLampArr = isJoatinga ? tunnel2Lamps : tunnel1Lamps;
      for (let s = range.startS + 12; s <= range.endS - 10; s += lampStepM) {
        const fL = sampleAt(s);
        basisX.set(fL.rightX, fL.rightY, fL.rightZ).normalize();
        basisY.set(fL.upX, fL.upY, fL.upZ).normalize();
        basisZ.set(-fL.tangentX, -fL.tangentY, -fL.tangentZ).normalize();
        orientMatrix.makeBasis(basisX, basisY, basisZ);
        const q = new THREE.Quaternion().setFromRotationMatrix(orientMatrix);
        const latOffsets = [-2.55, 2.55];
        for (let sideIdx = 0; sideIdx < latOffsets.length; sideIdx++) {
          const lx = latOffsets[sideIdx];
          targetLampArr.push({
            x: fL.posX + fL.rightX * lx + fL.upX * 8.95,
            y: fL.posY + fL.rightY * lx + fL.upY * 8.95,
            z: fL.posZ + fL.rightZ * lx + fL.upZ * 8.95,
            q,
          });
        }
      }

      for (let s = range.startS + 8; s <= range.endS - 8; s += 12) {
        const fRef = sampleAt(s);
        basisX.set(fRef.rightX, fRef.rightY, fRef.rightZ).normalize();
        basisY.set(fRef.upX, fRef.upY, fRef.upZ).normalize();
        basisZ.set(-fRef.tangentX, -fRef.tangentY, -fRef.tangentZ).normalize();
        orientMatrix.makeBasis(basisX, basisY, basisZ);
        const q = new THREE.Quaternion().setFromRotationMatrix(orientMatrix);
        const latR = fRef.wallHalfW + 0.74;
        tunnelReflectors.push(
          {
            x: fRef.posX - fRef.rightX * latR + fRef.upX * 0.96,
            y: fRef.posY - fRef.rightY * latR + fRef.upY * 0.96,
            z: fRef.posZ - fRef.rightZ * latR + fRef.upZ * 0.96,
            q,
          },
          {
            x: fRef.posX + fRef.rightX * latR + fRef.upX * 0.96,
            y: fRef.posY + fRef.rightY * latR + fRef.upY * 0.96,
            z: fRef.posZ + fRef.rightZ * latR + fRef.upZ * 0.96,
            q,
          }
        );
      }
    }

    const tunnelCurbMarkerInst = new THREE.InstancedMesh(
      curbMarkerGeom,
      markerMat,
      Math.max(1, tunnelCurbMarkers.length)
    );
    for (let i = 0; i < tunnelCurbMarkers.length; i++) {
      const cm = tunnelCurbMarkers[i];
      this.dummy.position.set(cm.x, cm.y, cm.z);
      this.dummy.quaternion.copy(cm.q);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      tunnelCurbMarkerInst.setMatrixAt(i, this.dummy.matrix);
    }
    tunnelCurbMarkerInst.visible = tunnelCurbMarkers.length > 0;
    tunnelCurbMarkerInst.instanceMatrix.needsUpdate = true;
    tunnelCurbMarkerInst.castShadow = false;
    tunnelCurbMarkerInst.receiveShadow = false;
    this.group.add(tunnelCurbMarkerInst);

    const buildTunnelLampPair = (
      lamps: Array<{ x: number; y: number; z: number; q: THREE.Quaternion }>,
      fixGeom: THREE.BufferGeometry,
      housGeom: THREE.BufferGeometry,
      mat: THREE.Material
    ): void => {
      const count = Math.max(1, lamps.length);
      const fixInst = new THREE.InstancedMesh(fixGeom, mat, count);
      const housInst = new THREE.InstancedMesh(housGeom, tunnelRibMat, count);
      for (let i = 0; i < lamps.length; i++) {
        const l = lamps[i];
        this.dummy.position.set(l.x, l.y, l.z);
        this.dummy.quaternion.copy(l.q);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        fixInst.setMatrixAt(i, this.dummy.matrix);

        this.dummy.position.set(l.x, l.y + 0.14, l.z);
        this.dummy.updateMatrix();
        housInst.setMatrixAt(i, this.dummy.matrix);
      }
      fixInst.visible = lamps.length > 0;
      housInst.visible = lamps.length > 0;
      fixInst.instanceMatrix.needsUpdate = true;
      housInst.instanceMatrix.needsUpdate = true;
      fixInst.castShadow = false;
      fixInst.receiveShadow = false;
      housInst.castShadow = false;
      housInst.receiveShadow = false;
      this.group.add(fixInst, housInst);
    };
    buildTunnelLampPair(tunnel1Lamps, lampFixtureGeom, lampHousingGeom, this.tunnelLampMat);
    buildTunnelLampPair(tunnel2Lamps, lamp2FixtureGeom, lamp2HousingGeom, this.tunnel2LampMat);

    const reflectorInst = new THREE.InstancedMesh(
      reflectorGeom,
      reflectorMat,
      tunnelReflectors.length
    );
    for (let i = 0; i < tunnelReflectors.length; i++) {
      const rf = tunnelReflectors[i];
      this.dummy.position.set(rf.x, rf.y, rf.z);
      this.dummy.quaternion.copy(rf.q);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      reflectorInst.setMatrixAt(i, this.dummy.matrix);
    }
    reflectorInst.instanceMatrix.needsUpdate = true;
    reflectorInst.castShadow = false;
    reflectorInst.receiveShadow = false;
    this.group.add(reflectorInst);

    // ------------------------------------------------------------------------
    // 11. LAGOON BRIDGE (5100..5500 m): BOX GIRDER DECK, CONCRETE PIERS & OPEN GUARDRAILS
    // ------------------------------------------------------------------------
    const bridgeDeckMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        roughness: 0.82,
        metalness: 0.12,
        side: THREE.DoubleSide,
      })
    );
    const bridgeRailMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.42,
        metalness: 0.58,
      })
    );

    const brStartRing = Math.round(RIO_BRIDGE_START_S / WORLD_STEP_M) - 1;
    const brEndRing = Math.round(RIO_BRIDGE_END_S / WORLD_STEP_M) + 1;
    const brRings = brEndRing - brStartRing + 1;

    // 11a. Under-deck box girder & edge apron (6 pts/ring across bottom & sides, DoubleSide)
    const brPts = 6;
    const brPos = new Float32Array(brRings * brPts * 3);
    for (let li = 0; li < brRings; li++) {
      const f = frames[brStartRing + li];
      const hw = f.wallHalfW + 0.48;
      const gHalf = Math.max(4.5, f.halfRoadW - 1.2);
      const lats = [-hw, -hw + 0.25, -gHalf, gHalf, hw - 0.25, hw];
      const ys = [-0.02, -0.45, -1.25, -1.25, -0.45, -0.02];
      const rBase = li * brPts;
      for (let k = 0; k < brPts; k++) {
        const p = (rBase + k) * 3;
        brPos[p] = f.posX + f.rightX * lats[k] + f.upX * ys[k];
        brPos[p + 1] = f.posY + f.rightY * lats[k] + f.upY * ys[k];
        brPos[p + 2] = f.posZ + f.rightZ * lats[k] + f.upZ * ys[k];
      }
    }
    const brSegs = brRings - 1;
    const brQuads = brPts - 1;
    const brIdx = new Uint32Array(brSegs * brQuads * 6);
    let brPtr = 0;
    for (let i = 0; i < brSegs; i++) {
      const r0 = i * brPts;
      const r1 = r0 + brPts;
      for (let k = 0; k < brQuads; k++) {
        const a0 = r0 + k;
        const b0 = a0 + 1;
        const a1 = r1 + k;
        const b1 = a1 + 1;
        // Bottom soffit faces downward/outward
        brIdx[brPtr++] = a0;
        brIdx[brPtr++] = a1;
        brIdx[brPtr++] = b0;
        brIdx[brPtr++] = b0;
        brIdx[brPtr++] = a1;
        brIdx[brPtr++] = b1;
      }
    }
    const bridgeGirderGeom = new THREE.BufferGeometry();
    bridgeGirderGeom.setAttribute('position', new THREE.BufferAttribute(brPos, 3));
    bridgeGirderGeom.setIndex(new THREE.BufferAttribute(brIdx, 1));
    bridgeGirderGeom.computeVertexNormals();
    const bridgeGirderMesh = new THREE.Mesh(this.trackGeo(bridgeGirderGeom), bridgeDeckMat);
    bridgeGirderMesh.castShadow = false;
    bridgeGirderMesh.receiveShadow = false;
    this.group.add(bridgeGirderMesh);

    // 11a-bis. Waterproof continuous lateral bridge shoulder deck + solid parapet mureta + deep outer fascia skirt
    //          Closes the 0.95 m gap between outer curb (±curbOuterW) & guardrail (±wallHalfW), meets lower rail at y = +0.54 m,
    //          and plunges continuously down to y = -1.42 m (strictly below the box girder soffit -1.25 m) — zero ocean leak!
    const buildBridgeSideEnclosure = (side: -1 | 1): THREE.Mesh => {
      const encStart = brStartRing - 2;
      const encEnd = brEndRing + 2;
      const encRings = encEnd - encStart + 1;
      const encPts = 7;
      const encPos = new Float32Array(encRings * encPts * 3);
      for (let li = 0; li < encRings; li++) {
        const f = frames[encStart + li];
        const endBlend = Math.min(1, li / 4) * Math.min(1, (encRings - 1 - li) / 4);
        const parapetTopY = 0.022 + 0.518 * endBlend; // smoothly rises to +0.54 m (sealing to lower rail at 0.56 m)
        const fasciaBotY = -0.35 - 1.07 * endBlend; // plunges continuously to -1.42 m below bridge deck/girder
        const lats = [
          side * (f.halfRoadW - 0.18),
          side * (f.curbOuterW - 0.08),
          side * (f.wallHalfW - 0.06),
          side * (f.wallHalfW + 0.04),
          side * (f.wallHalfW + 0.46),
          side * (f.wallHalfW + 0.48),
          side * (f.wallHalfW + 0.36),
        ];
        const ys = [-0.02, 0.022, 0.022, parapetTopY, parapetTopY, -0.52, fasciaBotY];
        const rBase = li * encPts;
        for (let k = 0; k < encPts; k++) {
          const p = (rBase + k) * 3;
          encPos[p] = f.posX + f.rightX * lats[k] + f.upX * ys[k];
          encPos[p + 1] = f.posY + f.rightY * lats[k] + f.upY * ys[k];
          encPos[p + 2] = f.posZ + f.rightZ * lats[k] + f.upZ * ys[k];
        }
      }
      const encSegs = encRings - 1;
      const encQuads = encPts - 1;
      const encIdx = new Uint32Array(encSegs * encQuads * 6);
      let ePtr = 0;
      for (let i = 0; i < encSegs; i++) {
        const r0 = i * encPts;
        const r1 = r0 + encPts;
        for (let k = 0; k < encQuads; k++) {
          const a0 = r0 + k;
          const b0 = a0 + 1;
          const a1 = r1 + k;
          const b1 = a1 + 1;
          if (side > 0) {
            encIdx[ePtr++] = a0;
            encIdx[ePtr++] = b0;
            encIdx[ePtr++] = a1;
            encIdx[ePtr++] = b0;
            encIdx[ePtr++] = b1;
            encIdx[ePtr++] = a1;
          } else {
            encIdx[ePtr++] = a0;
            encIdx[ePtr++] = a1;
            encIdx[ePtr++] = b0;
            encIdx[ePtr++] = b0;
            encIdx[ePtr++] = a1;
            encIdx[ePtr++] = b1;
          }
        }
      }
      const encGeom = new THREE.BufferGeometry();
      encGeom.setAttribute('position', new THREE.BufferAttribute(encPos, 3));
      encGeom.setIndex(new THREE.BufferAttribute(encIdx, 1));
      encGeom.computeVertexNormals();
      const encMesh = new THREE.Mesh(this.trackGeo(encGeom), bridgeDeckMat);
      encMesh.renderOrder = 2;
      encMesh.castShadow = false;
      encMesh.receiveShadow = false;
      return encMesh;
    };
    this.group.add(buildBridgeSideEnclosure(-1), buildBridgeSideEnclosure(1));

    // 11b. Open Bridge Guardrails above the solid concrete parapet (2 metallic rails + vertical posts)
    const buildBridgeRailStrip = (side: -1 | 1, yCenter: number, halfH: number): THREE.Mesh => {
      const strip = buildStripFromSamples(
        brRings,
        false,
        false,
        (li, pos, norm, uv, _col, _p0, u0) => {
          const f = frames[brStartRing + li];
          const lat = side * (f.wallHalfW + 0.08);
          writeVertex(pos, norm, li * 2, f, lat, yCenter - halfH, -side * f.rightX, 0, -side * f.rightZ);
          writeVertex(pos, norm, li * 2 + 1, f, lat, yCenter + halfH, -side * f.rightX, 0, -side * f.rightZ);
          uv[u0] = 0;
          uv[u0 + 1] = li;
          uv[u0 + 2] = 1;
          uv[u0 + 3] = li;
        }
      );
      return new THREE.Mesh(this.trackGeo(strip.geometry), bridgeRailMat);
    };
    const doubleSidedRailMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.42,
        metalness: 0.58,
        side: THREE.DoubleSide,
      })
    );
    const buildBridgeDoubleRail = (side: -1 | 1, yCenter: number, halfH: number): THREE.Mesh => {
      const m = buildBridgeRailStrip(side, yCenter, halfH);
      m.material = doubleSidedRailMat;
      return m;
    };
    this.group.add(
      buildBridgeDoubleRail(-1, 0.56, 0.06),
      buildBridgeDoubleRail(-1, 0.94, 0.07),
      buildBridgeDoubleRail(1, 0.56, 0.06),
      buildBridgeDoubleRail(1, 0.94, 0.07)
    );

    const railPosts: Array<{ x: number; y: number; z: number }> = [];
    for (let s = RIO_BRIDGE_START_S; s <= RIO_BRIDGE_END_S; s += 4.5) {
      const fP = sampleAt(s);
      for (const side of [-1, 1] as const) {
        const lat = side * (fP.wallHalfW + 0.14);
        railPosts.push({
          x: fP.posX + fP.rightX * lat,
          y: fP.posY + 0.5,
          z: fP.posZ + fP.rightZ * lat,
        });
      }
    }
    const postGeom = this.trackGeo(new THREE.BoxGeometry(0.14, 1.05, 0.14));
    const railPostInst = new THREE.InstancedMesh(postGeom, bridgeRailMat, railPosts.length);
    for (let i = 0; i < railPosts.length; i++) {
      const rp = railPosts[i];
      this.dummy.position.set(rp.x, rp.y, rp.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      railPostInst.setMatrixAt(i, this.dummy.matrix);
    }
    railPostInst.instanceMatrix.needsUpdate = true;
    this.group.add(railPostInst);

    // 11c. Concrete Bridge Piers & Cross-Head Cap Beams every 24m dipping into Lagoon Water
    const pierColGeom = this.trackGeo(new THREE.CylinderGeometry(0.75, 0.92, 1, 8));
    const pierCapGeom = this.trackGeo(new THREE.BoxGeometry(1, 0.95, 1.65));
    const pierCols: Array<{ x: number; y: number; z: number; h: number }> = [];
    const pierCaps: Array<{ x: number; y: number; z: number; w: number; yaw: number }> = [];
    for (let s = RIO_BRIDGE_START_S + 14; s <= RIO_BRIDGE_END_S - 14; s += 24) {
      const fP = sampleAt(s);
      const colTopY = fP.posY - 1.15;
      const colBotY = -12.5;
      const colH = Math.max(1.5, colTopY - colBotY);
      const colY = colBotY + colH * 0.5;
      const spanHalf = fP.halfRoadW * 0.62;

      pierCols.push(
        {
          x: fP.posX - fP.rightX * spanHalf,
          y: colY,
          z: fP.posZ - fP.rightZ * spanHalf,
          h: colH,
        },
        {
          x: fP.posX + fP.rightX * spanHalf,
          y: colY,
          z: fP.posZ + fP.rightZ * spanHalf,
          h: colH,
        }
      );
      pierCaps.push({
        x: fP.posX,
        y: fP.posY - 1.45,
        z: fP.posZ,
        w: fP.wallHalfW * 1.78,
        yaw: headingYawFromFrame(fP),
      });
    }
    const pierColInst = new THREE.InstancedMesh(pierColGeom, bridgeDeckMat, pierCols.length);
    for (let i = 0; i < pierCols.length; i++) {
      const c = pierCols[i];
      this.dummy.position.set(c.x, c.y, c.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1, c.h, 1);
      this.dummy.updateMatrix();
      pierColInst.setMatrixAt(i, this.dummy.matrix);
    }
    pierColInst.instanceMatrix.needsUpdate = true;

    const pierCapInst = new THREE.InstancedMesh(pierCapGeom, bridgeDeckMat, pierCaps.length);
    for (let i = 0; i < pierCaps.length; i++) {
      const c = pierCaps[i];
      this.dummy.position.set(c.x, c.y, c.z);
      this.dummy.rotation.set(0, c.yaw, 0);
      this.dummy.scale.set(c.w, 1, 1);
      this.dummy.updateMatrix();
      pierCapInst.setMatrixAt(i, this.dummy.matrix);
    }
    pierCapInst.instanceMatrix.needsUpdate = true;
    this.group.add(pierColInst, pierCapInst);

    // Flush shared Tunnel Portal Granite Outcrops & Atlantic Forest Canopy Tufts (2 lightweight InstancedMeshes)
    if (portalOutcrops.length > 0) {
      const portalOutcropInst = new THREE.InstancedMesh(portalOutcropGeom, portalOutcropMat, portalOutcrops.length);
      for (let i = 0; i < portalOutcrops.length; i++) {
        const po = portalOutcrops[i];
        this.dummy.position.set(po.x, po.y, po.z);
        this.dummy.rotation.set(po.rx, po.ry, po.rz);
        this.dummy.scale.set(po.sx, po.sy, po.sz);
        this.dummy.updateMatrix();
        portalOutcropInst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(po.hex);
        portalOutcropInst.setColorAt(i, this.tempColor);
      }
      portalOutcropInst.instanceMatrix.needsUpdate = true;
      if (portalOutcropInst.instanceColor) portalOutcropInst.instanceColor.needsUpdate = true;
      portalOutcropInst.computeBoundingSphere();
      portalOutcropInst.castShadow = false;
      portalOutcropInst.receiveShadow = false;
      portalOutcropInst.frustumCulled = true;
      portalOutcropInst.matrixAutoUpdate = false;
      portalOutcropInst.updateMatrix();
      this.group.add(portalOutcropInst);
    }

    // ------------------------------------------------------------------------
    // 12. ILHA DOS PESCADORES (OUTER LAGOON AT s = 5300 m, lat = +(wallHalfW + 56 m))
    //     Organic faceted rocky/sandy island (submerged base worldY = -14.35 m <= waterY - 12 m),
    //     wooden pier with deep pilings (worldY = -7.85 m <= waterY - 6 m),
    //     4 caiçara cottages with pitched gable roofs & 4 tapered white fishing boats at waterY - 0.10 m
    // ------------------------------------------------------------------------
    const fIsland = sampleAt(5300);
    const islandCenterLat = fIsland.wallHalfW + 56.0;
    const islandCenterX = fIsland.posX + fIsland.rightX * islandCenterLat;
    const islandCenterZ = fIsland.posZ + fIsland.rightZ * islandCenterLat;
    const islandGroup = new THREE.Group();
    islandGroup.position.set(islandCenterX, OCEAN_Y, islandCenterZ);

    const islGraniteMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x666a6d, roughness: 0.90, metalness: 0.0, flatShading: true })
    );
    const islCrownMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x36592c, roughness: 0.88, metalness: 0.0, flatShading: true })
    );
    const islSandMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xcbb794, roughness: 0.92, metalness: 0.0, flatShading: true })
    );

    // Organic faceted rocky island hull buried down to local y = -18.0 m (worldY = -19.35 m = waterY - 18.0 m <= waterY - 15 m)
    const islRockHullGeom = this.trackGeo(
      buildFacetedPeakLathe(
        [
          [34.0, -18.0],
          [27.5, -6.5],
          [21.0, -0.4],
          [17.8, 1.05],
          [14.2, 2.05],
          [0.01, 2.15],
        ],
        14,
        0.16,
        -0.11,
        0.0,
        0.0,
        -18.0,
        89
      )
    );
    const islRockHull = new THREE.Mesh(islRockHullGeom, islGraniteMat);

    // Undulating Atlantic restinga vegetated crown mound resting firmly atop the rocky terrace
    const islCrownGeom = this.trackGeo(
      buildFacetedPeakLathe(
        [
          [15.6, 1.35],
          [13.4, 2.45],
          [9.4, 3.65],
          [4.2, 4.35],
          [0.01, 4.55],
        ],
        11,
        -0.14,
        0.10,
        0.0,
        0.0,
        1.35,
        103
      )
    );
    const islCrown = new THREE.Mesh(islCrownGeom, islCrownMat);
    islCrown.position.set(-2.4, 0, -1.6);

    // Organic sloped sandy cove (#cbb794) hugging the eastern pier shore & plunging continuously to local y = -18.0 m (worldY = -19.35 m)
    const islSandCoveGeom = this.trackGeo(
      buildFacetedPeakLathe(
        [
          [15.5, -18.0],
          [12.2, -3.5],
          [10.2, -0.45],
          [7.4, 0.85],
          [0.01, 1.02],
        ],
        10,
        0.10,
        -0.06,
        0.0,
        0.0,
        -18.0,
        191
      )
    );
    islSandCoveGeom.scale(1.12, 1.0, 1.38);
    const islSandCove = new THREE.Mesh(islSandCoveGeom, islSandMat);
    islSandCove.position.set(10.8, 0, 3.2);
    islSandCove.rotation.y = 0.35;

    // 3 Anchored faceted coastal granite outcrops along the outer shores with deep submerged roots (worldY <= -19.8 m)
    const islOutcropGeom = this.trackGeo(
      buildFacetedPeakLathe(
        [
          [1.45, -7.5],
          [1.22, -1.5],
          [1.02, 0.0],
          [0.72, 0.65],
          [0.01, 1.0],
        ],
        7,
        0.16,
        -0.10,
        0.0,
        0.0,
        -7.5,
        197
      )
    );
    const islOutcrops = [
      { x: -16.8, y: 0.4, z: 7.4, sx: 4.8, sy: 2.8, sz: 4.2, ry: 0.4 },
      { x: -14.2, y: 0.6, z: -10.6, sx: 5.4, sy: 3.1, sz: 4.0, ry: 1.5 },
      { x: 6.4, y: 0.3, z: -15.4, sx: 4.6, sy: 2.5, sz: 3.8, ry: 2.4 },
    ];
    for (let i = 0; i < islOutcrops.length; i++) {
      const oc = islOutcrops[i];
      const m = new THREE.Mesh(islOutcropGeom, islGraniteMat);
      m.position.set(oc.x, oc.y, oc.z);
      m.scale.set(oc.sx, oc.sy, oc.sz);
      m.rotation.y = oc.ry;
      islandGroup.add(m);
    }
    islandGroup.add(islRockHull, islCrown, islSandCove);

    // Rustic Fishermen's Wooden Pier (#7c5b3e, roughness 0.88, metalness 0.0) with deep submerged pilings (worldY = -7.85 m <= waterY - 6 m)
    const timberMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x7c5b3e, roughness: 0.88, metalness: 0.0 })
    );
    const islPierDeckGeom = this.trackGeo(new THREE.BoxGeometry(3.4, 0.22, 15.6));
    const islPierBeamGeom = this.trackGeo(new THREE.BoxGeometry(3.7, 0.18, 0.28));
    const deepPierPileGeom = this.trackGeo(new THREE.CylinderGeometry(0.16, 0.19, 7.2, 6));
    const islPier = new THREE.Group();
    islPier.position.set(16.6, 0.62, 5.4);
    islPier.rotation.y = -1.16;
    const islPierDeck = new THREE.Mesh(islPierDeckGeom, timberMat);
    islPier.add(islPierDeck);
    for (const pz of [-6.4, -2.2, 2.0, 6.2]) {
      const beam = new THREE.Mesh(islPierBeamGeom, timberMat);
      beam.position.set(0, -0.18, pz);
      islPier.add(beam);
      for (const px of [-1.35, 1.35]) {
        const pile = new THREE.Mesh(deepPierPileGeom, timberMat);
        // Top at +0.08 local (+0.70 above water), bottom at -7.12 local (-6.50 below water => worldY = -7.85 m)
        pile.position.set(px, -3.52, pz);
        islPier.add(pile);
      }
    }
    islandGroup.add(islPier);

    // Shoreline wooden pier at bridge headland (s = 5515 m) with deep pilings down to worldY = -7.85 m
    const f5515 = sampleAt(5515);
    const shorePierLat = f5515.wallHalfW + 9.5;
    const shorePier = new THREE.Group();
    shorePier.position.set(
      f5515.posX + f5515.rightX * shorePierLat,
      OCEAN_Y + 0.62,
      f5515.posZ + f5515.rightZ * shorePierLat
    );
    shorePier.rotation.y = Math.atan2(f5515.rightX, f5515.rightZ) + 0.25;
    const pierDeckGeom = this.trackGeo(new THREE.BoxGeometry(2.6, 0.18, 9.5));
    const shoreDeck = new THREE.Mesh(pierDeckGeom, timberMat);
    shorePier.add(shoreDeck);
    for (const pz of [-3.6, -0.4, 3.2]) {
      for (const px of [-1.05, 1.05]) {
        const pile = new THREE.Mesh(deepPierPileGeom, timberMat);
        pile.position.set(px, -3.52, pz);
        shorePier.add(pile);
      }
    }
    shorePier.traverse((obj) => {
      obj.castShadow = false;
      obj.receiveShadow = false;
    });
    this.group.add(shorePier);

    // Grand Master Wooden Pier at bridge headland / lagoon shore (s = 5470 m) with deep pilings down to worldY = -7.75 m
    const fGrandPier = sampleAt(5470);
    const grandPierGroup = new THREE.Group();
    const gpLat = fGrandPier.wallHalfW + 15.0;
    grandPierGroup.position.set(
      fGrandPier.posX + fGrandPier.rightX * gpLat,
      OCEAN_Y + 0.72,
      fGrandPier.posZ + fGrandPier.rightZ * gpLat
    );
    grandPierGroup.rotation.y = Math.atan2(fGrandPier.rightX, fGrandPier.rightZ);

    const gpDeckGeom = this.trackGeo(new THREE.BoxGeometry(4.8, 0.28, 26.0));
    const gpBeamGeom = this.trackGeo(new THREE.BoxGeometry(5.1, 0.22, 0.36));
    const gpPileGeom = this.trackGeo(new THREE.CylinderGeometry(0.22, 0.26, 7.4, 8));
    const gpBollardGeom = this.trackGeo(new THREE.CylinderGeometry(0.16, 0.19, 0.72, 8));
    const gpBollardMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.6 })
    );

    const gpDeck = new THREE.Mesh(gpDeckGeom, timberMat);
    grandPierGroup.add(gpDeck);

    for (let pz = -11.0; pz <= 11.5; pz += 4.5) {
      const beam = new THREE.Mesh(gpBeamGeom, timberMat);
      beam.position.set(0, -0.22, pz);
      grandPierGroup.add(beam);

      for (const px of [-2.05, 2.05]) {
        const pile = new THREE.Mesh(gpPileGeom, timberMat);
        // Bottom reaches -7.12 local -> -6.40 below OCEAN_Y (worldY = -7.75 m <= waterY - 6.0 m)
        pile.position.set(px, -3.42, pz);
        grandPierGroup.add(pile);
      }
    }
    for (const pz of [-6.0, 2.0, 10.5]) {
      for (const px of [-2.1, 2.1]) {
        const bollard = new THREE.Mesh(gpBollardGeom, gpBollardMat);
        bollard.position.set(px, 0.44, pz);
        grandPierGroup.add(bollard);
      }
    }
    grandPierGroup.traverse((obj) => {
      obj.castShadow = false;
      obj.receiveShadow = false;
    });
    this.group.add(grandPierGroup);

    // 4 Caiçara Fishermen Cottages firmly anchored on island terrain (pastel plaster + pitched 2-slope gable roofs)
    const createGableRoofGeometry = (width: number, length: number, ridgeH: number): THREE.BufferGeometry => {
      const sh = new THREE.Shape();
      sh.moveTo(-width * 0.5, 0);
      sh.lineTo(width * 0.5, 0);
      sh.lineTo(0, ridgeH);
      sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: length, bevelEnabled: false, curveSegments: 1 });
      g.translate(0, 0, -length * 0.5);
      return this.trackGeo(g);
    };
    const cottageSpecs = [
      { x: 4.8, y: 1.85, z: -5.2, yaw: -0.45, wallHex: 0xf4ede1, roofHex: 0xb45334, s: 1.05 },
      { x: 7.2, y: 1.65, z: 1.6, yaw: 1.15, wallHex: 0xd8e8f2, roofHex: 0x9e3f2e, s: 0.98 },
      { x: -1.8, y: 2.15, z: 6.4, yaw: 2.35, wallHex: 0xf2dfc4, roofHex: 0xa65a38, s: 1.02 },
      { x: -7.8, y: 2.05, z: -4.4, yaw: 0.62, wallHex: 0xdcebe2, roofHex: 0x7c4d3a, s: 0.96 },
    ];
    const cotBodyGeom = this.trackGeo(new THREE.BoxGeometry(3.6, 2.9, 2.8)); // Extra 0.7m lower skirt buried into terrain
    const cotRoofGeom = createGableRoofGeometry(4.25, 3.35, 1.35);
    const cotDoorGeom = this.trackGeo(new THREE.BoxGeometry(0.75, 1.45, 0.12));
    const cotWinGeom = this.trackGeo(new THREE.BoxGeometry(0.66, 0.62, 2.88));
    const cotWinMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xede6d6,
        emissive: 0xd9a85c,
        emissiveIntensity: 0.22,
        roughness: 0.65,
        metalness: 0.0,
      })
    );
    for (let i = 0; i < cottageSpecs.length; i++) {
      const c = cottageSpecs[i];
      const cg = new THREE.Group();
      cg.position.set(c.x, c.y, c.z);
      cg.rotation.y = c.yaw;
      cg.scale.setScalar(c.s);
      const bodyMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: c.wallHex, roughness: 0.86, metalness: 0.0 })
      );
      const roofMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: c.roofHex, roughness: 0.82, metalness: 0.0 })
      );
      const body = new THREE.Mesh(cotBodyGeom, bodyMat);
      body.position.y = 0.75; // Extends from y = -0.70 (buried in terrain) to y = +2.20
      const roof = new THREE.Mesh(cotRoofGeom, roofMat);
      roof.position.y = 2.18;
      const door = new THREE.Mesh(cotDoorGeom, timberMat);
      door.position.set(0.65, 0.72, 1.41);
      const win = new THREE.Mesh(cotWinGeom, cotWinMat);
      win.position.set(-0.78, 1.25, 0);
      cg.add(body, roof, door, win);
      islandGroup.add(cg);
    }

    // 12 Grounded Island Coconut Palms seated solidly on the organic crown & cove perimeter
    const islandPalms = [
      { x: -9.8, y: 2.1, z: -1.8, s: 0.96, lx: 0.08, lz: 0.12 },
      { x: -3.4, y: 3.4, z: -2.2, s: 1.06, lx: -0.05, lz: 0.06 },
      { x: 2.8, y: 2.4, z: -8.6, s: 0.94, lx: 0.10, lz: -0.07 },
      { x: 8.6, y: 1.5, z: 6.2, s: 0.90, lx: -0.10, lz: -0.11 },
      { x: -6.4, y: 2.8, z: -8.2, s: 0.95, lx: 0.12, lz: 0.06 },
      { x: 1.8, y: 2.3, z: 9.2, s: 0.88, lx: -0.11, lz: -0.05 },
      { x: -11.4, y: 1.8, z: 5.2, s: 0.88, lx: -0.09, lz: 0.14 },
      { x: -7.2, y: 2.4, z: 7.6, s: 0.90, lx: -0.12, lz: 0.09 },
      { x: 9.8, y: 1.4, z: -3.4, s: 0.88, lx: 0.08, lz: -0.14 },
      { x: -1.6, y: 3.6, z: 1.6, s: 1.02, lx: -0.06, lz: 0.05 },
      { x: 4.2, y: 2.1, z: 4.8, s: 0.92, lx: -0.08, lz: -0.09 },
      { x: -4.8, y: 3.2, z: -5.4, s: 0.98, lx: 0.07, lz: 0.08 },
    ];
    for (let i = 0; i < islandPalms.length; i++) {
      const ip = islandPalms[i];
      palmPlacements.push({
        s: 5300,
        x: islandCenterX + ip.x,
        y: OCEAN_Y + ip.y,
        z: islandCenterZ + ip.z,
        rotY: hash01(i * 17.3) * Math.PI * 2,
        scale: ip.s * 1.32,
        leanX: ip.lx,
        leanZ: ip.lz,
        skipShadow: true,
      });
    }

    // Bridge approach headlands & lagoon shoreline rocks (5050..5620 m; zero loose rocks scattered around Ilha dos Pescadores)
    const waterRockPlacements: Array<{
      x: number;
      y: number;
      z: number;
      rx: number;
      ry: number;
      rz: number;
      sx: number;
      sy: number;
      sz: number;
      hex: number;
    }> = [];
    const waterRockPalette = [0x64748b, 0x57534e, 0x78716c];

    // Strictly outside bridge span & exit mureta (removed 5102, 5118, 5482, 5498); every rock clears railing by >= 3.6 m
    for (const sHead of [5054, 5070, 5086, 5520, 5538, 5556, 5574, 5592, 5610, 5624]) {
      const fh = sampleAt(sHead);
      for (const side of [-1, 1] as const) {
        const sx = 2.4 + hash01(sHead * 0.9 + side) * 2.2;
        const sy = 1.2 + hash01(sHead * 1.7 + side) * 1.0;
        const sz = 2.2 + hash01(sHead * 2.1 + side) * 2.0;
        const rockRadius = 1.15 * Math.max(sx, sz);
        const latRock = side * (fh.wallHalfW + 0.50 + 3.6 + rockRadius + hash01(sHead + side * 13) * 2.8);
        waterRockPlacements.push({
          x: fh.posX + fh.rightX * latRock,
          y: Math.min(fh.posY - 0.55, OCEAN_Y + 0.45),
          z: fh.posZ + fh.rightZ * latRock,
          rx: hash01(sHead * 1.3 + side) * 0.4,
          ry: hash01(sHead * 2.7 + side) * Math.PI * 2,
          rz: hash01(sHead * 4.1 + side) * 0.4,
          sx,
          sy,
          sz,
          hex: waterRockPalette[Math.floor(hash01(sHead + side) * 3) % 3],
        });

        // Keep bridge entrance & span (5000..5580 m) 100% clear of palms (< 8 m from roadway/railing)
        if (sHead > 5580) {
          const latPalm = side * (fh.wallHalfW + 8.6 + hash01(sHead * 0.6 + side) * 2.4);
          palmPlacements.push({
            s: sHead,
            x: fh.posX + fh.rightX * latPalm,
            y: fh.posY - 0.16,
            z: fh.posZ + fh.rightZ * latPalm,
            rotY: hash01(sHead * 3.7 + side) * Math.PI * 2,
            scale: 1.24 + hash01(sHead * 1.2 + side) * 0.34,
            leanX: (hash01(sHead * 2.3 + side) - 0.5) * 0.14,
            leanZ: -side * 0.12,
            groundY: fh.posY,
            sectorId: 3,
          });
        }
      }
    }

    // Deeply rooted coastal headland rocks (local y_bot = -16.0 => world y_base <= -18.5 m <= OCEAN_Y - 15 m)
    const waterRockGeom = this.trackGeo(
      buildFacetedPeakLathe(
        [
          [1.38, -16.0],
          [1.24, -2.5],
          [1.15, 0.0],
          [0.78, 0.72],
          [0.01, 1.15],
        ],
        7,
        0.16,
        -0.11,
        0.0,
        0.0,
        -16.0,
        211
      )
    );
    const waterRockMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.0, flatShading: true })
    );
    const waterRockInst = new THREE.InstancedMesh(
      waterRockGeom,
      waterRockMat,
      Math.max(1, waterRockPlacements.length)
    );
    for (let i = 0; i < waterRockPlacements.length; i++) {
      const wr = waterRockPlacements[i];
      this.dummy.position.set(wr.x, wr.y, wr.z);
      this.dummy.rotation.set(wr.rx, wr.ry, wr.rz);
      this.dummy.scale.set(wr.sx, wr.sy, wr.sz);
      this.dummy.updateMatrix();
      waterRockInst.setMatrixAt(i, this.dummy.matrix);
      this.tempColor.setHex(wr.hex);
      waterRockInst.setColorAt(i, this.tempColor);
    }
    waterRockInst.visible = waterRockPlacements.length > 0;
    waterRockInst.instanceMatrix.needsUpdate = true;
    if (waterRockInst.instanceColor) waterRockInst.instanceColor.needsUpdate = true;
    waterRockInst.computeBoundingSphere();
    waterRockInst.frustumCulled = true;
    waterRockInst.castShadow = false;
    waterRockInst.receiveShadow = false;
    waterRockInst.matrixAutoUpdate = false;
    waterRockInst.updateMatrix();
    this.group.add(waterRockInst);

    // Build Coconut Palm spatial chunks (~350 m each, enforcing >= 4.5 m from amendoeiras AND >= wallHalfW + 8.0 m across bridge 5000..5580 m)
    const minAlmondPalmDistSq = 4.5 * 4.5;
    const bridgeStartRing = Math.round(5000 / WORLD_STEP_M);
    const bridgeEndRing = Math.round(5580 / WORLD_STEP_M);
    const filteredPalms = palmPlacements.filter((p) => {
      for (let ai = 0; ai < almondPlacements.length; ai++) {
        const a = almondPlacements[ai];
        const dx = p.x - a.x;
        const dz = p.z - a.z;
        if (dx * dx + dz * dz < minAlmondPalmDistSq) return false;
      }
      for (let r = bridgeStartRing; r <= bridgeEndRing; r += 2) {
        const bf = frames[r];
        const dx = p.x - bf.posX;
        const dz = p.z - bf.posZ;
        const minClear = bf.wallHalfW + 8.0;
        if (dx * dx + dz * dz < minClear * minClear) return false;
      }
      return true;
    });
    const palmTrunkGeom = this.trackGeo(createPalmTrunkGeometry());
    const palmFrondsGeom = this.trackGeo(createPalmFrondsGeometry());
    const palmTrunkMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x78563c, roughness: 0.92, metalness: 0.02 })
    );
    const palmFrondsMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x15803d,
        roughness: 0.72,
        metalness: 0.04,
        side: THREE.DoubleSide,
      })
    );
    addSpatialInstancedChunks(
      filteredPalms,
      350,
      palmTrunkGeom,
      palmTrunkMat,
      (p, inst, i) => {
        this.dummy.position.set(p.x, p.y, p.z);
        this.dummy.rotation.set(p.leanX ?? 0, p.rotY, p.leanZ ?? 0);
        this.dummy.scale.set(p.scale, p.scale, p.scale);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      }
    );
    addSpatialInstancedChunks(
      filteredPalms,
      350,
      palmFrondsGeom,
      palmFrondsMat,
      (p, inst, i) => {
        this.dummy.position.set(p.x, p.y, p.z);
        this.dummy.rotation.set(p.leanX ?? 0, p.rotY, p.leanZ ?? 0);
        this.dummy.scale.set(p.scale, p.scale, p.scale);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      }
    );

    // 12b. Soft Ground Contact Shadows (spatial ~350 m chunks at groundY + 0.06 m, opacity 0.46, depthWrite false, zero mobile castShadow cost)
    const contactShadowTex = this.trackTex(createContactShadowTexture());
    const contactShadowGeom = this.trackGeo(new THREE.PlaneGeometry(1, 1));
    contactShadowGeom.rotateX(-Math.PI * 0.5);
    const contactShadowMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        opacity: 0.46,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -6,
        polygonOffsetUnits: -6,
      })
    );
    const contactShadows: Array<{ s: number; x: number; y: number; z: number; yaw: number; sx: number; sz: number }> = [];
    const pushContactShadow = (
      s: number,
      x: number,
      groundY: number,
      z: number,
      sx: number,
      sz: number,
      offsetM: number,
      sectorId: 1 | 2 | 3
    ): void => {
      // Opposite horizontal unit vector of sector sunPos in rioCircuit.ts
      const shX = sectorId === 1 ? -0.5547 : sectorId === 2 ? 0.4472 : 0.5481;
      const shZ = sectorId === 1 ? 0.8321 : sectorId === 2 ? 0.8944 : 0.8364;
      contactShadows.push({
        s,
        x: x + shX * offsetM,
        y: groundY + 0.06,
        z: z + shZ * offsetM,
        yaw: Math.atan2(shX, shZ),
        sx,
        sz,
      });
    };

    // (a) Shoreline, sidewalk & Barra coconut palms
    for (let i = 0; i < filteredPalms.length; i++) {
      const p = filteredPalms[i];
      if (p.skipShadow) continue;
      const gY = p.groundY ?? p.y + 0.14;
      const sec = p.sectorId ?? 1;
      pushContactShadow(p.s, p.x, gY, p.z, 5.2 * p.scale, 7.4 * p.scale, 1.65 * p.scale, sec);
    }
    // (b) Copacabana central median dual-arm LED lamp posts (median top = mp.y + 0.03 = f.posY + 0.11)
    for (let i = 0; i < medianPoles.length; i++) {
      const mp = medianPoles[i];
      pushContactShadow(mp.s, mp.x, mp.y + 0.03, mp.z, 2.15, 4.2, 0.65, 1);
    }
    // (c) Copacabana & Barra coastal almond trees (almondPlacements: first 32 in S1 sidewalk, last 8 in S3 verge)
    for (let i = 0; i < almondPlacements.length; i++) {
      const a = almondPlacements[i];
      const isS1 = i < 32;
      const gY = isS1 ? a.y + 0.115 : a.y + 0.06;
      pushContactShadow(a.s, a.x, gY, a.z, 5.0 * a.scale, 6.6 * a.scale, 1.25 * a.scale, isS1 ? 1 : 3);
    }
    // (d) Imperial palms (6 Copacabana Palace + 8 Barra condos)
    for (let i = 0; i < imperialPlacements.length; i++) {
      const ip = imperialPlacements[i];
      const isS1 = i < 6;
      pushContactShadow(ip.s, ip.x, ip.y + 0.10, ip.z, 4.8 * ip.scale, 7.2 * ip.scale, 1.8 * ip.scale, isS1 ? 1 : 3);
    }
    // (e) Barra coastal restinga roadside trees
    for (let i = 0; i < restTreeList.length; i++) {
      const tr = restTreeList[i];
      pushContactShadow(tr.s, tr.x, tr.y + 0.15, tr.z, 4.4 * tr.sc, 5.8 * tr.sc, 1.15 * tr.sc, 3);
    }
    // (f) Copacabana 3-belt real arborization (Faixa A canteiro + Faixa B calçada -R + Faixa C postos +R)
    for (let i = 0; i < copaRealTrees.length; i++) {
      const tr = copaRealTrees[i];
      pushContactShadow(tr.s, tr.x, tr.groundY, tr.z, tr.canopyR * 2.05, tr.canopyR * 2.65, tr.height * 0.28, 1);
    }

    addSpatialInstancedChunks(
      contactShadows,
      350,
      contactShadowGeom,
      contactShadowMat,
      (cs, inst, i) => {
        this.dummy.position.set(cs.x, cs.y, cs.z);
        this.dummy.rotation.set(0, cs.yaw, 0);
        this.dummy.scale.set(cs.sx, 1, cs.sz);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      },
      { renderOrder: 6, registerCanopyChunk: true }
    );

    // 4 Moored Tapered Wooden Fishing Boats right at waterline y = waterY - 0.10 m (white hull + blue/red sheer stripe + low cabin)
    const createTaperedBoatHullGeometry = (halfW: number, halfL: number, depth: number): THREE.BufferGeometry => {
      const sh = new THREE.Shape();
      sh.moveTo(0, -halfL); // Sharp pointed bow
      sh.lineTo(halfW * 0.72, -halfL * 0.42);
      sh.lineTo(halfW, halfL * 0.18);
      sh.lineTo(halfW * 0.84, halfL); // Flat transom stern
      sh.lineTo(-halfW * 0.84, halfL);
      sh.lineTo(-halfW, halfL * 0.18);
      sh.lineTo(-halfW * 0.72, -halfL * 0.42);
      sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 1 });
      g.rotateX(Math.PI * 0.5);
      return this.trackGeo(g);
    };
    const boatHullGeom = createTaperedBoatHullGeometry(1.02, 3.20, 0.82);
    const boatStripeGeom = createTaperedBoatHullGeometry(1.06, 3.24, 0.22);
    const boatCabinGeom = this.trackGeo(new THREE.BoxGeometry(1.28, 0.88, 1.75));
    const boatCabinRoofGeom = this.trackGeo(new THREE.BoxGeometry(1.42, 0.12, 1.92));
    const boatGlassGeom = this.trackGeo(new THREE.BoxGeometry(1.32, 0.34, 0.92));
    const boatWhiteMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xeef1f4, roughness: 0.72, metalness: 0.0 })
    );
    const boatBlueStripeMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.68, metalness: 0.0 })
    );
    const boatRedStripeMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.68, metalness: 0.0 })
    );
    const boatGlassMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.32, metalness: 0.15 })
    );

    const boatSpecs = [
      { x: 22.8, z: 11.4, yaw: 0.42, stripeRed: false, phase: 0.2 },
      { x: 24.8, z: 1.6, yaw: -0.38, stripeRed: true, phase: 1.5 },
      { x: 16.4, z: 16.2, yaw: 1.05, stripeRed: false, phase: 2.9 },
      { x: 19.6, z: -11.2, yaw: -1.18, stripeRed: true, phase: 4.1 },
    ];
    for (let i = 0; i < boatSpecs.length; i++) {
      const bs = boatSpecs[i];
      const boat = new THREE.Group();
      const stripeMat = bs.stripeRed ? boatRedStripeMat : boatBlueStripeMat;
      const hull = new THREE.Mesh(boatHullGeom, boatWhiteMat);
      hull.position.y = 0.62; // Keel sits at local -0.20 (world waterY - 0.30 m), gunwale at +0.62
      const stripe = new THREE.Mesh(boatStripeGeom, stripeMat);
      stripe.position.y = 0.56;
      const cabin = new THREE.Mesh(boatCabinGeom, boatWhiteMat);
      cabin.position.set(0, 1.02, 0.42);
      const cabinRoof = new THREE.Mesh(boatCabinRoofGeom, stripeMat);
      cabinRoof.position.set(0, 1.50, 0.42);
      const cabinGlass = new THREE.Mesh(boatGlassGeom, boatGlassMat);
      cabinGlass.position.set(0, 1.12, 0.22);
      boat.add(hull, stripe, cabin, cabinRoof, cabinGlass);
      boat.position.set(bs.x, -0.10, bs.z);
      boat.rotation.y = bs.yaw;
      islandGroup.add(boat);
      this.floatingProps.push({
        mesh: boat,
        baseY: -0.10,
        phase: bs.phase,
        ampY: 0.055,
        rollAmp: 0.045,
        pitchAmp: 0.025,
        baseYaw: bs.yaw,
      });
    }

    islandGroup.traverse((obj) => {
      obj.castShadow = false;
      obj.receiveShadow = false;
    });
    this.group.add(islandGroup);

    // Final static-scene hygiene pass: disable shadows on all scenery, ensure InstancedMesh bounding spheres,
    // and freeze static transform matrices (skipping animated sky/mist/floating-boat nodes & their parents)
    const dynamicNodes = new Set<THREE.Object3D>([
      this.group,
      this.skyCloudRingGroup,
      islandGroup,
    ]);
    const markDynamicWithAncestors = (node: THREE.Object3D): void => {
      let cur: THREE.Object3D | null = node;
      while (cur) {
        dynamicNodes.add(cur);
        if (cur === this.group) break;
        cur = cur.parent;
      }
    };
    markDynamicWithAncestors(this.skyCloudRingGroup);
    for (let i = 0; i < this.floatingProps.length; i++) {
      markDynamicWithAncestors(this.floatingProps[i].mesh);
    }

    this.group.traverse((obj) => {
      obj.castShadow = false;
      obj.receiveShadow = false;
      if (obj instanceof THREE.InstancedMesh && obj.boundingSphere === null) {
        obj.computeBoundingSphere();
      }
      if (!dynamicNodes.has(obj)) {
        obj.matrixAutoUpdate = false;
        obj.updateMatrix();
      }
    });
    this.group.updateMatrixWorld(true);
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  private trackTex<T extends THREE.Texture>(tex: T): T {
    this.textures.push(tex);
    return tex;
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public update(
    elapsedSec: number,
    distanceMeters: number,
    _atmosphere: RioAtmosphereSample
  ): void {
    if (!this.group.visible) return;

    // 0. Symmetric circular bidirectional visibility for Sector 2 canopy chunks (650 m ahead & behind; covers reverse/look-back)
    const playerS =
      ((distanceMeters % RIO_SPLINE_LENGTH_METERS) + RIO_SPLINE_LENGTH_METERS) %
      RIO_SPLINE_LENGTH_METERS;
    for (let i = 0; i < this.canopyChunks.length; i++) {
      const chunk = this.canopyChunks[i];
      const rawDiff = Math.abs(chunk.midS - playerS);
      const distS = Math.min(rawDiff, RIO_SPLINE_LENGTH_METERS - rawDiff);
      chunk.mesh.visible = distS <= chunk.halfSpanS + 650;
    }

    // 1. Subtle animated nocturnal ocean wave shimmer (#050e1f deep midnight navy, ZERO vertex/instance rewrites)
    this.oceanTex.offset.set((elapsedSec * 0.012) % 1, (elapsedSec * 0.008) % 1);
    this.oceanMat.color.setHex(0x050e1f);
    this.oceanMat.emissive.setHex(0x07152e);
    this.oceanMat.emissiveIntensity = 0.10 + 0.015 * Math.sin(elapsedSec * 1.4);

    // 1b. Slow nocturnal sky cloud drift (polar zenith fade intact, subtle opacity <= 0.18, ZERO per-frame allocations)
    this.skyCloudTex.offset.set((elapsedSec * 0.0022) % 1, (elapsedSec * 0.0006) % 1);
    this.skyCloudRingGroup.rotation.y = elapsedSec * 0.0018;
    this.skyCloudMat.color.setHex(0x2e4266);
    this.skyCloudBankMat.color.setHex(0x26395c);

    // 1c. Vista Ring nocturnal horizon silhouette sync (ZERO allocations)
    this.vistaRingMat.color.setHex(0x14223a);
    this.vistaRingMat.opacity = 0.54;

    // 2. Nocturnal street lamps (#ffb347, 1.2), tunnel luminaires, beach kiosks & lit building windows
    this.lampGlowMat.emissiveIntensity = 1.2;
    this.tunnelLampMat.emissiveIntensity = 1.95 + 0.18 * Math.sin(elapsedSec * 2.4);
    this.tunnel2LampMat.emissiveIntensity = 1.30 + 0.10 * Math.sin(elapsedSec * 2.4);
    this.kioskWarmMat.emissiveIntensity = 1.05;
    this.barraBldgMat.emissiveIntensity = 0.92;
    this.barraBldgAltMat.emissiveIntensity = 0.85;

    // 3. Gentle lagoon wave bobbing for Ilha dos Pescadores boats & jet skis (zero allocations)
    for (let i = 0; i < this.floatingProps.length; i++) {
      const fp = this.floatingProps[i];
      const t = elapsedSec * 1.7 + fp.phase;
      fp.mesh.position.y = fp.baseY + Math.sin(t) * fp.ampY;
      fp.mesh.rotation.x = Math.cos(t * 0.85) * fp.pitchAmp;
      fp.mesh.rotation.y = fp.baseYaw + Math.sin(t * 0.45) * 0.035;
      fp.mesh.rotation.z = Math.sin(t * 1.15 + 0.8) * fp.rollAmp;
    }
  }

  public dispose(): void {
    for (let i = 0; i < this.textures.length; i++) {
      this.textures[i].dispose();
    }
    for (let i = 0; i < this.geometries.length; i++) {
      this.geometries[i].dispose();
    }
    for (let i = 0; i < this.materials.length; i++) {
      this.materials[i].dispose();
    }
  }
}
