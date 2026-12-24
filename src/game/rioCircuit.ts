import type { AnyTrackId } from './types';
import type {
  CurveSegmentKind,
  CurveSignMarker,
  TrackCurveSample,
  TrackCurveSegment,
  UpcomingCurveInfo,
} from './trackProfiles';
import {
  RIO_SECTOR_BOUNDARIES,
  RIO_SPRINT_FINISH_S,
  RIO_SPRINT_MAX_S,
  RIO_SPRINT_MIN_S,
  RIO_SPRINT_TOTAL_LENGTH_M,
  SPRINT_LENGTH_M,
  type RioTrackSector,
  clampRioSprintS,
  getRoadHalfWidth,
  getTrackSector,
  getTrackSectorLabel,
  getWallHalfWidth,
} from './rioSpline3d';

export {
  RIO_SECTOR_BOUNDARIES,
  RIO_SPRINT_FINISH_S,
  RIO_SPRINT_MAX_S,
  RIO_SPRINT_MIN_S,
  RIO_SPRINT_TOTAL_LENGTH_M,
  SPRINT_LENGTH_M,
  type RioTrackSector,
  getRoadHalfWidth,
  getTrackSector,
  getTrackSectorLabel,
  getWallHalfWidth,
};

export const RIO_CIRCUIT_ID = 'rio_de_janeiro' as const;
export const RIO_LAP_LENGTH_METERS = SPRINT_LENGTH_M;
export const RIO_TOTAL_LAPS = 1;
export const RIO_TOTAL_RACE_METERS = SPRINT_LENGTH_M;
export const RIO_SPRINT_LENGTH_KM = SPRINT_LENGTH_M / 1000;

/**
 * Exact 1:1 lateral conversion between 2D physics road pixels and 3D metric road width.
 */
export const RIO_METERS_PER_PX = 16 / 164;
export const RIO_PX_PER_METER = 164 / 16;

export const RIO_SECTOR_1_END = RIO_SECTOR_BOUNDARIES.niemeyerMiranteStart;
export const RIO_SECTOR_2_END = RIO_SECTOR_BOUNDARIES.joaAcessoStart;
export const RIO_MIRANTE_START = RIO_SECTOR_BOUNDARIES.niemeyerMiranteStart;
export const RIO_MIRANTE_END = RIO_SECTOR_BOUNDARIES.saoConradoMioloStart;

export type RioSectorId = 1 | 2 | 3;

export interface RioSectorSample {
  sectorId: RioSectorId;
  sectorName: string;
  sprintSector: RioTrackSector;
  lapMeters: number;
  lapProgress: number;
  w1: number; // Orla Ipanema/Leblon weight 0..1
  w2: number; // Av. Niemeyer & São Conrado weight 0..1
  w3: number; // Complexo do Joá & Barra weight 0..1
  roadWidthMeters: number;
  miranteFactor: number; // 0..1 panoramic ocean cliff vista along Av. Niemeyer
}

export interface RioAtmosphereSample {
  skyTopR: number;
  skyTopG: number;
  skyTopB: number;
  skyMidR: number;
  skyMidG: number;
  skyMidB: number;
  skyHorR: number;
  skyHorG: number;
  skyHorB: number;
  fogR: number;
  fogG: number;
  fogB: number;
  fogNear: number;
  fogFar: number;
  sunR: number;
  sunG: number;
  sunB: number;
  sunIntensity: number;
  sunPosX: number;
  sunPosY: number;
  sunPosZ: number;
  hemiSkyR: number;
  hemiSkyG: number;
  hemiSkyB: number;
  hemiGndR: number;
  hemiGndG: number;
  hemiGndB: number;
  hemiIntensity: number;
  rimR: number;
  rimG: number;
  rimB: number;
  rimStrength: number;
  exposure: number;
  headlightOpacity: number;
  taillightBoost: number;
  asphaltRoughness: number;
  asphaltReflectTintR: number;
  asphaltReflectTintG: number;
  asphaltReflectTintB: number;
  starOpacity: number;
}

export function isRioCircuitTrack(trackId: AnyTrackId | string | number | null | undefined): boolean {
  if (trackId === null || trackId === undefined) return false;
  if (trackId === RIO_CIRCUIT_ID) return true;
  if (typeof trackId === 'string') {
    const norm = trackId.trim().toLowerCase();
    return norm === RIO_CIRCUIT_ID || norm === 'rio-de-janeiro';
  }
  return false;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function smoothstepDeriv(edge0: number, edge1: number, x: number): number {
  const span = Math.max(1e-6, edge1 - edge0);
  const t = (x - edge0) / span;
  if (t <= 0 || t >= 1) return 0;
  return (6 * t * (1 - t)) / span;
}

/**
 * Open-corridor Sprint clamp (ZERO modular wrap %): keeps s inside [RIO_SPRINT_MIN_S, RIO_SPRINT_MAX_S].
 */
export function wrapRioLapMeters(distanceMeters: number): number {
  return clampRioSprintS(distanceMeters);
}

/**
 * Computes C1 smooth sector blend weights, authentic geodesic sector label,
 * and dynamic road width directly from getRoadHalfWidth(s) * 2 (zero hardcoded constant).
 */
export function sampleRioSectorInto(out: RioSectorSample, distanceMeters: number): void {
  const m = wrapRioLapMeters(distanceMeters);
  const b = RIO_SECTOR_BOUNDARIES;
  out.lapMeters = m;
  out.lapProgress = clamp01(m / SPRINT_LENGTH_M);

  const sector = getTrackSector(m);
  out.sprintSector = sector;
  out.sectorName = getTrackSectorLabel(sector);

  const tNiemeyer =
    smoothstep(b.niemeyerMiranteStart - 100, b.niemeyerMiranteStart + 100, m) *
    (1 - smoothstep(b.saoConradoMioloStart - 100, b.saoConradoMioloStart + 100, m));
  const tJoaBarra = smoothstep(b.joaAcessoStart - 120, b.joaAcessoStart + 120, m);
  let w2 = tNiemeyer;
  let w3 = tJoaBarra * (1 - w2);
  let w1 = Math.max(0, 1 - w2 - w3);
  const sum = Math.max(1e-6, w1 + w2 + w3);
  w1 /= sum;
  w2 /= sum;
  w3 /= sum;

  out.w1 = w1;
  out.w2 = w2;
  out.w3 = w3;

  if (m < b.niemeyerMiranteStart) {
    out.sectorId = 1;
  } else if (m < b.joaAcessoStart) {
    out.sectorId = 2;
  } else {
    out.sectorId = 3;
  }

  out.roadWidthMeters = getRoadHalfWidth(m) * 2;

  const mirIn = smoothstep(b.niemeyerMiranteStart - 60, b.niemeyerMiranteStart + 60, m);
  const mirOut = 1 - smoothstep(b.saoConradoMioloStart - 60, b.saoConradoMioloStart + 60, m);
  out.miranteFactor = clamp01(mirIn * mirOut);
}

export function getRioRoadWidthMeters(distanceMeters: number): number {
  return getRoadHalfWidth(wrapRioLapMeters(distanceMeters)) * 2;
}

// ============================================================================
// DETERMINISTIC GEODESIC CURVE SEGMENTS (AUTO-ANCHORED TO SPLINE BOUNDARIES)
// ============================================================================

const B = RIO_SECTOR_BOUNDARIES;

const RIO_CURVE_SEGMENTS: readonly TrackCurveSegment[] = [
  { startMeters: RIO_SPRINT_MIN_S, endMeters: B.c1AtahualpaS - 80, kind: 'straight', direction: 0, peakCurvature: 0, severity: 0, transitionMeters: 60 },
  { startMeters: B.c1AtahualpaS - 80, endMeters: B.c1AtahualpaS + 55, kind: 'tight', direction: -1, peakCurvature: -1.35, severity: 3, transitionMeters: 35 },
  { startMeters: B.c1AtahualpaS + 55, endMeters: B.miranteC2S - 45, kind: 'straight', direction: 0, peakCurvature: 0, severity: 0, transitionMeters: 40 },
  { startMeters: B.miranteC2S - 45, endMeters: B.miranteC2S + 85, kind: 'tight', direction: 1, peakCurvature: 1.25, severity: 3, transitionMeters: 35 },
  { startMeters: B.miranteC2S + 85, endMeters: B.niemeyerVidigalStart + 90, kind: 'medium', direction: 1, peakCurvature: 0.72, severity: 2, transitionMeters: 70 },
  { startMeters: B.niemeyerVidigalStart + 90, endMeters: B.niemeyerVidigalStart + 360, kind: 'medium', direction: -1, peakCurvature: -0.92, severity: 2, transitionMeters: 55 },
  { startMeters: B.niemeyerVidigalStart + 360, endMeters: B.niemeyerVidigalStart + 590, kind: 'medium', direction: 1, peakCurvature: 0.90, severity: 2, transitionMeters: 50 },
  { startMeters: B.niemeyerVidigalStart + 590, endMeters: B.niemeyerVidigalStart + 860, kind: 'medium', direction: -1, peakCurvature: -0.84, severity: 2, transitionMeters: 55 },
  { startMeters: B.niemeyerVidigalStart + 860, endMeters: B.niemeyerVidigalStart + 1110, kind: 'medium', direction: 1, peakCurvature: 0.82, severity: 2, transitionMeters: 55 },
  { startMeters: B.niemeyerVidigalStart + 1110, endMeters: B.c6CurvaMorteS - 90, kind: 'medium', direction: -1, peakCurvature: -0.74, severity: 2, transitionMeters: 65 },
  { startMeters: B.c6CurvaMorteS - 90, endMeters: B.c7aPedreiraS + 75, kind: 'tight', direction: 1, peakCurvature: 1.15, severity: 3, transitionMeters: 55 },
  { startMeters: B.c7aPedreiraS + 75, endMeters: B.grutaImprensaS + 90, kind: 'chicane', direction: -1, peakCurvature: -1.10, severity: 3, transitionMeters: 45, isChicaneSecondHalf: true },
  { startMeters: B.grutaImprensaS + 90, endMeters: B.saoConradoMioloStart - 40, kind: 'medium', direction: 1, peakCurvature: 0.75, severity: 2, transitionMeters: 80 },
  { startMeters: B.saoConradoMioloStart - 40, endMeters: B.c12aS - 70, kind: 'medium', direction: -1, peakCurvature: -0.65, severity: 1, transitionMeters: 90 },
  { startMeters: B.c12aS - 70, endMeters: B.c12aS + 55, kind: 'tight', direction: -1, peakCurvature: -1.35, severity: 3, transitionMeters: 30 },
  { startMeters: B.c12aS + 55, endMeters: B.c12bS - 65, kind: 'straight', direction: 0, peakCurvature: 0, severity: 0, transitionMeters: 40 },
  { startMeters: B.c12bS - 65, endMeters: B.c12bS + 65, kind: 'tight', direction: 1, peakCurvature: 1.32, severity: 3, transitionMeters: 30 },
  { startMeters: B.c12bS + 65, endMeters: B.pepinoRoundaboutS - 85, kind: 'straight', direction: 0, peakCurvature: 0, severity: 0, transitionMeters: 60 },
  { startMeters: B.pepinoRoundaboutS - 85, endMeters: B.pepinoRoundaboutS + 45, kind: 'tight', direction: -1, peakCurvature: -1.18, severity: 3, transitionMeters: 35 },
  { startMeters: B.pepinoRoundaboutS + 45, endMeters: B.joaElevadoStart, kind: 'long_high', direction: 1, peakCurvature: 0.45, severity: 1, transitionMeters: 90 },
  { startMeters: B.joaElevadoStart, endMeters: B.joaPonteStart, kind: 'long_high', direction: -1, peakCurvature: -0.52, severity: 1, transitionMeters: 110 },
  { startMeters: B.joaPonteStart, endMeters: B.barraChegadaStart, kind: 'medium', direction: 1, peakCurvature: 0.62, severity: 2, transitionMeters: 80 },
  { startMeters: B.barraChegadaStart, endMeters: RIO_SPRINT_MAX_S, kind: 'straight', direction: 0, peakCurvature: 0, severity: 0, transitionMeters: 60 },
];

export function getRioCurveSegments(): readonly TrackCurveSegment[] {
  return RIO_CURVE_SEGMENTS;
}

let cachedRioCurveSigns: readonly CurveSignMarker[] | null = null;

export function getRioCurveSignMarkers(): readonly CurveSignMarker[] {
  if (cachedRioCurveSigns) return cachedRioCurveSigns;
  const markers: CurveSignMarker[] = [];
  for (let i = 0; i < RIO_CURVE_SEGMENTS.length; i++) {
    const seg = RIO_CURVE_SEGMENTS[i];
    if (seg.severity === 0 || seg.direction === 0 || seg.isChicaneSecondHalf) continue;
    const sev: 1 | 2 | 3 = seg.severity >= 3 ? 3 : seg.severity === 2 ? 2 : 1;
    const offsets = sev === 1 ? [180, 100] : [180, 115, 55];
    for (let k = 0; k < offsets.length; k++) {
      const d = wrapRioLapMeters(seg.startMeters - offsets[k]);
      markers.push({
        distanceMeters: d,
        direction: seg.direction,
        severity: sev,
      });
    }
  }
  markers.sort((a, b) => a.distanceMeters - b.distanceMeters);
  cachedRioCurveSigns = markers;
  return markers;
}

export function sampleRioCurveInto(
  out: TrackCurveSample,
  distanceMeters: number,
  mirrorMode = false
): void {
  const m = wrapRioLapMeters(distanceMeters);
  let seg = RIO_CURVE_SEGMENTS[RIO_CURVE_SEGMENTS.length - 1];
  for (let i = 0; i < RIO_CURVE_SEGMENTS.length; i++) {
    const candidate = RIO_CURVE_SEGMENTS[i];
    if (m >= candidate.startMeters && m < candidate.endMeters) {
      seg = candidate;
      break;
    }
  }

  if (seg.kind === 'straight' || seg.direction === 0) {
    out.curvature = 0;
    out.severity = 0;
    out.direction = 0;
    out.apexFactor = 0;
    out.kind = 'straight';
    return;
  }

  const segLen = Math.max(1, seg.endMeters - seg.startMeters);
  const localDist = m - seg.startMeters;
  const trans = Math.min(seg.transitionMeters, segLen * 0.45);

  let weight = 1;
  if (localDist < trans) {
    weight = smoothstep(0, trans, localDist);
  } else if (localDist > segLen - trans) {
    weight = smoothstep(0, trans, segLen - localDist);
  }

  const signMult = mirrorMode ? -1 : 1;
  out.curvature = seg.peakCurvature * weight * signMult;
  out.severity = seg.severity;
  out.direction = (seg.direction * signMult) as -1 | 0 | 1;
  const normPos = localDist / segLen;
  const centerProx = 1 - Math.abs(normPos * 2 - 1);
  out.apexFactor = smoothstep(0, 1, centerProx * 1.45) * weight;
  out.kind = seg.kind as CurveSegmentKind;
}

export function findNextRioUpcomingCurveInto(
  out: UpcomingCurveInfo,
  distanceMeters: number,
  maxLookaheadMeters = 225,
  mirrorMode = false
): void {
  out.found = false;
  out.distanceToEntryMeters = 0;
  out.direction = 0;
  out.severity = 0;
  out.kind = 'straight';

  const m = wrapRioLapMeters(distanceMeters);
  const signMult = mirrorMode ? -1 : 1;
  let bestDelta = maxLookaheadMeters + 1;
  let bestSeg: TrackCurveSegment | null = null;

  for (let i = 0; i < RIO_CURVE_SEGMENTS.length; i++) {
    const seg = RIO_CURVE_SEGMENTS[i];
    if (seg.severity === 0 || seg.direction === 0) continue;
    const delta = seg.startMeters - m;
    if (delta >= -25 && delta <= maxLookaheadMeters && delta < bestDelta) {
      bestDelta = delta;
      bestSeg = seg;
    }
  }

  if (bestSeg) {
    out.found = true;
    out.distanceToEntryMeters = Math.max(0, bestDelta);
    out.direction = (bestSeg.direction * signMult) as -1 | 0 | 1;
    out.severity = bestSeg.severity;
    out.kind = bestSeg.kind;
  }
}

// ============================================================================
// ELEVATION & ATMOSPHERE COMPATIBILITY HELPERS
// ============================================================================

export const RIO_CREST_1_CENTER_M = B.c6CurvaMorteS;
export const RIO_CREST_1_AMP_M = 7.8;
export const RIO_CREST_1_SIGMA_M = 44.0;

export const RIO_CREST_2_CENTER_M = B.joaElevadoStart + 420;
export const RIO_CREST_2_AMP_M = 6.8;
export const RIO_CREST_2_SIGMA_M = 42.0;

function evalGaussianCrest(m: number, center: number, amp: number, sigma: number): number {
  const u = (m - center) / sigma;
  if (Math.abs(u) > 4.2) return 0;
  return amp * Math.exp(-u * u);
}

function evalGaussianCrestDeriv(m: number, center: number, amp: number, sigma: number): number {
  const u = (m - center) / sigma;
  if (Math.abs(u) > 4.2) return 0;
  return amp * Math.exp(-u * u) * ((-2 * u) / sigma);
}

export function getRioElevationMeters(distanceMeters: number): number {
  const m = wrapRioLapMeters(distanceMeters);
  const climbUp = smoothstep(B.niemeyerMiranteStart, B.c6CurvaMorteS, m);
  const dropDown = 1 - smoothstep(B.c6CurvaMorteS, B.saoConradoMioloStart, m);
  const niemeyerY = 74.0 * climbUp * dropDown;
  const joaUp = smoothstep(B.joaAcessoStart, B.joaElevadoStart + 250, m);
  const joaDown = 1 - smoothstep(B.joaPonteStart, B.barraChegadaStart, m);
  const joaY = 19.0 * joaUp * joaDown;
  return 3.5 + niemeyerY + joaY + evalGaussianCrest(m, RIO_CREST_1_CENTER_M, 1.5, 65);
}

export function getRioRoadHeight(_x: number, z: number): number {
  return getRioElevationMeters(z);
}

export function getRioSlopeGrade(distanceMeters: number): number {
  const m = wrapRioLapMeters(distanceMeters);
  const cu = smoothstep(B.niemeyerMiranteStart, B.c6CurvaMorteS, m);
  const dcu = smoothstepDeriv(B.niemeyerMiranteStart, B.c6CurvaMorteS, m);
  const dd = 1 - smoothstep(B.c6CurvaMorteS, B.saoConradoMioloStart, m);
  const ddd = -smoothstepDeriv(B.c6CurvaMorteS, B.saoConradoMioloStart, m);
  const dNie = 74.0 * (dcu * dd + cu * ddd);
  const dCrest = evalGaussianCrestDeriv(m, RIO_CREST_1_CENTER_M, 1.5, 65);
  const grade = dNie + dCrest;
  return grade < -0.26 ? -0.26 : grade > 0.26 ? 0.26 : grade;
}

const ATMOS_SECTOR_SCRATCH: RioSectorSample = {
  sectorId: 1,
  sectorName: 'IPANEMA · LEBLON',
  sprintSector: 'orla_ipanema_leblon',
  lapMeters: 0,
  lapProgress: 0,
  w1: 1,
  w2: 0,
  w3: 0,
  roadWidthMeters: 10.0,
  miranteFactor: 0,
};

function mix3(a: number, b: number, c: number, w1: number, w2: number, w3: number): number {
  return a * w1 + b * w2 + c * w3;
}

export function sampleRioAtmosphereInto(out: RioAtmosphereSample, distanceMeters: number): void {
  sampleRioSectorInto(ATMOS_SECTOR_SCRATCH, distanceMeters);
  const { w1, w2, w3, miranteFactor } = ATMOS_SECTOR_SCRATCH;
  const mirLift = miranteFactor * 0.24;
  const ew1 = w1 + w2 * mirLift;
  const ew2 = w2 * (1 - mirLift);
  const ew3 = w3;

  out.skyTopR = mix3(0.055, 0.140, 0.140, ew1, ew2, ew3);
  out.skyTopG = mix3(0.520, 0.460, 0.280, ew1, ew2, ew3);
  out.skyTopB = mix3(0.910, 0.620, 0.560, ew1, ew2, ew3);
  out.skyMidR = mix3(0.240, 0.340, 0.860, ew1, ew2, ew3);
  out.skyMidG = mix3(0.690, 0.640, 0.440, ew1, ew2, ew3);
  out.skyMidB = mix3(0.945, 0.660, 0.420, ew1, ew2, ew3);
  out.skyHorR = mix3(0.940, 0.580, 0.970, ew1, ew2, ew3);
  out.skyHorG = mix3(0.650, 0.780, 0.560, ew1, ew2, ew3);
  out.skyHorB = mix3(0.360, 0.720, 0.200, ew1, ew2, ew3);

  out.fogR = mix3(0.620, 0.500, 0.945, ew1, ew2, ew3);
  out.fogG = mix3(0.815, 0.710, 0.765, ew1, ew2, ew3);
  out.fogB = mix3(0.955, 0.670, 0.580, ew1, ew2, ew3);
  out.fogNear = mix3(125, 78, 112, ew1, ew2, ew3);
  out.fogFar = mix3(460, 275, 410, ew1, ew2, ew3);

  out.sunR = mix3(1.00, 0.84, 1.00, ew1, ew2, ew3);
  out.sunG = mix3(0.91, 0.96, 0.76, ew1, ew2, ew3);
  out.sunB = mix3(0.76, 0.82, 0.50, ew1, ew2, ew3);
  out.sunIntensity = mix3(2.05, 1.65, 2.24, ew1, ew2, ew3);
  out.sunPosX = mix3(32, -14, -38, ew1, ew2, ew3);
  out.sunPosY = mix3(28, 38, 25, ew1, ew2, ew3);
  out.sunPosZ = mix3(-48, -28, -58, ew1, ew2, ew3);

  out.hemiSkyR = mix3(0.60, 0.46, 0.92, ew1, ew2, ew3);
  out.hemiSkyG = mix3(0.82, 0.76, 0.74, ew1, ew2, ew3);
  out.hemiSkyB = mix3(0.98, 0.72, 0.66, ew1, ew2, ew3);
  out.hemiGndR = mix3(0.48, 0.28, 0.66, ew1, ew2, ew3);
  out.hemiGndG = mix3(0.42, 0.36, 0.58, ew1, ew2, ew3);
  out.hemiGndB = mix3(0.32, 0.22, 0.50, ew1, ew2, ew3);
  out.hemiIntensity = mix3(1.18, 1.22, 1.54, ew1, ew2, ew3);

  out.rimR = mix3(1.00, 0.55, 1.00, ew1, ew2, ew3);
  out.rimG = mix3(0.82, 0.90, 0.68, ew1, ew2, ew3);
  out.rimB = mix3(0.56, 0.78, 0.36, ew1, ew2, ew3);
  out.rimStrength = mix3(0.16, 0.20, 0.24, ew1, ew2, ew3);

  out.exposure = mix3(1.04, 1.08, 1.12, ew1, ew2, ew3);
  out.headlightOpacity = mix3(0.08, 0.22, 0.24, ew1, ew2, ew3);
  out.taillightBoost = mix3(1.0, 1.25, 1.30, ew1, ew2, ew3);
  out.asphaltRoughness = mix3(0.84, 0.66, 0.76, ew1, ew2, ew3);
  out.asphaltReflectTintR = mix3(0.92, 0.88, 1.26, ew1, ew2, ew3);
  out.asphaltReflectTintG = mix3(0.90, 0.94, 1.22, ew1, ew2, ew3);
  out.asphaltReflectTintB = mix3(0.88, 0.92, 1.18, ew1, ew2, ew3);
  out.starOpacity = mix3(0.0, 0.0, 0.06, ew1, ew2, ew3);
}
