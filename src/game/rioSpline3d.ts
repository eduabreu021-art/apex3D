import * as THREE from 'three';

// ============================================================================
// TECHNICAL GEODESIC C2 COASTAL SPRINT SPLINE (WGS-84 -> LOCAL METERS)
// Route: Ipanema/Leblon -> Av. Niemeyer (Mirante / Vidigal / Pedreira)
//        -> Miolo São Conrado -> Orla São Conrado
//        -> Complexo do Joá (Túnel SC + Elevado + Túnel do Joá + Ponte) -> Barra
//
// Local Geodetic Reference (lat0 = -22.9960, lon0 = -43.2500):
//   +X = East, -X = West, +Z = South (Atlantic Ocean), -Z = North (Continent)
//   Orthonormal frame (T, R, U) with U = (0, 1, 0):
//     landDir = normalize(T × U) = +R (Right of car)
//     seaDir  = -landDir         = -R (Left of car)
// - ZERO modular wrap (%) anywhere; strictly clamped to [RIO_SPRINT_MIN_S, RIO_SPRINT_MAX_S].
// - All sector boundaries and SPRINT_LENGTH_M are derived automatically from exact 3D arc length.
// ============================================================================

export type RioTrackSector =
  | 'orla_ipanema_leblon'
  | 'niemeyer_mirante'
  | 'niemeyer_vidigal'
  | 'niemeyer_pedreira'
  | 'sao_conrado_miolo'
  | 'sao_conrado_orla'
  | 'joa_acesso'
  | 'joa_tunel_sc'
  | 'joa_elevado'
  | 'joa_tunel_joa'
  | 'joa_ponte'
  | 'barra_chegada';

export interface RioSectorBoundaries {
  readonly orlaIpanemaStart: number;
  readonly niemeyerMiranteStart: number;
  readonly niemeyerVidigalStart: number;
  readonly niemeyerPedreiraStart: number;
  readonly saoConradoMioloStart: number;
  readonly saoConradoChicaneStart: number;
  readonly saoConradoOrlaStart: number;
  readonly joaAcessoStart: number;
  readonly joaTunelScStart: number;
  readonly joaElevadoStart: number;
  readonly joaTunelJoaStart: number;
  readonly joaPonteStart: number;
  readonly barraChegadaStart: number;
  readonly miranteC2S: number;
  readonly hotelNacionalS: number;
  readonly grutaImprensaS: number;
  readonly c1AtahualpaS: number;
  readonly c6CurvaMorteS: number;
  readonly c7aPedreiraS: number;
  readonly c12aS: number;
  readonly c12bS: number;
  readonly pepinoRoundaboutS: number;
}

export interface RioTunnelRange {
  readonly id: 1 | 2;
  readonly name: string;
  readonly startS: number;
  readonly endS: number;
}

export const RIO_SPLINE_LUT_STEP_M = 2.0;
export const RIO_CURB_WIDTH_M = 0.25;
export const RIO_CURB_STEP_HEIGHT_M = 0.035;
export const RIO_CHECKPOINT_COUNT = 8;

// Orla Ipanema/Leblon cross-street & segmented central median rhythm (115 m block + 14 m opening = 129 m)
export const ORLA_CROSS_STREET_BLOCK_M = 115.0;
export const ORLA_CROSS_STREET_OPENING_M = 14.0;
export const ORLA_CROSS_STREET_PERIOD_M = ORLA_CROSS_STREET_BLOCK_M + ORLA_CROSS_STREET_OPENING_M; // 129.0 m
// Phase offset places start (s = 0) and all 3 CET-Rio gantries (650, 1450, 1920 m) squarely on solid islands
export const ORLA_OPENING_PHASE_OFFSET_M = 25.0;

export interface RioRoadLateralBounds {
  left: number;
  right: number;
  hasMedian: boolean;
  medianLeft: number;
  medianRight: number;
}

export type RioSurfaceKind =
  | 'asphalt'
  | 'curb'
  | 'promenade'
  | 'bike_lane'
  | 'sand'
  | 'dirt'
  | 'grass';

export interface RioSurfacePhysicsProps {
  readonly gripMult: number;
  readonly rollingDragMult: number;
  readonly dragDecelMps2: number;
  readonly bumpAmpM: number;
  readonly bumpFreqHz: number;
  readonly offroad: boolean;
}

export const RIO_SURFACE_PHYSICS: Readonly<Record<RioSurfaceKind, RioSurfacePhysicsProps>> = {
  asphalt: { gripMult: 1.0, rollingDragMult: 1.0, dragDecelMps2: 0.0, bumpAmpM: 0.0, bumpFreqHz: 0, offroad: false },
  curb: { gripMult: 0.94, rollingDragMult: 1.04, dragDecelMps2: 0.4, bumpAmpM: 0.016, bumpFreqHz: 24, offroad: false },
  promenade: { gripMult: 0.84, rollingDragMult: 1.18, dragDecelMps2: 2.2, bumpAmpM: 0.022, bumpFreqHz: 15, offroad: true },
  bike_lane: { gripMult: 0.90, rollingDragMult: 1.08, dragDecelMps2: 1.2, bumpAmpM: 0.012, bumpFreqHz: 16, offroad: false },
  sand: { gripMult: 0.56, rollingDragMult: 1.72, dragDecelMps2: 7.5, bumpAmpM: 0.045, bumpFreqHz: 9, offroad: true },
  dirt: { gripMult: 0.68, rollingDragMult: 1.48, dragDecelMps2: 5.5, bumpAmpM: 0.038, bumpFreqHz: 12, offroad: true },
  grass: { gripMult: 0.72, rollingDragMult: 1.42, dragDecelMps2: 4.5, bumpAmpM: 0.032, bumpFreqHz: 10, offroad: true },
};

export interface RioSplineFrame {
  s: number;
  posX: number;
  posY: number;
  posZ: number;
  tangentX: number;
  tangentY: number;
  tangentZ: number;
  /** +R = landDir (Right of car). -R = seaDir (Left of car). */
  rightX: number;
  rightY: number;
  rightZ: number;
  upX: number;
  upY: number;
  upZ: number;
  /** Signed horizontal curvature (rad/m). Positive turns right (+landDir), negative turns left (-seaDir). */
  curvature: number;
  /** Exact analytical slope dy/ds_horiz. */
  slopeGrade: number;
  /** Gentle inward curve banking angle (rad). */
  bankRad: number;
  /** Variable half-width of main paved asphalt carriageway from getRoadHalfWidth(s). */
  halfRoadW: number;
  /** Half-width of central median (0 on single-carriageway geodesic route). */
  medianHalfW: number;
  /** Outer edge of curb (halfRoadW + RIO_CURB_WIDTH_M). */
  curbOuterW: number;
  /** Physical containment barrier / wall half-width derived directly from getRoadHalfWidth(s). */
  wallHalfW: number;
  /** 1 = Orla Ipanema/Leblon, 2 = Niemeyer/São Conrado, 3 = Joá/Barra. */
  sectorId: 1 | 2 | 3;
  /** True along Av. Niemeyer cliff vista. */
  openRightCliff: boolean;
}

export interface RioSurfaceSample {
  s: number;
  lateralOffsetM: number;
  worldX: number;
  worldY: number;
  worldZ: number;
  halfRoadW: number;
  curbOuterW: number;
  wallHalfW: number;
  surfaceKind: RioSurfaceKind;
  gripMult: number;
  rollingDragMult: number;
  dragDecelMps2: number;
  bumpAmpM: number;
  bumpFreqHz: number;
  jointBumpM: number;
  offroad: boolean;
  onCurb: boolean;
  curbStepM: number;
  curbElevationM: number;
}

export interface RioSplineProjection {
  s: number;
  lateralOffsetM: number;
  distanceSq: number;
  frame: RioSplineFrame;
  surface: RioSurfaceSample;
}

export type RioTrackProjection = RioSplineProjection;

export interface RioSplineStats {
  totalLengthMeters: number;
  officialSprintMeters: number;
  minS: number;
  maxS: number;
  sampleCount: number;
  controlPointCount: number;
  minCurveRadiusM: number;
  minCurveRadiusS: number;
  c1MinRadiusM: number;
  c2MinRadiusM: number;
  c6c7MinRadiusM: number;
  c12aMinRadiusM: number;
  c12bMinRadiusM: number;
  vidigalSCurvesMinRadiusM: number;
  pepinoRoundaboutMinRadiusM: number;
  minNonAdjacentDistXZ: number;
  maxSlopeGrade: number;
  maxSlopeGradeS: number;
  scaleFactorXZ: number;
  startX: number;
  startY: number;
  startZ: number;
  finishX: number;
  finishY: number;
  finishZ: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface RioLapProgressState {
  lastS: number;
  signedLapMeters: number;
  totalProgressMeters: number;
  completedLaps: number;
  wrongWay: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

// ----------------------------------------------------------------------------
// 1. EXACT GEODESIC WGS-84 -> LOCAL METERS CONTROL POINTS
//    Includes auxiliary tangent-lock points around 90° turns (C1, C12a, C12b)
//    so CatmullRomCurve3('centripetal') stays strictly inside R = 22–28 m with zero loop/overshoot.
// ----------------------------------------------------------------------------

interface GeodesicControlPoint {
  readonly id: string;
  readonly pos: readonly [number, number, number];
}

const GEODESIC_CONTROL_POINTS: readonly GeodesicControlPoint[] = [
  // Escape traseiro (~180 m)
  { id: 'escape_start', pos: [4635, 3.5, -1090] },
  // Setor 1: orla_ipanema_leblon (Largada oficial s = 0 na Av. Vieira Souto / Posto 9-10)
  { id: 'start_ipanema', pos: [4455, 3.5, -1075] },
  { id: 'jardim_alah', pos: [3615, 3.8, -1118] },
  { id: 'delfim_posto11', pos: [2950, 4.0, -990] },
  { id: 'pre_brake1', pos: [2365, 4.2, -875] },
  { id: 'brake1', pos: [2325, 4.4, -867] },
  { id: 'c1_entry_lock', pos: [2300, 4.65, -856] },     // aux tangent-lock into C1
  { id: 'c1_atahualpa', pos: [2288, 5.1, -834] },       // C1 — curva -88° à esquerda na Praça Atahualpa (R ~24-26m)
  { id: 'c1_exit_south', pos: [2292, 6.2, -804] },      // saída rumo Sul -> início niemeyer_mirante
  // Setor 2: niemeyer_mirante (rampa +7% + Mirante do Leblon + S da Chácara do Céu -> Sheraton)
  { id: 'niemeyer_ramp', pos: [2302, 12.0, -745] },
  { id: 'c2_mirante_leblon', pos: [2318, 18.0, -673] }, // C2 — Mirante do Leblon
  { id: 'c2_exit', pos: [2275, 19.5, -638] },
  { id: 'chacara_ceu_s1', pos: [2130, 23.0, -605] },    // S da Chácara do Céu (arco para o continente)
  { id: 'chacara_ceu_s2', pos: [1930, 26.5, -432] },    // S da Chácara do Céu (promontório para o mar)
  { id: 'sheraton', pos: [1719, 30.0, -421] },          // Promontório Sheraton Grand Rio -> início niemeyer_vidigal
  // Setor 3: niemeyer_vidigal (sequência sinuosa real de encosta Sheraton -> Vidigal -> Curva da Morte, R ≈ 60–95 m)
  { id: 'vidigal_s1', pos: [1555, 36.0, -428] },        // Curva 1 — recuo de encosta à direita (R ~72 m)
  { id: 'vidigal_s2', pos: [1395, 42.5, -202] },        // Curva 2 — cotovelo costeiro à esquerda (R ~68 m)
  { id: 'c5_vidigal', pos: [1185, 50.0, -212] },        // C5 — Curva da Praça do Vidigal à direita (R ~66 m)
  { id: 'vidigal_s3', pos: [985, 59.0, 22] },           // Curva 4 — promontório costeiro à esquerda (R ~70 m)
  { id: 'vidigal_s4', pos: [770, 68.5, 6] },            // Curva 5 — subida sinuosa à direita antes do topo (R ~74 m)
  { id: 'c6_curva_morte', pos: [512, 78.0, 210] },      // C6 — Ponto Culminante / Curva da Morte (y = 78 m)
  // Setor 4: niemeyer_pedreira (Pedreira técnica -> Gruta da Imprensa -> descida Hotel Nacional)
  { id: 'pedreira_entry', pos: [360, 72.0, 285] },
  { id: 'c7a_pedreira_s', pos: [255, 65.0, 375] },      // C7a — "S" reverso da Pedreira
  { id: 'c7b_pedreira_blind', pos: [140, 57.0, 325] },  // C7b — ponto cego
  { id: 'c8_gruta_imprensa', pos: [-32, 48.0, 336] },   // C8 — Gruta da Imprensa (vista frontal Pedra da Gávea)
  { id: 'ladeira_yucas', pos: [-360, 26.0, 245] },
  { id: 'c9_hotel_nacional', pos: [-691, 6.0, 176] },   // C9 — Hotel Nacional -> início sao_conrado_miolo
  // Setor 5a: sao_conrado_miolo (corredor arborizado compacto + transversal 90°-90°)
  { id: 'aquarela', pos: [-755, 7.0, 85] },
  { id: 'alvaro_alberto', pos: [-815, 8.2, 22] },
  { id: 'fashion_mall', pos: [-1016, 10.0, 83] },       // Fashion Mall
  { id: 'gavea_golf', pos: [-1360, 11.5, 42] },         // Muro Gávea Golf
  { id: 'pre_c12a', pos: [-1498, 10.6, 33] },           // ponto de entrada transversal
  { id: 'c12a_entry_lock', pos: [-1529, 10.2, 46] },    // aux tangent-lock C12a
  { id: 'c12a_90l', pos: [-1539, 9.9, 76] },            // C12a — curva 90° à esquerda (R ~24-26m)
  { id: 'c12a_exit_lock', pos: [-1536, 9.1, 118] },     // aux saída C12a
  { id: 'transversal_mid', pos: [-1530, 6.0, 355] },
  { id: 'pre_c12b', pos: [-1534, 4.9, 412] },           // aux entrada C12b
  { id: 'c12b_apex', pos: [-1547, 4.5, 439] },          // C12b — curva 90° à direita (R ~25-27m)
  { id: 'c12b_exit_lock', pos: [-1574, 4.2, 456] },     // aux saída C12b
  { id: 'c12b_orla', pos: [-1615, 4.0, 462] },          // saída na orla -> início sao_conrado_orla
  // Setor 5b: sao_conrado_orla (Av. Pref. Mendes de Morais mão dupla -> Rotatória da Praia do Pepino)
  { id: 'mendes_morais', pos: [-2020, 3.8, 606] },
  { id: 'pepino_entry', pos: [-2375, 3.55, 725] },      // aproximação Praia do Pepino
  { id: 'pepino_rbt_in', pos: [-2438, 3.55, 724] },     // desvio à direita contornando ilha circular R = 13 m à esquerda
  { id: 'praia_pepino', pos: [-2478, 3.65, 754] },      // Ápice da Rotatória da Praia do Pepino (Praça Pepê Lopes)
  { id: 'pepino_rbt_out', pos: [-2504, 4.15, 796] },    // saída da rotatória embicando para a subida do Joá
  // Setor 6: Complexo do Joá (2 túneis reais + Elevado + Ponte -> Chegada na Barra)
  { id: 'joa_acesso_mid', pos: [-2750, 11.5, 955] },
  { id: 'tunel_sc_in', pos: [-2965, 17.0, 1105] },      // Emboque Túnel SC (~260 m)
  { id: 'tunel_sc_out', pos: [-3185, 20.0, 1240] },     // Desemboque Túnel SC -> Elevado das Bandeiras
  { id: 'elevado_mid', pos: [-3580, 22.0, 1470] },      // Elevado das Bandeiras (~890 m)
  { id: 'tunel_joa_in', pos: [-3980, 22.5, 1625] },     // Emboque Túnel do Joá (~420 m)
  { id: 'tunel_joa_out', pos: [-4370, 19.5, 1780] },    // Desemboque Túnel do Joá -> Ponte da Joatinga
  { id: 'ponte_out', pos: [-4860, 13.0, 1850] },        // Saída Ponte da Joatinga (~500 m) -> Barra
  { id: 'finish_barra', pos: [-5280, 4.2, 1800] },      // Linha de Chegada Oficial s = SPRINT_LENGTH_M
  { id: 'escape_end', pos: [-5600, 4.0, 1765] },        // Escape frontal (+320 m)
];

export const RIO_SPLINE_CONTROL_POINT_COUNT = GEODESIC_CONTROL_POINTS.length;

// ----------------------------------------------------------------------------
// 2. PRECOMPUTED UNIFORM 2.0 m ARC-LENGTH LUT + EXACT AUTO-DERIVED MARKERS
// ----------------------------------------------------------------------------

interface RioSplineLUT {
  count: number;
  stepM: number;
  minS: number;
  finishS: number;
  maxS: number;
  totalLengthM: number;
  boundaries: RioSectorBoundaries;
  tunnels: readonly [RioTunnelRange, RioTunnelRange];
  posX: Float64Array;
  posY: Float64Array;
  posZ: Float64Array;
  tanX: Float64Array;
  tanY: Float64Array;
  tanZ: Float64Array;
  rightX: Float64Array;
  rightY: Float64Array;
  rightZ: Float64Array;
  upX: Float64Array;
  upY: Float64Array;
  upZ: Float64Array;
  curvature: Float64Array;
  slopeGrade: Float64Array;
  bankRad: Float64Array;
  halfRoadW: Float64Array;
  medianHalfW: Float64Array;
  wallHalfW: Float64Array;
  stats: RioSplineStats;
}

function computeRoadHalfWidthFromBoundaries(s: number, b: RioSectorBoundaries): number {
  // Smooth 45–65 m transitions across every real sector boundary:
  //   orla_ipanema_leblon: 5.25 m (10.5 m — 3 faixas Vieira Souto / Delfim Moreira)
  //   niemeyer_mirante & niemeyer_vidigal: 3.40 m
  //   niemeyer_pedreira: 3.05 m
  //   sao_conrado_miolo: 4.30 m (Est. da Gávea) -> 3.60 m (transversal 90°-90°)
  //   sao_conrado_orla: 5.50 m (11.0 m — mão dupla Mendes de Morais + faixa dupla amarela)
  //   joa_* (acesso, tunel_sc, elevado, tunel_joa, ponte): 3.60 m (7.2 m corredor novo)
  //   barra_chegada: 4.75 m
  const t1 = smoothstep(b.niemeyerMiranteStart - 30, b.niemeyerMiranteStart + 30, s);      // 60 m
  const t2 = smoothstep(b.niemeyerPedreiraStart - 28, b.niemeyerPedreiraStart + 28, s);    // 56 m
  const t3 = smoothstep(b.saoConradoMioloStart - 28, b.saoConradoMioloStart + 28, s);      // 56 m
  const t4 = smoothstep(b.saoConradoChicaneStart - 25, b.saoConradoChicaneStart + 25, s);  // 50 m
  const t5 = smoothstep(b.saoConradoOrlaStart - 25, b.saoConradoOrlaStart + 25, s);        // 50 m
  const t6 = smoothstep(b.joaAcessoStart - 15, b.joaAcessoStart + 55, s);                  // 70 m saída rotatória Pepino
  const t7 = smoothstep(b.barraChegadaStart - 30, b.barraChegadaStart + 30, s);            // 60 m

  let hw = 5.25;
  hw += (3.40 - 5.25) * t1; // -> niemeyer_mirante & niemeyer_vidigal (3.40 m)
  hw += (3.05 - 3.40) * t2; // -> niemeyer_pedreira (3.05 m)
  hw += (4.30 - 3.05) * t3; // -> sao_conrado_miolo Est. da Gávea (4.30 m)
  hw += (3.60 - 4.30) * t4; // -> sao_conrado_miolo transversal 90°-90° (3.60 m)
  hw += (5.50 - 3.60) * t5; // -> sao_conrado_orla mão dupla (5.50 m)
  hw += (3.60 - 5.50) * t6; // -> Complexo do Joá inteiro (3.60 m)
  hw += (4.75 - 3.60) * t7; // -> barra_chegada (4.75 m)
  return hw;
}

function computeOrlaLateralBoundsFromBoundaries(
  s: number,
  halfRoadW: number,
  b: RioSectorBoundaries,
  out: RioRoadLateralBounds
): void {
  const sC1Entry = b.c1AtahualpaS - 45.0; // Strictly before curve C1 starts turning
  if (s <= sC1Entry) {
    const tLeft = smoothstep(sC1Entry - 140.0, sC1Entry - 10.0, s);
    const tRight = smoothstep(sC1Entry - 110.0, sC1Entry, s);
    out.left = -16.35 + (-3.40 - -16.35) * tLeft;
    out.right = 5.25 + (3.40 - 5.25) * tRight;
    out.hasMedian = s <= sC1Entry - 165.0;
    out.medianLeft = out.hasMedian ? -7.85 : 0;
    out.medianRight = out.hasMedian ? -5.25 : 0;
    return;
  }
  if (s < b.niemeyerMiranteStart + 35.0) {
    const hw = Math.min(halfRoadW, 3.40);
    out.left = -hw;
    out.right = hw;
    out.hasMedian = false;
    out.medianLeft = 0;
    out.medianRight = 0;
    return;
  }
  out.left = -halfRoadW;
  out.right = halfRoadW;
  out.hasMedian = false;
  out.medianLeft = 0;
  out.medianRight = 0;
}

const WALL_BOUNDS_SCRATCH: RioRoadLateralBounds = {
  left: -5.25,
  right: 5.25,
  hasMedian: false,
  medianLeft: 0,
  medianRight: 0,
};

function computeWallHalfWidthFromBoundaries(
  s: number,
  halfRoadW: number,
  b: RioSectorBoundaries
): number {
  const isNiemeyer =
    smoothstep(b.niemeyerMiranteStart - 25, b.niemeyerMiranteStart + 25, s) *
    (1 - smoothstep(b.saoConradoMioloStart - 25, b.saoConradoMioloStart + 25, s));
  const isPedreira =
    smoothstep(b.niemeyerPedreiraStart - 25, b.niemeyerPedreiraStart + 25, s) *
    (1 - smoothstep(b.saoConradoMioloStart - 25, b.saoConradoMioloStart + 25, s));
  const isMiolo =
    smoothstep(b.saoConradoMioloStart - 25, b.saoConradoMioloStart + 25, s) *
    (1 - smoothstep(b.saoConradoOrlaStart - 25, b.saoConradoOrlaStart + 25, s));
  const isJoa =
    smoothstep(b.joaAcessoStart - 25, b.joaAcessoStart + 25, s) *
    (1 - smoothstep(b.barraChegadaStart - 25, b.barraChegadaStart + 25, s));

  // Tight physical barrier offsets anchored strictly to lateral bounds:
  //   Orla / Barra: +1.25 m | São Conrado miolo: +1.05 m
  //   Niemeyer Mirante/Vidigal: +0.90 m | Pedreira: +0.75 m | Joá New Jersey/Túneis: +0.70 m
  let extra = 1.25;
  extra = extra * (1 - isMiolo) + 1.05 * isMiolo;
  extra = extra * (1 - isNiemeyer) + 0.90 * isNiemeyer;
  extra = extra * (1 - isPedreira) + 0.75 * isPedreira;
  extra = extra * (1 - isJoa) + 0.70 * isJoa;

  // Ensure wallHalfW spans full asymmetric Orla beach carriageway (-16.35 m) so rushCarPhysics3d never
  // prematurely clamps the car before engine.ts enforces exact asymmetric [left + 0.95, right - 0.95].
  computeOrlaLateralBoundsFromBoundaries(s, halfRoadW, b, WALL_BOUNDS_SCRATCH);
  const maxSpan = Math.max(Math.abs(WALL_BOUNDS_SCRATCH.left), Math.abs(WALL_BOUNDS_SCRATCH.right));
  return maxSpan + extra;
}

function buildRioSplineLUT(): RioSplineLUT {
  const pts = GEODESIC_CONTROL_POINTS.map((cp) => new THREE.Vector3(cp.pos[0], cp.pos[1], cp.pos[2]));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  curve.arcLengthDivisions = 6400;
  const totalLengthM = curve.getLength();

  // Exact cumulative arc length at each control point (20 subdivisions per segment)
  const subPerSeg = 20;
  const nSeg = GEODESIC_CONTROL_POINTS.length - 1;
  const uLengths = curve.getLengths(nSeg * subPerSeg);
  const cpArcMap = new Map<string, number>();
  for (let i = 0; i < GEODESIC_CONTROL_POINTS.length; i++) {
    cpArcMap.set(GEODESIC_CONTROL_POINTS[i].id, uLengths[i * subPerSeg]);
  }
  const sOriginRaw = cpArcMap.get('start_ipanema')!;
  const sOf = (id: string): number => cpArcMap.get(id)! - sOriginRaw;

  const minS = -sOriginRaw;
  const finishS = sOf('finish_barra');
  const maxS = totalLengthM - sOriginRaw;

  const boundaries: RioSectorBoundaries = {
    orlaIpanemaStart: 0,
    niemeyerMiranteStart: sOf('c1_exit_south'),
    niemeyerVidigalStart: sOf('sheraton'),
    niemeyerPedreiraStart: sOf('c6_curva_morte'),
    saoConradoMioloStart: sOf('c9_hotel_nacional'),
    saoConradoChicaneStart: sOf('pre_c12a'),
    saoConradoOrlaStart: sOf('c12b_orla'),
    joaAcessoStart: sOf('praia_pepino'),
    joaTunelScStart: sOf('tunel_sc_in'),
    joaElevadoStart: sOf('tunel_sc_out'),
    joaTunelJoaStart: sOf('tunel_joa_in'),
    joaPonteStart: sOf('tunel_joa_out'),
    barraChegadaStart: sOf('ponte_out'),
    miranteC2S: sOf('c2_mirante_leblon'),
    hotelNacionalS: sOf('c9_hotel_nacional'),
    grutaImprensaS: sOf('c8_gruta_imprensa'),
    c1AtahualpaS: sOf('c1_atahualpa'),
    c6CurvaMorteS: sOf('c6_curva_morte'),
    c7aPedreiraS: sOf('c7a_pedreira_s'),
    c12aS: sOf('c12a_90l'),
    c12bS: sOf('c12b_apex'),
    pepinoRoundaboutS: sOf('praia_pepino'),
  };

  const tunnels: readonly [RioTunnelRange, RioTunnelRange] = [
    {
      id: 1,
      name: 'Túnel de São Conrado',
      startS: boundaries.joaTunelScStart,
      endS: boundaries.joaElevadoStart,
    },
    {
      id: 2,
      name: 'Túnel da Joatinga',
      startS: boundaries.joaTunelJoaStart,
      endS: boundaries.joaPonteStart,
    },
  ];

  const stepM = RIO_SPLINE_LUT_STEP_M;
  const count = Math.ceil(totalLengthM / stepM) + 1;

  const posX = new Float64Array(count);
  const posY = new Float64Array(count);
  const posZ = new Float64Array(count);
  const tanX = new Float64Array(count);
  const tanY = new Float64Array(count);
  const tanZ = new Float64Array(count);
  const rightX = new Float64Array(count);
  const rightY = new Float64Array(count);
  const rightZ = new Float64Array(count);
  const upX = new Float64Array(count);
  const upY = new Float64Array(count);
  const upZ = new Float64Array(count);
  const curvature = new Float64Array(count);
  const slopeGrade = new Float64Array(count);
  const bankRad = new Float64Array(count);
  const halfRoadW = new Float64Array(count);
  const medianHalfW = new Float64Array(count);
  const wallHalfW = new Float64Array(count);

  const pScratch = new THREE.Vector3();
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  // Pass 1: Uniform 2.0 m arc-length sampling with C∞ elevation safety floor (>= +2.0 m above ocean)
  for (let i = 0; i < count; i++) {
    const dist = Math.min(totalLengthM, i * stepM);
    const u = dist / totalLengthM;
    curve.getPointAt(u, pScratch);
    const dyFloor = pScratch.y - 2.0;
    const safeY = 2.0 + 0.5 * (dyFloor + Math.sqrt(dyFloor * dyFloor + 0.04));
    posX[i] = pScratch.x;
    posY[i] = safeY;
    posZ[i] = pScratch.z;

    if (pScratch.x < minX) minX = pScratch.x;
    if (pScratch.x > maxX) maxX = pScratch.x;
    if (safeY < minY) minY = safeY;
    if (safeY > maxY) maxY = safeY;
    if (pScratch.z < minZ) minZ = pScratch.z;
    if (pScratch.z > maxZ) maxZ = pScratch.z;
  }

  // Pass 2: Central-difference unit tangents & exact slope grade
  let maxSlopeGrade = 0;
  let maxSlopeGradeS = 0;
  for (let i = 0; i < count; i++) {
    const iPrev = i === 0 ? 0 : i - 1;
    const iNext = i === count - 1 ? count - 1 : i + 1;
    const dx = posX[iNext] - posX[iPrev];
    const dy = posY[iNext] - posY[iPrev];
    const dz = posZ[iNext] - posZ[iPrev];
    const len = Math.max(1e-9, Math.hypot(dx, dy, dz));
    const hLen = Math.max(1e-9, Math.hypot(dx, dz));
    tanX[i] = dx / len;
    tanY[i] = dy / len;
    tanZ[i] = dz / len;

    const grade = dy / hLen;
    slopeGrade[i] = grade;
    if (Math.abs(grade) > maxSlopeGrade) {
      maxSlopeGrade = Math.abs(grade);
      maxSlopeGradeS = minS + i * stepM;
    }
  }

  // Pass 3: Horizontal curvature κ(s) using ±4 m window (preserves crisp 22–28 m 90° radius fidelity)
  const rawCurv = new Float64Array(count);
  const kWin = 2; // ±4 m
  for (let i = 0; i < count; i++) {
    const i0 = Math.max(0, i - kWin);
    const i1 = Math.min(count - 1, i + kWin);
    const spanM = Math.max(stepM, (i1 - i0) * stepM);
    const h0 = Math.max(1e-9, Math.hypot(tanX[i0], tanZ[i0]));
    const h1 = Math.max(1e-9, Math.hypot(tanX[i1], tanZ[i1]));
    const ax = tanX[i0] / h0;
    const az = tanZ[i0] / h0;
    const bx = tanX[i1] / h1;
    const bz = tanZ[i1] / h1;
    // Signed turn toward +landDir (flatRight = (-tz, tx)): dot(b, flatRight_a) = ax * bz - az * bx
    const crossY = ax * bz - az * bx;
    const dot = clamp(ax * bx + az * bz, -1, 1);
    rawCurv[i] = Math.atan2(crossY, dot) / spanM;
  }

  // Gentle 2-pass smoothing on curvature for smooth banking
  let curvSrc = rawCurv;
  let curvDst = new Float64Array(count);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < count; i++) {
      const im = i > 0 ? i - 1 : 0;
      const ip = i < count - 1 ? i + 1 : count - 1;
      curvDst[i] = (curvSrc[im] + curvSrc[i] * 2 + curvSrc[ip]) * 0.25;
    }
    const tmp = curvSrc;
    curvSrc = curvDst;
    curvDst = tmp;
  }

  const measureMinRadius = (sA: number, sB: number): number => {
    let minR = Infinity;
    const iA = Math.max(2, Math.floor((sA - minS) / stepM));
    const iB = Math.min(count - 3, Math.ceil((sB - minS) / stepM));
    for (let i = iA; i <= iB; i++) {
      const t0x = posX[i] - posX[i - 2];
      const t0z = posZ[i] - posZ[i - 2];
      const t1x = posX[i + 2] - posX[i];
      const t1z = posZ[i + 2] - posZ[i];
      const l0 = Math.hypot(t0x, t0z);
      const l1 = Math.hypot(t1x, t1z);
      if (l0 < 1e-6 || l1 < 1e-6) continue;
      const ang = Math.acos(clamp((t0x * t1x + t0z * t1z) / (l0 * l1), -1, 1));
      if (ang > 1e-5) {
        const r = (2 * stepM) / ang;
        if (r < minR) minR = r;
      }
    }
    return minR;
  };

  let maxAbsCurv = 1e-6;
  let minRadiusS = 0;
  for (let i = 0; i < count; i++) {
    const s = minS + i * stepM;
    const k = curvSrc[i];
    curvature[i] = k;
    if (Math.abs(k) > maxAbsCurv) {
      maxAbsCurv = Math.abs(k);
      minRadiusS = s;
    }

    // Subtle inward banking (max ±3.5°, zero banking on tight 90° flat intersections & tunnels)
    const inTunnel =
      (s >= tunnels[0].startS - 20 && s <= tunnels[0].endS + 20) ||
      (s >= tunnels[1].startS - 20 && s <= tunnels[1].endS + 20);
    const bank = inTunnel ? 0 : clamp(-k * 6.0, -0.055, 0.055);
    bankRad[i] = bank;

    // Orthonormal frame (T, R, U) where +R = landDir = normalize(T × (0,1,0)) = (-tz/hLen, 0, tx/hLen)
    const tx = tanX[i];
    const ty = tanY[i];
    const tz = tanZ[i];
    const hLen = Math.max(1e-9, Math.hypot(tx, tz));
    const frx = -tz / hLen;
    const frz = tx / hLen;

    // baseUp = flatRight × T
    let bux = -frz * ty;
    let buy = frz * tx - frx * tz;
    let buz = frx * ty;
    const bLen = Math.max(1e-9, Math.hypot(bux, buy, buz));
    bux /= bLen;
    buy /= bLen;
    buz /= bLen;

    const cb = Math.cos(bank);
    const sb = Math.sin(bank);
    rightX[i] = frx * cb + bux * sb;
    rightY[i] = buy * sb;
    rightZ[i] = frz * cb + buz * sb;

    upX[i] = bux * cb - frx * sb;
    upY[i] = buy * cb;
    upZ[i] = buz * cb - frz * sb;

    const hw = computeRoadHalfWidthFromBoundaries(s, boundaries);
    halfRoadW[i] = hw;
    medianHalfW[i] = 0;
    wallHalfW[i] = computeWallHalfWidthFromBoundaries(s, hw, boundaries);
  }

  // Self-intersection verification (non-adjacent samples > 50 m apart along spline)
  let minNonAdjacentDistXZ = Infinity;
  for (let i = 0; i < count; i += 3) {
    for (let j = i + 26; j < count; j += 3) {
      const d = Math.hypot(posX[i] - posX[j], posZ[i] - posZ[j]);
      if (d < minNonAdjacentDistXZ) minNonAdjacentDistXZ = d;
    }
  }

  const startIdx = clamp(Math.round((0 - minS) / stepM), 0, count - 1);
  const finishIdx = clamp(Math.round((finishS - minS) / stepM), 0, count - 1);

  const c1MinRadiusM = measureMinRadius(boundaries.c1AtahualpaS - 80, boundaries.c1AtahualpaS + 80);
  const c2MinRadiusM = measureMinRadius(boundaries.miranteC2S - 90, boundaries.miranteC2S + 90);
  const c6c7MinRadiusM = measureMinRadius(
    boundaries.c6CurvaMorteS - 100,
    boundaries.grutaImprensaS + 80
  );
  const c12aMinRadiusM = measureMinRadius(boundaries.c12aS - 80, boundaries.c12aS + 80);
  const c12bMinRadiusM = measureMinRadius(boundaries.c12bS - 80, boundaries.c12bS + 80);
  const vidigalSCurvesMinRadiusM = measureMinRadius(
    boundaries.niemeyerVidigalStart - 60,
    boundaries.niemeyerPedreiraStart - 60
  );
  const pepinoRoundaboutMinRadiusM = measureMinRadius(
    boundaries.pepinoRoundaboutS - 80,
    boundaries.pepinoRoundaboutS + 80
  );
  const globalMinR = measureMinRadius(minS + 10, maxS - 10);

  const stats: RioSplineStats = {
    totalLengthMeters: totalLengthM,
    officialSprintMeters: finishS,
    minS,
    maxS,
    sampleCount: count,
    controlPointCount: GEODESIC_CONTROL_POINTS.length,
    minCurveRadiusM: globalMinR,
    minCurveRadiusS: minRadiusS,
    c1MinRadiusM,
    c2MinRadiusM,
    c6c7MinRadiusM,
    c12aMinRadiusM,
    c12bMinRadiusM,
    vidigalSCurvesMinRadiusM,
    pepinoRoundaboutMinRadiusM,
    minNonAdjacentDistXZ,
    maxSlopeGrade,
    maxSlopeGradeS,
    scaleFactorXZ: 1.0,
    startX: posX[startIdx],
    startY: posY[startIdx],
    startZ: posZ[startIdx],
    finishX: posX[finishIdx],
    finishY: posY[finishIdx],
    finishZ: posZ[finishIdx],
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
  };

  return {
    count,
    stepM,
    minS,
    finishS,
    maxS,
    totalLengthM,
    boundaries,
    tunnels,
    posX,
    posY,
    posZ,
    tanX,
    tanY,
    tanZ,
    rightX,
    rightY,
    rightZ,
    upX,
    upY,
    upZ,
    curvature,
    slopeGrade,
    bankRad,
    halfRoadW,
    medianHalfW,
    wallHalfW,
    stats,
  };
}

// Build LUT eagerly once at module load so SPRINT_LENGTH_M, boundaries & tunnel ranges are exact constants
const SPLINE_LUT: RioSplineLUT = buildRioSplineLUT();

export const RIO_SECTOR_BOUNDARIES: RioSectorBoundaries = SPLINE_LUT.boundaries;
export const RIO_SPRINT_MIN_S = SPLINE_LUT.minS;
export const SPRINT_LENGTH_M = SPLINE_LUT.finishS;
export const RIO_SPRINT_FINISH_S = SPLINE_LUT.finishS;
export const RIO_SPRINT_MAX_S = SPLINE_LUT.maxS;
export const RIO_SPRINT_TOTAL_LENGTH_M = SPLINE_LUT.totalLengthM;
export const RIO_SPLINE_LENGTH_METERS = SPLINE_LUT.finishS;
export const RIO_SPLINE_LUT_COUNT = SPLINE_LUT.count;
export const RIO_OPEN_RIGHT_CLIFF_RANGE: readonly [number, number] = [
  RIO_SECTOR_BOUNDARIES.niemeyerMiranteStart,
  RIO_SECTOR_BOUNDARIES.saoConradoMioloStart,
];
export const RIO_SPLINE_TUNNEL_RANGES: readonly [RioTunnelRange, RioTunnelRange] = SPLINE_LUT.tunnels;

export function clampRioSprintS(s: number): number {
  if (!Number.isFinite(s)) return 0;
  return clamp(s, RIO_SPRINT_MIN_S, RIO_SPRINT_MAX_S);
}

/**
 * Resolves the exact real geodesic Sprint sector from auto-derived arc-length boundaries.
 */
export function getTrackSector(s: number): RioTrackSector {
  const b = RIO_SECTOR_BOUNDARIES;
  if (s < b.niemeyerMiranteStart) return 'orla_ipanema_leblon';
  if (s < b.niemeyerVidigalStart) return 'niemeyer_mirante';
  if (s < b.niemeyerPedreiraStart) return 'niemeyer_vidigal';
  if (s < b.saoConradoMioloStart) return 'niemeyer_pedreira';
  if (s < b.saoConradoOrlaStart) return 'sao_conrado_miolo';
  if (s < b.joaAcessoStart) return 'sao_conrado_orla';
  if (s < b.joaTunelScStart) return 'joa_acesso';
  if (s < b.joaElevadoStart) return 'joa_tunel_sc';
  if (s < b.joaTunelJoaStart) return 'joa_elevado';
  if (s < b.joaPonteStart) return 'joa_tunel_joa';
  if (s < b.barraChegadaStart) return 'joa_ponte';
  return 'barra_chegada';
}

export function getTrackSectorLabel(sector: RioTrackSector): string {
  switch (sector) {
    case 'orla_ipanema_leblon':
      return 'IPANEMA · LEBLON';
    case 'niemeyer_mirante':
      return 'MIRANTE DO LEBLON';
    case 'niemeyer_vidigal':
      return 'NIEMEYER · VIDIGAL';
    case 'niemeyer_pedreira':
      return 'NIEMEYER · PEDREIRA';
    case 'sao_conrado_miolo':
      return 'SÃO CONRADO · GÁVEA';
    case 'sao_conrado_orla':
      return 'ORLA SÃO CONRADO';
    case 'joa_acesso':
      return 'ACESSO JOATINGA';
    case 'joa_tunel_sc':
      return 'TÚNEL SÃO CONRADO';
    case 'joa_elevado':
      return 'ELEVADO DAS BANDEIRAS';
    case 'joa_tunel_joa':
      return 'TÚNEL DO JOÁ';
    case 'joa_ponte':
      return 'PONTE DA JOATINGA';
    case 'barra_chegada':
      return 'BARRA DA TIJUCA';
  }
}

/**
 * Continuous variable carriageway half-width roadHalfWidth(s) in meters (smoothstep 45–65 m transitions).
 * Consumed directly by terrain extrusion, asphalt/curb/barrier meshes, and lateral collision in engine.ts.
 */
export function getRoadHalfWidth(s: number): number {
  return computeRoadHalfWidthFromBoundaries(clampRioSprintS(s), RIO_SECTOR_BOUNDARIES);
}

/**
 * Physical barrier half-width wallHalfW(s) derived directly from getRoadHalfWidth(s).
 */
export function getWallHalfWidth(s: number): number {
  const m = clampRioSprintS(s);
  return computeWallHalfWidthFromBoundaries(m, getRoadHalfWidth(m), RIO_SECTOR_BOUNDARIES);
}

/**
 * Arc-length coordinate strictly before curve C1 begins turning (Praça Atahualpa / end of Leblon).
 */
export function getOrlaC1EntryS(): number {
  return RIO_SECTOR_BOUNDARIES.c1AtahualpaS - 45.0;
}

/**
 * Returns true when arc-length s falls inside one of the 14.0 m cross-street & median openings
 * repeated every 129.0 m along Av. Vieira Souto / Av. Delfim Moreira.
 */
export function isInOrlaMedianOpening(s: number): boolean {
  const sC1Entry = RIO_SECTOR_BOUNDARIES.c1AtahualpaS - 45.0;
  if (s < RIO_SPRINT_MIN_S || s > sC1Entry - 165.0) return false;
  const phase =
    (((s + ORLA_OPENING_PHASE_OFFSET_M) % ORLA_CROSS_STREET_PERIOD_M) + ORLA_CROSS_STREET_PERIOD_M) %
    ORLA_CROSS_STREET_PERIOD_M;
  return phase >= ORLA_CROSS_STREET_BLOCK_M;
}

/**
 * Zero-allocation asymmetric lateral carriageway bounds at arc-length s.
 * In 'orla_ipanema_leblon' (Av. Vieira Souto / Av. Delfim Moreira), unlocks BOTH carriageways:
 *   - Right main carriageway: d ∈ [-5.25, +5.25] (funnels smoothly over last 110 m to +3.40)
 *   - Segmented central median: d ∈ [-7.85, -5.25] (hasMedian = true until sC1Entry - 165 m)
 *   - Left beach carriageway: d ∈ [-16.35, -7.85] (funnels smoothly over last 140 m to -3.40)
 */
export function getRoadLateralBoundsInto(out: RioRoadLateralBounds, s: number): void {
  const m = clampRioSprintS(s);
  computeOrlaLateralBoundsFromBoundaries(m, getRoadHalfWidth(m), RIO_SECTOR_BOUNDARIES, out);
}

/**
 * Asymmetric lateral carriageway bounds at arc-length s.
 */
export function getRoadLateralBounds(s: number): RioRoadLateralBounds {
  const out: RioRoadLateralBounds = {
    left: -5.25,
    right: 5.25,
    hasMedian: false,
    medianLeft: 0,
    medianRight: 0,
  };
  getRoadLateralBoundsInto(out, s);
  return out;
}

export function getRioJointBumpMeters(s: number): number {
  const m = clampRioSprintS(s);
  const b = RIO_SECTOR_BOUNDARIES;
  const inElevated =
    (m >= b.joaElevadoStart && m <= b.joaTunelJoaStart) ||
    (m >= b.joaPonteStart && m <= b.barraChegadaStart);
  if (!inElevated) return 0;
  const local = (((m - b.joaElevadoStart) % 32) + 32) % 32;
  const dist = Math.min(local, 32 - local);
  if (dist > 0.55) return 0;
  return 0.012 * (1 - smoothstep(0, 0.55, dist));
}

export function getRioSplineStats(): RioSplineStats {
  return SPLINE_LUT.stats;
}

export function createRioSplineFrame(): RioSplineFrame {
  return {
    s: 0,
    posX: SPLINE_LUT.stats.startX,
    posY: SPLINE_LUT.stats.startY,
    posZ: SPLINE_LUT.stats.startZ,
    tangentX: -1,
    tangentY: 0,
    tangentZ: 0,
    rightX: 0,
    rightY: 0,
    rightZ: -1,
    upX: 0,
    upY: 1,
    upZ: 0,
    curvature: 0,
    slopeGrade: 0,
    bankRad: 0,
    halfRoadW: 5.0,
    medianHalfW: 0,
    curbOuterW: 5.75,
    wallHalfW: 6.25,
    sectorId: 1,
    openRightCliff: false,
  };
}

export function createRioSurfaceSample(): RioSurfaceSample {
  return {
    s: 0,
    lateralOffsetM: 0,
    worldX: SPLINE_LUT.stats.startX,
    worldY: SPLINE_LUT.stats.startY,
    worldZ: SPLINE_LUT.stats.startZ,
    halfRoadW: 5.0,
    curbOuterW: 5.75,
    wallHalfW: 6.25,
    surfaceKind: 'asphalt',
    gripMult: 1.0,
    rollingDragMult: 1.0,
    dragDecelMps2: 0.0,
    bumpAmpM: 0.0,
    bumpFreqHz: 0,
    jointBumpM: 0.0,
    offroad: false,
    onCurb: false,
    curbStepM: 0.0,
    curbElevationM: 0.0,
  };
}

export function createRioSplineProjection(): RioSplineProjection {
  return {
    s: 0,
    lateralOffsetM: 0,
    distanceSq: 0,
    frame: createRioSplineFrame(),
    surface: createRioSurfaceSample(),
  };
}

export function createRioTrackProjection(): RioTrackProjection {
  return createRioSplineProjection();
}

export function getRioCheckpointIndex(s: number): number {
  const clamped = clamp(s, 0, SPRINT_LENGTH_M);
  const idx = Math.floor((clamped / SPRINT_LENGTH_M) * RIO_CHECKPOINT_COUNT);
  return Math.min(RIO_CHECKPOINT_COUNT - 1, Math.max(0, idx));
}

export function getRioSplineGeometrySummary(): RioSplineStats & {
  lutCount: number;
  totalArcLength3dM: number;
  signedAreaXZ: number;
} {
  const stats = getRioSplineStats();
  return {
    ...stats,
    lutCount: stats.sampleCount,
    totalArcLength3dM: stats.totalLengthMeters,
    signedAreaXZ: 0,
  };
}

/**
 * Samples the geodesic Sprint spline at s ∈ [RIO_SPRINT_MIN_S, RIO_SPRINT_MAX_S] (zero allocations, zero wrap).
 */
export function sampleRioSplineInto(out: RioSplineFrame, s: number): void {
  const lut = SPLINE_LUT;
  const m = clampRioSprintS(s);
  const fIdx = (m - lut.minS) / lut.stepM;
  const i0 = Math.min(lut.count - 2, Math.max(0, Math.floor(fIdx)));
  const i1 = i0 + 1;
  const t = clamp01(fIdx - i0);
  const omt = 1 - t;

  out.s = m;
  out.posX = lut.posX[i0] * omt + lut.posX[i1] * t;
  out.posY = lut.posY[i0] * omt + lut.posY[i1] * t;
  out.posZ = lut.posZ[i0] * omt + lut.posZ[i1] * t;

  let tx = lut.tanX[i0] * omt + lut.tanX[i1] * t;
  let ty = lut.tanY[i0] * omt + lut.tanY[i1] * t;
  let tz = lut.tanZ[i0] * omt + lut.tanZ[i1] * t;
  const tLen = Math.max(1e-9, Math.hypot(tx, ty, tz));
  tx /= tLen;
  ty /= tLen;
  tz /= tLen;
  out.tangentX = tx;
  out.tangentY = ty;
  out.tangentZ = tz;

  const hLen = Math.max(1e-9, Math.hypot(tx, tz));
  const frx = -tz / hLen;
  const frz = tx / hLen;
  let bux = -frz * ty;
  let buy = frz * tx - frx * tz;
  let buz = frx * ty;
  const bLen = Math.max(1e-9, Math.hypot(bux, buy, buz));
  bux /= bLen;
  buy /= bLen;
  buz /= bLen;

  const bank = lut.bankRad[i0] * omt + lut.bankRad[i1] * t;
  const cb = Math.cos(bank);
  const sb = Math.sin(bank);
  out.rightX = frx * cb + bux * sb;
  out.rightY = buy * sb;
  out.rightZ = frz * cb + buz * sb;
  out.upX = bux * cb - frx * sb;
  out.upY = buy * cb;
  out.upZ = buz * cb - frz * sb;

  out.curvature = lut.curvature[i0] * omt + lut.curvature[i1] * t;
  out.slopeGrade = lut.slopeGrade[i0] * omt + lut.slopeGrade[i1] * t;
  out.bankRad = bank;

  const hw = lut.halfRoadW[i0] * omt + lut.halfRoadW[i1] * t;
  out.halfRoadW = hw;
  out.medianHalfW = 0;
  out.curbOuterW = hw + RIO_CURB_WIDTH_M;
  out.wallHalfW = lut.wallHalfW[i0] * omt + lut.wallHalfW[i1] * t;

  const b = lut.boundaries;
  if (m < b.niemeyerMiranteStart) {
    out.sectorId = 1;
  } else if (m < b.joaAcessoStart) {
    out.sectorId = 2;
  } else {
    out.sectorId = 3;
  }
  out.openRightCliff =
    m >= b.niemeyerMiranteStart && m <= b.saoConradoMioloStart;
}

const SURFACE_FRAME_SCRATCH: RioSplineFrame = createRioSplineFrame();
const SURFACE_BOUNDS_SCRATCH: RioRoadLateralBounds = {
  left: -5.25,
  right: 5.25,
  hasMedian: false,
  medianLeft: 0,
  medianRight: 0,
};

export function sampleRioSurfaceAtInto(
  out: RioSurfaceSample,
  s: number,
  lateralOffsetM: number
): void {
  sampleRioSplineInto(SURFACE_FRAME_SCRATCH, s);
  const f = SURFACE_FRAME_SCRATCH;
  const sector = getTrackSector(f.s);
  getRoadLateralBoundsInto(SURFACE_BOUNDS_SCRATCH, f.s);
  const bnd = SURFACE_BOUNDS_SCRATCH;

  let kind: RioSurfaceKind = 'asphalt';
  let curbElevationM = 0;

  const inOrlaElevationZone = f.s >= -240.0 && f.s <= 2000.0;
  const inCanalOpenGap = f.s >= 1028.07 && f.s <= 1050.07;

  if (inOrlaElevationZone) {
    if (
      !inCanalOpenGap &&
      bnd.hasMedian &&
      lateralOffsetM >= -8.05 &&
      lateralOffsetM <= -5.25 &&
      !isInOrlaMedianOpening(f.s)
    ) {
      kind = 'curb';
      curbElevationM = 0.165;
    } else if (lateralOffsetM >= -5.25 && lateralOffsetM <= 5.25) {
      kind = 'asphalt';
      curbElevationM = 0.0;
    } else if (lateralOffsetM >= -16.35 && lateralOffsetM < -8.05) {
      kind = 'asphalt';
      curbElevationM = 0.0;
    } else if (lateralOffsetM >= -8.05 && lateralOffsetM < -5.25) {
      // Cross-street opening or Canal bridge deck across median span: flat asphalt
      kind = 'asphalt';
      curbElevationM = 0.0;
    } else if (lateralOffsetM >= -16.60 && lateralOffsetM < -16.35) {
      kind = 'curb';
      curbElevationM = 0.168;
    } else if (lateralOffsetM >= -19.30 && lateralOffsetM < -16.60) {
      kind = 'bike_lane';
      curbElevationM = 0.168;
    } else if (lateralOffsetM >= -25.80 && lateralOffsetM < -19.30) {
      kind = 'promenade';
      curbElevationM = 0.140;
    } else if (lateralOffsetM > 5.25 && lateralOffsetM <= 5.50) {
      kind = 'curb';
      curbElevationM = 0.160;
    } else if (lateralOffsetM > 5.50 && lateralOffsetM <= 10.25) {
      kind = 'promenade';
      curbElevationM = 0.160;
    } else if (lateralOffsetM < -25.80) {
      kind = 'promenade';
      curbElevationM = 0.140;
    } else {
      kind = 'promenade';
      curbElevationM = 0.160;
    }
  } else if (lateralOffsetM >= bnd.left && lateralOffsetM <= bnd.right) {
    if (
      bnd.hasMedian &&
      lateralOffsetM >= bnd.medianLeft &&
      lateralOffsetM <= bnd.medianRight &&
      !isInOrlaMedianOpening(f.s)
    ) {
      kind = 'curb';
      curbElevationM = RIO_CURB_STEP_HEIGHT_M;
    } else {
      kind = 'asphalt';
    }
  } else if (
    lateralOffsetM >= bnd.left - RIO_CURB_WIDTH_M &&
    lateralOffsetM <= bnd.right + RIO_CURB_WIDTH_M
  ) {
    kind = 'curb';
    curbElevationM = RIO_CURB_STEP_HEIGHT_M;
  } else {
    if (
      sector === 'orla_ipanema_leblon' ||
      sector === 'sao_conrado_orla' ||
      sector === 'barra_chegada'
    ) {
      if (lateralOffsetM < 0) {
        const distOut = Math.abs(lateralOffsetM - (bnd.left - RIO_CURB_WIDTH_M));
        kind = distOut <= 2.7 ? 'bike_lane' : 'promenade';
      } else {
        kind = 'promenade';
      }
    } else if (sector === 'sao_conrado_miolo') {
      kind = 'promenade';
    } else if (
      sector === 'niemeyer_mirante' ||
      sector === 'niemeyer_vidigal' ||
      sector === 'niemeyer_pedreira'
    ) {
      kind = 'dirt';
    } else {
      kind = 'curb';
      curbElevationM = RIO_CURB_STEP_HEIGHT_M;
    }
  }

  const props = RIO_SURFACE_PHYSICS[kind];
  const jointBumpM = getRioJointBumpMeters(f.s);
  out.s = f.s;
  out.lateralOffsetM = lateralOffsetM;
  out.worldX = f.posX + f.rightX * lateralOffsetM;
  out.worldY = f.posY + f.rightY * lateralOffsetM + curbElevationM;
  out.worldZ = f.posZ + f.rightZ * lateralOffsetM;
  out.halfRoadW = f.halfRoadW;
  out.curbOuterW = f.curbOuterW;
  out.wallHalfW = f.wallHalfW;
  out.surfaceKind = kind;
  out.gripMult = props.gripMult;
  out.rollingDragMult = props.rollingDragMult;
  out.dragDecelMps2 = props.dragDecelMps2;
  out.bumpAmpM = props.bumpAmpM;
  out.bumpFreqHz = props.bumpFreqHz;
  out.jointBumpM = jointBumpM;
  out.offroad = props.offroad;
  out.onCurb = kind === 'curb';
  out.curbStepM = curbElevationM;
  out.curbElevationM = curbElevationM;
}

/**
 * S3-V3 Deterministic Carioca sunken CEDAE/Light manhole covers along Ipanema/Leblon Orla.
 * Shared single source of truth for rioWorld3d.ts (visual InstancedMesh) and engine.ts (tactile jolt).
 * Strictly skips Canal do Jardim de Alah (s ∈ [1000, 1080 m]), 30 main carriageway + 14 beach carriageway = 44 covers.
 */
export interface RioOrlaManhole {
  readonly s: number;
  readonly d: number;
  readonly radius: number;
}

function buildRioOrlaManholes(): readonly RioOrlaManhole[] {
  // 30 main-carriageway manholes: irregular realistic spacing + cross-street approaches (sCross ± 6 m),
  // alternating between right lane (+2.85..+3.85 m) and center lane (-0.60..+0.90 m).
  const mainSpecs: readonly [number, number][] = [
    [46, 3.25],
    [91, 0.45],   // near sCross=97 - 6
    [144, 3.65],
    [186, -0.35],
    [232, 3.10],  // near sCross=226 + 6
    [289, 0.72],
    [349, 3.55],  // near sCross=355 - 6
    [398, -0.52],
    [445, 3.05],
    [490, 0.28],  // near sCross=484 + 6
    [551, 3.78],
    [607, -0.18], // near sCross=613 - 6
    [664, 3.32],
    [708, 0.84],
    [748, 2.95],  // near sCross=742 + 6
    [806, -0.44],
    [865, 3.60],  // near sCross=871 - 6
    [928, 0.55],
    [982, 3.18],
    // Strictly skip Canal do Jardim de Alah [1000, 1080 m]
    [1094, 3.42],
    [1135, -0.25], // near sCross=1129 + 6
    [1196, 3.75],
    [1252, 0.62],  // near sCross=1258 - 6
    [1310, 2.92],
    [1393, -0.58], // near sCross=1387 + 6
    [1454, 3.50],
    [1510, 0.18],  // near sCross=1516 - 6
    [1651, 3.68],  // near sCross=1645 + 6
    [1768, -0.12], // near sCross=1774 - 6
    [1909, 3.15],  // near sCross=1903 + 6
  ];

  // 14 beach-carriageway manholes: d ∈ [-14.20, -10.20 m], irregular spacing, skipping [1000, 1080 m]
  const beachSpecs: readonly [number, number][] = [
    [68, -11.40],
    [162, -13.65],
    [264, -10.55],
    [374, -12.90],
    [518, -11.15],
    [638, -13.95],
    [782, -10.80],
    [902, -12.45],
    // Strictly skip Canal do Jardim de Alah [1000, 1080 m]
    [1164, -13.20],
    [1284, -10.65],
    [1424, -12.75],
    [1578, -11.30],
    [1712, -13.85],
    [1846, -10.95],
  ];

  const list: RioOrlaManhole[] = [];
  for (let i = 0; i < mainSpecs.length; i++) {
    const [s, d] = mainSpecs[i];
    if (s >= 1000 && s <= 1080) continue;
    list.push({ s, d, radius: 0.50 });
  }
  for (let i = 0; i < beachSpecs.length; i++) {
    const [s, d] = beachSpecs[i];
    if (s >= 1000 && s <= 1080) continue;
    list.push({ s, d, radius: 0.50 });
  }
  list.sort((a, b) => a.s - b.s);
  return list;
}

export const RIO_ORLA_MANHOLES: readonly RioOrlaManhole[] = buildRioOrlaManholes();

/**
 * Projects any world XZ point onto the open geodesic Sprint spline (clamped, zero wrap).
 */
export function projectWorldPointToRioSplineInto(
  out: RioSplineProjection,
  worldX: number,
  worldZ: number,
  hintS?: number
): void {
  const lut = SPLINE_LUT;
  const count = lut.count;
  const stepM = lut.stepM;

  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintS !== undefined && Number.isFinite(hintS)) {
    const clampedHint = clampRioSprintS(hintS);
    const centerIdx = Math.min(
      count - 1,
      Math.max(0, Math.round((clampedHint - lut.minS) / stepM))
    );
    const radius = 90; // ±180 m local search window
    const lo = Math.max(0, centerIdx - radius);
    const hi = Math.min(count - 1, centerIdx + radius);
    for (let idx = lo; idx <= hi; idx++) {
      const dx = worldX - lut.posX[idx];
      const dz = worldZ - lut.posZ[idx];
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = idx;
      }
    }
  }

  // Global coarse fallback if far from hint or no hint provided
  if (bestDistSq > 140 * 140) {
    bestDistSq = Infinity;
    for (let idx = 0; idx < count; idx += 8) {
      const dx = worldX - lut.posX[idx];
      const dz = worldZ - lut.posZ[idx];
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = idx;
      }
    }
    const lo = Math.max(0, bestIdx - 10);
    const hi = Math.min(count - 1, bestIdx + 10);
    for (let idx = lo; idx <= hi; idx++) {
      const dx = worldX - lut.posX[idx];
      const dz = worldZ - lut.posZ[idx];
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = idx;
      }
    }
  }

  const im = Math.max(0, bestIdx - 1);
  const ip = Math.min(count - 1, bestIdx + 1);

  const projectOnEdge = (a: number, b: number): { s: number; dSq: number } => {
    if (a === b) {
      const dx = worldX - lut.posX[a];
      const dz = worldZ - lut.posZ[a];
      return { s: lut.minS + a * stepM, dSq: dx * dx + dz * dz };
    }
    const ax = lut.posX[a];
    const az = lut.posZ[a];
    const vx = lut.posX[b] - ax;
    const vz = lut.posZ[b] - az;
    const lenSq = Math.max(1e-9, vx * vx + vz * vz);
    const t = clamp01(((worldX - ax) * vx + (worldZ - az) * vz) / lenSq);
    const px = ax + vx * t;
    const pz = az + vz * t;
    const dx = worldX - px;
    const dz = worldZ - pz;
    return {
      s: lut.minS + (a + (b - a) * t) * stepM,
      dSq: dx * dx + dz * dz,
    };
  };

  const prevProj = projectOnEdge(im, bestIdx);
  const nextProj = projectOnEdge(bestIdx, ip);
  let sEst = prevProj.dSq < nextProj.dSq ? prevProj.s : nextProj.s;

  // 3 Newton-Raphson iterations along horizontal tangent (clamped, zero wrap)
  for (let iter = 0; iter < 3; iter++) {
    sampleRioSplineInto(out.frame, sEst);
    const f = out.frame;
    const dx = worldX - f.posX;
    const dz = worldZ - f.posZ;
    const hLen = Math.max(1e-9, Math.hypot(f.tangentX, f.tangentZ));
    const htx = f.tangentX / hLen;
    const htz = f.tangentZ / hLen;
    const ds = dx * htx + dz * htz;
    const nextS = clampRioSprintS(sEst + ds);
    if (Math.abs(nextS - sEst) < 1e-4) {
      sEst = nextS;
      break;
    }
    sEst = nextS;
  }

  sampleRioSplineInto(out.frame, sEst);
  const f = out.frame;
  const dx = worldX - f.posX;
  const dz = worldZ - f.posZ;
  const hLen = Math.max(1e-9, Math.hypot(f.tangentX, f.tangentZ));
  const frx = -f.tangentZ / hLen;
  const frz = f.tangentX / hLen;
  const lat = dx * frx + dz * frz;

  out.s = f.s;
  out.lateralOffsetM = lat;
  out.distanceSq = dx * dx + dz * dz;
  sampleRioSurfaceAtInto(out.surface, f.s, lat);
}

// ----------------------------------------------------------------------------
// 3. OPEN SPRINT PROGRESS TRACKING (ZERO MODULAR WRAP)
// ----------------------------------------------------------------------------

export function createRioLapProgressState(initialS = 0): RioLapProgressState {
  const clamped = clampRioSprintS(initialS);
  return {
    lastS: clamped,
    signedLapMeters: clamped,
    totalProgressMeters: Math.max(0, clamped),
    completedLaps: clamped >= SPRINT_LENGTH_M ? 1 : 0,
    wrongWay: false,
  };
}

export function resetRioLapProgressState(state: RioLapProgressState, initialS = 0): void {
  const clamped = clampRioSprintS(initialS);
  state.lastS = clamped;
  state.signedLapMeters = clamped;
  state.totalProgressMeters = Math.max(0, clamped);
  state.completedLaps = clamped >= SPRINT_LENGTH_M ? 1 : 0;
  state.wrongWay = false;
}

/**
 * Advances linear Sprint progress along s ∈ [RIO_SPRINT_MIN_S, RIO_SPRINT_MAX_S] (zero modular wrap).
 * Returns true on the exact frame the car crosses SPRINT_LENGTH_M in Barra da Tijuca.
 */
export function advanceRioLapProgress(state: RioLapProgressState, nextS: number): boolean {
  const clampedS = clampRioSprintS(nextS);
  const delta = clampedS - state.lastS;
  state.lastS = clampedS;
  state.signedLapMeters = clampedS;
  state.totalProgressMeters = Math.max(0, clampedS);
  state.wrongWay = delta < -0.25;

  if (state.completedLaps === 0 && clampedS >= SPRINT_LENGTH_M) {
    state.completedLaps = 1;
    return true;
  }
  return false;
}
