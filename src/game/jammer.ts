import { getPoliceMaxHp } from './physics';
import { EmpHelicopterState, PlayerState, TrafficCar } from './types';

export const JAMMER_BASE_COOLDOWN_SEC = 20.0;
export const JAMMER_REWARD_REDUCTION_SEC = 1.5;
export const JAMMER_PULSE_RADIUS_PX = 148;
export const JAMMER_WAVE_START_RADIUS_PX = 12;
export const JAMMER_WAVE_DURATION_SEC = 0.42;
export const JAMMER_IGNITION_FLASH_SEC = 0.04; // ~2 frames at 60 FPS
export const JAMMER_STUN_STANDARD_SEC = 1.6;
export const JAMMER_STUN_ARMORED_SEC = 1.5;
export const JAMMER_STUN_DURATION_SEC = JAMMER_STUN_STANDARD_SEC;
export const JAMMER_EMP_COOLDOWN_RESET_SEC = 9.0;

// Calibrated light tactical damage ratios (never hit-kill at full HP)
export const JAMMER_DAMAGE_STANDARD_RATIO = 0.18; // 18% (within 15%-20%)
export const JAMMER_DAMAGE_ARMORED_RATIO = 0.10; // 10% (within 8%-12%)
export const JAMMER_ARMORED_SPEED_CUT = 0.45; // ~45% speed cut on SWAT armored units

export interface JammerImpactArc {
  targetX: number;
  targetY: number;
  life: number;
  maxLife: number;
  seed: number;
}

export interface JammerSkidPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  shade: string;
}

export interface JammerImpactSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

export interface JammerPulseWave {
  x: number;
  y: number;
  radius: number;
  prevRadius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  ignitionTimer: number;
  empCancelled: boolean;
  hitEntityIds: Record<number, true>;
  seed: number;
}

export interface JammerState {
  cooldownRemainingSec: number;
  maxCooldownSec: number;
  chargeRatio: number; // 0..1 (1 = 100% ready)
  ready: boolean;
  activeWave: JammerPulseWave | null;
  stunnedPoliceTimers: Record<number, number>;
  impactArcs: JammerImpactArc[];
  skidPuffs: JammerSkidPuff[];
  impactSparks: JammerImpactSpark[];
  empInterceptFlashTimer: number;
  empInterceptOriginX: number;
  empInterceptOriginY: number;
  empInterceptTargetX: number;
  empInterceptTargetY: number;
  animPhase: number;
  pulseCount: number;
}

export interface JammerTriggerResult {
  triggered: boolean;
  repelledPoliceIds: number[];
  neutralizedPoliceIds: number[];
  empCancelled: boolean;
  shakeTraumaDelta: number;
}

export interface JammerStepResult {
  hitPoliceIds: number[];
  neutralizedPoliceIds: number[];
  shakeTraumaDelta: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function deterministicRand(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function createInitialJammerState(): JammerState {
  return {
    cooldownRemainingSec: 0,
    maxCooldownSec: JAMMER_BASE_COOLDOWN_SEC,
    chargeRatio: 1,
    ready: true,
    activeWave: null,
    stunnedPoliceTimers: {},
    impactArcs: [],
    skidPuffs: [],
    impactSparks: [],
    empInterceptFlashTimer: 0,
    empInterceptOriginX: 0,
    empInterceptOriginY: 0,
    empInterceptTargetX: 0,
    empInterceptTargetY: 0,
    animPhase: 0,
    pulseCount: 0,
  };
}

export function resetJammerState(
  state?: JammerState,
  preserveOnResume = false,
  maxCooldownSec = JAMMER_BASE_COOLDOWN_SEC
): JammerState {
  if (preserveOnResume && state) {
    return state;
  }
  const next = createInitialJammerState();
  next.maxCooldownSec = Math.max(8, maxCooldownSec);
  return next;
}

export function reduceJammerCooldown(
  state: JammerState,
  eventCount = 1,
  reductionPerEventSec = JAMMER_REWARD_REDUCTION_SEC
): void {
  if (eventCount <= 0 || state.cooldownRemainingSec <= 0) return;
  const totalReduction = Math.max(0, eventCount) * Math.max(0, reductionPerEventSec);
  state.cooldownRemainingSec = Math.max(0, state.cooldownRemainingSec - totalReduction);
  state.ready = state.cooldownRemainingSec <= 0;
  state.chargeRatio = state.ready
    ? 1
    : clamp(1 - state.cooldownRemainingSec / state.maxCooldownSec, 0, 1);
}

/**
 * Exact distance from wave origin (wx, wy) to the nearest point on a vehicle's real AABB hitbox.
 * Returns <= radius on the exact frame the expanding wavefront touches/crosses the hitbox.
 */
export function computeDistanceToCarHitbox(
  wx: number,
  wy: number,
  car: Pick<TrafficCar, 'x' | 'y' | 'width' | 'height'>
): number {
  const halfW = car.width * 0.5;
  const halfH = car.height * 0.5;
  const closestX = clamp(wx, car.x - halfW, car.x + halfW);
  const closestY = clamp(wy, car.y - halfH, car.y + halfH);
  return Math.hypot(closestX - wx, closestY - wy);
}

function computeSafeLateralOffsetForPolice(
  car: TrafficCar,
  desiredOffsetX: number,
  roadHalfWidth: number,
  allTraffic: TrafficCar[]
): number {
  const safeHalf = Math.max(24, roadHalfWidth - car.width * 0.5 - 4);
  let clampedOffset = clamp(desiredOffsetX, -safeHalf, safeHalf);

  // Never push a pursuing police cruiser inside another solid stationary roadblock cruiser
  for (let i = 0; i < allTraffic.length; i++) {
    const rb = allTraffic[i];
    if (rb.id === car.id || rb.wrecked || !rb.isRoadblockCruiser) continue;
    const minDy = (car.height + rb.height) * 0.5 + 8;
    const minDx = (car.width + rb.width) * 0.5 + 4;
    if (Math.abs(car.y - rb.y) < minDy && Math.abs(clampedOffset - rb.roadOffsetX) < minDx) {
      const pushAwayDir = clampedOffset >= rb.roadOffsetX ? 1 : -1;
      const candidate = rb.roadOffsetX + pushAwayDir * minDx;
      if (Math.abs(candidate) <= safeHalf) {
        clampedOffset = candidate;
      } else {
        clampedOffset = clamp(rb.roadOffsetX - pushAwayDir * minDx, -safeHalf, safeHalf);
      }
    }
  }

  return clamp(clampedOffset, -safeHalf, safeHalf);
}

function spawnTargetImpactVfx(
  state: JammerState,
  car: TrafficCar,
  ux: number,
  uy: number,
  seedBase: number
): void {
  // Electric arc jumping from wavefront/player to struck vehicle
  state.impactArcs.push({
    targetX: car.x,
    targetY: car.y,
    life: 0.18,
    maxLife: 0.18,
    seed: seedBase,
  });
  if (state.impactArcs.length > 10) {
    state.impactArcs.shift();
  }

  // Dry gray tire-skid smoke blocks emitted from the pushed vehicle's rear tires
  const tireY = car.y + car.height * 0.36;
  const shades = ['#475569', '#64748b', '#94a3b8'];
  for (let k = 0; k < 5; k++) {
    const r1 = deterministicRand(seedBase + k * 3.1);
    const r2 = deterministicRand(seedBase + k * 7.7);
    const side = k % 2 === 0 ? -1 : 1;
    state.skidPuffs.push({
      x: car.x + side * (car.width * 0.32) + (r1 - 0.5) * 4,
      y: tireY + (r2 - 0.5) * 4,
      vx: -ux * (14 + r1 * 22) + (r2 - 0.5) * 18,
      vy: 38 + r2 * 44,
      life: 0.24 + r1 * 0.16,
      maxLife: 0.4,
      size: r1 > 0.55 ? 4 : 3,
      shade: shades[k % shades.length],
    });
  }
  if (state.skidPuffs.length > 48) {
    state.skidPuffs.splice(0, state.skidPuffs.length - 48);
  }

  // High-contrast crisp radial impact sparks
  for (let s = 0; s < 6; s++) {
    const r1 = deterministicRand(seedBase + 19 + s * 5.3);
    const r2 = deterministicRand(seedBase + 31 + s * 2.9);
    const ang = Math.atan2(uy, ux) + (r1 - 0.5) * 1.3;
    const spd = 85 + r2 * 115;
    state.impactSparks.push({
      x: car.x - ux * (car.width * 0.35),
      y: car.y - uy * (car.height * 0.25),
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      life: 0.14 + r1 * 0.1,
      maxLife: 0.24,
    });
  }
  if (state.impactSparks.length > 48) {
    state.impactSparks.splice(0, state.impactSparks.length - 48);
  }
}

/**
 * Applies a single 1:1 synchronized wavefront impact to a struck police entity.
 * Strictly respects:
 * - radial push vector from player center -> target center (never pulling inward)
 * - safe road bounds (never pushing outside guardrails)
 * - light calibrated HP damage per police class (never hit-kill at full HP)
 * - synchronized visual + hitbox updates for roadblock cruisers
 */
function applyWavefrontHitToPolice(params: {
  state: JammerState;
  wave: JammerPulseWave;
  car: TrafficCar;
  player: Pick<PlayerState, 'x' | 'y' | 'speedKmh'>;
  traffic: TrafficCar[];
  roadCenter: number;
  roadHalfWidth: number;
}): { neutralized: boolean } {
  const { state, wave, car, player, traffic, roadCenter, roadHalfWidth } = params;

  const isArmored = car.policeTier === 4;
  const isRoadblock = Boolean(car.isRoadblockCruiser);
  const stunDuration = isArmored ? JAMMER_STUN_ARMORED_SEC : JAMMER_STUN_STANDARD_SEC;

  // 1. Strict radial vector: from player center -> target center
  const dx = car.x - wave.x;
  const dy = car.y - wave.y;
  const rawDist = Math.hypot(dx, dy);
  const playerOffset = player.x - roadCenter;

  let ux: number;
  let uy: number;
  if (rawDist >= 1.5) {
    ux = dx / rawDist;
    uy = dy / rawDist;
  } else {
    // Dead-center fallback: push laterally toward the wider asphalt side + slightly back
    const fallbackX = playerOffset <= 0 ? 1 : -1;
    const inv = 1 / Math.hypot(fallbackX, 0.45);
    ux = fallbackX * inv;
    uy = 0.45 * inv;
  }

  // 2. Calibrated light tactical damage (15%-20% common/interceptor; 8%-12% SWAT armored)
  const maxHp = car.maxHp ?? getPoliceMaxHp(car.policeTier);
  const curHp = car.hp ?? maxHp;
  const dmgRatio = isArmored ? JAMMER_DAMAGE_ARMORED_RATIO : JAMMER_DAMAGE_STANDARD_RATIO;
  const dmg = Math.max(1, Math.round(maxHp * dmgRatio));
  car.maxHp = maxHp;
  car.hp = Math.max(0, curHp - dmg);

  const neutralized = car.hp <= 0;
  if (neutralized) {
    car.wrecked = true;
    car.crashTimer = 0.85;
  }

  // 3. Stun & flash state
  state.stunnedPoliceTimers[car.id] = stunDuration;
  car.hitFlashTimer = 0.22;
  car.isBraking = true;
  car.pitLungeCooldown = Math.max(car.pitLungeCooldown ?? 0, stunDuration + 0.65);
  car.reactionTimer = Math.max(car.reactionTimer ?? 0, stunDuration);

  const distFactor = clamp(1 - rawDist / (JAMMER_PULSE_RADIUS_PX * 1.15), 0.4, 1);
  const safeHalf = Math.max(24, roadHalfWidth - car.width * 0.5 - 4);

  if (isRoadblock) {
    // Roadblocks: controlled radial shove + yaw rotation syncing visual & hitbox on the exact same frame
    const lateralDir = Math.abs(ux) >= 0.18 ? Math.sign(ux) : car.roadOffsetX >= 0 ? 1 : -1;
    const shoveX = Math.round(lateralDir * (16 + 8 * distFactor));
    const nextOffset = clamp(car.roadOffsetX + shoveX, -safeHalf, safeHalf);
    car.roadOffsetX = nextOffset;
    car.x = roadCenter + nextOffset;
    car.y += Math.round(uy * (8 + 5 * distFactor));
    const baseAngle = car.roadblockAngle ?? 0;
    const rotDelta = lateralDir * (0.28 + 0.14 * distFactor);
    car.roadblockAngle = clamp(baseAngle + rotDelta, -0.92, 0.92);
  } else if (isArmored) {
    // Armored SWAT: ~45% speed cut + contained radial displacement + ~1.5s stun
    const radialMag = 10 + 5 * distFactor;
    const desiredOffset = car.roadOffsetX + Math.round(ux * radialMag);
    const safeOffset = computeSafeLateralOffsetForPolice(car, desiredOffset, roadHalfWidth, traffic);
    car.roadOffsetX = safeOffset;
    car.x = roadCenter + safeOffset;
    car.y += Math.round(uy * radialMag);
    car.lateralVx = Math.round(ux * 48 * distFactor);
    car.speedKmh = Math.max(52, Math.round(car.speedKmh * (1 - JAMMER_ARMORED_SPEED_CUT)));
  } else {
    // Common police & interceptors: firm radial push strictly player -> target + ~1.6s stun
    const radialMag = 24 + 14 * distFactor;
    const desiredOffset = car.roadOffsetX + Math.round(ux * radialMag);
    const safeOffset = computeSafeLateralOffsetForPolice(car, desiredOffset, roadHalfWidth, traffic);
    car.roadOffsetX = safeOffset;
    car.x = roadCenter + safeOffset;
    car.y += Math.round(uy * radialMag);
    car.lateralVx = Math.round(ux * 102 * distFactor);
    car.speedKmh = Math.max(58, Math.min(car.speedKmh * 0.56, player.speedKmh * 0.62));
  }

  spawnTargetImpactVfx(state, car, ux, uy, wave.seed + car.id * 17.3);
  return { neutralized };
}

function sweepWavefrontHits(params: {
  state: JammerState;
  wave: JammerPulseWave;
  player: Pick<PlayerState, 'x' | 'y' | 'speedKmh'>;
  traffic: TrafficCar[];
  roadCenter: number;
  roadHalfWidth: number;
}): { hitPoliceIds: number[]; neutralizedPoliceIds: number[] } {
  const { state, wave, player, traffic, roadCenter, roadHalfWidth } = params;
  const hitPoliceIds: number[] = [];
  const neutralizedPoliceIds: number[] = [];

  for (let i = 0; i < traffic.length; i++) {
    const car = traffic[i];
    // Civilians (car.kind !== 'police') and wrecked cars are strictly immune
    if (car.kind !== 'police' || car.wrecked) continue;
    // Max 1 hit per entity per pulse
    if (wave.hitEntityIds[car.id]) continue;

    // 1:1 synchronized wavefront crossing of the entity's actual hitbox
    const edgeDist = computeDistanceToCarHitbox(wave.x, wave.y, car);
    if (edgeDist > wave.radius) continue;

    wave.hitEntityIds[car.id] = true;
    hitPoliceIds.push(car.id);

    const { neutralized } = applyWavefrontHitToPolice({
      state,
      wave,
      car,
      player,
      traffic,
      roadCenter,
      roadHalfWidth,
    });
    if (neutralized) {
      neutralizedPoliceIds.push(car.id);
    }
  }

  return { hitPoliceIds, neutralizedPoliceIds };
}

export function triggerJammerPulse(params: {
  state: JammerState;
  player: Pick<PlayerState, 'x' | 'y' | 'speedKmh'>;
  traffic: TrafficCar[];
  empHeli: EmpHelicopterState;
  roadCenter: number;
  roadHalfWidth: number;
  radiusMult?: number;
}): JammerTriggerResult {
  const { state, player, traffic, empHeli, roadCenter, roadHalfWidth } = params;
  const radiusMult = Math.max(1, Math.min(1.25, params.radiusMult ?? 1));
  if (!state.ready || state.cooldownRemainingSec > 0) {
    return {
      triggered: false,
      repelledPoliceIds: [],
      neutralizedPoliceIds: [],
      empCancelled: false,
      shakeTraumaDelta: 0,
    };
  }

  state.cooldownRemainingSec = state.maxCooldownSec;
  state.chargeRatio = 0;
  state.ready = false;
  state.pulseCount += 1;

  // 1. Anti-EMP ("Corte de EMP"): immediate dry cut of helicopter EMP lock/aim + beam interference VFX
  let empCancelled = false;
  if (empHeli.active && !empHeli.retreating && empHeli.warningTimer > 0) {
    empCancelled = true;
    state.empInterceptOriginX = empHeli.x || player.x;
    state.empInterceptOriginY = (empHeli.y || 40) + 8;
    state.empInterceptTargetX = empHeli.targetX || player.x;
    state.empInterceptTargetY = empHeli.targetY || player.y;
    state.empInterceptFlashTimer = 0.52;
    empHeli.warningTimer = 0;
    empHeli.dischargeFlashTimer = 0;
    empHeli.empCooldown = Math.max(empHeli.empCooldown, JAMMER_EMP_COOLDOWN_RESET_SEC);
  }

  // 2. Spawn expanding tactical EMP wavefront with 2-frame ignition flash
  const wave: JammerPulseWave = {
    x: player.x,
    y: player.y,
    radius: JAMMER_WAVE_START_RADIUS_PX,
    prevRadius: 0,
    maxRadius: Math.round(JAMMER_PULSE_RADIUS_PX * radiusMult),
    life: JAMMER_WAVE_DURATION_SEC,
    maxLife: JAMMER_WAVE_DURATION_SEC,
    ignitionTimer: JAMMER_IGNITION_FLASH_SEC,
    empCancelled,
    hitEntityIds: {},
    seed: state.pulseCount * 37 + Math.round(player.x + player.y),
  };
  state.activeWave = wave;

  // 3. Immediate frame-0 sweep for any police car already overlapping the ignition radius
  const { hitPoliceIds, neutralizedPoliceIds } = sweepWavefrontHits({
    state,
    wave,
    player,
    traffic,
    roadCenter,
    roadHalfWidth,
  });

  return {
    triggered: true,
    repelledPoliceIds: hitPoliceIds,
    neutralizedPoliceIds,
    empCancelled,
    shakeTraumaDelta: empCancelled ? 0.38 : 0.26, // Crisp dry micro screen shake on firing
  };
}

export function stepJammerState(params: {
  state: JammerState;
  dt: number;
  player: Pick<PlayerState, 'x' | 'y' | 'speedKmh'>;
  traffic: TrafficCar[];
  roadCenter: number;
  roadHalfWidth: number;
  rewardEventsThisFrame?: number;
}): JammerStepResult {
  const { state, dt, player, traffic, roadCenter, roadHalfWidth, rewardEventsThisFrame = 0 } = params;
  state.animPhase += dt;

  if (state.cooldownRemainingSec > 0) {
    state.cooldownRemainingSec = Math.max(0, state.cooldownRemainingSec - dt);
    if (rewardEventsThisFrame > 0) {
      reduceJammerCooldown(state, rewardEventsThisFrame, JAMMER_REWARD_REDUCTION_SEC);
    }
    state.ready = state.cooldownRemainingSec <= 0;
    state.chargeRatio = state.ready
      ? 1
      : clamp(1 - state.cooldownRemainingSec / state.maxCooldownSec, 0, 1);
  } else {
    state.cooldownRemainingSec = 0;
    state.ready = true;
    state.chargeRatio = 1;
  }

  if (state.empInterceptFlashTimer > 0) {
    state.empInterceptFlashTimer = Math.max(0, state.empInterceptFlashTimer - dt);
  }

  // Update short impact arcs, tire skid smoke puffs, and impact sparks
  for (let i = state.impactArcs.length - 1; i >= 0; i--) {
    state.impactArcs[i].life -= dt;
    if (state.impactArcs[i].life <= 0) state.impactArcs.splice(i, 1);
  }
  for (let i = state.skidPuffs.length - 1; i >= 0; i--) {
    const puff = state.skidPuffs[i];
    puff.life -= dt;
    puff.x += puff.vx * dt;
    puff.y += puff.vy * dt;
    if (puff.life <= 0) state.skidPuffs.splice(i, 1);
  }
  for (let i = state.impactSparks.length - 1; i >= 0; i--) {
    const sp = state.impactSparks[i];
    sp.life -= dt;
    sp.x += sp.vx * dt;
    sp.y += sp.vy * dt;
    if (sp.life <= 0) state.impactSparks.splice(i, 1);
  }

  let hitPoliceIds: number[] = [];
  let neutralizedPoliceIds: number[] = [];

  if (state.activeWave) {
    const w = state.activeWave;
    w.prevRadius = w.radius;
    w.life = Math.max(0, w.life - dt);
    if (w.ignitionTimer > 0) {
      w.ignitionTimer = Math.max(0, w.ignitionTimer - dt);
    }
    const t = 1 - w.life / w.maxLife;
    // Crisp high-energy tactical expansion curve
    const eased = 1 - Math.pow(1 - clamp(t, 0, 1), 1.85);
    w.x = player.x;
    w.y = player.y;
    w.radius = JAMMER_WAVE_START_RADIUS_PX + (w.maxRadius - JAMMER_WAVE_START_RADIUS_PX) * eased;

    // 1:1 Synchronized hit sweep as wavefront crosses each target's real hitbox
    const swept = sweepWavefrontHits({
      state,
      wave: w,
      player,
      traffic,
      roadCenter,
      roadHalfWidth,
    });
    hitPoliceIds = swept.hitPoliceIds;
    neutralizedPoliceIds = swept.neutralizedPoliceIds;

    if (w.life <= 0) {
      state.activeWave = null;
    }
  }

  // Maintain stun & dry deceleration on police units hit by the pulse
  const stunnedIds = Object.keys(state.stunnedPoliceTimers);
  for (let i = 0; i < stunnedIds.length; i++) {
    const id = Number(stunnedIds[i]);
    const rem = (state.stunnedPoliceTimers[id] ?? 0) - dt;
    if (rem <= 0) {
      delete state.stunnedPoliceTimers[id];
      continue;
    }
    state.stunnedPoliceTimers[id] = rem;

    const cruiser = traffic.find((c) => c.id === id && c.kind === 'police' && !c.wrecked);
    if (!cruiser) {
      delete state.stunnedPoliceTimers[id];
      continue;
    }

    cruiser.isBraking = true;
    cruiser.pitLungeCooldown = Math.max(cruiser.pitLungeCooldown ?? 0, rem + 0.4);
    cruiser.reactionTimer = Math.max(cruiser.reactionTimer ?? 0, rem);
    if (!cruiser.isRoadblockCruiser) {
      const isArmored = cruiser.policeTier === 4;
      const stunnedMaxKmh = isArmored
        ? Math.max(52, Math.min(165, player.speedKmh * 0.58))
        : Math.max(62, Math.min(148, player.speedKmh * 0.64));
      if (cruiser.speedKmh > stunnedMaxKmh) {
        cruiser.speedKmh = Math.max(stunnedMaxKmh, cruiser.speedKmh - 260 * dt);
      }
      // Keep stunned cruiser strictly inside safe road bounds
      const safeOffset = computeSafeLateralOffsetForPolice(
        cruiser,
        cruiser.roadOffsetX,
        roadHalfWidth,
        traffic
      );
      cruiser.roadOffsetX = safeOffset;
      cruiser.x = roadCenter + safeOffset;

      // Occasional dry tire-skid smoke while sliding out during initial stun window
      if (rem > (isArmored ? JAMMER_STUN_ARMORED_SEC : JAMMER_STUN_STANDARD_SEC) - 0.55) {
        const tick = Math.floor(state.animPhase * 22 + id);
        if (tick % 3 === 0 && state.skidPuffs.length < 44) {
          state.skidPuffs.push({
            x: cruiser.x + (tick % 2 === 0 ? -6 : 6),
            y: cruiser.y + cruiser.height * 0.38,
            vx: -(cruiser.lateralVx ?? 0) * 0.12,
            vy: 42,
            life: 0.2,
            maxLife: 0.24,
            size: 3,
            shade: tick % 2 === 0 ? '#64748b' : '#94a3b8',
          });
        }
      }
    }
  }

  return {
    hitPoliceIds,
    neutralizedPoliceIds,
    shakeTraumaDelta: hitPoliceIds.length > 0 ? 0.16 : 0,
  };
}

export function isPoliceStunnedByJammer(state: JammerState, carId: number): boolean {
  return (state.stunnedPoliceTimers[carId] ?? 0) > 0;
}

/**
 * Returns erratic malfunctioning siren state for stunned police cruisers:
 * - 'off': power blackout dropout
 * - 'red' | 'blue' | 'spark': irregular sputtering strobe
 */
export function getStunnedPoliceGiroflexState(
  state: JammerState,
  carId: number,
  animTime: number
): 'off' | 'red' | 'blue' | 'spark' | null {
  const rem = state.stunnedPoliceTimers[carId];
  if (!rem || rem <= 0) return null;
  const tick = Math.floor(animTime * 26) + carId * 7;
  const r = deterministicRand(tick * 1.37);
  if (r < 0.46) return 'off';
  if (r < 0.68) return 'spark';
  return r < 0.84 ? 'red' : 'blue';
}

function drawJaggedElectricBolt(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  segments: number,
  jitterPx: number,
  seed: number,
  outerColor: string,
  alpha: number
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 3) return;
  const nx = -dy / len;
  const ny = dx / len;

  const pts: Array<{ x: number; y: number }> = [{ x: Math.round(x0), y: Math.round(y0) }];
  for (let i = 1; i < segments; i++) {
    const f = i / segments;
    const r = deterministicRand(seed + i * 11.7) * 2 - 1;
    const envelope = Math.sin(f * Math.PI);
    const px = Math.round(x0 + dx * f + nx * r * jitterPx * envelope);
    const py = Math.round(y0 + dy * f + ny * r * jitterPx * envelope);
    pts.push({ x: px, y: py });
  }
  pts.push({ x: Math.round(x1), y: Math.round(y1) });

  ctx.save();
  ctx.lineJoin = 'miter';
  ctx.globalAlpha = alpha * 0.85;
  ctx.strokeStyle = outerColor;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.stroke();

  ctx.globalAlpha = alpha;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.stroke();
  ctx.restore();
}

export function renderJammerState(params: {
  ctx: CanvasRenderingContext2D;
  state: JammerState;
  player: Pick<PlayerState, 'x' | 'y'>;
  traffic: TrafficCar[];
}): void {
  const { ctx, state, player, traffic } = params;
  const tick = Math.floor(state.animPhase * 30);

  // 0. Dry pixel-snapped gray tire skid smoke blocks from shoved vehicles
  if (state.skidPuffs.length > 0) {
    ctx.save();
    for (let i = 0; i < state.skidPuffs.length; i++) {
      const p = state.skidPuffs[i];
      const a = clamp(p.life / p.maxLife, 0, 1) * 0.72;
      ctx.globalAlpha = a;
      ctx.fillStyle = p.shade;
      ctx.fillRect(Math.round(p.x - p.size * 0.5), Math.round(p.y - p.size * 0.5), p.size, p.size);
    }
    ctx.restore();
  }

  // 1. Tactical 16-bit EMP Pulse Wavefront (No smooth soap bubbles — pixel-snapped high-contrast dual front + radar static + jagged arcs)
  if (state.activeWave) {
    const w = state.activeWave;
    const lifeRatio = clamp(w.life / w.maxLife, 0, 1);
    const cx = Math.round(w.x);
    const cy = Math.round(w.y);
    const r = Math.round(w.radius);

    ctx.save();

    // 1a. Ignition Flash (first ~2 frames): concentrated ice-white flash directly under player chassis
    if (w.ignitionTimer > 0) {
      const igAlpha = clamp(w.ignitionTimer / JAMMER_IGNITION_FLASH_SEC, 0, 1);
      ctx.globalAlpha = igAlpha * 0.95;
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(cx - 18, cy - 26, 36, 52);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(cx - 12, cy - 18, 24, 36);
      // Crisp tactical cross-spike flash
      ctx.fillRect(cx - 34, cy - 1, 68, 2);
      ctx.fillRect(cx - 1, cy - 40, 2, 80);
    }

    // 1b. Fast Radar Interference Scanlines inside swept zone (dissipate rapidly, zero track clutter)
    if (lifeRatio > 0.22 && r > 22) {
      const scanAlpha = clamp((lifeRatio - 0.22) / 0.78, 0, 1) * 0.34;
      const lineCount = 5;
      for (let li = 0; li < lineCount; li++) {
        const rn = deterministicRand(w.seed + tick * 0.7 + li * 13.3);
        const dy = Math.round((rn * 2 - 1) * (r * 0.82));
        const halfChord = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)) * 0.88);
        if (halfChord < 8) continue;
        const segW = Math.max(10, Math.round(halfChord * (0.45 + deterministicRand(li + tick) * 0.7)));
        const segX = cx - halfChord + Math.round(deterministicRand(li * 5 + tick) * Math.max(1, halfChord * 2 - segW));
        ctx.globalAlpha = scanAlpha;
        ctx.fillStyle = li % 2 === 0 ? '#e0f2fe' : '#0284c7';
        ctx.fillRect(segX, cy + dy, segW, 1);
      }
    }

    // 1c. Dual Pixel-Snapped Tactical Wavefront with Signal Micro-Breaks & Subtle 1-2px Chromatic Aberration
    const segs = 32;
    const stepAng = (Math.PI * 2) / segs;

    const drawBrokenWaveBand = (
      rad: number,
      offsetX: number,
      color: string,
      widthPx: number,
      alpha: number,
      breakPhase: number
    ) => {
      if (rad < 4) return;
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = widthPx;
      ctx.beginPath();
      for (let s = 0; s < segs; s++) {
        // Deterministic signal dropouts/micro-breaks along the perimeter
        const gapNoise = deterministicRand(w.seed + s * 4.7 + breakPhase);
        if (gapNoise < 0.16) continue;
        const a0 = s * stepAng;
        const a1 = (s + 1) * stepAng;
        const x0 = Math.round(cx + offsetX + Math.cos(a0) * rad);
        const y0 = Math.round(cy + Math.sin(a0) * rad);
        const x1 = Math.round(cx + offsetX + Math.cos(a1) * rad);
        const y1 = Math.round(cy + Math.sin(a1) * rad);
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
      }
      ctx.stroke();
    };

    const breakPhase = Math.floor(state.animPhase * 18);

    // Subtle 1-2px outer chromatic aberration (dark crimson right + electric deep blue left)
    drawBrokenWaveBand(r + 1, 1.5, '#be123c', 1.2, lifeRatio * 0.42, breakPhase);
    drawBrokenWaveBand(r + 1, -1.5, '#1d4ed8', 1.2, lifeRatio * 0.52, breakPhase + 3);

    // Trailing steel-blue / dark cyan tactical wake band
    drawBrokenWaveBand(Math.max(4, r - 5), 0, '#0c4a6e', 3, lifeRatio * 0.72, breakPhase + 1);
    drawBrokenWaveBand(Math.max(4, r - 3), 0, '#0891b2', 2, lifeRatio * 0.88, breakPhase + 2);

    // Leading pure white high-voltage wire
    drawBrokenWaveBand(r, 0, '#ffffff', 1.5, Math.min(1, lifeRatio * 1.15), breakPhase);

    // Crisp pixel-snapped discharge ticks on wavefront corners (no round dots)
    ctx.globalAlpha = lifeRatio * 0.95;
    for (let s = 0; s < 10; s++) {
      const ang = (Math.PI * 2 * s) / 10 + (tick % 4) * 0.08;
      if (deterministicRand(w.seed + s * 9 + tick) < 0.25) continue;
      const sx = Math.round(cx + Math.cos(ang) * r);
      const sy = Math.round(cy + Math.sin(ang) * r);
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(sx - 2, sy - 1, 4, 2);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(sx - 1, sy, 2, 1);
    }

    // 1d. 5 Jagged Asymmetric Electric Arcs connecting player chassis to wavefront
    const arcCount = 5;
    for (let a = 0; a < arcCount; a++) {
      const baseAng =
        (Math.PI * 2 * a) / arcCount +
        (deterministicRand(w.seed + a * 23.1) - 0.5) * 0.45 +
        (tick % 3) * 0.06;
      const startR = 10;
      const sx = cx + Math.cos(baseAng) * startR;
      const sy = cy + Math.sin(baseAng) * startR;
      const ex = cx + Math.cos(baseAng) * r;
      const ey = cy + Math.sin(baseAng) * r;
      drawJaggedElectricBolt(
        ctx,
        sx,
        sy,
        ex,
        ey,
        5,
        Math.min(11, Math.max(4, r * 0.14)),
        w.seed + tick * 3 + a * 19,
        '#0284c7',
        lifeRatio * 0.92
      );
    }

    ctx.restore();
  }

  // 2. Electric Jumper Arcs snapping onto struck police units on the exact frame of impact
  if (state.impactArcs.length > 0) {
    for (let i = 0; i < state.impactArcs.length; i++) {
      const arc = state.impactArcs[i];
      const a = clamp(arc.life / arc.maxLife, 0, 1);
      drawJaggedElectricBolt(
        ctx,
        player.x,
        player.y,
        arc.targetX,
        arc.targetY,
        6,
        10,
        arc.seed + tick * 5,
        '#0369a1',
        a
      );
    }
  }

  // 3. Sharp directional impact sparks from wavefront strikes (white -> amber -> orange streaks)
  if (state.impactSparks.length > 0) {
    ctx.save();
    for (let i = 0; i < state.impactSparks.length; i++) {
      const sp = state.impactSparks[i];
      const a = clamp(sp.life / sp.maxLife, 0, 1);
      const speed = Math.hypot(sp.vx, sp.vy) || 1;
      const ux = sp.vx / speed;
      const uy = sp.vy / speed;
      const len = Math.max(4, Math.min(9, Math.round(speed * 0.045)));
      const x1 = Math.round(sp.x);
      const y1 = Math.round(sp.y);
      const x0 = Math.round(sp.x - ux * len);
      const y0 = Math.round(sp.y - uy * len);
      ctx.globalAlpha = a;
      ctx.strokeStyle = a > 0.6 ? '#38bdf8' : '#0284c7';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x1 - 1, y1 - 1, 2, 2);
    }
    ctx.restore();
  }

  // 4. Dry Helicopter EMP Beam-Cut Interference VFX (zero circular soap bubbles)
  if (state.empInterceptFlashTimer > 0) {
    const a = clamp(state.empInterceptFlashTimer / 0.52, 0, 1);
    const ox = Math.round(state.empInterceptOriginX || player.x);
    const oy = Math.round(state.empInterceptOriginY || 44);
    const tx = Math.round(state.empInterceptTargetX || player.x);
    const ty = Math.round(state.empInterceptTargetY || player.y);

    // Broken static discharge along the severed aim beam
    drawJaggedElectricBolt(ctx, ox, oy, tx, ty, 7, 9, tick * 11 + 5, '#0284c7', a * 0.9);

    ctx.save();
    // Horizontal signal-cut interference slices over the neutralized reticle
    for (let k = -2; k <= 2; k++) {
      const jitterX = Math.round((deterministicRand(tick + k * 7) - 0.5) * 14);
      const barW = 14 + Math.round(deterministicRand(tick * 2 + k) * 16);
      ctx.globalAlpha = a * 0.85;
      ctx.fillStyle = k % 2 === 0 ? '#ffffff' : '#38bdf8';
      ctx.fillRect(tx - Math.round(barW * 0.5) + jitterX, ty + k * 5, barW, 1);
    }
    // Crisp tactical signal-break "X" over neutralized aim point
    ctx.globalAlpha = a;
    ctx.strokeStyle = '#0369a1';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(tx - 11, ty - 11);
    ctx.lineTo(tx + 11, ty + 11);
    ctx.moveTo(tx + 11, ty - 11);
    ctx.lineTo(tx - 11, ty + 11);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(tx - 10, ty - 10);
    ctx.lineTo(tx + 10, ty + 10);
    ctx.moveTo(tx + 10, ty - 10);
    ctx.lineTo(tx - 10, ty + 10);
    ctx.stroke();
    ctx.restore();
  }

  // 5. Short erratic electric snap-arcs crackling on stunned police chassis during stun
  const stunnedIds = Object.keys(state.stunnedPoliceTimers);
  if (stunnedIds.length > 0) {
    for (let i = 0; i < traffic.length; i++) {
      const car = traffic[i];
      if (car.kind !== 'police' || car.wrecked) continue;
      const rem = state.stunnedPoliceTimers[car.id];
      if (!rem || rem <= 0) continue;

      const cx = Math.round(car.x);
      const cy = Math.round(car.y);
      const hw = Math.round(car.width * 0.48);
      const hh = Math.round(car.height * 0.42);

      // 2 short sharp broken electrical snaps across hood/roof per frame
      for (let k = 0; k < 2; k++) {
        const seed = tick * 13 + car.id * 29 + k * 17;
        if (deterministicRand(seed) < 0.28) continue;
        const sx = cx + Math.round((deterministicRand(seed + 1) * 2 - 1) * hw);
        const sy = cy + Math.round((deterministicRand(seed + 2) * 2 - 1) * hh);
        const ex = sx + Math.round((deterministicRand(seed + 3) * 2 - 1) * 12);
        const ey = sy + Math.round((deterministicRand(seed + 4) * 2 - 1) * 12);
        drawJaggedElectricBolt(ctx, sx, sy, ex, ey, 3, 4, seed, '#0284c7', 0.92);
      }
    }
  }
}
