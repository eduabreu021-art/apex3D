import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeHorizonParallaxX,
  computeNitroCameraZoom,
  computeSpeedLineCount,
  DROP_SHADOW_OFFSET_X,
  DROP_SHADOW_OFFSET_Y,
  getBodyRollOffsetPx,
  getCarExclusiveAnimKind,
  HORIZON_HEIGHT_PX,
  NITRO_ZOOM_OUT_SCALE,
  pickSidePropIndices,
  shouldDrawCurveScrubMark,
  shouldShowKineticSpeedLines,
  STAGE_HORIZON_SKY,
} from './artDirection';
import { STAGE_ORDER } from './stages';

test('Horizon parallax shifts strictly inversely to upcoming road curvature', () => {
  assert.equal(HORIZON_HEIGHT_PX, 36);

  // Curve bending right (+curveOffset) must move horizon left (wrapping below tileWidth)
  const rightCurvePx = computeHorizonParallaxX(24, 0, 640);
  assert.ok(rightCurvePx > 580 && rightCurvePx < 640, `Expected negative wrapped shift, got ${rightCurvePx}`);

  // Curve bending left (-curveOffset) moves horizon right (> 0)
  const leftCurvePx = computeHorizonParallaxX(-24, 0, 640);
  assert.ok(leftCurvePx > 20 && leftCurvePx < 60, `Expected positive shift, got ${leftCurvePx}`);

  // Straight road with zero player offset sits at 0
  assert.equal(computeHorizonParallaxX(0, 0, 640), 0);
});

test('5-prop sector catalog alternates left/right props cleanly without side-by-side duplicates', () => {
  for (let tileId = 0; tileId < 12; tileId++) {
    const { leftIdx, rightIdx } = pickSidePropIndices(tileId, 5);
    assert.ok(leftIdx >= 0 && leftIdx < 5);
    assert.ok(rightIdx >= 0 && rightIdx < 5);
    assert.notEqual(leftIdx, rightIdx);
  }
});

test('Drop shadow constants (+6X, +8Y), Nitro 4% zoom-out, exclusive animations, and speed lines work cleanly', () => {
  assert.equal(DROP_SHADOW_OFFSET_X, 6);
  assert.equal(DROP_SHADOW_OFFSET_Y, 8);
  assert.equal(NITRO_ZOOM_OUT_SCALE, 0.96);

  // Smooth zoom-out toward 0.96 during Nitro and back toward 1.0 when released
  let zoom = 1.0;
  for (let i = 0; i < 30; i++) {
    zoom = computeNitroCameraZoom(zoom, true, 1 / 60);
  }
  assert.ok(zoom < 0.97 && zoom >= 0.96, `Expected zoom near 0.96, got ${zoom}`);
  for (let i = 0; i < 45; i++) {
    zoom = computeNitroCameraZoom(zoom, false, 1 / 60);
  }
  assert.ok(zoom > 0.995 && zoom <= 1.0, `Expected zoom returning to 1.0, got ${zoom}`);

  // Exclusive car animations mapping
  assert.equal(getCarExclusiveAnimKind('blackbird_v8'), 'supercharger_pulse');
  assert.equal(getCarExclusiveAnimKind('dominator_rt'), 'supercharger_pulse');
  assert.equal(getCarExclusiveAnimKind('shadow_2000'), 'led_scanner');
  assert.equal(getCarExclusiveAnimKind('chrono_85'), 'electric_coils');
  assert.equal(getCarExclusiveAnimKind('champs_53'), 'champs_53');
  assert.equal(getCarExclusiveAnimKind('ecto_59'), 'siren_bar');
  assert.equal(getCarExclusiveAnimKind('enforcer_swat'), 'siren_bar');
  assert.equal(getCarExclusiveAnimKind('hyperion_2099'), 'plasma_thrusters');

  assert.equal(getBodyRollOffsetPx(0), 0);
  assert.equal(getBodyRollOffsetPx(-1), -2);
  assert.equal(getBodyRollOffsetPx(1), 2);

  assert.equal(shouldDrawCurveScrubMark(0.04), false);
  assert.equal(shouldDrawCurveScrubMark(0.18), true);
  assert.equal(shouldDrawCurveScrubMark(-0.22), true);

  assert.equal(shouldShowKineticSpeedLines(380, false), false);
  assert.equal(shouldShowKineticSpeedLines(405, false), true);
  assert.equal(shouldShowKineticSpeedLines(260, true), true);
  assert.equal(computeSpeedLineCount(260, true), 22);
  assert.equal(computeSpeedLineCount(350, false), 0);

  for (const sid of STAGE_ORDER) {
    assert.ok(STAGE_HORIZON_SKY[sid], `Missing horizon palette for stage ${sid}`);
  }
});
