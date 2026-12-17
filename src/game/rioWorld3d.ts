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
const OCEAN_SIZE_M = 7500;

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

function createCopacabanaWaveTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(0, 0, size, size);

    // Classic Copacabana black & white Portuguese mosaic waves
    ctx.fillStyle = '#0f172a';
    const bands = 4;
    const bandH = size / bands;
    for (let b = 0; b < bands; b++) {
      const yCenter = b * bandH + bandH * 0.5;
      ctx.beginPath();
      for (let x = 0; x <= size; x += 4) {
        const y =
          yCenter + Math.sin((x / size) * Math.PI * 2) * (bandH * 0.24) - bandH * 0.21;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let x = size; x >= 0; x -= 4) {
        const y =
          yCenter + Math.sin((x / size) * Math.PI * 2) * (bandH * 0.24) + bandH * 0.21;
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = 'rgba(15, 23, 42, 0.09)';
    for (let i = 0; i < 480; i++) {
      const gx = Math.floor(hash01(i * 3.1) * size);
      const gy = Math.floor(hash01(i * 7.7) * size);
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

    // Fine asphalt/paver speckle
    for (let i = 0; i < 320; i++) {
      const gx = Math.floor(hash01(i * 5.3) * size);
      const gy = Math.floor(hash01(i * 2.9) * size);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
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
  tex.repeat.set(96, 96);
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
          const lit = hash01(r * 29 + c * 13 + 7) > 0.66;
          if (lit) {
            diffCtx.fillStyle = '#fde68a';
            emCtx.fillStyle = '#fcd34d';
            emCtx.fillRect(wx, wy, ww, wh);
          } else {
            diffCtx.fillStyle = '#1e293b';
          }
          diffCtx.fillRect(wx, wy, ww, wh);
          if (!lit) {
            diffCtx.fillStyle = 'rgba(148, 163, 184, 0.24)';
            diffCtx.fillRect(wx + 2, wy + 2, Math.max(2, ww * 0.26), wh - 4);
          }
        }
      }

      // Ground-floor commercial storefront & warm cafe band
      diffCtx.fillStyle = '#334155';
      diffCtx.fillRect(0, h - 38, w, 38);
      diffCtx.fillStyle = '#e2e8f0';
      diffCtx.fillRect(0, h - 41, w, 5);
      for (let s = 0; s < 4; s++) {
        const sx = 14 + s * 58;
        diffCtx.fillStyle = '#fef3c7';
        diffCtx.fillRect(sx, h - 29, 44, 21);
        emCtx.fillStyle = '#fbbf24';
        emCtx.fillRect(sx + 2, h - 27, 40, 17);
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
    // Discrete Portuguese-stone mosaic median with clean light granite curb borders
    ctx.fillStyle = '#64748b';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(14, 0, w - 28, h);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0, 0, 14, h);
    ctx.fillRect(w - 14, 0, 14, h);
    // Subtle diamond mosaic center accent
    ctx.fillStyle = '#1e293b';
    for (let y = 16; y < h; y += 64) {
      ctx.fillRect(w * 0.5 - 14, y, 28, 28);
    }
    for (let i = 0; i < 420; i++) {
      const gx = Math.floor(hash01(i * 3.9) * w);
      const gy = Math.floor(hash01(i * 7.1) * h);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.12)';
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
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Architectural cast-concrete tunnel lining with subtle joint bands & warm soot gradient near road
    ctx.fillStyle = '#333944';
    ctx.fillRect(0, 0, w, h);

    // Subtle vertical panel seam bands
    ctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
    ctx.fillRect(0, 0, w, 4);
    ctx.fillRect(0, h * 0.5, w, 3);
    ctx.fillStyle = 'rgba(203, 213, 225, 0.08)';
    ctx.fillRect(0, 4, w, 2);

    // Concrete grain & form-tie marks
    for (let i = 0; i < 1400; i++) {
      const gx = Math.floor(hash01(i * 4.9) * w);
      const gy = Math.floor(hash01(i * 8.3) * h);
      ctx.fillStyle =
        i % 3 === 0 ? 'rgba(15, 23, 42, 0.22)' : 'rgba(148, 163, 184, 0.09)';
      ctx.fillRect(gx, gy, 3, 2);
    }

    // Subtle ceramic tile dado strip near lower tunnel walls
    ctx.fillStyle = 'rgba(226, 232, 240, 0.14)';
    ctx.fillRect(14, 0, 26, h);
    ctx.fillRect(w - 40, 0, 26, h);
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
  private readonly kioskWarmMat: THREE.MeshStandardMaterial;
  private readonly zonaSulBldgMat: THREE.MeshStandardMaterial;
  private readonly barraBldgMat: THREE.MeshStandardMaterial;
  private readonly floatingProps: FloatingPropEntry[] = [];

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
    const copaMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: copaTex,
        color: 0xf8fafc,
        roughness: 0.78,
        metalness: 0.04,
      })
    );
    const bikeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: bikeTex,
        color: 0xffffff,
        roughness: 0.7,
        metalness: 0.06,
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
      })
    );
    const leftSkirtMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: slopeRockTex,
        vertexColors: true,
        roughness: 0.91,
        metalness: 0.03,
      })
    );

    // ------------------------------------------------------------------------
    // 2. CLOSED 7,500m ASPHALT & LEFT/RIGHT ZEBRA CURBS
    // ------------------------------------------------------------------------
    const asphaltStrip = buildStripFromSamples(
      WORLD_RING_COUNT,
      true,
      false,
      (i, pos, norm, uv, _col, p0, u0) => {
        const f = frames[i];
        const s = i === WORLD_SEGMENTS ? RIO_SPLINE_LENGTH_METERS : f.s;
        const v = s / ASPHALT_UV_REPEAT_M;
        writeVertex(pos, norm, i * 2, f, -f.halfRoadW, 0, f.upX, f.upY, f.upZ);
        writeVertex(pos, norm, i * 2 + 1, f, f.halfRoadW, 0, f.upX, f.upY, f.upZ);
        uv[u0] = 0;
        uv[u0 + 1] = v;
        uv[u0 + 2] = 1;
        uv[u0 + 3] = v;
        void p0;
      }
    );
    const asphaltMesh = new THREE.Mesh(this.trackGeo(asphaltStrip.geometry), options.asphaltMaterial);
    asphaltMesh.receiveShadow = true;
    asphaltMesh.renderOrder = 0;
    this.group.add(asphaltMesh);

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
      const mesh = new THREE.Mesh(this.trackGeo(geom), curbMat);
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

    const s1EndIdx = Math.round(RIO_SECTOR_1_END / WORLD_STEP_M); // 867 (~2600m)
    const s2EndIdx = Math.round(RIO_SECTOR_2_END / WORLD_STEP_M); // 1750 (~5250m)
    const overlapRings = 44; // 132m clean crossfade

    // Sector 1 (Zona Sul: wraps 7360..7500..2600 -> indices -46..867+44)
    const s1StartIdx = -46;
    const s1StopIdx = s1EndIdx + overlapRings;
    // Left = Copacabana wave promenade | Right = bright beach sand
    this.group.add(
      buildShoulderRange(s1StartIdx, s1StopIdx, -1, copaMat, 1.35, 36, 40, 0.026, -0.09),
      buildShoulderRange(s1StartIdx, s1StopIdx, 1, sandMat, 1.2, 36, 40, 0.024, -0.09)
    );

    // Sector 2 (Tijuca: 2600..5250 -> indices 867-44..1750+44)
    const s2StartIdx = s1EndIdx - overlapRings;
    const s2StopIdx = s2EndIdx + overlapRings;
    // Both sides = dark earth/gravel shoulder
    this.group.add(
      buildShoulderRange(s2StartIdx, s2StopIdx, -1, dirtMat, 1.0, 40, 40, 0.022, -0.09),
      buildShoulderRange(s2StartIdx, s2StopIdx, 1, dirtMat, 1.0, 40, 40, 0.022, -0.09)
    );

    // Sector 3 (Barra da Tijuca: 5250..7500..+140 -> indices 1750-44..2500+46)
    const s3StartIdx = s2EndIdx - overlapRings;
    const s3StopIdx = WORLD_SEGMENTS + 46;
    // Left = red Barra bike lane + sidewalk | Right = coastal grass/sand
    this.group.add(
      buildShoulderRange(s3StartIdx, s3StopIdx, -1, bikeMat, 1.0, 40, 36, 0.025, -0.09),
      buildShoulderRange(s3StartIdx, s3StopIdx, 1, grassMat, 1.0, 40, 36, 0.024, -0.09)
    );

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

    // Continuous discreet coastal barrier (~0.55m) around the entire 7,500m loop
    // (dips seamlessly under Tijuca stone wall AND under Lagoon Bridge [5100..5500])
    const coastalHeight = (f: RioSplineFrame): number => {
      const s = f.s;
      const inTijuca =
        smoothstep(RIO_SECTOR_1_END - 80, RIO_SECTOR_1_END + 60, s) *
        (1 - smoothstep(RIO_SECTOR_2_END - 60, RIO_SECTOR_2_END + 80, s));
      const onBridge = getBridgeMask(s);
      const active = Math.max(0, 1 - inTijuca) * (1 - onBridge);
      return 0.55 * active - 0.32 * (1 - active);
    };
    this.group.add(
      buildChamferedBarrierRange(0, WORLD_SEGMENTS, -1, coastalCurbWallMat, coastalHeight, true),
      buildChamferedBarrierRange(0, WORLD_SEGMENTS, 1, coastalCurbWallMat, coastalHeight, true)
    );

    // Tijuca stone parapet wall (~0.95m) on Sector 2, lowered/opened on RIGHT at Mirante (3820..4220m)
    // and dipped beneath Lagoon Bridge open guardrails (5100..5500m)
    const tijucaWallStart = s1EndIdx - 28;
    const tijucaWallEnd = s2EndIdx + 28;
    const tijucaLeftHeight = (f: RioSplineFrame, localIdx: number, count: number): number => {
      const fade =
        Math.min(1, localIdx / 20) * Math.min(1, (count - 1 - localIdx) / 20);
      const onBridge = getBridgeMask(f.s);
      return -0.25 + 1.2 * fade * (1 - onBridge); // peaks at +0.95m
    };
    const tijucaRightHeight = (f: RioSplineFrame, localIdx: number, count: number): number => {
      const fade =
        Math.min(1, localIdx / 20) * Math.min(1, (count - 1 - localIdx) / 20);
      const mirIn = smoothstep(RIO_MIRANTE_START - 55, RIO_MIRANTE_START + 45, f.s);
      const mirOut = 1 - smoothstep(RIO_MIRANTE_END - 45, RIO_MIRANTE_END + 55, f.s);
      const mir = clamp01(mirIn * mirOut);
      const onBridge = getBridgeMask(f.s);
      // Lower cleanly to 0.24m panoramic scenic sill during Mirante (down from 0.95m)
      const fullH = 0.95 - mir * 0.71;
      return -0.25 + (fullH + 0.25) * fade * (1 - onBridge);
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
          const inS3 = smoothstep(RIO_SECTOR_2_END - 140, RIO_SECTOR_2_END + 140, s);
          const inS1 = Math.max(0, 1 - inS2 - inS3);
          const bridgeMask = getBridgeMask(s);

          const cOffset = i * 6;
          if (side > 0) {
            // Right skirt (+wallHalfW -> +wallHalfW + 38m..48m): drops below ocean along Lagoon Bridge
            const innerLat =
              (f.wallHalfW + 0.35) * (1 - bridgeMask) + (f.halfRoadW - 0.15) * bridgeMask;
            const outerLat =
              (f.wallHalfW + 38.0 + inS2 * 10.0) * (1 - bridgeMask) +
              (f.halfRoadW + 4.0) * bridgeMask;
            const innerY = (f.posY - 0.16) * (1 - bridgeMask) + -3.3 * bridgeMask;
            const outerDropWorldY = (-2.4 - inS2 * 0.4) * (1 - bridgeMask) + -3.6 * bridgeMask;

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
              // Inner edge: golden sand in S1, dark green/slate in S2, grass/sand in S3
              colors[cOffset] = inS1 * 0.94 + inS2 * 0.16 + inS3 * 0.32;
              colors[cOffset + 1] = inS1 * 0.85 + inS2 * 0.34 + inS3 * 0.56;
              colors[cOffset + 2] = inS1 * 0.58 + inS2 * 0.22 + inS3 * 0.28;
              // Outer edge: wet shoreline sand in S1/S3, granite/forest shadow in S2
              colors[cOffset + 3] = inS1 * 0.84 + inS2 * 0.14 + inS3 * 0.82;
              colors[cOffset + 4] = inS1 * 0.75 + inS2 * 0.25 + inS3 * 0.72;
              colors[cOffset + 5] = inS1 * 0.5 + inS2 * 0.19 + inS3 * 0.48;
            }
          } else {
            // Left skirt (-wallHalfW - 48m -> -wallHalfW - 0.35m): drops below ocean along Lagoon Bridge
            const outerLat = -(
              (f.wallHalfW + 48.0) * (1 - bridgeMask) +
              (f.halfRoadW + 6.0) * bridgeMask
            );
            const innerLat = -(
              (f.wallHalfW + 0.35) * (1 - bridgeMask) +
              (f.halfRoadW - 0.15) * bridgeMask
            );
            const outerY =
              (f.posY - 0.25 * (1 - inS2) + 14.5 * inS2) * (1 - bridgeMask) +
              -3.6 * bridgeMask;
            const innerY = (f.posY - 0.16) * (1 - bridgeMask) + -3.3 * bridgeMask;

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
              colors[cOffset] = inS1 * 0.72 + inS2 * 0.24 + inS3 * 0.68;
              colors[cOffset + 1] = inS1 * 0.73 + inS2 * 0.41 + inS3 * 0.69;
              colors[cOffset + 2] = inS1 * 0.71 + inS2 * 0.25 + inS3 * 0.62;
              // Inner edge near shoulder: exposed granite + mossy base in S2
              colors[cOffset + 3] = inS1 * 0.78 + inS2 * 0.38 + inS3 * 0.76;
              colors[cOffset + 4] = inS1 * 0.79 + inS2 * 0.44 + inS3 * 0.76;
              colors[cOffset + 5] = inS1 * 0.76 + inS2 * 0.35 + inS3 * 0.68;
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
    //    (Audited against spline tangents, FogExp2 & track clearance >= 240 m)
    // ------------------------------------------------------------------------
    const massifMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x164e31,
        roughness: 0.94,
        metalness: 0.02,
        flatShading: true,
      })
    );
    const graniteMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x4b5563,
        roughness: 0.88,
        metalness: 0.05,
        emissive: 0x111827,
        emissiveIntensity: 0.12,
        flatShading: true,
      })
    );

    // Tijuca mountain massif core sitting inside the climb loop (never intersecting track)
    const massifGeom = this.trackGeo(new THREE.ConeGeometry(245, 118, 9));
    massifGeom.scale(1.12, 1.0, 1.25);
    const massifMesh = new THREE.Mesh(massifGeom, massifMat);
    massifMesh.position.set(-1340, 42, -1240);
    this.group.add(massifMesh);

    // Cristo Redentor atop Corcovado (-1410, 68, -1280): visible front-left throughout Tijuca climb (s ~ 2950..3650m)
    const corcovadoBaseGeom = this.trackGeo(new THREE.ConeGeometry(132, 78, 9));
    const corcovadoBase = new THREE.Mesh(corcovadoBaseGeom, massifMat);
    corcovadoBase.position.set(-1410, 34, -1280);
    const corcovadoPeakGeom = this.trackGeo(new THREE.ConeGeometry(96, 142, 8));
    const corcovadoPeak = new THREE.Mesh(corcovadoPeakGeom, graniteMat);
    corcovadoPeak.position.set(-1410, 68, -1280);
    this.group.add(corcovadoBase, corcovadoPeak);

    const cristoMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf1f5f9,
        roughness: 0.62,
        metalness: 0.05,
        emissive: 0x64748b,
        emissiveIntensity: 0.42,
      })
    );
    const cristoGroup = new THREE.Group();
    cristoGroup.position.set(-1410, 137, -1280);
    cristoGroup.rotation.y = -0.35;
    const pedGeom = this.trackGeo(new THREE.BoxGeometry(8.5, 12, 8.5));
    const bodyGeom = this.trackGeo(new THREE.CylinderGeometry(2.8, 4.0, 28, 6));
    const armsGeom = this.trackGeo(new THREE.BoxGeometry(34, 3.4, 3.6));
    const headGeom = this.trackGeo(new THREE.SphereGeometry(3.4, 7, 6));
    const ped = new THREE.Mesh(pedGeom, cristoMat);
    ped.position.y = 6;
    const body = new THREE.Mesh(bodyGeom, cristoMat);
    body.position.y = 25;
    const arms = new THREE.Mesh(armsGeom, cristoMat);
    arms.position.y = 33.5;
    const head = new THREE.Mesh(headGeom, cristoMat);
    head.position.y = 40.5;
    cristoGroup.add(ped, body, arms, head);
    this.group.add(cristoGroup);

    // Pão de Açúcar + Morro da Urca (+340, -4, -1120): dark warm coastal granite with green base over Zona Sul bay (s ~ 400..2100m)
    const paoGraniteMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x57534e,
        roughness: 0.88,
        metalness: 0.04,
        emissive: 0x1c1917,
        emissiveIntensity: 0.16,
        flatShading: true,
      })
    );
    const paoGroup = new THREE.Group();
    paoGroup.position.set(340, -4, -1120);
    paoGroup.rotation.y = -0.55;
    const sugarloafGeom = this.trackGeo(new THREE.SphereGeometry(64, 12, 9));
    sugarloafGeom.scale(0.82, 2.35, 0.78);
    const sugarloaf = new THREE.Mesh(sugarloafGeom, paoGraniteMat);
    sugarloaf.position.set(0, 74, 0);
    const paoCollarGeom = this.trackGeo(new THREE.ConeGeometry(88, 52, 9));
    const paoCollar = new THREE.Mesh(paoCollarGeom, massifMat);
    paoCollar.position.set(0, 22, 0);
    const urcaGeom = this.trackGeo(new THREE.ConeGeometry(66, 98, 8));
    urcaGeom.scale(1.22, 0.96, 0.82);
    const urca = new THREE.Mesh(urcaGeom, massifMat);
    urca.position.set(-76, 42, 32);
    const urcaCapGeom = this.trackGeo(new THREE.SphereGeometry(34, 8, 7));
    urcaCapGeom.scale(1.15, 0.85, 0.9);
    const urcaCap = new THREE.Mesh(urcaCapGeom, paoGraniteMat);
    urcaCap.position.set(-76, 66, 32);
    paoGroup.add(sugarloaf, paoCollar, urca, urcaCap);
    this.group.add(paoGroup);

    // Morro Dois Irmãos off the Leblon/Niemeyer coast (s ~ 1400..2400m)
    const doisGroup = new THREE.Group();
    doisGroup.position.set(-1080, -4, -2640);
    doisGroup.rotation.y = 0.42;
    const peakAGeom = this.trackGeo(new THREE.ConeGeometry(88, 162, 8));
    peakAGeom.scale(1.15, 1.0, 0.72);
    const peakA = new THREE.Mesh(peakAGeom, paoGraniteMat);
    peakA.position.set(0, 72, 0);
    const peakBGeom = this.trackGeo(new THREE.ConeGeometry(72, 136, 8));
    peakBGeom.scale(1.05, 1.0, 0.72);
    const peakB = new THREE.Mesh(peakBGeom, paoGraniteMat);
    peakB.position.set(82, 60, 18);
    const ridgeGeom = this.trackGeo(new THREE.CylinderGeometry(38, 110, 54, 8));
    ridgeGeom.scale(1.9, 1.0, 0.75);
    const ridge = new THREE.Mesh(ridgeGeom, massifMat);
    ridge.position.set(36, 22, 10);
    doisGroup.add(peakA, peakB, ridge);
    this.group.add(doisGroup);

    // Pedra da Gávea (-1040, -2, +190): towering flat-topped granite monolith framing Ponte & Barra (5100..6900m, minDist 425m)
    const gaveaMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3b334a,
        roughness: 0.9,
        metalness: 0.04,
        emissive: 0x1e1b2e,
        emissiveIntensity: 0.18,
        flatShading: true,
      })
    );
    const gaveaGroup = new THREE.Group();
    gaveaGroup.position.set(-1040, -2, 190);
    gaveaGroup.rotation.y = 0.28;
    const crownGeom = this.trackGeo(new THREE.CylinderGeometry(82, 112, 158, 8));
    crownGeom.scale(1.42, 1.0, 0.88);
    const crown = new THREE.Mesh(crownGeom, gaveaMat);
    crown.position.set(0, 104, 0);
    const gaveaBaseGeom = this.trackGeo(new THREE.ConeGeometry(165, 118, 9));
    gaveaBaseGeom.scale(1.32, 1.0, 0.95);
    const gaveaBase = new THREE.Mesh(gaveaBaseGeom, massifMat);
    gaveaBase.position.set(10, 46, 6);
    gaveaGroup.add(crown, gaveaBase);
    this.group.add(gaveaGroup);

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
        emissive: 0xfde68a,
        emissiveIntensity: 0.22,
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
        emissiveIntensity: 2.35,
        roughness: 0.22,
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

    // 9a. Coconut Palms (Zona Sul + Barra coastal strips + Condo gardens, excluding tunnels & bridge)
    const palmPlacements: Array<{
      x: number;
      y: number;
      z: number;
      rotY: number;
      scale: number;
    }> = [];
    for (let s = 24; s < RIO_SPLINE_LENGTH_METERS; s += 21) {
      if (isNearTunnel(s, 22) || isOnBridge(s, 18)) continue;
      const f = sampleAt(s);
      if (f.sectorId === 2) continue;
      // Right beach edge palm
      const latR = f.wallHalfW + 2.1 + hash01(s * 0.31) * 1.4;
      palmPlacements.push({
        x: f.posX + f.rightX * latR,
        y: f.posY - 0.12,
        z: f.posZ + f.rightZ * latR,
        rotY: hash01(s * 1.7) * Math.PI * 2,
        scale: 0.88 + hash01(s * 0.73) * 0.36,
      });
      // Occasional left promenade palm in Zona Sul
      if (f.sectorId === 1 && Math.floor(s / 21) % 2 === 0) {
        const latL = -(f.wallHalfW + 1.8);
        palmPlacements.push({
          x: f.posX + f.rightX * latL,
          y: f.posY - 0.1,
          z: f.posZ + f.rightZ * latL,
          rotY: hash01(s * 2.9) * Math.PI * 2,
          scale: 0.84 + hash01(s * 1.13) * 0.3,
        });
      }
    }

    // 9a-bis. Copacabana Drivable/Jumpable Central Median (Av. Atlântica, lat = 0, +0.055 m, 18 m crossing gaps)
    const medianMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: medianTex,
        color: 0xffffff,
        roughness: 0.84,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const buildMedianSegment = (segStartS: number, segEndS: number): void => {
      const steps = Math.max(2, Math.round((segEndS - segStartS) / 3.0));
      const ptsPerRing = 4;
      const positions = new Float32Array((steps + 1) * ptsPerRing * 3);
      const uvs = new Float32Array((steps + 1) * ptsPerRing * 2);
      const lats = [-0.58, -0.44, 0.44, 0.58];
      const ys = [0.004, 0.055, 0.055, 0.004];
      const us = [0, 0.14, 0.86, 1.0];

      for (let i = 0; i <= steps; i++) {
        const s = segStartS + (i / steps) * (segEndS - segStartS);
        const f = sampleAt(s);
        const endFade = Math.min(1, Math.min(s - segStartS, segEndS - s) / 3.0);
        const vCoord = s / 6.0;
        const rBase = i * ptsPerRing;
        for (let k = 0; k < ptsPerRing; k++) {
          const p = (rBase + k) * 3;
          const yOff = ys[k] * (k === 1 || k === 2 ? 0.35 + 0.65 * endFade : 1);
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
      this.group.add(mesh);
    };

    const medianInterval = 130;
    const medianBodyLen = 112; // leaves 18 m crossing gap every 130 m
    for (let s = 38; s < 2415; s += medianInterval) {
      const segEnd = Math.min(2415, s + medianBodyLen);
      if (segEnd - s >= 12) buildMedianSegment(s, segEnd);
    }
    buildMedianSegment(7238, 7345);
    buildMedianSegment(7363, 7464);

    // 9a-ter. Copacabana Beachfront Quiosques & Colorful Umbrellas (Right beach edge, >= +wallHalfW + 4.5 m)
    const copaKiosks: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    for (let s = 125; s <= 2360; s += 172) {
      if (isNearTunnel(s, 30)) continue;
      const f = sampleAt(s);
      const latR = f.wallHalfW + 5.3 + hash01(s * 0.47) * 1.4;
      copaKiosks.push({
        x: f.posX + f.rightX * latR,
        y: f.posY - 0.18,
        z: f.posZ + f.rightZ * latR,
        yaw: headingYawFromFrame(f),
      });
    }
    if (!isNearTunnel(7335, 30)) {
      const fEndK = sampleAt(7335);
      copaKiosks.push({
        x: fEndK.posX + fEndK.rightX * (fEndK.wallHalfW + 5.4),
        y: fEndK.posY - 0.18,
        z: fEndK.posZ + fEndK.rightZ * (fEndK.wallHalfW + 5.4),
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
      const f = sampleAt(s);
      const bW =
        layer === 1 ? 11 + hash01(s * 0.43) * 6 : 15 + hash01(s * 0.61 + 5) * 7;
      const bD =
        layer === 1 ? 12 + hash01(s * 0.67) * 6 : 16 + hash01(s * 0.83 + 9) * 8;
      const bH =
        layer === 1 ? 18 + hash01(s * 0.91) * 28 : 32 + hash01(s * 1.13 + 3) * 24;
      const setback =
        layer === 1
          ? 14 + hash01(s * 0.37) * 10
          : 44 + hash01(s * 0.59 + 11) * 28;
      const latL = -(f.wallHalfW + setback + bW * 0.5);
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

    // 9c-bis. Barra Beachfront Rustic Thatch Kiosks & Lifeguard Towers (Right beach, >= +wallHalfW + 5.5 m)
    const barraRusticKiosks: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    const barraLifeguards: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    for (let s = 5610; s <= 6840; s += 240) {
      if (isNearTunnel(s, 30) || isOnBridge(s, 30)) continue;
      const f = sampleAt(s);
      const latR = f.wallHalfW + 6.2;
      const item = {
        x: f.posX + f.rightX * latR,
        y: f.posY - 0.16,
        z: f.posZ + f.rightZ * latR,
        yaw: headingYawFromFrame(f),
      };
      if (Math.floor(s / 240) % 2 === 0) {
        barraRusticKiosks.push(item);
      } else {
        barraLifeguards.push(item);
      }
    }
    const strawMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xc29b59, roughness: 0.92, metalness: 0.02, flatShading: true })
    );
    const thatchRoofGeom = this.trackGeo(new THREE.ConeGeometry(3.8, 1.9, 6));
    const woodCounterGeom = this.trackGeo(new THREE.BoxGeometry(2.6, 1.15, 3.6));
    const bkRoofInst = new THREE.InstancedMesh(thatchRoofGeom, strawMat, Math.max(1, barraRusticKiosks.length));
    const bkBodyInst = new THREE.InstancedMesh(woodCounterGeom, deckMat, Math.max(1, barraRusticKiosks.length));
    const bkPostInst = new THREE.InstancedMesh(kPostGeom, deckMat, Math.max(1, barraRusticKiosks.length * 2));
    for (let i = 0; i < barraRusticKiosks.length; i++) {
      const bk = barraRusticKiosks[i];
      const sinY = Math.sin(bk.yaw);
      this.dummy.position.set(bk.x, bk.y + 0.6, bk.z);
      this.dummy.rotation.set(0, bk.yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      bkBodyInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(bk.x, bk.y + 2.95, bk.z);
      this.dummy.updateMatrix();
      bkRoofInst.setMatrixAt(i, this.dummy.matrix);

      for (let p = 0; p < 2; p++) {
        const dz = p === 0 ? -1.45 : 1.45;
        this.dummy.position.set(bk.x + dz * sinY, bk.y + 1.35, bk.z + dz * Math.cos(bk.yaw));
        this.dummy.updateMatrix();
        bkPostInst.setMatrixAt(i * 2 + p, this.dummy.matrix);
      }
    }
    bkBodyInst.visible = barraRusticKiosks.length > 0;
    bkRoofInst.visible = barraRusticKiosks.length > 0;
    bkPostInst.visible = barraRusticKiosks.length > 0;
    bkBodyInst.instanceMatrix.needsUpdate = true;
    bkRoofInst.instanceMatrix.needsUpdate = true;
    bkPostInst.instanceMatrix.needsUpdate = true;

    // Lifeguard posts (white cabin atop wooden stilts + ocean-blue roof)
    const lgBlueMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.55, metalness: 0.1 })
    );
    const lgStiltGeom = this.trackGeo(new THREE.BoxGeometry(2.0, 2.2, 2.0));
    const lgCabinGeom = this.trackGeo(new THREE.BoxGeometry(2.4, 2.0, 2.4));
    const lgRoofGeom = this.trackGeo(new THREE.ConeGeometry(2.1, 0.9, 4));
    lgRoofGeom.rotateY(Math.PI / 4);
    const lgStiltInst = new THREE.InstancedMesh(lgStiltGeom, deckMat, Math.max(1, barraLifeguards.length));
    const lgCabinInst = new THREE.InstancedMesh(lgCabinGeom, pergolaMat, Math.max(1, barraLifeguards.length));
    const lgRoofInst = new THREE.InstancedMesh(lgRoofGeom, lgBlueMat, Math.max(1, barraLifeguards.length));
    for (let i = 0; i < barraLifeguards.length; i++) {
      const lg = barraLifeguards[i];
      this.dummy.position.set(lg.x, lg.y + 1.0, lg.z);
      this.dummy.rotation.set(0, lg.yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      lgStiltInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(lg.x, lg.y + 3.0, lg.z);
      this.dummy.updateMatrix();
      lgCabinInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(lg.x, lg.y + 4.45, lg.z);
      this.dummy.updateMatrix();
      lgRoofInst.setMatrixAt(i, this.dummy.matrix);
    }
    lgStiltInst.visible = barraLifeguards.length > 0;
    lgCabinInst.visible = barraLifeguards.length > 0;
    lgRoofInst.visible = barraLifeguards.length > 0;
    lgStiltInst.instanceMatrix.needsUpdate = true;
    lgCabinInst.instanceMatrix.needsUpdate = true;
    lgRoofInst.instanceMatrix.needsUpdate = true;
    this.group.add(bkBodyInst, bkRoofInst, bkPostInst, lgStiltInst, lgCabinInst, lgRoofInst);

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
    for (let s = 2765; s <= 5075; s += 13) {
      if (isNearTunnel(s, 24) || isOnBridge(s, 20)) continue;
      const f = sampleAt(s);
      const sx = 1.6 + hash01(s * 0.43) * 1.9;
      const sy = 1.2 + hash01(s * 0.67) * 2.1;
      const sz = 1.8 + hash01(s * 0.89) * 2.2;
      const latL = -(f.wallHalfW + 3.0 + hash01(s * 0.31) * 3.8);
      rockPlacements.push({
        x: f.posX + f.rightX * latL,
        y: f.posY + sy * 0.55 - 0.3,
        z: f.posZ + f.rightZ * latL,
        rx: hash01(s * 1.1) * 0.5,
        ry: hash01(s * 1.7) * Math.PI * 2,
        rz: hash01(s * 2.3) * 0.4,
        sx,
        sy,
        sz,
        colorHex: rockPalette[Math.floor(hash01(s * 1.43) * rockPalette.length) % rockPalette.length],
      });

      if (f.miranteFactor < 0.12 && Math.floor(s / 13) % 2 === 0) {
        const latR = f.wallHalfW + 3.1 + hash01(s * 0.53) * 2.8;
        rockPlacements.push({
          x: f.posX + f.rightX * latR,
          y: f.posY - 0.85,
          z: f.posZ + f.rightZ * latR,
          rx: hash01(s * 1.9) * 0.4,
          ry: hash01(s * 2.5) * Math.PI * 2,
          rz: hash01(s * 3.1) * 0.4,
          sx: sx * 0.9,
          sy: sy * 0.85,
          sz: sz * 0.9,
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

    const treePlacements: Array<{
      x: number;
      y: number;
      z: number;
      rotY: number;
      scale: number;
      wAspect: number;
      hAspect: number;
      tint: number;
      upperTint: number;
      offX: number;
      offZ: number;
    }> = [];
    const lowerTreeColors = [0x14532d, 0x166534, 0x3f6212];
    const upperTreeColors = [0x16a34a, 0x4d7c0f, 0x15803d];
    for (let s = RIO_SECTOR_1_END - 60; s <= RIO_SECTOR_2_END + 60; s += 11) {
      if (isNearTunnel(s, 22) || isOnBridge(s, 18)) continue;
      const f = sampleAt(s);
      const edgeEnv =
        smoothstep(RIO_SECTOR_1_END - 60, RIO_SECTOR_1_END + 70, s) *
        (1 - smoothstep(RIO_SECTOR_2_END - 70, RIO_SECTOR_2_END + 60, s));
      if (edgeEnv < 0.15) continue;

      // Selective upper-canopy sightline window on left during Tijuca climb (2950..3650m) for Cristo Redentor
      const cristoWindow =
        smoothstep(2930, 3030, s) * (1 - smoothstep(3550, 3660, s));

      for (let layer = 0; layer < 2; layer++) {
        if (layer === 1 && cristoWindow > 0.35) continue;
        const baseScale = 0.68 + hash01(s * 0.73 + layer * 19.1) * 0.94;
        const windowAtten = layer === 0 ? 1 - cristoWindow * 0.42 : 1;
        const sc = baseScale * edgeEnv * windowAtten;
        const latL = -(f.wallHalfW + 3.4 + layer * 7.8 + hash01(s * 0.41 + layer) * 3.0);
        const yBase = f.posY - 0.3 + layer * 2.6;
        treePlacements.push({
          x: f.posX + f.rightX * latL,
          y: yBase,
          z: f.posZ + f.rightZ * latL,
          rotY: hash01(s * 1.17 + layer) * Math.PI * 2,
          scale: sc,
          wAspect: 0.9 + hash01(s * 0.59 + layer) * 0.45,
          hAspect: 0.85 + hash01(s * 0.83 + layer) * 0.45,
          tint: lowerTreeColors[Math.floor(hash01(s * 0.89 + layer) * lowerTreeColors.length) % lowerTreeColors.length],
          upperTint: upperTreeColors[Math.floor(hash01(s * 1.31 + layer) * upperTreeColors.length) % upperTreeColors.length],
          offX: f.rightX * (1.1 * sc),
          offZ: f.rightZ * (1.1 * sc),
        });
      }

      if (f.miranteFactor < 0.16) {
        const rightFade = Math.min(1, (0.16 - f.miranteFactor) / 0.16) * edgeEnv;
        const sc = (0.72 + hash01(s * 1.31) * 0.82) * rightFade;
        const latR = f.wallHalfW + 3.6 + hash01(s * 0.69) * 2.8;
        treePlacements.push({
          x: f.posX + f.rightX * latR,
          y: f.posY - 0.55,
          z: f.posZ + f.rightZ * latR,
          rotY: hash01(s * 1.73) * Math.PI * 2,
          scale: sc,
          wAspect: 0.92 + hash01(s * 0.97) * 0.4,
          hAspect: 0.82 + hash01(s * 1.49) * 0.42,
          tint: lowerTreeColors[Math.floor(hash01(s * 2.11) * lowerTreeColors.length) % lowerTreeColors.length],
          upperTint: upperTreeColors[Math.floor(hash01(s * 2.47) * upperTreeColors.length) % upperTreeColors.length],
          offX: -f.rightX * (1.0 * sc),
          offZ: -f.rightZ * (1.0 * sc),
        });
      }
    }

    const fTrunkGeom = this.trackGeo(new THREE.CylinderGeometry(0.28, 0.44, 6.2, 6));
    fTrunkGeom.translate(0, 3.1, 0);
    const fTrunkMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x3b2718, roughness: 0.95, metalness: 0.02 })
    );
    const fCanopyGeom = this.trackGeo(new THREE.DodecahedronGeometry(3.4, 1));
    fCanopyGeom.scale(1.18, 0.92, 1.12);
    const fCanopyMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.86,
        metalness: 0.02,
        flatShading: true,
      })
    );
    const fCanopyUpperGeom = this.trackGeo(new THREE.DodecahedronGeometry(2.55, 1));
    fCanopyUpperGeom.scale(1.12, 0.84, 1.08);
    const fCanopyUpperMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.82,
        metalness: 0.02,
        flatShading: true,
      })
    );

    const forestTrunkInst = new THREE.InstancedMesh(
      fTrunkGeom,
      fTrunkMat,
      treePlacements.length
    );
    const forestCanopyInst = new THREE.InstancedMesh(
      fCanopyGeom,
      fCanopyMat,
      treePlacements.length
    );
    const forestCanopyUpperInst = new THREE.InstancedMesh(
      fCanopyUpperGeom,
      fCanopyUpperMat,
      treePlacements.length
    );

    for (let i = 0; i < treePlacements.length; i++) {
      const t = treePlacements[i];
      this.dummy.position.set(t.x, t.y, t.z);
      this.dummy.rotation.set(0, t.rotY, 0);
      this.dummy.scale.set(t.scale, t.scale * (1.05 * t.hAspect), t.scale);
      this.dummy.updateMatrix();
      forestTrunkInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(t.x, t.y + 6.4 * t.scale * t.hAspect, t.z);
      this.dummy.scale.set(t.scale * 1.15 * t.wAspect, t.scale * 1.04 * t.hAspect, t.scale * 1.15 * t.wAspect);
      this.dummy.updateMatrix();
      forestCanopyInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(t.x + t.offX, t.y + 9.2 * t.scale * t.hAspect, t.z + t.offZ);
      this.dummy.scale.set(t.scale * 1.04 * t.wAspect, t.scale * 0.92 * t.hAspect, t.scale * 1.04 * t.wAspect);
      this.dummy.updateMatrix();
      forestCanopyUpperInst.setMatrixAt(i, this.dummy.matrix);

      this.tempColor.setHex(t.tint);
      forestCanopyInst.setColorAt(i, this.tempColor);
      this.tempColor.setHex(t.upperTint);
      forestCanopyUpperInst.setColorAt(i, this.tempColor);
    }
    forestTrunkInst.instanceMatrix.needsUpdate = true;
    forestCanopyInst.instanceMatrix.needsUpdate = true;
    forestCanopyUpperInst.instanceMatrix.needsUpdate = true;
    if (forestCanopyInst.instanceColor) forestCanopyInst.instanceColor.needsUpdate = true;
    if (forestCanopyUpperInst.instanceColor) {
      forestCanopyUpperInst.instanceColor.needsUpdate = true;
    }
    this.group.add(forestTrunkInst, forestCanopyInst, forestCanopyUpperInst);

    // 9e. Street & Mountain Lamp Posts around the full 7,500m loop (zero poles inside tunnels!)
    const lampPlacements: Array<{ px: number; py: number; pz: number; gx: number; gy: number; gz: number }> = [];
    for (let s = 48; s < RIO_SPLINE_LENGTH_METERS - 24; s += 46) {
      if (isNearTunnel(s, 22)) continue;
      const f = sampleAt(s);
      const isTijuca = f.sectorId === 2;
      const onBridge = isOnBridge(s, 6);
      const side =
        onBridge || f.miranteFactor > 0.1 || !isTijuca
          ? -1
          : Math.floor(s / 46) % 2 === 0
            ? -1
            : 1;
      const lat = side * (f.wallHalfW + (onBridge ? 0.32 : 0.55));
      const inward = -side * 1.05;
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
    const poleGeom = this.trackGeo(new THREE.CylinderGeometry(0.09, 0.14, 7.2, 6));
    poleGeom.translate(0, 3.6, 0);
    const poleMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.52 })
    );
    const glowGeom = this.trackGeo(new THREE.SphereGeometry(0.42, 8, 6));
    const lampPoleInst = new THREE.InstancedMesh(poleGeom, poleMat, lampPlacements.length);
    const lampGlowInst = new THREE.InstancedMesh(
      glowGeom,
      this.lampGlowMat,
      lampPlacements.length
    );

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
    lampPoleInst.instanceMatrix.needsUpdate = true;
    lampGlowInst.instanceMatrix.needsUpdate = true;
    this.group.add(lampPoleInst, lampGlowInst);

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
        color: 0x64748b,
        roughness: 0.86,
        metalness: 0.08,
      })
    );
    const tunnelPortalMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x475569,
        roughness: 0.78,
        metalness: 0.12,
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
        roughness: 0.94,
        metalness: 0.02,
        flatShading: true,
      })
    );
    const reflectorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfef3c7,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.85,
        roughness: 0.25,
        metalness: 0.1,
      })
    );

    const tunnelSignLabels = ['TÚNEL SÃO CONRADO · 300m', 'TÚNEL DA JOATINGA · 280m'];
    const lampFixtureGeom = this.trackGeo(new THREE.BoxGeometry(1.15, 0.22, 2.2));
    const lampHousingGeom = this.trackGeo(new THREE.BoxGeometry(1.32, 0.18, 2.4));
    const reflectorGeom = this.trackGeo(new THREE.BoxGeometry(0.12, 0.18, 0.55));
    const ribPillarGeom = this.trackGeo(new THREE.BoxGeometry(0.55, 5.1, 0.72));
    const ribHaunchGeom = this.trackGeo(new THREE.BoxGeometry(0.58, 4.4, 0.72));
    const ribCrownGeom = this.trackGeo(new THREE.BoxGeometry(1, 0.58, 0.72));

    const tunnelLamps: Array<{ x: number; y: number; z: number; q: THREE.Quaternion }> = [];
    const tunnelReflectors: Array<{ x: number; y: number; z: number; q: THREE.Quaternion }> = [];

    for (let tIdx = 0; tIdx < RIO_TUNNEL_RANGES.length; tIdx++) {
      const range = RIO_TUNNEL_RANGES[tIdx];
      const startRing = Math.round(range.startS / WORLD_STEP_M);
      const endRing = Math.round(range.endS / WORLD_STEP_M);
      const ringCount = endRing - startRing + 1;

      // 10a. Inner Vault Shell (7 points per ring; crown at +8.95m >= 8.5m; inward winding)
      const ptsPerRing = 7;
      const inVerts = ringCount * ptsPerRing;
      const inPos = new Float32Array(inVerts * 3);
      const inUv = new Float32Array(inVerts * 2);
      const uProfile = [0, 0.22, 0.4, 0.5, 0.6, 0.78, 1.0];

      for (let li = 0; li < ringCount; li++) {
        const f = frames[startRing + li];
        const hw = f.wallHalfW + 0.58;
        const vCoord = (f.s - range.startS) / 9.0;
        const lats = [-hw, -hw + 0.14, -hw * 0.62, 0, hw * 0.62, hw - 0.14, hw];
        const ys = [-0.32, 4.65, 8.05, 8.95, 8.05, 4.65, -0.32];
        const rBase = li * ptsPerRing;
        for (let k = 0; k < ptsPerRing; k++) {
          const p = (rBase + k) * 3;
          inPos[p] = f.posX + f.rightX * lats[k] + f.upX * ys[k];
          inPos[p + 1] = f.posY + f.rightY * lats[k] + f.upY * ys[k];
          inPos[p + 2] = f.posZ + f.rightZ * lats[k] + f.upZ * ys[k];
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
      this.group.add(innerMesh);

      // 10b. Exterior Low-Poly Rocky Mountain / Hillside Shell ([startS+3 .. endS-3], outward normals)
      const rockStartRing = startRing + 1;
      const rockEndRing = endRing - 1;
      const rockRings = rockEndRing - rockStartRing + 1;
      const rockPts = 9;
      const rockVerts = rockRings * rockPts;
      const rkPos = new Float32Array(rockVerts * 3);
      const rkCol = new Float32Array(rockVerts * 3);

      for (let li = 0; li < rockRings; li++) {
        const f = frames[rockStartRing + li];
        const hw = f.wallHalfW + 1.45;
        const env =
          smoothstep(0, 6, li) * smoothstep(0, 6, rockRings - 1 - li);
        const ridgeH = (14.5 + hash01(f.s * 0.37 + tIdx * 91) * 5.8) * (0.68 + 0.32 * env);
        const leftShoulderH = 11.4 + hash01(f.s * 0.71) * 3.8;
        const rightShoulderH = 10.6 + hash01(f.s * 0.93) * 3.6;

        const rkLats = [
          -(hw + 22),
          -(hw + 14),
          -(hw + 5.5),
          -(hw * 0.68),
          0,
          hw * 0.68,
          hw + 5.5,
          hw + 14,
          hw + 22,
        ];
        const rkAbsYs = [
          f.posY - 2.5,
          f.posY + 7.2 * env,
          f.posY + leftShoulderH,
          f.posY + ridgeH - 1.2,
          f.posY + ridgeH,
          f.posY + ridgeH - 1.4,
          f.posY + rightShoulderH,
          Math.max(-2.6, f.posY * 0.4 - 0.5),
          -3.2,
        ];

        const rBase = li * rockPts;
        for (let k = 0; k < rockPts; k++) {
          const jitterLat = k === 0 || k === rockPts - 1 ? 0 : (hash01(f.s * 1.13 + k * 7) - 0.5) * 1.3;
          const lat = rkLats[k] + jitterLat;
          const wx = f.posX + f.rightX * lat;
          const wy = rkAbsYs[k];
          const wz = f.posZ + f.rightZ * lat;
          const p = (rBase + k) * 3;
          rkPos[p] = wx;
          rkPos[p + 1] = wy;
          rkPos[p + 2] = wz;

          // Granite gray-brown on steep sides, tropical Atlantic forest green on upper crown
          const greenMix = k >= 2 && k <= 6 ? 0.55 + hash01(f.s * 0.53 + k) * 0.38 : 0.18;
          const rockShade = 0.28 + hash01(f.s * 0.29 + k * 13) * 0.12;
          rkCol[p] = rockShade * (1 - greenMix) + 0.09 * greenMix;
          rkCol[p + 1] = rockShade * (1 - greenMix) + 0.34 * greenMix;
          rkCol[p + 2] = rockShade * (1 - greenMix) + 0.15 * greenMix;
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
      this.group.add(rockMesh);

      // 10c. Architectural Concrete Portal Frames at Entry (startS) & Exit (endS)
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

        const openHalfW = fPortal.wallHalfW + 0.56;
        const portalWallH = 11.2;
        const pillarW = 2.6;
        const pillarDepth = 3.6;

        const sidePillarGeom = this.trackGeo(new THREE.BoxGeometry(pillarW, portalWallH, pillarDepth));
        const pLeft = new THREE.Mesh(sidePillarGeom, tunnelPortalMat);
        pLeft.position.set(-(openHalfW + pillarW * 0.5), portalWallH * 0.5 - 0.35, 0);
        const pRight = new THREE.Mesh(sidePillarGeom, tunnelPortalMat);
        pRight.position.set(openHalfW + pillarW * 0.5, portalWallH * 0.5 - 0.35, 0);

        const lintelH = 2.55;
        const lintelW = openHalfW * 2 + pillarW * 2;
        const lintelGeom = this.trackGeo(new THREE.BoxGeometry(lintelW, lintelH, pillarDepth));
        const lintel = new THREE.Mesh(lintelGeom, tunnelPortalMat);
        // Bottom of lintel at 8.75m (>= 8.5m clearance)
        lintel.position.set(0, 8.75 + lintelH * 0.5, 0);

        portalGroup.add(pLeft, pRight, lintel);

        // Entry portal amber warning plaque facing oncoming drivers
        if (pIdx === 0) {
          const plaqueGeom = this.trackGeo(new THREE.PlaneGeometry(8.8, 1.55));
          const plaque = new THREE.Mesh(plaqueGeom, signMat);
          plaque.position.set(0, 9.75, pillarDepth * 0.5 + 0.04);
          portalGroup.add(plaque);
        }

        this.group.add(portalGroup);
      }

      // 10d. Interior Structural Ribs (18m spacing), Ceiling Amber Luminaires (20m), & Side Reflectors (12m)
      for (let s = range.startS + 16; s <= range.endS - 14; s += 18) {
        const fRib = sampleAt(s);
        const ribGroup = new THREE.Group();
        orientObjectToFrame(ribGroup, fRib);
        const hwRib = fRib.wallHalfW + 0.36;

        const rLeft = new THREE.Mesh(ribPillarGeom, tunnelRibMat);
        rLeft.position.set(-hwRib, 2.3, 0);
        const rRight = new THREE.Mesh(ribPillarGeom, tunnelRibMat);
        rRight.position.set(hwRib, 2.3, 0);

        const hLeft = new THREE.Mesh(ribHaunchGeom, tunnelRibMat);
        hLeft.position.set(-hwRib * 0.72, 6.65, 0);
        hLeft.rotation.z = -0.62;
        const hRight = new THREE.Mesh(ribHaunchGeom, tunnelRibMat);
        hRight.position.set(hwRib * 0.72, 6.65, 0);
        hRight.rotation.z = 0.62;

        const cBeam = new THREE.Mesh(ribCrownGeom, tunnelRibMat);
        cBeam.scale.set(hwRib * 0.96, 1, 1);
        cBeam.position.set(0, 8.68, 0);

        ribGroup.add(rLeft, rRight, hLeft, hRight, cBeam);
        this.group.add(ribGroup);
      }

      for (let s = range.startS + 12; s <= range.endS - 10; s += 20) {
        const fL = sampleAt(s);
        basisX.set(fL.rightX, fL.rightY, fL.rightZ).normalize();
        basisY.set(fL.upX, fL.upY, fL.upZ).normalize();
        basisZ.set(-fL.tangentX, -fL.tangentY, -fL.tangentZ).normalize();
        orientMatrix.makeBasis(basisX, basisY, basisZ);
        const q = new THREE.Quaternion().setFromRotationMatrix(orientMatrix);
        const latOffsets = [-2.55, 2.55];
        for (let sideIdx = 0; sideIdx < latOffsets.length; sideIdx++) {
          const lx = latOffsets[sideIdx];
          tunnelLamps.push({
            x: fL.posX + fL.rightX * lx + fL.upX * 8.42,
            y: fL.posY + fL.rightY * lx + fL.upY * 8.42,
            z: fL.posZ + fL.rightZ * lx + fL.upZ * 8.42,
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
        const latR = fRef.wallHalfW + 0.44;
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

    const tunnelLampInst = new THREE.InstancedMesh(
      lampFixtureGeom,
      this.tunnelLampMat,
      tunnelLamps.length
    );
    const tunnelHousingInst = new THREE.InstancedMesh(
      lampHousingGeom,
      tunnelRibMat,
      tunnelLamps.length
    );
    for (let i = 0; i < tunnelLamps.length; i++) {
      const l = tunnelLamps[i];
      this.dummy.position.set(l.x, l.y, l.z);
      this.dummy.quaternion.copy(l.q);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      tunnelLampInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(l.x, l.y + 0.14, l.z);
      this.dummy.updateMatrix();
      tunnelHousingInst.setMatrixAt(i, this.dummy.matrix);
    }
    tunnelLampInst.instanceMatrix.needsUpdate = true;
    tunnelHousingInst.instanceMatrix.needsUpdate = true;
    this.group.add(tunnelLampInst, tunnelHousingInst);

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
      const colBotY = -3.3;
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

    // ------------------------------------------------------------------------
    // 12. ILHA DOS PESCADORES (OUTER LAGOON AT s = 5300 m, lat = +(wallHalfW + 56 m))
    //     Multi-tiered island, 2 wooden piers, 5 colorful cottages, palms,
    //     5 wooden fishing boats & 4 jet skis with gentle wave bobbing
    // ------------------------------------------------------------------------
    const fIsland = sampleAt(5300);
    const islandCenterLat = fIsland.wallHalfW + 56.0;
    const islandCenterX = fIsland.posX + fIsland.rightX * islandCenterLat;
    const islandCenterZ = fIsland.posZ + fIsland.rightZ * islandCenterLat;
    const islandGroup = new THREE.Group();
    islandGroup.position.set(islandCenterX, OCEAN_Y, islandCenterZ);

    // Multi-tiered sand & lush restinga mound (radius <= 22 m => edge >= wallHalfW + 34 m clear)
    const islSandBaseGeom = this.trackGeo(new THREE.CylinderGeometry(18.5, 22.0, 1.45, 11));
    const islSandBase = new THREE.Mesh(islSandBaseGeom, sandMat);
    islSandBase.position.y = 0.42;

    const islTerraceGeom = this.trackGeo(new THREE.CylinderGeometry(13.5, 16.8, 0.95, 10));
    const islTerrace = new THREE.Mesh(islTerraceGeom, sandMat);
    islTerrace.position.set(1.2, 1.28, -0.8);

    const islGrassGeom = this.trackGeo(new THREE.ConeGeometry(12.2, 2.6, 9));
    islGrassGeom.scale(1.12, 1.0, 0.95);
    const islGrass = new THREE.Mesh(islGrassGeom, grassMat);
    islGrass.position.set(-1.0, 2.35, 0.6);

    const boulderGeom = this.trackGeo(new THREE.DodecahedronGeometry(2.1, 0));
    const boulderA = new THREE.Mesh(boulderGeom, graniteMat);
    boulderA.position.set(-15.5, 0.85, 7.5);
    boulderA.scale.set(1.3, 0.72, 1.1);
    const boulderB = new THREE.Mesh(boulderGeom, graniteMat);
    boulderB.position.set(14.0, 0.65, -9.2);
    boulderB.scale.set(1.1, 0.65, 1.4);
    islandGroup.add(islSandBase, islTerrace, islGrass, boulderA, boulderB);

    // 2 Wooden Piers extending toward the calm cove
    const timberMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x7c5334, roughness: 0.9, metalness: 0.04 })
    );
    const pierDeckGeom = this.trackGeo(new THREE.BoxGeometry(2.6, 0.18, 9.5));
    const pierPileGeom = this.trackGeo(new THREE.CylinderGeometry(0.14, 0.16, 2.2, 6));
    const pierConfigs = [
      { x: 16.2, z: 5.5, yaw: -1.15 },
      { x: 13.8, z: -12.5, yaw: -2.05 },
    ];
    for (let i = 0; i < pierConfigs.length; i++) {
      const pc = pierConfigs[i];
      const pier = new THREE.Group();
      pier.position.set(pc.x, 0.55, pc.z);
      pier.rotation.y = pc.yaw;
      const deck = new THREE.Mesh(pierDeckGeom, timberMat);
      pier.add(deck);
      for (const pz of [-3.6, -0.4, 3.2]) {
        for (const px of [-1.05, 1.05]) {
          const pile = new THREE.Mesh(pierPileGeom, timberMat);
          pile.position.set(px, -0.55, pz);
          pier.add(pile);
        }
      }
      islandGroup.add(pier);
    }

    // 5 Rustic Colorful Fishermen Cottages
    const cottageSpecs = [
      { x: -6.2, y: 1.75, z: -5.4, yaw: 0.45, wallHex: 0xfef08a, roofHex: 0xc2410c, s: 1.05 },
      { x: 2.8, y: 1.75, z: -7.0, yaw: -0.28, wallHex: 0x7dd3fc, roofHex: 0xb91c1c, s: 0.96 },
      { x: 7.4, y: 1.7, z: 0.8, yaw: 1.25, wallHex: 0xf8fafc, roofHex: 0x0284c7, s: 1.0 },
      { x: -1.5, y: 1.85, z: 6.2, yaw: 2.55, wallHex: 0xfdba74, roofHex: 0x9a3412, s: 0.92 },
      { x: -8.5, y: 1.72, z: 2.6, yaw: -1.1, wallHex: 0x99f6e4, roofHex: 0xd97706, s: 0.98 },
    ];
    const cotBodyGeom = this.trackGeo(new THREE.BoxGeometry(3.2, 2.2, 2.6));
    const cotRoofGeom = this.trackGeo(new THREE.ConeGeometry(2.55, 1.45, 4));
    cotRoofGeom.rotateY(Math.PI / 4);
    const cotWinGeom = this.trackGeo(new THREE.BoxGeometry(0.62, 0.58, 2.68));
    const cotWinMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfef3c7,
        emissive: 0xfbbf24,
        emissiveIntensity: 0.95,
        roughness: 0.35,
      })
    );
    for (let i = 0; i < cottageSpecs.length; i++) {
      const c = cottageSpecs[i];
      const cg = new THREE.Group();
      cg.position.set(c.x, c.y, c.z);
      cg.rotation.y = c.yaw;
      cg.scale.setScalar(c.s);
      const bodyMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: c.wallHex, roughness: 0.84, metalness: 0.04 })
      );
      const roofMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: c.roofHex, roughness: 0.78, metalness: 0.06 })
      );
      const body = new THREE.Mesh(cotBodyGeom, bodyMat);
      body.position.y = 1.1;
      const roof = new THREE.Mesh(cotRoofGeom, roofMat);
      roof.position.y = 2.85;
      const win = new THREE.Mesh(cotWinGeom, cotWinMat);
      win.position.set(-0.65, 1.2, 0);
      cg.add(body, roof, win);
      islandGroup.add(cg);
    }

    // Island Coconut Palms (merged cleanly into the existing palm InstancedMeshes!)
    const islandPalms = [
      { x: -11.5, y: 1.45, z: -2.5, s: 0.92 },
      { x: -4.2, y: 1.9, z: 1.2, s: 1.05 },
      { x: 5.5, y: 1.75, z: -4.2, s: 0.96 },
      { x: 8.8, y: 1.55, z: 6.4, s: 0.88 },
      { x: -3.2, y: 1.75, z: -10.5, s: 0.9 },
      { x: 3.4, y: 1.65, z: 9.8, s: 0.86 },
    ];
    for (let i = 0; i < islandPalms.length; i++) {
      const ip = islandPalms[i];
      palmPlacements.push({
        x: islandCenterX + ip.x,
        y: OCEAN_Y + ip.y,
        z: islandCenterZ + ip.z,
        rotY: hash01(i * 17.3) * Math.PI * 2,
        scale: ip.s,
      });
    }

    // Build Coconut Palm InstancedMeshes now (after including island palms!)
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
      palmPlacements.length
    );
    const palmFrondsInst = new THREE.InstancedMesh(
      palmFrondsGeom,
      palmFrondsMat,
      palmPlacements.length
    );
    for (let i = 0; i < palmPlacements.length; i++) {
      const p = palmPlacements[i];
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(0, p.rotY, 0);
      this.dummy.scale.set(p.scale, p.scale, p.scale);
      this.dummy.updateMatrix();
      palmTrunkInst.setMatrixAt(i, this.dummy.matrix);
      palmFrondsInst.setMatrixAt(i, this.dummy.matrix);
    }
    palmTrunkInst.instanceMatrix.needsUpdate = true;
    palmFrondsInst.instanceMatrix.needsUpdate = true;
    this.group.add(palmTrunkInst, palmFrondsInst);

    // 5 Moored Wooden Fishing Boats & 4 Jet Skis (bobbing smoothly in update())
    const boatHullGeom = this.trackGeo(new THREE.BoxGeometry(1.55, 0.62, 4.6));
    const boatBowGeom = this.trackGeo(new THREE.ConeGeometry(0.92, 1.45, 4));
    boatBowGeom.rotateX(Math.PI * 0.5);
    boatBowGeom.rotateZ(Math.PI * 0.25);
    const boatCabinGeom = this.trackGeo(new THREE.BoxGeometry(1.12, 0.78, 1.35));
    const boatWhiteMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.68, metalness: 0.06 })
    );
    const boatSpecs = [
      { x: 22.8, z: 11.2, yaw: 0.35, hullHex: 0x0284c7, phase: 0.2 },
      { x: 24.4, z: 2.0, yaw: -0.42, hullHex: 0xdc2626, phase: 1.4 },
      { x: 19.6, z: -17.5, yaw: 0.95, hullHex: 0x16a34a, phase: 2.7 },
      { x: -19.5, z: -14.8, yaw: -1.15, hullHex: 0xea580c, phase: 3.9 },
      { x: -24.2, z: 7.4, yaw: 2.1, hullHex: 0x2563eb, phase: 5.1 },
    ];
    for (let i = 0; i < boatSpecs.length; i++) {
      const bs = boatSpecs[i];
      const boat = new THREE.Group();
      const hullMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: bs.hullHex, roughness: 0.7, metalness: 0.08 })
      );
      const hull = new THREE.Mesh(boatHullGeom, hullMat);
      hull.position.y = 0.12;
      const bow = new THREE.Mesh(boatBowGeom, hullMat);
      bow.position.set(0, 0.14, -2.85);
      const cabin = new THREE.Mesh(boatCabinGeom, boatWhiteMat);
      cabin.position.set(0, 0.72, 0.45);
      boat.add(hull, bow, cabin);
      boat.position.set(bs.x, 0.06, bs.z);
      boat.rotation.y = bs.yaw;
      islandGroup.add(boat);
      this.floatingProps.push({
        mesh: boat,
        baseY: 0.06,
        phase: bs.phase,
        ampY: 0.08,
        rollAmp: 0.055,
        pitchAmp: 0.032,
        baseYaw: bs.yaw,
      });
    }

    // 4 Colorful Jet Skis floating in the lagoon between island & bridge (>= wallHalfW + 22 m clear)
    const jetBodyGeom = this.trackGeo(new THREE.BoxGeometry(0.95, 0.44, 2.75));
    const jetSeatGeom = this.trackGeo(new THREE.BoxGeometry(0.46, 0.32, 1.35));
    const jetBarGeom = this.trackGeo(new THREE.BoxGeometry(0.84, 0.12, 0.16));
    const jetSeatMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.65, metalness: 0.12 })
    );
    const jetSpecs = [
      { x: 26.5, z: -6.5, yaw: -0.75, hullHex: 0xef4444, phase: 0.8 },
      { x: 28.0, z: 16.0, yaw: 0.65, hullHex: 0xfacc15, phase: 2.1 },
      { x: -12.0, z: 24.5, yaw: 1.75, hullHex: 0x06b6d4, phase: 3.4 },
      { x: 15.5, z: -21.0, yaw: -2.25, hullHex: 0x22c55e, phase: 4.8 },
    ];
    for (let i = 0; i < jetSpecs.length; i++) {
      const js = jetSpecs[i];
      const jet = new THREE.Group();
      const jMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: js.hullHex, roughness: 0.42, metalness: 0.22 })
      );
      const body = new THREE.Mesh(jetBodyGeom, jMat);
      body.position.y = 0.08;
      const seat = new THREE.Mesh(jetSeatGeom, jetSeatMat);
      seat.position.set(0, 0.4, 0.2);
      const bar = new THREE.Mesh(jetBarGeom, boatWhiteMat);
      bar.position.set(0, 0.62, -0.58);
      jet.add(body, seat, bar);
      jet.position.set(js.x, 0.04, js.z);
      jet.rotation.y = js.yaw;
      islandGroup.add(jet);
      this.floatingProps.push({
        mesh: jet,
        baseY: 0.04,
        phase: js.phase,
        ampY: 0.11,
        rollAmp: 0.085,
        pitchAmp: 0.055,
        baseYaw: js.yaw,
      });
    }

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
    _distanceMeters: number,
    atmosphere: RioAtmosphereSample
  ): void {
    if (!this.group.visible) return;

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
    this.tunnelLampMat.emissiveIntensity = 2.15 + 0.25 * Math.sin(elapsedSec * 2.4);
    this.kioskWarmMat.emissiveIntensity = 0.35 + nightGlowFactor * 1.35;
    this.zonaSulBldgMat.emissiveIntensity = 0.12 + nightGlowFactor * 0.68;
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
