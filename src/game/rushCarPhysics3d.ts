import { wrapRioLapMeters } from './rioCircuit';
import {
  RIO_CURB_STEP_HEIGHT_M,
  RIO_SURFACE_PHYSICS,
  createRioTrackProjection,
  getRioJointBumpMeters,
  projectWorldPointToRioSplineInto,
  sampleRioSplineInto,
  sampleRioSurfaceAtInto,
  type RioSurfaceKind,
  type RioTrackProjection,
} from './rioSpline3d';

export const RUSH_GRAVITY_MPS2 = 16.8;
export const RUSH_SUBSTEP_MAX_DT = 1 / 120;
export const RUSH_TIRE_PEAK_LAT_ACCEL_MPS2 = 22.8;
export const RUSH_ASPHALT_BRAKE_DECEL_MPS2 = 26.0;
export const RUSH_MAX_WALL_OFFSET_MARGIN_M = 0.95;

const CAR_WHEELBASE_M = 2.65;
const CG_TO_FRONT_M = 1.25;
const CG_TO_REAR_M = 1.40;
const FRONT_CORNERING_STIFFNESS = 15.2; // rad^-1 effective normalized stiffness
const REAR_CORNERING_STIFFNESS = 15.6;  // slight understeer stability bias (canta pneu sem rodar fácil)
const SUSPENSION_SPRING_K = 78.0;
const SUSPENSION_DAMPER_C = 9.2;
const SUSPENSION_MIN_M = -0.22;
const SUSPENSION_MAX_M = 0.12;

export interface RushCarHandlingSpec {
  topSpeedKmh: number;
  nitroBoostKmh: number;
  accelPower: number;
  brakePower: number;
  gripLevel: number;
  turnResponse: number;
  chassisRollScale: number;
}

export const DEFAULT_RUSH_CAR_HANDLING_SPEC: RushCarHandlingSpec = {
  topSpeedKmh: 282,
  nitroBoostKmh: 34,
  accelPower: 1.0,
  brakePower: 1.0,
  gripLevel: 1.0,
  turnResponse: 1.0,
  chassisRollScale: 1.0,
};

export interface RushCarInput3D {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. +1 (right)
  nitroActive: boolean;
  tcsEnabled: boolean;
  handbrakeOrDrift: boolean;
}

export interface RushCarState3D {
  // Free 3D world pose & velocity
  worldX: number;
  worldY: number;
  worldZ: number;
  vx: number;
  vy: number;
  vz: number;
  headingYaw: number;
  yawRate: number;
  steerAngleRad: number;

  // Local & tire telemetry
  speedMs: number;
  speedKmh: number;
  forwardSpeedMs: number;
  lateralSpeedMs: number;
  slipAngleRad: number;
  lateralLoadRatio: number;
  tireSquealIntensity: number;
  isDrifting: boolean;
  isReversing: boolean;

  // Track spatial relation
  trackS: number;
  lateralOffsetM: number;
  wallHalfW: number;
  surfaceKind: RioSurfaceKind;
  onOffroad: boolean;
  onCurb: boolean;
  roadHeightY: number;
  roadSlopeGrade: number;
  roadBankRad: number;
  roadUpX: number;
  roadUpY: number;
  roadUpZ: number;

  // Vertical, crest jump & suspension
  isGrounded: boolean;
  altitudeM: number;
  airTimeSec: number;
  suspensionOffsetY: number;
  suspensionVelY: number;
  visualRoll: number;
  visualPitch: number;
  landingCompression: number;

  // Wall collision
  wallGrindSide: -1 | 0 | 1;
  wallImpactIntensity: number;
  wallImpactSeq: number;

  // Internal pre-allocated scratch state (zero allocation per step)
  _proj: RioTrackProjection;
  _prevExpectedVy: number;
  _prevSurfaceKind: RioSurfaceKind;
  _prevJointBumpM: number;
  _wallImpactCooldownSec: number;
  _lastLatAccelMps2: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  const t = 1 - Math.exp(-lambda * dt);
  return current + (target - current) * t;
}

function wrapAngleRad(a: number): number {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
}

/**
 * Smooth saturating tire curve (~linear near 0, soft plateau near 1.0, no cliff drop).
 */
function evalTireForceRatio(normalizedSlip: number): number {
  return Math.tanh(normalizedSlip);
}

export function createRushCarState3D(): RushCarState3D {
  const state: RushCarState3D = {
    worldX: 0,
    worldY: 0,
    worldZ: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    headingYaw: 0,
    yawRate: 0,
    steerAngleRad: 0,

    speedMs: 0,
    speedKmh: 0,
    forwardSpeedMs: 0,
    lateralSpeedMs: 0,
    slipAngleRad: 0,
    lateralLoadRatio: 0,
    tireSquealIntensity: 0,
    isDrifting: false,
    isReversing: false,

    trackS: 0,
    lateralOffsetM: 0,
    wallHalfW: 10.25,
    surfaceKind: 'asphalt',
    onOffroad: false,
    onCurb: false,
    roadHeightY: 0,
    roadSlopeGrade: 0,
    roadBankRad: 0,
    roadUpX: 0,
    roadUpY: 1,
    roadUpZ: 0,

    isGrounded: true,
    altitudeM: 0,
    airTimeSec: 0,
    suspensionOffsetY: 0,
    suspensionVelY: 0,
    visualRoll: 0,
    visualPitch: 0,
    landingCompression: 0,

    wallGrindSide: 0,
    wallImpactIntensity: 0,
    wallImpactSeq: 0,

    _proj: createRioTrackProjection(),
    _prevExpectedVy: 0,
    _prevSurfaceKind: 'asphalt',
    _prevJointBumpM: 0,
    _wallImpactCooldownSec: 0,
    _lastLatAccelMps2: 0,
  };

  resetRushCarState3D(state, 0, 0);
  return state;
}

export function resetRushCarState3D(
  state: RushCarState3D,
  startS = 0,
  startLateralM = 0
): void {
  const s = wrapRioLapMeters(startS);
  const proj = state._proj;
  sampleRioSplineInto(proj.frame, s);
  const frame = proj.frame;
  const maxWall = Math.max(4.0, frame.wallHalfW - RUSH_MAX_WALL_OFFSET_MARGIN_M);
  const clampedLat = clamp(startLateralM, -maxWall, maxWall);

  sampleRioSurfaceAtInto(proj.surface, s, clampedLat);
  const surf = proj.surface;

  const hLen = Math.max(1e-9, Math.hypot(frame.tangentX, frame.tangentZ));
  const hx = frame.tangentX / hLen;
  const hz = frame.tangentZ / hLen;
  const flatRightX = -hz;
  const flatRightZ = hx;

  const smoothRoadY = frame.posY + frame.rightY * clampedLat;

  state.worldX = frame.posX + flatRightX * clampedLat;
  state.worldY = smoothRoadY;
  state.worldZ = frame.posZ + flatRightZ * clampedLat;
  state.vx = 0;
  state.vy = 0;
  state.vz = 0;
  state.headingYaw = Math.atan2(-hx, -hz);
  state.yawRate = 0;
  state.steerAngleRad = 0;

  state.speedMs = 0;
  state.speedKmh = 0;
  state.forwardSpeedMs = 0;
  state.lateralSpeedMs = 0;
  state.slipAngleRad = 0;
  state.lateralLoadRatio = 0;
  state.tireSquealIntensity = 0;
  state.isDrifting = false;
  state.isReversing = false;

  state.trackS = frame.s;
  state.lateralOffsetM = clampedLat;
  state.wallHalfW = frame.wallHalfW;
  state.surfaceKind = surf.surfaceKind;
  state.onOffroad = surf.offroad;
  state.onCurb = surf.surfaceKind === 'curb';
  state.roadHeightY = smoothRoadY;
  state.roadSlopeGrade = frame.slopeGrade;
  state.roadBankRad = frame.bankRad;
  state.roadUpX = frame.upX;
  state.roadUpY = frame.upY;
  state.roadUpZ = frame.upZ;

  state.isGrounded = true;
  state.altitudeM = 0;
  state.airTimeSec = 0;
  state.suspensionOffsetY = 0;
  state.suspensionVelY = 0;
  state.visualRoll = 0;
  state.visualPitch = Math.atan(frame.slopeGrade);
  state.landingCompression = 0;

  state.wallGrindSide = 0;
  state.wallImpactIntensity = 0;

  state._prevExpectedVy = 0;
  state._prevSurfaceKind = surf.surfaceKind;
  state._prevJointBumpM = surf.jointBumpM;
  state._wallImpactCooldownSec = 0;
  state._lastLatAccelMps2 = 0;
}

export function stepRushCarPhysics3D(
  state: RushCarState3D,
  input: RushCarInput3D,
  spec: RushCarHandlingSpec,
  dtSec: number
): void {
  if (!Number.isFinite(dtSec) || dtSec <= 0) return;

  const clampedDt = Math.min(dtSec, 0.05);
  const subSteps = Math.max(1, Math.ceil(clampedDt / RUSH_SUBSTEP_MAX_DT));
  const subDt = clampedDt / subSteps;

  const throttleIn = clamp01(input.throttle);
  const brakeIn = clamp01(input.brake);
  const steerIn = clamp(input.steer, -1, 1);
  const topSpeedKmh = clamp(spec.topSpeedKmh, 180, 340);
  const nitroBoostKmh = input.nitroActive ? clamp(spec.nitroBoostKmh, 0, 50) : 0;
  const maxFwdSpeedMs = (topSpeedKmh + nitroBoostKmh) / 3.6;
  const maxReverseSpeedMs = 15.0; // ~54 km/h
  const accelPower = clamp(spec.accelPower, 0.5, 1.8);
  const brakePower = clamp(spec.brakePower, 0.5, 1.8);
  const gripLevel = clamp(spec.gripLevel, 0.5, 1.6);
  const turnResponse = clamp(spec.turnResponse, 0.5, 1.8);
  const rollScale = clamp(spec.chassisRollScale, 0.3, 1.8);

  state.wallGrindSide = 0;
  state.wallImpactIntensity = Math.max(0, state.wallImpactIntensity - clampedDt * 2.8);
  state.landingCompression = Math.max(0, state.landingCompression - clampedDt * 3.5);

  const proj = state._proj;

  for (let stepIdx = 0; stepIdx < subSteps; stepIdx++) {
    if (state._wallImpactCooldownSec > 0) {
      state._wallImpactCooldownSec = Math.max(0, state._wallImpactCooldownSec - subDt);
    }

    // 1. Project current world position onto closed 3D Rio spline
    projectWorldPointToRioSplineInto(proj, state.worldX, state.worldZ, state.trackS);
    const frame = proj.frame;
    const surf = proj.surface;

    const smoothRoadY = frame.posY + frame.rightY * proj.lateralOffsetM;
    const surfaceProps = RIO_SURFACE_PHYSICS[surf.surfaceKind];

    // 2. Car local orthonormal XZ frame (headingYaw = 0 -> -Z, +X right)
    const sinYaw = Math.sin(state.headingYaw);
    const cosYaw = Math.cos(state.headingYaw);
    const fwdX = -sinYaw;
    const fwdZ = -cosYaw;
    const rightX = cosYaw;
    const rightZ = -sinYaw;

    const origVFwd = state.vx * fwdX + state.vz * fwdZ;
    const origVLat = state.vx * rightX + state.vz * rightZ;
    let vFwd = origVFwd;
    let vLat = origVLat;
    const horizSpeedMs = Math.hypot(vFwd, vLat);
    const speedNorm = clamp01(horizSpeedMs / Math.max(40, topSpeedKmh / 3.6));

    // 3. Speed-sensitive steering response (agile 360° at low speed, surgical at 280 km/h)
    const maxSteerAngle =
      (0.555 * Math.exp(-speedNorm * 2.05) + 0.054) * clamp(turnResponse, 0.7, 1.35);
    const targetSteerAngle = -steerIn * maxSteerAngle; // steer = -1 (left) -> +angle; +1 (right) -> -angle
    const steerTau = steerIn === 0 ? 0.085 : 0.072;
    state.steerAngleRad = damp(state.steerAngleRad, targetSteerAngle, 1 / steerTau, subDt);

    // 4. Longitudinal acceleration, engine braking, reverse & real surface rolling drag
    let longAccel = 0;
    const isStoppedOrSlow = Math.abs(vFwd) < 1.2;
    const wantsReverse =
      brakeIn > 0.25 && throttleIn < 0.1 && (vFwd <= 0.35 || state.isReversing);

    if (state.isGrounded) {
      if (wantsReverse) {
        state.isReversing = true;
        const revRatio = clamp01(Math.max(0, -vFwd) / maxReverseSpeedMs);
        longAccel -= (1 - revRatio) * 11.5 * accelPower * brakeIn;
      } else {
        if (vFwd >= -0.2 && throttleIn > 0.05) {
          state.isReversing = false;
        } else if (vFwd >= 0) {
          state.isReversing = false;
        }

        if (brakeIn > 0.02 && vFwd > 0.35) {
          const surfaceBrakeGrip = clamp(0.45 + 0.55 * surf.gripMult, 0.45, 1.05);
          longAccel -=
            RUSH_ASPHALT_BRAKE_DECEL_MPS2 * brakePower * surfaceBrakeGrip * brakeIn;
        } else if (throttleIn > 0.01) {
          const speedFrac = clamp01(Math.max(0, vFwd) / maxFwdSpeedMs);
          // Strong launch torque tapering cleanly near Vmax
          const baseDriveAccel =
            (15.0 * (1 - speedFrac * 0.78) + (input.nitroActive ? 5.2 : 0)) * accelPower;
          const tractionMult = clamp(0.62 + 0.38 * surf.gripMult, 0.62, 1.0);
          const effThrottle = throttleIn * (0.45 + 0.55 * throttleIn);
          longAccel += baseDriveAccel * effThrottle * tractionMult;
        }
      }

      // Slope grade resistance along car heading
      const headingTrackDot = fwdX * frame.tangentX + fwdZ * frame.tangentZ;
      longAccel -= RUSH_GRAVITY_MPS2 * frame.slopeGrade * headingTrackDot * 0.55;

      // Baseline aero + rolling resistance calibrated around topSpeedKmh, plus heavy offroad drag
      const aeroCoef = 0.00058;
      const baseRolling = 0.24;
      const dragMult = surf.rollingDragMult;
      const signFwd = vFwd >= 0 ? 1 : -1;
      const speedAbs = Math.abs(vFwd);

      let totalDrag =
        baseRolling * dragMult +
        aeroCoef * speedAbs * speedAbs * (0.85 + 0.15 * dragMult);

      if (dragMult > 1.02 && speedAbs > 2.0) {
        // Deep sand / dirt / grass rolling sink drag (noticeable bleed at high speed)
        const extraDrag = dragMult - 1.0;
        const nitroShield = input.nitroActive ? 0.45 : 1.0;
        totalDrag += extraDrag * (9.5 + 0.165 * speedAbs) * nitroShield;
      }

      // Gentle coasting engine-brake when no pedal pressed
      if (throttleIn < 0.05 && brakeIn < 0.05 && !wantsReverse) {
        totalDrag += 1.45;
      }

      const dragDelta = Math.min(speedAbs, totalDrag * subDt);
      vFwd -= signFwd * dragDelta;

      // Soft Vmax limiter (prevents exceeding tuned top speed without hard snap)
      if (vFwd > maxFwdSpeedMs) {
        const overspeed = vFwd - maxFwdSpeedMs;
        vFwd -= Math.min(overspeed, (4.5 + overspeed * 3.0) * subDt);
      } else if (vFwd < -maxReverseSpeedMs) {
        vFwd = -maxReverseSpeedMs;
      }
      if (isStoppedOrSlow && throttleIn < 0.05 && brakeIn < 0.05 && Math.abs(vFwd) < 0.25) {
        vFwd = 0;
      }
    } else {
      // Minimal air drag while soaring
      vFwd *= Math.exp(-0.04 * subDt);
    }

    vFwd += longAccel * subDt;

    // 5. Tire lateral forces & yaw dynamics ("parece que vai derrapar, mas só canta pneu")
    let currentLatAccel = 0;
    let loadRatio = 0;

    if (state.isGrounded) {
      const peakLatAccel = RUSH_TIRE_PEAK_LAT_ACCEL_MPS2 * gripLevel * surf.gripMult;

      // Weight transfer modulates front vs rear tire bite cleanly
      const brakeTransfer = clamp01(brakeIn * (vFwd > 4 ? 1 : 0)) * 0.18;
      const accelTransfer = clamp01(throttleIn) * 0.06;
      const handbrakePenalty = input.handbrakeOrDrift ? 0.36 : 0;
      const frontGripCap = peakLatAccel * (0.96 + brakeTransfer - accelTransfer * 0.5);
      const rearGripCap = peakLatAccel * (1.06 - brakeTransfer * 0.85 - handbrakePenalty + accelTransfer * 0.4);

      if (Math.abs(vFwd) < 3.5) {
        // Low-speed kinematic bicycle mode: zero tire oscillation, crisp 360° & reverse maneuverability
        const effSpeed = vFwd;
        const targetYawRate =
          Math.abs(effSpeed) > 0.15
            ? (effSpeed / CAR_WHEELBASE_M) * Math.tan(state.steerAngleRad)
            : 0;
        state.yawRate = damp(state.yawRate, targetYawRate, 16.0, subDt);
        state.headingYaw = wrapAngleRad(state.headingYaw + state.yawRate * subDt);

        // Damp residual lateral slip quickly at crawling speed
        const latDamp = Math.min(Math.abs(vLat), peakLatAccel * 0.8 * subDt);
        vLat -= Math.sign(vLat) * latDamp;
        currentLatAccel = vLat !== 0 ? -Math.sign(vLat) * peakLatAccel * 0.25 : 0;
        loadRatio = clamp(Math.abs(vFwd * state.yawRate) / Math.max(8, peakLatAccel), 0, 1.5);

        // In kinematic crawl mode, velocity aligns smoothly with the updated heading
        const nSinYaw = Math.sin(state.headingYaw);
        const nCosYaw = Math.cos(state.headingYaw);
        state.vx = -nSinYaw * vFwd + nCosYaw * vLat;
        state.vz = -nCosYaw * vFwd - nSinYaw * vLat;
      } else {
        const absFwd = Math.max(4.5, Math.abs(vFwd));
        const fwdSign = vFwd >= 0 ? 1 : -1;

        // Axle lateral velocities in car frame (positive = +right)
        const vFrontLat = vLat - CG_TO_FRONT_M * state.yawRate;
        const vRearLat = vLat + CG_TO_REAR_M * state.yawRate;

        // Slip angles (negative tire angle = right turn -> positive +right force)
        const steerEff = fwdSign >= 0 ? state.steerAngleRad : -state.steerAngleRad;
        const alphaFront = -steerEff - Math.atan2(vFrontLat, absFwd);
        const alphaRear = -Math.atan2(vRearLat, absFwd);

        const normSlipFront = (alphaFront * FRONT_CORNERING_STIFFNESS) / Math.max(0.45, surf.gripMult);
        const normSlipRear = (alphaRear * REAR_CORNERING_STIFFNESS) / Math.max(0.45, surf.gripMult);

        const latAccelFront = frontGripCap * evalTireForceRatio(normSlipFront);
        const latAccelRear = rearGripCap * evalTireForceRatio(normSlipRear);

        // Weight-averaged lateral acceleration & yaw moment around CG
        // Front axle force pushing +right rotates nose RIGHT (yawRate < 0); rear +right rotates nose LEFT (yawRate > 0)
        const netLatAccel = 0.5 * (latAccelFront + latAccelRear);
        const yawMomentAccel =
          (-CG_TO_FRONT_M * latAccelFront + CG_TO_REAR_M * latAccelRear) / 2.2;

        // Banking lateral gravity assist along track right (projected onto car right)
        const carTrackRightAlign =
          rightX * frame.rightX + rightZ * frame.rightZ;
        const bankLatAccel =
          -RUSH_GRAVITY_MPS2 * Math.sin(frame.bankRad) * carTrackRightAlign;

        vLat += (netLatAccel + bankLatAccel) * subDt;
        state.yawRate += yawMomentAccel * subDt;

        // Gentle TCS stabilization above ~13° slip + aerodynamic yaw damping in straight line
        const cgSlipRad = Math.atan2(vLat, absFwd);
        if (input.tcsEnabled) {
          const absCgSlip = Math.abs(cgSlipRad);
          if (absCgSlip > 0.22) {
            const excess = clamp01((absCgSlip - 0.22) / 0.24);
            const maxGripYaw = (peakLatAccel * 0.96) / Math.max(8, absFwd);
            const tcsTargetYaw = clamp(
              (vFwd / CAR_WHEELBASE_M) * Math.sin(steerEff),
              -maxGripYaw,
              maxGripYaw
            );
            // Smooth counter-yaw & lateral stabilization keeping car planted without killing tire squeal
            state.yawRate = damp(
              state.yawRate,
              tcsTargetYaw,
              3.5 + excess * 7.5,
              subDt
            );
            vLat *= Math.exp(-excess * 3.2 * subDt);
          }
          if (Math.abs(steerIn) < 0.06 && absCgSlip < 0.12) {
            state.yawRate *= Math.exp(-2.8 * subDt);
          }
        }

        // Physical yaw rate ceiling preventing unreal helicopter spins
        const maxSafeYawRate = clamp(2.3 - speedNorm * 1.35, 0.65, 2.3);
        state.yawRate = clamp(state.yawRate, -maxSafeYawRate, maxSafeYawRate);
        state.headingYaw = wrapAngleRad(state.headingYaw + state.yawRate * subDt);

        // Apply Newtonian force impulses in the pre-step basis (preserving inertial world momentum)
        const deltaVFwd = vFwd - origVFwd;
        const deltaVLat = vLat - origVLat;
        state.vx += fwdX * deltaVFwd + rightX * deltaVLat;
        state.vz += fwdZ * deltaVFwd + rightZ * deltaVLat;

        currentLatAccel = netLatAccel;
        loadRatio = clamp(
          Math.max(Math.abs(latAccelFront), Math.abs(latAccelRear)) /
            Math.max(6, RUSH_TIRE_PEAK_LAT_ACCEL_MPS2 * gripLevel),
          0,
          1.5
        );
      }
    } else {
      // Airborne: preserve horizontal inertia cleanly with subtle mid-air steer yaw trim
      const airTargetYawRate = -steerIn * 0.32;
      state.yawRate = damp(state.yawRate, airTargetYawRate, 2.2, subDt);
      state.headingYaw = wrapAngleRad(state.headingYaw + state.yawRate * subDt);
      const deltaVFwd = vFwd - origVFwd;
      state.vx += fwdX * deltaVFwd;
      state.vz += fwdZ * deltaVFwd;
      loadRatio = 0;
    }

    // 6. Advance horizontal world position & re-project onto spline
    state.worldX += state.vx * subDt;
    state.worldZ += state.vz * subDt;

    projectWorldPointToRioSplineInto(proj, state.worldX, state.worldZ, state.trackS);
    const postFrame = proj.frame;
    const postSurf = proj.surface;
    const postHLen = Math.max(1e-9, Math.hypot(postFrame.tangentX, postFrame.tangentZ));
    const postHx = postFrame.tangentX / postHLen;
    const postHz = postFrame.tangentZ / postHLen;
    const postFlatRightX = -postHz;
    const postFlatRightZ = postHx;

    // 7. Physical barrier collision at ±(wallHalfW - 0.95 m) in world XZ space
    const wallLimitM = Math.max(4.0, postFrame.wallHalfW - RUSH_MAX_WALL_OFFSET_MARGIN_M);
    if (Math.abs(proj.lateralOffsetM) > wallLimitM) {
      const wallSide: -1 | 1 = proj.lateralOffsetM > 0 ? 1 : -1;
      const clampedLat = wallSide * wallLimitM;
      const excessLat = proj.lateralOffsetM - clampedLat;

      state.worldX -= postFlatRightX * excessLat;
      state.worldZ -= postFlatRightZ * excessLat;
      proj.lateralOffsetM = clampedLat;

      const outNormalX = wallSide * postFlatRightX;
      const outNormalZ = wallSide * postFlatRightZ;
      const vOutward = state.vx * outNormalX + state.vz * outNormalZ;
      const vTang = state.vx * postHx + state.vz * postHz;

      if (vOutward > 0) {
        const isHardSlam = vOutward > 8.0;
        const restitution = isHardSlam ? 0.18 : 0.02;
        const tangentFriction = clamp(0.03 + vOutward * 0.012, 0.03, 0.34);

        const newVOut = -vOutward * restitution;
        const newVTang = vTang * (1 - tangentFriction);

        state.vx = postHx * newVTang + outNormalX * newVOut;
        state.vz = postHz * newVTang + outNormalZ * newVOut;

        // Smooth wall-slide nose alignment toward guardrail tangent at speed (prevents catching without locking low-speed turns)
        if (vTang > 5.0) {
          const trackYaw = Math.atan2(-postHx, -postHz);
          const yawErr = wrapAngleRad(trackYaw - state.headingYaw);
          const alignStrength = isHardSlam ? 4.5 : 8.5;
          state.headingYaw = wrapAngleRad(
            state.headingYaw + yawErr * clamp01(alignStrength * subDt)
          );
          state.yawRate *= 0.45;
        }

        state.wallGrindSide = wallSide;
        if (vOutward > 4.2 && state._wallImpactCooldownSec <= 0) {
          state.wallImpactIntensity = Math.max(
            state.wallImpactIntensity,
            clamp((vOutward - 3.0) / 22, 0.18, 1.0)
          );
          state.wallImpactSeq += 1;
          state._wallImpactCooldownSec = 0.18;
        } else if (Math.abs(vTang) > 12) {
          state.wallImpactIntensity = Math.max(state.wallImpactIntensity, 0.1);
        }
      } else {
        state.wallGrindSide = wallSide;
      }

      // Refresh surface classification after clamping to barrier
      sampleRioSurfaceAtInto(proj.surface, postFrame.s, clampedLat);
    }

    // 8. Vertical crest jump physics & anti-catapult suspension isolation
    const postSmoothRoadY = postFrame.posY + postFrame.rightY * proj.lateralOffsetM;
    const vAlongTrack = state.vx * postFrame.tangentX + state.vz * postFrame.tangentZ;
    const expectedVy = vAlongTrack * postFrame.slopeGrade;

    if (state.isGrounded) {
      const ballisticVy = state._prevExpectedVy - RUSH_GRAVITY_MPS2 * subDt;
      const ballisticY =
        state.worldY + state._prevExpectedVy * subDt - 0.5 * RUSH_GRAVITY_MPS2 * subDt * subDt;

      // Natural crest takeoff ONLY when spline slope drops faster than gravity (never from curb/joint step)
      const crestDropRate =
        vAlongTrack > 25 && ballisticVy > expectedVy + 0.035 && ballisticY > postSmoothRoadY + 1e-4;

      if (crestDropRate) {
        state.worldY = ballisticY;
        state.vy = ballisticVy;
        state._prevExpectedVy = ballisticVy;

        if (state.worldY > postSmoothRoadY + 0.035 && state.vy - RUSH_GRAVITY_MPS2 * subDt > expectedVy + 0.35) {
          state.isGrounded = false;
          state.airTimeSec = subDt;
          state.suspensionVelY -= 1.1; // tire unload
        }
      } else {
        state.worldY = postSmoothRoadY;
        state.vy = expectedVy;
        state._prevExpectedVy = expectedVy;
        state.airTimeSec = 0;
      }
    } else {
      state.vy -= RUSH_GRAVITY_MPS2 * subDt;
      state.worldY += state.vy * subDt;
      state.airTimeSec += subDt;
      state._prevExpectedVy = expectedVy;

      if (state.worldY <= postSmoothRoadY) {
        const relImpactVy = Math.max(0, expectedVy - state.vy);
        state.worldY = postSmoothRoadY;
        state.vy = expectedVy;
        state.isGrounded = true;
        state.airTimeSec = 0;

        // Impact compression impulse into suspension spring-damper
        const compImpulse = clamp(relImpactVy * 0.28, 0.25, 4.2);
        state.suspensionVelY -= compImpulse;
        state.landingCompression = Math.max(
          state.landingCompression,
          clamp(relImpactVy / 14.0, 0.08, 1.0)
        );
      }
    }

    // 9. Suspension spring-damper (curb step, expansion joints & off-road bumps excite ONLY suspensionOffsetY)
    let bumpTargetOffset = 0;
    if (state.isGrounded) {
      const jointBumpNow = getRioJointBumpMeters(postFrame.s);
      if (state._prevSurfaceKind !== 'curb' && postSurf.surfaceKind === 'curb') {
        state.suspensionVelY += 1.05; // crisp curb-lip kick upward into spring
      } else if (state._prevSurfaceKind === 'curb' && postSurf.surfaceKind !== 'curb') {
        state.suspensionVelY -= 0.75; // drop off curb lip
      }
      const jointDelta = jointBumpNow - state._prevJointBumpM;
      if (Math.abs(jointDelta) > 0.002) {
        state.suspensionVelY += clamp(jointDelta * 18, -0.65, 0.65);
      }
      state._prevJointBumpM = jointBumpNow;

      const sProps = RIO_SURFACE_PHYSICS[postSurf.surfaceKind];
      const curbLipStatic = postSurf.surfaceKind === 'curb' ? RIO_CURB_STEP_HEIGHT_M * 0.35 : 0;
      const surfaceRipple =
        sProps.bumpAmpM *
        Math.sin(postFrame.s * (0.4 + sProps.bumpFreqHz * 0.06) + Math.abs(proj.lateralOffsetM) * 1.4);
      const loadSquat = clamp(
        (longAccel * 0.0032) - Math.abs(currentLatAccel) * 0.0012,
        -0.045,
        0.045
      );
      bumpTargetOffset = curbLipStatic + surfaceRipple * (horizSpeedMs > 5 ? 1 : 0) + loadSquat;
    } else {
      bumpTargetOffset = 0.045; // wheels droop gently relative to chassis in air
      state._prevJointBumpM = 0;
    }
    state._prevSurfaceKind = postSurf.surfaceKind;

    const springDisp = state.suspensionOffsetY - bumpTargetOffset;
    const springAcc = -SUSPENSION_SPRING_K * springDisp - SUSPENSION_DAMPER_C * state.suspensionVelY;
    state.suspensionVelY += springAcc * subDt;
    state.suspensionOffsetY = clamp(
      state.suspensionOffsetY + state.suspensionVelY * subDt,
      SUSPENSION_MIN_M,
      SUSPENSION_MAX_M
    );

    // 10. Visual chassis roll & pitch weight transfer
    const targetPitch = state.isGrounded
      ? clamp(
          Math.atan(postFrame.slopeGrade) +
            (longAccel / 16.0) * 0.042 +
            (input.nitroActive ? 0.018 : 0) +
            state.suspensionOffsetY * 0.14,
          -0.28,
          0.28
        )
      : clamp(
          Math.atan2(state.vy, Math.max(12, Math.hypot(state.vx, state.vz))) * 0.72,
          -0.32,
          0.32
        );

    const targetRoll = state.isGrounded
      ? clamp((-currentLatAccel / RUSH_TIRE_PEAK_LAT_ACCEL_MPS2) * 0.095 * rollScale, -0.14, 0.14)
      : clamp(steerIn * 0.12, -0.22, 0.22);

    state.visualPitch = damp(state.visualPitch, targetPitch, 11.0, subDt);
    state.visualRoll = damp(state.visualRoll, targetRoll, 10.5, subDt);

    // 11. Export final frame telemetry
    const fSin = Math.sin(state.headingYaw);
    const fCos = Math.cos(state.headingYaw);
    const finalFwdX = -fSin;
    const finalFwdZ = -fCos;
    const finalRightX = fCos;
    const finalRightZ = -fSin;

    const finalVFwd = state.vx * finalFwdX + state.vz * finalFwdZ;
    const finalVLat = state.vx * finalRightX + state.vz * finalRightZ;
    const finalHorizSpeed = Math.hypot(state.vx, state.vz);
    const slipAngleRad =
      finalHorizSpeed > 2.5 ? Math.atan2(finalVLat, Math.max(2.0, Math.abs(finalVFwd))) : 0;

    state.trackS = postFrame.s;
    state.lateralOffsetM = proj.lateralOffsetM;
    state.wallHalfW = postFrame.wallHalfW;
    state.surfaceKind = postSurf.surfaceKind;
    state.onOffroad = postSurf.offroad;
    state.onCurb = postSurf.surfaceKind === 'curb';
    state.roadHeightY = postSmoothRoadY;
    state.roadSlopeGrade = postFrame.slopeGrade;
    state.roadBankRad = postFrame.bankRad;
    state.roadUpX = postFrame.upX;
    state.roadUpY = postFrame.upY;
    state.roadUpZ = postFrame.upZ;

    state.speedMs = finalHorizSpeed;
    state.speedKmh = finalHorizSpeed * 3.6;
    state.forwardSpeedMs = finalVFwd;
    state.lateralSpeedMs = finalVLat;
    state.slipAngleRad = slipAngleRad;
    state.lateralLoadRatio = loadRatio;
    state._lastLatAccelMps2 = currentLatAccel;

    const squealFromLoad = smoothstep(0.38, 0.96, loadRatio);
    const squealSpeedMask = smoothstep(5.0, 14.0, finalHorizSpeed);
    state.tireSquealIntensity = state.isGrounded ? clamp01(squealFromLoad * squealSpeedMask) : 0;

    const absSlip = Math.abs(slipAngleRad);
    state.isDrifting =
      state.isGrounded &&
      finalHorizSpeed > 14.0 &&
      (absSlip > 0.24 || (postSurf.offroad && loadRatio > 0.45 && absSlip > 0.14));

    state.altitudeM = state.isGrounded ? 0 : Math.max(0, state.worldY - postSmoothRoadY);
  }
}
