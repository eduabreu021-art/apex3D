/**
 * San Francisco Rush: Extreme Racing (Nintendo 64) inspired vehicle physics module.
 *
 * Designed for zero per-frame heap allocations and clean integration with
 * circuit elevation functions (`getRoadHeight`, `getRoadSlope`).
 */

export const RUSH_N64_AIR_GRAVITY = -18.5; // m/s² (classic N64 extended hang time)
export const RUSH_N64_TAKEOFF_CLEARANCE_M = 0.04; // m above asphalt to break contact
export const RUSH_N64_AIR_LATERAL_CONTROL = 0.12; // 12% steering authority while airborne
export const RUSH_N64_TILT_CLAMP_AIRBORNE_RAD = 0.35; // ±0.35 rad pitch/roll clamp in air (no flipping)
export const RUSH_N64_SUSPENSION_K = 85.0; // spring stiffness
export const RUSH_N64_SUSPENSION_C = 9.5; // damper constant

export interface RushN64StepInput {
  dt: number;
  distanceMeters: number;
  roadOffsetX: number;
  speedKmh: number;
  maxSpeedKmh: number;
  steerAxis: number; // -1 (left) .. +1 (right)
  throttle: number; // 0 .. 1
  brake: number; // 0 .. 1
  nosActive: boolean;
  curvature: number; // road lateral curvature (engine units)
  yawAngleRad: number; // car heading offset relative to road tangent (rad)
  getRoadHeight: (x: number, z: number) => number;
  getRoadSlope: (z: number) => number;
}

export interface RushN64StepOutput {
  carY: number;
  roadY: number;
  vy: number;
  altitude: number;
  isGrounded: boolean;
  airTimeSec: number;
  lastAirTimeSec: number;
  suspensionCompression: number;
  suspensionOffsetY: number;
  visualPitch: number;
  visualRoll: number;
  driftSlip: number;
  lateralControlMult: number;
  driftSpeedRetention: number;
  justLaunched: boolean;
  justLanded: boolean;
  landingImpactSpeed: number;
  landingShake: number;
  landingRearKickVx: number;
  landingRearKickSlip: number;
}

export interface RushWallSlideInput {
  dt: number;
  x: number;
  wallLeftEdge: number;
  wallRightEdge: number;
  speedKmh: number;
  vx: number;
  steerAxis: number;
  driftSlip: number;
}

export interface RushWallSlideOutput {
  clampedX: number;
  nextSpeedKmh: number;
  nextVx: number;
  inwardPushVx: number;
  wallSide: -1 | 0 | 1;
  sparkIntensity: number;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  const t = 1 - Math.exp(-lambda * dt);
  return current + (target - current) * t;
}

export class RushN64Physics {
  public carY = 0;
  public roadY = 0;
  public vy = 0;
  public isGrounded = true;
  public airTimeSec = 0;
  public lastAirTimeSec = 0;

  public suspensionCompression = 0; // positive = compressed downward (squat)
  public suspensionCompVel = 0;

  public visualPitch = 0;
  public visualRoll = 0;
  public driftSlip = 0;

  private prevRoadSlope = 0;
  private airPitch = 0;
  private airRoll = 0;

  private readonly output: RushN64StepOutput = {
    carY: 0,
    roadY: 0,
    vy: 0,
    altitude: 0,
    isGrounded: true,
    airTimeSec: 0,
    lastAirTimeSec: 0,
    suspensionCompression: 0,
    suspensionOffsetY: 0,
    visualPitch: 0,
    visualRoll: 0,
    driftSlip: 0,
    lateralControlMult: 1,
    driftSpeedRetention: 1,
    justLaunched: false,
    justLanded: false,
    landingImpactSpeed: 0,
    landingShake: 0,
    landingRearKickVx: 0,
    landingRearKickSlip: 0,
  };

  public reset(initialRoadY = 0, initialRoadSlope = 0): void {
    this.carY = initialRoadY;
    this.roadY = initialRoadY;
    this.vy = 0;
    this.isGrounded = true;
    this.airTimeSec = 0;
    this.lastAirTimeSec = 0;
    this.suspensionCompression = 0;
    this.suspensionCompVel = 0;
    this.prevRoadSlope = initialRoadSlope;
    this.visualPitch = Math.atan(initialRoadSlope);
    this.visualRoll = 0;
    this.airPitch = this.visualPitch;
    this.airRoll = 0;
    this.driftSlip = 0;
  }

  public step(input: RushN64StepInput): RushN64StepOutput {
    const dt = clamp(input.dt, 0.001, 0.05);
    const speedMps = Math.max(0, input.speedKmh / 3.6);
    const maxSpeedMps = Math.max(40, input.maxSpeedKmh / 3.6);
    const speedNorm = clamp(speedMps / maxSpeedMps, 0, 1.15);

    const roadY = input.getRoadHeight(input.roadOffsetX, input.distanceMeters);
    const roadSlope = input.getRoadSlope(input.distanceMeters);
    const roadPitchRad = Math.atan(roadSlope);

    let justLaunched = false;
    let justLanded = false;
    let landingImpactSpeed = 0;
    let landingShake = 0;
    let landingRearKickVx = 0;
    let landingRearKickSlip = 0;

    // ------------------------------------------------------------------
    // 1. Independent vertical dynamics & natural crest takeoff (N64 Feel)
    // ------------------------------------------------------------------
    if (this.isGrounded) {
      // Ballistic projection using current grounded vertical velocity
      // (vy was set on the previous frame to roadSlope * speed).
      const ballisticY =
        this.carY + this.vy * dt + 0.5 * RUSH_N64_AIR_GRAVITY * dt * dt;
      const ballisticVy = this.vy + RUSH_N64_AIR_GRAVITY * dt;

      if (speedMps > 20 && ballisticY > roadY + RUSH_N64_TAKEOFF_CLEARANCE_M) {
        // Crest curvature dropped away faster than gravity -> natural launch!
        this.isGrounded = false;
        justLaunched = true;
        this.carY = ballisticY;
        this.vy = ballisticVy;
        this.airTimeSec = dt;
        this.airPitch = clamp(
          Math.atan(this.prevRoadSlope) + (input.nosActive ? 0.05 : input.throttle * 0.025),
          -RUSH_N64_TILT_CLAMP_AIRBORNE_RAD,
          RUSH_N64_TILT_CLAMP_AIRBORNE_RAD
        );
        this.airRoll = clamp(
          this.visualRoll,
          -RUSH_N64_TILT_CLAMP_AIRBORNE_RAD,
          RUSH_N64_TILT_CLAMP_AIRBORNE_RAD
        );
        // Unload suspension as tires leave the asphalt
        this.suspensionCompVel -= 1.25;
      } else {
        this.carY = roadY;
        this.vy = roadSlope * speedMps;
        this.airTimeSec = 0;
      }
    } else {
      // Airborne flight with reduced Rush N64 gravity
      this.vy += RUSH_N64_AIR_GRAVITY * dt;
      this.carY += this.vy * dt;
      this.airTimeSec += dt;

      // Subtle mid-air attitude adjustment (clamped to ±0.35 rad, never flips)
      const flightPathAngle = Math.atan2(this.vy, Math.max(18, speedMps));
      const targetAirPitch = clamp(
        flightPathAngle * 0.72 + (input.throttle - input.brake) * 0.14 + (input.nosActive ? 0.06 : 0),
        -RUSH_N64_TILT_CLAMP_AIRBORNE_RAD,
        RUSH_N64_TILT_CLAMP_AIRBORNE_RAD
      );
      const targetAirRoll = clamp(
        input.steerAxis * 0.20,
        -RUSH_N64_TILT_CLAMP_AIRBORNE_RAD,
        RUSH_N64_TILT_CLAMP_AIRBORNE_RAD
      );
      this.airPitch = clamp(
        damp(this.airPitch, targetAirPitch, 4.2, dt),
        -RUSH_N64_TILT_CLAMP_AIRBORNE_RAD,
        RUSH_N64_TILT_CLAMP_AIRBORNE_RAD
      );
      this.airRoll = clamp(
        damp(this.airRoll, targetAirRoll, 4.8, dt),
        -RUSH_N64_TILT_CLAMP_AIRBORNE_RAD,
        RUSH_N64_TILT_CLAMP_AIRBORNE_RAD
      );

      // Touchdown check
      if (this.carY <= roadY) {
        const groundTargetVy = roadSlope * speedMps;
        const rawImpactVy = Math.abs(this.vy);
        const relImpactVy = Math.abs(this.vy - groundTargetVy);
        landingImpactSpeed = Math.max(rawImpactVy * 0.85, relImpactVy);

        this.carY = roadY;
        this.vy = groundTargetVy;
        this.isGrounded = true;
        justLanded = true;
        this.lastAirTimeSec = this.airTimeSec;
        this.airTimeSec = 0;

        // Inject landing compression velocity impulse into spring-damper (squat + rebound)
        const impulse = clamp(landingImpactSpeed * 0.30, 0.35, 5.4);
        this.suspensionCompVel += impulse;

        // Micro-shake amplitude proportional to impact |vy|
        landingShake = clamp((landingImpactSpeed - 1.8) / 13.5, 0.08, 1.0);

        // Misaligned landing -> rear kick requiring counter-steer
        const misalignRad = input.yawAngleRad + this.driftSlip * 0.28 + this.airRoll * 0.55;
        if (Math.abs(misalignRad) > 0.065 && landingImpactSpeed > 3.0) {
          const severity = clamp(
            (Math.abs(misalignRad) - 0.05) * (landingImpactSpeed / 8.5),
            0.12,
            1.0
          );
          const dir = Math.sign(misalignRad) || 1;
          landingRearKickVx = dir * severity * 145;
          landingRearKickSlip = clamp(dir * severity * 0.62, -0.75, 0.75);
          this.driftSlip = clamp(this.driftSlip + landingRearKickSlip, -1, 1);
        }
      }
    }

    this.roadY = roadY;
    this.prevRoadSlope = roadSlope;

    // ------------------------------------------------------------------
    // 2. Long-travel damped spring suspension (F = -k * comp - c * compVel)
    //    k = 85, c = 9.5 (2 substeps for crisp, stable squat + rebound)
    // ------------------------------------------------------------------
    const targetStaticComp = this.isGrounded
      ? clamp(
          input.brake * 0.036 -
            (input.nosActive ? 0.028 : input.throttle * 0.014) +
            Math.abs(input.curvature) * speedNorm * 0.018,
          -0.05,
          0.06
        )
      : -0.075; // wheels droop slightly during hang time

    const subSteps = 2;
    const subDt = dt / subSteps;
    for (let i = 0; i < subSteps; i++) {
      const displacement = this.suspensionCompression - targetStaticComp;
      const springForce =
        -RUSH_N64_SUSPENSION_K * displacement -
        RUSH_N64_SUSPENSION_C * this.suspensionCompVel;
      this.suspensionCompVel += springForce * subDt;
      this.suspensionCompression += this.suspensionCompVel * subDt;
    }
    this.suspensionCompression = clamp(this.suspensionCompression, -0.15, 0.30);

    // ------------------------------------------------------------------
    // 3. Progressive lateral grip & controllable power-slide (driftSlip)
    // ------------------------------------------------------------------
    // Centrifugal load proxy: v² / r (curvature * speedMps²)
    const centrifugalG = (input.curvature * speedMps * speedMps) / 1450;
    const steerDemand = input.steerAxis * (0.42 + speedNorm * 0.68);
    let driftSpeedRetention = 1.0;

    if (this.isGrounded) {
      const combinedLatLoad = centrifugalG * 0.92 + steerDemand * 0.58;
      const absLoad = Math.abs(combinedLatLoad);
      const gripLimit = 0.52;

      if (absLoad > gripLimit && speedMps > 24) {
        const excess = clamp((absLoad - gripLimit) / 0.85, 0, 1.25);
        const targetSlip = clamp(Math.sign(combinedLatLoad) * excess * 0.88, -1, 1);
        const isCounterSteering =
          Math.abs(this.driftSlip) > 0.14 &&
          Math.sign(input.steerAxis) !== 0 &&
          Math.sign(input.steerAxis) === -Math.sign(this.driftSlip);

        if (isCounterSteering) {
          // Counter-steering holds a clean controllable Rush power-slide without killing speed
          const heldSlip = this.driftSlip * 0.88 + targetSlip * 0.12;
          this.driftSlip = damp(this.driftSlip, clamp(heldSlip, -0.82, 0.82), 5.5, dt);
          driftSpeedRetention = 0.992;
        } else {
          this.driftSlip = damp(this.driftSlip, targetSlip, 4.8, dt);
          driftSpeedRetention = 1.0 - clamp(Math.abs(this.driftSlip) * 0.022, 0, 0.026);
        }
      } else {
        // Below grip limit: responsive, taut turn-in with quick rear settle
        this.driftSlip = damp(this.driftSlip, 0, 7.6, dt);
      }
    } else {
      // Preserve attitude cleanly during jump
      this.driftSlip = damp(this.driftSlip, 0, 1.4, dt);
    }

    // ------------------------------------------------------------------
    // 4. Weight transfer pitch & centrifugal roll
    // ------------------------------------------------------------------
    if (this.isGrounded) {
      const accelLift = input.nosActive ? 0.056 : input.throttle * 0.026 * (1 - speedNorm * 0.35);
      const brakeDive = input.brake * 0.068;
      const suspensionPitch = -this.suspensionCompression * 0.11;
      const targetPitch = clamp(roadPitchRad + accelLift - brakeDive + suspensionPitch, -0.34, 0.34);

      const centrifugalRoll = clamp(-centrifugalG * 0.075, -0.11, 0.11);
      const steerRoll = input.steerAxis * (0.042 + speedNorm * 0.032);
      const slideRoll = this.driftSlip * 0.048;
      const targetRoll = clamp(centrifugalRoll + steerRoll + slideRoll, -0.165, 0.165);

      this.visualPitch = damp(this.visualPitch, targetPitch, 11.5, dt);
      this.visualRoll = damp(this.visualRoll, targetRoll, 10.5, dt);
    } else {
      this.visualPitch = clamp(
        this.airPitch,
        -RUSH_N64_TILT_CLAMP_AIRBORNE_RAD,
        RUSH_N64_TILT_CLAMP_AIRBORNE_RAD
      );
      this.visualRoll = clamp(
        this.airRoll,
        -RUSH_N64_TILT_CLAMP_AIRBORNE_RAD,
        RUSH_N64_TILT_CLAMP_AIRBORNE_RAD
      );
    }

    const altitude = Math.max(0, this.carY - this.roadY);
    const out = this.output;
    out.carY = this.carY;
    out.roadY = this.roadY;
    out.vy = this.vy;
    out.altitude = altitude;
    out.isGrounded = this.isGrounded;
    out.airTimeSec = this.airTimeSec;
    out.lastAirTimeSec = this.lastAirTimeSec;
    out.suspensionCompression = this.suspensionCompression;
    out.suspensionOffsetY = -this.suspensionCompression;
    out.visualPitch = this.visualPitch;
    out.visualRoll = this.visualRoll;
    out.driftSlip = this.driftSlip;
    out.lateralControlMult = this.isGrounded ? 1.0 : RUSH_N64_AIR_LATERAL_CONTROL;
    out.driftSpeedRetention = driftSpeedRetention;
    out.justLaunched = justLaunched;
    out.justLanded = justLanded;
    out.landingImpactSpeed = landingImpactSpeed;
    out.landingShake = landingShake;
    out.landingRearKickVx = landingRearKickVx;
    out.landingRearKickSlip = landingRearKickSlip;
    return out;
  }
}

/**
 * Wall-Slide Assist (Rush N64 high-speed rail rub):
 * Grazing borders/guard-rails at 300+ km/h slides smoothly along the barrier
 * with controlled speed bleed—never stops dead, locks, or clips out of bounds.
 */
export function applyRushWallSlideAssist(input: RushWallSlideInput): RushWallSlideOutput {
  const dt = clamp(input.dt, 0.001, 0.05);
  let wallSide: -1 | 0 | 1 = 0;
  let clampedX = input.x;

  if (input.x <= input.wallLeftEdge) {
    wallSide = -1;
    clampedX = input.wallLeftEdge;
  } else if (input.x >= input.wallRightEdge) {
    wallSide = 1;
    clampedX = input.wallRightEdge;
  }

  if (wallSide === 0) {
    return {
      clampedX,
      nextSpeedKmh: input.speedKmh,
      nextVx: input.vx,
      inwardPushVx: 0,
      wallSide: 0,
      sparkIntensity: 0,
    };
  }

  // Outward velocity pressing into the barrier
  const outwardSpeed = wallSide < 0 ? Math.max(0, -input.vx) : Math.max(0, input.vx);
  const pressingIntoWall = wallSide * input.steerAxis > 0.1;

  // Controlled high-speed wall-rub deceleration (never hard-stops at 300+ km/h)
  const grazeRatio = clamp(outwardSpeed / 220, 0, 1);
  const baseBleedKmhPerSec =
    26 + grazeRatio * 48 + (pressingIntoWall ? 22 : 0) + Math.abs(input.driftSlip) * 14;
  const speedFloor = Math.min(input.speedKmh, input.speedKmh >= 240 ? 185 : 95);
  const nextSpeedKmh = Math.max(speedFloor, input.speedKmh - baseBleedKmhPerSec * dt);

  // Cancel outward penetration velocity and nudge gently away from the barrier
  const inwardDir = -wallSide;
  const inwardPushVx = inwardDir * (22 + grazeRatio * 54);
  const nextVx =
    wallSide < 0 ? Math.max(inwardPushVx * 0.45, input.vx) : Math.min(inwardPushVx * 0.45, input.vx);
  const sparkIntensity = clamp(
    (input.speedKmh / 320) * (0.45 + grazeRatio * 0.55),
    0.2,
    1.0
  );

  return {
    clampedX,
    nextSpeedKmh,
    nextVx,
    inwardPushVx,
    wallSide,
    sparkIntensity,
  };
}
