import { StageConfig } from './stages';
import { GameMode, StageId } from './types';

export type StagePalette = StageConfig['palette'];

export interface PaletteTransitionState {
  from: StagePalette;
  to: StagePalette;
  elapsed: number;
  duration: number;
  fromNightAlpha: number;
  toNightAlpha: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.trim().replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return [r, g, b];
  }
  const num = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(num)) return [0, 0, 0];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function formatHexColor(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function lerpHexColor(hexA: string, hexB: string, t: number): string {
  const k = clamp01(t);
  if (k <= 0) return hexA;
  if (k >= 1) return hexB;
  const [r1, g1, b1] = parseHexColor(hexA);
  const [r2, g2, b2] = parseHexColor(hexB);
  return formatHexColor(r1 + (r2 - r1) * k, g1 + (g2 - g1) * k, b1 + (b2 - b1) * k);
}

export function lerpStagePalette(from: StagePalette, to: StagePalette, t: number): StagePalette {
  const k = clamp01(t);
  if (k <= 0) return from;
  if (k >= 1) return to;

  const waterBaseFrom = from.waterBase ?? from.groundAccent;
  const waterBaseTo = to.waterBase ?? to.groundAccent;
  const waterFoamFrom = from.waterFoam ?? from.groundHighlight;
  const waterFoamTo = to.waterFoam ?? to.groundHighlight;

  return {
    groundBase: lerpHexColor(from.groundBase, to.groundBase, k),
    groundAccent: lerpHexColor(from.groundAccent, to.groundAccent, k),
    groundHighlight: lerpHexColor(from.groundHighlight, to.groundHighlight, k),
    shoulderA: lerpHexColor(from.shoulderA, to.shoulderA, k),
    shoulderB: lerpHexColor(from.shoulderB, to.shoulderB, k),
    asphaltBase: lerpHexColor(from.asphaltBase, to.asphaltBase, k),
    asphaltStripe: lerpHexColor(from.asphaltStripe, to.asphaltStripe, k),
    asphaltCenter: lerpHexColor(from.asphaltCenter, to.asphaltCenter, k),
    railBody: lerpHexColor(from.railBody, to.railBody, k),
    railShadow: lerpHexColor(from.railShadow, to.railShadow, k),
    waterBase:
      from.waterBase || to.waterBase ? lerpHexColor(waterBaseFrom, waterBaseTo, k) : undefined,
    waterFoam:
      from.waterFoam || to.waterFoam ? lerpHexColor(waterFoamFrom, waterFoamTo, k) : undefined,
    isNight: k < 0.5 ? from.isNight : to.isNight,
  };
}

export function createPaletteTransition(
  from: StagePalette,
  to: StagePalette,
  duration = 2.0,
  fromNightAlpha?: number,
  toNightAlpha?: number
): PaletteTransitionState {
  return {
    from,
    to,
    elapsed: 0,
    duration: Math.max(0.1, duration),
    fromNightAlpha: fromNightAlpha ?? (from.isNight ? 1 : 0),
    toNightAlpha: toNightAlpha ?? (to.isNight ? 1 : 0),
  };
}

export function stepPaletteTransition(
  state: PaletteTransitionState | null,
  dt: number
): {
  next: PaletteTransitionState | null;
  palette: StagePalette | null;
  nightAlpha: number | null;
} {
  if (!state) {
    return { next: null, palette: null, nightAlpha: null };
  }
  const elapsed = state.elapsed + Math.max(0, dt);
  const t = clamp01(elapsed / state.duration);
  // Smooth ease-in-out cubic for natural sky & asphalt fade
  const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const palette = lerpStagePalette(state.from, state.to, eased);
  const nightAlpha = state.fromNightAlpha + (state.toNightAlpha - state.fromNightAlpha) * eased;
  if (t >= 1) {
    return { next: null, palette: state.to, nightAlpha: state.toNightAlpha };
  }
  return {
    next: { ...state, elapsed },
    palette,
    nightAlpha,
  };
}

export function formatSectorBanner(
  mode: GameMode,
  sectorCount: number,
  wantedLevel: number,
  stageId: StageId,
  stageName: string,
  rivalName?: string
): string {
  if (mode === 'endless') {
    const stars = '★'.repeat(Math.max(1, Math.min(5, Math.round(wantedLevel))));
    return `SETOR ${sectorCount} — NÍVEL DE PROCURADO ${stars}`;
  }
  if (mode === 'takedown') {
    return rivalName
      ? `PERSEGUIÇÃO ${stageId}: DERRUBE ${rivalName.toUpperCase()}!`
      : `PERSEGUIÇÃO ${stageId} — ${stageName.toUpperCase()}`;
  }
  return `FASE ${stageId} — ${stageName.toUpperCase()}`;
}

// ============================================================================
// PARTE A — Sequência de Largada Arcade ("3" -> "2" -> "1" -> "GO!")
// ============================================================================

export const LAUNCH_STEP_DURATION_SEC = 0.6; // 600ms por etapa
export const LAUNCH_RAMP_DURATION_SEC = 1.5; // 1.5s aceleração suave + zona segura de tráfego
export const LAUNCH_SAFE_TRAFFIC_ZONE_PX = 300; // 300px livres à frente do jogador

export type LaunchPhase = 'countdown' | 'go_ramp' | 'done';
export type LaunchDisplayLabel = '3' | '2' | '1' | 'GO!';

export interface LaunchSequenceState {
  phase: LaunchPhase;
  stepIndex: number; // 0='3', 1='2', 2='1', 3='GO!'
  stepElapsed: number;
  goRampElapsed: number;
  controlsLocked: boolean;
  timerPaused: boolean;
  safeTrafficZoneActive: boolean;
  displayText: LaunchDisplayLabel | null;
  displayAlpha: number;
  displayScale: number;
}

export interface LaunchStepResult {
  state: LaunchSequenceState;
  stepChanged: boolean;
  justReleasedGo: boolean;
  rampProgress: number; // 0..1 durante os 1.5s após "GO!"
  rampEase: number; // curva suave 0..1 para aceleração de 0 até cruzeiro
}

const LAUNCH_LABELS: readonly LaunchDisplayLabel[] = ['3', '2', '1', 'GO!'];

function computeLaunchStepVisuals(elapsedInStep: number): { alpha: number; scale: number } {
  const t = clamp01(elapsedInStep / LAUNCH_STEP_DURATION_SEC);
  // Pop-in rápido nos primeiros 12% do passo
  if (t < 0.12) {
    const k = t / 0.12;
    return {
      alpha: 0.55 + 0.45 * k,
      scale: 1.24 - 0.24 * k,
    };
  }
  // Leitura nítida até 62%, seguido de fade-out suave antes do próximo passo
  if (t <= 0.62) {
    return { alpha: 1, scale: 1 };
  }
  const fadeT = clamp01((t - 0.62) / 0.38);
  const smoothFade = 1 - fadeT * fadeT * (3 - 2 * fadeT);
  return {
    alpha: smoothFade,
    scale: 1 + 0.08 * fadeT,
  };
}

export function createLaunchSequenceState(active = true): LaunchSequenceState {
  if (!active) {
    return {
      phase: 'done',
      stepIndex: 4,
      stepElapsed: 0,
      goRampElapsed: LAUNCH_RAMP_DURATION_SEC,
      controlsLocked: false,
      timerPaused: false,
      safeTrafficZoneActive: false,
      displayText: null,
      displayAlpha: 0,
      displayScale: 1,
    };
  }
  const vis = computeLaunchStepVisuals(0);
  return {
    phase: 'countdown',
    stepIndex: 0,
    stepElapsed: 0,
    goRampElapsed: 0,
    controlsLocked: true,
    timerPaused: true,
    safeTrafficZoneActive: true,
    displayText: '3',
    displayAlpha: vis.alpha,
    displayScale: vis.scale,
  };
}

export function computeLaunchCruiseEase(rampProgress: number): number {
  const t = clamp01(rampProgress);
  const smoothstep = t * t * (3 - 2 * t);
  const easeOutQuad = 1 - (1 - t) * (1 - t);
  return clamp01(smoothstep * 0.35 + easeOutQuad * 0.65);
}

export function stepLaunchSequence(
  prev: LaunchSequenceState,
  dt: number
): LaunchStepResult {
  const safeDt = Math.max(0, dt);
  if (prev.phase === 'done') {
    return {
      state: prev,
      stepChanged: false,
      justReleasedGo: false,
      rampProgress: 1,
      rampEase: 1,
    };
  }

  if (prev.phase === 'countdown') {
    let stepIndex = prev.stepIndex;
    let stepElapsed = prev.stepElapsed + safeDt;
    let stepChanged = false;

    while (stepElapsed >= LAUNCH_STEP_DURATION_SEC && stepIndex < 3) {
      stepElapsed -= LAUNCH_STEP_DURATION_SEC;
      stepIndex += 1;
      stepChanged = true;
    }

    // Ao atingir etapa 3 ("GO!"), libera controles e cronômetro imediatamente
    if (stepIndex >= 3) {
      const goElapsed = clamp01(stepElapsed / LAUNCH_RAMP_DURATION_SEC) * LAUNCH_RAMP_DURATION_SEC;
      const showGo = stepElapsed < LAUNCH_STEP_DURATION_SEC;
      const vis = showGo ? computeLaunchStepVisuals(stepElapsed) : { alpha: 0, scale: 1 };
      const rampProgress = clamp01(goElapsed / LAUNCH_RAMP_DURATION_SEC);
      return {
        state: {
          phase: 'go_ramp',
          stepIndex: 3,
          stepElapsed,
          goRampElapsed: goElapsed,
          controlsLocked: false,
          timerPaused: false,
          safeTrafficZoneActive: true,
          displayText: showGo ? 'GO!' : null,
          displayAlpha: vis.alpha,
          displayScale: vis.scale,
        },
        stepChanged: true,
        justReleasedGo: true,
        rampProgress,
        rampEase: computeLaunchCruiseEase(rampProgress),
      };
    }

    const vis = computeLaunchStepVisuals(stepElapsed);
    return {
      state: {
        phase: 'countdown',
        stepIndex,
        stepElapsed,
        goRampElapsed: 0,
        controlsLocked: true,
        timerPaused: true,
        safeTrafficZoneActive: true,
        displayText: LAUNCH_LABELS[stepIndex] ?? '3',
        displayAlpha: vis.alpha,
        displayScale: vis.scale,
      },
      stepChanged,
      justReleasedGo: false,
      rampProgress: 0,
      rampEase: 0,
    };
  }

  // Fase 'go_ramp': controles e cronômetro liberados; exibe "GO!" por 600ms e mantém rampa + zona segura por 1.5s
  const nextGoRamp = prev.goRampElapsed + safeDt;
  const nextStepElapsed = prev.stepElapsed + safeDt;
  const showGo = nextStepElapsed < LAUNCH_STEP_DURATION_SEC;
  const vis = showGo ? computeLaunchStepVisuals(nextStepElapsed) : { alpha: 0, scale: 1 };

  if (nextGoRamp >= LAUNCH_RAMP_DURATION_SEC) {
    return {
      state: createLaunchSequenceState(false),
      stepChanged: false,
      justReleasedGo: false,
      rampProgress: 1,
      rampEase: 1,
    };
  }

  const rampProgress = clamp01(nextGoRamp / LAUNCH_RAMP_DURATION_SEC);
  return {
    state: {
      phase: 'go_ramp',
      stepIndex: 3,
      stepElapsed: nextStepElapsed,
      goRampElapsed: nextGoRamp,
      controlsLocked: false,
      timerPaused: false,
      safeTrafficZoneActive: true,
      displayText: showGo ? 'GO!' : null,
      displayAlpha: vis.alpha,
      displayScale: vis.scale,
    },
    stepChanged: false,
    justReleasedGo: false,
    rampProgress,
    rampEase: computeLaunchCruiseEase(rampProgress),
  };
}

export function isLaunchSafeTrafficZoneActive(state: LaunchSequenceState): boolean {
  return state.safeTrafficZoneActive && state.phase !== 'done';
}

export function renderLaunchCountdownOverlay(
  ctx: CanvasRenderingContext2D,
  state: LaunchSequenceState,
  canvasW: number,
  canvasH: number,
  horizonBottomY: number,
  formatFont: (sizePx: number, bold?: boolean) => string
): void {
  if (!state.displayText || state.displayAlpha <= 0.01) return;

  const cx = Math.round(canvasW * 0.5);
  const cy = Math.round(horizonBottomY + (canvasH - horizonBottomY) * 0.41);
  const isGo = state.displayText === 'GO!';

  const fillColor =
    state.displayText === '3'
      ? '#ef4444'
      : state.displayText === '2'
        ? '#f59e0b'
        : state.displayText === '1'
          ? '#facc15'
          : '#22c55e';
  const hiColor =
    state.displayText === '3'
      ? '#fecaca'
      : state.displayText === '2'
        ? '#fef08a'
        : state.displayText === '1'
          ? '#fef9c3'
          : '#bbf7d0';

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = clamp01(state.displayAlpha);

  // Semáforo arcade pixel art compacto acima da contagem
  const housingW = 74;
  const housingH = 18;
  const hx = Math.round(cx - housingW * 0.5);
  const hy = Math.round(cy - 48);
  ctx.fillStyle = '#090b10';
  ctx.fillRect(hx - 2, hy - 2, housingW + 4, housingH + 4);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(hx, hy, housingW, housingH);
  ctx.strokeStyle = isGo ? '#22c55e' : '#64748b';
  ctx.lineWidth = 1;
  ctx.strokeRect(hx + 0.5, hy + 0.5, housingW - 1, housingH - 1);

  const lampColors = ['#ef4444', '#f59e0b', '#facc15'];
  for (let i = 0; i < 3; i++) {
    const lx = hx + 9 + i * 22;
    const ly = hy + 4;
    const lit = isGo || i <= state.stepIndex;
    ctx.fillStyle = '#090b10';
    ctx.fillRect(lx - 1, ly - 1, 14, 12);
    ctx.fillStyle = lit ? (isGo ? '#22c55e' : lampColors[i]) : '#334155';
    ctx.fillRect(lx, ly, 12, 10);
    if (lit) {
      ctx.fillStyle = isGo ? '#dcfce7' : '#ffffff';
      ctx.fillRect(lx + 2, ly + 2, 4, 2);
    }
  }

  // Número / "GO!" centralizado em fonte pixel art grande com contorno espesso e sombra projetada
  ctx.translate(cx, cy + 4);
  ctx.scale(state.displayScale, state.displayScale);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'miter';
  ctx.font = formatFont(isGo ? 46 : 54, true);

  // Sombra pixelada dura
  ctx.fillStyle = '#090b10';
  ctx.fillText(state.displayText, 4, 5);

  // Contorno escuro espesso para leitura garantida em pistas claras e noturnas
  ctx.strokeStyle = '#090b10';
  ctx.lineWidth = 7;
  ctx.strokeText(state.displayText, 0, 0);

  // Preenchimento vibrante
  ctx.fillStyle = fillColor;
  ctx.fillText(state.displayText, 0, 0);

  // Realce superior 16-bit
  ctx.strokeStyle = hiColor;
  ctx.lineWidth = 1.5;
  ctx.strokeText(state.displayText, 0, -1);

  ctx.restore();
}

// ============================================================================
// PARTE B — Transição de Bioma com Pórtico Pixel Art + Crossfade Linear 500ms
// ============================================================================

export const BIOME_CROSSFADE_DURATION_SEC = 0.5; // 500ms

export interface BiomePortalTransitionState {
  biomeName: string;
  portalY: number;
  crossfadeElapsed: number;
  crossfadeDuration: number;
  fromPalette: StagePalette;
  toPalette: StagePalette;
  fromNightAlpha: number;
  toNightAlpha: number;
  fromSkyTop: string;
  toSkyTop: string;
  portalAlpha: number;
  portalVisible: boolean;
}

export interface BiomePortalStepResult {
  next: BiomePortalTransitionState | null;
  palette: StagePalette;
  nightAlpha: number;
  skyTop: string;
  crossfadeProgress: number; // 0..1 linear
  completed: boolean;
}

export function createBiomePortalTransition(params: {
  biomeName: string;
  fromPalette: StagePalette;
  toPalette: StagePalette;
  fromNightAlpha: number;
  toNightAlpha: number;
  fromSkyTop: string;
  toSkyTop: string;
  startY: number;
  crossfadeDuration?: number;
}): BiomePortalTransitionState {
  return {
    biomeName: params.biomeName.toUpperCase(),
    portalY: params.startY,
    crossfadeElapsed: 0,
    crossfadeDuration: Math.max(0.1, params.crossfadeDuration ?? BIOME_CROSSFADE_DURATION_SEC),
    fromPalette: params.fromPalette,
    toPalette: params.toPalette,
    fromNightAlpha: params.fromNightAlpha,
    toNightAlpha: params.toNightAlpha,
    fromSkyTop: params.fromSkyTop,
    toSkyTop: params.toSkyTop,
    portalAlpha: 1,
    portalVisible: true,
  };
}

export function stepBiomePortalTransition(
  state: BiomePortalTransitionState,
  dt: number,
  scrollPxPerSec: number,
  canvasH: number
): BiomePortalStepResult {
  const safeDt = Math.max(0, dt);
  const nextPortalY = state.portalY + Math.max(0, scrollPxPerSec) * safeDt;
  const nextElapsed = state.crossfadeElapsed + safeDt;
  // Interpolação estritamente linear em 500ms (0..1)
  const t = clamp01(nextElapsed / state.crossfadeDuration);
  const palette = lerpStagePalette(state.fromPalette, state.toPalette, t);
  const nightAlpha = state.fromNightAlpha + (state.toNightAlpha - state.fromNightAlpha) * t;
  const skyTop = lerpHexColor(state.fromSkyTop, state.toSkyTop, t);

  if (t >= 1) {
    return {
      next: null,
      palette: state.toPalette,
      nightAlpha: state.toNightAlpha,
      skyTop: state.toSkyTop,
      crossfadeProgress: 1,
      completed: true,
    };
  }

  // Pórtico permanece nítido ao descer e faz fade-out suave nos últimos 20% do crossfade
  const portalFade = t > 0.8 ? clamp01(1 - (t - 0.8) / 0.2) : 1;
  const portalVisible = nextPortalY < canvasH + 44 && portalFade > 0.01;

  return {
    next: {
      ...state,
      portalY: nextPortalY,
      crossfadeElapsed: nextElapsed,
      portalAlpha: portalFade,
      portalVisible,
    },
    palette,
    nightAlpha,
    skyTop,
    crossfadeProgress: t,
    completed: false,
  };
}

export function renderBiomeTransitionPortal(
  ctx: CanvasRenderingContext2D,
  state: BiomePortalTransitionState,
  roadLeft: number,
  roadRight: number,
  roadCenter: number,
  animTime: number,
  formatFont: (sizePx: number, bold?: boolean) => string
): void {
  if (!state.portalVisible || state.portalAlpha <= 0.01) return;

  const y = Math.round(state.portalY);
  const left = Math.floor(roadLeft - 10);
  const right = Math.ceil(roadRight + 10);
  const width = Math.max(150, right - left);
  const cx = Math.round(roadCenter);
  const boxH = 30;
  const topY = y - Math.floor(boxH / 2);
  const accentColor = state.toPalette.groundHighlight || '#38bdf8';
  const blink = Math.floor(animTime * 10) % 2 === 0;

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = clamp01(state.portalAlpha);

  // Sombra projetada sobre o asfalto
  ctx.fillStyle = 'rgba(4, 6, 12, 0.45)';
  ctx.fillRect(left + 4, topY + 6, width, boxH);

  // Pilares laterais do pórtico pixel art
  ctx.fillStyle = '#090b10';
  ctx.fillRect(left - 6, topY - 2, 10, boxH + 12);
  ctx.fillRect(right - 4, topY - 2, 10, boxH + 12);
  ctx.fillStyle = '#475569';
  ctx.fillRect(left - 4, topY, 6, boxH + 8);
  ctx.fillRect(right - 2, topY, 6, boxH + 8);
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(left - 3, topY + 1, 2, boxH + 6);
  ctx.fillRect(right - 1, topY + 1, 2, boxH + 6);

  // Retângulo principal pixel art do pórtico
  ctx.fillStyle = '#090b10';
  ctx.fillRect(left - 2, topY - 2, width + 4, boxH + 4);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(left, topY, width, boxH);

  // Moldura dupla 16-bit com cor de destaque do próximo bioma
  ctx.fillStyle = accentColor;
  ctx.fillRect(left + 2, topY + 2, width - 4, 2);
  ctx.fillRect(left + 2, topY + boxH - 4, width - 4, 2);

  // Faixas laterais zebradas pixel art
  for (let sy = 0; sy < boxH - 8; sy += 4) {
    ctx.fillStyle = (sy / 4) % 2 === 0 ? accentColor : '#facc15';
    ctx.fillRect(left + 4, topY + 4 + sy, 4, 3);
    ctx.fillRect(right - 8, topY + 4 + sy, 4, 3);
  }

  // Faróis de sinalização no topo do pórtico
  ctx.fillStyle = blink ? '#facc15' : '#38bdf8';
  ctx.fillRect(left + 10, topY - 5, 6, 3);
  ctx.fillRect(right - 16, topY - 5, 6, 3);

  // Subtítulo pequeno + nome do próximo bioma em pixel art centralizado
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = formatFont(7, true);
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('PRÓXIMO BIOMA', cx, topY + 9);

  const maxLabelW = width - 26;
  let fontSize = 11;
  ctx.font = formatFont(fontSize, true);
  while (fontSize > 7 && ctx.measureText(state.biomeName).width > maxLabelW) {
    fontSize -= 1;
    ctx.font = formatFont(fontSize, true);
  }
  ctx.fillStyle = '#090b10';
  ctx.fillText(state.biomeName, cx + 1, topY + 21);
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(state.biomeName, cx, topY + 20);

  ctx.restore();
}

