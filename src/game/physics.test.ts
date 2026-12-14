import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCrashFuelPenalty,
  applyFuelCanPickup,
  applyFuelPickup,
  applyNearMissNitroChain,
  applyOilSlickEffect,
  applyPinballCivilianImpact,
  applyPlayerHeal,
  canSpawnInLane,
  canSpawnPolice,
  checkBridgeJetTrigger,
  checkNearMiss,
  classifyTakedownFlavor,
  computeCentrifugalPush,
  computeDifficultyModifiers,
  computeRpm,
  computeScaledPlayerDamage,
  computeSectorProgression,
  computeStackedFloatingTextY,
  computeTrafficRelSpeedPx,
  computeWantedLevel,
  computeWantedModifiers,
  countActivePolice,
  createInitialNemesisState,
  createRivalForStage,
  evaluateCampaignStageFinish,
  evaluateTakedownOutcome,
  findCleanNemesisSpawnOffset,
  findFreeFuelCanLaneOffset,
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
  isNearActiveRoadblock,
  isSpawnClearOfTraffic,
  laneToRoadOffset,
  laneToX,
  PICKUP_OIL_VERTICAL_CLEARANCE_PX,
  pickConvoyCompanionSlot,
  resolveCarCollision,
  resolveHazardCollision,
  resolvePoliceCollision,
  resolveRivalCollision,
  resolveRivalEnvironmentImpact,
  resolveTrafficInteractions,
  separatePlayerVsNemesis,
  separatePlayerVsPolice,
  separatePlayerVsRival,
  separatePlayerVsTraffic,
  shouldSpawnRegularRepair,
  shouldSpawnSuperRepair,
  sortVehiclesByBaseY,
  stepDoorGrinding,
  stepMagneticRepairPickup,
  stepNemesisState,
  stepNosState,
  stepOilSlip,
  stepPlayerRecoil,
  stepRivalBoss,
  stepSkidAndSteer,
  stepSpeedAndGear,
  stepTrafficCar,
} from './physics';
import { mapGamepadToControls } from './gamepad';
import {
  AGGRESSION_SPECIAL_HEAL_HP,
  BLUE_CAR_LANE_GLIDE_DURATION_SEC,
  BLUE_CAR_SIGNAL_DURATION_SEC,
  CAMPAIGN_DISTANCE_MULT,
  CAMPAIGN_NEMESIS_DUEL_SECONDS,
  CAMPAIGN_NEMESIS_KO_HEAL_HP,
  CAMPAIGN_NEMESIS_SCORE_STEAL,
  CAMPAIGN_NEMESIS_STRIKE_DAMAGE,
  CAMPAIGN_REPAIR_HEAL_HP,
  CAMPAIGN_REPAIR_SPAWN_HP_THRESHOLD,
  CAMPAIGN_REPAIR_SPAWN_INTERVAL_METERS,
  CAMPAIGN_SPECIAL_HEAL_HP,
  DAMAGE_CIV_REAR,
  DAMAGE_CIV_SIDE,
  DAMAGE_NEMESIS_STRIKE,
  DAMAGE_POLICE_RAM,
  DAMAGE_RIVAL_CLASH,
  DAMAGE_TRUCK_REAR,
  DAMAGE_TRUCK_SIDE,
  FINISH_LINE_VICTORY_BONUS_POINTS,
  MAX_ACTIVE_POLICE_ON_SCREEN,
  NEMESIS_DUEL_SECONDS,
  NEMESIS_KO_HEAL_HP,
  NITRO_CHAIN_HEAL_HP,
  NOS_NEAR_MISS_CHARGE,
  PLAYER_MAX_HP,
  PLAYER_TAKEDOWN_MAX_HP,
  REPAIR_HEAL_HP,
  REPAIR_MAGNET_MARGIN_PX,
  REPAIR_SPAWN_HP_THRESHOLD,
  REPAIR_SPAWN_INTERVAL_METERS,
  RIVAL_DOOR_BANG_COOLDOWN_SEC,
  RIVAL_TAKEDOWN_BONUS_POINTS,
  ROAD_PATTERN_PERIOD,
  SUPER_REPAIR_HEAL_HP,
  SUPER_REPAIR_INVULN_SEC,
  SUPER_REPAIR_MAX_PER_RACE,
  SUPER_REPAIR_SPAWN_HP_THRESHOLD,
  TRUCK_LANE_GLIDE_DURATION_SEC,
  TRUCK_OVERTAKE_RATIO,
  TRUCK_SIGNAL_DURATION_SEC,
} from './constants';
import { RIVAL_BOSSES, STAGES } from './stages';
import { PLAYER_Y, ROAD_WIDTH, RoadHazard, TrafficCar } from './types';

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

test('Near miss (Fina) detects close pass at high speed without collision', () => {
  const car: TrafficCar = {
    id: 10,
    kind: 'yellow',
    x: laneToX(1),
    roadOffsetX: laneToRoadOffset(1),
    y: PLAYER_Y + 4,
    width: 22,
    height: 36,
    lane: 1,
    targetLane: 1,
    speedKmh: 130,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
  };

  assert.equal(
    checkNearMiss({ x: car.x + 25, y: PLAYER_Y, speedKmh: 260, crashTimer: 0 }, car),
    true
  );
  assert.equal(
    checkNearMiss({ x: car.x + 60, y: PLAYER_Y, speedKmh: 260, crashTimer: 0 }, car),
    false
  );
});

test('Police cruiser activates pursuit and accelerates when player > 320 km/h', () => {
  const cop: TrafficCar = {
    id: 11,
    kind: 'police',
    x: laneToX(0),
    roadOffsetX: laneToRoadOffset(0),
    y: PLAYER_Y - 120,
    width: 22,
    height: 36,
    lane: 0,
    targetLane: 0,
    speedKmh: 175,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
  };

  stepTrafficCar(cop, laneToX(2), PLAYER_Y, 340, 0.25);
  assert.equal(cop.pursuitActive, true);
  assert.ok(cop.speedKmh > 200, 'Police cruiser should accelerate in pursuit');
  assert.ok(cop.roadOffsetX > laneToRoadOffset(0), 'Police cruiser should move toward player lane');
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

test('Fuel car (+25%), fuel can (+25%), and crash (-10% scaled by car armor) calculations', () => {
  assert.equal(applyFuelPickup(60), 85);
  assert.equal(applyFuelCanPickup(60), 85);
  assert.equal(applyCrashFuelPenalty(50), 40);
  assert.equal(applyCrashFuelPenalty(50, 'ironclad_4x4'), 43);
  assert.equal(applyCrashFuelPenalty(50, 'cobra_s200'), 38);
});

test('Stage 1 bridge secret jet triggers only above 360 km/h on the bridge once', () => {
  const jet = { active: false, x: 0, y: 0, triggeredThisStage: false };
  assert.equal(checkBridgeJetTrigger(1, 0.5, 355, jet), false);
  assert.equal(checkBridgeJetTrigger(1, 0.5, 365, jet), true);
  jet.triggeredThisStage = true;
  assert.equal(checkBridgeJetTrigger(1, 0.52, 390, jet), false);
});

test('Blue car signals amber blinker before moving toward player lane', () => {
  const blueCar: TrafficCar = {
    id: 1,
    kind: 'blue',
    x: laneToX(0),
    roadOffsetX: laneToRoadOffset(0),
    y: PLAYER_Y - 210,
    width: 22,
    height: 36,
    lane: 0,
    targetLane: 0,
    speedKmh: 150,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: false,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
  };

  stepTrafficCar(blueCar, laneToX(2), PLAYER_Y, 200, 0.05);
  assert.equal(blueCar.signalDir, 1);
  assert.equal(blueCar.changingLane, false);

  for (let i = 0; i < 16; i++) {
    stepTrafficCar(blueCar, laneToX(2), PLAYER_Y, 200, 0.05);
  }
  assert.equal(blueCar.changingLane, true);
});

test('Fuel car collision gives fuel_pickup and never crashes player', () => {
  const fuelCar: TrafficCar = {
    id: 2,
    kind: 'fuel_car',
    x: laneToX(1),
    roadOffsetX: laneToRoadOffset(1),
    y: PLAYER_Y,
    width: 22,
    height: 36,
    lane: 1,
    targetLane: 1,
    speedKmh: 145,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: false,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
  };
  const outcome = resolveCarCollision({ x: laneToX(1), y: PLAYER_Y, invulnTimer: 0, crashTimer: 0 }, fuelCar);
  assert.equal(outcome.outcome, 'fuel_pickup');
});

test('Infinito (Fuga) Wanted Level scales from 1 to 5 stars and intensifies police pursuit', () => {
  assert.equal(computeWantedLevel(0), 1);
  assert.equal(computeWantedLevel(5000), 2);
  assert.equal(computeWantedLevel(11000), 3);
  assert.equal(computeWantedLevel(18000), 4);
  assert.equal(computeWantedLevel(26000), 5);

  const w1 = computeWantedModifiers(1);
  const w5 = computeWantedModifiers(5);
  assert.ok(w5.policeChance > w1.policeChance * 2);
  assert.ok(w5.policeMaxSpeedKmh > w1.policeMaxSpeedKmh);
  assert.ok(w5.policePursuitThresholdKmh < w1.policePursuitThresholdKmh);
});

test('Takedown Rival Boss scales by stage, activates NOS when challenged, and takes side/rear takedown damage', () => {
  const rival1 = createRivalForStage(1, 95, PLAYER_Y);
  const rival8 = createRivalForStage(8, 95, PLAYER_Y);
  assert.ok(rival8.maxHp > rival1.maxHp, 'Stage 8 rival should have higher HP');
  assert.ok(rival8.speedKmh > rival1.speedKmh, 'Stage 8 rival should be faster');

  // Rival activates Counter-Nitro after 0.4s reaction delay when player fires Nitro
  rival1.nosCooldown = 0;
  rival1.distanceMeters = 200;
  stepRivalBoss(rival1, 190, rival1.x, PLAYER_Y, 380, [], 9400, false, 0.2, undefined, 'HI', true);
  assert.equal(rival1.nosActive, false);
  stepRivalBoss(rival1, 190, rival1.x, PLAYER_Y, 380, [], 9400, false, 0.25, undefined, 'HI', true);
  assert.equal(rival1.nosActive, true);

  // Side slam deals HP damage and triggers player counter-steer skid
  const sideHit = resolveRivalCollision(
    { x: rival1.x + 12, y: rival1.y, speedKmh: 340, nosActive: false, crashTimer: 0 },
    { ...rival1, nosActive: false }
  );
  assert.equal(sideHit.outcome, 'side_slam');
  assert.ok(sideHit.damage >= 16);
  assert.notEqual(sideHit.playerSkidDir, 0);

  // Rear ram with NOS deals boosted damage
  const rearRam = resolveRivalCollision(
    { x: rival1.x, y: rival1.y + 20, speedKmh: 410, nosActive: true, crashTimer: 0 },
    rival1
  );
  assert.equal(rearRam.outcome, 'rear_ram');
  assert.ok(rearRam.damage >= 28);
});

test('Blue car signals amber blinker for 0.45s, glides 0.55s across lane, and finishes even in HI >400 km/h', () => {
  const mods = computeDifficultyModifiers('standard', 'medium', 0);
  assert.equal(mods.blueSignalDuration, 0.45);
  const glideDuration = 48 / mods.blueLaneSpeed;
  assert.ok(glideDuration >= 0.5 && glideDuration <= 0.6, `Expected ~0.55s lane glide, got ${glideDuration.toFixed(2)}s`);

  // Blue car close to player (y > 165 & dy <= 145) must NOT start changing lane
  const closeBlue: TrafficCar = {
    id: 21,
    kind: 'blue',
    x: laneToX(0),
    roadOffsetX: laneToRoadOffset(0),
    y: PLAYER_Y - 120,
    width: 22,
    height: 36,
    lane: 0,
    targetLane: 0,
    speedKmh: 150,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: false,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
  };
  stepTrafficCar(closeBlue, laneToX(2), PLAYER_Y, 200, 0.1, undefined, mods);
  assert.equal(closeBlue.signalDir, 0);
  assert.equal(closeBlue.changingLane, false);
});

test('canSpawnInLane never blocks all 4 lanes simultaneously and high-speed visibility >= 1.3s at 465 km/h', () => {
  const occupied: Pick<TrafficCar, 'y' | 'lane' | 'targetLane' | 'roadOffsetX'>[] = [
    { y: -40, lane: 0, targetLane: 0, roadOffsetX: laneToRoadOffset(0) },
    { y: -45, lane: 1, targetLane: 1, roadOffsetX: laneToRoadOffset(1) },
    { y: -35, lane: 2, targetLane: 2, roadOffsetX: laneToRoadOffset(2) },
  ];
  assert.equal(canSpawnInLane(occupied, -42, 3, laneToRoadOffset(3)), false);

  const relPxPerSec = computeTrafficRelSpeedPx(465, 115);
  const visibilitySec = 378 / relPxPerSec; // canvas height 480 - bottom margin 102 = 378px
  assert.ok(visibilitySec >= 1.3, `Expected >= 1.3s reaction time at 465 km/h, got ${visibilitySec.toFixed(2)}s`);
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

  // Interceptor RS has +25% longer NOS duration than Apex GT-96
  const apexNos = stepNosState(80, true, false, false, 1.0, 'apex_gt96');
  const interceptorNos = stepNosState(80, true, false, false, 1.0, 'interceptor_rs');
  assert.ok(interceptorNos.nos > apexNos.nos, 'Interceptor RS should retain more NOS after 1s');

  // Ironclad 4x4 deals significantly higher Takedown boss damage vs Apex GT-96
  const rival = createRivalForStage(1, 5, PLAYER_Y);
  const apexHit = resolveRivalCollision(
    { x: rival.x, y: rival.y + 18, speedKmh: 360, nosActive: false, crashTimer: 0 },
    rival,
    'apex_gt96'
  );
  const ironcladHit = resolveRivalCollision(
    { x: rival.x, y: rival.y + 18, speedKmh: 360, nosActive: false, crashTimer: 0 },
    rival,
    'ironclad_4x4'
  );
  assert.ok(ironcladHit.damage >= Math.floor(apexHit.damage * 1.25));

  // Cobra S-200 steers laterally faster than Ironclad 4x4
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

  // Apex GT-96 recovers faster from skid than heavy Ironclad 4x4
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

  // Phantom LMP gets faster clutch surge on LO -> HI shift than Ironclad 4x4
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

test('Nemesis event requires >340 km/h for >25s without crash and >=20% fuel, max 1x per stage, and awards takedown', () => {
  const bounds = getEffectiveRoadBounds(1, 0.2, false);
  const nem = createInitialNemesisState();

  // Blocked if fuel < 20%
  stepNemesisState(
    nem,
    { x: bounds.center, y: PLAYER_Y, speedKmh: 360, fuel: 18, crashTimer: 0, skidDir: 0 },
    0,
    bounds,
    [],
    [],
    10
  );
  assert.equal(nem.streakSeconds, 0);
  assert.equal(nem.phase, 'idle');

  // Builds streak above 340 km/h with >=20% fuel, resets on crash
  stepNemesisState(
    nem,
    { x: bounds.center, y: PLAYER_Y, speedKmh: 355, fuel: 50, crashTimer: 0, skidDir: 0 },
    0,
    bounds,
    [],
    [],
    12
  );
  assert.ok(nem.streakSeconds >= 12);
  stepNemesisState(
    nem,
    { x: bounds.center, y: PLAYER_Y, speedKmh: 355, fuel: 50, crashTimer: 0.5, skidDir: 0 },
    0,
    bounds,
    [],
    [],
    0.1
  );
  assert.equal(nem.streakSeconds, 0);

  // Reaching >25s triggers 2s warning then 12s duel
  let warned = false;
  for (let i = 0; i < 26; i++) {
    const r = stepNemesisState(
      nem,
      { x: bounds.center, y: PLAYER_Y, speedKmh: 360, fuel: 50, crashTimer: 0, skidDir: 0 },
      0,
      bounds,
      [],
      [],
      1.0
    );
    if (r.triggerWarning) warned = true;
  }
  assert.equal(warned, true);
  assert.equal(nem.phase, 'warning');
  assert.equal(nem.triggeredThisStage, true);

  let entered = false;
  for (let i = 0; i < 25; i++) {
    const r = stepNemesisState(
      nem,
      { x: bounds.center, y: PLAYER_Y, speedKmh: 360, fuel: 50, crashTimer: 0, skidDir: 0 },
      0,
      bounds,
      [],
      [],
      0.1
    );
    if (r.enteredTrack) {
      entered = true;
      break;
    }
  }
  assert.equal(entered, true);
  assert.equal(nem.phase, 'duel');

  // Side-bump against player triggers spark + skid when player isn't ramming, and shoving into guardrail defeats Nemesis
  nem.shoveCooldown = 0;
  nem.x = bounds.center + 18;
  nem.roadOffsetX = 18;
  nem.y = PLAYER_Y;
  const bump = stepNemesisState(
    nem,
    { x: bounds.center, y: PLAYER_Y, speedKmh: 360, fuel: 50, crashTimer: 0, skidDir: 0 },
    0,
    bounds,
    [],
    [],
    0.05
  );
  assert.equal(bump.playerHitSpark, true);
  assert.notEqual(bump.playerSkidDir, 0);

  // Shoving Nemesis into right guardrail deals 115 HP wall slam; triggers defeat when HP <= 115
  nem.hp = 110;
  nem.bumpFlashTimer = 0.6;
  nem.vx = 220;
  nem.roadOffsetX = bounds.right - bounds.center - 10;
  const defeat = stepNemesisState(
    nem,
    { x: bounds.center, y: PLAYER_Y, speedKmh: 360, fuel: 50, crashTimer: 0, skidDir: 0 },
    1,
    bounds,
    [],
    [],
    0.05
  );
  assert.equal(defeat.wallSlamImpact, true);
  assert.equal(defeat.nemesisDefeated, true);
  assert.equal(defeat.takedownCause, 'wall');
  assert.equal(nem.phase, 'done');

  // Cannot re-trigger in same stage
  const again = stepNemesisState(
    nem,
    { x: bounds.center, y: PLAYER_Y, speedKmh: 390, fuel: 80, crashTimer: 0, skidDir: 0 },
    0,
    bounds,
    [],
    [],
    30
  );
  assert.equal(again.triggerWarning, false);
  assert.equal(nem.phase, 'done');
});

test('Traffic-vs-Traffic AI brakes behind slower cars, resolves cut-off collisions, guardrail wrecks, ENGAVETAMENTO, and cone tosses', () => {
  const makeCar = (overrides: Partial<TrafficCar>): TrafficCar => ({
    id: 100,
    kind: 'yellow',
    x: 160 + laneToRoadOffset(1),
    roadOffsetX: laneToRoadOffset(1),
    y: 200,
    width: 22,
    height: 36,
    lane: 1,
    targetLane: 1,
    speedKmh: 150,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
    ...overrides,
  });

  // 1. Rear car lights up brake lights when approaching slower car ahead
  const frontSlow = makeCar({ id: 101, y: 170, speedKmh: 95 });
  const rearFast = makeCar({ id: 102, y: 215, speedKmh: 165 });
  stepTrafficCar(rearFast, laneToX(3), PLAYER_Y, 200, 0.1, 160, undefined, undefined, [frontSlow, rearFast]);
  assert.equal(rearFast.isBraking, true);
  assert.ok(rearFast.speedKmh < 165);

  // 2. Side cut-off collision produces impact + skid, and player-shoved car scores ENGAVETAMENTO
  const shoved = makeCar({
    id: 103,
    roadOffsetX: -24,
    y: 220,
    shovedByPlayerTimer: 1.4,
  });
  const victim = makeCar({
    id: 104,
    kind: 'blue',
    roadOffsetX: -12,
    y: 222,
  });
  const ev = resolveTrafficInteractions([shoved, victim], [], 160, 96);
  assert.equal(ev.impacts.length, 1);
  assert.equal(ev.playerPileupCount, 1);
  assert.ok((shoved.spinTimer ?? 0) > 0);
  assert.ok((victim.spinTimer ?? 0) > 0);

  // 3. Guardrail wreck when spinning hard into outer rail
  const railCar = makeCar({
    id: 105,
    roadOffsetX: 92,
    lateralVx: 180,
    spinTimer: 0.5,
  });
  const railEv = resolveTrafficInteractions([railCar], [], 160, 96);
  assert.equal(railEv.guardrailWrecks.length, 1);
  assert.equal(railCar.wrecked, true);

  // 4. Cone tossing + spawn anti-overlap with cones
  const cone: RoadHazard = {
    id: 201,
    kind: 'cone',
    x: 160 + laneToRoadOffset(1),
    roadOffsetX: laneToRoadOffset(1),
    y: 180,
    width: 24,
    height: 18,
    triggered: false,
  };
  assert.equal(canSpawnInLane([], 175, 1, laneToRoadOffset(1), [cone]), false);

  const sweeper = makeCar({ id: 106, roadOffsetX: laneToRoadOffset(1) + 2, y: 185 });
  const coneEv = resolveTrafficInteractions([sweeper], [cone], 160, 96);
  assert.equal(coneEv.tossedCones.length, 1);
  assert.equal(cone.tossed, true);
  assert.equal(cone.triggered, true);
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

  // D-Pad right + L2 brake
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

test('Traffic cars and police cruisers skid on oil slicks, never overlap after collision, and trucks keep extra spawn clearance', () => {
  const makeCar = (overrides: Partial<TrafficCar>): TrafficCar => ({
    id: 300,
    kind: 'police',
    x: 160 + laneToRoadOffset(1),
    roadOffsetX: laneToRoadOffset(1),
    y: 200,
    width: 22,
    height: 36,
    lane: 1,
    targetLane: 1,
    speedKmh: 185,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
    ...overrides,
  });

  // 1. Police cruiser driving over oil slick enters lateral skid
  const cop = makeCar({ id: 301, kind: 'police', roadOffsetX: laneToRoadOffset(1) + 4, y: 200 });
  const oil: RoadHazard = {
    id: 401,
    kind: 'oil',
    x: 160 + laneToRoadOffset(1),
    roadOffsetX: laneToRoadOffset(1),
    y: 202,
    width: 24,
    height: 18,
    triggered: false,
  };
  const oilEv = resolveTrafficInteractions([cop], [oil], 160, 96);
  assert.equal(oilEv.oilSkids.length, 1);
  assert.ok((cop.spinTimer ?? 0) > 0, 'Police cruiser should skid on oil');
  assert.notEqual(cop.spinDir, 0);
  assert.ok(Math.abs(cop.lateralVx ?? 0) > 50);

  // 2. Overlapping traffic cars are separated strictly with zero hitbox intersection
  const carA = makeCar({ id: 302, kind: 'yellow', roadOffsetX: -20, y: 240 });
  const carB = makeCar({ id: 303, kind: 'blue', roadOffsetX: -14, y: 242 });
  resolveTrafficInteractions([carA, carB], [], 160, 96);
  const dx = Math.abs(carA.roadOffsetX - carB.roadOffsetX);
  const dy = Math.abs(carA.y - carB.y);
  assert.ok(dx >= (carA.width + carB.width) * 0.5 || dy >= (carA.height + carB.height) * 0.5);

  // 3. Truck spawn enforces larger vertical clearance (96px)
  const existingCar = makeCar({ id: 304, kind: 'yellow', y: -50, roadOffsetX: laneToRoadOffset(0), lane: 0, targetLane: 0 });
  assert.equal(canSpawnInLane([existingCar], -138, 0, laneToRoadOffset(0), undefined, true), false);
  assert.equal(canSpawnInLane([existingCar], -152, 0, laneToRoadOffset(0), undefined, true), true);
});

test('getRoadCenterX(worldY) produces continuous Road Fighter diagonal curves & S-chicanes, mirrors cleanly, and triggers centrifugal push >300 km/h', () => {
  // 1. Straight lead-in near starting line
  assert.equal(getRoadCenterX(150, 1, false), 160);

  // 2. Long right curve apex, cross-screen sweep to left apex, and S-chicane
  const rightApex = getRoadCenterX(780, 3, false);
  const leftApex = getRoadCenterX(1460, 3, false);
  const chicaneLeft = getRoadCenterX(2660, 3, false);
  const chicaneRight = getRoadCenterX(3040, 3, false);
  assert.ok(rightApex > 184, `Expected strong right curve apex > 184, got ${rightApex}`);
  assert.ok(leftApex < 136, `Expected strong left curve apex < 136, got ${leftApex}`);
  assert.ok(chicaneLeft < 142 && chicaneRight > 178, 'Expected distinct S-chicane left -> right swing');

  // 3. Mirror mode reflects road center symmetrically around 160
  assert.equal(getRoadCenterX(780, 3, true) - 160, -(rightApex - 160));

  // 4. Smooth 4px-slice continuity across full 3600px cycle (no abrupt jumps)
  let maxSliceDelta = 0;
  for (let wy = 0; wy < 3600; wy += 4) {
    const delta = Math.abs(getRoadCenterX(wy + 4, 3, false) - getRoadCenterX(wy, 3, false));
    if (delta > maxSliceDelta) maxSliceDelta = delta;
  }
  assert.ok(maxSliceDelta <= 2.2, `Expected smooth 4px slice step <= 2.2px, got ${maxSliceDelta}`);

  // 5. Centrifugal push is 0 at <=300 km/h and pushes outward (opposite curve slope) above 300 km/h
  const rightTurnSlope = getRoadCurveSlope(500, 3, false);
  const leftTurnSlope = getRoadCurveSlope(1120, 3, false);
  assert.ok(rightTurnSlope > 0.08, `Expected positive slope entering right curve, got ${rightTurnSlope}`);
  assert.ok(leftTurnSlope < -0.08, `Expected negative slope entering left curve, got ${leftTurnSlope}`);
  assert.equal(computeCentrifugalPush(295, rightTurnSlope), 0);

  const pushRightTurn = computeCentrifugalPush(420, rightTurnSlope);
  const pushLeftTurn = computeCentrifugalPush(420, leftTurnSlope);
  assert.ok(pushRightTurn < -10, `Right bend >300 km/h should push left (outside), got ${pushRightTurn}`);
  assert.ok(pushLeftTurn > 10, `Left bend >300 km/h should push right (outside), got ${pushLeftTurn}`);

  // 6. getEffectiveRoadBoundsAtWorldY shifts bounds around getRoadCenterX
  const bRight = getEffectiveRoadBoundsAtWorldY(3, 780, 0.3, false);
  assert.equal(Math.round(bRight.center), Math.round(rightApex));
  assert.ok(bRight.right - bRight.left > ROAD_WIDTH);
});

test('Fair Police combat retains >=75% speed, enforces 0.8s hitCooldown, doubles damage for Charger, and neutralizes via NOS or traffic/guardrail shoves', () => {
  const makeCop = (overrides: Partial<TrafficCar> = {}): TrafficCar => ({
    id: 501,
    kind: 'police',
    x: 160,
    roadOffsetX: 0,
    y: PLAYER_Y - 12,
    width: 22,
    height: 36,
    lane: 1,
    targetLane: 1,
    speedKmh: 210,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: false,
    pursuitActive: true,
    flashPhase: 0,
    hp: 60,
    maxHp: 60,
    hitCooldown: 0,
    ...overrides,
  });

  // 1. Rear/side ram without NOS retains >=80% speed and launches cruiser laterally
  const cop1 = makeCop();
  const apexHit = resolvePoliceCollision(
    { x: 164, y: PLAYER_Y, speedKmh: 360, nosActive: false, crashTimer: 0 },
    cop1,
    'apex_gt96',
    false
  );
  assert.equal(apexHit.hit, true);
  assert.ok(apexHit.retainedSpeedKmh >= 360 * 0.8, `Retained speed should be >=80%, got ${apexHit.retainedSpeedKmh}`);
  assert.ok(Math.abs(apexHit.policeLateralVx) >= 180);

  // 2. Heavy Ironclad 4x4 deals more ram damage vs Apex GT-96
  const ironcladHit = resolvePoliceCollision(
    { x: 164, y: PLAYER_Y, speedKmh: 360, nosActive: false, crashTimer: 0 },
    cop1,
    'ironclad_4x4',
    false
  );
  assert.ok(ironcladHit.damage >= Math.floor(apexHit.damage * 1.25));

  // 3. 0.8s hitCooldown prevents immediate re-collision
  const cooledCop = makeCop({ hitCooldown: 0.8 });
  const blockedHit = resolvePoliceCollision(
    { x: 164, y: PLAYER_Y, speedKmh: 360, nosActive: true, crashTimer: 0 },
    cooledCop,
    'apex_gt96',
    true
  );
  assert.equal(blockedHit.hit, false);

  // 4. Endless (Fuga) mode with NOS neutralizes cruiser immediately
  const nosKill = resolvePoliceCollision(
    { x: 162, y: PLAYER_Y, speedKmh: 430, nosActive: true, crashTimer: 0 },
    cop1,
    'apex_gt96',
    true
  );
  assert.equal(nosKill.hit, true);
  assert.equal(nosKill.neutralized, true);
  assert.ok(nosKill.retainedSpeedKmh >= 430 * 0.85);

  // 5. Shoving police cruiser into traffic or guardrail neutralizes it (+1000 bonus trigger)
  const shovedCopTraffic = makeCop({ id: 502, roadOffsetX: -12, y: 200, shovedByPlayerTimer: 1.0 });
  const civilian = makeCop({ id: 503, kind: 'yellow', roadOffsetX: -4, y: 202 });
  const trafficKill = resolveTrafficInteractions([shovedCopTraffic, civilian], [], 160, 96);
  assert.equal(trafficKill.neutralizedPolice.length, 1);
  assert.equal(shovedCopTraffic.wrecked, true);

  const shovedCopRail = makeCop({
    id: 504,
    roadOffsetX: 90,
    lateralVx: 200,
    spinTimer: 0.5,
    shovedByPlayerTimer: 1.0,
  });
  const railKill = resolveTrafficInteractions([shovedCopRail], [], 160, 96);
  assert.equal(railKill.neutralizedPolice.length, 1);
  assert.equal(shovedCopRail.wrecked, true);
});

test('Rival collision retains >=80% player speed and shoving Rival into guardrails/trucks/cones deals bonus damage', () => {
  const rival = createRivalForStage(2, 0, PLAYER_Y);
  const hit = resolveRivalCollision(
    { x: rival.x - 10, y: rival.y + 4, speedKmh: 380, nosActive: true, crashTimer: 0 },
    rival,
    'apex_gt96'
  );
  assert.notEqual(hit.outcome, 'none');
  assert.ok(hit.retainedSpeedKmh >= 380 * 0.8);
  assert.ok(Math.abs(hit.rivalLateralVx) > 150);

  // Guardrail slam bonus damage
  rival.shoveCooldown = 0.35;
  rival.lateralVx = 190;
  rival.roadOffsetX = 95;
  const railDmg = resolveRivalEnvironmentImpact(rival, [], [], 160, 96, 'ironclad_4x4');
  assert.equal(railDmg.impactKind, 'guardrail');
  assert.ok(railDmg.extraDamage >= 25);

  // Truck impact bonus damage
  const rival2 = createRivalForStage(2, 0, PLAYER_Y);
  rival2.lateralVx = 140;
  rival2.roadOffsetX = 12;
  rival2.y = 220;
  const truck: TrafficCar = {
    id: 601,
    kind: 'truck',
    x: 160 + 18,
    roadOffsetX: 18,
    y: 222,
    width: 26,
    height: 54,
    lane: 2,
    targetLane: 2,
    speedKmh: 110,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
  };
  const truckDmg = resolveRivalEnvironmentImpact(rival2, [truck], [], 160, 96, 'apex_gt96');
  assert.equal(truckDmg.impactKind, 'truck');
  assert.ok(truckDmg.extraDamage >= 20);
});

test('Police and Rival AI enforce 0.35s human reaction delay and forbid close-range lane brake-checks', () => {
  const cop: TrafficCar = {
    id: 701,
    kind: 'police',
    x: laneToX(0),
    roadOffsetX: laneToRoadOffset(0),
    y: PLAYER_Y - 180,
    width: 22,
    height: 36,
    lane: 0,
    targetLane: 0,
    speedKmh: 220,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: false,
    pursuitActive: true,
    flashPhase: 0,
    trackedPlayerX: laneToX(0),
    reactionTimer: 0.35,
  };

  // Player jumps to lane 3; for <0.35s police keeps tracking old lane 0
  stepTrafficCar(cop, laneToX(3), PLAYER_Y, 340, 0.2, 160);
  assert.equal(cop.trackedPlayerX, laneToX(0));
  assert.equal(cop.roadOffsetX, laneToRoadOffset(0));

  // After remaining 0.16s (>=0.35s total), police updates trackedPlayerX and starts steering
  stepTrafficCar(cop, laneToX(3), PLAYER_Y, 340, 0.16, 160);
  assert.equal(cop.trackedPlayerX, laneToX(3));
  assert.ok(cop.roadOffsetX > laneToRoadOffset(0));

  // Close vertical police (<120px) refuses sharp lateral swerve toward player
  const closeCop: TrafficCar = {
    ...cop,
    id: 702,
    roadOffsetX: laneToRoadOffset(0),
    y: PLAYER_Y - 60,
    trackedPlayerX: laneToX(3),
  };
  stepTrafficCar(closeCop, laneToX(3), PLAYER_Y, 340, 0.1, 160);
  assert.equal(closeCop.roadOffsetX, laneToRoadOffset(0));

  // Rival Boss also respects 0.35s reaction lag
  const rival = createRivalForStage(3, 4, PLAYER_Y);
  const initialTracked = rival.trackedPlayerX;
  stepRivalBoss(rival, 0, laneToX(0), PLAYER_Y, 330, [], 9600, false, 0.2);
  assert.equal(rival.trackedPlayerX, initialTracked);
  stepRivalBoss(rival, 0, laneToX(0), PLAYER_Y, 330, [], 9600, false, 0.2);
  assert.equal(rival.trackedPlayerX, laneToX(0));
});

test('Cones toss instead of crashing, and NPCs stay strictly clamped inside inner road curbs with police-vs-civilian separation', () => {
  const cone: RoadHazard = {
    id: 801,
    kind: 'cone',
    x: 160,
    roadOffsetX: 0,
    y: PLAYER_Y,
    width: 24,
    height: 18,
    triggered: false,
  };
  assert.equal(
    resolveHazardCollision({ x: 160, y: PLAYER_Y, invulnTimer: 0, crashTimer: 0 }, cone),
    'cone_toss'
  );

  const bounds = getEffectiveRoadBounds(1, 0.1, false);
  const leftEdge = getRoadLeftEdge(bounds, 22);
  const rightEdge = getRoadRightEdge(bounds, 22);
  assert.ok(leftEdge > bounds.left);
  assert.ok(rightEdge < bounds.right);

  const edgeCop: TrafficCar = {
    id: 802,
    kind: 'police',
    x: bounds.center + 140,
    roadOffsetX: 140,
    y: PLAYER_Y - 140,
    width: 22,
    height: 36,
    lane: 3,
    targetLane: 3,
    speedKmh: 210,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: false,
    pursuitActive: true,
    flashPhase: 0,
  };
  stepTrafficCar(edgeCop, bounds.center + 140, PLAYER_Y, 340, 0.05, bounds.center, undefined, undefined, [], [], (bounds.right - bounds.left) / 2);
  assert.ok(edgeCop.x <= rightEdge + 0.01, `Police should clamp inside right curb (${rightEdge}), got ${edgeCop.x}`);

  // Unshoved police vs civilian lateral contact separates cleanly without spinning out
  const cop: TrafficCar = { ...edgeCop, id: 803, roadOffsetX: 10, x: bounds.center + 10, y: 200 };
  const civ: TrafficCar = { ...edgeCop, id: 804, kind: 'yellow', roadOffsetX: 14, x: bounds.center + 14, y: 202 };
  resolveTrafficInteractions([cop, civ], [], bounds.center, (bounds.right - bounds.left) / 2);
  assert.ok(Math.abs(cop.roadOffsetX - civ.roadOffsetX) >= 22);
  assert.equal(cop.spinTimer ?? 0, 0);
});

test('Oil slick applies 0.5s mild lateral vx and -10% speed without exploding; cones use 60% hitbox and deactivate immediately on hit', () => {
  // 1. Oil slick non-fatal slip
  const oilFx = applyOilSlickEffect({ x: 140, speedKmh: 300 }, 160);
  assert.equal(oilFx.oilSlipTimer, 0.5);
  assert.equal(oilFx.speedKmh, 270); // -10%
  assert.ok(Math.abs(oilFx.vx) > 0 && Math.abs(oilFx.vx) <= 120);

  const stepMid = stepOilSlip({ vx: oilFx.vx, oilSlipTimer: oilFx.oilSlipTimer }, 0.25);
  assert.equal(stepMid.oilSlipTimer, 0.25);
  assert.ok(Math.abs(stepMid.lateralStepPx) > 10);

  const stepEnd = stepOilSlip({ vx: stepMid.vx, oilSlipTimer: stepMid.oilSlipTimer }, 0.25);
  assert.equal(stepEnd.oilSlipTimer, 0);
  assert.equal(stepEnd.vx, 0);

  // 2. Cone 60% hitbox (14x16 -> 8.4x9.6 -> hHalfW=4.2) + active=false disables second hit
  const cone: RoadHazard = {
    id: 901,
    kind: 'cone',
    x: 160,
    roadOffsetX: 0,
    y: PLAYER_Y,
    width: 14,
    height: 16,
    active: true,
    triggered: false,
  };
  // pHalfW = 10, 60% cone hHalfW = 4.2 -> threshold 14.2px (15px edge graze misses cleanly!)
  assert.equal(
    resolveHazardCollision({ x: 160 + 15, y: PLAYER_Y, invulnTimer: 0, crashTimer: 0 }, cone),
    'none'
  );
  // Direct overlap hits once
  assert.equal(
    resolveHazardCollision({ x: 160 + 6, y: PLAYER_Y, invulnTimer: 0, crashTimer: 0 }, cone),
    'cone_toss'
  );
  // Once active=false while tossed, never triggers a second hit
  cone.active = false;
  assert.equal(
    resolveHazardCollision({ x: 160 + 6, y: PLAYER_Y, invulnTimer: 0, crashTimer: 0 }, cone),
    'none'
  );
});

test('Low-fuel guaranteed spawn picks a free lane and police cruisers are capped at max 3 simultaneous active units', () => {
  // 1. Guaranteed free-lane fuel can finder skips occupied lanes 0, 1, 2 and picks lane 3
  const trafficBlockers: Pick<TrafficCar, 'y' | 'roadOffsetX'>[] = [
    { y: -30, roadOffsetX: laneToRoadOffset(0) },
    { y: -30, roadOffsetX: laneToRoadOffset(1) },
    { y: -30, roadOffsetX: laneToRoadOffset(2) },
  ];
  const slot = findFreeFuelCanLaneOffset([0, 1, 2, 3], trafficBlockers, [], -28, false, 0);
  assert.equal(slot.roadOffsetX, laneToRoadOffset(3));
  assert.equal(slot.spawnY, -28);

  // 2. Police cap strictly enforces MAX_ACTIVE_POLICE_ON_SCREEN === 3 (ignoring wrecked ones)
  assert.equal(MAX_ACTIVE_POLICE_ON_SCREEN, 3);
  const twoActiveOneWrecked: Pick<TrafficCar, 'kind' | 'wrecked'>[] = [
    { kind: 'police', wrecked: false },
    { kind: 'police', wrecked: false },
    { kind: 'police', wrecked: true },
    { kind: 'yellow', wrecked: false },
  ];
  assert.equal(countActivePolice(twoActiveOneWrecked), 2);
  assert.equal(canSpawnPolice(twoActiveOneWrecked), true);

  const threeActive: Pick<TrafficCar, 'kind' | 'wrecked'>[] = [
    { kind: 'police', wrecked: false },
    { kind: 'police', wrecked: false },
    { kind: 'police', wrecked: false },
  ];
  assert.equal(countActivePolice(threeActive), 3);
  assert.equal(canSpawnPolice(threeActive), false);
});

test('Blue car triggers in upper third, signals 0.45s, glides 0.55s, and completes lane change in HI >400 km/h without aborting', () => {
  assert.equal(BLUE_CAR_SIGNAL_DURATION_SEC, 0.45);
  assert.equal(BLUE_CAR_LANE_GLIDE_DURATION_SEC, 0.55);

  const blueHi: TrafficCar = {
    id: 950,
    kind: 'blue',
    x: laneToX(0),
    roadOffsetX: laneToRoadOffset(0),
    y: 4, // enters upper third of screen
    width: 22,
    height: 36,
    lane: 0,
    targetLane: 0,
    speedKmh: 150,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: false,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
  };

  // Step at 430 km/h (HI gear): must start signaling immediately, never abort, and reach lane 1 before PLAYER_Y
  stepTrafficCar(blueHi, laneToX(2), PLAYER_Y, 430, 0.05);
  assert.equal(blueHi.signalDir, 1);

  for (let i = 0; i < 24; i++) {
    stepTrafficCar(blueHi, laneToX(2), PLAYER_Y, 430, 0.05);
  }
  assert.equal(blueHi.lane, 1, 'Blue car should complete lane change in HI >400 km/h');
  assert.equal(blueHi.hasChangedLane, true);
  assert.ok(blueHi.y < PLAYER_Y, `Blue car should finish lane change ahead of player (y=${blueHi.y})`);
});

test('Heavy truck overtake (35% eligible) signals orange arrow for 0.75s then glides 1.1s into free lane', () => {
  assert.equal(TRUCK_OVERTAKE_RATIO, 0.35);
  assert.equal(TRUCK_SIGNAL_DURATION_SEC, 0.75);
  assert.equal(TRUCK_LANE_GLIDE_DURATION_SEC, 1.1);

  const truck: TrafficCar = {
    id: 960,
    kind: 'truck',
    x: laneToX(1),
    roadOffsetX: laneToRoadOffset(1),
    y: 120,
    width: 26,
    height: 56,
    lane: 1,
    targetLane: 1,
    speedKmh: 115,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: false,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
    heavyOvertakeEligible: true,
  };

  // Triggers orange blinker immediately in upper half
  stepTrafficCar(truck, laneToX(3), PLAYER_Y, 220, 0.05);
  assert.notEqual(truck.signalDir, 0);
  assert.equal(truck.changingLane, false);

  // Still signaling after 0.65s (< 0.75s)
  for (let i = 0; i < 12; i++) {
    stepTrafficCar(truck, laneToX(3), PLAYER_Y, 220, 0.05);
  }
  assert.equal(truck.changingLane, false);

  // Starts heavy glide after 0.75s and takes ~1.1s to finish
  for (let i = 0; i < 4; i++) {
    stepTrafficCar(truck, laneToX(3), PLAYER_Y, 220, 0.05);
  }
  assert.equal(truck.changingLane, true);

  for (let i = 0; i < 24; i++) {
    stepTrafficCar(truck, laneToX(3), PLAYER_Y, 220, 0.05);
  }
  assert.equal(truck.hasChangedLane, true);
  assert.notEqual(truck.lane, 1);
});

test('Sector progression (1 -> 2 -> 3 -> 4+) scales +12% speed, curves, chicanes, and convoy formations without blocking all lanes', () => {
  const s1 = computeSectorProgression(1);
  const s2 = computeSectorProgression(2);
  const s3 = computeSectorProgression(3);
  const s4 = computeSectorProgression(4);

  assert.equal(s1.trafficSpeedScale, 1.0);
  assert.equal(s2.trafficSpeedScale, 1.12); // exact +12% in Sector 2
  assert.ok(s3.trafficSpeedScale > s2.trafficSpeedScale);
  assert.ok(s4.trafficSpeedScale > s3.trafficSpeedScale);

  assert.equal(s1.truckOvertakeChance, 0);
  assert.equal(s2.truckOvertakeChance, 0.35);
  assert.ok(s2.blueLaneChangeChance > s1.blueLaneChangeChance);
  assert.ok(s3.convoyChance > s2.convoyChance);
  assert.ok(s4.obstacleChanceScale > s3.obstacleChanceScale);

  // Curves tighten from Sector 1 -> 3+ and Sector 3+ introduces chained bend at w=2180
  assert.ok(getStageCurveAmplitude(3, 3) > getStageCurveAmplitude(1, 1));
  assert.equal(getRoadCenterX(2180, 1, false, undefined, 1), 160);
  assert.notEqual(getRoadCenterX(2180, 3, false, undefined, 3), 160);

  // Convoy helper spawns companion car next to truck while keeping other lanes open
  const truckAnchor: Pick<TrafficCar, 'y' | 'lane' | 'targetLane' | 'roadOffsetX'> = {
    y: -72,
    lane: 1,
    targetLane: 1,
    roadOffsetX: laneToRoadOffset(1),
  };
  const convoy = pickConvoyCompanionSlot(1, -72, [0, 1, 2, 3], [truckAnchor], [], false);
  assert.ok(convoy !== null);
  assert.ok(convoy!.lane === 0 || convoy!.lane === 2);
});

test('Level 3+ lead police cruiser gradually contests side-by-side space with 0.35s delay and no brake-checking', () => {
  const leadCop: TrafficCar = {
    id: 970,
    kind: 'police',
    x: laneToX(0),
    roadOffsetX: laneToRoadOffset(0),
    y: PLAYER_Y - 30,
    width: 22,
    height: 36,
    lane: 0,
    targetLane: 0,
    speedKmh: 300,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: false,
    pursuitActive: true,
    flashPhase: 0,
    trackedPlayerX: laneToX(2),
    reactionTimer: 0.35,
  };

  // Player jumps to lane 3; for 0.2s (<0.35s) police does NOT teleport/copy instantaneously
  stepTrafficCar(leadCop, laneToX(3), PLAYER_Y, 320, 0.2, 160, undefined, undefined, [leadCop], [], ROAD_WIDTH / 2, 3);
  assert.equal(leadCop.trackedPlayerX, laneToX(2));
  assert.equal(leadCop.isBraking, false);

  // After 0.35s reaction completes, lead police gradually steers toward side-by-side offset beside lane 3
  for (let i = 0; i < 6; i++) {
    stepTrafficCar(leadCop, laneToX(3), PLAYER_Y, 320, 0.1, 160, undefined, undefined, [leadCop], [], ROAD_WIDTH / 2, 3);
  }
  const playerOffset = laneToRoadOffset(3);
  assert.ok(leadCop.roadOffsetX > laneToRoadOffset(0), 'Lead police should gradually move across to contest lane space');
  assert.ok(
    Math.abs(leadCop.roadOffsetX - playerOffset) >= 24,
    `Lead police should target side-by-side offset instead of cutting right in front (offset=${leadCop.roadOffsetX}, player=${playerOffset})`
  );
  assert.equal(leadCop.isBraking, false);
});

test('Nemesis rear/side impact deals heavy HP damage, launches forward/side, reduces player speed by 15%, and grants 0.8s cooldown', () => {
  const bounds = getEffectiveRoadBounds(1, 0.2, false);
  const nem = createInitialNemesisState();
  nem.phase = 'duel';
  nem.timer = 10;
  nem.hp = 380;
  nem.maxHp = 380;
  nem.shoveCooldown = 0;
  nem.hitCooldown = 0;
  nem.roadOffsetX = 4;
  nem.x = bounds.center + 4;
  nem.y = PLAYER_Y - 14; // player slams Nemesis from behind

  const ram = stepNemesisState(
    nem,
    { x: bounds.center, y: PLAYER_Y, speedKmh: 400, fuel: 60, crashTimer: 0, skidDir: 0, nosActive: false },
    0,
    bounds,
    [],
    [],
    0.05,
    'apex_gt96'
  );
  assert.equal(ram.playerHitSpark, true);
  assert.ok(ram.hitDamage >= 30, `Expected heavy Nemesis HP damage, got ${ram.hitDamage}`);
  assert.equal(nem.hp, 380 - ram.hitDamage);
  assert.equal(ram.retainedSpeedKmh, 400 * 0.85);
  assert.equal(nem.hitCooldown, 0.8);
  assert.ok((nem.vy ?? 0) < -100, 'Expected Nemesis to launch forward');
  assert.ok(Math.abs(nem.vx) > 150, 'Expected Nemesis to launch sideways');

  // Re-collision within 0.8s is blocked by invulnerability cooldown
  nem.x = bounds.center;
  nem.y = PLAYER_Y;
  const blocked = stepNemesisState(
    nem,
    { x: bounds.center, y: PLAYER_Y, speedKmh: 340, fuel: 60, crashTimer: 0, skidDir: 0 },
    0,
    bounds,
    [],
    [],
    0.1,
    'apex_gt96'
  );
  assert.equal(blocked.playerHitSpark, false);
  assert.equal(blocked.hitDamage, 0);
  assert.equal(blocked.retainedSpeedKmh, null);

  // Ironclad 4x4 deals lethal finishing blow when Nemesis HP <= damage
  nem.hitCooldown = 0;
  nem.shoveCooldown = 0;
  nem.hp = 40;
  nem.vx = 0;
  nem.vy = 0;
  nem.roadOffsetX = 5;
  nem.x = bounds.center + 5;
  nem.y = PLAYER_Y - 12;
  const finisher = stepNemesisState(
    nem,
    { x: bounds.center, y: PLAYER_Y, speedKmh: 380, fuel: 60, crashTimer: 0, skidDir: 0, nosActive: true },
    0,
    bounds,
    [],
    [],
    0.05,
    'ironclad_4x4'
  );
  assert.equal(finisher.nemesisDefeated, true);
  assert.equal(nem.phase, 'done');
});

test('Blue car and truck verify ±90px adjacent lane clearance and NPCs gently repulse laterally to avoid fusion', () => {
  const makeCar = (overrides: Partial<TrafficCar>): TrafficCar => ({
    id: 980,
    kind: 'blue',
    x: laneToX(0),
    roadOffsetX: laneToRoadOffset(0),
    y: 120,
    width: 22,
    height: 36,
    lane: 0,
    targetLane: 0,
    speedKmh: 150,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: false,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
    ...overrides,
  });

  // 1. Blue car in lane 0 sees blocker in lane 1 within ±90px (85px away) -> refuses to start lane change
  const blue = makeCar({ id: 981, lane: 0, targetLane: 0, y: 120 });
  const blockerWithin90 = makeCar({
    id: 982,
    kind: 'yellow',
    lane: 1,
    targetLane: 1,
    roadOffsetX: laneToRoadOffset(1),
    x: laneToX(1),
    y: 205, // |205 - 120| = 85 <= 90
  });
  stepTrafficCar(blue, laneToX(2), PLAYER_Y, 260, 0.05, 160, undefined, undefined, [blue, blockerWithin90]);
  assert.equal(blue.signalDir, 0, 'Blue car must not initiate lane change when adjacent lane has car within ±90px');

  // 2. Truck with blocker within ±90px on right lane chooses free left lane or waits
  const truck = makeCar({
    id: 983,
    kind: 'truck',
    lane: 2,
    targetLane: 2,
    width: 26,
    height: 56,
    roadOffsetX: laneToRoadOffset(2),
    x: laneToX(2),
    y: 120,
    heavyOvertakeEligible: true,
  });
  const blockLeft = makeCar({
    id: 984,
    kind: 'yellow',
    lane: 1,
    targetLane: 1,
    roadOffsetX: laneToRoadOffset(1),
    x: laneToX(1),
    y: 210, // |210 - 120| = 90 <= 90
  });
  const blockRight = makeCar({
    id: 985,
    kind: 'yellow',
    lane: 3,
    targetLane: 3,
    roadOffsetX: laneToRoadOffset(3),
    x: laneToX(3),
    y: 35, // |35 - 120| = 85 <= 90
  });
  stepTrafficCar(truck, laneToX(0), PLAYER_Y, 220, 0.05, 160, undefined, undefined, [truck, blockLeft, blockRight]);
  assert.equal(truck.signalDir, 0, 'Truck must not signal overtake when both adjacent lanes are occupied within ±90px');

  // 3. Gentle lateral repulsion pushes side-by-side truck and police cruiser further apart without overlapping
  const sideTruck = makeCar({
    id: 986,
    kind: 'truck',
    width: 26,
    height: 56,
    roadOffsetX: -15,
    y: 200,
  });
  const sidePolice = makeCar({
    id: 987,
    kind: 'police',
    width: 22,
    height: 36,
    roadOffsetX: 13, // gap = 28px; minDx = 26 -> within 8px gentle repulsion cushion
    y: 200,
  });
  const initialSep = Math.abs(sidePolice.roadOffsetX - sideTruck.roadOffsetX);
  resolveTrafficInteractions([sideTruck, sidePolice], [], 160, 96, 0.05);
  const afterSep = Math.abs(sidePolice.roadOffsetX - sideTruck.roadOffsetX);
  assert.ok(afterSep > initialSep, `Expected gentle repulsion to widen gap (${initialSep} -> ${afterSep})`);
});

test('Fuel canister and oil spawn helpers enforce >=110px vertical same-lane clearance from active vehicles', () => {
  assert.equal(PICKUP_OIL_VERTICAL_CLEARANCE_PX, 110);
  const truck = { y: -120, roadOffsetX: laneToRoadOffset(1), width: 26 };

  // Within 110px (|-120 - (-28)| = 92 < 110) -> blocked!
  assert.equal(isSpawnClearOfTraffic([truck], laneToRoadOffset(1), -28), false);
  // Beyond 110px (|-145 - (-28)| = 117 >= 110) -> clear!
  assert.equal(isSpawnClearOfTraffic([{ y: -145, roadOffsetX: laneToRoadOffset(1), width: 26 }], laneToRoadOffset(1), -28), true);

  // findFreeFuelCanLaneOffset skips lane 0 if a car is within 110px vertically
  const nearCarInLane0 = { y: -125, roadOffsetX: laneToRoadOffset(0), width: 22 }; // 97px away from -28
  const slot = findFreeFuelCanLaneOffset([0, 1, 2, 3], [nearCarInLane0], [], -28, false, 0);
  assert.notEqual(slot.roadOffsetX, laneToRoadOffset(0));
});

test('Floating text stacking maintains 22px vertical spacing and avoids counter-steer reserved zone', () => {
  assert.equal(FLOATING_TEXT_STACK_SPACING_PX, 22);
  const active = [{ x: 160, y: 344 }];
  const stackedY = computeStackedFloatingTextY(344, 160, active, 130);
  assert.ok(Math.abs(stackedY - 344) >= 22, `Expected >=22px spacing, got ${stackedY}`);

  // When stacked near top boundary (130), steps cleanly downward instead of colliding at minY
  const topActive = [{ x: 160, y: 130 }];
  const topStacked = computeStackedFloatingTextY(130, 160, topActive, 130);
  assert.ok(topStacked >= 152, `Expected downward 22px stagger near top boundary, got ${topStacked}`);

  // Avoids reserved counter-steer prompt at player.y - 45
  const avoided = computeStackedFloatingTextY(PLAYER_Y - 45, 160, [], 130, {
    y: PLAYER_Y - 45,
    clearance: 22,
  });
  assert.ok(Math.abs(avoided - (PLAYER_Y - 45)) >= 22);
});

test('Rival Boss maintains independent HI pace (420..460 km/h), ignores player LO/crash speed, and fires Recovery Counter-Nitro (460..482 km/h at -5m)', () => {
  // 1. Stage 1..8 HI speeds scale 420 -> 460 km/h and Counter-Nitro scales 460 -> 482 km/h
  assert.equal(RIVAL_BOSSES[1].maxSpeedKmh, 420);
  assert.equal(RIVAL_BOSSES[8].maxSpeedKmh, 460);
  assert.equal(RIVAL_BOSSES[1].nosBurstSpeedKmh, 460);
  assert.equal(RIVAL_BOSSES[8].nosBurstSpeedKmh, 482);

  // Player drops to LO (215 km/h) or recovers from truck crash (160 km/h): Rival NEVER slows down and opens lead freely past +100m
  const rivalLo = createRivalForStage(1, 50, PLAYER_Y);
  let distLo = 0;
  for (let i = 0; i < 20; i++) {
    stepRivalBoss(rivalLo, distLo, laneToX(1), PLAYER_Y, 215, [], 9400, false, 0.1, undefined, 'LO', false);
    distLo += (215 / 3.6) * 1.15 * 0.1;
  }
  assert.ok(
    Math.abs(rivalLo.speedKmh - 420) < 1.5,
    `Expected Rival to hold 420 km/h independent of player LO (215 km/h), got ${rivalLo.speedKmh.toFixed(1)}`
  );
  assert.equal(rivalLo.retreatingToDuelZone, false);
  assert.ok(
    rivalLo.distanceMeters - distLo > 120,
    `Expected Rival to open lead freely past 100m when player is in LO, got ${(rivalLo.distanceMeters - distLo).toFixed(1)}m`
  );

  // Stage 8 Rival maintains 460 km/h independent pace
  const rivalStage8 = createRivalForStage(8, 30, PLAYER_Y);
  let distS8 = 0;
  for (let i = 0; i < 15; i++) {
    stepRivalBoss(rivalStage8, distS8, laneToX(1), PLAYER_Y, 180, [], 12400, false, 0.1, undefined, 'LO', false);
    distS8 += (180 / 3.6) * 1.15 * 0.1;
  }
  assert.ok(
    Math.abs(rivalStage8.speedKmh - 460) < 1.5,
    `Expected Stage 8 Rival to hold 460 km/h, got ${rivalStage8.speedKmh.toFixed(1)}`
  );

  // 2. Reactive Counter-Nitro when Rival is ahead (+10m) and player fires Nitro: 0.4s delay -> 1.5s burst @ 458 km/h
  const rivalNos = createRivalForStage(2, 45, PLAYER_Y);
  let distNos = 35;
  stepRivalBoss(rivalNos, distNos, laneToX(1), PLAYER_Y, 460, [], 9900, false, 0.3, undefined, 'HI', true);
  distNos += (460 / 3.6) * 1.15 * 0.3;
  assert.equal(rivalNos.nosActive, false, 'Reactive Counter-Nitro should wait for 0.4s reaction delay');
  stepRivalBoss(rivalNos, distNos, laneToX(1), PLAYER_Y, 460, [], 9900, false, 0.15, undefined, 'HI', true);
  distNos += (460 / 3.6) * 1.15 * 0.15;
  assert.equal(rivalNos.nosActive, true, 'Reactive Counter-Nitro should ignite after 0.4s');

  for (let i = 0; i < 10; i++) {
    stepRivalBoss(rivalNos, distNos, laneToX(1), PLAYER_Y, 460, [], 9900, false, 0.1, undefined, 'HI', true);
    distNos += (460 / 3.6) * 1.15 * 0.1;
  }
  assert.equal(rivalNos.nosActive, true);
  assert.ok(
    Math.abs(rivalNos.speedKmh - RIVAL_BOSSES[2].nosBurstSpeedKmh) < 4,
    `Expected Stage 2 Counter-Nitro speed ~${RIVAL_BOSSES[2].nosBurstSpeedKmh}, got ${rivalNos.speedKmh.toFixed(1)}`
  );
  for (let i = 0; i < 6; i++) {
    stepRivalBoss(rivalNos, distNos, laneToX(1), PLAYER_Y, 460, [], 9900, false, 0.1, undefined, 'HI', true);
    distNos += (460 / 3.6) * 1.15 * 0.1;
  }
  assert.equal(rivalNos.nosActive, false, 'Reactive Counter-Nitro burst should end after 1.5s');

  // 3. Recovery Counter-Nitro: whenever Rival is >=5m behind player (VOCÊ +5m), activates immediately until back alongside
  const behindRival = createRivalForStage(8, 0, PLAYER_Y);
  behindRival.distanceMeters = 80;
  behindRival.speedKmh = 455;
  behindRival.nosCooldown = 3.0; // even on reactive cooldown, recovery NOS activates when >=5m behind
  let playerCatchDist = 110;
  stepRivalBoss(behindRival, playerCatchDist, laneToX(2), PLAYER_Y, 420, [], 12400, false, 0.1, undefined, 'HI', false);
  assert.equal(behindRival.nosActive, true, 'Recovery Counter-Nitro must activate immediately when behind by >=5m');
  assert.equal(behindRival.recoveryNosActive, true);
  for (let i = 0; i < 6; i++) {
    playerCatchDist += (420 / 3.6) * 1.15 * 0.1;
    stepRivalBoss(behindRival, playerCatchDist, laneToX(2), PLAYER_Y, 420, [], 12400, false, 0.1, undefined, 'HI', false);
  }
  assert.ok(
    behindRival.speedKmh >= 472,
    `Expected Stage 8 Recovery Counter-Nitro toward 475 km/h, got ${behindRival.speedKmh.toFixed(1)}`
  );
  // Continues burning until Rival catches up to gapMeters >= 0
  for (let i = 0; i < 20 && behindRival.distanceMeters < playerCatchDist; i++) {
    playerCatchDist += (400 / 3.6) * 1.15 * 0.1;
    stepRivalBoss(behindRival, playerCatchDist, laneToX(2), PLAYER_Y, 400, [], 12400, false, 0.1, undefined, 'HI', false);
  }
  assert.ok(behindRival.distanceMeters >= playerCatchDist, 'Recovery Counter-Nitro should bring Rival back alongside player');
  assert.equal(behindRival.recoveryNosActive, false, 'Recovery Counter-Nitro should deactivate once back alongside player');
});

test('Rival Active Overtake refuses to park behind player bumper and executes Door-Banging side shoves (<35px Y, 1.3s cooldown)', () => {
  // 1. Active Overtake: Rival closing from behind in the same lane must steer into an open adjacent passing lane
  const passer = createRivalForStage(3, 0, PLAYER_Y);
  const playerLaneX = laneToX(1);
  passer.distanceMeters = 90;
  passer.roadOffsetX = laneToRoadOffset(1);
  passer.targetOffsetX = laneToRoadOffset(1);
  passer.x = playerLaneX;
  const playerDist = 110; // Rival is 20m behind (y = PLAYER_Y + 52px), same lane

  stepRivalBoss(passer, playerDist, playerLaneX, PLAYER_Y, 390, [], 10300, false, 0.1, undefined, 'HI', false);
  assert.notEqual(passer.signalDir, 0, 'Rival should signal lane change when approaching behind player');
  assert.ok(
    Math.abs(passer.targetOffsetX - laneToRoadOffset(1)) >= 33,
    `Rival must pick a clear adjacent passing lane instead of parking behind bumper (targetOffsetX=${passer.targetOffsetX.toFixed(1)})`
  );

  // 2. Door-Banging: side-by-side (<35px vertical diff) triggers aggressive lunge with 1.3s cooldown
  const banger = createRivalForStage(4, 0, PLAYER_Y);
  banger.distanceMeters = 100;
  banger.roadOffsetX = laneToRoadOffset(2); // adjacent lane (~48px beside player in lane 1)
  banger.targetOffsetX = laneToRoadOffset(2);
  banger.x = laneToX(2);
  banger.y = PLAYER_Y;
  banger.doorBangCooldown = 0;

  stepRivalBoss(banger, 100, laneToX(1), PLAYER_Y, 410, [], 10800, false, 0.05, undefined, 'HI', false);
  assert.ok(
    Math.abs((banger.doorBangCooldown ?? 0) - (RIVAL_DOOR_BANG_COOLDOWN_SEC - 0.05)) < 0.02 ||
      Math.abs((banger.doorBangCooldown ?? 0) - RIVAL_DOOR_BANG_COOLDOWN_SEC) < 0.02,
    `Expected ~1.3s Door-Banging cooldown, got ${banger.doorBangCooldown}`
  );
  assert.ok((banger.doorBangLungeTimer ?? 0) > 0, 'Expected active Door-Banging lunge timer');
  assert.ok(banger.x < laneToX(2), 'Rival should lunge laterally toward player during Door-Banging');

  // Verify Door-Banging contact yields rival_shove with strong lateral playerRecoilVx
  const bangImpact = resolveRivalCollision(
    { x: banger.x - 16, y: banger.y, speedKmh: 410, nosActive: true, crashTimer: 0 },
    banger,
    'apex_gt96'
  );
  assert.equal(bangImpact.outcome, 'rival_shove');
  assert.equal(bangImpact.playerDamage, DAMAGE_RIVAL_CLASH);
  assert.ok(Math.abs(bangImpact.playerRecoilVx) >= 200, `Expected strong lateral shove recoil, got ${bangImpact.playerRecoilVx}`);
});

test('Frontal hitbox shrunk 5px per side eliminates phantom crashes and side-by-side touches stay non-fatal', () => {
  const mkCar = (x: number, y: number, kind: 'blue' | 'truck' = 'blue'): TrafficCar => ({
    id: 991,
    kind,
    x,
    roadOffsetX: x - 160,
    y,
    width: kind === 'truck' ? 26 : 22,
    height: kind === 'truck' ? 56 : 36,
    lane: 1,
    targetLane: 1,
    speedKmh: 120,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
  });

  // 1. Direct center hit into rear of civilian blue/yellow car -> non-fatal pinball_impact (never 0 km/h crash)
  const centerRear = resolveCarCollision(
    { x: 160, y: PLAYER_Y, invulnTimer: 0, crashTimer: 0 },
    mkCar(160, PLAYER_Y - 24, 'blue')
  );
  assert.equal(centerRear.outcome, 'pinball_impact');

  // 2. Empty-space / outer-empty graze (dx = 19.5 or 18.5 on 22px car) -> NO phantom hit!
  assert.equal(
    resolveCarCollision({ x: 179.5, y: PLAYER_Y, invulnTimer: 0, crashTimer: 0 }, mkCar(160, PLAYER_Y - 24, 'blue')).outcome,
    'none'
  );
  assert.equal(
    resolveCarCollision({ x: 178.5, y: PLAYER_Y, invulnTimer: 0, crashTimer: 0 }, mkCar(160, PLAYER_Y - 24, 'blue')).outcome,
    'none'
  );

  // 3. Rear corner edge & side-by-side contact on civilian car -> pinball_impact (never explodes)
  const outerEdgeCar = resolveCarCollision(
    { x: 176.5, y: PLAYER_Y, invulnTimer: 0, crashTimer: 0 },
    mkCar(160, PLAYER_Y - 24, 'blue')
  );
  assert.equal(outerEdgeCar.outcome, 'pinball_impact');
  assert.equal(outerEdgeCar.skidDir, 1);

  const sideBySideCar = resolveCarCollision(
    { x: 172, y: PLAYER_Y, invulnTimer: 0, crashTimer: 0 },
    mkCar(160, PLAYER_Y - 4, 'blue')
  );
  assert.equal(sideBySideCar.outcome, 'pinball_impact');
  assert.equal(sideBySideCar.skidDir, 1);

  // 4. Heavy Truck center rear -> rear_crash; outer edge -> non-fatal side_skid
  const centerTruck = resolveCarCollision(
    { x: 160, y: PLAYER_Y, invulnTimer: 0, crashTimer: 0 },
    mkCar(160, PLAYER_Y - 34, 'truck')
  );
  assert.equal(centerTruck.outcome, 'rear_crash');

  const outerEdgeTruck = resolveCarCollision(
    { x: 178.5, y: PLAYER_Y, invulnTimer: 0, crashTimer: 0 },
    mkCar(160, PLAYER_Y - 34, 'truck')
  );
  assert.equal(outerEdgeTruck.outcome, 'side_skid');
  assert.equal(outerEdgeTruck.skidDir, 1);

  // 5. Hit cooldown (0.8s) prevents consecutive frame double-hits
  const cooledCar = mkCar(176.5, PLAYER_Y - 24, 'blue');
  cooledCar.hitCooldown = 0.8;
  assert.equal(
    resolveCarCollision({ x: 176.5, y: PLAYER_Y, invulnTimer: 0, crashTimer: 0 }, cooledCar).outcome,
    'none'
  );
});

test('Solid Player vs Rival and Player vs Police X separation works even during 0.8s hitCooldown and retains 85% speed', () => {
  const rival = createRivalForStage(1, 0, PLAYER_Y);
  rival.hitCooldown = 0.8; // during cooldown, sprites STILL must separate solidly on X!
  rival.roadOffsetX = 0;
  rival.x = 160;
  rival.y = PLAYER_Y;
  const player = { x: 168, y: PLAYER_Y, speedKmh: 300, nosActive: false, crashTimer: 0 };

  const sepRival = separatePlayerVsRival(player, rival, 160, 96, 77, 243);
  assert.equal(sepRival, true);
  assert.ok(
    Math.abs(player.x - rival.x) >= 18,
    `Player and Rival must not overlap on X even during cooldown (${Math.abs(player.x - rival.x)})`
  );
  assert.ok(player.x >= 77 && player.x <= 243);
  assert.ok(Math.abs(rival.roadOffsetX) <= 96 - rival.width * 0.5 - 2);

  // Police collision retains >= 85% player speed and separates solidly even during 0.8s cooldown
  const cop: TrafficCar = {
    id: 1099,
    kind: 'police',
    x: 160,
    roadOffsetX: 0,
    y: PLAYER_Y,
    width: 22,
    height: 36,
    lane: 1,
    targetLane: 1,
    speedKmh: 180,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: false,
    pursuitActive: true,
    flashPhase: 0,
    hp: 60,
    maxHp: 60,
    hitCooldown: 0,
  };
  const copHit = resolvePoliceCollision({ x: 168, y: PLAYER_Y, speedKmh: 300, nosActive: false, crashTimer: 0 }, cop);
  assert.equal(copHit.hit, true);
  assert.ok(copHit.retainedSpeedKmh >= 300 * 0.85, `Expected >=85% retained speed, got ${copHit.retainedSpeedKmh}`);

  cop.hitCooldown = 0.8;
  const p2 = { x: 168, y: PLAYER_Y, crashTimer: 0 };
  const sepCop = separatePlayerVsPolice(p2, cop, 160, 96, 77, 243);
  assert.equal(sepCop, true);
  assert.ok(Math.abs(p2.x - cop.x) >= 18, `Player and Police must separate solidly during cooldown (${Math.abs(p2.x - cop.x)})`);
});

test('Rival vs traffic enforces solid AABB separation (zero ghosting), lateral repulsion inside curbs, and 20% slow for 0.8s', () => {
  const mkTraffic = (id: number, roadOffsetX: number, y: number, kind: 'yellow' | 'truck' = 'yellow'): TrafficCar => ({
    id,
    kind,
    x: 160 + roadOffsetX,
    roadOffsetX,
    y,
    width: kind === 'truck' ? 26 : 22,
    height: kind === 'truck' ? 56 : 36,
    lane: 1,
    targetLane: 1,
    speedKmh: 120,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
  });

  // 1. Unshoved Rival side-rubs civilian car -> separates cleanly out of AABB, pinball-launches civilian car,
  // emits spark flag, slows 20% for 0.8s, and caps Rival self-damage at <= 3 HP with 2s cooldown
  const rival = createRivalForStage(1, 30, PLAYER_Y);
  rival.lateralVx = 0;
  rival.shoveCooldown = 0;
  rival.playerInterventionTimer = 0;
  rival.speedKmh = 300;
  rival.roadOffsetX = 10;
  rival.y = 240;
  const civ = mkTraffic(1001, 16, 240, 'yellow');
  const sideRes = resolveRivalEnvironmentImpact(rival, [civ], [], 160, 96, 'apex_gt96');
  assert.equal(sideRes.impactKind, 'traffic');
  assert.equal(sideRes.lateralSpark, true);
  assert.equal(sideRes.isCriticalCombo, false);
  assert.ok(sideRes.extraDamage >= 1 && sideRes.extraDamage <= 3, `Expected <=3 HP self-damage, got ${sideRes.extraDamage}`);
  assert.equal(rival.trafficCooldown, 2.0);
  assert.equal(civ.pinballLaunched, true);
  assert.equal(civ.playerPinballTimer ?? 0, 0);
  assert.equal(rival.trafficSlowTimer, 0.8);
  assert.ok(rival.speedKmh <= 240.1, `Expected 20% speed drop from 300 -> <=240, got ${rival.speedKmh}`);
  assert.ok(
    Math.abs(rival.roadOffsetX - civ.roadOffsetX) >= (rival.width + civ.width) * 0.5,
    `Expected solid lateral separation >= ${(rival.width + civ.width) * 0.5}, got ${Math.abs(rival.roadOffsetX - civ.roadOffsetX)}`
  );
  assert.ok(Math.abs(rival.roadOffsetX) <= 96 - rival.width * 0.5 - 2);
  assert.ok(Math.abs(civ.roadOffsetX) <= 96 - civ.width * 0.5 - 2);

  // 2. Unshoved Rival directly behind truck bumper -> separated vertically outside AABB (no ghosting through truck), <=3 HP self-damage
  const rivalRear = createRivalForStage(2, 30, PLAYER_Y);
  rivalRear.lateralVx = 0;
  rivalRear.shoveCooldown = 0;
  rivalRear.playerInterventionTimer = 0;
  rivalRear.speedKmh = 320;
  rivalRear.roadOffsetX = 0;
  rivalRear.y = 220;
  const truck = mkTraffic(1002, 0, 200, 'truck');
  const rearRes = resolveRivalEnvironmentImpact(rivalRear, [truck], [], 160, 96, 'ironclad_4x4');
  assert.equal(rearRes.impactKind, 'truck');
  assert.equal(rearRes.isCriticalCombo, false);
  assert.ok(rearRes.extraDamage >= 1 && rearRes.extraDamage <= 3, `Unassisted truck hit must be <=3 HP, got ${rearRes.extraDamage}`);
  assert.ok(
    Math.abs(rivalRear.y - truck.y) >= (rivalRear.height + truck.height) * 0.5,
    `Rival must separate vertically outside truck AABB (${Math.abs(rivalRear.y - truck.y)})`
  );
});

test('Rival 160px forward sensor signals & changes into free lane, or yields behind obstacle when boxed in', () => {
  const mkCarInLane = (id: number, lane: number, y: number): TrafficCar => ({
    id,
    kind: 'yellow',
    x: laneToX(lane),
    roadOffsetX: laneToRoadOffset(lane),
    y,
    width: 22,
    height: 36,
    lane,
    targetLane: lane,
    speedKmh: 110,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
  });

  // 0. Traffic beyond 160px (>160px) does not trigger dodge signal yet
  const farCheck = createRivalForStage(1, 35, PLAYER_Y);
  farCheck.roadOffsetX = laneToRoadOffset(1);
  farCheck.targetOffsetX = laneToRoadOffset(1);
  const farBlocker = mkCarInLane(1009, 1, farCheck.y - 168);
  stepRivalBoss(farCheck, 0, laneToX(3), PLAYER_Y, 340, [farBlocker], 9400, false, 0.05, undefined, 'HI', false);
  assert.equal(farCheck.signalDir, 0);

  // 1. Traffic within 160px in Rival's lane with open adjacent lane -> signals and glides laterally
  const dodger = createRivalForStage(1, 35, PLAYER_Y);
  dodger.roadOffsetX = laneToRoadOffset(1);
  dodger.targetOffsetX = laneToRoadOffset(1);
  const startOff = dodger.roadOffsetX;
  const blocker = mkCarInLane(1010, 1, dodger.y - 140);
  stepRivalBoss(dodger, 0, laneToX(3), PLAYER_Y, 340, [blocker], 9400, false, 0.1, undefined, 'HI', false);
  assert.notEqual(dodger.signalDir, 0, 'Rival should fire turn signal when dodging traffic within 160px');
  assert.equal(dodger.yieldBehindTraffic, false);
  assert.ok(Math.abs(dodger.roadOffsetX - startOff) > 4, 'Rival should glide smoothly toward adjacent open lane');

  // 2. All lanes ahead blocked (traffic across lanes 0,1,2,3) -> Rival yields and slows down smoothly
  const boxed = createRivalForStage(1, 35, PLAYER_Y);
  boxed.roadOffsetX = laneToRoadOffset(1);
  boxed.speedKmh = 340;
  const wall = [0, 1, 2, 3].map((lane, idx) => mkCarInLane(1020 + idx, lane, boxed.y - 120));
  stepRivalBoss(boxed, 0, laneToX(3), PLAYER_Y, 340, wall, 9400, false, 0.2, undefined, 'HI', false);
  assert.equal(boxed.yieldBehindTraffic, true);
  assert.ok(boxed.speedKmh < 320, `Boxed-in Rival should yield/decelerate smoothly, got ${boxed.speedKmh}`);
});

test('High-speed Pinball physics transfers momentum without 0 km/h dead stop, recoils player briefly, and chains into traffic & guardrails', () => {
  const mkCivilian = (id: number, roadOffsetX: number, y: number, kind: 'yellow' | 'blue' = 'yellow'): TrafficCar => ({
    id,
    kind,
    x: 160 + roadOffsetX,
    roadOffsetX,
    y,
    width: 22,
    height: 36,
    lane: 1,
    targetLane: 1,
    speedKmh: 130,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
  });

  // 1. Player Traffic Check hits civilian yellow car from behind at 320 km/h -> retains 92% (-8%), car rockets ahead spinning
  const player = { x: 158, y: PLAYER_Y, speedKmh: 320, recoilVx: 0, recoilTimer: 0 };
  const struck = mkCivilian(1201, 4, PLAYER_Y - 22, 'yellow');
  const nextCar = mkCivilian(1202, 48, PLAYER_Y - 95, 'blue');

  const impact = applyPinballCivilianImpact(player, struck, [struck, nextCar], 160, 96, 77, 243);
  assert.equal(impact.points, 400);
  assert.equal(impact.isTrafficCheck, true);
  assert.ok(Math.abs(player.speedKmh - 320 * 0.92) < 0.01, `Player must lose only 8% speed on Traffic Check, got ${player.speedKmh}`);
  assert.ok((player.recoilTimer ?? 0) > 0 && Math.abs(player.recoilVx ?? 0) >= 100);
  assert.equal(struck.pinballLaunched, true);
  assert.ok(struck.speedKmh > player.speedKmh + 80, `Struck car should rocket ahead of player (${struck.speedKmh} vs ${player.speedKmh})`);
  assert.ok(Math.abs(struck.lateralVx ?? 0) >= 160);
  assert.ok((struck.spinTimer ?? 0) >= 1.0);

  // 2. stepPlayerRecoil moves player smoothly and clears after 0.16s
  const recStep = stepPlayerRecoil(player, 0.05);
  assert.ok(Math.abs(recStep.lateralStepPx) > 3);
  const recEnd = stepPlayerRecoil({ recoilVx: recStep.recoilVx, recoilTimer: 0.02 }, 0.05);
  assert.equal(recEnd.recoilTimer, 0);
  assert.equal(recEnd.recoilVx, 0);

  // 3. stepTrafficCar advances spinAngle and rockets car forward (negative dy) without braking
  const prevY = struck.y;
  stepTrafficCar(struck, player.x, PLAYER_Y, player.speedKmh, 0.1, 160, undefined, undefined, [struck, nextCar]);
  assert.ok(struck.y < prevY, `Pinball-launched car should move forward up screen (${prevY} -> ${struck.y})`);
  assert.notEqual(struck.spinAngle ?? 0, 0);
  assert.equal(struck.isBraking, false);

  // 4. Chain reaction: launched car hits second civilian car -> propagates pinballLaunched & increments playerPileupCount
  nextCar.roadOffsetX = struck.roadOffsetX + 10;
  nextCar.x = 160 + nextCar.roadOffsetX;
  nextCar.y = struck.y - 6;
  const chainEv = resolveTrafficInteractions([struck, nextCar], [], 160, 96, 0.016);
  assert.equal(chainEv.playerPileupCount, 1);
  assert.equal(nextCar.pinballLaunched, true);
  assert.ok(nextCar.speedKmh >= 280);

  // 5. Launched car slamming guardrail marks byPlayer: true
  nextCar.roadOffsetX = 95;
  nextCar.lateralVx = 210;
  nextCar.spinTimer = 0.6;
  const railEv = resolveTrafficInteractions([nextCar], [], 160, 96, 0.016);
  assert.equal(railEv.guardrailWrecks.length, 1);
  assert.equal(railEv.guardrailWrecks[0].byPlayer, true);
  assert.equal(nextCar.wrecked, true);
});

test('Takedown Duel rules: 2.5x scaled Rival HP (260..550), 200 HP player, dual victory conditions, and Pinball Combo critical hits (25-35 HP)', () => {
  // 1. Scaled Rival HP & Duel constants
  assert.equal(RIVAL_BOSSES[1].maxHp, 260);
  assert.equal(RIVAL_BOSSES[2].maxHp, 330);
  assert.equal(RIVAL_BOSSES[3].maxHp, 400);
  assert.equal(RIVAL_BOSSES[8].maxHp, 550);
  assert.equal(PLAYER_TAKEDOWN_MAX_HP, 200);
  assert.equal(RIVAL_TAKEDOWN_BONUS_POINTS, 5000);
  assert.equal(FINISH_LINE_VICTORY_BONUS_POINTS, 3000);

  // 2. Dual Victory & Damage Defeat evaluation
  assert.equal(
    evaluateTakedownOutcome({
      playerHp: 120,
      rivalHp: 0,
      rivalDestroyed: true,
      playerDistanceMeters: 5000,
      rivalDistanceMeters: 5020,
      stageDistanceMeters: 9400,
    }),
    'ko_victory'
  );
  assert.equal(
    evaluateTakedownOutcome({
      playerHp: 150,
      rivalHp: 90,
      rivalDestroyed: false,
      playerDistanceMeters: 9405,
      rivalDistanceMeters: 9380,
      stageDistanceMeters: 9400,
    }),
    'finish_victory'
  );
  assert.equal(
    evaluateTakedownOutcome({
      playerHp: 150,
      rivalHp: 90,
      rivalDestroyed: false,
      playerDistanceMeters: 9350,
      rivalDistanceMeters: 9405,
      stageDistanceMeters: 9400,
    }),
    'rival_escaped'
  );
  assert.equal(
    evaluateTakedownOutcome({
      playerHp: 0,
      rivalHp: 180,
      rivalDestroyed: false,
      playerDistanceMeters: 4200,
      rivalDistanceMeters: 4210,
      stageDistanceMeters: 9400,
    }),
    'player_destroyed'
  );

  // 3. Player-launched Pinball car hitting Rival triggers massive critical combo (25..35 HP) even if self-trafficCooldown active
  const rivalCombo = createRivalForStage(1, 30, PLAYER_Y);
  rivalCombo.trafficCooldown = 1.8; // still on 2s self-collision cooldown
  rivalCombo.roadOffsetX = 12;
  rivalCombo.y = 220;
  const playerMissile: TrafficCar = {
    id: 1401,
    kind: 'yellow',
    x: 176,
    roadOffsetX: 16,
    y: 222,
    width: 22,
    height: 36,
    lane: 2,
    targetLane: 2,
    speedKmh: 380,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
    pinballLaunched: true,
    playerPinballTimer: 1.5,
    shovedByPlayerTimer: 1.5,
  };
  const comboHit = resolveRivalEnvironmentImpact(rivalCombo, [playerMissile], [], 160, 96, 'apex_gt96');
  assert.equal(comboHit.isCriticalCombo, true);
  assert.ok(comboHit.extraDamage >= 25 && comboHit.extraDamage <= 35, `Expected 25-35 HP, got ${comboHit.extraDamage}`);
  assert.equal(rivalCombo.hp, 260 - comboHit.extraDamage);

  // 4. Player shoving Rival into traffic within 1.5s window also triggers 25..35 HP critical combo
  const shovedRival = createRivalForStage(2, 30, PLAYER_Y);
  shovedRival.playerInterventionTimer = 1.2;
  shovedRival.roadOffsetX = -10;
  shovedRival.y = 240;
  const normalCiv: TrafficCar = {
    ...playerMissile,
    id: 1402,
    roadOffsetX: -14,
    x: 146,
    y: 240,
    speedKmh: 120,
    pinballLaunched: false,
    playerPinballTimer: 0,
    shovedByPlayerTimer: 0,
  };
  const shoveHit = resolveRivalEnvironmentImpact(shovedRival, [normalCiv], [], 160, 96, 'ironclad_4x4');
  assert.equal(shoveHit.isCriticalCombo, true);
  assert.ok(shoveHit.extraDamage >= 25 && shoveHit.extraDamage <= 35, `Expected 25-35 HP, got ${shoveHit.extraDamage}`);
});

test('Unified 200 HP integrity system scales base damages by difficulty (0.75x/1.0x/1.25x), separates side vs rear hitZones, and supports Repair & Nemesis 28 HP strike', () => {
  assert.equal(PLAYER_MAX_HP, 200);
  assert.equal(DAMAGE_CIV_SIDE, 7);
  assert.equal(DAMAGE_CIV_REAR, 15);
  assert.equal(DAMAGE_TRUCK_SIDE, 16);
  assert.equal(DAMAGE_TRUCK_REAR, 35);
  assert.equal(DAMAGE_RIVAL_CLASH, 10);
  assert.equal(DAMAGE_POLICE_RAM, 16);
  assert.equal(DAMAGE_NEMESIS_STRIKE, 28);

  // Difficulty multipliers: NOVATO=0.75x, RUA=1.0x, PRO=1.25x
  assert.equal(computeScaledPlayerDamage(DAMAGE_TRUCK_REAR, 'standard', 'easy'), 26);
  assert.equal(computeScaledPlayerDamage(DAMAGE_TRUCK_REAR, 'standard', 'medium'), 35);
  assert.equal(computeScaledPlayerDamage(DAMAGE_TRUCK_REAR, 'gradual', 'medium'), 35);
  assert.equal(computeScaledPlayerDamage(DAMAGE_TRUCK_REAR, 'standard', 'hard'), 44);
  assert.equal(computeScaledPlayerDamage(DAMAGE_CIV_SIDE, 'standard', 'easy'), 5);
  assert.equal(computeScaledPlayerDamage(DAMAGE_CIV_SIDE, 'standard', 'hard'), 9);

  // Civilian side brush vs center rear hitZone + speed retention
  const civ: TrafficCar = {
    id: 1501,
    kind: 'yellow',
    x: 160,
    roadOffsetX: 0,
    y: PLAYER_Y - 22,
    width: 22,
    height: 36,
    lane: 1,
    targetLane: 1,
    speedKmh: 120,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
  };
  const rearCol = resolveCarCollision({ x: 160, y: PLAYER_Y, invulnTimer: 0, crashTimer: 0 }, civ);
  assert.equal(rearCol.outcome, 'pinball_impact');
  assert.equal(rearCol.hitZone, 'rear');

  const sideCol = resolveCarCollision(
    { x: 172, y: PLAYER_Y, invulnTimer: 0, crashTimer: 0 },
    { ...civ, y: PLAYER_Y - 4 }
  );
  assert.equal(sideCol.outcome, 'pinball_impact');
  assert.equal(sideCol.hitZone, 'side');

  const cornerCol = resolveCarCollision(
    { x: 176.5, y: PLAYER_Y, invulnTimer: 0, crashTimer: 0 },
    civ
  );
  assert.equal(cornerCol.outcome, 'pinball_impact');
  assert.equal(cornerCol.hitZone, 'pit');

  const latPlayer = { x: 172, y: PLAYER_Y, speedKmh: 300, recoilVx: 0, recoilTimer: 0 };
  applyPinballCivilianImpact(latPlayer, { ...civ }, [civ], 160, 96, 77, 243, { isLateral: true });
  assert.equal(latPlayer.speedKmh, 270, 'Lateral civilian brush keeps 90% speed');

  // Rival lateral clash deals 10 HP base counter-damage; rear ram deals 0 HP
  const rival = createRivalForStage(1, 0, PLAYER_Y);
  const sideRival = resolveRivalCollision(
    { x: rival.x + 12, y: rival.y, speedKmh: 340, nosActive: false, crashTimer: 0 },
    rival
  );
  assert.equal(sideRival.playerDamage, 10);
  const rearRival = resolveRivalCollision(
    { x: rival.x, y: rival.y + 18, speedKmh: 380, nosActive: true, crashTimer: 0 },
    rival
  );
  assert.equal(rearRival.playerDamage, 0);

  // Repair wrench pickup works even during invulnerability
  const repairHazard: RoadHazard = {
    id: 1502,
    kind: 'repair',
    x: 160,
    roadOffsetX: 0,
    y: PLAYER_Y,
    width: 16,
    height: 18,
    active: true,
    triggered: false,
  };
  assert.equal(
    resolveHazardCollision({ x: 160, y: PLAYER_Y, invulnTimer: 1.0, crashTimer: 0 }, repairHazard),
    'repair_pickup'
  );

  // Nemesis deals 28 HP with 1.1s playerHitCooldown
  const bounds = getEffectiveRoadBounds(1, 0.2, false);
  const nem = createInitialNemesisState();
  nem.phase = 'duel';
  nem.timer = 10;
  nem.hp = 100;
  nem.maxHp = 100;
  nem.shoveCooldown = 0;
  nem.hitCooldown = 0;
  nem.playerHitCooldown = 0;
  nem.roadOffsetX = 12;
  nem.x = bounds.center + 12;
  nem.y = PLAYER_Y;
  const hit1 = stepNemesisState(
    nem,
    { x: bounds.center, y: PLAYER_Y, speedKmh: 360, fuel: 80, crashTimer: 0, skidDir: 0 },
    0,
    bounds,
    [],
    [],
    0.05
  );
  assert.equal(hit1.playerDamage, 28);
  assert.ok((nem.playerHitCooldown ?? 0) > 1.0);

  // At 0.85s later: Nemesis hitCooldown (0.8s) expired, but playerHitCooldown (1.1s) blocks another 28 HP strike!
  nem.hitCooldown = 0;
  nem.shoveCooldown = 0;
  nem.playerHitCooldown = 0.25;
  nem.x = bounds.center + 10;
  nem.roadOffsetX = 10;
  nem.y = PLAYER_Y;
  const hit2 = stepNemesisState(
    nem,
    { x: bounds.center, y: PLAYER_Y, speedKmh: 360, fuel: 80, crashTimer: 0, skidDir: 0 },
    0,
    bounds,
    [],
    [],
    0.05
  );
  assert.equal(hit2.playerHitSpark, true);
  assert.equal(hit2.playerDamage, 0);
});

test('Near-Miss Nitro Chaining adds +25% NOS even while active and escalates NITRO CHAIN x2/x3 bonus points', () => {
  assert.equal(NOS_NEAR_MISS_CHARGE, 25);

  // Inactive Nitro: regular FINA! +NOS (+25%, 250 pts, chain 0, 0 heal)
  const inactive = applyNearMissNitroChain(40, false, 0, 1);
  assert.equal(inactive.nos, 65);
  assert.equal(inactive.chainCount, 0);
  assert.equal(inactive.points, 250);
  assert.equal(inactive.label, 'FINA! +NOS');
  assert.equal(inactive.isChain, false);
  assert.equal(inactive.healHp, 0);

  // Active Nitro: 1st near-miss -> +25% NOS, NITRO CHAIN x2! (500 pts, 0 heal)
  const chain1 = applyNearMissNitroChain(50, true, 0, 1);
  assert.equal(chain1.nos, 75);
  assert.equal(chain1.chainCount, 2);
  assert.equal(chain1.points, 500);
  assert.equal(chain1.label, 'NITRO CHAIN x2! +NOS');
  assert.equal(chain1.isChain, true);
  assert.equal(chain1.healHp, 0);

  // Active Nitro: 2nd+ near-miss -> caps at 100%, NITRO CHAIN x3! +6 HP (750 pts)
  const chain2 = applyNearMissNitroChain(85, true, chain1.chainCount, 1);
  assert.equal(chain2.nos, 100);
  assert.equal(chain2.chainCount, 3);
  assert.equal(chain2.points, 750);
  assert.equal(chain2.label, `NITRO CHAIN x3! +${NITRO_CHAIN_HEAL_HP} HP`);
  assert.equal(chain2.healHp, 6);
});

test('Directional collisions (Traffic Check, PIT Maneuver, Door-Grinding) and Zero-Overlap solid separation work cleanly', () => {
  const civ: TrafficCar = {
    id: 1701,
    kind: 'blue',
    x: 160,
    roadOffsetX: 0,
    y: PLAYER_Y - 22,
    width: 22,
    height: 36,
    lane: 1,
    targetLane: 1,
    speedKmh: 130,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
  };

  // PIT Maneuver on civilian rear 25% corner: 500 pts, 92% speed retention, heavy angular spin
  const pitPlayer = { x: 174, y: PLAYER_Y, speedKmh: 300, recoilVx: 0, recoilTimer: 0 };
  const pitCol = resolveCarCollision({ x: pitPlayer.x, y: pitPlayer.y, invulnTimer: 0, crashTimer: 0 }, civ);
  assert.equal(pitCol.outcome, 'pinball_impact');
  assert.equal(pitCol.hitZone, 'pit');
  const pitRes = applyPinballCivilianImpact(pitPlayer, civ, [civ], 160, 96, 77, 243, { isPit: true });
  assert.equal(pitRes.points, 500);
  assert.equal(pitRes.isPitManeuver, true);
  assert.ok(Math.abs(pitPlayer.speedKmh - 276) < 0.01);
  assert.ok((civ.spinTimer ?? 0) >= 1.3);

  // Zero-overlap enforcement between Player and Traffic even during hitCooldown
  const overlappedCar: TrafficCar = { ...civ, id: 1702, x: 164, roadOffsetX: 4, y: PLAYER_Y, hitCooldown: 0.5 };
  const playerBox = { x: 160, y: PLAYER_Y, crashTimer: 0 };
  const sepApplied = separatePlayerVsTraffic(playerBox, overlappedCar, 160, 96, 77, 243);
  assert.equal(sepApplied, true);
  assert.ok(Math.abs(playerBox.x - overlappedCar.x) >= 18, `Expected solid lateral separation, got gap=${Math.abs(playerBox.x - overlappedCar.x)}`);

  // Door-Grinding emits sparks & chip damage when Player & Rival/Nemesis rub doors
  const grind = stepDoorGrinding({
    playerX: 160,
    playerY: PLAYER_Y,
    targetX: 183,
    targetY: PLAYER_Y + 4,
    targetWidth: 22,
    playerSteerInput: 1,
    targetSteerInput: -1,
    dt: 0.1,
  });
  assert.equal(grind.grinding, true);
  assert.ok(grind.targetChipDamage > 0);
  assert.ok(grind.playerChipDamage > 0);
});

test('Progressive HP visual degradation covers clean (100-60%), steam (59-35%), smoke (34-15%), and fire (<15%)', () => {
  assert.equal(getHpDegradationStage(200, 200), 'clean');
  assert.equal(getHpDegradationStage(120, 200), 'clean'); // 60%
  assert.equal(getHpDegradationStage(118, 200), 'steam'); // 59%
  assert.equal(getHpDegradationStage(70, 200), 'steam'); // 35%
  assert.equal(getHpDegradationStage(68, 200), 'smoke'); // 34%
  assert.equal(getHpDegradationStage(30, 200), 'smoke'); // 15%
  assert.equal(getHpDegradationStage(28, 200), 'fire'); // 14%
  assert.equal(getHpDegradationStage(5, 200), 'fire');
});

test('Armored Nemesis (380 HP) spawns >=220px clear, is traffic-immortal, takes Traffic Check missile damage, telegraphs 0.45s before Side-Ram, and separates cleanly', () => {
  const bounds = getEffectiveRoadBounds(1, 0.25, false);
  const blocker: TrafficCar = {
    id: 1801,
    kind: 'truck',
    x: bounds.center + laneToRoadOffset(1),
    roadOffsetX: laneToRoadOffset(1),
    y: PLAYER_Y + 20,
    width: 26,
    height: 56,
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
  };
  const spawn = findCleanNemesisSpawnOffset([blocker], bounds.extraHalfWidth, PLAYER_Y + 72, 1);
  assert.ok(Math.abs(spawn.roadOffsetX - blocker.roadOffsetX) >= 48, 'Spawn should pick a clear lane away from truck');

  const nem = createInitialNemesisState();
  nem.phase = 'duel';
  nem.timer = 15;
  nem.hp = 380;
  nem.maxHp = 380;
  nem.roadOffsetX = 0;
  nem.x = bounds.center;
  nem.y = PLAYER_Y;
  nem.sideRamCooldown = 0.02;

  // Civilian non-player car colliding with Nemesis causes 0 HP self-damage to Nemesis
  const regularCiv: TrafficCar = {
    ...blocker,
    id: 1802,
    kind: 'yellow',
    width: 22,
    height: 36,
    roadOffsetX: 6,
    x: bounds.center + 6,
    y: PLAYER_Y - 12,
  };
  const step1 = stepNemesisState(
    nem,
    { x: bounds.center - 60, y: PLAYER_Y, speedKmh: 380, fuel: 80, crashTimer: 0, skidDir: 0 },
    0,
    bounds,
    [regularCiv],
    [],
    0.05
  );
  assert.equal(nem.hp, 380, 'Nemesis must take 0 HP damage from unassisted civilian traffic');
  assert.equal(step1.knockedTraffic, true);
  assert.equal(step1.startedSideRamTelegraph, true);
  assert.ok((nem.sideRamTelegraphTimer ?? 0) > 0.35);

  // Advance past 0.45s telegraph -> Side-Ram launches toward player
  let launched = false;
  for (let i = 0; i < 12; i++) {
    const s = stepNemesisState(
      nem,
      { x: bounds.center - 50, y: PLAYER_Y, speedKmh: 390, fuel: 80, crashTimer: 0, skidDir: 0 },
      0,
      bounds,
      [],
      [],
      0.05
    );
    if (s.launchedSideRam) launched = true;
  }
  assert.equal(launched, true);

  // Player-launched Traffic Check missile damages Nemesis (~42 HP)
  const missile: TrafficCar = {
    ...regularCiv,
    id: 1803,
    roadOffsetX: nem.roadOffsetX,
    x: nem.x,
    y: nem.y,
    pinballLaunched: true,
    playerPinballTimer: 1.4,
    shovedByPlayerTimer: 1.4,
  };
  const missileStep = stepNemesisState(
    nem,
    { x: bounds.center - 65, y: PLAYER_Y, speedKmh: 400, fuel: 80, crashTimer: 0, skidDir: 0 },
    0,
    bounds,
    [missile],
    [],
    0.05
  );
  assert.equal(missileStep.trafficMissileHit, true);
  assert.ok(nem.hp < 380 && nem.hp <= 345, `Expected Traffic Check missile to damage Nemesis, got hp=${nem.hp}`);

  // Zero-overlap separation between Player and Nemesis
  nem.x = bounds.center + 5;
  nem.roadOffsetX = 5;
  nem.y = PLAYER_Y;
  const pBox = { x: bounds.center, y: PLAYER_Y, crashTimer: 0 };
  const nemSep = separatePlayerVsNemesis(pBox, nem, bounds.center, bounds.extraHalfWidth + 80, bounds.left + 13, bounds.right - 13);
  assert.equal(nemSep, true);
  assert.ok(Math.abs(pBox.x - nem.x) >= 18);
});

test('Rival PIT Maneuver, 5s Revenge Mode & Revenge Shunt, and Named Takedown flavors work correctly', () => {
  // 1. Rear-corner hit on Rival triggers PIT Maneuver with 0 player HP damage
  const rival = createRivalForStage(3, 0, PLAYER_Y);
  const pitHit = resolveRivalCollision(
    { x: rival.x + 15, y: rival.y + 18, speedKmh: 390, nosActive: false, crashTimer: 0 },
    rival,
    'apex_gt96'
  );
  assert.equal(pitHit.outcome, 'pit_maneuver');
  assert.equal(pitHit.pitManeuver, true);
  assert.equal(pitHit.playerDamage, 0);
  assert.ok(pitHit.damage >= 20);

  // 2. Active Revenge Mode (5s) accelerates Rival alongside and fires Revenge Shunt
  rival.distanceMeters = 88;
  rival.revengeTimer = 5.0;
  rival.shoveCooldown = 0;
  rival.doorBangCooldown = 0;
  rival.hitCooldown = 0;
  rival.roadOffsetX = -20;
  rival.x = 140;
  rival.y = PLAYER_Y;
  stepRivalBoss(rival, 100, 160, PLAYER_Y, 390, [], 10400, false, 0.1, 0, 'HI', false);
  assert.equal(rival.revengeShuntActive, true);
  const shunt = resolveRivalCollision(
    { x: rival.x + 8, y: rival.y, speedKmh: 380, nosActive: false, crashTimer: 0 },
    rival,
    'apex_gt96'
  );
  assert.equal(shunt.outcome, 'rival_shove');
  assert.equal(shunt.revengeShunt, true);

  // 3. Named Takedown classifier matches Wall / Traffic / PIT / Revenge
  assert.equal(classifyTakedownFlavor({ causeHint: 'wall' }), 'wall');
  assert.equal(classifyTakedownFlavor({ causeHint: 'traffic' }), 'traffic');
  assert.equal(classifyTakedownFlavor({ spinTimer: 0.6 }), 'pit');
  assert.equal(classifyTakedownFlavor({ hitPlayerRecentlyTimer: 2.5 }), 'revenge');
});

test('HP Repair Power-Ups spawn cleanly by threshold/distance, pull magnetically (+14px), and cap healing at 200 HP', () => {
  // 1. Calibrated constants verification
  assert.equal(REPAIR_SPAWN_HP_THRESHOLD, 185);
  assert.equal(REPAIR_HEAL_HP, 45);
  assert.equal(REPAIR_SPAWN_INTERVAL_METERS, 1100);
  assert.equal(SUPER_REPAIR_SPAWN_HP_THRESHOLD, 80);
  assert.equal(SUPER_REPAIR_HEAL_HP, 90);
  assert.equal(SUPER_REPAIR_MAX_PER_RACE, 2);
  assert.equal(SUPER_REPAIR_INVULN_SEC, 2.0);
  assert.equal(REPAIR_MAGNET_MARGIN_PX, 14);
  assert.equal(NEMESIS_KO_HEAL_HP, 75);
  assert.equal(AGGRESSION_SPECIAL_HEAL_HP, 12);
  assert.equal(NITRO_CHAIN_HEAL_HP, 6);

  // 2. Regular Repair spawn rules (<185 HP, ~1.1 km interval) across arcade/takedown/endless
  assert.equal(
    shouldSpawnRegularRepair({
      hp: 190,
      distanceMeters: 1200,
      nextRepairDistanceMeters: 1100,
      mode: 'arcade',
      progress: 0.2,
    }),
    false
  );
  assert.equal(
    shouldSpawnRegularRepair({
      hp: 170,
      distanceMeters: 900,
      nextRepairDistanceMeters: 1100,
      mode: 'takedown',
      progress: 0.1,
    }),
    false
  );
  assert.equal(
    shouldSpawnRegularRepair({
      hp: 170,
      distanceMeters: 1100,
      nextRepairDistanceMeters: 1100,
      mode: 'endless',
      progress: 0.99,
    }),
    true
  );

  // 3. Super Repair spawn rules (<80 HP, capped at max 2 per race, respects spacing)
  assert.equal(
    shouldSpawnSuperRepair({
      hp: 85,
      superSpawnsInRace: 0,
      distanceMeters: 600,
      lastSuperSpawnDistanceMeters: -500,
      mode: 'arcade',
      progress: 0.1,
    }),
    false
  );
  assert.equal(
    shouldSpawnSuperRepair({
      hp: 65,
      superSpawnsInRace: 1,
      distanceMeters: 1500,
      lastSuperSpawnDistanceMeters: 900,
      mode: 'takedown',
      progress: 0.2,
    }),
    true
  );
  assert.equal(
    shouldSpawnSuperRepair({
      hp: 55,
      superSpawnsInRace: 2,
      distanceMeters: 3500,
      lastSuperSpawnDistanceMeters: 1500,
      mode: 'endless',
      progress: 0.4,
    }),
    false
  );

  // 4. Magnetic +14px pickup captures items slightly offset from car edges and pulls them in smoothly
  const superHazard: RoadHazard = {
    id: 2001,
    kind: 'super_repair',
    x: 160 + 28, // normal halfW sum is 10 + 9 = 19px; +28px is inside 19 + 14 = 33px magnetic box
    roadOffsetX: 28,
    y: PLAYER_Y,
    width: 18,
    height: 18,
    active: true,
    triggered: false,
  };
  assert.equal(
    resolveHazardCollision({ x: 160, y: PLAYER_Y, invulnTimer: 0, crashTimer: 0 }, superHazard),
    'super_repair_pickup'
  );
  const pulled = stepMagneticRepairPickup(
    { x: 160, y: PLAYER_Y, crashTimer: 0 },
    superHazard,
    160,
    0.016
  );
  assert.equal(pulled, true);
  assert.ok(superHazard.x < 160 + 28, 'Magnetic pull moves super repair toward player');

  // Outside +14px magnetic box returns none
  const farRepair: RoadHazard = {
    id: 2002,
    kind: 'repair',
    x: 160 + 40,
    roadOffsetX: 40,
    y: PLAYER_Y,
    width: 18,
    height: 18,
    active: true,
    triggered: false,
  };
  assert.equal(
    resolveHazardCollision({ x: 160, y: PLAYER_Y, invulnTimer: 0, crashTimer: 0 }, farRepair),
    'none'
  );

  // 5. applyPlayerHeal clamps cleanly to PLAYER_MAX_HP (200 HP)
  const regularHeal = applyPlayerHeal(120, PLAYER_MAX_HP, REPAIR_HEAL_HP);
  assert.equal(regularHeal.hp, 165);
  assert.equal(regularHeal.healed, 45);

  const cappedHeal = applyPlayerHeal(165, PLAYER_MAX_HP, SUPER_REPAIR_HEAL_HP);
  assert.equal(cappedHeal.hp, 200);
  assert.equal(cappedHeal.healed, 35);

  const nemesisHeal = applyPlayerHeal(90, PLAYER_MAX_HP, NEMESIS_KO_HEAL_HP);
  assert.equal(nemesisHeal.hp, 165);
  assert.equal(nemesisHeal.healed, 75);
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
  // Stage 1 is a pack race (finish_1st)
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

  // Stage 3 is a solo escape race (target_time = 140s)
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

test('Campaign HP healing and repair spawn thresholds are stricter only in arcade mode', () => {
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

  // Regular repair only spawns in Campaign when HP < 130 (< 65% of 200 HP) and distance >= 2200m
  assert.equal(
    shouldSpawnRegularRepair({
      hp: 135,
      distanceMeters: 2500,
      nextRepairDistanceMeters: 2200,
      mode: 'arcade',
      progress: 0.4,
    }),
    false
  );
  assert.equal(
    shouldSpawnRegularRepair({
      hp: 129,
      distanceMeters: 2200,
      nextRepairDistanceMeters: 2200,
      mode: 'arcade',
      progress: 0.4,
    }),
    true
  );
  // Takedown keeps generous < 185 HP threshold
  assert.equal(
    shouldSpawnRegularRepair({
      hp: 150,
      distanceMeters: 1200,
      nextRepairDistanceMeters: 1100,
      mode: 'takedown',
      progress: 0.4,
    }),
    true
  );
});

test('Campaign Nemesis duel lasts 35s and deals 34 HP base strike damage', () => {
  const duelState = createInitialNemesisState();
  duelState.phase = 'duel';
  duelState.timer = CAMPAIGN_NEMESIS_DUEL_SECONDS;
  duelState.x = 160;
  duelState.roadOffsetX = 0;
  duelState.y = PLAYER_Y;
  duelState.hp = 380;
  duelState.playerHitCooldown = 0;

  const bounds = getEffectiveRoadBounds(1, 0);
  const res = stepNemesisState(
    duelState,
    {
      x: 170,
      y: PLAYER_Y,
      speedKmh: 360,
      fuel: 80,
      crashTimer: 0,
      skidDir: 0,
      nosActive: false,
    },
    0,
    bounds,
    [],
    [],
    0.016,
    'apex_gt96',
    {
      duelDurationSec: CAMPAIGN_NEMESIS_DUEL_SECONDS,
      strikeDamage: CAMPAIGN_NEMESIS_STRIKE_DAMAGE,
    }
  );
  assert.equal(res.playerDamage, CAMPAIGN_NEMESIS_STRIKE_DAMAGE);
  assert.ok(duelState.timer > 34 && duelState.timer < 35);
});

test('Passo 4C-1.0a: Roadblock clearance zone blocks civilian spawns and approaching civilians change to open lane or stop without passing through', () => {
  const rb0: TrafficCar = {
    id: 1,
    kind: 'police',
    x: laneToX(0),
    roadOffsetX: laneToRoadOffset(0),
    y: 40,
    width: 22,
    height: 36,
    lane: 0,
    targetLane: 0,
    speedKmh: 0,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: true,
    pursuitActive: true,
    flashPhase: 0,
    isRoadblockCruiser: true,
  };
  const rb1: TrafficCar = {
    ...rb0,
    id: 2,
    x: laneToX(1),
    roadOffsetX: laneToRoadOffset(1),
    lane: 1,
    targetLane: 1,
  };
  const rb2: TrafficCar = {
    ...rb0,
    id: 3,
    x: laneToX(2),
    roadOffsetX: laneToRoadOffset(2),
    lane: 2,
    targetLane: 2,
  };

  // 1. Spawn is blocked on top of or immediately before/around an active roadblock
  assert.equal(isNearActiveRoadblock([rb0, rb1, rb2], [], -56), true);
  assert.equal(canSpawnInLane([rb0, rb1, rb2], -56, 3, laneToRoadOffset(3), []), false);
  assert.equal(canSpawnInLane([rb0, rb1, rb2], 120, 3, laneToRoadOffset(3), []), false);

  // 2. Civilian car approaching blocked lane 2 steers into open breach lane 3
  const civSwitch: TrafficCar = {
    id: 10,
    kind: 'yellow',
    x: laneToX(2),
    roadOffsetX: laneToRoadOffset(2),
    y: 210,
    width: 22,
    height: 36,
    lane: 2,
    targetLane: 2,
    speedKmh: 150,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
  };
  const trafficWithSwitch = [rb0, rb1, rb2, civSwitch];
  for (let step = 0; step < 30; step++) {
    stepTrafficCar(civSwitch, laneToX(3), PLAYER_Y, 220, 0.03, 160, undefined, undefined, trafficWithSwitch, []);
  }
  assert.equal(civSwitch.targetLane, 3);
  assert.ok(
    civSwitch.roadOffsetX > laneToRoadOffset(2) + 15,
    `Expected civilian to shift toward open lane 3, got roadOffsetX=${civSwitch.roadOffsetX}`
  );

  // 3. Boxed-in civilian car directly behind roadblock cruiser brakes to 0 km/h and never passes through it
  const civBlocked: TrafficCar = {
    ...civSwitch,
    id: 11,
    x: laneToX(0),
    roadOffsetX: laneToRoadOffset(0),
    y: 88,
    lane: 0,
    targetLane: 0,
    speedKmh: 140,
  };
  const sideBlocker: TrafficCar = {
    ...civSwitch,
    id: 12,
    x: laneToX(1),
    roadOffsetX: laneToRoadOffset(1),
    y: 86,
    lane: 1,
    targetLane: 1,
    speedKmh: 0,
  };
  const allCars = [rb0, rb1, rb2, civBlocked, sideBlocker];
  for (let step = 0; step < 45; step++) {
    for (const c of allCars) {
      stepTrafficCar(c, laneToX(3), PLAYER_Y, 240, 0.03, 160, undefined, undefined, allCars, []);
    }
    resolveTrafficInteractions(allCars, [], 160, 96, 0.03);
    assert.ok(
      civBlocked.y >= rb0.y + (civBlocked.height + rb0.height) * 0.5,
      `Civilian car must never pass through roadblock cruiser (civ.y=${civBlocked.y}, rb.y=${rb0.y})`
    );
  }
  assert.equal(civBlocked.speedKmh, 0);
});

test('Passo 4C-1.0a: Narrowed sections always keep at least 1 active navigable lane free', () => {
  const narrowedAllowedLanes = [1, 2];
  const carInLane1: TrafficCar = {
    id: 21,
    kind: 'yellow',
    x: laneToX(1),
    roadOffsetX: laneToRoadOffset(1),
    y: -40,
    width: 22,
    height: 36,
    lane: 1,
    targetLane: 1,
    speedKmh: 140,
    signalDir: 0,
    signalTimer: 0,
    changingLane: false,
    hasChangedLane: true,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
  };

  // With lane 1 occupied in a narrowed 2-lane section ([1, 2]), lane 2 cannot be spawned in the same passing band
  assert.equal(
    canSpawnInLane([carInLane1], -56, 2, laneToRoadOffset(2), [], false, narrowedAllowedLanes),
    false
  );
  // Center-straddling truck (roadOffsetX = 0) is also forbidden in a 2-lane narrowed stretch
  assert.equal(
    canSpawnInLane([], -76, 1, 0, [], true, narrowedAllowedLanes),
    false
  );
  // Convoy companion is disabled when allowedLanes has only 2 lanes
  assert.equal(
    pickConvoyCompanionSlot(1, -76, narrowedAllowedLanes, [carInLane1], [], false),
    null
  );
  // Once the car in lane 1 is far enough down the track (> 175px away), lane 2 can spawn again
  const farCarInLane1: TrafficCar = { ...carInLane1, y: 150 };
  assert.equal(
    canSpawnInLane([farCarInLane1], -56, 2, laneToRoadOffset(2), [], false, narrowedAllowedLanes),
    true
  );
});

test('Passo 4C-1.0a: Vehicle Z-order sorts player, civilian traffic, pursuing police, and roadblock cruisers by vertical base Y', () => {
  const roadblockCruiser = { id: 101, kind: 'roadblock', y: 180, height: 36 }; // baseY = 198
  const civilianTruck = { id: 102, kind: 'truck', y: 174, height: 64 }; // baseY = 206
  const playerCar = { id: 103, kind: 'player', y: 418, height: 40 }; // baseY = 438
  const rearChaserCop = { id: 104, kind: 'police', y: 426, height: 36 }; // baseY = 444

  assert.equal(getVehicleBaseY(roadblockCruiser), 198);
  assert.equal(getVehicleBaseY(civilianTruck), 206);
  assert.equal(getVehicleBaseY(playerCar), 438);
  assert.equal(getVehicleBaseY(rearChaserCop), 444);

  const sorted = sortVehiclesByBaseY([rearChaserCop, playerCar, civilianTruck, roadblockCruiser]);
  assert.deepEqual(
    sorted.map((v) => v.id),
    [101, 102, 103, 104]
  );
});






