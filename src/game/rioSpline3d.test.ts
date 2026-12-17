import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceRioLapProgress,
  createRioLapProgressState,
  createRioSplineFrame,
  createRioSurfaceSample,
  createRioTrackProjection,
  getRioCheckpointIndex,
  getRioJointBumpMeters,
  getRioSplineGeometrySummary,
  projectWorldPointToRioSplineInto,
  RIO_CHECKPOINT_COUNT,
  RIO_CURB_STEP_HEIGHT_M,
  RIO_SPLINE_CONTROL_POINT_COUNT,
  RIO_SPLINE_LENGTH_METERS,
  RIO_SPLINE_LUT_COUNT,
  RIO_SPLINE_LUT_STEP_M,
  RIO_SURFACE_PHYSICS,
  sampleRioSplineInto,
  sampleRioSurfaceAtInto,
} from './rioSpline3d';
import { RIO_CREST_1_CENTER_M, RIO_CREST_2_CENTER_M } from './rioCircuit';

function wrapDeltaS(a: number, b: number): number {
  let d = b - a;
  const half = RIO_SPLINE_LENGTH_METERS * 0.5;
  if (d > half) d -= RIO_SPLINE_LENGTH_METERS;
  else if (d < -half) d += RIO_SPLINE_LENGTH_METERS;
  return Math.abs(d);
}

test('1) Closed loop continuity across s = 0, s = 7499.99, and s = 7500', () => {
  const f0 = createRioSplineFrame();
  const fWrap = createRioSplineFrame();
  const fPreSeam = createRioSplineFrame();

  sampleRioSplineInto(f0, 0);
  sampleRioSplineInto(fWrap, RIO_SPLINE_LENGTH_METERS);
  sampleRioSplineInto(fPreSeam, RIO_SPLINE_LENGTH_METERS - 0.01);

  // Exact start/finish anchor and forward direction (-Z)
  assert.ok(Math.hypot(f0.posX, f0.posY, f0.posZ) < 1e-6);
  assert.ok(Math.abs(f0.tangentX) < 1e-6);
  assert.ok(Math.abs(f0.tangentY) < 1e-6);
  assert.ok(f0.tangentZ < -0.999999);
  assert.equal(f0.bankRad, 0);

  // Exact wrap s = 7500 === s = 0
  assert.ok(Math.hypot(f0.posX - fWrap.posX, f0.posY - fWrap.posY, f0.posZ - fWrap.posZ) < 1e-9);

  // Seamless continuity right across 7499.99 -> 0
  const posErr = Math.hypot(
    f0.posX - fPreSeam.posX,
    f0.posY - fPreSeam.posY,
    f0.posZ - fPreSeam.posZ
  );
  assert.ok(posErr < 0.05, `Expected closure pos error < 0.05m, got ${posErr}`);

  const tanDot =
    f0.tangentX * fPreSeam.tangentX +
    f0.tangentY * fPreSeam.tangentY +
    f0.tangentZ * fPreSeam.tangentZ;
  assert.ok(tanDot > 0.999, `Expected tangent dot > 0.999, got ${tanDot}`);
  assert.ok(Math.abs(f0.posY - fPreSeam.posY) < 0.05);
});

test('2) Integrated 3D LUT arc length matches 7500 ± 1.0 m', () => {
  const summary = getRioSplineGeometrySummary();
  assert.ok(RIO_SPLINE_CONTROL_POINT_COUNT >= 28 && RIO_SPLINE_CONTROL_POINT_COUNT <= 36);
  assert.equal(summary.lutCount, RIO_SPLINE_LUT_COUNT);
  assert.ok(
    Math.abs(summary.totalArcLength3dM - RIO_SPLINE_LENGTH_METERS) < 0.5,
    `Normalized arc length expected within 0.5m, got ${summary.totalArcLength3dM}`
  );

  const fA = createRioSplineFrame();
  const fB = createRioSplineFrame();
  let integratedLen = 0;
  for (let i = 0; i < RIO_SPLINE_LUT_COUNT; i++) {
    sampleRioSplineInto(fA, i * RIO_SPLINE_LUT_STEP_M);
    sampleRioSplineInto(fB, (i + 1) * RIO_SPLINE_LUT_STEP_M);
    integratedLen += Math.hypot(fB.posX - fA.posX, fB.posY - fA.posY, fB.posZ - fA.posZ);
  }

  assert.ok(
    Math.abs(integratedLen - RIO_SPLINE_LENGTH_METERS) <= 1.0,
    `Integrated LUT 3D length ${integratedLen} outside 7500 ± 1.0 m`
  );
});

test('3) Zero self-intersection across non-adjacent sections (> 250 m arc separation >= 55 m XZ)', () => {
  const summary = getRioSplineGeometrySummary();
  assert.ok(
    summary.minNonAdjacentDistXZ >= 55,
    `Expected non-adjacent XZ separation >= 55m, got ${summary.minNonAdjacentDistXZ}`
  );

  // Independent stride check over interpolated samples
  const step = 8;
  const count = Math.floor(RIO_SPLINE_LENGTH_METERS / step);
  const xs = new Float64Array(count);
  const zs = new Float64Array(count);
  const f = createRioSplineFrame();
  for (let i = 0; i < count; i++) {
    sampleRioSplineInto(f, i * step);
    xs[i] = f.posX;
    zs[i] = f.posZ;
  }

  let minDist = Infinity;
  for (let i = 0; i < count; i++) {
    const sI = i * step;
    for (let j = i + 1; j < count; j++) {
      const sJ = j * step;
      const dArc = Math.min(sJ - sI, RIO_SPLINE_LENGTH_METERS - (sJ - sI));
      if (dArc <= 250) continue;
      const d = Math.hypot(xs[j] - xs[i], zs[j] - zs[i]);
      if (d < minDist) minDist = d;
    }
  }
  assert.ok(minDist >= 55, `Min non-adjacent distance ${minDist} < 55m`);
});

test('4) CCW winding, outward +right at start & Mirante, and orthonormal frame basis', () => {
  const summary = getRioSplineGeometrySummary();
  assert.ok(summary.signedAreaXZ > 0, `Expected CCW signedAreaXZ > 0, got ${summary.signedAreaXZ}`);

  // Compute loop centroid
  const f = createRioSplineFrame();
  let sumX = 0;
  let sumZ = 0;
  const sampleCount = 375;
  for (let i = 0; i < sampleCount; i++) {
    sampleRioSplineInto(f, (i / sampleCount) * RIO_SPLINE_LENGTH_METERS);
    sumX += f.posX;
    sumZ += f.posZ;

    // Verify unit orthonormal basis at every sample
    const tLen = Math.hypot(f.tangentX, f.tangentY, f.tangentZ);
    const rLen = Math.hypot(f.rightX, f.rightY, f.rightZ);
    const uLen = Math.hypot(f.upX, f.upY, f.upZ);
    assert.ok(Math.abs(tLen - 1) < 1e-6);
    assert.ok(Math.abs(rLen - 1) < 1e-6);
    assert.ok(Math.abs(uLen - 1) < 1e-6);

    const dotTR = f.tangentX * f.rightX + f.tangentY * f.rightY + f.tangentZ * f.rightZ;
    const dotTU = f.tangentX * f.upX + f.tangentY * f.upY + f.tangentZ * f.upZ;
    const dotRU = f.rightX * f.upX + f.rightY * f.upY + f.rightZ * f.upZ;
    assert.ok(Math.abs(dotTR) < 1e-6);
    assert.ok(Math.abs(dotTU) < 1e-6);
    assert.ok(Math.abs(dotRU) < 1e-6);
  }
  const cx = sumX / sampleCount;
  const cz = sumZ / sampleCount;

  // Start line: right points outward (+X away from interior centroid)
  sampleRioSplineInto(f, 0);
  const dotStart = (f.posX - cx) * f.rightX + (f.posZ - cz) * f.rightZ;
  assert.ok(f.rightX > 0.99 && dotStart > 0);

  // Mirante Vista Chinesa (~3950 - 4100 m): high overlooking ocean on +right
  sampleRioSplineInto(f, 4020);
  const dotMirante = (f.posX - cx) * f.rightX + (f.posZ - cz) * f.rightZ;
  assert.ok(dotMirante > 0, `Expected Mirante +right to face outward, dot=${dotMirante}`);
  assert.ok(f.posY >= 36, `Expected Mirante elevation >= 36m, got ${f.posY}`);
});

test('5) Tijuca elevation (maxY >= 38m, minY >= -1m) and 2 pronounced jump crests in Sector 2', () => {
  const summary = getRioSplineGeometrySummary();
  assert.ok(summary.maxY >= 38, `Expected maxY >= 38m, got ${summary.maxY}`);
  assert.ok(summary.minY >= -1, `Expected minY >= -1m, got ${summary.minY}`);

  // Sector 1 stays low (0..5 m)
  const f = createRioSplineFrame();
  for (let s = 0; s <= 2300; s += 50) {
    sampleRioSplineInto(f, s);
    assert.ok(f.posY >= -0.2 && f.posY <= 5.0, `S1 elevation at ${s}m out of range: ${f.posY}`);
  }

  // Verify strong negative vertical curvature at both crests for Rush N64 air takeoff
  const h = 8;
  const fPrev = createRioSplineFrame();
  const fMid = createRioSplineFrame();
  const fNext = createRioSplineFrame();
  for (const crestCenter of [RIO_CREST_1_CENTER_M, RIO_CREST_2_CENTER_M]) {
    sampleRioSplineInto(fPrev, crestCenter - h);
    sampleRioSplineInto(fMid, crestCenter);
    sampleRioSplineInto(fNext, crestCenter + h);
    const d2y = (fPrev.posY - 2 * fMid.posY + fNext.posY) / (h * h);
    assert.ok(
      d2y < -0.005,
      `Crest at ${crestCenter}m needs d2y/ds2 < -0.005 m^-1 for natural launch, got ${d2y}`
    );
  }
});

test('6) Cross-section surface profile, joint bumps, and banking height variation', () => {
  const surf = createRioSurfaceSample();
  const leftSurf = createRioSurfaceSample();
  const rightSurf = createRioSurfaceSample();

  // Sector 1: asphalt, curb (+0.035m), promenade (left), sand (right)
  sampleRioSurfaceAtInto(surf, 600, 0);
  assert.equal(surf.surfaceKind, 'asphalt');
  assert.equal(surf.offroad, false);
  assert.equal(surf.gripMult, RIO_SURFACE_PHYSICS.asphalt.gripMult);

  sampleRioSurfaceAtInto(surf, 600, surf.halfRoadW + 0.4);
  assert.equal(surf.surfaceKind, 'curb');
  assert.equal(surf.curbStepM, RIO_CURB_STEP_HEIGHT_M);
  assert.equal(surf.offroad, false);
  assert.equal(surf.gripMult, RIO_SURFACE_PHYSICS.curb.gripMult);

  sampleRioSurfaceAtInto(leftSurf, 600, -(surf.curbOuterW + 0.8));
  assert.equal(leftSurf.surfaceKind, 'promenade');
  assert.equal(leftSurf.offroad, true);
  assert.ok(Math.abs(leftSurf.lateralOffsetM) < leftSurf.wallHalfW);

  sampleRioSurfaceAtInto(rightSurf, 600, surf.curbOuterW + 0.8);
  assert.equal(rightSurf.surfaceKind, 'sand');
  assert.equal(rightSurf.offroad, true);
  assert.ok(rightSurf.gripMult < 0.6 && rightSurf.rollingDragMult > 1.8);

  // Sector 2: dirt shoulder
  sampleRioSurfaceAtInto(surf, 3900, surf.curbOuterW + 0.6);
  assert.equal(surf.surfaceKind, 'dirt');
  assert.equal(surf.offroad, true);

  // Sector 3: bike_lane (left) and grass (right)
  sampleRioSurfaceAtInto(surf, 6000, 0);
  sampleRioSurfaceAtInto(leftSurf, 6000, -(surf.curbOuterW + 0.8));
  assert.equal(leftSurf.surfaceKind, 'bike_lane');
  assert.equal(leftSurf.offroad, true);

  sampleRioSurfaceAtInto(rightSurf, 6000, surf.curbOuterW + 0.8);
  assert.equal(rightSurf.surfaceKind, 'grass');
  assert.equal(rightSurf.offroad, true);

  // Joint micro-bumps hit [0.012, 0.025] m at joints and 0 between joints
  const peakJoint = getRioJointBumpMeters(4.0);
  assert.ok(peakJoint >= 0.012 - 1e-6 && peakJoint <= 0.025 + 1e-6, `Joint bump=${peakJoint}`);
  assert.equal(getRioJointBumpMeters(14.0), 0);

  // Banking creates real worldY difference across road width in curves
  let bankedS = -1;
  const f = createRioSplineFrame();
  for (let s = 300; s < RIO_SPLINE_LENGTH_METERS - 300; s += 25) {
    sampleRioSplineInto(f, s);
    if (Math.abs(f.bankRad) > 0.02) {
      bankedS = s;
      break;
    }
  }
  assert.ok(bankedS > 0, 'Expected at least one curve sample with |bankRad| > 0.02');
  sampleRioSurfaceAtInto(leftSurf, bankedS, -5.0);
  sampleRioSurfaceAtInto(rightSurf, bankedS, 5.0);
  assert.ok(
    Math.abs(leftSurf.worldY - rightSurf.worldY) > 0.1,
    `Expected banking height delta > 0.1m, got ${Math.abs(leftSurf.worldY - rightSurf.worldY)}`
  );
});

test('7) Spatial projection (< 0.15 m error, seam wrap, global fallback) and 8-checkpoint anti-cheat', () => {
  const proj = createRioTrackProjection();
  const f = createRioSplineFrame();

  const cases: readonly { s: number; lat: number; hint?: number }[] = [
    { s: 420.5, lat: -3.2, hint: 410 },
    { s: 2890.25, lat: 4.1, hint: undefined },
    { s: 4010.75, lat: -2.5, hint: 1100 }, // stale hint forces global fallback (> 28m)
    { s: 6450.3, lat: 5.5, hint: 6475 },
    { s: 7496.4, lat: -2.1, hint: 4.0 }, // hint across 7500 -> 0 seam
    { s: 3.6, lat: 2.8, hint: 7492.0 }, // point past 0 with hint before 7500
  ];

  for (const tc of cases) {
    sampleRioSplineInto(f, tc.s);
    const hLen = Math.hypot(f.tangentX, f.tangentZ);
    const flatRX = -f.tangentZ / hLen;
    const flatRZ = f.tangentX / hLen;
    const wx = f.posX + flatRX * tc.lat;
    const wz = f.posZ + flatRZ * tc.lat;

    projectWorldPointToRioSplineInto(proj, wx, wz, tc.hint);
    const sErr = wrapDeltaS(proj.s, tc.s);
    const latErr = Math.abs(proj.lateralOffsetM - tc.lat);

    assert.ok(sErr < 0.15, `s error ${sErr} >= 0.15m for s=${tc.s}, hint=${tc.hint}`);
    assert.ok(latErr < 0.15, `lat error ${latErr} >= 0.15m for lat=${tc.lat}`);
  }

  // Ordered 8-checkpoint lap progression
  assert.equal(getRioCheckpointIndex(0), 0);
  assert.equal(getRioCheckpointIndex(7499), RIO_CHECKPOINT_COUNT - 1);

  // Reverse across start line cannot register a fake lap
  const revState = createRioLapProgressState(10);
  assert.equal(advanceRioLapProgress(revState, 7490), false);
  assert.equal(revState.wrongWay, true);
  assert.equal(advanceRioLapProgress(revState, 15), false);
  assert.equal(revState.completedLaps, 0);

  // Skipping sectors (0 -> 7 -> 0) cannot register a fake lap
  const cutState = createRioLapProgressState(100);
  assert.equal(advanceRioLapProgress(cutState, 7100), false);
  assert.equal(advanceRioLapProgress(cutState, 50), false);
  assert.equal(cutState.completedLaps, 0);

  // Full forward lap in steps smaller than checkpoint zone (937.5 m) completes Lap 1
  const lapState = createRioLapProgressState(0);
  for (let s = 300; s <= 7200; s += 300) {
    assert.equal(advanceRioLapProgress(lapState, s), false);
  }
  const completed = advanceRioLapProgress(lapState, 40);
  assert.equal(completed, true);
  assert.equal(lapState.completedLaps, 1);
  assert.equal(lapState.wrongWay, false);
});
