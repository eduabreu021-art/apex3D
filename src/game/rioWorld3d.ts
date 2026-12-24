import * as THREE from 'three';
import type { RioAtmosphereSample } from './rioCircuit';
import {
  ORLA_CROSS_STREET_BLOCK_M,
  ORLA_CROSS_STREET_OPENING_M,
  ORLA_CROSS_STREET_PERIOD_M,
  ORLA_OPENING_PHASE_OFFSET_M,
  RIO_CURB_STEP_HEIGHT_M,
  RIO_CURB_WIDTH_M,
  RIO_SECTOR_BOUNDARIES,
  RIO_SPLINE_TUNNEL_RANGES,
  RIO_SPRINT_FINISH_S,
  RIO_SPRINT_MAX_S,
  RIO_SPRINT_MIN_S,
  RIO_SPRINT_TOTAL_LENGTH_M,
  SPRINT_LENGTH_M,
  type RioRoadLateralBounds,
  type RioSplineFrame,
  type RioTunnelRange,
  clampRioSprintS,
  createRioSplineFrame,
  getOrlaC1EntryS,
  getRoadHalfWidth,
  getRoadLateralBoundsInto,
  getTrackSector,
  isInOrlaMedianOpening,
  sampleRioSplineInto,
} from './rioSpline3d';
import {
  MIRANTE_S_CENTER,
  MIRANTE_S_END,
  MIRANTE_S_START,
  ORLA_BLOCK_LEN_M,
  ORLA_BLOCK_ROWS,
  ORLA_BLOCK_STEP_M,
  ORLA_CANAL_AVENUE_CENTER_OFFSET,
  ORLA_CANAL_BLOCK_EXCL_HALF_W,
  ORLA_CANAL_HALF_W,
  ORLA_CANAL_WATER_HALF_W,
  ORLA_REAR_EXT_MIN_S,
  ORLA_ROAD_EAST_MIN_S,
  ORLA_URBAN_MAX_S_OFFSET,
  ORLA_URBAN_MIN_S,
  TIM_MAIA_VIADUCT_S_END,
  TIM_MAIA_VIADUCT_S_START,
  type RioContinentalTerrainResult,
  clampOutsideRoadCorridor,
  createCariocaGnaisseTextures,
  createRioContinentalTerrain,
  evalMiranteEnvelope,
  getOrlaCanalCenterS,
  getOrlaLagoaSouthShoreD,
  sampleOrlaExtendedFrameInto,
} from './rioTerrain3d';

// ============================================================================
// RIO GEODESIC COASTAL SPRINT — 3D WORLD SCENE (IPANEMA -> NIEMEYER -> SÃO CONRADO -> JOÁ -> BARRA)
// - Expanded Atlantic ocean: 20,000 x 12,000 m covering X ∈ [-10500, +9500], Z ∈ [-2500, +9500]
// - Variable carriageway roadHalfWidth(s) extruded across 6 Uint16 FrontSide CCW chunks
// - Real Mirante do Leblon (C2): crescent median, triangular island, curved bay, Tim Maia cycleway & piers, kiosks, granite headland
// - Elevado das Bandeiras (~890 m) & Ponte da Joatinga (~500 m) on 1 InstancedMesh of piers in sea
// - 2 SOLID REAL TUNNELS (Túnel de São Conrado ~260 m + Túnel da Joatinga ~420 m):
//     * Arched inner concrete vault 8.80 m x 6.20 m (#7c8086, roughness 0.82, inward CCW FrontSide)
//     * Rioluz 4500K-5000K LED luminaires (#e8f1ff, emissiveIntensity 1.6) + cat's-eyes
//     * Watertight solid granite massif buried to OCEAN_Y - 25 m with recessed headwall plugs (0 sky leaks!)
// - Geodetic Hero Landmarks:
//     * Morro Dois Irmãos twin-peak at (1281, -21.35, -775), summit 465 m
//     * Pedra da Gávea tabletop monolith at (-3535, -21.35, +188), summit 655 m
//     * Hotel Nacional 34-story cylindrical tower beside C9 (-691, 6.0, +176)
// - São Conrado Miolo overhanging tropical canopy corridor (InstancedMesh, alphaTest=0.5, transparent=false)
// - ZERO PointLights/SpotLights, 100% Uint16Array, FrontSide CCW, matrixAutoUpdate=false, clean dispose()
// ============================================================================

export interface RioWorld3DOptions {
  asphaltMaterial: THREE.MeshStandardMaterial;
  maxAnisotropy?: number;
}

export type { RioTunnelRange };

export const RIO_TUNNEL_RANGES: readonly RioTunnelRange[] = RIO_SPLINE_TUNNEL_RANGES;
export const RIO_ELEVADO_START_S = RIO_SECTOR_BOUNDARIES.joaElevadoStart;
export const RIO_ELEVADO_END_S = RIO_SECTOR_BOUNDARIES.joaTunelJoaStart;
export const RIO_PONTE_START_S = RIO_SECTOR_BOUNDARIES.joaPonteStart;
export const RIO_PONTE_END_S = RIO_SECTOR_BOUNDARIES.barraChegadaStart;
export const RIO_BRIDGE_START_S = RIO_ELEVADO_START_S;
export const RIO_BRIDGE_END_S = RIO_PONTE_END_S;

const OCEAN_Y = -1.35;
const WORLD_CHUNK_COUNT = 6;
const WORLD_STEP_M = 4.0;
const ASPHALT_UV_REPEAT_M = 12.0;
const CURB_UV_REPEAT_M = 5.0;
const PROMENADE_UV_REPEAT_M = 7.0;
const BARRIER_UV_REPEAT_M = 8.0;

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function getRioTunnelFactor(s: number): number {
  const m = clampRioSprintS(s);
  let best = 0;
  for (let i = 0; i < RIO_TUNNEL_RANGES.length; i++) {
    const t = RIO_TUNNEL_RANGES[i];
    const enter = smoothstep(t.startS - 18, t.startS + 14, m);
    const exit = 1 - smoothstep(t.endS - 14, t.endS + 18, m);
    const f = enter * exit;
    if (f > best) best = f;
  }
  return clamp01(best);
}

function isInTunnel(s: number, padM = 0): boolean {
  for (let i = 0; i < RIO_TUNNEL_RANGES.length; i++) {
    const t = RIO_TUNNEL_RANGES[i];
    if (s >= t.startS - padM && s <= t.endS + padM) return true;
  }
  return false;
}

function isOnElevatedSpan(s: number, padM = 0): boolean {
  return (
    (s >= RIO_ELEVADO_START_S - padM && s <= RIO_ELEVADO_END_S + padM) ||
    (s >= RIO_PONTE_START_S - padM && s <= RIO_PONTE_END_S + padM)
  );
}

// ============================================================================
// PROCEDURAL CANVAS TEXTURES (<= 256x256, CLEANLY TRACKED FOR DISPOSE)
// ============================================================================

function makeCanvas(
  w: number,
  h: number
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  aniso: number,
  isColor: boolean
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = aniso;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createNocturnalAsphaltTexture(aniso: number): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.fillStyle = '#252931';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4200; i++) {
    const x = Math.floor(hash01(i * 1.37) * 256);
    const y = Math.floor(hash01(i * 2.91 + 7) * 256);
    const v = 30 + Math.floor(hash01(i * 4.19 + 13) * 28);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.fillStyle = 'rgba(14,17,22,0.22)';
  ctx.fillRect(40, 0, 28, 256);
  ctx.fillRect(188, 0, 28, 256);
  return finalizeTexture(canvas, 1, 1, aniso, true);
}

function createPromenadeMosaicTexture(aniso: number): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(128, 128);
  ctx.fillStyle = '#c8c3b8';
  ctx.fillRect(0, 0, 128, 128);
  // Ipanema/Leblon geometric Carioca Portuguese stone pattern
  ctx.fillStyle = '#2e333c';
  for (let y = 0; y < 128; y += 32) {
    for (let x = 0; x < 128; x += 32) {
      ctx.fillRect(x + 4, y + 4, 24, 6);
      ctx.fillRect(x + 4, y + 4, 6, 24);
      ctx.fillRect(x + 14, y + 14, 10, 10);
    }
  }
  return finalizeTexture(canvas, 1, 1, aniso, true);
}

function createCurbStoneTexture(aniso: number): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(128, 128);
  ctx.fillStyle = '#8e9298';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#6c7078';
  for (let y = 0; y < 128; y += 32) ctx.fillRect(0, y, 128, 2);
  return finalizeTexture(canvas, 1, 1, aniso, true);
}

function createConcreteBarrierTexture(aniso: number): THREE.CanvasTexture {
  // Clean urban highway concrete Jersey barrier (ZERO red/white or racing stripes!)
  const { canvas, ctx } = makeCanvas(128, 128);
  ctx.fillStyle = '#868d96';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#626870';
  for (let y = 0; y < 128; y += 32) ctx.fillRect(0, y, 128, 2);
  return finalizeTexture(canvas, 1, 1, aniso, true);
}

function createTunnelConcreteTexture(aniso: number): THREE.CanvasTexture {
  // Light tunnel concrete (#7c8086) with clean tile/panel seams & slight lower road grime
  const { canvas, ctx } = makeCanvas(128, 128);
  ctx.fillStyle = '#858a91';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1100; i++) {
    const x = Math.floor(hash01(i * 3.1) * 128);
    const y = Math.floor(hash01(i * 5.7) * 128);
    const v = 114 + Math.floor(hash01(i * 7.3) * 30);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }
  // Subtle ceramic/concrete panel joints
  ctx.fillStyle = 'rgba(56,62,70,0.34)';
  for (let y = 0; y < 128; y += 32) ctx.fillRect(0, y, 128, 2);
  for (let x = 0; x < 128; x += 32) ctx.fillRect(x, 0, 2, 128);
  return finalizeTexture(canvas, 1, 1, aniso, true);
}

function createNocturnalOceanTextures(
  aniso: number,
  repeatX: number,
  repeatY: number
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const { canvas: cCol, ctx: ctxC } = makeCanvas(128, 128);
  const { canvas: cBmp, ctx: ctxB } = makeCanvas(128, 128);
  ctxC.fillStyle = '#dce8f6';
  ctxC.fillRect(0, 0, 128, 128);
  ctxB.fillStyle = '#808080';
  ctxB.fillRect(0, 0, 128, 128);

  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const a = Math.sin((x / 128) * Math.PI * 6 + Math.cos((y / 128) * Math.PI * 4) * 1.4);
      const b = Math.sin((y / 128) * Math.PI * 10 + (x / 128) * Math.PI * 4);
      const w = a * 0.55 + b * 0.45;
      const lum = Math.max(0, Math.min(255, Math.floor(128 + w * 92)));
      ctxB.fillStyle = `rgb(${lum},${lum},${lum})`;
      ctxB.fillRect(x, y, 1, 1);
      if (w > 0.48) {
        ctxC.fillStyle = 'rgba(255,255,255,0.28)';
        ctxC.fillRect(x, y, 1, 1);
      }
    }
  }
  return {
    map: finalizeTexture(cCol, repeatX, repeatY, aniso, true),
    bumpMap: finalizeTexture(cBmp, repeatX, repeatY, aniso, false),
  };
}

function createSkyCloudTexture(aniso: number): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 128);
  ctx.clearRect(0, 0, 256, 128);
  for (let i = 0; i < 42; i++) {
    const cx = hash01(i * 3.17) * 256;
    const cy = 22 + hash01(i * 5.41) * 76;
    const rx = 24 + hash01(i * 7.13) * 44;
    const ry = 8 + hash01(i * 9.07) * 16;
    const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, rx);
    grad.addColorStop(0, 'rgba(180,205,240,0.42)');
    grad.addColorStop(0.55, 'rgba(120,150,200,0.18)');
    grad.addColorStop(1, 'rgba(80,110,160,0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  return finalizeTexture(canvas, 3, 1, aniso, true);
}

function createNocturnalBuildingFacadeTextures(aniso: number): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  // 512x512 Leblon / Ipanema residential high-rise facade (SRGBColorSpace):
  // Readable concrete/plaster (#686d75 base modulated by per-building tint to #4e5259 / #5c5750 / #444b54),
  // horizontal balcony slabs, vertical pilasters, lit ground-floor pilotis/lobby, proportional windows!
  const size = 512;
  const { canvas: cDiff, ctx: ctxD } = makeCanvas(size, size);
  const { canvas: cEm, ctx: ctxE } = makeCanvas(size, size);

  ctxD.fillStyle = '#6c7078';
  ctxD.fillRect(0, 0, size, size);
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 0, size, size);

  // Subtle architectural plaster texture noise
  for (let i = 0; i < 1600; i++) {
    const x = hash01(i * 1.9 + 5) * size;
    const y = hash01(i * 3.7 + 11) * size;
    ctxD.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(24,28,34,0.06)';
    ctxD.fillRect(x, y, 4, 4);
  }

  // Vertical structural pilasters separating apartment bays (4 bays across width)
  for (let bay = 0; bay <= 4; bay++) {
    const px = bay * 128;
    ctxD.fillStyle = '#7e838c';
    ctxD.fillRect(px - 6, 0, 12, size);
    ctxD.fillStyle = '#474c54';
    ctxD.fillRect(px + 6, 0, 4, size);
  }

  // 10 residential stories (rows 0..9, top 86% of facade) + lit ground-floor pilotis (bottom 14%)
  const pilotisTopY = 440;
  const floors = 10;
  const floorH = pilotisTopY / floors; // 44 px per story

  for (let row = 0; row < floors; row++) {
    const yTop = Math.floor(row * floorH);

    // Concrete horizontal balcony slab & shadow overhang
    ctxD.fillStyle = '#8b9099';
    ctxD.fillRect(0, yTop, size, 6);
    ctxD.fillStyle = '#3d424b';
    ctxD.fillRect(0, yTop + 6, size, 4);

    // Glass/aluminum balcony railing band
    ctxD.fillStyle = '#535964';
    ctxD.fillRect(0, yTop + floorH - 10, size, 8);
    ctxD.fillStyle = '#777e88';
    ctxD.fillRect(0, yTop + floorH - 11, size, 2);

    // 8 proportional apartment windows (2 per bay)
    for (let col = 0; col < 8; col++) {
      const bay = Math.floor(col / 2);
      const sub = col % 2;
      const wx = bay * 128 + 16 + sub * 52;
      const wy = yTop + 12;
      const ww = 42;
      const wh = 20;

      // Recessed dark window frame & glass
      ctxD.fillStyle = '#1e242e';
      ctxD.fillRect(wx, wy, ww, wh);
      ctxD.strokeStyle = '#7b808a';
      ctxD.lineWidth = 1.5;
      ctxD.strokeRect(wx, wy, ww, wh);

      // Center mullion
      ctxD.fillStyle = '#474d56';
      ctxD.fillRect(wx + ww * 0.5 - 1, wy, 2, wh);

      const litRoll = hash01(row * 23.7 + col * 41.3 + 3.1);
      if (litRoll > 0.58) {
        // Warm residential interior glow (#ffd38a) with subtle blind/curtain shading
        const isCool = hash01(row * 7.3 + col * 19.1) > 0.84;
        const winCol = isCool ? '#d8e9ff' : '#ffd38a';
        ctxD.fillStyle = isCool ? '#8fa8c2' : '#b89a67';
        ctxD.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        ctxE.fillStyle = winCol;
        ctxE.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        // Subtle curtain divider so window never looks like a flat neon rectangle
        ctxE.fillStyle = 'rgba(0, 0, 0, 0.28)';
        ctxE.fillRect(wx + ww * 0.5 - 2, wy + 2, 4, wh - 4);
      } else {
        // Unlit nocturnal sky reflection on glass
        ctxD.fillStyle = '#283242';
        ctxD.fillRect(wx + 2, wy + 2, ww - 4, Math.floor((wh - 4) * 0.45));
      }
    }
  }

  // Ground-floor Leblon/Ipanema pilotis & illuminated portaria lobby (bottom 72 px)
  ctxD.fillStyle = '#454a52';
  ctxD.fillRect(0, pilotisTopY, size, size - pilotisTopY);
  ctxD.fillStyle = '#8b9099';
  ctxD.fillRect(0, pilotisTopY, size, 8);
  for (let bay = 0; bay < 4; bay++) {
    const bx = bay * 128 + 14;
    ctxD.fillStyle = '#262b33';
    ctxD.fillRect(bx, pilotisTopY + 14, 100, 48);
    // Warm lobby glass & recessed ceiling downlight
    ctxE.fillStyle = bay % 2 === 0 ? '#ffd38a' : '#d6b47c';
    ctxE.fillRect(bx + 8, pilotisTopY + 18, 84, 34);
    ctxD.fillStyle = '#8c7a5c';
    ctxD.fillRect(bx + 8, pilotisTopY + 18, 84, 34);
  }

  return {
    map: finalizeTexture(cDiff, 1, 1, aniso, true),
    emissiveMap: finalizeTexture(cEm, 1, 1, aniso, true),
  };
}

/**
 * 1024x1024 Single-Material Architectural Atlas for 4 real Carioca Ipanema/Leblon typologies:
 *   1 = Residencial Ipanema/Leblon (light stucco/travertine + dark polished granite plinth + warm glazed lobby)
 *   2 = Hotel da Orla (Fasano / Praia Ipanema / Mar Ipanema: light stone + dark bronze glass + double-height travertine lobby)
 *   3 = Modernista Carioca (gray-beige granite panels + vertical brises + dark basalt podium)
 *   4 = Clássico Residencial de Charme (warm stucco/terracotta + shuttered windows + rustic stone plinth)
 *
 * STRICT 4-REGION UV ATLAS (ZERO material arrays, ZERO giant flat cream ground rectangle, ZERO roof windows!):
 *   - canvasY ∈ [0, 148]   (v ∈ [0.855, 1.000]), u ∈ [0.50, 1.00]: Windowless matte concrete roof/parapet/water-tank (+ T2 rooftop accent strip)
 *   - canvasY ∈ [0, 148]   (v ∈ [0.855, 1.000]), u ∈ [0.00, 0.50]: Balcony slab fascia (top half) + tinted glass railing & warm marquee soffit (lower half)
 *   - canvasY ∈ [160, 816] (v ∈ [0.203, 0.844]), u ∈ [0.00, 1.00]: Upper architectural facade stories
 *   - canvasY ∈ [824, 1024](v ∈ [0.000, 0.195]), u ∈ [0.00, 1.00]: Ground-floor granite plinth, stone pilasters & glazed portaria/lobby
 */
function createCariocaOrlaFacadeTextures(
  typology: 1 | 2 | 3 | 4,
  aniso: number
): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const size = 1024;
  const { canvas: cDiff, ctx: ctxD } = makeCanvas(size, size);
  const { canvas: cEm, ctx: ctxE } = makeCanvas(size, size);
  const seedBase = typology * 37.3 + 11.7;

  // --------------------------------------------------------------------------
  // REGION 1: ROOF / PARAPET / WATER TANK (u ∈ [0.50, 1.0], canvasY ∈ [0, 152])
  // Strictly windowless matte concrete #5b5f66, dim cool emissive #13161b!
  // --------------------------------------------------------------------------
  ctxD.fillStyle = '#5b5f66';
  ctxD.fillRect(512, 0, 512, 156);
  ctxE.fillStyle = '#13161b';
  ctxE.fillRect(512, 0, 512, 156);
  // Subtle roof membrane joints & mineral aggregate
  ctxD.strokeStyle = 'rgba(34, 38, 44, 0.35)';
  ctxD.lineWidth = 2;
  for (let gx = 560; gx < 1024; gx += 64) {
    ctxD.beginPath();
    ctxD.moveTo(gx, 0);
    ctxD.lineTo(gx, 156);
    ctxD.stroke();
  }
  for (let i = 0; i < 650; i++) {
    const rx = 516 + hash01(i * 3.1 + seedBase) * 504;
    const ry = 4 + hash01(i * 5.7 + seedBase) * 144;
    ctxD.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(20,23,28,0.065)';
    ctxD.fillRect(rx, ry, 6, 4);
  }
  // Dedicated Hotel T2 rooftop terrace/pool parapet warm accent band (canvasY ∈ [6, 44], u ∈ [0.52, 0.98])
  if (typology === 2) {
    ctxD.fillStyle = '#cfc7b9';
    ctxD.fillRect(520, 6, 496, 38);
    ctxD.fillStyle = '#4f99a8'; // subtle rooftop pool deck reflection hint
    ctxD.fillRect(540, 14, 180, 18);
    ctxE.fillStyle = '#524432';
    ctxE.fillRect(520, 6, 496, 38);
    ctxE.fillStyle = '#c8a66e'; // subtle warm architectural rooftop terrace glow
    ctxE.fillRect(740, 14, 248, 18);
    ctxE.fillStyle = '#48889c';
    ctxE.fillRect(540, 14, 180, 18);
  }

  // --------------------------------------------------------------------------
  // REGION 2: BALCONY SLABS, GLASS RAILINGS & MARQUEE SOFFIT (u ∈ [0, 0.50], canvasY ∈ [0, 152])
  // --------------------------------------------------------------------------
  // Top sub-band (canvasY ∈ [0, 74]): crisp architectural concrete balcony slab edge & cornice
  ctxD.fillStyle = typology === 2 ? '#d8d2c6' : typology === 3 ? '#b8bdc4' : typology === 4 ? '#dcd0be' : '#d2cdc4';
  ctxD.fillRect(0, 0, 512, 74);
  ctxD.fillStyle = 'rgba(42, 46, 54, 0.28)';
  ctxD.fillRect(0, 58, 512, 16);
  ctxE.fillStyle = '#252930';
  ctxE.fillRect(0, 0, 512, 74);

  // Lower-left sub-band (u ∈ [0, 0.25], canvasY ∈ [74, 154]): tinted glass/aluminum balcony railing
  ctxD.fillStyle = typology === 2 ? '#29323d' : '#3b4856';
  ctxD.fillRect(0, 74, 256, 80);
  ctxD.fillStyle = typology === 2 ? '#8f7d64' : '#c6cbd2'; // top anodized handrail
  ctxD.fillRect(0, 74, 256, 10);
  for (let px = 16; px < 256; px += 32) {
    ctxD.fillStyle = 'rgba(210, 218, 228, 0.35)';
    ctxD.fillRect(px, 84, 3, 70);
  }
  ctxE.fillStyle = '#1c242e';
  ctxE.fillRect(0, 74, 256, 80);

  // Lower-right sub-band (u ∈ [0.25, 0.50], canvasY ∈ [74, 154]): warm architectural entrance marquee soffit
  ctxD.fillStyle = '#c8bfa9';
  ctxD.fillRect(256, 74, 256, 80);
  ctxE.fillStyle = typology === 2 ? '#ffcf86' : '#e6bf82';
  ctxE.fillRect(268, 86, 232, 56);
  // Subtle recessed downlight spots in marquee ceiling
  for (let lx = 290; lx <= 480; lx += 46) {
    ctxE.fillStyle = '#fff1cc';
    ctxE.beginPath();
    ctxE.arc(lx, 114, 10, 0, Math.PI * 2);
    ctxE.fill();
  }

  // --------------------------------------------------------------------------
  // REGION 3: UPPER FACADE STORIES (canvasY ∈ [160, 816], u ∈ [0, 1])
  // --------------------------------------------------------------------------
  const facY0 = 158;
  const facY1 = 818;
  const facH = facY1 - facY0; // 660 px

  const baseWall =
    typology === 1 ? '#d0cbc2' : typology === 2 ? '#dbd4c8' : typology === 3 ? '#b9bec4' : '#d6c6b3';
  const slabLight =
    typology === 1 ? '#e2ddd4' : typology === 2 ? '#e6e0d6' : typology === 3 ? '#ced2d8' : '#e4d6c4';
  const slabShadow =
    typology === 1 ? '#7d7870' : typology === 2 ? '#6e685e' : typology === 3 ? '#666c75' : '#857463';
  const pilasterCol =
    typology === 1 ? '#dcd7ce' : typology === 2 ? '#d2cabd' : typology === 3 ? '#c5c9cf' : '#dfcfbc';

  ctxD.fillStyle = baseWall;
  ctxD.fillRect(0, facY0, size, facH);
  ctxE.fillStyle =
    typology === 1 ? '#292c34' : typology === 2 ? '#2c2928' : typology === 3 ? '#242933' : '#2c272b';
  ctxE.fillRect(0, facY0, size, facH);

  // Fine architectural stucco/granite micro-texture
  for (let i = 0; i < 2400; i++) {
    const x = hash01(i * 2.1 + seedBase) * size;
    const y = facY0 + hash01(i * 3.9 + seedBase) * facH;
    ctxD.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(48,52,60,0.055)';
    ctxD.fillRect(x, y, 5, 5);
  }

  if (typology === 1) {
    // T1: Residencial Ipanema/Leblon — wide sliding balcony glass doors, crisp floor slabs & pilasters
    const bays = 4;
    const bayW = size / bays; // 256 px
    for (let b = 0; b <= bays; b++) {
      const px = b * bayW;
      ctxD.fillStyle = pilasterCol;
      ctxD.fillRect(px - 10, facY0, 20, facH);
      ctxD.fillStyle = slabShadow;
      ctxD.fillRect(px + 10, facY0, 5, facH);
    }
    const floors = 10;
    const fH = facH / floors; // 66 px
    for (let r = 0; r < floors; r++) {
      const yTop = Math.floor(facY0 + r * fH);
      ctxD.fillStyle = slabLight;
      ctxD.fillRect(0, yTop, size, 9);
      ctxD.fillStyle = slabShadow;
      ctxD.fillRect(0, yTop + 9, size, 5);
      ctxE.fillStyle = '#343840';
      ctxE.fillRect(0, yTop, size, 6);

      // Subtle interior balcony guardrail line
      ctxD.fillStyle = '#6c7785';
      ctxD.fillRect(0, yTop + fH - 14, size, 11);
      ctxD.fillStyle = '#dde2e8';
      ctxD.fillRect(0, yTop + fH - 15, size, 3);

      for (let c = 0; c < 8; c++) {
        const bay = Math.floor(c / 2);
        const sub = c % 2;
        const wx = bay * 256 + 22 + sub * 112;
        const wy = yTop + 17;
        const ww = 96;
        const wh = 34;

        ctxD.fillStyle = '#263240';
        ctxD.fillRect(wx, wy, ww, wh);
        ctxD.strokeStyle = '#adb4bc';
        ctxD.lineWidth = 2;
        ctxD.strokeRect(wx, wy, ww, wh);
        ctxD.fillStyle = '#737c88';
        ctxD.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);

        const lit = hash01(r * 29.3 + c * 47.1 + seedBase);
        if (lit > 0.70) {
          const emCol = lit > 0.86 ? '#ffebc4' : '#ffd894';
          ctxD.fillStyle = '#dbc294';
          ctxD.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
          ctxE.fillStyle = emCol;
          ctxE.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
          ctxE.fillStyle = 'rgba(28, 24, 20, 0.25)';
          ctxE.fillRect(wx + ww * 0.5 - 3, wy + 3, 6, wh - 6);
        } else {
          ctxD.fillStyle = '#394a5e';
          ctxD.fillRect(wx + 3, wy + 3, ww - 6, 14);
          ctxE.fillStyle = '#18212c';
          ctxE.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
        }
      }
    }
  } else if (typology === 2) {
    // T2: Hotel da Orla (Fasano / Praia Ipanema) — light stone fins + deep bronze glass suites (~38% warm gold lit)
    const bays = 6;
    const bayW = size / bays; // ~170.6 px
    for (let b = 0; b <= bays; b++) {
      const px = Math.round(b * bayW);
      ctxD.fillStyle = '#d4cbbd';
      ctxD.fillRect(px - 14, facY0, 28, facH);
      ctxD.fillStyle = '#5c544a';
      ctxD.fillRect(px + 14, facY0, 6, facH);
      // Warm architectural wall-wash glow on hotel stone fins
      ctxE.fillStyle = '#3b3328';
      ctxE.fillRect(px - 10, facY0, 20, facH);
    }
    const floors = 11;
    const fH = facH / floors; // 60 px
    for (let r = 0; r < floors; r++) {
      const yTop = Math.floor(facY0 + r * fH);
      ctxD.fillStyle = '#dfd8cc';
      ctxD.fillRect(0, yTop, size, 8);
      ctxD.fillStyle = '#5a534a';
      ctxD.fillRect(0, yTop + 8, size, 6);

      for (let b = 0; b < bays; b++) {
        const wx = Math.round(b * bayW + 18);
        const wy = yTop + 14;
        const ww = Math.round(bayW - 36);
        const wh = Math.round(fH - 18);

        // Deep bronze tinted floor-to-ceiling hotel glass
        ctxD.fillStyle = '#1e252e';
        ctxD.fillRect(wx, wy, ww, wh);
        ctxD.strokeStyle = '#6c5c48'; // bronze anodized mullion
        ctxD.lineWidth = 3;
        ctxD.strokeRect(wx, wy, ww, wh);
        ctxD.fillStyle = '#524637';
        ctxD.fillRect(wx + Math.round(ww * 0.34), wy, 3, wh);
        ctxD.fillRect(wx + Math.round(ww * 0.67), wy, 3, wh);

        const lit = hash01(r * 33.1 + b * 61.7 + seedBase);
        if (lit > 0.62) {
          const warmLux = lit > 0.82 ? '#ffe5b4' : '#ffcf82';
          ctxD.fillStyle = '#d8bc8e';
          ctxD.fillRect(wx + 4, wy + 4, ww - 8, wh - 8);
          ctxE.fillStyle = warmLux;
          ctxE.fillRect(wx + 4, wy + 4, ww - 8, wh - 8);
          // Subtle curtain drapery shadow on suite edges
          ctxE.fillStyle = 'rgba(42, 32, 22, 0.35)';
          ctxE.fillRect(wx + 4, wy + 4, 14, wh - 8);
          ctxE.fillRect(wx + ww - 18, wy + 4, 14, wh - 8);
        } else {
          ctxD.fillStyle = '#2d3948';
          ctxD.fillRect(wx + 4, wy + 4, ww - 8, Math.round(wh * 0.42));
          ctxE.fillStyle = '#1a2028';
          ctxE.fillRect(wx + 4, wy + 4, ww - 8, wh - 8);
        }
      }
    }
  } else if (typology === 3) {
    // T3: Modernista Carioca — granite ashlar cladding + bold vertical/horizontal brise-soleil
    ctxD.strokeStyle = 'rgba(72, 78, 86, 0.30)';
    ctxD.lineWidth = 2;
    for (let gx = 0; gx < size; gx += 64) {
      ctxD.beginPath();
      ctxD.moveTo(gx, facY0);
      ctxD.lineTo(gx, facY1);
      ctxD.stroke();
    }
    const cols = 6;
    const colW = size / cols;
    for (let c = 0; c <= cols; c++) {
      const px = Math.round(c * colW);
      ctxD.fillStyle = pilasterCol;
      ctxD.fillRect(px - 13, facY0, 26, facH);
      ctxD.fillStyle = slabShadow;
      ctxD.fillRect(px + 13, facY0, 6, facH);
    }
    const floors = 9;
    const fH = facH / floors; // ~73.3 px
    for (let r = 0; r < floors; r++) {
      const yTop = Math.floor(facY0 + r * fH);
      ctxD.fillStyle = slabLight;
      ctxD.fillRect(0, yTop, size, 10);
      ctxD.fillStyle = slabShadow;
      ctxD.fillRect(0, yTop + 10, size, 5);
      ctxE.fillStyle = '#2c333e';
      ctxE.fillRect(0, yTop, size, 6);

      for (let c = 0; c < cols; c++) {
        const wx = Math.round(c * colW + 20);
        const wy = yTop + 18;
        const ww = Math.round(colW - 40);
        const wh = 42;

        ctxD.fillStyle = '#242e3b';
        ctxD.fillRect(wx, wy, ww, wh);
        ctxD.strokeStyle = '#8b939e';
        ctxD.lineWidth = 2;
        ctxD.strokeRect(wx, wy, ww, wh);

        const lit = hash01(r * 37.7 + c * 53.3 + seedBase);
        if (lit > 0.74) {
          const wWhite = hash01(r * 13.1 + c * 23.7 + seedBase) > 0.45;
          ctxD.fillStyle = wWhite ? '#e0d6c2' : '#d8ba8a';
          ctxD.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
          ctxE.fillStyle = wWhite ? '#fff0d0' : '#ffcf80';
          ctxE.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
        } else {
          ctxD.fillStyle = '#364456';
          ctxD.fillRect(wx + 3, wy + 3, ww - 6, 16);
          ctxE.fillStyle = '#171f2a';
          ctxE.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
        }

        // Signature modernist vertical & horizontal brise-soleil louvers
        ctxD.fillStyle = '#828993';
        for (let bx = wx + 10; bx < wx + ww - 8; bx += 16) {
          ctxD.fillRect(bx, wy + 2, 3, wh - 4);
        }
        ctxD.fillRect(wx + 2, wy + 8, ww - 4, 3);
        ctxD.fillRect(wx + 2, wy + 18, ww - 4, 3);
        ctxE.fillStyle = 'rgba(20, 24, 30, 0.48)';
        ctxE.fillRect(wx + 2, wy + 8, ww - 4, 3);
        ctxE.fillRect(wx + 2, wy + 18, ww - 4, 3);
      }
    }
  } else {
    // T4: Clássico Residencial de Charme — warm cream/terracotta stucco, horizontal moldings, narrow shuttered windows
    const floors = 9;
    const fH = facH / floors; // ~73.3 px
    for (let r = 0; r < floors; r++) {
      const yTop = Math.floor(facY0 + r * fH);
      // Decorative classic horizontal cornice band
      ctxD.fillStyle = '#e7dac9';
      ctxD.fillRect(0, yTop, size, 8);
      ctxD.fillStyle = '#927e6b';
      ctxD.fillRect(0, yTop + 8, size, 4);
      ctxE.fillStyle = '#362e2c';
      ctxE.fillRect(0, yTop, size, 5);

      const cols = 8;
      const colW = size / cols; // 128 px
      for (let c = 0; c < cols; c++) {
        const cx = Math.round(c * colW + colW * 0.5);
        const ww = 54;
        const wh = 44;
        const wx = cx - ww * 0.5;
        const wy = yTop + 18;

        // Flanking classic Carioca slatted shutters (venezianas)
        ctxD.fillStyle = '#586762';
        ctxD.fillRect(wx - 15, wy, 13, wh);
        ctxD.fillRect(wx + ww + 2, wy, 13, wh);
        ctxD.fillStyle = 'rgba(24, 30, 28, 0.35)';
        for (let sy = wy + 4; sy < wy + wh - 2; sy += 6) {
          ctxD.fillRect(wx - 14, sy, 11, 2);
          ctxD.fillRect(wx + ww + 3, sy, 11, 2);
        }

        // Tall classic framed window
        ctxD.fillStyle = '#2d333c';
        ctxD.fillRect(wx, wy, ww, wh);
        ctxD.strokeStyle = '#ebe1d2';
        ctxD.lineWidth = 3;
        ctxD.strokeRect(wx, wy, ww, wh);

        const lit = hash01(r * 31.1 + c * 41.9 + seedBase);
        if (lit > 0.66) {
          const emCol = lit > 0.84 ? '#ffebc2' : '#ffd894';
          ctxD.fillStyle = '#dec49a';
          ctxD.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
          ctxE.fillStyle = emCol;
          ctxE.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
        } else {
          ctxD.fillStyle = '#3b4654';
          ctxD.fillRect(wx + 3, wy + 3, ww - 6, 18);
          ctxE.fillStyle = '#1b2029';
          ctxE.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
        }

        // Delicate iron balconette railing across lower third of window
        ctxD.fillStyle = '#262930';
        ctxD.fillRect(wx - 4, wy + wh - 15, ww + 8, 3);
        ctxD.fillRect(wx - 4, wy + wh - 3, ww + 8, 3);
        for (let rx = wx; rx <= wx + ww; rx += 9) {
          ctxD.fillRect(rx, wy + wh - 15, 2, 14);
        }
      }
    }
  }

  // --------------------------------------------------------------------------
  // REGION 4: GROUND-FLOOR GRANITE PLINTH & GLAZED PORTARIA (canvasY ∈ [824, 1024])
  // 100% replaces old giant flat cream rectangle with real Carioca granite & stone!
  // --------------------------------------------------------------------------
  const plY0 = 824;
  const plH = size - plY0; // 200 px
  const plinthBase =
    typology === 1 ? '#4a4b4f' : typology === 2 ? '#c5beb2' : typology === 3 ? '#464950' : '#635e58';
  ctxD.fillStyle = plinthBase;
  ctxD.fillRect(0, plY0, size, plH);
  ctxE.fillStyle = typology === 2 ? '#2b2824' : '#181a1f';
  ctxE.fillRect(0, plY0, size, plH);

  // Polished / textured granite ashlar stone blocks + fine mineral speckle
  ctxD.strokeStyle = 'rgba(22, 24, 28, 0.36)';
  ctxD.lineWidth = 2;
  for (let gy = plY0 + 36; gy < size; gy += 36) {
    ctxD.beginPath();
    ctxD.moveTo(0, gy);
    ctxD.lineTo(size, gy);
    ctxD.stroke();
  }
  for (let gx = 0; gx < size; gx += 64) {
    ctxD.beginPath();
    ctxD.moveTo(gx, plY0);
    ctxD.lineTo(gx, size);
    ctxD.stroke();
  }
  for (let i = 0; i < 1100; i++) {
    const sx = hash01(i * 4.3 + seedBase) * size;
    const sy = plY0 + hash01(i * 7.1 + seedBase) * plH;
    ctxD.fillStyle = i % 3 === 0 ? 'rgba(215, 220, 228, 0.14)' : 'rgba(18, 20, 24, 0.18)';
    ctxD.fillRect(sx, sy, 4, 4);
  }
  // Upper plinth stone coping band
  ctxD.fillStyle = typology === 2 ? '#dfd8cc' : '#6a6d74';
  ctxD.fillRect(0, plY0, size, 12);

  // Structural granite pilasters & refined recessed glazed portaria / hotel lobby doors
  if (typology === 2) {
    // Double-height travertine hotel reception lobby with wide bronze glass & warm amber welcome glow
    for (let b = 0; b < 4; b++) {
      const bx = b * 256 + 26;
      const bw = 204;
      const by = plY0 + 22;
      const bh = 166;
      ctxD.fillStyle = '#232830';
      ctxD.fillRect(bx - 6, by - 6, bw + 12, bh + 6);
      ctxD.fillStyle = '#c8aa7c';
      ctxD.fillRect(bx, by, bw, bh);
      ctxE.fillStyle = '#ffcf86';
      ctxE.fillRect(bx + 4, by + 4, bw - 8, bh - 8);
      // Tall bronze vertical door mullions & horizontal transom
      ctxD.fillStyle = '#3b332a';
      ctxE.fillStyle = '#2a2219';
      ctxD.fillRect(bx, by + 48, bw, 6);
      ctxE.fillRect(bx, by + 48, bw, 6);
      for (let mx = bx + 50; mx < bx + bw - 10; mx += 50) {
        ctxD.fillRect(mx, by, 5, bh);
        ctxE.fillRect(mx, by, 5, bh);
      }
    }
  } else {
    // Refined Carioca residential granite facade: dark granite piers + glazed central portaria & discreet side bays
    for (let b = 0; b < 4; b++) {
      const isMainEntry = b === 1 || b === 2;
      const bx = b * 256 + (isMainEntry ? 34 : 56);
      const bw = isMainEntry ? 188 : 144;
      const by = plY0 + (isMainEntry ? 30 : 54);
      const bh = isMainEntry ? 162 : 112;

      // Dark anodized frame around glass lobby / garage louvers
      ctxD.fillStyle = '#23272e';
      ctxD.fillRect(bx - 6, by - 6, bw + 12, bh + 6);

      if (isMainEntry) {
        // Warm recessed residential portaria with glass entrance doors & dark steel mullions
        ctxD.fillStyle = '#8b7b63';
        ctxD.fillRect(bx, by, bw, bh);
        ctxE.fillStyle = typology === 4 ? '#f2cc8f' : '#e8c488';
        ctxE.fillRect(bx + 4, by + 4, bw - 8, bh - 8);
        // Glass door reflections & vertical steel mullions
        ctxD.fillStyle = '#2d333d';
        ctxE.fillStyle = '#20242c';
        ctxD.fillRect(bx, by + 34, bw, 5);
        ctxE.fillRect(bx, by + 34, bw, 5);
        for (let mx = bx + 46; mx < bx + bw - 12; mx += 46) {
          ctxD.fillRect(mx, by, 5, bh);
          ctxE.fillRect(mx, by, 5, bh);
        }
      } else {
        // Dark granite architectural ventilation louvers / garage gate (NOT a glowing cream box!)
        ctxD.fillStyle = '#2d3138';
        ctxD.fillRect(bx, by, bw, bh);
        ctxE.fillStyle = '#14171d';
        ctxE.fillRect(bx, by, bw, bh);
        ctxD.fillStyle = '#3f454f';
        for (let ly = by + 10; ly < by + bh - 6; ly += 14) {
          ctxD.fillRect(bx + 6, ly, bw - 12, 5);
        }
      }
    }
  }

  return {
    map: finalizeTexture(cDiff, 1, 1, Math.min(4, aniso), true),
    emissiveMap: finalizeTexture(cEm, 1, 1, Math.min(4, aniso), true),
  };
}

interface BuildingMeshAcc {
  pos: number[];
  norm: number[];
  uv: number[];
  idx: number[];
}

function createBuildingMeshAcc(): BuildingMeshAcc {
  return { pos: [], norm: [], uv: [], idx: [] };
}

function pushBldgQuad(
  acc: BuildingMeshAcc,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
  dx: number, dy: number, dz: number,
  nx: number, ny: number, nz: number,
  u0: number, v0: number, u1: number, v1: number
): void {
  const base = acc.pos.length / 3;
  acc.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
  acc.norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
  acc.uv.push(u0, v0, u1, v0, u0, v1, u1, v1);
  acc.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
}

type UVRect = readonly [number, number, number, number]; // [u0, v0, u1, v1]

const UV_ROOF: UVRect = [0.52, 0.862, 0.98, 0.946];
const UV_HOTEL_CROWN: UVRect = [0.52, 0.958, 0.98, 0.990];
const UV_SLAB: UVRect = [0.02, 0.934, 0.48, 0.994];
const UV_RAIL: UVRect = [0.02, 0.858, 0.23, 0.922];
const UV_SOFFIT: UVRect = [0.27, 0.858, 0.48, 0.922];
const UV_FACADE: UVRect = [0.0, 0.205, 1.0, 0.840];
const UV_PLINTH: UVRect = [0.0, 0.005, 1.0, 0.190];

function pushBldgBox(
  acc: BuildingMeshAcc,
  x0: number, x1: number,
  y0: number, y1: number,
  z0: number, z1: number,
  sideUV: UVRect,
  topUV: UVRect = UV_ROOF,
  botUV: UVRect | null = null
): void {
  const [su0, sv0, su1, sv1] = sideUV;
  const [tu0, tv0, tu1, tv1] = topUV;
  // +Y top: (+Z) x (+X) = +Y
  pushBldgQuad(acc, x0, y1, z0, x0, y1, z1, x1, y1, z0, x1, y1, z1, 0, 1, 0, tu0, tv0, tu1, tv1);
  // -Y bottom (optional, e.g., underside of projecting balconies & glowing marquees!): (+X) x (+Z) = -Y
  if (botUV) {
    const [bu0, bv0, bu1, bv1] = botUV;
    pushBldgQuad(acc, x0, y0, z0, x1, y0, z0, x0, y0, z1, x1, y0, z1, 0, -1, 0, bu0, bv0, bu1, bv1);
  }
  // +Z face: (+X) x (+Y) = +Z
  pushBldgQuad(acc, x0, y0, z1, x1, y0, z1, x0, y1, z1, x1, y1, z1, 0, 0, 1, su0, sv0, su1, sv1);
  // -Z face: (-X) x (+Y) = -Z
  pushBldgQuad(acc, x1, y0, z0, x0, y0, z0, x1, y1, z0, x0, y1, z0, 0, 0, -1, su0, sv0, su1, sv1);
  // +X face: (-Z) x (+Y) = +X
  pushBldgQuad(acc, x1, y0, z1, x1, y0, z0, x1, y1, z1, x1, y1, z0, 1, 0, 0, su0, sv0, su1, sv1);
  // -X face (FRONT ocean-facing when rotQuarter=0): (+Z) x (+Y) = -X
  pushBldgQuad(acc, x0, y0, z0, x0, y0, z1, x0, y1, z0, x0, y1, z1, -1, 0, 0, su0, sv0, su1, sv1);
}

function finalizeBuildingGeomUint16(acc: BuildingMeshAcc): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(acc.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(acc.norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(acc.uv, 2));
  g.setIndex(new THREE.Uint16BufferAttribute(acc.idx, 1));
  g.computeBoundingSphere();
  return g;
}

/**
 * T1 — Residencial Ipanema/Leblon com Varandas 3D & Cobertura Recuada (Uint16, FrontSide CCW):
 * - Dark polished granite ground plinth (0..0.105) + forward entrance marquee (+0.08 local ≈ +1.6 m, warm lit soffit)
 * - Main shaft (0.105..0.855) + 5 tiers of physically projecting 3D front & rear balcony slabs (+0.044 ≈ +0.85 m) + glass railings
 * - Recessed penthouse (-0.12 inset ≈ -2.4 m) + perimeter terrace parapet + matte concrete water tank
 */
function createCariocaT1ResidencialVarandasGeomUint16(): THREE.BufferGeometry {
  const acc = createBuildingMeshAcc();
  // 1. Dark granite ground plinth + recessed entrance piers + forward marquee (+1.6 m on -X front)
  pushBldgBox(acc, -0.505, 0.505, 0.0, 0.105, -0.505, 0.505, UV_PLINTH, UV_SLAB);
  pushBldgBox(acc, -0.585, -0.50, 0.092, 0.112, -0.27, 0.27, UV_SLAB, UV_ROOF, UV_SOFFIT);
  pushBldgBox(acc, -0.575, -0.545, 0.0, 0.092, -0.25, -0.21, UV_PLINTH, UV_SLAB);
  pushBldgBox(acc, -0.575, -0.545, 0.0, 0.092, 0.21, 0.25, UV_PLINTH, UV_SLAB);

  // 2. Main residential tower shaft
  pushBldgBox(acc, -0.50, 0.50, 0.105, 0.855, -0.50, 0.50, UV_FACADE, UV_ROOF);

  // 3. 5 physically projecting 3D balcony slabs (+0.044 ≈ +0.85 m) & glass/aluminum railings (front -X & rear +X)
  const balcTiers = [0.22, 0.36, 0.50, 0.64, 0.78];
  for (let i = 0; i < balcTiers.length; i++) {
    const by = balcTiers[i];
    // Front (-X) projecting slab + glass railing
    pushBldgBox(acc, -0.544, -0.498, by, by + 0.016, -0.47, 0.47, UV_SLAB, UV_SLAB, UV_SLAB);
    pushBldgBox(acc, -0.544, -0.534, by + 0.016, by + 0.044, -0.47, 0.47, UV_RAIL, UV_SLAB);
    // Rear (+X) projecting balcony slab + railing
    pushBldgBox(acc, 0.498, 0.540, by, by + 0.015, -0.44, 0.44, UV_SLAB, UV_SLAB, UV_SLAB);
    pushBldgBox(acc, 0.530, 0.540, by + 0.015, by + 0.042, -0.44, 0.44, UV_RAIL, UV_SLAB);
  }

  // 4. Perimeter roof terrace parapet + recessed penthouse (-2.4 m inset) + concrete water tank
  const pt = 0.045;
  pushBldgBox(acc, -0.50, 0.50, 0.855, 0.885, 0.50 - pt, 0.50, UV_SLAB, UV_ROOF);
  pushBldgBox(acc, -0.50, 0.50, 0.855, 0.885, -0.50, -0.50 + pt, UV_SLAB, UV_ROOF);
  pushBldgBox(acc, 0.50 - pt, 0.50, 0.855, 0.885, -0.50 + pt, 0.50 - pt, UV_SLAB, UV_ROOF);
  pushBldgBox(acc, -0.50, -0.50 + pt, 0.855, 0.885, -0.50 + pt, 0.50 - pt, UV_SLAB, UV_ROOF);

  // Recessed penthouse (cobertura recuada)
  const pentUV: UVRect = [0.0, 0.205, 1.0, 0.34];
  pushBldgBox(acc, -0.37, 0.37, 0.855, 0.945, -0.37, 0.37, pentUV, UV_ROOF);
  // Rooftop matte concrete water tank & elevator core
  pushBldgBox(acc, -0.17, 0.17, 0.945, 1.00, -0.17, 0.17, UV_ROOF, UV_ROOF);
  return finalizeBuildingGeomUint16(acc);
}

/**
 * T2 — Hotel da Orla (Fasano / Praia Ipanema / Mar Ipanema style, Uint16, FrontSide CCW):
 * - Double-height travertine/granite lobby podium (0..0.135 ≈ 5.5 m) + grand projecting warm-lit drop-off marquee (+0.12 ≈ +2.4 m)
 * - Deep 3D architectural loggia grid (5 horizontal projecting slab fins x 4 full-height vertical stone fins)
 * - Rooftop terrace / pool crown parapet with warm architectural accent + recessed sky-bar pavilion
 */
function createCariocaT2HotelOrlaGeomUint16(): THREE.BufferGeometry {
  const acc = createBuildingMeshAcc();
  // 1. Double-height lobby podium + grand beachfront drop-off marquee (+2.4 m on -X) + 2 stone columns
  pushBldgBox(acc, -0.508, 0.508, 0.0, 0.135, -0.508, 0.508, UV_PLINTH, UV_SLAB);
  pushBldgBox(acc, -0.620, -0.50, 0.118, 0.145, -0.43, 0.43, UV_SLAB, UV_ROOF, UV_SOFFIT);
  pushBldgBox(acc, -0.605, -0.565, 0.0, 0.118, -0.39, -0.34, UV_PLINTH, UV_SLAB);
  pushBldgBox(acc, -0.605, -0.565, 0.0, 0.118, 0.34, 0.39, UV_PLINTH, UV_SLAB);

  // 2. Main hotel tower volume
  pushBldgBox(acc, -0.485, 0.485, 0.135, 0.920, -0.495, 0.495, UV_FACADE, UV_ROOF);

  // 3. Deep 3D balcony horizontal slab fins & vertical stone brise fins (creating recessed Fasano-style loggias!)
  const hFins = [0.26, 0.41, 0.56, 0.71, 0.86];
  for (let i = 0; i < hFins.length; i++) {
    const fy = hFins[i];
    pushBldgBox(acc, -0.535, -0.482, fy, fy + 0.016, -0.50, 0.50, UV_SLAB, UV_SLAB, UV_SLAB);
    pushBldgBox(acc, 0.482, 0.530, fy, fy + 0.015, -0.49, 0.49, UV_SLAB, UV_SLAB, UV_SLAB);
  }
  const vFinsZ = [-0.495, -0.17, 0.17, 0.495];
  for (let i = 0; i < vFinsZ.length; i++) {
    const fz = vFinsZ[i];
    pushBldgBox(acc, -0.536, -0.482, 0.135, 0.920, fz - 0.018, fz + 0.018, UV_SLAB, UV_SLAB);
    pushBldgBox(acc, 0.482, 0.530, 0.135, 0.920, fz - 0.016, fz + 0.016, UV_SLAB, UV_SLAB);
  }

  // 4. Rooftop terrace / pool deck crown + subtle glowing perimeter parapet + recessed sky lounge
  pushBldgBox(acc, -0.515, 0.515, 0.920, 0.955, -0.515, 0.515, UV_HOTEL_CROWN, UV_ROOF, UV_SLAB);
  pushBldgBox(acc, -0.32, 0.28, 0.955, 0.998, -0.30, 0.30, UV_ROOF, UV_ROOF);
  return finalizeBuildingGeomUint16(acc);
}

/**
 * T3 — Modernista Carioca com Granito, Brises e Volume Escalonado (Uint16, FrontSide CCW):
 * - Dark granite/basalt base podium (0..0.105) + wider lower block (0.105..0.36) + stepped offset tower (0.36..0.91)
 * - 5 full-height 3D vertical concrete brise-soleil ribs on front elevation + crisp slab ledges
 */
function createCariocaT3ModernistaEscalonadoGeomUint16(): THREE.BufferGeometry {
  const acc = createBuildingMeshAcc();
  // 1. Dark granite base podium + crisp modernist canopy
  pushBldgBox(acc, -0.50, 0.50, 0.0, 0.105, -0.50, 0.50, UV_PLINTH, UV_SLAB);
  pushBldgBox(acc, -0.565, -0.50, 0.092, 0.110, -0.24, 0.24, UV_SLAB, UV_ROOF, UV_SOFFIT);

  // 2. Wider lower podium stories (0.105..0.36) + cantilevered cornice slab
  const lowFacUV: UVRect = [0.0, 0.205, 1.0, 0.46];
  pushBldgBox(acc, -0.495, 0.495, 0.105, 0.355, -0.495, 0.495, lowFacUV, UV_ROOF);
  pushBldgBox(acc, -0.525, 0.520, 0.355, 0.375, -0.520, 0.520, UV_SLAB, UV_ROOF, UV_SLAB);

  // 3. Stepped, laterally shifted main tower (breaking box monotony!)
  pushBldgBox(acc, -0.465, 0.435, 0.375, 0.915, -0.485, 0.345, UV_FACADE, UV_ROOF);
  // Projecting mid & top modernist horizontal concrete slab bands
  pushBldgBox(acc, -0.505, 0.460, 0.635, 0.653, -0.500, 0.365, UV_SLAB, UV_SLAB, UV_SLAB);
  pushBldgBox(acc, -0.505, 0.460, 0.905, 0.928, -0.500, 0.365, UV_SLAB, UV_ROOF, UV_SLAB);

  // 4. 5 full-height 3D vertical modernist brise-soleil fins on front (-X)
  const briseZ = [-0.46, -0.27, -0.08, 0.11, 0.31];
  for (let i = 0; i < briseZ.length; i++) {
    const bz = briseZ[i];
    pushBldgBox(acc, -0.508, -0.462, 0.375, 0.905, bz - 0.014, bz + 0.014, UV_SLAB, UV_SLAB);
  }

  // 5. Recessed rooftop machine room / elevator core
  pushBldgBox(acc, -0.24, 0.18, 0.928, 1.00, -0.28, 0.14, UV_ROOF, UV_ROOF);
  return finalizeBuildingGeomUint16(acc);
}

/**
 * T4 — Clássico Residencial de Charme (Esquinas e Transversais, Uint16, FrontSide CCW):
 * - Rustic stone/granite plinth (0..0.125) + charming framed entrance overhang
 * - Classic warm stucco body with protruding horizontal cornice moldings & delicate 3D front/side balconettes
 * - Classic stepped crown cornice & matte concrete service penthouse
 */
function createCariocaT4ClassicoCharmeGeomUint16(): THREE.BufferGeometry {
  const acc = createBuildingMeshAcc();
  // 1. Rustic stone/granite plinth + classic entrance porch overhang
  pushBldgBox(acc, -0.505, 0.505, 0.0, 0.125, -0.505, 0.505, UV_PLINTH, UV_SLAB);
  pushBldgBox(acc, -0.558, -0.50, 0.108, 0.128, -0.19, 0.19, UV_SLAB, UV_ROOF, UV_SOFFIT);

  // 2. Classic stucco main body
  pushBldgBox(acc, -0.490, 0.490, 0.125, 0.905, -0.490, 0.490, UV_FACADE, UV_ROOF);

  // 3. Protruding horizontal classic belt-course & crown cornice moldings wrapping all 4 elevations
  pushBldgBox(acc, -0.515, 0.515, 0.122, 0.138, -0.515, 0.515, UV_SLAB, UV_SLAB, UV_SLAB);
  pushBldgBox(acc, -0.512, 0.512, 0.515, 0.530, -0.512, 0.512, UV_SLAB, UV_SLAB, UV_SLAB);
  pushBldgBox(acc, -0.525, 0.525, 0.895, 0.922, -0.525, 0.525, UV_SLAB, UV_ROOF, UV_SLAB);

  // 4. Delicate 3D front (-X) & corner-side (±Z) balconettes at 3 mid/upper tiers
  const tiers = [0.31, 0.53, 0.74];
  for (let i = 0; i < tiers.length; i++) {
    const ty = tiers[i];
    // Twin front balconettes
    pushBldgBox(acc, -0.522, -0.488, ty, ty + 0.014, -0.38, -0.08, UV_SLAB, UV_SLAB, UV_SLAB);
    pushBldgBox(acc, -0.522, -0.512, ty + 0.014, ty + 0.040, -0.38, -0.08, UV_RAIL, UV_SLAB);
    pushBldgBox(acc, -0.522, -0.488, ty, ty + 0.014, 0.08, 0.38, UV_SLAB, UV_SLAB, UV_SLAB);
    pushBldgBox(acc, -0.522, -0.512, ty + 0.014, ty + 0.040, 0.08, 0.38, UV_RAIL, UV_SLAB);
    // Corner side balconettes
    pushBldgBox(acc, -0.32, 0.08, ty, ty + 0.014, 0.488, 0.520, UV_SLAB, UV_SLAB, UV_SLAB);
    pushBldgBox(acc, -0.32, 0.08, ty, ty + 0.014, -0.520, -0.488, UV_SLAB, UV_SLAB, UV_SLAB);
  }

  // 5. Classic attic parapet & concrete rooftop penthouse
  pushBldgBox(acc, -0.22, 0.22, 0.922, 0.985, -0.22, 0.22, UV_ROOF, UV_ROOF);
  return finalizeBuildingGeomUint16(acc);
}

/**
 * 256x256 SRGBColorSpace combined atlas for rioOrlaFencesAndPlinths (1 single InstancedMesh, alphaTest: 0.5):
 * - Bottom half (canvasY ∈ [128, 256], v ∈ [0.0, 0.5]): 100% opaque speckled charcoal Carioca granite (#585a5e)
 * - Top half    (canvasY ∈ [0, 128],   v ∈ [0.5, 1.0]): Crisp dark wrought-iron pickets, rails & gate frame (alpha=0 between bars)
 */
function createOrlaFenceGraniteAtlasTexture(aniso: number): THREE.CanvasTexture {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  // Bottom half (y = 128..256): Opaque speckled charcoal Carioca granite (#585a5e)
  ctx.fillStyle = '#585a5e';
  ctx.fillRect(0, 128, size, 128);
  // Granite coping cap trim along top of stone band
  ctx.fillStyle = '#74787e';
  ctx.fillRect(0, 128, size, 10);
  ctx.fillStyle = '#3f4247';
  ctx.fillRect(0, 138, size, 3);
  // Ashlar joint lines & fine quartz/biotite granite mineral speckle
  ctx.strokeStyle = 'rgba(24, 26, 30, 0.40)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 192);
  ctx.lineTo(size, 192);
  ctx.moveTo(128, 128);
  ctx.lineTo(128, 256);
  ctx.stroke();
  for (let i = 0; i < 620; i++) {
    const sx = hash01(i * 3.7 + 19.1) * size;
    const sy = 132 + hash01(i * 6.3 + 7.4) * 122;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(205, 210, 218, 0.24)' : 'rgba(26, 28, 32, 0.34)';
    ctx.fillRect(sx, sy, 3, 3);
  }

  // Top half (y = 0..124): Dark wrought-iron fence with vertical pickets, horizontal rails & pedestrian gate frame
  const ironDark = '#1b1f26';
  const ironEdge = '#343b46';
  // Top horizontal rail, upper decorative double rail, and bottom rail
  ctx.fillStyle = ironDark;
  ctx.fillRect(0, 16, size, 8);
  ctx.fillRect(0, 32, size, 5);
  ctx.fillRect(0, 114, size, 9);
  ctx.fillStyle = ironEdge;
  ctx.fillRect(0, 16, size, 2);
  ctx.fillRect(0, 114, size, 2);

  // Crisp vertical wrought-iron pickets + spear finials every 16 px
  for (let px = 8; px < size; px += 16) {
    ctx.fillStyle = ironDark;
    ctx.fillRect(px - 2, 10, 4, 112);
    ctx.fillStyle = ironEdge;
    ctx.fillRect(px - 2, 10, 1, 112);
    // Subtle spear tip finial
    ctx.fillStyle = ironDark;
    ctx.fillRect(px - 3, 12, 6, 4);
    ctx.fillRect(px - 1, 6, 2, 6);
  }

  // Stronger vertical gate post & pedestrian gate latch plate near right quarter
  ctx.fillStyle = ironDark;
  ctx.fillRect(190, 10, 7, 113);
  ctx.fillRect(197, 62, 10, 18); // intercom/lock plate

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, aniso);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Composite 5.5 m Fence-Bay BufferGeometry (Uint16Array) for rioOrlaFencesAndPlinths:
 * - Speckled granite base wall (5.5 m along Z, 0.28 m thick along X, y ∈ [0, 0.78 m])
 * - Speckled granite pillar at z = -2.56 m (0.38 x 0.38 m, y ∈ [0, 2.15 m])
 * - Wrought-iron fence panel (y ∈ [0.78, 2.10 m], z ∈ [-2.37, +2.75 m])
 */
function createOrlaFenceBayGeometryUint16(): THREE.BufferGeometry {
  const acc = createBuildingMeshAcc();
  const granUV: UVRect = [0.02, 0.02, 0.98, 0.47];
  const ironUV: UVRect = [0.01, 0.52, 0.99, 0.99];
  // 1. Granite base wall (0..0.78 m, thickness 0.28 m along X)
  pushBldgBox(acc, -0.14, 0.14, 0.0, 0.78, -2.75, 2.75, granUV, granUV);
  // 2. Granite structural pillar (0..2.15 m, 0.38 x 0.38 m)
  pushBldgBox(acc, -0.19, 0.19, 0.0, 2.15, -2.75, -2.37, granUV, granUV);
  // 3. Thin wrought-iron picket panel (y = 0.78..2.10 m, z = -2.37..+2.75 m, alphaTest DoubleSide)
  pushBldgQuad(
    acc,
    0, 0.78, -2.37,
    0, 0.78, 2.75,
    0, 2.10, -2.37,
    0, 2.10, 2.75,
    -1, 0, 0,
    ironUV[0], ironUV[1], ironUV[2], ironUV[3]
  );
  return finalizeBuildingGeomUint16(acc);
}

/**
 * 512x512 SRGBColorSpace tropical front-garden shrub / hedge / dracaena foliage texture
 * (alphaTest: 0.5, transparent: false, dense emerald-to-olive leaves #24522d..#3e7342 + subtle blossoms).
 */
function createOrlaFrontGardenTexture(aniso: number): THREE.CanvasTexture {
  const size = 512;
  const { canvas, ctx } = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  const darkGreens = ['#183b21', '#1e4627', '#24522d', '#285a31'];
  const midGreens = ['#2a5d34', '#31683a', '#377040', '#2e6336'];
  const lightGreens = ['#3e7342', '#477e49', '#528a51', '#3b7441'];

  // 1. Dense low hedge core mass (irregular botanical bush silhouette grounded at bottom y = 496)
  for (let i = 0; i < 420; i++) {
    const seed = i * 11.3 + 5.7;
    const tX = (hash01(seed * 1.3) - 0.5) * 2; // [-1, 1]
    const tY = hash01(seed * 2.7); // [0, 1]
    const archH = Math.sqrt(Math.max(0.02, 1.0 - tX * tX * 0.85));
    const lx = 256 + tX * 212;
    const ly = 486 - tY * archH * 335;
    if (lx < 16 || lx > 496 || ly < 40 || ly > 498) continue;
    const rx = 20 + hash01(seed * 4.1) * 24;
    const ry = 10 + hash01(seed * 5.9) * 14;
    const rot = (hash01(seed * 7.3) - 0.5) * Math.PI;
    const pal = tY < 0.35 ? darkGreens : tY < 0.72 ? midGreens : lightGreens;
    ctx.fillStyle = pal[Math.floor(hash01(seed * 9.1) * pal.length)];
    ctx.beginPath();
    ctx.ellipse(lx, ly, rx, ry, rot, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Spiky tropical dracaena / bird-of-paradise / dwarf-palm fronds emerging from upper bush crown
  for (let f = 0; f < 22; f++) {
    const ang = -Math.PI * 0.88 + (f / 21) * Math.PI * 0.76 + (hash01(f * 4.7) - 0.5) * 0.14;
    const len = 155 + hash01(f * 8.3) * 110;
    const bx = 256 + (hash01(f * 3.1) - 0.5) * 150;
    const by = 370 + (hash01(f * 6.9) - 0.5) * 65;
    const tipX = bx + Math.cos(ang) * len;
    const tipY = by + Math.sin(ang) * len;
    const midX = (bx + tipX) * 0.5 + (hash01(f * 9.7) - 0.5) * 24;
    const midY = (by + tipY) * 0.5 - 18;
    ctx.strokeStyle = f % 3 === 0 ? '#477e49' : '#2e6436';
    ctx.lineWidth = 10 + (f % 4) * 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(midX, midY, tipX, tipY);
    ctx.stroke();
    // Crisp lighter central rib
    ctx.strokeStyle = '#5a9458';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(midX, midY, tipX, tipY);
    ctx.stroke();
  }

  // 3. Subtle tropical Carioca garden blossoms (bougainvillea / ixora coral & warm ivory accents)
  const bloomCols = ['#e6dcc4', '#d8826a', '#e8c27a'];
  for (let b = 0; b < 34; b++) {
    const seed = b * 17.9 + 31.3;
    const bx = 92 + hash01(seed * 1.9) * 328;
    const by = 160 + hash01(seed * 3.7) * 250;
    ctx.fillStyle = bloomCols[b % bloomCols.length];
    ctx.beginPath();
    ctx.arc(bx, by, 5 + (b % 4), 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, aniso);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Organic multi-card curved tropical hedge / shrub / dracaena cluster (Uint16Array, ZERO spheres, ZERO green cubes!):
 * 8 gently arched intersecting botanical cards (width ~2.2 m, height normalized y ∈ [0, 1.0]) grounded at y = 0.
 */
function createOrlaFrontGardenGeometryUint16(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // 6 vertical-arched radial botanical planes
  for (let k = 0; k < 6; k++) {
    const ang = (k / 6) * Math.PI + (k % 2 === 0 ? 0.12 : -0.09);
    const w = k % 2 === 0 ? 2.25 : 1.95;
    const h = k % 2 === 0 ? 1.0 : 0.88;
    const card = new THREE.PlaneGeometry(w, h, 2, 2);
    const p = card.getAttribute('position');
    for (let vi = 0; vi < p.count; vi++) {
      const px = p.getX(vi);
      const py = p.getY(vi);
      // Gentle outward botanical leaf arch along local Z
      p.setZ(vi, -0.14 * px * px + 0.12 * py);
    }
    card.translate(0, h * 0.5, 0);
    card.rotateY(ang);
    card.translate(Math.cos(ang) * 0.18, 0, Math.sin(ang) * 0.18);
    card.computeVertexNormals();
    parts.push(card);
  }
  // 2 tilted umbrella bush-crown cards so top-down aerial views show rich organic leaf volume (never thin X-lines!)
  for (let k = 0; k < 2; k++) {
    const ang = k * Math.PI * 0.5 + 0.35;
    const cap = new THREE.PlaneGeometry(2.15, 1.85, 2, 2);
    const p = cap.getAttribute('position');
    for (let vi = 0; vi < p.count; vi++) {
      const px = p.getX(vi);
      const py = p.getY(vi);
      p.setZ(vi, -0.14 * (px * px + py * py));
    }
    cap.rotateX(-Math.PI * 0.36 + k * 0.14);
    cap.rotateY(ang);
    cap.translate(0, 0.58 + k * 0.12, 0);
    cap.computeVertexNormals();
    parts.push(cap);
  }
  return mergeSimpleGeometriesUint16(parts);
}

/**
 * Iconic Canal do Jardim de Alah beach concrete portal wall texture (512x256, SRGBColorSpace):
 * White-sand concrete (#d6d2c8) emblazoned with sweeping Carioca blue wave graphics (#1d5d96 / #3d84bf).
 */
function createCanalBlueWaveWallTexture(aniso: number): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const { canvas, ctx } = makeCanvas(w, h);

  // Warm white-sand architectural concrete (#d6d2c8)
  ctx.fillStyle = '#d6d2c8';
  ctx.fillRect(0, 0, w, h);

  // Subtle concrete panel joints
  ctx.strokeStyle = 'rgba(110, 106, 98, 0.25)';
  ctx.lineWidth = 2;
  for (let x = 64; x < w; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  // Lower deep ocean blue sweeping wave band (#1d5d96)
  ctx.fillStyle = '#1d5d96';
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w; x += 8) {
    const t = (x / w) * Math.PI * 2;
    const y = h * 0.58 + Math.sin(t * 1.5 - 0.5) * 34 + Math.cos(t * 3.0) * 10;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // Mid sweeping cerulean wave ribbon (#3d84bf)
  ctx.fillStyle = '#3d84bf';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.54);
  for (let x = 0; x <= w; x += 8) {
    const t = (x / w) * Math.PI * 2;
    const y = h * 0.44 + Math.sin(t * 1.5 + 0.35) * 32;
    ctx.lineTo(x, y);
  }
  for (let x = w; x >= 0; x -= 8) {
    const t = (x / w) * Math.PI * 2;
    const y = h * 0.62 + Math.sin(t * 1.5 - 0.15) * 26;
    ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();

  // Crisp upper white-foam wave highlight arc
  ctx.strokeStyle = '#eef2f5';
  ctx.lineWidth = 7;
  ctx.beginPath();
  for (let x = 0; x <= w; x += 8) {
    const t = (x / w) * Math.PI * 2;
    const y = h * 0.41 + Math.sin(t * 1.5 + 0.35) * 30;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Concrete coping cap along top edge
  ctx.fillStyle = '#e2dfd7';
  ctx.fillRect(0, 0, w, 16);

  return finalizeTexture(canvas, 1, 1, Math.min(4, aniso), true);
}

function createHotelNacionalGlassTextures(aniso: number): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  // Iconic Oscar Niemeyer horizontal glass ribbon facade for cylindrical 34-story Hotel Nacional
  const { canvas: cDiff, ctx: ctxD } = makeCanvas(256, 256);
  const { canvas: cEm, ctx: ctxE } = makeCanvas(256, 256);

  ctxD.fillStyle = '#2c3440';
  ctxD.fillRect(0, 0, 256, 256);
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 0, 256, 256);

  const floors = 32;
  const fh = 256 / floors;
  for (let f = 0; f < floors; f++) {
    const y = Math.floor(f * fh);
    // Crisp light concrete slab ring
    ctxD.fillStyle = '#9aa3af';
    ctxD.fillRect(0, y, 256, 2);
    // Dark tinted glass curtain strip
    ctxD.fillStyle = '#1b2836';
    ctxD.fillRect(0, y + 2, 256, Math.max(2, Math.floor(fh) - 2));

    for (let seg = 0; seg < 16; seg++) {
      const r = hash01(f * 23.1 + seg * 11.7);
      if (r > 0.36) {
        const sx = seg * 16 + 2;
        ctxE.fillStyle = r > 0.72 ? '#ffe4b0' : '#cbe5ff';
        ctxE.fillRect(sx, y + 3, 12, Math.max(2, Math.floor(fh) - 3));
      }
    }
  }
  return {
    map: finalizeTexture(cDiff, 2, 1, aniso, true),
    emissiveMap: finalizeTexture(cEm, 2, 1, aniso, true),
  };
}

function createOrganicCanopyTexture(aniso: number): THREE.CanvasTexture {
  // 512x512 dense overlapping tropical figueira / Mata Atlântica leaf clusters (~68–74% opaque core,
  // ragged leaf-by-leaf alpha cutout fringe, alphaTest = 0.5, transparent = false) — ZERO thin "duster"!
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);

  const deepLeaves = ['#14321b', '#193d21', '#1e4726', '#24522c'];
  const midLeaves = ['#24542c', '#2b5f32', '#326a37', '#26582e'];
  const litLeaves = ['#38713b', '#417b42', '#346a37', '#2d6133'];

  // 1. Deep shaded interior foliage mass composed of dense overlapping leaf sub-clusters
  //    (irregular multi-lobe silhouette — NEVER a geometric circle!)
  const clusterCenters: readonly [number, number, number][] = [
    [256, 248, 128],
    [164, 260, 108],
    [348, 254, 110],
    [206, 166, 98],
    [310, 168, 100],
    [136, 326, 86],
    [376, 322, 88],
    [256, 336, 96],
    [256, 134, 82],
  ];

  // Dense core fill layer (overlapping broad dark figueira leaves for ~70% interior opacity)
  for (let c = 0; c < clusterCenters.length; c++) {
    const [cx0, cy0, maxR] = clusterCenters[c];
    for (let i = 0; i < 88; i++) {
      const seed = c * 131 + i * 7.13;
      const ang = hash01(seed * 1.7) * Math.PI * 2;
      const rad = Math.pow(hash01(seed * 3.3), 0.62) * maxR * 0.96;
      const lx = cx0 + Math.cos(ang) * rad;
      const ly = cy0 + Math.sin(ang) * rad;
      if (lx < 20 || lx > 492 || ly < 20 || ly > 488) continue;
      const rx = 20 + hash01(seed * 5.1) * 20;
      const ry = 10 + hash01(seed * 8.3) * 11;
      const rot = ang + (hash01(seed * 11.9) - 0.5) * 1.3;
      ctx.fillStyle = deepLeaves[Math.floor(hash01(seed * 13.7) * deepLeaves.length)];
      ctx.beginPath();
      ctx.ellipse(lx, ly, rx, ry, rot, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 2. Subtle woody branching interior boughs peeking between leaf masses
  ctx.strokeStyle = '#332418';
  ctx.lineWidth = 5;
  for (let b = 0; b < 6; b++) {
    const ang = -Math.PI * 0.82 + (b / 5) * Math.PI * 0.64 + (hash01(b * 9.3) - 0.5) * 0.14;
    const len = 125 + hash01(b * 4.7) * 65;
    ctx.beginPath();
    ctx.moveTo(256, 392);
    ctx.lineTo(256 + Math.cos(ang) * len * 0.52, 392 + Math.sin(ang) * len * 0.52);
    ctx.lineTo(256 + Math.cos(ang + 0.12) * len, 392 + Math.sin(ang + 0.12) * len);
    ctx.stroke();
  }

  // 3. Mid-tone layered tropical leaf fans creating rich botanical depth
  for (let c = 0; c < clusterCenters.length; c++) {
    const [cx0, cy0, maxR] = clusterCenters[c];
    for (let i = 0; i < 64; i++) {
      const seed = c * 197 + i * 9.41;
      const ang = hash01(seed * 2.1) * Math.PI * 2;
      const rad = Math.pow(hash01(seed * 4.1), 0.68) * maxR;
      const lx = cx0 + Math.cos(ang) * rad;
      const ly = cy0 + Math.sin(ang) * rad - 6;
      if (lx < 18 || lx > 494 || ly < 18 || ly > 488) continue;
      const rx = 15 + hash01(seed * 5.7) * 16;
      const ry = 7 + hash01(seed * 7.9) * 8;
      const rot = ang + (hash01(seed * 12.3) - 0.5) * 1.1;
      const palette = ly < 230 ? litLeaves : midLeaves;
      ctx.fillStyle = palette[Math.floor(hash01(seed * 15.1) * palette.length)];
      ctx.beginPath();
      ctx.ellipse(lx, ly, rx, ry, rot, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 4. Irregular outer leaf-by-leaf jagged perimeter breaking up every edge organically
  for (let i = 0; i < 140; i++) {
    const ang = (i / 140) * Math.PI * 2 + (hash01(i * 3.7) - 0.5) * 0.18;
    const lobe = 1.0 + 0.16 * Math.sin(ang * 5 + 0.4) + 0.11 * Math.cos(ang * 7 - 0.8);
    const rad = (158 + (hash01(i * 7.3) - 0.5) * 58) * lobe;
    const lx = 256 + Math.cos(ang) * rad;
    const ly = 248 + Math.sin(ang) * rad * 0.90;
    if (lx < 14 || lx > 498 || ly < 14 || ly > 496) continue;
    ctx.fillStyle = (i % 3 === 0 ? litLeaves : midLeaves)[i % 4];
    ctx.beginPath();
    ctx.ellipse(lx, ly, 15 + (i % 9), 6 + (i % 5), ang + 0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

function createOrganicPalmFrondTexture(aniso: number): THREE.CanvasTexture {
  // 512x512 curved coconut palm frond with central rachis & 28 pairs of serrated cutout leaflets
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);

  // Central tapered rachis running vertically from base (y=500) to tip (y=24)
  ctx.strokeStyle = '#385c2d';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(256, 504);
  ctx.lineTo(256, 26);
  ctx.stroke();

  const pairs = 28;
  for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1); // 0 = base, 1 = tip
    const y = 482 - t * 444;
    const envelope = Math.sin(Math.pow(t, 0.72) * Math.PI);
    const bladeLen = 42 + envelope * 195;
    const bladeW = 6.5 + envelope * 5.0;
    const droop = 16 + t * 32;

    for (const side of [-1, 1] as const) {
      const shade = i % 3 === 0 ? '#2b5e31' : i % 3 === 1 ? '#376f3a' : '#214d28';
      ctx.fillStyle = shade;
      ctx.beginPath();
      ctx.moveTo(256, y + 3);
      ctx.lineTo(256 + side * bladeLen * 0.55, y - droop * 0.35 - bladeW);
      ctx.lineTo(256 + side * bladeLen, y - droop);
      ctx.lineTo(256 + side * bladeLen * 0.55, y - droop * 0.35 + bladeW);
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

function createCetRioGreenSignTexture(
  line1: string,
  line2: string,
  isWarning: boolean,
  aniso: number
): THREE.CanvasTexture {
  // Authentic CET-Rio 1024x256 overhead highway gantry sign (#0b6639 reflective highway green + crisp white border)
  const w = 1024;
  const h = 256;
  const { canvas, ctx } = makeCanvas(w, h);
  ctx.fillStyle = '#0b6639';
  ctx.fillRect(0, 0, w, h);

  // Subtle retroreflective highway sheeting gradient
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
  grad.addColorStop(0.5, 'rgba(255, 255, 255, 0.0)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.14)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Crisp rounded white highway border (10 px)
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.roundRect(16, 16, w - 32, h - 32, 16);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (line2.length > 0) {
    ctx.fillStyle = '#ffffff';
    ctx.font = isWarning ? '800 54px Inter, Arial, sans-serif' : '800 50px Inter, Arial, sans-serif';
    ctx.fillText(line1, w * 0.5, 98);

    ctx.fillStyle = isWarning ? '#fde68a' : '#d9f2e4';
    ctx.font = '700 32px Inter, Arial, sans-serif';
    ctx.fillText(line2, w * 0.5, 178);
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 54px Inter, Arial, sans-serif';
    ctx.fillText(line1, w * 0.5, h * 0.52);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

function createLampLightPoolTexture(aniso: number): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);
  const g = ctx.createRadialGradient(size * 0.5, size * 0.5, 4, size * 0.5, size * 0.5, size * 0.5);
  g.addColorStop(0.0, 'rgba(255, 232, 190, 0.95)');
  g.addColorStop(0.35, 'rgba(255, 214, 154, 0.52)');
  g.addColorStop(0.72, 'rgba(255, 196, 128, 0.14)');
  g.addColorStop(1.0, 'rgba(255, 196, 128, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

function createBannerTexture(
  title: string,
  subtitle: string,
  accentHex: string,
  aniso: number
): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 64);
  ctx.fillStyle = '#0d1524';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 256, 7);
  ctx.fillRect(0, 57, 256, 7);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 21px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, 128, 32);
  ctx.fillStyle = accentHex;
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText(subtitle, 128, 50);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// GEOMETRY HELPERS (100% UINT16ARRAY, FRONTSIDE CCW, ZERO ALLOC IN RENDER)
// ============================================================================

function buildStripIndicesUint16(rings: number, cols: number): Uint16Array {
  const segs = rings - 1;
  const idx = new Uint16Array(segs * (cols - 1) * 6);
  let p = 0;
  for (let i = 0; i < segs; i++) {
    const r0 = i * cols;
    const r1 = r0 + cols;
    for (let k = 0; k < cols - 1; k++) {
      const a0 = r0 + k;
      const b0 = a0 + 1;
      const a1 = r1 + k;
      const b1 = a1 + 1;
      // FrontSide CCW upward: (a0, b0, a1) & (b0, b1, a1) => R × T = +Y
      idx[p++] = a0;
      idx[p++] = b0;
      idx[p++] = a1;
      idx[p++] = b0;
      idx[p++] = b1;
      idx[p++] = a1;
    }
  }
  return idx;
}

function writeFrameVertex(
  pos: Float32Array,
  norm: Float32Array,
  vIdx: number,
  f: RioSplineFrame,
  lat: number,
  yOff: number,
  nx: number,
  ny: number,
  nz: number
): void {
  const p = vIdx * 3;
  pos[p] = f.posX + f.rightX * lat + f.upX * yOff;
  pos[p + 1] = f.posY + f.rightY * lat + f.upY * yOff;
  pos[p + 2] = f.posZ + f.rightZ * lat + f.upZ * yOff;
  norm[p] = nx;
  norm[p + 1] = ny;
  norm[p + 2] = nz;
}

function mergeSimpleGeometriesUint16(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIdx = 0;
  let hasUv = true;
  let hasColor = true;
  for (let i = 0; i < geoms.length; i++) {
    const g = geoms[i];
    const p = g.getAttribute('position');
    if (!p) continue;
    totalVerts += p.count;
    if (!g.getAttribute('uv')) hasUv = false;
    if (!g.getAttribute('color')) hasColor = false;
    const ix = g.getIndex();
    totalIdx += ix ? ix.count : p.count;
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = hasUv ? new Float32Array(totalVerts * 2) : null;
  const col = hasColor ? new Float32Array(totalVerts * 3) : null;
  const idx = new Uint16Array(totalIdx);

  let vOff = 0;
  let iOff = 0;
  for (let i = 0; i < geoms.length; i++) {
    const g = geoms[i];
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const u = hasUv ? g.getAttribute('uv') : null;
    const c = hasColor ? g.getAttribute('color') : null;
    const count = p.count;

    for (let k = 0; k < count; k++) {
      const dst3 = (vOff + k) * 3;
      pos[dst3] = p.getX(k);
      pos[dst3 + 1] = p.getY(k);
      pos[dst3 + 2] = p.getZ(k);
      norm[dst3] = n.getX(k);
      norm[dst3 + 1] = n.getY(k);
      norm[dst3 + 2] = n.getZ(k);
      if (uv && u) {
        const dst2 = (vOff + k) * 2;
        uv[dst2] = u.getX(k);
        uv[dst2 + 1] = u.getY(k);
      }
      if (col && c) {
        col[dst3] = c.getX(k);
        col[dst3 + 1] = c.getY(k);
        col[dst3 + 2] = c.getZ(k);
      }
    }

    const ix = g.getIndex();
    if (ix) {
      for (let k = 0; k < ix.count; k++) {
        idx[iOff++] = ix.getX(k) + vOff;
      }
    } else {
      for (let k = 0; k < count; k++) {
        idx[iOff++] = vOff + k;
      }
    }
    vOff += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  if (uv) merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
  merged.setIndex(new THREE.BufferAttribute(idx, 1));
  merged.computeBoundingSphere();
  return merged;
}

function paintGeomSolidColor(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const col = new THREE.Color(hex);
  const arr = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    arr[i * 3] = col.r;
    arr[i * 3 + 1] = col.g;
    arr[i * 3 + 2] = col.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

function headingYawFromFrame(f: RioSplineFrame): number {
  return Math.atan2(-f.tangentX, -f.tangentZ);
}

/**
 * Builds an organic rounded Carioca coastal granite dome / monolith geometry (Uint16, FrontSide CCW):
 * - Enforces radialSegs >= 18 and heightRings >= 8 (ZERO pointed cones/pyramids!)
 * - Rounded upper dome profile: yNorm = Math.pow(Math.cos(sParam * Math.PI * 0.5), 0.72) (dY/dr = 0 at summit!)
 * - Smooth low-frequency trigonometric silhouette harmonics in (x, z) + smooth computeVertexNormals()
 * - Includes clean cylindrical UVs for Carioca Gnaisse texture + bump mapping.
 */
function buildOrganicGraniteDomeGeometry(
  baseX: number,
  baseY: number,
  baseZ: number,
  radX: number,
  radZ: number,
  summitY: number,
  tabletopRatio: number,
  seed: number,
  rockColorHex: number,
  peakColorHex: number,
  radialSegsIn = 24,
  heightRingsIn = 12,
  islandCapVegetation = false
): THREE.BufferGeometry {
  const radialSegs = Math.max(18, radialSegsIn);
  const heightRings = Math.max(8, heightRingsIn);
  const totalHeight = summitY - baseY;
  const cols = radialSegs + 1;
  const rings = heightRings + 1;
  const vCount = rings * cols;
  const pos = new Float32Array(vCount * 3);
  const col = new Float32Array(vCount * 3);
  const uv = new Float32Array(vCount * 2);

  const cBase = new THREE.Color(rockColorHex);
  const cMid = new THREE.Color(rockColorHex).offsetHSL(0, 0, 0.05);
  const cTop = new THREE.Color(peakColorHex);
  const cFoliage = new THREE.Color(islandCapVegetation ? 0x4f554c : 0x3b4b3e);
  const cTmp = new THREE.Color();

  for (let ri = 0; ri < rings; ri++) {
    const t = ri / heightRings; // 0 = buried base -> 1 = rounded summit
    const tFromCenter = 1.0 - t; // 0 = center/summit -> 1 = outer rim/base
    let radiusMult: number;
    let wy: number;

    if (tabletopRatio > 0) {
      // Pedra da Gávea monumental flat-topped monolith with smooth rounded bevel shoulder
      if (t < 0.76) {
        const u = t / 0.76;
        radiusMult = 1.0 - 0.58 * Math.pow(u, 0.88);
        wy = baseY + totalHeight * (0.86 * Math.pow(u, 0.90));
      } else if (t < 0.92) {
        const u = (t - 0.76) / 0.16;
        radiusMult = 0.42 * (1 - 0.12 * smoothstep(0, 1, u));
        wy = baseY + totalHeight * (0.86 + 0.135 * Math.sin(u * Math.PI * 0.5));
      } else {
        const u = (t - 0.92) / 0.08;
        radiusMult = 0.37 * Math.cos(u * Math.PI * 0.5);
        wy = summitY - 1.5 * (1 - Math.sin(u * Math.PI * 0.5));
      }
    } else if (islandCapVegetation) {
      // Exact coastal island rounded granite dome profile:
      // y(t) = yBase + H * Math.pow(Math.cos(t * Math.PI * 0.5), 0.65) (t ∈ [0, 1] from center to rim)
      const yNorm = Math.pow(Math.max(0, Math.cos(tFromCenter * Math.PI * 0.5)), 0.65);
      radiusMult = Math.sin(tFromCenter * Math.PI * 0.5);
      wy = baseY + totalHeight * yNorm;
    } else {
      // Rounded Carioca granite mountain dome profile: yNorm = cos(sParam * pi/2)^0.72 (ZERO sharp tip!)
      const yNorm = Math.pow(Math.max(0, Math.cos(tFromCenter * Math.PI * 0.5)), 0.72);
      radiusMult = Math.pow(Math.max(0, Math.sin(tFromCenter * Math.PI * 0.5)), 0.85);
      wy = baseY + totalHeight * yNorm;
    }

    for (let ci = 0; ci < cols; ci++) {
      const ang = (ci / radialSegs) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      // Smooth low-frequency organic granite contour (ZERO spiky noise or sharp ridges!)
      const rib = islandCapVegetation
        ? 1.0 + 0.16 * Math.sin(2.0 * ang + seed) + 0.09 * Math.cos(3.0 * ang - seed)
        : 1.0 +
          0.13 * Math.sin(ang * 2 + seed) +
          0.08 * Math.cos(ang * 3 - seed * 1.4) +
          0.045 * Math.sin(ang * 5 + seed * 0.75);
      // Gentle smooth dome crown undulation (vanishes at pole t=1 so apex is watertight & smooth!)
      const poleFade = Math.sin(t * Math.PI);
      const yOrganic = islandCapVegetation
        ? 0
        : poleFade *
          totalHeight *
          (0.024 * Math.sin(ang * 2 + seed * 1.3) + 0.014 * Math.cos(ang * 3 - seed * 0.9));

      const rx = radX * radiusMult * rib;
      const rz = radZ * radiusMult * rib;
      const wx = baseX + ca * rx;
      const wz = baseZ + sa * rz;

      const vIndex = ri * cols + ci;
      const p = vIndex * 3;
      const safeY = clampOutsideRoadCorridor(wx, wy + yOrganic, wz);
      pos[p] = wx;
      pos[p + 1] = safeY;
      pos[p + 2] = wz;

      uv[vIndex * 2] = (ci / radialSegs) * 4.0;
      uv[vIndex * 2 + 1] = t * 3.0;

      // Realistic Carioca granite + coastal cap vegetation (islands) or Atlantic forest skirt (mountains)
      const slopeShade = 0.5 + 0.5 * Math.sin(ang * 3 + t * 2.4 + seed);
      cTmp.copy(cBase).lerp(cMid, slopeShade * 0.55);
      if (islandCapVegetation) {
        if (t > 0.45) {
          const capMix = smoothstep(0.45, 0.85, t) * (0.68 + 0.22 * slopeShade);
          cTmp.lerp(cFoliage, capMix);
        }
      } else {
        if (t > 0.62) {
          cTmp.lerp(cTop, smoothstep(0.62, 0.96, t) * 0.55);
        }
        if (t < 0.54) {
          const vegMix = (1 - smoothstep(0.22, 0.54, t)) * (0.58 + 0.28 * slopeShade);
          cTmp.lerp(cFoliage, vegMix);
        }
      }
      col[p] = cTmp.r;
      col[p + 1] = cTmp.g;
      col[p + 2] = cTmp.b;
    }
  }

  // Outward FrontSide CCW winding: (a1 - a0) × (b0 - a0) = (+Y) × (-sin, 0, cos) = (+cos, 0, +sin)
  const idx = new Uint16Array(heightRings * radialSegs * 6);
  let ptr = 0;
  for (let ri = 0; ri < heightRings; ri++) {
    const r0 = ri * cols;
    const r1 = r0 + cols;
    for (let ci = 0; ci < radialSegs; ci++) {
      const a0 = r0 + ci;
      const b0 = a0 + 1;
      const a1 = r1 + ci;
      const b1 = a1 + 1;
      idx[ptr++] = a0;
      idx[ptr++] = a1;
      idx[ptr++] = b0;
      idx[ptr++] = b0;
      idx[ptr++] = a1;
      idx[ptr++] = b1;
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geom.setIndex(new THREE.BufferAttribute(idx, 1));
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

// ============================================================================
// MAIN RIO WORLD 3D CLASS
// ============================================================================

export class RioWorld3D {
  public readonly group: THREE.Group;
  private readonly terrain: RioContinentalTerrainResult;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private readonly oceanTex: THREE.CanvasTexture;
  private readonly oceanBumpTex: THREE.CanvasTexture;
  private readonly oceanMat: THREE.MeshStandardMaterial;
  private readonly skyCloudTex: THREE.CanvasTexture;
  private readonly skyCloudMat: THREE.MeshBasicMaterial;
  private readonly skyCloudBankMat: THREE.MeshBasicMaterial;
  private readonly skyCloudDome: THREE.Mesh;
  private readonly skyCloudRingGroup: THREE.Group;
  private readonly lampGlowMat: THREE.MeshStandardMaterial;
  private readonly tunnelLedMat: THREE.MeshStandardMaterial;

  private readonly updateFrameScratch: RioSplineFrame = createRioSplineFrame();
  private readonly dummy = new THREE.Object3D();

  constructor(options: RioWorld3DOptions) {
    const aniso = Math.min(8, Math.max(1, options.maxAnisotropy ?? 4));
    this.group = new THREE.Group();
    this.group.name = 'rioGeodesicSprintWorld3D';

    // 1. Pre-sample full spline frames every 4.0 m for crisp geometry on 22–28 m turns
    const totalRings = Math.ceil(RIO_SPRINT_TOTAL_LENGTH_M / WORLD_STEP_M) + 1;
    const frames: RioSplineFrame[] = new Array(totalRings);
    for (let i = 0; i < totalRings; i++) {
      const f = createRioSplineFrame();
      const s =
        i === totalRings - 1
          ? RIO_SPRINT_MAX_S
          : clampRioSprintS(RIO_SPRINT_MIN_S + i * WORLD_STEP_M);
      sampleRioSplineInto(f, s);
      frames[i] = f;
    }

    const sToRingIdx = (s: number): number =>
      Math.min(
        totalRings - 1,
        Math.max(0, Math.round((clampRioSprintS(s) - RIO_SPRINT_MIN_S) / WORLD_STEP_M))
      );

    // 2. Continuous Continental Terrain + Anti-Clipping Guard + Textured Niemeyer Granite Cliff Walls
    this.terrain = createRioContinentalTerrain({
      oceanY: OCEAN_Y,
      tunnels: RIO_TUNNEL_RANGES.map((t) => ({
        startS: t.startS,
        endS: t.endS,
        vaultHeightM: 6.2,
      })),
      bridgeStartS: RIO_BRIDGE_START_S,
      bridgeEndS: RIO_BRIDGE_END_S,
      maxAnisotropy: aniso,
    });
    this.group.add(this.terrain.group);

    // 3. Procedural Textures & Materials (ZERO PointLights, calibrated nocturnal PBR)
    const asphaltTex = this.trackTex(createNocturnalAsphaltTexture(aniso));
    const promTex = this.trackTex(createPromenadeMosaicTexture(aniso));
    const curbTex = this.trackTex(createCurbStoneTexture(aniso));
    const barrierTex = this.trackTex(createConcreteBarrierTexture(aniso));
    const tunnelConcreteTex = this.trackTex(createTunnelConcreteTexture(aniso));
    const oceanMaps = createNocturnalOceanTextures(aniso, 256, 154);
    this.oceanTex = this.trackTex(oceanMaps.map);
    this.oceanBumpTex = this.trackTex(oceanMaps.bumpMap);
    this.skyCloudTex = this.trackTex(createSkyCloudTexture(aniso));
    const bldgMaps = createNocturnalBuildingFacadeTextures(aniso);
    const bldgDiffTex = this.trackTex(bldgMaps.map);
    const bldgEmTex = this.trackTex(bldgMaps.emissiveMap);
    const orlaBldgMaps1 = createCariocaOrlaFacadeTextures(1, aniso);
    const orlaBldgDiff1 = this.trackTex(orlaBldgMaps1.map);
    const orlaBldgEm1 = this.trackTex(orlaBldgMaps1.emissiveMap);
    const orlaBldgMaps2 = createCariocaOrlaFacadeTextures(2, aniso);
    const orlaBldgDiff2 = this.trackTex(orlaBldgMaps2.map);
    const orlaBldgEm2 = this.trackTex(orlaBldgMaps2.emissiveMap);
    const orlaBldgMaps3 = createCariocaOrlaFacadeTextures(3, aniso);
    const orlaBldgDiff3 = this.trackTex(orlaBldgMaps3.map);
    const orlaBldgEm3 = this.trackTex(orlaBldgMaps3.emissiveMap);
    const orlaBldgMaps4 = createCariocaOrlaFacadeTextures(4, aniso);
    const orlaBldgDiff4 = this.trackTex(orlaBldgMaps4.map);
    const orlaBldgEm4 = this.trackTex(orlaBldgMaps4.emissiveMap);
    const orlaFenceAtlasTex = this.trackTex(createOrlaFenceGraniteAtlasTexture(aniso));
    const orlaFrontGardenTex = this.trackTex(createOrlaFrontGardenTexture(aniso));
    const canalBlueWaveTex = this.trackTex(createCanalBlueWaveWallTexture(aniso));
    const hotelMaps = createHotelNacionalGlassTextures(aniso);
    const hotelDiffTex = this.trackTex(hotelMaps.map);
    const hotelEmTex = this.trackTex(hotelMaps.emissiveMap);
    const canopyAlphaTex = this.trackTex(createOrganicCanopyTexture(aniso));
    const palmFrondAlphaTex = this.trackTex(createOrganicPalmFrondTexture(aniso));
    const gnaisseMaps = createCariocaGnaisseTextures(aniso);
    const gnaisseDiffTex = this.trackTex(gnaisseMaps.map);
    const gnaisseBumpTex = this.trackTex(gnaisseMaps.bumpMap);
    const gnaisseRoughTex = this.trackTex(gnaisseMaps.roughnessMap);

    const lampLightPoolTex = this.trackTex(createLampLightPoolTexture(aniso));
    const cetRioSignTex1 = this.trackTex(
      createCetRioGreenSignTexture('AV. DELFIM MOREIRA   |   LEBLON  ↑', 'PRAIA DO LEBLON · PISTA DUPLA', false, aniso)
    );
    const cetRioSignTex2 = this.trackTex(
      createCetRioGreenSignTexture('AV. NIEMEYER  •  SÃO CONRADO  •  BARRA  ↰', 'ACESSO À ESQUERDA · PRAÇA ATAHUALPA', false, aniso)
    );
    const cetRioSignTex3 = this.trackTex(
      createCetRioGreenSignTexture('↰  AV. NIEMEYER   —   REDUZA', 'CURVA FECHADA À ESQUERDA EM 240 M', true, aniso)
    );

    const sprintKmLabel = `${(SPRINT_LENGTH_M / 1000).toFixed(1)} KM`;
    const startBannerTex = this.trackTex(
      createBannerTexture('LARGADA · IPANEMA', `SPRINT COSTEIRO ${sprintKmLabel}`, '#38bdf8', aniso)
    );
    const finishBannerTex = this.trackTex(
      createBannerTexture('CHEGADA · BARRA', `${sprintKmLabel} · RIO SPRINT`, '#34d399', aniso)
    );
    const tunnelScSignTex = this.trackTex(
      createBannerTexture('TÚNEL SÃO CONRADO', '260 M · COMPLEXO DO JOÁ', '#f59e0b', aniso)
    );
    const tunnelJoaSignTex = this.trackTex(
      createBannerTexture('TÚNEL DA JOATINGA', '420 M · BARRA DA TIJUCA', '#f59e0b', aniso)
    );

    // Configure caller-owned asphalt material
    options.asphaltMaterial.map = asphaltTex;
    options.asphaltMaterial.color.setHex(0xffffff);
    options.asphaltMaterial.roughness = 0.86;
    options.asphaltMaterial.metalness = 0.04;
    options.asphaltMaterial.envMapIntensity = 0.25;
    options.asphaltMaterial.side = THREE.FrontSide;
    options.asphaltMaterial.needsUpdate = true;

    const lineWhiteMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe6edf5,
        emissive: 0x3b485a,
        emissiveIntensity: 0.22,
        roughness: 0.55,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const lineYellowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf4c44e,
        emissive: 0x5c420c,
        emissiveIntensity: 0.28,
        roughness: 0.52,
        metalness: 0.05,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const curbMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: curbTex,
        color: 0x8e9298,
        roughness: 0.85,
        metalness: 0.02,
      })
    );
    const barrierMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: barrierTex,
        color: 0xa6aeb8,
        roughness: 0.82,
        metalness: 0.06,
      })
    );
    const promenadeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: promTex,
        color: 0xd0ccc2,
        roughness: 0.86,
        metalness: 0.03,
      })
    );
    const cyclewayMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x9b302b,
        roughness: 0.82,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const sidewalkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x727984,
        roughness: 0.88,
        metalness: 0.04,
      })
    );
    const concreteMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x7f8792,
        roughness: 0.84,
        metalness: 0.06,
      })
    );
    const bridgeRailMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xa2acb8,
        roughness: 0.42,
        metalness: 0.55,
      })
    );
    const golfWallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x8f8c83,
        roughness: 0.86,
        metalness: 0.03,
        emissive: 0x1a1c1e,
        emissiveIntensity: 0.04,
      })
    );
    this.lampGlowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfff5db,
        emissive: 0xffc870,
        emissiveIntensity: 1.25,
        roughness: 0.25,
        metalness: 0.05,
      })
    );

    // ------------------------------------------------------------------------
    // 4. VARIABLE-WIDTH ROADWAY, MARKINGS, CURBS & BARRIERS (POST-ORLA CHUNKS)
    //    Starts cleanly at sC1Entry (2164.72 m) because rioTerrain3d.ts Layer D
    //    owns the complete dual-carriageway Orla Ipanema/Leblon cross-section!
    //    ZERO duplicate geometry, ZERO Z-fighting, ZERO barrier blocking beach road!
    // ------------------------------------------------------------------------
    const sOrlaEnd = getOrlaC1EntryS();
    const orlaStartRingIdx = Math.max(0, sToRingIdx(sOrlaEnd));
    const postOrlaRings = Math.max(2, totalRings - orlaStartRingIdx);
    const ringsPerChunk = Math.ceil((postOrlaRings - 1) / WORLD_CHUNK_COUNT);
    const bndScratch: RioRoadLateralBounds = {
      left: -3.4,
      right: 3.4,
      hasMedian: false,
      medianLeft: 0,
      medianRight: 0,
    };

    const pushLineQuad = (
      posArr: number[],
      normArr: number[],
      idxArr: number[],
      f0: RioSplineFrame,
      f1: RioSplineFrame,
      lat0: number,
      lat1: number,
      halfW: number
    ): void => {
      const base = posArr.length / 3;
      const y = 0.025;
      const pts: [RioSplineFrame, number][] = [
        [f0, lat0 - halfW],
        [f0, lat0 + halfW],
        [f1, lat1 - halfW],
        [f1, lat1 + halfW],
      ];
      for (let k = 0; k < 4; k++) {
        const [fr, lt] = pts[k];
        posArr.push(
          fr.posX + fr.rightX * lt + fr.upX * y,
          fr.posY + fr.rightY * lt + fr.upY * y,
          fr.posZ + fr.rightZ * lt + fr.upZ * y
        );
        normArr.push(fr.upX, fr.upY, fr.upZ);
      }
      idxArr.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    };

    for (let c = 0; c < WORLD_CHUNK_COUNT; c++) {
      const i0 = orlaStartRingIdx + c * ringsPerChunk;
      const i1 =
        c === WORLD_CHUNK_COUNT - 1
          ? totalRings - 1
          : Math.min(totalRings - 1, orlaStartRingIdx + (c + 1) * ringsPerChunk);
      const rCount = i1 - i0 + 1;
      const segs = rCount - 1;
      if (segs <= 0) continue;

      // 4a. Asphalt strip (5 lateral vertices across [bounds.left(s), bounds.right(s)])
      const aCols = 5;
      const aLatFracs = [-1, -0.5, 0, 0.5, 1];
      const aPos = new Float32Array(rCount * aCols * 3);
      const aNorm = new Float32Array(rCount * aCols * 3);
      const aUv = new Float32Array(rCount * aCols * 2);
      for (let li = 0; li < rCount; li++) {
        const f = frames[i0 + li];
        getRoadLateralBoundsInto(bndScratch, f.s);
        const hwEff = bndScratch.right;
        const vCoord = f.s / ASPHALT_UV_REPEAT_M;
        for (let k = 0; k < aCols; k++) {
          const vIdx = li * aCols + k;
          writeFrameVertex(aPos, aNorm, vIdx, f, hwEff * aLatFracs[k], 0, f.upX, f.upY, f.upZ);
          aUv[vIdx * 2] = (aLatFracs[k] + 1) * 0.5;
          aUv[vIdx * 2 + 1] = vCoord;
        }
      }
      const asphaltGeom = new THREE.BufferGeometry();
      asphaltGeom.setAttribute('position', new THREE.BufferAttribute(aPos, 3));
      asphaltGeom.setAttribute('normal', new THREE.BufferAttribute(aNorm, 3));
      asphaltGeom.setAttribute('uv', new THREE.BufferAttribute(aUv, 2));
      asphaltGeom.setIndex(new THREE.BufferAttribute(buildStripIndicesUint16(rCount, aCols), 1));
      asphaltGeom.computeBoundingSphere();
      const asphaltMesh = new THREE.Mesh(this.trackGeo(asphaltGeom), options.asphaltMaterial);
      asphaltMesh.name = `rioAsphaltChunk_${c}`;
      asphaltMesh.renderOrder = 1;
      asphaltMesh.frustumCulled = true;
      this.group.add(asphaltMesh);

      // 4b. Lane markings (dynamic for variable bounds)
      const wPos: number[] = [];
      const wNorm: number[] = [];
      const wIdx: number[] = [];
      const yPos: number[] = [];
      const yNorm: number[] = [];
      const yIdx: number[] = [];
      for (let li = 0; li < segs; li++) {
        const f0 = frames[i0 + li];
        const f1 = frames[i0 + li + 1];
        getRoadLateralBoundsInto(bndScratch, f0.s);
        const hw0 = bndScratch.right;
        getRoadLateralBoundsInto(bndScratch, f1.s);
        const hw1 = bndScratch.right;
        const sec = getTrackSector(f0.s);
        const isTwoWayCliff =
          sec === 'niemeyer_mirante' || sec === 'niemeyer_vidigal' || sec === 'niemeyer_pedreira';
        const isJoa =
          sec === 'joa_acesso' ||
          sec === 'joa_tunel_sc' ||
          sec === 'joa_elevado' ||
          sec === 'joa_tunel_joa' ||
          sec === 'joa_ponte';

        // Continuous white edge lines anchored to variable carriageway edges
        pushLineQuad(wPos, wNorm, wIdx, f0, f1, -(hw0 - 0.16), -(hw1 - 0.16), 0.06);
        pushLineQuad(wPos, wNorm, wIdx, f0, f1, hw0 - 0.16, hw1 - 0.16, 0.06);

        const inDash = Math.floor(f0.s / 6.0) % 2 === 0;
        if (sec === 'sao_conrado_orla') {
          pushLineQuad(yPos, yNorm, yIdx, f0, f1, -0.12, -0.12, 0.05);
          pushLineQuad(yPos, yNorm, yIdx, f0, f1, 0.12, 0.12, 0.05);
          if (inDash) {
            pushLineQuad(wPos, wNorm, wIdx, f0, f1, -hw0 * 0.5, -hw1 * 0.5, 0.055);
            pushLineQuad(wPos, wNorm, wIdx, f0, f1, hw0 * 0.5, hw1 * 0.5, 0.055);
          }
        } else if (isTwoWayCliff || sec === 'orla_ipanema_leblon') {
          pushLineQuad(yPos, yNorm, yIdx, f0, f1, -0.11, -0.11, 0.045);
          pushLineQuad(yPos, yNorm, yIdx, f0, f1, 0.11, 0.11, 0.045);
        } else if (hw0 >= 4.55) {
          if (inDash) {
            pushLineQuad(wPos, wNorm, wIdx, f0, f1, -hw0 * 0.333, -hw1 * 0.333, 0.055);
            pushLineQuad(wPos, wNorm, wIdx, f0, f1, hw0 * 0.333, hw1 * 0.333, 0.055);
          }
        } else if (isJoa || hw0 >= 3.55) {
          if (inDash) {
            pushLineQuad(wPos, wNorm, wIdx, f0, f1, 0, 0, 0.055);
          }
        }
      }
      if (wIdx.length > 0) {
        const gW = new THREE.BufferGeometry();
        gW.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
        gW.setAttribute('normal', new THREE.Float32BufferAttribute(wNorm, 3));
        gW.setIndex(new THREE.BufferAttribute(new Uint16Array(wIdx), 1));
        gW.computeBoundingSphere();
        const mW = new THREE.Mesh(this.trackGeo(gW), lineWhiteMat);
        mW.name = `rioWhiteLinesChunk_${c}`;
        mW.renderOrder = 2;
        mW.frustumCulled = true;
        this.group.add(mW);
      }
      if (yIdx.length > 0) {
        const gY = new THREE.BufferGeometry();
        gY.setAttribute('position', new THREE.Float32BufferAttribute(yPos, 3));
        gY.setAttribute('normal', new THREE.Float32BufferAttribute(yNorm, 3));
        gY.setIndex(new THREE.BufferAttribute(new Uint16Array(yIdx), 1));
        gY.computeBoundingSphere();
        const mY = new THREE.Mesh(this.trackGeo(gY), lineYellowMat);
        mY.name = `rioYellowLinesChunk_${c}`;
        mY.renderOrder = 2;
        mY.frustumCulled = true;
        this.group.add(mY);
      }

      // 4c. Standard Urban Concrete Curbs (0.25 m x 0.16 m, #8e9298, ZERO racetrack zebra!)
      const cCols = 3;
      const cPos = new Float32Array(rCount * cCols * 2 * 3);
      const cNorm = new Float32Array(rCount * cCols * 2 * 3);
      const cUv = new Float32Array(rCount * cCols * 2 * 2);
      const cIdx = new Uint16Array(segs * 2 * (cCols - 1) * 6);
      const urbanCurbH = 0.16;
      for (let li = 0; li < rCount; li++) {
        const f = frames[i0 + li];
        getRoadLateralBoundsInto(bndScratch, f.s);
        const hwEff = bndScratch.right;
        const cOuter = hwEff + RIO_CURB_WIDTH_M;
        const vCoord = f.s / CURB_UV_REPEAT_M;
        const lBase = li * cCols;
        writeFrameVertex(cPos, cNorm, lBase, f, -cOuter, urbanCurbH, f.upX, f.upY, f.upZ);
        writeFrameVertex(cPos, cNorm, lBase + 1, f, -hwEff, urbanCurbH, f.upX, f.upY, f.upZ);
        writeFrameVertex(cPos, cNorm, lBase + 2, f, -hwEff, 0, f.rightX, f.rightY, f.rightZ);
        cUv[lBase * 2] = 0; cUv[lBase * 2 + 1] = vCoord;
        cUv[(lBase + 1) * 2] = 0.8; cUv[(lBase + 1) * 2 + 1] = vCoord;
        cUv[(lBase + 2) * 2] = 1.0; cUv[(lBase + 2) * 2 + 1] = vCoord;

        const rBase = rCount * cCols + li * cCols;
        writeFrameVertex(cPos, cNorm, rBase, f, hwEff, 0, -f.rightX, -f.rightY, -f.rightZ);
        writeFrameVertex(cPos, cNorm, rBase + 1, f, hwEff, urbanCurbH, f.upX, f.upY, f.upZ);
        writeFrameVertex(cPos, cNorm, rBase + 2, f, cOuter, urbanCurbH, f.upX, f.upY, f.upZ);
        cUv[rBase * 2] = 0; cUv[rBase * 2 + 1] = vCoord;
        cUv[(rBase + 1) * 2] = 0.2; cUv[(rBase + 1) * 2 + 1] = vCoord;
        cUv[(rBase + 2) * 2] = 1.0; cUv[(rBase + 2) * 2 + 1] = vCoord;
      }
      let cp = 0;
      for (let side = 0; side < 2; side++) {
        const off = side * rCount * cCols;
        for (let i = 0; i < segs; i++) {
          const r0 = off + i * cCols;
          const r1 = r0 + cCols;
          for (let k = 0; k < cCols - 1; k++) {
            const a0 = r0 + k;
            const b0 = a0 + 1;
            const a1 = r1 + k;
            const b1 = a1 + 1;
            cIdx[cp++] = a0; cIdx[cp++] = b0; cIdx[cp++] = a1;
            cIdx[cp++] = b0; cIdx[cp++] = b1; cIdx[cp++] = a1;
          }
        }
      }
      const curbGeom = new THREE.BufferGeometry();
      curbGeom.setAttribute('position', new THREE.BufferAttribute(cPos, 3));
      curbGeom.setAttribute('normal', new THREE.BufferAttribute(cNorm, 3));
      curbGeom.setAttribute('uv', new THREE.BufferAttribute(cUv, 2));
      curbGeom.setIndex(new THREE.BufferAttribute(cIdx, 1));
      curbGeom.computeBoundingSphere();
      const curbMesh = new THREE.Mesh(this.trackGeo(curbGeom), curbMat);
      curbMesh.name = `rioCurbsChunk_${c}`;
      curbMesh.renderOrder = 2;
      curbMesh.frustumCulled = true;
      this.group.add(curbMesh);

      // 4d. Combined Left + Right Containment Barriers / New Jersey Walls (outside curbs)
      const bPts = 4;
      const bPos = new Float32Array(rCount * bPts * 2 * 3);
      const bUv = new Float32Array(rCount * bPts * 2 * 2);
      const bIdx = new Uint16Array(segs * 2 * (bPts - 1) * 6);
      for (let li = 0; li < rCount; li++) {
        const f = frames[i0 + li];
        getRoadLateralBoundsInto(bndScratch, f.s);
        const sec = getTrackSector(f.s);
        const vCoord = f.s / BARRIER_UV_REPEAT_M;
        const isJoaBarrier =
          sec === 'joa_acesso' ||
          sec === 'joa_tunel_sc' ||
          sec === 'joa_elevado' ||
          sec === 'joa_tunel_joa' ||
          sec === 'joa_ponte';
        const isNiemeyer =
          sec === 'niemeyer_mirante' || sec === 'niemeyer_vidigal' || sec === 'niemeyer_pedreira';

        for (let sIdx = 0; sIdx < 2; sIdx++) {
          const side = sIdx === 0 ? -1 : 1; // -1 = seaDir (left), +1 = landDir (right)
          let h = 0.28;
          let halfThick = 0.16;
          if (isJoaBarrier) {
            h = 0.96; // Rigid New Jersey concrete barrier
            halfThick = 0.24;
          } else if (isNiemeyer || sec === 'orla_ipanema_leblon') {
            h = side < 0 ? 0.78 : 0.62; // Low coastal parapet on left cliff; concrete toe curb on right cliff
            halfThick = 0.22;
          } else if (sec === 'sao_conrado_miolo') {
            h = 0.36;
          }

          const isMiranteLeftOpen =
            side < 0 && f.s >= MIRANTE_S_START - 4.0 && f.s <= MIRANTE_S_END + 4.0;
          const baseLat = side < 0 ? bndScratch.left - 0.62 : bndScratch.right + 0.62;
          const dLat = [-halfThick, -halfThick * 0.55, halfThick * 0.55, halfThick];
          const yProf = isMiranteLeftOpen ? [-0.22, -0.18, -0.18, -0.22] : [0.0, h, h, 0.0];
          const uProf = [0.0, 0.36, 0.64, 1.0];
          const vBase = sIdx * rCount * bPts + li * bPts;
          for (let k = 0; k < bPts; k++) {
            const p = (vBase + k) * 3;
            const lt = baseLat + dLat[k];
            bPos[p] = f.posX + f.rightX * lt + f.upX * yProf[k];
            bPos[p + 1] = f.posY + f.rightY * lt + f.upY * yProf[k];
            bPos[p + 2] = f.posZ + f.rightZ * lt + f.upZ * yProf[k];
            bUv[(vBase + k) * 2] = uProf[k];
            bUv[(vBase + k) * 2 + 1] = vCoord;
          }
        }
      }
      let bp = 0;
      for (let sIdx = 0; sIdx < 2; sIdx++) {
        const off = sIdx * rCount * bPts;
        for (let i = 0; i < segs; i++) {
          const r0 = off + i * bPts;
          const r1 = r0 + bPts;
          for (let k = 0; k < bPts - 1; k++) {
            const a0 = r0 + k;
            const b0 = a0 + 1;
            const a1 = r1 + k;
            const b1 = a1 + 1;
            bIdx[bp++] = a0; bIdx[bp++] = b0; bIdx[bp++] = a1;
            bIdx[bp++] = b0; bIdx[bp++] = b1; bIdx[bp++] = a1;
          }
        }
      }
      const barrierGeom = new THREE.BufferGeometry();
      barrierGeom.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
      barrierGeom.setAttribute('uv', new THREE.BufferAttribute(bUv, 2));
      barrierGeom.setIndex(new THREE.BufferAttribute(bIdx, 1));
      barrierGeom.computeVertexNormals();
      barrierGeom.computeBoundingSphere();
      const barrierMesh = new THREE.Mesh(this.trackGeo(barrierGeom), barrierMat);
      barrierMesh.name = `rioBarriersChunk_${c}`;
      barrierMesh.renderOrder = 2;
      barrierMesh.frustumCulled = true;
      this.group.add(barrierMesh);
    }

    // ------------------------------------------------------------------------
    // 5. SECTOR-SPECIFIC PROMENADES, SIDEWALKS, MIOLO WALLS & MIRANTE DO LEBLON
    // ------------------------------------------------------------------------
    const buildSideStrip = (
      sStart: number,
      sEnd: number,
      latFnA: (f: RioSplineFrame) => number,
      latFnB: (f: RioSplineFrame) => number,
      yOff: number,
      uvScaleX: number,
      uvScaleY: number,
      mat: THREE.Material,
      name: string
    ): void => {
      const i0 = sToRingIdx(sStart);
      const i1 = sToRingIdx(sEnd);
      const rCount = i1 - i0 + 1;
      if (rCount < 2) return;
      const pos = new Float32Array(rCount * 2 * 3);
      const norm = new Float32Array(rCount * 2 * 3);
      const uv = new Float32Array(rCount * 2 * 2);
      for (let li = 0; li < rCount; li++) {
        const f = frames[i0 + li];
        const a = latFnA(f);
        const b = latFnB(f);
        const latMin = Math.min(a, b);
        const latMax = Math.max(a, b);
        writeFrameVertex(pos, norm, li * 2, f, latMin, yOff, f.upX, f.upY, f.upZ);
        writeFrameVertex(pos, norm, li * 2 + 1, f, latMax, yOff, f.upX, f.upY, f.upZ);
        const v = f.s / uvScaleY;
        uv[li * 4] = 0; uv[li * 4 + 1] = v;
        uv[li * 4 + 2] = uvScaleX; uv[li * 4 + 3] = v;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(new THREE.BufferAttribute(buildStripIndicesUint16(rCount, 2), 1));
      g.computeBoundingSphere();
      const m = new THREE.Mesh(this.trackGeo(g), mat);
      m.name = name;
      m.renderOrder = 2;
      m.frustumCulled = true;
      this.group.add(m);
    };

    const B = RIO_SECTOR_BOUNDARIES;
    const medianGrassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x223c28,
        roughness: 0.92,
        metalness: 0.0,
        emissive: 0x0e1d12,
        emissiveIntensity: 0.12,
      })
    );

    // 5a. Orla Ipanema / Leblon (s ∈ [RIO_SPRINT_MIN_S, sOrlaEnd]) dual-carriageway,
    //     segmented central median, curbs, cycleway, 6.50 m mosaic promenade & 48.20 m sand beach
    //     are built cleanly by rioTerrain3d.ts Layer D (zero duplicate geometry / zero Z-fighting!).
    const delfimS0 = RIO_SPRINT_MIN_S;
    const delfimS1 = sOrlaEnd;

    // 5b. Beachfront promenades + red cycleway on São Conrado Orla & Barra (LEFT / seaDir = -R)
    const beachSpans: { name: string; s0: number; s1: number }[] = [
      { name: 'SaoConradoOrla', s0: B.saoConradoOrlaStart + 15, s1: B.pepinoRoundaboutS - 55 },
      { name: 'Barra', s0: B.barraChegadaStart + 25, s1: RIO_SPRINT_MAX_S },
    ];
    for (const sp of beachSpans) {
      buildSideStrip(
        sp.s0, sp.s1,
        (f) => -(f.curbOuterW + 2.4),
        (f) => -f.curbOuterW,
        RIO_CURB_STEP_HEIGHT_M + 0.012,
        1, 10, cyclewayMat, `rioCycleway_${sp.name}`
      );
      buildSideStrip(
        sp.s0, sp.s1,
        (f) => -(f.curbOuterW + 7.4),
        (f) => -(f.curbOuterW + 2.4),
        RIO_CURB_STEP_HEIGHT_M + 0.006,
        1.5, PROMENADE_UV_REPEAT_M, promenadeMat, `rioPromenade_${sp.name}`
      );
      buildSideStrip(
        sp.s0, sp.s1,
        (f) => f.curbOuterW,
        (f) => f.curbOuterW + 5.0,
        RIO_CURB_STEP_HEIGHT_M + 0.006,
        1.5, 10, sidewalkMat, `rioSidewalk_${sp.name}`
      );
    }

    // 5c. ROTATÓRIA DA PRAIA DO PEPINO (PRAÇA PEPÊ LOPES) — R = 13.0 m circular central island
    //     Positioned to the left (-R / +seaDir) of the curving transition sao_conrado_orla -> joa_acesso
    const pepinoCenter = new THREE.Vector3();
    {
      const fPep = createRioSplineFrame();
      sampleRioSplineInto(fPep, B.pepinoRoundaboutS);
      const islandR = 13.0;
      // Place center cleanly outside left curb edge so the 13 m island NEVER intrudes on the roadway!
      const centerLat = -(fPep.curbOuterW + islandR + 1.8);
      const cx = fPep.posX + fPep.rightX * centerLat;
      const cz = fPep.posZ + fPep.rightZ * centerLat;
      const cy = fPep.posY;
      pepinoCenter.set(cx, cy, cz);

      const pepGroup = new THREE.Group();
      pepGroup.name = 'rioPepinoRoundaboutIsland';
      pepGroup.position.set(cx, cy, cz);

      // Raised concrete curb ring + subtle outer return apron merged into 1 concrete mesh
      const curbRing = new THREE.CylinderGeometry(islandR, islandR + 0.35, 0.34, 28);
      curbRing.translate(0, 0.17, 0);
      const returnSignParts: THREE.BufferGeometry[] = [curbRing];
      for (const ang of [0.35, 1.35, 2.35]) {
        const post = new THREE.CylinderGeometry(0.07, 0.09, 2.2, 6);
        post.translate(Math.cos(ang) * (islandR - 1.1), 1.1, Math.sin(ang) * (islandR - 1.1));
        returnSignParts.push(post);
      }
      const pepCurbMesh = new THREE.Mesh(
        this.trackGeo(mergeSimpleGeometriesUint16(returnSignParts)),
        curbMat
      );
      pepGroup.add(pepCurbMesh);

      // Circular lush lawn cap (R = 12.55 m)
      const grassDisc = new THREE.CylinderGeometry(islandR - 0.45, islandR - 0.35, 0.38, 28);
      grassDisc.translate(0, 0.22, 0);
      const pepGrassMesh = new THREE.Mesh(this.trackGeo(grassDisc), medianGrassMat);
      pepGroup.add(pepGrassMesh);

      // 3 amber chevron/return sign boards around the roundabout perimeter facing oncoming traffic
      const chevParts: THREE.BufferGeometry[] = [];
      for (const ang of [0.35, 1.35, 2.35]) {
        const bd = new THREE.BoxGeometry(1.15, 0.72, 0.1);
        bd.rotateY(-ang + Math.PI * 0.5);
        bd.translate(Math.cos(ang) * (islandR - 1.05), 2.1, Math.sin(ang) * (islandR - 1.05));
        chevParts.push(bd);
      }
      const pepSignMesh = new THREE.Mesh(
        this.trackGeo(mergeSimpleGeometriesUint16(chevParts)),
        lineYellowMat
      );
      pepGroup.add(pepSignMesh);
      this.group.add(pepGroup);
    }

    // 5d. 3 READABLE CET-RIO GREEN HIGHWAY GANTRIES ON AV. VIEIRA SOUTO / AV. DELFIM MOREIRA
    //     s = 650 m | s = 1450 m | s = 1920 m
    //     Thin pillars STRICTLY OFF ASPHALT: right d = +5.65 m (sidewalk), center d = -6.55 m (solid median island),
    //     left d = -16.70 m (beyond beach road curb). Clear height y = 5.60 m (board 6.8 m x 1.9 m, 1024x256)!
    {
      const cetSpecs: readonly { s: number; tex: THREE.CanvasTexture; name: string }[] = [
        { s: 650, tex: cetRioSignTex1, name: 'rioCetRioSign_Delfim' },
        { s: 1450, tex: cetRioSignTex2, name: 'rioCetRioSign_Niemeyer500m' },
        { s: 1920, tex: cetRioSignTex3, name: 'rioCetRioSign_NiemeyerReduza' },
      ];
      const cetPoleMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: 0x626c7a, roughness: 0.44, metalness: 0.65 })
      );
      // Full dual-carriageway thin metallic truss spanning d ∈ [-16.70, +5.65] (22.35 m span)
      // Pillars at exact d = -16.70, -6.55 (solid median island), +5.65 (sidewalk) — ZERO pillar on asphalt!
      const gParts: THREE.BufferGeometry[] = [];
      const pillarDCoords = [-16.70, -6.55, 5.65];
      for (const pd of pillarDCoords) {
        const col = new THREE.CylinderGeometry(0.14, 0.17, 7.6, 8);
        col.translate(pd, 3.8, 0);
        gParts.push(col);
      }
      const spanMin = -16.85;
      const spanMax = 5.80;
      const spanW = spanMax - spanMin;
      const spanCenter = 0.5 * (spanMin + spanMax);
      const trussTop = new THREE.BoxGeometry(spanW, 0.22, 0.24);
      trussTop.translate(spanCenter, 7.35, 0);
      const trussBot = new THREE.BoxGeometry(spanW, 0.20, 0.24);
      trussBot.translate(spanCenter, 6.45, 0);
      gParts.push(trussTop, trussBot);
      const cetFrameGeom = this.trackGeo(mergeSimpleGeometriesUint16(gParts));
      const cetFrameInst = new THREE.InstancedMesh(cetFrameGeom, cetPoleMat, cetSpecs.length);
      cetFrameInst.name = 'rioCetRioGantryPoles';

      const fSign = createRioSplineFrame();
      const sOrientMat = new THREE.Matrix4();
      const sBX = new THREE.Vector3();
      const sBY = new THREE.Vector3();
      const sBZ = new THREE.Vector3();
      // Exact 6.8 m x 1.9 m highway sign board (bottom at y = 5.60 m -> center at y = 6.55 m!)
      const boardGeom = this.trackGeo(new THREE.BoxGeometry(6.8, 1.9, 0.14));

      for (let i = 0; i < cetSpecs.length; i++) {
        const sp = cetSpecs[i];
        sampleRioSplineInto(fSign, sp.s);
        sBX.set(fSign.rightX, fSign.rightY, fSign.rightZ).normalize();
        sBY.set(fSign.upX, fSign.upY, fSign.upZ).normalize();
        sBZ.set(-fSign.tangentX, -fSign.tangentY, -fSign.tangentZ).normalize();
        sOrientMat.makeBasis(sBX, sBY, sBZ);
        sOrientMat.setPosition(fSign.posX, fSign.posY, fSign.posZ);
        cetFrameInst.setMatrixAt(i, sOrientMat);

        const signMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            map: sp.tex,
            emissiveMap: sp.tex,
            emissive: 0xffffff,
            emissiveIntensity: 0.42,
            roughness: 0.45,
            metalness: 0.08,
          })
        );
        const signMesh = new THREE.Mesh(boardGeom, signMat);
        signMesh.name = sp.name;
        signMesh.quaternion.setFromRotationMatrix(sOrientMat);
        signMesh.position.set(
          fSign.posX + fSign.upX * 6.55 - fSign.tangentX * 0.20,
          fSign.posY + fSign.upY * 6.55 - fSign.tangentY * 0.20,
          fSign.posZ + fSign.upZ * 6.55 - fSign.tangentZ * 0.20
        );
        signMesh.frustumCulled = true;
        this.group.add(signMesh);
      }
      cetFrameInst.instanceMatrix.needsUpdate = true;
      cetFrameInst.computeBoundingSphere();
      cetFrameInst.frustumCulled = true;
      this.group.add(cetFrameInst);
    }

    // São Conrado Miolo: urban sidewalks on BOTH sides + low 2.6 m condominium/Gávea Golf walls!
    buildSideStrip(
      B.saoConradoMioloStart + 10, B.saoConradoOrlaStart - 10,
      (f) => -(f.curbOuterW + 4.4),
      (f) => -f.curbOuterW,
      RIO_CURB_STEP_HEIGHT_M + 0.008,
      1.2, 9, sidewalkMat, 'rioSidewalkMioloLeft'
    );
    buildSideStrip(
      B.saoConradoMioloStart + 10, B.saoConradoOrlaStart - 10,
      (f) => f.curbOuterW,
      (f) => f.curbOuterW + 4.4,
      RIO_CURB_STEP_HEIGHT_M + 0.008,
      1.2, 9, sidewalkMat, 'rioSidewalkMioloRight'
    );

    // Continuous 2.6 m Gávea Golf Club & Condominium boundary walls along both edges of sao_conrado_miolo
    {
      const m0 = sToRingIdx(B.saoConradoMioloStart + 25);
      const m1 = sToRingIdx(B.saoConradoOrlaStart - 20);
      const rCount = m1 - m0 + 1;
      const segs = rCount - 1;
      if (segs > 0) {
        const wPts = 4;
        const wPos = new Float32Array(rCount * wPts * 2 * 3);
        const wIdx = new Uint16Array(segs * 2 * (wPts - 1) * 6);
        const wallH = 2.6;
        for (let li = 0; li < rCount; li++) {
          const f = frames[m0 + li];
          for (let sIdx = 0; sIdx < 2; sIdx++) {
            const side = sIdx === 0 ? -1 : 1;
            const baseLat = side * (f.curbOuterW + 4.35);
            const dL = [-0.22, -0.22, 0.22, 0.22];
            const yL = [-0.4, wallH, wallH, -0.4];
            const vBase = sIdx * rCount * wPts + li * wPts;
            for (let k = 0; k < wPts; k++) {
              const p = (vBase + k) * 3;
              const lt = baseLat + dL[k];
              wPos[p] = f.posX + f.rightX * lt + f.upX * yL[k];
              wPos[p + 1] = f.posY + f.rightY * lt + f.upY * yL[k];
              wPos[p + 2] = f.posZ + f.rightZ * lt + f.upZ * yL[k];
            }
          }
        }
        let wp = 0;
        for (let sIdx = 0; sIdx < 2; sIdx++) {
          const off = sIdx * rCount * wPts;
          for (let i = 0; i < segs; i++) {
            const r0 = off + i * wPts;
            const r1 = r0 + wPts;
            for (let k = 0; k < wPts - 1; k++) {
              const a0 = r0 + k;
              const b0 = a0 + 1;
              const a1 = r1 + k;
              const b1 = a1 + 1;
              wIdx[wp++] = a0; wIdx[wp++] = b0; wIdx[wp++] = a1;
              wIdx[wp++] = b0; wIdx[wp++] = b1; wIdx[wp++] = a1;
            }
          }
        }
        const gWall = new THREE.BufferGeometry();
        gWall.setAttribute('position', new THREE.BufferAttribute(wPos, 3));
        gWall.setIndex(new THREE.BufferAttribute(wIdx, 1));
        gWall.computeVertexNormals();
        gWall.computeBoundingSphere();
        const mWall = new THREE.Mesh(this.trackGeo(gWall), golfWallMat);
        mWall.name = 'rioSaoConradoGolfWalls';
        mWall.frustumCulled = true;
        this.group.add(mWall);
      }
    }

    // Helper to orient a group to a spline frame
    const orientMatrix = new THREE.Matrix4();
    const basisX = new THREE.Vector3();
    const basisY = new THREE.Vector3();
    const basisZ = new THREE.Vector3();
    const orientToFrame = (obj: THREE.Object3D, f: RioSplineFrame): void => {
      basisX.set(f.rightX, f.rightY, f.rightZ).normalize();
      basisY.set(f.upX, f.upY, f.upZ).normalize();
      basisZ.set(-f.tangentX, -f.tangentY, -f.tangentZ).normalize();
      orientMatrix.makeBasis(basisX, basisY, basisZ);
      obj.quaternion.setFromRotationMatrix(orientMatrix);
      obj.position.set(f.posX, f.posY, f.posZ);
    };

    // ------------------------------------------------------------------------
    // 5d. REAL MIRANTE DO LEBLON (C2) INSTANCED PROPS & CICLOVIA TIM MAIA PIERS
    //     (100% replaces legacy rectangular wooden deck `rioMiranteDoLeblonDeck`!)
    //     - 44 concrete piers under Tim Maia elevated cycleway (every 14 m, base OCEAN_Y - 15 m)
    //     - 12 parked cars along curved parking bay (real colors, tires flush at y = yPista)
    //     - 3 low beach kiosks + 9 blue beach umbrellas (#1d6fa5 / #2884bf) on Leblon terrace
    // ------------------------------------------------------------------------
    {
      const fMir = createRioSplineFrame();

      // 1. Tim Maia elevated cycleway concrete piers (1 InstancedMesh, every 14 m along niemeyer_mirante)
      const pierUnitParts: THREE.BufferGeometry[] = [];
      const pierShaft = new THREE.CylinderGeometry(0.42, 0.54, 1.0, 10);
      pierShaft.translate(0, 0.5, 0);
      pierUnitParts.push(pierShaft);
      const pierCap = new THREE.BoxGeometry(2.15, 0.04, 1.15);
      pierCap.translate(0, 0.98, 0);
      pierUnitParts.push(pierCap);
      const pierGeom = this.trackGeo(mergeSimpleGeometriesUint16(pierUnitParts));

      const pierMats: THREE.Matrix4[] = [];
      const pierBaseY = OCEAN_Y - 15.0; // -16.35 m buried deep in coastal rock/seabed!
      for (let s = TIM_MAIA_VIADUCT_S_START; s <= TIM_MAIA_VIADUCT_S_END; s += 14.0) {
        sampleRioSplineInto(fMir, s);
        const hw = getRoadHalfWidth(s);
        const lat = -(hw + 1.5); // centered under 2.60 m cycleway [-(hw+2.8), -(hw+0.2)]
        const wx = fMir.posX + fMir.rightX * lat;
        const wz = fMir.posZ + fMir.rightZ * lat;
        const topY = fMir.posY - 0.36;
        const hPier = Math.max(4.0, topY - pierBaseY);
        this.dummy.position.set(wx, pierBaseY, wz);
        this.dummy.rotation.set(0, headingYawFromFrame(fMir), 0);
        this.dummy.scale.set(1, hPier, 1);
        this.dummy.updateMatrix();
        pierMats.push(this.dummy.matrix.clone());
      }
      const pierInst = new THREE.InstancedMesh(pierGeom, concreteMat, pierMats.length);
      pierInst.name = 'rioTimMaiaCyclewayPiers';
      for (let i = 0; i < pierMats.length; i++) pierInst.setMatrixAt(i, pierMats[i]);
      pierInst.instanceMatrix.needsUpdate = true;
      pierInst.computeBoundingSphere();
      pierInst.frustumCulled = true;
      this.group.add(pierInst);

      // 2. 12 Parked Cars in Curved Parking Bay (2 InstancedMeshes: painted bodies + dark glass/wheels)
      //    Composite silhouette pivoted at exact y = 0 (tires flush on y = yPista!)
      const carBodyParts: THREE.BufferGeometry[] = [];
      const lowerBody = new THREE.BoxGeometry(1.78, 0.56, 4.30);
      lowerBody.translate(0, 0.56, 0);
      carBodyParts.push(lowerBody);
      const hoodSlope = new THREE.BoxGeometry(1.70, 0.22, 1.35);
      hoodSlope.translate(0, 0.88, -1.30);
      carBodyParts.push(hoodSlope);
      const roofCap = new THREE.BoxGeometry(1.50, 0.14, 1.85);
      roofCap.translate(0, 1.34, 0.18);
      carBodyParts.push(roofCap);
      const carBodyGeom = this.trackGeo(mergeSimpleGeometriesUint16(carBodyParts));

      const carTrimParts: THREE.BufferGeometry[] = [];
      // Dark tinted cabin greenhouse
      const cabinGlass = new THREE.BoxGeometry(1.54, 0.44, 2.05);
      cabinGlass.translate(0, 1.08, 0.18);
      carTrimParts.push(cabinGlass);
      // Front & rear dark bumpers
      const fBumper = new THREE.BoxGeometry(1.76, 0.22, 0.18);
      fBumper.translate(0, 0.34, -2.14);
      const rBumper = new THREE.BoxGeometry(1.76, 0.24, 0.18);
      rBumper.translate(0, 0.35, 2.14);
      carTrimParts.push(fBumper, rBumper);
      // 4 grounded tires (12-seg cylinder radius = 0.31 m, centered at y = 0.31 -> bottom vertex EXACTLY y = 0.0000 m!)
      for (const wx of [-0.84, 0.84]) {
        for (const wz of [-1.32, 1.32]) {
          const w = new THREE.CylinderGeometry(0.31, 0.31, 0.24, 12);
          w.rotateZ(Math.PI * 0.5);
          w.translate(wx, 0.31, wz);
          carTrimParts.push(w);
        }
      }
      const carTrimGeom = this.trackGeo(mergeSimpleGeometriesUint16(carTrimParts));

      const carBodyMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.42,
          metalness: 0.25,
          envMapIntensity: 0.50,
          emissive: 0x181c22,
          emissiveIntensity: 0.35,
        })
      );
      const carTrimMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x262c36,
          roughness: 0.32,
          metalness: 0.22,
          envMapIntensity: 0.45,
          emissive: 0x10141a,
          emissiveIntensity: 0.22,
        })
      );

      // Calibrated nocturnal car paint palette (ZERO flat black bodies!)
      const parkedCarColors: readonly number[] = [
        0xb8c0c8, // prata
        0xd8dce0, // branco pérola
        0x4e7294, // azul metálico
        0x963c3c, // vermelho vinho
        0x8c929a, // cinza aço
        0xd8dce0, // branco pérola
        0xb8c0c8, // prata
        0x4e7294, // azul metálico
        0x8c929a, // cinza aço
        0x963c3c, // vermelho vinho
        0xd8dce0, // branco pérola
        0xb8c0c8, // prata
      ];
      const carCount = 12;
      const carBodyInst = new THREE.InstancedMesh(carBodyGeom, carBodyMat, carCount);
      carBodyInst.name = 'rioMiranteParkedCarBodies';
      const carTrimInst = new THREE.InstancedMesh(carTrimGeom, carTrimMat, carCount);
      carTrimInst.name = 'rioMiranteParkedCarTrim';
      const cCarTmp = new THREE.Color();

      for (let i = 0; i < carCount; i++) {
        const u = i / (carCount - 1);
        const sCar = MIRANTE_S_CENTER - 46.0 + u * 92.0; // 12 well-spaced cars across main bay arc
        sampleRioSplineInto(fMir, sCar);
        const env = evalMiranteEnvelope(sCar);
        const hw = getRoadHalfWidth(sCar);
        const lat = -(hw + 12.2 * env); // outer curve of parking bay
        const wx = fMir.posX + fMir.rightX * lat;
        const wz = fMir.posZ + fMir.rightZ * lat;
        const yaw = headingYawFromFrame(fMir);

        this.dummy.position.set(wx, fMir.posY, wz); // tires strictly at y = yPista(s)!
        this.dummy.rotation.set(0, yaw, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        carBodyInst.setMatrixAt(i, this.dummy.matrix);
        carTrimInst.setMatrixAt(i, this.dummy.matrix);
        cCarTmp.setHex(parkedCarColors[i % parkedCarColors.length]);
        carBodyInst.setColorAt(i, cCarTmp);
      }
      carBodyInst.instanceMatrix.needsUpdate = true;
      carTrimInst.instanceMatrix.needsUpdate = true;
      if (carBodyInst.instanceColor) carBodyInst.instanceColor.needsUpdate = true;
      carBodyInst.computeBoundingSphere();
      carTrimInst.computeBoundingSphere();
      carBodyInst.frustumCulled = true;
      carTrimInst.frustumCulled = true;
      this.group.add(carBodyInst, carTrimInst);

      // 3. 3 Low Beach Kiosks + 9 Blue Umbrellas (#1d6fa5 & #2884bf) on Leblon Beach-Point Terrace
      const kioskParts: THREE.BufferGeometry[] = [];
      const kBase = new THREE.BoxGeometry(2.6, 1.12, 4.4);
      kBase.translate(0, 0.56, 0);
      const kCore = new THREE.BoxGeometry(1.9, 2.45, 3.2);
      kCore.translate(0.2, 1.225, 0);
      const kRoof = new THREE.BoxGeometry(3.4, 0.24, 5.2);
      kRoof.translate(-0.15, 2.68, 0);
      kioskParts.push(kBase, kCore, kRoof);
      const kioskGeom = this.trackGeo(mergeSimpleGeometriesUint16(kioskParts));
      const kioskMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xc2b8a8,
          roughness: 0.82,
          metalness: 0.05,
          emissive: 0x3b2c1a,
          emissiveIntensity: 0.32,
        })
      );

      const kioskSList: readonly number[] = [
        MIRANTE_S_CENTER - 48.0,
        MIRANTE_S_CENTER - 36.0,
        MIRANTE_S_CENTER - 24.0,
      ];
      const kioskInst = new THREE.InstancedMesh(kioskGeom, kioskMat, kioskSList.length);
      kioskInst.name = 'rioMiranteKiosks';
      for (let i = 0; i < kioskSList.length; i++) {
        const ks = kioskSList[i];
        sampleRioSplineInto(fMir, ks);
        const hw = getRoadHalfWidth(ks);
        const env = evalMiranteEnvelope(ks);
        const terraceInLat = -(hw + Math.max(2.8, 17.1 * env));
        const lat = terraceInLat - 2.4;
        this.dummy.position.set(
          fMir.posX + fMir.rightX * lat,
          fMir.posY + 0.10,
          fMir.posZ + fMir.rightZ * lat
        );
        this.dummy.rotation.set(0, headingYawFromFrame(fMir), 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        kioskInst.setMatrixAt(i, this.dummy.matrix);
      }
      kioskInst.instanceMatrix.needsUpdate = true;
      kioskInst.computeBoundingSphere();
      kioskInst.frustumCulled = true;
      this.group.add(kioskInst);

      // 9 Blue Beach Umbrellas / Awnings (#1d6fa5 and #2884bf) — pole + smooth 10-sided parasol canopy
      const umbParts: THREE.BufferGeometry[] = [];
      const uPole = new THREE.CylinderGeometry(0.05, 0.06, 2.35, 8);
      uPole.translate(0, 1.175, 0);
      // Low coastal umbrella canopy (wide flat octagonal dome, NOT a sharp cone!)
      const uTop = new THREE.CylinderGeometry(0.18, 1.55, 0.36, 10);
      uTop.translate(0, 2.32, 0);
      umbParts.push(uPole, uTop);
      const umbGeom = this.trackGeo(mergeSimpleGeometriesUint16(umbParts));
      const umbMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.78,
          metalness: 0.04,
          emissive: 0x0b2c44,
          emissiveIntensity: 0.28,
        })
      );

      const umbCount = 9;
      const umbInst = new THREE.InstancedMesh(umbGeom, umbMat, umbCount);
      umbInst.name = 'rioMiranteBlueUmbrellas';
      const cUmbA = new THREE.Color(0x1d6fa5);
      const cUmbB = new THREE.Color(0x2884bf);
      for (let i = 0; i < umbCount; i++) {
        const kIdx = Math.floor(i / 3);
        const localIdx = i % 3;
        const us = kioskSList[kIdx] + (localIdx - 1) * 3.8;
        sampleRioSplineInto(fMir, us);
        const hw = getRoadHalfWidth(us);
        const env = evalMiranteEnvelope(us);
        const terraceInLat = -(hw + Math.max(2.8, 17.1 * env));
        const lat = terraceInLat - (4.8 + (localIdx === 1 ? 0.9 : 0.0));
        this.dummy.position.set(
          fMir.posX + fMir.rightX * lat,
          fMir.posY + 0.10,
          fMir.posZ + fMir.rightZ * lat
        );
        this.dummy.rotation.set(0, i * 0.7, 0);
        const sc = 0.94 + (i % 3) * 0.07;
        this.dummy.scale.set(sc, sc, sc);
        this.dummy.updateMatrix();
        umbInst.setMatrixAt(i, this.dummy.matrix);
        umbInst.setColorAt(i, i % 2 === 0 ? cUmbA : cUmbB);
      }
      umbInst.instanceMatrix.needsUpdate = true;
      if (umbInst.instanceColor) umbInst.instanceColor.needsUpdate = true;
      umbInst.computeBoundingSphere();
      umbInst.frustumCulled = true;
      this.group.add(umbInst);
    }

    // ------------------------------------------------------------------------
    // 6. ELEVADO DAS BANDEIRAS (~890 m) & PONTE DA JOATINGA (~500 m)
    //    Concrete box-girder decks + New Jersey parapets + 1 InstancedMesh of piers in sea
    // ------------------------------------------------------------------------
    const elevatedSpans: { name: string; s0: number; s1: number }[] = [
      { name: 'ElevadoBandeiras', s0: RIO_ELEVADO_START_S, s1: RIO_ELEVADO_END_S },
      { name: 'PonteJoatinga', s0: RIO_PONTE_START_S, s1: RIO_PONTE_END_S },
    ];
    const pierCols: { x: number; y: number; z: number; h: number }[] = [];
    const pierCaps: { x: number; y: number; z: number; w: number; yaw: number }[] = [];
    const railPosts: { x: number; y: number; z: number }[] = [];

    for (const sp of elevatedSpans) {
      const i0 = sToRingIdx(sp.s0);
      const i1 = sToRingIdx(sp.s1);
      const rCount = i1 - i0 + 1;
      const gSegs = rCount - 1;
      if (gSegs <= 0) continue;

      const gCols = 10;
      const gPos = new Float32Array(rCount * gCols * 3);
      for (let li = 0; li < rCount; li++) {
        const f = frames[i0 + li];
        const hw = f.wallHalfW + 0.45;
        const gHalf = Math.max(2.9, f.halfRoadW - 0.55);
        const lats = [
          -f.wallHalfW + 0.04, -hw, -hw, -gHalf, gHalf, hw, hw,
          f.wallHalfW - 0.04, f.wallHalfW - 0.04, -f.wallHalfW + 0.04,
        ];
        const ys = [0.96, 0.96, -0.58, -1.75, -1.75, -0.58, 0.96, 0.96, -0.05, -0.05];
        const rBase = li * gCols;
        for (let k = 0; k < gCols; k++) {
          const p = (rBase + k) * 3;
          gPos[p] = f.posX + f.rightX * lats[k] + f.upX * ys[k];
          gPos[p + 1] = f.posY + f.rightY * lats[k] + f.upY * ys[k];
          gPos[p + 2] = f.posZ + f.rightZ * lats[k] + f.upZ * ys[k];
        }
      }
      const gIdx = new Uint16Array(gSegs * (gCols - 1) * 6);
      let gp = 0;
      for (let i = 0; i < gSegs; i++) {
        const r0 = i * gCols;
        const r1 = r0 + gCols;
        for (let k = 0; k < gCols - 1; k++) {
          const a0 = r0 + k;
          const b0 = a0 + 1;
          const a1 = r1 + k;
          const b1 = a1 + 1;
          gIdx[gp++] = a0; gIdx[gp++] = a1; gIdx[gp++] = b0;
          gIdx[gp++] = b0; gIdx[gp++] = a1; gIdx[gp++] = b1;
        }
      }
      const girderGeom = new THREE.BufferGeometry();
      girderGeom.setAttribute('position', new THREE.BufferAttribute(gPos, 3));
      girderGeom.setIndex(new THREE.BufferAttribute(gIdx, 1));
      girderGeom.computeVertexNormals();
      girderGeom.computeBoundingSphere();
      const girderMesh = new THREE.Mesh(this.trackGeo(girderGeom), concreteMat);
      girderMesh.name = `rio${sp.name}Deck`;
      girderMesh.renderOrder = 2;
      girderMesh.frustumCulled = true;
      this.group.add(girderMesh);

      // Metallic top guardrail strip along both sides
      const railPts = 4;
      const rPos = new Float32Array(rCount * railPts * 2 * 3);
      const rIdx = new Uint16Array(gSegs * 2 * 3 * 6);
      for (let li = 0; li < rCount; li++) {
        const f = frames[i0 + li];
        for (let sIdx = 0; sIdx < 2; sIdx++) {
          const side = sIdx === 0 ? -1 : 1;
          const baseLat = side * (f.wallHalfW + 0.18);
          const dL = [-0.07, -0.07, 0.07, 0.07];
          const yL = [1.02, 1.16, 1.16, 1.02];
          const vBase = sIdx * rCount * railPts + li * railPts;
          for (let k = 0; k < railPts; k++) {
            const p = (vBase + k) * 3;
            const lt = baseLat + dL[k];
            rPos[p] = f.posX + f.rightX * lt + f.upX * yL[k];
            rPos[p + 1] = f.posY + f.rightY * lt + f.upY * yL[k];
            rPos[p + 2] = f.posZ + f.rightZ * lt + f.upZ * yL[k];
          }
        }
      }
      let rp = 0;
      for (let sIdx = 0; sIdx < 2; sIdx++) {
        const vOff = sIdx * rCount * railPts;
        for (let i = 0; i < gSegs; i++) {
          const r0 = vOff + i * railPts;
          const r1 = r0 + railPts;
          for (let k = 0; k < railPts - 1; k++) {
            const a0 = r0 + k;
            const b0 = a0 + 1;
            const a1 = r1 + k;
            const b1 = a1 + 1;
            rIdx[rp++] = a0; rIdx[rp++] = b0; rIdx[rp++] = a1;
            rIdx[rp++] = b0; rIdx[rp++] = b1; rIdx[rp++] = a1;
          }
        }
      }
      const railGeom = new THREE.BufferGeometry();
      railGeom.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
      railGeom.setIndex(new THREE.BufferAttribute(rIdx, 1));
      railGeom.computeVertexNormals();
      railGeom.computeBoundingSphere();
      const railMesh = new THREE.Mesh(this.trackGeo(railGeom), bridgeRailMat);
      railMesh.name = `rio${sp.name}Rails`;
      railMesh.frustumCulled = true;
      this.group.add(railMesh);

      const fTmp = createRioSplineFrame();
      for (let s = sp.s0 + 18; s <= sp.s1 - 18; s += 26) {
        sampleRioSplineInto(fTmp, s);
        const colTopY = fTmp.posY - 1.35;
        const colBotY = OCEAN_Y - 15.0; // -16.35 m buried deep in ocean bed
        const colH = Math.max(4.0, colTopY - colBotY);
        const colY = colBotY + colH * 0.5;
        const spanHalf = fTmp.halfRoadW * 0.65;
        pierCols.push(
          { x: fTmp.posX - fTmp.rightX * spanHalf, y: colY, z: fTmp.posZ - fTmp.rightZ * spanHalf, h: colH },
          { x: fTmp.posX + fTmp.rightX * spanHalf, y: colY, z: fTmp.posZ + fTmp.rightZ * spanHalf, h: colH }
        );
        pierCaps.push({
          x: fTmp.posX,
          y: fTmp.posY - 1.70,
          z: fTmp.posZ,
          w: fTmp.wallHalfW * 1.9,
          yaw: headingYawFromFrame(fTmp),
        });
      }
      for (let s = sp.s0 + 6; s <= sp.s1 - 6; s += 10) {
        sampleRioSplineInto(fTmp, s);
        for (const side of [-1, 1] as const) {
          const lt = side * (fTmp.wallHalfW + 0.18);
          railPosts.push({
            x: fTmp.posX + fTmp.rightX * lt,
            y: fTmp.posY + 0.90,
            z: fTmp.posZ + fTmp.rightZ * lt,
          });
        }
      }
    }

    const pierColInst = new THREE.InstancedMesh(
      this.trackGeo(new THREE.CylinderGeometry(0.75, 0.96, 1.0, 8)),
      concreteMat,
      Math.max(1, pierCols.length)
    );
    pierColInst.name = 'rioJoaViaductPillars';
    for (let i = 0; i < pierCols.length; i++) {
      const c = pierCols[i];
      this.dummy.position.set(c.x, c.y, c.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1, c.h, 1);
      this.dummy.updateMatrix();
      pierColInst.setMatrixAt(i, this.dummy.matrix);
    }
    pierColInst.instanceMatrix.needsUpdate = true;
    pierColInst.computeBoundingSphere();
    pierColInst.frustumCulled = true;
    this.group.add(pierColInst);

    const pierCapInst = new THREE.InstancedMesh(
      this.trackGeo(new THREE.BoxGeometry(1.0, 1.05, 2.3)),
      concreteMat,
      Math.max(1, pierCaps.length)
    );
    pierCapInst.name = 'rioJoaViaductPierCaps';
    for (let i = 0; i < pierCaps.length; i++) {
      const c = pierCaps[i];
      this.dummy.position.set(c.x, c.y, c.z);
      this.dummy.rotation.set(0, c.yaw, 0);
      this.dummy.scale.set(c.w, 1, 1);
      this.dummy.updateMatrix();
      pierCapInst.setMatrixAt(i, this.dummy.matrix);
    }
    pierCapInst.instanceMatrix.needsUpdate = true;
    pierCapInst.computeBoundingSphere();
    pierCapInst.frustumCulled = true;
    this.group.add(pierCapInst);

    const railPostInst = new THREE.InstancedMesh(
      this.trackGeo(new THREE.BoxGeometry(0.12, 0.50, 0.12)),
      bridgeRailMat,
      Math.max(1, railPosts.length)
    );
    railPostInst.name = 'rioJoaViaductRailPosts';
    for (let i = 0; i < railPosts.length; i++) {
      const p = railPosts[i];
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      railPostInst.setMatrixAt(i, this.dummy.matrix);
    }
    railPostInst.instanceMatrix.needsUpdate = true;
    railPostInst.computeBoundingSphere();
    railPostInst.frustumCulled = true;
    this.group.add(railPostInst);

    // ------------------------------------------------------------------------
    // 7. TWO SOLID REAL TUNNELS (joa_tunel_sc ~260 m & joa_tunel_joa ~420 m)
    //    - Inner arched concrete vault: width = 8.80 m (2*3.60 + 1.60), crown = 6.20 m
    //      #7c8086, roughness 0.82, FrontSide inward CCW, baked Rioluz bounce (ZERO black interior!)
    //    - Rioluz LED 4500K-5000K (#e8f1ff, emissiveIntensity 1.6), dense in first 30 m of each portal
    //    - Watertight solid rock massif buried to OCEAN_Y - 25 m + recessed thick granite headwall
    //      plugs around every portal -> ZERO floating arch, ZERO sky leaks!
    // ------------------------------------------------------------------------
    const TUNNEL_INNER_HALF_W = 4.40; // 2 * 3.60 + 1.60 = 8.80 m exact internal width
    const TUNNEL_CROWN_H = 6.20;      // 6.20 m exact crown height
    const TUNNEL_WALL_STRAIGHT_H = 2.50;
    const TUNNEL_ARCH_RISE = TUNNEL_CROWN_H - TUNNEL_WALL_STRAIGHT_H; // 3.70 m

    // 11-point smooth arched cross-section (k = 0..10: left floor -> left wall -> semicircular crown -> right wall -> right floor)
    const vaultProfileLat: number[] = [];
    const vaultProfileY: number[] = [];
    const vaultProfileU: number[] = [];
    vaultProfileLat.push(-TUNNEL_INNER_HALF_W, -TUNNEL_INNER_HALF_W);
    vaultProfileY.push(-0.45, TUNNEL_WALL_STRAIGHT_H);
    vaultProfileU.push(0.0, 0.9);
    const archSteps = 6; // 7 points from π down to 0
    for (let a = 1; a < archSteps; a++) {
      const theta = Math.PI * (1 - a / archSteps);
      vaultProfileLat.push(Math.cos(theta) * TUNNEL_INNER_HALF_W);
      vaultProfileY.push(TUNNEL_WALL_STRAIGHT_H + Math.sin(theta) * TUNNEL_ARCH_RISE);
      vaultProfileU.push(0.9 + (a / archSteps) * 4.0);
    }
    vaultProfileLat.push(TUNNEL_INNER_HALF_W, TUNNEL_INNER_HALF_W);
    vaultProfileY.push(TUNNEL_WALL_STRAIGHT_H, -0.45);
    vaultProfileU.push(4.9, 5.8);
    const vPts = vaultProfileLat.length; // 9 points

    const tunnelInnerMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: tunnelConcreteTex,
        color: 0x7c8086,
        vertexColors: true,
        roughness: 0.82,
        metalness: 0.04,
        envMapIntensity: 0.24,
        // Coherent interior Rioluz bounce light so arched concrete walls read crisply with ZERO PointLights!
        emissive: 0x5d6774,
        emissiveIntensity: 0.36,
        side: THREE.FrontSide,
      })
    );
    const tunnelMassifMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: gnaisseDiffTex,
        bumpMap: gnaisseBumpTex,
        bumpScale: 1.45,
        roughnessMap: gnaisseRoughTex,
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.24,
        emissive: 0x262930,
        emissiveIntensity: 0.38,
        flatShading: false,
        side: THREE.FrontSide,
        fog: true,
      })
    );
    const tunnelPortalMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x8b929c,
        roughness: 0.80,
        metalness: 0.06,
        emissive: 0x232830,
        emissiveIntensity: 0.08,
      })
    );
    const tunnelScSignMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: tunnelScSignTex,
        roughness: 0.45,
        metalness: 0.12,
        emissive: 0x6b3a0a,
        emissiveIntensity: 0.45,
      })
    );
    const tunnelJoaSignMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: tunnelJoaSignTex,
        roughness: 0.45,
        metalness: 0.12,
        emissive: 0x6b3a0a,
        emissiveIntensity: 0.45,
      })
    );
    // Rioluz 4500K–5000K cool-neutral white LED luminaires (#e8f1ff, emissiveIntensity 1.6)
    this.tunnelLedMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf4f8ff,
        emissive: 0xe8f1ff,
        emissiveIntensity: 1.6,
        roughness: 0.22,
        metalness: 0.05,
      })
    );

    const tLedMats: THREE.Matrix4[] = [];
    const tCatEyeMats: THREE.Matrix4[] = [];
    const cRockDark = new THREE.Color(0x5a5650);
    const cRockLight = new THREE.Color(0x746d64);
    const cMassifForest = new THREE.Color(0x2f4d36);
    const cTmpRock = new THREE.Color();
    const fT = createRioSplineFrame();

    for (let tIdx = 0; tIdx < RIO_TUNNEL_RANGES.length; tIdx++) {
      const tun = RIO_TUNNEL_RANGES[tIdx];
      const tStartRing = sToRingIdx(tun.startS);
      const tEndRing = sToRingIdx(tun.endS);
      const tRings = tEndRing - tStartRing + 1;
      const vSegs = tRings - 1;
      if (vSegs <= 0) continue;

      // 7a. Inner Arched Concrete Vault (8.80 m x 6.20 m, FrontSide inward CCW, Uint16)
      const vPos = new Float32Array(tRings * vPts * 3);
      const vCol = new Float32Array(tRings * vPts * 3);
      const vUv = new Float32Array(tRings * vPts * 2);
      for (let li = 0; li < tRings; li++) {
        const f = frames[tStartRing + li];
        const vCoord = (f.s - tun.startS) / 10.0;
        const tExt = li === 0 ? -2.2 : li === tRings - 1 ? 2.2 : 0;
        const bx = f.posX + f.tangentX * tExt;
        const by = f.posY + f.tangentY * tExt;
        const bz = f.posZ + f.tangentZ * tExt;
        const rBase = li * vPts;
        // Subtle longitudinal LED pools every 12 m
        const ledPool = 0.88 + 0.12 * Math.cos(((f.s - tun.startS) / 12.0) * Math.PI * 2);
        for (let k = 0; k < vPts; k++) {
          const p = (rBase + k) * 3;
          const lt = vaultProfileLat[k];
          const py = vaultProfileY[k];
          vPos[p] = bx + f.rightX * lt + f.upX * py;
          vPos[p + 1] = by + f.rightY * lt + f.upY * py;
          vPos[p + 2] = bz + f.rightZ * lt + f.upZ * py;
          vUv[(rBase + k) * 2] = vaultProfileU[k];
          vUv[(rBase + k) * 2 + 1] = vCoord;

          // Brighter upper arch near the dual LED rows, gently darker near road curb
          const hFactor = clamp01(py / TUNNEL_CROWN_H);
          const lum = (0.72 + 0.34 * hFactor) * ledPool;
          vCol[p] = lum * 0.96;
          vCol[p + 1] = lum * 0.98;
          vCol[p + 2] = lum * 1.02;
        }
      }
      const vIdx = new Uint16Array(vSegs * (vPts - 1) * 6);
      let vp = 0;
      for (let i = 0; i < vSegs; i++) {
        const r0 = i * vPts;
        const r1 = r0 + vPts;
        for (let k = 0; k < vPts - 1; k++) {
          const a0 = r0 + k;
          const b0 = a0 + 1;
          const a1 = r1 + k;
          const b1 = a1 + 1;
          // Inward-facing FrontSide CCW:
          // (a1 - a0) = +T; (b0 - a0) = +C (up on left wall, +R on ceiling, down on right wall)
          // T × C points STRICTLY INWARD (+R on left wall, -U on ceiling, -R on right wall)!
          vIdx[vp++] = a0; vIdx[vp++] = a1; vIdx[vp++] = b0;
          vIdx[vp++] = b0; vIdx[vp++] = a1; vIdx[vp++] = b1;
        }
      }
      const vaultGeom = new THREE.BufferGeometry();
      vaultGeom.setAttribute('position', new THREE.BufferAttribute(vPos, 3));
      vaultGeom.setAttribute('color', new THREE.BufferAttribute(vCol, 3));
      vaultGeom.setAttribute('uv', new THREE.BufferAttribute(vUv, 2));
      vaultGeom.setIndex(new THREE.BufferAttribute(vIdx, 1));
      vaultGeom.computeVertexNormals();
      vaultGeom.computeBoundingSphere();
      const vaultMesh = new THREE.Mesh(this.trackGeo(vaultGeom), tunnelInnerMat);
      vaultMesh.name = `rioTunnelVault_${tun.id}`;
      vaultMesh.renderOrder = 3;
      vaultMesh.frustumCulled = true;
      this.group.add(vaultMesh);

      // 7b. ORGANIC SLOPED GRANITE PROMONTORY MASSIF FOR JOÁ TUNNELS (ZERO 90° BREAD-LOAF WALLS!)
      //     - Core massif spans [tun.startS + 0.5, tun.endS - 0.5] rising back at a natural 34°–40°
      //       longitudinal rock slope from a low 4–6 m rock brow over the concrete portal arch up to
      //       +56..+66 m mountain crown ~62 m inside the tunnel.
      //     - Right (+landDir) continental skirt extends +172 m (140–200 m) with irregular shoulders
      //       fusing seamlessly into the Tijuca/Joatinga cordilheira (ZERO floating isolated block!).
      //     - Left (+seaDir) coastal skirt descends at ~38° down to buried OCEAN_Y - 25 m (-26.35 m)
      //       enveloping the twin parallel Joá viaduct without slicing straight across.
      //     - 55 m longitudinal sloped approach & exit flanking rock wings ([startS - 55 .. startS + 0.5]
      //       and [endS - 0.5 .. endS + 55]) strictly OUTSIDE the free road corridor & twin portal,
      //       leaving BOTH the 8.80 x 6.20 m portal mouth and roadway 100% OPEN!
      const mStartS = tun.startS + 0.5;
      const mEndS = tun.endS - 0.5;
      const mSegs = Math.max(14, Math.ceil((mEndS - mStartS) / 9.5));
      const mRings = mSegs + 1;
      const mCols = 15;
      const buriedBaseY = OCEAN_Y - 25.0; // -26.35 m strictly buried!
      const wingLenM = 55.0;
      const wingSegs = 7;
      const wingRings = wingSegs + 1;

      // 15 asymmetric cross-section columns: sea (-56 m) -> tunnel arch -> continental fusion (+172 m)
      const outerLats: readonly number[] = [
        -56, -44, -33, -23, -15, -8.5, -4.65, 0, 5.5, 14, 30, 56, 92, 132, 172,
      ];
      // Peak heights deep inside mountain crown (modulated longitudinally by 37° slope from portal brow!)
      const outerPeakH: readonly number[] = [
        -99, 6, 18, 30, 40, 48, 54, 58, 62, 64, 60, 50, 34, 16, -99,
      ];
      // Low organic rock brow height right at the portal cut (smooth 4–6 m overburden over concrete arch!)
      const outerPortalH: readonly number[] = [
        -99, 1, 7, 13, 15, 13, 11.5, 11.0, 12.5, 18, 28, 36, 26, 12, -99,
      ];
      const outerGreen: readonly number[] = [
        0.04, 0.14, 0.28, 0.44, 0.58, 0.68, 0.74, 0.78, 0.80, 0.78, 0.72, 0.60, 0.44, 0.24, 0.06,
      ];

      // 15 inner portal cutout ring points tracing the EXACT outer arch perimeter (ZERO triangles inside hole!)
      const cutHW = TUNNEL_INNER_HALF_W + 0.25; // 4.65 m
      const cutRise = TUNNEL_ARCH_RISE + 0.25;  // 3.95 m -> crown = 6.45 m
      const innerLats: readonly number[] = [
        -56, -44, -33, -23, -15, -cutHW,
        -cutHW, 0, cutHW,
        cutHW, 30, 56, 92, 132, 172,
      ];
      const innerYsRel: readonly number[] = [
        -99, -99, -99, -99, -99, -0.45,
        TUNNEL_WALL_STRAIGHT_H + cutRise * 0.55,
        TUNNEL_WALL_STRAIGHT_H + cutRise,
        TUNNEL_WALL_STRAIGHT_H + cutRise * 0.55,
        -0.45, -99, -99, -99, -99, -99,
      ];

      // Right continental wing (+landDir, cols 9..14 = 6 cols + inner edge at cutHW+0.35 = 7 cols)
      // Left coastal spur (+seaDir, cols 0..3 = [-56, -44, -33, -23] + inner toe -19.5 = 5 cols,
      //   strictly outside BOTH the main road AND the -15 m duplicated parallel Joá portal!)
      const rWingCols = 7;
      const lWingCols = 5;
      const rWingLats: readonly number[] = [cutHW + 0.45, 14, 30, 56, 92, 132, 172];
      const rWingRefIdx: readonly number[] = [8, 9, 10, 11, 12, 13, 14];
      const lWingLats: readonly number[] = [-56, -44, -33, -23, -19.5];
      const lWingRefIdx: readonly number[] = [0, 1, 2, 3, 3];

      const shellVerts = mRings * mCols;
      const capVerts = mCols * 2;
      const rWingVerts = wingRings * rWingCols;
      const lWingVerts = wingRings * lWingCols;
      const totalMVerts = shellVerts + capVerts * 2 + rWingVerts * 2 + lWingVerts * 2;

      const shellTris = mSegs * (mCols - 1) * 2;
      const capTris = (mCols - 1) * 2;
      const rWingTris = wingSegs * (rWingCols - 1) * 2;
      const lWingTris = wingSegs * (lWingCols - 1) * 2;
      const totalMTris = shellTris + capTris * 2 + rWingTris * 2 + lWingTris * 2;

      const mPos = new Float32Array(totalMVerts * 3);
      const mCol = new Float32Array(totalMVerts * 3);
      const mUv = new Float32Array(totalMVerts * 2);
      const mIdx = new Uint16Array(totalMTris * 3);

      const mFrames: RioSplineFrame[] = new Array(mRings);
      for (let li = 0; li < mRings; li++) {
        const s = mStartS + (li / mSegs) * (mEndS - mStartS);
        const f = createRioSplineFrame();
        sampleRioSplineInto(f, s);
        mFrames[li] = f;
        const hLen = Math.max(1e-9, Math.hypot(f.tangentX, f.tangentZ));
        const rx = -f.tangentZ / hLen;
        const rz = f.tangentX / hLen;
        const rBase = li * mCols;

        // Smooth 34°–40° longitudinal rock slope climbing from low portal brow into full mountain crest
        const distIn = Math.min(s - mStartS, mEndS - s);
        const longSlopeT = smoothstep(0, 62.0, distIn);

        for (let k = 0; k < mCols; k++) {
          const lat = outerLats[k];
          const isToe = k === 0 || k === mCols - 1;
          // Smooth multi-frequency irregular granite shoulders (ZERO flat straight roofline!)
          const organicWave =
            isToe
              ? 0
              : Math.sin(s * 0.024 + k * 0.85 + tIdx * 1.9) * 4.2 +
                Math.cos(s * 0.052 - k * 1.2 + tIdx * 3.1) * 2.4;
          const targetRelH = lerp(outerPortalH[k], outerPeakH[k], longSlopeT) + organicWave;
          const minArchClear = Math.abs(lat) <= 6.5 ? f.posY + TUNNEL_CROWN_H + 2.4 : buriedBaseY;
          const wy = isToe ? buriedBaseY : Math.max(minArchClear, f.posY + targetRelH);

          const vIdx = rBase + k;
          const p = vIdx * 3;
          mPos[p] = f.posX + rx * lat;
          mPos[p + 1] = wy;
          mPos[p + 2] = f.posZ + rz * lat;
          mUv[vIdx * 2] = (lat + 56) / 18.0;
          mUv[vIdx * 2 + 1] = (s - mStartS) / 18.0;

          const rMix = 0.5 + 0.35 * Math.sin(s * 0.038 + k * 1.1 + tIdx);
          cTmpRock.copy(cRockDark).lerp(cRockLight, clamp01(rMix));
          const gMix = outerGreen[k] * smoothstep(f.posY + 12, f.posY + 44, wy);
          cTmpRock.lerp(cMassifForest, gMix * 0.76);
          mCol[p] = cTmpRock.r;
          mCol[p + 1] = cTmpRock.g;
          mCol[p + 2] = cTmpRock.b;
        }
      }

      // Outer mountain shell triangles (FrontSide CCW outward: R × T = +Y)
      let mp = 0;
      for (let i = 0; i < mSegs; i++) {
        const r0 = i * mCols;
        const r1 = r0 + mCols;
        for (let k = 0; k < mCols - 1; k++) {
          const a0 = r0 + k;
          const b0 = a0 + 1;
          const a1 = r1 + k;
          const b1 = a1 + 1;
          mIdx[mp++] = a0; mIdx[mp++] = b0; mIdx[mp++] = a1;
          mIdx[mp++] = b0; mIdx[mp++] = b1; mIdx[mp++] = a1;
        }
      }

      // Front & Back LOW-BROW ANNULAR PORTAL SEAM CAPS — 100% open portal mouth, only ~4–6 m rock brow!
      const writeAnnularCap = (ringIdx: number, capOffsetVert: number, faceBackward: boolean): void => {
        const f = mFrames[ringIdx];
        const hLen = Math.max(1e-9, Math.hypot(f.tangentX, f.tangentZ));
        const rx = -f.tangentZ / hLen;
        const rz = f.tangentX / hLen;
        const outerRingBase = ringIdx * mCols;

        for (let k = 0; k < mCols; k++) {
          const srcV = outerRingBase + k;
          const srcP = srcV * 3;
          const dstOuterV = capOffsetVert + mCols + k;
          const dstOuter = dstOuterV * 3;
          mPos[dstOuter] = mPos[srcP];
          mPos[dstOuter + 1] = mPos[srcP + 1];
          mPos[dstOuter + 2] = mPos[srcP + 2];
          mCol[dstOuter] = mCol[srcP];
          mCol[dstOuter + 1] = mCol[srcP + 1];
          mCol[dstOuter + 2] = mCol[srcP + 2];
          mUv[dstOuterV * 2] = (outerLats[k] + 56) / 16.0;
          mUv[dstOuterV * 2 + 1] = (mPos[srcP + 1] - f.posY) / 14.0;

          const iLat = innerLats[k];
          const iY = innerYsRel[k] < -50 ? buriedBaseY : f.posY + innerYsRel[k];
          const dstInnerV = capOffsetVert + k;
          const dstInner = dstInnerV * 3;
          mPos[dstInner] = f.posX + rx * iLat;
          mPos[dstInner + 1] = iY;
          mPos[dstInner + 2] = f.posZ + rz * iLat;
          mUv[dstInnerV * 2] = (iLat + 56) / 16.0;
          mUv[dstInnerV * 2 + 1] = (iY - f.posY) / 14.0;

          cTmpRock.copy(cRockDark).lerp(cRockLight, 0.58);
          mCol[dstInner] = cTmpRock.r;
          mCol[dstInner + 1] = cTmpRock.g;
          mCol[dstInner + 2] = cTmpRock.b;
        }

        for (let k = 0; k < mCols - 1; k++) {
          const i0 = capOffsetVert + k;
          const i1 = i0 + 1;
          const o0 = capOffsetVert + mCols + k;
          const o1 = o0 + 1;
          if (faceBackward) {
            mIdx[mp++] = i0; mIdx[mp++] = i1; mIdx[mp++] = o0;
            mIdx[mp++] = i1; mIdx[mp++] = o1; mIdx[mp++] = o0;
          } else {
            mIdx[mp++] = i0; mIdx[mp++] = o0; mIdx[mp++] = i1;
            mIdx[mp++] = i1; mIdx[mp++] = o0; mIdx[mp++] = o1;
          }
        }
      };

      writeAnnularCap(0, shellVerts, true);
      writeAnnularCap(mRings - 1, shellVerts + capVerts, false);

      // Helper: build 55 m sloped longitudinal approach/exit flanking wings strictly outside road corridor!
      const writeSlopedFlankWing = (
        sFrom: number,
        sTo: number,
        isApproach: boolean,
        wingLats: readonly number[],
        refCols: readonly number[],
        baseVertOffset: number
      ): void => {
        const wCols = wingLats.length;
        const seamRingIdx = isApproach ? 0 : mRings - 1;
        const seamRingBase = seamRingIdx * mCols;
        const fW = createRioSplineFrame();

        for (let li = 0; li < wingRings; li++) {
          const u = li / wingSegs; // 0 = sFrom -> 1 = sTo
          const s = sFrom + u * (sTo - sFrom);
          // distRatio: 0 at outer tip (55 m away), 1 at portal seam!
          const seamT = isApproach ? u : 1 - u;
          // Smooth 32°–38° natural mountain shoulder slope from portal seam down into ground
          const slopeEnv = Math.pow(smoothstep(0, 1, seamT), 1.15);
          sampleRioSplineInto(fW, s);
          const hLen = Math.max(1e-9, Math.hypot(fW.tangentX, fW.tangentZ));
          const rx = -fW.tangentZ / hLen;
          const rz = fW.tangentX / hLen;

          for (let k = 0; k < wCols; k++) {
            const lat = wingLats[k];
            const isOuterToe =
              (wingLats[0] < 0 && (k === 0 || k === wCols - 1)) ||
              (wingLats[0] > 0 && (k === 0 || k === wCols - 1));
            const wx = fW.posX + rx * lat;
            const wz = fW.posZ + rz * lat;

            let wy: number;
            if (isOuterToe && ((wingLats[0] < 0 && k === 0) || (wingLats[0] > 0 && k === wCols - 1))) {
              wy = buriedBaseY;
            } else if (wingLats[0] > 0 && k === 0) {
              // Inner right road-side skirt hugs just outside the curb & tapers cleanly below roadY
              const seamInnerY = mPos[(seamRingBase + refCols[0]) * 3 + 1];
              wy = lerp(fW.posY - 2.6, Math.min(seamInnerY, fW.posY + 7.5), slopeEnv);
            } else if (wingLats[0] < 0 && k === wCols - 1) {
              // Inner left coastal spur toe strictly outside the -15 m twin parallel Joá viaduct
              wy = buriedBaseY;
            } else {
              const seamY = mPos[(seamRingBase + refCols[k]) * 3 + 1];
              const baseGroundY = wingLats[0] < 0 ? buriedBaseY : Math.max(buriedBaseY, fW.posY - 3.5);
              const shoulderWave =
                Math.sin(s * 0.032 + k * 1.1 + tIdx) * 2.8 * slopeEnv * (1 - slopeEnv * 0.6);
              wy = lerp(baseGroundY, seamY, slopeEnv) + shoulderWave;
            }

            // Strictly obey global anti-clipping rule so 55 m wings NEVER intrude on road or portals!
            wy = clampOutsideRoadCorridor(wx, wy, wz, s);

            const vIdx = baseVertOffset + li * wCols + k;
            const p = vIdx * 3;
            mPos[p] = wx;
            mPos[p + 1] = wy;
            mPos[p + 2] = wz;
            mUv[vIdx * 2] = (lat + 56) / 18.0;
            mUv[vIdx * 2 + 1] = (s - mStartS) / 18.0;

            const rMix = 0.5 + 0.30 * Math.sin(s * 0.04 + k * 0.9);
            cTmpRock.copy(cRockDark).lerp(cRockLight, clamp01(rMix));
            const gMix = smoothstep(fW.posY + 8, fW.posY + 34, wy) * 0.72;
            cTmpRock.lerp(cMassifForest, gMix);
            mCol[p] = cTmpRock.r;
            mCol[p + 1] = cTmpRock.g;
            mCol[p + 2] = cTmpRock.b;
          }
        }

        // FrontSide CCW upward: (+R) × (+T) = +Y
        for (let i = 0; i < wingSegs; i++) {
          const r0 = baseVertOffset + i * wCols;
          const r1 = r0 + wCols;
          for (let k = 0; k < wCols - 1; k++) {
            const a0 = r0 + k;
            const b0 = a0 + 1;
            const a1 = r1 + k;
            const b1 = a1 + 1;
            mIdx[mp++] = a0; mIdx[mp++] = b0; mIdx[mp++] = a1;
            mIdx[mp++] = b0; mIdx[mp++] = b1; mIdx[mp++] = a1;
          }
        }
      };

      const wingBase0 = shellVerts + capVerts * 2;
      // Entrance 55 m sloped wings (right continental + left coastal spur)
      writeSlopedFlankWing(mStartS - wingLenM, mStartS, true, rWingLats, rWingRefIdx, wingBase0);
      writeSlopedFlankWing(mStartS - wingLenM, mStartS, true, lWingLats, lWingRefIdx, wingBase0 + rWingVerts);
      // Exit 55 m sloped wings (right continental + left coastal spur)
      writeSlopedFlankWing(mEndS, mEndS + wingLenM, false, rWingLats, rWingRefIdx, wingBase0 + rWingVerts + lWingVerts);
      writeSlopedFlankWing(mEndS, mEndS + wingLenM, false, lWingLats, lWingRefIdx, wingBase0 + rWingVerts * 2 + lWingVerts);

      const massifGeom = new THREE.BufferGeometry();
      massifGeom.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
      massifGeom.setAttribute('color', new THREE.BufferAttribute(mCol, 3));
      massifGeom.setAttribute('uv', new THREE.BufferAttribute(mUv, 2));
      massifGeom.setIndex(new THREE.BufferAttribute(mIdx, 1));
      massifGeom.computeVertexNormals();
      massifGeom.computeBoundingSphere();
      const massifMesh = new THREE.Mesh(this.trackGeo(massifGeom), tunnelMassifMat);
      massifMesh.name = `rioTunnelMassif_${tun.id}`;
      massifMesh.frustumCulled = true;
      this.group.add(massifMesh);

      // 7c. CLEAN ARCHITECTURAL CONCRETE PORTAL COLLARS (OPEN ARCH ONLY — ZERO SOLID PLUGS!)
      const portalDefs: { s: number; isEntry: boolean }[] = [
        { s: tun.startS, isEntry: true },
        { s: tun.endS, isEntry: false },
      ];
      for (const pd of portalDefs) {
        const fP = createRioSplineFrame();
        sampleRioSplineInto(fP, pd.s);
        const pGroup = new THREE.Group();
        pGroup.name = `rioTunnelPortal_${tun.id}_${pd.isEntry ? 'in' : 'out'}`;
        orientToFrame(pGroup, fP);

        const archHole = new THREE.Path();
        const holeHW = TUNNEL_INNER_HALF_W + 0.08;
        archHole.moveTo(-holeHW, -0.5);
        archHole.lineTo(-holeHW, TUNNEL_WALL_STRAIGHT_H);
        for (let a = 1; a < archSteps; a++) {
          const theta = Math.PI * (1 - a / archSteps);
          archHole.lineTo(
            Math.cos(theta) * holeHW,
            TUNNEL_WALL_STRAIGHT_H + Math.sin(theta) * (TUNNEL_ARCH_RISE + 0.08)
          );
        }
        archHole.lineTo(holeHW, TUNNEL_WALL_STRAIGHT_H);
        archHole.lineTo(holeHW, -0.5);
        archHole.closePath();

        // Thin U-shaped concrete portal arch collar strictly outside the open 8.80 m x 6.20 m mouth
        const frameOuterW = TUNNEL_INNER_HALF_W + 2.4;
        const frameTopY = TUNNEL_CROWN_H + 2.6;
        const frameShape = new THREE.Shape();
        frameShape.moveTo(-frameOuterW, -2.5);
        frameShape.lineTo(-holeHW, -2.5);
        frameShape.lineTo(-holeHW, TUNNEL_WALL_STRAIGHT_H);
        for (let a = 1; a < archSteps; a++) {
          const theta = Math.PI * (1 - a / archSteps);
          frameShape.lineTo(
            Math.cos(theta) * holeHW,
            TUNNEL_WALL_STRAIGHT_H + Math.sin(theta) * (TUNNEL_ARCH_RISE + 0.08)
          );
        }
        frameShape.lineTo(holeHW, TUNNEL_WALL_STRAIGHT_H);
        frameShape.lineTo(holeHW, -2.5);
        frameShape.lineTo(frameOuterW, -2.5);
        frameShape.lineTo(frameOuterW, frameTopY);
        frameShape.lineTo(-frameOuterW, frameTopY);
        frameShape.closePath();

        const frameGeom = this.trackGeo(
          new THREE.ExtrudeGeometry(frameShape, {
            depth: 2.6,
            bevelEnabled: false,
            curveSegments: 1,
          })
        );
        const frameMesh = new THREE.Mesh(frameGeom, tunnelPortalMat);
        frameMesh.position.set(0, 0, pd.isEntry ? -1.8 : -0.8);
        pGroup.add(frameMesh);

        if (pd.isEntry) {
          const plaque = new THREE.Mesh(
            this.trackGeo(new THREE.PlaneGeometry(7.6, 1.55)),
            tIdx === 0 ? tunnelScSignMat : tunnelJoaSignMat
          );
          plaque.position.set(0, TUNNEL_CROWN_H + 1.45, 0.88);
          pGroup.add(plaque);
        }

        this.group.add(pGroup);
      }

      // 7d. Rioluz 4500K-5000K LED Luminaires (2 longitudinal rows, dense in first 30 m of each portal!)
      //     + Reflective cat's-eyes along curbs & centerline
      let sCursor = tun.startS + 4.0;
      while (sCursor <= tun.endS - 4.0) {
        sampleRioSplineInto(fT, sCursor);
        basisX.set(fT.rightX, fT.rightY, fT.rightZ).normalize();
        basisY.set(fT.upX, fT.upY, fT.upZ).normalize();
        basisZ.set(-fT.tangentX, -fT.tangentY, -fT.tangentZ).normalize();
        orientMatrix.makeBasis(basisX, basisY, basisZ);

        // 2 continuous rows along the upper arch shoulders (lat = ±2.15 m, y = 5.65 m)
        for (const lx of [-2.15, 2.15]) {
          const m = orientMatrix.clone();
          m.setPosition(
            fT.posX + fT.rightX * lx + fT.upX * 5.65,
            fT.posY + fT.rightY * lx + fT.upY * 5.65,
            fT.posZ + fT.rightZ * lx + fT.upZ * 5.65
          );
          tLedMats.push(m);
        }

        // Roadway reflective cat's-eyes along both borders & center
        for (const cx of [-fT.halfRoadW + 0.12, 0, fT.halfRoadW - 0.12]) {
          const m = orientMatrix.clone();
          m.setPosition(
            fT.posX + fT.rightX * cx + fT.upX * 0.05,
            fT.posY + fT.rightY * cx + fT.upY * 0.05,
            fT.posZ + fT.rightZ * cx + fT.upZ * 0.05
          );
          tCatEyeMats.push(m);
        }

        // Dense adaptation spacing (5.0 m) in the first & last 30 m of each tunnel, 11.5 m in core!
        const distFromIn = sCursor - tun.startS;
        const distFromOut = tun.endS - sCursor;
        const nearPortal = distFromIn <= 30.0 || distFromOut <= 30.0;
        sCursor += nearPortal ? 5.0 : 11.5;
      }
    }

    const tLedInst = new THREE.InstancedMesh(
      this.trackGeo(new THREE.BoxGeometry(0.28, 0.10, 2.8)),
      this.tunnelLedMat,
      Math.max(1, tLedMats.length)
    );
    tLedInst.name = 'rioJoaTunnelsLed4500K';
    for (let i = 0; i < tLedMats.length; i++) tLedInst.setMatrixAt(i, tLedMats[i]);
    tLedInst.instanceMatrix.needsUpdate = true;
    tLedInst.computeBoundingSphere();
    tLedInst.frustumCulled = true;
    this.group.add(tLedInst);

    const catEyeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xdbeafe,
        emissiveIntensity: 1.5,
        roughness: 0.25,
        metalness: 0.1,
      })
    );
    const tCatEyeInst = new THREE.InstancedMesh(
      this.trackGeo(new THREE.BoxGeometry(0.14, 0.06, 0.22)),
      catEyeMat,
      Math.max(1, tCatEyeMats.length)
    );
    tCatEyeInst.name = 'rioJoaTunnelsCatEyes';
    for (let i = 0; i < tCatEyeMats.length; i++) tCatEyeInst.setMatrixAt(i, tCatEyeMats[i]);
    tCatEyeInst.instanceMatrix.needsUpdate = true;
    tCatEyeInst.computeBoundingSphere();
    tCatEyeInst.frustumCulled = true;
    this.group.add(tCatEyeInst);

    // ------------------------------------------------------------------------
    // 7e. DUPLICATED COMPLEXO DO JOÁ — ORIGINAL 1971 DOUBLE-DECK ELEVADO + PARALLEL PONTE + TWIN PORTALS
    //     Runs strictly parallel at +15.0 m in +seaDir (-R, left over the Atlantic) in <= 6 draw calls:
    //       1. rioJoa1971DoubleDeck (upper + lower stacked 1971 decks merged into 1 Uint16 mesh)
    //       2. rioJoaParallelPonte (parallel Joatinga canal bridge deck, 1 Uint16 mesh)
    //       3. rioJoaTwinPortalsConcrete (4 parallel tunnel portal collars merged into 1 Uint16 mesh)
    //       4. rioJoaTwinPortalsBacking (4 shadowed parallel tunnel mouths merged into 1 Uint16 mesh)
    //       5. rioJoaParallelPiers (all parallel ocean piers + crossbeams, 1 InstancedMesh)
    //       6. rioJoaParallelLights (subtle parallel viaduct deck lamps, 1 InstancedMesh)
    // ------------------------------------------------------------------------
    {
      const PARALLEL_LAT = -15.0; // +15.0 m in +seaDir (-R)
      const pHalfW = 4.3;

      const buildExtrudedDeckAtOffset = (
        sStart: number,
        sEnd: number,
        latCenter: number,
        yOffset: number,
        deckDepth: number
      ): THREE.BufferGeometry => {
        const i0 = sToRingIdx(sStart);
        const i1 = sToRingIdx(sEnd);
        const rCount = Math.max(2, i1 - i0 + 1);
        const segs = rCount - 1;
        const dCols = 8;
        const dPos = new Float32Array(rCount * dCols * 3);
        const lats = [
          latCenter - pHalfW + 0.15, latCenter - pHalfW, latCenter - pHalfW,
          latCenter - pHalfW + 0.85, latCenter + pHalfW - 0.85,
          latCenter + pHalfW, latCenter + pHalfW, latCenter + pHalfW - 0.15,
        ];
        const ys = [
          yOffset + 0.92, yOffset + 0.92, yOffset - 0.45,
          yOffset - deckDepth, yOffset - deckDepth,
          yOffset - 0.45, yOffset + 0.92, yOffset + 0.92,
        ];
        for (let li = 0; li < rCount; li++) {
          const f = frames[i0 + li];
          const rBase = li * dCols;
          for (let k = 0; k < dCols; k++) {
            const p = (rBase + k) * 3;
            dPos[p] = f.posX + f.rightX * lats[k] + f.upX * ys[k];
            dPos[p + 1] = f.posY + f.rightY * lats[k] + f.upY * ys[k];
            dPos[p + 2] = f.posZ + f.rightZ * lats[k] + f.upZ * ys[k];
          }
        }
        const dIdx = new Uint16Array(segs * (dCols - 1) * 6);
        let dp = 0;
        for (let i = 0; i < segs; i++) {
          const r0 = i * dCols;
          const r1 = r0 + dCols;
          for (let k = 0; k < dCols - 1; k++) {
            const a0 = r0 + k;
            const b0 = a0 + 1;
            const a1 = r1 + k;
            const b1 = a1 + 1;
            dIdx[dp++] = a0; dIdx[dp++] = a1; dIdx[dp++] = b0;
            dIdx[dp++] = b0; dIdx[dp++] = a1; dIdx[dp++] = b1;
          }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
        g.setIndex(new THREE.BufferAttribute(dIdx, 1));
        g.computeVertexNormals();
        g.computeBoundingSphere();
        return g;
      };

      // 1. Original 1971 Double-Deck Elevado das Bandeiras (upper deck + lower deck 5.4 m below!)
      const elevUpper = buildExtrudedDeckAtOffset(RIO_ELEVADO_START_S, RIO_ELEVADO_END_S, PARALLEL_LAT, 0.35, 1.45);
      const elevLower = buildExtrudedDeckAtOffset(RIO_ELEVADO_START_S, RIO_ELEVADO_END_S, PARALLEL_LAT, -5.05, 1.55);
      const doubleDeckMesh = new THREE.Mesh(
        this.trackGeo(mergeSimpleGeometriesUint16([elevUpper, elevLower])),
        concreteMat
      );
      doubleDeckMesh.name = 'rioJoa1971DoubleDeck';
      doubleDeckMesh.frustumCulled = true;
      this.group.add(doubleDeckMesh);

      // 2. Parallel Ponte da Joatinga
      const parPonteGeom = buildExtrudedDeckAtOffset(RIO_PONTE_START_S, RIO_PONTE_END_S, PARALLEL_LAT, 0.15, 1.55);
      const parPonteMesh = new THREE.Mesh(this.trackGeo(parPonteGeom), concreteMat);
      parPonteMesh.name = 'rioJoaParallelPonte';
      parPonteMesh.frustumCulled = true;
      this.group.add(parPonteMesh);

      // 3 & 4. Twin Tunnel Portals (4 parallel collars + shadowed tunnel openings at lat = -15.0 m)
      const twinCollarGeoms: THREE.BufferGeometry[] = [];
      const twinBackGeoms: THREE.BufferGeometry[] = [];
      const pFrameTmp = createRioSplineFrame();
      const tMat = new THREE.Matrix4();
      const tBX = new THREE.Vector3();
      const tBY = new THREE.Vector3();
      const tBZ = new THREE.Vector3();

      for (const tun of RIO_TUNNEL_RANGES) {
        for (const isEntry of [true, false]) {
          sampleRioSplineInto(pFrameTmp, isEntry ? tun.startS : tun.endS);
          tBX.set(pFrameTmp.rightX, pFrameTmp.rightY, pFrameTmp.rightZ).normalize();
          tBY.set(pFrameTmp.upX, pFrameTmp.upY, pFrameTmp.upZ).normalize();
          tBZ.set(-pFrameTmp.tangentX, -pFrameTmp.tangentY, -pFrameTmp.tangentZ).normalize();
          tMat.makeBasis(tBX, tBY, tBZ);
          tMat.setPosition(
            pFrameTmp.posX + pFrameTmp.rightX * PARALLEL_LAT,
            pFrameTmp.posY,
            pFrameTmp.posZ + pFrameTmp.rightZ * PARALLEL_LAT
          );

          // Left & right concrete jambs + top lintel forming twin portal mouth
          const jL = new THREE.BoxGeometry(1.6, 8.2, 3.2);
          jL.translate(-4.7, 3.4, 0);
          jL.applyMatrix4(tMat);
          const jR = new THREE.BoxGeometry(1.6, 8.2, 3.2);
          jR.translate(4.7, 3.4, 0);
          jR.applyMatrix4(tMat);
          const lintel = new THREE.BoxGeometry(11.0, 2.2, 3.2);
          lintel.translate(0, 6.8, 0);
          lintel.applyMatrix4(tMat);
          twinCollarGeoms.push(jL, jR, lintel);

          // Shadowed recessed interior backing plane inside the parallel tunnel bore
          const backPlane = new THREE.BoxGeometry(7.8, 5.8, 0.4);
          backPlane.translate(0, 2.9, isEntry ? -1.1 : 1.1);
          backPlane.applyMatrix4(tMat);
          twinBackGeoms.push(backPlane);
        }
      }
      const twinPortalMesh = new THREE.Mesh(
        this.trackGeo(mergeSimpleGeometriesUint16(twinCollarGeoms)),
        tunnelPortalMat
      );
      twinPortalMesh.name = 'rioJoaTwinPortalsConcrete';
      twinPortalMesh.frustumCulled = true;
      this.group.add(twinPortalMesh);

      const twinBackMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x161b24,
          emissive: 0x2a3648,
          emissiveIntensity: 0.28,
          roughness: 0.9,
          metalness: 0.0,
        })
      );
      const twinBackMesh = new THREE.Mesh(
        this.trackGeo(mergeSimpleGeometriesUint16(twinBackGeoms)),
        twinBackMat
      );
      twinBackMesh.name = 'rioJoaTwinPortalsBacking';
      twinBackMesh.frustumCulled = true;
      this.group.add(twinBackMesh);

      // 5 & 6. Parallel Piers buried to OCEAN_Y - 15 m (1 InstancedMesh) + deck lights (1 InstancedMesh)
      const parPierData: { x: number; y: number; z: number; h: number }[] = [];
      const parLightData: { x: number; y: number; z: number; yaw: number }[] = [];
      const parSpans: readonly [number, number][] = [
        [RIO_ELEVADO_START_S + 16, RIO_ELEVADO_END_S - 16],
        [RIO_PONTE_START_S + 16, RIO_PONTE_END_S - 16],
      ];
      for (const [s0, s1] of parSpans) {
        for (let s = s0; s <= s1; s += 28) {
          sampleRioSplineInto(pFrameTmp, s);
          const topY = pFrameTmp.posY - 0.5;
          const botY = OCEAN_Y - 15.0; // -16.35 m buried deep in ocean bed
          const h = Math.max(4.0, topY - botY);
          const cy = botY + h * 0.5;
          for (const dOff of [-2.8, 2.8]) {
            const lt = PARALLEL_LAT + dOff;
            parPierData.push({
              x: pFrameTmp.posX + pFrameTmp.rightX * lt,
              y: cy,
              z: pFrameTmp.posZ + pFrameTmp.rightZ * lt,
              h,
            });
          }
          parLightData.push({
            x: pFrameTmp.posX + pFrameTmp.rightX * (PARALLEL_LAT + 3.9),
            y: pFrameTmp.posY + 2.4,
            z: pFrameTmp.posZ + pFrameTmp.rightZ * (PARALLEL_LAT + 3.9),
            yaw: headingYawFromFrame(pFrameTmp),
          });
        }
      }
      const parPierInst = new THREE.InstancedMesh(
        this.trackGeo(new THREE.CylinderGeometry(0.78, 1.0, 1.0, 8)),
        concreteMat,
        Math.max(1, parPierData.length)
      );
      parPierInst.name = 'rioJoaParallelPiers';
      for (let i = 0; i < parPierData.length; i++) {
        const c = parPierData[i];
        this.dummy.position.set(c.x, c.y, c.z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(1, c.h, 1);
        this.dummy.updateMatrix();
        parPierInst.setMatrixAt(i, this.dummy.matrix);
      }
      parPierInst.instanceMatrix.needsUpdate = true;
      parPierInst.computeBoundingSphere();
      parPierInst.frustumCulled = true;
      this.group.add(parPierInst);

      const parLightInst = new THREE.InstancedMesh(
        this.trackGeo(new THREE.BoxGeometry(0.28, 0.22, 0.75)),
        this.lampGlowMat,
        Math.max(1, parLightData.length)
      );
      parLightInst.name = 'rioJoaParallelLights';
      for (let i = 0; i < parLightData.length; i++) {
        const l = parLightData[i];
        this.dummy.position.set(l.x, l.y, l.z);
        this.dummy.rotation.set(0, l.yaw, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        parLightInst.setMatrixAt(i, this.dummy.matrix);
      }
      parLightInst.instanceMatrix.needsUpdate = true;
      parLightInst.computeBoundingSphere();
      parLightInst.frustumCulled = true;
      this.group.add(parLightInst);
    }

    // ------------------------------------------------------------------------
    // 8. EXPANDED ATLANTIC OCEAN (20,000 x 12,000 m, 1 DRAW CALL, UINT16)
    //    Centered at (-500, -1.35, +3500): covers X ∈ [-10500, +9500], Z ∈ [-2500, +9500]
    // ------------------------------------------------------------------------
    const oceanGeom = this.trackGeo(new THREE.PlaneGeometry(20000, 12000, 48, 32));
    oceanGeom.rotateX(-Math.PI / 2);
    const oPos = oceanGeom.attributes.position as THREE.BufferAttribute;
    const oColors = new Float32Array(oPos.count * 3);
    const cCoast = new THREE.Color(0x0a2035);
    const cMid = new THREE.Color(0x051020);
    const cDeep = new THREE.Color(0x071529);
    const cTmp = new THREE.Color();

    for (let i = 0; i < oPos.count; i++) {
      const wz = oPos.getZ(i) + 3500;
      if (wz < 800) {
        cTmp.copy(cCoast);
      } else if (wz < 4200) {
        cTmp.copy(cCoast).lerp(cMid, smoothstep(800, 4200, wz));
      } else {
        cTmp.copy(cMid).lerp(cDeep, smoothstep(4200, 9200, wz));
      }
      oColors[i * 3] = cTmp.r;
      oColors[i * 3 + 1] = cTmp.g;
      oColors[i * 3 + 2] = cTmp.b;
    }
    oceanGeom.setAttribute('color', new THREE.BufferAttribute(oColors, 3));
    oceanGeom.computeBoundingSphere();

    this.oceanMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.oceanTex,
        bumpMap: this.oceanBumpTex,
        bumpScale: 0.18,
        vertexColors: true,
        color: 0xffffff,
        emissive: 0x050e1c,
        emissiveIntensity: 0.06,
        roughness: 0.28,
        metalness: 0.12,
        envMapIntensity: 0.34,
        side: THREE.FrontSide,
        fog: true,
      })
    );
    const oceanMesh = new THREE.Mesh(oceanGeom, this.oceanMat);
    oceanMesh.name = 'rioAtlanticOceanGeodesic';
    oceanMesh.position.set(-500, OCEAN_Y, 3500);
    oceanMesh.renderOrder = 0;
    oceanMesh.frustumCulled = false;
    this.group.add(oceanMesh);

    // ------------------------------------------------------------------------
    // 9. GEODETIC HERO LANDMARKS (BASE <= OCEAN_Y - 20 m, ZERO #000000!)
    //    - Morro Dois Irmãos twin-peak at (1281, -21.35, -775), summit 465 m
    //    - Pedra da Gávea monumental tabletop at (-3535, -21.35, +188), summit 655 m
    //    - North Continental Mountain Ridge behind -Z (South +Z open Atlantic clean)
    // ------------------------------------------------------------------------
    const monolithMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: gnaisseDiffTex,
        bumpMap: gnaisseBumpTex,
        bumpScale: 1.15,
        roughnessMap: gnaisseRoughTex,
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.22,
        emissive: 0x22262c,
        emissiveIntensity: 0.20,
        flatShading: false,
        side: THREE.FrontSide,
        fog: true,
      })
    );

    // 9a. Morro Dois Irmãos — cleanly recessed behind C1 (+landDir) so Leblon keeps open coastal sky
    //     Readable Atlantic forest (#3b4b3e) + Carioca granite (#6e6a62), emissive #141918 @ 0.35!
    const doisIrmaosMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: gnaisseDiffTex,
        bumpMap: gnaisseBumpTex,
        bumpScale: 1.15,
        roughnessMap: gnaisseRoughTex,
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.24,
        emissive: 0x141918,
        emissiveIntensity: 0.35,
        flatShading: false,
        side: THREE.FrontSide,
        fog: true,
      })
    );
    const doisIrmaosBaseY = OCEAN_Y - 20.0; // -21.35 m
    const irmaoMaior = buildOrganicGraniteDomeGeometry(
      1160, doisIrmaosBaseY, -885, 340, 285, 445.0, 0, 1.3, 0x6e6a62, 0x827d74, 24, 12
    );
    const irmaoMenor = buildOrganicGraniteDomeGeometry(
      1430, doisIrmaosBaseY, -935, 260, 220, 365.0, 0, 4.7, 0x6e6a62, 0x7c7870, 22, 11
    );
    const penhascoShoulder = buildOrganicGraniteDomeGeometry(
      1690, doisIrmaosBaseY, -1045, 215, 185, 178.0, 0, 8.2, 0x5c645a, 0x3b4b3e, 20, 10
    );
    const doisIrmaosMesh = new THREE.Mesh(
      this.trackGeo(mergeSimpleGeometriesUint16([irmaoMaior, irmaoMenor, penhascoShoulder])),
      doisIrmaosMat
    );
    doisIrmaosMesh.name = 'rioMorroDoisIrmaos';
    doisIrmaosMesh.frustumCulled = true;
    this.group.add(doisIrmaosMesh);

    // 9b. Pedra da Gávea — monumental flat-topped monolith at (-3535, -21.35, +188), summit 655 m!
    const gaveaBaseY = OCEAN_Y - 20.0; // -21.35 m
    const gaveaMain = buildOrganicGraniteDomeGeometry(
      -3535, gaveaBaseY, 188, 640, 560, 655.0, 1, 7.1, 0x746f68, 0x898278, 28, 12
    );
    const gaveaShoulder = buildOrganicGraniteDomeGeometry(
      -3080, gaveaBaseY, -90, 460, 400, 420.0, 0, 2.9, 0x6a655e, 0x7d766d, 22, 10
    );
    const gaveaMesh = new THREE.Mesh(
      this.trackGeo(mergeSimpleGeometriesUint16([gaveaMain, gaveaShoulder])),
      monolithMat
    );
    gaveaMesh.name = 'rioPedraDaGaveaGeodesic';
    gaveaMesh.frustumCulled = true;
    this.group.add(gaveaMesh);

    // 9c. Smooth North Continental Horizon Mountain Ridge behind -Z (64 x 10 smooth domes, ZERO triangles!)
    {
      const ridgeCols = 64;
      const ridgeRows = 10;
      const rPos = new Float32Array(ridgeCols * ridgeRows * 3);
      const rCol = new Float32Array(ridgeCols * ridgeRows * 3);
      const rUv = new Float32Array(ridgeCols * ridgeRows * 2);
      const cRidgeRock = new THREE.Color(0x5b616b);
      const cRidgeForest = new THREE.Color(0x2f4d38);
      const cRidgeTmp = new THREE.Color();

      for (let r = 0; r < ridgeRows; r++) {
        const vr = r / (ridgeRows - 1); // 0 = front toe (-2720), 1 = back toe (-4220)
        // Smooth rounded dome cross-section across Z (sin^0.85 -> rounded mountain crest!)
        const zProfile = Math.pow(Math.sin(vr * Math.PI), 0.85);
        for (let ci = 0; ci < ridgeCols; ci++) {
          const u = ci / (ridgeCols - 1);
          const wx = -9500 + u * 19000;
          const wz = -2720 - vr * 1500 + Math.sin(u * Math.PI * 4.0) * 140;
          let wy = -26.35;
          if (r > 0 && r < ridgeRows - 1) {
            // Smooth multi-frequency rounded carioca massif silhouettes (ZERO spiky teeth!)
            const ridgeEnvelope =
              0.68 +
              0.20 * Math.sin(u * Math.PI * 7.0 + 0.6) +
              0.12 * Math.cos(u * Math.PI * 13.0 - 0.9) +
              0.07 * Math.sin(u * Math.PI * 19.0 + vr * 1.4);
            wy = -26.35 + (315.0 * ridgeEnvelope) * zProfile;
          }
          const vIndex = r * ridgeCols + ci;
          const p = vIndex * 3;
          rPos[p] = wx;
          rPos[p + 1] = wy;
          rPos[p + 2] = wz;
          rUv[vIndex * 2] = u * 24.0;
          rUv[vIndex * 2 + 1] = vr * 4.0;

          cRidgeTmp.copy(cRidgeForest).lerp(cRidgeRock, smoothstep(130, 310, wy));
          rCol[p] = cRidgeTmp.r;
          rCol[p + 1] = cRidgeTmp.g;
          rCol[p + 2] = cRidgeTmp.b;
        }
      }
      // Facing South (+Z) & Up (+Y): (+X) × (-Z) = +Y!
      const rIdx = new Uint16Array((ridgeRows - 1) * (ridgeCols - 1) * 6);
      let rp = 0;
      for (let r = 0; r < ridgeRows - 1; r++) {
        const r0 = r * ridgeCols;
        const r1 = r0 + ridgeCols;
        for (let ci = 0; ci < ridgeCols - 1; ci++) {
          const a0 = r0 + ci;
          const b0 = a0 + 1;
          const a1 = r1 + ci;
          const b1 = a1 + 1;
          rIdx[rp++] = a0; rIdx[rp++] = b0; rIdx[rp++] = a1;
          rIdx[rp++] = b0; rIdx[rp++] = b1; rIdx[rp++] = a1;
        }
      }
      const ridgeGeom = new THREE.BufferGeometry();
      ridgeGeom.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
      ridgeGeom.setAttribute('color', new THREE.BufferAttribute(rCol, 3));
      ridgeGeom.setAttribute('uv', new THREE.BufferAttribute(rUv, 2));
      ridgeGeom.setIndex(new THREE.BufferAttribute(rIdx, 1));
      ridgeGeom.computeVertexNormals();
      ridgeGeom.computeBoundingSphere();
      const ridgeMesh = new THREE.Mesh(this.trackGeo(ridgeGeom), monolithMat);
      ridgeMesh.name = 'rioNorthContinentalRidge';
      ridgeMesh.frustumCulled = true;
      this.group.add(ridgeMesh);
    }

    // ------------------------------------------------------------------------
    // 10. HOTEL NACIONAL — ICONIC 34-STORY CYLINDRICAL TOWER BESIDE C9 (-691, 6.0, +176)
    //     Radius 18 m, Height 108 m, cleanly offset 44 m on São Conrado beachfront side
    // ------------------------------------------------------------------------
    {
      const fH = createRioSplineFrame();
      sampleRioSplineInto(fH, B.hotelNacionalS);
      // Offset 44 m to the São Conrado seafront/orla side so the 18 m cylinder has 26 m road clearance!
      const hx = fH.posX - fH.rightX * 44.0;
      const hz = fH.posZ - fH.rightZ * 44.0;
      const hy = Math.max(OCEAN_Y + 3.5, fH.posY - 0.5);

      const hotelGlassMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          map: hotelDiffTex,
          emissiveMap: hotelEmTex,
          emissive: 0xffe4b8,
          emissiveIntensity: 1.05,
          roughness: 0.34,
          metalness: 0.22,
        })
      );
      const hotelConcreteMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xa2aab4,
          roughness: 0.72,
          metalness: 0.08,
          emissive: 0x222832,
          emissiveIntensity: 0.14,
        })
      );

      const hotelGroup = new THREE.Group();
      hotelGroup.name = 'rioHotelNacionalTower';
      hotelGroup.position.set(hx, hy, hz);

      // Cylindrical 34-story glazed curtain tower (R = 18 m, H = 108 m)
      const cylTower = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(18.0, 18.0, 108.0, 28, 1, false)),
        hotelGlassMat
      );
      cylTower.position.y = 54.0;
      hotelGroup.add(cylTower);

      // Niemeyer architectural podium, structural horizontal rings & rooftop crown (merged 1 draw call)
      const trimParts: THREE.BufferGeometry[] = [];
      const podium = new THREE.BoxGeometry(58, 9.5, 42);
      podium.translate(0, 4.75, 0);
      trimParts.push(podium);
      const baseCollar = new THREE.CylinderGeometry(20.5, 21.5, 4.0, 24);
      baseCollar.translate(0, 11.0, 0);
      trimParts.push(baseCollar);
      for (const ry of [32, 64, 96, 108.5]) {
        const ring = new THREE.CylinderGeometry(18.7, 18.7, 1.35, 24);
        ring.translate(0, ry, 0);
        trimParts.push(ring);
      }
      const penthouse = new THREE.CylinderGeometry(11.5, 13.0, 6.5, 20);
      penthouse.translate(0, 112.0, 0);
      trimParts.push(penthouse);

      const trimMesh = new THREE.Mesh(
        this.trackGeo(mergeSimpleGeometriesUint16(trimParts)),
        hotelConcreteMat
      );
      hotelGroup.add(trimMesh);
      this.group.add(hotelGroup);
    }

    // ------------------------------------------------------------------------
    // 11. CAMERA-TRACKING SKY CLOUD DOME & HORIZON CLOUD RING (ZERO ALLOC IN UPDATE)
    // ------------------------------------------------------------------------
    this.skyCloudMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.skyCloudTex,
        color: 0x2e4266,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        side: THREE.BackSide,
        fog: true,
      })
    );
    const cloudDomeGeom = this.trackGeo(
      new THREE.SphereGeometry(3750, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.48)
    );
    this.skyCloudDome = new THREE.Mesh(cloudDomeGeom, this.skyCloudMat);
    this.skyCloudDome.name = 'rioSkyCloudDome';
    this.skyCloudDome.position.set(frames[0].posX, -140, frames[0].posZ);
    this.skyCloudDome.frustumCulled = false;
    this.group.add(this.skyCloudDome);

    this.skyCloudBankMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.skyCloudTex,
        color: 0x26395c,
        transparent: true,
        opacity: 0.30,
        depthWrite: false,
        side: THREE.BackSide,
        fog: true,
      })
    );
    this.skyCloudRingGroup = new THREE.Group();
    this.skyCloudRingGroup.name = 'rioSkyCloudRingGroup';
    const cloudBandGeom = this.trackGeo(new THREE.CylinderGeometry(3600, 3600, 680, 24, 1, true));
    const cloudBandMesh = new THREE.Mesh(cloudBandGeom, this.skyCloudBankMat);
    cloudBandMesh.position.y = 420;
    cloudBandMesh.frustumCulled = false;
    this.skyCloudRingGroup.add(cloudBandMesh);
    this.skyCloudRingGroup.position.set(frames[0].posX, 0, frames[0].posZ);
    this.group.add(this.skyCloudRingGroup);

    // ------------------------------------------------------------------------
    // 12. OFFSHORE COASTAL ISLANDS (ILHAS CAGARRAS & TIJUCAS — ROUNDED GRANITE DOMES 24x10 >= 20x10,
    //     y(t) = yBase + H * cos(t*pi/2)^0.65, r(theta) = R*(1 + 0.16*sin(2*theta+seed) + 0.09*cos(3*theta-seed)),
    //     BASE OCEAN_Y - 18 m, flatShading: false + WHITE SURF FOAM RINGS AT OCEAN_Y + 0.06 m!)
    // ------------------------------------------------------------------------
    const islandMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: gnaisseDiffTex,
        bumpMap: gnaisseBumpTex,
        bumpScale: 1.05,
        roughnessMap: gnaisseRoughTex,
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.24,
        emissive: 0x181c20,
        emissiveIntensity: 0.35,
        flatShading: false,
        side: THREE.FrontSide,
        fog: true,
      })
    );
    const islandRockParts: THREE.BufferGeometry[] = [];
    const islandFoamParts: THREE.BufferGeometry[] = [];
    const islandSpecs: { x: number; z: number; rx: number; rz: number; h: number }[] = [
      { x: 4300, z: 2250, rx: 195, rz: 140, h: 70 }, // Ilha Cagarra (off Ipanema)
      { x: 3820, z: 2450, rx: 155, rz: 120, h: 56 }, // Ilha de Palmas (off Ipanema/Leblon)
      { x: 2560, z: 1680, rx: 170, rz: 125, h: 58 }, // Ilha Comprida (visible from Mirante do Leblon!)
      { x: 2050, z: 1980, rx: 135, rz: 100, h: 46 }, // Ilhote Cagarra Oeste (visible from Niemeyer!)
      { x: -4950, z: 3350, rx: 185, rz: 130, h: 54 }, // Ilhas Tijucas (off Barra/Joá)
    ];
    for (let i = 0; i < islandSpecs.length; i++) {
      const sp = islandSpecs[i];
      const seed = 12.3 + i * 3.1;
      const baseY = OCEAN_Y - 18.0;
      const summitY = OCEAN_Y + sp.h;
      islandRockParts.push(
        buildOrganicGraniteDomeGeometry(
          sp.x, baseY, sp.z, sp.rx, sp.rz, summitY, 0, seed, 0x6d685f, 0x4f554c, 24, 10, true
        )
      );

      // Compute exact dome waterline radius multiplier at y = OCEAN_Y for white surf foam collar (y = OCEAN_Y + 0.06 m)
      const yWaterNorm = (OCEAN_Y - baseY) / (summitY - baseY);
      const tWater = (2.0 / Math.PI) * Math.acos(Math.min(1, Math.pow(Math.max(0, yWaterNorm), 1 / 0.65)));
      const waterRadMult = Math.sin(tWater * Math.PI * 0.5);
      const fSegs = 24;
      const fPos = new Float32Array((fSegs + 1) * 2 * 3);
      const fNorm = new Float32Array((fSegs + 1) * 2 * 3);
      const fIdx = new Uint16Array(fSegs * 6);
      const foamY = OCEAN_Y + 0.06;
      for (let ci = 0; ci <= fSegs; ci++) {
        const ang = (ci / fSegs) * Math.PI * 2;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const rib = 1.0 + 0.16 * Math.sin(2.0 * ang + seed) + 0.09 * Math.cos(3.0 * ang - seed);
        const rInX = sp.rx * waterRadMult * rib * 0.96;
        const rInZ = sp.rz * waterRadMult * rib * 0.96;
        const rOutX = rInX + 12.0;
        const rOutZ = rInZ + 12.0;
        const pIn = (ci * 2) * 3;
        const pOut = (ci * 2 + 1) * 3;
        fPos[pIn] = sp.x + ca * rInX;
        fPos[pIn + 1] = foamY;
        fPos[pIn + 2] = sp.z + sa * rInZ;
        fPos[pOut] = sp.x + ca * rOutX;
        fPos[pOut + 1] = foamY;
        fPos[pOut + 2] = sp.z + sa * rOutZ;
        fNorm[pIn + 1] = 1;
        fNorm[pOut + 1] = 1;
      }
      let fp = 0;
      for (let ci = 0; ci < fSegs; ci++) {
        const i0 = ci * 2;
        const o0 = i0 + 1;
        const i1 = i0 + 2;
        const o1 = i0 + 3;
        fIdx[fp++] = i0; fIdx[fp++] = i1; fIdx[fp++] = o0;
        fIdx[fp++] = o0; fIdx[fp++] = i1; fIdx[fp++] = o1;
      }
      const fGeom = new THREE.BufferGeometry();
      fGeom.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
      fGeom.setAttribute('normal', new THREE.BufferAttribute(fNorm, 3));
      fGeom.setIndex(new THREE.BufferAttribute(fIdx, 1));
      islandFoamParts.push(fGeom);
    }
    const islandMesh = new THREE.Mesh(
      this.trackGeo(mergeSimpleGeometriesUint16(islandRockParts)),
      islandMat
    );
    islandMesh.name = 'rioOffshoreIslands';
    islandMesh.frustumCulled = true;
    this.group.add(islandMesh);

    const islandFoamMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xdce6ec,
        emissive: 0x4d5a63,
        emissiveIntensity: 0.42,
        roughness: 0.48,
        metalness: 0.02,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        side: THREE.FrontSide,
        fog: true,
      })
    );
    const islandFoamMesh = new THREE.Mesh(
      this.trackGeo(mergeSimpleGeometriesUint16(islandFoamParts)),
      islandFoamMat
    );
    islandFoamMesh.name = 'rioOffshoreIslandsFoam';
    islandFoamMesh.renderOrder = 2;
    islandFoamMesh.frustumCulled = true;
    this.group.add(islandFoamMesh);

    // ------------------------------------------------------------------------
    // 13. START (s = 0) & FINISH (s = SPRINT_LENGTH_M) GANTRIES + CHECKERED LINES
    // ------------------------------------------------------------------------
    const gantrySteelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x3b4452, roughness: 0.42, metalness: 0.65 })
    );
    const buildGantryAt = (s: number, bannerTex: THREE.CanvasTexture, name: string): void => {
      const fG = createRioSplineFrame();
      sampleRioSplineInto(fG, s);
      const bG: RioRoadLateralBounds = {
        left: -5.25,
        right: 5.25,
        hasMedian: false,
        medianLeft: 0,
        medianRight: 0,
      };
      getRoadLateralBoundsInto(bG, s);
      const gGroup = new THREE.Group();
      gGroup.name = name;
      orientToFrame(gGroup, fG);

      const leftPillarD = bG.left - 0.35;
      const rightPillarD = bG.right + 0.40;
      const h = 7.4;
      const parts: THREE.BufferGeometry[] = [];
      const pL = new THREE.BoxGeometry(0.42, h, 0.42);
      pL.translate(leftPillarD, h * 0.5, 0);
      const pR = new THREE.BoxGeometry(0.42, h, 0.42);
      pR.translate(rightPillarD, h * 0.5, 0);
      parts.push(pL, pR);
      if (bG.hasMedian && !isInOrlaMedianOpening(s)) {
        const pM = new THREE.BoxGeometry(0.36, h, 0.36);
        pM.translate(-6.55, h * 0.5, 0);
        parts.push(pM);
      }
      const beamSpan = rightPillarD - leftPillarD + 0.6;
      const beamCenter = 0.5 * (leftPillarD + rightPillarD);
      const beam = new THREE.BoxGeometry(beamSpan, 0.56, 0.56);
      beam.translate(beamCenter, h, 0);
      parts.push(beam);
      gGroup.add(new THREE.Mesh(this.trackGeo(mergeSimpleGeometriesUint16(parts)), gantrySteelMat));

      const bMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          map: bannerTex,
          emissiveMap: bannerTex,
          emissive: 0xffffff,
          emissiveIntensity: 0.62,
          roughness: 0.4,
          metalness: 0.1,
        })
      );
      const board = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(9.2, 1.75, 0.24)),
        bMat
      );
      board.position.set(0, h - 0.88, 0);
      gGroup.add(board);

      const lineGeom = this.trackGeo(new THREE.PlaneGeometry(fG.halfRoadW * 2, 2.8));
      lineGeom.rotateX(-Math.PI / 2);
      const lineMesh = new THREE.Mesh(lineGeom, lineWhiteMat);
      lineMesh.position.set(0, 0.04, 0);
      gGroup.add(lineMesh);

      this.group.add(gGroup);
    };

    buildGantryAt(0, startBannerTex, 'rioSprintStartGantry');
    buildGantryAt(RIO_SPRINT_FINISH_S, finishBannerTex, 'rioSprintFinishGantry');

    // ------------------------------------------------------------------------
    // 14. ORGANIC CUTOUT FOLIAGE CORRIDOR IN SÃO CONRADO (sao_conrado_miolo)
    //     ZERO spheres, ZERO half-spheres, ZERO cones, ZERO hexagonal prisms!
    //     6 curved/crossed organic foliage cards per tree (512x512 leaf cluster CanvasTexture)
    //     InstancedMesh with alphaTest: 0.5, transparent: false, side: THREE.DoubleSide, castShadow: false
    // ------------------------------------------------------------------------
    const canopyTrunkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x524031,
        roughness: 0.92,
        metalness: 0.0,
        emissive: 0x1a1510,
        emissiveIntensity: 0.08,
      })
    );
    const canopyLeafMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: canopyAlphaTex,
        color: 0xffffff,
        alphaTest: 0.5,
        transparent: false,
        roughness: 0.86,
        metalness: 0.0,
        envMapIntensity: 0.20,
        emissive: 0x18301e,
        emissiveIntensity: 0.16,
        side: THREE.DoubleSide,
      })
    );

    // Helper: builds a gently cambered (curved) organic foliage card quad (3x2 grid, zero geometric blocks!)
    const makeCurvedFoliageCard = (
      w: number,
      h: number,
      camber: number,
      rx: number,
      ry: number,
      rz: number,
      tx: number,
      ty: number,
      tz: number
    ): THREE.BufferGeometry => {
      const g = new THREE.PlaneGeometry(w, h, 2, 2);
      const p = g.getAttribute('position');
      for (let vi = 0; vi < p.count; vi++) {
        const px = p.getX(vi) / (w * 0.5);
        const py = p.getY(vi) / (h * 0.5);
        const bendZ = -(px * px + py * py * 0.65) * camber;
        p.setZ(vi, bendZ);
      }
      g.rotateX(rx);
      g.rotateZ(rz);
      g.rotateY(ry);
      g.translate(tx, ty, tz);
      g.computeVertexNormals();
      return g;
    };

    // 8 dense cambered/tilted foliage cards (width 7.8–10.4 m, height 5.0–6.6 m, centered y = 7.75–9.5 m)
    // arching over São Conrado Miolo to form a real continuous green figueira tunnel while guaranteeing
    // vertical clearance >= 4.8 m above the driving corridor!
    const canopyCardParts: THREE.BufferGeometry[] = [
      makeCurvedFoliageCard(9.6, 5.8, 0.95, 0.24, 0.0, 0.06, 0.0, 8.3, 0.0),
      makeCurvedFoliageCard(9.2, 5.6, 0.90, -0.22, Math.PI / 4, -0.05, 0.5, 8.1, 0.4),
      makeCurvedFoliageCard(9.4, 5.6, 0.90, 0.20, Math.PI / 2, 0.05, -0.4, 8.4, -0.5),
      makeCurvedFoliageCard(8.8, 5.4, 0.88, -0.24, (3 * Math.PI) / 4, -0.04, 0.3, 8.2, -0.4),
      makeCurvedFoliageCard(8.2, 5.0, 0.95, 0.62, 0.35, 0.10, 1.8, 7.85, 1.0),
      makeCurvedFoliageCard(7.8, 5.0, 0.95, -0.58, 2.35, -0.09, -1.8, 7.75, -0.9),
      makeCurvedFoliageCard(10.4, 6.6, 1.15, 1.24, 0.85, 0.04, 0.0, 9.1, 0.0),
      makeCurvedFoliageCard(9.8, 6.2, 1.10, -1.20, 2.42, -0.04, 0.4, 9.5, -0.3),
    ];
    const canopyCrownGeom = this.trackGeo(mergeSimpleGeometriesUint16(canopyCardParts));

    // Lower, fuller branching figueira trunk (4.5 m main trunk + 4 wide arching boughs) — ZERO bare tall stick!
    const trunkParts: THREE.BufferGeometry[] = [];
    const mainTrunk = new THREE.CylinderGeometry(0.32, 0.54, 4.5, 8);
    mainTrunk.translate(0, 2.25, 0);
    trunkParts.push(mainTrunk);
    for (let b = 0; b < 4; b++) {
      const ang = (b / 4) * Math.PI * 2 + 0.35;
      const bough = new THREE.CylinderGeometry(0.13, 0.25, 3.6, 6);
      bough.rotateZ(0.68);
      bough.translate(1.35, 5.0, 0);
      bough.rotateY(ang);
      trunkParts.push(bough);
    }
    const canopyTrunkGeom = this.trackGeo(mergeSimpleGeometriesUint16(trunkParts));

    const mioloTrees: { x: number; y: number; z: number; yaw: number; s: number; leanX: number; leanZ: number }[] = [];
    const fTree = createRioSplineFrame();
    for (let s = B.saoConradoMioloStart + 14; s <= B.saoConradoOrlaStart - 14; s += 11.5) {
      sampleRioSplineInto(fTree, s);
      for (const side of [-1, 1] as const) {
        const lat = side * (fTree.curbOuterW + 2.1 + hash01(s * 0.7 + side * 9) * 1.1);
        const wx = fTree.posX + fTree.rightX * lat;
        const wz = fTree.posZ + fTree.rightZ * lat;
        const wy = fTree.posY - 0.15;
        // Lean foliage canopy 2.15 m inward over road shoulders to interlock overhead into a real green tunnel
        const leanX = -side * fTree.rightX * 2.15;
        const leanZ = -side * fTree.rightZ * 2.15;
        mioloTrees.push({
          x: wx,
          y: wy,
          z: wz,
          yaw: hash01(s * 1.3 + side * 17) * Math.PI * 2,
          s: 0.94 + hash01(s * 2.1 + side * 31) * 0.24,
          leanX,
          leanZ,
        });
      }
    }

    const mioloTrunkInst = new THREE.InstancedMesh(
      canopyTrunkGeom,
      canopyTrunkMat,
      Math.max(1, mioloTrees.length)
    );
    mioloTrunkInst.name = 'rioSaoConradoCanopyTrunks';
    const mioloLeafInst = new THREE.InstancedMesh(
      canopyCrownGeom,
      canopyLeafMat,
      Math.max(1, mioloTrees.length)
    );
    mioloLeafInst.name = 'rioSaoConradoCanopyFoliage';
    mioloLeafInst.castShadow = false;

    const cLeafA = new THREE.Color(0xcce6cf);
    const cLeafB = new THREE.Color(0xedf9e4);
    const cLeafTmp = new THREE.Color();

    for (let i = 0; i < mioloTrees.length; i++) {
      const t = mioloTrees[i];
      this.dummy.position.set(t.x, t.y, t.z);
      this.dummy.rotation.set(0, t.yaw, 0);
      this.dummy.scale.set(t.s, t.s, t.s);
      this.dummy.updateMatrix();
      mioloTrunkInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(t.x + t.leanX, t.y, t.z + t.leanZ);
      this.dummy.scale.set(t.s * 1.14, t.s, t.s * 1.14);
      this.dummy.updateMatrix();
      mioloLeafInst.setMatrixAt(i, this.dummy.matrix);

      cLeafTmp.copy(cLeafA).lerp(cLeafB, hash01(i * 6.31));
      mioloLeafInst.setColorAt(i, cLeafTmp);
    }
    mioloTrunkInst.instanceMatrix.needsUpdate = true;
    mioloLeafInst.instanceMatrix.needsUpdate = true;
    if (mioloLeafInst.instanceColor) mioloLeafInst.instanceColor.needsUpdate = true;
    mioloTrunkInst.computeBoundingSphere();
    mioloLeafInst.computeBoundingSphere();
    mioloTrunkInst.frustumCulled = true;
    mioloLeafInst.frustumCulled = true;
    this.group.add(mioloTrunkInst, mioloLeafInst);

    // 14b. PARQUE DO PENHASCO DOIS IRMÃOS GREEN HILLSIDE FOREST (niemeyer_mirante right slope)
    //      + LEBLON BEACH-POINT TROPICAL GROVE (Mirante entrance)
    //      Reuses organic alphaTest=0.5 curved canopy cards (ZERO spheres/cones, d_leaf >= hw + 2.2 m!)
    {
      const slopeTrees: { x: number; y: number; z: number; yaw: number; s: number }[] = [];

      // (a) Leblon beach-point tropical grove framing the kiosk terrace & granite headland transition
      for (let i = 0; i < 16; i++) {
        const sT = MIRANTE_S_CENTER - 64.0 + (i / 15) * 44.0;
        sampleRioSplineInto(fTree, sT);
        const hw = getRoadHalfWidth(sT);
        const row = i % 2;
        const lat = -(hw + 22.8 + row * 4.2 + hash01(sT * 1.7 + i) * 2.2);
        const wx = fTree.posX + fTree.rightX * lat;
        const wz = fTree.posZ + fTree.rightZ * lat;
        const wy = Math.max(OCEAN_Y + 2.5, fTree.posY - 1.2 - row * 1.1);
        slopeTrees.push({
          x: wx,
          y: wy,
          z: wz,
          yaw: hash01(sT * 2.3 + i * 5.1) * Math.PI * 2,
          s: 0.72 + hash01(sT * 3.1 + i * 2.7) * 0.28,
        });
      }

      // (b) Dense Atlantic forest scaling Parque Natural Municipal Penhasco Dois Irmãos (+landDir)
      //     across niemeyer_mirante (sC1Exit + 14 .. niemeyerVidigalStart)
      //     Strict clearance: trunk at d >= hw + 10.6 m so 6.51 m max crown radius strictly clears d >= hw + 2.2 m!
      const sPenhascoStart = B.niemeyerMiranteStart + 28.0;
      const sPenhascoEnd = B.niemeyerVidigalStart;
      for (let sT = sPenhascoStart; sT <= sPenhascoEnd; sT += 16.5) {
        sampleRioSplineInto(fTree, sT);
        const hw = getRoadHalfWidth(sT);
        for (let tier = 0; tier < 3; tier++) {
          const lat = hw + 10.6 + tier * 9.5 + hash01(sT * 0.9 + tier * 17) * 3.4;
          const wx = fTree.posX + fTree.rightX * lat;
          const wz = fTree.posZ + fTree.rightZ * lat;
          const sampledY = this.terrain.sampleHeight(wx, wz);
          const wy = Math.max(fTree.posY + 2.5 + tier * 6.5, sampledY - 1.2);
          slopeTrees.push({
            x: wx,
            y: wy,
            z: wz,
            yaw: hash01(sT * 1.4 + tier * 29) * Math.PI * 2,
            s: 0.85 + tier * 0.14 + hash01(sT * 2.9 + tier * 11) * 0.28,
          });
        }
      }

      const penTrunkInst = new THREE.InstancedMesh(canopyTrunkGeom, canopyTrunkMat, slopeTrees.length);
      penTrunkInst.name = 'rioPenhascoHillsideTrunks';
      const penLeafInst = new THREE.InstancedMesh(canopyCrownGeom, canopyLeafMat, slopeTrees.length);
      penLeafInst.name = 'rioPenhascoHillsideFoliage';
      penLeafInst.castShadow = false;
      for (let i = 0; i < slopeTrees.length; i++) {
        const t = slopeTrees[i];
        this.dummy.position.set(t.x, t.y, t.z);
        this.dummy.rotation.set(0, t.yaw, 0);
        this.dummy.scale.set(t.s, t.s, t.s);
        this.dummy.updateMatrix();
        penTrunkInst.setMatrixAt(i, this.dummy.matrix);
        penLeafInst.setMatrixAt(i, this.dummy.matrix);
        cLeafTmp.copy(cLeafA).lerp(cLeafB, hash01(i * 4.73));
        penLeafInst.setColorAt(i, cLeafTmp);
      }
      penTrunkInst.instanceMatrix.needsUpdate = true;
      penLeafInst.instanceMatrix.needsUpdate = true;
      if (penLeafInst.instanceColor) penLeafInst.instanceColor.needsUpdate = true;
      penTrunkInst.computeBoundingSphere();
      penLeafInst.computeBoundingSphere();
      penTrunkInst.frustumCulled = true;
      penLeafInst.frustumCulled = true;
      this.group.add(penTrunkInst, penLeafInst);
    }

    // ------------------------------------------------------------------------
    // 15. ORLA IPANEMA/LEBLON RECONSTRUCTION (S2-A.2):
    //     - 4-row deep light Carioca skyline (Ipanema 34–50 m, Leblon 22–32 m, rear ext -340 m,
    //       ZERO buildings inside Canal do Jardim de Alah [sCanal ± 37.5 m] across d ∈ [0, +280 m]!)
    //     - Canal do Jardim de Alah iconic white-and-blue-wave beach portal walls + park amendoeiras
    //     - 8 illuminated beach kiosks on promenade (d = -22.2 m, every ~220 m)
    //     - Mixed central median vegetation (palms + amendoeiras with lowest foliage edge >= 4.6 m)
    //     - Parked cars along central median (d = -4.25 m / -9.05 m, >= 24 m from intersections)
    //     - Real intersection cantilever traffic lights (d = +6.2 m, clearance 5.2 m) + blue corner signs
    //     - Unchanged São Conrado & Barra buildings
    // ------------------------------------------------------------------------
    const bldgMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: bldgDiffTex,
        emissiveMap: bldgEmTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.75,
        roughness: 0.78,
        metalness: 0.06,
      })
    );
    // 4 real 3D Carioca building typologies (EXCLUSIVELY 1 single material per typology — ZERO material arrays!)
    const orlaBldgMat1 = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: orlaBldgDiff1,
        emissiveMap: orlaBldgEm1,
        emissive: 0xffffff,
        emissiveIntensity: 0.65,
        roughness: 0.76,
        metalness: 0.05,
        side: THREE.FrontSide,
      })
    );
    const orlaBldgMat2 = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: orlaBldgDiff2,
        emissiveMap: orlaBldgEm2,
        emissive: 0xffffff,
        emissiveIntensity: 0.72,
        roughness: 0.64,
        metalness: 0.12,
        side: THREE.FrontSide,
      })
    );
    const orlaBldgMat3 = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: orlaBldgDiff3,
        emissiveMap: orlaBldgEm3,
        emissive: 0xffffff,
        emissiveIntensity: 0.62,
        roughness: 0.78,
        metalness: 0.06,
        side: THREE.FrontSide,
      })
    );
    const orlaBldgMat4 = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: orlaBldgDiff4,
        emissiveMap: orlaBldgEm4,
        emissive: 0xffffff,
        emissiveIntensity: 0.66,
        roughness: 0.80,
        metalness: 0.03,
        side: THREE.FrontSide,
      })
    );
    const orlaBldgGeom1 = this.trackGeo(createCariocaT1ResidencialVarandasGeomUint16());
    const orlaBldgGeom2 = this.trackGeo(createCariocaT2HotelOrlaGeomUint16());
    const orlaBldgGeom3 = this.trackGeo(createCariocaT3ModernistaEscalonadoGeomUint16());
    const orlaBldgGeom4 = this.trackGeo(createCariocaT4ClassicoCharmeGeomUint16());
    const bldgBoxGeom = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    bldgBoxGeom.translate(0, 0.5, 0);

    // Real cross-street centers aligned 1:1 with the 129 m period / 14.0 m openings of the segmented central median,
    // extending back to ORLA_REAR_EXT_MIN_S (-350 m) and skipping any overlap within 48 m of Canal do Jardim de Alah!
    const sCanal = getOrlaCanalCenterS(); // 1039.07 m
    const sOrlaMedianEnd = sOrlaEnd - 165.0; // 1999.72 m
    const delfimCrossStreetsS: number[] = [];
    {
      const kMin = Math.floor((ORLA_REAR_EXT_MIN_S + ORLA_OPENING_PHASE_OFFSET_M) / ORLA_CROSS_STREET_PERIOD_M);
      const kMax = Math.ceil((sOrlaMedianEnd + ORLA_OPENING_PHASE_OFFSET_M) / ORLA_CROSS_STREET_PERIOD_M);
      for (let k = kMin; k <= kMax; k++) {
        const openStart =
          k * ORLA_CROSS_STREET_PERIOD_M - ORLA_OPENING_PHASE_OFFSET_M + ORLA_CROSS_STREET_BLOCK_M;
        const openCenter = openStart + ORLA_CROSS_STREET_OPENING_M * 0.5;
        if (openCenter >= ORLA_REAR_EXT_MIN_S + 22 && openCenter <= sOrlaMedianEnd - 18) {
          if (Math.abs(openCenter - sCanal) >= 48.0) {
            delfimCrossStreetsS.push(openCenter);
          }
        }
      }
    }

    const fB = createRioSplineFrame();

    // 15a. PHYSICAL CITY-BLOCK SLABS (rioOrlaCityBlocks, 1 InstancedMesh) +
    //      4 DISTINCT 3D CARIOCA BUILDING SILHOUETTES (rioBuildings_IpanemaLeblon_T1/T2/T3/T4, 1 material each!) +
    //      GRANITE PLINTH & WROUGHT-IRON FENCES (rioOrlaFencesAndPlinths, 1 InstancedMesh) +
    //      TROPICAL FRONT GARDENS (rioOrlaFrontGardens, 1 InstancedMesh)
    //      MATHEMATICAL ZERO-INVASION RULE: EVERY building (including overhangs/marquees) stays strictly inside its
    //      physical city-block slab! 0% invasion of 14 m parallel avenues, 16 m cross-streets, Lagoa marginal, or Canal!
    {
      interface OrlaBlockSlot {
        readonly sCenter: number;
        readonly blockLen: number;
        readonly isIpanema: boolean;
      }
      const blockSlotsS: OrlaBlockSlot[] = [];
      const sUrbanMin = ORLA_URBAN_MIN_S; // -340.0 m
      const sUrbanMax = sOrlaEnd - ORLA_URBAN_MAX_S_OFFSET; // ≈ 2099.72 m

      // Ipanema blocks anchored east of Canal [sCanal - 42 m], stepping -124 m eastward
      for (
        let bEnd = sCanal - ORLA_CANAL_BLOCK_EXCL_HALF_W;
        bEnd > sUrbanMin + 34.0;
        bEnd -= ORLA_BLOCK_STEP_M
      ) {
        const bStart = Math.max(sUrbanMin + 2.0, bEnd - ORLA_BLOCK_LEN_M);
        const len = bEnd - bStart;
        if (len >= 36.0) {
          blockSlotsS.push({ sCenter: 0.5 * (bStart + bEnd), blockLen: len, isIpanema: true });
        }
      }
      // Leblon blocks anchored west of Canal [sCanal + 42 m], stepping +124 m westward
      for (
        let bStart = sCanal + ORLA_CANAL_BLOCK_EXCL_HALF_W;
        bStart < sUrbanMax - 36.0;
        bStart += ORLA_BLOCK_STEP_M
      ) {
        const bEnd = Math.min(sUrbanMax - 2.0, bStart + ORLA_BLOCK_LEN_M);
        const len = bEnd - bStart;
        if (len >= 36.0) {
          blockSlotsS.push({ sCenter: 0.5 * (bStart + bEnd), blockLen: len, isIpanema: false });
        }
      }
      blockSlotsS.sort((a, b) => a.sCenter - b.sCenter);

      const blockSlabMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x686c72,
          roughness: 0.90,
          metalness: 0.02,
          envMapIntensity: 0.18,
          emissive: 0x1a1e24,
          emissiveIntensity: 0.20,
          side: THREE.FrontSide,
        })
      );

      // Real Carioca architectural instanceColor palette (off-white, sand, light granite, warm concrete, soft beige-terracotta)
      const cariocaPaletteHex: readonly number[] = [
        0xe6e2da, // off-white carioca
        0xddd2c0, // areia clara
        0xc8ccd2, // granito claro
        0xd4cfc7, // concreto quente
        0xd8c4b0, // bege-terracota suave
      ];

      const slabMats: THREE.Matrix4[] = [];
      const matsByType: [THREE.Matrix4[], THREE.Matrix4[], THREE.Matrix4[], THREE.Matrix4[]] = [
        [],
        [],
        [],
        [],
      ];
      const tintsByType: [THREE.Color[], THREE.Color[], THREE.Color[], THREE.Color[]] = [
        [],
        [],
        [],
        [],
      ];
      const fenceMats: THREE.Matrix4[] = [];
      const gardenMats: THREE.Matrix4[] = [];
      const gardenCols: THREE.Color[] = [];
      const bTint = new THREE.Color();
      const gTint = new THREE.Color();

      const BLOCK_MARGIN_M = 3.5;

      for (let bi = 0; bi < blockSlotsS.length; bi++) {
        const bs = blockSlotsS[bi];
        sampleOrlaExtendedFrameInto(fB, bs.sCenter);
        const yaw = headingYawFromFrame(fB);
        const hF = Math.max(1e-9, Math.hypot(fB.tangentX, fB.tangentZ));
        const tx = fB.tangentX / hF;
        const tz = fB.tangentZ / hF;
        const rx = -tz;
        const rz = tx;
        const slabBaseY = fB.posY - 0.02;
        const bldgBaseY = fB.posY + 0.14; // flush on top of +0.16 m city-block sidewalk slab!

        // Collect Row-0 lobby entrance local-S positions so front gardens open gracefully at building entries!
        const row0LobbyLocalS: number[] = [];

        for (let ri = 0; ri < ORLA_BLOCK_ROWS.length; ri++) {
          const rowDef = ORLA_BLOCK_ROWS[ri];
          const bLen = bs.blockLen;
          // Row 0 lot ground slab meets the granite fence line cleanly at d = +10.5 m (d ∈ [+10.5, +51.0 m])
          const slabD0 = ri === 0 ? 10.5 : rowDef.dCenter - rowDef.blockDepth * 0.5;
          const slabD1 = rowDef.dCenter + rowDef.blockDepth * 0.5;
          const slabDCenter = 0.5 * (slabD0 + slabD1);
          const slabDepth = slabD1 - slabD0;

          // 1. Emit physical city-block slab (+0.16 m above street asphalt)
          const slabWx = fB.posX + rx * slabDCenter;
          const slabWz = fB.posZ + rz * slabDCenter;
          this.dummy.position.set(slabWx, slabBaseY, slabWz);
          this.dummy.rotation.set(0, yaw, 0);
          this.dummy.scale.set(slabDepth, 0.16, bLen);
          this.dummy.updateMatrix();
          slabMats.push(this.dummy.matrix.clone());

          // 2. Partition usable building interior strictly inside physical block bounds (ZERO street invasion!)
          //    Row 0 keeps front facade at d ∈ [+15.0, +19.4 m] (behind fence +10.6 m & front garden +11.4..+14.8 m!)
          const bDepth = rowDef.blockDepth;
          const innerLen = bLen - BLOCK_MARGIN_M * 2;
          const innerDepth = bDepth - BLOCK_MARGIN_M * 2;
          const slotCountS = Math.max(1, Math.min(4, Math.floor((innerLen + 3.5) / 27.5)));
          const slotStrideS = innerLen / slotCountS;

          for (let si = 0; si < slotCountS; si++) {
            const slotCenterS = -innerLen * 0.5 + (si + 0.5) * slotStrideS;
            const slotMaxS = slotStrideS - 3.0; // >= 3.0 m courtyard air-gap between neighboring lots!
            const seed = bi * 97.3 + ri * 31.7 + si * 13.1;
            const isCornerSlot = si === 0 || si === slotCountS - 1;

            const useDualDepth = ri > 0 && innerDepth >= 32.0 && hash01(seed + 4.9) > 0.42;
            const depthSubSlots: { localD: number; maxD: number; subSeed: number }[] = useDualDepth
              ? [
                  { localD: -innerDepth * 0.25 - 0.8, maxD: innerDepth * 0.5 - 2.2, subSeed: seed + 1.1 },
                  { localD: innerDepth * 0.25 + 0.8, maxD: innerDepth * 0.5 - 2.2, subSeed: seed + 7.7 },
                ]
              : [
                  {
                    localD: (hash01(seed + 2.3) - 0.5) * Math.max(0, innerDepth - 22.0) * 0.65,
                    maxD: innerDepth,
                    subSeed: seed + 3.3,
                  },
                ];

            for (let di = 0; di < depthSubSlots.length; di++) {
              const ds = depthSubSlots[di];
              const sHash = ds.subSeed;

              // Select building typology deterministically:
              // - T2 (Hotel da Orla, ~15% of Row-0 lots) concentrated in key Ipanema & east Leblon beachfront spots!
              // - T4 (Clássico de Charme) weighted on corners & cross-street fronts
              // - T1 (Residencial Varandas 3D) & T3 (Modernista Escalonado) richly mixed across all blocks
              let tIdx: 0 | 1 | 2 | 3;
              if (ri === 0) {
                const hotelSpot =
                  bs.sCenter > -160 &&
                  bs.sCenter < 1680 &&
                  ((bs.isIpanema &&
                    ((bi === 2 && si === 1) ||
                      (bi === 4 && si === 1) ||
                      (bi === 5 && si === 2) ||
                      (bi === 7 && si === 1) ||
                      (bi === 8 && si === 2) ||
                      (bi === 9 && si === 1))) ||
                    (!bs.isIpanema &&
                      ((bi === 11 && si === 1) ||
                        (bi === 12 && si === 2) ||
                        (bi === 14 && si === 1))));
                if (hotelSpot) {
                  tIdx = 1; // T2 Hotel da Orla (Fasano / Praia Ipanema / Mar Ipanema / Leblon)
                } else {
                  const rMix = hash01(sHash * 9.37);
                  if (isCornerSlot && rMix < 0.42) tIdx = 3; // T4 Clássico on beachfront corners
                  else if (rMix < 0.56) tIdx = 0; // T1 Residencial Varandas 3D
                  else if (rMix < 0.82) tIdx = 2; // T3 Modernista Escalonado
                  else tIdx = 3; // T4 Clássico
                }
              } else {
                const rMix = hash01(sHash * 9.37);
                if (isCornerSlot && rMix < 0.38) tIdx = 3; // T4 Clássico on cross-street corners
                else if (rMix < 0.40) tIdx = 0; // T1
                else if (rMix < 0.72) tIdx = 2; // T3
                else tIdx = 3; // T4
              }

              // Real Carioca dimensions: width 15–32 m, depth 14–23 m (Hotels slightly grander along front)
              const rawW = tIdx === 1 ? 24.0 + hash01(sHash * 1.37) * 8.0 : 15.0 + hash01(sHash * 1.37) * 17.0;
              const rawD = tIdx === 1 ? 17.5 + hash01(sHash * 2.19) * 5.0 : 14.0 + hash01(sHash * 2.19) * 9.0;

              // Row 0 ALWAYS faces Av. Vieira Souto / Ocean (rotQuarter = 0 -> local -X = -R seaward!)
              // Interior rows rotate cleanly (0°/180° facing parallel avenues, or 90°/270° on cross-street corners)
              let rotQuarter: number;
              if (ri === 0) {
                rotQuarter = 0;
              } else if (isCornerSlot && tIdx === 3 && hash01(sHash * 3.83) > 0.45) {
                rotQuarter = si === 0 ? 1 : 3;
              } else {
                rotQuarter = hash01(sHash * 3.83) > 0.5 ? 2 : 0;
              }
              const rotSwap = rotQuarter % 2 === 1;

              // Clamp footprint strictly inside usable lot bounds leaving margin for 3D balconies/marquees
              const overhangPadS = 1.1;
              const extS = Math.min(rotSwap ? rawD : rawW, slotMaxS - overhangPadS);
              const extD = Math.min(rotSwap ? rawW : rawD, ds.maxD - 1.2);
              if (extS < 13.5 || extD < 13.5) continue;

              const maxJitterS = Math.max(0, (slotMaxS - overhangPadS - extS) * 0.35);
              const localS = slotCenterS + (hash01(sHash * 4.51) - 0.5) * 2 * maxJitterS;
              const halfMaxS = bLen * 0.5 - BLOCK_MARGIN_M - extS * 0.5 - 0.6;
              const clampedLocalS = Math.max(-halfMaxS, Math.min(halfMaxS, localS));

              // Individual per-building frontal setback (±2.2 m on Row 0, front face strictly d ∈ [+15.0, +19.4 m]!)
              let worldD: number;
              if (ri === 0) {
                const setbackVar = (hash01(sHash * 6.13) - 0.5) * 4.4; // ±2.2 m individual variation!
                const minFrontD = tIdx === 1 ? 15.6 : 15.0; // extra 0.6 m front apron for Hotel grand drop-off marquee
                const maxFrontD = Math.max(minFrontD, 51.0 - BLOCK_MARGIN_M - 0.8 - extD);
                const frontD = Math.max(minFrontD, Math.min(maxFrontD, 17.0 + setbackVar));
                worldD = frontD + extD * 0.5;
                row0LobbyLocalS.push(clampedLocalS);
              } else {
                const halfMaxD = bDepth * 0.5 - BLOCK_MARGIN_M - extD * 0.5 - 0.8;
                const clampedLocalD = Math.max(-halfMaxD, Math.min(halfMaxD, ds.localD));
                worldD = rowDef.dCenter + clampedLocalD;
              }

              const scaleX = rotSwap ? extS : extD;
              const scaleZ = rotSwap ? extD : extS;

              // Real height zoning:
              // - T2 Hotels: landmark 38–54 m in Ipanema, 28–36 m in Leblon!
              // - Residentials: Ipanema 32–52 m (10–17 floors), Leblon 20–34 m (6–11 floors)
              const h =
                tIdx === 1
                  ? bs.isIpanema
                    ? 38.0 + hash01(sHash * 5.71) * 16.0
                    : 28.0 + hash01(sHash * 5.71) * 8.0
                  : bs.isIpanema
                    ? 32.0 + hash01(sHash * 5.71) * 20.0
                    : 20.0 + hash01(sHash * 5.71) * 14.0;

              const wx = fB.posX + tx * clampedLocalS + rx * worldD;
              const wz = fB.posZ + tz * clampedLocalS + rz * worldD;

              this.dummy.position.set(wx, bldgBaseY, wz);
              this.dummy.rotation.set(0, yaw + rotQuarter * (Math.PI * 0.5), 0);
              this.dummy.scale.set(scaleX, h, scaleZ);
              this.dummy.updateMatrix();

              // Authentic Carioca facade palette via instanceColor (neutralized slightly so granite & balconies shine)
              const palIdx = Math.floor(hash01(sHash * 6.91) * cariocaPaletteHex.length);
              bTint.setHex(cariocaPaletteHex[palIdx]);
              // Normalize tint around ~1.0 brightness so architectural textures keep crisp contrast
              const subtleScale = tIdx === 1 ? 1.06 : 0.96 + hash01(sHash * 8.13) * 0.14;
              bTint.multiplyScalar(subtleScale);

              matsByType[tIdx].push(this.dummy.matrix.clone());
              tintsByType[tIdx].push(bTint.clone());
            }
          }
        }

        // 3. GRANITE PLINTHS & WROUGHT-IRON FENCES (rioOrlaFencesAndPlinths) on Row-0 beachfront lots (EXACT d = +10.60 m
        //    sampled along curved spline -> 0.00 m sidewalk invasion & 0 cross-street invasion!) + corner flanks (d = +10.8..+48 m)
        const fCurv = createRioSplineFrame();
        const bLen = bs.blockLen;
        const frontBayCount = Math.max(1, Math.round(bLen / 5.5));
        const frontBayScale = bLen / (frontBayCount * 5.5);
        const frontBayStep = bLen / frontBayCount;
        for (let fi = 0; fi < frontBayCount; fi++) {
          const ls = -bLen * 0.5 + (fi + 0.5) * frontBayStep;
          sampleOrlaExtendedFrameInto(fCurv, bs.sCenter + ls);
          const hC = Math.max(1e-9, Math.hypot(fCurv.tangentX, fCurv.tangentZ));
          const rxC = -fCurv.tangentZ / hC;
          const rzC = fCurv.tangentX / hC;
          const fx = fCurv.posX + rxC * 10.6;
          const fz = fCurv.posZ + rzC * 10.6;
          this.dummy.position.set(fx, fCurv.posY + 0.14, fz);
          this.dummy.rotation.set(0, headingYawFromFrame(fCurv), 0);
          this.dummy.scale.set(1.0, 1.0, frontBayScale);
          this.dummy.updateMatrix();
          fenceMats.push(this.dummy.matrix.clone());
        }

        // Cross-street corner return fences along both lateral edges of Row-0 block (d ∈ [+10.8, +48.0 m])
        const cornerSpanD = 37.2; // 48.0 - 10.8
        const cornerBayCount = Math.max(1, Math.round(cornerSpanD / 5.5));
        const cornerBayScale = cornerSpanD / (cornerBayCount * 5.5);
        const cornerBayStep = cornerSpanD / cornerBayCount;
        for (const endSign of [-1, 1] as const) {
          const lsEdge = endSign * (bLen * 0.5 - 0.25);
          sampleOrlaExtendedFrameInto(fCurv, bs.sCenter + lsEdge);
          const hC = Math.max(1e-9, Math.hypot(fCurv.tangentX, fCurv.tangentZ));
          const rxC = -fCurv.tangentZ / hC;
          const rzC = fCurv.tangentX / hC;
          const cornerYaw = headingYawFromFrame(fCurv) + (endSign < 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
          for (let ci = 0; ci < cornerBayCount; ci++) {
            const dPos = 10.8 + (ci + 0.5) * cornerBayStep;
            const fx = fCurv.posX + rxC * dPos;
            const fz = fCurv.posZ + rzC * dPos;
            this.dummy.position.set(fx, fCurv.posY + 0.14, fz);
            this.dummy.rotation.set(0, cornerYaw, 0);
            this.dummy.scale.set(1.0, 1.0, cornerBayScale);
            this.dummy.updateMatrix();
            fenceMats.push(this.dummy.matrix.clone());
          }
        }

        // 4. TROPICAL FRONT GARDENS (rioOrlaFrontGardens) strictly inside curved setback d ∈ [+11.4, +14.8 m]
        //    (behind granite fence +10.74 m, in front of facade >= +15.0 m, ZERO sidewalk intrusion!)
        //    + lush corner garden strips along cross-street sides (d ∈ [+14.5, +46.5 m])
        for (let ls = -bLen * 0.5 + 2.2; ls <= bLen * 0.5 - 2.2; ls += 3.9) {
          // Leave clean pedestrian entrance walkway gaps aligned with Row-0 portarias!
          let nearLobby = false;
          for (let li = 0; li < row0LobbyLocalS.length; li++) {
            if (Math.abs(ls - row0LobbyLocalS[li]) < 2.2) {
              nearLobby = true;
              break;
            }
          }
          if (nearLobby) continue;

          const gSeed = bi * 131.7 + ls * 3.13;
          const dGard = 11.65 + hash01(gSeed * 1.9) * 2.55; // strictly in [11.65, 14.20] ⊂ [+11.4, +14.8 m]!
          const sJit = (hash01(gSeed * 2.7) - 0.5) * 1.1;
          const clS = Math.max(-bLen * 0.5 + 1.8, Math.min(bLen * 0.5 - 1.8, ls + sJit));
          sampleOrlaExtendedFrameInto(fCurv, bs.sCenter + clS);
          const hC = Math.max(1e-9, Math.hypot(fCurv.tangentX, fCurv.tangentZ));
          const rxC = -fCurv.tangentZ / hC;
          const rzC = fCurv.tangentX / hC;
          const scXZ = 0.85 + hash01(gSeed * 3.7) * 0.52;
          const scY = 1.15 + hash01(gSeed * 5.3) * 1.55; // 1.15–2.70 m organic hedges & dracaenas!

          this.dummy.position.set(
            fCurv.posX + rxC * dGard,
            fCurv.posY + 0.10,
            fCurv.posZ + rzC * dGard
          );
          this.dummy.rotation.set(0, hash01(gSeed * 7.1) * Math.PI * 2, 0);
          this.dummy.scale.set(scXZ, scY, scXZ);
          this.dummy.updateMatrix();
          gardenMats.push(this.dummy.matrix.clone());

          const gTone = 0.84 + hash01(gSeed * 9.3) * 0.30;
          gTint.setRGB(gTone * 0.96, gTone * 1.04, gTone * 0.94);
          gardenCols.push(gTint.clone());
        }

        // Cross-street corner garden clusters behind lateral fence (strictly inside block margin!)
        for (const endSign of [-1, 1] as const) {
          const lsCorner = endSign * (bLen * 0.5 - 1.75);
          sampleOrlaExtendedFrameInto(fCurv, bs.sCenter + lsCorner);
          const hC = Math.max(1e-9, Math.hypot(fCurv.tangentX, fCurv.tangentZ));
          const rxC = -fCurv.tangentZ / hC;
          const rzC = fCurv.tangentX / hC;
          for (let dC = 14.5; dC <= 46.5; dC += 6.4) {
            const gSeed = bi * 73.1 + dC * 4.7 + endSign * 19.3;
            const scXZ = 0.82 + hash01(gSeed * 2.3) * 0.42;
            const scY = 1.10 + hash01(gSeed * 4.1) * 1.45;
            this.dummy.position.set(
              fCurv.posX + rxC * dC,
              fCurv.posY + 0.10,
              fCurv.posZ + rzC * dC
            );
            this.dummy.rotation.set(0, hash01(gSeed * 6.7) * Math.PI * 2, 0);
            this.dummy.scale.set(scXZ, scY, scXZ);
            this.dummy.updateMatrix();
            gardenMats.push(this.dummy.matrix.clone());

            const gTone = 0.84 + hash01(gSeed * 8.9) * 0.28;
            gTint.setRGB(gTone * 0.95, gTone * 1.04, gTone * 0.94);
            gardenCols.push(gTint.clone());
          }
        }
      }

      // Emit physical city-block slabs (1 InstancedMesh)
      if (slabMats.length > 0) {
        const blockInst = new THREE.InstancedMesh(bldgBoxGeom, blockSlabMat, slabMats.length);
        blockInst.name = 'rioOrlaCityBlocks';
        for (let i = 0; i < slabMats.length; i++) {
          blockInst.setMatrixAt(i, slabMats[i]);
        }
        blockInst.instanceMatrix.needsUpdate = true;
        blockInst.computeBoundingSphere();
        blockInst.frustumCulled = true;
        this.group.add(blockInst);
      }

      // Emit 4 distinct 3D Carioca building typology InstancedMeshes (1 single material each — ZERO arrays!)
      const emitOrlaBldgInst = (
        name: string,
        geom: THREE.BufferGeometry,
        mats: THREE.Matrix4[],
        tints: THREE.Color[],
        mat: THREE.Material
      ) => {
        if (mats.length === 0) return;
        const inst = new THREE.InstancedMesh(geom, mat, mats.length);
        inst.name = name;
        for (let i = 0; i < mats.length; i++) {
          inst.setMatrixAt(i, mats[i]);
          inst.setColorAt(i, tints[i]);
        }
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.computeBoundingSphere();
        inst.frustumCulled = true;
        this.group.add(inst);
      };
      emitOrlaBldgInst('rioBuildings_IpanemaLeblon_T1', orlaBldgGeom1, matsByType[0], tintsByType[0], orlaBldgMat1);
      emitOrlaBldgInst('rioBuildings_IpanemaLeblon_T2', orlaBldgGeom2, matsByType[1], tintsByType[1], orlaBldgMat2);
      emitOrlaBldgInst('rioBuildings_IpanemaLeblon_T3', orlaBldgGeom3, matsByType[2], tintsByType[2], orlaBldgMat3);
      emitOrlaBldgInst('rioBuildings_IpanemaLeblon_T4', orlaBldgGeom4, matsByType[3], tintsByType[3], orlaBldgMat4);

      // Emit Granite Plinths & Wrought-Iron Fences (1 single InstancedMesh, alphaTest: 0.5, transparent: false!)
      if (fenceMats.length > 0) {
        const fenceGeom = this.trackGeo(createOrlaFenceBayGeometryUint16());
        const fenceMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            map: orlaFenceAtlasTex,
            color: 0xffffff,
            alphaTest: 0.5,
            transparent: false,
            roughness: 0.45,
            metalness: 0.55,
            envMapIntensity: 0.45,
            emissive: 0x1c2028,
            emissiveIntensity: 0.25,
            side: THREE.DoubleSide,
          })
        );
        const fenceInst = new THREE.InstancedMesh(fenceGeom, fenceMat, fenceMats.length);
        fenceInst.name = 'rioOrlaFencesAndPlinths';
        for (let i = 0; i < fenceMats.length; i++) {
          fenceInst.setMatrixAt(i, fenceMats[i]);
        }
        fenceInst.instanceMatrix.needsUpdate = true;
        fenceInst.computeBoundingSphere();
        fenceInst.frustumCulled = true;
        this.group.add(fenceInst);
      }

      // Emit Tropical Front Gardens (1 single InstancedMesh, alphaTest: 0.5, transparent: false, ZERO spheres/cubes!)
      if (gardenMats.length > 0) {
        const gardenGeom = this.trackGeo(createOrlaFrontGardenGeometryUint16());
        const gardenMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            map: orlaFrontGardenTex,
            color: 0xffffff,
            alphaTest: 0.5,
            transparent: false,
            roughness: 0.88,
            metalness: 0.0,
            envMapIntensity: 0.20,
            emissive: 0x132818,
            emissiveIntensity: 0.28,
            side: THREE.DoubleSide,
          })
        );
        const gardenInst = new THREE.InstancedMesh(gardenGeom, gardenMat, gardenMats.length);
        gardenInst.name = 'rioOrlaFrontGardens';
        for (let i = 0; i < gardenMats.length; i++) {
          gardenInst.setMatrixAt(i, gardenMats[i]);
          gardenInst.setColorAt(i, gardenCols[i]);
        }
        gardenInst.instanceMatrix.needsUpdate = true;
        if (gardenInst.instanceColor) gardenInst.instanceColor.needsUpdate = true;
        gardenInst.computeBoundingSphere();
        gardenInst.frustumCulled = true;
        this.group.add(gardenInst);
      }
    }

    // Non-Orla urban sectors (São Conrado Miolo, São Conrado Orla, Barra — UNCHANGED!)
    const urbanSectors: {
      name: string;
      s0: number;
      s1: number;
      step: number;
      rows: number;
      minH: number;
      maxH: number;
      bothSides?: boolean;
    }[] = [
      { name: 'SaoConradoMiolo', s0: B.saoConradoMioloStart + 110, s1: B.saoConradoOrlaStart - 95, step: 48, rows: 1, minH: 22, maxH: 56, bothSides: true },
      { name: 'SaoConradoOrla', s0: B.saoConradoOrlaStart + 45, s1: B.pepinoRoundaboutS - 75, step: 42, rows: 1, minH: 28, maxH: 60 },
      { name: 'Barra', s0: B.barraChegadaStart + 55, s1: RIO_SPRINT_MAX_S - 60, step: 40, rows: 2, minH: 24, maxH: 58 },
    ];
    const facadePalette: readonly [number, number, number][] = [
      [0.84, 0.87, 0.92],
      [0.95, 0.90, 0.82],
      [0.78, 0.84, 0.92],
      [0.90, 0.88, 0.85],
    ];
    const bTint = new THREE.Color();
    for (const us of urbanSectors) {
      const matrices: THREE.Matrix4[] = [];
      const tints: THREE.Color[] = [];
      for (let s = us.s0; s <= us.s1; s += us.step) {
        sampleRioSplineInto(fB, s);
        if (Math.abs(fB.curvature) > 0.022) continue;
        const yaw = headingYawFromFrame(fB);
        const sides = us.bothSides ? [-1, 1] : [1];
        for (const side of sides) {
          for (let row = 0; row < us.rows; row++) {
            const w = 15 + hash01(s * 0.37 + row * 19 + side * 7) * 9;
            const d = 14 + hash01(s * 0.53 + row * 29 + side * 11) * 10;
            const h = us.minH + hash01(s * 0.89 + row * 43 + side * 13) * (us.maxH - us.minH);
            const frontEdge = fB.halfRoadW + 12.5;
            const lat =
              side *
              (frontEdge + d * 0.5 + row * 28.0 + hash01(s * 0.21 + row * 7) * 3.5);
            const wx = fB.posX + fB.rightX * lat;
            const wz = fB.posZ + fB.rightZ * lat;
            const gy = Math.max(OCEAN_Y + 2.5, fB.posY - 0.5);

            this.dummy.position.set(wx, gy, wz);
            this.dummy.rotation.set(0, yaw, 0);
            this.dummy.scale.set(d, h, w);
            this.dummy.updateMatrix();
            matrices.push(this.dummy.matrix.clone());

            const pal = facadePalette[Math.floor(hash01(s * 1.13 + row * 31) * facadePalette.length)];
            bTint.setRGB(pal[0], pal[1], pal[2]);
            tints.push(bTint.clone());
          }
        }
      }
      if (matrices.length > 0) {
        const inst = new THREE.InstancedMesh(bldgBoxGeom, bldgMat, matrices.length);
        inst.name = `rioBuildings_${us.name}`;
        for (let i = 0; i < matrices.length; i++) {
          inst.setMatrixAt(i, matrices[i]);
          inst.setColorAt(i, tints[i]);
        }
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.computeBoundingSphere();
        inst.frustumCulled = true;
        this.group.add(inst);
      }
    }

    // 15b. CANAL DO JARDIM DE ALAH ICONIC WHITE-AND-BLUE-WAVE BEACH PORTAL WALLS (1 mesh!)
    //      Positioned at d ∈ [-28.0 m, -17.0 m], flanking the 22 m open canal mouth at s = sCanal ± 11.45 m
    {
      const waveWallMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          map: canalBlueWaveTex,
          color: 0xffffff,
          roughness: 0.78,
          metalness: 0.02,
          envMapIntensity: 0.22,
          emissive: 0x263444,
          emissiveIntensity: 0.30,
          side: THREE.FrontSide,
        })
      );
      const wallParts: THREE.BufferGeometry[] = [];
      const wallLen = 11.0; // spans d ∈ [-28.0, -17.0 m] -> center d = -22.5 m
      const wallH = 2.65;
      const wallThick = 0.85;
      for (const bankSign of [-1, 1] as const) {
        const sWall = sCanal + bankSign * (ORLA_CANAL_WATER_HALF_W + 0.45);
        sampleOrlaExtendedFrameInto(fB, sWall);
        const yaw = headingYawFromFrame(fB);
        const wBox = new THREE.BoxGeometry(wallLen, wallH, wallThick);
        const m = new THREE.Matrix4();
        const wx = fB.posX + fB.rightX * -22.5;
        const wz = fB.posZ + fB.rightZ * -22.5;
        m.makeRotationY(yaw);
        m.setPosition(wx, fB.posY + wallH * 0.5 - 0.15, wz);
        wBox.applyMatrix4(m);
        wallParts.push(wBox);
      }
      const waveWallMesh = new THREE.Mesh(
        this.trackGeo(mergeSimpleGeometriesUint16(wallParts)),
        waveWallMat
      );
      waveWallMesh.name = 'rioCanalBlueWaveWalls';
      waveWallMesh.frustumCulled = true;
      this.group.add(waveWallMesh);
    }

    // 15c. 8 ILLUMINATED BEACH KIOSKS ON PROMENADE (d = -22.2 m, every ~220 m, skipping Canal mouth!)
    //      Grouped into ONLY 2 InstancedMeshes (rioOrlaKiosks + rioOrlaKiosksGlow):
    //      Low 14 x 4.5 m wood deck, low 2.6 m counter with warm #ffcf85 emissive fascia, 4 light/navy umbrellas & tables
    const orlaKioskStationsS: readonly number[] = [150, 380, 610, 840, 1180, 1410, 1640, 1870];
    {
      const kioskParts: THREE.BufferGeometry[] = [];
      // Low wooden promenade deck (4.5 m along X/R x 14.0 m along Z/T x 0.18 m tall)
      const deck = new THREE.BoxGeometry(4.5, 0.18, 14.0);
      deck.translate(0, 0.09, 0);
      kioskParts.push(paintGeomSolidColor(deck, 0x826044));

      // Low modern kiosk service counter & slim flat roof canopy (height = 2.60 m -> open sea horizon!)
      const counter = new THREE.BoxGeometry(2.3, 1.15, 5.8);
      counter.translate(0.15, 0.75, 0);
      kioskParts.push(paintGeomSolidColor(counter, 0xd8d2c7));

      const backCore = new THREE.BoxGeometry(1.4, 2.35, 3.8);
      backCore.translate(0.45, 1.35, 0);
      kioskParts.push(paintGeomSolidColor(backCore, 0xc9c3b8));

      const roof = new THREE.BoxGeometry(3.2, 0.16, 6.8);
      roof.translate(0.0, 2.52, 0);
      kioskParts.push(paintGeomSolidColor(roof, 0x625d56));

      // 4 slim support posts under roof
      for (const px of [-1.25, 1.25]) {
        for (const pz of [-2.9, 2.9]) {
          const post = new THREE.BoxGeometry(0.11, 2.35, 0.11);
          post.translate(px, 1.35, pz);
          kioskParts.push(paintGeomSolidColor(post, 0x52565e));
        }
      }

      // 4 beach umbrellas (#e6e2d8 off-white & #2a4d69 coastal navy) + 4 low round bistro tables on deck wings
      const umbOffsets: readonly [number, number, number][] = [
        [-0.45, -4.45, 0xe6e2d8],
        [0.55, -5.85, 0x2a4d69],
        [-0.45, 4.45, 0x2a4d69],
        [0.55, 5.85, 0xe6e2d8],
      ];
      for (const [ux, uz, canopyHex] of umbOffsets) {
        const pole = new THREE.CylinderGeometry(0.035, 0.04, 2.35, 6);
        pole.translate(ux, 1.32, uz);
        kioskParts.push(paintGeomSolidColor(pole, 0xcac6be));

        const canopy = new THREE.ConeGeometry(1.28, 0.42, 8);
        canopy.translate(ux, 2.48, uz);
        kioskParts.push(paintGeomSolidColor(canopy, canopyHex));

        const tableTop = new THREE.CylinderGeometry(0.55, 0.55, 0.07, 8);
        tableTop.translate(ux, 0.88, uz);
        kioskParts.push(paintGeomSolidColor(tableTop, 0xd4cfc5));
      }

      const kioskGeom = this.trackGeo(mergeSimpleGeometriesUint16(kioskParts));
      const kioskMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.80,
          metalness: 0.04,
          emissive: 0x22201d,
          emissiveIntensity: 0.24,
          side: THREE.FrontSide,
        })
      );

      // Warm emissive fascia strip + service bar glow collected for consolidated rioOrlaWarmEmissiveFixtures (-1 draw call!)
      const orlaWarmGlowParts: THREE.BufferGeometry[] = [];
      const kioskInst = new THREE.InstancedMesh(kioskGeom, kioskMat, orlaKioskStationsS.length);
      kioskInst.name = 'rioOrlaKiosks';

      for (let i = 0; i < orlaKioskStationsS.length; i++) {
        sampleOrlaExtendedFrameInto(fB, orlaKioskStationsS[i]);
        const yaw = headingYawFromFrame(fB);
        const wx = fB.posX + fB.rightX * -22.2;
        const wz = fB.posZ + fB.rightZ * -22.2;
        this.dummy.position.set(wx, fB.posY + 0.14, wz);
        this.dummy.rotation.set(0, yaw, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        kioskInst.setMatrixAt(i, this.dummy.matrix);

        const fascia = new THREE.BoxGeometry(3.05, 0.14, 6.45);
        fascia.translate(0, 2.36, 0);
        fascia.applyMatrix4(this.dummy.matrix);
        orlaWarmGlowParts.push(paintGeomSolidColor(fascia, 0xffdc94));

        const barGlow = new THREE.BoxGeometry(2.38, 0.22, 5.65);
        barGlow.translate(0.15, 1.24, 0);
        barGlow.applyMatrix4(this.dummy.matrix);
        orlaWarmGlowParts.push(paintGeomSolidColor(barGlow, 0xffcf7e));
      }
      kioskInst.instanceMatrix.needsUpdate = true;
      kioskInst.computeBoundingSphere();
      kioskInst.frustumCulled = true;
      this.group.add(kioskInst);

      // Stash kiosk glow parts on closure array so 15g merges median lamp bulbs into 1 single draw call
      (this as unknown as { _orlaWarmGlowTmp?: THREE.BufferGeometry[] })._orlaWarmGlowTmp = orlaWarmGlowParts;
    }

    // 15d. MIXED CENTRAL MEDIAN AMENDOEIRAS + JARDIM DE ALAH PARK TREES (2 InstancedMeshes!)
    //      Reuses canopyTrunkMat & canopyLeafMat (alphaTest: 0.5, transparent: false, ZERO PointLights).
    //      Short gently leaning trunk (3.2–4.2 m) + 8 curved foliage cards whose LOWEST vertex is strictly
    //      >= 5.2 m local (>= 4.68 m world at min scale 0.90 -> GUARANTEED >= 4.6 m clearance above asphalt!)
    const medianPalmPositions: { x: number; y: number; z: number; yaw: number; s: number }[] = [];
    {
      const amTrunkParts: THREE.BufferGeometry[] = [];
      const tLow = new THREE.CylinderGeometry(0.24, 0.34, 2.2, 7);
      tLow.rotateZ(0.07);
      tLow.translate(0.08, 1.1, 0);
      const tHigh = new THREE.CylinderGeometry(0.18, 0.24, 1.8, 7);
      tHigh.rotateZ(0.11);
      tHigh.translate(0.25, 3.0, 0);
      amTrunkParts.push(tLow, tHigh);
      // 3 spreading upper boughs supporting the broad amendoeira umbrella crown (reaching y = 4.9..5.3 m)
      for (let b = 0; b < 3; b++) {
        const ang = (b / 3) * Math.PI * 2 + 0.4;
        const bough = new THREE.CylinderGeometry(0.09, 0.15, 2.1, 6);
        bough.rotateZ(0.62);
        bough.rotateY(ang);
        bough.translate(0.32 + Math.cos(ang) * 0.65, 4.45, Math.sin(ang) * 0.65);
        amTrunkParts.push(bough);
      }
      const amendoeiraTrunkGeom = this.trackGeo(mergeSimpleGeometriesUint16(amTrunkParts));

      // 8 curved broad-canopy foliage cards strictly above y = 5.25 m local (scale >= 0.90 => minY >= 4.72 m >= 4.6 m!)
      const amLeafParts: THREE.BufferGeometry[] = [];
      for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * Math.PI * 2 + (k % 2 === 0 ? 0.18 : -0.14);
        const card = new THREE.PlaneGeometry(4.4, 3.2, 2, 2);
        const p = card.getAttribute('position');
        for (let vi = 0; vi < p.count; vi++) {
          const px = p.getX(vi);
          const py = p.getY(vi);
          // Gentle organic dome curvature along local Z
          const dome = -0.10 * (px * px + py * py);
          p.setZ(vi, dome);
        }
        // Lay card mostly horizontal/umbrellalike with slight outward tilt so crown reads wide & shady
        card.rotateX(-Math.PI * 0.42 + (k % 2 === 0 ? 0.12 : -0.08));
        card.rotateY(ang);
        const rOut = k % 2 === 0 ? 1.55 : 2.15;
        const cy = k % 2 === 0 ? 6.55 : 6.05;
        card.translate(0.30 + Math.cos(ang) * rOut, cy, Math.sin(ang) * rOut);
        // Hard clamp every foliage vertex strictly >= 5.25 m local so clearance >= 4.6 m is MATHEMATICAL!
        for (let vi = 0; vi < p.count; vi++) {
          if (p.getY(vi) < 5.25) p.setY(vi, 5.25);
        }
        card.computeVertexNormals();
        amLeafParts.push(card);
      }
      const amendoeiraLeafGeom = this.trackGeo(mergeSimpleGeometriesUint16(amLeafParts));

      const amMats: THREE.Matrix4[] = [];
      const MEDIAN_VEG_D = -6.65;

      // Alternate tall coastal palms (7.5–9.5 m) & broad-canopy amendoeiras along solid median islands
      let vegIdx = 0;
      for (let s = ORLA_REAR_EXT_MIN_S + 26; s <= sOrlaMedianEnd - 14; s += 26) {
        if (
          isInOrlaMedianOpening(s) ||
          isInOrlaMedianOpening(s - 6.0) ||
          isInOrlaMedianOpening(s + 6.0)
        ) {
          continue;
        }
        // STRICTLY NEVER on Canal bridge or approaches!
        if (Math.abs(s - sCanal) <= ORLA_CANAL_HALF_W + 4.0) continue;
        // Keep clear of CET-Rio gantries & start gantry
        if (
          Math.abs(s) < 12 ||
          Math.abs(s - 650) < 12 ||
          Math.abs(s - 1450) < 12 ||
          Math.abs(s - 1920) < 12
        ) {
          continue;
        }
        // Avoid overlapping median lampposts (spaced every 48 m from delfimS0+24)
        const lampPhase = Math.abs((((s - (delfimS0 + 24)) % 48) + 48) % 48);
        if (lampPhase < 5.5 || lampPhase > 42.5) continue;

        sampleOrlaExtendedFrameInto(fB, s);
        const wx = fB.posX + fB.rightX * MEDIAN_VEG_D;
        const wz = fB.posZ + fB.rightZ * MEDIAN_VEG_D;
        const yaw = hash01(s * 2.91) * Math.PI * 2;

        if (vegIdx % 2 === 0) {
          // Tall coastal palm (trunk 9.1 m * scale 0.84..1.04 => 7.6..9.5 m!)
          medianPalmPositions.push({
            x: wx,
            y: fB.posY + 0.12,
            z: wz,
            yaw,
            s: 0.84 + hash01(s * 5.17) * 0.20,
          });
        } else {
          // Broad-canopy amendoeira (scale 0.90..1.05 -> trunk 3.6–4.2 m, min leaf y >= 4.72 m!)
          const sc = 0.90 + hash01(s * 3.73) * 0.15;
          this.dummy.position.set(wx, fB.posY + 0.12, wz);
          this.dummy.rotation.set(0, yaw, 0);
          this.dummy.scale.set(sc, sc, sc);
          this.dummy.updateMatrix();
          amMats.push(this.dummy.matrix.clone());
        }
        vegIdx++;
      }

      // Doubled Jardim de Alah park tree canopy flanking BOTH canal banks (inner ±14.8 m every 13 m
      // + outer park sidewalk borders ±34.5 m every 18 m, d ∈ [+12, +268 m], canopies 7–12 m wide!)
      for (const parkLine of [
        { sOff: -14.8, dMax: 268.0, step: 13.0 },
        { sOff: 14.8, dMax: 268.0, step: 13.0 },
        { sOff: -34.5, dMax: 228.0, step: 18.0 },
        { sOff: 34.5, dMax: 228.0, step: 18.0 },
      ]) {
        sampleOrlaExtendedFrameInto(fB, sCanal + parkLine.sOff);
        for (let dPark = 14.0; dPark <= parkLine.dMax; dPark += parkLine.step) {
          const jitterS = (hash01(dPark * 2.3 + parkLine.sOff * 7.1) - 0.5) * 2.4;
          const sc = 1.08 + hash01(dPark * 1.7 + parkLine.sOff) * 0.42; // 7–11.5 m organic canopy span
          this.dummy.position.set(
            fB.posX + fB.rightX * dPark + fB.tangentX * jitterS,
            fB.posY + 0.15,
            fB.posZ + fB.rightZ * dPark + fB.tangentZ * jitterS
          );
          this.dummy.rotation.set(0, hash01(dPark * 3.1 + parkLine.sOff) * Math.PI * 2, 0);
          this.dummy.scale.set(sc, sc * 0.96, sc);
          this.dummy.updateMatrix();
          amMats.push(this.dummy.matrix.clone());
        }
      }

      // Lagoa Rodrigo de Freitas South & Curving West Margin Park trees (d ∈ [+246, shoreD - 6 m], skipping Canal!)
      for (let sLag = ORLA_ROAD_EAST_MIN_S + 10.0; sLag <= sOrlaEnd - ORLA_URBAN_MAX_S_OFFSET - 10.0; sLag += 24.0) {
        if (Math.abs(sLag - sCanal) < 24.0) continue;
        sampleOrlaExtendedFrameInto(fB, sLag);
        const shoreD = getOrlaLagoaSouthShoreD(sLag);
        const dBase = Math.max(247.0, shoreD - 32.0);
        const dSpan = Math.max(8.0, Math.min(24.0, shoreD - dBase - 6.0));
        const dTree = dBase + hash01(sLag * 0.83) * dSpan;
        const sc = 1.05 + hash01(sLag * 1.91) * 0.40;
        this.dummy.position.set(
          fB.posX + fB.rightX * dTree,
          fB.posY - 0.15,
          fB.posZ + fB.rightZ * dTree
        );
        this.dummy.rotation.set(0, hash01(sLag * 4.37) * Math.PI * 2, 0);
        this.dummy.scale.set(sc, sc * 0.95, sc);
        this.dummy.updateMatrix();
        amMats.push(this.dummy.matrix.clone());
      }

      // Wooded Cross-Street Sidewalks (0 extra draw calls — reuses rioOrlaAmendoeiraTrunks & Foliage!)
      // Placed on BOTH side sidewalks (cs ± 8.3 m) at d = +22, +44, +72, +98 m, preserving clear 16 m carriageway!
      const crossStreetTreeD: readonly number[] = [22.0, 44.0, 72.0, 98.0];
      for (let ci = 0; ci < delfimCrossStreetsS.length; ci++) {
        const cs = delfimCrossStreetsS[ci];
        if (cs < ORLA_ROAD_EAST_MIN_S + 14.0 || cs > sOrlaMedianEnd - 14.0) continue;
        for (const sideSign of [-1, 1] as const) {
          sampleOrlaExtendedFrameInto(fB, cs + sideSign * 8.3);
          for (let di = 0; di < crossStreetTreeD.length; di++) {
            const dT = crossStreetTreeD[di];
            const sc = 0.90 + hash01(cs * 1.7 + dT * 3.1 + sideSign * 11.3) * 0.22; // canopy >= 4.72 m > 4.6 m!
            this.dummy.position.set(
              fB.posX + fB.rightX * dT,
              fB.posY + 0.15,
              fB.posZ + fB.rightZ * dT
            );
            this.dummy.rotation.set(0, hash01(cs * 2.9 + dT * 5.3 + sideSign) * Math.PI * 2, 0);
            this.dummy.scale.set(sc, sc, sc);
            this.dummy.updateMatrix();
            amMats.push(this.dummy.matrix.clone());
          }
        }
      }

      if (amMats.length > 0) {
        const amTrunks = new THREE.InstancedMesh(amendoeiraTrunkGeom, canopyTrunkMat, amMats.length);
        amTrunks.name = 'rioOrlaAmendoeiraTrunks';
        const amLeaves = new THREE.InstancedMesh(amendoeiraLeafGeom, canopyLeafMat, amMats.length);
        amLeaves.name = 'rioOrlaAmendoeiraFoliage';
        for (let i = 0; i < amMats.length; i++) {
          amTrunks.setMatrixAt(i, amMats[i]);
          amLeaves.setMatrixAt(i, amMats[i]);
        }
        amTrunks.instanceMatrix.needsUpdate = true;
        amLeaves.instanceMatrix.needsUpdate = true;
        amTrunks.computeBoundingSphere();
        amLeaves.computeBoundingSphere();
        amTrunks.frustumCulled = true;
        amLeaves.frustumCulled = true;
        this.group.add(amTrunks, amLeaves);
      }
    }

    // 15e. PARKED CARS ALONG CENTRAL MEDIAN (1 vertex-colored + instanceColor InstancedMesh!)
    //      Parallel to T at d = -4.25 m (main edge, leaving ~8.0 m free!) & d = -9.05 m (beach edge).
    //      EXCLUSIVELY in the middle of each 115 m block (>= 24 m clearance from every 14 m opening!),
    //      ZERO on Canal bridge, ZERO in final 180 m C1 funnel, tires flush at y = yPista(s)!
    {
      const carParts: THREE.BufferGeometry[] = [];
      // Lower painted body (width 1.80 m along X, height 0.62 m, length 4.32 m along Z)
      const body = new THREE.BoxGeometry(1.80, 0.62, 4.32);
      body.translate(0, 0.54, 0);
      carParts.push(paintGeomSolidColor(body, 0xffffff));

      // Painted greenhouse roof & pillars
      const roof = new THREE.BoxGeometry(1.52, 0.48, 2.15);
      roof.translate(0, 1.08, 0.16);
      carParts.push(paintGeomSolidColor(roof, 0xf2f4f8));

      // Dark tinted windshield, rear & side glass band
      const glass = new THREE.BoxGeometry(1.56, 0.36, 2.26);
      glass.translate(0, 1.04, 0.16);
      carParts.push(paintGeomSolidColor(glass, 0x1e242e));

      // Dark lower bumper trim
      const bumper = new THREE.BoxGeometry(1.82, 0.22, 4.40);
      bumper.translate(0, 0.26, 0);
      carParts.push(paintGeomSolidColor(bumper, 0x262a32));

      // 4 tires flush with asphalt at exact y = 0.0 (radius 0.31 m -> center y = 0.31 m!)
      for (const wx of [-0.84, 0.84]) {
        for (const wz of [-1.32, 1.32]) {
          const wheel = new THREE.CylinderGeometry(0.31, 0.31, 0.24, 8);
          wheel.rotateZ(Math.PI * 0.5);
          wheel.translate(wx, 0.31, wz);
          carParts.push(paintGeomSolidColor(wheel, 0x1a1d22));
        }
      }

      const parkedCarGeom = this.trackGeo(mergeSimpleGeometriesUint16(carParts));
      const parkedCarMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.42,
          metalness: 0.32,
          envMapIntensity: 0.48,
          emissive: 0x181c24,
          emissiveIntensity: 0.22,
          side: THREE.FrontSide,
        })
      );

      // Varied nocturnal Carioca paint colors (prata, branco, cinza, azul, vinho)
      const carPaintHex: readonly number[] = [
        0xbec6cf, // prata
        0xe4e8ec, // branco
        0x8b939d, // cinza
        0x527ca4, // azul
        0x9c3e45, // vinho
        0xa6aeb8, // prata escuro
      ];

      const carMats: THREE.Matrix4[] = [];
      const carCols: THREE.Color[] = [];
      const sMaxParkedCar = sOrlaEnd - 185.0; // strictly ZERO cars in final 180 m C1 funnel!
      const kMinC = Math.floor((ORLA_ROAD_EAST_MIN_S + ORLA_OPENING_PHASE_OFFSET_M) / ORLA_CROSS_STREET_PERIOD_M);
      const kMaxC = Math.ceil((sMaxParkedCar + ORLA_OPENING_PHASE_OFFSET_M) / ORLA_CROSS_STREET_PERIOD_M);

      for (let k = kMinC; k <= kMaxC; k++) {
        const blockStart = k * ORLA_CROSS_STREET_PERIOD_M - ORLA_OPENING_PHASE_OFFSET_M;
        const blockEnd = blockStart + ORLA_CROSS_STREET_BLOCK_M;
        // STRICT >= 24.0 m clearance before & after every 14 m opening AND strictly s >= -240 m!
        const safeStart = Math.max(ORLA_ROAD_EAST_MIN_S + 24.0, blockStart + 24.0);
        const safeEnd = Math.min(sMaxParkedCar, blockEnd - 24.0);
        if (safeEnd - safeStart < 8.0) continue;

        for (const sideInfo of [
          { d: -4.25, flipYaw: 0 },
          { d: -9.05, flipYaw: Math.PI },
        ]) {
          for (let s = safeStart + 3.0; s <= safeEnd - 3.0; s += 11.5) {
            // Skip occasional empty parking stalls for organic realism
            if (hash01(s * 0.73 + sideInfo.d * 3.1) > 0.72) continue;
            // STRICT ZERO cars on Canal bridge & approaches!
            if (Math.abs(s - sCanal) <= ORLA_CANAL_HALF_W + 12.0) continue;

            sampleOrlaExtendedFrameInto(fB, s);
            const yaw = headingYawFromFrame(fB) + sideInfo.flipYaw;
            const wx = fB.posX + fB.rightX * sideInfo.d;
            const wz = fB.posZ + fB.rightZ * sideInfo.d;

            this.dummy.position.set(wx, fB.posY, wz);
            this.dummy.rotation.set(0, yaw, 0);
            this.dummy.scale.set(1, 1, 1);
            this.dummy.updateMatrix();
            carMats.push(this.dummy.matrix.clone());

            const hex = carPaintHex[Math.floor(hash01(s * 1.91 + sideInfo.d * 7.7) * carPaintHex.length)];
            carCols.push(new THREE.Color(hex));
          }
        }
      }

      if (carMats.length > 0) {
        const carInst = new THREE.InstancedMesh(parkedCarGeom, parkedCarMat, carMats.length);
        carInst.name = 'rioOrlaParkedCars';
        for (let i = 0; i < carMats.length; i++) {
          carInst.setMatrixAt(i, carMats[i]);
          carInst.setColorAt(i, carCols[i]);
        }
        carInst.instanceMatrix.needsUpdate = true;
        if (carInst.instanceColor) carInst.instanceColor.needsUpdate = true;
        carInst.computeBoundingSphere();
        carInst.frustumCulled = true;
        this.group.add(carInst);
      }
    }

    // 15f & 15g. INTERSECTION CANTILEVER TRAFFIC LIGHTS + RIOLUZ MEDIAN LAMPPOSTS + LIGHT POOLS
    //      Consolidated pole hardware (traffic lights + median lampposts -> 1 static vertex-colored mesh
    //      rioOrlaStreetPoles) and consolidated warm emissive fixtures (kiosk glow + median lamp bulbs ->
    //      1 static mesh rioOrlaWarmEmissiveFixtures) to stay strictly within WebGL2 <= 150 draw-call budget!
    const lampPoleMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.42, metalness: 0.68 })
    );
    {
      const orlaStreetPoleParts: THREE.BufferGeometry[] = [];
      const orlaWarmGlowParts: THREE.BufferGeometry[] =
        (this as unknown as { _orlaWarmGlowTmp?: THREE.BufferGeometry[] })._orlaWarmGlowTmp ?? [];
      delete (this as unknown as { _orlaWarmGlowTmp?: THREE.BufferGeometry[] })._orlaWarmGlowTmp;

      // 15f. Traffic lights at intersections (d = +6.2 m, clear arm height y = 5.2 m)
      const tlPoleParts: THREE.BufferGeometry[] = [];
      const vPole = new THREE.CylinderGeometry(0.10, 0.13, 5.75, 8);
      vPole.translate(0, 2.875, 0);
      tlPoleParts.push(paintGeomSolidColor(vPole, 0x525a66));

      const hArm = new THREE.BoxGeometry(5.6, 0.18, 0.18);
      hArm.translate(-2.75, 5.42, 0);
      tlPoleParts.push(paintGeomSolidColor(hArm, 0x5c6572));

      for (const hx of [-2.2, -4.6]) {
        const housing = new THREE.BoxGeometry(0.36, 0.92, 0.30);
        housing.translate(hx, 5.66, 0.04);
        tlPoleParts.push(paintGeomSolidColor(housing, 0x242932));
      }

      const signBoard = new THREE.BoxGeometry(0.92, 0.36, 0.06);
      signBoard.translate(-0.48, 3.25, 0.09);
      tlPoleParts.push(paintGeomSolidColor(signBoard, 0x1a569c));
      const signTrim = new THREE.BoxGeometry(0.82, 0.05, 0.07);
      signTrim.translate(-0.48, 3.25, 0.095);
      tlPoleParts.push(paintGeomSolidColor(signTrim, 0xe8eef5));

      const tlPoleProto = mergeSimpleGeometriesUint16(tlPoleParts);

      const sigLensParts: THREE.BufferGeometry[] = [];
      for (const hx of [-2.2, -4.6]) {
        const lens = new THREE.CylinderGeometry(0.11, 0.11, 0.08, 8);
        lens.rotateX(Math.PI * 0.5);
        lens.translate(hx, 5.42, 0.18);
        sigLensParts.push(lens);
      }
      const sigLensProto = mergeSimpleGeometriesUint16(sigLensParts);

      const tlStations: number[] = [];
      for (const cs of delfimCrossStreetsS) {
        if (cs >= ORLA_ROAD_EAST_MIN_S + 24 && cs <= sOrlaMedianEnd - 22) {
          tlStations.push(cs - 8.8);
        }
      }
      tlStations.push(
        sCanal - ORLA_CANAL_AVENUE_CENTER_OFFSET - 7.8,
        sCanal + ORLA_CANAL_AVENUE_CENTER_OFFSET - 7.8
      );

      for (let i = 0; i < tlStations.length; i++) {
        sampleOrlaExtendedFrameInto(fB, tlStations[i]);
        const yaw = headingYawFromFrame(fB);
        const wx = fB.posX + fB.rightX * 6.2;
        const wz = fB.posZ + fB.rightZ * 6.2;
        this.dummy.position.set(wx, fB.posY + 0.16, wz);
        this.dummy.rotation.set(0, yaw, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        const poleClone = tlPoleProto.clone();
        poleClone.applyMatrix4(this.dummy.matrix);
        orlaStreetPoleParts.push(poleClone);

        // Bake colored signal lenses directly into consolidated rioOrlaWarmEmissiveFixtures (-1 draw call!)
        const lensClone = paintGeomSolidColor(sigLensProto.clone(), i % 4 === 2 ? 0xff4238 : 0x28eb6e);
        lensClone.applyMatrix4(this.dummy.matrix);
        orlaWarmGlowParts.push(lensClone);
      }
      tlPoleProto.dispose();
      sigLensProto.dispose();

      // 15g. Thin double-arm Rioluz median lampposts + additive ground light pools (strictly s >= -240 m!)
      const medPoleParts: THREE.BufferGeometry[] = [];
      const mShaft = new THREE.CylinderGeometry(0.06, 0.09, 8.6, 6);
      mShaft.translate(0, 4.3, 0);
      const mArmL = new THREE.BoxGeometry(1.75, 0.08, 0.08);
      mArmL.translate(-0.88, 8.55, 0);
      const mArmR = new THREE.BoxGeometry(1.75, 0.08, 0.08);
      mArmR.translate(0.88, 8.55, 0);
      medPoleParts.push(
        paintGeomSolidColor(mShaft, 0x4b5563),
        paintGeomSolidColor(mArmL, 0x4b5563),
        paintGeomSolidColor(mArmR, 0x4b5563)
      );
      const medPoleProto = mergeSimpleGeometriesUint16(medPoleParts);

      const medBulbParts: THREE.BufferGeometry[] = [];
      const bL = new THREE.BoxGeometry(0.46, 0.11, 0.20);
      bL.translate(-1.62, 8.46, 0);
      const bR = new THREE.BoxGeometry(0.46, 0.11, 0.20);
      bR.translate(1.62, 8.46, 0);
      medBulbParts.push(paintGeomSolidColor(bL, 0xffe4a4), paintGeomSolidColor(bR, 0xffe4a4));
      const medBulbProto = mergeSimpleGeometriesUint16(medBulbParts);

      const poolGeom = this.trackGeo(new THREE.PlaneGeometry(7.2, 7.2));
      poolGeom.rotateX(-Math.PI / 2);
      const poolMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          map: lampLightPoolTex,
          color: 0xffdfaa,
          blending: THREE.AdditiveBlending,
          transparent: true,
          opacity: 0.15,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
          fog: true,
        })
      );

      const poolMats: THREE.Matrix4[] = [];
      const MEDIAN_CENTER_D = -6.55;

      for (let s = ORLA_ROAD_EAST_MIN_S + 24; s <= sOrlaMedianEnd - 12; s += 48) {
        if (
          isInOrlaMedianOpening(s) ||
          isInOrlaMedianOpening(s - 5.0) ||
          isInOrlaMedianOpening(s + 5.0)
        ) {
          continue;
        }
        if (Math.abs(s - sCanal) <= ORLA_CANAL_HALF_W + 2.0) continue;
        if (
          Math.abs(s) < 12 ||
          Math.abs(s - 650) < 12 ||
          Math.abs(s - 1450) < 12 ||
          Math.abs(s - 1920) < 12
        ) {
          continue;
        }

        sampleOrlaExtendedFrameInto(fB, s);
        const yaw = headingYawFromFrame(fB);
        const wx = fB.posX + fB.rightX * MEDIAN_CENTER_D;
        const wz = fB.posZ + fB.rightZ * MEDIAN_CENTER_D;
        this.dummy.position.set(wx, fB.posY + 0.12, wz);
        this.dummy.rotation.set(0, yaw, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();

        const mpClone = medPoleProto.clone();
        mpClone.applyMatrix4(this.dummy.matrix);
        orlaStreetPoleParts.push(mpClone);

        const mbClone = medBulbProto.clone();
        mbClone.applyMatrix4(this.dummy.matrix);
        orlaWarmGlowParts.push(mbClone);

        for (const poolD of [-3.6, -9.5]) {
          this.dummy.position.set(
            fB.posX + fB.rightX * poolD,
            fB.posY + 0.03,
            fB.posZ + fB.rightZ * poolD
          );
          this.dummy.rotation.set(0, yaw, 0);
          this.dummy.scale.set(1, 1, 1);
          this.dummy.updateMatrix();
          poolMats.push(this.dummy.matrix.clone());
        }
      }
      medPoleProto.dispose();
      medBulbProto.dispose();

      // Warm-lit single-arm cross-street lampposts on BOTH side sidewalks (d = +28, +54, +80, +104 m,
      // staggered from cross-street trees -> 0 extra draw calls, reused inside rioOrlaStreetPoles & rioOrlaWarmEmissiveFixtures!)
      {
        const csShaft = new THREE.CylinderGeometry(0.055, 0.08, 7.2, 6);
        csShaft.translate(0, 3.6, 0);
        const csArm = new THREE.BoxGeometry(0.08, 0.08, 1.45);
        csArm.translate(0, 7.15, 0.72);
        const csPoleProto = mergeSimpleGeometriesUint16([
          paintGeomSolidColor(csShaft, 0x4b5563),
          paintGeomSolidColor(csArm, 0x4b5563),
        ]);
        const csBulbBox = new THREE.BoxGeometry(0.22, 0.10, 0.44);
        csBulbBox.translate(0, 7.06, 1.38);
        const csBulbProto = paintGeomSolidColor(csBulbBox, 0xffe4a4);

        const crossStreetPoleD: readonly number[] = [28.0, 54.0, 80.0, 104.0];
        for (let ci = 0; ci < delfimCrossStreetsS.length; ci++) {
          const cs = delfimCrossStreetsS[ci];
          if (cs < ORLA_ROAD_EAST_MIN_S + 14.0 || cs > sOrlaMedianEnd - 14.0) continue;
          for (const sideSign of [-1, 1] as const) {
            sampleOrlaExtendedFrameInto(fB, cs + sideSign * 8.15);
            // Local +Z = -T; when sideSign = +1 (west side, +T), arm points toward +Z (-T, street center) -> yaw;
            // when sideSign = -1 (east side, -T), arm points toward -Z (+T, street center) -> yaw + PI!
            const csYaw = headingYawFromFrame(fB) + (sideSign > 0 ? 0 : Math.PI);
            for (let di = 0; di < crossStreetPoleD.length; di++) {
              const dP = crossStreetPoleD[di];
              this.dummy.position.set(
                fB.posX + fB.rightX * dP,
                fB.posY + 0.15,
                fB.posZ + fB.rightZ * dP
              );
              this.dummy.rotation.set(0, csYaw, 0);
              this.dummy.scale.set(1, 1, 1);
              this.dummy.updateMatrix();

              const pClone = csPoleProto.clone();
              pClone.applyMatrix4(this.dummy.matrix);
              orlaStreetPoleParts.push(pClone);

              const bClone = csBulbProto.clone();
              bClone.applyMatrix4(this.dummy.matrix);
              orlaWarmGlowParts.push(bClone);
            }
          }
        }
        csPoleProto.dispose();
        csBulbProto.dispose();
      }

      if (orlaStreetPoleParts.length > 0) {
        const streetPoleMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xffffff,
            vertexColors: true,
            roughness: 0.45,
            metalness: 0.56,
            emissive: 0x161c26,
            emissiveIntensity: 0.22,
            side: THREE.FrontSide,
          })
        );
        const spMesh = new THREE.Mesh(
          this.trackGeo(mergeSimpleGeometriesUint16(orlaStreetPoleParts)),
          streetPoleMat
        );
        spMesh.name = 'rioOrlaStreetPoles';
        spMesh.frustumCulled = true;
        this.group.add(spMesh);
      }

      if (orlaWarmGlowParts.length > 0) {
        const orlaEmissiveMat = this.trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xffffff,
            vertexColors: true,
            fog: true,
            side: THREE.FrontSide,
          })
        );
        const wgMesh = new THREE.Mesh(
          this.trackGeo(mergeSimpleGeometriesUint16(orlaWarmGlowParts)),
          orlaEmissiveMat
        );
        wgMesh.name = 'rioOrlaWarmEmissiveFixtures';
        wgMesh.frustumCulled = true;
        this.group.add(wgMesh);
      }

      if (poolMats.length > 0) {
        const plInst = new THREE.InstancedMesh(poolGeom, poolMat, poolMats.length);
        plInst.name = 'rioOrlaLampLightPools';
        plInst.renderOrder = 3;
        for (let i = 0; i < poolMats.length; i++) {
          plInst.setMatrixAt(i, poolMats[i]);
        }
        plInst.instanceMatrix.needsUpdate = true;
        plInst.computeBoundingSphere();
        plInst.frustumCulled = true;
        this.group.add(plInst);
      }
    }

    // 15h. CONTINUOUS ZONA SUL MOUNTAIN RANGE HEIGHTFIELD (rioZonaSulMountainRange, 72 x 28 = 2,016 verts!)
    //      Replaces ALL old revolution domes with polar pinch ("bolhas com umbigo")!
    //      Domain s ∈ [-650 m, sOrlaEnd + 180 m], d ∈ [+550 m, +2450 m], Uint16Array, FrontSide CCW, flatShading: false:
    //        1. Morro do Cantagalo / Cabritos (s ≈ -320..+320, d ≈ +680..+1150, 175–220 m)
    //        2. Maciço da Tijuca / Sumaré (s ≈ +450..+1850, d ≈ +1500..+2250, 280–460 m)
    //        3. Pico do Corcovado (s ≈ +820, d ≈ +1720, y ≈ +580 m) + Illuminated Cristo Redentor!
    {
      const colsS = 72;
      const rowsD = 28;
      const vCount = colsS * rowsD; // 2,016 verts (< 65,535 -> Uint16Array!)
      const mPos = new Float32Array(vCount * 3);
      const mCol = new Float32Array(vCount * 3);
      const mIdx = new Uint16Array((colsS - 1) * (rowsD - 1) * 6);

      const sRangeMin = -650.0;
      const sRangeMax = sOrlaEnd + 180.0; // ≈ 2344.7 m
      const dRangeMin = 550.0;
      const dRangeMax = 2450.0;
      const sRef = 750.0;

      const fRef = createRioSplineFrame();
      sampleOrlaExtendedFrameInto(fRef, sRef);
      const hR = Math.max(1e-9, Math.hypot(fRef.tangentX, fRef.tangentZ));
      const txR = fRef.tangentX / hR;
      const tzR = fRef.tangentZ / hR;
      const rxR = -tzR;
      const rzR = txR;

      const rangeToWorldXZ = (sVal: number, dVal: number): [number, number] => {
        const ds = sVal - sRef;
        return [
          fRef.posX + txR * ds + rxR * dVal,
          fRef.posZ + tzR * ds + rzR * dVal,
        ];
      };

      // 3-octave rotated sinusoidal fbm for natural Carioca granite ridges, saddles & spurs (ZERO poles!)
      const evalRangeFbm3 = (wx: number, wz: number): number => {
        const x1 = wx * 0.0022 + wz * 0.0011;
        const z1 = -wx * 0.0011 + wz * 0.0022;
        const o1 = Math.sin(x1 + 0.7) * Math.cos(z1 - 0.4);
        const x2 = wx * 0.0049 - wz * 0.0031;
        const z2 = wx * 0.0031 + wz * 0.0049;
        const o2 = Math.sin(x2 - 1.3) * Math.cos(z2 + 0.9);
        const x3 = wx * 0.0108 + wz * 0.0067;
        const z3 = -wx * 0.0067 + wz * 0.0108;
        const o3 = Math.sin(x3 + 2.1) * Math.cos(z3 - 1.7);
        return o1 * 0.54 + o2 * 0.30 + o3 * 0.16;
      };

      const gRidge = (
        sVal: number, dVal: number,
        sc: number, dc: number,
        sigS: number, sigD: number,
        rotRad: number,
        amp: number,
        sharpness = 1.0
      ): number => {
        const cs = Math.cos(rotRad);
        const sn = Math.sin(rotRad);
        const ds = sVal - sc;
        const dd = dVal - dc;
        const uLoc = (ds * cs - dd * sn) / sigS;
        const vLoc = (ds * sn + dd * cs) / sigD;
        const r2 = uLoc * uLoc + vLoc * vLoc;
        return amp * Math.exp(-0.5 * Math.pow(r2, sharpness));
      };

      const CORCOVADO_S = 820.0;
      const CORCOVADO_D = 1720.0;

      const evalZonaSulMountainY = (sVal: number, dVal: number, u: number, v: number): number => {
        if (u <= 0.001 || u >= 0.999 || v <= 0.001 || v >= 0.999) {
          return OCEAN_Y - 20.0;
        }
        const [wx, wz] = rangeToWorldXZ(sVal, dVal);
        const fbm = evalRangeFbm3(wx, wz);

        // 1. Morro do Cantagalo / Pavão-Pavãozinho / Cabritos (East/NE behind Ipanema & east shore of Lagoa, 175–220 m)
        const hCantagaloMain = gRidge(sVal, dVal, -150, 880, 210, 175, 0.22, 198.0, 0.95);
        const hCantagaloWest = gRidge(sVal, dVal, 115, 1020, 170, 160, -0.18, 178.0, 0.95);
        const hCantagaloEast = gRidge(sVal, dVal, -390, 810, 190, 185, 0.12, 162.0, 0.92);
        const hCantagaloChain = Math.max(hCantagaloMain, hCantagaloWest, hCantagaloEast)
          + 0.16 * Math.min(hCantagaloMain, hCantagaloWest);

        // 2. Maciço da Tijuca / Sumaré / Dona Marta continuous northern massif (d ∈ [+1500, +2250], 280–460 m)
        const hDonaMarta = gRidge(sVal, dVal, 290, 1710, 320, 250, 0.18, 315.0, 0.92);
        const hTijucaCenter = gRidge(sVal, dVal, 840, 1880, 460, 285, -0.08, 355.0, 0.90);
        const hSumare = gRidge(sVal, dVal, 1360, 1950, 390, 265, 0.15, 405.0, 0.92);
        const hTijucaWest = gRidge(sVal, dVal, 1810, 1860, 340, 275, -0.22, 365.0, 0.92);
        const hBackSpine = gRidge(sVal, dVal, 960, 2210, 880, 240, 0.04, 340.0, 0.95);
        const hEastFlank = gRidge(sVal, dVal, -240, 1660, 360, 280, -0.14, 285.0, 0.95);
        // Wooded Gávea / Jardim Botânico west foothills closing the west margin of Lagoa organically
        const hGaveaFoothills = gRidge(sVal, dVal, 2110, 1180, 240, 420, -0.24, 218.0, 0.92);

        const hTijucaChain = Math.max(
          hDonaMarta,
          hTijucaCenter,
          hSumare,
          hTijucaWest,
          hBackSpine,
          hEastFlank,
          hGaveaFoothills
        ) + 0.12 * Math.min(hTijucaCenter, hSumare);

        // 3. Pico do Corcovado iconic granite peak rising smoothly out of the Tijuca massif to y ≈ +580 m!
        const hCorcovadoPeak = gRidge(sVal, dVal, CORCOVADO_S, CORCOVADO_D, 155, 138, -0.10, 260.0, 1.05);

        let rawH = Math.max(hCantagaloChain, hTijucaChain) + hCorcovadoPeak;

        // Modulate mountain ridges naturally with 3-octave fbm (damped slightly near exact Corcovado summit)
        const distCorc = Math.hypot((sVal - CORCOVADO_S) / 140, (dVal - CORCOVADO_D) / 140);
        const fbmScale = lerp(0.04, 0.18, smoothstep(0.0, 1.4, distCorc));
        rawH *= 1.0 + fbm * fbmScale;

        // Keep open Lagoa Rodrigo de Freitas basin (s ∈ [+180, +1880], d ∈ [+550, +1340]) cleanly submerged
        // while allowing Cantagalo (east), Maciço da Tijuca (north), and Gávea foothills (west) to hug the shores!
        const lagoaMaskS = smoothstep(140.0, 340.0, sVal) * (1.0 - smoothstep(1760.0, 1960.0, sVal));
        const lagoaMaskD = 1.0 - smoothstep(1260.0, 1460.0, dVal);
        const lagoaCut = lagoaMaskS * lagoaMaskD;

        // Smooth perimeter skirt fading cleanly to OCEAN_Y - 20 m on all 4 edges
        const envS = smoothstep(0.0, 0.08, u) * (1.0 - smoothstep(0.92, 1.0, u));
        const envD = smoothstep(0.0, 0.07, v) * (1.0 - smoothstep(0.90, 1.0, v));
        const perimEnv = envS * envD * (1.0 - lagoaCut);

        const yMountain = lerp(OCEAN_Y - 20.0, OCEAN_Y + rawH, smoothstep(0.0, 0.22, perimEnv))
          + rawH * (perimEnv - smoothstep(0.0, 0.22, perimEnv)) * 0.45;
        return yMountain;
      };

      let corcovadoBestY = -Infinity;
      let corcovadoWx = 0;
      let corcovadoWz = 0;

      for (let iv = 0; iv < rowsD; iv++) {
        const v = iv / (rowsD - 1);
        const dVal = dRangeMin + v * (dRangeMax - dRangeMin);
        for (let iu = 0; iu < colsS; iu++) {
          const u = iu / (colsS - 1);
          const sVal = sRangeMin + u * (sRangeMax - sRangeMin);
          const [wx, wz] = rangeToWorldXZ(sVal, dVal);
          const wy = evalZonaSulMountainY(sVal, dVal, u, v);

          const p3 = (iv * colsS + iu) * 3;
          mPos[p3] = wx;
          mPos[p3 + 1] = wy;
          mPos[p3 + 2] = wz;

          if (Math.abs(sVal - CORCOVADO_S) < 110 && Math.abs(dVal - CORCOVADO_D) < 110 && wy > corcovadoBestY) {
            corcovadoBestY = wy;
            corcovadoWx = wx;
            corcovadoWz = wz;
          }
        }
      }

      // Check triangle winding so ALL faces are strictly FrontSide CCW upward/southward (+Y)
      const p0x = mPos[0], p0z = mPos[2];
      const p1x = mPos[3], p1z = mPos[5];
      const p2x = mPos[colsS * 3], p2z = mPos[colsS * 3 + 2];
      const rangeCrossY = (p1z - p0z) * (p2x - p0x) - (p1x - p0x) * (p2z - p0z);
      const flipRange = rangeCrossY < 0;

      let ptr = 0;
      for (let iv = 0; iv < rowsD - 1; iv++) {
        const r0 = iv * colsS;
        const r1 = r0 + colsS;
        for (let iu = 0; iu < colsS - 1; iu++) {
          const a = r0 + iu;
          const b = a + 1;
          const c = r1 + iu;
          const d = c + 1;
          if (!flipRange) {
            mIdx[ptr++] = a; mIdx[ptr++] = b; mIdx[ptr++] = c;
            mIdx[ptr++] = b; mIdx[ptr++] = d; mIdx[ptr++] = c;
          } else {
            mIdx[ptr++] = a; mIdx[ptr++] = c; mIdx[ptr++] = b;
            mIdx[ptr++] = b; mIdx[ptr++] = c; mIdx[ptr++] = d;
          }
        }
      }

      const rangeGeom = new THREE.BufferGeometry();
      rangeGeom.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
      rangeGeom.setIndex(new THREE.BufferAttribute(mIdx, 1));
      rangeGeom.computeVertexNormals();

      // Slope-blended vertex colors using REAL computed vertex normals:
      // Atlantic Forest (#2c3d33) + Carioca Granite (#5b5852) wherever normal.y < 0.72!
      const cForest = new THREE.Color(0x2c3d33);
      const cForestLight = new THREE.Color(0x364a3e);
      const cGranite = new THREE.Color(0x5b5852);
      const normAttr = rangeGeom.getAttribute('normal');
      for (let i = 0; i < vCount; i++) {
        const p3 = i * 3;
        const wx = mPos[p3];
        const wy = mPos[p3 + 1];
        const wz = mPos[p3 + 2];
        const ny = normAttr.getY(i);
        const fVar = 0.5 + 0.5 * evalRangeFbm3(wx * 1.6, wz * 1.6);
        const fR = cForest.r + (cForestLight.r - cForest.r) * fVar * 0.55;
        const fG = cForest.g + (cForestLight.g - cForest.g) * fVar * 0.55;
        const fB = cForest.b + (cForestLight.b - cForest.b) * fVar * 0.55;

        // Steep rocky cliffs (normal.y < 0.72) + upper Corcovado granite monolith crown
        const slopeRock = smoothstep(0.76, 0.50, ny);
        const highRock = smoothstep(370.0, 540.0, wy) * 0.65;
        const rockMix = Math.min(1.0, Math.max(slopeRock, highRock));
        mCol[p3] = fR + (cGranite.r - fR) * rockMix;
        mCol[p3 + 1] = fG + (cGranite.g - fG) * rockMix;
        mCol[p3 + 2] = fB + (cGranite.b - fB) * rockMix;
      }
      rangeGeom.setAttribute('color', new THREE.BufferAttribute(mCol, 3));
      rangeGeom.computeBoundingSphere();

      const rangeMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.92,
          metalness: 0.0,
          envMapIntensity: 0.22,
          emissive: 0x141a1d,
          emissiveIntensity: 0.35,
          flatShading: false,
          side: THREE.FrontSide,
          fog: true,
        })
      );

      const rangeMesh = new THREE.Mesh(this.trackGeo(rangeGeom), rangeMat);
      rangeMesh.name = 'rioZonaSulMountainRange';
      rangeMesh.frustumCulled = true;
      this.group.add(rangeMesh);

      // Illuminated minimalist Cristo Redentor atop Pico do Corcovado (h = 32 m, arms span = 24 m)
      const cristoParts: THREE.BufferGeometry[] = [];
      const pedestal = new THREE.BoxGeometry(6.2, 6.0, 6.2);
      pedestal.translate(0, 3.0, 0);
      const robe = new THREE.BoxGeometry(4.4, 24.0, 3.6);
      robe.translate(0, 18.0, 0);
      const arms = new THREE.BoxGeometry(24.0, 2.8, 2.4);
      arms.translate(0, 26.8, 0);
      const head = new THREE.BoxGeometry(2.8, 3.2, 2.8);
      head.translate(0, 31.4, 0);
      cristoParts.push(pedestal, robe, arms, head);

      const cristoGeom = this.trackGeo(mergeSimpleGeometriesUint16(cristoParts));
      const cristoMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xd8d4ca,
          emissive: 0xfff2d6,
          emissiveIntensity: 0.72,
          roughness: 0.72,
          metalness: 0.0,
          side: THREE.FrontSide,
          fog: true,
        })
      );
      const cristoMesh = new THREE.Mesh(cristoGeom, cristoMat);
      cristoMesh.name = 'rioCorcovadoCristoRedentor';
      cristoMesh.position.set(corcovadoWx, corcovadoBestY - 2.0, corcovadoWz);
      // Orient outstretched arms parallel to Ipanema/Leblon coastline so silhouette reads clearly from Orla & Lagoa!
      cristoMesh.rotation.y = headingYawFromFrame(fRef) - Math.PI * 0.5;
      cristoMesh.frustumCulled = true;
      this.group.add(cristoMesh);
    }

    // Street lamps outside Orla (partitioned into 3 corridor bands -> ZERO inside tunnels!)
    const poleParts: THREE.BufferGeometry[] = [];
    const shaft = new THREE.CylinderGeometry(0.08, 0.13, 8.2, 6);
    shaft.translate(0, 4.1, 0);
    const arm = new THREE.BoxGeometry(1.7, 0.12, 0.12);
    arm.translate(0.75, 8.15, 0);
    poleParts.push(shaft, arm);
    const lampPoleGeom = this.trackGeo(mergeSimpleGeometriesUint16(poleParts));
    const lampBulbGeom = this.trackGeo(new THREE.BoxGeometry(0.55, 0.14, 0.24));
    lampBulbGeom.translate(1.45, 8.05, 0);

    const lampBands: { name: string; s0: number; s1: number }[] = [
      { name: 'ZonaSul', s0: sOrlaEnd + 18, s1: B.niemeyerPedreiraStart },
      { name: 'PedreiraSaoConrado', s0: B.niemeyerPedreiraStart, s1: B.joaAcessoStart },
      { name: 'JoaBarra', s0: B.joaAcessoStart, s1: RIO_SPRINT_MAX_S - 40 },
    ];
    for (const lb of lampBands) {
      const mats: THREE.Matrix4[] = [];
      for (let s = lb.s0; s <= lb.s1; s += 46) {
        if (isInTunnel(s, 16)) continue;
        sampleRioSplineInto(fB, s);
        getRoadLateralBoundsInto(bndScratch, s);
        const sec = getTrackSector(s);
        const isCliffOrViaduct =
          sec === 'niemeyer_mirante' ||
          sec === 'niemeyer_vidigal' ||
          sec === 'niemeyer_pedreira' ||
          isOnElevatedSpan(s, 0);
        const side = isCliffOrViaduct ? -1 : 1;
        const lat = side < 0 ? bndScratch.left - 1.1 : bndScratch.right + 1.1;
        const wx = fB.posX + fB.rightX * lat;
        const wz = fB.posZ + fB.rightZ * lat;
        const yaw = headingYawFromFrame(fB) + (side === 1 ? Math.PI : 0);
        this.dummy.position.set(wx, fB.posY, wz);
        this.dummy.rotation.set(0, yaw, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        mats.push(this.dummy.matrix.clone());
      }
      if (mats.length > 0) {
        const pInst = new THREE.InstancedMesh(lampPoleGeom, lampPoleMat, mats.length);
        pInst.name = `rioLampPoles_${lb.name}`;
        const gInst = new THREE.InstancedMesh(lampBulbGeom, this.lampGlowMat, mats.length);
        gInst.name = `rioLampBulbs_${lb.name}`;
        for (let i = 0; i < mats.length; i++) {
          pInst.setMatrixAt(i, mats[i]);
          gInst.setMatrixAt(i, mats[i]);
        }
        pInst.instanceMatrix.needsUpdate = true;
        gInst.instanceMatrix.needsUpdate = true;
        pInst.computeBoundingSphere();
        gInst.computeBoundingSphere();
        pInst.frustumCulled = true;
        gInst.frustumCulled = true;
        this.group.add(pInst, gInst);
      }
    }

    // ORGANIC ARCHING COASTAL PALMS (Orla promenade ONLY at d = -22.5 m, ZERO on central median!
    // + São Conrado Orla + Pepino roundabout + Barra)
    // 8 curved, drooping frond cards with 512x512 serrated leaflet CanvasTexture
    // alphaTest: 0.5, transparent: false, side: THREE.DoubleSide, castShadow: false
    const palmTrunkMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x62503e, roughness: 0.92, metalness: 0.0 })
    );
    const palmFrondMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: palmFrondAlphaTex,
        color: 0xffffff,
        alphaTest: 0.5,
        transparent: false,
        roughness: 0.84,
        metalness: 0.02,
        emissive: 0x162f1c,
        emissiveIntensity: 0.16,
        side: THREE.DoubleSide,
      })
    );

    // Gently curving tapered palm trunk (3 stacked slightly leaning segments)
    const pTrunkParts: THREE.BufferGeometry[] = [];
    const pt0 = new THREE.CylinderGeometry(0.24, 0.34, 3.2, 7);
    pt0.rotateZ(0.04);
    pt0.translate(0.06, 1.6, 0);
    const pt1 = new THREE.CylinderGeometry(0.19, 0.24, 3.2, 7);
    pt1.rotateZ(0.09);
    pt1.translate(0.26, 4.7, 0);
    const pt2 = new THREE.CylinderGeometry(0.14, 0.19, 3.0, 7);
    pt2.rotateZ(0.13);
    pt2.translate(0.58, 7.65, 0);
    pTrunkParts.push(pt0, pt1, pt2);
    const palmTrunkGeom = this.trackGeo(mergeSimpleGeometriesUint16(pTrunkParts));

    // 8 organically arched, drooping curved frond cards radiating from trunk crown (0.76, 9.1, 0)
    const makeArchedPalmFrondCard = (azimuth: number, pitchUp: number, len: number, width: number): THREE.BufferGeometry => {
      const g = new THREE.PlaneGeometry(width, len, 1, 4);
      const p = g.getAttribute('position');
      for (let vi = 0; vi < p.count; vi++) {
        const t = (p.getY(vi) + len * 0.5) / len;
        const radial = t * len;
        const archY = Math.sin(t * Math.PI * 0.82) * (1.1 + pitchUp) - t * t * 1.55;
        p.setY(vi, archY);
        p.setZ(vi, radial);
      }
      g.rotateY(azimuth);
      g.translate(0.76, 9.05, 0);
      g.computeVertexNormals();
      return g;
    };

    const palmFrondParts: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 8; k++) {
      const ang = (k / 8) * Math.PI * 2 + (k % 2 === 0 ? 0.12 : -0.08);
      const upper = k % 2 === 0;
      palmFrondParts.push(
        makeArchedPalmFrondCard(ang, upper ? 0.95 : 0.35, upper ? 3.9 : 4.35, 1.95)
      );
    }
    const palmFrondGeom = this.trackGeo(mergeSimpleGeometriesUint16(palmFrondParts));

    // Partition palms into 2 clean corridor InstancedMesh pairs (ZonaSul + SaoConradoBarra)
    const palmGroups: { name: string; list: { x: number; y: number; z: number; yaw: number; s: number }[] }[] = [
      { name: 'ZonaSul', list: [] },
      { name: 'SaoConradoBarra', list: [] },
    ];

    // Orla Ipanema/Leblon palms: promenade at d = -22.5 m (strictly s >= -240 m, ZERO palms near Arpoador!)
    // + tall coastal palms alternating with amendoeiras on solid central median islands (d = -6.65 m)!
    const ORLA_PROMENADE_PALM_D = -22.5;
    for (let s = ORLA_ROAD_EAST_MIN_S + 16; s <= delfimS1 - 140; s += 28) {
      if (Math.abs(s - sCanal) <= ORLA_CANAL_WATER_HALF_W + 12.0) continue; // Keep Canal mouth open!
      let hitsKiosk = false;
      for (let ki = 0; ki < orlaKioskStationsS.length; ki++) {
        if (Math.abs(s - orlaKioskStationsS[ki]) < 10.5) {
          hitsKiosk = true;
          break;
        }
      }
      if (hitsKiosk) continue;
      sampleOrlaExtendedFrameInto(fB, s);
      palmGroups[0].list.push({
        x: fB.posX + fB.rightX * ORLA_PROMENADE_PALM_D,
        y: fB.posY + 0.14,
        z: fB.posZ + fB.rightZ * ORLA_PROMENADE_PALM_D,
        yaw: hash01(s * 2.3) * Math.PI * 2,
        s: 0.90 + hash01(s * 4.1) * 0.28,
      });
    }
    for (let i = 0; i < medianPalmPositions.length; i++) {
      palmGroups[0].list.push(medianPalmPositions[i]);
    }

    // 6 medium-sized palms planted along the Mirante do Leblon crescent landscaped median (zero overlap with road axis!)
    for (let i = 0; i < 6; i++) {
      const u = i / 5;
      const sP = MIRANTE_S_CENTER - 42.0 + u * 84.0;
      sampleRioSplineInto(fB, sP);
      const env = evalMiranteEnvelope(sP);
      const hw = getRoadHalfWidth(sP);
      const lat = -(hw + Math.max(2.4, 3.2 * env));
      palmGroups[0].list.push({
        x: fB.posX + fB.rightX * lat,
        y: fB.posY + 0.16,
        z: fB.posZ + fB.rightZ * lat,
        yaw: hash01(sP * 3.7) * Math.PI * 2,
        s: 0.74 + hash01(sP * 5.3) * 0.14,
      });
    }

    // São Conrado Orla + Barra beachfront palms
    for (const sp of beachSpans) {
      for (let s = sp.s0 + 30; s <= sp.s1 - 30; s += 40) {
        sampleRioSplineInto(fB, s);
        const lat = -(fB.curbOuterW + 7.8 + hash01(s * 0.77) * 2.5);
        palmGroups[1].list.push({
          x: fB.posX + fB.rightX * lat,
          y: Math.max(OCEAN_Y + 0.6, fB.posY - 0.22),
          z: fB.posZ + fB.rightZ * lat,
          yaw: hash01(s * 1.9) * Math.PI * 2,
          s: 0.86 + hash01(s * 3.1) * 0.34,
        });
      }
    }
    // 5 organic palms planted inside the 13 m Praia do Pepino Roundabout central island!
    const pepPalmOffsets: readonly [number, number, number][] = [
      [0, 0, 1.05],
      [5.5, 4.2, 0.88],
      [-5.2, 4.8, 0.92],
      [4.6, -5.0, 0.85],
      [-4.8, -4.4, 0.90],
    ];
    for (let i = 0; i < pepPalmOffsets.length; i++) {
      const [ox, oz, sc] = pepPalmOffsets[i];
      palmGroups[1].list.push({
        x: pepinoCenter.x + ox,
        y: pepinoCenter.y + 0.32,
        z: pepinoCenter.z + oz,
        yaw: i * 1.25,
        s: sc,
      });
    }

    for (const pg of palmGroups) {
      if (pg.list.length === 0) continue;
      const tInst = new THREE.InstancedMesh(palmTrunkGeom, palmTrunkMat, pg.list.length);
      tInst.name = `rioPalmTrunks_${pg.name}`;
      const fInst = new THREE.InstancedMesh(palmFrondGeom, palmFrondMat, pg.list.length);
      fInst.name = `rioPalmFronds_${pg.name}`;
      for (let i = 0; i < pg.list.length; i++) {
        const p = pg.list[i];
        this.dummy.position.set(p.x, p.y, p.z);
        this.dummy.rotation.set(0, p.yaw, 0);
        this.dummy.scale.set(p.s, p.s, p.s);
        this.dummy.updateMatrix();
        tInst.setMatrixAt(i, this.dummy.matrix);
        fInst.setMatrixAt(i, this.dummy.matrix);
      }
      tInst.instanceMatrix.needsUpdate = true;
      fInst.instanceMatrix.needsUpdate = true;
      tInst.computeBoundingSphere();
      fInst.computeBoundingSphere();
      tInst.frustumCulled = true;
      fInst.frustumCulled = true;
      this.group.add(tInst, fInst);
    }

    // ------------------------------------------------------------------------
    // 16. FINAL STATIC SCENE HYGIENE (SHADOWS OFF, BOUNDING SPHERES, STATIC MATRICES)
    // ------------------------------------------------------------------------
    const dynamicNodes = new Set<THREE.Object3D>([
      this.group,
      this.skyCloudDome,
      this.skyCloudRingGroup,
    ]);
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

    // 1. Track camera/player XZ on skyCloudDome & skyCloudRingGroup (ZERO allocations)
    sampleRioSplineInto(this.updateFrameScratch, clampRioSprintS(distanceMeters));
    this.skyCloudDome.position.set(this.updateFrameScratch.posX, -140, this.updateFrameScratch.posZ);
    this.skyCloudRingGroup.position.set(this.updateFrameScratch.posX, 0, this.updateFrameScratch.posZ);

    // 2. Subtle animated nocturnal ocean wave shimmer (ZERO allocations)
    const waveOffX = (elapsedSec * 0.012) % 1;
    const waveOffY = (elapsedSec * 0.008) % 1;
    this.oceanTex.offset.set(waveOffX, waveOffY);
    this.oceanBumpTex.offset.set(waveOffX, waveOffY);
    this.oceanMat.color.setHex(0xffffff);
    this.oceanMat.emissive.setHex(0x050e1c);
    this.oceanMat.emissiveIntensity = 0.06 + 0.01 * Math.sin(elapsedSec * 1.4);

    // 3. Slow nocturnal cloud drift (ZERO allocations)
    this.skyCloudTex.offset.set((elapsedSec * 0.0022) % 1, (elapsedSec * 0.0006) % 1);
    this.skyCloudRingGroup.rotation.y = elapsedSec * 0.0018;
    this.skyCloudMat.color.setHex(0x2e4266);
    this.skyCloudBankMat.color.setHex(0x26395c);

    // 4. Street & Rioluz LED 4500K-5000K luminaires (ZERO allocations)
    this.lampGlowMat.emissiveIntensity = 1.25;
    this.tunnelLedMat.emissiveIntensity = 1.6;
  }

  public dispose(): void {
    // Strictly detach all children before disposing GPU buffers/textures (WebGL2 hygiene)
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.terrain.dispose();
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
