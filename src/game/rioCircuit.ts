import type { AnyTrackId } from './types';
import type {
  CurveSegmentKind,
  CurveSignMarker,
  TrackCurveSample,
  TrackCurveSegment,
  UpcomingCurveInfo,
} from './trackProfiles';

export const RIO_CIRCUIT_ID = 'rio_de_janeiro' as const;
export const RIO_LAP_LENGTH_METERS = 7500;
export const RIO_TOTAL_LAPS = 5;
export const RIO_TOTAL_RACE_METERS = RIO_LAP_LENGTH_METERS * RIO_TOTAL_LAPS; // 37,500 m

/**
 * Exact 1:1 lateral conversion between 2D physics road pixels and 3D metric road width:
 * - Sector 1 (14 m): half-width = 7.0 m  -> 71.75 px
 * - Sector 2 (11 m): half-width = 5.5 m  -> 56.375 px
 * - Sector 3 (16 m): half-width = 8.0 m  -> 82.00 px
 * All three fit cleanly inside engine safe half-width limits [54, 82] px.
 */
export const RIO_METERS_PER_PX = 16 / 164;
export const RIO_PX_PER_METER = 164 / 16;

export const RIO_SECTOR_1_END = 2600; // 0.00 -> 0.3467 (Zona Sul)
export const RIO_SECTOR_2_END = 5250; // 0.3467 -> 0.7000 (Floresta da Tijuca)
export const RIO_MIRANTE_START = 3820;
export const RIO_MIRANTE_END = 4220;

export type RioSectorId = 1 | 2 | 3;

export interface RioSectorSample {
  sectorId: RioSectorId;
  sectorName: 'ZONA SUL' | 'FLORESTA DA TIJUCA' | 'BARRA DA TIJUCA';
  lapMeters: number;
  lapProgress: number;
  w1: number; // Zona Sul blend weight 0..1
  w2: number; // Floresta da Tijuca blend weight 0..1
  w3: number; // Barra da Tijuca blend weight 0..1
  roadWidthMeters: number;
  miranteFactor: number; // 0..1 panoramic cliff opening in Floresta da Tijuca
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

export function wrapRioLapMeters(distanceMeters: number): number {
  if (!Number.isFinite(distanceMeters)) return 0;
  const m = distanceMeters % RIO_LAP_LENGTH_METERS;
  return m < 0 ? m + RIO_LAP_LENGTH_METERS : m;
}

/**
 * Computes C1 smooth sector blend weights (w1 + w2 + w3 === 1), dynamic road width
 * (14m Zona Sul -> 11m Floresta da Tijuca -> 16m Barra da Tijuca), and Mirante opening.
 */
export function sampleRioSectorInto(out: RioSectorSample, distanceMeters: number): void {
  const m = wrapRioLapMeters(distanceMeters);
  out.lapMeters = m;
  out.lapProgress = m / RIO_LAP_LENGTH_METERS;

  // Transition widths (meters) between sectors (including seamless wrap 7500 -> 0)
  const t12 = smoothstep(RIO_SECTOR_1_END - 130, RIO_SECTOR_1_END + 130, m);
  const t23 = smoothstep(RIO_SECTOR_2_END - 140, RIO_SECTOR_2_END + 140, m);
  // Seamless wrap transition from Barra (S3) back into Zona Sul (S1) across 7360..7500 & 0..140
  let wrap31 = 0;
  if (m > RIO_LAP_LENGTH_METERS - 140) {
    wrap31 = smoothstep(RIO_LAP_LENGTH_METERS - 140, RIO_LAP_LENGTH_METERS + 140, m);
  } else if (m < 140) {
    wrap31 = smoothstep(-140, 140, m);
  } else {
    wrap31 = 1;
  }

  let w1: number;
  let w2: number;
  let w3: number;

  if (m < 140) {
    // Blending from S3 (Barra) into S1 (Zona Sul) after start/finish
    w1 = wrap31;
    w2 = 0;
    w3 = 1 - wrap31;
  } else if (m > RIO_LAP_LENGTH_METERS - 140) {
    // Blending from S3 (Barra) toward S1 (Zona Sul) approaching start/finish
    w1 = wrap31;
    w2 = 0;
    w3 = 1 - wrap31;
  } else {
    w1 = 1 - t12;
    w2 = t12 * (1 - t23);
    w3 = t23;
  }

  const sum = Math.max(1e-6, w1 + w2 + w3);
  w1 /= sum;
  w2 /= sum;
  w3 /= sum;

  out.w1 = w1;
  out.w2 = w2;
  out.w3 = w3;

  if (m < RIO_SECTOR_1_END) {
    out.sectorId = 1;
    out.sectorName = 'ZONA SUL';
  } else if (m < RIO_SECTOR_2_END) {
    out.sectorId = 2;
    out.sectorName = 'FLORESTA DA TIJUCA';
  } else {
    out.sectorId = 3;
    out.sectorName = 'BARRA DA TIJUCA';
  }

  // Exact target widths: 14m (S1), 11m (S2), 16m (S3)
  out.roadWidthMeters = w1 * 14.0 + w2 * 11.0 + w3 * 16.0;

  // Panoramic Mirante lookout in Floresta da Tijuca (~3,820m -> 4,220m)
  const mirIn = smoothstep(RIO_MIRANTE_START - 60, RIO_MIRANTE_START + 55, m);
  const mirOut = 1 - smoothstep(RIO_MIRANTE_END - 55, RIO_MIRANTE_END + 60, m);
  out.miranteFactor = clamp01(mirIn * mirOut);
}

const RIO_SECTOR_WIDTH_SCRATCH: RioSectorSample = {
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

export function getRioRoadWidthMeters(distanceMeters: number): number {
  sampleRioSectorInto(RIO_SECTOR_WIDTH_SCRATCH, distanceMeters);
  return RIO_SECTOR_WIDTH_SCRATCH.roadWidthMeters;
}

// ============================================================================
// DETERMINISTIC 7,500 m RIO DE JANEIRO CURVATURE LAYOUT (3 DISTINCT SECTORS)
// ============================================================================

const RIO_CURVE_SEGMENTS: readonly TrackCurveSegment[] = [
  // -------------------- SETOR 1: ZONA SUL (0 m -> 2,600 m | 14m largura) --------------------
  // Reta de largada na Orla de Copacabana
  { startMeters: 0, endMeters: 260, kind: 'straight', direction: 0, peakCurvature: 0, severity: 0, transitionMeters: 60 },
  // Curva aberta rápida do Posto 6 / Arpoador (direita)
  { startMeters: 260, endMeters: 860, kind: 'long_high', direction: 1, peakCurvature: 0.52, severity: 1, transitionMeters: 185 },
  // Reta curta da Av. Vieira Souto (Ipanema)
  { startMeters: 860, endMeters: 1120, kind: 'straight', direction: 0, peakCurvature: 0, severity: 0, transitionMeters: 50 },
  // Curva aberta longa do Leblon (esquerda)
  { startMeters: 1120, endMeters: 1740, kind: 'long_high', direction: -1, peakCurvature: -0.60, severity: 1, transitionMeters: 195 },
  // Transição rápida da Niemeyer (direita moderada de alta velocidade)
  { startMeters: 1740, endMeters: 2240, kind: 'medium', direction: 1, peakCurvature: 0.78, severity: 2, transitionMeters: 165 },
  // Curta aproximação à entrada da Floresta da Tijuca
  { startMeters: 2240, endMeters: 2600, kind: 'straight', direction: 0, peakCurvature: 0, severity: 0, transitionMeters: 60 },

  // -------------------- SETOR 2: FLORESTA DA TIJUCA (2,600 m -> 5,250 m | 11m largura) --------------------
  // Subida sinuosa fechada 1 (esquerda técnica)
  { startMeters: 2600, endMeters: 3040, kind: 'tight', direction: -1, peakCurvature: -1.36, severity: 3, transitionMeters: 130 },
  // S-bend encadeado na mata (direita -> esquerda)
  { startMeters: 3040, endMeters: 3440, kind: 'chicane', direction: 1, peakCurvature: 1.44, severity: 3, transitionMeters: 120 },
  { startMeters: 3440, endMeters: 3820, kind: 'chicane', direction: -1, peakCurvature: -1.38, severity: 3, transitionMeters: 120, isChicaneSecondHalf: true },
  // Curva panorâmica do Mirante Vista Chinesa (direita aberta para o mar e Dois Irmãos)
  { startMeters: 3820, endMeters: 4240, kind: 'medium', direction: 1, peakCurvature: 1.06, severity: 2, transitionMeters: 135 },
  // Descida técnica da serra — sequência rápida esquerda -> direita -> esquerda
  { startMeters: 4240, endMeters: 4600, kind: 'tight', direction: -1, peakCurvature: -1.48, severity: 3, transitionMeters: 115 },
  { startMeters: 4600, endMeters: 4940, kind: 'chicane', direction: 1, peakCurvature: 1.40, severity: 3, transitionMeters: 110 },
  { startMeters: 4940, endMeters: 5250, kind: 'medium', direction: -1, peakCurvature: -0.98, severity: 2, transitionMeters: 105, isChicaneSecondHalf: true },

  // -------------------- SETOR 3: BARRA DA TIJUCA (5,250 m -> 7,500 m | 16m largura) --------------------
  // Retão de velocidade máxima (350 km/h) paralelo à ciclovia vermelha e orla da Barra
  { startMeters: 5250, endMeters: 6360, kind: 'straight', direction: 0, peakCurvature: 0, severity: 0, transitionMeters: 70 },
  // 1 Chicane rápida de alta velocidade (direita -> esquerda)
  { startMeters: 6360, endMeters: 6600, kind: 'chicane', direction: 1, peakCurvature: 0.96, severity: 2, transitionMeters: 95 },
  { startMeters: 6600, endMeters: 6840, kind: 'chicane', direction: -1, peakCurvature: -0.94, severity: 2, transitionMeters: 95, isChicaneSecondHalf: true },
  // Reta final flat-out até a linha de chegada / pórtico (350 km/h)
  { startMeters: 6840, endMeters: RIO_LAP_LENGTH_METERS, kind: 'straight', direction: 0, peakCurvature: 0, severity: 0, transitionMeters: 60 },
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
    const offsets = sev === 1 ? [200, 115] : [210, 140, 75];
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
    let delta = seg.startMeters - m;
    if (delta < -RIO_LAP_LENGTH_METERS * 0.5) delta += RIO_LAP_LENGTH_METERS;
    else if (delta > RIO_LAP_LENGTH_METERS * 0.5) delta -= RIO_LAP_LENGTH_METERS;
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
// REAL ELEVATION & EXACT DERIVATIVE SLOPE (FLORESTA DA TIJUCA CLIMBS & DESCENTS)
// ============================================================================

export const RIO_CREST_1_CENTER_M = 3520;
export const RIO_CREST_1_AMP_M = 7.8;
export const RIO_CREST_1_SIGMA_M = 44.0;

export const RIO_CREST_2_CENTER_M = 4680;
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

/**
 * Continuous periodic elevation profile y(s) in meters over [0, 7500):
 * - Sector 1 (Zona Sul, 0..2600m): sea-level promenade (~0m, subtle ±0.45m coastal undulation)
 * - Sector 2 (Floresta da Tijuca, 2600..5250m): pronounced mountain climb to ~+44m
 *   at the Vista Chinesa Mirante (~3920m) with 2 pronounced Rush-style jump crests
 *   (at 3520m climb transition & 4680m downhill transition to Barra) launching naturally
 *   for 1–2 seconds above 240 km/h.
 * - Sector 3 (Barra da Tijuca, 5250..7500m): flat seafront speedway (~0m).
 */
export function getRioElevationMeters(distanceMeters: number): number {
  const m = wrapRioLapMeters(distanceMeters);

  // Subtle coastal breathing in Zona Sul (fades to 0 at boundaries)
  const s1Env = smoothstep(140, 480, m) * (1 - smoothstep(2180, 2560, m));
  const coastalS1 = s1Env * (0.45 * Math.sin(((m - 140) / 2420) * Math.PI * 2));

  // Primary Tijuca mountain dome: rises 2560 -> 3920, holds high near Mirante, descends 4060 -> 5240
  const climbUp = smoothstep(2540, 3860, m);
  const dropDown = 1 - smoothstep(4040, 5250, m);
  const mountainEnvelope = climbUp * dropDown;
  const baseMountain = 42.0 * mountainEnvelope;

  // Secondary undulating mountain ridges inside Sector 2 for palpable climbs, crests, and dips
  const ridgeEnv = smoothstep(2680, 3020, m) * (1 - smoothstep(4860, 5200, m));
  const ridgeWave =
    ridgeEnv *
    (6.2 * Math.sin(((m - 2680) / 2520) * Math.PI * 3.0) +
      2.6 * Math.sin(((m - 2680) / 2520) * Math.PI * 6.0));

  // Two Rush N64 jump crests on Sector 2 (Floresta da Tijuca) climb/descent transitions
  const tijucaCrest1 = evalGaussianCrest(
    m,
    RIO_CREST_1_CENTER_M,
    RIO_CREST_1_AMP_M,
    RIO_CREST_1_SIGMA_M
  );
  const tijucaCrest2 = evalGaussianCrest(
    m,
    RIO_CREST_2_CENTER_M,
    RIO_CREST_2_AMP_M,
    RIO_CREST_2_SIGMA_M
  );

  // Gentle seafront undulation in Barra straight (very subtle so 350 km/h sprint feels planted)
  const s3Env = smoothstep(5400, 5750, m) * (1 - smoothstep(7050, 7380, m));
  const coastalS3 = s3Env * 0.28 * Math.sin(((m - 5400) / 1980) * Math.PI * 2);

  return coastalS1 + baseMountain + ridgeWave + tijucaCrest1 + tijucaCrest2 + coastalS3;
}

/**
 * Convenience road height accessor `getRoadHeight(x, z)` matching RushN64Physics signature.
 * `z` is longitudinal circuit distance in meters; `x` is lateral offset (currently flat camber).
 */
export function getRioRoadHeight(_x: number, z: number): number {
  return getRioElevationMeters(z);
}

/**
 * Exact analytical slope grade dy/ds (rise per horizontal meter) matching getRioElevationMeters.
 * Used for both road spine pitch and player car terrain pitch alignment (`Math.atan(grade)`).
 */
export function getRioSlopeGrade(distanceMeters: number): number {
  const m = wrapRioLapMeters(distanceMeters);

  // Derivative of coastalS1
  const a1 = smoothstep(140, 480, m);
  const da1 = smoothstepDeriv(140, 480, m);
  const b1 = 1 - smoothstep(2180, 2560, m);
  const db1 = -smoothstepDeriv(2180, 2560, m);
  const s1Env = a1 * b1;
  const ds1Env = da1 * b1 + a1 * db1;
  const k1 = (Math.PI * 2) / 2420;
  const w1 = 0.45 * Math.sin((m - 140) * k1);
  const dw1 = 0.45 * k1 * Math.cos((m - 140) * k1);
  const dCoastalS1 = ds1Env * w1 + s1Env * dw1;

  // Derivative of baseMountain
  const cu = smoothstep(2540, 3860, m);
  const dcu = smoothstepDeriv(2540, 3860, m);
  const dd = 1 - smoothstep(4040, 5250, m);
  const ddd = -smoothstepDeriv(4040, 5250, m);
  const dBaseMountain = 42.0 * (dcu * dd + cu * ddd);

  // Derivative of ridgeWave
  const ra = smoothstep(2680, 3020, m);
  const dra = smoothstepDeriv(2680, 3020, m);
  const rb = 1 - smoothstep(4860, 5200, m);
  const drb = -smoothstepDeriv(4860, 5200, m);
  const rEnv = ra * rb;
  const drEnv = dra * rb + ra * drb;
  const kr1 = (Math.PI * 3.0) / 2520;
  const kr2 = (Math.PI * 6.0) / 2520;
  const rw = 6.2 * Math.sin((m - 2680) * kr1) + 2.6 * Math.sin((m - 2680) * kr2);
  const drw = 6.2 * kr1 * Math.cos((m - 2680) * kr1) + 2.6 * kr2 * Math.cos((m - 2680) * kr2);
  const dRidge = drEnv * rw + rEnv * drw;

  // Exact analytical derivatives of the 2 Tijuca jump crests
  const dCrest1 = evalGaussianCrestDeriv(
    m,
    RIO_CREST_1_CENTER_M,
    RIO_CREST_1_AMP_M,
    RIO_CREST_1_SIGMA_M
  );
  const dCrest2 = evalGaussianCrestDeriv(
    m,
    RIO_CREST_2_CENTER_M,
    RIO_CREST_2_AMP_M,
    RIO_CREST_2_SIGMA_M
  );

  // Derivative of coastalS3
  const a3 = smoothstep(5400, 5750, m);
  const da3 = smoothstepDeriv(5400, 5750, m);
  const b3 = 1 - smoothstep(7050, 7380, m);
  const db3 = -smoothstepDeriv(7050, 7380, m);
  const s3Env = a3 * b3;
  const ds3Env = da3 * b3 + a3 * db3;
  const k3 = (Math.PI * 2) / 1980;
  const w3 = 0.28 * Math.sin((m - 5400) * k3);
  const dw3 = 0.28 * k3 * Math.cos((m - 5400) * k3);
  const dCoastalS3 = ds3Env * w3 + s3Env * dw3;

  const grade = dCoastalS1 + dBaseMountain + dRidge + dCrest1 + dCrest2 + dCoastalS3;
  return grade < -0.26 ? -0.26 : grade > 0.26 ? 0.26 : grade;
}

// ============================================================================
// SMOOTH SECTOR ATMOSPHERE, SKY, FOG & LIGHTING INTERPOLATION (CAR CLEARCOAT)
// ============================================================================

const ATMOS_SECTOR_SCRATCH: RioSectorSample = {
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

function mix3(a: number, b: number, c: number, w1: number, w2: number, w3: number): number {
  return a * w1 + b * w2 + c * w3;
}

/**
 * Smoothly interpolates sky gradient, fog, directional sun, hemisphere fill, exposure,
 * headlight intensity, and asphalt sheen across:
 * - Sector 1 (Zona Sul): Clear saturated tropical afternoon (azure sky, soft warm horizon, balanced 1.04 exposure)
 * - Sector 2 (Floresta da Tijuca): Dense tropical rainforest under dappled afternoon light (readable canopy volume, airy mountain mist)
 * - Sector 3 (Barra da Tijuca): Warm Carioca golden-hour sunset smoothly wrapping back into Sector 1 across 7500m -> 0m
 */
export function sampleRioAtmosphereInto(out: RioAtmosphereSample, distanceMeters: number): void {
  sampleRioSectorInto(ATMOS_SECTOR_SCRATCH, distanceMeters);
  const m = ATMOS_SECTOR_SCRATCH.lapMeters;
  const { miranteFactor } = ATMOS_SECTOR_SCRATCH;

  // Align visual sky/fog/sun transitions with covered tunnels and lagoon bridge:
  // - S1 -> S2 blends inside Tunnel 1 (2470..2730 m)
  // - S2 -> S3 blends smoothly from Tijuca descent across the Lagoon Bridge into Barra (4600..5650 m)
  // - S3 -> S1 blends C1-continuously INSIDE Tunnel da Joatinga (6920..7180 m), reaching 100% Sector 1
  //   30 m BEFORE the 7210 m exit mouth so f(7500) === f(0) with zero derivative jump
  let w1 = 0;
  let w2 = 0;
  let w3 = 0;
  if (m >= 6920) {
    const t31 = smoothstep(6920, 7180, m);
    w1 = t31;
    w3 = 1 - t31;
  } else if (m < 2470) {
    w1 = 1;
  } else {
    const t12 = smoothstep(2470, 2730, m);
    const t23 = smoothstep(4600, 5650, m);
    w1 = 1 - t12;
    w2 = t12 * (1 - t23);
    w3 = t23;
  }

  // At the panoramic Mirante inside Sector 2, gently open sky & warm coastal mist
  const mirLift = miranteFactor * 0.28;
  const ew1 = w1 + w2 * mirLift;
  const ew2 = w2 * (1 - mirLift);
  const ew3 = w3;

  // Sky zenith: S1 deep azure | S2 clear mountain blue-teal | S3 warm twilight blue-indigo
  out.skyTopR = mix3(0.055, 0.140, 0.140, ew1, ew2, ew3);
  out.skyTopG = mix3(0.520, 0.460, 0.280, ew1, ew2, ew3);
  out.skyTopB = mix3(0.910, 0.620, 0.560, ew1, ew2, ew3);

  // Sky mid: S1 vibrant sky-blue | S2 misty forest teal | S3 warm coral-rose sunset
  out.skyMidR = mix3(0.240, 0.340, 0.860, ew1, ew2, ew3);
  out.skyMidG = mix3(0.690, 0.640, 0.440, ew1, ew2, ew3);
  out.skyMidB = mix3(0.945, 0.660, 0.420, ew1, ew2, ew3);

  // Sky horizon: S1 soft golden horizon (prevents white blowout) | S2 sunlit humid serra mist | S3 warm amber sunset
  out.skyHorR = mix3(0.940, 0.580, 0.970, ew1, ew2, ew3);
  out.skyHorG = mix3(0.650, 0.780, 0.560, ew1, ew2, ew3);
  out.skyHorB = mix3(0.360, 0.720, 0.200, ew1, ew2, ew3);

  // Fog color: S1 clear coastal blue haze | S2 light humid blue-green mountain mist | S3 warm golden sunset haze
  out.fogR = mix3(0.620, 0.500, 0.945, ew1, ew2, ew3);
  out.fogG = mix3(0.815, 0.710, 0.765, ew1, ew2, ew3);
  out.fogB = mix3(0.955, 0.670, 0.580, ew1, ew2, ew3);

  // Fog distances: clear curve visibility >180m in all 3 sectors (fog.density = 1.25 / fogFar)
  out.fogNear = mix3(125, 78, 112, ew1, ew2, ew3);
  out.fogFar = mix3(460, 275, 410, ew1, ew2, ew3);

  // Directional Sun Light: crisp tropical sun (S1), dappled afternoon forest sun (S2), warm golden hour (S3)
  out.sunR = mix3(1.00, 0.84, 1.00, ew1, ew2, ew3);
  out.sunG = mix3(0.91, 0.96, 0.76, ew1, ew2, ew3);
  out.sunB = mix3(0.76, 0.82, 0.50, ew1, ew2, ew3);
  out.sunIntensity = mix3(2.05, 1.65, 2.24, ew1, ew2, ew3);

  out.sunPosX = mix3(32, -14, -38, ew1, ew2, ew3);
  out.sunPosY = mix3(28, 38, 25, ew1, ew2, ew3);
  out.sunPosZ = mix3(-48, -28, -58, ew1, ew2, ew3);

  // Hemisphere fill: strong canopy bounce in S2; lifted warm sky/ground fill in S3 so Barra asphalt reads as graphite
  out.hemiSkyR = mix3(0.60, 0.46, 0.92, ew1, ew2, ew3);
  out.hemiSkyG = mix3(0.82, 0.76, 0.74, ew1, ew2, ew3);
  out.hemiSkyB = mix3(0.98, 0.72, 0.66, ew1, ew2, ew3);

  out.hemiGndR = mix3(0.48, 0.28, 0.66, ew1, ew2, ew3);
  out.hemiGndG = mix3(0.42, 0.36, 0.58, ew1, ew2, ew3);
  out.hemiGndB = mix3(0.32, 0.22, 0.50, ew1, ew2, ew3);

  out.hemiIntensity = mix3(1.18, 1.22, 1.54, ew1, ew2, ew3);

  // Rim reflection tint for car clearcoat readability across sectors
  out.rimR = mix3(1.00, 0.55, 1.00, ew1, ew2, ew3);
  out.rimG = mix3(0.82, 0.90, 0.68, ew1, ew2, ew3);
  out.rimB = mix3(0.56, 0.78, 0.36, ew1, ew2, ew3);
  out.rimStrength = mix3(0.16, 0.20, 0.24, ew1, ew2, ew3);

  out.exposure = mix3(1.04, 1.08, 1.12, ew1, ew2, ew3);
  out.headlightOpacity = mix3(0.08, 0.22, 0.24, ew1, ew2, ew3);
  out.taillightBoost = mix3(1.0, 1.25, 1.30, ew1, ew2, ew3);

  // Physical matte asphalt BRDF: S1 >= 0.80 kills white specular stripe; S3 >= 0.72 + lifted diffuse albedo reads as graphite
  out.asphaltRoughness = mix3(0.84, 0.66, 0.76, ew1, ew2, ew3);
  out.asphaltReflectTintR = mix3(0.92, 0.88, 1.26, ew1, ew2, ew3);
  out.asphaltReflectTintG = mix3(0.90, 0.94, 1.22, ew1, ew2, ew3);
  out.asphaltReflectTintB = mix3(0.88, 0.92, 1.18, ew1, ew2, ew3);

  // No night stars in afternoon/canopy; faint twilight hint at Barra zenith
  out.starOpacity = mix3(0.0, 0.0, 0.06, ew1, ew2, ew3);
}
