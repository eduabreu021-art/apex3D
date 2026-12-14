import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PITSTOP_CONFIG,
  buildDriveThruStations,
  createInitialPitStopState,
  findSafePickupLane,
  getPitStopRightBayAllowancePx,
  isNearPitStopZone,
  isProgressBlockedForPitStop,
  resolveSafePitStopProgress,
  stepPitStopState,
} from './pitstop';
import { getEffectiveRoadBoundsAtWorldY, laneToRoadOffset } from './physics';
import { STAGES } from './stages';
import { LANE_WIDTH, PLAYER_Y, PlayerState, RoadHazard, TrafficCar } from './types';

function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    x: 180,
    y: PLAYER_Y,
    vx: 0,
    speedKmh: 340,
    gear: 'HI',
    rpm: 0.8,
    transmission: 'AUTO',
    fuel: 42,
    hp: 100,
    maxHp: 200,
    nos: 50,
    nosActive: false,
    nitroChainCount: 0,
    skidDir: 0,
    skidTimer: 0,
    skidRecoveryProgress: 0,
    crashTimer: 0,
    invulnTimer: 0,
    steerAngle: 0,
    isBraking: false,
    isDecelerating: false,
    shiftFlameTimer: 0,
    scrapeCooldown: 0,
    ...overrides,
  };
}

function makeTraffic(overrides: Partial<TrafficCar> = {}): TrafficCar {
  const lane = overrides.lane ?? 1;
  const roadOffsetX = overrides.roadOffsetX ?? laneToRoadOffset(lane);
  return {
    id: overrides.id ?? 1,
    kind: overrides.kind ?? 'yellow',
    x: 180 + roadOffsetX,
    roadOffsetX,
    y: overrides.y ?? -32,
    width: 22,
    height: 36,
    lane,
    targetLane: lane,
    speedKmh: 130,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
    ...overrides,
  };
}

test('Passo 4C-1.1: +GAS and +HP pickups collect cleanly without stalling the car', () => {
  const state = createInitialPitStopState(1, 9000);
  const bounds = getEffectiveRoadBoundsAtWorldY(1, 0, 0.1, false, 1);
  const gasOffset = laneToRoadOffset(1);
  const hpOffset = laneToRoadOffset(2);

  state.pickups.push(
    {
      id: 1,
      kind: 'gas',
      lane: 1,
      roadOffsetX: gasOffset,
      x: bounds.center + gasOffset,
      y: PLAYER_Y - 2,
      width: 22,
      height: 22,
      collected: false,
      pulsePhase: 0,
    },
    {
      id: 2,
      kind: 'hp',
      lane: 2,
      roadOffsetX: hpOffset,
      x: bounds.center + hpOffset,
      y: PLAYER_Y - 2,
      width: 22,
      height: 22,
      collected: false,
      pulsePhase: 0,
    }
  );

  // Collect +GAS pickup
  const player = makePlayer({ x: bounds.center + gasOffset, fuel: 40, hp: 100, speedKmh: 420 });
  const resGas = stepPitStopState({
    state,
    dt: 0.016,
    mode: 'arcade',
    trackId: 1,
    mirrorMode: false,
    sectorLevel: 1,
    distanceMeters: 900,
    stageDistanceMeters: 9000,
    trackDistance: 0,
    scrollPxPerSec: 0,
    canvasH: 640,
    allowedLanes: [0, 1, 2, 3],
    player,
    traffic: [],
    hazards: [],
  });

  assert.equal(resGas.collectedPickups.length, 1);
  assert.equal(resGas.collectedPickups[0].kind, 'gas');
  assert.equal(player.fuel, 40 + PITSTOP_CONFIG.gasPickupFuelBonus);
  assert.equal(player.speedKmh, 420, 'Collecting pickup must never slow down or collide with car');

  // Collect +HP pickup
  player.x = bounds.center + hpOffset;
  const resHp = stepPitStopState({
    state,
    dt: 0.016,
    mode: 'arcade',
    trackId: 1,
    mirrorMode: false,
    sectorLevel: 1,
    distanceMeters: 905,
    stageDistanceMeters: 9000,
    trackDistance: 0,
    scrollPxPerSec: 0,
    canvasH: 640,
    allowedLanes: [0, 1, 2, 3],
    player,
    traffic: [],
    hazards: [],
  });

  assert.equal(resHp.collectedPickups.length, 1);
  assert.equal(resHp.collectedPickups[0].kind, 'hp');
  assert.equal(player.hp, 100 + Math.round(200 * PITSTOP_CONFIG.hpPickupHealRatio));
  assert.equal(player.speedKmh, 420);
});

test('Passo 4C-1.1: Pickups never spawn on top of police roadblocks, fuel tankers, or blocking traffic', () => {
  // Active police roadblock in spawn band blocks all spawns
  const roadblockCruiser = makeTraffic({
    id: 10,
    kind: 'police',
    lane: 1,
    y: -20,
    isRoadblockCruiser: true,
  });
  const blockedByRoadblock = findSafePickupLane({
    allowedLanes: [0, 1, 2, 3],
    mirrorMode: false,
    spawnY: -32,
    traffic: [roadblockCruiser],
    hazards: [],
    existingPickups: [],
    rng: () => 0,
  });
  assert.equal(blockedByRoadblock, null);

  // Fuel tanker + blocking traffic in lanes 0, 1, 2 forces spawn into the only clear lane (3)
  const tanker = makeTraffic({
    id: 11,
    kind: 'truck',
    variant: 'tanker_explosive',
    isTanker: true,
    lane: 0,
    y: -30,
  });
  const sedan1 = makeTraffic({ id: 12, kind: 'yellow', lane: 1, y: -40 });
  const sedan2 = makeTraffic({ id: 13, kind: 'blue', lane: 2, y: -25 });
  const clearSlot = findSafePickupLane({
    allowedLanes: [0, 1, 2, 3],
    mirrorMode: false,
    spawnY: -32,
    traffic: [tanker, sedan1, sedan2],
    hazards: [],
    existingPickups: [],
    rng: () => 0,
  });
  assert.ok(clearSlot !== null);
  assert.equal(clearSlot.lane, 3);
});

test('Passo 4C-1.1: Drive-Thru Pit Stops at 33% and 66% shift cleanly off bridges/narrowings', () => {
  const stageIds = Object.keys(STAGES).map(Number) as Array<keyof typeof STAGES>;
  for (const id of stageIds) {
    const stations = buildDriveThruStations(id, STAGES[id].distanceMeters);
    assert.equal(stations.length, 2);
    for (const st of stations) {
      assert.equal(
        isProgressBlockedForPitStop(id, st.progress),
        false,
        `Stage ${id} station ${st.index} landed inside bridge/narrowing at progress ${st.progress}`
      );
      assert.ok(st.progress >= PITSTOP_CONFIG.stationMinProgress && st.progress <= PITSTOP_CONFIG.stationMaxProgress);
    }
    assert.ok(
      Math.abs(stations[1].progress - stations[0].progress) >= PITSTOP_CONFIG.stationMinSeparationProgress - 0.001,
      `Stage ${id} stations should remain well-separated`
    );
  }

  // Explicit check on a stage with a bridge near 0.33 or 0.66
  const bridgeStageId = stageIds.find((id) => STAGES[id].bridgeRange !== undefined) ?? 1;
  const bRange = STAGES[bridgeStageId].bridgeRange!;
  const midBridge = (bRange[0] + bRange[1]) * 0.5;
  const shifted = resolveSafePitStopProgress(bridgeStageId, midBridge);
  assert.equal(isProgressBlockedForPitStop(bridgeStageId, shifted), false);
});

test('Passo 4C-1.1: Drive-Thru Pit Stops warn 400-600m ahead, grant right bay clearance, and service once per station', () => {
  const state = createInitialPitStopState(1, 9000);
  const st0 = state.stations[0];
  const st1 = state.stations[1];
  const player = makePlayer({ fuel: 28, hp: 100, maxHp: 200, speedKmh: 430 });

  // 1. Advance warning activates 450m before station 0
  stepPitStopState({
    state,
    dt: 0.016,
    mode: 'arcade',
    trackId: 1,
    mirrorMode: false,
    sectorLevel: 1,
    distanceMeters: st0.distanceMeters - 450,
    stageDistanceMeters: 9000,
    trackDistance: 0,
    scrollPxPerSec: 800,
    canvasH: 640,
    allowedLanes: [0, 1, 2, 3],
    player,
    traffic: [],
    hazards: [],
  });
  assert.equal(state.activeWarningStationIndex, 0);
  assert.equal(state.activeWarningDistanceMeters, 450);

  // 2. Roadblock clearance & right bay allowance activate inside the Pit Stop bay
  assert.equal(isNearPitStopZone(state, st0.distanceMeters - 120), true);
  assert.equal(
    getPitStopRightBayAllowancePx(state, st0.distanceMeters),
    PITSTOP_CONFIG.bayRightAllowancePx
  );
  assert.equal(getPitStopRightBayAllowancePx(state, 50), 0);

  // 3. Crossing station 0 in the right bay refills GAS to 100% and heals +38% HP (+76 HP) at full speed
  const boundsAtSt0 = getEffectiveRoadBoundsAtWorldY(1, 0, st0.progress, false, 1);
  player.x = boundsAtSt0.right - LANE_WIDTH * 0.4;
  const coneInBay: RoadHazard = {
    id: 99,
    kind: 'cone',
    x: boundsAtSt0.right - 12,
    roadOffsetX: laneToRoadOffset(3),
    y: PLAYER_Y,
    width: 12,
    height: 12,
    active: true,
    triggered: false,
  };
  const hazards = [coneInBay];

  const firstPass = stepPitStopState({
    state,
    dt: 0.016,
    mode: 'arcade',
    trackId: 1,
    mirrorMode: false,
    sectorLevel: 1,
    distanceMeters: st0.distanceMeters,
    stageDistanceMeters: 9000,
    trackDistance: 0,
    scrollPxPerSec: 800,
    canvasH: 640,
    allowedLanes: [0, 1, 2, 3],
    player,
    traffic: [],
    hazards,
  });

  assert.ok(firstPass.pitStopServiced !== null);
  assert.equal(firstPass.pitStopServiced.stationIndex, 0);
  assert.equal(player.fuel, 100);
  assert.equal(player.hp, 100 + Math.round(200 * PITSTOP_CONFIG.pitStopHealRatio));
  assert.equal(st0.used, true);
  assert.equal(hazards.length, 0, 'Cones inside the Pit Stop bay must be cleared automatically');

  // 4. Second tick inside the same station 0 must NOT re-trigger (1 use per station per race)
  player.fuel = 55;
  player.hp = 120;
  const repeatPass = stepPitStopState({
    state,
    dt: 0.016,
    mode: 'arcade',
    trackId: 1,
    mirrorMode: false,
    sectorLevel: 1,
    distanceMeters: st0.distanceMeters + 2,
    stageDistanceMeters: 9000,
    trackDistance: 0,
    scrollPxPerSec: 800,
    canvasH: 640,
    allowedLanes: [0, 1, 2, 3],
    player,
    traffic: [],
    hazards: [],
  });
  assert.equal(repeatPass.pitStopServiced, null);
  assert.equal(player.fuel, 55);
  assert.equal(player.hp, 120);

  // 5. Station 1 (66%) remains available and services independently once
  const boundsAtSt1 = getEffectiveRoadBoundsAtWorldY(1, 0, st1.progress, false, 1);
  player.x = boundsAtSt1.right - LANE_WIDTH * 0.4;
  const secondStationPass = stepPitStopState({
    state,
    dt: 0.016,
    mode: 'arcade',
    trackId: 1,
    mirrorMode: false,
    sectorLevel: 1,
    distanceMeters: st1.distanceMeters,
    stageDistanceMeters: 9000,
    trackDistance: 0,
    scrollPxPerSec: 800,
    canvasH: 640,
    allowedLanes: [0, 1, 2, 3],
    player,
    traffic: [],
    hazards: [],
  });
  assert.ok(secondStationPass.pitStopServiced !== null);
  assert.equal(secondStationPass.pitStopServiced.stationIndex, 1);
  assert.equal(player.fuel, 100);
  assert.equal(player.hp, 120 + Math.round(200 * PITSTOP_CONFIG.pitStopHealRatio));
  assert.equal(st1.used, true);
});
