import { LANE_COUNT, LANE_WIDTH, ROAD_WIDTH, TrafficCar, TrafficCarKind } from './types';

export type FleetRegionId = 'br' | 'us' | 'eu' | 'jp' | 'desert';

export type RegionalVehicleCategory =
  | 'taxi'
  | 'moto'
  | 'civil_classic'
  | 'civil_modern'
  | 'heavy'
  | 'police';

export interface RegionalVehicleSpec {
  id: string;
  region: FleetRegionId;
  name: string;
  category: RegionalVehicleCategory;
  /** Largura física/visual proporcional na pista (px lógicos) */
  width: number;
  /** Comprimento físico/visual proporcional na pista (px lógicos) */
  height: number;
  /** Massa física de colisão/MTV (1.0 = sedã médio, 0.38 = moto, 2.75 = Caveirão/SWAT) */
  mass: number;
  /** Velocidade base de cruzeiro em km/h (varia ±12% organicamente por veículo no spawn) */
  baseSpeedKmh: number;
  /** Chave de sprite Hi-Bit/regional com fallback automático para os sprites já existentes */
  spriteKey: string;
  /** Índice (1..64) na folha fleet_all_cars.png caso o spriteKey dedicado não esteja carregado */
  fallbackFleetCell: number;
  /** Variante de sprite 16-bit procedural caso nenhuma folha esteja disponível */
  fallbackVariant?: string;
  /** Categoria interna legada para compatibilidade com TrafficCar.kind */
  trafficKind: TrafficCarKind;
  /** Indica se é motocicleta (hitbox estreita, corredor no Brasil, motopatrulha) */
  isMotorcycle?: boolean;
  /** Indica se é ônibus urbano (prioriza faixa da direita e aceleração lenta no Brasil) */
  isBus?: boolean;
  /** Indica se é caminhão Dekotora iluminado raro à noite no Japão */
  isDekotoraNight?: boolean;
  /** Indica se é carreta tanque / road train longo */
  isTankerOrRoadTrain?: boolean;
  /** Faixa de estrelas de perseguição (★1 a ★5) para unidades policiais */
  minStar?: 1 | 2 | 3 | 4 | 5;
  maxStar?: 1 | 2 | 3 | 4 | 5;
  /** Tier interno policial (1 = patrulha, 2 = interceptador/SUV, 3 = motopatrulha, 4 = Caveirão/SWAT) */
  policeTier?: 1 | 2 | 3 | 4;
  /** HP base para unidades policiais ou veículos especiais */
  baseHp?: number;
  /** Cor de destaque regional (faixa de táxi, neon Dekotora, pintura tática) */
  accentColor?: string;
}

export interface RegionalTrafficCultureConfig {
  region: FleetRegionId;
  label: string;
  /** Variação orgânica de velocidade (±12%) no spawn para evitar filas robóticas */
  speedVariationPct: number;
  /** Multiplicador de densidade do tráfego civil (ex.: Japão mais denso com Kei cars estreitos) */
  densityMultiplier: number;
  /** Motos trafegam próximas à linha divisória (corredor) com hitbox estreita */
  motoLaneSplittingCorredor: boolean;
  /** Táxis mudam de faixa com mais frequência após dar seta rápida */
  frequentTaxiLaneChanges: boolean;
  /** Faixa da esquerda visivelmente mais rápida (estilo Autobahn) */
  autobahnFastLeftLane: boolean;
  /** Pesados restritos prioritariamente à faixa da direita */
  heavyStrictRightLane: boolean;
  /** Tempo de seta âmbar piscando antes de iniciar o movimento lateral (~0.7s) */
  turnSignalLeadSec: number;
}

export const REGIONAL_TRAFFIC_CULTURE: Record<FleetRegionId, RegionalTrafficCultureConfig> = {
  br: {
    region: 'br',
    label: 'Brasil (Rio de Janeiro)',
    speedVariationPct: 0.12,
    densityMultiplier: 1.04,
    motoLaneSplittingCorredor: true,
    frequentTaxiLaneChanges: true,
    autobahnFastLeftLane: false,
    heavyStrictRightLane: false,
    turnSignalLeadSec: 0.7,
  },
  us: {
    region: 'us',
    label: 'EUA / Canadá',
    speedVariationPct: 0.12,
    densityMultiplier: 0.98,
    motoLaneSplittingCorredor: false,
    frequentTaxiLaneChanges: false,
    autobahnFastLeftLane: false,
    heavyStrictRightLane: false,
    turnSignalLeadSec: 0.7,
  },
  eu: {
    region: 'eu',
    label: 'Europa (Autobahn / Alpes / Riviera)',
    speedVariationPct: 0.12,
    densityMultiplier: 1.0,
    motoLaneSplittingCorredor: false,
    frequentTaxiLaneChanges: false,
    autobahnFastLeftLane: true,
    heavyStrictRightLane: true,
    turnSignalLeadSec: 0.7,
  },
  jp: {
    region: 'jp',
    label: 'Japão / Hong Kong',
    speedVariationPct: 0.12,
    densityMultiplier: 1.18,
    motoLaneSplittingCorredor: false,
    frequentTaxiLaneChanges: true,
    autobahnFastLeftLane: false,
    heavyStrictRightLane: true,
    turnSignalLeadSec: 0.7,
  },
  desert: {
    region: 'desert',
    label: 'Deserto / Oriente Médio / Outback',
    speedVariationPct: 0.12,
    densityMultiplier: 0.95,
    motoLaneSplittingCorredor: false,
    frequentTaxiLaneChanges: false,
    autobahnFastLeftLane: true,
    heavyStrictRightLane: true,
    turnSignalLeadSec: 0.7,
  },
};

/**
 * Tabela Completa de Frotas Regionais Orgânicas (`br`, `us`, `eu`, `jp`, `desert`)
 * com mescla de clássicos e nova geração, proporções reais e escalada policial ★1 a ★5.
 */
export const REGIONAL_FLEET_TABLE: Record<FleetRegionId, readonly RegionalVehicleSpec[]> = {
  // ============================================================================
  // 1. BRASIL (Rio — S05, S10, S15, S20)
  // ============================================================================
  br: [
    // Táxis Cariocas (Amarelo com faixa azul)
    {
      id: 'br_taxi_spin',
      region: 'br',
      name: 'Táxi Spin Carioca',
      category: 'taxi',
      width: 22,
      height: 35,
      mass: 1.12,
      baseSpeedKmh: 118,
      spriteKey: 'hibit_br_taxi_spin',
      fallbackFleetCell: 45,
      fallbackVariant: 'taxi',
      trafficKind: 'yellow',
      accentColor: '#0284c7',
    },
    {
      id: 'br_taxi_cobalt',
      region: 'br',
      name: 'Táxi Cobalt Rio',
      category: 'taxi',
      width: 22,
      height: 35,
      mass: 1.08,
      baseSpeedKmh: 120,
      spriteKey: 'hibit_br_taxi_cobalt',
      fallbackFleetCell: 45,
      fallbackVariant: 'taxi',
      trafficKind: 'yellow',
      accentColor: '#0284c7',
    },
    {
      id: 'br_taxi_corolla',
      region: 'br',
      name: 'Táxi Corolla Executivo',
      category: 'taxi',
      width: 22,
      height: 36,
      mass: 1.14,
      baseSpeedKmh: 126,
      spriteKey: 'hibit_br_taxi_corolla',
      fallbackFleetCell: 45,
      fallbackVariant: 'taxi',
      trafficKind: 'yellow',
      accentColor: '#0284c7',
    },
    {
      id: 'br_taxi_versa',
      region: 'br',
      name: 'Táxi Versa Carioca',
      category: 'taxi',
      width: 21,
      height: 35,
      mass: 1.05,
      baseSpeedKmh: 119,
      spriteKey: 'hibit_br_taxi_versa',
      fallbackFleetCell: 45,
      fallbackVariant: 'taxi',
      trafficKind: 'yellow',
      accentColor: '#0284c7',
    },
    // Motos (Honda CG 160 / XRE 300 — trafegam no corredor com hitbox estreita)
    {
      id: 'br_moto_cg',
      region: 'br',
      name: 'Honda CG 160 Entrega',
      category: 'moto',
      width: 12,
      height: 25,
      mass: 0.36,
      baseSpeedKmh: 128,
      spriteKey: 'hibit_br_moto_cg',
      fallbackFleetCell: 47,
      fallbackVariant: 'motorcycle',
      trafficKind: 'blue',
      isMotorcycle: true,
    },
    {
      id: 'br_moto_xre',
      region: 'br',
      name: 'Honda XRE 300 Trail',
      category: 'moto',
      width: 13,
      height: 26,
      mass: 0.4,
      baseSpeedKmh: 136,
      spriteKey: 'hibit_br_moto_xre',
      fallbackFleetCell: 48,
      fallbackVariant: 'motorcycle',
      trafficKind: 'blue',
      isMotorcycle: true,
    },
    // Civis Clássicos (Gol Quadrado, Uno c/ escada, Kombi)
    {
      id: 'br_civil_gol',
      region: 'br',
      name: 'VW Gol GTS Clássico',
      category: 'civil_classic',
      width: 20,
      height: 33,
      mass: 0.94,
      baseSpeedKmh: 112,
      spriteKey: 'hibit_br_civil_gol',
      fallbackFleetCell: 33,
      fallbackVariant: 'compact_red',
      trafficKind: 'yellow',
    },
    {
      id: 'br_civil_uno',
      region: 'br',
      name: 'Fiat Uno Mille',
      category: 'civil_classic',
      width: 19,
      height: 32,
      mass: 0.88,
      baseSpeedKmh: 115,
      spriteKey: 'hibit_br_civil_uno',
      fallbackFleetCell: 34,
      fallbackVariant: 'compact_white',
      trafficKind: 'blue',
    },
    {
      id: 'br_civil_kombi',
      region: 'br',
      name: 'VW Kombi Clássica',
      category: 'civil_classic',
      width: 22,
      height: 37,
      mass: 1.28,
      baseSpeedKmh: 98,
      spriteKey: 'hibit_br_civil_kombi',
      fallbackFleetCell: 39,
      fallbackVariant: 'van_white',
      trafficKind: 'yellow',
    },
    // Civis Modernos (Hatches e SUVs nova geração)
    {
      id: 'br_civil_hatch_mod',
      region: 'br',
      name: 'Onix / Polo Turbo',
      category: 'civil_modern',
      width: 21,
      height: 34,
      mass: 1.04,
      baseSpeedKmh: 124,
      spriteKey: 'hibit_br_civil_hatch',
      fallbackFleetCell: 35,
      fallbackVariant: 'sedan_silver',
      trafficKind: 'blue',
    },
    {
      id: 'br_civil_suv_mod',
      region: 'br',
      name: 'Compass / Nivus SUV',
      category: 'civil_modern',
      width: 23,
      height: 36,
      mass: 1.32,
      baseSpeedKmh: 128,
      spriteKey: 'hibit_br_civil_suv',
      fallbackFleetCell: 42,
      fallbackVariant: 'suv_black',
      trafficKind: 'blue',
    },
    // Pesados (Caminhão Bicudo, Baú Moderno, Ônibus Carioca)
    {
      id: 'br_heavy_bicudo',
      region: 'br',
      name: 'Mercedes L-1113 Bicudo',
      category: 'heavy',
      width: 25,
      height: 45,
      mass: 2.35,
      baseSpeedKmh: 90,
      spriteKey: 'hibit_br_heavy_bicudo',
      fallbackFleetCell: 55,
      fallbackVariant: 'delivery_box',
      trafficKind: 'truck',
    },
    {
      id: 'br_heavy_bau',
      region: 'br',
      name: 'VW Delivery Baú Moderno',
      category: 'heavy',
      width: 25,
      height: 44,
      mass: 2.2,
      baseSpeedKmh: 96,
      spriteKey: 'hibit_br_heavy_bau',
      fallbackFleetCell: 56,
      fallbackVariant: 'delivery_box',
      trafficKind: 'truck',
    },
    {
      id: 'br_heavy_onibus',
      region: 'br',
      name: 'Ônibus Urbano Carioca (BRS)',
      category: 'heavy',
      width: 26,
      height: 47,
      mass: 2.55,
      baseSpeedKmh: 86,
      spriteKey: 'hibit_br_heavy_onibus',
      fallbackFleetCell: 53,
      fallbackVariant: 'bus_transit',
      trafficKind: 'truck',
      isBus: true,
    },
    // Polícia RJ: ★1–2 Corolla/Versa PMERJ | ★3 Hilux + XRE Motopatrulha | ★4–5 Caveirão
    {
      id: 'br_police_pmerj_sedan',
      region: 'br',
      name: 'Viatura Corolla/Versa PMERJ',
      category: 'police',
      width: 22,
      height: 36,
      mass: 1.18,
      baseSpeedKmh: 162,
      spriteKey: 'hibit_br_police_pmerj',
      fallbackFleetCell: 49,
      trafficKind: 'police',
      minStar: 1,
      maxStar: 2,
      policeTier: 1,
      baseHp: 90,
    },
    {
      id: 'br_police_xre_moto',
      region: 'br',
      name: 'XRE 300 Motopatrulha RJ',
      category: 'police',
      width: 14,
      height: 27,
      mass: 0.44,
      baseSpeedKmh: 184,
      spriteKey: 'hibit_br_police_xre',
      fallbackFleetCell: 51,
      trafficKind: 'police',
      isMotorcycle: true,
      minStar: 3,
      maxStar: 3,
      policeTier: 3,
      baseHp: 62,
    },
    {
      id: 'br_police_hilux_bope',
      region: 'br',
      name: 'Hilux Patrulha Tática RJ',
      category: 'police',
      width: 24,
      height: 38,
      mass: 1.68,
      baseSpeedKmh: 176,
      spriteKey: 'hibit_br_police_hilux',
      fallbackFleetCell: 50,
      trafficKind: 'police',
      minStar: 3,
      maxStar: 4,
      policeTier: 2,
      baseHp: 135,
    },
    {
      id: 'br_police_caveirao',
      region: 'br',
      name: 'Blindado Caveirão BOPE',
      category: 'police',
      width: 26,
      height: 43,
      mass: 2.85,
      baseSpeedKmh: 168,
      spriteKey: 'hibit_br_police_caveirao',
      fallbackFleetCell: 52,
      trafficKind: 'police',
      minStar: 4,
      maxStar: 5,
      policeTier: 4,
      baseHp: 210,
      accentColor: '#0f172a',
    },
  ],

  // ============================================================================
  // 2. EUA / CANADÁ (S01, S02, S03, S04, S19)
  // ============================================================================
  us: [
    // Táxi Crown Vic / Híbrido
    {
      id: 'us_taxi_crownvic',
      region: 'us',
      name: 'Yellow Cab Crown Victoria',
      category: 'taxi',
      width: 23,
      height: 38,
      mass: 1.26,
      baseSpeedKmh: 120,
      spriteKey: 'hibit_us_taxi_crownvic',
      fallbackFleetCell: 45,
      fallbackVariant: 'taxi',
      trafficKind: 'yellow',
    },
    {
      id: 'us_taxi_hybrid',
      region: 'us',
      name: 'Yellow Cab Camry Hybrid',
      category: 'taxi',
      width: 22,
      height: 36,
      mass: 1.15,
      baseSpeedKmh: 123,
      spriteKey: 'hibit_us_taxi_hybrid',
      fallbackFleetCell: 45,
      fallbackVariant: 'taxi',
      trafficKind: 'yellow',
    },
    // Motos Cruiser
    {
      id: 'us_moto_cruiser',
      region: 'us',
      name: 'V-Twin American Cruiser',
      category: 'moto',
      width: 14,
      height: 27,
      mass: 0.45,
      baseSpeedKmh: 132,
      spriteKey: 'hibit_us_moto_cruiser',
      fallbackFleetCell: 48,
      fallbackVariant: 'motorcycle',
      trafficKind: 'blue',
      isMotorcycle: true,
    },
    // Civis (Sedã Anos 90, Picape Full-Size, SUV) — mais largos e longos
    {
      id: 'us_civil_sedan90',
      region: 'us',
      name: 'Caprice / Taurus 90s Sedan',
      category: 'civil_classic',
      width: 23,
      height: 38,
      mass: 1.24,
      baseSpeedKmh: 116,
      spriteKey: 'hibit_us_civil_sedan90',
      fallbackFleetCell: 36,
      fallbackVariant: 'sedan_silver',
      trafficKind: 'yellow',
    },
    {
      id: 'us_civil_pickup',
      region: 'us',
      name: 'F-150 / Silverado Full-Size',
      category: 'civil_modern',
      width: 24,
      height: 40,
      mass: 1.48,
      baseSpeedKmh: 124,
      spriteKey: 'hibit_us_civil_pickup',
      fallbackFleetCell: 41,
      fallbackVariant: 'pickup_blue',
      trafficKind: 'blue',
    },
    {
      id: 'us_civil_suv',
      region: 'us',
      name: 'Tahoe / Explorer Full-Size SUV',
      category: 'civil_modern',
      width: 24,
      height: 39,
      mass: 1.52,
      baseSpeedKmh: 126,
      spriteKey: 'hibit_us_civil_suv',
      fallbackFleetCell: 42,
      fallbackVariant: 'suv_black',
      trafficKind: 'blue',
    },
    // Pesados (Step Van, Carreta Bicuda)
    {
      id: 'us_heavy_stepvan',
      region: 'us',
      name: 'Parcel Delivery Step Van',
      category: 'heavy',
      width: 25,
      height: 43,
      mass: 2.15,
      baseSpeedKmh: 96,
      spriteKey: 'hibit_us_heavy_stepvan',
      fallbackFleetCell: 55,
      fallbackVariant: 'delivery_box',
      trafficKind: 'truck',
    },
    {
      id: 'us_heavy_semi',
      region: 'us',
      name: 'Peterbilt 379 Carreta Bicuda',
      category: 'heavy',
      width: 26,
      height: 48,
      mass: 2.65,
      baseSpeedKmh: 100,
      spriteKey: 'hibit_us_heavy_semi',
      fallbackFleetCell: 54,
      fallbackVariant: 'bus_transit',
      trafficKind: 'truck',
    },
    // Polícia US: ★1–2 Interceptor P&B | ★3 Charger/Explorer | ★4–5 SWAT Van + Interceptor
    {
      id: 'us_police_bw_interceptor',
      region: 'us',
      name: 'Crown Vic Interceptor P&B',
      category: 'police',
      width: 23,
      height: 38,
      mass: 1.28,
      baseSpeedKmh: 165,
      spriteKey: 'hibit_us_police_bw',
      fallbackFleetCell: 49,
      trafficKind: 'police',
      minStar: 1,
      maxStar: 2,
      policeTier: 1,
      baseHp: 95,
    },
    {
      id: 'us_police_charger_explorer',
      region: 'us',
      name: 'Charger / Explorer Pursuit V8',
      category: 'police',
      width: 24,
      height: 39,
      mass: 1.62,
      baseSpeedKmh: 182,
      spriteKey: 'hibit_us_police_charger',
      fallbackFleetCell: 50,
      trafficKind: 'police',
      minStar: 3,
      maxStar: 4,
      policeTier: 2,
      baseHp: 135,
    },
    {
      id: 'us_police_swat_van',
      region: 'us',
      name: 'SWAT Armored BearCat Van',
      category: 'police',
      width: 26,
      height: 43,
      mass: 2.75,
      baseSpeedKmh: 170,
      spriteKey: 'hibit_us_police_swat',
      fallbackFleetCell: 52,
      trafficKind: 'police',
      minStar: 4,
      maxStar: 5,
      policeTier: 4,
      baseHp: 205,
    },
  ],

  // ============================================================================
  // 3. EUROPA (S06, S07, S08, S09, S18, S21, S22, S24)
  // ============================================================================
  eu: [
    // Táxi Executivo (Marfim/Preto)
    {
      id: 'eu_taxi_exec',
      region: 'eu',
      name: 'E-Class Táxi Executivo',
      category: 'taxi',
      width: 22,
      height: 37,
      mass: 1.22,
      baseSpeedKmh: 132,
      spriteKey: 'hibit_eu_taxi_exec',
      fallbackFleetCell: 45,
      fallbackVariant: 'taxi',
      trafficKind: 'yellow',
    },
    // Motos (Scooter / Naked)
    {
      id: 'eu_moto_scooter',
      region: 'eu',
      name: 'Maxi-Scooter / Naked Euro',
      category: 'moto',
      width: 13,
      height: 25,
      mass: 0.38,
      baseSpeedKmh: 136,
      spriteKey: 'hibit_eu_moto_naked',
      fallbackFleetCell: 47,
      fallbackVariant: 'motorcycle',
      trafficKind: 'blue',
      isMotorcycle: true,
    },
    // Civis (Hatch 90, Perua Autobahn, Compacto)
    {
      id: 'eu_civil_hatch90',
      region: 'eu',
      name: 'Golf GTI / Clio 16V 90s',
      category: 'civil_classic',
      width: 20,
      height: 34,
      mass: 0.98,
      baseSpeedKmh: 126,
      spriteKey: 'hibit_eu_civil_hatch90',
      fallbackFleetCell: 33,
      fallbackVariant: 'compact_red',
      trafficKind: 'yellow',
    },
    {
      id: 'eu_civil_compact',
      region: 'eu',
      name: 'Fiat 500 / Mini Euro Compact',
      category: 'civil_classic',
      width: 19,
      height: 32,
      mass: 0.9,
      baseSpeedKmh: 118,
      spriteKey: 'hibit_eu_civil_compact',
      fallbackFleetCell: 34,
      fallbackVariant: 'compact_white',
      trafficKind: 'yellow',
    },
    {
      id: 'eu_civil_wagon_autobahn',
      region: 'eu',
      name: 'RS4 / M3 Touring Autobahn',
      category: 'civil_modern',
      width: 22,
      height: 37,
      mass: 1.28,
      baseSpeedKmh: 146,
      spriteKey: 'hibit_eu_civil_wagon',
      fallbackFleetCell: 38,
      fallbackVariant: 'wagon_green',
      trafficKind: 'blue',
    },
    // Pesados (Furgão, Caminhão Cara-Chata — restritos à faixa da direita)
    {
      id: 'eu_heavy_furgao',
      region: 'eu',
      name: 'Sprinter / Transit Euro Furgão',
      category: 'heavy',
      width: 23,
      height: 41,
      mass: 1.85,
      baseSpeedKmh: 104,
      spriteKey: 'hibit_eu_heavy_furgao',
      fallbackFleetCell: 39,
      fallbackVariant: 'van_white',
      trafficKind: 'truck',
    },
    {
      id: 'eu_heavy_carachata',
      region: 'eu',
      name: 'Scania / Actros Cara-Chata',
      category: 'heavy',
      width: 25,
      height: 46,
      mass: 2.5,
      baseSpeedKmh: 92,
      spriteKey: 'hibit_eu_heavy_cabover',
      fallbackFleetCell: 56,
      fallbackVariant: 'delivery_box',
      trafficKind: 'truck',
    },
    // Polícia EU: ★1–2 Sedã Polizei/Polizia | ★3 Perua Turbo | ★4–5 GT Interceptador
    {
      id: 'eu_police_polizei_sedan',
      region: 'eu',
      name: 'Sedã Polizei / Polizia',
      category: 'police',
      width: 22,
      height: 36,
      mass: 1.2,
      baseSpeedKmh: 168,
      spriteKey: 'hibit_eu_police_sedan',
      fallbackFleetCell: 49,
      trafficKind: 'police',
      minStar: 1,
      maxStar: 2,
      policeTier: 1,
      baseHp: 92,
    },
    {
      id: 'eu_police_turbo_wagon',
      region: 'eu',
      name: 'Perua Turbo Autobahn Polizei',
      category: 'police',
      width: 22,
      height: 38,
      mass: 1.46,
      baseSpeedKmh: 184,
      spriteKey: 'hibit_eu_police_wagon',
      fallbackFleetCell: 50,
      trafficKind: 'police',
      minStar: 3,
      maxStar: 4,
      policeTier: 2,
      baseHp: 130,
    },
    {
      id: 'eu_police_gt_interceptor',
      region: 'eu',
      name: '911 / Huracán GT Interceptador',
      category: 'police',
      width: 23,
      height: 37,
      mass: 1.65,
      baseSpeedKmh: 196,
      spriteKey: 'hibit_eu_police_gt',
      fallbackFleetCell: 50,
      trafficKind: 'police',
      minStar: 4,
      maxStar: 5,
      policeTier: 2,
      baseHp: 155,
    },
  ],

  // ============================================================================
  // 4. JAPÃO / HONG KONG (S11, S12, S13, S23, S25)
  // ============================================================================
  jp: [
    // Táxi Crown Comfort / HK / JPN
    {
      id: 'jp_taxi_crown_comfort',
      region: 'jp',
      name: 'Toyota Crown Comfort Taxi',
      category: 'taxi',
      width: 20,
      height: 35,
      mass: 1.08,
      baseSpeedKmh: 120,
      spriteKey: 'hibit_jp_taxi_crown',
      fallbackFleetCell: 45,
      fallbackVariant: 'taxi',
      trafficKind: 'yellow',
    },
    {
      id: 'jp_taxi_jpn_hybrid',
      region: 'jp',
      name: 'JPN Taxi Tokyo / HK Red Cab',
      category: 'taxi',
      width: 20,
      height: 34,
      mass: 1.06,
      baseSpeedKmh: 122,
      spriteKey: 'hibit_jp_taxi_jpn',
      fallbackFleetCell: 45,
      fallbackVariant: 'taxi',
      trafficKind: 'yellow',
    },
    // Motos Esportivas / Entrega
    {
      id: 'jp_moto_sport',
      region: 'jp',
      name: 'Ninja / Super Cub Delivery',
      category: 'moto',
      width: 12,
      height: 25,
      mass: 0.37,
      baseSpeedKmh: 138,
      spriteKey: 'hibit_jp_moto_sport',
      fallbackFleetCell: 47,
      fallbackVariant: 'motorcycle',
      trafficKind: 'blue',
      isMotorcycle: true,
    },
    // Civis (Kei Van estreita, Cupê JDM, Minivan) — veículos mais estreitos criando janelas técnicas
    {
      id: 'jp_civil_kei_van',
      region: 'jp',
      name: 'Suzuki Carry / Honda Acty Kei Van',
      category: 'civil_classic',
      width: 18,
      height: 31,
      mass: 0.82,
      baseSpeedKmh: 108,
      spriteKey: 'hibit_jp_civil_keivan',
      fallbackFleetCell: 34,
      fallbackVariant: 'compact_white',
      trafficKind: 'yellow',
    },
    {
      id: 'jp_civil_kei_hatch',
      region: 'jp',
      name: 'Daihatsu Copen / Alto Works Kei',
      category: 'civil_classic',
      width: 18,
      height: 30,
      mass: 0.78,
      baseSpeedKmh: 116,
      spriteKey: 'hibit_jp_civil_keihatch',
      fallbackFleetCell: 33,
      fallbackVariant: 'compact_red',
      trafficKind: 'yellow',
    },
    {
      id: 'jp_civil_jdm_coupe',
      region: 'jp',
      name: 'Silvia S15 / Chaser JDM Coupe',
      category: 'civil_modern',
      width: 20,
      height: 35,
      mass: 1.1,
      baseSpeedKmh: 136,
      spriteKey: 'hibit_jp_civil_jdm',
      fallbackFleetCell: 28,
      fallbackVariant: 'coupe_purple',
      trafficKind: 'blue',
    },
    {
      id: 'jp_civil_minivan',
      region: 'jp',
      name: 'Alphard / HiAce VIP Minivan',
      category: 'civil_modern',
      width: 21,
      height: 36,
      mass: 1.26,
      baseSpeedKmh: 124,
      spriteKey: 'hibit_jp_civil_minivan',
      fallbackFleetCell: 39,
      fallbackVariant: 'van_white',
      trafficKind: 'blue',
    },
    // Pesados (Baú Médio Isuzu Elf, Dekotora iluminado raro à noite)
    {
      id: 'jp_heavy_isuzu_box',
      region: 'jp',
      name: 'Isuzu Elf / Hino Baú Médio',
      category: 'heavy',
      width: 23,
      height: 42,
      mass: 2.05,
      baseSpeedKmh: 96,
      spriteKey: 'hibit_jp_heavy_box',
      fallbackFleetCell: 55,
      fallbackVariant: 'delivery_box',
      trafficKind: 'truck',
    },
    {
      id: 'jp_heavy_dekotora',
      region: 'jp',
      name: 'Dekotora Neon Wangan (Raro Noturno)',
      category: 'heavy',
      width: 25,
      height: 46,
      mass: 2.45,
      baseSpeedKmh: 102,
      spriteKey: 'hibit_jp_heavy_dekotora',
      fallbackFleetCell: 56,
      fallbackVariant: 'delivery_box',
      trafficKind: 'truck',
      isDekotoraNight: true,
      accentColor: '#f472b6',
    },
    // Polícia JP: ★1–2 Keisatsu P&B | ★3 Cupê JDM | ★4–5 Wangan AWD (GT-R R34/R35 Keisatsu)
    {
      id: 'jp_police_keisatsu_bw',
      region: 'jp',
      name: 'Crown Keisatsu P&B',
      category: 'police',
      width: 21,
      height: 35,
      mass: 1.18,
      baseSpeedKmh: 164,
      spriteKey: 'hibit_jp_police_crown',
      fallbackFleetCell: 49,
      trafficKind: 'police',
      minStar: 1,
      maxStar: 2,
      policeTier: 1,
      baseHp: 90,
    },
    {
      id: 'jp_police_jdm_coupe',
      region: 'jp',
      name: 'RX-7 / Fairlady Z Keisatsu',
      category: 'police',
      width: 21,
      height: 35,
      mass: 1.32,
      baseSpeedKmh: 184,
      spriteKey: 'hibit_jp_police_jdm',
      fallbackFleetCell: 50,
      trafficKind: 'police',
      minStar: 3,
      maxStar: 4,
      policeTier: 2,
      baseHp: 125,
    },
    {
      id: 'jp_police_wangan_awd',
      region: 'jp',
      name: 'GT-R Wangan AWD Interceptor',
      category: 'police',
      width: 22,
      height: 37,
      mass: 1.64,
      baseSpeedKmh: 198,
      spriteKey: 'hibit_jp_police_wangan',
      fallbackFleetCell: 50,
      trafficKind: 'police',
      minStar: 4,
      maxStar: 5,
      policeTier: 2,
      baseHp: 160,
    },
  ],

  // ============================================================================
  // 5. DESERTO / LUXO (S14, S16, S17)
  // ============================================================================
  desert: [
    // Táxi Creme / Branco
    {
      id: 'desert_taxi_cream',
      region: 'desert',
      name: 'Camry / Sonata Táxi Creme/Dourado',
      category: 'taxi',
      width: 22,
      height: 37,
      mass: 1.18,
      baseSpeedKmh: 128,
      spriteKey: 'hibit_desert_taxi_cream',
      fallbackFleetCell: 45,
      fallbackVariant: 'taxi',
      trafficKind: 'yellow',
    },
    // Moto Big Trail
    {
      id: 'desert_moto_bigtrail',
      region: 'desert',
      name: 'Africa Twin / GS 1250 Big Trail',
      category: 'moto',
      width: 14,
      height: 27,
      mass: 0.44,
      baseSpeedKmh: 140,
      spriteKey: 'hibit_desert_moto_bigtrail',
      fallbackFleetCell: 48,
      fallbackVariant: 'motorcycle',
      trafficKind: 'blue',
      isMotorcycle: true,
    },
    // Civis (4x4 Clássico, SUV Branco de Luxo, Esportivo Civil) — maiores e mais longos
    {
      id: 'desert_civil_4x4_classic',
      region: 'desert',
      name: 'Land Cruiser FJ70 / Patrol 4x4',
      category: 'civil_classic',
      width: 24,
      height: 39,
      mass: 1.54,
      baseSpeedKmh: 118,
      spriteKey: 'hibit_desert_civil_4x4',
      fallbackFleetCell: 41,
      fallbackVariant: 'pickup_blue',
      trafficKind: 'yellow',
    },
    {
      id: 'desert_civil_luxury_suv',
      region: 'desert',
      name: 'G-Wagen / Patrol NISMO SUV Branco',
      category: 'civil_modern',
      width: 24,
      height: 40,
      mass: 1.66,
      baseSpeedKmh: 136,
      spriteKey: 'hibit_desert_civil_luxsuv',
      fallbackFleetCell: 42,
      fallbackVariant: 'suv_black',
      trafficKind: 'blue',
    },
    {
      id: 'desert_civil_supercar',
      region: 'desert',
      name: 'Esportivo Civil Dubai Edition',
      category: 'civil_modern',
      width: 23,
      height: 37,
      mass: 1.24,
      baseSpeedKmh: 150,
      spriteKey: 'hibit_desert_civil_sport',
      fallbackFleetCell: 14,
      fallbackVariant: 'coupe_purple',
      trafficKind: 'blue',
    },
    // Pesados (Road Train / Tanque longo)
    {
      id: 'desert_heavy_roadtrain',
      region: 'desert',
      name: 'Outback Road Train / Tanque Pesado',
      category: 'heavy',
      width: 26,
      height: 50,
      mass: 2.75,
      baseSpeedKmh: 98,
      spriteKey: 'hibit_desert_heavy_roadtrain',
      fallbackFleetCell: 54,
      fallbackVariant: 'bus_transit',
      trafficKind: 'truck',
      isTankerOrRoadTrain: true,
    },
    // Polícia Deserto/Luxo: ★1–2 4x4/SUV | ★3 SUV V8 | ★4–5 Superesportivo Policial / 4x4 Tático
    {
      id: 'desert_police_4x4_patrol',
      region: 'desert',
      name: 'Prado / Patrol 4x4 Polícia',
      category: 'police',
      width: 24,
      height: 39,
      mass: 1.48,
      baseSpeedKmh: 168,
      spriteKey: 'hibit_desert_police_4x4',
      fallbackFleetCell: 49,
      trafficKind: 'police',
      minStar: 1,
      maxStar: 2,
      policeTier: 1,
      baseHp: 100,
    },
    {
      id: 'desert_police_v8_suv',
      region: 'desert',
      name: 'G63 / Tahoe V8 Desert Pursuit',
      category: 'police',
      width: 24,
      height: 40,
      mass: 1.72,
      baseSpeedKmh: 185,
      spriteKey: 'hibit_desert_police_v8suv',
      fallbackFleetCell: 50,
      trafficKind: 'police',
      minStar: 3,
      maxStar: 4,
      policeTier: 2,
      baseHp: 140,
    },
    {
      id: 'desert_police_supercar',
      region: 'desert',
      name: 'Superesportivo Policial / 4x4 Tático',
      category: 'police',
      width: 24,
      height: 38,
      mass: 1.85,
      baseSpeedKmh: 202,
      spriteKey: 'hibit_desert_police_supercar',
      fallbackFleetCell: 50,
      trafficKind: 'police',
      minStar: 4,
      maxStar: 5,
      policeTier: 2,
      baseHp: 170,
    },
    {
      id: 'desert_police_tactical_4x4',
      region: 'desert',
      name: 'Blindado 4x4 Tático Desert SWAT',
      category: 'police',
      width: 26,
      height: 43,
      mass: 2.7,
      baseSpeedKmh: 174,
      spriteKey: 'hibit_desert_police_tactical4x4',
      fallbackFleetCell: 52,
      trafficKind: 'police',
      minStar: 4,
      maxStar: 5,
      policeTier: 4,
      baseHp: 205,
    },
  ],
};

// Índice rápido por ID de modelo para lookup O(1) sem alocar objetos por frame
const SPEC_BY_ID_MAP = new Map<string, RegionalVehicleSpec>();
for (const regionKey of Object.keys(REGIONAL_FLEET_TABLE) as FleetRegionId[]) {
  const list = REGIONAL_FLEET_TABLE[regionKey];
  for (let i = 0; i < list.length; i++) {
    SPEC_BY_ID_MAP.set(list[i].id, list[i]);
  }
}

export function getRegionalVehicleSpecById(specId?: string): RegionalVehicleSpec | null {
  if (!specId) return null;
  return SPEC_BY_ID_MAP.get(specId) ?? null;
}

/**
 * Resolve a região de frota (`'br' | 'us' | 'eu' | 'jp' | 'desert'`) a partir do ID da pista (`S01..S25` ou `1..25`).
 */
export function resolveRegionForTrack(
  trackId: number | string,
  profileId?: string
): FleetRegionId {
  const pid = (profileId ?? String(trackId)).toUpperCase();
  const num = typeof trackId === 'number' ? trackId : Number.parseInt(pid.replace(/\D+/g, ''), 10);

  // Brasil (Rio — S05, S10, S15, S20)
  if (pid === 'S05' || pid === 'S10' || pid === 'S15' || pid === 'S20' || num === 5 || num === 10 || num === 15 || num === 20) {
    return 'br';
  }
  // Japão / HK (S11, S12, S13, S23, S25)
  if (
    pid === 'S11' ||
    pid === 'S12' ||
    pid === 'S13' ||
    pid === 'S23' ||
    pid === 'S25' ||
    num === 11 ||
    num === 12 ||
    num === 13 ||
    num === 23 ||
    num === 25
  ) {
    return 'jp';
  }
  // Deserto / Luxo (S14, S16, S17)
  if (pid === 'S14' || pid === 'S16' || pid === 'S17' || num === 14 || num === 16 || num === 17) {
    return 'desert';
  }
  // Europa (S06, S07, S08, S09, S18, S21, S22, S24)
  if (
    pid === 'S06' ||
    pid === 'S07' ||
    pid === 'S08' ||
    pid === 'S09' ||
    pid === 'S18' ||
    pid === 'S21' ||
    pid === 'S22' ||
    pid === 'S24' ||
    num === 6 ||
    num === 7 ||
    num === 8 ||
    num === 9 ||
    num === 18 ||
    num === 21 ||
    num === 22 ||
    num === 24
  ) {
    return 'eu';
  }
  // EUA / Canadá (S01, S02, S03, S04, S19 e fallback padrão)
  return 'us';
}

export function getRegionalTrafficCulture(region: FleetRegionId): RegionalTrafficCultureConfig {
  return REGIONAL_TRAFFIC_CULTURE[region] ?? REGIONAL_TRAFFIC_CULTURE.us;
}

/**
 * Seleciona um veículo civil/táxi/moto/pesado da frota regional com pesos orgânicos
 * (ex.: Dekotora iluminado raro apenas à noite em `jp`; mescla equilibrada de clássicos, modernos e táxis).
 */
export function pickRegionalFleetVehicle(
  region: FleetRegionId,
  desiredCategory: 'heavy' | 'moto' | 'light_any',
  isNight: boolean
): RegionalVehicleSpec {
  const list = REGIONAL_FLEET_TABLE[region] ?? REGIONAL_FLEET_TABLE.us;

  if (desiredCategory === 'heavy') {
    const heavies = list.filter((s) => s.category === 'heavy');
    if (heavies.length === 0) return list[0];
    // No Japão à noite, 22% de chance de spawnar o raro Dekotora iluminado; de dia, apenas caminhão baú normal
    const dekotora = heavies.find((s) => s.isDekotoraNight);
    if (dekotora && isNight && Math.random() < 0.22) {
      return dekotora;
    }
    const regularHeavies = heavies.filter((s) => !s.isDekotoraNight);
    const pool = regularHeavies.length > 0 ? regularHeavies : heavies;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  if (desiredCategory === 'moto') {
    const motos = list.filter((s) => s.category === 'moto');
    if (motos.length > 0) {
      return motos[Math.floor(Math.random() * motos.length)];
    }
  }

  // Seleção orgânica entre táxis, clássicos e nova geração (civil_classic, civil_modern, taxi)
  const roll = Math.random();
  const taxiChance = region === 'br' || region === 'jp' ? 0.26 : 0.18;
  const classicChance = 0.38;

  let targetCat: RegionalVehicleCategory;
  if (roll < taxiChance) {
    targetCat = 'taxi';
  } else if (roll < taxiChance + classicChance) {
    targetCat = 'civil_classic';
  } else {
    targetCat = 'civil_modern';
  }

  const candidates = list.filter((s) => s.category === targetCat);
  if (candidates.length > 0) {
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  const lightFallback = list.filter(
    (s) => s.category === 'taxi' || s.category === 'civil_classic' || s.category === 'civil_modern'
  );
  return lightFallback[Math.floor(Math.random() * lightFallback.length)] ?? list[0];
}

/**
 * Escalada Policial por Estrelas (★1 a ★5):
 * Seleciona a unidade policial regional correspondente ao nível atual de estrelas (`starLevel` 1..5).
 */
export function pickRegionalPoliceUnitForStar(
  region: FleetRegionId,
  starLevel: number,
  isRoadblock = false
): RegionalVehicleSpec {
  const clampedStar = Math.max(1, Math.min(5, Math.round(starLevel || 1))) as 1 | 2 | 3 | 4 | 5;
  const list = (REGIONAL_FLEET_TABLE[region] ?? REGIONAL_FLEET_TABLE.us).filter(
    (s) => s.category === 'police'
  );

  // Em bloqueios (roadblocks) com ★4–5, prioriza viaturas pesadas/blindadas (Caveirão, SWAT, 4x4 Tático)
  if (isRoadblock && clampedStar >= 4) {
    const heavyBlockers = list.filter((s) => s.policeTier === 4 || s.mass >= 2.2);
    if (heavyBlockers.length > 0) {
      return heavyBlockers[Math.floor(Math.random() * heavyBlockers.length)];
    }
  }

  const matching = list.filter((s) => {
    if (isRoadblock && s.isMotorcycle) return false;
    const minS = s.minStar ?? 1;
    const maxS = s.maxStar ?? 5;
    return clampedStar >= minS && clampedStar <= maxS;
  });

  if (matching.length > 0) {
    return matching[Math.floor(Math.random() * matching.length)];
  }

  // Fallback para a viatura de estrela mais próxima
  const nonMoto = isRoadblock ? list.filter((s) => !s.isMotorcycle) : list;
  const pool = nonMoto.length > 0 ? nonMoto : list;
  return pool[pool.length - 1];
}

/**
 * Calcula a velocidade orgânica do veículo no spawn:
 * - Variação individual de ±12% em torno da velocidade base (sem filas robóticas).
 * - Na Europa (`eu`) e Deserto (`desert`), a faixa da esquerda (fast lane) flui visivelmente mais rápida (estilo Autobahn).
 * - No Brasil (`br`), ônibus urbanos trafegam com aceleração e cruzeiro mais contidos na faixa da direita.
 */
export function computeOrganicSpawnSpeedKmh(
  spec: RegionalVehicleSpec,
  region: FleetRegionId,
  lane: number,
  mirrorMode: boolean
): number {
  const culture = getRegionalTrafficCulture(region);
  const variation = 1 + (Math.random() * 2 - 1) * culture.speedVariationPct; // ±12%
  let speedKmh = spec.baseSpeedKmh * variation;

  const logicalRawLane = mirrorMode ? LANE_COUNT - 1 - lane : lane;
  const isFastLeftLane = logicalRawLane === 0 || logicalRawLane === 1;
  const isSlowRightLane = logicalRawLane === LANE_COUNT - 1;

  if (culture.autobahnFastLeftLane && spec.category !== 'heavy') {
    if (logicalRawLane === 0) {
      speedKmh *= 1.16; // Faixa esquerda Autobahn visivelmente mais rápida
    } else if (logicalRawLane === 1) {
      speedKmh *= 1.06;
    } else if (isSlowRightLane) {
      speedKmh *= 0.94;
    }
  }

  if (region === 'br' && spec.isBus) {
    speedKmh *= isSlowRightLane ? 0.92 : 0.95;
  } else if (region === 'br' && spec.isMotorcycle && isFastLeftLane) {
    speedKmh *= 1.05;
  }

  return Math.max(72, Math.round(speedKmh));
}

/**
 * Define a faixa e o offset lateral real na pista respeitando a disciplina e cultura de trânsito de cada país:
 * - `br`: Motos (`CG`/`XRE`) podem trafegar próximas à linha divisória (corredor entre faixas) com hitbox estreita;
 *   ônibus priorizam a faixa da direita.
 * - `eu` / `desert`: Pesados restritos à faixa da direita; veículos mais rápidos priorizam a esquerda.
 */
export function computeRegionalSpawnLaneAndOffset(
  spec: RegionalVehicleSpec,
  region: FleetRegionId,
  allowedLanes: readonly number[],
  chosenRawLane: number,
  mirrorMode: boolean,
  narrowed: boolean
): { lane: number; roadOffsetX: number; ridingCorredor: boolean } {
  const culture = getRegionalTrafficCulture(region);
  let rawLane = chosenRawLane;

  // Pesados na Europa/Japão/Deserto e Ônibus no Brasil priorizam a faixa mais à direita disponível
  if (
    (spec.category === 'heavy' && culture.heavyStrictRightLane) ||
    (region === 'br' && spec.isBus)
  ) {
    const rightMostRaw = allowedLanes[allowedLanes.length - 1] ?? rawLane;
    if (Math.random() < 0.86) {
      rawLane = rightMostRaw;
    }
  } else if (
    culture.autobahnFastLeftLane &&
    spec.category === 'civil_modern' &&
    spec.baseSpeedKmh >= 138
  ) {
    // Peruas e esportivos de Autobahn preferem as faixas rápidas da esquerda
    const leftMostRaw = allowedLanes[0] ?? rawLane;
    if (Math.random() < 0.65) {
      rawLane = leftMostRaw;
    }
  }

  const effLane = mirrorMode ? LANE_COUNT - 1 - rawLane : rawLane;
  const baseLaneCenterOffset = -ROAD_WIDTH * 0.5 + LANE_WIDTH * (effLane + 0.5);

  // Brasil (`br`): Motos (`CG`/`XRE`) trafegam no corredor (próximas à linha divisória entre faixas)
  if (region === 'br' && spec.isMotorcycle && culture.motoLaneSplittingCorredor && !narrowed) {
    // Linhas divisórias internas da pista de 3 faixas ficam em -LANE_WIDTH*0.5 e +LANE_WIDTH*0.5
    const dividers = [-LANE_WIDTH * 0.5, LANE_WIDTH * 0.5];
    let nearestDivider = 0;
    let bestDist = Infinity;
    for (let i = 0; i < dividers.length; i++) {
      const d = Math.abs(dividers[i] - baseLaneCenterOffset);
      if (d < bestDist) {
        bestDist = d;
        nearestDivider = dividers[i];
      }
    }
    const jitter = (Math.random() - 0.5) * 3.5;
    return {
      lane: effLane,
      roadOffsetX: nearestDivider + jitter,
      ridingCorredor: true,
    };
  }

  // Micro-posicionamento humano natural dentro da faixa (±2.5px) para não parecer trilho robótico
  const humanOffset = (Math.random() - 0.5) * 4.5;
  return {
    lane: effLane,
    roadOffsetX: baseLaneCenterOffset + humanOffset,
    ridingCorredor: false,
  };
}

// Estado leve por veículo (sem alocar objetos a cada frame) para micro-oscilação humana e seta antes de troca de faixa
interface OrganicDriverRuntimeState {
  phaseSeed: number;
  laneChangeCooldown: number;
  isCorredorMoto: boolean;
  isBusSlowAccel: boolean;
}

const driverRuntimeMap = new Map<number, OrganicDriverRuntimeState>();

export function cleanupRegionalTrafficDriverState(activeCars: readonly TrafficCar[]): void {
  if (driverRuntimeMap.size <= activeCars.length + 12) return;
  const activeIds = new Set<number>();
  for (let i = 0; i < activeCars.length; i++) {
    activeIds.add(activeCars[i].id);
  }
  for (const id of driverRuntimeMap.keys()) {
    if (!activeIds.has(id)) {
      driverRuntimeMap.delete(id);
    }
  }
}

/**
 * Atualiza o comportamento orgânico frame a frame para cada veículo civil/táxi/moto/pesado:
 * 1. Micro-oscilação natural na faixa (motoristas humanos, fim das filas robóticas).
 * 2. Motos no Brasil (`CG`/`XRE`) mantêm linha de corredor próxima à divisória de faixa com hitbox estreita.
 * 3. Ônibus no Brasil mantêm aceleração lenta e disciplina na direita.
 * 4. Seta real antes de mudar de faixa: pisca a seta âmbar lateral por ~0.7s (`signalTimer = 0.7`)
 *    ANTES de iniciar o movimento lateral suave (`changingLane = true`), com táxis brasileiros/japoneses
 *    trocando de faixa com mais frequência quando há corredor seguro.
 */
export function stepRegionalTrafficCultureBehavior(params: {
  car: TrafficCar;
  region: FleetRegionId;
  traffic: readonly TrafficCar[];
  playerRoadOffsetX: number;
  playerY: number;
  roadHalfWidth: number;
  narrowed: boolean;
  mirrorMode: boolean;
  animTime: number;
  dt: number;
}): void {
  const {
    car,
    region,
    traffic,
    playerRoadOffsetX,
    playerY,
    roadHalfWidth,
    narrowed,
    animTime,
    dt,
  } = params;

  if (car.wrecked || car.kind === 'police' || car.kind === 'fuel_car') {
    return;
  }

  const spec = getRegionalVehicleSpecById(car.variant);
  const culture = getRegionalTrafficCulture(region);

  let state = driverRuntimeMap.get(car.id);
  if (!state) {
    const isCorredor =
      region === 'br' &&
      Boolean(car.isMotorcycle) &&
      culture.motoLaneSplittingCorredor &&
      !narrowed;
    state = {
      phaseSeed: (car.id * 1.731) % (Math.PI * 2),
      laneChangeCooldown:
        spec?.category === 'taxi' && culture.frequentTaxiLaneChanges
          ? 1.1 + (car.id % 4) * 0.45
          : 2.4 + (car.id % 5) * 0.65,
      isCorredorMoto: isCorredor,
      isBusSlowAccel: Boolean(spec?.isBus),
    };
    driverRuntimeMap.set(car.id, state);
  }

  // 1. Ônibus no Brasil: aceleração mais lenta e progressiva ao retomar velocidade
  const targetBaseSpeed = car.baseSpeedKmh ?? spec?.baseSpeedKmh ?? car.speedKmh;
  if (state.isBusSlowAccel && !car.isBraking && car.speedKmh < targetBaseSpeed) {
    car.speedKmh = Math.min(targetBaseSpeed, car.speedKmh + 8 * dt);
  }

  // 2. Micro-oscilação humana natural dentro da faixa (ou no corredor para motos no Brasil)
  if (!car.changingLane && (car.shoveTimer ?? 0) <= 0 && !car.pinballLaunched) {
    if (state.isCorredorMoto && !narrowed) {
      // Mantém a moto suavemente alinhada ao corredor divisório mais próximo (3 faixas)
      const dividers = [-LANE_WIDTH * 0.5, LANE_WIDTH * 0.5];
      let nearestDivider = 0;
      let bestDist = Infinity;
      for (let i = 0; i < dividers.length; i++) {
        const d = Math.abs(dividers[i] - car.roadOffsetX);
        if (d < bestDist) {
          bestDist = d;
          nearestDivider = dividers[i];
        }
      }
      const microWeave = Math.sin(animTime * 2.4 + state.phaseSeed) * 1.6;
      const targetCorredorX = nearestDivider + microWeave;
      car.roadOffsetX += (targetCorredorX - car.roadOffsetX) * Math.min(1, dt * 4.5);
    } else if (car.kind !== 'truck' || !car.isOversizedTruck) {
      const laneCenter = -ROAD_WIDTH * 0.5 + LANE_WIDTH * (car.lane + 0.5);
      const swayAmp = car.isMotorcycle ? 1.8 : car.kind === 'truck' ? 0.9 : 1.45;
      const swayFreq = car.isMotorcycle ? 2.1 : 1.35;
      const desiredX = laneCenter + Math.sin(animTime * swayFreq + state.phaseSeed) * swayAmp;
      const maxOff = Math.max(10, roadHalfWidth - car.width * 0.5 - 2);
      const clampedDesired = Math.max(-maxOff, Math.min(maxOff, desiredX));
      car.roadOffsetX += (clampedDesired - car.roadOffsetX) * Math.min(1, dt * 3.2);
    }
  }

  // 3. Seta Real (~0.7s de pisca âmbar) antes de iniciar mudança suave de faixa
  if (state.laneChangeCooldown > 0) {
    state.laneChangeCooldown = Math.max(0, state.laneChangeCooldown - dt);
  }

  // Se o veículo já está com a seta ligada aguardando os ~0.7s regulamentares antes de mover:
  if (car.signalDir !== 0 && !car.changingLane && car.signalTimer > 0) {
    car.signalTimer = Math.max(0, car.signalTimer - dt);
    if (car.signalTimer <= 0) {
      // Inicia a manobra lateral suave após ~0.7s de seta piscando
      car.changingLane = true;
    }
    return;
  }

  // Se já está executando a mudança suave de faixa:
  if (car.changingLane) {
    const targetX = -ROAD_WIDTH * 0.5 + LANE_WIDTH * (car.targetLane + 0.5);
    const diff = targetX - car.roadOffsetX;
    // Velocidade lateral suave e orgânica (permite leitura limpa do jogador)
    const lateralSpeed = spec?.category === 'taxi' ? 46 : car.kind === 'truck' ? 28 : 38;
    const step = Math.sign(diff) * Math.min(Math.abs(diff), lateralSpeed * dt);
    car.roadOffsetX += step;

    if (Math.abs(targetX - car.roadOffsetX) <= 1.2) {
      car.roadOffsetX = targetX;
      car.lane = car.targetLane;
      car.changingLane = false;
      car.signalDir = 0;
      car.signalTimer = 0;
      state.laneChangeCooldown =
        spec?.category === 'taxi' && culture.frequentTaxiLaneChanges
          ? 2.6 + Math.random() * 1.8
          : 4.8 + Math.random() * 2.5;
    }
    return;
  }

  // 4. Decisão orgânica de iniciar seta (~0.7s) para mudança de faixa (especialmente táxis em `br`/`jp` e civis na frente)
  const canInitiateLaneChange =
    !state.isCorredorMoto &&
    !state.isBusSlowAccel &&
    !(culture.heavyStrictRightLane && car.kind === 'truck') &&
    state.laneChangeCooldown <= 0 &&
    car.y > 40 &&
    car.y < playerY - 115 && // Apenas bem à frente do jogador para leitura justa
    (car.shoveTimer ?? 0) <= 0;

  if (!canInitiateLaneChange) return;

  const isTaxi = spec?.category === 'taxi';
  const triggerChancePerSec =
    isTaxi && culture.frequentTaxiLaneChanges
      ? 0.42
      : isTaxi
      ? 0.24
      : car.kind === 'truck'
      ? 0.05
      : 0.14;

  if (Math.random() > triggerChancePerSec * dt) return;

  const minLane = 0;
  const maxLane = LANE_COUNT - 1;
  const candidateDirs: Array<-1 | 1> = Math.random() < 0.5 ? [-1, 1] : [1, -1];

  for (let dIdx = 0; dIdx < candidateDirs.length; dIdx++) {
    const dir = candidateDirs[dIdx];
    const candLane = car.lane + dir;
    if (candLane < minLane || candLane > maxLane) continue;

    const candOffsetX = -ROAD_WIDTH * 0.5 + LANE_WIDTH * (candLane + 0.5);
    // Não fecha diretamente a linha imediata do jogador se estiver próximo
    if (
      Math.abs(car.y - playerY) < 165 &&
      Math.abs(candOffsetX - playerRoadOffsetX) < LANE_WIDTH * 0.85
    ) {
      continue;
    }

    // Verifica se a faixa alvo está livre de outros veículos e não cria parede
    let laneClear = true;
    let occupiedInBand = 1;
    for (let i = 0; i < traffic.length; i++) {
      const other = traffic[i];
      if (other.id === car.id || other.wrecked) continue;
      if (Math.abs(other.y - car.y) < 110) {
        occupiedInBand += 1;
        if (
          other.lane === candLane ||
          other.targetLane === candLane ||
          Math.abs(other.roadOffsetX - candOffsetX) < (car.width + other.width) * 0.5 + 8
        ) {
          laneClear = false;
          break;
        }
      }
    }

    const totalAllowed = maxLane - minLane + 1;
    if (laneClear && occupiedInBand < totalAllowed) {
      car.targetLane = candLane;
      car.signalDir = dir;
      // Pisca a seta âmbar lateral por ~0.7s antes de iniciar o movimento lateral suave
      car.signalTimer = culture.turnSignalLeadSec;
      car.changingLane = false;
      state.laneChangeCooldown = 3.5;
      break;
    }
  }
}
