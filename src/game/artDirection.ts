import { AnyTrackId, BonusTrackId, CarId, StageId } from './types';

export const HORIZON_HEIGHT_PX = 36;
export const DROP_SHADOW_OFFSET_X = 6;
export const DROP_SHADOW_OFFSET_Y = 8;

/** Subtle 4% camera zoom-out when Nitro is firing so players see further ahead at 470+ km/h. */
export const NITRO_ZOOM_OUT_SCALE = 0.96;

/**
 * Smoothly interpolates viewport camera zoom between 1.0 (normal) and 0.96 (4% zoom-out on Nitro).
 */
export function computeNitroCameraZoom(
  currentZoom: number,
  nosActive: boolean,
  dt: number
): number {
  const target = nosActive ? NITRO_ZOOM_OUT_SCALE : 1.0;
  const clampedDt = Math.max(0, Math.min(0.1, dt));
  const rate = nosActive ? 7.5 : 5.5;
  const next = currentZoom + (target - currentZoom) * Math.min(1, clampedDt * rate);
  if (Math.abs(next - target) < 0.0005) return target;
  return next;
}

export type CarExclusiveAnimKind =
  | 'supercharger_pulse'
  | 'led_scanner'
  | 'electric_coils'
  | 'champs_53'
  | 'siren_bar'
  | 'plasma_thrusters'
  | 'none';

/**
 * Maps signature cars to their exclusive real-time mechanical pixel animations.
 */
export function getCarExclusiveAnimKind(carId: CarId): CarExclusiveAnimKind {
  switch (carId) {
    case 'blackbird_v8':
    case 'dominator_rt':
    case 'war_rig_v8':
      return 'supercharger_pulse';
    case 'shadow_2000':
      return 'led_scanner';
    case 'chrono_85':
      return 'electric_coils';
    case 'champs_53':
      return 'champs_53';
    case 'ecto_59':
    case 'enforcer_swat':
      return 'siren_bar';
    case 'hyperion_2099':
    case 'cyber_katana':
    case 'omega_prototype':
      return 'plasma_thrusters';
    default:
      return 'none';
  }
}

/**
 * Renders a car's exclusive live mechanical animation in local top-down sprite space
 * (centered at 0,0 before scale). Used identically on track, Garage Showroom, and Dossier bay.
 */
export function drawCarExclusiveOverlay(
  ctx: CanvasRenderingContext2D,
  carId: CarId,
  animTime: number,
  spriteW: number,
  spriteH: number,
  rpm = 0.55
): void {
  const kind = getCarExclusiveAnimKind(carId);
  if (kind === 'none') return;

  const halfH = Math.floor(spriteH / 2);

  if (kind === 'supercharger_pulse') {
    // Exposed chrome blower vibrates with engine RPM + red intake butterfly valves flash
    const rate = 14 + rpm * 18;
    const pulse = Math.sin(animTime * rate);
    const vibY = pulse > 0.35 ? -1 : 0;
    const intakeOpen = Math.floor(animTime * (10 + rpm * 12)) % 2 === 0;
    ctx.fillStyle = '#090b10';
    ctx.fillRect(-4, -halfH + 4 + vibY, 8, 9);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(-3, -halfH + 5 + vibY, 6, 7);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-2, -halfH + 5 + vibY, 4, 2);
    // Red butterfly throttle valves
    ctx.fillStyle = intakeOpen ? '#ef4444' : '#991b1b';
    ctx.fillRect(-2, -halfH + 4 + vibY, 1, 2);
    ctx.fillRect(1, -halfH + 4 + vibY, 1, 2);
    // Specular chrome gleam
    if (pulse > 0.1) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.fillRect(-2, -halfH + 8 + vibY, 4, 1);
    }
    return;
  }

  if (kind === 'led_scanner') {
    const sweep = Math.round(Math.sin(animTime * 9.5) * 5);
    ctx.fillStyle = 'rgba(239, 68, 68, 0.48)';
    ctx.fillRect(sweep - 4, -halfH, 8, 3);
    ctx.fillStyle = '#ff1f3d';
    ctx.fillRect(sweep - 2, -halfH, 4, 2);
    ctx.fillStyle = '#fecaca';
    ctx.fillRect(sweep - 1, -halfH, 2, 1);
    return;
  }

  if (kind === 'electric_coils') {
    const tick = Math.floor(animTime * 20);
    const glow = 0.5 + 0.5 * Math.sin(animTime * 15);
    ctx.fillStyle = `rgba(56, 189, 248, ${(0.35 + glow * 0.45).toFixed(2)})`;
    ctx.fillRect(-9, 5, 4, 9);
    ctx.fillRect(5, 5, 4, 9);
    // Animated blue flux arcs across rear coils
    ctx.fillStyle = tick % 2 === 0 ? '#a5f3fc' : '#38bdf8';
    ctx.fillRect(-7, 6 + (tick % 5), 2, 2);
    ctx.fillRect(5, 10 - (tick % 5), 2, 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(tick % 2 === 0 ? -3 : 1, 8, 3, 1);
    return;
  }

  if (kind === 'champs_53') {
    // Crisp high-contrast racing #53 badge on the white roof roundel
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-4, -2, 8, 7);
    ctx.fillStyle = '#0f172a';
    // Pixel '5' (left)
    ctx.fillRect(-3, -1, 3, 1);
    ctx.fillRect(-3, 0, 1, 2);
    ctx.fillRect(-3, 1, 3, 1);
    ctx.fillRect(-1, 2, 1, 2);
    ctx.fillRect(-3, 3, 3, 1);
    // Pixel '3' (right)
    ctx.fillRect(1, -1, 3, 1);
    ctx.fillRect(3, 0, 1, 4);
    ctx.fillRect(1, 1, 3, 1);
    ctx.fillRect(1, 3, 3, 1);
    return;
  }

  if (kind === 'siren_bar') {
    const flash = Math.floor(animTime * 14) % 2 === 0;
    const sirenColor = flash ? '#38bdf8' : '#ef4444';
    ctx.fillStyle = flash ? 'rgba(56, 189, 248, 0.38)' : 'rgba(239, 68, 68, 0.38)';
    ctx.fillRect(-9, -4, 18, 7);
    ctx.fillStyle = sirenColor;
    ctx.fillRect(flash ? -6 : 1, -2, 5, 3);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(flash ? -5 : 2, -1, 2, 1);
    return;
  }

  if (kind === 'plasma_thrusters') {
    const pulse = 0.55 + 0.45 * Math.sin(animTime * 22);
    const isHyper = carId === 'hyperion_2099';
    const outer = isHyper ? '#f472b6' : '#22d3ee';
    const inner = isHyper ? '#fdf4ff' : '#ecfeff';
    ctx.fillStyle = outer;
    ctx.globalAlpha = 0.55 + pulse * 0.4;
    ctx.fillRect(-Math.floor(spriteW / 2) + 1, 4, 2, 10);
    ctx.fillRect(Math.floor(spriteW / 2) - 3, 4, 2, 10);
    // Twin pulsing plasma rear nozzles
    ctx.fillRect(-5, halfH - 2, 3, 3 + Math.round(pulse * 2));
    ctx.fillRect(2, halfH - 2, 3, 3 + Math.round(pulse * 2));
    ctx.fillStyle = inner;
    ctx.fillRect(-4, halfH - 1, 1, 2);
    ctx.fillRect(3, halfH - 1, 1, 2);
    ctx.globalAlpha = 1;
  }
}

/**
 * Computes horizontal parallax offset (in px) for the 36px SNES panoramic horizon.
 * Slides strictly INVERSELY to upcoming road curvature so players visually anticipate turns.
 */
export function computeHorizonParallaxX(
  upcomingCurveOffset: number,
  playerOffsetFromCenter: number,
  tileWidth = 640
): number {
  const raw = -upcomingCurveOffset * 1.35 - playerOffsetFromCenter * 0.16;
  const wrapped = ((raw % tileWidth) + tileWidth) % tileWidth;
  return Math.round(wrapped);
}

/**
 * Selects distinct left/right prop indices from a 5-sprite sector catalog
 * so adjacent slots never repeat identically.
 */
export function pickSidePropIndices(
  tileId: number,
  catalogLength = 5
): { leftIdx: number; rightIdx: number } {
  const len = Math.max(1, catalogLength);
  const norm = ((tileId % len) + len) % len;
  const leftIdx = (norm * 3 + 1) % len;
  let rightIdx = (norm * 2 + 3) % len;
  if (len > 1 && rightIdx === leftIdx) {
    rightIdx = (rightIdx + 1) % len;
  }
  return { leftIdx, rightIdx };
}

/**
 * Determines whether subtle rubber tire-scrub marks should render on the asphalt
 * at the entry/apex of pronounced diagonal curves.
 */
export function shouldDrawCurveScrubMark(curveSlope: number): boolean {
  return Math.abs(curveSlope) >= 0.12;
}

/**
 * Kinetic edge speed lines appear whenever speed exceeds 400 km/h or Nitro is active.
 */
export function shouldShowKineticSpeedLines(speedKmh: number, nosActive: boolean): boolean {
  return speedKmh > 400 || nosActive;
}

export function computeSpeedLineCount(speedKmh: number, nosActive: boolean): number {
  if (nosActive) return 22;
  if (speedKmh > 440) return 16;
  if (speedKmh > 400) return 12;
  return 0;
}

/**
 * Returns subtle visual lateral chassis lean (-2..+2 px) when steering.
 */
export function getBodyRollOffsetPx(steerAngle: number): number {
  if (Math.abs(steerAngle) < 0.08) return 0;
  const clamped = Math.max(-1, Math.min(1, steerAngle));
  return Math.round(clamped * 2);
}

export interface HorizonSkyPalette {
  top: string;
  mid: string;
  bottom: string;
  haze: string;
}

export const STAGE_HORIZON_SKY: Record<StageId, HorizonSkyPalette> = {
  // 01. Ocean Drive '86 (Miami neon sunset)
  1: { top: '#1e1b4b', mid: '#7e22ce', bottom: '#f97316', haze: '#f472b6' },
  // 02. Rota 66: Cânion Vermelho (Arizona red desert sunset)
  2: { top: '#451a03', mid: '#b45309', bottom: '#f97316', haze: '#fde047' },
  // 03. Pinheiros de Oregon (Pacific Northwest misty pines)
  3: { top: '#134e4a', mid: '#475569', bottom: '#cbd5e1', haze: '#99f6e4' },
  // 04. Via Expressa Neon (Los Angeles night metropolis)
  4: { top: '#090314', mid: '#3b0764', bottom: '#be185d', haze: '#22d3ee' },
  // 05. Circuito Zona Sul (Rio night coast)
  5: { top: '#04091a', mid: '#0f2747', bottom: '#1e3a8a', haze: '#fbbf24' },
  // 06. Floresta Negra (Germany misty light rain forest)
  6: { top: '#05140e', mid: '#143326', bottom: '#2d4f41', haze: '#94a3b8' },
  // 07. Riviera de Mônaco (Mediterranean coast twilight)
  7: { top: '#0f172a', mid: '#1d4ed8', bottom: '#38bdf8', haze: '#fef08a' },
  // 08. Autobahn Noturna (Germany night expressway)
  8: { top: '#050811', mid: '#1e293b', bottom: '#475569', haze: '#fde68a' },
  // 09. Passo Stelvio (Italian Alpine pass dusk)
  9: { top: '#0b1320', mid: '#1e293b', bottom: '#64748b', haze: '#bae6fd' },
  // 10. Barra da Tijuca - Joá (Rio sunlit coast)
  10: { top: '#0369a1', mid: '#0ea5e9', bottom: '#fde68a', haze: '#34d399' },
  // 11. Wangan Express (Tokyo bay midnight)
  11: { top: '#020617', mid: '#0f172a', bottom: '#1d4ed8', haze: '#22d3ee' },
  // 12. Monte Haruna - Touge (Japan moonlight touge)
  12: { top: '#020617', mid: '#1e293b', bottom: '#475569', haze: '#e2e8f0' },
  // 13. Distrito Neon (Hong Kong rainy neon night)
  13: { top: '#04030f', mid: '#2e1065', bottom: '#9d174d', haze: '#22d3ee' },
  // 14. Outback Escarlate (Australian red outback heat)
  14: { top: '#3b0d06', mid: '#9a3412', bottom: '#ea580c', haze: '#fde047' },
  // 15. Centro RJ Noturno (Rio urban night skyline)
  15: { top: '#050814', mid: '#1e1b4b', bottom: '#8A1538', haze: '#fbbf24' },
  // 16. Cordilheira dos Andes (High-altitude mountain pass)
  16: { top: '#0c2340', mid: '#3b5998', bottom: '#cbd5e1', haze: '#fde68a' },
  // 17. Dunas de Dubai (Golden desert heat)
  17: { top: '#431407', mid: '#c2410c', bottom: '#fbbf24', haze: '#fef08a' },
  // 18. Fiordes do Norte (Cold Nordic aurora coast)
  18: { top: '#020617', mid: '#064e3b', bottom: '#0f766e', haze: '#34d399' },
  // 19. Bosque Sombrio (Canada storm night forest)
  19: { top: '#06040f', mid: '#1e1b4b', bottom: '#3b0764', haze: '#a78bfa' },
  // 20. Santa Teresa - Mirante (Rio golden hillside sunset)
  20: { top: '#1e293b', mid: '#9a3412', bottom: '#f59e0b', haze: '#fde68a' },
  // 21. Desfiladeiro de Nevada (Apocalyptic orange canyon)
  21: { top: '#270a02', mid: '#7c2d12', bottom: '#ea580c', haze: '#facc15' },
  // 22. Túnel do Mont Blanc (Deep alpine tunnel night)
  22: { top: '#020617', mid: '#0f172a', bottom: '#155e75', haze: '#fb923c' },
  // 23. Viaduto do Abismo (San Francisco misty suspension bridge)
  23: { top: '#0369a1', mid: '#38bdf8', bottom: '#bae6fd', haze: '#fde047' },
  // 24. Pico da Agulha (Swiss alpine peak aurora)
  24: { top: '#020617', mid: '#1e3a5f', bottom: '#94a3b8', haze: '#67e8f9' },
  // 25. APEX World Finale (Championship midnight gold/crimson)
  25: { top: '#020617', mid: '#311042', bottom: '#991b1b', haze: '#facc15' },
};

export const BONUS_HORIZON_SKY: Record<BonusTrackId, HorizonSkyPalette> = {
  // 26 (b1). Autobahn Fantasma (Night overdrive highway)
  b1: { top: '#09021c', mid: '#4c1d95', bottom: '#db2777', haze: '#22d3ee' },
  // 27 (b2). Touge dos Deuses (Lightning storm mountain)
  b2: { top: '#020617', mid: '#0c2747', bottom: '#0284c7', haze: '#67e8f9' },
  // 28 (b3). Fuga do Cânion 666 (Volcanic lava gorge)
  b3: { top: '#1c0503', mid: '#7f1d1d', bottom: '#ea580c', haze: '#facc15' },
  // 29 (b4). Rali da Meia-Noite (Scandinavian misty forest twilight)
  b4: { top: '#020617', mid: '#064e3b', bottom: '#0d9488', haze: '#5eead4' },
  // 30 (b5). Copa Tricolor - Serra da Tijuca (Rio coastal mountain sunset)
  b5: { top: '#0f172a', mid: '#8A1538', bottom: '#f59e0b', haze: '#34d399' },
  // 31 (rio_de_janeiro). Circuito Rio de Janeiro (Zona Sul / Tijuca / Barra)
  rio_de_janeiro: { top: '#38bdf8', mid: '#fb923c', bottom: '#fed7aa', haze: '#bae6fd' },
};

export function getHorizonSkyPalette(trackId: AnyTrackId): HorizonSkyPalette {
  if (typeof trackId === 'string') {
    return BONUS_HORIZON_SKY[trackId] ?? BONUS_HORIZON_SKY.b1;
  }
  return STAGE_HORIZON_SKY[trackId] ?? STAGE_HORIZON_SKY[1];
}
