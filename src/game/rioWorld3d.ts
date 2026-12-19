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

export interface RioWorld3DOptions {
  asphaltMaterial: THREE.MeshStandardMaterial;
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
const OCEAN_SIZE_M = 24000;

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
    ctx.fillStyle = '#f3dea2';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 1500; i++) {
      const gx = Math.floor(hash01(i * 4.3) * size);
      const gy = Math.floor(hash01(i * 8.9) * size);
      ctx.fillStyle =
        i % 3 === 0 ? 'rgba(217, 179, 102, 0.32)' : 'rgba(254, 243, 199, 0.36)';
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

function createCoastalGrassTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#3f7d3a';
    ctx.fillRect(0, 0, size, size);
    // Subtle restinga sand transition on outer edge
    const grad = ctx.createLinearGradient(size * 0.65, 0, size, 0);
    grad.addColorStop(0, 'rgba(236, 214, 148, 0)');
    grad.addColorStop(1, 'rgba(236, 214, 148, 0.85)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 1200; i++) {
      const gx = Math.floor(hash01(i * 5.7) * size);
      const gy = Math.floor(hash01(i * 13.1) * size);
      ctx.fillStyle =
        i % 2 === 0 ? 'rgba(22, 101, 52, 0.34)' : 'rgba(134, 239, 172, 0.16)';
      ctx.fillRect(gx, gy, 2, 4);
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

function createOceanWaveTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0c6b9c';
    ctx.fillRect(0, 0, size, size);

    for (let r = 0; r < 16; r++) {
      const yBase = (r / 16) * size;
      ctx.strokeStyle =
        r % 3 === 0 ? 'rgba(186, 230, 253, 0.24)' : 'rgba(56, 189, 248, 0.16)';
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
        i % 2 === 0 ? 'rgba(224, 242, 254, 0.18)' : 'rgba(3, 105, 161, 0.25)';
      ctx.fillRect(gx, gy, 5, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(308, 308);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createCoastalBuildingTexture(modern: boolean): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const w = 256;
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
    diffCtx.fillStyle = modern ? '#f8fafc' : '#f4f1ea';
    diffCtx.fillRect(0, 0, w, h);
    emCtx.fillStyle = '#000000';
    emCtx.fillRect(0, 0, w, h);

    if (modern) {
      // Barra da Tijuca modern condo tower: bright horizontal balcony slabs + blue-teal reflective glass
      const cols = 6;
      const rows = 18;
      const padX = 10;
      const padY = 12;
      const cellW = (w - padX * 2) / cols;
      const cellH = (h - padY * 2) / rows;

      for (let r = 0; r < rows; r++) {
        const yFloor = padY + r * cellH;
        // White concrete balcony slab + shadow under-lip
        diffCtx.fillStyle = '#ffffff';
        diffCtx.fillRect(0, yFloor + cellH - 8, w, 6);
        diffCtx.fillStyle = 'rgba(15, 23, 42, 0.22)';
        diffCtx.fillRect(0, yFloor + cellH - 2, w, 3);

        for (let c = 0; c < cols; c++) {
          const wx = padX + c * cellW + 3;
          const wy = yFloor + 3;
          const ww = cellW - 6;
          const wh = cellH - 12;
          const lit = hash01(r * 31 + c * 17 + 19) > 0.72;
          if (lit) {
            diffCtx.fillStyle = '#fef08a';
            emCtx.fillStyle = '#fde047';
            emCtx.fillRect(wx, wy, ww, wh);
          } else {
            diffCtx.fillStyle = (r + c) % 3 === 0 ? '#164e63' : '#1e3a5f';
          }
          diffCtx.fillRect(wx, wy, ww, wh);
          // Crisp glass reflection diagonal streak
          if (!lit) {
            diffCtx.fillStyle = 'rgba(186, 230, 253, 0.22)';
            diffCtx.fillRect(wx + 2, wy + 2, Math.max(2, ww * 0.28), wh - 4);
          }
        }
      }
      // Subtle lobby glass podium at base
      diffCtx.fillStyle = '#0f172a';
      diffCtx.fillRect(0, h - 26, w, 26);
      diffCtx.fillStyle = '#bae6fd';
      diffCtx.fillRect(14, h - 20, w - 28, 12);
      emCtx.fillStyle = '#fde68a';
      emCtx.fillRect(18, h - 18, w - 36, 8);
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

      // Ground-floor commercial storefront & colorful cafe/boutique marquees & awnings
      diffCtx.fillStyle = '#334155';
      diffCtx.fillRect(0, h - 38, w, 38);
      diffCtx.fillStyle = '#cbd5e1';
      diffCtx.fillRect(0, h - 41, w, 5);
      const awningColors = ['#dc2626', '#0284c7', '#16a34a', '#ea580c', '#475569'];
      for (let s = 0; s < 4; s++) {
        const sx = 10 + s * 58;
        diffCtx.fillStyle = awningColors[s % awningColors.length];
        diffCtx.fillRect(sx, h - 36, 50, 11);
        diffCtx.fillStyle = 'rgba(255, 255, 255, 0.22)';
        diffCtx.fillRect(sx, h - 36, 50, 3);
        // Dark glass storefront beneath awning
        diffCtx.fillStyle = '#0f172a';
        diffCtx.fillRect(sx + 3, h - 25, 44, 21);
        diffCtx.fillStyle = 'rgba(148, 163, 184, 0.25)';
        diffCtx.fillRect(sx + 5, h - 23, 16, 17);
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

function createCopacabanaPalaceTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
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

        // Tall recessed dark slate-navy neoclassical glass/shutter aperture
        ctx.fillStyle = '#1b2636';
        if (f === 0) {
          ctx.beginPath();
          ctx.arc(wx + ww * 0.5, wy + ww * 0.45, ww * 0.5, Math.PI, 0);
          ctx.lineTo(wx + ww, wy + wh);
          ctx.lineTo(wx, wy + wh);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillRect(wx, wy, ww, wh);
        }

        // Subtle warm ivory interior drapery reflection (restrained, non-neon)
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

    // Grand Ground-Floor Rusticated Arcade (Dark Arched Colonnade + Discreet Navy/Cream Awnings)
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

      // Deep shaded dark arcade opening
      ctx.fillStyle = '#182230';
      ctx.beginPath();
      ctx.arc(ax + aw * 0.5, ay + aw * 0.5, aw * 0.5, Math.PI, 0);
      ctx.lineTo(ax + aw, ay + ah);
      ctx.lineTo(ax, ay + ah);
      ctx.closePath();
      ctx.fill();

      // Discreet navy-blue & cream striped awning tucked neatly at arch springline
      const awnY = ay + aw * 0.44;
      const stripeW = aw / 5;
      for (let s = 0; s < 5; s++) {
        ctx.fillStyle = s % 2 === 0 ? '#1e3a5f' : '#ebe6dc';
        ctx.fillRect(ax + s * stripeW, awnY, stripeW + 0.5, 10);
      }
      ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
      ctx.fillRect(ax, awnY + 10, aw, 4);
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

function createTijucaRockSlopeTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Neutral-bright mineral rock + moss grain so vertexColors tint cleanly across sectors
    ctx.fillStyle = '#b4b8be';
    ctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 42; i++) {
      const x = Math.floor(hash01(i * 5.1) * size);
      const y = Math.floor(hash01(i * 9.7) * size);
      const rw = 24 + Math.floor(hash01(i * 3.3) * 52);
      const rh = 12 + Math.floor(hash01(i * 7.9) * 32);
      ctx.fillStyle =
        i % 3 === 0
          ? 'rgba(51, 65, 85, 0.34)'
          : i % 3 === 1
            ? 'rgba(226, 232, 240, 0.24)'
            : 'rgba(101, 163, 13, 0.20)';
      ctx.fillRect(x, y, rw, rh);
    }

    for (let i = 0; i < 1600; i++) {
      const gx = Math.floor(hash01(i * 6.7) * size);
      const gy = Math.floor(hash01(i * 11.3) * size);
      ctx.fillStyle =
        i % 2 === 0 ? 'rgba(15, 23, 42, 0.16)' : 'rgba(241, 245, 249, 0.14)';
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
    // Neutral matte shotcrete / excavated carioca rock base
    ctx.fillStyle = '#53585f';
    ctx.fillRect(0, 0, w, h);

    // Scale 1 (macro): tileable soft organic rock dampness & mineral blotches (wrapped 3x3 for seamless tiling)
    for (let i = 0; i < 42; i++) {
      const cx = hash01(i * 3.17 + 1.3) * w;
      const cy = hash01(i * 5.71 + 2.7) * h;
      const rad = 24 + hash01(i * 7.33 + 0.9) * 46;
      const tone = i % 4;
      const rgbaInner =
        tone === 0
          ? 'rgba(34, 38, 44, 0.24)'
          : tone === 1
            ? 'rgba(112, 118, 126, 0.19)'
            : tone === 2
              ? 'rgba(78, 72, 64, 0.17)'
              : 'rgba(46, 51, 58, 0.22)';
      const rgbaOuter = 'rgba(83, 88, 95, 0.0)';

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
  const geom = new THREE.CylinderGeometry(0.16, 0.28, 7.6, 7, 6);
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

    const segs = 4;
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
  // Asymmetric 2-lobe low-poly coastal almond canopy (40 tris total; replaces flattened disc)
  const lobeA = new THREE.IcosahedronGeometry(2.55, 0);
  lobeA.scale(1.32, 0.64, 1.18);
  lobeA.rotateX(0.08);
  lobeA.rotateY(0.35);
  lobeA.rotateZ(-0.06);

  const lobeB = new THREE.IcosahedronGeometry(2.05, 0);
  lobeB.scale(1.18, 0.58, 1.08);
  lobeB.rotateX(-0.06);
  lobeB.rotateY(-0.48);
  lobeB.rotateZ(0.10);

  const combined = combineGeometries([
    { geom: lobeA, x: -0.45, y: 4.25, z: 0.25 },
    { geom: lobeB, x: 1.35, y: 4.72, z: -0.55 },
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
  private readonly lampGlowMat: THREE.MeshStandardMaterial;
  private readonly tunnelLampMat: THREE.MeshStandardMaterial;
  private readonly tunnel2LampMat: THREE.MeshStandardMaterial;
  private readonly kioskWarmMat: THREE.MeshStandardMaterial;
  private readonly zonaSulBldgMat: THREE.MeshStandardMaterial;
  private readonly barraBldgMat: THREE.MeshStandardMaterial;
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
    const curbTex = this.trackTex(createCurbZebraTexture());
    const urbanCurbTex = this.trackTex(createUrbanCurbTexture());
    const copaTex = this.trackTex(createCopacabanaWaveTexture());
    const bikeTex = this.trackTex(createBarraBikeLaneTexture());
    const stoneTex = this.trackTex(createStoneGuardrailTexture());
    const dirtTex = this.trackTex(createDirtShoulderTexture());
    const sandTex = this.trackTex(createSandTexture());
    const grassTex = this.trackTex(createCoastalGrassTexture());
    const medianTex = this.trackTex(createMedianStoneTexture());
    const slopeRockTex = this.trackTex(createTijucaRockSlopeTexture());
    this.oceanTex = this.trackTex(createOceanWaveTexture());
    const zonaSulTex = createCoastalBuildingTexture(false);
    const barraTex = createCoastalBuildingTexture(true);
    this.textures.push(zonaSulTex.map, zonaSulTex.emissiveMap, barraTex.map, barraTex.emissiveMap);
    const gantryTex = this.trackTex(createStartFinishBannerTexture());
    const startLineTex = this.trackTex(createCheckeredStartLineTexture());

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
    const rightSkirtMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.92,
        metalness: 0.03,
        side: THREE.DoubleSide,
      })
    );
    const leftSkirtMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: slopeRockTex,
        vertexColors: true,
        roughness: 0.91,
        metalness: 0.03,
        side: THREE.DoubleSide,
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
    const asphaltMesh = new THREE.Mesh(this.trackGeo(asphaltGeom), options.asphaltMaterial);
    asphaltMesh.receiveShadow = true;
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

    // Left & Right raised zebra curbs (+RIO_CURB_STEP_HEIGHT_M = +0.035m, 0.85m wide)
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
          // Outer top (-curbOuterW) -> inner top (-halfRoadW) -> inner asphalt base (-halfRoadW, 0)
          writeVertex(
            positions,
            normals,
            baseIdx,
            f,
            -f.curbOuterW,
            RIO_CURB_STEP_HEIGHT_M,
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
            -f.halfRoadW,
            0,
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

    // Discrete concrete technical walkway on LEFT side inside both tunnels (right side covered cleanly by horizontal cycMesh)
    const tunnelWalkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x475569,
        roughness: 0.88,
        metalness: 0.06,
      })
    );
    this.group.add(
      buildShoulderRange(810, 917, -1, tunnelWalkMat, 1.0, 10, 10, 0.038, -0.06),
      buildShoulderRange(2309, 2404, -1, tunnelWalkMat, 1.0, 6, 6, 0.038, -0.06)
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

    // Continuous flat horizontal +R red cycleway ([halfRoadW + 0.23, halfRoadW + 2.43], 2.20m) & separator ([+0.05, +0.23])
    // Used in Copacabana (7210..7500..2440m) and Barra (5485..6930m) so it flows C1-continuously into Tunnel 1 & Tunnel 2!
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
    const buildRightCyclewayRibbon = (startRing: number, endRing: number): void => {
      const count = endRing - startRing + 1;
      const cPos = new Float32Array(count * 2 * 3);
      const cNorm = new Float32Array(count * 2 * 3);
      const cUv = new Float32Array(count * 2 * 2);
      const sPos = new Float32Array(count * 4 * 3);
      const sUv = new Float32Array(count * 4 * 2);
      for (let li = 0; li < count; li++) {
        const gi = startRing + li;
        const wi = ((gi % WORLD_SEGMENTS) + WORLD_SEGMENTS) % WORLD_SEGMENTS;
        const f = frames[wi];
        const v = (gi * WORLD_STEP_M) / 6.0;
        const rLen = Math.hypot(f.rightX, f.rightZ) || 1;
        const hrx = f.rightX / rLen;
        const hrz = f.rightZ / rLen;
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

    const copaCycleStartRing = Math.round((7210 - RIO_SPLINE_LENGTH_METERS) / WORLD_STEP_M); // -97 (exact Tunnel 2 exit)
    const copaCycleEndRing = Math.round(2440 / WORLD_STEP_M); // 813 (exact Tunnel 1 entry)
    const barraCycleStartRing = Math.round(5495 / WORLD_STEP_M); // 1832 (post-Bridge)
    const barraCycleEndRing = Math.round(6930 / WORLD_STEP_M); // 2310 (exact Tunnel 2 entry)
    buildRightCyclewayRibbon(copaCycleStartRing, copaCycleEndRing);
    buildRightCyclewayRibbon(barraCycleStartRing, barraCycleEndRing);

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
    this.group.add(
      // Copacabana -R dedicated gray parallel-parking bay: [-(halfRoadW + 2.60), -halfRoadW] (2.60 m)
      buildSidewalkApron(s1StartIdx, s1StopIdx, -1, copaParkingLaneMat, 2.60, 0.0, 0.038, true),
      // Copacabana -R Portuguese-wave building sidewalk: [-(halfRoadW + 6.40), -(halfRoadW + 2.60)] (3.80 m)
      buildSidewalkApron(s1StartIdx, s1StopIdx, -1, copaApronMat, 3.80, 2.60, 0.095, true),
      // Copacabana +R beachfront Portuguese-wave promenade: [halfRoadW + 2.43, halfRoadW + 7.63] (5.20 m)
      buildSidewalkApron(s1StartIdx, s1StopIdx, 1, copaApronMat, 5.20, 2.43, 0.095, true),
      // Barra -R clean condo sidewalk (no bike lane on -R!) & +R beachfront walkway outside +R cycleway
      buildSidewalkApron(s3StartIdx, s3StopIdx, -1, barraApronMat, 2.0, 0.0, 0.065, false),
      buildSidewalkApron(s3StartIdx, s3StopIdx, 1, barraApronMat, 1.8, 2.43, 0.075, true)
    );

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
    // 5. SIDE TERRAIN SKIRTS (RIGHT: +wallHalfW -> +wallHalfW+38m | LEFT: -wallHalfW -> -wallHalfW-48m)
    //    Drops cleanly below OCEAN_Y across Lagoon Bridge [5100..5500] so open water surrounds both sides
    // ------------------------------------------------------------------------
    const buildTerrainSkirt = (side: -1 | 1): THREE.Mesh => {
      const strip = buildStripFromSamples(
        WORLD_RING_COUNT,
        false,
        true,
        (i, pos, norm, uv, colors, _p0, u0) => {
          const f = frames[i];
          const s = i === WORLD_SEGMENTS ? RIO_SPLINE_LENGTH_METERS : f.s;
          const v = s / SKIRT_UV_REPEAT_M;

          const inS2 =
            smoothstep(RIO_SECTOR_1_END - 130, RIO_SECTOR_1_END + 130, s) *
            (1 - smoothstep(RIO_SECTOR_2_END - 140, RIO_SECTOR_2_END + 140, s));
          const inS3 =
            smoothstep(RIO_SECTOR_2_END - 140, RIO_SECTOR_2_END + 140, s) *
            (1 - smoothstep(6940, 7200, s));
          const inS1 = Math.max(0, 1 - inS2 - inS3);
          const bridgeMask = getBridgeMask(s);
          const tunFactor = getRioTunnelFactor(s);
          const tunClear = smoothstep(0.02, 0.25, tunFactor);

          const cOffset = i * 6;
          if (side > 0) {
            // Right skirt: grounded under beach/promenade outside tunnels, plunging continuously to y = -13.0 m (<= -12 m)
            // Keep outerLat wide across bridge approaches (4950..5750 m) while smoothly submerging underwater (zero headland tear!)
            const baseInnerLatR = f.wallHalfW - 0.15 + tunClear * 12.2;
            const innerLat =
              baseInnerLatR * (1 - bridgeMask) + (f.halfRoadW - 0.15) * bridgeMask;
            const outerLat = f.wallHalfW + 52.0 + inS2 * 12.0;
            const innerY = (f.posY - 0.18 - tunClear * 1.5) * (1 - bridgeMask) + -11.5 * bridgeMask;
            const outerDropWorldY = -13.0;

            const pIn = i * 6;
            pos[pIn] = f.posX + f.rightX * innerLat;
            pos[pIn + 1] = innerY;
            pos[pIn + 2] = f.posZ + f.rightZ * innerLat;

            pos[pIn + 3] = f.posX + f.rightX * outerLat;
            pos[pIn + 4] = outerDropWorldY;
            pos[pIn + 5] = f.posZ + f.rightZ * outerLat;

            norm[pIn] = f.upX;
            norm[pIn + 1] = f.upY;
            norm[pIn + 2] = f.upZ;
            norm[pIn + 3] = f.upX;
            norm[pIn + 4] = f.upY;
            norm[pIn + 5] = f.upZ;

            if (colors) {
              // Inner edge: golden sand in S1, mossy slate/granite in S2, grass/sand in S3
              colors[cOffset] = inS1 * 0.94 + inS2 * 0.28 + inS3 * 0.32;
              colors[cOffset + 1] = inS1 * 0.85 + inS2 * 0.44 + inS3 * 0.56;
              colors[cOffset + 2] = inS1 * 0.58 + inS2 * 0.30 + inS3 * 0.28;
              // Outer edge: wet shoreline sand in S1/S3, granite/forest in S2
              colors[cOffset + 3] = inS1 * 0.84 + inS2 * 0.24 + inS3 * 0.82;
              colors[cOffset + 4] = inS1 * 0.75 + inS2 * 0.38 + inS3 * 0.72;
              colors[cOffset + 5] = inS1 * 0.5 + inS2 * 0.26 + inS3 * 0.48;
            }
          } else {
            // Left skirt: flush under curb/sidewalk outside tunnels, submerged cleanly to -13.0 m across Lagoon Bridge
            const baseInnerLatL = f.wallHalfW - 0.15 + tunClear * 12.2;
            const urbanReach = 48.0 + (inS1 + inS3) * 60.0;
            const outerLat = -(f.wallHalfW + urbanReach);
            const innerLat = -(
              baseInnerLatL * (1 - bridgeMask) +
              (f.halfRoadW - 0.15) * bridgeMask
            );
            // Smooth natural climb into Tijuca mountain ridge starting AFTER clearing the Tunnel 1 exit curve (s >= 2785m)
            const s2RidgeClimb = smoothstep(2785, 2920, s);
            const outerY =
              (f.posY - 0.22 * (1 - inS2) + 14.5 * inS2 * s2RidgeClimb) * (1 - bridgeMask) +
              -13.0 * bridgeMask;
            const innerY = (f.posY - 0.16 - tunClear * 1.5) * (1 - bridgeMask) + -11.5 * bridgeMask;

            const pIn = i * 6;
            pos[pIn] = f.posX + f.rightX * outerLat;
            pos[pIn + 1] = outerY;
            pos[pIn + 2] = f.posZ + f.rightZ * outerLat;

            pos[pIn + 3] = f.posX + f.rightX * innerLat;
            pos[pIn + 4] = innerY;
            pos[pIn + 5] = f.posZ + f.rightZ * innerLat;

            norm[pIn] = f.upX;
            norm[pIn + 1] = f.upY;
            norm[pIn + 2] = f.upZ;
            norm[pIn + 3] = f.upX;
            norm[pIn + 4] = f.upY;
            norm[pIn + 5] = f.upZ;

            if (colors) {
              // Outer continent slope: urban concrete in S1/S3, granite rock + mossy rainforest ridge in S2
              colors[cOffset] = inS1 * 0.72 + inS2 * 0.32 + inS3 * 0.68;
              colors[cOffset + 1] = inS1 * 0.73 + inS2 * 0.46 + inS3 * 0.69;
              colors[cOffset + 2] = inS1 * 0.71 + inS2 * 0.30 + inS3 * 0.62;
              // Inner edge near shoulder: exposed granite + mossy base in S2
              colors[cOffset + 3] = inS1 * 0.78 + inS2 * 0.42 + inS3 * 0.76;
              colors[cOffset + 4] = inS1 * 0.82 + inS2 * 0.52 + inS3 * 0.80;
              colors[cOffset + 5] = inS1 * 0.78 + inS2 * 0.36 + inS3 * 0.72;
            }
          }

          uv[u0] = 0;
          uv[u0 + 1] = v;
          uv[u0 + 2] = 1;
          uv[u0 + 3] = v;
        }
      );

      // Stitch normals smoothly across s=0/7500 seam
      const normAttr = strip.geometry.attributes.normal as THREE.BufferAttribute;
      for (let k = 0; k < 2; k++) {
        const iStart = k;
        const iEnd = WORLD_SEGMENTS * 2 + k;
        const nx = (normAttr.getX(iStart) + normAttr.getX(iEnd)) * 0.5;
        const ny = (normAttr.getY(iStart) + normAttr.getY(iEnd)) * 0.5;
        const nz = (normAttr.getZ(iStart) + normAttr.getZ(iEnd)) * 0.5;
        const len = Math.max(1e-6, Math.hypot(nx, ny, nz));
        normAttr.setXYZ(iStart, nx / len, ny / len, nz / len);
        normAttr.setXYZ(iEnd, nx / len, ny / len, nz / len);
      }

      const mesh = new THREE.Mesh(
        this.trackGeo(strip.geometry),
        side > 0 ? rightSkirtMat : leftSkirtMat
      );
      mesh.renderOrder = -1;
      return mesh;
    };

    this.group.add(buildTerrainSkirt(-1), buildTerrainSkirt(1));

    // ------------------------------------------------------------------------
    // 6. STATIC WORLD OCEAN (7,500 x 7,500 m AT y = -1.35 m CENTERED ON CIRCUIT)
    // ------------------------------------------------------------------------
    const summary = getRioSplineGeometrySummary();
    const centerX = (summary.minX + summary.maxX) * 0.5;
    const centerZ = (summary.minZ + summary.maxZ) * 0.5;

    const oceanGeom = this.trackGeo(new THREE.PlaneGeometry(OCEAN_SIZE_M, OCEAN_SIZE_M, 1, 1));
    oceanGeom.rotateX(-Math.PI / 2);
    this.oceanMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.oceanTex,
        color: 0x0ea5e9,
        roughness: 0.24,
        metalness: 0.34,
        emissive: 0x0369a1,
        emissiveIntensity: 0.16,
      })
    );
    const oceanMesh = new THREE.Mesh(oceanGeom, this.oceanMat);
    oceanMesh.position.set(centerX, OCEAN_Y, centerZ);
    oceanMesh.renderOrder = -5;
    this.group.add(oceanMesh);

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

    const massifMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x284426,
        roughness: 0.90,
        metalness: 0.0,
        emissive: 0x101d10,
        emissiveIntensity: 0.14,
        flatShading: true,
        fog: false,
      })
    );
    const graniteMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x585c60,
        roughness: 0.90,
        metalness: 0.0,
        emissive: 0x1b1f24,
        emissiveIntensity: 0.16,
        flatShading: true,
        fog: false,
      })
    );

    // Pre-compute Pão de Açúcar & Copacabana reference anchors so Cristo Redentor faces Copacabana / Pão de Açúcar
    sampleRioSplineInto(lmScratch, 820);
    const paoPos = enforceLandmarkClearance(
      lmScratch.posX + lmScratch.rightX * 340 + lmScratch.tangentX * 140,
      lmScratch.posZ + lmScratch.rightZ * 340 + lmScratch.tangentZ * 140,
      200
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

    // Corcovado Mountain: steep layered faceted granite peak (#585c60) + forested lower shoulders (#284426)
    // Buried base worldY = -42.0 m (<= -35 m), flat summit plateau at worldY = 232.0 m, fog: false
    const corcovadoBaseY = -42.0;
    const corcovadoPlateauY = 232.0;
    const corcovadoGroup = new THREE.Group();
    corcovadoGroup.position.set(corcovadoPos.x, 0, corcovadoPos.z);

    // Sheer steep Corcovado granite peak rising from buried -42m base to flat 232m summit terrace
    const corcPeakGeom = this.trackGeo(
      buildFacetedPeakLathe(
        [
          [172, corcovadoBaseY],
          [148, 8],
          [116, 62],
          [82, 118],
          [56, 166],
          [38, 204],
          [23, 226],
          [17.5, corcovadoPlateauY],
          [0.01, corcovadoPlateauY],
        ],
        12,
        0.16,
        0.11,
        0.04,
        -0.02,
        corcovadoBaseY,
        19
      )
    );
    const corcPeakMesh = new THREE.Mesh(corcPeakGeom, graniteMat);

    // Steep layered granite cliff buttresses flanking Corcovado's sheer upper rock walls
    const corcButtressSpecs = [
      { x: -34, z: 22, rBot: 64, rTop: 18, h: 218, yBot: corcovadoBaseY, ry: 0.45 },
      { x: 32, z: -20, rBot: 58, rTop: 15, h: 204, yBot: corcovadoBaseY, ry: -0.82 },
      { x: 16, z: 36, rBot: 54, rTop: 14, h: 186, yBot: corcovadoBaseY, ry: 1.55 },
    ];
    for (let i = 0; i < corcButtressSpecs.length; i++) {
      const b = corcButtressSpecs[i];
      const bg = this.trackGeo(new THREE.CylinderGeometry(b.rTop, b.rBot, b.h, 7, 2));
      const bm = new THREE.Mesh(bg, graniteMat);
      bm.position.set(b.x, b.yBot + b.h * 0.5, b.z);
      bm.rotation.y = b.ry;
      corcovadoGroup.add(bm);
    }

    // Forested Tijuca lower shoulders & foothills firmly buried at world y = -42 m
    const corcFoothillSpecs = [
      { x: massifPos.x - corcovadoPos.x, z: massifPos.z - corcovadoPos.z, rTop: 82, rBot: 220, h: 146, sx: 1.25, sz: 1.12, ry: 0.3 },
      { x: -58, z: 46, rTop: 68, rBot: 178, h: 138, sx: 1.16, sz: 1.04, ry: 1.2 },
      { x: 52, z: -56, rTop: 62, rBot: 168, h: 128, sx: 1.08, sz: 1.18, ry: -0.9 },
      { x: -18, z: -48, rTop: 72, rBot: 184, h: 150, sx: 1.12, sz: 1.08, ry: 2.1 },
    ];
    for (let i = 0; i < corcFoothillSpecs.length; i++) {
      const fh = corcFoothillSpecs[i];
      const fg = this.trackGeo(new THREE.CylinderGeometry(fh.rTop, fh.rBot, fh.h, 8, 1));
      fg.scale(fh.sx, 1, fh.sz);
      const fm = new THREE.Mesh(fg, massifMat);
      fm.position.set(fh.x, corcovadoBaseY + fh.h * 0.5, fh.z);
      fm.rotation.y = fh.ry;
      corcovadoGroup.add(fm);
    }

    corcovadoGroup.add(corcPeakMesh);
    corcovadoGroup.traverse((obj) => {
      obj.castShadow = false;
      obj.receiveShadow = false;
      obj.frustumCulled = false;
    });
    this.group.add(corcovadoGroup);

    // Cristo Redentor: Monumental Sculpted Art Déco Statue (H_est = 62.0 m, wingspan = 57.6 m = 0.93 * H_est)
    // Seated cleanly at world y = plateauY - 0.20 m = 231.8 m, facing Copacabana / Pão de Açúcar (dot > 0.99)
    const cristoBaseY = corcovadoPlateauY - 0.20;
    const copaSightX = copaRefX * 0.65 + paoPos.x * 0.35;
    const copaSightZ = copaRefZ * 0.65 + paoPos.z * 0.35;
    const cristoYaw = Math.atan2(copaSightX - corcovadoPos.x, copaSightZ - corcovadoPos.z);

    const cristoPedestalMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xcfc9be,
        roughness: 0.85,
        metalness: 0.0,
        emissive: 0x2c2a26,
        emissiveIntensity: 0.16,
        flatShading: true,
        fog: false,
      })
    );
    const cristoStatueMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe4dfd5,
        roughness: 0.85,
        metalness: 0.0,
        emissive: 0x3b3832,
        emissiveIntensity: 0.20,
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

    // Pão de Açúcar + Morro da Urca: Connected Twin-Peak Silhouette offshore East of Copacabana
    // Base buried strictly at world y = -34.0 m (<= -30 m below OCEAN_Y = -1.35 m), fog: false
    const paoBaseY = -34.0;
    const paoSummitY = OCEAN_Y + 210.0; // H_pao = 210.0 m above water -> world y = 208.65 m
    const urcaSummitY = OCEAN_Y + 118.0; // H_urca = 118.0 m (0.562 * H_pao) -> world y = 116.65 m

    const paoGraniteMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.0,
        emissive: 0x22201e,
        emissiveIntensity: 0.14,
        flatShading: true,
        fog: false,
      })
    );
    const urcaForestMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2b4d2a,
        roughness: 0.90,
        metalness: 0.0,
        emissive: 0x101e10,
        emissiveIntensity: 0.14,
        flatShading: true,
        fog: false,
      })
    );
    const urcaStationMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd9d4c9,
        roughness: 0.80,
        metalness: 0.0,
        fog: false,
      })
    );

    const paoGroup = new THREE.Group();
    paoGroup.position.set(paoPos.x, 0, paoPos.z);
    paoGroup.rotation.y = -0.52;

    // 1. Pão de Açúcar: asymmetric bulging convex pinkish-gray granite monolith (#726d6a, LatheGeometry)
    const paoMonolithGeom = this.trackGeo(
      buildFacetedPeakLathe(
        [
          [112, paoBaseY],
          [94, 4],
          [78, 44],
          [68, 92],
          [58, 138],
          [42, 174],
          [24, 197],
          [11, 206.5],
          [0.01, paoSummitY],
        ],
        16,
        0.18,
        -0.10,
        0.045,
        -0.015,
        paoBaseY,
        47,
        0x525d49,
        0x726d6a,
        0x4c4a49
      )
    );
    const paoMonolith = new THREE.Mesh(paoMonolithGeom, paoGraniteMat);

    // Forested coastal collar hugging Pão de Açúcar's lower flanks (buried to y = -34 m)
    const paoCollarGeom = this.trackGeo(
      buildFacetedPeakLathe(
        [
          [138, paoBaseY],
          [122, -4],
          [102, 22],
          [82, 46],
          [62, 58],
        ],
        12,
        0.14,
        0.08,
        0.0,
        0.0,
        paoBaseY,
        61
      )
    );
    const paoCollar = new THREE.Mesh(paoCollarGeom, urcaForestMat);

    // 2. Morro da Urca: broader vegetated hill (H_urca = 118 m = 0.56 * H_pao) + summit cable-car station
    const urcaX = -124;
    const urcaZ = 42;
    const urcaGeom = this.trackGeo(
      buildFacetedPeakLathe(
        [
          [128, paoBaseY],
          [112, 0],
          [94, 38],
          [74, 74],
          [48, 102],
          [24, urcaSummitY],
          [0.01, urcaSummitY],
        ],
        12,
        -0.14,
        0.10,
        -0.02,
        0.01,
        paoBaseY,
        73
      )
    );
    const urcaMesh = new THREE.Mesh(urcaGeom, urcaForestMat);
    urcaMesh.position.set(urcaX, 0, urcaZ);

    // Exposed granite crag face on Morro da Urca's ocean-facing flank
    const urcaCliffGeom = this.trackGeo(new THREE.CylinderGeometry(20, 44, 118, 7));
    const urcaCliff = new THREE.Mesh(urcaCliffGeom, graniteMat);
    urcaCliff.position.set(urcaX + 26, paoBaseY + 59, urcaZ - 14);
    urcaCliff.rotation.y = 0.6;

    // Small light-colored Estação Morro da Urca cable-car building seated on Urca plateau
    const urcaStation = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(15.0, 6.2, 10.5)), urcaStationMat);
    urcaStation.position.set(urcaX + 4, urcaSummitY + 2.4, urcaZ - 1.5);
    urcaStation.rotation.y = -0.32;

    // Small upper Bondinho arrival terrace on Pão de Açúcar's west shoulder
    const paoStation = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(10.5, 4.8, 8.2)), urcaStationMat);
    paoStation.position.set(-14, paoSummitY - 6.5, 5.0);
    paoStation.rotation.y = -0.32;

    // 3. Connecting Saddle Ridge (Sela) organically fusing Morro da Urca & Pão de Açúcar down to y = -34 m
    const saddleGeom = this.trackGeo(new THREE.CylinderGeometry(38, 84, 86, 8));
    saddleGeom.scale(1.55, 1.0, 0.85);
    const saddleMesh = new THREE.Mesh(saddleGeom, urcaForestMat);
    saddleMesh.position.set(urcaX * 0.52, paoBaseY + 43, urcaZ * 0.52);
    saddleMesh.rotation.y = -0.32;

    // 4. Lightweight Bondinho: 2 ultra-thin steel cable spans (single LineSegments) + 2 static cabins
    const cableSegs = 8;
    const cablePositions = new Float32Array(2 * cableSegs * 2 * 3);
    const cStartX = urcaX + 9.5;
    const cStartY = urcaSummitY + 4.4;
    const cStartZ = urcaZ - 3.2;
    const cEndX = -11.5;
    const cEndY = paoSummitY - 4.8;
    const cEndZ = 4.2;
    const cOffsets = [-2.2, 2.2];
    let cPtr = 0;
    for (let ci = 0; ci < 2; ci++) {
      const offZ = cOffsets[ci];
      for (let si = 0; si < cableSegs; si++) {
        const t0 = si / cableSegs;
        const t1 = (si + 1) / cableSegs;
        const sag0 = -7.5 * t0 * (1 - t0);
        const sag1 = -7.5 * t1 * (1 - t1);
        cablePositions[cPtr++] = cStartX + (cEndX - cStartX) * t0;
        cablePositions[cPtr++] = cStartY + (cEndY - cStartY) * t0 + sag0;
        cablePositions[cPtr++] = cStartZ + (cEndZ - cStartZ) * t0 + offZ;
        cablePositions[cPtr++] = cStartX + (cEndX - cStartX) * t1;
        cablePositions[cPtr++] = cStartY + (cEndY - cStartY) * t1 + sag1;
        cablePositions[cPtr++] = cStartZ + (cEndZ - cStartZ) * t1 + offZ;
      }
    }
    const cableGeom = this.trackGeo(new THREE.BufferGeometry());
    cableGeom.setAttribute('position', new THREE.BufferAttribute(cablePositions, 3));
    const cableMat = this.trackMat(new THREE.LineBasicMaterial({ color: 0x262c34, fog: false }));
    const cableLines = new THREE.LineSegments(cableGeom, cableMat);

    const cabinGeom = this.trackGeo(new THREE.BoxGeometry(4.4, 2.8, 3.0));
    const cabinMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xe6e8ec, roughness: 0.45, metalness: 0.25, fog: false })
    );
    const cabinFracs = [
      { t: 0.34, offZ: cOffsets[0] },
      { t: 0.68, offZ: cOffsets[1] },
    ];
    for (let i = 0; i < cabinFracs.length; i++) {
      const cf = cabinFracs[i];
      const sag = -7.5 * cf.t * (1 - cf.t);
      const cabin = new THREE.Mesh(cabinGeom, cabinMat);
      cabin.position.set(
        cStartX + (cEndX - cStartX) * cf.t,
        cStartY + (cEndY - cStartY) * cf.t + sag - 1.8,
        cStartZ + (cEndZ - cStartZ) * cf.t + cf.offZ
      );
      cabin.rotation.y = -0.32;
      paoGroup.add(cabin);
    }

    paoGroup.add(paoMonolith, paoCollar, urcaMesh, urcaCliff, urcaStation, paoStation, saddleMesh, cableLines);
    paoGroup.traverse((obj) => {
      obj.castShadow = false;
      obj.receiveShadow = false;
      obj.frustumCulled = false;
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
      new THREE.MeshStandardMaterial({
        color: 0x6b6f75,
        roughness: 0.88,
        metalness: 0.0,
        emissive: 0x222933,
        emissiveIntensity: 0.22,
        flatShading: true,
        fog: false,
      })
    );

    // Morro Dois Irmãos off the Leblon/Niemeyer coast (s ~ 1400..2400 m)
    // Compound asymmetric granite twin-peak massif anchored solidly below sea level (world base y <= -48 m)
    sampleRioSplineInto(lmScratch, 1850);
    const doisPos = enforceLandmarkClearance(
      lmScratch.posX + lmScratch.rightX * 360 + lmScratch.tangentX * 260,
      lmScratch.posZ + lmScratch.rightZ * 360 + lmScratch.tangentZ * 260,
      210
    );
    const doisGroup = new THREE.Group();
    doisGroup.position.set(doisPos.x, -14, doisPos.z);
    doisGroup.rotation.y = 0.42;

    // Wide flared bedrock & forest foundation apron plunging down to y = -49 m world (zero sea/sky undercut!)
    const doisPlinth = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(126, 196, 42, 10)),
      massifMat
    );
    doisPlinth.scale.set(1.5, 1.0, 0.92);
    doisPlinth.position.set(38, -14, 10);

    // 5 asymmetric tilted granite blocks deeply seated into the submerged coastal plinth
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

    // 3 broad overlapping forested foothill shoulders with widest equators submerged below OCEAN_Y
    const doisBaseW = makeRockCrag(92, 1.35, 0.5, 0.92, 0.05, 0.3, -0.08, massifMat);
    doisBaseW.position.set(-22, 6, 4);
    const doisBaseC = makeRockCrag(98, 1.48, 0.48, 0.88, -0.04, -0.5, 0.06, massifMat);
    doisBaseC.position.set(40, 4, 10);
    const doisBaseE = makeRockCrag(84, 1.26, 0.48, 0.9, 0.07, 0.9, -0.05, massifMat);
    doisBaseE.position.set(96, 4, 18);

    doisGroup.add(
      doisPlinth,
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

    // Pedra da Gávea: authentic prismatic flat-topped horizontal tabletop plateau (mesa) + steep chamfered granite cliffs + 3 stepped buttresses (base world y = -54 m <= -40 m, fog: false)
    sampleRioSplineInto(lmScratch, 5480);
    const gaveaPos = enforceLandmarkClearance(
      lmScratch.posX + lmScratch.rightX * 380 + lmScratch.tangentX * 190,
      lmScratch.posZ + lmScratch.rightZ * 380 + lmScratch.tangentZ * 190,
      215
    );
    const gaveaMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x6c7075,
        roughness: 0.88,
        metalness: 0.02,
        emissive: 0x222933,
        emissiveIntensity: 0.24,
        flatShading: true,
        fog: false,
      })
    );
    const gaveaGroup = new THREE.Group();
    gaveaGroup.position.set(gaveaPos.x, -16, gaveaPos.z);
    gaveaGroup.rotation.y = 0.28;

    // Flared forested base plinth buried well below ocean level (world bottom = -16 - 14 - 24 = -54 m <= -40 m)
    const gaveaPlinth = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(162, 236, 48, 10)),
      massifMat
    );
    gaveaPlinth.position.set(8, -14, 4);

    // Two broad forested foothill shoulders anchoring the granite cliff massif
    const gaveaFootW = makeRockCrag(112, 1.38, 0.62, 0.96, 0.05, 0.35, -0.07, massifMat);
    gaveaFootW.position.set(-46, 26, 8);
    const gaveaFootE = makeRockCrag(104, 1.32, 0.58, 0.92, -0.04, -0.45, 0.06, massifMat);
    gaveaFootE.position.set(58, 22, -4);

    // Steep faceted vertical granite monolith shaft supporting the iconic flat horizontal tabletop plateau
    const gaveaShaftGeom = this.trackGeo(new THREE.CylinderGeometry(68, 94, 132, 7, 1));
    gaveaShaftGeom.scale(1.28, 1.0, 0.90);
    const gaveaShaft = new THREE.Mesh(gaveaShaftGeom, gaveaMat);
    gaveaShaft.position.set(0, 104, 0);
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

    // 3 stepped asymmetric faceted rock buttresses below the mesa cliffs
    const gaveaButtressWGeom = this.trackGeo(new THREE.CylinderGeometry(40, 66, 98, 6, 1));
    gaveaButtressWGeom.scale(1.12, 1.0, 0.88);
    const gaveaButtressW = new THREE.Mesh(gaveaButtressWGeom, gaveaMat);
    gaveaButtressW.position.set(-58, 74, 10);
    gaveaButtressW.rotation.set(0.03, 0.42, 0.06);

    const gaveaButtressEGeom = this.trackGeo(new THREE.CylinderGeometry(38, 60, 108, 6, 1));
    gaveaButtressEGeom.scale(1.08, 1.0, 0.90);
    const gaveaButtressE = new THREE.Mesh(gaveaButtressEGeom, gaveaMat);
    gaveaButtressE.position.set(56, 82, -8);
    gaveaButtressE.rotation.set(-0.02, -0.52, -0.05);

    const gaveaButtressSGeom = this.trackGeo(new THREE.CylinderGeometry(34, 56, 80, 6, 1));
    gaveaButtressSGeom.scale(1.16, 1.0, 0.84);
    const gaveaButtressS = new THREE.Mesh(gaveaButtressSGeom, gaveaMat);
    gaveaButtressS.position.set(6, 60, 44);
    gaveaButtressS.rotation.set(0.06, 0.14, -0.03);

    gaveaGroup.add(
      gaveaPlinth,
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

    // 7b. Offshore Horizon Islands (Ilhas Cagarras off Zona Sul & Ilhas Tijucas off Barra; fog: false, buried <= -15 m)
    const horizonRockMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x6a747d,
        roughness: 0.86,
        metalness: 0.03,
        emissive: 0x26323d,
        emissiveIntensity: 0.26,
        flatShading: true,
        fog: false,
      })
    );
    const horizonGreenMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3a6640,
        roughness: 0.88,
        metalness: 0.02,
        emissive: 0x1b3020,
        emissiveIntensity: 0.22,
        flatShading: true,
        fog: false,
      })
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

      const mainRock = makeRockCrag(
        48,
        1.55 * sp.scaleX,
        0.62 * sp.scaleY,
        0.95,
        0.04,
        0.3 * i,
        -0.06,
        horizonRockMat
      );
      mainRock.position.set(0, 3.0 * sp.scaleY, 0);
      const sideRock = makeRockCrag(
        36,
        1.28 * sp.scaleX,
        0.54 * sp.scaleY,
        0.88,
        -0.05,
        0.9 + i,
        0.08,
        horizonRockMat
      );
      sideRock.position.set(42 * sp.scaleX, 1.2 * sp.scaleY, 12);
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
    this.zonaSulBldgMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: zonaSulTex.map,
        emissiveMap: zonaSulTex.emissiveMap,
        emissive: 0x000000,
        emissiveIntensity: 0.0,
        color: 0xffffff,
        roughness: 0.72,
        metalness: 0.08,
      })
    );
    this.barraBldgMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: barraTex.map,
        emissiveMap: barraTex.emissiveMap,
        emissive: 0xfef08a,
        emissiveIntensity: 0.26,
        color: 0xffffff,
        roughness: 0.38,
        metalness: 0.34,
      })
    );
    this.lampGlowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfef3c7,
        emissive: 0xfde68a,
        emissiveIntensity: 0.9,
        roughness: 0.3,
        metalness: 0.1,
      })
    );
    this.tunnelLampMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffedd5,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.65,
        roughness: 0.28,
        metalness: 0.08,
      })
    );
    this.tunnel2LampMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfde6c4,
        emissive: 0xd97706,
        emissiveIntensity: 1.05,
        roughness: 0.34,
        metalness: 0.08,
      })
    );
    this.kioskWarmMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfef3c7,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.55,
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
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.02, flatShading: true })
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

    const almondPalette = [0x3d7a38, 0x8c4a2b, 0x6e5c2e, 0x3d7a38, 0x8c4a2b];
    const almondPlacements: Array<{ x: number; y: number; z: number; rotY: number; scale: number; colorHex: number }> = [];
    const treePitPlacements: Array<{ x: number; y: number; z: number; yaw: number }> = [];

    // Sector 1: Amendoeiras seated cleanly on -R building sidewalk (lat = -(halfRoadW + 5.00 m), clear of parking bay & facades)
    for (let s = 65; s <= 2360; s += 75) {
      if (isNearTunnel(s, 28) || (s >= 470 && s <= 630)) continue;
      const f = sampleAt(s);
      const latL = -(f.halfRoadW + 5.00);
      const col = almondPalette[Math.floor(hash01(s * 1.7) * almondPalette.length) % almondPalette.length];
      const wx = f.posX + f.rightX * latL;
      const wz = f.posZ + f.rightZ * latL;
      almondPlacements.push({
        x: wx,
        y: f.posY - 0.02,
        z: wz,
        rotY: hash01(s * 2.3) * Math.PI * 2,
        scale: 0.92 + hash01(s * 0.83) * 0.28,
        colorHex: col,
      });
      treePitPlacements.push({
        x: wx,
        y: f.posY + 0.06,
        z: wz,
        yaw: headingYawFromFrame(f),
      });
    }
    for (const s of [7265, 7345, 7425]) {
      const f = sampleAt(s);
      const latL = -(f.halfRoadW + 5.00);
      const col = almondPalette[Math.floor(hash01(s * 1.7) * almondPalette.length) % almondPalette.length];
      const wx = f.posX + f.rightX * latL;
      const wz = f.posZ + f.rightZ * latL;
      almondPlacements.push({
        x: wx,
        y: f.posY - 0.02,
        z: wz,
        rotY: hash01(s * 2.3) * Math.PI * 2,
        scale: 0.95,
        colorHex: col,
      });
      treePitPlacements.push({
        x: wx,
        y: f.posY + 0.06,
        z: wz,
        yaw: headingYawFromFrame(f),
      });
    }

    // Sector 3: Amendoeiras on Barra verge with square concrete+soil tree pits
    for (let s = 5570; s <= 6870; s += 95) {
      if (isNearTunnel(s, 28) || isOnBridge(s, 25) || (s >= 6120 && s <= 6680)) continue;
      const f = sampleAt(s);
      const onRight = hash01(s * 1.2) > 0.45;
      const lat = onRight ? f.wallHalfW + 5.0 : -(f.wallHalfW + 5.0);
      const col = almondPalette[Math.floor(hash01(s * 2.1) * almondPalette.length) % almondPalette.length];
      const wx = f.posX + f.rightX * lat;
      const wz = f.posZ + f.rightZ * lat;
      almondPlacements.push({
        x: wx,
        y: f.posY - 0.06,
        z: wz,
        rotY: hash01(s * 1.9) * Math.PI * 2,
        scale: 0.9 + hash01(s * 0.77) * 0.3,
        colorHex: col,
      });
      treePitPlacements.push({
        x: wx,
        y: f.posY + 0.04,
        z: wz,
        yaw: headingYawFromFrame(f),
      });
    }

    // Palmeiras imperiais: 6 at Copacabana Palace + 8 at Barra condo gates
    const imperialPlacements: Array<{ x: number; y: number; z: number; rotY: number; scale: number }> = [];
    for (const s of [530, 542, 554, 566, 578, 590]) {
      const f = sampleAt(s);
      const lat = -(f.wallHalfW + 19.5);
      const wx = f.posX + f.rightX * lat;
      const wz = f.posZ + f.rightZ * lat;
      imperialPlacements.push({
        x: wx,
        y: f.posY - 0.1,
        z: wz,
        rotY: hash01(s * 1.3) * Math.PI * 2,
        scale: 1.05 + hash01(s * 0.7) * 0.12,
      });
      treePitPlacements.push({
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
          x: wx,
          y: f.posY - 0.1,
          z: wz,
          rotY: hash01((s + dLat) * 1.5) * Math.PI * 2,
          scale: 1.0 + hash01((s + dLat) * 0.9) * 0.15,
        });
        treePitPlacements.push({
          x: wx,
          y: f.posY + 0.04,
          z: wz,
          yaw: headingYawFromFrame(f),
        });
      }
    }

    // Beachfront & Kiosk Benches ONLY (ZERO benches on left/building side of Copacabana or loose outside kiosks!)
    // Bench geometry local front = +Z -> rotation.y = atan2(f.rightX, f.rightZ) faces strictly +R (ocean/horizon!)
    const benchPlacements: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    const addOceanFacingBenchPair = (sCenter: number, latRightOffset: number, yLift = 0.06): void => {
      for (const ds of [-1.7, 1.7]) {
        const s = sCenter + ds;
        if (isNearTunnel(s, 30) || isOnBridge(s, 25)) continue;
        const f = sampleAt(s);
        const yawFaceOcean = Math.atan2(f.rightX, f.rightZ);
        benchPlacements.push({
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

    const almondTrunkInst = new THREE.InstancedMesh(almondTrunkGeom, almondTrunkMat, almondPlacements.length);
    const almondCanopyInst = new THREE.InstancedMesh(almondCanopyGeom, almondCanopyMat, almondPlacements.length);
    for (let i = 0; i < almondPlacements.length; i++) {
      const a = almondPlacements[i];
      this.dummy.position.set(a.x, a.y, a.z);
      this.dummy.rotation.set(0, a.rotY, 0);
      this.dummy.scale.set(a.scale, a.scale, a.scale);
      this.dummy.updateMatrix();
      almondTrunkInst.setMatrixAt(i, this.dummy.matrix);
      almondCanopyInst.setMatrixAt(i, this.dummy.matrix);
      this.tempColor.setHex(a.colorHex);
      almondCanopyInst.setColorAt(i, this.tempColor);
    }
    almondTrunkInst.instanceMatrix.needsUpdate = true;
    almondCanopyInst.instanceMatrix.needsUpdate = true;
    if (almondCanopyInst.instanceColor) almondCanopyInst.instanceColor.needsUpdate = true;

    const imperialTrunkInst = new THREE.InstancedMesh(imperialTrunkGeom, imperialTrunkMat, imperialPlacements.length);
    const imperialCrownInst = new THREE.InstancedMesh(imperialFrondsGeom, imperialFrondsMat, imperialPlacements.length);
    for (let i = 0; i < imperialPlacements.length; i++) {
      const p = imperialPlacements[i];
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(0, p.rotY, 0);
      this.dummy.scale.set(p.scale, p.scale, p.scale);
      this.dummy.updateMatrix();
      imperialTrunkInst.setMatrixAt(i, this.dummy.matrix);
      imperialCrownInst.setMatrixAt(i, this.dummy.matrix);
    }
    imperialTrunkInst.instanceMatrix.needsUpdate = true;
    imperialCrownInst.instanceMatrix.needsUpdate = true;

    const benchWoodInst = new THREE.InstancedMesh(benchWoodGeom, benchWoodMat, Math.max(1, benchPlacements.length));
    const benchLegsInst = new THREE.InstancedMesh(benchConcreteGeom, benchConcreteMat, Math.max(1, benchPlacements.length));
    for (let i = 0; i < benchPlacements.length; i++) {
      const b = benchPlacements[i];
      this.dummy.position.set(b.x, b.y, b.z);
      this.dummy.rotation.set(0, b.yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      benchWoodInst.setMatrixAt(i, this.dummy.matrix);
      benchLegsInst.setMatrixAt(i, this.dummy.matrix);
    }
    benchWoodInst.visible = benchPlacements.length > 0;
    benchLegsInst.visible = benchPlacements.length > 0;
    benchWoodInst.instanceMatrix.needsUpdate = true;
    benchLegsInst.instanceMatrix.needsUpdate = true;

    const treePitRimInst = new THREE.InstancedMesh(treePitRimGeom, treePitRimMat, Math.max(1, treePitPlacements.length));
    const treePitSoilInst = new THREE.InstancedMesh(treePitSoilGeom, treePitSoilMat, Math.max(1, treePitPlacements.length));
    for (let i = 0; i < treePitPlacements.length; i++) {
      const tp = treePitPlacements[i];
      this.dummy.position.set(tp.x, tp.y, tp.z);
      this.dummy.rotation.set(0, tp.yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      treePitRimInst.setMatrixAt(i, this.dummy.matrix);
      treePitSoilInst.setMatrixAt(i, this.dummy.matrix);
    }
    treePitRimInst.visible = treePitPlacements.length > 0;
    treePitSoilInst.visible = treePitPlacements.length > 0;
    treePitRimInst.instanceMatrix.needsUpdate = true;
    treePitSoilInst.instanceMatrix.needsUpdate = true;

    for (const inst of [
      almondTrunkInst,
      almondCanopyInst,
      imperialTrunkInst,
      imperialCrownInst,
      benchWoodInst,
      benchLegsInst,
      treePitRimInst,
      treePitSoilInst,
    ]) {
      inst.castShadow = false;
      inst.receiveShadow = false;
    }
    this.group.add(
      almondTrunkInst,
      almondCanopyInst,
      imperialTrunkInst,
      imperialCrownInst,
      benchWoodInst,
      benchLegsInst,
      treePitRimInst,
      treePitSoilInst
    );

    // 9a. Coconut Palms (Zona Sul + organic Barra restinga + Condo gardens + Island, excluding tunnels & bridge)
    const palmPlacements: Array<{
      x: number;
      y: number;
      z: number;
      rotY: number;
      scale: number;
      leanX?: number;
      leanZ?: number;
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
          x: f.posX + f.rightX * latR,
          y: f.posY - 0.14,
          z: f.posZ + f.rightZ * latR,
          rotY: hash01(sOrg * 1.7) * Math.PI * 2,
          scale: 0.78 + hash01(sOrg * 0.73) * 0.48,
          leanX: lean,
          leanZ: (hash01(sOrg * 1.29) - 0.5) * 0.16,
        });
      } else {
        // Zona Sul (Copacabana/Ipanema): coastal beach edge outside 5.20m beachfront calçadão & occasional left outer sidewalk palm
        const latR = fCheck.halfRoadW + 8.3 + hash01(s * 0.31) * 2.2;
        palmPlacements.push({
          x: fCheck.posX + fCheck.rightX * latR,
          y: fCheck.posY - 0.14,
          z: fCheck.posZ + fCheck.rightZ * latR,
          rotY: hash01(s * 1.7) * Math.PI * 2,
          scale: 0.88 + hash01(s * 0.73) * 0.36,
        });
        if (Math.floor(s / 25) % 3 === 0) {
          const latL = -(fCheck.halfRoadW + 5.55);
          palmPlacements.push({
            x: fCheck.posX + fCheck.rightX * latL,
            y: fCheck.posY - 0.08,
            z: fCheck.posZ + fCheck.rightZ * latL,
            rotY: hash01(s * 2.9) * Math.PI * 2,
            scale: 0.84 + hash01(s * 1.13) * 0.3,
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

    // 9a-ter. Copacabana Beachfront Quiosques & Colorful Umbrellas (Right beach edge outside 5.20m calçadão: >= +halfRoadW + 8.6 m)
    const copaKiosks: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    for (let s = 125; s <= 2360; s += 172) {
      if (isNearTunnel(s, 30)) continue;
      const f = sampleAt(s);
      const latR = f.halfRoadW + 8.6 + hash01(s * 0.47) * 1.4;
      copaKiosks.push({
        x: f.posX + f.rightX * latR,
        y: f.posY - 0.16,
        z: f.posZ + f.rightZ * latR,
        yaw: headingYawFromFrame(f),
      });
    }
    if (!isNearTunnel(7335, 30)) {
      const fEndK = sampleAt(7335);
      copaKiosks.push({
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

    const kCount = copaKiosks.length;
    const kDeckInst = new THREE.InstancedMesh(deckGeom, deckMat, kCount);
    const kPergolaInst = new THREE.InstancedMesh(pergolaGeom, pergolaMat, kCount);
    const kCounterInst = new THREE.InstancedMesh(counterGeom, counterMat, kCount);
    const kWarmInst = new THREE.InstancedMesh(warmStripGeom, this.kioskWarmMat, kCount);
    const kPostInst = new THREE.InstancedMesh(kPostGeom, pergolaMat, kCount * 4);
    const kTableInst = new THREE.InstancedMesh(tableGeom, pergolaMat, kCount * 3);
    const kUmPoleInst = new THREE.InstancedMesh(poleUmGeom, counterMat, kCount * 3);
    const kUmbrellaInst = new THREE.InstancedMesh(umbrellaGeom, umbrellaMat, kCount * 3);

    const umbrellaPalette = [0xef4444, 0x0ea5e9, 0xfacc15, 0x10b981, 0xf97316];
    let pCursor = 0;
    let uCursor = 0;
    for (let i = 0; i < kCount; i++) {
      const k = copaKiosks[i];
      const cosY = Math.cos(k.yaw);
      const sinY = Math.sin(k.yaw);
      const toW = (lx: number, ly: number, lz: number) => ({
        x: k.x + lx * cosY + lz * sinY,
        y: k.y + ly,
        z: k.z - lx * sinY + lz * cosY,
      });

      this.dummy.position.set(k.x, k.y + 0.12, k.z);
      this.dummy.rotation.set(0, k.yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      kDeckInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(k.x, k.y + 2.72, k.z);
      this.dummy.updateMatrix();
      kPergolaInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(k.x, k.y + 0.78, k.z);
      this.dummy.updateMatrix();
      kCounterInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(k.x, k.y + 1.02, k.z);
      this.dummy.updateMatrix();
      kWarmInst.setMatrixAt(i, this.dummy.matrix);

      for (const px of [-1.9, 1.9]) {
        for (const pz of [-3.4, 3.4]) {
          const wp = toW(px, 1.4, pz);
          this.dummy.position.set(wp.x, wp.y, wp.z);
          this.dummy.updateMatrix();
          kPostInst.setMatrixAt(pCursor++, this.dummy.matrix);
        }
      }

      for (let t = 0; t < 3; t++) {
        const tz = (t - 1) * 2.55;
        const tx = t === 1 ? 3.55 : 2.9;
        const wt = toW(tx, 0.74, tz);
        this.dummy.position.set(wt.x, wt.y, wt.z);
        this.dummy.updateMatrix();
        kTableInst.setMatrixAt(uCursor, this.dummy.matrix);

        this.dummy.position.set(wt.x, k.y + 1.15, wt.z);
        this.dummy.updateMatrix();
        kUmPoleInst.setMatrixAt(uCursor, this.dummy.matrix);

        this.dummy.position.set(wt.x, k.y + 2.28, wt.z);
        this.dummy.updateMatrix();
        kUmbrellaInst.setMatrixAt(uCursor, this.dummy.matrix);

        this.tempColor.setHex(umbrellaPalette[(i + t) % umbrellaPalette.length]);
        kUmbrellaInst.setColorAt(uCursor, this.tempColor);
        uCursor++;
      }
    }
    kDeckInst.instanceMatrix.needsUpdate = true;
    kPergolaInst.instanceMatrix.needsUpdate = true;
    kCounterInst.instanceMatrix.needsUpdate = true;
    kWarmInst.instanceMatrix.needsUpdate = true;
    kPostInst.instanceMatrix.needsUpdate = true;
    kTableInst.instanceMatrix.needsUpdate = true;
    kUmPoleInst.instanceMatrix.needsUpdate = true;
    kUmbrellaInst.instanceMatrix.needsUpdate = true;
    if (kUmbrellaInst.instanceColor) kUmbrellaInst.instanceColor.needsUpdate = true;
    this.group.add(
      kDeckInst,
      kPergolaInst,
      kCounterInst,
      kWarmInst,
      kPostInst,
      kTableInst,
      kUmPoleInst,
      kUmbrellaInst
    );

    // 9b. Authentic 2-Layer Copacabana Skyline (LEFT side of Sector 1, varied colors, balconies, awnings & rooftop penthouses)
    const bldgGeom = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const zsPlacements: Array<{
      x: number;
      y: number;
      z: number;
      yaw: number;
      w: number;
      h: number;
      d: number;
      colorHex: number;
      layer: 1 | 2;
    }> = [];
    const copaPalette = [0xf5f5f0, 0xeaddca, 0xf2cfc2, 0xd8dde3, 0xcbd5e1];

    const addCopaBlock = (s: number, layer: 1 | 2): void => {
      if (isNearTunnel(s, 28) || s < 26 || (s > 7468 && s <= 7500)) return;
      // Dedicated opening for Copacabana Palace on Layer 1 (470..630 m)
      if (layer === 1 && s >= 470 && s <= 630) return;
      const f = sampleAt(s);
      const bW =
        layer === 1 ? 11 + hash01(s * 0.43) * 6 : 15 + hash01(s * 0.61 + 5) * 7;
      const bD =
        layer === 1 ? 12 + hash01(s * 0.67) * 6 : 16 + hash01(s * 0.83 + 9) * 8;
      const bH =
        layer === 1 ? 18 + hash01(s * 0.91) * 28 : 32 + hash01(s * 1.13 + 3) * 24;
      // Ensure nearest Layer 1 facade & storefront awning remain strictly outside |lat| >= halfRoadW + 6.80 m
      const setback =
        layer === 1
          ? 9.4 + hash01(s * 0.37) * 6.5
          : 38.0 + hash01(s * 0.59 + 11) * 24.0;
      const latL = -(f.halfRoadW + setback + bW * 0.5);
      const colorHex = copaPalette[Math.floor(hash01(s * 1.37 + layer * 17) * copaPalette.length) % copaPalette.length];
      zsPlacements.push({
        x: f.posX + f.rightX * latL,
        y: f.posY + bH * 0.5 - 0.4,
        z: f.posZ + f.rightZ * latL,
        yaw: headingYawFromFrame(f),
        w: bW,
        h: bH,
        d: bD,
        colorHex,
        layer,
      });
    };

    for (let s = 30; s <= 2410; s += 26) {
      addCopaBlock(s, 1);
      addCopaBlock(s + 13, 2);
    }
    for (let s = 7248; s <= 7462; s += 26) {
      addCopaBlock(s, 1);
      addCopaBlock(s + 11, 2);
    }

    const zonaSulBldgInst = new THREE.InstancedMesh(
      bldgGeom,
      this.zonaSulBldgMat,
      zsPlacements.length
    );
    const copaCrownMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.78, metalness: 0.08 })
    );
    const copaAwningMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65, metalness: 0.14 })
    );
    const zsCrownInst = new THREE.InstancedMesh(bldgGeom, copaCrownMat, zsPlacements.length);
    const layer1Count = zsPlacements.filter((b) => b.layer === 1).length;
    const zsAwningInst = new THREE.InstancedMesh(bldgGeom, copaAwningMat, Math.max(1, layer1Count));

    let awIdx = 0;
    for (let i = 0; i < zsPlacements.length; i++) {
      const b = zsPlacements[i];
      this.dummy.position.set(b.x, b.y, b.z);
      this.dummy.rotation.set(0, b.yaw, 0);
      this.dummy.scale.set(b.w, b.h, b.d);
      this.dummy.updateMatrix();
      zonaSulBldgInst.setMatrixAt(i, this.dummy.matrix);
      this.tempColor.setHex(b.colorHex);
      zonaSulBldgInst.setColorAt(i, this.tempColor);

      // Rooftop penthouse / water tank crown
      this.dummy.position.set(b.x, b.y + b.h * 0.5 + 1.4, b.z);
      this.dummy.scale.set(b.w * 0.44, 2.8, b.d * 0.44);
      this.dummy.updateMatrix();
      zsCrownInst.setMatrixAt(i, this.dummy.matrix);

      // Commercial storefront marquee projecting slightly toward the avenue on Layer 1
      if (b.layer === 1 && awIdx < layer1Count) {
        const rightX = Math.cos(b.yaw);
        const rightZ = -Math.sin(b.yaw);
        this.dummy.position.set(
          b.x + rightX * (b.w * 0.5 + 0.9),
          b.y - b.h * 0.5 + 3.8,
          b.z + rightZ * (b.w * 0.5 + 0.9)
        );
        this.dummy.scale.set(2.0, 0.36, b.d * 0.92);
        this.dummy.updateMatrix();
        zsAwningInst.setMatrixAt(awIdx++, this.dummy.matrix);
      }
    }
    zonaSulBldgInst.instanceMatrix.needsUpdate = true;
    zsCrownInst.instanceMatrix.needsUpdate = true;
    zsAwningInst.instanceMatrix.needsUpdate = true;
    if (zonaSulBldgInst.instanceColor) zonaSulBldgInst.instanceColor.needsUpdate = true;
    this.group.add(zonaSulBldgInst, zsCrownInst, zsAwningInst);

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

    const cpTex = this.trackTex(createCopacabanaPalaceTexture());
    const cpFacadeMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: cpTex, color: 0xffffff, roughness: 0.78, metalness: 0.0 })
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
    const lampPlacements: Array<{ px: number; py: number; pz: number; gx: number; gy: number; gz: number }> = [];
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
      const inward = -side * (f.sectorId === 1 ? 1.85 : 1.05);
      const px = f.posX + f.rightX * lat;
      const pz = f.posZ + f.rightZ * lat;
      lampPlacements.push({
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
    const parkedSedanList: Array<{ x: number; y: number; z: number; yaw: number; colorHex: number }> = [];
    const parkedSuvList: Array<{ x: number; y: number; z: number; yaw: number; colorHex: number }> = [];
    const carColorPalette = [0xf8fafc, 0xcbd5e1, 0x475569, 0x0f172a, 0x1e3a8a, 0x881337];

    // Sector 1: Parked cars centered strictly inside -R gray parallel-parking bay: lat = -(halfRoadW + 1.30 m), spacing >= 7.6 m
    for (let sBay = 85; sBay <= 2350; sBay += 86) {
      if (isNearTunnel(sBay, 30) || (sBay >= 468 && sBay <= 632)) continue;
      const numCars = 2 + Math.floor(hash01(sBay * 0.41) * 3); // 2..4 cars in cluster
      for (let ci = 0; ci < numCars; ci++) {
        const sCar = sBay + ci * 7.6;
        if (sCar > 2358 || (sCar >= 468 && sCar <= 632)) break;
        const fC = sampleAt(sCar);
        const latC = -(fC.halfRoadW + 1.30);
        const wx = fC.posX + fC.rightX * latC;
        const wz = fC.posZ + fC.rightZ * latC;
        if (!isClearOfPolesAndAlmonds(wx, wz, 4.5)) continue;
        const isSuv = hash01(sCar * 0.83) > 0.55;
        const colorHex = carColorPalette[Math.floor(hash01(sCar * 1.79) * carColorPalette.length) % carColorPalette.length];
        const entry = {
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
        const fC = sampleAt(sCar);
        const latC = -(fC.halfRoadW + 1.30);
        const wx = fC.posX + fC.rightX * latC;
        const wz = fC.posZ + fC.rightZ * latC;
        if (!isClearOfPolesAndAlmonds(wx, wz, 4.5)) continue;
        const isSuv = hash01(sCar * 0.91) > 0.6;
        const colorHex = carColorPalette[Math.floor(hash01(sCar * 2.11) * carColorPalette.length) % carColorPalette.length];
        const entry = {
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

    // Sector 3: Parked cars outside Barra condos along -R access bay (lat = -(halfRoadW + 4.8 m), spacing >= 7.8 m)
    for (let sBay = 5570; sBay <= 6850; sBay += 96) {
      if (isNearTunnel(sBay, 30) || isOnBridge(sBay, 25) || (sBay >= 6110 && sBay <= 6685)) continue;
      const numCars = 2 + Math.floor(hash01(sBay * 0.37) * 2);
      for (let ci = 0; ci < numCars; ci++) {
        const sCar = sBay + ci * 7.8;
        if (sCar > 6858 || (sCar >= 6110 && sCar <= 6685)) break;
        const fC = sampleAt(sCar);
        const latC = -(fC.halfRoadW + 4.8);
        const wx = fC.posX + fC.rightX * latC;
        const wz = fC.posZ + fC.rightZ * latC;
        if (!isClearOfPolesAndAlmonds(wx, wz, 4.5)) continue;
        const isSuv = hash01(sCar * 1.13) > 0.45;
        const colorHex = carColorPalette[Math.floor(hash01(sCar * 3.41) * carColorPalette.length) % carColorPalette.length];
        const entry = {
          x: wx,
          y: fC.posY + 0.01,
          z: wz,
          yaw: tangentYawXZ(fC),
          colorHex,
        };
        if (isSuv) parkedSuvList.push(entry);
        else parkedSedanList.push(entry);
      }
    }

    const sedanCount = Math.max(1, parkedSedanList.length);
    const suvCount = Math.max(1, parkedSuvList.length);
    const parkedSedanInst = new THREE.InstancedMesh(parkedSedanGeom, parkedCarMat, sedanCount);
    const parkedSedanGlassInst = new THREE.InstancedMesh(parkedSedanGlassGeom, parkedGlassMat, sedanCount);
    const parkedSedanWheelsInst = new THREE.InstancedMesh(parkedSedanWheelsGeom, parkedWheelMat, sedanCount);
    const parkedSedanRimsInst = new THREE.InstancedMesh(parkedSedanRimsGeom, parkedRimMat, sedanCount);
    const parkedSedanHeadInst = new THREE.InstancedMesh(parkedSedanHeadGeom, parkedHeadlightMat, sedanCount);
    const parkedSedanTailInst = new THREE.InstancedMesh(parkedSedanTailGeom, parkedTaillightMat, sedanCount);

    const parkedSuvInst = new THREE.InstancedMesh(parkedSuvGeom, parkedCarMat, suvCount);
    const parkedSuvGlassInst = new THREE.InstancedMesh(parkedSuvGlassGeom, parkedGlassMat, suvCount);
    const parkedSuvWheelsInst = new THREE.InstancedMesh(parkedSuvWheelsGeom, parkedWheelMat, suvCount);
    const parkedSuvRimsInst = new THREE.InstancedMesh(parkedSuvRimsGeom, parkedRimMat, suvCount);
    const parkedSuvHeadInst = new THREE.InstancedMesh(parkedSuvHeadGeom, parkedHeadlightMat, suvCount);
    const parkedSuvTailInst = new THREE.InstancedMesh(parkedSuvTailGeom, parkedTaillightMat, suvCount);

    for (let i = 0; i < parkedSedanList.length; i++) {
      const c = parkedSedanList[i];
      this.dummy.position.set(c.x, c.y, c.z);
      this.dummy.rotation.set(0, c.yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      parkedSedanInst.setMatrixAt(i, this.dummy.matrix);
      parkedSedanGlassInst.setMatrixAt(i, this.dummy.matrix);
      parkedSedanWheelsInst.setMatrixAt(i, this.dummy.matrix);
      parkedSedanRimsInst.setMatrixAt(i, this.dummy.matrix);
      parkedSedanHeadInst.setMatrixAt(i, this.dummy.matrix);
      parkedSedanTailInst.setMatrixAt(i, this.dummy.matrix);
      this.tempColor.setHex(c.colorHex);
      parkedSedanInst.setColorAt(i, this.tempColor);
    }
    for (let i = 0; i < parkedSuvList.length; i++) {
      const c = parkedSuvList[i];
      this.dummy.position.set(c.x, c.y, c.z);
      this.dummy.rotation.set(0, c.yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      parkedSuvInst.setMatrixAt(i, this.dummy.matrix);
      parkedSuvGlassInst.setMatrixAt(i, this.dummy.matrix);
      parkedSuvWheelsInst.setMatrixAt(i, this.dummy.matrix);
      parkedSuvRimsInst.setMatrixAt(i, this.dummy.matrix);
      parkedSuvHeadInst.setMatrixAt(i, this.dummy.matrix);
      parkedSuvTailInst.setMatrixAt(i, this.dummy.matrix);
      this.tempColor.setHex(c.colorHex);
      parkedSuvInst.setColorAt(i, this.tempColor);
    }
    const parkedInsts = [
      parkedSedanInst,
      parkedSedanGlassInst,
      parkedSedanWheelsInst,
      parkedSedanRimsInst,
      parkedSedanHeadInst,
      parkedSedanTailInst,
      parkedSuvInst,
      parkedSuvGlassInst,
      parkedSuvWheelsInst,
      parkedSuvRimsInst,
      parkedSuvHeadInst,
      parkedSuvTailInst,
    ];
    for (let i = 0; i < parkedInsts.length; i++) {
      const inst = parkedInsts[i];
      inst.visible = i < 6 ? parkedSedanList.length > 0 : parkedSuvList.length > 0;
      inst.instanceMatrix.needsUpdate = true;
      inst.castShadow = false;
      inst.receiveShadow = false;
    }
    if (parkedSedanInst.instanceColor) parkedSedanInst.instanceColor.needsUpdate = true;
    if (parkedSuvInst.instanceColor) parkedSuvInst.instanceColor.needsUpdate = true;
    this.group.add(...parkedInsts);

    // 9c. Barra da Tijuca Spaced Modern Condo Complexes & Setback Gardens (Setor 3: 5525..6905 m)
    const barraPlacements: Array<{
      x: number;
      y: number;
      z: number;
      yaw: number;
      w: number;
      h: number;
      d: number;
      colorHex: number;
    }> = [];
    const barraGardens: Array<{ x: number; y: number; z: number; yaw: number; len: number }> = [];
    const barraWallSegments: Array<{ x: number; y: number; z: number; yaw: number; len: number }> = [];
    const barraShrubs: Array<{ x: number; y: number; z: number; s: number }> = [];
    const barraPalette = [0xf8fafc, 0xe2e8f0, 0xf3ead8, 0xcbd5e1];

    for (let s = 5555; s <= 6875; s += 72) {
      if (isNearTunnel(s, 30) || isOnBridge(s, 28)) continue;
      // Keep Barra Grass Chicane (6120..6680 m) 100% open and clear of walls & gardens
      if (s >= 6120 && s <= 6680) continue;
      const f = sampleAt(s);
      const yaw = headingYawFromFrame(f);

      // Garden setback strip + low perimeter wall + guardhouse ("guarita")
      const gardenLat = -(f.wallHalfW + 14.5);
      barraGardens.push({
        x: f.posX + f.rightX * gardenLat,
        y: f.posY - 0.16,
        z: f.posZ + f.rightZ * gardenLat,
        yaw,
        len: 48,
      });
      const wallLat = -(f.wallHalfW + 8.5);
      barraWallSegments.push({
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
          x: fg.posX + fg.rightX * sLat,
          y: fg.posY + 0.75,
          z: fg.posZ + fg.rightZ * sLat,
          s: 1.2 + hash01(sg * 0.61) * 0.85,
        });
        if (g !== 0) {
          palmPlacements.push({
            x: fg.posX + fg.rightX * (sLat - 2.2),
            y: fg.posY - 0.1,
            z: fg.posZ + fg.rightZ * (sLat - 2.2),
            rotY: hash01(sg * 2.1) * Math.PI * 2,
            scale: 0.95 + hash01(sg * 0.87) * 0.35,
          });
        }
      }

      // Layer 1 slender modern residential tower (25..42 m setback)
      const t1W = 11 + hash01(s * 0.51) * 4.5;
      const t1D = 12 + hash01(s * 0.77) * 5.0;
      const t1H = 36 + hash01(s * 1.07) * 30;
      const t1Lat = -(f.wallHalfW + 26 + hash01(s * 0.39) * 16 + t1W * 0.5);
      barraPlacements.push({
        x: f.posX + f.rightX * t1Lat,
        y: f.posY + t1H * 0.5 - 0.5,
        z: f.posZ + f.rightZ * t1Lat,
        yaw,
        w: t1W,
        h: t1H,
        d: t1D,
        colorHex: barraPalette[Math.floor(hash01(s * 0.93) * barraPalette.length) % barraPalette.length],
      });

      // Layer 2 tall background tower staggered behind (52..76 m setback)
      const fBack = sampleAt(s + 32);
      if (!isNearTunnel(s + 32, 26) && !isOnBridge(s + 32, 24)) {
        const t2W = 12.5 + hash01(s * 0.67 + 9) * 5.0;
        const t2D = 13.5 + hash01(s * 0.89 + 3) * 5.5;
        const t2H = 48 + hash01(s * 1.29 + 7) * 34;
        const t2Lat = -(fBack.wallHalfW + 52 + hash01(s * 0.41 + 5) * 22 + t2W * 0.5);
        barraPlacements.push({
          x: fBack.posX + fBack.rightX * t2Lat,
          y: fBack.posY + t2H * 0.5 - 0.5,
          z: fBack.posZ + fBack.rightZ * t2Lat,
          yaw: headingYawFromFrame(fBack),
          w: t2W,
          h: t2H,
          d: t2D,
          colorHex: barraPalette[Math.floor(hash01(s * 1.49 + 5) * barraPalette.length) % barraPalette.length],
        });
      }
    }

    const barraBldgInst = new THREE.InstancedMesh(
      bldgGeom,
      this.barraBldgMat,
      barraPlacements.length
    );
    const barraCapInst = new THREE.InstancedMesh(bldgGeom, copaCrownMat, barraPlacements.length);
    for (let i = 0; i < barraPlacements.length; i++) {
      const b = barraPlacements[i];
      this.dummy.position.set(b.x, b.y, b.z);
      this.dummy.rotation.set(0, b.yaw, 0);
      this.dummy.scale.set(b.w, b.h, b.d);
      this.dummy.updateMatrix();
      barraBldgInst.setMatrixAt(i, this.dummy.matrix);
      this.tempColor.setHex(b.colorHex);
      barraBldgInst.setColorAt(i, this.tempColor);

      // Sleek helipad / penthouse crown
      this.dummy.position.set(b.x, b.y + b.h * 0.5 + 1.1, b.z);
      this.dummy.scale.set(b.w * 0.58, 2.2, b.d * 0.58);
      this.dummy.updateMatrix();
      barraCapInst.setMatrixAt(i, this.dummy.matrix);
    }
    barraBldgInst.instanceMatrix.needsUpdate = true;
    barraCapInst.instanceMatrix.needsUpdate = true;
    if (barraBldgInst.instanceColor) barraBldgInst.instanceColor.needsUpdate = true;
    this.group.add(barraBldgInst, barraCapInst);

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
    const lawnInst = new THREE.InstancedMesh(bldgGeom, lawnMat, barraGardens.length);
    const wallCondoInst = new THREE.InstancedMesh(bldgGeom, wallCondoMat, barraWallSegments.length);
    const guaritaInst = new THREE.InstancedMesh(bldgGeom, pergolaMat, barraWallSegments.length);
    const shrubInst = new THREE.InstancedMesh(shrubGeom, shrubMat, barraShrubs.length);

    for (let i = 0; i < barraGardens.length; i++) {
      const g = barraGardens[i];
      this.dummy.position.set(g.x, g.y, g.z);
      this.dummy.rotation.set(0, g.yaw, 0);
      this.dummy.scale.set(12.5, 0.25, g.len);
      this.dummy.updateMatrix();
      lawnInst.setMatrixAt(i, this.dummy.matrix);

      const w = barraWallSegments[i];
      this.dummy.position.set(w.x, w.y, w.z);
      this.dummy.rotation.set(0, w.yaw, 0);
      this.dummy.scale.set(0.45, 1.35, w.len);
      this.dummy.updateMatrix();
      wallCondoInst.setMatrixAt(i, this.dummy.matrix);

      // Guarita box at entrance
      const fwdX = -Math.sin(w.yaw);
      const fwdZ = -Math.cos(w.yaw);
      this.dummy.position.set(w.x - fwdX * 4, w.y + 1.0, w.z - fwdZ * 4);
      this.dummy.scale.set(3.2, 2.9, 3.8);
      this.dummy.updateMatrix();
      guaritaInst.setMatrixAt(i, this.dummy.matrix);
    }
    for (let i = 0; i < barraShrubs.length; i++) {
      const sh = barraShrubs[i];
      this.dummy.position.set(sh.x, sh.y, sh.z);
      this.dummy.rotation.set(0, i * 1.1, 0);
      this.dummy.scale.set(sh.s * 1.2, sh.s * 0.85, sh.s * 1.2);
      this.dummy.updateMatrix();
      shrubInst.setMatrixAt(i, this.dummy.matrix);
    }
    lawnInst.instanceMatrix.needsUpdate = true;
    wallCondoInst.instanceMatrix.needsUpdate = true;
    guaritaInst.instanceMatrix.needsUpdate = true;
    shrubInst.instanceMatrix.needsUpdate = true;
    this.group.add(lawnInst, wallCondoInst, guaritaInst, shrubInst);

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
    for (const s of [5645, 5790, 5935, 6055, 6785]) {
      const f = sampleAt(s);
      const latR = f.wallHalfW + 15.8 + hash01(s * 0.51) * 1.8;
      barraLifeguards.push({
        x: f.posX + f.rightX * latR,
        y: f.posY - 0.45,
        z: f.posZ + f.rightZ * latR,
        yaw: headingYawFromFrame(f),
      });
    }
    for (const s of [5615, 5755, 5895, 6025, 6750, 6865]) {
      const f = sampleAt(s);
      const latR = f.wallHalfW + 17.5 + hash01(s * 0.63) * 2.2;
      barraNets.push({
        x: f.posX + f.rightX * latR,
        y: f.posY - 0.55,
        z: f.posZ + f.rightZ * latR,
        yaw: headingYawFromFrame(f) + Math.PI * 0.5,
      });
    }

    // 22 beach umbrella clusters (3 umbrellas each = 66 units; keeps 6120..6680 m |lat| < 26 m 100% clear)
    const barraUmbrellaCenters = [
      5560, 5600, 5640, 5685, 5735, 5780, 5825, 5875, 5920, 5965, 6010, 6060, 6098,
      6250, 6360, 6470, 6575, 6705, 6745, 6790, 6835, 6875,
    ];
    for (let ci = 0; ci < barraUmbrellaCenters.length; ci++) {
      const sc = barraUmbrellaCenters[ci];
      const inChicane = sc >= 6120 && sc <= 6680;
      const f = sampleAt(sc);
      const baseLat = inChicane
        ? Math.max(28.5, f.wallHalfW + 14.0) + hash01(sc * 0.43) * 4.5
        : f.wallHalfW + 12.2 + hash01(sc * 0.43) * 10.5;
      for (let u = 0; u < 3; u++) {
        const dS = (u - 1) * 3.4 + (hash01(sc + u * 11) - 0.5) * 1.4;
        const dLat = (u === 1 ? 2.4 : 0) + (hash01(sc + u * 23) - 0.5) * 2.0;
        const fu = sampleAt(sc + dS);
        const latU = baseLat + dLat;
        const sandY = fu.posY - 0.25 - Math.min(1.0, (latU - fu.wallHalfW) * 0.032);
        barraUmbrellas.push({
          x: fu.posX + fu.rightX * latU,
          y: Math.max(OCEAN_Y + 0.22, sandY),
          z: fu.posZ + fu.rightZ * latU,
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

    // 9c-ter. Barra Orla Gramadinho, Restinga Vegetation & Organic Coastal Trees (5525..6905 m)
    const restTurfList: Array<{
      x: number;
      y: number;
      z: number;
      yaw: number;
      sx: number;
      sz: number;
      hex: number;
    }> = [];
    const restShrubList: Array<{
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
        x: f.posX + f.rightX * latTurfR,
        y: f.posY - 0.12,
        z: f.posZ + f.rightZ * latTurfR,
        yaw: yaw + (hash01(s * 0.81) - 0.5) * 0.35,
        sx: 2.6 + hash01(s * 0.59) * 2.4,
        sz: 7.5 + hash01(s * 0.93) * 8.0,
        hex: turfPalette[Math.floor(hash01(s * 1.37) * turfPalette.length) % turfPalette.length],
      });

      // Left sidewalk verge green strip patches (strictly clear of chicane driving cut)
      if (Math.floor(s / 28) % 2 === 0) {
        const latTurfL = -(inChicane
          ? Math.max(26.0, f.wallHalfW + 3.4 + hash01(s * 0.67) * 2.0)
          : f.wallHalfW + 3.4 + hash01(s * 0.67) * 2.0);
        restTurfList.push({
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

      // Sparse organic coastal almond / restinga canopy trees (zero trees inside |lat| < 25.5m in chicane)
      if (hash01(s * 2.41) > 0.36) {
        const sT = s + (hash01(s * 1.63) - 0.5) * 14;
        if (!isNearTunnel(sT, 26) && !isOnBridge(sT, 24)) {
          const ft = sampleAt(sT);
          const onLeft = hash01(sT * 0.91) > 0.58;
          const latT = onLeft
            ? -(ft.wallHalfW + 4.4 + hash01(sT * 0.39) * 2.8)
            : ft.wallHalfW + 5.2 + hash01(sT * 0.57) * 7.8;
          if (sT >= 6120 && sT <= 6680 && Math.abs(latT) < 25.5) continue;
          restTreeList.push({
            x: ft.posX + ft.rightX * latT,
            y: ft.posY - 0.15,
            z: ft.posZ + ft.rightZ * latT,
            ry: hash01(sT * 3.1) * Math.PI * 2,
            sc: 0.74 + hash01(sT * 1.07) * 0.56,
            hex: coastalTreePalette[Math.floor(hash01(sT * 1.83) * coastalTreePalette.length) % coastalTreePalette.length],
          });
        }
      }
    }

    const turfGeom = this.trackGeo(new THREE.CylinderGeometry(1.0, 1.15, 0.24, 7));
    const turfMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, metalness: 0.02, flatShading: true })
    );
    const restTurfInst = new THREE.InstancedMesh(turfGeom, turfMat, Math.max(1, restTurfList.length));
    for (let i = 0; i < restTurfList.length; i++) {
      const tp = restTurfList[i];
      this.dummy.position.set(tp.x, tp.y, tp.z);
      this.dummy.rotation.set(0, tp.yaw, 0);
      this.dummy.scale.set(tp.sx, 1, tp.sz);
      this.dummy.updateMatrix();
      restTurfInst.setMatrixAt(i, this.dummy.matrix);
      this.tempColor.setHex(tp.hex);
      restTurfInst.setColorAt(i, this.tempColor);
    }
    restTurfInst.visible = restTurfList.length > 0;
    restTurfInst.instanceMatrix.needsUpdate = true;
    if (restTurfInst.instanceColor) restTurfInst.instanceColor.needsUpdate = true;

    const restShrubGeom = this.trackGeo(new THREE.DodecahedronGeometry(0.95, 0));
    const restShrubMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true })
    );
    const restShrubInst = new THREE.InstancedMesh(restShrubGeom, restShrubMat, Math.max(1, restShrubList.length));
    for (let i = 0; i < restShrubList.length; i++) {
      const sb = restShrubList[i];
      this.dummy.position.set(sb.x, sb.y, sb.z);
      this.dummy.rotation.set(0, sb.ry, 0);
      this.dummy.scale.set(sb.sx, sb.sy, sb.sz);
      this.dummy.updateMatrix();
      restShrubInst.setMatrixAt(i, this.dummy.matrix);
      this.tempColor.setHex(sb.hex);
      restShrubInst.setColorAt(i, this.tempColor);
    }
    restShrubInst.visible = restShrubList.length > 0;
    restShrubInst.instanceMatrix.needsUpdate = true;
    if (restShrubInst.instanceColor) restShrubInst.instanceColor.needsUpdate = true;

    const restTrunkGeom = this.trackGeo(new THREE.CylinderGeometry(0.18, 0.3, 3.6, 6));
    restTrunkGeom.translate(0, 1.8, 0);
    const restCrownGeom = this.trackGeo(new THREE.DodecahedronGeometry(2.5, 1));
    restCrownGeom.scale(1.28, 0.72, 1.2);
    const restCrownMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, flatShading: true })
    );
    const restTrunkInst = new THREE.InstancedMesh(restTrunkGeom, deckMat, Math.max(1, restTreeList.length));
    const restCrownInst = new THREE.InstancedMesh(restCrownGeom, restCrownMat, Math.max(1, restTreeList.length));
    for (let i = 0; i < restTreeList.length; i++) {
      const tr = restTreeList[i];
      this.dummy.position.set(tr.x, tr.y, tr.z);
      this.dummy.rotation.set(0, tr.ry, 0);
      this.dummy.scale.set(tr.sc, tr.sc, tr.sc);
      this.dummy.updateMatrix();
      restTrunkInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(tr.x, tr.y + 3.8 * tr.sc, tr.z);
      this.dummy.updateMatrix();
      restCrownInst.setMatrixAt(i, this.dummy.matrix);
      this.tempColor.setHex(tr.hex);
      restCrownInst.setColorAt(i, this.tempColor);
    }
    restTrunkInst.visible = restTreeList.length > 0;
    restCrownInst.visible = restTreeList.length > 0;
    restTrunkInst.instanceMatrix.needsUpdate = true;
    restCrownInst.instanceMatrix.needsUpdate = true;
    if (restCrownInst.instanceColor) restCrownInst.instanceColor.needsUpdate = true;
    this.group.add(restTurfInst, restShrubInst, restTrunkInst, restCrownInst);

    // 9d. Tijuca Faceted Granite Rock Outcrops & Multi-Tone Layered Tropical Forest
    //     - Faceted low-poly rock blocks embedded on left slope & right talus (outside Mirante)
    //     - 3-tone natural canopy colors & varied heights
    //     - Selective left-upper canopy window (s ~ 2950..3650m) framing Cristo Redentor
    const rockPlacements: Array<{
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
    const slopeRockGeom = this.trackGeo(new THREE.DodecahedronGeometry(1.4, 0));
    const slopeRockMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0.04,
        flatShading: true,
      })
    );
    const slopeRockInst = new THREE.InstancedMesh(
      slopeRockGeom,
      slopeRockMat,
      rockPlacements.length
    );
    for (let i = 0; i < rockPlacements.length; i++) {
      const r = rockPlacements[i];
      this.dummy.position.set(r.x, r.y, r.z);
      this.dummy.rotation.set(r.rx, r.ry, r.rz);
      this.dummy.scale.set(r.sx, r.sy, r.sz);
      this.dummy.updateMatrix();
      slopeRockInst.setMatrixAt(i, this.dummy.matrix);
      this.tempColor.setHex(r.colorHex);
      slopeRockInst.setColorAt(i, this.tempColor);
    }
    slopeRockInst.instanceMatrix.needsUpdate = true;
    if (slopeRockInst.instanceColor) slopeRockInst.instanceColor.needsUpdate = true;
    this.group.add(slopeRockInst);

    // 9d-bis. Tijuca Multi-Silhouette Mata Atlântica Rainforest (3 silhouettes, 5 vibrant green tints)
    const tijucaPalette = [0x15803d, 0x22c55e, 0x65a30d, 0x10b981, 0x4d7c0f];
    const broadTrees: Array<{ x: number; y: number; z: number; rotY: number; sc: number; wAspect: number; hAspect: number; tint: number; upperTint: number; offX: number; offZ: number }> = [];
    const embaubaTrees: Array<{ x: number; y: number; z: number; rotY: number; sc: number; hAspect: number; tint: number; leanX: number; leanZ: number }> = [];
    const tijucaShrubs: Array<{ x: number; y: number; z: number; rotY: number; sc: number; tint: number }> = [];
    const tijucaSlopeCanopies: Array<{ s: number; x: number; y: number; z: number; rotY: number; sx: number; sy: number; sz: number; tint: number }> = [];

    for (let s = RIO_SECTOR_1_END - 60; s <= RIO_SECTOR_2_END + 60; s += 11) {
      if (isNearTunnel(s, 22) || isOnBridge(s, 18)) continue;
      const f = sampleAt(s);
      const edgeEnv =
        smoothstep(RIO_SECTOR_1_END - 60, RIO_SECTOR_1_END + 70, s) *
        (1 - smoothstep(RIO_SECTOR_2_END - 70, RIO_SECTOR_2_END + 60, s));
      if (edgeEnv < 0.15) continue;

      const s2RidgeClimb = smoothstep(2785, 2920, s);
      const inS2 =
        smoothstep(RIO_SECTOR_1_END - 130, RIO_SECTOR_1_END + 130, s) *
        (1 - smoothstep(RIO_SECTOR_2_END - 140, RIO_SECTOR_2_END + 140, s));

      // Selective upper-canopy sightline window on left during Tijuca climb (2950..3650m) for Cristo Redentor
      const cristoWindow =
        smoothstep(2930, 3030, s) * (1 - smoothstep(3550, 3660, s));

      for (let layer = 0; layer < 2; layer++) {
        if (layer === 1 && cristoWindow > 0.35) continue;
        const roll = hash01(s * 0.47 + layer * 13.7);
        const silType = roll < 0.48 ? 0 : roll < 0.78 ? 1 : 2; // 0: broad, 1: organic embaúba, 2: dense shrub
        const baseScale = 0.68 + hash01(s * 0.73 + layer * 19.1) * 0.94;
        const windowAtten = layer === 0 ? 1 - cristoWindow * 0.38 : 1;
        const sc = baseScale * edgeEnv * windowAtten;
        const dLatL = (silType === 2 ? 2.8 : 3.5) + layer * 7.8 + hash01(s * 0.41 + layer) * 3.0;
        const latL = -(f.wallHalfW + dLatL);
        const yBase = f.posY - 0.35 + 14.5 * inS2 * s2RidgeClimb * (dLatL / 48.0);
        const tint = tijucaPalette[Math.floor(hash01(s * 0.89 + layer) * tijucaPalette.length) % tijucaPalette.length];
        const upperTint = tijucaPalette[Math.floor(hash01(s * 1.31 + layer) * tijucaPalette.length) % tijucaPalette.length];

        if (silType === 0) {
          broadTrees.push({
            x: f.posX + f.rightX * latL,
            y: yBase,
            z: f.posZ + f.rightZ * latL,
            rotY: hash01(s * 1.17 + layer) * Math.PI * 2,
            sc,
            wAspect: 0.9 + hash01(s * 0.59 + layer) * 0.45,
            hAspect: 0.85 + hash01(s * 0.83 + layer) * 0.45,
            tint,
            upperTint,
            offX: f.rightX * (1.1 * sc),
            offZ: f.rightZ * (1.1 * sc),
          });
        } else if (silType === 1) {
          embaubaTrees.push({
            x: f.posX + f.rightX * latL,
            y: yBase,
            z: f.posZ + f.rightZ * latL,
            rotY: hash01(s * 1.17 + layer) * Math.PI * 2,
            sc: sc * 1.05,
            hAspect: 0.9 + hash01(s * 0.93 + layer) * 0.35,
            tint,
            leanX: (hash01(s * 2.1 + layer) - 0.5) * 0.12,
            leanZ: (hash01(s * 3.7 + layer) - 0.5) * 0.12,
          });
        } else {
          tijucaShrubs.push({
            x: f.posX + f.rightX * latL,
            y: yBase + 0.45,
            z: f.posZ + f.rightZ * latL,
            rotY: hash01(s * 1.63 + layer) * Math.PI * 2,
            sc: sc * 0.9,
            tint,
          });
        }
      }

      // Layered tropical hillside foliage blanketing the rising left Tijuca slope (pruned redundant overlap for mobile FPS)
      if (!isNearTunnel(s, 45) && s >= 2795 && s <= 4960) {
        const tierCount = hash01(s * 0.41) > 0.48 ? 2 : 1;
        for (let tier = 0; tier < tierCount; tier++) {
          const dLatSlope = 9.0 + tier * 13.5 + hash01(s * 0.67 + tier * 17) * 7.5;
          const latSlope = -(f.wallHalfW + dLatSlope);
          const slopeY = f.posY + 14.5 * inS2 * s2RidgeClimb * (dLatSlope / 48.0);
          const hScale = (0.9 + hash01(s * 1.19 + tier * 11) * 0.72) * (1 - cristoWindow * 0.25);
          const wScale = 1.4 + hash01(s * 0.83 + tier * 29) * 1.15;
          tijucaSlopeCanopies.push({
            s,
            x: f.posX + f.rightX * latSlope,
            y: slopeY + 0.25 * hScale,
            z: f.posZ + f.rightZ * latSlope,
            rotY: hash01(s * 2.41 + tier * 13) * Math.PI * 2,
            sx: wScale,
            sy: hScale,
            sz: wScale * (0.85 + hash01(s * 1.51 + tier) * 0.35),
            tint: tijucaPalette[Math.floor(hash01(s * 1.77 + tier * 7) * tijucaPalette.length) % tijucaPalette.length],
          });
        }
      }

      if (f.miranteFactor < 0.16) {
        const rightFade = Math.min(1, (0.16 - f.miranteFactor) / 0.16) * edgeEnv;
        const rollR = hash01(s * 1.83);
        const silTypeR = rollR < 0.5 ? 0 : rollR < 0.75 ? 1 : 2;
        const sc = (0.72 + hash01(s * 1.31) * 0.82) * rightFade;
        const latR = f.wallHalfW + (silTypeR === 2 ? 1.8 : 3.6) + hash01(s * 0.69) * 2.8;
        const tint = tijucaPalette[Math.floor(hash01(s * 2.11) * tijucaPalette.length) % tijucaPalette.length];
        const upperTint = tijucaPalette[Math.floor(hash01(s * 2.47) * tijucaPalette.length) % tijucaPalette.length];

        if (silTypeR === 0) {
          broadTrees.push({
            x: f.posX + f.rightX * latR,
            y: f.posY - 1.35,
            z: f.posZ + f.rightZ * latR,
            rotY: hash01(s * 1.73) * Math.PI * 2,
            sc,
            wAspect: 0.92 + hash01(s * 0.97) * 0.4,
            hAspect: 0.82 + hash01(s * 1.49) * 0.42,
            tint,
            upperTint,
            offX: -f.rightX * (1.0 * sc),
            offZ: -f.rightZ * (1.0 * sc),
          });
        } else if (silTypeR === 1) {
          embaubaTrees.push({
            x: f.posX + f.rightX * latR,
            y: f.posY - 1.35,
            z: f.posZ + f.rightZ * latR,
            rotY: hash01(s * 1.73) * Math.PI * 2,
            sc: sc * 1.1,
            hAspect: 0.9 + hash01(s * 1.13) * 0.35,
            tint,
            leanX: (hash01(s * 3.1) - 0.5) * 0.12,
            leanZ: (hash01(s * 4.7) - 0.5) * 0.12,
          });
        } else {
          tijucaShrubs.push({
            x: f.posX + f.rightX * latR,
            y: f.posY - 0.7,
            z: f.posZ + f.rightZ * latR,
            rotY: hash01(s * 2.29) * Math.PI * 2,
            sc: sc * 0.85,
            tint,
          });
        }
      }
    }

    const fTrunkGeom = this.trackGeo(new THREE.CylinderGeometry(0.3, 0.46, 6.4, 6));
    fTrunkGeom.translate(0, 3.2, 0);
    const fTrunkMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x3b2718, roughness: 0.95, metalness: 0.02 })
    );
    const fCanopyGeom = this.trackGeo(new THREE.DodecahedronGeometry(3.5, 0));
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
    const fCanopyUpperGeom = this.trackGeo(new THREE.DodecahedronGeometry(2.6, 0));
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
        this.canopyChunks.push({
          mesh: inst,
          midS: (minS + maxS) * 0.5,
          halfSpanS: (maxS - minS) * 0.5,
        });
        this.group.add(inst);
      }
    };

    // Silhouette 1: Broad multi-tier canopy tree
    const broadTrunkInst = new THREE.InstancedMesh(fTrunkGeom, fTrunkMat, Math.max(1, broadTrees.length));
    const broadCanopyInst = new THREE.InstancedMesh(fCanopyGeom, fCanopyMat, Math.max(1, broadTrees.length));
    const broadUpperInst = new THREE.InstancedMesh(fCanopyUpperGeom, fCanopyUpperMat, Math.max(1, broadTrees.length));

    for (let i = 0; i < broadTrees.length; i++) {
      const t = broadTrees[i];
      this.dummy.position.set(t.x, t.y, t.z);
      this.dummy.rotation.set(0, t.rotY, 0);
      this.dummy.scale.set(t.sc, t.sc * (1.05 * t.hAspect), t.sc);
      this.dummy.updateMatrix();
      broadTrunkInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(t.x, t.y + 6.4 * t.sc * t.hAspect, t.z);
      this.dummy.scale.set(t.sc * 1.15 * t.wAspect, t.sc * 1.04 * t.hAspect, t.sc * 1.15 * t.wAspect);
      this.dummy.updateMatrix();
      broadCanopyInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(t.x + t.offX, t.y + 9.2 * t.sc * t.hAspect, t.z + t.offZ);
      this.dummy.scale.set(t.sc * 1.04 * t.wAspect, t.sc * 0.92 * t.hAspect, t.sc * 1.04 * t.wAspect);
      this.dummy.updateMatrix();
      broadUpperInst.setMatrixAt(i, this.dummy.matrix);

      this.tempColor.setHex(t.tint);
      broadCanopyInst.setColorAt(i, this.tempColor);
      this.tempColor.setHex(t.upperTint);
      broadUpperInst.setColorAt(i, this.tempColor);
    }
    broadTrunkInst.instanceMatrix.needsUpdate = true;
    broadCanopyInst.instanceMatrix.needsUpdate = true;
    broadUpperInst.instanceMatrix.needsUpdate = true;
    if (broadCanopyInst.instanceColor) broadCanopyInst.instanceColor.needsUpdate = true;
    if (broadUpperInst.instanceColor) broadUpperInst.instanceColor.needsUpdate = true;

    // Silhouette 2: Tall slender native Embaúba with low-poly 3-lobe asymmetric faceted organic canopy (60 tris vs 240 tris)
    const embTrunkGeom = this.trackGeo(new THREE.CylinderGeometry(0.16, 0.28, 9.2, 6, 4));
    const embTrunkPos = embTrunkGeom.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < embTrunkPos.count; i++) {
      const y = embTrunkPos.getY(i) + 4.6;
      const t = y / 9.2;
      embTrunkPos.setX(i, embTrunkPos.getX(i) + Math.sin(t * Math.PI * 0.85) * 0.42);
      embTrunkPos.setY(i, y);
    }
    embTrunkGeom.computeVertexNormals();

    const embLobeA = new THREE.IcosahedronGeometry(2.35, 0);
    embLobeA.scale(1.22, 0.84, 1.08);
    embLobeA.rotateY(0.4);
    const embLobeB = new THREE.IcosahedronGeometry(1.9, 0);
    embLobeB.scale(1.12, 0.88, 1.24);
    embLobeB.rotateZ(0.28);
    const embLobeC = new THREE.IcosahedronGeometry(1.7, 0);
    embLobeC.scale(1.18, 0.78, 1.02);
    embLobeC.rotateX(-0.24);
    const embCanopyGeom = this.trackGeo(
      combineGeometries([
        { geom: embLobeA, x: 0.35, y: 0.1, z: 0.0 },
        { geom: embLobeB, x: -1.55, y: 0.85, z: 0.95 },
        { geom: embLobeC, x: 1.45, y: -0.45, z: -1.05 },
      ])
    );
    embCanopyGeom.computeVertexNormals();

    const embTrunkInst = new THREE.InstancedMesh(embTrunkGeom, fTrunkMat, Math.max(1, embaubaTrees.length));
    const embCanopyInst = new THREE.InstancedMesh(embCanopyGeom, fCanopyMat, Math.max(1, embaubaTrees.length));

    for (let i = 0; i < embaubaTrees.length; i++) {
      const e = embaubaTrees[i];
      this.dummy.position.set(e.x, e.y, e.z);
      this.dummy.rotation.set(e.leanX, e.rotY, e.leanZ);
      this.dummy.scale.set(e.sc, e.sc * e.hAspect, e.sc);
      this.dummy.updateMatrix();
      embTrunkInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(e.x, e.y + 8.9 * e.sc * e.hAspect, e.z);
      this.dummy.rotation.set(e.leanX * 0.5, e.rotY, e.leanZ * 0.5);
      this.dummy.scale.set(e.sc * 1.05, e.sc * 0.96, e.sc * 1.05);
      this.dummy.updateMatrix();
      embCanopyInst.setMatrixAt(i, this.dummy.matrix);
      this.tempColor.setHex(e.tint);
      embCanopyInst.setColorAt(i, this.tempColor);
    }
    embTrunkInst.instanceMatrix.needsUpdate = true;
    embCanopyInst.instanceMatrix.needsUpdate = true;
    if (embCanopyInst.instanceColor) embCanopyInst.instanceColor.needsUpdate = true;

    // Silhouette 3: Dense lower understory shrub & fern cluster hugging slopes
    const tijucaShrubGeom = this.trackGeo(new THREE.IcosahedronGeometry(2.1, 0));
    tijucaShrubGeom.scale(1.4, 0.75, 1.35);
    const tijucaShrubInst = new THREE.InstancedMesh(tijucaShrubGeom, fCanopyMat, Math.max(1, tijucaShrubs.length));
    for (let i = 0; i < tijucaShrubs.length; i++) {
      const s = tijucaShrubs[i];
      this.dummy.position.set(s.x, s.y, s.z);
      this.dummy.rotation.set(0, s.rotY, 0);
      this.dummy.scale.set(s.sc, s.sc, s.sc);
      this.dummy.updateMatrix();
      tijucaShrubInst.setMatrixAt(i, this.dummy.matrix);
      this.tempColor.setHex(s.tint);
      tijucaShrubInst.setColorAt(i, this.tempColor);
    }
    tijucaShrubInst.instanceMatrix.needsUpdate = true;
    if (tijucaShrubInst.instanceColor) tijucaShrubInst.instanceColor.needsUpdate = true;

    for (const inst of [
      broadTrunkInst,
      broadCanopyInst,
      broadUpperInst,
      embTrunkInst,
      embCanopyInst,
      tijucaShrubInst,
    ]) {
      inst.computeBoundingSphere();
      inst.castShadow = false;
      inst.receiveShadow = false;
    }

    // Layered hillside canopy clusters split into 4 spatial chunks along s for efficient frustum culling
    addChunkedCanopyMeshes(tijucaSlopeCanopies, 4, distantSlopeCanopyGeom, fCanopyMat);

    this.group.add(
      broadTrunkInst,
      broadCanopyInst,
      broadUpperInst,
      embTrunkInst,
      embCanopyInst,
      tijucaShrubInst
    );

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
    const vcApproachApron = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(12.2, 0.42, 16.5)), vcTerraceMat);
    vcApproachApron.position.set(-6.6, -0.08, 0);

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
    vcParkedSedan.position.set(-6.4, 0.16, -4.6);
    vcParkedSedan.rotation.y = Math.PI;
    const vcParkedSuv = new THREE.Mesh(parkedSuvGeom, vcCarBlueMat);
    vcParkedSuv.add(
      new THREE.Mesh(parkedSuvGlassGeom, parkedGlassMat),
      new THREE.Mesh(parkedSuvWheelsGeom, parkedWheelMat),
      new THREE.Mesh(parkedSuvRimsGeom, parkedRimMat),
      new THREE.Mesh(parkedSuvHeadGeom, parkedHeadlightMat),
      new THREE.Mesh(parkedSuvTailGeom, parkedTaillightMat)
    );
    vcParkedSuv.position.set(-6.4, 0.16, 4.5);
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

    // 9d-quater. Full-Sector-2 Continuous Mountain Forest Skirt (Right Cliff & Left Ridge Back-Slope)
    //            + Distant Zona Sul / Lagoa City Silhouette below Mirante & Tijuca
    //            Starts at s = 2785 m (45 m clear of Tunnel 1 exit!) to s = 5090 m with DoubleSide terrain & chunked low-poly canopies
    const mirSkirtStartRing = Math.round(2785 / WORLD_STEP_M);
    const mirSkirtEndRing = Math.round(5145 / WORLD_STEP_M);
    const mirSkirtRings = mirSkirtEndRing - mirSkirtStartRing + 1;
    const mirSkirtCols = 6;
    const mirSkirtPos = new Float32Array(mirSkirtRings * mirSkirtCols * 3);
    const mirSkirtCol = new Float32Array(mirSkirtRings * mirSkirtCols * 3);
    const mirSkirtMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.93,
        metalness: 0.02,
        flatShading: true,
        side: THREE.DoubleSide,
      })
    );

    // Helper: depress any distant mountain skirt vertex cleanly below OCEAN_Y if it approaches another track sector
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
        return rawY * keep + -14.0 * (1 - keep);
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
      const openCliffBlend =
        smoothstep(3770, 3830, f.s) * (1 - smoothstep(4470, 4530, f.s));
      const lats = [
        f.wallHalfW + 0.35,
        f.wallHalfW + 22.0,
        f.wallHalfW + 58.0,
        f.wallHalfW + 108.0,
        f.wallHalfW + 172.0,
        f.wallHalfW + 255.0,
      ];
      const topY = f.posY - 0.55;
      const farDropY = -14.0 - 34.0 * openCliffBlend; // plunges continuously to -48.0 m (<= -45 m) on open cliff!
      const ys = [
        topY * endFade + -14.0 * (1 - endFade),
        (Math.max(-1.2, topY * 0.72 - 2.6)) * endFade + -14.0 * (1 - endFade),
        (Math.max(-1.5, topY * 0.44 - 2.2)) * endFade + -14.0 * (1 - endFade),
        (Math.max(-1.6, topY * 0.16 - 1.2)) * endFade + -14.0 * (1 - endFade),
        (-0.9 - 14.0 * openCliffBlend) * endFade + -14.0 * (1 - endFade),
        farDropY,
      ];
      const rBase = li * mirSkirtCols;
      for (let k = 0; k < mirSkirtCols; k++) {
        const p = (rBase + k) * 3;
        const vx = f.posX + f.rightX * lats[k];
        const vz = f.posZ + f.rightZ * lats[k];
        const vy = k === 0 ? ys[k] : depressNearOtherTrack(vx, vz, ys[k], globalRing);
        mirSkirtPos[p] = vx;
        mirSkirtPos[p + 1] = vy;
        mirSkirtPos[p + 2] = vz;
        if (k <= 3) {
          // Lush Atlantic rainforest slope tones (continuous dark-to-medium green carpet)
          const vShade = 0.84 + hash01(f.s * 0.37 + k * 13) * 0.24;
          mirSkirtCol[p] = 0.13 * vShade;
          mirSkirtCol[p + 1] = 0.33 * vShade;
          mirSkirtCol[p + 2] = 0.15 * vShade;
        } else {
          // Lowland coastal forest / urban waterfront ground beneath distant Zona Sul silhouette
          mirSkirtCol[p] = k === 4 ? 0.34 : 0.28;
          mirSkirtCol[p + 1] = k === 4 ? 0.44 : 0.38;
          mirSkirtCol[p + 2] = k === 4 ? 0.32 : 0.30;
        }
      }

      // Cascading forest canopy clusters embedded into right slope (pruned overlap & wider crowns for mobile FPS)
      if (li % 7 === 0 && endFade > 0.45 && f.s >= 3320 && f.s <= 4880) {
        const tierCount = 3;
        for (let t = 0; t < tierCount; t++) {
          const frac = (t + 0.3 + hash01(f.s * 0.53 + t * 19) * 0.42) / tierCount;
          const latC = f.wallHalfW + 19.0 + frac * 84.0;
          // Exact piecewise-linear height on mirSkirtMesh at latC
          let slopeYAtLat = ys[3];
          for (let k = 0; k < 4; k++) {
            if (latC >= lats[k] && latC <= lats[k + 1]) {
              const u = (latC - lats[k]) / Math.max(1e-4, lats[k + 1] - lats[k]);
              slopeYAtLat = ys[k] + (ys[k + 1] - ys[k]) * u;
              break;
            }
          }
          const cx = f.posX + f.rightX * latC;
          const cz = f.posZ + f.rightZ * latC;
          slopeYAtLat = depressNearOtherTrack(cx, cz, slopeYAtLat, globalRing);
          const scW = 1.85 + hash01(f.s * 0.79 + t * 11) * 1.5;
          const scH = 0.96 + hash01(f.s * 1.13 + t * 7) * 0.72;
          // Embed base firmly into mirSkirtMesh while keeping canopy tops strictly below Mirante sightline (f.posY - 2.0 m)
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

    const mirSkirtIdx = new Uint32Array((mirSkirtRings - 1) * (mirSkirtCols - 1) * 6);
    let mPtr = 0;
    for (let i = 0; i < mirSkirtRings - 1; i++) {
      const r0 = i * mirSkirtCols;
      const r1 = r0 + mirSkirtCols;
      for (let k = 0; k < mirSkirtCols - 1; k++) {
        const a0 = r0 + k;
        const b0 = a0 + 1;
        const a1 = r1 + k;
        const b1 = a1 + 1;
        mirSkirtIdx[mPtr++] = a0;
        mirSkirtIdx[mPtr++] = b0;
        mirSkirtIdx[mPtr++] = a1;
        mirSkirtIdx[mPtr++] = b0;
        mirSkirtIdx[mPtr++] = b1;
        mirSkirtIdx[mPtr++] = a1;
      }
    }
    const mirSkirtGeom = new THREE.BufferGeometry();
    mirSkirtGeom.setAttribute('position', new THREE.BufferAttribute(mirSkirtPos, 3));
    mirSkirtGeom.setAttribute('color', new THREE.BufferAttribute(mirSkirtCol, 3));
    mirSkirtGeom.setIndex(new THREE.BufferAttribute(mirSkirtIdx, 1));
    mirSkirtGeom.computeVertexNormals();
    const mirSkirtMesh = new THREE.Mesh(this.trackGeo(mirSkirtGeom), mirSkirtMat);
    mirSkirtMesh.renderOrder = -2;
    mirSkirtMesh.castShadow = false;
    mirSkirtMesh.receiveShadow = false;
    this.group.add(mirSkirtMesh);

    // Continuous Left Tijuca Mountain Ridge Extension & Back-Slope (seals the ridge beyond -48 m down to -14 m underwater)
    const leftMtnCols = 4;
    const leftMtnPos = new Float32Array(mirSkirtRings * leftMtnCols * 3);
    const leftMtnCol = new Float32Array(mirSkirtRings * leftMtnCols * 3);
    for (let li = 0; li < mirSkirtRings; li++) {
      const globalRing = mirSkirtStartRing + li;
      const f = frames[globalRing];
      const s = f.s;
      const endFade = smoothstep(0, 22, li) * smoothstep(0, 26, mirSkirtRings - 1 - li);
      const s2RidgeClimb = smoothstep(2785, 2920, s);
      const inS2 =
        smoothstep(RIO_SECTOR_1_END - 130, RIO_SECTOR_1_END + 130, s) *
        (1 - smoothstep(RIO_SECTOR_2_END - 140, RIO_SECTOR_2_END + 140, s));
      const cristoDip = 1 - 0.42 * smoothstep(2930, 3040, s) * (1 - smoothstep(3540, 3660, s));
      const edgeY = f.posY - 0.25 * (1 - inS2) + 14.5 * inS2 * s2RidgeClimb;
      const latsL = [
        -(f.wallHalfW + 44.0),
        -(f.wallHalfW + 102.0),
        -(f.wallHalfW + 180.0),
        -(f.wallHalfW + 265.0),
      ];
      const ysL = [
        (edgeY - 0.5) * endFade + -14.0 * (1 - endFade),
        (edgeY + 12.5 * cristoDip) * endFade + -14.0 * (1 - endFade),
        (edgeY * 0.42 + 2.5) * endFade + -14.0 * (1 - endFade),
        -14.0,
      ];
      const rBase = li * leftMtnCols;
      for (let k = 0; k < leftMtnCols; k++) {
        const p = (rBase + k) * 3;
        const vx = f.posX + f.rightX * latsL[k];
        const vz = f.posZ + f.rightZ * latsL[k];
        const vy = k === 0 ? ysL[k] : depressNearOtherTrack(vx, vz, ysL[k], globalRing);
        leftMtnPos[p] = vx;
        leftMtnPos[p + 1] = vy;
        leftMtnPos[p + 2] = vz;
        const vShade = 0.82 + hash01(s * 0.41 + k * 17) * 0.24;
        leftMtnCol[p] = 0.14 * vShade;
        leftMtnCol[p + 1] = 0.34 * vShade;
        leftMtnCol[p + 2] = 0.16 * vShade;
      }
    }
    const leftMtnIdx = new Uint32Array((mirSkirtRings - 1) * (leftMtnCols - 1) * 6);
    let lmPtr = 0;
    for (let i = 0; i < mirSkirtRings - 1; i++) {
      const r0 = i * leftMtnCols;
      const r1 = r0 + leftMtnCols;
      for (let k = 0; k < leftMtnCols - 1; k++) {
        const a0 = r0 + k;
        const b0 = a0 + 1;
        const a1 = r1 + k;
        const b1 = a1 + 1;
        leftMtnIdx[lmPtr++] = a0;
        leftMtnIdx[lmPtr++] = a1;
        leftMtnIdx[lmPtr++] = b0;
        leftMtnIdx[lmPtr++] = b0;
        leftMtnIdx[lmPtr++] = a1;
        leftMtnIdx[lmPtr++] = b1;
      }
    }
    const leftMtnGeom = new THREE.BufferGeometry();
    leftMtnGeom.setAttribute('position', new THREE.BufferAttribute(leftMtnPos, 3));
    leftMtnGeom.setAttribute('color', new THREE.BufferAttribute(leftMtnCol, 3));
    leftMtnGeom.setIndex(new THREE.BufferAttribute(leftMtnIdx, 1));
    leftMtnGeom.computeVertexNormals();
    const leftMtnMesh = new THREE.Mesh(this.trackGeo(leftMtnGeom), mirSkirtMat);
    leftMtnMesh.renderOrder = -2;
    leftMtnMesh.castShadow = false;
    leftMtnMesh.receiveShadow = false;
    this.group.add(leftMtnMesh);

    // Split distant Mirante cascading forest canopies into 4 spatial frustum-culled chunks (20 tris/canopy)
    addChunkedCanopyMeshes(mirForestClusters, 4, distantSlopeCanopyGeom, fCanopyMat);

    // Distant Zona Sul / Lagoa low-poly city skyline below the Tijuca ridge (4 architectural tones, 0.45x..2.15x height variation, organic gaps)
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
    const distantCityPalette = [0xe6d7be, 0xf3efe6, 0xb9b4ab, 0xd69a7e];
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
    for (let s = 3580; s <= 4560; s += 30) {
      const f = sampleAt(s);
      const yaw = headingYawFromFrame(f);
      for (let row = 0; row < 4; row++) {
        // Organic street/courtyard gaps (~24% empty slots) to break up uniform block walls
        if (hash01(s * 0.71 + row * 13) < 0.24) continue;
        const latCity = f.wallHalfW + 148.0 + row * 30.0 + hash01(s * 0.43 + row * 17) * 18.0;
        const wx = f.posX + f.rightX * latCity;
        const wz = f.posZ + f.rightZ * latCity;
        if (!isClearOfAllTrack(wx, wz, 120)) continue;
        const bw = 9.5 + hash01(s * 0.67 + row * 11) * 11.5;
        const bd = 9.5 + hash01(s * 0.89 + row * 19) * 12.0;
        const hScale = 0.45 + hash01(s * 1.23 + row * 29) * 1.70; // 0.45x..2.15x variation
        const bh = 15.0 * hScale;
        distantCityBlocks.push({
          x: wx,
          y: -1.15 + bh * 0.5,
          z: wz,
          yaw: yaw + (hash01(s * 1.51 + row) - 0.5) * 0.35,
          w: bw,
          h: bh,
          d: bd,
          hex: distantCityPalette[Math.floor(hash01(s * 2.11 + row * 7) * distantCityPalette.length) % distantCityPalette.length],
        });
      }
    }
    const distantCityMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.86,
        metalness: 0.04,
      })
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
    distantCityInst.castShadow = false;
    distantCityInst.receiveShadow = false;
    this.group.add(distantCityInst);

    // 9e. Street & Mountain Lamp Posts around the full 7,500m loop (using pre-computed lampPlacements)
    const poleGeom = this.trackGeo(new THREE.CylinderGeometry(0.09, 0.14, 7.2, 6));
    poleGeom.translate(0, 3.6, 0);
    const poleMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.52 })
    );
    const glowGeom = this.trackGeo(new THREE.SphereGeometry(0.42, 8, 6));
    const lampCount = Math.max(1, lampPlacements.length);
    const lampPoleInst = new THREE.InstancedMesh(poleGeom, poleMat, lampCount);
    const lampGlowInst = new THREE.InstancedMesh(glowGeom, this.lampGlowMat, lampCount);

    for (let i = 0; i < lampPlacements.length; i++) {
      const l = lampPlacements[i];
      this.dummy.position.set(l.px, l.py, l.pz);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      lampPoleInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(l.gx, l.gy, l.gz);
      this.dummy.updateMatrix();
      lampGlowInst.setMatrixAt(i, this.dummy.matrix);
    }
    lampPoleInst.visible = lampPlacements.length > 0;
    lampGlowInst.visible = lampPlacements.length > 0;
    lampPoleInst.instanceMatrix.needsUpdate = true;
    lampGlowInst.instanceMatrix.needsUpdate = true;
    lampPoleInst.castShadow = false;
    lampPoleInst.receiveShadow = false;
    lampGlowInst.castShadow = false;
    lampGlowInst.receiveShadow = false;
    this.group.add(lampPoleInst, lampGlowInst);

    // 9f. Arcade Yellow/Black Chevron Curve Warning Signs (outer edge of sharp & medium-tight curves)
    //     - Realistically scaled: ~1.35m W x 0.95m H, eye-level center height ~1.65m
    //     - Placed exclusively on OUTER edge of curves where |curvature| >= 0.0095 rad/m
    //     - Spacing: 15m in hairpins (|k| >= 0.017), 20m in standard curves
    //     - Strict exclusion zones: tunnels (±30m), bridge, Crest 1 (3520±95m), Crest 2 (4680±95m),
    //       Mirante right cliff, and inside cut of Barra grass chicane
    const chevRightPlacements: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    const chevLeftPlacements: Array<{ x: number; y: number; z: number; yaw: number }> = [];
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
        x: f.posX + f.rightX * lat,
        y: f.posY,
        z: f.posZ + f.rightZ * lat,
        yaw: headingYawFromFrame(f) + side * 0.16,
      };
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

    const totalChevrons = chevRightPlacements.length + chevLeftPlacements.length;
    const chevBackInst = new THREE.InstancedMesh(chevBackGeom, poleMat, Math.max(1, totalChevrons));
    const chevPostInst = new THREE.InstancedMesh(chevPostGeom, poleMat, Math.max(1, totalChevrons));
    const chevRightInst = new THREE.InstancedMesh(
      chevFaceGeom,
      chevRightMat,
      Math.max(1, chevRightPlacements.length)
    );
    const chevLeftInst = new THREE.InstancedMesh(
      chevFaceGeom,
      chevLeftMat,
      Math.max(1, chevLeftPlacements.length)
    );

    let chevCursor = 0;
    const writeChevronList = (
      list: Array<{ x: number; y: number; z: number; yaw: number }>,
      faceInst: THREE.InstancedMesh
    ): void => {
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        const sinY = Math.sin(c.yaw);
        const cosY = Math.cos(c.yaw);

        this.dummy.position.set(c.x, c.y - 0.05, c.z);
        this.dummy.rotation.set(0, c.yaw, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        chevPostInst.setMatrixAt(chevCursor, this.dummy.matrix);

        this.dummy.position.set(c.x, c.y + 1.65, c.z);
        this.dummy.updateMatrix();
        chevBackInst.setMatrixAt(chevCursor, this.dummy.matrix);

        // Front face (+Z in local frame -> points toward oncoming driver!)
        this.dummy.position.set(c.x + sinY * 0.04, c.y + 1.65, c.z + cosY * 0.04);
        this.dummy.updateMatrix();
        faceInst.setMatrixAt(i, this.dummy.matrix);
        chevCursor++;
      }
    };
    writeChevronList(chevRightPlacements, chevRightInst);
    writeChevronList(chevLeftPlacements, chevLeftInst);

    chevBackInst.visible = totalChevrons > 0;
    chevPostInst.visible = totalChevrons > 0;
    chevRightInst.visible = chevRightPlacements.length > 0;
    chevLeftInst.visible = chevLeftPlacements.length > 0;
    chevBackInst.instanceMatrix.needsUpdate = true;
    chevPostInst.instanceMatrix.needsUpdate = true;
    chevRightInst.instanceMatrix.needsUpdate = true;
    chevLeftInst.instanceMatrix.needsUpdate = true;
    this.group.add(chevPostInst, chevBackInst, chevRightInst, chevLeftInst);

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
        color: 0xaeb4bc,
        roughness: 0.90,
        metalness: 0.0,
        emissive: 0x242930,
        emissiveIntensity: 0.18,
      })
    );
    const tunnelSealMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x161a22,
        roughness: 0.96,
        metalness: 0.02,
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
    const tunnelCycleMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xdc2626,
        roughness: 0.72,
        metalness: 0.04,
        emissive: 0x5c1111,
        emissiveIntensity: 0.3,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
    );
    const tunnelSepMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.74,
        metalness: 0.06,
        emissive: 0x334155,
        emissiveIntensity: 0.16,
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
        color: 0x1e293b,
        roughness: 0.8,
        metalness: 0.18,
      })
    );
    const tunnelRockMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.90,
        metalness: 0.0,
        flatShading: true,
      })
    );
    const portalOutcropMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x8a9096,
        roughness: 0.90,
        metalness: 0.0,
        flatShading: true,
      })
    );
    const portalTuftMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.90,
        metalness: 0.0,
        flatShading: true,
      })
    );
    const portalOutcropGeom = this.trackGeo(new THREE.IcosahedronGeometry(1.0, 0));
    const portalTuftGeom = this.trackGeo(new THREE.IcosahedronGeometry(1.0, 0));
    const portalOutcrops: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rx: number; ry: number; rz: number }> = [];
    const portalTufts: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; hex: number }> = [];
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

      // 10b. Exterior Low-Poly Rocky Mountain Shell following the exact curved spline (startRing..endRing)
      //      Tunnel da Joatinga (tIdx === 1) uses cos^2 headland profile out to |lat| = wallHalfW + 46 m buried at y = -10.4 m;
      //      ALL vertices for y in [0..9.6 m] stay strictly outside |lat| >= wallHalfW + 3.4 m!
      const rockStartRing = startRing;
      const rockEndRing = endRing;
      const rockRings = rockEndRing - rockStartRing + 1;
      const rockPts = 9;
      const rockVerts = rockRings * rockPts;
      const rkPos = new Float32Array(rockVerts * 3);
      const rkCol = new Float32Array(rockVerts * 3);

      const isJoatinga = tIdx === 1;
      for (let li = 0; li < rockRings; li++) {
        const f = frames[rockStartRing + li];
        const hw = f.wallHalfW + 1.8;
        const env =
          0.82 + 0.18 * smoothstep(0, 6, li) * smoothstep(0, 6, rockRings - 1 - li);
        const ridgeH = ((isJoatinga ? 23.6 : 16.2) + hash01(f.s * 0.37 + tIdx * 91) * 5.2) * env;
        const leftShoulderH = (isJoatinga ? 18.6 : 12.6) + hash01(f.s * 0.71) * 3.4;
        const rightShoulderH = (isJoatinga ? 17.4 : 12.2) + hash01(f.s * 0.93) * 3.2;

        // Smooth cos^2 falloff for Joatinga lateral headland out to wallHalfW + 46 m down to y = -10.4 m
        const jOuterSpan = 46.0;
        const jMidFrac = 0.48;
        const jMidCos = Math.cos(jMidFrac * Math.PI * 0.5);
        const jMidFalloff = jMidCos * jMidCos;
        const rkLats = isJoatinga
          ? [
              -(f.wallHalfW + jOuterSpan),
              -(f.wallHalfW + 6.8 + (jOuterSpan - 6.8) * jMidFrac),
              -(f.wallHalfW + 8.6),
              -(hw * 0.78),
              0,
              hw * 0.78,
              f.wallHalfW + 7.2,
              f.wallHalfW + 7.2 + (jOuterSpan - 7.2) * jMidFrac,
              f.wallHalfW + jOuterSpan,
            ]
          : [
              -(hw + 26.0),
              -(hw + 16.5),
              -(hw + 5.2),
              -(hw * 0.78),
              0,
              hw * 0.78,
              hw + 5.2,
              hw + 16.5,
              hw + 26.0,
            ];
        const rkAbsYs = isJoatinga
          ? [
              -10.4,
              -10.4 + (f.posY + leftShoulderH + 10.4) * jMidFalloff,
              f.posY + leftShoulderH,
              f.posY + ridgeH - 1.1,
              f.posY + ridgeH,
              f.posY + ridgeH - 1.2,
              f.posY + rightShoulderH,
              -10.4 + (f.posY + rightShoulderH + 10.4) * jMidFalloff,
              -10.4,
            ]
          : [
              -10.4,
              Math.max(-3.0, f.posY + 6.8 * env),
              f.posY + leftShoulderH,
              f.posY + ridgeH - 1.1,
              f.posY + ridgeH,
              f.posY + ridgeH - 1.2,
              f.posY + rightShoulderH,
              Math.max(-3.5, f.posY * 0.45 + 2.2),
              -10.4,
            ];

        const rBase = li * rockPts;
        for (let k = 0; k < rockPts; k++) {
          const jitterLat = k === 0 || k === rockPts - 1 ? 0 : (hash01(f.s * 1.13 + k * 7) - 0.5) * 1.1;
          const lat = rkLats[k] + jitterLat;
          const wx = f.posX + f.rightX * lat;
          const wy = rkAbsYs[k];
          const wz = f.posZ + f.rightZ * lat;
          const p = (rBase + k) * 3;
          rkPos[p] = wx;
          rkPos[p + 1] = wy;
          rkPos[p + 2] = wz;

          // Dark granite (#4e5358 / #3f4348) on steep sides, dark Atlantic forest green (#274226 / #34542f) on upper crown
          const greenMix = k >= 3 && k <= 5 ? 0.52 + hash01(f.s * 0.53 + k) * 0.30 : k === 2 || k === 6 ? 0.28 : 0.08;
          const rockShade = 0.24 + hash01(f.s * 0.29 + k * 13) * 0.09;
          rkCol[p] = rockShade * (1 - greenMix) + 0.14 * greenMix;
          rkCol[p + 1] = (rockShade + 0.01) * (1 - greenMix) + 0.27 * greenMix;
          rkCol[p + 2] = (rockShade + 0.02) * (1 - greenMix) + 0.14 * greenMix;
        }
      }

      const rkSegs = rockRings - 1;
      const rkQuads = rockPts - 1;
      const rkIdx = new Uint32Array(rkSegs * rkQuads * 6);
      let rkPtr = 0;
      for (let i = 0; i < rkSegs; i++) {
        const r0 = i * rockPts;
        const r1 = r0 + rockPts;
        for (let k = 0; k < rkQuads; k++) {
          const a0 = r0 + k;
          const b0 = a0 + 1;
          const a1 = r1 + k;
          const b1 = a1 + 1;
          rkIdx[rkPtr++] = a0;
          rkIdx[rkPtr++] = b0;
          rkIdx[rkPtr++] = a1;
          rkIdx[rkPtr++] = b0;
          rkIdx[rkPtr++] = b1;
          rkIdx[rkPtr++] = a1;
        }
      }
      const rockGeom = new THREE.BufferGeometry();
      rockGeom.setAttribute('position', new THREE.BufferAttribute(rkPos, 3));
      rockGeom.setAttribute('color', new THREE.BufferAttribute(rkCol, 3));
      rockGeom.setIndex(new THREE.BufferAttribute(rkIdx, 1));
      rockGeom.computeVertexNormals();
      const rockMesh = new THREE.Mesh(this.trackGeo(rockGeom), tunnelRockMat);
      rockMesh.castShadow = false;
      rockMesh.receiveShadow = false;
      this.group.add(rockMesh);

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

        // Exact octagonal vault cutout matching innerMesh profile (zero gap between rectangular frame & chamfered vault!)
        const vaultHole = new THREE.Path();
        const hwCut = openHalfW - 0.04;
        vaultHole.moveTo(-hwCut, -0.4);
        vaultHole.lineTo(-hwCut + 0.12, 5.2);
        vaultHole.lineTo(-hwCut * 0.64, 8.65);
        vaultHole.lineTo(0, 9.55);
        vaultHole.lineTo(hwCut * 0.64, 8.65);
        vaultHole.lineTo(hwCut - 0.12, 5.2);
        vaultHole.lineTo(hwCut, -0.4);
        vaultHole.closePath();
        sealShape.holes.push(vaultHole);

        const sealGeom = this.trackGeo(
          new THREE.ExtrudeGeometry(sealShape, {
            depth: 2.2,
            bevelEnabled: false,
            curveSegments: 1,
          })
        );
        const sealMesh = new THREE.Mesh(sealGeom, tunnelSealMat);
        // Centered cleanly inside the 4.0 m portal depth behind the front mural face
        sealMesh.position.set(0, 0, zDir === -1 ? -1.8 : -0.4);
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

        // 1) Left & Right stepped granite flanks out to |lat| >= halfRoadW + 46 m on ALL 4 portals (base <= -10.5 m world)
        const flankSlices = isJoatinga
          ? [
              { dInto: -1.3, hMul: 0.92, wMul: 0.94, innerPad: 0.0 },
              { dInto: 1.5, hMul: 1.14, wMul: 1.04, innerPad: 0.0 },
              { dInto: 6.4, hMul: 1.24, wMul: 1.08, innerPad: 1.4 },
              { dInto: 11.4, hMul: 1.2, wMul: 1.1, innerPad: 2.2 },
            ]
          : [
              { dInto: -1.1, hMul: 0.88, wMul: 0.88, innerPad: 0.0 },
              { dInto: 1.0, hMul: 1.04, wMul: 1.02, innerPad: 0.0 },
              { dInto: 4.5, hMul: 1.08, wMul: 1.08, innerPad: 0.0 },
            ];
        const buildFlankMesh = (side: -1 | 1): THREE.Mesh => {
          const rings: MassifPt[][] = [];
          const sideInnerX = side < 0 ? innerXL : innerXR;
          const targetOuterReach = Math.max(41.5, fPortal.halfRoadW + 46.0 - sideInnerX);
          const peakH = isJoatinga ? 21.2 : 18.6;
          const cosSqProfile = (u: number, hPeak: number): number => {
            const c = Math.cos(Math.min(1, Math.max(0, u)) * Math.PI * 0.5);
            return groundFloorY + (hPeak - groundFloorY) * (c * c);
          };
          for (let si = 0; si < flankSlices.length; si++) {
            const sl = flankSlices[si];
            const z = sl.dInto * zDir;
            const sBase = seedBase + (side > 0 ? 41 : 17) + si * 19;
            const hJitter = (k: number) => (hash01(sBase + k * 5.3) - 0.5) * 1.1;
            const wJitter = (k: number) => (hash01(sBase + k * 7.1) - 0.5) * 1.2;
            const spanW = targetOuterReach * sl.wMul;
            const hP = peakH * sl.hMul;

            // Stepped granite rocky cliff shoulders (low greenMix on rock faces, rich forest green on upper shelves)
            const ptsRaw: Array<{ dx: number; y: number; gMix: number }> = [
              { dx: sl.innerPad, y: groundFloorY, gMix: 0.04 },
              { dx: spanW, y: groundFloorY, gMix: 0.12 },
              { dx: spanW * 0.76 + wJitter(2), y: cosSqProfile(0.76, hP) + hJitter(2), gMix: 0.34 },
              { dx: spanW * 0.52 + wJitter(3), y: cosSqProfile(0.46, hP) + hJitter(3), gMix: 0.62 },
              { dx: spanW * 0.30 + wJitter(4), y: cosSqProfile(0.24, hP) + hJitter(4), gMix: 0.72 },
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

        // 2) Continuous over-portal granite & Atlantic-forest hill crown resting solidly on the lintel
        const crownSlices = isJoatinga
          ? [
              { dInto: -0.9, hMul: 0.96 },
              { dInto: 1.5, hMul: 1.16 },
              { dInto: 6.0, hMul: 1.28 },
              { dInto: 10.5, hMul: 1.24 },
            ]
          : [
              { dInto: -0.8, hMul: 0.92 },
              { dInto: 1.1, hMul: 1.04 },
              { dInto: 4.2, hMul: 1.08 },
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
        const buttressBaseY = groundFloorY - 2.2;
        for (const side of [-1, 1] as const) {
          const baseX = side < 0 ? innerXL : innerXR;
          const reachX = Math.max(41.5, fPortal.halfRoadW + 46.0 - baseX);
          const flankSurfaceY = (dx: number): number => {
            const u = Math.min(1, Math.max(0, dx / reachX));
            const c = Math.cos(u * Math.PI * 0.5);
            return groundFloorY + (portalPeakH - groundFloorY) * (c * c);
          };
          // 3 deeply embedded stepped granite buttresses per flank side (inner face >= openHalfW + 1.80 m, base <= groundFloorY - 2.2 m)
          const buttressDefs = [
            { dx: 3.6, yTop: 10.8, dz: 1.6, sx: 4.2, sz: 4.6 },
            { dx: 9.4, yTop: 12.4, dz: 2.8, sx: 5.4, sz: 5.6 },
            { dx: 16.2, yTop: 7.6, dz: 3.4, sx: 6.2, sz: 6.0 },
          ];
          for (let bi = 0; bi < buttressDefs.length; bi++) {
            const bd = buttressDefs[bi];
            const sy = (bd.yTop - buttressBaseY) * 0.56;
            const yCenter = (bd.yTop + buttressBaseY) * 0.5;
            const wPos = toPortalWorld(side * (baseX + bd.dx), yCenter, bd.dz * zDir);
            portalOutcrops.push({
              x: wPos.x,
              y: wPos.y,
              z: wPos.z,
              sx: bd.sx,
              sy,
              sz: bd.sz,
              rx: (hash01(seedBase + bi * 3.1 + side) - 0.5) * 0.14,
              ry: hash01(seedBase + bi * 5.7 + side) * Math.PI,
              rz: (hash01(seedBase + bi * 2.3 + side) - 0.5) * 0.14,
            });
          }

          // Flank forest canopy tufts embedded directly onto the analytical cos^2 flank surface (zero floating crowns)
          const flankTuftDefs = [
            { dx: 8.8, dz: 2.2, sc: 4.1 },
            { dx: 16.4, dz: 3.2, sc: 4.6 },
            { dx: 24.8, dz: 3.6, sc: 4.2 },
          ];
          for (let fi = 0; fi < flankTuftDefs.length; fi++) {
            const ft = flankTuftDefs[fi];
            const tuftY = Math.max(groundFloorY + 2.5, flankSurfaceY(ft.dx) - 0.8);
            const wPos = toPortalWorld(side * (baseX + ft.dx), tuftY, ft.dz * zDir);
            portalTufts.push({
              x: wPos.x,
              y: wPos.y,
              z: wPos.z,
              sx: ft.sc * 1.15,
              sy: ft.sc * 0.78,
              sz: ft.sc * 1.05,
              ry: hash01(seedBase + fi * 7.9 + side) * Math.PI * 2,
              hex: (fi + pIdx + (side > 0 ? 1 : 0)) % 2 === 0 ? 0x345a30 : 0x426e3a,
            });
          }
        }
        // Crown forest tufts along the top over-portal ridge (y >= 17.5 m, 100% clear of roadway)
        for (const cx of [-9.5, -3.2, 3.6, 9.8]) {
          const wPos = toPortalWorld(cx, portalClearH + lintelH + 7.2 + hash01(seedBase + cx) * 1.6, 1.8 * zDir);
          portalTufts.push({
            x: wPos.x,
            y: wPos.y,
            z: wPos.z,
            sx: 4.8,
            sy: 3.2,
            sz: 4.2,
            ry: hash01(seedBase + cx * 2.1) * Math.PI * 2,
            hex: cx < 0 ? 0x345a30 : 0x426e3a,
          });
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

      // 10d. Strictly Horizontal Internal Red Cycleway (y = posY + 0.06, normal (0,1,0)) & Prismatic Concrete Curb (0.18m x 0.22m)
      const cycleVerts = ringCount * 2;
      const cycPos = new Float32Array(cycleVerts * 3);
      const cycNorm = new Float32Array(cycleVerts * 3);
      const cycUv = new Float32Array(cycleVerts * 2);

      const sepVerts = ringCount * 4;
      const sepPos = new Float32Array(sepVerts * 3);
      const sepUv = new Float32Array(sepVerts * 2);

      for (let li = 0; li < ringCount; li++) {
        const f = frames[startRing + li];
        const v = (f.s - range.startS) / 6.0;
        const rHorizLen = Math.hypot(f.rightX, f.rightZ) || 1;
        const hrx = f.rightX / rHorizLen;
        const hrz = f.rightZ / rHorizLen;

        // Constant 2.20 m flat +R red cycleway ([halfRoadW + 0.23, halfRoadW + 2.43]) matching Copacabana & Barra seamlessly
        const cLatL = f.halfRoadW + 0.23;
        const cLatR = f.halfRoadW + 2.43;
        const cY = f.posY + 0.06;
        const cycIdx0 = li * 2;
        const cp0 = cycIdx0 * 3;
        cycPos[cp0] = f.posX + hrx * cLatL;
        cycPos[cp0 + 1] = cY;
        cycPos[cp0 + 2] = f.posZ + hrz * cLatL;
        cycNorm[cp0] = 0;
        cycNorm[cp0 + 1] = 1;
        cycNorm[cp0 + 2] = 0;

        const cp1 = (cycIdx0 + 1) * 3;
        cycPos[cp1] = f.posX + hrx * cLatR;
        cycPos[cp1 + 1] = cY;
        cycPos[cp1 + 2] = f.posZ + hrz * cLatR;
        cycNorm[cp1] = 0;
        cycNorm[cp1 + 1] = 1;
        cycNorm[cp1 + 2] = 0;

        cycUv[cycIdx0 * 2] = 0;
        cycUv[cycIdx0 * 2 + 1] = v;
        cycUv[(cycIdx0 + 1) * 2] = 1;
        cycUv[(cycIdx0 + 1) * 2 + 1] = v;

        const sLatL = f.halfRoadW + 0.05;
        const sLatR = f.halfRoadW + 0.23;
        const sepIdx0 = li * 4;
        const sepProfile: readonly [number, number][] = [
          [sLatL, f.posY],
          [sLatL, f.posY + 0.22],
          [sLatR, f.posY + 0.22],
          [sLatR, f.posY],
        ];
        for (let k = 0; k < 4; k++) {
          const sp = (sepIdx0 + k) * 3;
          sepPos[sp] = f.posX + hrx * sepProfile[k][0];
          sepPos[sp + 1] = sepProfile[k][1];
          sepPos[sp + 2] = f.posZ + hrz * sepProfile[k][0];
          sepUv[(sepIdx0 + k) * 2] = k / 3;
          sepUv[(sepIdx0 + k) * 2 + 1] = v;
        }
      }

      const cycIdx = new Uint32Array((ringCount - 1) * 6);
      let cycPtr = 0;
      for (let i = 0; i < ringCount - 1; i++) {
        const r0 = i * 2;
        const r1 = r0 + 2;
        // Upward-facing winding (+Y): (a0, b0, a1), (b0, b1, a1)
        cycIdx[cycPtr++] = r0;
        cycIdx[cycPtr++] = r0 + 1;
        cycIdx[cycPtr++] = r1;
        cycIdx[cycPtr++] = r0 + 1;
        cycIdx[cycPtr++] = r1 + 1;
        cycIdx[cycPtr++] = r1;
      }
      const cycGeom = new THREE.BufferGeometry();
      cycGeom.setAttribute('position', new THREE.BufferAttribute(cycPos, 3));
      cycGeom.setAttribute('normal', new THREE.BufferAttribute(cycNorm, 3));
      cycGeom.setAttribute('uv', new THREE.BufferAttribute(cycUv, 2));
      cycGeom.setIndex(new THREE.BufferAttribute(cycIdx, 1));
      const cycMesh = new THREE.Mesh(this.trackGeo(cycGeom), tunnelCycleMat);
      cycMesh.renderOrder = 3;
      cycMesh.castShadow = false;
      cycMesh.receiveShadow = false;
      this.group.add(cycMesh);

      const sepIdx = new Uint32Array((ringCount - 1) * 18);
      let sepPtr = 0;
      for (let i = 0; i < ringCount - 1; i++) {
        const r0 = i * 4;
        const r1 = r0 + 4;
        for (let k = 0; k < 3; k++) {
          const a0 = r0 + k;
          const b0 = a0 + 1;
          const a1 = r1 + k;
          const b1 = a1 + 1;
          // Outward/upward-facing winding: (a0, b0, a1), (b0, b1, a1)
          sepIdx[sepPtr++] = a0;
          sepIdx[sepPtr++] = b0;
          sepIdx[sepPtr++] = a1;
          sepIdx[sepPtr++] = b0;
          sepIdx[sepPtr++] = b1;
          sepIdx[sepPtr++] = a1;
        }
      }
      const sepGeom = new THREE.BufferGeometry();
      sepGeom.setAttribute('position', new THREE.BufferAttribute(sepPos, 3));
      sepGeom.setAttribute('uv', new THREE.BufferAttribute(sepUv, 2));
      sepGeom.setIndex(new THREE.BufferAttribute(sepIdx, 1));
      sepGeom.computeVertexNormals();
      const sepMesh = new THREE.Mesh(this.trackGeo(sepGeom), tunnelSepMat);
      sepMesh.renderOrder = 3;
      sepMesh.castShadow = false;
      sepMesh.receiveShadow = false;
      this.group.add(sepMesh);

      // Instanced reflective yellow safety markers centered upright on flat separator curb every 14m (single draw call)
      for (let s = range.startS + 10; s <= range.endS - 8; s += 14) {
        const fM = sampleAt(s);
        const rHorizLen = Math.hypot(fM.rightX, fM.rightZ) || 1;
        const hrx = fM.rightX / rHorizLen;
        const hrz = fM.rightZ / rHorizLen;
        const tHorizLen = Math.hypot(fM.tangentX, fM.tangentZ) || 1;
        const htx = fM.tangentX / tHorizLen;
        const htz = fM.tangentZ / tHorizLen;
        basisX.set(hrx, 0, hrz);
        basisY.set(0, 1, 0);
        basisZ.set(-htx, 0, -htz);
        orientMatrix.makeBasis(basisX, basisY, basisZ);
        const q = new THREE.Quaternion().setFromRotationMatrix(orientMatrix);
        const mLat = fM.halfRoadW + 0.15;
        tunnelCurbMarkers.push({
          x: fM.posX + hrx * mLat,
          y: fM.posY + 0.24,
          z: fM.posZ + hrz * mLat,
          q,
        });
      }

      // 10e. Continuous Seamless Extruded Structural Arches seated strictly flush with inner vault (archHw - 0.16 >= 10.09 m,
      //      leaving >= 0.86 m clear outside the +R red cycleway [7.03..9.23 m] — eliminates ALL black vertical columns in Tunnel 1!)
      const archHw = frames[startRing + Math.floor(ringCount * 0.5)].wallHalfW + 0.85;
      const archShape = new THREE.Shape();
      // Outer contour seated slightly into innerMesh (+0.16 m) for zero light-leak gap
      archShape.moveTo(-(archHw + 0.16), -0.45);
      archShape.lineTo(-(archHw + 0.04), 5.26);
      archShape.lineTo(-(archHw * 0.64 + 0.10), 8.78);
      archShape.lineTo(0, 9.70);
      archShape.lineTo(archHw * 0.64 + 0.10, 8.78);
      archShape.lineTo(archHw + 0.04, 5.26);
      archShape.lineTo(archHw + 0.16, -0.45);
      // Slim inner soffit strictly hugging the outer vault wall (ZERO intrusion into roadway or +R cycleway!)
      archShape.lineTo(archHw - 0.16, -0.45);
      archShape.lineTo(archHw - 0.22, 5.14);
      archShape.lineTo(archHw * 0.64 - 0.16, 8.44);
      archShape.lineTo(0, 9.28);
      archShape.lineTo(-(archHw * 0.64 - 0.16), 8.44);
      archShape.lineTo(-(archHw - 0.22), 5.14);
      archShape.lineTo(-(archHw - 0.16), -0.45);
      archShape.closePath();

      const archGeom = this.trackGeo(
        new THREE.ExtrudeGeometry(archShape, {
          depth: 0.64,
          bevelEnabled: false,
          curveSegments: 1,
        })
      );
      archGeom.translate(0, 0, -0.32);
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

    // 11a. Under-deck box girder & edge apron (4 pts/ring across bottom & sides)
    const brPts = 6;
    const brPos = new Float32Array(brRings * brPts * 3);
    for (let li = 0; li < brRings; li++) {
      const f = frames[brStartRing + li];
      const hw = f.wallHalfW + 0.45;
      const gHalf = Math.max(4.5, f.halfRoadW - 1.2);
      const lats = [-hw, -hw + 0.25, -gHalf, gHalf, hw - 0.25, hw];
      const ys = [-0.04, -0.45, -1.25, -1.25, -0.45, -0.04];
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
    this.group.add(new THREE.Mesh(this.trackGeo(bridgeGirderGeom), bridgeDeckMat));

    // 11b. Open Bridge Guardrails (slim concrete curb sill + 2 metallic rails + vertical posts)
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

    // Bridge concrete curb sills + vertical steel posts
    this.group.add(
      buildChamferedBarrierRange(
        brStartRing,
        brEndRing,
        -1,
        bridgeDeckMat,
        (_f, li, cnt) => -0.1 + 0.34 * Math.min(1, li / 6) * Math.min(1, (cnt - 1 - li) / 6),
        false
      ),
      buildChamferedBarrierRange(
        brStartRing,
        brEndRing,
        1,
        bridgeDeckMat,
        (_f, li, cnt) => -0.1 + 0.34 * Math.min(1, li / 6) * Math.min(1, (cnt - 1 - li) / 6),
        false
      )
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
      }
      portalOutcropInst.instanceMatrix.needsUpdate = true;
      portalOutcropInst.castShadow = false;
      portalOutcropInst.receiveShadow = false;
      this.group.add(portalOutcropInst);
    }
    if (portalTufts.length > 0) {
      const portalTuftInst = new THREE.InstancedMesh(portalTuftGeom, portalTuftMat, portalTufts.length);
      for (let i = 0; i < portalTufts.length; i++) {
        const pt = portalTufts[i];
        this.dummy.position.set(pt.x, pt.y, pt.z);
        this.dummy.rotation.set(0, pt.ry, 0);
        this.dummy.scale.set(pt.sx, pt.sy, pt.sz);
        this.dummy.updateMatrix();
        portalTuftInst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(pt.hex);
        portalTuftInst.setColorAt(i, this.tempColor);
      }
      portalTuftInst.instanceMatrix.needsUpdate = true;
      if (portalTuftInst.instanceColor) portalTuftInst.instanceColor.needsUpdate = true;
      portalTuftInst.castShadow = false;
      portalTuftInst.receiveShadow = false;
      this.group.add(portalTuftInst);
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

    // Organic faceted rocky island hull buried down to local y = -13.0 m (worldY = -14.35 m = waterY - 13.0 m)
    const islRockHullGeom = this.trackGeo(
      buildFacetedPeakLathe(
        [
          [29.0, -13.0],
          [25.5, -5.0],
          [20.8, -0.4],
          [17.8, 1.05],
          [14.2, 2.05],
          [0.01, 2.15],
        ],
        14,
        0.16,
        -0.11,
        0.0,
        0.0,
        -13.0,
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

    // Small sandy cove strip (#cbb794) hugging the calm eastern pier cove (+X/+Z shore)
    const islSandCoveGeom = this.trackGeo(new THREE.CylinderGeometry(7.2, 10.6, 1.55, 9));
    islSandCoveGeom.scale(1.12, 1.0, 1.38);
    const islSandCove = new THREE.Mesh(islSandCoveGeom, islSandMat);
    islSandCove.position.set(10.8, 0.25, 3.2);
    islSandCove.rotation.y = 0.35;

    // 3 Anchored faceted coastal granite outcrops along the outer west/north/south rocky shores
    const islOutcropGeom = this.trackGeo(new THREE.IcosahedronGeometry(1.0, 0));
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
        x: islandCenterX + ip.x,
        y: OCEAN_Y + ip.y,
        z: islandCenterZ + ip.z,
        rotY: hash01(i * 17.3) * Math.PI * 2,
        scale: ip.s * 1.32,
        leanX: ip.lx,
        leanZ: ip.lz,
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

    for (const sHead of [5054, 5070, 5086, 5102, 5118, 5482, 5498, 5515, 5532, 5550, 5568, 5586, 5604, 5620]) {
      const fh = sampleAt(sHead);
      for (const side of [-1, 1] as const) {
        const latRock = side * (fh.wallHalfW + 3.2 + hash01(sHead + side * 13) * 3.6);
        waterRockPlacements.push({
          x: fh.posX + fh.rightX * latRock,
          y: Math.min(fh.posY - 0.55, OCEAN_Y + 0.45),
          z: fh.posZ + fh.rightZ * latRock,
          rx: hash01(sHead * 1.3 + side) * 0.4,
          ry: hash01(sHead * 2.7 + side) * Math.PI * 2,
          rz: hash01(sHead * 4.1 + side) * 0.4,
          sx: 2.4 + hash01(sHead * 0.9 + side) * 2.2,
          sy: 1.2 + hash01(sHead * 1.7 + side) * 1.0,
          sz: 2.2 + hash01(sHead * 2.1 + side) * 2.0,
          hex: waterRockPalette[Math.floor(hash01(sHead + side) * 3) % 3],
        });

        // Keep bridge entrance & span (5000..5580 m) 100% clear of palms (< 8 m from roadway/railing)
        if (sHead > 5580) {
          const latPalm = side * (fh.wallHalfW + 8.6 + hash01(sHead * 0.6 + side) * 2.4);
          palmPlacements.push({
            x: fh.posX + fh.rightX * latPalm,
            y: fh.posY - 0.16,
            z: fh.posZ + fh.rightZ * latPalm,
            rotY: hash01(sHead * 3.7 + side) * Math.PI * 2,
            scale: 1.24 + hash01(sHead * 1.2 + side) * 0.34,
            leanX: (hash01(sHead * 2.3 + side) - 0.5) * 0.14,
            leanZ: -side * 0.12,
          });
        }
      }
    }

    const waterRockGeom = this.trackGeo(new THREE.DodecahedronGeometry(1.15, 0));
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
    waterRockInst.castShadow = false;
    waterRockInst.receiveShadow = false;
    this.group.add(waterRockInst);

    // Build Coconut Palm InstancedMeshes now (enforcing >= 4.5 m from amendoeiras AND >= wallHalfW + 8.0 m across bridge 5000..5580 m)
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
    const palmTrunkInst = new THREE.InstancedMesh(
      palmTrunkGeom,
      palmTrunkMat,
      Math.max(1, filteredPalms.length)
    );
    const palmFrondsInst = new THREE.InstancedMesh(
      palmFrondsGeom,
      palmFrondsMat,
      Math.max(1, filteredPalms.length)
    );
    for (let i = 0; i < filteredPalms.length; i++) {
      const p = filteredPalms[i];
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(p.leanX ?? 0, p.rotY, p.leanZ ?? 0);
      this.dummy.scale.set(p.scale, p.scale, p.scale);
      this.dummy.updateMatrix();
      palmTrunkInst.setMatrixAt(i, this.dummy.matrix);
      palmFrondsInst.setMatrixAt(i, this.dummy.matrix);
    }
    palmTrunkInst.visible = filteredPalms.length > 0;
    palmFrondsInst.visible = filteredPalms.length > 0;
    palmTrunkInst.instanceMatrix.needsUpdate = true;
    palmFrondsInst.instanceMatrix.needsUpdate = true;
    palmTrunkInst.castShadow = false;
    palmTrunkInst.receiveShadow = false;
    palmFrondsInst.castShadow = false;
    palmFrondsInst.receiveShadow = false;
    this.group.add(palmTrunkInst, palmFrondsInst);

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
    atmosphere: RioAtmosphereSample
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

    // 1. Subtle animated ocean wave shimmer & atmospheric sea tint (ZERO vertex/instance rewrites)
    this.oceanTex.offset.set((elapsedSec * 0.012) % 1, (elapsedSec * 0.008) % 1);

    const seaR = clamp01(0.04 + atmosphere.skyHorR * 0.16 + atmosphere.sunR * 0.06);
    const seaG = clamp01(0.36 + atmosphere.skyMidG * 0.24 + atmosphere.hemiSkyG * 0.08);
    const seaB = clamp01(0.56 + atmosphere.skyTopB * 0.28 + atmosphere.skyHorB * 0.1);
    this.oceanMat.color.setRGB(seaR, seaG, seaB, THREE.SRGBColorSpace);

    this.oceanMat.emissive.setRGB(
      clamp01(atmosphere.skyHorR * 0.28),
      clamp01(atmosphere.skyMidG * 0.28 + 0.12),
      clamp01(atmosphere.skyTopB * 0.34 + 0.16),
      THREE.SRGBColorSpace
    );
    this.oceanMat.emissiveIntensity =
      0.14 + atmosphere.headlightOpacity * 0.08 + 0.03 * Math.sin(elapsedSec * 1.6);

    // 2. Lamp post, tunnel luminaire, kiosk warm counter & building window glow
    const nightGlowFactor = clamp01((atmosphere.headlightOpacity - 0.1) / 0.46);
    this.lampGlowMat.emissiveIntensity = 0.45 + nightGlowFactor * 1.75;
    this.tunnelLampMat.emissiveIntensity = 1.65 + 0.18 * Math.sin(elapsedSec * 2.4);
    this.tunnel2LampMat.emissiveIntensity = 1.05 + 0.10 * Math.sin(elapsedSec * 2.4);
    this.kioskWarmMat.emissiveIntensity = 0.35 + nightGlowFactor * 1.35;
    this.zonaSulBldgMat.emissiveIntensity = nightGlowFactor * 0.78;
    this.barraBldgMat.emissiveIntensity = 0.18 + nightGlowFactor * 0.72;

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
