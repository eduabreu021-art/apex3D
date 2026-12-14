import { applyNearMissNitroChain } from './physics';
import { getCampaignPackPaceMps } from './tacticalCampaign';
import {
  CampaignActId,
  GameMode,
  NemesisState,
  PLAYER_HEIGHT,
  PLAYER_WIDTH,
  PlayerState,
  RaceTelemetry,
  RivalState,
  TrafficCar,
  WantedLevel,
} from './types';

export const NEAR_MISS_MIN_SPEED_KMH = 135;
export const NEAR_MISS_EXTREME_MAX_GAP_PX = 6.5;
export const NEAR_MISS_CLEAN_MAX_GAP_PX = 19.0;
export const NEAR_MISS_CLEAN_BASE_POINTS = 250;
export const NEAR_MISS_EXTREME_BASE_POINTS = 450;
export const NEAR_MISS_EXTREME_NOS_MULT = 1.45;

export const SLIPSTREAM_ENGAGE_SEC = 0.35;
export const SLIPSTREAM_SLINGSHOT_SEC = 0.9;
export const SLIPSTREAM_MIN_SPEED_KMH = 120;
export const SLIPSTREAM_MIN_GAP_Y_PX = 4;
export const SLIPSTREAM_MAX_GAP_Y_PX = 140;
export const SLIPSTREAM_LATERAL_PAD_PX = 5;
export const SLIPSTREAM_NOS_CHARGE_PER_SEC = 7.5;
export const SLIPSTREAM_SLINGSHOT_ACCEL_KMH_S = 52;
export const SLIPSTREAM_BONUS_MOTO = 0.06;
export const SLIPSTREAM_BONUS_CAR = 0.08;
export const SLIPSTREAM_BONUS_HEAVY = 0.10;

export const JUMP_AIRTIME_NOS_PER_SEC = 22;
export const JUMP_CLEAN_LANDING_WINDOW_SEC = 0.08;
export const JUMP_CLEAN_LANDING_MIN_AIRTIME_SEC = 0.25;
export const JUMP_CLEAN_LANDING_NOS_BONUS = 12;
export const JUMP_CLEAN_LANDING_POINTS = 300;

export type NearMissTier = 'clean' | 'extreme';

export interface AirDisplacementStreak {
  xOffsetFromPlayer: number;
  y: number;
  vy: number;
  length: number;
  side: -1 | 1;
  tier: NearMissTier;
  life: number;
  maxLife: number;
}

export interface NearMissPassEvent {
  vehicleId: number;
  tier: NearMissTier;
  side: -1 | 1;
  nos: number;
  nosGain: number;
  chainCount: number;
  points: number;
  isChain: boolean;
  healHp: number;
  label: string;
}

export interface SlipstreamStepResult {
  slipstreamActive: boolean;
  slingshotActive: boolean;
  slingshotJustTriggered: boolean;
  speedBonusRatio: number;
  slingshotAccelDeltaKmh: number;
  nosRechargeDelta: number;
}

export interface JumpFlowStepResult {
  airtimeNosDelta: number;
  cleanLandingTriggered: boolean;
  landingNosBonus: number;
  landingPoints: number;
  showLandingBanner: boolean;
}

export interface DrivingFlowState {
  telemetry: RaceTelemetry;
  prevPlayerX: number;
  prevPlayerY: number;
  prevTrafficPos: Map<number, { x: number; y: number }>;
  collidedVehicleIds: Set<number>;
  nearMissedVehicleIds: Set<number>;
  airStreaks: AirDisplacementStreak[];
  slipstreamChargeSec: number;
  slipstreamActive: boolean;
  slipstreamTargetId: number | null;
  slipstreamTargetX: number;
  slipstreamTargetRearY: number;
  slipstreamTargetWidth: number;
  slipstreamBonusRatio: number;
  slingshotTimer: number;
  slingshotBonusRatio: number;
  slingshotBannerCooldown: number;
  slipstreamPhase: number;
  currentJumpAirtimeSec: number;
  currentJumpContaminated: boolean;
  currentJumpHadStuntFlip: boolean;
  pendingCleanLandingTimer: number;
  pendingCleanLandingContaminated: boolean;
  pendingCleanLandingHadStuntFlip: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function createInitialRaceTelemetry(initialStars: WantedLevel = 0): RaceTelemetry {
  return {
    position: 1,
    raceTimeMs: 0,
    cleanNearMisses: 0,
    extremeNearMisses: 0,
    slipstreamSeconds: 0,
    slingshots: 0,
    policeTakedowns: 0,
    cleanJumps: 0,
    maxStarsSurvived: initialStars,
    score: 0,
  };
}

export function createInitialDrivingFlowState(
  playerX = 160,
  playerY = 368,
  initialStars: WantedLevel = 0
): DrivingFlowState {
  return {
    telemetry: createInitialRaceTelemetry(initialStars),
    prevPlayerX: playerX,
    prevPlayerY: playerY,
    prevTrafficPos: new Map(),
    collidedVehicleIds: new Set(),
    nearMissedVehicleIds: new Set(),
    airStreaks: [],
    slipstreamChargeSec: 0,
    slipstreamActive: false,
    slipstreamTargetId: null,
    slipstreamTargetX: playerX,
    slipstreamTargetRearY: playerY - 60,
    slipstreamTargetWidth: 22,
    slipstreamBonusRatio: 0,
    slingshotTimer: 0,
    slingshotBonusRatio: 0,
    slingshotBannerCooldown: 0,
    slipstreamPhase: 0,
    currentJumpAirtimeSec: 0,
    currentJumpContaminated: false,
    currentJumpHadStuntFlip: false,
    pendingCleanLandingTimer: 0,
    pendingCleanLandingContaminated: false,
    pendingCleanLandingHadStuntFlip: false,
  };
}

export function resetDrivingFlowForStage(
  state: DrivingFlowState,
  playerX: number,
  playerY: number,
  initialStars: WantedLevel = 0,
  score = 0
): void {
  state.telemetry = {
    ...createInitialRaceTelemetry(initialStars),
    score: Math.floor(score),
  };
  state.prevPlayerX = playerX;
  state.prevPlayerY = playerY;
  state.prevTrafficPos.clear();
  state.collidedVehicleIds.clear();
  state.nearMissedVehicleIds.clear();
  state.airStreaks = [];
  state.slipstreamChargeSec = 0;
  state.slipstreamActive = false;
  state.slipstreamTargetId = null;
  state.slipstreamBonusRatio = 0;
  state.slingshotTimer = 0;
  state.slingshotBonusRatio = 0;
  state.slingshotBannerCooldown = 0;
  state.slipstreamPhase = 0;
  state.currentJumpAirtimeSec = 0;
  state.currentJumpContaminated = false;
  state.currentJumpHadStuntFlip = false;
  state.pendingCleanLandingTimer = 0;
  state.pendingCleanLandingContaminated = false;
  state.pendingCleanLandingHadStuntFlip = false;
}

export function markVehicleCollided(state: DrivingFlowState, vehicleId: number): void {
  state.collidedVehicleIds.add(vehicleId);
  if (state.currentJumpAirtimeSec > 0) {
    state.currentJumpContaminated = true;
  }
  if (state.pendingCleanLandingTimer > 0) {
    state.pendingCleanLandingContaminated = true;
  }
}

export function markWallScrapeOrCrash(state: DrivingFlowState, isCrash = false): void {
  if (state.currentJumpAirtimeSec > 0) {
    state.currentJumpContaminated = true;
  }
  if (state.pendingCleanLandingTimer > 0) {
    state.pendingCleanLandingContaminated = true;
  }
  if (isCrash) {
    state.slipstreamChargeSec = 0;
    state.slipstreamActive = false;
    state.slipstreamTargetId = null;
    state.slipstreamBonusRatio = 0;
    state.slingshotTimer = 0;
    state.slingshotBonusRatio = 0;
  }
}

export function snapshotTrafficPreStep(
  state: DrivingFlowState,
  traffic: ReadonlyArray<Pick<TrafficCar, 'id' | 'x' | 'y'>>,
  playerX: number,
  playerY: number
): void {
  state.prevPlayerX = playerX;
  state.prevPlayerY = playerY;
  state.prevTrafficPos.clear();
  for (let i = 0; i < traffic.length; i++) {
    const car = traffic[i];
    state.prevTrafficPos.set(car.id, { x: car.x, y: car.y });
  }
}

export interface SweptNearMissCheckInput {
  prevPlayerX: number;
  prevPlayerY: number;
  currPlayerX: number;
  currPlayerY: number;
  playerSpeedKmh: number;
  prevCarX: number;
  prevCarY: number;
  currCarX: number;
  currCarY: number;
  carWidth: number;
  carHeight: number;
  carSpeedKmh: number;
}

export interface SweptNearMissEvaluation {
  tier: NearMissTier;
  side: -1 | 1;
  edgeGapPx: number;
}

/**
 * Continuous Y-segment near-miss detection (anti-tunneling):
 * Evaluates the relative Y trajectory segment (prevY -> currY) against the vehicle's longitudinal span,
 * ensuring high-speed and Nitro overtakes never skip detection on frame jumps.
 */
export function evaluateSweptNearMiss(
  input: SweptNearMissCheckInput
): SweptNearMissEvaluation | null {
  if (input.playerSpeedKmh < NEAR_MISS_MIN_SPEED_KMH) {
    return null;
  }

  const pOuterHalfW = PLAYER_WIDTH * 0.5 - 3;
  const cHalfW = input.carWidth * 0.5 - 1;
  const touchDist = pOuterHalfW + cHalfW;
  const overlapHalfY = PLAYER_HEIGHT * 0.5 + input.carHeight * 0.5 - 3;

  const prevRelY = input.prevPlayerY - input.prevCarY;
  const currRelY = input.currPlayerY - input.currCarY;
  const minRelY = Math.min(prevRelY, currRelY);
  const maxRelY = Math.max(prevRelY, currRelY);

  // Segment [minRelY, maxRelY] must intersect longitudinal pass window [-overlapHalfY, +overlapHalfY]
  if (maxRelY < -overlapHalfY || minRelY > overlapHalfY) {
    return null;
  }

  // Require real longitudinal pass/differential so cruising side-by-side does not false-trigger
  const relYTravel = Math.abs(currRelY - prevRelY);
  const speedDelta = Math.abs(input.playerSpeedKmh - input.carSpeedKmh);
  if (speedDelta < 10 && relYTravel < 0.5) {
    return null;
  }

  // Compute exact parameter interval [t0, t1] where relY(t) lies within [-overlapHalfY, +overlapHalfY]
  let t0 = 0;
  let t1 = 1;
  const dRelY = currRelY - prevRelY;
  if (Math.abs(dRelY) > 1e-4) {
    const ta = (-overlapHalfY - prevRelY) / dRelY;
    const tb = (overlapHalfY - prevRelY) / dRelY;
    t0 = clamp(Math.min(ta, tb), 0, 1);
    t1 = clamp(Math.max(ta, tb), 0, 1);
    if (t1 < t0) {
      return null;
    }
  }

  const prevDx = input.prevPlayerX - input.prevCarX;
  const currDx = input.currPlayerX - input.currCarX;
  const dxAt0 = prevDx + (currDx - prevDx) * t0;
  const dxAt1 = prevDx + (currDx - prevDx) * t1;
  const tMid = (t0 + t1) * 0.5;
  const dxAtMid = prevDx + (currDx - prevDx) * tMid;

  const minAbsDx = Math.min(Math.abs(dxAt0), Math.abs(dxAtMid), Math.abs(dxAt1));
  const edgeGapPx = minAbsDx - touchDist;

  // Reject overlaps/collisions or passes outside the outer clean margin
  if (edgeGapPx < 0 || edgeGapPx > NEAR_MISS_CLEAN_MAX_GAP_PX) {
    return null;
  }

  const tier: NearMissTier =
    edgeGapPx <= NEAR_MISS_EXTREME_MAX_GAP_PX ? 'extreme' : 'clean';
  // Streak sits on the exact side of the player facing the overtaken vehicle
  const side: -1 | 1 = dxAtMid >= 0 ? -1 : 1;

  return { tier, side, edgeGapPx };
}

export function stepNearMissPasses(
  state: DrivingFlowState,
  params: {
    player: PlayerState;
    traffic: TrafficCar[];
    nearMissNosMult: number;
    playerAirborne: boolean;
  }
): NearMissPassEvent[] {
  const { player, traffic, nearMissNosMult, playerAirborne } = params;
  const events: NearMissPassEvent[] = [];

  if (playerAirborne || player.crashTimer > 0) {
    return events;
  }

  const liveIds = new Set<number>();
  let currentNos = player.nos;
  let currentChainCount = player.nitroChainCount ?? 0;

  for (let i = 0; i < traffic.length; i++) {
    const car = traffic[i];
    liveIds.add(car.id);

    if (
      car.kind === 'fuel_car' ||
      car.wrecked ||
      car.nearMissed ||
      state.nearMissedVehicleIds.has(car.id) ||
      state.collidedVehicleIds.has(car.id)
    ) {
      continue;
    }

    const prevPos = state.prevTrafficPos.get(car.id);
    const prevCarX = prevPos ? prevPos.x : car.x;
    const prevCarY = prevPos ? prevPos.y : car.y;

    const hit = evaluateSweptNearMiss({
      prevPlayerX: state.prevPlayerX,
      prevPlayerY: state.prevPlayerY,
      currPlayerX: player.x,
      currPlayerY: player.y,
      playerSpeedKmh: player.speedKmh,
      prevCarX,
      prevCarY,
      currCarX: car.x,
      currCarY: car.y,
      carWidth: car.width,
      carHeight: car.height,
      carSpeedKmh: car.speedKmh,
    });

    if (!hit) continue;

    car.nearMissed = true;
    state.nearMissedVehicleIds.add(car.id);

    const tierMult = hit.tier === 'extreme' ? NEAR_MISS_EXTREME_NOS_MULT : 1;
    const prevNos = currentNos;
    const chainRes = applyNearMissNitroChain(
      currentNos,
      player.nosActive,
      currentChainCount,
      nearMissNosMult * tierMult
    );
    currentNos = chainRes.nos;
    currentChainCount = chainRes.chainCount;
    const nosGain = Math.max(0, currentNos - prevNos);

    const basePts =
      hit.tier === 'extreme' ? NEAR_MISS_EXTREME_BASE_POINTS : NEAR_MISS_CLEAN_BASE_POINTS;
    const points = chainRes.isChain ? basePts * chainRes.chainCount : basePts;

    let label = chainRes.label;
    if (hit.tier === 'extreme') {
      if (chainRes.healHp > 0) {
        label = `CHAIN EXTREMO x${chainRes.chainCount}! +${chainRes.healHp} HP`;
      } else if (chainRes.isChain) {
        label = `CHAIN EXTREMO x${chainRes.chainCount}! +NOS`;
      } else {
        label = 'FINA EXTREMA! +NOS';
      }
    }

    if (hit.tier === 'extreme') {
      state.telemetry.extremeNearMisses += 1;
    } else {
      state.telemetry.cleanNearMisses += 1;
    }

    state.airStreaks.push({
      xOffsetFromPlayer: hit.side * (PLAYER_WIDTH * 0.5 + 3),
      y: player.y - 6,
      vy: 155 + (hit.tier === 'extreme' ? 45 : 0),
      length: hit.tier === 'extreme' ? 24 : 17,
      side: hit.side,
      tier: hit.tier,
      life: hit.tier === 'extreme' ? 0.2 : 0.16,
      maxLife: hit.tier === 'extreme' ? 0.2 : 0.16,
    });

    events.push({
      vehicleId: car.id,
      tier: hit.tier,
      side: hit.side,
      nos: currentNos,
      nosGain,
      chainCount: currentChainCount,
      points,
      isChain: chainRes.isChain,
      healHp: chainRes.healHp,
      label,
    });
  }

  // Prune tracking sets when vehicles leave screen to keep memory bounded
  if (state.collidedVehicleIds.size > 64) {
    for (const id of state.collidedVehicleIds) {
      if (!liveIds.has(id)) state.collidedVehicleIds.delete(id);
    }
  }
  if (state.nearMissedVehicleIds.size > 64) {
    for (const id of state.nearMissedVehicleIds) {
      if (!liveIds.has(id)) state.nearMissedVehicleIds.delete(id);
    }
  }

  return events;
}

interface DraftCandidate {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  bonusRatio: number;
}

function getDraftBonusRatioForTraffic(car: TrafficCar): number {
  if (car.isMotorcycle) return SLIPSTREAM_BONUS_MOTO;
  if (car.kind === 'truck' || car.isTanker || car.isArticulatedBus) {
    return SLIPSTREAM_BONUS_HEAVY;
  }
  return SLIPSTREAM_BONUS_CAR;
}

export function stepSlipstreamAndSlingshot(
  state: DrivingFlowState,
  params: {
    player: PlayerState;
    traffic: ReadonlyArray<TrafficCar>;
    rival: RivalState | null;
    nemesis: NemesisState;
    isAccelerating: boolean;
    isBraking: boolean;
    dt: number;
  }
): SlipstreamStepResult {
  const { player, traffic, rival, nemesis, isAccelerating, isBraking, dt } = params;

  if (state.slingshotBannerCooldown > 0) {
    state.slingshotBannerCooldown = Math.max(0, state.slingshotBannerCooldown - dt);
  }
  state.slipstreamPhase += dt * 22;

  const canDraft =
    player.crashTimer <= 0 &&
    !isBraking &&
    isAccelerating &&
    (player.z ?? 0) <= 2 &&
    player.speedKmh >= SLIPSTREAM_MIN_SPEED_KMH;

  if (!canDraft) {
    state.slipstreamChargeSec = 0;
    state.slipstreamActive = false;
    state.slipstreamTargetId = null;
    state.slipstreamBonusRatio = 0;
    if (isBraking || player.crashTimer > 0) {
      state.slingshotTimer = 0;
      state.slingshotBonusRatio = 0;
    } else if (state.slingshotTimer > 0) {
      state.slingshotTimer = Math.max(0, state.slingshotTimer - dt);
    }
    return {
      slipstreamActive: false,
      slingshotActive: state.slingshotTimer > 0,
      slingshotJustTriggered: false,
      speedBonusRatio: state.slingshotTimer > 0 ? state.slingshotBonusRatio : 0,
      slingshotAccelDeltaKmh: 0,
      nosRechargeDelta: 0,
    };
  }

  let bestCandidate: DraftCandidate | null = null;
  let bestGapY = Infinity;
  const playerNoseY = player.y - PLAYER_HEIGHT * 0.5;

  for (let i = 0; i < traffic.length; i++) {
    const car = traffic[i];
    if (car.wrecked || car.kind === 'fuel_car' || car.isRoadblockCruiser) continue;
    const targetRearY = car.y + car.height * 0.5;
    const gapY = playerNoseY - targetRearY;
    if (gapY < SLIPSTREAM_MIN_GAP_Y_PX || gapY > SLIPSTREAM_MAX_GAP_Y_PX) continue;
    const corridorHalfW = car.width * 0.5 + SLIPSTREAM_LATERAL_PAD_PX;
    if (Math.abs(player.x - car.x) > corridorHalfW) continue;
    if (gapY < bestGapY) {
      bestGapY = gapY;
      bestCandidate = {
        id: car.id,
        x: car.x,
        y: car.y,
        width: car.width,
        height: car.height,
        bonusRatio: getDraftBonusRatioForTraffic(car),
      };
    }
  }

  if (rival && !rival.destroyed) {
    const rHeight = rival.height || 38;
    const rWidth = rival.width || 22;
    const gapY = playerNoseY - (rival.y + rHeight * 0.5);
    if (
      gapY >= SLIPSTREAM_MIN_GAP_Y_PX &&
      gapY <= SLIPSTREAM_MAX_GAP_Y_PX &&
      Math.abs(player.x - rival.x) <= rWidth * 0.5 + SLIPSTREAM_LATERAL_PAD_PX &&
      gapY < bestGapY
    ) {
      bestGapY = gapY;
      bestCandidate = {
        id: -101,
        x: rival.x,
        y: rival.y,
        width: rWidth,
        height: rHeight,
        bonusRatio: SLIPSTREAM_BONUS_CAR,
      };
    }
  }

  if (nemesis.phase === 'duel') {
    const gapY = playerNoseY - (nemesis.y + 20);
    if (
      gapY >= SLIPSTREAM_MIN_GAP_Y_PX &&
      gapY <= SLIPSTREAM_MAX_GAP_Y_PX &&
      Math.abs(player.x - nemesis.x) <= 11 + SLIPSTREAM_LATERAL_PAD_PX &&
      gapY < bestGapY
    ) {
      bestGapY = gapY;
      bestCandidate = {
        id: -202,
        x: nemesis.x,
        y: nemesis.y,
        width: 22,
        height: 40,
        bonusRatio: SLIPSTREAM_BONUS_HEAVY,
      };
    }
  }

  let slingshotJustTriggered = false;
  let nosRechargeDelta = 0;

  if (bestCandidate) {
    state.slipstreamChargeSec = Math.min(SLIPSTREAM_ENGAGE_SEC, state.slipstreamChargeSec + dt);
    state.slipstreamTargetId = bestCandidate.id;
    state.slipstreamTargetX = bestCandidate.x;
    state.slipstreamTargetRearY = bestCandidate.y + bestCandidate.height * 0.5;
    state.slipstreamTargetWidth = bestCandidate.width;
    state.slipstreamBonusRatio = bestCandidate.bonusRatio;

    if (state.slipstreamChargeSec >= SLIPSTREAM_ENGAGE_SEC) {
      state.slipstreamActive = true;
      state.telemetry.slipstreamSeconds += dt;
      if (!player.nosActive) {
        nosRechargeDelta = SLIPSTREAM_NOS_CHARGE_PER_SEC * dt;
      }
    } else {
      state.slipstreamActive = false;
    }

    if (state.slingshotTimer > 0) {
      state.slingshotTimer = Math.max(0, state.slingshotTimer - dt);
    }
  } else {
    const wasSlipstreamEngaged = state.slipstreamActive;
    const prevBonus = state.slipstreamBonusRatio;
    state.slipstreamChargeSec = 0;
    state.slipstreamActive = false;
    state.slipstreamTargetId = null;
    state.slipstreamBonusRatio = 0;

    if (wasSlipstreamEngaged) {
      state.slingshotTimer = SLIPSTREAM_SLINGSHOT_SEC;
      state.slingshotBonusRatio = Math.max(SLIPSTREAM_BONUS_CAR, prevBonus);
      state.telemetry.slingshots += 1;
      slingshotJustTriggered = true;
    } else if (state.slingshotTimer > 0) {
      state.slingshotTimer = Math.max(0, state.slingshotTimer - dt);
    }
  }

  const slingshotActive = state.slingshotTimer > 0;
  const speedBonusRatio = state.slipstreamActive
    ? state.slipstreamBonusRatio
    : slingshotActive
      ? state.slingshotBonusRatio
      : 0;
  const slingshotAccelDeltaKmh = slingshotActive ? SLIPSTREAM_SLINGSHOT_ACCEL_KMH_S * dt : 0;

  return {
    slipstreamActive: state.slipstreamActive,
    slingshotActive,
    slingshotJustTriggered,
    speedBonusRatio,
    slingshotAccelDeltaKmh,
    nosRechargeDelta,
  };
}

export function stepJumpFlow(
  state: DrivingFlowState,
  params: {
    airborne: boolean;
    justLanded: boolean;
    completedStuntFlip: boolean;
    crashed: boolean;
    dt: number;
  }
): JumpFlowStepResult {
  const { airborne, justLanded, completedStuntFlip, crashed, dt } = params;
  let airtimeNosDelta = 0;
  let cleanLandingTriggered = false;
  let landingNosBonus = 0;
  let landingPoints = 0;
  let showLandingBanner = false;

  if (crashed) {
    state.currentJumpAirtimeSec = 0;
    state.currentJumpContaminated = false;
    state.currentJumpHadStuntFlip = false;
    state.pendingCleanLandingTimer = 0;
    state.pendingCleanLandingContaminated = false;
    state.pendingCleanLandingHadStuntFlip = false;
    return {
      airtimeNosDelta: 0,
      cleanLandingTriggered: false,
      landingNosBonus: 0,
      landingPoints: 0,
      showLandingBanner: false,
    };
  }

  if (airborne) {
    state.currentJumpAirtimeSec += dt;
    if (completedStuntFlip) {
      state.currentJumpHadStuntFlip = true;
    }
    airtimeNosDelta = JUMP_AIRTIME_NOS_PER_SEC * dt;
  }

  if (justLanded) {
    const qualifiedAir = state.currentJumpAirtimeSec >= JUMP_CLEAN_LANDING_MIN_AIRTIME_SEC;
    if (qualifiedAir && !state.currentJumpContaminated) {
      state.pendingCleanLandingTimer = JUMP_CLEAN_LANDING_WINDOW_SEC;
      state.pendingCleanLandingContaminated = false;
      state.pendingCleanLandingHadStuntFlip =
        state.currentJumpHadStuntFlip || completedStuntFlip;
    }
    state.currentJumpAirtimeSec = 0;
    state.currentJumpContaminated = false;
    state.currentJumpHadStuntFlip = false;
  } else if (state.pendingCleanLandingTimer > 0) {
    state.pendingCleanLandingTimer = Math.max(0, state.pendingCleanLandingTimer - dt);
    if (state.pendingCleanLandingTimer <= 0) {
      if (!state.pendingCleanLandingContaminated) {
        cleanLandingTriggered = true;
        landingNosBonus = JUMP_CLEAN_LANDING_NOS_BONUS;
        landingPoints = JUMP_CLEAN_LANDING_POINTS;
        showLandingBanner = !state.pendingCleanLandingHadStuntFlip;
        state.telemetry.cleanJumps += 1;
      }
      state.pendingCleanLandingContaminated = false;
      state.pendingCleanLandingHadStuntFlip = false;
    }
  }

  return {
    airtimeNosDelta,
    cleanLandingTriggered,
    landingNosBonus,
    landingPoints,
    showLandingBanner,
  };
}

export function stepDrivingVisualEffects(state: DrivingFlowState, dt: number): void {
  for (let i = state.airStreaks.length - 1; i >= 0; i--) {
    const s = state.airStreaks[i];
    s.life -= dt;
    s.y += s.vy * dt;
    if (s.life <= 0) {
      state.airStreaks.splice(i, 1);
    }
  }
}

export function computeRacePosition(params: {
  mode: GameMode;
  distanceMeters: number;
  stageTimeSec: number;
  stageDistanceMeters: number;
  rival: RivalState | null;
  traffic: ReadonlyArray<TrafficCar>;
  playerY: number;
  actId?: CampaignActId;
}): number {
  const { mode, distanceMeters, stageTimeSec, stageDistanceMeters, rival, traffic, playerY, actId } =
    params;

  if (mode === 'time_attack') {
    return 1;
  }

  if (mode === 'takedown') {
    if (!rival || rival.destroyed || distanceMeters >= rival.distanceMeters) {
      return 1;
    }
    return 2;
  }

  // Pack-pace reference for Arcade / Endless / Special circuits (6-car field):
  // Scaled fairly per Act (315..355 km/h equivalent in 1.15x distance space) + live street racers ahead.
  const packSpeedMps = getCampaignPackPaceMps(actId ?? 1);
  const elapsed = Math.max(0, stageTimeSec);
  const packLeadMeters = 180 + elapsed * packSpeedMps;
  const packSpreadMeters = Math.max(260, stageDistanceMeters * 0.045);

  let carsAhead = 0;
  for (let slot = 0; slot < 5; slot++) {
    const virtualDist = packLeadMeters - slot * (packSpreadMeters / 5);
    if (virtualDist > distanceMeters) {
      carsAhead += 1;
    }
  }

  // Factor live street racers visibly ahead of the player so overtaking them advances position directly
  let liveRacersAhead = 0;
  for (let i = 0; i < traffic.length; i++) {
    const c = traffic[i];
    if (!c.wrecked && (c.isStreetRacer || c.kind === 'blue') && c.y < playerY - 12) {
      liveRacersAhead += 1;
    }
  }
  const effectiveAhead = clamp(Math.max(carsAhead, Math.min(5, liveRacersAhead)), 0, 5);
  return 1 + effectiveAhead;
}

export function syncRaceTelemetry(
  state: DrivingFlowState,
  params: {
    mode: GameMode;
    distanceMeters: number;
    stageTimeSec: number;
    stageDistanceMeters: number;
    rival: RivalState | null;
    traffic: ReadonlyArray<TrafficCar>;
    playerY: number;
    policeNeutralizedCount: number;
    currentStarLevel: WantedLevel;
    score: number;
    actId?: CampaignActId;
  }
): RaceTelemetry {
  state.telemetry.position = computeRacePosition(params);
  state.telemetry.raceTimeMs = Math.max(0, Math.round(params.stageTimeSec * 1000));
  state.telemetry.policeTakedowns = params.policeNeutralizedCount;
  if (params.currentStarLevel > state.telemetry.maxStarsSurvived) {
    state.telemetry.maxStarsSurvived = params.currentStarLevel;
  }
  state.telemetry.score = Math.max(0, Math.floor(params.score));
  return state.telemetry;
}

export function renderSlipstreamFlowLines(
  ctx: CanvasRenderingContext2D,
  state: DrivingFlowState,
  player: Pick<PlayerState, 'x' | 'y' | 'z'>
): void {
  if (!state.slipstreamActive || state.slipstreamTargetId === null) {
    return;
  }

  const startY = state.slipstreamTargetRearY + 2;
  const endY = player.y - PLAYER_HEIGHT * 0.5 - 2 - (player.z ?? 0);
  if (endY <= startY + 4) return;

  const targetHalfW = Math.max(7, state.slipstreamTargetWidth * 0.5 - 2);
  const playerHalfW = PLAYER_WIDTH * 0.5 - 3;
  // 3 thin pixel-snapped airflow lines converging from lead car's rear wake to player's hood
  const offsets = [-1, 0, 1];

  ctx.save();
  for (let i = 0; i < offsets.length; i++) {
    const laneFactor = offsets[i];
    const x0 = Math.round(state.slipstreamTargetX + laneFactor * targetHalfW);
    const x1 = Math.round(player.x + laneFactor * playerHalfW);

    ctx.strokeStyle = i === 1 ? 'rgba(224, 242, 254, 0.52)' : 'rgba(56, 189, 248, 0.62)';
    ctx.lineWidth = 1;
    ctx.setLineDash([7, 6]);
    ctx.lineDashOffset = -((state.slipstreamPhase * 4.5 + i * 3) % 13);
    ctx.beginPath();
    ctx.moveTo(x0, Math.round(startY));
    ctx.lineTo(x1, Math.round(endY));
    ctx.stroke();
  }
  ctx.restore();
}

export function renderOvertakeAirStreaks(
  ctx: CanvasRenderingContext2D,
  state: DrivingFlowState,
  player: Pick<PlayerState, 'x' | 'y' | 'z'>
): void {
  const zOffset = player.z ?? 0;

  if (state.slingshotTimer > 0) {
    const ratio = clamp(state.slingshotTimer / SLIPSTREAM_SLINGSHOT_SEC, 0, 1);
    const py = Math.round(player.y - PLAYER_HEIGHT * 0.5 - zOffset);
    ctx.save();
    ctx.globalAlpha = 0.45 + ratio * 0.4;
    ctx.fillStyle = '#e0f2fe';
    for (const side of [-1, 1] as const) {
      const sx = Math.round(player.x + side * (PLAYER_WIDTH * 0.5 + 1));
      const dashOffset = Math.round((state.slipstreamPhase * 6) % 10);
      ctx.fillRect(sx, py + dashOffset, 1, 11);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(sx, py + dashOffset + 11, 1, 7);
      ctx.fillStyle = '#e0f2fe';
    }
    ctx.restore();
  }

  if (state.airStreaks.length === 0) return;

  ctx.save();
  for (let i = 0; i < state.airStreaks.length; i++) {
    const s = state.airStreaks[i];
    const alpha = clamp(s.life / s.maxLife, 0, 1);
    const x = Math.round(player.x + s.xOffsetFromPlayer);
    const yTop = Math.round(s.y - s.length * 0.5 - zOffset);
    const halfLen = Math.max(4, Math.round(s.length * 0.55));

    ctx.globalAlpha = alpha;
    // Crisp 16-bit air displacement line: white leading edge + cyan/amber trailing wake
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, yTop, s.tier === 'extreme' ? 2 : 1, halfLen);
    ctx.fillStyle = s.tier === 'extreme' ? '#fde047' : '#38bdf8';
    ctx.fillRect(x + (s.tier === 'extreme' ? s.side : 0), yTop + halfLen, 1, Math.max(3, s.length - halfLen));
  }
  ctx.restore();
}
