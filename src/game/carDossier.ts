import { ALL_CARS, BONUS_TRACK_ORDER, LEGENDARY_CAR_IDS, STAGE_ORDER } from './stages';
import { CareerStats } from './stats';
import { AnyTrackId, CarId, CarMasteryStats } from './types';
import { UnlockState } from './unlocks';

export type CarCategory =
  | 'Street Tuner'
  | 'Muscle V8'
  | 'Grupo B Rally'
  | 'Interceptor'
  | 'Protótipo';

export type DrivetrainCode = 'RWD' | 'AWD' | 'FWD';

export interface CarTechSheet {
  id: CarId;
  category: CarCategory;
  engine: string;
  drivetrainCode: DrivetrainCode;
  powerCv: number;
  weightKg: number;
  bio90s: string;
  specialty: string;
}

/**
 * Enciclopédia Técnica Fictícia dos 31 Carros Originais do APEX '96 (zero marcas reais).
 */
export const CAR_DOSSIER_CATALOG: Record<CarId, CarTechSheet> = {
  // === 6 CARROS BASE ===
  apex_gt96: {
    id: 'apex_gt96',
    category: 'Street Tuner',
    engine: '2.6L L6 Biturbo DOHC',
    drivetrainCode: 'AWD',
    powerCv: 410,
    weightKg: 1340,
    bio90s:
      'Capa de todas as revistas de rua em 1996, o APEX GT-96 combina câmbio curto de engate seco com tração integral impecável. É a escola definitiva para dominar trocas LO/HI.',
    specialty: 'Equilíbrio total em curvas velozes e saídas limpas no asfalto molhado.',
  },
  torino_turbo: {
    id: 'torino_turbo',
    category: 'Grupo B Rally',
    engine: '2.0L 4-Cil Turbo 16V',
    drivetrainCode: 'AWD',
    powerCv: 365,
    weightKg: 1120,
    bio90s:
      'Nascido nas especiais de cascalho e adaptado para as avenidas costeiras, este hatch nervoso muda de faixa antes mesmo de o adversário piscar o farol.',
    specialty: 'Agilidade extrema em zigue-zague e chuva intensa.',
  },
  vulcan_v6: {
    id: 'vulcan_v6',
    category: 'Street Tuner',
    engine: '3.2L V6 24V Twin-Scroll',
    drivetrainCode: 'RWD',
    powerCv: 395,
    weightKg: 1380,
    bio90s:
      'Sedã esportivo de traseira solta e vocação noturna. Os preparadores juram que passar fino em caminhões com o Vulcan alimenta seu Nitro como nenhum outro.',
    specialty: 'Drift progressivo e recarga acelerada de NOS em finas.',
  },
  interceptor_rs: {
    id: 'interceptor_rs',
    category: 'Interceptor',
    engine: '3.8L V8 Biturbo Seco',
    drivetrainCode: 'RWD',
    powerCv: 465,
    weightKg: 1410,
    bio90s:
      'Projetado para retas intermináveis de rodovia, sacrifica arrancada curta por uma marcha HI elástica e tanque pressurizado de Nitro de longa duração.',
    specialty: 'Velocidade final elevada e esticadas de Nitro em retas.',
  },
  ironclad_4x4: {
    id: 'ironclad_4x4',
    category: 'Muscle V8',
    engine: '5.9L V8 Bloco Ferro',
    drivetrainCode: 'AWD',
    powerCv: 440,
    weightKg: 1980,
    bio90s:
      'Para-choque de aço maciço e longarinas reforçadas: onde outros freiam, a Ironclad abre caminho jogando carros civis direto na mureta sem perder embalo.',
    specialty: 'Traffic Check pesado e resistência a colisões laterais.',
  },
  cobra_s200: {
    id: 'cobra_s200',
    category: 'Street Tuner',
    engine: '2.2L 4-Cil Aspirado 9.200 RPM',
    drivetrainCode: 'FWD',
    powerCv: 320,
    weightKg: 990,
    bio90s:
      'Roadster peso-pena com direção direta de kart. Nas mãos certas, costura o tráfego denso tirando finas milimétricas sem sequer encostar no freio.',
    specialty: 'Direção cirúrgica e máxima recarga de Nitro em trânsito pesado.',
  },

  // === 24 CARROS LENDÁRIOS ===
  blackbird_v8: {
    id: 'blackbird_v8',
    category: 'Muscle V8',
    engine: '5.8L V8 Blower Mecânico',
    drivetrainCode: 'RWD',
    powerCv: 540,
    weightKg: 1620,
    bio90s:
      'Pintura preto fosco e compressor cromado rasgando o capô. Um caçador de estradas desérticas construído para intimidar rivais no retrovisor.',
    specialty: 'Impactos frontais e laterais de alto dano (+35%).',
  },
  chrono_85: {
    id: 'chrono_85',
    category: 'Protótipo',
    engine: '3.0L V6 Híbrido Indutivo',
    drivetrainCode: 'RWD',
    powerCv: 560,
    weightKg: 1290,
    bio90s:
      'Carroceria em aço escovado com bobinas traseiras de alta tensão. Ao acionar o Nitro, deixa faíscas ciano no asfalto e quebra a barreira dos 470 km/h.',
    specialty: 'Disparo explosivo de Nitro com rastros elétricos.',
  },
  shadow_2000: {
    id: 'shadow_2000',
    category: 'Interceptor',
    engine: 'Turbina Axial Bi-Estágio',
    drivetrainCode: 'AWD',
    powerCv: 590,
    weightKg: 1460,
    bio90s:
      'Equipado com scanner frontal de varredura LED e suspensão eletrônica ativa, devora curvas fechadas como se estivesse preso a trilhos magnéticos.',
    specialty: 'Curva máxima e recuperação instantânea de derrapagens.',
  },
  champs_53: {
    id: 'champs_53',
    category: 'Street Tuner',
    engine: '1.9L Boxer 4 Preparado',
    drivetrainCode: 'RWD',
    powerCv: 345,
    weightKg: 890,
    bio90s:
      'Pequeno no tamanho, gigante na fama das pistas de rua. Sua carroceria estreita atravessa brechas impossíveis e multiplica a pontuação arcade.',
    specialty: 'Passagem em espaços mínimos com +15% de pontuação.',
  },
  dominator_rt: {
    id: 'dominator_rt',
    category: 'Muscle V8',
    engine: '7.0L V8 Hemi Blower',
    drivetrainCode: 'RWD',
    powerCv: 680,
    weightKg: 1710,
    bio90s:
      'Laranja vibrante, capô recortado e torque capaz de torcer o chassi. Feito para empurrar tráfego e moer portas rivais no Door-Grinding.',
    specialty: 'Rei do Traffic Check (98% velocidade retida) e Door-Grinding.',
  },
  ecto_59: {
    id: 'ecto_59',
    category: 'Interceptor',
    engine: '6.4L V8 Comando Bravo',
    drivetrainCode: 'RWD',
    powerCv: 510,
    weightKg: 2140,
    bio90s:
      'Perua clássica convertida em viatura paranormal de resposta rápida, com giroflex azul no teto e chassi blindado que aguenta pancada pesada.',
    specialty: 'Blindagem elevada e bônus extra em Takedowns.',
  },
  akina_86: {
    id: 'akina_86',
    category: 'Street Tuner',
    engine: '1.6L 4-Cil 20V Fórmula',
    drivetrainCode: 'RWD',
    powerCv: 295,
    weightKg: 940,
    bio90s:
      'Lenda das descidas de serra na madrugada. Seu acerto de suspensão anula a força centrífuga nas curvas mais traiçoeiras sem perder 1 km/h.',
    specialty: 'Zero perda de velocidade em curvas e maestria em serra.',
  },
  midnight_devil_z: {
    id: 'midnight_devil_z',
    category: 'Street Tuner',
    engine: '3.1L L6 Biturbo Forjado',
    drivetrainCode: 'RWD',
    powerCv: 640,
    weightKg: 1210,
    bio90s:
      'Famoso nas madrugadas da baía expressa, seu seis-em-linha sopra pressão máxima em marcha HI para engolir supercarros na reta.',
    specialty: 'Velocidade final extrema em marcha HI.',
  },
  silverstone_f1: {
    id: 'silverstone_f1',
    category: 'Protótipo',
    engine: '6.1L V12 Aspirado Ouro',
    drivetrainCode: 'RWD',
    powerCv: 710,
    weightKg: 1140,
    bio90s:
      'Posição central de pilotagem, monocoque em fibra de carbono e cofre forrado a folha de ouro. O padrão absoluto de velocidade pura dos anos 90.',
    specialty: 'Aerodinâmica de pista para quebrar recordes no Time Attack.',
  },
  countach_lp88: {
    id: 'countach_lp88',
    category: 'Street Tuner',
    engine: '5.2L V12 Quadricomando',
    drivetrainCode: 'RWD',
    powerCv: 585,
    weightKg: 1450,
    bio90s:
      'Desenho em cunha radical que decorou o quarto de toda uma geração. Entrega arrancada visceral e presença inconfundível no retrovisor.',
    specialty: 'Aceleração brutal em HI e alta estabilidade em retas.',
  },
  testa_rossa_89: {
    id: 'testa_rossa_89',
    category: 'Street Tuner',
    engine: '4.9L Flat-12 Aspirado',
    drivetrainCode: 'RWD',
    powerCv: 570,
    weightKg: 1510,
    bio90s:
      'Entradas laterais em lâmina e traseira larga de puro glamour mediterrâneo. Une estabilidade em curvas rápidas com bônus de estilo na pontuação.',
    specialty: 'Curvas de alta velocidade e +18% de bônus de pontos.',
  },
  autobahn_konig: {
    id: 'autobahn_konig',
    category: 'Interceptor',
    engine: '5.5L V10 Biturbo Blindado',
    drivetrainCode: 'AWD',
    powerCv: 650,
    weightKg: 1860,
    bio90s:
      'Executivo alemão sem limitador eletrônico. Atravessa tempestades a mais de 450 km/h enquanto absorve pancadas como um carro-forte.',
    specialty: 'Cruzeiro blindado em alta velocidade sob chuva.',
  },
  war_rig_v8: {
    id: 'war_rig_v8',
    category: 'Muscle V8',
    engine: '8.2L V8 Duplo Blower',
    drivetrainCode: 'AWD',
    powerCv: 760,
    weightKg: 2680,
    bio90s:
      'Soldado a maçarico com aço oxidado e aríete frontal. Nas rodovias áridas, nenhum bloqueio policial ou rival resiste ao seu impacto direto.',
    specialty: 'Demolição total e resistência máxima em colisões.',
  },
  cyber_katana: {
    id: 'cyber_katana',
    category: 'Protótipo',
    engine: 'Motor Elétrico Dual-Flux',
    drivetrainCode: 'AWD',
    powerCv: 695,
    weightKg: 1190,
    bio90s:
      'Protótipo experimental saído dos laboratórios neon de Neo-Seoul. Seu sistema de nitro de plasma sustenta pressão máxima 40% mais tempo.',
    specialty: 'Duração estendida de Nitro (+40%) e precisão cirúrgica.',
  },
  havana_cruiser_59: {
    id: 'havana_cruiser_59',
    category: 'Muscle V8',
    engine: '5.7L V8 Carburado Duplo',
    drivetrainCode: 'RWD',
    powerCv: 460,
    weightKg: 1640,
    bio90s:
      'Rabo-de-peixe turquesa restaurado com mecânica de competição sob o capô cromado. Cada ultrapassagem estilosa vale ouro na pontuação.',
    specialty: 'Bônus de +20% pontos e chassi sólido para disputas.',
  },
  siberia_rally_pro: {
    id: 'siberia_rally_pro',
    category: 'Grupo B Rally',
    engine: '2.4L 5-Cil Turbo Anti-Lag',
    drivetrainCode: 'AWD',
    powerCv: 580,
    weightKg: 1090,
    bio90s:
      'Bateria de faróis auxiliares e sistema anti-lag estalando no escapamento. Ignora gelo, chuva e curvas fechadas com tração sobrenatural.',
    specialty: 'Aderência absoluta em chuva/neve e zero perda em curva.',
  },
  enforcer_swat: {
    id: 'enforcer_swat',
    category: 'Interceptor',
    engine: '6.2L V8 Supercharged Tático',
    drivetrainCode: 'AWD',
    powerCv: 630,
    weightKg: 2290,
    bio90s:
      'Unidade tática de interceptação pesada capturada das operações 5★. Combina giroflex ativo com blindagem composta para varrer bloqueios.',
    specialty: 'Empurrão lateral devastador e alta blindagem em fugas.',
  },
  golias_monster: {
    id: 'golias_monster',
    category: 'Muscle V8',
    engine: '9.4L V8 Metanol Blower',
    drivetrainCode: 'AWD',
    powerCv: 920,
    weightKg: 3150,
    bio90s:
      'Pneus gigantescos e suspensão elevada que transformam congestionamentos em pista livre. Peso de impacto absoluto da garagem APEX.',
    specialty: 'Peso máximo de colisão (99% retenção em Traffic Check).',
  },
  phantom_lmp: {
    id: 'phantom_lmp',
    category: 'Protótipo',
    engine: '4.5L V10 Endurance 24h',
    drivetrainCode: 'RWD',
    powerCv: 750,
    weightKg: 920,
    bio90s:
      'Barbatana dorsal estabilizadora e efeito solo de protótipo de 24 horas. Construído especificamente para destruir recordes de Time Attack.',
    specialty: 'Precisão absoluta em Time Attack e câmbio instantâneo.',
  },
  diablo_canyon_gt: {
    id: 'diablo_canyon_gt',
    category: 'Protótipo',
    engine: '6.5L V12 Biturbo Forjado',
    drivetrainCode: 'AWD',
    powerCv: 810,
    weightKg: 1280,
    bio90s:
      'Forjado nos cânions vulcânicos, combina fogo dourado no escapamento com uma combinação rara de hipervelocidade e brutalidade física.',
    specialty: 'Explosão de Nitro dourado e impacto devastador.',
  },
  hyperion_2099: {
    id: 'hyperion_2099',
    category: 'Protótipo',
    engine: 'Turbina Magnética Plasma',
    drivetrainCode: 'AWD',
    powerCv: 980,
    weightKg: 1050,
    bio90s:
      'Conceito futurista que rompe a barreira dos 500 km/h com propulsão de plasma magenta e estabilidade ativa em qualquer raio de curva.',
    specialty: 'Maior impulso de Nitro da frota e velocidade máxima extrema.',
  },
  golden_apex: {
    id: 'golden_apex',
    category: 'Protótipo',
    engine: '3.6L V8 Biturbo Edição Ouro',
    drivetrainCode: 'AWD',
    powerCv: 840,
    weightKg: 1220,
    bio90s:
      `Troféu sobre rodas reservado aos campeões dos ${STAGE_ORDER.length} setores mundiais. Acabamento em ouro 24k, carbono aparente e +25% em toda pontuação.`,
    specialty: 'Prestígio máximo, +25% de pontos e desempenho de elite.',
  },
  nemesis_x1: {
    id: 'nemesis_x1',
    category: 'Interceptor',
    engine: '6.0L V12 Bi-Compressor',
    drivetrainCode: 'AWD',
    powerCv: 880,
    weightKg: 1490,
    bio90s:
      'A máquina lendária dos Chefes Rivais finalmente domada. Mistura blindagem tática com resposta agressiva feita para caçadas implacáveis.',
    specialty: 'Combate de rua total em Perseguição e Fuga Infinita.',
  },
  omega_prototype: {
    id: 'omega_prototype',
    category: 'Protótipo',
    engine: 'Reator Híbrido Tri-Turbina',
    drivetrainCode: 'AWD',
    powerCv: 1050,
    weightKg: 980,
    bio90s:
      `O ápice absoluto da engenharia APEX '96, reservado somente a quem concluiu 100% dos ${STAGE_ORDER.length + BONUS_TRACK_ORDER.length} circuitos. Sem pontos fracos em nenhuma métrica.`,
    specialty: 'Domínio supremo em velocidade, curva, blindagem e Nitro.',
  },
  apex_tricolor: {
    id: 'apex_tricolor',
    category: 'Protótipo',
    engine: '3.8L V8 Biturbo Tricolor Spec',
    drivetrainCode: 'AWD',
    powerCv: 960,
    weightKg: 1120,
    bio90s:
      'Edição comemorativa grená, branco e esmeralda preparada para as serras e túneis da Copa Tricolor na Tijuca. Combina tração integral cirúrgica com bônus máximo de pontos.',
    specialty: 'Troféu de Especial 30 (Serra da Tijuca) · +35% de pontuação.',
  },
};

export function getCarTechSheet(carId: CarId): CarTechSheet {
  return CAR_DOSSIER_CATALOG[carId] ?? CAR_DOSSIER_CATALOG.apex_gt96;
}

export type CareerRank =
  | 'NOVATO'
  | 'PILOTO DE RUA'
  | 'CAÇADOR DE ASFALTO'
  | 'DEMOLIDOR'
  | 'LENDA URBANA'
  | 'MESTRE APEX';

export const CAREER_RANK_ORDER: readonly CareerRank[] = [
  'NOVATO',
  'PILOTO DE RUA',
  'CAÇADOR DE ASFALTO',
  'DEMOLIDOR',
  'LENDA URBANA',
  'MESTRE APEX',
];

export interface CareerRankProgress {
  rank: CareerRank;
  rankIndex: number;
  nextRank: CareerRank | null;
  points: number;
  progressToNextPct: number;
  nextHint: string;
}

/**
 * Automatic progressive career rank based on total km, takedowns, cleared tracks, unlocks & stunts.
 */
export function computeCareerRank(
  stats: CareerStats,
  unlocks: UnlockState
): CareerRankProgress {
  const totalClearedTracks = unlocks.clearedStages.length + unlocks.clearedBonusTracks.length;
  const taRecords = Object.keys(stats.timeAttackBestTimes).length;
  const score =
    Math.floor(stats.totalDistanceKm * 4) +
    stats.takedownsAndPileups * 6 +
    stats.nearMisses * 2 +
    stats.rivalsDefeated * 35 +
    stats.nemesesDefeated * 45 +
    totalClearedTracks * 60 +
    unlocks.unlockedCars.length * 40 +
    taRecords * 25 +
    stats.police5StarEscapes * 50 +
    stats.perfectStuntFlips * 15;

  const thresholds: Array<{ rank: CareerRank; min: number; hint: string }> = [
    { rank: 'NOVATO', min: 0, hint: 'Complete corridas e execute Finas para subir a PILOTO DE RUA.' },
    { rank: 'PILOTO DE RUA', min: 140, hint: 'Acumule Takedowns e vença setores para virar CAÇADOR DE ASFALTO.' },
    { rank: 'CAÇADOR DE ASFALTO', min: 450, hint: 'Derrote Rivais e desbloqueie lendários para alcançar DEMOLIDOR.' },
    { rank: 'DEMOLIDOR', min: 1050, hint: 'Domine setores mundiais e Time Attack para virar LENDA URBANA.' },
    { rank: 'LENDA URBANA', min: 1900, hint: `Conquiste a frota lendária e os ${STAGE_ORDER.length + BONUS_TRACK_ORDER.length} circuitos para se tornar MESTRE APEX.` },
    { rank: 'MESTRE APEX', min: 2650, hint: 'Patente máxima conquistada — Lenda absoluta da rodovia!' },
  ];

  let idx = 0;
  for (let i = thresholds.length - 1; i >= 0; i--) {
    if (score >= thresholds[i].min) {
      idx = i;
      break;
    }
  }

  const current = thresholds[idx];
  const next = idx < thresholds.length - 1 ? thresholds[idx + 1] : null;
  const progressToNextPct = next
    ? Math.max(
        0,
        Math.min(100, Math.round(((score - current.min) / (next.min - current.min)) * 100))
      )
    : 100;

  return {
    rank: current.rank,
    rankIndex: idx,
    nextRank: next ? next.rank : null,
    points: score,
    progressToNextPct,
    nextHint: current.hint,
  };
}

/**
 * Computes overall career completion percentage (0..100%) across:
 * - 25 Legendary Cars unlocked (45% weight)
 * - 30 Tracks completed (35% weight)
 * - 30 Time Attack records established (20% weight)
 */
export function computeOverallCompletionPct(
  stats: CareerStats,
  unlocks: UnlockState
): number {
  const totalTracks = STAGE_ORDER.length + BONUS_TRACK_ORDER.length; // 30
  const clearedTracks = unlocks.clearedStages.length + unlocks.clearedBonusTracks.length;
  const taRecorded = Object.keys(stats.timeAttackBestTimes).length;

  const carRatio = Math.min(1, unlocks.unlockedCars.length / Math.max(1, LEGENDARY_CAR_IDS.length));
  const trackRatio = Math.min(1, clearedTracks / totalTracks);
  const taRatio = Math.min(1, taRecorded / totalTracks);

  const pct = Math.round((carRatio * 0.45 + trackRatio * 0.35 + taRatio * 0.2) * 100);
  return Math.max(0, Math.min(100, pct));
}

export function getCarMastery(stats: CareerStats, carId: CarId): CarMasteryStats {
  const m = stats.carMastery?.[carId];
  return {
    distanceKm: m?.distanceKm ?? 0,
    wins: m?.wins ?? 0,
    takedowns: m?.takedowns ?? 0,
  };
}

export function getFavoriteCar(
  stats: CareerStats
): { carId: CarId; mastery: CarMasteryStats } | null {
  const masteryMap = stats.carMastery;
  if (!masteryMap) return null;
  let bestId: CarId | null = null;
  let bestScore = 0;
  for (const car of ALL_CARS) {
    const m = masteryMap[car.id];
    if (!m) continue;
    const weight = m.distanceKm + m.wins * 12 + m.takedowns * 0.4;
    if (weight > bestScore) {
      bestScore = weight;
      bestId = car.id;
    }
  }
  if (!bestId) return null;
  return { carId: bestId, mastery: getCarMastery(stats, bestId) };
}

export const ALL_30_TRACK_IDS: readonly AnyTrackId[] = [
  ...STAGE_ORDER,
  ...BONUS_TRACK_ORDER,
];

export const ALL_20_TRACK_IDS: readonly AnyTrackId[] = ALL_30_TRACK_IDS;
