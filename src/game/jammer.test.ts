import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmpHelicopterState } from './ecosystem';
import {
  JAMMER_ARMORED_SPEED_CUT,
  JAMMER_BASE_COOLDOWN_SEC,
  JAMMER_DAMAGE_ARMORED_RATIO,
  JAMMER_DAMAGE_STANDARD_RATIO,
  JAMMER_EMP_COOLDOWN_RESET_SEC,
  JAMMER_PULSE_RADIUS_PX,
  JAMMER_REWARD_REDUCTION_SEC,
  JAMMER_STUN_ARMORED_SEC,
  JAMMER_STUN_STANDARD_SEC,
  JAMMER_WAVE_DURATION_SEC,
  computeDistanceToCarHitbox,
  createInitialJammerState,
  getStunnedPoliceGiroflexState,
  isPoliceStunnedByJammer,
  stepJammerState,
  triggerJammerPulse,
} from './jammer';
import {
  CALIBRATED_POLICE_INTERCEPTOR_HP,
  CALIBRATED_POLICE_STANDARD_HP,
  CALIBRATED_POLICE_SWAT_HP,
} from './physics';
import { TrafficCar } from './types';

function makeCar(id: number, overrides: Partial<TrafficCar> = {}): TrafficCar {
  return {
    id,
    kind: 'police',
    policeTier: 1,
    hp: CALIBRATED_POLICE_STANDARD_HP,
    maxHp: CALIBRATED_POLICE_STANDARD_HP,
    lane: 1,
    targetLane: 1,
    roadOffsetX: 16,
    x: 160 + 16,
    y: 350,
    speedKmh: 310,
    width: 22,
    height: 36,
    signalTimer: 0,
    signalDir: 0,
    changingLane: false,
    hasChangedLane: false,
    nearMissed: false,
    pursuitActive: true,
    flashPhase: 0,
    ...overrides,
  };
}

test('Jammer starts 100% ready, enters 20s cooldown after use, and reduces cooldown by 1.5s per FINA! or takedown', () => {
  const state = createInitialJammerState();
  assert.equal(state.ready, true);
  assert.equal(state.chargeRatio, 1);
  assert.equal(state.cooldownRemainingSec, 0);

  const player = { x: 160, y: 368, speedKmh: 360 };
  const heli = createEmpHelicopterState();

  const firstTrigger = triggerJammerPulse({
    state,
    player,
    traffic: [],
    empHeli: heli,
    roadCenter: 160,
    roadHalfWidth: 96,
  });
  assert.equal(firstTrigger.triggered, true);
  assert.equal(state.ready, false);
  assert.equal(state.cooldownRemainingSec, JAMMER_BASE_COOLDOWN_SEC);
  assert.equal(state.chargeRatio, 0);
  assert.ok(state.activeWave !== null && state.activeWave.ignitionTimer > 0);

  // Cannot spam while in cooldown
  const secondTrigger = triggerJammerPulse({
    state,
    player,
    traffic: [],
    empHeli: heli,
    roadCenter: 160,
    roadHalfWidth: 96,
  });
  assert.equal(secondTrigger.triggered, false);

  // 2 reward events (1 FINA! + 1 takedown) + 1.0s elapsed = 20 - 1.0 - 3.0 = 16.0s remaining
  stepJammerState({
    state,
    dt: 1.0,
    player,
    traffic: [],
    roadCenter: 160,
    roadHalfWidth: 96,
    rewardEventsThisFrame: 2,
  });
  assert.ok(
    Math.abs(
      state.cooldownRemainingSec -
        (JAMMER_BASE_COOLDOWN_SEC - 1.0 - 2 * JAMMER_REWARD_REDUCTION_SEC)
    ) < 0.001
  );
  assert.equal(state.ready, false);

  // Tick remaining time to 0 -> ready again
  stepJammerState({
    state,
    dt: 20.0,
    player,
    traffic: [],
    roadCenter: 160,
    roadHalfWidth: 96,
  });
  assert.equal(state.ready, true);
  assert.equal(state.cooldownRemainingSec, 0);
  assert.equal(state.chargeRatio, 1);
});

test('Jammer 1:1 wavefront-hitbox sync hits each target only on the exact crossing frame and max once per pulse', () => {
  const state = createInitialJammerState();
  const player = { x: 160, y: 368, speedKmh: 350 };
  const heli = createEmpHelicopterState();
  const roadCenter = 160;
  const roadHalfWidth = 96;

  // Target positioned 94px ahead (hitbox front edge at 94 - 18 = 76px from player center)
  const midPolice = makeCar(10, {
    kind: 'police',
    policeTier: 1,
    hp: CALIBRATED_POLICE_STANDARD_HP,
    maxHp: CALIBRATED_POLICE_STANDARD_HP,
    roadOffsetX: 18,
    x: 160 + 18,
    y: 368 - 94,
    speedKmh: 320,
  });
  const edgeDistAtStart = computeDistanceToCarHitbox(player.x, player.y, midPolice);
  assert.ok(edgeDistAtStart > 60 && edgeDistAtStart < JAMMER_PULSE_RADIUS_PX);

  // Frame 0 trigger (radius = 12px): target at ~76px must NOT be hit yet
  const trig = triggerJammerPulse({
    state,
    player,
    traffic: [midPolice],
    empHeli: heli,
    roadCenter,
    roadHalfWidth,
  });
  assert.equal(trig.triggered, true);
  assert.deepEqual(trig.repelledPoliceIds, []);
  assert.equal(midPolice.hp, CALIBRATED_POLICE_STANDARD_HP);
  assert.equal(isPoliceStunnedByJammer(state, midPolice.id), false);

  // Step frame-by-frame at 60 FPS until wavefront crosses hitbox
  let hitFrames = 0;
  let hitFrameRadius = 0;
  for (let frame = 0; frame < 35; frame++) {
    const res = stepJammerState({
      state,
      dt: 1 / 60,
      player,
      traffic: [midPolice],
      roadCenter,
      roadHalfWidth,
    });
    if (res.hitPoliceIds.includes(midPolice.id)) {
      hitFrames += 1;
      hitFrameRadius = state.activeWave?.radius ?? JAMMER_PULSE_RADIUS_PX;
    }
  }

  assert.equal(hitFrames, 1, 'Each entity must be hit strictly once per pulse');
  assert.ok(
    hitFrameRadius >= edgeDistAtStart,
    `Hit must trigger only once wavefront radius (${hitFrameRadius}) reaches hitbox edge (${edgeDistAtStart})`
  );
  // Damage applied exactly once (~18% of 100 HP = 18 HP -> 82 HP)
  assert.equal(
    midPolice.hp,
    CALIBRATED_POLICE_STANDARD_HP - Math.round(CALIBRATED_POLICE_STANDARD_HP * JAMMER_DAMAGE_STANDARD_RATIO)
  );
  assert.equal(midPolice.wrecked, undefined);
  assert.equal(isPoliceStunnedByJammer(state, midPolice.id), true);
  // Erratic giroflex state active during stun
  const giro = getStunnedPoliceGiroflexState(state, midPolice.id, 0.25);
  assert.ok(giro !== null);
});

test('Jammer calibrated light damage, repulsion, speed cuts, roadblock sync, road bounds, and civilian immunity', () => {
  const state = createInitialJammerState();
  const player = { x: 160, y: 368, speedKmh: 340 };
  const heli = createEmpHelicopterState();
  const roadCenter = 160;
  const roadHalfWidth = 96;

  // 1. Common cruiser (Tier 1, 100 HP) flanking right & slightly behind
  const commonCop = makeCar(1, {
    kind: 'police',
    policeTier: 1,
    hp: CALIBRATED_POLICE_STANDARD_HP,
    maxHp: CALIBRATED_POLICE_STANDARD_HP,
    roadOffsetX: 28,
    x: 160 + 28,
    y: 382,
    speedKmh: 335,
  });

  // 2. Interceptor (Tier 2, 160 HP) flanking left
  const interceptorCop = makeCar(2, {
    kind: 'police',
    policeTier: 2,
    hp: CALIBRATED_POLICE_INTERCEPTOR_HP,
    maxHp: CALIBRATED_POLICE_INTERCEPTOR_HP,
    roadOffsetX: -32,
    x: 160 - 32,
    y: 360,
    speedKmh: 350,
  });

  // 3. Armored SWAT (Tier 4, 240 HP) ahead-right
  const swatCop = makeCar(3, {
    kind: 'police',
    policeTier: 4,
    hp: CALIBRATED_POLICE_SWAT_HP,
    maxHp: CALIBRATED_POLICE_SWAT_HP,
    roadOffsetX: 30,
    x: 160 + 30,
    y: 320,
    speedKmh: 300,
    width: 26,
    height: 44,
  });

  // 4. Edge cruiser near right guardrail (must never be pushed off-road)
  const edgeCop = makeCar(4, {
    kind: 'police',
    policeTier: 1,
    hp: CALIBRATED_POLICE_STANDARD_HP,
    maxHp: CALIBRATED_POLICE_STANDARD_HP,
    roadOffsetX: 80,
    x: 160 + 80,
    y: 364,
    speedKmh: 325,
  });

  // 5. Roadblock cruiser ahead-left (must shove & rotate syncing visual + hitbox in same frame)
  const roadblockCop = makeCar(5, {
    kind: 'police',
    policeTier: 1,
    hp: CALIBRATED_POLICE_STANDARD_HP,
    maxHp: CALIBRATED_POLICE_STANDARD_HP,
    isRoadblockCruiser: true,
    roadblockAngle: -0.42,
    roadOffsetX: -24,
    x: 160 - 24,
    y: 300,
    speedKmh: 0,
  });

  // 6. Out-of-range cruiser (> JAMMER_PULSE_RADIUS_PX)
  const farCop = makeCar(6, {
    kind: 'police',
    policeTier: 1,
    hp: CALIBRATED_POLICE_STANDARD_HP,
    maxHp: CALIBRATED_POLICE_STANDARD_HP,
    roadOffsetX: -20,
    x: 160 - 20,
    y: 368 - JAMMER_PULSE_RADIUS_PX - 45,
    speedKmh: 320,
  });

  // 7. Civilian car (must be 100% immune)
  const civilCar = makeCar(7, {
    kind: 'yellow',
    policeTier: undefined,
    hp: 100,
    maxHp: 100,
    roadOffsetX: -22,
    x: 160 - 22,
    y: 360,
    speedKmh: 165,
  });

  const allCars = [commonCop, interceptorCop, swatCop, edgeCop, roadblockCop, farCop, civilCar];

  const trig = triggerJammerPulse({
    state,
    player,
    traffic: allCars,
    empHeli: heli,
    roadCenter,
    roadHalfWidth,
  });
  assert.equal(trig.triggered, true);

  // Let full wavefront sweep complete
  const totalHitIds = new Set<number>(trig.repelledPoliceIds);
  for (let i = 0; i < 30; i++) {
    const stepRes = stepJammerState({
      state,
      dt: JAMMER_WAVE_DURATION_SEC / 24,
      player,
      traffic: allCars,
      roadCenter,
      roadHalfWidth,
    });
    for (const id of stepRes.hitPoliceIds) totalHitIds.add(id);
  }

  // Exact target set hit
  assert.deepEqual([...totalHitIds].sort((a, b) => a - b), [1, 2, 3, 4, 5]);
  assert.equal(isPoliceStunnedByJammer(state, farCop.id), false);
  assert.equal(farCop.hp, CALIBRATED_POLICE_STANDARD_HP);

  // Common cruiser: 15%-20% damage (no hit-kill), radial push away (+X, +Y), stunned
  const commonDmgPct = (CALIBRATED_POLICE_STANDARD_HP - (commonCop.hp ?? 0)) / CALIBRATED_POLICE_STANDARD_HP;
  assert.ok(commonDmgPct >= 0.15 && commonDmgPct <= 0.20, `Common damage ratio ${commonDmgPct} out of 15%-20%`);
  assert.ok(!commonCop.wrecked);
  assert.ok(commonCop.roadOffsetX > 28, 'Common cop must be pushed radially right away from player');
  assert.ok(commonCop.y > 382, 'Common cop behind player must be pushed further back (+Y)');

  // Interceptor: 15%-20% damage (no hit-kill), pushed radially left (-X)
  const intDmgPct = (CALIBRATED_POLICE_INTERCEPTOR_HP - (interceptorCop.hp ?? 0)) / CALIBRATED_POLICE_INTERCEPTOR_HP;
  assert.ok(intDmgPct >= 0.15 && intDmgPct <= 0.20, `Interceptor damage ratio ${intDmgPct} out of 15%-20%`);
  assert.ok(!interceptorCop.wrecked);
  assert.ok(interceptorCop.roadOffsetX < -32, 'Interceptor must be pushed radially left away from player');

  // Armored SWAT: 8%-12% damage (no hit-kill), ~45% speed cut, contained displacement
  const swatDmgPct = (CALIBRATED_POLICE_SWAT_HP - (swatCop.hp ?? 0)) / CALIBRATED_POLICE_SWAT_HP;
  assert.ok(swatDmgPct >= 0.08 && swatDmgPct <= 0.12, `SWAT damage ratio ${swatDmgPct} out of 8%-12%`);
  assert.ok(!swatCop.wrecked);
  assert.ok(
    swatCop.speedKmh <= Math.round(300 * (1 - JAMMER_ARMORED_SPEED_CUT)) + 1,
    `SWAT speed should be cut by ~45% (got ${swatCop.speedKmh})`
  );
  const swatMove = Math.hypot(swatCop.roadOffsetX - 30, swatCop.y - 320);
  const commonMove = Math.hypot(commonCop.roadOffsetX - 28, commonCop.y - 382);
  assert.ok(swatMove < commonMove, 'Armored SWAT displacement must be more contained than common cruiser');

  // Edge cop strictly inside safe road bounds
  const edgeSafeHalf = roadHalfWidth - edgeCop.width * 0.5 - 4;
  assert.ok(
    Math.abs(edgeCop.roadOffsetX) <= edgeSafeHalf,
    `Edge police must stay inside safe road bounds (got ${edgeCop.roadOffsetX}, limit ${edgeSafeHalf})`
  );

  // Roadblock cruiser pushed away & rotated with visual x === roadCenter + roadOffsetX synced
  assert.ok(roadblockCop.roadOffsetX < -24, 'Roadblock on left must shove further left away from player');
  assert.equal(roadblockCop.x, roadCenter + roadblockCop.roadOffsetX);
  assert.ok((roadblockCop.roadblockAngle ?? 0) < -0.42, 'Roadblock yaw angle must rotate open cleanly');
  const rbSafeHalf = roadHalfWidth - roadblockCop.width * 0.5 - 4;
  assert.ok(Math.abs(roadblockCop.roadOffsetX) <= rbSafeHalf);

  // Civilian completely immune
  assert.equal(civilCar.hp, 100);
  assert.equal(civilCar.roadOffsetX, -22);
  assert.equal(civilCar.y, 360);
  assert.equal(civilCar.speedKmh, 165);
  assert.equal(isPoliceStunnedByJammer(state, civilCar.id), false);

  // Stun durations expire cleanly (~1.5s SWAT, ~1.6s common)
  stepJammerState({
    state,
    dt: JAMMER_STUN_ARMORED_SEC + 0.02,
    player,
    traffic: allCars,
    roadCenter,
    roadHalfWidth,
  });
  assert.equal(isPoliceStunnedByJammer(state, swatCop.id), false);
  stepJammerState({
    state,
    dt: JAMMER_STUN_STANDARD_SEC,
    player,
    traffic: allCars,
    roadCenter,
    roadHalfWidth,
  });
  assert.equal(isPoliceStunnedByJammer(state, commonCop.id), false);
});

test('Jammer Anti-EMP immediately cancels active helicopter EMP lock/aim and activates beam-cut interference', () => {
  const state = createInitialJammerState();
  const player = { x: 160, y: 368, speedKmh: 380 };
  const heli = createEmpHelicopterState();
  heli.active = true;
  heli.retreating = false;
  heli.warningTimer = 1.45;
  heli.empCooldown = 0;
  heli.x = 162;
  heli.y = 58;
  heli.targetX = 160;
  heli.targetY = 368;

  const res = triggerJammerPulse({
    state,
    player,
    traffic: [],
    empHeli: heli,
    roadCenter: 160,
    roadHalfWidth: 96,
  });

  assert.equal(res.triggered, true);
  assert.equal(res.empCancelled, true);
  assert.equal(heli.warningTimer, 0, 'Helicopter EMP warning lock must be cancelled immediately');
  assert.ok(
    heli.empCooldown >= JAMMER_EMP_COOLDOWN_RESET_SEC,
    `Helicopter EMP must be placed in cooldown (got ${heli.empCooldown})`
  );
  assert.ok(state.empInterceptFlashTimer > 0, 'Anti-EMP beam-cut interference timer should be active');
});
