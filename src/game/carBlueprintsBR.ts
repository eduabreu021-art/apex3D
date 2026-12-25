/**
 * Banco de Dados CAD & Telemetria Real — 12 Clássicos Brasileiros (S2-C.01)
 *
 * Todas as dimensões lineares estão estritamente em metros (m), com fechamento
 * longitudinal exato: FO + WB + RO === L e centro de cubo Y_hub === Rw.
 * Convenção de eixos do jogo: -Z = frente, +Z = traseira, +Y = cima, -X = esquerda.
 */

export type BrazilianCarId =
  | 'gol_gti_1993'
  | 'voyage_sport_1994'
  | 'santana_executivo_1990'
  | 'opala_ss_1976'
  | 'omega_cd_1996'
  | 'vectra_challenge_2001'
  | 'astra_gsi_2003'
  | 'corsa_gsi_1996'
  | 'golf_gti_mk4_2004'
  | 'palio_sporting_2015'
  | 'escort_xr3_1990'
  | 'up_tsi_2017';

export type CarArchetype =
  | 'hatch_sport'
  | 'sedan_3box'
  | 'fastback_muscle'
  | 'city_micro_hatch';

export type DrivetrainLayout = 'FWD' | 'RWD';

export interface CarColorOption {
  readonly name: string;
  readonly hex: string;
}

export interface CarAntiCloneProfile {
  /** Relação largura do teto / largura da carroçaria (ex.: ~0.85 no VW BX quadrado) */
  readonly roofWidthRatio: number;
  /** Fração do comprimento ocupada pelo capô dianteiro */
  readonly hoodLengthRatio: number;
  /** Altura relativa da linha de cintura (beltline / H) */
  readonly beltlineHeightRatio: number;
  /** Inclinação da coluna A em graus a partir da horizontal */
  readonly aPillarDeg: number;
  /** Inclinação do vidro traseiro / coluna C em graus a partir da horizontal */
  readonly cPillarDeg: number;
  /** Assinatura frontal anti-clone */
  readonly frontSignature:
    | 'vw_chinesinha_quadrado'
    | 'vw_executivo_duplo'
    | 'gm_round_dual_muscle'
    | 'gm_aero_90s'
    | 'gm_wedge_2000s'
    | 'vw_golf_mk4_flush'
    | 'fiat_sporting_split'
    | 'ford_xr3_aero'
    | 'vw_up_smiling_clean';
  /** Assinatura traseira anti-clone (foco principal da chase-cam) */
  readonly rearSignature:
    | 'gol_gti_fume_plate_center'
    | 'voyage_3box_trunk_plate'
    | 'santana_wide_horizontal'
    | 'opala_quad_round_fastback'
    | 'omega_wraparound_exec'
    | 'vectra_clean_deck_spoiler'
    | 'astra_gsi_high_tail'
    | 'corsa_vertical_corner_lamps'
    | 'golf_mk4_smoked_block'
    | 'palio_high_vertical_pillars'
    | 'escort_xr3_biplane_wing'
    | 'up_black_glass_hatch';
  /** Posição vertical da placa traseira ('hatch_center' = entre lanternas, 'bumper_recess' = para-choque) */
  readonly rearPlateMount: 'hatch_center' | 'trunk_center' | 'bumper_recess';
  /** Estilo da roda 3D */
  readonly wheelStyle:
    | 'orbital_14'
    | 'bbs_mesh_14'
    | 'ss_steel_mag_14'
    | 'omega_diamond_15'
    | 'gsi_5spoke_15'
    | 'golf_montreal_16'
    | 'sporting_twin5_16'
    | 'xr3_teardrop_14'
    | 'up_turbine_15';
  /** Friso colorido contínuo nos para-choques/laterais (null se ausente) */
  readonly accentStripeHex: string | null;
  /** Aplique lateral inferior contrastante ("borrachão") */
  readonly lowerCladdingHex: string | null;
  /** Posição do escape traseiro */
  readonly exhaustLayout: 'single_left' | 'single_right' | 'dual_left' | 'dual_split';
  /** Possui aerofólio traseiro de fábrica */
  readonly hasRearSpoiler: boolean;
}

export interface CarPhysicsTelemetry {
  /** Massa em ordem de marcha (kg) */
  readonly massKg: number;
  readonly drivetrain: DrivetrainLayout;
  /** Potência de catálogo (cv) */
  readonly powerCv: number;
  /** Potência líquida real (cv), relevante para SAE bruto dos anos 70 */
  readonly powerNetCv: number;
  /** Torque máximo (Nm) */
  readonly torqueNm: number;
  /** Velocidade máxima real de fábrica (km/h) */
  readonly vMaxKmh: number;
  /** Coeficiente de arrasto aerodinâmico */
  readonly dragCx: number;
  /** Ângulo máximo de esterçamento dianteiro em graus */
  readonly maxSteerDeg: number;
  /** Curso útil de compressão da suspensão (m) */
  readonly suspensionTravelM: number;
}

export interface CarBlueprintSpec {
  readonly id: BrazilianCarId;
  readonly catalogIndex: number;
  readonly displayName: string;
  readonly brand: string;
  readonly year: number;
  readonly archetype: CarArchetype;
  /** Comprimento total (m) — estritamente FO + WB + RO */
  readonly L: number;
  /** Largura sem espelhos (m) */
  readonly W: number;
  /** Largura com espelhos (m) */
  readonly Wm: number;
  /** Altura total (m) */
  readonly H: number;
  /** Entre-eixos (m) */
  readonly WB: number;
  /** Bitola dianteira centro-a-centro dos pneus (m) */
  readonly TrF: number;
  /** Bitola traseira centro-a-centro dos pneus (m) */
  readonly TrR: number;
  /** Balanço dianteiro (m) */
  readonly FO: number;
  /** Balanço traseiro (m) */
  readonly RO: number;
  /** Vão livre do solo (m) */
  readonly GC: number;
  /** Raio externo do pneu (m) — igual a Y_hub */
  readonly Rw: number;
  /** Largura da banda de rodagem do pneu (m) */
  readonly Wt: number;
  /** Altura do centro do cubo sobre o asfalto (m) — estritamente === Rw */
  readonly yHub: number;
  /** Paleta oficial de 3 cores reais de catálogo (cor 0 = padrão de estreia) */
  readonly colors: readonly [CarColorOption, CarColorOption, CarColorOption];
  readonly antiClone: CarAntiCloneProfile;
  readonly telemetry: CarPhysicsTelemetry;
  /** Texto da placa traseira brasileira clássica */
  readonly defaultPlateText: string;
}

export const CAR_BLUEPRINTS_BR: Readonly<Record<BrazilianCarId, CarBlueprintSpec>> = {
  gol_gti_1993: {
    id: 'gol_gti_1993',
    catalogIndex: 1,
    displayName: 'VW Gol GTI Quadrado 1993',
    brand: 'Volkswagen',
    year: 1993,
    archetype: 'hatch_sport',
    L: 3.849,
    W: 1.601,
    Wm: 1.795,
    H: 1.350,
    WB: 2.358,
    TrF: 1.364,
    TrR: 1.384,
    FO: 0.815,
    RO: 0.676,
    GC: 0.130,
    Rw: 0.2888,
    Wt: 0.185,
    yHub: 0.2888,
    colors: [
      { name: 'Amarelo Sunny', hex: '#E5C100' },
      { name: 'Vermelho Colorado', hex: '#B21E24' },
      { name: 'Cinza Spectrus', hex: '#5F666D' },
    ],
    antiClone: {
      roofWidthRatio: 0.85,
      hoodLengthRatio: 0.29,
      beltlineHeightRatio: 0.54,
      aPillarDeg: 50,
      cPillarDeg: 58,
      frontSignature: 'vw_chinesinha_quadrado',
      rearSignature: 'gol_gti_fume_plate_center',
      rearPlateMount: 'hatch_center',
      wheelStyle: 'orbital_14',
      accentStripeHex: '#D61F26',
      lowerCladdingHex: '#2B3038',
      exhaustLayout: 'single_left',
      hasRearSpoiler: true,
    },
    telemetry: {
      massKg: 1025,
      drivetrain: 'FWD',
      powerCv: 112,
      powerNetCv: 112,
      torqueNm: 171.6,
      vMaxKmh: 185,
      dragCx: 0.43,
      maxSteerDeg: 28,
      suspensionTravelM: 0.035,
    },
    defaultPlateText: 'GTI-1993',
  },

  voyage_sport_1994: {
    id: 'voyage_sport_1994',
    catalogIndex: 2,
    displayName: 'VW Voyage Sport 1994',
    brand: 'Volkswagen',
    year: 1994,
    archetype: 'sedan_3box',
    L: 4.072,
    W: 1.601,
    Wm: 1.795,
    H: 1.349,
    WB: 2.358,
    TrF: 1.350,
    TrR: 1.370,
    FO: 0.815,
    RO: 0.899,
    GC: 0.135,
    Rw: 0.2888,
    Wt: 0.185,
    yHub: 0.2888,
    colors: [
      { name: 'Branco Star', hex: '#EFECE6' },
      { name: 'Vermelho Dakar', hex: '#A81D24' },
      { name: 'Preto Universal', hex: '#15171A' },
    ],
    antiClone: {
      roofWidthRatio: 0.84,
      hoodLengthRatio: 0.275,
      beltlineHeightRatio: 0.54,
      aPillarDeg: 50,
      cPillarDeg: 56,
      frontSignature: 'vw_chinesinha_quadrado',
      rearSignature: 'voyage_3box_trunk_plate',
      rearPlateMount: 'trunk_center',
      wheelStyle: 'bbs_mesh_14',
      accentStripeHex: '#C91D24',
      lowerCladdingHex: '#252930',
      exhaustLayout: 'single_left',
      hasRearSpoiler: true,
    },
    telemetry: {
      massKg: 945,
      drivetrain: 'FWD',
      powerCv: 99,
      powerNetCv: 99,
      torqueNm: 146.1,
      vMaxKmh: 171,
      dragCx: 0.43,
      maxSteerDeg: 28,
      suspensionTravelM: 0.035,
    },
    defaultPlateText: 'VOY-1994',
  },

  santana_executivo_1990: {
    id: 'santana_executivo_1990',
    catalogIndex: 3,
    displayName: 'VW Santana Executivo 1990',
    brand: 'Volkswagen',
    year: 1990,
    archetype: 'sedan_3box',
    L: 4.527,
    W: 1.695,
    Wm: 1.895,
    H: 1.402,
    WB: 2.550,
    TrF: 1.414,
    TrR: 1.422,
    FO: 0.895,
    RO: 1.082,
    GC: 0.145,
    Rw: 0.2948,
    Wt: 0.195,
    yHub: 0.2948,
    colors: [
      { name: 'Vermelho Merlot', hex: '#6E1A22' },
      { name: 'Azul Báltico', hex: '#1C355E' },
      { name: 'Preto Ônix', hex: '#191C20' },
    ],
    antiClone: {
      roofWidthRatio: 0.82,
      hoodLengthRatio: 0.285,
      beltlineHeightRatio: 0.55,
      aPillarDeg: 47,
      cPillarDeg: 52,
      frontSignature: 'vw_executivo_duplo',
      rearSignature: 'santana_wide_horizontal',
      rearPlateMount: 'trunk_center',
      wheelStyle: 'bbs_mesh_14',
      accentStripeHex: '#C5B07A',
      lowerCladdingHex: '#23262C',
      exhaustLayout: 'dual_left',
      hasRearSpoiler: true,
    },
    telemetry: {
      massKg: 1140,
      drivetrain: 'FWD',
      powerCv: 125,
      powerNetCv: 125,
      torqueNm: 191.2,
      vMaxKmh: 182,
      dragCx: 0.38,
      maxSteerDeg: 28,
      suspensionTravelM: 0.035,
    },
    defaultPlateText: 'EX2-1990',
  },

  opala_ss_1976: {
    id: 'opala_ss_1976',
    catalogIndex: 4,
    displayName: 'Chevrolet Opala SS 4100 1976',
    brand: 'Chevrolet',
    year: 1976,
    archetype: 'fastback_muscle',
    L: 4.671,
    W: 1.758,
    Wm: 1.918,
    H: 1.359,
    WB: 2.667,
    TrF: 1.410,
    TrR: 1.410,
    FO: 0.834,
    RO: 1.170,
    GC: 0.150,
    Rw: 0.3143,
    Wt: 0.195,
    yHub: 0.3143,
    colors: [
      { name: 'Amarelo Trigo', hex: '#E3B622' },
      { name: 'Vermelho Vermillion', hex: '#B8251E' },
      { name: 'Azul Danúbio', hex: '#2A5F9E' },
    ],
    antiClone: {
      roofWidthRatio: 0.77,
      hoodLengthRatio: 0.335,
      beltlineHeightRatio: 0.56,
      aPillarDeg: 44,
      cPillarDeg: 32,
      frontSignature: 'gm_round_dual_muscle',
      rearSignature: 'opala_quad_round_fastback',
      rearPlateMount: 'bumper_recess',
      wheelStyle: 'ss_steel_mag_14',
      accentStripeHex: '#15171A',
      lowerCladdingHex: null,
      exhaustLayout: 'dual_left',
      hasRearSpoiler: false,
    },
    telemetry: {
      massKg: 1172,
      drivetrain: 'RWD',
      powerCv: 171,
      powerNetCv: 153,
      torqueNm: 318.7,
      vMaxKmh: 190,
      dragCx: 0.435,
      maxSteerDeg: 28,
      suspensionTravelM: 0.038,
    },
    defaultPlateText: 'SS6-1976',
  },

  omega_cd_1996: {
    id: 'omega_cd_1996',
    catalogIndex: 5,
    displayName: 'Chevrolet Omega CD 4.1 1996',
    brand: 'Chevrolet',
    year: 1996,
    archetype: 'sedan_3box',
    L: 4.738,
    W: 1.760,
    Wm: 1.933,
    H: 1.445,
    WB: 2.730,
    TrF: 1.461,
    TrR: 1.478,
    FO: 0.898,
    RO: 1.110,
    GC: 0.156,
    Rw: 0.3135,
    Wt: 0.205,
    yHub: 0.3135,
    colors: [
      { name: 'Azul Cezanne', hex: '#1D3C5C' },
      { name: 'Vermelho Goya', hex: '#731C26' },
      { name: 'Preto Liszt', hex: '#141619' },
    ],
    antiClone: {
      roofWidthRatio: 0.78,
      hoodLengthRatio: 0.295,
      beltlineHeightRatio: 0.56,
      aPillarDeg: 39,
      cPillarDeg: 40,
      frontSignature: 'gm_aero_90s',
      rearSignature: 'omega_wraparound_exec',
      rearPlateMount: 'trunk_center',
      wheelStyle: 'omega_diamond_15',
      accentStripeHex: null,
      lowerCladdingHex: '#20242A',
      exhaustLayout: 'dual_left',
      hasRearSpoiler: false,
    },
    telemetry: {
      massKg: 1505,
      drivetrain: 'RWD',
      powerCv: 168,
      powerNetCv: 168,
      torqueNm: 285.4,
      vMaxKmh: 215,
      dragCx: 0.30,
      maxSteerDeg: 28,
      suspensionTravelM: 0.036,
    },
    defaultPlateText: 'OMG-4100',
  },

  vectra_challenge_2001: {
    id: 'vectra_challenge_2001',
    catalogIndex: 6,
    displayName: 'Chevrolet Vectra Challenge 2001',
    brand: 'Chevrolet',
    year: 2001,
    archetype: 'sedan_3box',
    L: 4.495,
    W: 1.707,
    Wm: 1.841,
    H: 1.415,
    WB: 2.640,
    TrF: 1.484,
    TrR: 1.470,
    FO: 0.857,
    RO: 0.998,
    GC: 0.129,
    Rw: 0.3160,
    Wt: 0.205,
    yHub: 0.3160,
    colors: [
      { name: 'Cinza Virgo', hex: '#6B7785' },
      { name: 'Prata Escuna', hex: '#BDC3C7' },
      { name: 'Azul Araruama', hex: '#1B2E4B' },
    ],
    antiClone: {
      roofWidthRatio: 0.77,
      hoodLengthRatio: 0.285,
      beltlineHeightRatio: 0.57,
      aPillarDeg: 37,
      cPillarDeg: 38,
      frontSignature: 'gm_wedge_2000s',
      rearSignature: 'vectra_clean_deck_spoiler',
      rearPlateMount: 'trunk_center',
      wheelStyle: 'gsi_5spoke_15',
      accentStripeHex: null,
      lowerCladdingHex: null,
      exhaustLayout: 'single_left',
      hasRearSpoiler: true,
    },
    telemetry: {
      massKg: 1345,
      drivetrain: 'FWD',
      powerCv: 138,
      powerNetCv: 138,
      torqueNm: 203.0,
      vMaxKmh: 205,
      dragCx: 0.28,
      maxSteerDeg: 28,
      suspensionTravelM: 0.034,
    },
    defaultPlateText: 'VEC-2001',
  },

  astra_gsi_2003: {
    id: 'astra_gsi_2003',
    catalogIndex: 7,
    displayName: 'Chevrolet Astra GSi 2003',
    brand: 'Chevrolet',
    year: 2003,
    archetype: 'hatch_sport',
    L: 4.266,
    W: 1.709,
    Wm: 1.989,
    H: 1.431,
    WB: 2.614,
    TrF: 1.484,
    TrR: 1.460,
    FO: 0.919,
    RO: 0.733,
    GC: 0.115,
    Rw: 0.3160,
    Wt: 0.205,
    yHub: 0.3160,
    colors: [
      { name: 'Vermelho Lyra', hex: '#9C1B22' },
      { name: 'Prata Polaris', hex: '#BDC3C7' },
      { name: 'Preto Liszt', hex: '#141619' },
    ],
    antiClone: {
      roofWidthRatio: 0.78,
      hoodLengthRatio: 0.28,
      beltlineHeightRatio: 0.58,
      aPillarDeg: 36,
      cPillarDeg: 47,
      frontSignature: 'gm_wedge_2000s',
      rearSignature: 'astra_gsi_high_tail',
      rearPlateMount: 'bumper_recess',
      wheelStyle: 'gsi_5spoke_15',
      accentStripeHex: null,
      lowerCladdingHex: null,
      exhaustLayout: 'single_left',
      hasRearSpoiler: true,
    },
    telemetry: {
      massKg: 1180,
      drivetrain: 'FWD',
      powerCv: 136,
      powerNetCv: 136,
      torqueNm: 188.3,
      vMaxKmh: 203,
      dragCx: 0.30,
      maxSteerDeg: 28,
      suspensionTravelM: 0.032,
    },
    defaultPlateText: 'GSI-2003',
  },

  corsa_gsi_1996: {
    id: 'corsa_gsi_1996',
    catalogIndex: 8,
    displayName: 'Chevrolet Corsa GSi 16V 1996',
    brand: 'Chevrolet',
    year: 1996,
    archetype: 'hatch_sport',
    L: 3.729,
    W: 1.608,
    Wm: 1.768,
    H: 1.388,
    WB: 2.443,
    TrF: 1.387,
    TrR: 1.388,
    FO: 0.720,
    RO: 0.566,
    GC: 0.140,
    Rw: 0.2888,
    Wt: 0.185,
    yHub: 0.2888,
    colors: [
      { name: 'Vermelho Schumann', hex: '#C81F25' },
      { name: 'Branco Mahler', hex: '#ECEEEB' },
      { name: 'Preto Liszt', hex: '#141619' },
    ],
    antiClone: {
      roofWidthRatio: 0.77,
      hoodLengthRatio: 0.255,
      beltlineHeightRatio: 0.55,
      aPillarDeg: 41,
      cPillarDeg: 58,
      frontSignature: 'gm_aero_90s',
      rearSignature: 'corsa_vertical_corner_lamps',
      rearPlateMount: 'bumper_recess',
      wheelStyle: 'gsi_5spoke_15',
      accentStripeHex: null,
      lowerCladdingHex: null,
      exhaustLayout: 'single_left',
      hasRearSpoiler: true,
    },
    telemetry: {
      massKg: 999,
      drivetrain: 'FWD',
      powerCv: 108,
      powerNetCv: 108,
      torqueNm: 145.1,
      vMaxKmh: 192,
      dragCx: 0.34,
      maxSteerDeg: 28,
      suspensionTravelM: 0.035,
    },
    defaultPlateText: 'COR-1996',
  },

  golf_gti_mk4_2004: {
    id: 'golf_gti_mk4_2004',
    catalogIndex: 9,
    displayName: 'VW Golf GTI 1.8T Mk4 2004',
    brand: 'Volkswagen',
    year: 2004,
    archetype: 'hatch_sport',
    L: 4.149,
    W: 1.735,
    Wm: 2.018,
    H: 1.459,
    WB: 2.515,
    TrF: 1.513,
    TrR: 1.494,
    FO: 0.862,
    RO: 0.772,
    GC: 0.135,
    Rw: 0.3160,
    Wt: 0.205,
    yHub: 0.3160,
    colors: [
      { name: 'Prata Reflex', hex: '#C2C7CC' },
      { name: 'Preto Magic', hex: '#121417' },
      { name: 'Azul Indigo', hex: '#1E498A' },
    ],
    antiClone: {
      roofWidthRatio: 0.80,
      hoodLengthRatio: 0.27,
      beltlineHeightRatio: 0.58,
      aPillarDeg: 40,
      cPillarDeg: 57,
      frontSignature: 'vw_golf_mk4_flush',
      rearSignature: 'golf_mk4_smoked_block',
      rearPlateMount: 'bumper_recess',
      wheelStyle: 'golf_montreal_16',
      accentStripeHex: null,
      lowerCladdingHex: '#1A1D22',
      exhaustLayout: 'dual_left',
      hasRearSpoiler: true,
    },
    telemetry: {
      massKg: 1279,
      drivetrain: 'FWD',
      powerCv: 180,
      powerNetCv: 180,
      torqueNm: 235.4,
      vMaxKmh: 227,
      dragCx: 0.31,
      maxSteerDeg: 28,
      suspensionTravelM: 0.034,
    },
    defaultPlateText: 'MK4-2004',
  },

  palio_sporting_2015: {
    id: 'palio_sporting_2015',
    catalogIndex: 10,
    displayName: 'Fiat Palio Sporting 1.6 16V 2015',
    brand: 'Fiat',
    year: 2015,
    archetype: 'city_micro_hatch',
    L: 3.875,
    W: 1.704,
    Wm: 1.958,
    H: 1.508,
    WB: 2.420,
    TrF: 1.450,
    TrR: 1.444,
    FO: 0.796,
    RO: 0.659,
    GC: 0.139,
    Rw: 0.3105,
    Wt: 0.195,
    yHub: 0.3105,
    colors: [
      { name: 'Amarelo Interlagos', hex: '#EBB915' },
      { name: 'Vermelho Modena', hex: '#C91D22' },
      { name: 'Branco Banchisa', hex: '#F0F1EE' },
    ],
    antiClone: {
      roofWidthRatio: 0.79,
      hoodLengthRatio: 0.245,
      beltlineHeightRatio: 0.59,
      aPillarDeg: 38,
      cPillarDeg: 61,
      frontSignature: 'fiat_sporting_split',
      rearSignature: 'palio_high_vertical_pillars',
      rearPlateMount: 'bumper_recess',
      wheelStyle: 'sporting_twin5_16',
      accentStripeHex: '#D81E24',
      lowerCladdingHex: '#1F2329',
      exhaustLayout: 'dual_left',
      hasRearSpoiler: true,
    },
    telemetry: {
      massKg: 1090,
      drivetrain: 'FWD',
      powerCv: 117,
      powerNetCv: 117,
      torqueNm: 164.8,
      vMaxKmh: 193,
      dragCx: 0.33,
      maxSteerDeg: 28,
      suspensionTravelM: 0.036,
    },
    defaultPlateText: 'PAL-2015',
  },

  escort_xr3_1990: {
    id: 'escort_xr3_1990',
    catalogIndex: 11,
    displayName: 'Ford Escort XR3 1.8 1990',
    brand: 'Ford',
    year: 1990,
    archetype: 'hatch_sport',
    L: 4.062,
    W: 1.640,
    Wm: 1.830,
    H: 1.320,
    WB: 2.402,
    TrF: 1.400,
    TrR: 1.423,
    FO: 0.810,
    RO: 0.850,
    GC: 0.116,
    Rw: 0.2888,
    Wt: 0.185,
    yHub: 0.2888,
    colors: [
      { name: 'Vermelho Verona', hex: '#C8231E' },
      { name: 'Azul Báltico', hex: '#1C4072' },
      { name: 'Branco Diamante', hex: '#EFEFE9' },
    ],
    antiClone: {
      roofWidthRatio: 0.81,
      hoodLengthRatio: 0.285,
      beltlineHeightRatio: 0.55,
      aPillarDeg: 43,
      cPillarDeg: 46,
      frontSignature: 'ford_xr3_aero',
      rearSignature: 'escort_xr3_biplane_wing',
      rearPlateMount: 'hatch_center',
      wheelStyle: 'xr3_teardrop_14',
      accentStripeHex: '#D81F26',
      lowerCladdingHex: '#22262C',
      exhaustLayout: 'single_left',
      hasRearSpoiler: true,
    },
    telemetry: {
      massKg: 990,
      drivetrain: 'FWD',
      powerCv: 99,
      powerNetCv: 99,
      torqueNm: 156.9,
      vMaxKmh: 175,
      dragCx: 0.38,
      maxSteerDeg: 28,
      suspensionTravelM: 0.033,
    },
    defaultPlateText: 'XR3-1990',
  },

  up_tsi_2017: {
    id: 'up_tsi_2017',
    catalogIndex: 12,
    displayName: 'VW up! TSI 2017',
    brand: 'Volkswagen',
    year: 2017,
    archetype: 'city_micro_hatch',
    L: 3.645,
    W: 1.645,
    Wm: 1.910,
    H: 1.504,
    WB: 2.421,
    TrF: 1.423,
    TrR: 1.424,
    FO: 0.625,
    RO: 0.599,
    GC: 0.164,
    Rw: 0.3015,
    Wt: 0.185,
    yHub: 0.3015,
    colors: [
      { name: 'Branco Cristal', hex: '#F2F3F0' },
      { name: 'Preto Ninja', hex: '#121417' },
      { name: 'Vermelho Flash', hex: '#CC1E24' },
    ],
    antiClone: {
      roofWidthRatio: 0.83,
      hoodLengthRatio: 0.215,
      beltlineHeightRatio: 0.58,
      aPillarDeg: 43,
      cPillarDeg: 76,
      frontSignature: 'vw_up_smiling_clean',
      rearSignature: 'up_black_glass_hatch',
      rearPlateMount: 'bumper_recess',
      wheelStyle: 'up_turbine_15',
      accentStripeHex: '#CC1E24',
      lowerCladdingHex: '#181B20',
      exhaustLayout: 'single_left',
      hasRearSpoiler: true,
    },
    telemetry: {
      massKg: 989,
      drivetrain: 'FWD',
      powerCv: 105,
      powerNetCv: 105,
      torqueNm: 164.8,
      vMaxKmh: 184,
      dragCx: 0.367,
      maxSteerDeg: 28,
      suspensionTravelM: 0.036,
    },
    defaultPlateText: 'TSI-2017',
  },
};

export const CAR_BLUEPRINT_LIST: readonly CarBlueprintSpec[] = Object.values(CAR_BLUEPRINTS_BR);

export interface BlueprintClosureAudit {
  readonly id: BrazilianCarId;
  readonly sumM: number;
  readonly lengthM: number;
  readonly errorM: number;
  readonly yHubMatchesRw: boolean;
  readonly ok: boolean;
}

/**
 * Valida o fechamento dimensional exato (FO + WB + RO === L e yHub === Rw) de um blueprint CAD.
 */
export function validateBlueprintClosure(spec: CarBlueprintSpec): BlueprintClosureAudit {
  const sumM = Number((spec.FO + spec.WB + spec.RO).toFixed(6));
  const errorM = Math.abs(sumM - spec.L);
  const yHubMatchesRw = Math.abs(spec.yHub - spec.Rw) < 1e-6;
  return {
    id: spec.id,
    sumM,
    lengthM: spec.L,
    errorM,
    yHubMatchesRw,
    ok: errorM < 1e-6 && yHubMatchesRw,
  };
}
