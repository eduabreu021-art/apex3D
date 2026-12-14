import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STEER_SENSITIVITY_MULTIPLIERS,
  clearMultiTouchTracker,
  computeDigitalSlideSteer,
  createMultiTouchTracker,
  cycleSteerSensitivity,
  getActivePointerIdForAction,
  getSteerSensitivityLabel,
  getSteerSensitivityMultiplier,
  hasActiveTouchAction,
  pressTouchPointer,
  releaseTouchPointer,
  resolveSteerAxis,
} from './touchControls';
import { stepPlayerWeightAndDrift, stepSkidAndSteer, stepSpeedAndGear } from './physics';

test('computeDigitalSlideSteer maps < ESQ | > DIR halves immediately with zero deadzone and free thumb slide', () => {
  // Left half (< ESQ)
  assert.equal(computeDigitalSlideSteer(100, 100, 200), -1);
  assert.equal(computeDigitalSlideSteer(199, 100, 200), -1);
  // Right half (> DIR) — crossing center immediately flips to +1 without lifting finger
  assert.equal(computeDigitalSlideSteer(200, 100, 200), 1);
  assert.equal(computeDigitalSlideSteer(299, 100, 200), 1);
  // Out-of-bounds drag while captured keeps full lock
  assert.equal(computeDigitalSlideSteer(20, 100, 200), -1);
  assert.equal(computeDigitalSlideSteer(500, 100, 200), 1);
  // Invalid geometry returns 0 safely
  assert.equal(computeDigitalSlideSteer(200, 100, 0), 0);
  assert.equal(computeDigitalSlideSteer(Number.NaN, 100, 200), 0);
});

test('3-level pure sensitivity (SUAVE / PADRÃO / ÁGIL) cycles cleanly and scales lateral velocity directly', () => {
  assert.equal(getSteerSensitivityLabel('soft'), 'SUAVE');
  assert.equal(getSteerSensitivityLabel('standard'), 'PADRÃO');
  assert.equal(getSteerSensitivityLabel('agile'), 'ÁGIL');

  assert.equal(cycleSteerSensitivity('soft'), 'standard');
  assert.equal(cycleSteerSensitivity('standard'), 'agile');
  assert.equal(cycleSteerSensitivity('agile'), 'soft');

  assert.ok(
    STEER_SENSITIVITY_MULTIPLIERS.soft < STEER_SENSITIVITY_MULTIPLIERS.standard &&
      STEER_SENSITIVITY_MULTIPLIERS.standard < STEER_SENSITIVITY_MULTIPLIERS.agile
  );

  const player = { skidDir: 0 as const, skidTimer: 0, skidRecoveryProgress: 0, speedKmh: 360 };
  const input = { left: false, right: true };
  const dt = 1 / 60;

  const soft = stepSkidAndSteer(player, input, dt, 'apex_gt96', 'soft');
  const standard = stepSkidAndSteer(player, input, dt, 'apex_gt96', 'standard');
  const agile = stepSkidAndSteer(player, input, dt, 'apex_gt96', 'agile');

  assert.ok(Math.abs(soft.lateralVelocity - standard.lateralVelocity * getSteerSensitivityMultiplier('soft')) < 1e-6);
  assert.ok(Math.abs(agile.lateralVelocity - standard.lateralVelocity * getSteerSensitivityMultiplier('agile')) < 1e-6);
  assert.ok(soft.lateralVelocity < standard.lateralVelocity && standard.lateralVelocity < agile.lateralVelocity);
});

test('Frame-1 1:1 steering delivers 100% lateral velocity immediately with zero ramp delay or high-speed damping', () => {
  const dt = 1 / 60;
  const lowSpeed = stepSkidAndSteer(
    { skidDir: 0, skidTimer: 0, skidRecoveryProgress: 0, speedKmh: 150 },
    { left: false, right: true },
    dt,
    'apex_gt96',
    'standard'
  );
  const topSpeed = stepSkidAndSteer(
    { skidDir: 0, skidTimer: 0, skidRecoveryProgress: 0, speedKmh: 450 },
    { left: false, right: true },
    dt,
    'apex_gt96',
    'standard'
  );
  // Zero high-speed damping reduction
  assert.equal(lowSpeed.lateralVelocity, topSpeed.lateralVelocity);

  // Frame 1 press from neutral (steerMomentumVx = 0) reaches 100% lateral velocity immediately
  const frame1 = stepPlayerWeightAndDrift(
    { speedKmh: 380, skidDir: 0, steerMomentumVx: 0, driftAngle: 0, nosActive: false },
    { left: false, right: true, brake: false },
    topSpeed.lateralVelocity,
    0,
    dt,
    'apex_gt96'
  );
  assert.equal(frame1.steerMomentumVx, topSpeed.lateralVelocity);
  assert.equal(frame1.lateralVelocity, topSpeed.lateralVelocity);
});

test('Frame-1 release cuts lateral velocity to zero immediately for surgical micro-taps', () => {
  const dt = 1 / 60;
  // Car was moving hard right (+200 px/s) and player lifts thumb on this frame
  const released = stepPlayerWeightAndDrift(
    { speedKmh: 380, skidDir: 0, steerMomentumVx: 200, driftAngle: 0.2, nosActive: false },
    { left: false, right: false, brake: false, steerAxis: 0 },
    0,
    0,
    dt,
    'apex_gt96'
  );
  assert.equal(released.steerMomentumVx, 0);
  assert.equal(released.lateralVelocity, 0);
});

test('Frame-1 counter-steer (< to >) cancels opposite-side inertia and applies full new velocity on same frame', () => {
  const dt = 1 / 60;
  const input = { left: true, right: false, brake: false };
  const skidRes = stepSkidAndSteer(
    { skidDir: 0, skidTimer: 0, skidRecoveryProgress: 0, speedKmh: 340 },
    input,
    dt,
    'apex_gt96',
    'standard'
  );
  const res = stepPlayerWeightAndDrift(
    { speedKmh: 340, skidDir: 0, steerMomentumVx: 210, driftAngle: 0.45, nosActive: false },
    input,
    skidRes.lateralVelocity,
    0,
    dt,
    'apex_gt96'
  );

  // Exact 100% target velocity in opposite direction on frame 1 (no sluggish opposite-side blending)
  assert.equal(res.steerMomentumVx, skidRes.lateralVelocity);
  assert.ok(res.lateralVelocity <= skidRes.lateralVelocity);
  assert.equal(res.counterSteerActive, true);
  assert.ok(res.driftAngle < 0.45);
});

test('Brake decelerates immediately on Frame 1 and releasing brake resumes traction with zero recovery hole', () => {
  const dt = 1 / 60;
  const braked = stepSpeedAndGear(
    { speedKmh: 260, gear: 'HI', transmission: 'AUTO' },
    { accelerate: false, brake: true, shiftJustPressed: false, autoGas: true },
    dt,
    { carId: 'apex_gt96' }
  );
  assert.ok(braked.speedKmh < 260 - 4, 'Brake must decelerate immediately on Frame 1');
  assert.equal(braked.isDecelerating, true);

  // Releasing brake at 156 km/h in AUTO immediately downshifts to LO and accelerates at full torque (zero lugging hole)
  const resumed = stepSpeedAndGear(
    { speedKmh: 156, gear: 'HI', transmission: 'AUTO' },
    { accelerate: false, brake: false, shiftJustPressed: false, autoGas: true },
    dt,
    { carId: 'apex_gt96' }
  );
  assert.equal(resumed.gear, 'LO');
  assert.equal(resumed.lowTorque, false);
  assert.ok(resumed.speedKmh > 157, 'Releasing brake with Auto-Gas must resume full traction immediately on Frame 1');
});

test('resolveSteerAxis preserves keyboard digital controls and direct touch steerAxis', () => {
  assert.equal(resolveSteerAxis({ left: true, right: false, steerAxis: 1 }), -1);
  assert.equal(resolveSteerAxis({ left: false, right: true, steerAxis: -1 }), 1);
  assert.equal(resolveSteerAxis({ left: false, right: false, steerAxis: -1 }), -1);
  assert.equal(resolveSteerAxis({ left: false, right: false, steerAxis: 1 }), 1);
  assert.equal(resolveSteerAxis({ left: false, right: false, steerAxis: 0 }), 0);
  assert.equal(resolveSteerAxis({ left: false, right: false, steerAxis: Number.NaN }), 0);
});

test('MultiTouchTracker isolates independent pointerIds for simultaneous steer, nitro, brake, and jammer', () => {
  const tracker = createMultiTouchTracker();

  pressTouchPointer(tracker, 10, 'steer');
  pressTouchPointer(tracker, 11, 'nitro');
  pressTouchPointer(tracker, 12, 'brake');
  pressTouchPointer(tracker, 13, 'jammer');

  assert.equal(hasActiveTouchAction(tracker, 'steer'), true);
  assert.equal(hasActiveTouchAction(tracker, 'nitro'), true);
  assert.equal(hasActiveTouchAction(tracker, 'brake'), true);
  assert.equal(hasActiveTouchAction(tracker, 'jammer'), true);
  assert.equal(getActivePointerIdForAction(tracker, 'steer'), 10);

  assert.equal(releaseTouchPointer(tracker, 11), 'nitro');
  assert.equal(hasActiveTouchAction(tracker, 'nitro'), false);
  assert.equal(hasActiveTouchAction(tracker, 'steer'), true);
  assert.equal(hasActiveTouchAction(tracker, 'brake'), true);
  assert.equal(hasActiveTouchAction(tracker, 'jammer'), true);

  clearMultiTouchTracker(tracker);
  assert.equal(hasActiveTouchAction(tracker, 'steer'), false);
  assert.equal(hasActiveTouchAction(tracker, 'brake'), false);
  assert.equal(hasActiveTouchAction(tracker, 'jammer'), false);
});
