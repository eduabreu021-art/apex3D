import {
  RIO_CREST_1_AMP_M,
  RIO_CREST_1_CENTER_M,
  RIO_CREST_1_SIGMA_M,
  RIO_CREST_2_AMP_M,
  RIO_CREST_2_CENTER_M,
  RIO_CREST_2_SIGMA_M,
  RIO_LAP_LENGTH_METERS,
  RIO_SECTOR_1_END,
  RIO_SECTOR_2_END,
  sampleRioSectorInto,
  wrapRioLapMeters,
  type RioSectorId,
  type RioSectorSample,
} from './rioCircuit';

// ============================================================================
// CONSTANTS & SURFACE TYPES (ZERO-THREEJS PURE MATH)
// ============================================================================

export const RIO_SPLINE_LENGTH_METERS = RIO_LAP_LENGTH_METERS; // 7,500 m
export const RIO_SPLINE_LUT_COUNT = 3750;
export const RIO_SPLINE_LUT_STEP_M = RIO_SPLINE_LENGTH_METERS / RIO_SPLINE_LUT_COUNT; // 2.0 m
export const RIO_CURB_WIDTH_M = 0.85;
export const RIO_CURB_STEP_HEIGHT_M = 0.035;
export const RIO_MAX_BANK_RAD = 0.125; // ~7.16 deg progressive banking in tight hairpins
export const RIO_CHECKPOINT_COUNT = 8;

export const RIO_GRASS_CHICANE_RANGE = {
  startS: 6150,
  endS: 6650,
} as const;

export const RIO_OPEN_RIGHT_CLIFF_RANGE = {
  startS: 3820,
  endS: 4480,
} as const;

export const RIO_CHICANE_EXPANDED_WALL_HALF_W = 23.0; // 21-24m transitável corridor in Barra grass cut

const BANK_CURVATURE_GAIN = 5.4;
const LOCAL_PROJ_HALF_WINDOW_M = 96;
const LOCAL_PROJ_FALLBACK_DIST_SQ = 30 * 30;
const COARSE_LUT_STRIDE = 4;

export type RioSurfaceKind =
  | 'asphalt'
  | 'curb'
  | 'promenade'
  | 'sand'
  | 'dirt'
  | 'grass'
  | 'bike_lane';

export interface RioSurfacePhysicsProps {
  gripMult: number;
  rollingDragMult: number;
  bumpAmpM: number;
  bumpFreqHz: number;
  offroad: boolean;
}

export const RIO_SURFACE_PHYSICS: Record<RioSurfaceKind, RioSurfacePhysicsProps> = {
  asphalt: {
    gripMult: 1.0,
    rollingDragMult: 1.0,
    bumpAmpM: 0.002,
    bumpFreqHz: 14,
    offroad: false,
  },
  curb: {
    gripMult: 0.9,
    rollingDragMult: 1.08,
    bumpAmpM: 0.016,
    bumpFreqHz: 32,
    offroad: false,
  },
  promenade: {
    gripMult: 0.78,
    rollingDragMult: 1.24,
    bumpAmpM: 0.012,
    bumpFreqHz: 24,
    offroad: true,
  },
  bike_lane: {
    gripMult: 0.84,
    rollingDragMult: 1.16,
    bumpAmpM: 0.006,
    bumpFreqHz: 18,
    offroad: true,
  },
  dirt: {
    gripMult: 0.62,
    rollingDragMult: 1.55,
    bumpAmpM: 0.028,
    bumpFreqHz: 22,
    offroad: true,
  },
  grass: {
    gripMult: 0.72,
    rollingDragMult: 1.28,
    bumpAmpM: 0.018,
    bumpFreqHz: 22,
    offroad: true,
  },
  sand: {
    gripMult: 0.44,
    rollingDragMult: 2.1,
    bumpAmpM: 0.032,
    bumpFreqHz: 16,
    offroad: true,
  },
};

export interface RioSplineFrame {
  s: number;
  lapProgress: number;
  sectorId: RioSectorId;
  miranteFactor: number;
  posX: number;
  posY: number;
  posZ: number;
  tangentX: number;
  tangentY: number;
  tangentZ: number;
  rightX: number;
  rightY: number;
  rightZ: number;
  upX: number;
  upY: number;
  upZ: number;
  curvature: number;
  slopeGrade: number;
  bankRad: number;
  halfRoadW: number;
  medianHalfW: number;
  curbOuterW: number;
  wallHalfW: number;
  openRightCliff: boolean;
}

export interface RioSurfaceSample {
  s: number;
  lateralOffsetM: number;
  surfaceKind: RioSurfaceKind;
  worldX: number;
  worldY: number;
  worldZ: number;
  normalX: number;
  normalY: number;
  normalZ: number;
  curbStepM: number;
  jointBumpM: number;
  halfRoadW: number;
  curbOuterW: number;
  wallHalfW: number;
  gripMult: number;
  rollingDragMult: number;
  bumpAmpM: number;
  bumpFreqHz: number;
  offroad: boolean;
  frame: RioSplineFrame;
}

export interface RioTrackProjection {
  s: number;
  lateralOffsetM: number;
  distSqXZ: number;
  frame: RioSplineFrame;
  surface: RioSurfaceSample;
}

export interface RioLapProgressState {
  lastS: number;
  lastCheckpoint: number;
  nextExpectedCheckpoint: number;
  checkpointsPassedMask: number;
  completedLaps: number;
  totalProgressMeters: number;
  wrongWay: boolean;
}

export interface RioSplineGeometrySummary {
  totalArcLength3dM: number;
  lutChordLength3dM: number;
  horizScaleFactor: number;
  controlPointCount: number;
  lutCount: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  minNonAdjacentDistXZ: number;
  crest1S: number;
  crest1Y: number;
  crest2S: number;
  crest2Y: number;
  signedAreaXZ: number;
}

// ============================================================================
// CLOSED CCW TECHNICAL CONTROL POLYGON (36 CONTROL POINTS IN +X/+Y/-Z)
// ============================================================================
// P[35], P[0], P[1] are collinear along (0, 0, -1) centered at (0, 0, 0) so the
// periodic C2 cubic B-spline starts at exact (0, 0, 0) with tangent (0, 0, -1)
// and zero curvature across the start/finish straight.

const RAW_RIO_CONTROL_POINTS: readonly (readonly [number, number, number])[] = [
  // Sector 1: Copacabana / Ipanema / Leblon / Niemeyer (0 -> ~2600 m)
  [0, 0.0, 0],            // 0: Start/Finish (Copacabana)
  [0, 0.0, -220],         // 1: Copacabana straight (~220m)
  [22, 0.5, -415],        // 2: Posto 6 coastal sweep entry
  [160, 1.1, -485],       // 3: Fast rhythmic S-bend entry (right)
  [150, 1.6, -640],       // 4: Fast rhythmic S-bend apex (left, R ~ 118m)
  [20, 2.0, -710],        // 5: Fast S-bend exit into Vieira Souto
  [-215, 2.5, -830],      // 6: Fast Leblon coastal blast
  [-445, 2.9, -965],      // 7: Braking approach to coastal chicane
  [-395, 3.0, -1085],     // 8: Niemeyer sweep entry (R ~ 85m)
  [-505, 3.1, -1170],     // 9: Pre-tunnel medium-tight curve (R ~ 66m)
  [-695, 3.3, -1315],     // 10: Niemeyer acceleration
  [-905, 3.7, -1485],     // 11: Niemeyer sweeping straight
  [-1045, 4.7, -1705],    // 12: Tunnel 1 São Conrado entry (~2440m, R >= 350m)

  // Sector 2: Floresta da Tijuca / Alto da Boa Vista (~2600 -> ~5250 m | Hairpins + 2 Crests + Mirante)
  [-1130, 8.2, -1910],    // 13: Tunnel 1 interior -> exit (~2620m)
  [-1185, 13.8, -2030],   // 14: Tunnel 1 sunlit exit climb (~2750m)
  [-1105, 20.5, -2110],   // 15: Serra entrance S-bend right (R ~ 82m)
  [-1175, 27.5, -2185],   // 16: Hairpin 1 left switchback (R ~ 51m, R >= 46m)
  [-1315, 34.0, -2185],   // 17: Switchback exit into high ridge
  [-1515, 38.8, -2170],   // 18: Ridge climb approach
  [-1785, 41.5, -2150],   // 19: Crest 1 aligned ridge (~3520m, R > 400m)
  [-1880, 43.0, -2075],   // 20: Mirante Vista Chinesa entry (~3820m)
  [-1865, 43.5, -1920],   // 21: Mirante panoramic LEFT curve (~3950m, R ~ 108m, +right faces sea)
  [-1745, 42.2, -1800],   // 22: Mirante exit (~4120m)
  [-1665, 35.0, -1715],   // 23: Mountain braking entry
  [-1735, 27.0, -1635],   // 24: Hairpin 2 right switchback (R ~ 52m, R >= 46m)
  [-1765, 22.0, -1455],   // 25: Descent alignment
  [-1790, 14.5, -1180],   // 26: Crest 2 aligned descent (~4680m, R > 500m)
  [-1770, 4.5, -860],     // 27: Lagoon Bridge entry (~5100m)

  // Sector 3: Bridge S-bend + Barra Speedway + Cuttable Chicane + Tunnel 2 (5100 -> 7500 m)
  [-1645, 2.5, -790],     // 28: Bridge S-bend left over water (R ~ 115m)
  [-1615, 1.5, -640],     // 29: Bridge S-bend right past Ilha dos Pescadores (R ~ 110m)
  [-1510, 0.2, -395],     // 30: Barra straight start (~5600m flat & straight)
  [-1350, 0.0, -20],      // 31: Barra flat-out speedway (~270-290 km/h)
  [-1240, 0.0, 90],       // 32: Grass chicane apex 1 right (R ~ 62m, 6150-6650m)
  [-1130, 0.0, 45],       // 33: Grass chicane apex 2 left (R ~ 65m, cuttable straight)
  [-615, 0.0, 285],       // 34: Tunnel 2 Joatinga curve (~6930-7210m, R >= 175m)
  [0, 0.0, 220],          // 35: Final straight (symmetric to P[1] around P[0])
];

export const RIO_SPLINE_CONTROL_POINT_COUNT = RAW_RIO_CONTROL_POINTS.length;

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

export function getRioChicaneGrassExpansion(s: number): number {
  const m = wrapRioLapMeters(s);
  if (m < 6100 || m > 6700) return 0;
  const fadeIn = smoothstep(6100, 6150, m);
  const fadeOut = 1 - smoothstep(6650, 6700, m);
  return fadeIn * fadeOut;
}

function evalGaussianCrest(m: number, center: number, amp: number, sigma: number): number {
  const u = (m - center) / sigma;
  if (u > 4.2 || u < -4.2) return 0;
  return amp * Math.exp(-u * u);
}

function evalCrestHeightOffset(s: number): number {
  const m = wrapRioLapMeters(s);
  return (
    evalGaussianCrest(m, RIO_CREST_1_CENTER_M, RIO_CREST_1_AMP_M, RIO_CREST_1_SIGMA_M) +
    evalGaussianCrest(m, RIO_CREST_2_CENTER_M, RIO_CREST_2_AMP_M, RIO_CREST_2_SIGMA_M)
  );
}

function evalUniformCubicBSpline(
  tParam: number,
  horizScale: number,
  outXYZ: Float64Array
): void {
  const n = RIO_SPLINE_CONTROL_POINT_COUNT;
  const wrapped = ((tParam % n) + n) % n;
  const k = Math.floor(wrapped) % n;
  const u = wrapped - Math.floor(wrapped);
  const om = 1 - u;

  const b0 = (om * om * om) / 6;
  const b1 = (3 * u * u * u - 6 * u * u + 4) / 6;
  const b2 = (-3 * u * u * u + 3 * u * u + 3 * u + 1) / 6;
  const b3 = (u * u * u) / 6;

  const p0 = RAW_RIO_CONTROL_POINTS[(k - 1 + n) % n];
  const p1 = RAW_RIO_CONTROL_POINTS[k];
  const p2 = RAW_RIO_CONTROL_POINTS[(k + 1) % n];
  const p3 = RAW_RIO_CONTROL_POINTS[(k + 2) % n];

  outXYZ[0] = (b0 * p0[0] + b1 * p1[0] + b2 * p2[0] + b3 * p3[0]) * horizScale;
  outXYZ[1] = b0 * p0[1] + b1 * p1[1] + b2 * p2[1] + b3 * p3[1];
  outXYZ[2] = (b0 * p0[2] + b1 * p1[2] + b2 * p2[2] + b3 * p3[2]) * horizScale;
}

// ============================================================================
// PRECOMPUTED UNIFORM ARC-LENGTH LUT (3,750 SAMPLES @ 2.0 m)
// ============================================================================

const lutPosX = new Float64Array(RIO_SPLINE_LUT_COUNT);
const lutPosY = new Float64Array(RIO_SPLINE_LUT_COUNT);
const lutPosZ = new Float64Array(RIO_SPLINE_LUT_COUNT);
const lutTanX = new Float64Array(RIO_SPLINE_LUT_COUNT);
const lutTanY = new Float64Array(RIO_SPLINE_LUT_COUNT);
const lutTanZ = new Float64Array(RIO_SPLINE_LUT_COUNT);
const lutCurvature = new Float64Array(RIO_SPLINE_LUT_COUNT);
const lutSlopeGrade = new Float64Array(RIO_SPLINE_LUT_COUNT);
const lutBankRad = new Float64Array(RIO_SPLINE_LUT_COUNT);
const lutHalfRoadW = new Float64Array(RIO_SPLINE_LUT_COUNT);
const lutMedianHalfW = new Float64Array(RIO_SPLINE_LUT_COUNT);
const lutCurbOuterW = new Float64Array(RIO_SPLINE_LUT_COUNT);
const lutWallHalfW = new Float64Array(RIO_SPLINE_LUT_COUNT);
const lutMirante = new Float64Array(RIO_SPLINE_LUT_COUNT);
const lutSectorId = new Uint8Array(RIO_SPLINE_LUT_COUNT);
const lutOpenRightCliff = new Uint8Array(RIO_SPLINE_LUT_COUNT);

function evalRioRoadProfile(sRaw: number): {
  halfRoadW: number;
  medianHalfW: number;
  shoulderMargin: number;
  openRightCliff: boolean;
} {
  const s = wrapRioLapMeters(sRaw);

  // C1 periodic width & central median profile around the 7,500 m loop (f(7500) === f(0)):
  // - Copacabana (7280..7500 & 0..2370): halfRoadW = 8.10 m (16.20 m total), medianHalfW = 1.30 m (2.60 m median + 2x6.80 m carriageways)
  // - Tunnel 1 approach (2370..2440, 70 m smoothstep): 8.10 -> 6.80 m, median 1.30 -> 0.0 m
  // - Tunnel 1 + exit sign lead-in (2440..2770): halfRoadW = 6.80 m, medianHalfW = 0.0 m
  // - Serra da Tijuca narrowing (2770..2850, 80 m smoothstep): 6.80 -> 4.30 m (single carriageway 2 lanes x 4.30 m)
  // - Serra da Tijuca (2850..4900): halfRoadW = 4.30 m (8.60 m total), medianHalfW = 0.0 m
  // - Re-expansion to Bridge/Barra (4900..5000, 100 m smoothstep): 4.30 -> 7.40 m
  // - Lagoon Bridge + Barra Speedway (5000..6860): halfRoadW = 7.40 m (14.80 m total), medianHalfW = 0.0 m
  // - Tunnel 2 approach (6860..6930, 70 m smoothstep): 7.40 -> 6.80 m
  // - Tunnel 2 Joatinga (6930..7210): halfRoadW = 6.80 m, medianHalfW = 0.0 m
  // - Tunnel 2 exit into Copacabana (7210..7280, 70 m smoothstep): 6.80 -> 8.10 m, median 0.0 -> 1.30 m
  let halfRoadW: number;
  let medianHalfW: number;
  let shoulderMargin: number;

  if (s < 2370) {
    halfRoadW = 8.1;
    medianHalfW = 1.3;
    shoulderMargin = 2.6;
  } else if (s < 2440) {
    const t = smoothstep(2370, 2440, s);
    halfRoadW = 8.1 + (6.8 - 8.1) * t;
    medianHalfW = 1.3 * (1 - t);
    shoulderMargin = 2.6;
  } else if (s < 2770) {
    halfRoadW = 6.8;
    medianHalfW = 0.0;
    shoulderMargin = 2.6;
  } else if (s < 2850) {
    const t = smoothstep(2770, 2850, s);
    halfRoadW = 6.8 + (4.3 - 6.8) * t;
    medianHalfW = 0.0;
    shoulderMargin = 2.6 + (1.65 - 2.6) * t;
  } else if (s < 4900) {
    halfRoadW = 4.3;
    medianHalfW = 0.0;
    shoulderMargin = 1.65;
  } else if (s < 5000) {
    const t = smoothstep(4900, 5000, s);
    halfRoadW = 4.3 + (7.4 - 4.3) * t;
    medianHalfW = 0.0;
    shoulderMargin = 1.65 + (1.8 - 1.65) * t;
  } else if (s < 5520) {
    // Lagoon Bridge (5100..5500) + immediate abutments
    const tOut = smoothstep(5460, 5520, s);
    halfRoadW = 7.4;
    medianHalfW = 0.0;
    shoulderMargin = 1.8 + (2.65 - 1.8) * tOut;
  } else if (s < 6860) {
    halfRoadW = 7.4;
    medianHalfW = 0.0;
    shoulderMargin = 2.65;
  } else if (s < 6930) {
    const t = smoothstep(6860, 6930, s);
    halfRoadW = 7.4 + (6.8 - 7.4) * t;
    medianHalfW = 0.0;
    shoulderMargin = 2.65 + (2.6 - 2.65) * t;
  } else if (s < 7210) {
    halfRoadW = 6.8;
    medianHalfW = 0.0;
    shoulderMargin = 2.6;
  } else if (s < 7280) {
    const t = smoothstep(7210, 7280, s);
    halfRoadW = 6.8 + (8.1 - 6.8) * t;
    medianHalfW = 1.3 * t;
    shoulderMargin = 2.6;
  } else {
    halfRoadW = 8.1;
    medianHalfW = 1.3;
    shoulderMargin = 2.6;
  }

  const openRightCliff =
    s >= RIO_OPEN_RIGHT_CLIFF_RANGE.startS && s <= RIO_OPEN_RIGHT_CLIFF_RANGE.endS;

  return { halfRoadW, medianHalfW, shoulderMargin, openRightCliff };
}

let geometrySummaryCache: RioSplineGeometrySummary | null = null;

function buildRioSplineLut(): void {
  const SUBSTEPS = 7500;
  const n = RIO_SPLINE_CONTROL_POINT_COUNT;
  const ptsX = new Float64Array(SUBSTEPS + 1);
  const ptsY = new Float64Array(SUBSTEPS + 1);
  const ptsZ = new Float64Array(SUBSTEPS + 1);
  const cumArc = new Float64Array(SUBSTEPS + 1);
  const sEst = new Float64Array(SUBSTEPS + 1);
  const xyz = new Float64Array(3);

  for (let j = 0; j <= SUBSTEPS; j++) {
    sEst[j] = (j / SUBSTEPS) * RIO_SPLINE_LENGTH_METERS;
  }

  let horizScale = 1.0;
  let totalArc3D = RIO_SPLINE_LENGTH_METERS;

  // Iterate until closed 3D spline arc length (including Tijuca elevation & 2 crests)
  // equals exactly 7,500.0 m.
  for (let iter = 0; iter < 10; iter++) {
    for (let j = 0; j < SUBSTEPS; j++) {
      const tParam = (j / SUBSTEPS) * n;
      evalUniformCubicBSpline(tParam, horizScale, xyz);
      ptsX[j] = xyz[0];
      ptsY[j] = xyz[1] + evalCrestHeightOffset(sEst[j]);
      ptsZ[j] = xyz[2];
    }
    ptsX[SUBSTEPS] = ptsX[0];
    ptsY[SUBSTEPS] = ptsY[0];
    ptsZ[SUBSTEPS] = ptsZ[0];

    cumArc[0] = 0;
    for (let j = 0; j < SUBSTEPS; j++) {
      const dx = ptsX[j + 1] - ptsX[j];
      const dy = ptsY[j + 1] - ptsY[j];
      const dz = ptsZ[j + 1] - ptsZ[j];
      cumArc[j + 1] = cumArc[j] + Math.hypot(dx, dy, dz);
    }
    totalArc3D = cumArc[SUBSTEPS];

    const ratio = RIO_SPLINE_LENGTH_METERS / Math.max(1e-6, totalArc3D);
    horizScale *= ratio;
    for (let j = 0; j <= SUBSTEPS; j++) {
      sEst[j] = (cumArc[j] / Math.max(1e-6, totalArc3D)) * RIO_SPLINE_LENGTH_METERS;
    }
  }

  // Final evaluation with converged horizScale
  for (let j = 0; j < SUBSTEPS; j++) {
    const tParam = (j / SUBSTEPS) * n;
    evalUniformCubicBSpline(tParam, horizScale, xyz);
    ptsX[j] = xyz[0];
    ptsY[j] = xyz[1] + evalCrestHeightOffset(sEst[j]);
    ptsZ[j] = xyz[2];
  }
  ptsX[SUBSTEPS] = ptsX[0];
  ptsY[SUBSTEPS] = ptsY[0];
  ptsZ[SUBSTEPS] = ptsZ[0];

  cumArc[0] = 0;
  for (let j = 0; j < SUBSTEPS; j++) {
    const dx = ptsX[j + 1] - ptsX[j];
    const dy = ptsY[j + 1] - ptsY[j];
    const dz = ptsZ[j + 1] - ptsZ[j];
    cumArc[j + 1] = cumArc[j] + Math.hypot(dx, dy, dz);
  }
  totalArc3D = cumArc[SUBSTEPS];
  const invLenNorm = RIO_SPLINE_LENGTH_METERS / Math.max(1e-6, totalArc3D);

  // Uniform arc-length resampling into 3,750 LUT entries (step = 2.0 m)
  let cursor = 0;
  for (let i = 0; i < RIO_SPLINE_LUT_COUNT; i++) {
    const targetS = i * RIO_SPLINE_LUT_STEP_M;
    while (cursor < SUBSTEPS - 1 && cumArc[cursor + 1] * invLenNorm < targetS) {
      cursor++;
    }
    const sA = cumArc[cursor] * invLenNorm;
    const sB = cumArc[cursor + 1] * invLenNorm;
    const span = Math.max(1e-9, sB - sA);
    const alpha = clamp01((targetS - sA) / span);

    lutPosX[i] = ptsX[cursor] + (ptsX[cursor + 1] - ptsX[cursor]) * alpha;
    lutPosY[i] = ptsY[cursor] + (ptsY[cursor + 1] - ptsY[cursor]) * alpha;
    lutPosZ[i] = ptsZ[cursor] + (ptsZ[cursor + 1] - ptsZ[cursor]) * alpha;
  }

  // Exact start/finish anchor
  lutPosX[0] = 0;
  lutPosY[0] = 0;
  lutPosZ[0] = 0;

  // Concentrated smooth Serra descent (s = 3980..5100 m | ZERO alteration to lutPosX / lutPosZ):
  // Keeps the ridge high (y ~ 40.8..43.2 m) through s = 4450 m, then concentrates the ~36 m drop into
  // s = 4450..5100 m (peak dive ~-8.5%..-8.7% in 4650..4920 m) with exact C1 continuity at 3980 m & 5100 m.
  const evalBlendHermite = (
    v: number,
    y0: number,
    y1: number,
    m0: number,
    m1: number,
    len: number
  ): number => {
    const v2 = v * v;
    const v3 = v2 * v;
    const v4 = v3 * v;
    const v5 = v4 * v;
    const dy = y1 - y0;
    const lm0 = len * m0;
    const lm1 = len * m1;
    // 70% C2 Quintic Hermite (gentle zero-curvature pull-out) + 30% Cubic Hermite
    const sq = 10 * v3 - 15 * v4 + 6 * v5;
    const t0q = v - 6 * v3 + 8 * v4 - 3 * v5;
    const t1q = -4 * v3 + 7 * v4 - 3 * v5;
    const yQ = y0 + dy * sq + lm0 * t0q + lm1 * t1q;

    const sc = 3 * v2 - 2 * v3;
    const t0c = v3 - 2 * v2 + v;
    const t1c = v3 - v2;
    const yC = y0 + dy * sc + lm0 * t0c + lm1 * t1c;

    return 0.7 * yQ + 0.3 * yC;
  };

  const descStartIdx = Math.round(3980 / RIO_SPLINE_LUT_STEP_M); // 1990 (s = 3980 m, Vista Chinesa)
  const descMidS = 4450;
  const descEndIdx = Math.round(5100 / RIO_SPLINE_LUT_STEP_M); // 2550 (s = 5100 m, Lagoon Bridge entry)
  const yDescStart = lutPosY[descStartIdx];
  const yDescEnd = lutPosY[descEndIdx];
  const mDescStart =
    (lutPosY[descStartIdx + 1] - lutPosY[descStartIdx - 1]) / (2 * RIO_SPLINE_LUT_STEP_M);
  const mDescEnd =
    (lutPosY[descEndIdx + 1] - lutPosY[descEndIdx - 1]) / (2 * RIO_SPLINE_LUT_STEP_M);
  const yDescMid = yDescStart - 2.3; // ~40.8..40.9 m at s = 4450 m (high Serra plateau)
  const mDescMid = -0.01; // -1.0% gentle C1 roll-over into main dive ramp
  const descLen1 = descMidS - 3980; // 470 m
  const descLen2 = 5100 - descMidS; // 650 m
  for (let i = descStartIdx + 1; i < descEndIdx; i++) {
    const s = i * RIO_SPLINE_LUT_STEP_M;
    if (s <= descMidS) {
      const u = (s - 3980) / descLen1;
      lutPosY[i] = evalBlendHermite(u, yDescStart, yDescMid, mDescStart, mDescMid, descLen1);
    } else {
      const v = (s - descMidS) / descLen2;
      lutPosY[i] = evalBlendHermite(v, yDescMid, yDescEnd, mDescMid, mDescEnd, descLen2);
    }
  }

  // Compute unit tangents, horizontal tangents, slopes, sector widths
  const hx = new Float64Array(RIO_SPLINE_LUT_COUNT);
  const hz = new Float64Array(RIO_SPLINE_LUT_COUNT);
  const sectorScratch: RioSectorSample = {
    sectorId: 1,
    sectorName: 'ZONA SUL',
    lapMeters: 0,
    lapProgress: 0,
    w1: 1,
    w2: 0,
    w3: 0,
    roadWidthMeters: 14,
    miranteFactor: 0,
  };

  for (let i = 0; i < RIO_SPLINE_LUT_COUNT; i++) {
    const im = (i - 1 + RIO_SPLINE_LUT_COUNT) % RIO_SPLINE_LUT_COUNT;
    const ip = (i + 1) % RIO_SPLINE_LUT_COUNT;
    const dx = lutPosX[ip] - lutPosX[im];
    const dy = lutPosY[ip] - lutPosY[im];
    const dz = lutPosZ[ip] - lutPosZ[im];
    const len = Math.max(1e-9, Math.hypot(dx, dy, dz));

    const tx = dx / len;
    const ty = dy / len;
    const tz = dz / len;
    lutTanX[i] = tx;
    lutTanY[i] = ty;
    lutTanZ[i] = tz;

    const hLen = Math.max(1e-9, Math.hypot(tx, tz));
    hx[i] = tx / hLen;
    hz[i] = tz / hLen;
    lutSlopeGrade[i] = ty / hLen;

    const s = i * RIO_SPLINE_LUT_STEP_M;
    sampleRioSectorInto(sectorScratch, s);
    const roadProf = evalRioRoadProfile(s);
    const halfRoadW = roadProf.halfRoadW;
    const curbOuterW = halfRoadW + RIO_CURB_WIDTH_M;

    lutHalfRoadW[i] = halfRoadW;
    lutMedianHalfW[i] = roadProf.medianHalfW;
    lutCurbOuterW[i] = curbOuterW;
    const baseWallHalfW = halfRoadW + roadProf.shoulderMargin;
    const chicaneExpansion = getRioChicaneGrassExpansion(s);
    lutWallHalfW[i] =
      baseWallHalfW * (1 - chicaneExpansion) +
      RIO_CHICANE_EXPANDED_WALL_HALF_W * chicaneExpansion;
    lutMirante[i] = sectorScratch.miranteFactor;
    lutSectorId[i] = sectorScratch.sectorId;
    lutOpenRightCliff[i] = roadProf.openRightCliff ? 1 : 0;
  }

  // Enforce exact straight initial tangent at start line
  lutTanX[0] = 0;
  lutTanY[0] = 0;
  lutTanZ[0] = -1;
  hx[0] = 0;
  hz[0] = -1;
  lutSlopeGrade[0] = 0;

  // Compute signed horizontal curvature (rad/m; + = right turn, - = left turn) and banking
  const twoStep = 2 * RIO_SPLINE_LUT_STEP_M;
  for (let i = 0; i < RIO_SPLINE_LUT_COUNT; i++) {
    const im = (i - 1 + RIO_SPLINE_LUT_COUNT) % RIO_SPLINE_LUT_COUNT;
    const ip = (i + 1) % RIO_SPLINE_LUT_COUNT;
    const dhx = (hx[ip] - hx[im]) / twoStep;
    const dhz = (hz[ip] - hz[im]) / twoStep;
    const flatRightX = -hz[i];
    const flatRightZ = hx[i];
    const curv = dhx * flatRightX + dhz * flatRightZ;
    lutCurvature[i] = curv;

    const s = i * RIO_SPLINE_LUT_STEP_M;
    const distFromStart = Math.min(s, RIO_SPLINE_LENGTH_METERS - s);
    const startFade = smoothstep(80, 220, distFromStart);
    lutBankRad[i] = clamp(curv * BANK_CURVATURE_GAIN, -RIO_MAX_BANK_RAD, RIO_MAX_BANK_RAD) * startFade;
  }

  // Compute geometric validation summary
  let lutChordLen = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let signedAreaXZ = 0;
  let crest1S = RIO_CREST_1_CENTER_M;
  let crest1Y = -Infinity;
  let crest2S = RIO_CREST_2_CENTER_M;
  let crest2Y = -Infinity;

  for (let i = 0; i < RIO_SPLINE_LUT_COUNT; i++) {
    const ip = (i + 1) % RIO_SPLINE_LUT_COUNT;
    const x0 = lutPosX[i];
    const y0 = lutPosY[i];
    const z0 = lutPosZ[i];
    const x1 = lutPosX[ip];
    const y1 = lutPosY[ip];
    const z1 = lutPosZ[ip];

    lutChordLen += Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    if (x0 < minX) minX = x0;
    if (x0 > maxX) maxX = x0;
    if (y0 < minY) minY = y0;
    if (y0 > maxY) maxY = y0;
    if (z0 < minZ) minZ = z0;
    if (z0 > maxZ) maxZ = z0;

    // Viewed from +Y (screen +X right, -Z up): positive area = CCW
    signedAreaXZ += x0 * -z1 - -z0 * x1;

    const s = i * RIO_SPLINE_LUT_STEP_M;
    if (Math.abs(s - RIO_CREST_1_CENTER_M) <= 80 && y0 > crest1Y) {
      crest1Y = y0;
      crest1S = s;
    }
    if (Math.abs(s - RIO_CREST_2_CENTER_M) <= 80 && y0 > crest2Y) {
      crest2Y = y0;
      crest2S = s;
    }
  }
  signedAreaXZ *= 0.5;

  // Minimum XZ separation between non-adjacent sections (> 250 m arc distance)
  let minNonAdjDistSq = Infinity;
  for (let i = 0; i < RIO_SPLINE_LUT_COUNT; i += COARSE_LUT_STRIDE) {
    const sI = i * RIO_SPLINE_LUT_STEP_M;
    const xi = lutPosX[i];
    const zi = lutPosZ[i];
    for (let j = i + COARSE_LUT_STRIDE; j < RIO_SPLINE_LUT_COUNT; j += COARSE_LUT_STRIDE) {
      const sJ = j * RIO_SPLINE_LUT_STEP_M;
      const dArc = Math.min(sJ - sI, RIO_SPLINE_LENGTH_METERS - (sJ - sI));
      if (dArc <= 250) continue;
      const dx = lutPosX[j] - xi;
      const dz = lutPosZ[j] - zi;
      const dSq = dx * dx + dz * dz;
      if (dSq < minNonAdjDistSq) minNonAdjDistSq = dSq;
    }
  }

  geometrySummaryCache = {
    totalArcLength3dM: totalArc3D,
    lutChordLength3dM: lutChordLen,
    horizScaleFactor: horizScale,
    controlPointCount: n,
    lutCount: RIO_SPLINE_LUT_COUNT,
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    minNonAdjacentDistXZ: Math.sqrt(minNonAdjDistSq),
    crest1S,
    crest1Y,
    crest2S,
    crest2Y,
    signedAreaXZ,
  };
}

buildRioSplineLut();

export function getRioSplineGeometrySummary(): Readonly<RioSplineGeometrySummary> {
  return geometrySummaryCache!;
}

// ============================================================================
// JOINT MICRO-BUMPS & FRAME/SURFACE ZERO-ALLOCATION QUERIES
// ============================================================================

const JOINT_BLOCK_LEN_M = 150; // Divides 7,500 m cleanly into 50 seamless blocks
const JOINT_OFFSETS_IN_BLOCK_M: readonly number[] = [
  4.0, 23.5, 47.0, 65.5, 92.0, 111.0, 135.5,
];
const JOINT_HALF_WIDTH_M = 0.24;

/**
 * Deterministic periodic asphalt/expansion joint micro-bumps (0.012 to 0.025 m peak)
 * at realistic irregular intervals (~18.5 m to ~26.5 m) to excite suspension travel.
 */
export function getRioJointBumpMeters(s: number): number {
  const m = wrapRioLapMeters(s);
  const blockIdx = Math.floor(m / JOINT_BLOCK_LEN_M);
  const inBlock = m - blockIdx * JOINT_BLOCK_LEN_M;

  for (let k = 0; k < JOINT_OFFSETS_IN_BLOCK_M.length; k++) {
    const center = JOINT_OFFSETS_IN_BLOCK_M[k];
    const dist = Math.abs(inBlock - center);
    if (dist < JOINT_HALF_WIDTH_M * 3.0) {
      const jointId = blockIdx * JOINT_OFFSETS_IN_BLOCK_M.length + k;
      // Deterministic hash in [0, 1]
      const rawHash = Math.sin(jointId * 12.9898 + 78.233) * 43758.5453;
      const frac = rawHash - Math.floor(rawHash);
      const amp = 0.012 + frac * 0.013; // Strictly within [0.012, 0.025] m
      const u = dist / JOINT_HALF_WIDTH_M;
      return amp * Math.exp(-(u * u));
    }
  }
  return 0;
}

export function createRioSplineFrame(): RioSplineFrame {
  return {
    s: 0,
    lapProgress: 0,
    sectorId: 1,
    miranteFactor: 0,
    posX: 0,
    posY: 0,
    posZ: 0,
    tangentX: 0,
    tangentY: 0,
    tangentZ: -1,
    rightX: 1,
    rightY: 0,
    rightZ: 0,
    upX: 0,
    upY: 1,
    upZ: 0,
    curvature: 0,
    slopeGrade: 0,
    bankRad: 0,
    halfRoadW: 8.1,
    medianHalfW: 1.3,
    curbOuterW: 8.95,
    wallHalfW: 10.7,
    openRightCliff: false,
  };
}

export function createRioSurfaceSample(): RioSurfaceSample {
  return {
    s: 0,
    lateralOffsetM: 0,
    surfaceKind: 'asphalt',
    worldX: 0,
    worldY: 0,
    worldZ: 0,
    normalX: 0,
    normalY: 1,
    normalZ: 0,
    curbStepM: 0,
    jointBumpM: 0,
    halfRoadW: 8.1,
    curbOuterW: 8.95,
    wallHalfW: 10.7,
    gripMult: 1,
    rollingDragMult: 1,
    bumpAmpM: 0.002,
    bumpFreqHz: 14,
    offroad: false,
    frame: createRioSplineFrame(),
  };
}

export function createRioTrackProjection(): RioTrackProjection {
  return {
    s: 0,
    lateralOffsetM: 0,
    distSqXZ: 0,
    frame: createRioSplineFrame(),
    surface: createRioSurfaceSample(),
  };
}

export function sampleRioSplineInto(out: RioSplineFrame, s: number): void {
  const m = wrapRioLapMeters(s);
  const fIdx = m / RIO_SPLINE_LUT_STEP_M;
  const i0 = Math.floor(fIdx) % RIO_SPLINE_LUT_COUNT;
  const i1 = (i0 + 1) % RIO_SPLINE_LUT_COUNT;
  const a = fIdx - Math.floor(fIdx);

  // Cubic Hermite interpolation on position for C1 sub-millimeter precision
  const a2 = a * a;
  const a3 = a2 * a;
  const h00 = 2 * a3 - 3 * a2 + 1;
  const h10 = (a3 - 2 * a2 + a) * RIO_SPLINE_LUT_STEP_M;
  const h01 = -2 * a3 + 3 * a2;
  const h11 = (a3 - a2) * RIO_SPLINE_LUT_STEP_M;

  out.s = m;
  out.lapProgress = m / RIO_SPLINE_LENGTH_METERS;
  out.sectorId = (m < RIO_SECTOR_1_END ? 1 : m < RIO_SECTOR_2_END ? 2 : 3) as RioSectorId;
  out.miranteFactor = lutMirante[i0] + (lutMirante[i1] - lutMirante[i0]) * a;

  out.posX =
    h00 * lutPosX[i0] + h10 * lutTanX[i0] + h01 * lutPosX[i1] + h11 * lutTanX[i1];
  out.posY =
    h00 * lutPosY[i0] + h10 * lutTanY[i0] + h01 * lutPosY[i1] + h11 * lutTanY[i1];
  out.posZ =
    h00 * lutPosZ[i0] + h10 * lutTanZ[i0] + h01 * lutPosZ[i1] + h11 * lutTanZ[i1];

  const txRaw = lutTanX[i0] + (lutTanX[i1] - lutTanX[i0]) * a;
  const tyRaw = lutTanY[i0] + (lutTanY[i1] - lutTanY[i0]) * a;
  const tzRaw = lutTanZ[i0] + (lutTanZ[i1] - lutTanZ[i0]) * a;
  const tLen = Math.max(1e-9, Math.hypot(txRaw, tyRaw, tzRaw));
  const tx = txRaw / tLen;
  const ty = tyRaw / tLen;
  const tz = tzRaw / tLen;

  out.tangentX = tx;
  out.tangentY = ty;
  out.tangentZ = tz;

  out.curvature = lutCurvature[i0] + (lutCurvature[i1] - lutCurvature[i0]) * a;
  out.slopeGrade = lutSlopeGrade[i0] + (lutSlopeGrade[i1] - lutSlopeGrade[i0]) * a;
  const bankRad = lutBankRad[i0] + (lutBankRad[i1] - lutBankRad[i0]) * a;
  out.bankRad = bankRad;

  out.halfRoadW = lutHalfRoadW[i0] + (lutHalfRoadW[i1] - lutHalfRoadW[i0]) * a;
  out.medianHalfW = lutMedianHalfW[i0] + (lutMedianHalfW[i1] - lutMedianHalfW[i0]) * a;
  out.curbOuterW = lutCurbOuterW[i0] + (lutCurbOuterW[i1] - lutCurbOuterW[i0]) * a;
  out.wallHalfW = lutWallHalfW[i0] + (lutWallHalfW[i1] - lutWallHalfW[i0]) * a;
  out.openRightCliff = (a < 0.5 ? lutOpenRightCliff[i0] : lutOpenRightCliff[i1]) === 1;

  // Twist-free orthonormal basis:
  // flatRight = normalize(tangent x (0, 1, 0)), baseUp = normalize(flatRight x tangent)
  const hLen = Math.max(1e-9, Math.hypot(tx, tz));
  const flatRightX = -tz / hLen;
  const flatRightZ = tx / hLen;

  const baseUpRawX = -flatRightZ * ty;
  const baseUpRawY = flatRightZ * tx - flatRightX * tz;
  const baseUpRawZ = flatRightX * ty;
  const uLen = Math.max(1e-9, Math.hypot(baseUpRawX, baseUpRawY, baseUpRawZ));
  const baseUpX = baseUpRawX / uLen;
  const baseUpY = baseUpRawY / uLen;
  const baseUpZ = baseUpRawZ / uLen;

  // Rotate (flatRight, baseUp) around tangent by bankRad:
  // tangent x flatRight = -baseUp, tangent x baseUp = +flatRight
  const cb = Math.cos(bankRad);
  const sb = Math.sin(bankRad);

  out.rightX = flatRightX * cb - baseUpX * sb;
  out.rightY = -baseUpY * sb;
  out.rightZ = flatRightZ * cb - baseUpZ * sb;

  out.upX = baseUpX * cb + flatRightX * sb;
  out.upY = baseUpY * cb;
  out.upZ = baseUpZ * cb + flatRightZ * sb;
}

export function sampleRioSurfaceAtInto(
  out: RioSurfaceSample,
  s: number,
  lateralOffsetM: number
): void {
  const frame = out.frame;
  sampleRioSplineInto(frame, s);

  const absLat = Math.abs(lateralOffsetM);
  const halfRoadW = frame.halfRoadW;
  const curbOuterW = frame.curbOuterW;
  const wallHalfW = frame.wallHalfW;

  let surfaceKind: RioSurfaceKind;
  let curbStepM = 0;
  let jointBumpM = 0;

  if (absLat <= halfRoadW) {
    surfaceKind = 'asphalt';
    jointBumpM = getRioJointBumpMeters(frame.s);
  } else if (
    (frame.sectorId === 1 || frame.sectorId === 3) &&
    lateralOffsetM > halfRoadW + 0.23 &&
    lateralOffsetM <= halfRoadW + 2.43
  ) {
    // Oceanfront (+R) 2.20 m red cycleway in both Copacabana (S1) and Barra (S3); ZERO bike lane on -R!
    surfaceKind = 'bike_lane';
    jointBumpM = getRioJointBumpMeters(frame.s) * 0.35;
  } else if (absLat <= curbOuterW) {
    surfaceKind = 'curb';
    curbStepM = RIO_CURB_STEP_HEIGHT_M;
    jointBumpM = getRioJointBumpMeters(frame.s) * 0.5;
  } else {
    if (frame.sectorId === 1) {
      if (lateralOffsetM < 0) {
        surfaceKind = 'promenade';
      } else {
        surfaceKind = lateralOffsetM <= halfRoadW + 7.63 ? 'promenade' : 'sand';
      }
    } else if (frame.sectorId === 2) {
      surfaceKind = 'dirt';
    } else {
      // Sector 3 (Barra): grass/restinga outside road & +R oceanfront bike lane
      surfaceKind = 'grass';
    }
  }

  const phys = RIO_SURFACE_PHYSICS[surfaceKind];
  const vertOffsetM = curbStepM + jointBumpM;

  out.s = frame.s;
  out.lateralOffsetM = lateralOffsetM;
  out.surfaceKind = surfaceKind;
  out.worldX = frame.posX + frame.rightX * lateralOffsetM + frame.upX * vertOffsetM;
  out.worldY = frame.posY + frame.rightY * lateralOffsetM + frame.upY * vertOffsetM;
  out.worldZ = frame.posZ + frame.rightZ * lateralOffsetM + frame.upZ * vertOffsetM;
  out.normalX = frame.upX;
  out.normalY = frame.upY;
  out.normalZ = frame.upZ;
  out.curbStepM = curbStepM;
  out.jointBumpM = jointBumpM;
  out.halfRoadW = halfRoadW;
  out.curbOuterW = curbOuterW;
  out.wallHalfW = wallHalfW;
  out.gripMult = phys.gripMult;
  out.rollingDragMult = phys.rollingDragMult;
  out.bumpAmpM = phys.bumpAmpM;
  out.bumpFreqHz = phys.bumpFreqHz;
  out.offroad = phys.offroad;
}

// ============================================================================
// SPATIAL PROJECTION (worldX, worldZ) -> (s, lateralOffsetM)
// ============================================================================

const PROJ_REFINE_SCRATCH: RioSplineFrame = createRioSplineFrame();

function projectSegmentXZ(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  px: number,
  pz: number
): number {
  const abX = bx - ax;
  const abZ = bz - az;
  const abLenSq = abX * abX + abZ * abZ;
  if (abLenSq <= 1e-12) return 0;
  return clamp01(((px - ax) * abX + (pz - az) * abZ) / abLenSq);
}

function findGlobalBestLutIndexXZ(worldX: number, worldZ: number): number {
  let bestCoarseIdx = 0;
  let bestCoarseDistSq = Infinity;

  for (let i = 0; i < RIO_SPLINE_LUT_COUNT; i += COARSE_LUT_STRIDE) {
    const dx = lutPosX[i] - worldX;
    const dz = lutPosZ[i] - worldZ;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestCoarseDistSq) {
      bestCoarseDistSq = dSq;
      bestCoarseIdx = i;
    }
  }

  let bestIdx = bestCoarseIdx;
  let bestDistSq = bestCoarseDistSq;
  for (let off = -COARSE_LUT_STRIDE - 2; off <= COARSE_LUT_STRIDE + 2; off++) {
    const idx = ((bestCoarseIdx + off) % RIO_SPLINE_LUT_COUNT + RIO_SPLINE_LUT_COUNT) % RIO_SPLINE_LUT_COUNT;
    const dx = lutPosX[idx] - worldX;
    const dz = lutPosZ[idx] - worldZ;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = idx;
    }
  }
  return bestIdx;
}

export function projectWorldPointToRioSplineInto(
  out: RioTrackProjection,
  worldX: number,
  worldZ: number,
  hintS?: number
): void {
  let bestIdx = -1;
  let bestDistSq = Infinity;

  if (hintS !== undefined && Number.isFinite(hintS)) {
    const centerIdx =
      Math.round(wrapRioLapMeters(hintS) / RIO_SPLINE_LUT_STEP_M) % RIO_SPLINE_LUT_COUNT;
    const halfSpanIdx = Math.ceil(LOCAL_PROJ_HALF_WINDOW_M / RIO_SPLINE_LUT_STEP_M);

    for (let off = -halfSpanIdx; off <= halfSpanIdx; off++) {
      const idx =
        ((centerIdx + off) % RIO_SPLINE_LUT_COUNT + RIO_SPLINE_LUT_COUNT) % RIO_SPLINE_LUT_COUNT;
      const dx = lutPosX[idx] - worldX;
      const dz = lutPosZ[idx] - worldZ;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = idx;
      }
    }
  }

  if (bestIdx < 0 || bestDistSq > LOCAL_PROJ_FALLBACK_DIST_SQ) {
    bestIdx = findGlobalBestLutIndexXZ(worldX, worldZ);
  }

  // Analytical projection onto both LUT segments adjacent to bestIdx
  const im = (bestIdx - 1 + RIO_SPLINE_LUT_COUNT) % RIO_SPLINE_LUT_COUNT;
  const ip = (bestIdx + 1) % RIO_SPLINE_LUT_COUNT;

  const tPrev = projectSegmentXZ(
    lutPosX[im],
    lutPosZ[im],
    lutPosX[bestIdx],
    lutPosZ[bestIdx],
    worldX,
    worldZ
  );
  const pxPrev = lutPosX[im] + (lutPosX[bestIdx] - lutPosX[im]) * tPrev;
  const pzPrev = lutPosZ[im] + (lutPosZ[bestIdx] - lutPosZ[im]) * tPrev;
  const dPrevSq = (pxPrev - worldX) * (pxPrev - worldX) + (pzPrev - worldZ) * (pzPrev - worldZ);

  const tNext = projectSegmentXZ(
    lutPosX[bestIdx],
    lutPosZ[bestIdx],
    lutPosX[ip],
    lutPosZ[ip],
    worldX,
    worldZ
  );
  const pxNext = lutPosX[bestIdx] + (lutPosX[ip] - lutPosX[bestIdx]) * tNext;
  const pzNext = lutPosZ[bestIdx] + (lutPosZ[ip] - lutPosZ[bestIdx]) * tNext;
  const dNextSq = (pxNext - worldX) * (pxNext - worldX) + (pzNext - worldZ) * (pzNext - worldZ);

  let sEst =
    dPrevSq <= dNextSq
      ? wrapRioLapMeters((im + tPrev) * RIO_SPLINE_LUT_STEP_M)
      : wrapRioLapMeters((bestIdx + tNext) * RIO_SPLINE_LUT_STEP_M);

  // Continuous tangential Newton-style refinement on the Hermite spline
  for (let iter = 0; iter < 3; iter++) {
    sampleRioSplineInto(PROJ_REFINE_SCRATCH, sEst);
    const dx = worldX - PROJ_REFINE_SCRATCH.posX;
    const dz = worldZ - PROJ_REFINE_SCRATCH.posZ;
    const hLen = Math.max(
      1e-9,
      Math.hypot(PROJ_REFINE_SCRATCH.tangentX, PROJ_REFINE_SCRATCH.tangentZ)
    );
    const hx = PROJ_REFINE_SCRATCH.tangentX / hLen;
    const hz = PROJ_REFINE_SCRATCH.tangentZ / hLen;
    const ds = dx * hx + dz * hz;
    if (Math.abs(ds) < 1e-4) break;
    sEst = wrapRioLapMeters(sEst + ds);
  }

  const frame = out.frame;
  sampleRioSplineInto(frame, sEst);
  const dx = worldX - frame.posX;
  const dz = worldZ - frame.posZ;
  const hLen = Math.max(1e-9, Math.hypot(frame.tangentX, frame.tangentZ));
  const flatRightX = -frame.tangentZ / hLen;
  const flatRightZ = frame.tangentX / hLen;
  const lateralOffsetM = dx * flatRightX + dz * flatRightZ;

  out.s = frame.s;
  out.lateralOffsetM = lateralOffsetM;
  out.distSqXZ = dx * dx + dz * dz;
  sampleRioSurfaceAtInto(out.surface, frame.s, lateralOffsetM);
}

// ============================================================================
// ORDERED 8-CHECKPOINT LAP VALIDATION (ANTI-REVERSE / ANTI-CUT)
// ============================================================================

const ALL_CHECKPOINTS_MASK = (1 << RIO_CHECKPOINT_COUNT) - 1; // 0b11111111 = 255

export function getRioCheckpointIndex(s: number): number {
  const m = wrapRioLapMeters(s);
  const idx = Math.floor((m / RIO_SPLINE_LENGTH_METERS) * RIO_CHECKPOINT_COUNT);
  return idx >= RIO_CHECKPOINT_COUNT ? RIO_CHECKPOINT_COUNT - 1 : idx < 0 ? 0 : idx;
}

export function createRioLapProgressState(initialS = 0): RioLapProgressState {
  const wrapped = wrapRioLapMeters(initialS);
  const cp = getRioCheckpointIndex(wrapped);
  return {
    lastS: wrapped,
    lastCheckpoint: cp,
    nextExpectedCheckpoint: (cp + 1) % RIO_CHECKPOINT_COUNT,
    checkpointsPassedMask: 1 << cp,
    completedLaps: 0,
    totalProgressMeters: 0,
    wrongWay: false,
  };
}

export function resetRioLapProgressState(
  state: RioLapProgressState,
  initialS = 0
): void {
  const wrapped = wrapRioLapMeters(initialS);
  const cp = getRioCheckpointIndex(wrapped);
  state.lastS = wrapped;
  state.lastCheckpoint = cp;
  state.nextExpectedCheckpoint = (cp + 1) % RIO_CHECKPOINT_COUNT;
  state.checkpointsPassedMask = 1 << cp;
  state.completedLaps = 0;
  state.totalProgressMeters = 0;
  state.wrongWay = false;
}

function wrapSignedDeltaMeters(fromS: number, toS: number): number {
  let d = toS - fromS;
  const half = RIO_SPLINE_LENGTH_METERS * 0.5;
  if (d > half) d -= RIO_SPLINE_LENGTH_METERS;
  else if (d < -half) d += RIO_SPLINE_LENGTH_METERS;
  return d;
}

/**
 * Advances ordered 8-checkpoint lap progression. Returns `true` only when a full
 * forward lap passing all 8 checkpoints in order crosses the start/finish seam.
 * Immune to reversing across the start line or skipping sectors.
 */
export function advanceRioLapProgress(
  state: RioLapProgressState,
  nextS: number
): boolean {
  const wrappedS = wrapRioLapMeters(nextS);
  const deltaS = wrapSignedDeltaMeters(state.lastS, wrappedS);
  state.totalProgressMeters += deltaS;
  state.wrongWay = deltaS < -0.25;

  const cp = getRioCheckpointIndex(wrappedS);
  let lapJustCompleted = false;

  if (deltaS > 0) {
    const crossedFinishForward =
      state.lastS > RIO_SPLINE_LENGTH_METERS * 0.75 &&
      wrappedS < RIO_SPLINE_LENGTH_METERS * 0.25;

    if (
      crossedFinishForward &&
      state.checkpointsPassedMask === ALL_CHECKPOINTS_MASK &&
      state.nextExpectedCheckpoint === 0
    ) {
      state.completedLaps += 1;
      state.checkpointsPassedMask = 1 << 0;
      state.nextExpectedCheckpoint = 1;
      lapJustCompleted = true;
    } else if (cp === state.nextExpectedCheckpoint && state.nextExpectedCheckpoint !== 0) {
      state.checkpointsPassedMask |= 1 << cp;
      state.nextExpectedCheckpoint = (cp + 1) % RIO_CHECKPOINT_COUNT;
    }
  }

  state.lastS = wrappedS;
  state.lastCheckpoint = cp;
  return lapJustCompleted;
}
