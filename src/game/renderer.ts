import { getHiBitScenerySheet, getSprite } from './assetLoader';
import { heliCamera } from './camera';
import { getTrackProfile, TrackProfile } from './trackProfiles';
import {
  computeJourneyLandmarkState,
  computeTrackSectorProgress,
  renderBridgeStretchSurfaceAndGuardrails,
  renderOverpasses,
  renderScenery,
  renderTunnelStretchOverlayAndLights,
  SceneryBounds,
} from './trackScenery';
import {
  getAsphaltPatternCanvas,
  getMiamiSandPatternCanvas,
  getPlayerBrakeDriftVisualState,
  renderAmbientEffect,
  renderGroundProjectedLighting,
  renderSkidMarks,
  renderTrackEdgeVolumeAndWornPaint,
} from './visualEffects';

export const BRAKE_PULSE_ZOOM = 0.018;
export const BRAKE_PULSE_TIME = 0.18;
export const EXIT_PULSE_ZOOM = 0.015;
export const SPEED_LINES_MAX = 12;
export const SPEED_LINES_START_FRAC = 0.7;
export const SPEED_LINES_ALPHA = 0.16;
export const PERSPECTIVE_TAPER_MAX = 0.07;
export const PROP_PARALLAX_SCALE = 220;

const BRAKE_PULSE_COOLDOWN_SEC = 0.4;
const EXIT_PULSE_TIME = 0.4;
const CREST_PULSE_ZOOM = 0.012;
const CAMERA_MAX_ZOOM_OFFSET = 0.08;

/**
 * Paleta Pôr do Sol Tropical obrigatória para S05 Circuito Zona Sul (Rio de Janeiro),
 * garantindo que o fundo nunca fique preto noturno.
 */
export const S05_TROPICAL_SUNSET_PALETTE_OVERRIDE = {
  groundBase: '#4d3a2c',
  groundAccent: '#634a36',
  groundHighlight: '#856447',
  asphaltBase: '#2d292e',
  asphaltEdge: '#3b353d',
  curbPrimary: '#f97316',
  curbSecondary: '#fef3c7',
  laneMarker: '#fde68a',
  skyTop: '#c2410c',
  isNight: false,
} as const;

export function isS05ZonaSulTrack(trackId: number | string, profileId?: string): boolean {
  return profileId === 'S05' || trackId === 5 || trackId === '5' || trackId === 'S05';
}

export function isS01MiamiTrack(trackId: number | string, profileId?: string): boolean {
  return profileId === 'S01' || trackId === 1 || trackId === '1' || trackId === 'S01';
}

export function resolveS05TropicalSunsetPalette<
  T extends {
    groundBase: string;
    groundAccent: string;
    groundHighlight: string;
    asphaltBase?: string;
    isNight?: boolean;
  }
>(trackId: number | string, profileId: string | undefined, palette: T): T {
  if (!isS05ZonaSulTrack(trackId, profileId)) {
    return palette;
  }
  return {
    ...palette,
    groundBase: S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.groundBase,
    groundAccent: S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.groundAccent,
    groundHighlight: S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.groundHighlight,
    ...(palette.asphaltBase !== undefined
      ? { asphaltBase: S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.asphaltBase }
      : {}),
    isNight: false,
  };
}

// ==================== CAMADA 2 — SOMBRA PROJETADA NOS CARROS ====================

export interface VehicleShadowDescriptor {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
}

const NIGHT_OR_TUNNEL_AMBIENT_EFFECTS = new Set<string>([
  'night_headlights',
  'tunnel_dark',
  'neon_night',
  'neon_rain',
  'night_urban',
  'desert_night',
]);

export function isNightOrTunnelShadowBiome(ambientEffect: string): boolean {
  return NIGHT_OR_TUNNEL_AMBIENT_EFFECTS.has(ambientEffect);
}

/**
 * Desenha uma sombra projetada Hi-Bit suave sob o veículo (luz vinda do topo-esquerda):
 * - Dia/pôr do sol: opacidade base = 0.24, offsetX = +6, offsetY = +8 (bordas suaves em 2 passes em vez de círculos chapados)
 * - Noite/túnel: opacidade base = 0.18, offsetX = +3, offsetY = +4
 * - Dimensões: radiusX = width * 0.42, radiusY = height * 0.22, acompanhando a rotação (driftAngle) do carro.
 */
export function isRainyWetBiome(ambientEffect: string): boolean {
  return (
    ambientEffect === 'rain' ||
    ambientEffect === 'storm' ||
    ambientEffect === 'neon_rain'
  );
}

/**
 * Desenha uma sombra projetada Hi-Bit suave sob o veículo (luz vinda do topo-esquerda):
 * - Dia/pôr do sol: opacidade base = 0.24, offsetX = +6, offsetY = +8 no Setor 1,
 *   alongando suavemente nos Setores 2 e 3 (+8.5, +11.5) conforme o sol desce.
 * - Noite/túnel: opacidade base = 0.18, offsetX = +3, offsetY = +4
 * - Dimensões: radiusX = width * 0.42, radiusY = height * 0.22, acompanhando a rotação (driftAngle) do carro.
 */
export function renderVehicleProjectedShadow(
  ctx: CanvasRenderingContext2D,
  vehicle: VehicleShadowDescriptor,
  ambientEffect: string,
  sector2Weight = 0,
  sector3Weight = 0,
  visibleTopY = -120,
  visibleBottomY = 1200,
  roadSlopeNorm = 0
): void {
  // Culling rigoroso: não desenha sombras de veículos fora da área visível da tela
  const margin = Math.max(36, vehicle.height);
  if (vehicle.y + margin < visibleTopY || vehicle.y - margin > visibleBottomY) {
    return;
  }

  const isNightTunnel = isNightOrTunnelShadowBiome(ambientEffect);
  const lateSunStretch = isNightTunnel
    ? 0
    : Math.min(1, sector2Weight * 0.65 + sector3Weight * 1.0);
  const baseAlpha = isNightTunnel ? 0.18 : 0.24 + lateSunStretch * 0.03;
  const offsetX = isNightTunnel ? 3 : 6 + lateSunStretch * 2.6;
  const offsetY = (isNightTunnel ? 4 : 8 + lateSunStretch * 3.4) + roadSlopeNorm * 3.8;
  const radiusX = Math.max(4, vehicle.width * (0.42 + lateSunStretch * 0.04));
  const radiusY = Math.max(
    3,
    vehicle.height * (0.22 + lateSunStretch * 0.03) * (1 + roadSlopeNorm * 0.16)
  );
  const rotation = Number.isFinite(vehicle.rotation) ? (vehicle.rotation as number) : 0;

  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.translate(vehicle.x + offsetX, vehicle.y + offsetY);
  if (Math.abs(rotation) > 0.001) {
    ctx.rotate(rotation);
  }

  // Penumbra externa suave (borda esfumada Hi-Bit sem alocar radialGradient por frame)
  ctx.globalAlpha = baseAlpha * 0.45;
  ctx.beginPath();
  ctx.ellipse(0, 0, radiusX * 1.16, radiusY * 1.18, 0, 0, Math.PI * 2);
  ctx.fill();

  // Núcleo de contato suave sob o chassi
  ctx.globalAlpha = baseAlpha * 0.65;
  ctx.beginPath();
  ctx.ellipse(-0.6, -0.8, radiusX * 0.9, radiusY * 0.88, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Projeta no asfalto:
 * - Cones suaves de farol à frente dos carros (jogador e tráfego) em pistas noturnas, chuvosas ou dentro de túneis.
 * - Brilho avermelhado discreto das lanternas traseiras no asfalto (que se intensifica ao acionar FREIO / DRIFT
 *   e estica verticalmente no asfalto molhado com globalCompositeOperation = 'lighter').
 * Zero alocação de objetos por frame e culling rigoroso fora da tela.
 */
function renderVehiclesHeadlightConesAndTaillightGlow(
  ctx: CanvasRenderingContext2D,
  state: GameFrameRenderState,
  tunnelWeight: number,
  visibleTopY = -120,
  visibleBottomY = 1200
): void {
  const shadows = state.visibleVehicleShadows;
  if (!shadows || shadows.length === 0) return;

  const amb = state.profile.ambientEffect;
  const isNight = isNightOrTunnelShadowBiome(amb);
  const isWet = isRainyWetBiome(amb);
  const headlightFactor = isNight
    ? 1.0
    : isWet
    ? 0.78
    : tunnelWeight > 0.05
    ? Math.min(1, tunnelWeight * 1.15)
    : 0;

  const brakeDrift = getPlayerBrakeDriftVisualState();
  const isPlayerBrakingOrDrifting =
    !state.isMenuAttract && (brakeDrift.isBraking || brakeDrift.isDrifting);

  // Mesmo de dia seco, se o jogador acionar FREIO/DRIFT, projeta o reflexo vermelho das luzes de freio no asfalto
  if (headlightFactor <= 0.02 && !isPlayerBrakingOrDrifting && !isWet) {
    return;
  }

  const playerX = state.player.x;
  const playerY = state.player.y;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  for (let i = 0; i < shadows.length; i++) {
    const v = shadows[i];
    // Culling rigoroso: ignora veículos fora da tela (com margem para o cone do farol/lanterna)
    if (v.y + 110 < visibleTopY || v.y - 110 > visibleBottomY) {
      continue;
    }
    const dx = v.x - playerX;
    const dy = v.y - playerY;
    const isPlayerVehicle = dx * dx + dy * dy <= 900;

    const isNarrowMoto = v.width <= 16;
    const halfW = Math.max(6, v.width * 0.5);
    const halfH = Math.max(18, v.height * 0.5);
    const rot = Number.isFinite(v.rotation) ? (v.rotation as number) : 0;

    ctx.save();
    ctx.translate(v.x, v.y);
    if (Math.abs(rot) > 0.001) {
      ctx.rotate(rot);
    }

    // 1. Cones suaves de farol projetados à frente do veículo (noite, chuva ou túnel)
    if (headlightFactor > 0.02) {
      const coneAlpha = (isPlayerVehicle ? 0.14 : 0.095) * headlightFactor;
      const coneLength = isPlayerVehicle ? 86 : isNarrowMoto ? 52 : 64;
      const leftHeadX = isNarrowMoto ? 0 : -halfW * 0.52;
      const rightHeadX = isNarrowMoto ? 0 : halfW * 0.52;
      const headFrontY = -halfH + 3;

      // Cone amplo externo suave
      ctx.fillStyle = `rgba(254, 243, 199, ${coneAlpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(leftHeadX - 3, headFrontY);
      ctx.lineTo(leftHeadX - 18, headFrontY - coneLength);
      ctx.lineTo(leftHeadX + 11, headFrontY - coneLength);
      ctx.lineTo(leftHeadX + 3, headFrontY);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(rightHeadX - 3, headFrontY);
      ctx.lineTo(rightHeadX - 11, headFrontY - coneLength);
      ctx.lineTo(rightHeadX + 18, headFrontY - coneLength);
      ctx.lineTo(rightHeadX + 3, headFrontY);
      ctx.closePath();
      ctx.fill();

      // Núcleo quente próximo ao para-choque dianteiro
      const coreAlpha = coneAlpha * 1.35;
      ctx.fillStyle = `rgba(255, 251, 235, ${coreAlpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(leftHeadX, headFrontY - 14, 5.5, 14, 0, 0, Math.PI * 2);
      ctx.ellipse(rightHeadX, headFrontY - 14, 5.5, 14, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Brilho avermelhado das lanternas traseiras projetado no asfalto
    const activeBrakeBoost = isPlayerVehicle && isPlayerBrakingOrDrifting;
    const baseTailAlpha =
      headlightFactor > 0.02
        ? (isPlayerVehicle ? 0.18 : 0.13) * Math.max(0.55, headlightFactor)
        : activeBrakeBoost
        ? 0.24
        : 0;
    const tailAlpha = activeBrakeBoost
      ? Math.min(0.46, baseTailAlpha + 0.24)
      : baseTailAlpha;

    if (tailAlpha > 0.015) {
      const leftTailX = -halfW * 0.54;
      const rightTailX = halfW * 0.54;
      const tailRearY = halfH - 1;
      const wetStretchY = isWet ? 2.35 : 1.0;
      const brakeRadiusBoost = activeBrakeBoost ? 1.45 : 1.0;

      // Halo vermelho projetado no asfalto atrás do carro (estica verticalmente na chuva)
      ctx.fillStyle = activeBrakeBoost
        ? `rgba(255, 42, 42, ${tailAlpha.toFixed(3)})`
        : `rgba(239, 68, 68, ${tailAlpha.toFixed(3)})`;
      const glowRadiusX = 5.2 * brakeRadiusBoost;
      const glowRadiusY = 8.5 * brakeRadiusBoost * wetStretchY;
      const glowCenterY = tailRearY + glowRadiusY * 0.55;

      ctx.beginPath();
      ctx.ellipse(leftTailX, glowCenterY, glowRadiusX, glowRadiusY, 0, 0, Math.PI * 2);
      ctx.ellipse(rightTailX, glowCenterY, glowRadiusX, glowRadiusY, 0, 0, Math.PI * 2);
      ctx.fill();

      // Reflexo especular esticado verticalmente no asfalto molhado
      if (isWet) {
        const streakAlpha = tailAlpha * 0.62;
        ctx.fillStyle = `rgba(248, 113, 113, ${streakAlpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(
          leftTailX,
          tailRearY + glowRadiusY * 1.15,
          2.2 * brakeRadiusBoost,
          glowRadiusY * 0.95,
          0,
          0,
          Math.PI * 2
        );
        ctx.ellipse(
          rightTailX,
          tailRearY + glowRadiusY * 1.15,
          2.2 * brakeRadiusBoost,
          glowRadiusY * 0.95,
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    }

    ctx.restore();
  }

  ctx.restore();
}

// ==================== CAMADA 3 — ASFALTO VIVO (RENDERIZAÇÃO EM LOOP CONTÍNUO 2X HI-DPI) ====================

const ASPHALT_TILE_SIZE = 512;
const ASPHALT_HIDPI_SCALE = 2;
const hiDpiAsphaltCache = new Map<string, HTMLCanvasElement>();

export function resolveBiomeAsphaltKey(profile: TrackProfile, trackId?: number | string): string {
  return `${profile.id}|${profile.ambientEffect}|${String(trackId ?? '')}`;
}

/**
 * Gera e mantém em cache o offscreen canvas da textura do asfalto em resolução 2x (1024x1024 física para 512x512 lógica),
 * garantindo grão fino em alta definição sem custo por frame.
 */
function getHiDpiAsphaltPatternCanvas(biomeKey: string): HTMLCanvasElement {
  const existing = hiDpiAsphaltCache.get(biomeKey);
  if (existing) return existing;

  const basePattern = getAsphaltPatternCanvas(biomeKey);
  if (typeof document === 'undefined') {
    return basePattern;
  }

  const hiSize = ASPHALT_TILE_SIZE * ASPHALT_HIDPI_SCALE;
  const hiCanvas = document.createElement('canvas');
  hiCanvas.width = hiSize;
  hiCanvas.height = hiSize;
  const hCtx = hiCanvas.getContext('2d');
  if (!hCtx) {
    return basePattern;
  }

  hCtx.imageSmoothingEnabled = true;
  hCtx.imageSmoothingQuality = 'high';
  hCtx.drawImage(
    basePattern,
    0,
    0,
    basePattern.width,
    basePattern.height,
    0,
    0,
    hiSize,
    hiSize
  );

  // Micro-grão fino adicional em resolução 2x (1024x1024) para nitidez Retina
  for (let i = 0; i < 640; i++) {
    const gx = ((i * 197 + 31) * 17) % hiSize;
    const gy = ((i * 353 + 79) * 23) % hiSize;
    hCtx.fillStyle = (i & 1) === 0 ? 'rgba(255, 255, 255, 0.018)' : 'rgba(0, 0, 0, 0.024)';
    hCtx.fillRect(gx, gy, 1.5, 1.5);
  }

  hiDpiAsphaltCache.set(biomeKey, hiCanvas);
  return hiCanvas;
}

const CURB_WIDTH_PX = 8.5;
const CURB_STEP_Y = 18;

// Buffers estáticos pré-alocados (zero alocação de arrays ou objetos {x, y} por frame)
const MAX_ROAD_SAMPLES = 256;
const SCRATCH_SAMPLE_Y = new Float32Array(MAX_ROAD_SAMPLES);
const SCRATCH_SAMPLE_LX = new Float32Array(MAX_ROAD_SAMPLES);
const SCRATCH_SAMPLE_RX = new Float32Array(MAX_ROAD_SAMPLES);
const SCRATCH_SAMPLE_CX = new Float32Array(MAX_ROAD_SAMPLES);

// Objeto reutilizável para retorno de bounds quando consumido sequencialmente
const SCRATCH_SMOOTH_BOUNDS = { roadLeftX: 0, roadRightX: 0 };

/**
 * Normaliza a largura visual das 4 faixas para ~60% da largura lógica da tela
 * e aplica suavização vetorial contínua (filtro de 5 pontos em Y) em ponto flutuante
 * para eliminar 100% qualquer efeito de "escadinha" (degraus horizontais) nas curvas.
 */
function createSmoothCalibratedRoadBounds(
  rawBounds: SceneryBounds,
  canvasW: number,
  roadSlopeNorm = 0
): SceneryBounds {
  const safeW = Math.max(240, canvasW || rawBounds.width || 360);
  const safeH = Math.max(320, rawBounds.height || 640);
  const playerRefY = safeH * 0.72;
  const rawBaseW = Math.max(40, rawBounds.roadRightX - rawBounds.roadLeftX);
  const targetBaseRoadW = safeW * 0.6;
  const fallbackLeft = rawBounds.roadLeftX;
  const fallbackRight = rawBounds.roadRightX;
  const rawFn = rawBounds.getRoadBoundsAtY;
  const clampedSlopeNorm = Math.max(-1, Math.min(1, roadSlopeNorm));

  const getSmoothBoundsAtY = (y: number): { roadLeftX: number; roadRightX: number } => {
    let taperMult = 1;
    if (Math.abs(clampedSlopeNorm) > 0.005 && y < playerRefY) {
      const topT = Math.max(0, Math.min(1, (playerRefY - y) / Math.max(120, playerRefY)));
      const taperEase = topT * topT * (3 - 2 * topT);
      taperMult =
        clampedSlopeNorm > 0
          ? 1 - taperEase * clampedSlopeNorm * PERSPECTIVE_TAPER_MAX
          : 1 + taperEase * -clampedSlopeNorm * (PERSPECTIVE_TAPER_MAX * 0.42);
    }

    if (!rawFn) {
      const c0 = (fallbackLeft + fallbackRight) * 0.5;
      const halfW = targetBaseRoadW * 0.5 * taperMult;
      SCRATCH_SMOOTH_BOUNDS.roadLeftX = c0 - halfW;
      SCRATCH_SMOOTH_BOUNDS.roadRightX = c0 + halfW;
      return SCRATCH_SMOOTH_BOUNDS;
    }

    const bM2 = rawFn(y - 12);
    const cM2 = (bM2.roadLeftX + bM2.roadRightX) * 0.5;
    const bM1 = rawFn(y - 6);
    const cM1 = (bM1.roadLeftX + bM1.roadRightX) * 0.5;
    const b0 = rawFn(y);
    const b0L = b0.roadLeftX;
    const b0R = b0.roadRightX;
    const c0 = (b0L + b0R) * 0.5;
    const bP1 = rawFn(y + 6);
    const cP1 = (bP1.roadLeftX + bP1.roadRightX) * 0.5;
    const bP2 = rawFn(y + 12);
    const cP2 = (bP2.roadLeftX + bP2.roadRightX) * 0.5;

    const smoothCenter = 0.12 * cM2 + 0.24 * cM1 + 0.28 * c0 + 0.24 * cP1 + 0.12 * cP2;
    const w0 = Math.max(40, b0R - b0L);
    const narrowRatio = Math.max(0.72, Math.min(1.05, w0 / rawBaseW));
    const halfW = targetBaseRoadW * narrowRatio * 0.5 * taperMult;

    SCRATCH_SMOOTH_BOUNDS.roadLeftX = smoothCenter - halfW;
    SCRATCH_SMOOTH_BOUNDS.roadRightX = smoothCenter + halfW;
    return SCRATCH_SMOOTH_BOUNDS;
  };

  const midBounds = getSmoothBoundsAtY(safeH * 0.65);
  const midL = midBounds.roadLeftX;
  const midR = midBounds.roadRightX;
  return {
    width: safeW,
    height: rawBounds.height,
    roadLeftX: midL,
    roadRightX: midR,
    getRoadBoundsAtY: getSmoothBoundsAtY,
  };
}

/**
 * Preenche os buffers estáticos SCRATCH_SAMPLE_Y / LX / RX no intervalo [startY, endY]
 * com passo inteligente (CURB_STEP_Y = 18px) sem alocar nenhum array ou objeto por frame.
 */
function sampleRoadPolygonIntoScratch(
  startY: number,
  endY: number,
  sceneryBounds: SceneryBounds,
  stepY = CURB_STEP_Y
): number {
  let count = 0;
  const getBounds = sceneryBounds.getRoadBoundsAtY;
  const defL = sceneryBounds.roadLeftX;
  const defR = sceneryBounds.roadRightX;

  for (let y = startY; y <= endY && count < MAX_ROAD_SAMPLES; y += stepY) {
    const clampedY = Math.min(endY, y);
    if (getBounds) {
      const b = getBounds(clampedY);
      SCRATCH_SAMPLE_LX[count] = b.roadLeftX;
      SCRATCH_SAMPLE_RX[count] = b.roadRightX;
    } else {
      SCRATCH_SAMPLE_LX[count] = defL;
      SCRATCH_SAMPLE_RX[count] = defR;
    }
    SCRATCH_SAMPLE_Y[count] = clampedY;
    count++;
    if (clampedY === endY) break;
  }
  return count;
}

/**
 * Renderiza o tile do Asfalto Vivo (gerado em 2x 1024x1024) dentro do caminho vetorial contínuo da pista
 * (passo inteligente de 18px, zero alocação por frame), cobrindo toda a altura sem degraus.
 */
export function renderLivingAsphaltTexture(
  ctx: CanvasRenderingContext2D,
  profile: TrackProfile,
  trackId: number | string,
  scrollY: number,
  horizonBottomY: number,
  canvasH: number,
  sceneryBounds: SceneryBounds,
  alpha = 1,
  roadSlopeNorm = 0,
  logicalCanvasH = 640
): void {
  const patternCanvas = getHiDpiAsphaltPatternCanvas(resolveBiomeAsphaltKey(profile, trackId));
  const srcSize = patternCanvas.width || ASPHALT_TILE_SIZE;
  const offsetY = Math.floor(((scrollY % ASPHALT_TILE_SIZE) + ASPHALT_TILE_SIZE) % ASPHALT_TILE_SIZE);
  const startY = Math.floor(horizonBottomY);
  const endY = Math.ceil(canvasH + 48);
  if (endY <= startY) return;

  const sampleCount = sampleRoadPolygonIntoScratch(startY, endY, sceneryBounds, CURB_STEP_Y);
  if (sampleCount < 2) return;

  let minRoadLeftX = sceneryBounds.width;
  let maxRoadRightX = 0;
  for (let i = 0; i < sampleCount; i++) {
    const lx = SCRATCH_SAMPLE_LX[i];
    const rx = SCRATCH_SAMPLE_RX[i];
    if (lx < minRoadLeftX) minRoadLeftX = lx;
    if (rx > maxRoadRightX) maxRoadRightX = rx;
  }

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (alpha < 0.999) {
    ctx.globalAlpha = alpha;
  }

  const destLeftX = Math.floor(minRoadLeftX - 2);
  const destW = Math.max(16, Math.ceil(maxRoadRightX - destLeftX + 4));

  ctx.beginPath();
  ctx.moveTo(SCRATCH_SAMPLE_LX[0], SCRATCH_SAMPLE_Y[0]);
  for (let i = 1; i < sampleCount; i++) {
    ctx.lineTo(SCRATCH_SAMPLE_LX[i], SCRATCH_SAMPLE_Y[i]);
  }
  for (let i = sampleCount - 1; i >= 0; i--) {
    ctx.lineTo(SCRATCH_SAMPLE_RX[i], SCRATCH_SAMPLE_Y[i]);
  }
  ctx.closePath();
  ctx.clip();

  // Desenha o tile 2x em loop contínuo vertical com sobreposição de 2px para eliminar frestas de sub-pixel sob zoom
  for (let tileY = offsetY - ASPHALT_TILE_SIZE; tileY < endY; tileY += ASPHALT_TILE_SIZE) {
    if (tileY + ASPHALT_TILE_SIZE <= startY) continue;
    ctx.drawImage(
      patternCanvas,
      0,
      0,
      srcSize,
      srcSize,
      destLeftX,
      Math.floor(tileY) - 1,
      destW,
      ASPHALT_TILE_SIZE + 2
    );
  }

  // Sombreamento sutil de relevo 2.5D estritamente dentro do asfalto e abaixo do terço superior (zero alocação)
  const absSlope = Math.abs(roadSlopeNorm);
  if (absSlope > 0.04) {
    const shadeTopY = Math.max(startY, Math.ceil(logicalCanvasH * 0.34));
    const shadeSpanH = endY - shadeTopY;
    if (shadeSpanH > 24) {
      const bandH = Math.ceil(shadeSpanH / 3);
      const isClimb = roadSlopeNorm > 0;
      ctx.fillStyle = isClimb ? '#fff7ed' : '#0f172a';
      const maxBandAlpha = isClimb ? 0.055 : 0.048;
      for (let b = 0; b < 3; b++) {
        // Subida: mais luz na face inclinada média; Descida: sombra leve crescente na base sem escurecer o topo
        const bandWeight = isClimb ? 1 - b * 0.28 : 0.38 + b * 0.31;
        ctx.globalAlpha = alpha * absSlope * maxBandAlpha * bandWeight;
        ctx.fillRect(destLeftX, shadeTopY + b * bandH, destW, bandH + 1);
      }
      ctx.globalAlpha = alpha;
    }
  }

  ctx.restore();
}

/**
 * Desenha as faixas brancas tracejadas e a linha central amarela usando caminhos vetoriais contínuos
 * com passo de 16px–18px e buffers pré-alocados (zero alocação de arrays por frame).
 */
function renderAsphaltLaneMarkingsOverlay(
  ctx: CanvasRenderingContext2D,
  scrollY: number,
  horizonBottomY: number,
  canvasH: number,
  sceneryBounds: SceneryBounds,
  profile: TrackProfile,
  roadSlopeNorm = 0,
  logicalCanvasH = 640
): void {
  const scrollPx = scrollY;
  const dashPeriod = 52;
  const dashLen = 24;
  const dashOffset = ((scrollPx % dashPeriod) + dashPeriod) % dashPeriod;
  const isNeonNight =
    profile.ambientEffect === 'neon_rain' || profile.ambientEffect === 'neon_night';
  const laneStripeColor = isNeonNight ? '#38bdf8' : '#F4F6F8';
  const centerStripeColor = isNeonNight ? '#f472b6' : '#FFD166';
  const endY = canvasH + 36;
  const minY = Math.floor(horizonBottomY);
  const getBounds = sceneryBounds.getRoadBoundsAtY;
  const defL = sceneryBounds.roadLeftX;
  const defR = sceneryBounds.roadRightX;
  const refY = Math.max(180, logicalCanvasH * 0.72);
  const slopeK = Math.max(-1, Math.min(1, roadSlopeNorm)) * 0.24;
  const hasSlopeWarp = Math.abs(slopeK) > 0.004;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const startLoopY = hasSlopeWarp && slopeK > 0 ? dashOffset - dashPeriod * 5 : dashOffset - dashPeriod;
  for (let dy = startLoopY; dy < endY; dy += dashPeriod) {
    let rawY0 = dy;
    let rawY1 = dy + dashLen;
    if (hasSlopeWarp) {
      if (rawY0 < refY) {
        const d0 = refY - rawY0;
        const n0 = d0 / refY;
        rawY0 = slopeK > 0 ? refY - d0 / (1 + slopeK * n0) : refY - d0 * (1 + -slopeK * n0 * 0.5);
      }
      if (rawY1 < refY) {
        const d1 = refY - rawY1;
        const n1 = d1 / refY;
        rawY1 = slopeK > 0 ? refY - d1 / (1 + slopeK * n1) : refY - d1 * (1 + -slopeK * n1 * 0.5);
      }
    }
    const y0 = Math.max(minY, rawY0);
    const y1 = Math.min(endY, rawY1);
    if (y1 - y0 < 2) continue;
    const yMid = (y0 + y1) * 0.5;

    let b0L = defL;
    let b0R = defR;
    if (getBounds) {
      const b0 = getBounds(y0);
      b0L = b0.roadLeftX;
      b0R = b0.roadRightX;
    }
    let bMidL = defL;
    let bMidR = defR;
    if (getBounds) {
      const bMid = getBounds(yMid);
      bMidL = bMid.roadLeftX;
      bMidR = bMid.roadRightX;
    }
    let b1L = defL;
    let b1R = defR;
    if (getBounds) {
      const b1 = getBounds(y1);
      b1L = b1.roadLeftX;
      b1R = b1.roadRightX;
    }

    const fullW0 = b0R - b0L;
    const fullWMid = bMidR - bMidL;
    const fullW1 = b1R - b1L;
    if (fullW0 < 24 || fullWMid < 24 || fullW1 < 24) continue;

    const q0 = fullW0 * 0.25;
    const qMid = fullWMid * 0.25;
    const q1 = fullW1 * 0.25;
    const l0 = b0L + q0;
    const lMid = bMidL + qMid;
    const l1 = b1L + q1;
    const r0 = b0R - q0;
    const rMid = bMidR - qMid;
    const r1 = b1R - q1;
    const c0 = (b0L + b0R) * 0.5;
    const cMid = (bMidL + bMidR) * 0.5;
    const c1 = (b1L + b1R) * 0.5;

    const worldDashIdx = Math.floor((scrollPx - dy) / dashPeriod);
    const wearFactor = 0.88 + ((Math.abs(worldDashIdx * 37) % 19) / 19) * 0.06;

    // 1. Halo sutil de borda Hi-Bit acompanhando a curva real em sub-segmentos contínuos
    ctx.globalAlpha = wearFactor * 0.24;
    ctx.strokeStyle = laneStripeColor;
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.moveTo(l0, y0);
    ctx.lineTo(lMid, yMid);
    ctx.lineTo(l1, y1);
    ctx.moveTo(r0, y0);
    ctx.lineTo(rMid, yMid);
    ctx.lineTo(r1, y1);
    ctx.stroke();

    ctx.strokeStyle = centerStripeColor;
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.moveTo(c0, y0);
    ctx.lineTo(cMid, yMid);
    ctx.lineTo(c1, y1);
    ctx.stroke();

    // 2. Núcleo vetorial contínuo da pintura viária (#F4F6F8 e #FFD166)
    ctx.globalAlpha = wearFactor;
    ctx.strokeStyle = laneStripeColor;
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(l0, y0);
    ctx.lineTo(lMid, yMid);
    ctx.lineTo(l1, y1);
    ctx.moveTo(r0, y0);
    ctx.lineTo(rMid, yMid);
    ctx.lineTo(r1, y1);
    ctx.stroke();

    ctx.strokeStyle = centerStripeColor;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(c0, y0);
    ctx.lineTo(cMid, yMid);
    ctx.lineTo(c1, y1);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Desenha os meios-fios finos (~8.5px lógicos) usando polígonos conectados (quads ligando o topo de uma fatia
 * à base da próxima com passo de 18px e buffers pré-alocados) e aplica APENAS uma sombra de contato linear limpa e contínua
 * (`rgba(0, 0, 0, 0.22)`, largura `6px`) acompanhando o contorno interno do meio-fio.
 */
function renderContinuousCurbsAndContactShadow(
  ctx: CanvasRenderingContext2D,
  scrollY: number,
  startY: number,
  endY: number,
  canvasH: number,
  sceneryBounds: SceneryBounds,
  profile: TrackProfile,
  trackId: number | string
): void {
  if (endY <= startY) return;
  const isS01 = isS01MiamiTrack(trackId, profile.id);
  const isS05 = isS05ZonaSulTrack(trackId, profile.id);
  const isNeon =
    profile.ambientEffect === 'neon_rain' ||
    profile.ambientEffect === 'neon_night' ||
    profile.id === 'S11';

  const curbPrimary = isS01
    ? '#FF4D8D'
    : isS05
    ? S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.curbPrimary
    : isNeon
    ? '#ec4899'
    : '#dc2626';
  const curbSecondary = isS01
    ? '#00E5FF'
    : isS05
    ? S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.curbSecondary
    : isNeon
    ? '#22d3ee'
    : '#f8fafc';

  const curbW = CURB_WIDTH_PX;
  const sampleCount = sampleRoadPolygonIntoScratch(
    Math.floor(startY),
    Math.ceil(endY),
    sceneryBounds,
    CURB_STEP_Y
  );
  if (sampleCount < 2) return;

  ctx.save();

  // 1. Sombra de contato linear limpa e contínua (rgba(0, 0, 0, 0.22), largura 6px) acompanhando o contorno interno do meio-fio
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.moveTo(SCRATCH_SAMPLE_LX[0] + 3, SCRATCH_SAMPLE_Y[0]);
  for (let i = 1; i < sampleCount; i++) {
    ctx.lineTo(SCRATCH_SAMPLE_LX[i] + 3, SCRATCH_SAMPLE_Y[i]);
  }
  for (let i = 0; i < sampleCount; i++) {
    if (i === 0) ctx.moveTo(SCRATCH_SAMPLE_RX[0] - 3, SCRATCH_SAMPLE_Y[0]);
    else ctx.lineTo(SCRATCH_SAMPLE_RX[i] - 3, SCRATCH_SAMPLE_Y[i]);
  }
  ctx.stroke();

  // 2. Meios-fios finos (~8.5px) desenhados como quads conectados com sobreposição vertical de 1.8px (zero fresta de sub-pixel)
  for (let i = 0; i < sampleCount - 1; i++) {
    const y0 = SCRATCH_SAMPLE_Y[i];
    const y1 = SCRATCH_SAMPLE_Y[i + 1];
    const lx0 = SCRATCH_SAMPLE_LX[i];
    const lx1 = SCRATCH_SAMPLE_LX[i + 1];
    const rx0 = SCRATCH_SAMPLE_RX[i];
    const rx1 = SCRATCH_SAMPLE_RX[i + 1];

    const dySeg = Math.max(0.5, y1 - y0);
    const overlapRatio = (dySeg + 1.8) / dySeg;
    const y1Overlap = y0 + dySeg * overlapRatio;
    const lx1Overlap = lx0 + (lx1 - lx0) * overlapRatio;
    const rx1Overlap = rx0 + (rx1 - rx0) * overlapRatio;

    const midY = (y0 + y1) * 0.5;
    const worldBand = Math.floor((scrollY + (canvasH - midY) * 1.8) / 22);
    const isPrimary = (worldBand & 1) === 0;
    ctx.fillStyle = isPrimary ? curbPrimary : curbSecondary;

    ctx.beginPath();
    // Quad do meio-fio esquerdo com sobreposição anti-fresta
    ctx.moveTo(lx0 - curbW, y0);
    ctx.lineTo(lx0, y0);
    ctx.lineTo(lx1Overlap, y1Overlap);
    ctx.lineTo(lx1Overlap - curbW, y1Overlap);
    ctx.closePath();

    // Quad do meio-fio direito com sobreposição anti-fresta
    ctx.moveTo(rx0, y0);
    ctx.lineTo(rx0 + curbW, y0);
    ctx.lineTo(rx1Overlap + curbW, y1Overlap);
    ctx.lineTo(rx1Overlap, y1Overlap);
    ctx.closePath();
    ctx.fill();
  }

  // 3. Filete contínuo de brilho superior (1.2px) e aresta interna/externa limpa no meio-fio
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(SCRATCH_SAMPLE_LX[0] - curbW + 1.5, SCRATCH_SAMPLE_Y[0]);
  for (let i = 1; i < sampleCount; i++) {
    ctx.lineTo(SCRATCH_SAMPLE_LX[i] - curbW + 1.5, SCRATCH_SAMPLE_Y[i]);
  }
  ctx.moveTo(SCRATCH_SAMPLE_RX[0] + 1.5, SCRATCH_SAMPLE_Y[0]);
  for (let i = 1; i < sampleCount; i++) {
    ctx.lineTo(SCRATCH_SAMPLE_RX[i] + 1.5, SCRATCH_SAMPLE_Y[i]);
  }
  ctx.stroke();

  ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(SCRATCH_SAMPLE_LX[0], SCRATCH_SAMPLE_Y[0]);
  for (let i = 1; i < sampleCount; i++) {
    ctx.lineTo(SCRATCH_SAMPLE_LX[i], SCRATCH_SAMPLE_Y[i]);
  }
  ctx.moveTo(SCRATCH_SAMPLE_RX[0], SCRATCH_SAMPLE_Y[0]);
  for (let i = 1; i < sampleCount; i++) {
    ctx.lineTo(SCRATCH_SAMPLE_RX[i], SCRATCH_SAMPLE_Y[i]);
  }
  ctx.stroke();

  ctx.restore();
}

/**
 * Renderiza a textura orgânica de areia clara de Miami (#F3D59B / #E5C17B) pré-renderizada em offscreen canvas
 * sobre todo o acostamento/praia da pista S01, encostando exatamente na borda externa do meio-fio fino (CURB_WIDTH_PX)
 * com caminho vetorial contínuo de 18px e zero alocação por frame.
 */
function renderS01MiamiOrganicSandShoulders(
  ctx: CanvasRenderingContext2D,
  scrollY: number,
  horizonBottomY: number,
  canvasW: number,
  canvasH: number,
  sceneryBounds: SceneryBounds,
  overscanX: number,
  overscanY: number
): void {
  const sandTile = getMiamiSandPatternCanvas();
  const tileSize = sandTile.width || 512;
  const offsetY = Math.floor(((scrollY % tileSize) + tileSize) % tileSize);
  const startY = Math.floor(horizonBottomY);
  const endY = Math.ceil(canvasH + overscanY);
  if (endY <= startY) return;

  const curbW = CURB_WIDTH_PX;
  const sampleCount = sampleRoadPolygonIntoScratch(startY, endY, sceneryBounds, CURB_STEP_Y);
  if (sampleCount < 2) return;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Polígono composto contínuo cobrindo a margem esquerda (-overscanX..roadLeftX-curbW) e direita (roadRightX+curbW..canvasW+overscanX)
  ctx.beginPath();
  ctx.moveTo(-overscanX, startY);
  for (let i = 0; i < sampleCount; i++) {
    ctx.lineTo(SCRATCH_SAMPLE_LX[i] - curbW, SCRATCH_SAMPLE_Y[i]);
  }
  ctx.lineTo(-overscanX, endY);
  ctx.closePath();

  const rightLimitX = canvasW + overscanX;
  ctx.moveTo(SCRATCH_SAMPLE_RX[0] + curbW, startY);
  for (let i = 0; i < sampleCount; i++) {
    ctx.lineTo(SCRATCH_SAMPLE_RX[i] + curbW, SCRATCH_SAMPLE_Y[i]);
  }
  ctx.lineTo(rightLimitX, endY);
  ctx.lineTo(rightLimitX, startY);
  ctx.closePath();
  ctx.clip();

  // Desenha o tile 512x512 de areia orgânica em loop contínuo com sobreposição de 2px anti-fresta
  for (let tileY = offsetY - tileSize; tileY < endY; tileY += tileSize) {
    if (tileY + tileSize <= startY) continue;
    for (let tileX = -overscanX; tileX < rightLimitX; tileX += tileSize) {
      ctx.drawImage(
        sandTile,
        Math.floor(tileX) - 1,
        Math.floor(tileY) - 1,
        tileSize + 2,
        tileSize + 2
      );
    }
  }

  ctx.restore();
}

/**
 * Em pistas não-S01, cobre de forma vetorial contínua as margens externas até a borda exata do meio-fio fino (CURB_WIDTH_PX),
 * eliminando os blocos grossos em escadinha deixados pelo callback legado (zero alocação por frame).
 */
function renderContinuousNonS01Shoulders(
  ctx: CanvasRenderingContext2D,
  groundBaseColor: string,
  startY: number,
  endY: number,
  canvasW: number,
  sceneryBounds: SceneryBounds,
  overscanX: number,
  overscanY: number
): void {
  const sY = Math.floor(startY);
  const eY = Math.ceil(endY + overscanY);
  if (eY <= sY) return;

  const curbW = CURB_WIDTH_PX;
  const sampleCount = sampleRoadPolygonIntoScratch(sY, eY, sceneryBounds, CURB_STEP_Y);
  if (sampleCount < 2) return;

  ctx.save();
  ctx.fillStyle = groundBaseColor;
  ctx.beginPath();
  ctx.moveTo(-overscanX, sY);
  for (let i = 0; i < sampleCount; i++) {
    ctx.lineTo(SCRATCH_SAMPLE_LX[i] - curbW, SCRATCH_SAMPLE_Y[i]);
  }
  ctx.lineTo(-overscanX, eY);
  ctx.closePath();

  const rightLimitX = canvasW + overscanX;
  ctx.moveTo(SCRATCH_SAMPLE_RX[0] + curbW, sY);
  for (let i = 0; i < sampleCount; i++) {
    ctx.lineTo(SCRATCH_SAMPLE_RX[i] + curbW, SCRATCH_SAMPLE_Y[i]);
  }
  ctx.lineTo(rightLimitX, eY);
  ctx.lineTo(rightLimitX, sY);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Horizonte Hi-Bit limpo para a pista S01 (Miami — Ocean Drive '86) sem alocar gradientes por frame.
 */
function renderS01MiamiHiBitHorizon(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  horizonBottomY: number
): void {
  const h = Math.max(24, Math.ceil(horizonBottomY));
  ctx.save();

  // 1. Faixas suaves de céu ensolarado/pastel de Miami '86 (sem alocar createLinearGradient por frame)
  const h1 = Math.round(h * 0.38);
  const h2 = Math.round(h * 0.34);
  ctx.fillStyle = '#38BDF8';
  ctx.fillRect(0, 0, canvasW, h1);
  ctx.fillStyle = '#7DD3FC';
  ctx.fillRect(0, h1, canvasW, h2);
  ctx.fillStyle = '#FDBA74';
  ctx.fillRect(0, h1 + h2, canvasW, Math.max(1, h - h1 - h2));

  // 2. Sol tropical suave com círculos concêntricos translúcidos (sem alocar createRadialGradient por frame)
  const sunX = canvasW * 0.74;
  const sunY = h * 0.64;
  const sunR = Math.max(14, h * 0.34);
  ctx.fillStyle = 'rgba(244, 114, 182, 0.22)';
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunR * 1.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(254, 215, 170, 0.55)';
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunR * 1.15, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFBEB';
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunR * 0.62, 0, Math.PI * 2);
  ctx.fill();

  // 3. Faixa distante de oceano turquesa no horizonte direito
  ctx.fillStyle = '#0EA5E9';
  ctx.fillRect(canvasW * 0.52, h - 5, canvasW * 0.48, 5);
  ctx.fillStyle = '#22D3EE';
  ctx.fillRect(canvasW * 0.52, h - 2.2, canvasW * 0.48, 2.2);

  // 4. Camada distante de prédios Art Déco (silhueta vetorial suave em tom lavanda/pastel)
  const farBuildings = [
    { x: 0.02, w: 0.08, bh: 0.42, spire: true },
    { x: 0.11, w: 0.09, bh: 0.54, spire: false },
    { x: 0.21, w: 0.07, bh: 0.38, spire: true },
    { x: 0.29, w: 0.11, bh: 0.58, spire: true },
    { x: 0.41, w: 0.08, bh: 0.45, spire: false },
    { x: 0.50, w: 0.07, bh: 0.34, spire: false },
  ];
  ctx.fillStyle = '#64748B';
  ctx.globalAlpha = 0.42;
  for (let i = 0; i < farBuildings.length; i++) {
    const b = farBuildings[i];
    const bx = b.x * canvasW;
    const bw = b.w * canvasW;
    const bh = b.bh * h;
    const by = h - bh;
    ctx.fillRect(bx, by, bw, bh);
    if (b.spire) {
      ctx.fillRect(bx + bw * 0.2, by - 4, bw * 0.6, 4);
      ctx.fillRect(bx + bw * 0.46, by - 9, 1.5, 5);
    }
  }
  ctx.globalAlpha = 1;

  // 5. Silhueta vetorial principal de hotéis Art Déco de Ocean Drive (escalonados com filetes neon pastel)
  const nearBuildings = [
    { x: 0.0, w: 0.075, bh: 0.36, accent: '#FF4D8D' },
    { x: 0.08, w: 0.085, bh: 0.48, accent: '#00E5FF' },
    { x: 0.17, w: 0.075, bh: 0.33, accent: '#FFD166' },
    { x: 0.25, w: 0.095, bh: 0.52, accent: '#FF4D8D' },
    { x: 0.35, w: 0.08, bh: 0.40, accent: '#00E5FF' },
    { x: 0.44, w: 0.075, bh: 0.30, accent: '#FF4D8D' },
  ];
  for (let i = 0; i < nearBuildings.length; i++) {
    const b = nearBuildings[i];
    const bx = b.x * canvasW;
    const bw = b.w * canvasW;
    const bh = b.bh * h;
    const by = h - bh;

    // Corpo vetorial Art Déco com topo escalonado
    ctx.fillStyle = '#334155';
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillRect(bx + bw * 0.16, by - 3.5, bw * 0.68, 3.5);
    ctx.fillRect(bx + bw * 0.34, by - 6.5, bw * 0.32, 3);

    // Filete vertical e friso superior Art Déco (#FF4D8D / #00E5FF)
    ctx.fillStyle = b.accent;
    ctx.fillRect(bx + 1.5, by + 1.5, bw - 3, 1.4);
    ctx.fillRect(bx + bw * 0.47, by - 3, 1.6, bh + 1);
  }

  // 6. Silhueta vetorial nítida de palmeiras de Miami ao longo da linha do horizonte
  const palmPositions = [0.06, 0.15, 0.24, 0.34, 0.43, 0.53, 0.62, 0.84, 0.93];
  for (let i = 0; i < palmPositions.length; i++) {
    const px = palmPositions[i] * canvasW;
    const py = h;
    const trunkH = 12 + (i % 3) * 3;
    const lean = (i % 2 === 0 ? 1 : -1) * 2.5;
    const crownX = px + lean;
    const crownY = py - trunkH;

    // Tronco curvo vetorial
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.quadraticCurveTo(px + lean * 0.5, py - trunkH * 0.55, crownX, crownY);
    ctx.stroke();

    // Folhas vetoriais arqueadas da copa da palmeira
    ctx.lineWidth = 1.3;
    const frondAngles = [-2.5, -1.9, -1.2, -0.5, 0.15, 0.75];
    for (let f = 0; f < frondAngles.length; f++) {
      const ang = frondAngles[f];
      const fx = crownX + Math.cos(ang) * 7.5;
      const fy = crownY + Math.sin(ang) * 4.5 + 1.8;
      ctx.beginPath();
      ctx.moveTo(crownX, crownY);
      ctx.quadraticCurveTo(
        crownX + Math.cos(ang) * 4.2,
        crownY + Math.sin(ang) * 2.2 - 2.2,
        fx,
        fy
      );
      ctx.stroke();
    }
  }

  // Linha de acabamento limpa na base do horizonte
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.fillRect(0, h - 1, canvasW, 1);

  ctx.restore();
}

export interface GameFrameRenderState {
  phase: string;
  isMenuAttract?: boolean;
  trackId: number | string;
  profile: TrackProfile;
  canvasW: number;
  canvasH: number;
  horizonTopY: number;
  horizonBottomY: number;
  groundBaseColor: string;
  shakeTrauma: number;
  shakeDirX: number;
  shakeDirY: number;
  explosionShakeOffset: { x: number; y: number };
  cameraZoom: number;
  cameraOffsetX: number;
  trackDistance: number;
  totalTrackDistance?: number;
  speed?: number;
  maxSpeed?: number;
  actMaxSpeed?: number;
  roadSlope?: number;
  roadSlopeMaxGrade?: number;
  playerX?: number;
  playerY?: number;
  policeActive?: boolean;
  heatLevel?: number;
  player: {
    x: number;
    y: number;
    z?: number;
    speedKmh: number;
    driftAngle?: number;
    nosActive?: boolean;
    crashTimer?: number;
    invulnTimer?: number;
  };
  sceneryBounds: SceneryBounds;
  visibleVehicleShadows?: VehicleShadowDescriptor[];
  // Callbacks das etapas de desenho do mundo desacopladas do loop de engine.ts:
  renderTitleScreen: (ctx: CanvasRenderingContext2D) => void;
  renderHorizon: (ctx: CanvasRenderingContext2D) => void;
  renderBaseGroundAndAsphalt: (ctx: CanvasRenderingContext2D) => void;
  renderLegacyNpcSkidMarks: (ctx: CanvasRenderingContext2D) => void;
  renderPreVehicleGroundDetails: (ctx: CanvasRenderingContext2D) => void;
  renderVehiclesAndObstacles: (ctx: CanvasRenderingContext2D) => void;
  renderParticlesSparksAndOverheads: (ctx: CanvasRenderingContext2D) => void;
  renderWeatherAtmosphere: (ctx: CanvasRenderingContext2D) => void;
  renderHelicopterSpotlightLayer?: (ctx: CanvasRenderingContext2D) => void;
  renderScreenSpaceCanvasOverlays: (ctx: CanvasRenderingContext2D) => void;
}

// ==================== ATTRACT MODE ATRELADO AO MOTOR REAL ====================

const ATTRACT_PROFILE_IDS = ['S01', 'S04', 'S05', 'S11'] as const;
const ATTRACT_CYCLE_DURATION_SEC = 10;
const ATTRACT_CRUISE_SPEED_KMH = 210;

interface AttractBiomeVisualPalette {
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  silhouetteFar: string;
  silhouetteNear: string;
  groundBase: string;
  groundAccent: string;
  groundHighlight: string;
  asphaltBase: string;
  asphaltEdge: string;
  curbPrimary: string;
  curbSecondary: string;
  laneMarker: string;
}

const ATTRACT_BIOME_PALETTES: Record<string, AttractBiomeVisualPalette> = {
  S01: {
    skyTop: '#38BDF8',
    skyMid: '#7DD3FC',
    skyBottom: '#FDBA74',
    silhouetteFar: '#64748B',
    silhouetteNear: '#334155',
    groundBase: '#F3D59B',
    groundAccent: '#E5C17B',
    groundHighlight: '#F8E3B4',
    asphaltBase: '#343842',
    asphaltEdge: '#3E434F',
    curbPrimary: '#FF4D8D',
    curbSecondary: '#00E5FF',
    laneMarker: '#FFD166',
  },
  S04: {
    skyTop: '#0c4a6e',
    skyMid: '#0284c7',
    skyBottom: '#bae6fd',
    silhouetteFar: '#1e3a2f',
    silhouetteNear: '#132820',
    groundBase: '#28452e',
    groundAccent: '#1f3624',
    groundHighlight: '#385e3f',
    asphaltBase: '#262b30',
    asphaltEdge: '#353c42',
    curbPrimary: '#d97706',
    curbSecondary: '#f8fafc',
    laneMarker: '#fef08a',
  },
  S05: {
    skyTop: '#7c2d12',
    skyMid: '#c2410c',
    skyBottom: '#fb923c',
    silhouetteFar: '#3b1d2e',
    silhouetteNear: '#23131d',
    groundBase: S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.groundBase,
    groundAccent: S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.groundAccent,
    groundHighlight: S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.groundHighlight,
    asphaltBase: S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.asphaltBase,
    asphaltEdge: S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.asphaltEdge,
    curbPrimary: S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.curbPrimary,
    curbSecondary: S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.curbSecondary,
    laneMarker: S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.laneMarker,
  },
  S11: {
    skyTop: '#060713',
    skyMid: '#0f172a',
    skyBottom: '#1e1b4b',
    silhouetteFar: '#111827',
    silhouetteNear: '#090d16',
    groundBase: '#111521',
    groundAccent: '#181e2e',
    groundHighlight: '#232c42',
    asphaltBase: '#161923',
    asphaltEdge: '#222738',
    curbPrimary: '#ec4899',
    curbSecondary: '#22d3ee',
    laneMarker: '#38bdf8',
  },
};

let attractElapsedSec = 0;
let attractScrollDistance = 0;

function computeAttractRoadBoundsAtY(
  y: number,
  canvasW: number,
  scrollDistance: number,
  profile: TrackProfile
): { leftX: number; rightX: number; center: number; roadWidthPx: number } {
  const baseRoadW = canvasW * 0.6 * profile.roadWidth;
  const worldY = scrollDistance - y * 1.65;
  const curveAmp = (16 + profile.curveIntensity * 32) * Math.min(1, canvasW / 420);
  const curveOffset =
    Math.sin(worldY * 0.0028) * curveAmp +
    Math.cos(worldY * 0.0013) * (curveAmp * 0.45);
  const center = canvasW * 0.5 + curveOffset;
  const halfW = baseRoadW * 0.5;
  return {
    leftX: center - halfW,
    rightX: center + halfW,
    center,
    roadWidthPx: baseRoadW,
  };
}

function renderAttractHorizon(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  horizonBottomY: number,
  palette: AttractBiomeVisualPalette
): void {
  const hBand1 = Math.max(12, Math.round(horizonBottomY * 0.42));
  const hBand2 = Math.max(12, Math.round(horizonBottomY * 0.34));
  ctx.fillStyle = palette.skyTop;
  ctx.fillRect(0, 0, canvasW, hBand1);
  ctx.fillStyle = palette.skyMid;
  ctx.fillRect(0, hBand1, canvasW, hBand2);
  ctx.fillStyle = palette.skyBottom;
  ctx.fillRect(0, hBand1 + hBand2, canvasW, Math.max(2, horizonBottomY - (hBand1 + hBand2)));

  ctx.fillStyle = palette.silhouetteFar;
  for (let x = 0; x < canvasW; x += 28) {
    const peakH = 8 + ((x * 17) % 14);
    ctx.fillRect(x, horizonBottomY - peakH, 30, peakH);
  }
  ctx.fillStyle = palette.silhouetteNear;
  ctx.fillRect(0, horizonBottomY - 3, canvasW, 3);
}

function renderAttractGroundAndCurbs(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  horizonBottomY: number,
  scrollDistance: number,
  profile: TrackProfile,
  palette: AttractBiomeVisualPalette
): void {
  // Base contínua do terreno lateral sem círculos/ovais artificiais e sem blocos em escadinha
  ctx.fillStyle = palette.groundBase;
  ctx.fillRect(0, horizonBottomY, canvasW, Math.max(0, canvasH - horizonBottomY));

  const stepY = CURB_STEP_Y;
  let count = 0;
  for (let y = horizonBottomY; y <= canvasH && count < MAX_ROAD_SAMPLES; y += stepY) {
    const clampedY = Math.min(canvasH, y);
    const b = computeAttractRoadBoundsAtY(clampedY, canvasW, scrollDistance, profile);
    SCRATCH_SAMPLE_LX[count] = b.leftX;
    SCRATCH_SAMPLE_RX[count] = b.rightX;
    SCRATCH_SAMPLE_Y[count] = clampedY;
    count++;
    if (clampedY === canvasH) break;
  }
  if (count < 2) return;

  ctx.fillStyle = palette.asphaltBase;
  ctx.beginPath();
  ctx.moveTo(SCRATCH_SAMPLE_LX[0], SCRATCH_SAMPLE_Y[0]);
  for (let i = 1; i < count; i++) {
    ctx.lineTo(SCRATCH_SAMPLE_LX[i], SCRATCH_SAMPLE_Y[i]);
  }
  for (let i = count - 1; i >= 0; i--) {
    ctx.lineTo(SCRATCH_SAMPLE_RX[i], SCRATCH_SAMPLE_Y[i]);
  }
  ctx.closePath();
  ctx.fill();
}

/**
 * Garante que o carro do Attract Mode esteja sempre 100% visível (sem piscar por invulnTimer ou sumir por crashTimer).
 */
function renderAttractPlayerGuaranteed(
  ctx: CanvasRenderingContext2D,
  baseState: GameFrameRenderState,
  x: number,
  y: number,
  driftAngle: number
): void {
  // Fluxo estritamente exclusivo: nunca desenha o carro 16-bit se o sprite Hi-Bit estiver ativo/pronto
  if (getReadyHiBitPlayerSprite()) {
    return;
  }
  baseState.player.crashTimer = 0;
  baseState.player.invulnTimer = 0;
  baseState.player.z = 0;
  baseState.player.x = x;
  baseState.player.y = y;
  baseState.player.driftAngle = driftAngle;
  baseState.renderVehiclesAndObstacles(ctx);
}

/**
 * Renderiza o Attract Mode da tela inicial usando o próprio pipeline de 8 camadas (`renderGameFrame`)
 * com estado leve de demonstração (`isMenuAttract: true`).
 */
function dispatchMenuAttractFrame(
  ctx: CanvasRenderingContext2D,
  baseState: GameFrameRenderState,
  dt: number
): void {
  const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 1 / 60;
  attractElapsedSec += safeDt;
  // Velocidade constante e agradável de cruzeiro (~210 km/h)
  attractScrollDistance += 265 * safeDt;

  const cycleIdx =
    Math.floor(attractElapsedSec / ATTRACT_CYCLE_DURATION_SEC) % ATTRACT_PROFILE_IDS.length;
  const profileId = ATTRACT_PROFILE_IDS[cycleIdx];
  const attractProfile = getTrackProfile(profileId);
  const rawPalette = ATTRACT_BIOME_PALETTES[profileId] ?? ATTRACT_BIOME_PALETTES.S01;
  const palette = resolveS05TropicalSunsetPalette(profileId, attractProfile.id, rawPalette);

  const horizonBottomY = 0;
  // Posição cravada em y = canvasHeight * 0.54 (bem no meio entre o logo APEX '96 e o botão JOGAR)
  const playerY = Math.round(baseState.canvasH * 0.54);
  const roadAtPlayer = computeAttractRoadBoundsAtY(
    playerY,
    baseState.canvasW,
    attractScrollDistance,
    attractProfile
  );

  // Piloto automático cruzando suavemente a pista (mudando de faixa devagar com seno suave)
  const laneSwingAmplitude = roadAtPlayer.roadWidthPx * 0.25;
  const wavePhase = attractElapsedSec * 0.82;
  const autopilotX = Math.round(roadAtPlayer.center + Math.sin(wavePhase) * laneSwingAmplitude);
  const autopilotDriftAngle = Math.cos(wavePhase) * 0.14;

  // Mantém o estado do jogador limpo e 100% visível todos os frames
  baseState.player.x = autopilotX;
  baseState.player.y = playerY;
  baseState.player.z = 0;
  baseState.player.crashTimer = 0;
  baseState.player.invulnTimer = 0;
  baseState.player.speedKmh = ATTRACT_CRUISE_SPEED_KMH;
  baseState.player.driftAngle = autopilotDriftAngle;
  baseState.player.nosActive = false;

  // No Attract Mode, a câmera aérea fica fixa em zoom 1.0, offsetX 0 e sem holofote policial
  heliCamera.update(safeDt, {
    speed: ATTRACT_CRUISE_SPEED_KMH,
    maxSpeed: 320,
    playerX: autopilotX,
    playerY,
    canvasWidth: baseState.canvasW,
    canvasHeight: baseState.canvasH,
    policeActive: false,
    heatLevel: 0,
    isMenuAttract: true,
  });

  const attractSceneryBounds: SceneryBounds = {
    width: baseState.canvasW,
    height: baseState.canvasH,
    roadLeftX: roadAtPlayer.leftX,
    roadRightX: roadAtPlayer.rightX,
    getRoadBoundsAtY: (y: number) => {
      const b = computeAttractRoadBoundsAtY(
        y,
        baseState.canvasW,
        attractScrollDistance,
        attractProfile
      );
      return { roadLeftX: b.leftX, roadRightX: b.rightX };
    },
  };

  // Fade suave de transição a cada 10s entre os 4 perfis reais (S01, S04, S05, S11)
  const cycleLocalTime = attractElapsedSec % ATTRACT_CYCLE_DURATION_SEC;
  const fadeWindowSec = 0.55;
  let transitionFadeAlpha = 0;
  if (cycleLocalTime < fadeWindowSec) {
    transitionFadeAlpha = (1 - cycleLocalTime / fadeWindowSec) * 0.68;
  } else if (cycleLocalTime > ATTRACT_CYCLE_DURATION_SEC - fadeWindowSec) {
    transitionFadeAlpha =
      ((cycleLocalTime - (ATTRACT_CYCLE_DURATION_SEC - fadeWindowSec)) / fadeWindowSec) * 0.68;
  }

  const attractHiBitSprite = getReadyHiBitPlayerSprite();
  if (attractHiBitSprite) {
    computeHiBitPlayerDrawSize(attractHiBitSprite, 60, 26, 36, SCRATCH_ATTRACT_PLAYER_SIZE);
  } else {
    SCRATCH_ATTRACT_PLAYER_SIZE.w = 30;
    SCRATCH_ATTRACT_PLAYER_SIZE.h = 58;
  }
  SCRATCH_ATTRACT_SHADOW_DESC.x = autopilotX;
  SCRATCH_ATTRACT_SHADOW_DESC.y = playerY;
  SCRATCH_ATTRACT_SHADOW_DESC.width = SCRATCH_ATTRACT_PLAYER_SIZE.w;
  SCRATCH_ATTRACT_SHADOW_DESC.height = SCRATCH_ATTRACT_PLAYER_SIZE.h;
  SCRATCH_ATTRACT_SHADOW_DESC.rotation = autopilotDriftAngle;

  const attractState: GameFrameRenderState = {
    ...baseState,
    phase: 'attract',
    isMenuAttract: true,
    trackId: attractProfile.id,
    profile: attractProfile,
    horizonBottomY,
    groundBaseColor: palette.groundBase,
    shakeTrauma: 0,
    explosionShakeOffset: SCRATCH_ZERO_SHAKE,
    cameraZoom: 1,
    cameraOffsetX: 0,
    trackDistance: attractScrollDistance,
    speed: ATTRACT_CRUISE_SPEED_KMH,
    maxSpeed: 320,
    playerX: autopilotX,
    playerY,
    policeActive: false,
    heatLevel: 0,
    sceneryBounds: attractSceneryBounds,
    visibleVehicleShadows: SCRATCH_ATTRACT_SHADOW_LIST,
    renderHorizon: (c) => {
      renderAttractHorizon(c, baseState.canvasW, horizonBottomY, palette);
    },
    renderBaseGroundAndAsphalt: (c) => {
      renderAttractGroundAndCurbs(
        c,
        baseState.canvasW,
        baseState.canvasH,
        horizonBottomY,
        attractScrollDistance,
        attractProfile,
        palette
      );
    },
    renderLegacyNpcSkidMarks: () => {},
    renderPreVehicleGroundDetails: () => {},
    renderVehiclesAndObstacles: (c) => {
      renderAttractPlayerGuaranteed(c, baseState, autopilotX, playerY, autopilotDriftAngle);
    },
    renderParticlesSparksAndOverheads: () => {},
    renderWeatherAtmosphere: () => {},
    renderHelicopterSpotlightLayer: undefined,
    renderScreenSpaceCanvasOverlays: (c) => {
      if (transitionFadeAlpha > 0.01) {
        c.save();
        c.fillStyle = `rgba(6, 9, 14, ${transitionFadeAlpha.toFixed(3)})`;
        c.fillRect(0, 0, baseState.canvasW, baseState.canvasH);
        c.restore();
      }
    },
  };

  renderGameFrame(ctx, attractState, safeDt);
}

/**
 * Calcula o recorte (bounding box apertado da lataria) do sprite Hi-Bit do carro do jogador uma única vez,
 * para centralizar perfeitamente na hitbox do veículo sem margens vazias (zero alocação por frame).
 */
let cachedPlayerCarCropBounds: { sx: number; sy: number; sw: number; sh: number } | null = null;
let cachedPlayerCarImgRef: HTMLImageElement | null = null;
const SCRATCH_FALLBACK_CROP_BOUNDS = { sx: 0, sy: 0, sw: 1, sh: 1 };
const SCRATCH_ATTRACT_PLAYER_SIZE = { w: 30, h: 58 };
const SCRATCH_ZERO_SHAKE = { x: 0, y: 0 };
const SCRATCH_ATTRACT_SHADOW_DESC: VehicleShadowDescriptor = {
  x: 0,
  y: 0,
  width: 30,
  height: 58,
  rotation: 0,
};
const SCRATCH_ATTRACT_SHADOW_LIST: VehicleShadowDescriptor[] = [SCRATCH_ATTRACT_SHADOW_DESC];

/**
 * Retorna o sprite Hi-Bit do jogador somente quando já estiver carregado e pronto para desenho.
 */
export function getReadyHiBitPlayerSprite(): HTMLImageElement | null {
  const sprite = getSprite('player_car_hibit');
  if (!sprite || !sprite.complete) return null;
  const w = sprite.naturalWidth || sprite.width;
  const h = sprite.naturalHeight || sprite.height;
  return w > 0 && h > 0 ? sprite : null;
}

export function getHiBitPlayerCropBounds(
  img: HTMLImageElement
): { sx: number; sy: number; sw: number; sh: number } {
  const w = img.width || img.naturalWidth;
  const h = img.height || img.naturalHeight;
  if (cachedPlayerCarCropBounds && cachedPlayerCarImgRef === img) {
    return cachedPlayerCarCropBounds;
  }
  if (typeof document === 'undefined' || w <= 0 || h <= 0) {
    SCRATCH_FALLBACK_CROP_BOUNDS.sx = 0;
    SCRATCH_FALLBACK_CROP_BOUNDS.sy = 0;
    SCRATCH_FALLBACK_CROP_BOUNDS.sw = Math.max(1, w);
    SCRATCH_FALLBACK_CROP_BOUNDS.sh = Math.max(1, h);
    return SCRATCH_FALLBACK_CROP_BOUNDS;
  }
  try {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const cCtx = c.getContext('2d');
    if (!cCtx) {
      SCRATCH_FALLBACK_CROP_BOUNDS.sx = 0;
      SCRATCH_FALLBACK_CROP_BOUNDS.sy = 0;
      SCRATCH_FALLBACK_CROP_BOUNDS.sw = w;
      SCRATCH_FALLBACK_CROP_BOUNDS.sh = h;
      return SCRATCH_FALLBACK_CROP_BOUNDS;
    }
    cCtx.drawImage(img, 0, 0, w, h);
    const data = cCtx.getImageData(0, 0, w, h).data;
    let minX = w;
    let minY = h;
    let maxX = 0;
    let maxY = 0;
    for (let y = 0; y < h; y += 2) {
      const row = y * w;
      for (let x = 0; x < w; x += 2) {
        const a = data[(row + x) * 4 + 3];
        if (a > 24) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX > minX && maxY > minY) {
      const pad = 4;
      const sx = Math.max(0, minX - pad);
      const sy = Math.max(0, minY - pad);
      const sw = Math.min(w - sx, maxX - minX + pad * 2);
      const sh = Math.min(h - sy, maxY - minY + pad * 2);
      cachedPlayerCarCropBounds = { sx, sy, sw, sh };
      cachedPlayerCarImgRef = img;
      return cachedPlayerCarCropBounds;
    }
  } catch {
    // Fallback para a imagem inteira
  }
  cachedPlayerCarCropBounds = { sx: 0, sy: 0, sw: w, sh: h };
  cachedPlayerCarImgRef = img;
  return cachedPlayerCarCropBounds;
}

/**
 * Calcula as dimensões exatas de desenho/hitbox do sprite Hi-Bit do jogador gravando em `out` (zero alocação por frame).
 */
export function computeHiBitPlayerDrawSize(
  img: HTMLImageElement,
  targetH: number,
  minW: number,
  maxW: number,
  out: { w: number; h: number }
): { w: number; h: number } {
  const crop = getHiBitPlayerCropBounds(img);
  const aspect = crop.sw / Math.max(1, crop.sh);
  const h = Math.round(targetH);
  const rawW = Math.round(h * aspect);
  out.w = rawW < minW ? minW : rawW > maxW ? maxW : rawW;
  out.h = h;
  return out;
}

/**
 * Desenha exclusivamente o chassi Hi-Bit do jogador centralizado em (0, 0) no contexto já transladado e rotacionado.
 */
export function drawHiBitPlayerSpriteCentered(
  ctx: CanvasRenderingContext2D,
  sprite: HTMLImageElement,
  drawW: number,
  drawH: number
): void {
  const crop = getHiBitPlayerCropBounds(sprite);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    sprite,
    crop.sx,
    crop.sy,
    crop.sw,
    crop.sh,
    Math.round(-drawW * 0.5),
    Math.round(-drawH * 0.5),
    drawW,
    drawH
  );
}

/**
 * Desenha o carro principal do jogador usando exclusivamente `player_car_hibit` (usado no Attract Mode).
 * Mantém centro (x, y), inclinação/rotação e dimensões 1:1 com a hitbox/sombra da Camada 4.
 * Retorna `true` se o sprite Hi-Bit foi desenhado, ou `false` para fallback exclusivo em 16-bit.
 */
export function renderPlayerCarHiBitSprite(
  ctx: CanvasRenderingContext2D,
  state: GameFrameRenderState,
  tunnelWeight = 0
): boolean {
  const sprite = getReadyHiBitPlayerSprite();
  if (!sprite) {
    return false;
  }

  const player = state.player;
  if ((player.crashTimer ?? 0) > 0 && !state.isMenuAttract) {
    return false;
  }
  // Respeita o piscar de invulnerabilidade durante a corrida (no Attract Mode está sempre 100% visível)
  if (!state.isMenuAttract && (player.invulnTimer ?? 0) > 0) {
    if (Math.floor((player.invulnTimer as number) * 14) % 2 === 1) {
      return true;
    }
  }

  // Sincroniza exatamente posição, dimensões da hitbox e rotação com o descritor de sombra da Camada 4
  computeHiBitPlayerDrawSize(sprite, 60, 26, 36, SCRATCH_ATTRACT_PLAYER_SIZE);
  let spriteW = SCRATCH_ATTRACT_PLAYER_SIZE.w;
  let spriteH = SCRATCH_ATTRACT_PLAYER_SIZE.h;
  const drawX = Math.round(player.x);
  const drawY = Math.round(player.y) - Math.round((player.z ?? 0) * 0.42);
  let rotation = Number.isFinite(player.driftAngle) ? (player.driftAngle as number) : 0;

  if (state.visibleVehicleShadows && state.visibleVehicleShadows.length > 0) {
    let bestDist = Infinity;
    for (let i = 0; i < state.visibleVehicleShadows.length; i++) {
      const sh = state.visibleVehicleShadows[i];
      const dx = sh.x - player.x;
      const dy = sh.y - player.y;
      const dist = dx * dx + dy * dy;
      if (dist < bestDist) {
        bestDist = dist;
        if (dist <= 900) {
          spriteW = Math.round(sh.width);
          spriteH = Math.round(sh.height);
          if (Number.isFinite(sh.rotation)) {
            rotation = sh.rotation as number;
          }
        }
      }
    }
  }

  const halfW = spriteW * 0.5;
  const halfH = spriteH * 0.5;

  const isNight = isNightOrTunnelShadowBiome(state.profile.ambientEffect);
  const isWet = isRainyWetBiome(state.profile.ambientEffect);
  const headlightsActive = isNight || isWet || tunnelWeight > 0.1;
  const brakeDrift = getPlayerBrakeDriftVisualState();
  const isBrakingOrDrifting =
    !state.isMenuAttract && (brakeDrift.isBraking || brakeDrift.isDrifting);

  ctx.save();
  ctx.translate(drawX, drawY);
  if (Math.abs(rotation) > 0.0005) {
    ctx.rotate(rotation);
  }

  // 1. Chamas duplas de Nitro (NOS) alinhadas aos escapamentos traseiros no mesmo pivô/rotação
  if (player.nosActive) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const exhaustY = halfH - 1;
    const leftExX = -halfW * 0.42;
    const rightExX = halfW * 0.42;
    const flameLen = 16 + ((Math.floor(state.trackDistance * 0.7) % 7));

    ctx.fillStyle = 'rgba(56, 189, 248, 0.75)';
    ctx.beginPath();
    ctx.ellipse(leftExX, exhaustY + flameLen * 0.45, 3.6, flameLen * 0.55, 0, 0, Math.PI * 2);
    ctx.ellipse(rightExX, exhaustY + flameLen * 0.45, 3.6, flameLen * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(224, 242, 254, 0.92)';
    ctx.beginPath();
    ctx.ellipse(leftExX, exhaustY + flameLen * 0.25, 1.8, flameLen * 0.32, 0, 0, Math.PI * 2);
    ctx.ellipse(rightExX, exhaustY + flameLen * 0.25, 1.8, flameLen * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 2. Sprite Hi-Bit centralizado na hitbox exata (sem desenho 16-bit por baixo)
  drawHiBitPlayerSpriteCentered(ctx, sprite, spriteW, spriteH);

  // 3. Brilho das lanternas traseiras e faróis dianteiros alinhados ao mesmo pivô/rotação
  const tailY = halfH - 2.5;
  const leftTailX = -halfW * 0.56;
  const rightTailX = halfW * 0.56;
  ctx.fillStyle = player.nosActive
    ? 'rgba(56, 189, 248, 0.92)'
    : isBrakingOrDrifting
    ? 'rgba(255, 56, 56, 0.98)'
    : 'rgba(239, 68, 68, 0.82)';
  const tailRx = isBrakingOrDrifting ? 4.2 : 3.2;
  const tailRy = isBrakingOrDrifting ? 2.3 : 1.6;
  ctx.beginPath();
  ctx.ellipse(leftTailX, tailY, tailRx, tailRy, 0, 0, Math.PI * 2);
  ctx.ellipse(rightTailX, tailY, tailRx, tailRy, 0, 0, Math.PI * 2);
  ctx.fill();

  if (headlightsActive) {
    const headGlowY = -halfH + 5;
    ctx.fillStyle = 'rgba(254, 240, 138, 0.90)';
    ctx.beginPath();
    ctx.ellipse(-halfW * 0.54, headGlowY, 2.8, 1.8, 0, 0, Math.PI * 2);
    ctx.ellipse(halfW * 0.54, headGlowY, 2.8, 1.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
  return true;
}

// ============================================================================
// SISTEMA DE CÂMERA DINÂMICA 60 FPS ("CAMERA JUICE") — ZERO ALOCAÇÃO POR FRAME
// ============================================================================
const CAMERA_ZOOM_LOW_SPEED = 1.16;
const CAMERA_ZOOM_MAX_SPEED = 1.04;
const CAMERA_MAX_ROLL_RAD = (1.8 * Math.PI) / 180; // ±1.8° em radianos (~0.0314159 rad)
const CAMERA_MAX_LOOKAHEAD_X = 14; // ±14px
const CAMERA_CURB_RUMBLE_PX = 1.2; // ±1.2px micro-vibração na zebra/acostamento
const CAMERA_NITRO_PULSE_Y = 3.5; // +3.5px pulso vertical curto ao disparar NITRO
const CAMERA_NEAR_MISS_ZOOM_PULSE = 0.012; // +0.012 micro-pulso de zoom ao tirar "Fina"

export interface DynamicCameraState {
  zoom: number;
  baseZoom: number;
  playerScreenYOffset: number;
  rollAngle: number;
  lookAheadX: number;
  shakeX: number;
  shakeY: number;
  // Estado interno reutilizável (zero alocação por frame)
  impactKickX: number;
  impactKickY: number;
  nitroPulseY: number;
  nearMissZoomPulse: number;
  brakeZoomPulse: number;
  brakePulseTimer: number;
  brakePulseCooldown: number;
  exitZoomPulse: number;
  exitPulseTimer: number;
  crestZoomPulse: number;
  crestPulseTimer: number;
  crestPulseDuration: number;
  rumblePhase: number;
  wasNosActive: boolean;
  lastShakeTrauma: number;
}

export const cameraState: DynamicCameraState = {
  zoom: CAMERA_ZOOM_LOW_SPEED,
  baseZoom: CAMERA_ZOOM_LOW_SPEED,
  playerScreenYOffset: 0,
  rollAngle: 0,
  lookAheadX: 0,
  shakeX: 0,
  shakeY: 0,
  impactKickX: 0,
  impactKickY: 0,
  nitroPulseY: 0,
  nearMissZoomPulse: 0,
  brakeZoomPulse: 0,
  brakePulseTimer: 0,
  brakePulseCooldown: 0,
  exitZoomPulse: 0,
  exitPulseTimer: 0,
  crestZoomPulse: 0,
  crestPulseTimer: 0,
  crestPulseDuration: 0.35,
  rumblePhase: 0,
  wasNosActive: false,
  lastShakeTrauma: 0,
};

interface SpeedLinePoolItem {
  side: -1 | 1;
  xFrac: number;
  yNorm: number;
  lengthPx: number;
  speedScale: number;
  lineWidth: number;
  alphaScale: number;
}

const SPEED_LINE_POOL: readonly SpeedLinePoolItem[] = Array.from(
  { length: SPEED_LINES_MAX },
  (_, idx) => ({
    side: idx % 2 === 0 ? -1 : 1,
    xFrac: ((idx * 37 + 13) % 100) / 100,
    yNorm: idx / SPEED_LINES_MAX,
    lengthPx: 22 + ((idx * 17) % 24),
    speedScale: 0.85 + ((idx * 23) % 35) / 100,
    lineWidth: idx % 3 === 0 ? 1.5 : 1,
    alphaScale: 0.72 + ((idx * 19) % 28) / 100,
  })
);
let speedLineRecycleCounter = 0;

/**
 * Dispara o pulso vertical curto (+3.5px com retorno rápido) ao acionar o NITRO.
 */
export function triggerCameraNitroPulse(): void {
  cameraState.nitroPulseY = CAMERA_NITRO_PULSE_Y;
}

/**
 * Dispara o micro-pulso de zoom (+0.012) ao tirar uma "Fina" (Near Miss) em alta velocidade.
 */
export function triggerCameraNearMissPulse(): void {
  cameraState.nearMissZoomPulse = Math.min(
    CAMERA_NEAR_MISS_ZOOM_PULSE * 1.5,
    cameraState.nearMissZoomPulse + CAMERA_NEAR_MISS_ZOOM_PULSE
  );
}

/**
 * Dispara o pulso de peso na freada forte (+BRAKE_PULSE_ZOOM em BRAKE_PULSE_TIME, retorno suave),
 * respeitando intervalo mínimo de 0.4s entre disparos.
 */
export function triggerCameraBrakePulse(): void {
  if (cameraState.brakePulseCooldown > 0) return;
  cameraState.brakePulseTimer = BRAKE_PULSE_TIME;
  cameraState.brakePulseCooldown = BRAKE_PULSE_COOLDOWN_SEC;
}

/**
 * Dispara o chute de saída (-EXIT_PULSE_ZOOM em 0.4s) no pagamento da Boa Saída e na soltura do nitro.
 */
export function triggerCameraExitPulse(): void {
  cameraState.exitPulseTimer = EXIT_PULSE_TIME;
}

/**
 * Dispara micro-pulso de leveza na suspensão (-CREST_PULSE_ZOOM) ao passar rápido por uma crista.
 */
export function triggerCameraCrestPulse(durationSec = 0.35): void {
  cameraState.crestPulseDuration = Math.max(0.1, durationSec);
  cameraState.crestPulseTimer = cameraState.crestPulseDuration;
}

/**
 * Aplica um coice direcional (shakeX, shakeY) na direção oposta ao impacto
 * (vetor do obstáculo/veículo em direção ao jogador), amortecendo em ~0.20s.
 */
export function triggerCameraDirectionalImpact(
  recoilDirX: number,
  recoilDirY: number,
  trauma = 0.45
): void {
  const len = Math.hypot(recoilDirX, recoilDirY);
  const nx = len > 0.001 ? recoilDirX / len : 0;
  const ny = len > 0.001 ? recoilDirY / len : 1;
  const clampedTrauma = Math.max(0.15, Math.min(1.0, trauma));
  const kickMag = 4.5 + clampedTrauma * 7.5;
  cameraState.impactKickX = Math.max(-14, Math.min(14, cameraState.impactKickX + nx * kickMag));
  cameraState.impactKickY = Math.max(-14, Math.min(14, cameraState.impactKickY + ny * kickMag));
}

function updateAndRenderSpeedLines(
  ctx: CanvasRenderingContext2D,
  state: GameFrameRenderState,
  dt: number
): void {
  if (state.isMenuAttract || state.phase !== 'playing') return;
  const actMaxSpeed = Math.max(180, state.actMaxSpeed ?? state.maxSpeed ?? 320);
  const speedKmh = Math.max(0, state.player.speedKmh || 0);
  const speedFrac = speedKmh / actMaxSpeed;
  if (speedFrac <= SPEED_LINES_START_FRAC) return;

  const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 1 / 60;
  const speedIntensity = Math.min(
    1,
    (speedFrac - SPEED_LINES_START_FRAC) / Math.max(0.05, 1 - SPEED_LINES_START_FRAC)
  );
  const baseAlpha = SPEED_LINES_ALPHA * speedIntensity;
  if (baseAlpha <= 0.003) return;

  const canvasW = Math.max(1, state.canvasW || 360);
  const canvasH = Math.max(1, state.canvasH || 640);
  const topThirdY = Math.ceil(canvasH / 3);
  const bandH = Math.max(60, canvasH - topThirdY);
  const edgeBandW = Math.max(16, canvasW * 0.15);
  const usableEdgeW = Math.max(4, edgeBandW - 4);
  const pxPerSec = 640 + speedIntensity * 460;

  // Zona de exclusão do carro do jogador em espaço de tela
  const playerScreenX =
    canvasW * 0.5 +
    (state.player.x - canvasW * 0.5) * cameraState.zoom +
    cameraState.lookAheadX +
    cameraState.shakeX;
  const playerScreenY =
    Math.round(canvasH * 0.72) + cameraState.playerScreenYOffset + cameraState.shakeY;
  const carExclHalfW = 28;
  const carExclHalfH = 44;

  ctx.save();
  ctx.fillStyle = '#f1f5f9';

  for (let i = 0; i < SPEED_LINES_MAX; i++) {
    const item = SPEED_LINE_POOL[i];
    item.yNorm += (pxPerSec * item.speedScale * safeDt) / bandH;
    if (item.yNorm >= 1) {
      speedLineRecycleCounter = (speedLineRecycleCounter + 1) & 1023;
      item.yNorm -= Math.floor(item.yNorm);
      item.xFrac = ((speedLineRecycleCounter * 41 + i * 29 + 17) % 100) / 100;
      item.lengthPx = 22 + ((speedLineRecycleCounter * 13 + i * 19) % 24);
      item.speedScale = 0.85 + ((speedLineRecycleCounter * 11 + i * 7) % 35) / 100;
    }

    const x =
      item.side < 0
        ? 2 + item.xFrac * usableEdgeW
        : canvasW - 2 - item.xFrac * usableEdgeW;
    const rawY0 = topThirdY + item.yNorm * bandH;
    const drawY0 = rawY0 < topThirdY ? topThirdY : rawY0;
    const drawY1 = Math.min(canvasH, rawY0 + item.lengthPx);
    const drawH = drawY1 - drawY0;
    if (drawH <= 1) continue;

    if (
      Math.abs(x - playerScreenX) < carExclHalfW &&
      drawY1 > playerScreenY - carExclHalfH &&
      drawY0 < playerScreenY + carExclHalfH
    ) {
      continue;
    }

    const alpha = baseAlpha * item.alphaScale;
    ctx.globalAlpha = alpha > SPEED_LINES_ALPHA ? SPEED_LINES_ALPHA : alpha;
    ctx.fillRect(x, drawY0, item.lineWidth, drawH);
  }

  ctx.restore();
}

function updateDynamicCameraState(
  state: GameFrameRenderState,
  smoothRoadBounds: SceneryBounds,
  targetScreenPlayerY: number,
  dt: number
): void {
  const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 1 / 60;

  if (state.isMenuAttract) {
    cameraState.zoom = 1.04;
    cameraState.baseZoom = 1.04;
    cameraState.playerScreenYOffset = 0;
    cameraState.rollAngle = 0;
    cameraState.lookAheadX = 0;
    cameraState.shakeX = 0;
    cameraState.shakeY = 0;
    cameraState.impactKickX = 0;
    cameraState.impactKickY = 0;
    cameraState.nitroPulseY = 0;
    cameraState.nearMissZoomPulse = 0;
    cameraState.brakeZoomPulse = 0;
    cameraState.brakePulseTimer = 0;
    cameraState.brakePulseCooldown = 0;
    cameraState.exitZoomPulse = 0;
    cameraState.exitPulseTimer = 0;
    cameraState.crestZoomPulse = 0;
    cameraState.crestPulseTimer = 0;
    cameraState.wasNosActive = false;
    cameraState.lastShakeTrauma = 0;
    return;
  }

  const speedKmh = Math.max(0, state.player.speedKmh || 0);
  const maxRefSpeed = Math.max(220, state.maxSpeed || 320);
  const speedNorm = Math.max(0, Math.min(1, speedKmh / maxRefSpeed));
  const nosActive = Boolean(state.player.nosActive);

  // Detecta borda de subida do NITRO automaticamente caso não tenha sido disparado no frame
  if (nosActive && !cameraState.wasNosActive) {
    cameraState.nitroPulseY = CAMERA_NITRO_PULSE_Y;
    triggerCameraExitPulse();
  }
  cameraState.wasNosActive = nosActive;

  // Detecta subida de shakeTrauma para alimentar coice direcional caso ocorra impacto no motor
  if (state.shakeTrauma > cameraState.lastShakeTrauma + 0.04) {
    triggerCameraDirectionalImpact(
      state.shakeDirX,
      state.shakeDirY,
      state.shakeTrauma
    );
  }
  cameraState.lastShakeTrauma = state.shakeTrauma;

  // Decaimento exponencial rápido dos micro-pulsos (Nitro e Fina) e do impacto direcional (~0.20s)
  const pulseDecay = Math.exp(-16 * safeDt);
  cameraState.nitroPulseY *= pulseDecay;
  if (Math.abs(cameraState.nitroPulseY) < 0.02) cameraState.nitroPulseY = 0;

  const zoomPulseDecay = Math.exp(-9.5 * safeDt);
  cameraState.nearMissZoomPulse *= zoomPulseDecay;
  if (cameraState.nearMissZoomPulse < 0.0002) cameraState.nearMissZoomPulse = 0;

  // Pulso de peso na freada (+BRAKE_PULSE_ZOOM em BRAKE_PULSE_TIME, retorno suave, cooldown 0.4s)
  if (cameraState.brakePulseCooldown > 0) {
    cameraState.brakePulseCooldown = Math.max(0, cameraState.brakePulseCooldown - safeDt);
  }
  if (cameraState.brakePulseTimer > 0) {
    cameraState.brakePulseTimer = Math.max(0, cameraState.brakePulseTimer - safeDt);
    const brakeProgress = 1 - cameraState.brakePulseTimer / BRAKE_PULSE_TIME;
    const brakeSmooth = brakeProgress * brakeProgress * (3 - 2 * brakeProgress);
    const nextBrakeZoom = BRAKE_PULSE_ZOOM * brakeSmooth;
    if (nextBrakeZoom > cameraState.brakeZoomPulse) {
      cameraState.brakeZoomPulse = nextBrakeZoom;
    }
  } else if (cameraState.brakeZoomPulse > 0) {
    cameraState.brakeZoomPulse *= Math.exp(-7.5 * safeDt);
    if (cameraState.brakeZoomPulse < 0.0002) cameraState.brakeZoomPulse = 0;
  }

  // Pulso de chute de saída (-EXIT_PULSE_ZOOM em 0.4s)
  if (cameraState.exitPulseTimer > 0) {
    cameraState.exitPulseTimer = Math.max(0, cameraState.exitPulseTimer - safeDt);
    const exitProgress = 1 - cameraState.exitPulseTimer / EXIT_PULSE_TIME;
    const exitShaped = Math.pow(exitProgress, 0.6);
    cameraState.exitZoomPulse = EXIT_PULSE_ZOOM * Math.sin(exitShaped * Math.PI);
    if (cameraState.exitPulseTimer <= 0) {
      cameraState.exitZoomPulse = 0;
    }
  } else {
    cameraState.exitZoomPulse = 0;
  }

  // Micro-pulso de leveza ao passar rápido por uma crista (-CREST_PULSE_ZOOM)
  if (cameraState.crestPulseTimer > 0) {
    cameraState.crestPulseTimer = Math.max(0, cameraState.crestPulseTimer - safeDt);
    const crestProgress =
      1 - cameraState.crestPulseTimer / Math.max(0.1, cameraState.crestPulseDuration);
    cameraState.crestZoomPulse = CREST_PULSE_ZOOM * Math.sin(crestProgress * Math.PI);
    if (cameraState.crestPulseTimer <= 0) {
      cameraState.crestZoomPulse = 0;
    }
  } else {
    cameraState.crestZoomPulse = 0;
  }

  // Amortecimento suave do impacto direcional em ~0.20s (constante de tempo ~0.065s -> 95% em ~0.20s)
  const impactDecay = Math.exp(-14.5 * safeDt);
  cameraState.impactKickX *= impactDecay;
  cameraState.impactKickY *= impactDecay;
  if (Math.abs(cameraState.impactKickX) < 0.04) cameraState.impactKickX = 0;
  if (Math.abs(cameraState.impactKickY) < 0.04) cameraState.impactKickY = 0;

  // 1. ZOOM DINÂMICO: 1.16 em baixa velocidade -> 1.04 em velocidade máxima / NITRO
  // Soma os pulsos (Fina + Freada - Saída - Crista) sem ultrapassar o limite máximo de 8%
  const baseTargetZoom = nosActive
    ? CAMERA_ZOOM_MAX_SPEED
    : CAMERA_ZOOM_LOW_SPEED - (CAMERA_ZOOM_LOW_SPEED - CAMERA_ZOOM_MAX_SPEED) * speedNorm;
  const zoomAlpha = 1 - Math.exp(-5.5 * safeDt);
  cameraState.baseZoom += (baseTargetZoom - cameraState.baseZoom) * zoomAlpha;

  const combinedZoomPulse = Math.max(
    -CAMERA_MAX_ZOOM_OFFSET,
    Math.min(
      CAMERA_MAX_ZOOM_OFFSET,
      cameraState.nearMissZoomPulse +
        cameraState.brakeZoomPulse -
        cameraState.exitZoomPulse -
        cameraState.crestZoomPulse
    )
  );
  const maxAllowedZoom = Math.min(1.18, cameraState.baseZoom + CAMERA_MAX_ZOOM_OFFSET);
  const minAllowedZoom = Math.max(1.01, cameraState.baseZoom - CAMERA_MAX_ZOOM_OFFSET);
  cameraState.zoom = Math.max(
    minAllowedZoom,
    Math.min(maxAllowedZoom, cameraState.baseZoom + combinedZoomPulse)
  );

  // 2. PLAYER SCREEN Y OFFSET: desloca o carro ~3% a 4% para baixo na tela conforme o zoom abre em alta velocidade / NITRO
  const zoomOpenRatio = Math.max(
    0,
    Math.min(
      1,
      (CAMERA_ZOOM_LOW_SPEED - cameraState.zoom) /
        (CAMERA_ZOOM_LOW_SPEED - CAMERA_ZOOM_MAX_SPEED)
    )
  );
  const targetYOffsetRatio = nosActive ? 0.04 : 0.035 * zoomOpenRatio;
  const targetPlayerYOffset = state.canvasH * targetYOffsetRatio;
  const yOffsetAlpha = 1 - Math.exp(-6.0 * safeDt);
  cameraState.playerScreenYOffset +=
    (targetPlayerYOffset - cameraState.playerScreenYOffset) * yOffsetAlpha;

  // 3. ROLL ANGLE (±1.8° máx) & LOOK-AHEAD LATERAL (±14px máx) guiados pela curva atual e direção do carro
  const boundsAtPlayer = smoothRoadBounds.getRoadBoundsAtY
    ? smoothRoadBounds.getRoadBoundsAtY(targetScreenPlayerY)
    : {
        roadLeftX: smoothRoadBounds.roadLeftX,
        roadRightX: smoothRoadBounds.roadRightX,
      };
  const boundsAhead = smoothRoadBounds.getRoadBoundsAtY
    ? smoothRoadBounds.getRoadBoundsAtY(Math.max(40, targetScreenPlayerY - 150))
    : boundsAtPlayer;

  const centerAtPlayer = (boundsAtPlayer.roadLeftX + boundsAtPlayer.roadRightX) * 0.5;
  const centerAhead = (boundsAhead.roadLeftX + boundsAhead.roadRightX) * 0.5;
  const curveDeltaNorm = Math.max(-1, Math.min(1, (centerAhead - centerAtPlayer) / 42));
  const playerDriftNorm = Math.max(-1, Math.min(1, (state.player.driftAngle ?? 0) / 0.55));
  const speedWeight = Math.max(0.2, Math.min(1, speedKmh / 140));
  const combinedSteerCurve = Math.max(
    -1,
    Math.min(1, (curveDeltaNorm * 0.65 + playerDriftNorm * 0.5) * speedWeight)
  );

  const targetRollAngle = Math.max(
    -CAMERA_MAX_ROLL_RAD,
    Math.min(CAMERA_MAX_ROLL_RAD, combinedSteerCurve * CAMERA_MAX_ROLL_RAD)
  );
  const rollAlpha = 1 - Math.exp(-7.5 * safeDt);
  cameraState.rollAngle += (targetRollAngle - cameraState.rollAngle) * rollAlpha;

  const targetLookAheadX = Math.max(
    -CAMERA_MAX_LOOKAHEAD_X,
    Math.min(CAMERA_MAX_LOOKAHEAD_X, -combinedSteerCurve * CAMERA_MAX_LOOKAHEAD_X)
  );
  const lookAheadAlpha = 1 - Math.exp(-6.5 * safeDt);
  cameraState.lookAheadX += (targetLookAheadX - cameraState.lookAheadX) * lookAheadAlpha;

  // 4. VIBRAÇÃO DIRECIONAL INTELIGENTE (MICRO-RUMBLE):
  // - Zebra / Acostamento: micro-vibração rápida e bem sutil (±1.2px) enquanto o pneu raspa na borda da pista
  const halfCarW = 17;
  const distToLeftCurb = (state.player.x - halfCarW) - boundsAtPlayer.roadLeftX;
  const distToRightCurb = boundsAtPlayer.roadRightX - (state.player.x + halfCarW);
  const scrapingCurb =
    speedKmh > 28 && (distToLeftCurb <= 4.5 || distToRightCurb <= 4.5);

  let curbRumbleX = 0;
  let curbRumbleY = 0;
  if (scrapingCurb) {
    cameraState.rumblePhase += safeDt * 62;
    const rumbleIntensity = Math.min(1, speedKmh / 120) * CAMERA_CURB_RUMBLE_PX;
    curbRumbleX = Math.sin(cameraState.rumblePhase * 1.35) * rumbleIntensity * 0.75;
    curbRumbleY = Math.cos(cameraState.rumblePhase) * rumbleIntensity;
  }

  cameraState.shakeX =
    cameraState.impactKickX +
    curbRumbleX +
    (state.explosionShakeOffset.x || 0);
  cameraState.shakeY =
    cameraState.impactKickY +
    cameraState.nitroPulseY +
    curbRumbleY +
    (state.explosionShakeOffset.y || 0);
}

/**
 * Pipeline de Renderização Hi-Bit Moderno em 8 Camadas (Canvas 2D em Alta Definição Hi-DPI / Retina).
 * No início de cada frame, garante que o buffer físico do canvas esteja dimensionado com `dpr = Math.min(window.devicePixelRatio || 1, 2)`
 * e aplica `ctx.setTransform(canvas.width / logicalWidth, 0, 0, canvas.height / logicalHeight, 0, 0)` com
 * `ctx.imageSmoothingEnabled = true` e `ctx.imageSmoothingQuality = 'high'`.
 */
export function renderGameFrame(
  ctx: CanvasRenderingContext2D,
  state: GameFrameRenderState,
  dt: number
): void {
  const logicalWidth = Math.max(1, state.canvasW || 360);
  const logicalHeight = Math.max(1, state.canvasH || 640);
  const canvasEl = ctx.canvas;

  if (canvasEl && typeof window !== 'undefined') {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const displayWidth = canvasEl.clientWidth > 0 ? canvasEl.clientWidth : logicalWidth;
    const displayHeight = canvasEl.clientHeight > 0 ? canvasEl.clientHeight : logicalHeight;
    const targetPhysicalW = Math.max(1, Math.round(displayWidth * dpr));
    const targetPhysicalH = Math.max(1, Math.round(displayHeight * dpr));
    if (canvasEl.width !== targetPhysicalW || canvasEl.height !== targetPhysicalH) {
      canvasEl.width = targetPhysicalW;
      canvasEl.height = targetPhysicalH;
    }
  }

  const scaleX = canvasEl ? canvasEl.width / logicalWidth : 1;
  const scaleY = canvasEl ? canvasEl.height / logicalHeight : 1;
  ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Consulta silenciosa ao cache Hi-Bit / 16-bit (com fallback automático caso o PNG não exista)
  void getSprite;
  void getHiBitScenerySheet;

  // Attract Mode na tela inicial: usa o pipeline real de 8 camadas em vez do fundo antigo estático
  if (state.phase === 'title' && !state.isMenuAttract) {
    dispatchMenuAttractFrame(ctx, state, dt);
    return;
  }

  // Calcula o progresso normalizado e os pesos interpolados (janela suave de 5%) dos 3 Setores da Jornada
  const sectorInfo = computeTrackSectorProgress(state.trackDistance, state.totalTrackDistance);
  const sector1Weight = sectorInfo.w1;
  const sector2Weight = sectorInfo.w2;
  const sector3Weight = sectorInfo.w3;

  // Calcula deterministicamente os marcos de viagem no Setor 2 / transição 2->3 (Trecho de Túnel e Trecho de Ponte/Viaduto)
  const landmark = computeJourneyLandmarkState(
    state.profile.id,
    state.profile.ambientEffect,
    state.trackDistance,
    state.totalTrackDistance,
    state.canvasH
  );
  const tunnelWeight = state.isMenuAttract ? 0 : landmark.tunnelWeight;
  const bridgeWeight = state.isMenuAttract ? 0 : landmark.bridgeWeight;
  const bridgeGroundKind = landmark.bridgeGroundKind;

  ctx.save();

  // ============================================================================
  // TELA CHEIA REAL (top: 0) — Sem barra opaca e sem faixa de horizonte no topo do canvas
  // ============================================================================
  const isS01Miami = isS01MiamiTrack(state.trackId, state.profile.id);

  // Isola transformações de câmera do mundo ocupando 100% da área do canvas (desde top: 0)
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, state.canvasW, state.canvasH);
  ctx.clip();

  // ============================================================================
  // 1. FUNDO BASE E TRANSFORMAÇÃO DE CÂMERA DINÂMICA COM OVERSCAN SEGURO
  // ============================================================================
  const resolvedGroundBase = isS01Miami
    ? '#F3D59B'
    : isS05ZonaSulTrack(state.trackId, state.profile.id)
    ? S05_TROPICAL_SUNSET_PALETTE_OVERRIDE.groundBase
    : state.groundBaseColor;

  const roadSlope = state.isMenuAttract ? 0 : state.roadSlope ?? 0;
  const roadSlopeMax = Math.max(0.01, state.roadSlopeMaxGrade ?? 0.08);
  const roadSlopeNorm = Math.max(-1, Math.min(1, roadSlope / roadSlopeMax));
  const propParallaxY = Math.max(-24, Math.min(24, roadSlope * PROP_PARALLAX_SCALE));

  // Calibra a largura das 4 faixas para ~60% da largura lógica da tela com curva vetorial contínua + perspectiva 2.5D de relevo
  const smoothRoadBounds = createSmoothCalibratedRoadBounds(
    state.sceneryBounds,
    state.canvasW,
    roadSlopeNorm
  );

  // Posição base do carro na tela (~72% da altura visível na corrida, 54% no menu attract),
  // mantendo toda a física, hitboxes e lógica de colisão 100% inalteradas.
  const targetScreenPlayerY = state.isMenuAttract
    ? Math.round(state.canvasH * 0.54)
    : Math.round(state.canvasH * 0.72);
  const logicalPlayerY =
    Number.isFinite(state.player.y) && state.player.y > 0
      ? state.player.y
      : targetScreenPlayerY;

  // Atualiza o estado persistente da câmera dinâmica (zoom 1.16..1.04, playerScreenYOffset 3%..4%, rollAngle ±1.8°, lookAheadX ±14px, shakeX/Y)
  updateDynamicCameraState(state, smoothRoadBounds, targetScreenPlayerY, dt);

  const screenCenterX = state.canvasW * 0.5;
  const screenCenterY = state.canvasH * 0.5;
  const activeZoom = cameraState.zoom;
  const effectiveScreenPlayerY = targetScreenPlayerY + cameraState.playerScreenYOffset;
  const worldYShift = effectiveScreenPlayerY - logicalPlayerY;

  // Transformação de câmera do mundo (pista, props, veículos e partículas — nunca afeta a HUD HTML):
  // 1. Translada para o centro da tela somado a lookAheadX e shakeX/shakeY
  // 2. Aplica rotação sutil (rollAngle até ±1.8°) e escala dinâmica (zoom 1.16 -> 1.04)
  // 3. Translada de volta para a origem do mundo compondo o deslocamento vertical do carro (playerScreenYOffset)
  ctx.translate(
    screenCenterX + cameraState.lookAheadX + cameraState.shakeX,
    screenCenterY + cameraState.shakeY
  );
  ctx.rotate(cameraState.rollAngle);
  ctx.scale(activeZoom, activeZoom);
  ctx.translate(-screenCenterX, -screenCenterY + worldYShift);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Margem extra de segurança (overscan) nas bordas para que a rotação de ±1.8° e o zoom nunca mostrem cantos vazios
  const worldOverscanX = Math.ceil(state.canvasW * 0.36);
  const worldOverscanY = Math.ceil(state.canvasH * 0.38);
  ctx.fillStyle = resolvedGroundBase;
  ctx.fillRect(
    -worldOverscanX,
    -worldOverscanY,
    state.canvasW + worldOverscanX * 2,
    state.canvasH + worldOverscanY * 2
  );

  // Coordenadas Y do mundo visíveis no topo e base da tela com folga extra de overscan para rotação ±1.8° e zoom
  const visibleWorldTopY = Math.min(
    -64,
    Math.floor(logicalPlayerY - effectiveScreenPlayerY / activeZoom - 72)
  );
  const visibleWorldBottomY = Math.max(
    state.canvasH + 64,
    Math.ceil(logicalPlayerY + (state.canvasH - effectiveScreenPlayerY) / activeZoom + 72)
  );

  if (isS01Miami) {
    // Na S01 (Miami — Ocean Drive '86), cobre todo o terreno/praia externo até a borda do meio-fio fino (8.5px)
    // com a textura orgânica de areia clara (#F3D59B / #E5C17B) e traçado vetorial contínuo (step 6px)
    renderS01MiamiOrganicSandShoulders(
      ctx,
      state.trackDistance,
      visibleWorldTopY,
      state.canvasW,
      visibleWorldBottomY,
      smoothRoadBounds,
      worldOverscanX,
      worldOverscanY
    );
  } else {
    // Nas demais pistas, cobre de forma vetorial contínua as margens externas até a borda do meio-fio fino (8.5px),
    // eliminando qualquer bloco grosso em escadinha do callback legado
    renderContinuousNonS01Shoulders(
      ctx,
      resolvedGroundBase,
      visibleWorldTopY,
      visibleWorldBottomY,
      state.canvasW,
      smoothRoadBounds,
      worldOverscanX,
      worldOverscanY
    );
  }

  // Setor 2 (0.33 – 0.66 — Clímax da Jornada): variação sutil e uniforme de tonalidade em toda a tela (sem faixa horizontal)
  if (sector2Weight > 0.01) {
    const isNightAmb = isNightOrTunnelShadowBiome(state.profile.ambientEffect);
    ctx.save();
    ctx.fillStyle = isNightAmb ? '#1e1b4b' : '#b45309';
    ctx.globalAlpha = sector2Weight * (isNightAmb ? 0.12 : 0.08);
    ctx.fillRect(
      -worldOverscanX,
      visibleWorldTopY - worldOverscanY,
      state.canvasW + worldOverscanX * 2,
      visibleWorldBottomY - visibleWorldTopY + worldOverscanY * 2
    );
    ctx.restore();
  }

  // Camada 3 — Asfalto Vivo Hi-Bit (polígono vetorial contínuo com passo de 6px sem escadinha + sombreamento sutil de relevo)
  renderLivingAsphaltTexture(
    ctx,
    state.profile,
    state.trackId,
    state.trackDistance,
    visibleWorldTopY,
    visibleWorldBottomY,
    smoothRoadBounds,
    1,
    roadSlopeNorm,
    state.canvasH
  );

  // Meios-fios finos (~8.5px) em quads conectados contínuos + sombra de contato linear limpa (rgba(0,0,0,0.22), 6px) sem bolinhas de areia
  void renderTrackEdgeVolumeAndWornPaint;
  renderContinuousCurbsAndContactShadow(
    ctx,
    state.trackDistance,
    visibleWorldTopY,
    visibleWorldBottomY,
    state.canvasH,
    smoothRoadBounds,
    state.profile,
    state.trackId
  );

  // Marco de Viagem — Trecho de Ponte / Viaduto (Setor 2):
  // Substitui temporariamente o terreno lateral por água escura/azul ou abismo sombreado,
  // troca o meio-fio pelo guard-rail metálico contínuo de ponte e adiciona juntas metálicas transversais no asfalto.
  if (bridgeWeight > 0.01) {
    renderBridgeStretchSurfaceAndGuardrails(
      ctx,
      state.trackDistance,
      visibleWorldTopY,
      visibleWorldBottomY,
      state.canvasW,
      smoothRoadBounds,
      bridgeWeight,
      bridgeGroundKind,
      worldOverscanX
    );
  }

  // Faixas brancas tracejadas e linha central amarela em traçado vetorial contínuo acompanhando curva e relevo 2.5D
  renderAsphaltLaneMarkingsOverlay(
    ctx,
    state.trackDistance,
    visibleWorldTopY,
    visibleWorldBottomY,
    smoothRoadBounds,
    state.profile,
    roadSlopeNorm,
    state.canvasH
  );

  // ============================================================================
  // 2. [GANCHO: Camada 1 — Skidmarks] (Recortados estritamente ao polígono interno do asfalto para nunca vazar fora da pista)
  // ============================================================================
  const roadClipCount = sampleRoadPolygonIntoScratch(
    Math.floor(visibleWorldTopY),
    Math.ceil(visibleWorldBottomY),
    smoothRoadBounds,
    CURB_STEP_Y
  );
  if (!state.isMenuAttract) {
    if (roadClipCount >= 2) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(SCRATCH_SAMPLE_LX[0], SCRATCH_SAMPLE_Y[0]);
      for (let i = 1; i < roadClipCount; i++) {
        ctx.lineTo(SCRATCH_SAMPLE_LX[i], SCRATCH_SAMPLE_Y[i]);
      }
      for (let i = roadClipCount - 1; i >= 0; i--) {
        ctx.lineTo(SCRATCH_SAMPLE_RX[i], SCRATCH_SAMPLE_Y[i]);
      }
      ctx.closePath();
      ctx.clip();
      renderSkidMarks(ctx, state.canvasH + 36);
      state.renderLegacyNpcSkidMarks(ctx);
      ctx.restore();
    } else {
      renderSkidMarks(ctx, state.canvasH + 36);
      state.renderLegacyNpcSkidMarks(ctx);
    }
  }

  // ============================================================================
  // 3. CENÁRIO LATERAL HI-BIT + JORNADA EM 3 SETORES POR KM + PARALAXE 2.5D DE RELEVO
  // ============================================================================
  if (Math.abs(propParallaxY) > 0.15) {
    ctx.save();
    ctx.translate(0, propParallaxY);
    renderScenery(
      ctx,
      state.profile,
      state.trackDistance,
      dt,
      smoothRoadBounds,
      state.totalTrackDistance
    );
    ctx.restore();
  } else {
    renderScenery(
      ctx,
      state.profile,
      state.trackDistance,
      dt,
      smoothRoadBounds,
      state.totalTrackDistance
    );
  }

  // Marco de Viagem — Trecho de Túnel (Setor 2):
  // Aplica escurecimento suave sobre a pista (rgba(5, 8, 15, 0.52)), paredes de concreto e luzes de sódio/LED em sequência nas laterais.
  if (tunnelWeight > 0.01) {
    renderTunnelStretchOverlayAndLights(
      ctx,
      state.trackDistance,
      visibleWorldTopY,
      visibleWorldBottomY,
      state.canvasW,
      smoothRoadBounds,
      tunnelWeight,
      state.profile.ambientEffect,
      worldOverscanX
    );
  }

  // ============================================================================
  // 3b. ETAPA 2.2 — ILUMINAÇÃO PROJETADA NO CHÃO HI-BIT (poças suaves 'lighter', reflexos esticados na chuva, intensificação nos Setores 2/3 e túnel)
  // ============================================================================
  renderGroundProjectedLighting(ctx, {
    profileId: state.profile.id,
    ambientEffect: state.profile.ambientEffect,
    scrollY: state.trackDistance,
    horizonBottomY: visibleWorldTopY,
    canvasW: state.canvasW,
    canvasH: visibleWorldBottomY,
    bounds: smoothRoadBounds,
    sector2Weight,
    sector3Weight,
    tunnelWeight,
  });

  // ============================================================================
  // 4. [GANCHO: Camada 2 — Sombra projetada suave nos carros + Cones de Farol e Reflexo de Lanternas no Asfalto]
  // ============================================================================
  let detectedCheckpointScreenY: number | undefined;
  const origFillText = ctx.fillText;
  const trackCheckpointText = function (
    this: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    maxWidth?: number
  ) {
    if (
      typeof text === 'string' &&
      (text.indexOf('CHECKPOINT') !== -1 ||
        text.indexOf('START') !== -1 ||
        text.indexOf('FINISH') !== -1 ||
        text.indexOf('GOAL') !== -1 ||
        text.indexOf('LARGADA') !== -1 ||
        text.indexOf('CHEGADA') !== -1)
    ) {
      detectedCheckpointScreenY = y;
    }
    if (maxWidth !== undefined) {
      return origFillText.call(this, text, x, y, maxWidth);
    }
    return origFillText.call(this, text, x, y);
  };
  ctx.fillText = trackCheckpointText;

  if (roadClipCount >= 2) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(SCRATCH_SAMPLE_LX[0], SCRATCH_SAMPLE_Y[0]);
    for (let i = 1; i < roadClipCount; i++) {
      ctx.lineTo(SCRATCH_SAMPLE_LX[i], SCRATCH_SAMPLE_Y[i]);
    }
    for (let i = roadClipCount - 1; i >= 0; i--) {
      ctx.lineTo(SCRATCH_SAMPLE_RX[i], SCRATCH_SAMPLE_Y[i]);
    }
    ctx.closePath();
    ctx.clip();
    state.renderPreVehicleGroundDetails(ctx);
    ctx.restore();
  } else {
    state.renderPreVehicleGroundDetails(ctx);
  }
  if (state.visibleVehicleShadows && state.visibleVehicleShadows.length > 0) {
    for (let i = 0; i < state.visibleVehicleShadows.length; i++) {
      renderVehicleProjectedShadow(
        ctx,
        state.visibleVehicleShadows[i],
        state.profile.ambientEffect,
        sector2Weight,
        sector3Weight,
        visibleWorldTopY,
        visibleWorldBottomY,
        roadSlopeNorm
      );
    }
  }

  // Cones suaves de farol à frente dos carros (noite, chuva ou dentro do túnel) + brilho vermelho de lanternas no asfalto (intensificado no FREIO/DRIFT e esticado na chuva)
  renderVehiclesHeadlightConesAndTaillightGlow(
    ctx,
    state,
    tunnelWeight,
    visibleWorldTopY,
    visibleWorldBottomY
  );

  // ============================================================================
  // 5. VEÍCULOS (jogador com driftAngle, rivais, polícia, tráfego) E OBSTÁCULOS
  // ============================================================================
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (state.isMenuAttract) {
    // Attract Mode: fluxo estritamente exclusivo (Hi-Bit se pronto; senão fallback 16-bit puro)
    if (!renderPlayerCarHiBitSprite(ctx, state, tunnelWeight)) {
      state.renderVehiclesAndObstacles(ctx);
    }
  } else {
    // Corrida normal: engine.ts desenha todos os veículos em ordem Z-sorted com fluxo exclusivo Hi-Bit vs 16-bit
    state.renderVehiclesAndObstacles(ctx);
  }

  // ============================================================================
  // 6. [GANCHO: Camadas 4 e 5 — Faíscas e Rastro de lanternas]
  // ============================================================================
  state.renderParticlesSparksAndOverheads(ctx);
  ctx.fillText = origFillText;

  // ============================================================================
  // 6b. CAMADA AÉREA — PÓRTICOS, PASSARELAS E BOCA DO TÚNEL ENTRANDO POR CIMA (Setores 2 e 3)
  // ============================================================================
  renderOverpasses(ctx, {
    ...state,
    horizonBottomY: visibleWorldTopY,
    sceneryBounds: smoothRoadBounds,
    activeCheckpointScreenY: detectedCheckpointScreenY,
  });

  // ============================================================================
  // 7. EFEITOS AMBIENTAIS + INTENSIFICAÇÃO ATMOSFÉRICA UNIFORME DO SETOR 3 (Reta Final)
  // ============================================================================
  if (sector3Weight > 0.01) {
    const isNightAmb = isNightOrTunnelShadowBiome(state.profile.ambientEffect);
    ctx.save();
    ctx.fillStyle = isNightAmb ? '#38bdf8' : '#f97316';
    ctx.globalAlpha = sector3Weight * 0.055;
    ctx.fillRect(
      -worldOverscanX,
      visibleWorldTopY - worldOverscanY,
      state.canvasW + worldOverscanX * 2,
      visibleWorldBottomY - visibleWorldTopY + worldOverscanY * 2
    );
    ctx.restore();
  }

  // ============================================================================
  // 8. [GANCHO: Camada 8 — Holofote de helicóptero policial]
  // ============================================================================
  if (!state.isMenuAttract) {
    heliCamera.renderPoliceSpotlight(ctx, state.canvasW, state.canvasH);
  }
  if (state.renderHelicopterSpotlightLayer) {
    state.renderHelicopterSpotlightLayer(ctx);
  }

  ctx.restore(); // Fim do clip/câmera do mundo (HUD permanece 100% fora deste bloco)

  // Camada de efeito ambiental de tela inteira + Ciclo de Luz/Atmosfera nos 3 Setores + Pool Fixo de Partículas por Bioma
  renderAmbientEffect(ctx, state.profile.ambientEffect, dt, {
    width: state.canvasW,
    height: state.canvasH,
    playerX: state.player.x + cameraState.lookAheadX,
    playerY: state.player.y,
    scrollSpeed: Math.max(1.5, (state.player.speedKmh / 60) * 1.4),
    profileId: state.profile.id,
    sector1Weight,
    sector2Weight,
    sector3Weight,
    tunnelWeight,
  });

  // Linhas de velocidade em espaço de tela (pool fixo nas faixas laterais de 15%, nunca no terço superior nem sobre o carro)
  updateAndRenderSpeedLines(ctx, state, dt);

  // Overlays de canvas em espaço de tela (VS banner, contagem 3-2-1-GO!) — HUD React fica fora do canvas.
  // Enquanto o banner de título da pista ('S01 · OCEAN DRIVE 96') está visível nos primeiros segundos da corrida
  // (~4.8s iniciais ou primeiros metros), oculta temporariamente a caixa 'ALVO #XX' desenhada no topo do canvas
  // recortando a faixa superior (y < 132px), mantendo intacta a contagem 3-2-1-GO! no centro da tela.
  const isStartBannerWindow =
    !state.isMenuAttract &&
    state.phase === 'playing' &&
    state.trackDistance < 420;
  if (isStartBannerWindow) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 132, state.canvasW, Math.max(1, state.canvasH - 132));
    ctx.clip();
    state.renderScreenSpaceCanvasOverlays(ctx);
    ctx.restore();
  } else {
    state.renderScreenSpaceCanvasOverlays(ctx);
  }

  ctx.restore();
}
