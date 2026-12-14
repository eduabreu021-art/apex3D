export interface ArcadeExplosionParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  kind: 'flash' | 'fireball' | 'ember' | 'smoke' | 'ring';
}

export interface ArcadeExplosionInstance {
  x: number;
  y: number;
  scale: number;
  elapsed: number;
  duration: number;
  particles: ArcadeExplosionParticle[];
}

export interface ArcadeExplosionSystemState {
  explosions: ArcadeExplosionInstance[];
  shakeTimer: number;
  shakeDuration: number;
  shakeAmplitude: number;
  shakeOffsetX: number;
  shakeOffsetY: number;
}

export function createArcadeExplosionSystemState(): ArcadeExplosionSystemState {
  return {
    explosions: [],
    shakeTimer: 0,
    shakeDuration: 0.28,
    shakeAmplitude: 0,
    shakeOffsetX: 0,
    shakeOffsetY: 0,
  };
}

export function resetArcadeExplosionSystem(state: ArcadeExplosionSystemState): void {
  state.explosions.length = 0;
  state.shakeTimer = 0;
  state.shakeAmplitude = 0;
  state.shakeOffsetX = 0;
  state.shakeOffsetY = 0;
}

export const MAX_ACTIVE_EXPLOSION_PARTICLES = 120;

function enforceExplosionParticleCap(state: ArcadeExplosionSystemState): void {
  let totalParticles = 0;
  for (let i = 0; i < state.explosions.length; i++) {
    totalParticles += state.explosions[i].particles.length;
  }
  while (totalParticles > MAX_ACTIVE_EXPLOSION_PARTICLES && state.explosions.length > 0) {
    const oldest = state.explosions[0];
    const excess = totalParticles - MAX_ACTIVE_EXPLOSION_PARTICLES;
    if (oldest.particles.length <= excess) {
      totalParticles -= oldest.particles.length;
      state.explosions.shift();
    } else {
      oldest.particles.splice(0, excess);
      totalParticles -= excess;
    }
  }
}

export function triggerArcadeExplosion(
  state: ArcadeExplosionSystemState,
  x: number,
  y: number,
  options?: { scale?: number; triggerShake?: boolean }
): number {
  const scale = Math.max(0.5, Math.min(2.2, options?.scale ?? 1));
  const triggerShake = options?.triggerShake !== false;

  const particles: ArcadeExplosionParticle[] = [];
  const fireColors = ['#ffffff', '#fef08a', '#facc15', '#f97316', '#ef4444'];
  const smokeColors = ['#475569', '#334155', '#1e293b'];

  // Core fireball bursts
  const fireballCount = Math.round(10 * scale);
  for (let i = 0; i < fireballCount; i++) {
    const angle = (Math.PI * 2 * i) / fireballCount + (Math.random() - 0.5) * 0.45;
    const speed = (28 + Math.random() * 68) * scale;
    const maxLife = 0.24 + Math.random() * 0.22;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: Math.round((5 + Math.random() * 5) * scale),
      color: fireColors[i % fireColors.length],
      life: maxLife,
      maxLife,
      kind: 'fireball',
    });
  }

  // Fast pixel embers
  const emberCount = Math.round(12 * scale);
  for (let i = 0; i < emberCount; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = (75 + Math.random() * 140) * scale;
    const maxLife = 0.28 + Math.random() * 0.24;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: Math.max(2, Math.round(2.5 * scale)),
      color: i % 2 === 0 ? '#fde047' : '#fb923c',
      life: maxLife,
      maxLife,
      kind: 'ember',
    });
  }

  // Dark 16-bit smoke puffs
  const smokeCount = Math.round(7 * scale);
  for (let i = 0; i < smokeCount; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = (18 + Math.random() * 44) * scale;
    const maxLife = 0.42 + Math.random() * 0.25;
    particles.push({
      x: x + (Math.random() - 0.5) * 8 * scale,
      y: y + (Math.random() - 0.5) * 8 * scale,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 18,
      size: Math.round((6 + Math.random() * 5) * scale),
      color: smokeColors[i % smokeColors.length],
      life: maxLife,
      maxLife,
      kind: 'smoke',
    });
  }

  while (state.explosions.length >= 12) {
    state.explosions.shift();
  }
  state.explosions.push({
    x,
    y,
    scale,
    elapsed: 0,
    duration: 0.65,
    particles,
  });
  enforceExplosionParticleCap(state);

  if (triggerShake) {
    state.shakeDuration = 0.26;
    state.shakeTimer = state.shakeDuration;
    state.shakeAmplitude = Math.max(state.shakeAmplitude, Math.min(8, 4.5 * scale));
  }

  // Brief arcade hitstop (seconds)
  return scale >= 1.15 ? 0.045 : 0.028;
}

export function stepArcadeExplosionShake(state: ArcadeExplosionSystemState, dt: number): void {
  if (state.shakeTimer <= 0) {
    state.shakeTimer = 0;
    state.shakeAmplitude = 0;
    state.shakeOffsetX = 0;
    state.shakeOffsetY = 0;
    return;
  }
  state.shakeTimer = Math.max(0, state.shakeTimer - dt);
  const ratio = state.shakeDuration > 0 ? state.shakeTimer / state.shakeDuration : 0;
  const mag = state.shakeAmplitude * ratio;
  state.shakeOffsetX = Math.round((Math.random() - 0.5) * 2 * mag);
  state.shakeOffsetY = Math.round((Math.random() - 0.5) * 2 * mag);
}

export function stepArcadeExplosions(
  state: ArcadeExplosionSystemState,
  dt: number,
  scrollPxPerSec = 0
): void {
  stepArcadeExplosionShake(state, dt);

  for (let i = state.explosions.length - 1; i >= 0; i--) {
    const exp = state.explosions[i];
    exp.elapsed += dt;
    exp.y += scrollPxPerSec * 0.45 * dt;

    for (let j = exp.particles.length - 1; j >= 0; j--) {
      const p = exp.particles[j];
      p.life -= dt;
      if (p.life <= 0) {
        exp.particles.splice(j, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += (p.vy + scrollPxPerSec * 0.45) * dt;
      p.vx *= Math.exp(-3.5 * dt);
      p.vy *= Math.exp(-3.5 * dt);
    }

    if (exp.elapsed >= exp.duration && exp.particles.length === 0) {
      state.explosions.splice(i, 1);
    }
  }
  enforceExplosionParticleCap(state);
}

export function getArcadeExplosionShakeOffset(state: ArcadeExplosionSystemState): {
  x: number;
  y: number;
} {
  return {
    x: state.shakeOffsetX,
    y: state.shakeOffsetY,
  };
}

export function renderArcadeExplosions(
  ctx: CanvasRenderingContext2D,
  state: ArcadeExplosionSystemState,
  canvasHeight = 800
): void {
  if (state.explosions.length === 0) return;

  const minVisibleY = -250;
  const maxVisibleY = canvasHeight + 250;

  ctx.save();
  ctx.shadowBlur = 0;
  for (let i = 0; i < state.explosions.length; i++) {
    const exp = state.explosions[i];
    if (exp.y < minVisibleY || exp.y > maxVisibleY) continue;

    // Initial shockwave ring & core flash
    if (exp.elapsed < 0.22) {
      const t = exp.elapsed / 0.22;
      const radius = (8 + t * 28) * exp.scale;
      ctx.strokeStyle = t < 0.45 ? '#ffffff' : '#facc15';
      ctx.lineWidth = Math.max(1.5, (1 - t) * 3.5);
      ctx.beginPath();
      ctx.arc(Math.round(exp.x), Math.round(exp.y), radius, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (let j = 0; j < exp.particles.length; j++) {
      const p = exp.particles[j];
      if (p.y < minVisibleY || p.y > maxVisibleY) continue;
      const alpha = Math.max(0, Math.min(1, p.life / Math.max(0.01, p.maxLife)));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      const half = p.size * 0.5;
      ctx.fillRect(Math.round(p.x - half), Math.round(p.y - half), Math.ceil(p.size), Math.ceil(p.size));
    }
  }
  ctx.restore();
}

export interface AmbientEffectOptions {
  width?: number;
  height?: number;
  playerX?: number;
  playerY?: number;
  scrollSpeed?: number;
  profileId?: string;
  progress?: number;
  sector1Weight?: number;
  sector2Weight?: number;
  sector3Weight?: number;
  tunnelWeight?: number;
}

interface AmbientParticle {
  x: number;
  y: number;
  w: number;
  h: number;
  speed: number;
  phase: number;
  color: string;
}

interface FixedBiomeParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  length: number;
  alpha: number;
  phase: number;
  variant: number;
}

type BiomeParticleCategory = 'desert_dust' | 'rain_storm' | 'snow_altitude' | 'tropical_forest' | 'urban_sparks';

interface ShimmerBand {
  yRatio: number;
  offsetY: number;
}

const MAX_AMBIENT_PARTICLES = 45;
const FIXED_BIOME_POOL_MAX = 42;
const CONFETTI_PALETTE_16BIT = [
  '#00f5ff',
  '#ff00ff',
  '#ffe600',
  '#00ff66',
  '#ff3b30',
  '#ff9500',
  '#a855f7',
  '#ffffff',
];

let activeEffectId = '';
let elapsedSec = 0;
let frameCounter = 0;
let lastFrameDtSec = 1 / 60;
const particlePool: AmbientParticle[] = Array.from({ length: MAX_AMBIENT_PARTICLES }, () => ({
  x: 0,
  y: 0,
  w: 1,
  h: 1,
  speed: 1,
  phase: 0,
  color: '#ffffff',
}));
let activeParticleCount = 0;

// Pool fixo pré-alocado de partículas ambientais por bioma (35–42 partículas, zero alocação por frame)
const fixedBiomePool: FixedBiomeParticle[] = Array.from({ length: FIXED_BIOME_POOL_MAX }, () => ({
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  size: 2,
  length: 10,
  alpha: 0.4,
  phase: 0,
  variant: 0,
}));
let activeBiomeCategory: BiomeParticleCategory | '' = '';
let activeBiomePoolCount = 0;
let lastBiomeInitW = 0;
let lastBiomeInitH = 0;

function resolveBiomeParticleCategory(profileId: string, effect: string): BiomeParticleCategory {
  if (
    effect === 'neon_rain' ||
    effect === 'rain_light' ||
    profileId === 'S10'
  ) {
    return 'rain_storm';
  }
  if (
    effect === 'snow_light' ||
    effect === 'snow_heavy' ||
    effect === 'altitude_wind' ||
    effect === 'alpine_clear' ||
    profileId === 'S09' ||
    profileId === 'S18' ||
    profileId === 'S24'
  ) {
    return 'snow_altitude';
  }
  if (
    effect === 'heat_shimmer' ||
    effect === 'heat_shimmer_intense' ||
    effect === 'desert_night' ||
    profileId === 'S02' ||
    profileId === 'S14' ||
    profileId === 'S17' ||
    profileId === 'S21'
  ) {
    return 'desert_dust';
  }
  if (
    profileId === 'S01' ||
    profileId === 'S03' ||
    profileId === 'S05' ||
    profileId === 'S06' ||
    profileId === 'S07' ||
    profileId === 'S13' ||
    profileId === 'S15' ||
    profileId === 'S16' ||
    profileId === 'S19' ||
    effect === 'sunset_tropical' ||
    effect === 'sunset' ||
    effect === 'golden_hour' ||
    effect === 'fog' ||
    effect === 'fog_heavy'
  ) {
    return 'tropical_forest';
  }
  return 'urban_sparks';
}

function initFixedBiomeParticlePool(
  category: BiomeParticleCategory,
  width: number,
  height: number
): void {
  activeBiomeCategory = category;
  lastBiomeInitW = width;
  lastBiomeInitH = height;

  const targetCount =
    category === 'rain_storm'
      ? 42
      : category === 'snow_altitude'
      ? 40
      : category === 'desert_dust'
      ? 38
      : 35;

  activeBiomePoolCount = Math.min(FIXED_BIOME_POOL_MAX, targetCount);

  for (let i = 0; i < activeBiomePoolCount; i++) {
    const slot = fixedBiomePool[i];
    const r1 = ((i * 73 + 19) % 100) / 100;
    const r2 = ((i * 41 + 53) % 100) / 100;
    const r3 = ((i * 29 + 11) % 100) / 100;
    slot.x = r1 * width;
    slot.y = r2 * height;
    slot.phase = r3 * Math.PI * 2;
    slot.variant = i % 3;

    if (category === 'desert_dust') {
      slot.vx = 2.4 + r3 * 2.2;
      slot.vy = 3.2 + r1 * 2.6;
      slot.size = 1.2 + (i % 3) * 0.7;
      slot.length = 7 + (i % 4) * 3;
      slot.alpha = 0.22 + r2 * 0.24;
    } else if (category === 'rain_storm') {
      slot.vx = 1.8 + r3 * 0.8;
      slot.vy = 9.5 + r1 * 4.5;
      slot.size = 1.15;
      slot.length = 15 + (i % 4) * 4;
      slot.alpha = 0.28 + r2 * 0.22;
    } else if (category === 'snow_altitude') {
      slot.vx = 0.7 + (r3 - 0.35) * 1.1;
      slot.vy = 2.0 + r1 * 2.1;
      slot.size = 1.5 + (i % 4) * 0.65;
      slot.length = slot.size;
      slot.alpha = 0.52 + r2 * 0.34;
    } else {
      // tropical_forest / urban_sparks: folhas isoladas ocasionais ou brisa luminosa sutil
      slot.vx = 0.55 + (r3 - 0.4) * 0.9;
      slot.vy = 1.6 + r1 * 1.8;
      slot.size = i % 5 === 0 ? 3.2 : 1.6;
      slot.length = slot.size * 1.6;
      slot.alpha = i % 5 === 0 ? 0.48 : 0.24 + r2 * 0.18;
    }
  }
}

function stepAndRenderFixedBiomeParticles(
  ctx: CanvasRenderingContext2D,
  category: BiomeParticleCategory,
  width: number,
  height: number,
  frameScale: number,
  scrollSpeed: number,
  timeSec: number
): void {
  if (
    category !== activeBiomeCategory ||
    Math.abs(width - lastBiomeInitW) > 60 ||
    Math.abs(height - lastBiomeInitH) > 60
  ) {
    initFixedBiomeParticlePool(category, width, height);
  }

  const speedBoost = Math.max(0.75, Math.min(1.65, scrollSpeed / 4.2));
  ctx.save();

  if (category === 'desert_dust') {
    // Poeira quente e grãos finos cruzando a pista na diagonal
    for (let i = 0; i < activeBiomePoolCount; i++) {
      const p = fixedBiomePool[i];
      p.x += p.vx * frameScale;
      p.y += p.vy * speedBoost * frameScale;
      if (p.y > height + 10) {
        p.y = -8;
        p.x = ((i * 67 + Math.floor(timeSec * 31)) % 100) * 0.01 * width;
      }
      if (p.x > width + 12) {
        p.x = -8;
      }

      ctx.globalAlpha = p.alpha;
      if (p.variant === 0) {
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + p.length * 0.72, p.y + p.length);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.variant === 1 ? '#fcd34d' : '#d97706';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (category === 'rain_storm') {
    // Riscos finos de chuva em alta velocidade
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.36)';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    for (let i = 0; i < activeBiomePoolCount; i++) {
      const p = fixedBiomePool[i];
      p.x += p.vx * frameScale;
      p.y += p.vy * speedBoost * frameScale;
      if (p.y > height + 18) {
        p.y = -18;
        p.x = ((i * 53 + Math.floor(timeSec * 47)) % 100) * 0.01 * width;
      }
      if (p.x > width + 16) {
        p.x = -8;
      }
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + p.vx * 1.6, p.y + p.length);
    }
    ctx.stroke();
  } else if (category === 'snow_altitude') {
    // Flocos suaves variando de tamanho com vento lateral
    const windWave = Math.sin(timeSec * 1.35) * 0.9;
    for (let i = 0; i < activeBiomePoolCount; i++) {
      const p = fixedBiomePool[i];
      const sway = Math.sin(timeSec * 2.4 + p.phase) * 0.75 + windWave;
      p.x += (p.vx + sway) * frameScale;
      p.y += p.vy * speedBoost * frameScale;
      if (p.y > height + 8) {
        p.y = -6;
        p.x = ((i * 61 + Math.floor(timeSec * 23)) % 100) * 0.01 * width;
      }
      if (p.x < -6) p.x += width + 12;
      if (p.x > width + 6) p.x -= width + 12;

      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.variant === 0 ? '#ffffff' : '#e0f2fe';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Tropical / Floresta: folhas isoladas ocasionais ou brisa luminosa sutil
    for (let i = 0; i < activeBiomePoolCount; i++) {
      const p = fixedBiomePool[i];
      const breezeX = Math.sin(timeSec * 1.9 + p.phase) * 0.65;
      p.x += (p.vx + breezeX) * frameScale;
      p.y += p.vy * speedBoost * frameScale;
      if (p.y > height + 10) {
        p.y = -8;
        p.x = ((i * 79 + Math.floor(timeSec * 19)) % 100) * 0.01 * width;
      }
      if (p.x < -8) p.x += width + 16;
      if (p.x > width + 8) p.x -= width + 16;

      ctx.globalAlpha = p.alpha;
      if (i % 5 === 0) {
        // Folha isolada girando suavemente na brisa
        const angle = timeSec * 2.2 + p.phase;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(angle);
        ctx.fillStyle = p.variant === 0 ? '#4ade80' : '#22c55e';
        ctx.beginPath();
        ctx.ellipse(0, 0, p.length * 0.55, p.size * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        // Partícula sutil de brisa luminosa solar/tropical
        ctx.fillStyle = p.variant === 0 ? '#fef3c7' : '#bae6fd';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.75, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.restore();
}

/**
 * Aplica o Ciclo de Luz e Atmosfera nos 3 Setores da Jornada com interpolação contínua sem cortes secos:
 * - Diurnas / Pôr do Sol: luz solar limpa/dourada no Setor 1 -> contraste quente no Setor 2 -> crepúsculo vibrante no Setor 3.
 * - Montanha / Floresta: neblina baixa translúcida que adensa no Setor 2 (suavizando o contraste das bordas) e abre no Setor 3.
 * - Noturnas / Neon: reforça o brilho ambiente urbano e o contraste néon nos Setores 2 e 3.
 */
function renderThreeSectorAtmosphereFilter(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  profileId: string,
  effect: string,
  w1: number,
  w2: number,
  w3: number,
  tunnelWeight: number
): void {
  const isNightOrNeon =
    effect === 'neon_night' ||
    effect === 'neon_rain' ||
    effect === 'night_headlights' ||
    effect === 'night_urban' ||
    effect === 'desert_night' ||
    effect === 'tunnel_dark' ||
    effect === 'grand_prix_lights' ||
    profileId === 'S04' ||
    profileId === 'S11' ||
    profileId === 'S12' ||
    profileId === 'S21' ||
    profileId === 'S22' ||
    profileId === 'S23' ||
    profileId === 'S25';

  const isMountainOrForest =
    !isNightOrNeon &&
    (effect === 'fog' ||
      effect === 'fog_heavy' ||
      effect === 'fog_bridge' ||
      effect === 'alpine_clear' ||
      effect === 'mountain_dusk' ||
      effect === 'altitude_wind' ||
      effect === 'snow_light' ||
      effect === 'snow_heavy' ||
      profileId === 'S03' ||
      profileId === 'S06' ||
      profileId === 'S09' ||
      profileId === 'S15' ||
      profileId === 'S16' ||
      profileId === 'S18' ||
      profileId === 'S19' ||
      profileId === 'S24');

  ctx.save();

  if (isMountainOrForest) {
    // Neblina baixa translúcida que adensa no Setor 2 (reduzindo sutilmente o contraste das bordas) e abre no Setor 3 (zero alloc)
    const fogEdgeAlpha = 0.08 * w1 + 0.24 * w2 + 0.06 * w3;
    const fogCenterAlpha = 0.02 * w1 + 0.09 * w2 + 0.02 * w3;
    const bankW = Math.round(width * 0.28);

    ctx.fillStyle = '#d7e2ec';
    ctx.globalAlpha = fogEdgeAlpha * 0.65;
    ctx.fillRect(0, 0, bankW * 0.45, height);
    ctx.fillRect(width - bankW * 0.45, 0, bankW * 0.45, height);

    ctx.globalAlpha = fogEdgeAlpha * 0.35;
    ctx.fillRect(0, 0, bankW, height);
    ctx.fillRect(width - bankW, 0, bankW, height);

    if (fogCenterAlpha > 0.01) {
      ctx.globalAlpha = fogCenterAlpha;
      ctx.fillRect(0, 0, width, height);
    }

    // No Setor 3 a neblina abre revelando luz cristalina de altitude/entardecer
    if (w3 > 0.02) {
      ctx.fillStyle = '#fbbf24';
      ctx.globalAlpha = w3 * 0.06;
      ctx.fillRect(0, 0, width, height);
    }
  } else if (isNightOrNeon) {
    // Pistas Noturnas / Neon: intensifica o brilho lateral urbano e o halo néon nos Setores 2 e 3 (zero alloc)
    const urbanGlow = 0.04 * w2 + 0.09 * w3;
    if (urbanGlow > 0.005) {
      const sideW = Math.round(width * 0.22);
      ctx.fillStyle = '#00e5ff';
      ctx.globalAlpha = urbanGlow * 0.65;
      ctx.fillRect(0, 0, sideW * 0.48, height);
      ctx.globalAlpha = urbanGlow * 0.35;
      ctx.fillRect(0, 0, sideW, height);

      ctx.fillStyle = '#ec4899';
      ctx.globalAlpha = urbanGlow * 0.65;
      ctx.fillRect(width - sideW * 0.48, 0, sideW * 0.48, height);
      ctx.globalAlpha = urbanGlow * 0.35;
      ctx.fillRect(width - sideW, 0, sideW, height);
    }
  } else {
    // Pistas Diurnas / Pôr do Sol (zero alloc):
    // Iluminação 100% contínua e uniforme do topo até a base da tela (sem corte retangular parcial no topo)
    const r = Math.round(255 * w1 + 245 * w2 + 234 * w3);
    const g = Math.round(215 * w1 + 148 * w2 + 88 * w3);
    const b = Math.round(130 * w1 + 42 * w2 + 120 * w3);
    const uniformAlpha = (0.03 * w1 + 0.07 * w2 + 0.10 * w3) * (1 - tunnelWeight * 0.75);

    if (uniformAlpha > 0.005) {
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.globalAlpha = uniformAlpha;
      ctx.fillRect(0, 0, width, height);
    }
  }

  ctx.restore();
}

let shimmerBands: ShimmerBand[] = [
  { yRatio: 0.35, offsetY: 2 },
  { yRatio: 0.55, offsetY: -2 },
];
let streetLampScrollY = 0;
let windGustCooldownSec = 5.5;
let windGustActiveSec = 0;

function resetAmbientEffectPool(effect: string, width: number, height: number): void {
  activeEffectId = effect;
  elapsedSec = 0;
  frameCounter = 0;
  streetLampScrollY = 0;
  windGustCooldownSec = 4 + Math.random() * 4;
  windGustActiveSec = 0;
  activeParticleCount = 0;

  const spawnSafeTop = 0;
  const putParticle = (
    idx: number,
    x: number,
    y: number,
    w: number,
    h: number,
    speed: number,
    phase: number,
    color: string
  ) => {
    if (idx >= MAX_AMBIENT_PARTICLES) return;
    const slot = particlePool[idx];
    slot.x = x;
    slot.y = y;
    slot.w = w;
    slot.h = h;
    slot.speed = speed;
    slot.phase = phase;
    slot.color = color;
  };

  if (effect === 'fog_heavy') {
    activeParticleCount = Math.min(MAX_AMBIENT_PARTICLES, 12);
    for (let i = 0; i < activeParticleCount; i++) {
      putParticle(
        i,
        Math.random() * (width - 80),
        spawnSafeTop + Math.random() * (height - spawnSafeTop),
        90 + Math.random() * 130,
        18 + Math.random() * 24,
        0.3,
        Math.random() * Math.PI * 2,
        'rgba(255, 255, 255, 0.06)'
      );
    }
  } else if (effect === 'neon_rain') {
    activeParticleCount = Math.min(MAX_AMBIENT_PARTICLES, 40);
    for (let i = 0; i < activeParticleCount; i++) {
      putParticle(
        i,
        Math.random() * width,
        Math.random() * height,
        1,
        18,
        6,
        0,
        'rgba(150, 200, 255, 0.35)'
      );
    }
  } else if (effect === 'altitude_wind') {
    activeParticleCount = Math.min(MAX_AMBIENT_PARTICLES, 12);
    for (let i = 0; i < activeParticleCount; i++) {
      putParticle(
        i,
        Math.random() * width,
        spawnSafeTop + Math.random() * (height - spawnSafeTop - 20),
        60 + Math.random() * 60,
        1.5,
        8,
        i,
        'rgba(255, 255, 255, 0.15)'
      );
    }
  } else if (effect === 'snow_light' || effect === 'snow_heavy') {
    activeParticleCount = Math.min(MAX_AMBIENT_PARTICLES, effect === 'snow_heavy' ? 44 : 24);
    const speed = effect === 'snow_heavy' ? 2.5 : 1.5;
    for (let i = 0; i < activeParticleCount; i++) {
      putParticle(
        i,
        Math.random() * width,
        Math.random() * height,
        2,
        2,
        speed,
        Math.random() * Math.PI * 2,
        'rgba(255, 255, 255, 0.7)'
      );
    }
  } else if (effect === 'rain_light') {
    activeParticleCount = Math.min(MAX_AMBIENT_PARTICLES, 32);
    for (let i = 0; i < activeParticleCount; i++) {
      putParticle(
        i,
        Math.random() * width,
        Math.random() * height,
        1,
        12,
        5,
        0,
        'rgba(150, 180, 255, 0.30)'
      );
    }
  } else if (effect === 'desert_night') {
    activeParticleCount = Math.min(MAX_AMBIENT_PARTICLES, 25);
    const topThird = Math.max(spawnSafeTop + 12, Math.round(height / 3));
    for (let i = 0; i < activeParticleCount; i++) {
      putParticle(
        i,
        6 + Math.random() * (width - 12),
        spawnSafeTop + Math.random() * Math.max(16, topThird - spawnSafeTop),
        1,
        1,
        1.5 + Math.random() * 2.5,
        Math.random() * Math.PI * 2,
        '#ffffff'
      );
    }
  } else if (effect === 'grand_prix_lights') {
    activeParticleCount = Math.min(MAX_AMBIENT_PARTICLES, 30);
    for (let i = 0; i < activeParticleCount; i++) {
      putParticle(
        i,
        Math.random() * width,
        Math.random() * height,
        2,
        2,
        2,
        Math.random() * Math.PI * 2,
        CONFETTI_PALETTE_16BIT[i % CONFETTI_PALETTE_16BIT.length]
      );
    }
  }
}

function drawNeonSideFlashes(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  safeTopY: number,
  timeSec: number
): void {
  const stepIndex = Math.floor((timeSec * 1000) / 800);
  const leftIsCyan = stepIndex % 2 === 0;
  ctx.save();
  ctx.globalAlpha = 0.6;
  ctx.fillStyle = leftIsCyan ? '#00f5ff' : '#ff00ff';
  ctx.fillRect(0, safeTopY, 4, height - safeTopY);
  ctx.fillStyle = leftIsCyan ? '#ff00ff' : '#00f5ff';
  ctx.fillRect(width - 4, safeTopY, 4, height - safeTopY);
  ctx.restore();
}

function drawHeadlightCones(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  playerX: number,
  playerY: number
): void {
  const coneLength = Math.max(180, Math.round(height * 0.44));
  const halfAngleRad = (30 * Math.PI) / 180; // 60° cone total
  const halfSpread = Math.tan(halfAngleRad) * coneLength;

  ctx.save();
  ctx.fillStyle = '#ffffc8';

  for (let i = 0; i < 2; i++) {
    const offset = i === 0 ? -8 : 8;
    const originX = Math.max(16, Math.min(width - 16, playerX + offset));
    const originY = Math.max(40, Math.min(height - 10, playerY - 14));
    const topY = originY - coneLength;
    const midY = originY - coneLength * 0.52;

    // Outer beam
    ctx.globalAlpha = 0.08;
    ctx.beginPath();
    ctx.moveTo(originX, originY);
    ctx.lineTo(originX - halfSpread, topY);
    ctx.lineTo(originX + halfSpread, topY);
    ctx.closePath();
    ctx.fill();

    // Inner bright core
    ctx.globalAlpha = 0.11;
    ctx.beginPath();
    ctx.moveTo(originX, originY);
    ctx.lineTo(originX - halfSpread * 0.46, midY);
    ctx.lineTo(originX + halfSpread * 0.46, midY);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

function drawHeatShimmerBands(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  bandCount: number,
  maxOffsetPx: number,
  alpha: number
): void {
  if (frameCounter % 4 === 0) {
    for (let i = 0; i < bandCount; i++) {
      const sign = Math.random() < 0.5 ? -1 : 1;
      shimmerBands[i] = {
        yRatio: 0.2 + Math.random() * 0.5,
        offsetY: sign * maxOffsetPx,
      };
    }
  }

  const canvas = ctx.canvas;
  if (!canvas || canvas.width <= 0 || canvas.height <= 0) return;

  // Convert logical coords to backing store physical pixels for HiDPI/Retina safety
  const transform = ctx.getTransform();
  const dprX = transform.a > 0 ? transform.a : canvas.width / Math.max(1, width);
  const dprY = transform.d > 0 ? transform.d : canvas.height / Math.max(1, height);
  const bandHeightLogical = 20;

  ctx.save();
  ctx.globalAlpha = alpha;

  for (let i = 0; i < bandCount; i++) {
    const band = shimmerBands[i] ?? { yRatio: 0.35, offsetY: maxOffsetPx };
    const logicalY = Math.round(height * band.yRatio);
    const sx = 0;
    const sy = Math.max(0, Math.min(canvas.height - 2, Math.round(logicalY * dprY)));
    const sw = Math.min(canvas.width, Math.round(width * dprX));
    const sh = Math.max(1, Math.min(canvas.height - sy, Math.round(bandHeightLogical * dprY)));

    if (sw > 0 && sh > 0) {
      ctx.drawImage(
        canvas,
        sx,
        sy,
        sw,
        sh,
        0,
        logicalY + band.offsetY,
        width,
        bandHeightLogical
      );
    }
  }

  ctx.restore();
}

export function renderAmbientEffect(
  ctx: CanvasRenderingContext2D,
  effect: string,
  dt: number,
  opts?: AmbientEffectOptions
): void {
  const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : lastFrameDtSec;
  lastFrameDtSec = safeDt;
  const frameScale = safeDt * 60;

  const transform = ctx.getTransform();
  const fallbackW =
    ctx.canvas && transform.a > 0 ? Math.round(ctx.canvas.width / transform.a) : 360;
  const fallbackH =
    ctx.canvas && transform.d > 0 ? Math.round(ctx.canvas.height / transform.d) : 640;

  const width = opts?.width && opts.width > 0 ? opts.width : fallbackW;
  const height = opts?.height && opts.height > 0 ? opts.height : fallbackH;
  const playerX = opts?.playerX ?? width * 0.5;
  const playerY = opts?.playerY ?? height * 0.72;
  const scrollSpeed = opts?.scrollSpeed ?? 4.5;
  const profileId = opts?.profileId ?? '';
  const w1 = opts?.sector1Weight ?? 1;
  const w2 = opts?.sector2Weight ?? 0;
  const w3 = opts?.sector3Weight ?? 0;
  const tunnelWeight = opts?.tunnelWeight ?? 0;

  elapsedSec += safeDt;
  frameCounter += 1;

  // 1. Ciclo de Luz e Atmosfera nos 3 Setores (interpolação contínua sem cortes secos)
  renderThreeSectorAtmosphereFilter(
    ctx,
    width,
    height,
    profileId,
    effect || 'none',
    w1,
    w2,
    w3,
    tunnelWeight
  );

  // 2. Pool fixo pré-alocado de partículas ambientais por bioma (35–42 partículas)
  const biomeCategory = resolveBiomeParticleCategory(profileId, effect || 'none');
  stepAndRenderFixedBiomeParticles(
    ctx,
    biomeCategory,
    width,
    height,
    frameScale,
    scrollSpeed,
    elapsedSec
  );

  if (!effect || effect === 'none') {
    if (activeEffectId !== '') {
      activeEffectId = '';
      activeParticleCount = 0;
    }
    return;
  }

  if (effect !== activeEffectId) {
    resetAmbientEffectPool(effect, width, height);
  }

  // Cobertura uniforme desde o topo (y = 0) para nunca criar linha horizontal divisória no topo da tela
  const safeTopY = 0;

  ctx.save();

  switch (effect) {
    case 'sunset': {
      ctx.fillStyle = '#ff6400';
      ctx.globalAlpha = 0.045;
      ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = 1;
      break;
    }

    case 'sunset_tropical': {
      // Iluminação tropical contínua e uniforme do topo até a base (sem corte retangular de 25%/50% no topo)
      const wave = 0.5 - 0.5 * Math.cos((elapsedSec * Math.PI * 2) / 3.0);
      const alpha = 0.035 + wave * 0.015;
      ctx.fillStyle = '#ff6400';
      ctx.globalAlpha = alpha;
      ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = 1;
      break;
    }

    case 'heat_shimmer': {
      drawHeatShimmerBands(ctx, width, height, 1, 2, 0.3);
      break;
    }

    case 'heat_shimmer_intense': {
      drawHeatShimmerBands(ctx, width, height, 2, 4, 0.5);
      break;
    }

    case 'fog': {
      ctx.fillStyle = 'rgba(200, 210, 200, 0.14)';
      ctx.fillRect(0, safeTopY, width, height - safeTopY);
      break;
    }

    case 'fog_heavy': {
      ctx.fillStyle = 'rgba(200, 210, 200, 0.26)';
      ctx.fillRect(0, safeTopY, width, height - safeTopY);

      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      for (let i = 0; i < activeParticleCount; i++) {
        const p = particlePool[i];
        p.y += p.speed * frameScale;
        if (p.y > height) {
          p.y = safeTopY - p.h;
          p.x = Math.random() * Math.max(10, width - p.w);
        }
        if (p.y + p.h > safeTopY) {
          const drawY = Math.max(safeTopY, p.y);
          const drawH = p.y + p.h - drawY;
          ctx.fillRect(p.x, drawY, p.w, drawH);
        }
      }
      break;
    }

    case 'fog_bridge': {
      const sideWidth = width * 0.38;
      ctx.fillStyle = '#b4bec8';
      ctx.globalAlpha = 0.26;
      ctx.fillRect(0, safeTopY, sideWidth * 0.5, height - safeTopY);
      ctx.fillRect(width - sideWidth * 0.5, safeTopY, sideWidth * 0.5, height - safeTopY);
      ctx.globalAlpha = 0.16;
      ctx.fillRect(0, safeTopY, sideWidth, height - safeTopY);
      ctx.fillRect(width - sideWidth, safeTopY, sideWidth, height - safeTopY);
      ctx.globalAlpha = 1;
      break;
    }

    case 'neon_night': {
      ctx.fillStyle = 'rgba(0, 0, 20, 0.25)';
      ctx.fillRect(0, safeTopY, width, height - safeTopY);
      drawNeonSideFlashes(ctx, width, height, safeTopY, elapsedSec);
      break;
    }

    case 'neon_rain': {
      ctx.fillStyle = 'rgba(0, 0, 20, 0.25)';
      ctx.fillRect(0, safeTopY, width, height - safeTopY);
      drawNeonSideFlashes(ctx, width, height, safeTopY, elapsedSec);

      const angleRad = (15 * Math.PI) / 180;
      const dx = Math.sin(angleRad) * 18;
      const dy = Math.cos(angleRad) * 18;
      const stepX = Math.sin(angleRad) * 6 * frameScale;
      const stepY = Math.cos(angleRad) * 6 * frameScale;

      ctx.strokeStyle = 'rgba(150, 200, 255, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i < activeParticleCount; i++) {
        const p = particlePool[i];
        p.x += stepX;
        p.y += stepY;
        if (p.y > height) {
          p.y = -18;
          p.x = Math.random() * width;
        }
        if (p.x > width + 20) {
          p.x = -10;
        }
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + dx, p.y + dy);
      }
      ctx.stroke();
      break;
    }

    case 'night_headlights': {
      ctx.fillStyle = 'rgba(0, 0, 10, 0.55)';
      ctx.fillRect(0, 0, width, height);
      drawHeadlightCones(ctx, width, height, playerX, playerY);
      break;
    }

    case 'tunnel_dark': {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
      ctx.fillRect(0, 0, width, height);
      drawHeadlightCones(ctx, width, height, playerX, playerY);
      break;
    }

    case 'night_urban': {
      ctx.fillStyle = 'rgba(0, 0, 15, 0.30)';
      ctx.fillRect(0, safeTopY, width, height - safeTopY);

      const spacingY = 180;
      const cycleH = spacingY * 2;
      streetLampScrollY = (streetLampScrollY + scrollSpeed * frameScale) % cycleH;

      const totalSlots = Math.ceil((height + spacingY * 2) / spacingY);
      for (let i = -1; i < totalSlots; i++) {
        const lampY = i * spacingY + (streetLampScrollY % spacingY);
        if (lampY < safeTopY - 40 || lampY > height + 40) continue;
        const parityIndex = Math.floor((streetLampScrollY - (streetLampScrollY % spacingY)) / spacingY) + i;
        const isLeft = Math.abs(parityIndex) % 2 === 0;
        const lampX = isLeft ? 22 : width - 22;

        ctx.fillStyle = 'rgba(255, 220, 100, 0.07)';
        ctx.beginPath();
        ctx.arc(lampX, lampY, 38, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 220, 100, 0.08)';
        ctx.beginPath();
        ctx.arc(lampX, lampY, 18, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'golden_hour': {
      ctx.fillStyle = '#ffa032';
      ctx.globalAlpha = 0.07;
      ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = 1;
      break;
    }

    case 'alpine_clear': {
      ctx.fillStyle = 'rgba(50, 120, 255, 0.05)';
      ctx.fillRect(0, 0, width, height);
      break;
    }

    case 'mountain_dusk': {
      ctx.fillStyle = 'rgba(80, 40, 120, 0.12)';
      ctx.fillRect(0, 0, width, height);
      break;
    }

    case 'altitude_wind': {
      if (windGustActiveSec > 0) {
        windGustActiveSec = Math.max(0, windGustActiveSec - safeDt);
      } else {
        windGustCooldownSec -= safeDt;
        if (windGustCooldownSec <= 0) {
          windGustActiveSec = 1.5;
          windGustCooldownSec = 4 + Math.random() * 4;
        }
      }

      const activeLines = windGustActiveSec > 0 ? 12 : 6;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
      for (let i = 0; i < Math.min(activeLines, activeParticleCount); i++) {
        const p = particlePool[i];
        p.x += p.speed * frameScale;
        if (p.x > width) {
          p.x = -p.w;
          p.y = safeTopY + Math.random() * Math.max(20, height - safeTopY - 20);
          p.w = 60 + Math.random() * 60;
        }
        ctx.fillRect(p.x, p.y, p.w, 1.5);
      }
      break;
    }

    case 'snow_light':
    case 'snow_heavy': {
      if (effect === 'snow_heavy') {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.fillRect(0, safeTopY, width, height - safeTopY);
      }

      ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
      for (let i = 0; i < activeParticleCount; i++) {
        const p = particlePool[i];
        p.y += p.speed * frameScale;
        const swayX = Math.sin(elapsedSec * 2.2 + p.phase) * 0.65 * frameScale;
        p.x += swayX;
        if (p.y > height) {
          p.y = -2;
          p.x = Math.random() * width;
        }
        if (p.x < 0) p.x += width;
        if (p.x > width) p.x -= width;
        ctx.fillRect(p.x, p.y, 2, 2);
      }
      break;
    }

    case 'rain_light': {
      ctx.fillStyle = 'rgba(150, 180, 255, 0.30)';
      for (let i = 0; i < activeParticleCount; i++) {
        const p = particlePool[i];
        p.y += p.speed * frameScale;
        if (p.y > height) {
          p.y = -p.h;
          p.x = Math.random() * width;
        }
        ctx.fillRect(p.x, p.y, 1, 12);
      }
      break;
    }

    case 'desert_night': {
      ctx.fillStyle = 'rgba(0, 0, 20, 0.35)';
      ctx.fillRect(0, safeTopY, width, height - safeTopY);

      for (let i = 0; i < activeParticleCount; i++) {
        const p = particlePool[i];
        const wave = 0.5 + 0.5 * Math.sin(elapsedSec * p.speed + p.phase);
        const starAlpha = 0.4 + wave * 0.6;
        ctx.fillStyle = `rgba(255, 255, 255, ${starAlpha.toFixed(3)})`;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
      }
      break;
    }

    case 'grand_prix_lights': {
      drawNeonSideFlashes(ctx, width, height, safeTopY, elapsedSec);

      // Central light pulse: radius 0 -> 300px in 2s cycle with fade out (zero alloc)
      const cycleProgress = (elapsedSec % 2.0) / 2.0;
      const pulseRadius = Math.max(1, cycleProgress * 300);
      const pulseAlpha = 0.045 * (1 - cycleProgress);
      const cx = width * 0.5;
      const cy = height * 0.5;
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = pulseAlpha;
      ctx.beginPath();
      ctx.arc(cx, cy, pulseRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      // 30 16-bit confetti particles falling at 2px/frame
      for (let i = 0; i < activeParticleCount; i++) {
        const p = particlePool[i];
        p.y += p.speed * frameScale;
        p.x += Math.sin(elapsedSec * 3 + p.phase) * 0.45 * frameScale;
        if (p.y > height) {
          p.y = -2;
          p.x = Math.random() * width;
        }
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x, p.y, 2, 2);
      }
      break;
    }

    default:
      break;
  }

  ctx.restore();
}

// ==================== CAMADA 1 — SKIDMARKS (MARCAS DE PNEU NO ASFALTO) ====================

export interface VisualSkidMarkSegment {
  leftPrevX: number;
  leftPrevY: number;
  leftX: number;
  leftY: number;
  rightPrevX: number;
  rightPrevY: number;
  rightX: number;
  rightY: number;
  alpha: number;
  color: string;
}

export interface UpdateSkidMarksParams {
  dt: number;
  scrollDelta: number;
  canvasHeight: number;
  playerX: number;
  playerY: number;
  carWidth: number;
  carHeight?: number;
  driftAngle?: number;
  isDrifting: boolean;
  isBraking: boolean;
  skidIntensity?: number;
  speedKmh: number;
  ambientEffect: string;
}

export const MAX_SKIDMARK_SEGMENTS = 160;
const SKIDMARK_INITIAL_ALPHA = 0.55;
const SKIDMARK_FADE_RATE_PER_SEC = 0.05;

const skidMarkPool: VisualSkidMarkSegment[] = [];
let hasPrevSkidAnchor = false;
let prevLeftWheelX = 0;
let prevLeftWheelY = 0;
let prevRightWheelX = 0;
let prevRightWheelY = 0;

const sharedBrakeDriftVisualState = {
  isBraking: false,
  isDrifting: false,
};

export function getPlayerBrakeDriftVisualState(): { isBraking: boolean; isDrifting: boolean } {
  return sharedBrakeDriftVisualState;
}

export function getSkidMarkColorForEffect(ambientEffect: string): string {
  switch (ambientEffect) {
    case 'rain_light':
    case 'neon_rain':
      return '#2a3a4a';
    case 'snow_light':
    case 'snow_heavy':
      return '#c8d8e8';
    case 'heat_shimmer':
    case 'heat_shimmer_intense':
    case 'desert_night':
      return '#8b6914';
    default:
      return '#1a1a1a';
  }
}

export function resetSkidMarks(): void {
  skidMarkPool.length = 0;
  hasPrevSkidAnchor = false;
  sharedBrakeDriftVisualState.isBraking = false;
  sharedBrakeDriftVisualState.isDrifting = false;
}

export function updateSkidMarks(params: UpdateSkidMarksParams): void {
  const {
    dt,
    scrollDelta,
    canvasHeight,
    playerX,
    playerY,
    carWidth,
    carHeight = 42,
    driftAngle = 0,
    isDrifting,
    isBraking,
    skidIntensity = 0,
    speedKmh,
    ambientEffect,
  } = params;

  sharedBrakeDriftVisualState.isBraking = Boolean(isBraking);
  sharedBrakeDriftVisualState.isDrifting = Boolean(isDrifting || skidIntensity > 0.2);

  const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 1 / 60;
  const dy = Number.isFinite(scrollDelta) ? scrollDelta : 0;

  // 1. Desloca todos os Y existentes acompanhando o scrollDelta da pista e aplica fade-out + culling
  for (let i = skidMarkPool.length - 1; i >= 0; i--) {
    const seg = skidMarkPool[i];
    seg.leftPrevY += dy;
    seg.leftY += dy;
    seg.rightPrevY += dy;
    seg.rightY += dy;
    seg.alpha -= SKIDMARK_FADE_RATE_PER_SEC * safeDt;

    const minY = Math.min(seg.leftPrevY, seg.leftY, seg.rightPrevY, seg.rightY);
    const maxY = Math.max(seg.leftPrevY, seg.leftY, seg.rightPrevY, seg.rightY);
    if (seg.alpha <= 0 || minY > canvasHeight + 250 || maxY < -250) {
      skidMarkPool.splice(i, 1);
    }
  }

  // Atualiza também a âncora anterior com o scrollDelta para cravar o início do novo segmento no asfalto
  if (hasPrevSkidAnchor) {
    prevLeftWheelY += dy;
    prevRightWheelY += dy;
  }

  // 2. Gatilho: Drift ativo OU (freio pressionado com velocidade > 80 km/h) OU skidIntensity > 0.2
  const shouldEmit = isDrifting || (isBraking && speedKmh > 80) || skidIntensity > 0.2;
  if (!shouldEmit) {
    hasPrevSkidAnchor = false;
    return;
  }

  const wheelOffsetX = carWidth * 0.35;
  const rearOffsetY = carHeight * 0.36;
  const rot = Number.isFinite(driftAngle) ? driftAngle * 0.28 : 0;
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);

  const currLeftX = playerX + (-wheelOffsetX * cosR - rearOffsetY * sinR);
  const currLeftY = playerY + (-wheelOffsetX * sinR + rearOffsetY * cosR);
  const currRightX = playerX + (wheelOffsetX * cosR - rearOffsetY * sinR);
  const currRightY = playerY + (wheelOffsetX * sinR + rearOffsetY * cosR);

  if (!hasPrevSkidAnchor) {
    prevLeftWheelX = currLeftX;
    prevLeftWheelY = currLeftY;
    prevRightWheelX = currRightX;
    prevRightWheelY = currRightY;
    hasPrevSkidAnchor = true;
    return;
  }

  const color = getSkidMarkColorForEffect(ambientEffect);

  // Teto máximo seguro de 160 marcas de pneu, descartando as mais antigas automaticamente
  while (skidMarkPool.length >= MAX_SKIDMARK_SEGMENTS) {
    skidMarkPool.shift();
  }

  skidMarkPool.push({
    leftPrevX: prevLeftWheelX,
    leftPrevY: prevLeftWheelY,
    leftX: currLeftX,
    leftY: currLeftY,
    rightPrevX: prevRightWheelX,
    rightPrevY: prevRightWheelY,
    rightX: currRightX,
    rightY: currRightY,
    alpha: SKIDMARK_INITIAL_ALPHA,
    color,
  });

  prevLeftWheelX = currLeftX;
  prevLeftWheelY = currLeftY;
  prevRightWheelX = currRightX;
  prevRightWheelY = currRightY;
}

export function renderSkidMarks(
  ctx: CanvasRenderingContext2D,
  viewportHeight = 640
): void {
  if (skidMarkPool.length === 0) return;

  const minCullY = -250;
  const maxCullY = viewportHeight + 250;

  ctx.save();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';

  for (let i = 0; i < skidMarkPool.length; i++) {
    const seg = skidMarkPool[i];
    if (seg.alpha <= 0.01) continue;

    const minY = Math.min(seg.leftPrevY, seg.leftY, seg.rightPrevY, seg.rightY);
    const maxY = Math.max(seg.leftPrevY, seg.leftY, seg.rightPrevY, seg.rightY);
    if (maxY < minCullY || minY > maxCullY || maxY < 0 || minY > viewportHeight) continue;

    ctx.globalAlpha = Math.max(0, Math.min(1, seg.alpha));
    ctx.strokeStyle = seg.color;

    // Trilho da roda traseira esquerda
    ctx.beginPath();
    ctx.moveTo(seg.leftPrevX, seg.leftPrevY);
    ctx.lineTo(seg.leftX, seg.leftY);
    ctx.stroke();

    // Trilho da roda traseira direita
    ctx.beginPath();
    ctx.moveTo(seg.rightPrevX, seg.rightPrevY);
    ctx.lineTo(seg.rightX, seg.rightY);
    ctx.stroke();
  }

  ctx.restore();
}

// ==================== CAMADA 3 — ASFALTO VIVO (TEXTURA 512x512 CACHEADA POR BIOMA) ====================

export type AsphaltSurfaceType = 'dry' | 'wet' | 'snow' | 'sand';

const ASPHALT_PATTERN_SIZE = 512;
const asphaltPatternCache = new Map<AsphaltSurfaceType, HTMLCanvasElement>();

function createSeededPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function resolveAsphaltSurfaceType(biomeKey: string): AsphaltSurfaceType {
  const key = (biomeKey || '').trim();
  const tokens = key.split(/[\s:|,/]+/);
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (
      token === 'snow' ||
      token === 'snow_light' ||
      token === 'snow_heavy' ||
      token === 'S18' ||
      token === 'S24' ||
      token === '18' ||
      token === '24'
    ) {
      return 'snow';
    }
    if (
      token === 'sand' ||
      token === 'heat_shimmer' ||
      token === 'heat_shimmer_intense' ||
      token === 'desert_night' ||
      token === 'S02' ||
      token === 'S14' ||
      token === 'S17' ||
      token === '2' ||
      token === '14' ||
      token === '17'
    ) {
      return 'sand';
    }
    if (
      token === 'wet' ||
      token === 'rain_light' ||
      token === 'neon_rain' ||
      token === 'S10' ||
      token === '10'
    ) {
      return 'wet';
    }
  }
  return 'dry';
}

function drawFeatheredLongitudinalTrack(
  pCtx: CanvasRenderingContext2D,
  centerX: number,
  trackW: number,
  size: number,
  rgbaCore: string,
  rgbaMid: string,
  rgbaOuter: string
): void {
  const outerW = trackW * 1.45;
  const midW = trackW * 1.05;
  const coreW = trackW * 0.62;

  pCtx.fillStyle = rgbaOuter;
  pCtx.fillRect(centerX - outerW * 0.5, 0, outerW, size);
  pCtx.fillStyle = rgbaMid;
  pCtx.fillRect(centerX - midW * 0.5, 0, midW, size);
  pCtx.fillStyle = rgbaCore;
  pCtx.fillRect(centerX - coreW * 0.5, 0, coreW, size);
}

function drawDryOrWetBaseAsphalt(
  pCtx: CanvasRenderingContext2D,
  rand: () => number
): void {
  const size = ASPHALT_PATTERN_SIZE;

  // Base cinza-chumbo quente Hi-Bit (#343842)
  pCtx.fillStyle = '#343842';
  pCtx.fillRect(0, 0, size, size);

  // Variação mineral sutil de agregado no fundo
  for (let i = 0; i < 48; i++) {
    const patchX = rand() * size;
    const patchY = rand() * size;
    const patchRx = 18 + rand() * 34;
    const patchRy = 28 + rand() * 54;
    pCtx.fillStyle = (i & 1) === 0 ? 'rgba(60, 65, 76, 0.14)' : 'rgba(43, 47, 56, 0.16)';
    pCtx.beginPath();
    pCtx.ellipse(patchX, patchY, patchRx, patchRy, 0, 0, Math.PI * 2);
    pCtx.fill();
  }

  // Trilhos de rodagem reais: duas faixas longitudinais levemente mais escuras e polidas no meio de cada pista onde os pneus passam
  const laneCount = 3;
  const laneW = size / laneCount;
  for (let lane = 0; lane < laneCount; lane++) {
    const laneCenterX = (lane + 0.5) * laneW;
    const trackOffset = laneW * 0.215;
    const trackW = laneW * 0.155;

    // Trilho esquerdo do pneu (núcleo escuro + leve brilho especular polido nas bordas do trilho)
    drawFeatheredLongitudinalTrack(
      pCtx,
      laneCenterX - trackOffset,
      trackW,
      size,
      'rgba(32, 35, 43, 0.42)',
      'rgba(36, 39, 48, 0.26)',
      'rgba(40, 44, 53, 0.12)'
    );
    pCtx.fillStyle = 'rgba(72, 77, 90, 0.08)';
    pCtx.fillRect(laneCenterX - trackOffset - 1.5, 0, 3, size);

    // Trilho direito do pneu
    drawFeatheredLongitudinalTrack(
      pCtx,
      laneCenterX + trackOffset,
      trackW,
      size,
      'rgba(32, 35, 43, 0.42)',
      'rgba(36, 39, 48, 0.26)',
      'rgba(40, 44, 53, 0.12)'
    );
    pCtx.fillStyle = 'rgba(72, 77, 90, 0.08)';
    pCtx.fillRect(laneCenterX + trackOffset - 1.5, 0, 3, size);
  }

  // Detalhes de rua viva: emendas sutis de recapeamento/piche fino orgânico e dilatação transversal
  pCtx.save();
  pCtx.lineCap = 'round';
  pCtx.lineJoin = 'round';
  for (let idx = 0, y = 48; y < size; idx++, y += 128) {
    const seamAlpha = 0.18 + (idx % 2) * 0.05;
    pCtx.fillStyle = `rgba(22, 24, 30, ${seamAlpha.toFixed(2)})`;
    pCtx.fillRect(0, y, size, 1.1);
    pCtx.fillStyle = `rgba(74, 79, 92, ${(seamAlpha * 0.65).toFixed(2)})`;
    pCtx.fillRect(0, y + 1.1, size, 0.8);
  }

  // Veios orgânicos finos de selante/piche de recapeamento
  const tarSeams: ReadonlyArray<{ x0: number; y0: number; cx: number; cy: number; x1: number; y1: number }> = [
    { x0: 64, y0: 28, cx: 92, cy: 86, x1: 78, y1: 146 },
    { x0: 242, y0: 158, cx: 218, cy: 222, x1: 256, y1: 294 },
    { x0: 398, y0: 312, cx: 424, cy: 382, x1: 386, y1: 458 },
    { x0: 146, y0: 368, cx: 184, cy: 416, x1: 158, y1: 492 },
  ];
  for (let i = 0; i < tarSeams.length; i++) {
    const s = tarSeams[i];
    pCtx.strokeStyle = 'rgba(20, 22, 28, 0.34)';
    pCtx.lineWidth = 1.4;
    pCtx.beginPath();
    pCtx.moveTo(s.x0, s.y0);
    pCtx.quadraticCurveTo(s.cx, s.cy, s.x1, s.y1);
    pCtx.stroke();

    pCtx.strokeStyle = 'rgba(66, 71, 84, 0.18)';
    pCtx.lineWidth = 0.8;
    pCtx.beginPath();
    pCtx.moveTo(s.x0 + 1, s.y0);
    pCtx.quadraticCurveTo(s.cx + 1, s.cy, s.x1 + 1, s.y1);
    pCtx.stroke();
  }

  // Marcas discretas de borracha pré-existentes perto das faixas de curva
  for (let i = 0; i < 6; i++) {
    const rx = 56 + ((i * 73) % (size - 112));
    const ry = (i * 84 + 34) % (size - 64);
    const drift = (i % 2 === 0 ? 1 : -1) * 10;
    pCtx.strokeStyle = 'rgba(22, 24, 30, 0.16)';
    pCtx.lineWidth = 2.1;
    pCtx.beginPath();
    pCtx.moveTo(rx - 7, ry);
    pCtx.quadraticCurveTo(rx - 7 + drift * 0.5, ry + 26, rx - 7 + drift, ry + 52);
    pCtx.moveTo(rx + 7, ry);
    pCtx.quadraticCurveTo(rx + 7 + drift * 0.5, ry + 26, rx + 7 + drift, ry + 52);
    pCtx.stroke();
  }
  pCtx.restore();

  // Granulação mineral fina e natural em alta resolução (micro-ruído sutil, nunca blocos grandes)
  const fineGrainColors = [
    'rgba(22, 24, 30, 0.20)',
    'rgba(38, 41, 49, 0.18)',
    'rgba(68, 73, 86, 0.15)',
    'rgba(84, 90, 104, 0.11)',
  ];
  for (let i = 0; i < 1280; i++) {
    const gx = rand() * size;
    const gy = rand() * size;
    const radius = 0.38 + rand() * 0.55;
    pCtx.fillStyle = fineGrainColors[i & 3];
    pCtx.beginPath();
    pCtx.arc(gx, gy, radius, 0, Math.PI * 2);
    pCtx.fill();
  }
}

function buildAsphaltPatternCanvas(surfaceType: AsphaltSurfaceType): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = ASPHALT_PATTERN_SIZE;
  canvas.height = ASPHALT_PATTERN_SIZE;
  const pCtx = canvas.getContext('2d');
  if (!pCtx) {
    return canvas;
  }
  pCtx.imageSmoothingEnabled = true;
  pCtx.imageSmoothingQuality = 'high';
  const size = ASPHALT_PATTERN_SIZE;

  if (surfaceType === 'dry') {
    const rand = createSeededPrng(0x96a5f101);
    drawDryOrWetBaseAsphalt(pCtx, rand);
    return canvas;
  }

  if (surfaceType === 'wet') {
    const rand = createSeededPrng(0x96a5f202);
    drawDryOrWetBaseAsphalt(pCtx, rand);

    // Reflexo especular suave em alta resolução sobre o asfalto úmido
    for (let i = 0; i < 22; i++) {
      const bandY = (i * 23 + rand() * 11) % size;
      const bandH = 1.4 + rand() * 2.2;
      const bandX = rand() * (size * 0.22);
      const bandW = size * (0.52 + rand() * 0.42);
      pCtx.fillStyle = 'rgba(110, 150, 210, 0.09)';
      pCtx.beginPath();
      pCtx.ellipse(
        bandX + bandW * 0.5,
        bandY,
        bandW * 0.5,
        bandH,
        0,
        0,
        Math.PI * 2
      );
      pCtx.fill();
    }

    // Poças elípticas suaves com borda esfumada em 2 passos
    const puddles: ReadonlyArray<{ x: number; y: number; rx: number; ry: number }> = [
      { x: 118, y: 68, rx: 48, ry: 15 },
      { x: 364, y: 154, rx: 56, ry: 17 },
      { x: 236, y: 262, rx: 64, ry: 18 },
      { x: 138, y: 372, rx: 50, ry: 15 },
      { x: 382, y: 454, rx: 54, ry: 16 },
    ];
    for (let i = 0; i < puddles.length; i++) {
      const p = puddles[i];
      pCtx.fillStyle = 'rgba(75, 115, 175, 0.10)';
      pCtx.beginPath();
      pCtx.ellipse(p.x, p.y, p.rx * 1.18, p.ry * 1.18, 0, 0, Math.PI * 2);
      pCtx.fill();

      pCtx.fillStyle = 'rgba(95, 140, 205, 0.14)';
      pCtx.beginPath();
      pCtx.ellipse(p.x, p.y, p.rx, p.ry, 0, 0, Math.PI * 2);
      pCtx.fill();
    }
    return canvas;
  }

  if (surfaceType === 'snow') {
    const rand = createSeededPrng(0x96a5f303);

    pCtx.fillStyle = '#c6d0da';
    pCtx.fillRect(0, 0, size, size);

    // Trilhos suaves de gelo compactado
    const laneCount = 3;
    const laneW = size / laneCount;
    for (let lane = 0; lane < laneCount; lane++) {
      const laneCenterX = (lane + 0.5) * laneW;
      const trackOffset = laneW * 0.21;
      const trackW = laneW * 0.13;
      drawFeatheredLongitudinalTrack(
        pCtx,
        laneCenterX - trackOffset,
        trackW,
        size,
        'rgba(162, 176, 192, 0.42)',
        'rgba(162, 176, 192, 0.26)',
        'rgba(162, 176, 192, 0.12)'
      );
      drawFeatheredLongitudinalTrack(
        pCtx,
        laneCenterX + trackOffset,
        trackW,
        size,
        'rgba(162, 176, 192, 0.42)',
        'rgba(162, 176, 192, 0.26)',
        'rgba(162, 176, 192, 0.12)'
      );
    }

    // Neve orgânica invadindo suavemente as bordas laterais
    const borderW = size * 0.15;
    for (let y = 0; y < size; y += 2) {
      const waveL =
        borderW * (0.72 + 0.28 * Math.sin(y * 0.049087) * Math.cos(y * 0.024543));
      const waveR =
        borderW * (0.72 + 0.28 * Math.cos(y * 0.049087) * Math.sin(y * 0.036815));
      pCtx.fillStyle = 'rgba(255, 255, 255, 0.36)';
      pCtx.fillRect(0, y, waveL, 2.2);
      pCtx.fillRect(size - waveR, y, waveR, 2.2);

      pCtx.fillStyle = 'rgba(255, 255, 255, 0.62)';
      pCtx.fillRect(0, y, waveL * 0.56, 2.2);
      pCtx.fillRect(size - waveR * 0.56, y, waveR * 0.56, 2.2);
    }

    // Grão fino cristalino de neve compactada
    pCtx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    for (let i = 0; i < 620; i++) {
      const gx = rand() * size;
      const gy = rand() * size;
      const r = 0.5 + rand() * 0.8;
      pCtx.beginPath();
      pCtx.arc(gx, gy, r, 0, Math.PI * 2);
      pCtx.fill();
    }
    return canvas;
  }

  // AREIA / TERRA HI-BIT
  const rand = createSeededPrng(0x96a5f404);
  pCtx.fillStyle = '#3a2d1e';
  pCtx.fillRect(0, 0, size, size);

  const laneCount = 3;
  const laneW = size / laneCount;
  for (let lane = 0; lane < laneCount; lane++) {
    const laneCenterX = (lane + 0.5) * laneW;
    const trackOffset = laneW * 0.21;
    const trackW = laneW * 0.14;
    drawFeatheredLongitudinalTrack(
      pCtx,
      laneCenterX - trackOffset,
      trackW,
      size,
      'rgba(38, 28, 18, 0.38)',
      'rgba(38, 28, 18, 0.24)',
      'rgba(38, 28, 18, 0.11)'
    );
    drawFeatheredLongitudinalTrack(
      pCtx,
      laneCenterX + trackOffset,
      trackW,
      size,
      'rgba(38, 28, 18, 0.38)',
      'rgba(38, 28, 18, 0.24)',
      'rgba(38, 28, 18, 0.11)'
    );
  }

  const sandEdgeW = size * 0.12;
  for (let y = 0; y < size; y += 2) {
    const driftL = sandEdgeW * (0.7 + 0.3 * Math.sin(y * 0.036815 + 0.7));
    const driftR = sandEdgeW * (0.7 + 0.3 * Math.cos(y * 0.036815 + 1.4));
    pCtx.fillStyle = 'rgba(186, 146, 86, 0.22)';
    pCtx.fillRect(0, y, driftL, 2.2);
    pCtx.fillRect(size - driftR, y, driftR, 2.2);

    pCtx.fillStyle = 'rgba(204, 162, 98, 0.32)';
    pCtx.fillRect(0, y, driftL * 0.55, 2.2);
    pCtx.fillRect(size - driftR * 0.55, y, driftR * 0.55, 2.2);
  }

  pCtx.strokeStyle = 'rgba(186, 146, 86, 0.12)';
  pCtx.lineWidth = 2.2;
  pCtx.lineCap = 'round';
  for (let i = 0; i < 18; i++) {
    const startX = rand() * (size * 0.75);
    const startY = (i * 28 + rand() * 14) % size;
    const streakLen = 70 + rand() * 85;
    pCtx.beginPath();
    pCtx.moveTo(startX, startY);
    pCtx.lineTo(Math.min(size, startX + streakLen), Math.min(size, startY + streakLen * 0.22));
    pCtx.stroke();
  }

  const sandFineColors = [
    'rgba(74, 56, 36, 0.26)',
    'rgba(86, 67, 43, 0.22)',
    'rgba(104, 82, 52, 0.18)',
    'rgba(52, 38, 24, 0.22)',
  ];
  for (let i = 0; i < 840; i++) {
    const gx = rand() * size;
    const gy = rand() * size;
    const r = 0.45 + rand() * 0.7;
    pCtx.fillStyle = sandFineColors[i & 3];
    pCtx.beginPath();
    pCtx.arc(gx, gy, r, 0, Math.PI * 2);
    pCtx.fill();
  }

  return canvas;
}

/**
 * Retorna o canvas offscreen 512x512 da Camada 3 (Asfalto Vivo Hi-Bit) correspondente ao bioma.
 * Gerado uma única vez por tipo de superfície ('dry' | 'wet' | 'snow' | 'sand') e armazenado em Map.
 */
export function getAsphaltPatternCanvas(biomeKey: string): HTMLCanvasElement {
  const surfaceType = resolveAsphaltSurfaceType(biomeKey);
  const cached = asphaltPatternCache.get(surfaceType);
  if (cached) {
    return cached;
  }
  const created = buildAsphaltPatternCanvas(surfaceType);
  asphaltPatternCache.set(surfaceType, created);
  return created;
}

// ==================== TEXTURA ORGÂNICA DE AREIA CLARA DE MIAMI (OFFSCREEN CANVAS 512x512 CACHEADO) ====================

let miamiSandPatternCanvas: HTMLCanvasElement | null = null;

/**
 * Pré-renderiza uma única vez no offscreen canvas uma textura suave e orgânica de areia clara de Miami
 * (`#F3D59B` com variações suaves `#E5C17B`, ondulações de vento e grão mineral fino),
 * eliminando completamente o padrão de faixas/listras horizontais blocadas na areia lateral.
 */
export function getMiamiSandPatternCanvas(): HTMLCanvasElement {
  if (miamiSandPatternCanvas) {
    return miamiSandPatternCanvas;
  }
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const sCtx = canvas.getContext('2d');
  if (!sCtx) {
    miamiSandPatternCanvas = canvas;
    return canvas;
  }

  sCtx.imageSmoothingEnabled = true;
  sCtx.imageSmoothingQuality = 'high';
  const rand = createSeededPrng(0x86c0ffee);

  // Base quente de areia clara de Miami (#F3D59B)
  sCtx.fillStyle = '#F3D59B';
  sCtx.fillRect(0, 0, size, size);

  // Manchas orgânicas suaves e contínuas (#E5C17B e #F9E3B4) que se conectam nas bordas do tile 512x512
  for (let i = 0; i < 64; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const rx = 28 + rand() * 56;
    const ry = 18 + rand() * 42;
    const rot = (rand() - 0.5) * 0.7;
    sCtx.fillStyle = (i & 1) === 0 ? 'rgba(229, 193, 123, 0.34)' : 'rgba(249, 227, 180, 0.28)';

    // Desenha com wrap vertical/horizontal para tiling contínuo sem costura
    for (let dy = -size; dy <= size; dy += size) {
      if (cy + dy + ry < 0 || cy + dy - ry > size) continue;
      sCtx.beginPath();
      sCtx.ellipse(cx, cy + dy, rx, ry, rot, 0, Math.PI * 2);
      sCtx.fill();
    }
  }

  // Ondulações sutis de vento na areia da praia
  sCtx.strokeStyle = 'rgba(229, 193, 123, 0.28)';
  sCtx.lineWidth = 1.6;
  sCtx.lineCap = 'round';
  for (let i = 0; i < 28; i++) {
    const x0 = rand() * (size - 60);
    const y0 = rand() * size;
    const len = 34 + rand() * 52;
    sCtx.beginPath();
    sCtx.moveTo(x0, y0);
    sCtx.quadraticCurveTo(x0 + len * 0.5, y0 - 4 + rand() * 8, x0 + len, y0 + 2);
    sCtx.stroke();
  }

  // Grão fino mineral de areia (quartzo claro e sombra quente)
  const sandGrainPalette = [
    'rgba(229, 193, 123, 0.42)',
    'rgba(214, 174, 102, 0.30)',
    'rgba(255, 246, 222, 0.38)',
    'rgba(202, 160, 88, 0.24)',
  ];
  for (let i = 0; i < 1400; i++) {
    const gx = rand() * size;
    const gy = rand() * size;
    const gr = 0.4 + rand() * 0.65;
    sCtx.fillStyle = sandGrainPalette[i & 3];
    sCtx.beginPath();
    sCtx.arc(gx, gy, gr, 0, Math.PI * 2);
    sCtx.fill();
  }

  miamiSandPatternCanvas = canvas;
  return canvas;
}

// ==================== ETAPA 2 — PISTA "FORA DA RÉGUA" HI-BIT & ILUMINAÇÃO PROJETADA NO CHÃO ====================

export interface RoadBoundsSample {
  roadLeftX: number;
  roadRightX: number;
}

export interface RoadVisualBoundsProvider {
  width: number;
  height: number;
  roadLeftX: number;
  roadRightX: number;
  getRoadBoundsAtY?: (y: number) => RoadBoundsSample;
}

export interface TrackOutOfRulerParams {
  profileId: string;
  ambientEffect: string;
  trackId?: number | string;
  scrollY: number;
  horizonBottomY: number;
  canvasW: number;
  canvasH: number;
  bounds: RoadVisualBoundsProvider;
  sector2Weight?: number;
  sector3Weight?: number;
}

function detHash01(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

interface HiBitEdgeTransitionPalette {
  bandOuterRgba: string;
  bandMidRgba: string;
  bandInnerRgba: string;
  gritColor: string;
}

const SNOW_EDGE_PALETTE: HiBitEdgeTransitionPalette = {
  bandOuterRgba: 'rgba(235, 245, 255, 0.17)',
  bandMidRgba: 'rgba(235, 245, 255, 0.11)',
  bandInnerRgba: 'rgba(235, 245, 255, 0.06)',
  gritColor: 'rgba(255, 255, 255, 0.28)',
};

const SAND_EDGE_PALETTE: HiBitEdgeTransitionPalette = {
  bandOuterRgba: 'rgba(212, 172, 106, 0.14)',
  bandMidRgba: 'rgba(212, 172, 106, 0.09)',
  bandInnerRgba: 'rgba(212, 172, 106, 0.05)',
  gritColor: 'rgba(198, 156, 94, 0.22)',
};

const URBAN_EDGE_PALETTE: HiBitEdgeTransitionPalette = {
  bandOuterRgba: 'rgba(16, 18, 24, 0.15)',
  bandMidRgba: 'rgba(16, 18, 24, 0.10)',
  bandInnerRgba: 'rgba(16, 18, 24, 0.05)',
  gritColor: 'rgba(28, 30, 38, 0.22)',
};

function resolveEdgeTransitionPalette(
  profileId: string,
  ambientEffect: string,
  trackId?: number | string
): HiBitEdgeTransitionPalette {
  const biomeKey = `${profileId}|${ambientEffect}|${String(trackId ?? '')}`;
  const surface = resolveAsphaltSurfaceType(biomeKey);
  if (surface === 'snow') {
    return SNOW_EDGE_PALETTE;
  }
  const isBeachOrDesert =
    surface === 'sand' ||
    profileId === 'S01' ||
    profileId === 'S02' ||
    profileId === 'S05' ||
    profileId === 'S07' ||
    profileId === 'S14' ||
    profileId === 'S17';
  if (isBeachOrDesert) {
    return SAND_EDGE_PALETTE;
  }
  return URBAN_EDGE_PALETTE;
}

/**
 * Desenha uma seta direcional (↑) Hi-Bit com bordas nítidas em (cx, cy),
 * leve textura de desgaste do asfalto aparecendo por baixo e sem aspecto quadriculado.
 */
function drawWornLaneArrow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  paintColor: string,
  scratchColor: string,
  seed: number
): void {
  const x = cx;
  const y = cy;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.globalAlpha = 0.52;
  ctx.fillStyle = paintColor;
  ctx.strokeStyle = paintColor;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = 1.2;

  // Seta vetorial limpa apontando para cima (-Y)
  ctx.beginPath();
  ctx.moveTo(x, y - 16);
  ctx.lineTo(x - 7.5, y - 3.5);
  ctx.lineTo(x - 2.6, y - 3.5);
  ctx.lineTo(x - 2.6, y + 13.5);
  ctx.lineTo(x + 2.6, y + 13.5);
  ctx.lineTo(x + 2.6, y - 3.5);
  ctx.lineTo(x + 7.5, y - 3.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Textura sutil de desgaste do asfalto aparecendo por baixo nos trilhos de pneu
  ctx.globalAlpha = 0.26;
  ctx.strokeStyle = scratchColor;
  ctx.lineWidth = 1.5;
  const wearShift = (detHash01(seed + 1) - 0.5) * 2.4;
  ctx.beginPath();
  ctx.moveTo(x - 2.2 + wearShift, y - 13);
  ctx.lineTo(x - 2.2 + wearShift, y + 13);
  ctx.moveTo(x + 2.2 + wearShift, y - 11);
  ctx.lineTo(x + 2.2 + wearShift, y + 12);
  ctx.stroke();

  ctx.restore();
}

/**
 * Desenha uma faixa de pedestres Hi-Bit ocasional nos cruzamentos/setores com bordas nítidas (#F4F6F8)
 * e leve desgaste longitudinal onde os pneus passam.
 */
function drawOccasionalCrosswalk(
  ctx: CanvasRenderingContext2D,
  roadL: number,
  roadR: number,
  cy: number,
  paintColor: string,
  asphaltScratchColor: string
): void {
  const roadW = roadR - roadL;
  if (roadW < 64) return;

  const padSide = 10;
  const usableW = roadW - padSide * 2;
  const barCount = Math.max(6, Math.min(10, Math.floor(usableW / 18)));
  const slotW = usableW / barCount;
  const barW = Math.max(5.5, slotW * 0.54);
  const barH = 18;
  const topY = cy - barH * 0.5;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Barras brancas limpas com opacidade ~0.86 dejando a textura do asfalto aparecer sutilmente
  ctx.globalAlpha = 0.84;
  ctx.fillStyle = paintColor;
  for (let i = 0; i < barCount; i++) {
    const bx = roadL + padSide + i * slotW + (slotW - barW) * 0.5;
    ctx.fillRect(bx, topY, barW, barH);
  }

  // Leve desgaste nos 6 trilhos de rodagem sobre a faixa de pedestre
  ctx.globalAlpha = 0.24;
  ctx.fillStyle = asphaltScratchColor;
  const laneW = roadW / 3;
  for (let lane = 0; lane < 3; lane++) {
    const lcx = roadL + (lane + 0.5) * laneW;
    const tOff = laneW * 0.215;
    ctx.fillRect(lcx - tOff - 3.5, topY, 7, barH);
    ctx.fillRect(lcx + tOff - 3.5, topY, 7, barH);
  }

  ctx.restore();
}

const LANE_RATIOS_3: readonly [number, number, number] = [0.2, 0.5, 0.8];

/**
 * Renderiza Meios-fios Chanfrados Hi-Bit, Transição de Areia (8–12px) e Pinturas Viárias Limpas:
 * - Para S01 (Miami Ocean Drive '86): meio-fio chanfrado em #FF4D8D (rosa néon pastel) e #00E5FF (ciano vibrante)
 *   com brilho limpo no topo, sombra na base e pequenos acúmulos orgânicos de areia clara (#F3D59B) invadindo 8–12px da borda do asfalto.
 * - Sombra de contato limpa (rgba(0, 0, 0, 0.22)) junto à borda interna do meio-fio.
 * - Setas de pista (↑) e faixas de pedestre ocasionais nos cruzamentos/setores.
 */
export function renderTrackEdgeVolumeAndWornPaint(
  ctx: CanvasRenderingContext2D,
  params: TrackOutOfRulerParams
): void {
  const {
    profileId,
    ambientEffect,
    trackId,
    scrollY,
    horizonBottomY,
    canvasH,
    bounds,
    sector2Weight = 0,
  } = params;

  const startY = Math.max(0, Math.floor(horizonBottomY));
  const endY = Math.ceil(canvasH + 36);
  if (endY <= startY) return;

  const safeScroll = Number.isFinite(scrollY) ? scrollY : 0;
  const isS01Miami =
    profileId === 'S01' || trackId === 1 || trackId === '1' || trackId === 'S01';
  const edgePalette = resolveEdgeTransitionPalette(profileId, ambientEffect, trackId);
  const curbW = 9;
  const sliceH = 18;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // 1 & 2. MEIO-FIO CHANFRADO HI-BIT + SOMBRA DE CONTATO (0.22) + ACÚMULOS ORGÂNICOS DE AREIA (8–12px)
  for (let y = startY; y < endY; y += sliceH) {
    const h = Math.min(sliceH, endY - y);
    const sampleY = y + h * 0.5;
    let roadL = bounds.roadLeftX;
    let roadR = bounds.roadRightX;
    if (bounds.getRoadBoundsAtY) {
      const b = bounds.getRoadBoundsAtY(sampleY);
      roadL = b.roadLeftX;
      roadR = b.roadRightX;
    }
    if (!Number.isFinite(roadL) || !Number.isFinite(roadR) || roadR - roadL < 24) {
      continue;
    }

    const worldBand = Math.floor((safeScroll + (canvasH - y) * 1.8) / 28);

    // Em S01 (Miami Ocean Drive '86), redesenha o meio-fio em #FF4D8D e #00E5FF com acabamento chanfrado limpo
    if (isS01Miami) {
      const isPink = (worldBand & 1) === 0;
      const curbCol = isPink ? '#FF4D8D' : '#00E5FF';
      ctx.fillStyle = curbCol;
      ctx.fillRect(roadL - curbW, y, curbW, h + 0.5);
      ctx.fillRect(roadR, y, curbW, h + 0.5);

      // Chanfro superior iluminado e chanfro de base sombreado no meio-fio Miami
      ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
      ctx.fillRect(roadL - curbW + 0.8, y, curbW - 1.6, 1.4);
      ctx.fillRect(roadR + 0.8, y, curbW - 1.6, 1.4);
      ctx.fillRect(roadL - 1.6, y, 1.4, h);
      ctx.fillRect(roadR + 0.2, y, 1.4, h);

      ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
      ctx.fillRect(roadL - curbW, y + h - 1.2, curbW, 1.2);
      ctx.fillRect(roadR, y + h - 1.2, curbW, 1.2);
      ctx.fillRect(roadL - curbW, y, 1.2, h);
      ctx.fillRect(roadR + curbW - 1.2, y, 1.2, h);
    } else {
      // Brilho fino e limpo na crista do meio-fio das demais pistas
      ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.fillRect(roadL - curbW, y, curbW, 1.3);
      ctx.fillRect(roadR, y, curbW, 1.3);
      ctx.fillRect(roadL - 1.4, y, 1.4, h);
      ctx.fillRect(roadR, y, 1.4, h);
    }

    // Sombra de contato limpa (rgba(0, 0, 0, 0.22)) junto à borda interna do meio-fio
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.fillRect(roadL, y, 3.5, h + 0.5);
    ctx.fillRect(roadR - 3.5, y, 3.5, h + 0.5);

    // Transição lateral e pequenos acúmulos orgânicos de areia invadindo suavemente 8–12px da borda do asfalto
    const worldStep = Math.floor((safeScroll + y) / sliceH);
    const waveL = Math.sin(worldStep * 0.58) * 1.8 + Math.cos(worldStep * 0.27) * 1.2;
    const waveR = Math.cos(worldStep * 0.62 + 1.1) * 2.1 + Math.sin(worldStep * 0.31) * 1.3;

    if (isS01Miami) {
      const driftL = Math.max(7.5, Math.min(12, 9.2 + waveL));
      const driftR = Math.max(8, Math.min(12.5, 10.2 + waveR));

      // Gradiente suave em 3 camadas de areia clara (#F3D59B / #E5C17B) invadindo 8–12px da borda do asfalto
      ctx.fillStyle = 'rgba(243, 213, 155, 0.10)';
      ctx.fillRect(roadL, y, driftL, h + 0.5);
      ctx.fillRect(roadR - driftR, y, driftR, h + 0.5);

      ctx.fillStyle = 'rgba(243, 213, 155, 0.20)';
      ctx.fillRect(roadL, y, driftL * 0.64, h + 0.5);
      ctx.fillRect(roadR - driftR * 0.64, y, driftR * 0.64, h + 0.5);

      ctx.fillStyle = 'rgba(229, 193, 123, 0.32)';
      ctx.fillRect(roadL, y, driftL * 0.34, h + 0.5);
      ctx.fillRect(roadR - driftR * 0.34, y, driftR * 0.34, h + 0.5);

      // Pequenos bolsões elípticos orgânicos de areia acumulada junto ao meio-fio
      if ((worldStep & 1) === 0) {
        ctx.fillStyle = 'rgba(243, 213, 155, 0.26)';
        ctx.beginPath();
        ctx.ellipse(roadL + driftL * 0.45, y + h * 0.5, driftL * 0.48, h * 0.55, 0, 0, Math.PI * 2);
        ctx.ellipse(roadR - driftR * 0.45, y + h * 0.5, driftR * 0.52, h * 0.58, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      const wOuter = 11 + waveL;
      const wMid = 7.5 + waveL * 0.6;
      const wInner = 3.8 + waveL * 0.3;

      const rOuter = 11 + waveR;
      const rMid = 7.5 + waveR * 0.6;
      const rInner = 3.8 + waveR * 0.3;

      ctx.fillStyle = edgePalette.bandInnerRgba;
      ctx.fillRect(roadL - 1, y, wOuter, h);
      ctx.fillRect(roadR - rOuter + 1, y, rOuter, h);

      ctx.fillStyle = edgePalette.bandMidRgba;
      ctx.fillRect(roadL - 1, y, wMid, h);
      ctx.fillRect(roadR - rMid + 1, y, rMid, h);

      ctx.fillStyle = edgePalette.bandOuterRgba;
      ctx.fillRect(roadL - 1.5, y, wInner, h);
      ctx.fillRect(roadR - rInner + 1.5, y, rInner, h);
    }

    // No Setor 2 (Clímax da viagem: 0.33 – 0.66), reforça sutilmente a borda de viaduto/acostamento
    if (sector2Weight > 0.02) {
      ctx.fillStyle = `rgba(245, 190, 95, ${(sector2Weight * 0.07).toFixed(3)})`;
      ctx.fillRect(roadL - curbW - 2, y, curbW + 5, h);
      ctx.fillRect(roadR - 3, y, curbW + 5, h);
    }
  }

  // 3A. PINTURA VIÁRIA LIMPA: SETAS DE PISTA (↑) A CADA ~1100PX E FAIXAS DE PEDESTRE OCASIONAIS NOS CRUZAMENTOS/SETORES (~2200PX)
  const arrowPeriod = 1100;
  const arrowOffset = (((safeScroll + 360) % arrowPeriod) + arrowPeriod) % arrowPeriod;
  const isNeonBiome =
    ambientEffect === 'neon_night' || ambientEffect === 'neon_rain';
  const arrowPaintCol = isNeonBiome ? '#bae6fd' : '#F4F6F8';
  const arrowScratchCol = '#343842';

  for (let ay = arrowOffset - arrowPeriod; ay < endY + 24; ay += arrowPeriod) {
    if (ay < startY + 12 || ay > endY - 8) continue;
    const b = bounds.getRoadBoundsAtY
      ? bounds.getRoadBoundsAtY(ay)
      : { roadLeftX: bounds.roadLeftX, roadRightX: bounds.roadRightX };
    const roadL = b.roadLeftX;
    const roadR = b.roadRightX;
    const roadW = roadR - roadL;
    if (roadW < 60) continue;

    const arrowBatchIndex = Math.floor((safeScroll + 360 - ay) / arrowPeriod);
    for (let laneIdx = 0; laneIdx < 3; laneIdx++) {
      const laneX = roadL + roadW * LANE_RATIOS_3[laneIdx];
      drawWornLaneArrow(
        ctx,
        laneX,
        ay,
        arrowPaintCol,
        arrowScratchCol,
        arrowBatchIndex * 11 + laneIdx * 7
      );
    }
  }

  // Faixas de pedestre ocasionais nos cruzamentos/setores a cada ~2200px
  const crosswalkPeriod = 2200;
  const crosswalkOffset =
    (((safeScroll + 1420) % crosswalkPeriod) + crosswalkPeriod) % crosswalkPeriod;
  for (let cy = crosswalkOffset - crosswalkPeriod; cy < endY + 28; cy += crosswalkPeriod) {
    if (cy < startY + 18 || cy > endY - 12) continue;
    const b = bounds.getRoadBoundsAtY
      ? bounds.getRoadBoundsAtY(cy)
      : { roadLeftX: bounds.roadLeftX, roadRightX: bounds.roadRightX };
    drawOccasionalCrosswalk(
      ctx,
      b.roadLeftX,
      b.roadRightX,
      cy,
      arrowPaintCol,
      arrowScratchCol
    );
  }

  // 3B. MARCAS DISCRETAS DE BORRACHA PERTO DAS CURVAS
  const brakeZonePeriod = 920;
  const brakeZoneOffset =
    (((safeScroll + 710) % brakeZonePeriod) + brakeZonePeriod) % brakeZonePeriod;
  const preSkidColor = getSkidMarkColorForEffect(ambientEffect);

  for (let by = brakeZoneOffset - brakeZonePeriod; by < endY + 48; by += brakeZonePeriod) {
    if (by < startY + 14 || by > endY - 12) continue;

    const zoneIdx = Math.abs(Math.floor((safeScroll + 710 - by) / brakeZonePeriod));
    let roadLTop = bounds.roadLeftX;
    let roadRTop = bounds.roadRightX;
    if (bounds.getRoadBoundsAtY) {
      const bTop = bounds.getRoadBoundsAtY(Math.max(startY, by - 26));
      roadLTop = bTop.roadLeftX;
      roadRTop = bTop.roadRightX;
    }
    let roadLBot = bounds.roadLeftX;
    let roadRBot = bounds.roadRightX;
    if (bounds.getRoadBoundsAtY) {
      const bBot = bounds.getRoadBoundsAtY(Math.min(endY, by + 26));
      roadLBot = bBot.roadLeftX;
      roadRBot = bBot.roadRightX;
    }

    const roadWTop = roadRTop - roadLTop;
    const roadWBot = roadRBot - roadLBot;
    if (roadWTop < 60 || roadWBot < 60) continue;

    for (let mark = 0; mark < 2; mark++) {
      const seed = zoneIdx * 23 + mark * 13;
      const laneRatioStart = 0.24 + detHash01(seed + 1) * 0.52;
      const lateralDrift = (detHash01(seed + 2) - 0.5) * 0.08;
      const laneRatioEnd = Math.max(0.16, Math.min(0.84, laneRatioStart + lateralDrift));

      const xTop = roadLTop + roadWTop * laneRatioStart;
      const xBot = roadLBot + roadWBot * laneRatioEnd;
      const wheelHalfSpan = 7;
      const markLen = 36 + detHash01(seed + 3) * 22;
      const y0 = by - markLen * 0.5;
      const y1 = by + markLen * 0.5;

      ctx.save();
      ctx.globalAlpha = 0.14 + detHash01(seed + 4) * 0.05;
      ctx.strokeStyle = preSkidColor;
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';

      ctx.beginPath();
      ctx.moveTo(xTop - wheelHalfSpan, y0);
      ctx.lineTo(xBot - wheelHalfSpan, y1);
      ctx.moveTo(xTop + wheelHalfSpan, y0);
      ctx.lineTo(xBot + wheelHalfSpan, y1);
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.restore();
}

export interface GroundLightingParams {
  profileId: string;
  ambientEffect: string;
  scrollY: number;
  horizonBottomY: number;
  canvasW: number;
  canvasH: number;
  bounds: RoadVisualBoundsProvider;
  sector2Weight?: number;
  sector3Weight?: number;
  tunnelWeight?: number;
}

const GLOW_SPRITE_SIZE = 128;
const glowSpriteCache = new Map<string, HTMLCanvasElement>();

/**
 * Gera uma única vez um sprite radial suave 128x128 para a cor (r, g, b) e armazena em cache,
 * eliminando completamente a criação de CanvasRadialGradient dentro do loop de frame.
 */
function getCachedRadialGlowCanvas(r: number, g: number, b: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const key = `${r},${g},${b}`;
  const cached = glowSpriteCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = GLOW_SPRITE_SIZE;
  canvas.height = GLOW_SPRITE_SIZE;
  const gCtx = canvas.getContext('2d');
  if (!gCtx) return null;

  gCtx.imageSmoothingEnabled = true;
  gCtx.imageSmoothingQuality = 'high';
  const half = GLOW_SPRITE_SIZE * 0.5;
  const grad = gCtx.createRadialGradient(half, half, 2, half, half, half);
  grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 1)`);
  grad.addColorStop(0.52, `rgba(${r}, ${g}, ${b}, 0.46)`);
  grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

  gCtx.fillStyle = grad;
  gCtx.beginPath();
  gCtx.arc(half, half, half, 0, Math.PI * 2);
  gCtx.fill();

  glowSpriteCache.set(key, canvas);
  return canvas;
}

/**
 * Renderiza a Iluminação Projetada no Chão Hi-Bit:
 * - Usa sprites radiais pré-renderizados em cache com globalCompositeOperation = 'lighter' (zero alocação de gradiente por frame).
 * - Em pistas chuvosas/molhadas, projeta reflexos verticais esticados dos postes e luzes néon sobre o asfalto molhado.
 * - Nos Setores 2 e 3 de pistas noturnas/néon, intensifica o brilho dos postes, reflexos coloridos e densidade lateral.
 * - Em trechos de túnel (tunnelWeight > 0), projeta sequência rítmica de luzes de sódio/LED nas laterais.
 */
export function renderGroundProjectedLighting(
  ctx: CanvasRenderingContext2D,
  params: GroundLightingParams
): void {
  const {
    profileId,
    ambientEffect,
    scrollY,
    horizonBottomY,
    canvasW,
    canvasH,
    bounds,
    sector2Weight = 0,
    sector3Weight = 0,
    tunnelWeight = 0,
  } = params;

  const startY = Math.max(0, Math.floor(horizonBottomY));
  const endY = Math.ceil(canvasH + 36);
  if (endY <= startY) return;

  const safeScroll = Number.isFinite(scrollY) ? scrollY : 0;
  const isWetAsphalt =
    ambientEffect === 'rain_light' || ambientEffect === 'neon_rain' || profileId === 'S10';
  const wetAlphaBoost = isWetAsphalt ? 0.07 : 0;
  const urbanSectorBoost = sector2Weight * 0.035 + sector3Weight * 0.065;
  const poolScaleY = isWetAsphalt ? 1.85 : 1.0;

  const isNeonTrack =
    profileId === 'S04' ||
    profileId === 'S11' ||
    profileId === 'S12' ||
    ambientEffect === 'neon_night' ||
    ambientEffect === 'neon_rain';

  const isTunnelTrack =
    profileId === 'S22' || ambientEffect === 'tunnel_dark';

  const isNightOrTunnelOrNeon =
    isNeonTrack ||
    isTunnelTrack ||
    ambientEffect === 'night_headlights' ||
    ambientEffect === 'night_urban' ||
    ambientEffect === 'desert_night' ||
    ambientEffect === 'grand_prix_lights' ||
    profileId === 'S10' ||
    profileId === 'S21' ||
    profileId === 'S23' ||
    profileId === 'S25';

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.globalCompositeOperation = 'lighter';

  const drawRadialLightPool = (
    poolX: number,
    poolY: number,
    radius: number,
    r: number,
    g: number,
    b: number,
    baseAlpha: number,
    customScaleY = poolScaleY
  ) => {
    if (!Number.isFinite(poolX) || !Number.isFinite(poolY) || !Number.isFinite(radius) || radius <= 2) {
      return;
    }
    const finalAlpha = Math.max(
      0,
      Math.min(0.55, baseAlpha + wetAlphaBoost + (isNightOrTunnelOrNeon ? urbanSectorBoost : sector3Weight * 0.035))
    );
    if (finalAlpha <= 0.005) return;

    const glowCanvas = getCachedRadialGlowCanvas(r, g, b);
    if (!glowCanvas) return;

    const w = radius * 2;
    const h = radius * 2 * customScaleY;
    ctx.globalAlpha = finalAlpha;
    ctx.drawImage(glowCanvas, poolX - radius, poolY - h * 0.5, w, h);

    // Em asfalto molhado, adiciona reflexo vertical fino esticado (espelhamento de poste no pavimento úmido)
    if (isWetAsphalt && finalAlpha > 0.06) {
      const streakW = Math.max(8, radius * 0.42);
      const streakH = radius * 3.4;
      ctx.globalAlpha = finalAlpha * 0.52;
      ctx.drawImage(glowCanvas, poolX - streakW * 0.5, poolY - streakH * 0.35, streakW, streakH);
    }
  };

  // Se estiver dentro de um trecho de túnel da jornada (Setor 2 / transição 2->3), projeta sequência de luzes de sódio/LED nas laterais
  if (tunnelWeight > 0.03) {
    const tunnelLampSpacing = 96;
    const tOffset = ((safeScroll % tunnelLampSpacing) + tunnelLampSpacing) % tunnelLampSpacing;
    for (let ty = tOffset - tunnelLampSpacing; ty < endY + 50; ty += tunnelLampSpacing) {
      if (ty < startY - 45 || ty > endY + 45) continue;
      const sampleY = Math.max(startY, Math.min(endY, ty));
      const bT = bounds.getRoadBoundsAtY
        ? bounds.getRoadBoundsAtY(sampleY)
        : { roadLeftX: bounds.roadLeftX, roadRightX: bounds.roadRightX };
      const rL = bT.roadLeftX;
      const rR = bT.roadRightX;
      const rW = rR - rL;
      if (rW < 30) continue;

      const tIdx = Math.abs(Math.floor((safeScroll - ty) / tunnelLampSpacing));
      const isLedStrip = isNeonTrack && tIdx % 3 === 0;
      const lr = isLedStrip ? 56 : 255;
      const lg = isLedStrip ? 189 : 185;
      const lb = isLedStrip ? 248 : 75;
      const tAlpha = (0.18 + (tIdx % 2) * 0.04) * tunnelWeight;

      drawRadialLightPool(rL + 14, ty, 44, lr, lg, lb, tAlpha, 1.35);
      drawRadialLightPool(rR - 14, ty, 44, lr, lg, lb, tAlpha, 1.35);
    }
  }

  const baseLampSpacing = isTunnelTrack ? 120 : 180;
  const lampSpacing = baseLampSpacing;
  const lampOffset = ((safeScroll % lampSpacing) + lampSpacing) % lampSpacing;

  for (let ly = lampOffset - lampSpacing; ly < endY + 70; ly += lampSpacing) {
    if (ly < startY - 65 || ly > endY + 65) continue;

    const sampleY = Math.max(startY, Math.min(endY, ly));
    const roadB = bounds.getRoadBoundsAtY
      ? bounds.getRoadBoundsAtY(sampleY)
      : { roadLeftX: bounds.roadLeftX, roadRightX: bounds.roadRightX };
    const roadL = roadB.roadLeftX;
    const roadR = roadB.roadRightX;
    const roadW = roadR - roadL;
    if (!Number.isFinite(roadL) || !Number.isFinite(roadR) || roadW < 30) continue;

    const slotIndex = Math.abs(Math.floor((safeScroll - ly) / lampSpacing));

    if (isTunnelTrack) {
      const centerPoolX = (roadL + roadR) * 0.5;
      drawRadialLightPool(centerPoolX, ly, Math.min(66, roadW * 0.38), 255, 200, 110, 0.16);
      continue;
    }

    if (isNightOrTunnelOrNeon) {
      const leftY = ly;
      const rightY = ly + lampSpacing * 0.55;

      if (leftY >= startY - 65 && leftY <= endY + 65) {
        const bL = bounds.getRoadBoundsAtY
          ? bounds.getRoadBoundsAtY(Math.max(startY, Math.min(endY, leftY)))
          : roadB;
        const poolLX = bL.roadLeftX + Math.min(26, (bL.roadRightX - bL.roadLeftX) * 0.16);
        if (isNeonTrack) {
          const isCyan = slotIndex % 2 === 0;
          if (slotIndex % 3 === 0) {
            drawRadialLightPool(poolLX, leftY, 58, 255, 200, 110, 0.17);
          } else if (isCyan) {
            drawRadialLightPool(poolLX, leftY, 64, 0, 230, 255, 0.16);
          } else {
            drawRadialLightPool(poolLX, leftY, 64, 255, 40, 160, 0.16);
          }
        } else {
          drawRadialLightPool(poolLX, leftY, 58, 255, 200, 110, 0.17);
        }
      }

      if (rightY >= startY - 65 && rightY <= endY + 65) {
        const bR = bounds.getRoadBoundsAtY
          ? bounds.getRoadBoundsAtY(Math.max(startY, Math.min(endY, rightY)))
          : roadB;
        const poolRX = bR.roadRightX - Math.min(26, (bR.roadRightX - bR.roadLeftX) * 0.16);
        if (isNeonTrack) {
          const isMagenta = (slotIndex + 1) % 2 === 0;
          if ((slotIndex + 1) % 3 === 0) {
            drawRadialLightPool(poolRX, rightY, 58, 255, 200, 110, 0.17);
          } else if (isMagenta) {
            drawRadialLightPool(poolRX, rightY, 64, 255, 40, 160, 0.16);
          } else {
            drawRadialLightPool(poolRX, rightY, 64, 0, 230, 255, 0.16);
          }
        } else {
          drawRadialLightPool(poolRX, rightY, 58, 255, 200, 110, 0.17);
        }
      }

      // Nos Setores 2 e 3 (trechos urbanos densos e reta final), adiciona par intermediário de iluminação lateral e reflexos coloridos
      const extraDensityWeight = Math.max(sector2Weight * 0.65, sector3Weight);
      if (extraDensityWeight > 0.04) {
        const extraY = ly + lampSpacing * 0.27;
        if (extraY >= startY - 60 && extraY <= endY + 60) {
          const bE = bounds.getRoadBoundsAtY
            ? bounds.getRoadBoundsAtY(Math.max(startY, Math.min(endY, extraY)))
            : roadB;
          const isLeftExtra = slotIndex % 2 === 0;
          const poolEX = isLeftExtra ? bE.roadLeftX + 20 : bE.roadRightX - 20;
          const er = isNeonTrack ? (isLeftExtra ? 0 : 255) : 255;
          const eg = isNeonTrack ? (isLeftExtra ? 229 : 55) : 210;
          const eb = isNeonTrack ? (isLeftExtra ? 255 : 175) : 125;
          drawRadialLightPool(poolEX, extraY, 54, er, eg, eb, 0.14 * extraDensityWeight);
        }
      }
    } else {
      // Pistas diurnas / pôr do sol: reflexo solar quente nas bordas (intensificado gradualmente nos Setores 2 e 3)
      const isLeft = slotIndex % 2 === 0;
      const poolX = isLeft
        ? roadL + Math.min(20, roadW * 0.12)
        : roadR - Math.min(20, roadW * 0.12);
      const dayBaseAlpha = 0.06 + sector2Weight * 0.03 + sector3Weight * 0.04;
      drawRadialLightPool(poolX, ly, 50, 255, 215 - Math.round(sector3Weight * 40), 145, dayBaseAlpha);

      if (sector3Weight > 0.05) {
        const oppX = !isLeft
          ? roadL + Math.min(20, roadW * 0.12)
          : roadR - Math.min(20, roadW * 0.12);
        drawRadialLightPool(oppX, ly + lampSpacing * 0.5, 48, 255, 180, 120, 0.07 * sector3Weight);
      }
    }
  }

  if (isNeonTrack) {
    const bbSpacing = 260;
    const bbOffset = (((safeScroll + 85) % bbSpacing) + bbSpacing) % bbSpacing;
    const neonBoost = 1 + sector2Weight * 0.25 + sector3Weight * 0.45;
    for (let by = bbOffset - bbSpacing; by < endY + 70; by += bbSpacing) {
      if (by < startY - 65 || by > endY + 65) continue;
      const sampleY = Math.max(startY, Math.min(endY, by));
      const b = bounds.getRoadBoundsAtY
        ? bounds.getRoadBoundsAtY(sampleY)
        : { roadLeftX: bounds.roadLeftX, roadRightX: bounds.roadRightX };
      const slot = Math.abs(Math.floor((safeScroll + 85 - by) / bbSpacing));
      const isLeft = slot % 2 === 0;
      const poolX = isLeft ? b.roadLeftX + 18 : b.roadRightX - 18;
      if (slot % 2 === 0) {
        drawRadialLightPool(poolX, by, 66, 0, 230, 255, 0.14 * neonBoost);
      } else {
        drawRadialLightPool(poolX, by, 66, 255, 40, 160, 0.14 * neonBoost);
      }
    }
  }

  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
  void canvasW;
}



