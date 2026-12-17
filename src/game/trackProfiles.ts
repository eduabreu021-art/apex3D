import {
  findNextRioUpcomingCurveInto,
  getRioCurveSegments,
  getRioCurveSignMarkers,
  getRioSlopeGrade,
  isRioCircuitTrack,
  sampleRioCurveInto,
} from './rioCircuit';

export const SLOPE_MAX_GRADE = 0.08;

export interface TrackProfile {
  id: string;                  // ex: "S01", "S08"
  trafficTheme: string;
  roadWidth: number;           // multiplicador: 1.0 normal, 0.8 estreita, 1.3 larga
  curveIntensity: number;      // 0.0 reta pura, 1.0 touge
  speedCap: number;            // multiplicador de vel. máx. (ex: 1.2 Autobahn, 0.85 Touge)
  ambientEffect: string;       // identificador do efeito visual ativo
  trafficDensity: number;      // 0.5 vazio, 1.0 normal, 1.5 caótico
  specialRule?: string | null; // regra única da pista
}

export const DEFAULT_TRACK_PROFILE: TrackProfile = {
  id: 'DEFAULT',
  trafficTheme: 'tráfego misto padrão',
  roadWidth: 1.0,
  curveIntensity: 0.5,
  speedCap: 1.0,
  ambientEffect: 'none',
  trafficDensity: 1.0,
  specialRule: null,
};

export const TRACK_PROFILES: Record<string, TrackProfile> = {
  S01: {
    id: 'S01',
    trafficTheme: 'conversíveis e muscle cars anos 80',
    roadWidth: 1.1,
    curveIntensity: 0.3,
    speedCap: 1.0,
    ambientEffect: 'sunset',
    trafficDensity: 1.0,
    specialRule: null,
  },
  S02: {
    id: 'S02',
    trafficTheme: 'caminhões e pickups',
    roadWidth: 1.0,
    curveIntensity: 0.4,
    speedCap: 0.95,
    ambientEffect: 'heat_shimmer',
    trafficDensity: 0.8,
    specialRule: 'bordas de penhasco — sair da pista = -30 HP',
  },
  S03: {
    id: 'S03',
    trafficTheme: 'vans e SUVs',
    roadWidth: 0.9,
    curveIntensity: 0.5,
    speedCap: 0.9,
    ambientEffect: 'fog',
    trafficDensity: 1.0,
    specialRule: null,
  },
  S04: {
    id: 'S04',
    trafficTheme: 'esportivos tuning e motos',
    roadWidth: 1.2,
    curveIntensity: 0.2,
    speedCap: 1.1,
    ambientEffect: 'neon_night',
    trafficDensity: 1.5,
    specialRule: null,
  },
  S05: {
    id: 'S05',
    trafficTheme: 'motos e carros populares',
    roadWidth: 0.95,
    curveIntensity: 0.6,
    speedCap: 0.95,
    ambientEffect: 'sunset_tropical',
    trafficDensity: 1.3,
    specialRule: null,
  },
  S06: {
    id: 'S06',
    trafficTheme: 'sedãs europeus e caminhões',
    roadWidth: 0.9,
    curveIntensity: 0.7,
    speedCap: 0.9,
    ambientEffect: 'fog_heavy',
    trafficDensity: 0.9,
    specialRule: null,
  },
  S07: {
    id: 'S07',
    trafficTheme: 'superesportivos e limusines',
    roadWidth: 0.8,
    curveIntensity: 0.8,
    speedCap: 0.85,
    ambientEffect: 'golden_hour',
    trafficDensity: 1.1,
    specialRule: 'guard rails — colisão lateral = -15 HP extra',
  },
  S08: {
    id: 'S08',
    trafficTheme: 'sedãs rápidos e caminhões pesados',
    roadWidth: 1.3,
    curveIntensity: 0.1,
    speedCap: 1.3,
    ambientEffect: 'night_headlights',
    trafficDensity: 1.0,
    specialRule: 'vel. mínima 300km/h — abaixo disso -5HP/s',
  },
  S09: {
    id: 'S09',
    trafficTheme: 'motos e caminhões de montanha',
    roadWidth: 0.75,
    curveIntensity: 0.95,
    speedCap: 0.8,
    ambientEffect: 'alpine_clear',
    trafficDensity: 0.7,
    specialRule: 'bordas sem mureta — sair = -40 HP',
  },
  S10: {
    id: 'S10',
    trafficTheme: 'motos e ônibus',
    roadWidth: 1.0,
    curveIntensity: 0.5,
    speedCap: 1.0,
    ambientEffect: 'rain_light',
    trafficDensity: 1.4,
    specialRule: null,
  },
  S11: {
    id: 'S11',
    trafficTheme: 'kei cars e motos esportivas',
    roadWidth: 1.2,
    curveIntensity: 0.15,
    speedCap: 1.25,
    ambientEffect: 'neon_night',
    trafficDensity: 1.3,
    specialRule: null,
  },
  S12: {
    id: 'S12',
    trafficTheme: 'motos e esportivos JDM',
    roadWidth: 0.75,
    curveIntensity: 1.0,
    speedCap: 0.8,
    ambientEffect: 'mountain_dusk',
    trafficDensity: 0.6,
    specialRule: 'drift obrigatório nas curvas — sem drift = -vel',
  },
  S13: {
    id: 'S13',
    trafficTheme: 'táxis, motos e vans',
    roadWidth: 0.8,
    curveIntensity: 0.4,
    speedCap: 0.9,
    ambientEffect: 'neon_rain',
    trafficDensity: 1.6,
    specialRule: null,
  },
  S14: {
    id: 'S14',
    trafficTheme: 'pickups e road trains',
    roadWidth: 1.3,
    curveIntensity: 0.2,
    speedCap: 1.15,
    ambientEffect: 'heat_shimmer_intense',
    trafficDensity: 0.7,
    specialRule: 'road train = obstáculo de 3 carros de comprimento',
  },
  S15: {
    id: 'S15',
    trafficTheme: 'ônibus, motos e caminhões',
    roadWidth: 0.9,
    curveIntensity: 0.5,
    speedCap: 0.95,
    ambientEffect: 'night_urban',
    trafficDensity: 1.5,
    specialRule: null,
  },
  S16: {
    id: 'S16',
    trafficTheme: 'caminhões e ônibus de altitude',
    roadWidth: 0.8,
    curveIntensity: 0.85,
    speedCap: 0.85,
    ambientEffect: 'altitude_wind',
    trafficDensity: 0.7,
    specialRule: 'rajadas de vento — desviam o carro lateralmente',
  },
  S17: {
    id: 'S17',
    trafficTheme: 'SUVs e superesportivos',
    roadWidth: 1.2,
    curveIntensity: 0.25,
    speedCap: 1.2,
    ambientEffect: 'heat_shimmer_intense',
    trafficDensity: 0.9,
    specialRule: null,
  },
  S18: {
    id: 'S18',
    trafficTheme: 'caminhões pesados e SUVs',
    roadWidth: 0.85,
    curveIntensity: 0.6,
    speedCap: 0.85,
    ambientEffect: 'snow_light',
    trafficDensity: 0.8,
    specialRule: 'pista escorregadia — drift mais longo e errático',
  },
  S19: {
    id: 'S19',
    trafficTheme: 'pickups e caminhões madeireiros',
    roadWidth: 0.9,
    curveIntensity: 0.7,
    speedCap: 0.85,
    ambientEffect: 'fog_heavy',
    trafficDensity: 0.9,
    specialRule: null,
  },
  S20: {
    id: 'S20',
    trafficTheme: 'motos e bondes',
    roadWidth: 0.75,
    curveIntensity: 0.9,
    speedCap: 0.85,
    ambientEffect: 'golden_hour',
    trafficDensity: 1.3,
    specialRule: 'bonde na pista — obstáculo fixo em faixa aleatória',
  },
  S21: {
    id: 'S21',
    trafficTheme: 'muscle cars e motos',
    roadWidth: 1.0,
    curveIntensity: 0.5,
    speedCap: 1.1,
    ambientEffect: 'desert_night',
    trafficDensity: 0.8,
    specialRule: 'bordas de penhasco — sair = -40 HP',
  },
  S22: {
    id: 'S22',
    trafficTheme: 'caminhões e sedãs europeus',
    roadWidth: 1.1,
    curveIntensity: 0.1,
    speedCap: 1.1,
    ambientEffect: 'tunnel_dark',
    trafficDensity: 1.2,
    specialRule: 'visibilidade só por faróis — raio de visão 200px',
  },
  S23: {
    id: 'S23',
    trafficTheme: 'esportivos e motos',
    roadWidth: 0.85,
    curveIntensity: 0.3,
    speedCap: 1.05,
    ambientEffect: 'fog_bridge',
    trafficDensity: 1.0,
    specialRule: 'sem mureta — sair da pista = destruição imediata',
  },
  S24: {
    id: 'S24',
    trafficTheme: 'motos e esportivos alpinos',
    roadWidth: 0.75,
    curveIntensity: 1.0,
    speedCap: 0.8,
    ambientEffect: 'snow_heavy',
    trafficDensity: 0.6,
    specialRule: 'neve pesada — velocidade máxima reduzida 20%',
  },
  S25: {
    id: 'S25',
    trafficTheme: 'todos os tipos — caos total',
    roadWidth: 1.0,
    curveIntensity: 0.6,
    speedCap: 1.1,
    ambientEffect: 'grand_prix_lights',
    trafficDensity: 1.8,
    specialRule: 'sem checkpoints — uma vida, sem recomeço',
  },
};

export function formatSectorProfileId(id: string | number): string {
  if (typeof id === 'number') {
    if (id >= 1 && id <= 25) {
      return `S${String(Math.floor(id)).padStart(2, '0')}`;
    }
    if (id >= 26 && id <= 30) {
      return `E${String(Math.floor(id)).padStart(2, '0')}`;
    }
  }
  const raw = String(id).trim().toUpperCase();
  if (/^S\d{1,2}$/.test(raw)) {
    const num = parseInt(raw.slice(1), 10);
    return `S${String(num).padStart(2, '0')}`;
  }
  if (/^\d{1,2}$/.test(raw)) {
    const num = parseInt(raw, 10);
    if (num >= 1 && num <= 25) {
      return `S${String(num).padStart(2, '0')}`;
    }
    if (num >= 26 && num <= 30) {
      return `E${String(num).padStart(2, '0')}`;
    }
  }
  if (/^B[1-5]$/.test(raw)) {
    const bonusIdx = parseInt(raw.slice(1), 10);
    return `E${25 + bonusIdx}`;
  }
  return raw;
}

export function getTrackProfile(id: string): TrackProfile {
  if (isRioCircuitTrack(id)) {
    return {
      id: 'RIO_DE_JANEIRO',
      trafficTheme: 'circuito carioca de alta velocidade',
      roadWidth: 1.0,
      curveIntensity: 0.78,
      speedCap: 1.35,
      ambientEffect: 'rio_3_sectors',
      trafficDensity: 0.65,
      specialRule: null,
    };
  }
  const normalizedId = formatSectorProfileId(id);
  const profile = TRACK_PROFILES[normalizedId];
  if (profile) {
    return profile;
  }
  return {
    ...DEFAULT_TRACK_PROFILE,
    id: normalizedId || DEFAULT_TRACK_PROFILE.id,
  };
}

export type CampaignNemesisArchetype = 'AGRESSIVO' | 'TECNICO' | 'IMPREVISIVEL' | 'KAITO';
export type CampaignNemesisVisualClass = 'racer';

export interface CampaignNemesisProfile {
  stageId: string;
  nome: string;
  archetype: CampaignNemesisArchetype;
  intensity: number;
  visualClass: CampaignNemesisVisualClass;
  isPolice: false;
  hasSiren: false;
  hasLightbar: false;
  alertText: string;
  bannerTitle: string;
  bannerSubtitle: string;
}

function makeCampaignNemesisProfile(
  stageId: string,
  nome: string,
  archetype: CampaignNemesisArchetype,
  intensity: number
): CampaignNemesisProfile {
  const alertText = `NÊMESIS: ${nome} NA PISTA!`;
  return {
    stageId,
    nome,
    archetype,
    intensity,
    visualClass: 'racer',
    isPolice: false,
    hasSiren: false,
    hasLightbar: false,
    alertText,
    bannerTitle: alertText,
    bannerSubtitle: `ESTILO: ${archetype}`,
  };
}

const CAMPAIGN_NEMESIS_LIST: readonly CampaignNemesisProfile[] = [
  makeCampaignNemesisProfile('S01', 'Danny Vice', 'AGRESSIVO', 0.35),
  makeCampaignNemesisProfile('S02', 'Cass "Dust" Walker', 'IMPREVISIVEL', 0.38),
  makeCampaignNemesisProfile('S03', 'Ellie Moss', 'TECNICO', 0.40),
  makeCampaignNemesisProfile('S04', 'Ray Sunset', 'AGRESSIVO', 0.43),
  makeCampaignNemesisProfile('S05', 'Caroline', 'TECNICO', 0.46),
  makeCampaignNemesisProfile('S06', 'Lukas Brandt', 'TECNICO', 0.49),
  makeCampaignNemesisProfile('S07', 'Marco Valenti', 'IMPREVISIVEL', 0.51),
  makeCampaignNemesisProfile('S08', 'Jürgen Halt', 'AGRESSIVO', 0.54),
  makeCampaignNemesisProfile('S09', 'Luca Ferrante', 'TECNICO', 0.57),
  makeCampaignNemesisProfile('S10', 'Kabeça', 'IMPREVISIVEL', 0.59),
  makeCampaignNemesisProfile('S11', 'Ryo Kanzaki', 'AGRESSIVO', 0.62),
  makeCampaignNemesisProfile('S12', 'Akira Tsuji', 'TECNICO', 0.65),
  makeCampaignNemesisProfile('S13', 'Mei Lin', 'IMPREVISIVEL', 0.68),
  makeCampaignNemesisProfile('S14', 'Mad Ned Harper', 'AGRESSIVO', 0.70),
  makeCampaignNemesisProfile('S15', 'Alice', 'AGRESSIVO', 0.73),
  makeCampaignNemesisProfile('S16', 'Inti Quispe', 'TECNICO', 0.76),
  makeCampaignNemesisProfile('S17', 'Karim Al-Sayeed', 'IMPREVISIVEL', 0.78),
  makeCampaignNemesisProfile('S18', 'Sigrid Haugen', 'TECNICO', 0.81),
  makeCampaignNemesisProfile('S19', 'Wolf Lachance', 'AGRESSIVO', 0.84),
  makeCampaignNemesisProfile('S20', 'Frederico', 'IMPREVISIVEL', 0.86),
  makeCampaignNemesisProfile('S21', 'Jack Redline', 'AGRESSIVO', 0.89),
  makeCampaignNemesisProfile('S22', 'Étienne Moreau', 'TECNICO', 0.92),
  makeCampaignNemesisProfile('S23', 'Vera Kuznetsova', 'IMPREVISIVEL', 0.95),
  makeCampaignNemesisProfile('S24', 'Dante Ribeiro', 'AGRESSIVO', 0.97),
  makeCampaignNemesisProfile('S25', 'Kaito', 'KAITO', 1.00),
];

export const CAMPAIGN_NEMESIS: Record<string, CampaignNemesisProfile> &
  Record<number, CampaignNemesisProfile> = (() => {
  const table: Record<string, CampaignNemesisProfile> &
    Record<number, CampaignNemesisProfile> = {};
  for (let i = 0; i < CAMPAIGN_NEMESIS_LIST.length; i++) {
    const entry = CAMPAIGN_NEMESIS_LIST[i];
    const numericId = i + 1;
    table[entry.stageId] = entry;
    table[numericId] = entry;
  }
  return table;
})();

export function getCampaignNemesisProfile(
  id: string | number | null | undefined
): CampaignNemesisProfile | null {
  if (id === null || id === undefined) return null;
  if (typeof id === 'number') {
    return id >= 1 && id <= 25 ? (CAMPAIGN_NEMESIS[id] ?? null) : null;
  }
  const normalizedId = formatSectorProfileId(id);
  return CAMPAIGN_NEMESIS[normalizedId] ?? null;
}

export function getCampaignNemesisAlertText(
  id: string | number | null | undefined
): string {
  const profile = getCampaignNemesisProfile(id) ?? CAMPAIGN_NEMESIS[25];
  return profile.alertText;
}

export function getCampaignNemesisBannerSubtitle(
  id: string | number | null | undefined
): string {
  const profile = getCampaignNemesisProfile(id) ?? CAMPAIGN_NEMESIS[25];
  return profile.bannerSubtitle;
}

// ==================== DETERMINISTIC TRACK CURVATURE PROFILE ====================

export type CurveSegmentKind = 'straight' | 'long_high' | 'medium' | 'tight' | 'chicane';

export interface TrackCurveSegment {
  startMeters: number;
  endMeters: number;
  kind: CurveSegmentKind;
  direction: -1 | 0 | 1; // 1 = right curve, -1 = left curve, 0 = straight
  peakCurvature: number; // signed curvature magnitude (~ -1.15 .. +1.15)
  severity: 0 | 1 | 2 | 3; // 0 = straight, 1 = long_high, 2 = medium, 3 = tight/chicane
  transitionMeters: number; // C1 smoothstep entry/exit ramp length
  isChicaneSecondHalf?: boolean;
}

export interface TrackCurveSample {
  curvature: number;
  severity: 0 | 1 | 2 | 3;
  direction: -1 | 0 | 1;
  apexFactor: number; // 0..1 peak at curve apex for inner rumble strips (zebras)
  kind: CurveSegmentKind;
}

export interface CurveSignMarker {
  distanceMeters: number; // cycle-relative distance in [0, TRACK_CURVE_CYCLE_METERS)
  direction: -1 | 1;
  severity: 1 | 2 | 3;
}

export interface UpcomingCurveInfo {
  found: boolean;
  distanceToEntryMeters: number;
  direction: -1 | 0 | 1;
  severity: 0 | 1 | 2 | 3;
  kind: CurveSegmentKind;
}

export const TRACK_CURVE_CYCLE_METERS = 7800;

const CURVE_SEGMENT_CACHE = new Map<string, readonly TrackCurveSegment[]>();
const CURVE_SIGN_CACHE = new Map<string, readonly CurveSignMarker[]>();
const CURVE_TEMP_SAMPLE: TrackCurveSample = {
  curvature: 0,
  severity: 0,
  direction: 0,
  apexFactor: 0,
  kind: 'straight',
};

function clampCurve(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function smoothstep01(t: number): number {
  const x = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return x * x * (3 - 2 * x);
}

function hashTrackCurveSeed(profileId: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < profileId.length; i++) {
    h ^= profileId.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h ^ 0x9e3779b9) >>> 0;
}

function nextCurvePrng(state: number): number {
  let s = (state + 0x6d2b79f5) | 0;
  s = Math.imul(s ^ (s >>> 15), 1 | s);
  s = (s + Math.imul(s ^ (s >>> 7), 61 | s)) ^ s;
  return (s ^ (s >>> 14)) >>> 0;
}

function resolveTrackActIndex(profileId: string): 1 | 2 | 3 | 4 | 5 {
  if (/^S\d{2}$/.test(profileId)) {
    const stageNum = parseInt(profileId.slice(1), 10);
    if (stageNum <= 5) return 1;
    if (stageNum <= 10) return 2;
    if (stageNum <= 15) return 3;
    if (stageNum <= 20) return 4;
    return 5;
  }
  if (/^E\d{2}$/.test(profileId)) {
    return 5;
  }
  return 2;
}

const ACT_CURVE_INTENSITY_SCALE: Record<1 | 2 | 3 | 4 | 5, number> = {
  1: 0.84,
  2: 0.92,
  3: 1.02,
  4: 1.12,
  5: 1.22,
};

function buildTrackCurveSegments(profileId: string): readonly TrackCurveSegment[] {
  const profile = getTrackProfile(profileId);
  const act = resolveTrackActIndex(profileId);
  const actScale = ACT_CURVE_INTENSITY_SCALE[act];
  const profileCurveFactor = 0.82 + clampCurve(profile.curveIntensity, 0, 1.15) * 0.32;
  const combinedScale = clampCurve(actScale * profileCurveFactor, 0.78, 1.36);

  const segments: TrackCurveSegment[] = [];
  let cursor = 0;
  let rng = hashTrackCurveSeed(profileId);
  let lastDir: -1 | 1 = (rng & 1) === 0 ? 1 : -1;

  const rand01 = (): number => {
    rng = nextCurvePrng(rng);
    return (rng >>> 0) / 4294967296;
  };

  // Lead-in straight guarantees clean launch grid and smooth wrap straightaway
  const leadStraightLen = 280;
  segments.push({
    startMeters: 0,
    endMeters: leadStraightLen,
    kind: 'straight',
    direction: 0,
    peakCurvature: 0,
    severity: 0,
    transitionMeters: 60,
  });
  cursor = leadStraightLen;

  const cycleEndMargin = 180;
  const maxCurveEnd = TRACK_CURVE_CYCLE_METERS - cycleEndMargin;

  // Progressive Act I -> Act V probabilities across all 4 long-arc curve types
  const pTightBase = act === 1 ? 0.22 : act === 2 ? 0.25 : act === 3 ? 0.29 : act === 4 ? 0.33 : 0.37;
  const pChicaneBase = act === 1 ? 0.14 : act === 2 ? 0.17 : act === 3 ? 0.21 : act === 4 ? 0.24 : 0.27;
  const pMediumBase = act === 1 ? 0.34 : act === 2 ? 0.32 : act === 3 ? 0.28 : act === 4 ? 0.25 : 0.22;
  const tightBias = clampCurve(0.86 + profile.curveIntensity * 0.28, 0.84, 1.20);
  const pTight = clampCurve(pTightBase * tightBias, 0.18, 0.40);
  const pChicane = clampCurve(pChicaneBase * tightBias, 0.12, 0.30);
  const pMedium = clampCurve(pMediumBase, 0.18, 0.38);

  const pickCurveKind = (): Exclude<CurveSegmentKind, 'straight'> => {
    const roll = rand01();
    if (roll < pChicane) return 'chicane';
    if (roll < pChicane + pTight) return 'tight';
    if (roll < pChicane + pTight + pMedium) return 'medium';
    return 'long_high';
  };

  const appendCurve = (
    requestedKind: Exclude<CurveSegmentKind, 'straight'>,
    forceFlipDir: boolean
  ): boolean => {
    const remaining = maxCurveEnd - cursor;
    // Enforce >= 450m minimum arc length so no curve ever collapses into a sudden step
    if (remaining < 450) return false;

    let kind = requestedKind;
    if (kind === 'chicane' && remaining < 900) {
      kind = remaining >= 560 ? 'medium' : 'tight';
    } else if (kind === 'long_high' && remaining < 640) {
      kind = remaining >= 520 ? 'medium' : 'tight';
    }

    const flipDir = forceFlipDir || rand01() < 0.84;
    const dir: -1 | 1 = flipDir ? (lastDir === 1 ? -1 : 1) : lastDir;
    lastDir = dir;

    if (kind === 'chicane' && remaining >= 900) {
      // Type (d): Wide progressive S-bend (two opposing 450m-520m arcs with 180m-210m smoothstep ramps, 2.2x arc)
      const halfLen = Math.min(Math.floor(remaining * 0.5), Math.round(450 + rand01() * 70));
      const peakMag = clampCurve((1.76 + rand01() * 0.35) * combinedScale, 1.50, 2.60);
      const trans = Math.round(clampCurve(halfLen * 0.40, 180, 210));
      segments.push({
        startMeters: cursor,
        endMeters: cursor + halfLen,
        kind: 'chicane',
        direction: dir,
        peakCurvature: dir * peakMag,
        severity: 3,
        transitionMeters: trans,
      });
      cursor += halfLen;
      const oppDir: -1 | 1 = dir === 1 ? -1 : 1;
      lastDir = oppDir;
      const secondMult = 0.94 + rand01() * 0.08;
      segments.push({
        startMeters: cursor,
        endMeters: cursor + halfLen,
        kind: 'chicane',
        direction: oppDir,
        peakCurvature: oppDir * clampCurve(peakMag * secondMult, 1.46, 2.68),
        severity: 3,
        transitionMeters: trans,
        isChicaneSecondHalf: true,
      });
      cursor += halfLen;
      return true;
    }

    if (kind === 'tight' && remaining >= 450) {
      // Type (c): Sweeping tight braking arc (450m-620m with 180m-225m smoothstep entry/exit, 2.2x arc)
      const len = Math.min(remaining, Math.round(450 + rand01() * 170));
      const peakMag = clampCurve((1.98 + rand01() * 0.35) * combinedScale, 1.72, 2.78);
      const trans = Math.round(clampCurve(len * 0.38, 180, 225));
      segments.push({
        startMeters: cursor,
        endMeters: cursor + len,
        kind: 'tight',
        direction: dir,
        peakCurvature: dir * peakMag,
        severity: 3,
        transitionMeters: trans,
      });
      cursor += len;
      return true;
    }

    if (kind === 'medium' && remaining >= 450) {
      // Type (b): Broad medium braking arc (520m-740m with 185m-235m smoothstep entry/exit, 2.2x arc)
      const len = Math.min(remaining, Math.round(520 + rand01() * 220));
      const peakMag = clampCurve((1.36 + rand01() * 0.31) * combinedScale, 1.14, 2.08);
      const trans = Math.round(clampCurve(len * 0.36, 185, 235));
      segments.push({
        startMeters: cursor,
        endMeters: cursor + len,
        kind: 'medium',
        direction: dir,
        peakCurvature: dir * peakMag,
        severity: 2,
        transitionMeters: trans,
      });
      cursor += len;
      return true;
    }

    // Type (a): Long sweeping high-speed arc (680m-950m with 200m-240m smoothstep entry/exit)
    const len = Math.min(remaining, Math.round(680 + rand01() * 270));
    if (len < 450) return false;
    const peakMag = clampCurve((0.40 + rand01() * 0.12) * combinedScale, 0.32, 0.64);
    const trans = Math.round(clampCurve(len * 0.32, 200, 240));
    segments.push({
      startMeters: cursor,
      endMeters: cursor + len,
      kind: 'long_high',
      direction: dir,
      peakCurvature: dir * peakMag,
      severity: 1,
      transitionMeters: trans,
    });
    cursor += len;
    return true;
  };

  // Alternate flowing multi-arc complexes (each curve 450m-950m) with 280m-440m straights (~65-72% curved)
  let seqIndex = 0;
  while (cursor < maxCurveEnd - 450) {
    if (seqIndex === 0) {
      // Opening complex: broad high-speed sweeper flowing into a medium braking arc
      appendCurve('long_high', false);
      appendCurve('medium', true);
    } else if (seqIndex === 1) {
      // Second complex: sweeping tight arc + progressive S-chicane
      appendCurve('tight', true);
      appendCurve('chicane', true);
    } else {
      const targetCorners = act >= 3 && rand01() < 0.45 ? 3 : 2;
      let prevKind: Exclude<CurveSegmentKind, 'straight'> | null = null;
      for (let c = 0; c < targetCorners; c++) {
        let nextKind = pickCurveKind();
        if (nextKind === prevKind && rand01() < 0.72) {
          nextKind = pickCurveKind();
        }
        if (!appendCurve(nextKind, c > 0)) {
          break;
        }
        prevKind = nextKind;
      }
    }
    seqIndex += 1;

    // Insert 280m-440m straightaway between arc complexes for clean 220m advance warning
    const straightMin = act <= 1 ? 320 : act === 2 ? 305 : act === 3 ? 295 : 280;
    const straightSpan = act <= 1 ? 115 : act === 2 ? 105 : act === 3 ? 95 : 80;
    const straightLen = Math.round(straightMin + rand01() * straightSpan);
    if (cursor + straightLen < maxCurveEnd - 450) {
      segments.push({
        startMeters: cursor,
        endMeters: cursor + straightLen,
        kind: 'straight',
        direction: 0,
        peakCurvature: 0,
        severity: 0,
        transitionMeters: 60,
      });
      cursor += straightLen;
    } else {
      if (maxCurveEnd - cursor >= 450) {
        appendCurve(act >= 3 ? 'tight' : 'medium', true);
      }
      break;
    }
  }

  // Closing straight to complete exact TRACK_CURVE_CYCLE_METERS
  if (cursor < TRACK_CURVE_CYCLE_METERS) {
    segments.push({
      startMeters: cursor,
      endMeters: TRACK_CURVE_CYCLE_METERS,
      kind: 'straight',
      direction: 0,
      peakCurvature: 0,
      severity: 0,
      transitionMeters: 60,
    });
  }

  return segments;
}

export function getTrackCurveSegments(trackId: string | number): readonly TrackCurveSegment[] {
  if (isRioCircuitTrack(trackId)) {
    return getRioCurveSegments();
  }
  const profileId = formatSectorProfileId(trackId);
  let cached = CURVE_SEGMENT_CACHE.get(profileId);
  if (!cached) {
    cached = buildTrackCurveSegments(profileId);
    CURVE_SEGMENT_CACHE.set(profileId, cached);
  }
  return cached;
}

export function getTrackCurveSignMarkers(trackId: string | number): readonly CurveSignMarker[] {
  if (isRioCircuitTrack(trackId)) {
    return getRioCurveSignMarkers();
  }
  const profileId = formatSectorProfileId(trackId);
  let cached = CURVE_SIGN_CACHE.get(profileId);
  if (cached) return cached;

  const segments = getTrackCurveSegments(profileId);
  const rawMarkers: CurveSignMarker[] = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.severity === 0 || seg.direction === 0 || seg.isChicaneSecondHalf) continue;
    const sev: 1 | 2 | 3 = seg.severity >= 3 ? 3 : seg.severity === 2 ? 2 : 1;
    // Progressive shoulder chevrons starting ~220m before curve entry
    const offsets = sev === 1 ? [220, 130] : [220, 150, 80];
    for (let k = 0; k < offsets.length; k++) {
      let d = seg.startMeters - offsets[k];
      d = ((d % TRACK_CURVE_CYCLE_METERS) + TRACK_CURVE_CYCLE_METERS) % TRACK_CURVE_CYCLE_METERS;
      rawMarkers.push({
        distanceMeters: d,
        direction: seg.direction,
        severity: sev,
      });
    }
  }

  rawMarkers.sort((a, b) => a.distanceMeters - b.distanceMeters);
  const markers: CurveSignMarker[] = [];
  for (let i = 0; i < rawMarkers.length; i++) {
    const cand = rawMarkers[i];
    if (markers.length > 0) {
      const prev = markers[markers.length - 1];
      if (cand.distanceMeters - prev.distanceMeters < 26) {
        if (cand.severity > prev.severity) {
          markers[markers.length - 1] = cand;
        }
        continue;
      }
    }
    markers.push(cand);
  }
  if (markers.length > 1) {
    const first = markers[0];
    const last = markers[markers.length - 1];
    if (first.distanceMeters + TRACK_CURVE_CYCLE_METERS - last.distanceMeters < 26) {
      if (first.severity >= last.severity) {
        markers.pop();
      } else {
        markers.shift();
      }
    }
  }

  CURVE_SIGN_CACHE.set(profileId, markers);
  return markers;
}

/**
 * Zero-allocation lookup for the nearest upcoming curve entry within [minLead, maxLookaheadMeters]
 * ahead of distanceMeters, used to show the early ~220m curve indicator in the upper/mid road.
 */
export function findNextUpcomingCurveInto(
  out: UpcomingCurveInfo,
  trackId: string | number,
  distanceMeters: number,
  maxLookaheadMeters = 225,
  mirrorMode = false
): void {
  if (isRioCircuitTrack(trackId)) {
    findNextRioUpcomingCurveInto(out, distanceMeters, maxLookaheadMeters, mirrorMode);
    return;
  }
  out.found = false;
  out.distanceToEntryMeters = 0;
  out.direction = 0;
  out.severity = 0;
  out.kind = 'straight';

  const segments = getTrackCurveSegments(trackId);
  const cycleDist =
    ((distanceMeters % TRACK_CURVE_CYCLE_METERS) + TRACK_CURVE_CYCLE_METERS) %
    TRACK_CURVE_CYCLE_METERS;
  const signMult = mirrorMode ? -1 : 1;

  let bestDelta = maxLookaheadMeters + 1;
  let bestSeg: TrackCurveSegment | null = null;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.severity === 0 || seg.direction === 0) continue;
    let delta = seg.startMeters - cycleDist;
    if (delta < -TRACK_CURVE_CYCLE_METERS * 0.5) {
      delta += TRACK_CURVE_CYCLE_METERS;
    } else if (delta > TRACK_CURVE_CYCLE_METERS * 0.5) {
      delta -= TRACK_CURVE_CYCLE_METERS;
    }
    // Keep warning visible from ~225m ahead until shortly after entering the transition ramp
    if (delta >= -30 && delta <= maxLookaheadMeters && delta < bestDelta) {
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

function findSegmentIndexAtCycleMeters(
  segments: readonly TrackCurveSegment[],
  cycleMeters: number
): number {
  let lo = 0;
  let hi = segments.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const seg = segments[mid];
    if (cycleMeters < seg.startMeters) {
      hi = mid - 1;
    } else if (cycleMeters >= seg.endMeters) {
      lo = mid + 1;
    } else {
      return mid;
    }
  }
  return segments.length - 1;
}

export function sampleTrackCurveInto(
  out: TrackCurveSample,
  trackId: string | number,
  distanceMeters: number,
  mirrorMode = false
): void {
  if (isRioCircuitTrack(trackId)) {
    sampleRioCurveInto(out, distanceMeters, mirrorMode);
    return;
  }
  if (distanceMeters < 100) {
    // Keep launch grid completely straight
    out.curvature = 0;
    out.severity = 0;
    out.direction = 0;
    out.apexFactor = 0;
    out.kind = 'straight';
    return;
  }

  const segments = getTrackCurveSegments(trackId);
  const cycleMeters =
    ((distanceMeters % TRACK_CURVE_CYCLE_METERS) + TRACK_CURVE_CYCLE_METERS) %
    TRACK_CURVE_CYCLE_METERS;
  const idx = findSegmentIndexAtCycleMeters(segments, cycleMeters);
  const seg = segments[idx];

  if (seg.kind === 'straight' || seg.direction === 0) {
    out.curvature = 0;
    out.severity = 0;
    out.direction = 0;
    out.apexFactor = 0;
    out.kind = 'straight';
    return;
  }

  const segLen = Math.max(1, seg.endMeters - seg.startMeters);
  const localDist = cycleMeters - seg.startMeters;
  const trans = Math.min(seg.transitionMeters, segLen * 0.45);

  let weight = 1;
  if (localDist < trans) {
    weight = smoothstep01(localDist / trans);
  } else if (localDist > segLen - trans) {
    weight = smoothstep01((segLen - localDist) / trans);
  }

  // Smooth fade-in right after launch straight (100m..180m)
  let launchEnvelope = 1;
  if (distanceMeters < 180) {
    launchEnvelope = smoothstep01((distanceMeters - 100) / 80);
  }

  const signMult = mirrorMode ? -1 : 1;
  const effectiveWeight = weight * launchEnvelope;
  out.curvature = seg.peakCurvature * effectiveWeight * signMult;
  out.severity = seg.severity;
  out.direction = (seg.direction * signMult) as -1 | 0 | 1;
  // Apex factor peaks cleanly in the middle ~65% of the curve for inner apex rumble strips ("zebras")
  const normPos = localDist / segLen;
  const centerProx = 1 - Math.abs(normPos * 2 - 1);
  out.apexFactor = smoothstep01(centerProx * 1.45) * effectiveWeight;
  out.kind = seg.kind;
}

export function getTrackCurvatureAtDistance(
  trackId: string | number,
  distanceMeters: number,
  mirrorMode = false
): number {
  sampleTrackCurveInto(CURVE_TEMP_SAMPLE, trackId, distanceMeters, mirrorMode);
  return CURVE_TEMP_SAMPLE.curvature;
}

// ============================================================================
// PERFIL DETERMINÍSTICO DE RELEVO 2.5D (SUBIDAS, CRISTAS E DESCIDAS)
// ============================================================================

export type SlopeSegmentKind = 'flat' | 'climb' | 'crest' | 'descent';

export interface TrackSlopeSegment {
  startMeters: number;
  endMeters: number;
  kind: SlopeSegmentKind;
  peakGrade: number;      // inclinação de pico positiva (subida) ou negativa (descida)
  descentGrade: number;   // usado em cristas para transição subida -> descida
  transitionMeters: number;
  isSharpCrest: boolean;
}

export interface CrestSignMarker {
  crestDistanceMeters: number;
  signDistanceMeters: number; // ~160m antes do topo da crista
  dropStrength: number;       // 0..1 intensidade da queda após a crista
  hasCurveAfter: boolean;
  curveDirectionAfter: -1 | 0 | 1;
}

const SLOPE_SEGMENT_CACHE = new Map<string, readonly TrackSlopeSegment[]>();
const CREST_SIGN_CACHE = new Map<string, readonly CrestSignMarker[]>();

function resolveBiomeSlopeIntensity(profileId: string): number {
  const profile = getTrackProfile(profileId);
  const act = resolveTrackActIndex(profileId);
  const amb = profile.ambientEffect;
  let base = 0.56 + clampCurve(profile.curveIntensity, 0, 1) * 0.44;
  if (amb === 'night_headlights' || amb === 'neon_night') {
    base *= 0.84;
  } else if (amb === 'heat_shimmer' || amb === 'fog_heavy' || amb === 'sunset_tropical' || amb === 'golden_hour') {
    base *= 1.08;
  }
  const actBoost = 0.92 + (act - 1) * 0.04;
  return clampCurve(base * actBoost, 0.48, 1.0);
}

function buildTrackSlopeSegments(profileId: string): readonly TrackSlopeSegment[] {
  const intensity = resolveBiomeSlopeIntensity(profileId);
  const segments: TrackSlopeSegment[] = [];
  let prng = hashTrackCurveSeed(`${profileId}_RELIEF_25D`);
  const rand01 = (): number => {
    prng = nextCurvePrng(prng);
    return (prng >>> 0) / 4294967296;
  };

  // Mantém a reta de largada plana para leitura limpa do grid
  let cursor = 180;
  segments.push({
    startMeters: 0,
    endMeters: cursor,
    kind: 'flat',
    peakGrade: 0,
    descentGrade: 0,
    transitionMeters: 50,
    isSharpCrest: false,
  });

  const cycleEnd = TRACK_CURVE_CYCLE_METERS;
  let patternStep = Math.floor(rand01() * 3);

  while (cursor < cycleEnd - 360) {
    const remaining = cycleEnd - cursor;
    const mod = patternStep % 4;
    patternStep += 1;

    if (mod === 0) {
      // Subida longa com rampa suave
      const len = Math.min(remaining - 180, Math.round(280 + rand01() * 190));
      if (len < 160) break;
      const grade = SLOPE_MAX_GRADE * clampCurve(intensity * (0.68 + rand01() * 0.32), 0.38, 1.0);
      segments.push({
        startMeters: cursor,
        endMeters: cursor + len,
        kind: 'climb',
        peakGrade: grade,
        descentGrade: 0,
        transitionMeters: Math.round(len * 0.28),
        isSharpCrest: false,
      });
      cursor += len;
    } else if (mod === 1) {
      // Crista pronunciada: transição direta de subida para descida
      const len = Math.min(remaining - 180, Math.round(300 + rand01() * 150));
      if (len < 180) break;
      const climbFrac = clampCurve(intensity * (0.72 + rand01() * 0.28), 0.42, 1.0);
      const dropFrac = clampCurve(intensity * (0.74 + rand01() * 0.26), 0.45, 1.0);
      const sharp = (climbFrac + dropFrac) * 0.5 >= 0.56;
      segments.push({
        startMeters: cursor,
        endMeters: cursor + len,
        kind: 'crest',
        peakGrade: SLOPE_MAX_GRADE * climbFrac,
        descentGrade: -SLOPE_MAX_GRADE * dropFrac,
        transitionMeters: Math.round(len * 0.22),
        isSharpCrest: sharp,
      });
      cursor += len;
    } else if (mod === 2) {
      // Descida rápida embalando velocidade
      const len = Math.min(remaining - 180, Math.round(250 + rand01() * 180));
      if (len < 150) break;
      const grade = -SLOPE_MAX_GRADE * clampCurve(intensity * (0.66 + rand01() * 0.34), 0.38, 1.0);
      segments.push({
        startMeters: cursor,
        endMeters: cursor + len,
        kind: 'descent',
        peakGrade: grade,
        descentGrade: 0,
        transitionMeters: Math.round(len * 0.28),
        isSharpCrest: false,
      });
      cursor += len;
    } else {
      // Trecho plano para respiro visual e leitura de tráfego
      const len = Math.min(remaining - 180, Math.round(190 + rand01() * 170));
      if (len < 120) break;
      segments.push({
        startMeters: cursor,
        endMeters: cursor + len,
        kind: 'flat',
        peakGrade: 0,
        descentGrade: 0,
        transitionMeters: 50,
        isSharpCrest: false,
      });
      cursor += len;
    }

    // Insere curto respiro plano entre grandes blocos de relevo (~45% das transições)
    if (mod !== 3 && rand01() < 0.48 && cursor < cycleEnd - 420) {
      const restLen = Math.round(140 + rand01() * 130);
      segments.push({
        startMeters: cursor,
        endMeters: cursor + restLen,
        kind: 'flat',
        peakGrade: 0,
        descentGrade: 0,
        transitionMeters: 45,
        isSharpCrest: false,
      });
      cursor += restLen;
    }
  }

  if (cursor < cycleEnd) {
    segments.push({
      startMeters: cursor,
      endMeters: cycleEnd,
      kind: 'flat',
      peakGrade: 0,
      descentGrade: 0,
      transitionMeters: 50,
      isSharpCrest: false,
    });
  }

  return segments;
}

function getTrackSlopeSegments(trackId: string | number): readonly TrackSlopeSegment[] {
  const profileId = formatSectorProfileId(trackId);
  let cached = SLOPE_SEGMENT_CACHE.get(profileId);
  if (!cached) {
    cached = buildTrackSlopeSegments(profileId);
    SLOPE_SEGMENT_CACHE.set(profileId, cached);
  }
  return cached;
}

function findSlopeSegmentIndexAtCycleMeters(
  segments: readonly TrackSlopeSegment[],
  cycleMeters: number
): number {
  let lo = 0;
  let hi = segments.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const seg = segments[mid];
    if (cycleMeters < seg.startMeters) {
      hi = mid - 1;
    } else if (cycleMeters >= seg.endMeters) {
      lo = mid + 1;
    } else {
      return mid;
    }
  }
  return segments.length - 1;
}

/**
 * Função pura determinística de inclinação vertical da pista em função da distância percorrida.
 * Retorna valor suave entre -SLOPE_MAX_GRADE (descida) e +SLOPE_MAX_GRADE (subida),
 * variando conforme o setor/bioma e sem alocar memória por frame.
 */
export function getRoadSlopeAtDistance(
  distanceMeters: number,
  trackId: string | number = 'S01'
): number {
  if (isRioCircuitTrack(trackId)) {
    return getRioSlopeGrade(distanceMeters);
  }
  if (!Number.isFinite(distanceMeters) || distanceMeters < 180) {
    return 0;
  }

  const segments = getTrackSlopeSegments(trackId);
  const cycleMeters =
    ((distanceMeters % TRACK_CURVE_CYCLE_METERS) + TRACK_CURVE_CYCLE_METERS) %
    TRACK_CURVE_CYCLE_METERS;
  const seg = segments[findSlopeSegmentIndexAtCycleMeters(segments, cycleMeters)];
  if (!seg || seg.kind === 'flat') {
    return 0;
  }

  const segLen = Math.max(1, seg.endMeters - seg.startMeters);
  const localDist = cycleMeters - seg.startMeters;
  let launchEnvelope = 1;
  if (distanceMeters < 260) {
    launchEnvelope = smoothstep01((distanceMeters - 180) / 80);
  }

  if (seg.kind === 'crest') {
    const halfLen = segLen * 0.5;
    if (localDist < halfLen) {
      // Primeira metade: sobe suave até o pico e transita suavemente a 0 no topo da crista
      const t = localDist / halfLen;
      const env = t < 0.35
        ? smoothstep01(t / 0.35)
        : 1 - smoothstep01((t - 0.35) / 0.65);
      return clampCurve(seg.peakGrade * env * launchEnvelope, -SLOPE_MAX_GRADE, SLOPE_MAX_GRADE);
    }
    // Segunda metade: cai do topo da crista (0) para descida acentuada e nivela ao final
    const t = (localDist - halfLen) / Math.max(1, segLen - halfLen);
    const env = t < 0.42
      ? smoothstep01(t / 0.42)
      : 1 - smoothstep01((t - 0.42) / 0.58);
    return clampCurve(seg.descentGrade * env * launchEnvelope, -SLOPE_MAX_GRADE, SLOPE_MAX_GRADE);
  }

  const trans = Math.min(seg.transitionMeters, segLen * 0.45);
  let weight = 1;
  if (localDist < trans) {
    weight = smoothstep01(localDist / trans);
  } else if (localDist > segLen - trans) {
    weight = smoothstep01((segLen - localDist) / trans);
  }
  return clampCurve(seg.peakGrade * weight * launchEnvelope, -SLOPE_MAX_GRADE, SLOPE_MAX_GRADE);
}

/**
 * Retorna marcadores determinísticos em cache para placas de alerta (~160m antes)
 * das cristas acentuadas do setor, indicando se há curva logo após a descida.
 */
export function getTrackCrestSignMarkers(trackId: string | number): readonly CrestSignMarker[] {
  const profileId = formatSectorProfileId(trackId);
  const cached = CREST_SIGN_CACHE.get(profileId);
  if (cached) return cached;

  const segments = getTrackSlopeSegments(profileId);
  const markers: CrestSignMarker[] = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.kind !== 'crest' || !seg.isSharpCrest) continue;
    const crestMid = (seg.startMeters + seg.endMeters) * 0.5;
    const signDist =
      (((crestMid - 160) % TRACK_CURVE_CYCLE_METERS) + TRACK_CURVE_CYCLE_METERS) %
      TRACK_CURVE_CYCLE_METERS;
    const dropStrength = clampCurve(
      (Math.abs(seg.peakGrade) + Math.abs(seg.descentGrade)) / (SLOPE_MAX_GRADE * 2),
      0,
      1
    );
    const curveAtCrest = getTrackCurvatureAtDistance(profileId, crestMid + 85, false);
    const curveFarther = getTrackCurvatureAtDistance(profileId, crestMid + 145, false);
    const dominantCurve =
      Math.abs(curveAtCrest) >= Math.abs(curveFarther) ? curveAtCrest : curveFarther;
    const hasCurveAfter = Math.abs(dominantCurve) >= 0.45;
    const curveDirectionAfter: -1 | 0 | 1 = hasCurveAfter
      ? dominantCurve > 0
        ? 1
        : -1
      : 0;
    markers.push({
      crestDistanceMeters: crestMid,
      signDistanceMeters: signDist,
      dropStrength,
      hasCurveAfter,
      curveDirectionAfter,
    });
  }

  CREST_SIGN_CACHE.set(profileId, markers);
  return markers;
}

