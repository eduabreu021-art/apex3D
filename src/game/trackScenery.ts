import { getHiBitScenerySheet, getSprite } from './assetLoader';
import { TrackProfile } from './trackProfiles';

export interface SceneryBounds {
  width: number;
  height: number;
  roadLeftX: number;
  roadRightX: number;
  getRoadBoundsAtY?: (screenY: number) => { roadLeftX: number; roadRightX: number };
}

export type TreeKind =
  | 'palm'
  | 'imperial_palm'
  | 'pine'
  | 'jp_pine'
  | 'nordic_pine'
  | 'dense_dark'
  | 'jacaranda'
  | 'cactus'
  | 'dry_bush';

export type BuildingKind =
  | 'skyscraper_la'
  | 'skyscraper_neon'
  | 'skyscraper_hk'
  | 'skyscraper_gold'
  | 'colonial'
  | 'red_cabin'
  | 'buried_cabin'
  | 'beach_tent'
  | 'street_stall'
  | 'closed_kiosk'
  | 'grandstand';

export type LampKind =
  | 'retro_yellow'
  | 'highway'
  | 'highway_blue'
  | 'highway_green'
  | 'yellow_post'
  | 'white_post'
  | 'wood_post'
  | 'red_lantern'
  | 'wired_post'
  | 'vintage_lamp'
  | 'orange_white_pole'
  | 'tunnel_ceiling';

export type BarrierKind =
  | 'pink_boardwalk'
  | 'wood_fence'
  | 'graffiti_wall'
  | 'graffiti_blocks_rj'
  | 'graffiti_left_only'
  | 'f1_guardrail'
  | 'gray_wall'
  | 'metal_rail_snow'
  | 'metal_rail_rocks'
  | 'concrete_orange'
  | 'moss_rocks'
  | 'red_earth'
  | 'sand_dunes'
  | 'snow_strip'
  | 'side_fog'
  | 'stone_wall_tram'
  | 'rock_cliff_no_rail'
  | 'tunnel_wall'
  | 'abyss_truss'
  | 'heavy_snow_bank';

export type HorizonKind =
  | 'red_cliffs'
  | 'blue_sea_right'
  | 'alpine_peaks'
  | 'christ_bay_right'
  | 'torii'
  | 'starry_sky'
  | 'burj_skyline'
  | 'fjord_mountains';

export type PropKind =
  | 'yacht'
  | 'llama'
  | 'car_skeleton'
  | 'fallen_log'
  | 'monaco_flag'
  | 'world_flag'
  | 'emergency_exit'
  | 'shoulder_car'
  | 'yellow_bus'
  | 'arab_green_sign'
  | 'danger_no_guardrail';

export interface BillboardSpec {
  lines: [string] | [string, string];
  bg: string;
  fg: string;
  border: string;
  blink?: boolean;
}

export interface SceneryDynamicItem {
  type: 'tree' | 'building' | 'lamp' | 'prop';
  kind: TreeKind | BuildingKind | LampKind | PropKind;
  spacing: number;
  scrollSpeed: number;
  side: 'left' | 'right' | 'both' | 'alternate' | 'center';
}

export interface TrackSceneryEntry {
  horizon?: { kind: HorizonKind; scrollSpeed: number };
  barriers: BarrierKind[];
  billboards: BillboardSpec[];
  billboardSpacing: number;
  items: SceneryDynamicItem[];
}

const MAX_DYNAMIC_ELEMENTS = 18;
const FINALE_CYCLE_IDS = ['S01', 'S11', 'S17', 'S05', 'S18'] as const;
// Luz padronizada vindo do topo-esquerdo -> sombra projetada para baixo-direita (+6, +8) com opacidade 0.24
const DROP_SHADOW_COLOR = 'rgba(0, 0, 0, 0.24)';
const DROP_SHADOW_PENUMBRA_COLOR = 'rgba(0, 0, 0, 0.11)';
const DROP_SHADOW_CORE_COLOR = 'rgba(0, 0, 0, 0.15)';
const SHADOW_DX = 6;
const SHADOW_DY = 8;

let elapsedAnimSec = 0;
let staticCacheCanvas: HTMLCanvasElement | null = null;
let staticCacheKey = '';

// ==================== SISTEMA DE JORNADA EM 3 SETORES POR KM (ZERO ALOCAÇÃO POR FRAME) ====================

export interface TrackSectorInfo {
  progress: number;
  activeSector: 1 | 2 | 3;
  w1: number; // Setor 1 (0.00 - 0.33): Abertura
  w2: number; // Setor 2 (0.33 - 0.66): Clímax da viagem (pontes, viaduto/guard-rail reforçado, variação de luz/densidade 2.5D)
  w3: number; // Setor 3 (0.66 - 1.00): Reta final (maior densidade de iluminação lateral, pórticos aéreos mais frequentes, atmosfera intensa)
}

export interface JourneyLandmarkState {
  tunnelWeight: number;
  bridgeWeight: number;
  bridgeGroundKind: 'water' | 'abyss';
  tunnelEntryScreenY: number;
  tunnelExitScreenY: number;
}

const DEFAULT_TRACK_JOURNEY_DISTANCE = 15000; // ~15 km de jornada visual completa

const sharedSectorInfo: TrackSectorInfo = {
  progress: 0,
  activeSector: 1,
  w1: 1,
  w2: 0,
  w3: 0,
};

const sharedLandmarkState: JourneyLandmarkState = {
  tunnelWeight: 0,
  bridgeWeight: 0,
  bridgeGroundKind: 'water',
  tunnelEntryScreenY: -9999,
  tunnelExitScreenY: -9999,
};

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function smoothWindowWeight(
  progress: number,
  startP: number,
  endP: number,
  feather = 0.024
): number {
  if (progress <= startP - feather || progress >= endP + feather) {
    return 0;
  }
  const fadeIn = smoothstep01((progress - (startP - feather)) / (feather * 2));
  const fadeOut = 1 - smoothstep01((progress - (endP - feather)) / (feather * 2));
  return Math.max(0, Math.min(1, fadeIn * fadeOut));
}

/**
 * Calcula deterministicamente o progresso normalizado da corrida (0..1) e os pesos dos 3 setores
 * com interpolação suave nos 5% de fronteira (0.33 ± 0.025 e 0.66 ± 0.025) para nunca dar corte seco.
 * Reutiliza um objeto estático para zero alocação de memória no loop de frame.
 */
export function computeTrackSectorProgress(
  distance: number,
  totalDistance?: number
): TrackSectorInfo {
  const safeDist = Number.isFinite(distance) && distance > 0 ? distance : 0;
  const resolvedTotal =
    Number.isFinite(totalDistance) && (totalDistance as number) > 500
      ? (totalDistance as number)
      : DEFAULT_TRACK_JOURNEY_DISTANCE;

  const progress = Math.max(0, Math.min(1, safeDist / resolvedTotal));

  // Janela de transição suave de 5% (0.05) nas fronteiras 0.33 e 0.66
  const halfWindow = 0.025;
  const t12 = smoothstep01((progress - (0.33 - halfWindow)) / (halfWindow * 2));
  const t23 = smoothstep01((progress - (0.66 - halfWindow)) / (halfWindow * 2));

  const w1 = 1 - t12;
  const w2 = t12 * (1 - t23);
  const w3 = t23;

  sharedSectorInfo.progress = progress;
  sharedSectorInfo.w1 = w1;
  sharedSectorInfo.w2 = w2;
  sharedSectorInfo.w3 = w3;
  sharedSectorInfo.activeSector = progress < 0.33 ? 1 : progress < 0.66 ? 2 : 3;
  return sharedSectorInfo;
}

/**
 * Calcula deterministicamente por KM os marcos de viagem (Trecho de Ponte/Viaduto e Trecho de Túnel)
 * dentro do Setor 2 e na transição Setor 2 -> 3, adaptados ao bioma da pista.
 * Reutiliza `sharedLandmarkState` para zero alocação por frame.
 */
export function computeJourneyLandmarkState(
  profileId: string,
  ambientEffect: string,
  distance: number,
  totalDistance?: number,
  canvasH = 640
): JourneyLandmarkState {
  const safeDist = Number.isFinite(distance) && distance > 0 ? distance : 0;
  const resolvedTotal =
    Number.isFinite(totalDistance) && (totalDistance as number) > 500
      ? (totalDistance as number)
      : DEFAULT_TRACK_JOURNEY_DISTANCE;

  const progress = Math.max(0, Math.min(1, safeDist / resolvedTotal));

  const isAbyssBiome =
    profileId === 'S02' ||
    profileId === 'S03' ||
    profileId === 'S06' ||
    profileId === 'S09' ||
    profileId === 'S12' ||
    profileId === 'S14' ||
    profileId === 'S16' ||
    profileId === 'S17' ||
    profileId === 'S18' ||
    profileId === 'S19' ||
    profileId === 'S21' ||
    profileId === 'S23' ||
    profileId === 'S24' ||
    ambientEffect === 'alpine_clear' ||
    ambientEffect === 'mountain_dusk' ||
    ambientEffect === 'altitude_wind' ||
    ambientEffect === 'heat_shimmer_intense';

  // Em biomas montanhosos/cânion o túnel vem primeiro no Setor 2 (0.36..0.50) e a ponte/viaduto de abismo em (0.54..0.68);
  // em biomas costeiros/urbanos a ponte sobre água vem primeiro no Setor 2 (0.36..0.50) e o túnel urbano na transição 2->3 (0.54..0.68).
  const tunnelFirst = isAbyssBiome || profileId === 'S22';
  const tunnelStartP = tunnelFirst ? 0.36 : 0.54;
  const tunnelEndP = tunnelFirst ? 0.50 : 0.68;
  const bridgeStartP = tunnelFirst ? 0.54 : 0.36;
  const bridgeEndP = tunnelFirst ? 0.68 : 0.50;

  const tunnelWeight = smoothWindowWeight(progress, tunnelStartP, tunnelEndP, 0.022);
  const bridgeWeight = smoothWindowWeight(progress, bridgeStartP, bridgeEndP, 0.022);

  const playerScreenY = Math.round(canvasH * 0.72);
  const tunnelStartDist = tunnelStartP * resolvedTotal;
  const tunnelEndDist = tunnelEndP * resolvedTotal;

  // Posição Y na tela da boca de entrada e de saída do túnel entrando por cima
  const entryScreenY = playerScreenY + (safeDist - tunnelStartDist);
  const exitScreenY = playerScreenY + (safeDist - tunnelEndDist);

  sharedLandmarkState.tunnelWeight = tunnelWeight;
  sharedLandmarkState.bridgeWeight = bridgeWeight;
  sharedLandmarkState.bridgeGroundKind = isAbyssBiome ? 'abyss' : 'water';
  sharedLandmarkState.tunnelEntryScreenY =
    entryScreenY >= -160 && entryScreenY <= canvasH + 160 ? entryScreenY : -9999;
  sharedLandmarkState.tunnelExitScreenY =
    exitScreenY >= -160 && exitScreenY <= canvasH + 160 ? exitScreenY : -9999;

  return sharedLandmarkState;
}

/**
 * Desenha sombra elíptica suave em 2 passos (penumbra externa + núcleo macio) deslocada para baixo-direita (+6, +8),
 * evitando círculos chapados duros.
 */
function drawSoftFeatheredShadowEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  offsetX = SHADOW_DX,
  offsetY = SHADOW_DY
): void {
  const sx = cx + offsetX;
  const sy = cy + offsetY;
  ctx.fillStyle = DROP_SHADOW_PENUMBRA_COLOR;
  ctx.beginPath();
  ctx.ellipse(sx, sy, rx * 1.18, ry * 1.18, 0.15, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = DROP_SHADOW_CORE_COLOR;
  ctx.beginPath();
  ctx.ellipse(sx - 0.8, sy - 0.8, rx * 0.88, ry * 0.88, 0.15, 0, Math.PI * 2);
  ctx.fill();
}

function drawSoftFeatheredShadowRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  chamfer = 4,
  offsetX = SHADOW_DX,
  offsetY = SHADOW_DY
): void {
  const sx = x + offsetX;
  const sy = y + offsetY;
  ctx.fillStyle = DROP_SHADOW_PENUMBRA_COLOR;
  traceChamferedRect(ctx, sx - 1.5, sy - 1.5, w + 3, h + 3, chamfer + 1.5);
  ctx.fill();

  ctx.fillStyle = DROP_SHADOW_CORE_COLOR;
  traceChamferedRect(ctx, sx, sy, w, h, chamfer);
  ctx.fill();
}

function safeScrollY(baseY: number, scrollY: number, scrollSpeed: number, span: number): number {
  return ((((baseY + scrollY * scrollSpeed) % span) + span) % span) - 60;
}

// Deterministic pseudo-random helper in [0, 1) for organic variation per index/side
function detHash(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function traceChamferedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  chamfer: number
): void {
  const c = Math.min(chamfer, w * 0.25, h * 0.25);
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

function drawSerratedCanopyLayer(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  points: number,
  rotationOffset: number,
  color: string
): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  const totalVertices = points * 2;
  for (let i = 0; i < totalVertices; i++) {
    const angle = rotationOffset + (i * Math.PI) / points;
    const wobble = ((i * 7) % 3) * 0.85;
    const r = (i % 2 === 0 ? outerR : innerR) + wobble;
    const vx = cx + Math.cos(angle) * r;
    const vy = cy + Math.sin(angle) * r;
    if (i === 0) {
      ctx.moveTo(vx, vy);
    } else {
      ctx.lineTo(vx, vy);
    }
  }
  ctx.closePath();
  ctx.fill();
}

// ==================== 1. PRIMITIVAS TOP-DOWN 16-BIT COM ESCALA, SOMBRA E PROFUNDIDADE ====================

export function drawBillboard(
  ctx: CanvasRenderingContext2D,
  sideX: number,
  y: number,
  sideWidth: number,
  isLeft: boolean,
  spec: BillboardSpec,
  timeSec: number
): void {
  if (sideWidth < 16) return;
  const maxBoardW = Math.floor(sideWidth * 0.9);
  const boardW = Math.max(16, Math.min(82, maxBoardW));
  const boardH = spec.lines.length > 1 ? 26 : 20;
  const bx = isLeft
    ? Math.max(2, sideX + sideWidth - boardW - 5)
    : Math.min(sideX + sideWidth - boardW - 2, sideX + 5);
  const by = Math.round(y);
  const chamfer = 3.5;

  const leftPostX = bx + 5;
  const rightPostX = bx + boardW - 8;
  const postBaseY = by + boardH + 6;

  // 1. Sombra longa projetada no chão conectando as sapatas à placa
  ctx.fillStyle = DROP_SHADOW_COLOR;
  ctx.beginPath();
  ctx.moveTo(leftPostX, postBaseY);
  ctx.lineTo(leftPostX + 7, postBaseY + 6);
  ctx.lineTo(rightPostX + 10, postBaseY + 6);
  ctx.lineTo(rightPostX + 3, postBaseY);
  ctx.closePath();
  ctx.fill();

  traceChamferedRect(ctx, bx + 5, by + 7, boardW, boardH, chamfer);
  ctx.fill();

  // 2. Duas hastes metálicas robustas com sapatas de concreto na base
  ctx.fillStyle = '#334155';
  ctx.fillRect(leftPostX - 1, postBaseY - 1, 5, 3);
  ctx.fillRect(rightPostX - 1, postBaseY - 1, 5, 3);
  ctx.fillStyle = '#64748b';
  ctx.fillRect(leftPostX, by + boardH - 1, 3, 7);
  ctx.fillRect(rightPostX, by + boardH - 1, 3, 7);
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(leftPostX, by + boardH - 1, 1, 7);
  ctx.fillRect(rightPostX, by + boardH - 1, 1, 7);

  // 3. Moldura externa metálica + placa principal chanfrada (borda dupla de estrada real)
  ctx.fillStyle = '#1e293b';
  traceChamferedRect(ctx, bx - 1, by - 1, boardW + 2, boardH + 2, chamfer + 0.5);
  ctx.fill();

  ctx.fillStyle = spec.bg;
  traceChamferedRect(ctx, bx, by, boardW, boardH, chamfer);
  ctx.fill();

  // Borda externa da placa (2px)
  const blinkOn = !spec.blink || Math.floor(timeSec * 4) % 2 === 0;
  ctx.strokeStyle = blinkOn ? spec.border : spec.fg;
  ctx.lineWidth = 1.6;
  traceChamferedRect(ctx, bx + 1, by + 1, boardW - 2, boardH - 2, Math.max(1.5, chamfer - 0.8));
  ctx.stroke();

  // Segunda borda interna (inset highway sign double-frame)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.lineWidth = 1;
  traceChamferedRect(ctx, bx + 3, by + 3, boardW - 6, boardH - 6, Math.max(1, chamfer - 1.5));
  ctx.stroke();

  if (sideWidth < 36) return;

  // 4. Tipografia limpa com padding interno confortável (>= 5px de cada lado)
  ctx.save();
  traceChamferedRect(ctx, bx + 4.5, by + 4, boardW - 9, boardH - 8, 1);
  ctx.clip();

  ctx.fillStyle = spec.fg;
  ctx.font = '700 6.5px "Chakra Petch", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cx = Math.round(bx + boardW * 0.5);
  const maxTextW = Math.max(10, boardW - 12);
  if (spec.lines.length === 1) {
    ctx.fillText(spec.lines[0], cx, by + Math.round(boardH * 0.5), maxTextW);
  } else {
    ctx.fillText(spec.lines[0], cx, by + Math.round(boardH * 0.34), maxTextW);
    ctx.fillText(spec.lines[1], cx, by + Math.round(boardH * 0.68), maxTextW);
  }
  ctx.restore();
}

let currentSceneryCenterX = 180;
let currentSceneryCenterY = 320;
const TREE_CANOPY_HEIGHT_FACTOR = 0.05;
const BUILDING_ROOF_HEIGHT_FACTOR = 0.05;
const GANTRY_OVERHEAD_HEIGHT_FACTOR = 0.09;

export function drawTree(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  kind: TreeKind,
  scale = 1.0,
  rotation = 0,
  seed = 0,
  screenCenterX = currentSceneryCenterX,
  screenCenterY = currentSceneryCenterY
): void {
  const px = Math.round(x);
  const py = Math.round(y);
  const s = Math.max(0.85, Math.min(1.4, scale));
  const parallaxX = (px - screenCenterX) * TREE_CANOPY_HEIGHT_FACTOR;
  const parallaxY = (py - screenCenterY) * TREE_CANOPY_HEIGHT_FACTOR;
  const canopyX = Math.round(px + parallaxX);
  const canopyY = Math.round(py + parallaxY);

  switch (kind) {
    case 'palm':
    case 'imperial_palm': {
      const sheet =
        getSprite('tropical_hibit') ??
        getHiBitScenerySheet('tropical_hibit') ??
        getSprite('tropical_props');
      if (sheet && sheet.complete && (sheet.width > 0 || sheet.naturalWidth > 0)) {
        const imgW = sheet.width || sheet.naturalWidth;
        const imgH = sheet.height || sheet.naturalHeight;
        const cellW = imgW / 2;
        const cellH = imgH / 2;
        const treeIndex = Math.abs(Math.round(seed || px * 7 + py * 13));
        const col = treeIndex % 2; // 0 -> (0,0), 1 -> (1,0)
        const sx = col * cellW;
        const sy = 0;

        // Escala real da copa da palmeira: ~1.5x a 1.7x a largura do carro do jogador (~36px -> 54px a 62px)
        const baseDiameter = (kind === 'imperial_palm' ? 60 : 56) * s;
        const drawSize = Math.max(54, Math.min(64, Math.round(baseDiameter)));
        const halfSize = drawSize * 0.5;
        const shadowRadius = drawSize * 0.38;

        const quarterTurns = (treeIndex % 4) * (Math.PI * 0.5);
        const gentleAngle = ((rotation % 0.35) - 0.175);
        const spriteAngle = quarterTurns + gentleAngle;

        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        // Sombra projetada suave para baixo-direita (offset +6, +8, opacidade 0.24 com borda esfumada) ANTES do sprite
        drawSoftFeatheredShadowEllipse(
          ctx,
          px,
          py,
          shadowRadius,
          shadowRadius * 0.9,
          SHADOW_DX,
          SHADOW_DY
        );

        ctx.translate(canopyX, canopyY);
        ctx.rotate(spriteAngle);
        ctx.drawImage(
          sheet,
          sx,
          sy,
          cellW,
          cellH,
          Math.round(-halfSize),
          Math.round(-halfSize),
          drawSize,
          drawSize
        );
        ctx.restore();
        break;
      }

      // Fallback procedural caso a imagem não esteja carregada (diâmetro ~56-60px, ~1.5x-1.7x a largura do carro)
      const leafCount = kind === 'imperial_palm' ? 7 : 6;
      const radius = (kind === 'imperial_palm' ? 30 : 28) * s;
      const shDx = SHADOW_DX + 1;
      const shDy = SHADOW_DY + 1;

      // 1. Sombra projetada reforçada no chão (rgba(0,0,0,0.32))
      ctx.fillStyle = DROP_SHADOW_COLOR;
      for (let i = 0; i < leafCount; i++) {
        const angle = rotation + (i * Math.PI * 2) / leafCount;
        const leafR = radius * (i % 2 === 0 ? 1.0 : 0.88);
        const tipX = px + shDx + Math.cos(angle) * leafR;
        const tipY = py + shDy + Math.sin(angle) * leafR;
        const ctrlX = px + shDx + Math.cos(angle + 0.32) * (leafR * 0.64);
        const ctrlY = py + shDy + Math.sin(angle + 0.32) * (leafR * 0.64);
        const ctrlX2 = px + shDx + Math.cos(angle - 0.32) * (leafR * 0.64);
        const ctrlY2 = py + shDy + Math.sin(angle - 0.32) * (leafR * 0.64);

        ctx.beginPath();
        ctx.moveTo(px + shDx, py + shDy);
        ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
        ctx.quadraticCurveTo(ctrlX2, ctrlY2, px + shDx, py + shDy);
        ctx.fill();
      }

      // Tronco texturizado sob a copa (ancorado na base no solo)
      ctx.fillStyle = '#5c280b';
      ctx.beginPath();
      ctx.arc(px + 1, py + 2, 3.8 * s, 0, Math.PI * 2);
      ctx.fill();

      // 2. Camada 1 da copa: Sombra base profunda (#0f5129) com paralaxe 2.5D
      ctx.fillStyle = '#0f5129';
      for (let i = 0; i < leafCount; i++) {
        const angle = rotation + (i * Math.PI * 2) / leafCount + 0.14;
        const leafR = radius * (i % 2 === 0 ? 0.96 : 1.02);
        const tipX = canopyX + Math.cos(angle) * leafR;
        const tipY = canopyY + Math.sin(angle) * leafR;
        const ctrlX = canopyX + Math.cos(angle + 0.34) * (leafR * 0.66);
        const ctrlY = canopyY + Math.sin(angle + 0.34) * (leafR * 0.66);
        const ctrlX2 = canopyX + Math.cos(angle - 0.34) * (leafR * 0.66);
        const ctrlY2 = canopyY + Math.sin(angle - 0.34) * (leafR * 0.66);

        ctx.beginPath();
        ctx.moveTo(canopyX, canopyY);
        ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
        ctx.quadraticCurveTo(ctrlX2, ctrlY2, canopyX, canopyY);
        ctx.fill();
      }

      // 3. Camada 2 da copa: Tom principal vibrante (#16a34a)
      ctx.fillStyle = '#16a34a';
      for (let i = 0; i < leafCount; i++) {
        const angle = rotation + (i * Math.PI * 2) / leafCount;
        const leafR = radius * (i % 2 === 0 ? 1.0 : 0.88);
        const tipX = canopyX + Math.cos(angle) * leafR;
        const tipY = canopyY + Math.sin(angle) * leafR;
        const ctrlX = canopyX + Math.cos(angle + 0.28) * (leafR * 0.62);
        const ctrlY = canopyY + Math.sin(angle + 0.28) * (leafR * 0.62);
        const ctrlX2 = canopyX + Math.cos(angle - 0.28) * (leafR * 0.62);
        const ctrlY2 = canopyY + Math.sin(angle - 0.28) * (leafR * 0.62);

        ctx.beginPath();
        ctx.moveTo(canopyX, canopyY);
        ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
        ctx.quadraticCurveTo(ctrlX2, ctrlY2, canopyX, canopyY);
        ctx.fill();
      }

      // 4. Camada 3 da copa: Destaque de sol nas nervuras superiores (#4ade80) + miolo claro
      ctx.fillStyle = '#4ade80';
      for (let i = 0; i < leafCount; i++) {
        const angle = rotation + (i * Math.PI * 2) / leafCount;
        const sunR = radius * 0.68;
        const tipX = canopyX - 0.8 + Math.cos(angle) * sunR;
        const tipY = canopyY - 0.8 + Math.sin(angle) * sunR;
        const ctrlX = canopyX - 0.8 + Math.cos(angle + 0.16) * (sunR * 0.52);
        const ctrlY = canopyY - 0.8 + Math.sin(angle + 0.16) * (sunR * 0.52);
        const ctrlX2 = canopyX - 0.8 + Math.cos(angle - 0.16) * (sunR * 0.52);
        const ctrlY2 = canopyY - 0.8 + Math.sin(angle - 0.16) * (sunR * 0.52);

        ctx.beginPath();
        ctx.moveTo(canopyX - 0.8, canopyY - 0.8);
        ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
        ctx.quadraticCurveTo(ctrlX2, ctrlY2, canopyX - 0.8, canopyY - 0.8);
        ctx.fill();
      }

      ctx.fillStyle = '#bbf7d0';
      ctx.beginPath();
      ctx.arc(canopyX - 0.8, canopyY - 0.8, 3.1 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'pine':
    case 'jp_pine':
    case 'nordic_pine':
    case 'dense_dark':
    case 'jacaranda': {
      // Raio ampliado 1.4x–1.8x (de 11–13px para 17–21px escalado)
      const baseOuter = (kind === 'dense_dark' ? 20 : 18) * s;
      const colShadow =
        kind === 'jacaranda'
          ? '#4c1d95'
          : kind === 'dense_dark'
          ? '#032010'
          : '#052e16';
      const colMain =
        kind === 'jacaranda'
          ? '#7e22ce'
          : kind === 'dense_dark'
          ? '#14532d'
          : '#047857';
      const colSun =
        kind === 'jacaranda'
          ? '#d8b4fe'
          : kind === 'nordic_pine'
          ? '#f1f5f9'
          : kind === 'dense_dark'
          ? '#22c55e'
          : '#34d399';

      // Sombra projetada denteada no chão (+4px, +5px)
      drawSerratedCanopyLayer(
        ctx,
        px + SHADOW_DX + 1,
        py + SHADOW_DY + 1,
        baseOuter,
        baseOuter * 0.72,
        9,
        rotation + 0.1,
        DROP_SHADOW_COLOR
      );

      // 3 camadas de cor na copa com paralaxe 2.5D (sombra base, tom principal, destaque de sol)
      drawSerratedCanopyLayer(ctx, canopyX, canopyY, baseOuter, baseOuter * 0.72, 9, rotation + 0.1, colShadow);
      drawSerratedCanopyLayer(
        ctx,
        canopyX - 0.8,
        canopyY - 0.8,
        baseOuter * 0.75,
        baseOuter * 0.52,
        8,
        rotation + 0.45,
        colMain
      );
      drawSerratedCanopyLayer(
        ctx,
        canopyX - 1.6,
        canopyY - 1.6,
        baseOuter * 0.46,
        baseOuter * 0.28,
        7,
        rotation + 0.82,
        colSun
      );
      break;
    }

    case 'cactus': {
      const r = 7 * s;
      ctx.fillStyle = DROP_SHADOW_COLOR;
      ctx.beginPath();
      ctx.arc(px + SHADOW_DX, py + SHADOW_DY, r + 1, 0, Math.PI * 2);
      ctx.fill();

      // 3 camadas: sombra base, verde cacto principal, brilho solar no topo
      ctx.fillStyle = '#052e16';
      ctx.beginPath();
      ctx.arc(canopyX, canopyY, r, 0, Math.PI * 2);
      ctx.arc(canopyX - 7 * s, canopyY - 1, 3.8 * s, 0, Math.PI * 2);
      ctx.arc(canopyX + 7 * s, canopyY + 1, 3.8 * s, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#16a34a';
      ctx.beginPath();
      ctx.arc(canopyX, canopyY, r * 0.76, 0, Math.PI * 2);
      ctx.arc(canopyX - 7 * s, canopyY - 1, 2.5 * s, 0, Math.PI * 2);
      ctx.arc(canopyX + 7 * s, canopyY + 1, 2.5 * s, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#86efac';
      ctx.beginPath();
      ctx.arc(canopyX - 1.2, canopyY - 1.2, 2.2 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'dry_bush': {
      const r = 10 * s;
      drawSerratedCanopyLayer(
        ctx,
        px + SHADOW_DX,
        py + SHADOW_DY,
        r,
        r * 0.64,
        7,
        rotation + 0.2,
        DROP_SHADOW_COLOR
      );
      drawSerratedCanopyLayer(ctx, canopyX, canopyY, r, r * 0.64, 7, rotation + 0.2, '#78350f');
      drawSerratedCanopyLayer(ctx, canopyX - 0.5, canopyY - 0.5, r * 0.72, r * 0.45, 6, rotation + 0.6, '#b45309');
      drawSerratedCanopyLayer(ctx, canopyX - 1, canopyY - 1, r * 0.42, r * 0.25, 5, rotation + 0.9, '#f59e0b');
      break;
    }
  }
}

function drawExtruded25DBox(
  ctx: CanvasRenderingContext2D,
  baseX: number,
  baseY: number,
  w: number,
  h: number,
  roofX: number,
  roofY: number,
  wallEastWestCol: string,
  wallNorthSouthCol: string,
  wallEdgeStrokeCol: string,
  hasLitWindows: boolean,
  windowLitColor: string,
  windowOffColor: string,
  seed: number
): void {
  const dx = roofX - baseX;
  const dy = roofY - baseY;

  // 1. Sombra projetada suave da base no chão (para baixo-direita +6, +8, opacidade 0.24)
  drawSoftFeatheredShadowRect(ctx, baseX, baseY, w, h, 3.5, SHADOW_DX, SHADOW_DY);

  // 2. Paredes laterais (polígonos ligando os cantos visíveis da base aos cantos do telhado)
  if (Math.abs(dx) > 0.35) {
    ctx.fillStyle = wallEastWestCol;
    ctx.beginPath();
    if (dx < 0) {
      // Prédio à esquerda do centro: parede direita visível (voltada para a pista)
      ctx.moveTo(baseX + w, baseY);
      ctx.lineTo(roofX + w, roofY);
      ctx.lineTo(roofX + w, roofY + h);
      ctx.lineTo(baseX + w, baseY + h);
    } else {
      // Prédio à direita do centro: parede esquerda visível (voltada para a pista)
      ctx.moveTo(baseX, baseY);
      ctx.lineTo(roofX, roofY);
      ctx.lineTo(roofX, roofY + h);
      ctx.lineTo(baseX, baseY + h);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = wallEdgeStrokeCol;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Janelinhas acesas nas paredes laterais em pistas noturnas/urbanas
    if (hasLitWindows && Math.abs(dx) >= 2.2 && h >= 18) {
      const levels = Math.min(3, Math.max(1, Math.floor(Math.abs(dx) / 2.2)));
      const cols = Math.max(2, Math.floor((h - 6) / 6));
      for (let lv = 0; lv < levels; lv++) {
        const t = (lv + 0.48) / levels;
        for (let c = 0; c < cols; c++) {
          const sRatio = (c + 0.5) / cols;
          const baseEdgeX = dx < 0 ? baseX + w : baseX;
          const roofEdgeX = dx < 0 ? roofX + w : roofX;
          const wx = baseEdgeX + (roofEdgeX - baseEdgeX) * t;
          const wy = baseY + sRatio * h + (roofY - baseY) * t;
          const isLit = detHash(seed + lv * 13 + c * 7) > 0.28;
          ctx.fillStyle = isLit ? windowLitColor : windowOffColor;
          ctx.fillRect(Math.round(wx - 1), Math.round(wy - 1), 2, 2);
        }
      }
    }
  }

  if (Math.abs(dy) > 0.35) {
    ctx.fillStyle = wallNorthSouthCol;
    ctx.beginPath();
    if (dy < 0) {
      // Acima de cy: parede inferior/frontal visível
      ctx.moveTo(baseX, baseY + h);
      ctx.lineTo(baseX + w, baseY + h);
      ctx.lineTo(roofX + w, roofY + h);
      ctx.lineTo(roofX, roofY + h);
    } else {
      // Abaixo de cy: parede superior visível
      ctx.moveTo(baseX, baseY);
      ctx.lineTo(baseX + w, baseY);
      ctx.lineTo(roofX + w, roofY);
      ctx.lineTo(roofX, roofY);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = wallEdgeStrokeCol;
    ctx.lineWidth = 1;
    ctx.stroke();

    if (hasLitWindows && Math.abs(dy) >= 2.2 && w >= 18) {
      const levels = Math.min(3, Math.max(1, Math.floor(Math.abs(dy) / 2.2)));
      const cols = Math.max(2, Math.floor((w - 6) / 6));
      for (let lv = 0; lv < levels; lv++) {
        const t = (lv + 0.48) / levels;
        for (let c = 0; c < cols; c++) {
          const sRatio = (c + 0.5) / cols;
          const baseEdgeY = dy < 0 ? baseY + h : baseY;
          const roofEdgeY = dy < 0 ? roofY + h : roofY;
          const wx = baseX + sRatio * w + (roofX - baseX) * t;
          const wy = baseEdgeY + (roofEdgeY - baseEdgeY) * t;
          const isLit = detHash(seed + 41 + lv * 17 + c * 9) > 0.3;
          ctx.fillStyle = isLit ? windowLitColor : windowOffColor;
          ctx.fillRect(Math.round(wx - 1), Math.round(wy - 1), 2, 2);
        }
      }
    }
  }
}

export function drawBuilding(
  ctx: CanvasRenderingContext2D,
  sideX: number,
  y: number,
  sideWidth: number,
  isLeft: boolean,
  kind: BuildingKind,
  timeSec: number,
  canvasWidth = 360,
  canvasHeight = 640,
  seed = 0,
  isNightTrack = false
): void {
  if (sideWidth < 16) return;
  const py = Math.round(y);
  const bw = Math.min(sideWidth - 8, 44);
  const bx = isLeft ? sideX + 3 : sideX + sideWidth - bw - 5;

  const cx = canvasWidth * 0.5;
  const cy = canvasHeight * 0.5;
  const seedNorm = detHash(seed * 19 + (isLeft ? 7 : 23));

  switch (kind) {
    case 'skyscraper_la':
    case 'skyscraper_neon':
    case 'skyscraper_hk':
    case 'skyscraper_gold': {
      const bh = 38;
      const baseX = bx;
      const baseY = py - bh;

      // Paralaxe de Altura 2.5D calibrada (heightFactor = 0.05) para topos de prédios altos
      const heightFactor = BUILDING_ROOF_HEIGHT_FACTOR;
      const roofX = Math.round(baseX + (baseX + bw * 0.5 - cx) * heightFactor);
      const roofY = Math.round(baseY + (baseY + bh * 0.5 - cy) * heightFactor);

      const wallEW =
        kind === 'skyscraper_gold'
          ? '#451a03'
          : kind === 'skyscraper_hk'
          ? '#131136'
          : '#080d1a';
      const wallNS =
        kind === 'skyscraper_gold'
          ? '#5c2406'
          : kind === 'skyscraper_hk'
          ? '#1a1747'
          : '#0b1324';
      const roofOuterCol =
        kind === 'skyscraper_gold'
          ? '#78350f'
          : kind === 'skyscraper_hk'
          ? '#1e1b4b'
          : '#0f172a';
      const roofInnerCol =
        kind === 'skyscraper_gold'
          ? '#b45309'
          : kind === 'skyscraper_hk'
          ? '#312e81'
          : '#1e293b';
      const trimCol =
        kind === 'skyscraper_gold'
          ? '#f59e0b'
          : kind === 'skyscraper_neon'
          ? '#00f5ff'
          : kind === 'skyscraper_hk'
          ? '#ff00ff'
          : '#475569';
      const winLit =
        kind === 'skyscraper_neon'
          ? '#22d3ee'
          : kind === 'skyscraper_hk'
          ? '#f472b6'
          : '#fef08a';
      const showNightWindows =
        isNightTrack ||
        kind === 'skyscraper_neon' ||
        kind === 'skyscraper_hk' ||
        kind === 'skyscraper_gold';

      drawExtruded25DBox(
        ctx,
        baseX,
        baseY,
        bw,
        bh,
        roofX,
        roofY,
        wallEW,
        wallNS,
        '#1e293b',
        showNightWindows,
        winLit,
        '#1e293b',
        seed
      );

      // 3. Telhado em (roofX, roofY, bw, bh) com borda chanfrada e detalhes (caixa d'água, AC ou letreiro néon)
      ctx.fillStyle = roofOuterCol;
      traceChamferedRect(ctx, roofX, roofY, bw, bh, 4);
      ctx.fill();
      ctx.strokeStyle = trimCol;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      if (bw >= 22) {
        ctx.fillStyle = roofInnerCol;
        traceChamferedRect(ctx, roofX + 4, roofY + 4, bw - 8, bh - 8, 3);
        ctx.fill();

        const detailType = Math.floor(seedNorm * 3);
        if (detailType === 0) {
          // Unidades de ar-condicionado + caixa d'água cilíndrica
          ctx.fillStyle = '#334155';
          ctx.fillRect(roofX + 6, roofY + 7, 7, 6);
          ctx.fillRect(roofX + 6, roofY + 15, 7, 6);
          ctx.fillStyle = '#94a3b8';
          ctx.fillRect(roofX + 7, roofY + 8, 5, 4);
          ctx.fillRect(roofX + 7, roofY + 16, 5, 4);

          ctx.fillStyle = '#475569';
          ctx.beginPath();
          ctx.arc(roofX + bw - 9, roofY + bh - 10, 4.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#cbd5e1';
          ctx.beginPath();
          ctx.arc(roofX + bw - 9.6, roofY + bh - 10.6, 2.5, 0, Math.PI * 2);
          ctx.fill();
        } else if (detailType === 1 || kind === 'skyscraper_neon' || kind === 'skyscraper_hk') {
          // Letreiro néon no topo do prédio + AC
          const neonCol =
            kind === 'skyscraper_hk'
              ? '#f43f5e'
              : kind === 'skyscraper_gold'
              ? '#fbbf24'
              : '#00f5ff';
          const blink = Math.floor(timeSec * 5 + seed) % 2 === 0;
          ctx.fillStyle = '#090d16';
          ctx.fillRect(roofX + 5, roofY + 6, bw - 10, 8);
          ctx.strokeStyle = blink ? neonCol : trimCol;
          ctx.lineWidth = 1.2;
          ctx.strokeRect(roofX + 5, roofY + 6, bw - 10, 8);
          ctx.fillStyle = blink ? '#ffffff' : neonCol;
          ctx.fillRect(roofX + 8, roofY + 9, Math.max(4, bw - 16), 2);

          ctx.fillStyle = '#475569';
          ctx.fillRect(roofX + 7, roofY + bh - 13, 8, 6);
          ctx.fillStyle = '#94a3b8';
          ctx.fillRect(roofX + 8, roofY + bh - 12, 6, 4);
        } else {
          // Heliponto iluminado + caixa d'água
          ctx.fillStyle = kind === 'skyscraper_gold' ? '#fef08a' : '#facc15';
          ctx.beginPath();
          ctx.arc(
            roofX + bw * 0.5,
            roofY + bh * 0.5,
            Math.min(6, (bw - 12) * 0.35),
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
      }
      break;
    }

    case 'colonial':
    case 'red_cabin':
    case 'buried_cabin': {
      const cw = Math.min(bw, 30);
      const ch = 22;
      const baseX = bx;
      const baseY = py - ch;

      // Paralaxe de Altura 2.5D calibrada (heightFactor = 0.05) para telhados de construções
      const heightFactor = BUILDING_ROOF_HEIGHT_FACTOR;
      const roofX = Math.round(baseX + (baseX + cw * 0.5 - cx) * heightFactor);
      const roofY = Math.round(baseY + (baseY + ch * 0.5 - cy) * heightFactor);

      const wallEW =
        kind === 'red_cabin'
          ? '#450a0a'
          : kind === 'buried_cabin'
          ? '#64748b'
          : '#78350f';
      const wallNS =
        kind === 'red_cabin'
          ? '#7f1d1d'
          : kind === 'buried_cabin'
          ? '#94a3b8'
          : '#92400e';
      const roofMain =
        kind === 'red_cabin'
          ? '#991b1b'
          : kind === 'buried_cabin'
          ? '#e2e8f0'
          : '#9a3412';
      const roofLight =
        kind === 'red_cabin'
          ? '#dc2626'
          : kind === 'buried_cabin'
          ? '#f8fafc'
          : '#c2410c';

      drawExtruded25DBox(
        ctx,
        baseX,
        baseY,
        cw,
        ch,
        roofX,
        roofY,
        wallEW,
        wallNS,
        '#1e293b',
        isNightTrack,
        '#fde047',
        '#334155',
        seed
      );

      ctx.fillStyle = roofMain;
      traceChamferedRect(ctx, roofX, roofY, cw, ch, 3);
      ctx.fill();
      ctx.fillStyle = roofLight;
      ctx.beginPath();
      ctx.moveTo(roofX + 3, roofY + 2);
      ctx.lineTo(roofX + cw - 3, roofY + 2);
      ctx.lineTo(roofX + cw * 0.5, roofY + ch * 0.5);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(roofX + 3, roofY + ch * 0.5);
      ctx.lineTo(roofX + cw - 3, roofY + ch * 0.5);
      ctx.stroke();

      // Pequena chaminé / caixa d'água no telhado
      ctx.fillStyle = '#475569';
      ctx.fillRect(roofX + cw - 8, roofY + 4, 4, 4);
      break;
    }

    case 'beach_tent':
    case 'street_stall':
    case 'closed_kiosk': {
      const sheet =
        getSprite('tropical_hibit') ??
        getHiBitScenerySheet('tropical_hibit') ??
        getSprite('tropical_props');
      if (
        (kind === 'beach_tent' || kind === 'closed_kiosk') &&
        sheet &&
        sheet.complete &&
        (sheet.width > 0 || sheet.naturalWidth > 0)
      ) {
        const imgW = sheet.width || sheet.naturalWidth;
        const imgH = sheet.height || sheet.naturalHeight;
        const cellW = imgW / 2;
        const cellH = imgH / 2;
        const sx = cellW;
        const sy = cellH;
        // Escala real do quiosque de palha: ~1.5x a 1.7x a largura do carro do jogador (~36px -> 54px a 60px)
        const kioskSize = Math.max(54, Math.min(60, Math.floor(sideWidth + 6)));
        const kx = isLeft
          ? Math.max(2, sideX + sideWidth - kioskSize - 6)
          : Math.min(canvasWidth - kioskSize - 2, sideX + 6);
        const ky = Math.round(py - kioskSize * 0.5);

        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        // Sombra projetada suave para baixo-direita (+6, +8, opacidade 0.24) ANTES do sprite
        drawSoftFeatheredShadowRect(
          ctx,
          kx,
          ky,
          Math.round(kioskSize * 0.88),
          Math.round(kioskSize * 0.88),
          4,
          SHADOW_DX,
          SHADOW_DY
        );

        ctx.drawImage(sheet, sx, sy, cellW, cellH, kx, ky, kioskSize, kioskSize);
        ctx.restore();
        break;
      }

      const r = Math.max(18, Math.min(22, Math.floor(bw * 0.52)));
      const baseCx = bx + r + 2;
      const baseCy = py - r;

      drawSoftFeatheredShadowEllipse(ctx, baseCx, baseCy, r, r * 0.92, SHADOW_DX, SHADOW_DY);

      const colA =
        kind === 'closed_kiosk'
          ? '#334155'
          : kind === 'street_stall'
          ? '#b91c1c'
          : '#fb7185';
      const colB =
        kind === 'closed_kiosk'
          ? '#64748b'
          : kind === 'street_stall'
          ? '#facc15'
          : '#f8fafc';
      const segments = 8;
      for (let i = 0; i < segments; i++) {
        const a0 = (i * Math.PI * 2) / segments;
        const a1 = ((i + 1) * Math.PI * 2) / segments;
        ctx.fillStyle = i % 2 === 0 ? colA : colB;
        ctx.beginPath();
        ctx.moveTo(baseCx, baseCy);
        ctx.arc(baseCx, baseCy, r, a0, a1);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(baseCx, baseCy, 2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'grandstand': {
      const bh = 34;
      const baseX = bx;
      const baseY = py - bh;
      const heightFactor = BUILDING_ROOF_HEIGHT_FACTOR;
      const roofX = Math.round(baseX + (baseX + bw * 0.5 - cx) * heightFactor);
      const roofY = Math.round(baseY + (baseY + bh * 0.5 - cy) * heightFactor);

      drawExtruded25DBox(
        ctx,
        baseX,
        baseY,
        bw,
        bh,
        roofX,
        roofY,
        '#0f172a',
        '#1e293b',
        '#334155',
        false,
        '#fef08a',
        '#1e293b',
        seed
      );

      ctx.fillStyle = '#1e293b';
      traceChamferedRect(ctx, roofX, roofY, bw, bh, 4);
      ctx.fill();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const crowdColors = ['#ef4444', '#facc15', '#22d3ee', '#f8fafc'];
      const phase = Math.floor(timeSec * 8);
      for (let ry = 0; ry < 4; ry++) {
        for (let colIdx = 0; colIdx < Math.floor((bw - 8) / 5); colIdx++) {
          ctx.fillStyle = crowdColors[(ry + colIdx + phase) % crowdColors.length];
          ctx.beginPath();
          ctx.arc(roofX + 6 + colIdx * 5, roofY + 7 + ry * 7, 1.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
  }
}

export function drawLamp(
  ctx: CanvasRenderingContext2D,
  roadLeftX: number,
  roadRightX: number,
  y: number,
  side: 'left' | 'right',
  kind: LampKind
): void {
  const py = Math.round(y);
  if (kind === 'tunnel_ceiling') {
    const cx = Math.round((roadLeftX + roadRightX) * 0.5);
    ctx.fillStyle = 'rgba(254, 240, 138, 0.14)';
    ctx.beginPath();
    ctx.arc(cx, py, 16, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(254, 240, 138, 0.26)';
    ctx.beginPath();
    ctx.arc(cx, py, 9, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(cx, py, 3, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  const isLeft = side === 'left';
  const baseX = isLeft ? Math.max(4, roadLeftX - 16) : roadRightX + 16;
  const headX = isLeft ? Math.max(6, roadLeftX - 4) : roadRightX + 4;

  ctx.strokeStyle = DROP_SHADOW_COLOR;
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(baseX + SHADOW_DX, py + SHADOW_DY);
  ctx.lineTo(headX + SHADOW_DX, py + SHADOW_DY);
  ctx.stroke();

  const poleColor =
    kind === 'wood_post' || kind === 'wired_post'
      ? '#78350f'
      : kind === 'yellow_post'
      ? '#eab308'
      : kind === 'orange_white_pole'
      ? '#f97316'
      : '#94a3b8';
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.arc(baseX, py, 2.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = poleColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(baseX, py);
  ctx.lineTo(headX, py);
  ctx.stroke();

  const bulbColor =
    kind === 'highway_blue'
      ? '#7dd3fc'
      : kind === 'highway_green'
      ? '#6ee7b7'
      : kind === 'red_lantern'
      ? '#ef4444'
      : '#fef08a';
  ctx.fillStyle = bulbColor;
  ctx.beginPath();
  ctx.arc(headX, py, 3.2, 0, Math.PI * 2);
  ctx.fill();

  // Halo Hi-Bit em 2 camadas suaves sem alocar CanvasRadialGradient por frame
  const haloOuter =
    kind === 'highway_blue'
      ? 'rgba(56, 189, 248, 0.13)'
      : kind === 'highway_green'
      ? 'rgba(52, 211, 153, 0.13)'
      : kind === 'red_lantern'
      ? 'rgba(239, 68, 68, 0.13)'
      : 'rgba(253, 224, 71, 0.13)';
  const haloInner =
    kind === 'highway_blue'
      ? 'rgba(56, 189, 248, 0.24)'
      : kind === 'highway_green'
      ? 'rgba(52, 211, 153, 0.24)'
      : kind === 'red_lantern'
      ? 'rgba(239, 68, 68, 0.24)'
      : 'rgba(253, 224, 71, 0.24)';

  ctx.fillStyle = haloOuter;
  ctx.beginPath();
  ctx.arc(headX, py, 15, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = haloInner;
  ctx.beginPath();
  ctx.arc(headX, py, 8.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawIrregularPolygonCluster(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  seed: number,
  baseColor: string,
  highlightColor: string
): void {
  ctx.fillStyle = DROP_SHADOW_COLOR;
  ctx.beginPath();
  for (let i = 0; i < 7; i++) {
    const a = (i * Math.PI * 2) / 7;
    const jitter = 0.78 + (((seed + i * 13) % 5) * 0.08);
    const vx = cx + SHADOW_DX + Math.cos(a) * rx * jitter;
    const vy = cy + SHADOW_DY + Math.sin(a) * ry * jitter;
    if (i === 0) ctx.moveTo(vx, vy);
    else ctx.lineTo(vx, vy);
  }
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = baseColor;
  ctx.beginPath();
  for (let i = 0; i < 7; i++) {
    const a = (i * Math.PI * 2) / 7;
    const jitter = 0.78 + (((seed + i * 13) % 5) * 0.08);
    const vx = cx + Math.cos(a) * rx * jitter;
    const vy = cy + Math.sin(a) * ry * jitter;
    if (i === 0) ctx.moveTo(vx, vy);
    else ctx.lineTo(vx, vy);
  }
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = highlightColor;
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5 + 0.3;
    const vx = cx - 1 + Math.cos(a) * rx * 0.48;
    const vy = cy - 1 + Math.sin(a) * ry * 0.48;
    if (i === 0) ctx.moveTo(vx, vy);
    else ctx.lineTo(vx, vy);
  }
  ctx.closePath();
  ctx.fill();
}

export function drawBarrier(
  ctx: CanvasRenderingContext2D,
  height: number,
  roadLeftX: number,
  roadRightX: number,
  width: number,
  scrollY: number,
  kind: BarrierKind,
  getBoundsAtY?: (y: number) => { roadLeftX: number; roadRightX: number }
): void {
  const step = 28;
  const offset = (((Math.floor(scrollY) % step) + step) % step);

  for (let y = -step + offset; y < height + step; y += step) {
    let lx = roadLeftX;
    let rx = roadRightX;
    if (getBoundsAtY) {
      const b = getBoundsAtY(y);
      lx = b.roadLeftX;
      rx = b.roadRightX;
    }
    let lxNext = lx;
    let rxNext = rx;
    if (getBoundsAtY) {
      const bNext = getBoundsAtY(y + step);
      lxNext = bNext.roadLeftX;
      rxNext = bNext.roadRightX;
    }
    const segIdx = Math.abs(Math.floor((y + scrollY) / step));
    const wave = Math.sin(segIdx * 1.35) * 4;

    switch (kind) {
      case 'pink_boardwalk': {
        // Lado Esquerdo (Calçadão Art Déco): faixa contínua em quads conectados de concreto claro (#D9D4C7)
        // acompanhando a curva real da pista ao lado do meio-fio fino (~8.5px), zero escadinha
        const leftCurbOuterTopX = lx - 8.5;
        const leftCurbOuterBotX = lxNext - 8.5;
        if (leftCurbOuterTopX > 14 && leftCurbOuterBotX > 14) {
          const sidewalkW = Math.min(20, Math.max(14, leftCurbOuterTopX * 0.24));
          const swTopX = leftCurbOuterTopX - sidewalkW;
          const swBotX = leftCurbOuterBotX - sidewalkW;
          const yBot = y + step + 1.8;

          // Sombra suave da borda externa da calçada sobre a areia (quad conectado com 1.8px de sobreposição)
          ctx.fillStyle = 'rgba(87, 73, 52, 0.18)';
          ctx.beginPath();
          ctx.moveTo(swTopX - 2, y);
          ctx.lineTo(swTopX, y);
          ctx.lineTo(swBotX, yBot);
          ctx.lineTo(swBotX - 2, yBot);
          ctx.closePath();
          ctx.fill();

          // Laje de concreto claro Art Déco (#D9D4C7) em quad conectado contínuo
          ctx.fillStyle = segIdx % 2 === 0 ? '#D9D4C7' : '#D4CFC1';
          ctx.beginPath();
          ctx.moveTo(swTopX, y);
          ctx.lineTo(leftCurbOuterTopX, y);
          ctx.lineTo(leftCurbOuterBotX, yBot);
          ctx.lineTo(swBotX, yBot);
          ctx.closePath();
          ctx.fill();

          // Filete pastel Art Déco contínuo acompanhando a inclinação da curva
          ctx.strokeStyle = segIdx % 2 === 0 ? '#FF4D8D' : '#00E5FF';
          ctx.globalAlpha = 0.55;
          ctx.lineWidth = 1.3;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(swTopX + 2.4, y);
          ctx.lineTo(swBotX + 2.4, yBot);
          ctx.stroke();
          ctx.globalAlpha = 1;

          // Juntas finas de piso acompanhando a inclinação do calçadão
          ctx.strokeStyle = 'rgba(105, 98, 90, 0.24)';
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(swTopX, y);
          ctx.lineTo(leftCurbOuterTopX, y);
          ctx.moveTo(swTopX + sidewalkW * 0.54, y);
          ctx.lineTo(swBotX + sidewalkW * 0.54, yBot);
          ctx.stroke();
        }

        // Lado Direito (Praia & Mar): faixa de areia com guarda-sóis/quiosques e, no limite direito da tela,
        // borda do mar azul-turquesa (#0EA5E9 / #22D3EE) com linha fina animada de espuma branca (rgba(255,255,255,0.65))
        const rightMarginW = width - (rx + 8.5);
        if (rightMarginW > 22) {
          const baseSeaW = Math.min(28, Math.max(15, rightMarginW * 0.28));
          const yTop = y;
          const yMid = y + step * 0.5;
          const yBot = y + step + 1.8;

          const worldYTop = yTop + scrollY;
          const worldYMid = yMid + scrollY;
          const worldYBot = yBot + scrollY;

          const tideTop =
            Math.sin(worldYTop * 0.032 + elapsedAnimSec * 2.4) * 2.8 +
            Math.cos(worldYTop * 0.075 - elapsedAnimSec * 1.7) * 1.4;
          const tideMid =
            Math.sin(worldYMid * 0.032 + elapsedAnimSec * 2.4) * 2.8 +
            Math.cos(worldYMid * 0.075 - elapsedAnimSec * 1.7) * 1.4;
          const tideBot =
            Math.sin(worldYBot * 0.032 + elapsedAnimSec * 2.4) * 2.8 +
            Math.cos(worldYBot * 0.075 - elapsedAnimSec * 1.7) * 1.4;

          const shoreXTop = width - baseSeaW + tideTop;
          const shoreXMid = width - baseSeaW + tideMid;
          const shoreXBot = width - baseSeaW + tideBot;

          // Areia úmida escurecida logo abaixo do recuo da onda
          ctx.fillStyle = 'rgba(196, 158, 98, 0.42)';
          ctx.beginPath();
          ctx.moveTo(shoreXTop - 4.5, yTop);
          ctx.quadraticCurveTo(shoreXMid - 4.5, yMid, shoreXBot - 4.5, yBot);
          ctx.lineTo(width + 32, yBot);
          ctx.lineTo(width + 32, yTop);
          ctx.closePath();
          ctx.fill();

          // Água rasa turquesa clara (#22D3EE)
          ctx.fillStyle = '#22D3EE';
          ctx.beginPath();
          ctx.moveTo(shoreXTop, yTop);
          ctx.quadraticCurveTo(shoreXMid, yMid, shoreXBot, yBot);
          ctx.lineTo(width + 32, yBot);
          ctx.lineTo(width + 32, yTop);
          ctx.closePath();
          ctx.fill();

          // Mar turquesa profundo (#0EA5E9) mais à direita
          ctx.fillStyle = '#0EA5E9';
          ctx.beginPath();
          ctx.moveTo(shoreXTop + 6.5, yTop);
          ctx.quadraticCurveTo(shoreXMid + 6.5, yMid, shoreXBot + 6.5, yBot);
          ctx.lineTo(width + 32, yBot);
          ctx.lineTo(width + 32, yTop);
          ctx.closePath();
          ctx.fill();

          // Linha fina animada de espuma branca (rgba(255,255,255,0.65)) lambendo a areia suavemente
          ctx.save();
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
          ctx.lineWidth = 1.8;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(shoreXTop + 0.5, yTop);
          ctx.quadraticCurveTo(shoreXMid + 0.5, yMid, shoreXBot + 0.5, yBot);
          ctx.stroke();

          // Segundo filete secundário de ondulação turquesa interna
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
          ctx.lineWidth = 1.0;
          ctx.beginPath();
          ctx.moveTo(shoreXTop + 5.2, yTop);
          ctx.quadraticCurveTo(shoreXMid + 5.2, yMid, shoreXBot + 5.2, yBot);
          ctx.stroke();
          ctx.restore();
        }
        break;
      }
      case 'moss_rocks': {
        if (lx > 16) {
          drawIrregularPolygonCluster(ctx, lx - 14 + wave * 0.4, y + 12, 9, 8, segIdx, '#44403c', '#15803d');
        }
        if (width - rx > 16) {
          drawIrregularPolygonCluster(ctx, rx + 14 - wave * 0.4, y + 14, 9, 8, segIdx + 3, '#44403c', '#15803d');
        }
        break;
      }
      case 'red_earth':
      case 'rock_cliff_no_rail': {
        const colBase = kind === 'rock_cliff_no_rail' ? '#451a03' : '#9a3412';
        const colHi = kind === 'rock_cliff_no_rail' ? '#78350f' : '#c2410c';
        if (lx > 16) {
          drawIrregularPolygonCluster(ctx, lx - 14 + wave * 0.5, y + 14, 11, 10, segIdx, colBase, colHi);
        }
        if (width - rx > 16) {
          drawIrregularPolygonCluster(ctx, rx + 14 - wave * 0.5, y + 14, 11, 10, segIdx + 5, colBase, colHi);
        }
        break;
      }
      case 'metal_rail_rocks':
      case 'metal_rail_snow': {
        const rockBase = kind === 'metal_rail_snow' ? '#cbd5e1' : '#475569';
        const rockHi = kind === 'metal_rail_snow' ? '#f8fafc' : '#94a3b8';
        if (lx > 16) {
          drawIrregularPolygonCluster(ctx, lx - 15 + wave * 0.3, y + 14, 9, 9, segIdx, rockBase, rockHi);
        }
        if (width - rx > 16) {
          drawIrregularPolygonCluster(ctx, rx + 15 - wave * 0.3, y + 14, 9, 9, segIdx + 2, rockBase, rockHi);
        }
        break;
      }
      case 'sand_dunes': {
        // Dunas de areia suaves e orgânicas nas margens (sem faixas horizontais duras)
        if (lx > 16) {
          ctx.fillStyle = 'rgba(217, 119, 6, 0.38)';
          ctx.beginPath();
          ctx.moveTo(0, y - 4);
          ctx.quadraticCurveTo(lx - 4 + wave, y + step * 0.5, 0, y + step + 8);
          ctx.fill();
          ctx.fillStyle = 'rgba(252, 211, 77, 0.45)';
          ctx.beginPath();
          ctx.ellipse(Math.max(6, lx - 14 + wave * 0.5), y + 14, 7.5, 5, 0.2, 0, Math.PI * 2);
          ctx.fill();
        }
        if (width - rx > 16) {
          ctx.fillStyle = 'rgba(217, 119, 6, 0.38)';
          ctx.beginPath();
          ctx.moveTo(width, y - 4);
          ctx.quadraticCurveTo(rx + 4 - wave, y + step * 0.5, width, y + step + 8);
          ctx.fill();
          ctx.fillStyle = 'rgba(252, 211, 77, 0.45)';
          ctx.beginPath();
          ctx.ellipse(Math.min(width - 6, rx + 14 - wave * 0.5), y + 14, 7.5, 5, -0.2, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'snow_strip':
      case 'heavy_snow_bank': {
        const reach = kind === 'heavy_snow_bank' ? 20 : 13;
        if (lx > 10) {
          ctx.fillStyle = '#cbd5e1';
          ctx.beginPath();
          ctx.arc(lx - reach * 0.5 + SHADOW_DX, y + 14 + SHADOW_DY, reach * 0.55, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#f8fafc';
          ctx.beginPath();
          ctx.arc(lx - reach * 0.5 + wave * 0.3, y + 14, reach * 0.55, 0, Math.PI * 2);
          ctx.fill();
        }
        if (width - rx > 10) {
          ctx.fillStyle = '#cbd5e1';
          ctx.beginPath();
          ctx.arc(rx + reach * 0.5 + SHADOW_DX, y + 14 + SHADOW_DY, reach * 0.55, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#f8fafc';
          ctx.beginPath();
          ctx.arc(rx + reach * 0.5 - wave * 0.3, y + 14, reach * 0.55, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'side_fog': {
        if (segIdx % 2 === 0) {
          ctx.fillStyle = 'rgba(226, 232, 240, 0.25)';
          if (lx > 14) {
            ctx.beginPath();
            ctx.ellipse(Math.max(10, lx * 0.5), y + 12, Math.min(18, lx * 0.4), 7, 0, 0, Math.PI * 2);
            ctx.fill();
          }
          if (width - rx > 14) {
            ctx.beginPath();
            ctx.ellipse(rx + (width - rx) * 0.5, y + 16, Math.min(18, (width - rx) * 0.4), 7, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        break;
      }
      case 'wood_fence': {
        const yBotFence = y + step + 1.8;
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (lx > 9) {
          ctx.fillStyle = DROP_SHADOW_COLOR;
          ctx.beginPath();
          ctx.arc(lx - 7 + SHADOW_DX, y + 6 + SHADOW_DY, 2.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(lx - 7, y);
          ctx.lineTo(lxNext - 7, yBotFence);
          ctx.stroke();
          ctx.fillStyle = '#b45309';
          ctx.beginPath();
          ctx.arc(lx - 7, y + 6, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
        if (width - rx > 9) {
          ctx.fillStyle = DROP_SHADOW_COLOR;
          ctx.beginPath();
          ctx.arc(rx + 7 + SHADOW_DX, y + 6 + SHADOW_DY, 2.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(rx + 7, y);
          ctx.lineTo(rxNext + 7, yBotFence);
          ctx.stroke();
          ctx.fillStyle = '#b45309';
          ctx.beginPath();
          ctx.arc(rx + 7, y + 6, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'graffiti_wall':
      case 'graffiti_blocks_rj':
      case 'graffiti_left_only': {
        const pal =
          kind === 'graffiti_blocks_rj'
            ? ['#22c55e', '#facc15', '#38bdf8']
            : ['#ec4899', '#22d3ee', '#a855f7'];
        const col = pal[segIdx % pal.length];
        if (lx > 10) {
          ctx.fillStyle = '#334155';
          traceChamferedRect(ctx, lx - 10, y + 1, 5, step - 2, 2);
          ctx.fill();
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(lx - 7.5, y + 12, 2, 0, Math.PI * 2);
          ctx.fill();
        }
        if (kind !== 'graffiti_left_only' && width - rx > 10) {
          ctx.fillStyle = '#334155';
          traceChamferedRect(ctx, rx + 5, y + 1, 5, step - 2, 2);
          ctx.fill();
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(rx + 7.5, y + 12, 2, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'f1_guardrail': {
        const isRed = segIdx % 2 === 0;
        const yBotGuard = y + step + 1.8;
        ctx.fillStyle = isRed ? '#dc2626' : '#f8fafc';
        if (lx > 6) {
          ctx.beginPath();
          ctx.moveTo(lx - 6, y);
          ctx.lineTo(lx - 2, y);
          ctx.lineTo(lxNext - 2, yBotGuard);
          ctx.lineTo(lxNext - 6, yBotGuard);
          ctx.closePath();
          ctx.fill();
        }
        if (width - rx > 6) {
          ctx.beginPath();
          ctx.moveTo(rx + 2, y);
          ctx.lineTo(rx + 6, y);
          ctx.lineTo(rxNext + 6, yBotGuard);
          ctx.lineTo(rxNext + 2, yBotGuard);
          ctx.closePath();
          ctx.fill();
        }
        break;
      }
      case 'gray_wall':
      case 'concrete_orange': {
        const yBotWall = y + step + 1.8;
        ctx.fillStyle = '#475569';
        if (lx > 8) {
          ctx.beginPath();
          ctx.moveTo(lx - 8, y);
          ctx.lineTo(lx - 3, y);
          ctx.lineTo(lxNext - 3, yBotWall);
          ctx.lineTo(lxNext - 8, yBotWall);
          ctx.closePath();
          ctx.fill();
        }
        if (width - rx > 8) {
          ctx.beginPath();
          ctx.moveTo(rx + 3, y);
          ctx.lineTo(rx + 8, y);
          ctx.lineTo(rxNext + 8, yBotWall);
          ctx.lineTo(rxNext + 3, yBotWall);
          ctx.closePath();
          ctx.fill();
        }
        if (kind === 'concrete_orange') {
          ctx.fillStyle = '#f97316';
          if (lx > 8) ctx.fillRect((lx + lxNext) * 0.5 - 6, y + 7, 2, 10);
          if (width - rx > 8) ctx.fillRect((rx + rxNext) * 0.5 + 4, y + 7, 2, 10);
        }
        break;
      }
      case 'stone_wall_tram': {
        if (lx > 12) {
          drawIrregularPolygonCluster(ctx, lx - 9, y + 12, 5, 8, segIdx, '#57534e', '#a8a29e');
        }
        if (width - rx > 12) {
          drawIrregularPolygonCluster(ctx, rx + 9, y + 12, 5, 8, segIdx + 1, '#57534e', '#a8a29e');
        }
        const cx0 = (lx + rx) * 0.5;
        const cx1 = (lxNext + rxNext) * 0.5;
        const cxMid1 = cx0 + (cx1 - cx0) * (6 / step);
        const cxMid2 = cx0 + (cx1 - cx0) * (18 / step);
        const yBotTram = y + step + 1.8;

        ctx.fillStyle = '#78350f';
        ctx.fillRect(Math.round(cxMid1 - 10), y + 6, 20, 2);
        ctx.fillRect(Math.round(cxMid2 - 10), y + 18, 20, 2);

        ctx.strokeStyle = '#eab308';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(cx0 - 7, y);
        ctx.lineTo(cx1 - 7, yBotTram);
        ctx.moveTo(cx0 + 7, y);
        ctx.lineTo(cx1 + 7, yBotTram);
        ctx.stroke();
        break;
      }
      case 'tunnel_wall': {
        const yBotTun = y + step + 1.8;
        ctx.fillStyle = '#18181b';
        if (lx > 4 || lxNext > 4) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(lx, y);
          ctx.lineTo(lxNext, yBotTun);
          ctx.lineTo(0, yBotTun);
          ctx.closePath();
          ctx.fill();
        }
        if (width - rx > 4 || width - rxNext > 4) {
          ctx.beginPath();
          ctx.moveTo(rx, y);
          ctx.lineTo(width, y);
          ctx.lineTo(width, yBotTun);
          ctx.lineTo(rxNext, yBotTun);
          ctx.closePath();
          ctx.fill();
        }
        ctx.fillStyle = '#3f3f46';
        if (lx > 10) {
          traceChamferedRect(ctx, (lx + lxNext) * 0.5 - 10, y + 3, 7, step - 6, 2);
          ctx.fill();
        }
        if (width - rx > 10) {
          traceChamferedRect(ctx, (rx + rxNext) * 0.5 + 3, y + 3, 7, step - 6, 2);
          ctx.fill();
        }
        break;
      }
      case 'abyss_truss': {
        const yBotAbyss = y + step + 1.8;
        ctx.fillStyle = '#000000';
        if (lx > 2 || lxNext > 2) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(lx - 2, y);
          ctx.lineTo(lxNext - 2, yBotAbyss);
          ctx.lineTo(0, yBotAbyss);
          ctx.closePath();
          ctx.fill();
        }
        if (width - rx > 2 || width - rxNext > 2) {
          ctx.beginPath();
          ctx.moveTo(rx + 2, y);
          ctx.lineTo(width, y);
          ctx.lineTo(width, yBotAbyss);
          ctx.lineTo(rxNext + 2, yBotAbyss);
          ctx.closePath();
          ctx.fill();
        }
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (lx > 12) {
          const lxMid = (lx + lxNext) * 0.5;
          ctx.beginPath();
          ctx.moveTo(lx - 12, y);
          ctx.lineTo(lxMid - 4, y + step * 0.5);
          ctx.lineTo(lxNext - 12, y + step);
          ctx.stroke();
        }
        if (width - rx > 12) {
          const rxMid = (rx + rxNext) * 0.5;
          ctx.beginPath();
          ctx.moveTo(rx + 12, y);
          ctx.lineTo(rxMid + 4, y + step * 0.5);
          ctx.lineTo(rxNext + 12, y + step);
          ctx.stroke();
        }
        break;
      }
    }
  }
}

// Camada secundária sutil por bioma para preencher os espaços laterais sem poluir a pista
function drawSecondaryBiomeDetails(
  ctx: CanvasRenderingContext2D,
  profileId: string,
  height: number,
  width: number,
  scrollY: number,
  roadLeftX: number,
  roadRightX: number,
  getBoundsAtY?: (y: number) => { roadLeftX: number; roadRightX: number }
): void {
  const step = 110;
  const span = height + 120;

  for (let s = 0; s < Math.ceil(span / step); s++) {
    const baseYLeft = s * step + 24;
    const baseYRight = s * step + Math.round(step * 0.55) + 24; // Defasado +55%

    for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
      const isLeft = sideIdx === 0;
      const y = safeScrollY(isLeft ? baseYLeft : baseYRight, scrollY, 1.0, span);
      if (y < -40 || y > height + 40) continue;

      const b = getBoundsAtY ? getBoundsAtY(y) : { roadLeftX, roadRightX };
      const availW = isLeft ? b.roadLeftX - 8 : width - b.roadRightX - 8;
      if (availW < 18) continue;

      const seed = s * 17 + sideIdx * 31;

      if (
        profileId === 'S01' ||
        profileId === 'S05' ||
        profileId === 'S07' ||
        profileId === 'S10' ||
        profileId === 'S20'
      ) {
        const sheet =
          getSprite('tropical_hibit') ??
          getHiBitScenerySheet(profileId) ??
          getSprite('tropical_props');
        const hasTropicalSheet = Boolean(
          sheet && sheet.complete && (sheet.width > 0 || sheet.naturalWidth > 0)
        );

        if ((s + sideIdx) % 2 === 0) {
          if (hasTropicalSheet && sheet) {
            // Guarda-sóis e espreguiçadeiras Hi-Bit: ~1.1x a largura do carro do jogador (~36px -> 38px a 42px)
            const imgW = sheet.width || sheet.naturalWidth;
            const imgH = sheet.height || sheet.naturalHeight;
            const cellW = imgW / 2;
            const cellH = imgH / 2;
            const umbSize = Math.max(38, Math.min(44, Math.floor(availW - 2)));
            const ux = isLeft
              ? Math.max(2, Math.round(b.roadLeftX - umbSize - 10))
              : Math.min(width - umbSize - 2, Math.round(b.roadRightX + 10));
            const uy = Math.round(y - umbSize * 0.5);

            ctx.save();
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            drawSoftFeatheredShadowEllipse(
              ctx,
              ux + umbSize * 0.46,
              uy + umbSize * 0.46,
              umbSize * 0.34,
              umbSize * 0.31,
              SHADOW_DX,
              SHADOW_DY
            );

            ctx.drawImage(sheet, 0, cellH, cellW, cellH, ux, uy, umbSize, umbSize);
            ctx.restore();
          } else {
            // Fallback procedural Hi-Bit: Guarda-sol colorido visto de cima (~1.1x a largura do carro, diâmetro ~38px)
            const umbR = 19;
            const ux = isLeft
              ? Math.max(20, b.roadLeftX - Math.min(availW - 4, 34))
              : Math.min(width - 20, b.roadRightX + Math.min(availW - 4, 34));
            drawSoftFeatheredShadowEllipse(ctx, ux, y, umbR, umbR * 0.9, SHADOW_DX, SHADOW_DY);

            const palettes = [
              ['#2dd4bf', '#f8fafc'],
              ['#fb7185', '#fef3c7'],
              ['#38bdf8', '#f8fafc'],
              ['#facc15', '#f97316'],
            ];
            const pal = palettes[seed % palettes.length];
            for (let g = 0; g < 6; g++) {
              const a0 = (g * Math.PI * 2) / 6 + (seed % 3) * 0.2;
              const a1 = ((g + 1) * Math.PI * 2) / 6 + (seed % 3) * 0.2;
              ctx.fillStyle = g % 2 === 0 ? pal[0] : pal[1];
              ctx.beginPath();
              ctx.moveTo(ux, y);
              ctx.arc(ux, y, umbR, a0, a1);
              ctx.closePath();
              ctx.fill();
            }
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(ux, y, 2, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (availW >= 26) {
          if (hasTropicalSheet && sheet) {
            // Quiosque de palha Hi-Bit: quadrante (1, 1) com escala ~1.5x a 1.7x a largura do carro (~54px a 60px)
            const imgW = sheet.width || sheet.naturalWidth;
            const imgH = sheet.height || sheet.naturalHeight;
            const cellW = imgW / 2;
            const cellH = imgH / 2;
            const kioskSize = Math.max(54, Math.min(60, Math.floor(availW + 6)));
            const kx = isLeft
              ? Math.max(2, Math.round(b.roadLeftX - kioskSize - 10))
              : Math.min(width - kioskSize - 2, Math.round(b.roadRightX + 10));
            const ky = Math.round(y - kioskSize * 0.5);

            ctx.save();
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            drawSoftFeatheredShadowRect(
              ctx,
              kx,
              ky,
              Math.round(kioskSize * 0.86),
              Math.round(kioskSize * 0.86),
              4,
              SHADOW_DX,
              SHADOW_DY
            );

            ctx.drawImage(sheet, cellW, cellH, cellW, cellH, kx, ky, kioskSize, kioskSize);
            ctx.restore();
          } else {
            // Fallback procedural: Canto de telhado Art Deco pastel entrando suavemente na extremidade da tela
            const roofW = Math.min(28, availW - 10);
            const roofH = 44;
            const rx = isLeft ? 0 : width - roofW;
            const ry = Math.round(y - roofH * 0.5);
            ctx.fillStyle = DROP_SHADOW_COLOR;
            traceChamferedRect(ctx, rx + (isLeft ? 3 : -2), ry + 4, roofW, roofH, 3);
            ctx.fill();

            ctx.fillStyle = s % 2 === 0 ? '#f1e9db' : '#d5ece8';
            traceChamferedRect(ctx, rx, ry, roofW, roofH, 3);
            ctx.fill();
            ctx.strokeStyle = s % 2 === 0 ? '#fb7185' : '#2dd4bf';
            ctx.lineWidth = 1.5;
            ctx.stroke();
          }
        }
      } else if (profileId === 'S02' || profileId === 'S14' || profileId === 'S17' || profileId === 'S21') {
        // Pedras pequenas de deserto e tufos rasteiros
        const px = isLeft
          ? Math.max(8, b.roadLeftX - 18 - (seed % 14))
          : Math.min(width - 8, b.roadRightX + 18 + (seed % 14));
        drawIrregularPolygonCluster(ctx, px, y, 4.5, 3.8, seed, '#78350f', '#d97706');
      } else if (
        profileId === 'S03' ||
        profileId === 'S06' ||
        profileId === 'S09' ||
        profileId === 'S12' ||
        profileId === 'S16' ||
        profileId === 'S18' ||
        profileId === 'S19' ||
        profileId === 'S24'
      ) {
        // Arbustos baixos e pedras alpinas/florestais
        const px = isLeft
          ? Math.max(8, b.roadLeftX - 20 - (seed % 14))
          : Math.min(width - 8, b.roadRightX + 20 + (seed % 14));
        const isSnowy = profileId === 'S09' || profileId === 'S18' || profileId === 'S24';
        drawSerratedCanopyLayer(
          ctx,
          px + 2,
          y + 3,
          5.5,
          3.6,
          6,
          seed * 0.3,
          DROP_SHADOW_COLOR
        );
        drawSerratedCanopyLayer(
          ctx,
          px,
          y,
          5.5,
          3.6,
          6,
          seed * 0.3,
          isSnowy ? '#94a3b8' : '#14532d'
        );
        drawSerratedCanopyLayer(
          ctx,
          px - 0.5,
          y - 0.5,
          3.2,
          2.0,
          5,
          seed * 0.5,
          isSnowy ? '#f8fafc' : '#22c55e'
        );
      } else {
        // Biomas urbanos/noturnos: balizadores refletivos de acostamento e cantos de telhado
        const markerX = isLeft ? b.roadLeftX - 8 : b.roadRightX + 6;
        ctx.fillStyle = '#334155';
        ctx.fillRect(markerX, Math.round(y), 2, 5);
        ctx.fillStyle = isLeft ? '#facc15' : '#38bdf8';
        ctx.fillRect(markerX, Math.round(y + 1), 2, 2);
      }
    }
  }
}

export function drawHorizon(
  ctx: CanvasRenderingContext2D,
  y: number,
  roadLeftX: number,
  roadRightX: number,
  width: number,
  kind: HorizonKind
): void {
  const py = Math.round(y);
  const leftW = Math.max(0, roadLeftX - 4);
  const rightW = Math.max(0, width - roadRightX - 4);

  switch (kind) {
    case 'red_cliffs': {
      if (leftW > 16) {
        drawIrregularPolygonCluster(ctx, leftW * 0.45, py - 10, leftW * 0.38, 12, py, '#7c2d12', '#c2410c');
      }
      if (rightW > 16) {
        drawIrregularPolygonCluster(
          ctx,
          roadRightX + 4 + rightW * 0.55,
          py - 10,
          rightW * 0.38,
          12,
          py + 7,
          '#7c2d12',
          '#c2410c'
        );
      }
      break;
    }
    case 'blue_sea_right': {
      if (rightW > 10) {
        ctx.fillStyle = '#0369a1';
        ctx.beginPath();
        ctx.moveTo(roadRightX + 8, py - 40);
        ctx.quadraticCurveTo(roadRightX + 14, py - 20, roadRightX + 7, py);
        ctx.lineTo(width, py);
        ctx.lineTo(width, py - 40);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(roadRightX + 14, py - 18);
        ctx.quadraticCurveTo(roadRightX + 20, py - 21, roadRightX + 26, py - 18);
        ctx.stroke();
      }
      break;
    }
    case 'alpine_peaks': {
      if (leftW > 16) {
        drawIrregularPolygonCluster(ctx, leftW * 0.45, py - 12, leftW * 0.38, 13, py, '#334155', '#f8fafc');
      }
      if (rightW > 16) {
        drawIrregularPolygonCluster(
          ctx,
          roadRightX + 4 + rightW * 0.55,
          py - 12,
          rightW * 0.38,
          13,
          py + 5,
          '#334155',
          '#f8fafc'
        );
      }
      break;
    }
    case 'christ_bay_right': {
      if (rightW > 18) {
        const cx = roadRightX + Math.round(rightW * 0.58);
        drawIrregularPolygonCluster(ctx, cx, py - 14, 11, 10, py, '#1e293b', '#334155');
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(cx - 1.5, py - 32, 3, 12);
        ctx.fillRect(cx - 7, py - 28, 14, 2.5);
      }
      break;
    }
    case 'torii': {
      if (leftW > 22) {
        const tx = Math.round(leftW * 0.48);
        ctx.fillStyle = DROP_SHADOW_COLOR;
        ctx.fillRect(tx - 12 + SHADOW_DX, py - 22 + SHADOW_DY, 24, 20);
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(tx - 9, py - 20, 3, 20);
        ctx.fillRect(tx + 6, py - 20, 3, 20);
        ctx.beginPath();
        ctx.moveTo(tx - 14, py - 23);
        ctx.quadraticCurveTo(tx, py - 20, tx + 14, py - 23);
        ctx.lineTo(tx + 12, py - 19);
        ctx.lineTo(tx - 12, py - 19);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'starry_sky': {
      ctx.fillStyle = '#f8fafc';
      if (leftW > 12) {
        ctx.beginPath();
        ctx.arc(8, py, 1.2, 0, Math.PI * 2);
        ctx.arc(Math.min(leftW - 4, 22), py + 14, 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
      if (rightW > 12) {
        ctx.beginPath();
        ctx.arc(roadRightX + 12, py + 6, 1.2, 0, Math.PI * 2);
        ctx.arc(width - 10, py + 18, 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'burj_skyline': {
      if (rightW > 18) {
        const bx = roadRightX + Math.round(rightW * 0.55);
        drawSerratedCanopyLayer(ctx, bx + SHADOW_DX, py - 14 + SHADOW_DY, 11, 6, 6, 0, DROP_SHADOW_COLOR);
        drawSerratedCanopyLayer(ctx, bx, py - 14, 11, 6, 6, 0, '#b45309');
        drawSerratedCanopyLayer(ctx, bx, py - 14, 7, 3.5, 6, 0.5, '#f59e0b');
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(bx, py - 14, 2, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'fjord_mountains': {
      if (leftW > 16) {
        drawIrregularPolygonCluster(ctx, leftW * 0.45, py - 14, leftW * 0.36, 12, py, '#0c4a6e', '#f8fafc');
      }
      break;
    }
  }
}

export function drawProp(
  ctx: CanvasRenderingContext2D,
  sideX: number,
  y: number,
  sideWidth: number,
  isLeft: boolean,
  kind: PropKind,
  index: number
): void {
  if (sideWidth < 14) return;
  const py = Math.round(y);
  const px = isLeft
    ? Math.max(6, sideX + Math.round(sideWidth * 0.5))
    : Math.min(sideX + sideWidth - 8, sideX + Math.round(sideWidth * 0.5));

  switch (kind) {
    case 'yacht': {
      ctx.fillStyle = DROP_SHADOW_COLOR;
      ctx.beginPath();
      ctx.moveTo(px + SHADOW_DX, py - 14 + SHADOW_DY);
      ctx.quadraticCurveTo(px + 7 + SHADOW_DX, py - 4 + SHADOW_DY, px + 5 + SHADOW_DX, py + 8 + SHADOW_DY);
      ctx.lineTo(px - 5 + SHADOW_DX, py + 8 + SHADOW_DY);
      ctx.quadraticCurveTo(px - 7 + SHADOW_DX, py - 4 + SHADOW_DY, px + SHADOW_DX, py - 14 + SHADOW_DY);
      ctx.fill();

      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(px, py - 14);
      ctx.quadraticCurveTo(px + 7, py - 4, px + 5, py + 8);
      ctx.lineTo(px - 5, py + 8);
      ctx.quadraticCurveTo(px - 7, py - 4, px, py - 14);
      ctx.fill();

      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.ellipse(px, py - 2, 3, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'llama': {
      ctx.fillStyle = DROP_SHADOW_COLOR;
      ctx.beginPath();
      ctx.ellipse(px + SHADOW_DX, py - 6 + SHADOW_DY, 6, 4, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.ellipse(px, py - 6, 6, 3.8, 0, 0, Math.PI * 2);
      ctx.arc(px - 5, py - 10, 2.6, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'car_skeleton':
    case 'shoulder_car': {
      const cx = isLeft ? sideX + sideWidth - 13 : sideX + 11;
      const bodyCol = kind === 'car_skeleton' ? '#78350f' : '#1e293b';
      const roofCol = kind === 'car_skeleton' ? '#b45309' : '#475569';

      ctx.fillStyle = DROP_SHADOW_COLOR;
      traceChamferedRect(ctx, cx - 6 + SHADOW_DX, py - 11 + SHADOW_DY, 12, 22, 3);
      ctx.fill();

      ctx.fillStyle = bodyCol;
      traceChamferedRect(ctx, cx - 6, py - 11, 12, 22, 3);
      ctx.fill();
      ctx.fillStyle = roofCol;
      traceChamferedRect(ctx, cx - 4, py - 6, 8, 11, 2);
      ctx.fill();
      break;
    }
    case 'yellow_bus': {
      const cx = isLeft ? sideX + sideWidth - 14 : sideX + 12;
      ctx.fillStyle = DROP_SHADOW_COLOR;
      traceChamferedRect(ctx, cx - 7 + SHADOW_DX, py - 16 + SHADOW_DY, 14, 32, 3);
      ctx.fill();

      ctx.fillStyle = '#eab308';
      traceChamferedRect(ctx, cx - 7, py - 16, 14, 32, 3);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      traceChamferedRect(ctx, cx - 5, py - 12, 10, 24, 2);
      ctx.fill();
      break;
    }
    case 'fallen_log': {
      ctx.fillStyle = DROP_SHADOW_COLOR;
      traceChamferedRect(ctx, px - 11 + SHADOW_DX, py - 4 + SHADOW_DY, 22, 6, 2);
      ctx.fill();

      ctx.fillStyle = '#451a03';
      traceChamferedRect(ctx, px - 11, py - 4, 22, 6, 2);
      ctx.fill();
      ctx.fillStyle = '#78350f';
      ctx.fillRect(px - 8, py - 3, 16, 2);
      break;
    }
    case 'monaco_flag':
    case 'world_flag': {
      const flagTopCols = ['#22c55e', '#dc2626', '#2563eb', '#facc15', '#f97316'];
      const flagBotCols = ['#facc15', '#f8fafc', '#f8fafc', '#1e293b', '#22c55e'];
      const idx = Math.abs(index) % flagTopCols.length;
      const topC = kind === 'monaco_flag' ? '#dc2626' : flagTopCols[idx];
      const botC = kind === 'monaco_flag' ? '#f8fafc' : flagBotCols[idx];

      ctx.fillStyle = DROP_SHADOW_COLOR;
      ctx.beginPath();
      ctx.arc(px + SHADOW_DX, py + SHADOW_DY, 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = topC;
      ctx.beginPath();
      ctx.moveTo(px, py - 12);
      ctx.quadraticCurveTo(px + 6, py - 14, px + 11, py - 10);
      ctx.lineTo(px, py - 7);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = botC;
      ctx.beginPath();
      ctx.moveTo(px, py - 7);
      ctx.lineTo(px + 11, py - 10);
      ctx.quadraticCurveTo(px + 6, py - 4, px, py - 3);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.arc(px, py - 12, 2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'emergency_exit': {
      const ex = isLeft ? sideX + sideWidth - 10 : sideX + 2;
      ctx.fillStyle = '#065f46';
      traceChamferedRect(ctx, ex, py - 16, 8, 16, 2);
      ctx.fill();
      ctx.fillStyle = '#10b981';
      traceChamferedRect(ctx, ex + 1.5, py - 14, 5, 12, 1);
      ctx.fill();
      break;
    }
    case 'arab_green_sign': {
      drawBillboard(
        ctx,
        sideX,
        py,
        sideWidth,
        isLeft,
        {
          lines: ['DUBAI', 'EXIT'],
          bg: '#065f46',
          fg: '#f8fafc',
          border: '#34d399',
        },
        0
      );
      break;
    }
    case 'danger_no_guardrail': {
      drawBillboard(
        ctx,
        sideX,
        py,
        sideWidth,
        isLeft,
        {
          lines: ['DANGER', 'NO GUARDRAIL'],
          bg: '#7f1d1d',
          fg: '#fef08a',
          border: '#ef4444',
        },
        0
      );
      break;
    }
  }
}

// ==================== 2. TABELA DE CONFIGURAÇÃO DAS 25 PISTAS ====================

export const TRACK_SCENERY_CONFIG: Record<string, TrackSceneryEntry> = {
  S01: {
    barriers: ['pink_boardwalk'],
    billboardSpacing: 260,
    billboards: [
      { lines: ['TURBO COLA'], bg: '#dc2626', fg: '#ffffff', border: '#f8fafc' },
      { lines: ['SUNSET OIL'], bg: '#f97316', fg: '#090d16', border: '#1e293b' },
      { lines: ['PALM SPEED', 'PARTS'], bg: '#16a34a', fg: '#ffffff', border: '#f8fafc' },
    ],
    items: [
      { type: 'tree', kind: 'palm', spacing: 120, scrollSpeed: 1.0, side: 'both' },
      { type: 'lamp', kind: 'retro_yellow', spacing: 180, scrollSpeed: 1.0, side: 'alternate' },
    ],
  },
  S02: {
    horizon: { kind: 'red_cliffs', scrollSpeed: 0.6 },
    barriers: ['red_earth'],
    billboardSpacing: 280,
    billboards: [
      { lines: ['CANYON FUEL'], bg: '#9a3412', fg: '#fef08a', border: '#f97316' },
      { lines: ['NEXT GAS', '40 MI'], bg: '#1e293b', fg: '#f8fafc', border: '#facc15' },
      { lines: ['RED ROCK', 'TIRES'], bg: '#b91c1c', fg: '#ffffff', border: '#fca5a5' },
    ],
    items: [
      { type: 'tree', kind: 'cactus', spacing: 150, scrollSpeed: 1.0, side: 'both' },
      { type: 'lamp', kind: 'wood_post', spacing: 200, scrollSpeed: 1.0, side: 'alternate' },
    ],
  },
  S03: {
    barriers: ['wood_fence'],
    billboardSpacing: 300,
    billboards: [
      { lines: ['PACIFIC FUEL'], bg: '#78350f', fg: '#fef3c7', border: '#b45309' },
      { lines: ['FOREST GRIP', 'TIRES'], bg: '#14532d', fg: '#fef3c7', border: '#a16207' },
    ],
    items: [{ type: 'tree', kind: 'pine', spacing: 80, scrollSpeed: 0.85, side: 'both' }],
  },
  S04: {
    barriers: ['graffiti_wall'],
    billboardSpacing: 250,
    billboards: [
      { lines: ['NEON BOOST'], bg: '#090d16', fg: '#00f5ff', border: '#ff00ff', blink: true },
      { lines: ['LA SPEED', 'SHOP'], bg: '#1e1b4b', fg: '#facc15', border: '#00f5ff', blink: true },
      { lines: ['TURBO COLA', 'ZERO'], bg: '#090d16', fg: '#ff00ff', border: '#00f5ff', blink: true },
    ],
    items: [
      { type: 'building', kind: 'skyscraper_la', spacing: 140, scrollSpeed: 0.5, side: 'both' },
      { type: 'lamp', kind: 'highway', spacing: 160, scrollSpeed: 1.0, side: 'alternate' },
    ],
  },
  S05: {
    barriers: ['graffiti_blocks_rj'],
    billboardSpacing: 260,
    billboards: [
      { lines: ['CARIOCA', 'SPEED'], bg: '#15803d', fg: '#facc15', border: '#38bdf8' },
      { lines: ['BAÍA FUEL'], bg: '#0369a1', fg: '#ffffff', border: '#facc15' },
      { lines: ['MORRO', 'RACING'], bg: '#ca8a04', fg: '#090d16', border: '#22c55e' },
    ],
    items: [
      { type: 'tree', kind: 'imperial_palm', spacing: 100, scrollSpeed: 1.0, side: 'left' },
      { type: 'building', kind: 'beach_tent', spacing: 150, scrollSpeed: 1.0, side: 'right' },
      { type: 'lamp', kind: 'yellow_post', spacing: 140, scrollSpeed: 1.0, side: 'alternate' },
    ],
  },
  S06: {
    barriers: ['side_fog'],
    billboardSpacing: 300,
    billboards: [
      { lines: ['SCHWARZWALD', 'OIL'], bg: '#1e293b', fg: '#f8fafc', border: '#94a3b8' },
      { lines: ['NORDIC PARTS'], bg: '#064e3b', fg: '#e2e8f0', border: '#34d399' },
    ],
    items: [
      { type: 'tree', kind: 'dense_dark', spacing: 60, scrollSpeed: 0.8, side: 'both' },
      { type: 'lamp', kind: 'white_post', spacing: 200, scrollSpeed: 1.0, side: 'alternate' },
    ],
  },
  S07: {
    horizon: { kind: 'blue_sea_right', scrollSpeed: 0.4 },
    barriers: ['f1_guardrail'],
    billboardSpacing: 250,
    billboards: [
      { lines: ['MONACO', 'GRAND PRIX'], bg: '#dc2626', fg: '#ffffff', border: '#f8fafc' },
      { lines: ['RIVIERA FUEL'], bg: '#0284c7', fg: '#fef08a', border: '#ffffff' },
      { lines: ["CÔTE D'AZUR", 'RACING'], bg: '#1e3a8a', fg: '#ffffff', border: '#facc15' },
    ],
    items: [
      { type: 'prop', kind: 'monaco_flag', spacing: 180, scrollSpeed: 1.0, side: 'left' },
      { type: 'prop', kind: 'yacht', spacing: 180, scrollSpeed: 0.4, side: 'right' },
    ],
  },
  S08: {
    barriers: ['gray_wall'],
    billboardSpacing: 260,
    billboards: [
      { lines: ['AUTOBAHN', 'NITRO'], bg: '#0f172a', fg: '#38bdf8', border: '#e2e8f0' },
      { lines: ['GERMAN SPEED', 'PARTS'], bg: '#1e293b', fg: '#facc15', border: '#ef4444' },
    ],
    items: [
      { type: 'lamp', kind: 'highway_blue', spacing: 120, scrollSpeed: 1.0, side: 'alternate' },
      { type: 'prop', kind: 'shoulder_car', spacing: 300, scrollSpeed: 1.0, side: 'right' },
    ],
  },
  S09: {
    horizon: { kind: 'alpine_peaks', scrollSpeed: 0.3 },
    barriers: ['metal_rail_snow'],
    billboardSpacing: 280,
    billboards: [
      { lines: ['STELVIO OIL'], bg: '#166534', fg: '#ffffff', border: '#dc2626' },
      { lines: ['ALPI RACING'], bg: '#1e3a8a', fg: '#f8fafc', border: '#cbd5e1' },
    ],
    items: [{ type: 'lamp', kind: 'white_post', spacing: 180, scrollSpeed: 1.0, side: 'alternate' }],
  },
  S10: {
    horizon: { kind: 'blue_sea_right', scrollSpeed: 0.4 },
    barriers: ['graffiti_left_only'],
    billboardSpacing: 270,
    billboards: [
      { lines: ['BARRA SPEED'], bg: '#0284c7', fg: '#facc15', border: '#ffffff' },
      { lines: ['JOÁ FUEL'], bg: '#15803d', fg: '#ffffff', border: '#facc15' },
    ],
    items: [
      { type: 'prop', kind: 'yellow_bus', spacing: 400, scrollSpeed: 1.0, side: 'left' },
      { type: 'lamp', kind: 'highway', spacing: 160, scrollSpeed: 1.0, side: 'alternate' },
    ],
  },
  S11: {
    barriers: ['concrete_orange'],
    billboardSpacing: 250,
    billboards: [
      { lines: ['KAGAMI MOTORS', 'カガミ'], bg: '#090d16', fg: '#00f5ff', border: '#f97316', blink: true },
      { lines: ['NEON BOOST', 'ネオン'], bg: '#1e1b4b', fg: '#ff00ff', border: '#00f5ff', blink: true },
      { lines: ['YOSHI TIRES', 'ヨシ'], bg: '#064e3b', fg: '#6ee7b7', border: '#facc15', blink: true },
    ],
    items: [
      { type: 'building', kind: 'skyscraper_neon', spacing: 150, scrollSpeed: 0.45, side: 'both' },
      { type: 'lamp', kind: 'highway_green', spacing: 140, scrollSpeed: 1.0, side: 'alternate' },
    ],
  },
  S12: {
    horizon: { kind: 'torii', scrollSpeed: 0.3 },
    barriers: ['moss_rocks'],
    billboardSpacing: 280,
    billboards: [
      { lines: ['HARUNA', 'RACING'], bg: '#7f1d1d', fg: '#fef08a', border: '#dc2626' },
      { lines: ['TOUGE PARTS'], bg: '#1e293b', fg: '#f8fafc', border: '#ef4444' },
    ],
    items: [
      { type: 'tree', kind: 'jp_pine', spacing: 90, scrollSpeed: 0.85, side: 'both' },
      { type: 'lamp', kind: 'red_lantern', spacing: 140, scrollSpeed: 1.0, side: 'alternate' },
    ],
  },
  S13: {
    barriers: ['gray_wall'],
    billboardSpacing: 240,
    billboards: [
      { lines: ['DRAGON FUEL', '龍'], bg: '#7f1d1d', fg: '#facc15', border: '#ef4444', blink: true },
      { lines: ['NEON CITY OIL', '霓虹'], bg: '#1e1b4b', fg: '#00f5ff', border: '#ff00ff', blink: true },
      { lines: ['JADE RACING', '玉'], bg: '#064e3b', fg: '#6ee7b7', border: '#10b981', blink: true },
    ],
    items: [
      { type: 'building', kind: 'skyscraper_hk', spacing: 130, scrollSpeed: 0.4, side: 'both' },
      { type: 'building', kind: 'street_stall', spacing: 180, scrollSpeed: 1.0, side: 'alternate' },
      { type: 'lamp', kind: 'wired_post', spacing: 100, scrollSpeed: 1.0, side: 'left' },
      { type: 'lamp', kind: 'red_lantern', spacing: 80, scrollSpeed: 1.0, side: 'right' },
    ],
  },
  S14: {
    barriers: ['red_earth'],
    billboardSpacing: 290,
    billboards: [
      { lines: ['OUTBACK OIL'], bg: '#9a3412', fg: '#fef08a', border: '#f97316' },
      { lines: ['RED EARTH', 'TIRES'], bg: '#7c2d12', fg: '#ffffff', border: '#fdba74' },
      { lines: ['ROOS RACING'], bg: '#ca8a04', fg: '#090d16', border: '#fef08a' },
    ],
    items: [
      { type: 'tree', kind: 'dry_bush', spacing: 130, scrollSpeed: 1.0, side: 'both' },
      { type: 'prop', kind: 'car_skeleton', spacing: 600, scrollSpeed: 1.0, side: 'right' },
    ],
  },
  S15: {
    barriers: ['graffiti_wall'],
    billboardSpacing: 260,
    billboards: [
      { lines: ['CENTRO SPEED'], bg: '#1e293b', fg: '#facc15', border: '#38bdf8' },
      { lines: ['RJ NITRO'], bg: '#0f172a', fg: '#22c55e', border: '#facc15' },
    ],
    items: [
      { type: 'building', kind: 'colonial', spacing: 160, scrollSpeed: 0.55, side: 'both' },
      { type: 'building', kind: 'closed_kiosk', spacing: 220, scrollSpeed: 1.0, side: 'alternate' },
      { type: 'lamp', kind: 'vintage_lamp', spacing: 120, scrollSpeed: 1.0, side: 'alternate' },
    ],
  },
  S16: {
    horizon: { kind: 'alpine_peaks', scrollSpeed: 0.25 },
    barriers: ['metal_rail_rocks'],
    billboardSpacing: 290,
    billboards: [
      { lines: ['CONDOR FUEL'], bg: '#1e3a8a', fg: '#fef08a', border: '#38bdf8' },
      { lines: ['ALTURA', 'RACING'], bg: '#334155', fg: '#ffffff', border: '#94a3b8' },
      { lines: ['PICO PARTS'], bg: '#0f172a', fg: '#38bdf8', border: '#e2e8f0' },
    ],
    items: [{ type: 'prop', kind: 'llama', spacing: 500, scrollSpeed: 1.0, side: 'left' }],
  },
  S17: {
    horizon: { kind: 'burj_skyline', scrollSpeed: 0.4 },
    barriers: ['sand_dunes'],
    billboardSpacing: 270,
    billboards: [
      { lines: ['FALCON OIL'], bg: '#78350f', fg: '#fef08a', border: '#f59e0b' },
      { lines: ['GOLD SPEED'], bg: '#ca8a04', fg: '#090d16', border: '#fef08a' },
      { lines: ['DESERT KING', 'PARTS'], bg: '#065f46', fg: '#ffffff', border: '#f59e0b' },
    ],
    items: [
      { type: 'building', kind: 'skyscraper_gold', spacing: 180, scrollSpeed: 0.4, side: 'left' },
      { type: 'tree', kind: 'palm', spacing: 200, scrollSpeed: 1.0, side: 'both' },
      { type: 'prop', kind: 'arab_green_sign', spacing: 240, scrollSpeed: 1.0, side: 'right' },
    ],
  },
  S18: {
    horizon: { kind: 'fjord_mountains', scrollSpeed: 0.3 },
    barriers: ['snow_strip'],
    billboardSpacing: 280,
    billboards: [
      { lines: ['NORDIC FUEL'], bg: '#1e3a8a', fg: '#ffffff', border: '#38bdf8' },
      { lines: ['FJORD MOTORS'], bg: '#0f172a', fg: '#bae6fd', border: '#e2e8f0' },
      { lines: ['ICE GRIP', 'TIRES'], bg: '#0369a1', fg: '#ffffff', border: '#f8fafc' },
    ],
    items: [
      { type: 'tree', kind: 'nordic_pine', spacing: 100, scrollSpeed: 1.0, side: 'both' },
      { type: 'building', kind: 'red_cabin', spacing: 500, scrollSpeed: 1.0, side: 'left' },
    ],
  },
  S19: {
    barriers: ['side_fog'],
    billboardSpacing: 290,
    billboards: [
      { lines: ['MAPLE FUEL'], bg: '#991b1b', fg: '#ffffff', border: '#fca5a5' },
      { lines: ['TIMBER', 'RACING'], bg: '#451a03', fg: '#fef3c7', border: '#d97706' },
    ],
    items: [
      { type: 'tree', kind: 'dense_dark', spacing: 70, scrollSpeed: 0.8, side: 'both' },
      { type: 'prop', kind: 'fallen_log', spacing: 400, scrollSpeed: 1.0, side: 'alternate' },
    ],
  },
  S20: {
    horizon: { kind: 'christ_bay_right', scrollSpeed: 0.3 },
    barriers: ['stone_wall_tram'],
    billboardSpacing: 260,
    billboards: [
      { lines: ['SANTA SPEED'], bg: '#581c87', fg: '#fef08a', border: '#d8b4fe' },
      { lines: ['MIRANTE', 'RACING'], bg: '#0369a1', fg: '#ffffff', border: '#facc15' },
    ],
    items: [{ type: 'tree', kind: 'jacaranda', spacing: 150, scrollSpeed: 1.0, side: 'left' }],
  },
  S21: {
    horizon: { kind: 'starry_sky', scrollSpeed: 0 },
    barriers: ['rock_cliff_no_rail'],
    billboardSpacing: 290,
    billboards: [
      { lines: ['NEVADA NITRO'], bg: '#451a03', fg: '#facc15', border: '#f97316' },
      { lines: ['CANYON SPEED'], bg: '#1e293b', fg: '#38bdf8', border: '#e2e8f0' },
    ],
    items: [{ type: 'prop', kind: 'danger_no_guardrail', spacing: 300, scrollSpeed: 1.0, side: 'alternate' }],
  },
  S22: {
    barriers: ['tunnel_wall'],
    billboardSpacing: 260,
    billboards: [
      { lines: ['MONT BLANC', 'TUNNEL'], bg: '#1e3a8a', fg: '#ffffff', border: '#93c5fd' },
      { lines: ['VITESSE', 'MAXIMALE 70'], bg: '#991b1b', fg: '#ffffff', border: '#f8fafc' },
    ],
    items: [
      { type: 'lamp', kind: 'tunnel_ceiling', spacing: 100, scrollSpeed: 1.0, side: 'center' },
      { type: 'prop', kind: 'emergency_exit', spacing: 400, scrollSpeed: 1.0, side: 'alternate' },
    ],
  },
  S23: {
    barriers: ['abyss_truss'],
    billboardSpacing: 270,
    billboards: [
      { lines: ['SF SPEED', 'BRIDGE'], bg: '#9a3412', fg: '#ffffff', border: '#fdba74' },
      { lines: ['ABYSS RACING'], bg: '#090d16', fg: '#38bdf8', border: '#94a3b8' },
    ],
    items: [{ type: 'lamp', kind: 'highway', spacing: 160, scrollSpeed: 1.0, side: 'alternate' }],
  },
  S24: {
    horizon: { kind: 'alpine_peaks', scrollSpeed: 0.2 },
    barriers: ['heavy_snow_bank'],
    billboardSpacing: 280,
    billboards: [
      { lines: ['SWISS PRECISION', 'PARTS'], bg: '#dc2626', fg: '#ffffff', border: '#f8fafc' },
      { lines: ['ALPENBLICK', 'FUEL'], bg: '#1e3a8a', fg: '#e2e8f0', border: '#93c5fd' },
    ],
    items: [
      { type: 'lamp', kind: 'orange_white_pole', spacing: 160, scrollSpeed: 1.0, side: 'both' },
      { type: 'building', kind: 'buried_cabin', spacing: 600, scrollSpeed: 1.0, side: 'left' },
    ],
  },
  S25: {
    barriers: ['f1_guardrail'],
    billboardSpacing: 240,
    billboards: [
      { lines: ['APEX WORLD', 'CHAMPIONSHIP'], bg: '#090d16', fg: '#facc15', border: '#00f5ff', blink: true },
      { lines: ['GRAND FINALE'], bg: '#dc2626', fg: '#ffffff', border: '#facc15', blink: true },
      { lines: ['RANK #1', 'OR NOTHING'], bg: '#1e1b4b', fg: '#00f5ff', border: '#ff00ff', blink: true },
    ],
    items: [
      { type: 'building', kind: 'grandstand', spacing: 180, scrollSpeed: 1.0, side: 'both' },
      { type: 'prop', kind: 'world_flag', spacing: 60, scrollSpeed: 1.0, side: 'alternate' },
    ],
  },
  DEFAULT: {
    barriers: ['f1_guardrail'],
    billboardSpacing: 300,
    billboards: [
      { lines: ['APEX RACING'], bg: '#1e293b', fg: '#facc15', border: '#38bdf8' },
      { lines: ['TURBO OIL'], bg: '#dc2626', fg: '#ffffff', border: '#f8fafc' },
    ],
    items: [{ type: 'lamp', kind: 'highway', spacing: 180, scrollSpeed: 1.0, side: 'alternate' }],
  },
};

function renderStaticHorizonCache(
  ctx: CanvasRenderingContext2D,
  profileId: string,
  kind: HorizonKind,
  width: number,
  height: number,
  roadLeftX: number,
  roadRightX: number
): void {
  const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 1.5) : 1.5;
  const key = `${profileId}:${kind}:${width}:${height}:${dpr}:${Math.round(roadLeftX / 8)}:${Math.round(roadRightX / 8)}`;
  if (!staticCacheCanvas && typeof document !== 'undefined') {
    staticCacheCanvas = document.createElement('canvas');
  }
  if (staticCacheCanvas) {
    if (staticCacheKey !== key) {
      staticCacheKey = key;
      staticCacheCanvas.width = Math.max(1, Math.round(width * dpr));
      staticCacheCanvas.height = Math.max(1, Math.round(height * dpr));
      const sctx = staticCacheCanvas.getContext('2d');
      if (sctx) {
        sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        sctx.imageSmoothingEnabled = true;
        sctx.imageSmoothingQuality = 'high';
        sctx.clearRect(0, 0, width, height);
        for (let sy = 40; sy < height; sy += 90) {
          drawHorizon(sctx, sy, roadLeftX, roadRightX, width, kind);
        }
      }
    }
    ctx.drawImage(
      staticCacheCanvas,
      0,
      0,
      staticCacheCanvas.width,
      staticCacheCanvas.height,
      0,
      0,
      width,
      height
    );
  } else {
    for (let sy = 40; sy < height; sy += 90) {
      drawHorizon(ctx, sy, roadLeftX, roadRightX, width, kind);
    }
  }
}

// ==================== 3. FUNÇÃO PRINCIPAL DE RENDERIZAÇÃO ====================

/**
 * Renderiza o terreno lateral (água azul-escura ou abismo sombreado), o guard-rail metálico contínuo de ponte
 * substituindo o meio-fio e as juntas metálicas transversais no asfalto durante o Trecho de Ponte / Viaduto.
 * Zero alocação de objetos por frame e amostragem inteligente (stepY = 18px).
 */
export function renderBridgeStretchSurfaceAndGuardrails(
  ctx: CanvasRenderingContext2D,
  scrollY: number,
  startY: number,
  endY: number,
  width: number,
  bounds: SceneryBounds,
  bridgeWeight: number,
  bridgeGroundKind: 'water' | 'abyss',
  overscanX = 80
): void {
  if (bridgeWeight <= 0.01 || endY <= startY) return;

  const stepY = 18;
  const railW = 9.5;
  const sY = Math.floor(startY);
  const eY = Math.ceil(endY);
  const getBounds = bounds.getRoadBoundsAtY;
  const defL = bounds.roadLeftX;
  const defR = bounds.roadRightX;

  ctx.save();
  ctx.globalAlpha = bridgeWeight;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 1. Substitui temporariamente o terreno lateral por água escura/azul ou abismo sombreado
  // Desenhado como polígono contínuo de ponta a ponta (sY..eY) para eliminar 100% das emendas/frestas horizontais
  const waterDeepColor = bridgeGroundKind === 'water' ? '#06243b' : '#050811';
  const waterMidColor = bridgeGroundKind === 'water' ? '#0a3a5c' : '#0b1120';

  ctx.fillStyle = waterDeepColor;
  ctx.beginPath();
  // Polígono contínuo da margem esquerda
  ctx.moveTo(-overscanX, sY);
  for (let y = sY; y <= eY; y = y < eY ? Math.min(eY, y + stepY) : eY + 1) {
    const b = getBounds ? getBounds(y) : null;
    const bL = b ? b.roadLeftX : defL;
    ctx.lineTo(bL - railW, y);
    if (y === eY) break;
  }
  ctx.lineTo(-overscanX, eY);
  ctx.closePath();

  // Polígono contínuo da margem direita
  ctx.moveTo(width + overscanX, sY);
  for (let y = sY; y <= eY; y = y < eY ? Math.min(eY, y + stepY) : eY + 1) {
    const b = getBounds ? getBounds(y) : null;
    const bR = b ? b.roadRightX : defR;
    ctx.lineTo(bR + railW, y);
    if (y === eY) break;
  }
  ctx.lineTo(width + overscanX, eY);
  ctx.closePath();
  ctx.fill();

  // Sombra profunda contínua da estrutura da ponte projetada sobre a água/abismo
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.42)';
  ctx.lineWidth = 16;
  ctx.beginPath();
  for (let y = sY; y <= eY; y = y < eY ? Math.min(eY, y + stepY) : eY + 1) {
    const b = getBounds ? getBounds(y) : null;
    const bL = b ? b.roadLeftX : defL;
    if (y === sY) ctx.moveTo(bL - railW - 8, y);
    else ctx.lineTo(bL - railW - 8, y);
    if (y === eY) break;
  }
  for (let y = sY; y <= eY; y = y < eY ? Math.min(eY, y + stepY) : eY + 1) {
    const b = getBounds ? getBounds(y) : null;
    const bR = b ? b.roadRightX : defR;
    if (y === sY) ctx.moveTo(bR + railW + 8, y);
    else ctx.lineTo(bR + railW + 8, y);
    if (y === eY) break;
  }
  ctx.stroke();

  // Reflexos especulares de água ou névoa profunda de abismo nas laterais (sem alocar arrays)
  const waveStep = 38;
  const waveOffset = ((scrollY * 0.65) % waveStep + waveStep) % waveStep;
  for (let y = sY + waveOffset - waveStep; y < eY; y += waveStep) {
    if (y < sY) continue;
    let rL = defL;
    let rR = defR;
    if (getBounds) {
      const b = getBounds(y);
      rL = b.roadLeftX;
      rR = b.roadRightX;
    }
    const leftSpan = Math.max(0, rL - railW - 18);
    const rightStart = rR + railW + 18;

    if (bridgeGroundKind === 'water') {
      ctx.fillStyle = waterMidColor;
      if (leftSpan > 16) {
        ctx.fillRect(6, y, leftSpan - 10, 4);
      }
      if (rightStart < width - 12) {
        ctx.fillRect(rightStart, y + 12, width - rightStart - 6, 4);
      }
      ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
      if (leftSpan > 24) {
        ctx.fillRect(14, y + 1, leftSpan * 0.55, 1.8);
      }
      if (rightStart < width - 20) {
        ctx.fillRect(rightStart + 8, y + 13, (width - rightStart) * 0.55, 1.8);
      }
    } else {
      ctx.fillStyle = 'rgba(30, 41, 59, 0.25)';
      if (leftSpan > 14) {
        ctx.fillRect(4, y, leftSpan - 8, 8);
      }
      if (rightStart < width - 12) {
        ctx.fillRect(rightStart, y + 14, width - rightStart - 6, 8);
      }
    }
  }

  // 2. Juntas metálicas transversais de dilatação no asfalto da ponte
  // Alinhadas exatamente de leftRoadEdge(y) até rightRoadEdge(y) seguindo o deslocamento lateral real da curva
  const jointSpacing = 128;
  const jointOffset = ((scrollY % jointSpacing) + jointSpacing) % jointSpacing;
  for (let y = sY + jointOffset - jointSpacing; y < eY; y += jointSpacing) {
    if (y < sY + 4 || y > eY - 4) continue;
    const jy0 = y - 1.8;
    const jy1 = y + 2.2;
    let rL0 = defL;
    let rR0 = defR;
    if (getBounds) {
      const b0 = getBounds(jy0);
      rL0 = b0.roadLeftX;
      rR0 = b0.roadRightX;
    }
    let rL1 = defL;
    let rR1 = defR;
    if (getBounds) {
      const b1 = getBounds(jy1);
      rL1 = b1.roadLeftX;
      rR1 = b1.roadRightX;
    }
    if (rR0 - rL0 < 20 || rR1 - rL1 < 20) continue;

    // Fenda escura contida estritamente dentro das bordas internas do asfalto (leftRoadEdge..rightRoadEdge)
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.beginPath();
    ctx.moveTo(rL0 + 1, jy0);
    ctx.lineTo(rR0 - 1, jy0);
    ctx.lineTo(rR1 - 1, jy1);
    ctx.lineTo(rL1 + 1, jy1);
    ctx.closePath();
    ctx.fill();

    // Perfil duplo de aço escovado acompanhando a curva exata da junta
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(rL0 + 1.5, jy0 + 0.6);
    ctx.lineTo(rR0 - 1.5, jy0 + 0.6);
    ctx.stroke();

    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(rL1 + 1.5, jy1 - 0.5);
    ctx.lineTo(rR1 - 1.5, jy1 - 0.5);
    ctx.stroke();
  }

  // 3. Guard-rail metálico contínuo de ponte substituindo o meio-fio padrão (com sobreposição vertical de 1.8px anti-fresta)
  for (let y = sY; y < eY; y += stepY) {
    const nextY = Math.min(eY, y + stepY);
    const dySeg = Math.max(0.5, nextY - y);
    const overlapRatio = (dySeg + 1.8) / dySeg;
    const y1Overlap = y + dySeg * overlapRatio;

    let b0L = defL;
    let b0R = defR;
    if (getBounds) {
      const b0 = getBounds(y);
      b0L = b0.roadLeftX;
      b0R = b0.roadRightX;
    }
    let b1L = defL;
    let b1R = defR;
    if (getBounds) {
      const b1 = getBounds(nextY);
      b1L = b1.roadLeftX;
      b1R = b1.roadRightX;
    }
    const b1LOverlap = b0L + (b1L - b0L) * overlapRatio;
    const b1ROverlap = b0R + (b1R - b0R) * overlapRatio;

    // Base de concreto armado da mureta da ponte
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.moveTo(b0L - railW, y);
    ctx.lineTo(b0L, y);
    ctx.lineTo(b1LOverlap, y1Overlap);
    ctx.lineTo(b1LOverlap - railW, y1Overlap);
    ctx.closePath();

    ctx.moveTo(b0R, y);
    ctx.lineTo(b0R + railW, y);
    ctx.lineTo(b1ROverlap + railW, y1Overlap);
    ctx.lineTo(b1ROverlap, y1Overlap);
    ctx.closePath();
    ctx.fill();

    // Longarina superior de aço galvanizado contínuo
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(b0L - railW + 2, y);
    ctx.lineTo(b0L - 1.5, y);
    ctx.lineTo(b1LOverlap - 1.5, y1Overlap);
    ctx.lineTo(b1LOverlap - railW + 2, y1Overlap);
    ctx.closePath();

    ctx.moveTo(b0R + 1.5, y);
    ctx.lineTo(b0R + railW - 2, y);
    ctx.lineTo(b1ROverlap + railW - 2, y1Overlap);
    ctx.lineTo(b1ROverlap + 1.5, y1Overlap);
    ctx.closePath();
    ctx.fill();
  }

  // Pilaretes metálicos e refletores âmbar ao longo do guard-rail contínuo da ponte
  const postStep = 36;
  const postOffset = ((scrollY % postStep) + postStep) % postStep;
  for (let y = sY + postOffset - postStep; y < eY; y += postStep) {
    if (y < sY) continue;
    let rL = defL;
    let rR = defR;
    if (getBounds) {
      const b = getBounds(y);
      rL = b.roadLeftX;
      rR = b.roadRightX;
    }
    const lx = rL - railW;
    const rx = rR;

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(lx, y, railW, 4);
    ctx.fillRect(rx, y, railW, 4);

    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(lx + railW - 2.5, y + 1, 2, 2.5);
    ctx.fillRect(rx + 0.5, y + 1, 2, 2.5);
  }

  ctx.restore();
}

/**
 * Renderiza o interior do trecho de Túnel:
 * - Escurecimento suave sobre a pista (`rgba(5, 8, 15, 0.52)` modulado por `tunnelWeight`)
 * - Paredes laterais de concreto do túnel em polígono contínuo de ponta a ponta (zero fresta/emenda)
 * - Luzes de sódio/LED passando em sequência rápida nas laterais.
 */
export function renderTunnelStretchOverlayAndLights(
  ctx: CanvasRenderingContext2D,
  scrollY: number,
  startY: number,
  endY: number,
  width: number,
  bounds: SceneryBounds,
  tunnelWeight: number,
  ambientEffect: string,
  overscanX = 80
): void {
  if (tunnelWeight <= 0.01 || endY <= startY) return;

  const sY = Math.floor(startY);
  const eY = Math.ceil(endY);
  const stepY = 18;
  const wallOffset = 10;
  const getBounds = bounds.getRoadBoundsAtY;
  const defL = bounds.roadLeftX;
  const defR = bounds.roadRightX;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 1. Escurecimento suave sobre a pista e margens: rgba(5, 8, 15, 0.52) proporcional ao tunnelWeight
  const darkAlpha = 0.52 * tunnelWeight;
  ctx.fillStyle = `rgba(5, 8, 15, ${darkAlpha.toFixed(3)})`;
  ctx.fillRect(-overscanX, sY, width + overscanX * 2, eY - sY);

  // 2. Paredes laterais de concreto armado do túnel em polígono contínuo de ponta a ponta (zero frestas de sub-pixel)
  ctx.globalAlpha = tunnelWeight;
  ctx.fillStyle = '#090d16';
  ctx.beginPath();
  ctx.moveTo(-overscanX, sY);
  for (let y = sY; y <= eY; y = y < eY ? Math.min(eY, y + stepY) : eY + 1) {
    const b = getBounds ? getBounds(y) : null;
    const bL = b ? b.roadLeftX : defL;
    ctx.lineTo(bL - wallOffset, y);
    if (y === eY) break;
  }
  ctx.lineTo(-overscanX, eY);
  ctx.closePath();

  ctx.moveTo(width + overscanX, sY);
  for (let y = sY; y <= eY; y = y < eY ? Math.min(eY, y + stepY) : eY + 1) {
    const b = getBounds ? getBounds(y) : null;
    const bR = b ? b.roadRightX : defR;
    ctx.lineTo(bR + wallOffset, y);
    if (y === eY) break;
  }
  ctx.lineTo(width + overscanX, eY);
  ctx.closePath();
  ctx.fill();

  // Mureta interna contínua de concreto do túnel acompanhando a curva real sem quebras
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 6;
  ctx.beginPath();
  for (let y = sY; y <= eY; y = y < eY ? Math.min(eY, y + stepY) : eY + 1) {
    const b = getBounds ? getBounds(y) : null;
    const bL = b ? b.roadLeftX : defL;
    if (y === sY) ctx.moveTo(bL - wallOffset - 3, y);
    else ctx.lineTo(bL - wallOffset - 3, y);
    if (y === eY) break;
  }
  for (let y = sY; y <= eY; y = y < eY ? Math.min(eY, y + stepY) : eY + 1) {
    const b = getBounds ? getBounds(y) : null;
    const bR = b ? b.roadRightX : defR;
    if (y === sY) ctx.moveTo(bR + wallOffset + 3, y);
    else ctx.lineTo(bR + wallOffset + 3, y);
    if (y === eY) break;
  }
  ctx.stroke();

  // 3. Luzes de sódio / LED passando em sequência nas laterais do túnel
  const isLedTunnel =
    ambientEffect === 'neon_night' || ambientEffect === 'neon_rain';
  const fixtureCoreColor = isLedTunnel ? '#e0f2fe' : '#fef08a';
  const fixtureHaloColor = isLedTunnel
    ? 'rgba(56, 189, 248, 0.34)'
    : 'rgba(245, 158, 11, 0.36)';

  const lightSpacing = 76;
  const lightOffset = ((scrollY % lightSpacing) + lightSpacing) % lightSpacing;

  ctx.globalCompositeOperation = 'lighter';
  for (let y = sY + lightOffset - lightSpacing; y < eY + 24; y += lightSpacing) {
    if (y < sY - 20) continue;
    const b = bounds.getRoadBoundsAtY
      ? bounds.getRoadBoundsAtY(y)
      : { roadLeftX: bounds.roadLeftX, roadRightX: bounds.roadRightX };
    const lx = b.roadLeftX - wallOffset + 1;
    const rx = b.roadRightX + wallOffset - 1;

    // Halo elíptico de sódio/LED projetado nas paredes e bordas do asfalto
    ctx.fillStyle = fixtureHaloColor;
    ctx.beginPath();
    ctx.ellipse(lx + 10, y, 18, 22, 0, 0, Math.PI * 2);
    ctx.ellipse(rx - 10, y, 18, 22, 0, 0, Math.PI * 2);
    ctx.fill();

    // Luminária linear de sódio/LED na parede lateral
    ctx.fillStyle = fixtureCoreColor;
    ctx.fillRect(lx - 2, y - 7, 3.5, 14);
    ctx.fillRect(rx - 1.5, y - 7, 3.5, 14);
  }

  ctx.restore();
}

/**
 * Desenha a boca (pórtico de concreto armado) do túnel entrando por cima da pista
 * quando o jogador entra ou sai do Trecho de Túnel no Setor 2.
 */
function drawTunnelPortalMouth(
  ctx: CanvasRenderingContext2D,
  state: OverpassRenderState,
  width: number,
  height: number,
  portalY: number,
  isEntryPortal: boolean
): void {
  if (portalY < -110 || portalY > height + 110) return;

  const getBounds = state.sceneryBounds.getRoadBoundsAtY;
  const defL = state.sceneryBounds.roadLeftX;
  const defR = state.sceneryBounds.roadRightX;

  const sampleY = Math.max(0, Math.min(height, portalY));
  let roadL = defL;
  let roadR = defR;
  if (getBounds) {
    const rb = getBounds(sampleY);
    roadL = Math.floor(rb.roadLeftX);
    roadR = Math.ceil(rb.roadRightX);
  }

  const portalArchH = 54;
  const portalTopY = Math.round(portalY - portalArchH * 0.5);
  const shadowTopY = portalTopY + portalArchH - 8;
  const shadowBotY = shadowTopY + 26;

  let shL0 = roadL;
  let shR0 = roadR;
  let shL1 = roadL;
  let shR1 = roadR;
  if (getBounds) {
    const b0 = getBounds(Math.max(0, Math.min(height, shadowTopY)));
    shL0 = b0.roadLeftX;
    shR0 = b0.roadRightX;
    const b1 = getBounds(Math.max(0, Math.min(height, shadowBotY)));
    shL1 = b1.roadLeftX;
    shR1 = b1.roadRightX;
  }

  ctx.save();

  // Sombra densa projetada na transição da boca do túnel alinhada exatamente de leftRoadEdge(y) a rightRoadEdge(y)
  ctx.fillStyle = 'rgba(2, 6, 14, 0.55)';
  ctx.beginPath();
  ctx.moveTo(shL0, shadowTopY);
  ctx.lineTo(shR0, shadowTopY);
  ctx.lineTo(shR1, shadowBotY);
  ctx.lineTo(shL1, shadowBotY);
  ctx.closePath();
  ctx.fill();

  // Colunas laterais de concreto armado do pórtico do túnel
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, portalTopY - 12, Math.max(12, roadL - 6), portalArchH + 22);
  ctx.fillRect(
    roadR + 6,
    portalTopY - 12,
    Math.max(12, width - (roadR + 6)),
    portalArchH + 22
  );

  // Viga frontal superior de concreto da boca do túnel (entrando por cima)
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, portalTopY, width, portalArchH);

  // Chanfro do arco superior sobre a pista
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.moveTo(roadL - 8, portalTopY + portalArchH);
  ctx.lineTo(roadL + 10, portalTopY + portalArchH - 14);
  ctx.lineTo(roadR - 10, portalTopY + portalArchH - 14);
  ctx.lineTo(roadR + 8, portalTopY + portalArchH);
  ctx.closePath();
  ctx.fill();

  // Faixa de sinalização zebrada amarelo/preto de gálibo contida exatamente na largura do arco (roadL..roadR)
  const stripeW = 14;
  for (let sx = roadL; sx < roadR; sx += stripeW) {
    const clampedW = Math.min(stripeW, roadR - sx);
    const isYellow = Math.floor((sx - roadL) / stripeW) % 2 === 0;
    ctx.fillStyle = isYellow ? '#facc15' : '#0f172a';
    ctx.fillRect(sx, portalTopY + portalArchH - 18, clampedW, 4);
  }

  // Luminárias de sódio/LED de boas-vindas no topo do arco
  ctx.fillStyle = '#fde047';
  const lampSpan = Math.max(40, roadR - roadL);
  ctx.fillRect(roadL + lampSpan * 0.22 - 8, portalTopY + portalArchH - 11, 16, 3);
  ctx.fillRect(roadL + lampSpan * 0.5 - 8, portalTopY + portalArchH - 11, 16, 3);
  ctx.fillRect(roadL + lampSpan * 0.78 - 8, portalTopY + portalArchH - 11, 16, 3);

  // Placa identificadora do túnel no topo da estrutura de concreto
  ctx.fillStyle = '#090d16';
  const signW = Math.min(126, Math.max(76, Math.round(lampSpan * 0.52)));
  const signX = Math.round((roadL + roadR) * 0.5 - signW * 0.5);
  const signY = portalTopY + 10;
  traceChamferedRect(ctx, signX, signY, signW, 18, 3);
  ctx.fill();
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = '#fef08a';
  ctx.font = 'bold 7px "Chakra Petch", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    isEntryPortal ? 'TUNNEL AHEAD — LIGHTS ON' : 'TUNNEL EXIT',
    (roadL + roadR) * 0.5,
    signY + 9,
    signW - 8
  );

  ctx.restore();
}

export function renderScenery(
  ctx: CanvasRenderingContext2D,
  profile: TrackProfile,
  scrollY: number,
  dt: number,
  bounds: SceneryBounds,
  totalTrackDistance?: number
): void {
  const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 1 / 60;
  elapsedAnimSec += safeDt;

  const width = bounds.width > 0 ? bounds.width : 360;
  const height = bounds.height > 0 ? bounds.height : 640;
  currentSceneryCenterX = width * 0.5;
  currentSceneryCenterY = height * 0.5;
  const span = height + 120;

  // Calcula deterministicamente os pesos dos 3 setores da jornada (0.00-0.33, 0.33-0.66, 0.66-1.00 com transição suave de 5%)
  const sector = computeTrackSectorProgress(scrollY, totalTrackDistance);
  const landmark = computeJourneyLandmarkState(
    profile.id,
    profile.ambientEffect,
    scrollY,
    totalTrackDistance,
    height
  );
  // Durante trechos intensos de Ponte ou Túnel, suprime árvores/prédios sobre a água ou dentro da parede do túnel
  const suppressSidePropsFactor = Math.max(landmark.bridgeWeight, landmark.tunnelWeight);

  const isFinale = profile.id === 'S25';
  const finaleStep = Math.floor(Math.max(0, scrollY) / 400);
  const cycledBiomeId = FINALE_CYCLE_IDS[finaleStep % FINALE_CYCLE_IDS.length];
  const effectiveSecondaryId = isFinale ? cycledBiomeId : profile.id;

  const baseEntry = TRACK_SCENERY_CONFIG[profile.id] ?? TRACK_SCENERY_CONFIG.DEFAULT;
  const cycledEntry = isFinale ? TRACK_SCENERY_CONFIG[cycledBiomeId] : null;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // 1. Background / Horizon Layer (cached if scrollSpeed === 0)
  const activeHorizon = cycledEntry?.horizon ?? baseEntry.horizon;
  if (activeHorizon && suppressSidePropsFactor < 0.85) {
    if (activeHorizon.scrollSpeed === 0) {
      renderStaticHorizonCache(
        ctx,
        profile.id,
        activeHorizon.kind,
        width,
        height,
        bounds.roadLeftX,
        bounds.roadRightX
      );
    } else {
      const hStep = 220;
      for (let baseY = 0; baseY < span; baseY += hStep) {
        const y = safeScrollY(baseY, scrollY, activeHorizon.scrollSpeed, span);
        if (y < -48 || y > height + 48) continue;
        let rl = bounds.roadLeftX;
        let rr = bounds.roadRightX;
        if (bounds.getRoadBoundsAtY) {
          const b = bounds.getRoadBoundsAtY(y);
          rl = b.roadLeftX;
          rr = b.roadRightX;
        }
        drawHorizon(ctx, y, rl, rr, width, activeHorizon.kind);
      }
    }
  }

  // 2. Continuous Roadside Barriers (plus S20 decorative tram rails) — zero-allocation iteration
  if (cycledEntry) {
    for (let i = 0; i < cycledEntry.barriers.length; i++) {
      drawBarrier(
        ctx,
        height,
        bounds.roadLeftX,
        bounds.roadRightX,
        width,
        scrollY,
        cycledEntry.barriers[i],
        bounds.getRoadBoundsAtY
      );
    }
  }
  for (let i = 0; i < baseEntry.barriers.length; i++) {
    drawBarrier(
      ctx,
      height,
      bounds.roadLeftX,
      bounds.roadRightX,
      width,
      scrollY,
      baseEntry.barriers[i],
      bounds.getRoadBoundsAtY
    );
  }

  // 2b. Camada secundária sutil por bioma (suprimida sobre a água da ponte ou dentro do túnel)
  if (suppressSidePropsFactor < 0.65) {
    drawSecondaryBiomeDetails(
      ctx,
      effectiveSecondaryId,
      height,
      width,
      scrollY,
      bounds.roadLeftX,
      bounds.roadRightX,
      bounds.getRoadBoundsAtY
    );
  }

  // 3. Dynamic Scenery Elements & Billboards (evolui por setor: Setor 1 moderado, Setor 2 mais estruturas 2.5D, Setor 3 mais iluminação lateral)
  let dynamicCount = 0;
  const sectorDynamicBudget = Math.round(
    (14 * sector.w1 + 17 * sector.w2 + 18 * sector.w3) *
      Math.max(0, 1 - suppressSidePropsFactor * 0.9)
  );
  const baseItemCount = baseEntry.items.length;
  const totalItemCount =
    cycledEntry && cycledEntry.items.length > 0 ? baseItemCount + 1 : baseItemCount;

  for (let itemIdx = 0; itemIdx < totalItemCount; itemIdx++) {
    if (dynamicCount >= sectorDynamicBudget) break;
    const item =
      itemIdx < baseItemCount ? baseEntry.items[itemIdx] : cycledEntry!.items[0];

    // Ajuste determinístico de densidade por setor sem cortes secos:
    // Setor 2 adensa estruturas 2.5D; Setor 3 adensa postes/iluminação lateral
    let effectiveSpacing = Math.max(60, item.spacing);
    if (item.type === 'building' && sector.w2 > 0.1) {
      effectiveSpacing = Math.max(60, Math.round(item.spacing * (1 - sector.w2 * 0.18)));
    } else if (item.type === 'lamp' && sector.w3 > 0.1) {
      effectiveSpacing = Math.max(60, Math.round(item.spacing * (1 - sector.w3 * 0.25)));
    }

    const slotCount = Math.max(1, Math.floor(span / effectiveSpacing));

    for (let s = 0; s < slotCount; s++) {
      if (dynamicCount >= sectorDynamicBudget) break;
      const baseLeftY = s * effectiveSpacing + itemIdx * 43;

      if (item.type === 'lamp' && item.kind === 'tunnel_ceiling') {
        const y = safeScrollY(baseLeftY, scrollY, item.scrollSpeed, span);
        if (y >= -48 && y <= height + 48) {
          let rl = bounds.roadLeftX;
          let rr = bounds.roadRightX;
          if (bounds.getRoadBoundsAtY) {
            const b = bounds.getRoadBoundsAtY(y);
            rl = b.roadLeftX;
            rr = b.roadRightX;
          }
          drawLamp(ctx, rl, rr, y, 'left', 'tunnel_ceiling');
          dynamicCount++;
        }
        continue;
      }

      const drawOnSideWithPhase = (isLeft: boolean, phaseOffsetPx: number) => {
        if (dynamicCount >= sectorDynamicBudget) return;
        const seed = s * 19 + itemIdx * 37 + (isLeft ? 11 : 73);
        const yJitter = (detHash(seed + 1) - 0.5) * 14;
        const y = safeScrollY(baseLeftY + phaseOffsetPx + yJitter, scrollY, item.scrollSpeed, span);
        if (y < -48 || y > height + 48) return;

        let rl = bounds.roadLeftX;
        let rr = bounds.roadRightX;
        if (bounds.getRoadBoundsAtY) {
          const b = bounds.getRoadBoundsAtY(y);
          rl = b.roadLeftX;
          rr = b.roadRightX;
        }
        const leftWidth = Math.max(0, rl - 4);
        const rightX = rr + 4;
        const rightWidth = Math.max(0, width - rightX);

        const sideX = isLeft ? 0 : rightX;
        const sideW = isLeft ? leftWidth : rightWidth;
        if (sideW < 10) return;

        if (item.type === 'tree') {
          const treeScale = 0.94 + detHash(seed + 2) * 0.22;
          const treeRot = detHash(seed + 3) * Math.PI * 2;
          const xJitter = (detHash(seed + 4) - 0.5) * 6;
          const isPalmKind = item.kind === 'palm' || item.kind === 'imperial_palm';
          const curbClearance = Math.round((isPalmKind ? 30 : 18) * treeScale);
          const tx = isLeft
            ? Math.max(14, Math.min(rl - curbClearance, rl - curbClearance - 2 + xJitter))
            : Math.min(
                width - 14,
                Math.max(rr + curbClearance, rr + curbClearance + 2 + xJitter)
              );
          drawTree(ctx, tx, y, item.kind as TreeKind, treeScale, treeRot, seed);
          dynamicCount++;
        } else if (item.type === 'building') {
          const isNightTrack =
            profile.ambientEffect === 'night_headlights' ||
            profile.ambientEffect === 'tunnel_dark' ||
            profile.ambientEffect === 'neon_night' ||
            profile.ambientEffect === 'neon_rain' ||
            profile.ambientEffect === 'night_urban' ||
            profile.ambientEffect === 'desert_night';
          drawBuilding(
            ctx,
            sideX,
            y,
            sideW,
            isLeft,
            item.kind as BuildingKind,
            elapsedAnimSec,
            width,
            height,
            seed,
            isNightTrack
          );
          dynamicCount++;
        } else if (item.type === 'lamp') {
          drawLamp(ctx, rl, rr, y, isLeft ? 'left' : 'right', item.kind as LampKind);
          dynamicCount++;
        } else if (item.type === 'prop') {
          drawProp(ctx, sideX, y, sideW, isLeft, item.kind as PropKind, s);
          dynamicCount++;
        }
      };

      if (item.side === 'left') {
        drawOnSideWithPhase(true, 0);
      } else if (item.side === 'right') {
        drawOnSideWithPhase(false, effectiveSpacing * 0.55);
      } else if (item.side === 'both') {
        drawOnSideWithPhase(true, 0);
        drawOnSideWithPhase(false, effectiveSpacing * 0.55);
      } else if (item.side === 'alternate') {
        const isLeft = s % 2 === 0;
        drawOnSideWithPhase(isLeft, isLeft ? 0 : effectiveSpacing * 0.28);
        // No Setor 3 (Reta final), postes alternados passam a iluminar ambos os lados nos trechos finais
        if (item.type === 'lamp' && sector.w3 > 0.45) {
          drawOnSideWithPhase(!isLeft, effectiveSpacing * 0.55);
        }
      }
    }
  }

  // 4. Sponsors & Cultural Billboards
  const billboards = baseEntry.billboards;
  if (billboards.length > 0 && dynamicCount < MAX_DYNAMIC_ELEMENTS && suppressSidePropsFactor < 0.6) {
    const bbSpacing = Math.max(200, baseEntry.billboardSpacing);
    const bbSlots = Math.max(1, Math.floor(span / bbSpacing));
    for (let s = 0; s < bbSlots; s++) {
      if (dynamicCount >= MAX_DYNAMIC_ELEMENTS) break;
      const isLeft = s % 2 === 0;
      const baseY = s * bbSpacing + (isLeft ? 85 : 85 + bbSpacing * 0.35);
      const y = safeScrollY(baseY, scrollY, 1.0, span);
      if (y < -48 || y > height + 48) continue;

      let rl = bounds.roadLeftX;
      let rr = bounds.roadRightX;
      if (bounds.getRoadBoundsAtY) {
        const b = bounds.getRoadBoundsAtY(y);
        rl = b.roadLeftX;
        rr = b.roadRightX;
      }
      const sideX = isLeft ? 0 : rr + 4;
      const sideW = isLeft ? Math.max(0, rl - 4) : Math.max(0, width - (rr + 4));
      const spec = billboards[s % billboards.length];
      drawBillboard(ctx, sideX, y, sideW, isLeft, spec, elapsedAnimSec);
      dynamicCount++;
    }
  }

  ctx.restore();
}

// ==================== 4. CAMADA AÉREA — PÓRTICOS E PASSARELAS (OVERPASSES COM EVOLUÇÃO POR SETOR) ====================

export interface OverpassRenderState {
  profile: TrackProfile;
  trackDistance: number;
  totalTrackDistance?: number;
  canvasW: number;
  canvasH: number;
  horizonBottomY?: number;
  sceneryBounds: SceneryBounds;
  activeCheckpointScreenY?: number;
}

const OVERPASS_SPACING_PX = 1600;
const OVERPASS_PARALLAX_SPEED = 1.12;
const GANTRY_EXCLUSION_ZONE_PX = 620; // >= 500px (~160m de pista) antes e depois de qualquer CHECKPOINT ou entrada/saída de túnel

/**
 * Verifica se um pórtico decorativo (`PALM SPEED`, `TURBO COLA`, `SUNSET OIL`, etc.)
 * cai dentro da zona de exclusão mínima (>= 500px / ~150m) antes ou depois de qualquer
 * pórtico de CHECKPOINT, LARGADA/CHEGADA ou entrada/saída de túnel.
 */
function isDecorativeGantryInExclusionZone(
  gantryY: number,
  rawScroll: number,
  totalTrackDistance: number | undefined,
  canvasH: number,
  landmark: JourneyLandmarkState,
  activeCheckpointScreenY?: number
): boolean {
  // 1. Pórtico de CHECKPOINT / START / FINISH visível na tela (detectado no frame atual)
  if (
    typeof activeCheckpointScreenY === 'number' &&
    Number.isFinite(activeCheckpointScreenY) &&
    activeCheckpointScreenY > -1500 &&
    Math.abs(gantryY - activeCheckpointScreenY) < GANTRY_EXCLUSION_ZONE_PX
  ) {
    return true;
  }

  // 2. Boca de entrada ou saída de túnel visível ou próxima na tela
  if (
    landmark.tunnelWeight > 0.04 ||
    (landmark.tunnelEntryScreenY > -1500 &&
      Math.abs(gantryY - landmark.tunnelEntryScreenY) < GANTRY_EXCLUSION_ZONE_PX) ||
    (landmark.tunnelExitScreenY > -1500 &&
      Math.abs(gantryY - landmark.tunnelExitScreenY) < GANTRY_EXCLUSION_ZONE_PX)
  ) {
    return true;
  }

  // 3. Zona de exclusão por distância real de pista (antes e depois de Checkpoints, Largada, Chegada e Túnel)
  const resolvedTotal =
    Number.isFinite(totalTrackDistance) && (totalTrackDistance as number) > 500
      ? (totalTrackDistance as number)
      : DEFAULT_TRACK_JOURNEY_DISTANCE;
  const playerScreenY = Math.round(canvasH * 0.72);
  const gantryWorldDist = rawScroll + (playerScreenY - gantryY);

  // Marcos de Largada (0), Setor 1->2 (0.33 / 1/3), Meio (0.50), Setor 2->3 (0.66 / 2/3) e Chegada (1.0)
  const cp1A = resolvedTotal / 3;
  const cp1B = resolvedTotal * 0.33;
  const cpMid = resolvedTotal * 0.5;
  const cp2A = (resolvedTotal * 2) / 3;
  const cp2B = resolvedTotal * 0.66;

  if (
    Math.abs(gantryWorldDist) < GANTRY_EXCLUSION_ZONE_PX ||
    Math.abs(rawScroll) < GANTRY_EXCLUSION_ZONE_PX ||
    Math.abs(gantryWorldDist - cp1A) < GANTRY_EXCLUSION_ZONE_PX ||
    Math.abs(gantryWorldDist - cp1B) < GANTRY_EXCLUSION_ZONE_PX ||
    Math.abs(gantryWorldDist - cpMid) < GANTRY_EXCLUSION_ZONE_PX ||
    Math.abs(gantryWorldDist - cp2A) < GANTRY_EXCLUSION_ZONE_PX ||
    Math.abs(gantryWorldDist - cp2B) < GANTRY_EXCLUSION_ZONE_PX ||
    Math.abs(gantryWorldDist - resolvedTotal) < GANTRY_EXCLUSION_ZONE_PX ||
    Math.abs(rawScroll - cp1A) < GANTRY_EXCLUSION_ZONE_PX ||
    Math.abs(rawScroll - cp2A) < GANTRY_EXCLUSION_ZONE_PX ||
    Math.abs(rawScroll - resolvedTotal) < GANTRY_EXCLUSION_ZONE_PX
  ) {
    return true;
  }

  // Checkpoints periódicos do motor (a cada 2500px / 3000px / 5000px de distância de pista)
  const mod2500 = ((gantryWorldDist % 2500) + 2500) % 2500;
  if (mod2500 < GANTRY_EXCLUSION_ZONE_PX || 2500 - mod2500 < GANTRY_EXCLUSION_ZONE_PX) {
    return true;
  }
  const mod3000 = ((gantryWorldDist % 3000) + 3000) % 3000;
  if (mod3000 < GANTRY_EXCLUSION_ZONE_PX || 3000 - mod3000 < GANTRY_EXCLUSION_ZONE_PX) {
    return true;
  }

  return false;
}

interface OverpassSignTheme {
  leftLines: [string, string];
  rightLines: [string, string];
  bg: string;
  fg: string;
  border: string;
  accent: string;
  isNeon: boolean;
}

const SCRATCH_OVERPASS_THEME: OverpassSignTheme = {
  leftLines: ['APEX HWY', 'EXPRESS ↑'],
  rightLines: ['FAST LANE', 'EXIT 1.5KM ↗'],
  bg: '#064e3b',
  fg: '#f8fafc',
  border: '#e2e8f0',
  accent: '#facc15',
  isNeon: false,
};

function resolveBiomeOverpassTheme(profile: TrackProfile, indexSeed: number): OverpassSignTheme {
  const entry = TRACK_SCENERY_CONFIG[profile.id] ?? TRACK_SCENERY_CONFIG.DEFAULT;
  const bbs = entry.billboards;
  const bbLeft = bbs.length > 0 ? bbs[indexSeed % bbs.length] : null;
  const bbRight = bbs.length > 1 ? bbs[(indexSeed + 1) % bbs.length] : bbLeft;

  const isNeon =
    profile.ambientEffect === 'neon_rain' ||
    profile.ambientEffect === 'neon_night' ||
    profile.id === 'S11' ||
    profile.id === 'S12' ||
    profile.id === 'S25';

  SCRATCH_OVERPASS_THEME.leftLines[0] = bbLeft?.lines[0] ?? 'APEX HWY';
  SCRATCH_OVERPASS_THEME.leftLines[1] = bbLeft?.lines[1] ?? 'EXPRESS ↑';
  SCRATCH_OVERPASS_THEME.rightLines[0] = bbRight?.lines[0] ?? 'FAST LANE';
  SCRATCH_OVERPASS_THEME.rightLines[1] = bbRight?.lines[1] ?? 'EXIT 1.5KM ↗';
  SCRATCH_OVERPASS_THEME.accent = '#facc15';

  if (isNeon) {
    SCRATCH_OVERPASS_THEME.bg = '#090d1a';
    SCRATCH_OVERPASS_THEME.fg = '#00f5ff';
    SCRATCH_OVERPASS_THEME.border = '#ec4899';
    SCRATCH_OVERPASS_THEME.isNeon = true;
    return SCRATCH_OVERPASS_THEME;
  }

  const useBlueShield =
    profile.id === 'S03' ||
    profile.id === 'S10' ||
    profile.id === 'S15' ||
    profile.id === 'S22' ||
    profile.id === 'S24';

  SCRATCH_OVERPASS_THEME.bg = useBlueShield ? '#0f2d59' : '#064e3b';
  SCRATCH_OVERPASS_THEME.fg = '#f8fafc';
  SCRATCH_OVERPASS_THEME.border = '#e2e8f0';
  SCRATCH_OVERPASS_THEME.isNeon = false;
  return SCRATCH_OVERPASS_THEME;
}

function drawSingleGantryInstance(
  ctx: CanvasRenderingContext2D,
  state: OverpassRenderState,
  width: number,
  height: number,
  horizonY: number,
  gantryY: number,
  gantryIndex: number,
  alphaScale = 1
): void {
  if (gantryY < horizonY - 36 || gantryY > height + 48 || alphaScale <= 0.02) {
    return;
  }

  const sampleY = Math.max(horizonY, Math.min(height, gantryY));
  const roadBounds = state.sceneryBounds.getRoadBoundsAtY
    ? state.sceneryBounds.getRoadBoundsAtY(sampleY)
    : {
        roadLeftX: state.sceneryBounds.roadLeftX,
        roadRightX: state.sceneryBounds.roadRightX,
      };

  const roadL = Math.floor(roadBounds.roadLeftX);
  const roadR = Math.ceil(roadBounds.roadRightX);
  if (roadR - roadL < 40) return;

  const pillarW = 12;
  const pillarH = 22;
  const leftBaseX = Math.max(2, roadL - 22);
  const rightBaseX = Math.min(width - pillarW - 2, roadR + 10);
  const baseY = gantryY - Math.floor(pillarH * 0.5);

  const cx = width * 0.5;
  const cy = height * 0.5;
  const gantryHeightFactor = GANTRY_OVERHEAD_HEIGHT_FACTOR;

  const leftRoofX = Math.round(leftBaseX + (leftBaseX + pillarW * 0.5 - cx) * gantryHeightFactor);
  const rightRoofX = Math.round(rightBaseX + (rightBaseX + pillarW * 0.5 - cx) * gantryHeightFactor);
  const beamRoofY = Math.round(gantryY + (gantryY - cy) * gantryHeightFactor);

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (alphaScale < 0.999) {
    ctx.globalAlpha = alphaScale;
  }

  // 1. Sombra de contato local suave apenas sob as bases das colunas laterais (sem faixa horizontal dura cortando o asfalto)
  drawSoftFeatheredShadowEllipse(
    ctx,
    leftBaseX + pillarW * 0.5,
    baseY + pillarH * 0.5,
    pillarW * 0.9,
    pillarH * 0.65,
    SHADOW_DX,
    SHADOW_DY
  );
  drawSoftFeatheredShadowEllipse(
    ctx,
    rightBaseX + pillarW * 0.5,
    baseY + pillarH * 0.5,
    pillarW * 0.9,
    pillarH * 0.65,
    SHADOW_DX,
    SHADOW_DY
  );

  // 2. COLUNAS LATERAIS EXTRUDADAS EM 2.5D
  drawExtruded25DBox(
    ctx,
    leftBaseX,
    baseY,
    pillarW,
    pillarH,
    leftRoofX,
    beamRoofY - Math.floor(pillarH * 0.5),
    '#1e293b',
    '#334155',
    '#0f172a',
    false,
    '#facc15',
    '#1e293b',
    gantryIndex
  );
  drawExtruded25DBox(
    ctx,
    rightBaseX,
    baseY,
    pillarW,
    pillarH,
    rightRoofX,
    beamRoofY - Math.floor(pillarH * 0.5),
    '#1e293b',
    '#334155',
    '#0f172a',
    false,
    '#facc15',
    '#1e293b',
    gantryIndex + 1
  );

  for (let side = 0; side < 2; side++) {
    const rx = side === 0 ? leftRoofX : rightRoofX;
    const ry = beamRoofY - Math.floor(pillarH * 0.5);
    ctx.fillStyle = '#475569';
    traceChamferedRect(ctx, rx, ry, pillarW, pillarH, 2);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    ctx.stroke();

    const blinkOn = Math.floor(elapsedAnimSec * 3.5 + side) % 2 === 0;
    ctx.fillStyle = blinkOn ? '#ef4444' : '#7f1d1d';
    ctx.fillRect(rx + Math.floor(pillarW * 0.5) - 2, ry + 3, 4, 4);
  }

  // 3. TRELIÇA METÁLICA AÉREA CRUZANDO TODA A LARGURA DA PISTA
  const beamLeftX = leftRoofX + Math.floor(pillarW * 0.5);
  const beamRightX = rightRoofX + Math.floor(pillarW * 0.5);
  const beamW = Math.max(24, beamRightX - beamLeftX);
  const trussH = 14;
  const trussTopY = beamRoofY - Math.floor(trussH * 0.5);

  ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
  ctx.fillRect(beamLeftX, trussTopY, beamW, trussH);

  const bayW = 16;
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let bx = beamLeftX; bx < beamRightX; bx += bayW) {
    const nextX = Math.min(beamRightX, bx + bayW);
    ctx.moveTo(bx, trussTopY + 2);
    ctx.lineTo(nextX, trussTopY + trussH - 2);
    ctx.moveTo(bx, trussTopY + trussH - 2);
    ctx.lineTo(nextX, trussTopY + 2);
    ctx.moveTo(bx, trussTopY + 1);
    ctx.lineTo(bx, trussTopY + trussH - 1);
  }
  ctx.stroke();

  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(beamLeftX, trussTopY, beamW, 3);
  ctx.fillStyle = '#475569';
  ctx.fillRect(beamLeftX, trussTopY + trussH - 3, beamW, 3);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(beamLeftX, trussTopY + trussH, beamW, 2);

  // 4. DUAS PLACAS SUSPENSAS COERENTES COM O BIOMA (sem alocar array por frame)
  const theme = resolveBiomeOverpassTheme(state.profile, gantryIndex);
  const roadSpan = roadR - roadL;
  const signW = Math.max(54, Math.min(88, Math.floor(roadSpan * 0.36)));
  const signH = 22;
  const signY = trussTopY - 4;

  const leftSignX = Math.round(roadL + roadSpan * 0.27 - signW * 0.5);
  const rightSignX = Math.round(roadL + roadSpan * 0.73 - signW * 0.5);

  for (let i = 0; i < 2; i++) {
    const sgX = i === 0 ? leftSignX : rightSignX;
    const lines = i === 0 ? theme.leftLines : theme.rightLines;

    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(sgX + 8, signY - 2, 3, signH + 4);
    ctx.fillRect(sgX + signW - 11, signY - 2, 3, signH + 4);

    ctx.fillStyle = 'rgba(0, 0, 0, 0.30)';
    traceChamferedRect(ctx, sgX + 2, signY + 3, signW, signH, 3);
    ctx.fill();

    ctx.fillStyle = theme.bg;
    traceChamferedRect(ctx, sgX, signY, signW, signH, 3);
    ctx.fill();

    const borderActive = !theme.isNeon || Math.floor(elapsedAnimSec * 4 + i) % 2 === 0;
    ctx.strokeStyle = borderActive ? theme.border : theme.accent;
    ctx.lineWidth = 1.5;
    traceChamferedRect(ctx, sgX + 1, signY + 1, signW - 2, signH - 2, 2);
    ctx.stroke();

    ctx.fillStyle = theme.accent;
    ctx.fillRect(sgX + 5, signY + 3, signW - 10, 2);

    ctx.fillStyle = theme.fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 7px "Chakra Petch", monospace';
    ctx.fillText(lines[0], sgX + signW * 0.5, signY + 9, signW - 8);
    ctx.fillStyle = theme.isNeon ? theme.accent : '#fde047';
    ctx.font = 'bold 6px "Chakra Petch", monospace';
    ctx.fillText(lines[1], sgX + signW * 0.5, signY + 16, signW - 8);
  }

  ctx.restore();
}

/**
 * Renderiza a Camada Aérea de Pórticos/Passarelas e a Boca do Túnel que passam FISICAMENTE POR CIMA dos carros:
 * - Setor 1 e 2: pórtico principal a cada ~1600px de scrollY.
 * - Setor 2: Boca do Túnel entrando por cima no início e fim do trecho de túnel.
 * - Setor 3 (0.66 – 1.00: Reta Final): pórticos aéreos mais frequentes (adiciona pórtico intermediário defasado em +800px interpolado suavemente pelo peso do Setor 3).
 * - Anti-sobreposição: nunca desenha pórticos decorativos a menos de 620px (> 500px / ~150m) antes ou depois de qualquer CHECKPOINT ou entrada/saída de túnel.
 */
export function renderOverpasses(
  ctx: CanvasRenderingContext2D,
  state: OverpassRenderState
): void {
  const width = state.canvasW > 0 ? state.canvasW : state.sceneryBounds.width || 360;
  const height = state.canvasH > 0 ? state.canvasH : state.sceneryBounds.height || 640;
  const horizonY = state.horizonBottomY ?? 0;

  const rawScroll = Math.max(0, Number.isFinite(state.trackDistance) ? state.trackDistance : 0);
  const parallaxScroll = rawScroll * OVERPASS_PARALLAX_SPEED;
  const sector = computeTrackSectorProgress(rawScroll, state.totalTrackDistance);
  const landmark = computeJourneyLandmarkState(
    state.profile.id,
    state.profile.ambientEffect,
    rawScroll,
    state.totalTrackDistance,
    height
  );

  // Boca do Túnel entrando por cima (entrada e saída do trecho de túnel no Setor 2)
  drawTunnelPortalMouth(ctx, state, width, height, landmark.tunnelEntryScreenY, true);
  drawTunnelPortalMouth(ctx, state, width, height, landmark.tunnelExitScreenY, false);

  // Durante o interior fechado do túnel, suprime pórticos rodoviários abertos
  if (landmark.tunnelWeight > 0.04) {
    return;
  }

  // Pórtico principal a cada 1600px (pulado se cair na zona de exclusão de >= 500px de CHECKPOINT ou túnel)
  const cyclePosPrimary =
    (((parallaxScroll + 620) % OVERPASS_SPACING_PX) + OVERPASS_SPACING_PX) % OVERPASS_SPACING_PX;
  const gantryYPrimary = Math.round(cyclePosPrimary - 140);
  const gantryIdxPrimary = Math.max(0, Math.floor((parallaxScroll + 620) / OVERPASS_SPACING_PX));

  if (
    !isDecorativeGantryInExclusionZone(
      gantryYPrimary,
      rawScroll,
      state.totalTrackDistance,
      height,
      landmark,
      state.activeCheckpointScreenY
    )
  ) {
    drawSingleGantryInstance(
      ctx,
      state,
      width,
      height,
      horizonY,
      gantryYPrimary,
      gantryIdxPrimary,
      1
    );
  }

  // Setor 3 (0.66 – 1.00: Reta Final): Pórticos aéreos mais frequentes (+50% de frequência, defasado em 800px)
  if (sector.w3 > 0.05) {
    const cyclePosSecondary =
      (((parallaxScroll + 620 + OVERPASS_SPACING_PX * 0.5) % OVERPASS_SPACING_PX) +
        OVERPASS_SPACING_PX) %
      OVERPASS_SPACING_PX;
    const gantryYSecondary = Math.round(cyclePosSecondary - 140);
    const gantryIdxSecondary =
      Math.max(0, Math.floor((parallaxScroll + 620 + OVERPASS_SPACING_PX * 0.5) / OVERPASS_SPACING_PX)) + 1;

    if (
      !isDecorativeGantryInExclusionZone(
        gantryYSecondary,
        rawScroll,
        state.totalTrackDistance,
        height,
        landmark,
        state.activeCheckpointScreenY
      )
    ) {
      drawSingleGantryInstance(
        ctx,
        state,
        width,
        height,
        horizonY,
        gantryYSecondary,
        gantryIdxSecondary,
        sector.w3
      );
    }
  }
}


