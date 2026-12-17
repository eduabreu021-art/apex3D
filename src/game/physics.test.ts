import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCrashFuelPenalty,
  applyFuelCanPickup,
  applyFuelPickup,
  applyNearMissNitroChain,
  applyPlayerHeal,
  checkBridgeJetTrigger,
  computeCentrifugalPush,
  computeDifficultyModifiers,
  computeRpm,
  computeScaledPlayerDamage,
  computeSectorProgression,
  computeStackedFloatingTextY,
  evaluateCampaignStageFinish,
  FLOATING_TEXT_STACK_SPACING_PX,
  getCampaignBalanceConfig,
  getEffectiveRoadBounds,
  getEffectiveRoadBoundsAtWorldY,
  getEffectiveStageDistanceMeters,
  getHpDegradationStage,
  getRoadCenterX,
  getRoadCurveOffset,
  getRoadCurveSlope,
  getRoadLeftEdge,
  getRoadRightEdge,
  getStageCurveAmplitude,
  getVehicleBaseY,
  sortVehiclesByBaseY,
  stepNosState,
  stepPlayerRecoil,
  stepSkidAndSteer,
  stepSpeedAndGear,
} from './physics';
import { mapGamepadToControls } from './gamepad';
import {
  AGGRESSION_SPECIAL_HEAL_HP,
  CAMPAIGN_DISTANCE_MULT,
  CAMPAIGN_NEMESIS_DUEL_SECONDS,
  CAMPAIGN_NEMESIS_KO_HEAL_HP,
  CAMPAIGN_NEMESIS_SCORE_STEAL,
  CAMPAIGN_NEMESIS_STRIKE_DAMAGE,
  CAMPAIGN_REPAIR_HEAL_HP,
  CAMPAIGN_REPAIR_SPAWN_HP_THRESHOLD,
  CAMPAIGN_REPAIR_SPAWN_INTERVAL_METERS,
  CAMPAIGN_SPECIAL_HEAL_HP,
  DAMAGE_CIV_SIDE,
  DAMAGE_NEMESIS_STRIKE,
  DAMAGE_TRUCK_REAR,
  NEMESIS_DUEL_SECONDS,
  NEMESIS_KO_HEAL_HP,
  NITRO_CHAIN_HEAL_HP,
  NOS_NEAR_MISS_CHARGE,
  PLAYER_MAX_HP,
  REPAIR_HEAL_HP,
  REPAIR_SPAWN_HP_THRESHOLD,
  REPAIR_SPAWN_INTERVAL_METERS,
  ROAD_PATTERN_PERIOD,
  SUPER_REPAIR_HEAL_HP,
} from './constants';
import { STAGES } from './stages';
import { PLAYER_Y, ROAD_WIDTH } from './types';

test('LO gear accelerates crisply and caps around 215 km/h', () => {
  let speedKmh = 0;
  for (let i = 0; i < 60; i++) {
    const res = stepSpeedAndGear(
      { speedKmh, gear: 'LO', transmission: 'MANUAL' },
      { accelerate: true, brake: false, shiftJustPressed: false, autoGas: false },
      0.05
    );
    speedKmh = res.speedKmh;
  }
  assert.ok(speedKmh >= 200 && speedKmh <= 215, `Expected ~215 km/h, got ${speedKmh}`);
});

test('HI gear loses torque below 160 km/h and reaches 400 km/h above 160 km/h', () => {
  const lowTorqueStep = stepSpeedAndGear(
    { speedKmh: 100, gear: 'HI', transmission: 'MANUAL' },
    { accelerate: true, brake: false, shiftJustPressed: false, autoGas: false },
    0.5
  );
  const loStep = stepSpeedAndGear(
    { speedKmh: 100, gear: 'LO', transmission: 'MANUAL' },
    { accelerate: true, brake: false, shiftJustPressed: false, autoGas: false },
    0.5
  );
  assert.equal(lowTorqueStep.lowTorque, true);
  assert.ok(lowTorqueStep.speedKmh - 100 < (loStep.speedKmh - 100) * 0.5, 'HI gear below 160 should lug');

  let hiSpeed = 200;
  for (let i = 0; i < 120; i++) {
    hiSpeed = stepSpeedAndGear(
      { speedKmh: hiSpeed, gear: 'HI', transmission: 'MANUAL' },
      { accelerate: true, brake: false, shiftJustPressed: false, autoGas: false },
      0.05,
      { carId: 'interceptor_rs' }
    ).speedKmh;
  }
  assert.equal(Math.round(hiSpeed), 416);

  let apexTop = 200;
  for (let i = 0; i < 120; i++) {
    apexTop = stepSpeedAndGear(
      { speedKmh: apexTop, gear: 'HI', transmission: 'MANUAL' },
      { accelerate: true, brake: false, shiftJustPressed: false, autoGas: false },
      0.05,
      { carId: 'apex_gt96' }
    ).speedKmh;
  }
  assert.equal(Math.round(apexTop), 404);
});

test('NOS activates at >= 25% and pushes car past 400 km/h up to 465 km/h', () => {
  const cantStart = stepNosState(20, false, true, false, 0.05);
  assert.equal(cantStart.nosActive, false);

  const started = stepNosState(60, false, true, false, 0.05);
  assert.equal(started.nosActive, true);
  assert.equal(started.justActivated, true);

  let speed = 390;
  for (let i = 0; i < 25; i++) {
    speed = stepSpeedAndGear(
      { speedKmh: speed, gear: 'HI', transmission: 'MANUAL', nosActive: true },
      { accelerate: true, brake: false, shiftJustPressed: false, autoGas: false },
      0.05
    ).speedKmh;
  }
  assert.ok(speed > 440 && speed <= 475, `Expected NOS overspeed > 440, got ${speed}`);
});

test('RPM drops when shifting from LO to HI at 200 km/h', () => {
  const loRpm = computeRpm(200, 'LO');
  const hiRpm = computeRpm(200, 'HI');
  assert.ok(hiRpm < loRpm - 0.2, `Expected RPM drop on upshift: LO=${loRpm}, HI=${hiRpm}`);
});

test('AUTO transmission shifts up near 195 km/h and down below 152 km/h', () => {
  const up = stepSpeedAndGear(
    { speedKmh: 196, gear: 'LO', transmission: 'AUTO' },
    { accelerate: true, brake: false, shiftJustPressed: false, autoGas: false },
    0.05
  );
  assert.equal(up.gear, 'HI');
  assert.equal(up.shiftedTo, 'HI');

  const down = stepSpeedAndGear(
    { speedKmh: 150, gear: 'HI', transmission: 'AUTO' },
    { accelerate: false, brake: true, shiftJustPressed: false, autoGas: false },
    0.05
  );
  assert.equal(down.gear, 'LO');
  assert.equal(down.shiftedTo, 'LO');
});

test('Responsive counter-steer recovers within ~0.38s; expiring skid stabilizes without fatal crash', () => {
  let skidDir: -1 | 0 | 1 = 1;
  let skidTimer = 0.95;
  let skidRecoveryProgress = 0;
  let recovered = false;
  let steps = 0;

  for (let i = 0; i < 10; i++) {
    steps++;
    const res = stepSkidAndSteer(
      { skidDir, skidTimer, skidRecoveryProgress, speedKmh: 240 },
      { left: true, right: false },
      0.05
    );
    skidDir = res.skidDir;
    skidTimer = res.skidTimer;
    skidRecoveryProgress = res.skidRecoveryProgress;
    if (res.recovered) {
      recovered = true;
      break;
    }
  }
  assert.equal(recovered, true);
  assert.ok(steps <= 8);

  let anyCrash = false;
  skidDir = -1;
  skidTimer = 0.2;
  skidRecoveryProgress = 0;
  for (let i = 0; i < 10; i++) {
    const res = stepSkidAndSteer(
      { skidDir, skidTimer, skidRecoveryProgress, speedKmh: 240 },
      { left: false, right: false },
      0.05
    );
    skidDir = res.skidDir;
    skidTimer = res.skidTimer;
    skidRecoveryProgress = res.skidRecoveryProgress;
    if (res.failedToCrash) {
      anyCrash = true;
    }
  }
  assert.equal(anyCrash, false);
  assert.equal(skidDir, 0);
});

test('Mirror mode inverts horizontal road curves and Stage 2/3 widen road', () => {
  const normalOffset = getRoadCurveOffset(3, 0.12, false);
  const mirrorOffset = getRoadCurveOffset(3, 0.12, true);
  assert.ok(Math.abs(normalOffset) > 5);
  assert.equal(mirrorOffset, -normalOffset);

  const portBounds = getEffectiveRoadBounds(2, 0.5, false);
  assert.ok(portBounds.right - portBounds.left > ROAD_WIDTH, 'Zona Portuária should have wide asphalt');

  const coastBounds = getEffectiveRoadBounds(3, 0.12, false);
  assert.ok(coastBounds.right - coastBounds.left > ROAD_WIDTH, 'Costa do Pacífico should widen on curves');

  const leftEdge = getRoadLeftEdge(coastBounds, 22);
  const rightEdge = getRoadRightEdge(coastBounds, 22);
  assert.ok(leftEdge > coastBounds.left);
  assert.ok(rightEdge < coastBounds.right);
});

test('Dual difficulty system scales Gradual across 8 stages and fixes Easy/Medium/Hard', () => {
  const easy = computeDifficultyModifiers('standard', 'easy', 0);
  const hard = computeDifficultyModifiers('standard', 'hard', 0);
  assert.ok(hard.spawnIntervalScale < easy.spawnIntervalScale);
  assert.ok(hard.fuelDrainScale > easy.fuelDrainScale);

  const gradStart = computeDifficultyModifiers('gradual', 'medium', 0);
  const gradLate = computeDifficultyModifiers('gradual', 'medium', 75000);
  assert.ok(gradLate.spawnIntervalScale < gradStart.spawnIntervalScale);
  assert.ok(gradLate.maxTrafficDelta > gradStart.maxTrafficDelta);
});

test('Fuel helpers return consistent values', () => {
  assert.equal(applyFuelPickup(60), 100);
  assert.equal(applyFuelCanPickup(60), 100);
  assert.equal(applyCrashFuelPenalty(50), 100);
});

test('Stage 1 bridge secret jet triggers only above threshold on the bridge once', () => {
  const jet = { active: false, x: 0, y: 0, triggeredThisStage: false };
  assert.equal(checkBridgeJetTrigger(1, 0.5, 220, jet), false);
  assert.equal(checkBridgeJetTrigger(1, 0.5, 365, jet), true);
  jet.triggeredThisStage = true;
  assert.equal(checkBridgeJetTrigger(1, 0.52, 390, jet), false);
});

test('NOS speed never amplifies lateral skid drift and original playable cars apply distinct physics', () => {
  const skidNormal = stepSkidAndSteer(
    { skidDir: 1, skidTimer: 0.9, skidRecoveryProgress: 0, speedKmh: 260 },
    { left: false, right: false },
    0.05,
    'interceptor_rs'
  );
  const skidNos = stepSkidAndSteer(
    { skidDir: 1, skidTimer: 0.9, skidRecoveryProgress: 0, speedKmh: 475 },
    { left: false, right: false },
    0.05,
    'interceptor_rs'
  );
  assert.equal(skidNos.lateralVelocity, skidNormal.lateralVelocity);

  const apexNos = stepNosState(80, true, false, false, 1.0, 'apex_gt96');
  const interceptorNos = stepNosState(80, true, false, false, 1.0, 'interceptor_rs');
  assert.ok(interceptorNos.nos > apexNos.nos, 'Interceptor RS should retain more NOS after 1s');

  const cobraSteer = stepSkidAndSteer(
    { skidDir: 0, skidTimer: 0, skidRecoveryProgress: 0, speedKmh: 280 },
    { left: false, right: true },
    0.05,
    'cobra_s200'
  );
  const ironcladSteer = stepSkidAndSteer(
    { skidDir: 0, skidTimer: 0, skidRecoveryProgress: 0, speedKmh: 280 },
    { left: false, right: true },
    0.05,
    'ironclad_4x4'
  );
  assert.ok(cobraSteer.lateralVelocity > ironcladSteer.lateralVelocity);

  const apexRec = stepSkidAndSteer(
    { skidDir: 1, skidTimer: 0.9, skidRecoveryProgress: 0, speedKmh: 250 },
    { left: true, right: false },
    0.1,
    'apex_gt96'
  );
  const ironcladRec = stepSkidAndSteer(
    { skidDir: 1, skidTimer: 0.9, skidRecoveryProgress: 0, speedKmh: 250 },
    { left: true, right: false },
    0.1,
    'ironclad_4x4'
  );
  assert.ok(apexRec.skidRecoveryProgress > ironcladRec.skidRecoveryProgress);

  const lmpShift = stepSpeedAndGear(
    { speedKmh: 185, gear: 'LO', transmission: 'MANUAL' },
    { accelerate: true, brake: false, shiftJustPressed: true, autoGas: false },
    0.016,
    { carId: 'phantom_lmp' }
  );
  const heavyShift = stepSpeedAndGear(
    { speedKmh: 185, gear: 'LO', transmission: 'MANUAL' },
    { accelerate: true, brake: false, shiftJustPressed: true, autoGas: false },
    0.016,
    { carId: 'ironclad_4x4' }
  );
  assert.ok(lmpShift.speedKmh > heavyShift.speedKmh);
});

test('ROAD_PATTERN_PERIOD cleanly divides all scrolling road/prop periods for zero-jump sync', () => {
  assert.equal(ROAD_PATTERN_PERIOD % 16, 0);
  assert.equal(ROAD_PATTERN_PERIOD % 24, 0);
  assert.equal(ROAD_PATTERN_PERIOD % 32, 0);
  assert.equal(ROAD_PATTERN_PERIOD % 48, 0);
  assert.equal(ROAD_PATTERN_PERIOD % 64, 0);
  assert.equal(ROAD_PATTERN_PERIOD % 96, 0);
});

test('mapGamepadToControls maps GameSir Galileo / standard gamepad buttons and sticks accurately', () => {
  const disconnected = mapGamepadToControls(null);
  assert.equal(disconnected.connected, false);
  assert.equal(disconnected.accelerate, false);

  const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  buttons[7] = { pressed: true, value: 0.9 }; // R2 accelerate
  buttons[2] = { pressed: true, value: 1 }; // X gear shift
  buttons[5] = { pressed: true, value: 1 }; // R1 nitro
  buttons[9] = { pressed: true, value: 1 }; // Start pause/confirm

  const pad = mapGamepadToControls({
    connected: true,
    axes: [-0.8, 0, 0, 0],
    buttons,
  });
  assert.equal(pad.connected, true);
  assert.equal(pad.left, true);
  assert.equal(pad.right, false);
  assert.equal(pad.accelerate, true);
  assert.equal(pad.brake, false);
  assert.equal(pad.shift, true);
  assert.equal(pad.nitro, true);
  assert.equal(pad.pause, true);
  assert.equal(pad.confirm, true);

  const dpadBtns = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  dpadBtns[15] = { pressed: true, value: 1 };
  dpadBtns[6] = { pressed: false, value: 0.65 };
  const pad2 = mapGamepadToControls({
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: dpadBtns,
  });
  assert.equal(pad2.right, true);
  assert.equal(pad2.brake, true);
});

test('getRoadCenterX(worldY) produces continuous Road Fighter diagonal curves & S-chicanes, mirrors cleanly, and triggers centrifugal push >300 km/h', () => {
  assert.equal(getRoadCenterX(150, 1, false), 160);

  const rightApex = getRoadCenterX(780, 3, false);
  const leftApex = getRoadCenterX(1460, 3, false);
  const chicaneLeft = getRoadCenterX(2660, 3, false);
  const chicaneRight = getRoadCenterX(3040, 3, false);
  assert.ok(rightApex > 184, `Expected strong right curve apex > 184, got ${rightApex}`);
  assert.ok(leftApex < 136, `Expected strong left curve apex < 136, got ${leftApex}`);
  assert.ok(chicaneLeft < 142 && chicaneRight > 178, 'Expected distinct S-chicane left -> right swing');

  assert.equal(getRoadCenterX(780, 3, true) - 160, -(rightApex - 160));

  let maxSliceDelta = 0;
  for (let wy = 0; wy < 3600; wy += 4) {
    const delta = Math.abs(getRoadCenterX(wy + 4, 3, false) - getRoadCenterX(wy, 3, false));
    if (delta > maxSliceDelta) maxSliceDelta = delta;
  }
  assert.ok(maxSliceDelta <= 2.2, `Expected smooth 4px slice step <= 2.2px, got ${maxSliceDelta}`);

  const rightTurnSlope = getRoadCurveSlope(500, 3, false);
  const leftTurnSlope = getRoadCurveSlope(1120, 3, false);
  assert.ok(rightTurnSlope > 0.08, `Expected positive slope entering right curve, got ${rightTurnSlope}`);
  assert.ok(leftTurnSlope < -0.08, `Expected negative slope entering left curve, got ${leftTurnSlope}`);
  assert.equal(computeCentrifugalPush(295, rightTurnSlope), 0);

  const pushRightTurn = computeCentrifugalPush(420, rightTurnSlope);
  const pushLeftTurn = computeCentrifugalPush(420, leftTurnSlope);
  assert.ok(pushRightTurn < -10, `Right bend >300 km/h should push left (outside), got ${pushRightTurn}`);
  assert.ok(pushLeftTurn > 10, `Left bend >300 km/h should push right (outside), got ${pushLeftTurn}`);

  const bRight = getEffectiveRoadBoundsAtWorldY(3, 780, 0.3, false);
  assert.equal(Math.round(bRight.center), Math.round(rightApex));
  assert.ok(bRight.right - bRight.left > ROAD_WIDTH);
});

test('Sector progression (1 -> 2 -> 3 -> 4+) scales speed and curves cleanly', () => {
  const s1 = computeSectorProgression(1);
  const s2 = computeSectorProgression(2);
  const s3 = computeSectorProgression(3);
  const s4 = computeSectorProgression(4);

  assert.equal(s1.trafficSpeedScale, 1.0);
  assert.equal(s2.trafficSpeedScale, 1.12);
  assert.ok(s3.trafficSpeedScale > s2.trafficSpeedScale);
  assert.ok(s4.trafficSpeedScale > s3.trafficSpeedScale);

  assert.equal(s1.truckOvertakeChance, 0);
  assert.equal(s2.truckOvertakeChance, 0.35);
  assert.ok(s2.blueLaneChangeChance > s1.blueLaneChangeChance);
  assert.ok(s3.convoyChance > s2.convoyChance);
  assert.ok(s4.obstacleChanceScale > s3.obstacleChanceScale);

  assert.ok(getStageCurveAmplitude(3, 3) > getStageCurveAmplitude(1, 1));
  assert.equal(getRoadCenterX(2180, 1, false, undefined, 1), 160);
  assert.notEqual(getRoadCenterX(2180, 3, false, undefined, 3), 160);
});

test('Floating text stacking maintains 22px vertical spacing and avoids counter-steer reserved zone', () => {
  assert.equal(FLOATING_TEXT_STACK_SPACING_PX, 22);
  const active = [{ x: 160, y: 344 }];
  const stackedY = computeStackedFloatingTextY(344, 160, active, 130);
  assert.ok(Math.abs(stackedY - 344) >= 22, `Expected >=22px spacing, got ${stackedY}`);

  const topActive = [{ x: 160, y: 130 }];
  const topStacked = computeStackedFloatingTextY(130, 160, topActive, 130);
  assert.ok(topStacked >= 152, `Expected downward 22px stagger near top boundary, got ${topStacked}`);

  const avoided = computeStackedFloatingTextY(PLAYER_Y - 45, 160, [], 130, {
    y: PLAYER_Y - 45,
    clearance: 22,
  });
  assert.ok(Math.abs(avoided - (PLAYER_Y - 45)) >= 22);
});

test('stepPlayerRecoil moves player smoothly and clears when timer expires', () => {
  const recStep = stepPlayerRecoil({ recoilVx: 120, recoilTimer: 0.16 }, 0.05);
  assert.ok(Math.abs(recStep.lateralStepPx) > 3);
  const recEnd = stepPlayerRecoil({ recoilVx: recStep.recoilVx, recoilTimer: 0.02 }, 0.05);
  assert.equal(recEnd.recoilTimer, 0);
  assert.equal(recEnd.recoilVx, 0);
});

test('Difficulty damage scaling applies 0.75x/1.0x/1.25x multipliers cleanly', () => {
  assert.equal(PLAYER_MAX_HP, 200);
  assert.equal(computeScaledPlayerDamage(DAMAGE_TRUCK_REAR, 'standard', 'easy'), 26);
  assert.equal(computeScaledPlayerDamage(DAMAGE_TRUCK_REAR, 'standard', 'medium'), 35);
  assert.equal(computeScaledPlayerDamage(DAMAGE_TRUCK_REAR, 'gradual', 'medium'), 35);
  assert.equal(computeScaledPlayerDamage(DAMAGE_TRUCK_REAR, 'standard', 'hard'), 44);
  assert.equal(computeScaledPlayerDamage(DAMAGE_CIV_SIDE, 'standard', 'easy'), 5);
  assert.equal(computeScaledPlayerDamage(DAMAGE_CIV_SIDE, 'standard', 'hard'), 9);
});

test('Near-Miss Nitro Chaining adds +25% NOS even while active and escalates NITRO CHAIN x2/x3 bonus points', () => {
  assert.equal(NOS_NEAR_MISS_CHARGE, 25);

  const inactive = applyNearMissNitroChain(40, false, 0, 1);
  assert.equal(inactive.nos, 65);
  assert.equal(inactive.chainCount, 0);
  assert.equal(inactive.points, 250);
  assert.equal(inactive.label, 'FINA! +NOS');
  assert.equal(inactive.isChain, false);
  assert.equal(inactive.healHp, 0);

  const chain1 = applyNearMissNitroChain(50, true, 0, 1);
  assert.equal(chain1.nos, 75);
  assert.equal(chain1.chainCount, 2);
  assert.equal(chain1.points, 500);
  assert.equal(chain1.label, 'NITRO CHAIN x2! +NOS');
  assert.equal(chain1.isChain, true);
  assert.equal(chain1.healHp, 0);

  const chain2 = applyNearMissNitroChain(85, true, chain1.chainCount, 1);
  assert.equal(chain2.nos, 100);
  assert.equal(chain2.chainCount, 3);
  assert.equal(chain2.points, 750);
  assert.equal(chain2.label, `NITRO CHAIN x3! +${NITRO_CHAIN_HEAL_HP} HP`);
  assert.equal(chain2.healHp, 6);
});

test('Progressive HP visual degradation covers clean (100-60%), steam (59-35%), smoke (34-15%), and fire (<15%)', () => {
  assert.equal(getHpDegradationStage(200, 200), 'clean');
  assert.equal(getHpDegradationStage(120, 200), 'clean');
  assert.equal(getHpDegradationStage(118, 200), 'steam');
  assert.equal(getHpDegradationStage(70, 200), 'steam');
  assert.equal(getHpDegradationStage(68, 200), 'smoke');
  assert.equal(getHpDegradationStage(30, 200), 'smoke');
  assert.equal(getHpDegradationStage(28, 200), 'fire');
  assert.equal(getHpDegradationStage(5, 200), 'fire');
});

test('applyPlayerHeal clamps healing cleanly to PLAYER_MAX_HP (200 HP)', () => {
  const regularHeal = applyPlayerHeal(120, PLAYER_MAX_HP, REPAIR_HEAL_HP);
  assert.equal(regularHeal.hp, 165);
  assert.equal(regularHeal.healed, 45);

  const cappedHeal = applyPlayerHeal(165, PLAYER_MAX_HP, SUPER_REPAIR_HEAL_HP);
  assert.equal(cappedHeal.hp, 200);
  assert.equal(cappedHeal.healed, 35);

  const largeHeal = applyPlayerHeal(90, PLAYER_MAX_HP, NEMESIS_KO_HEAL_HP);
  assert.equal(largeHeal.hp, 165);
  assert.equal(largeHeal.healed, 75);
});

test('Campaign rebalancing extends all 17 sector distances by +35% only in arcade mode', () => {
  for (const stageId of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17] as const) {
    const base = STAGES[stageId].distanceMeters;
    assert.equal(
      getEffectiveStageDistanceMeters(stageId, 'arcade'),
      Math.round(base * CAMPAIGN_DISTANCE_MULT)
    );
    assert.equal(getEffectiveStageDistanceMeters(stageId, 'takedown'), base);
    assert.equal(getEffectiveStageDistanceMeters(stageId, 'endless'), base);
  }
});

test('Campaign finish enforces real race position (1º) on pack tracks and target time on escape tracks', () => {
  assert.equal(
    evaluateCampaignStageFinish({
      mode: 'arcade',
      stageId: 1,
      hp: 140,
      position: 2,
      raceTimeMs: 120000,
    }),
    'position_missed'
  );
  assert.equal(
    evaluateCampaignStageFinish({
      mode: 'arcade',
      stageId: 1,
      hp: 140,
      position: 1,
      raceTimeMs: 145000,
    }),
    'pass'
  );

  assert.equal(
    evaluateCampaignStageFinish({
      mode: 'arcade',
      stageId: 3,
      hp: 140,
      position: 4,
      raceTimeMs: 141000,
    }),
    'time_missed'
  );
  assert.equal(
    evaluateCampaignStageFinish({
      mode: 'arcade',
      stageId: 3,
      hp: 140,
      position: 3,
      raceTimeMs: 139500,
    }),
    'pass'
  );

  assert.equal(
    evaluateCampaignStageFinish({
      mode: 'arcade',
      stageId: 1,
      hp: 0,
      position: 1,
      raceTimeMs: 110000,
    }),
    'wrecked'
  );
  assert.equal(
    evaluateCampaignStageFinish({
      mode: 'takedown',
      stageId: 1,
      hp: 80,
      position: 5,
      raceTimeMs: 190000,
    }),
    'pass'
  );
});

test('Campaign balance config thresholds are stricter only in arcade mode', () => {
  const arcadeCfg = getCampaignBalanceConfig('arcade');
  assert.equal(arcadeCfg.specialHealHp, CAMPAIGN_SPECIAL_HEAL_HP);
  assert.equal(arcadeCfg.nemesisKoHealHp, CAMPAIGN_NEMESIS_KO_HEAL_HP);
  assert.equal(arcadeCfg.repairHealHp, CAMPAIGN_REPAIR_HEAL_HP);
  assert.equal(arcadeCfg.repairIntervalMeters, CAMPAIGN_REPAIR_SPAWN_INTERVAL_METERS);
  assert.equal(arcadeCfg.repairHpThreshold, CAMPAIGN_REPAIR_SPAWN_HP_THRESHOLD);
  assert.equal(arcadeCfg.nemesisDuelSeconds, CAMPAIGN_NEMESIS_DUEL_SECONDS);
  assert.equal(arcadeCfg.nemesisStrikeDamage, CAMPAIGN_NEMESIS_STRIKE_DAMAGE);
  assert.equal(arcadeCfg.nemesisScoreSteal, CAMPAIGN_NEMESIS_SCORE_STEAL);

  const takedownCfg = getCampaignBalanceConfig('takedown');
  assert.equal(takedownCfg.specialHealHp, AGGRESSION_SPECIAL_HEAL_HP);
  assert.equal(takedownCfg.nemesisKoHealHp, NEMESIS_KO_HEAL_HP);
  assert.equal(takedownCfg.repairHealHp, REPAIR_HEAL_HP);
  assert.equal(takedownCfg.repairIntervalMeters, REPAIR_SPAWN_INTERVAL_METERS);
  assert.equal(takedownCfg.repairHpThreshold, REPAIR_SPAWN_HP_THRESHOLD);
  assert.equal(takedownCfg.nemesisDuelSeconds, NEMESIS_DUEL_SECONDS);
  assert.equal(takedownCfg.nemesisStrikeDamage, DAMAGE_NEMESIS_STRIKE);
  assert.equal(takedownCfg.nemesisScoreSteal, 0);
});

test('Vehicle Z-order sorts entities cleanly by vertical base Y', () => {
  const itemA = { id: 101, kind: 'a', y: 180, height: 36 };
  const itemB = { id: 102, kind: 'b', y: 174, height: 64 };
  const playerCar = { id: 103, kind: 'player', y: 418, height: 40 };
  const itemC = { id: 104, kind: 'c', y: 426, height: 36 };

  assert.equal(getVehicleBaseY(itemA), 198);
  assert.equal(getVehicleBaseY(itemB), 206);
  assert.equal(getVehicleBaseY(playerCar), 438);
  assert.equal(getVehicleBaseY(itemC), 444);

  const sorted = sortVehiclesByBaseY([itemC, playerCar, itemB, itemA]);
  assert.deepEqual(
    sorted.map((v) => v.id),
    [101, 102, 103, 104]
  );
});
