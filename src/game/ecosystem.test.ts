import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CHECKPOINT_TIME_BONUS_SEC,
  EMP_FAILURE_DURATION_SEC,
  EMP_HELI_WARNING_SEC,
  EMP_SPEED_CAP_MULT,
  JUMP_RAMP_MIN_SPEED_KMH,
  TANKER_BLAST_RADIUS_PX,
} from './constants';
import {
  ALL_TRAFFIC_VARIANTS,
  TRAFFIC_VARIANT_CATALOG,
  applyEmpFailureToPlayer,
  applyEmpSpeedCap,
  computeCheckpointPositions,
  computeEffectivePoliceStarLevel,
  computeTankerExplosionChain,
  createEmpHelicopterState,
  getInitialCheckpointTimeSec,
  getPlayerJumpScale,
  getPlayerJumpShadowOffset,
  getRegionalTrafficPool,
  isCheckpointTimerMode,
  isPlayerAirborne,
  launchPlayerFromJumpRamp,
  pickPoliceUnitTier,
  pickRegionalTrafficVariant,
  stepCheckpointTimer,
  stepEmpHelicopter,
  stepPlayerJumpArc,
  trackSupportsJumpRamps,
} from './ecosystem';
import { BONUS_TRACK_ORDER, STAGE_ORDER } from './stages';
import { AnyTrackId, PlayerState, TrafficCar } from './types';

function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    x: 160,
    y: 440,
    vx: 0,
    speedKmh: 360,
    rpm: 0.72,
    gear: 'HI',
    transmission: 'MANUAL',
    fuel: 100,
    hp: 200,
    maxHp: 200,
    trafficDamageIframeTimer: 0,
    invulnTimer: 0,
    crashTimer: 0,
    skidTimer: 0,
    skidDir: 0,
    skidRecoveryProgress: 0,
    steerAngle: 0,
    scrapeCooldown: 0,
    nos: 80,
    nosActive: false,
    oilSlipTimer: 0,
    isBraking: false,
    isDecelerating: false,
    z: 0,
    vz: 0,
    airborneRollAngle: 0,
    stuntFlipActive: false,
    stuntFlipRewarded: false,
    airborneOverflyAwarded: false,
    tirePunctureTimer: 0,
    empTimer: 0,
    ...overrides,
  };
}

function makeTrafficCar(id: number, overrides: Partial<TrafficCar> = {}): TrafficCar {
  return {
    id,
    kind: 'yellow',
    variant: 'sedan_white',
    lane: 1,
    targetLane: 1,
    roadOffsetX: -20,
    x: 140,
    y: 260,
    speedKmh: 160,
    width: 22,
    height: 36,
    signalTimer: 0,
    signalDir: 0,
    changingLane: false,
    hasChangedLane: false,
    nearMissed: false,
    pursuitActive: false,
    flashPhase: 0,
    ...overrides,
  };
}

test('Regional traffic catalog has 25+ distinct original zero-brand vehicles across all 20 tracks', () => {
  assert.ok(ALL_TRAFFIC_VARIANTS.length >= 25, `Expected 25+ variants, got ${ALL_TRAFFIC_VARIANTS.length}`);

  const bannedBrandPatterns = [
    /ferrari/i,
    /porsche/i,
    /lamborghini/i,
    /ford/i,
    /chevrolet/i,
    /toyota/i,
    /nissan/i,
    /honda/i,
    /volkswagen/i,
    /bmw/i,
    /mercedes/i,
    /audi/i,
    /delorean/i,
    /pontiac/i,
    /dodge/i,
  ];

  for (const variant of ALL_TRAFFIC_VARIANTS) {
    const spec = TRAFFIC_VARIANT_CATALOG[variant];
    assert.ok(spec, `Missing spec for variant ${variant}`);
    assert.ok(spec.width >= 10 && spec.width <= 32);
    assert.ok(spec.height >= 20 && spec.height <= 72);
    assert.ok(spec.minSpeedKmh >= 80 && spec.maxSpeedKmh <= 220 && spec.maxSpeedKmh > spec.minSpeedKmh);
    for (const pat of bannedBrandPatterns) {
      assert.equal(pat.test(variant), false, `Variant ${variant} matched real brand pattern ${pat}`);
      assert.equal(pat.test(spec.label), false, `Label ${spec.label} matched real brand pattern ${pat}`);
    }
  }

  const allTracks: AnyTrackId[] = [...STAGE_ORDER, ...BONUS_TRACK_ORDER];
  for (const trackId of allTracks) {
    const pool = getRegionalTrafficPool(trackId);
    assert.ok(pool.light.length >= 4, `Track ${trackId} should have light regional traffic variety`);
    assert.ok(pool.heavy.length >= 2, `Track ${trackId} should have heavy regional vehicles`);
    assert.ok(pool.motorcycles.length >= 1, `Track ${trackId} should have traffic motorcycles`);
    const pickedLight = pickRegionalTrafficVariant(trackId, 'light', () => 0.37);
    const pickedHeavy = pickRegionalTrafficVariant(trackId, 'heavy', () => 0.42);
    const pickedMoto = pickRegionalTrafficVariant(trackId, 'motorcycle', () => 0.5);
    assert.ok(TRAFFIC_VARIANT_CATALOG[pickedLight.id]);
    assert.ok(TRAFFIC_VARIANT_CATALOG[pickedHeavy.id]);
    assert.equal(pickedMoto.isMotorcycle, true);
  }
});

test('Arcade Checkpoint portals scale proportionally, award +15s on crossing, and time out at 0s', () => {
  assert.equal(isCheckpointTimerMode('arcade', false), true);
  assert.equal(isCheckpointTimerMode('takedown', false), true);
  assert.equal(isCheckpointTimerMode('endless', false), false);
  assert.equal(isCheckpointTimerMode('arcade', true), false);

  const cps = computeCheckpointPositions(12690);
  assert.ok(cps.length >= 3 && cps.length <= 8);
  for (let i = 1; i < cps.length; i++) {
    assert.ok(cps[i] > cps[i - 1], 'Checkpoint progress fractions must strictly increase');
  }
  assert.ok(cps[0] > 0 && cps[cps.length - 1] < 1, 'Checkpoints must lie strictly inside (0, 1)');

  const initTime = getInitialCheckpointTimeSec(12690);
  assert.ok(initTime >= 34 && initTime <= 45);

  // Crossing first checkpoint adds +15s
  const crossed = stepCheckpointTimer({
    enabled: true,
    timeSec: 20,
    progress: cps[0] + 0.01,
    checkpointPositions: cps,
    nextCheckpointIndex: 0,
    dt: 0.5,
  });
  assert.equal(crossed.crossedIndex, 0);
  assert.equal(crossed.addedSec, CHECKPOINT_TIME_BONUS_SEC);
  assert.equal(crossed.timedOut, false);
  assert.ok(Math.abs(crossed.timeSec - (20 - 0.5 + CHECKPOINT_TIME_BONUS_SEC)) < 0.01);

  // Running down to zero triggers timeout
  const expired = stepCheckpointTimer({
    enabled: true,
    timeSec: 0.2,
    progress: 0.05,
    checkpointPositions: cps,
    nextCheckpointIndex: 0,
    dt: 0.5,
  });
  assert.equal(expired.timedOut, true);
  assert.equal(expired.timeSec, 0);
});

test('Jump ramps launch player into aerial invulnerability (+35% peak scale) and reward 360 Nitro Stunt Flip', () => {
  assert.equal(trackSupportsJumpRamps(1), true);
  assert.equal(trackSupportsJumpRamps(8), true);

  // Too slow does not launch
  const slowPlayer = makePlayer({ speedKmh: JUMP_RAMP_MIN_SPEED_KMH - 25 });
  assert.equal(launchPlayerFromJumpRamp(slowPlayer).launched, false);
  assert.equal(isPlayerAirborne(slowPlayer), false);

  // High speed with NITRO launches into 360 Stunt Flip
  const p = makePlayer({ speedKmh: 410, nosActive: true });
  const launch = launchPlayerFromJumpRamp(p);
  assert.equal(launch.launched, true);
  assert.equal(launch.stuntFlipStarted, true);
  assert.equal(isPlayerAirborne(p), true);
  assert.equal(p.stuntFlipActive, true);

  let maxScale = 1;
  let maxShadowDx = 0;
  let landed = false;
  let stuntReward = false;

  for (let i = 0; i < 150; i++) {
    const res = stepPlayerJumpArc(p, 1 / 60);
    maxScale = Math.max(maxScale, getPlayerJumpScale(p.z));
    maxShadowDx = Math.max(maxShadowDx, getPlayerJumpShadowOffset(p.z).dx);
    if (res.justLanded) {
      landed = true;
      stuntReward = res.completedStuntFlip;
      break;
    }
  }

  assert.equal(landed, true, 'Player should cleanly land from jump arc');
  assert.equal(stuntReward, true, 'Nitro launch should award 360 Stunt Flip upon landing');
  assert.equal(isPlayerAirborne(p), false, 'Airborne invulnerability ends on touchdown');
  assert.ok(maxScale >= 1.3 && maxScale <= 1.38, `Peak airborne scale should reach ~+35%, got ${maxScale}`);
  assert.ok(maxShadowDx > 10, `Airborne shadow should detach visually, got dx=${maxShadowDx}`);
});

test('Progressive Police 1-5 stars escalate units and 5-star EMP helicopter fires warning -> 3.5s electrical failure', () => {
  assert.equal(computeEffectivePoliceStarLevel('endless', 1, 1, 0.2), 1);
  assert.equal(computeEffectivePoliceStarLevel('endless', 5, 1, 0.2), 5);
  assert.equal(computeEffectivePoliceStarLevel('arcade', 1, 17, 0.6), 5);
  assert.equal(pickPoliceUnitTier(1, () => 0.5), 1);
  assert.equal(pickPoliceUnitTier(2, () => 0.2), 2);
  assert.equal(pickPoliceUnitTier(4, () => 0.2), 4);

  const heli = createEmpHelicopterState();
  const p = makePlayer({ x: 160, y: 440, speedKmh: 420, nosActive: true });

  // Activate at 5 stars and tick past initial 4.5s cooldown into 2.0s ALERTA EMP phase
  const rWarn = stepEmpHelicopter(heli, true, p, 160, 4.6, 1.0);
  assert.equal(heli.active, true);
  assert.equal(rWarn.startedWarning, true);
  assert.ok(heli.warningTimer > 0);

  // Stay right inside target zone until EMP discharge fires
  const rHit = stepEmpHelicopter(heli, true, { ...p, x: heli.targetX, y: heli.targetY }, 160, EMP_HELI_WARNING_SEC + 0.05, 3.0);
  assert.equal(rHit.discharged, true);
  assert.equal(rHit.hitPlayer, true);

  applyEmpFailureToPlayer(p);
  assert.equal(p.empTimer, EMP_FAILURE_DURATION_SEC);
  assert.equal(p.nosActive, false);

  // Tick EMP speed cap down to steady-state 60% cap
  let speed = 420;
  for (let i = 0; i < 60; i++) {
    speed = applyEmpSpeedCap(speed, 420, p.empTimer);
  }
  assert.ok(
    Math.abs(speed - 420 * EMP_SPEED_CAP_MULT) < 0.1,
    `EMP should cap speed to 60%, got ${speed}`
  );
});

test('Fuel Tanker Truck (4C-1.0b) has heavy truck proportions, chains across police/traffic with +NOS, and differentiates direct vs tactical damage', () => {
  const spec = TRAFFIC_VARIANT_CATALOG.tanker_explosive;
  assert.equal(spec.width, 26);
  assert.equal(spec.height, 64);
  assert.equal(spec.isTanker, true);
  assert.ok(!/tnt/i.test(spec.label), 'Fuel tanker label should not contain TNT');

  const tanker = makeTrafficCar(1, {
    kind: 'truck',
    variant: 'tanker_explosive',
    isTanker: true,
    width: spec.width,
    height: spec.height,
    x: 160,
    y: 260,
  });
  const nearCivil = makeTrafficCar(2, { x: 160 + 45, y: 260 - 30 });
  const nearPolice = makeTrafficCar(3, {
    kind: 'police',
    x: 160 - 60,
    y: 260 + 40,
    hp: 60,
    maxHp: 60,
    isRoadblockCruiser: true,
  });
  const farCivil = makeTrafficCar(4, { x: 160, y: 260 - TANKER_BLAST_RADIUS_PX - 40 });

  // Tactical indirect detonation (e.g. police or shoved car hits tanker while player is outside epicenter)
  const chain = computeTankerExplosionChain(
    tanker,
    [tanker, nearCivil, nearPolice, farCivil],
    TANKER_BLAST_RADIUS_PX,
    { directPlayerCollision: false, playerX: 160, playerY: 360, playerNosActive: false }
  );
  assert.equal(chain.destroyedIds.includes(nearCivil.id), true);
  assert.equal(chain.destroyedIds.includes(nearPolice.id), true);
  assert.equal(chain.destroyedIds.includes(farCivil.id), false);
  assert.equal(chain.destroyedIds.includes(tanker.id), false);
  assert.equal(chain.policeDestroyedCount, 1);
  assert.equal(nearPolice.hp, 0);
  assert.equal(nearPolice.isRoadblockCruiser, false);
  assert.ok(chain.nosBonus >= 25, `Expected +25% NOS for police takedown, got ${chain.nosBonus}`);
  assert.equal(chain.playerDamage, 0, 'Player outside epicenter takes zero damage on tactical detonation');
  assert.ok(chain.totalBonusPoints > 0);

  // Direct player collision into a fuel tanker deals high damage
  const tanker2 = makeTrafficCar(10, {
    kind: 'truck',
    variant: 'tanker_explosive',
    isTanker: true,
    x: 160,
    y: 420,
  });
  const directChain = computeTankerExplosionChain(
    tanker2,
    [tanker2],
    TANKER_BLAST_RADIUS_PX,
    { directPlayerCollision: true, playerX: 160, playerY: 440, playerNosActive: false }
  );
  assert.ok(directChain.playerDamage >= 45, `Direct player hit on tanker should deal high HP damage, got ${directChain.playerDamage}`);
});

