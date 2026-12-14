import {
  applyPlayerHeal,
  clamp,
  getEffectiveRoadBoundsAtWorldY,
  laneToRoadOffset,
  RoadBounds,
} from './physics';
import { getTrackConfig } from './stages';
import {
  AnyTrackId,
  CANVAS_W,
  GameMode,
  LANE_COUNT,
  LANE_WIDTH,
  PLAYER_HEIGHT,
  PLAYER_WIDTH,
  PlayerState,
  RoadHazard,
  TrafficCar,
} from './types';

export const PITSTOP_PIXELS_PER_METER = 2.35 / (1.15 / 3.6); // ~7.35652 px/m (exact match with engine scroll/meters)
export const PITSTOP_ENTRY_RAMP_PX = 160;
export const PITSTOP_EXIT_RAMP_PX = 160;
export const PITSTOP_ENTRY_RAMP_METERS = PITSTOP_ENTRY_RAMP_PX / PITSTOP_PIXELS_PER_METER;
export const PITSTOP_EXIT_RAMP_METERS = PITSTOP_EXIT_RAMP_PX / PITSTOP_PIXELS_PER_METER;

export const PITSTOP_CONFIG = {
  // Road Pickups (+HP only; fuel mechanics removed)
  gasPickupFuelBonus: 0,
  gasPickupScore: 0,
  hpPickupHealRatio: 0.24,
  hpPickupScore: 350,
  pickupWidth: 22,
  pickupHeight: 22,
  pickupCollectMarginX: 13,
  pickupCollectMarginY: 13,
  pickupSpawnY: -32,
  pickupDespawnMarginPx: 48,
  pickupMinTrafficClearanceY: 132,
  pickupMinTrafficClearanceX: 34,
  pickupMinHazardClearanceY: 56,
  pickupMinHazardClearanceX: 30,
  gasBaseIntervalSec: 999,
  gasLowFuelIntervalSec: 999,
  gasCriticalFuelIntervalSec: 999,
  hpBaseIntervalSec: 8.4,
  hpLowIntervalSec: 5.0,
  hpCriticalIntervalSec: 3.4,
  hpSpawnThresholdRatio: 0.9,
  maxActivePickups: 3,

  // Drive-Thru Express Repair Bays (REPAIR // 24H) at 33% and 66%
  stationTargets: [0.33, 0.66] as readonly [number, number],
  stationMinProgress: 0.16,
  stationMaxProgress: 0.84,
  stationMinSeparationProgress: 0.18,
  bridgeAvoidMarginProgress: 0.045,
  narrowAvoidMarginProgress: 0.045,
  warningLeadMaxMeters: 560,
  warningLeadMinMeters: 12,
  bayHalfLengthMeters: 30,
  entryRampPx: PITSTOP_ENTRY_RAMP_PX,
  exitRampPx: PITSTOP_EXIT_RAMP_PX,
  serviceTriggerHalfLengthMeters: 19,
  bayRightAllowancePx: 56,
  bayRepairTargetSpeedKmh: 122,
  bayMergeTargetSpeedKmh: 245,
  roadblockClearanceMeters: 190,
  pitStopHealRatio: 1.0,
  pitStopScore: 750,
} as const;

export type RoadPickupKind = 'gas' | 'hp';

export interface RoadPickup {
  id: number;
  kind: RoadPickupKind;
  lane: number;
  roadOffsetX: number;
  x: number;
  y: number;
  width: number;
  height: number;
  collected: boolean;
  pulsePhase: number;
}

export interface DriveThruStation {
  index: 0 | 1;
  targetProgress: number;
  progress: number;
  distanceMeters: number;
  used: boolean;
  servicedFlashTimer: number;
  accumulatedHeal?: number;
}

export interface PitStopState {
  pickups: RoadPickup[];
  stations: DriveThruStation[];
  nextPickupId: number;
  gasSpawnTimer: number;
  hpSpawnTimer: number;
  animTime: number;
  activeWarningStationIndex: 0 | 1 | null;
  activeWarningDistanceMeters: number;
  lastCycleIndex: number;
  activeRampStationIndex: 0 | 1 | null;
  savedEntrySpeedKmh: number;
  inPitMotionCorridor: boolean;
}

export function isProgressBlockedForPitStop(trackId: AnyTrackId, progress: number): boolean {
  const stage = getTrackConfig(trackId);
  if (stage.bridgeRange) {
    const [bStart, bEnd] = stage.bridgeRange;
    if (
      progress >= bStart - PITSTOP_CONFIG.bridgeAvoidMarginProgress &&
      progress <= bEnd + PITSTOP_CONFIG.bridgeAvoidMarginProgress
    ) {
      return true;
    }
  }
  if (stage.narrowRange) {
    const [nStart, nEnd] = stage.narrowRange;
    if (
      progress >= nStart - PITSTOP_CONFIG.narrowAvoidMarginProgress &&
      progress <= nEnd + PITSTOP_CONFIG.narrowAvoidMarginProgress
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Resolves a safe open-road progress position near `targetProgress` (0.33 or 0.66),
 * shifting cleanly away from bridges, viaducts, and narrow work zones while respecting
 * spacing from already-placed stations.
 */
export function resolveSafePitStopProgress(
  trackId: AnyTrackId,
  targetProgress: number,
  existingProgresses: number[] = []
): number {
  const minP = PITSTOP_CONFIG.stationMinProgress;
  const maxP = PITSTOP_CONFIG.stationMaxProgress;
  const clampedTarget = clamp(targetProgress, minP, maxP);

  const isTooCloseToExisting = (p: number) =>
    existingProgresses.some((other) => Math.abs(p - other) < PITSTOP_CONFIG.stationMinSeparationProgress);

  if (!isProgressBlockedForPitStop(trackId, clampedTarget) && !isTooCloseToExisting(clampedTarget)) {
    return clampedTarget;
  }

  // Search outward in 1% increments for the closest open-road stretch
  for (let step = 1; step <= 45; step++) {
    const delta = step * 0.01;
    const candidates = [clampedTarget - delta, clampedTarget + delta];
    for (const cand of candidates) {
      if (cand < minP || cand > maxP) continue;
      if (!isProgressBlockedForPitStop(trackId, cand) && !isTooCloseToExisting(cand)) {
        return Math.round(cand * 1000) / 1000;
      }
    }
  }

  return clampedTarget;
}

export function buildDriveThruStations(
  trackId: AnyTrackId,
  stageDistanceMeters: number,
  cycleOffsetMeters = 0
): DriveThruStation[] {
  const safeDist = Math.max(1000, stageDistanceMeters);
  const placedProgresses: number[] = [];
  return PITSTOP_CONFIG.stationTargets.map((targetProgress, idx) => {
    const progress = resolveSafePitStopProgress(trackId, targetProgress, placedProgresses);
    placedProgresses.push(progress);
    return {
      index: idx as 0 | 1,
      targetProgress,
      progress,
      distanceMeters: cycleOffsetMeters + Math.round(progress * safeDist),
      used: false,
      servicedFlashTimer: 0,
    };
  });
}

export function createInitialPitStopState(
  trackId: AnyTrackId = 1,
  stageDistanceMeters = 8000
): PitStopState {
  return {
    pickups: [],
    stations: buildDriveThruStations(trackId, stageDistanceMeters, 0),
    nextPickupId: 1,
    gasSpawnTimer: 3.4,
    hpSpawnTimer: 5.5,
    animTime: 0,
    activeWarningStationIndex: null,
    activeWarningDistanceMeters: 0,
    lastCycleIndex: 0,
    activeRampStationIndex: null,
    savedEntrySpeedKmh: 0,
    inPitMotionCorridor: false,
  };
}

export function resetPitStopState(
  trackId: AnyTrackId,
  stageDistanceMeters: number
): PitStopState {
  return createInitialPitStopState(trackId, stageDistanceMeters);
}

/**
 * Returns true if the player is near or approaching any Drive-Thru Pit Stop zone
 * so roadblocks, cones, and conflicting obstacles are kept clear of the bay.
 */
export function isNearPitStopZone(
  state: PitStopState,
  distanceMeters: number,
  marginMeters: number = PITSTOP_CONFIG.roadblockClearanceMeters
): boolean {
  for (let i = 0; i < state.stations.length; i++) {
    const st = state.stations[i];
    const diff = st.distanceMeters - distanceMeters;
    if (diff >= -marginMeters * 0.45 && diff <= marginMeters) {
      return true;
    }
  }
  return false;
}

export function isDistanceNearPitStopRightZone(
  state: PitStopState,
  distanceMeters: number,
  extraMarginMeters = 18
): boolean {
  const bayHalf = PITSTOP_CONFIG.bayHalfLengthMeters;
  for (let i = 0; i < state.stations.length; i++) {
    const st = state.stations[i];
    const distAhead = st.distanceMeters - distanceMeters;
    if (
      distAhead <= bayHalf + PITSTOP_ENTRY_RAMP_METERS + extraMarginMeters &&
      distAhead >= -(bayHalf + PITSTOP_EXIT_RAMP_METERS + extraMarginMeters)
    ) {
      return true;
    }
  }
  return false;
}

function smoothstep01(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/**
 * Returns extra right-side road clearance (in px) while the player traverses the
 * 150px entry ramp, the Drive-Thru Pit Stop bay, and the 150px exit ramp,
 * using smooth interpolation so there is never an abrupt snap into or out of the guardrail.
 */
export function getPitStopRightBayAllowancePx(
  state: PitStopState,
  distanceMeters: number
): number {
  let maxAllowance = 0;
  const bayHalf = PITSTOP_CONFIG.bayHalfLengthMeters;
  for (let i = 0; i < state.stations.length; i++) {
    const st = state.stations[i];
    const distAhead = st.distanceMeters - distanceMeters;
    if (Math.abs(distAhead) <= bayHalf) {
      return PITSTOP_CONFIG.bayRightAllowancePx;
    }
    if (distAhead > bayHalf && distAhead <= bayHalf + PITSTOP_ENTRY_RAMP_METERS) {
      const t = 1 - (distAhead - bayHalf) / PITSTOP_ENTRY_RAMP_METERS;
      maxAllowance = Math.max(maxAllowance, PITSTOP_CONFIG.bayRightAllowancePx * smoothstep01(t));
    } else if (distAhead < -bayHalf && distAhead >= -(bayHalf + PITSTOP_EXIT_RAMP_METERS)) {
      const t = 1 - (-distAhead - bayHalf) / PITSTOP_EXIT_RAMP_METERS;
      maxAllowance = Math.max(maxAllowance, PITSTOP_CONFIG.bayRightAllowancePx * smoothstep01(t));
    }
  }
  return maxAllowance;
}

export function getStationScreenY(
  stationDistanceMeters: number,
  distanceMeters: number,
  playerY: number
): number {
  return playerY - (stationDistanceMeters - distanceMeters) * PITSTOP_PIXELS_PER_METER;
}

/**
 * Selects a clean lane for spawning a `+GAS` or `+HP` pickup, strictly forbidding
 * roadblocks, fuel tankers (`explosive`), blocking traffic, or overlapping hazards.
 */
export function findSafePickupLane(params: {
  allowedLanes: number[];
  mirrorMode: boolean;
  spawnY: number;
  traffic: TrafficCar[];
  hazards: RoadHazard[];
  existingPickups: RoadPickup[];
  rng?: () => number;
}): { lane: number; roadOffsetX: number } | null {
  const { allowedLanes, mirrorMode, spawnY, traffic, hazards, existingPickups, rng = Math.random } = params;
  if (allowedLanes.length === 0) return null;

  // Never spawn pickups directly on top of an active police roadblock zone
  const roadblockInSpawnBand =
    traffic.some(
      (c) =>
        !c.wrecked &&
        Boolean(c.isRoadblockCruiser) &&
        c.y >= spawnY - 120 &&
        c.y <= spawnY + 190
    ) ||
    hazards.some(
      (h) => h.active !== false && h.kind === 'roadblock' && h.y >= spawnY - 120 && h.y <= spawnY + 190
    );
  if (roadblockInSpawnBand) {
    return null;
  }

  const startIdx = Math.floor(clamp(rng(), 0, 0.9999) * allowedLanes.length);
  for (let i = 0; i < allowedLanes.length; i++) {
    const rawLane = allowedLanes[(startIdx + i) % allowedLanes.length];
    const lane = mirrorMode ? LANE_COUNT - 1 - rawLane : rawLane;
    const roadOffsetX = laneToRoadOffset(lane);

    // Block if any traffic (especially explosive fuel tanker, truck, or cruiser) occupies this lane near spawnY
    const blockedByTraffic = traffic.some((c) => {
      if (c.wrecked) return false;
      const clearanceY =
        c.isTanker || c.variant === 'tanker_explosive' || c.kind === 'truck'
          ? PITSTOP_CONFIG.pickupMinTrafficClearanceY + 46
          : PITSTOP_CONFIG.pickupMinTrafficClearanceY;
      return (
        Math.abs(c.y - spawnY) < clearanceY &&
        Math.abs(c.roadOffsetX - roadOffsetX) < PITSTOP_CONFIG.pickupMinTrafficClearanceX
      );
    });
    if (blockedByTraffic) continue;

    // Block if any hazard (roadblock, oil, cone, spike strip) overlaps
    const blockedByHazard = hazards.some(
      (h) =>
        h.active !== false &&
        Math.abs(h.y - spawnY) < PITSTOP_CONFIG.pickupMinHazardClearanceY &&
        Math.abs(h.roadOffsetX - roadOffsetX) < PITSTOP_CONFIG.pickupMinHazardClearanceX
    );
    if (blockedByHazard) continue;

    // Block if another pickup is already nearby
    const blockedByPickup = existingPickups.some(
      (p) =>
        !p.collected &&
        Math.abs(p.y - spawnY) < 95 &&
        Math.abs(p.roadOffsetX - roadOffsetX) < 34
    );
    if (blockedByPickup) continue;

    return { lane, roadOffsetX };
  }

  return null;
}

export interface PickupCollectedEvent {
  kind: RoadPickupKind;
  x: number;
  y: number;
  fuelAdded: number;
  hpHealed: number;
  scoreBonus: number;
}

export interface PitStopServicedEvent {
  stationIndex: 0 | 1;
  x: number;
  y: number;
  fuelAdded: number;
  hpHealed: number;
  scoreBonus: number;
}

export interface StepPitStopParams {
  state: PitStopState;
  dt: number;
  mode: GameMode;
  trackId: AnyTrackId;
  mirrorMode: boolean;
  sectorLevel: number;
  distanceMeters: number;
  stageDistanceMeters: number;
  trackDistance: number;
  scrollPxPerSec: number;
  canvasH: number;
  allowedLanes: number[];
  player: PlayerState;
  traffic: TrafficCar[];
  hazards: RoadHazard[];
  rng?: () => number;
}

export interface StepPitStopResult {
  collectedPickups: PickupCollectedEvent[];
  pitStopServiced: PitStopServicedEvent | null;
  repairingActive: boolean;
}

export function stepPitStopState(params: StepPitStopParams): StepPitStopResult {
  const {
    state,
    dt,
    mode,
    trackId,
    mirrorMode,
    sectorLevel,
    distanceMeters,
    stageDistanceMeters,
    trackDistance,
    scrollPxPerSec,
    canvasH,
    allowedLanes,
    player,
    traffic,
    hazards,
    rng = Math.random,
  } = params;

  const collectedPickups: PickupCollectedEvent[] = [];
  let pitStopServiced: PitStopServicedEvent | null = null;
  let repairingActive = false;

  state.animTime += dt;
  player.fuel = 100;

  // Keep Time Attack pure (no repair bays or pickups)
  if (mode === 'time_attack') {
    state.activeWarningStationIndex = null;
    state.activeWarningDistanceMeters = 0;
    return { collectedPickups, pitStopServiced, repairingActive };
  }

  // In Endless mode, refresh the 33% / 66% Repair Bays on each new stage distance cycle
  const safeStageDist = Math.max(1000, stageDistanceMeters);
  if (mode === 'endless') {
    const cycleIndex = Math.floor(distanceMeters / safeStageDist);
    if (cycleIndex > state.lastCycleIndex) {
      state.lastCycleIndex = cycleIndex;
      state.stations = buildDriveThruStations(trackId, safeStageDist, cycleIndex * safeStageDist);
    }
  }

  const progress = clamp((distanceMeters % safeStageDist) / safeStageDist, 0, 1);

  // 1. Update Repair Bay timers, advance warning, clear obstacles inside bay, and execute Express Repair
  let nextWarnIdx: 0 | 1 | null = null;
  let nextWarnDist = 0;

  for (let i = 0; i < state.stations.length; i++) {
    const st = state.stations[i];
    if (st.servicedFlashTimer > 0) {
      st.servicedFlashTimer = Math.max(0, st.servicedFlashTimer - dt);
    }

    const distAhead = st.distanceMeters - distanceMeters;
    if (
      !st.used &&
      distAhead >= PITSTOP_CONFIG.warningLeadMinMeters &&
      distAhead <= PITSTOP_CONFIG.warningLeadMaxMeters
    ) {
      if (nextWarnIdx === null || distAhead < nextWarnDist) {
        nextWarnIdx = st.index;
        nextWarnDist = Math.round(distAhead);
      }
    }

    const stScreenY = getStationScreenY(st.distanceMeters, distanceMeters, player.y);
    const bayHalfPx = PITSTOP_CONFIG.bayHalfLengthMeters * PITSTOP_PIXELS_PER_METER;
    const clearHalfPx = bayHalfPx + Math.max(PITSTOP_ENTRY_RAMP_PX, PITSTOP_EXIT_RAMP_PX);

    // Keep the right lane, entry/exit ramps, and bay entrance clean of roadside props, cones, roadblocks, and lingering NPC cars
    if (stScreenY > -clearHalfPx - 60 && stScreenY < canvasH + clearHalfPx + 60) {
      for (let hi = hazards.length - 1; hi >= 0; hi--) {
        const h = hazards[hi];
        if (
          Math.abs(h.y - stScreenY) <= clearHalfPx + 30 &&
          (h.kind === 'cone' ||
            h.kind === 'roadblock' ||
            h.kind === 'roadside_sign' ||
            h.kind === 'roadside_barrel' ||
            h.kind === 'roadside_hydrant')
        ) {
          hazards.splice(hi, 1);
        }
      }

      const rightLane = LANE_COUNT - 1;
      const safeInnerLane = LANE_COUNT - 2;
      const safeInnerOffset = laneToRoadOffset(safeInnerLane);
      const stWorldY = trackDistance + (player.y - stScreenY);
      const stBounds = getEffectiveRoadBoundsAtWorldY(
        trackId,
        stWorldY,
        st.progress,
        mirrorMode,
        sectorLevel
      );

      for (let ti = 0; ti < traffic.length; ti++) {
        const c = traffic[ti];
        if (c.wrecked) continue;
        // Remove any roadblock cruisers that somehow landed inside the repair bay zone
        if (c.isRoadblockCruiser && Math.abs(c.y - stScreenY) <= clearHalfPx + 50) {
          c.wrecked = true;
          continue;
        }
        // Smoothly glide non-pursuit traffic out of the right bay lane using dt (no instant teleport)
        if (
          !c.pursuitActive &&
          Math.abs(c.y - stScreenY) <= clearHalfPx + 45 &&
          (c.lane === rightLane || c.targetLane === rightLane)
        ) {
          c.lane = safeInnerLane;
          c.targetLane = safeInnerLane;
          const lateralStep = clamp(safeInnerOffset - c.roadOffsetX, -175 * dt, 175 * dt);
          c.roadOffsetX += lateralStep;
          c.x = stBounds.center + c.roadOffsetX;
        }
      }
    }

    // Smooth entry/bay/exit lateral interpolation (X), ~122 km/h speed limiter, continuous pad heal, and MERGE boost
    const bayHalf = PITSTOP_CONFIG.bayHalfLengthMeters;
    const inEntryRamp = distAhead > bayHalf && distAhead <= bayHalf + PITSTOP_ENTRY_RAMP_METERS;
    const inBay = Math.abs(distAhead) <= bayHalf;
    const inExitRamp = distAhead < -bayHalf && distAhead >= -(bayHalf + PITSTOP_EXIT_RAMP_METERS);

    if (player.crashTimer <= 0 && (inEntryRamp || inBay || inExitRamp)) {
      const boundsAtPlayer = getEffectiveRoadBoundsAtWorldY(
        trackId,
        trackDistance,
        progress,
        mirrorMode,
        sectorLevel
      );
      const inRightCorridor = player.x >= boundsAtPlayer.right - LANE_WIDTH * 1.12;
      const mainRightLaneX = boundsAtPlayer.right - LANE_WIDTH * 0.52;
      const bayCenterX =
        boundsAtPlayer.right - LANE_WIDTH * 0.48 + PITSTOP_CONFIG.bayRightAllowancePx * 0.62;
      const mergeTargetSpeed = Math.max(
        state.savedEntrySpeedKmh,
        PITSTOP_CONFIG.bayMergeTargetSpeedKmh
      );

      if (inEntryRamp && inRightCorridor) {
        if (!state.inPitMotionCorridor || state.activeRampStationIndex !== st.index) {
          state.activeRampStationIndex = st.index;
          state.savedEntrySpeedKmh = Math.max(player.speedKmh, 195);
          state.inPitMotionCorridor = true;
        }
        const entryT = smoothstep01(1 - (distAhead - bayHalf) / PITSTOP_ENTRY_RAMP_METERS);
        const targetX = mainRightLaneX + (bayCenterX - mainRightLaneX) * entryT;
        player.x += (targetX - player.x) * clamp(dt * 4.8, 0, 1);

        if (!st.used && player.speedKmh > PITSTOP_CONFIG.bayRepairTargetSpeedKmh) {
          player.speedKmh +=
            (PITSTOP_CONFIG.bayRepairTargetSpeedKmh - player.speedKmh) * clamp(dt * 4.5, 0, 1);
        }
      } else if (inBay && inRightCorridor) {
        if (!state.inPitMotionCorridor || state.activeRampStationIndex !== st.index) {
          state.activeRampStationIndex = st.index;
          state.savedEntrySpeedKmh = Math.max(player.speedKmh, 195);
          state.inPitMotionCorridor = true;
        }
        player.x += (bayCenterX - player.x) * clamp(dt * 4.2, 0, 1);

        if (!st.used) {
          if (player.speedKmh > PITSTOP_CONFIG.bayRepairTargetSpeedKmh) {
            player.speedKmh +=
              (PITSTOP_CONFIG.bayRepairTargetSpeedKmh - player.speedKmh) * clamp(dt * 5.2, 0, 1);
            if (player.speedKmh > 130) {
              player.speedKmh = Math.max(130, player.speedKmh - 210 * dt);
            }
          }
        } else if (mergeTargetSpeed > player.speedKmh) {
          player.speedKmh += (mergeTargetSpeed - player.speedKmh) * clamp(dt * 2.8, 0, 1);
        }
      } else if (
        inExitRamp &&
        ((state.inPitMotionCorridor && state.activeRampStationIndex === st.index) ||
          player.x > boundsAtPlayer.right - PLAYER_WIDTH * 0.5 - 4)
      ) {
        const exitProgress = smoothstep01((-distAhead - bayHalf) / PITSTOP_EXIT_RAMP_METERS);
        const mergeTargetX = bayCenterX + (mainRightLaneX - bayCenterX) * exitProgress;
        const clampedMergeX = Math.min(mergeTargetX, mainRightLaneX);
        const mergeRate = 4.6 + exitProgress * 5.0;
        if (player.x > clampedMergeX) {
          player.x += (clampedMergeX - player.x) * clamp(dt * mergeRate, 0, 1);
        }
        if (mergeTargetSpeed > player.speedKmh) {
          player.speedKmh += (mergeTargetSpeed - player.speedKmh) * clamp(dt * 3.4, 0, 1);
        }
      }
    }

    // Continuous luminous floor pad repair (zeroes DAMAGE% cleanly on one pass at ~122 km/h)
    if (
      !st.used &&
      player.crashTimer <= 0 &&
      Math.abs(distAhead) <= PITSTOP_CONFIG.serviceTriggerHalfLengthMeters
    ) {
      const boundsAtPlayer = getEffectiveRoadBoundsAtWorldY(
        trackId,
        trackDistance,
        progress,
        mirrorMode,
        sectorLevel
      );
      const inRightBayZone = player.x >= boundsAtPlayer.right - LANE_WIDTH * 1.08;
      if (inRightBayZone) {
        repairingActive = true;
        const maxHp = player.maxHp ?? 200;
        const curHp = player.hp ?? maxHp;
        player.repairAuraTimer = Math.max(player.repairAuraTimer ?? 0, 0.45);

        if (curHp < maxHp) {
          const healStep = Math.max(1, Math.ceil(Math.max(maxHp * 3.0, 420) * dt));
          const healRes = applyPlayerHeal(curHp, maxHp, healStep);
          player.hp = healRes.hp;
          st.accumulatedHeal = (st.accumulatedHeal ?? 0) + healRes.healed;
        }

        if ((player.hp ?? maxHp) >= maxHp) {
          st.used = true;
          st.servicedFlashTimer = 1.6;
          player.fuel = 100;
          player.repairAuraTimer = Math.max(player.repairAuraTimer ?? 0, 1.0);

          pitStopServiced = {
            stationIndex: st.index,
            x: player.x,
            y: player.y,
            fuelAdded: 0,
            hpHealed: st.accumulatedHeal ?? 0,
            scoreBonus: PITSTOP_CONFIG.pitStopScore,
          };
        }
      }
    }
  }

  // Clear corridor tracking once player has smoothly exited all station ramp zones
  if (state.inPitMotionCorridor) {
    const bayHalf = PITSTOP_CONFIG.bayHalfLengthMeters;
    const stillInAnySpan = state.stations.some((st) => {
      const d = st.distanceMeters - distanceMeters;
      return d <= bayHalf + PITSTOP_ENTRY_RAMP_METERS && d >= -(bayHalf + PITSTOP_EXIT_RAMP_METERS);
    });
    if (!stillInAnySpan) {
      state.inPitMotionCorridor = false;
      state.activeRampStationIndex = null;
    }
  }

  state.activeWarningStationIndex = nextWarnIdx;
  state.activeWarningDistanceMeters = nextWarnDist;

  // 2. Smart Spawning for Road Pickups (+HP only; fuel pickups removed)
  const nearPitStop = isNearPitStopZone(state, distanceMeters, 150);
  const canSpawnProgress = mode === 'endless' || progress < 0.94;
  const activeCount = state.pickups.filter((p) => !p.collected).length;

  const maxHp = player.maxHp ?? 200;
  const hpRatio = clamp((player.hp ?? maxHp) / Math.max(1, maxHp), 0, 1);
  const needsHp = hpRatio < PITSTOP_CONFIG.hpSpawnThresholdRatio;
  if (needsHp) {
    const targetHpInterval =
      hpRatio < 0.35
        ? PITSTOP_CONFIG.hpCriticalIntervalSec
        : hpRatio < 0.62
          ? PITSTOP_CONFIG.hpLowIntervalSec
          : PITSTOP_CONFIG.hpBaseIntervalSec;
    state.hpSpawnTimer = Math.min(state.hpSpawnTimer, targetHpInterval) - dt;
  }

  const spawnPickup = (kind: RoadPickupKind): boolean => {
    const slot = findSafePickupLane({
      allowedLanes,
      mirrorMode,
      spawnY: PITSTOP_CONFIG.pickupSpawnY,
      traffic,
      hazards,
      existingPickups: state.pickups,
      rng,
    });
    if (!slot) return false;
    const spawnWorldY = trackDistance + (player.y - PITSTOP_CONFIG.pickupSpawnY);
    const spawnBounds = getEffectiveRoadBoundsAtWorldY(
      trackId,
      spawnWorldY,
      progress,
      mirrorMode,
      sectorLevel
    );
    state.pickups.push({
      id: state.nextPickupId++,
      kind,
      lane: slot.lane,
      roadOffsetX: slot.roadOffsetX,
      x: spawnBounds.center + slot.roadOffsetX,
      y: PITSTOP_CONFIG.pickupSpawnY,
      width: PITSTOP_CONFIG.pickupWidth,
      height: PITSTOP_CONFIG.pickupHeight,
      collected: false,
      pulsePhase: rng() * Math.PI * 2,
    });
    return true;
  };

  if (canSpawnProgress && !nearPitStop && activeCount < PITSTOP_CONFIG.maxActivePickups) {
    if (needsHp && state.hpSpawnTimer <= 0) {
      if (spawnPickup('hp')) {
        state.hpSpawnTimer =
          hpRatio < 0.35
            ? PITSTOP_CONFIG.hpCriticalIntervalSec
            : hpRatio < 0.62
              ? PITSTOP_CONFIG.hpLowIntervalSec
              : PITSTOP_CONFIG.hpBaseIntervalSec;
      } else {
        state.hpSpawnTimer = 0.75;
      }
    }
  }

  // 3. Scroll & Collect Pickups (zero physical collision/bump; clean pass-through collection)
  const pHalfW = PLAYER_WIDTH * 0.5;
  const pHalfH = PLAYER_HEIGHT * 0.5;

  for (let i = state.pickups.length - 1; i >= 0; i--) {
    const p = state.pickups[i];
    if (p.collected || p.kind === 'gas') {
      state.pickups.splice(i, 1);
      continue;
    }

    p.y += scrollPxPerSec * dt;
    p.pulsePhase += dt * 7.5;

    const pWorldY = trackDistance + (player.y - p.y);
    const pBounds = getEffectiveRoadBoundsAtWorldY(
      trackId,
      pWorldY,
      progress,
      mirrorMode,
      sectorLevel
    );
    p.x = pBounds.center + p.roadOffsetX;

    if (p.y > canvasH + PITSTOP_CONFIG.pickupDespawnMarginPx) {
      state.pickups.splice(i, 1);
      continue;
    }

    if (player.crashTimer <= 0) {
      const hitX = Math.abs(player.x - p.x) <= pHalfW + p.width * 0.5 + PITSTOP_CONFIG.pickupCollectMarginX;
      const hitY = Math.abs(player.y - p.y) <= pHalfH + p.height * 0.5 + PITSTOP_CONFIG.pickupCollectMarginY;
      if (hitX && hitY) {
        p.collected = true;
        const healAmt = Math.max(1, Math.round(maxHp * PITSTOP_CONFIG.hpPickupHealRatio));
        const healRes = applyPlayerHeal(player.hp ?? maxHp, maxHp, healAmt);
        player.hp = healRes.hp;
        if (healRes.healed > 0) {
          player.repairAuraTimer = Math.max(player.repairAuraTimer ?? 0, 0.55);
        }
        collectedPickups.push({
          kind: 'hp',
          x: p.x,
          y: p.y,
          fuelAdded: 0,
          hpHealed: healRes.healed,
          scoreBonus: PITSTOP_CONFIG.hpPickupScore,
        });
        state.pickups.splice(i, 1);
      }
    }
  }

  return { collectedPickups, pitStopServiced, repairingActive };
}

// ==================== 16-BIT PIXEL ART RENDERING ====================

function drawGasPickupSprite(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  pulsePhase: number
): void {
  const pulse = 0.72 + 0.28 * Math.sin(pulsePhase);
  const bob = Math.round(Math.sin(pulsePhase) * 1.5);
  const x = Math.round(cx);
  const y = Math.round(cy + bob);

  // Ground shadow
  ctx.fillStyle = 'rgba(4, 6, 12, 0.65)';
  ctx.beginPath();
  ctx.ellipse(x, Math.round(cy + 10), 10, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle amber-gold aura ring for high-speed 450 km/h readability
  ctx.fillStyle = `rgba(251, 191, 36, ${(0.22 * pulse).toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(x, y, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = `rgba(254, 240, 138, ${(0.62 * pulse).toFixed(3)})`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, 12.5, 0, Math.PI * 2);
  ctx.stroke();

  // Dark 1-2px crisp outline (jerrycan body + spout + handle)
  ctx.fillStyle = '#090b10';
  ctx.fillRect(x - 9, y - 9, 18, 19);
  ctx.fillRect(x - 10, y - 7, 20, 15);
  ctx.fillRect(x + 2, y - 12, 6, 4); // spout outline

  // Spout nozzle (bright gold)
  ctx.fillStyle = '#fde047';
  ctx.fillRect(x + 3, y - 11, 4, 3);
  ctx.fillStyle = '#ca8a04';
  ctx.fillRect(x + 3, y - 9, 4, 1);

  // Main jerrycan body (vibrant red-amber)
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(x - 8, y - 7, 16, 15);
  // Top shoulder highlight (amber-orange)
  ctx.fillStyle = '#f97316';
  ctx.fillRect(x - 7, y - 7, 14, 4);
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(x - 6, y - 7, 6, 2);

  // Handle cutout (dark)
  ctx.fillStyle = '#090b10';
  ctx.fillRect(x - 6, y - 5, 5, 2);

  // Center high-contrast yellow fuel stripe + droplet icon
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(x - 6, y - 1, 12, 7);
  ctx.fillStyle = '#b91c1c';
  // Pixel flame/droplet inside badge
  ctx.fillRect(x - 1, y, 2, 1);
  ctx.fillRect(x - 2, y + 1, 4, 2);
  ctx.fillRect(x - 2, y + 3, 4, 2);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(x - 1, y + 2, 2, 2);

  // Bottom shadow edge
  ctx.fillStyle = '#7f1d1d';
  ctx.fillRect(x - 8, y + 6, 16, 2);
}

function drawHpPickupSprite(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  pulsePhase: number
): void {
  const pulse = 0.72 + 0.28 * Math.sin(pulsePhase);
  const bob = Math.round(Math.sin(pulsePhase) * 1.5);
  const x = Math.round(cx);
  const y = Math.round(cy + bob);

  // Ground shadow
  ctx.fillStyle = 'rgba(4, 6, 12, 0.65)';
  ctx.beginPath();
  ctx.ellipse(x, Math.round(cy + 10), 10, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle emerald aura ring
  ctx.fillStyle = `rgba(16, 185, 129, ${(0.24 * pulse).toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(x, y, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = `rgba(110, 231, 183, ${(0.68 * pulse).toFixed(3)})`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, 12.5, 0, Math.PI * 2);
  ctx.stroke();

  // Dark 1-2px crisp outline (toolbox/medkit case + top handle)
  ctx.fillStyle = '#090b10';
  ctx.fillRect(x - 5, y - 11, 10, 4); // handle outline
  ctx.fillRect(x - 10, y - 8, 20, 17);

  // Metallic handle
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(x - 4, y - 10, 8, 2);
  ctx.fillStyle = '#090b10';
  ctx.fillRect(x - 2, y - 9, 4, 1);

  // Emerald kit body
  ctx.fillStyle = '#059669';
  ctx.fillRect(x - 9, y - 7, 18, 15);
  // Crisp bright mint top bevel
  ctx.fillStyle = '#34d399';
  ctx.fillRect(x - 8, y - 7, 16, 3);
  // Dark bottom bevel
  ctx.fillStyle = '#065f46';
  ctx.fillRect(x - 9, y + 6, 18, 2);

  // White high-contrast mechanic cross (+) centered in the kit
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x - 2, y - 4, 4, 10);
  ctx.fillRect(x - 5, y - 1, 10, 4);
  // Subtle cyan center glint
  ctx.fillStyle = '#a7f3d0';
  ctx.fillRect(x - 1, y, 2, 2);
}

export interface RenderPitStopParams {
  ctx: CanvasRenderingContext2D;
  state: PitStopState;
  mode: GameMode;
  trackId: AnyTrackId;
  mirrorMode: boolean;
  sectorLevel: number;
  distanceMeters: number;
  stageDistanceMeters: number;
  trackDistance: number;
  playerY: number;
  canvasH: number;
}

/**
 * Renders the Drive-Thru Pit Stop asphalt bay + chevrons and all active `+GAS` / `+HP` pickups
 * on top of the road surface and beneath vehicles.
 */
export function renderPitStopGround(params: RenderPitStopParams): void {
  const {
    ctx,
    state,
    mode,
    trackId,
    mirrorMode,
    sectorLevel,
    distanceMeters,
    trackDistance,
    playerY,
    canvasH,
  } = params;

  if (mode === 'time_attack') return;

  ctx.save();
  ctx.imageSmoothingEnabled = false;

  const bayHalfPx = Math.round(PITSTOP_CONFIG.bayHalfLengthMeters * PITSTOP_PIXELS_PER_METER);
  const serviceHalfPx = Math.round(
    PITSTOP_CONFIG.serviceTriggerHalfLengthMeters * PITSTOP_PIXELS_PER_METER
  );
  const entryRampPx = PITSTOP_CONFIG.entryRampPx;
  const exitRampPx = PITSTOP_CONFIG.exitRampPx;

  // 1. Drive-Thru Pit Stop Bays + 150px Entry & Exit Ramps along the right shoulder/curb
  for (let i = 0; i < state.stations.length; i++) {
    const st = state.stations[i];
    const centerY = getStationScreenY(st.distanceMeters, distanceMeters, playerY);
    if (
      centerY + bayHalfPx + entryRampPx < -40 ||
      centerY - bayHalfPx - exitRampPx > canvasH + 40
    ) {
      continue;
    }

    const stWorldY = trackDistance + (playerY - centerY);
    const bounds: RoadBounds = getEffectiveRoadBoundsAtWorldY(
      trackId,
      stWorldY,
      st.progress,
      mirrorMode,
      sectorLevel
    );

    const roadRightEdge = Math.round(bounds.right - 2);
    const bayLeft = Math.round(bounds.right - LANE_WIDTH * 0.98);
    const bayOuterRight = Math.min(CANVAS_W - 2, Math.round(bounds.right + 44));
    const bayTop = Math.round(centerY - bayHalfPx);
    const bayHeight = bayHalfPx * 2;
    const bayBottom = bayTop + bayHeight;
    const bayWidth = Math.max(36, bayOuterRight - bayLeft);
    const exitRampTop = bayTop - exitRampPx;
    const entryRampBottom = bayBottom + entryRampPx;

    // Full 150px tapered entry ramp (below bay) + bay apron + 150px tapered exit ramp (above bay)
    ctx.fillStyle = '#1f2532';
    ctx.beginPath();
    ctx.moveTo(roadRightEdge, exitRampTop);
    ctx.lineTo(bayOuterRight, bayTop);
    ctx.lineTo(bayOuterRight, bayBottom);
    ctx.lineTo(roadRightEdge, entryRampBottom);
    ctx.closePath();
    ctx.fill();

    // Luminous cyan/emerald accent for Express Repair Bay
    const flashBoost = st.servicedFlashTimer > 0 ? 0.35 : 0;
    const pulse = 0.65 + 0.35 * Math.sin(state.animTime * 9);
    const accentHex = st.used ? '#34d399' : '#22d3ee';
    const rampTint = st.used
      ? `rgba(16, 185, 129, ${(0.14 + flashBoost * 0.5).toFixed(3)})`
      : `rgba(34, 211, 238, ${(0.12 + 0.06 * pulse).toFixed(3)})`;

    // Entry ramp
    ctx.fillStyle = rampTint;
    ctx.beginPath();
    ctx.moveTo(roadRightEdge, bayBottom);
    ctx.lineTo(bayOuterRight - 2, bayBottom);
    ctx.lineTo(roadRightEdge, entryRampBottom);
    ctx.closePath();
    ctx.fill();

    // Exit ramp
    ctx.beginPath();
    ctx.moveTo(roadRightEdge, exitRampTop);
    ctx.lineTo(bayOuterRight - 2, bayTop);
    ctx.lineTo(roadRightEdge, bayTop);
    ctx.closePath();
    ctx.fill();

    // Diagonal painted entry & exit ramp stripes + outer curb taper lines
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(roadRightEdge, exitRampTop);
    ctx.lineTo(bayOuterRight - 1, bayTop);
    ctx.lineTo(bayOuterRight - 1, bayBottom);
    ctx.lineTo(roadRightEdge, entryRampBottom);
    ctx.stroke();

    // Entry ramp directional chevrons & dashed merge marks
    const rampChevronColor = st.used
      ? 'rgba(52, 211, 153, 0.58)'
      : `rgba(34, 211, 238, ${(0.48 + 0.35 * pulse).toFixed(3)})`;
    ctx.fillStyle = rampChevronColor;
    for (let offset = 18; offset < entryRampPx - 14; offset += 28) {
      const t = 1 - offset / entryRampPx;
      const ry = Math.round(bayBottom + offset);
      const rx = Math.round(bounds.right - LANE_WIDTH * 0.48 + (bayOuterRight - roadRightEdge) * 0.42 * t);
      ctx.fillRect(rx - 4, ry + 3, 3, 2);
      ctx.fillRect(rx - 2, ry + 1, 5, 2);
      ctx.fillRect(rx + 2, ry + 3, 3, 2);
      ctx.fillRect(bayLeft, ry - 4, 2, 12);
    }

    // Exit ramp directional chevrons & dashed merge marks
    for (let offset = 18; offset < exitRampPx - 14; offset += 28) {
      const t = 1 - offset / exitRampPx;
      const ry = Math.round(bayTop - offset);
      const rx = Math.round(bounds.right - LANE_WIDTH * 0.48 + (bayOuterRight - roadRightEdge) * 0.42 * t);
      ctx.fillRect(rx - 4, ry + 3, 3, 2);
      ctx.fillRect(rx - 2, ry + 1, 5, 2);
      ctx.fillRect(rx + 2, ry + 3, 3, 2);
      ctx.fillRect(bayLeft, ry - 4, 2, 12);
    }

    // Inner luminous repair service strip
    const laneTint = st.used
      ? `rgba(16, 185, 129, ${(0.22 + flashBoost).toFixed(3)})`
      : `rgba(34, 211, 238, ${(0.18 + 0.1 * pulse).toFixed(3)})`;
    ctx.fillStyle = laneTint;
    ctx.fillRect(bayLeft, Math.round(centerY - serviceHalfPx), bayWidth - 10, serviceHalfPx * 2);

    ctx.fillStyle = accentHex;
    ctx.fillRect(bayLeft, bayTop + 6, 3, bayHeight - 12);

    const chevronColor = st.used
      ? 'rgba(52, 211, 153, 0.72)'
      : `rgba(34, 211, 238, ${(0.55 + 0.4 * pulse).toFixed(3)})`;
    ctx.fillStyle = chevronColor;
    const chevronX = Math.round(bounds.right - LANE_WIDTH * 0.48);
    for (let cy = bayTop + 28; cy < bayBottom - 24; cy += 36) {
      ctx.fillRect(chevronX - 6, cy + 4, 4, 3);
      ctx.fillRect(chevronX - 3, cy + 1, 6, 3);
      ctx.fillRect(chevronX + 2, cy + 4, 4, 3);
    }

    // Crisp floor stencil inside service pad ("REPAIR" + "24H")
    const padY = Math.round(centerY);
    ctx.fillStyle = 'rgba(10, 14, 22, 0.78)';
    ctx.fillRect(bayLeft + 6, padY - 14, Math.min(42, bayWidth - 14), 28);
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bayLeft + 6, padY - 14, Math.min(42, bayWidth - 14), 28);

    ctx.fillStyle = st.used ? '#6ee7b7' : '#a5f3fc';
    ctx.font = 'bold 8px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(st.used ? 'OK!' : 'REPAIR', bayLeft + 6 + Math.min(42, bayWidth - 14) * 0.5, padY - 4);
    ctx.fillStyle = '#34d399';
    ctx.font = 'bold 7px monospace';
    ctx.fillText(st.used ? '100%' : '24H', bayLeft + 6 + Math.min(42, bayWidth - 14) * 0.5, padY + 6);
  }

  // 2. Road Pickups (+HP only)
  for (let i = 0; i < state.pickups.length; i++) {
    const p = state.pickups[i];
    if (p.collected || p.kind === 'gas') continue;
    if (p.y < -36 || p.y > canvasH + 36) continue;
    drawHpPickupSprite(ctx, p.x, p.y, p.pulsePhase);
  }

  ctx.restore();
}

export function renderPitStopCanopyAndWarning(params: RenderPitStopParams): void {
  const {
    ctx,
    state,
    mode,
    trackId,
    mirrorMode,
    sectorLevel,
    distanceMeters,
    trackDistance,
    playerY,
    canvasH,
  } = params;

  if (mode === 'time_attack') return;

  ctx.save();
  ctx.imageSmoothingEnabled = false;

  const serviceHalfPx = Math.round(
    PITSTOP_CONFIG.serviceTriggerHalfLengthMeters * PITSTOP_PIXELS_PER_METER
  );

  // 1. Roadside Repair Canopy + Service Stations on right shoulder
  for (let i = 0; i < state.stations.length; i++) {
    const st = state.stations[i];
    const centerY = getStationScreenY(st.distanceMeters, distanceMeters, playerY);
    if (centerY + serviceHalfPx < -60 || centerY - serviceHalfPx > canvasH + 60) continue;

    const stWorldY = trackDistance + (playerY - centerY);
    const bounds = getEffectiveRoadBoundsAtWorldY(
      trackId,
      stWorldY,
      st.progress,
      mirrorMode,
      sectorLevel
    );

    const canopyLeft = Math.min(CANVAS_W - 34, Math.round(bounds.right + 2));
    const canopyRight = CANVAS_W - 1;
    const canopyW = Math.max(26, canopyRight - canopyLeft);
    const canopyTop = Math.round(centerY - 82);
    const canopyH = 164;

    const lightPulse = 0.78 + 0.22 * Math.sin(state.animTime * 11);
    const spillColor = st.used
      ? `rgba(52, 211, 153, ${(0.22 * lightPulse).toFixed(3)})`
      : `rgba(34, 211, 238, ${(0.2 * lightPulse).toFixed(3)})`;
    ctx.fillStyle = spillColor;
    ctx.fillRect(canopyLeft - 24, canopyTop + 8, 24, canopyH - 16);

    const stationOffsets = [-46, 0, 46];
    for (let pi = 0; pi < stationOffsets.length; pi++) {
      const py = Math.round(centerY + stationOffsets[pi]);
      ctx.fillStyle = '#090b10';
      ctx.fillRect(canopyLeft + 2, py - 9, 12, 18);
      ctx.fillStyle = st.used ? '#10b981' : '#0891b2';
      ctx.fillRect(canopyLeft + 3, py - 8, 10, 16);
      ctx.fillStyle = '#a5f3fc';
      ctx.fillRect(canopyLeft + 5, py - 6, 6, 4);
    }

    ctx.fillStyle = '#090b10';
    ctx.fillRect(canopyLeft + 6, canopyTop - 2, canopyW - 5, canopyH + 4);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(canopyLeft + 8, canopyTop, canopyW - 8, canopyH);

    const stripePrimary = st.used ? '#10b981' : '#06b6d4';
    const stripeSecondary = st.used ? '#a7f3d0' : '#34d399';
    ctx.fillStyle = stripePrimary;
    ctx.fillRect(canopyLeft + 8, canopyTop, 5, canopyH);
    ctx.fillStyle = stripeSecondary;
    ctx.fillRect(canopyLeft + 13, canopyTop, 3, canopyH);

    for (let ly = canopyTop + 14; ly < canopyTop + canopyH - 10; ly += 26) {
      ctx.fillStyle = st.used ? '#6ee7b7' : '#67e8f9';
      ctx.fillRect(canopyLeft + 6, ly, 3, 8);
    }

    const badgeX = canopyLeft + 19;
    const badgeY = Math.round(centerY - 22);
    ctx.fillStyle = '#090b10';
    ctx.fillRect(badgeX - 2, badgeY - 2, 16, 44);
    ctx.fillStyle = st.used ? '#065f46' : '#0e7490';
    ctx.fillRect(badgeX, badgeY, 12, 40);
    ctx.fillStyle = st.used ? '#6ee7b7' : '#a5f3fc';
    ctx.font = 'bold 9px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const letters = st.used ? ['O', 'K', '!'] : ['2', '4', 'H'];
    for (let li = 0; li < letters.length; li++) {
      ctx.fillText(letters[li], badgeX + 6, badgeY + 9 + li * 11);
    }
  }

  ctx.restore();
}
