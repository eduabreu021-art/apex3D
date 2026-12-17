import {
  CHECKPOINT_INITIAL_TIME_SEC,
  CHECKPOINT_INTERVAL_METERS,
  CHECKPOINT_MAX_TIME_SEC,
  CHECKPOINT_TIME_BONUS_SEC,
  EMP_FAILURE_DURATION_SEC,
  EMP_HELI_COOLDOWN_SEC,
  EMP_HELI_RADIUS_PX,
  EMP_HELI_WARNING_SEC,
  EMP_SPEED_CAP_MULT,
  INTERCEPTOR_SPEED_BONUS_KMH,
  JUMP_RAMP_GRAVITY,
  JUMP_RAMP_LAUNCH_VZ,
  JUMP_RAMP_MAX_SCALE_BONUS,
  JUMP_RAMP_MIN_SPEED_KMH,
  JUMP_RAMP_PEAK_Z,
  TANKER_BLAST_RADIUS_PX,
  TANKER_CHAIN_KILL_POINTS,
  TANKER_DETONATION_POINTS,
  WORLD_SCROLL_PX_PER_KMH,
} from './constants';
import { DISTANCE_METERS_PER_KMH_FACTOR } from './tacticalCampaign';
import { getTrackConfig, STAGES } from './stages';
import {
  CAMPAIGN_NEMESIS,
  CampaignNemesisProfile,
  getCampaignNemesisProfile,
  sampleTrackCurveInto,
  TrackCurveSample,
} from './trackProfiles';
import {
  AnyTrackId,
  BehaviorArchetype,
  EmpHelicopterState,
  EnemyKind,
  GameMode,
  LANE_COUNT,
  LANE_WIDTH,
  NemesisState,
  NpcArchetypeFields,
  PLAYER_Y,
  PlayerState,
  PoliceChaosEvent,
  PoliceEvadeState,
  PoliceTier,
  RivalArchetypeActiveMode,
  ROAD_CENTER_X,
  StageId,
  TrafficCar,
  TrafficVariant,
} from './types';

// ==================== CIVILIAN TRAFFIC DENSITY & CORRIDOR FAIRNESS CONSTANTS ====================

export const TRAFFIC_DENSITY_MULT = 0.65;
export const TRAFFIC_MIN_ALIVE_CIVILIANS = 3;
const TRAFFIC_BASE_MAX_ALIVE_CIVILIANS = 8;
const TRAFFIC_DEFAULT_BASE_SPAWN_INTERVAL_SEC = 0.8;

export function computeScaledCivilianSpawnInterval(currentIntervalSec: number): number {
  const safeMult = TRAFFIC_DENSITY_MULT > 0 ? TRAFFIC_DENSITY_MULT : 1;
  return currentIntervalSec / safeMult;
}

export function computeScaledCivilianMaxAlive(currentLimit: number): number {
  const safeMult = TRAFFIC_DENSITY_MULT > 0 ? TRAFFIC_DENSITY_MULT : 1;
  return Math.max(TRAFFIC_MIN_ALIVE_CIVILIANS, Math.round(currentLimit * safeMult));
}

export const CORRIDOR_SHIFT_INTERVAL = 2.5;
export const CORRIDOR_WALL_SLICE = 0.6;
export const CORRIDOR_MIN_GAP_SEC = 0.9;
export const CORRIDOR_TRUCK_ADJ_MIN_GAP_METERS = 60;
export const CORRIDOR_LANE_CHANGE_BLOCK_SEC = 1.5;
export const CORRIDOR_MIN_CLOSING_SPEED_KMH = 90;
export const CORRIDOR_SPAWN_WINDOW_MAX_Y = 24;
export const CORRIDOR_RESPAWN_GUARD_MAX_Y = -12;
export const CORRIDOR_DEFER_STEP_PX = 48;
export const CORRIDOR_DEFER_MAX_STEPS = 8;

const CORRIDOR_TRACK_PX_PER_METER =
  (3.6 * WORLD_SCROLL_PX_PER_KMH) / DISTANCE_METERS_PER_KMH_FACTOR;
export const CORRIDOR_TRUCK_ADJ_MIN_GAP_PX = Math.round(
  CORRIDOR_TRUCK_ADJ_MIN_GAP_METERS * CORRIDOR_TRACK_PX_PER_METER
);

const REPAIR_BAY_EXCLUSION_COUNT = 2;
const repairBayZoneActive = new Uint8Array(REPAIR_BAY_EXCLUSION_COUNT);
const repairBayZoneMinY = new Float32Array(REPAIR_BAY_EXCLUSION_COUNT);
const repairBayZoneMaxY = new Float32Array(REPAIR_BAY_EXCLUSION_COUNT);

export function setEcosystemRepairBayZones(
  index: number,
  active: boolean,
  minY: number,
  maxY: number
): void {
  if (index < 0 || index >= REPAIR_BAY_EXCLUSION_COUNT) return;
  repairBayZoneActive[index] = active ? 1 : 0;
  repairBayZoneMinY[index] = minY;
  repairBayZoneMaxY[index] = maxY;
}

function isRightLaneBlockedByRepairBay(y: number): boolean {
  for (let i = 0; i < REPAIR_BAY_EXCLUSION_COUNT; i++) {
    if (repairBayZoneActive[i] === 1 && y >= repairBayZoneMinY[i] && y <= repairBayZoneMaxY[i]) {
      return true;
    }
  }
  return false;
}

// ==================== RIVAL CORNERING AI CONSTANTS ====================

export const RIVAL_BRAKE_LOOKAHEAD_SEC = 1.2;
export const RIVAL_CURVE_BRAKE_FRAC = 0.12;
export const RIVAL_APEX_OFFSET_FRAC = 0.35;
export const RIVAL_EXIT_BOOST_FRAC = 0.06;
export const RIVAL_EXIT_BOOST_TIME = 1.0;

// ==================== 28 ORIGINAL REGIONAL TRAFFIC ARCHETYPES (ZERO REAL BRANDS) ====================

export interface TrafficVariantSpec {
  id: TrafficVariant;
  label: string;
  baseKind: Exclude<EnemyKind, 'fuel_car' | 'police'>;
  width: number;
  height: number;
  minSpeedKmh: number;
  maxSpeedKmh: number;
  debrisColor: string;
  isMotorcycle?: boolean;
  isTanker?: boolean;
  isArticulatedBus?: boolean;
  hasSiren?: boolean;
  canSignalLaneChange?: boolean;
}

export const TRAFFIC_VARIANT_CATALOG: Record<TrafficVariant, TrafficVariantSpec> = {
  // 5 Regional Taxis
  taxi_rio: {
    id: 'taxi_rio',
    label: 'Táxi Amarelo Carioca',
    baseKind: 'yellow',
    width: 26,
    height: 50,
    minSpeedKmh: 128,
    maxSpeedKmh: 168,
    debrisColor: '#facc15',
    canSignalLaneChange: true,
  },
  taxi_miami: {
    id: 'taxi_miami',
    label: 'Táxi Costeiro Sol',
    baseKind: 'yellow',
    width: 26,
    height: 50,
    minSpeedKmh: 132,
    maxSpeedKmh: 172,
    debrisColor: '#fbbf24',
    canSignalLaneChange: true,
  },
  taxi_london: {
    id: 'taxi_london',
    label: 'Cab Preto Clássico',
    baseKind: 'yellow',
    width: 26,
    height: 52,
    minSpeedKmh: 118,
    maxSpeedKmh: 152,
    debrisColor: '#1e293b',
    canSignalLaneChange: true,
  },
  taxi_tokyo: {
    id: 'taxi_tokyo',
    label: 'Táxi Metropolitano Verde',
    baseKind: 'blue',
    width: 26,
    height: 50,
    minSpeedKmh: 136,
    maxSpeedKmh: 174,
    debrisColor: '#34d399',
    canSignalLaneChange: true,
  },
  taxi_ny: {
    id: 'taxi_ny',
    label: 'Táxi Urbano Amarelo',
    baseKind: 'yellow',
    width: 26,
    height: 50,
    minSpeedKmh: 128,
    maxSpeedKmh: 166,
    debrisColor: '#eab308',
    canSignalLaneChange: true,
  },

  // 5 Heavy Commercial & Public Transit
  bus_articulated: {
    id: 'bus_articulated',
    label: 'Ônibus Articulado',
    baseKind: 'truck',
    width: 31,
    height: 82,
    minSpeedKmh: 86,
    maxSpeedKmh: 112,
    debrisColor: '#38bdf8',
    isArticulatedBus: true,
  },
  bus_doubledecker: {
    id: 'bus_doubledecker',
    label: 'Ônibus Dois Andares',
    baseKind: 'truck',
    width: 31,
    height: 82,
    minSpeedKmh: 84,
    maxSpeedKmh: 108,
    debrisColor: '#dc2626',
  },
  box_truck: {
    id: 'box_truck',
    label: 'Caminhão-Baú',
    baseKind: 'truck',
    width: 31,
    height: 70,
    minSpeedKmh: 92,
    maxSpeedKmh: 118,
    debrisColor: '#cbd5e1',
  },
  delivery_van: {
    id: 'delivery_van',
    label: 'Van de Entregas',
    baseKind: 'yellow',
    width: 29,
    height: 56,
    minSpeedKmh: 116,
    maxSpeedKmh: 150,
    debrisColor: '#f8fafc',
    canSignalLaneChange: true,
  },
  tanker_explosive: {
    id: 'tanker_explosive',
    label: 'Caminhão-Tanque de Combustível',
    baseKind: 'truck',
    width: 31,
    height: 70,
    minSpeedKmh: 86,
    maxSpeedKmh: 108,
    debrisColor: '#cbd5e1',
    isTanker: true,
  },

  // 2 Emergency & Utility
  ambulance: {
    id: 'ambulance',
    label: 'Ambulância Resgate',
    baseKind: 'blue',
    width: 29,
    height: 60,
    minSpeedKmh: 158,
    maxSpeedKmh: 192,
    debrisColor: '#f8fafc',
    hasSiren: true,
    canSignalLaneChange: true,
  },
  pickup_work: {
    id: 'pickup_work',
    label: 'Picape Utilitária',
    baseKind: 'yellow',
    width: 28,
    height: 53,
    minSpeedKmh: 118,
    maxSpeedKmh: 154,
    debrisColor: '#f97316',
    canSignalLaneChange: true,
  },

  // 10 Everyday Civilians
  compact_red: {
    id: 'compact_red',
    label: 'Compacto Rubi',
    baseKind: 'yellow',
    width: 25,
    height: 48,
    minSpeedKmh: 122,
    maxSpeedKmh: 158,
    debrisColor: '#ef4444',
    canSignalLaneChange: true,
  },
  compact_mint: {
    id: 'compact_mint',
    label: 'Compacto Menta',
    baseKind: 'blue',
    width: 25,
    height: 48,
    minSpeedKmh: 126,
    maxSpeedKmh: 162,
    debrisColor: '#2dd4bf',
    canSignalLaneChange: true,
  },
  compact_silver: {
    id: 'compact_silver',
    label: 'Compacto Prata',
    baseKind: 'yellow',
    width: 25,
    height: 48,
    minSpeedKmh: 124,
    maxSpeedKmh: 160,
    debrisColor: '#cbd5e1',
    canSignalLaneChange: true,
  },
  sedan_white: {
    id: 'sedan_white',
    label: 'Sedã Pérola',
    baseKind: 'yellow',
    width: 26,
    height: 50,
    minSpeedKmh: 128,
    maxSpeedKmh: 166,
    debrisColor: '#f1f5f9',
    canSignalLaneChange: true,
  },
  sedan_teal: {
    id: 'sedan_teal',
    label: 'Sedã Turquesa',
    baseKind: 'blue',
    width: 26,
    height: 50,
    minSpeedKmh: 132,
    maxSpeedKmh: 170,
    debrisColor: '#06b6d4',
    canSignalLaneChange: true,
  },
  sedan_burgundy: {
    id: 'sedan_burgundy',
    label: 'Sedã Vinho',
    baseKind: 'yellow',
    width: 26,
    height: 50,
    minSpeedKmh: 130,
    maxSpeedKmh: 168,
    debrisColor: '#9f1239',
    canSignalLaneChange: true,
  },
  sedan_champagne: {
    id: 'sedan_champagne',
    label: 'Sedã Champanhe',
    baseKind: 'blue',
    width: 26,
    height: 50,
    minSpeedKmh: 136,
    maxSpeedKmh: 174,
    debrisColor: '#fde68a',
    canSignalLaneChange: true,
  },
  pickup_rust: {
    id: 'pickup_rust',
    label: 'Picape Deserto',
    baseKind: 'yellow',
    width: 28,
    height: 53,
    minSpeedKmh: 114,
    maxSpeedKmh: 148,
    debrisColor: '#b45309',
  },
  pickup_blue: {
    id: 'pickup_blue',
    label: 'Picape Azul',
    baseKind: 'blue',
    width: 28,
    height: 53,
    minSpeedKmh: 122,
    maxSpeedKmh: 158,
    debrisColor: '#2563eb',
    canSignalLaneChange: true,
  },
  suv_black: {
    id: 'suv_black',
    label: 'SUV Executivo',
    baseKind: 'blue',
    width: 28,
    height: 53,
    minSpeedKmh: 138,
    maxSpeedKmh: 178,
    debrisColor: '#334155',
    canSignalLaneChange: true,
  },

  // 3 Rare Fictional Classics & Regional Cameos
  classic_59_pink: {
    id: 'classic_59_pink',
    label: 'Conversível Clássico 59',
    baseKind: 'yellow',
    width: 26,
    height: 52,
    minSpeedKmh: 124,
    maxSpeedKmh: 158,
    debrisColor: '#f472b6',
    canSignalLaneChange: true,
  },
  classic_70_gold: {
    id: 'classic_70_gold',
    label: 'Cupê Dourado 70',
    baseKind: 'blue',
    width: 26,
    height: 50,
    minSpeedKmh: 144,
    maxSpeedKmh: 184,
    debrisColor: '#eab308',
    canSignalLaneChange: true,
  },
  kei_van: {
    id: 'kei_van',
    label: 'Microvan Urbana',
    baseKind: 'yellow',
    width: 25,
    height: 49,
    minSpeedKmh: 112,
    maxSpeedKmh: 146,
    debrisColor: '#f8fafc',
    canSignalLaneChange: true,
  },

  // 3 Agile Traffic Motorcycles
  moto_sport: {
    id: 'moto_sport',
    label: 'Moto Esportiva',
    baseKind: 'blue',
    width: 15,
    height: 40,
    minSpeedKmh: 156,
    maxSpeedKmh: 198,
    debrisColor: '#ef4444',
    isMotorcycle: true,
  },
  moto_cruiser: {
    id: 'moto_cruiser',
    label: 'Moto Estrada',
    baseKind: 'yellow',
    width: 16,
    height: 41,
    minSpeedKmh: 142,
    maxSpeedKmh: 180,
    debrisColor: '#94a3b8',
    isMotorcycle: true,
  },
  moto_courier: {
    id: 'moto_courier',
    label: 'Moto Expressa',
    baseKind: 'yellow',
    width: 15,
    height: 40,
    minSpeedKmh: 148,
    maxSpeedKmh: 186,
    debrisColor: '#facc15',
    isMotorcycle: true,
  },
};

export const ALL_TRAFFIC_VARIANTS: TrafficVariant[] = Object.keys(
  TRAFFIC_VARIANT_CATALOG
) as TrafficVariant[];

export interface RegionalTrafficPool {
  light: TrafficVariant[];
  heavy: TrafficVariant[];
  motorcycles: TrafficVariant[];
}

export function getRegionalTrafficPool(trackId: AnyTrackId): RegionalTrafficPool {
  switch (trackId) {
    case 1: // Ocean Drive '86 (Miami)
      return {
        light: [
          'taxi_miami',
          'taxi_miami',
          'classic_59_pink',
          'sedan_teal',
          'compact_mint',
          'sedan_white',
          'delivery_van',
          'ambulance',
          'suv_black',
        ],
        heavy: ['bus_articulated', 'box_truck', 'tanker_explosive'],
        motorcycles: ['moto_sport', 'moto_cruiser', 'moto_courier'],
      };
    case 5: // Circuito Zona Sul (Rio)
    case 10: // Barra da Tijuca - Joá (Rio)
    case 15: // Centro RJ Noturno (Rio)
    case 20: // Santa Teresa - Mirante (Rio)
    case 'b5': // Copa Tricolor - Serra da Tijuca (Rio)
    case 'rio_de_janeiro': // Circuito Rio de Janeiro (Zona Sul / Tijuca / Barra)
      return {
        light: [
          'taxi_rio',
          'taxi_rio',
          'compact_silver',
          'compact_red',
          'sedan_white',
          'delivery_van',
          'ambulance',
          'classic_59_pink',
          'pickup_blue',
        ],
        heavy: ['bus_articulated', 'bus_articulated', 'box_truck', 'tanker_explosive'],
        motorcycles: ['moto_courier', 'moto_courier', 'moto_sport'],
      };
    case 3: // Pinheiros de Oregon
    case 23: // Viaduto do Abismo (São Francisco)
      return {
        light: [
          'taxi_ny',
          'sedan_burgundy',
          'sedan_white',
          'pickup_blue',
          'suv_black',
          'delivery_van',
          'ambulance',
          'classic_70_gold',
        ],
        heavy: ['bus_articulated', 'box_truck', 'tanker_explosive'],
        motorcycles: ['moto_cruiser', 'moto_sport'],
      };
    case 4: // Via Expressa Neon (Los Angeles)
      return {
        light: [
          'taxi_ny',
          'classic_59_pink',
          'classic_70_gold',
          'suv_black',
          'sedan_champagne',
          'pickup_blue',
          'ambulance',
        ],
        heavy: ['box_truck', 'tanker_explosive', 'bus_articulated'],
        motorcycles: ['moto_cruiser', 'moto_sport'],
      };
    case 2: // Rota 66: Cânion Vermelho (Arizona)
    case 14: // Outback Escarlate (Austrália)
    case 17: // Dunas de Dubai
    case 21: // Desfiladeiro de Nevada
    case 'b3': // Fuga do Cânion 666
      return {
        light: [
          'pickup_rust',
          'pickup_rust',
          'pickup_work',
          'classic_70_gold',
          'sedan_burgundy',
          'suv_black',
          'delivery_van',
          'ambulance',
        ],
        heavy: ['tanker_explosive', 'tanker_explosive', 'box_truck'],
        motorcycles: ['moto_cruiser', 'moto_sport'],
      };
    case 7: // Riviera de Mônaco
      return {
        light: [
          'sedan_champagne',
          'sedan_burgundy',
          'suv_black',
          'compact_red',
          'classic_70_gold',
          'taxi_london',
          'ambulance',
        ],
        heavy: ['bus_articulated', 'box_truck', 'tanker_explosive'],
        motorcycles: ['moto_sport', 'moto_cruiser'],
      };
    case 6: // Floresta Negra (Alemanha)
    case 8: // Autobahn Noturna (Alemanha)
    case 'b1': // Autobahn Fantasma
      return {
        light: [
          'suv_black',
          'sedan_champagne',
          'sedan_white',
          'sedan_teal',
          'compact_silver',
          'delivery_van',
          'ambulance',
          'classic_70_gold',
        ],
        heavy: ['box_truck', 'tanker_explosive', 'bus_articulated'],
        motorcycles: ['moto_sport', 'moto_sport'],
      };
    case 9: // Passo Stelvio (Itália)
    case 16: // Cordilheira dos Andes
    case 18: // Fiordes do Norte
    case 19: // Bosque Sombrio (Canadá)
    case 22: // Túnel do Mont Blanc
    case 24: // Pico da Agulha (Suíça)
    case 'b4': // Rali da Meia-Noite (Escandinávia)
      return {
        light: [
          'pickup_work',
          'pickup_rust',
          'suv_black',
          'sedan_burgundy',
          'compact_silver',
          'delivery_van',
          'ambulance',
        ],
        heavy: ['box_truck', 'tanker_explosive', 'bus_articulated'],
        motorcycles: ['moto_cruiser'],
      };
    case 11: // Wangan Express (Tóquio)
    case 12: // Monte Haruna - Touge (Japão)
    case 13: // Distrito Neon (Hong Kong)
    case 'b2': // Touge dos Deuses (Japão)
      return {
        light: [
          'taxi_tokyo',
          'taxi_tokyo',
          'kei_van',
          'kei_van',
          'compact_mint',
          'compact_red',
          'sedan_white',
          'sedan_teal',
          'ambulance',
          'suv_black',
        ],
        heavy: ['bus_articulated', 'box_truck', 'tanker_explosive'],
        motorcycles: ['moto_sport', 'moto_courier'],
      };
    default: // 25 APEX World Finale
      return {
        light: [
          'taxi_ny',
          'taxi_tokyo',
          'suv_black',
          'sedan_champagne',
          'sedan_teal',
          'compact_red',
          'delivery_van',
          'ambulance',
          'classic_70_gold',
        ],
        heavy: ['tanker_explosive', 'bus_articulated', 'box_truck', 'bus_doubledecker'],
        motorcycles: ['moto_sport', 'moto_courier', 'moto_cruiser'],
      };
  }
}

let activeEcosystemTrackId: AnyTrackId | string = 1;
let activeEcosystemStageProgress = 0;
let activeEcosystemDistanceMeters = 0;
let activeEcosystemStageDistanceMeters = 6500;
let ecosystemDistanceExplicitThisFrame = false;
let campaignNemesisResolvedThisRun = false;

function resolveEcosystemStageDistanceMeters(trackId: AnyTrackId | string): number {
  if (typeof trackId === 'number') {
    const stageCfg = STAGES[trackId as StageId];
    if (stageCfg && stageCfg.distanceMeters > 0) {
      return stageCfg.distanceMeters;
    }
  }
  const cfg = getTrackConfig(trackId as AnyTrackId);
  if (cfg && cfg.distanceMeters > 0) {
    return cfg.distanceMeters;
  }
  return activeEcosystemStageDistanceMeters;
}

function syncEcosystemDistanceFromProgress(
  trackId: AnyTrackId | string,
  progress: number
): void {
  const stageDist = resolveEcosystemStageDistanceMeters(trackId);
  if (stageDist > 0) {
    activeEcosystemStageDistanceMeters = stageDist;
  }
  const clamped = Math.max(0, Math.min(1, progress));
  activeEcosystemDistanceMeters = clamped * activeEcosystemStageDistanceMeters;
  ecosystemDistanceExplicitThisFrame = true;
}

const defeatedRivalEntities = new WeakSet<object>();
const permanentlyResolvedNemesisEntities = new WeakSet<object>();
const countedTakedownEntities = new WeakSet<object>();
const countedOvertakeEntities = new WeakSet<object>();

export function resetCampaignNemesisRunState(): void {
  campaignNemesisResolvedThisRun = false;
  activeEcosystemDistanceMeters = 0;
  ecosystemDistanceExplicitThisFrame = false;
  activePulseWindowTimerSec = 0;
  lastPulseFrameCarIdx = -1;
  prevPlayerPulseTimer = 0;
  currentPlayerPulsePeak = 0;
  prevPlayerPulseCooldown = 0;
  prevPassedPulseTimer = 0;
  prevPassedPulseBool = false;
  prevPlayerPulseActive = false;
  prevPlayerJammerActive = false;
  activePoliceCollisionDamageCooldownSec = 0;
  lastPoliceCollisionHitMs = -1e9;
  policeCollisionCooldownStepped = false;
  resetCivilianCorridorState();
}

export function setActiveCampaignNemesisTrackContext(
  trackId: AnyTrackId | string,
  stageProgress?: number
): void {
  const trackChanged = trackId !== activeEcosystemTrackId;
  const runRestarted =
    stageProgress !== undefined &&
    Number.isFinite(stageProgress) &&
    stageProgress < 0.05 &&
    activeEcosystemStageProgress > 0.1;
  if (trackChanged || runRestarted) {
    resetCampaignNemesisRunState();
  }
  activeEcosystemTrackId = trackId;
  activeEcosystemStageDistanceMeters = resolveEcosystemStageDistanceMeters(trackId);
  if (stageProgress !== undefined && Number.isFinite(stageProgress)) {
    activeEcosystemStageProgress = Math.max(0, Math.min(1, stageProgress));
    syncEcosystemDistanceFromProgress(trackId, activeEcosystemStageProgress);
  }
}

export function pickRegionalTrafficVariant(
  trackId: AnyTrackId,
  category: 'light' | 'heavy' | 'motorcycle',
  rand = Math.random
): TrafficVariantSpec {
  activeEcosystemTrackId = trackId;
  const pool = getRegionalTrafficPool(trackId);
  const list =
    category === 'heavy'
      ? pool.heavy
      : category === 'motorcycle'
        ? pool.motorcycles
        : pool.light;
  const idx = Math.floor(rand() * list.length) % list.length;
  return TRAFFIC_VARIANT_CATALOG[list[idx]];
}

// ==================== JUMP RAMPS, AERIAL INVULNERABILITY & 360° STUNT FLIP ====================

const JUMP_RAMP_TRACK_IDS = new Set<AnyTrackId>([
  1, 2, 4, 5, 8, 10, 14, 17, 20, 21, 23, 25, 'b1', 'b3', 'b5',
]);

export function trackSupportsJumpRamps(trackId: AnyTrackId, stageFlag?: boolean): boolean {
  activeEcosystemTrackId = trackId;
  return Boolean(stageFlag) || JUMP_RAMP_TRACK_IDS.has(trackId);
}

export function isPlayerAirborne(player: Pick<PlayerState, 'z'>): boolean {
  return (player.z ?? 0) > 0.5;
}

export function getPlayerAltitudeRatio(z: number | undefined): number {
  if (!z || z <= 0) return 0;
  return Math.max(0, Math.min(1, z / JUMP_RAMP_PEAK_Z));
}

export function getPlayerJumpScale(z: number | undefined): number {
  return 1 + getPlayerAltitudeRatio(z) * JUMP_RAMP_MAX_SCALE_BONUS;
}

export function getPlayerJumpShadowOffset(z: number | undefined): { dx: number; dy: number; alpha: number } {
  const ratio = getPlayerAltitudeRatio(z);
  return {
    dx: Math.round(4 + ratio * 18),
    dy: Math.round(5 + ratio * 22),
    alpha: Math.max(0.18, 0.44 - ratio * 0.22),
  };
}

export interface JumpLaunchResult {
  launched: boolean;
  stuntFlipStarted: boolean;
}

export function launchPlayerFromJumpRamp(player: PlayerState): JumpLaunchResult {
  if (isPlayerAirborne(player) || player.crashTimer > 0) {
    return { launched: false, stuntFlipStarted: false };
  }
  if (player.speedKmh < JUMP_RAMP_MIN_SPEED_KMH) {
    return { launched: false, stuntFlipStarted: false };
  }
  const speedScale = Math.max(0.92, Math.min(1.18, player.speedKmh / 340));
  player.z = 1.5;
  player.vz = JUMP_RAMP_LAUNCH_VZ * speedScale;
  player.jumpTimer = (2 * player.vz) / JUMP_RAMP_GRAVITY;
  player.airborneOverflyAwarded = false;
  if (player.nosActive) {
    player.stuntFlipActive = true;
    player.stuntFlipRewarded = false;
    player.airborneRollAngle = 0;
    return { launched: true, stuntFlipStarted: true };
  }
  player.stuntFlipActive = false;
  player.stuntFlipRewarded = false;
  player.airborneRollAngle = 0;
  return { launched: true, stuntFlipStarted: false };
}

export interface JumpArcStepResult {
  airborne: boolean;
  justLanded: boolean;
  completedStuntFlip: boolean;
}

export function stepPlayerJumpArc(player: PlayerState, dt: number): JumpArcStepResult {
  const z = player.z ?? 0;
  if (z <= 0 && (player.vz ?? 0) <= 0) {
    player.z = 0;
    player.vz = 0;
    player.airborneRollAngle = 0;
    player.stuntFlipActive = false;
    return { airborne: false, justLanded: false, completedStuntFlip: false };
  }

  const nextVz = (player.vz ?? 0) - JUMP_RAMP_GRAVITY * dt;
  const nextZ = z + nextVz * dt;

  if (nextZ <= 0) {
    const completedStuntFlip = Boolean(player.stuntFlipActive && !player.stuntFlipRewarded);
    player.z = 0;
    player.vz = 0;
    player.jumpTimer = 0;
    player.airborneRollAngle = 0;
    player.stuntFlipActive = false;
    player.stuntFlipRewarded = completedStuntFlip;
    player.airborneOverflyAwarded = false;
    return { airborne: false, justLanded: true, completedStuntFlip };
  }

  player.z = nextZ;
  player.vz = nextVz;
  if (player.stuntFlipActive) {
    // Full 360° (2*PI) rotation across ~0.95s hangtime
    const totalFlightTime = Math.max(0.65, (2 * JUMP_RAMP_LAUNCH_VZ) / JUMP_RAMP_GRAVITY);
    const omega = (Math.PI * 2) / totalFlightTime;
    player.airborneRollAngle = Math.min(Math.PI * 2, (player.airborneRollAngle ?? 0) + omega * dt);
  }
  return { airborne: true, justLanded: false, completedStuntFlip: false };
}

// ==================== ARCADE CHECKPOINT PORTALS (+15s) ====================

export function isCheckpointTimerMode(mode: GameMode, isBonusTrack: boolean): boolean {
  return !isBonusTrack && (mode === 'arcade' || mode === 'takedown');
}

export function computeCheckpointPositions(effectiveDistanceMeters: number): number[] {
  const safeDist = Math.max(4000, effectiveDistanceMeters);
  const segments = Math.max(4, Math.round(safeDist / CHECKPOINT_INTERVAL_METERS));
  const positions: number[] = [];
  for (let i = 1; i < segments; i++) {
    positions.push(Number((i / segments).toFixed(4)));
  }
  return positions;
}

export function getInitialCheckpointTimeSec(effectiveDistanceMeters: number): number {
  const segCount = Math.max(4, Math.round(effectiveDistanceMeters / CHECKPOINT_INTERVAL_METERS));
  const legMeters = effectiveDistanceMeters / segCount;
  // Slightly scale initial buffer for longer legs while keeping tight arcade tension
  const bonus = legMeters > 1950 ? 4 : 0;
  return CHECKPOINT_INITIAL_TIME_SEC + bonus;
}

export interface CheckpointStepResult {
  timeSec: number;
  crossedIndex: number | null;
  timedOut: boolean;
  addedSec: number;
}

export function stepCheckpointTimer(params: {
  enabled: boolean;
  timeSec: number;
  progress: number;
  checkpointPositions: number[];
  nextCheckpointIndex: number;
  dt: number;
}): CheckpointStepResult {
  if (!params.enabled) {
    return {
      timeSec: params.timeSec,
      crossedIndex: null,
      timedOut: false,
      addedSec: 0,
    };
  }

  let nextTime = Math.max(0, params.timeSec - params.dt);
  let crossedIndex: number | null = null;
  let addedSec = 0;

  if (
    params.nextCheckpointIndex < params.checkpointPositions.length &&
    params.progress >= params.checkpointPositions[params.nextCheckpointIndex]
  ) {
    crossedIndex = params.nextCheckpointIndex;
    addedSec = CHECKPOINT_TIME_BONUS_SEC;
    nextTime = Math.min(CHECKPOINT_MAX_TIME_SEC, nextTime + CHECKPOINT_TIME_BONUS_SEC);
  }

  return {
    timeSec: nextTime,
    crossedIndex,
    timedOut: nextTime <= 0 && crossedIndex === null,
    addedSec,
  };
}

// ==================== PROGRESSIVE POLICE 1★..5★ & 5★ EMP HELICOPTER ====================

export function computeEffectivePoliceStarLevel(
  mode: GameMode,
  wantedLevel: number,
  stageId: StageId,
  progress: number
): 1 | 2 | 3 | 4 | 5 {
  activeEcosystemStageProgress = Math.max(0, Math.min(1, progress));
  if (
    typeof activeEcosystemTrackId === 'number' ||
    (typeof activeEcosystemTrackId === 'string' && !activeEcosystemTrackId.startsWith('b'))
  ) {
    activeEcosystemTrackId = stageId;
  }
  if (mode !== 'endless') {
    syncEcosystemDistanceFromProgress(activeEcosystemTrackId, activeEcosystemStageProgress);
  }
  if (mode === 'endless') {
    return Math.max(1, Math.min(5, Math.floor(wantedLevel))) as 1 | 2 | 3 | 4 | 5;
  }
  if (mode === 'takedown') {
    return 1;
  }
  // Campaign: escalate regional police tactics cleanly across the 5 Acts (and 5★ EMP on Act V / Finale)
  const stageCfg = STAGES[stageId];
  const act = stageCfg?.act ?? 1;
  if ((stageId === 17 || act === 5) && progress >= 0.45) return 5;
  if (act >= 4) return 4;
  if (act === 3) return 3;
  if (act === 2) return 2;
  return 1;
}

export function pickPoliceUnitTier(starLevel: 1 | 2 | 3 | 4 | 5, rand = Math.random): PoliceTier {
  if (starLevel <= 1) return 1;
  if (starLevel === 2) return rand() < 0.65 ? 2 : 1;
  if (starLevel === 3) {
    const r = rand();
    return r < 0.55 ? 2 : 1;
  }
  // 4★ and 5★ deploy Armored SWAT trucks alongside Interceptors & Patrol cruisers
  const r = rand();
  if (r < 0.45) return 4;
  if (r < 0.82) return 2;
  return 1;
}

export function createEmpHelicopterState(): EmpHelicopterState {
  return {
    active: false,
    x: ROAD_CENTER_X,
    y: -60,
    rotorAngle: 0,
    empCooldown: 4.5, // First telegraph arrives promptly when 5★ activates, then 9s fair cycle
    warningTimer: 0,
    targetX: ROAD_CENTER_X,
    targetY: PLAYER_Y,
    targetRoadOffsetX: 0,
    dischargeFlashTimer: 0,
    beepTick: 0,
  };
}

export interface EmpHelicopterStepResult {
  startedWarning: boolean;
  warningBeep: boolean;
  discharged: boolean;
  hitPlayer: boolean;
}

export function stepEmpHelicopter(
  heli: EmpHelicopterState,
  shouldBeActive: boolean,
  player: Pick<PlayerState, 'x' | 'y' | 'crashTimer'>,
  roadCenterAtTarget: number,
  dt: number,
  animTime: number
): EmpHelicopterStepResult {
  if (!shouldBeActive) {
    heli.active = false;
    heli.warningTimer = 0;
    heli.dischargeFlashTimer = Math.max(0, heli.dischargeFlashTimer - dt);
    return { startedWarning: false, warningBeep: false, discharged: false, hitPlayer: false };
  }

  heli.active = true;
  heli.rotorAngle = (heli.rotorAngle + dt * 22) % (Math.PI * 2);
  heli.dischargeFlashTimer = Math.max(0, heli.dischargeFlashTimer - dt);

  // Smoothly track overhead above the highway with menacing hover sway
  const desiredX =
    heli.warningTimer > 0
      ? heli.targetX
      : roadCenterAtTarget + Math.sin(animTime * 1.15) * 52;
  const desiredY = heli.warningTimer > 0 ? Math.max(118, player.y - 120) : Math.max(105, player.y - 150);
  heli.x += (desiredX - heli.x) * Math.min(1, dt * 3.4);
  heli.y += (desiredY - heli.y) * Math.min(1, dt * 3.4);

  let startedWarning = false;
  let warningBeep = false;
  let discharged = false;
  let hitPlayer = false;

  if (heli.warningTimer > 0) {
    heli.targetX = roadCenterAtTarget + heli.targetRoadOffsetX;
    heli.targetY = player.y;
    const prevTick = Math.floor((EMP_HELI_WARNING_SEC - heli.warningTimer) * 4);
    heli.warningTimer = Math.max(0, heli.warningTimer - dt);
    const nextTick = Math.floor((EMP_HELI_WARNING_SEC - heli.warningTimer) * 4);
    if (nextTick > prevTick && heli.warningTimer > 0.05) {
      warningBeep = true;
    }
    if (heli.warningTimer <= 0) {
      discharged = true;
      heli.dischargeFlashTimer = 0.45;
      heli.empCooldown = EMP_HELI_COOLDOWN_SEC;
      const dist = Math.hypot(player.x - heli.targetX, player.y - heli.targetY);
      if (player.crashTimer <= 0 && dist <= EMP_HELI_RADIUS_PX) {
        hitPlayer = true;
      }
    }
  } else {
    heli.empCooldown = Math.max(0, heli.empCooldown - dt);
    if (heli.empCooldown <= 0 && player.crashTimer <= 0) {
      heli.warningTimer = EMP_HELI_WARNING_SEC;
      heli.targetRoadOffsetX = Math.max(-68, Math.min(68, player.x - roadCenterAtTarget));
      heli.targetX = roadCenterAtTarget + heli.targetRoadOffsetX;
      heli.targetY = player.y;
      startedWarning = true;
      warningBeep = true;
    }
  }

  return { startedWarning, warningBeep, discharged, hitPlayer };
}

export function applyEmpFailureToPlayer(player: PlayerState): void {
  player.empTimer = EMP_FAILURE_DURATION_SEC;
  player.nosActive = false;
  player.nitroChainCount = 0;
}

export function applyEmpSpeedCap(speedKmh: number, normalMaxKmh: number, empTimer: number | undefined): number {
  if (!empTimer || empTimer <= 0) return speedKmh;
  const cap = normalMaxKmh * EMP_SPEED_CAP_MULT;
  if (speedKmh <= cap) return speedKmh;
  // Rapid electrical power drop toward 60% cap without dead-stopping
  return Math.max(cap, speedKmh - 220 * 0.016);
}

// ==================== NPC ROLE COLLISION & TAKEDOWN CONSEQUENCES ====================

export type TrafficNpcRole = 'civilian' | 'street_racer' | 'police';

export type PoliceNeutralizationCause =
  | 'guardrail'
  | 'barrier'
  | 'traffic'
  | 'tanker_explosion';

export const POLICE_TAKEDOWN_EVADE_REDUCTION_SEC = 3;
export const POLICE_TAKEDOWN_INCREASES_HEAT = false;

/**
 * Rule 1: Civilian vehicle (kind yellow, blue, truck, fuel_car, and isStreetRacer false).
 * Hitting a civilian NEVER counts as a takedown.
 */
export function isCivilianTrafficCar(
  car: Pick<TrafficCar, 'kind' | 'isStreetRacer'>
): boolean {
  return (
    (car.kind === 'yellow' ||
      car.kind === 'blue' ||
      car.kind === 'truck' ||
      car.kind === 'fuel_car') &&
    !car.isStreetRacer
  );
}

/**
 * Rule 2: Only police units and rivals / street racers are eligible to increment takedownsAndPileups on K.O.
 */
export function isTakedownEligibleTrafficCar(
  car: Pick<TrafficCar, 'kind' | 'isStreetRacer'>
): boolean {
  return car.kind === 'police' || Boolean(car.isStreetRacer);
}

export function getTrafficNpcRole(
  car: Pick<TrafficCar, 'kind' | 'isStreetRacer'>
): TrafficNpcRole {
  if (car.kind === 'police') return 'police';
  if (car.isStreetRacer) return 'street_racer';
  return 'civilian';
}

/**
 * Rule 3: Direct player ram (police_ram) and civilian crashes (traffic_crash) raise Heat,
 * whereas neutralizing a police cruiser (police_takedown) NEVER raises Heat.
 */
export function doesPoliceChaosEventIncreaseHeat(event: PoliceChaosEvent): boolean {
  return event !== 'police_takedown';
}

/**
 * Rule 3: When a police cruiser is neutralized while evasion is active (PoliceEvadeState 'evading'),
 * reduces the evade timer by 3 seconds per neutralized cruiser.
 */
export function applyPoliceTakedownEvadeTimerReduction(
  evadeState: PoliceEvadeState,
  currentEvadeTimerSec: number,
  neutralizedCount = 1
): number {
  if (evadeState !== 'evading' || neutralizedCount <= 0) {
    return currentEvadeTimerSec;
  }
  return Math.max(
    0,
    currentEvadeTimerSec - POLICE_TAKEDOWN_EVADE_REDUCTION_SEC * neutralizedCount
  );
}

export const POLICE_COLLISION_MAX_HP_DAMAGE_RATIO = 0.25;
export const POLICE_COLLISION_DAMAGE_COOLDOWN_SEC = 1.5;

let activePoliceCollisionDamageCooldownSec = 0;
let lastPoliceCollisionHitMs = -1e9;
let policeCollisionCooldownStepped = false;

export function isPoliceCollisionDamageOnCooldown(): boolean {
  if (policeCollisionCooldownStepped) {
    return activePoliceCollisionDamageCooldownSec > 0;
  }
  return getWallSlamNowMs() - lastPoliceCollisionHitMs < POLICE_COLLISION_DAMAGE_COOLDOWN_SEC * 1000;
}

export function computeCappedPoliceCollisionDamage(
  player: Pick<PlayerState, 'hp'> & { maxHp?: number },
  rawDamage: number,
  consumeCooldown = true
): number {
  if (rawDamage <= 0 || isPoliceCollisionDamageOnCooldown()) {
    return 0;
  }
  const maxHp = Math.max(1, player.maxHp ?? 100);
  const maxImpactDamage = Math.max(1, Math.round(maxHp * POLICE_COLLISION_MAX_HP_DAMAGE_RATIO));
  const applied = Math.min(rawDamage, maxImpactDamage);
  if (consumeCooldown && applied > 0) {
    activePoliceCollisionDamageCooldownSec = POLICE_COLLISION_DAMAGE_COOLDOWN_SEC;
    lastPoliceCollisionHitMs = getWallSlamNowMs();
  }
  return applied;
}

export interface NpcCollisionConsequenceResult {
  role: TrafficNpcRole;
  countsAsTakedown: boolean;
  takedownsAndPileupsDelta: number;
  civilCrashesDelta: number;
  policeTakedownsDelta: number;
  chaosEvent: PoliceChaosEvent | null;
  increasesHeat: boolean;
  evadeTimerReductionSec: number;
  nextEvadeTimerSec: number;
  appliesPlayerDamage: boolean;
  appliesMomentumLoss: boolean;
  awardsPoliceTakedownRewards: boolean;
  maxPlayerDamageRatio?: number;
  playerDamageCooldownSec?: number;
  cappedPlayerDamage?: number;
}

const sharedNpcCollisionConsequenceResult: NpcCollisionConsequenceResult = {
  role: 'civilian',
  countsAsTakedown: false,
  takedownsAndPileupsDelta: 0,
  civilCrashesDelta: 0,
  policeTakedownsDelta: 0,
  chaosEvent: null,
  increasesHeat: false,
  evadeTimerReductionSec: 0,
  nextEvadeTimerSec: 0,
  appliesPlayerDamage: false,
  appliesMomentumLoss: false,
  awardsPoliceTakedownRewards: false,
  maxPlayerDamageRatio: undefined,
  playerDamageCooldownSec: undefined,
  cappedPlayerDamage: undefined,
};

function fillNpcCollisionConsequenceResult(
  role: TrafficNpcRole,
  countsAsTakedown: boolean,
  takedownsAndPileupsDelta: number,
  civilCrashesDelta: number,
  policeTakedownsDelta: number,
  chaosEvent: PoliceChaosEvent | null,
  increasesHeat: boolean,
  evadeTimerReductionSec: number,
  nextEvadeTimerSec: number,
  appliesPlayerDamage: boolean,
  appliesMomentumLoss: boolean,
  awardsPoliceTakedownRewards: boolean,
  maxPlayerDamageRatio?: number,
  playerDamageCooldownSec?: number,
  cappedPlayerDamage?: number
): NpcCollisionConsequenceResult {
  sharedNpcCollisionConsequenceResult.role = role;
  sharedNpcCollisionConsequenceResult.countsAsTakedown = countsAsTakedown;
  sharedNpcCollisionConsequenceResult.takedownsAndPileupsDelta = takedownsAndPileupsDelta;
  sharedNpcCollisionConsequenceResult.civilCrashesDelta = civilCrashesDelta;
  sharedNpcCollisionConsequenceResult.policeTakedownsDelta = policeTakedownsDelta;
  sharedNpcCollisionConsequenceResult.chaosEvent = chaosEvent;
  sharedNpcCollisionConsequenceResult.increasesHeat = increasesHeat;
  sharedNpcCollisionConsequenceResult.evadeTimerReductionSec = evadeTimerReductionSec;
  sharedNpcCollisionConsequenceResult.nextEvadeTimerSec = nextEvadeTimerSec;
  sharedNpcCollisionConsequenceResult.appliesPlayerDamage = appliesPlayerDamage;
  sharedNpcCollisionConsequenceResult.appliesMomentumLoss = appliesMomentumLoss;
  sharedNpcCollisionConsequenceResult.awardsPoliceTakedownRewards = awardsPoliceTakedownRewards;
  sharedNpcCollisionConsequenceResult.maxPlayerDamageRatio = maxPlayerDamageRatio;
  sharedNpcCollisionConsequenceResult.playerDamageCooldownSec = playerDamageCooldownSec;
  sharedNpcCollisionConsequenceResult.cappedPlayerDamage = cappedPlayerDamage;
  return sharedNpcCollisionConsequenceResult;
}

export function resolveTrafficCollisionConsequence(params: {
  car: Pick<TrafficCar, 'kind' | 'isStreetRacer'>;
  pinballOrKnockedOut: boolean;
  policeNeutralized?: boolean;
  evadeState?: PoliceEvadeState;
  evadeTimerSec?: number;
  player?: Pick<PlayerState, 'hp'> & { maxHp?: number };
  rawPlayerDamage?: number;
}): NpcCollisionConsequenceResult {
  const {
    car,
    pinballOrKnockedOut,
    policeNeutralized = false,
    evadeState = 'none',
    evadeTimerSec = 0,
    player,
    rawPlayerDamage,
  } = params;

  if (isCivilianTrafficCar(car)) {
    // Civil: NUNCA conta como takedown (nem quando lançado em pinball).
    // Mantém dano ao jogador, perda de embalo, evento traffic_crash que sobe o Heat, e soma em civilCrashes.
    return fillNpcCollisionConsequenceResult(
      'civilian',
      false,
      0,
      1,
      0,
      'traffic_crash',
      true,
      0,
      evadeTimerSec,
      true,
      true,
      false,
      undefined,
      undefined,
      rawPlayerDamage
    );
  }

  if (car.kind === 'police') {
    if (policeNeutralized) {
      const nextEvadeTimerSec = applyPoliceTakedownEvadeTimerReduction(
        evadeState,
        evadeTimerSec,
        1
      );
      const evadeTimerReductionSec =
        evadeState === 'evading' ? POLICE_TAKEDOWN_EVADE_REDUCTION_SEC : 0;
      return fillNpcCollisionConsequenceResult(
        'police',
        true,
        1,
        0,
        1,
        'police_takedown',
        false,
        evadeTimerReductionSec,
        nextEvadeTimerSec,
        false,
        false,
        true,
        POLICE_COLLISION_MAX_HP_DAMAGE_RATIO,
        POLICE_COLLISION_DAMAGE_COOLDOWN_SEC,
        0
      );
    }
    // Colisão contra viatura policial: limite de 25% do maxHp por impacto com cooldown de 1.5s
    const onCooldown = isPoliceCollisionDamageOnCooldown();
    let cappedDamage: number | undefined = undefined;
    let appliesDamage = false;
    if (!onCooldown) {
      appliesDamage = true;
      if (player !== undefined && rawPlayerDamage !== undefined) {
        cappedDamage = computeCappedPoliceCollisionDamage(player, rawPlayerDamage, true);
        appliesDamage = cappedDamage > 0;
      } else {
        activePoliceCollisionDamageCooldownSec = POLICE_COLLISION_DAMAGE_COOLDOWN_SEC;
        lastPoliceCollisionHitMs = getWallSlamNowMs();
      }
    } else if (rawPlayerDamage !== undefined) {
      cappedDamage = 0;
    }
    return fillNpcCollisionConsequenceResult(
      'police',
      false,
      0,
      0,
      0,
      'police_ram',
      true,
      0,
      evadeTimerSec,
      appliesDamage,
      true,
      false,
      POLICE_COLLISION_MAX_HP_DAMAGE_RATIO,
      POLICE_COLLISION_DAMAGE_COOLDOWN_SEC,
      cappedDamage
    );
  }

  // Street racer / rival no tráfego: K.O. soma em takedownsAndPileups e nunca em civilCrashes
  const isKo = Boolean(pinballOrKnockedOut);
  return fillNpcCollisionConsequenceResult(
    'street_racer',
    isKo,
    isKo ? 1 : 0,
    0,
    0,
    isKo ? 'rival_takedown' : null,
    isKo,
    0,
    evadeTimerSec,
    true,
    true,
    false,
    undefined,
    undefined,
    rawPlayerDamage
  );
}

export interface PoliceNeutralizationOutcome {
  cause: PoliceNeutralizationCause;
  policeTakedownsDelta: number;
  takedownsAndPileupsDelta: number;
  civilCrashesDelta: 0;
  chaosEvent: 'police_takedown';
  increasesHeat: false;
  evadeTimerReductionSec: number;
  nextEvadeTimerSec: number;
  awardsPointsNosScrap: true;
}

export function resolvePoliceNeutralizationOutcome(params: {
  cause: PoliceNeutralizationCause;
  evadeState: PoliceEvadeState;
  evadeTimerSec: number;
  neutralizedCount?: number;
}): PoliceNeutralizationOutcome {
  const count = Math.max(0, Math.floor(params.neutralizedCount ?? 1));
  const nextEvadeTimerSec = applyPoliceTakedownEvadeTimerReduction(
    params.evadeState,
    params.evadeTimerSec,
    count
  );
  const evadeTimerReductionSec =
    params.evadeState === 'evading' ? count * POLICE_TAKEDOWN_EVADE_REDUCTION_SEC : 0;

  return {
    cause: params.cause,
    policeTakedownsDelta: count,
    takedownsAndPileupsDelta: count,
    civilCrashesDelta: 0,
    chaosEvent: 'police_takedown',
    increasesHeat: false,
    evadeTimerReductionSec,
    nextEvadeTimerSec,
    awardsPointsNosScrap: true,
  };
}

// ==================== EXPLOSIVE TANKER CHAIN-REACTION SHOCKWAVE ====================

export interface TankerDetonationResult {
  centerX: number;
  centerY: number;
  blastRadius: number;
  destroyedIds: number[];
  policeDestroyedCount: number;
  streetRacerDestroyedCount: number;
  civilianDestroyedCount: number;
  takedownsAndPileupsDelta: number;
  civilCrashesDelta: number;
  policeHeatIncreased: false;
  evadeTimerReductionSec: number;
  totalBonusPoints: number;
  nosBonus: number;
  playerDamage: number;
}

export interface TankerDetonationOptions {
  directPlayerCollision?: boolean;
  playerX?: number;
  playerY?: number;
  playerNosActive?: boolean;
  evadeState?: PoliceEvadeState;
}

export function computeTankerExplosionChain(
  tanker: TrafficCar,
  allTraffic: TrafficCar[],
  blastRadius = TANKER_BLAST_RADIUS_PX,
  options?: TankerDetonationOptions
): TankerDetonationResult {
  const destroyedIds: number[] = [];
  let policeDestroyedCount = 0;
  let streetRacerDestroyedCount = 0;
  let civilianDestroyedCount = isCivilianTrafficCar(tanker) ? 1 : 0;

  tanker.wrecked = true;
  tanker.crashTimer = 0.85;
  tanker.hp = 0;

  const epicenters: Array<{ x: number; y: number; r: number }> = [
    { x: tanker.x, y: tanker.y, r: blastRadius },
  ];

  for (let eIdx = 0; eIdx < epicenters.length; eIdx++) {
    const ep = epicenters[eIdx];
    for (let i = 0; i < allTraffic.length; i++) {
      const other = allTraffic[i];
      if (other.id === tanker.id || other.wrecked || other.kind === 'fuel_car') continue;
      const dist = Math.hypot(other.x - ep.x, other.y - ep.y);
      if (dist <= ep.r) {
        other.wrecked = true;
        other.crashTimer = 0.85;
        other.hp = 0;
        if (other.isRoadblockCruiser) {
          other.isRoadblockCruiser = false;
        }
        other.pinballLaunched = true;
        const dx = other.x - ep.x;
        other.lateralVx = (dx >= 0 ? 1 : -1) * 260;
        destroyedIds.push(other.id);
        if (other.kind === 'police') {
          policeDestroyedCount += 1;
        } else if (other.isStreetRacer) {
          markRivalOrNemesisDefeated(other, 'ko');
          if (tryConsumeRivalTakedownOnce(other)) {
            streetRacerDestroyedCount += 1;
          }
        } else if (isCivilianTrafficCar(other)) {
          civilianDestroyedCount += 1;
        }
        if (other.isTanker) {
          epicenters.push({ x: other.x, y: other.y, r: blastRadius });
        }
      }
    }
  }

  let playerDamage = 0;
  if (options?.directPlayerCollision) {
    playerDamage = options.playerNosActive ? 34 : 52;
  } else if (options?.playerX !== undefined && options?.playerY !== undefined && !options.playerNosActive) {
    const playerDist = Math.hypot(options.playerX - tanker.x, options.playerY - tanker.y);
    const innerEpicenter = blastRadius * 0.48;
    if (playerDist < innerEpicenter) {
      playerDamage = Math.max(0, Math.round(14 * (1 - playerDist / innerEpicenter)));
    }
  }

  const nosBonus =
    policeDestroyedCount > 0
      ? Math.min(60, policeDestroyedCount * 25)
      : options?.directPlayerCollision
        ? 0
        : 15;

  // Rule 2: takedownsAndPileups counts ONLY police K.O.s and rival/street racer K.O.s; civilians launched in pinball never add to it.
  const takedownsAndPileupsDelta = policeDestroyedCount + streetRacerDestroyedCount;
  // Rule 3: Police cruisers neutralized by tanker explosion do not raise Heat and cut 3s per unit from active evade timer.
  const evadeTimerReductionSec =
    options?.evadeState === undefined || options.evadeState === 'evading'
      ? policeDestroyedCount * POLICE_TAKEDOWN_EVADE_REDUCTION_SEC
      : 0;

  return {
    centerX: tanker.x,
    centerY: tanker.y,
    blastRadius,
    destroyedIds,
    policeDestroyedCount,
    streetRacerDestroyedCount,
    civilianDestroyedCount,
    takedownsAndPileupsDelta,
    civilCrashesDelta: civilianDestroyedCount,
    policeHeatIncreased: false,
    evadeTimerReductionSec,
    totalBonusPoints:
      TANKER_DETONATION_POINTS +
      destroyedIds.length * TANKER_CHAIN_KILL_POINTS +
      policeDestroyedCount * 400,
    nosBonus,
    playerDamage,
  };
}

// ==================== SMART ORGANIC TRAFFIC & SPECIALIZED POLICE AI ====================

const LANE_SPEED_BIAS_LIGHT = [12, 0, -12] as const;
const LANE_SPEED_BIAS_TRUCK = [8, 0, -10] as const;
const LANE_SPEED_BIAS_MOTO = [10, 0, -8] as const;

export function computeLaneVariedTrafficSpeed(params: {
  baseSpeedKmh: number;
  lane: number;
  spawnY: number;
  roadOffsetX: number;
  isTruck: boolean;
  isMotorcycle: boolean;
  mirrorMode: boolean;
  activeTraffic: readonly TrafficCar[];
}): number {
  const {
    baseSpeedKmh,
    lane,
    spawnY,
    roadOffsetX,
    isTruck,
    isMotorcycle,
    mirrorMode,
    activeTraffic,
  } = params;

  const clampedLane = Math.max(0, Math.min(LANE_COUNT - 1, lane));
  const logicalLane = mirrorMode ? LANE_COUNT - 1 - clampedLane : clampedLane;
  const isCenterStraddlingTruck = isTruck && Math.abs(roadOffsetX) < 12;

  const laneBias = isCenterStraddlingTruck
    ? 0
    : isTruck
      ? LANE_SPEED_BIAS_TRUCK[logicalLane] ?? 0
      : isMotorcycle
        ? LANE_SPEED_BIAS_MOTO[logicalLane] ?? 0
        : LANE_SPEED_BIAS_LIGHT[logicalLane] ?? 0;

  let variedSpeed = baseSpeedKmh + laneBias;

  // Prevent newly spawned trucks/civilians from pacing side-by-side with neighboring lanes
  for (let i = 0; i < activeTraffic.length; i++) {
    const other = activeTraffic[i];
    if (other.wrecked || other.kind === 'police') continue;
    if (Math.abs(other.y - spawnY) > 240) continue;
    const adjLane =
      Math.abs(other.lane - clampedLane) === 1 ||
      (Math.abs(other.roadOffsetX - roadOffsetX) >= 18 &&
        Math.abs(other.roadOffsetX - roadOffsetX) < LANE_WIDTH * 1.65);
    if (!adjLane) continue;

    if (Math.abs(variedSpeed - other.speedKmh) < 12) {
      const otherLogical = mirrorMode ? LANE_COUNT - 1 - other.lane : other.lane;
      const fasterDir =
        logicalLane !== otherLogical
          ? logicalLane < otherLogical
            ? 1
            : -1
          : variedSpeed >= other.speedKmh
            ? 1
            : -1;
      variedSpeed = other.speedKmh + fasterDir * 13;
    }
  }

  const minFloor = isTruck ? 74 : isMotorcycle ? 128 : 92;
  const maxCeil = isTruck ? 132 : isMotorcycle ? 215 : 196;
  return Math.max(minFloor, Math.min(maxCeil, variedSpeed));
}

// ==================== NPC BEHAVIOR ARCHETYPE SYSTEM ====================

const CIVILIAN_ARCHETYPES: ReadonlyArray<'NERVOSO' | 'TEIMOSO' | 'SURPRESA'> = [
  'NERVOSO',
  'TEIMOSO',
  'SURPRESA',
];

function clampArchetypeUnit(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export const RACER_WALL_SLAM_MAX_HP_RATIO = 0.15;
export const RACER_WALL_SLAM_COOLDOWN_SEC = 1.5;
export const RACER_GUARDRAIL_AVOID_PX = 40;
export const NEMESIS_DUEL_MIN_LATERAL_GAP_LANES = 0.6;
export const RIVAL_MAX_HEADING_RAD = 0.22;

const racerWallSlamCooldownSecMap = new WeakMap<object, number>();
const racerWallSlamLastHitMsMap = new WeakMap<object, number>();
const racerWallSlamSteppedSet = new WeakSet<object>();

export function clampRivalHeadingRad(angleRad: number): number {
  if (!Number.isFinite(angleRad)) return 0;
  if (angleRad > RIVAL_MAX_HEADING_RAD) return RIVAL_MAX_HEADING_RAD;
  if (angleRad < -RIVAL_MAX_HEADING_RAD) return -RIVAL_MAX_HEADING_RAD;
  return angleRad;
}

export function computeClampedRivalHeading(
  currentHeading: number,
  lateralVx: number,
  dt: number
): number {
  const safeDt = Math.max(0, Math.min(0.05, dt));
  const safeCurrent = clampRivalHeadingRad(Number.isFinite(currentHeading) ? currentHeading : 0);
  const absVx = Math.abs(lateralVx);
  const targetHeading =
    absVx < 8
      ? 0
      : clampRivalHeadingRad((lateralVx / 190) * RIVAL_MAX_HEADING_RAD);
  const blend = Math.min(1, safeDt * 11);
  const next = clampRivalHeadingRad(safeCurrent + (targetHeading - safeCurrent) * blend);
  return Math.abs(next) < 0.002 && targetHeading === 0 ? 0 : next;
}

type RivalHeadingCarrier = RivalLifecycleEntity & {
  heading?: number;
  tiltAngle?: number;
  steerAngle?: number;
  visualRot?: number;
  rotation?: number;
  spinAngle?: number;
  spinTimer?: number;
  takedownSpinAngle?: number;
  vx?: number;
  lateralVx?: number;
};

function stabilizeAliveRivalHeading(
  entity: RivalHeadingCarrier,
  lateralVx: number,
  dt: number
): number {
  // Permite animação curta de spin-out APENAS após K.O. (HP <= 0 ou derrotado)
  if ((entity.hp !== undefined && entity.hp <= 0) || isRivalOrNemesisDefeated(entity)) {
    return typeof entity.heading === 'number' ? entity.heading : 0;
  }

  const currentHeading =
    typeof entity.heading === 'number'
      ? entity.heading
      : typeof entity.tiltAngle === 'number'
        ? entity.tiltAngle
        : typeof entity.steerAngle === 'number'
          ? entity.steerAngle
          : 0;
  const nextHeading = computeClampedRivalHeading(currentHeading, lateralVx, dt);

  if ('heading' in entity || typeof entity.heading === 'number') {
    entity.heading = nextHeading;
  }
  if ('tiltAngle' in entity || typeof entity.tiltAngle === 'number') {
    entity.tiltAngle = nextHeading;
  }
  if (typeof entity.steerAngle === 'number') {
    entity.steerAngle = nextHeading;
  }
  if (typeof entity.visualRot === 'number') {
    entity.visualRot = nextHeading;
  }
  if (typeof entity.rotation === 'number') {
    entity.rotation = nextHeading;
  }
  // Nunca permitir que um piloto vivo ande atravessado a 90° por spinAngle residual
  if (typeof entity.spinAngle === 'number' && Math.abs(entity.spinAngle) > RIVAL_MAX_HEADING_RAD) {
    entity.spinAngle = nextHeading;
  }
  if (
    typeof entity.takedownSpinAngle === 'number' &&
    Math.abs(entity.takedownSpinAngle) > RIVAL_MAX_HEADING_RAD
  ) {
    entity.takedownSpinAngle = 0;
  }
  if (typeof entity.spinTimer === 'number' && entity.spinTimer > 0) {
    entity.spinTimer = 0;
  }

  return nextHeading;
}

function getWallSlamNowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function stepRacerWallSlamCooldown(entity: object, dt: number): void {
  racerWallSlamSteppedSet.add(entity);
  const cur = racerWallSlamCooldownSecMap.get(entity);
  if (cur !== undefined && cur > 0) {
    const next = cur - Math.max(0, Math.min(0.1, dt));
    racerWallSlamCooldownSecMap.set(entity, next > 0 ? next : 0);
  }
}

function isRacerWallSlamProtected(entity: object, nowMs: number): boolean {
  if (racerWallSlamSteppedSet.has(entity)) {
    return (racerWallSlamCooldownSecMap.get(entity) ?? 0) > 0;
  }
  const lastMs = racerWallSlamLastHitMsMap.get(entity);
  return lastMs !== undefined && nowMs - lastMs < RACER_WALL_SLAM_COOLDOWN_SEC * 1000;
}

function markRacerWallSlamCooldown(entity: object, nowMs: number): void {
  racerWallSlamCooldownSecMap.set(entity, RACER_WALL_SLAM_COOLDOWN_SEC);
  racerWallSlamLastHitMsMap.set(entity, nowMs);
}

function getSafeInnerRoadMaxOffset(
  roadHalfWidth: number,
  vehicleWidth: number,
  marginPx = 5
): number {
  return Math.max(0, roadHalfWidth - vehicleWidth * 0.5 - marginPx);
}

function clampToInnerRoad(
  offsetX: number,
  roadHalfWidth: number,
  vehicleWidth: number,
  marginPx = 5
): number {
  const maxOff = getSafeInnerRoadMaxOffset(roadHalfWidth, vehicleWidth, marginPx);
  return Math.max(-maxOff, Math.min(maxOff, offsetX));
}

function getRacerSafeRoadMaxOffset(roadHalfWidth: number, vehicleWidth: number): number {
  // Keeps at least 1 full car width between the racer's outer edge and the guardrail
  return Math.max(0, roadHalfWidth - vehicleWidth * 1.5);
}

function clampRacerToSafeRoad(
  offsetX: number,
  roadHalfWidth: number,
  vehicleWidth: number
): number {
  const maxOff = getRacerSafeRoadMaxOffset(roadHalfWidth, vehicleWidth);
  return Math.max(-maxOff, Math.min(maxOff, offsetX));
}

function applyRacerGuardrailInwardTarget(
  currentOffsetX: number,
  desiredOffsetX: number,
  roadHalfWidth: number,
  vehicleWidth: number
): number {
  const safeMaxOff = getRacerSafeRoadMaxOffset(roadHalfWidth, vehicleWidth);
  let target = Math.max(-safeMaxOff, Math.min(safeMaxOff, desiredOffsetX));
  const distToWall = roadHalfWidth - vehicleWidth * 0.5 - Math.abs(currentOffsetX);
  if (distToWall < RACER_GUARDRAIL_AVOID_PX) {
    const inwardLimit = Math.max(
      0,
      Math.min(safeMaxOff, roadHalfWidth - vehicleWidth * 0.5 - RACER_GUARDRAIL_AVOID_PX)
    );
    if (currentOffsetX >= 0) {
      target = Math.min(target, inwardLimit);
    } else {
      target = Math.max(target, -inwardLimit);
    }
  }
  return target;
}

export function assignCivilianArchetype(
  rand: () => number = Math.random
): Required<Pick<NpcArchetypeFields, 'archetype' | 'archetypeIntensity'>> & {
  archetypeTimer?: number;
} {
  const archetype =
    CIVILIAN_ARCHETYPES[Math.floor(rand() * CIVILIAN_ARCHETYPES.length) % CIVILIAN_ARCHETYPES.length];
  const archetypeIntensity = clampArchetypeUnit(0.4 + rand() * 0.55);
  if (archetype === 'SURPRESA') {
    return {
      archetype,
      archetypeIntensity,
      archetypeTimer: 8 + rand() * 4,
    };
  }
  return {
    archetype,
    archetypeIntensity,
  };
}

export function assignPoliceArchetype(
  params: { policeTier?: PoliceTier; isMotorcycle?: boolean },
  rand: () => number = Math.random
): Required<Pick<NpcArchetypeFields, 'archetype' | 'archetypeIntensity'>> {
  const archetypeIntensity = clampArchetypeUnit(0.55 + rand() * 0.4);
  if (params.isMotorcycle || params.policeTier === 3) {
    return { archetype: 'MOTO_FLANQUEADORA', archetypeIntensity };
  }
  if (params.policeTier === 2) {
    return { archetype: 'INTERCEPTADORA', archetypeIntensity };
  }
  return { archetype: 'PATRULHA', archetypeIntensity };
}

export function assignRivalArchetype(
  rankPosition: number,
  rand: () => number = Math.random
): Required<Pick<NpcArchetypeFields, 'archetype' | 'archetypeIntensity'>> & {
  archetypeTimer?: number;
  archetypeActiveMode: RivalArchetypeActiveMode;
} {
  const rank = Math.max(1, Math.min(100, Math.round(rankPosition)));
  const roll = rand();
  let archetype: 'AGRESSIVO' | 'TECNICO' | 'IMPREVISIVEL';
  let intensityMin: number;
  let intensityMax: number;

  if (rank >= 76) {
    // 76-100: maioria AGRESSIVO, intensidade 0.3..0.5
    archetype = roll < 0.75 ? 'AGRESSIVO' : 'TECNICO';
    intensityMin = 0.3;
    intensityMax = 0.5;
  } else if (rank >= 51) {
    // 51-75: mix AGRESSIVO e TECNICO, intensidade 0.5..0.7
    archetype = roll < 0.5 ? 'AGRESSIVO' : 'TECNICO';
    intensityMin = 0.5;
    intensityMax = 0.7;
  } else if (rank >= 26) {
    // 26-50: maioria TECNICO e IMPREVISIVEL, intensidade 0.6..0.8
    archetype = roll < 0.5 ? 'TECNICO' : roll < 0.9 ? 'IMPREVISIVEL' : 'AGRESSIVO';
    intensityMin = 0.6;
    intensityMax = 0.8;
  } else {
    // 1-25: TECNICO e IMPREVISIVEL, intensidade 0.8..1.0
    archetype = roll < 0.5 ? 'TECNICO' : 'IMPREVISIVEL';
    intensityMin = 0.8;
    intensityMax = 1.0;
  }

  const archetypeIntensity = clampArchetypeUnit(
    intensityMin + rand() * (intensityMax - intensityMin)
  );
  if (archetype === 'IMPREVISIVEL') {
    return {
      archetype,
      archetypeIntensity,
      archetypeTimer: 8 + rand() * 4,
      archetypeActiveMode: rand() < 0.5 ? 'AGRESSIVO' : 'TECNICO',
    };
  }
  return {
    archetype,
    archetypeIntensity,
    archetypeActiveMode: archetype,
  };
}

export const TRACK_PX_PER_METER =
  (3.6 * WORLD_SCROLL_PX_PER_KMH) / DISTANCE_METERS_PER_KMH_FACTOR;
export const CAMPAIGN_COMMON_RIVALS_PER_STAGE = 3;
export const CAMPAIGN_TOTAL_RIVALS_PER_STAGE = 4;
export const CAMPAIGN_NEMESIS_SPAWN_PROGRESS = 0.55;
export const CAMPAIGN_NEMESIS_DUEL_PROGRESS = 0.80;
export const CAMPAIGN_NEMESIS_SPAWN_AHEAD_METERS = 140;
export const CAMPAIGN_NEMESIS_SPAWN_AHEAD_TIME_SEC = 2.0;
export const CAMPAIGN_NEMESIS_INITIAL_SPEED_RATIO = 0.92;
export const CAMPAIGN_NEMESIS_MAX_SPEED_CAP_RATIO = 1.05;
export const CAMPAIGN_NEMESIS_PRE_DUEL_MIN_REL_METERS = -25;
export const CAMPAIGN_NEMESIS_PRE_DUEL_MAX_REL_METERS = 35;
export const CAMPAIGN_NEMESIS_PRE_DUEL_MIN_PACE_RATIO = 0.97;
export const CAMPAIGN_NEMESIS_PRE_DUEL_MAX_PACE_RATIO = 1.02;

// Legacy aliases kept synchronized with the 55% single-spawn Campaign Nemesis rule
export const KAITO_MIN_RIVALS_BEATEN = 0;
export const KAITO_MIN_RIVALS_OVERTAKEN = 0;
export const KAITO_MIN_STAGE_PROGRESS = CAMPAIGN_NEMESIS_SPAWN_PROGRESS;
export const KAITO_SPAWN_TOP_Y = -52;
export const KAITO_MIN_SPAWN_CLEARANCE_Y = 180;

export function isCampaignTrackForNemesis(
  trackId: AnyTrackId | string | null | undefined = activeEcosystemTrackId,
  isBonusTrack = false
): boolean {
  if (isBonusTrack) return false;
  if (trackId === null || trackId === undefined) return false;
  if (typeof trackId === 'string') {
    const raw = trackId.trim().toUpperCase();
    if (raw.startsWith('B') || raw.startsWith('E')) return false;
  }
  return getCampaignNemesisProfile(trackId) !== null;
}

export function resolveCampaignNemesisForStage(
  trackId: AnyTrackId | string | null | undefined = activeEcosystemTrackId,
  isBonusTrack = false
): CampaignNemesisProfile | null {
  if (!isCampaignTrackForNemesis(trackId, isBonusTrack)) return null;
  return getCampaignNemesisProfile(trackId);
}

/**
 * Rule 1: The resident Nemesis is the 4th and final rival of the campaign stage (occupying rankTarget).
 * Ensures only 3 common rivals spawn before the Nemesis so the rank math remains exact.
 */
export function getMaxCommonRivalsForStage(
  trackId: AnyTrackId | string | null | undefined = activeEcosystemTrackId,
  isBonusTrack = false
): number {
  if (isCampaignTrackForNemesis(trackId, isBonusTrack)) {
    return CAMPAIGN_COMMON_RIVALS_PER_STAGE;
  }
  return CAMPAIGN_TOTAL_RIVALS_PER_STAGE;
}

export function canSpawnCampaignCommonRival(
  commonRivalsSpawnedCount: number,
  trackId: AnyTrackId | string | null | undefined = activeEcosystemTrackId,
  isBonusTrack = false
): boolean {
  return (
    Math.max(0, Math.floor(commonRivalsSpawnedCount)) <
    getMaxCommonRivalsForStage(trackId, isBonusTrack)
  );
}

export function assignCampaignNemesisArchetype(
  trackId: AnyTrackId | string | null | undefined = activeEcosystemTrackId
): Required<
  Pick<NpcArchetypeFields, 'archetype' | 'archetypeIntensity' | 'archetypeActiveMode'>
> & {
  nome: string;
  archetypeTimer?: number;
} {
  const profile =
    getCampaignNemesisProfile(trackId) ??
    getCampaignNemesisProfile(activeEcosystemTrackId) ??
    CAMPAIGN_NEMESIS[1];
  const activeMode: RivalArchetypeActiveMode =
    profile.archetype === 'AGRESSIVO' ? 'AGRESSIVO' : 'TECNICO';
  if (profile.archetype === 'IMPREVISIVEL') {
    return {
      nome: profile.nome,
      archetype: profile.archetype,
      archetypeIntensity: clampArchetypeUnit(profile.intensity),
      archetypeActiveMode: activeMode,
      archetypeTimer: 9.0,
    };
  }
  return {
    nome: profile.nome,
    archetype: profile.archetype,
    archetypeIntensity: clampArchetypeUnit(profile.intensity),
    archetypeActiveMode: activeMode,
  };
}

const sharedAssignedNemesisArchetypeResult: Required<
  Pick<NpcArchetypeFields, 'archetype' | 'archetypeIntensity' | 'archetypeActiveMode'>
> & {
  bossName: string;
  alertText: string;
  bannerTitle: string;
  bannerSubtitle: string;
} = {
  archetype: CAMPAIGN_NEMESIS[1].archetype,
  archetypeIntensity: CAMPAIGN_NEMESIS[1].intensity,
  archetypeActiveMode: CAMPAIGN_NEMESIS[1].archetype === 'AGRESSIVO' ? 'AGRESSIVO' : 'TECNICO',
  bossName: CAMPAIGN_NEMESIS[1].nome,
  alertText: `NÊMESIS: ${CAMPAIGN_NEMESIS[1].nome} NA PISTA!`,
  bannerTitle: `NÊMESIS: ${CAMPAIGN_NEMESIS[1].nome} NA PISTA!`,
  bannerSubtitle: `ESTILO: ${CAMPAIGN_NEMESIS[1].archetype}`,
};

export function assignKaitoArchetype(
  trackId: AnyTrackId | string | null | undefined = activeEcosystemTrackId
): Required<
  Pick<NpcArchetypeFields, 'archetype' | 'archetypeIntensity' | 'archetypeActiveMode'>
> & {
  bossName: string;
  alertText: string;
  bannerTitle: string;
  bannerSubtitle: string;
} {
  const profile =
    getCampaignNemesisProfile(trackId) ??
    getCampaignNemesisProfile(activeEcosystemTrackId) ??
    CAMPAIGN_NEMESIS[1];
  const dynamicTitle = formatCampaignNemesisAlertText(profile.nome);
  const dynamicSub = formatCampaignNemesisBannerSubtitle(profile.archetype);
  sharedAssignedNemesisArchetypeResult.archetype = profile.archetype;
  sharedAssignedNemesisArchetypeResult.archetypeIntensity = clampArchetypeUnit(profile.intensity);
  sharedAssignedNemesisArchetypeResult.archetypeActiveMode =
    profile.archetype === 'AGRESSIVO' ? 'AGRESSIVO' : 'TECNICO';
  sharedAssignedNemesisArchetypeResult.bossName = profile.nome;
  sharedAssignedNemesisArchetypeResult.alertText = dynamicTitle;
  sharedAssignedNemesisArchetypeResult.bannerTitle = dynamicTitle;
  sharedAssignedNemesisArchetypeResult.bannerSubtitle = dynamicSub;
  return sharedAssignedNemesisArchetypeResult;
}

export interface KaitoSpawnObstacle {
  roadOffsetX: number;
  y: number;
  width?: number;
  height?: number;
  speedKmh?: number;
}

export interface NemesisRuntimeMetadata {
  visualClass?: 'racer';
  spriteClass?: 'racer';
  isPolice?: boolean;
  hasSiren?: boolean;
  hasLightbar?: boolean;
  alertText?: string;
  bannerTitle?: string;
  bannerSubtitle?: string;
  defeated?: boolean;
  isDead?: boolean;
  hideLabel?: boolean;
  hideHpBar?: boolean;
  overtakeCounted?: boolean;
  takedownCounted?: boolean;
  rankTargetConquered?: boolean;
  kind?: string;
  policeTier?: number;
}

export type RivalLifecycleEntity = object & {
  hp?: number;
  maxHp?: number;
  isNeutralized?: boolean;
  takedownDefeated?: boolean;
  wrecked?: boolean;
  phase?: string;
  timer?: number;
  bumpFlashTimer?: number;
  sideRamTelegraphTimer?: number;
  sideRamLungeTimer?: number;
  triggeredThisStage?: boolean;
  bossName?: string;
  archetype?: BehaviorArchetype;
  isUsingNitro?: boolean;
  nitroTimer?: number;
  defeated?: boolean;
  isDead?: boolean;
  hideLabel?: boolean;
  hideHpBar?: boolean;
  alertText?: string;
  bannerTitle?: string;
  bannerSubtitle?: string;
  overtakeCounted?: boolean;
  takedownCounted?: boolean;
  rankTargetConquered?: boolean;
};

export interface CampaignNemesisBannerCopy {
  bossName: string;
  archetype: BehaviorArchetype;
  alertText: string;
  bannerTitle: string;
  bannerSubtitle: string;
  visualClass: 'racer';
  isPolice: false;
  hasSiren: false;
}

function formatCampaignNemesisAlertText(nome: string): string {
  return `NÊMESIS: ${nome} NA PISTA!`;
}

function formatCampaignNemesisBannerSubtitle(archetype: BehaviorArchetype): string {
  return `ESTILO: ${archetype}`;
}

function isLegacyFixedNemesisText(text: string | undefined): boolean {
  if (!text) return true;
  const upper = text.toUpperCase();
  return (
    upper.includes('SIDE-RAM') ||
    upper.includes('CAÇADOR BLINDADO') ||
    upper.includes('CACADOR BLINDADO') ||
    upper.includes('NÊMESIS KAITO NA PISTA')
  );
}

const sharedCampaignNemesisBannerCopy: CampaignNemesisBannerCopy = {
  bossName: CAMPAIGN_NEMESIS[1].nome,
  archetype: CAMPAIGN_NEMESIS[1].archetype,
  alertText: formatCampaignNemesisAlertText(CAMPAIGN_NEMESIS[1].nome),
  bannerTitle: formatCampaignNemesisAlertText(CAMPAIGN_NEMESIS[1].nome),
  bannerSubtitle: formatCampaignNemesisBannerSubtitle(CAMPAIGN_NEMESIS[1].archetype),
  visualClass: 'racer',
  isPolice: false,
  hasSiren: false,
};

const sharedFallbackNemesisCopy = {
  alertText: formatCampaignNemesisAlertText(CAMPAIGN_NEMESIS[1].nome),
  bannerTitle: formatCampaignNemesisAlertText(CAMPAIGN_NEMESIS[1].nome),
  bannerSubtitle: formatCampaignNemesisBannerSubtitle(CAMPAIGN_NEMESIS[1].archetype),
};

function isPoliceVisualId(carId: string | undefined): boolean {
  if (!carId) return false;
  const upper = carId.toUpperCase();
  return (
    upper.includes('POLICE') ||
    upper.includes('PATROL') ||
    upper.includes('SWAT') ||
    upper.includes('INTERCEPTOR') ||
    upper.includes('VIATURA') ||
    upper.includes('CRUISER')
  );
}

function applyCampaignNemesisVisualAndCopy(
  nemesis: NemesisState,
  profile: CampaignNemesisProfile | null,
  fallbackName: string,
  fallbackArchetype: BehaviorArchetype
): { alertText: string; bannerTitle: string; bannerSubtitle: string } {
  const meta = nemesis as NemesisState & NemesisRuntimeMetadata;
  meta.visualClass = 'racer';
  meta.spriteClass = 'racer';
  meta.isPolice = false;
  meta.hasSiren = false;
  meta.hasLightbar = false;

  if (profile) {
    // Garante que a Nemesis de campanha NUNCA use classe/sprite de viatura policial
    if (meta.kind === 'police') {
      meta.kind = 'racer';
    }
    if (meta.policeTier !== undefined) {
      meta.policeTier = undefined;
    }
    if (isPoliceVisualId(nemesis.bossCarId)) {
      nemesis.bossCarId = undefined;
    }
    const safeAlert = isLegacyFixedNemesisText(profile.alertText)
      ? formatCampaignNemesisAlertText(profile.nome)
      : profile.alertText;
    const safeTitle = isLegacyFixedNemesisText(profile.bannerTitle)
      ? formatCampaignNemesisAlertText(profile.nome)
      : profile.bannerTitle;
    const formattedSubtitle = formatCampaignNemesisBannerSubtitle(profile.archetype);
    meta.alertText = safeAlert;
    meta.bannerTitle = safeTitle;
    meta.bannerSubtitle = formattedSubtitle;
    sharedFallbackNemesisCopy.alertText = safeAlert;
    sharedFallbackNemesisCopy.bannerTitle = safeTitle;
    sharedFallbackNemesisCopy.bannerSubtitle = formattedSubtitle;
    return sharedFallbackNemesisCopy;
  }

  const alertText = formatCampaignNemesisAlertText(fallbackName);
  const bannerSubtitle = formatCampaignNemesisBannerSubtitle(fallbackArchetype);
  meta.alertText = alertText;
  meta.bannerTitle = alertText;
  meta.bannerSubtitle = bannerSubtitle;
  sharedFallbackNemesisCopy.alertText = alertText;
  sharedFallbackNemesisCopy.bannerTitle = alertText;
  sharedFallbackNemesisCopy.bannerSubtitle = bannerSubtitle;
  return sharedFallbackNemesisCopy;
}

export function getCampaignNemesisBannerCopy(
  trackId: AnyTrackId | string | null | undefined = activeEcosystemTrackId
): CampaignNemesisBannerCopy {
  const profile =
    getCampaignNemesisProfile(trackId) ??
    getCampaignNemesisProfile(activeEcosystemTrackId) ??
    CAMPAIGN_NEMESIS[1];
  const safeAlert = isLegacyFixedNemesisText(profile.alertText)
    ? formatCampaignNemesisAlertText(profile.nome)
    : profile.alertText;
  const safeTitle = isLegacyFixedNemesisText(profile.bannerTitle)
    ? formatCampaignNemesisAlertText(profile.nome)
    : profile.bannerTitle;
  sharedCampaignNemesisBannerCopy.bossName = profile.nome;
  sharedCampaignNemesisBannerCopy.archetype = profile.archetype;
  sharedCampaignNemesisBannerCopy.alertText = safeAlert;
  sharedCampaignNemesisBannerCopy.bannerTitle = safeTitle;
  sharedCampaignNemesisBannerCopy.bannerSubtitle = formatCampaignNemesisBannerSubtitle(
    profile.archetype
  );
  sharedCampaignNemesisBannerCopy.visualClass = 'racer';
  sharedCampaignNemesisBannerCopy.isPolice = false;
  sharedCampaignNemesisBannerCopy.hasSiren = false;
  return sharedCampaignNemesisBannerCopy;
}

export function isRivalOrNemesisDefeated(entity: RivalLifecycleEntity | null | undefined): boolean {
  if (!entity) return false;
  if (
    typeof entity.triggeredThisStage === 'boolean' &&
    !entity.triggeredThisStage &&
    entity.phase === 'idle'
  ) {
    return false;
  }
  if (entity.defeated || entity.isDead || entity.isNeutralized || entity.takedownDefeated) {
    return true;
  }
  if (entity.wrecked) return true;
  if (entity.hp !== undefined && entity.hp <= 0) return true;
  if (entity.phase === 'done') return true;
  return defeatedRivalEntities.has(entity) || permanentlyResolvedNemesisEntities.has(entity);
}

export function markRivalOrNemesisDefeated(
  entity: RivalLifecycleEntity,
  cause: 'ko' | 'overtaken' = 'ko'
): void {
  const isKo = cause === 'ko' || (entity.hp !== undefined && entity.hp <= 0);
  entity.defeated = true;
  if (isKo) {
    entity.isDead = true;
    entity.hideLabel = true;
    entity.hideHpBar = true;
    if (entity.hp !== undefined) {
      entity.hp = 0;
    }
    if ('wrecked' in entity) {
      entity.wrecked = true;
    }
    if (entity.timer !== undefined) {
      entity.timer = 0;
    }
    if (entity.bumpFlashTimer !== undefined) {
      entity.bumpFlashTimer = 0;
    }
    if (entity.sideRamTelegraphTimer !== undefined) {
      entity.sideRamTelegraphTimer = 0;
    }
    if (entity.sideRamLungeTimer !== undefined) {
      entity.sideRamLungeTimer = 0;
    }
    entity.alertText = undefined;
    entity.bannerTitle = undefined;
    entity.bannerSubtitle = undefined;
  }
  if ('isNeutralized' in entity || isKo) {
    entity.isNeutralized = true;
  }
  if ('takedownDefeated' in entity || isKo) {
    entity.takedownDefeated = true;
  }
  if (typeof entity.phase === 'string') {
    entity.phase = 'done';
  }
  if (typeof entity.triggeredThisStage === 'boolean') {
    entity.triggeredThisStage = true;
  }
  if (entity.isUsingNitro) {
    entity.isUsingNitro = false;
  }
  if (entity.nitroTimer !== undefined && entity.nitroTimer > 0) {
    entity.nitroTimer = 0;
  }
  defeatedRivalEntities.add(entity);

  const duel = rivalSustainedDuelMap.get(entity);
  if (duel) {
    duel.duelTimer = 0;
    duel.duelActive = false;
    duel.canDespawnByDistance = true;
    duel.duelEndedByKo = isKo;
  }

  if (
    typeof entity.triggeredThisStage === 'boolean' ||
    typeof entity.phase === 'string' ||
    typeof entity.bossName === 'string' ||
    entity.archetype === 'KAITO'
  ) {
    entity.rankTargetConquered = true;
    permanentlyResolvedNemesisEntities.add(entity);
    campaignNemesisResolvedThisRun = true;
  }
}

export function tryConsumeRivalTakedownOnce(entity: RivalLifecycleEntity): boolean {
  if (entity.takedownCounted || countedTakedownEntities.has(entity)) {
    markRivalOrNemesisDefeated(entity, 'ko');
    return false;
  }
  entity.takedownCounted = true;
  countedTakedownEntities.add(entity);
  markRivalOrNemesisDefeated(entity, 'ko');
  return true;
}

export function tryConsumeRivalOvertakeOnce(entity: RivalLifecycleEntity): boolean {
  const isNemesis =
    typeof entity.triggeredThisStage === 'boolean' ||
    typeof entity.phase === 'string' ||
    typeof entity.bossName === 'string' ||
    entity.archetype === 'KAITO';
  // Rule 2: A Nemesis de campanha NUNCA é encerrada nem apagada ao ser ultrapassada antes da linha de chegada;
  // ela permanece na cola (55%-80%) e disputa o duelo final (80%-100%) até K.O. ou chegada.
  if (
    isNemesis &&
    isCampaignTrackForNemesis(activeEcosystemTrackId, false) &&
    activeEcosystemStageProgress < 0.995 &&
    (entity.hp === undefined || entity.hp > 0)
  ) {
    return false;
  }
  if (entity.overtakeCounted || countedOvertakeEntities.has(entity)) {
    return false;
  }
  entity.overtakeCounted = true;
  countedOvertakeEntities.add(entity);
  if (isNemesis) {
    entity.rankTargetConquered = true;
    permanentlyResolvedNemesisEntities.add(entity);
    campaignNemesisResolvedThisRun = true;
  }
  return true;
}

export interface RivalSlamDamageResult {
  applied: boolean;
  damageDealt: number;
  remainingHp: number;
  justDefeated: boolean;
  awardScore: boolean;
  countTakedown: boolean;
}

const sharedRivalSlamDamageResult: RivalSlamDamageResult = {
  applied: false,
  damageDealt: 0,
  remainingHp: 0,
  justDefeated: false,
  awardScore: false,
  countTakedown: false,
};

/**
 * Aplica dano de WALL SLAM / TRAFFIC SLAM em qualquer rival ou Nemesis:
 * - Bloqueia imediatamente qualquer dano/pontuação adicional assim que HP <= 0 / derrotado.
 * - Nemesis de campanha nunca morre nem sofre dano ambiental antes de entrar em duelo (80%).
 * - Máximo 15% do maxHp por impacto de muro com 1,5s de proteção entre impactos; nenhum piloto morre em 1 batida.
 */
export function applyRivalOrNemesisSlamDamage(
  entity: RivalLifecycleEntity,
  damage: number
): RivalSlamDamageResult {
  if ((entity.hp !== undefined && entity.hp <= 0) || isRivalOrNemesisDefeated(entity)) {
    markRivalOrNemesisDefeated(entity, 'ko');
    sharedRivalSlamDamageResult.applied = false;
    sharedRivalSlamDamageResult.damageDealt = 0;
    sharedRivalSlamDamageResult.remainingHp = 0;
    sharedRivalSlamDamageResult.justDefeated = false;
    sharedRivalSlamDamageResult.awardScore = false;
    sharedRivalSlamDamageResult.countTakedown = false;
    return sharedRivalSlamDamageResult;
  }

  const maxHp = Math.max(1, entity.maxHp ?? entity.hp ?? 100);
  const currentHp = Math.max(0, entity.hp ?? maxHp);

  // Rule 3: Nemesis de campanha nunca sofre dano letal/ambiental antes de entrar em duelo (80%)
  const isNemesisEntity =
    entity.archetype === 'KAITO' ||
    typeof entity.triggeredThisStage === 'boolean' ||
    typeof entity.phase === 'string' ||
    typeof entity.bossName === 'string';
  if (
    isNemesisEntity &&
    isCampaignTrackForNemesis(activeEcosystemTrackId, false) &&
    activeEcosystemStageProgress < CAMPAIGN_NEMESIS_DUEL_PROGRESS
  ) {
    sharedRivalSlamDamageResult.applied = false;
    sharedRivalSlamDamageResult.damageDealt = 0;
    sharedRivalSlamDamageResult.remainingHp = currentHp;
    sharedRivalSlamDamageResult.justDefeated = false;
    sharedRivalSlamDamageResult.awardScore = false;
    sharedRivalSlamDamageResult.countTakedown = false;
    return sharedRivalSlamDamageResult;
  }

  const nowMs = getWallSlamNowMs();
  if (isRacerWallSlamProtected(entity, nowMs)) {
    sharedRivalSlamDamageResult.applied = false;
    sharedRivalSlamDamageResult.damageDealt = 0;
    sharedRivalSlamDamageResult.remainingHp = currentHp;
    sharedRivalSlamDamageResult.justDefeated = false;
    sharedRivalSlamDamageResult.awardScore = false;
    sharedRivalSlamDamageResult.countTakedown = false;
    return sharedRivalSlamDamageResult;
  }

  // Rule 1: Máximo 15% do maxHp por impacto de muro, 1.5s de proteção, e nunca morre em uma única batida
  const maxSingleHitDamage = Math.max(1, Math.round(maxHp * RACER_WALL_SLAM_MAX_HP_RATIO));
  let safeDamage = Math.min(Math.max(0, damage), maxSingleHitDamage);
  if (currentHp >= maxHp && safeDamage >= currentHp) {
    safeDamage = Math.max(0, currentHp - 1);
  }

  if (safeDamage <= 0) {
    sharedRivalSlamDamageResult.applied = false;
    sharedRivalSlamDamageResult.damageDealt = 0;
    sharedRivalSlamDamageResult.remainingHp = currentHp;
    sharedRivalSlamDamageResult.justDefeated = false;
    sharedRivalSlamDamageResult.awardScore = false;
    sharedRivalSlamDamageResult.countTakedown = false;
    return sharedRivalSlamDamageResult;
  }

  markRacerWallSlamCooldown(entity, nowMs);
  const nextHp = Math.max(0, currentHp - safeDamage);
  entity.hp = nextHp;

  let justDefeated = false;
  let countTakedown = false;
  if (nextHp <= 0) {
    justDefeated = true;
    countTakedown = tryConsumeRivalTakedownOnce(entity);
  }

  sharedRivalSlamDamageResult.applied = true;
  sharedRivalSlamDamageResult.damageDealt = currentHp - nextHp;
  sharedRivalSlamDamageResult.remainingHp = nextHp;
  sharedRivalSlamDamageResult.justDefeated = justDefeated;
  sharedRivalSlamDamageResult.awardScore = true;
  sharedRivalSlamDamageResult.countTakedown = countTakedown;
  return sharedRivalSlamDamageResult;
}

export interface KaitoSpawnTriggerParams {
  rivalsOvertaken?: number;
  rivalsKnockedOut?: number;
  distanceMeters: number;
  totalStageDistanceMeters: number;
  stageProgress?: number;
  kaitoSpawnedThisRun: boolean;
  nemesis?: Pick<NemesisState, 'triggeredThisStage' | 'phase' | 'hp' | 'isNeutralized'> &
    NemesisRuntimeMetadata;
}

export interface KaitoSpawnConfig {
  stageId?: AnyTrackId | string;
  isBonusTrack?: boolean;
  roadCenterX?: number;
  roadHalfWidth?: number;
  traffic?: TrafficCar[];
  activeRivals?: KaitoSpawnObstacle[];
  minSafeClearanceY?: number;
  kaitoWidth?: number;
  kaitoHeight?: number;
  playerSpeedKmh: number;
  playerMaxSpeedKmh?: number;
  playerY?: number;
  topY?: number;
  maxHp?: number;
  duelDurationSec?: number;
  bossName?: string;
}

export interface KaitoSpawnResult {
  spawned: boolean;
  initialSpeedKmh: number;
  maxSpeedCapKmh: number;
  aheadDistancePx: number;
  aheadDistanceMeters: number;
  aheadTimeSec: number;
  spawnOffsetX: number;
  spawnY: number;
  kaitoSpawnedThisRun: boolean;
  bossName: string;
  archetype: BehaviorArchetype;
  archetypeIntensity: number;
  visualClass: 'racer';
  isPolice: false;
  hasSiren: false;
  alertText: string;
  bannerTitle: string;
  bannerSubtitle: string;
}

const sharedKaitoSpawnResult: KaitoSpawnResult = {
  spawned: false,
  initialSpeedKmh: 0,
  maxSpeedCapKmh: 0,
  aheadDistancePx: Math.round(CAMPAIGN_NEMESIS_SPAWN_AHEAD_METERS * TRACK_PX_PER_METER),
  aheadDistanceMeters: CAMPAIGN_NEMESIS_SPAWN_AHEAD_METERS,
  aheadTimeSec: CAMPAIGN_NEMESIS_SPAWN_AHEAD_TIME_SEC,
  spawnOffsetX: 0,
  spawnY: KAITO_SPAWN_TOP_Y,
  kaitoSpawnedThisRun: false,
  bossName: CAMPAIGN_NEMESIS[1].nome,
  archetype: CAMPAIGN_NEMESIS[1].archetype,
  archetypeIntensity: CAMPAIGN_NEMESIS[1].intensity,
  visualClass: 'racer',
  isPolice: false,
  hasSiren: false,
  alertText: formatCampaignNemesisAlertText(CAMPAIGN_NEMESIS[1].nome),
  bannerTitle: formatCampaignNemesisAlertText(CAMPAIGN_NEMESIS[1].nome),
  bannerSubtitle: formatCampaignNemesisBannerSubtitle(CAMPAIGN_NEMESIS[1].archetype),
};

/**
 * Rule 1: The resident Nemesis spawns ONCE at 55% stage distance and NEVER respawns
 * after being defeated, neutralized, or overtaken.
 */
export function shouldSpawnKaitoNemesis(params: KaitoSpawnTriggerParams): boolean {
  const stageProgress =
    params.stageProgress !== undefined
      ? params.stageProgress
      : params.totalStageDistanceMeters > 0
        ? params.distanceMeters / params.totalStageDistanceMeters
        : 0;
  activeEcosystemStageProgress = Math.max(0, Math.min(1, stageProgress));
  if (Number.isFinite(params.totalStageDistanceMeters) && params.totalStageDistanceMeters > 0) {
    activeEcosystemStageDistanceMeters = params.totalStageDistanceMeters;
  }
  if (Number.isFinite(params.distanceMeters) && params.distanceMeters >= 0) {
    activeEcosystemDistanceMeters = params.distanceMeters;
    ecosystemDistanceExplicitThisFrame = true;
  }
  if (params.kaitoSpawnedThisRun || campaignNemesisResolvedThisRun) return false;
  if (params.nemesis) {
    const n = params.nemesis;
    if (
      n.triggeredThisStage ||
      n.isNeutralized ||
      n.phase === 'done' ||
      n.defeated ||
      n.isDead ||
      n.overtakeCounted ||
      n.takedownCounted ||
      permanentlyResolvedNemesisEntities.has(n) ||
      (n.hp !== undefined && n.hp <= 0 && n.triggeredThisStage)
    ) {
      return false;
    }
  }
  return stageProgress >= CAMPAIGN_NEMESIS_SPAWN_PROGRESS;
}

/**
 * Rule 1: Spawns ~160 real meters ahead of the player using the exact same track spatial scale
 * (TRACK_PX_PER_METER = 3.6 * WORLD_SCROLL_PX_PER_KMH / DISTANCE_METERS_PER_KMH_FACTOR),
 * never +4244m or +5129m.
 */
export function computeCampaignNemesisSpawnAheadPx(_playerSpeedKmh?: number): number {
  return Math.round(CAMPAIGN_NEMESIS_SPAWN_AHEAD_METERS * TRACK_PX_PER_METER);
}

const sharedCampaignNemesisInitialSpeedResult = {
  initialSpeedKmh: 0,
  maxSpeedCapKmh: 0,
};

export function computeCampaignNemesisInitialSpeedKmh(
  playerSpeedKmh: number,
  playerMaxSpeedKmh?: number
): { initialSpeedKmh: number; maxSpeedCapKmh: number } {
  const effectiveMaxSpeed =
    playerMaxSpeedKmh !== undefined && Number.isFinite(playerMaxSpeedKmh) && playerMaxSpeedKmh > 0
      ? playerMaxSpeedKmh
      : Math.max(playerSpeedKmh, 340);
  const maxSpeedCapKmh = effectiveMaxSpeed * CAMPAIGN_NEMESIS_MAX_SPEED_CAP_RATIO;
  const rawSpeedKmh = Math.max(0, playerSpeedKmh) * CAMPAIGN_NEMESIS_INITIAL_SPEED_RATIO;
  sharedCampaignNemesisInitialSpeedResult.initialSpeedKmh = Math.max(
    0,
    Math.min(rawSpeedKmh, maxSpeedCapKmh)
  );
  sharedCampaignNemesisInitialSpeedResult.maxSpeedCapKmh = maxSpeedCapKmh;
  return sharedCampaignNemesisInitialSpeedResult;
}

const sharedKaitoSpawnObstacles: KaitoSpawnObstacle[] = [];
const sharedKaitoSpawnObstaclePool: KaitoSpawnObstacle[] = [];
const sharedKaitoSpawnCandidates = new Float64Array(5);
const sharedKaitoSpawnPosResult = { spawnOffsetX: 0, spawnY: KAITO_SPAWN_TOP_Y };

function acquireKaitoSpawnObstacleSlot(
  poolIndex: number,
  roadOffsetX: number,
  y: number,
  width: number,
  height: number,
  speedKmh: number | undefined
): KaitoSpawnObstacle {
  let slot = sharedKaitoSpawnObstaclePool[poolIndex];
  if (!slot) {
    slot = { roadOffsetX, y, width, height, speedKmh };
    sharedKaitoSpawnObstaclePool[poolIndex] = slot;
  } else {
    slot.roadOffsetX = roadOffsetX;
    slot.y = y;
    slot.width = width;
    slot.height = height;
    slot.speedKmh = speedKmh;
  }
  return slot;
}

function collectKaitoSpawnObstacles(
  traffic?: readonly TrafficCar[],
  activeRivals?: readonly KaitoSpawnObstacle[],
): KaitoSpawnObstacle[] {
  sharedKaitoSpawnObstacles.length = 0;
  let poolIdx = 0;
  if (traffic) {
    for (let i = 0; i < traffic.length; i++) {
      const car = traffic[i];
      if (car.wrecked) continue;
      sharedKaitoSpawnObstacles.push(
        acquireKaitoSpawnObstacleSlot(
          poolIdx++,
          car.roadOffsetX,
          car.y,
          car.width || 26,
          car.height || 48,
          car.speedKmh
        )
      );
    }
  }
  if (activeRivals) {
    for (let i = 0; i < activeRivals.length; i++) {
      sharedKaitoSpawnObstacles.push(activeRivals[i]);
    }
  }
  return sharedKaitoSpawnObstacles;
}

function isKaitoSpawnBlockedAt(
  obstacles: readonly KaitoSpawnObstacle[],
  candOff: number,
  candY: number,
  kaitoW: number,
  kaitoH: number,
  minClearanceY: number
): boolean {
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    const obsW = obs.width ?? 26;
    const obsH = obs.height ?? 48;
    const requiredY = Math.max(minClearanceY, (kaitoH + obsH) * 0.5 + 32);
    if (Math.abs(obs.y - candY) >= requiredY) continue;
    const requiredX = (kaitoW + obsW) * 0.5 + 10;
    if (Math.abs(obs.roadOffsetX - candOff) < requiredX) {
      return true;
    }
  }
  return false;
}

function resolveSafeKaitoSpawnPosition(params: {
  traffic?: readonly TrafficCar[];
  activeRivals?: readonly KaitoSpawnObstacle[];
  spawnY: number;
  minSafeClearanceY?: number;
  roadHalfWidth?: number;
  kaitoWidth?: number;
  kaitoHeight?: number;
}): { spawnOffsetX: number; spawnY: number } {
  const kaitoW = params.kaitoWidth ?? 28;
  const kaitoH = params.kaitoHeight ?? 46;
  const minClearanceY = Math.max(
    KAITO_MIN_SPAWN_CLEARANCE_Y,
    params.minSafeClearanceY ?? KAITO_MIN_SPAWN_CLEARANCE_Y
  );
  const maxOff = getRacerSafeRoadMaxOffset(
    params.roadHalfWidth ?? (LANE_COUNT * LANE_WIDTH) * 0.5,
    kaitoW
  );

  let candCount = 0;
  for (let i = 0; i < 5; i++) {
    const rawC =
      i === 0
        ? 0
        : i === 1
          ? -LANE_WIDTH
          : i === 2
            ? LANE_WIDTH
            : i === 3
              ? -LANE_WIDTH * 0.5
              : LANE_WIDTH * 0.5;
    if (Math.abs(rawC) <= maxOff + 1) {
      const clamped = Math.max(-maxOff, Math.min(maxOff, rawC));
      let duplicate = false;
      for (let j = 0; j < candCount; j++) {
        if (Math.abs(sharedKaitoSpawnCandidates[j] - clamped) < 1) {
          duplicate = true;
          break;
        }
      }
      if (!duplicate) {
        sharedKaitoSpawnCandidates[candCount++] = clamped;
      }
    }
  }
  if (candCount === 0) {
    sharedKaitoSpawnCandidates[0] = 0;
    candCount = 1;
  }

  const obstacles = collectKaitoSpawnObstacles(params.traffic, params.activeRivals);
  if (obstacles.length === 0) {
    sharedKaitoSpawnPosResult.spawnOffsetX = sharedKaitoSpawnCandidates[0];
    sharedKaitoSpawnPosResult.spawnY = params.spawnY;
    return sharedKaitoSpawnPosResult;
  }

  // First try at the base spawnY, then shift upward in steps if every lane is occupied within >= 180px
  const maxYShiftSteps = 6;
  const yShiftStepPx = 50;
  for (let step = 0; step <= maxYShiftSteps; step++) {
    const tryY = params.spawnY - step * yShiftStepPx;
    for (let i = 0; i < candCount; i++) {
      if (
        !isKaitoSpawnBlockedAt(
          obstacles,
          sharedKaitoSpawnCandidates[i],
          tryY,
          kaitoW,
          kaitoH,
          minClearanceY
        )
      ) {
        sharedKaitoSpawnPosResult.spawnOffsetX = sharedKaitoSpawnCandidates[i];
        sharedKaitoSpawnPosResult.spawnY = tryY;
        return sharedKaitoSpawnPosResult;
      }
    }
  }

  // Fallback: pick candidate and lifted Y with maximum combined clearance
  const fallbackY = params.spawnY - maxYShiftSteps * yShiftStepPx;
  let bestOff = sharedKaitoSpawnCandidates[0];
  let bestScore = -Infinity;
  for (let i = 0; i < candCount; i++) {
    const cand = sharedKaitoSpawnCandidates[i];
    let minClear = Infinity;
    for (let j = 0; j < obstacles.length; j++) {
      const obs = obstacles[j];
      const dx = Math.abs(obs.roadOffsetX - cand);
      const dy = Math.abs(obs.y - fallbackY);
      const clear = dx < (kaitoW + (obs.width ?? 26)) * 0.5 + 10 ? dy : dy + dx * 2;
      if (clear < minClear) minClear = clear;
    }
    if (minClear > bestScore) {
      bestScore = minClear;
      bestOff = cand;
    }
  }
  sharedKaitoSpawnPosResult.spawnOffsetX = bestOff;
  sharedKaitoSpawnPosResult.spawnY = fallbackY;
  return sharedKaitoSpawnPosResult;
}

/**
 * Picks the center lane (roadOffsetX = 0), or the nearest unobstructed lane to the center
 * guaranteeing >= 180px vertical clearance from both civilian traffic and active rivals.
 */
export function pickKaitoSpawnRoadOffsetX(params: {
  traffic?: TrafficCar[];
  activeRivals?: KaitoSpawnObstacle[];
  spawnY: number;
  minSafeClearanceY?: number;
  roadHalfWidth?: number;
  kaitoWidth?: number;
  kaitoHeight?: number;
}): number {
  return resolveSafeKaitoSpawnPosition(params).spawnOffsetX;
}

/**
 * Spawns the track's resident Campaign Nemesis (S01–S25) at 55% distance:
 * - Receives `nome`, `archetype`, `intensity`, racer visual metadata, and alert/banner copy
 *   from `CAMPAIGN_NEMESIS` for the current stage (never police sprite/livery/siren).
 * - Spawns just above the visible top of the screen (~160 real meters ahead on the track scale).
 * - Initial speed is 92% of the player's current speed, capped at 105% of the player's max speed.
 * - NEVER teleports or resets position/distance once spawned (including when crossing 80% duel mode).
 * - NEVER respawns after being defeated, neutralized, or overtaken.
 */
export function spawnKaitoNemesis(
  nemesis: NemesisState,
  config: KaitoSpawnConfig,
): KaitoSpawnResult {
  const nemesisMeta = nemesis as NemesisState & NemesisRuntimeMetadata;
  const resolvedTrackId = config.stageId ?? activeEcosystemTrackId;
  const isCampaignTrack = isCampaignTrackForNemesis(resolvedTrackId, config.isBonusTrack);
  const campaignProfile = isCampaignTrack
    ? resolveCampaignNemesisForStage(resolvedTrackId, false)
    : null;

  // Bloqueio absoluto de teleporte e ressurreição:
  // Se já está ativa na pista (ex.: ao cruzar 80%) ou já foi resolvida, NUNCA reseta nem teleporta posição/distância.
  const alreadyActiveOnTrack = Boolean(nemesis.triggeredThisStage && nemesis.phase !== 'idle');
  const alreadyResolved = Boolean(
    campaignNemesisResolvedThisRun ||
      permanentlyResolvedNemesisEntities.has(nemesis) ||
      nemesis.isNeutralized ||
      nemesis.phase === 'done' ||
      nemesisMeta.defeated ||
      nemesisMeta.isDead ||
      nemesisMeta.overtakeCounted ||
      nemesisMeta.takedownCounted ||
      (nemesis.triggeredThisStage && nemesis.hp !== undefined && nemesis.hp <= 0)
  );
  if (alreadyResolved || alreadyActiveOnTrack) {
    const defaultProfile =
      campaignProfile ??
      getCampaignNemesisProfile(activeEcosystemTrackId) ??
      CAMPAIGN_NEMESIS[1];
    const fallbackName =
      campaignProfile?.nome ??
      (nemesis.bossName && nemesis.bossName.toUpperCase() !== 'KAITO'
        ? nemesis.bossName
        : defaultProfile.nome);
    const fallbackArch = campaignProfile?.archetype ?? nemesis.archetype ?? defaultProfile.archetype;
    const playerAnchorY = config.playerY ?? PLAYER_Y;
    const liveAheadPx = Math.max(0, Math.round(playerAnchorY - (nemesis.y ?? KAITO_SPAWN_TOP_Y)));
    const liveAheadMeters = Math.round(liveAheadPx / TRACK_PX_PER_METER);
    const safeAlert = formatCampaignNemesisAlertText(fallbackName);
    sharedKaitoSpawnResult.spawned = false;
    sharedKaitoSpawnResult.initialSpeedKmh = alreadyResolved ? 0 : (nemesis.vy ?? 0);
    sharedKaitoSpawnResult.maxSpeedCapKmh =
      (config.playerMaxSpeedKmh ?? Math.max(config.playerSpeedKmh, 340)) *
      CAMPAIGN_NEMESIS_MAX_SPEED_CAP_RATIO;
    sharedKaitoSpawnResult.aheadDistancePx = liveAheadPx;
    sharedKaitoSpawnResult.aheadDistanceMeters = liveAheadMeters;
    sharedKaitoSpawnResult.aheadTimeSec = CAMPAIGN_NEMESIS_SPAWN_AHEAD_TIME_SEC;
    sharedKaitoSpawnResult.spawnOffsetX = nemesis.roadOffsetX ?? 0;
    sharedKaitoSpawnResult.spawnY = nemesis.y ?? KAITO_SPAWN_TOP_Y;
    sharedKaitoSpawnResult.kaitoSpawnedThisRun = true;
    sharedKaitoSpawnResult.bossName = fallbackName;
    sharedKaitoSpawnResult.archetype = fallbackArch;
    sharedKaitoSpawnResult.archetypeIntensity =
      campaignProfile?.intensity ?? nemesis.archetypeIntensity ?? defaultProfile.intensity;
    sharedKaitoSpawnResult.visualClass = 'racer';
    sharedKaitoSpawnResult.isPolice = false;
    sharedKaitoSpawnResult.hasSiren = false;
    sharedKaitoSpawnResult.alertText = alreadyResolved ? '' : safeAlert;
    sharedKaitoSpawnResult.bannerTitle = alreadyResolved ? '' : safeAlert;
    sharedKaitoSpawnResult.bannerSubtitle = alreadyResolved
      ? ''
      : formatCampaignNemesisBannerSubtitle(fallbackArch);
    return sharedKaitoSpawnResult;
  }

  const centerX = config.roadCenterX ?? ROAD_CENTER_X;
  const aheadDistancePx = computeCampaignNemesisSpawnAheadPx(config.playerSpeedKmh);
  const playerAnchorY = config.playerY ?? PLAYER_Y;
  // Rule 1: Aos 55%, nasce logo acima do topo visível da tela (~160m reais à frente na escala da pista)
  const offscreenTopY = Math.min(KAITO_SPAWN_TOP_Y, config.topY ?? KAITO_SPAWN_TOP_Y);
  const baseSpawnY = Math.min(offscreenTopY, playerAnchorY - aheadDistancePx);

  const resolvedSpawn = resolveSafeKaitoSpawnPosition({
    traffic: config.traffic,
    activeRivals: config.activeRivals,
    spawnY: baseSpawnY,
    minSafeClearanceY: config.minSafeClearanceY ?? KAITO_MIN_SPAWN_CLEARANCE_Y,
    roadHalfWidth: config.roadHalfWidth,
    kaitoWidth: config.kaitoWidth,
    kaitoHeight: config.kaitoHeight,
  });
  const spawnOffsetX = resolvedSpawn.spawnOffsetX;
  const spawnY = resolvedSpawn.spawnY;
  const actualAheadPx = Math.max(0, Math.round(playerAnchorY - spawnY));
  const actualAheadMeters = Math.round(actualAheadPx / TRACK_PX_PER_METER);

  const effectiveMaxSpeedKmh =
    config.playerMaxSpeedKmh !== undefined &&
    Number.isFinite(config.playerMaxSpeedKmh) &&
    config.playerMaxSpeedKmh > 0
      ? config.playerMaxSpeedKmh
      : Math.max(config.playerSpeedKmh, 340);
  const maxSpeedCapKmh = effectiveMaxSpeedKmh * CAMPAIGN_NEMESIS_MAX_SPEED_CAP_RATIO;
  const initialSpeedKmh = isCampaignTrack
    ? Math.max(
        0,
        Math.min(
          config.playerSpeedKmh * CAMPAIGN_NEMESIS_INITIAL_SPEED_RATIO,
          maxSpeedCapKmh
        )
      )
    : Math.max(
        0,
        config.playerSpeedKmh,
        getRivalSpawnSpeed(config.playerSpeedKmh, 80)
      );

  const resolvedMaxHp = config.maxHp ?? nemesis.maxHp ?? 950;
  // Rule 2: Mantém a Nemesis de campanha ativa desde 55% até a linha de chegada (nunca expira aos 76%)
  const sustainedDuelTimer = isCampaignTrack
    ? Math.max(180, config.duelDurationSec ?? 180)
    : Math.max(RIVAL_MIN_DUEL_DURATION_SEC, config.duelDurationSec ?? RIVAL_MIN_DUEL_DURATION_SEC);

  let resolvedBossName: string;
  let resolvedArchetype: BehaviorArchetype;
  let resolvedIntensity: number;
  let resolvedActiveMode: RivalArchetypeActiveMode;

  if (campaignProfile) {
    resolvedBossName = campaignProfile.nome;
    resolvedArchetype = campaignProfile.archetype;
    resolvedIntensity = clampArchetypeUnit(campaignProfile.intensity);
    resolvedActiveMode =
      campaignProfile.archetype === 'AGRESSIVO' ? 'AGRESSIVO' : 'TECNICO';
  } else {
    const fallbackProfile = getCampaignNemesisProfile(activeEcosystemTrackId) ?? CAMPAIGN_NEMESIS[1];
    resolvedBossName = config.bossName ?? nemesis.bossName ?? fallbackProfile.nome;
    resolvedArchetype = fallbackProfile.archetype;
    resolvedIntensity = clampArchetypeUnit(fallbackProfile.intensity);
    resolvedActiveMode = fallbackProfile.archetype === 'AGRESSIVO' ? 'AGRESSIVO' : 'TECNICO';
  }

  nemesis.triggeredThisStage = true;
  nemesis.phase = 'duel';
  nemesis.timer = sustainedDuelTimer;
  nemesis.streakSeconds = 0;
  nemesis.roadOffsetX = spawnOffsetX;
  nemesis.x = centerX + spawnOffsetX;
  nemesis.y = spawnY;
  nemesis.vx = 0;
  nemesis.vy = initialSpeedKmh;
  nemesis.steerAngle = 0;
  const headingCarrier = nemesis as unknown as RivalHeadingCarrier;
  headingCarrier.heading = 0;
  headingCarrier.tiltAngle = 0;
  if ('spinAngle' in headingCarrier) headingCarrier.spinAngle = 0;
  if ('spinTimer' in headingCarrier) headingCarrier.spinTimer = 0;
  nemesis.shoveCooldown = 999999;
  nemesis.bumpFlashTimer = 0;
  nemesis.isNeutralized = false;
  nemesis.maxHp = resolvedMaxHp;
  nemesis.hp = resolvedMaxHp;
  nemesis.bossName = resolvedBossName;
  nemesis.archetype = resolvedArchetype;
  nemesis.archetypeIntensity = resolvedIntensity;
  nemesis.archetypeActiveMode = resolvedActiveMode;
  nemesisMeta.defeated = false;
  nemesisMeta.isDead = false;
  nemesisMeta.hideLabel = false;
  nemesisMeta.hideHpBar = false;
  nemesisMeta.overtakeCounted = false;
  nemesisMeta.takedownCounted = false;
  nemesisMeta.rankTargetConquered = false;
  if (resolvedArchetype === 'IMPREVISIVEL') {
    nemesis.archetypeTimer = 9.0;
  }
  nemesis.nitroTimer = 0;
  nemesis.nitroCooldown = 1.2 + (1 - resolvedIntensity) * 2.8;
  nemesis.isUsingNitro = false;
  (nemesis as RivalNitroEntityFields).nitroBurstsUsed = 0;

  const copy = applyCampaignNemesisVisualAndCopy(
    nemesis,
    campaignProfile,
    resolvedBossName,
    resolvedArchetype
  );

  const duelState = getOrInitRivalSustainedDuelState(nemesis);
  duelState.nitroBurstsUsed = 0;
  duelState.aggrLaneCooldownSec = 0;
  duelState.aggrTargetLane = roadOffsetToLaneIndex(spawnOffsetX);
  duelState.aggrChangingLane = false;
  duelState.cornerInCurve = false;
  duelState.cornerDir = 0;
  duelState.cornerPeakSeverity = 0;
  duelState.cornerStyle = resolvedActiveMode;
  duelState.cornerExitBoostTimer = 0;
  duelState.cornerExitBoostPeakFrac = 0;
  duelState.cornerOvercookTimer = 0;
  duelState.cornerOvercookDir = 0;
  duelState.cornerSteppedThisFrame = false;
  duelState.cornerSpeedMult = 1;
  duelState.cornerSpeedDeltaFrac = 0;
  duelState.cornerApexFrac = 0;
  duelState.cornerApexOffsetX = 0;
  duelState.cornerBraking = false;
  duelState.cornerActiveLateral = false;

  sharedKaitoSpawnResult.spawned = true;
  sharedKaitoSpawnResult.initialSpeedKmh = initialSpeedKmh;
  sharedKaitoSpawnResult.maxSpeedCapKmh = maxSpeedCapKmh;
  sharedKaitoSpawnResult.aheadDistancePx = actualAheadPx;
  sharedKaitoSpawnResult.aheadDistanceMeters = actualAheadMeters;
  sharedKaitoSpawnResult.aheadTimeSec = CAMPAIGN_NEMESIS_SPAWN_AHEAD_TIME_SEC;
  sharedKaitoSpawnResult.spawnOffsetX = spawnOffsetX;
  sharedKaitoSpawnResult.spawnY = spawnY;
  sharedKaitoSpawnResult.kaitoSpawnedThisRun = true;
  sharedKaitoSpawnResult.bossName = resolvedBossName;
  sharedKaitoSpawnResult.archetype = resolvedArchetype;
  sharedKaitoSpawnResult.archetypeIntensity = resolvedIntensity;
  sharedKaitoSpawnResult.visualClass = 'racer';
  sharedKaitoSpawnResult.isPolice = false;
  sharedKaitoSpawnResult.hasSiren = false;
  sharedKaitoSpawnResult.alertText = copy.alertText;
  sharedKaitoSpawnResult.bannerTitle = copy.bannerTitle;
  sharedKaitoSpawnResult.bannerSubtitle = copy.bannerSubtitle;
  return sharedKaitoSpawnResult;
}

export function evaluateAndSpawnKaitoNemesis(
  nemesis: NemesisState,
  params: KaitoSpawnTriggerParams & KaitoSpawnConfig,
): KaitoSpawnResult {
  const nemesisMeta = nemesis as NemesisState & NemesisRuntimeMetadata;
  const alreadySpawnedOrResolved = Boolean(
    params.kaitoSpawnedThisRun ||
      nemesis.triggeredThisStage ||
      nemesis.isNeutralized ||
      nemesis.phase === 'done' ||
      campaignNemesisResolvedThisRun ||
      permanentlyResolvedNemesisEntities.has(nemesis) ||
      nemesisMeta.defeated ||
      nemesisMeta.isDead ||
      nemesisMeta.overtakeCounted ||
      nemesisMeta.takedownCounted ||
      (nemesis.hp !== undefined && nemesis.hp <= 0 && nemesis.triggeredThisStage)
  );
  if (
    alreadySpawnedOrResolved ||
    !shouldSpawnKaitoNemesis({
      rivalsOvertaken: params.rivalsOvertaken,
      rivalsKnockedOut: params.rivalsKnockedOut,
      distanceMeters: params.distanceMeters,
      totalStageDistanceMeters: params.totalStageDistanceMeters,
      stageProgress: params.stageProgress,
      kaitoSpawnedThisRun: alreadySpawnedOrResolved,
      nemesis,
    })
  ) {
    const resolvedTrackId = params.stageId ?? activeEcosystemTrackId;
    const isCampaignTrack = isCampaignTrackForNemesis(resolvedTrackId, params.isBonusTrack);
    const campaignProfile = isCampaignTrack
      ? resolveCampaignNemesisForStage(resolvedTrackId, false)
      : null;
    const defaultProfile =
      campaignProfile ??
      getCampaignNemesisProfile(activeEcosystemTrackId) ??
      CAMPAIGN_NEMESIS[1];
    const bossName =
      campaignProfile?.nome ??
      (nemesis.bossName && nemesis.bossName.toUpperCase() !== 'KAITO'
        ? nemesis.bossName
        : defaultProfile.nome);
    const archetype = campaignProfile?.archetype ?? nemesis.archetype ?? defaultProfile.archetype;
    const alertText = formatCampaignNemesisAlertText(bossName);
    const bannerSubtitle = formatCampaignNemesisBannerSubtitle(archetype);
    const preserveLivePos = Boolean(nemesis.triggeredThisStage && nemesis.phase !== 'idle');
    const playerAnchorY = params.playerY ?? PLAYER_Y;
    const aheadDistancePx = preserveLivePos
      ? Math.max(0, Math.round(playerAnchorY - nemesis.y))
      : computeCampaignNemesisSpawnAheadPx(params.playerSpeedKmh);
    const aheadDistanceMeters = preserveLivePos
      ? Math.round(aheadDistancePx / TRACK_PX_PER_METER)
      : CAMPAIGN_NEMESIS_SPAWN_AHEAD_METERS;

    sharedKaitoSpawnResult.spawned = false;
    sharedKaitoSpawnResult.initialSpeedKmh = preserveLivePos
      ? (nemesis.vy ?? 0)
      : Math.max(0, params.playerSpeedKmh * CAMPAIGN_NEMESIS_INITIAL_SPEED_RATIO);
    sharedKaitoSpawnResult.maxSpeedCapKmh =
      (params.playerMaxSpeedKmh ?? Math.max(params.playerSpeedKmh, 340)) *
      CAMPAIGN_NEMESIS_MAX_SPEED_CAP_RATIO;
    sharedKaitoSpawnResult.aheadDistancePx = aheadDistancePx;
    sharedKaitoSpawnResult.aheadDistanceMeters = aheadDistanceMeters;
    sharedKaitoSpawnResult.aheadTimeSec = CAMPAIGN_NEMESIS_SPAWN_AHEAD_TIME_SEC;
    sharedKaitoSpawnResult.spawnOffsetX = preserveLivePos ? nemesis.roadOffsetX : 0;
    sharedKaitoSpawnResult.spawnY = preserveLivePos
      ? nemesis.y
      : params.topY ?? KAITO_SPAWN_TOP_Y;
    sharedKaitoSpawnResult.kaitoSpawnedThisRun = alreadySpawnedOrResolved;
    sharedKaitoSpawnResult.bossName = bossName;
    sharedKaitoSpawnResult.archetype = archetype;
    sharedKaitoSpawnResult.archetypeIntensity =
      campaignProfile?.intensity ?? nemesis.archetypeIntensity ?? defaultProfile.intensity;
    sharedKaitoSpawnResult.visualClass = 'racer';
    sharedKaitoSpawnResult.isPolice = false;
    sharedKaitoSpawnResult.hasSiren = false;
    sharedKaitoSpawnResult.alertText = alertText;
    sharedKaitoSpawnResult.bannerTitle = alertText;
    sharedKaitoSpawnResult.bannerSubtitle = bannerSubtitle;
    return sharedKaitoSpawnResult;
  }
  return spawnKaitoNemesis(nemesis, params);
}

/**
 * Conquista do rankTarget:
 * Ao ultrapassar definitivamente ou destruir (HP <= 0 / derrotada) a Nemesis da pista,
 * o jogador conquista o rankTarget da pista imediatamente (nunca fica travado abaixo da meta).
 */
export interface CampaignNemesisFinishEvaluation {
  nemesisSpawned: boolean;
  nemesisKnockedOut: boolean;
  playerAheadAtFinish: boolean;
  conqueredRankTarget: boolean;
  resolvedFinalRank: number;
}

const sharedCampaignNemesisFinishEval: CampaignNemesisFinishEvaluation = {
  nemesisSpawned: false,
  nemesisKnockedOut: false,
  playerAheadAtFinish: false,
  conqueredRankTarget: false,
  resolvedFinalRank: 100,
};

export function didPlayerConquerCampaignNemesisRankTarget(params: {
  nemesis: Pick<NemesisState, 'triggeredThisStage' | 'phase' | 'hp' | 'isNeutralized' | 'y'> &
    NemesisRuntimeMetadata;
  playerY?: number;
  playerAheadOfNemesis?: boolean;
}): boolean {
  const { nemesis, playerY = PLAYER_Y, playerAheadOfNemesis } = params;
  const knockedOut =
    Boolean(nemesis.isNeutralized) ||
    Boolean(nemesis.defeated) ||
    Boolean(nemesis.isDead) ||
    nemesis.phase === 'done' ||
    permanentlyResolvedNemesisEntities.has(nemesis) ||
    (nemesis.hp !== undefined && nemesis.hp <= 0);
  if (knockedOut) return true;

  if (!nemesis.triggeredThisStage || nemesis.phase === 'idle') {
    return false;
  }

  if (playerAheadOfNemesis !== undefined) {
    return playerAheadOfNemesis;
  }
  // In top-down canvas coordinates, smaller Y is further ahead toward the finish line
  return playerY < nemesis.y;
}

export function evaluateCampaignNemesisFinishOutcome(params: {
  nemesis: Pick<NemesisState, 'triggeredThisStage' | 'phase' | 'hp' | 'isNeutralized' | 'y'> &
    NemesisRuntimeMetadata;
  rankStart: number;
  rankTarget: number;
  commonRivalsBeatenCount?: number;
  playerY?: number;
  playerAheadOfNemesis?: boolean;
}): CampaignNemesisFinishEvaluation {
  const {
    nemesis,
    rankStart,
    rankTarget,
    commonRivalsBeatenCount = CAMPAIGN_COMMON_RIVALS_PER_STAGE,
    playerY = PLAYER_Y,
    playerAheadOfNemesis,
  } = params;

  const nemesisKnockedOut =
    Boolean(nemesis.isNeutralized) ||
    Boolean(nemesis.defeated) ||
    Boolean(nemesis.isDead) ||
    nemesis.phase === 'done' ||
    permanentlyResolvedNemesisEntities.has(nemesis) ||
    (nemesis.hp !== undefined && nemesis.hp <= 0);
  const nemesisSpawned = Boolean(
    nemesis.triggeredThisStage && (nemesis.phase !== 'idle' || nemesisKnockedOut)
  );
  const playerAheadAtFinish =
    playerAheadOfNemesis !== undefined
      ? playerAheadOfNemesis
      : nemesisSpawned && playerY < nemesis.y;
  const conqueredRankTarget =
    nemesisKnockedOut || (nemesisSpawned && playerAheadAtFinish);

  const clampedCommon = Math.max(
    0,
    Math.min(CAMPAIGN_COMMON_RIVALS_PER_STAGE, Math.floor(commonRivalsBeatenCount))
  );
  let resolvedFinalRank: number;
  if (conqueredRankTarget) {
    // Ao destruir ou ultrapassar definitivamente a Nemesis, o rank atinge rankTarget imediatamente
    resolvedFinalRank = rankTarget;
    nemesis.rankTargetConquered = true;
    permanentlyResolvedNemesisEntities.add(nemesis);
    campaignNemesisResolvedThisRun = true;
  } else {
    // Cruzar atrás de uma Nemesis ativa não conquista rankTarget
    const minUnconqueredRank = Math.min(rankStart, rankTarget + 1);
    const earnedRank = Math.max(minUnconqueredRank, rankStart - clampedCommon);
    resolvedFinalRank = earnedRank;
  }

  sharedCampaignNemesisFinishEval.nemesisSpawned = nemesisSpawned;
  sharedCampaignNemesisFinishEval.nemesisKnockedOut = nemesisKnockedOut;
  sharedCampaignNemesisFinishEval.playerAheadAtFinish = playerAheadAtFinish;
  sharedCampaignNemesisFinishEval.conqueredRankTarget = conqueredRankTarget;
  sharedCampaignNemesisFinishEval.resolvedFinalRank = resolvedFinalRank;
  return sharedCampaignNemesisFinishEval;
}

export interface NemesisRankConquestResult {
  conquered: boolean;
  justConquered: boolean;
  updatedRank: number;
}

const sharedNemesisRankConquestResult: NemesisRankConquestResult = {
  conquered: false,
  justConquered: false,
  updatedRank: 100,
};

/**
 * Atualiza imediatamente o rank do jogador para atingir rankTarget ao destruir
 * ou ultrapassar definitivamente a Nemesis da pista (contabilizado apenas uma vez).
 */
export function resolvePlayerRankOnNemesisConquest(params: {
  nemesis: Pick<NemesisState, 'triggeredThisStage' | 'phase' | 'hp' | 'isNeutralized' | 'y'> &
    NemesisRuntimeMetadata;
  currentRank: number;
  rankTarget: number;
  definitivelyOvertaken?: boolean;
  playerY?: number;
}): NemesisRankConquestResult {
  const { nemesis, currentRank, rankTarget, definitivelyOvertaken, playerY = PLAYER_Y } = params;
  const destroyed =
    Boolean(nemesis.isNeutralized) ||
    Boolean(nemesis.defeated) ||
    Boolean(nemesis.isDead) ||
    nemesis.phase === 'done' ||
    (nemesis.hp !== undefined && nemesis.hp <= 0);
  // Rule 2: Em pistas de campanha, ultrapassar a Nemesis antes da linha de chegada NÃO encerra a disputa;
  // apenas K.O. (HP <= 0) ou cruzar a linha de chegada à frente dela (reta final) resolve a conquista.
  const canResolveByOvertake =
    !isCampaignTrackForNemesis(activeEcosystemTrackId, false) ||
    activeEcosystemStageProgress >= 0.995;
  const overtaken =
    canResolveByOvertake &&
    (Boolean(definitivelyOvertaken) ||
      (Boolean(nemesis.triggeredThisStage) && nemesis.phase !== 'idle' && playerY < nemesis.y));

  if (destroyed || overtaken) {
    const firstTime = !nemesis.rankTargetConquered;
    nemesis.rankTargetConquered = true;
    if (destroyed) {
      markRivalOrNemesisDefeated(nemesis, 'ko');
    } else {
      tryConsumeRivalOvertakeOnce(nemesis);
    }
    const nextRank = Math.min(currentRank, rankTarget);
    sharedNemesisRankConquestResult.conquered = true;
    sharedNemesisRankConquestResult.justConquered = firstTime;
    sharedNemesisRankConquestResult.updatedRank = nextRank;
    return sharedNemesisRankConquestResult;
  }

  sharedNemesisRankConquestResult.conquered = false;
  sharedNemesisRankConquestResult.justConquered = false;
  sharedNemesisRankConquestResult.updatedRank = currentRank;
  return sharedNemesisRankConquestResult;
}

export function ensureTrafficCarArchetype(car: TrafficCar): BehaviorArchetype {
  if (car.archetype) return car.archetype;
  if (car.kind === 'police') {
    const archetypeIntensity = clampArchetypeUnit(0.55 + Math.random() * 0.4);
    const archetype: BehaviorArchetype =
      car.isMotorcycle || car.policeTier === 3
        ? 'MOTO_FLANQUEADORA'
        : car.policeTier === 2
          ? 'INTERCEPTADORA'
          : 'PATRULHA';
    car.archetype = archetype;
    car.archetypeIntensity = archetypeIntensity;
    return archetype;
  }
  const archetype =
    CIVILIAN_ARCHETYPES[
      Math.floor(Math.random() * CIVILIAN_ARCHETYPES.length) % CIVILIAN_ARCHETYPES.length
    ];
  const archetypeIntensity = clampArchetypeUnit(0.4 + Math.random() * 0.55);
  car.archetype = archetype;
  car.archetypeIntensity = archetypeIntensity;
  if (archetype === 'SURPRESA') {
    car.archetypeTimer = 8 + Math.random() * 4;
  }
  return archetype;
}

export interface PoliceArchetypeDirective {
  archetype: 'PATRULHA' | 'INTERCEPTADORA' | 'MOTO_FLANQUEADORA';
  intensity: number;
  hasBackupWithin300px: boolean;
  canEngagePlayer: boolean;
  avoidSideBySide: boolean;
  avoidCollisions: boolean;
  overrideTargetDy: number | null;
  overrideDesiredOffsetX: number | null;
  speedCapMult: number;
}

const sharedPoliceArchetypeDirectiveResult: PoliceArchetypeDirective = {
  archetype: 'PATRULHA',
  intensity: 0.7,
  hasBackupWithin300px: false,
  canEngagePlayer: false,
  avoidSideBySide: true,
  avoidCollisions: false,
  overrideTargetDy: null,
  overrideDesiredOffsetX: null,
  speedCapMult: 1.0,
};

function fillPoliceArchetypeDirectiveResult(
  archetype: 'PATRULHA' | 'INTERCEPTADORA' | 'MOTO_FLANQUEADORA',
  intensity: number,
  hasBackupWithin300px: boolean,
  canEngagePlayer: boolean,
  avoidSideBySide: boolean,
  avoidCollisions: boolean,
  overrideTargetDy: number | null,
  overrideDesiredOffsetX: number | null,
  speedCapMult: number
): PoliceArchetypeDirective {
  sharedPoliceArchetypeDirectiveResult.archetype = archetype;
  sharedPoliceArchetypeDirectiveResult.intensity = intensity;
  sharedPoliceArchetypeDirectiveResult.hasBackupWithin300px = hasBackupWithin300px;
  sharedPoliceArchetypeDirectiveResult.canEngagePlayer = canEngagePlayer;
  sharedPoliceArchetypeDirectiveResult.avoidSideBySide = avoidSideBySide;
  sharedPoliceArchetypeDirectiveResult.avoidCollisions = avoidCollisions;
  sharedPoliceArchetypeDirectiveResult.overrideTargetDy = overrideTargetDy;
  sharedPoliceArchetypeDirectiveResult.overrideDesiredOffsetX = overrideDesiredOffsetX;
  sharedPoliceArchetypeDirectiveResult.speedCapMult = speedCapMult;
  return sharedPoliceArchetypeDirectiveResult;
}

export function evaluatePoliceArchetypeDirective(
  car: TrafficCar,
  allTraffic: TrafficCar[],
  player: Pick<PlayerState, 'x' | 'y' | 'speedKmh'> & Partial<Pick<PlayerState, 'vx' | 'steerAngle'>>,
  roadCenter: number,
  roadHalfWidth: number
): PoliceArchetypeDirective {
  const ensured = ensureTrafficCarArchetype(car);
  const archetype: 'PATRULHA' | 'INTERCEPTADORA' | 'MOTO_FLANQUEADORA' =
    ensured === 'MOTO_FLANQUEADORA' || car.isMotorcycle || car.policeTier === 3
      ? 'MOTO_FLANQUEADORA'
      : ensured === 'INTERCEPTADORA' || car.policeTier === 2
        ? 'INTERCEPTADORA'
        : 'PATRULHA';
  const intensity = clampArchetypeUnit(car.archetypeIntensity ?? 0.7);
  const maxOff = getSafeInnerRoadMaxOffset(roadHalfWidth, car.width, 5);
  const playerOff = Math.max(-maxOff, Math.min(maxOff, player.x - roadCenter));

  if (archetype === 'PATRULHA') {
    let hasBackupWithin300px = false;
    for (let i = 0; i < allTraffic.length; i++) {
      const other = allTraffic[i];
      if (other.id === car.id || other.kind !== 'police' || other.wrecked || other.isRoadblockCruiser) {
        continue;
      }
      if (Math.hypot(other.x - car.x, other.y - car.y) < 300) {
        hasBackupWithin300px = true;
        break;
      }
    }
    if (!hasBackupWithin300px) {
      // Sem reforço em < 300px: mantém distância segura de contenção atrás do jogador
      const standOffSide = car.roadOffsetX >= playerOff ? 1 : -1;
      const safeOff = Math.max(-maxOff, Math.min(maxOff, playerOff + standOffSide * (car.width + 24)));
      return fillPoliceArchetypeDirectiveResult(
        archetype,
        intensity,
        false,
        false,
        true,
        false,
        62,
        safeOff,
        1.02
      );
    }
    return fillPoliceArchetypeDirectiveResult(
      archetype,
      intensity,
      true,
      true,
      false,
      false,
      null,
      null,
      1.15
    );
  }

  if (archetype === 'INTERCEPTADORA') {
    // Sempre tenta ficar à frente no eixo Y e nunca permanece lado a lado (com histerese de lado para evitar oscilação)
    const dyToPlayer = car.y - player.y;
    const isBehindOrSideBySide = dyToPlayer > -48;
    let passSide: -1 | 1;
    if (Math.abs(playerOff) > maxOff * 0.45) {
      passSide = playerOff > 0 ? -1 : 1;
    } else if (car.swatSide === -1 || car.swatSide === 1) {
      passSide = car.swatSide;
    } else {
      passSide = car.roadOffsetX >= playerOff ? 1 : -1;
      car.swatSide = passSide;
    }
    const desiredOff = isBehindOrSideBySide
      ? Math.max(-maxOff, Math.min(maxOff, playerOff + passSide * (car.width + 26)))
      : Math.max(-maxOff, Math.min(maxOff, playerOff));
    return fillPoliceArchetypeDirectiveResult(
      archetype,
      intensity,
      true,
      !isBehindOrSideBySide,
      true,
      false,
      -60,
      desiredOff,
      isBehindOrSideBySide ? 1.24 : 1.06
    );
  }

  // MOTO_FLANQUEADORA: desvia ativamente de colisões e posiciona-se no lado oposto ao desvio do jogador
  const rawSteer = player.steerAngle ?? 0;
  const rawVx = player.vx ?? 0;
  let playerDodgeDir: -1 | 1;
  if (Math.abs(rawSteer) > 0.12) {
    playerDodgeDir = rawSteer > 0 ? 1 : -1;
  } else if (Math.abs(rawVx) > 16) {
    playerDodgeDir = rawVx > 0 ? 1 : -1;
  } else {
    playerDodgeDir = playerOff >= 0 ? 1 : -1;
  }
  const oppositeSide: -1 | 1 = playerDodgeDir === 1 ? -1 : 1;
  const flankGap = car.width + 32 + (1 - intensity) * 10;
  let desiredOff = Math.max(-maxOff, Math.min(maxOff, playerOff + oppositeSide * flankGap));

  // Desvio ativo de qualquer veículo próximo para evitar colisões
  for (let i = 0; i < allTraffic.length; i++) {
    const other = allTraffic[i];
    if (other.id === car.id || other.wrecked) continue;
    const dy = car.y - other.y;
    if (dy > -34 && dy < 145 && Math.abs(other.roadOffsetX - desiredOff) < (car.width + other.width) * 0.5 + 14) {
      const evadeDir = desiredOff >= other.roadOffsetX ? 1 : -1;
      desiredOff = Math.max(
        -maxOff,
        Math.min(maxOff, other.roadOffsetX + evadeDir * ((car.width + other.width) * 0.5 + 22))
      );
      break;
    }
  }

  return fillPoliceArchetypeDirectiveResult(
    'MOTO_FLANQUEADORA',
    intensity,
    true,
    false,
    false,
    true,
    -10,
    desiredOff,
    1.18
  );
}

export const RIVAL_LANE_CHECK_INTERVAL_SEC = 0.25;
export const RIVAL_WEAVE_LANE_COOLDOWN_SEC = 1.25;
export const RIVAL_MIN_SPAWN_SPEED_RATIO = 0.85;
export const RIVAL_MAX_CHASE_NITRO_RATIO = 1.15;
export const RIVAL_NITRO_SPEED_BONUS_MULT = 1.15;
export const RIVAL_MIN_DUEL_DURATION_SEC = 25;
export const RIVAL_LANE_SWITCH_MIN_SEC = 4;
export const RIVAL_LANE_SWITCH_MAX_SEC = 8;
export const RIVAL_AGGRESSIVE_LANE_COOLDOWN_SEC = 1.5;
export const NEMESIS_DUEL_MAX_NITRO_BURSTS = 3;
export const NEMESIS_DUEL_NITRO_SPEED_MULT = 1.08;
export const NEMESIS_DUEL_NITRO_DURATION_SEC = 2.0;
export const NEMESIS_DUEL_NITRO_MIN_COOLDOWN_SEC = 10.0;
export const RIVAL_RUBBER_BEHIND_THRESHOLD_PX = 500;
export const RIVAL_RUBBER_AHEAD_THRESHOLD_PX = 150;
export const RIVAL_RUBBER_BEHIND_MULT = 1.08;
export const RIVAL_RUBBER_AHEAD_MULT = 0.93;
export const RIVAL_RUBBER_INTERP_RATE = 3.0;

export interface RivalSustainedDuelState {
  duelTimer: number;
  duelActive: boolean;
  canDespawnByDistance: boolean;
  laneSwitchIntervalSec: number;
  laneSwitchTimer: number;
  targetLateralSide: -1 | 0 | 1;
  duelEndedByKo: boolean;
  aggrLaneCooldownSec: number;
  aggrTargetLane: number;
  aggrChangingLane: boolean;
  weaveLaneCooldownSec: number;
  weaveCommittedLane: number;
  nitroBurstsUsed: number;
  // Cornering AI state (zero per-frame allocations)
  cornerInCurve: boolean;
  cornerDir: -1 | 0 | 1;
  cornerPeakSeverity: 0 | 1 | 2 | 3;
  cornerStyle: RivalArchetypeActiveMode;
  cornerExitBoostTimer: number;
  cornerExitBoostPeakFrac: number;
  cornerOvercookTimer: number;
  cornerOvercookDir: -1 | 0 | 1;
  cornerSteppedThisFrame: boolean;
  cornerLastStepDt: number;
  cornerSpeedMult: number;
  cornerSpeedDeltaFrac: number;
  cornerApexFrac: number;
  cornerApexOffsetX: number;
  cornerBraking: boolean;
  cornerActiveLateral: boolean;
}

const rivalSustainedDuelMap = new WeakMap<object, RivalSustainedDuelState>();
const stateToSustainedDuelMap = new WeakMap<EffectiveRivalArchetypeState, RivalSustainedDuelState>();

const sharedCornerNowSample: TrackCurveSample = {
  curvature: 0,
  severity: 0,
  direction: 0,
  apexFactor: 0,
  kind: 'straight',
};
const sharedCornerAheadSample: TrackCurveSample = {
  curvature: 0,
  severity: 0,
  direction: 0,
  apexFactor: 0,
  kind: 'straight',
};
const sharedCornerExitSample: TrackCurveSample = {
  curvature: 0,
  severity: 0,
  direction: 0,
  apexFactor: 0,
  kind: 'straight',
};

const RIVAL_CORNER_AGGRESSIVE_LOOKAHEAD_SCALE = 0.7;
const RIVAL_CORNER_TECH_BRAKE_SCALE = 0.72;
const RIVAL_CORNER_OVERCOOK_DURATION_SEC = 0.6;
const RIVAL_CORNER_OVERCOOK_SPEED_LOSS_FRAC = 0.03;
const RIVAL_CORNER_OVERCOOK_MIN_INTENSITY = 0.65;
const RIVAL_CORNER_OVERCOOK_WIDE_FRAC = 0.24;

function inferSpeedMpsForCornering(
  speed: number,
  referencePlayerSpeed: number,
  playerMaxSpeed?: number
): number {
  const refMax =
    playerMaxSpeed !== undefined && Number.isFinite(playerMaxSpeed) && playerMaxSpeed > 0
      ? playerMaxSpeed
      : referencePlayerSpeed;
  if (refMax < 160 && speed < 160) {
    return Math.max(15, speed);
  }
  return Math.max(15, (speed / 3.6) * DISTANCE_METERS_PER_KMH_FACTOR);
}

function evaluateRivalCornering(
  duel: RivalSustainedDuelState,
  state: EffectiveRivalArchetypeState,
  entityY: number,
  playerY: number,
  speedMps: number,
  roadHalfWidth: number,
  fallbackDt: number,
  rand: () => number = Math.random
): void {
  const safeRoadHalf = Math.max(24, roadHalfWidth);
  if (duel.cornerSteppedThisFrame) {
    duel.cornerApexOffsetX = duel.cornerApexFrac * safeRoadHalf;
    return;
  }

  const stepDt = Math.max(0, Math.min(0.1, duel.cornerLastStepDt > 0 ? duel.cornerLastStepDt : fallbackDt));
  const intensity = clampArchetypeUnit(state.intensity ?? 0.5);
  const entityDistMeters = Math.max(
    0,
    activeEcosystemDistanceMeters + (playerY - entityY) / TRACK_PX_PER_METER
  );

  sampleTrackCurveInto(sharedCornerNowSample, activeEcosystemTrackId, entityDistMeters, false);

  const previewStyle: RivalArchetypeActiveMode = duel.cornerInCurve
    ? duel.cornerStyle
    : state.archetype === 'IMPREVISIVEL'
      ? duel.cornerStyle
      : state.effectiveMode === 'AGRESSIVO'
        ? 'AGRESSIVO'
        : 'TECNICO';

  // AGRESSIVO freia mais tarde (lookahead mais curto); TECNICO lê a curva com antecedência completa
  const lookaheadSec =
    previewStyle === 'AGRESSIVO'
      ? RIVAL_BRAKE_LOOKAHEAD_SEC * RIVAL_CORNER_AGGRESSIVE_LOOKAHEAD_SCALE
      : RIVAL_BRAKE_LOOKAHEAD_SEC;
  const safeSpeedMps = Math.max(18, speedMps);
  const lookaheadMeters = safeSpeedMps * lookaheadSec;
  sampleTrackCurveInto(
    sharedCornerAheadSample,
    activeEcosystemTrackId,
    entityDistMeters + lookaheadMeters,
    false
  );
  sampleTrackCurveInto(
    sharedCornerExitSample,
    activeEcosystemTrackId,
    entityDistMeters + safeSpeedMps * 0.35,
    false
  );

  const nowSev = sharedCornerNowSample.severity;
  const aheadSev = sharedCornerAheadSample.severity;
  const nowDir = sharedCornerNowSample.direction;
  const aheadDir = sharedCornerAheadSample.direction;

  // Detecta entrada em curva média (severity 2) ou fechada (severity 3); curvas abertas (severity <= 1) não freiam
  const activeCurveDir: -1 | 0 | 1 =
    nowSev >= 2 && nowDir !== 0 ? nowDir : aheadSev >= 2 && aheadDir !== 0 ? aheadDir : 0;

  if (activeCurveDir !== 0) {
    const isNewCurve = !duel.cornerInCurve || (duel.cornerDir !== 0 && activeCurveDir !== duel.cornerDir);
    if (isNewCurve) {
      if (state.archetype === 'IMPREVISIVEL') {
        // IMPREVISIVEL sorteia entre estilo TECNICO e AGRESSIVO a cada curva
        duel.cornerStyle = rand() < 0.5 ? 'TECNICO' : 'AGRESSIVO';
      } else {
        duel.cornerStyle = state.effectiveMode === 'AGRESSIVO' ? 'AGRESSIVO' : 'TECNICO';
      }
      duel.cornerInCurve = true;
      duel.cornerDir = activeCurveDir;
      duel.cornerPeakSeverity = (nowSev > aheadSev ? nowSev : aheadSev) as 0 | 1 | 2 | 3;
    } else {
      const nextPeak = nowSev > aheadSev ? nowSev : aheadSev;
      if (nextPeak > duel.cornerPeakSeverity) {
        duel.cornerPeakSeverity = nextPeak as 0 | 1 | 2 | 3;
      }
      if (state.archetype !== 'IMPREVISIVEL') {
        duel.cornerStyle = state.effectiveMode === 'AGRESSIVO' ? 'AGRESSIVO' : 'TECNICO';
      }
    }
  } else if (duel.cornerInCurve && nowSev <= 1 && (aheadSev <= 1 || aheadDir !== duel.cornerDir)) {
    // Saída de curva média ou fechada
    if (
      duel.cornerStyle === 'AGRESSIVO' &&
      duel.cornerPeakSeverity >= 3 &&
      intensity >= RIVAL_CORNER_OVERCOOK_MIN_INTENSITY
    ) {
      // AGRESSIVO em curva fechada com intensity alta: abre na saída e perde ~3% de velocidade por 0.6s
      duel.cornerOvercookTimer = RIVAL_CORNER_OVERCOOK_DURATION_SEC;
      duel.cornerOvercookDir = (duel.cornerDir === 0 ? 1 : -duel.cornerDir) as -1 | 0 | 1;
      duel.cornerExitBoostTimer = 0;
      duel.cornerExitBoostPeakFrac = 0;
    } else if (duel.cornerPeakSeverity >= 2) {
      // Boost de saída de curva média/fechada: TECNICO sai mais forte (6%), AGRESSIVO controlado sai com ~4.7%
      duel.cornerExitBoostTimer = RIVAL_EXIT_BOOST_TIME;
      duel.cornerExitBoostPeakFrac =
        duel.cornerStyle === 'TECNICO'
          ? RIVAL_EXIT_BOOST_FRAC
          : RIVAL_EXIT_BOOST_FRAC * 0.78;
    }
    duel.cornerInCurve = false;
    duel.cornerDir = 0;
    duel.cornerPeakSeverity = 0;
  }

  // Freada de curva: somente em curvas médias (2) e fechadas (3); curvas abertas (<= 1) não freiam
  const nowCurvAbs = nowSev >= 2 ? Math.abs(sharedCornerNowSample.curvature) : 0;
  const aheadCurvAbs = aheadSev >= 2 ? Math.abs(sharedCornerAheadSample.curvature) : 0;
  const exitCurvAbs =
    sharedCornerExitSample.severity >= 2 ? Math.abs(sharedCornerExitSample.curvature) : 0;

  let brakeFrac = 0;
  if (nowCurvAbs > 0 || aheadCurvAbs > 0) {
    // Na segunda metade/saída da curva (curvatura à frente caindo), alivia o freio para voltar a acelerar
    let nowBrakeWeight = 1.0;
    if (nowCurvAbs > 0 && aheadCurvAbs < nowCurvAbs * 0.72 && exitCurvAbs <= nowCurvAbs * 0.92) {
      nowBrakeWeight = aheadCurvAbs <= 0 ? 0.0 : aheadCurvAbs / Math.max(0.01, nowCurvAbs);
    }
    const effectiveCurv = Math.max(aheadCurvAbs, nowCurvAbs * nowBrakeWeight);
    if (effectiveCurv > 0) {
      const curvNorm = Math.max(0.25, Math.min(1, (effectiveCurv - 0.65) / 1.95));
      const styleBrakeScale =
        duel.cornerStyle === 'TECNICO' ? RIVAL_CORNER_TECH_BRAKE_SCALE : 1.0;
      brakeFrac = RIVAL_CURVE_BRAKE_FRAC * curvNorm * styleBrakeScale;
    }
  }

  // Decaimento suave do boost de saída
  let boostFrac = 0;
  if (duel.cornerExitBoostTimer > 0) {
    const t = Math.max(0, Math.min(1, duel.cornerExitBoostTimer / RIVAL_EXIT_BOOST_TIME));
    boostFrac = duel.cornerExitBoostPeakFrac * (t * t);
    duel.cornerExitBoostTimer = Math.max(0, duel.cornerExitBoostTimer - stepDt);
  }

  // Penalidade de saída aberta do AGRESSIVO (~3% por 0.6s + abertura lateral externa)
  let overcookSpeedLoss = 0;
  let overcookWideFrac = 0;
  if (duel.cornerOvercookTimer > 0) {
    const ot = Math.max(
      0,
      Math.min(1, duel.cornerOvercookTimer / RIVAL_CORNER_OVERCOOK_DURATION_SEC)
    );
    overcookSpeedLoss = RIVAL_CORNER_OVERCOOK_SPEED_LOSS_FRAC * ot;
    overcookWideFrac =
      duel.cornerOvercookDir * RIVAL_CORNER_OVERCOOK_WIDE_FRAC * Math.sin(ot * Math.PI);
    duel.cornerOvercookTimer = Math.max(0, duel.cornerOvercookTimer - stepDt);
  }

  duel.cornerSpeedDeltaFrac = boostFrac - brakeFrac - overcookSpeedLoss;
  duel.cornerSpeedMult = Math.max(
    1 - RIVAL_CURVE_BRAKE_FRAC - RIVAL_CORNER_OVERCOOK_SPEED_LOSS_FRAC,
    1 + duel.cornerSpeedDeltaFrac
  );
  duel.cornerBraking = brakeFrac > 0.015;

  // Linha interna (apex): desloca até RIVAL_APEX_OFFSET_FRAC (35%) da meia-largura para o lado interno e volta ao centro na saída
  let targetApexFrac = 0;
  if (nowSev >= 1 && nowDir !== 0) {
    const apexWeight =
      nowSev >= 2
        ? Math.max(sharedCornerNowSample.apexFactor, 0.55)
        : sharedCornerNowSample.apexFactor * 0.7;
    const styleApexScale = duel.cornerStyle === 'TECNICO' ? 1.0 : 0.92;
    targetApexFrac = nowDir * RIVAL_APEX_OFFSET_FRAC * apexWeight * styleApexScale;
  } else if (aheadSev >= 2 && aheadDir !== 0) {
    const leadWeight = Math.min(0.45, Math.max(0.2, sharedCornerAheadSample.apexFactor * 0.45));
    targetApexFrac = aheadDir * RIVAL_APEX_OFFSET_FRAC * leadWeight;
  }

  if (overcookWideFrac !== 0) {
    targetApexFrac = Math.max(
      -RIVAL_APEX_OFFSET_FRAC,
      Math.min(RIVAL_APEX_OFFSET_FRAC, overcookWideFrac)
    );
  }

  const apexLerp = Math.min(1, stepDt * 4.5);
  duel.cornerApexFrac += (targetApexFrac - duel.cornerApexFrac) * apexLerp;
  if (Math.abs(duel.cornerApexFrac) < 0.004 && targetApexFrac === 0) {
    duel.cornerApexFrac = 0;
  }
  duel.cornerApexOffsetX = duel.cornerApexFrac * safeRoadHalf;
  if (Math.abs(targetApexFrac) > 0.01) {
    duel.cornerActiveLateral = true;
  } else if (duel.cornerApexFrac === 0) {
    duel.cornerActiveLateral = false;
  }
  duel.cornerSteppedThisFrame = true;
}

export function createRivalSustainedDuelState(
  rand: () => number = Math.random
): RivalSustainedDuelState {
  const interval =
    RIVAL_LANE_SWITCH_MIN_SEC +
    clampArchetypeUnit(rand()) * (RIVAL_LANE_SWITCH_MAX_SEC - RIVAL_LANE_SWITCH_MIN_SEC);
  return {
    duelTimer: RIVAL_MIN_DUEL_DURATION_SEC,
    duelActive: true,
    canDespawnByDistance: false,
    laneSwitchIntervalSec: interval,
    laneSwitchTimer: interval,
    targetLateralSide: rand() < 0.5 ? -1 : 1,
    duelEndedByKo: false,
    aggrLaneCooldownSec: 0,
    aggrTargetLane: -1,
    aggrChangingLane: false,
    weaveLaneCooldownSec: 0,
    weaveCommittedLane: -1,
    nitroBurstsUsed: 0,
    cornerInCurve: false,
    cornerDir: 0,
    cornerPeakSeverity: 0,
    cornerStyle: 'TECNICO',
    cornerExitBoostTimer: 0,
    cornerExitBoostPeakFrac: 0,
    cornerOvercookTimer: 0,
    cornerOvercookDir: 0,
    cornerSteppedThisFrame: false,
    cornerLastStepDt: 0.016,
    cornerSpeedMult: 1,
    cornerSpeedDeltaFrac: 0,
    cornerApexFrac: 0,
    cornerApexOffsetX: 0,
    cornerBraking: false,
    cornerActiveLateral: false,
  };
}

export function getOrInitRivalSustainedDuelState(
  entity: object,
  rand: () => number = Math.random
): RivalSustainedDuelState {
  let duel = rivalSustainedDuelMap.get(entity);
  if (!duel) {
    duel = createRivalSustainedDuelState(rand);
    rivalSustainedDuelMap.set(entity, duel);
  }
  return duel;
}

export function shouldPreventRivalDistanceDespawn(
  entity: RivalLifecycleEntity
): boolean {
  if (isRivalOrNemesisDefeated(entity)) return false;
  // Rule 2: Nemesis de campanha permanece ativa na pista até K.O. (HP <= 0) ou linha de chegada (nunca some aos 76%)
  if (
    isNemesisLikeEntity(entity) &&
    isCampaignTrackForNemesis(activeEcosystemTrackId, false) &&
    entity.phase !== 'idle' &&
    entity.phase !== 'done'
  ) {
    return true;
  }
  const duel = rivalSustainedDuelMap.get(entity);
  if (!duel) return false;
  return duel.duelTimer > 0 && !duel.canDespawnByDistance;
}

export function stepRivalSustainedDuel(
  entity: RivalLifecycleEntity & {
    duelDurationTargetSec?: number;
  },
  dt: number,
  rand: () => number = Math.random
): RivalSustainedDuelState {
  const safeDt = Math.max(0, Math.min(0.1, dt));
  stepRacerWallSlamCooldown(entity, safeDt);
  const duel = getOrInitRivalSustainedDuelState(entity, rand);
  duel.cornerSteppedThisFrame = false;
  duel.cornerLastStepDt = safeDt;

  if (isRivalOrNemesisDefeated(entity)) {
    // Assim que HP <= 0 / derrotado, marca imediatamente como derrotado/morto e encerra o duelo
    markRivalOrNemesisDefeated(entity, 'ko');
    return duel;
  }

  const headingCarrier = entity as RivalHeadingCarrier;
  stabilizeAliveRivalHeading(
    headingCarrier,
    headingCarrier.vx ?? headingCarrier.lateralVx ?? 0,
    safeDt
  );

  // Rule 2: Nemesis de campanha ativa NUNCA expira por timer nem despawna por distância antes da linha de chegada
  const keepNemesisToFinish =
    isNemesisLikeEntity(entity) &&
    isCampaignTrackForNemesis(activeEcosystemTrackId, false) &&
    entity.phase !== 'idle' &&
    entity.phase !== 'done';
  if (keepNemesisToFinish) {
    duel.duelTimer = Math.max(duel.duelTimer, RIVAL_MIN_DUEL_DURATION_SEC);
    duel.duelActive = true;
    duel.canDespawnByDistance = false;
    if (typeof entity.timer === 'number' && entity.timer < 60) {
      entity.timer = 180;
    }
    return duel;
  }

  // Garante duração mínima de 25s no controlador de duelo do rival enquanto vivo
  if (
    typeof entity.duelDurationTargetSec === 'number' &&
    entity.duelDurationTargetSec < RIVAL_MIN_DUEL_DURATION_SEC
  ) {
    entity.duelDurationTargetSec = RIVAL_MIN_DUEL_DURATION_SEC;
  }

  if (duel.duelTimer > 0) {
    duel.duelTimer = Math.max(0, duel.duelTimer - safeDt);
    duel.duelActive = duel.duelTimer > 0;
    duel.canDespawnByDistance = !duel.duelActive;
  } else {
    duel.duelActive = false;
    duel.canDespawnByDistance = true;
  }

  return duel;
}

export interface EffectiveRivalArchetypeState {
  archetype: BehaviorArchetype;
  effectiveMode: RivalArchetypeActiveMode;
  intensity: number;
  desperationBoost: number; // 0 normalmente; 1 quando Nemesis/KAITO está com <20% de HP
  justSwitchedMode?: boolean; // true no frame exato em que IMPREVISIVEL alterna subestado
  sustainedDuelTimerSec?: number;
  sustainedDuelActive?: boolean;
  preventDistanceDespawn?: boolean;
  laneSwitchIntervalSec?: number;
  laneSwitchTimerSec?: number;
  dynamicLateralSide?: -1 | 0 | 1;
  isCampaignNemesis?: boolean;
  nemesisDuelModeActive?: boolean;
}

const sharedEffectiveRivalArchetypeResult: EffectiveRivalArchetypeState = {
  archetype: 'TECNICO',
  effectiveMode: 'TECNICO',
  intensity: 0.65,
  desperationBoost: 0,
  justSwitchedMode: false,
  sustainedDuelTimerSec: RIVAL_MIN_DUEL_DURATION_SEC,
  sustainedDuelActive: true,
  preventDistanceDespawn: true,
  laneSwitchIntervalSec: 6,
  laneSwitchTimerSec: 6,
  dynamicLateralSide: 1,
  isCampaignNemesis: false,
  nemesisDuelModeActive: false,
};

function fillEffectiveRivalArchetypeResult(
  archetype: BehaviorArchetype,
  effectiveMode: RivalArchetypeActiveMode,
  intensity: number,
  desperationBoost: number,
  justSwitchedMode: boolean,
  duel: RivalSustainedDuelState,
  isCampaignNemesis = false,
  nemesisDuelModeActive = false
): EffectiveRivalArchetypeState {
  sharedEffectiveRivalArchetypeResult.archetype = archetype;
  sharedEffectiveRivalArchetypeResult.effectiveMode = effectiveMode;
  sharedEffectiveRivalArchetypeResult.intensity = intensity;
  sharedEffectiveRivalArchetypeResult.desperationBoost = desperationBoost;
  sharedEffectiveRivalArchetypeResult.justSwitchedMode = justSwitchedMode;
  sharedEffectiveRivalArchetypeResult.sustainedDuelTimerSec = duel.duelTimer;
  sharedEffectiveRivalArchetypeResult.sustainedDuelActive = duel.duelActive;
  sharedEffectiveRivalArchetypeResult.preventDistanceDespawn = !duel.canDespawnByDistance;
  sharedEffectiveRivalArchetypeResult.laneSwitchIntervalSec = duel.laneSwitchIntervalSec;
  sharedEffectiveRivalArchetypeResult.laneSwitchTimerSec = duel.laneSwitchTimer;
  sharedEffectiveRivalArchetypeResult.dynamicLateralSide = duel.targetLateralSide;
  sharedEffectiveRivalArchetypeResult.isCampaignNemesis = isCampaignNemesis;
  sharedEffectiveRivalArchetypeResult.nemesisDuelModeActive = nemesisDuelModeActive;
  stateToSustainedDuelMap.set(sharedEffectiveRivalArchetypeResult, duel);
  return sharedEffectiveRivalArchetypeResult;
}

function isNemesisLikeEntity(
  entity: NpcArchetypeFields & {
    hp?: number;
    maxHp?: number;
    triggeredThisStage?: boolean;
    phase?: string;
    bossName?: string;
  }
): boolean {
  return (
    entity.archetype === 'KAITO' ||
    typeof entity.triggeredThisStage === 'boolean' ||
    typeof entity.phase === 'string' ||
    typeof entity.bossName === 'string'
  );
}

export function resolveEffectiveRivalArchetype(
  entity: NpcArchetypeFields &
    RivalLifecycleEntity & {
      duelDurationTargetSec?: number;
    },
  dt: number,
  defaultRank = 50,
  stageProgress?: number
): EffectiveRivalArchetypeState {
  if (stageProgress !== undefined && Number.isFinite(stageProgress)) {
    activeEcosystemStageProgress = Math.max(0, Math.min(1, stageProgress));
    syncEcosystemDistanceFromProgress(activeEcosystemTrackId, activeEcosystemStageProgress);
  }

  const isNemesisEntity = isNemesisLikeEntity(entity);
  const isCampaignTrack = isCampaignTrackForNemesis(activeEcosystemTrackId, false);
  const isCampaignNemesis = isNemesisEntity && isCampaignTrack;

  // Rule 5: Assim que derrotada/K.O., encerra imediatamente sem nunca restaurar cópia/banner ou reviver duelo
  if (isRivalOrNemesisDefeated(entity)) {
    const duel = stepRivalSustainedDuel(entity, dt);
    markRivalOrNemesisDefeated(entity, 'ko');
    const intensity = clampArchetypeUnit(
      entity.archetypeIntensity ?? (entity.archetype === 'KAITO' ? 1.0 : 0.65)
    );
    return fillEffectiveRivalArchetypeResult(
      entity.archetype ?? 'TECNICO',
      entity.archetypeActiveMode ?? 'TECNICO',
      intensity,
      0,
      false,
      duel,
      isCampaignNemesis,
      false
    );
  }

  if (isCampaignNemesis) {
    const profile = resolveCampaignNemesisForStage(activeEcosystemTrackId, false);
    if (profile) {
      entity.archetype = profile.archetype;
      entity.archetypeIntensity = clampArchetypeUnit(profile.intensity);
      entity.bossName = profile.nome;
      applyCampaignNemesisVisualAndCopy(
        entity as unknown as NemesisState,
        profile,
        profile.nome,
        profile.archetype
      );
    }
  } else if (!entity.archetype) {
    const assigned = assignRivalArchetype(defaultRank);
    entity.archetype = assigned.archetype;
    entity.archetypeIntensity = assigned.archetypeIntensity;
    entity.archetypeTimer = assigned.archetypeTimer;
    entity.archetypeActiveMode = assigned.archetypeActiveMode;
  }

  const duel = stepRivalSustainedDuel(entity, dt);
  const intensity = clampArchetypeUnit(
    entity.archetypeIntensity ?? (entity.archetype === 'KAITO' ? 1.0 : 0.65)
  );

  // Rule 1: Rivals, street racers, Nemesis and Kaito NEVER execute side_shove, rear_pit, or contact lunges.
  const contactCarrier = entity as {
    shoveCooldown?: number;
    lungeTimer?: number;
    lungeCooldown?: number;
    isStreetRacer?: boolean;
    pitLungeCooldown?: number;
  };
  if (contactCarrier.shoveCooldown !== undefined) {
    contactCarrier.shoveCooldown = 999999;
  }
  if (contactCarrier.lungeTimer !== undefined && contactCarrier.lungeTimer > 0) {
    contactCarrier.lungeTimer = 0;
  }
  if (contactCarrier.lungeCooldown !== undefined) {
    contactCarrier.lungeCooldown = 999999;
  }
  if (contactCarrier.isStreetRacer && contactCarrier.pitLungeCooldown !== undefined) {
    contactCarrier.pitLungeCooldown = 999999;
  }

  // Rule 4: Campaign Nemesis (and Kaito) uses table archetype & intensity and enters wheel-to-wheel
  // duel mode from 80% distance onward, competing via driving style without contact attacks.
  if (isCampaignNemesis || entity.archetype === 'KAITO') {
    const maxHp = Math.max(1, entity.maxHp ?? 100);
    const hp = Math.max(0, entity.hp ?? maxHp);
    const hpRatio = hp / maxHp;
    const duelModeActive =
      !isCampaignNemesis || activeEcosystemStageProgress >= CAMPAIGN_NEMESIS_DUEL_PROGRESS;

    let justSwitchedMode = false;
    if (entity.archetype === 'IMPREVISIVEL') {
      if (!entity.archetypeActiveMode) {
        entity.archetypeActiveMode = 'TECNICO';
      }
      entity.archetypeTimer = (entity.archetypeTimer ?? 9) - dt;
      if (entity.archetypeTimer <= 0) {
        entity.archetypeActiveMode =
          entity.archetypeActiveMode === 'AGRESSIVO' ? 'TECNICO' : 'AGRESSIVO';
        entity.archetypeTimer = 8 + Math.random() * 4;
        justSwitchedMode = true;
      }
    }

    const baseMode: RivalArchetypeActiveMode =
      entity.archetype === 'IMPREVISIVEL'
        ? (entity.archetypeActiveMode ?? 'TECNICO')
        : entity.archetype === 'AGRESSIVO'
          ? 'AGRESSIVO'
          : 'TECNICO';

    if (!duelModeActive && hpRatio > 0.5) {
      // Between 55% and 80% distance: paces ahead using its table archetype & intensity
      entity.archetypeActiveMode = baseMode;
      return fillEffectiveRivalArchetypeResult(
        entity.archetype ?? 'KAITO',
        baseMode,
        intensity,
        0,
        justSwitchedMode,
        duel,
        isCampaignNemesis,
        false
      );
    }

    // Wheel-to-wheel duel mode (>= 80% distance):
    // Respects table archetype posture (AGRESSIVO, TECNICO, or IMPREVISIVEL alternating between both),
    // shifting to AGRESSIVO driving posture if HP drops below 50% and desperationBoost if <= 20% HP.
    if (hpRatio > 0.5) {
      entity.archetypeActiveMode = baseMode;
      return fillEffectiveRivalArchetypeResult(
        entity.archetype ?? 'KAITO',
        baseMode,
        intensity,
        0,
        justSwitchedMode,
        duel,
        isCampaignNemesis,
        true
      );
    }
    const lowHpMode: RivalArchetypeActiveMode =
      entity.archetype === 'IMPREVISIVEL' ? baseMode : 'AGRESSIVO';
    entity.archetypeActiveMode = lowHpMode;
    return fillEffectiveRivalArchetypeResult(
      entity.archetype ?? 'KAITO',
      lowHpMode,
      intensity,
      hpRatio <= 0.2 ? 1.0 : 0,
      justSwitchedMode,
      duel,
      isCampaignNemesis,
      true
    );
  }

  if (entity.archetype === 'IMPREVISIVEL') {
    if (!entity.archetypeActiveMode) {
      entity.archetypeActiveMode = 'TECNICO';
    }
    let justSwitchedMode = false;
    entity.archetypeTimer = (entity.archetypeTimer ?? 10) - dt;
    if (entity.archetypeTimer <= 0) {
      entity.archetypeActiveMode =
        entity.archetypeActiveMode === 'AGRESSIVO' ? 'TECNICO' : 'AGRESSIVO';
      entity.archetypeTimer = 8 + Math.random() * 4;
      justSwitchedMode = true;
    }
    return fillEffectiveRivalArchetypeResult(
      'IMPREVISIVEL',
      entity.archetypeActiveMode,
      intensity,
      0,
      justSwitchedMode,
      duel,
      false,
      false
    );
  }

  const effectiveMode: RivalArchetypeActiveMode =
    entity.archetype === 'AGRESSIVO' ? 'AGRESSIVO' : 'TECNICO';
  entity.archetypeActiveMode = effectiveMode;
  return fillEffectiveRivalArchetypeResult(
    entity.archetype ?? 'TECNICO',
    effectiveMode,
    intensity,
    0,
    false,
    duel,
    false,
    false
  );
}

export function computeRivalSpawnSpeed(playerMaxSpeed: number): number {
  return Math.max(0, playerMaxSpeed * RIVAL_MIN_SPAWN_SPEED_RATIO);
}

/**
 * Rivais comuns nascem já embalados a 85% da velocidade máxima do jogador (spawnSpeed = playerMaxSpeed * 0.85).
 */
export function getRivalSpawnSpeed(
  playerSpeed: number,
  minAbsolute = 80,
  playerMaxSpeed?: number
): number {
  if (playerMaxSpeed !== undefined && Number.isFinite(playerMaxSpeed)) {
    return Math.max(minAbsolute, playerMaxSpeed * RIVAL_MIN_SPAWN_SPEED_RATIO);
  }
  const inferredMaxSpeed =
    minAbsolute === 65 ? Math.max(playerSpeed, 122) : Math.max(playerSpeed, 360);
  return Math.max(minAbsolute, inferredMaxSpeed * RIVAL_MIN_SPAWN_SPEED_RATIO);
}

export interface RivalNitroEntityFields {
  nitroTimer?: number;
  nitroCooldown?: number;
  isUsingNitro?: boolean;
  nitroBurstsUsed?: number;
  hp?: number;
  maxHp?: number;
}

export interface RivalNitroStepParams {
  entity: RivalNitroEntityFields;
  state: EffectiveRivalArchetypeState;
  rivalY: number;
  playerY: number;
  laneClearAhead: boolean;
  playerOvertakingOrAlongside: boolean;
  dt: number;
  canActivate?: boolean;
  rand?: () => number;
}

export interface RivalNitroStepResult {
  isUsingNitro: boolean;
  justActivated: boolean;
  speedBonusMult: number;
  accelMult: number;
}

const sharedRivalNitroStepResult: RivalNitroStepResult = {
  isUsingNitro: false,
  justActivated: false,
  speedBonusMult: 1.0,
  accelMult: 1.0,
};

function fillRivalNitroStepResult(
  isUsingNitro: boolean,
  justActivated: boolean,
  speedBonusMult: number,
  accelMult: number
): RivalNitroStepResult {
  sharedRivalNitroStepResult.isUsingNitro = isUsingNitro;
  sharedRivalNitroStepResult.justActivated = justActivated;
  sharedRivalNitroStepResult.speedBonusMult = speedBonusMult;
  sharedRivalNitroStepResult.accelMult = accelMult;
  return sharedRivalNitroStepResult;
}

export function stepRivalNitroSystem(params: RivalNitroStepParams): RivalNitroStepResult {
  const {
    entity,
    state,
    rivalY,
    playerY,
    laneClearAhead,
    playerOvertakingOrAlongside,
    dt,
    canActivate = true,
    rand = Math.random,
  } = params;
  const safeDt = Math.max(0, Math.min(0.05, dt));
  if (isRivalOrNemesisDefeated(entity as RivalLifecycleEntity)) {
    entity.isUsingNitro = false;
    entity.nitroTimer = 0;
    return fillRivalNitroStepResult(false, false, 1.0, 1.0);
  }
  const dy = rivalY - playerY; // > 0 quando rival está atrás do jogador
  const absDy = Math.abs(dy);
  const intensity = clampArchetypeUnit(state.intensity ?? 0.5);
  const isNemesisOrKaito = Boolean(state.isCampaignNemesis || state.archetype === 'KAITO');
  const duelRuntime = stateToSustainedDuelMap.get(state);

  if (entity.nitroTimer === undefined) entity.nitroTimer = 0;
  if (entity.nitroCooldown === undefined) {
    entity.nitroCooldown = isNemesisOrKaito
      ? 1.2 + (1 - intensity) * 2.8
      : state.effectiveMode === 'AGRESSIVO'
        ? 1.0 + rand() * 0.9
        : 2.2 + rand() * 1.6;
  }
  if (entity.isUsingNitro === undefined) entity.isUsingNitro = false;
  if (entity.nitroBurstsUsed === undefined) {
    entity.nitroBurstsUsed = duelRuntime ? duelRuntime.nitroBurstsUsed : 0;
  }

  // Before 80% wheel-to-wheel duel mode, Campaign Nemesis holds steady at 92% speed without nitro bursts
  const effectiveCanActivate =
    canActivate && (!state.isCampaignNemesis || Boolean(state.nemesisDuelModeActive));

  // Rule 3: Nemesis in duel uses +8% speed for 2.0s, up to 3 bursts per duel, min 10s recharge, scaled by intensity
  const nemesisRechargeSec =
    NEMESIS_DUEL_NITRO_MIN_COOLDOWN_SEC + (1 - intensity) * 6.0;
  const activeNitroBonusMult = isNemesisOrKaito
    ? NEMESIS_DUEL_NITRO_SPEED_MULT
    : RIVAL_NITRO_SPEED_BONUS_MULT;

  if (!effectiveCanActivate) {
    if (entity.isUsingNitro) {
      entity.isUsingNitro = false;
      entity.nitroTimer = 0;
      entity.nitroCooldown = isNemesisOrKaito
        ? nemesisRechargeSec
        : 4.0 + rand() * 3.0;
    } else {
      entity.nitroCooldown = Math.max(0, entity.nitroCooldown - safeDt);
    }
    return fillRivalNitroStepResult(false, false, 1.0, 1.0);
  }

  // While nitro flame/boost is active (2.0s fixed for Nemesis in duel; 1.4s..2.0s for common rivals)
  if (entity.isUsingNitro) {
    entity.nitroTimer = Math.max(0, entity.nitroTimer - safeDt);
    if (entity.nitroTimer <= 0) {
      entity.isUsingNitro = false;
      entity.nitroTimer = 0;
      entity.nitroCooldown = isNemesisOrKaito
        ? nemesisRechargeSec
        : state.effectiveMode === 'AGRESSIVO'
          ? 2.8 + (1 - intensity) * 1.6 + rand() * 1.2
          : 4.0 + rand() * 3.0;
      return fillRivalNitroStepResult(false, false, 1.0, 1.0);
    }
    return fillRivalNitroStepResult(true, false, activeNitroBonusMult, 1.75);
  }

  entity.nitroCooldown = Math.max(0, entity.nitroCooldown - safeDt);

  if (isNemesisOrKaito) {
    const burstsUsed = Math.max(
      entity.nitroBurstsUsed ?? 0,
      duelRuntime ? duelRuntime.nitroBurstsUsed : 0
    );
    if (burstsUsed >= NEMESIS_DUEL_MAX_NITRO_BURSTS || entity.nitroCooldown > 0) {
      return fillRivalNitroStepResult(false, false, 1.0, 1.0);
    }
    const triggerDistPx = 300 + intensity * 160;
    const shouldTriggerNemesis =
      state.effectiveMode === 'AGRESSIVO'
        ? absDy < triggerDistPx + 80 || dy > -20 || playerOvertakingOrAlongside
        : (laneClearAhead || intensity >= 0.75) &&
          (absDy < triggerDistPx || dy > 25 || playerOvertakingOrAlongside);

    if (shouldTriggerNemesis) {
      const nextBursts = burstsUsed + 1;
      entity.nitroBurstsUsed = nextBursts;
      if (duelRuntime) {
        duelRuntime.nitroBurstsUsed = nextBursts;
      }
      entity.isUsingNitro = true;
      entity.nitroTimer = NEMESIS_DUEL_NITRO_DURATION_SEC;
      entity.nitroCooldown = 0;
      return fillRivalNitroStepResult(true, true, NEMESIS_DUEL_NITRO_SPEED_MULT, 1.75);
    }
    return fillRivalNitroStepResult(false, false, 1.0, 1.0);
  }

  let shouldTrigger = false;
  if (state.archetype === 'IMPREVISIVEL') {
    if (state.justSwitchedMode && entity.nitroCooldown <= 1.5) {
      shouldTrigger = true;
    } else if (entity.nitroCooldown <= 0) {
      if (state.effectiveMode === 'AGRESSIVO') {
        // Rule 2: AGRESSIVO usa nitro cedo
        shouldTrigger = absDy < 420 || dy > -30 || playerOvertakingOrAlongside;
      } else {
        shouldTrigger = laneClearAhead && absDy < 420;
      }
    }
  } else if (state.effectiveMode === 'AGRESSIVO') {
    // Rule 2: AGRESSIVO usa nitro cedo
    if (entity.nitroCooldown <= 0) {
      shouldTrigger = absDy < 420 || dy > -30 || playerOvertakingOrAlongside;
    }
  } else {
    if (entity.nitroCooldown <= 0) {
      shouldTrigger = laneClearAhead;
    }
  }

  if (shouldTrigger) {
    entity.isUsingNitro = true;
    entity.nitroTimer = 1.4 + rand() * 0.6;
    entity.nitroCooldown = 0;
    return fillRivalNitroStepResult(true, true, activeNitroBonusMult, 1.75);
  }

  return fillRivalNitroStepResult(false, false, 1.0, 1.0);
}

export interface RivalRubberBandParams {
  rivalSpeed: number;
  playerSpeed: number;
  playerMaxSpeed?: number;
  rivalY: number;
  playerY: number;
  dt: number;
  state: EffectiveRivalArchetypeState;
  baseArchetypeSpeed?: number;
  phaseTimeSec?: number;
  isUsingNitro?: boolean;
  sustainedDuelActive?: boolean;
}

export interface RivalRubberBandResult {
  speed: number;
  targetSpeed: number;
  zone: 'catch_up' | 'fight' | 'close_cap' | 'base';
  effectiveRubberRate: number;
}

const sharedRivalRubberBandResult: RivalRubberBandResult = {
  speed: 0,
  targetSpeed: 0,
  zone: 'fight',
  effectiveRubberRate: RIVAL_RUBBER_INTERP_RATE,
};

const sharedRivalRubberBandParams: RivalRubberBandParams = {
  rivalSpeed: 0,
  playerSpeed: 0,
  playerMaxSpeed: undefined,
  rivalY: 0,
  playerY: 0,
  dt: 0.016,
  state: sharedEffectiveRivalArchetypeResult,
  baseArchetypeSpeed: undefined,
  phaseTimeSec: 0,
  isUsingNitro: false,
  sustainedDuelActive: false,
};

export function getRivalArchetypeBaseSpeed(
  state: EffectiveRivalArchetypeState,
  referenceSpeed: number,
  phaseTimeSec = 0
): number {
  const intensity = clampArchetypeUnit(state.intensity ?? 0.5);
  const safeRef = Math.max(80, referenceSpeed);
  if (state.isCampaignNemesis && !state.nemesisDuelModeActive) {
    // Approach phase (55% to 80%): 92% of reference speed, capped at 105% of max speed
    const maxCap = safeRef * CAMPAIGN_NEMESIS_MAX_SPEED_CAP_RATIO;
    return Math.min(maxCap, safeRef * CAMPAIGN_NEMESIS_INITIAL_SPEED_RATIO);
  }
  const minFloor = safeRef * RIVAL_MIN_SPAWN_SPEED_RATIO;
  const desperationBonus = state.desperationBoost > 0 ? 0.06 : 0;
  const intensityCeiling =
    safeRef *
    Math.min(
      CAMPAIGN_NEMESIS_MAX_SPEED_CAP_RATIO,
      0.995 + intensity * 0.065 + desperationBonus
    );
  if (state.effectiveMode === 'AGRESSIVO') {
    const erraticWave =
      Math.sin(phaseTimeSec * 2.7 + intensity * 5.3) * Math.cos(phaseTimeSec * 1.4 + 0.6);
    const erraticOffset = erraticWave * (0.025 + intensity * 0.035);
    const rawTarget = safeRef * (0.98 + intensity * 0.06 + erraticOffset + desperationBonus);
    const cappedTarget = state.isCampaignNemesis
      ? Math.min(intensityCeiling, rawTarget)
      : rawTarget;
    return Math.max(minFloor, cappedTarget);
  }
  // TECNICO: velocidade base firme, limpa e consistente proporcional à intensidade
  const rawTechTarget = safeRef * (0.995 + intensity * 0.065);
  const cappedTechTarget = state.isCampaignNemesis
    ? Math.min(intensityCeiling, rawTechTarget)
    : rawTechTarget;
  return Math.max(minFloor, cappedTechTarget);
}

export function computeRivalRubberBandSpeed(
  params: RivalRubberBandParams
): RivalRubberBandResult {
  const {
    rivalSpeed,
    playerSpeed,
    playerMaxSpeed,
    rivalY,
    playerY,
    dt,
    state,
    baseArchetypeSpeed,
    phaseTimeSec = 0,
    isUsingNitro = false,
    sustainedDuelActive,
  } = params;
  const safeDt = Math.max(0, Math.min(0.05, dt));
  const intensity = clampArchetypeUnit(state.intensity ?? 0.5);
  const dy = rivalY - playerY; // > 0 quando rival está atrás; < 0 quando rival está à frente
  const duelRuntime = stateToSustainedDuelMap.get(state);
  let cornerSpeedMult = 1.0;
  if (duelRuntime) {
    const cornerSpeedMps = inferSpeedMpsForCornering(
      rivalSpeed > 0 ? rivalSpeed : playerSpeed,
      playerSpeed,
      playerMaxSpeed
    );
    evaluateRivalCornering(
      duelRuntime,
      state,
      rivalY,
      playerY,
      cornerSpeedMps,
      (LANE_COUNT * LANE_WIDTH) * 0.5,
      safeDt
    );
    cornerSpeedMult = duelRuntime.cornerSpeedMult;
  }

  // Campaign Nemesis (S01–S25):
  // - Approach (55% to 80%): 92% of the player's CURRENT speed, capped at 105% of player max speed.
  // - Duel mode (>= 80%): ceases to be proportional to player's current speed; uses archetype + intensity
  //   target-speed formula against the vehicle's max reference speed, respecting her intensity ceiling.
  if (state.isCampaignNemesis) {
    const inferredPlayerMax =
      playerMaxSpeed !== undefined && Number.isFinite(playerMaxSpeed) && playerMaxSpeed > 0
        ? playerMaxSpeed
        : Math.max(playerSpeed, playerSpeed > 140 ? 340 : 95);
    const maxSpeedCap = inferredPlayerMax * CAMPAIGN_NEMESIS_MAX_SPEED_CAP_RATIO;

    let targetSpeed: number;
    let zone: 'catch_up' | 'fight' | 'close_cap' | 'base';

    if (!state.nemesisDuelModeActive) {
      // Rule 2: Entre 55% e 80%:
      // - Enquanto ainda está bem à frente (> +35m), mantém 92% para o jogador alcançá-la naturalmente.
      // - Se o jogador encostar ou ultrapassá-la antes dos 80%, mantém-se na cola entre -25m e +35m
      //   em ritmo competitivo (97%-102% da velocidade do jogador), sem teleportar nem sumir.
      const relAheadMeters = (playerY - rivalY) / TRACK_PX_PER_METER;
      if (relAheadMeters > CAMPAIGN_NEMESIS_PRE_DUEL_MAX_REL_METERS) {
        targetSpeed = Math.min(
          maxSpeedCap,
          Math.max(0, playerSpeed * CAMPAIGN_NEMESIS_INITIAL_SPEED_RATIO)
        );
        zone = 'base';
      } else {
        let paceRatio: number;
        if (relAheadMeters <= CAMPAIGN_NEMESIS_PRE_DUEL_MIN_REL_METERS) {
          paceRatio = CAMPAIGN_NEMESIS_PRE_DUEL_MAX_PACE_RATIO; // 1.02
        } else if (relAheadMeters < 0) {
          const behindFrac = Math.min(
            1,
            -relAheadMeters / Math.abs(CAMPAIGN_NEMESIS_PRE_DUEL_MIN_REL_METERS)
          );
          paceRatio = 1.0 + behindFrac * (CAMPAIGN_NEMESIS_PRE_DUEL_MAX_PACE_RATIO - 1.0); // 1.00..1.02
        } else {
          const aheadFrac = Math.min(1, relAheadMeters / CAMPAIGN_NEMESIS_PRE_DUEL_MAX_REL_METERS);
          paceRatio = 1.0 - aheadFrac * (1.0 - CAMPAIGN_NEMESIS_PRE_DUEL_MIN_PACE_RATIO); // 0.97..1.00
        }
        targetSpeed = Math.min(maxSpeedCap, Math.max(0, playerSpeed * paceRatio));
        zone = 'fight';
      }
    } else {
      const archetypeTargetSpeed =
        baseArchetypeSpeed !== undefined &&
        Number.isFinite(baseArchetypeSpeed) &&
        baseArchetypeSpeed > 0
          ? baseArchetypeSpeed
          : getRivalArchetypeBaseSpeed(state, inferredPlayerMax, phaseTimeSec);
      const desperationBonus = state.desperationBoost > 0 ? 0.06 : 0;
      const intensityCeiling = Math.min(
        maxSpeedCap,
        inferredPlayerMax * (0.995 + intensity * 0.065 + desperationBonus)
      );
      const baseCappedSpeed = Math.min(intensityCeiling, archetypeTargetSpeed);
      // Keep Nemesis contesting wheel-to-wheel all the way to the finish line (80%-100%)
      let duelPaceSpeed = baseCappedSpeed;
      if (dy > -45) {
        const aheadPushFrac = Math.min(1, (dy + 45) / 140);
        duelPaceSpeed = Math.min(
          intensityCeiling,
          Math.max(baseCappedSpeed, playerSpeed * (1.0 + 0.04 * aheadPushFrac))
        );
      } else if (dy < -240) {
        duelPaceSpeed = Math.max(baseCappedSpeed * 0.94, playerSpeed * 0.96);
      }
      // Rule 3: +8% speed during 2s nitro burst, never above 105% of player max speed (maxSpeedCap)
      const rawDuelTarget = isUsingNitro
        ? duelPaceSpeed * NEMESIS_DUEL_NITRO_SPEED_MULT
        : duelPaceSpeed;
      targetSpeed = Math.min(maxSpeedCap, rawDuelTarget);
      zone = 'fight';
    }

    // Freada de curva, saída aberta (AGRESSIVO) e boost de saída sem ultrapassar maxSpeedCap
    targetSpeed = Math.max(0, Math.min(maxSpeedCap, targetSpeed * cornerSpeedMult));
    const blend = 1 - Math.exp(-RIVAL_RUBBER_INTERP_RATE * safeDt);
    const nextSpeed = rivalSpeed + (targetSpeed - rivalSpeed) * blend;
    const clampedSpeed = Math.max(0, Math.min(maxSpeedCap, nextSpeed));

    sharedRivalRubberBandResult.speed = clampedSpeed;
    sharedRivalRubberBandResult.targetSpeed = targetSpeed;
    sharedRivalRubberBandResult.zone = zone;
    sharedRivalRubberBandResult.effectiveRubberRate = RIVAL_RUBBER_INTERP_RATE;
    return sharedRivalRubberBandResult;
  }

  const isKaitoBoss = state.archetype === 'KAITO';
  const inferredMaxForCap =
    playerMaxSpeed !== undefined && Number.isFinite(playerMaxSpeed) && playerMaxSpeed > 0
      ? playerMaxSpeed
      : Math.max(playerSpeed, 340);
  const inSustainedDuel = sustainedDuelActive ?? Boolean(state.sustainedDuelActive);
  const maxCeil = isKaitoBoss
    ? inferredMaxForCap * CAMPAIGN_NEMESIS_MAX_SPEED_CAP_RATIO
    : playerSpeed * RIVAL_MAX_CHASE_NITRO_RATIO;
  const minFloor = Math.max(0, playerSpeed * RIVAL_MIN_SPAWN_SPEED_RATIO);
  const nitroBonusMult = isUsingNitro
    ? isKaitoBoss
      ? NEMESIS_DUEL_NITRO_SPEED_MULT
      : RIVAL_NITRO_SPEED_BONUS_MULT
    : 1.0;

  let targetSpeed: number;
  let zone: 'catch_up' | 'fight' | 'close_cap' | 'base';
  let interpRate = RIVAL_RUBBER_INTERP_RATE;
  // Rule 2: AGRESSIVO freia mais tarde
  const aheadBrakeThresholdPx =
    state.effectiveMode === 'AGRESSIVO'
      ? RIVAL_RUBBER_AHEAD_THRESHOLD_PX + 35
      : RIVAL_RUBBER_AHEAD_THRESHOLD_PX;

  if (dy > RIVAL_RUBBER_BEHIND_THRESHOLD_PX) {
    // Rival > 500px atrás: perseguição agressiva até entrar na zona de briga
    const chaseMult = inSustainedDuel ? 1.12 : RIVAL_RUBBER_BEHIND_MULT;
    targetSpeed = Math.min(maxCeil, playerSpeed * chaseMult * nitroBonusMult);
    interpRate = inSustainedDuel ? 3.8 : RIVAL_RUBBER_INTERP_RATE;
    zone = 'catch_up';
  } else if (dy < -aheadBrakeThresholdPx) {
    // Rival à frente além do limiar: freia levemente para não escapar da tela (AGRESSIVO freia mais tarde)
    const brakeMult = inSustainedDuel ? 0.91 : RIVAL_RUBBER_AHEAD_MULT;
    targetSpeed = Math.max(minFloor, playerSpeed * brakeMult);
    interpRate = inSustainedDuel ? 3.4 : RIVAL_RUBBER_INTERP_RATE;
    zone = 'close_cap';
  } else {
    // Zona de briga (entre 500px atrás e o limiar à frente)
    let fightMult = 0.96 + intensity * 0.06;
    if (inSustainedDuel) {
      // Durante os 25s mínimos de duelo, mantém rubber-band mais agressivo para sustentar a disputa
      if (dy > 140) {
        const catchupFrac = Math.min(1, (dy - 140) / (RIVAL_RUBBER_BEHIND_THRESHOLD_PX - 140));
        fightMult += 0.045 * catchupFrac;
      } else if (dy < (state.effectiveMode === 'AGRESSIVO' ? -120 : -95)) {
        const easeStart = state.effectiveMode === 'AGRESSIVO' ? 120 : 95;
        const easeFrac = Math.min(
          1,
          (-dy - easeStart) / Math.max(20, aheadBrakeThresholdPx - easeStart)
        );
        fightMult -= (state.effectiveMode === 'AGRESSIVO' ? 0.018 : 0.03) * easeFrac;
      }
      interpRate = 3.5;
    } else if (state.effectiveMode === 'AGRESSIVO') {
      const erraticWave =
        Math.sin(phaseTimeSec * 3.1 + intensity * 5.1) * Math.cos(phaseTimeSec * 1.4 + 0.4);
      fightMult += erraticWave * (0.012 + intensity * 0.015);
    }
    targetSpeed = Math.min(maxCeil, playerSpeed * fightMult * nitroBonusMult);
    zone = 'fight';
  }

  // Aplica freada de curva, overcook do AGRESSIVO e boost de saída, sempre respeitando o teto maxCeil
  targetSpeed = Math.min(maxCeil, targetSpeed * cornerSpeedMult);
  const cornerMinFloor = cornerSpeedMult < 1 ? minFloor * cornerSpeedMult : minFloor;

  if (isUsingNitro && zone !== 'close_cap') {
    interpRate = Math.max(interpRate, 4.4);
  }

  const blend = 1 - Math.exp(-interpRate * safeDt);
  const nextSpeed = rivalSpeed + (targetSpeed - rivalSpeed) * blend;
  const clampedSpeed = Math.max(cornerMinFloor, Math.min(maxCeil, nextSpeed));

  sharedRivalRubberBandResult.speed = clampedSpeed;
  sharedRivalRubberBandResult.targetSpeed = targetSpeed;
  sharedRivalRubberBandResult.zone = zone;
  sharedRivalRubberBandResult.effectiveRubberRate = interpRate;
  return sharedRivalRubberBandResult;
}

export interface RivalTrafficWeavingParams {
  entityRoadOffsetX: number;
  entityY: number;
  entityWidth: number;
  entityHeight?: number;
  rivalSpeedKmh?: number;
  preferredOffsetX: number;
  currentLateralVx?: number;
  playerRoadOffsetX: number;
  playerY: number;
  playerWidth: number;
  roadHalfWidth: number;
  traffic: readonly TrafficCar[];
  state: EffectiveRivalArchetypeState;
  dt: number;
  selfTrafficId?: number;
  laneCheckTimer?: number;
  committedTargetLane?: number;
}

export interface RivalTrafficWeavingResult {
  roadOffsetX: number;
  lateralVx: number;
  targetLane: number;
  targetOffsetX: number;
  weaving: boolean;
  blockedAhead: boolean;
  leadSpeedKmh: number;
  nextLaneCheckTimer: number;
  heading: number;
  tiltAngle: number;
}

const sharedRivalTrafficWeavingResult: RivalTrafficWeavingResult = {
  roadOffsetX: 0,
  lateralVx: 0,
  targetLane: 0,
  targetOffsetX: 0,
  weaving: false,
  blockedAhead: false,
  leadSpeedKmh: 220,
  nextLaneCheckTimer: RIVAL_LANE_CHECK_INTERVAL_SEC,
  heading: 0,
  tiltAngle: 0,
};

const EMPTY_TRAFFIC_LIST: readonly TrafficCar[] = [];

const sharedRivalTrafficWeavingParams: RivalTrafficWeavingParams = {
  entityRoadOffsetX: 0,
  entityY: 0,
  entityWidth: 26,
  entityHeight: 46,
  rivalSpeedKmh: 220,
  preferredOffsetX: 0,
  currentLateralVx: 0,
  playerRoadOffsetX: 0,
  playerY: 0,
  playerWidth: 26,
  roadHalfWidth: 68,
  traffic: EMPTY_TRAFFIC_LIST,
  state: sharedEffectiveRivalArchetypeResult,
  dt: 0.016,
  selfTrafficId: undefined,
  laneCheckTimer: undefined,
  committedTargetLane: undefined,
};

function roadOffsetToLaneIndex(offsetX: number): number {
  return Math.max(
    0,
    Math.min(LANE_COUNT - 1, Math.floor((offsetX + (LANE_COUNT * LANE_WIDTH) * 0.5) / LANE_WIDTH))
  );
}

function laneIndexToRoadOffset(lane: number): number {
  return (lane - (LANE_COUNT - 1) / 2) * LANE_WIDTH;
}

export function stepRivalTrafficWeaving(
  params: RivalTrafficWeavingParams
): RivalTrafficWeavingResult {
  const {
    entityRoadOffsetX,
    entityY,
    entityWidth,
    entityHeight = 46,
    rivalSpeedKmh = 220,
    preferredOffsetX,
    currentLateralVx = 0,
    playerRoadOffsetX,
    playerY,
    playerWidth,
    roadHalfWidth,
    traffic,
    state,
    dt,
    selfTrafficId,
    laneCheckTimer,
    committedTargetLane,
  } = params;

  const safeDt = Math.max(0, Math.min(0.05, dt));
  const intensity = clampArchetypeUnit(state.intensity);
  const maxOff = getRacerSafeRoadMaxOffset(roadHalfWidth, entityWidth);
  const currentLane = roadOffsetToLaneIndex(entityRoadOffsetX);
  const playerLane = roadOffsetToLaneIndex(playerRoadOffsetX);
  // Rule 2: AGRESSIVO freia/reage mais tarde na aproximação e nas curvas
  const baseLookaheadPx = Math.max(150, Math.min(260, 130 + rivalSpeedKmh * 0.36));
  const lookaheadPx =
    state.effectiveMode === 'AGRESSIVO' ? baseLookaheadPx * 0.82 : baseLookaheadPx;

  // Checa a faixa atual à frente para reagir imediatamente se houver bloqueio
  let blockingAhead: TrafficCar | null = null;
  let closestAheadDist = Infinity;

  for (let i = 0; i < traffic.length; i++) {
    const other = traffic[i];
    if (other.wrecked || other.kind === 'police') continue;
    if (selfTrafficId !== undefined && other.id === selfTrafficId) continue;

    const aheadDist = entityY - other.y;
    const minFrontDist = (entityHeight + other.height) * 0.24;
    if (aheadDist <= minFrontDist || aheadDist > lookaheadPx) continue;

    const sameCorridor =
      Math.abs(other.roadOffsetX - entityRoadOffsetX) < (entityWidth + other.width) * 0.5 + 8 ||
      other.lane === currentLane;
    if (sameCorridor && aheadDist < closestAheadDist) {
      closestAheadDist = aheadDist;
      blockingAhead = other;
    }
  }

  const duelRuntime = stateToSustainedDuelMap.get(state);
  if (duelRuntime && duelRuntime.weaveLaneCooldownSec > 0) {
    duelRuntime.weaveLaneCooldownSec = Math.max(0, duelRuntime.weaveLaneCooldownSec - safeDt);
  }

  // Checa faixa em intervalo estável — ou imediatamente se a faixa atual estiver bloqueada
  const remainingTimer = (laneCheckTimer ?? 0) - safeDt;
  const shouldEvaluateLanes = blockingAhead !== null || remainingTimer <= 0;
  const nextLaneCheckTimer = shouldEvaluateLanes
    ? RIVAL_LANE_CHECK_INTERVAL_SEC
    : Math.max(0, remainingTimer);

  const activeCommittedLane =
    committedTargetLane !== undefined
      ? committedTargetLane
      : duelRuntime && duelRuntime.weaveCommittedLane >= 0
        ? duelRuntime.weaveCommittedLane
        : undefined;

  let targetLane = activeCommittedLane ?? currentLane;
  let targetOffsetX = Math.max(-maxOff, Math.min(maxOff, preferredOffsetX));
  let weaving = false;
  let blockedAhead = false;
  let leadSpeedKmh = rivalSpeedKmh;

  const canSwitchVoluntaryLane =
    !duelRuntime || duelRuntime.weaveLaneCooldownSec <= 0;

  if (shouldEvaluateLanes && (blockingAhead !== null || (activeCommittedLane === undefined || canSwitchVoluntaryLane))) {
    let bestFreeLane: number | null = null;
    let bestFreeScore = Infinity;
    let fallbackLane = currentLane;
    let bestFallbackClearance = closestAheadDist;
    const heldLane = activeCommittedLane ?? currentLane;

    for (let lane = 0; lane < LANE_COUNT; lane++) {
      const laneOff = laneIndexToRoadOffset(lane);
      if (Math.abs(laneOff) > maxOff) continue;

      let laneOccupied = false;
      let laneClearance = lookaheadPx + 140;
      let laneTrafficCount = 0;

      for (let i = 0; i < traffic.length; i++) {
        const other = traffic[i];
        if (other.wrecked || other.kind === 'police') continue;
        if (selfTrafficId !== undefined && other.id === selfTrafficId) continue;

        const inLaneX =
          Math.abs(other.roadOffsetX - laneOff) < (entityWidth + other.width) * 0.5 + 8 ||
          other.lane === lane ||
          ((other.changingLane || other.signalDir !== 0) && other.targetLane === lane);
        if (!inLaneX) continue;

        const aheadDist = entityY - other.y;
        const sideConflict = Math.abs(other.y - entityY) < (entityHeight + other.height) * 0.5 + 22;
        if (aheadDist > 0 && aheadDist < lookaheadPx + 120) {
          laneTrafficCount += 1;
          if (aheadDist < laneClearance) {
            laneClearance = aheadDist;
          }
        }
        if (sideConflict || (aheadDist > 0 && aheadDist < lookaheadPx * 0.9)) {
          laneOccupied = true;
        }
      }

      const playerSideConflict =
        Math.abs(playerY - entityY) < (entityHeight + 48) * 0.5 + 14 &&
        Math.abs(playerRoadOffsetX - laneOff) < (entityWidth + playerWidth) * 0.5 + 5;
      if (playerSideConflict) {
        laneOccupied = true;
      }

      // Hysteresis: penalize abandoning the held lane to prevent indecisive back-and-forth lane oscillation
      const hysteresisCost = lane === heldLane ? -28 : Math.abs(lane - currentLane) * 20;

      if (!laneOccupied) {
        let score: number;
        if (state.effectiveMode === 'TECNICO') {
          // TECNICO: prioriza a faixa mais livre (maior espaço livre à frente e menos tráfego)
          const opennessCost = (lookaheadPx + 140 - laneClearance) * 1.15 + laneTrafficCount * 55;
          score = opennessCost + hysteresisCost;
        } else {
          // AGRESSIVO: prioriza a faixa-alvo comprometida (ou faixa do jogador ao defender ultrapassagem)
          const desiredAggroLane = roadOffsetToLaneIndex(targetOffsetX);
          const targetLaneDist =
            Math.abs(lane - desiredAggroLane) * 58 +
            Math.abs(lane - playerLane) * 14 +
            Math.abs(laneOff - targetOffsetX) * 0.65;
          score = targetLaneDist + hysteresisCost;
        }
        if (score < bestFreeScore) {
          bestFreeScore = score;
          bestFreeLane = lane;
        }
      } else if (laneClearance > bestFallbackClearance + 22) {
        bestFallbackClearance = laneClearance;
        fallbackLane = lane;
      }
    }

    if (blockingAhead !== null) {
      if (bestFreeLane !== null) {
        if (duelRuntime && bestFreeLane !== duelRuntime.weaveCommittedLane) {
          duelRuntime.weaveCommittedLane = bestFreeLane;
          duelRuntime.weaveLaneCooldownSec = RIVAL_WEAVE_LANE_COOLDOWN_SEC;
        }
        targetLane = bestFreeLane;
        targetOffsetX = clampRacerToSafeRoad(
          laneIndexToRoadOffset(bestFreeLane),
          roadHalfWidth,
          entityWidth
        );
        weaving = true;
      } else {
        blockedAhead = true;
        leadSpeedKmh = blockingAhead.speedKmh;
        if (duelRuntime && fallbackLane !== duelRuntime.weaveCommittedLane) {
          duelRuntime.weaveCommittedLane = fallbackLane;
          duelRuntime.weaveLaneCooldownSec = RIVAL_WEAVE_LANE_COOLDOWN_SEC;
        }
        targetLane = fallbackLane;
        targetOffsetX = clampRacerToSafeRoad(
          laneIndexToRoadOffset(fallbackLane),
          roadHalfWidth,
          entityWidth
        );
        weaving = fallbackLane !== currentLane;
      }
    } else if (canSwitchVoluntaryLane) {
      // Verifica se a faixa desejada pelo posicionamento dinâmico (preferredOffsetX) está livre de tráfego civil
      const prefLane = roadOffsetToLaneIndex(targetOffsetX);
      const prefLaneOff = clampRacerToSafeRoad(targetOffsetX, roadHalfWidth, entityWidth);
      let prefLaneBlocked = false;
      for (let i = 0; i < traffic.length; i++) {
        const other = traffic[i];
        if (other.wrecked || other.kind === 'police') continue;
        if (selfTrafficId !== undefined && other.id === selfTrafficId) continue;
        const inPrefX =
          Math.abs(other.roadOffsetX - prefLaneOff) < (entityWidth + other.width) * 0.5 + 8 ||
          other.lane === prefLane;
        if (!inPrefX) continue;
        const aheadDist = entityY - other.y;
        const sideConflict = Math.abs(other.y - entityY) < (entityHeight + other.height) * 0.5 + 20;
        if (sideConflict || (aheadDist > 0 && aheadDist < lookaheadPx * 0.9)) {
          prefLaneBlocked = true;
          break;
        }
      }

      if (!prefLaneBlocked) {
        if (duelRuntime && prefLane !== duelRuntime.weaveCommittedLane && Math.abs(prefLaneOff - entityRoadOffsetX) > 10) {
          duelRuntime.weaveCommittedLane = prefLane;
          duelRuntime.weaveLaneCooldownSec = RIVAL_WEAVE_LANE_COOLDOWN_SEC;
        }
        targetLane = prefLane;
        targetOffsetX = prefLaneOff;
        weaving = Math.abs(prefLaneOff - entityRoadOffsetX) > 6;
      } else if (bestFreeLane !== null) {
        if (duelRuntime && bestFreeLane !== duelRuntime.weaveCommittedLane) {
          duelRuntime.weaveCommittedLane = bestFreeLane;
          duelRuntime.weaveLaneCooldownSec = RIVAL_WEAVE_LANE_COOLDOWN_SEC;
        }
        targetLane = bestFreeLane;
        targetOffsetX = clampRacerToSafeRoad(
          laneIndexToRoadOffset(bestFreeLane),
          roadHalfWidth,
          entityWidth
        );
        weaving = bestFreeLane !== currentLane;
      } else {
        targetLane = roadOffsetToLaneIndex(targetOffsetX);
      }
    } else if (activeCommittedLane !== undefined) {
      targetLane = activeCommittedLane;
      targetOffsetX = clampRacerToSafeRoad(
        laneIndexToRoadOffset(activeCommittedLane),
        roadHalfWidth,
        entityWidth
      );
      weaving = activeCommittedLane !== currentLane;
    }
  } else if (activeCommittedLane !== undefined) {
    targetLane = activeCommittedLane;
    targetOffsetX = clampRacerToSafeRoad(
      laneIndexToRoadOffset(activeCommittedLane),
      roadHalfWidth,
      entityWidth
    );
    weaving = activeCommittedLane !== currentLane;
  } else {
    targetLane = roadOffsetToLaneIndex(targetOffsetX);
  }

  // Rule 2: Pilotos mantêm >= 1 largura de carro do guard-rail e corrigem para dentro quando < 40px do muro
  targetOffsetX = applyRacerGuardrailInwardTarget(
    entityRoadOffsetX,
    targetOffsetX,
    roadHalfWidth,
    entityWidth
  );

  // Troca de faixa reativa e suave proporcional a dt (FPS-independente), sem hesitar e dentro da margem de segurança dos muros
  const distToWall = roadHalfWidth - entityWidth * 0.5 - Math.abs(entityRoadOffsetX);
  const wallAvoidUrgency =
    distToWall < RACER_GUARDRAIL_AVOID_PX
      ? 1 + ((RACER_GUARDRAIL_AVOID_PX - distToWall) / RACER_GUARDRAIL_AVOID_PX) * 0.45
      : 1;
  const maxLateralSpeed =
    ((state.effectiveMode === 'TECNICO' ? 174 : 164) + intensity * 56 + (weaving ? 34 : 0)) *
    wallAvoidUrgency;
  const deltaToTarget = targetOffsetX - entityRoadOffsetX;
  const desiredVx =
    Math.abs(deltaToTarget) <= 3.5
      ? 0
      : Math.max(-maxLateralSpeed, Math.min(maxLateralSpeed, (deltaToTarget - Math.sign(deltaToTarget) * 3.0) * 6.5));
  let smoothedVx =
    currentLateralVx + (desiredVx - currentLateralVx) * (1 - Math.exp(-12 * safeDt));
  if (Math.abs(deltaToTarget) <= 3.5 && Math.abs(smoothedVx) < 4) {
    smoothedVx = 0;
  }
  if (distToWall < RACER_GUARDRAIL_AVOID_PX) {
    const wallSign = entityRoadOffsetX >= 0 ? 1 : -1;
    if (smoothedVx * wallSign > 0) {
      smoothedVx = -wallSign * Math.max(70, Math.abs(desiredVx) * 0.75);
    }
  }
  const nextRoadOffsetX = clampRacerToSafeRoad(
    entityRoadOffsetX + smoothedVx * safeDt,
    roadHalfWidth,
    entityWidth
  );

  const clampedHeading = computeClampedRivalHeading(
    clampRivalHeadingRad((currentLateralVx / 190) * RIVAL_MAX_HEADING_RAD),
    smoothedVx,
    safeDt
  );

  sharedRivalTrafficWeavingResult.roadOffsetX = nextRoadOffsetX;
  sharedRivalTrafficWeavingResult.lateralVx = smoothedVx;
  sharedRivalTrafficWeavingResult.targetLane = targetLane;
  sharedRivalTrafficWeavingResult.targetOffsetX = targetOffsetX;
  sharedRivalTrafficWeavingResult.weaving = weaving;
  sharedRivalTrafficWeavingResult.blockedAhead = blockedAhead;
  sharedRivalTrafficWeavingResult.leadSpeedKmh = leadSpeedKmh;
  sharedRivalTrafficWeavingResult.nextLaneCheckTimer = nextLaneCheckTimer;
  sharedRivalTrafficWeavingResult.heading = clampedHeading;
  sharedRivalTrafficWeavingResult.tiltAngle = clampedHeading;
  return sharedRivalTrafficWeavingResult;
}

export interface RivalArchetypeAction {
  effectiveMode: RivalArchetypeActiveMode;
  allowContactLunges: boolean;
  lateralShoveForce: number; // px/s de empurrão lateral para aplicar no eixo X
  preferredOffsetX: number;
  speedRatioBonus: number;
  draftingSlipstream: boolean;
  adjustedSpeed?: number;
  rubberBandZone?: 'catch_up' | 'fight' | 'close_cap' | 'base';
  weavingActive?: boolean;
  weavingTargetLane?: number;
  weavingRoadOffsetX?: number;
  weavingLateralVx?: number;
  nextLaneCheckTimer?: number;
  heading?: number;
  tiltAngle?: number;
}

const sharedRivalArchetypeActionResult: RivalArchetypeAction = {
  effectiveMode: 'TECNICO',
  allowContactLunges: false,
  lateralShoveForce: 0,
  preferredOffsetX: 0,
  speedRatioBonus: 0,
  draftingSlipstream: false,
  adjustedSpeed: undefined,
  rubberBandZone: 'fight',
  weavingActive: false,
  weavingTargetLane: 0,
  weavingRoadOffsetX: 0,
  weavingLateralVx: 0,
  nextLaneCheckTimer: undefined,
  heading: 0,
  tiltAngle: 0,
};

function computeRivalDistanceSpeedRatioBonus(
  dy: number,
  inSustainedDuel: boolean,
  inFightZone: boolean,
  intensity: number,
  baseBonus: number,
  isCampaignNemesis = false,
  nemesisDuelModeActive = false
): number {
  if (isCampaignNemesis) {
    if (!nemesisDuelModeActive) {
      const relAheadMeters = -dy / TRACK_PX_PER_METER;
      if (relAheadMeters > CAMPAIGN_NEMESIS_PRE_DUEL_MAX_REL_METERS) {
        return CAMPAIGN_NEMESIS_INITIAL_SPEED_RATIO - 1.0;
      }
      if (relAheadMeters <= CAMPAIGN_NEMESIS_PRE_DUEL_MIN_REL_METERS) {
        return CAMPAIGN_NEMESIS_PRE_DUEL_MAX_PACE_RATIO - 1.0;
      }
      if (relAheadMeters < 0) {
        const behindFrac = Math.min(
          1,
          -relAheadMeters / Math.abs(CAMPAIGN_NEMESIS_PRE_DUEL_MIN_REL_METERS)
        );
        return behindFrac * (CAMPAIGN_NEMESIS_PRE_DUEL_MAX_PACE_RATIO - 1.0);
      }
      const aheadFrac = Math.min(1, relAheadMeters / CAMPAIGN_NEMESIS_PRE_DUEL_MAX_REL_METERS);
      return -aheadFrac * (1.0 - CAMPAIGN_NEMESIS_PRE_DUEL_MIN_PACE_RATIO);
    }
    const intensityCeilingBonus = Math.min(
      CAMPAIGN_NEMESIS_MAX_SPEED_CAP_RATIO - 1.0,
      intensity * 0.065 + (baseBonus >= 0.09 ? 0.045 : 0)
    );
    return Math.min(intensityCeilingBonus, baseBonus);
  }
  if (dy > RIVAL_RUBBER_BEHIND_THRESHOLD_PX) {
    return inSustainedDuel ? 0.12 : 0.08;
  }
  if (dy < -RIVAL_RUBBER_AHEAD_THRESHOLD_PX) {
    return inSustainedDuel ? -0.09 : -0.07;
  }
  if (inFightZone) {
    let fightRatio = 0.96 + intensity * 0.06;
    if (inSustainedDuel && dy > 140) {
      const catchupFrac = Math.min(
        1,
        (dy - 140) / (RIVAL_RUBBER_BEHIND_THRESHOLD_PX - 140)
      );
      fightRatio += 0.045 * catchupFrac;
    }
    return fightRatio - 1.0;
  }
  return baseBonus;
}

function resolveRivalDynamicSideOffset(
  side: -1 | 0 | 1,
  playerLane: number,
  playerRoadOffsetX: number,
  effectiveRoadHalfWidth: number,
  entityWidth: number
): number {
  if (side === 0) {
    return clampRacerToSafeRoad(playerRoadOffsetX, effectiveRoadHalfWidth, entityWidth);
  }
  let targetLane = playerLane + side;
  if (targetLane < 0 || targetLane >= LANE_COUNT) {
    targetLane = playerLane - side;
  }
  targetLane = Math.max(0, Math.min(LANE_COUNT - 1, targetLane));
  const laneOff = laneIndexToRoadOffset(targetLane);
  return clampRacerToSafeRoad(laneOff, effectiveRoadHalfWidth, entityWidth);
}

function isRivalSideClearOfCivilians(
  side: -1 | 0 | 1,
  traffic: readonly TrafficCar[] | undefined,
  selfTrafficId: number | undefined,
  playerLane: number,
  playerRoadOffsetX: number,
  effectiveRoadHalfWidth: number,
  entityWidth: number,
  entityHeight: number | undefined,
  entityY: number
): boolean {
  if (!traffic || traffic.length === 0) return true;
  const candOff = resolveRivalDynamicSideOffset(
    side,
    playerLane,
    playerRoadOffsetX,
    effectiveRoadHalfWidth,
    entityWidth
  );
  const candLane = roadOffsetToLaneIndex(candOff);
  const checkLookahead = 200;
  const effHeight = entityHeight ?? 46;
  for (let i = 0; i < traffic.length; i++) {
    const other = traffic[i];
    if (other.wrecked || other.kind === 'police') continue;
    if (selfTrafficId !== undefined && other.id === selfTrafficId) continue;
    const sameLane =
      Math.abs(other.roadOffsetX - candOff) < (entityWidth + other.width) * 0.5 + 8 ||
      other.lane === candLane;
    if (!sameLane) continue;
    const aheadDist = entityY - other.y;
    const sideHit = Math.abs(other.y - entityY) < (effHeight + other.height) * 0.5 + 18;
    if (sideHit || (aheadDist > 0 && aheadDist < checkLookahead)) {
      return false;
    }
  }
  return true;
}

export function computeRivalArchetypeAction(params: {
  state: EffectiveRivalArchetypeState;
  entityRoadOffsetX: number;
  entityY: number;
  entityWidth: number;
  playerRoadOffsetX: number;
  playerY: number;
  playerWidth: number;
  maxHalf: number;
  rivalSpeed?: number;
  playerSpeed?: number;
  playerMaxSpeed?: number;
  baseArchetypeSpeed?: number;
  dt?: number;
  entityHeight?: number;
  traffic?: readonly TrafficCar[];
  roadHalfWidth?: number;
  currentLateralVx?: number;
  phaseTimeSec?: number;
  selfTrafficId?: number;
  laneCheckTimer?: number;
  committedTargetLane?: number;
  isUsingNitro?: boolean;
}): RivalArchetypeAction {
  const {
    state,
    entityRoadOffsetX,
    entityY,
    entityWidth,
    playerRoadOffsetX,
    playerY,
    playerWidth,
    maxHalf,
    rivalSpeed,
    playerSpeed,
    playerMaxSpeed,
    baseArchetypeSpeed,
    dt = 0.016,
    entityHeight,
    traffic,
    roadHalfWidth,
    currentLateralVx,
    phaseTimeSec = Math.abs(entityY) * 0.015,
    selfTrafficId,
    laneCheckTimer,
    committedTargetLane,
    isUsingNitro = false,
  } = params;
  const safeDt = Math.max(0, Math.min(0.05, dt));
  const safeMaxHalf = Math.max(0, maxHalf - 2);
  const dx = playerRoadOffsetX - entityRoadOffsetX;
  const absDx = Math.abs(dx);
  const edgeGap = Math.max(0, absDx - (entityWidth + playerWidth) * 0.5);
  const dy = entityY - playerY; // > 0 quando NPC está atrás do jogador; < 0 quando está à frente
  const absDy = Math.abs(dy);
  const intensity = clampArchetypeUnit(state.intensity ?? 0.5);
  const isCampaignNemesis = Boolean(state.isCampaignNemesis);
  const nemesisWheelToWheelActive =
    !isCampaignNemesis || Boolean(state.nemesisDuelModeActive);
  const inFightZone =
    nemesisWheelToWheelActive &&
    dy >= -RIVAL_RUBBER_AHEAD_THRESHOLD_PX &&
    dy <= RIVAL_RUBBER_BEHIND_THRESHOLD_PX;
  const inSustainedDuel = Boolean(state.sustainedDuelActive);
  const duelRuntime = stateToSustainedDuelMap.get(state);

  let rubberResult: RivalRubberBandResult | null = null;
  if (rivalSpeed !== undefined && playerSpeed !== undefined) {
    sharedRivalRubberBandParams.rivalSpeed = rivalSpeed;
    sharedRivalRubberBandParams.playerSpeed = playerSpeed;
    sharedRivalRubberBandParams.playerMaxSpeed = playerMaxSpeed;
    sharedRivalRubberBandParams.rivalY = entityY;
    sharedRivalRubberBandParams.playerY = playerY;
    sharedRivalRubberBandParams.dt = safeDt;
    sharedRivalRubberBandParams.state = state;
    sharedRivalRubberBandParams.baseArchetypeSpeed = baseArchetypeSpeed;
    sharedRivalRubberBandParams.phaseTimeSec = phaseTimeSec;
    sharedRivalRubberBandParams.isUsingNitro = isUsingNitro;
    sharedRivalRubberBandParams.sustainedDuelActive = inSustainedDuel;
    rubberResult = computeRivalRubberBandSpeed(sharedRivalRubberBandParams);
  }

  // Rule 1: Rivals, street racers, Nemesis and Kaito NEVER execute contact lunges or lateralShoveForce.
  const allowContactLunges = false;
  const lateralShoveForce = 0;
  let preferredOffsetX: number;
  let draftingSlipstream = false;
  let speedRatioBonus: number;
  const effectiveRoadHalfWidth = roadHalfWidth ?? maxHalf + entityWidth * 0.5 + 5;
  const racerSafeMaxHalf = Math.min(
    safeMaxHalf,
    getRacerSafeRoadMaxOffset(effectiveRoadHalfWidth, entityWidth)
  );
  const currentLane = roadOffsetToLaneIndex(entityRoadOffsetX);
  const playerLane = roadOffsetToLaneIndex(playerRoadOffsetX);

  if (duelRuntime) {
    duelRuntime.aggrLaneCooldownSec = Math.max(0, duelRuntime.aggrLaneCooldownSec - safeDt);
    if (duelRuntime.aggrTargetLane < 0 || duelRuntime.aggrTargetLane >= LANE_COUNT) {
      duelRuntime.aggrTargetLane = currentLane;
    }
    const targetLaneOff = clampRacerToSafeRoad(
      laneIndexToRoadOffset(duelRuntime.aggrTargetLane),
      effectiveRoadHalfWidth,
      entityWidth
    );
    if (duelRuntime.aggrChangingLane && Math.abs(entityRoadOffsetX - targetLaneOff) <= 4) {
      duelRuntime.aggrChangingLane = false;
      duelRuntime.aggrLaneCooldownSec = Math.max(
        duelRuntime.aggrLaneCooldownSec,
        RIVAL_AGGRESSIVE_LANE_COOLDOWN_SEC
      );
    }
  }

  let aggrLaneDefenseLocked = false;
  let isActivelyClosingOvertake = false;

  if (state.effectiveMode === 'AGRESSIVO') {
    const isDesperateNemesis = state.desperationBoost > 0 && nemesisWheelToWheelActive;
    // Rule 2: AGRESSIVO ocupa a faixa do jogador quando ele tenta ultrapassar
    // (troca suave de faixa usando o sistema existente de lane change, apenas quando não estiver
    // no meio de outra troca e com cooldown mínimo de ~1.5s para não oscilar, sem força lateral aplicada).
    const playerTryingToOvertake =
      nemesisWheelToWheelActive && dy >= -190 && dy <= 24 && edgeGap >= -2;
    const isMidExternalLaneChange =
      committedTargetLane !== undefined &&
      committedTargetLane !== currentLane &&
      Math.abs(entityRoadOffsetX - laneIndexToRoadOffset(committedTargetLane)) > 4;

    if (duelRuntime) {
      const canStartDefendLaneChange =
        playerTryingToOvertake &&
        !duelRuntime.aggrChangingLane &&
        !isMidExternalLaneChange &&
        duelRuntime.aggrLaneCooldownSec <= 0 &&
        playerLane !== duelRuntime.aggrTargetLane &&
        isRivalSideClearOfCivilians(
          0,
          traffic,
          selfTrafficId,
          playerLane,
          playerRoadOffsetX,
          effectiveRoadHalfWidth,
          entityWidth,
          entityHeight,
          entityY
        );

      if (canStartDefendLaneChange) {
        duelRuntime.aggrTargetLane = playerLane;
        duelRuntime.aggrChangingLane = true;
        duelRuntime.aggrLaneCooldownSec = RIVAL_AGGRESSIVE_LANE_COOLDOWN_SEC;
        duelRuntime.targetLateralSide = 0;
        duelRuntime.laneSwitchTimer = Math.max(
          duelRuntime.laneSwitchTimer,
          RIVAL_AGGRESSIVE_LANE_COOLDOWN_SEC
        );
      }

      if (
        playerTryingToOvertake ||
        duelRuntime.aggrChangingLane ||
        duelRuntime.aggrLaneCooldownSec > 0
      ) {
        aggrLaneDefenseLocked = true;
        isActivelyClosingOvertake = playerTryingToOvertake || duelRuntime.aggrChangingLane;
        const committedOff = clampRacerToSafeRoad(
          laneIndexToRoadOffset(duelRuntime.aggrTargetLane),
          effectiveRoadHalfWidth,
          entityWidth
        );
        preferredOffsetX = Math.max(-racerSafeMaxHalf, Math.min(racerSafeMaxHalf, committedOff));
      } else {
        const openPassSide: -1 | 1 =
          Math.abs(playerRoadOffsetX) > 12
            ? playerRoadOffsetX > 0
              ? -1
              : 1
            : entityRoadOffsetX >= playerRoadOffsetX
              ? 1
              : -1;
        preferredOffsetX = Math.max(
          -racerSafeMaxHalf,
          Math.min(
            racerSafeMaxHalf,
            resolveRivalDynamicSideOffset(
              openPassSide,
              playerLane,
              playerRoadOffsetX,
              effectiveRoadHalfWidth,
              entityWidth
            )
          )
        );
      }
    } else {
      isActivelyClosingOvertake = playerTryingToOvertake;
      const targetOff = clampRacerToSafeRoad(
        laneIndexToRoadOffset(playerTryingToOvertake ? playerLane : currentLane),
        effectiveRoadHalfWidth,
        entityWidth
      );
      preferredOffsetX = Math.max(-racerSafeMaxHalf, Math.min(racerSafeMaxHalf, targetOff));
    }

    const erraticBase =
      0.5 + 0.5 * Math.sin(phaseTimeSec * 2.7 + intensity * 5.3) * Math.cos(phaseTimeSec * 1.4 + 0.6);
    const baseAggroBonus = isDesperateNemesis
      ? 0.095
      : (0.048 + intensity * 0.052) * (0.78 + erraticBase * 0.44);
    speedRatioBonus = computeRivalDistanceSpeedRatioBonus(
      dy,
      inSustainedDuel,
      inFightZone,
      intensity,
      baseAggroBonus,
      isCampaignNemesis,
      nemesisWheelToWheelActive
    );
  } else {
    // Rule 4: TECNICO mantém vácuo e folga lateral, sem ataque por contato
    const safeClearance = (playerWidth + entityWidth) * 0.5 + 18 + intensity * 10;
    const isTrailingInSlipstreamBand = dy > 26 && dy < 135;
    const openPassSide: -1 | 1 =
      Math.abs(playerRoadOffsetX) > 12
        ? playerRoadOffsetX > 0
          ? -1
          : 1
        : entityRoadOffsetX >= playerRoadOffsetX
          ? 1
          : -1;

    let baseTechBonus = 0.055 + intensity * 0.055;
    if (isTrailingInSlipstreamBand) {
      // Alinha no vácuo atrás do jogador para embalar a ultrapassagem limpa
      preferredOffsetX = Math.max(-safeMaxHalf, Math.min(safeMaxHalf, playerRoadOffsetX));
      if (absDx < Math.max(entityWidth, playerWidth) * 0.85) {
        draftingSlipstream = true;
        baseTechBonus = 0.07 + intensity * 0.055;
      }
    } else {
      // Abre para a faixa livre com folga lateral segura para ultrapassar sem contato
      preferredOffsetX = playerRoadOffsetX + openPassSide * safeClearance;
      if (Math.abs(preferredOffsetX) > safeMaxHalf) {
        preferredOffsetX = playerRoadOffsetX - openPassSide * safeClearance;
      }
      preferredOffsetX = Math.max(-safeMaxHalf, Math.min(safeMaxHalf, preferredOffsetX));
    }
    speedRatioBonus = computeRivalDistanceSpeedRatioBonus(
      dy,
      inSustainedDuel,
      inFightZone,
      intensity,
      baseTechBonus,
      isCampaignNemesis,
      nemesisWheelToWheelActive
    );
  }

  // POSIÇÃO LATERAL DINÂMICA NA ZONA DE BRIGA: troca de faixa a cada 4s..8s (sorteado no spawn),
  // respeitando o lock de defesa de faixa de 1.5s do modo AGRESSIVO e a folga lateral do modo TECNICO
  if (inFightZone && duelRuntime && !aggrLaneDefenseLocked) {
    duelRuntime.laneSwitchTimer -= safeDt;

    if (duelRuntime.laneSwitchTimer <= 0) {
      duelRuntime.laneSwitchTimer = duelRuntime.laneSwitchIntervalSec;
      let cand0: -1 | 0 | 1;
      let cand1: -1 | 0 | 1;
      if (dy < -20) {
        if (duelRuntime.targetLateralSide === 0) {
          cand0 = -1;
          cand1 = 1;
        } else {
          cand0 = 0;
          cand1 = duelRuntime.targetLateralSide === 1 ? -1 : 1;
        }
      } else if (duelRuntime.targetLateralSide === 1) {
        cand0 = -1;
        cand1 = 0;
      } else {
        cand0 = 1;
        cand1 = 0;
      }

      let chosenSide: -1 | 0 | 1 = cand0;
      if (
        isRivalSideClearOfCivilians(
          cand0,
          traffic,
          selfTrafficId,
          playerLane,
          playerRoadOffsetX,
          effectiveRoadHalfWidth,
          entityWidth,
          entityHeight,
          entityY
        )
      ) {
        chosenSide = cand0;
      } else if (
        isRivalSideClearOfCivilians(
          cand1,
          traffic,
          selfTrafficId,
          playerLane,
          playerRoadOffsetX,
          effectiveRoadHalfWidth,
          entityWidth,
          entityHeight,
          entityY
        )
      ) {
        chosenSide = cand1;
      }
      duelRuntime.targetLateralSide = chosenSide;
    }

    let activeSide = duelRuntime.targetLateralSide;
    if (activeSide === 0 && absDy < 54 && state.effectiveMode !== 'AGRESSIVO') {
      activeSide = entityRoadOffsetX >= playerRoadOffsetX ? 1 : -1;
    }
    if (
      state.effectiveMode === 'TECNICO' &&
      dy > 26 &&
      dy < 135 &&
      draftingSlipstream
    ) {
      activeSide = 0;
    }
    preferredOffsetX = Math.max(
      -safeMaxHalf,
      Math.min(
        safeMaxHalf,
        resolveRivalDynamicSideOffset(
          activeSide,
          playerLane,
          playerRoadOffsetX,
          effectiveRoadHalfWidth,
          entityWidth
        )
      )
    );
    state.laneSwitchTimerSec = duelRuntime.laneSwitchTimer;
    state.dynamicLateralSide = duelRuntime.targetLateralSide;
  } else if (duelRuntime) {
    state.laneSwitchTimerSec = duelRuntime.laneSwitchTimer;
    state.dynamicLateralSide = duelRuntime.targetLateralSide;
  }

  // Curvas de corredor: linha interna (apex até 35% da meia-largura) e modulação de saída/freada
  if (duelRuntime) {
    const actionSpeedMps =
      rivalSpeed !== undefined && playerSpeed !== undefined
        ? inferSpeedMpsForCornering(
            rubberResult ? rubberResult.speed : rivalSpeed,
            playerSpeed,
            playerMaxSpeed
          )
        : 75;
    evaluateRivalCornering(
      duelRuntime,
      state,
      entityY,
      playerY,
      actionSpeedMps,
      effectiveRoadHalfWidth,
      safeDt
    );
    if (
      (Math.abs(duelRuntime.cornerApexFrac) > 0.008 || duelRuntime.cornerActiveLateral) &&
      !aggrLaneDefenseLocked &&
      !draftingSlipstream
    ) {
      const apexTarget = Math.max(
        -racerSafeMaxHalf,
        Math.min(racerSafeMaxHalf, duelRuntime.cornerApexOffsetX)
      );
      const apexBlend = Math.min(
        0.85,
        Math.max(0.28, Math.abs(duelRuntime.cornerApexFrac) / RIVAL_APEX_OFFSET_FRAC)
      );
      preferredOffsetX = preferredOffsetX + (apexTarget - preferredOffsetX) * apexBlend;
    }
    if (duelRuntime.cornerSpeedDeltaFrac > 0) {
      speedRatioBonus += duelRuntime.cornerSpeedDeltaFrac;
    } else if (duelRuntime.cornerSpeedDeltaFrac < 0) {
      speedRatioBonus = Math.max(0, speedRatioBonus + duelRuntime.cornerSpeedDeltaFrac);
    }
  }

  // Rule 4: Nemesis em duelo mantém distância lateral mínima de 0.6 largura de faixa do jogador,
  // exceto quando estiver fechando ativamente uma tentativa de ultrapassagem
  const isNemesisInDuel =
    (isCampaignNemesis || state.archetype === 'KAITO') && nemesisWheelToWheelActive;
  if (isNemesisInDuel && !isActivelyClosingOvertake && absDy < 260) {
    const minNemesisCenterGap =
      (playerWidth + entityWidth) * 0.5 + LANE_WIDTH * NEMESIS_DUEL_MIN_LATERAL_GAP_LANES;
    if (Math.abs(preferredOffsetX - playerRoadOffsetX) < minNemesisCenterGap) {
      const roomRight = racerSafeMaxHalf - playerRoadOffsetX;
      const roomLeft = playerRoadOffsetX + racerSafeMaxHalf;
      let sideDir: -1 | 1 = entityRoadOffsetX >= playerRoadOffsetX ? 1 : -1;
      if (sideDir === 1 && roomRight < minNemesisCenterGap && roomLeft > roomRight) {
        sideDir = -1;
      } else if (sideDir === -1 && roomLeft < minNemesisCenterGap && roomRight > roomLeft) {
        sideDir = 1;
      }
      preferredOffsetX = Math.max(
        -racerSafeMaxHalf,
        Math.min(racerSafeMaxHalf, playerRoadOffsetX + sideDir * minNemesisCenterGap)
      );
    }
  }

  // Rule 2: Garante >= 1 largura de carro do guard-rail e corrige para dentro quando < 40px do muro
  preferredOffsetX = applyRacerGuardrailInwardTarget(
    entityRoadOffsetX,
    preferredOffsetX,
    effectiveRoadHalfWidth,
    entityWidth
  );

  // Costura ativa e reativa de tráfego civil + interpolação lateral suave em dt dentro das bordas seguras
  let weaveResult: RivalTrafficWeavingResult | null = null;
  if (traffic && traffic.length > 0) {
    sharedRivalTrafficWeavingParams.entityRoadOffsetX = entityRoadOffsetX;
    sharedRivalTrafficWeavingParams.entityY = entityY;
    sharedRivalTrafficWeavingParams.entityWidth = entityWidth;
    sharedRivalTrafficWeavingParams.entityHeight = entityHeight;
    sharedRivalTrafficWeavingParams.rivalSpeedKmh = rubberResult?.speed ?? rivalSpeed;
    sharedRivalTrafficWeavingParams.preferredOffsetX = preferredOffsetX;
    sharedRivalTrafficWeavingParams.currentLateralVx = currentLateralVx;
    sharedRivalTrafficWeavingParams.playerRoadOffsetX = playerRoadOffsetX;
    sharedRivalTrafficWeavingParams.playerY = playerY;
    sharedRivalTrafficWeavingParams.playerWidth = playerWidth;
    sharedRivalTrafficWeavingParams.roadHalfWidth = effectiveRoadHalfWidth;
    sharedRivalTrafficWeavingParams.traffic = traffic;
    sharedRivalTrafficWeavingParams.state = state;
    sharedRivalTrafficWeavingParams.dt = safeDt;
    sharedRivalTrafficWeavingParams.selfTrafficId = selfTrafficId;
    sharedRivalTrafficWeavingParams.laneCheckTimer = laneCheckTimer;
    sharedRivalTrafficWeavingParams.committedTargetLane = committedTargetLane;
    weaveResult = stepRivalTrafficWeaving(sharedRivalTrafficWeavingParams);
  }

  const finalPreferredOffsetX = applyRacerGuardrailInwardTarget(
    entityRoadOffsetX,
    Math.max(
      -racerSafeMaxHalf,
      Math.min(
        racerSafeMaxHalf,
        weaveResult && weaveResult.weaving ? weaveResult.targetOffsetX : preferredOffsetX
      )
    ),
    effectiveRoadHalfWidth,
    entityWidth
  );

  let smoothOffsetX = weaveResult?.roadOffsetX;
  let smoothLateralVx = weaveResult?.lateralVx;
  if (smoothOffsetX === undefined) {
    const distToWall = effectiveRoadHalfWidth - entityWidth * 0.5 - Math.abs(entityRoadOffsetX);
    const wallAvoidUrgency =
      distToWall < RACER_GUARDRAIL_AVOID_PX
        ? 1 + ((RACER_GUARDRAIL_AVOID_PX - distToWall) / RACER_GUARDRAIL_AVOID_PX) * 0.45
        : 1;
    const maxLatSpeed =
      ((state.effectiveMode === 'TECNICO' ? 168 : 158) + intensity * 50) * wallAvoidUrgency;
    const deltaX = finalPreferredOffsetX - entityRoadOffsetX;
    const desiredVx = Math.max(-maxLatSpeed, Math.min(maxLatSpeed, deltaX * 6.5));
    const curVx = currentLateralVx ?? 0;
    smoothLateralVx = curVx + (desiredVx - curVx) * Math.min(1, safeDt * 12);
    if (distToWall < RACER_GUARDRAIL_AVOID_PX) {
      const wallSign = entityRoadOffsetX >= 0 ? 1 : -1;
      if (smoothLateralVx * wallSign > 0) {
        smoothLateralVx = -wallSign * Math.max(70, Math.abs(desiredVx) * 0.75);
      }
    }
    smoothOffsetX = clampRacerToSafeRoad(
      entityRoadOffsetX + smoothLateralVx * safeDt,
      effectiveRoadHalfWidth,
      entityWidth
    );
  }

  sharedRivalArchetypeActionResult.effectiveMode = state.effectiveMode;
  sharedRivalArchetypeActionResult.allowContactLunges = allowContactLunges;
  sharedRivalArchetypeActionResult.lateralShoveForce = lateralShoveForce;
  sharedRivalArchetypeActionResult.preferredOffsetX = finalPreferredOffsetX;
  sharedRivalArchetypeActionResult.speedRatioBonus = speedRatioBonus;
  sharedRivalArchetypeActionResult.draftingSlipstream = draftingSlipstream;
  if (rubberResult) {
    sharedRivalArchetypeActionResult.adjustedSpeed = rubberResult.speed;
    sharedRivalArchetypeActionResult.rubberBandZone = rubberResult.zone;
  } else {
    sharedRivalArchetypeActionResult.adjustedSpeed = undefined;
    sharedRivalArchetypeActionResult.rubberBandZone = isCampaignNemesis
      ? state.nemesisDuelModeActive
        ? 'fight'
        : 'base'
      : dy > RIVAL_RUBBER_BEHIND_THRESHOLD_PX
        ? 'catch_up'
        : dy < -RIVAL_RUBBER_AHEAD_THRESHOLD_PX
          ? 'close_cap'
          : 'fight';
  }
  const actionHeading = weaveResult
    ? weaveResult.heading
    : computeClampedRivalHeading(
        clampRivalHeadingRad(((currentLateralVx ?? 0) / 190) * RIVAL_MAX_HEADING_RAD),
        smoothLateralVx ?? 0,
        safeDt
      );

  sharedRivalArchetypeActionResult.weavingActive = weaveResult
    ? weaveResult.weaving
    : Math.abs(finalPreferredOffsetX - entityRoadOffsetX) > 6;
  sharedRivalArchetypeActionResult.weavingTargetLane = weaveResult
    ? weaveResult.targetLane
    : roadOffsetToLaneIndex(finalPreferredOffsetX);
  sharedRivalArchetypeActionResult.weavingRoadOffsetX = smoothOffsetX;
  sharedRivalArchetypeActionResult.weavingLateralVx = smoothLateralVx;
  sharedRivalArchetypeActionResult.nextLaneCheckTimer = weaveResult
    ? weaveResult.nextLaneCheckTimer
    : undefined;
  sharedRivalArchetypeActionResult.heading = actionHeading;
  sharedRivalArchetypeActionResult.tiltAngle = actionHeading;
  return sharedRivalArchetypeActionResult;
}

// ==================== CIVILIAN YIELD ON PLAYER PULSE (ZERO ALLOCATION) ====================

export const PULSE_CIVILIAN_MAX_AHEAD_METERS = 220;
export const PULSE_CIVILIAN_MAX_AHEAD_DIST_PX = Math.round(
  PULSE_CIVILIAN_MAX_AHEAD_METERS * TRACK_PX_PER_METER
);
export const PULSE_CIVILIAN_ADJ_LANE_CLEAR_PX = 90;
export const PULSE_CIVILIAN_COOLDOWN_SEC = 4.0;
export const PULSE_CIVILIAN_SIGNAL_DEFAULT_SEC = 0.6;
export const PULSE_CIVILIAN_SIGNAL_NERVOSO_SEC = 0.35;
export const PULSE_CIVILIAN_SPEED_REDUCTION_MULT = 0.75;
export const PULSE_CIVILIAN_SPEED_REDUCTION_DURATION_SEC = 1.2;
export const PULSE_ACTIVATION_WINDOW_SEC = 0.25;

const PULSE_SLOWDOWN_SLOTS = 256;
const pulseSlowdownCarIdBySlot = new Int32Array(PULSE_SLOWDOWN_SLOTS);
const pulseSlowdownTimerBySlot = new Float32Array(PULSE_SLOWDOWN_SLOTS);
const pulseSlowdownOrigSpeedBySlot = new Float32Array(PULSE_SLOWDOWN_SLOTS);
const pulseSlowdownActiveBySlot = new Uint8Array(PULSE_SLOWDOWN_SLOTS);
const pulseCooldownCarIdBySlot = new Int32Array(PULSE_SLOWDOWN_SLOTS);
const pulseCooldownTimerBySlot = new Float32Array(PULSE_SLOWDOWN_SLOTS);
const pulseCooldownActiveBySlot = new Uint8Array(PULSE_SLOWDOWN_SLOTS);
const pulseYieldCarIdBySlot = new Int32Array(PULSE_SLOWDOWN_SLOTS);
const pulseYieldActiveBySlot = new Uint8Array(PULSE_SLOWDOWN_SLOTS);
const sharedRoadblockLaneMask = new Uint8Array(LANE_COUNT);

// Zero-allocation civilian corridor state & fixed buffers
const CORRIDOR_SEEN_RING_SIZE = 128;
const corridorSeenCarIds = new Int32Array(CORRIDOR_SEEN_RING_SIZE);
const corridorSliceLaneMask = new Uint8Array(LANE_COUNT);
const corridorVisibleLaneBlocked = new Uint8Array(LANE_COUNT);

let corridorSafeLane = Math.min(LANE_COUNT - 1, 1);
let corridorShiftCooldownSec = CORRIDOR_SHIFT_INTERVAL;
let corridorPreferredShiftDir: -1 | 1 = 1;
let corridorSeenWriteIdx = 0;
let corridorLastMaxCarId = 0;
let lastPulseStepWasNewFrame = false;
let corridorClockSec = 0;
let corridorLastRawSpawnSec = -1;
let corridorObservedSpawnIntervalSec = TRAFFIC_DEFAULT_BASE_SPAWN_INTERVAL_SEC;
let corridorNextAllowedSpawnSec = 0;
let corridorAcceptedSpawnCount = 0;

function resetCivilianCorridorState(): void {
  corridorSafeLane = Math.min(LANE_COUNT - 1, 1);
  corridorShiftCooldownSec = CORRIDOR_SHIFT_INTERVAL;
  corridorPreferredShiftDir = 1;
  corridorSeenWriteIdx = 0;
  corridorLastMaxCarId = 0;
  lastPulseStepWasNewFrame = false;
  corridorClockSec = 0;
  corridorLastRawSpawnSec = -1;
  corridorObservedSpawnIntervalSec = TRAFFIC_DEFAULT_BASE_SPAWN_INTERVAL_SEC;
  corridorNextAllowedSpawnSec = 0;
  corridorAcceptedSpawnCount = 0;
  for (let i = 0; i < CORRIDOR_SEEN_RING_SIZE; i++) {
    corridorSeenCarIds[i] = -1;
  }
  for (let i = 0; i < PULSE_SLOWDOWN_SLOTS; i++) {
    pulseYieldActiveBySlot[i] = 0;
    pulseYieldCarIdBySlot[i] = -1;
  }
}
resetCivilianCorridorState();

export function getCivilianCorridorSafeLane(): number {
  return corridorSafeLane;
}

function isDensityManagedCivilian(car: TrafficCar): boolean {
  return isCivilianTrafficCar(car) && car.kind !== 'fuel_car';
}

function countAliveManagedCivilians(
  allTraffic: readonly TrafficCar[],
  excludeCarId: number,
  playerY: number
): number {
  let count = 0;
  const maxActiveY = playerY + 260;
  for (let i = 0; i < allTraffic.length; i++) {
    const other = allTraffic[i];
    if (other.id === excludeCarId || other.wrecked) continue;
    if (!isDensityManagedCivilian(other)) continue;
    if (other.y > maxActiveY) continue;
    count += 1;
  }
  return count;
}

function shouldSuppressCivilianSpawnByDensity(
  car: TrafficCar,
  allTraffic: readonly TrafficCar[],
  playerY: number
): boolean {
  if (!isDensityManagedCivilian(car)) return false;

  const aliveCount = countAliveManagedCivilians(allTraffic, car.id, playerY);

  // Calibrate observed raw spawn interval uniformly across all tracks (no per-track exceptions)
  if (corridorLastRawSpawnSec >= 0 && aliveCount > 0) {
    const rawDelta = corridorClockSec - corridorLastRawSpawnSec;
    if (rawDelta >= 0.14 && rawDelta <= 2.8) {
      const nextObserved =
        corridorObservedSpawnIntervalSec + (rawDelta - corridorObservedSpawnIntervalSec) * 0.35;
      corridorObservedSpawnIntervalSec = Math.max(0.22, Math.min(2.4, nextObserved));
    }
    if (rawDelta >= 0.05) {
      corridorLastRawSpawnSec = corridorClockSec;
    }
  } else {
    corridorLastRawSpawnSec = corridorClockSec;
  }

  // TRAFFIC_DENSITY_MULT === 1.0 preserves baseline behavior identically
  if (TRAFFIC_DENSITY_MULT >= 1) {
    corridorAcceptedSpawnCount += 1;
    return false;
  }

  const scaledIntervalSec = computeScaledCivilianSpawnInterval(corridorObservedSpawnIntervalSec);

  // Never stall spawning if the track is completely empty of civilians
  if (aliveCount === 0) {
    corridorNextAllowedSpawnSec = corridorClockSec + scaledIntervalSec;
    corridorAcceptedSpawnCount += 1;
    return false;
  }

  const maxAliveCivilians = computeScaledCivilianMaxAlive(TRAFFIC_BASE_MAX_ALIVE_CIVILIANS);
  if (aliveCount >= maxAliveCivilians) {
    return true;
  }

  if (corridorAcceptedSpawnCount > 0 && corridorClockSec < corridorNextAllowedSpawnSec) {
    return true;
  }

  if (corridorAcceptedSpawnCount === 0) {
    corridorNextAllowedSpawnSec = corridorClockSec + scaledIntervalSec;
  } else {
    const maxCarrySec = Math.max(
      0,
      Math.min(corridorObservedSpawnIntervalSec * 0.95, scaledIntervalSec - 0.12)
    );
    const carryBase =
      corridorClockSec - corridorNextAllowedSpawnSec <= maxCarrySec
        ? corridorNextAllowedSpawnSec
        : corridorClockSec;
    corridorNextAllowedSpawnSec = carryBase + scaledIntervalSec;
  }
  corridorAcceptedSpawnCount += 1;
  return false;
}

function suppressCivilianSpawn(
  car: TrafficCar,
  playerY: number,
  roadCenter: number
): void {
  markCorridorSeenCar(car.id);
  car.nearMissed = true;
  car.heavyOvertakeEligible = false;
  car.changingLane = false;
  car.signalDir = 0;
  car.signalTimer = 0;
  car.lateralVx = 0;
  car.roadOffsetX = 9999;
  car.x = roadCenter + 9999;
  car.y = playerY + 900;
}

function isCorridorTruck(car: TrafficCar): boolean {
  return Boolean(car.kind === 'truck' || car.isArticulatedBus || car.isTanker);
}

function isCivilianPulseYieldLaneChange(car: TrafficCar): boolean {
  const slot = (car.id | 0) & (PULSE_SLOWDOWN_SLOTS - 1);
  return pulseYieldActiveBySlot[slot] === 1 && pulseYieldCarIdBySlot[slot] === car.id;
}

function hasCorridorSeenCar(carId: number): boolean {
  for (let i = 0; i < CORRIDOR_SEEN_RING_SIZE; i++) {
    if (corridorSeenCarIds[i] === carId) return true;
  }
  return false;
}

function markCorridorSeenCar(carId: number): void {
  if (hasCorridorSeenCar(carId)) return;
  corridorSeenCarIds[corridorSeenWriteIdx] = carId;
  corridorSeenWriteIdx = (corridorSeenWriteIdx + 1) & (CORRIDOR_SEEN_RING_SIZE - 1);
}

function isCorridorLaneUsable(
  lane: number,
  roadHalfWidth: number,
  vehicleWidth: number
): boolean {
  if (lane < 0 || lane >= LANE_COUNT) return false;
  const maxOff = getSafeInnerRoadMaxOffset(roadHalfWidth, vehicleWidth, 5);
  return Math.abs(laneIndexToRoadOffset(lane)) <= maxOff + 2;
}

function computeCorridorClosingPxPerSec(playerSpeedKmh: number, carSpeedKmh: number): number {
  const closingKmh = Math.max(CORRIDOR_MIN_CLOSING_SPEED_KMH, playerSpeedKmh - carSpeedKmh);
  return closingKmh * WORLD_SCROLL_PX_PER_KMH;
}

function computeCorridorWallSlicePx(playerSpeedKmh: number, carSpeedKmh: number): number {
  const raw = computeCorridorClosingPxPerSec(playerSpeedKmh, carSpeedKmh) * CORRIDOR_WALL_SLICE;
  return Math.max(105, Math.min(280, raw));
}

function computeCorridorMinGapPx(playerSpeedKmh: number, carSpeedKmh: number): number {
  const raw = computeCorridorClosingPxPerSec(playerSpeedKmh, carSpeedKmh) * CORRIDOR_MIN_GAP_SEC;
  return Math.max(130, Math.min(360, raw));
}

function isCivilianLaneChangeBlockedByCorridor(
  car: TrafficCar,
  targetLane: number,
  player: Pick<PlayerState, 'y' | 'speedKmh'>
): boolean {
  if (!isCivilianTrafficCar(car) || targetLane !== corridorSafeLane) return false;
  const aheadDy = player.y - car.y;
  if (aheadDy <= -48) return false;
  const blockDistPx = Math.max(
    180,
    computeCorridorClosingPxPerSec(player.speedKmh, car.speedKmh) * CORRIDOR_LANE_CHANGE_BLOCK_SEC
  );
  return aheadDy < blockDistPx;
}

function stepCivilianCorridorPerFrame(
  allTraffic: readonly TrafficCar[],
  player: Pick<PlayerState, 'y'>,
  roadHalfWidth: number,
  safeDt: number
): void {
  // Detect fresh run if car IDs reset downward sharply
  let maxId = 0;
  for (let i = 0; i < allTraffic.length; i++) {
    const id = allTraffic[i].id;
    if (id > maxId) maxId = id;
  }
  if (maxId > 0 && maxId < corridorLastMaxCarId - 12) {
    resetCivilianCorridorState();
  }
  if (maxId > corridorLastMaxCarId) {
    corridorLastMaxCarId = maxId;
  }

  corridorClockSec += safeDt;

  // Ensure safeLane stays within usable lanes on narrow roads
  if (!isCorridorLaneUsable(corridorSafeLane, roadHalfWidth, 26)) {
    const fallbackCenter = Math.min(LANE_COUNT - 1, Math.max(0, Math.floor(LANE_COUNT * 0.5) - 1));
    corridorSafeLane = fallbackCenter;
  }

  if (corridorShiftCooldownSec > 0) {
    corridorShiftCooldownSec = Math.max(0, corridorShiftCooldownSec - safeDt);
  }
  if (corridorShiftCooldownSec > 0) return;

  // Check which lanes are completely free of vehicles in the visible zone
  for (let l = 0; l < LANE_COUNT; l++) {
    corridorVisibleLaneBlocked[l] = isCorridorLaneUsable(l, roadHalfWidth, 26) ? 0 : 1;
  }
  const visibleMinY = -60;
  const visibleMaxY = player.y + 180;
  for (let i = 0; i < allTraffic.length; i++) {
    const other = allTraffic[i];
    if (other.wrecked) continue;
    if (other.y < visibleMinY || other.y > visibleMaxY) continue;
    const otherLane = Math.max(
      0,
      Math.min(LANE_COUNT - 1, other.lane ?? roadOffsetToLaneIndex(other.roadOffsetX))
    );
    corridorVisibleLaneBlocked[otherLane] = 1;
    if (other.changingLane || other.signalDir !== 0) {
      const otherTarget = Math.max(0, Math.min(LANE_COUNT - 1, other.targetLane));
      corridorVisibleLaneBlocked[otherTarget] = 1;
    }
    const otherHalfW = (other.width || 26) * 0.3;
    for (let l = 0; l < LANE_COUNT; l++) {
      if (corridorVisibleLaneBlocked[l] === 1) continue;
      const laneOff = laneIndexToRoadOffset(l);
      if (Math.abs(other.roadOffsetX - laneOff) < LANE_WIDTH * 0.45 + otherHalfW) {
        corridorVisibleLaneBlocked[l] = 1;
      }
    }
  }

  // Migrate ONLY to an adjacent lane (±1), never jumping two lanes at once
  if (corridorSafeLane <= 0) {
    corridorPreferredShiftDir = 1;
  } else if (corridorSafeLane >= LANE_COUNT - 1) {
    corridorPreferredShiftDir = -1;
  }

  const candA = corridorSafeLane + corridorPreferredShiftDir;
  const candB = corridorSafeLane - corridorPreferredShiftDir;
  if (candA >= 0 && candA < LANE_COUNT && corridorVisibleLaneBlocked[candA] === 0) {
    corridorSafeLane = candA;
    corridorShiftCooldownSec = CORRIDOR_SHIFT_INTERVAL;
  } else if (candB >= 0 && candB < LANE_COUNT && corridorVisibleLaneBlocked[candB] === 0) {
    corridorSafeLane = candB;
    corridorPreferredShiftDir = (corridorPreferredShiftDir === 1 ? -1 : 1);
    corridorShiftCooldownSec = CORRIDOR_SHIFT_INTERVAL;
  }
}

function evaluateCivilianSpawnPlacementClearance(
  car: TrafficCar,
  lane: number,
  candY: number,
  allTraffic: readonly TrafficCar[],
  roadHalfWidth: number,
  wallSlicePx: number,
  minGapPx: number
): number {
  // Rule 1: safeLane never receives a new civilian in the spawn window
  if (lane === corridorSafeLane) return -1;
  if (lane === LANE_COUNT - 1 && isRightLaneBlockedByRepairBay(candY)) return -1;
  if (!isCorridorLaneUsable(lane, roadHalfWidth, car.width)) return -1;

  const candOff = clampToInnerRoad(laneIndexToRoadOffset(lane), roadHalfWidth, car.width, 5);
  const safeLaneOff = laneIndexToRoadOffset(corridorSafeLane);
  // Wide/straddling vehicles must not spill into safeLane
  if (Math.abs(candOff - safeLaneOff) < LANE_WIDTH * 0.45 + (car.width || 26) * 0.3) {
    return -1;
  }

  const carIsTruck = isCorridorTruck(car);
  let minSameLaneClearance = 9999;

  for (let l = 0; l < LANE_COUNT; l++) {
    corridorSliceLaneMask[l] = isCorridorLaneUsable(l, roadHalfWidth, 26) ? 0 : 1;
  }
  corridorSliceLaneMask[lane] = 1;

  for (let i = 0; i < allTraffic.length; i++) {
    const other = allTraffic[i];
    if (other.id === car.id || other.wrecked) continue;

    const otherLane = Math.max(
      0,
      Math.min(LANE_COUNT - 1, other.lane ?? roadOffsetToLaneIndex(other.roadOffsetX))
    );
    const dy = Math.abs(other.y - candY);
    const otherCivilian = isCivilianTrafficCar(other);
    const sameLaneConflict =
      otherLane === lane ||
      ((other.changingLane || other.signalDir !== 0) && other.targetLane === lane) ||
      Math.abs(other.roadOffsetX - candOff) < (car.width + other.width) * 0.5 + 8;

    if (otherCivilian) {
      // Rule 4a: same-lane civilians keep >= CORRIDOR_MIN_GAP_SEC equivalent spacing
      if (sameLaneConflict) {
        const requiredSameLaneGap = Math.max(minGapPx, (car.height + other.height) * 0.5 + 42);
        if (dy < requiredSameLaneGap) return -1;
        if (dy < minSameLaneClearance) minSameLaneClearance = dy;
      }

      // Rule 4b: two trucks never spawn in adjacent (or same) lanes within 60 m
      if (carIsTruck && isCorridorTruck(other)) {
        const adjTruckLane =
          Math.abs(otherLane - lane) <= 1 ||
          Math.abs(other.roadOffsetX - candOff) < LANE_WIDTH * 1.6;
        if (adjTruckLane) {
          const requiredTruckGap = Math.max(
            CORRIDOR_TRUCK_ADJ_MIN_GAP_PX,
            (car.height + other.height) * 0.5 + 60
          );
          if (dy < requiredTruckGap) return -1;
        }
      }

      // Rule 3: collect civilian lane occupancy inside ±CORRIDOR_WALL_SLICE
      if (dy <= wallSlicePx + (car.height + other.height) * 0.25) {
        corridorSliceLaneMask[otherLane] = 1;
        if (other.changingLane || other.signalDir !== 0) {
          const tLane = Math.max(0, Math.min(LANE_COUNT - 1, other.targetLane));
          corridorSliceLaneMask[tLane] = 1;
        }
        const otherHalfW = (other.width || 26) * 0.3;
        for (let l = 0; l < LANE_COUNT; l++) {
          if (corridorSliceLaneMask[l] === 1) continue;
          if (Math.abs(other.roadOffsetX - laneIndexToRoadOffset(l)) < LANE_WIDTH * 0.45 + otherHalfW) {
            corridorSliceLaneMask[l] = 1;
          }
        }
      }
    } else if (sameLaneConflict) {
      // Never place a relocated civilian physically on top of police or rivals
      if (dy < (car.height + other.height) * 0.5 + 42) return -1;
    }
  }

  // Rule 3: forbid sealing all lanes in ±CORRIDOR_WALL_SLICE
  let openLanesInSlice = 0;
  for (let l = 0; l < LANE_COUNT; l++) {
    if (corridorSliceLaneMask[l] === 0) openLanesInSlice += 1;
  }
  if (openLanesInSlice < 1) return -1;

  return minSameLaneClearance;
}

function validateCivilianSpawnCorridor(
  car: TrafficCar,
  allTraffic: readonly TrafficCar[],
  player: Pick<PlayerState, 'y' | 'speedKmh'>,
  roadCenter: number,
  roadHalfWidth: number
): boolean {
  if (!isCivilianTrafficCar(car)) return false;

  const alreadySeen = hasCorridorSeenCar(car.id);
  const actualLane = Math.max(
    0,
    Math.min(LANE_COUNT - 1, car.lane ?? roadOffsetToLaneIndex(car.roadOffsetX))
  );
  const intrudesSafeLane =
    actualLane === corridorSafeLane ||
    Math.abs(car.roadOffsetX - laneIndexToRoadOffset(corridorSafeLane)) <
      LANE_WIDTH * 0.45 + (car.width || 26) * 0.3;

  if (alreadySeen) {
    // Only re-validate an already-seen civilian if it is still off-screen and safeLane shifted onto it
    if (car.y > CORRIDOR_RESPAWN_GUARD_MAX_Y || !intrudesSafeLane) {
      return false;
    }
  } else {
    // Only enforce spawn placement inside the spawn entry window (never teleport mid-screen cars)
    if (car.y > CORRIDOR_SPAWN_WINDOW_MAX_Y) {
      markCorridorSeenCar(car.id);
      return false;
    }
    // Single density control: scale civilian spawn interval and max alive count uniformly
    if (shouldSuppressCivilianSpawnByDensity(car, allTraffic, player.y)) {
      suppressCivilianSpawn(car, player.y, roadCenter);
      return true;
    }
  }

  const wallSlicePx = computeCorridorWallSlicePx(player.speedKmh, car.speedKmh);
  const minGapPx = computeCorridorMinGapPx(player.speedKmh, car.speedKmh);

  // If current lane & Y already respect safeLane, no-wall, same-lane gap, and truck spacing, keep it
  if (
    !intrudesSafeLane &&
    evaluateCivilianSpawnPlacementClearance(
      car,
      actualLane,
      car.y,
      allTraffic,
      roadHalfWidth,
      wallSlicePx,
      minGapPx
    ) >= 0
  ) {
    markCorridorSeenCar(car.id);
    return false;
  }

  // Otherwise pick the best valid non-safeLane lane at car.y, or defer upward along -Y
  for (let step = 0; step <= CORRIDOR_DEFER_MAX_STEPS; step++) {
    const tryY = car.y - step * CORRIDOR_DEFER_STEP_PX;
    let bestLane = -1;
    let bestClearance = -1;
    for (let lane = 0; lane < LANE_COUNT; lane++) {
      const clearance = evaluateCivilianSpawnPlacementClearance(
        car,
        lane,
        tryY,
        allTraffic,
        roadHalfWidth,
        wallSlicePx,
        minGapPx
      );
      if (clearance > bestClearance) {
        bestClearance = clearance;
        bestLane = lane;
      }
    }
    if (bestLane >= 0) {
      const newOff = clampToInnerRoad(
        laneIndexToRoadOffset(bestLane),
        roadHalfWidth,
        car.width,
        5
      );
      car.lane = bestLane;
      car.targetLane = bestLane;
      car.changingLane = false;
      car.signalDir = 0;
      car.signalTimer = 0;
      car.roadOffsetX = newOff;
      car.x = roadCenter + newOff;
      car.y = tryY;
      markCorridorSeenCar(car.id);
      return false;
    }
  }

  // Fallback: defer to maximum step in the clearest non-safeLane lane so safeLane is NEVER occupied
  const fallbackY = car.y - CORRIDOR_DEFER_MAX_STEPS * CORRIDOR_DEFER_STEP_PX;
  let fallbackLane = corridorSafeLane === 0 ? 1 : 0;
  let bestFallbackClear = -1;
  for (let lane = 0; lane < LANE_COUNT; lane++) {
    if (
      lane === corridorSafeLane ||
      (lane === LANE_COUNT - 1 && isRightLaneBlockedByRepairBay(fallbackY)) ||
      !isCorridorLaneUsable(lane, roadHalfWidth, car.width)
    ) {
      continue;
    }
    const candOff = clampToInnerRoad(laneIndexToRoadOffset(lane), roadHalfWidth, car.width, 5);
    let minDy = 9999;
    for (let i = 0; i < allTraffic.length; i++) {
      const other = allTraffic[i];
      if (other.id === car.id || other.wrecked) continue;
      if (
        other.lane === lane ||
        Math.abs(other.roadOffsetX - candOff) < (car.width + other.width) * 0.5 + 8
      ) {
        const dy = Math.abs(other.y - fallbackY);
        if (dy < minDy) minDy = dy;
      }
    }
    if (minDy > bestFallbackClear) {
      bestFallbackClear = minDy;
      fallbackLane = lane;
    }
  }
  const fallbackOff = clampToInnerRoad(
    laneIndexToRoadOffset(fallbackLane),
    roadHalfWidth,
    car.width,
    5
  );
  car.lane = fallbackLane;
  car.targetLane = fallbackLane;
  car.changingLane = false;
  car.signalDir = 0;
  car.signalTimer = 0;
  car.roadOffsetX = fallbackOff;
  car.x = roadCenter + fallbackOff;
  car.y = fallbackY;
  markCorridorSeenCar(car.id);
  return false;
}

let activePulseWindowTimerSec = 0;
let lastPulseFrameCarIdx = -1;
let prevPlayerPulseTimer = 0;
let currentPlayerPulsePeak = 0;
let prevPlayerPulseCooldown = 0;
let prevPassedPulseTimer = 0;
let prevPassedPulseBool = false;
let prevPlayerPulseActive = false;
let prevPlayerJammerActive = false;

export type PulseAwarePlayerState = Pick<PlayerState, 'x' | 'y' | 'speedKmh'> &
  Partial<Pick<PlayerState, 'vx' | 'steerAngle'>> & {
    pulseTimer?: number;
    shockwaveTimer?: number;
    jammerPulseTimer?: number;
    jammerTimer?: number;
    jammerActiveTimer?: number;
    pulseActiveTimer?: number;
    pulseWaveTimer?: number;
    pulseCooldown?: number;
    shockwaveCooldown?: number;
    jammerCooldown?: number;
    pulseJustActivated?: boolean;
    pulseActive?: boolean;
    jammerActive?: boolean;
    jammerJustActivated?: boolean;
  };

export function notifyPlayerPulseActivated(
  windowSec: number = PULSE_ACTIVATION_WINDOW_SEC
): void {
  activePulseWindowTimerSec = Math.max(activePulseWindowTimerSec, Math.max(0, windowSec));
}

export function isPlayerPulseWindowActive(): boolean {
  return activePulseWindowTimerSec > 0;
}

function updatePulseActivationWindow(
  car: TrafficCar,
  allTraffic: readonly TrafficCar[],
  player: PulseAwarePlayerState,
  safeDt: number,
  pulseSignal: boolean | number
): boolean {
  let carIdx = -1;
  const nextHint = lastPulseFrameCarIdx + 1;
  if (nextHint >= 0 && nextHint < allTraffic.length && allTraffic[nextHint] === car) {
    carIdx = nextHint;
  } else {
    for (let i = 0; i < allTraffic.length; i++) {
      if (allTraffic[i] === car) {
        carIdx = i;
        break;
      }
    }
  }
  const isNewFrame = lastPulseFrameCarIdx < 0 || carIdx <= lastPulseFrameCarIdx;
  lastPulseFrameCarIdx = carIdx;
  lastPulseStepWasNewFrame = isNewFrame;

  if (isNewFrame) {
    if (!ecosystemDistanceExplicitThisFrame) {
      activeEcosystemDistanceMeters +=
        (Math.max(0, player.speedKmh) / 3.6) * DISTANCE_METERS_PER_KMH_FACTOR * safeDt;
    }
    ecosystemDistanceExplicitThisFrame = false;
    policeCollisionCooldownStepped = true;
    if (activePoliceCollisionDamageCooldownSec > 0) {
      activePoliceCollisionDamageCooldownSec = Math.max(
        0,
        activePoliceCollisionDamageCooldownSec - safeDt
      );
    }

    if (activePulseWindowTimerSec > 0) {
      activePulseWindowTimerSec = Math.max(0, activePulseWindowTimerSec - safeDt);
    }

    const pulseActiveNow = player.pulseActive === true;
    if (pulseActiveNow && !prevPlayerPulseActive) {
      activePulseWindowTimerSec = PULSE_ACTIVATION_WINDOW_SEC;
    }
    prevPlayerPulseActive = pulseActiveNow;

    const jammerActiveNow = player.jammerActive === true;
    if (jammerActiveNow && !prevPlayerJammerActive) {
      activePulseWindowTimerSec = PULSE_ACTIVATION_WINDOW_SEC;
    }
    prevPlayerJammerActive = jammerActiveNow;

    const boolSignalNow = pulseSignal === true;
    if (
      (boolSignalNow && !prevPassedPulseBool) ||
      player.pulseJustActivated === true ||
      player.jammerJustActivated === true
    ) {
      activePulseWindowTimerSec = PULSE_ACTIVATION_WINDOW_SEC;
    } else if (typeof pulseSignal === 'number') {
      if (pulseSignal > prevPassedPulseTimer + 0.001) {
        activePulseWindowTimerSec = PULSE_ACTIVATION_WINDOW_SEC;
      } else if (pulseSignal > 0 && pulseSignal <= PULSE_ACTIVATION_WINDOW_SEC) {
        activePulseWindowTimerSec = Math.max(activePulseWindowTimerSec, pulseSignal);
      }
      prevPassedPulseTimer = pulseSignal > 0 ? pulseSignal : 0;
    } else {
      prevPassedPulseTimer = 0;
    }
    prevPassedPulseBool = boolSignalNow;

    const rawPlayerPulseTimer =
      player.pulseTimer ??
      player.shockwaveTimer ??
      player.jammerPulseTimer ??
      player.jammerActiveTimer ??
      player.jammerTimer ??
      player.pulseActiveTimer ??
      player.pulseWaveTimer ??
      0;
    if (rawPlayerPulseTimer > prevPlayerPulseTimer + 0.001) {
      currentPlayerPulsePeak = rawPlayerPulseTimer;
      activePulseWindowTimerSec = PULSE_ACTIVATION_WINDOW_SEC;
    } else if (rawPlayerPulseTimer > 0 && currentPlayerPulsePeak > 0) {
      const elapsedSec = currentPlayerPulsePeak - rawPlayerPulseTimer;
      if (elapsedSec >= 0 && elapsedSec <= PULSE_ACTIVATION_WINDOW_SEC) {
        activePulseWindowTimerSec = Math.max(
          activePulseWindowTimerSec,
          PULSE_ACTIVATION_WINDOW_SEC - elapsedSec
        );
      }
    } else if (rawPlayerPulseTimer <= 0) {
      currentPlayerPulsePeak = 0;
    }
    prevPlayerPulseTimer = rawPlayerPulseTimer > 0 ? rawPlayerPulseTimer : 0;

    const rawCooldown =
      player.pulseCooldown ?? player.shockwaveCooldown ?? player.jammerCooldown ?? 0;
    if (rawCooldown > prevPlayerPulseCooldown + 0.1) {
      activePulseWindowTimerSec = PULSE_ACTIVATION_WINDOW_SEC;
    }
    prevPlayerPulseCooldown = rawCooldown > 0 ? rawCooldown : 0;
  } else if (
    (pulseSignal === true && !prevPassedPulseBool) ||
    player.pulseJustActivated === true ||
    player.jammerJustActivated === true
  ) {
    activePulseWindowTimerSec = PULSE_ACTIVATION_WINDOW_SEC;
    prevPassedPulseBool = pulseSignal === true;
  }

  return activePulseWindowTimerSec > 0;
}

/**
 * Rule 4: Garante que todo bloqueio policial (BLOQUEIO À FRENTE) deixe pelo menos 1 faixa
 * completamente aberta para passagem em alta velocidade (zero alocações por frame).
 */
export function enforcePassablePoliceRoadblockLanes(
  allTraffic: TrafficCar[],
  player: Pick<PlayerState, 'x' | 'y'>,
  roadCenter: number,
  roadHalfWidth: number,
  anchorY?: number
): boolean {
  let refY = anchorY;
  if (refY === undefined) {
    for (let i = 0; i < allTraffic.length; i++) {
      const c = allTraffic[i];
      if (!c.wrecked && c.isRoadblockCruiser) {
        refY = c.y;
        break;
      }
    }
  }
  if (refY === undefined) return false;

  for (let l = 0; l < LANE_COUNT; l++) {
    sharedRoadblockLaneMask[l] = 0;
  }

  let cruiserCount = 0;
  for (let i = 0; i < allTraffic.length; i++) {
    const c = allTraffic[i];
    if (c.wrecked || !c.isRoadblockCruiser) continue;
    if (Math.abs(c.y - refY) > 95) continue;
    cruiserCount += 1;
    const cLane = Math.max(
      0,
      Math.min(LANE_COUNT - 1, c.lane ?? roadOffsetToLaneIndex(c.roadOffsetX))
    );
    sharedRoadblockLaneMask[cLane] = 1;
    for (let l = 0; l < LANE_COUNT; l++) {
      const laneOff = laneIndexToRoadOffset(l);
      if (Math.abs(c.roadOffsetX - laneOff) < LANE_WIDTH * 0.52 + (c.width || 28) * 0.32) {
        sharedRoadblockLaneMask[l] = 1;
      }
    }
  }

  if (cruiserCount === 0) return false;

  let openLanes = 0;
  for (let l = 0; l < LANE_COUNT; l++) {
    if (sharedRoadblockLaneMask[l] === 0) openLanes += 1;
  }
  if (openLanes >= 1) return false;

  // Todas as faixas estão obstruídas: abre integralmente uma faixa segura para passagem em alta velocidade
  const playerLane = Math.max(
    0,
    Math.min(LANE_COUNT - 1, roadOffsetToLaneIndex(player.x - roadCenter))
  );
  const escapeLane = playerLane >= 0 && playerLane < LANE_COUNT ? playerLane : 1;
  const escapeLaneOff = laneIndexToRoadOffset(escapeLane);
  const shiftFallbackLane =
    escapeLane === 0
      ? LANE_COUNT - 1
      : escapeLane === LANE_COUNT - 1
        ? 0
        : escapeLane <= 1
          ? LANE_COUNT - 1
          : 0;
  const shiftFallbackOff = clampToInnerRoad(
    laneIndexToRoadOffset(shiftFallbackLane),
    roadHalfWidth,
    28,
    5
  );

  let adjusted = false;
  let staggerCount = 0;
  for (let i = 0; i < allTraffic.length; i++) {
    const c = allTraffic[i];
    if (c.wrecked || !c.isRoadblockCruiser) continue;
    if (Math.abs(c.y - refY) > 95) continue;
    const cLane = Math.max(
      0,
      Math.min(LANE_COUNT - 1, c.lane ?? roadOffsetToLaneIndex(c.roadOffsetX))
    );
    const blocksEscape =
      cLane === escapeLane ||
      Math.abs(c.roadOffsetX - escapeLaneOff) < LANE_WIDTH * 0.52 + (c.width || 28) * 0.32;
    if (!blocksEscape) continue;

    let overlapsAtFallback = false;
    for (let j = 0; j < allTraffic.length; j++) {
      const other = allTraffic[j];
      if (other.id === c.id || other.wrecked) continue;
      if (
        Math.abs(other.roadOffsetX - shiftFallbackOff) < (c.width + other.width) * 0.5 + 4 &&
        Math.abs(other.y - c.y) < (c.height + other.height) * 0.5 + 8
      ) {
        overlapsAtFallback = true;
        break;
      }
    }

    c.lane = shiftFallbackLane;
    c.targetLane = shiftFallbackLane;
    c.changingLane = false;
    c.signalDir = 0;
    c.signalTimer = 0;
    c.roadOffsetX = shiftFallbackOff;
    c.x = roadCenter + shiftFallbackOff;
    if (overlapsAtFallback) {
      staggerCount += 1;
      c.y = refY - 64 * staggerCount;
    }
    adjusted = true;
  }

  return adjusted;
}

function stepCivilianPulseTimers(car: TrafficCar, safeDt: number): void {
  if (!isCivilianTrafficCar(car)) return;

  if ((car.pitLungeCooldown ?? 0) > 0) {
    car.pitLungeCooldown = Math.max(0, (car.pitLungeCooldown ?? 0) - safeDt);
  }

  const slot = (car.id | 0) & (PULSE_SLOWDOWN_SLOTS - 1);
  if (
    pulseYieldActiveBySlot[slot] === 1 &&
    pulseYieldCarIdBySlot[slot] === car.id &&
    !car.changingLane &&
    car.signalDir === 0
  ) {
    pulseYieldActiveBySlot[slot] = 0;
  }
  if (pulseCooldownActiveBySlot[slot] === 1 && pulseCooldownCarIdBySlot[slot] === car.id) {
    const nextCd = pulseCooldownTimerBySlot[slot] - safeDt;
    if (nextCd > 0) {
      pulseCooldownTimerBySlot[slot] = nextCd;
    } else {
      pulseCooldownTimerBySlot[slot] = 0;
      pulseCooldownActiveBySlot[slot] = 0;
    }
  }

  if (pulseSlowdownActiveBySlot[slot] === 1 && pulseSlowdownCarIdBySlot[slot] === car.id) {
    if (car.wrecked) {
      pulseSlowdownTimerBySlot[slot] = 0;
      pulseSlowdownActiveBySlot[slot] = 0;
      return;
    }
    const nextTimer = pulseSlowdownTimerBySlot[slot] - safeDt;
    const slowedTarget = Math.max(40, pulseSlowdownOrigSpeedBySlot[slot] * PULSE_CIVILIAN_SPEED_REDUCTION_MULT);
    if (nextTimer > 0) {
      pulseSlowdownTimerBySlot[slot] = nextTimer;
      if (car.speedKmh > slowedTarget) {
        car.speedKmh = slowedTarget;
      }
      car.isBraking = true;
    } else {
      pulseSlowdownTimerBySlot[slot] = 0;
      pulseSlowdownActiveBySlot[slot] = 0;
      car.speedKmh = Math.max(car.speedKmh, pulseSlowdownOrigSpeedBySlot[slot]);
      car.isBraking = false;
    }
  }
}

export function tryCivilianPulseYieldOnCar(
  car: TrafficCar,
  allTraffic: readonly TrafficCar[],
  player: Pick<PlayerState, 'x' | 'y'>,
  roadCenter: number,
  roadHalfWidth: number
): boolean {
  if (car.wrecked || car.pinballLaunched || (car.spinTimer ?? 0) > 0) return false;

  // Viaturas, rivais e street racers NÃO são afetados.
  if (!isCivilianTrafficCar(car)) return false;

  // Arquétipo TEIMOSO ignora o Pulso (mantém a personalidade).
  const archetype = ensureTrafficCarArchetype(car);
  if (archetype === 'TEIMOSO') return false;

  // Cooldown dedicado de 4s por civil (sem interferência de laneChangeCooldown normal).
  const slot = (car.id | 0) & (PULSE_SLOWDOWN_SLOTS - 1);
  if ((car.pitLungeCooldown ?? 0) > 0) return false;
  if (
    pulseCooldownActiveBySlot[slot] === 1 &&
    pulseCooldownCarIdBySlot[slot] === car.id &&
    pulseCooldownTimerBySlot[slot] > 0
  ) {
    return false;
  }
  if (car.changingLane || car.signalDir !== 0) return false;

  // À frente do jogador até 220m reais na mesma faixa.
  const aheadDy = player.y - car.y;
  if (aheadDy <= 0 || aheadDy > PULSE_CIVILIAN_MAX_AHEAD_DIST_PX) return false;

  const playerRoadOffsetX = player.x - roadCenter;
  const playerLane = roadOffsetToLaneIndex(playerRoadOffsetX);
  const actualOffsetLane = roadOffsetToLaneIndex(car.roadOffsetX);
  const rawCarLane = Math.max(0, Math.min(LANE_COUNT - 1, car.lane ?? actualOffsetLane));
  const carLane =
    Math.abs(car.roadOffsetX - laneIndexToRoadOffset(rawCarLane)) > LANE_WIDTH * 0.55
      ? actualOffsetLane
      : rawCarLane;
  const inSameLane =
    carLane === playerLane ||
    actualOffsetLane === playerLane ||
    Math.abs(car.roadOffsetX - playerRoadOffsetX) < LANE_WIDTH * 0.72;
  if (!inSameLane) {
    return false;
  }

  // Se houver faixa adjacente livre (sem veículo a menos de 90px na faixa alvo),
  // aciona seta imediatamente (0.35s para NERVOSO, 0.6s demais civis) e troca para a faixa livre.
  const primaryDir: -1 | 1 = carLane <= 1 ? 1 : -1;
  const maxOff = getSafeInnerRoadMaxOffset(roadHalfWidth, car.width, 5);

  for (let di = 0; di < 2; di++) {
    const tryDir: -1 | 1 = di === 0 ? primaryDir : ((-primaryDir) as -1 | 1);
    const targetLane = carLane + tryDir;
    if (targetLane < 0 || targetLane >= LANE_COUNT) continue;
    const targetOff = laneIndexToRoadOffset(targetLane);
    if (Math.abs(targetOff) > maxOff) continue;

    let laneFree = true;
    for (let i = 0; i < allTraffic.length; i++) {
      const other = allTraffic[i];
      if (other.id === car.id || other.wrecked) continue;
      if (Math.abs(other.y - car.y) >= PULSE_CIVILIAN_ADJ_LANE_CLEAR_PX) continue;

      const otherLane = Math.max(
        0,
        Math.min(LANE_COUNT - 1, other.lane ?? roadOffsetToLaneIndex(other.roadOffsetX))
      );
      const inTargetLane =
        otherLane === targetLane ||
        ((other.changingLane || other.signalDir !== 0) && other.targetLane === targetLane) ||
        Math.abs(other.roadOffsetX - targetOff) < (car.width + other.width) * 0.5 + 8;
      if (inTargetLane) {
        laneFree = false;
        break;
      }
    }

    if (laneFree) {
      car.lane = carLane;
      car.hasChangedLane = false;
      car.changingLane = false;
      car.signalDir = tryDir;
      car.targetLane = targetLane;
      car.signalTimer =
        archetype === 'NERVOSO'
          ? PULSE_CIVILIAN_SIGNAL_NERVOSO_SEC
          : PULSE_CIVILIAN_SIGNAL_DEFAULT_SEC;
      car.laneChangeDuration = 0.85;
      car.laneChangeCooldown = PULSE_CIVILIAN_COOLDOWN_SEC;
      car.pitLungeCooldown = PULSE_CIVILIAN_COOLDOWN_SEC;
      pulseCooldownCarIdBySlot[slot] = car.id;
      pulseCooldownTimerBySlot[slot] = PULSE_CIVILIAN_COOLDOWN_SEC;
      pulseCooldownActiveBySlot[slot] = 1;
      pulseYieldCarIdBySlot[slot] = car.id;
      pulseYieldActiveBySlot[slot] = 1;
      return true;
    }
  }

  // Se todas as faixas adjacentes estiverem ocupadas, reduz 25% da velocidade por 1.2s (com cooldown de 4s).
  const alreadySlowed =
    pulseSlowdownActiveBySlot[slot] === 1 && pulseSlowdownCarIdBySlot[slot] === car.id;
  if (!alreadySlowed) {
    pulseSlowdownOrigSpeedBySlot[slot] = car.speedKmh;
    car.speedKmh = Math.max(40, car.speedKmh * PULSE_CIVILIAN_SPEED_REDUCTION_MULT);
  }
  car.isBraking = true;
  car.pitLungeCooldown = PULSE_CIVILIAN_COOLDOWN_SEC;
  pulseCooldownCarIdBySlot[slot] = car.id;
  pulseCooldownTimerBySlot[slot] = PULSE_CIVILIAN_COOLDOWN_SEC;
  pulseCooldownActiveBySlot[slot] = 1;

  pulseSlowdownCarIdBySlot[slot] = car.id;
  pulseSlowdownTimerBySlot[slot] = PULSE_CIVILIAN_SPEED_REDUCTION_DURATION_SEC;
  pulseSlowdownActiveBySlot[slot] = 1;
  return true;
}

export function triggerCivilianPulseYield(
  allTraffic: readonly TrafficCar[],
  player: Pick<PlayerState, 'x' | 'y'>,
  roadCenter: number,
  roadHalfWidth: number
): number {
  notifyPlayerPulseActivated(PULSE_ACTIVATION_WINDOW_SEC);
  let reactedCount = 0;
  for (let i = 0; i < allTraffic.length; i++) {
    if (
      tryCivilianPulseYieldOnCar(
        allTraffic[i],
        allTraffic,
        player,
        roadCenter,
        roadHalfWidth
      )
    ) {
      reactedCount += 1;
    }
  }
  return reactedCount;
}

export const applyPlayerPulseToCivilianTraffic = triggerCivilianPulseYield;

function tryCivilianSafeLaneChange(
  car: TrafficCar,
  allTraffic: readonly TrafficCar[],
  player: Pick<PlayerState, 'x' | 'y' | 'speedKmh'>,
  roadCenter: number,
  roadHalfWidth: number
): boolean {
  const primaryDir: -1 | 1 = car.lane <= 1 ? 1 : -1;
  const maxOff = getSafeInnerRoadMaxOffset(roadHalfWidth, car.width, 5);
  const wallSlicePx = computeCorridorWallSlicePx(player.speedKmh, car.speedKmh);
  const minGapPx = isCivilianTrafficCar(car)
    ? computeCorridorMinGapPx(player.speedKmh, car.speedKmh)
    : 135;

  for (let di = 0; di < 2; di++) {
    const tryDir: -1 | 1 = di === 0 ? primaryDir : ((-primaryDir) as -1 | 1);
    const targetLane = car.lane + tryDir;
    if (targetLane < 0 || targetLane >= LANE_COUNT) continue;
    if (targetLane === LANE_COUNT - 1 && isRightLaneBlockedByRepairBay(car.y)) continue;
    const targetOff = (targetLane - (LANE_COUNT - 1) / 2) * LANE_WIDTH;
    if (Math.abs(targetOff) > maxOff) continue;

    // Rule 5: civilian must not cut into safeLane while player is within ~1.5 s behind it
    if (isCivilianLaneChangeBlockedByCorridor(car, targetLane, player)) {
      continue;
    }

    let targetCorridorBlocked = false;
    for (let i = 0; i < allTraffic.length; i++) {
      const other = allTraffic[i];
      if (other.id === car.id || other.wrecked) continue;
      const inTargetLane =
        other.lane === targetLane ||
        other.targetLane === targetLane ||
        Math.abs(other.roadOffsetX - targetOff) < (car.width + other.width) * 0.5 + 10;
      if (!inTargetLane) continue;
      const dy = other.y - car.y;
      const civGapBlocked =
        isCivilianTrafficCar(car) && isCivilianTrafficCar(other) && Math.abs(dy) < minGapPx;
      if (civGapBlocked || (dy >= -135 && dy <= 125)) {
        targetCorridorBlocked = true;
        break;
      }
    }
    const playerBlockingTarget =
      Math.abs((player.x - roadCenter) - targetOff) < 42 && Math.abs(player.y - car.y) < 165;

    for (let l = 0; l < LANE_COUNT; l++) {
      corridorSliceLaneMask[l] = 0;
    }
    corridorSliceLaneMask[targetLane] = 1;
    for (let oi = 0; oi < allTraffic.length; oi++) {
      const other = allTraffic[oi];
      if (other.id === car.id || other.wrecked) continue;
      const sliceRange = Math.max(130 + other.height * 0.35, wallSlicePx);
      if (Math.abs(other.y - car.y) > sliceRange) continue;
      corridorSliceLaneMask[Math.max(0, Math.min(LANE_COUNT - 1, other.lane))] = 1;
      if (other.changingLane || other.signalDir !== 0) {
        corridorSliceLaneMask[Math.max(0, Math.min(LANE_COUNT - 1, other.targetLane))] = 1;
      }
    }
    let occupiedCount = 0;
    let adjStreak = 0;
    let createsThreeWide = false;
    for (let l = 0; l < LANE_COUNT; l++) {
      if (corridorSliceLaneMask[l] === 1) {
        occupiedCount += 1;
        adjStreak += 1;
        if (adjStreak > 2) {
          createsThreeWide = true;
        }
      } else {
        adjStreak = 0;
      }
    }
    if (occupiedCount >= LANE_COUNT) {
      createsThreeWide = true;
    }

    if (!targetCorridorBlocked && !playerBlockingTarget && !createsThreeWide) {
      car.hasChangedLane = false;
      car.signalDir = tryDir;
      car.targetLane = targetLane;
      car.signalTimer = 0.7;
      car.laneChangeDuration = 0.85;
      car.laneChangeCooldown = 8 + Math.random() * 7;
      return true;
    }
  }
  return false;
}

export function stepOrganicTrafficAndPoliceAI(
  car: TrafficCar,
  allTraffic: TrafficCar[],
  player: PulseAwarePlayerState,
  roadCenter: number,
  roadHalfWidth: number,
  dt: number,
  pulseJustActivated: boolean | number = false
): void {
  const safeDt = Math.max(0, Math.min(0.05, dt));
  const pulseWindowActive = updatePulseActivationWindow(
    car,
    allTraffic,
    player,
    safeDt,
    pulseJustActivated
  );

  if (lastPulseStepWasNewFrame) {
    stepCivilianCorridorPerFrame(allTraffic, player, roadHalfWidth, safeDt);
  }

  if (car.wrecked || car.pinballLaunched || (car.spinTimer ?? 0) > 0) return;
  if (car.isRoadblockCruiser) {
    enforcePassablePoliceRoadblockLanes(allTraffic, player, roadCenter, roadHalfWidth, car.y);
    return;
  }
  if (car.isStreetRacer && ((car.hp !== undefined && car.hp <= 0) || isRivalOrNemesisDefeated(car))) {
    markRivalOrNemesisDefeated(car, 'ko');
    return;
  }

  const archetype = ensureTrafficCarArchetype(car);

  stepCivilianPulseTimers(car, safeDt);
  if (pulseWindowActive) {
    tryCivilianPulseYieldOnCar(car, allTraffic, player, roadCenter, roadHalfWidth);
  }

  // Enforce fair passing corridor for civilian traffic only (police, roadblocks, rivals & Nemesis excluded)
  if (isCivilianTrafficCar(car)) {
    if (validateCivilianSpawnCorridor(car, allTraffic, player, roadCenter, roadHalfWidth)) {
      return;
    }

    // Rule 5 guard: prevent any non-Pulse civilian lane change from closing safeLane in front of the player
    if (
      !isCivilianPulseYieldLaneChange(car) &&
      (car.signalDir !== 0 || car.changingLane) &&
      car.targetLane === corridorSafeLane
    ) {
      const curLane = roadOffsetToLaneIndex(car.roadOffsetX);
      if (
        curLane !== corridorSafeLane &&
        isCivilianLaneChangeBlockedByCorridor(car, corridorSafeLane, player)
      ) {
        car.signalDir = 0;
        car.signalTimer = 0;
        car.changingLane = false;
        car.targetLane = curLane;
        car.lane = curLane;
      }
    }
  }

  let hasRoadblockAhead = false;
  for (let i = 0; i < allTraffic.length; i++) {
    const other = allTraffic[i];
    if (
      other.id !== car.id &&
      other.isRoadblockCruiser &&
      !other.wrecked &&
      car.y - other.y >= -14 &&
      car.y - other.y <= 240
    ) {
      hasRoadblockAhead = true;
      break;
    }
  }

  // 0. Police Motorcycle Flanker (MOTO_FLANQUEADORA) runs before civilian motorcycle weave
  if (car.kind === 'police' && car.pursuitActive && (archetype === 'MOTO_FLANQUEADORA' || car.isMotorcycle)) {
    const dir = evaluatePoliceArchetypeDirective(car, allTraffic, player, roadCenter, roadHalfWidth);
    const maxOff = getSafeInnerRoadMaxOffset(roadHalfWidth, car.width, 6);
    const targetOff = Math.max(-maxOff, Math.min(maxOff, dir.overrideDesiredOffsetX ?? car.roadOffsetX));
    const flankSteerSpeed = 90 + dir.intensity * 65;
    const deltaToTarget = targetOff - car.roadOffsetX;
    const desiredVx = Math.max(-flankSteerSpeed, Math.min(flankSteerSpeed, deltaToTarget * 5.2));
    const curVx = car.lateralVx ?? 0;
    const smoothedVx = curVx + (desiredVx - curVx) * Math.min(1, safeDt * 9);
    const nextOff = clampToInnerRoad(car.roadOffsetX + smoothedVx * safeDt, roadHalfWidth, car.width, 6);
    let flankBlocked = false;
    for (let i = 0; i < allTraffic.length; i++) {
      const other = allTraffic[i];
      if (
        other.id !== car.id &&
        !other.wrecked &&
        Math.abs(other.y - car.y) < (car.height + other.height) * 0.5 + 8 &&
        Math.abs(other.roadOffsetX - nextOff) < (car.width + other.width) * 0.5 + 5
      ) {
        flankBlocked = true;
        break;
      }
    }
    if (!flankBlocked) {
      car.lateralVx = smoothedVx;
      car.roadOffsetX = nextOff;
    } else {
      car.lateralVx = smoothedVx * 0.2;
      car.roadOffsetX = clampToInnerRoad(car.roadOffsetX, roadHalfWidth, car.width, 6);
    }
    car.x = roadCenter + car.roadOffsetX;
    const desiredSpeed = Math.max(150, Math.min(430, player.speedKmh * dir.speedCapMult));
    if (car.speedKmh < desiredSpeed) {
      car.speedKmh = Math.min(desiredSpeed, car.speedKmh + 190 * safeDt);
    } else {
      car.speedKmh = Math.max(desiredSpeed, car.speedKmh - 160 * safeDt);
    }
    return;
  }

  // 1. Agile Civilian Motorcycles weave smoothly between lanes without stepping into adjacent cars
  if (car.isMotorcycle) {
    if (hasRoadblockAhead || archetype === 'TEIMOSO' || car.changingLane || car.signalDir !== 0) {
      car.roadOffsetX = clampToInnerRoad(car.roadOffsetX, roadHalfWidth, car.width, 6);
      car.x = roadCenter + car.roadOffsetX;
      return;
    }
    const maxOff = getSafeInnerRoadMaxOffset(roadHalfWidth, car.width, 6);
    if (archetype === 'NERVOSO') {
      const latDistToPlayer = Math.abs(player.x - car.x);
      // Só reage quando realmente próximo do jogador no eixo Y (zona de ultrapassagem/disputa)
      const inOvertakeZoneY = car.y >= player.y - 78 && car.y <= player.y + 42;
      if (latDistToPlayer < 1.5 * car.width && inOvertakeZoneY) {
        const awayDir: -1 | 1 = car.x >= player.x ? 1 : -1;
        const targetSwerveVx = awayDir * (82 + (car.archetypeIntensity ?? 0.65) * 108);
        const smoothedVx =
          (car.lateralVx ?? 0) + (targetSwerveVx - (car.lateralVx ?? 0)) * Math.min(1, safeDt * 10);
        const nextOff = clampToInnerRoad(car.roadOffsetX + smoothedVx * safeDt, roadHalfWidth, car.width, 6);
        const curMotoLane = roadOffsetToLaneIndex(car.roadOffsetX);
        const nextMotoLane = roadOffsetToLaneIndex(nextOff);
        let sideOccupied =
          (nextMotoLane === LANE_COUNT - 1 && isRightLaneBlockedByRepairBay(car.y)) ||
          (nextMotoLane !== curMotoLane &&
            isCivilianLaneChangeBlockedByCorridor(car, nextMotoLane, player));
        for (let i = 0; !sideOccupied && i < allTraffic.length; i++) {
          const other = allTraffic[i];
          if (
            other.id !== car.id &&
            !other.wrecked &&
            Math.abs(other.y - car.y) < (car.height + other.height) * 0.5 + 8 &&
            Math.abs(other.roadOffsetX - nextOff) < (car.width + other.width) * 0.5 + 5
          ) {
            sideOccupied = true;
            break;
          }
        }
        if (!sideOccupied) {
          car.lateralVx = smoothedVx;
          car.roadOffsetX = nextOff;
          car.x = roadCenter + car.roadOffsetX;
        }
        return;
      }
    }
    car.motoWeaveTimer = (car.motoWeaveTimer ?? 1.25) - safeDt;
    if (car.motoWeaveTimer <= 0) {
      car.motoWeaveTimer = 1.25 + Math.random() * 1.1;
      car.motoWeaveDir = (car.motoWeaveDir ?? 1) === 1 ? -1 : 1;
      if (car.roadOffsetX > Math.max(0, maxOff - 10)) car.motoWeaveDir = -1;
      if (car.roadOffsetX < -Math.max(0, maxOff - 10)) car.motoWeaveDir = 1;
    }
    const weaveDir = car.motoWeaveDir ?? 1;
    const targetMotoVx = weaveDir * 36;
    const smoothMotoVx =
      (car.lateralVx ?? 0) + (targetMotoVx - (car.lateralVx ?? 0)) * (1 - Math.exp(-9 * safeDt));
    const nextOff = clampToInnerRoad(car.roadOffsetX + smoothMotoVx * safeDt, roadHalfWidth, car.width, 6);
    const curWeaveLane = roadOffsetToLaneIndex(car.roadOffsetX);
    const nextWeaveLane = roadOffsetToLaneIndex(nextOff);
    let sideBlocked =
      (nextWeaveLane === LANE_COUNT - 1 && isRightLaneBlockedByRepairBay(car.y)) ||
      (nextWeaveLane !== curWeaveLane &&
        isCivilianLaneChangeBlockedByCorridor(car, nextWeaveLane, player));
    let motoAhead: TrafficCar | null = null;
    for (let i = 0; i < allTraffic.length; i++) {
      const other = allTraffic[i];
      if (other.id === car.id || other.wrecked) continue;
      if (
        !sideBlocked &&
        Math.abs(other.y - car.y) < (car.height + other.height) * 0.5 + 8 &&
        Math.abs(other.roadOffsetX - nextOff) < (car.width + other.width) * 0.5 + 5
      ) {
        sideBlocked = true;
      }
      if (
        !motoAhead &&
        Math.abs(other.roadOffsetX - car.roadOffsetX) < (car.width + other.width) * 0.55 &&
        car.y - other.y > (car.height + other.height) * 0.4 &&
        car.y - other.y < (car.height + other.height) * 0.5 + 48
      ) {
        motoAhead = other;
      }
    }
    if (motoAhead && car.speedKmh > motoAhead.speedKmh) {
      car.speedKmh = Math.max(Math.max(45, motoAhead.speedKmh - 4), car.speedKmh - 140 * safeDt);
      car.isBraking = true;
    }
    if (sideBlocked) {
      car.motoWeaveDir = weaveDir === 1 ? -1 : 1;
      car.motoWeaveTimer = 1.25 + Math.random() * 0.7;
      car.lateralVx = smoothMotoVx * 0.25;
    } else {
      car.lateralVx = smoothMotoVx;
      car.roadOffsetX = nextOff;
      car.x = roadCenter + car.roadOffsetX;
    }
    return;
  }

  // 2. Specialized 1★-4★ Combative Police Tactics (governed by PATRULHA / INTERCEPTADORA archetypes)
  if (car.kind === 'police' && car.pursuitActive) {
    const tier = car.policeTier ?? 1;
    const maxOff = getSafeInnerRoadMaxOffset(roadHalfWidth, car.width, 5);
    const dx = player.x - car.x;
    const directive = evaluatePoliceArchetypeDirective(car, allTraffic, player, roadCenter, roadHalfWidth);
    const latBlend = 1 - Math.exp(-10.5 * safeDt);

    if (directive.archetype === 'INTERCEPTADORA') {
      // INTERCEPTADORA: busca sempre ficar à frente no eixo Y, nunca lado a lado
      const targetOff =
        car.y > player.y - 54
          ? (directive.overrideDesiredOffsetX ?? car.roadOffsetX)
          : Math.max(-maxOff, Math.min(maxOff, player.x - roadCenter));
      if (car.y > player.y - 54) {
        car.interceptorPhase = 'chase';
        car.speedKmh = Math.min(player.speedKmh + INTERCEPTOR_SPEED_BONUS_KMH, 425);
      } else {
        car.interceptorPhase = 'cutoff';
        car.speedKmh = Math.max(player.speedKmh - 10, 220);
      }
      const err = targetOff - car.roadOffsetX;
      const desiredVx =
        Math.abs(err) <= 3.5
          ? 0
          : Math.max(-115, Math.min(115, (err - Math.sign(err) * 3) * 4.5));
      const nextVx = (car.lateralVx ?? 0) + (desiredVx - (car.lateralVx ?? 0)) * latBlend;
      car.lateralVx = Math.abs(err) <= 3.5 && Math.abs(nextVx) < 3 ? 0 : nextVx;
      car.roadOffsetX = Math.max(-maxOff, Math.min(maxOff, car.roadOffsetX + car.lateralVx * safeDt));
      car.x = roadCenter + car.roadOffsetX;
      return;
    }

    if (tier === 4 && directive.canEngagePlayer) {
      // 4★ Armored SWAT Truck: pulls alongside and presses player toward nearest guardrail
      if (!car.swatSide) {
        car.swatSide = car.x <= player.x ? -1 : 1;
      }
      const pinDirection = car.swatSide === -1 ? 1 : -1;
      const targetY = player.y - 4;
      if (car.y < targetY - 12) {
        car.speedKmh = Math.max(160, player.speedKmh - 26);
      } else if (car.y > targetY + 12) {
        car.speedKmh = Math.min(410, player.speedKmh + 28);
      } else {
        car.speedKmh = player.speedKmh;
      }
      const desiredOff = Math.max(
        -maxOff,
        Math.min(maxOff, player.x - roadCenter - pinDirection * 24)
      );
      const err = desiredOff - car.roadOffsetX;
      const desiredVx =
        Math.abs(err) <= 3.5
          ? 0
          : Math.max(-84, Math.min(84, (err - Math.sign(err) * 3) * 4.2));
      const nextVx = (car.lateralVx ?? 0) + (desiredVx - (car.lateralVx ?? 0)) * latBlend;
      car.lateralVx = Math.abs(err) <= 3.5 && Math.abs(nextVx) < 3 ? 0 : nextVx;
      car.roadOffsetX = Math.max(-maxOff, Math.min(maxOff, car.roadOffsetX + car.lateralVx * safeDt));
      car.x = roadCenter + car.roadOffsetX;
      return;
    }

    // PATRULHA: só avança para o combate se outra viatura estiver em < 300px; senão mantém distância segura
    if (!directive.canEngagePlayer) {
      const safeOff = directive.overrideDesiredOffsetX ?? car.roadOffsetX;
      const err = safeOff - car.roadOffsetX;
      const desiredVx =
        Math.abs(err) <= 3.5
          ? 0
          : Math.max(-72, Math.min(72, (err - Math.sign(err) * 3) * 4.0));
      const nextVx = (car.lateralVx ?? 0) + (desiredVx - (car.lateralVx ?? 0)) * latBlend;
      car.lateralVx = Math.abs(err) <= 3.5 && Math.abs(nextVx) < 3 ? 0 : nextVx;
      car.roadOffsetX = Math.max(-maxOff, Math.min(maxOff, car.roadOffsetX + car.lateralVx * safeDt));
      car.x = roadCenter + car.roadOffsetX;
      return;
    }

    car.pitLungeCooldown = Math.max(0, (car.pitLungeCooldown ?? 1.4) - dt);
    if (Math.abs(car.y - player.y) < 34 && Math.abs(dx) < 62 && car.pitLungeCooldown <= 0) {
      car.pitLungeCooldown = 2.1;
      const lungeDir = dx >= 0 ? 1 : -1;
      car.lateralVx = lungeDir * (105 + directive.intensity * 35);
    }
    return;
  }

  // 3. Civilian & Street Racer Traffic Intelligence
  if (car.kind === 'yellow' || car.kind === 'blue' || car.kind === 'truck') {
    const isHeavy = Boolean(car.kind === 'truck' || car.isArticulatedBus || car.isTanker);
    const intensity = clampArchetypeUnit(car.archetypeIntensity ?? 0.65);

    if (car.isStreetRacer) {
      stepRacerWallSlamCooldown(car, safeDt);
      car.laneChangeCooldown = Math.max(0, (car.laneChangeCooldown ?? 0) - safeDt);
      const srState = resolveEffectiveRivalArchetype(car, safeDt);
      const srSafeMaxOff = getRacerSafeRoadMaxOffset(roadHalfWidth, car.width);

      // Rule 2: Street racers mantêm >= 1 largura de carro do muro e corrigem para dentro quando < 40px
      if ((car.shovedByPlayerTimer ?? 0) <= 0) {
        const distToWall = roadHalfWidth - car.width * 0.5 - Math.abs(car.roadOffsetX);
        if (distToWall < RACER_GUARDRAIL_AVOID_PX) {
          const inwardSign = car.roadOffsetX >= 0 ? -1 : 1;
          const inwardTarget = Math.max(
            0,
            Math.min(srSafeMaxOff, roadHalfWidth - car.width * 0.5 - RACER_GUARDRAIL_AVOID_PX)
          );
          const signedInward = -inwardSign * inwardTarget;
          if (car.changingLane || car.signalDir !== 0) {
            const targetOff = laneIndexToRoadOffset(car.targetLane);
            if (Math.abs(targetOff) > Math.abs(car.roadOffsetX)) {
              car.changingLane = false;
              car.signalDir = 0;
              car.signalTimer = 0;
            }
          }
          const pullSpeed = (95 + (RACER_GUARDRAIL_AVOID_PX - distToWall) * 2.5) * safeDt;
          const delta = signedInward - car.roadOffsetX;
          if (Math.abs(delta) <= pullSpeed) {
            car.roadOffsetX = signedInward;
          } else {
            car.roadOffsetX += Math.sign(delta) * pullSpeed;
          }
          if ((car.lateralVx ?? 0) * -inwardSign > 0) {
            car.lateralVx = inwardSign * 65;
          }
          car.x = roadCenter + car.roadOffsetX;
          car.lane = roadOffsetToLaneIndex(car.roadOffsetX);
          if (!car.changingLane) {
            car.targetLane = car.lane;
          }
        }
      }

      if (
        srState.effectiveMode === 'AGRESSIVO' &&
        !car.changingLane &&
        car.signalDir === 0 &&
        (car.laneChangeCooldown ?? 0) <= 0
      ) {
        const dyToPlayer = car.y - player.y;
        const playerOvertaking = dyToPlayer >= -170 && dyToPlayer <= 18;
        if (playerOvertaking) {
          const playerLane = roadOffsetToLaneIndex(player.x - roadCenter);
          const carLane = Math.max(
            0,
            Math.min(LANE_COUNT - 1, car.lane ?? roadOffsetToLaneIndex(car.roadOffsetX))
          );
          if (playerLane !== carLane) {
            const stepDir: -1 | 1 = playerLane > carLane ? 1 : -1;
            const targetLane = carLane + stepDir;
            const targetOff = laneIndexToRoadOffset(targetLane);
            if (targetLane >= 0 && targetLane < LANE_COUNT && Math.abs(targetOff) <= srSafeMaxOff) {
              let laneClear = true;
              for (let i = 0; i < allTraffic.length; i++) {
                const other = allTraffic[i];
                if (other.id === car.id || other.wrecked) continue;
                if (
                  Math.abs(other.y - car.y) < (car.height + other.height) * 0.5 + 24 &&
                  (other.lane === targetLane ||
                    Math.abs(other.roadOffsetX - targetOff) < (car.width + other.width) * 0.5 + 8)
                ) {
                  laneClear = false;
                  break;
                }
              }
              if (laneClear) {
                car.lane = carLane;
                car.hasChangedLane = false;
                car.changingLane = false;
                car.signalDir = stepDir;
                car.targetLane = targetLane;
                car.signalTimer = 0.25;
                car.laneChangeDuration = 0.85;
                car.laneChangeCooldown = RIVAL_AGGRESSIVE_LANE_COOLDOWN_SEC;
              }
            }
          }
        }
      }
      // Pilotagem de curvas para street racers (freada de curva, apex interno, saída aberta e boost de saída)
      const srDuel = getOrInitRivalSustainedDuelState(car);
      if (!car.baseSpeedKmh || car.baseSpeedKmh <= 0) {
        car.baseSpeedKmh = car.speedKmh;
      }
      const srCruiseKmh = car.baseSpeedKmh;
      const srSpeedMps = Math.max(15, (car.speedKmh / 3.6) * DISTANCE_METERS_PER_KMH_FACTOR);
      evaluateRivalCornering(srDuel, srState, car.y, player.y, srSpeedMps, roadHalfWidth, safeDt);

      const srSpeedCapKmh = srCruiseKmh * (1 + RIVAL_EXIT_BOOST_FRAC);
      const srDesiredSpeedKmh = Math.max(
        srCruiseKmh * (1 - RIVAL_CURVE_BRAKE_FRAC - RIVAL_CORNER_OVERCOOK_SPEED_LOSS_FRAC),
        Math.min(srSpeedCapKmh, srCruiseKmh * srDuel.cornerSpeedMult)
      );
      const srSpeedBlend = Math.min(1, safeDt * (srDuel.cornerBraking ? 4.5 : 3.2));
      car.speedKmh += (srDesiredSpeedKmh - car.speedKmh) * srSpeedBlend;
      car.isBraking = srDuel.cornerBraking;

      if (
        (car.shovedByPlayerTimer ?? 0) <= 0 &&
        !car.changingLane &&
        car.signalDir === 0 &&
        srDuel.cornerActiveLateral
      ) {
        const srDistToWall = roadHalfWidth - car.width * 0.5 - Math.abs(car.roadOffsetX);
        if (srDistToWall >= RACER_GUARDRAIL_AVOID_PX) {
          const safeApexTarget = applyRacerGuardrailInwardTarget(
            car.roadOffsetX,
            Math.max(-srSafeMaxOff, Math.min(srSafeMaxOff, srDuel.cornerApexOffsetX)),
            roadHalfWidth,
            car.width
          );
          const apexDelta = safeApexTarget - car.roadOffsetX;
          if (Math.abs(apexDelta) > 1.0) {
            const maxStep = (90 + intensity * 45) * safeDt;
            const stepOffset =
              Math.abs(apexDelta) <= maxStep ? apexDelta : Math.sign(apexDelta) * maxStep;
            const candidateOff = clampRacerToSafeRoad(
              car.roadOffsetX + stepOffset,
              roadHalfWidth,
              car.width
            );
            let apexClear = true;
            const playerOffX = player.x - roadCenter;
            if (
              Math.abs(player.y - car.y) < (car.height + 52) * 0.5 + 14 &&
              Math.abs(playerOffX - candidateOff) < (car.width + 30) * 0.5 + 10
            ) {
              apexClear = false;
            }
            if (apexClear) {
              for (let i = 0; i < allTraffic.length; i++) {
                const other = allTraffic[i];
                if (other.id === car.id || other.wrecked) continue;
                if (
                  Math.abs(other.y - car.y) < (car.height + other.height) * 0.5 + 18 &&
                  Math.abs(other.roadOffsetX - candidateOff) < (car.width + other.width) * 0.5 + 8
                ) {
                  apexClear = false;
                  break;
                }
              }
            }
            if (apexClear) {
              const appliedDelta = candidateOff - car.roadOffsetX;
              car.roadOffsetX = candidateOff;
              car.lateralVx = safeDt > 0 ? appliedDelta / safeDt : 0;
              car.x = roadCenter + car.roadOffsetX;
              car.lane = roadOffsetToLaneIndex(car.roadOffsetX);
              car.targetLane = car.lane;
            }
          }
        }
      }

      // Rule 1: Limita heading/tiltAngle do street racer vivo a ±0.22 rad com retorno suave a 0
      stabilizeAliveRivalHeading(car as unknown as RivalHeadingCarrier, car.lateralVx ?? 0, safeDt);
    }

    if (archetype === 'TEIMOSO' || (isHeavy && (car.pitLungeCooldown ?? 0) <= 0)) {
      // TEIMOSO (e veículos pesados fora de reação ao Pulso): ignora mudança espontânea de faixa
      car.changingLane = false;
      car.signalDir = 0;
      car.signalTimer = 0;
      car.targetLane = car.lane;
      car.hasChangedLane = true;
      if (isHeavy) {
        car.heavyOvertakeEligible = false;
      }
    }

    let hazardAhead = false;
    let closestAhead: TrafficCar | null = null;
    let closestAheadDist = Infinity;
    for (let i = 0; i < allTraffic.length; i++) {
      const other = allTraffic[i];
      if (other.id === car.id) continue;
      const sameCorridor = Math.abs(other.roadOffsetX - car.roadOffsetX) < (car.width + other.width) * 0.54;
      const aheadDist = car.y - other.y;
      const minClearAhead = (car.height + other.height) * 0.5 + 84;
      if (
        sameCorridor &&
        aheadDist > (car.height + other.height) * 0.36 &&
        aheadDist < minClearAhead &&
        aheadDist < closestAheadDist
      ) {
        closestAheadDist = aheadDist;
        closestAhead = other;
      }
    }

    if (closestAhead) {
      const gapAfterBumpers = closestAheadDist - (car.height + closestAhead.height) * 0.5;
      const isStoppedObstacle = Boolean(closestAhead.isRoadblockCruiser) || closestAhead.speedKmh <= 5;
      if (
        closestAhead.wrecked ||
        closestAhead.pinballLaunched ||
        isStoppedObstacle ||
        closestAhead.speedKmh < car.speedKmh - 2 ||
        gapAfterBumpers < 36
      ) {
        hazardAhead = true;
        const desiredFollowSpeed = isStoppedObstacle
          ? 0
          : Math.max(52, closestAhead.speedKmh - (gapAfterBumpers < 30 ? 8 : 2));
        const decel = isStoppedObstacle || gapAfterBumpers < 24 ? 250 : 120;
        if (car.speedKmh > desiredFollowSpeed) {
          car.speedKmh = Math.max(desiredFollowSpeed, car.speedKmh - decel * dt);
          car.isBraking = true;
        }
        if (!isStoppedObstacle && gapAfterBumpers < 14) {
          car.speedKmh = Math.min(car.speedKmh, Math.max(40, closestAhead.speedKmh));
        }
      }
    }

    // Gently break side-by-side pacing between vehicles in adjacent lanes so they don't form a moving wall
    if (!hazardAhead && !closestAhead) {
      for (let i = 0; i < allTraffic.length; i++) {
        const other = allTraffic[i];
        if (other.id === car.id || other.wrecked || other.kind === 'police') continue;
        if (Math.abs(other.lane - car.lane) !== 1) continue;
        if (Math.abs(other.roadOffsetX - car.roadOffsetX) < (car.width + other.width) * 0.52) continue;
        if (Math.abs(other.y - car.y) > (car.height + other.height) * 0.5 + 42) continue;
        if (Math.abs(other.speedKmh - car.speedKmh) < 9) {
          const minFloor = isHeavy ? 72 : 88;
          const maxCeil = isHeavy ? 130 : 188;
          if (car.lane < other.lane) {
            car.speedKmh = Math.min(maxCeil, Math.min(other.speedKmh + 14, car.speedKmh + 16 * dt));
          } else {
            car.speedKmh = Math.max(minFloor, Math.max(other.speedKmh - 14, car.speedKmh - 16 * dt));
          }
          break;
        }
      }
    }

    // TEIMOSO nunca muda de faixa nem reage lateralmente ao jogador
    if (archetype === 'TEIMOSO') {
      return;
    }

    // NERVOSO: só desvia quando o jogador está realmente próximo no eixo Y (zona de ultrapassagem/disputa)
    if (
      archetype === 'NERVOSO' &&
      !isHeavy &&
      !car.changingLane &&
      car.signalDir === 0 &&
      (car.shovedByPlayerTimer ?? 0) <= 0
    ) {
      const lateralDistToPlayer = Math.abs(player.x - car.x);
      const inOvertakeZoneY = car.y >= player.y - 78 && car.y <= player.y + 42;
      if (lateralDistToPlayer < 1.5 * car.width && inOvertakeZoneY && lateralDistToPlayer > 2.5) {
        const awayDir: -1 | 1 = car.x >= player.x ? 1 : -1;
        const targetSwerveVx = awayDir * (74 + intensity * 116);
        const smoothedVx =
          (car.lateralVx ?? 0) + (targetSwerveVx - (car.lateralVx ?? 0)) * (1 - Math.exp(-9.5 * safeDt));
        const candOff = clampToInnerRoad(
          car.roadOffsetX + smoothedVx * safeDt,
          roadHalfWidth,
          car.width,
          5
        );
        const curNervosoLane = roadOffsetToLaneIndex(car.roadOffsetX);
        const candNervosoLane = roadOffsetToLaneIndex(candOff);
        let sideOccupied =
          (candNervosoLane === LANE_COUNT - 1 && isRightLaneBlockedByRepairBay(car.y)) ||
          (candNervosoLane !== curNervosoLane &&
            isCivilianLaneChangeBlockedByCorridor(car, candNervosoLane, player));
        for (let i = 0; !sideOccupied && i < allTraffic.length; i++) {
          const other = allTraffic[i];
          if (
            other.id !== car.id &&
            !other.wrecked &&
            Math.abs(other.y - car.y) < (car.height + other.height) * 0.5 + 10 &&
            Math.abs(other.roadOffsetX - candOff) < (car.width + other.width) * 0.5 + 4
          ) {
            sideOccupied = true;
            break;
          }
        }
        if (!sideOccupied) {
          car.changingLane = false;
          car.signalDir = 0;
          car.lateralVx = smoothedVx;
          car.roadOffsetX = candOff;
          car.x = roadCenter + car.roadOffsetX;
          car.lane = Math.max(
            0,
            Math.min(LANE_COUNT - 1, Math.floor((car.roadOffsetX + (LANE_COUNT * LANE_WIDTH) * 0.5) / LANE_WIDTH))
          );
          car.targetLane = car.lane;
        }
        return;
      } else if ((car.lateralVx ?? 0) !== 0) {
        car.lateralVx = (car.lateralVx ?? 0) * Math.exp(-10 * safeDt);
        if (Math.abs(car.lateralVx) < 1.5) car.lateralVx = 0;
      }
    }

    // Garante que qualquer veículo civil em mudança de faixa respeite estritamente as bordas internas da pista
    car.roadOffsetX = clampToInnerRoad(car.roadOffsetX, roadHalfWidth, car.width, 5);
    car.x = roadCenter + car.roadOffsetX;

    // SURPRESA: muda de faixa em intervalo fixo (8s-12s sorteado no spawn), sempre checando espaço antes
    if (archetype === 'SURPRESA' && !isHeavy && !hasRoadblockAhead) {
      car.archetypeTimer = (car.archetypeTimer ?? 10) - safeDt;
      if (car.archetypeTimer <= 0) {
        car.archetypeTimer = 8 + Math.random() * 4;
        if (!car.changingLane && car.signalDir === 0 && (car.laneChangeCooldown ?? 0) <= 0) {
          if (!tryCivilianSafeLaneChange(car, allTraffic, player, roadCenter, roadHalfWidth)) {
            car.laneChangeCooldown = 1.5;
          }
        }
      }
      return;
    }

    // NERVOSO em tráfego calmo: mantém chance esporádica baixa de mudança de faixa segura com cooldown mínimo
    if (
      !isHeavy &&
      !hasRoadblockAhead &&
      !car.changingLane &&
      car.signalDir === 0 &&
      (car.laneChangeCooldown ?? 8) <= 0
    ) {
      const triggerChance = (hazardAhead ? 0.45 : 0.08) * dt;
      if (Math.random() < triggerChance) {
        if (!tryCivilianSafeLaneChange(car, allTraffic, player, roadCenter, roadHalfWidth)) {
          car.laneChangeCooldown = 1.5;
        }
      }
    }
  }
}

// ==================== NPC (KAITO & RIVALS) ANTI-CLIPPING SEPARATION ====================

export interface NpcCivilianSeparationParams {
  roadOffsetX: number;
  targetRoadOffsetX: number;
  y: number;
  width: number;
  height: number;
  speed: number;
  lateralVx: number;
  roadHalfWidth: number;
  traffic: readonly TrafficCar[];
  dt: number;
  speedUnitFromKmh?: number;
  otherRivals?: readonly KaitoSpawnObstacle[];
}

export interface NpcCivilianSeparationResult {
  roadOffsetX: number;
  targetRoadOffsetX: number;
  lateralVx: number;
  speed: number;
  separated: boolean;
  blockedAhead: boolean;
  heading: number;
  tiltAngle: number;
}

const sharedSeparationObstacles: KaitoSpawnObstacle[] = [];
const sharedSeparationObstaclePool: KaitoSpawnObstacle[] = [];
const sharedSeparationEscapeCandidates = new Float64Array(7);

const sharedNpcCivilianSeparationResult: NpcCivilianSeparationResult = {
  roadOffsetX: 0,
  targetRoadOffsetX: 0,
  lateralVx: 0,
  speed: 0,
  separated: false,
  blockedAhead: false,
  heading: 0,
  tiltAngle: 0,
};

function acquireSeparationObstacleSlot(
  poolIndex: number,
  roadOffsetX: number,
  y: number,
  width: number,
  height: number,
  speedKmh: number | undefined
): KaitoSpawnObstacle {
  let slot = sharedSeparationObstaclePool[poolIndex];
  if (!slot) {
    slot = {
      roadOffsetX,
      y,
      width,
      height,
      speedKmh,
    };
    sharedSeparationObstaclePool[poolIndex] = slot;
  } else {
    slot.roadOffsetX = roadOffsetX;
    slot.y = y;
    slot.width = width;
    slot.height = height;
    slot.speedKmh = speedKmh;
  }
  return slot;
}

function isSeparationLaneClear(
  obstacles: readonly KaitoSpawnObstacle[],
  entityY: number,
  entityWidth: number,
  entityHeight: number,
  candOff: number,
  aheadRangeY: number,
  behindRangeY: number
): boolean {
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    const obsW = obs.width ?? 26;
    const obsH = obs.height ?? 48;
    const aheadDy = entityY - obs.y;
    if (aheadDy < -behindRangeY || aheadDy > aheadRangeY + (entityHeight + obsH) * 0.5) {
      continue;
    }
    const minLatGap = (entityWidth + obsW) * 0.5 + 8;
    if (Math.abs(obs.roadOffsetX - candOff) < minLatGap) {
      return false;
    }
  }
  return true;
}

function fillNpcCivilianSeparationResult(
  roadOffsetX: number,
  targetRoadOffsetX: number,
  lateralVx: number,
  speed: number,
  separated: boolean,
  blockedAhead: boolean
): NpcCivilianSeparationResult {
  const clampedHeading = clampRivalHeadingRad((lateralVx / 190) * RIVAL_MAX_HEADING_RAD);
  sharedNpcCivilianSeparationResult.roadOffsetX = roadOffsetX;
  sharedNpcCivilianSeparationResult.targetRoadOffsetX = targetRoadOffsetX;
  sharedNpcCivilianSeparationResult.lateralVx = lateralVx;
  sharedNpcCivilianSeparationResult.speed = speed;
  sharedNpcCivilianSeparationResult.separated = separated;
  sharedNpcCivilianSeparationResult.blockedAhead = blockedAhead;
  sharedNpcCivilianSeparationResult.heading = clampedHeading;
  sharedNpcCivilianSeparationResult.tiltAngle = clampedHeading;
  return sharedNpcCivilianSeparationResult;
}

/**
 * Resolves physical separation and active lane-dodge for Kaito and rivals against
 * civilian traffic (and other active rivals) so they never clip through or overlap
 * inside other vehicles during a race.
 */
export function resolveNpcCivilianSeparation(
  params: NpcCivilianSeparationParams,
): NpcCivilianSeparationResult {
  const safeDt = Math.max(0.001, Math.min(0.05, params.dt));
  const speedScale = params.speedUnitFromKmh ?? 1;
  const maxOff = getRacerSafeRoadMaxOffset(params.roadHalfWidth, params.width);

  let roadOffsetX = Math.max(-maxOff, Math.min(maxOff, params.roadOffsetX));
  let targetRoadOffsetX = applyRacerGuardrailInwardTarget(
    roadOffsetX,
    params.targetRoadOffsetX,
    params.roadHalfWidth,
    params.width
  );
  let lateralVx = params.lateralVx;
  let speed = params.speed;
  let separated = false;
  let blockedAhead = false;

  sharedSeparationObstacles.length = 0;
  let poolIdx = 0;
  for (let i = 0; i < params.traffic.length; i++) {
    const car = params.traffic[i];
    if (car.wrecked) continue;
    if (Math.abs(car.y - params.y) > 155) continue;
    sharedSeparationObstacles.push(
      acquireSeparationObstacleSlot(
        poolIdx++,
        car.roadOffsetX,
        car.y,
        car.width || 26,
        car.height || 48,
        car.speedKmh
      )
    );
  }
  if (params.otherRivals) {
    for (let i = 0; i < params.otherRivals.length; i++) {
      const rivalObs = params.otherRivals[i];
      if (Math.abs(rivalObs.y - params.y) > 155) continue;
      sharedSeparationObstacles.push(rivalObs);
    }
  }

  if (sharedSeparationObstacles.length === 0) {
    return fillNpcCivilianSeparationResult(
      roadOffsetX,
      targetRoadOffsetX,
      lateralVx,
      speed,
      false,
      false
    );
  }

  // 1) Look-ahead corridor check: steer early into a free lane if a civilian/rival is ahead
  let closestBlocker: KaitoSpawnObstacle | null = null;
  let closestBlockerGapY = Infinity;
  for (let i = 0; i < sharedSeparationObstacles.length; i++) {
    const obs = sharedSeparationObstacles[i];
    const obsW = obs.width ?? 26;
    const obsH = obs.height ?? 48;
    const aheadDy = params.y - obs.y;
    const bumperGapY = aheadDy - (params.height + obsH) * 0.5;
    if (aheadDy > -10 && bumperGapY < 92) {
      const minLat = (params.width + obsW) * 0.5 + 7;
      if (Math.abs(obs.roadOffsetX - roadOffsetX) < minLat && bumperGapY < closestBlockerGapY) {
        closestBlockerGapY = bumperGapY;
        closestBlocker = obs;
      }
    }
  }

  if (closestBlocker) {
    blockedAhead = true;
    const blockerW = closestBlocker.width ?? 26;
    const dodgeOffset = (params.width + blockerW) * 0.5 + 14;
    sharedSeparationEscapeCandidates[0] = closestBlocker.roadOffsetX - dodgeOffset;
    sharedSeparationEscapeCandidates[1] = closestBlocker.roadOffsetX + dodgeOffset;
    sharedSeparationEscapeCandidates[2] = -LANE_WIDTH;
    sharedSeparationEscapeCandidates[3] = -LANE_WIDTH * 0.5;
    sharedSeparationEscapeCandidates[4] = 0;
    sharedSeparationEscapeCandidates[5] = LANE_WIDTH * 0.5;
    sharedSeparationEscapeCandidates[6] = LANE_WIDTH;

    let bestEscapeOff: number | null = null;
    let bestEscapeCost = Infinity;
    for (let i = 0; i < 7; i++) {
      const cand = Math.max(-maxOff, Math.min(maxOff, sharedSeparationEscapeCandidates[i]));
      if (Math.abs(cand - closestBlocker.roadOffsetX) < (params.width + blockerW) * 0.5 + 6) {
        continue;
      }
      if (
        !isSeparationLaneClear(
          sharedSeparationObstacles,
          params.y,
          params.width,
          params.height,
          cand,
          95,
          36
        )
      ) {
        continue;
      }
      const cost = Math.abs(cand - roadOffsetX) + Math.abs(cand - targetRoadOffsetX) * 0.25;
      if (cost < bestEscapeCost) {
        bestEscapeCost = cost;
        bestEscapeOff = cand;
      }
    }

    if (bestEscapeOff !== null) {
      targetRoadOffsetX = bestEscapeOff;
      const dir = bestEscapeOff >= roadOffsetX ? 1 : -1;
      const urgency = closestBlockerGapY < 32 ? 195 : 135;
      const desiredVx = dir * urgency;
      lateralVx += (desiredVx - lateralVx) * Math.min(1, safeDt * 12);
      roadOffsetX = Math.max(-maxOff, Math.min(maxOff, roadOffsetX + lateralVx * safeDt));
    } else if (closestBlockerGapY < 48) {
      // Temporarily boxed in across all lanes: ease speed smoothly to match obstacle ahead
      const obsSpeedInUnit =
        closestBlocker.speedKmh !== undefined
          ? closestBlocker.speedKmh * speedScale
          : speed * 0.92;
      const safeFollowSpeed = Math.max(40 * speedScale, obsSpeedInUnit * 0.98);
      if (speed > safeFollowSpeed) {
        const decel = (closestBlockerGapY < 18 ? 220 : 120) * speedScale;
        speed = Math.max(safeFollowSpeed, speed - decel * safeDt);
      }
    }
  }

  // 2) Direct physical AABB depenetration so entities never overlap/clip inside each other
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < sharedSeparationObstacles.length; i++) {
      const obs = sharedSeparationObstacles[i];
      const obsW = obs.width ?? 26;
      const obsH = obs.height ?? 48;
      const minY = (params.height + obsH) * 0.5 + 3;
      const dy = Math.abs(params.y - obs.y);
      if (dy >= minY) continue;

      const minX = (params.width + obsW) * 0.5 + 4;
      const dx = roadOffsetX - obs.roadOffsetX;
      const absDx = Math.abs(dx);
      if (absDx >= minX) continue;

      separated = true;
      const roomRight = maxOff - obs.roadOffsetX;
      const roomLeft = obs.roadOffsetX + maxOff;
      let pushDir: -1 | 1;
      if (absDx > 2) {
        pushDir = dx >= 0 ? 1 : -1;
        if (pushDir === 1 && roomRight < minX && roomLeft >= minX) {
          pushDir = -1;
        } else if (pushDir === -1 && roomLeft < minX && roomRight >= minX) {
          pushDir = 1;
        }
      } else {
        pushDir = roomRight >= roomLeft ? 1 : -1;
      }

      const desiredOff = Math.max(-maxOff, Math.min(maxOff, obs.roadOffsetX + pushDir * minX));
      // Resolve penetration smoothly unless severely overlapped so sandwiched vehicles never bounce
      const deltaSep = desiredOff - roadOffsetX;
      const maxDepenStep = Math.max(2.5, 220 * safeDt);
      if (Math.abs(deltaSep) <= maxDepenStep) {
        roadOffsetX = desiredOff;
      } else {
        roadOffsetX += Math.sign(deltaSep) * maxDepenStep;
      }
      targetRoadOffsetX = Math.max(
        -maxOff,
        Math.min(maxOff, obs.roadOffsetX + pushDir * (minX + 10))
      );
      const targetPushVx = pushDir * Math.max(Math.abs(lateralVx), 105);
      lateralVx += (targetPushVx - lateralVx) * (1 - Math.exp(-14 * safeDt));

      // If pinned against the road edge and obstacle is ahead, cap speed to prevent longitudinal pass-through
      if (Math.abs(roadOffsetX - obs.roadOffsetX) < minX - 1 && obs.y <= params.y) {
        const obsSpeedInUnit =
          obs.speedKmh !== undefined ? obs.speedKmh * speedScale : speed * 0.9;
        speed = Math.min(speed, Math.max(40 * speedScale, obsSpeedInUnit));
      }
    }
  }

  return fillNpcCivilianSeparationResult(
    roadOffsetX,
    targetRoadOffsetX,
    lateralVx,
    speed,
    separated,
    blockedAhead
  );
}
