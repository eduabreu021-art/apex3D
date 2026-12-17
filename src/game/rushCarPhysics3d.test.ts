import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_RUSH_CAR_HANDLING_SPEC,
  RUSH_MAX_WALL_OFFSET_MARGIN_M,
  createRushCarState3D,
  resetRushCarState3D,
  stepRushCarPhysics3D,
  type RushCarInput3D,
} from './rushCarPhysics3d';
import { RIO_CREST_1_CENTER_M, RIO_LAP_LENGTH_METERS } from './rioCircuit';
import {
  projectWorldPointToRioSplineInto,
  sampleRioSplineInto,
  createRioTrackProjection,
  createRioSplineFrame,
} from './rioSpline3d';

function makeInput(overrides: Partial<RushCarInput3D> = {}): RushCarInput3D {
  return {
    throttle: 0,
    brake: 0,
    steer: 0,
    nitroActive: false,
    tcsEnabled: true,
    handbrakeOrDrift: false,
    ...overrides,
  };
}

test('1) Steering convention at s = 0 (-Z): +1 turns right (+X, yaw < 0), -1 turns left (-X, yaw > 0)', () => {
  const carRight = createRushCarState3D();
  resetRushCarState3D(carRight, 0, 0);
  const rightInput = makeInput({ throttle: 1, steer: 1 });
  for (let i = 0; i < 60; i++) {
    stepRushCarPhysics3D(carRight, rightInput, DEFAULT_RUSH_CAR_HANDLING_SPEC, 1 / 60);
  }
  assert.ok(
    carRight.headingYaw < -0.05,
    `Expected steer = +1 to decrease headingYaw (< 0), got ${carRight.headingYaw}`
  );
  assert.ok(carRight.worldX > 1.0, `Expected steer = +1 to move car +X, got ${carRight.worldX}`);
  assert.ok(carRight.worldZ < -5.0, `Expected car to drive forward (-Z), got ${carRight.worldZ}`);

  const carLeft = createRushCarState3D();
  resetRushCarState3D(carLeft, 0, 0);
  const leftInput = makeInput({ throttle: 1, steer: -1 });
  for (let i = 0; i < 60; i++) {
    stepRushCarPhysics3D(carLeft, leftInput, DEFAULT_RUSH_CAR_HANDLING_SPEC, 1 / 60);
  }
  assert.ok(
    carLeft.headingYaw > 0.05,
    `Expected steer = -1 to increase headingYaw (> 0), got ${carLeft.headingYaw}`
  );
  assert.ok(carLeft.worldX < -1.0, `Expected steer = -1 to move car -X, got ${carLeft.worldX}`);
  assert.ok(carLeft.worldZ < -5.0, `Expected car to drive forward (-Z), got ${carLeft.worldZ}`);
});

test('2) Low-speed freedom (> 90 deg turn) and reverse gear when stationary with brake held', () => {
  const car = createRushCarState3D();
  resetRushCarState3D(car, 100, 0);

  // Accelerate briefly to ~38 km/h then turn tightly at moderate throttle
  for (let i = 0; i < 45; i++) {
    stepRushCarPhysics3D(car, makeInput({ throttle: 0.9 }), DEFAULT_RUSH_CAR_HANDLING_SPEC, 1 / 60);
  }
  const yawBeforeTurn = car.headingYaw;
  for (let i = 0; i < 120; i++) {
    stepRushCarPhysics3D(
      car,
      makeInput({ throttle: 0.3, steer: -1 }),
      DEFAULT_RUSH_CAR_HANDLING_SPEC,
      1 / 60
    );
  }
  const yawTurned = Math.abs(car.headingYaw - yawBeforeTurn);
  assert.ok(
    yawTurned > Math.PI / 2,
    `Expected free low-speed turn > 90 deg (1.57 rad), got ${yawTurned.toFixed(3)} rad`
  );

  // Stationary reverse check
  const revCar = createRushCarState3D();
  resetRushCarState3D(revCar, 0, 0);
  for (let i = 0; i < 60; i++) {
    stepRushCarPhysics3D(
      revCar,
      makeInput({ brake: 1 }),
      DEFAULT_RUSH_CAR_HANDLING_SPEC,
      1 / 60
    );
  }
  assert.equal(revCar.isReversing, true);
  assert.ok(
    revCar.forwardSpeedMs < -2.0,
    `Expected reverse speed < -2.0 m/s, got ${revCar.forwardSpeedMs}`
  );
  assert.ok(revCar.worldZ > 0.5, `Expected reverse motion toward +Z, got ${revCar.worldZ}`);
});

test('3) Rush N64 signature: loud tire squeal & chassis roll at ~200 km/h without spinning out', () => {
  const car = createRushCarState3D();
  // Start on left side of Sector 3 Barra straight (16m asphalt) so 52 frames of hard right turn stay off the wall
  resetRushCarState3D(car, 5600, -6.5);
  const f = createRioSplineFrame();
  sampleRioSplineInto(f, 5600);
  const speed200Ms = 200 / 3.6;
  car.vx = f.tangentX * speed200Ms;
  car.vz = f.tangentZ * speed200Ms;

  let maxSqueal = 0;
  let maxRoll = 0;
  let maxAbsSlip = 0;
  let maxLoad = 0;

  for (let i = 0; i < 52; i++) {
    stepRushCarPhysics3D(
      car,
      makeInput({ throttle: 1, steer: 0.9, tcsEnabled: true }),
      DEFAULT_RUSH_CAR_HANDLING_SPEC,
      1 / 60
    );
    if (car.tireSquealIntensity > maxSqueal) maxSqueal = car.tireSquealIntensity;
    if (Math.abs(car.visualRoll) > maxRoll) maxRoll = Math.abs(car.visualRoll);
    if (Math.abs(car.slipAngleRad) > maxAbsSlip) maxAbsSlip = Math.abs(car.slipAngleRad);
    if (car.lateralLoadRatio > maxLoad) maxLoad = car.lateralLoadRatio;
  }

  assert.ok(maxSqueal > 0.45, `Expected tireSquealIntensity > 0.45, got ${maxSqueal.toFixed(3)}`);
  assert.ok(maxRoll > 0.03, `Expected perceptible chassisRoll > 0.03 rad, got ${maxRoll.toFixed(4)}`);
  assert.ok(
    maxAbsSlip < 0.38,
    `Expected controlled slipAngleRad < 0.38 rad with TCS on, got ${maxAbsSlip.toFixed(4)}`
  );
  assert.ok(maxLoad > 0.5, `Expected high cornering load > 0.5, got ${maxLoad.toFixed(3)}`);
});

test('4) Zero curb catapult on flat road + clean natural Crest 1 jump at ~255 km/h', () => {
  // Part A: Riding directly on zebra curb at 280 km/h on flat straight (Sector 3 Barra ~5600m)
  const curbCar = createRushCarState3D();
  const fFlat = createRioSplineFrame();
  sampleRioSplineInto(fFlat, 5600);
  const curbLat = fFlat.halfRoadW + 0.4; // right on curb (+0.035m step)
  resetRushCarState3D(curbCar, 5600, curbLat);
  const speed280Ms = 280 / 3.6;
  curbCar.vx = fFlat.tangentX * speed280Ms;
  curbCar.vz = fFlat.tangentZ * speed280Ms;

  let maxSuspExcite = 0;
  for (let i = 0; i < 60; i++) {
    stepRushCarPhysics3D(
      curbCar,
      makeInput({ throttle: 1 }),
      DEFAULT_RUSH_CAR_HANDLING_SPEC,
      1 / 60
    );
    assert.equal(curbCar.isGrounded, true, `Car should stay grounded on curb at frame ${i}`);
    assert.equal(curbCar.altitudeM, 0, `Curb altitudeM must stay 0 at frame ${i}`);
    maxSuspExcite = Math.max(maxSuspExcite, Math.abs(curbCar.suspensionOffsetY));
  }
  assert.ok(
    maxSuspExcite > 0.001,
    `Expected curb/joints to excite suspensionOffsetY, got max ${maxSuspExcite}`
  );

  // Part B: Crest 1 launch at ~255 km/h approaching s = 3520m
  const jumpCar = createRushCarState3D();
  const startCrestS = RIO_CREST_1_CENTER_M - 85;
  resetRushCarState3D(jumpCar, startCrestS, 0);
  const fCrest = createRioSplineFrame();
  sampleRioSplineInto(fCrest, startCrestS);
  const speed255Ms = 255 / 3.6;
  jumpCar.vx = fCrest.tangentX * speed255Ms;
  jumpCar.vz = fCrest.tangentZ * speed255Ms;
  jumpCar.vy = speed255Ms * fCrest.slopeGrade;
  jumpCar._prevExpectedVy = jumpCar.vy;

  let maxAltitudeM = 0;
  let becameAirborne = false;
  let landedAfterJump = false;

  for (let i = 0; i < 210; i++) {
    // Gently steer along spline curvature so car stays centered across Crest 1
    const proj = createRioTrackProjection();
    projectWorldPointToRioSplineInto(proj, jumpCar.worldX, jumpCar.worldZ, jumpCar.trackS);
    const tangentYaw = Math.atan2(-proj.frame.tangentX, -proj.frame.tangentZ);
    let yawDiff = tangentYaw - jumpCar.headingYaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    const autoSteer = Math.max(-0.35, Math.min(0.35, -yawDiff * 1.4));

    stepRushCarPhysics3D(
      jumpCar,
      makeInput({ throttle: 1, steer: autoSteer }),
      DEFAULT_RUSH_CAR_HANDLING_SPEC,
      1 / 60
    );

    if (!jumpCar.isGrounded) {
      becameAirborne = true;
      if (jumpCar.altitudeM > maxAltitudeM) maxAltitudeM = jumpCar.altitudeM;
    } else if (becameAirborne) {
      landedAfterJump = true;
    }
  }

  assert.equal(becameAirborne, true, 'Expected natural takeoff over Crest 1 at ~255 km/h');
  assert.ok(
    maxAltitudeM > 0.3 && maxAltitudeM < 4.5,
    `Expected controlled jump altitude in (0.3, 4.5) m, got ${maxAltitudeM.toFixed(3)} m`
  );
  assert.equal(landedAfterJump, true, 'Expected clean landing back onto road after Crest 1');
});

test('5) Off-road sand rolling drag causes >= 25 km/h speed drop in 2 seconds vs asphalt', () => {
  const fS1 = createRioSplineFrame();
  sampleRioSplineInto(fS1, 100);

  const asphaltCar = createRushCarState3D();
  resetRushCarState3D(asphaltCar, 100, 0);
  const startSpeedMs = 260 / 3.6;
  asphaltCar.vx = fS1.tangentX * startSpeedMs;
  asphaltCar.vz = fS1.tangentZ * startSpeedMs;

  const sandCar = createRushCarState3D();
  const sandLat = fS1.curbOuterW + 0.5; // Sector 1 +right = 'sand', clear of barrier
  resetRushCarState3D(sandCar, 100, sandLat);
  sandCar.vx = fS1.tangentX * startSpeedMs;
  sandCar.vz = fS1.tangentZ * startSpeedMs;

  assert.equal(sandCar.surfaceKind, 'sand');

  for (let i = 0; i < 120; i++) {
    stepRushCarPhysics3D(
      asphaltCar,
      makeInput({ throttle: 1 }),
      DEFAULT_RUSH_CAR_HANDLING_SPEC,
      1 / 60
    );
    stepRushCarPhysics3D(
      sandCar,
      makeInput({ throttle: 1 }),
      DEFAULT_RUSH_CAR_HANDLING_SPEC,
      1 / 60
    );
  }

  const speedDiffKmh = asphaltCar.speedKmh - sandCar.speedKmh;
  assert.ok(
    speedDiffKmh >= 25,
    `Expected sand car to trail asphalt car by >= 25 km/h after 2s, got diff=${speedDiffKmh.toFixed(2)} km/h (asphalt=${asphaltCar.speedKmh.toFixed(1)}, sand=${sandCar.speedKmh.toFixed(1)})`
  );
});

test('6) Solid world-space barrier collision clamps |lateralOffsetM| <= wallLimitM without locking speed on shallow graze', () => {
  const car = createRushCarState3D();
  const fS1 = createRioSplineFrame();
  sampleRioSplineInto(fS1, 150);

  // Place close to +wallHalfW angled ~12 deg toward the right barrier at 220 km/h
  const startLat = fS1.wallHalfW - 1.5;
  resetRushCarState3D(car, 150, startLat);
  car.headingYaw -= 0.21; // aimed gently into right barrier
  const spdMs = 220 / 3.6;
  car.vx = -Math.sin(car.headingYaw) * spdMs;
  car.vz = -Math.cos(car.headingYaw) * spdMs;

  let sawWallGrind = false;
  for (let i = 0; i < 45; i++) {
    stepRushCarPhysics3D(
      car,
      makeInput({ throttle: 1 }),
      DEFAULT_RUSH_CAR_HANDLING_SPEC,
      1 / 60
    );
    const wallLimitM = Math.max(4.0, car.wallHalfW - RUSH_MAX_WALL_OFFSET_MARGIN_M);
    assert.ok(
      Math.abs(car.lateralOffsetM) <= wallLimitM + 0.05,
      `Expected |lateralOffsetM| <= ${wallLimitM + 0.05}, got ${car.lateralOffsetM}`
    );
    if (car.wallGrindSide === 1) sawWallGrind = true;
  }

  assert.equal(sawWallGrind, true, 'Expected wallGrindSide === +1 when grazing right barrier');
  assert.ok(
    car.speedKmh > 120,
    `Expected shallow guardrail graze NOT to dead-stop car (speedKmh=${car.speedKmh.toFixed(1)})`
  );
  assert.ok(
    car.trackS > 150 && car.trackS < RIO_LAP_LENGTH_METERS,
    `Expected car to slide smoothly forward along track (trackS=${car.trackS.toFixed(1)})`
  );
});
