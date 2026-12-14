import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeRacePosition,
  createInitialDrivingFlowState,
  evaluateSweptNearMiss,
  JUMP_AIRTIME_NOS_PER_SEC,
  JUMP_CLEAN_LANDING_NOS_BONUS,
  JUMP_CLEAN_LANDING_POINTS,
  JUMP_CLEAN_LANDING_WINDOW_SEC,
  markVehicleCollided,
  markWallScrapeOrCrash,
  NEAR_MISS_CLEAN_BASE_POINTS,
  NEAR_MISS_EXTREME_BASE_POINTS,
  resetDrivingFlowForStage,
  SLIPSTREAM_BONUS_CAR,
  SLIPSTREAM_BONUS_HEAVY,
  SLIPSTREAM_BONUS_MOTO,
  SLIPSTREAM_ENGAGE_SEC,
  SLIPSTREAM_SLINGSHOT_SEC,
  snapshotTrafficPreStep,
  stepJumpFlow,
  stepNearMissPasses,
  stepSlipstreamAndSlingshot,
  syncRaceTelemetry,
} from './drivingFlow';
import { createInitialNemesisState } from './physics';
import {
  PLAYER_HEIGHT,
  PLAYER_WIDTH,
  PLAYER_Y,
  PlayerState,
  RivalState,
  TrafficCar,
} from './types';

function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    x: 160,
    y: PLAYER_Y,
    vx: 0,
    speedKmh: 280,
    rpm: 0.75,
    gear: 'HI',
    transmission: 'MANUAL',
    fuel: 100,
    nos: 40,
    nosActive: false,
    invulnTimer: 0,
    crashTimer: 0,
    skidDir: 0,
    skidTimer: 0,
    skidRecoveryProgress: 0,
    steerAngle: 0,
    scrapeCooldown: 0,
    nitroChainCount: 0,
    z: 0,
    vz: 0,
    isBraking: false,
    isDecelerating: false,
    ...overrides,
  };
}

function makeTrafficCar(overrides: Partial<TrafficCar> = {}): TrafficCar {
  return {
    id: 1,
    kind: 'yellow',
    x: 160,
    roadOffsetX: 0,
    y: 250,
    width: 22,
    height: 36,
    lane: 1,
    targetLane: 1,
    speedKmh: 120,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: false,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
    ...overrides,
  };
}

test('Swept anti-tunneling near-miss detects high-speed Nitro overtakes that skip across player Y in one frame', () => {
  // Touch boundary: (22/2 - 3) + (22/2 - 1) = 8 + 10 = 18px
  // Passing at dx = 22px -> edgeGap = 4px (Fina Extrema!) even though prevCarY=300 jumps to currCarY=440
  const extremeHit = evaluateSweptNearMiss({
    prevPlayerX: 182,
    prevPlayerY: PLAYER_Y,
    currPlayerX: 182,
    currPlayerY: PLAYER_Y,
    playerSpeedKmh: 450,
    prevCarX: 160,
    prevCarY: 300,
    currCarX: 160,
    currCarY: 440,
    carWidth: PLAYER_WIDTH,
    carHeight: PLAYER_HEIGHT,
    carSpeedKmh: 120,
  });
  assert.ok(extremeHit, 'high-speed frame jump must not tunnel past near-miss detection');
  assert.equal(extremeHit.tier, 'extreme');
  assert.equal(extremeHit.side, -1, 'car on player left must spawn air streak on left (-1)');

  // Passing at dx = 29px -> edgeGap = 11px (Fina Limpa!)
  const cleanHit = evaluateSweptNearMiss({
    prevPlayerX: 131,
    prevPlayerY: PLAYER_Y,
    currPlayerX: 131,
    currPlayerY: PLAYER_Y,
    playerSpeedKmh: 260,
    prevCarX: 160,
    prevCarY: 320,
    currCarX: 160,
    currCarY: 416,
    carWidth: PLAYER_WIDTH,
    carHeight: PLAYER_HEIGHT,
    carSpeedKmh: 110,
  });
  assert.ok(cleanHit);
  assert.equal(cleanHit.tier, 'clean');
  assert.equal(cleanHit.side, 1, 'car on player right must spawn air streak on right (+1)');

  // Overlapping hitbox (dx = 12px < 18px touchDist) must NOT register a near miss
  const overlapReject = evaluateSweptNearMiss({
    prevPlayerX: 172,
    prevPlayerY: PLAYER_Y,
    currPlayerX: 172,
    currPlayerY: PLAYER_Y,
    playerSpeedKmh: 300,
    prevCarX: 160,
    prevCarY: 340,
    currCarX: 160,
    currCarY: 396,
    carWidth: PLAYER_WIDTH,
    carHeight: PLAYER_HEIGHT,
    carSpeedKmh: 110,
  });
  assert.equal(overlapReject, null);
});

test('Per-vehicle near-miss tracking allows zig-zag combos without global cooldown and cancels on collision', () => {
  const state = createInitialDrivingFlowState(160, PLAYER_Y);
  const player = makePlayer({ x: 160, speedKmh: 340, nos: 20 });

  const carA = makeTrafficCar({ id: 10, x: 138, y: 315, kind: 'yellow' }); // Fina Extrema (dx=22 -> gap 4px)
  const carB = makeTrafficCar({ id: 11, x: 188, y: 325, kind: 'police' }); // Fina Limpa (dx=28 -> gap 10px)
  const carC = makeTrafficCar({ id: 12, x: 137, y: 330, kind: 'yellow' }); // Will be cancelled by collision

  snapshotTrafficPreStep(state, [carA, carB, carC], player.x, player.y);

  carA.y = 420;
  carB.y = 418;
  carC.y = 415;

  // Collide/scrape with carC -> clean cancellation
  markVehicleCollided(state, carC.id);

  const events = stepNearMissPasses(state, {
    player,
    traffic: [carA, carB, carC],
    nearMissNosMult: 1,
    playerAirborne: false,
  });

  assert.equal(events.length, 2, 'carA and carB must both score in the same frame; carC cancelled');
  assert.equal(events[0].vehicleId, 10);
  assert.equal(events[0].tier, 'extreme');
  assert.equal(events[0].points, NEAR_MISS_EXTREME_BASE_POINTS);

  assert.equal(events[1].vehicleId, 11);
  assert.equal(events[1].tier, 'clean');
  assert.equal(events[1].points, NEAR_MISS_CLEAN_BASE_POINTS);
  assert.ok(events[0].nosGain > 16, 'extreme near-miss awards higher Nitro charge');

  assert.equal(state.telemetry.extremeNearMisses, 1);
  assert.equal(state.telemetry.cleanNearMisses, 1);
  assert.equal(state.airStreaks.length, 2, 'must spawn side air-displacement streaks for both passes');

  // Re-running on same vehicles must never double-count
  const secondPass = stepNearMissPasses(state, {
    player,
    traffic: [carA, carB, carC],
    nearMissNosMult: 1,
    playerAirborne: false,
  });
  assert.equal(secondPass.length, 0);
});

test('Slipstream engages after ~0.35s behind lead car, grants +6%..+10% ceiling + Nitro, and triggers 0.9s slingshot on pull-out', () => {
  const state = createInitialDrivingFlowState(160, PLAYER_Y);
  const player = makePlayer({ x: 160, speedKmh: 310, nos: 30 });
  const nemesis = createInitialNemesisState();

  const sedan = makeTrafficCar({ id: 20, x: 162, y: PLAYER_Y - 80, kind: 'yellow', width: 22, height: 36 });
  const truck = makeTrafficCar({ id: 21, x: 210, y: PLAYER_Y - 80, kind: 'truck', width: 26, height: 54 });
  const moto = makeTrafficCar({
    id: 22,
    x: 110,
    y: PLAYER_Y - 80,
    width: 14,
    height: 26,
    isMotorcycle: true,
  });

  // 1) Before 0.35s: charges without engaging yet
  const r1 = stepSlipstreamAndSlingshot(state, {
    player,
    traffic: [sedan],
    rival: null,
    nemesis,
    isAccelerating: true,
    isBraking: false,
    dt: 0.2,
  });
  assert.equal(r1.slipstreamActive, false);
  assert.equal(r1.speedBonusRatio, 0);
  assert.equal(r1.nosRechargeDelta, 0);

  // 2) Cross 0.35s threshold: slipstream engages (+8% for car, continuous Nitro charge)
  const r2 = stepSlipstreamAndSlingshot(state, {
    player,
    traffic: [sedan],
    rival: null,
    nemesis,
    isAccelerating: true,
    isBraking: false,
    dt: 0.2,
  });
  assert.equal(r2.slipstreamActive, true);
  assert.equal(r2.speedBonusRatio, SLIPSTREAM_BONUS_CAR);
  assert.ok(r2.nosRechargeDelta > 0);
  assert.ok(state.telemetry.slipstreamSeconds > 0);

  // Check heavy truck (+10%) and motorcycle (+6%) bonuses
  const rTruck = stepSlipstreamAndSlingshot(state, {
    player: makePlayer({ x: 210 }),
    traffic: [truck],
    rival: null,
    nemesis,
    isAccelerating: true,
    isBraking: false,
    dt: 0.1,
  });
  assert.equal(rTruck.speedBonusRatio, SLIPSTREAM_BONUS_HEAVY);

  const motoState = createInitialDrivingFlowState(110, PLAYER_Y);
  stepSlipstreamAndSlingshot(motoState, {
    player: makePlayer({ x: 110 }),
    traffic: [moto],
    rival: null,
    nemesis,
    isAccelerating: true,
    isBraking: false,
    dt: SLIPSTREAM_ENGAGE_SEC + 0.05,
  });
  assert.equal(motoState.slipstreamBonusRatio, SLIPSTREAM_BONUS_MOTO);

  // 3) Pull out of sedan slipstream lane -> triggers 0.90s Estilingue (slingshot)
  const pulledOutPlayer = makePlayer({ x: 132, speedKmh: 320 });
  const rOut = stepSlipstreamAndSlingshot(state, {
    player: pulledOutPlayer,
    traffic: [sedan],
    rival: null,
    nemesis,
    isAccelerating: true,
    isBraking: false,
    dt: 0.05,
  });
  assert.equal(rOut.slipstreamActive, false);
  assert.equal(rOut.slingshotActive, true);
  assert.equal(rOut.slingshotJustTriggered, true);
  assert.ok(rOut.speedBonusRatio >= SLIPSTREAM_BONUS_CAR);
  assert.ok(rOut.slingshotAccelDeltaKmh > 0);
  assert.equal(state.telemetry.slingshots, 1);

  // Slingshot stays active within 0.90s and expires cleanly afterwards
  const rMid = stepSlipstreamAndSlingshot(state, {
    player: pulledOutPlayer,
    traffic: [sedan],
    rival: null,
    nemesis,
    isAccelerating: true,
    isBraking: false,
    dt: 0.5,
  });
  assert.equal(rMid.slingshotActive, true);

  const rExpired = stepSlipstreamAndSlingshot(state, {
    player: pulledOutPlayer,
    traffic: [sedan],
    rival: null,
    nemesis,
    isAccelerating: true,
    isBraking: false,
    dt: SLIPSTREAM_SLINGSHOT_SEC,
  });
  assert.equal(rExpired.slingshotActive, false);
  assert.equal(rExpired.speedBonusRatio, 0);
});

test('Jump flow recharges Nitro proportionally to airtime and awards Pouso Limpo only on clean landing', () => {
  const state = createInitialDrivingFlowState(160, PLAYER_Y);

  // Clean jump ~0.5s airtime
  const air1 = stepJumpFlow(state, {
    airborne: true,
    justLanded: false,
    completedStuntFlip: false,
    crashed: false,
    dt: 0.5,
  });
  assert.equal(air1.airtimeNosDelta, JUMP_AIRTIME_NOS_PER_SEC * 0.5);
  assert.equal(air1.cleanLandingTriggered, false);

  // Landing frame arms short verification window
  const land = stepJumpFlow(state, {
    airborne: false,
    justLanded: true,
    completedStuntFlip: false,
    crashed: false,
    dt: 0.016,
  });
  assert.equal(land.cleanLandingTriggered, false);

  // Survive clean landing window -> Pouso Limpo triggers
  const cleanCheck = stepJumpFlow(state, {
    airborne: false,
    justLanded: false,
    completedStuntFlip: false,
    crashed: false,
    dt: JUMP_CLEAN_LANDING_WINDOW_SEC + 0.01,
  });
  assert.equal(cleanCheck.cleanLandingTriggered, true);
  assert.equal(cleanCheck.landingNosBonus, JUMP_CLEAN_LANDING_NOS_BONUS);
  assert.equal(cleanCheck.landingPoints, JUMP_CLEAN_LANDING_POINTS);
  assert.equal(cleanCheck.showLandingBanner, true);
  assert.equal(state.telemetry.cleanJumps, 1);

  // Contaminated jump (wall scrape on landing instant) must NOT award Pouso Limpo
  stepJumpFlow(state, {
    airborne: true,
    justLanded: false,
    completedStuntFlip: false,
    crashed: false,
    dt: 0.45,
  });
  stepJumpFlow(state, {
    airborne: false,
    justLanded: true,
    completedStuntFlip: false,
    crashed: false,
    dt: 0.016,
  });
  markWallScrapeOrCrash(state, false);
  const dirtyCheck = stepJumpFlow(state, {
    airborne: false,
    justLanded: false,
    completedStuntFlip: false,
    crashed: false,
    dt: JUMP_CLEAN_LANDING_WINDOW_SEC + 0.01,
  });
  assert.equal(dirtyCheck.cleanLandingTriggered, false);
  assert.equal(state.telemetry.cleanJumps, 1);
});

test('RaceTelemetry tracks position, peak Wanted stars, takedowns, and resets cleanly per stage', () => {
  const state = createInitialDrivingFlowState(160, PLAYER_Y, 1);
  const rivalAhead: RivalState = {
    stageId: 1,
    name: 'RIVAL',
    hp: 100,
    maxHp: 100,
    distanceMeters: 2500,
    roadOffsetX: 0,
    targetOffsetX: 0,
    x: 160,
    y: 200,
    width: 22,
    height: 36,
    speedKmh: 260,
    steerAngle: 0,
    nosActive: false,
    nosTimer: 0,
    nosCooldown: 0,
    hitFlashTimer: 0,
    hitCooldown: 0,
    shoveCooldown: 0,
    aiTimer: 0,
    destroyed: false,
  };

  assert.equal(
    computeRacePosition({
      mode: 'time_attack',
      distanceMeters: 100,
      stageTimeSec: 10,
      stageDistanceMeters: 5000,
      rival: null,
      traffic: [],
      playerY: PLAYER_Y,
    }),
    1
  );

  assert.equal(
    computeRacePosition({
      mode: 'takedown',
      distanceMeters: 2000,
      stageTimeSec: 30,
      stageDistanceMeters: 5000,
      rival: rivalAhead,
      traffic: [],
      playerY: PLAYER_Y,
    }),
    2
  );

  // Sync with 4★ peak Wanted, then drop to 2★ -> maxStarsSurvived remains 4
  syncRaceTelemetry(state, {
    mode: 'arcade',
    distanceMeters: 4200,
    stageTimeSec: 40,
    stageDistanceMeters: 6000,
    rival: null,
    traffic: [],
    playerY: PLAYER_Y,
    policeNeutralizedCount: 3,
    currentStarLevel: 4,
    score: 14820.9,
  });
  const snap = syncRaceTelemetry(state, {
    mode: 'arcade',
    distanceMeters: 5000,
    stageTimeSec: 45,
    stageDistanceMeters: 6000,
    rival: null,
    traffic: [],
    playerY: PLAYER_Y,
    policeNeutralizedCount: 3,
    currentStarLevel: 2,
    score: 16200,
  });

  assert.equal(snap.position, 1);
  assert.equal(snap.raceTimeMs, 45000);
  assert.equal(snap.policeTakedowns, 3);
  assert.equal(snap.maxStarsSurvived, 4);
  assert.equal(snap.score, 16200);

  resetDrivingFlowForStage(state, 160, PLAYER_Y, 1, 0);
  assert.equal(state.telemetry.raceTimeMs, 0);
  assert.equal(state.telemetry.cleanNearMisses, 0);
  assert.equal(state.telemetry.extremeNearMisses, 0);
  assert.equal(state.telemetry.slipstreamSeconds, 0);
  assert.equal(state.telemetry.slingshots, 0);
  assert.equal(state.telemetry.cleanJumps, 0);
  assert.equal(state.telemetry.maxStarsSurvived, 1);
});
