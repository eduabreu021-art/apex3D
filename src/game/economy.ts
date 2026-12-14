import { ALL_CARS, CarMeta, CarPhysicsProfile, CarStats } from './stages';
import { loadCareerStats, StorageLike } from './stats';
import { StageConfig } from './tracks';
import {
  ActiveSetBonus,
  CAMPAIGN_UNLOCK_STORAGE_KEY,
  CAREER_STATS_STORAGE_KEY,
  CampaignActId,
  CarId,
  ECONOMY_STORAGE_KEY,
  EconomyState,
  EquippedPartItem,
  GameMode,
  HIGH_SCORE_STORAGE_KEY,
  PartFamily,
  PartId,
  PartLevel,
  PartSlot,
  RaceTelemetry,
  RewardBreakdown,
  STAGE_RECORDS_STORAGE_KEY,
  TAKEDOWN_UNLOCK_STORAGE_KEY,
  UNLOCKS_STORAGE_KEY,
  WantedLevel,
} from './types';
import { loadUnlockState } from './unlocks';

export const MAX_PART_LEVEL: PartLevel = 3;

export interface PartSlotMeta {
  slot: PartSlot;
  label: string;
  shortLabel: string;
  description: string;
}

export interface PartFamilyMeta {
  family: PartFamily;
  name: string;
  shortName: string;
  badge: string;
  focusText: string;
  setBonus2Label: string;
  setBonus2Desc: string;
  setBonus4Label: string;
  setBonus4Desc: string;
}

export interface PartUpgradeCost {
  credits: number;
  scrap: number;
}

export interface PartAttributeModifiers {
  topSpeedDeltaKmh?: number;
  accelScaleDelta?: number;
  steerAgilityScaleDelta?: number;
  skidRecoveryScaleDelta?: number;
  shiftSpeedMultDelta?: number;
  nosDurationMultDelta?: number;
  nosSpeedBonusKmhDelta?: number;
  nearMissNosMultDelta?: number;
  takedownDamageMultDelta?: number;
  armorPenaltyScaleDelta?: number; // negative = less damage taken
  impactWeightMultDelta?: number;
  maxHpMultDelta?: number;
  jammerCooldownMultDelta?: number; // negative = shorter cooldown
  jammerRadiusMultDelta?: number;
  slipstreamNosMultDelta?: number;
  slipstreamPowerMultDelta?: number;
  slingshotPowerMultDelta?: number;
  cleanLandingNosMultDelta?: number;
}

export interface PartCatalogEntry {
  id: PartId;
  slot: PartSlot;
  family: PartFamily;
  name: string;
  summary: string;
  costsByLevel: readonly [PartUpgradeCost, PartUpgradeCost, PartUpgradeCost];
  dismantleScrapByLevel: readonly [number, number, number];
  modifiersByLevel: readonly [
    PartAttributeModifiers,
    PartAttributeModifiers,
    PartAttributeModifiers,
  ];
}

export interface EconomyGameplayModifiers {
  maxHpMult: number;
  jammerCooldownMult: number;
  jammerRadiusMult: number;
  nosChargeMult: number;
  slipstreamNosMult: number;
  slipstreamPowerMult: number;
  slingshotPowerMult: number;
  cleanLandingNosMult: number;
  effectiveGripStat: number;
}

export interface EffectiveCarStatsResult {
  baseCarId: CarId;
  stats: CarStats;
  rawDisplayStats: CarStats;
  physics: CarPhysicsProfile;
  modifiers: EconomyGameplayModifiers;
  activeSets: ActiveSetBonus[];
}

export interface RaceRewardContext {
  mode: GameMode;
  didFinish: boolean;
  didWin: boolean;
  newlyCompletedGoalIds?: readonly string[];
  repeatedGoalIds?: readonly string[];
  actChampionshipJustCompleted?: boolean;
  isNewTimeAttackRecord?: boolean;
  beatTimeAttackGhost?: boolean;
  duplicateUnlockScrap?: number;
}

export interface LegacyEconomyMigrationContext {
  clearedStagesCount?: number;
  clearedBonusCount?: number;
  unlockedCampaignStage?: number;
  goalsCompletedCount?: number;
  takedowns?: number;
  highScore?: number;
  totalDistanceKm?: number;
  awardedGoalIds?: readonly string[];
  awardedActChampionships?: readonly CampaignActId[];
}

export const PART_SLOTS: readonly PartSlotMeta[] = [
  {
    slot: 'engine',
    label: 'MOTOR / TURBO',
    shortLabel: 'MOTOR',
    description: 'Velocidade Final e Aceleração',
  },
  {
    slot: 'chassis',
    label: 'CHASSI / SUSPENSÃO',
    shortLabel: 'CHASSI',
    description: 'Controle, Drift e Pouso Limpo',
  },
  {
    slot: 'nitro',
    label: 'NITRO / AERO',
    shortLabel: 'NITRO',
    description: 'Carga de Nitro, Vácuo e Estilingue',
  },
  {
    slot: 'armor',
    label: 'BLINDAGEM / ECM',
    shortLabel: 'ECM/HP',
    description: 'Integridade/HP e recarga do Pulso',
  },
];

export const PART_FAMILIES: readonly PartFamilyMeta[] = [
  {
    family: 'apex',
    name: 'SET VELOCIDADE',
    shortName: 'APEX',
    badge: 'APEX',
    focusText: 'Reta, final e vácuo',
    setBonus2Label: 'APEX 2/4 · +5% FINAL',
    setBonus2Desc: '+5% Velocidade Final e Aceleração',
    setBonus4Label: 'APEX 4/4 · OVERDRIVE',
    setBonus4Desc: '+12% Velocidade/Acel. +15% recarga NOS no Vácuo',
  },
  {
    family: 'drift',
    name: 'SET RUA',
    shortName: 'DRIFT',
    badge: 'DRIFT',
    focusText: 'Curvas, finas e agilidade',
    setBonus2Label: 'DRIFT 2/4 · +5% ÁGIL',
    setBonus2Desc: '+5% Agilidade e recuperação de derrapagem',
    setBonus4Label: 'DRIFT 4/4 · FLUXO PRO',
    setBonus4Desc: '+12% Agilidade/Controle +15% NOS em Finas e Estilingue',
  },
  {
    family: 'interceptor',
    name: 'SET INTERCEPTOR',
    shortName: 'BLINDADO',
    badge: 'BLINDADO',
    focusText: 'Resistência, takedowns e Pulso',
    setBonus2Label: 'BLINDADO 2/4 · +5% AÇO',
    setBonus2Desc: '+5% Integridade HP e Dano de Takedown',
    setBonus4Label: 'BLINDADO 4/4 · FORÇA TÁTICA',
    setBonus4Desc: '+12% Blindagem/Takedown e -15% cooldown do Pulso EMP',
  },
];

export const PART_FAMILY_BY_ID: Record<PartFamily, PartFamilyMeta> = {
  apex: PART_FAMILIES[0],
  drift: PART_FAMILIES[1],
  interceptor: PART_FAMILIES[2],
};

export const PART_CATALOG: readonly PartCatalogEntry[] = [
  // -------------------- MOTOR / TURBO --------------------
  {
    id: 'engine_apex',
    slot: 'engine',
    family: 'apex',
    name: 'Turbina Twin-Scroll APEX',
    summary: '+Final, +Aceleração e potência de vácuo',
    costsByLevel: [
      { credits: 500, scrap: 8 },
      { credits: 1050, scrap: 22 },
      { credits: 1900, scrap: 45 },
    ],
    dismantleScrapByLevel: [5, 14, 28],
    modifiersByLevel: [
      { topSpeedDeltaKmh: 5, accelScaleDelta: 0.03, slipstreamPowerMultDelta: 0.05 },
      { topSpeedDeltaKmh: 9, accelScaleDelta: 0.05, slipstreamPowerMultDelta: 0.10 },
      { topSpeedDeltaKmh: 14, accelScaleDelta: 0.08, slipstreamPowerMultDelta: 0.16 },
    ],
  },
  {
    id: 'engine_drift',
    slot: 'engine',
    family: 'drift',
    name: 'Comando Alto Giro DRIFT',
    summary: '+Aceleração em retomada e troca LO/HI rápida',
    costsByLevel: [
      { credits: 480, scrap: 8 },
      { credits: 1000, scrap: 22 },
      { credits: 1850, scrap: 44 },
    ],
    dismantleScrapByLevel: [5, 14, 27],
    modifiersByLevel: [
      { topSpeedDeltaKmh: 3, accelScaleDelta: 0.04, shiftSpeedMultDelta: 0.04 },
      { topSpeedDeltaKmh: 5, accelScaleDelta: 0.07, shiftSpeedMultDelta: 0.07 },
      { topSpeedDeltaKmh: 8, accelScaleDelta: 0.11, shiftSpeedMultDelta: 0.11 },
    ],
  },
  {
    id: 'engine_interceptor',
    slot: 'engine',
    family: 'interceptor',
    name: 'Bloco V8 Forjado BLINDADO',
    summary: '+Torque pesado, +Peso de impacto e Takedown',
    costsByLevel: [
      { credits: 520, scrap: 10 },
      { credits: 1100, scrap: 24 },
      { credits: 1950, scrap: 48 },
    ],
    dismantleScrapByLevel: [6, 15, 30],
    modifiersByLevel: [
      { topSpeedDeltaKmh: 3, accelScaleDelta: 0.03, takedownDamageMultDelta: 0.04, impactWeightMultDelta: 0.03 },
      { topSpeedDeltaKmh: 6, accelScaleDelta: 0.06, takedownDamageMultDelta: 0.07, impactWeightMultDelta: 0.06 },
      { topSpeedDeltaKmh: 9, accelScaleDelta: 0.09, takedownDamageMultDelta: 0.11, impactWeightMultDelta: 0.09 },
    ],
  },

  // -------------------- CHASSI / SUSPENSÃO --------------------
  {
    id: 'chassis_apex',
    slot: 'chassis',
    family: 'apex',
    name: 'Monocoque Aero APEX',
    summary: '+Estabilidade em alta e +Velocidade Final',
    costsByLevel: [
      { credits: 460, scrap: 8 },
      { credits: 980, scrap: 20 },
      { credits: 1800, scrap: 42 },
    ],
    dismantleScrapByLevel: [5, 13, 26],
    modifiersByLevel: [
      { steerAgilityScaleDelta: 0.03, skidRecoveryScaleDelta: 0.04, topSpeedDeltaKmh: 2 },
      { steerAgilityScaleDelta: 0.05, skidRecoveryScaleDelta: 0.07, topSpeedDeltaKmh: 4 },
      { steerAgilityScaleDelta: 0.08, skidRecoveryScaleDelta: 0.10, topSpeedDeltaKmh: 6 },
    ],
  },
  {
    id: 'chassis_drift',
    slot: 'chassis',
    family: 'drift',
    name: 'Coilovers Táticos DRIFT',
    summary: '+Agilidade de faixa, contra-esterço e Pouso Limpo',
    costsByLevel: [
      { credits: 480, scrap: 8 },
      { credits: 1020, scrap: 22 },
      { credits: 1880, scrap: 44 },
    ],
    dismantleScrapByLevel: [5, 14, 28],
    modifiersByLevel: [
      { steerAgilityScaleDelta: 0.05, skidRecoveryScaleDelta: 0.06, cleanLandingNosMultDelta: 0.08 },
      { steerAgilityScaleDelta: 0.09, skidRecoveryScaleDelta: 0.11, cleanLandingNosMultDelta: 0.15 },
      { steerAgilityScaleDelta: 0.14, skidRecoveryScaleDelta: 0.16, cleanLandingNosMultDelta: 0.24 },
    ],
  },
  {
    id: 'chassis_interceptor',
    slot: 'chassis',
    family: 'interceptor',
    name: 'Longarina Reforçada BLINDADO',
    summary: '+Peso de choque, absorção de impacto e Pouso Limpo',
    costsByLevel: [
      { credits: 500, scrap: 10 },
      { credits: 1050, scrap: 24 },
      { credits: 1900, scrap: 46 },
    ],
    dismantleScrapByLevel: [6, 15, 29],
    modifiersByLevel: [
      { steerAgilityScaleDelta: 0.03, armorPenaltyScaleDelta: -0.03, impactWeightMultDelta: 0.03, cleanLandingNosMultDelta: 0.06 },
      { steerAgilityScaleDelta: 0.05, armorPenaltyScaleDelta: -0.05, impactWeightMultDelta: 0.05, cleanLandingNosMultDelta: 0.10 },
      { steerAgilityScaleDelta: 0.08, armorPenaltyScaleDelta: -0.08, impactWeightMultDelta: 0.08, cleanLandingNosMultDelta: 0.16 },
    ],
  },

  // -------------------- NITRO / AERO --------------------
  {
    id: 'nitro_apex',
    slot: 'nitro',
    family: 'apex',
    name: 'Injetor Dual-Stage APEX',
    summary: '+Duração NOS, +Pico NOS e +Carga no Vácuo',
    costsByLevel: [
      { credits: 500, scrap: 9 },
      { credits: 1060, scrap: 22 },
      { credits: 1920, scrap: 45 },
    ],
    dismantleScrapByLevel: [5, 14, 28],
    modifiersByLevel: [
      { nosDurationMultDelta: 0.06, nosSpeedBonusKmhDelta: 4, slipstreamNosMultDelta: 0.08, slingshotPowerMultDelta: 0.06 },
      { nosDurationMultDelta: 0.11, nosSpeedBonusKmhDelta: 8, slipstreamNosMultDelta: 0.15, slingshotPowerMultDelta: 0.12 },
      { nosDurationMultDelta: 0.17, nosSpeedBonusKmhDelta: 12, slipstreamNosMultDelta: 0.24, slingshotPowerMultDelta: 0.20 },
    ],
  },
  {
    id: 'nitro_drift',
    slot: 'nitro',
    family: 'drift',
    name: 'Purge Flow DRIFT',
    summary: '+NOS por Fina e +Impulso de Estilingue',
    costsByLevel: [
      { credits: 490, scrap: 9 },
      { credits: 1040, scrap: 22 },
      { credits: 1890, scrap: 44 },
    ],
    dismantleScrapByLevel: [5, 14, 27],
    modifiersByLevel: [
      { nosDurationMultDelta: 0.05, nearMissNosMultDelta: 0.08, slingshotPowerMultDelta: 0.08 },
      { nosDurationMultDelta: 0.09, nearMissNosMultDelta: 0.15, slingshotPowerMultDelta: 0.14 },
      { nosDurationMultDelta: 0.14, nearMissNosMultDelta: 0.24, slingshotPowerMultDelta: 0.22 },
    ],
  },
  {
    id: 'nitro_interceptor',
    slot: 'nitro',
    family: 'interceptor',
    name: 'Cilindro Pressurizado BLINDADO',
    summary: '+Duração NOS e +Dano de Takedown sob Nitro',
    costsByLevel: [
      { credits: 510, scrap: 10 },
      { credits: 1080, scrap: 24 },
      { credits: 1940, scrap: 46 },
    ],
    dismantleScrapByLevel: [6, 15, 29],
    modifiersByLevel: [
      { nosDurationMultDelta: 0.05, nosSpeedBonusKmhDelta: 3, takedownDamageMultDelta: 0.04 },
      { nosDurationMultDelta: 0.09, nosSpeedBonusKmhDelta: 6, takedownDamageMultDelta: 0.07 },
      { nosDurationMultDelta: 0.14, nosSpeedBonusKmhDelta: 10, takedownDamageMultDelta: 0.11 },
    ],
  },

  // -------------------- BLINDAGEM / ECM --------------------
  {
    id: 'armor_apex',
    slot: 'armor',
    family: 'apex',
    name: 'Kevlar Leve + ECM APEX',
    summary: '+HP máximo e recarga mais rápida do Pulso',
    costsByLevel: [
      { credits: 470, scrap: 10 },
      { credits: 990, scrap: 24 },
      { credits: 1820, scrap: 46 },
    ],
    dismantleScrapByLevel: [6, 15, 29],
    modifiersByLevel: [
      { maxHpMultDelta: 0.04, jammerCooldownMultDelta: -0.04 },
      { maxHpMultDelta: 0.08, jammerCooldownMultDelta: -0.07 },
      { maxHpMultDelta: 0.12, jammerCooldownMultDelta: -0.11 },
    ],
  },
  {
    id: 'armor_drift',
    slot: 'armor',
    family: 'drift',
    name: 'Gaiola Tubo + ECM DRIFT',
    summary: '+HP, -Cooldown do Pulso e +NOS em Finas',
    costsByLevel: [
      { credits: 480, scrap: 10 },
      { credits: 1010, scrap: 24 },
      { credits: 1860, scrap: 46 },
    ],
    dismantleScrapByLevel: [6, 15, 29],
    modifiersByLevel: [
      { maxHpMultDelta: 0.04, jammerCooldownMultDelta: -0.05, nearMissNosMultDelta: 0.04 },
      { maxHpMultDelta: 0.08, jammerCooldownMultDelta: -0.09, nearMissNosMultDelta: 0.08 },
      { maxHpMultDelta: 0.12, jammerCooldownMultDelta: -0.14, nearMissNosMultDelta: 0.12 },
    ],
  },
  {
    id: 'armor_interceptor',
    slot: 'armor',
    family: 'interceptor',
    name: 'Blindagem Reativa + ECM MK-III',
    summary: '+HP pesado, -Dano recebido e Pulso EMP amplificado',
    costsByLevel: [
      { credits: 540, scrap: 12 },
      { credits: 1150, scrap: 28 },
      { credits: 2050, scrap: 52 },
    ],
    dismantleScrapByLevel: [7, 17, 34],
    modifiersByLevel: [
      { maxHpMultDelta: 0.07, armorPenaltyScaleDelta: -0.04, jammerCooldownMultDelta: -0.06, jammerRadiusMultDelta: 0.05, impactWeightMultDelta: 0.04 },
      { maxHpMultDelta: 0.13, armorPenaltyScaleDelta: -0.08, jammerCooldownMultDelta: -0.11, jammerRadiusMultDelta: 0.10, impactWeightMultDelta: 0.08 },
      { maxHpMultDelta: 0.20, armorPenaltyScaleDelta: -0.12, jammerCooldownMultDelta: -0.17, jammerRadiusMultDelta: 0.16, impactWeightMultDelta: 0.12 },
    ],
  },
];

export const PART_BY_ID: Record<PartId, PartCatalogEntry> = PART_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<PartId, PartCatalogEntry>
);

const VALID_CAR_IDS = new Set<string>(ALL_CARS.map((c) => c.id));
const VALID_SLOTS = new Set<PartSlot>(['engine', 'chassis', 'nitro', 'armor']);
const VALID_FAMILIES = new Set<PartFamily>(['apex', 'drift', 'interceptor']);

export function makePartId(slot: PartSlot, family: PartFamily): PartId {
  return `${slot}_${family}`;
}

export function createEmptyEconomyState(): EconomyState {
  return {
    credits: 0,
    scrap: 0,
    ownedParts: {},
    carLoadouts: {},
    awardedFirstTimeGoals: [],
    awardedActChampionships: [],
    dismantledCount: 0,
    migratedWelcomeGranted: false,
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function safeNonNegInt(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return 0;
  return Math.floor(v);
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export function sanitizeEconomyState(raw: Partial<EconomyState> | null | undefined): EconomyState {
  const empty = createEmptyEconomyState();
  if (!raw || typeof raw !== 'object') return empty;

  const ownedParts: Partial<Record<PartId, PartLevel>> = {};
  if (raw.ownedParts && typeof raw.ownedParts === 'object') {
    for (const [k, v] of Object.entries(raw.ownedParts)) {
      if (!(k in PART_BY_ID)) continue;
      const lvl = Number(v);
      if (lvl === 1 || lvl === 2 || lvl === 3) {
        ownedParts[k as PartId] = lvl;
      }
    }
  }

  const carLoadouts: Partial<Record<CarId, Partial<Record<PartSlot, PartFamily>>>> = {};
  if (raw.carLoadouts && typeof raw.carLoadouts === 'object') {
    for (const [carId, slots] of Object.entries(raw.carLoadouts)) {
      if (!VALID_CAR_IDS.has(carId) || !slots || typeof slots !== 'object') continue;
      const cleanSlots: Partial<Record<PartSlot, PartFamily>> = {};
      for (const [slotKey, famVal] of Object.entries(slots as Record<string, unknown>)) {
        if (!VALID_SLOTS.has(slotKey as PartSlot) || !VALID_FAMILIES.has(famVal as PartFamily)) {
          continue;
        }
        const pid = makePartId(slotKey as PartSlot, famVal as PartFamily);
        if ((ownedParts[pid] ?? 0) >= 1) {
          cleanSlots[slotKey as PartSlot] = famVal as PartFamily;
        }
      }
      if (Object.keys(cleanSlots).length > 0) {
        carLoadouts[carId as CarId] = cleanSlots;
      }
    }
  }

  const awardedFirstTimeGoals = Array.isArray(raw.awardedFirstTimeGoals)
    ? Array.from(
        new Set(raw.awardedFirstTimeGoals.filter((g): g is string => typeof g === 'string' && g.length > 0))
      )
    : [];

  const awardedActChampionships = Array.isArray(raw.awardedActChampionships)
    ? Array.from(
        new Set(
          raw.awardedActChampionships.filter(
            (a): a is CampaignActId =>
              typeof a === 'number' && Number.isInteger(a) && a >= 1 && a <= 5
          )
        )
      ).sort((a, b) => a - b)
    : [];

  return {
    credits: safeNonNegInt(raw.credits),
    scrap: safeNonNegInt(raw.scrap),
    ownedParts,
    carLoadouts,
    awardedFirstTimeGoals,
    awardedActChampionships,
    dismantledCount: safeNonNegInt(raw.dismantledCount),
    migratedWelcomeGranted: Boolean(raw.migratedWelcomeGranted),
  };
}

/**
 * Pure backward-compatible migration for EconomyState:
 * - Preserves existing fields when already present.
 * - If `credits` or `scrap` are `undefined` (missing in legacy/pre-Passo-5 saves),
 *   grants a fair welcome bonus proportional to prior progress (cleared tracks, tactical goals, takedowns)
 *   without touching any existing records, cars, acts, or goals.
 */
export function migrateEconomySave(
  rawEconomy: Partial<EconomyState> | null | undefined,
  legacyContext?: LegacyEconomyMigrationContext
): { state: EconomyState; migrated: boolean } {
  const hasCredits = rawEconomy && typeof rawEconomy.credits === 'number' && Number.isFinite(rawEconomy.credits);
  const hasScrap = rawEconomy && typeof rawEconomy.scrap === 'number' && Number.isFinite(rawEconomy.scrap);

  const sanitized = sanitizeEconomyState(rawEconomy);
  if (hasCredits && hasScrap) {
    return { state: sanitized, migrated: false };
  }

  const clearedStagesCount = Math.max(0, Math.floor(legacyContext?.clearedStagesCount ?? 0));
  const clearedBonusCount = Math.max(0, Math.floor(legacyContext?.clearedBonusCount ?? 0));
  const unlockedRank = Math.max(1, Math.floor(legacyContext?.unlockedCampaignStage ?? 1));
  const effectiveClearedStages = Math.max(clearedStagesCount, Math.max(0, unlockedRank - 1));
  const goalsCount = Math.max(0, Math.floor(legacyContext?.goalsCompletedCount ?? 0));
  const takedowns = Math.max(0, Math.floor(legacyContext?.takedowns ?? 0));
  const highScore = Math.max(0, Math.floor(legacyContext?.highScore ?? 0));
  const totalDistanceKm = Math.max(0, legacyContext?.totalDistanceKm ?? 0);

  const hasPriorProgress =
    effectiveClearedStages > 0 ||
    clearedBonusCount > 0 ||
    goalsCount > 0 ||
    takedowns > 0 ||
    highScore > 0 ||
    totalDistanceKm > 0.2;

  const welcomeCredits = hasPriorProgress
    ? 400 + effectiveClearedStages * 320 + clearedBonusCount * 450 + goalsCount * 140
    : 0;
  const welcomeScrap = hasPriorProgress
    ? 12 + effectiveClearedStages * 10 + clearedBonusCount * 18 + Math.min(90, Math.floor(takedowns * 1.2))
    : 0;

  const nextCredits = hasCredits ? sanitized.credits : welcomeCredits;
  const nextScrap = hasScrap ? sanitized.scrap : welcomeScrap;

  const mergedAwardedGoals = Array.from(
    new Set([...sanitized.awardedFirstTimeGoals, ...(legacyContext?.awardedGoalIds ?? [])])
  );
  const mergedAwardedActs = Array.from(
    new Set([...sanitized.awardedActChampionships, ...(legacyContext?.awardedActChampionships ?? [])])
  ).sort((a, b) => a - b) as CampaignActId[];

  return {
    migrated: hasPriorProgress || !hasCredits || !hasScrap,
    state: {
      ...sanitized,
      credits: nextCredits,
      scrap: nextScrap,
      awardedFirstTimeGoals: mergedAwardedGoals,
      awardedActChampionships: mergedAwardedActs,
      migratedWelcomeGranted: hasPriorProgress ? true : sanitized.migratedWelcomeGranted,
    },
  };
}

export function runEconomySaveMigration(storage?: StorageLike | null): {
  migrated: boolean;
  state: EconomyState;
} {
  const store = resolveStorage(storage);
  if (!store) {
    return { migrated: false, state: createEmptyEconomyState() };
  }

  let parsedRaw: Partial<EconomyState> | null = null;
  try {
    const rawStr = store.getItem(ECONOMY_STORAGE_KEY);
    if (rawStr) {
      parsedRaw = JSON.parse(rawStr) as Partial<EconomyState>;
    }
  } catch {
    parsedRaw = null;
  }

  const hasValidBoth =
    parsedRaw !== null &&
    typeof parsedRaw === 'object' &&
    typeof parsedRaw.credits === 'number' &&
    Number.isFinite(parsedRaw.credits) &&
    typeof parsedRaw.scrap === 'number' &&
    Number.isFinite(parsedRaw.scrap);

  if (hasValidBoth) {
    return { migrated: false, state: sanitizeEconomyState(parsedRaw) };
  }

  // Gather legacy context read-only from existing keys (never modifying legacy keys)
  const careerStats = loadCareerStats(store);
  const unlockState = loadUnlockState(store);
  const rawCampaignUnlock = parseInt(store.getItem(CAMPAIGN_UNLOCK_STORAGE_KEY) ?? '1', 10) || 1;
  const rawHighScore = parseInt(store.getItem(HIGH_SCORE_STORAGE_KEY) ?? '0', 10) || 0;
  const hasAnyLegacyKey = Boolean(
    store.getItem(CAREER_STATS_STORAGE_KEY) ||
      store.getItem(UNLOCKS_STORAGE_KEY) ||
      store.getItem(STAGE_RECORDS_STORAGE_KEY) ||
      store.getItem(CAMPAIGN_UNLOCK_STORAGE_KEY) ||
      store.getItem(TAKEDOWN_UNLOCK_STORAGE_KEY) ||
      store.getItem(HIGH_SCORE_STORAGE_KEY)
  );

  const masteryEntries = Object.entries(careerStats.campaignMastery ?? {});
  const awardedGoalIds: string[] = [];
  const wonStagesSet = new Set<number>(unlockState.clearedStages);
  for (const [sidStr, entry] of masteryEntries) {
    if (!entry) continue;
    const sid = Number(sidStr);
    if (entry.won && Number.isInteger(sid)) wonStagesSet.add(sid);
    for (const gid of entry.completedGoalIds ?? []) {
      awardedGoalIds.push(gid);
    }
  }

  const awardedActChampionships: CampaignActId[] = [];
  for (let act = 1 as CampaignActId; act <= 5; act = (act + 1) as CampaignActId) {
    const start = (act - 1) * 5 + 1;
    let allWon = true;
    for (let sid = start; sid < start + 5; sid++) {
      if (!wonStagesSet.has(sid)) {
        allWon = false;
        break;
      }
    }
    if (allWon) awardedActChampionships.push(act);
  }

  const { state, migrated } = migrateEconomySave(parsedRaw, {
    clearedStagesCount: wonStagesSet.size,
    clearedBonusCount: unlockState.clearedBonusTracks.length,
    unlockedCampaignStage: rawCampaignUnlock,
    goalsCompletedCount: awardedGoalIds.length,
    takedowns: careerStats.takedownsAndPileups,
    highScore: Math.max(careerStats.highScore, rawHighScore),
    totalDistanceKm: careerStats.totalDistanceKm,
    awardedGoalIds,
    awardedActChampionships,
  });

  if (migrated || hasAnyLegacyKey || !parsedRaw) {
    saveEconomyState(state, store);
  }

  return { migrated, state };
}

export function loadEconomyState(storage?: StorageLike | null): EconomyState {
  const store = resolveStorage(storage);
  if (!store) return createEmptyEconomyState();
  const { state } = runEconomySaveMigration(store);
  return state;
}

export function saveEconomyState(
  state: EconomyState,
  storage?: StorageLike | null
): EconomyState {
  const clean = sanitizeEconomyState(state);
  const store = resolveStorage(storage);
  if (store) {
    try {
      store.setItem(ECONOMY_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage quota errors
    }
  }
  return clean;
}

export function resetEconomyState(storage?: StorageLike | null): EconomyState {
  const empty = createEmptyEconomyState();
  return saveEconomyState(empty, storage);
}

// ==================== SHARED INVENTORY & WORKSHOP ACTIONS ====================

export function getOwnedPartLevel(state: EconomyState, partId: PartId): 0 | PartLevel {
  return state.ownedParts[partId] ?? 0;
}

export function getPartNextUpgradeCost(
  partId: PartId,
  currentLevel: 0 | PartLevel
): PartUpgradeCost | null {
  if (currentLevel >= MAX_PART_LEVEL) return null;
  const entry = PART_BY_ID[partId];
  return entry.costsByLevel[currentLevel as 0 | 1 | 2] ?? null;
}

export function getPartDismantleScrap(partId: PartId, currentLevel: 0 | PartLevel): number {
  if (currentLevel <= 0) return 0;
  return PART_BY_ID[partId].dismantleScrapByLevel[currentLevel - 1];
}

export function purchaseOrUpgradePart(
  state: EconomyState,
  partId: PartId
): {
  ok: boolean;
  state: EconomyState;
  newLevel?: PartLevel;
  reason?: 'max_level' | 'insufficient_funds';
} {
  const clean = sanitizeEconomyState(state);
  const curLevel = getOwnedPartLevel(clean, partId);
  const cost = getPartNextUpgradeCost(partId, curLevel);
  if (!cost) {
    return { ok: false, state: clean, reason: 'max_level' };
  }
  if (clean.credits < cost.credits || clean.scrap < cost.scrap) {
    return { ok: false, state: clean, reason: 'insufficient_funds' };
  }

  const nextLevel = (curLevel + 1) as PartLevel;
  const nextState: EconomyState = {
    ...clean,
    credits: clean.credits - cost.credits,
    scrap: clean.scrap - cost.scrap,
    ownedParts: {
      ...clean.ownedParts,
      [partId]: nextLevel,
    },
  };
  return { ok: true, state: nextState, newLevel: nextLevel };
}

export function equipPartOnCar(
  state: EconomyState,
  carId: CarId,
  slot: PartSlot,
  family: PartFamily
): { ok: boolean; state: EconomyState; reason?: 'not_owned' } {
  const clean = sanitizeEconomyState(state);
  const partId = makePartId(slot, family);
  if (getOwnedPartLevel(clean, partId) < 1) {
    return { ok: false, state: clean, reason: 'not_owned' };
  }
  const prevLoadout = clean.carLoadouts[carId] ?? {};
  return {
    ok: true,
    state: {
      ...clean,
      carLoadouts: {
        ...clean.carLoadouts,
        [carId]: {
          ...prevLoadout,
          [slot]: family,
        },
      },
    },
  };
}

export function unequipPartSlotOnCar(
  state: EconomyState,
  carId: CarId,
  slot: PartSlot
): EconomyState {
  const clean = sanitizeEconomyState(state);
  const prevLoadout = { ...(clean.carLoadouts[carId] ?? {}) };
  delete prevLoadout[slot];
  const nextLoadouts = { ...clean.carLoadouts };
  if (Object.keys(prevLoadout).length === 0) {
    delete nextLoadouts[carId];
  } else {
    nextLoadouts[carId] = prevLoadout;
  }
  return {
    ...clean,
    carLoadouts: nextLoadouts,
  };
}

export function dismantlePartForScrap(
  state: EconomyState,
  partId: PartId
): { ok: boolean; state: EconomyState; scrapGained: number; newLevel: 0 | PartLevel } {
  const clean = sanitizeEconomyState(state);
  const curLevel = getOwnedPartLevel(clean, partId);
  if (curLevel <= 0) {
    return { ok: false, state: clean, scrapGained: 0, newLevel: 0 };
  }
  const scrapGained = getPartDismantleScrap(partId, curLevel);
  const nextLevel = (curLevel - 1) as 0 | PartLevel;
  const nextOwned = { ...clean.ownedParts };
  if (nextLevel === 0) {
    delete nextOwned[partId];
  } else {
    nextOwned[partId] = nextLevel;
  }

  const entry = PART_BY_ID[partId];
  const nextLoadouts = { ...clean.carLoadouts };
  if (nextLevel === 0) {
    for (const [cid, slots] of Object.entries(nextLoadouts)) {
      if (slots && slots[entry.slot] === entry.family) {
        const updatedSlots = { ...slots };
        delete updatedSlots[entry.slot];
        if (Object.keys(updatedSlots).length === 0) {
          delete nextLoadouts[cid as CarId];
        } else {
          nextLoadouts[cid as CarId] = updatedSlots;
        }
      }
    }
  }

  return {
    ok: true,
    scrapGained,
    newLevel: nextLevel,
    state: {
      ...clean,
      scrap: clean.scrap + scrapGained,
      ownedParts: nextOwned,
      carLoadouts: nextLoadouts,
      dismantledCount: clean.dismantledCount + 1,
    },
  };
}

export function calculateDuplicateRewardScrap(kind: 'legendary' | 'special'): number {
  return kind === 'special' ? 40 : 25;
}

export function getEquippedPartsForCar(
  state: EconomyState,
  carId: CarId
): EquippedPartItem[] {
  const loadout = state.carLoadouts[carId];
  if (!loadout) return [];
  const equipped: EquippedPartItem[] = [];
  for (const slotMeta of PART_SLOTS) {
    const family = loadout[slotMeta.slot];
    if (!family) continue;
    const id = makePartId(slotMeta.slot, family);
    const level = state.ownedParts[id];
    if (level && level >= 1) {
      equipped.push({
        id,
        slot: slotMeta.slot,
        family,
        level,
      });
    }
  }
  return equipped;
}

// ==================== SET BONUS & ADDITIVE STAT MODIFIERS ====================

export function evaluateActiveSetBonuses(
  equippedParts: readonly EquippedPartItem[]
): ActiveSetBonus[] {
  const counts: Record<PartFamily, number> = {
    apex: 0,
    drift: 0,
    interceptor: 0,
  };
  const seenSlots = new Set<PartSlot>();
  for (const part of equippedParts) {
    if (seenSlots.has(part.slot)) continue;
    seenSlots.add(part.slot);
    counts[part.family] += 1;
  }

  const active: ActiveSetBonus[] = [];
  for (const meta of PART_FAMILIES) {
    const count = counts[meta.family];
    if (count >= 4) {
      active.push({
        family: meta.family,
        count: 4,
        tier: 2,
        label: meta.setBonus4Label,
        effectText: meta.setBonus4Desc,
      });
    } else if (count >= 2) {
      active.push({
        family: meta.family,
        count,
        tier: 1,
        label: meta.setBonus2Label,
        effectText: meta.setBonus2Desc,
      });
    }
  }
  return active;
}

/**
 * Pure modifier computation:
 * - Zero equipped parts => 100% identical to baseCar (preserves Frame-1 steering & base balance).
 * - Equipped parts & active 2/4 or 4/4 Set Bonuses stack cleanly within safe gameplay ceilings.
 */
export function computeEffectiveCarStats(
  baseCar: CarMeta,
  equippedParts: readonly EquippedPartItem[]
): EffectiveCarStatsResult {
  const activeSets = evaluateActiveSetBonuses(equippedParts);
  const basePhys = baseCar.physics;

  if (equippedParts.length === 0) {
    return {
      baseCarId: baseCar.id,
      stats: { ...baseCar.stats },
      rawDisplayStats: { ...baseCar.stats },
      physics: { ...basePhys },
      modifiers: {
        maxHpMult: 1,
        jammerCooldownMult: 1,
        jammerRadiusMult: 1,
        nosChargeMult: 1,
        slipstreamNosMult: 1,
        slipstreamPowerMult: 1,
        slingshotPowerMult: 1,
        cleanLandingNosMult: 1,
        effectiveGripStat: baseCar.stats.grip,
      },
      activeSets,
    };
  }

  const accum: Required<PartAttributeModifiers> = {
    topSpeedDeltaKmh: 0,
    accelScaleDelta: 0,
    steerAgilityScaleDelta: 0,
    skidRecoveryScaleDelta: 0,
    shiftSpeedMultDelta: 0,
    nosDurationMultDelta: 0,
    nosSpeedBonusKmhDelta: 0,
    nearMissNosMultDelta: 0,
    takedownDamageMultDelta: 0,
    armorPenaltyScaleDelta: 0,
    impactWeightMultDelta: 0,
    maxHpMultDelta: 0,
    jammerCooldownMultDelta: 0,
    jammerRadiusMultDelta: 0,
    slipstreamNosMultDelta: 0,
    slipstreamPowerMultDelta: 0,
    slingshotPowerMultDelta: 0,
    cleanLandingNosMultDelta: 0,
  };

  const addMod = (mod: PartAttributeModifiers) => {
    accum.topSpeedDeltaKmh += mod.topSpeedDeltaKmh ?? 0;
    accum.accelScaleDelta += mod.accelScaleDelta ?? 0;
    accum.steerAgilityScaleDelta += mod.steerAgilityScaleDelta ?? 0;
    accum.skidRecoveryScaleDelta += mod.skidRecoveryScaleDelta ?? 0;
    accum.shiftSpeedMultDelta += mod.shiftSpeedMultDelta ?? 0;
    accum.nosDurationMultDelta += mod.nosDurationMultDelta ?? 0;
    accum.nosSpeedBonusKmhDelta += mod.nosSpeedBonusKmhDelta ?? 0;
    accum.nearMissNosMultDelta += mod.nearMissNosMultDelta ?? 0;
    accum.takedownDamageMultDelta += mod.takedownDamageMultDelta ?? 0;
    accum.armorPenaltyScaleDelta += mod.armorPenaltyScaleDelta ?? 0;
    accum.impactWeightMultDelta += mod.impactWeightMultDelta ?? 0;
    accum.maxHpMultDelta += mod.maxHpMultDelta ?? 0;
    accum.jammerCooldownMultDelta += mod.jammerCooldownMultDelta ?? 0;
    accum.jammerRadiusMultDelta += mod.jammerRadiusMultDelta ?? 0;
    accum.slipstreamNosMultDelta += mod.slipstreamNosMultDelta ?? 0;
    accum.slipstreamPowerMultDelta += mod.slipstreamPowerMultDelta ?? 0;
    accum.slingshotPowerMultDelta += mod.slingshotPowerMultDelta ?? 0;
    accum.cleanLandingNosMultDelta += mod.cleanLandingNosMultDelta ?? 0;
  };

  const seenSlots = new Set<PartSlot>();
  for (const part of equippedParts) {
    if (seenSlots.has(part.slot)) continue;
    seenSlots.add(part.slot);
    const entry = PART_BY_ID[part.id];
    const lvlIdx = clamp(Math.floor(part.level), 1, MAX_PART_LEVEL) - 1;
    addMod(entry.modifiersByLevel[lvlIdx]);
  }

  for (const setBonus of activeSets) {
    if (setBonus.family === 'apex') {
      if (setBonus.tier === 1) {
        addMod({
          topSpeedDeltaKmh: 10,
          accelScaleDelta: 0.05,
          slipstreamPowerMultDelta: 0.08,
        });
      } else if (setBonus.tier === 2) {
        addMod({
          topSpeedDeltaKmh: 22,
          accelScaleDelta: 0.12,
          slipstreamPowerMultDelta: 0.15,
          slipstreamNosMultDelta: 0.15,
          nosDurationMultDelta: 0.12,
        });
      }
    } else if (setBonus.family === 'drift') {
      if (setBonus.tier === 1) {
        addMod({
          steerAgilityScaleDelta: 0.05,
          skidRecoveryScaleDelta: 0.06,
          nearMissNosMultDelta: 0.08,
        });
      } else if (setBonus.tier === 2) {
        addMod({
          steerAgilityScaleDelta: 0.12,
          skidRecoveryScaleDelta: 0.14,
          nearMissNosMultDelta: 0.15,
          slingshotPowerMultDelta: 0.15,
        });
      }
    } else if (setBonus.family === 'interceptor') {
      if (setBonus.tier === 1) {
        addMod({
          maxHpMultDelta: 0.05,
          takedownDamageMultDelta: 0.06,
          armorPenaltyScaleDelta: -0.04,
        });
      } else if (setBonus.tier === 2) {
        addMod({
          maxHpMultDelta: 0.12,
          takedownDamageMultDelta: 0.12,
          armorPenaltyScaleDelta: -0.10,
          jammerCooldownMultDelta: -0.15,
        });
      }
    }
  }

  const baseNosBonus = basePhys.nosSpeedBonusKmh ?? 0;
  const baseImpactWeight = basePhys.impactWeightMult ?? 1;

  const effectivePhysics: CarPhysicsProfile = {
    ...basePhys,
    topSpeedDeltaKmh: Math.round(
      clamp(
        basePhys.topSpeedDeltaKmh + accum.topSpeedDeltaKmh,
        basePhys.topSpeedDeltaKmh,
        Math.min(82, basePhys.topSpeedDeltaKmh + 40)
      )
    ),
    accelScale: Number(
      clamp(
        basePhys.accelScale * (1 + accum.accelScaleDelta),
        basePhys.accelScale,
        Math.min(1.48, basePhys.accelScale * 1.25)
      ).toFixed(3)
    ),
    steerAgilityScale: Number(
      clamp(
        basePhys.steerAgilityScale * (1 + accum.steerAgilityScaleDelta),
        basePhys.steerAgilityScale,
        Math.min(1.48, basePhys.steerAgilityScale * 1.24)
      ).toFixed(3)
    ),
    skidRecoveryScale: Number(
      clamp(
        basePhys.skidRecoveryScale * (1 + accum.skidRecoveryScaleDelta),
        basePhys.skidRecoveryScale,
        Math.min(1.85, basePhys.skidRecoveryScale * 1.32)
      ).toFixed(3)
    ),
    shiftSpeedMult: Number(
      clamp(
        basePhys.shiftSpeedMult * (1 + accum.shiftSpeedMultDelta),
        basePhys.shiftSpeedMult,
        Math.min(1.60, basePhys.shiftSpeedMult * 1.22)
      ).toFixed(3)
    ),
    nosDurationMult: Number(
      clamp(
        basePhys.nosDurationMult * (1 + accum.nosDurationMultDelta),
        basePhys.nosDurationMult,
        Math.min(1.65, basePhys.nosDurationMult * 1.32)
      ).toFixed(3)
    ),
    nosSpeedBonusKmh: Math.round(
      clamp(baseNosBonus + accum.nosSpeedBonusKmhDelta, baseNosBonus, Math.min(36, baseNosBonus + 20))
    ),
    nearMissNosMult: Number(
      clamp(
        basePhys.nearMissNosMult * (1 + accum.nearMissNosMultDelta),
        basePhys.nearMissNosMult,
        Math.min(1.75, basePhys.nearMissNosMult * 1.38)
      ).toFixed(3)
    ),
    takedownDamageMult: Number(
      clamp(
        basePhys.takedownDamageMult * (1 + accum.takedownDamageMultDelta),
        basePhys.takedownDamageMult,
        Math.min(1.60, basePhys.takedownDamageMult * 1.32)
      ).toFixed(3)
    ),
    armorPenaltyScale: Number(
      clamp(
        basePhys.armorPenaltyScale * (1 + accum.armorPenaltyScaleDelta),
        Math.max(0.50, basePhys.armorPenaltyScale * 0.72),
        basePhys.armorPenaltyScale
      ).toFixed(3)
    ),
    impactWeightMult: Number(
      clamp(
        baseImpactWeight * (1 + accum.impactWeightMultDelta),
        baseImpactWeight,
        Math.min(1.55, baseImpactWeight * 1.28)
      ).toFixed(3)
    ),
  };

  const modifiers: EconomyGameplayModifiers = {
    maxHpMult: Number(clamp(1 + accum.maxHpMultDelta, 1, 1.34).toFixed(3)),
    jammerCooldownMult: Number(clamp(1 + accum.jammerCooldownMultDelta, 0.68, 1).toFixed(3)),
    jammerRadiusMult: Number(clamp(1 + accum.jammerRadiusMultDelta, 1, 1.20).toFixed(3)),
    nosChargeMult: Number(
      clamp(1 + accum.nosDurationMultDelta * 0.45, 1, 1.25).toFixed(3)
    ),
    slipstreamNosMult: Number(clamp(1 + accum.slipstreamNosMultDelta, 1, 1.40).toFixed(3)),
    slipstreamPowerMult: Number(clamp(1 + accum.slipstreamPowerMultDelta, 1, 1.35).toFixed(3)),
    slingshotPowerMult: Number(clamp(1 + accum.slingshotPowerMultDelta, 1, 1.38).toFixed(3)),
    cleanLandingNosMult: Number(clamp(1 + accum.cleanLandingNosMultDelta, 1, 1.40).toFixed(3)),
    effectiveGripStat: Number(
      clamp(baseCar.stats.grip + accum.steerAgilityScaleDelta * 10, baseCar.stats.grip, 10).toFixed(1)
    ),
  };

  const rawDisplayStats: CarStats = {
    speed: Number((baseCar.stats.speed + accum.topSpeedDeltaKmh / 11).toFixed(1)),
    accel: Number((baseCar.stats.accel + accum.accelScaleDelta * 12).toFixed(1)),
    grip: Number((baseCar.stats.grip + accum.steerAgilityScaleDelta * 11).toFixed(1)),
    armor: Number((baseCar.stats.armor + accum.maxHpMultDelta * 11).toFixed(1)),
    impact: Number((baseCar.stats.impact + (accum.takedownDamageMultDelta + accum.impactWeightMultDelta) * 8).toFixed(1)),
  };

  const stats: CarStats = {
    speed: clamp(Number(rawDisplayStats.speed.toFixed(1)), 1, 10),
    accel: clamp(Number(rawDisplayStats.accel.toFixed(1)), 1, 10),
    grip: clamp(Number(rawDisplayStats.grip.toFixed(1)), 1, 10),
    armor: clamp(Number(rawDisplayStats.armor.toFixed(1)), 1, 10),
    impact: clamp(Number(rawDisplayStats.impact.toFixed(1)), 1, 10),
  };

  return {
    baseCarId: baseCar.id,
    stats,
    rawDisplayStats,
    physics: effectivePhysics,
    modifiers,
    activeSets,
  };
}

// ==================== POST-RACE REWARD CALCULATION ====================

function getHighStarsSurvivalScrap(stars: WantedLevel, didFinish: boolean): number {
  if (!didFinish) return 0;
  if (stars >= 5) return 42;
  if (stars === 4) return 24;
  if (stars === 3) return 12;
  return 0;
}

/**
 * Pure post-race CR$ and Scrap calculation from RaceTelemetry, Track config, and Race context.
 */
export function calculateRaceReward(
  telemetry: RaceTelemetry,
  track: StageConfig,
  context: RaceRewardContext
): RewardBreakdown {
  const isSpecial = track.type === 'special';
  const actId = (track.act ?? (isSpecial ? 5 : 1)) as CampaignActId;
  const actMult = Math.max(1, track.crMultiplier || 1);

  const newlyGoalsCount = Math.max(0, context.newlyCompletedGoalIds?.length ?? 0);
  const repeatGoalsCount = Math.max(0, context.repeatedGoalIds?.length ?? 0);

  let baseCompletion = 0;
  let victoryBonus = 0;

  if (context.didFinish) {
    if (context.mode === 'time_attack') {
      baseCompletion = Math.round((180 + (actId - 1) * 70) * actMult);
      victoryBonus =
        (context.isNewTimeAttackRecord ? Math.round(220 * actMult) : 0) +
        (context.beatTimeAttackGhost ? Math.round(280 * actMult) : 0);
    } else if (isSpecial) {
      baseCompletion = 680;
      victoryBonus = context.didWin ? 850 : 0;
    } else if (context.mode === 'takedown') {
      baseCompletion = Math.round((200 + (actId - 1) * 115) * actMult);
      victoryBonus = context.didWin ? Math.round((240 + (actId - 1) * 130) * actMult) : 0;
    } else if (context.mode === 'endless') {
      baseCompletion = Math.round((220 + (actId - 1) * 120) * actMult);
      victoryBonus = Math.round(160 * actMult);
    } else {
      // Campaign ('arcade')
      baseCompletion = Math.round((220 + (actId - 1) * 125) * actMult);
      victoryBonus = context.didWin ? Math.round((280 + (actId - 1) * 160) * actMult) : 0;
    }
  }

  const tacticalGoalsFirstTime = newlyGoalsCount * (450 + (actId - 1) * 140);
  const tacticalGoalsRepeat = repeatGoalsCount * (110 + (actId - 1) * 35);
  const actChampionshipJustCompleted = Boolean(context.actChampionshipJustCompleted);
  const actChampionshipCredits = actChampionshipJustCompleted ? 1200 + actId * 550 : 0;
  const actChampionshipScrap = actChampionshipJustCompleted ? 30 + actId * 18 : 0;

  const rawDrivingCredits =
    telemetry.cleanNearMisses * 30 +
    telemetry.extremeNearMisses * 65 +
    telemetry.slingshots * 55 +
    telemetry.cleanJumps * 75;
  const drivingSkill = context.didFinish
    ? rawDrivingCredits
    : Math.round(rawDrivingCredits * 0.5);

  const scrapTakedowns = telemetry.policeTakedowns * (context.didFinish ? 8 : 5);
  const scrapHighStars = getHighStarsSurvivalScrap(telemetry.maxStarsSurvived, context.didFinish);
  const scrapCleanJumps = telemetry.cleanJumps * (context.didFinish ? 4 : 2);
  const scrapSpecialBonus = Math.max(0, Math.floor(context.duplicateUnlockScrap ?? 0));

  const creditsTotal =
    baseCompletion +
    victoryBonus +
    tacticalGoalsFirstTime +
    tacticalGoalsRepeat +
    actChampionshipCredits +
    drivingSkill;
  const scrapTotal =
    scrapTakedowns + scrapHighStars + scrapCleanJumps + actChampionshipScrap + scrapSpecialBonus;

  return {
    credits: {
      baseCompletion,
      victoryBonus,
      tacticalGoalsFirstTime,
      tacticalGoalsRepeat,
      actChampionship: actChampionshipCredits,
      drivingSkill,
      total: creditsTotal,
    },
    scrap: {
      policeTakedowns: scrapTakedowns,
      highStarsSurvival: scrapHighStars,
      cleanJumps: scrapCleanJumps,
      actChampionship: actChampionshipScrap,
      specialBonus: scrapSpecialBonus,
      total: scrapTotal,
    },
    details: {
      trackId: track.id,
      actId: track.act,
      newlyCompletedGoalsCount: newlyGoalsCount,
      repeatedGoalsCount: repeatGoalsCount,
      actChampionshipJustCompleted,
      cleanNearMisses: telemetry.cleanNearMisses,
      extremeNearMisses: telemetry.extremeNearMisses,
      slingshots: telemetry.slingshots,
      cleanJumps: telemetry.cleanJumps,
      policeTakedowns: telemetry.policeTakedowns,
      maxStarsSurvived: telemetry.maxStarsSurvived,
      didWin: context.didWin,
      didFinish: context.didFinish,
    },
  };
}

export function applyRaceRewardToEconomy(
  state: EconomyState,
  breakdown: RewardBreakdown,
  meta?: {
    newlyAwardedGoalIds?: readonly string[];
    actChampionshipJustCompletedId?: CampaignActId;
  }
): EconomyState {
  const clean = sanitizeEconomyState(state);
  const nextGoals = Array.from(
    new Set([...clean.awardedFirstTimeGoals, ...(meta?.newlyAwardedGoalIds ?? [])])
  );
  const nextActs =
    meta?.actChampionshipJustCompletedId !== undefined
      ? (Array.from(
          new Set([...clean.awardedActChampionships, meta.actChampionshipJustCompletedId])
        ).sort((a, b) => a - b) as CampaignActId[])
      : clean.awardedActChampionships;

  return {
    ...clean,
    credits: clean.credits + Math.max(0, Math.floor(breakdown.credits.total)),
    scrap: clean.scrap + Math.max(0, Math.floor(breakdown.scrap.total)),
    awardedFirstTimeGoals: nextGoals,
    awardedActChampionships: nextActs,
  };
}

export function mergeRewardBreakdowns(
  prev: RewardBreakdown | null,
  next: RewardBreakdown
): RewardBreakdown {
  if (!prev) return next;
  return {
    credits: {
      baseCompletion: prev.credits.baseCompletion + next.credits.baseCompletion,
      victoryBonus: prev.credits.victoryBonus + next.credits.victoryBonus,
      tacticalGoalsFirstTime:
        prev.credits.tacticalGoalsFirstTime + next.credits.tacticalGoalsFirstTime,
      tacticalGoalsRepeat: prev.credits.tacticalGoalsRepeat + next.credits.tacticalGoalsRepeat,
      actChampionship: prev.credits.actChampionship + next.credits.actChampionship,
      drivingSkill: prev.credits.drivingSkill + next.credits.drivingSkill,
      total: prev.credits.total + next.credits.total,
    },
    scrap: {
      policeTakedowns: prev.scrap.policeTakedowns + next.scrap.policeTakedowns,
      highStarsSurvival: prev.scrap.highStarsSurvival + next.scrap.highStarsSurvival,
      cleanJumps: prev.scrap.cleanJumps + next.scrap.cleanJumps,
      actChampionship: prev.scrap.actChampionship + next.scrap.actChampionship,
      specialBonus: prev.scrap.specialBonus + next.scrap.specialBonus,
      total: prev.scrap.total + next.scrap.total,
    },
    details: {
      trackId: next.details.trackId,
      actId: next.details.actId,
      newlyCompletedGoalsCount:
        prev.details.newlyCompletedGoalsCount + next.details.newlyCompletedGoalsCount,
      repeatedGoalsCount: prev.details.repeatedGoalsCount + next.details.repeatedGoalsCount,
      actChampionshipJustCompleted:
        prev.details.actChampionshipJustCompleted || next.details.actChampionshipJustCompleted,
      cleanNearMisses: prev.details.cleanNearMisses + next.details.cleanNearMisses,
      extremeNearMisses: prev.details.extremeNearMisses + next.details.extremeNearMisses,
      slingshots: prev.details.slingshots + next.details.slingshots,
      cleanJumps: prev.details.cleanJumps + next.details.cleanJumps,
      policeTakedowns: prev.details.policeTakedowns + next.details.policeTakedowns,
      maxStarsSurvived: Math.max(
        prev.details.maxStarsSurvived,
        next.details.maxStarsSurvived
      ) as WantedLevel,
      didWin: next.details.didWin,
      didFinish: next.details.didFinish,
    },
  };
}
